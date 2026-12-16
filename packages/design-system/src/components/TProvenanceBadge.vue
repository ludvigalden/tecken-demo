<script setup lang="ts">
import { computed } from "vue";
import { FBadge, FIcon } from "@fkui/vue";

/**
 * A11y contract:
 * - Never colour alone: every status carries an icon and a Swedish text.
 * - The badge is a static label (not interactive); it adds no focus stop.
 * - Screen readers hear "Källa: <text>", not a colour name.
 *
 * The icons are FKUI's own signs for the same statuses, drawn as
 * FMessageBox draws them, inside a circle: a check for success, "i" for
 * info, an exclamation mark for warning. Each must name a symbol in
 * FKUI's sprite, or the badge keeps an empty gap where the icon should
 * be; a test checks every one.
 */

const props = defineProps<{
    /** Which provenance state the badge names. */
    status: "recorded" | "link-out" | "unsupported";
    /** Human-readable source name, e.g. "Wikimedia Commons". */
    sourceLabel: string;
}>();

const config = computed(() => {
    switch (props.status) {
        case "recorded":
            return { sign: "success", text: `Inspelad källa: ${props.sourceLabel}` };
        case "link-out":
            return { sign: "i", text: `Länk till källa: ${props.sourceLabel}` };
        default:
            return { sign: "alert", text: "Ingen inspelning — bara källhänvisning" };
    }
});
</script>

<template>
    <f-badge :status="status === 'recorded' ? 'success' : status === 'link-out' ? 'info' : 'warning'">
        <span class="t-badge-icon" :class="`t-badge-icon--${status}`">
            <f-icon name="circle" />
            <f-icon :name="config.sign" />
        </span>
        {{ config.text }}
    </f-badge>
</template>
