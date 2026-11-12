// The frozen definition: what a scene's scene.js registers, as plain data, the same bytes every time. A bundle carries
// it as scene.def.json, and the app loads only that (as data, never running a package's JavaScript): it computes the
// header from its own host.js and checks the Metal against it.
import { writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadSceneFile, loadSceneFileAsync, FUNCTION_MARK } from "./scene.mjs";
import { fileBytes } from "./bundle.mjs";
import { brokenString, BROKEN } from "./manifest.mjs";

const sorted = (v) =>
  Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v;
/** JSON with every object's keys sorted (arrays keep their order), so one definition is always the same bytes. */
export const canonical = (v) => JSON.stringify(sorted(v));

const holdsFunction = (v) => v === FUNCTION_MARK || (v && typeof v === "object" && Object.values(v).some(holdsFunction));

/**
 * scene.js run twice, in two separate sandboxes, and frozen: refused if the two runs register different things (a
 * definition that depends on when or how often it runs) or if it holds functions (a brain, which the app can't run
 * from a package yet).
 * @returns {{ json: string, def: object } | { error: string }}
 */
export function freezeScene(file) {
  return frozenFrom([loadSceneFile(file), loadSceneFile(file)]);
}

/** freezeScene without blocking (the checks and the MCP server keep answering while scene.js runs). */
export async function freezeSceneAsync(file) {
  return frozenFrom(await Promise.all([loadSceneFileAsync(file), loadSceneFileAsync(file)]));
}

function frozenFrom(runs) {
  for (const r of runs) if (r.error) return { error: r.error };
  const n = runs[0].registered.length;
  if (n !== 1) return { error: `scene.js must call Ambient.registerScene exactly once (called ${n} times)` };
  const [a, b] = runs.map((r) => canonical(r.registered[0]));
  if (a !== b || runs[1].registered.length !== 1) return { error: "scene.js registers something different each time it runs; its definition must come out the same every time" };
  if (holdsFunction(runs[0].registered[0])) return { error: "its definition holds functions (a brain); the app can't run a brain from a package yet" };
  const broken = brokenString(runs[0].registered[0]);
  if (broken) return { error: `its definition's ${broken} ${BROKEN}` };
  return { json: a, def: JSON.parse(a) };
}

/**
 * The Node that freezes here: its version, its JavaScript engine's, and its ICU and time zone data's. The frozen bytes are
 * what these made of scene.js, and another Node can make others of the same scene.js (a built-in one has and the other
 * lacks, an error's text, Intl's data), whatever the machine; pack records it in the bundle's report (information the
 * app ignores), and verify says so when it isn't the one verifying.
 */
export const ENGINE = Object.freeze({ node: process.versions.node, v8: process.versions.v8, icu: process.versions.icu ?? "none", tz: process.versions.tz ?? "none" });
const VERSION = /^[0-9A-Za-z.+-]{1,40}$/;
/** An engine as one line, or null when it doesn't name one plainly (a bundle's report isn't covered by its hashes). */
const engineOf = (e) => (e && typeof e === "object" && ["node", "v8", "icu", "tz"].every((k) => typeof e[k] === "string" && VERSION.test(e[k]))
  ? `Node ${e.node} (V8 ${e.v8}, ICU ${e.icu}, time zones ${e.tz})` : null);

/**
 * Whether a bundle's scene.def.json is what its scene.js registers now (frozen afresh, in the sandbox).
 * @returns {string[]} what's wrong; empty when it matches
 */
export function checkFrozen(bundle) {
  const frozen = fileBytes(bundle, "scene.def.json");
  if (!frozen) return ["scene.def.json is missing; pack it again with this SDK"];
  const src = fileBytes(bundle, "scene.js");
  if (!src) return ["scene.js is missing"];
  const dir = mkdtempSync(join(tmpdir(), "mm-scene-freeze-"));
  try {
    writeFileSync(join(dir, "scene.js"), src);
    const f = freezeScene(join(dir, "scene.js"));
    // Packed under another Node, packing again doesn't help: said, with both.
    const was = engineOf(bundle?.report?.engine), now = engineOf(ENGINE);
    const other = was && was !== now ? ` under ${now}, and it was packed under ${was}: verify it there (its scene.js uses or reads something the two differ in)` : "";
    if (f.error) return [`scene.js can't be frozen again${other}: ${f.error}`];
    return f.json === frozen.toString("utf8") ? [] : [`scene.def.json isn't what scene.js registers${other || "; pack it again"}`];
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
