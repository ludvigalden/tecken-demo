import type { Preview } from "@storybook/vue3-vite";
import { setup } from "@storybook/vue3-vite";
import { ValidationPlugin } from "@fkui/vue";
import "@fkui/theme-default/dist/fkui-css-variables.css";
import "@fkui/theme-default/dist/theme-light.css";
import "./fkui.scss";
import "@ludvigalden-demo/tecken-design-system/tokens.css";
import "@ludvigalden-demo/tecken-design-system/fkui-theme.css";
import "@ludvigalden-demo/tecken-design-system/components.css";
import spriteSource from "../generated/fkui-sprite.svg?raw";

/**
 * FIcon draws `<use href="#f-icon-…">`, so the sprite must be in the
 * document, as in the application. The sanitized copy carries no inline
 * style, which the /designsystem/ CSP would refuse.
 */
function injectSprite(): void {
    const doc = new DOMParser().parseFromString(spriteSource, "image/svg+xml");
    const svg = document.importNode(doc.documentElement, true);
    svg.setAttribute("hidden", "");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("width", "0");
    svg.setAttribute("height", "0");
    svg.classList.add("t-icon-sprite");
    document.body.prepend(svg);
}

injectSprite();

setup((app) => {
    app.use(ValidationPlugin);
});

const preview: Preview = {
    parameters: {},
};

export default preview;
