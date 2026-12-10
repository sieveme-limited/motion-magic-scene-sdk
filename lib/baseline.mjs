// A submission's full bench: `mm-scene bench --full` writes bench.json (motionmagic.bench/1), `mm-scene pack
// --listing` refuses a submission without a valid one, and the marketplace's intake reproduces it on its own Macs and
// rates the scene's power score from it. The bench runs only in Motion Magic Desktop (the free download works; never
// the App Store edition): the app's own Metal, timed by the GPU, with the reference (an art-free shader measured equal
// to smoke as drawn before 2026-10-19) as the yardstick in the same run. What carries from one Mac to another is each case's ratio, the scene's milliseconds over the yardstick's.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { cpus, totalmem } from "node:os";
import { judge } from "./bench.mjs";

export const BENCH_FORMAT = "motionmagic.bench/1";
export const BENCH_FILE = "bench.json";
/** The power score's three sizes, and 3840x1080, the size the vetting checks (judge) read. */
export const FULL_SIZES = ["1920x1080", "3840x2160", "7680x4320", "3840x1080"];
export const JUDGE_SIZE = "3840x1080";
export const FULL_DETAILS = ["1", "0.5", "0.25"];
export const FULL_LOOKS = ["defaults", "extreme"];
/** Frames timed per case (after the app's own warm-up). */
export const FULL_FRAMES = 240;
/** A bench older than this is refused at pack: the scene, the app or the Mac may have moved on. */
export const MAX_AGE_DAYS = 30;
/** The oldest SDK whose bench.json the intake takes. Raise it when the bench's format or method changes. */
export const MIN_BENCH_SDK = "0.1.0";
/** How far the maker's ratios may stray from our reproduction before a submission is held (Josh, 2026-11-12). */
export const TOLERANCE = { perCase: 0.25, median: 0.15 };
/** Where a maker gets the free Motion Magic Desktop the bench runs in (Josh, 2026-11-12: "they can dev off the free
 *  version"). */
export const DOWNLOAD_URL = "https://motionmagicdesktop.com/download";
/** The bundle files that decide what is drawn: the bench belongs to exactly these. */
const DRAWN = /^(scene\.js|scene\.def\.json|metal\/[a-z0-9-]+\.(metal|json))$/;

const sha = (buf) => createHash("sha256").update(buf).digest("hex");
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const caseKey = (c) => `${c.size} D${c.detail} ${c.look}`;

/** The hash a bench is tied to: the drawn files' sha256s, sorted by path, as "<sha256> <path>\n" lines (the shape of
 *  bundle.mjs's filesSha256, over the drawn files only, so README or listing edits don't need a new bench).
 *  @param {Record<string, Buffer>} files path -> bytes */
export function drawnFilesSha256(files) {
  return sha(Object.keys(files).filter((p) => DRAWN.test(p)).sort().map((p) => `${sha(files[p])} ${p}\n`).join(""));
}

