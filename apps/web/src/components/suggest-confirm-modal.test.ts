import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import { createI18n } from "vue-i18n";
import sv from "../locales/sv.json";
import type { Utterance } from "../api/client";
import SuggestConfirmModal from "./SuggestConfirmModal.vue";
import { quotedPhrase } from "./quoted-phrase";

const i18n = createI18n({ legacy: false, locale: "sv", messages: { sv } });

const suggestion = {
    id: "jag-behover-tvatta-lite",
    text_sv: "jag behöver tvätta lite.",
} as Utterance;

describe("quotedPhrase", () => {
    it("drops the sentence's own closing punctuation", () => {
        expect(quotedPhrase("jag behöver tvätta lite.")).toBe(
            "jag behöver tvätta lite",
        );
        expect(quotedPhrase("hej!")).toBe("hej");
        expect(quotedPhrase("hej")).toBe("hej");
    });
});

describe("SuggestConfirmModal", () => {
    it("asks Menade du with the phrase in Swedish quotation marks", async () => {
        expect.hasAssertions();
        // The real FKUI modal moves focus on open, which jsdom cannot do;
        // the stub renders the slots the component fills.
        const wrapper = mount(SuggestConfirmModal, {
            props: { suggestion },
            global: {
                plugins: [i18n],
                stubs: {
                    TProvenanceBadge: true,
                    FModal: {
                        props: ["type"],
                        template: `<div :data-type="type ?? ''">
                            <h2 class="heading"><slot name="header" /></h2>
                            <slot name="content" />
                            <slot name="footer" />
                        </div>`,
                    },
                },
            },
        });
        expect(wrapper.get(".heading").text()).toBe(
            "Menade du ”jag behöver tvätta lite”?",
        );
        expect(wrapper.text()).toContain(
            "Det finns ingen inspelning av exakt det du skrev",
        );
        // A neutral dialog, not FKUI's warning look.
        expect(wrapper.get("[data-type]").attributes("data-type")).toBe("");
        const buttons = wrapper.findAll("button");
        expect(buttons.map((b) => b.text())).toEqual(["Nej", "Ja, visa den"]);
        await buttons[1]?.trigger("click");
        await buttons[0]?.trigger("click");
        expect(wrapper.emitted("close")).toEqual([
            [{ reason: "confirm" }],
            [{ reason: "dismiss" }],
        ]);
    });
});
