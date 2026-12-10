// Loads a scene's scene.js in a sandbox (no DOM, no network, no clock, nothing of Node's) and checks its definition
// against the scene contract and its manifest, without drawing anything.
import { readFileSync, existsSync } from "node:fs";
import { join, dirname, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn, spawnSync } from "node:child_process";
import vm from "node:vm";
import { CAPABILITIES, FEEDS, TYPES, isThemeable, readsPalette, DECLARED_TAGS, withoutComments, APP_BOUNDS, BUILT_IN_EXCEPTIONS, PALETTE_ROLES, LOOK_KEYS, PARAM_FLAGS, PREV_FRAME, textFits,
  HEX_RE, MAX_FRAG, ADAPTIVE_GAP_MS, GRID_NAMES, AUDIO_NAMES, STEREO_NAMES } from "./catalog.mjs";
import { harmonyFit, BRAND } from "./palette.mjs";
import { brokenString, BROKEN, nesting, MAX_NESTING, readRegular } from "./manifest.mjs";

const here = dirname(fileURLToPath(import.meta.url));

/** web/host.js: the repo's copy when the SDK sits in the motionMagic repo, else the SDK's vendored copy. */
export function hostPath() {
  const inRepo = join(here, "..", "..", "web", "host.js");
  return existsSync(inRepo) ? inRepo : join(here, "..", "vendor", "host.js");
}

/** The host header object (AMBIENT_HOST: RESERVED and header(scene)). */
export function loadHost() {
  // Null-prototype globals here and below, as in the sandbox: nothing in the world reaches Node's Function through them.
  const ctx = Object.create(null);
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(readFileSync(hostPath(), "utf8"), ctx, { filename: "host.js" });
  return ctx.AMBIENT_HOST;
}

/** web/scene-api-<api>.js, the header of scene API `api` as it was fixed: the repo's copy, else the SDK's vendored one. */
export function apiHostPath(api) {
  const name = `scene-api-${api}.js`;
  const inRepo = join(here, "..", "..", "web", name);
  return existsSync(inRepo) ? inRepo : join(here, "..", "vendor", name);
}

/**
 * The host header object of scene API `api`, which an added scene's header is made from (the app's
 * SceneLibrary.packageHeader), so a later change to web/host.js for the built-in scenes never changes it. null for an
 * API this SDK doesn't have.
 */
export function loadApiHost(api) {
  if (!Number.isInteger(api) || api < 1 || !existsSync(apiHostPath(api))) return null;
  const ctx = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(apiHostPath(api), "utf8"), ctx, { filename: `scene-api-${api}.js` });
  return ctx.AMBIENT_HOST ?? null;
}

/**
 * An added scene's header exactly as the app makes it (SceneLibrary.packageHeader): its API's header in a world of its
 * own, given only the frozen definition's JSON. null where the app would refuse the bundle.
 */
export function packageHeader(frozenJson, api) {
  if (!Number.isInteger(api) || api < 1 || !existsSync(apiHostPath(api))) return null;
  const ctx = Object.create(null);
  ctx.__def = String(frozenJson);
  vm.createContext(ctx);
  try {
    vm.runInContext(readFileSync(apiHostPath(api), "utf8"), ctx, { filename: `scene-api-${api}.js` });
    const h = vm.runInContext("AMBIENT_HOST.header(JSON.parse(__def))", ctx, { timeout: 2000 });
    return typeof h === "string" ? h : null;
  } catch {
    return null;
  }
}

/** The header the app puts before `frag`, including a brain's agent slots (koi-brain's host.js adds the same); with
 * pass "coarse", before a coarse-field scene's `coarse.frag`. */
export function headerFor(host, def, pass) {
  let h = host.header(def, pass);
  if (def.agents && !h.includes("u_agents4")) h = h.replace("#line 1", `uniform vec4 u_agents4[${def.agents.slots}];\n#line 1`);
  return h;
}

/** What a function in a scene's definition becomes once it is plain data (a brain's init, step and write). */
export const FUNCTION_MARK = "[function]";

// Node's permission model: its flag, and how a folder is granted, on this Node (stable from 22.13).
const [NODE_MAJOR, NODE_MINOR] = process.versions.node.split(".").map(Number);
const PERMISSION = NODE_MAJOR > 22 || (NODE_MAJOR === 22 && NODE_MINOR >= 13) ? "--permission" : "--experimental-permission";
const READ_LIB = `--allow-fs-read=${NODE_MAJOR >= 22 ? here : join(here, "*")}`;

// How long scene.js has to load (and its definition to be read), and a brain to be checked. The brain's check is about
// 4400 frames in its runs and 72000 ticks in the ten-minute one, some 25 s at the 1 ms a frame the cost rule allows, so
// a slow machine has room; a brain past 1 ms a frame is reported as its cost and checked in shorter runs, not stopped. The child keeps to them
// itself; the parent stops a child that outlasts them anyway.
const LOAD_MS = 2000, BRAIN_MS = 40_000;
// The SDK's own sandbox limits (scene.js's size, the child's output), not the definition's: they stay here. The shader's
// cap is the app's, MAX_FRAG in catalog.mjs.
const MAX_SOURCE = 1 << 20, MAX_OUTPUT = 16 << 20;
const SANDBOX = [PERMISSION, READ_LIB, join(here, "sandbox.mjs")];
// The child's whole environment: a fixed time zone and locale (none of the machine's, nor of who runs the checks), so
// what a scene registers from a date or a number's local spelling freezes the same wherever it is packed or verified.
const SANDBOX_ENV = { TZ: "UTC", LC_ALL: "C" };

/**
 * How many seconds each of a brain's six checking runs may take (at 60, 60, 120 and 30 frames a second, unevenly and
 * through a stall: some 440 frames a second in all, with a 60-a-second frame's two ticks at most), from its cost a frame
 * at 60 a second and the time left, with half as much again in hand: 10, or for a brain too slow for that, as many
 * quarter seconds as fit. 0 when not even a quarter second fits, and then it can't be checked.
 */
export function brainCheckSeconds(msPerStep, leftMs) {
  const fit = Math.floor((leftMs / (1.5 * 480 * Math.max(msPerStep, 1e-6))) * 4) / 4;
  return fit >= 0.25 ? Math.min(10, fit) : 0;
}

/** Keys JSON may carry that mean something to a JavaScript object; never kept from what a scene registered. */
const unsafeKey = (k) => k === "__proto__" || k === "constructor" || k === "prototype";

