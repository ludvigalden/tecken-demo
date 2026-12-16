// Shared app journeys (working-behaviour proof, e2e and accessibility
// suite). The CI spec (app.spec.mjs) and the local runner (run-local.mjs)
// both run every entry of JOURNEYS, so their verdicts come from one
// implementation. Assertions use Playwright's `expect`, which works the same
// inside and outside the test runner.
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "@playwright/test";
import {
    BROWSER_DEFAULT_FONTS,
    axeViolations,
    normalizeFontList,
    shadowRootsWithStyle,
} from "../design-system/checks.mjs";

export { armCspCollector, axeViolations } from "../design-system/checks.mjs";

/** The camera practice's library, WebAssembly and model. */
const CAMERA_ASSETS = /vision_|hand_landmarker|\.wasm/u;

/**
 * Whether the page's engine has WebGL 2, as the camera practice checks it
 * before it asks for the camera: the landmarker cannot run without it, and
 * headless engines on a CI runner may lack it.
 */
async function hasWebGl2(page) {
    return page.evaluate(() => {
        try {
            const canvas =
                typeof OffscreenCanvas === "function"
                    ? new OffscreenCanvas(1, 1)
                    : document.createElement("canvas");
            return canvas.getContext("webgl2") !== null;
        } catch {
            return false;
        }
    });
}

/**
 * The sum of the colour values of a 32 by 32 block from the middle of the
 * recorded-letter journey's fake camera (`source`), and of the page's camera
 * video read through a 2D canvas and through WebGL 2, as MediaPipe reads it.
 * Playwright's WebKit on Linux plays the stream with the picture's size but
 * shows it black, so there the model cannot be given a hand.
 */
async function cameraPixels(page) {
    return page.evaluate(() => {
        const video = document.querySelector("video.handshape__video");
        const side = 32;
        const x = Math.floor((video.videoWidth - side) / 2);
        const y = Math.floor((video.videoHeight - side) / 2);
        const source = globalThis.fakeCameraCanvas
            .getContext("2d")
            .getImageData(x, y, side, side).data;
        const flat = document.createElement("canvas");
        flat.width = side;
        flat.height = side;
        const context = flat.getContext("2d");
        context.drawImage(video, x, y, side, side, 0, 0, side, side);
        const canvas = context.getImageData(0, 0, side, side).data;
        const webgl = new Uint8Array(side * side * 4);
        const gl = document.createElement("canvas").getContext("webgl2");
        if (gl) {
            const texture = gl.createTexture();
            gl.bindTexture(gl.TEXTURE_2D, texture);
            gl.texImage2D(
                gl.TEXTURE_2D,
                0,
                gl.RGBA,
                gl.RGBA,
                gl.UNSIGNED_BYTE,
                video,
            );
            gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
            gl.framebufferTexture2D(
                gl.FRAMEBUFFER,
                gl.COLOR_ATTACHMENT0,
                gl.TEXTURE_2D,
                texture,
                0,
            );
            gl.readPixels(x, y, side, side, gl.RGBA, gl.UNSIGNED_BYTE, webgl);
        }
        const [s, c, w] = [source, canvas, webgl].map((data) =>
            data.reduce(
                (total, value, i) => (i % 4 === 3 ? total : total + value),
                0,
            ),
        );
        return { source: s, canvas: c, webgl: w };
    });
}

/** The start page's h1 (it also holds the phrase search). */
export const HOME_H1 = "Svenskt teckenspråk, inspelat av människor";

const STATES_DIR = join(import.meta.dirname, "../../docs/design/states");
const LEXICON_MEDIA = "teckensprakslexikon.su.se/movies/";
const UTTERANCES = join(import.meta.dirname, "../../content/utterances");

/** A record from content/utterances, the values the journeys expect. */
function corpus(id) {
    return JSON.parse(readFileSync(join(UTTERANCES, `${id}.json`), "utf8"));
}

/**
 * Submits a phrase on the lookup page.
 * @param {import("@playwright/test").Page} page
 */
export async function lookup(page, text) {
    await page.getByLabel("Skriv en fras på svenska").fill(text);
    await page.getByRole("button", { name: "Sök", exact: true }).click();
}

/** @param {import("@playwright/test").Page} page */
export function focusedText(page) {
    return page.evaluate(
        () => document.activeElement?.textContent?.trim() ?? "",
    );
}

/**
 * Real playback proof: bring the clip into view and start it (as a user
 * would), wait for currentTime to advance, and read the Swedish caption
 * track. Headless WebKit does not advance a video outside the viewport, so
 * the scroll is part of the honest user journey.
 * @param {import("@playwright/test").Page} page
 */
export async function playbackAdvances(page) {
    const video = page.locator("video").first();
    await video.scrollIntoViewIfNeeded();
    await video.evaluate((v) => {
        v.muted = true;
        return v.play();
    });
    await page.waitForFunction(
        () => {
            const v = document.querySelector("video");
            const cues = v?.textTracks[0]?.cues?.length ?? 0;
            return v !== null && v.currentTime > 0.2 && cues > 0;
        },
        undefined,
        { timeout: 15_000 },
    );
    return video.evaluate((v) => {
        const track = v.textTracks[0];
        const cue = track?.cues?.[0];
        const active = track?.activeCues?.[0];
        return {
            currentTime: v.currentTime,
            captionMode: track?.mode ?? "none",
            cues: track?.cues?.length ?? 0,
            cueText: cue && "text" in cue ? cue.text : "",
            activeCueText: active && "text" in active ? active.text : "",
        };
    });
}

/**
 * Resolves a CSS custom property to the colour the engine computes for it,
 * by painting a probe element with it. Comparing computed against computed
 * keeps the assertion free of hard-coded colour values.
 * @param {import("@playwright/test").Page} page
 */
export function tokenColor(page, token) {
    return page.evaluate((name) => {
        const probe = document.createElement("div");
        probe.style.backgroundColor = `var(${name})`;
        document.body.append(probe);
        const value = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return value;
    }, token);
}

/** @param {import("@playwright/test").Locator} locator */
function colors(locator) {
    return locator.evaluate((el) => {
        const cs = getComputedStyle(el);
        return { background: cs.backgroundColor, color: cs.color };
    });
}

const BADGE_TOKENS = {
    "badge--success": "--tecken-status-recorded",
    "badge--info": "--tecken-status-link-out",
    "badge--warning": "--tecken-status-unsupported",
};

/**
 * The in-app provenance badge renders the tested Tecken status pair, not
 * FK's default feedback palette.
 * @param {import("@playwright/test").Page} page
 */
export async function expectBadgeTokens(page, modifier) {
    const badge = page
        .locator(`main .badge.${modifier}, [role=dialog] .badge.${modifier}`)
        .first();
    await expect(badge).toBeVisible();
    const token = BADGE_TOKENS[modifier];
    expect(await colors(badge)).toEqual({
        background: await tokenColor(page, token),
        color: await tokenColor(page, `${token}-text`),
    });
}

/**
 * Typography comes from the token layer, never a browser default, on the
 * root, body, a heading, an FKUI button and an FKUI text input.
 * @param {import("@playwright/test").Page} page
 */
export async function expectTokenTypography(page) {
    const fonts = await page.evaluate(() => {
        const pick = (sel) => {
            const el = document.querySelector(sel);
            return el ? getComputedStyle(el).fontFamily : null;
        };
        return {
            token: getComputedStyle(document.documentElement)
                .getPropertyValue("--tecken-font-family-base")
                .trim(),
            html: pick("html"),
            body: pick("body"),
            h1: pick("h1"),
            button: pick("button.button"),
            input: pick("input.text-field__input, #phrase"),
        };
    });
    const { token, ...elements } = fonts;
    expect(token).not.toBe("");
    // html, body and h1 exist on every page; the FKUI controls on the forms.
    expect(elements.html).not.toBeNull();
    expect(elements.body).not.toBeNull();
    expect(elements.h1).not.toBeNull();
    for (const [name, family] of Object.entries(elements)) {
        if (family === null) {
            continue;
        }
        expect(family, name).not.toMatch(BROWSER_DEFAULT_FONTS);
        expect(normalizeFontList(family), name).toBe(normalizeFontList(token));
    }
}

/**
 * Accessibility gate for one route or state: axe (WCAG 2.0–2.2 A/AA),
 * zero CSP violations, and no shadow-root <style> anywhere.
 * @param {import("@playwright/test").Page} page
 * @param {WeakMap<object, string[]>} csp
 */
export async function expectCleanState(page, csp) {
    // Assess the settled state: a fade still running would make axe measure
    // contrast through partial opacity (seen on WebKit in CI). Infinite
    // animations (FKUI's loading spinner) never finish, so only finite ones
    // are awaited. An animation cancelled because its element left the page
    // rejects `finished` with AbortError; that also counts as settled.
    await page.evaluate(() =>
        Promise.allSettled(
            document
                .getAnimations()
                .filter(
                    (a) =>
                        a.effect?.getComputedTiming().iterations !== Infinity,
                )
                .map((a) => a.finished),
        ),
    );
    expect(await axeViolations(page, null)).toEqual([]);
    expect(csp.get(page) ?? []).toEqual([]);
    expect(await shadowRootsWithStyle(page)).toBe(0);
}

