#!/usr/bin/env node
// Builds the reference handshapes of the camera practice
// (apps/web/src/handshape/references.json) from the letter recordings in
// content/media, with the same model the browser runs.
//
//   npm run build --workspace tools/handshapes
//   npm run references --workspace tools/handshapes
//
// For each letter clip it extracts frames with ffmpeg (FFMPEG overrides
// the binary), runs MediaPipe's Hand Landmarker on them in headless
// Chromium (Playwright), finds the held handshape (src/hold.ts) and keeps
// that hold's most typical frame, normalised so that only the hand's shape
// is kept. A letter is marked not judgeable when its recording has no hold
// long enough to be a held shape, or when moving.json lists it: a letter
// made with a movement cannot be compared from one frame.
//
// It runs by hand, not in CI: it needs ffmpeg and a Chromium, and its
// output changes only when the clips or the model do (both are hashed into
// the output). The output is derived from LittleGun's recordings and
// carries their licence, CC BY-SA 3.0 (REUSE.toml).

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
    mkdtempSync,
    readFileSync,
    readdirSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, extname, join } from "node:path";
import { chromium } from "@playwright/test";
import { findHold, medoid, normalise } from "../dist/hold.js";

const ROOT = join(import.meta.dirname, "../../..");
const OUT_DIR = join(ROOT, "apps/web/src/handshape");
const MODEL = join(OUT_DIR, "hand_landmarker.task");
const OUT = join(OUT_DIR, "references.json");
const FFMPEG = process.env.FFMPEG ?? "ffmpeg";
const FPS = 15;
/** A held shape lasts at least this long, in seconds. */
const MIN_HOLD_S = 0.4;

const require = createRequire(join(ROOT, "apps/web/package.json"));
const VISION = dirname(require.resolve("@mediapipe/tasks-vision"));
const moving = new Map(
    Object.entries(
        JSON.parse(
            readFileSync(join(import.meta.dirname, "../moving.json"), "utf8"),
        ),
    ),
);
const deck = JSON.parse(
    readFileSync(join(ROOT, "apps/web/src/generated/deck.json"), "utf8"),
);
const letters = deck.filter((c) => c.kind === "fingerspelling-letter");

const PAGE = `<!doctype html><meta charset="utf-8"><title>references</title>
<script type="module">
import { HandLandmarker } from "/vision/vision_bundle.mjs";
const landmarker = await HandLandmarker.createFromOptions(
    { wasmLoaderPath: "/vision/wasm/vision_wasm_internal.js", wasmBinaryPath: "/vision/wasm/vision_wasm_internal.wasm" },
    { baseOptions: { modelAssetPath: "/model.task", delegate: "CPU" }, runningMode: "IMAGE", numHands: 1 },
);
document.body.dataset.ready = "true";
document.addEventListener("detect", async (event) => {
    const out = [];
    for (const url of event.detail) {
        const img = new Image();
        img.src = url;
        await img.decode();
        const r = landmarker.detect(img);
        const lm = r.landmarks[0];
        out.push(lm ? { hand: r.handedness[0][0].categoryName, landmarks: lm.map((p) => [p.x, p.y, p.z]) } : null);
    }
    document.body.dataset.result = JSON.stringify(out);
});
</script>`;

const TYPES = new Map([
    [".mjs", "text/javascript"],
    [".js", "text/javascript"],
    [".wasm", "application/wasm"],
    [".png", "image/png"],
]);