/** What to send the child for this file and how long to wait for it, or why it isn't loaded at all. */
function request(file, { brain, timeoutMs } = {}) {
  // Only a file of at most 1 MB in the scene's own folder: never a FIFO (waited on for ever), a device or a link out.
  let raw;
  try { raw = readRegular(file, MAX_SOURCE, { within: dirname(file) }); }
  catch (e) { return { src: "", early: e.size !== undefined ? `scene.js is ${(e.size / 1024).toFixed(0)} KB; at most ${MAX_SOURCE >> 10} KB` : `scene.js can't be read: ${e.message}` }; }
  if (raw === null) return { src: "", early: `there is no scene.js at ${file}` };
  const src = raw.toString("utf8");
  const brainMs = timeoutMs ?? BRAIN_MS;
  return {
    src,
    // Run as plain "scene.js" wherever it sits, so nothing it registers (an error's stack, say) depends on its folder:
    // pack and verify (which freezes a copy in a temporary folder) then freeze the same bytes.
    input: JSON.stringify({ src, filename: basename(file), brain: brain ?? null, loadMs: LOAD_MS, brainMs }),
    watchdog: 2 * LOAD_MS + (brain ? brainMs : 0) + 3000,
  };
}

/** The child's answer, as loadSceneFile returns it. */
function answer(src, { stdout, stderr, killed, overflow, watchdog, brain }) {
  if (overflow) return { registered: [], src, error: `scene.js gave too much output while loading (over ${MAX_OUTPUT >> 20} MB); a scene's definition is never that big` };
  if (killed) return { registered: [], src, error: `scene.js${brain ? " or its brain" : ""} ran over ${watchdog / 1000} s while loading and was stopped` };
  let out;
  try { out = JSON.parse(stdout, (k, v) => (unsafeKey(k) ? undefined : v)); } catch {
    const why = String(stderr ?? "").trim().split("\n").filter(Boolean).slice(-2).join(" ");
    return { registered: [], src, error: `scene.js could not be loaded${why ? `: ${why}` : ""}` };
  }
  const registered = Array.isArray(out?.registered) ? out.registered : [];
  // In UTF-8 bytes, as the app measures it (ScenePackages.checkDefinition: frag.utf8.count).
  const fragBytes = (d) => (typeof d?.frag === "string" ? Buffer.byteLength(d.frag, "utf8") : 0);
  const big = registered.find((d) => fragBytes(d) > MAX_FRAG);
  if (big) return { registered: [], src, error: `its shader is ${(fragBytes(big) / 1024).toFixed(0)} KB; at most ${MAX_FRAG >> 10} KB` };
  // As deep as the app's JSON reader goes and no deeper, so nothing that walks a definition out here can overflow.
  if (registered.some((d) => nesting(d) > MAX_NESTING)) return { registered: [], src, error: `its definition nests lists and objects more than ${MAX_NESTING} deep, which the app's JSON reader refuses` };
  return { registered, src, ...(out.error ? { error: String(out.error) } : {}), ...(out.brain ? { brain: out.brain } : {}) };
}

/**
 * Loads scene.js for the checks. It runs in a child Node process under Node's permission model (no file writes, no
 * reads outside the SDK's lib/, no child processes, workers or native code, and no environment but a fixed time zone and
 * locale), in a JavaScript world
 * of its own (lib/sandbox.mjs): only `Ambient.registerScene` and plain JavaScript, no window, document, fetch, timers,
 * require or code generation from strings, nothing of Node's ever handed to it, and a time limit on every moment it
 * runs. So a scene you didn't write can be checked without it reaching your files or your keys; the checks are evidence
 * about a scene, not proof against one built to fool them. `brain` (the scene's type) also checks its brain there,
 * within `timeoutMs` (40 s by default). Blocks until it's done; loadSceneFileAsync doesn't.
 * @returns {{ registered: object[], src: string, error?: string, brain?: object }} registered is plain data, as the
 * app's JSON.stringify of its scenes makes it, with functions as FUNCTION_MARK.
 */
export function loadSceneFile(file, opts = {}) {
  const q = request(file, opts);
  if (q.early) return { registered: [], src: q.src, error: q.early };
  const r = spawnSync(process.execPath, SANDBOX, { input: q.input, env: SANDBOX_ENV, encoding: "utf8", timeout: q.watchdog, maxBuffer: MAX_OUTPUT });
  const overflow = r.error?.code === "ENOBUFS" || r.error?.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER";
  return answer(q.src, { stdout: r.stdout, stderr: r.stderr, overflow, killed: !overflow && (r.error?.code === "ETIMEDOUT" || !!r.signal), watchdog: q.watchdog, brain: opts.brain });
}

/** loadSceneFile without blocking: for the checks and the MCP server, which keep answering while a scene loads. */
export function loadSceneFileAsync(file, opts = {}) {
  let q;
  try { q = request(file, opts); } catch (e) { return Promise.reject(e); }
  if (q.early) return Promise.resolve({ registered: [], src: q.src, error: q.early });
  return new Promise((resolve) => {
    const child = spawn(process.execPath, SANDBOX, { env: SANDBOX_ENV, stdio: ["pipe", "pipe", "pipe"] });
    const out = [], err = [];
    let bytes = 0, killed = false, overflow = false;
    const timer = setTimeout(() => { killed = true; child.kill("SIGKILL"); }, q.watchdog);
    child.stdout.on("data", (d) => {
      bytes += d.length;
      if (bytes > MAX_OUTPUT) { overflow = true; child.kill("SIGKILL"); } else out.push(d);
    });
    child.stderr.on("data", (d) => { if (err.length < 64) err.push(d); });
    child.stdin.on("error", () => {}); // a child stopped early closes its end
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      resolve(answer(q.src, { stdout: Buffer.concat(out).toString("utf8"), stderr: Buffer.concat(err).toString("utf8"), overflow,
        killed: !overflow && (killed || !!signal), watchdog: q.watchdog, brain: opts.brain }));
    });
    child.stdin.end(q.input);
  });
}

