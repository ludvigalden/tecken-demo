import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Features, Landmarks, Point } from "./handshape";
import {
    BEND_TOLERANCE,
    FINGERS,
    compare,
    features,
    isHand,
    percent,
} from "./handshape";
import references from "./references.json";

/**
 * A made-up hand: the palm in the x–y plane, fingers pointing up (−y),
 * each joint bent `curl[finger]` degrees towards the palm (+z).
 */
function hand(curl: readonly number[]): Point[] {
    const points: Point[] = [[0, 0, 0]];
    const bases: Array<[number, number]> = [
        [-0.35, -0.3],
        [-0.25, -0.95],
        [0, -1],
        [0.22, -0.95],
        [0.42, -0.85],
    ];
    for (const [f, [bx, by]] of bases.entries()) {
        const spread = f === 0 ? -0.9 : (f - 2) * 0.12;
        let dir: Point = [Math.sin(spread), -Math.cos(spread), 0];
        let p: Point = [bx, by, 0];
        points.push(p);
        const bend = ((curl[f] ?? 0) * Math.PI) / 180 / 3;
        for (let j = 0; j < 3; j++) {
            // Rotate the direction towards +z by one joint's share.
            const horiz = Math.hypot(dir[0], dir[1]);
            const a = Math.atan2(dir[2], horiz) + bend;
            const ux = horiz === 0 ? 0 : dir[0] / horiz;
            const uy = horiz === 0 ? -1 : dir[1] / horiz;
            dir = [ux * Math.cos(a), uy * Math.cos(a), Math.sin(a)];
            p = [p[0] + dir[0] * 0.3, p[1] + dir[1] * 0.3, p[2] + dir[2] * 0.3];
            points.push(p);
        }
    }
    return points;
}

const OPEN = hand([0, 0, 0, 0, 0]);
const FIST = hand([60, 200, 200, 200, 200]);

function transform(lm: Landmarks, f: (p: Point) => Point): Point[] {
    return lm.map(f);
}

describe("features", () => {
    it("measures a straight finger as unbent and a curled one as bent", () => {
        const open = features(OPEN);
        const fist = features(FIST);
        expect(open.bend.index).toBeLessThan(20);
        expect(fist.bend.index).toBeGreaterThan(150);
    });

    it("does not change with position, size, in-plane turn or the other hand", () => {
        const base = features(FIST);
        const turn = Math.PI / 5;
        const moved = transform(FIST, ([x, y, z]) => [
            0.4 + 0.3 * (x * Math.cos(turn) - y * Math.sin(turn)),
            0.2 + 0.3 * (x * Math.sin(turn) + y * Math.cos(turn)),
            0.3 * z,
        ]);
        const mirrored = transform(FIST, ([x, y, z]) => [-x, y, z]);
        for (const other of [features(moved), features(mirrored)]) {
            for (const finger of FINGERS) {
                expect(other.bend[finger]).toBeCloseTo(base.bend[finger], 6);
            }
            expect(other.thumbReach).toBeCloseTo(base.thumbReach, 6);
        }
    });
});

describe("orientation", () => {
    it("tells a hand pointing up from one pointing sideways, but not left from right", () => {
        const up = features(OPEN);
        const sideways = features(transform(OPEN, ([x, y, z]) => [-y, x, z]));
        const mirrored = features(transform(OPEN, ([x, y, z]) => [-x, y, z]));
        expect(up.pointing).toBeLessThan(10);
        expect(sideways.pointing).toBeGreaterThan(80);
        expect(mirrored.pointing).toBeCloseTo(up.pointing, 6);
        expect(mirrored.turn).toBeCloseTo(up.turn, 6);
        expect(compare(sideways, up).orientation).toBe(true);
        expect(compare(mirrored, up).orientation).toBe(false);
    });
});

describe("compare", () => {
    it("finds a hand entirely like itself", () => {
        const c = compare(features(FIST), features(FIST));
        expect(percent(c.similarity)).toBe(100);
        expect(Object.values(c.fingers).every((v) => v === "close")).toBe(true);
    });

    it("says which fingers to bend or straighten", () => {
        const pointing = hand([60, 0, 200, 200, 200]);
        const c = compare(features(FIST), features(pointing));
        expect(c.fingers.index).toBe("straighten");
        expect(c.fingers.middle).toBe("close");
        const d = compare(features(pointing), features(FIST));
        expect(d.fingers.index).toBe("bend-more");
    });

    it("tolerates a small difference and scores a large one lower", () => {
        const near = hand([60, 200 - BEND_TOLERANCE / 2, 200, 200, 200]);
        const far = compare(features(OPEN), features(FIST)).similarity;
        const close = compare(features(near), features(FIST));
        expect(close.fingers.index).toBe("close");
        expect(close.similarity).toBeGreaterThan(0.9);
        expect(far).toBeLessThan(0.5);
    });
});

function sha256(path: string): string {
    return createHash("sha256")
        .update(readFileSync(new URL(path, import.meta.url)))
        .digest("hex");
}

describe("references", () => {
    it("were built from the committed model and letter clips", () => {
        expect(sha256("./hand_landmarker.task")).toBe(references.model.sha256);
        for (const [id, digest] of Object.entries(references.clips)) {
            expect(sha256(`../../../../content/media/${id}.mp4`), id).toBe(
                digest,
            );
        }
    });

    it("has one entry per letter of the alphabet, A–Ö", () => {
        expect(references.letters).toHaveLength(29);
    });

    it("gives every judgeable letter a full hand, and every other a reason", () => {
        for (const letter of references.letters) {
            if (letter.judgeable) {
                expect(isHand(letter.landmarks), letter.id).toBe(true);
            } else {
                expect(letter.reason, letter.id).toBeTruthy();
            }
        }
    });

    it("tells apart letters with different shapes", () => {
        const byId = new Map(references.letters.map((l) => [l.id, l]));
        const shape = (id: string): Features => {
            const lm = byId.get(id)?.landmarks;
            if (!isHand(lm)) {
                throw new Error(`no reference for ${id}`);
            }
            return features(lm);
        };
        // B (flat hand, fingers up) and S (fist) are far apart.
        expect(
            compare(shape("letter-b"), shape("letter-s")).similarity,
        ).toBeLessThan(0.75);
        expect(
            percent(compare(shape("letter-b"), shape("letter-b")).similarity),
        ).toBe(100);
    });
});
