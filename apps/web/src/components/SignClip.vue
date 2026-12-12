<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from "vue";
import { useI18n } from "vue-i18n";
import type { Card } from "../stores/practice";
import { displayText } from "../stores/practice";

/**
 * One recorded clip with study controls: play and pause, play again, speed
 * (1×, ½×, ¼×), repeat and mirror.
 *
 * A11y contract:
 * - Every control is a real button; toggles say their state with
 *   aria-pressed, and the speed buttons form a labelled group.
 * - The clip never starts by itself when the visitor prefers reduced
 *   motion, and it can always be paused (WCAG 2.2.2), repeating or not.
 * - The caption is plain text under the picture, outside the mirrored
 *   video, so it never reads backwards. With `hideAnswer` (practice) it is
 *   left out, and on the letter clips a cover hides the letter the
 *   recording shows in its corner, until the question is answered.
 * - The clip has no sound; it is muted so browsers let it start.
 */

const props = defineProps<{
    card: Card;
    /** Start on mount (muted), unless reduced motion is preferred. */
    autoplay?: boolean;
    /** Practice: hide the caption and the letter the clip shows. */
    hideAnswer?: boolean;
    /** Practice: a smaller box and only play, again and speed, so the
     * answers below the clip stay in view. */
    compact?: boolean;
}>();

const { t } = useI18n();
const video = useTemplateRef<HTMLVideoElement>("video");
const playing = ref(false);
const rate = ref(1);
const loop = ref(false);
const mirror = ref(false);

const RATES = [1, 0.5, 0.25] as const;
const isLetter = computed(() => props.card.kind === "fingerspelling-letter");

function prefersReducedMotion(): boolean {
    return globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

function play(): void {
    const v = video.value;
    if (!v) {
        return;
    }
    v.muted = true;
    v.playbackRate = rate.value;
    const started = v.play();
    if (started && typeof started.catch === "function") {
        started.catch(() => undefined);
    }
}

function toggle(): void {
    if (playing.value) {
        video.value?.pause();
    } else {
        play();
    }
}

function restart(): void {
    if (video.value) {
        video.value.currentTime = 0;
    }
    play();
}

function setRate(value: number): void {
    rate.value = value;
    if (video.value) {
        video.value.playbackRate = value;
    }
}

watch(loop, (value) => {
    if (video.value) {
        video.value.loop = value;
    }
});

/* A new card (next letter, next question) starts from the beginning with
 * the same speed, repeat and mirror the visitor chose. */
watch(
    () => props.card.id,
    () => {
        const v = video.value;
        if (!v) {
            return;
        }
        v.load();
        v.playbackRate = rate.value;
        if (props.autoplay && !prefersReducedMotion()) {
            play();
        }
    },
);

onMounted(() => {
    if (props.autoplay && !prefersReducedMotion()) {
        play();
    }
});

onBeforeUnmount(() => {
    video.value?.pause();
});

const label = computed(() =>
    props.hideAnswer ? t("clip.hiddenLabel") : t("clip.label", { text: displayText(props.card) }),
);
</script>

<template>
    <div class="sign-clip" :class="{ 'sign-clip--compact': props.compact }">
        <figure class="sign-clip__figure">
            <div class="sign-clip__stage" :class="{ 'is-mirrored': mirror }" role="img" :aria-label="label">
                <video
                    ref="video"
                    class="sign-clip__video"
                    muted
                    playsinline
                    preload="auto"
                    :poster="props.card.poster ?? undefined"
                    @play="playing = true"
                    @pause="playing = false"
                    @ended="playing = false"
                    @loadedmetadata="video && (video.playbackRate = rate)"
                >
                    <source :src="props.card.mp4" type="video/mp4" />
                    <source :src="props.card.webm" type="video/webm" />
                </video>
                <span v-if="props.hideAnswer && isLetter" class="sign-clip__cover" aria-hidden="true">?</span>
            </div>
            <figcaption v-if="!props.hideAnswer" class="sign-clip__caption">{{ props.card.caption_text }}</figcaption>
        </figure>
        <div class="sign-clip__controls">
            <button type="button" class="sign-clip__button sign-clip__button--main" @click="toggle">
                {{ playing ? t("clip.pause") : t("clip.play") }}
            </button>
            <button type="button" class="sign-clip__button" @click="restart">{{ t("clip.again") }}</button>
            <div class="sign-clip__group" role="group" :aria-label="t('clip.speed')">
                <button
                    v-for="r in RATES"
                    :key="r"
                    type="button"
                    class="sign-clip__button sign-clip__button--seg"
                    :aria-pressed="rate === r"
                    :aria-label="t('clip.rate', { rate: t(`clip.rates.${String(r).replace('.', '_')}`) })"
                    @click="setRate(r)"
                >
                    {{ t(`clip.rates.${String(r).replace(".", "_")}`) }}
                </button>
            </div>
            <!-- The two settings wrap as one pair, never one alone. -->
            <div v-if="!props.compact" class="sign-clip__settings">
                <button type="button" class="sign-clip__button" :aria-pressed="loop" @click="loop = !loop">
                    {{ t("clip.loop") }}
                </button>
                <button type="button" class="sign-clip__button" :aria-pressed="mirror" @click="mirror = !mirror">
                    {{ t("clip.mirror") }}
                </button>
            </div>
        </div>
    </div>
</template>
