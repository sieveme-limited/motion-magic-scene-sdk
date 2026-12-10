// mm-scene bench: the vetting standard's GPU checks (E12 cost scales with Detail, A4 Ambient cost, M1 never under
// 60 fps, H5 Detail rescue), timed on a real Mac. Two ways to time:
//  - the app (`motionMagic --bench`, SceneBench.swift): the real Metal shader, timed by the GPU. For built-in scenes.
//  - Chromium on the machine's GPU (WebGL through ANGLE's Metal backend on a Mac): any scene, including a package
//    that isn't installed; close to the app but not the same shader compiler.
// Both report milliseconds per scene frame at 3840x1080 (one half of the G9) at Detail 1, 0.5 and 0.25, at the
// defaults and at the most extreme look (extremeLooks below: the slowest of its candidates), each in no theme
// (DEFAULTS_LOOK), with the reference (vendor/reference.js, measured equal to smoke's cost) as the yardstick.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, cpSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { withHarness, referencePath } from "./render.mjs";
import { loadHost, loadSceneFile } from "./scene.mjs";
import { toMetal } from "./metal.mjs";
import { TYPES } from "./catalog.mjs";
import { LIMITS } from "./standard.mjs";
import { shownLine } from "./check.mjs";

/** The installed app's executable, if any. */
export function findApp(given) {
  const candidates = given ? [given] : [join(homedir(), "Applications", "Motion Magic Desktop.app"), "/Applications/Motion Magic Desktop.app"];
  for (const c of candidates) {
    const exe = c.endsWith(".app") ? join(c, "Contents", "MacOS", "motionMagic") : c; // brand-lint: allow
    if (existsSync(exe)) return exe;
  }
  return null;
}

/** Whether the app at `exe` is the Mac App Store edition, which has no bench (SceneBench is #if !MM_STORE). */
export function isStoreEdition(exe) {
  return existsSync(join(exe, "..", "..", "_MASReceipt"));
}

/** The installed app's own web folder (Contents/Resources/web), for a package's bench. */
export function appWeb(exe) {
  return join(exe, "..", "..", "Resources", "web");
}

/** The yardstick's id in the app's bench: the reference (referencePath), added as a scene of its own. */
export const YARDSTICK = "yardstick";

/**
 * A copy of the web folder `web` with the reference (referencePath: the art-free yardstick, measured equal to smoke as
 * it was drawn before its noise lookups, 2026-10-19) added as a built-in scene of its own, YARDSTICK, and its Metal made
 * as tools/scenes-to-metal.mjs would, for the app's bench: the budgets were set against that smoke, and the app's own
 * smoke now draws the same picture for less. The caller removes the folder.
 */
export function yardstickWeb(web) {
  const dir = mkdtempSync(join(tmpdir(), "mm-bench-web-"));
  cpSync(web, dir, { recursive: true });
  const file = join(dir, "scenes", `${YARDSTICK}.js`);
  writeFileSync(file, readFileSync(referencePath(), "utf8"));
  appendFileSync(join(dir, "scenes", "index.js"), `\nwindow.AMBIENT_SCENE_FILES.push("${YARDSTICK}");\n`);
  const def = loadSceneFile(file).registered?.[0];
  const m = def?.id === YARDSTICK ? toMetal(def, loadHost()) : { error: "the yardstick didn't load" };
  if (m.error) throw new Error(`the bench's yardstick: ${m.error}`);
  writeFileSync(join(dir, "scenes", "metal", `${YARDSTICK}.metal`), m.metal);
  writeFileSync(join(dir, "scenes", "metal", `${YARDSTICK}.json`), JSON.stringify(m.layout, null, 2) + "\n");
  return dir;
}

