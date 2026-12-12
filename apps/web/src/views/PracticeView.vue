<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef } from "vue";
import { FButton } from "@fkui/vue";
import TLiveStatus from "@ludvigalden-demo/tecken-design-system/components/TLiveStatus.vue";
import { useI18n } from "vue-i18n";
import { RouterLink, useRoute } from "vue-router";
import PracticeQuestion from "../components/PracticeQuestion.vue";
import ProgressMeter from "../components/ProgressMeter.vue";
import "../styles/cards.scss";
import "../styles/learning.scss";
import type { Card, DeckChoice } from "../stores/practice";
import {
    DECK,
    DECK_CHOICES,
    cardsFor,
    displayText,
    letterSlug,
    nextCard,
    summarize,
    usePracticeStore,
} from "../stores/practice";

/**
 * Practice: choose what (the alphabet, signs and phrases, or both) and how
 * (choose the answer, or flashcards), then a round of up to ten clips.
 * Which clip comes next is the practice store's scheduler: clips not known
 * yet come back sooner. Progress stays in this browser only.
 *
 * `?lek=bokstaver|tecken|alla` preselects what to practise, so other pages
 * can link straight to it.
 */

const ROUND = 10;
const QUERY_DECK: Record<string, DeckChoice> = {
    bokstaver: "letters",
    tecken: "signs",
    alla: "all",
};

const { t } = useI18n();
const route = useRoute();
const practice = usePracticeStore();

const deckChoice = ref<DeckChoice>(QUERY_DECK[String(route.query.lek)] ?? "letters");
const MODES = ["choice", "card"] as const;
const mode = ref<(typeof MODES)[number]>("choice");
const phase = ref<"setup" | "question" | "summary">("setup");
const card = ref<Card | undefined>();
const number = ref(0);
const results = ref<Array<{ card: Card; known: boolean }>>([]);
const status = ref("");
const question = useTemplateRef<InstanceType<typeof PracticeQuestion>>("question");
const summaryHeading = useTemplateRef<HTMLElement>("summaryHeading");
const setupHeading = useTemplateRef<HTMLElement>("setupHeading");

const cards = computed(() => cardsFor(deckChoice.value));
const total = computed(() => Math.min(ROUND, cards.value.length));
const overall = computed(() => summarize(DECK, practice.progress));
const right = computed(() => results.value.filter((r) => r.known).length);
const toRepeat = computed(() => results.value.filter((r) => !r.known).map((r) => r.card));

async function ask(previousId?: string): Promise<void> {
    card.value = nextCard(cards.value, practice.progress, Date.now(), previousId);
    number.value += 1;
    phase.value = "question";
    status.value = "";
    await nextTick();
    question.value?.focus();
}

async function start(): Promise<void> {
    results.value = [];
    number.value = 0;
    await ask();
}

function onAnswered(known: boolean): void {
    if (!card.value) {
        return;
    }
    practice.record(card.value.id, known);
    results.value.push({ card: card.value, known });
    status.value = known ? t("practice.statusRight") : t("practice.statusWrong", { text: displayText(card.value) });
}

async function onNext(): Promise<void> {
    if (number.value >= total.value) {
        await finish();
        return;
    }
    await ask(card.value?.id);
}

async function finish(): Promise<void> {
    phase.value = "summary";
    status.value = "";
    await nextTick();
    summaryHeading.value?.focus();
}

async function change(): Promise<void> {
    phase.value = "setup";
    await nextTick();
    setupHeading.value?.focus();
}

function forget(): void {
    practice.forget();
    status.value = t("practice.forgotten");
}

function repeatLink(c: Card): string {
    return c.kind === "fingerspelling-letter"
        ? `/handalfabetet/${letterSlug(c)}`
        : `/?q=${encodeURIComponent(c.text_sv)}`;
}
</script>

