import { addons } from "storybook/manager-api";
import { create } from "storybook/theming";
import {
    fontStackBase,
    primitives,
    semanticColors,
    type SemanticColor,
} from "../../../packages/design-system/src/tokens/tokens";

/**
 * Storybook's own interface in Tecken's colours and type, read from the
 * design system's token source so it cannot drift from the site: the
 * quiet grey ground, white panels, the green action colour for what is
 * selected, and the system font stack instead of Storybook's Nunito.
 *
 * The add-on panel is hidden: the stories take no controls or actions,
 * so it would show only "This story has no controls".
 *
 * The theme has no setting for the sidebar's story icons (Storybook's own
 * teal), so one rule gives them the action colour. It is a constructed
 * stylesheet, adopted through the CSSOM like Emotion's rules, so the
 * /designsystem/ CSP needs no new exception for it.
 */

function role(name: SemanticColor): string {
    return primitives[semanticColors[name]];
}

const theme = create({
    base: "light",
    brandTitle: "Tecken · designsystem",
    brandUrl: "/",
    brandTarget: "_self",

    colorPrimary: role("action-bg"),
    colorSecondary: role("action-bg"),

    appBg: role("surface-muted"),
    appContentBg: role("surface-default"),
    appHoverBg: primitives["green-050"],
    appPreviewBg: role("surface-default"),
    appBorderColor: role("border-subtle"),
    appBorderRadius: 8,

    fontBase: fontStackBase,
    fontCode: 'ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace',

    textColor: role("text-primary"),
    textInverseColor: role("text-inverted"),
    textMutedColor: role("text-secondary"),

    barTextColor: role("text-secondary"),
    barHoverColor: role("action-text-primary-hover"),
    barSelectedColor: role("action-text-primary"),
    barBg: role("surface-default"),

    buttonBg: role("surface-default"),
    buttonBorder: role("border-subtle"),
    booleanBg: role("surface-muted"),
    booleanSelectedBg: role("surface-default"),

    inputBg: role("surface-default"),
    inputBorder: role("border-default"),
    inputTextColor: role("text-primary"),
    inputBorderRadius: 4,
});

const sidebarIcons = new CSSStyleSheet();
sidebarIcons.replaceSync(
    `.sidebar-item[data-nodetype="story"][data-selected="false"] svg { color: ${role("action-text-primary")}; }`,
);
document.adoptedStyleSheets = [...document.adoptedStyleSheets, sidebarIcons];

addons.setConfig({
    theme,
    showPanel: false,
});