/** Times built-in scenes in the app. `web`: the repo's web folder, so the scenes as they are now are timed. */
/** `pkg`: a scene bundle to add as the app adds one (`--package`), so a maker's scene is timed too. */
export function benchApp(exe, slugs, { size = [3840, 1080], frames = 120, web, defaultsOnly = false, pkg } = {}) {
  const args = ["--bench", slugs.join(","), "--size", size.join("x"), "--frames", String(frames), ...(web ? ["--web", web] : []),
    ...(defaultsOnly ? ["--defaults-only"] : []), ...(pkg ? ["--package", pkg] : [])];
  let out;
  try { out = execFileSync(exe, args, { encoding: "utf8", timeout: pkg ? 1800000 : 600000, stdio: ["ignore", "pipe", "pipe"] }); }
  catch (e) { out = String(e.stdout ?? ""); if (!out.trim()) throw new Error(`${exe} --bench failed: ${String(e.stderr || e.message).trim().split("\n")[0]} (is this build older than the bench?)`); }
  // Keyed by Detail as the SDK writes it ("1", not Swift's "1.0").
  const byDetail = (x) => (x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, v]) => [String(Number(k)), v])) : x);
  return out.split("\n").filter((l) => l.startsWith("{")).map((l) => JSON.parse(l))
    .map((r) => ({ ...r, ...(r.defaults ? { defaults: byDetail(r.defaults) } : {}), ...(r.extreme ? { extreme: byDetail(r.extreme) } : {}) }));
}

/** The app's field size for a size at a detail (mirrors MetalRenderer.fieldSize): the width snapped to 8 px, the
 *  height from it at the same aspect. */
export function fieldSize(width, height, detail) {
  if (!(width > 0) || !(height > 0)) return [16, 16];
  const w = Math.min(width, Math.max(16, Math.round((width * detail) / 8) * 8));
  return [w, Math.min(height, Math.max(16, Math.round((w * height) / width)))];
}

export const MAX_LOOKS = 64, SCREEN_FRAMES = 24, MIX_SLOTS = 8;
const DETAILS = [1, 0.5, 0.25];

/**
 * The defaults as the bench times them: the definition's own values, never a theme's, not even its defaultTheme's.
 * Every look is drawn so (MM.reset with no theme): its params over the definition's defaults, in sieveme's colors.
 * The limits were set on smoke and scope timed this way, and a theme's params stay within the ranges extremeLooks
 * screens. The app's SceneBench draws the same (defaultsLook; test/fixtures/bench-looks.json).
 */
export const DEFAULTS_LOOK = { name: "defaults", params: {} };

/** Whether a param shows (Settings and the preview) with the menus at these values. */
const shownAt = (p, values) => Object.entries(p.when ?? {}).every(([k, vals]) => [].concat(vals).includes(values[k]));

/**
 * The candidates for a scene's most extreme look, in the order the app's SceneBench builds them too: "sliders max"
 * (every slider shown at the defaults at its maximum), "sliders min"; then for each menu, each option other than its
 * default in options order, "<key>=<option label>, sliders max" and "…, sliders min" (the sliders shown under that
 * option at their maximum or minimum). Sliders not shown keep their defaults. At most 64; `capped` when there were
 * more. A menu option's looks carry its menu and its index in that menu's options (`option`).
 * @returns {{ looks: { name: string, params: object, menu?: string, value?: number, option?: number, end: "max" | "min" }[], capped: boolean }}
 */
export function extremeLooks(def) {
  const params = def.params ?? [];
  const sliders = params.filter((p) => !p.options);
  const defaults = Object.fromEntries(params.map((p) => [p.key, p.default]));
  const look = (name, menu, value, option, end) => {
    const set = menu ? { [menu]: value } : {};
    const at = { ...defaults, ...set };
    return { name, params: { ...set, ...Object.fromEntries(sliders.filter((p) => shownAt(p, at)).map((p) => [p.key, p[end]])) }, ...(menu ? { menu, value, option } : {}), end };
  };
  const looks = [look("sliders max", null, null, null, "max"), look("sliders min", null, null, null, "min")];
  for (const m of params.filter((p) => p.options))
    m.options.forEach(([label, v], i) => {
      if (v !== m.default) for (const end of ["max", "min"]) looks.push(look(`${m.key}=${label}, sliders ${end}`, m.key, v, i, end));
    });
  return { looks: looks.slice(0, MAX_LOOKS), capped: looks.length > MAX_LOOKS };
}