/**
 * Writes the state screenshot under docs/design/states/ when
 * TECKEN_WRITE_STATES=1 (regenerated deliberately, never on every run;
 * Chromium only, so the committed set is stable).
 * @param {import("@playwright/test").Page} page
 */
export async function captureState(page, browserName, name) {
    if (process.env.TECKEN_WRITE_STATES !== "1" || browserName !== "chromium") {
        return;
    }
    mkdirSync(STATES_DIR, { recursive: true });
    await page.setViewportSize({ width: 1024, height: 900 });
    await page.screenshot({
        path: join(STATES_DIR, `${name}.png`),
        fullPage: true,
        animations: "disabled",
    });
}

/** Records every request to the lexicon's media host. */
function watchLexiconMedia(page) {
    const hits = [];
    page.on("request", (r) => {
        if (r.url().includes(LEXICON_MEDIA)) {
            hits.push(r.url());
        }
    });
    return hits;
}

// The practice journey's camera: a held frame of the recording of B, drawn
// into a canvas stream. A still image, because Playwright's WebKit on Linux
// plays the recording but draws it into a canvas as black. It is decoded
// from its bytes, so the page's CSP is not involved. It runs in the page.
function installFakeCamera(bytes) {
    const devices = navigator.mediaDevices;
    if (!devices) {
        return;
    }
    const fake = async () => {
        // What the fake camera got to, read back if the test fails.
        const state = { drawn: 0, size: "", error: "" };
        Object.assign(globalThis, { fakeCamera: state });
        let still;
        try {
            still = await createImageBitmap(
                new Blob([new Uint8Array(bytes)], {
                    type: "image/webp",
                }),
            );
        } catch (error) {
            state.error = String(error);
            throw error;
        }
        state.size = `${still.width}x${still.height}`;
        const canvas = document.createElement("canvas");
        canvas.width = still.width;
        canvas.height = still.height;
        const context = canvas.getContext("2d");
        const draw = () => {
            context?.drawImage(still, 0, 0);
            state.drawn += 1;
            requestAnimationFrame(draw);
        };
        draw();
        Object.assign(globalThis, { fakeCameraCanvas: canvas });
        return canvas.captureStream(15);
    };
    // A plain assignment can fail without a word where an engine keeps the
    // method on the prototype as read-only, so define it on both, and say
    // it is installed only once the page would really call it.
    for (const target of [devices, Object.getPrototypeOf(devices)]) {
        try {
            Object.defineProperty(target, "getUserMedia", {
                configurable: true,
                writable: true,
                value: fake,
            });
        } catch {
            // The other target may still take it.
        }
    }
    Object.assign(globalThis, {
        fakeCameraInstalled: navigator.mediaDevices.getUserMedia === fake,
    });
}

/**
 * Records every request the page makes. `offOrigin()` lists those that did
 * not go to the page's own origin: the local server in the browser suite,
 * the deployed site in the live smoke.
 */
function watchRequests(page) {
    const urls = [];
    page.on("request", (r) => {
        urls.push(r.url());
    });
    return {
        offOrigin() {
            const origin = new URL(page.url()).origin;
            return urls.filter((u) => new URL(u).origin !== origin);
        },
    };
}

/**
 * Holds the next /v1/match response until released, so the loading state
 * can be observed and checked deterministically.
 * @param {import("@playwright/test").Page} page
 */
async function holdNextMatch(page) {
    const gate = Promise.withResolvers();
    await page.route("**/v1/match", async (route) => {
        await gate.promise;
        await route.continue();
    });
    return gate.resolve;
}

/**
 * Layout-stability probe, armed before the page loads. Two instruments:
 * - the Layout Instability API (Chromium only): sum of layout-shift values
 *   without recent input, i.e. CLS;
 * - engine-independent: the box of every landmark and of every element
 *   that carries a stable hook (headings, result sections, the player
 *   box, the footer), recorded once per rendered frame
 *   (requestAnimationFrame), so only states the user could see count. An
 *   element that is at a different place in a later frame of the same page
 *   (same URL and h1) has jumped.
 * The video element itself is excluded from the shift sum: Chromium
 * reports its internal caption box as a source with an empty end rect;
 * no page element moves (the second instrument checks that).
 */
/** A phrase whose heading and video caption both wrap on a phone. */
const LONG_PHRASE = corpus("musik-pa-teckensprak-ar-sa-vackert").text_sv;

function firstVideo(page) {
    return page.locator("main video").first();
}

function h1(page, name) {
    return page.getByRole("heading", { level: 1, name, exact: true });
}

/** Client navigation steps: link, the URL it commits, the target's h1. */
const NAV = [
    ["Fingerstavning", /\/fingerstavning$/u, "Fingerstavning"],
    ["Om", /\/om$/u, "Om Tecken"],
    ["Källor", /\/kallor$/u, "Källor och licenser"],
    ["Tillgänglighet", /\/tillganglighet$/u, "Tillgänglighet"],
    ["Start", /\/$/u, HOME_H1],
    ["Handalfabetet", /\/handalfabetet$/u, "Handalfabetet"],
    ["Öva", /\/ova$/u, "Öva"],
    ["Källor", /\/kallor$/u, "Källor och licenser"],
];

/** In-page searches: path, field label, text, button. */
const SEARCHES = [
    ["/", "Skriv en fras på svenska", "hej", "Sök"],
    // A heading that wraps on a phone.
    ["/", "Skriv en fras på svenska", "jag behöver tvätta lite", "Sök"],
    // A heading and a video caption that both wrap on a phone.
    ["/", "Skriv en fras på svenska", LONG_PHRASE, "Sök"],
    ["/fingerstavning", "Skriv ett ord att stava", "Åsa", "Stava"],
];

