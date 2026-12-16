// Writes fkui-sprite.svg, the FKUI icon sprite with every inline style
// removed, from @fkui/icon-lib-default: into apps/web/src/generated for the
// application and into apps/storybook/generated for the Storybook preview,
// so FIcon draws the same icons in both.
// Usage: node tools/icons/scripts/generate.mjs (`npm run generate`)
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { buildSanitizedSprite } from "../src/sanitize-sprite.ts";

const require = createRequire(import.meta.url);
const spritePath =
    require.resolve("@fkui/icon-lib-default/dist/f/spritesheet.svg");
const sprite = buildSanitizedSprite(spritePath);
for (const dir of ["apps/web/src/generated", "apps/storybook/generated"]) {
    const outDir = join(import.meta.dirname, "../../..", dir);
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, "fkui-sprite.svg"), sprite);
}