/**
 * One more candidate for each crossfade menu: half-way through a fade between its two costliest options among its
 * first 8 (only those have a share in u_<key>Mix), by the screened looks. Every option's cost is the costlier of its two
 * looks: the default's are "sliders max" and "sliders min", another option's its own two, matched by its index in the
 * menu, never by name. Ties go to the lower option index, and within an option to the earlier look. It shows the
 * costlier option, with the sliders of that option's costliest look, and u_<key>Mix 0.5 at each of the two options'
 * indexes. Named "<key>=<costlier label>+<other label> mid-fade, sliders max|min". The app's SceneBench does the same.
 * @param {Map<object, number>} cost screened median milliseconds by look (the look itself: two options may share a label)
 */
export function midFadeLooks(def, looks, cost) {
  const out = [];
  for (const m of (def.params ?? []).filter((p) => p.options && p.crossfade)) {
    const n = Math.min(m.options.length, MIX_SLOTS);
    const ranked = m.options.slice(0, n).map(([label, v], i) => {
      const own = (v === m.default ? looks.filter((l) => !l.menu) : looks.filter((l) => l.menu === m.key && l.option === i)).filter((l) => cost.has(l));
      if (!own.length) return null;
      const best = own.reduce((a, b) => (cost.get(b) > cost.get(a) ? b : a));
      return { i, label, v, best, ms: cost.get(best) };
    }).filter(Boolean).sort((a, b) => b.ms - a.ms || a.i - b.i);
    if (ranked.length < 2) continue;
    const [a, b] = ranked;
    const shares = Array(n).fill(0);
    shares[a.i] = shares[b.i] = 0.5;
    out.push({ name: `${m.key}=${a.label}+${b.label} mid-fade, sliders ${a.best.end}`, params: { ...a.best.params, [m.key]: a.v }, mixes: { [m.key]: shares }, end: a.best.end });
  }
  return out;
}

/** The slowest of the screened looks (`cost` by look), the earlier on a tie: the most extreme look. The app's SceneBench
 *  picks the same way (the app's own checks hold it to test/fixtures/bench-looks.json), a look the GPU gave up on
 *  counting as the slowest there. */
export const slowestLook = (looks, cost) => looks.reduce((a, b) => (cost.get(b) > cost.get(a) ? b : a));

/** Times scene files in Chromium on this machine's GPU, the same shape of result as the app's. */
export async function benchBrowser(files, { size = [3840, 1080], frames = 120 } = {}) {
  const results = [];
  await withHarness(async (open) => {
    const renderer = { name: null };
    for (const file of [referencePath(), ...files]) {
      const s = await open(file);
      if (s.error) { results.push({ id: s.def?.id ?? file, file, error: s.error }); continue; }
      const def = s.def;
      const ev = (f, ...a) => s.page.evaluate(f, ...a);
      renderer.name ??= await ev(() => MM.renderer());
      const audio = def.music ? { kind: "demo", gain: 4 } : "silence";
      const time = async ({ params = {}, mixes = {} }, d, n) => {
        const [w, h] = fieldSize(size[0], size[1], d);
        await ev((z) => MM.reset(z), { w, h, theme: null, params, mixes, audio });
        await ev(() => MM.run(300, 0.25, 60));
        const ms = await ev((k) => MM.times(k), n);
        return { field: [w, h], median: +ms[ms.length >> 1].toFixed(3), p95: +ms[Math.min(ms.length - 1, Math.floor(ms.length * 0.95))].toFixed(3) };
      };
      const out = { id: def.id, file, gpu: renderer.name, size, frames, music: !!def.music, via: "browser", defaults: {} };
      for (const d of DETAILS) out.defaults[String(d)] = await time(DEFAULTS_LOOK, d, frames);
      // The most extreme look: every candidate screened at Detail 1, then the slowest timed like the defaults.
      const { looks, capped } = extremeLooks(def);
      const cost = new Map(); // by look, not by name: two options may share a label
      for (const l of looks) cost.set(l, (await time(l, 1, SCREEN_FRAMES)).median);
      const fades = midFadeLooks(def, looks, cost);
      for (const l of fades) cost.set(l, (await time(l, 1, SCREEN_FRAMES)).median);
      const worst = slowestLook([...looks, ...fades], cost);
      out.extremeLook = worst.name;
      if (capped) out.extremeCapped = true;
      out.extreme = {};
      for (const d of DETAILS) out.extreme[String(d)] = await time(worst, d, frames);
      results.push(out);
      await s.page.close();
    }
  }, { gpu: true });
  return results;
}

