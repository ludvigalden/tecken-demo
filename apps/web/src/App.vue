<script setup lang="ts">
import { onBeforeUnmount, onMounted, useTemplateRef } from "vue";
import { useI18n } from "vue-i18n";
import { RouterLink, RouterView } from "vue-router";

/**
 * App shell: our own semantic header/main/footer. The header holds the
 * name and the four things a visitor comes to do; the footer holds the
 * pages about the service. A skip link reaches the main region; route
 * views move focus to their heading on navigation (see router.ts).
 */

const { t } = useI18n();

const links = [
    { to: "/", label: "nav.home" },
    { to: "/handalfabetet", label: "nav.alphabet" },
    { to: "/fingerstavning", label: "nav.fingerspelling" },
    { to: "/ova", label: "nav.practice" },
] as const;

const footerLinks = [
    { to: "/om", label: "nav.about" },
    { to: "/kallor", label: "nav.sources" },
    { to: "/tillganglighet", label: "nav.accessibility" },
] as const;

/* The header is sticky and its height changes as the navigation wraps:
 * publish it, so scroll targets and the sticky player stop below it. */
const header = useTemplateRef<HTMLElement>("header");
let headerObserver: ResizeObserver | undefined;

onMounted(() => {
    const element = header.value;
    if (!element || typeof ResizeObserver === "undefined") {
        return;
    }
    headerObserver = new ResizeObserver(() => {
        document.documentElement.style.setProperty("--tecken-header-height", `${element.offsetHeight}px`);
    });
    headerObserver.observe(element);
});

onBeforeUnmount(() => headerObserver?.disconnect());
</script>

<template>
    <a class="skip-link" href="#main">{{ t("app.skipLink") }}</a>
    <header ref="header" class="site-header">
        <div class="frame site-header__bar">
            <router-link to="/" class="brand">
                <span class="brand__text">
                    <span class="brand__name">{{ t("app.name") }}</span>
                    <span class="brand__tagline">{{ t("app.tagline") }}</span>
                </span>
            </router-link>
            <nav class="site-nav" :aria-label="t('app.navLabel')">
                <ul>
                    <li v-for="link in links" :key="link.to">
                        <router-link :to="link.to" :data-label="t(link.label)">{{ t(link.label) }}</router-link>
                    </li>
                </ul>
            </nav>
        </div>
    </header>
    <main id="main" class="site-main" tabindex="-1">
        <div class="frame">
            <router-view />
        </div>
    </main>
    <footer class="site-footer">
        <div class="frame site-footer__inner">
            <p>{{ t("app.footer") }}</p>
            <nav :aria-label="t('app.footerNavLabel')">
                <ul class="site-footer__links">
                    <li v-for="link in footerLinks" :key="link.to">
                        <router-link :to="link.to">{{ t(link.label) }}</router-link>
                    </li>
                </ul>
            </nav>
        </div>
    </footer>
</template>