/** Compares dotted versions: <0, 0, >0. */
export function compareVersions(a, b) {
  const pa = String(a).split(".").map(Number), pb = String(b).split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/** This Mac, as a bench names it: nothing that identifies a person (no serial, no host name, no user). */
export function thisMac(run = (cmd, args) => execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim()) {
  const tryRun = (cmd, args) => { try { return run(cmd, args); } catch { return null; } };
  let gpuCores = null;
  const sp = tryRun("/usr/sbin/system_profiler", ["SPDisplaysDataType", "-json"]);
  if (sp) try { gpuCores = Number(JSON.parse(sp).SPDisplaysDataType?.[0]?.sppci_cores) || null; } catch { /* left out */ }
  return {
    model: tryRun("/usr/sbin/sysctl", ["-n", "hw.model"]),
    chip: tryRun("/usr/sbin/sysctl", ["-n", "machdep.cpu.brand_string"]) ?? cpus()[0]?.model ?? null,
    gpu_cores: gpuCores,
    memory_gb: Math.round(totalmem() / 2 ** 30),
    macos: tryRun("/usr/bin/sw_vers", ["-productVersion"]),
  };
}

/**
 * bench.json from the app's results at each size: `runs` maps a size ("3840x2160") to { yardstick, scene }, each a line
 * of `motionMagic --bench` (lib/bench.mjs benchApp). Every case's ratio is over the yardstick's defaults at the same
 * size and Detail, timed in the same run. Throws when a case wasn't timed: a full bench has every case.
 */
export function benchFile({ sdk, app, mac, id, type, filesSha256, date = new Date(), runs, frames = FULL_FRAMES }) {
  const cases = [];
  for (const size of FULL_SIZES) {
    const run = runs[size];
    if (!run?.scene || !run?.yardstick) throw new Error(`${size} wasn't timed`);
    if (run.scene.error) throw new Error(`${size}: ${run.scene.error}`);
    if (run.yardstick.error) throw new Error(`${size}: the yardstick: ${run.yardstick.error}`);
    for (const detail of FULL_DETAILS) for (const look of FULL_LOOKS) {
      const s = run.scene[look]?.[detail], y = run.yardstick.defaults?.[detail];
      if (!(s?.median > 0)) throw new Error(`${size} Detail ${detail} ${look === "extreme" ? "at its most extreme look" : "at the defaults"}: ${s?.error ?? "not timed"}`);
      if (!(y?.median > 0)) throw new Error(`${size} Detail ${detail}: the yardstick: ${y?.error ?? "not timed"}`);
      cases.push({ size, detail, look, frames, median_ms: s.median, p95_ms: s.p95, yardstick_median_ms: y.median, ratio: +(s.median / y.median).toFixed(4) });
    }
  }
  const extremeLook = run0(runs).scene.extremeLook ?? null;
  return { format: BENCH_FORMAT, sdk, engine: "app", app: app ?? null, mac, scene: { id, type, filesSha256 }, extreme_look: extremeLook,
    date: date.toISOString().replace(/\.\d{3}Z$/, "Z"), cases };
}
const run0 = (runs) => runs[JUDGE_SIZE] ?? runs[FULL_SIZES[0]];

/** The bench's 3840x1080 cases as one `motionMagic --bench` line and its yardstick, for judge (lib/bench.mjs). */
export function judgeShape(bench) {
  const at = bench.cases.filter((c) => c.size === JUDGE_SIZE);
  const r = { id: bench.scene?.id, size: [3840, 1080], via: "app", defaults: {}, extreme: {}, extremeLook: bench.extreme_look ?? undefined };
  const smoke = { id: "smoke", defaults: {} };
  for (const c of at) {
    r[c.look][c.detail] = { median: c.median_ms, p95: c.p95_ms };
    if (c.look === "defaults") smoke.defaults[c.detail] = { median: c.yardstick_median_ms };
  }
  return { r, smoke };
}

/**
 * What is wrong with a bench.json for this scene, in the maker's words: [] when pack may take it. `filesSha256`: the
 * drawn files being packed (drawnFilesSha256); `type`: scene.json's type.
 */
export function benchProblems(bench, { filesSha256, id, type, now = new Date(), minSdk = MIN_BENCH_SDK, checkAge = true } = {}) {
  const redo = "run `mm-scene bench --full` again";
  if (!isObj(bench)) return [`${BENCH_FILE} isn't a bench (${redo})`];
  if (bench.format !== BENCH_FORMAT) return [`${BENCH_FILE} is ${JSON.stringify(bench.format)}, not ${BENCH_FORMAT} (${redo})`];
  const out = [];
  if (bench.engine !== "app") out.push(`${BENCH_FILE} was timed in ${bench.engine === "browser" ? "Chromium" : JSON.stringify(bench.engine)}; a submission's bench comes from Motion Magic Desktop (the free download works: ${DOWNLOAD_URL})`);
  if (typeof bench.sdk !== "string" || compareVersions(bench.sdk, minSdk) < 0) out.push(`${BENCH_FILE} is from SDK ${bench.sdk ?? "?"}; the marketplace takes benches from SDK ${minSdk} on (update the SDK, then ${redo})`);
  if (!isObj(bench.scene) || bench.scene.id !== id) out.push(`${BENCH_FILE} is for ${JSON.stringify(bench.scene?.id)}, not ${JSON.stringify(id)} (${redo})`);
  else if (filesSha256 && bench.scene.filesSha256 !== filesSha256) out.push(`${BENCH_FILE} was timed on other files: scene.js changed since the bench (${redo})`);
  const when = Date.parse(bench.date);
  if (!Number.isFinite(when)) out.push(`${BENCH_FILE} has no date (${redo})`);
  else if (!checkAge) { /* the intake reads a bench packed within its 30 days, however long review takes */ }
  else if (now - when > MAX_AGE_DAYS * 864e5) out.push(`${BENCH_FILE} is ${Math.floor((now - when) / 864e5)} days old; a bench counts for ${MAX_AGE_DAYS} days (${redo})`);
  else if (when - now > 864e5) out.push(`${BENCH_FILE} is dated in the future (${redo})`);
  if (!isObj(bench.mac)) out.push(`${BENCH_FILE} doesn't say which Mac it was timed on (${redo})`);
  const cases = Array.isArray(bench.cases) ? bench.cases : [];
  const seen = new Set();
  for (const c of cases) {
    const ok = isObj(c) && FULL_SIZES.includes(c.size) && FULL_DETAILS.includes(c.detail) && FULL_LOOKS.includes(c.look)
      && [c.median_ms, c.p95_ms, c.yardstick_median_ms, c.ratio].every((x) => typeof x === "number" && Number.isFinite(x) && x > 0)
      && Number.isInteger(c.frames) && c.frames >= FULL_FRAMES && Math.abs(c.ratio - c.median_ms / c.yardstick_median_ms) <= 1e-3 * c.ratio + 1e-4;
    if (!ok) { out.push(`${BENCH_FILE} has a case that isn't a full bench's (${redo})`); break; }
    seen.add(caseKey(c));
  }
  const missing = FULL_SIZES.flatMap((size) => FULL_DETAILS.flatMap((detail) => FULL_LOOKS.map((look) => caseKey({ size, detail, look })))).filter((k) => !seen.has(k));
  if (missing.length) out.push(`${BENCH_FILE} is missing ${missing.length === 1 ? "a case" : `${missing.length} cases`} (${missing.slice(0, 3).join(", ")}${missing.length > 3 ? ", …" : ""}); ${redo}`);
  if (out.length) return out;
  // The same limits as the vetting bench, read from its 3840x1080 cases.
  const { r, smoke } = judgeShape(bench);
  const j = judge(r, smoke, type);
  for (const e of j.errors) out.push(`over the ${type} limits: ${e}`);
  return out;
}

/** A held submission's numbers for the maker: each case's ratio, theirs and ours. */
export function heldLines(cmp) {
  return [cmp.words, ...cmp.cases.map((c) => `  ${c.size} Detail ${c.detail} ${c.look}: yours ${c.submitted}× the reference, ours ${c.reproduced ?? "not timed"}${c.reproduced ? `× (${(c.diff * 100).toFixed(0)}% apart)` : ""}`)];
}

/**
 * The maker's bench against our reproduction of it (same cases, our Mac): each case's ratios and how far apart, the
 * median of those, and a verdict. `reproduced` null: not run yet ("pending").
 * @returns {{ verdict: "reproduced" | "held" | "pending", cases: object[], median_diff: number | null, words: string }}
 */
export function compareBench(submitted, reproduced, tol = TOLERANCE) {
  if (!reproduced) return { verdict: "pending", cases: [], median_diff: null, words: "held: baseline pending reproduction" };
  const ours = new Map(reproduced.cases.map((c) => [caseKey(c), c]));
  const cases = submitted.cases.map((c) => {
    const o = ours.get(caseKey(c));
    const diff = o ? Math.abs(c.ratio - o.ratio) / o.ratio : null;
    return { size: c.size, detail: c.detail, look: c.look, submitted: c.ratio, reproduced: o?.ratio ?? null, diff: diff === null ? null : +diff.toFixed(4) };
  });
  const diffs = cases.map((c) => c.diff);
  if (diffs.some((d) => d === null)) return { verdict: "held", cases, median_diff: null, words: "held: baseline didn't reproduce (a case wasn't timed on our side)" };
  const sorted = [...diffs].sort((a, b) => a - b);
  const median = sorted.length % 2 ? sorted[sorted.length >> 1] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
  const off = cases.filter((c) => c.diff > tol.perCase);
  const held = off.length > 0 || median > tol.median;
  return { verdict: held ? "held" : "reproduced", cases, median_diff: +median.toFixed(4),
    words: held ? `held: baseline didn't reproduce (${off.length ? `${off.length} case${off.length === 1 ? "" : "s"} over ±${tol.perCase * 100}%` : ""}${off.length && median > tol.median ? ", " : ""}${median > tol.median ? `the median ${(median * 100).toFixed(0)}% over ±${tol.median * 100}%` : ""})` : "baseline reproduced" };
}
