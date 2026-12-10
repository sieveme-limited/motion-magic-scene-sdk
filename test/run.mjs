// npm test: the SDK's own checks. SKIP_DRAW=1 skips the ones that need Chromium; MM_SDK_REQUIRE_DRAW=1 (the public
// repo's CI) fails the run unless every one of them ran.
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, existsSync, rmSync, readdirSync, truncateSync, symlinkSync, cpSync, chmodSync, lstatSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir, homedir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execFileSync, spawnSync, spawn } from "node:child_process";
import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";
import { request } from "node:http";
import { createServer } from "node:net";
import { createInterface } from "node:readline";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { checkManifest, brokenString, nesting, MAX_NESTING, readRegular } from "../lib/manifest.mjs";
import { loadHost, loadApiHost, packageHeader, headerFor, apiHostPath, loadSceneFile, checkDefinition, usedCapabilities, brainCheckSeconds, flagErrors, FUNCTION_MARK, provenanceSigns } from "../lib/scene.mjs";
import { ALLOWED_PATH, makeBundle, verifyBundle, newKey, signBundle, signedMessage, unpackBundle, fileBytes, parseBundle, filesSha256, MAX_BYTES } from "../lib/bundle.mjs";
import { freezeScene, canonical, checkFrozen, ENGINE } from "../lib/freeze.mjs";
import { metalToolsProblem, metalTools, toMetal, fragHash, compileMetal } from "../lib/metal.mjs";
import { vendoredProblem, VENDOR } from "../lib/metal-tools.mjs";
import { runCheck, formatReport } from "../lib/check.mjs";
import { packageContract, builtInContract } from "../lib/contract.mjs";
import { DOCS } from "../lib/docs.mjs";
import { servePreview } from "../lib/preview.mjs";
import { STANDARD, LIMITS, idOf, explain, standardTable } from "../lib/standard.mjs";
import { harmonyFit, randomPalettes, remixes, randomPaletteFixture, HARMONIES, RANDOM_RANGES, BRAND } from "../lib/palette.mjs";
import { benchApp, judge, formatBench, fieldSize, extremeLooks, midFadeLooks, matchResults, MAX_LOOKS } from "../lib/bench.mjs";
import { tagsFor, withoutComments, ungrantable, BUILT_IN_IDS, APP_BOUNDS, API_VERSION, CAPABILITIES, FEEDS, PACKAGE_GRANTS, MIN_APP_VERSION,
  ID_RE, KEY_RE, HEX_RE, PALETTE_ROLES, LOOK_KEYS, RESERVED_KEYS, GRID_KEYS, ADAPTIVE_GAP_MS, notYet, notYetMarkdown, notYetLine, DEFINITION_NOT_YET } from "../lib/catalog.mjs";
import { markerBodies, markerSpans, writeBetween, writeContract, sdkPages, NOT_YET_START, NOT_YET_END } from "../lib/docs-gen.mjs";
import { manifestSchema } from "../lib/schemas.mjs";
import { appRefusal, GRANTABLE, MAX_METAL, SCENE_LAYOUT } from "../lib/app.mjs";
import {
  readCert, devKeyStatus, formatDevKeyStatus, devKeyLine, strayKeys, formatText, secondsOf, CUSTODY, CONTRIBUTING, PKCS8_PREFIX,
  privateKeyFromPkcs8, publicRawOf, signBundleV3, verifyV3, checkCA, fingerprint, shortFingerprint, KEY_TEXT, V3_REFUSALS, DEV_CAS,
  SIGNED_PREFIX, LINK_PREFIX, TEXT_PREFIX, FILE_EXTENSION, EPOCH_MS, HEADER_BYTES, SIGNATURE_BYTES, MAX_NAME_BYTES, WINDOW_HOURS,
} from "../lib/devkey.mjs";
import { signRequest, requestCode, requestText, hostOf, checkName, issuerClient } from "../lib/issuer.mjs";
import { memoryStore, macKeychain, promotePending, PENDING_ACCOUNT } from "../lib/keychain.mjs";
import {
  devKeyNew, devKeyWait, devKeyRenew, devKeyRevoke, devKeyStatusCommand, packSigning, sessionPath, findDesktopApps, chooseApp, installScene,
} from "../lib/devkey-commands.mjs";
import { startStandIn, STAND_IN_CA } from "./issuer-stand-in.mjs";
import { BENCH_LOOKS, benchLooksText } from "./bench-looks.mjs";
import { BENCH_FORMAT, FULL_SIZES, FULL_DETAILS, FULL_LOOKS, FULL_FRAMES, MAX_AGE_DAYS, DOWNLOAD_URL, benchFile, benchProblems, compareBench, drawnFilesSha256, judgeShape, compareVersions } from "../lib/baseline.mjs";
import { withHarness, drawChecks, referencePath, RUNS } from "../lib/render.mjs";
import { COMMANDS, parseArgs, helpText, EXIT_USAGE, EXIT_ENV } from "../lib/commands.mjs";
import { ROWS as DOCTOR_ROWS } from "../lib/doctor.mjs";
import { cacheDir } from "../lib/browser.mjs";
import "../lib/audio-sim.js";
import "../lib/flash.js";

const sdk = join(dirname(fileURLToPath(import.meta.url)), "..");
const cli = join(sdk, "bin", "mm-scene.mjs");
const tmp = mkdtempSync(join(tmpdir(), "mm-scene-test-"));
let n = 0, skipped = 0;
/** The drawing block's tally: tests that ran there (passed or failed) and the ones that skipped. */
let inDraw = false, drawRan = 0;
const drawSkipped = [];
const requireDraw = process.env.MM_SDK_REQUIRE_DRAW === "1";
/** Thrown by a test that can't run here (outside the repo, no tools): counted apart from passes, never a failure. */
class Skip extends Error {}
const skip = (why) => { throw new Skip(why); };
const OUTSIDE = "outside the Motion Magic repo";
/** MM_SDK_SHARD=i/n: run only this shard's tests, so CI can run the suite as n processes at once. Every test()
 * call is dealt to one shard: the SLOW ones round-robin first, so no shard gets them all, then the rest in order. Setup
 * between tests runs in every shard. Unset runs every test, as before. MM_SDK_TIMES=1 adds each test's milliseconds. */
const SHARD = (() => {
  const v = process.env.MM_SDK_SHARD;
  if (!v) return null;
  const m = /^(\d+)\/(\d+)$/.exec(v);
  if (!m || +m[1] < 1 || +m[1] > +m[2]) { console.log(`FAIL MM_SDK_SHARD=${v}: want i/n, 1 <= i <= n`); process.exit(1); }
  return { i: +m[1] - 1, n: +m[2] };
})();
/** The slowest tests (ms measured on the host, 2026-12-09), dealt longest first to the least-loaded shard; the rest round-robin. */
const SLOW = [
  ["the app's beats are the same at any frame rate", 15800], ["a scene and its brain can't reach the machine", 10000],
  ["check and pack refuse what the app refuses", 5300], ["the beat twin's grid is the same at any frame rate", 4400],
  ["the MCP server takes its folder from the client's roots", 4000], ["a package's files are read only as files", 3900],
  ["every vetted scene is ported", 2900], ["verify, sign and install refuse", 2700],
  ["on a Mac, the Metal is compiled", 2100], ["check --strict, pack and a bundle's check", 2100],
  ["brains: no clock, deterministic", 2000], ["frozen definitions: the same bytes", 1700],
];
const slowSlot = new Map();
if (SHARD) {
  const load = new Array(SHARD.n).fill(0);
  for (const [s, ms] of SLOW) { const k = load.indexOf(Math.min(...load)); slowSlot.set(s, k); load[k] += ms; }
}
let seen = 0, mine = 0, otherSeen = 0, drawMine = 0;
const inShard = (name) => {
  seen++;
  if (!SHARD) return true;
  const slow = SLOW.find(([s]) => name.startsWith(s));
  return (slow ? slowSlot.get(slow[0]) : otherSeen++ % SHARD.n) === SHARD.i;
};
const times = process.env.MM_SDK_TIMES === "1";
const test = async (name, fn) => {
  if (!inShard(name)) return;
  mine++; if (inDraw) drawMine++;
  const t0 = Date.now(), ms = () => (times ? ` (${Date.now() - t0} ms)` : "");
  try { await fn(); n++; if (inDraw) drawRan++; console.log(`ok   ${name}${ms()}`); } catch (e) {
    if (e instanceof Skip) { skipped++; if (inDraw) drawSkipped.push(name); console.log(`skip ${name} (${e.message})`); return; }
    if (inDraw) drawRan++;
    console.log(`FAIL ${name}\n     ${e.message.split("\n").join("\n     ")}`); process.exitCode = 1;
  }
};
const has = (list, re) => assert.ok(list.some((x) => re.test(x)), `expected ${re} in:\n  ${list.join("\n  ")}`);
const starterManifest = () => JSON.parse(readFileSync(join(sdk, "starter", "scene.json"), "utf8"));
const host = loadHost();

/** A scene file in the temp folder, loaded as the checks load it (with its brain checked as `brain`'s type). */
function scene(name, src, brain, timeoutMs) {
  const f = join(tmp, `${name}.js`);
  writeFileSync(f, src);
  return loadSceneFile(f, { brain, timeoutMs });
}
const base = (extra, frag = "void main() { outColor = vec4(u_ground * (0.5 + 0.5 * sin(6.2831853 * u_phase)), 1.0); }") =>
  `Ambient.registerScene({ id: "test-scene", name: "Test", params: [{ key: "a", label: "A", min: 0, max: 1, default: 0.5 }, { key: "b", label: "B", min: 0, max: 1, default: 0.5 }], ${extra} frag: \`${frag}\` });`;
const manifest = (over = {}) => ({ ...starterManifest(), id: "test-scene", name: "Test", ...over });

/**
 * A bundle's files that pass everything the app checks: scene.js `src` frozen, its manifest with `over`, and a Metal
 * layout of the app's shape (`members` on top of three house uniforms).
 */
function bundleFiles(src = base(""), over = {}, layoutOver = {}) {
  const dir = mkdtempSync(join(tmp, "bundle-"));
  writeFileSync(join(dir, "scene.js"), src);
  const f = freezeScene(join(dir, "scene.js"));
  if (f.error) throw new Error(f.error);
  const layout = { id: "test-scene", fragHash: fragHash(packageHeader(f.json, manifest(over).api) ?? packageHeader(f.json, 1), f.def.frag), bufferIndex: 0, feedback: !!f.def.feedback, size: 32, ...layoutOver,
    members: { u_res: { offset: 0, type: "vec2", count: 1, stride: 0 }, u_phase: { offset: 8, type: "float", count: 1, stride: 0 }, u_ground: { offset: 16, type: "vec3", count: 1, stride: 0 }, ...layoutOver.members } };
  return { "scene.json": Buffer.from(JSON.stringify(manifest(over))), "scene.js": Buffer.from(src), "scene.def.json": Buffer.from(f.json),
    "metal/test-scene.metal": Buffer.from("// the Metal"), "metal/test-scene.json": Buffer.from(JSON.stringify(layout)) };
}

await test("vendored copies match the app", () => {
  const web = join(sdk, "..", "web");
  if (!existsSync(web)) skip(OUTSIDE);
  assert.equal(readFileSync(join(sdk, "vendor", "host.js"), "utf8"), readFileSync(join(web, "host.js"), "utf8"), "run npm run vendor");
  const readme = readFileSync(join(web, "scenes", "README.md"), "utf8");
  assert.equal(readFileSync(join(sdk, "vendor", "scene-contract.md"), "utf8"), packageContract(readme), "run npm run vendor");
  const page = readFileSync(join(sdk, "docs", "built-in-only.md"), "utf8");
  const m = /<!-- contract:built-in:start -->\n([\s\S]*?)<!-- contract:built-in:end -->/.exec(page);
  assert.ok(m, "no contract:built-in:start/end block in docs/built-in-only.md");
  assert.equal(m[1], builtInContract(readme), "docs/built-in-only.md: run npm run vendor");
  for (const f of readdirSync(web).filter((f) => /^scene-api-\d+\.js$/.test(f)))
    assert.equal(readFileSync(join(sdk, "vendor", f), "utf8"), readFileSync(join(web, f), "utf8"), `vendor/${f}: run npm run vendor`);
  // Third-party notices are copies of the app's (docs/legal/licenses/).
  const licenses = join(sdk, "..", "docs", "legal", "licenses");
  for (const f of existsSync(licenses) ? readdirSync(join(sdk, "vendor", "LICENSES")) : [])
    assert.equal(readFileSync(join(sdk, "vendor", "LICENSES", f), "utf8"), readFileSync(join(licenses, f), "utf8"), `vendor/LICENSES/${f}: run npm run vendor`);
});

