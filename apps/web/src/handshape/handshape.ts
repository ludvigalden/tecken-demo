/**
 * Compares a hand seen by the camera with a reference handshape.
 *
 * Both sides come from the same model (MediaPipe Hand Landmarker): the
 * references from the letter recordings (tools/handshapes), the live hand
 * from the visitor's camera. Only the shape of the hand is compared: how
 * far each finger is bent, how the fingers spread and where the thumb
 * lies, with the two coarse measures of orientation below. Position,
 * movement and everything else that makes a sign are not, so the result
 * is a similarity to one recording, never a judgement of correct signing.
 *
 * Two coarse measures of orientation are included, how the hand points
 * in the picture and how far the palm is turned from the camera, both
 * blind to left and right so either hand can be used.
 *
 * Everything here is plain arithmetic on 21 points, so it runs and is
 * tested without a browser.
 */

/** One landmark: x and y in image units (0–1), z relative depth. */
export type Point = readonly [number, number, number];

/** The model's 21 landmarks of one hand, wrist first. */
export type Landmarks = readonly Point[];

export const FINGERS = ["thumb", "index", "middle", "ring", "pinky"] as const;
export type Finger = (typeof FINGERS)[number];

/** Landmark indices of each finger, from its base joint to its tip. */
const CHAINS: Readonly<Record<Finger, readonly number[]>> = {
    thumb: [1, 2, 3, 4],
    index: [5, 6, 7, 8],
    middle: [9, 10, 11, 12],
    ring: [13, 14, 15, 16],
    pinky: [17, 18, 19, 20],
};

const WRIST = 0;

/** What the comparison measures of a hand, all in degrees or palm widths. */
export interface Features {
    /** Total bend of each finger along its joints, in degrees. */
    readonly bend: Readonly<Record<Finger, number>>;
    /** Angle between neighbouring fingers (index–middle, middle–ring, ring–pinky), in degrees. */
    readonly spread: readonly [number, number, number];
    /** Thumb tip to the index finger's base joint, in palm lengths. */
    readonly thumbReach: number;
    /** How far the hand points away from straight up in the picture, 0–180 degrees, either side. */
    readonly pointing: number;
    /** How far the palm is turned away from facing the camera (or facing away), 0–90 degrees. */
    readonly turn: number;
}

/** How one finger compares, and what to do about it. */
export type FingerVerdict = "close" | "bend-more" | "straighten";

export interface Comparison {
    /** 0–1: how alike the two handshapes are. */
    readonly similarity: number;
    readonly fingers: Readonly<Record<Finger, FingerVerdict>>;
    /** True when the hand points or turns clearly otherwise than the reference. */
    readonly orientation: boolean;
}

/** A finger whose bend differs by less than this is "close". */
export const BEND_TOLERANCE = 35;
/** A bend difference at which a finger counts as entirely unlike. */
const BEND_SCALE = 90;
const SPREAD_SCALE = 40;
const REACH_SCALE = 0.8;
const POINTING_SCALE = 90;
const TURN_SCALE = 60;
/** A pointing or turn difference beyond these is worth a hint. */
const POINTING_TOLERANCE = 40;
const TURN_TOLERANCE = 35;