function sha256(path) {
    return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function clipPath(card) {
    return join(ROOT, card.mp4.replace(/^\/media\//u, "content/media/"));
}

const frames = mkdtempSync(join(tmpdir(), "tecken-handshapes-"));

/** The file a request names, or null: the library, the model or a frame. */
function fileFor(path) {
    if (path.startsWith("/vision/")) {
        return join(VISION, path.slice("/vision/".length));
    }
    if (path === "/model.task") {
        return MODEL;
    }
    if (path.startsWith("/frames/")) {
        return join(frames, path.slice("/frames/".length));
    }
    return null;
}

const server = createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://localhost").pathname;
    if (path === "/") {
        res.writeHead(200, { "Content-Type": "text/html" });
        res.end(PAGE);
        return;
    }
    const file = fileFor(path);
    try {
        const body = readFileSync(file ?? "");
        res.writeHead(200, {
            "Content-Type":
                TYPES.get(extname(path)) ?? "application/octet-stream",
        });
        res.end(body);
    } catch {
        res.writeHead(404);
        res.end();
    }
});
await new Promise((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
});
const address = server.address();
const port = typeof address === "object" && address ? address.port : 0;

/** Each frame's hand, or null, for one letter clip. */
async function detect(page, card) {
    const result = spawnSync(
        FFMPEG,
        [
            "-v",
            "error",
            "-y",
            "-i",
            clipPath(card),
            "-vf",
            `fps=${FPS}`,
            join(frames, `${card.id}-%03d.png`),
        ],
        { stdio: ["ignore", "ignore", "pipe"] },
    );
    if (result.status !== 0) {
        throw new Error(`ffmpeg failed on ${card.id}: ${result.stderr}`);
    }
    const urls = readdirSync(frames)
        .filter((n) => n.startsWith(`${card.id}-`))
        .toSorted((a, b) => a.localeCompare(b))
        .map((n) => `/frames/${n}`);
    await page.evaluate((list) => {
        delete document.body.dataset.result;
        document.dispatchEvent(new CustomEvent("detect", { detail: list }));
    }, urls);
    await page.waitForFunction(
        () => document.body.dataset.result !== undefined,
        null,
        {
            timeout: 120_000,
        },
    );
    return JSON.parse(
        await page.evaluate(() => document.body.dataset.result ?? "[]"),
    );
}

function reference(card, detected) {
    const hold = findHold(detected);
    const held = hold ? detected.slice(hold[0], hold[1]).filter(Boolean) : [];
    const holdSeconds = Math.round((held.length / FPS) * 100) / 100;
    const note = moving.get(card.id);
    if (note) {
        return {
            id: card.id,
            holdSeconds,
            judgeable: false,
            reason: "movement",
            note,
        };
    }
    const typical = medoid(held);
    if (holdSeconds < MIN_HOLD_S || !typical) {
        return {
            id: card.id,
            holdSeconds,
            judgeable: false,
            reason: "no-hold",
        };
    }
    return {
        id: card.id,
        holdSeconds,
        judgeable: true,
        landmarks: normalise(typical.landmarks),
    };
}

const browser = await chromium.launch();
try {
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${port}/`);
    await page.waitForFunction(
        () => document.body.dataset.ready === "true",
        null,
        {
            timeout: 60_000,
        },
    );
    const out = [];
    for (const card of letters) {
        const entry = reference(card, await detect(page, card));
        out.push(entry);
        const flag = entry.judgeable ? "" : ` (${entry.reason})`;
        console.log(
            `${card.id.padEnd(14)} hold ${entry.holdSeconds.toFixed(2)} s${flag}`,
        );
    }
    const result = {
        comment:
            "Reference handshapes for the camera practice, written by tools/handshapes (npm run references). Derived from LittleGun's recordings of the Swedish manual alphabet on Wikimedia Commons, CC BY-SA 3.0.",
        source: {
            author: "LittleGun",
            licence: "CC BY-SA 3.0",
            licenceUrl: "https://creativecommons.org/licenses/by-sa/3.0",
        },
        model: { file: "hand_landmarker.task", sha256: sha256(MODEL) },
        clips: Object.fromEntries(
            letters.map((c) => [c.id, sha256(clipPath(c))]),
        ),
        fps: FPS,
        letters: out,
    };
    writeFileSync(OUT, `${JSON.stringify(result, null, 4)}\n`);
    console.log(`wrote ${OUT}`);
} finally {
    await browser.close();
    server.close();
    rmSync(frames, { recursive: true, force: true });
}
