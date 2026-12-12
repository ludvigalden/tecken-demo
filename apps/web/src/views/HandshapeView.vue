<script setup lang="ts">
import { computed, onBeforeUnmount, ref, useTemplateRef, watch } from "vue";
import { FButton } from "@fkui/vue";
import TLiveStatus from "@ludvigalden-demo/tecken-design-system/components/TLiveStatus.vue";
import { useI18n } from "vue-i18n";
import { RouterLink, useRoute } from "vue-router";
import ClipCredit from "../components/ClipCredit.vue";
import ProgressMeter from "../components/ProgressMeter.vue";
import SignClip from "../components/SignClip.vue";
import type { Comparison, Features } from "../handshape/handshape";
import { FINGERS, compare, features, isHand, percent } from "../handshape/handshape";
import type { Detection, Landmarker } from "../handshape/landmarker";
import { canRunLandmarker, loadLandmarker } from "../handshape/landmarker";
import references from "../handshape/references.json";
import "../styles/cards.scss";
import "../styles/handshape.scss";
import "../styles/learning.scss";
import { cardsFor, displayText, letterSlug } from "../stores/practice";

/**
 * Handshape practice with the camera, strictly opt-in: the camera, the
 * hand-tracking library and its model are all off until the visitor
 * presses "Starta kameran". The picture is processed in the browser and
 * never sent or stored. The result is a similarity to one recorded
 * reference handshape, never a judgement of correct signing; letters made
 * with a movement are not offered, since one frame cannot show them.
 */

const { t } = useI18n();
const route = useRoute();

const letters = cardsFor("letters");
const referenceOf = new Map(references.letters.map((r) => [r.id, r]));
const judgeable = letters.filter((c) => referenceOf.get(c.id)?.judgeable === true);
const notJudgeable = letters.filter((c) => referenceOf.get(c.id)?.judgeable !== true);

const card = computed(() => {
    const slug = route.params.bokstav;
    return judgeable.find((c) => letterSlug(c) === slug) ?? judgeable[0];
});
/** A letter named in the URL that cannot be compared, if any. */
const unavailable = computed(() => notJudgeable.find((c) => letterSlug(c) === route.params.bokstav));
const target = computed<Features | null>(() => {
    const lm = card.value ? referenceOf.get(card.value.id)?.landmarks : undefined;
    return isHand(lm) ? features(lm) : null;
});

type Phase = "off" | "starting" | "on";
type Problem = "denied" | "none" | "unsupported" | "webgl" | "picture" | "model";

/** How long a started camera may take to show its first picture. */
const PICTURE_TIMEOUT_MS = 10_000;
const phase = ref<Phase>("off");
const problem = ref<Problem | null>(null);
const seen = ref(false);
const result = ref<Comparison | null>(null);
const announcement = ref("");

const video = useTemplateRef<HTMLVideoElement>("camera");
let stream: MediaStream | null = null;
let landmarker: Landmarker | null = null;
let frame = 0;
let last = 0;
let misses = 0;
let smoothed = 0;

/** At most ten comparisons a second: enough to follow a hand, light on a phone. */
const INTERVAL_MS = 100;
/** After this many frames without a hand, say so. */
const MISSES_BEFORE_LOST = 5;

function band(similarity: number): "high" | "middle" | "low" {
    const p = percent(similarity);
    if (p >= 90) {
        return "high";
    }
    return p >= 75 ? "middle" : "low";
}

function tick(now: number): void {
    frame = requestAnimationFrame(tick);
    const v = video.value;
    if (!landmarker || !v || v.readyState < 2 || now - last < INTERVAL_MS || !target.value) {
        return;
    }
    last = now;
    let hand: Detection | null;
    try {
        hand = landmarker.detect(v, now);
    } catch {
        // A frame the landmarker cannot read will not be the last one:
        // stop, and say so, rather than report "no hand" forever.
        fail("model");
        return;
    }
    if (!hand) {
        misses += 1;
        if (misses >= MISSES_BEFORE_LOST) {
            seen.value = false;
            result.value = null;
        }
        return;
    }
    misses = 0;
    const c = compare(features(hand.landmarks), target.value);
    smoothed = seen.value ? smoothed * 0.6 + c.similarity * 0.4 : c.similarity;
    seen.value = true;
    result.value = { ...c, similarity: smoothed };
}

