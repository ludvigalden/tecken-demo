<script setup lang="ts">
import { computed, nextTick, useTemplateRef, watch } from "vue";
import { useI18n } from "vue-i18n";
import { RouterLink, useRoute } from "vue-router";
import ClipCredit from "../components/ClipCredit.vue";
import SignClip from "../components/SignClip.vue";
import "../styles/cards.scss";
import "../styles/learning.scss";
import { LEARNED_BOX, cardsFor, displayText, letterSlug, usePracticeStore } from "../stores/practice";

/**
 * The manual alphabet A–Ö: every letter as a tile, and the chosen letter's
 * clip with study controls. The URL names the letter (/handalfabetet/b),
 * so a letter can be linked, and back and forward step through the
 * letters a visitor looked at. With no letter named, A is shown and waits
 * for play.
 */

const { t } = useI18n();
const route = useRoute();
const practice = usePracticeStore();
const letters = cardsFor("letters");

const index = computed(() => {
    const slug = route.params.bokstav;
    const i = letters.findIndex((c) => letterSlug(c) === slug);
    return Math.max(i, 0);
});
const card = computed(() => letters[index.value] ?? letters[0]);
const chosen = computed(() => typeof route.params.bokstav === "string" && route.params.bokstav !== "");
const previous = computed(() => letters[index.value - 1]);
const next = computed(() => letters[index.value + 1]);
const player = useTemplateRef<HTMLElement>("player");
const letterHeading = useTemplateRef<HTMLElement>("letterHeading");

/** The note explains the tiles' marks, so it waits until a tile has one. */
const anyPractised = computed(() => letters.some((letter) => status(letter.id) !== "new"));

function status(id: string): "learned" | "seen" | "new" {
    const box = practice.boxOf(id);
    if (box >= LEARNED_BOX) {
        return "learned";
    }
    return practice.progress[id] ? "seen" : "new";
}

/*
 * After a letter is chosen, the clip must be in view: on a phone the
 * player sits above the tiles, so it is brought into view and focus moves
 * to the letter's heading. On a wide screen the player is already beside
 * the tiles, and focus stays on the tile that was chosen.
 */
watch(
    () => route.params.bokstav,
    async () => {
        await nextTick();
        const box = player.value?.getBoundingClientRect();
        if (!(box && (box.top < 0 || box.top > innerHeight * 0.5))) {
            return;
        }

        player.value?.scrollIntoView({ block: "start" });
        letterHeading.value?.focus({ preventScroll: true });
    },
);
</script>

<template>
    <div class="page-intro">
        <h1 class="t-focus-target" tabindex="-1">{{ t("alphabet.heading") }}</h1>
        <p class="lead">{{ t("alphabet.lead") }}</p>
    </div>

    <div class="alphabet">
        <section ref="player" class="panel alphabet__player" aria-labelledby="letter-heading">
            <p class="eyebrow">{{ t("alphabet.position", { n: index + 1, total: letters.length }) }}</p>
            <h2 id="letter-heading" ref="letterHeading" class="alphabet__letter t-focus-target" tabindex="-1">
                <span class="visually-hidden">{{ t("alphabet.letterPrefix") }}</span>
                {{ card && displayText(card) }}
            </h2>
            <sign-clip v-if="card" :card :autoplay="chosen" />
            <nav class="alphabet__step" :aria-label="t('alphabet.stepLabel')">
                <router-link v-if="previous" class="step-link" :to="`/handalfabetet/${letterSlug(previous)}`">
                    <span aria-hidden="true">←</span>
                    <span class="visually-hidden">{{ t("alphabet.previous") }}</span>
                    {{ displayText(previous) }}
                </router-link>
                <span v-else></span>
                <router-link v-if="next" class="step-link" :to="`/handalfabetet/${letterSlug(next)}`">
                    <span class="visually-hidden">{{ t("alphabet.next") }}</span>
                    {{ displayText(next) }} <span aria-hidden="true">→</span>
                </router-link>
            </nav>
            <clip-credit v-if="card" :card />
        </section>

        <nav class="alphabet__tiles" :aria-label="t('alphabet.tilesLabel')">
            <ul class="tiles">
                <li v-for="letter in letters" :key="letter.id">
                    <router-link
                        class="tile"
                        :class="`tile--${status(letter.id)}`"
                        :to="`/handalfabetet/${letterSlug(letter)}`"
                        :aria-current="letter.id === card?.id ? 'true' : undefined"
                    >
                        <span class="tile__glyph">{{ displayText(letter) }}</span>
                        <span class="tile__status">
                            <span v-if="status(letter.id) === 'learned'" aria-hidden="true">✓ </span>
                            <span :class="{ 'visually-hidden': status(letter.id) === 'new' }">{{
                                t(`alphabet.status.${status(letter.id)}`)
                            }}</span>
                        </span>
                    </router-link>
                </li>
            </ul>
            <p v-if="anyPractised" class="meta">{{ t("alphabet.note") }}</p>
        </nav>
    </div>

    <section class="section" aria-labelledby="alphabet-next">
        <h2 id="alphabet-next">{{ t("alphabet.nextHeading") }}</h2>
        <ul class="feature-grid">
            <li class="feature">
                <h3>
                    <router-link to="/ova?lek=bokstaver">{{ t("alphabet.practiceLink") }}</router-link>
                </h3>
                <p>{{ t("alphabet.practiceBody") }}</p>
            </li>
            <li class="feature">
                <h3>
                    <router-link to="/fingerstavning">{{ t("alphabet.spellLink") }}</router-link>
                </h3>
                <p>{{ t("alphabet.spellBody") }}</p>
            </li>
            <li class="feature">
                <h3>
                    <router-link :to="`/handform/${card ? letterSlug(card) : ''}`">{{
                        t("alphabet.cameraLink")
                    }}</router-link>
                </h3>
                <p>{{ t("alphabet.cameraBody") }}</p>
            </li>
        </ul>
    </section>
</template>
