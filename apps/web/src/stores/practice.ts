import { computed, ref } from "vue";
import { defineStore } from "pinia";
import deckRecords from "../generated/deck.json";

/**
 * Practice progress, kept only in this browser (localStorage), never sent
 * anywhere. A Leitner scheduler: every card sits in a box 0–4; an answer
 * that was known moves it one box up and further away in time, one that
 * was not moves it back to box 1 and asks again soon. The box is what the
 * pages show as progress ("sitter" from box 3 up).
 */

export type CardKind = "fingerspelling-letter" | "single-sign" | "utterance";

export interface Card {
    id: string;
    kind: CardKind;
    text_sv: string;
    caption_text: string;
    duration_s: number;
    mp4: string;
    webm: string;
    captions: string;
    poster: string | null;
    author: string;
    licence: string;
    licence_url: string;
    source_url: string;
}

export const DECK: readonly Card[] = deckRecords as Card[];

/** Which cards a session draws from. */
export type DeckChoice = "letters" | "signs" | "all";

export const DECK_CHOICES: readonly DeckChoice[] = ["letters", "signs", "all"];

export function cardsFor(choice: DeckChoice, deck = DECK): Card[] {
    switch (choice) {
        case "letters":
            return deck.filter((c) => c.kind === "fingerspelling-letter");
        case "signs":
            return deck.filter((c) => c.kind !== "fingerspelling-letter");
        case "all":
            return [...deck];
    }
}

/** How a letter reads on screen: "B", "Å". */
export function displayText(card: Pick<Card, "kind" | "text_sv">): string {
    return card.kind === "fingerspelling-letter"
        ? card.text_sv.toLocaleUpperCase("sv")
        : card.text_sv.replace(/\.$/u, "");
}

/** The path segment of a letter's page: "a", "aring", "ouml". */
export function letterSlug(card: Pick<Card, "id">): string {
    return card.id.replace(/^letter-/u, "");
}

export interface CardProgress {
    /** Leitner box, 0 (new) to MAX_BOX. */
    box: number;
    /** When the card is next due (ms since epoch). */
    due: number;
    seen: number;
    known: number;
}

export type Progress = Record<string, CardProgress>;

export const MAX_BOX = 4;
/** A card in this box or higher counts as learned. */
export const LEARNED_BOX = 3;

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** Time until a card in each box is due again, after an answer. */
export const INTERVALS: readonly number[] = [
    0,
    2 * MINUTE,
    DAY,
    3 * DAY,
    7 * DAY,
];

/** The progress after one answer. */
export function review(
    previous: CardProgress | undefined,
    known: boolean,
    now: number,
): CardProgress {
    const box = known ? Math.min((previous?.box ?? 0) + 1, MAX_BOX) : 1;
    return {
        box,
        due: now + (INTERVALS[box] ?? 0),
        seen: (previous?.seen ?? 0) + 1,
        known: (previous?.known ?? 0) + (known ? 1 : 0),
    };
}

/**
 * The next card to ask: the most overdue one that was answered before;
 * otherwise a new one, in deck order; otherwise the one due soonest. The
 * card just asked is skipped while there is any other, so a wrong answer
 * is not asked again at once.
 */
export function nextCard(
    cards: readonly Card[],
    progress: Progress,
    now: number,
    previousId?: string,
): Card | undefined {
    const pool =
        cards.length > 1 ? cards.filter((c) => c.id !== previousId) : cards;
    const seen = pool.filter((c) => progress[c.id]);
    const due = seen
        .filter((c) => (progress[c.id]?.due ?? 0) <= now)
        .toSorted(
            (a, b) => (progress[a.id]?.due ?? 0) - (progress[b.id]?.due ?? 0),
        );
    if (due[0]) {
        return due[0];
    }
    const fresh = pool.find((c) => !progress[c.id]);
    if (fresh) {
        return fresh;
    }
    return seen.toSorted(
        (a, b) => (progress[a.id]?.due ?? 0) - (progress[b.id]?.due ?? 0),
    )[0];
}

/** A source of uniform numbers in [0, 1), like Math.random. */
export type Random = () => number;

function shuffle<T>(items: readonly T[], random: Random): T[] {
    const out = [...items];
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [out[i], out[j]] = [out[j] as T, out[i] as T];
    }
    return out;
}

/**
 * The answer choices for one question: the right card and up to
 * `count - 1` others of the same kind of card (letters against letters,
 * signs against signs), in random order.
 */
export function choicesFor(
    answer: Card,
    deck: readonly Card[],
    count = 4,
    random: Random = Math.random,
): Card[] {
    const letters = answer.kind === "fingerspelling-letter";
    const others = deck.filter(
        (c) =>
            c.id !== answer.id &&
            (c.kind === "fingerspelling-letter") === letters,
    );
    const picked = shuffle(others, random).slice(0, count - 1);
    return shuffle([answer, ...picked], random);
}

export interface ProgressSummary {
    total: number;
    seen: number;
    learned: number;
}

export function summarize(
    cards: readonly Card[],
    progress: Progress,
): ProgressSummary {
    let seen = 0;
    let learned = 0;
    for (const c of cards) {
        const p = progress[c.id];
        if (!p) {
            continue;
        }

        seen += 1;
        if (p.box >= LEARNED_BOX) {
            learned += 1;
        }
    }
    return { total: cards.length, seen, learned };
}

export const STORAGE_KEY = "tecken:practice:v1";

function isProgress(value: unknown): value is Progress {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    return Object.values(value).every(
        (p: unknown) =>
            typeof p === "object" &&
            p !== null &&
            ["box", "due", "seen", "known"].every(
                (k) => typeof (p as Record<string, unknown>)[k] === "number",
            ),
    );
}

/** Reads saved progress; anything unreadable counts as none. */
export function loadProgress(storage: Storage | undefined): Progress {
    try {
        const raw = storage?.getItem(STORAGE_KEY);
        const parsed: unknown = raw ? JSON.parse(raw) : {};
        return isProgress(parsed) ? parsed : {};
    } catch {
        return {};
    }
}

/** Saves progress; a browser that refuses storage simply forgets. */
export function saveProgress(
    storage: Storage | undefined,
    progress: Progress,
): void {
    try {
        storage?.setItem(STORAGE_KEY, JSON.stringify(progress));
    } catch {
        // Private mode or a full quota: practice still works this visit.
    }
}

function browserStorage(): Storage | undefined {
    try {
        return localStorage;
    } catch {
        return undefined;
    }
}

export const usePracticeStore = defineStore("practice", () => {
    const storage = browserStorage();
    const progress = ref<Progress>(loadProgress(storage));

    function record(id: string, known: boolean, now = Date.now()): void {
        progress.value = {
            ...progress.value,
            [id]: review(progress.value[id], known, now),
        };
        saveProgress(storage, progress.value);
    }

    function forget(): void {
        progress.value = {};
        try {
            storage?.removeItem(STORAGE_KEY);
        } catch {
            // Nothing saved, nothing to remove.
        }
    }

    function boxOf(id: string): number {
        return progress.value[id]?.box ?? 0;
    }

    const overall = computed(() => summarize(DECK, progress.value));

    return { progress, record, forget, boxOf, overall };
});