function sub(a: Point, b: Point): Point {
    return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function length(v: Point): number {
    return Math.hypot(v[0], v[1], v[2]);
}

function cross(a: Point, b: Point): Point {
    return [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ];
}

function angle(a: Point, b: Point): number {
    const la = length(a);
    const lb = length(b);
    if (la === 0 || lb === 0) {
        return 0;
    }
    const cos = (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (la * lb);
    return (Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI;
}

/** True when `lm` is a full set of 21 finite landmarks. */
export function isHand(lm: unknown): lm is Landmarks {
    return (
        Array.isArray(lm) &&
        lm.length === 21 &&
        lm.every(
            (p: unknown) =>
                Array.isArray(p) &&
                p.length === 3 &&
                p.every(
                    (n: unknown) => typeof n === "number" && Number.isFinite(n),
                ),
        )
    );
}

/**
 * The features of one hand. They are angles and ratios, so they do not
 * change with where the hand is in the picture, how large it is, how it
 * is turned in the picture's plane, or whether it is a left or a right
 * hand.
 */
export function features(lm: Landmarks): Features {
    const p = (i: number): Point => lm[i] ?? [0, 0, 0];
    const bendOf = (finger: Finger): number => {
        const chain = [WRIST, ...CHAINS[finger]];
        let total = 0;
        for (let i = 1; i < chain.length - 1; i++) {
            const a = sub(p(chain[i] ?? 0), p(chain[i - 1] ?? 0));
            const b = sub(p(chain[i + 1] ?? 0), p(chain[i] ?? 0));
            total += angle(a, b);
        }
        return total;
    };
    const direction = (finger: Finger): Point => {
        const chain = CHAINS[finger];
        return sub(p(chain[1] ?? 0), p(chain[0] ?? 0));
    };
    const up = sub(p(9), p(WRIST));
    const palm = length(up) || 1;
    const normal = cross(sub(p(5), p(WRIST)), sub(p(17), p(WRIST)));
    const facing = Math.abs(normal[2]) / (length(normal) || 1);
    return {
        bend: {
            thumb: bendOf("thumb"),
            index: bendOf("index"),
            middle: bendOf("middle"),
            ring: bendOf("ring"),
            pinky: bendOf("pinky"),
        },
        spread: [
            angle(direction("index"), direction("middle")),
            angle(direction("middle"), direction("ring")),
            angle(direction("ring"), direction("pinky")),
        ],
        thumbReach: length(sub(p(4), p(5))) / palm,
        // Picture y grows downwards, so "up" is (0, -1).
        pointing: angle([up[0], up[1], 0], [0, -1, 0]),
        turn: (Math.acos(Math.min(1, facing)) * 180) / Math.PI,
    };
}

/** What to do about a finger bent `diff` degrees more than the reference. */
function verdict(diff: number): FingerVerdict {
    if (Math.abs(diff) < BEND_TOLERANCE) {
        return "close";
    }
    return diff < 0 ? "bend-more" : "straighten";
}

/** Compares a live hand with a reference; see the module comment. */
export function compare(live: Features, reference: Features): Comparison {
    const fingers = {} as Record<Finger, FingerVerdict>;
    const scores: number[] = [];
    for (const finger of FINGERS) {
        const diff = live.bend[finger] - reference.bend[finger];
        fingers[finger] = verdict(diff);
        scores.push(Math.max(0, 1 - Math.abs(diff) / BEND_SCALE));
    }
    const spreadDiff =
        live.spread.reduce(
            (sum, s, i) => sum + Math.abs(s - (reference.spread[i] ?? 0)),
            0,
        ) / 3;
    scores.push(Math.max(0, 1 - spreadDiff / SPREAD_SCALE));
    scores.push(
        Math.max(
            0,
            1 - Math.abs(live.thumbReach - reference.thumbReach) / REACH_SCALE,
        ),
    );
    const pointing = Math.abs(live.pointing - reference.pointing);
    const turn = Math.abs(live.turn - reference.turn);
    scores.push(Math.max(0, 1 - pointing / POINTING_SCALE));
    scores.push(Math.max(0, 1 - turn / TURN_SCALE));
    // The five fingers carry the shape; spread, thumb position, pointing
    // and turn weigh one finger each.
    const similarity = scores.reduce((a, b) => a + b, 0) / scores.length;
    return {
        similarity,
        fingers,
        orientation: pointing > POINTING_TOLERANCE || turn > TURN_TOLERANCE,
    };
}

/** Similarity as a whole percentage, for display. */
export function percent(similarity: number): number {
    return Math.round(Math.min(1, Math.max(0, similarity)) * 100);
}
