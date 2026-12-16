<script setup lang="ts">
import { useI18n } from "vue-i18n";
import TProvenanceBadge from "@ludvigalden-demo/tecken-design-system/components/TProvenanceBadge.vue";
import type { UnsupportedResult } from "../stores/lookup";
import { quotedPhrase } from "./quoted-phrase";

/**
 * Unsupported input: say so plainly, list what is supported, and offer the
 * lexicon link-outs. Never a guess, never a translation.
 *
 * Every link-out goes to the same lexicon, so one "Länk till källa" badge
 * names it above the list rather than repeating it under each link.
 */
const props = defineProps<{ outcome: UnsupportedResult }>();
const { t } = useI18n();
</script>

<template>
    <t-provenance-badge status="unsupported" source-label="" />
    <p v-if="props.outcome.reason === 'negation'">{{ t("lookup.unsupportedNegation") }}</p>
    <p v-else-if="props.outcome.reason === 'empty'">{{ t("lookup.unsupportedEmpty") }}</p>
    <template v-else>
        <p>{{ t("lookup.unsupportedNoMatch") }}</p>
        <ul class="supported-list">
            <li v-for="text in props.outcome.supported" :key="text">
                <q>{{ quotedPhrase(text) }}</q>
            </li>
        </ul>
    </template>
    <h3>{{ t("lookup.linkOutsHeading") }}</h3>
    <p>{{ t("lookup.linkOutsNote") }}</p>
    <template v-if="props.outcome.link_outs.length > 0">
        <t-provenance-badge status="link-out" :source-label="t('provenance.linkOut')" />
        <ul class="link-out-list">
            <li v-for="link in props.outcome.link_outs" :key="link.id">
                <a :href="link.link_out_url" rel="noopener noreferrer">{{ link.text_sv }}</a>
            </li>
        </ul>
    </template>
</template>
