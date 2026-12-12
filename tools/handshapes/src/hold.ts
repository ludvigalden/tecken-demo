/**
 * Finds the held handshape in a letter recording.
 *
 * The input is the hand landmarks of a recording's frames, as MediaPipe's
 * Hand Landmarker gives them (null where it found no hand). A letter is a
 * hand that comes up, holds a shape, and goes down again; the hold is the
 * longest run of frames in which the fingers' bends stay within a few
 * degrees and the hand stays within a fraction of its own size. The
 * reference is the hold's most typical frame, so no averaged hand is made
 * up that the signer never showed.
 */

export type Point = readonly [number, number, number];
export type Landmarks = readonly Point[];

export interface Frame {
    /** The model's handedness label, which assumes a mirrored picture. */
    readonly hand: string;
    readonly landmarks: Landmarks;
}

export interface HoldOptions {
    /** Largest spread of any finger's bend within the hold, in degrees. */
    readonly maxBendRange: number;
    /** Largest move of the wrist within the hold, in palm lengths. */
    readonly maxDrift: number;
}

export const HOLD_DEFAULTS: HoldOptions = { maxBendRange: 25, maxDrift: 0.3 };

const CHAINS = [
    [0, 1, 2, 3, 4],
    [0, 5, 6, 7, 8],
    [0, 9, 10, 11, 12],
    [0, 13, 14, 15, 16],
    [0, 17, 18, 19, 20],
] as const;

function at(lm: Landmarks, i: number): Point {
    return lm[i] ?? [0, 0, 0];
}

function sub(a: Point, b: Point): Point {
    return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function norm(v: Point): number {
    return Math.hypot(v[0], v[1], v[2]);
}

function angle(a: Point, b: Point): number {
    const d = norm(a) * norm(b);
    if (d === 0) {
        return 0;
    }
    const cos = (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / d;
    return (Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI;
}

/** Each finger's total bend along its joints, thumb first, in degrees. */
export function bends(lm: Landmarks): number[] {
    return CHAINS.map((chain) => {
        let total = 0;
        for (let i = 1; i < chain.length - 1; i++) {
            total += angle(
                sub(at(lm, chain[i] ?? 0), at(lm, chain[i - 1] ?? 0)),
                sub(at(lm, chain[i + 1] ?? 0), at(lm, chain[i] ?? 0)),
            );
        }
        return total;
    });
}

/** Wrist to the middle finger's base joint: the hand's own unit of size. */
export function palmLength(lm: Landmarks): number {
    return norm(sub(at(lm, 9), at(lm, 0)));
}

/**
 * The longest run of frames that hold one shape in one place, as
 * `[start, end)`, or null when no frame has a hand. Only frames with the
 * recording's main hand (its most frequent label) count.
 */
export function findHold(
    frames: ReadonlyArray<Frame | null>,
    options: HoldOptions = HOLD_DEFAULTS,
): readonly [number, number] | null {
    const counts = new Map<string, number>();
    for (const f of frames) {
        if (f) {
            counts.set(f.hand, (counts.get(f.hand) ?? 0) + 1);
        }
    }
    const main = [...counts].toSorted((a, b) => b[1] - a[1])[0]?.[0];
    if (main === undefined) {
        return null;
    }
    const usable = frames.map((f) => (f && f.hand === main ? f : null));
    let best: readonly [number, number] | null = null;
    for (let i = 0; i < usable.length; i++) {
        const first = usable[i];
        if (!first) {
            continue;
        }
        const low = bends(first.landmarks);
        const high = [...low];
        const wrist = at(first.landmarks, 0);
        let end = i + 1;
        for (; end < usable.length; end++) {
            const next = usable[end];
            if (!next) {
                break;
            }
            const b = bends(next.landmarks);
            const lo = low.map((v, k) => Math.min(v, b[k] ?? v));
            const hi = high.map((v, k) => Math.max(v, b[k] ?? v));
            const drift =
                norm(sub(at(next.landmarks, 0), wrist)) /
                (palmLength(next.landmarks) || 1);
            if (
                hi.some((v, k) => v - (lo[k] ?? v) > options.maxBendRange) ||
                drift > options.maxDrift
            ) {
                break;
            }
            low.splice(0, low.length, ...lo);
            high.splice(0, high.length, ...hi);
        }
        if (!best || end - i > best[1] - best[0]) {
            best = [i, end];
        }
    }
    return best;
}

/** The frame whose finger bends are closest to all the others'. */
export function medoid(frames: readonly Frame[]): Frame | null {
    let best: Frame | null = null;
    let bestCost = Infinity;
    const all = frames.map((f) => bends(f.landmarks));
    for (const [i, f] of frames.entries()) {
        const mine = all[i] ?? [];
        const cost = all.reduce(
            (sum, other) =>
                sum +
                other.reduce((s, v, k) => s + Math.abs(v - (mine[k] ?? 0)), 0),
            0,
        );
        if (cost < bestCost) {
            bestCost = cost;
            best = f;
        }
    }
    return best;
}

function round4(n: number): number {
    return Math.round(n * 1e4) / 1e4;
}

/**
 * The landmarks with the wrist at the origin and the palm one unit long,
 * rounded to four decimals: where the signer's hand was in the picture,
 * and how large, is not kept.
 */
export function normalise(lm: Landmarks): Point[] {
    const wrist = at(lm, 0);
    const scale = palmLength(lm) || 1;
    return lm.map((p) => {
        const d = sub(p, wrist);
        return [
            round4(d[0] / scale),
            round4(d[1] / scale),
            round4(d[2] / scale),
        ] as const;
    });
}
