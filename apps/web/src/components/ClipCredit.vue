<script setup lang="ts">
import { useI18n } from "vue-i18n";
import type { Card } from "../stores/practice";

/**
 * The attribution a clip's licence asks for, on one line beside the clip:
 * who made it, its licence and where it comes from, each a link. The full
 * list is on /kallor.
 */
defineProps<{ card: Card }>();
const { t } = useI18n();
</script>

<template>
    <p class="clip-credit">
        {{ t("credit.recording") }} {{ card.author }} ·
        <a :href="card.licence_url" rel="noopener noreferrer license">{{ card.licence }}</a> ·
        <a :href="card.source_url" rel="noopener noreferrer">{{ t("credit.source") }}</a>
    </p>
</template>