// Whitespace within one line: \s without what ^ under the m flag takes as a line's end, so a pattern from a line's start
// never runs on across blank lines (from every line start, which takes time growing with the square of the shader).
const INLINE_WS = "[^\\S\\n\\r\\u2028\\u2029]*";
// Words GLSL 4.50 (the Metal conversion) or ES 3.00 (the web) reserve, which scenes tend to pick as names.
const GLSL_RESERVED = ["patch", "sample", "subroutine", "common", "partition", "active", "filter", "input", "output", "resource",
  "noperspective", "precise", "buffer", "shared", "coherent", "volatile", "restrict", "readonly", "writeonly", "superp",
  "namespace", "using", "cast", "interface", "union", "goto", "inline", "noinline", "external", "fixed", "unsigned", "half",
  "sizeof", "template", "this", "class", "public", "static", "extern", "long", "short", "double", "asm", "enum", "typedef"];
const LUMA = [[0.299, 0.587, 0.114], [0.2126, 0.7152, 0.0722]];

/** GLSL without its comments, so words in comments never trip a rule: read as the app and GLSL read them (catalog.mjs). */
export const stripComments = withoutComments;

/** What the shader and definition actually use, as capability names. */
export function usedCapabilities(def) {
  const frag = stripComments(def.frag ?? "");
  const used = new Set();
  if (def.music || def.stereo || AUDIO_NAMES.test(frag)) used.add("music");
  if (def.stereo || STEREO_NAMES.test(frag)) used.add("music.stereo");
  if (def.feedback || PREV_FRAME.test(frag)) used.add("feedback");
  if (def.agents) used.add("agents");
  if (def.fullRate) used.add("full-rate");
  return used;
}

/**
 * The definition's flags as the app reads them: `(d[k] as? NSNumber)?.boolValue ?? false`, so anything but a JSON true
 * or false is false there, while the scene API's header (and these checks) read it as JavaScript truthiness; and any
 * agents key at all as a brain.
 * @returns {string[]}
 */
export function flagErrors(def) {
  const out = [];
  for (const k of ["music", "stereo", "feedback", "fullRate", "noMusic", "sharp", "noTemporal"]) if (def[k] !== undefined && typeof def[k] !== "boolean") out.push(`${k} must be true or false`);
  if (Object.hasOwn(def, "agents") && (def.agents === null || typeof def.agents !== "object")) out.push("agents must be a brain ({ slots, init, step, write } or { slots, frame }) or left out");
  out.push(...adaptiveDrawErrors(def));
  if (Array.isArray(def.params)) def.params.forEach((p, i) => {
    for (const k of PARAM_FLAGS) if (p && typeof p === "object" && p[k] !== undefined && typeof p[k] !== "boolean")
      out.push(`params[${i}]${typeof p.key === "string" ? ` (${p.key})` : ""}: ${k} must be true or false`);
  });
  return out;
}

// ADAPTIVE_GAP_MS lives in catalog.mjs (one home); re-exported for callers that import it here.
export { ADAPTIVE_GAP_MS };

/**
 * A scene's `adaptiveDraw: { maxGapMs, fast }`: the widest gap between drawn frames the app may give it while
 * its motion is slow, blending between. A number of milliseconds within ADAPTIVE_GAP_MS, and never on a scene that must
 * be drawn every frame for its music or its trails (music, feedback) or whose brain steps frame by frame (init, step,
 * write): the app would read the block as absent there, so it is an error rather than a promise that does nothing. A
 * fullRate scene may carry it (drawn on every refresh unless its measured motion is slow), and so may a noTemporal one
 * (the app compiles in the offset its measure needs, and still never upscales it temporally). `fast` names the scene's
 * own sliders that bring something small and fast the measure could miss, each with a line (a finite number, 0 or
 * more): while the magnitude of one's value is over its line, the scene is drawn at its fixed rate.
 * @returns {string[]}
 */
export function adaptiveDrawErrors(def) {
  if (!Object.hasOwn(def, "adaptiveDraw") || def.adaptiveDraw === undefined) return [];
  const a = def.adaptiveDraw, [lo, hi] = ADAPTIVE_GAP_MS;
  const out = [];
  if (a === null || typeof a !== "object" || Array.isArray(a)) out.push("adaptiveDraw must be { maxGapMs: <milliseconds>, fast: { <slider>: <line> } } or left out");
  else {
    if (!(typeof a.maxGapMs === "number" && a.maxGapMs >= lo && a.maxGapMs <= hi)) out.push(`adaptiveDraw.maxGapMs must be a number of milliseconds from ${lo} to ${hi}`);
    if (a.fast !== undefined) {
      if (a.fast === null || typeof a.fast !== "object" || Array.isArray(a.fast)) out.push("adaptiveDraw.fast must be an object of the scene's own slider keys to numbers, or left out");
      else {
        const sliders = new Set((Array.isArray(def.params) ? def.params : []).filter((p) => p && typeof p === "object" && typeof p.key === "string" && (p.options === undefined || p.options === null)).map((p) => p.key));
        for (const [k, v] of Object.entries(a.fast)) {
          if (!sliders.has(k)) out.push(`adaptiveDraw.fast.${k} must name one of the scene's own sliders`);
          else if (!(typeof v === "number" && Number.isFinite(v) && v >= 0)) out.push(`adaptiveDraw.fast.${k} must be a finite number, 0 or more`);
        }
      }
    }
  }
  for (const k of ["music", "feedback"]) if (def[k] === true) out.push(`adaptiveDraw is for calm scenes; a ${k} scene is drawn every frame, so the app ignores it (drop adaptiveDraw)`);
  const brain = def.agents;
  const isFn = (f) => typeof f === "function" || f === FUNCTION_MARK;
  if (brain && typeof brain === "object" && !isFn(brain.frame) && ["init", "step", "write"].some((f) => isFn(brain[f])))
    out.push("adaptiveDraw can't go with a brain that steps frame by frame (init, step, write); use a frame brain, or drop adaptiveDraw");
  return out;
}

