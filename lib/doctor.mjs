// mm-scene doctor: what this machine has and lacks for the SDK, one row each. No network call unless --online. Its
// --json goes into bug reports, so every path under the home folder is written as ~ and no dev-key state is read.
import { readFileSync, existsSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { browserInfo, pinned, tilde } from "./browser.mjs";
import { vendoredProblem, vendoredVersions } from "./metal-tools.mjs";
import { findApp } from "./bench.mjs";

const sdkDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const PKG = JSON.parse(readFileSync(join(sdkDir, "package.json"), "utf8"));
export const REGISTRY = "https://registry.npmjs.org/";

/** The row names, in order. */
export const ROWS = ["node", "browser", "metal-converter", "command-line-tools", "app", "macos", "chip", "sdk"];

const run = (cmd, args) => {
  try { return execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 10_000 }).trim() || null; }
  catch { return null; }
};

/** The installed app's version (CFBundleShortVersionString), or null. */
export function appVersion(exe) {
  return run("/usr/bin/defaults", ["read", join(dirname(dirname(resolve(exe))), "Info"), "CFBundleShortVersionString"]);
}

/** Whether version a is newer than b (x.y.z, prerelease tags ignored). */
const newer = (a, b) => {
  const p = (v) => String(v).split("-")[0].split(".").map(Number);
  const [x, y] = [p(a), p(b)];
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
};

/** Whether `have` (a Node version) meets a ">=N" engines range. */
const meets = (have, range) => {
  const m = /^>=\s*(\d+)/.exec(range ?? "");
  return !m || Number(have.split(".")[0]) >= Number(m[1]);
};

/** Where this SDK came from: an export (its EXPORTED_FROM stamp: the commit, and the stamp's date) or the repo. */
function sdkSource() {
  const stamp = join(sdkDir, "EXPORTED_FROM");
  if (existsSync(stamp)) {
    const first = readFileSync(stamp, "utf8").split("\n")[0];
    return { source: "export", from: first, date: statSync(stamp).mtime.toISOString().slice(0, 10) };
  }
  if (existsSync(join(sdkDir, "..", "web", "scenes", "index.js"))) return { source: "repo" };
  return { source: "package" };
}

/** The registry's latest published version, or "not published yet"; never throws. */
async function latest(fetchImpl = fetch) {
  try {
    const r = await fetchImpl(`${REGISTRY}${PKG.name}/latest`, { signal: AbortSignal.timeout(10_000), headers: { "user-agent": "mm-scene-doctor" } });
    if (r.status === 404) return { latest: null, note: "not published yet" };
    if (!r.ok) return { latest: null, note: `the registry answered ${r.status}` };
    return { latest: (await r.json()).version ?? null };
  } catch (e) {
    return { latest: null, note: `the registry couldn't be reached (${e?.name ?? "error"})` };
  }
}

/** Every row: { name, ok, value, fix? }. ok null means "not checked here" (not a failure). */
export async function doctor({ online = false, fetchImpl } = {}) {
  const rows = [];
  const add = (name, ok, value, fix) => rows.push({ name, ok, value: tilde(value), ...(ok === false && fix ? { fix } : {}) });

  const node = process.versions.node;
  add("node", meets(node, PKG.engines?.node), `${node} (needs ${PKG.engines?.node})`, "install Node 22 or 24 (nodejs.org, or nvm install 24)");

  try {
    const b = await browserInfo({ purpose: "judge" });
    add("browser", true, `${b.label} ${b.version}${b.pinned ? ` (playwright-core ${b.pinned.playwright}, pinned build ${b.pinned.cached ? "in the cache" : "not in the cache"})` : ""}`);
  } catch (e) {
    const p = pinned();
    add("browser", false, e?.friendly ? e.message.replace(/^mm-scene: /, "") : String(e?.message ?? e).split("\n")[0],
      p ? "mm-scene browser install" : "npm ci  (in the SDK's folder)");
  }

  const problem = vendoredProblem();
  if (problem) add("metal-converter", false, problem, "reinstall the SDK (its vendor/ folder is damaged)");
  else { const v = vendoredVersions(); add("metal-converter", true, Object.entries(v).map(([k, x]) => `${k} ${typeof x === "string" ? x : x?.version ?? ""}`.trim()).join(", ")); }

  if (process.platform === "darwin") {
    // xcode-select -p only: xcrun without the Command Line Tools opens Apple's install dialog.
    const clt = run("xcode-select", ["-p"]);
    add("command-line-tools", !!clt, clt ?? "not installed", "xcode-select --install  (the Metal compile check needs them)");
    const exe = findApp();
    add("app", !!exe, exe ? `Motion Magic Desktop ${appVersion(exe) ?? "(version unknown)"}` : "not installed",
      "get Motion Magic Desktop from motionmagicdesktop.com (bench and install need it)");
    add("macos", true, run("sw_vers", ["-productVersion"]) ?? "unknown");
    add("chip", true, run("sysctl", ["-n", "machdep.cpu.brand_string"]) ?? "unknown");
  } else {
    for (const name of ["command-line-tools", "app", "macos"]) rows.push({ name, ok: null, value: `not a Mac (${process.platform})` });
    rows.push({ name: "chip", ok: null, value: process.arch });
  }

  const src = sdkSource();
  const sdk = { version: PKG.version, ...src };
  if (online) Object.assign(sdk, await latest(fetchImpl));
  const said = [`${PKG.version}`, src.source === "export" ? `exported ${src.date} from ${src.from}` : `from the ${src.source}`];
  if (online) said.push(sdk.latest ? `latest ${sdk.latest}` : sdk.note);
  const behind = online && sdk.latest && newer(sdk.latest, PKG.version);
  add("sdk", behind ? false : true, said.join(", "), behind ? `npm i ${PKG.name}@${sdk.latest}` : undefined);

  return { sdk: JSON.parse(JSON.stringify(sdk, (k, v) => tilde(v))), rows };
}

/** The text form: one line per row, the fix after a failed one. */
export function formatDoctor({ rows }) {
  const mark = (ok) => (ok === true ? "✓" : ok === false ? "✗" : "·");
  return rows.map((r) => `${mark(r.ok)} ${r.name.padEnd(19)} ${r.value}${r.fix ? `\n    fix: ${r.fix}` : ""}`).join("\n");
}