<template>
    <div class="page-intro">
        <h1 class="t-focus-target" tabindex="-1">{{ t("practice.heading") }}</h1>
        <p class="lead">{{ t("practice.lead") }}</p>
    </div>

    <t-live-status :message="status" />

    <section v-if="phase === 'setup'" class="panel practice-setup" aria-labelledby="setup-heading">
        <h2 id="setup-heading" ref="setupHeading" class="t-focus-target" tabindex="-1">
            {{ t("practice.setupHeading") }}
        </h2>
        <div class="progress-summary">
            <p v-if="overall.seen === 0">{{ t("practice.progressNone") }}</p>
            <p v-else>
                {{ t("practice.progress", { seen: overall.seen, total: overall.total, learned: overall.learned }) }}
            </p>
            <progress-meter :value="overall.learned" :max="overall.total" />
        </div>
        <form class="practice-form" @submit.prevent="start">
            <fieldset class="choice-set">
                <legend>{{ t("practice.what") }}</legend>
                <label v-for="choice in DECK_CHOICES" :key="choice" class="option" :for="`deck-${choice}`">
                    <input :id="`deck-${choice}`" v-model="deckChoice" type="radio" name="deck" :value="choice" />
                    <span class="option__text">
                        <span class="option__title">{{ t(`practice.decks.${choice}`) }}</span>
                        <span class="option__hint">{{ t("practice.deckCount", { n: cardsFor(choice).length }) }}</span>
                    </span>
                </label>
            </fieldset>
            <fieldset class="choice-set">
                <legend>{{ t("practice.how") }}</legend>
                <label v-for="m in MODES" :key="m" class="option" :for="`mode-${m}`">
                    <input :id="`mode-${m}`" v-model="mode" type="radio" name="mode" :value="m" />
                    <span class="option__text">
                        <span class="option__title">{{ t(`practice.modes.${m}`) }}</span>
                        <span class="option__hint">{{ t(`practice.modes.${m}Hint`) }}</span>
                    </span>
                </label>
            </fieldset>
            <div class="actions">
                <f-button variant="primary" size="medium" type="submit">{{ t("practice.start") }}</f-button>
                <f-button v-if="overall.seen > 0" variant="tertiary" size="medium" type="button" @click="forget">
                    {{ t("practice.forget") }}
                </f-button>
            </div>
        </form>
        <p class="meta">{{ t("practice.privacy") }}</p>
    </section>

    <section v-else-if="phase === 'question' && card" class="panel" :aria-label="t('practice.roundLabel')">
        <practice-question
            ref="question"
            :key="`${card.id}-${number}`"
            :card
            :deck="DECK"
            :mode
            :number
            :total
            @answered="onAnswered"
            @next="onNext"
        />
        <p class="practice-quit">
            <button type="button" class="link-button" @click="finish">{{ t("practice.quit") }}</button>
        </p>
    </section>

    <section v-else-if="phase === 'summary'" class="panel practice-summary" aria-labelledby="summary-heading">
        <h2 id="summary-heading" ref="summaryHeading" class="t-focus-target" tabindex="-1">
            {{ results.length === 0 ? t("practice.summaryEmpty") : t("practice.summaryHeading") }}
        </h2>
        <template v-if="results.length > 0">
            <p class="score">
                <span class="score__number">{{ right }}</span>
                <span class="score__of">{{ t("practice.scoreOf", { total: results.length }) }}</span>
            </p>
            <p>{{ right === results.length ? t("practice.summaryAll") : t("practice.summarySome") }}</p>
            <template v-if="toRepeat.length > 0">
                <h3>{{ t("practice.repeatHeading") }}</h3>
                <ul class="repeat-list">
                    <li v-for="c in toRepeat" :key="c.id">
                        <router-link class="chip" :to="repeatLink(c)">{{ displayText(c) }}</router-link>
                    </li>
                </ul>
            </template>
            <p class="meta">
                {{ t("practice.progress", { seen: overall.seen, total: overall.total, learned: overall.learned }) }}
            </p>
        </template>
        <div class="actions">
            <f-button variant="primary" size="medium" type="button" @click="start">{{ t("practice.again") }}</f-button>
            <f-button variant="secondary" size="medium" type="button" @click="change">{{
                t("practice.change")
            }}</f-button>
        </div>
    </section>
</template>
