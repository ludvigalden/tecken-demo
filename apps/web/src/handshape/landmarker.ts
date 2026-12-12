/**
 * Loads MediaPipe's Hand Landmarker, from this site only, the first time
 * the visitor starts the camera. Nothing here runs before that: the
 * library, its WebAssembly and the model are fetched on demand, and the
 * camera picture never leaves the browser.
 */
import type { HandLandmarker } from "@mediapipe/tasks-vision";
import wasmLoaderPath from "@mediapipe/tasks-vision/vision_wasm_internal.js?url";
import wasmBinaryPath from "@mediapipe/tasks-vision/vision_wasm_internal.wasm?url";
import modelAssetPath from "./hand_landmarker.task?url";
import type { Point } from "./handshape";

export interface Detection {
    readonly landmarks: Point[];
}

export interface Landmarker {
    /** The hand in the video's current frame, or null when none is seen. */
    detect(video: HTMLVideoElement, at: number): Detection | null;
    close(): void;
}

let loading: Promise<Landmarker> | undefined;

/**
 * Whether this browser can run the landmarker at all. MediaPipe hands each
 * video frame to the model through WebGL 2, on its CPU path as well, and
 * draws on an OffscreenCanvas where there is one. Without WebGL 2 the
 * landmarker still loads, then fails on every frame.
 */
export function canRunLandmarker(): boolean {
    try {
        const canvas =
            typeof OffscreenCanvas === "function"
                ? new OffscreenCanvas(1, 1)
                : document.createElement("canvas");
        return canvas.getContext("webgl2") !== null;
    } catch {
        return false;
    }
}

async function create(): Promise<Landmarker> {
    const { HandLandmarker } = await import("@mediapipe/tasks-vision");
    const fileset = { wasmLoaderPath, wasmBinaryPath };
    const make = (delegate: "GPU" | "CPU"): Promise<HandLandmarker> =>
        HandLandmarker.createFromOptions(fileset, {
            baseOptions: { modelAssetPath, delegate },
            runningMode: "VIDEO",
            numHands: 1,
        });
    // The GPU is faster where WebGL works; the CPU path works everywhere.
    const landmarker = await make("GPU").catch(() => make("CPU"));
    return {
        detect(video, at) {
            const result = landmarker.detectForVideo(video, at);
            const hand = result.landmarks[0];
            return hand
                ? { landmarks: hand.map((p) => [p.x, p.y, p.z] as const) }
                : null;
        },
        close() {
            landmarker.close();
            loading = undefined;
        },
    };
}

/** The one landmarker of the page, loaded on first use. */
export function loadLandmarker(): Promise<Landmarker> {
    loading ??= create().catch((error: unknown) => {
        loading = undefined;
        throw error;
    });
    return loading;
}
