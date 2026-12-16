# Design principles

## Designed states

The lookup has six states, and each one has a designed presentation:

| State       | What the user sees                                                                                                             | Announced         |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------ | ----------------- |
| idle        | The input and a short "what this is" line                                                                                      | —                 |
| loading     | The input stays usable; a status line says the search is running                                                               | "Söker…" (polite) |
| result      | The heading moves into view and takes focus; the clip starts muted, with the provenance badge and panel beside or below it     | Heading text      |
| suggested   | A confirm dialog (FKUI modal, a root component opened via the API) asks Menade du ”…”? with the recorded phrase and its source | Dialog title      |
| unsupported | A plain list of what is supported, plus lexicon link-outs                                                                      | Status line       |
| error       | What went wrong in plain Swedish, with a retry                                                                                 | Status line       |

Fingerspelling is its own mode with its own label, "Fingerstavning – bokstav
för bokstav, inte ett tecken för ordet", so nobody mistakes a spelled word for
a sign.

Screenshots of every state, plus fingerspelling while it plays, are in
[`states/`](states/). The e2e suite writes them when it runs with
`TECKEN_WRITE_STATES=1` (Chromium, 1024 px wide); they are regenerated
when a state's design changes and reviewed before they are committed.

## Provenance first

Every recording shows where it came from in the same view as the clip,
never behind a click: on a wide screen the provenance sits beside the
video, on a narrow one directly below it (`TSignResult`: the video first,
then the phrase, the badge and the "Om källan" panel). The badge says, in
words and with an icon, whether the result is a recorded source, a
link-out, or unsupported; colour only reinforces it. The panel lists
source, author, signer ("ej namngiven i källan" when the source does not name
one), publisher, licence and retrieval date. This is the demo's honesty
contract: it plays recorded human signing, translates nothing, and says so.

## Motion

Motion is decoration, never information. Transitions run only under
`prefers-reduced-motion: no-preference`; with reduced motion the interface is
complete and nothing is lost.

A result's clip, a fingerspelled word and a practice or alphabet clip start
on their own, muted, once they are shown: sign video carries no meaningful
audio, and a muted start is what browsers allow. Each clip is short, never
loops by itself, and keeps its pause control. Under
`prefers-reduced-motion: reduce` nothing starts by itself; the clip waits,
paused at its first frame, for the user to press play.

## Focus

- A skip link reaches the main region.
- A result moves focus to its heading (`tabindex="-1"`), so screen-reader and
  keyboard users land on the answer.
- The confirm dialog traps focus while open and returns it to the control that
  opened it.
- The focus ring is one token pair, `--tecken-focus-ring` on a
  `--tecken-focus-ring-gap` halo. Tecken's own focusable elements draw it
  as a `:focus-visible` outline (`--tecken-focus-ring-width`,
  `--tecken-focus-ring-offset`); FKUI controls draw it through their own
  focus box-shadow, with `--fkds-focus-indicator-color` and
  `--fkds-focus-indicator-color-background` mapped onto the same pair.
  The contrast suite checks the ring at 3:1 or better against the default and
  muted surfaces, against its own gap, and on a focused primary button.

## Tokens

Two tiers: private `--tecken-*` primitives and semantic roles. Components use
only the semantic tier. The generated `fkui-theme.css` maps every FKUI colour
variable that the shipped FKUI components render (text, surfaces,
borders, actions, feedback and the focus indicator) onto a semantic role. A
test compiles the FKUI SCSS for those components, collects each colour
variable the output references, and fails if any is unmapped. FKUI variables
that no shipped component renders are left at FK's defaults and have no
visible effect; the test widens automatically when a component is added. The
contrast suite checks the pairs as rendered (badge, button, message, focus),
on effective values. FKUI sets no body font, so the token layer owns typography with a
system stack (`--tecken-font-family-base`), which needs no web font and no
`font-src` exception.

## FKUI under the strict CSP

The application runs under the same `style-src 'self'` as everything
else, so these parts of FKUI are not used:

- The five custom-element components (`FPageLayout`, `FResizePane`,
  `FDetailsPanel`, `FFixedPane`, `FMinimizablePanel`): their shadow roots
  inject a `<style>` element, which the policy forbids. Layouts are plain
  markup.
- `injectSpritesheet()`: the sprite carries inline `style` attributes and
  a `<style>` element. The app injects a sanitized copy of the sprite
  (generated by `tools/icons`) with `DOMParser`.
- `@fkui/font-default` and `@fkui/logo-default` are not used. The token
  layer owns typography, and the project has no affiliation with
  Försäkringskassan.

ESLint enforces every ban (`no-restricted-imports`), and a unit test
proves the rule fires on each banned import.

## Strict CSP and Storybook

The application runs under `style-src 'self'`, no inline styles. Storybook
(served under `/designsystem/`) has a path-scoped policy that admits its fixed
inline blocks by sha256 hash, computed at build time — never `unsafe-*`.
Storybook's integrated addons that write runtime styles (highlight, measure,
outline, backgrounds, viewport) are disabled; the accessibility check runs as
axe in Playwright over every built story in Chromium, Firefox and WebKit.

The manager page (the sidebar and toolbar) does style itself at run time, and
each part is admitted without loosening the policy:

- Emotion, in its speedy mode, creates empty `<style>` elements and fills them
  through the CSS object model, which the policy does not govern; the hash of
  the empty string admits the element.
- A few blocks with fixed text (react-aria's pressable and scroll-lock rules,
  Radix's scroll area) are read from the built manager bundle and hashed;
  the build fails if it finds none, so a Storybook upgrade cannot silently
  leave the manager unstyled.
- The theme (`apps/storybook/.storybook/manager.ts`) takes its colours and
  font from the design tokens, and its one extra rule is a constructed
  stylesheet, which the policy does not govern either.

The `/designsystem/` policy differs from the base policy in exactly three
directives, all asserted in `services/api/src/security-headers.test.ts`:

- `script-src` and `style-src` add the build-time sha256 hashes of
  Storybook's fixed inline blocks.
- `frame-ancestors` is `'self'`, not `'none'`: the Storybook manager
  page renders each story inside an iframe from the same origin. Only
  same-origin framing is allowed; no other site can frame the Storybook,
  and the application paths keep `frame-ancestors 'none'`.