// E14 (--listing only): signs in scene.js's text, comments included, that its code was ported from another site.
const SHADER_SITES = ["shadertoy.com", "glslsandbox.com", "twigl.app", "editor.isf.video", "interactiveshaderformat.com", "vertexshaderart.com", "neort.io"];
const SHADERTOY_NAME = /\bmainImage(?=\s*\()|\bi(?:Time|Resolution|Mouse|Channel[0-3]|ChannelResolution|Frame|TimeDelta|Date|SampleRate)\b/g;
const CREATIVE_COMMONS = /Creative Commons|\bCC[- ]BY(?:-NC)?(?:-SA|-ND)?\b/i;
const LICENSE_LINE = /^\s*(?:\/\/|\/?\*|#)?\s*(?:SPDX-License-Identifier|License|Licence)\s*:\s*(\S.*)$/im;

/**
 * Signs that scene.js was ported from another site, each matched once with the line it is first on. A heuristic: E14
 * warns with them, never errors. A License or SPDX line naming scene.json's own license is no sign.
 * @param {string} text scene.js as text
 * @param {{ license?: string }} [manifest]
 * @returns {{ sign: string, line: number }[]}
 */
export function provenanceSigns(text, manifest) {
  if (typeof text !== "string") return [];
  const lineAt = (i) => text.slice(0, i).split("\n").length;
  const signs = [];
  const names = [];
  let first = -1;
  for (const m of text.matchAll(SHADERTOY_NAME)) {
    if (first < 0) first = m.index;
    if (!names.includes(m[0])) names.push(m[0]);
    if (names.length === 2) break;
  }
  if (first >= 0) signs.push({ sign: `Shadertoy names ${names.join(", ")}`, line: lineAt(first) });
  const lower = text.toLowerCase();
  let site = null;
  for (const s of SHADER_SITES) { const i = lower.indexOf(s); if (i >= 0 && (!site || i < site.i)) site = { s, i }; }
  if (site) signs.push({ sign: `a shader-site address (${site.s})`, line: lineAt(site.i) });
  const cc = CREATIVE_COMMONS.exec(text);
  if (cc) signs.push({ sign: `a Creative Commons license ("${cc[0]}")`, line: lineAt(cc.index) });
  const own = String(manifest?.license ?? "").trim().toLowerCase();
  for (const m of text.matchAll(new RegExp(LICENSE_LINE.source, "gim"))) {
    const named = m[1].replace(/\s*\*\/.*$/, "").trim();
    if (!named || named.toLowerCase() === own) continue;
    signs.push({ sign: `a License line "${named.length > 60 ? `${named.slice(0, 57)}...` : named}"`, line: lineAt(m.index + m[0].indexOf(m[1])) });
    break;
  }
  return signs.sort((a, b) => a.line - b.line);
}

/**
 * The contract checks that need no GPU.
 * @returns {{ errors: string[], warnings: string[], info: string[] }}
 */
export function checkDefinition(def, manifest, host, opts = {}) {
  const errors = [], warnings = [], info = [];
  // Every message leads with the vetting standard's check id (lib/standard.mjs).
  let id = "E1";
  const err = (s) => errors.push(`${id} scene.js: ${s}`), warn = (s) => warnings.push(`${id} scene.js: ${s}`), note = (s) => info.push(`${id} scene.js: ${s}`);
  if (!def || typeof def !== "object") return { errors: ["E1 scene.js: registerScene was not called with a scene"], warnings, info };
  const broken = brokenString(def);
  if (broken) err(`${broken} ${BROKEN}`);
  if (manifest && def.id !== manifest.id) err(`id "${def.id}" must match the manifest's id "${manifest.id}"`);
  // The app's bounds on what a definition holds (ScenePackages.checkDefinition), each said below where it applies.
  const B = APP_BOUNDS;
  if (!textFits(def.name, B.text)) err(`name must be text of at most ${B.text} characters; the app refuses the scene otherwise`);
  else if (manifest && def.name !== manifest.name) warn(`name "${def.name}" differs from the manifest's "${manifest.name}" (the menu shows the scene's)`);
  if (typeof def.frag !== "string" || !def.frag.includes("void main")) err("frag must be the fragment shader source with a main()");
  // The app's limits (ScenePackages.checkDefinition): a period of at least a second, and so on below.
  if (def.period !== undefined && !(typeof def.period === "number" && def.period >= B.period[0] && def.period <= B.period[1])) err("period must be a number of seconds from 1 to 1,000,000 (the app refuses others)");
  for (const e of flagErrors(def)) err(e);
  if (def.themes !== undefined && def.themes !== null && !Array.isArray(def.themes)) err("themes must be a list");
  else if (Array.isArray(def.themes) && def.themes.length > B.themes) err(`${def.themes.length} themes; the app takes at most ${B.themes}`);
  id = "E10";
  if (def.minDetail !== undefined && !(def.minDetail > 0 && def.minDetail <= 1)) err("minDetail must be a fraction up to 1");
  else if (def.minDetail < B.minDetail.min) warn(`minDetail ${def.minDetail} is below ${B.minDetail.min}; the app clamps it to ${B.minDetail.clamp}`);
  else if (def.minDetail > B.minDetail.max) err(`minDetail ${def.minDetail} is above ${B.minDetail.max}; slower Macs can't lower its detail enough to hold the frame rate`);
  id = "E1";

  // Params. A package's reserved names are its scene API's (an API 1 package's header never declared the grid's).
  const apiHost = manifest && manifest.builtIn !== true ? loadApiHost(manifest.api) : null;
  const reserved = new Set((apiHost ?? host).RESERVED);
  if (def.params !== undefined && def.params !== null && !Array.isArray(def.params)) err("params must be an array");
  const params = Array.isArray(def.params) ? def.params : [];
  const keys = new Set();
  params.forEach((p, i) => {
    const at = `params[${i}]${p?.key ? ` (${p.key})` : ""}`;
    if (!p || typeof p.key !== "string" || !/^[A-Za-z][A-Za-z0-9]*$/.test(p.key)) { err(`${at}: key must be letters and digits, starting with a letter`); return; }
    // The SDK drops these keys from anything a scene hands over (a theme's params by key would lose them).
    if (p.key === "constructor" || p.key === "prototype") err(`${at}: "${p.key}" can't be a key; pick another name`);
    if (reserved.has(p.key)) err(`${at}: "${p.key}" is a host uniform name (the host reserves it); the app refuses the scene`);
    if (keys.has(p.key)) err(`${at}: duplicate key`);
    keys.add(p.key);
    if (p.label === undefined || p.label === null) warn(`${at}: no label; Settings will show the key`);
    else if (!textFits(p.label, B.text)) err(`${at}: label must be text of at most ${B.text} characters (the app refuses the scene otherwise)`);
    // The numbers a control can take (the app: finite, and no larger than 1e9 either way).
    const big = (v) => typeof v === "number" && !(Math.abs(v) <= B.number);
    if (typeof p.default !== "number") err(`${at}: default must be a number`);
    for (const k of ["min", "max", "step"]) if (p[k] !== undefined && typeof p[k] !== "number") err(`${at}: ${k} must be a number`);
    for (const k of ["default", "min", "max", "step"]) if (big(p[k])) err(`${at}: ${k} ${p[k]} is larger than a control can take; the app takes numbers up to ${B.number} either way`);
    if (p.options !== undefined && p.options !== null) {
      if (!Array.isArray(p.options) || p.options.some((o) => !Array.isArray(o) || o.length !== 2 || typeof o[0] !== "string" || typeof o[1] !== "number"))
        err(`${at}: options must be [["Label", value], ...]`);
      else if (p.options.some((o) => !textFits(o[0], B.text) || big(o[1]))) err(`${at}: each option's label must be text of at most ${B.text} characters and its value a number up to ${B.number} either way (the app refuses the scene otherwise)`);
      else if (!p.options.some((o) => o[1] === p.default)) err(`${at}: default ${p.default} is not one of its options`);
      else if (p.options.length > B.options) err(`${at}: ${p.options.length} options; the app takes at most ${B.options}`);
      else if (p.crossfade && p.options.length > B.crossfadeOptions) err(`${at}: a crossfade menu has at most ${B.crossfadeOptions} options (u_${p.key}Mix carries a share for the first ${B.crossfadeOptions} only)`);
      else if (new Set(p.options.map((o) => o[0])).size !== p.options.length) err(`${at}: two options have the same label, so Settings can't tell them apart`);
    } else {
      if (!(typeof p.min === "number" && typeof p.max === "number" && p.min < p.max)) err(`${at}: needs min < max`);
      else if (p.default < p.min || p.default > p.max) err(`${at}: default ${p.default} is outside ${p.min} to ${p.max}`);
      // The app's slider: a step above 0 (0.01 when left out), and a range a whole number of steps can cross.
      else if (typeof p.step === "number" && !(p.step > 0 && Number.isFinite((p.max - p.min) / p.step))) err(`${at}: step must be above 0 and a size a slider can step by; the app refuses the scene otherwise`);
    }
    if (p.when !== undefined && p.when !== null && (typeof p.when !== "object" || Array.isArray(p.when))) err(`${at}: when must be an object of menu param -> its value or values`);
    else for (const [k, vals] of Object.entries(p.when ?? {})) {
      const menu = params.find((q) => q?.key === k);
      if (!Array.isArray(menu?.options)) err(`${at}: when.${k} must name a menu param`);
      else if (Array.isArray(vals) && vals.length > B.when) err(`${at}: when.${k} lists ${vals.length} values; the app takes at most ${B.when}`);
      else if (![].concat(vals).every((v) => menu.options.some((o) => Array.isArray(o) && o[1] === v))) err(`${at}: when.${k} names a value the menu doesn't have`);
    }
  });
  // The scene's own Speed (pace): one at most, a slider, never down to 0 (the app takes only such a slider as one).
  const paces = params.filter((p) => p && typeof p === "object" && p.pace === true);
  if (paces.length > 1) err(`${paces.length} params are marked pace; a scene has one Speed at most`);
  for (const p of paces) {
    const at = `params[${params.indexOf(p)}]${typeof p.key === "string" ? ` (${p.key})` : ""}`;
    if (p.options !== undefined && p.options !== null) err(`${at}: pace marks a slider, not a menu`);
    else if (!(typeof p.min === "number" && p.min > 0)) err(`${at}: a pace slider's min must be above 0, so the scene never stops`);
  }
  // A param's own clock (drift, web/scenes/README.md "A param's own clock"): the app's own scenes only, with a table the
  // host takes.
  if (params.some((p) => p && typeof p === "object" && p.drift !== undefined)) {
    if (manifest?.builtIn !== true) err("drift: scene API 1 has no u_<key>Drift; a param's own clock is for the app's own scenes");
    else if (typeof host.driftProblem === "function") { const why = host.driftProblem(def); if (why) err(why); }
  }
  const shown = params.filter((p) => !p?.when).length;
  const granted = manifest?.builtIn === true ? BUILT_IN_EXCEPTIONS[def.id] : undefined;
  if (params.length > 12 && params.length <= (granted?.params ?? 12)) note(`${params.length} controls, past the 12 an added scene may have: an exception granted to this built-in scene (${granted.granted})`);
  else if (params.length > 12) err(`${params.length} controls; at most 12 (Settings shows them all at once)`);
  else if (shown > 8) note(`${shown} controls shown at once; most scenes have two to five meaningful ones`);

  // GLSL hygiene the converter and both GL dialects need.
  id = "E2";
  const frag = stripComments(def.frag ?? "");
  // Every pattern here runs on a stranger's 256 KB shader with no time limit, so none may take time growing faster than
  // its length (a line's start is matched with whitespace within that line only).
  if (new RegExp(`^${INLINE_WS}#\\s*(version|extension)\\b`, "m").test(frag)) err("frag must not have #version or #extension lines (the host adds the header)");
  if (new RegExp(`^${INLINE_WS}precision\\b`, "m").test(frag)) err("frag must not have a precision line (the host adds it)");
  for (const fn of ["audioSpectrum", "audioWave", "audioChroma", "prevFrame", "audioWaveL", "audioWaveR"])
    if (new RegExp(`\\b(float|vec3|vec4|void)\\s+${fn}\\s*\\(`).test(frag)) err(`frag defines ${fn}(), which is the host's`);
  // The grid and stems are scene API 2's: an API 1 package's header doesn't declare them, so the app can't draw it.
  const gridRead = apiHost && manifest.api < 2 ? frag.match(GRID_NAMES) : null;
  if (gridRead) err(`frag reads ${gridRead[1]}, which scene API ${manifest.api} doesn't have; set "api": 2 in scene.json (the app refuses the scene otherwise)`);
  const reservedWord = frag.match(new RegExp(`\\b(?:float|int|bool|vec[234]|ivec[234]|mat[234])\\s+(${GLSL_RESERVED.join("|")})\\b`));
  if (reservedWord) err(`frag names a variable "${reservedWord[1]}", a reserved word in GLSL 4.50, so the Mac's Metal conversion fails; rename it`);
  // Images (images: [...], read as u_image0 to u_image3) are the app's own scenes' alone for now: an added scene's are
  // never loaded, and its scene API's header declares none of their samplers.
  const builtIn = manifest?.builtIn === true;
  const ownImages = builtIn && typeof host.images === "function" ? host.images(def).length : 0;
  if (def.images !== undefined) {
    if (!builtIn) err("images: only the app's own scenes can ship images yet; an added scene's are never loaded (draw it in the shader)");
    else if (typeof host.imagesProblem === "function" && host.imagesProblem(def)) err(host.imagesProblem(def));
  }
  // Volumes (volumes: [...]) are the app's own scenes' alone for now, as images are.
  if (def.volumes !== undefined) {
    if (!builtIn) err("volumes: only the app's own scenes can ship volumes yet; an added scene's are never loaded (draw it in the shader)");
    else if (typeof host.volumesProblem === "function" && host.volumesProblem(def)) err(host.volumesProblem(def));
  }
  // Tiles (tiles: [...]) are the app's own scenes' alone for now, as images are.
  if (def.tiles !== undefined) {
    if (!builtIn) err("tiles: only the app's own scenes can stream tiles yet; an added scene's are never loaded (draw it in the shader)");
    else if (typeof host.tilesProblem === "function" && host.tilesProblem(def)) err(host.tilesProblem(def));
  }
  // Passes (passes: [...]) are the app's own scenes' alone for now, as images are.
  if (def.passes !== undefined) {
    if (!builtIn) err("passes: only the app's own scenes can have passes yet; an added scene's are never drawn (work it out in frag)");
    else if (typeof host.passesProblem === "function" && host.passesProblem(def)) err(host.passesProblem(def));
  }
  if (/\buniform\s+sampler/.test(frag) || (!ownImages && /\btexture(Lod|Offset|Grad)?\s*\(/.test(frag))) err("frag samples a texture of its own; only prevFrame() is allowed");
  if (new RegExp(`^${INLINE_WS}uniform\\b`, "m").test(frag)) err("frag declares its own uniforms; params become uniforms, nothing else reaches the shader");
  if (/\b(u_time|u_phase)\b/.test(frag) === false && !def.feedback && !def.agents) warn("frag reads neither u_phase nor u_time, so it never moves");
  id = "E3";
  const feedbackLike = def.feedback || PREV_FRAME.test(frag);
  if (feedbackLike && !/\bu_dt\b/.test(frag)) err("a feedback scene must scale every per-frame amount by u_dt (e.g. pow(decay, u_dt * 60.0)), or it changes with the frame rate");
  // Colours come from the palette: vec3 literals of three different 0-1 values usually mean a hard-coded colour.
  const literals = [...frag.matchAll(/vec3\(\s*(0?\.\d+|1\.0*|0\.0*)\s*,\s*(0?\.\d+|1\.0*|0\.0*)\s*,\s*(0?\.\d+|1\.0*|0\.0*)\s*\)/g)]
    .filter((m) => new Set([m[1], m[2], m[3]].map(Number)).size === 3)
    .filter((m) => !LUMA.some((w) => w.every((v, i) => Math.abs(Number(m[i + 1]) - v) < 2e-3))); // luminance weights are fine
  id = "E1";
  if (def.tags !== undefined && (!Array.isArray(def.tags) || def.tags.some((t) => !DECLARED_TAGS.includes(t)))) err(`tags must be a list of ${DECLARED_TAGS.map((t) => `"${t}"`).join(", ")} (Time of day, Weather and Touch are earned from feeds and capabilities)`);
  else if (Array.isArray(def.tags) && new Set(def.tags).size !== def.tags.length) err("tags lists a tag twice (the app takes at most 8 tags)");
  else if (def.tags === undefined && readsPalette(def)) warn('no tags: add tags: ["themeable"] if any colors may recolor it (the app draws a scene without it in sieveme colors only), or tags: [] if not');
  id = "E4";
  const themeable = isThemeable(def);
  if (themeable && !readsPalette(def)) err('tagged "themeable" but the shader reads none of the six palette colors, so recoloring would do nothing');
  if (literals.length && themeable)
    warn(`frag has ${literals.length} vec3 literal(s) that look like colors (${literals.slice(0, 3).map((m) => m[0]).join(", ")}${literals.length > 3 ? ", …" : ""}); take colors from the six palette uniforms so users and themes can recolor it`);

  // Color names (Josh 2026-10-17: colors named by what they draw): Settings labels the scene's color pickers with
  // them, by palette role; a role without one shows its generic name by tone (Dark 1 … Accent 2).
  id = "E1";
  const names = def.colourNames;
  const read = PALETTE_ROLES.filter((k) => new RegExp(`\\bu_${k}\\b`).test(frag));
  if (names !== undefined) {
    if (!names || typeof names !== "object" || Array.isArray(names)) err("colourNames must be an object of palette role -> name, like { ground: \"Background\", orange: \"Embers\" }");
    else {
      const seen = new Map();
      for (const [k, v] of Object.entries(names)) {
        if (!PALETTE_ROLES.includes(k)) { err(`colourNames.${k} is not one of ${PALETTE_ROLES.join(", ")}`); continue; }
        if (typeof v !== "string" || !v.trim()) { err(`colourNames.${k} must be a name`); continue; }
        if (!textFits(v, B.text)) { err(`colourNames.${k} is longer than ${B.text} characters, which the app refuses`); continue; }
        if (v.trim().split(/\s+/).length > 2) err(`colourNames.${k} "${v}" is more than two words`);
        const same = seen.get(v.trim().toLowerCase());
        if (same) err(`colourNames.${k} "${v}" is also ${same}'s name; each color's name is its own`);
        seen.set(v.trim().toLowerCase(), k);
        if (themeable && !read.includes(k)) warn(`colourNames.${k} names a color the shader never reads, so its picker would change nothing`);
      }
      const unnamed = read.filter((k) => !(k in names));
      if (themeable && unnamed.length) warn(`no colourNames for ${unnamed.join(", ")}, which the shader draws with; Settings shows them by generic names (Dark 1 … Accent 2)`);
    }
  } else if (themeable && read.length) warn(`no colourNames: name what each color draws (${read.map((k) => `${k}: "…"`).join(", ")}), or Settings labels its color pickers Dark 1 … Accent 2`);

  // Presets: named sets of the scene's own control values, one click each in Settings above its controls (Weather's
  // Clear, Rain, Thick fog). The app keeps at most 16, and only the controls each names, clamped to their ranges.
  id = "E1";
  if (def.presets !== undefined) {
    if (!Array.isArray(def.presets)) err("presets must be a list of { id, name, params }");
    else {
      if (def.presets.length > B.presets) err(`presets has ${def.presets.length}; Settings shows at most ${B.presets}`);
      const pids = new Set();
      def.presets.forEach((pr, i) => {
        const at = `presets[${i}]${pr?.id ? ` (${pr.id})` : ""}`;
        if (!pr || typeof pr !== "object" || Array.isArray(pr)) { err(`${at}: must be an object`); return; }
        if (typeof pr.id !== "string" || !/^[a-z0-9-]+$/.test(pr.id) || pr.id.length > B.themeName) { err(`${at}: id must be 1 to ${B.themeName} lower-case letters, digits and hyphens`); return; }
        if (pids.has(pr.id)) err(`${at}: duplicate id`);
        pids.add(pr.id);
        if (typeof pr.name !== "string" || !pr.name.trim()) err(`${at}: name is required`);
        else if (!textFits(pr.name, B.themeName)) err(`${at}: name is longer than ${B.themeName} characters, which its button can't show`);
        else if (pr.name.trim().split(/\s+/).length > 3) err(`${at}: name "${pr.name}" is more than three words`);
        if (pr.group !== undefined && (typeof pr.group !== "string" || !pr.group.trim() || pr.group.trim().length > 24)) err(`${at}: group must be a title of 1 to 24 characters, such as "Regions"`);
        const values = pr.params;
        if (!values || typeof values !== "object" || Array.isArray(values) || !Object.keys(values).length) { err(`${at}: params must name at least one of the scene's controls`); return; }
        for (const [k, v] of Object.entries(values)) {
          const q = params.find((x) => x?.key === k);
          if (!q) err(`${at}: params.${k} is not one of the scene's params`);
          else if (typeof v !== "number" || !Number.isFinite(v)) err(`${at}: params.${k} must be a number`);
          else if (Array.isArray(q.options)) {
            const opts = q.options.map((o) => (Array.isArray(o) ? o[1] : NaN));
            if (!opts.includes(v)) err(`${at}: params.${k} ${v} is not one of its menu's values`);
          } else if (!(v >= (q.min ?? 0) && v <= (q.max ?? 1))) err(`${at}: params.${k} ${v} is outside the slider's ${q.min ?? 0} to ${q.max ?? 1}`);
        }
      });
    }
  }
  // presetMenu: the presets as one menu row with this title, reading Custom while none matches.
  if (def.presetMenu !== undefined) {
    if (typeof def.presetMenu !== "string" || !def.presetMenu.trim() || def.presetMenu.trim().length > 24) err("presetMenu must be a title of 1 to 24 characters, such as \"View\"");
    else if (!Array.isArray(def.presets) || !def.presets.length) err("presetMenu needs presets to hold");
  }

  // The host owns finishing: grain, vignette and brightness are the composite's (a theme's look sets them), so the
  // desktop, the saver and the lock screen stay one picture.
  id = "E11";
  for (const p of params) if (/^(grain|vignette|brightness)$/i.test(p?.key ?? "")) err(`params.${p.key}: ${p.key} is the host's (a theme sets it with look); the composite adds it so the desktop, saver and lock screen match`);
  if (/vignette/i.test(frag)) err("the shader draws a vignette; the host's composite adds it (a theme sets it with look)");
  for (const word of ["grain", "brightness", "exposure"]) {
    const m = frag.match(new RegExp(`\\b\\w*${word}\\w*\\b`, "i"));
    if (m) warn(`the shader has "${m[0]}"; film grain and overall brightness are the host's composite (a theme sets them with look), so draw neither`);
  }

  // Capabilities: what it uses must be declared; what it declares should be used.
  id = "E1";
  if (manifest) {
    const used = usedCapabilities(def);
    const declared = new Set(Object.keys(manifest.capabilities ?? {}));
    for (const c of used) if (!declared.has(c)) err(`uses "${c}" but scene.json doesn't declare it (capabilities.${c}: "why"); the app refuses undeclared use`);
    // Outside Music (drawn on every refresh by its type), the app takes full-rate declared exactly when the definition
    // says fullRate: true.
    if (declared.has("full-rate") && !def.fullRate && manifest.type !== "music") err('scene.json declares "full-rate" but scene.js doesn\'t say fullRate: true; the app refuses the scene (set fullRate: true, or drop capabilities["full-rate"])');
    // A declared resource it doesn't use buys nothing (H2 for High performance, where resources are the point).
    for (const c of declared) if (!used.has(c) && c !== "touch" && c !== "location" && !(c === "full-rate" && manifest.type !== "music")) {
      id = manifest.type === "performance" ? "H2" : "E1";
      (manifest.type === "performance" ? err : warn)(`scene.json declares "${c}" but the scene doesn't use it`);
      id = "E1";
    }
    if (declared.has("touch") && !def.agents) err('"touch" reaches a scene only through its brain (agents)');
    id = "A5";
    if (used.has("music") && def.noMusic) err("noMusic contradicts using the music");
    if (manifest.type === "ambient" && def.noMusic) note("noMusic: not needed, the app never moves an Ambient scene with the music");
    id = "M2";
    if (manifest.type === "music" && !def.music) err("a Music scene sets music: true, which marks it ♪ and makes the app draw it on every refresh at 60 fps or more");
    id = "E1";
    for (const [key, feed] of Object.entries(manifest.feeds ?? {})) {
      const p = params.find((q) => q?.key === key);
      if (!p) { err(`feeds.${key}: the scene has no param "${key}" for the feed to drive`); continue; }
      const [lo, hi] = FEEDS[feed]?.range ?? [0, 1];
      if (!p.options && (p.min > lo || p.max < hi)) warn(`feeds.${key}: the param's range ${p.min} to ${p.max} doesn't cover ${feed}'s ${lo} to ${hi}`);
    }
  }

  // Brains.
  if (def.agents) {
    const a = def.agents;
    if (!Number.isInteger(a.slots) || a.slots < 1) err("agents.slots must be a positive whole number");
    else if (a.slots > 256) err(`agents.slots ${a.slots}: the apps take at most 256`);
    // A stateless brain (frame: each frame from its phase alone) or one that steps (init, step, write).
    const stateless = typeof a.frame === "function" || a.frame === FUNCTION_MARK;
    for (const f of stateless ? ["frame"] : ["init", "step", "write"]) if (typeof a[f] !== "function" && a[f] !== FUNCTION_MARK) err(`agents.${f} must be a function`);
  }

  // Themes (Josh 2026-10-17: sieveme first, at least six from color theory; 2026-10-19: defaultTheme picks the one a
  // scene starts in, for impact and variety across the scenes, else sieveme).
  id = "E8";
  const themes = Array.isArray(def.themes) ? def.themes : [];
  const strict = opts.forListing || opts.strict;
  // A Themeable scene offers at least six, sieveme first (Josh 06:01; the theme selector shows sieveme's colors, and
  // Yours, Random and Remix come on top). One without the tag draws in sieveme colors and may offer looks (themes that
  // set params), but a palette in them would do nothing.
  if (def.defaultTheme !== undefined && def.defaultTheme !== null) {
    const known = themes.map((t) => t?.id).filter((t) => typeof t === "string");
    if (typeof def.defaultTheme !== "string" || !known.includes(def.defaultTheme)) err(`defaultTheme ${JSON.stringify(def.defaultTheme)} is not one of the scene's themes${known.length ? ` (${known.join(", ")})` : ""}; the app would start it in sieveme`);
    else if (!themeable) warn(`defaultTheme "${def.defaultTheme}": the scene isn't tagged "themeable", so the app draws it in sieveme colors and its own defaults whatever this says`);
  }
  if (!themes.length) { if (themeable) (strict ? err : warn)("no themes; a Themeable scene offers at least six, sieveme first"); }
  else {
    if (themeable && themes[0]?.id !== "sieveme") err('the first theme must have id "sieveme" (the brand look; defaultTheme picks the one the scene starts in)');
    if (themeable && themes.length < 6) (strict ? err : warn)(`${themes.length} themes; a Themeable scene offers at least six`);
    if (!themeable) themes.forEach((t, i) => { if (t?.palette && Object.keys(t.palette).length) err(`themes[${i}]${t?.id ? ` (${t.id})` : ""}: sets a palette, but the scene isn't tagged "themeable", so the app draws it in sieveme colors and the palette would do nothing`); });
    const ids = new Set();
    themes.forEach((t, i) => {
      const at = `themes[${i}]${t?.id ? ` (${t.id})` : ""}`;
      if (!t || typeof t !== "object" || Array.isArray(t)) { err(`${at}: must be an object`); return; }
      if (typeof t.id !== "string" || !/^[a-z0-9-]+$/.test(t.id) || t.id.length > B.themeName) { err(`${at}: id must be 1 to ${B.themeName} lower-case letters, digits and hyphens`); return; }
      if (ids.has(t.id)) err(`${at}: duplicate id`);
      ids.add(t.id);
      if (typeof t.name !== "string") err(`${at}: name is required`);
      else if (!textFits(t.name, B.themeName)) err(`${at}: name is longer than ${B.themeName} characters, which the theme selector can't show and the app refuses`);
      if (t.harmony !== undefined && t.harmony !== null && !textFits(t.harmony, B.text)) err(`${at}: harmony must be text of at most ${B.text} characters (the app refuses the scene otherwise)`);
      // The app reads palette, params and look as objects (an entry each), or leaves them out.
      const table = (k) => {
        const v = t[k];
        if (v === undefined || v === null) return [];
        if (typeof v !== "object" || Array.isArray(v)) { err(`${at}: ${k} must be an object`); return []; }
        return Object.entries(v);
      };
      for (const [k, v] of table("palette")) {
        if (!PALETTE_ROLES.includes(k)) err(`${at}: palette.${k} is not one of ${PALETTE_ROLES.join(", ")}`);
        else if (typeof v !== "string" || !HEX_RE.test(v)) err(`${at}: palette.${k} must be #rrggbb`);
      }
      for (const [k, v] of table("params")) {
        const p = params.find((q) => q?.key === k);
        if (!p) err(`${at}: params.${k} is not one of the scene's params`);
        else if (typeof v !== "number") err(`${at}: params.${k} must be a number`);
        // The app takes a theme only with each param inside what its control can show: the slider's range, or the
        // menu's lowest to highest option.
        else if (Array.isArray(p.options)) {
          const values = p.options.map((o) => (Array.isArray(o) ? o[1] : NaN)).filter((x) => typeof x === "number");
          if (values.length && (v < Math.min(...values) || v > Math.max(...values))) err(`${at}: params.${k} ${v} is outside its menu's ${Math.min(...values)} to ${Math.max(...values)}; the app refuses the theme`);
        } else if (!(v >= p.min && v <= p.max)) err(`${at}: params.${k} ${v} is outside the slider's ${p.min} to ${p.max}; the app refuses the theme`);
      }
      const [lookLo, lookHi] = B.look;
      for (const [k, v] of table("look")) {
        if (!LOOK_KEYS.includes(k)) err(`${at}: look.${k} is not one of ${LOOK_KEYS.join(", ")}`);
        else if (typeof v !== "number" || !(v >= lookLo && v <= lookHi)) err(`${at}: look.${k} must be a number from ${lookLo} to ${lookHi}; the app refuses the theme otherwise`);
      }
      if (!themeable) return;
      if (i > 0 && !t.harmony) note(`${at} has no harmony line`);
      else if (i > 0 && t.palette && typeof t.palette === "object" && Object.values(t.palette).every((v) => typeof v === "string" && HEX_RE.test(v))) {
        const fit = harmonyFit(t.harmony, { ...BRAND, ...t.palette });
        if (fit && !fit.ok) err(`${at}: its palette strays ${fit.worst}° from the ${fit.harmony.toLowerCase()} harmony its description names (40° at most)`);
      }
    });
    // sieveme is the scene's own look: its params are the param defaults, so its tile, Yours (on sieveme's controls) and
    // a scene without a defaultTheme agree with the controls' defaults.
    const defaults = Object.fromEntries(params.map((p) => [p?.key, p?.default]));
    const off = Object.entries(themes[0]?.params ?? {}).filter(([k, v]) => k in defaults && defaults[k] !== v);
    if (themes[0]?.id === "sieveme" && off.length) err(`the sieveme theme's params differ from the param defaults (${off.map(([k, v]) => `${k} ${v} vs ${defaults[k]}`).join(", ")}); make its look the defaults`);
    // With a style menu, every theme must draw differently, not only recolor (Josh 14:18).
    const style = params.find((p) => p?.options && /style/i.test(`${p.key} ${p.label ?? ""}`));
    if (style) {
      const merged = themes.map((t) => JSON.stringify(params.map((p) => (t?.params ?? {})[p.key] ?? p.default)));
      for (let i = 0; i < themes.length; i++) for (let j = i + 1; j < themes.length; j++)
        if (merged[i] === merged[j]) err(`themes "${themes[i]?.id}" and "${themes[j]?.id}" differ only in color; with a ${style.label ?? style.key} menu each theme draws its own way`);
    }
  }
  return { errors, warnings, info };
}

