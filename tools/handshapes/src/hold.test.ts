import { describe, expect, it } from "vitest";
import type { Frame, Point } from "./hold";
import { bends, findHold, medoid, normalise, palmLength } from "./hold";

/** A flat hand at (x, y), fingers up, with every joint bent `curl` degrees. */
function hand(x: number, y: number, curl: number, size = 0.1): Point[] {
    const points: Point[] = [[x, y, 0]];
    for (let f = 0; f < 5; f++) {
        const px = x + (f - 2) * 0.2 * size;
        let py = y - size;
        let pz = 0;
        let a = 0;
        points.push([px, py, 0]);
        for (let j = 0; j < 3; j++) {
            a += (curl * Math.PI) / 180;
            py -= Math.cos(a) * 0.3 * size;
            pz += Math.sin(a) * 0.3 * size;
            points.push([px, py, pz]);
        }
    }
    return points;
}

const frame = (lm: Point[], label = "Right"): Frame => ({
    hand: label,
    landmarks: lm,
});

describe("bends", () => {
    it("is zero for straight fingers and grows with the curl", () => {
        expect(bends(hand(0.5, 0.5, 0))[2]).toBeLessThan(1);
        expect(bends(hand(0.5, 0.5, 30))[2]).toBeCloseTo(90, 3);
    });
});

describe("findHold", () => {
    it("finds the frames where the shape and place stay the same", () => {
        const frames = [
            null,
            frame(hand(0.5, 0.9, 0)),
            frame(hand(0.5, 0.7, 10)),
            frame(hand(0.5, 0.5, 30)),
            frame(hand(0.501, 0.5, 31)),
            frame(hand(0.5, 0.502, 29)),
            frame(hand(0.5, 0.501, 30)),
            frame(hand(0.5, 0.7, 5)),
            null,
        ];
        expect(findHold(frames)).toEqual([3, 7]);
    });

    it("breaks the hold when the hand moves, even if its shape does not", () => {
        const frames = [0.5, 0.48, 0.46, 0.4, 0.34, 0.28].map((y) =>
            frame(hand(0.5, y, 30)),
        );
        const hold = findHold(frames);
        expect(hold).not.toBeNull();
        expect((hold?.[1] ?? 0) - (hold?.[0] ?? 0)).toBeLessThan(frames.length);
    });

    it("counts only the recording's main hand", () => {
        const frames = [
            frame(hand(0.5, 0.5, 30)),
            frame(hand(0.5, 0.5, 30), "Left"),
            frame(hand(0.5, 0.5, 30)),
            frame(hand(0.5, 0.5, 30)),
        ];
        expect(findHold(frames)).toEqual([2, 4]);
    });

    it("is null when no frame has a hand", () => {
        expect(findHold([null, null])).toBeNull();
    });
});

describe("medoid", () => {
    it("picks a real frame from the middle of the hold", () => {
        const frames = [
            frame(hand(0.5, 0.5, 20)),
            frame(hand(0.5, 0.5, 30)),
            frame(hand(0.5, 0.5, 40)),
        ];
        expect(medoid(frames)).toBe(frames[1]);
        expect(medoid([])).toBeNull();
    });
});

describe("normalise", () => {
    it("keeps the shape but not the place or size", () => {
        const small = normalise(hand(0.2, 0.3, 25, 0.05));
        const large = normalise(hand(0.7, 0.6, 25, 0.2));
        expect(small[0]).toEqual([0, 0, 0]);
        expect(palmLength(small)).toBeCloseTo(1, 3);
        for (const [i, p] of small.entries()) {
            for (const [k, v] of p.entries()) {
                expect(v).toBeCloseTo(large[i]?.[k] ?? NaN, 3);
            }
        }
    });
});