function problemOf(error: unknown): Problem {
    const name = error instanceof DOMException ? error.name : "";
    return name === "NotAllowedError" || name === "SecurityError" ? "denied" : "none";
}

/** Settles with `work`, or rejects once `ms` have passed. */
async function within<T>(work: Promise<T>, ms: number): Promise<T> {
    let timer = 0;
    const late = new Promise<never>((_resolve, reject) => {
        timer = window.setTimeout(() => {
            reject(new Error(`no result within ${ms} ms`));
        }, ms);
    });
    try {
        return await Promise.race([work, late]);
    } finally {
        clearTimeout(timer);
    }
}

/** Resolves once the video has a picture to show. */
function firstPicture(v: HTMLVideoElement): Promise<void> {
    if (v.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
        return Promise.resolve();
    }
    return new Promise((resolve) => {
        v.addEventListener("loadeddata", () => resolve(), { once: true });
    });
}

async function start(): Promise<void> {
    problem.value = null;
    if (!navigator.mediaDevices?.getUserMedia) {
        problem.value = "unsupported";
        return;
    }
    if (!canRunLandmarker()) {
        problem.value = "webgl";
        announcement.value = t("handshape.problems.webgl");
        return;
    }
    phase.value = "starting";
    announcement.value = t("handshape.starting");
    try {
        stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
            audio: false,
        });
    } catch (error) {
        phase.value = "off";
        problem.value = problemOf(error);
        announcement.value = t(`handshape.problems.${problem.value}`);
        return;
    }
    const v = video.value;
    if (v) {
        v.srcObject = stream;
        // A camera can start and still never deliver a picture; without a
        // limit the page would wait for it forever.
        try {
            await within(Promise.all([v.play(), firstPicture(v)]), PICTURE_TIMEOUT_MS);
        } catch {
            fail("picture");
            return;
        }
    }
    try {
        landmarker = await loadLandmarker();
    } catch {
        fail("model");
        return;
    }
    phase.value = "on";
    announcement.value = t("handshape.started");
    frame = requestAnimationFrame(tick);
}

/** Turns everything off and says what went wrong. */
function fail(why: "picture" | "model"): void {
    stop();
    problem.value = why;
    announcement.value = t(`handshape.problems.${why}`);
}

function stop(): void {
    cancelAnimationFrame(frame);
    for (const track of stream?.getTracks() ?? []) {
        track.stop();
    }
    stream = null;
    if (video.value) {
        video.value.srcObject = null;
    }
    seen.value = false;
    result.value = null;
    if (phase.value !== "off") {
        announcement.value = t("handshape.stopped");
    }
    phase.value = "off";
}

/** The result in words, for "Jämför nu" and for the live status. */
const summary = computed(() => {
    if (!seen.value || !result.value || !card.value) {
        return t("handshape.noHand");
    }
    const r = result.value;
    const tips = FINGERS.filter((f) => r.fingers[f] !== "close").map((f) =>
        t(`handshape.tips.${r.fingers[f]}`, { finger: t(`handshape.fingers.${f}`) }),
    );
    if (r.orientation) {
        tips.push(t("handshape.tips.orientation"));
    }
    return [
        t("handshape.summary", {
            percent: percent(r.similarity),
            band: t(`handshape.bands.${band(r.similarity)}`),
            letter: displayText(card.value),
        }),
        tips.length > 0 ? tips.join(" ") : t("handshape.allClose"),
    ].join(" ");
});

function compareNow(): void {
    // Re-set the text so the same result is announced again.
    announcement.value = "";
    queueMicrotask(() => {
        announcement.value = summary.value;
    });
}

watch(card, () => {
    seen.value = false;
    result.value = null;
});

onBeforeUnmount(stop);
</script>

