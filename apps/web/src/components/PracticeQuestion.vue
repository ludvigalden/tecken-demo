<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef } from "vue";
import { FButton } from "@fkui/vue";
import { useI18n } from "vue-i18n";
import type { Card } from "../stores/practice";
import { choicesFor, displayText } from "../stores/practice";
import ProgressMeter from "./ProgressMeter.vue";
import SignClip from "./SignClip.vue";

/**
 * One practice question about one clip, in either mode:
 * - "choice": four answers to choose from; the clip's answer is shown
 *   after the choice, right or not.
 * - "card": a flashcard; the visitor thinks of the answer, turns the card
 *   and says whether they knew it.
 *
 * A11y contract:
 * - The question is a heading that takes focus when the question appears,
 *   so a screen reader starts at it and keyboard users start near it.
 * - Answers are buttons. After an answer they stay focusable (aria-disabled,
 *   not disabled), so focus is never lost; each marks right or wrong with
 *   a word and a symbol, never by colour alone.
 * - The verdict is a focused, labelled message (and the page's live status
 *   says it too), followed by the button that moves on.
 */

const props = defineProps<{
    card: Card;
    deck: readonly Card[];
    mode: "choice" | "card";
    number: number;
    total: number;
}>();

const emit = defineEmits<{
    answered: [known: boolean];
    next: [];
}>();

const { t } = useI18n();
const choices = computed(() => choicesFor(props.card, props.deck));
const chosen = ref<string | null>(null);
const turned = ref(false);
const known = ref<boolean | null>(null);
const verdict = useTemplateRef<HTMLElement>("verdict");
const heading = useTemplateRef<HTMLElement>("heading");
const isLetter = computed(() => props.card.kind === "fingerspelling-letter");
const answered = computed(() => known.value !== null);

async function settle(value: boolean): Promise<void> {
    known.value = value;
    emit("answered", value);
    await nextTick();
    verdict.value?.focus();
}

async function choose(option: Card): Promise<void> {
    if (answered.value) {
        return;
    }
    chosen.value = option.id;
    await settle(option.id === props.card.id);
}

async function turn(): Promise<void> {
    turned.value = true;
    await nextTick();
    verdict.value?.focus();
}

function mark(option: Card): "right" | "wrong" | null {
    if (!answered.value) {
        return null;
    }
    if (option.id === props.card.id) {
        return "right";
    }
    return option.id === chosen.value ? "wrong" : null;
}

defineExpose({ focus: () => heading.value?.focus() });
</script>

<template>
    <div class="question">
        <div class="question__head">
            <p class="eyebrow">{{ t("practice.questionOf", { n: props.number, total: props.total }) }}</p>
            <progress-meter :value="props.number - 1" :max="props.total" />
            <h2 ref="heading" class="t-focus-target" tabindex="-1">
                {{ isLetter ? t("practice.askLetter") : t("practice.askSign") }}
            </h2>
        </div>

        <sign-clip :card="props.card" :hide-answer="!answered && !turned" autoplay compact />

        <template v-if="props.mode === 'choice'">
            <ul class="choices" :class="{ 'choices--letters': isLetter }">
                <li v-for="option in choices" :key="option.id">
                    <button
                        type="button"
                        class="choice"
                        :class="mark(option) && `choice--${mark(option)}`"
                        :aria-disabled="answered ? 'true' : undefined"
                        @click="choose(option)"
                    >
                        <span class="choice__text">{{ displayText(option) }}</span>
                        <span v-if="mark(option) === 'right'" class="choice__mark">
                            <span aria-hidden="true">✓</span> {{ t("practice.markRight") }}
                        </span>
                        <span v-else-if="mark(option) === 'wrong'" class="choice__mark">
                            <span aria-hidden="true">✗</span> {{ t("practice.markWrong") }}
                        </span>
                    </button>
                </li>
            </ul>
        </template>

        <template v-else>
            <f-button v-if="!turned" variant="primary" size="medium" type="button" @click="turn">
                {{ t("practice.turn") }}
            </f-button>
            <div v-else-if="!answered" ref="verdict" class="verdict" tabindex="-1">
                <p class="verdict__answer">{{ t("practice.answerIs", { text: displayText(props.card) }) }}</p>
                <p class="verdict__ask">{{ t("practice.didYouKnow") }}</p>
                <div class="actions">
                    <f-button variant="primary" size="medium" type="button" @click="settle(true)">
                        {{ t("practice.knew") }}
                    </f-button>
                    <f-button variant="secondary" size="medium" type="button" @click="settle(false)">
                        {{ t("practice.notYet") }}
                    </f-button>
                </div>
            </div>
        </template>

        <div
            v-if="answered"
            ref="verdict"
            class="verdict"
            :class="known ? 'verdict--right' : 'verdict--wrong'"
            tabindex="-1"
        >
            <p class="verdict__title">
                <span aria-hidden="true">{{ known ? "✓" : "↻" }}</span>
                {{
                    props.mode === "choice"
                        ? known
                            ? t("practice.right", { text: displayText(props.card) })
                            : t("practice.wrong", { text: displayText(props.card) })
                        : known
                          ? t("practice.cardKnown")
                          : t("practice.cardAgain")
                }}
            </p>
            <p class="verdict__hint">{{ known ? t("practice.rightHint") : t("practice.wrongHint") }}</p>
            <f-button variant="primary" size="medium" type="button" @click="emit('next')">
                {{ props.number < props.total ? t("practice.next") : t("practice.finish") }}
            </f-button>
        </div>
    </div>
</template>
