// GLSL to Metal for one scene, exactly as tools/scenes-to-metal.mjs does for the built-in scenes (same header, same
// flags, same uniform layout and fragHash), so a package carries the Metal the app would make itself. On a Mac,
// compileMetal then compiles it as the app does. The converters are the SDK's own (lib/metal-tools.mjs: glslang and
// spirv-cross as WebAssembly, pinned to the versions the built-in scenes use), so there's nothing to install;
// MM_SCENE_METAL_TOOLS=path uses the glslangValidator and spirv-cross on the PATH instead.
import { writeFileSync, mkdtempSync, rmSync, readFileSync, mkdirSync, lstatSync, renameSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { tmpdir, userInfo } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { headerFor } from "./scene.mjs";
import { validId } from "./manifest.mjs";
import { runTools, vendoredProblem, vendoredVersions } from "./metal-tools.mjs";

/** The hash the app matches (SceneLibrary.fragHash): SHA-256 of the host header plus frag. */
export const fragHash = (header, frag) => createHash("sha256").update(header + frag, "utf8").digest("hex");

/** MM_SCENE_METAL_TOOLS=path: the PATH's converters instead of the SDK's own. */
const usePath = () => process.env.MM_SCENE_METAL_TOOLS === "path";

/** Why the Metal conversion can't run here, or null when it can. */
export function metalToolsProblem() {
  if (!usePath()) {
    const problem = vendoredProblem();
    return problem && `the SDK's Metal converter (vendor/metal-tools) is missing or damaged: ${problem}. Get the SDK again (git pull in its folder).`;
  }
  const missing = [];
  for (const t of ["glslangValidator", "spirv-cross"]) {
    try { execFileSync(t, ["--help"], { stdio: "ignore" }); } catch (e) { if (e.code === "ENOENT") missing.push(t); }
  }
  return missing.length
    ? `MM_SCENE_METAL_TOOLS=path needs ${missing.join(" and ")} on the PATH (brew install glslang spirv-cross, or apt install glslang-tools spirv-cross), or unset MM_SCENE_METAL_TOOLS`
    : null;
}

/** The converters as they name themselves (tools/scenes-to-metal.mjs records the same in each built-in scene's
 * metal/<id>.json): glslang's version, and spirv-cross's build (it prints no version, only its build's timestamp).
 * The SDK's own are the built-in scenes' (vendor/metal-tools/VERSIONS.json). Another version of either writes
 * different, if equivalent, Metal. */
let installed;
export function metalTools() {
  if (!usePath()) {
    try { return vendoredVersions(); } catch { return { glslang: "unknown", spirvCross: "unknown" }; }
  }
  const first = (cmd, args, re) => {
    const r = spawnSync(cmd, args, { encoding: "utf8" });
    return `${r.stdout ?? ""}${r.stderr ?? ""}`.match(re)?.[1] ?? "unknown";
  };
  installed ??= {
    glslang: first("glslangValidator", ["--version"], /Glslang Version: (?:\d+:)?([\w.\-]+)/),
    spirvCross: first("spirv-cross", ["--revision"], /Git commit:\s*(.*?)\s*$/m),
  };
  return installed;
}

/** The scene's Metal and layout; a coarse-field scene's (built-in scenes: coarse: { every, frag }) with its coarse
 * pass's as `coarse`, and a scene with passes (built-in scenes: passes) with each one's as `passes`, by id, as
 * tools/scenes-to-metal.mjs writes them (<id>.coarse.metal, <id>.<pass>.metal and their .json).
 * @returns {{ metal: string, layout: object, coarse?: { metal: string, layout: object }, passes?: { [id: string]: { metal: string, layout: object } } } | { error: string, unavailable?: true }}
 *   unavailable: the converter can't run here (metalToolsProblem), not a fault in the scene */
export function toMetal(def, host) {
  const problem = metalToolsProblem();
  if (problem) return { error: problem, unavailable: true };
  // The id goes into the Metal's first line and, with the caller, into file names: a plain id only.
  if (!validId(def.id)) return { error: `the id ${JSON.stringify(def.id)} isn't a plain scene id` };
  const coarse = def.coarse && typeof host.coarseEvery === "function";
  // A built-in scene's images (an added scene's header, its scene API's, declares none of their samplers); a scene
  // numbered per pass (web/host.js > numbered) binds each pass's own, as tools/scenes-to-metal.mjs does.
  const bindingsFor = (pass) => (typeof host.samplerBindings === "function" ? host.samplerBindings(def, pass) : null);
  const numbered = typeof host.numbered === "function" && host.numbered(def);
  const mark = (out, bindings) => {
    if ("error" in out || !bindings) return;
    out.layout.images = host.images(def).length;
    if (numbered) {
      out.layout.samplers = { ...bindings };
      out.layout.imageWrap = host.imageEntries(def).map((e) => e.wrap);
      if (typeof host.volumes === "function" && host.volumes(def).length) out.layout.volumes = host.volumes(def);
    }
  };
  const ownBindings = bindingsFor(undefined);
  const own = convert(def, headerFor(host, def), def.frag, ownBindings);
  if ("error" in own) return own;
  mark(own, ownBindings);
  // A scene with passes: each one's shader, taking the same block (as the converter checks).
  const tables = typeof host.passes === "function" ? host.passes(def) : [];
  if (tables.length) {
    own.layout.passes = tables.map((p) => p.id);
    const passes = {};
    for (const p of tables) {
      const b = bindingsFor(p.id);
      const out = convert(def, headerFor(host, def, p.id), p.frag, b);
      if ("error" in out) return { error: `its ${p.id} pass: ${out.error}` };
      mark(out, b);
      out.layout.pass = p.kind === "layer" ? { id: p.id, scale: p.scale, history: p.history, ...(p.maxSize ? { maxSize: p.maxSize } : {}) }
        : { id: p.id, size: p.size, ...(p.once ? { once: true } : { ...(p.when.length ? { when: p.when } : {}), ...(p.every ? { every: p.every } : {}) }) };
      if (JSON.stringify([out.layout.size, out.layout.members]) !== JSON.stringify([own.layout.size, own.layout.members])) {
        return { error: `its ${p.id} pass's uniforms are laid out unlike its own pass's` };
      }
      passes[p.id] = out;
    }
    return { ...own, passes };
  }
  if (!coarse) return own;
  own.layout.coarse = { every: host.coarseEvery(def) };
  const passBindings = bindingsFor("coarse");
  const pass = convert(def, headerFor(host, def, "coarse"), String(def.coarse.frag ?? ""), passBindings);
  mark(pass, passBindings);
  if ("error" in pass) return { error: `its coarse pass: ${pass.error}` };
  pass.layout.coarse = { every: host.coarseEvery(def), pass: true };
  return { ...own, coarse: pass };
}

/** A scene with images: each sampler at the index web/host.js > samplerBindings gives, kept by spirv-cross, exactly as
 * tools/scenes-to-metal.mjs binds them (u_prev and u_coarse 0, u_image<i> 1 + i; the uniform block at buffer 0). */
const withBindings = (glsl, bindings) => !bindings ? glsl
  : glsl.replace(/^uniform (?:highp |mediump |lowp )?sampler(?:2D|3D) (u_\w+);/gm, (m, name) => (name in bindings ? `layout(binding = ${bindings[name]}) ${m}` : m));

function convert(def, header, frag, bindings = null) {
  const glsl = withBindings(`#version 450\nlayout(location = 0) out vec4 outColor;\n${header}${frag}`, bindings);
  const glslang = ["-V", "-R", "--amb", "--aml", ...(bindings ? ["--sdub", "SceneUniforms", "0", "0"] : []), "-S", "frag"];
  const msl = ["--msl", "--msl-version", "20100", ...(bindings ? ["--msl-decoration-binding"] : [])];
  try {
    const out = usePath() ? convertOnPath(glsl, glslang, msl) : convertVendored(glsl, glslang, msl);
    if ("error" in out) return out;
    const reflect = JSON.parse(out.reflect);
    const ubo = reflect.ubos?.[0];
    const block = ubo ? reflect.types[ubo.type] : { members: [] };
    const layout = {
      id: def.id,
      fragHash: fragHash(header, frag),
      bufferIndex: 0,
      feedback: !!def.feedback,
      size: ubo?.block_size ?? 0,
      members: Object.fromEntries(block.members.map((m) => [m.name, { offset: m.offset, type: m.type, count: m.array?.[0] ?? 1, stride: m.array_stride ?? 0 }])),
    };
    return { metal: `// Generated by mm-scene from ${def.id}/scene.js. Do not edit.\n${out.msl}`, layout };
  } catch (e) {
    return { error: firstLines(String((e.stderr?.length ? e.stderr : "") || (e.stdout?.length ? e.stdout : "") || e.message)) };
  }
}

const firstLines = (text) => text.trim().split("\n").slice(0, 8).join("\n  ");

/** The SDK's own converters, in memory (lib/metal-tools.mjs). */
function convertVendored(glsl, glslang, msl) {
  const runs = runTools({ files: { "scene.frag": glsl }, runs: [
    { tool: "glslangValidator", args: [...glslang, "scene.frag", "-o", "scene.spv"] },
    { tool: "spirv-cross", args: ["scene.spv", ...msl] },
    { tool: "spirv-cross", args: ["scene.spv", "--reflect"] },
  ] });
  const failed = runs.find((r) => r.status !== 0);
  if (failed) return { error: firstLines(failed.stderr.replace(/^scene\.frag\n/, "") || failed.stdout || `exit ${failed.status}`) };
  if (runs.length !== 3) return { error: "the Metal converter stopped early" };
  return { msl: runs[1].stdout, reflect: runs[2].stdout };
}

/** MM_SCENE_METAL_TOOLS=path: the PATH's glslangValidator and spirv-cross, through a temp folder. */
function convertOnPath(glsl, glslang, msl) {
  const tmp = mkdtempSync(join(tmpdir(), "mm-scene-msl-"));
  const src = join(tmp, "scene.frag"), spv = join(tmp, "scene.spv");
  writeFileSync(src, glsl);
  try {
    execFileSync("glslangValidator", [...glslang, src, "-o", spv], { stdio: "pipe" });
    return {
      msl: execFileSync("spirv-cross", [spv, ...msl], { encoding: "utf8" }),
      reflect: execFileSync("spirv-cross", [spv, "--reflect"], { encoding: "utf8" }),
    };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

const COMPILER = join(dirname(fileURLToPath(import.meta.url)), "metal-compile.swift");
const COMPILE_TIMEOUT_MS = 60_000;

/**
 * Compiles the Metal as the app does (lib/metal-compile.swift: makeLibrary, then makeFunction("main0")), with the
 * Command Line Tools' swift. That proves it builds on this Mac's macOS; the app also builds a pipeline for it, and an
 * older macOS may still differ. A compile that passed is remembered per user (keyed by the source, the script and the
 * macOS build), so a check run again takes no time; a failure always runs again.
 * @returns {{ ok: true, cached?: true } | { error: string } | { skipped: string }} error: the compiler's message;
 *   skipped: why it couldn't try (not a Mac, no Command Line Tools, MM_SCENE_NO_METAL_COMPILE=1, a timeout, a crash)
 */
export function compileMetal(msl) {
  if (process.env.MM_SCENE_NO_METAL_COMPILE === "1") return { skipped: "MM_SCENE_NO_METAL_COMPILE=1" };
  if (process.platform !== "darwin") return { skipped: "not on a Mac" };
  // xcode-select -p first: without the Command Line Tools, /usr/bin/xcrun opens Apple's install dialog.
  try { execFileSync("xcode-select", ["-p"], { stdio: "ignore", timeout: 10_000 }); } catch { return { skipped: "not on a Mac with the Command Line Tools" }; }
  let build = "";
  try { build = execFileSync("sw_vers", ["-buildVersion"], { encoding: "utf8", timeout: 10_000 }).trim(); } catch {}
  const script = readFileSync(COMPILER);
  const key = createHash("sha256").update(msl, "utf8").update("\0").update(script).update("\0").update(build).digest("hex");
  const cache = metalCache();
  if (cache) { try { if (readFileSync(join(cache, key), "utf8") === "ok") return { ok: true, cached: true }; } catch {} }
  const r = spawnSync("xcrun", ["swift", COMPILER], { input: msl, encoding: "utf8", timeout: COMPILE_TIMEOUT_MS, maxBuffer: 4 << 20 });
  const said = `${r.stdout ?? ""}`.trim();
  if (r.error?.code === "ETIMEDOUT" || r.signal) return { skipped: `the compile took over ${COMPILE_TIMEOUT_MS / 1000} s` };
  if (r.status === 0 && said === "ok") {
    if (cache) {
      const tmp = join(cache, `.${key}.${process.pid}`);
      try { writeFileSync(tmp, "ok", { mode: 0o600, flag: "wx" }); renameSync(tmp, join(cache, key)); } catch { rmSync(tmp, { force: true }); }
    }
    return { ok: true };
  }
  if (r.status === 3) return { error: said.split("\n").slice(0, 8).join("\n  ") };
  if (r.status === 4) return { skipped: said || "no Metal device" };
  return { skipped: `the compile script didn't run (${r.error?.code ?? `exit ${r.status}`}${r.stderr ? `: ${String(r.stderr).trim().split("\n")[0]}` : ""})` };
}

/** The per-user cache folder (0700, this user's own, never a link), or null when it can't be made safely. */
function metalCache() {
  const dir = join(tmpdir(), "mm-scene-metal");
  try {
    mkdirSync(dir, { mode: 0o700 });
  } catch (e) { if (e.code !== "EEXIST") return null; }
  try {
    const st = lstatSync(dir);
    return st.isDirectory() && st.uid === userInfo().uid && (st.mode & 0o077) === 0 ? dir : null;
  } catch { return null; }
}