async function armStability(page) {
    await page.addInitScript(() => {
        const state = { cls: 0, jumps: [], last: new Map() };
        Object.defineProperty(globalThis, "__stability", { value: state });
        const tracked =
            "header, main h1, main h2, main form, .result-section, .t-sign-result__media, .t-sign-result__info, main video, .t-skeleton--player, footer";
        let pageId = "";
        // A box is judged where the reader sees it move. In the page's flow
        // that is its place in the document; inside a header held at the
        // top (position sticky or fixed) it is its place on the screen,
        // which scrolling does not change. It stays in here: addInitScript
        // serialises this function into the page, so nothing outside it
        // exists there.
        // eslint-disable-next-line unicorn/consistent-function-scoping -- runs in the page, see above
        const pageTop = (el, r) => {
            const held = el.closest("header");
            const position = held ? getComputedStyle(held).position : "static";
            return position === "sticky" || position === "fixed"
                ? r.top
                : r.top + scrollY;
        };
        const snap = () => {
            // Boxes are compared within one page only: a navigation replaces
            // the page (and is user input), so a new URL or a new h1 starts
            // fresh. Within a page, every frame must keep every box in place.
            const id = `${location.pathname}${location.search}|${document.querySelector("main h1")?.textContent ?? ""}`;
            if (id !== pageId) {
                pageId = id;
                state.last.clear();
            }
            for (const el of document.querySelectorAll(tracked)) {
                // The skeleton player and the video share a key, so the
                // swap from one to the other is checked as one box.
                const cls =
                    typeof el.className === "string" ? el.className : "";
                const text = el.textContent?.trim().slice(0, 24);
                const k = el.matches("main video, .t-skeleton--player")
                    ? "player"
                    : el.id || `${el.tagName}.${cls}:${text}`;
                const r = el.getBoundingClientRect();
                const y = Math.round(pageTop(el, r));
                const box = [
                    Math.round(r.left),
                    y,
                    Math.round(r.width),
                    Math.round(r.height),
                ];
                const prev = state.last.get(k);
                if (
                    prev &&
                    box[2] > 0 &&
                    prev[2] > 0 &&
                    (Math.abs(prev[0] - box[0]) > 1 ||
                        Math.abs(prev[1] - box[1]) > 1 ||
                        Math.abs(prev[3] - box[3]) > 1)
                ) {
                    state.jumps.push(
                        `${k}: ${prev.join(",")} -> ${box.join(",")}`,
                    );
                }
                if (box[2] > 0) {
                    state.last.set(k, box);
                }
            }
        };
        // The header and its nav items persist across client navigation, so
        // they are compared across pages too: a nav item must not move when
        // the current page changes (links and browser back/forward alike).
        const persist = new Map();
        const snapPersistent = () => {
            const view = `${innerWidth}x${innerHeight}`;
            for (const el of document.querySelectorAll(
                "header, .site-nav li",
            )) {
                const href = el.querySelector("a")?.getAttribute("href");
                const k =
                    el.tagName === "LI"
                        ? `${view} nav ${href}`
                        : `${view} header`;
                const r = el.getBoundingClientRect();
                const box = [
                    Math.round(r.left),
                    Math.round(pageTop(el, r)),
                    Math.round(r.width),
                    Math.round(r.height),
                ];
                const prev = persist.get(k);
                if (prev?.some((v, i) => Math.abs(v - box[i]) > 1)) {
                    state.jumps.push(
                        `${k}: ${prev.join(",")} -> ${box.join(",")}`,
                    );
                }
                persist.set(k, box);
            }
        };
        const frame = () => {
            snap();
            snapPersistent();
            requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
        if (PerformanceObserver.supportedEntryTypes?.includes("layout-shift")) {
            new PerformanceObserver((list) => {
                for (const e of list.getEntries()) {
                    const onlyVideo = e.sources?.every(
                        (s) =>
                            !s.node ||
                            s.node.nodeName === "VIDEO" ||
                            s.node.closest?.("video"),
                    );
                    if (
                        !e.hadRecentInput &&
                        !(onlyVideo && e.sources?.some((s) => !s.node))
                    ) {
                        state.cls += e.value;
                    }
                }
            }).observe({ type: "layout-shift", buffered: true });
        }
    });
}

/**
 * Reads and resets the probe. Callers first wait on the target's own ready
 * signal (its URL committed and its h1 or result rendered); this then
 * watches a further `settleMs` of frames, so a late swap (data arriving,
 * a skeleton replaced, an image or caption reflowing) is caught.
 */
async function readStability(page, settleMs = 1000) {
    await page.waitForTimeout(settleMs);
    return page.evaluate(() => {
        const s = globalThis.__stability;
        const out = { cls: s.cls, jumps: [...s.jumps] };
        s.cls = 0;
        s.jumps = [];
        s.last.clear();
        return out;
    });
}

function expectStable(result, where) {
    expect(result.jumps, where).toEqual([]);
    expect(result.cls, where).toBeLessThanOrEqual(0.01);
}

/**
 * Serves `/v1` through a per-test cache, optionally after a delay. The
 * stability journey measures layout, not the server: the first request for
 * each method, URL and body goes to the real API, repeats are answered from
 * the cache, so the journey stays far below the API's per-client rate limit
 * (60 requests a minute) that the parallel journeys share.
 */
async function cacheApi(page, cache, delayMs) {
    await page.route("**/v1/**", async (route) => {
        const request = route.request();
        const key = `${request.method()} ${request.url()} ${request.postData() ?? ""}`;
        let hit = cache.get(key);
        if (!hit) {
            const response = await route.fetch();
            hit = {
                status: response.status(),
                headers: response.headers(),
                body: await response.body(),
            };
            // Only successes are reused; a failure is served once, so it
            // surfaces in this step instead of poisoning every later one.
            if (response.ok()) {
                cache.set(key, hit);
            }
        }
        if (delayMs) {
            await new Promise((r) => setTimeout(r, delayMs));
        }
        await route.fulfill(hit);
    });
}

/**
 * Every journey takes one context object: `{ page, csp, browserName }`.
 * @type {Array<{ name: string, timeout?: number, run: (t: { page: import("@playwright/test").Page, csp: WeakMap<object, string[]>, browserName: string }) => Promise<void> }>}
 */
/** How often `word` occurs as a whole word (letters on neither side). */
function countWord(text, word) {
    return text.split(/\P{L}+/u).filter((w) => w === word).length;
}

export const JOURNEYS = [
    {
        name: "state empty: the lookup page before any search",
        async run({ page, csp, browserName }) {
            await page.goto("/");
            await expect(
                page.getByRole("heading", { level: 1, name: HOME_H1 }),
            ).toBeVisible();
            // The icon sprite takes no layout space: the header starts at
            // the top of the page (an <svg hidden> alone still renders).
            const spriteHeight = await page
                .locator("body > svg[aria-hidden=true]")
                .evaluate((svg) => svg.getBoundingClientRect().height);
            expect(spriteHeight).toBe(0);
            await expect(page.locator("button.button")).toHaveCount(1);
            await expect(page.locator("input#phrase")).toHaveCount(1);
            await expectTokenTypography(page);
            await expectCleanState(page, csp);
            await captureState(page, browserName, "empty");
        },
    },
    {
        name: "state loading: announced while the match is in flight",
        async run({ page, csp, browserName }) {
            await page.goto("/");
            const release = await holdNextMatch(page);
            await lookup(page, "hej");
            await expect(page.locator('[role="status"]').first()).toHaveText(
                "Söker…",
            );
            await expectCleanState(page, csp);
            await captureState(page, browserName, "loading");
            release();
            await expect(
                page.getByRole("heading", { name: /Inspelat yttrande/u }),
            ).toBeVisible();
        },
    },
    {
        name: "Mode A, state result: provenance first, plays with Swedish captions",
        async run({ page, csp, browserName }) {
            const lexicon = watchLexiconMedia(page);
            await page.goto("/");
            await lookup(page, "Jag behöver tvätta lite");
            await page
                .getByRole("heading", { name: /Inspelat yttrande/u })
                .waitFor();
            expect(await focusedText(page)).toMatch(/^Inspelat yttrande/u);
            await expect(page.locator("main .badge").first()).toContainText(
                "Inspelad källa",
            );
            await expectBadgeTokens(page, "badge--success");
            await expectCleanState(page, csp);
            await captureState(page, browserName, "result");
            // The clip starts by itself, muted, with its controls (2.2.2).
            const video = page.locator("video").first();
            await video.scrollIntoViewIfNeeded();
            await expect
                .poll(
                    () =>
                        video.evaluate((v) => ({
                            started: v.currentTime > 0.2,
                            muted: v.muted,
                            controls: v.controls,
                        })),
                    { timeout: 15_000 },
                )
                .toEqual({ started: true, muted: true, controls: true });
            const play = await playbackAdvances(page);
            expect(play.currentTime).toBeGreaterThan(0.2);
            expect(play.captionMode).toBe("showing");
            expect(play.cues).toBeGreaterThan(0);
            const { caption } = corpus("jag-behover-tvatta-lite");
            expect(play.cueText).toBe(caption.text);
            expect(play.activeCueText).toBe(caption.text);
            expect(csp.get(page) ?? []).toEqual([]);
            expect(lexicon).toEqual([]);
        },
    },
    {
        name: "Mode B, state suggested: confirm dialog is axe-clean while open",
        async run({ page, csp, browserName }) {
            await page.goto("/");
            await lookup(page, "jag behöver tvätta");
            const dialog = page.getByRole("dialog");
            await expect(
                dialog.getByRole("heading", {
                    name: "Menade du ”jag behöver tvätta lite”?",
                }),
            ).toBeVisible();
            await expectBadgeTokens(page, "badge--success");
            await expectCleanState(page, csp);
            await captureState(page, browserName, "suggested-dialog");
            await dialog.getByRole("button", { name: "Ja, visa den" }).click();
            await expect(
                page.getByRole("heading", { name: /Inspelat yttrande/u }),
            ).toBeVisible();
            expect(csp.get(page) ?? []).toEqual([]);
        },
    },
    {
        name: "Mode B: declining returns focus to the input",
        async run({ page }) {
            await page.goto("/");
            await lookup(page, "jag behöver tvätta");
            const dialog = page.getByRole("dialog");
            await dialog.getByRole("button", { name: "Nej" }).click();
            await expect(dialog).toHaveCount(0);
            await expect(page.locator("#phrase")).toBeFocused();
        },
    },
    {
        name: "Mode B: Escape closes the dialog and returns focus to the input",
        async run({ page }) {
            await page.goto("/");
            await lookup(page, "jag behöver tvätta");
            const dialog = page.getByRole("dialog");
            await expect(dialog).toBeVisible();
            await page.keyboard.press("Escape");
            await expect(dialog).toHaveCount(0);
            await expect(page.locator("#phrase")).toBeFocused();
        },
    },
    {
        name: "state unsupported: explicit status, supported list and link-outs",
        async run({ page, csp, browserName }) {
            const lexicon = watchLexiconMedia(page);
            await page.goto("/");
            await lookup(page, "hur mår du idag");
            await expect(
                page.getByRole("heading", {
                    name: "Ingen inspelning för den frasen",
                }),
            ).toBeVisible();
            await expect(page.locator('[role="status"]').first()).toHaveText(
                "Ingen inspelning hittades.",
            );
            await expect(
                page.locator(
                    ".unsupported-section a[href*='teckensprakslexikon']",
                ),
            ).toHaveCount(6);
            await expectBadgeTokens(page, "badge--warning");
            await expectBadgeTokens(page, "badge--info");
            await expectCleanState(page, csp);
            await captureState(page, browserName, "unsupported");
            expect(lexicon).toEqual([]);
        },
    },
    {
        name: "negation is explained and announced, never matched or suggested",
        async run({ page, csp }) {
            await page.goto("/");
            await lookup(page, "jag behöver inte tvätta lite");
            await expect(
                page.getByRole("heading", {
                    name: "Ingen inspelning för den frasen",
                }),
            ).toBeVisible();
            await expect(page.locator("main")).toContainText(
                "motsatt betydelse",
            );
            await expect(page.getByRole("dialog")).toHaveCount(0);
            await expect(page.locator('[role="status"]').first()).toContainText(
                "Ingen inspelning",
            );
            await expectCleanState(page, csp);
        },
    },
    {
        name: "state error: a failed match is announced and offers a retry",
        async run({ page, csp, browserName }) {
            await page.goto("/");
            await page.route("**/v1/match", (route) =>
                route.fulfill({
                    status: 503,
                    contentType: "application/problem+json",
                    body: JSON.stringify({
                        type: "about:blank",
                        title: "Service unavailable",
                        status: 503,
                        code: "unavailable",
                    }),
                }),
            );
            await lookup(page, "hej");
            await expect(
                page.getByRole("heading", { name: "Något gick fel" }),
            ).toBeVisible();
            await expect(page.locator('[role="status"]').first()).toHaveText(
                "Sökningen misslyckades.",
            );
            await expectCleanState(page, csp);
            await captureState(page, browserName, "error");
            await page.unroute("**/v1/match");
            await page.getByRole("button", { name: "Försök igen" }).click();
            await expect(
                page.getByRole("heading", { name: /Inspelat yttrande/u }),
            ).toBeVisible();
        },
    },
    {
        name: "state fingerspelling playing: letter by letter, announced",
        async run({ page, csp, browserName }) {
            await page.goto("/fingerstavning");
            await page.getByLabel("Skriv ett ord att stava").fill("Åsa");
            await page
                .getByRole("button", { name: "Stava", exact: true })
                .click();
            // No extra click: the first letter's clip is there at once and
            // the sequence advances on its own.
            const status = page.locator(".t-fingerspelling [role=status]");
            await expect(status).toHaveText(/^Bokstav [1-3] av 3: [ÅSA]$/u);
            await expect(status).toHaveText("Bokstav 3 av 3: A", {
                timeout: 20_000,
            });
            await page
                .getByRole("button", { name: "Föregående bokstav" })
                .click();
            await page
                .getByRole("button", { name: "Föregående bokstav" })
                .click();
            await expect(status).toHaveText("Bokstav 1 av 3: Å");
            const play = await playbackAdvances(page);
            expect(play.cueText).toBe(corpus("letter-aring").caption.text);
            expect(play.activeCueText).toBe(play.cueText);
            await expectCleanState(page, csp);
            await captureState(page, browserName, "fingerspelling-playing");
            await page.getByRole("button", { name: "Nästa bokstav" }).click();
            await expect(status).toHaveText("Bokstav 2 av 3: S");
            expect(csp.get(page) ?? []).toEqual([]);
        },
    },
    {
        name: "keyboard only: skip link, search, play and suggestion, no pointer",
        async run({ page }) {
            await page.goto("/");
            await expect(page.locator("#phrase")).toBeVisible();
            await page.keyboard.press("Tab");
            await expect(page.locator(".skip-link")).toBeFocused();
            await page.keyboard.press("Enter");
            // The skip link moves focus into main: onto main itself
            // (Chromium) or onto its h1, where the router's hash navigation
            // places it (Firefox, WebKit). Either bypasses the header.
            await expect
                .poll(() =>
                    page.evaluate(
                        () =>
                            document
                                .querySelector("#main")
                                ?.contains(document.activeElement) ?? false,
                    ),
                )
                .toBe(true);
            // Tab forward from main to the phrase field.
            for (let i = 0; i < 10; i += 1) {
                if (
                    (await page.evaluate(() => document.activeElement?.id)) ===
                    "phrase"
                ) {
                    break;
                }
                await page.keyboard.press("Tab");
            }
            await expect(page.locator("#phrase")).toBeFocused();
            await page.keyboard.type("jag behöver tvätta");
            await page.keyboard.press("Enter");
            const dialog = page.getByRole("dialog");
            await expect(dialog).toBeVisible();
            // FKUI traps focus inside the dialog; the confirm button is
            // reachable by Tab and activated by Enter.
            const confirm = dialog.getByRole("button", {
                name: "Ja, visa den",
            });
            for (let i = 0; i < 6; i += 1) {
                if (
                    await confirm.evaluate((b) => b === document.activeElement)
                ) {
                    break;
                }
                await page.keyboard.press("Tab");
            }
            await expect(confirm).toBeFocused();
            await page.keyboard.press("Enter");
            const heading = page.getByRole("heading", {
                name: /Inspelat yttrande/u,
            });
            await expect(heading).toBeFocused();
            // The video is the first focus stop after the result heading.
            const video = page.locator("video").first();
            for (let i = 0; i < 8; i += 1) {
                if (await video.evaluate((v) => v === document.activeElement)) {
                    break;
                }
                await page.keyboard.press("Tab");
            }
            await expect(video).toBeFocused();
            const outline = await video.evaluate(
                (v) => getComputedStyle(v).outlineStyle,
            );
            expect(outline).not.toBe("none");
        },
    },
    {
        name: "client navigation back to search shows no error and no stale result",
        async run({ page, csp }) {
            await page.goto("/");
            await lookup(page, "hej");
            await expect(
                page.getByRole("heading", { name: "Inspelat yttrande: hej" }),
            ).toBeVisible();
            await expect(page).toHaveURL(/\?q=hej$/u);
            // Away and back through the site navigation: a fresh, empty page.
            await page.getByRole("link", { name: "Om", exact: true }).click();
            await expect(
                page.getByRole("heading", { level: 1, name: "Om Tecken" }),
            ).toBeVisible();
            await page
                .getByRole("link", { name: "Start", exact: true })
                .click();
            await expect(
                page.getByRole("heading", { level: 1, name: HOME_H1 }),
            ).toBeVisible();
            await expect(page.locator("main")).not.toContainText("Fyll i text");
            await expect(
                page.getByRole("heading", { name: /Inspelat yttrande/u }),
            ).toHaveCount(0);
            await expect(page.locator("#phrase")).toHaveValue("");
            // Back through history: the search is restored from the URL.
            await page.goBack();
            await page.goBack();
            await expect(page).toHaveURL(/\?q=hej$/u);
            await expect(
                page.getByRole("heading", { name: "Inspelat yttrande: hej" }),
            ).toBeVisible();
            await expect(page.locator("#phrase")).toHaveValue("hej");
            await expect(page.locator("main")).not.toContainText("Fyll i text");
            await expectCleanState(page, csp);
        },
    },
    {
        name: "one result layout: video beside the info on wide screens, at most 80 % of the viewport high",
        async run({ page }) {
            const videoWidths = [];
            await page.setViewportSize({ width: 1280, height: 720 });
            for (const [path, ready] of [
                ["/?q=Jag%20beh%C3%B6ver%20tv%C3%A4tta%20lite", "main video"],
                ["/fingerstavning?ord=%C3%85sa", "main video"],
            ]) {
                await page.goto(path);
                await page.locator(ready).first().waitFor();
                const box = await page.evaluate(() => {
                    const media = document
                        .querySelector(".t-sign-result__media")
                        ?.getBoundingClientRect();
                    const info = document
                        .querySelector(".t-sign-result__info")
                        ?.getBoundingClientRect();
                    const video = document
                        .querySelector("main video")
                        ?.getBoundingClientRect();
                    return {
                        media: media && { x: media.x, top: media.top },
                        info: info && { x: info.x, top: info.top },
                        videoHeight: video?.height ?? 0,
                        videoWidth: video?.width ?? 0,
                        viewport: innerHeight,
                    };
                });
                expect(box.info?.x, path).toBeGreaterThan(box.media?.x ?? 0);
                expect(
                    Math.abs((box.info?.top ?? 0) - (box.media?.top ?? 0)),
                    path,
                ).toBeLessThan(2);
                expect(box.videoHeight, path).toBeLessThanOrEqual(
                    box.viewport * 0.8 + 1,
                );
                videoWidths.push(box.videoWidth);
            }
            // The same layout gives the same video size on both pages.
            expect(Math.abs(videoWidths[0] - videoWidths[1])).toBeLessThan(2);
        },
    },
    {
        name: "one player box: search and fingerspelling show the video at the same width and height",
        async run({ page }) {
            for (const [width, height] of [
                [1280, 800],
                [390, 844],
            ]) {
                await page.setViewportSize({ width, height });
                const boxes = [];
                // A 4:3 phrase clip and a square letter clip.
                for (const path of ["/?q=hej", "/fingerstavning?ord=hej"]) {
                    await page.goto(path);
                    const video = page.locator("main video").first();
                    await video.waitFor();
                    await page.waitForFunction(
                        () =>
                            (document.querySelector("main video")?.readyState ??
                                0) >= 1,
                    );
                    boxes.push(await video.boundingBox());
                }
                const [search, spell] = boxes;
                const size = `${width}x${height}`;
                expect(Math.abs(search.width - spell.width), size).toBeLessThan(
                    2,
                );
                expect(
                    Math.abs(search.height - spell.height),
                    size,
                ).toBeLessThan(2);
            }
        },
    },
    {
        name: "after a search the whole video is on screen at common laptop sizes, and focus is on the result",
        async run({ page, csp }) {
            for (const [width, height] of [
                [1280, 800],
                [1366, 768],
                [1440, 900],
                [1920, 1080],
            ]) {
                const size = `${width}x${height}`;
                await page.setViewportSize({ width, height });
                for (const [path, field, text, button, heading] of [
                    [
                        "/",
                        "Skriv en fras på svenska",
                        "hej",
                        "Sök",
                        "Inspelat yttrande: hej",
                    ],
                    [
                        "/fingerstavning",
                        "Skriv ett ord att stava",
                        "Åsa",
                        "Stava",
                        /Åsa/u,
                    ],
                ]) {
                    await page.goto(path);
                    await page.getByLabel(field).fill(text);
                    await page
                        .getByRole("button", { name: button, exact: true })
                        .click();
                    await expect(
                        page.getByRole("heading", { level: 2, name: heading }),
                    ).toBeFocused();
                    const video = page.locator("main video").first();
                    await video.waitFor();
                    const box = await video.boundingBox();
                    expect(box.y, `${size} ${path} top`).toBeGreaterThanOrEqual(
                        0,
                    );
                    expect(
                        box.y + box.height,
                        `${size} ${path} bottom`,
                    ).toBeLessThanOrEqual(height + 1);
                    expect(
                        box.x,
                        `${size} ${path} left`,
                    ).toBeGreaterThanOrEqual(0);
                    expect(
                        box.x + box.width,
                        `${size} ${path} right`,
                    ).toBeLessThanOrEqual(width + 1);
                }
            }
            await expectCleanState(page, csp);
        },
    },
    {
        name: "layout stability: no shift on load, client or history navigation or search, also with a slow API",
        // 2 sizes × 2 API delays × (9 loads + 6 navigations + 12 history
        // steps + 4 searches), each watched for longer than the API delay.
        timeout: 480_000,
        async run({ page }) {
            await armStability(page);
            const cache = new Map();
            const routes = [
                ["/", (p) => h1(p, HOME_H1)],
                ["/fingerstavning", (p) => h1(p, "Fingerstavning")],
                ["/handalfabetet", (p) => h1(p, "Handalfabetet")],
                ["/handalfabetet/ouml", (p) => h1(p, "Handalfabetet")],
                ["/ova", (p) => h1(p, "Öva")],
                ["/om", (p) => h1(p, "Om Tecken")],
                ["/kallor", (p) => h1(p, "Källor och licenser")],
                ["/tillganglighet", (p) => h1(p, "Tillgänglighet")],
                ["/?q=hej", firstVideo],
                [`/?q=${encodeURIComponent(LONG_PHRASE)}`, firstVideo],
                ["/fingerstavning?ord=%C3%85sa", firstVideo],
                ["/finns-inte", (p) => h1(p, "Sidan finns inte")],
            ];
            for (const [width, height] of [
                [1280, 800],
                [390, 844],
            ]) {
                await page.setViewportSize({ width, height });
                for (const delay of [0, 1200]) {
                    await page.unrouteAll({ behavior: "wait" });
                    await cacheApi(page, cache, delay);
                    const tag = `${width}x${height} api+${delay}ms`;
                    for (const [path, ready] of routes) {
                        await page.goto(path);
                        await expect(ready(page)).toBeVisible();
                        expectStable(
                            await readStability(page, 800 + delay),
                            `${tag} load ${path}`,
                        );
                    }
                    // Client-side navigation between every page. Each step
                    // waits for the URL to commit and for the target page's
                    // own h1 (the old page has an h1 too), and fails if the
                    // navigation never commits; then it watches the new page
                    // for longer than the API delay.
                    await page.goto("/");
                    await expect(h1(page, HOME_H1)).toBeVisible();
                    await readStability(page, 200);
                    for (const [name, url, heading] of NAV) {
                        await page
                            .getByRole("link", { name, exact: true })
                            .click();
                        await expect(page, `${tag} nav ${name}`).toHaveURL(
                            url,
                            {
                                timeout: 5000 + delay,
                            },
                        );
                        await expect(h1(page, heading)).toBeVisible();
                        expectStable(
                            await readStability(page, 800 + delay),
                            `${tag} nav ${name}`,
                        );
                    }
                    // Browser back through the whole chain, then forward
                    // again.
                    const visited = [
                        [/\/$/u, HOME_H1],
                        ...NAV.map(([, u, h]) => [u, h]),
                    ];
                    const history = [
                        ...visited
                            .slice(0, -1)
                            .toReversed()
                            .map((v) => ["back", ...v]),
                        ...visited.slice(1).map((v) => ["forward", ...v]),
                    ];
                    for (const [step, url, heading] of history) {
                        await (step === "back"
                            ? page.goBack()
                            : page.goForward());
                        await expect(page, `${tag} ${step}`).toHaveURL(url, {
                            timeout: 5000 + delay,
                        });
                        await expect(h1(page, heading)).toBeVisible();
                        expectStable(
                            await readStability(page, 800 + delay),
                            `${tag} ${step} ${heading}`,
                        );
                    }
                    // A new search on the page: skeleton, then the result,
                    // in the same place.
                    for (const [path, field, text, button] of SEARCHES) {
                        await page.goto(path);
                        await expect(page.getByLabel(field)).toBeVisible();
                        await readStability(page, 200);
                        await page.getByLabel(field).fill(text);
                        await page
                            .getByRole("button", { name: button, exact: true })
                            .click();
                        // Fail at once on an error state, not on a timeout.
                        await expect(
                            page.locator(
                                "main video, main h2:text('Något gick fel')",
                            ),
                        ).toBeVisible({ timeout: 15_000 });
                        await expect(page.locator("main video")).toHaveCount(1);
                        expectStable(
                            await readStability(page, 800),
                            `${tag} search ${path} "${text}"`,
                        );
                    }
                }
            }
        },
    },
    {
        name: "skeleton: the loading result is aria-busy, silent, and still under reduced motion",
        async run({ page, csp }) {
            await page.emulateMedia({ reducedMotion: "reduce" });
            await page.goto("/");
            const release = await holdNextMatch(page);
            await lookup(page, "hej");
            const busy = page.locator('[aria-busy="true"]');
            await expect(busy).toHaveCount(1);
            await expect(busy).toHaveAccessibleName("Söker…");
            // One live message ("Söker…"), not one per placeholder block.
            await expect(page.locator('[role="status"]').first()).toHaveText(
                "Söker…",
            );
            await expect(
                busy.locator('[role="status"], [aria-live]'),
            ).toHaveCount(0);
            const animation = await busy
                .locator(".t-skeleton")
                .first()
                .evaluate((el) => getComputedStyle(el).animationName);
            expect(animation).toBe("none");
            await expectCleanState(page, csp);
            release();
            await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
            await expect(
                page.getByRole("heading", { name: /Inspelat yttrande/u }),
            ).toBeVisible();
        },
    },
    {
        name: "fingerspelling spells a word that is also a recorded phrase",
        async run({ page, csp }) {
            await page.goto("/fingerstavning");
            await page.getByLabel("Skriv ett ord att stava").fill("hej");
            await page
                .getByRole("button", { name: "Stava", exact: true })
                .click();
            const status = page.locator(".t-fingerspelling [role=status]");
            await expect(status).toHaveText(/^Bokstav [1-3] av 3: [HEJ]$/u);
            await expect(page.locator("main")).not.toContainText(
                "inte finns i handalfabetet",
            );
            await expectCleanState(page, csp);
        },
    },
    {
        name: "screen readers hear the phrase and the current letter once each, in reading order",
        async run({ page }) {
            // What the accessibility tree reads out for a result, in order:
            // the visible caption above the clip and the big letter are
            // hidden from it, so the heading or the status line names the
            // phrase or letter and the video is only "Inspelat tecken".
            const spoken = async () =>
                page.locator(".result-section").ariaSnapshot();

            await page.goto("/?q=hej");
            await expect(
                page.getByRole("heading", { name: "Inspelat yttrande: hej" }),
            ).toBeVisible();
            await expect(page.locator(".result-section video")).toHaveAttribute(
                "aria-label",
                "Inspelat tecken",
            );
            const result = await spoken();
            expect(countWord(result, "hej"), result).toBe(1);
            expect(result.indexOf("Inspelat yttrande: hej"), result).toBe(
                result.indexOf("hej") - "Inspelat yttrande: ".length,
            );

            // Reduced motion: the letters don't advance on their own, so
            // the test, not the clip's length, decides which letter is shown.
            await page.emulateMedia({ reducedMotion: "reduce" });
            await page.goto("/fingerstavning?ord=anna");
            const status = page.locator(".t-fingerspelling [role=status]");
            await expect(status).toHaveText("Bokstav 1 av 4: A");
            const first = await spoken();
            expect(countWord(first, "A"), first).toBe(1);
            expect(first, first).not.toContain("Bokstaven");
            // Heading, then the clip, then the letter.
            expect(first.indexOf("Fingerstavning: anna"), first).toBeLessThan(
                first.indexOf("Bokstav 1 av 4: A"),
            );
            await page.getByRole("button", { name: "Nästa bokstav" }).click();
            await expect(status).toHaveText("Bokstav 2 av 4: N");
            const second = await spoken();
            expect(countWord(second, "N"), second).toBe(1);
        },
    },
    {
        name: "Om källan expands and shows the source, author and licence; notes come after the video",
        async run({ page, csp }) {
            await page.goto("/?q=hej");
            const toggle = page.getByRole("button", { name: "Om källan" });
            await expect(toggle).toHaveAttribute("aria-expanded", "false");
            await toggle.click();
            await expect(toggle).toHaveAttribute("aria-expanded", "true");
            const details = page.locator(".t-provenance");
            await expect(details).toBeVisible();
            const { provenance } = corpus("hej");
            await expect(details).toContainText(provenance.author);
            await expect(details).toContainText(provenance.licence);
            await expect(
                details.getByRole("link", { name: provenance.licence }),
            ).toHaveAttribute("href", provenance.licence_url);
            await expect(details).toContainText("inte granskad här");
            // The review note is said once, inside the details.
            await expect(page.locator("main")).not.toContainText(
                "Granskningsstatus:",
            );
            // Source details sit after the video in reading order.
            const order = await page.evaluate(() => {
                const video = document.querySelector("main video");
                const panel = document.querySelector(".t-provenance");
                return video && panel
                    ? video.compareDocumentPosition(panel) &
                          Node.DOCUMENT_POSITION_FOLLOWING
                    : 0;
            });
            expect(order).toBeGreaterThan(0);
            await expectCleanState(page, csp);
        },
    },
    {
        // WCAG 1.4.10 and 1.4.4: no horizontal scroll at 320 CSS px (which is
        // also what 400 % zoom on a 1280 × 800 window gives: 320 × 200), and
        // none when the text alone is doubled, on every page and result.
        name: "reflow: no horizontal scroll at 320 CSS px, at 400 % zoom or with 200 % text, on every route",
        timeout: 180_000,
        async run({ page }) {
            await cacheApi(page, new Map(), 0);
            const noMatch = "Ingen inspelning för den frasen";
            const routes = [
                ["/", (p) => h1(p, HOME_H1)],
                ["/fingerstavning", (p) => h1(p, "Fingerstavning")],
                ["/handalfabetet", (p) => h1(p, "Handalfabetet")],
                ["/handalfabetet/ouml", (p) => h1(p, "Handalfabetet")],
                ["/ova", (p) => h1(p, "Öva")],
                ["/handform", (p) => h1(p, "Handform med kamera")],
                ["/om", (p) => h1(p, "Om Tecken")],
                ["/kallor", (p) => h1(p, "Källor och licenser")],
                ["/tillganglighet", (p) => h1(p, "Tillgänglighet")],
                ["/finns-inte", (p) => h1(p, "Sidan finns inte")],
                ["/?q=hej", firstVideo],
                [`/?q=${encodeURIComponent(LONG_PHRASE)}`, firstVideo],
                [
                    "/?q=finns%20inte%20alls",
                    (p) => p.getByRole("heading", { name: noMatch }),
                ],
                ["/fingerstavning?ord=%C3%85sa", firstVideo],
            ];
            for (const [width, height, text] of [
                [320, 640, 1],
                [320, 200, 1],
                [320, 640, 2],
                [390, 844, 2],
            ]) {
                await page.setViewportSize({ width, height });
                for (const [path, ready] of routes) {
                    const where = `${width}x${height} text ${text * 100}% ${path}`;
                    await page.goto(path);
                    await expect(ready(page), where).toBeVisible();
                    // Text zoom: the user's default font size doubled. Set
                    // through the CSSOM, which the CSP allows.
                    const overflow = await page.evaluate(async (scale) => {
                        const root = document.documentElement;
                        root.style.setProperty(
                            "font-size",
                            `${scale * 100}%`,
                            "important",
                        );
                        await new Promise((r) =>
                            requestAnimationFrame(() =>
                                requestAnimationFrame(r),
                            ),
                        );
                        return root.scrollWidth - root.clientWidth;
                    }, text);
                    expect(overflow, where).toBeLessThanOrEqual(0);
                }
            }
            // The clip fits on screen at 320 px too.
            await page.setViewportSize({ width: 320, height: 640 });
            await page.goto("/?q=hej");
            const video = await firstVideo(page).evaluate(
                (v) => v.getBoundingClientRect().height,
            );
            expect(video).toBeLessThanOrEqual(640 * 0.8 + 1);
        },
    },
    {
        name: "less scrolling: on a laptop screen, a short page does not scroll and the start page's search is above the fold",
        async run({ page }) {
            await page.setViewportSize({ width: 1280, height: 800 });
            // The start page goes on below the fold (what a visitor can do
            // here), but its search, the page's first task, is in view.
            await page.goto("/");
            const submit = page.getByRole("button", {
                name: "Sök",
                exact: true,
            });
            await expect(submit).toBeInViewport({ ratio: 1 });
            await expect(
                page.getByLabel("Skriv en fras på svenska"),
            ).toBeInViewport({ ratio: 1 });
            for (const path of ["/fingerstavning", "/finns-inte"]) {
                await page.goto(path);
                await expect(
                    page.getByRole("heading", { level: 1 }),
                ).toBeVisible();
                const extra = await page.evaluate(
                    () =>
                        document.documentElement.scrollHeight -
                        document.documentElement.clientHeight,
                );
                expect(extra, path).toBeLessThanOrEqual(0);
            }
        },
    },
    {
        name: "reduced motion: no animation when the user asks for none",
        async run({ page }) {
            await page.emulateMedia({ reducedMotion: "reduce" });
            await page.goto("/");
            await lookup(page, "hej");
            // The result's own section (a skeleton section precedes it while
            // the search is in flight).
            const section = page.locator(".result-section", {
                has: page.getByRole("heading", {
                    name: "Inspelat yttrande: hej",
                }),
            });
            await expect(section).toBeVisible();
            expect(
                await section.evaluate(
                    (s) => getComputedStyle(s).animationName,
                ),
            ).toBe("none");
            // Nor does the clip start by itself.
            await page.waitForTimeout(1500);
            expect(
                await page.locator("video").evaluate((v) => ({
                    paused: v.paused,
                    time: v.currentTime,
                })),
            ).toEqual({ paused: true, time: 0 });
            await page.emulateMedia({ reducedMotion: "no-preference" });
            await lookup(page, "Jag behöver tvätta lite");
            await expect(
                page.getByRole("heading", {
                    name: `Inspelat yttrande: ${corpus("jag-behover-tvatta-lite").text_sv}`,
                }),
            ).toBeVisible();
            expect(
                await page
                    .locator(".result-section")
                    .evaluate((s) => getComputedStyle(s).animationName),
            ).toBe("tecken-fade-in");
        },
    },
    {
        name: "computed primary colour is the Tecken action token",
        async run({ page }) {
            await page.goto("/");
            const submit = page.getByRole("button", {
                name: "Sök",
                exact: true,
            });
            await expect(submit).toBeVisible();
            const expected = {
                background: await tokenColor(page, "--tecken-action-bg"),
                color: await tokenColor(page, "--tecken-action-text"),
            };
            // FKUI transitions the button background; poll until it settles.
            await expect.poll(() => colors(submit)).toEqual(expected);
        },
    },
    {
        name: "the app never requests the lexicon's media",
        async run({ page }) {
            const lexicon = watchLexiconMedia(page);
            const anyLexicon = [];
            page.on("request", (r) => {
                if (r.url().includes("teckensprakslexikon.su.se")) {
                    anyLexicon.push(r.url());
                }
            });
            await page.goto("/");
            await lookup(page, "hur mår du idag");
            await expect(
                page.locator(
                    ".unsupported-section a[href*='teckensprakslexikon']",
                ),
            ).toHaveCount(6);
            await page.goto("/kallor");
            await expect(page.locator("main li")).toHaveCount(45);
            expect(lexicon).toEqual([]);
            expect(anyLexicon).toEqual([]);
        },
    },
    {
        name: "start page: says what a visitor can do, and a recorded phrase starts a search",
        async run({ page, csp }) {
            await page.goto("/");
            await expect(h1(page, HOME_H1)).toBeVisible();
            await expect(
                page.getByRole("heading", {
                    level: 2,
                    name: "Det här kan du göra",
                }),
            ).toBeVisible();
            for (const name of [
                "Lär dig handalfabetet",
                "Stava ett ord",
                "Öva i din egen takt",
                "Jämför din handform",
            ]) {
                await expect(page.getByRole("link", { name })).toBeVisible();
            }
            await expectCleanState(page, csp);
            await page
                .getByRole("link", { name: corpus("hej").text_sv, exact: true })
                .click();
            await expect(page).toHaveURL(/\/\?q=hej$/u);
            await expect(
                page.getByRole("heading", { name: "Inspelat yttrande: hej" }),
            ).toBeVisible();
            // The start page's sections give way to the result.
            await expect(
                page.getByRole("heading", { name: "Det här kan du göra" }),
            ).toHaveCount(0);
        },
    },
    {
        name: "alphabet: a letter is chosen by link, the URL and clip follow, and the study controls say their state",
        async run({ page, csp }) {
            await page.goto("/handalfabetet");
            await expect(h1(page, "Handalfabetet")).toBeVisible();
            const tiles = page.getByRole("navigation", {
                name: "Bokstäver A–Ö",
            });
            await expect(tiles.getByRole("link")).toHaveCount(29);
            await expect(
                page.getByRole("heading", { level: 2, name: "Bokstaven A" }),
            ).toBeVisible();
            await expectCleanState(page, csp);

            // Keyboard: focus the tile for B and follow it with Enter.
            const b = tiles.getByRole("link", { name: /^B\b/u });
            await b.focus();
            await page.keyboard.press("Enter");
            await expect(page).toHaveURL(/\/handalfabetet\/b$/u);
            await expect(
                page.getByRole("heading", { level: 2, name: "Bokstaven B" }),
            ).toBeVisible();
            await expect(b).toHaveAttribute("aria-current", "true");
            const caption = corpus("letter-b").caption.text;
            await expect(page.locator(".sign-clip__caption")).toHaveText(
                caption,
            );

            const mirror = page.getByRole("button", { name: "Spegelvänd" });
            await expect(mirror).toHaveAttribute("aria-pressed", "false");
            await mirror.click();
            await expect(mirror).toHaveAttribute("aria-pressed", "true");
            const slow = page.getByRole("button", { name: "Hastighet ½×" });
            await slow.click();
            await expect(slow).toHaveAttribute("aria-pressed", "true");
            await expect
                .poll(() =>
                    page.locator("main video").evaluate((v) => v.playbackRate),
                )
                .toBe(0.5);
            const loop = page.getByRole("button", { name: "Upprepa" });
            await loop.click();
            await expect(loop).toHaveAttribute("aria-pressed", "true");
            expect(
                await page.locator("main video").evaluate((v) => v.loop),
            ).toBe(true);

            // Next letter by its link; history steps back to B.
            await page.getByRole("link", { name: "Nästa: C" }).click();
            await expect(page).toHaveURL(/\/handalfabetet\/c$/u);
            await page.goBack();
            await expect(
                page.getByRole("heading", { level: 2, name: "Bokstaven B" }),
            ).toBeVisible();
            await expectCleanState(page, csp);
        },
    },
    {
        name: "alphabet: an unknown letter in the URL is the not-found page",
        async run({ page }) {
            await page.goto("/handalfabetet/xx");
            await expect(h1(page, "Sidan finns inte")).toBeVisible();
        },
    },
    {
        name: "practice: a round of choices answers in words, hides the answer until then and saves only in this browser",
        async run({ page, csp }) {
            const requests = watchRequests(page);
            await page.goto("/ova");
            await expect(h1(page, "Öva")).toBeVisible();
            await expect(
                page.getByText("Du har inte övat än", { exact: false }),
            ).toBeVisible();
            await expectCleanState(page, csp);
            await page.getByRole("button", { name: "Börja öva" }).click();

            const question = page.getByRole("heading", {
                level: 2,
                name: "Vilken bokstav är det?",
            });
            await expect(question).toBeFocused();
            await expect(page.getByText("Fråga 1 av 10")).toBeVisible();
            // The answer is hidden: no caption, and a cover over the
            // letter the recording shows in its corner.
            await expect(page.locator(".sign-clip__caption")).toHaveCount(0);
            await expect(page.locator(".sign-clip__cover")).toBeVisible();
            await expect(
                page.getByRole("img", {
                    name: "Inspelat tecken att känna igen",
                }),
            ).toBeVisible();
            await expectCleanState(page, csp);

            // With no progress the first card is the first letter.
            const choices = page.locator(".choices button");
            await expect(choices).toHaveCount(4);
            await page
                .locator(".choices")
                .getByRole("button", { name: "A", exact: true })
                .click();
            const verdict = page.locator(".verdict");
            await expect(verdict).toBeFocused();
            await expect(verdict).toContainText("Rätt! Det är A.");
            await expect(page.getByRole("status")).toHaveText("Rätt svar.");
            await expect(
                page.getByRole("button", { name: /^A Rätt svar$/u }),
            ).toHaveAttribute("aria-disabled", "true");
            await expect(page.locator(".sign-clip__caption")).toHaveText(
                corpus("letter-a").caption.text,
            );
            await expectCleanState(page, csp);

            const saved = await page.evaluate(() =>
                JSON.parse(localStorage.getItem("tecken:practice:v1") ?? "{}"),
            );
            expect(saved["letter-a"]).toMatchObject({
                box: 1,
                seen: 1,
                known: 1,
            });

            await page
                .getByRole("button", { name: "Nästa", exact: true })
                .click();
            await expect(page.getByText("Fråga 2 av 10")).toBeVisible();
            await page
                .getByRole("button", { name: "Avsluta övningen" })
                .click();
            const summary = page.getByRole("heading", {
                level: 2,
                name: "Så här gick det",
            });
            await expect(summary).toBeFocused();
            await expect(page.locator(".score")).toHaveText(/1\s*av 1 rätt/u);
            await expectCleanState(page, csp);

            // The alphabet shows the letter as practised.
            await page.goto("/handalfabetet");
            await expect(
                page
                    .getByRole("navigation", { name: "Bokstäver A–Ö" })
                    .getByRole("link", { name: /^A\s*Övad$/u }),
            ).toBeVisible();

            // Forgetting removes it from the browser.
            await page.goto("/ova");
            await page
                .getByRole("button", { name: "Glöm det jag har övat på" })
                .click();
            await expect(page.getByRole("status")).toContainText("borttaget");
            expect(
                await page.evaluate(() =>
                    localStorage.getItem("tecken:practice:v1"),
                ),
            ).toBeNull();
            expect(requests.offOrigin()).toEqual([]);
        },
    },
    {
        name: "practice: flashcards are turned and graded by the visitor, by keyboard",
        async run({ page, csp }) {
            await page.goto("/ova?lek=tecken");
            await expect(
                page.getByRole("radio", { name: /Tecken och fraser/u }),
            ).toBeChecked();
            await page.getByRole("radio", { name: /Teckenkort/u }).check();
            await page.getByRole("button", { name: "Börja öva" }).click();
            await expect(
                page.getByRole("heading", {
                    level: 2,
                    name: "Vad betyder tecknet?",
                }),
            ).toBeFocused();
            await page.keyboard.press("Tab");
            // Tab reaches the clip's controls, then the turn button.
            const turn = page.getByRole("button", { name: "Vänd kortet" });
            await turn.focus();
            await page.keyboard.press("Enter");
            const first = corpus("annat");
            await expect(page.locator(".verdict")).toBeFocused();
            await expect(page.locator(".verdict")).toContainText(
                `Det är: ${first.text_sv}`,
            );
            await page.getByRole("button", { name: "Inte än" }).click();
            await expect(page.locator(".verdict")).toContainText(
                "Det kortet kommer tillbaka snart.",
            );
            await expectCleanState(page, csp);
        },
    },
    {
        name: "reduced motion: practice and alphabet clips wait for play",
        async run({ page }) {
            await page.emulateMedia({ reducedMotion: "reduce" });
            await page.goto("/handalfabetet/b");
            await expect(
                page.getByRole("heading", { level: 2, name: "Bokstaven B" }),
            ).toBeVisible();
            await page.waitForTimeout(800);
            expect(
                await page.locator("main video").evaluate((v) => v.paused),
            ).toBe(true);
            await page
                .getByRole("button", { name: "Spela", exact: true })
                .click();
            await expect(
                page.getByRole("button", { name: "Pausa", exact: true }),
            ).toBeVisible();
            await page.goto("/ova");
            await page.getByRole("button", { name: "Börja öva" }).click();
            await page.waitForTimeout(800);
            expect(
                await page.locator("main video").evaluate((v) => v.paused),
            ).toBe(true);
        },
    },
    ...[
        ["/handalfabetet", "Handalfabetet"],
        ["/ova", "Öva"],
        ["/handform", "Handform med kamera"],
        ["/om", "Om Tecken"],
        ["/kallor", "Källor och licenser"],
        ["/tillganglighet", "Tillgänglighet"],
        ["/finns-inte", "Sidan finns inte"],
    ].map(([path, heading]) => ({
        name: `route ${path}: renders and is axe-clean`,
        async run({ page, csp }) {
            await page.goto(path);
            await expect(
                page.getByRole("heading", { level: 1, name: heading }),
            ).toBeVisible();
            if (path === "/kallor") {
                await expect(page.locator("main li")).toHaveCount(45);
            }
            await expectTokenTypography(page);
            await expectCleanState(page, csp);
        },
    })),
    {
        name: "camera: nothing is loaded and no camera starts until the visitor asks",
        async run({ page, csp }) {
            await page.addInitScript(() => {
                const devices = navigator.mediaDevices;
                if (devices) {
                    let calls = 0;
                    devices.getUserMedia = async () => {
                        calls += 1;
                        throw new DOMException(
                            "not in this test",
                            "NotAllowedError",
                        );
                    };
                    devices.cameraCalls = () => calls;
                }
            });
            const heavy = [];
            page.on("request", (r) => {
                if (CAMERA_ASSETS.test(r.url())) {
                    heavy.push(r.url());
                }
            });
            await page.goto("/handform/b");
            await expect(h1(page, "Handform med kamera")).toBeVisible();
            await expect(
                page.getByText("Bilden från kameran lämnar aldrig din enhet", {
                    exact: false,
                }),
            ).toBeVisible();
            await expect(
                page.getByRole("button", { name: "Starta kameran" }),
            ).toBeVisible();
            await expect(page.getByText("Kameran är avstängd.")).toBeVisible();
            // Letters made with a movement are not offered, and say why.
            const letters = page.getByRole("navigation", {
                name: "Bokstäver att jämföra",
            });
            await expect(
                letters.getByRole("link", { name: "B" }),
            ).toHaveAttribute("aria-current", "true");
            await expect(letters.getByRole("link", { name: "Å" })).toHaveCount(
                0,
            );
            await expect(letters).toContainText("tecknas med en rörelse");
            await expectCleanState(page, csp);
            expect(
                await page.evaluate(
                    () => navigator.mediaDevices?.cameraCalls?.() ?? 0,
                ),
            ).toBe(0);
            expect(heavy).toEqual([]);
        },
    },
    {
        name: "camera: a refused camera is explained, and nothing is loaded",
        async run({ page, csp }) {
            await page.addInitScript(() => {
                const devices = navigator.mediaDevices;
                if (devices) {
                    devices.getUserMedia = async () => {
                        throw new DOMException("refused", "NotAllowedError");
                    };
                }
            });
            const heavy = [];
            page.on("request", (r) => {
                if (CAMERA_ASSETS.test(r.url())) {
                    heavy.push(r.url());
                }
            });
            await page.goto("/handform");
            // Without WebGL 2 the camera is never asked for: that is said instead.
            const asked = await hasWebGl2(page);
            await page.getByRole("button", { name: "Starta kameran" }).click();
            await expect(page.getByRole("alert")).toContainText(
                asked
                    ? "Webbläsaren fick inte använda kameran"
                    : "kan inte köra handigenkänningen",
            );
            await expect(
                page.getByRole("button", { name: "Starta kameran" }),
            ).toBeVisible();
            await expectCleanState(page, csp);
            expect(heavy).toEqual([]);
        },
    },
    {
        name: "camera: a recorded letter as the camera is compared with its reference, in the browser only",
        timeout: 120_000,
        async run({ page, csp }) {
            // The "camera" is a held frame of the recording of B
            // (installFakeCamera).
            const held = [
                ...readFileSync(
                    join(import.meta.dirname, "../fixtures/letter-b-held.webp"),
                ),
            ];
            await page.addInitScript(installFakeCamera, held);
            // What the page logged, to explain a timeout in an engine that
            // cannot be run locally.
            const logged = [];
            page.on("console", (m) => {
                logged.push(`${m.type()}: ${m.text()}`);
            });
            page.on("pageerror", (e) => {
                logged.push(`pageerror: ${e.message}`);
            });
            const requests = watchRequests(page);
            const posts = [];
            page.on("request", (r) => {
                if (r.method() !== "GET") {
                    posts.push(r.url());
                }
            });
            await page.goto("/handform/b");
            // WebKit now and then loads the page without the init script's
            // fake in place, and the page then asks the real camera, which a
            // headless engine denies. Install it before the camera starts.
            const installed = await page.evaluate(
                () => globalThis.fakeCameraInstalled === true,
            );
            if (!installed) {
                logged.push("test: the fake camera was installed after load");
                await page.evaluate(installFakeCamera, held);
            }
            const fakeState = () =>
                page.evaluate(() =>
                    JSON.stringify({
                        installed: globalThis.fakeCameraInstalled ?? null,
                        native: String(
                            navigator.mediaDevices?.getUserMedia,
                        ).includes("[native code]"),
                    }),
                );
            logged.push(
                `test: before start, the fake camera ${await fakeState()}`,
            );
            // The landmarker needs WebGL 2, which headless engines on a CI
            // runner may lack: there the page must say so and load nothing.
            const webgl = await hasWebGl2(page);
            const heavy = [];
            page.on("request", (r) => {
                if (CAMERA_ASSETS.test(r.url())) {
                    heavy.push(r.url());
                }
            });
            // How far each camera asset got, read back if the test fails.
            const loads = [];
            page.on("requestfinished", async (r) => {
                if (CAMERA_ASSETS.test(r.url())) {
                    const response = await r.response();
                    loads.push(`${response?.status()} ${r.url()}`);
                }
            });
            page.on("requestfailed", (r) => {
                if (CAMERA_ASSETS.test(r.url())) {
                    loads.push(`failed (${r.failure()?.errorText}) ${r.url()}`);
                }
            });
            await page.getByRole("button", { name: "Starta kameran" }).click();
            if (!webgl) {
                await expect(page.getByRole("alert")).toContainText(
                    "kan inte köra handigenkänningen",
                );
                await expect(
                    page.getByRole("button", { name: "Starta kameran" }),
                ).toBeVisible();
                await expectCleanState(page, csp);
                expect(heavy).toEqual([]);
                return;
            }
            const score = page.getByText(/^Likhet med referensen: \d+ %/u);
            let pixels = null;
            try {
                // Loading the model can take a while on a slow runner.
                await expect(
                    page.locator(".handshape__placeholder"),
                ).toHaveCount(0, { timeout: 90_000 });
                pixels = await cameraPixels(page);
                if (pixels.source > 0 && pixels.webgl === 0) {
                    // The fake camera has a picture, but the engine hands
                    // WebGL, and so the model, a black one: no hand can be
                    // found, and the page must say so rather than guess.
                    await expect(
                        page.getByText(/^Ingen hand syns/u),
                    ).toBeVisible();
                } else {
                    await expect(score).toBeVisible({ timeout: 60_000 });
                }
            } catch (error) {
                const shown = await page.locator("main").textContent();
                logged.push(
                    `test: at failure, the fake camera ${await fakeState()}`,
                );
                const camera = await page.evaluate(() =>
                    JSON.stringify(globalThis.fakeCamera ?? null),
                );
                const video = await page.evaluate(() => {
                    const v = document.querySelector("video.handshape__video");
                    return JSON.stringify(
                        v && {
                            stream: v.srcObject !== null,
                            paused: v.paused,
                            readyState: v.readyState,
                            time: v.currentTime,
                            size: `${v.videoWidth}x${v.videoHeight}`,
                        },
                    );
                });
                const read = JSON.stringify(pixels);
                const assets = [
                    ...heavy.map((u) => `requested ${u}`),
                    ...loads,
                ].join("\n");
                throw new Error(
                    `${error.message}\n\nThe page showed:\n${shown}\n\nThe fake camera: ${camera}\n\nThe page's video: ${video}\n\nThe camera through a 2D canvas and WebGL: ${read}\n\nThe camera assets:\n${assets}\n\nIt logged:\n${logged.join("\n")}`,
                    { cause: error },
                );
            }
            await expect(
                page.getByRole("button", { name: "Stäng av kameran" }),
            ).toBeVisible();
            await expectCleanState(page, csp);
            await page.getByRole("button", { name: "Jämför nu" }).click();
            await expect(page.getByRole("status")).toContainText(
                /(\d+ % likt referensen för B|Ingen hand syns)/u,
            );
            await page
                .getByRole("button", { name: "Stäng av kameran" })
                .click();
            await expect(page.getByRole("status")).toHaveText(
                "Kameran är avstängd.",
            );
            await expect(page.locator(".handshape__video")).toHaveJSProperty(
                "srcObject",
                null,
            );
            expect(requests.offOrigin()).toEqual([]);
            expect(posts).toEqual([]);
        },
    },
];

/**
 * Negative control: an image without alt text is
 * planted into the real app and the same axe gate must fail on it. Proves
 * the accessibility assertions can fail in every engine.
 * @param {import("@playwright/test").Page} page
 */
export async function axeNegativeControl(page) {
    await page.goto("/");
    await expect(
        page.getByRole("heading", { level: 1, name: HOME_H1 }),
    ).toBeVisible();
    await page.evaluate(() => {
        const img = document.createElement("img");
        img.src = "/media/hej.webp";
        img.id = "planted-missing-alt";
        document.querySelector("main")?.append(img);
    });
    return axeViolations(page, null);
}
