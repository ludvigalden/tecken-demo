import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it } from "vitest";
import type { Card, Progress } from "./practice";
import {
    DECK,
    INTERVALS,
    LEARNED_BOX,
    MAX_BOX,
    STORAGE_KEY,
    cardsFor,
    choicesFor,
    displayText,
    letterSlug,
    loadProgress,
    nextCard,
    review,
    saveProgress,
    summarize,
    usePracticeStore,
} from "./practice";

const UTTERANCES = join(import.meta.dirname, "../../../../content/utterances");

/** Ids of the records in content/ with a playable clip, by kind. */
function corpusIds(kind: string): string[] {
    return readdirSync(UTTERANCES)
        .filter((f) => f.endsWith(".json"))
        .map((f) => JSON.parse(readFileSync(join(UTTERANCES, f), "utf8")))
        .filter((r) => r.kind === kind && r.video)
        .map((r) => r.id as string)
        .toSorted();
}

/** A seeded generator, so shuffles are repeatable. */
function seeded(seed: number): () => number {
    let s = seed;
    return () => {
        s = (s * 1_103_515_245 + 12_345) % 2_147_483_648;
        return s / 2_147_483_648;
    };
}

class MemoryStorage implements Storage {
    private items = new Map<string, string>();
    public get length(): number {
        return this.items.size;
    }
    public clear(): void {
        this.items.clear();
    }
    public getItem(key: string): string | null {
        return this.items.get(key) ?? null;
    }
    public key(index: number): string | null {
        return [...this.items.keys()][index] ?? null;
    }
    public removeItem(key: string): void {
        this.items.delete(key);
    }
    public setItem(key: string, value: string): void {
        this.items.set(key, value);
    }
}

function byId(id: string): Card {
    return DECK.find((c) => c.id === id) as Card;
}

const NOW = Date.UTC(2026, 11, 12, 12);
const letters = cardsFor("letters");
const signs = cardsFor("signs");

describe("the deck (generated from content/)", () => {
    it("holds every playable letter, sign and utterance, letters first", () => {
        expect(letters.map((c) => c.id).toSorted()).toEqual(
            corpusIds("fingerspelling-letter"),
        );
        expect(signs.map((c) => c.id).toSorted()).toEqual(
            [...corpusIds("single-sign"), ...corpusIds("utterance")].toSorted(),
        );
        expect(DECK[0]?.id).toBe("letter-a");
        expect(letters.at(-1)?.id).toBe("letter-ouml");
        expect(cardsFor("all")).toHaveLength(letters.length + signs.length);
    });

    it("reads letters in capitals and phrases without a final full stop", () => {
        expect(displayText(byId("letter-aring"))).toBe("Å");
        expect(displayText(byId("jag-behover-tvatta-lite"))).toBe(
            "jag behöver tvätta lite",
        );
        expect(letterSlug(byId("letter-ouml"))).toBe("ouml");
    });
});

describe("review (Leitner boxes)", () => {
    it("moves a known card up one box and further away in time", () => {
        const first = review(undefined, true, NOW);
        expect(first).toEqual({
            box: 1,
            due: NOW + (INTERVALS[1] ?? 0),
            seen: 1,
            known: 1,
        });
        const second = review(first, true, NOW);
        expect(second.box).toBe(2);
        expect(second.due).toBe(NOW + (INTERVALS[2] ?? 0));
    });

    it("never goes above the top box", () => {
        let p = review(undefined, true, NOW);
        for (let i = 0; i < 10; i++) {
            p = review(p, true, NOW);
        }
        expect(p.box).toBe(MAX_BOX);
    });

    it("sends a card that was not known back to box 1, soon", () => {
        const learned = { box: 4, due: NOW, seen: 5, known: 5 };
        expect(review(learned, false, NOW)).toEqual({
            box: 1,
            due: NOW + (INTERVALS[1] ?? 0),
            seen: 6,
            known: 5,
        });
    });
});