/**
 * The reference's result and each target's ({ sceneFile, manifest }), or undefined where it has none. The app's
 * (byId) are keyed by id, and it times only built-in scenes; Chromium's come the reference first, then one per file in the order
 * given, each with its file, and are matched by place and file, never by id, so a scene can't take the reference's timings (or
 * another's) by calling itself so.
 */
export function matchResults(targets, results, { byId = false } = {}) {
  if (byId) return { smoke: results.find((r) => r.id === YARDSTICK) ?? results.find((r) => r.id === "smoke"), each: targets.map((t) => results.find((x) => x.id === t.manifest.id)) };
  return {
    smoke: results[0]?.file === referencePath() ? results[0] : undefined,
    each: targets.map((t, i) => (results[i + 1]?.file === t.sceneFile ? results[i + 1] : undefined)),
  };
}

/**
 * Judges one scene's timings by its type. `smoke`: smoke's result from the same run.
 * @returns {{ errors: string[], warnings: string[], info: string[], checks: Record<string, string> }}
 */
export function judge(r, smoke, type) {
  const errors = [], warnings = [], info = [], checks = {};
  const E = (id, s) => { errors.push(`${id} ${s}`); checks[id] = "fail"; };
  const P = (id, s) => { info.push(`${id} ${s}`); checks[id] ??= "pass"; };
  if (r.error) { E("E12", r.error); return { errors, warnings, info, checks }; }
  const at = (look, d, k = "median") => r[look]?.[String(d)]?.[k];
  const ms = (x) => `${x?.toFixed(2)} ms`;
  // A Detail that wasn't drawn (the GPU gave up, or its Metal is missing) fails, at the defaults or the extremes.
  for (const look of ["defaults", "extreme"]) for (const d of DETAILS) {
    const why = r[look]?.[String(d)]?.error;
    if (why) E(type === "music" && look === "extreme" ? "M1" : "E12", `${look === "extreme" ? "its most extreme look" : "the defaults"} at Detail ${d}: ${why}`);
  }
  const full = at("defaults", 1), half = at("defaults", 0.5);
  // Not drawn at the defaults: a guess at why only when no row of them said why.
  if (!(full > 0) || !(half > 0)) {
    if (!DETAILS.some((d) => r.defaults?.[String(d)]?.error)) E("E12", "did not draw (its Metal version is missing or out of date?)");
    return { errors, warnings, info, checks };
  }

  // E12: Detail 0.5 (a quarter of the pixels) costs at most 0.35 of Detail 1, so Auto can rescue a slower Mac.
  const scale = half / full;
  if (scale > LIMITS.E12.halfDetail) E("E12", `Detail 0.5 takes ${(scale * 100).toFixed(0)}% of Detail 1's time (${ms(half)} against ${ms(full)}; at most ${LIMITS.E12.halfDetail * 100}%), so Auto can't rescue a slower Mac`);
  else P("E12", `Detail 0.5 takes ${(scale * 100).toFixed(0)}% of Detail 1's time (at most ${LIMITS.E12.halfDetail * 100}%)`);

  const vsSmoke = smoke && !smoke.error ? full / smoke.defaults["1"].median : null;
  const size = r.size?.join("x") ?? "3840x1080";
  if (type === "ambient") {
    // A4: within the Ambient budget, as a multiple of smoke on the same Mac.
    const budget = TYPES.ambient.costBudget;
    if (vsSmoke === null) warnings.push("A4 the reference didn't draw, so there is no yardstick");
    else if (vsSmoke > budget + 1e-9) E("A4", `${ms(full)} a frame at ${size}, ${vsSmoke.toFixed(2)}× the reference (Smoke's cost; the Ambient budget is ${budget}×)`);
    else P("A4", `${ms(full)} a frame at ${size}, ${vsSmoke.toFixed(2)}× the reference (Smoke's cost; budget ${budget}×)`);
  } else if (type === "music") {
    // M1: never under 60 fps: at Detail 0.5 under 3.5 ms (8.3 ms at 120 Hz with the finish and headroom), at Detail 1
    // under 8.3 ms, at the defaults and at its extremes, slow frames (95th percentile) included.
    for (const look of ["defaults", "extreme"]) {
      // A Detail M1 reads that wasn't drawn has failed above, saying why: no timing to judge.
      if ([0.5, 1].some((d) => r[look]?.[String(d)]?.error)) continue;
      const h95 = at(look, 0.5, "p95"), f95 = at(look, 1, "p95");
      const where = look === "extreme" ? ` at its most extreme look${r.extremeLook ? ` (${r.extremeLook})` : ""}` : "";
      if (h95 > LIMITS.M1.halfDetailMs) E("M1", `${ms(h95)} a frame at Detail 0.5${where} (95th percentile, at ${size}; limit ${LIMITS.M1.halfDetailMs} ms)`);
      if (f95 > LIMITS.M1.fullDetailMs) E("M1", `${ms(f95)} a frame at Detail 1${where} (95th percentile, at ${size}; limit ${LIMITS.M1.fullDetailMs} ms)`);
      if (!(h95 > LIMITS.M1.halfDetailMs) && !(f95 > LIMITS.M1.fullDetailMs)) P("M1", `${ms(h95)} at Detail 0.5, ${ms(f95)} at Detail 1${where} (95th percentile; limits ${LIMITS.M1.halfDetailMs} and ${LIMITS.M1.fullDetailMs} ms)`);
    }
    if (vsSmoke !== null) info.push(`M1 ${vsSmoke.toFixed(2)}× the reference (Smoke's cost) per frame at Detail 1`);
  } else if (type === "performance") {
    // H5: Detail rescue: at Detail 0.5 at least 1.8× faster. Its cost itself is looks-first (provisional: no High
    // performance scene is vetted yet), so it only informs.
    const speedup = full / half;
    if (speedup < LIMITS.H5.speedup) E("H5", `only ${speedup.toFixed(2)}× faster at Detail 0.5 (at least ${LIMITS.H5.speedup}×), so a slower Mac can't get a smooth rate`);
    else P("H5", `${speedup.toFixed(2)}× faster at Detail 0.5 (at least ${LIMITS.H5.speedup}×)`);
    info.push(`H1 ${ms(full)} a frame at ${size}${vsSmoke !== null ? `, ${vsSmoke.toFixed(2)}× the reference (Smoke's cost)` : ""} (smoothness on glass is measured in the app)`);
  }
  const worst = at("extreme", 1);
  if (r.extremeLook && worst > 0)
    info.push(`E12 its most extreme look is ${r.extremeLook}: ${ms(worst)} a frame at Detail 1${r.extremeCapped ? ` (of the first ${MAX_LOOKS} looks; it has more)` : ""}`);
  return { errors, warnings, info, checks };
}

/** A bench result as text. */
export function formatBench(r, j, typeName) {
  // The id, the messages and the look's name can carry a stranger's text: one line each, no control characters.
  const lines = [`${shownLine(r.id)}: ${j.errors.length ? "FAIL" : "ok"}${typeName ? ` · ${typeName}` : ""} · ${shownLine(r.gpu ?? "?")}${r.via === "browser" ? " (Chromium)" : " (the app)"}`];
  for (const e of j.errors) lines.push(`  ✗ ${shownLine(e)}`);
  for (const w of j.warnings) lines.push(`  ! ${shownLine(w)}`);
  for (const i of j.info) lines.push(`  · ${shownLine(i)}`);
  if (!r.error) {
    const row = (look) => [1, 0.5, 0.25].map((d) => { const x = r[look]?.[String(d)]; return x?.median !== undefined ? `D${d} ${x.median}/${x.p95}` : `D${d} -`; }).join("  ");
    lines.push(`  ms median/p95 at ${r.size?.join("x")}: ${row("defaults")}  ·  extremes${r.extremeLook ? ` (${shownLine(r.extremeLook)})` : ""}: ${row("extreme")}`);
  }
  return lines.join("\n");
}