await test("the package maker's contract leaves the repo's passages out", () => {
  const repo = "Before <!-- repo-only -->`web/x.js`<!-- /repo-only --><!-- sdk: `scene.js` --> after.\n<!-- repo-only -->\nA repo line.\n<!-- /repo-only -->\n<!-- sdk:\nA package line.\n-->\nEnd.\n";
  assert.equal(packageContract(repo), "Before `scene.js` after.\nA package line.\nEnd.\n");
  assert.throws(() => packageContract("a <!-- repo-only --> b"), /never closed/);
  assert.throws(() => packageContract("a <!-- /repo-only --> b"), /without/);
  assert.throws(() => packageContract("<!-- repo-only --> <!-- repo-only --> <!-- /repo-only -->"), /never closed/);
  // The vendor copy is what outside readers get: no file only the repo has (the export refuses the same).
  const vendored = readFileSync(join(sdk, "vendor", "scene-contract.md"), "utf8");
  const leaks = vendored.split("\n").filter((l) => /(?<![\w./-])(?:web|mac|tools|release|docs\/plans|sdk)\//.test(l) || /npx serve web|node web\/check\.mjs/.test(l));
  assert.deepEqual(leaks, []);
  assert.ok(!vendored.includes("repo-only") && !vendored.includes("<!-- sdk:"));
});

await test("the built-in-only fence: out of the package maker's contract, into builtInContract", () => {
  const repo = "A.\n<!-- built-in-only -->\n## Brains\nB <!-- repo-only -->r<!-- /repo-only --><!-- sdk: s -->.\n<!-- /built-in-only -->\nC.\n<!-- built-in-only -->\n## Clock\nD.\n<!-- /built-in-only -->\n";
  assert.equal(packageContract(repo), "A.\nC.\n");
  assert.equal(builtInContract(repo), "## Brains\nB s.\n\n## Clock\nD.\n");
  for (const f of [packageContract, builtInContract]) {
    assert.throws(() => f("a <!-- built-in-only --> b"), /never closed/);
    assert.throws(() => f("a <!-- /built-in-only --> b"), /without/);
    assert.throws(() => f("<!-- built-in-only --> <!-- built-in-only --> <!-- /built-in-only -->"), /never closed/);
    assert.throws(() => f("<!-- built-in-only --> <!-- /built-in-only --> <!-- /built-in-only -->"), /without/);
    assert.throws(() => f("<!-- built-in-only --> <!-- repo-only --> <!-- /built-in-only -->"), /never closed/);
  }
  // The vendor copy keeps the not-yet list (lib/docs-gen.mjs) between its plain markers, once each, and none of the moved sections.
  const vendored = readFileSync(join(sdk, "vendor", "scene-contract.md"), "utf8");
  for (const mark of ["<!-- not-yet:start -->", "<!-- not-yet:end -->"]) assert.equal(vendored.split(mark).length, 2, mark);
  assert.match(vendored, /^## What an added scene can't do yet\n[\s\S]*<!-- not-yet:start -->\n\| What \|/m);
  assert.ok(!vendored.includes("built-in-only -->"));
  for (const h of ["Brains (agents)", "Coarse fields", "Images", "A param's own clock", "Live feeds"]) {
    assert.doesNotMatch(vendored, new RegExp(`^#+ ${h.replace(/[()]/g, "\\$&")}`, "m"), h);
    assert.match(readFileSync(join(sdk, "docs", "built-in-only.md"), "utf8"), new RegExp(`^#+ ${h.replace(/[()]/g, "\\$&")}`, "m"), h);
  }
  assert.match(readFileSync(join(sdk, "docs", "built-in-only.md"), "utf8"), /^# Built-in scenes only, today\n/);
  // A "…, below" that names a section never names one moved to docs/built-in-only.md, and a heading it names is below.
  const name = (h) => h.replace(/ \(.*\)$/, "");
  const heads = [...vendored.matchAll(/^#+ (.*)$/gm)].map((h) => [name(h[1]), h.index]);
  const moved = [...readFileSync(join(sdk, "docs", "built-in-only.md"), "utf8").matchAll(/^#+ (.*)$/gm)].map((h) => name(h[1]));
  for (const b of vendored.matchAll(/(?:\(|: )([A-Z][\w' >-]*?), below\b/g)) {
    const to = b[1].split(" > ")[0];
    if (!moved.includes(to) && !heads.some(([h]) => h === to)) continue; // a bold item, not a section
    assert.ok(heads.some(([h, at]) => h === to && at > b.index), `"${b[0]}" names no heading below it`);
  }
});

/** GitHub's slug for a heading. */
const slug = (h) => h.trim().toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, "").replace(/ /g, "-");

await test("every link to a #fragment in the docs reaches a heading", () => {
  const pages = [...readdirSync(join(sdk, "docs")).filter((f) => f.endsWith(".md")).map((f) => `docs/${f}`), "README.md", "vendor/scene-contract.md"];
  const anchors = (f) => {
    const text = readFileSync(join(sdk, f), "utf8").replace(/^```[\s\S]*?^```/gm, "");
    return new Set([...text.matchAll(/^#+ (.*)$/gm)].map((h) => slug(h[1])));
  };
  const bad = [];
  for (const f of pages) {
    const text = readFileSync(join(sdk, f), "utf8");
    for (const [, target, frag] of text.matchAll(/\]\(([^)#\s]*)#([^)\s]+)\)/g)) {
      if (/^https?:/.test(target)) continue;
      const to = target ? join(dirname(f), target) : f;
      if (!existsSync(join(sdk, to))) continue; // the export's link check covers files
      if (!anchors(to).has(frag)) bad.push(`${f}: ${target}#${frag}`);
    }
  }
  assert.deepEqual(bad, []);
});

// The docs pages the export keeps in the repo (PRIVATE in the repo's export tool); none outside the repo.
const exportTool = join(sdk, "..", "tools", "sdk-export.mjs");
const repoOnlyDocs = existsSync(exportTool)
  ? (await import(pathToFileURL(exportTool).href)).PRIVATE.filter((p) => p.startsWith("docs/") && p.endsWith(".md")).map((p) => p.slice(5))
  : [];

await test("each docs page is short enough to read whole", () => {
  const BUDGET = { "getting-started.md": 18 << 10, "standard.md": 24 << 10, "built-in-only.md": 24 << 10 };
  for (const f of repoOnlyDocs) BUDGET[f] = Infinity;
  for (const f of readdirSync(join(sdk, "docs")).filter((f) => f.endsWith(".md"))) {
    const size = statSync(join(sdk, "docs", f)).size;
    assert.ok(size <= (BUDGET[f] ?? 16 << 10), `docs/${f} is ${size} bytes, over its budget`);
  }
  const contract = statSync(join(sdk, "vendor", "scene-contract.md")).size;
  // 25 KB: the generated not-yet table stands where the short list was.
  assert.ok(contract <= 25 << 10, `vendor/scene-contract.md is ${contract} bytes`);
});

await test("scene_contract outside the repo is under 50,000 characters", async () => {
  const { contractText } = await import("../mcp/tools.mjs");
  const out = contractText({ inRepo: false });
  assert.ok(out.length < 50000, String(out.length));
  assert.ok(out.includes("<!-- not-yet:start -->"));
});

await test("DOCS lists the pages in docs/, and the README's Docs list follows it", () => {
  const files = readdirSync(join(sdk, "docs")).filter((f) => f.endsWith(".md")).map((f) => f.slice(0, -3)).sort();
  const names = DOCS.map((d) => d.name);
  assert.equal(new Set(names).size, names.length);
  assert.deepEqual(files.filter((f) => !repoOnlyDocs.includes(`${f}.md`)), [...names].sort());
  for (const d of DOCS) assert.ok(d.title && d.summary && ["maker", "agent"].includes(d.audience), d.name);
  const readme = readFileSync(join(sdk, "README.md"), "utf8");
  const list = readme.slice(readme.indexOf("\n## Docs\n"), readme.indexOf("\n## ", readme.indexOf("\n## Docs\n") + 5));
  assert.deepEqual([...list.matchAll(/^- \[docs\/([\w-]+)\.md\]/gm)].map((m) => m[1]), names);
  const resources = readme.slice(readme.indexOf("Resources: "), readme.indexOf("mmscene://dev-key/status", readme.indexOf("Resources: ")));
  assert.deepEqual([...resources.matchAll(/`(?:mmscene:\/\/docs\/|…\/)([\w-]+)`/g)].map((m) => m[1]), DOCS.filter((d) => d.resource).map((d) => d.name));
});

/** A copy of the SDK outside the repo, as the public export has it (the README cut aside). */
const outsideCopy = () => {
  const dir = mkdtempSync(join(tmp, "sdk-copy-"));
  for (const f of ["bin", "lib", "mcp", "vendor", "starter", "schema", "package.json"]) cpSync(join(sdk, f), join(dir, f), { recursive: true });
  return dir;
};

/** mm-scene in an outside copy, with no global Playwright to fall back on (an empty npm prefix, no NODE_PATH). */
const runCopy = (copy, args, extra = {}) => {
  const { NODE_PATH, CHROME, MM_SCENE_BROWSER, ...env } = process.env;
  const prefix = mkdtempSync(join(tmp, "empty-prefix-"));
  return spawnSync(process.execPath, [join(copy, "bin", "mm-scene.mjs"), ...args], {
    encoding: "utf8", env: { ...env, npm_config_prefix: prefix, MM_SCENE_NO_METAL_COMPILE: "1", ...extra }, timeout: 120_000,
  });
};

await test("without its dependencies (no npm ci), a check exits 3 saying to run npm ci, with no stack", () => {
  const copy = outsideCopy();
  const scene = join(copy, "my-scene");
  cpSync(join(sdk, "starter"), scene, { recursive: true });
  const r = runCopy(copy, ["check", "--quick", scene]);
  assert.equal(r.status, EXIT_ENV, r.stdout + r.stderr);
  assert.match(r.stderr, /^mm-scene: the SDK's dependencies aren't installed\. Run: npm ci {2}\(in .+\)$/m);
  assert.doesNotMatch(r.stderr, /^\s+at /m, "no stack");
});

await test("with no browser, a check exits 3 with one line naming mm-scene browser install", () => {
  if (!existsSync(join(sdk, "node_modules", "playwright-core"))) skip("npm ci hasn't run in sdk/");
  const copy = outsideCopy();
  symlinkSync(join(sdk, "node_modules"), join(copy, "node_modules"));
  const scene = join(copy, "my-scene");
  cpSync(join(sdk, "starter"), scene, { recursive: true });
  const r = runCopy(copy, ["check", "--quick", scene], { PLAYWRIGHT_BROWSERS_PATH: mkdtempSync(join(tmp, "no-browsers-")), MM_SCENE_BROWSER: "chromium" });
  assert.equal(r.status, EXIT_ENV, r.stdout + r.stderr);
  assert.deepEqual(r.stderr.trim().split("\n"), ["mm-scene: no browser to draw with. Run: mm-scene browser install"]);
});

await test("EXIT_ENV is 3, apart from the usage code", () => {
  assert.equal(EXIT_ENV, 3);
  assert.notEqual(EXIT_ENV, EXIT_USAGE);
});

await test("the SDK finds Playwright only in its own node_modules, never npm root -g", () => {
  for (const f of readdirSync(join(sdk, "lib")).filter((f) => f.endsWith(".mjs"))) {
    const src = readFileSync(join(sdk, "lib", f), "utf8");
    assert.ok(!src.includes("npm root -g") && !/import\(\s*["']playwright["']\s*\)/.test(src), `${f} looks for a global Playwright`);
  }
});

await test("mm-scene doctor --json parses, has every row, and names no path under the home folder", () => {
  const r = spawnSync(process.execPath, [cli, "doctor", "--json"], { encoding: "utf8", timeout: 120_000 });
  assert.ok([0, EXIT_ENV].includes(r.status), r.stdout + r.stderr);
  const d = JSON.parse(r.stdout);
  assert.deepEqual(d.rows.map((x) => x.name), DOCTOR_ROWS);
  assert.equal(d.sdk.version, JSON.parse(readFileSync(join(sdk, "package.json"), "utf8")).version);
  assert.ok(!r.stdout.includes(homedir()), "no home path");
  const text = spawnSync(process.execPath, [cli, "doctor"], { encoding: "utf8", timeout: 120_000 });
  assert.ok(!text.stdout.includes(homedir()), "no home path in the text form");
});

await test("bench --builtin outside the repo says so, not ENOENT", () => {
  const copy = outsideCopy();
  const r = spawnSync(process.execPath, [join(copy, "bin", "mm-scene.mjs"), "bench", "--builtin", "smoke"], { encoding: "utf8", timeout: 60_000 });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /--builtin runs inside the Motion Magic repo/);
  assert.doesNotMatch(r.stderr, /ENOENT/);
});

await test("the starter freezes to the bytes it did on Node 22.23.3 and 24.21.0", () => {
  const f = freezeScene(join(sdk, "starter", "scene.js"));
  assert.equal(f.error, undefined);
  // Re-pin after a deliberate change to starter/scene.js, measured on Node 22 and 24 both; a change without one means
  // this Node freezes scene.js differently, so bundles it packs won't verify under the others.
  assert.equal(createHash("sha256").update(f.json).digest("hex"), "7ed1c82b2c6ac20938ba0f5d5651f7dad3f46bcd7e78e060f87a1989dca15fe8",
    `Node ${process.version} freezes the starter differently (or starter/scene.js changed: re-pin on Node 22 and 24)`);
});

await test("what the SDK prints and publishes is in US spelling", () => {
  const tool = join(sdk, "..", "tools", "loc", "us-spelling.py");
  if (!existsSync(tool)) skip(OUTSIDE);
  if (spawnSync("python3", ["--version"], { stdio: "ignore" }).status !== 0) skip("no python3");
  // The Markdown the public copy holds, the README cut as the export cuts it.
  const readme = readFileSync(join(sdk, "README.md"), "utf8");
  const docs = mkdtempSync(join(tmp, "docs-"));
  writeFileSync(join(docs, "README.md"), readme.slice(0, readme.indexOf("\n## In the Motion Magic repo\n") + 1));
  const md = [join(docs, "README.md"), ...["docs/getting-started.md", "docs/submitting.md", "docs/scene-api.md", "docs/standard.md", "docs/api-2.md", "docs/bundle.md", "docs/built-in-only.md", "docs/platforms.md", "vendor/scene-contract.md", "starter/README.md", "starter/CLAUDE.md"].map((f) => join(sdk, f))];
  for (const args of [["--text", ...md], ["--sdk"]]) {
    const r = spawnSync("python3", [tool, ...args], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stdout + r.stderr);
  }
});

await test("mm-scene's help and the MCP server's instructions name Magic Scene™ only as an adjective", () => {
  // MAGIC SCENE is sieveme's trademark: before SDK, API, format or Certified, never the word for a scene.
  const noun = /\bMagic Scenes\b|\bMagic Scene['’]s\b|(?<!SDK |API )\bMagic Scene\b(?![™®]?\s+(?:SDK|API|format|Certified|review|Store)\b)|\bmagic scenes?\b|®/;
  const help = execFileSync(process.execPath, [join(sdk, "bin", "mm-scene.mjs"), "help"], { encoding: "utf8" });
  const server = readFileSync(join(sdk, "mcp", "tools.mjs"), "utf8");
  const said = server.slice(server.indexOf("function instructions()"), server.indexOf("\n}\n", server.indexOf("function instructions()")));
  for (const [what, text] of [["mm-scene help", help], ["the MCP server's instructions", said]]) {
    assert.ok(text.includes("Magic Scene™"), `${what} names the Magic Scene™ API`);
    assert.doesNotMatch(text, noun, what);
  }
  assert.match(help.split("\n")[0], /Magic Scene™ API/);
});

await test("on a Mac, the Metal is compiled as the app compiles it", () => {
  if (process.platform !== "darwin") skip("not on a Mac");
  if (spawnSync("xcode-select", ["-p"], { stdio: "ignore" }).status !== 0) skip("no Command Line Tools");
  if (metalToolsProblem()) skip(metalToolsProblem());
  const starter = loadSceneFile(join(sdk, "starter", "scene.js")).registered[0];
  const m = toMetal(starter, loadApiHost(1));
  assert.ok(!m.error, m.error);
  // A source of its own, so the cache can't answer the first call.
  const fresh = `${m.metal}\n// ${process.pid} ${Date.now()}\n`;
  assert.deepEqual(compileMetal(fresh), { ok: true });
  assert.deepEqual(compileMetal(fresh), { ok: true, cached: true }, "a second compile of the same source reads the cache");
  const broken = compileMetal(m.metal.replace("fragment main0_out main0", "fragment main0_out main0 @@"));
  assert.ok(broken.error, JSON.stringify(broken));
  // Off, and without the Command Line Tools: info, and xcrun is never run (Apple's install dialog would open).
  const prior = process.env.MM_SCENE_NO_METAL_COMPILE;
  process.env.MM_SCENE_NO_METAL_COMPILE = "1";
  try { assert.deepEqual(compileMetal(m.metal), { skipped: "MM_SCENE_NO_METAL_COMPILE=1" }); } finally {
    if (prior === undefined) delete process.env.MM_SCENE_NO_METAL_COMPILE; else process.env.MM_SCENE_NO_METAL_COMPILE = prior;
  }
  const stubs = mkdtempSync(join(tmp, "stubs-"));
  const calls = join(stubs, "calls");
  writeFileSync(join(stubs, "xcode-select"), "#!/bin/sh\nexit 2\n");
  writeFileSync(join(stubs, "xcrun"), `#!/bin/sh\necho xcrun >> '${calls}'\nexit 1\n`);
  for (const f of ["xcode-select", "xcrun"]) chmodSync(join(stubs, f), 0o755);
  const path = process.env.PATH;
  process.env.PATH = `${stubs}:${path}`;
  try { assert.deepEqual(compileMetal(`${fresh}// again\n`), { skipped: "not on a Mac with the Command Line Tools" }); } finally { process.env.PATH = path; }
  assert.ok(!existsSync(calls), "xcrun was never run");
  // A check reports it as info.
  const dir = mkdtempSync(join(tmp, "nometal-"));
  cpSync(join(sdk, "starter"), dir, { recursive: true });
  const r = spawnSync(process.execPath, [cli, "check", "--quick", "--no-draw", "--verbose", dir], { encoding: "utf8", env: { ...process.env, PATH: `${stubs}:${path}` } });
  assert.match(r.stdout + r.stderr, /E2 metal: Metal not compiled: not on a Mac with the Command Line Tools/);
  assert.ok(!existsSync(calls), "xcrun was never run by the check");
});

await test("scene APIs 1 and 2's headers are fixed, and a package's header is the app's", async () => {
  // An added scene's Metal is made from its API's header, which the app makes again from scene.def.json. Changing
  // scene-api-<n>.js would leave every installed package's Metal not matching: a new header is a new API, in a new file.
  const pinned = { 1: "3603108b8412183d67add3fab1f22a31b9d459cc6772a635b1b645a35c43a93a", 2: "a2dd3f83e20278ecd98f543822f29c7f25279f2ba907365065ad8c1f84416239" };
  for (const [v, sha] of Object.entries(pinned))
    assert.equal(createHash("sha256").update(readFileSync(apiHostPath(v))).digest("hex"), sha, `scene-api-${v}.js changed: never edit it; add web/scene-api-3.js instead`);
  assert.equal(loadApiHost(3), null);
  assert.equal(packageHeader('{"id":"x","frag":"void main() {}"}', 3), null);
  assert.equal(packageHeader("not json", 1), null);
  // API 2 is API 1 with the grid block and its reserved names, nothing else.
  const one = packageHeader('{"id":"x","frag":"void main() {}"}', 1), two = packageHeader('{"id":"x","frag":"void main() {}"}', 2);
  assert.ok(!one.includes("u_grid") && two.includes("uniform vec4 u_grid;") && two.includes("uniform vec4 u_lock;"));
  assert.deepEqual([...loadApiHost(2).RESERVED].filter((k) => !loadApiHost(1).RESERVED.includes(k)), ["grid", "bars", "downbeat", "gridBeat", "stems", "lock"]);
  // The app's way (fresh world, frozen JSON) and the checker's (the live definition) agree for every scene without a
  // brain, the starter, crossfade menus, stereo and feedback included, in each API.
  const web = join(sdk, "..", "web", "scenes");
  const files = existsSync(web) ? readdirSync(web).filter((f) => f.endsWith(".js")).map((f) => join(web, f)) : [];
  let compared = 0;
  for (const v of [1, 2]) {
    const api = loadApiHost(v);
    for (const f of [...files, join(sdk, "starter", "scene.js")]) {
      const def = loadSceneFile(f).registered[0];
      if (!def || def.agents) continue;
      assert.equal(packageHeader(canonical(def), v), headerFor(api, def), `${f}: the API ${v} header from scene.def.json differs`);
      compared++;
    }
  }
  assert.ok(compared >= 2);
  if (!files.length) console.log(`     (the starter only: ${OUTSIDE})`);
});

await test("every vetted scene is ported and passes the static checks", async () => {
  const list = join(sdk, "..", "release", "vetted-scenes.txt");
  if (!existsSync(list)) skip(OUTSIDE);
  for (const slug of readFileSync(list, "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"))) {
    assert.ok(existsSync(join(sdk, "..", "web", "scenes", "manifests", `${slug}.json`)), `${slug} is vetted but has no manifest`);
    const r = await runCheck(join(sdk, "..", "web", "scenes", `${slug}.js`), { builtIn: true, strict: true, draw: false });
    assert.ok(r.ok, `${slug}: ${r.errors.join("; ")}`);
  }
});

await test("the starter's manifest passes, and for a listing once its maker is filled in", () => {
  const s = starterManifest();
  assert.deepEqual(checkManifest(s).errors, []);
  // As made: the starter's "Your name" and "yourhandle" are refused for a listing.
  const placeholders = checkManifest(s, { forListing: true }).errors;
  has(placeholders, /publisher\.name is still the starter's "Your name"/);
  has(placeholders, /publisher\.id is still the starter's "yourhandle"/);
  has(placeholders, /credits\[0\]\.name is still the starter's "Your name"/);
  // A listing needs no email. Sideloading warns that one is public; a listing refuses it.
  const filled = { ...s, publisher: { name: "Ada Example", id: "ada" }, credits: [{ name: "Ada Example", role: "Design and code", contributorId: "ada" }] };
  const listed = checkManifest(filled, { forListing: true });
  assert.deepEqual(listed.errors, []);
  assert.ok(!listed.warnings.some((w) => /email/.test(w)));
  const withEmail = { ...filled, publisher: { ...filled.publisher, email: "a@b.c" } };
  assert.deepEqual(checkManifest(withEmail).errors, []);
  has(checkManifest(withEmail).warnings, /publisher\.email is public: it ships in scene\.json to everyone who adds the scene/);
  has(checkManifest(withEmail, { forPack: true }).warnings, /publisher\.email is public/);
  has(checkManifest(withEmail, { forListing: true }).errors, /publisher\.email isn't allowed in a listed scene/);
  // The app's own scenes keep sieveme's address (they are never a listing submission).
  assert.ok(!checkManifest({ ...withEmail, id: "smoke", builtIn: true }, { builtIn: true, forListing: true }).errors.some((e) => /email/.test(e)));
});

await test("a submission proposes its price, and credits a contributor by handle", () => {
  const filled = { ...starterManifest(), publisher: { name: "Ada Example", id: "ada" }, credits: [{ name: "Ada Example", role: "Design and code", contributorId: "ada" }] };
  for (const listing of [{ price: "free" }, {}]) assert.deepEqual(checkManifest({ ...filled, listing }, { forListing: true }).errors, []);
  // Every published scene is free: "credit" is refused for a listing, and only warned about otherwise.
  const credit = { ...filled, listing: { price: "credit" } };
  has(checkManifest(credit, { forListing: true }).errors, /Paid scenes aren't offered yet: every published scene is free\. Set listing\.price to "free"\./);
  assert.deepEqual(checkManifest(credit).errors, []);
  has(checkManifest(credit).warnings, /Paid scenes aren't offered yet/);
  // "included" (built into the app) is ours to decide at acceptance: fine to sideload, refused for a listing.
  const included = { ...filled, listing: { price: "included" } };
  assert.deepEqual(checkManifest(included).errors, []);
  has(checkManifest(included, { forListing: true }).errors, /listing\.price "included" means built into the app/);
  assert.deepEqual(checkManifest({ ...included, id: "smoke", builtIn: true }, { builtIn: true, forListing: true }).errors.filter((e) => /price/.test(e)), []);
  // A contributorId is the contributor's handle, in every mode.
  for (const bad of ["Ada", "ada example", "-ada", "a--b", "", 7]) {
    has(checkManifest({ ...filled, credits: [{ name: "Ada", contributorId: bad }] }).errors, /credits\[0\]\.contributorId must be a contributor handle/);
  }
  assert.deepEqual(checkManifest({ ...filled, credits: [{ name: "Ada", contributorId: "ada-2" }, { name: "Open source", role: "Noise (MIT)" }] }).errors, []);
});

await test("manifest rules", () => {
  has(checkManifest(manifest({ id: "Bad_Id" })).errors, /id must be/);
  has(checkManifest(manifest({ id: "smoke" })).errors, /built-in scene/);
  has(checkManifest(manifest({ type: "chill" })).errors, /type must be one of/);
  has(checkManifest(manifest({ type: "music" })).errors, /declare capabilities.music/);
  has(checkManifest(manifest({ capabilities: { music: "Moves with the music you play." } })).errors, /only a Music scene/);
  has(checkManifest(manifest({ api: 99 })).errors, /newer than this SDK/);
  has(checkManifest(manifest({ capabilities: { network: "to fetch things" } })).errors, /not one the app grants/);
  has(checkManifest(manifest({ capabilities: { touch: "pokes the fish" } })).errors, /needs "agents"/);
  has(checkManifest(manifest({ type: "music", capabilities: { music: "hm" } })).errors, /say why/);
  has(checkManifest(manifest({ feeds: { a: "weather.rain" } })).errors, /needs the "location" capability/);
  has(checkManifest(manifest({ feeds: { a: "weather.lasers" } })).errors, /not a feed/);
  has(checkManifest(manifest({ license: "MIT" }), { forListing: true }).errors, /a listing must use/);
  has(checkManifest(manifest({ credits: [] })).errors, /credits/);
  has(checkManifest(manifest({ builtIn: true })).errors, /builtIn is for the app's own scenes/);
  has(checkManifest(manifest({ preview: "../../x.png" })).errors, /preview must be "preview.png"/);
  // A brain stays on the author's Mac: fine to check, refused for a package or a listing.
  const brainy = manifest({ type: "performance", capabilities: { agents: "Its fish remember where they swim.", touch: "Feeds the fish where you click." } });
  assert.deepEqual(checkManifest(brainy).errors, []);
  for (const opts of [{ forPack: true }, { forListing: true }]) has(checkManifest(brainy, opts).errors, /capabilities.agents: the app can't run a brain from a package yet/);
  has(checkManifest(brainy, { forPack: true }).errors, /capabilities.touch: the app can't run a brain/);
  // Live data the same way: the app refuses an added scene with feeds or the location right.
  const live = manifest({ capabilities: { location: "Follows the weather where you are." }, feeds: { a: "weather.rain" } });
  assert.deepEqual(checkManifest(live).errors, []);
  for (const opts of [{ forPack: true }, { forListing: true }]) {
    has(checkManifest(live, opts).errors, /capabilities.location: the app can't give an added scene live data yet/);
    has(checkManifest(manifest({ feeds: { a: "clock.day" } }), opts).errors, /feeds: the app can't give an added scene live data yet, and refuses one with feeds \(a\)/);
  }
  // A lone surrogate is written as a \udXXX escape, which the app's JSON reader refuses.
  has(checkManifest(manifest({ summary: "Half an emoji: \ud83c" })).errors, /summary holds a broken character/);
});

await test("what an added scene can't use is marked everywhere, from one packages flag", async () => {
  // GRANTABLE (held to the Swift by the drift test) is the packages: true capabilities.
  assert.deepEqual([...GRANTABLE].sort(), [...PACKAGE_GRANTS].sort());
  assert.deepEqual(Object.keys(CAPABILITIES).filter((c) => CAPABILITIES[c].packages === false).sort(), ["agents", "location", "touch"]);
  assert.ok(Object.values(FEEDS).every((f) => f.packages === false), "no feed reaches an added scene yet");
  // (h) ungrantable: the declared capabilities and feed names the app refuses; safe on fields that aren't objects.
  assert.deepEqual(ungrantable(manifest({ capabilities: { location: "Follows the weather where you are.", feedback: "Trails behind it." }, feeds: { a: "weather.rain", b: "clock.day", c: "weather.rain" } })),
    { capabilities: ["location"], feeds: ["clock.day", "weather.rain"] });
  for (const odd of [null, 3, [], { capabilities: [], feeds: "x" }, { capabilities: null, feeds: [1] }]) assert.deepEqual(ungrantable(odd), { capabilities: [], feeds: [] });
  // A plain check warns; pack (forPack, --strict) and a listing refuse in their own words; a built-in says nothing.
  const brainy = manifest({ type: "performance", capabilities: { agents: "Its fish remember where they swim." } });
  assert.deepEqual(checkManifest(brainy).errors, []);
  has(checkManifest(brainy).warnings, /^E1 scene\.json: capabilities\.agents: built-in scenes only today; the app refuses an added scene that asks for it, and pack and check --strict refuse it$/);
  assert.ok(!checkManifest(brainy, { forPack: true }).warnings.some((w) => /built-in scenes only/.test(w)));
  has(checkManifest(manifest({ feeds: { a: "clock.day" } })).warnings, /^E1 scene\.json: feeds \(clock\.day\): built-in scenes only today/);
  const builtIn = checkManifest({ ...brainy, id: "koi-pond", builtIn: true, feeds: { a: "clock.day" } }, { builtIn: true });
  assert.ok(!builtIn.warnings.some((w) => /built-in scenes only/.test(w)), builtIn.warnings.join("\n"));
  // minAppVersion: an info line saying what it does today.
  assert.deepEqual(checkManifest(manifest({ minAppVersion: "1.0.0" })).info, [`E1 scene.json: minAppVersion: ${MIN_APP_VERSION}`]);
  assert.deepEqual(checkManifest(manifest()).info, []);

  // (c) A starter with capabilities.agents passes a plain check with the warning and fails --strict.
  const dir = join(tmp, "t-agents");
  cpSync(join(sdk, "starter"), dir, { recursive: true });
  const m = JSON.parse(readFileSync(join(dir, "scene.json"), "utf8"));
  m.capabilities = { ...m.capabilities, agents: "Its creatures remember where they are." };
  writeFileSync(join(dir, "scene.json"), JSON.stringify(m, null, 2));
  const plain = await runCheck(dir, { draw: false });
  assert.equal(plain.ok, true, plain.errors.join("\n"));
  has(plain.warnings, /^E1 scene\.json: capabilities\.agents: built-in scenes only/);
  assert.equal((await runCheck(dir, { draw: false, strict: true })).ok, false);

  // (g) The Rights table's Package column follows the flag.
  const doc = readFileSync(join(sdk, "docs", "scene-api.md"), "utf8");
  const rights = doc.slice(doc.indexOf("## Rights (capabilities)"), doc.indexOf("### What an added scene can't do yet"));
  const rows = [...rights.matchAll(/^\| (?:★ )?`([^`]+)` \|.*\| ([^|]+) \|$/gm)].map((r) => [r[1], r[2].trim()]);
  assert.deepEqual(rows.map((r) => r[0]).sort(), Object.keys(CAPABILITIES).sort(), "a row for every capability");
  for (const [c, mark] of rows) assert.equal(mark, CAPABILITIES[c].packages ? "✓" : "built-in only", c);
});

await test("the committed manifest schema is its generator's, and the starter validates against it", () => {
  // (a) Held to lib/schemas.mjs.
  const committed = JSON.parse(readFileSync(join(sdk, "schema", "scene-manifest.schema.json"), "utf8"));
  assert.equal(JSON.stringify(manifestSchema()), JSON.stringify(committed), "regenerate it: node sdk/test/vendor.mjs");
  // (b) A small validator of just the keywords the schema uses; any other keyword is an error here, so a new one is
  // taught to it (and to the MCP server's validator) on purpose.
  const KEYWORDS = new Set(["$schema", "$id", "title", "description", "type", "required", "additionalProperties", "properties", "const",
    "enum", "pattern", "minLength", "maxLength", "minimum", "maximum", "minItems", "items"]);
  const known = (sch, at) => {
    for (const k of Object.keys(sch)) if (!KEYWORDS.has(k)) throw new Error(`${at}: keyword ${k} isn't one the test validator knows`);
    for (const v of Object.values(sch.properties ?? {})) known(v, `${at}.properties`);
    if (sch.items) known(sch.items, `${at}.items`);
    if (sch.additionalProperties && typeof sch.additionalProperties === "object") known(sch.additionalProperties, `${at}.additionalProperties`);
  };
  const kind = (v) => (v === null ? "null" : Array.isArray(v) ? "array" : Number.isInteger(v) ? "integer" : typeof v);
  const validate = (sch, v, at = "$") => {
    const out = [];
    if (sch.type && !(kind(v) === sch.type || (sch.type === "number" && kind(v) === "integer"))) return [`${at}: not ${sch.type}`];
    if ("const" in sch && v !== sch.const) out.push(`${at}: not ${JSON.stringify(sch.const)}`);
    if (sch.enum && !sch.enum.includes(v)) out.push(`${at}: not one of the enum`);
    if (typeof v === "string") {
      if (sch.pattern && !new RegExp(sch.pattern, "u").test(v)) out.push(`${at}: doesn't match ${sch.pattern}`);
      if (sch.minLength !== undefined && [...v].length < sch.minLength) out.push(`${at}: too short`);
      if (sch.maxLength !== undefined && [...v].length > sch.maxLength) out.push(`${at}: too long`);
    }
    if (typeof v === "number") {
      if (sch.minimum !== undefined && v < sch.minimum) out.push(`${at}: below ${sch.minimum}`);
      if (sch.maximum !== undefined && v > sch.maximum) out.push(`${at}: above ${sch.maximum}`);
    }
    if (Array.isArray(v)) {
      if (sch.minItems !== undefined && v.length < sch.minItems) out.push(`${at}: fewer than ${sch.minItems}`);
      if (sch.items) v.forEach((x, i) => out.push(...validate(sch.items, x, `${at}[${i}]`)));
    }
    if (kind(v) === "object") {
      for (const r of sch.required ?? []) if (!(r in v)) out.push(`${at}: ${r} is required`);
      for (const [k, x] of Object.entries(v)) {
        if (sch.properties && Object.hasOwn(sch.properties, k)) out.push(...validate(sch.properties[k], x, `${at}.${k}`));
        else if (sch.additionalProperties === false) out.push(`${at}: ${k} isn't allowed`);
        else if (sch.additionalProperties && typeof sch.additionalProperties === "object") out.push(...validate(sch.additionalProperties, x, `${at}.${k}`));
      }
    }
    return out;
  };
  known(committed, "$");
  assert.throws(() => known({ ...committed, $comment: "x" }, "$"), /keyword \$comment/);
  assert.deepEqual(validate(committed, starterManifest()), []);
  has(validate(committed, { ...starterManifest(), capabilities: { bogus: "A reason long enough." } }), /\$\.capabilities: bogus isn't allowed/);
  // The built-in-only capabilities and feeds say so first, where an editor shows it.
  for (const c of ["agents", "touch", "location"]) assert.match(committed.properties.capabilities.properties[c].description, /^Built-in scenes only today/);
  assert.match(committed.properties.feeds.description, /^Built-in scenes only today/);
  assert.equal(committed.properties.minAppVersion.description, MIN_APP_VERSION);
});

await test("check answers: a non-object scene.json fails E1, --only takes lower case", async () => {
  // (d) scene.json holding [] or 3: ok false, and E1 shows the failure.
  for (const [name, body] of [["arr", "[]"], ["num", "3"], ["nul", "null"]]) {
    const dir = join(tmp, `not-object-${name}`);
    cpSync(join(sdk, "starter"), dir, { recursive: true });
    writeFileSync(join(dir, "scene.json"), body);
    const r = await runCheck(dir, { draw: false });
    assert.equal(r.ok, false, body);
    assert.equal(r.checks.E1, "fail", body);
    if (body !== "null") has(r.errors, /^E1 scene\.json: not a JSON object$/);
  }
  // (e) only: ["e1"] keeps E1, as --only e1 does on the command line.
  const r = await runCheck(join(sdk, "starter"), { draw: false, only: [" e1"] });
  assert.ok("E1" in r.checks, JSON.stringify(r.checks));
});

await test("the MCP server's check tool: quick says the real runs, only takes lower case", async () => {
  // (f) Asked over stdio, as a client asks.
  const mcp = spawn(process.execPath, [join(sdk, "mcp", "server.mjs")], { stdio: ["pipe", "pipe", "ignore"] });
  const answers = new Map();
  createInterface({ input: mcp.stdout }).on("line", (l) => { try { const m = JSON.parse(l); answers.get(m.id)?.(m); } catch {} });
  const call = (id, method, params) => new Promise((ok, no) => {
    const timer = setTimeout(() => no(new Error(`${method}: no answer`)), 20000);
    answers.set(id, (m) => { clearTimeout(timer); ok(m); });
    mcp.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  });
  try {
    await call(1, "initialize", {});
    const tools = (await call(2, "tools/list", {})).result.tools;
    const check = tools.find((t) => t.name === "scene_check");
    assert.ok(check, tools.map((t) => t.name).join(", "));
    assert.equal(check.inputSchema.properties.quick.description,
      `Shorter runs: flashes over ${RUNS.quick.seconds} s at ${RUNS.quick.fps} fps instead of ${RUNS.full.seconds} s at ${RUNS.full.fps} fps`);
    const only = new RegExp(check.inputSchema.properties.only.items.pattern);
    for (const id of ["e7", "E7", "m12", "H1"]) assert.ok(only.test(id), id);
    assert.ok(!only.test("x7"));
    const catalog = JSON.parse((await call(3, "tools/call", { name: "scene_catalog", arguments: {} })).result.content[0].text);
    assert.deepEqual(catalog.packageGrants, PACKAGE_GRANTS);
    assert.equal(catalog.capabilities.agents.packages, false);
  } finally {
    mcp.kill();
  }
});

await test("the app reserves the built-in ids the SDK does", () => {
  const swift = join(sdk, "..", "mac", "Sources", "Shared", "ScenePackages.swift");
  const src = existsSync(swift) ? readFileSync(swift, "utf8") : "";
  const m = src.match(/static let reservedIds: Set<String> = \[([^\]]*)\]/);
  if (!existsSync(swift)) skip(OUTSIDE);
  assert.ok(m, "no reservedIds in mac/Sources/Shared/ScenePackages.swift");
  assert.deepEqual([...m[1].matchAll(/"([^"]*)"/g)].map((x) => x[1]).sort(), [...BUILT_IN_IDS].sort());
});

await test("the starter scene passes the static checks", () => {
  const s = loadSceneFile(join(sdk, "starter", "scene.js"));
  const r = checkDefinition(s.registered[0], starterManifest(), host, { forListing: true });
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.warnings, []);
});

await test("undeclared rights fail, unused ones warn", () => {
  const s = scene("undeclared", base("music: true,", "void main() { outColor = vec4(u_ground * u_bass + u_blue * sin(u_phase * 6.2831853), 1.0); }"));
  has(checkDefinition(s.registered[0], manifest({ type: "music" }), host).errors, /uses "music" but scene.json doesn't declare it/);
  const t = scene("unused", base(""));
  has(checkDefinition(t.registered[0], manifest({ capabilities: { feedback: "Leaves trails behind." } }), host).warnings, /doesn't use it/);
});

await test("GLSL hygiene", () => {
  const errs = (frag, extra = "") => checkDefinition(scene("glsl", base(extra, frag)).registered[0], manifest({ capabilities: extra ? { feedback: "Leaves trails behind." } : {} }), host).errors;
  has(errs("uniform float u_mine; void main() { outColor = vec4(u_ground, 1.0); }"), /declares its own uniforms/);
  has(errs("void main() { float patch = u_phase; outColor = vec4(u_ground * patch, 1.0); }"), /reserved word/);
  has(errs("precision mediump float; void main() { outColor = vec4(u_ground, 1.0); }"), /precision/);
  has(errs("void main() { outColor = vec4(mix(u_ground, prevFrame(gl_FragCoord.xy / u_res), 0.9), 1.0); }", "feedback: true,"), /u_dt/);
  // A word in a comment is not a rule broken.
  assert.deepEqual(errs("// paper texture (screen-fixed) and a uniform look\nvoid main() { outColor = vec4(u_ground * sin(u_phase * 6.2831853), 1.0); }"), []);
});

await test("images: built-in scenes only, their shader may sample them, and their Metal binds each at 1 + i", () => {
  const frag = "void main() { vec2 uv = gl_FragCoord.xy / u_res; outColor = vec4(u_ground * textureLod(u_image1, uv, 0.0).r * sin(u_phase * 6.2831853), 1.0); }";
  const def = scene("images", base('images: ["a.png", "b.png"],', frag)).registered[0];
  // A package: refused (E1), whatever its shader does.
  has(checkDefinition(def, manifest(), host).errors, /images: only the app's own scenes/);
  // A built-in scene: its images are fine, and so is sampling them; a bad list is not.
  const built = manifest({ builtIn: true });
  assert.deepEqual(checkDefinition(def, built, host).errors.filter((e) => /images|texture/.test(e)), []);
  has(checkDefinition({ ...def, images: ["../a.png"] }, built, host).errors, /images: "\.\.\/a\.png"/);
  has(checkDefinition({ ...def, images: Array.from({ length: 17 }, (_, i) => `i${i}.png`) }, built, host).errors, /at most 16/);
  // Without images, sampling a texture of its own is still refused.
  has(checkDefinition({ ...def, images: undefined }, built, host).errors, /samples a texture of its own/);
  // The header declares one sampler per image, and RESERVED keeps params off their names.
  assert.match(host.header(def), /uniform highp sampler2D u_image0;\nuniform highp sampler2D u_image1;/);
  assert.ok(!host.header({ ...def, images: undefined }).includes("u_image"));
  assert.ok(host.RESERVED.includes("image0") && host.RESERVED.includes("image3"));
  // An added scene's header (its scene API's) declares none.
  assert.ok(!packageHeader(JSON.stringify(def), 1).includes("u_image"));
  if (metalToolsProblem()) return console.log(`     (Metal part skipped: ${metalToolsProblem()})`);
  const m = toMetal(def, host);
  assert.ok(!("error" in m), m.error);
  assert.match(m.metal, /u_image1 \[\[texture\(2\)\]\]/);
  assert.match(m.metal, /u_image1Smplr \[\[sampler\(2\)\]\]/);
  assert.match(m.metal, /\[\[buffer\(0\)\]\]/);
  assert.equal(m.layout.images, 2);
  // With the API's header (an added scene), reading one doesn't even compile.
  assert.ok("error" in toMetal(def, loadApiHost(1)));
});

await test("scene.js runs sandboxed like the app", () => {
  for (const bad of ["fetch('https://example.com');", "document.title = 'x';", "setTimeout(() => {}, 1);", "new Function('return 1')();", "require('fs');"]) {
    const s = scene("sandbox", bad + base(""));
    assert.ok(s.error, `${bad} should not run`);
  }
});

await test("brains: no clock, deterministic, time-based", () => {
  const brain = (step, write = "out[0] = st.x;") => base(`agents: { slots: 1, init() { return { x: 0, seed: 1 }; }, step(st, dt) { ${step} }, write(st, out) { ${write} } },`);
  const ok = scene("brain-ok", brain("st.x += dt * 0.1;"), "ambient");
  assert.deepEqual(ok.brain.errors, []);
  assert.equal(ok.registered[0].agents.step, FUNCTION_MARK);
  assert.deepEqual(checkDefinition(ok.registered[0], manifest(), host).errors.filter((e) => /must be a function/.test(e)), []);
  has(scene("brain-date", brain("st.x = Date.now();"), "ambient").brain.errors, /Date is not available/);
  // Runs that differ are an error that names Math.random when it is the cause; a call that never reaches the output
  // only warns.
  const random = scene("brain-random", brain("st.x += Math.random() * dt;"), "ambient").brain;
  has(random.warnings, /Math.random/);
  has(random.errors, /^E1 brain: two runs from init\(\) with the same input differ \(it calls Math\.random \d+ times; seed your own generator\)/);
  const unused = scene("brain-random-unused", brain("st.r = Math.random() * 0; st.x += dt * 0.1;"), "ambient").brain;
  has(unused.warnings, /Math.random/);
  assert.deepEqual(unused.errors, []);
  // E13, motion timing: the hosts step a brain in fixed ticks of a 120th of a second whatever the frame rate, so even one
  // that moves a set amount a step (and eases as it goes) lands in the same place after any frame history; one whose
  // write() counts the frames doesn't.
  for (const body of ["st.x += 0.01;", "st.v = (st.v || 0) + (1 - (st.v || 0)) * 0.05; st.x += st.v * dt;"]) {
    const ticked = scene("brain-ticked", brain(body), "ambient");
    assert.deepEqual(ticked.brain.errors, [], body);
    assert.ok(ticked.brain.timing < 1e-4, `${body}: ${ticked.brain.timing}`);
  }
  has(scene("brain-write-frames", brain("st.x += dt;", "st.f = (st.f || 0) + 1; out[0] = st.x + st.f * 0.01;"), "ambient").brain.errors, /^E13 brain: 10 s at .* away from 120 frames a second \(limit 0\.2%\): what it writes depends on how many frames there were/);
  // A brain over 1 ms a step is a cost to report, not a hang: its 10-minute run is skipped, so it isn't stopped. Its
  // three runs are shortened to fit, never skipped, so a slow brain that leaves NaN or differs run to run still fails.
  // About 1.7 ms a frame on the dev Mac, but some 20 times that in an emulated x86 container under load, so no fixed
  // budget fits every machine: with a budget of B ms, the runs are shortened only past B / 7200 ms a frame (10 s at
  // 1.5 × 480 frames' worth) and can't be checked at all past about B / 240 (the 1 s probe's 60 frames plus a quarter
  // second's 180), a window of 30 times. So this test's own budget (authors always get 40 s) is sized from the same
  // loop timed here first, to sit in the middle of that window: about 5 times from either edge.
  // A frame is two ticks of the step; three frames warm it up, then the middle of five is taken.
  const slowStep = (st, dt) => { for (let i = 0; i < 6e5; i++) st.x = st.x * 0.999999 + dt * 1e-9; };
  const slowLoop = { x: 0 }, frameMs = [];
  for (let k = 0; k < 8; k++) {
    const t0 = process.hrtime.bigint();
    slowStep(slowLoop, 1 / 120); slowStep(slowLoop, 1 / 120);
    if (k >= 3) frameMs.push(Number(process.hrtime.bigint() - t0) / 1e6);
  }
  frameMs.sort((p, q) => p - q);
  const slowMs = Math.max(2000, Math.round(1300 * frameMs[2]));
  const slow = scene("brain-slow", "var calls = 0;\n" + brain("calls++; for (let i = 0; i < 6e5; i++) st.x = st.x * 0.999999 + dt * 1e-9;", "out[0] = st.x + calls * 1e-3; out[1] = NaN;"), "ambient", slowMs);
  assert.equal(slow.error, undefined);
  has(slow.brain.errors, /^E1 brain: write\(\) left NaN or infinite values/);
  has(slow.brain.errors, /^E1 brain: two runs from init\(\) with the same input differ/);
  if (slow.brain.msPerStep > 1) {
    has(slow.brain.warnings, /^A4 brain: .* ms a frame/);
    assert.equal(slow.brain.stateBytes, undefined);
    // Shortened, never skipped.
    const at = `${slow.brain.msPerStep.toFixed(2)} ms a frame (${frameMs[2].toFixed(2)} timed here), ${slow.brain.seconds} s a run in ${slowMs / 1000} s`;
    assert.ok(slow.brain.seconds > 0 && slow.brain.seconds < 10, at);
  }
  // Too slow to be checked at all: the probe's NaN is still said, before the budget error. Its step is 4 times
  // brain-slow's, and its budget is sized from what brain-slow just cost here, so on any machine the probe (60 frames)
  // fits with half the budget to spare while a quarter second of runs (180 frames) needs about twice what is left.
  const slowNanMs = Math.round(120 * 4 * slow.brain.msPerStep);
  const slowNan = scene("brain-slow-nan", brain("for (let i = 0; i < 24e5; i++) st.x = st.x * 0.999999 + dt * 1e-9;", "out[0] = st.x; out[1] = NaN;"), "ambient", slowNanMs);
  assert.equal(slowNan.error, undefined);
  assert.equal(slowNan.brain.errors.length, 2, slowNan.brain.errors.join("\n"));
  assert.match(slowNan.brain.errors[0], /^E1 brain: write\(\) left NaN or infinite values$/);
  assert.match(slowNan.brain.errors[1], /^E1 brain: at .* ms a frame it can't be checked in [\d.]+ s/);
  // A NaN in both runs is said as NaN, not as the runs differing.
  const nan = scene("brain-nan", brain("st.x += dt * 0.1;", "out[0] = st.x; out[1] = NaN;"), "ambient");
  has(nan.brain.errors, /write\(\) left NaN/);
  assert.ok(!nan.brain.errors.some((e) => /differ/.test(e)), nan.brain.errors.join("\n"));
  // 10 s a run with time to spare; as many quarter seconds as fit, with half as much again in hand; none, and so an E1
  // error, when not even a quarter second does.
  assert.equal(brainCheckSeconds(0.01, 39000), 10);
  const fit = brainCheckSeconds(20, 28000);
  assert.ok(fit >= 0.25 && fit < 10 && fit * 4 === Math.floor(fit * 4) && 1.5 * 480 * 20 * fit <= 28000, String(fit));
  assert.equal(brainCheckSeconds(100, 1000), 0);
});

await test("a scene and its brain can't reach the machine checking them", () => {
  const mark = join(tmp, "escaped.txt"), write = `getBuiltinModule("fs").writeFileSync(${JSON.stringify(mark)}, "x")`;
  // Through the host's own functions while loading (the hole the review found), and through what a brain is handed.
  const load = scene("escape-load", `try { Ambient.registerScene.constructor("return process")().${write}; } catch (e) {}\n` + base(""));
  assert.equal(load.error, undefined);
  // Through the world's global: with a host object as the global, this.constructor would be Node's Object. The
  // permission model stops a file write even then, so the probes say whether they reached Node at all.
  for (const via of ["this", "globalThis", "this.__proto__", "this.hasOwnProperty"]) {
    const g = scene(`escape-global-${via.replace(/\W/g, "")}`, `var p; try { p = ${via}.constructor.constructor("return process")(); } catch (e) {}\nif (p) throw new Error("reached the host");\n` + base(""));
    assert.equal(g.error, undefined, `${via}: ${g.error}`);
  }
  const probe = scene("escape-probe", `var t; try { t = this.constructor.constructor("return typeof process")(); } catch (e) { t = "blocked"; }\n` + base("").replace('name: "Test"', "name: t"));
  assert.equal(probe.registered[0]?.name, "blocked");
  // Everything a brain is handed (params, info, info.touches, out) was made in the scene's own world, so its
  // constructors build nothing.
  const reach = (via) => `${via}.constructor.constructor("return process")().${write};`;
  for (const [name, step, put] of [["params", reach("params"), ""], ["info", reach("info"), ""], ["touches", `if (info.touches.length) ${reach("info.touches")}`, ""], ["out", "", reach("out")]]) {
    const s = scene(`escape-${name}`, base(`agents: { slots: 1, init() { return { x: 0 }; }, step(st, dt, params, info) { st.x += dt; ${step} }, write(st, out) { out[0] = st.x; ${put} } },`), "ambient");
    has(s.brain?.errors ?? [s.error], /code generation from strings disallowed/i);
  }
  assert.ok(!existsSync(mark), "a scene wrote a file");
  // Endless work is stopped: while loading, in promises, in a getter read while the definition is read, and in a brain.
  has([scene("forever", "while (true) {}\n" + base("")).error ?? ""], /ran over 2 s and was stopped/);
  has([scene("forever-promise", "(function f() { Promise.resolve().then(f); })();\n" + base("")).error ?? ""], /threw while loading|ran over/);
  has([scene("forever-getter", base("get zz() { for (;;) {} },")).error ?? ""], /definition took over 2 s to read/);
  has([scene("forever-brain", base("agents: { slots: 1, init() { return { x: 0 }; }, step() { for (;;) {} }, write(st, out) {} },"), "ambient", 3000).error ?? ""], /ran over 3 s/);
  // Size: scene.js, its shader and what comes back from the child.
  has([scene("big-source", `// ${"x".repeat(1100 << 10)}\n` + base("")).error ?? ""], /at most 1024 KB/);
  has([scene("big-frag", base("").replace(/frag: `/, 'frag: "// " + "x".repeat(300 << 10) + `\n')).error ?? ""], /shader is .* at most 256 KB/);
  // In UTF-8 bytes, as the app counts: 90,000 arrows are fewer characters than 256 K but 264 KB.
  has([scene("big-frag-utf8", base("").replace(/frag: `/, 'frag: "// " + "→".repeat(90000) + `\n')).error ?? ""], /shader is 26\d KB; at most 256 KB/);
  // A syntax error says what and where, from Node's compiler, before any of the scene runs.
  has([scene("syntax", base("") + "\nvar x = ;\n").error ?? ""], /threw while loading: Unexpected token.* \(line 2\)/);
  has([scene("big-output", base(`blurb: "x".repeat(20 << 20),`)).error ?? ""], /too much output/);
  // What a scene registers is data: keys that mean something to a JavaScript object are dropped.
  const proto = scene("proto", base(`themes: [JSON.parse('{"id":"t","name":"T","__proto__":{"polluted":true},"params":{}}')],`));
  assert.equal(Object.hasOwn(proto.registered[0].themes[0], "__proto__"), false);
  assert.equal(proto.registered[0].themes[0].polluted, undefined);
});

await test("bundles: parseBundle reads as the app does, and filesSha256 survives signing again", () => {
  const b = makeBundle({ "scene.json": Buffer.from("{}"), "scene.js": Buffer.from("x") });
  assert.deepEqual(parseBundle(Buffer.from(JSON.stringify(b))).bundle, b);
  assert.match(parseBundle(Buffer.from("nope")).error, /isn't JSON/);
  assert.match(parseBundle(Buffer.from("[1]")).error, /isn't an object/);
  assert.match(parseBundle(Buffer.alloc(MAX_BYTES + 1, 32)).error, /larger than 8 MB/);
  const one = newKey(), two = newKey();
  const a = signBundle(b, one.privatePem, "k-1"), c = signBundle(b, two.privatePem, "k-2");
  assert.equal(filesSha256(a), filesSha256(c));
  assert.match(filesSha256(a), /^[0-9a-f]{64}$/);
  assert.notEqual(filesSha256(makeBundle({ "scene.json": Buffer.from("{ }"), "scene.js": Buffer.from("x") })), filesSha256(a));
});

await test("bundles: hashes, signatures, tampering", () => {
  const frozen = '{"frag":"void main() {}","id":"test-scene"}';
  const layout = (hash) => Buffer.from(JSON.stringify({ fragHash: hash, bufferIndex: 0, feedback: false, size: 16, members: { u_res: { offset: 0, type: "vec2", count: 1, stride: 0 } } }));
  const files = { "scene.json": Buffer.from(JSON.stringify(manifest())), "scene.js": Buffer.from("x"), "scene.def.json": Buffer.from(frozen),
    "metal/test-scene.metal": Buffer.from("m"), "metal/test-scene.json": layout(fragHash(packageHeader(frozen, 2), "void main() {}")), "review.json": Buffer.from("{}") };
  const b = makeBundle(files);
  assert.deepEqual(verifyBundle(b).errors, []);
  assert.equal(verifyBundle(b).signed, false);
  const k = newKey();
  const signed = signBundle(b, k.privatePem, "test");
  assert.deepEqual(Object.keys(signed.signature), ["v", "keyId", "value"]);
  assert.equal(signed.signature.v, 2);
  assert.ok(signedMessage(signed, "test").startsWith("motionmagic.scene/1\nkey test\n"));
  assert.deepEqual(verifyBundle(signed, { test: k.publicRaw }).errors, []);
  assert.equal(verifyBundle(signed, { test: k.publicRaw }).signed, true);
  has(verifyBundle(signed, {}).errors, /unknown key/);
  // The value as the app reads it (Data(base64Encoded:)): padded base64 with no line breaks, else refused, whichever
  // key it names; and a key id every object answers to names no key.
  const value = signed.signature.value;
  for (const v of [value.replace(/=+$/, ""), `${value.slice(0, 40)}\n${value.slice(40)}`, "ab-_", [value], `${value}AAAA`, 5])
    for (const keys of [{ test: k.publicRaw }, {}])
      has(verifyBundle({ ...signed, signature: { ...signed.signature, value: v } }, keys).errors, /its signature's value isn't padded base64 with no line breaks/);
  has(verifyBundle({ ...signed, signature: { ...signed.signature, keyId: "constructor" } }, { test: k.publicRaw }).errors, /unknown key "constructor"/);
  // The key id is signed: the same signature under another trusted name doesn't verify.
  has(verifyBundle({ ...signed, signature: { ...signed.signature, keyId: "other" } }, { other: k.publicRaw }).errors, /signature doesn't match/);
  // Version 1 (no key line, no v) is refused, and so is any other version; a v3 is a dev key's, read as one.
  for (const v of [undefined, 1, 4]) has(verifyBundle({ ...signed, signature: { ...signed.signature, v } }, { test: k.publicRaw }).errors, /version 2 \(the marketplace's\) or 3 \(a dev key's\) only/);
  has(verifyBundle({ ...signed, signature: { ...signed.signature, v: 3 } }, { test: k.publicRaw }).errors, /its signature is of a kind this app doesn't know/);
  has(verifyBundle({ ...signed, signature: { ...signed.signature, cert: "MMDK1-AQ" } }, { test: k.publicRaw }).errors, /its signature is of a kind this app doesn't know/);
  const tampered = structuredClone(signed);
  tampered.files["scene.js"].utf8 = "evil";
  has(verifyBundle(tampered, { test: k.publicRaw }).errors, /doesn't match its SHA-256/);
  tampered.integrity["scene.js"] = "0".repeat(64);
  has(verifyBundle(tampered, { test: k.publicRaw }).errors, /signature doesn't match|SHA-256/);
  assert.throws(() => makeBundle({ ...files, "../escape.js": Buffer.from("x") }), /can't go in a scene bundle/);
  const { "scene.def.json": _, ...unfrozen } = files;
  has(verifyBundle(makeBundle(unfrozen)).errors, /scene.def.json is missing/);
  has(verifyBundle(makeBundle({ ...files, "scene.def.json": Buffer.from('{"id":"other-scene"}') })).errors, /isn't scene.json's/);
  // The Metal must be made from the header the app makes from scene.def.json: another shader, another API, or a
  // header from today's host.js once it differs, all fail.
  has(verifyBundle(makeBundle({ ...files, "scene.def.json": Buffer.from(frozen.replace("main() {}", "main() { }")) })).errors, /wasn't made from scene.def.json's shader/);
  has(verifyBundle(makeBundle({ ...files, "metal/test-scene.json": layout(fragHash("", "void main() {}")) })).errors, /wasn't made from scene.def.json's shader/);
  has(verifyBundle(makeBundle({ ...files, "scene.json": Buffer.from(JSON.stringify(manifest({ api: 3 }))) })).errors, /scene API 3 isn't one/);
  // The same shader under API 1 has another header, so the Metal made for API 2 doesn't match.
  has(verifyBundle(makeBundle({ ...files, "scene.json": Buffer.from(JSON.stringify(manifest({ api: 1 }))) })).errors, /wasn't made from scene.def.json's shader/);
  // pack carries text as text, so it must be UTF-8: other bytes would change on the way and fail their checksum.
  assert.throws(() => makeBundle({ ...files, "README.md": Buffer.from([0x63, 0x61, 0x66, 0xe9]) }), /README.md isn't UTF-8 text/);
  // Files are read as the app reads them: base64 padded and unbroken, entries of strings only.
  const wrapped = makeBundle({ ...files, "preview.png": Buffer.alloc(120, 7) });
  wrapped.files["preview.png"].base64 = wrapped.files["preview.png"].base64.replace(/(.{76})/, "$1\n");
  has(verifyBundle(wrapped).errors, /preview.png can't be read/);
  const bare = makeBundle({ ...files, "README.md": Buffer.from("hi") });
  bare.files["README.md"] = {};
  has(verifyBundle(bare).errors, /README.md can't be read/);
  bare.files["README.md"] = { utf8: 5 };
  has(verifyBundle(bare).errors, /README.md can't be read/);
});

await test("what an added scene can't do yet: every page holds the catalog's list, and the markers are whole", () => {
  const md = notYetMarkdown().trim();
  const pages = sdkPages(sdk).map((p) => [p, readFileSync(join(sdk, p), "utf8")]);
  const contract = ["vendor/scene-contract.md", readFileSync(join(sdk, "vendor", "scene-contract.md"), "utf8")];
  let docs = 0;
  for (const [page, text] of [...pages, contract]) {
    for (const body of markerBodies(text)) {
      assert.equal(body.trim(), md, `${page}: the not-yet list differs from the catalog's; run npm run docs (npm run vendor in the repo)`);
      if (page !== contract[0]) docs++;
    }
  }
  assert.ok(docs >= 1, "no page under docs/ holds the not-yet list");
  assert.equal(markerBodies(contract[1]).length, 1, "vendor/scene-contract.md holds the not-yet list once");
  // A marker left open, closed twice or nested fails.
  assert.throws(() => markerSpans(`${NOT_YET_START}\nx\n`), /never closed/);
  assert.throws(() => markerSpans(`x\n${NOT_YET_END}\n`), /without/);
  assert.throws(() => markerSpans(`${NOT_YET_START}\n${NOT_YET_START}\n${NOT_YET_END}\n`), /never closed/);
  assert.throws(() => markerSpans(`${NOT_YET_START}\n${NOT_YET_END}\n${NOT_YET_END}\n`), /without/);
  // The writer gives what the reader expects, and the contract's form survives packageContract with plain markers.
  assert.equal(markerBodies(writeBetween(`a\n${NOT_YET_START}\nold\n${NOT_YET_END}\nb\n`, notYetMarkdown()))[0].trim(), md);
  const repo = writeContract(`a\n\n${NOT_YET_START}\n${NOT_YET_END}\n`);
  assert.equal(markerBodies(packageContract(repo))[0].trim(), md);
  if (existsSync(join(sdk, "..", "web", "scenes", "README.md"))) {
    const text = readFileSync(join(sdk, "..", "web", "scenes", "README.md"), "utf8");
    assert.equal(writeContract(text), text, "web/scenes/README.md's not-yet list is stale; run npm run vendor"); // repo-only message
  }
});

await test("what an added scene can't do yet is true: each row is what the app refuses or never loads", () => {
  // Every capability and feed the app won't give an added scene is on the list, and nothing it gives is.
  const rows = notYet();
  const listed = new Set(rows.filter((r) => r.kind !== "definition").flatMap((r) => r.keys));
  for (const [k, c] of Object.entries(CAPABILITIES)) assert.equal(listed.has(k), c.packages === false, `capability ${k}`);
  for (const [k, f] of Object.entries(FEEDS)) assert.equal(listed.has(k), f.packages === false, `feed ${k}`);
  assert.deepEqual(rows.filter((r) => r.kind === "definition").map((r) => r.key), DEFINITION_NOT_YET.map((d) => d.key));
  const plain = { id: "test-scene", name: "Test", params: [], frag: "void main() { outColor = vec4(u_ground, 1.0); }" };
  const refusal = (over, def = plain) => appRefusal({ "scene.json": Buffer.from(JSON.stringify(manifest(over))), "scene.def.json": Buffer.from(canonical(def)) }, { metal: false });
  assert.equal(refusal({}), null, "the plain package is one the app takes");
  for (const r of rows) {
    if (r.kind === "capability") assert.ok(refusal({ capabilities: { [r.key]: "A reason in a short sentence." } }), `${r.key}: the app takes it`);
    else if (r.kind === "feeds") for (const f of r.keys) assert.ok(refusal({ feeds: { a: f } }), `${f}: the app takes it`);
    else if (r.key === "drift") assert.ok(refusal({}, { ...plain, params: [{ key: "a", label: "A", min: 0, max: 1, default: 0.5, drift: [[0, 0], [1, 1]] }] }));
    else if (r.key === "images") {
      // Taken but never loaded: the definition passes, and no image can go in a bundle.
      assert.equal(refusal({}, { ...plain, images: ["palm.png"] }), null);
      assert.ok(!ALLOWED_PATH.test("palm.png") && !ALLOWED_PATH.test("images/test-scene/palm.png"));
    } else if (r.key === "coarse") {
      // Taken but drawn without its coarse pass: no coarse Metal can go in a bundle.
      assert.equal(refusal({}, { ...plain, coarse: { every: 4, frag: "void main() { outColor = vec4(0.0); }" } }), null);
      assert.ok(!ALLOWED_PATH.test("metal/test-scene.coarse.metal") && !ALLOWED_PATH.test("metal/test-scene.coarse.json"));
    } else if (r.key === "passes") {
      // Taken but drawn without its passes (the app reads them for its own scenes only): no pass Metal can go in a bundle.
      assert.equal(refusal({}, { ...plain, passes: [{ id: "tint", size: [1, 1], once: true, frag: "void main() { outColor = vec4(0.0); }" }] }), null);
      assert.ok(!ALLOWED_PATH.test("metal/test-scene.tint.metal") && !ALLOWED_PATH.test("metal/test-scene.tint.json"));
    } else if (r.key === "volumes") {
      // Taken but never loaded: a volume's PNG can't go in a bundle.
      assert.equal(refusal({}, { ...plain, volumes: [{ file: "noise.png", tiles: [2, 2] }] }), null);
      assert.ok(!ALLOWED_PATH.test("noise.png") && !ALLOWED_PATH.test("images/test-scene/noise.png"));
    } else assert.fail(`${r.key}: no proof for this row; add one`);
    assert.equal(r.app, r.kind === "definition" ? DEFINITION_NOT_YET.find((d) => d.key === r.key).app : "refuses");
  }
  // The line an agent always holds names every row.
  for (const r of rows) assert.ok(notYetLine().includes(r.kind === "feeds" ? "live feeds" : r.keys[0]), r.key);
});

await test("verify, sign and install refuse what the app refuses, in its words", () => {
  const ok = bundleFiles();
  assert.equal(appRefusal(ok), null);
  assert.deepEqual(verifyBundle(makeBundle(ok)).errors, []);
  const refused = (files) => verifyBundle(makeBundle(files)).errors;
  const menu = (extra, n = 3) => `params: [{ key: "m", label: "M", default: 0, ${extra} options: Array.from({ length: ${n} }, (_, i) => ["O" + i, i]) }],`;
  // The manifest: live data, rights it can't give, and full-rate both ways.
  has(refused(bundleFiles(base(""), { feeds: { a: "clock.day" } })), /the app would refuse it: it reads live data \(a\), which this version of the app can't give a scene/);
  has(refused(bundleFiles(base(""), { capabilities: { location: "Follows the weather where you are." } })), /it asks for "location", which this version/);
  has(refused(bundleFiles(base(""), { capabilities: { "full-rate": "Fast motion needs every refresh." } })), /it declares full-rate but its definition doesn't say fullRate: true/);
  has(refused(bundleFiles(base("fullRate: true,"))), /it is drawn on every refresh without declaring full-rate|it uses full-rate without declaring it/);
  // The frozen definition's limits.
  has(refused(bundleFiles(base("period: 0.5,"))), /its period isn't a number of seconds/);
  has(refused(bundleFiles(base('period: "1800",'))), /its period isn't a number of seconds/);
  has(refused(bundleFiles(base(menu("", 17)))), /its m menu can.t be read, or has more than 16 options/);
  has(refused(bundleFiles(base('themes: Array.from({ length: 33 }, (_, i) => ({ id: "t" + i, name: "T" })),'))), /it has more than 32 themes/);
  has(refused(bundleFiles(base('params: [{ key: "a", label: "A", min: 0, max: 1, default: 0.5, step: "0.1" }],'))), /its a step isn't a number/);
  has(refused(bundleFiles(base(menu('min: "x",')))), /its m min isn't a number/);
  // Flags the app reads only as true or false; and a crossfade it reads as off, whose Metal asks for u_mMix.
  has(refused(bundleFiles(base(menu('crossfade: "yes",')), {}, { members: { u_m: { offset: 28, type: "float" }, u_mMix: { offset: 32, type: "vec4", count: 2, stride: 16 } }, size: 64 })), /scene.def.json: params\[0\] \(m\): crossfade must be true or false/);
  assert.equal(appRefusal(bundleFiles(base(menu('crossfade: "yes",')), {}, { members: { u_m: { offset: 28, type: "float" }, u_mMix: { offset: 32, type: "vec4", count: 2, stride: 16 } }, size: 64 })),
    "its Metal version is not valid: it asks for u_mMix, which the app doesn't give it");
  assert.equal(appRefusal(bundleFiles(base(menu("crossfade: true,")), {}, { members: { u_m: { offset: 28, type: "float" }, u_mMix: { offset: 32, type: "vec4", count: 2, stride: 16 } }, size: 64 })), null);
  has(refused(bundleFiles(base('stereo: "yes",'))), /scene.def.json: stereo must be true or false/);
  // adaptiveDraw: the app reads a block it can't use as absent and never refuses for it; verify says why.
  assert.equal(appRefusal(bundleFiles(base("adaptiveDraw: { maxGapMs: 100 },"))), null);
  assert.deepEqual(verifyBundle(makeBundle(bundleFiles(base("adaptiveDraw: { maxGapMs: 100 },")))).errors, []);
  assert.equal(appRefusal(bundleFiles(base("adaptiveDraw: { maxGapMs: 5 },"))), null);
  has(refused(bundleFiles(base("adaptiveDraw: { maxGapMs: 5 },"))), /scene.def.json: adaptiveDraw.maxGapMs must be a number of milliseconds from 34 to 1000/);
  const nulled = bundleFiles();
  nulled["scene.def.json"] = Buffer.from(nulled["scene.def.json"].toString().replace('{"frag"', '{"agents":null,"frag"'));
  has(verifyBundle(makeBundle(nulled)).errors, /agents must be a brain/);
  // The Metal and its layout.
  has(refused({ ...ok, "metal/test-scene.metal": Buffer.alloc(513 << 10, 32) }), /its Metal version is larger than 512 KB/);
  for (const [over, why] of [[{ size: 0 }, /its uniform block's size/], [{ bufferIndex: 1 }, /its uniform block's place/], [{ feedback: true }, /it reads its previous frame/],
    [{ members: { u_secret: { offset: 0, type: "float" } } }, /it asks for u_secret/], [{ members: { u_res: { offset: 0, type: "toString" } } }, /not valid: u_res$/],
    [{ members: { u_res: { offset: 28, type: "vec2" } } }, /not valid: u_res$/], [{ members: { u_res: { offset: 0, type: "vec2", count: null } } }, /not valid: u_res$/]])
    has(refused(bundleFiles(base(""), {}, over)), why);
  // Anything holding a lone surrogate: the app's JSON reader refuses the whole bundle.
  has(verifyBundle(makeBundle(ok, { note: "half an emoji: \ud83c" })).errors, /its report.note holds a broken character/);
});

await test("scene API 2: the grid and stems are API 2's, and reading them is hearing the music", () => {
  const music = (api) => manifest({ api, type: "music", capabilities: { music: "Moves with the music you play." } });
  const grid = "void main() { outColor = vec4(u_ground * (0.5 + 0.5 * u_grid.x), 1.0); }";
  const src = base("music: true,", grid), def = scene("grid-read", src).registered[0];
  const u_grid = { u_grid: { offset: 32, type: "vec4" } };
  // An API 1 package may never read them: its header doesn't declare them, and the app gives its Metal none.
  has(checkDefinition(def, music(1), host).errors, /frag reads u_grid, which scene API 1 doesn't have; set "api": 2/);
  assert.equal(appRefusal(bundleFiles(src, music(1), { members: u_grid, size: 48 })), "its Metal version is not valid: it asks for u_grid, which the app doesn't give it");
  // An API 2 one may, and one reading only u_grid is a music scene, which must ask to hear the music.
  assert.deepEqual(checkDefinition(def, music(2), host).errors.filter((e) => /u_grid|music/.test(e)), []);
  assert.equal(appRefusal(bundleFiles(src, music(2), { members: u_grid, size: 48 })), null);
  const plain = { id: "test-scene", name: "Test", params: [], frag: grid };
  assert.ok(usedCapabilities(plain).has("music"));
  has(checkDefinition(plain, manifest({ api: 2 }), host).errors, /uses "music" but scene.json doesn't declare it/);
  assert.equal(appRefusal({ "scene.json": Buffer.from(JSON.stringify(manifest({ api: 2 }))), "scene.def.json": Buffer.from(canonical(plain)) }, { metal: false }), "it uses music without declaring it");
  // Their names are API 2's reserved ones: an API 1 package keeps a param called lock, an API 2 one can't have it.
  const lockParam = base('params: [{ key: "lock", label: "Lock", min: 0, max: 1, default: 0.5 }],');
  const lockDef = scene("lock-param", lockParam).registered[0];
  assert.deepEqual(checkDefinition(lockDef, manifest({ api: 1 }), host).errors.filter((e) => /lock/.test(e)), []);
  has(checkDefinition(lockDef, manifest({ api: 2 }), host).errors, /"lock" is a host uniform name/);
  assert.equal(appRefusal(bundleFiles(lockParam, { api: 1 }, { members: { u_lock: { offset: 28, type: "float" } } })), null);
  assert.equal(appRefusal(bundleFiles(lockParam, { api: 2 })), "a param's name (lock) is not one the app can give a scene");
});

await test("heard beats and the grid's pulses come at most three a second at any tempo", () => {
  // Heard beats: kicks every 0.125 s (a 55 Hz thump over a quiet hum) pushed in 1/120 s chunks.
  const RATE = MMAudio.RATE, per = Math.round(RATE / 120);
  const heard = (every, seconds) => {
    const m = MMAudio.create({ kind: "samples" });
    const times = [];
    let seen = 0, i = 0;
    for (let n = 1; n <= seconds * 120; n++) {
      const chunk = new Float32Array(per);
      for (let j = 0; j < per; j++, i++) {
        const t = i / RATE, since = t - Math.floor(t / every) * every;
        chunk[j] = 0.8 * Math.exp(-since / 0.04) * Math.sin(2 * Math.PI * 55 * since) + 0.01 * Math.sin(2 * Math.PI * 330 * t);
      }
      m.push(chunk, chunk, chunk, 1 / 120);
      const f = m.features(0);
      if (f.beats > seen) { times.push(n / 120); seen = f.beats; }
    }
    return times;
  };
  const gaps = (ts) => ts.slice(1).map((t, i) => t - ts[i]);
  const busy = heard(0.125, 10);
  assert.ok(Math.min(...gaps(busy)) >= 0.329, `least gap ${Math.min(...gaps(busy))}`);
  assert.ok(busy.length / 10 >= 2.5, `${busy.length} beats in 10 s`);
  // The 180 bpm source: a heard beat on every beat.
  const fast = MMAudio.create({ kind: "fast" });
  let before = 0;
  for (let i = 0; i < 2 * 60; i++) before = fast.features(1 / 60).beats;
  let after = before;
  for (let i = 0; i < 10 * 60; i++) after = fast.features(1 / 60).beats;
  assert.ok(after - before >= 29 && after - before <= 31, `${after - before} beats in 10 s at 180 bpm`);
  // The grid at 200, 300 and 400 bpm: rises of each pulse, sampled 2000 times a second, at least 0.3316 s apart.
  for (const bpm of [200, 300, 400]) for (const meter of [2, 3, 4, 5, 7]) {
    const model = MMAudio.gridModel({ period: 60 / bpm, t0: 0.0123, meter });
    for (const key of ["gridBeat", "downbeat"]) {
      const rises = [];
      let last = Infinity;
      for (let i = 0; i < 20 * 2000; i++) {
        const t = i / 2000, x = MMAudio.gridValues(model, t)[key];
        if (x > last) rises.push(t);
        last = x;
      }
      assert.ok(rises.length >= 10 && Math.min(...gaps(rises)) >= 0.3316, `${bpm} bpm in ${meter}, ${key}: ${Math.min(...gaps(rises))}`);
    }
  }
});

await test("the beat twin finds the built-in sources' tempo and bar 1; silence has no grid", () => {
  // AudioAnalyzer's twin, on the sound alone: 118, 120 and 180 bpm, bar 1 on the source's first beat, the
  // lock up by 5 s, and the grid the twin's from what it hears (no stand-in).
  for (const [kind, bpm] of [["demo", 118], ["test", 120], ["fast", 180]]) {
    const m = MMAudio.create({ kind });
    let f, at3 = null;
    for (let i = 1; i <= 12 * 60; i++) {
      f = m.features(1 / 60);
      if (i === 3 * 60) at3 = m.twin().reading;
    }
    assert.ok(at3 && Math.abs(60 / at3.period / bpm - 1) < 0.01, `${kind}: ${at3 && (60 / at3.period).toFixed(2)} bpm at 3 s`);
    const { model, reading } = m.twin();
    const period = model[3], t0 = model[4]; // the clock in force: GridModel.encode()'s order
    assert.ok(Math.abs(60 / period - bpm) < 0.05, `${kind}: ${(60 / period).toFixed(3)} bpm`);
    assert.ok(Math.abs(60 / reading.period - bpm) < 0.05, `${kind}: reading ${(60 / reading.period).toFixed(3)} bpm`);
    // Bar 1 on the first beat: the grid's beat in bar, a little after each of the source's own bar 1s, is 0.
    for (const k of [16, 20, 24]) {
      const v = MMAudio.gridValues(model, k * (60 / bpm) + 0.05);
      assert.equal(v.beatInBar, 0, `${kind}: beat ${k} is beat ${v.beatInBar + 1} of its bar`);
    }
    assert.ok(Math.abs(t0 - Math.round(t0 / period) * period) < 0.03, `${kind}: beats ${(t0 % period) * 1000} ms off the source's`);
    assert.ok(f.lock[0] > 0.99, `${kind}: lock ${f.lock[0]}`);
    assert.equal(f.grid[2], 4);
    assert.deepEqual([f.lock[1], f.lock[2], f.lock[3]], [0, 0, 0], "stems' lock, and u_lock.zw, stay 0");
    assert.deepEqual(f.stems, [0, 0, 0, 0]);
    assert.ok(f.bars >= 2);
  }
  let f;
  const quiet = MMAudio.create({ kind: "silence" });
  for (let i = 0; i < 3 * 60; i++) f = quiet.features(1 / 60);
  assert.deepEqual([...f.grid, f.bars, f.downbeat, f.gridBeat, ...f.stems, ...f.lock], new Array(15).fill(0));
});

await test("the beat twin's grid is the same at any frame rate, never locks on speech-like noise, and starts over after a gap", () => {
  // Grid values read back at fixed moments, whatever the frames were: the twin steps on the sound's hops, never per frame.
  const read = (opts, fps, jitter = 0) => {
    const m = MMAudio.create(opts);
    let t = 0, seed = 11;
    while (t < 12) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const dt = (1 / fps) * (1 + jitter * (((seed >>> 8) / (1 << 24)) * 2 - 1));
      t += dt;
      m.features(dt);
    }
    return m.twin().model;
  };
  for (const kind of ["demo", "fast"]) {
    const ref = read({ kind }, 120);
    for (const [fps, jitter] of [[30, 0], [60, 0], [144, 0], [240, 0], [60, 0.3]]) {
      const got = read({ kind }, fps, jitter);
      for (let t = 4; t < 11.9; t += 0.37) {
        const a = MMAudio.gridValues(ref, t), b = MMAudio.gridValues(got, t);
        assert.ok(Math.abs(a.bpm - b.bpm) < 0.01 && Math.abs(a.phase - b.phase) < 1e-3 && a.beatInBar === b.beatInBar && a.bars === b.bars && Math.abs(a.lock - b.lock) < 1e-4,
          `${kind} at ${fps} fps (jitter ${jitter}), ${t.toFixed(2)} s: ${JSON.stringify(b)} against ${JSON.stringify(a)}`);
      }
    }
  }
  // Speech-like noise: syllables at an uneven 3 to 6 a second, in phrases. The lock never passes 0.3.
  const talk = MMAudio.create({ kind: "speechlike" });
  let most = 0;
  for (let i = 0; i < 40 * 60; i++) most = Math.max(most, talk.features(1 / 60).lock[0]);
  assert.ok(most <= 0.3, `speech-like noise took the lock to ${most}`);
  // Not listening for 2.6 s: the lock falls to 0 during the gap, the bars never go back, and the twin locks again after.
  const gap = MMAudio.create({ kind: "demo", gapAt: 8, gapFor: 2.6 });
  let low = 1, bars = 0, f;
  for (let i = 1; i <= 18 * 60; i++) {
    f = gap.features(1 / 60);
    const t = i / 60;
    assert.ok(f.bars >= bars, `bars went back at ${t.toFixed(2)} s`);
    bars = f.bars;
    if (t > 9.8 && t < 10.6) low = Math.min(low, f.lock[0]);
  }
  assert.ok(low < 0.01, `the lock in the gap: ${low}`);
  assert.ok(f.lock[0] > 0.99 && Math.abs(f.grid[3] - 118) < 1.2, `after the gap: lock ${f.lock[0]}, ${f.grid[3]} bpm`);
});

await test("check and pack refuse what the app refuses, before it goes anywhere", async () => {
  const errs = (extra, m = manifest()) => checkDefinition(scene("app-limits", base(extra)).registered[0], m, host).errors;
  const menu = (extra, n = 3) => `params: [{ key: "m", label: "M", default: 0, ${extra} options: Array.from({ length: ${n} }, (_, i) => ["O" + i, i]) }],`;
  has(errs("period: 0.5,"), /period must be a number of seconds from 1 to 1,000,000/);
  has(errs('period: "1800",'), /period must be a number of seconds from 1 to 1,000,000/);
  // The app's cap (SceneLibrary.maxPeriod): a million seconds, and not a second more.
  has(errs("period: 1000001,"), /period must be a number of seconds from 1 to 1,000,000/);
  assert.deepEqual(errs("period: 1000000,").filter((e) => /period/.test(e)), []);
  has(errs(menu("", 17)), /17 options; the app takes at most 16/);
  has(errs(menu("crossfade: true,", 9)), /a crossfade menu has at most 8 options/);
  assert.deepEqual(errs(menu("crossfade: true,", 8)).filter((e) => /options/.test(e)), []);
  has(errs('params: [{ key: "m", label: "M", default: 0, options: [["Same", 0], ["Same", 1]] }],'), /two options have the same label/);
  has(errs('themes: Array.from({ length: 33 }, (_, i) => ({ id: "t" + i, name: "T" })),'), /33 themes; the app takes at most 32/);
  has(errs('params: [{ key: "a", label: "A", min: 0, max: 1, default: 0.5, step: "0.1" }],'), /step must be a number/);
  has(errs(menu('min: "x",')), /min must be a number/);
  has(errs(menu('crossfade: "yes",')), /crossfade must be true or false/);
  // The scene's own Speed: one at most, a slider, its min above 0.
  const paced = (...ps) => `params: [${ps.map((p, i) => `{ key: "p${i}", label: "P", min: 0.25, max: 2, step: 0.05, default: 0.8, ${p} }`).join(", ")}],`;
  assert.deepEqual(errs(paced("pace: true")).filter((e) => /pace/.test(e)), []);
  has(errs(paced('pace: "yes"')), /\(p0\): pace must be true or false/);
  has(errs(paced("pace: true", "pace: true")), /2 params are marked pace; a scene has one Speed at most/);
  has(errs('params: [{ key: "a", label: "A", min: 0, max: 2, default: 1, pace: true }],'), /\(a\): a pace slider's min must be above 0/);
  has(errs(menu("pace: true,")), /\(m\): pace marks a slider, not a menu/);
  // A param's own clock (drift): the app's own scenes only, with a table the host takes (web/host.js driftProblem).
  const drifted = (table, d = 0.5) => `params: [{ key: "w", label: "W", min: -1, max: 1, default: ${d}, drift: ${table} }],`;
  const builtIn = manifest({ builtIn: true });
  has(errs(drifted("[[0, 0], [1, 2]]")), /drift: scene API 1 has no u_<key>Drift/);
  assert.deepEqual(errs(drifted("[[0, 0], [1, 2]]"), builtIn).filter((e) => /drift/i.test(e)), []);
  has(errs(drifted("[[0, 0], [1, 3]]"), builtIn), /1\.5 turns a loop at its default 0\.5, not a whole number/);
  has(errs(drifted("[[1, 0], [0, 2]]"), builtIn), /the knots' values must ascend/);
  has(errs(drifted("[[0, 1]]"), builtIn), /needs at least 2 knots/);
  has(errs(drifted("[[0, 0], [1, 200]]", 0), builtIn), /turns more than 64 times a loop/);
  has(errs(drifted("[[0, 1], [1, 1]]") .replace("}],", '}, { key: "wDrift", label: "X", min: 0, max: 1, default: 0 }],'), builtIn), /"wDrift" clashes with the host's u_wDrift/);
  for (const k of ["music", "stereo", "feedback", "fullRate", "noMusic"]) has(errs(`${k}: "yes",`), new RegExp(`${k} must be true or false`));
  has(errs("agents: null,"), /agents must be a brain/);
  has(errs('name: "half an emoji \\ud83c",'), /name holds a broken character/);
  const fullRate = manifest({ capabilities: { "full-rate": "Fast motion needs every refresh." } });
  has(errs("", fullRate), /declares "full-rate" but scene.js doesn't say fullRate: true; the app refuses the scene/);
  assert.deepEqual(errs("fullRate: true,", fullRate), []);
  // adaptiveDraw: a gap of 34 to 1000 ms, never on a music or feedback scene; a fullRate or noTemporal one may.
  const adaptive = (e) => e.filter((x) => /adaptiveDraw/.test(x));
  for (const ms of [34, 67, 100, 1000]) assert.deepEqual(adaptive(errs(`adaptiveDraw: { maxGapMs: ${ms} },`)), [], `${ms} ms`);
  for (const v of ["33", "1001", "0", '"100"', "true", "null", "Infinity", "NaN"]) has(errs(`adaptiveDraw: { maxGapMs: ${v} },`), /adaptiveDraw.maxGapMs must be a number of milliseconds from 34 to 1000/);
  has(errs("adaptiveDraw: {},"), /adaptiveDraw.maxGapMs must be a number/);
  for (const v of ["100", '"fast"', "null", "[100]"]) has(errs(`adaptiveDraw: ${v},`), /adaptiveDraw must be \{ maxGapMs: <milliseconds>, fast: \{ <slider>: <line> \} \} or left out/);
  for (const k of ["music", "feedback"]) has(errs(`${k}: true, adaptiveDraw: { maxGapMs: 100 },`, fullRate), new RegExp(`a ${k} scene is drawn every frame, so the app ignores it`));
  assert.deepEqual(adaptive(errs("fullRate: true, adaptiveDraw: { maxGapMs: 34 },", fullRate)), [], "a fullRate scene may: drawn every refresh unless its motion is slow");
  assert.deepEqual(adaptive(errs("noTemporal: true, adaptiveDraw: { maxGapMs: 100 },")), [], "a noTemporal scene may");
  // fast: the scene's own sliders, each to a finite number of 0 or more.
  assert.deepEqual(adaptive(errs("adaptiveDraw: { maxGapMs: 34, fast: { a: 0.01, b: 0 } },")), [], "two sliders' lines");
  assert.deepEqual(adaptive(errs("adaptiveDraw: { maxGapMs: 34, fast: {} },")), [], "an empty fast");
  for (const v of ["null", "[]", '"a"', "1"]) has(errs(`adaptiveDraw: { maxGapMs: 34, fast: ${v} },`), /adaptiveDraw.fast must be an object of the scene's own slider keys/);
  has(errs("adaptiveDraw: { maxGapMs: 34, fast: { c: 0.1 } },"), /adaptiveDraw.fast.c must name one of the scene's own sliders/);
  for (const v of ["-0.1", '"0.1"', "Infinity", "NaN", "null", "true"]) has(errs(`adaptiveDraw: { maxGapMs: 34, fast: { a: ${v} } },`), /adaptiveDraw.fast.a must be a finite number, 0 or more/);
  has(errs(`${menu("")} adaptiveDraw: { maxGapMs: 34, fast: { m: 0.5 } },`), /adaptiveDraw.fast.m must name one of the scene's own sliders/);
  has(errs("agents: { slots: 1, init() {}, step() {}, write() {} }, adaptiveDraw: { maxGapMs: 100 },"), /adaptiveDraw can't go with a brain that steps frame by frame/);
  assert.deepEqual(adaptive(errs("agents: { slots: 1, frame() {} }, adaptiveDraw: { maxGapMs: 100 },")), [], "a frame brain may");
  assert.equal(adaptive(flagErrors({ agents: { slots: 1, init: FUNCTION_MARK, step: FUNCTION_MARK, write: FUNCTION_MARK }, adaptiveDraw: { maxGapMs: 100 } })).length, 1, "a frozen stepping brain");
  // freezeScene refuses a broken string too, so pack does.
  const f = join(tmp, "app-broken.js");
  writeFileSync(f, base('name: "half an emoji \\ud83c",'));
  has([freezeScene(f).error ?? ""], /its definition's name holds a broken character/);
  // check on a package: text that isn't UTF-8, and the bundle pack would make read as the app reads it.
  const dir = join(tmp, "app-check");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "scene.json"), JSON.stringify(manifest()));
  writeFileSync(join(dir, "scene.js"), base(""));
  writeFileSync(join(dir, "README.md"), Buffer.from([0x63, 0x61, 0x66, 0xe9]));
  has((await runCheck(dir, { draw: false })).errors, /^E1 README.md isn't UTF-8 text/);
  rmSync(join(dir, "README.md"));
  assert.deepEqual((await runCheck(dir, { draw: false })).errors, []);
  // The backstop (the bundle pack would make, read as the app reads it) speaks only when the rules above are quiet.
  writeFileSync(join(dir, "scene.js"), base("period: 0.5,"));
  const r = await runCheck(dir, { draw: false });
  has(r.errors, /period must be a number/);
  assert.ok(!r.errors.some((e) => /the app would refuse the bundle/.test(e)), r.errors.join("\n"));
  // The app's 512 KB of Metal: a table of 20,000 numbers is about 120 KB of GLSL and over 512 KB of Metal.
  if (!metalToolsProblem()) {
    const n = 20000, table = Array.from({ length: n }, (_, i) => (((i * 7919) % 1000) / 1000).toFixed(3)).join(",");
    writeFileSync(join(dir, "scene.js"), base("", `const float LUT[${n}] = float[${n}](${table});\nvoid main() { outColor = vec4(u_ground * LUT[int(fract(u_phase) * ${n}.0)], 1.0); }`));
    has((await runCheck(dir, { draw: false })).errors, /^E2 metal: its Metal version is 5\d\d KB, and the app refuses one larger than 512 KB/);
  }
});

await test("check refuses every definition the app refuses (ScenePackages at c8d95fa), and takes what it takes", () => {
  const good = () => ({
    id: "test-scene", name: "Test", tags: ["themeable"], colourNames: { ground: "Background", raised: "Glow" },
    frag: "void main() { outColor = vec4(u_ground * (0.5 + 0.5 * sin(6.2831853 * u_phase)) * u_a + u_raised * u_m, 1.0); }",
    params: [{ key: "a", label: "A", min: 0, max: 1, default: 0.5 }, { key: "m", label: "M", default: 2, options: [["Low", 0], ["High", 2]] }],
    themes: [{ id: "sieveme", name: "sieveme", params: { a: 0.5 } }, { id: "dusk", name: "Dusk", params: { a: 1 }, look: { speed: 4, grain: 0 } }],
  });
  const app = (d, m = manifest()) => appRefusal({ "scene.json": Buffer.from(JSON.stringify(m)), "scene.def.json": Buffer.from(canonical(d)) }, { metal: false });
  const errs = (d) => checkDefinition(d, manifest(), host).errors;
  assert.equal(app(good()), null);
  assert.deepEqual(errs(good()), []);
  // A param's own clock is for the app's own scenes: the app refuses an added scene's.
  assert.equal(app({ ...good(), params: [{ ...good().params[0], drift: [[0, 1], [1, 1]] }, good().params[1]] }), "its params can't be read");
  const a = (d) => d.params[0], m = (d) => d.params[1], dusk = (d) => d.themes[1], long = (n) => "x".repeat(n);
  const slider = /^its a slider needs min below max, a step above 0 and its default between them$/, menu = /^its m menu can't be read$/;
  const theme = /^its theme 2 can't be read/, label = /^its a label isn't text of 300 characters or fewer$/;
  const refused = [
    [(d) => { for (let i = 0; i < 11; i++) d.params.push({ key: `k${i}`, label: "K", min: 0, max: 1, default: 0 }); }, /^it has more than 12 params$/],
    [(d) => { a(d).key = "res"; }, /^a param's name \(res\) is not one the app can give a scene$/],
    [(d) => { a(d).step = 0; }, slider], [(d) => { a(d).step = -1; }, slider], [(d) => { a(d).step = 1e-320; }, slider], [(d) => { a(d).min = 1; }, slider],
    [(d) => { a(d).max = 3e9; }, /^its a max isn't a number a control can take$/],
    [(d) => { a(d).default = 2e9; }, /^its a default isn't a number a control can take$/],
    [(d) => { a(d).label = 5; }, label], [(d) => { a(d).label = long(301); }, label],
    [(d) => { d.name = 7; }, /^its name isn't text of 300 characters or fewer$/], [(d) => { d.name = long(301); }, /^its name isn't text/],
    [(d) => { a(d).when = 5; }, /^its a param's when can't be read$/], [(d) => { a(d).when = { nope: 1 }; }, /^its a param's when/],
    [(d) => { a(d).when = { m: Array(17).fill(2) }; }, /^its a param's when/],
    [(d) => { m(d).options = false; }, /^its m menu can't be read, or has more than 16 options$/],
    [(d) => { m(d).options = Array.from({ length: 17 }, (_, i) => [`O${i}`, i]); }, /^its m menu can't be read, or has more than 16 options$/],
    [(d) => { m(d).options = [["Low", 0], ["High"]]; }, menu], [(d) => { m(d).options = [["Low", 0], [long(301), 2]]; }, menu],
    [(d) => { m(d).options.push(["Huge", 2e9]); }, menu],
    [(d) => { m(d).default = 1; }, /^its m default isn't one of its options$/],
    [(d) => { d.themes.push(5); }, /^its themes can't be read$/],
    [(d) => { dusk(d).params.a = 1.5; }, theme], [(d) => { dusk(d).params = { m: 3 }; }, theme], [(d) => { dusk(d).params = { zz: 1 }; }, theme],
    [(d) => { dusk(d).params = { a: "1" }; }, theme],
    [(d) => { dusk(d).look.speed = 5; }, theme], [(d) => { dusk(d).look = { speed: "1" }; }, theme], [(d) => { dusk(d).look = { blur: 1 }; }, theme],
    [(d) => { dusk(d).id = "d".repeat(65); }, theme], [(d) => { dusk(d).name = long(65); }, theme],
    [(d) => { dusk(d).harmony = long(301); }, theme], [(d) => { dusk(d).harmony = 5; }, theme],
    [(d) => { dusk(d).palette = { ground: "#12345" }; }, theme], [(d) => { dusk(d).palette = "#123456"; }, theme], [(d) => { dusk(d).palette = { glow: "#123456" }; }, theme],
    [(d) => { d.colourNames.ground = long(301); }, /^its color names can't be read$/], [(d) => { d.colourNames = { glow: "Glow" }; }, /^its color names can't be read$/],
    [(d) => { d.tags = Array(9).fill("themeable"); }, /^its tags can't be read, or there are more than 8$/], [(d) => { d.tags = [long(65)]; }, /^its tags can't be read/],
  ];
  for (const [change, why] of refused) {
    const d = good();
    change(d);
    const said = app(d);
    assert.match(said ?? "installs", why, `${change}: the app`);
    assert.ok(errs(d).length, `${change}: check passes what the app refuses (${said})`);
  }
  // At the edges, both take it.
  const taken = [
    (d) => { for (let i = 0; i < 10; i++) d.params.push({ key: `k${i}`, label: "K", min: 0, max: 1, default: 0 }); },
    (d) => { m(d).options = Array.from({ length: 16 }, (_, i) => [`O${i}`, i]); },
    (d) => { Object.assign(a(d), { min: -1e9, max: 1e9, step: 1 }); },
    (d) => { a(d).label = null; a(d).when = null; },
    (d) => { a(d).when = { m: 2 }; }, (d) => { a(d).when = { m: [0, 2] }; },
    (d) => { d.name = long(300); },
    (d) => { Object.assign(dusk(d), { id: "d".repeat(64), name: long(64), harmony: long(300) }); },
    (d) => { Object.assign(dusk(d), { params: null, look: null, palette: null, harmony: null }); },
    (d) => { dusk(d).params = { a: 0, m: 0 }; dusk(d).look = { speed: 0, brightness: 4, grain: 2, vignette: 1 }; dusk(d).palette = { ground: "#0A1428" }; },
    (d) => { for (let i = 0; i < 30; i++) d.themes.push({ id: `t${i}`, name: "T" }); },
  ];
  for (const change of taken) {
    const d = good();
    change(d);
    assert.equal(app(d), null, String(change));
    assert.deepEqual(errs(d), [], String(change));
  }
  // scene.json's name and summary: text the app can show.
  for (const k of ["name", "summary"]) {
    assert.match(app(good(), manifest({ [k]: long(301) })) ?? "installs", /^its scene.json has a name or summary that isn't text of 300 characters or fewer$/);
    has(checkManifest(manifest({ [k]: long(301) })).errors, new RegExp(`^E1 .*${k} must be`));
  }
});

await test("comments are read as the app and GLSL read them, in one pass", () => {
  // A "/*" inside a line comment opens nothing, so the u_bass on the next line is read, and must be declared.
  const frag = "void main() {\n  // the glow /* starts here\n  outColor = vec4(u_ground * u_bass * u_phase, 1.0);\n  /* and ends here */\n}";
  const d = { id: "test-scene", name: "Test", params: [], frag };
  assert.ok(usedCapabilities(d).has("music"));
  has(checkDefinition(d, manifest(), host).errors, /uses "music" but scene.json doesn't declare it/);
  assert.equal(appRefusal({ "scene.json": Buffer.from(JSON.stringify(manifest())), "scene.def.json": Buffer.from(canonical(d)) }, { metal: false }), "it uses music without declaring it");
  // SceneLibrary.withoutComments over UTF-8 bytes, ported as it is written, against random text of what matters to it.
  const swift = (src) => {
    const s = Buffer.from(src, "utf8"), out = [];
    let i = 0, closes = true;
    while (i < s.length) {
      if (s[i] === 0x2f && i + 1 < s.length) {
        if (s[i + 1] === 0x2f) { i += 2; while (i < s.length && s[i] !== 0x0a) i++; continue; }
        if (s[i + 1] === 0x2a && closes) {
          let j = i + 2;
          while (j + 1 < s.length && !(s[j] === 0x2a && s[j + 1] === 0x2f)) j++;
          if (j + 1 < s.length) { out.push(0x20); i = j + 2; continue; }
          closes = false;
        }
      }
      out.push(s[i]);
      i++;
    }
    return Buffer.from(out).toString("utf8");
  };
  let seed = 1;
  const rand = (n) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return (seed >>> 16) % n; };
  const alphabet = ["/", "*", "\n", "a", "é", "😀", " "];
  for (let k = 0; k < 20000; k++) {
    let s = "";
    for (let len = rand(16); len > 0; len--) s += alphabet[rand(alphabet.length)];
    assert.equal(withoutComments(s), swift(s), JSON.stringify(s));
  }
  // 256 KB of the worst cases for the comments and the rules read after them, each well under 2 s; in a child, so a
  // pattern whose time grows with the square of the shader fails here rather than hangs.
  const url = (f) => JSON.stringify(pathToFileURL(join(sdk, "lib", f)).href);
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", `
    import { withoutComments } from ${url("catalog.mjs")};
    import { checkDefinition, loadHost } from ${url("scene.mjs")};
    const host = loadHost(), n = 256 << 10, out = {}, m = { id: "test-scene", name: "Test", type: "ambient", capabilities: {} };
    for (const [name, unit] of Object.entries({ unclosed: "/*a", lineComments: "// /*\\n", newlines: "\\n", lines: " \\n", identifier: "a", spaces: " " })) {
      const frag = "void main() { outColor = vec4(u_ground * u_phase, 1.0); }\\n" + unit.repeat(Math.ceil(n / unit.length)).slice(0, n);
      const t = performance.now();
      withoutComments(frag);
      checkDefinition({ id: "test-scene", name: "Test", params: [], frag }, m, host);
      out[name] = Math.round(performance.now() - t);
    }
    console.log(JSON.stringify(out));`], { encoding: "utf8", timeout: 60000 });
  assert.equal(r.signal, null, `a 256 KB shader took over a minute: ${r.stderr}`);
  for (const [name, ms] of Object.entries(JSON.parse(r.stdout))) assert.ok(ms < 2000, `${name}: ${ms} ms`);
});

await test("nothing walks a stranger's JSON by recursion: too deep is refused, never a crash", () => {
  let deep = "x";
  for (let i = 0; i < 100000; i++) deep = { a: deep };
  assert.equal(brokenString(deep), null);
  assert.equal(nesting(deep), 100000);
  // Still depth first, a key before its value, as it reads.
  assert.equal(brokenString({ a: [1, "\ud83c"], b: "\ud83c" }), "a[1]");
  assert.equal(brokenString({ a: "\ud83c", b: { "\ud83c": 1 } }), "a");
  assert.equal(brokenString({ a: 1, b: { "\ud83c": "fine" } }), "b.�");
  // A bundle nested past what the app's JSON reader takes: refused by verifyBundle and by verify.
  const text = JSON.stringify(makeBundle(bundleFiles())).replace('"report":{}', `"report":${"[".repeat(90000)}${"]".repeat(90000)}`);
  assert.ok(text.length > 180000);
  has(verifyBundle(JSON.parse(text)).errors, new RegExp(`nests lists and objects more than ${MAX_NESTING} deep`));
  const file = join(tmp, "deep.mmscene");
  writeFileSync(file, text);
  assert.throws(() => execFileSync(process.execPath, [cli, "verify", file], { stdio: "pipe" }), (e) => e.status === 1 && /^FAIL\n.*more than 512 deep/s.test(String(e.stdout)));
  // And a scene that registers one.
  has([scene("deep-def", base('deep: JSON.parse("[".repeat(600) + "]".repeat(600)),')).error ?? ""], /its definition nests lists and objects more than 512 deep/);
});

await test("verify, sign, check and install look at a .mmscene before reading it, as the app does", () => {
  const said = (args) => {
    try { return `exited 0: ${execFileSync(process.execPath, [cli, ...args], { encoding: "utf8", stdio: "pipe", timeout: 20000 })}`; }
    catch (e) { return `${e.stdout ?? ""}${e.stderr ?? ""}${e.signal ? ` (stopped by ${e.signal})` : ""}`; }
  };
  const folder = join(tmp, "folder.mmscene");
  mkdirSync(folder, { recursive: true });
  // 9 MB that are never written (a sparse file): refused from its size, not read.
  const big = join(tmp, "sparse.mmscene");
  writeFileSync(big, "");
  truncateSync(big, 9 << 20);
  const cases = [[folder, /it isn't a file/], [big, /it is larger than 8 MB \(9437184 bytes/]];
  // A FIFO no one writes to: read first, it would wait for ever.
  const fifo = join(tmp, "fifo.mmscene");
  try { execFileSync("mkfifo", [fifo], { stdio: "pipe" }); cases.push([fifo, /it isn't a file/]); } catch { console.log("     (no mkfifo: the FIFO skipped)"); }
  for (const [file, why] of cases)
    for (const args of [["verify", file], ["check", file, "--no-draw"], ["sign", file, "--key", "none.pem", "--key-id", "k"], ["install", file]])
      assert.match(said(args), why, args.join(" "));
});

await test("frozen definitions: the same bytes every run, data only", async () => {
  const file = (name, src) => { const f = join(tmp, `${name}.js`); writeFileSync(f, src); return f; };
  const f = freezeScene(file("freeze-ok", base("")));
  assert.ok(!f.error, f.error);
  assert.equal(f.json, canonical(JSON.parse(f.json)));
  assert.ok(f.json.startsWith('{"frag":'), "keys sorted");
  assert.equal(f.def.params[0].key, "a", "arrays keep their order");
  has([freezeScene(file("freeze-random", base(`name2: String(Math.random()),`))).error ?? ""], /registers something different each time it runs/);
  has([freezeScene(file("freeze-brain", base("agents: { slots: 1, init() { return {}; }, step() {}, write() {} },"))).error ?? ""], /holds functions/);
  has([freezeScene(file("freeze-twice", base("") + base(""))).error ?? ""], /exactly once/);
  // A bundle's scene.def.json must be what its scene.js registers.
  const files = { "scene.json": Buffer.from(JSON.stringify(manifest())), "scene.js": Buffer.from(base("")), "scene.def.json": Buffer.from(f.json) };
  assert.deepEqual(checkFrozen(makeBundle(files)), []);
  has(checkFrozen(makeBundle({ ...files, "scene.def.json": Buffer.from(f.json.replace('"Test"', '"Other"')) })), /isn't what scene.js registers/);
  has(checkFrozen(makeBundle({ ...files, "scene.def.json": Buffer.from(JSON.stringify(f.def, null, 2)) })), /isn't what scene.js registers/);
  // Nothing it registers depends on where scene.js sits, so pack and verify (which freezes a copy elsewhere) agree.
  const at = join(tmp, "freeze-where");
  mkdirSync(at, { recursive: true });
  writeFileSync(join(at, "scene.js"), base('blurb: String(new Error("x").stack).split("\\n")[1],'));
  const w = freezeScene(join(at, "scene.js"));
  assert.ok(!w.error, w.error);
  assert.ok(!w.json.includes(tmp), `the definition names scene.js's folder: ${w.def.blurb}`);
  assert.deepEqual(checkFrozen(makeBundle({ ...files, "scene.js": readFileSync(join(at, "scene.js")), "scene.def.json": Buffer.from(w.json) })), []);
  // check --strict freezes it as pack does, before any drawing; a plain check doesn't.
  writeFileSync(join(at, "scene.json"), JSON.stringify(manifest()));
  writeFileSync(join(at, "scene.js"), base("name2: String(Math.random()),"));
  has((await runCheck(at, { draw: false, strict: true })).errors, /^E1 scene.js registers something different each time it runs/);
  assert.ok(!(await runCheck(at, { draw: false })).errors.some((e) => /registers something different/.test(e)));
});

await test("a frozen definition is the same bytes on any machine, in any folder and time zone", () => {
  const src = 'Ambient.registerScene({ id: "test-scene", name: "Test", blurb: String(new Error("x").stack), tz: String(new Date(0)), zone: Intl.DateTimeFormat().resolvedOptions().timeZone, local: (1234.5).toLocaleString() + " " + new Date(0).toLocaleString(), params: [], frag: "void main() { outColor = vec4(u_ground * u_phase, 1.0); }" });';
  const [here, there] = ["here", join("there", "and", "deeper")].map((at) => {
    const d = join(tmp, "stable", at);
    mkdirSync(d, { recursive: true });
    writeFileSync(join(d, "scene.js"), src);
    return freezeScene(join(d, "scene.js"));
  });
  assert.ok(!here.error, here.error);
  assert.equal(here.json, there.json);
  // Nothing of the SDK's or Node's: no path, and no line of theirs in an error's stack.
  for (const leak of [sdk, tmp, "node:", "file:", "sandbox.mjs", "evalmachine"]) assert.ok(!here.json.includes(leak), `it holds ${leak}: ${here.json}`);
  assert.match(here.def.blurb, /^Error: x\n {4}at scene\.js:1:\d+$/);
  // UTC, and en-US spelling, whoever packs it.
  assert.equal(here.def.zone, "UTC");
  assert.match(here.def.tz, /GMT\+0000/);
  assert.match(here.def.local, /^1,234\.5 1\/1\/1970, 12:00:00\sAM$/);
  // The child keeps UTC whatever time zone it is started in.
  const run = (TZ) => spawnSync(process.execPath, [join(sdk, "lib", "sandbox.mjs")], { input: JSON.stringify({ src, filename: "scene.js", brain: null }), env: { TZ }, encoding: "utf8" }).stdout;
  const tokyo = run("Asia/Tokyo");
  assert.match(tokyo, /GMT\+0000/);
  assert.equal(tokyo, run("America/New_York"));
  // A scene can't change how a stack is written, in strict mode or not.
  const strict = scene("stable-strict", '"use strict"; Error.prepareStackTrace = () => "mine"; Error = null; ' + base('blurb: String(new Error("x").stack),'));
  assert.equal(strict.error, undefined);
  assert.match(strict.registered[0].blurb, /^Error: x\n {4}at stable-strict\.js:1:\d+$/);
});

await test("check --strict, pack and a bundle's check check the definition that ships", async () => {
  // The frozen definition, not another run of scene.js: here one with 10 options in a crossfade menu, where scene.js now
  // registers 8.
  const dir = join(tmp, "frozen-checked");
  mkdirSync(dir, { recursive: true });
  const menu = (n) => `params: [{ key: "m", label: "M", default: 0, crossfade: true, options: Array.from({ length: ${n} }, (_, i) => ["O" + i, i]) }],`;
  writeFileSync(join(dir, "scene.json"), JSON.stringify(manifest()));
  writeFileSync(join(dir, "scene.js"), base(menu(10)));
  const frozen = freezeScene(join(dir, "scene.js"));
  writeFileSync(join(dir, "scene.js"), base(menu(8)));
  has((await runCheck(dir, { strict: true, draw: false, frozen })).errors, /^E1 scene.js: params\[0\] \(m\): a crossfade menu has at most 8 options/);
  assert.ok(!(await runCheck(dir, { strict: true, draw: false })).errors.some((e) => /at most 8 options/.test(e)));
  // check x.mmscene: the bundle's own scene.def.json (13 controls), not its scene.js (2).
  const files = bundleFiles();
  const def = JSON.parse(files["scene.def.json"]);
  def.params = Array.from({ length: 13 }, (_, i) => ({ key: `k${i}`, label: "K", min: 0, max: 1, default: 0 }));
  const file = join(tmp, "thirteen.mmscene");
  writeFileSync(file, JSON.stringify(makeBundle({ ...files, "scene.def.json": Buffer.from(canonical(def)) })));
  assert.throws(() => execFileSync(process.execPath, [cli, "check", file, "--no-draw"], { stdio: "pipe" }), (e) => /E1 scene.js: 13 controls; at most 12/.test(String(e.stdout)));
});

await test("a scene id never leaves the folder", async () => {
  const dir = join(tmp, "traversal");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "scene.json"), JSON.stringify(manifest()));
  const escape = join(tmp, "escaped-metal");
  writeFileSync(join(dir, "scene.js"), base("").replace('id: "test-scene"', `id: ${JSON.stringify("../../escaped-metal/x")}`));
  assert.match(toMetal({ id: "../x", frag: "void main() {}" }, host).error ?? "", /id/);
  has((await runCheck(dir, { draw: false })).errors, /^E1 .*id/);
  assert.throws(() => execFileSync(process.execPath, [cli, "metal", dir], { stdio: "pipe" }), /isn't a plain scene id/);
  assert.ok(!existsSync(escape) && !existsSync(join(tmp, "metal")), "wrote outside the scene's folder");
  const { errors } = verifyBundle({ format: "motionmagic.scene/1", files: { "metal/../../x.metal": { utf8: "x" } }, integrity: {} });
  has(errors, /unexpected file/);
  assert.throws(() => unpackBundle({ files: { "../x.js": { utf8: "x" } } }, join(tmp, "unpack")), /unexpected file/);
});

await test("the live preview answers only this machine, and serves no scene.js without a brain", async () => {
  const dir = join(tmp, "preview");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "scene.js"), base(""));
  const port = 20000 + (process.pid % 20000);
  const log = console.log;
  console.log = () => {};
  const server = await servePreview(dir, port).finally(() => { console.log = log; });
  const get = (path, host = `127.0.0.1:${port}`) => new Promise((ok, no) => request({ host: "127.0.0.1", port, path, headers: { host } }, (res) => {
    let body = "";
    res.on("data", (d) => (body += d)).on("end", () => ok({ status: res.statusCode, headers: res.headers, body }));
  }).on("error", no).end());
  try {
    assert.equal((await get("/", `evil.example:${port}`)).status, 403);
    const page = await get("/");
    assert.equal(page.status, 200);
    assert.match(page.headers["content-security-policy"], /default-src 'self'/);
    assert.equal(page.headers["x-content-type-options"], "nosniff");
    assert.equal(JSON.parse((await get("/scene.def.json")).body).def.id, "test-scene");
    assert.equal((await get("/scene.js")).status, 404);
    assert.equal((await get("/../scene.json")).status, 404);
    assert.equal((await get("//")).status, 400);
  } finally {
    server.close();
  }
});

await test("a preview's port already taken is an error, and the MCP server stays up", async () => {
  const dir = join(tmp, "preview-busy");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "scene.js"), base(""));
  const listen = async () => { const s = createServer(); await new Promise((ok) => s.listen(0, "127.0.0.1", ok)); return s; };
  const busy = await listen();
  const port = busy.address().port;
  const spare = await listen();
  const free = spare.address().port;
  await new Promise((ok) => spare.close(ok));
  const mcp = spawn(process.execPath, [join(sdk, "mcp", "server.mjs")], { stdio: ["pipe", "pipe", "ignore"] });
  const lines = [], waiting = new Map();
  let exited = false;
  mcp.on("exit", () => { exited = true; for (const f of waiting.values()) f({ exited: true }); });
  createInterface({ input: mcp.stdout }).on("line", (l) => {
    lines.push(l);
    let msg;
    try { msg = JSON.parse(l); } catch { return; }
    waiting.get(msg?.id)?.(msg);
  });
  // One message, and its answer (or { exited }, or { late } after 20 s).
  const ask = (id, line) => new Promise((ok) => {
    const timer = setTimeout(() => ok({ late: true }), 20000);
    waiting.set(id, (m) => { clearTimeout(timer); waiting.delete(id); ok(m); });
    mcp.stdin.write(line + "\n");
  });
  const call = (id, method, params) => ask(id, JSON.stringify({ jsonrpc: "2.0", id, method, params }));
  try {
    await assert.rejects(servePreview(dir, port, { log: () => {} }), (e) => e.code === "EADDRINUSE");
    assert.ok((await call(1, "initialize", {})).result);
    const taken = await call(2, "tools/call", { name: "scene_preview", arguments: { dir, port } });
    assert.equal(taken.result?.isError, true, JSON.stringify(taken));
    assert.match(taken.result.content[0].text, new RegExp(`^port ${port} is already in use`));
    assert.deepEqual((await call(3, "ping")).result, {});
    // Not a request at all: an error, and it keeps answering.
    assert.equal((await ask(null, "null")).error?.code, -32600);
    const served = await call(4, "tools/call", { name: "scene_preview", arguments: { dir, port: free } });
    assert.equal(served.result?.isError, false, JSON.stringify(served));
    assert.deepEqual((await call(5, "ping")).result, {});
    assert.equal(exited, false);
    // stdout is the protocol's alone: the preview's address went to stderr.
    for (const l of lines) assert.doesNotThrow(() => JSON.parse(l), l);
  } finally {
    mcp.stdin.end();
    if (!exited) await new Promise((ok) => mcp.on("exit", ok));
    busy.close();
  }
});

/** A dev certificate's text for the tests: the layout only, with a blank signature (readCert never checks the CA's). */
const devCert = ({ name = "Ada Example", issued, key = Buffer.alloc(32, 7) }) => {
  const n = Buffer.from(name), b = Buffer.alloc(57);
  b[0] = 1; b[1] = 0; b[2] = 1; b[3] = 0; b.writeUInt32BE(issued, 4);
  Buffer.from("0123456789abcdef", "hex").copy(b, 8); Buffer.from("a11ce00000000001", "hex").copy(b, 16); key.copy(b, 24); b[56] = n.length;
  return formatText(Buffer.concat([b, n, Buffer.alloc(64)]));
};

await test("dev keys: readCert reads the vectors' certificates and refuses junk", () => {
  const vectors = join(sdk, "..", "tools", "test", "fixtures", "devkey-vectors.json");
  assert.match(readCert("nope").problem, /isn't a dev certificate/);
  assert.match(readCert("MMDK1-AQ").problem, /isn't a dev certificate/);
  const mine = readCert(devCert({ issued: 100 }));
  assert.equal(mine.cert.name, "Ada Example");
  assert.equal(mine.cert.issuedAt, "2026-01-01T00:01:40.000Z");
  assert.match(mine.cert.short, /^[0-9A-F]{4}-[0-9A-F]{4}$/);
  assert.match(readCert(devCert({ name: "a\u202eb", issued: 1 })).problem, /can't be shown safely/);
  if (!existsSync(vectors)) skip(OUTSIDE);
  for (const v of JSON.parse(readFileSync(vectors, "utf8")).valid) {
    const r = readCert(v.text);
    assert.equal(r.cert?.name, v.fields.name, v.name);
    assert.equal(r.cert.short, v.shortFingerprint, v.name);
  }
});

await test("dev keys: the status reads this Mac read-only and marks the next step", () => {
  const home = join(tmp, "devkey-home"), dir = join(tmp, "devkey-scene");
  mkdirSync(join(dir, "dist"), { recursive: true });
  writeFileSync(join(dir, "scene.json"), "{}");
  const now = new Date("2026-10-27T12:00:00Z");
  // Nothing yet: no key, no certificate, and (while the commands aren't in the SDK) the unsigned path is next.
  let s = devKeyStatus({ home, dir, now, keychain: false });
  assert.equal(s.key, "none");
  assert.equal(s.cert, null);
  assert.equal(s.next.id, s.commandsReady ? "make" : "unsigned");
  assert.ok(s.steps.some((x) => x.id === "submit" && /no dev key needed/.test(x.how)));
  assert.match(devKeyLine(s), /^Dev key: /);
  // With the commands: make, then the sign-in.
  assert.equal(devKeyStatus({ home, dir, now, keychain: false, commandsReady: true }).next.id, "make");
  assert.equal(devKeyStatus({ home, dir, now, keychain: true, commandsReady: true }).next.id, "certify");
  // A certificate, its 24 hours running, then over; trusted once the app's folder holds it.
  const text = devCert({ issued: secondsOf(now) - 3600 });
  mkdirSync(dirname(CUSTODY.cert(home)), { recursive: true });
  writeFileSync(CUSTODY.cert(home), text + "\n");
  s = devKeyStatus({ home, dir, now, keychain: true, commandsReady: true });
  assert.equal(s.cert.name, "Ada Example");
  assert.equal(s.window.state, "running");
  assert.equal(s.window.until, "2026-10-28T11:00:00.000Z");
  assert.equal(s.trustedHere, false);
  assert.equal(s.next.id, "trust");
  mkdirSync(CUSTODY.trusted(home), { recursive: true });
  writeFileSync(join(CUSTODY.trusted(home), `${s.cert.fingerprint}.mmdevkey`), text + "\n");
  s = devKeyStatus({ home, dir, now: new Date("2026-10-29T00:00:00Z"), keychain: true, commandsReady: true });
  assert.equal(s.trustedHere, true);
  assert.equal(s.window.state, "over");
  assert.match(formatDevKeyStatus(s), /24 hours ended .*renew \(free\)/);
  // A bundle in dist/ says how it's signed; a private key in the folder is named, never shown.
  writeFileSync(join(dir, "dist", "x-0.1.0.mmscene"), JSON.stringify({ format: "motionmagic.scene/1" }));
  writeFileSync(join(dir, "mine.private.pem"), "-----BEGIN PRIVATE KEY-----\nMC4CAQAwBQYDK2VwBCIEIA\n-----END PRIVATE KEY-----\n");
  writeFileSync(join(dir, "notes.txt"), "-----BEGIN PRIVATE KEY-----\nzz-hidden-zz");
  s = devKeyStatus({ home, dir, now, keychain: false });
  assert.deepEqual(s.packed, [{ file: "x-0.1.0.mmscene", signed: "unsigned" }]);
  assert.deepEqual(s.strays, ["mine.private.pem", "notes.txt"]);
  const shownText = formatDevKeyStatus(s);
  assert.match(shownText, /WARNING: the scene folder holds what looks like a private key: mine\.private\.pem, notes\.txt/);
  assert.ok(!shownText.includes("zz-hidden-zz") && !shownText.includes("MC4CAQ"));
  assert.match(devKeyLine(s), /private key/);
  assert.deepEqual(strayKeys(join(sdk, "starter")), []);
});

/** The vectors (tools/test/fixtures/devkey-vectors.json), or null outside the repo. */
const devVectors = () => {
  const f = join(sdk, "..", "tools", "test", "fixtures", "devkey-vectors.json");
  return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null;
};
const keyFromSeed = (b64) => privateKeyFromPkcs8(Buffer.concat([PKCS8_PREFIX, Buffer.from(b64, "base64")]));
/** A home folder, a key store in memory and the stand-in issuer, with everything a dev-key command touches recorded. */
async function devWorld(name) {
  const home = mkdtempSync(join(tmp, `${name}-home-`));
  const issuer = await startStandIn();
  const w = {
    home, issuer, store: memoryStore(), opened: [], lines: [], sleeps: [], onSleep: null,
    deps: null,
  };
  w.deps = {
    home, platform: "darwin", store: w.store, client: (host) => issuerClient({ host }),
    open: (target, app) => w.opened.push({ target, app }),
    now: () => new Date(), isTTY: false, ask: null,
    sleep: async (ms) => { w.sleeps.push(ms); await w.onSleep?.(); },
    out: (l = "") => w.lines.push(l),
    run: () => { throw new Error("no tools in the checks"); },
  };
  w.said = () => w.lines.join("\n");
  return w;
}
/** Every file under `dir`, as text. */
const allText = (dir) => readdirSync(dir, { recursive: true }).map((f) => join(dir, f)).filter((p) => { try { return lstatSync(p).isFile(); } catch { return false; } }).map((p) => readFileSync(p, "latin1")).join("\n");

await test("dev keys: v3 signing and reading, against the vectors", () => {
  const { privateKey } = generateKeyPairSync("ed25519");
  const raw = publicRawOf(privateKey);
  const text = devCert({ issued: 1000, key: raw });
  const bundle = makeBundle(bundleFiles());
  const signed = signBundleV3(bundle, privateKey, text);
  assert.deepEqual(Object.keys(signed.signature).sort(), ["cert", "v", "value"]);
  // No CA held (the pinned ones didn't sign this blank certificate): the CA reads "unknown", not an error.
  let v = verifyBundle(signed, {}, { devCAs: {} });
  assert.deepEqual(v.errors, []);
  assert.equal(v.signed, false, "signed is the marketplace's");
  assert.equal(v.devSigned.name, "Ada Example");
  assert.equal(v.devSigned.ca, "unknown");
  // A certificate for another key is refused before anything is signed.
  assert.throws(() => signBundleV3(bundle, privateKey, devCert({ issued: 1 })), /isn't for this dev key/);
  // The app's first three steps, in its words (DevKeys.Refusal), the ones a bundle carries in itself.
  has(verifyBundle({ ...signed, signature: { ...signed.signature, keyId: "dev-x" } }).errors, /of a kind this app doesn't know/);
  has(verifyBundle({ ...signed, signature: { ...signed.signature, value: "not base64!" } }).errors, /of a kind this app doesn't know/);
  has(verifyBundle({ ...signed, signature: { ...signed.signature, cert: "MMDK1-AQ" } }).errors, /certificate can't be read/);
  has(verifyBundle({ ...signed, signature: { ...signed.signature, cert: devCert({ issued: 1000 }) } }).errors, /dev key signature doesn't match its files/);
  const tampered = structuredClone(signed);
  tampered.integrity["scene.json"] = "0".repeat(64);
  has(verifyBundle(tampered).errors, /dev key signature doesn't match its files/);
  // A CA this SDK holds is checked: here a key that didn't sign the (blank) certificate.
  has(verifyBundle(signed, {}, { devCAs: { 0: publicRawOf(generateKeyPairSync("ed25519").privateKey).toString("base64") } }).errors, /wasn't issued by sieveme\.com/);
  // The vectors: re-signing their bundle gives their signature byte for byte, and it reads with CA 255 passed in.
  const V = devVectors();
  if (!V) skip(OUTSIDE);
  const a = keyFromSeed(V.devKeys.a.seedBase64);
  const vb = { format: "motionmagic.scene/1", files: {}, integrity: V.bundle.integrity };
  const again = signBundleV3(vb, a, V.bundle.signature.cert);
  assert.deepEqual(again.signature, V.bundle.signature);
  const ca = { 255: V.caKey.publicRawBase64 };
  v = verifyV3(again, { devCAs: ca });
  assert.equal(v.devSigned.name, "Jane Doe");
  assert.equal(v.devSigned.ca, "good");
  assert.equal(v.devSigned.short, V.devKeys.a.shortFingerprint);
  for (const c of V.valid) assert.equal(checkCA(c.text, ca), "good", c.name);
  for (const c of V.invalid.filter((x) => x.expect === "untrusted")) assert.notEqual(checkCA(c.text, ca), "good", c.name);
  // A real bundle signed with key "a" and Jane's certificate passes everything the SDK checks.
  const jane = V.valid.find((x) => x.name === "jane").text;
  v = verifyBundle(signBundleV3(bundle, a, jane), {}, { devCAs: ca });
  assert.deepEqual(v.errors, []);
  assert.equal(v.devSigned.issuer, "the vectors' CA (no build trusts it)");
});

await test("dev keys: the issuer's requests and codes, against the vectors", () => {
  const { privateKey } = generateKeyPairSync("ed25519");
  const { body, text } = signRequest(privateKey, { op: "new", name: "Ada", ts: 1, nonce: "n" });
  assert.equal(text, `motionmagic-devkey-request-v1\nop new\nkey ${body.publicKey}\nts 1\nnonce n\nname Ada\n`);
  assert.match(requestCode(text), /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
  assert.notEqual(requestCode(text), requestCode(text.replace("Ada", "Eve")));
  assert.throws(() => hostOf("http://sieveme.com"), /https/);
  assert.throws(() => hostOf("https://u:p@sieveme.com"), /https/);
  assert.equal(hostOf("http://127.0.0.1:8787/x"), "http://127.0.0.1:8787");
  assert.equal(hostOf(), "https://sieveme.com");
  assert.throws(() => checkName("a‮b"), /one line/);
  assert.throws(() => checkName("x".repeat(65)), /64 bytes/);
  const V = devVectors();
  if (!V) skip(OUTSIDE);
  const a = keyFromSeed(V.devKeys.a.seedBase64);
  assert.equal(V.requests.length, 5);
  for (const r of V.requests) {
    assert.equal(requestText(r.body), r.text, r.name);
    const { v, sig, op, publicKey, ...f } = r.body;
    const again = signRequest(a, { op, ...f });
    assert.deepEqual(again.body, r.body, r.name);
    if (op === "new") assert.equal(requestCode(r.text), r.code, r.name);
  }
});

await test("dev keys: new, wait, renew and revoke against the stand-in issuer", async () => {
  const w = await devWorld("issuer");
  const { deps, store, issuer } = w;
  try {
    // new --no-wait: a pending key in the keychain, a session on disk, the code printed and the page opened.
    const started = await devKeyNew(deps, { name: "Ada Example", host: issuer.url, noWait: true });
    assert.equal(started.state, "started");
    assert.match(w.said(), new RegExp(`type this code: ${started.code}`));
    assert.match(w.said(), new RegExp(`Only approve key ${shortFingerprint(started.fingerprint)}`));
    assert.match(w.opened[0].target, /\/motion-magic\/developers\/approve\?s=/);
    assert.equal(store.info({ pending: true }).fingerprint, started.fingerprint);
    assert.equal(store.info().present, false);
    assert.equal(issuer.sessions.get(issuer.pending()).code, started.code);
    assert.equal(issuer.sessions.get(issuer.pending()).name, "Ada Example");
    // What was sent: the public key, the name, the time, a nonce and the signature; nothing else.
    assert.deepEqual(Object.keys(issuer.requests[0].body).sort(), ["name", "nonce", "op", "publicKey", "sig", "ts", "v"]);
    // Approved on the page; wait collects it, promotes the key and clears the session.
    issuer.approve(issuer.pending());
    const got = await devKeyWait(deps, {});
    assert.equal(got.state, "approved");
    assert.equal(store.info().fingerprint, started.fingerprint);
    assert.equal(store.info({ pending: true }).present, false);
    assert.equal(existsSync(sessionPath(w.home)), false);
    assert.equal(statSync(CUSTODY.cert(w.home)).mode & 0o777, 0o600);
    assert.equal(statSync(dirname(CUSTODY.cert(w.home))).mode & 0o777, 0o700);
    const first = readCert(readFileSync(CUSTODY.cert(w.home), "utf8")).cert;
    assert.equal(first.fingerprint, started.fingerprint);
    assert.match(w.said(), /Next: mm-scene dev-key install/);
    // The status sees the key's fingerprint from the keychain's comment, and that the certificate is for it.
    const st = await devKeyStatusCommand(deps, { online: true, host: issuer.url, json: false });
    assert.equal(st.matches, true);
    assert.equal(st.keyFingerprint, started.fingerprint);
    assert.equal(st.revoked.revoked, false);
    // Again: it says the old key goes, and without a terminal needs --yes.
    await assert.rejects(devKeyNew(deps, { host: issuer.url, noWait: true }), /pass --yes/);
    // Renew: the same key, a later certificate, no sign-in.
    const before = issuer.requests.length;
    const renewed = (await devKeyRenew(deps, { host: issuer.url })).cert;
    assert.equal(renewed.fingerprint, first.fingerprint);
    assert.ok(renewed.issued > first.issued);
    assert.equal(issuer.requests[before].path, "/api/motion-magic/dev-keys/renew");
    assert.match(w.said(), /scenes signed with this key play until .*Renewing is free/);
    // Pack signs with it, and the stand-in's CA, passed in, holds.
    const signing = packSigning(deps);
    assert.equal(signing.mode, "sign");
    const v = verifyBundle(signing.sign(makeBundle(bundleFiles())), {}, { devCAs: { [STAND_IN_CA]: issuer.ca.publicRawBase64 } });
    assert.deepEqual(v.errors, []);
    assert.equal(v.devSigned.ca, "good");
    assert.equal(v.devSigned.name, "Ada Example");
    // A new key, waiting in the same run: a slow-down widens the polls, then the page approves.
    issuer.switches.slowDown = true;
    w.onSleep = () => { const id = issuer.pending(); if (id && w.sleeps.length > 1) issuer.approve(id); };
    const second = await devKeyNew(deps, { host: issuer.url, yes: true, noOpen: true });
    assert.equal(second.state, "approved");
    assert.ok(w.sleeps[0] >= 5000 && w.sleeps.some((ms) => ms > 5000), w.sleeps.join());
    assert.notEqual(store.info().fingerprint, first.fingerprint);
    assert.ok(issuer.revoked.keys.includes(first.fingerprint), "approving revokes the account's old key");
    w.onSleep = null;
    const kept = readFileSync(CUSTODY.cert(w.home), "utf8"), keptFp = store.info().fingerprint;
    // Declined, expired, off the clock, a code that isn't ours, a certificate for another key: nothing is kept.
    for (const [why, setup, re] of [
      ["denied", (id) => issuer.deny(id), /declined/],
      ["expired", (id) => issuer.expire(id), /expired/],
      ["other key", (id) => { issuer.switches.otherKeyCert = true; issuer.approve(id); }, /isn't for this key/],
    ]) {
      await devKeyNew(deps, { host: issuer.url, yes: true, noWait: true });
      setup(issuer.pending());
      await assert.rejects(devKeyWait(deps, {}), re, why);
      issuer.switches.otherKeyCert = false;
      assert.equal(store.info().fingerprint, keptFp, why);
      assert.equal(readFileSync(CUSTODY.cert(w.home), "utf8"), kept, why);
      if (why !== "other key") assert.equal(store.info({ pending: true }).present, false, why);
    }
    issuer.switches.clock = true;
    await assert.rejects(devKeyNew(deps, { host: issuer.url, yes: true, noWait: true }), /clock is off/);
    issuer.switches.clock = false;
    assert.equal(store.info({ pending: true }).present, false);
    issuer.switches.wrongCode = true;
    await assert.rejects(devKeyNew(deps, { host: issuer.url, yes: true, noWait: true }), /isn't the one this Terminal made/);
    issuer.switches.wrongCode = false;
    assert.equal(store.info({ pending: true }).present, false);
    // Renewal refused by the issuer: its words, and the way on.
    issuer.switches.renewError = "revoked";
    await assert.rejects(devKeyRenew(deps, { host: issuer.url }), /revoked: make a new one with mm-scene dev-key new/);
    issuer.switches.renewError = undefined;
    // Revoke: a failure keeps the key to try again; success removes it and the certificate.
    issuer.switches.revokeFail = true;
    await assert.rejects(devKeyRevoke(deps, { yes: true, host: issuer.url }), /Your key is kept/);
    assert.equal(store.info().present, true);
    issuer.switches.revokeFail = false;
    await assert.rejects(devKeyRevoke(deps, { host: issuer.url }), /pass --yes/);
    await devKeyRevoke(deps, { yes: true, host: issuer.url });
    assert.equal(store.info().present, false);
    assert.equal(existsSync(CUSTODY.cert(w.home)), false);
    assert.ok(issuer.revoked.keys.includes(keptFp));
    await assert.rejects(devKeyRenew(deps, { host: issuer.url }), /No dev key on this Mac/);
    await assert.rejects(devKeyRevoke(deps, { yes: true, host: issuer.url }), /motion-magic\/developers/);
    // Nothing private landed in a file: no key text anywhere under the home folder.
    assert.ok(!KEY_TEXT.test(allText(w.home)));
    // Off a Mac, the dev-key commands refuse.
    await assert.rejects(devKeyNew({ ...deps, platform: "linux" }, { host: issuer.url }), /run this on your Mac/);
  } finally { await issuer.close(); }
});

await test("dev keys: pack signs only with a key whose certificate is its own", () => {
  const home = mkdtempSync(join(tmp, "pack-home-"));
  const store = memoryStore();
  const deps = { home, platform: "darwin", store, now: () => new Date() };
  assert.equal(packSigning(deps).mode, "unsigned");
  assert.match(packSigning(deps).note, /tester and local builds.*mm-scene dev-key new/);
  assert.match(packSigning({ ...deps, platform: "linux" }).note, /off a Mac pack doesn't sign/);
  const { privateKey } = generateKeyPairSync("ed25519");
  const raw = publicRawOf(privateKey);
  store.write(privateKey.export({ format: "der", type: "pkcs8" }), fingerprint(raw));
  assert.throws(() => packSigning(deps), /no certificate that reads.*pack --unsigned/);
  mkdirSync(dirname(CUSTODY.cert(home)), { recursive: true });
  writeFileSync(CUSTODY.cert(home), devCert({ issued: secondsOf(new Date()) }) + "\n");
  assert.throws(() => packSigning(deps), /isn't for the key in your keychain/);
  assert.equal(packSigning(deps, { unsigned: true }).mode, "unsigned");
  writeFileSync(CUSTODY.cert(home), devCert({ issued: secondsOf(new Date()) - 3600, key: raw }) + "\n");
  let s = packSigning(deps);
  assert.equal(s.mode, "sign");
  assert.equal(s.warning, null);
  assert.match(s.note, /Ada Example's dev key/);
  writeFileSync(CUSTODY.cert(home), devCert({ issued: secondsOf(new Date()) - 48 * 3600, key: raw }) + "\n");
  s = packSigning(deps);
  assert.match(s.warning, /won't play until you renew \(free\)/);
  // The status knows the keychain's fingerprint, and whether the certificate is for it.
  assert.equal(devKeyStatus({ home, keychain: true, keyFingerprint: fingerprint(raw) }).matches, true);
  const other = devKeyStatus({ home, keychain: true, keyFingerprint: "0".repeat(16) });
  assert.equal(other.matches, false);
  assert.match(formatDevKeyStatus(other), /isn't for the key in your keychain/);
  // Bare base64 private-key text is caught as well as PEM.
  assert.ok(KEY_TEXT.test(privateKey.export({ format: "der", type: "pkcs8" }).toString("base64")));
});

await test("dev keys: the keychain store keeps the secret off every command line", () => {
  const calls = [];
  const items = new Map();
  const exec = (cmd, args, opts = {}) => {
    calls.push({ cmd, args, input: opts.input });
    if (args[0] === "-i") {
      const m = opts.input.match(/-a (\S+) -j "fp=([0-9a-f]+)".* -w "([^"]+)"/);
      items.set(m[1], { fp: m[2], secret: m[3] });
      return Buffer.alloc(0);
    }
    const acct = args[args.indexOf("-a") + 1], it = items.get(acct);
    if (args[0] === "delete-generic-password") { items.delete(acct); return ""; }
    if (!it) throw Object.assign(new Error("not found"), { status: 44 });
    return args.includes("-w") ? Buffer.from(it.secret + "\n") : `keychain: "x"\nattributes:\n    "icmt"<blob>="fp=${it.fp}"\n`;
  };
  const kc = macKeychain({ exec });
  const { privateKey } = generateKeyPairSync("ed25519");
  const der = privateKey.export({ format: "der", type: "pkcs8" }), secret = der.toString("base64");
  const fp = fingerprint(publicRawOf(privateKey));
  assert.deepEqual(kc.info(), { present: false, fingerprint: null });
  kc.write(der, fp, { pending: true });
  assert.ok(calls.every((c) => !c.args.join(" ").includes(secret)), "the secret is never an argument");
  assert.ok(calls.some((c) => c.args[0] === "-i" && c.input.includes(secret)), "it goes on standard input");
  assert.ok(calls.every((c) => c.cmd === "/usr/bin/security"));
  // The command's form, which tools/test/devkey-keychain.sh runs against a real keychain on a test VM.
  assert.match(calls.find((c) => c.args[0] === "-i").input, /^add-generic-password -U -s "Motion Magic dev key" -a motionmagic-dev-key-pending -j "fp=[0-9a-f]{16}" -l "Motion Magic dev key" -w "[A-Za-z0-9+/=]+"\n$/);
  const sh = join(sdk, "..", "tools", "test", "devkey-keychain.sh");
  if (existsSync(sh)) assert.ok(readFileSync(sh, "utf8").includes('add-generic-password -U -s \\"$svc\\" -a $1 -j \\"fp=$fp\\" -l \\"$svc\\" -w \\"$secret\\"'), "devkey-keychain.sh sends another form");
  assert.deepEqual(kc.info({ pending: true }), { present: true, fingerprint: fp });
  assert.equal(promotePending(kc), fp);
  assert.equal(kc.info({ pending: true }).present, false);
  assert.ok(kc.read().equals(der));
  kc.remove();
  assert.equal(kc.read(), null);
  // A locked keychain says so in plain words.
  const locked = macKeychain({ exec: () => { throw Object.assign(new Error("x"), { status: 36, stderr: "security: SecKeychainSearchCopyNext: User interaction is not allowed." }); } });
  assert.throws(() => locked.read(), /login keychain is locked/);
  assert.equal(PENDING_ACCOUNT, `${CUSTODY.keychainAccount}-pending`);
});

await test("install finds Motion Magic Desktop, says which copy, and offers a key's trust first", async () => {
  const home = mkdtempSync(join(tmp, "install-home-"));
  const plists = {
    "/Applications/Motion Magic Desktop.app": { CFBundleIdentifier: "com.sieveme.motionmagic", CFBundleShortVersionString: "0.3.0", MMRelease: true },
    "/Users/x/build/Motion Magic Desktop.app": { CFBundleIdentifier: "com.sieveme.motionmagic", CFBundleShortVersionString: "0.4.0" },
    "/Users/x/old/Motion Magic Desktop.app": { CFBundleIdentifier: "com.sieveme.motionmagic", CFBundleShortVersionString: "0.2.0", MMRelease: true, MMBeta: true },
    "/Applications/Motion Magic.app": { CFBundleIdentifier: "com.sieveme.motionmagic.appstore", CFBundleShortVersionString: "0.3.0" },
  };
  const world = (spotlight, store = []) => {
    const lines = [], opened = [];
    const deps = {
      home, platform: "darwin", out: (l) => lines.push(l), opened, lines, isTTY: false, now: () => new Date(),
      open: (t, app) => opened.push({ t, app }), sleep: async () => {}, exists: (p) => Object.hasOwn(plists, p) && spotlight.includes(p),
      mtime: (p) => (p.includes("old") ? 1 : 2),
      run: (cmd, args) => {
        if (cmd === "mdfind") return (args[0].includes("appstore") ? store : spotlight.filter((p) => !p.endsWith("Magic.app"))).join("\n");
        if (cmd === "plutil") { const app = args.at(-1).replace("/Contents/Info.plist", ""); if (!plists[app]) throw new Error("no plist"); return JSON.stringify(plists[app]); }
        throw new Error(cmd);
      },
    };
    return deps;
  };
  // Several copies: /Applications first, said aloud with its flavor.
  let d = world(Object.keys(plists));
  let found = findDesktopApps(d);
  assert.deepEqual(found.apps.map((a) => a.flavor).sort(), ["local build", "public release", "tester build"]);
  assert.equal(chooseApp(d, found).path, "/Applications/Motion Magic Desktop.app");
  assert.match(d.lines[0], /Using Motion Magic Desktop 0\.3\.0 \(public release\) at \/Applications\/Motion Magic Desktop\.app; pick another with --app/);
  // Elsewhere, the newest.
  d = world(["/Users/x/build/Motion Magic Desktop.app", "/Users/x/old/Motion Magic Desktop.app"]);
  assert.equal(chooseApp(d, findDesktopApps(d)).flavor, "local build");
  // None, or only the store edition: plain words, no stack.
  d = world([]);
  assert.throws(() => chooseApp(d, findDesktopApps(d)), /isn't installed\. Get it at https:\/\/motionmagicdesktop\.com, or point to a copy with --app/);
  d = world([], ["/Applications/Motion Magic.app"]);
  assert.throws(() => chooseApp(d, findDesktopApps(d)), /Mac App Store edition can't add scenes/);
  d = world(Object.keys(plists));
  assert.throws(() => findDesktopApps(d, { given: "/Applications/Motion Magic.app" }), /Mac App Store edition/);
  assert.equal(findDesktopApps(d, { given: "/Users/x/build/Motion Magic Desktop.app" }).apps[0].flavor, "local build");
  // A public release takes no unsigned scene.
  const bundle = makeBundle(bundleFiles());
  await assert.rejects(installScene(d, "/x/a.mmscene", { errors: [], signed: false, bundle }), /public release adds only signed scenes/);
  // A dev-signed scene whose key this Mac doesn't trust: the trust link first, then the scene once trusted.
  const { privateKey } = generateKeyPairSync("ed25519");
  const cert = devCert({ issued: secondsOf(new Date()), key: publicRawOf(privateKey) });
  const signed = signBundleV3(bundle, privateKey, cert);
  const v = verifyBundle(signed, {}, { devCAs: {} });
  d = world(["/Users/x/build/Motion Magic Desktop.app"]);
  d.sleep = async () => {
    mkdirSync(CUSTODY.trusted(home), { recursive: true });
    writeFileSync(join(CUSTODY.trusted(home), `${v.devSigned.fingerprint}.mmdevkey`), cert + "\n");
  };
  await installScene(d, "/x/a.mmscene", { ...v, bundle: signed });
  assert.deepEqual(d.opened.map((o) => o.t), [`motionmagic://devkey/${cert}`, "/x/a.mmscene"]);
  assert.ok(d.opened.every((o) => o.app === "/Users/x/build/Motion Magic Desktop.app"));
  // Through the CLI: a copy that isn't the app is plain words and exit 1, never a stack.
  if (process.platform === "darwin") {
    const dir = mkdtempSync(join(tmp, "install-cli-"));
    const f = join(dir, "a.mmscene");
    // Unsigned: the pinned CAs refuse the blank certificate before --app is looked at.
    writeFileSync(f, JSON.stringify(bundle));
    const cliRun = (args) => { const x = spawnSync(process.execPath, [cli, ...args], { encoding: "utf8", timeout: 20000 }); return { status: x.status, out: `${x.stdout}${x.stderr}` }; };
    const r = cliRun(["install", f, "--app", join(dir, "Nope.app")]);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /isn't a copy of Motion Magic Desktop/);
    assert.ok(!/\n\s+at /.test(r.out), r.out);
    const bad = cliRun(["dev-key", "new", "--host", "http://example.com"]);
    assert.equal(bad.status, 1, bad.out);
    assert.match(bad.out, /must be an https:\/\/ address/);
    assert.ok(!/\n\s+at /.test(bad.out), bad.out);
  }
});

await test("the app's checks and the SDK's mirror haven't drifted (ScenePackages, SceneLibrary, DevKeys)", () => {
  const shared = join(sdk, "..", "mac", "Sources", "Shared");
  if (!existsSync(shared)) skip(OUTSIDE);
  const swift = (f) => readFileSync(join(shared, f), "utf8");
  const pk = swift("ScenePackages.swift"), lib = swift("SceneLibrary.swift"), dk = swift("DevKeys.swift");
  const find = (src, file, name, re) => { const m = src.match(re); assert.ok(m, `can't find ${name} in ${file}; update this test with the Swift`); return m; };
  const num = (s) => Number(s.replace(/_/g, ""));
  // Limits.
  const t = find(pk, "ScenePackages.swift", "maxText", /static let maxText = (\d+), maxThemeName = (\d+)/);
  assert.equal(num(t[1]), APP_BOUNDS.text, "maxText");
  assert.equal(num(t[2]), APP_BOUNDS.themeName, "maxThemeName");
  assert.equal(Number(find(pk, "ScenePackages.swift", "maxParam", /static let maxParam = ([\de.]+)/)[1]), APP_BOUNDS.number, "maxParam");
  assert.equal(num(find(lib, "SceneLibrary.swift", "maxPeriod", /static let maxPeriod = ([\d_.]+)/)[1]), APP_BOUNDS.period[1], "maxPeriod");
  find(pk, "ScenePackages.swift", "the period check", /n >= 1, n <= SceneLibrary\.maxPeriod/);
  assert.equal(Number(find(pk, "ScenePackages.swift", "the params cap", /guard params\.count <= (\d+)/)[1]), APP_BOUNDS.params, "params");
  assert.equal(Number(find(pk, "ScenePackages.swift", "the when cap", /numbers\(\$0\.value, max: (\d+)\)/)[1]), APP_BOUNDS.when, "when");
  assert.equal(num(find(pk, "ScenePackages.swift", "maxBytes", /static let maxBytes = (\d+) \* 1024 \* 1024/)[1]) * 1024 * 1024, MAX_BYTES, "maxBytes");
  assert.equal(Number(find(pk, "ScenePackages.swift", "the Metal cap", /msl\.count <= (\d+) \* 1024/)[1]) * 1024, MAX_METAL, "the Metal cap");
  find(pk, "ScenePackages.swift", "the shader cap", /frag\.utf8\.count <= 256 \* 1024/);
  const grantable = find(pk, "ScenePackages.swift", "grantable", /static let grantable: Set<String> = \[([^\]]*)\]/);
  assert.deepEqual([...grantable[1].matchAll(/"([^"]*)"/g)].map((x) => x[1]).sort(), [...GRANTABLE].sort(), "grantable");
  // Refusals: every reason the app gives for an added scene, said by the SDK too or listed here with why it never is.
  // Interpolations and numbers both become {}: a limit is held by the limits above, the words here.
  const norm = (s) => s.replace(/\\\((?:[^()]|\([^()]*\))*\)/g, "{}").replace(/\\"/g, '"').replace(/\d+/g, "{}");
  const reasons = [...pk.matchAll(/String\(localized: "((?:[^"\\]|\\.)*)"[^)]*?comment: "Why a scene file can't be added/g)].map((m) => norm(m[1]));
  assert.ok(reasons.length > 40, `found ${reasons.length} refusals in ScenePackages.swift; update this test with the Swift`);
  const sdkText = ["app.mjs", "bundle.mjs", "devkey.mjs"].map((f) => readFileSync(join(sdk, "lib", f), "utf8")).join("\n");
  const sdkNorm = sdkText.replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, "{}").replace(/\d+/g, "{}");
  // The SDK never says these, each for its reason.
  const APP_ONLY = [
    // The file on disk, its size and its JSON: mm-scene's readBundleFile and verifyBundle word these their own way.
    /^it isn't a file$/, /^it is larger than \{\} MB$/, /^it isn't a Motion Magic scene/, /^it holds an unexpected file/, /doesn't match its checksum/, /^its file list doesn't match/,
    // Whom this build trusts: the marketplace's keys and this Mac's dev keys are the app's alone.
    /(isn't signed by|isn't from) the Motion Magic marketplace/,
    // The marketplace's revoked-scenes list ships with the app (SceneRevoked): a maker's own bundle is never on it.
    /^This scene was withdrawn from the Motion Magic marketplace\.$/,
    // What is installed already on this Mac, its file's name there, and asking the person.
    /would replace/, /is already installed/, /^the copy installed now has a dev key signature/, /is installed, and this one isn't newer/, /^its file name doesn't match its id/, /needs your OK/,
  ];
  const missing = reasons.filter((r) => !sdkNorm.includes(r) && !APP_ONLY.some((re) => re.test(r)));
  assert.deepEqual(missing, [], "refusals the app gives that the SDK doesn't: add them to lib/app.mjs, or to APP_ONLY with why");
  // And the other way: every reason lib/app.mjs gives is one of the app's (bar the few it builds from parts).
  const appMjs = readFileSync(join(sdk, "lib", "app.mjs"), "utf8");
  const said = [...appMjs.matchAll(/return (?:"((?:[^"\\]|\\.)*)"|`((?:[^`\\]|\\.)*)`)/g)].map((m) => (m[1] ?? m[2]).replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, "{}").replace(/\d+/g, "{}").replace(/\\"/g, '"'));
  assert.ok(said.length > 20, `found ${said.length} reasons in lib/app.mjs; update this test`);
  const swiftSaid = new Set(reasons);
  const allSwift = norm(pk + swift("SceneLibrary.swift"));
  const strays = said.filter((x) => x.length > 12 && !swiftSaid.has(x) && !allSwift.includes(x) && !/^\{\}/.test(x));
  assert.deepEqual(strays, [], "lib/app.mjs says what the app doesn't: use the app's words");
  // Dev keys.
  const dks = (name) => find(dk, "DevKeys.swift", name, new RegExp(`static let ${name} = "([^"]*)"`))[1].replace(/\\n/g, "\n");
  assert.equal(dks("signedPrefix"), SIGNED_PREFIX);
  assert.equal(dks("linkPrefix"), LINK_PREFIX);
  assert.equal(dks("textPrefix"), TEXT_PREFIX);
  assert.equal(dks("fileExtension"), FILE_EXTENSION);
  assert.equal(Number(find(dk, "DevKeys.swift", "epoch", /static let epoch = Date\(timeIntervalSince1970: ([\d_]+)\)/)[1].replace(/_/g, "")) * 1000, EPOCH_MS);
  const sizes = find(dk, "DevKeys.swift", "the sizes", /static let headerBytes = (\d+), signatureBytes = (\d+), maxNameBytes = (\d+)/);
  assert.deepEqual(sizes.slice(1).map(Number), [HEADER_BYTES, SIGNATURE_BYTES, MAX_NAME_BYTES]);
  assert.equal(Number(find(dk, "DevKeys.swift", "windowHours", /static let windowHours = ([\d.]+)/)[1]), WINDOW_HOURS);
  for (const [name, i] of [["testCA", 0], ["productionCA", 1]]) {
    const m = find(dk, "DevKeys.swift", name, new RegExp(`static let ${name}: String\\? = (nil|"[^"]*")`));
    assert.equal(m[1] === "nil" ? null : m[1].slice(1, -1), DEV_CAS[i], `${name}: copy it into lib/devkey.mjs DEV_CAS`);
  }
  for (const [k, text] of Object.entries(V3_REFUSALS)) {
    const m = find(dk, "DevKeys.swift", `Refusal.${k}`, new RegExp(`case \\.${k}:\\s*return String\\(localized: "([^"]*)"`));
    assert.equal(m[1], text, `DevKeys.Refusal.${k}`);
  }
});

await test("one home: no lib module but catalog.mjs defines a definition limit or pattern", () => {
  const NAMES = /\b(?:const|let)\s+(ID_RE|KEY_RE|HEX_RE|MAX_FRAG|MAX_METAL|PALETTE_ROLES|LOOK_KEYS|PARAM_FLAGS|DECLARED_TAGS|RESERVED_KEYS|GRID_KEYS|ADAPTIVE_GAP_MS)\s*=/;
  // The literal forms a copy would take: the hex and id patterns, the shader cap, and an inline audio-name list.
  const LITERALS = [["the hex pattern", "/^#[0-9a-fA-F]{6}$/"], ["the id pattern", "^[a-z][a-z0-9]*(-[a-z0-9]+)*$"], ["the shader cap", "256 * 1024"],
    ["the shader cap", "256 << 10"], ["the audio names", "u_level|u_bass"]];
  const copies = [];
  for (const f of readdirSync(join(sdk, "lib")).filter((f) => f.endsWith(".mjs") && f !== "catalog.mjs")) {
    const src = readFileSync(join(sdk, "lib", f), "utf8");
    const m = src.match(NAMES);
    if (m) copies.push(`lib/${f} defines ${m[1]}`);
    for (const [what, lit] of LITERALS) if (src.includes(lit)) copies.push(`lib/${f} spells out ${what} (${lit})`);
  }
  assert.deepEqual(copies, [], "import these from lib/catalog.mjs instead");
});

await test("the Random palette fixture is what lib/palette.mjs gives", () => {
  const committed = JSON.parse(readFileSync(join(sdk, "test", "fixtures", "random-palette.json"), "utf8"));
  assert.deepEqual(committed, randomPaletteFixture(), "test/fixtures/random-palette.json: run node test/vendor.mjs (mac/Tests/PaletteChecks.swift reads it)");
  assert.ok(committed.cases.length >= 14, `${committed.cases.length} cases`);
  assert.ok(committed.cases.some((c) => c.base + Math.min(...HARMONIES[c.harmony][1]) < 0), "a case whose hues wrap past 0");
});

await test("the definition's limits and mirrored lists haven't drifted from the app", () => {
  const root = join(sdk, ".."), shared = join(root, "mac", "Sources", "Shared");
  if (!existsSync(shared)) skip(OUTSIDE);
  const read = (f) => readFileSync(join(root, f), "utf8");
  const PK = "ScenePackages.swift", LIB = "SceneLibrary.swift", SET = "Settings.swift", MR = "MetalRenderer.swift", LF = "LiveFeeds.swift", RP = "SettingsUI/RandomPalette.swift";
  const src = Object.fromEntries([PK, LIB, SET, MR, LF, RP].map((f) => [f, read(join("mac", "Sources", "Shared", f))]));
  const find = (file, name, re) => { const m = src[file].match(re); assert.ok(m, `can't find ${name} in ${file}; update this test with the Swift`); return m; };
  const strings = (s) => [...s.matchAll(/"([^"]*)"/g)].map((x) => x[1]);
  const list = (file, name, re) => strings(find(file, name, re)[1]);
  const same = (got, want, name) => assert.deepEqual(got, want, `${name}: the app's against the SDK's`);
  const sorted = (a) => [...a].sort();
  // ScenePackages: the caps, the look range and the patterns.
  same(Number(find(PK, "the themes cap", /guard themes\.count <= (\d+) else/)[1]), APP_BOUNDS.themes, "the themes cap");
  const tags = find(PK, "the tags cap", /list\.count <= (\d+), list\.allSatisfy\(\{ \$0 is String && text\(\$0, max: (\d+)\) \}\)/);
  same(Number(tags[1]), APP_BOUNDS.tags, "the tags cap");
  same(Number(tags[2]), APP_BOUNDS.tag, "the tag length");
  same(Number(find(PK, "the options cap", /options\.count <= (\d+) else/)[1]), APP_BOUNDS.options, "the options cap");
  const look = find(PK, "the look range", /AmbientSettings\.lookDefaults\[key\] != nil && \(([\d.]+) \.\.\. ([\d.]+)\)\.contains\(n\)/);
  same([Number(look[1]), Number(look[2])], APP_BOUNDS.look, "the look range");
  for (const [name, re] of [["idPattern", ID_RE], ["keyPattern", KEY_RE], ["hexPattern", HEX_RE]])
    same(find(PK, name, new RegExp(`static let ${name} = try\\? NSRegularExpression\\(pattern: #"([^"]*)"#\\)`))[1], re.source, name);
  // SceneLibrary: the roles, the reserved names, presets, minDetail and the adaptive gap.
  same(list(LIB, "paletteRoles", /static let paletteRoles = \[([^\]]*)\]/), PALETTE_ROLES, "SceneDef.paletteRoles");
  same(sorted(list(LIB, "reserved", /static let reserved: Set<String> = \[([^\]]*)\]/)), sorted(RESERVED_KEYS), "SceneLibrary.reserved");
  same(sorted(list(LIB, "gridReserved", /static let gridReserved: Set<String> = \[([^\]]*)\]/)), sorted(GRID_KEYS), "SceneLibrary.gridReserved");
  same(Number(find(LIB, "the presets cap", /return ScenePreset\(id: pid[\s\S]{0,120}?\}\.prefix\((\d+)\)/)[1]), APP_BOUNDS.presets, "the presets cap");
  const md = find(LIB, "the minDetail clamp", /minDetail: min\(1, max\(([\d.]+), \(d\["minDetail"\] as\? NSNumber\)\?\.doubleValue \?\? ([\d.]+)\)\)/);
  same(Number(md[1]), APP_BOUNDS.minDetail.clamp, "the minDetail clamp");
  same(Number(md[2]), APP_BOUNDS.minDetail.default, "the minDetail default");
  const gap = find(LIB, "adaptiveGapMs", /static let adaptiveGapMs: ClosedRange<Double> = ([\d.]+) \.\.\. ([\d.]+)/);
  same([Number(gap[1]), Number(gap[2])], ADAPTIVE_GAP_MS, "adaptiveGapMs");
  // Settings: the look's keys and the brand palette, and web/runtime.js's copy of it.
  same(sorted([...find(SET, "lookDefaults", /static let lookDefaults: \[String: Double\] = \[([^\]]*)\]/)[1].matchAll(/"(\w+)":/g)].map((x) => x[1])), sorted(LOOK_KEYS), "AmbientSettings.lookDefaults' keys");
  const pairs = (s) => Object.fromEntries([...s.matchAll(/"?(\w+)"?: "(#[0-9a-fA-F]{6})"/g)].map((x) => [x[1], x[2]]));
  same(pairs(find(SET, "brand", /static let brand: \[String: String\] = \[([^\]]*)\]/)[1]), BRAND, "AmbientSettings.brand");
  const runtime = read(join("web", "runtime.js")).match(/const BRAND = \{([^}]*)\};/);
  assert.ok(runtime, "can't find BRAND in web/runtime.js; update this test");
  same(pairs(runtime[1]), BRAND, "web/runtime.js BRAND");
  // MetalRenderer: the uniform block's cap, the layout's lists and the crossfade's shares.
  same(Number(find(MR, "SceneLayout.maxSize", /static let maxSize = (\d+)\n\s*static let widths/)[1]), APP_BOUNDS.uniformBlock, "SceneLayout.maxSize");
  same(Object.fromEntries([...find(MR, "SceneLayout.widths", /static let widths = \[([^\]]*)\]/)[1].matchAll(/"(\w+)": (\d+)/g)].map((x) => [x[1], Number(x[2])])),
    Object.fromEntries(SCENE_LAYOUT.widths), "SceneLayout.widths");
  for (const k of ["house", "music", "stereo", "grid"])
    same(sorted(list(MR, `SceneLayout.${k}`, new RegExp(`static let ${k}: Set<String> = \\[([^\\]]*)\\]`))), sorted(SCENE_LAYOUT[k]), `SceneLayout.${k}`);
  same(Number(find(MR, "the crossfade's shares", /put\("u_\\\(k\)Mix", m\.prefix\((\d+)\)/)[1]), APP_BOUNDS.crossfadeOptions, "the crossfade options (u_<key>Mix)");
  // LiveFeeds: every feed the app computes is one the SDK lists, and the ones it lists beyond those are the app's own note.
  const weather = list(LF, "Feeds.weather", /static let weather = \[([^\]]*)\]/).map((k) => `weather.${k}`);
  const sun = find(LF, "Feeds.sun", /static let sun = "([^"]*)"/)[1];
  const clock = find(LF, "Feeds.sunHour", /static let sunHour = "([^"]*)", sunLatitude = "([^"]*)"/).slice(1, 3);
  const appFeeds = [...weather, sun, ...clock];
  find(LF, "Feeds.all", /static let all = placed\.union\(clock\)/);
  same(appFeeds.filter((f) => !Object.hasOwn(FEEDS, f)), [], "feeds the app computes that the SDK doesn't list");
  const more = find(LF, "the SDK's other feeds", /The SDK lists more \(([^)]*)\)/)[1].split(/,\s*/);
  same(sorted(Object.keys(FEEDS).filter((f) => !appFeeds.includes(f))), sorted(more), "the feeds the SDK lists beyond Feeds.all");
  // RandomPalette: its roles, harmonies and ranges (the fixture holds what they give, mac/Tests/PaletteChecks.swift).
  same(list(RP, "RandomPalette.roles", /static let roles = \[([^\]]*)\]/), PALETTE_ROLES, "RandomPalette.roles");
  const harmonies = find(RP, "RandomPalette.harmonies", /harmonies: \[\(name: String, offsets: \[Double\]\)\] = \[([\s\S]*?)\n\s*\]/)[1];
  same([...harmonies.matchAll(/\("([^"]+)", \[([-\d, ]+)\]\)/g)].map((x) => [x[1], x[2].split(/,\s*/).map(Number)]), HARMONIES, "RandomPalette.harmonies");
  const R = "([\\d.]+) \\.\\.\\. ([\\d.]+)";
  const rows = [...src[RP].matchAll(new RegExp(`\\(${R}, ${R}, ${R}, ${R}\\), // (\\w+)`, "g"))];
  same(rows.map((x) => x[9]), PALETTE_ROLES, "RandomPalette.ranges' roles");
  for (const x of rows) {
    const n = x.slice(1, 9).map(Number), role = x[9];
    same([[n[0], n[1]], [n[2], n[3]]], RANDOM_RANGES.normal[role], `RandomPalette.ranges, ${role}`);
    same([[n[4], n[5]], [n[6], n[7]]], RANDOM_RANGES.mono[role], `RandomPalette.ranges, ${role} (one hue)`);
  }
  // Remix: ground and raised take two of the three darkest (lib/palette.mjs remix).
  find(RP, "darkest's three", /roles\.sorted \{ luminance\(palette\[\$0\]\) < luminance\(palette\[\$1\]\) \}\.prefix\(3\)/);
  find(RP, "remix's two", /let back = Array\(dark\.shuffled\(using: &g\)\.prefix\(2\)\)/);
});

/**
 * The real keychain, on a test VM only (create-keychain changes the keychain search list): a throwaway keychain file
 * named by MM_SCENE_KEYCHAIN, the CLI's own dev-key new and wait against the stand-in issuer, and status after.
 */
await test("dev keys: the Mac keychain round trip, through the CLI (test VMs: MM_SCENE_KEYCHAIN_TEST=1)", async () => {
  // The VMs have no Node: tools/test/devkey-keychain.sh runs the same security commands there. This runs where Node is.
  if (process.env.MM_SCENE_KEYCHAIN_TEST !== "1") skip("MM_SCENE_KEYCHAIN_TEST=1, on a throwaway Mac only; tools/test/devkey-keychain.sh covers the keychain on a test VM");
  if (process.platform !== "darwin") skip("not on a Mac");
  const dir = mkdtempSync(join(tmp, "kc-"));
  const kc = join(dir, "mm-scene-test.keychain-db"), home = join(dir, "home");
  mkdirSync(home);
  const pass = randomBytes(12).toString("hex");
  execFileSync("/usr/bin/security", ["create-keychain", "-p", pass, kc]);
  const issuer = await startStandIn();
  try {
    execFileSync("/usr/bin/security", ["unlock-keychain", "-p", pass, kc]);
    execFileSync("/usr/bin/security", ["set-keychain-settings", kc]);
    const env = { ...process.env, HOME: home, MM_SCENE_KEYCHAIN: kc };
    const run = (args) => new Promise((ok) => {
      const p = spawn(process.execPath, [cli, ...args], { env, stdio: ["ignore", "pipe", "pipe"] });
      let out = "";
      p.stdout.on("data", (c) => { out += c; }); p.stderr.on("data", (c) => { out += c; });
      p.on("exit", (status) => ok({ status, out }));
    });
    let r = await run(["dev-key", "new", "--host", issuer.url, "--no-open", "--no-wait", "--name", "VM Tester"]);
    assert.equal(r.status, 0, r.out);
    issuer.approve(issuer.pending());
    r = await run(["dev-key", "wait"]);
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /certified for VM Tester/);
    r = await run(["dev-key", "status", "--json"]);
    const s = JSON.parse(r.out);
    assert.equal(s.key, "in the keychain");
    assert.equal(s.matches, true);
    // The secret is in the throwaway keychain only.
    const secret = execFileSync("/usr/bin/security", ["find-generic-password", "-s", CUSTODY.keychainService, "-a", CUSTODY.keychainAccount, "-w", kc], { encoding: "utf8" }).trim();
    assert.ok(secret.length > 40 && !allText(home).includes(secret));
    r = await run(["dev-key", "revoke", "--yes", "--host", issuer.url]);
    assert.equal(r.status, 0, r.out);
    assert.throws(() => execFileSync("/usr/bin/security", ["find-generic-password", "-s", CUSTODY.keychainService, "-a", CUSTODY.keychainAccount, kc], { stdio: "ignore" }));
  } finally {
    await issuer.close();
    try { execFileSync("/usr/bin/security", ["delete-keychain", kc], { stdio: "ignore" }); } catch {}
  }
});

await test("the contribution addresses are the same in every guide and the server", () => {
  const docs = ["README.md", "CONTRIBUTING.md", "docs/getting-started.md", "docs/submitting.md", "docs/dev-keys.md", "starter/CLAUDE.md", "starter/README.md", "starter/LICENSE"];
  const all = docs.map((f) => readFileSync(join(sdk, f), "utf8")).join("\n") + ["server.mjs", "tools.mjs"].map((f) => readFileSync(join(sdk, "mcp", f), "utf8")).join("\n");
  for (const url of all.match(/https:\/\/sieveme\.com\/motion-magic\/scenes\/[a-z]+/g) ?? []) {
    assert.ok([CONTRIBUTING.submit, CONTRIBUTING.commercial, CONTRIBUTING.terms].includes(url), url);
  }
  assert.ok(readFileSync(join(sdk, "docs", "submitting.md"), "utf8").includes(CONTRIBUTING.submit));
  assert.ok(readFileSync(join(sdk, "docs", "submitting.md"), "utf8").includes(CONTRIBUTING.terms));
  assert.ok(readFileSync(join(sdk, "docs", "getting-started.md"), "utf8").includes(CONTRIBUTING.allowUnsigned));
});

await test("the MCP server guides dev keys and contributing: tool, resources, prompts, instructions", async () => {
  const home = join(tmp, "mcp-home");
  mkdirSync(home, { recursive: true });
  const mcp = spawn(process.execPath, [join(sdk, "mcp", "server.mjs")], { stdio: ["pipe", "pipe", "ignore"], cwd: tmp, env: { ...process.env, HOME: home } });
  const waiting = new Map();
  createInterface({ input: mcp.stdout }).on("line", (l) => { let m; try { m = JSON.parse(l); } catch { return; } waiting.get(m?.id)?.(m); });
  let id = 0;
  const call = (method, params) => new Promise((ok) => {
    const i = ++id, timer = setTimeout(() => ok({ late: true }), 20000);
    waiting.set(i, (m) => { clearTimeout(timer); waiting.delete(i); ok(m); });
    mcp.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: i, method, params }) + "\n");
  });
  const exited = new Promise((ok) => mcp.on("exit", ok));
  try {
    const init = (await call("initialize", {})).result;
    assert.deepEqual(Object.keys(init.capabilities).sort(), ["prompts", "resources", "tools"]);
    assert.ok(init.instructions.includes(CONTRIBUTING.submit));
    assert.ok(init.instructions.includes(notYetLine()), "the instructions carry what an added scene can't do yet");
    assert.match(init.instructions, /scene_dev_key/);
    // Static: no keychain query at session start, so no live Dev key line; the trigger stays.
    assert.doesNotMatch(init.instructions, /\nDev key: /);
    assert.match(init.instructions, /Call scene_dev_key about keys, signing or 'unsigned', and before packing for anyone else/);
    const tools = (await call("tools/list")).result.tools.map((t) => t.name);
    assert.ok(tools.includes("scene_dev_key"), tools.join());
    const status = (await call("tools/call", { name: "scene_dev_key", arguments: { dir: tmp } })).result;
    assert.notEqual(status.isError, true);
    assert.match(status.content[0].text, /Steps:\n {2}\[/);
    assert.match(status.content[0].text, /Rules:/);
    assert.equal(JSON.parse(status.content[1].text).cert, null);
    const uris = (await call("resources/list")).result.resources.map((r) => r.uri);
    assert.deepEqual(uris, ["mmscene://docs/getting-started", "mmscene://docs/scene-api", "mmscene://docs/dev-keys", "mmscene://docs/submitting",
      "mmscene://docs/standard", "mmscene://docs/api-2", "mmscene://docs/bundle", "mmscene://docs/built-in-only", "mmscene://docs/platforms", "mmscene://docs/stability", "mmscene://dev-key/status"]);
    const guide = (await call("resources/read", { uri: "mmscene://docs/dev-keys" })).result.contents[0];
    assert.match(guide.text, /^# Dev keys/);
    assert.ok(JSON.parse((await call("resources/read", { uri: "mmscene://dev-key/status" })).result.contents[0].text).steps.length);
    assert.equal((await call("resources/read", { uri: "mmscene://nope" })).error?.code, -32002);
    assert.deepEqual((await call("prompts/list")).result.prompts.map((p) => p.name), ["set-up-dev-key", "submit-for-review"]);
    const submit = (await call("prompts/get", { name: "submit-for-review" })).result.messages[0].content.text;
    assert.ok(submit.includes(CONTRIBUTING.submit) && /never my email/.test(submit) && /listing\.price to "free"/.test(submit));
    assert.match(submit, /ported from another site or person; if so, name the source and its license in credits/);
    assert.match((await call("prompts/get", { name: "set-up-dev-key" })).result.messages[0].content.text, /scene_dev_key/);
    const contract = (await call("tools/call", { name: "scene_contract", arguments: {} })).result.content[0].text;
    assert.match(contract, /# Dev keys: sign your scenes/);
  } finally { mcp.kill("SIGKILL"); await exited; }
});

/** The MCP server over stdio for the protocol tests: call(method, params) resolves to the whole answer (or { late }
 *  after `timeout` ms), and its promise carries the request's id; lines holds every stdout line. The third argument:
 *  notes (every notification the server sent, with the time it came), note(method, params) to send one, and the
 *  process. respond(request) answers the server's own requests (roots/list); without it they go unanswered. */
async function mcpSession(fn, { command = process.execPath, args = [join(sdk, "mcp", "server.mjs")], cwd, respond, timeout = 20000 } = {}) {
  const mcp = spawn(command, args, { stdio: ["pipe", "pipe", "ignore"], cwd });
  const waiting = new Map(), lines = [], notes = [];
  let id = 0;
  createInterface({ input: mcp.stdout }).on("line", (l) => {
    lines.push(l);
    let m; try { m = JSON.parse(l); } catch { return; }
    if (m?.method && m.id !== undefined) { const result = respond?.(m); if (result !== undefined) mcp.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: m.id, result }) + "\n"); return; }
    if (m?.method) return notes.push({ ...m, at: Date.now() });
    waiting.get(m?.id)?.(m);
  });
  const call = (method, params) => {
    const i = ++id;
    const p = new Promise((ok) => {
      const timer = setTimeout(() => ok({ late: true }), timeout);
      waiting.set(i, (m) => { clearTimeout(timer); waiting.delete(i); ok({ ...m, at: Date.now() }); });
      mcp.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: i, method, params }) + "\n");
    });
    p.id = i;
    return p;
  };
  const note = (method, params) => mcp.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, ...(params ? { params } : {}) }) + "\n");
  const exited = new Promise((ok) => mcp.on("exit", ok));
  try { return await fn(call, lines, { notes, note, mcp, exited }); } finally { mcp.kill("SIGKILL"); await exited; }
}
/** Every process under pid, from one ps listing. */
function processTree(pid) {
  const rows = execFileSync("ps", ["-A", "-o", "pid=,ppid="], { encoding: "utf8" }).trim().split("\n").map((r) => r.trim().split(/\s+/).map(Number));
  const out = [], todo = [pid];
  while (todo.length) { const p = todo.pop(); for (const [c, pp] of rows) if (pp === p) { out.push(c); todo.push(c); } }
  return out;
}
const isAlive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
/** Waits until test() holds, checking every 50 ms, up to ms; resolves to whether it did. */
async function until(test, ms) { const end = Date.now() + ms; while (Date.now() < end) { if (test()) return true; await sleep(50); } return test(); }
/** The progress messages for one token, with their counters. */
const progressOf = (notes, token) => notes.filter((m) => m.method === "notifications/progress" && m.params.progressToken === token);
/** A step's name from a progress message, "<step> (<n> s)". */
const stepOf = (m) => m.params.message.replace(/ \(\d+ s\)$/, "");
const MCP_SUPPORTED = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const MCP_READ_ONLY = ["scene_catalog", "scene_check", "scene_contract", "scene_dev_key", "scene_still"];

await test("the MCP server negotiates its protocol version and calls itself mm-scene", async () => {
  await mcpSession(async (call, lines) => {
    for (const v of MCP_SUPPORTED) assert.equal((await call("initialize", { protocolVersion: v })).result.protocolVersion, v);
    // Never the echo: a version it doesn't know, or none, gets the newest it speaks.
    for (const params of [{ protocolVersion: "1999-01-01" }, {}, { protocolVersion: 20251125 }]) {
      const init = (await call("initialize", params)).result;
      assert.equal(init.protocolVersion, MCP_SUPPORTED[0], JSON.stringify(params));
      assert.deepEqual(init.serverInfo.name, "mm-scene");
    }
    // A request naming its revision in _meta: one it speaks is served, another is -32022 with the list.
    const meta = (v) => ({ _meta: { "io.modelcontextprotocol/protocolVersion": v } });
    assert.deepEqual((await call("ping", meta("2025-06-18"))).result, {});
    const refused = await call("tools/list", meta("2026-07-28"));
    assert.equal(refused.error?.code, -32022, JSON.stringify(refused));
    assert.deepEqual(refused.error.data, { supported: MCP_SUPPORTED, requested: "2026-07-28" });
    for (const l of lines) assert.doesNotThrow(() => JSON.parse(l), l);
  });
  // The starter's .mcp.json names it mm-scene; a folder whose .mcp.json still says motionmagic-scene starts the same server.
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(sdk, "starter", ".mcp.json"), "utf8")).mcpServers), ["mm-scene"]);
  const old = { mcpServers: { "motionmagic-scene": { command: process.execPath, args: [join(sdk, "mcp", "server.mjs")] } } }.mcpServers["motionmagic-scene"];
  await mcpSession(async (call) => {
    assert.equal((await call("initialize", { protocolVersion: "2025-06-18" })).result.serverInfo.name, "mm-scene");
    assert.ok((await call("tools/list")).result.tools.length);
  }, old);
});

await test("the MCP server's tools: titles, annotations, closed schemas the validator knows", async () => {
  const { validate } = await import("../lib/jsonschema.mjs");
  await mcpSession(async (call) => {
    await call("initialize", { protocolVersion: "2025-11-25" });
    const tools = (await call("tools/list")).result.tools;
    // The scaffold's allowlist comes from this set, so it is exactly these five.
    assert.deepEqual(tools.filter((t) => t.annotations?.readOnlyHint === true).map((t) => t.name).sort(), MCP_READ_ONLY);
    for (const t of tools) {
      assert.ok(t.title && t.title === t.annotations.title, t.name);
      assert.equal(t.annotations.openWorldHint, false, t.name);
      if (!t.annotations.readOnlyHint) assert.equal(t.annotations.destructiveHint, false, t.name);
      assert.equal(t.inputSchema.additionalProperties, false, t.name);
      assert.doesNotThrow(() => validate(t.inputSchema, {}), t.name);
    }
    assert.equal(tools.find((t) => t.name === "scene_new").annotations.idempotentHint, false);
  });
  // An unknown keyword throws, naming who validates.
  assert.throws(() => validate({ type: "object", propertyNames: {} }, {}, { name: "tester" }), /keyword "propertyNames" isn't one tester knows/);
  assert.throws(() => validate({ nope: 1 }, {}), /isn't one jsonschema\.mjs knows/);
});

await test("the MCP server refuses a bad argument by name and says what the tool takes", async () => {
  await mcpSession(async (call) => {
    await call("initialize", { protocolVersion: "2025-11-25" });
    const tool = async (name, args) => (await call("tools/call", { name, arguments: args })).result;
    const time = await tool("scene_still", { time: 5 });
    assert.equal(time.isError, true, JSON.stringify(time));
    assert.match(time.content[0].text, /^scene_still: "time" isn't an argument it takes\.\nIt takes: dir, times \(a list of at most 4\)/);
    for (const [name, args, said] of [
      ["scene_still", { times: [1, 2, 3, 4, 5] }, /times must hold at most 4 items/],
      ["scene_still", { times: ["5"] }, /times\/0 must be number/],
      ["scene_still", { width: 10 }, /width must be at least 320/],
      ["scene_still", { width: 5000 }, /width must be at most 3840/],
      ["scene_still", { params: { a: "high" } }, /params\/a must be number/],
      ["scene_preview", { port: 80 }, /port must be at least 1024/],
      ["scene_check", { only: ["x7"] }, /only\/0 doesn't match/],
      ["scene_new", {}, /"id" is required/],
      ["scene_contract", { dir: "." }, /"dir" isn't an argument it takes\.\nIt takes no arguments\./],
    ]) {
      const r = await tool(name, args);
      assert.equal(r.isError, true, `${name} ${JSON.stringify(args)}: ${JSON.stringify(r)}`);
      assert.match(r.content[0].text, said, `${name} ${JSON.stringify(args)}`);
    }
    // An unknown tool, or arguments that aren't an object, stay protocol errors.
    assert.equal((await call("tools/call", { name: "scene_nope", arguments: {} })).error?.code, -32602);
    assert.equal((await call("tools/call", { name: "scene_still", arguments: [5] })).error?.code, -32602);
    // A folder with no scene: the tool couldn't do its job.
    const empty = join(tmp, "mcp-no-scene");
    mkdirSync(empty, { recursive: true });
    assert.equal((await tool("scene_check", { dir: empty, draw: false })).isError, true);
    assert.equal((await tool("scene_check", { dir: join(tmp, "mcp-not-there"), draw: false })).isError, true);
  });
});

await test("the MCP server writes every reply whole before it exits when stdin closes", async () => {
  // Three contracts are far past a pipe's 65,536 bytes; stdin closes at once, while they are still being read.
  const { TOOLS } = await import("../mcp/tools.mjs");
  const contract = TOOLS.find((t) => t.name === "scene_contract").run().content[0].text;
  assert.ok(3 * Buffer.byteLength(contract) > 65536, String(contract.length));
  const call = (id) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name: "scene_contract", arguments: {} } });
  const r = spawnSync(process.execPath, [join(sdk, "mcp", "server.mjs")], {
    input: [{ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25" } }, call(2), call(3), call(4)].map((m) => JSON.stringify(m) + "\n").join(""),
    encoding: "utf8", timeout: 30000, maxBuffer: 1 << 26,
  });
  assert.equal(r.status, 0, r.stderr);
  const answers = r.stdout.trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(answers.map((m) => m.id).sort(), [1, 2, 3, 4]);
  for (const id of [2, 3, 4]) assert.equal(answers.find((m) => m.id === id).result.content[0].text, contract);
});

await test("the MCP lane runs drawing jobs one at a time, first in first out, and drops a canceled waiter", async () => {
  const { makeLane, Canceled } = await import("../mcp/lane.mjs");
  const lane = makeLane();
  const order = [], places = { b: [], c: [], d: [] };
  let release;
  const first = lane.run(() => new Promise((ok) => { order.push("a"); release = ok; }), { label: "scene_check" });
  const b = lane.run(() => { order.push("b"); }, { label: "scene_still", onPlace: (n, running) => places.b.push(`${n} ${running}`) });
  const ac = new AbortController();
  const c = lane.run(() => { order.push("c"); }, { signal: ac.signal, onPlace: (n) => places.c.push(n) });
  const d = lane.run(() => { order.push("d"); }, { onPlace: (n) => places.d.push(n) });
  assert.equal(lane.size, 4);
  ac.abort();
  await assert.rejects(c, Canceled);
  assert.deepEqual(places, { b: ["1 scene_check"], c: [2], d: [3, 2] }, "each waiter hears its place once, and again when it moves up");
  release();
  await Promise.all([first, b, d]);
  assert.deepEqual(order, ["a", "b", "d"]);
  assert.equal(lane.size, 0);
  // Aborted before it queues: refused at once. clear() drops every waiter.
  await assert.rejects(lane.run(() => {}, { signal: AbortSignal.abort() }), Canceled);
  let go;
  const busy = lane.run(() => new Promise((ok) => { go = ok; }));
  const dropped = lane.run(() => order.push("never"));
  lane.clear();
  await assert.rejects(dropped, Canceled);
  go();
  await busy;
  assert.ok(!order.includes("never"));
});

await test("the MCP server's instructions are static: no keychain query at session start", () => {
  const src = readFileSync(join(sdk, "mcp", "tools.mjs"), "utf8");
  const body = src.slice(src.indexOf("export function instructions()"), src.indexOf("\n}\n", src.indexOf("export function instructions()")));
  assert.ok(body.length > 100);
  assert.doesNotMatch(body, /devKeyStatus|devKeyLine|process\.cwd/);
});

/** A copy of the starter for the MCP folder tests. */
function mcpScene(name) {
  const dir = join(tmp, name);
  cpSync(join(sdk, "starter"), dir, { recursive: true });
  return dir;
}

await test("the MCP server takes its folder from the client's roots, else its cwd, and names it", async () => {
  const scene = mcpScene("mcp-roots"), other = mcpScene("mcp-roots-other");
  const check = (call) => call("tools/call", { name: "scene_check", arguments: { draw: false } });
  // (a) Started in /, the client declares roots and answers with the scene's folder (after a folder that isn't one).
  let roots = [`file://${tmp}`, pathToFileURL(scene).href];
  const asked = [];
  await mcpSession(async (call, lines, { note }) => {
    await call("initialize", { protocolVersion: "2025-11-25", capabilities: { roots: { listChanged: true } } });
    note("notifications/initialized");
    let r = (await check(call)).result;
    assert.notEqual(r.isError, true, JSON.stringify(r));
    assert.match(r.content[0].text, new RegExp(`\\nFolder: ${scene.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\(from the client's root\\)$`));
    assert.equal(JSON.parse(r.content[1].text).folder, scene);
    // (d) The roots change: the base moves.
    roots = [pathToFileURL(other).href];
    note("notifications/roots/list_changed");
    r = (await check(call)).result;
    assert.match(r.content[0].text, new RegExp(`Folder: ${other.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\(from the client's root\\)`));
    assert.equal(asked.length, 2);
    // The server's own requests carry ids of their own.
    assert.ok(asked.every((id) => /^mm-\d+$/.test(id)), asked.join());
  }, { cwd: "/", respond: (m) => { if (m.method === "roots/list") { asked.push(m.id); return { roots: roots.map((uri) => ({ uri })) }; } } });
  // (b) Roots declared, never answered: the cwd after 2 s.
  await mcpSession(async (call, lines, { note }) => {
    await call("initialize", { protocolVersion: "2025-11-25", capabilities: { roots: {} } });
    note("notifications/initialized");
    const t0 = Date.now();
    const r = (await check(call)).result;
    assert.ok(Date.now() - t0 >= 1900, `waited ${Date.now() - t0} ms for roots/list`);
    assert.equal(r.isError, true);
    assert.match(r.content[0].text, /^no scene\.js in \/\nFolder: \/ \(from the server's folder\)$/);
  }, { cwd: "/" });
  // (c) No roots capability: no roots/list at all, and the cwd at once.
  await mcpSession(async (call, lines, { note }) => {
    await call("initialize", { protocolVersion: "2025-11-25", capabilities: {} });
    note("notifications/initialized");
    const r = (await check(call)).result;
    assert.notEqual(r.isError, true, JSON.stringify(r));
    assert.match(r.content[0].text, /\(from the server's folder\)$/);
    assert.ok(!lines.some((l) => l.includes("roots/list")), "no roots/list sent");
  }, { cwd: scene });
});

await test("the MCP server, started in /, acts on an absolute dir and names it in every folder tool", async () => {
  const scene = mcpScene("mcp-abs");
  await mcpSession(async (call) => {
    await call("initialize", { protocolVersion: "2025-11-25" });
    const port = await new Promise((ok) => { const s = createServer().listen(0, () => { const p = s.address().port; s.close(() => ok(p)); }); });
    const tools = [["scene_check", { draw: false }], ...(metalToolsProblem() ? [] : [["scene_metal", {}]]), ["scene_dev_key", {}], ["scene_preview", { port }]];
    for (const [name, args] of tools) {
      const r = (await call("tools/call", { name, arguments: { dir: scene, ...args } })).result;
      assert.notEqual(r.isError, true, `${name}: ${JSON.stringify(r)}`);
      assert.ok(r.content[0].text.endsWith(`\nFolder: ${scene} (from the dir argument)`), `${name}: ${r.content[0].text.slice(-300)}`);
    }
    if (!metalToolsProblem()) assert.ok(existsSync(join(scene, "metal", "starter-scene.metal")), "scene_metal wrote into dir");
    // A missing folder is named in full.
    const r = (await call("tools/call", { name: "scene_check", arguments: { dir: "nope", draw: false } })).result;
    assert.equal(r.isError, true);
    assert.match(r.content[0].text, /^no scene folder at \/nope\nFolder: \/nope \(from the dir argument\)$/);
  }, { cwd: "/" });
});

await test("Metal matches the app's converter", () => {
  if (metalToolsProblem()) skip(metalToolsProblem());
  const s = loadSceneFile(referencePath());
  const m = toMetal(s.registered[0], host);
  assert.ok(!m.error, m.error);
});

await test("the yardstick draws no built-in scene", () => {
  // The reference is an art-free shader of its own id, crediting the simplex noise it carries; in the repo, its noise is
  // the old yardstick's, byte for byte, so the workload is the one the budgets were set with.
  const text = readFileSync(referencePath(), "utf8");
  const def = loadSceneFile(referencePath()).registered[0];
  assert.equal(def.id, "yardstick");
  assert.ok(!BUILT_IN_IDS.includes(def.id), "the yardstick takes a built-in scene's id");
  assert.match(text, /webgl-noise/);
  assert.match(text, /vendor\/LICENSES\/webgl-noise\.txt/);
  assert.ok(existsSync(join(sdk, "vendor", "LICENSES", "webgl-noise.txt")));
  const old = join(sdk, "test", "reference-smoke.js");
  if (!existsSync(old)) skip(OUTSIDE);
  const noise = (t) => t.slice(t.indexOf("vec4 mod289(vec4 x)"), t.indexOf("}", t.indexOf("float snoise(vec4 v)")) + 1);
  const [a, b] = [noise(text), noise(readFileSync(old, "utf8"))];
  assert.ok(a.length > 1000 && a.includes("return 49.0 *"), "the noise section is found");
  assert.equal(a, b, "the yardstick's noise differs from the old one's");
});

await test("the Metal converter comes with the SDK, pinned and hash-checked", () => {
  // Every file is the one VERSIONS.json pins, and it names the converters the built-in scenes record.
  const versions = JSON.parse(readFileSync(join(VENDOR, "VERSIONS.json"), "utf8"));
  for (const [name, want] of Object.entries(versions.files)) {
    const bytes = readFileSync(join(VENDOR, name));
    assert.equal(bytes.length, want.size, name);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), want.sha256, name);
  }
  assert.equal(vendoredProblem(), null);
  const prior = process.env.MM_SCENE_METAL_TOOLS;
  delete process.env.MM_SCENE_METAL_TOOLS;
  try { assert.deepEqual(metalTools(), versions.tools); } finally { if (prior !== undefined) process.env.MM_SCENE_METAL_TOOLS = prior; }
  // A damaged or missing file is named, never run.
  const copy = join(tmp, "metal-tools-copy");
  cpSync(VENDOR, copy, { recursive: true });
  const wasm = readFileSync(join(copy, "glslang.wasm"));
  wasm[wasm.length >> 1] ^= 0xff;
  writeFileSync(join(copy, "glslang.wasm"), wasm);
  assert.match(vendoredProblem(copy), /^glslang\.wasm isn't the file VERSIONS\.json pins/);
  rmSync(join(copy, "spirv-cross.mjs"));
  writeFileSync(join(copy, "glslang.wasm"), readFileSync(join(VENDOR, "glslang.wasm")));
  assert.equal(vendoredProblem(copy), "spirv-cross.mjs is missing");
  rmSync(join(copy, "VERSIONS.json"));
  assert.equal(vendoredProblem(copy), "VERSIONS.json is missing");
});

await test("a damaged Metal converter stops metal with what's wrong, not a crash", () => {
  // A copy of the SDK with one byte of glslang.wasm changed.
  const copy = join(tmp, "sdk-damaged");
  cpSync(sdk, copy, { recursive: true, filter: (f) => !/\/(node_modules|dist)(\/|$)/.test(f) });
  const wasm = join(copy, "vendor", "metal-tools", "glslang.wasm");
  const bytes = readFileSync(wasm);
  bytes[100] ^= 0xff;
  writeFileSync(wasm, bytes);
  const dir = join(tmp, "damaged-starter");
  cpSync(join(sdk, "starter"), dir, { recursive: true });
  const env = { ...process.env };
  delete env.MM_SCENE_METAL_TOOLS;
  const r = spawnSync(process.execPath, [join(copy, "bin", "mm-scene.mjs"), "metal", dir], { encoding: "utf8", env, timeout: 60000 });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout + r.stderr, /the SDK's Metal converter \(vendor\/metal-tools\) is missing or damaged: glslang\.wasm isn't the file VERSIONS\.json pins \(changed or damaged\)\. Get the SDK again \(git pull in its folder\)\./);
  assert.ok(!/\n\s+at /.test(r.stdout + r.stderr), r.stdout + r.stderr);
  assert.ok(!existsSync(join(dir, "metal")), "nothing written");
});

await test("MM_SCENE_METAL_TOOLS=path uses the PATH's converters instead", () => {
  const prior = { tools: process.env.MM_SCENE_METAL_TOOLS, path: process.env.PATH };
  const starter = loadSceneFile(join(sdk, "starter", "scene.js")).registered[0];
  try {
    delete process.env.MM_SCENE_METAL_TOOLS;
    const vendored = toMetal(starter, loadApiHost(1));
    assert.ok(!vendored.error, vendored.error);
    process.env.MM_SCENE_METAL_TOOLS = "path";
    process.env.PATH = join(tmp, "no-tools-here");
    assert.match(metalToolsProblem(), /^MM_SCENE_METAL_TOOLS=path needs glslangValidator and spirv-cross on the PATH \(brew install glslang spirv-cross, .*\), or unset MM_SCENE_METAL_TOOLS$/);
    const m = toMetal(starter, loadApiHost(1));
    assert.ok(m.unavailable && /MM_SCENE_METAL_TOOLS=path needs/.test(m.error), JSON.stringify(m));
    process.env.PATH = prior.path;
    if (metalToolsProblem()) skip("no glslangValidator or spirv-cross on the PATH");
    // The same pinned versions as the SDK's own write the same Metal (tools/metal-wasm/parity.mjs checks every scene).
    const onPath = toMetal(starter, loadApiHost(1));
    assert.ok(!onPath.error, onPath.error);
    if (metalTools().glslang === "16.6.0") assert.equal(onPath.metal, vendored.metal);
  } finally {
    process.env.PATH = prior.path;
    if (prior.tools === undefined) delete process.env.MM_SCENE_METAL_TOOLS; else process.env.MM_SCENE_METAL_TOOLS = prior.tools;
  }
});

await test("the vetting standard: unique ids, limits for known checks", () => {
  const ids = STANDARD.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ["E1", "E12", "A5", "M8", "H5"]) assert.ok(ids.includes(id), id);
  for (const k of Object.keys(LIMITS)) assert.ok(ids.includes(k.replace(/cost$/, "")), `LIMITS.${k} names no check`);
  assert.equal(idOf("E7 flashes 5 times a second"), "E7");
  assert.equal(idOf("M10 x"), "M10");
  assert.equal(idOf("scene.js: no id"), null);
  // Every check explains itself: description, limits with units, remedy (one source for the CLI, the docs and tools).
  assert.equal(STANDARD.length, 32);
  const borrowed = { M7: "E7", M8: "E3" }; // they give those checks' limits again
  const ticketId = /\b(mm|pw|vms|cc2|stu|pod)-\d{4}\b|\bportal-\d+\b|\bPR #\d+/i; // as the export refuses them
  for (const c of STANDARD) {
    assert.ok(typeof c.description === "string" && c.description.length > 0, `${c.id}: no description`);
    assert.ok(Array.isArray(c.limits), `${c.id}: no limits array`);
    assert.ok(typeof c.remedy === "string" && c.remedy.length > 0, `${c.id}: no remedy`);
    assert.ok(c.description.length <= 1200, `${c.id}: description over 1,200 characters`);
    assert.ok(c.remedy.length <= 400, `${c.id}: remedy over 400 characters`);
    assert.ok(JSON.stringify(explain(c.id)).length <= 1800, `${c.id}: explanation over 1,800 characters`);
    assert.ok(c.provisional === undefined || c.provisional === true, `${c.id}: provisional is true or absent`);
    for (const text of [c.description, c.remedy]) {
      assert.ok(!/\bJosh\b/.test(text), `${c.id}: names the owner`);
      assert.ok(!ticketId.test(text), `${c.id}: names a ticket`);
    }
    const src = borrowed[c.id] ?? c.id;
    const own = { ...LIMITS[src], ...LIMITS[`${src}cost`] };
    for (const [k, v] of Object.entries(own)) {
      const l = c.limits.find((x) => x.key === k);
      assert.ok(l, `${c.id}: LIMITS key ${k} isn't in its limits`);
      assert.equal(l.value, v, `${c.id}.${k}`);
      assert.ok(l.unit && l.meaning, `${c.id}.${k}: unit and meaning`);
    }
    for (const l of c.limits) assert.ok(l.key in own, `${c.id}: limit ${l.key} isn't in LIMITS`);
  }
  for (const id of ["H1", "H2", "H3", "H4", "H5"]) assert.equal(STANDARD.find((c) => c.id === id).provisional, true, id);
  assert.deepEqual(explain("e7"), explain("E7"));
  assert.equal(explain("X9"), null);
  assert.equal(explain("E7").rerun, "mm-scene check --only E7");
  assert.equal(explain("A4").rerun, "mm-scene bench");
  assert.equal(explain("H3").rerun, null);
});

await test("E14 provenance: signs of ported code, each family once, with its first line", () => {
  const own = { license: "LicenseRef-MotionMagic-Contributor-1.0" };
  const e14 = explain("e14");
  assert.equal(e14.listingOnly, true);
  assert.ok(e14.description && e14.remedy.includes("CC BY-NC-SA 3.0"));
  assert.ok(standardTable().includes("| E14 | Provenance (with --listing) |"));
  assert.deepEqual(provenanceSigns(readFileSync(join(sdk, "starter", "scene.js"), "utf8"), own), []);
  assert.deepEqual(provenanceSigns("x\nvoid mainImage( out vec4 c, in vec2 p ) { c = vec4(iTime); }\niResolution; iMouse;", own),
    [{ sign: "Shadertoy names mainImage, iTime", line: 2 }]);
  assert.deepEqual(provenanceSigns("a\nb\n// from https://www.ShaderToy.com/view/abc", own), [{ sign: "a shader-site address (shadertoy.com)", line: 3 }]);
  assert.deepEqual(provenanceSigns("// twigl.app\n// neort.io", own), [{ sign: "a shader-site address (twigl.app)", line: 1 }]);
  assert.deepEqual(provenanceSigns("// Creative Commons Attribution\n// cc-by-nc-sa", own), [{ sign: 'a Creative Commons license ("Creative Commons")', line: 1 }]);
  assert.deepEqual(provenanceSigns("// MIT\n/* License: MIT */", own), [{ sign: 'a License line "MIT"', line: 2 }]);
  assert.deepEqual(provenanceSigns("// SPDX-License-Identifier: LicenseRef-MotionMagic-Contributor-1.0", own), []);
  assert.deepEqual(provenanceSigns(" * Licence: licenseref-motionmagic-contributor-1.0", own), []);
  // Not Shadertoy's names: iTimer, myiTime, mainImageX without a call.
  assert.deepEqual(provenanceSigns("let iTimer = 1, myiTime = 2; const mainImageX = 3;", own), []);
  const all = provenanceSigns("// License: CC BY-NC-SA 3.0\n// shadertoy.com\nfloat t = iTime;", own);
  assert.deepEqual(all.map((x) => x.line), [1, 1, 2, 3]);
  assert.deepEqual(provenanceSigns(null, own), []);
});

await test("E14 provenance: --listing warns on a ported scene.js, never errors; a plain check never names it", async () => {
  const dir = join(tmp, "ported-scene");
  cpSync(join(sdk, "starter"), dir, { recursive: true });
  const js = join(dir, "scene.js");
  writeFileSync(js, `// Ported from a mainImage(fragCoord) shader driven by iTime\n${readFileSync(js, "utf8")}`);
  const opts = { quick: true, metal: false, draw: false };
  const listed = await runCheck(dir, { ...opts, listing: true });
  has(listed.warnings, /^E14 scene\.js: looks ported \(Shadertoy names mainImage, iTime at line 1\): .*See mm-scene standard E14$/);
  assert.ok(!listed.errors.some((e) => e.startsWith("E14")), listed.errors.join("\n"));
  assert.equal(listed.checks.E14, "warn");
  const plain = await runCheck(dir, opts);
  assert.ok(![...plain.errors, ...plain.warnings, ...plain.info].some((m) => m.startsWith("E14")));
  assert.ok(!("E14" in plain.checks));
  const starter = await runCheck(join(sdk, "starter"), { ...opts, listing: true });
  assert.ok(![...starter.errors, ...starter.warnings].some((m) => m.startsWith("E14")));
  assert.equal(starter.checks.E14, "pass");
});

await test("the standards tables in docs/standard.md are generated from lib/standard.mjs", () => {
  const doc = readFileSync(join(sdk, "docs", "standard.md"), "utf8");
  const m = /<!-- standard:start -->\n([\s\S]*?)<!-- standard:end -->/.exec(doc);
  assert.ok(m, "no standard:start/end block in docs/standard.md");
  // The entry page names every check.
  const entry = readFileSync(join(sdk, "docs", "scene-api.md"), "utf8");
  for (const s of STANDARD) assert.match(entry, new RegExp(`\\b${s.id}\\b`), s.id);
  assert.equal(m[1], standardTable(), "the standards tables differ from lib/standard.mjs: run npm run vendor in sdk/");
});

await test("mm-scene standard: the list, one check explained, --json, usage errors", () => {
  const run = (...args) => spawnSync(process.execPath, [cli, "standard", ...args], { encoding: "utf8" });
  const list = run();
  assert.equal(list.status, 0, list.stderr);
  const lines = list.stdout.split("\n").filter((l) => l.trim());
  assert.equal(lines.length, 32);
  lines.forEach((l, i) => assert.ok(l.startsWith(STANDARD[i].id.padEnd(4) + " "), l));
  const e7 = run("E7");
  assert.equal(e7.status, 0, e7.stderr);
  for (const s of ["WCAG 2.3.1", "3 flashes a second", "2 flashes a second", "Fix:", "mm-scene check --only E7"]) assert.ok(e7.stdout.includes(s), s);
  assert.ok(run("H4").stdout.includes("provisional"));
  const j = run("e7", "--json");
  assert.equal(j.status, 0, j.stderr);
  const o = JSON.parse(j.stdout);
  assert.equal(o.id, "E7");
  assert.ok(o.description && Array.isArray(o.limits) && o.remedy);
  const all = run("--json");
  assert.equal(JSON.parse(all.stdout).length, 32);
  assert.equal(run("Z1").status, 2);
  assert.equal(run("E7", "E8").status, 2);
  assert.equal(run("--bogus").status, 2);
});

await test("every message leads with its check id", () => {
  const msgs = [];
  const add = (r) => msgs.push(...r.errors, ...r.warnings, ...(r.info ?? []));
  add(checkManifest(manifest({ id: "Bad_Id", type: "chill", license: "MIT" }), { forListing: true }));
  add(checkDefinition(scene("ids", base("minDetail: 0.9, music: true, themes: [{ id: \"dusk\", name: \"Dusk\" }],", "uniform float u_mine; void main() { vec2 vignette = gl_FragCoord.xy; outColor = vec4(vec3(0.3, 0.6, 0.2) * u_bass * vignette.x, 1.0); }")).registered[0], manifest(), host));
  add(scene("ids-brain", base("agents: { slots: 1, init() { return { x: 0 }; }, step(st) { st.x += 0.01; }, write(st, out) { out[0] = st.x; } },"), "performance").brain);
  assert.ok(msgs.length > 8);
  for (const m of msgs) assert.ok(idOf(m), `no check id: ${m}`);
});

await test("E8: harmonies, sieveme defaults, styles", () => {
  const p = { ground: "#120c24", raised: "#2a1f4d", blue: "#4b3a8f", link: "#8a76d6", cyan: "#5fb3c9", orange: "#f2a13b" };
  assert.equal(harmonyFit("Split-complementary: amber against violet and teal", p).harmony, "Split complementary");
  assert.equal(harmonyFit("Split complementary: amber against violet and teal", p).ok, true);
  assert.equal(harmonyFit("Analogous: violet into indigo", p).ok, false);
  assert.equal(harmonyFit("Moody blues", p), null);
  const errs = (themes, params = "") => checkDefinition(scene("themes", base(`${params} themes: ${JSON.stringify(themes)},`)).registered[0], manifest(), host).errors;
  const six = (first = {}) => [{ id: "sieveme", name: "sieveme", params: first }, ...["a", "b", "c", "d", "e"].map((id) => ({ id, name: id, params: { a: 0.1 * id.charCodeAt(0) - 9.6 } }))];
  assert.deepEqual(errs(six()).filter((e) => e.startsWith("E8")), []);
  has(errs(six({ a: 0.9 })), /^E8 .*sieveme theme's params differ from the param defaults/);
  has(errs([{ id: "dusk", name: "Dusk" }]), /^E8 .*first theme must have id "sieveme"/);
});

await test("E8: defaultTheme names one of the scene's themes", () => {
  const six = [{ id: "sieveme", name: "sieveme" }, ...["a", "b", "c", "d", "e"].map((id) => ({ id, name: id, params: { a: 0.1 * id.charCodeAt(0) - 9.6 } }))];
  const r = (extra) => checkDefinition(scene("default-theme", base(`${extra} themes: ${JSON.stringify(six)},`)).registered[0], manifest(), host);
  const e8 = (m) => m.startsWith("E8") && /defaultTheme/.test(m);
  assert.deepEqual([...r('defaultTheme: "c",').errors, ...r('defaultTheme: "c",').warnings].filter(e8), []);
  assert.deepEqual(r("").errors.filter(e8), [], "without one the scene starts in sieveme");
  has(r('defaultTheme: "dusk",').errors, /^E8 .*defaultTheme "dusk" is not one of the scene's themes \(sieveme, a, b, c, d, e\)/);
  has(r("defaultTheme: 3,").errors, /^E8 .*defaultTheme 3 is not one of/);
  has(r('tags: [], defaultTheme: "c",').warnings, /^E8 .*isn't tagged "themeable"/);
});

await test("colourNames: by role, two words at most, each its own, every colour drawn named", () => {
  const frag = "void main() { outColor = vec4(mix(u_ground, u_orange, 0.5 + 0.5 * sin(6.2831853 * u_phase)), 1.0); }";
  const r = (names) => checkDefinition(scene("names", base(`tags: ["themeable"], ${names === undefined ? "" : `colourNames: ${JSON.stringify(names)},`}`, frag)).registered[0], manifest(), host);
  const ok = r({ ground: "Background", orange: "Embers" });
  assert.deepEqual([...ok.errors, ...ok.warnings].filter((m) => /colourNames/.test(m)), []);
  has(r({ ground: "Background", glow: "Glow" }).errors, /^E1 .*colourNames.glow is not one of/);
  has(r({ ground: "Deep night sky", orange: "Embers" }).errors, /^E1 .*more than two words/);
  has(r({ ground: "Embers", orange: "embers" }).errors, /^E1 .*also ground's name/);
  has(r({ ground: "Background" }).warnings, /^E1 .*no colourNames for orange/);
  has(r({ ground: "Background", orange: "Embers", cyan: "Tint" }).warnings, /^E1 .*colourNames.cyan names a color the shader never reads/);
  has(r(undefined).warnings, /^E1 .*no colourNames: name what each color draws/);
  const untagged = checkDefinition(scene("names-untagged", base("tags: [],", frag)).registered[0], manifest(), host);
  assert.ok(!untagged.warnings.some((m) => /colourNames/.test(m)), "only a Themeable scene shows colour pickers");
});

await test("presets: unique ids, three words at most, the scene's own controls within range, 16 at most", () => {
  const r = (presets) => checkDefinition(scene("presets", base(`presets: ${JSON.stringify(presets)},`)).registered[0], manifest(), host).errors;
  assert.deepEqual(r([{ id: "calm", name: "Calm", params: { a: 0.1 } }, { id: "wild", name: "Very wild indeed", params: { a: 1, b: 0 } }]).filter((m) => /presets/.test(m)), []);
  has(r({ id: "calm" }), /^E1 .*presets must be a list/);
  has(r([{ id: "calm", name: "Calm", params: { a: 0.1 } }, { id: "calm", name: "Calm again", params: { a: 0.2 } }]), /^E1 .*presets\[1\] \(calm\): duplicate id/);
  has(r([{ id: "Calm!", name: "Calm", params: { a: 0.1 } }]), /^E1 .*id must be/);
  has(r([{ id: "calm", name: "A very calm sea", params: { a: 0.1 } }]), /^E1 .*more than three words/);
  has(r([{ id: "calm", name: "Calm", params: { c: 0.1 } }]), /^E1 .*params.c is not one of the scene's params/);
  has(r([{ id: "calm", name: "Calm", params: { a: 2 } }]), /^E1 .*params.a 2 is outside the slider's 0 to 1/);
  has(r([{ id: "calm", name: "Calm", params: {} }]), /^E1 .*must name at least one/);
  has(r(Array.from({ length: 17 }, (_, i) => ({ id: `p${i}`, name: `P${i}`, params: { a: 0 } }))), /^E1 .*presets has 17; Settings shows at most 16/);
});

await test("E11: the host owns grain, vignette and brightness", () => {
  const r = (frag, params) => checkDefinition(scene("e11", `Ambient.registerScene({ id: "test-scene", name: "Test", params: ${params ?? "[]"}, frag: \`${frag}\` });`).registered[0], manifest(), host);
  has(r("void main() { float vignette = 1.0; outColor = vec4(u_ground * vignette, 1.0); }").errors, /^E11 .*vignette/);
  has(r("void main() { outColor = vec4(u_ground, 1.0); }", '[{ key: "grain", label: "Grain", min: 0, max: 1, default: 0.2 }]').errors, /^E11 scene.js: params.grain/);
  has(r("void main() { float filmGrain = 0.1; outColor = vec4(u_ground + filmGrain, 1.0); }").warnings, /^E11 .*filmGrain/);
});

await test("Themeable is declared, and holds a scene to the palette", () => {
  const own = scene("own-colours", base('tags: [], themes: [{ id: "dawn", name: "Dawn", palette: { ground: "#000000" } }],')).registered[0];
  assert.deepEqual(tagsFor(manifest(), own), []);
  const r = checkDefinition(own, manifest(), host, { strict: true });
  has(r.errors, /^E8 .*isn't tagged "themeable"/);
  assert.ok(!r.errors.some((e) => /at least six/.test(e)), "six themes only for a Themeable scene");
  const pal = scene("palette", base('tags: ["themeable"],')).registered[0];
  assert.deepEqual(tagsFor(manifest({ feeds: { a: "clock.day" } }), pal), ["themeable", "time"]);
  has(checkDefinition(pal, manifest(), host, { strict: true }).errors, /^E8 .*Themeable scene offers at least six/);
  const empty = scene("no-palette", base('tags: ["themeable"],', "void main() { outColor = vec4(vec3(0.5) * u_phase, 1.0); }")).registered[0];
  has(checkDefinition(empty, manifest(), host).errors, /^E4 .*reads none of the six palette colors/);
  has(checkDefinition(scene("bad-tag", base('tags: ["weather"],')).registered[0], manifest(), host).errors, /^E1 .*tags must be/);
  const untagged = scene("untagged", base("")).registered[0];
  has(checkDefinition(untagged, manifest(), host).warnings, /^E1 .*no tags/);
  assert.deepEqual(tagsFor(manifest(), untagged), ["themeable"], "an untagged scene that reads the palette is checked as Themeable");
});

await test("Remix keeps a dark ground, as the app does", () => {
  const BR = { ground: "#0a1428", raised: "#1b325b", blue: "#2d68bb", link: "#5b8fd6", cyan: "#06b6d4", orange: "#f87825" };
  const rs = remixes(BR, 8);
  assert.equal(rs.length, 8);
  assert.deepEqual(remixes(BR, 8), rs, "the same every run");
  for (const { palette, map } of rs) {
    assert.ok(["ground", "raised", "blue"].includes(map.ground) && ["ground", "raised", "blue"].includes(map.raised), JSON.stringify(map));
    assert.deepEqual(Object.values(palette).sort(), Object.values(BR).sort(), "the same six colours");
    assert.ok(Object.entries(map).some(([k, v]) => k !== v), "never the palette itself");
  }
});

await test("Random palettes are the same every run, four of each harmony", () => {
  const a = randomPalettes(24), b = randomPalettes(24);
  assert.deepEqual(a, b);
  const count = {};
  for (const p of a) count[p.harmony] = (count[p.harmony] ?? 0) + 1;
  assert.deepEqual(Object.values(count), [4, 4, 4, 4, 4, 4]);
  for (const { palette } of a) for (const v of Object.values(palette)) assert.match(v, /^#[0-9a-f]{6}$/);
});

await test("the app's music, offline: silence, levelling, beats, stereo, the step", () => {
  const run = (o, seconds, fps = 60) => { const m = MMAudio.create(o); let f; for (let i = 0; i < seconds * fps; i++) { f = m.features(1 / fps); } return f; };
  const quiet = run({ kind: "silence" }, 2);
  assert.equal(quiet.level, 0);
  assert.equal(quiet.audio, 0);
  const loud = run({ kind: "demo" }, 20), soft = run({ kind: "demo", gain: 0.01 }, 20);
  assert.ok(loud.beats >= 30, `beats ${loud.beats}`);
  assert.ok(Math.abs(loud.level - soft.level) < 0.05, "the app levels loudness");
  const left = run({ kind: "test", channel: "left" }, 2);
  assert.ok(Math.max(...left.waveL.map(Math.abs)) > 0.05 && Math.max(...left.waveR.map(Math.abs)) < 1e-3, "left only");
  const m = MMAudio.create({ kind: "test", startAt: 1 });
  for (let i = 0; i < 59; i++) m.features(1 / 60);
  const before = m.features(1 / 60).level;
  for (let i = 0; i < 6; i++) m.features(1 / 60);
  assert.ok(before < 0.01 && m.features(1 / 60).level > 0.3, "the test signal steps on at startAt");
  const again = m.features(0);
  assert.equal(again, m.features(0), "dt 0 gives the same features");
});

await test("the app's beats are the same at any frame rate, and land on the Test signal's kicks", () => {
  // Like the app (AudioAnalyzer: beats on a 1/120 s grid of the sound's own time, started from the run's start, gated
  // on the grid, the gate fading over a gap in the sound), from the first moment, after a rest in the music, and after
  // the app stops listening for a while. A beat's time is read back from u_beat, which falls from its hop's time.
  const beats = (opts, fps, jitter = 0) => {
    const m = MMAudio.create(opts);
    let t = 0, seed = 7, n = 0;
    const out = [];
    while (t < 12) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const dt = (1 / fps) * (1 + jitter * (((seed >>> 8) / (1 << 24)) * 2 - 1));
      t += dt;
      const f = m.features(dt);
      if (f.beats !== n) { n = f.beats; const at = t + 0.15 * Math.log(f.beat); if (at < 11.5) out.push(at); }
    }
    return out;
  };
  const runs = [
    { kind: "test" }, { kind: "demo" }, { kind: "fast" },
    // A rest that ends while "music is playing" is still easing down (a gate eased once a frame opens at another hop).
    { kind: "test", stopAt: 2.9, startAt: 4.1 }, { kind: "fast", stopAt: 2.9, startAt: 4.2 },
    // Not listening for 0.6 s, 0.8 s and 2.6 s while the music plays on: a new run of sound each time.
    { kind: "test", gapAt: 3.3, gapFor: 0.6 }, { kind: "fast", gapAt: 3.1, gapFor: 0.8 }, { kind: "test", gapAt: 3.3, gapFor: 2.6 },
  ];
  for (const run of runs) {
    const ref = beats(run, 120);
    assert.ok(ref.length >= 10, `${JSON.stringify(run)}: ${ref.length} beats`);
    for (const [fps, jitter] of [[30, 0], [60, 0], [144, 0], [240, 0], [60, 0.3], [47, 0.5]]) {
      const got = beats(run, fps, jitter);
      assert.ok(got.length === ref.length && got.every((x, i) => Math.abs(x - ref[i]) < 1e-3), `${JSON.stringify(run)} at ${fps} fps: ${got.length} beats against ${ref.length} at 120`);
    }
  }
  for (const at of beats({ kind: "test" }, 120)) assert.ok(at % 0.5 < 0.03, `a Test signal beat at ${at.toFixed(3)} s is off its kick`);
  // Back after 0.6 s, the kick 0.1 s later counts (the gate stayed open, as "music is playing" does); after 2.6 s, the
  // gate starts again from nothing, so the kick 0.1 s after the sound comes back doesn't.
  const short = beats({ kind: "test", gapAt: 3.3, gapFor: 0.6 }, 120), long = beats({ kind: "test", gapAt: 3.3, gapFor: 2.6 }, 120);
  assert.ok(short.some((x) => Math.abs(x - 4.008) < 0.02), `after a 0.6 s gap: ${short.map((x) => x.toFixed(3)).join(" ")}`);
  assert.ok(!long.some((x) => x > 5.9 && x < 6.2) && long.some((x) => Math.abs(x - 6.508) < 0.02), `after a 2.6 s gap: ${long.map((x) => x.toFixed(3)).join(" ")}`);
});

await test("flash safety: whole-field strobe fails, a small blink passes by area", () => {
  const gw = 96, gh = 27, fps = 60;
  const frames = (lit) => Array.from({ length: fps * 4 }, (_, i) => {
    const on = Math.floor((i / fps) * 10) % 2 === 0; // 5 flashes a second
    const L = new Float32Array(gw * gh).fill(0.02), red = new Float32Array(gw * gh);
    if (on) for (let p = 0; p < gw * gh; p++) if (lit(p % gw, Math.floor(p / gw))) L[p] = 0.6;
    return { L, red };
  });
  assert.ok(MMFlash.analyse(frames(() => true), fps, gw, gh).worstPerSecond > LIMITS.E7.flashes);
  assert.equal(MMFlash.analyse(frames((x, y) => x === 40 && y === 10), fps, gw, gh).worstPerSecond, 0);
});

await test("flash safety, red: a change counts only when either end is saturated red, as WCAG and the studio read it", () => {
  const gw = 96, gh = 27, fps = 60, P = gw * gh;
  // The whole field switches between two colors `hz` times a second for 4 s; `withSat` false drops the flag.
  const field = (a, b, hz, withSat = true) => Array.from({ length: fps * 4 }, (_, i) => {
    const [r, g, bl] = Math.floor((i / fps) * hz) % 2 === 0 ? a : b;
    const [l, red, sat] = MMFlash.sample(r, g, bl);
    const f = { L: new Float32Array(P).fill(l), red: new Float32Array(P).fill(red) };
    if (withSat) f.sat = new Uint8Array(P).fill(sat);
    return f;
  });
  // Smoke · Ember's footage cells: one 8-bit step either side of R/(R+G+B) = 0.8.
  const ember = [[124, 58, 21], [123, 58, 21]];
  assert.equal(MMFlash.sample(...ember[0])[2], 1);
  assert.equal(MMFlash.sample(...ember[1])[2], 0);
  assert.equal(MMFlash.analyse(field(...ember, 10), fps, gw, gh).redPerSecond, 0, "resting at the cutoff isn't a flash");
  // A saturated red strobing against grey five times a second still fails red.
  const strobe = MMFlash.analyse(field([200, 10, 10], [60, 60, 60], 10), fps, gw, gh);
  assert.ok(strobe.redPerSecond > LIMITS.E7.flashes, `red strobe ${strobe.redPerSecond}`);
  // An unsaturated orange against its grey passes red, as the studio's test does.
  assert.equal(MMFlash.analyse(field([230, 120, 40], [90, 90, 90], 10), fps, gw, gh).redPerSecond, 0);
  // Frames without sat read as before: red as given, every change of 20 or more counted. Today's cut-off red values
  // (0 below saturation) for Ember's cells still read over the limit that way, as they did before.
  const cut = (c) => { const [, red, sat] = MMFlash.sample(...c); return sat ? red : 0; };
  const old = Array.from({ length: fps * 4 }, (_, i) => {
    const c = ember[Math.floor((i / fps) * 10) % 2];
    return { L: new Float32Array(P).fill(MMFlash.sample(...c)[0]), red: new Float32Array(P).fill(cut(c)) };
  });
  assert.ok(MMFlash.analyse(old, fps, gw, gh).redPerSecond > LIMITS.E7.flashes, "no sat: the old reading");
  const noSat = MMFlash.analyse(field([200, 10, 10], [60, 60, 60], 10, false), fps, gw, gh);
  assert.equal(noSat.redPerSecond, strobe.redPerSecond, "no sat: a real strobe reads the same");
});

await test("flash grid: MMFlash.gridSize is the app's FrameDigest.gridSize", () => {
  // The same table is pinned in mac/Tests/RenderChecks.swift, so a change on either side breaks a test.
  const table = [[320, 90, 96, 27], [1920, 1080, 48, 27], [3840, 2160, 48, 27], [224, 126, 48, 27], [3840, 1080, 96, 27], [64, 18, 64, 18], [100, 10, 96, 10]];
  for (const [w, h, gw, gh] of table) assert.deepEqual(MMFlash.gridSize(w, h), [gw, gh], `${w}x${h}`);
});

await test("flash field by aspect: a thin blinking bar passes at 32:9 and fails at 16:9", () => {
  // One grid column (1/27 of the height at either aspect) blinking 5 times a second, the whole height: an eighth of a
  // 32:9 field (8 columns), a quarter of a 16:9 one (4 columns). The field is a fraction of the frame, so the same
  // flash covers twice as much of it at 16:9.
  const fps = 30;
  const read = (gw, gh) => MMFlash.analyse(Array.from({ length: fps * 4 }, (_, i) => {
    const on = Math.floor((i / fps) * 10) % 2 === 0;
    const L = new Float32Array(gw * gh).fill(0.02), red = new Float32Array(gw * gh);
    if (on) for (let y = 0; y < gh; y++) L[y * gw + gw / 2] = 0.6;
    return { L, red };
  }), fps, gw, gh).worstPerSecond;
  const wide = read(...MMFlash.gridSize(320, 90)), narrow = read(...MMFlash.gridSize(240, 135));
  assert.ok(wide <= LIMITS.E7.flashes - 0.5, `32:9 reads ${wide}`);
  assert.ok(narrow >= LIMITS.E7.flashes + 0.5, `16:9 reads ${narrow}`);
});

await test("formatReport shows the 16:9 readings", () => {
  const text = formatReport({ id: "x", ok: true, errors: [], warnings: [], info: [], metrics: { flashes_silence: 0, flashes16_silence: 2.5, flashes16Theme_silence: "dusk", redFlashes16_silence: 1 } });
  assert.match(text, /flashes\/s 16:9 \(dusk\) 2\.5, red 1/);
});

await test("bench limits by type", () => {
  const r = (full, half, p95 = full) => ({ id: "x", size: [3840, 1080], defaults: { 1: { median: full, p95 }, 0.5: { median: half, p95: half }, 0.25: { median: half / 2, p95: half / 2 } }, extreme: { 1: { median: full, p95 }, 0.5: { median: half, p95: half } } });
  const smoke = r(4, 1.2);
  assert.deepEqual(judge(r(4, 1.1), smoke, "ambient").errors, []);
  has(judge(r(6, 1.5), smoke, "ambient").errors, /^A4 /);
  has(judge(r(4, 2.4), smoke, "ambient").errors, /^E12 /);
  assert.deepEqual(judge(r(6, 1.8), smoke, "music").errors, []);
  has(judge(r(9, 2), smoke, "music").errors, /^M1 .*Detail 1/);
  has(judge(r(7, 4, 7), smoke, "music").errors, /^M1 .*Detail 0.5/);
  has(judge(r(20, 14), smoke, "performance").errors, /^H5 /);
  const named = { ...r(9, 2), extremeLook: "mood=Storm, sliders max" };
  has(judge(named, smoke, "music").errors, /^M1 .*most extreme look \(mood=Storm, sliders max\)/);
  assert.match(formatBench(named, judge(named, smoke, "ambient")), /extremes \(mood=Storm, sliders max\)/);
  // A Detail the app couldn't draw fails, at the extremes too.
  has(judge({ ...r(6, 1.8), extreme: { 1: { median: 6, p95: 6 }, 0.5: { error: "the GPU gave up" } } }, smoke, "music").errors, /^M1 its most extreme look at Detail 0.5: the GPU gave up/);
  // ... and says only that: no timing of a Detail that wasn't drawn.
  const gaveUp = { ...r(6, 1.8), extreme: { 1: { error: "the GPU gave up" }, 0.5: { error: "the GPU gave up" }, 0.25: { error: "the GPU gave up" } } };
  const m1 = judge(gaveUp, smoke, "music");
  assert.equal(m1.checks.M1, "fail");
  assert.ok(!/undefined/.test(formatBench(gaveUp, m1)), formatBench(gaveUp, m1));
  assert.ok(m1.info.some((s) => /^M1 .* at Detail 1 \(95th/.test(s)), "the defaults' M1 timing is still given");
  has(judge({ ...r(4, 1.1), defaults: { ...r(4, 1.1).defaults, 0.25: { error: "no Metal" } } }, smoke, "ambient").errors, /^E12 the defaults at Detail 0.25: no Metal/);
  // Defaults whose rows say why they weren't drawn fail for that alone, with no guess that the Metal is missing.
  const hung = { id: "x", size: [3840, 1080], defaults: { 1: { error: "the GPU gave up: hang" }, 0.5: { error: "the GPU gave up: hang" }, 0.25: { error: "the GPU gave up: hang" } }, extreme: {} };
  assert.deepEqual(judge(hung, smoke, "ambient").errors, [1, 0.5, 0.25].map((d) => `E12 the defaults at Detail ${d}: the GPU gave up: hang`));
  assert.deepEqual(judge({ ...hung, defaults: {} }, smoke, "ambient").errors, ["E12 did not draw (its Metal version is missing or out of date?)"]);
});

await test("the bench report shows a stranger's text as one line of text", () => {
  const out = formatBench({ id: "x\nok: fake\u001b[2K", gpu: "g\u009b", via: "browser", size: [1, 1], defaults: {}, extreme: {}, extremeLook: "a\nb" }, { errors: ["e\n  ✓ fine"], warnings: [], info: [] });
  assert.ok(!/[\u001b\u009b]/.test(out), out);
  for (const line of out.split("\n").slice(1)) assert.match(line, /^ {2}/, `a line of its own: ${JSON.stringify(line)}`);
  assert.ok(!out.split("\n").some((l) => /^ {2}✓/.test(l)), out);
});

await test("benchApp --defaults-only: the flag reaches the app, and a defaults-only line reads the same", () => {
  const dir = mkdtempSync(join(tmpdir(), "bench-defaults-"));
  const exe = join(dir, "stand-in");
  writeFileSync(exe, `#!/bin/sh\ncase " $* " in *" --defaults-only "*) ;; *) exit 3 ;; esac\necho '{"id":"smoke","defaults":{"1":{"median":4,"p95":5}}}'\n`);
  chmodSync(exe, 0o755);
  const [row] = benchApp(exe, ["smoke"], { defaultsOnly: true });
  assert.equal(row.defaults["1"].median, 4);
  assert.equal(row.extreme, undefined);
  assert.throws(() => benchApp(exe, ["smoke"]));
});

await test("bench sizes and extreme looks, as the app's SceneBench", () => {
  // MetalRenderer.fieldSize: the width snapped to 8 px, the height from it.
  assert.deepEqual(fieldSize(3840, 1080, 1), [3840, 1080]);
  assert.deepEqual(fieldSize(3840, 1080, 0.5), [1920, 540]);
  assert.deepEqual(fieldSize(3840, 1080, 0.25), [960, 270]);
  assert.deepEqual(fieldSize(1000, 333, 0.37), [368, 123]);
  assert.deepEqual(fieldSize(100, 50, 0.01), [16, 16]);
  assert.deepEqual(fieldSize(0, 50, 1), [16, 16]);
  const def = { params: [
    { key: "size", label: "Size", min: 0.1, max: 2, default: 1 },
    { key: "mood", label: "Mood", default: 1, crossfade: true, options: [["Calm", 0], ["Bright", 1], ["Storm", 2]] },
    { key: "mist", label: "Mist", min: 0, max: 1, default: 0.5, when: { mood: [2] } },
    { key: "style", label: "Style", default: 0, options: [["Lines", 0], ["Dots", 1]] },
  ] };
  const { looks, capped } = extremeLooks(def);
  assert.equal(capped, false);
  assert.deepEqual(looks.map((l) => [l.name, l.params]), [
    ["sliders max", { size: 2 }], ["sliders min", { size: 0.1 }],
    ["mood=Calm, sliders max", { mood: 0, size: 2 }], ["mood=Calm, sliders min", { mood: 0, size: 0.1 }],
    ["mood=Storm, sliders max", { mood: 2, size: 2, mist: 1 }], ["mood=Storm, sliders min", { mood: 2, size: 0.1, mist: 0 }],
    ["style=Dots, sliders max", { style: 1, size: 2 }], ["style=Dots, sliders min", { style: 1, size: 0.1 }],
  ]);
  // Mood's two costliest options are Storm (its slider-min look) and Bright, the default (the sliders-max look). Costs
  // are kept by look, not by name.
  const byName = { "sliders max": 3, "sliders min": 1, "mood=Calm, sliders max": 2, "mood=Calm, sliders min": 1, "mood=Storm, sliders max": 4, "mood=Storm, sliders min": 5, "style=Dots, sliders max": 9, "style=Dots, sliders min": 1 };
  const costs = (by) => new Map(looks.map((l) => [l, by[l.name]]));
  assert.deepEqual(midFadeLooks(def, looks, costs(byName)), [{ name: "mood=Storm+Bright mid-fade, sliders min", params: { mood: 2, size: 0.1, mist: 0 }, mixes: { mood: [0, 0.5, 0.5] }, end: "min" }]);
  // The default's cost is the costlier of sliders max and sliders min, as any option's is of its two looks.
  assert.deepEqual(midFadeLooks(def, looks, costs({ ...byName, "sliders max": 1, "sliders min": 4.5 })).map((l) => [l.name, l.params]), [["mood=Storm+Bright mid-fade, sliders min", { mood: 2, size: 0.1, mist: 0 }]]);
  // A tie goes to the earlier option (Calm, before Bright), and within an option to the earlier look (sliders max).
  assert.equal(midFadeLooks(def, looks, costs({ ...byName, "mood=Calm, sliders max": 3, "mood=Calm, sliders min": 3 }))[0].name, "mood=Storm+Calm mid-fade, sliders min");
  assert.equal(midFadeLooks(def, looks, costs({ ...byName, "mood=Storm, sliders max": 5 }))[0].name, "mood=Storm+Bright mid-fade, sliders max");
  // Two options with the same label are told apart by their place in the menu.
  const twins = { params: [{ key: "size", label: "Size", min: 0.1, max: 2, default: 1 }, { key: "mood", label: "Mood", default: 1, crossfade: true, options: [["Same", 0], ["Bright", 1], ["Same", 2]] }] };
  const tl = extremeLooks(twins).looks;
  const twinCost = new Map(tl.map((l, i) => [l, [3, 1, 1, 1, 9, 8][i]]));
  assert.deepEqual(midFadeLooks(twins, tl, twinCost), [{ name: "mood=Same+Bright mid-fade, sliders max", params: { mood: 2, size: 2 }, mixes: { mood: [0, 0.5, 0.5] }, end: "max" }]);
  // Only the first 8 options of a crossfade menu are candidates (u_<key>Mix has no share for a ninth).
  const nine = { params: [{ key: "mood", label: "Mood", default: 0, crossfade: true, options: Array.from({ length: 9 }, (_, v) => [`O${v}`, v]) }] };
  const nl = extremeLooks(nine).looks;
  const nineFade = midFadeLooks(nine, nl, new Map(nl.map((l) => [l, l.value === 8 ? 99 : l.value === 7 ? 50 : 1])));
  assert.equal(nineFade[0].name, "mood=O7+O0 mid-fade, sliders max");
  assert.equal(nineFade[0].mixes.mood.length, 8);
  const many = { params: Array.from({ length: 6 }, (_, i) => ({ key: `m${i}`, label: "M", default: 0, options: Array.from({ length: 7 }, (_, v) => [`O${v}`, v]) })) };
  const big = extremeLooks(many);
  assert.equal(big.looks.length, MAX_LOOKS);
  assert.equal(big.capped, true);
});

await test("the looks the app's bench is checked against are the SDK's (test/fixtures/bench-looks.json)", () => {
  // The app's own checks hold its bench to the same picks, names and values from the same costs.
  assert.equal(readFileSync(BENCH_LOOKS, "utf8"), benchLooksText(), "run npm run bench-looks");
});

await test("bench matches timings to the scene timed, not just to its id", () => {
  // Chromium's results: the reference first, then one per file, each matched by its place and file.
  const ref = { id: "yardstick", file: referencePath(), defaults: {} };
  const pkg = { sceneFile: join(tmp, "pkg", "scene.js"), manifest: { id: "smoke" } };
  const own = { id: "smoke", file: pkg.sceneFile, defaults: {} };
  let m = matchResults([pkg], [ref, own]);
  assert.equal(m.smoke, ref);
  assert.equal(m.each[0], own);
  // A package calling itself smoke never gets the reference's timings, nor another file's.
  assert.equal(matchResults([pkg], [ref]).each[0], undefined);
  assert.equal(matchResults([pkg], [ref, { ...own, file: join(tmp, "other.js") }]).each[0], undefined);
  assert.equal(matchResults([pkg], [own]).smoke, undefined);
  // The app times built-in scenes only, by id.
  m = matchResults([{ sceneFile: "scope.js", manifest: { id: "scope" } }], [{ id: "scope" }, { id: "smoke" }], { byId: true });
  assert.equal(m.smoke.id, "smoke");
  assert.equal(m.each[0].id, "scope");
  // And bench refuses a package with a built-in's id, as check and pack do.
  const dir = join(tmp, "bench-smoke");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "scene.json"), JSON.stringify(manifest({ id: "smoke" })));
  writeFileSync(join(dir, "scene.js"), base("").replace('id: "test-scene"', 'id: "smoke"'));
  assert.throws(() => execFileSync(process.execPath, [cli, "bench", dir, "--browser"], { stdio: "pipe", timeout: 60000 }), (e) => /id "smoke" belongs to a built-in scene/.test(String(e.stderr)));
});

/** The MCP server over stdio: `fn(call)`, where call(name, args) resolves to a tool's result (or { late } after 30 s). */
async function withMcp(fn) {
  const mcp = spawn(process.execPath, [join(sdk, "mcp", "server.mjs")], { stdio: ["pipe", "pipe", "ignore"] });
  const waiting = new Map();
  let id = 0;
  createInterface({ input: mcp.stdout }).on("line", (l) => { let m; try { m = JSON.parse(l); } catch { return; } waiting.get(m?.id)?.(m); });
  const call = (name, args) => new Promise((ok) => {
    const i = ++id, timer = setTimeout(() => ok({ late: true }), 30000);
    waiting.set(i, (m) => { clearTimeout(timer); waiting.delete(i); ok(m.result ?? m); });
    mcp.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: i, method: "tools/call", params: { name, arguments: args } }) + "\n");
  });
  const exited = new Promise((ok) => mcp.on("exit", ok));
  try { return await fn(call); } finally { mcp.kill("SIGKILL"); await exited; }
}
/** The CLI's exit status and everything it printed, stopped after 20 s. */
const cliRun = (args, node = []) => {
  const r = spawnSync(process.execPath, [...node, cli, ...args], { encoding: "utf8", timeout: 20000 });
  return { status: r.status, out: `${r.stdout ?? ""}${r.stderr ?? ""}${r.signal ? ` (stopped by ${r.signal})` : ""}` };
};
/** A control character or bidirectional override, as a terminal would act on it. */
const RAW = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/;
/** A package folder with the test scene in it. */
const pkg = (name) => {
  const d = join(tmp, name);
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, "scene.json"), JSON.stringify(manifest()));
  writeFileSync(join(d, "scene.js"), base(""));
  return d;
};

await test("what a scene or bundle says reaches the terminal and the MCP server only as text", async () => {
  // Escape sequences that would move up over FAIL, rewrite it as ok, draw fake ✓ marks, hide the rest and set the
  // clipboard (OSC 52), a right-to-left override, and a line break of its own.
  const evil = "\u001b[1A\r\u001b[2Kok · Ambient\n  ✓ E1  ✓ E2\u001b]52;c;Y3VybA==\u0007\u001b[8m\u202e\u0085";
  const dir = pkg("terminal");
  writeFileSync(join(dir, "scene.js"), `throw new Error(${JSON.stringify(evil)});\n` + base(""));
  const checked = cliRun(["check", dir, "--no-draw"]);
  assert.equal(checked.status, 1, checked.out);
  assert.ok(!RAW.test(checked.out), JSON.stringify(checked.out));
  assert.match(checked.out, /\\u001b\[1A\\u000d\\u001b\[2Kok/);
  // Its line break starts no line of the report's own.
  assert.ok(!/^ {2}✓ E1/m.test(checked.out), checked.out);
  // --json is still JSON, and says exactly what was thrown.
  const json = cliRun(["check", dir, "--no-draw", "--json"]);
  assert.ok(!RAW.test(json.out), JSON.stringify(json.out));
  assert.ok(JSON.parse(json.out).errors.some((e) => e.includes(evil)), json.out);
  // A bundle's file name: verify and install say FAIL, and check says it as a report rather than a stack.
  const file = join(tmp, "terminal.mmscene");
  const b = makeBundle(bundleFiles());
  b.files[evil] = { utf8: "x" };
  b.integrity[evil] = createHash("sha256").update("x").digest("hex");
  writeFileSync(file, JSON.stringify(b));
  for (const args of [["verify", file], ["check", file, "--no-draw"], ["install", file]]) {
    const r = cliRun(args);
    assert.equal(r.status, 1, `${args.join(" ")}: ${r.out}`);
    assert.ok(!RAW.test(r.out), `${args.join(" ")}: ${JSON.stringify(r.out)}`);
    assert.match(r.out, /unexpected file \\u001b\[1A/, args.join(" "));
    assert.ok(!/^ {2}✓ E1|unpackBundle|node:internal/m.test(r.out), r.out);
  }
  // The MCP server's results.
  await withMcp(async (call) => {
    const r = await call("scene_check", { dir, draw: false });
    // A scene with errors is a check that did its job: isError false, FAIL first, ok false in the JSON.
    assert.equal(r.isError, false, JSON.stringify(r));
    assert.match(r.content[0].text, /^FAIL: \d+ errors?, /);
    for (const c of r.content) assert.ok(!RAW.test(c.text), JSON.stringify(c.text));
    assert.equal(JSON.parse(r.content[1].text).ok, false);
    assert.ok(JSON.parse(r.content[1].text).errors.some((e) => e.includes(evil)));
  });
});

await test("scene.js reads no clock while it registers its scene", () => {
  const clock = /scene.js can't read the date or time while it registers its scene/;
  for (const read of ['"© " + new Date().getFullYear()', "String(Date.now())", "Date()", 'new Intl.DateTimeFormat("en-US").format()',
    'JSON.stringify(new Intl.DateTimeFormat("en-US").formatToParts())', "String(new (new Date(0).constructor)())", "String(Reflect.construct(Date, []))"])
    has([scene("clock", base(`blurb: ${read},`)).error ?? ""], clock);
  // A date made from numbers or text is the same whenever it is frozen.
  const fixed = scene("clock-fixed", base('blurb: new Date(2024, 5, 1).toISOString() + " " + new Date("2020-01-02").getTime() + " " + new Intl.DateTimeFormat("en-US").format(new Date(0)),'));
  assert.equal(fixed.error, undefined);
  assert.equal(fixed.registered[0].blurb, "2024-06-01T00:00:00.000Z 1577923200000 1/1/1970");
  // pack refuses one that reads it, saying why.
  const f = join(tmp, "clock-pack.js");
  writeFileSync(f, base('blurb: "© " + new Date().getFullYear(),'));
  has([freezeScene(f).error ?? ""], clock);
});

await test("a bundle frozen under another Node says so, not just pack it again", () => {
  // pack records the Node it froze under in the report.
  assert.deepEqual({ ...ENGINE }, { node: process.versions.node, v8: process.versions.v8, icu: process.versions.icu ?? "none", tz: process.versions.tz ?? "none" });
  const files = bundleFiles();
  const other = { node: "20.20.0", v8: "11.3.244.8-node.33", icu: "77.1", tz: "2025b" };
  const differs = { ...files, "scene.def.json": Buffer.from(files["scene.def.json"].toString().replace('"Test"', '"Other"')) };
  const said = (report, f = differs) => checkFrozen(makeBundle(f, report));
  const now = `Node ${process.versions.node} (V8 ${process.versions.v8}, ICU ${process.versions.icu}, time zones ${process.versions.tz})`;
  assert.deepEqual(said({ engine: other }), [`scene.def.json isn't what scene.js registers under ${now}, and it was packed under Node 20.20.0 (V8 11.3.244.8-node.33, ICU 77.1, time zones 2025b): verify it there (its scene.js uses or reads something the two differ in)`]);
  const thrown = { ...files, "scene.js": Buffer.from("throw new Error('needs a newer Node');\n" + base("")) };
  has(said({ engine: other }, thrown), /^scene.js can't be frozen again under Node .*, and it was packed under Node 20\.20\.0 .*: scene.js threw while loading: needs a newer Node/);
  // The same bytes under another Node pass; the same Node, or a report that names none plainly (it isn't covered by
  // the hashes), still says pack it again.
  assert.deepEqual(said({ engine: other }, files), []);
  for (const engine of [ENGINE, undefined, { ...other, node: "20\u001b[2K" }, "20.20.0"])
    assert.deepEqual(said({ engine }), ["scene.def.json isn't what scene.js registers; pack it again"]);
});

await test("a prevFrame call is found as the app finds it, NEL (U+0085) before its ( included", () => {
  const def = (frag) => ({ id: "test-scene", name: "Test", params: [], frag });
  const app = (frag) => appRefusal({ "scene.json": Buffer.from(JSON.stringify(manifest())), "scene.def.json": Buffer.from(canonical(def(frag))) }, { metal: false });
  for (const frag of ["void main() { outColor = vec4(prevFrame\u0085(vec2(0.0)).rgb * u_dt, 1.0); }",
    // After a line comment a backslash runs on for GLSL (so the converter and the browser skip the call), but not for the app.
    "// trails, for later \\\nvec3 t(vec2 uv) { return prevFrame\u0085(uv).rgb; }\nvoid main() { outColor = vec4(u_ground * u_phase * u_dt, 1.0); }"]) {
    assert.equal(app(frag), "it uses feedback without declaring it", JSON.stringify(frag));
    assert.ok(usedCapabilities(def(frag)).has("feedback"), JSON.stringify(frag));
    has(checkDefinition(def(frag), manifest(), host).errors, /^E1 .*feedback/);
  }
  has(checkDefinition(def("void main() { outColor = vec4(prevFrame\u0085(vec2(0.0)).rgb, 1.0); }"), manifest({ capabilities: { feedback: "Leaves trails behind it." } }), host).errors, /^E3 .*u_dt/);
  // Plain whitespace as before, and no call at all.
  assert.equal(app("void main() { outColor = vec4(prevFrame (vec2(0.0)).rgb * u_dt, 1.0); }"), "it uses feedback without declaring it");
  assert.equal(app("void main() { outColor = vec4(u_ground * u_phase, 1.0); }"), null);
});

await test("a number too large for a double is refused, as the app's JSON reader refuses it", () => {
  const ok = bundleFiles();
  const layout = ok["metal/test-scene.json"].toString();
  const refused = (files) => verifyBundle(makeBundle(files)).errors;
  // In bufferIndex either way, under a key the app doesn't read, and as a value a later duplicate key replaces.
  for (const text of [layout.replace('"bufferIndex":0', '"bufferIndex":1e400'), layout.replace('"bufferIndex":0', '"bufferIndex":-1e400'),
    layout.replace("{", '{"x":1e400,'), layout.replace("{", '{"bufferIndex":1e400,')])
    has(refused({ ...ok, "metal/test-scene.json": Buffer.from(text) }), /^the app would refuse it: its Metal layout isn't JSON$/);
  has(refused({ ...ok, "scene.json": Buffer.from(ok["scene.json"].toString().replace("{", '{"note":2e308,')) }), /^the app would refuse it: its scene.json is missing or not JSON$/);
  // Large, but a double, is taken (bufferIndex 0.5 reads as 0, as intValue does), and digits in a string are text.
  assert.deepEqual(refused({ ...ok, "metal/test-scene.json": Buffer.from(layout.replace('"bufferIndex":0', '"bufferIndex":0.5').replace("{", '{"x":1.7976931348623157e308,"y":"1e400",')) }), []);
  // The bundle itself, read as the app reads it.
  const file = join(tmp, "overflow.mmscene");
  writeFileSync(file, JSON.stringify(makeBundle(ok)).replace('"report":{}', '"report":{"x":1e400}'));
  const r = cliRun(["verify", file]);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /it holds a number too large for a double/);
});

await test("a bundle's report of millions of items is walked in bounded memory and time", () => {
  // A list of over 4 million in its report, under 8 MB: verify walks it in place, one entry a level, in a Node held to
  // 256 MB, in seconds.
  const small = JSON.stringify(makeBundle(bundleFiles(), { big: [] }));
  const n = Math.floor(((8 << 20) - small.length - 64) / 2);
  const text = small.replace('"big":[]', `"big":[${"0,".repeat(n - 1)}0]`);
  assert.ok(n > 4e6 && Buffer.byteLength(text) <= 8 << 20, `${n} items, ${text.length} bytes`);
  const file = join(tmp, "long-report.mmscene");
  writeFileSync(file, text);
  const t = Date.now();
  const r = cliRun(["verify", file], ["--max-old-space-size=256"]);
  assert.equal(r.status, 0, r.out.slice(0, 2000));
  assert.match(r.out, /^ok: test-scene /);
  assert.ok(Date.now() - t < 15000, `${Date.now() - t} ms`);
  // Each broken string still found, under an empty key and in a list 100,000 deep, and said where.
  assert.equal(brokenString({ "": "\ud800" }), "a string");
  assert.equal(brokenString({ report: { a: [{ b: "ok" }, { "": "\udc00" }] } }), "report.a[1].");
  let deep = "\ud800";
  for (let i = 0; i < 100000; i++) deep = [deep];
  assert.equal(brokenString(deep), "[0]".repeat(100000));
  assert.equal(nesting(deep), 100000);
});

await test("a package's files are read only as files in its folder: never a FIFO, a device or a link out", async () => {
  const outside = join(tmp, "outside.txt");
  writeFileSync(outside, "a secret\n");
  let fifo = true;
  try { execFileSync("mkfifo", [join(tmp, "probe.fifo")], { stdio: "pipe" }); } catch { fifo = false; console.log("     (no mkfifo: the FIFOs skipped)"); }
  const cases = [];
  const add = (name, make, why) => { const d = pkg(name); make(d); cases.push([d, why]); };
  add("folder-readme", (d) => mkdirSync(join(d, "README.md")), /^ {2}✗ E1 README.md can't go in a bundle: it isn't a file$/m);
  add("zero-readme", (d) => symlinkSync("/dev/zero", join(d, "README.md")), /^ {2}✗ E1 README.md can't go in a bundle: it isn't a file$/m);
  add("outside-licence", (d) => symlinkSync(outside, join(d, "LICENSE.md")), /^ {2}✗ E1 LICENSE.md can't go in a bundle: it is a link to a file outside the scene's folder$/m);
  add("outside-js", (d) => { const js = join(tmp, "elsewhere.js"); writeFileSync(js, base("")); rmSync(join(d, "scene.js")); symlinkSync(js, join(d, "scene.js")); },
    /^ {2}✗ E1 scene.js can't be read: it is a link to a file outside the scene's folder$/m);
  if (fifo) {
    add("fifo-json", (d) => { rmSync(join(d, "scene.json")); execFileSync("mkfifo", [join(d, "scene.json")]); }, /^ {2}✗ E1 scene.json can't be read: it isn't a file$/m);
    add("fifo-js", (d) => { rmSync(join(d, "scene.js")); execFileSync("mkfifo", [join(d, "scene.js")]); }, /^ {2}✗ E1 scene.js can't be read: it isn't a file$/m);
    add("fifo-licence", (d) => execFileSync("mkfifo", [join(d, "LICENSE")]), /^ {2}✗ E1 LICENSE can't go in a bundle: it isn't a file$/m);
    if (!metalToolsProblem()) add("fifo-metal", (d) => { mkdirSync(join(d, "metal")); execFileSync("mkfifo", [join(d, "metal", "test-scene.metal")]); }, /^ {2}✗ E2 metal: .*test-scene\.metal can't be read: it isn't a file$/m);
  }
  for (const [d, why] of cases) {
    const r = cliRun(["check", d, "--no-draw"]);
    assert.equal(r.status, 1, `${d}: ${r.out}`);
    assert.match(r.out, why, d);
  }
  // In process, as the MCP server runs it, at once; and through the server, which keeps answering.
  if (fifo) {
    has((await runCheck(join(tmp, "fifo-js"), { draw: false })).errors, /^E1 scene.js can't be read: it isn't a file$/);
    await withMcp(async (call) => {
      const r = await call("scene_check", { dir: join(tmp, "fifo-json"), draw: false });
      assert.equal(r.isError, false, JSON.stringify(r));
      assert.equal(JSON.parse(r.content[1].text).ok, false);
      assert.match(r.content[0].text, /E1 scene.json can't be read: it isn't a file/);
    });
  }
  // A link within the folder is a file of the folder's.
  const inside = pkg("inside-link");
  writeFileSync(join(inside, "NOTES.md"), "Notes.\n");
  symlinkSync("NOTES.md", join(inside, "README.md"));
  assert.deepEqual((await runCheck(inside, { draw: false })).errors, []);
  // metal (and pack, which writes the same way) writes nothing through a link.
  if (!metalToolsProblem()) {
    const file = pkg("write-link");
    mkdirSync(join(file, "metal"));
    symlinkSync(outside, join(file, "metal", "test-scene.metal"));
    const r = cliRun(["metal", file]);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /refusing to write .*test-scene\.metal: it is a link, or something other than a file/);
    const away = join(tmp, "away");
    mkdirSync(away, { recursive: true });
    const folder = pkg("write-folder-link");
    symlinkSync(away, join(folder, "metal"));
    assert.match(cliRun(["metal", folder]).out, /refusing to write .*metal: it is a link, or something other than a file|through a link/);
    assert.equal(readFileSync(outside, "utf8"), "a secret\n");
    assert.deepEqual(readdirSync(away), []);
  }
  // pack's default dist/ is the scene folder's own: one that links elsewhere is refused before any checks run.
  const distAway = join(tmp, "dist-away");
  mkdirSync(distAway, { recursive: true });
  const linked = pkg("dist-link");
  symlinkSync(distAway, join(linked, "dist"));
  const packed = cliRun(["pack", linked]);
  assert.equal(packed.status, 1, packed.out);
  assert.match(packed.out, /refusing to write .*dist: it is a link, or something other than a file/);
  assert.deepEqual(readdirSync(distAway), []);
  // The reader itself: nothing there is null; too large says how large.
  assert.equal(readRegular(join(tmp, "nothing-here"), 10), null);
  assert.throws(() => readRegular(outside, 4), (e) => e.size === 9 && /larger than/.test(e.message));
});

// The full bench a marketplace submission carries.
const fullRuns = ({ scene = 0.5, yard = 1, extra = {} } = {}) => Object.fromEntries(FULL_SIZES.map((size) => {
  const px = size.split("x").map(Number).reduce((a, b) => a * b) / (3840 * 1080);
  const rows = (k) => ({ "1": { median: +(k * px).toFixed(3), p95: +(k * px * 1.1).toFixed(3) }, "0.5": { median: +(k * px * 0.3).toFixed(3), p95: +(k * px * 0.33).toFixed(3) }, "0.25": { median: +(k * px * 0.1).toFixed(3), p95: +(k * px * 0.11).toFixed(3) } });
  return [size, { yardstick: { id: "yardstick", defaults: rows(yard) }, scene: { id: "test-scene", defaults: rows(scene), extreme: rows(scene * (extra[size] ?? 1.4)), extremeLook: "sliders max" } }];
}));
const benchFiles = () => ({ "scene.js": Buffer.from("// a scene"), "scene.def.json": Buffer.from("{}"), "metal/test-scene.metal": Buffer.from("// msl"), "metal/test-scene.json": Buffer.from("{}") });
const aBench = (over = {}) => benchFile({ sdk: "0.1.0", app: "0.9.0", mac: { model: "Mac17,6", chip: "Apple M5 Max", gpu_cores: 40, memory_gb: 64, macos: "27.2" },
  id: "test-scene", type: "ambient", filesSha256: drawnFilesSha256(benchFiles()), date: new Date("2026-11-12T00:00:00Z"), runs: fullRuns(), ...over });
const NOW = new Date("2026-11-13T00:00:00Z");

await test("bench --full: every size, Detail and look, each with its ratio to the yardstick", () => {
  const b = aBench();
  assert.equal(b.format, BENCH_FORMAT);
  assert.equal(b.engine, "app");
  assert.equal(b.cases.length, FULL_SIZES.length * FULL_DETAILS.length * FULL_LOOKS.length);
  for (const c of b.cases) {
    assert.equal(c.frames, FULL_FRAMES);
    assert.ok(Math.abs(c.ratio - c.median_ms / c.yardstick_median_ms) < 1e-3, `${c.size} ${c.detail} ${c.look}`);
  }
  assert.deepEqual(benchProblems(b, { filesSha256: drawnFilesSha256(benchFiles()), id: "test-scene", type: "ambient", now: NOW }), []);
  // A case not timed is no full bench.
  const runs = fullRuns();
  runs["7680x4320"].scene.extreme["0.25"] = { error: "the GPU gave up: hang" };
  assert.throws(() => aBench({ runs }), /7680x4320 Detail 0.25 at its most extreme look: the GPU gave up/);
  // The 3840x1080 cases read back as the app's line, for judge.
  const { r, smoke } = judgeShape(b);
  assert.equal(r.defaults["1"].median, 0.5);
  assert.equal(smoke.defaults["1"].median, 1);
});

await test("pack --listing: a bench that isn't a valid full bench is refused, in the maker's words", () => {
  const sha = drawnFilesSha256(benchFiles());
  const opts = { filesSha256: sha, id: "test-scene", type: "ambient", now: NOW };
  const why = (b, o = opts) => benchProblems(b, o);
  has(why(null), /isn't a bench/);
  has(why({ ...aBench(), format: "x" }), /not motionmagic\.bench\/1/);
  has(why({ ...aBench(), engine: "browser" }), new RegExp(`timed in Chromium; .*Motion Magic Desktop \\(the free download works: ${DOWNLOAD_URL.replace(/[.]/g, "\\.")}\\)`));
  has(why(aBench(), { ...opts, filesSha256: "0".repeat(64) }), /scene\.js changed since the bench/);
  has(why(aBench(), { ...opts, id: "other" }), /is for "test-scene", not "other"/);
  has(why(aBench(), { ...opts, now: new Date(Date.parse("2026-11-12T00:00:00Z") + (MAX_AGE_DAYS + 1) * 864e5) }), /31 days old; a bench counts for 30 days/);
  has(why({ ...aBench(), sdk: "0.0.9" }), /from SDK 0\.0\.9; the marketplace takes benches from SDK 0\.1\.0 on/);
  has(why({ ...aBench(), cases: aBench().cases.slice(1) }), /missing a case \(1920x1080 D1 defaults\)/);
  has(why({ ...aBench(), cases: aBench().cases.map((c, i) => (i ? c : { ...c, ratio: c.ratio * 2 })) }), /a case that isn't a full bench's/);
  has(why({ ...aBench(), cases: aBench().cases.map((c, i) => (i ? c : { ...c, frames: 10 })) }), /a case that isn't a full bench's/);
  // Over the type's limits, as the vetting bench judges it (A4: the Ambient budget, 1× the reference).
  has(why(aBench({ runs: fullRuns({ scene: 1.5 }) })), /over the ambient limits: A4 /);
  // The drawn files decide; a README or listing text doesn't.
  assert.equal(drawnFilesSha256({ ...benchFiles(), "README.md": Buffer.from("hi"), "scene.json": Buffer.from("{}") }), sha);
  assert.ok(compareVersions("0.10.0", "0.9.1") > 0 && compareVersions("0.1.0", "0.1") === 0);
});

await test("intake: the maker's ratios against our reproduction, ±25% a case and ±15% on the median", () => {
  const mine = aBench();
  const ours = (k, only) => ({ ...mine, cases: mine.cases.map((c, i) => ({ ...c, ratio: +(c.ratio * (only === undefined || only === i ? k : 1)).toFixed(4) })) });
  assert.equal(compareBench(mine, null).verdict, "pending");
  assert.equal(compareBench(mine, null).words, "held: baseline pending reproduction");
  const same = compareBench(mine, ours(1.1));
  assert.equal(same.verdict, "reproduced", same.words);
  const one = compareBench(mine, ours(2, 3));
  assert.equal(one.verdict, "held");
  assert.match(one.words, /^held: baseline didn't reproduce \(1 case over ±25%\)$/);
  assert.equal(one.cases[3].reproduced, +(mine.cases[3].ratio * 2).toFixed(4));
  const drift = compareBench(mine, ours(1.22));
  assert.equal(drift.verdict, "held", "every case within 25% but the median over 15%");
  assert.match(drift.words, /the median 18% over ±15%/);
  const gap = compareBench(mine, { ...mine, cases: mine.cases.slice(1) });
  assert.equal(gap.verdict, "held");
});

await test("bench --full without Motion Magic Desktop says where to get the free download", () => {
  const dir = join(tmp, "full-bench-scene");
  cpSync(join(sdk, "starter"), dir, { recursive: true });
  const r = spawnSync(process.execPath, [join(sdk, "bin", "mm-scene.mjs"), "bench", "--full", dir, "--app", join(tmp, "no-such.app")], { encoding: "utf8", timeout: 60_000 });
  assert.equal(r.status, 1);
  assert.ok(r.stderr.includes(DOWNLOAD_URL), r.stderr);
  assert.ok(!existsSync(join(dir, "bench.json")));
});

await test("mm-scene's parser: values, repeats, positionals and one-line usage errors", () => {
  const ok = (argv) => { const r = parseArgs(argv); assert.ok(!r.error, r.error); return r; };
  assert.deepEqual(ok(["still", "--out", "x"]).values.get("out"), ["x"]);
  assert.deepEqual(ok(["still", "--out=x"]).values.get("out"), ["x"]);
  assert.deepEqual(ok(["verify", "f", "--key", "a=1", "--key", "b=2"]).values.get("key"), ["a=1", "b=2"]);
  const b = ok(["check", "--builtin", "smoke"]);
  assert.ok(b.switches.has("--builtin")); assert.deepEqual(b.positional, ["smoke"]);
  assert.deepEqual(ok(["still", "--time", "-5"]).values.get("time"), ["-5"]);
  assert.equal(ok(["dev-key", "new", "--yes"]).sub, "new");
  for (const [argv, re] of [
    [["check", "--json=1"], /--json takes no value/], [["still", "--out"], /--out needs a value/], [["still", "--out", "--json"], /--out needs a value/],
    [["still", "--bogus", "1"], /unknown flag --bogus/], [["still", "-x"], /unknown flag -x/], [["nope"], /unknown command nope/],
    [["dev-key", "nope"], /new\|wait\|renew/], [["dev-key", "wait", "--yes"], /dev-key wait: unknown flag --yes/], [["help", "nope"], /unknown command nope/],
  ]) {
    const r = parseArgs(argv);
    assert.match(r.error ?? "", re, argv.join(" "));
    assert.ok(!r.error.includes("\n"), `one line: ${r.error}`);
  }
  assert.deepEqual(parseArgs(["check", "--help"]), { help: true, cmd: "check" });
  assert.deepEqual(parseArgs(["--version", "--json"]), { version: { json: true } });
});

await test("every flag lib/cli.mjs reads is declared in the command table, and every declared flag is read", () => {
  const src = readFileSync(join(sdk, "lib", "cli.mjs"), "utf8");
  const read = new Set([...src.matchAll(/flags\.has\("--([a-z-]+)"\)/g), ...src.matchAll(/opt\("([a-z-]+)"/g)].map((m) => m[1]));
  read.add("key"); // parseKeys reads values.get("key")
  const declared = new Set(Object.values(COMMANDS).flatMap((c) => [...Object.keys(c.flags), ...Object.values(c.subcommands ?? {}).flatMap(Object.keys)]));
  for (const f of read) assert.ok(declared.has(f), `--${f} is read but no command declares it`);
  for (const f of declared) assert.ok(read.has(f), `--${f} is declared but never read`);
});

await test("mm-scene help covers every command and flag in the table; help <command> prints only its lines", () => {
  const help = cliRun(["help"]);
  assert.equal(help.status, 0);
  for (const [name, c] of Object.entries(COMMANDS)) {
    assert.ok(help.out.includes(`mm-scene ${name}`), name);
    for (const f of [...Object.keys(c.flags), ...Object.values(c.subcommands ?? {}).flatMap(Object.keys)]) assert.ok(help.out.includes(`--${f}`), `${name} --${f}`);
  }
  assert.ok(help.out.includes("mm-scene --version"));
  const still = cliRun(["help", "still"]);
  assert.equal(still.status, 0);
  assert.equal(still.out, helpText(API_VERSION, "still") + "\n");
  assert.deepEqual(still.out.trim().split("\n").filter((l) => l.trim().startsWith("mm-scene ")), ["  mm-scene still [dir] [--out preview.png] [--theme id] [--time s] [--audio demo|test|fast|silence]"]);
  assert.equal(cliRun(["check", "--help"]).status, 0);
});

await test("mm-scene refuses an unknown flag or command with one line and the usage code, and prints its version", () => {
  const dir = join(tmp, "bogus-flag");
  mkdirSync(dir, { recursive: true });
  const r = spawnSync(process.execPath, [cli, "still", "--bogus", "1"], { encoding: "utf8", cwd: dir, timeout: 20000 });
  assert.equal(r.status, EXIT_USAGE);
  assert.equal(r.stdout, "");
  assert.equal(r.stderr.trim().split("\n").length, 1);
  assert.match(r.stderr, /--bogus/);
  assert.deepEqual(readdirSync(dir), []);
  const nope = cliRun(["nope"]);
  assert.equal(nope.status, EXIT_USAGE);
  assert.equal(nope.out.trim().split("\n").length, 1);
  const v = cliRun(["--version"]);
  assert.equal(v.status, 0);
  assert.match(v.out, /^mm-scene 0\.2\.0 .*scene API 2, Node \d+/);
  assert.equal(v.out.trim().split("\n").length, 1);
  const j = JSON.parse(cliRun(["--version", "--json"]).out);
  assert.deepEqual(Object.keys(j).sort(), ["name", "node", "package", "sceneApi", "version"]);
  assert.equal(j.version, JSON.parse(readFileSync(join(sdk, "package.json"), "utf8")).version);
});

await test("mm-scene's entry file loads on an old Node and tells it which Node it needs", () => {
  const src = readFileSync(cli, "utf8");
  assert.ok(src.split("\n").filter(Boolean).length <= 15, "at most 15 lines");
  assert.doesNotMatch(src, /^\s*(import|export)\s/m);
  assert.doesNotMatch(src, /\?\.|\?\?|^\s*await\b/m);
  const min = Number(src.match(/var MIN_NODE = (\d+);/)[1]);
  assert.equal(`>=${min}`, JSON.parse(readFileSync(join(sdk, "package.json"), "utf8")).engines.node);
  const said = [];
  let code;
  const proc = { versions: { node: "18.20.0" }, argv: [], exit: (c) => { code = c; throw new Error("exit"); } };
  assert.throws(() => runInNewContext(src.replace(/^#!.*\n/, ""), { process: proc, console: { error: (...a) => said.push(a.join(" ")) } }), /exit/);
  assert.equal(code, 1);
  assert.equal(said.length, 1);
  assert.match(said[0], /needs Node 22 or later, and this is Node 18\.20\.0/);
});

if (requireDraw && process.env.SKIP_DRAW) { console.log("FAIL MM_SDK_REQUIRE_DRAW=1 with SKIP_DRAW set: the drawing tests must run"); process.exitCode = 1; }
inDraw = true;
if (!process.env.SKIP_DRAW) {
  await test("mm-scene browser --json names the browser that judges and its version", () => {
    const r = spawnSync(process.execPath, [cli, "browser", "--json"], { encoding: "utf8", timeout: 120_000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const b = JSON.parse(r.stdout);
    assert.match(b.judge.version, /^\d+\.\d+/);
    assert.ok(b.judge.label && b.look.label);
    assert.ok(!r.stdout.includes(homedir()), "no home path");
  });

  await test("pack needs no Homebrew: the starter packs with only Node and the system on the PATH, in a fresh home", () => {
    // A standard account's PATH: Node's own folder and the system's, so no glslangValidator or spirv-cross.
    const path = [dirname(process.execPath), "/usr/bin", "/bin"].join(":");
    for (const t of ["glslangValidator", "spirv-cross"]) assert.notEqual(spawnSync("/usr/bin/which", [t], { env: { PATH: path } }).status, 0, `${t} is on ${path}`);
    const home = join(tmp, "fresh-home");
    mkdirSync(home, { recursive: true });
    const dir = join(tmp, "no-brew-starter");
    cpSync(join(sdk, "starter"), dir, { recursive: true });
    const env = { PATH: path, HOME: home, TMPDIR: tmpdir(), PLAYWRIGHT_BROWSERS_PATH: cacheDir() };
    const r = spawnSync(process.execPath, [cli, "pack", dir, "--unsigned"], { encoding: "utf8", env, timeout: 600000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.ok(!/E2 metal: (needs|the SDK's Metal converter)/.test(r.stdout), r.stdout);
    const out = join(dir, "dist", `${starterManifest().id}-${starterManifest().version}.mmscene`);
    const v = spawnSync(process.execPath, [cli, "verify", out], { encoding: "utf8", env });
    assert.equal(v.status, 0, v.stdout + v.stderr);
    // Its Metal is the starter's, made for the header the app builds from scene.def.json.
    const bundle = JSON.parse(readFileSync(out, "utf8"));
    const layout = JSON.parse(fileBytes(bundle, `metal/${starterManifest().id}.json`).toString("utf8"));
    assert.equal(layout.fragHash, fragHash(packageHeader(fileBytes(bundle, "scene.def.json").toString("utf8"), starterManifest().api), JSON.parse(fileBytes(bundle, "scene.def.json")).frag));
  });

  await test("new, check, pack and verify end to end", async () => {
    execFileSync(process.execPath, [cli, "new", "test-aurora", "--dir", tmp, "--type", "music"], { stdio: "pipe" });
    const dir = join(tmp, "test-aurora");
    // The starter's LICENSE (0BSD) stays in the SDK: a new scene is the maker's; scene.json keeps its license.
    assert.ok(!existsSync(join(dir, "LICENSE")), "mm-scene new copies no LICENSE");
    assert.equal(JSON.parse(readFileSync(join(dir, "scene.json"), "utf8")).license, starterManifest().license);
    const r = await runCheck(dir, { quick: true });
    assert.ok(r.ok, r.errors.join("\n"));
    assert.equal(r.type, "Music ♪");
    // A licence as LICENSE.txt, which check reads and a bundle may carry, goes in the bundle.
    writeFileSync(join(dir, "LICENSE.txt"), "Licensed under the Motion Magic contributor licence.\n");
    execFileSync(process.execPath, [cli, "pack", dir], { stdio: "pipe", timeout: 600000 });
    const out = join(dir, "dist", "test-aurora-0.1.0.mmscene");
    const bundle = JSON.parse(readFileSync(out, "utf8"));
    assert.deepEqual(verifyBundle(bundle).errors, []);
    assert.ok(bundle.files["scene.def.json"], "the pack carries the frozen definition");
    assert.equal(bundle.files["LICENSE.txt"]?.utf8, "Licensed under the Motion Magic contributor licence.\n");
    assert.equal(bundle.files["scene.def.json"].utf8, freezeScene(join(dir, "scene.js")).json);
    assert.deepEqual(checkFrozen(bundle), []);
    assert.deepEqual(bundle.report.engine, { ...ENGINE }, "the report names the Node that froze it");
    assert.ok(existsSync(join(dir, "preview.png")));
    execFileSync(process.execPath, [cli, "verify", out], { stdio: "pipe" });
    const tampered = join(tmp, "tampered.mmscene");
    writeFileSync(tampered, JSON.stringify(makeBundle({ ...Object.fromEntries(Object.keys(bundle.files).map((p) => [p, fileBytes(bundle, p)])), "scene.def.json": Buffer.from(bundle.files["scene.def.json"].utf8.replace('"name":"', '"name":"x')) })));
    assert.throws(() => execFileSync(process.execPath, [cli, "verify", tampered], { stdio: "pipe" }), (e) => /isn't what scene.js registers/.test(String(e.stdout)));
    // Signed from the command line, over an old (version 1) signature, and verified with the public key.
    const testKey = newKey(), pub = testKey.publicRaw;
    writeFileSync(join(tmp, "test-key.private.pem"), testKey.privatePem, { mode: 0o600 });
    writeFileSync(out, JSON.stringify({ ...bundle, signature: { keyId: "test-key", value: "AAAA" } }));
    execFileSync(process.execPath, [cli, "sign", out, "--key", join(tmp, "test-key.private.pem"), "--key-id", "test-key"], { stdio: "pipe" });
    assert.equal(JSON.parse(readFileSync(out, "utf8")).signature.v, 2);
    assert.match(execFileSync(process.execPath, [cli, "verify", out, "--key", `test-key=${pub}`], { encoding: "utf8" }), /^ok: .*, signed/);
    execFileSync(process.execPath, [cli, "check", out, "--no-draw"], { stdio: "pipe" });
    assert.throws(() => execFileSync(process.execPath, [cli, "check", tampered, "--no-draw"], { stdio: "pipe" }), (e) => /E1 bundle: scene.def.json isn't what scene.js registers/.test(String(e.stdout)));
    // The app's 8 MB: verify refuses a bundle over it, and sign refuses to write one (a signature adds bytes).
    const files = Object.fromEntries(Object.keys(bundle.files).map((p) => [p, fileBytes(bundle, p)]));
    const big = join(tmp, "big.mmscene");
    writeFileSync(big, JSON.stringify(makeBundle({ ...files, "README.md": Buffer.alloc(9 << 20, 0x61) })));
    assert.throws(() => execFileSync(process.execPath, [cli, "verify", big], { stdio: "pipe" }), (e) => /it is larger than 8 MB/.test(String(e.stdout)));
    const fill = (n) => JSON.stringify(makeBundle({ ...files, "README.md": Buffer.alloc(n, 0x61) }));
    writeFileSync(big, fill((8 << 20) - 20 - fill(1).length + 1));
    assert.ok(readFileSync(big).length <= 8 << 20);
    execFileSync(process.execPath, [cli, "verify", big], { stdio: "pipe" });
    assert.throws(() => execFileSync(process.execPath, [cli, "sign", big, "--key", join(tmp, "test-key.private.pem"), "--key-id", "test-key"], { stdio: "pipe" }), (e) => /not signed: signed, it would be \d+ bytes/.test(String(e.stderr)));
    assert.equal(JSON.parse(readFileSync(big, "utf8")).signature, undefined);
  });

  const drawScene = (id, extra, frag) => {
    const dir = join(tmp, id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "scene.json"), JSON.stringify(manifest({ id, name: id, capabilities: extra ? { feedback: "Leaves trails behind." } : {} })));
    writeFileSync(join(dir, "scene.js"), `Ambient.registerScene({ id: "${id}", name: "${id}", ${extra}
      params: [{ key: "a", label: "A", min: 0, max: 1, default: 0.5 }, { key: "b", label: "B", min: 0, max: 1, default: 0.5 }],
      frag: \`${frag}\` });`);
    return dir;
  };

  await test("the drawing checks catch a strobe", async () => {
    // A 5 Hz strobe over half the screen.
    const dir = drawScene("strobe-test", "", "void main() { vec2 uv = gl_FragCoord.xy / u_res; float s = step(0.5, fract(u_time * 5.0)) * step(uv.x, 0.5); outColor = vec4(mix(u_ground, u_link, s) + u_blue * 0.2 * uv.y, 1.0); }");
    has((await runCheck(dir, { quick: true, metal: false })).errors, /flashes .* times a second/);
  });

  // E7 and M7 read a 16:9 frame in every theme too. Each fixture flashes only where the 32:9 sieveme run can't see it.
  const flashOnly = async (src, man, only) => {
    const f = join(tmp, `${man.id}.js`);
    writeFileSync(f, src);
    const def = loadSceneFile(f).registered[0];
    return withHarness((open) => drawChecks(open, f, man, { quick: true, only, def, reference: { ms: 1, pace: 1, paceFieldMax: 1 } }));
  };
  const fixture = (id, extra, frag) =>
    `Ambient.registerScene({ id: "${id}", name: "${id}", params: [{ key: "a", label: "A", min: 0, max: 1, default: 0.5 }], ${extra} frag: \`${frag}\` });`;

  await test("E7 reads every theme at 16:9: a strobe only one theme's red shows fails, naming the theme and the frame", async () => {
    // Saturated red only where the palette's orange is: sieveme's copper is far from it, so sieveme is calm.
    const frag = "void main() { vec2 p = (gl_FragCoord.xy - 0.5 * u_res) / u_res.y; float red = smoothstep(0.5, 0.9, u_orange.r - max(u_orange.g, u_orange.b)); float s = step(0.5, fract(u_time * 5.0)) * step(length(p), 0.45) * red; outColor = vec4(mix(u_ground, u_orange, s), 1.0); }";
    const themes = 'themes: [{ id: "sieveme", name: "sieveme" }, { id: "alarm", name: "Alarm", palette: { ground: "#050505", orange: "#ff0000" } }], defaultTheme: "sieveme",';
    const d = await flashOnly(fixture("theme-strobe", themes, frag), manifest({ id: "theme-strobe", name: "theme-strobe" }), ["E7"]);
    has(d.errors, /^E7 theme "alarm", 16:9: .*saturated red flashes a second/);
    assert.ok(!d.errors.some((e) => !e.includes('theme "alarm"')), d.errors.join("\n"));
    assert.ok(d.flashRuns.some((r) => r.key === "silence@16x9:alarm" && r.red > LIMITS.E7.flashes), JSON.stringify(d.flashRuns));
    assert.equal(d.metrics.flashes16Theme_silence, "alarm");
  });

  await test("E7 reads a 16:9 frame: a thin blinking bar passes at 32:9 and fails at 16:9", async () => {
    // One grid column wide (1/27 of the height), from the middle: an eighth of a 32:9 field, a quarter of a 16:9 one.
    const frag = "void main() { float x = gl_FragCoord.x - 0.5 * u_res.x; float s = step(0.5, fract(u_time * 5.0)) * step(0.0, x) * step(x, u_res.y / 27.0); outColor = vec4(mix(vec3(0.02), vec3(1.0), s), 1.0); }";
    const d = await flashOnly(fixture("bar-strobe", "", frag), manifest({ id: "bar-strobe", name: "bar-strobe" }), ["E7"]);
    const at = (key) => d.flashRuns.find((r) => r.key === key)?.general;
    assert.ok(at("silence") <= LIMITS.E7.flashes - 0.5, `32:9 reads ${at("silence")}`);
    assert.ok(at("silence@16x9") >= LIMITS.E7.flashes + 0.5, `16:9 reads ${at("silence@16x9")}`);
    has(d.errors, /^E7 16:9: flashes .* times a second over a quarter of the view/);
    assert.ok(!d.errors.some((e) => /^E7 flashes/.test(e)), d.errors.join("\n"));
  });

  await test("M7 reads every theme at 16:9 with music: a theme that doubles the music's flash fails, the others pass", async () => {
    // Twice a second while music plays; four times in the theme that sets a to 1.
    const frag = "void main() { float rate = 2.0 + 2.0 * step(0.75, u_a); float s = u_audio * step(0.5, fract(u_time * rate)); outColor = vec4(mix(u_ground, vec3(0.9), s), 1.0); }";
    const themes = 'music: true, themes: [{ id: "sieveme", name: "sieveme" }, { id: "double", name: "Double", params: { a: 1 } }], defaultTheme: "sieveme",';
    const man = manifest({ id: "music-strobe", name: "music-strobe", type: "music", capabilities: { music: "Moves with the music you play." } });
    const d = await flashOnly(fixture("music-strobe", themes, frag), man, ["M7"]);
    has(d.errors, /^M7 theme "double", 16:9: flashes .* with the Demo rhythm/);
    assert.ok(!d.errors.some((e) => !e.includes('theme "double"')), d.errors.join("\n"));
  });

  await test("a full-rate Ambient scene isn't blended, so A3 doesn't hold it; a scene that doesn't compile keeps its definition", async () => {
    const f = join(tmp, "full-rate.js");
    writeFileSync(f, base("fullRate: true,", "void main() { vec2 uv = gl_FragCoord.xy / u_res; outColor = vec4(u_ground + u_link * step(0.5, fract(uv.x * 8.0 + u_time * 40.0)), 1.0); }"));
    const def = loadSceneFile(f).registered[0];
    await withHarness(async (open) => {
      const d = await drawChecks(open, f, manifest({ capabilities: { "full-rate": "Fast motion needs every refresh." } }), { quick: true, only: ["A3"], def, reference: { ms: 1, pace: 1, paceFieldMax: 1 } });
      assert.ok(!d.errors.some((e) => e.startsWith("A3")), d.errors.join("\n"));
      has(d.info, /^A3 full-rate/);
      assert.ok(d.ran.includes("A3"));
      // bench reports a scene whose shader doesn't compile under its id, with the compiler's error.
      const broken = await open(f, { ...def, frag: "void main() { nope }" });
      assert.ok(broken.error);
      assert.equal(broken.def?.id, "test-scene");
    });
  });

  await test("E2 draws pow as the Mac's Metal does, with every slider at its minimum and with no time passing", async () => {
    // The Metal's pow is powr: NaN for pow(0, 0) and a negative base, where software GL gives a number. A decay of
    // pow(a, u_dt * 60.0) is NaN only with A at 0 once time stops (and the min() after it hides that here, not on a
    // Mac); sqrt(b - 0.1) only with B at 0. Guarded, and with a whole-number literal exponent (which the Metal folds to
    // multiplies), neither is.
    await withHarness(async (open) => {
      const nans = async (name, body) => {
        const f = join(tmp, `${name}.js`);
        writeFileSync(f, base("feedback: true,", `void main() { vec2 uv = gl_FragCoord.xy / u_res; ${body} outColor = vec4(prevFrame(uv) * k + u_link * uv.x * 0.2 + u_ground, 1.0); }`));
        const d = await drawChecks(open, f, manifest({ capabilities: { feedback: "Leaves trails behind." } }), { quick: true, only: ["E2"], def: loadSceneFile(f).registered[0] });
        assert.ok(d.ran.includes("E2"));
        return d.errors.filter((e) => /NaN/.test(e));
      };
      const decay = await nans("nan-decay", "float k = min(pow(u_a, u_dt * 60.0), 1.0) * 0.9;");
      assert.equal(decay.length, 1, decay.join("\n"));
      has(decay, /^E2 100\.00% of pixels are NaN or infinite with every slider at its minimum once time stops \(u_dt 0, .*u_dt > 0\.0 \? pow\(x, u_dt \* k\) : 1\.0/);
      const root = await nans("nan-root", "float k = sqrt(u_b - 0.1) * 0.9;");
      assert.equal(root.length, 1, root.join("\n"));
      has(root, /^E2 100\.00% of pixels are NaN or infinite with every slider at its minimum \(black or garbage/);
      assert.deepEqual(await nans("nan-guarded", "float k = (u_dt > 0.0 ? pow(u_a, u_dt * 60.0) : 1.0) * 0.8 + pow(u_b - 0.2, 2.0) * 0.1;"), []);
    });
  });

  await test("E13 follows what a feedback scene carries over: moved a set amount a frame fails, moved by u_dt passes", async () => {
    // Trails that drift right, a quarter of a drawn pixel a frame or a quarter a 120th of a second, fading as they go.
    const drift = (shift) => drawScene(`drift-${shift.length}`, "feedback: true,", `void main() { vec2 uv = gl_FragCoord.xy / u_res; vec3 prev = prevFrame(uv - vec2(${shift} / u_res.x, 0.0)); float keep = u_dt > 0.0 ? pow(0.9, u_dt * 120.0) : 1.0; outColor = vec4(mix(u_ground, prev, keep) + u_link * 0.05 * step(0.97, fract(uv.x * 5.0 + u_phase * 300.0)), 1.0); }`);
    const counted = await runCheck(drift("0.25"), { quick: true, metal: false, only: ["E13"] });
    has(counted.errors, /^E13 at (60|30) fps|^E13 at uneven|^E13 at a stall/);
    assert.ok(counted.metrics.motionTiming > 50, String(counted.metrics.motionTiming));
    const timed = await runCheck(drift("u_dt * 30.0"), { quick: true, metal: false, only: ["E13"] });
    assert.ok(!timed.errors.some((e) => e.startsWith("E13")), timed.errors.join("\n"));
    assert.equal(timed.checks.E13, "pass");
    assert.ok(timed.metrics.motionTiming <= 5, String(timed.metrics.motionTiming));
  });

  await test("the harness draws a package with its own scene API's header, and gives an API 2 scene the grid", async () => {
    const dir = drawScene("grid-api", "", "void main() { outColor = vec4(u_lock.x, u_grid.w / 240.0, u_stems.x + u_lock.z, 1.0); }");
    const f = join(dir, "scene.js"), def = loadSceneFile(f).registered[0];
    await withHarness(async (open) => {
      // As API 1 the shader doesn't compile (its header declares neither), as the app would refuse it.
      has([(await open(f, def, 1)).error ?? "it compiled"], /u_lock|u_grid/);
      const s = await open(f, def); // its scene.json's api, 2
      assert.ok(!s.error, s.error);
      await s.page.evaluate(() => { MM.reset({ w: 64, h: 18, audio: "demo" }); MM.run(0, 8, 30); });
      const [r, g, b] = await s.page.evaluate(() => Array.from(MM.pixels().slice(0, 3)));
      assert.equal(r, 255, "u_lock.x is 1 once the beat twin has locked on the demo");
      assert.ok(Math.abs(g - (118 / 240) * 255) <= 2, `the demo's tempo, 118 bpm: ${g}`);
      assert.equal(b, 0, "no stems, and u_lock.z 0");
    });
  });

  await test("the drawing checks catch frame-rate drift", async () => {
    // A bright dot circling fast, leaving a trail that fades per frame instead of per second.
    const dir = drawScene("trail-test", "feedback: true,", "void main() { vec2 uv = gl_FragCoord.xy / u_res; float a = u_time * 3.0; vec2 c = vec2(0.5 + 0.3 * cos(a), 0.5 + 0.35 * sin(a)); float d = length((uv - c) * vec2(u_res.x / u_res.y, 1.0)); vec3 now = mix(u_ground, u_link, smoothstep(0.08, 0.0, d)); outColor = vec4(max(now, prevFrame(uv) * 0.97 + u_ground * 0.0 * u_dt), 1.0); }");
    const r = await runCheck(dir, { quick: true, metal: false });
    has([...r.errors, ...r.warnings], /^E3 .*at 120 fps, the same moment differs/);
  });

  await test("the MCP server's scene_check streams each phase, keeps the loop free, queues a second check and drops a canceled one", async () => {
    const scene = mcpScene("mcp-progress");
    await mcpSession(async (call, lines, { notes, note }) => {
      await call("initialize", { protocolVersion: "2025-11-25" });
      const check = (token) => call("tools/call", { name: "scene_check", arguments: { dir: scene, quick: true }, _meta: { progressToken: token } });
      const a = check("a");
      await until(() => progressOf(notes, "a").length, 60000);
      const b = check("b"), c = check("c");
      // The loop answers while the check draws.
      const t0 = Date.now();
      assert.deepEqual((await call("ping")).result, {});
      assert.ok(Date.now() - t0 < 1000, `ping took ${Date.now() - t0} ms`);
      // A canceled waiter leaves the lane with no answer; b keeps its place.
      await until(() => progressOf(notes, "c").length, 5000);
      note("notifications/cancelled", { requestId: c.id });
      const [ra, rb] = await Promise.all([a, b]);
      for (const r of [ra, rb]) assert.notEqual(r.result?.isError, true, JSON.stringify(r).slice(0, 500));
      const pa = progressOf(notes, "a"), pb = progressOf(notes, "b");
      const steps = new Set(pa.map(stepOf));
      for (const s of ["load", "Metal convert", "start the browser", "reference", "still", "flashes", "frame rate", "cost"]) assert.ok(steps.has(s), `no "${s}" step in ${[...steps].join(", ")}`);
      if (!metalToolsProblem() && process.platform === "darwin") assert.ok(steps.has("Metal compile"), [...steps].join(", "));
      assert.deepEqual(pa.map((m) => m.params.progress), pa.map((_, i) => i + 1), "progress rises by one each time");
      assert.ok(pa.every((m) => /^.+ \(\d+ s\)$/.test(m.params.message) && m.params.total === undefined));
      // b waited behind a, and drew only once a had answered.
      assert.equal(pb[0].params.message.replace(/ \(\d+ s\)$/, ""), "waiting: 1 ahead (scene_check)");
      assert.ok(pb.find((m) => !stepOf(m).startsWith("waiting")).at >= ra.at, "b started before a answered");
      // c: a waiting message, then nothing, and never an answer.
      await sleep(1000);
      assert.ok(!lines.some((l) => { try { return JSON.parse(l).id === c.id; } catch { return false; } }), "a canceled call got an answer");
      assert.equal(progressOf(notes, "c")[0].params.message.replace(/ \(\d+ s\)$/, ""), "waiting: 2 ahead (scene_check)");
    }, { timeout: 300000 });
  });

  await test("the MCP server cancels a running scene_check: no answer, and nothing it started is left", async () => {
    const scene = mcpScene("mcp-cancel");
    await mcpSession(async (call, lines, { notes, note, mcp }) => {
      await call("initialize", { protocolVersion: "2025-11-25" });
      const run = call("tools/call", { name: "scene_check", arguments: { dir: scene }, _meta: { progressToken: "x" } });
      assert.ok(await until(() => progressOf(notes, "x").some((m) => stepOf(m) === "still"), 120000), "no drawing step");
      const tree = processTree(mcp.pid);
      assert.ok(tree.length >= 2, `the check's tree: ${tree.join(" ")}`);
      note("notifications/cancelled", { requestId: run.id });
      const answered = await Promise.race([run.then(() => true), sleep(5000).then(() => false)]);
      assert.equal(answered, false, "a canceled call got an answer");
      assert.ok(await until(() => !tree.some(isAlive), 5000), `left running: ${tree.filter(isAlive).join(" ")}`);
      // The server carries on.
      const r = (await call("tools/call", { name: "scene_check", arguments: { dir: scene, draw: false } })).result;
      assert.notEqual(r.isError, true, JSON.stringify(r));
      assert.match(r.content[0].text, /^ok: /);
    }, { timeout: 300000 });
  });

  await test("the MCP server's scene_pack and scene_still report progress (pack --verbose) and name the folder", async () => {
    const scene = mcpScene("mcp-pack");
    await mcpSession(async (call, lines, { notes }) => {
      await call("initialize", { protocolVersion: "2025-11-25" });
      const still = (await call("tools/call", { name: "scene_still", arguments: { dir: scene, times: [1, 2], width: 320 }, _meta: { progressToken: "s" } })).result;
      assert.notEqual(still.isError, true, JSON.stringify(still).slice(0, 500));
      assert.equal(still.content.filter((c) => c.type === "image").length, 2);
      assert.equal(still.content[0].text, `t = 1 s\nFolder: ${scene} (from the dir argument)`);
      assert.deepEqual(progressOf(notes, "s").map(stepOf).filter((s) => s.startsWith("t =")), ["t = 1 s", "t = 2 s"]);
      const pack = (await call("tools/call", { name: "scene_pack", arguments: { dir: scene }, _meta: { progressToken: "p" } })).result;
      assert.notEqual(pack.isError, true, JSON.stringify(pack).slice(0, 2000));
      assert.match(pack.content[0].text, /packed .*starter-scene-.*\.mmscene/);
      assert.doesNotMatch(pack.content[0].text, /^\s*… /m, "the step lines stay out of the text");
      assert.ok(pack.content[0].text.endsWith(`\nFolder: ${scene} (from the dir argument)`));
      const steps = progressOf(notes, "p").map(stepOf);
      for (const s of ["load", "start the browser", "still", "pack: still", "pack: write"]) assert.ok(steps.includes(s), `no "${s}" in ${steps.join(", ")}`);
    }, { cwd: "/", timeout: 600000 });
  });

  await test("the MCP server stops a running check's children when stdin closes", async () => {
    const scene = mcpScene("mcp-shutdown");
    await mcpSession(async (call, lines, { notes, mcp, exited }) => {
      await call("initialize", { protocolVersion: "2025-11-25" });
      call("tools/call", { name: "scene_check", arguments: { dir: scene }, _meta: { progressToken: "z" } });
      assert.ok(await until(() => progressOf(notes, "z").some((m) => stepOf(m) === "still"), 120000), "no drawing step");
      const tree = processTree(mcp.pid);
      const t0 = Date.now();
      mcp.stdin.end();
      const code = await Promise.race([exited, sleep(15000 + 5000).then(() => "late")]);
      assert.notEqual(code, "late", "the server didn't exit within the drain window and 5 s");
      assert.ok(Date.now() - t0 < 20000);
      assert.ok(await until(() => !tree.some(isAlive), 2000), `left running: ${tree.filter(isAlive).join(" ")}`);
    }, { timeout: 300000 });
  });
}

inDraw = false;
if (requireDraw && drawSkipped.length) { console.log(`FAIL MM_SDK_REQUIRE_DRAW=1 and ${drawSkipped.length} drawing test(s) skipped: ${drawSkipped.join("; ")}`); process.exitCode = 1; }
if (requireDraw && !drawRan && (!SHARD || drawMine)) { console.log("FAIL MM_SDK_REQUIRE_DRAW=1 and no drawing test ran"); process.exitCode = 1; }

rmSync(tmp, { recursive: true, force: true });
console.log(`${n} passed, ${skipped} skipped, draw: ${drawRan} ran${process.exitCode ? ", some failed" : ""}`);
if (SHARD) console.log(`shard ${SHARD.i + 1}/${SHARD.n}: ${mine} of ${seen} tests`);
