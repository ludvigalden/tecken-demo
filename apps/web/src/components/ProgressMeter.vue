<script setup lang="ts">
import { computed } from "vue";

/**
 * A slim bar for progress that the page also states in text, so it is
 * hidden from assistive technology. It is drawn in SVG so the fill's
 * width is an attribute: the CSP allows no inline style.
 */
const props = defineProps<{ value: number; max: number }>();
const percent = computed(() => (props.max > 0 ? Math.min(1, Math.max(0, props.value / props.max)) * 100 : 0));
</script>

<template>
    <svg class="meter" aria-hidden="true" focusable="false">
        <rect class="meter__fill" x="0" y="0" height="100%" :width="`${percent}%`" />
    </svg>
</template>