describe("nextCard", () => {
    it("starts with the first new card in deck order", () => {
        expect(nextCard(letters, {}, NOW)?.id).toBe("letter-a");
    });

    it("asks the most overdue card before any new one", () => {
        const progress: Progress = {
            "letter-c": { box: 1, due: NOW - 1000, seen: 1, known: 0 },
            "letter-b": { box: 1, due: NOW - 5000, seen: 1, known: 0 },
        };
        expect(nextCard(letters, progress, NOW)?.id).toBe("letter-b");
    });

    it("never asks the same card twice in a row while there are others", () => {
        const progress: Progress = {
            "letter-a": { box: 1, due: NOW - 1, seen: 1, known: 0 },
        };
        expect(nextCard(letters, progress, NOW, "letter-a")?.id).toBe(
            "letter-b",
        );
    });

    it("with every card seen and none due, asks the one due soonest", () => {
        const two = letters.slice(0, 2);
        const progress: Progress = {
            "letter-a": { box: 2, due: NOW + 9000, seen: 1, known: 1 },
            "letter-b": { box: 2, due: NOW + 3000, seen: 1, known: 1 },
        };
        expect(nextCard(two, progress, NOW)?.id).toBe("letter-b");
    });
});

describe("choicesFor", () => {
    it("offers the answer and three others of the same kind, no repeats", () => {
        const answer = letters[3] as Card;
        const choices = choicesFor(answer, DECK, 4, seeded(7));
        expect(choices).toHaveLength(4);
        expect(choices).toContain(answer);
        expect(new Set(choices.map((c) => c.id)).size).toBe(4);
        expect(choices.every((c) => c.kind === "fingerspelling-letter")).toBe(
            true,
        );
    });

    it("never offers a letter as an answer to a sign", () => {
        const answer = signs[0] as Card;
        for (let seed = 1; seed < 20; seed++) {
            const choices = choicesFor(answer, DECK, 4, seeded(seed));
            expect(
                choices.some((c) => c.kind === "fingerspelling-letter"),
            ).toBe(false);
        }
    });

    it("puts the answer in different places", () => {
        const answer = letters[0] as Card;
        const places = new Set(
            Array.from({ length: 30 }, (_, seed) =>
                choicesFor(answer, DECK, 4, seeded(seed + 1)).indexOf(answer),
            ),
        );
        expect(places.size).toBeGreaterThan(1);
    });
});

describe("summarize", () => {
    it("counts seen and learned cards kindly, from box 3 up", () => {
        const progress: Progress = {
            "letter-a": { box: LEARNED_BOX, due: 0, seen: 3, known: 3 },
            "letter-b": { box: 1, due: 0, seen: 1, known: 0 },
            hej: { box: 4, due: 0, seen: 4, known: 4 },
        };
        expect(summarize(letters, progress)).toEqual({
            total: letters.length,
            seen: 2,
            learned: 1,
        });
    });
});

describe("storage", () => {
    it("round-trips progress", () => {
        const storage = new MemoryStorage();
        const progress: Progress = {
            "letter-a": { box: 2, due: 5, seen: 2, known: 2 },
        };
        saveProgress(storage, progress);
        expect(loadProgress(storage)).toEqual(progress);
    });

    it("treats unreadable or foreign data as no progress", () => {
        const storage = new MemoryStorage();
        storage.setItem(STORAGE_KEY, "{not json");
        expect(loadProgress(storage)).toEqual({});
        storage.setItem(STORAGE_KEY, JSON.stringify({ x: { box: "4" } }));
        expect(loadProgress(storage)).toEqual({});
        storage.setItem(STORAGE_KEY, "[]");
        expect(loadProgress(storage)).toEqual({});
        expect(loadProgress(undefined)).toEqual({});
    });

    it("survives a storage that refuses to write", () => {
        const storage = new MemoryStorage();
        storage.setItem = () => {
            throw new DOMException("quota", "QuotaExceededError");
        };
        expect(() => saveProgress(storage, {})).not.toThrow();
    });
});

describe("usePracticeStore", () => {
    beforeEach(() => {
        localStorage.clear();
        setActivePinia(createPinia());
    });

    it("records answers into localStorage and forgets them on request", () => {
        const store = usePracticeStore();
        store.record("letter-a", true, NOW);
        store.record("letter-a", true, NOW);
        expect(store.boxOf("letter-a")).toBe(2);
        expect(store.overall.seen).toBe(1);
        expect(loadProgress(localStorage)["letter-a"]?.box).toBe(2);
        store.forget();
        expect(store.boxOf("letter-a")).toBe(0);
        expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    });

    it("starts from what an earlier visit saved", () => {
        saveProgress(localStorage, {
            hej: { box: 3, due: 0, seen: 3, known: 3 },
        });
        expect(usePracticeStore().overall.learned).toBe(1);
    });
});
