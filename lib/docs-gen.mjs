// The generated passages in the SDK's docs: what an added scene can't do yet (catalog.mjs notYet()), between
// <!-- not-yet:start --> and <!-- not-yet:end --> on any page under docs/ and in README.md. test/run.mjs holds every
// pair to notYetMarkdown(). Run after the catalog changes: npm run docs (in sdk/).
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { notYetMarkdown } from "./catalog.mjs";

export const NOT_YET_START = "<!-- not-yet:start -->";
export const NOT_YET_END = "<!-- not-yet:end -->";

/** Where each start/end pair sits in `text`: [{ from, to }] spanning each pair's body. Throws for a marker left open, closed twice or nested. */
export function markerSpans(text, start = NOT_YET_START, end = NOT_YET_END) {
  const spans = [];
  for (let at = 0; ;) {
    const a = text.indexOf(start, at), b = text.indexOf(end, at);
    if (a < 0 && b < 0) return spans;
    if (a < 0 || (b >= 0 && b < a)) throw new Error(`${end} without ${start}`);
    const close = text.indexOf(end, a + start.length), again = text.indexOf(start, a + start.length);
    if (close < 0 || (again >= 0 && again < close)) throw new Error(`${start} is never closed`);
    spans.push({ from: a + start.length, to: close });
    at = close + end.length;
  }
}

/** What is between each pair, as written. */
export const markerBodies = (text, start, end) => markerSpans(text, start, end).map(({ from, to }) => text.slice(from, to));

/** `text` with every pair's body replaced by `body` (a line of its own each side). */
export function writeBetween(text, body, start = NOT_YET_START, end = NOT_YET_END) {
  let out = "", at = 0;
  for (const { from, to } of markerSpans(text, start, end)) {
    out += `${text.slice(at, from)}\n${body.replace(/\n?$/, "\n")}`;
    at = to;
  }
  return out + text.slice(at);
}

/**
 * The repo's shader contract (web/scenes/README.md) holds the list as a package maker's passage, an <!-- sdk: … -->
 * comment between the markers, since HTML comments don't nest; lib/contract.mjs unwraps it, so the markers are plain in
 * vendor/scene-contract.md.
 */
export const writeContract = (text, md = notYetMarkdown()) => writeBetween(text, `<!-- sdk:\n${md}-->`);

/** The SDK's own pages that may hold the list: README.md and every docs/*.md. */
export function sdkPages(sdk) {
  return ["README.md", ...readdirSync(join(sdk, "docs")).filter((f) => f.endsWith(".md")).sort().map((f) => `docs/${f}`)];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const sdk = join(dirname(fileURLToPath(import.meta.url)), "..");
  const md = notYetMarkdown();
  for (const page of sdkPages(sdk)) {
    const path = join(sdk, page), text = readFileSync(path, "utf8");
    if (!markerSpans(text).length) continue;
    const next = writeBetween(text, md);
    if (next !== text) writeFileSync(path, next);
    console.log(`${next !== text ? "wrote" : "unchanged"} ${page}`);
  }
}