<template>
    <div class="page-intro">
        <h1 class="t-focus-target" tabindex="-1">{{ t("handshape.heading") }}</h1>
        <p class="lead">{{ t("handshape.lead") }}</p>
    </div>

    <section class="panel handshape__facts" aria-labelledby="handshape-facts">
        <h2 id="handshape-facts">{{ t("handshape.factsHeading") }}</h2>
        <ul class="handshape__fact-list">
            <li>{{ t("handshape.facts.local") }}</li>
            <li>{{ t("handshape.facts.shapeOnly") }}</li>
            <li>{{ t("handshape.facts.notCorrect") }}</li>
            <li>{{ t("handshape.facts.download") }}</li>
        </ul>
    </section>

    <div class="handshape">
        <section class="panel handshape__reference" aria-labelledby="handshape-letter">
            <p class="eyebrow">{{ t("handshape.referenceEyebrow") }}</p>
            <h2 id="handshape-letter" class="alphabet__letter">
                <span class="visually-hidden">{{ t("alphabet.letterPrefix") }}</span>
                {{ card && displayText(card) }}
            </h2>
            <p v-if="unavailable && card" class="handshape__problem">
                {{ t("handshape.movingLetter", { letter: displayText(unavailable), fallback: displayText(card) }) }}
            </p>
            <sign-clip v-if="card" :card />
            <clip-credit v-if="card" :card />
        </section>

        <section class="panel handshape__camera" aria-labelledby="handshape-camera">
            <h2 id="handshape-camera">{{ t("handshape.cameraHeading") }}</h2>
            <div class="handshape__stage">
                <video ref="camera" class="handshape__video" muted playsinline aria-hidden="true"></video>
                <p v-if="phase !== 'on'" class="handshape__placeholder">
                    {{ phase === "starting" ? t("handshape.starting") : t("handshape.off") }}
                </p>
            </div>
            <div class="actions">
                <f-button v-if="phase === 'off'" variant="primary" size="medium" type="button" @click="start">
                    {{ t("handshape.start") }}
                </f-button>
                <f-button v-else variant="secondary" size="medium" type="button" @click="stop">
                    {{ t("handshape.stop") }}
                </f-button>
                <f-button v-if="phase === 'on'" variant="tertiary" size="medium" type="button" @click="compareNow">
                    {{ t("handshape.compareNow") }}
                </f-button>
            </div>
            <p v-if="problem" class="handshape__problem" role="alert">{{ t(`handshape.problems.${problem}`) }}</p>

            <div v-if="phase === 'on'" class="handshape__result">
                <p v-if="!seen" class="meta">{{ t("handshape.noHand") }}</p>
                <template v-else-if="result">
                    <p class="handshape__score">
                        {{ t("handshape.similarity", { percent: percent(result.similarity) }) }}
                        <span class="handshape__band">{{ t(`handshape.bands.${band(result.similarity)}`) }}</span>
                    </p>
                    <progress-meter :value="percent(result.similarity)" :max="100" />
                    <ul class="handshape__fingers">
                        <li
                            v-for="finger in FINGERS"
                            :key="finger"
                            :class="{ 'is-close': result.fingers[finger] === 'close' }"
                        >
                            <span class="handshape__finger">{{ t(`handshape.fingers.${finger}`) }}</span>
                            {{ t(`handshape.verdicts.${result.fingers[finger]}`) }}
                        </li>
                        <li :class="{ 'is-close': !result.orientation }">
                            <span class="handshape__finger">{{ t("handshape.orientation.label") }}</span>
                            {{ t(`handshape.orientation.${result.orientation ? "off" : "close"}`) }}
                        </li>
                    </ul>
                </template>
            </div>
            <!-- The score above is the visible result, and it follows the hand.
                 The status is for a screen reader alone: shown, it would keep the
                 reading of the moment "Jämför nu" was pressed beside a score that
                 has moved on. -->
            <div class="visually-hidden"><t-live-status :message="announcement" /></div>
        </section>
    </div>

    <nav class="section" :aria-label="t('handshape.lettersLabel')">
        <h2>{{ t("handshape.lettersHeading") }}</h2>
        <ul class="tiles">
            <li v-for="letter in judgeable" :key="letter.id">
                <router-link
                    class="tile"
                    :to="`/handform/${letterSlug(letter)}`"
                    :aria-current="letter.id === card?.id ? 'true' : undefined"
                >
                    <span class="tile__glyph">{{ displayText(letter) }}</span>
                </router-link>
            </li>
        </ul>
        <p class="meta">
            {{ t("handshape.notJudgeable", { letters: notJudgeable.map((c) => displayText(c)).join(", ") }) }}
        </p>
    </nav>
</template>
