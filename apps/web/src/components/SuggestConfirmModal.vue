<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { FModal } from "@fkui/vue";
import TProvenanceBadge from "@ludvigalden-demo/tecken-design-system/components/TProvenanceBadge.vue";
import type { Utterance } from "../api/client";
import { quotedPhrase } from "./quoted-phrase";

/**
 * Mode B confirm. The root element is the FKUI modal, opened through the
 * `@fkui/vue` openModal API (never placed in another component's template).
 * It resolves with reason "confirm" or "dismiss"/"close". FKUI traps focus
 * while open and restores it to the triggering control on close.
 *
 * The title asks a question, Menade du ”jag behöver tvätta lite”?, so the
 * phrase drops its own closing full stop, question or exclamation mark
 * inside the quotation marks.
 *
 * It is a plain FModal, not FConfirmModal: FConfirmModal always draws the
 * warning shelf (a dark orange bar), which is FKUI's look for a risky
 * confirmation, and a suggestion is an ordinary question. The buttons are
 * the ones FConfirmModal would draw, in FKUI's default order (secondary
 * first in the markup).
 */

const props = defineProps<{
    /** The suggested supported utterance. */
    suggestion: Utterance;
}>();

const emit = defineEmits<{
    close: [result: { reason: string }];
}>();

const { t } = useI18n();

const heading = computed(() => t("suggest.heading", { text: quotedPhrase(props.suggestion.text_sv) }));

function close(reason: string): void {
    emit("close", { reason });
}
</script>

<template>
    <f-modal is-open :ariaCloseText="t('suggest.close')" @close="close('close')">
        <template #header>{{ heading }}</template>
        <template #content>
            <p>{{ t("suggest.body") }}</p>
            <t-provenance-badge status="recorded" :source-label="t('provenance.recorded')" />
        </template>
        <template #footer>
            <div class="button-group">
                <button type="button" class="button button--secondary button-group__item" @click="close('dismiss')">
                    <span>{{ t("suggest.dismiss") }}</span>
                </button>
                <button type="button" class="button button--primary button-group__item" @click="close('confirm')">
                    <span>{{ t("suggest.confirm") }}</span>
                </button>
            </div>
        </template>
    </f-modal>
</template>
