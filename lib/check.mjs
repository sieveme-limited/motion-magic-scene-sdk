// mm-scene check: every rule a scene package is held to, in one report. Used by the CLI, pack and the MCP server.
import { readFileSync, existsSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { join, dirname, basename } from "node:path";
import { isUtf8 } from "node:buffer";
import { checkManifest, draftManifest, validId, readRegular } from "./manifest.mjs";
import { loadHost, loadApiHost, loadSceneFile, loadSceneFileAsync, checkDefinition, provenanceSigns } from "./scene.mjs";
import { compileMetal, metalTools, toMetal } from "./metal.mjs";
import { freezeSceneAsync, canonical } from "./freeze.mjs";
import { appRefusal, MAX_METAL } from "./app.mjs";
import { MAX_BYTES } from "./bundle.mjs";
import { withHarness, drawChecks, reference } from "./render.mjs";
import { tagsFor, ungrantable, TYPES, TAGS, BUILT_IN_EXCEPTIONS } from "./catalog.mjs";
import { STANDARD, LIMITS, applies, idOf } from "./standard.mjs";

/**
 * A scene to check: a package folder (scene.json + scene.js), or a built-in scene file with a drafted manifest.
 * @returns {{ dir?: string, sceneFile: string, manifest: object|null, manifestError?: string, builtIn: boolean }}
 */
export function locate(target, { builtIn = false } = {}) {
  if (builtIn) {
    // A built-in scene: web/scenes/<slug>.js, with its manifest in web/scenes/manifests/<slug>.json once it has been
    // ported to the scene API (the vetted ones), else one drafted from the scene file.
    const file = existsSync(target) ? target : join(process.cwd(), "web", "scenes", `${target}.js`);
    const mPath = join(dirname(file), "manifests", `${basename(file, ".js")}.json`);
    if (existsSync(mPath)) {
      try { return { sceneFile: file, manifest: { ...JSON.parse(readFileSync(mPath, "utf8")), builtIn: true }, builtIn: true, ported: true }; }
      catch (e) { return { sceneFile: file, manifest: null, manifestError: `${mPath} is not valid JSON: ${e.message}`, builtIn: true }; }
    }
    const def = loadSceneFile(file).registered[0];
    return { sceneFile: file, manifest: def ? draftManifest(def, { builtIn: true }) : null, builtIn: true };
  }
  const dir = target;
  const none = (why) => ({ dir, sceneFile: join(dir, "scene.js"), manifest: null, manifestError: why, builtIn: false });
  // A stranger's folder may hold a FIFO, a device or a link out where a file should be: read only a file in it.
  let raw;
  try { raw = readRegular(join(dir, "scene.json"), MAX_BYTES, { within: dir }); } catch (e) { return none(`scene.json can't be read: ${e.message}`); }
  if (raw === null) return none(`no scene.json in ${dir}`);
  try {
    return { dir, sceneFile: join(dir, "scene.js"), manifest: JSON.parse(raw.toString("utf8")), builtIn: false };
  } catch (e) {
    return none(`scene.json is not valid JSON: ${e.message}`);
  }
}

/** A package's files that pack carries as text. */
const TEXT_FILES = ["scene.json", "scene.js", "README.md", "LICENSE.md", "LICENSE.txt"];

/**
 * strict: what pack requires before a scene goes to anyone (a Themeable scene's six themes); listing: also what a marketplace listing needs;
 * gpu: draw on the machine's GPU, so costs are measured and enforced; frozen: pack's freezeScene result (so it isn't frozen
 * twice) or a bundle's own scene.def.json, the definition every check is then of.
 * @param {{ draw?: boolean, quick?: boolean, strict?: boolean, listing?: boolean, gpu?: boolean, metal?: boolean, open?: Function, refMs?: number,
 *           stillOut?: (png: Buffer) => Promise<void>, frozen?: { json: string, def: object } | { error: string } }} opts
 */
export async function runCheck(target, opts = {}) {
  // --only (the CLI) and only (the MCP server) agree: ids are trimmed and upper case here, once.
  if (Array.isArray(opts.only)) opts = { ...opts, only: opts.only.map((x) => String(x).trim().toUpperCase()).filter(Boolean) };
  const t = locate(target, { builtIn: opts.builtIn });
  // Each phase is named through opts.log (check --verbose prints them; the MCP server sends them as progress).
  const step = typeof opts.log === "function" ? opts.log : () => {};
  const report = { target, errors: [], warnings: [], info: [], metrics: {}, tags: [], ok: false, only: opts.only };
  const add = (r) => { report.errors.push(...(r.errors ?? [])); report.warnings.push(...(r.warnings ?? [])); report.info.push(...(r.info ?? [])); Object.assign(report.metrics, r.metrics ?? {}); if (r.flashRuns?.length) report.flashRuns = r.flashRuns; };
  if (!t.manifest) { report.errors.push(`E1 ${t.manifestError ?? "no manifest"}`); return finish(report, null, []); }
  add(checkManifest(t.manifest, { builtIn: t.builtIn, forListing: opts.listing, forPack: opts.strict }));
  // scene.json parsed to an array, a number or null: nothing below has a manifest to read.
  if (typeof t.manifest !== "object" || Array.isArray(t.manifest)) return finish(report, null, ["E1"]);
  // pack carries these as text and hashes them as they are on disk: bytes that aren't UTF-8 would change on the way,
  // and the app would find the file doesn't match its checksum.
  if (!t.builtIn) for (const p of [...TEXT_FILES, "LICENSE", "preview.png"]) {
    let b;
    // (scene.js's reason is given where it is loaded.)
    try { b = readRegular(join(t.dir, p), MAX_BYTES, { within: t.dir }); } catch (e) { if (p !== "scene.js") report.errors.push(`E1 ${p} can't go in a bundle: ${e.message}`); continue; }
    if (b !== null && TEXT_FILES.includes(p) && !isUtf8(b)) report.errors.push(`E1 ${p} isn't UTF-8 text; save it as UTF-8 (pack carries it as text, and the app would refuse it as not matching its checksum)`);
  }
  report.id = t.manifest.id;
  if (t.builtIn) report.info.push(t.ported ? "E1 built-in scene with its own manifest (web/scenes/manifests/)" : "E1 built-in scene not yet ported: its manifest was drafted from the scene file"); // repo-only message
  report.type = TYPES[t.manifest.type] ? `${TYPES[t.manifest.type].name}${TYPES[t.manifest.type].mark ? ` ${TYPES[t.manifest.type].mark}` : ""}` : t.manifest.type;
  report.tags = tagsFor(t.manifest).map((k) => TAGS[k]);
  const ran = ["E1"];
  if (!existsSync(t.sceneFile)) { report.errors.push(`E1 no scene.js at ${t.sceneFile}`); return finish(report, t.manifest.type, ran); }

  const host = loadHost();
  step("load");
  const loaded = await loadSceneFileAsync(t.sceneFile, { brain: t.manifest.type });
  if (loaded.error) { report.errors.push(`E1 ${loaded.error}`); return finish(report, t.manifest.type, ran); }
  if (loaded.registered.length !== 1) { report.errors.push(`E1 scene.js must call Ambient.registerScene exactly once (called ${loaded.registered.length} times)`); if (!loaded.registered.length) return finish(report, t.manifest.type, ran); }
  // What pack freezes into scene.def.json, from two fresh runs of scene.js (or a bundle's own scene.def.json): --strict
  // refuses what pack would, before the drawing checks.
  let frozen = t.builtIn ? undefined : opts.frozen;
  if (!frozen && opts.strict && !t.builtIn && loaded.registered.length === 1) { step("freeze"); frozen = await freezeSceneAsync(t.sceneFile); }
  if (frozen?.error) report.errors.push(`E1 ${frozen.error}`);
  // What ships, and what the app loads, is the frozen definition: every check below, the Metal and the drawing
  // included, is of it, never of another run of scene.js.
  const def = frozen?.def ?? loaded.registered[0];
  report.tags = tagsFor(t.manifest, def).map((k) => TAGS[k]);
  add(checkDefinition(def, t.manifest, host, { forListing: opts.listing, strict: opts.strict }));
  // E14: a listing is asked where ported code came from. scene.js's text, comments and all (the definition has none);
  // a warning only, as the signs are heuristics and pack never refuses on a warning.
  if (opts.listing && !t.builtIn) {
    let text = null;
    try { text = readRegular(t.sceneFile, MAX_BYTES, { within: t.dir })?.toString("utf8") ?? null; } catch { /* E1 says why */ }
    const signs = provenanceSigns(text, t.manifest);
    if (signs.length) report.warnings.push(`E14 scene.js: looks ported (${signs.map((x) => `${x.sign} at line ${x.line}`).join("; ")}): is all of it yours, or licensed so we can ship it? See mm-scene standard E14`);
    ran.push("E14");
  }
  // A built-in scene's images are files beside it (web/scenes/images/<id>/), which the apps load with it.
  if (t.builtIn && typeof host.images === "function")
    for (const f of host.images(def)) if (!existsSync(join(dirname(t.sceneFile), "images", def.id, f))) report.errors.push(`E1 scene.js: images: ${f} is not in web/scenes/images/${def.id}/`); // repo-only message
  ran.push("E11", ...(t.manifest.type === "ambient" ? ["A5"] : []), ...(t.manifest.type === "music" ? ["M2"] : []));
  // E13: a scene moved by u_time and u_phase alone (no trails, no brain) is where it should be at any frame rate by
  // construction; one with trails is followed in the drawing checks, one with a brain where its brain is checked.
  if (!def.feedback && !def.agents) ran.push("E13");
  if (def.agents) {
    const b = loaded.brain ?? { errors: [], warnings: [] };
    add(b);
    if (b.msPerStep !== undefined) report.metrics.brainMsPerStep = +b.msPerStep.toFixed(3);
    // E13: its motion keeps to time at any step (sandbox.mjs ran it at 120, 60 and 30 steps a second, unevenly and
    // through a stall).
    if (b.timing !== undefined) { report.metrics.brainTiming = +(b.timing * 100).toFixed(3); if (!def.feedback) ran.push("E13"); }
    // H4: the brain's state stays the same size however long it runs (no leak), and small.
    if (b.stateBytes) {
      report.metrics.brainStateKB = +(b.stateBytes.end / 1024).toFixed(1);
      const id = t.manifest.type === "performance" ? "H4" : "E1";
      if (b.stateBytes.end > LIMITS.H4.stateGrowth * Math.max(b.stateBytes.start, 1024)) report.errors.push(`${id} brain: its state grows from ${(b.stateBytes.start / 1024).toFixed(1)} KB to ${(b.stateBytes.end / 1024).toFixed(1)} KB over 10 minutes; keep a fixed number of agents and no growing lists`);
      else if (b.stateBytes.end > LIMITS.H4.stateBytes) report.warnings.push(`${id} brain: ${(b.stateBytes.end / 1024).toFixed(0)} KB of state; keep it under ${LIMITS.H4.stateBytes >> 10} KB`);
      if (t.manifest.type === "performance") ran.push("H4");
    }
  }
  // The id names files (the Metal and its layout), so nothing is written for one that isn't a plain id or isn't the
  // manifest's (checkDefinition says so for the second).
  if (!validId(def.id)) report.errors.push(`E1 scene.js: id ${JSON.stringify(def.id)} must be 3 to 40 characters of lower-case letters, digits and single hyphens`);
  // A package's shader header is its scene API's, fixed when that API was (web/scene-api-<api>.js), as the app makes it;
  // a built-in's is today's web/host.js. checkManifest already says when the api is one this SDK doesn't know.
  const metalHost = t.builtIn ? host : loadApiHost(t.manifest.api);
  if (opts.metal !== false && metalHost && validId(def.id) && def.id === t.manifest.id) {
    step("Metal convert");
    const m = toMetal(def, metalHost);
    if ("error" in m) (m.unavailable ? report.warnings : report.errors).push(`E2 metal: ${m.error}`);
    else {
      ran.push("E2");
      report.metrics.uniformBytes = m.layout.size;
      report._metal = m;
      // Compiled as the app compiles it, on a Mac with the Command Line Tools; a compile error is the app's too.
      for (const [pass, msl] of [["", m.metal], ["its coarse pass: ", m.coarse?.metal], ...Object.entries(m.passes ?? {}).map(([id, p]) => [`its ${id} pass: `, p.metal])]) {
        if (!msl) continue;
        step(`Metal compile${pass ? ` (${pass.slice(4, -2)})` : ""}`);
        const c = compileMetal(msl);
        if (c.error) report.errors.push(`E2 metal: ${pass}it doesn't compile: ${c.error}`);
        else if (c.skipped) report.info.push(`E2 metal: ${pass}Metal not compiled: ${c.skipped}`);
      }
      // The app refuses a package whose Metal is larger than 512 KB. Metal spells each float literal out in full
      // (0.123 becomes 0.12300000339746475219726562), so a long table of numbers grows about four times.
      const mslBytes = Buffer.byteLength(m.metal, "utf8");
      if (!t.builtIn && mslBytes > MAX_METAL) report.errors.push(`E2 metal: its Metal version is ${Math.ceil(mslBytes / 1024)} KB, and the app refuses one larger than ${MAX_METAL >> 10} KB (Metal spells each float literal out in full, so a long table of numbers grows about four times); shorten the tables or compute them`);
      // The app hands uniforms over with setFragmentBytes, which Apple sizes for up to 4 KB (scope's stereo traces
      // already go past it and work); more is slower to send every frame.
      if (m.layout.size > LIMITS.H4.uniformBytes) report.errors.push(`${t.manifest.type === "performance" ? "H4" : "E2"} metal: ${m.layout.size} bytes of uniforms, past ${LIMITS.H4.uniformBytes >> 10} KB; trim agent slots or params`);
      else if (m.layout.size > 4096) report.info.push(`E2 metal: ${m.layout.size} bytes of uniforms, past the 4 KB Apple sizes setFragmentBytes for (it works, a little slower to send)`);
      // E2: the Metal committed with the scene (the app's, or the package's metal/) is what the converter makes now.
      const dir = t.builtIn ? join(dirname(t.sceneFile), "metal") : join(t.dir, "metal");
      const mslPath = join(dir, `${def.id}.metal`), jsonPath = join(dir, `${def.id}.json`);
      const body = (x) => x.slice(x.indexOf("\n") + 1); // past the "Generated by" line
      // A package's only as files in its folder, as pack carries them.
      const read = (f) => { try { return readRegular(f, MAX_BYTES, t.builtIn ? {} : { within: t.dir }); } catch (e) { report.errors.push(`E2 metal: ${f} can't be read: ${e.message}`); } };
      const msl = read(mslPath), layout = msl ? read(jsonPath) : null;
      let parsed;
      try { parsed = layout ? JSON.parse(layout.toString("utf8")) : undefined; } catch { parsed = null; }
      // The layout without `tools` (which converters made it: scenes-to-metal.mjs records them for the built-in scenes).
      const layoutOf = (l) => { if (!l || typeof l !== "object") return l; const { tools, ...rest } = l; return rest; };
      // Made from this shader with other converters: equivalent Metal written differently (renamed temporaries, pow as
      // powr). A warning, not a stale scene: adopting new converters is one deliberate commit of every scene.
      const otherTools = parsed?.tools && parsed.fragHash === m.layout.fragHash
        && (parsed.tools.glslang !== metalTools().glslang || parsed.tools.spirvCross !== metalTools().spirvCross);
      if (msl) {
        if (body(msl.toString("utf8")) !== body(m.metal)) {
          if (otherTools) report.warnings.push(`E2 metal: ${mslPath} was made with glslang ${parsed.tools.glslang} and spirv-cross ${parsed.tools.spirvCross}; these (${metalTools().glslang}, ${metalTools().spirvCross}) write it differently. To adopt them, regenerate every scene in one commit (${t.builtIn ? "node tools/scenes-to-metal.mjs --all" : "mm-scene metal"})`); // repo-only message
          else report.errors.push(`E2 metal: ${mslPath} is not what the converter makes from scene.js now; regenerate it (${t.builtIn ? `node tools/scenes-to-metal.mjs ${def.id}` : "mm-scene metal"})`); // repo-only message
        } else if (layout && !isDeepStrictEqual(layoutOf(parsed), layoutOf(m.layout))) report.errors.push(`E2 metal: ${jsonPath} (the uniform layout and fragHash) is stale; regenerate it`);
      } else if (msl === null && t.builtIn) report.errors.push(`E2 metal: no ${mslPath}; run node tools/scenes-to-metal.mjs ${def.id}`); // repo-only message
      // A coarse-field scene's coarse pass, and a scene's passes, the same way (built-in scenes only).
      for (const [name, made] of [["coarse", m.coarse], ...Object.entries(m.passes ?? {})]) {
        if (!made || !t.builtIn) continue;
        const cPath = join(dir, `${def.id}.${name}.metal`), cJson = join(dir, `${def.id}.${name}.json`);
        const cmsl = read(cPath), clayout = cmsl ? read(cJson) : null;
        let cparsed;
        try { cparsed = clayout ? JSON.parse(clayout.toString("utf8")) : undefined; } catch { cparsed = null; }
        if (!cmsl) report.errors.push(`E2 metal: no ${cPath}; run node tools/scenes-to-metal.mjs ${def.id}`); // repo-only message
        else if (body(cmsl.toString("utf8")) !== body(made.metal) && !otherTools) report.errors.push(`E2 metal: ${cPath} is not what the converter makes from scene.js now; regenerate it (node tools/scenes-to-metal.mjs ${def.id})`); // repo-only message
        else if (clayout && !isDeepStrictEqual(layoutOf(cparsed), layoutOf(made.layout))) report.errors.push(`E2 metal: ${cJson} (the uniform layout and fragHash) is stale; regenerate it`);
      }
    }
  }
  // The bundle pack would make, read as the app reads it (lib/app.mjs): the backstop for anything the rules above miss.
  // The app refuses a scene with a brain, feeds or location today; a plain check still checks one, for when it can.
  if (!t.builtIn && !report.errors.length && validId(def.id) && def.id === t.manifest.id) {
    const asks = ungrantable(t.manifest);
    const later = Object.hasOwn(def, "agents") || asks.capabilities.length > 0 || asks.feeds.length > 0;
    if (opts.strict || opts.listing || !later) {
      const files = { "scene.json": readRegular(join(t.dir, "scene.json"), MAX_BYTES, { within: t.dir }) ?? Buffer.alloc(0), "scene.def.json": Buffer.from(frozen?.json ?? canonical(def)) };
      if (report._metal) {
        files[`metal/${def.id}.metal`] = Buffer.from(report._metal.metal);
        files[`metal/${def.id}.json`] = Buffer.from(JSON.stringify(report._metal.layout));
      }
      const why = appRefusal(files, { metal: !!report._metal });
      if (why) report.errors.push(`${why.startsWith("its Metal") ? "E2" : "E1"} the app would refuse the bundle: ${why}`);
    }
  }
  if (opts.draw !== false && !report.errors.some((e) => e.includes("scene.js threw"))) {
    const go = async (open) => {
      if (!opts.reference) step("reference");
      const ref = opts.reference ?? (await reference(open, { quick: opts.quick }));
      const d = await drawChecks(open, t.sceneFile, t.manifest, { reference: ref, quick: opts.quick, stillOut: opts.stillOut, def, log: opts.log, only: opts.only });
      add(d);
      ran.push(...d.ran);
    };
    if (opts.open) await go(opts.open);
    else { step("start the browser"); await withHarness(go, { gpu: opts.gpu }); }
  }
  // A check a built-in scene is excepted from (catalog.mjs BUILT_IN_EXCEPTIONS) still runs, and what it finds is a
  // warning that names the exception.
  const excepted = t.builtIn ? BUILT_IN_EXCEPTIONS[t.manifest.id] : undefined;
  if (excepted?.checks) report.errors = report.errors.filter((e) => {
    const why = excepted.checks[idOf(e)];
    if (why) report.warnings.push(`${e} [an exception granted to this built-in scene on ${excepted.granted}: ${why}]`);
    return !why;
  });
  return finish(report, t.manifest.type, ran, opts.draw !== false);
}

/** Each check in the standard, for this type: pass, fail, warn, or why it didn't run here. */
function finish(report, type, ran, drew = true) {
  const status = {};
  for (const c of STANDARD) {
    if (type && !applies(c.id, type)) continue;
    // A message with no check id counts against E1, so no row passes while ok is false.
    const msgs = (list) => list.filter((m) => (idOf(m) ?? "E1") === c.id);
    // E14 runs with --listing only: a plain check never names it.
    if (c.listingOnly && !ran.includes(c.id) && !msgs(report.warnings).length && !msgs(report.errors).length) continue;
    if (msgs(report.errors).length) status[c.id] = "fail";
    else if (msgs(report.warnings).length) status[c.id] = "warn";
    else if ((c.id === "E4" || c.id === "E9") && !report.tags?.includes("Themeable")) status[c.id] = "n/a: not Themeable (it draws no palette color, so its colors are its own)";
    else if (ran.includes(c.id)) status[c.id] = "pass";
    else if (c.how === "bench") status[c.id] = "bench: mm-scene bench on a Mac";
    else if (c.how === "host") status[c.id] = "host: tested in the app";
    else status[c.id] = drew ? "not run" : "not run (--no-draw)";
  }
  if (report.only?.length) for (const id of Object.keys(status)) if (!report.only.includes(id) && status[id] !== "fail" && status[id] !== "warn") delete status[id];
  report.checks = status;
  report.ok = report.errors.length === 0;
  return report;
}

const hex = (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`;
// Control characters (escape sequences that move the cursor, rewrite or hide lines, or set the clipboard), line and
// paragraph separators and bidirectional overrides; ASCII escapes only, as a line separator can't sit in a regex literal.
const UNSAFE = "\\u0000-\\u0008\\u000b-\\u001f\\u007f-\\u009f\\u061c\\u200e\\u200f\\u2028\\u2029\\u202a-\\u202e\\u2066-\\u2069";
const TERMINAL = new RegExp(`[${UNSAFE}]`, "g"), LINE = new RegExp(`[\\t${UNSAFE}]`, "g");
/**
 * Text for a terminal or a chat, from whatever a stranger's scene or bundle put in it (a thrown message, a file name, an
 * id): its control characters and bidirectional overrides written out as \uXXXX, so it can only ever be read. Its line
 * breaks and tabs stay (the CLI's own lines); `shownLine` writes out tabs and indents every line after the first, for a
 * message that is one item of a list, so nothing it quotes starts a line of the list's own.
 */
export const shown = (s) => String(s).replace(TERMINAL, hex);
export const shownLine = (s) => String(s).replace(LINE, hex).replaceAll("\n", "\n      ");

/** The report as text for a terminal or a chat: problems first, then each check of the standard and the numbers. */
export function formatReport(r) {
  const reacts = (r.tags ?? []).filter((t) => t !== "Themeable");
  const lines = [`${shownLine(r.id ?? r.target)}: ${r.ok ? "ok" : "FAIL"}${r.type ? ` · ${shownLine(r.type)}` : ""}${r.tags?.includes("Themeable") ? " · Themeable" : ""}${reacts.length ? ` · reacts to ${reacts.join(", ")}` : ""}`];
  for (const e of r.errors) lines.push(`  ✗ ${shownLine(e)}`);
  for (const w of r.warnings) lines.push(`  ! ${shownLine(w)}`);
  for (const i of r.info) lines.push(`  · ${shownLine(i)}`);
  if (r.checks) {
    const mark = (v) => (v === "pass" ? "✓" : v === "fail" ? "✗" : v === "warn" ? "!" : "·");
    const row = Object.entries(r.checks).map(([id, v]) => `${mark(v)} ${id}`);
    lines.push(`  ${row.join("  ")}`);
    const later = [...new Set(Object.values(r.checks).filter((v) => !["pass", "fail", "warn"].includes(v)))];
    for (const v of later) lines.push(`    ${Object.entries(r.checks).filter(([, x]) => x === v).map(([id]) => id).join(", ")}: ${v}`);
  }
  const m = r.metrics;
  const parts = [];
  const add = (key, label, unit = "") => { if (m[key] !== undefined && m[key] !== null) parts.push(`${label} ${m[key]}${unit}`); };
  add("costVsSmoke", "cost ×reference"); add("estMs", "≈ms at 3840x1080"); add("halfDetailCost", "Detail 0.5 time ×");
  add("pace", "pace"); add("paceVsSmoke", "pace ×reference"); add("paceRegionVsSmoke", "fastest region ×reference");
  add("flashes_silence", "flashes/s"); add("flashes_worst", "flashes/s at extremes"); add("flashes_fast", "flashes/s fast music"); add("flashes_demo", "flashes/s demo"); add("flashes_stress", "flashes/s wild feeds");
  // The 16:9 runs: the worst over every theme, and the theme it was in.
  for (const [kind, label] of [["silence", ""], ["worst", " at extremes"], ["fast", " fast music"], ["demo", " demo"], ["stress", " wild feeds"]]) {
    if (m[`flashes16_${kind}`] === undefined) continue;
    const th = m[`flashes16Theme_${kind}`];
    parts.push(`flashes/s 16:9${label}${th ? ` (${shownLine(th)})` : ""} ${m[`flashes16_${kind}`]}${m[`redFlashes16_${kind}`] ? `, red ${m[`redFlashes16_${kind}`]}` : ""}`);
  }
  add("muddy", "muddy copper", "%"); add("clip", "clipped", "%"); add("clipLoud", "clipped with full-scale music", "%"); add("clipWorst", "clipped at extremes", "%");
  add("fpsDifference", "frame-rate diff", "/255"); add("fpsMusicDifference", "frame-rate diff with music", "/255");
  add("loopSeam", "loop seam", "/255"); add("interpolation", "in-between", "/255"); add("interpolationRegion", "in-between, worst region", "/255"); add("ignoresPalette", "ignores palette", "%"); add("ownColour", "own color", "%"); add("remixContrast", "worst Remix contrast", ":1");
  add("contrast", "contrast", ":1"); add("randomContrast", "worst Random contrast", ":1"); add("ssimSize", "SSIM size"); add("ssimDetail", "SSIM detail");
  add("musicResponse", "music response", "%"); add("quietResponse", "at -40 dBFS", "%"); add("attack", "first frame of the onset", "%"); add("answer", "answered by 0.1 s", "%");
  add("stereoApart", "L vs R", "%"); add("uniformBytes", "uniforms", " B"); add("brainMsPerStep", "brain ms/step"); add("brainStateKB", "brain state", " KB");
  add("motionTiming", "carried picture off at other frame rates", "%"); add("brainTiming", "brain off at other step rates", "%");
  if (parts.length) lines.push(`  ${parts.join(" · ")}`);
  if (m.browser) lines.push(`  drawn in ${shownLine(m.browser)}${m.renderer ? ` (${shownLine(m.renderer)})` : ""}`);
  return lines.join("\n");
}
