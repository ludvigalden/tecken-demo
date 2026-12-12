<script setup lang="ts">
import { useI18n } from "vue-i18n";
import { RouterLink } from "vue-router";
import counts from "../generated/counts.json";
import "../styles/cards.scss";

/**
 * The start page below the search: what a visitor can do here, how much
 * there is (counted from content/ at build time), and the three promises
 * Tecken keeps. Shown only while no search is under way.
 */
const { t } = useI18n();

const features = [
    { to: "/handalfabetet", key: "alphabet" },
    { to: "/fingerstavning", key: "spell" },
    { to: "/ova", key: "practice" },
    { to: "/handform", key: "camera" },
] as const;
</script>

<template>
    <section class="section" aria-labelledby="home-do">
        <h2 id="home-do">{{ t("home.doHeading") }}</h2>
        <ul class="feature-grid">
            <li v-for="(feature, i) in features" :key="feature.key" class="feature">
                <span class="feature__number" aria-hidden="true">{{ String(i + 1).padStart(2, "0") }}</span>
                <h3>
                    <router-link :to="feature.to">{{ t(`home.features.${feature.key}.title`) }}</router-link>
                </h3>
                <p>{{ t(`home.features.${feature.key}.body`, { letters: counts.letters, signs: counts.signs }) }}</p>
            </li>
        </ul>
        <dl class="stats">
            <div>
                <dt>{{ t("home.stats.letters") }}</dt>
                <dd>{{ counts.letters }}</dd>
            </div>
            <div>
                <dt>{{ t("home.stats.signs") }}</dt>
                <dd>{{ counts.signs }}</dd>
            </div>
            <div>
                <dt>{{ t("home.stats.clips") }}</dt>
                <dd>{{ counts.clips }}</dd>
            </div>
        </dl>
    </section>

    <section class="section" aria-labelledby="home-promises">
        <h2 id="home-promises">{{ t("home.promisesHeading") }}</h2>
        <ol class="steps">
            <li>
                <strong>{{ t("home.promises.recorded.title") }}</strong>
                <span>{{ t("home.promises.recorded.body") }}</span>
            </li>
            <li>
                <strong>{{ t("home.promises.sourced.title") }}</strong>
                <span>{{ t("home.promises.sourced.body") }}</span>
            </li>
            <li>
                <strong>{{ t("home.promises.private.title") }}</strong>
                <span>{{ t("home.promises.private.body") }}</span>
            </li>
        </ol>
    </section>
</template>
