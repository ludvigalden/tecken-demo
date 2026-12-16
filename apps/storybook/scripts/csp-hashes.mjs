// Computes sha256 hashes of every inline <script> and <style> body in the
// Storybook build, for the path-scoped /designsystem/ CSP. Writes
// storybook-static/csp-hashes.json. Run after `storybook build`.
// Usage: node apps/storybook/scripts/csp-hashes.mjs [storybook-static-dir]
//
// Besides the blocks in the HTML, the manager (Storybook's own interface)
// creates <style> elements at runtime, and without their hashes it renders
// unstyled:
// - Emotion's sheets: an empty <style> whose rules Emotion inserts through
//   the CSSOM (insertRule, its production "speedy" mode), which CSP does
//   not govern. Only the empty element needs allowing: the hash of "".
// - Fixed blocks from react-aria and Radix, written as template literals
//   (`style.textContent = `…``, or a "style" element's
//   `dangerouslySetInnerHTML: { __html: `…` }`). Their text is read from
//   the manager bundle, resolving `${NAME}` against a string constant
//   `NAME = "…"` in the same file, and fails the build if it cannot.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2] ?? join(import.meta.dirname, "../storybook-static");

function inlineBodies(html, tag) {
    const re = new RegExp(
        `<${tag}(?![^>]*\\bsrc=)[^>]*>([\\s\\S]*?)</${tag}>`,
        "g",
    );
    return [...html.matchAll(re)].map((m) => m[1]);
}

const scripts = new Set();
const styles = new Set();
for (const f of readdirSync(dir).filter((n) => n.endsWith(".html"))) {
    const html = readFileSync(join(dir, f), "utf8");
    for (const body of inlineBodies(html, "script")) {
        scripts.add(createHash("sha256").update(body).digest("base64"));
    }
    for (const body of inlineBodies(html, "style")) {
        styles.add(createHash("sha256").update(body).digest("base64"));
    }
}

const EMPTY_SHEET = "";
styles.add(createHash("sha256").update(EMPTY_SHEET).digest("base64"));

function resolveTemplate(body, source, file) {
    return body.replaceAll(/\$\{([\w$]+)\}/g, (_, name) => {
        const escaped = name.replaceAll("$", "\\$");
        const m = source.match(new RegExp(`${escaped} = "([^"]*)"`));
        if (!m) {
            throw new Error(`csp-hashes: ${file}: cannot resolve \${${name}}`);
        }
        return m[1];
    });
}

// `.textContent = `…`` (trimmed when followed by `.trim()`), and a
// "style" element's `dangerouslySetInnerHTML: { __html: `…` }`.
const TEXT_CONTENT = /\.textContent = `([^`]*)`(\.trim\(\))?/g;
const INNER_HTML =
    /"style",\s*\{\s*dangerouslySetInnerHTML:\s*\{\s*__html: `([^`]*)`/g;

function runtimeStyleTexts(source, file) {
    const texts = [];
    for (const [, body, trim] of source.matchAll(TEXT_CONTENT)) {
        const text = resolveTemplate(body, source, file);
        texts.push(trim ? text.trim() : text);
    }
    for (const [, body] of source.matchAll(INNER_HTML)) {
        texts.push(resolveTemplate(body, source, file));
    }
    return texts;
}

const managerDir = join(dir, "sb-manager");
let runtimeBlocks = 0;
for (const f of readdirSync(managerDir)) {
    if (!f.endsWith(".js")) {
        continue;
    }
    const source = readFileSync(join(managerDir, f), "utf8");
    for (const text of runtimeStyleTexts(source, f)) {
        styles.add(createHash("sha256").update(text).digest("base64"));
        runtimeBlocks += 1;
    }
}
if (runtimeBlocks === 0) {
    throw new Error(
        "csp-hashes: no runtime <style> block found in sb-manager; the extraction no longer matches Storybook's bundle",
    );
}

const out = {
    scripts: [...scripts].toSorted((a, b) => a.localeCompare(b)),
    styles: [...styles].toSorted((a, b) => a.localeCompare(b)),
};
writeFileSync(
    join(dir, "csp-hashes.json"),
    `${JSON.stringify(out, null, 4)}\n`,
);
console.log(
    `csp-hashes: ${out.scripts.length} scripts, ${out.styles.length} styles`,
);
