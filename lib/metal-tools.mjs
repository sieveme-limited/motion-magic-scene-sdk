// The SDK's own Metal converter: glslangValidator and spirv-cross built as WebAssembly (vendor/metal-tools/, made by the
// repo's tools/metal-wasm/build.sh), run by Node. Nothing to install and no admin: every maker converts with the same
// pinned versions the built-in scenes were made with. MM_SCENE_METAL_TOOLS=path uses the glslangValidator and
// spirv-cross on the PATH instead (to try a new converter, or to debug); lib/metal.mjs reads it.
// The tools run in a child Node process (this file, run as a script) so the calls stay synchronous for lib/metal.mjs,
// and Emscripten's exit handling never touches the caller's process. Their files live in its in-memory filesystem only.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const SELF = fileURLToPath(import.meta.url);
export const VENDOR = join(dirname(SELF), "..", "vendor", "metal-tools");
const TOOLS = { glslangValidator: "glslang", "spirv-cross": "spirv-cross" };
const RUN_TIMEOUT_MS = 120_000;

let checked;
/** What's wrong with the vendored build in `dir`: null when every file is there and matches VERSIONS.json, else the
 * reason (a missing or changed file, by name). The SDK's own is checked once per process. */
export function vendoredProblem(dir = VENDOR) {
  if (dir === VENDOR && checked !== undefined) return checked;
  const problem = filesProblem(dir);
  if (dir === VENDOR) checked = problem;
  return problem;
}

function filesProblem(dir) {
  let versions;
  try { versions = JSON.parse(readFileSync(join(dir, "VERSIONS.json"), "utf8")); } catch (e) {
    return e.code === "ENOENT" ? "VERSIONS.json is missing" : "VERSIONS.json can't be read";
  }
  for (const name of Object.values(TOOLS).flatMap((t) => [`${t}.mjs`, `${t}.wasm`])) {
    const want = versions.files?.[name];
    if (!want) return `VERSIONS.json doesn't list ${name}`;
    let bytes;
    try { bytes = readFileSync(join(dir, name)); } catch { return `${name} is missing`; }
    if (createHash("sha256").update(bytes).digest("hex") !== want.sha256) return `${name} isn't the file VERSIONS.json pins (changed or damaged)`;
  }
  return null;
}

/** VERSIONS.json's names for the converters, as each built-in scene's metal/<id>.json records its own. */
export function vendoredVersions() {
  return JSON.parse(readFileSync(join(VENDOR, "VERSIONS.json"), "utf8")).tools;
}

/**
 * Runs the vendored tools one after another in one in-memory filesystem, stopping at the first that fails.
 * @param {{ files: Record<string, string>, runs: { tool: "glslangValidator" | "spirv-cross", args: string[] }[] }} job
 *   files: the inputs, by name; args name files as they are in that filesystem
 * @returns {{ status: number, stdout: string, stderr: string }[]} one per run that ran
 */
export function runTools(job) {
  const problem = vendoredProblem();
  if (problem) throw new Error(problem);
  const r = spawnSync(process.execPath, [SELF], { input: JSON.stringify(job), encoding: "utf8", timeout: RUN_TIMEOUT_MS, maxBuffer: 64 << 20 });
  if (r.error || r.signal) throw new Error(`the Metal converter didn't finish (${r.error?.code ?? r.signal})`);
  try { return JSON.parse(r.stdout); } catch { throw new Error(`the Metal converter crashed: ${String(r.stderr).trim().split("\n").slice(-3).join(" ")}`); }
}

// The child: reads the job on stdin, writes the results as JSON on stdout.
async function child() {
  const job = JSON.parse(readFileSync(0, "utf8"));
  const modules = {};
  const files = new Map(Object.entries(job.files ?? {}).map(([k, v]) => [k, new TextEncoder().encode(v)]));
  const results = [];
  for (const { tool, args } of job.runs) {
    const name = TOOLS[tool];
    if (!name) throw new Error(`no tool ${tool}`);
    modules[name] ??= {
      create: (await import(pathToFileURL(join(VENDOR, `${name}.mjs`)).href)).default,
      wasm: new WebAssembly.Module(readFileSync(join(VENDOR, `${name}.wasm`))),
    };
    const out = [], err = [];
    let status = 0;
    // A fresh instance per run: Emscripten's callMain runs once per instance.
    const mod = await modules[name].create({
      print: (s) => out.push(s), printErr: (s) => err.push(s), onExit: (code) => { status = code; },
      instantiateWasm: (imports, done) => { const i = new WebAssembly.Instance(modules[name].wasm, imports); done(i, modules[name].wasm); return i.exports; },
    });
    for (const [f, bytes] of files) mod.FS.writeFile(`/${f}`, bytes);
    mod.FS.chdir("/");
    try {
      const ret = mod.callMain(args);
      if (typeof ret === "number") status = ret;
    } catch (e) {
      if (typeof e?.status === "number") status = e.status;
      else { status = 1; err.push(String(e?.message ?? e)); }
    }
    for (const f of mod.FS.readdir("/")) {
      const p = `/${f}`;
      if (mod.FS.isFile(mod.FS.stat(p).mode)) files.set(f, mod.FS.readFile(p));
    }
    results.push({ status, stdout: out.join("\n") + (out.length ? "\n" : ""), stderr: err.join("\n") });
    if (status !== 0) break;
  }
  process.stdout.write(JSON.stringify(results));
  process.exitCode = 0;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  child().catch((e) => { process.stderr.write(String(e?.stack ?? e)); process.exitCode = 1; });
}
