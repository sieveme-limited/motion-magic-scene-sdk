// mm-scene's commands; bin/mm-scene.mjs checks the Node version and calls main. The commands and their flags are
// declared in lib/commands.mjs.
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, cpSync, statSync, lstatSync, realpathSync, mkdtempSync, rmSync, openSync, fstatSync, readSync, closeSync, constants as fsc } from "node:fs";
import { join, dirname, resolve, basename, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { homedir, platform, tmpdir } from "node:os";
import { runCheck, formatReport, locate, shown, shownLine } from "./check.mjs";
import { makeBundle, verifyBundle, signBundle, unpackBundle, fileBytes, MAX_BYTES } from "./bundle.mjs";
import { freezeScene, checkFrozen, ENGINE } from "./freeze.mjs";
import { ID_RE, validId, nesting, MAX_NESTING, readRegular } from "./manifest.mjs";
import { overflows } from "./app.mjs";
import { loadApiHost, loadSceneFile, packageHeader } from "./scene.mjs";
import { toMetal, fragHash } from "./metal.mjs";
import { withHarness, reference } from "./render.mjs";
import { still } from "./still.mjs";
import { CAPABILITIES, FEEDS, TYPES, TAGS, API_VERSION, BUILT_IN_IDS, notYet } from "./catalog.mjs";
import { servePreview } from "./preview.mjs";
import { parseArgs, helpText, EXIT_USAGE, EXIT_ENV } from "./commands.mjs";
import { browserInfo, installPinned, pinned, pinnedInCache, cacheDir, tilde } from "./browser.mjs";
import { doctor, formatDoctor, appVersion } from "./doctor.mjs";
import { findApp, benchApp, benchBrowser, judge, formatBench, matchResults, yardstickWeb, YARDSTICK, isStoreEdition, appWeb } from "./bench.mjs";
import { BENCH_FILE, FULL_SIZES, FULL_FRAMES, DOWNLOAD_URL, benchFile, benchProblems, drawnFilesSha256, thisMac } from "./baseline.mjs";
import { STANDARD, explain } from "./standard.mjs";
import { KEY_TEXT, strayKeys, caName, readCert, secondsOf, dateOf, state as keyWindow } from "./devkey.mjs";
import { macKeychain } from "./keychain.mjs";
import {
  realDeps, devKeyNew, devKeyWait, devKeyRenew, devKeyInstall, devKeyStatusCommand, devKeyRevoke, packSigning, installScene, trustedHere,
} from "./devkey-commands.mjs";

const sdk = join(dirname(fileURLToPath(import.meta.url)), "..");
const SDK_VERSION = JSON.parse(readFileSync(join(sdk, "package.json"), "utf8")).version;
// The arguments, as lib/commands.mjs parsed them (main sets them once per run).
let cmd, flags, values, positional;
const opt = (name, d) => values.get(name)?.[0] ?? d;
const fail = (msg, code = 1) => { console.error(msg); process.exit(code); };
const usageFail = (msg) => { console.error(msg); process.exit(EXIT_USAGE); };
// What a stranger's scene or bundle says (a thrown message, a file name, an id) reaches this terminal only as text: its
// control characters and bidirectional overrides are written out as \uXXXX (lib/check.mjs shown), in everything the CLI
// prints. The CLI's own line breaks and tabs stay; each message in a list of them is one line (shownLine).
for (const k of ["log", "error", "warn"]) { const out = console[k].bind(console); console[k] = (...a) => out(...a.map((x) => (typeof x === "string" ? shown(x) : x))); }
const listed = (errors) => errors.map(shownLine).join("\n  ");

const HELP = helpText(API_VERSION);

export async function main(argv) {
  const a = parseArgs(argv);
  if (a.error) { console.error(a.error); process.exit(EXIT_USAGE); }
  if (a.help) { console.log(helpText(API_VERSION, a.cmd)); return; }
  if (a.version) {
    const v = { name: "mm-scene", package: "motionmagic-scene-sdk", version: SDK_VERSION, sceneApi: API_VERSION, node: process.versions.node };
    console.log(a.version.json ? JSON.stringify(v) : `mm-scene ${v.version} (${v.package}), scene API ${v.sceneApi}, Node ${v.node}`);
    return;
  }
  ({ cmd, switches: flags, values } = a);
  positional = a.sub ? [a.sub, ...a.positional] : a.positional;
  // A throw that escapes a command is printed as everything else is, through the filter above: a friendly one (it says
  // what to do) as its message alone, any other with its stack.
  try { await run(); } catch (e) { fail(e?.friendly ? e.message : String(e?.stack ?? e), e?.exitCode ?? 1); }
}

async function run() {
  switch (cmd) {
    case "new": return cmdNew();
    case "check": return cmdCheck();
    case "preview": {
      const port = Number(opt("port", 5178));
      return servePreview(resolve(positional[0] ?? "."), port).catch((e) => fail(e.code === "EADDRINUSE" ? `port ${port} is already in use; pick another with --port` : `the preview couldn't start: ${e.message}`));
    }
    case "still": return cmdStill();
    case "metal": return cmdMetal();
    case "pack": return cmdPack();
    case "verify": return cmdVerify();
    case "install": return cmdInstall();
    case "dev-key": return cmdDevKey();
    case "sign": return cmdSign();
    case "catalog": return cmdCatalog();
    case "bench": return cmdBench();
    case "standard": return cmdStandard();
    case "browser": return cmdBrowser();
    case "doctor": return cmdDoctor();
    default: fail(`unknown command ${cmd}\n\n${HELP}`); // parseArgs refuses one first
  }
}

function cmdNew() {
  const id = positional[0];
  if (!id || !ID_RE.test(id)) fail("mm-scene new <id>: a lower-case id like northern-lights");
  const dir = resolve(opt("dir", "."), id);
  if (existsSync(dir)) fail(`${dir} already exists`);
  const type = opt("type", "ambient");
  if (!(type in TYPES)) fail(`--type must be ${Object.keys(TYPES).join(" or ")}`);
  // The starter's LICENSE (0BSD) covers the starter inside the SDK; a new scene is the maker's, so it isn't copied.
  const starter = join(sdk, "starter");
  cpSync(starter, dir, { recursive: true, filter: (src) => src !== join(starter, "LICENSE") });
  const name = id.split("-").map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");
  for (const f of readdirSync(dir, { recursive: true })) {
    const p = join(dir, f);
    if (!statSync(p).isFile() || !/\.(json|js|md)$/.test(p)) continue;
    writeFileSync(p, readFileSync(p, "utf8").replaceAll("starter-scene", id).replaceAll("Starter Scene", name));
  }
  const m = JSON.parse(readFileSync(join(dir, "scene.json"), "utf8"));
  m.type = type;
  if (type === "music") {
    m.capabilities.music = "Swells and drifts with the music you play.";
    const js = join(dir, "scene.js");
    writeFileSync(js, readFileSync(js, "utf8").replace("  // music: true,", "  music: true,")
      .replace(/float music = 0\.0;.*$/m, "float music = u_level; // loudness, leveled and eased by the app (0 in silence): quiet and loud music both swell it"));
  }
  writeFileSync(join(dir, "scene.json"), JSON.stringify(m, null, 2) + "\n");
  // The SDK this package uses, so the folder's npm scripts and `npx --no-install mm-scene` find it.
  const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  pkg.devDependencies["motionmagic-scene-sdk"] = `file:${sdk}`;
  writeFileSync(join(dir, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
  console.log(`made ${dir}\n  cd ${id} && npm install && npm run preview`);
}

/** Options every check takes from the command line. --verbose prints each step; --only E7,M7 runs just those. */
const checkOpts = () => ({
  quick: flags.has("--quick"), strict: flags.has("--strict"), draw: !flags.has("--no-draw"),
  only: opt("only")?.split(",").map((x) => x.trim().toUpperCase()),
  log: flags.has("--verbose") ? (step) => process.stderr.write(shown(`  … ${step}\n`)) : undefined,
});

/** The Motion Magic repo around this SDK, for --builtin; outside it, the command fails saying so. */
const repoRoot = () => (existsSync(join(sdk, "..", "web", "scenes", "index.js")) ? join(sdk, "..") : fail("--builtin runs inside the Motion Magic repo"));

async function cmdCheck() {
  if (flags.has("--builtin")) {
    const which = positional[0] ?? "all";
    const root = repoRoot();
    const slugs = which === "all" ? readdirSync(join(root, "web", "scenes")).filter((f) => f.endsWith(".js") && f !== "index.js").map((f) => f.slice(0, -3)) : [which];
    let failed = 0;
    const reports = [];
    await withHarness(async (open) => {
      const ref = flags.has("--no-draw") ? undefined : await reference(open, { quick: flags.has("--quick") });
      for (const s of slugs) {
        const r = await runCheck(join(root, "web", "scenes", `${s}.js`), { builtIn: true, open, reference: ref, ...checkOpts() });
        reports.push(r);
        if (!flags.has("--json")) console.log(formatReport(r));
        if (!r.ok) failed++;
      }
    }, { gpu: flags.has("--gpu") });
    if (flags.has("--json")) console.log(JSON.stringify(reports.map(({ _metal, ...r }) => r), null, 2));
    process.exit(failed ? 1 : 0);
  }
  let dir = resolve(positional[0] ?? ".");
  // A bundle: its files checked as the app checks them, its frozen definition against its scene.js, then the package
  // itself, unpacked into a temporary folder.
  let bundled = null, frozen;
  if (dir.endsWith(".mmscene")) {
    const v = verifyFile(dir);
    if (!v.bundle || !v.manifest) fail(`FAIL\n  ${listed(v.errors)}`);
    bundled = v.errors.filter((e) => !e.startsWith("signed by an unknown key")).map((e) => `E1 bundle: ${e}`);
    // The definition the app loads is the bundle's own scene.def.json: that is what is checked, converted and drawn,
    // not another run of its scene.js.
    const json = fileBytes(v.bundle, "scene.def.json")?.toString("utf8");
    if (json !== undefined) frozen = bundledDefinition(json);
    dir = mkdtempSync(join(tmpdir(), "mm-scene-check-"));
    // A path it may not hold (one verifyFile has named already) is a FAIL report, and leaves no temporary folder.
    try { unpackBundle(v.bundle, dir); }
    catch (e) { rmSync(dir, { recursive: true, force: true }); fail(`FAIL\n  ${listed(bundled.length ? bundled : [`E1 bundle: ${e.message}`])}`); }
  }
  const r = await runCheck(dir, { ...checkOpts(), listing: flags.has("--listing"), gpu: flags.has("--gpu"), frozen });
  if (bundled?.length) { r.errors.unshift(...bundled); r.ok = false; }
  if (bundled) rmSync(dir, { recursive: true, force: true });
  delete r._metal;
  console.log(flags.has("--json") ? JSON.stringify(r, null, 2) : formatReport(r));
  process.exit(r.ok ? 0 : 1);
}

/** A bundle's scene.def.json as runCheck's `frozen`: { json, def }, or { error } where the app couldn't read it. */
function bundledDefinition(json) {
  let def;
  // Without the keys that mean something to a JavaScript object, as a definition from the sandbox comes.
  try { def = JSON.parse(json, (k, v) => (k === "__proto__" || k === "constructor" || k === "prototype" ? undefined : v)); }
  catch { return { error: "scene.def.json is not JSON" }; }
  if (!def || typeof def !== "object" || Array.isArray(def)) return { error: "scene.def.json isn't one scene's definition" };
  if (nesting(def) > MAX_NESTING) return { error: `scene.def.json nests lists and objects more than ${MAX_NESTING} deep, which the app's JSON reader refuses` };
  return { json, def };
}

async function cmdStill() {
  const dir = resolve(positional[0] ?? ".");
  const out = opt("out") ? resolve(opt("out")) : inside(dir, "preview.png");
  const png = await still(join(dir, "scene.js"), { theme: opt("theme"), time: Number(opt("time", 300)), audio: opt("audio", "demo") });
  if (png.error) fail(png.error);
  writeFileSync(out, png);
  console.log(`wrote ${out}`);
}

/**
 * `dir/rel`, refusing any path that would land outside `dir`: by its name, or through a link in the folder (a metal/ or
 * preview.png that links elsewhere would have it written wherever that points). What is there already must be a plain
 * file or folder, never a link, a FIFO (a write would wait for a reader for ever) or a device.
 */
function inside(dir, ...rel) {
  const p = resolve(dir, ...rel);
  const refuse = (why) => fail(`refusing to write ${p}: ${why}`);
  if (!p.startsWith(resolve(dir) + sep)) refuse(`it is outside ${dir}`);
  let at = p, st;
  for (;;) { try { st = lstatSync(at); break; } catch { if (at === dirname(at)) break; at = dirname(at); } }
  if (at === p && st && !st.isFile() && !st.isDirectory()) refuse("it is a link, or something other than a file");
  const root = realpathSync(dir), real = realpathSync(at);
  if (real !== root && !real.startsWith(root + sep)) refuse(`it is outside ${dir}, through a link`);
  return p;
}

/** Writes metal/<id>.metal and .json for the scene in dir; the id must be scene.json's and a plain one. */
function writeMetal(dir) {
  const loaded = loadSceneFile(join(dir, "scene.js"));
  if (loaded.error) fail(loaded.error);
  const def = loaded.registered[0];
  if (!def) fail("scene.js registered no scene");
  const { manifest } = locate(dir);
  if (!validId(def.id)) fail(`scene.js's id ${JSON.stringify(def.id)} isn't a plain scene id (lower-case letters, digits and single hyphens)`);
  if (def.id !== manifest?.id) fail(`scene.js's id "${def.id}" must be scene.json's ("${manifest?.id}")`);
  const api = loadApiHost(manifest.api);
  if (!api) fail(`scene.json's api ${JSON.stringify(manifest.api)} isn't a scene API this SDK knows; update the SDK`);
  const m = toMetal(def, api);
  if (m.error) fail(`metal: ${m.error}`);
  mkdirSync(inside(dir, "metal"), { recursive: true });
  writeFileSync(inside(dir, "metal", `${def.id}.metal`), m.metal);
  writeFileSync(inside(dir, "metal", `${def.id}.json`), JSON.stringify(m.layout, null, 2) + "\n");
  return { def, layout: m.layout };
}

function cmdMetal() {
  const dir = resolve(positional[0] ?? ".");
  const { def, layout } = writeMetal(dir);
  console.log(`${def.id}: ok (${layout.size} bytes of uniforms)`);
}

/** The CLI's world for the dev-key code: the keychain on a Mac, the terminal's answers. */
function devDeps() {
  const ask = async (q) => {
    const { createInterface } = await import("node:readline/promises");
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    try { return await rl.question(q); } finally { rl.close(); }
  };
  return realDeps({ store: platform() === "darwin" ? macKeychain() : undefined, ask });
}

async function cmdDevKey() {
  const [sub, ...more] = positional;
  const deps = devDeps();
  const host = opt("host");
  switch (sub) {
    case "new": return devKeyNew(deps, { name: opt("name"), host, noOpen: flags.has("--no-open"), noWait: flags.has("--no-wait"), yes: flags.has("--yes") });
    case "wait": return devKeyWait(deps, { host });
    case "renew": return devKeyRenew(deps, { host, install: flags.has("--install"), app: opt("app") });
    case "install": return devKeyInstall(deps, { app: opt("app"), out: opt("out") ? resolve(opt("out")) : undefined });
    case "status": return devKeyStatusCommand(deps, { dir: resolve(more[0] ?? "."), online: flags.has("--online"), json: flags.has("--json"), host });
    case "revoke": return devKeyRevoke(deps, { yes: flags.has("--yes"), host });
    default: fail(`mm-scene dev-key new|wait|renew|install|status|revoke\n\n${HELP}`);
  }
}

async function cmdPack() {
  const dir = resolve(positional[0] ?? ".");
  const listing = flags.has("--listing");
  // How it will be signed, settled first: a key without its certificate is refused before minutes of checks.
  const signing = packSigning(devDeps(), { unsigned: flags.has("--unsigned") });
  // What the app loads: the definition frozen from two fresh runs of scene.js (lib/freeze.mjs). Refused here, in
  // seconds, before minutes of drawing checks; the checks then check the same definition.
  const frozen = existsSync(join(dir, "scene.js")) ? freezeScene(join(dir, "scene.js")) : null;
  if (frozen?.error) fail(`not packed: ${frozen.error}`);
  // The default dist/ is checked against the scene's folder (before the drawing checks, and made only once they pass): a
  // dist that links elsewhere would have the bundle written there. An --out folder is the user's own choice.
  const outDir = opt("out") ? resolve(opt("out")) : inside(dir, "dist");
  let png;
  const log = checkOpts().log ?? (() => {});
  const r = await runCheck(dir, { strict: true, listing, frozen: frozen ?? undefined, gpu: flags.has("--gpu"), log, stillOut: async (b) => { log("pack: still"); png = b; } });
  console.log(formatReport(r));
  if (!r.ok) fail("not packed: fix the errors above");
  const { manifest } = locate(dir);
  if (!r._metal) fail("not packed: the Metal conversion couldn't run (E2 metal above says why)");
  if (frozen.def.id !== manifest.id) fail(`not packed: scene.js's id "${frozen.def.id}" isn't scene.json's "${manifest.id}"`);
  // The app makes the header from scene.def.json and its API's pinned header, then matches the Metal's fragHash to it.
  const header = packageHeader(frozen.json, manifest.api);
  if (header === null || fragHash(header, frozen.def.frag) !== r._metal.layout.fragHash) fail("not packed: the app would make a different shader header from scene.def.json than the Metal was made with; check that scene.js registers the same scene every time");
  log("pack: write");
  mkdirSync(inside(dir, "metal"), { recursive: true });
  writeFileSync(inside(dir, "metal", `${manifest.id}.metal`), r._metal.metal);
  writeFileSync(inside(dir, "metal", `${manifest.id}.json`), JSON.stringify(r._metal.layout, null, 2) + "\n");
  if (png) writeFileSync(inside(dir, "preview.png"), png);
  const files = { "scene.def.json": Buffer.from(frozen.json) };
  // Each only as a file in the folder (never a FIFO, a device or a link out), as check read it.
  for (const p of ["scene.json", "scene.js", `metal/${manifest.id}.metal`, `metal/${manifest.id}.json`, "preview.png", "LICENSE", "LICENSE.md", "LICENSE.txt", "README.md"]) {
    let b;
    try { b = readRegular(join(dir, p), MAX_BYTES, { within: dir }); } catch (e) { fail(`not packed: ${p} ${e.message}`); }
    if (b !== null) files[p] = b;
  }
  // A marketplace submission carries its full bench, tied to the drawn files packed here. Only --listing
  // packs it: a plain pack stays a bundle every app can add.
  if (listing) {
    let b;
    try { b = readRegular(join(dir, BENCH_FILE), MAX_BYTES, { within: dir }); } catch (e) { fail(`not packed: ${BENCH_FILE} ${e.message}`); }
    if (b === null) fail(`not packed: a marketplace submission needs its full bench; run \`mm-scene bench --full\` (in Motion Magic Desktop; the free download works: ${DOWNLOAD_URL}), then pack again`);
    let bench;
    try { bench = JSON.parse(b.toString("utf8")); } catch { fail(`not packed: ${BENCH_FILE} isn't JSON; run \`mm-scene bench --full\` again`); }
    const problems = benchProblems(bench, { filesSha256: drawnFilesSha256(files), id: manifest.id, type: manifest.type });
    if (problems.length) fail(`not packed:\n  ${listed(problems)}`);
    files[BENCH_FILE] = b;
  }
  // No private key goes into a bundle: a bundled file (README.md, LICENSE…) holding key text is refused. A key elsewhere
  // in the folder never enters it (only the files above are packed), so it gets a loud warning instead.
  const keyed = Object.keys(files).filter((p) => KEY_TEXT.test(files[p].toString("latin1")));
  if (keyed.length) fail(`not packed: ${keyed.join(", ")} holds what looks like a private key; take it out (keep the key somewhere only you can read)`);
  const strays = strayKeys(dir);
  if (strays.length) console.error(`WARNING: the scene folder holds what looks like a private key: ${strays.join(", ")}. It isn't packed, but move it out of the folder before you share or commit it.`);
  const { _metal, ...checked } = r;
  // The report is information, but the app reads the whole bundle as JSON, so it holds no broken character either. It
  // names the Node that froze scene.def.json, for verify to say so should another freeze it differently.
  const report = JSON.parse(JSON.stringify({ ...checked, target: undefined, sdkApi: API_VERSION, engine: ENGINE, checkedAt: new Date().toISOString() }, (k, v) => (typeof v === "string" ? v.toWellFormed() : v)));
  let bundle;
  try { bundle = makeBundle(files, report); } catch (e) { fail(`not packed: ${e.message}`); }
  if (signing.mode === "sign") bundle = signing.sign(bundle);
  const text = JSON.stringify(bundle);
  if (Buffer.byteLength(text) > MAX_BYTES) fail(`the bundle is ${(Buffer.byteLength(text) / 1e6).toFixed(1)} MB; the limit is ${MAX_BYTES / 1e6} MB`);
  // The bundle as written, read back as verify (and the app) reads it.
  const v = verifyBundle(JSON.parse(text));
  if (v.errors.length) fail(`not packed:\n  ${listed(v.errors)}`);
  mkdirSync(outDir, { recursive: true });
  const out = inside(outDir, `${manifest.id}-${manifest.version}.mmscene`);
  writeFileSync(out, text);
  console.log(`packed ${out} (${(Buffer.byteLength(text) / 1024).toFixed(0)} KB${signing.mode === "sign" ? `, ${signing.note}` : ""})`);
  if (signing.mode === "sign") { if (signing.warning) console.error(signing.warning); }
  else console.log(signing.note);
}

function parseKeys() {
  const keys = {};
  for (const k of values.get("key") ?? []) if (k.includes("=")) { const [id, ...v] = k.split("="); keys[id] = v.join("="); }
  return keys;
}

/**
 * A .mmscene's bytes, read as ScenePackages.read reads them: its type and size first, before a byte is read, so a FIFO,
 * a device, a folder or a huge file is refused, not read into memory (or waited on). Opened without waiting for a writer,
 * and measured on what was opened, so the file checked is the file read. { raw } or { error }.
 */
function readBundleFile(file) {
  let fd;
  try { fd = openSync(file, fsc.O_RDONLY | (fsc.O_NONBLOCK ?? 0)); }
  catch (e) { return { error: `it can't be opened (${e.code ?? e.message})` }; }
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) return { error: "it isn't a file" };
    if (st.size > MAX_BYTES) return { error: `it is larger than 8 MB (${st.size} bytes; the app takes at most ${MAX_BYTES})` };
    // At most one byte past the limit, in case it grew since.
    const buf = Buffer.alloc(Math.min(st.size, MAX_BYTES) + 1);
    let n = 0, k;
    while (n < buf.length && (k = readSync(fd, buf, n, buf.length - n, n)) > 0) n += k;
    if (n > MAX_BYTES) return { error: `it is larger than 8 MB (the app takes at most ${MAX_BYTES} bytes)` };
    return { raw: buf.subarray(0, n) };
  } finally { closeSync(fd); }
}

/**
 * A bundle's checks: the app's (its size, files, hashes, signature, manifest, frozen definition and Metal) and its
 * scene.def.json frozen again from its scene.js. `bundle` is null when the file isn't a bundle at all.
 */
function verifyFile(file, keys, { unsigned = false } = {}) {
  const got = readBundleFile(file);
  if (got.error) return { errors: [got.error], signed: false, bundle: null };
  const raw = got.raw;
  let bundle;
  // As the app reads it: UTF-8 JSON (JSONSerialization), with no byte-order mark and no number too large for a double.
  let text;
  try { text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(raw); bundle = JSON.parse(text); }
  catch { return { errors: ["it isn't a scene bundle (UTF-8 JSON) the app can read"], signed: false, bundle: null }; }
  if (overflows(text)) return { errors: ["it isn't a scene bundle the app can read: it holds a number too large for a double, which the app's JSON reader refuses"], signed: false, bundle: null };
  if (unsigned && bundle && typeof bundle === "object") { const { signature, ...rest } = bundle; bundle = rest; }
  const r = verifyBundle(bundle, keys);
  if (r.manifest !== undefined && !r.errors.some((e) => /scene\.(js|def\.json) (is missing|can't be read)/.test(e))) r.errors.push(...checkFrozen(bundle));
  return { ...r, bundle };
}

function cmdVerify() {
  const file = positional[0] ?? fail("mm-scene verify <file.mmscene>");
  const r = verifyFile(file, parseKeys());
  if (r.errors.length) { console.log(`FAIL\n  ${listed(r.errors)}`); process.exit(1); }
  console.log(`ok: ${shownLine(r.manifest.id)} ${shownLine(r.manifest.version)}, ${r.devSigned ? devSignedLine(r.devSigned, r.bundle.signature.cert) : r.signed ? "signed by the marketplace" : "unsigned (loads only in tester and local builds)"}`);
  process.exit(0);
}

/** What verify says of a dev-key signature: who, which key, when and by whom issued; on a Mac, trust and the 24 hours. */
function devSignedLine(d, certText) {
  const by = d.ca === "unknown" ? `${caName(d.caKeyId)}; this SDK can't check its CA yet` : caName(d.caKeyId);
  const parts = [`signed with ${d.name ? `${shownLine(d.name)}'s` : "a"} dev key ${d.short} (issued ${d.issuedAt} by ${by})`];
  const cert = readCert(certText).cert;
  if (platform() === "darwin" && cert) {
    parts.push(trustedHere(homedir(), cert) ? "trusted on this Mac" : "not trusted on this Mac yet (mm-scene dev-key install, or its maker's link)");
    const w = keyWindow(cert, { limited: true, now: secondsOf(new Date()) });
    parts.push(w.state === "running" ? `on a free copy it plays until ${dateOf(w.until).toISOString()}` : "its 24 hours on a free copy are over");
  }
  return parts.join("; ");
}

async function cmdInstall() {
  const file = resolve(positional[0] ?? fail("mm-scene install <file.mmscene>"));
  const r = verifyFile(file);
  // The app checks a marketplace signature against its own trusted keys; here only the files matter.
  const errors = r.errors.filter((e) => !e.startsWith("signed by an unknown key"));
  if (errors.length) fail(`not installed:\n  ${listed(errors)}`);
  if (platform() !== "darwin") fail("install runs on the Mac; copy the .mmscene there and double-click it");
  await installScene(devDeps(), file, r, { app: opt("app") });
}

function cmdSign() {
  const file = positional[0] ?? fail("mm-scene sign <file.mmscene> --key <private.pem> --key-id <id>");
  // Only a bundle that passes is signed: a signature says the marketplace stands behind exactly these files. Any
  // signature it has already (an older version's, say) is replaced.
  const r = verifyFile(file, {}, { unsigned: true });
  if (r.errors.length) fail(`not signed:\n  ${listed(r.errors)}`);
  const bundle = signBundle(r.bundle, readFileSync(opt("key") ?? fail("--key <private.pem>"), "utf8"), opt("key-id") ?? fail("--key-id <id>"));
  const text = JSON.stringify(bundle);
  if (Buffer.byteLength(text) > MAX_BYTES) fail(`not signed: signed, it would be ${Buffer.byteLength(text)} bytes, and the app refuses a bundle larger than 8 MB (${MAX_BYTES} bytes)`);
  writeFileSync(file, text);
  console.log(`signed ${file} as ${bundle.signature.keyId}`);
}

async function cmdBench() {
  if (flags.has("--full")) return benchFull();
  const size = opt("size", "3840x1080").split("x").map(Number);
  const frames = Number(opt("frames", 120));
  const builtIn = flags.has("--builtin");
  const root = builtIn ? repoRoot() : join(sdk, "..");
  let targets; // [{ file, manifest }]
  if (builtIn) {
    const which = positional[0] ?? "all";
    const slugs = which === "all" ? readdirSync(join(root, "web", "scenes")).filter((f) => f.endsWith(".js") && f !== "index.js").map((f) => f.slice(0, -3)) : which.split(",");
    targets = slugs.map((slug) => locate(join(root, "web", "scenes", `${slug}.js`), { builtIn: true }));
  } else targets = [locate(resolve(positional[0] ?? "."))];
  for (const t of targets) if (!t.manifest) fail(t.manifestError ?? "no manifest");
  // A package can't take a built-in scene's id (check and pack refuse it), nor so be judged as one.
  if (!builtIn) for (const t of targets) if (BUILT_IN_IDS.includes(t.manifest.id)) fail(`id "${t.manifest.id}" belongs to a built-in scene; pick another`);
  const exe = builtIn && !flags.has("--browser") ? findApp(opt("app")) : null;
  if (builtIn && !exe && !flags.has("--browser")) console.error("no Motion Magic Desktop app found (~/Applications or /Applications; --app <path>), so timing in Chromium on the GPU instead");
  // In the app, the yardstick is the reference (vendor/reference.js), timed as a scene of its own from a copy of the web folder.
  const yard = exe ? yardstickWeb(join(root, "web")) : null;
  let results;
  try {
    results = exe
      ? benchApp(exe, [YARDSTICK, ...targets.map((t) => t.manifest.id)], { size, frames, web: yard })
      : await benchBrowser(targets.map((t) => t.sceneFile), { size, frames });
  } finally {
    if (yard) rmSync(yard, { recursive: true, force: true });
  }
  const { smoke, each } = matchResults(targets, results, { byId: !!exe });
  let failed = 0;
  const out = [];
  for (const [i, t] of targets.entries()) {
    // Reported under the scene's id, even for one that never gave a definition (scene.js threw).
    const found = each[i];
    const r = found ? { ...found, id: t.manifest.id } : { id: t.manifest.id, error: "not timed" };
    const j = judge(r, smoke, t.manifest.type);
    if (j.errors.length) failed++;
    out.push({ ...r, type: t.manifest.type, verdict: j });
    if (!flags.has("--json")) console.log(formatBench(r, j, TYPES[t.manifest.type]?.name));
  }
  if (flags.has("--json")) console.log(JSON.stringify(out, null, 2));
  process.exit(failed ? 1 : 0);
}

/** The drawn files of the package in `dir`, as pack makes them: the frozen definition and its Metal, with scene.json and
 *  scene.js. Refuses as pack does when scene.js doesn't freeze or convert. */
function drawnFiles(dir, manifest) {
  if (!existsSync(join(dir, "scene.js"))) fail(`no scene.js in ${dir}`);
  const frozen = freezeScene(join(dir, "scene.js"));
  if (frozen.error) fail(`not benched: ${frozen.error}`);
  if (frozen.def.id !== manifest.id) fail(`not benched: scene.js's id "${frozen.def.id}" isn't scene.json's "${manifest.id}"`);
  const host = loadApiHost(manifest.api);
  if (!host) fail(`not benched: this SDK doesn't have scene API ${manifest.api}`);
  const m = toMetal(frozen.def, host);
  if (m.error) fail(`not benched: the Metal conversion: ${m.error}`);
  const files = { "scene.def.json": Buffer.from(frozen.json), [`metal/${manifest.id}.metal`]: Buffer.from(m.metal),
    [`metal/${manifest.id}.json`]: Buffer.from(JSON.stringify(m.layout, null, 2) + "\n") };
  for (const p of ["scene.json", "scene.js"]) {
    const b = readRegular(join(dir, p), MAX_BYTES, { within: dir });
    if (b === null) fail(`not benched: no ${p}`);
    files[p] = b;
  }
  return files;
}

/** `mm-scene bench --full`: the full bench a marketplace submission carries, written to <dir>/bench.json. */
async function benchFull() {
  let dir = resolve(positional[0] ?? ".");
  // A submission (.mmscene): its package unpacked and timed as the maker's folder would be, for the marketplace's own
  // reproduction (tools/vm/bench-repro.sh, the night item); --out says where its bench.json goes.
  let unpacked = null;
  if (dir.endsWith(".mmscene")) {
    const v = verifyFile(dir);
    if (!v.bundle || !v.manifest) fail(`not benched:\n  ${listed(v.errors)}`);
    unpacked = dir = mkdtempSync(join(tmpdir(), "mm-bench-sub-"));
    try { unpackBundle(v.bundle, dir); } catch (e) { rmSync(dir, { recursive: true, force: true }); fail(`not benched: ${e.message}`); }
  }
  try { await benchFullIn(dir, unpacked ? resolve(opt("out") ?? fail("--out <bench.json> is needed for a .mmscene")) : null); }
  finally { if (unpacked) rmSync(unpacked, { recursive: true, force: true }); }
}

async function benchFullIn(dir, outFile) {
  const t = locate(dir);
  if (!t.manifest) fail(t.manifestError ?? "no manifest");
  if (BUILT_IN_IDS.includes(t.manifest.id)) fail(`id "${t.manifest.id}" belongs to a built-in scene; pick another`);
  if (platform() !== "darwin") fail(`the full bench runs on a Mac, in Motion Magic Desktop (the free download works: ${DOWNLOAD_URL})`);
  const exe = findApp(opt("app"));
  if (!exe) fail(`the full bench runs in Motion Magic Desktop, and it isn't in ~/Applications or /Applications (--app <path>). Install it (the free download works): ${DOWNLOAD_URL}`);
  if (isStoreEdition(exe)) fail(`that copy is the Mac App Store edition, which has no bench; install Motion Magic Desktop (the free download works): ${DOWNLOAD_URL}`);
  const files = drawnFiles(dir, t.manifest);
  const scratch = mkdtempSync(join(tmpdir(), "mm-bench-full-"));
  const pkg = join(scratch, `${t.manifest.id}.mmscene`);
  writeFileSync(pkg, JSON.stringify(makeBundle(files, {})));
  const web = appWeb(exe);
  const yard = yardstickWeb(web);
  const runs = {};
  try {
    for (const size of FULL_SIZES) {
      console.error(`timing ${size} (the defaults and the most extreme look, Detail 1, 0.5 and 0.25)…`);
      const res = benchApp(exe, [YARDSTICK, t.manifest.id], { size: size.split("x").map(Number), frames: FULL_FRAMES, web: yard, pkg });
      const err = res.find((r) => !r.id && r.error);
      if (err) fail(`not benched: ${err.error}`);
      runs[size] = { yardstick: res.find((r) => r.id === YARDSTICK), scene: res.find((r) => r.id === t.manifest.id) };
    }
  } finally {
    rmSync(yard, { recursive: true, force: true });
    rmSync(scratch, { recursive: true, force: true });
  }
  let bench;
  try {
    bench = benchFile({ sdk: SDK_VERSION, app: appVersion(exe), mac: thisMac(), id: t.manifest.id, type: t.manifest.type, filesSha256: drawnFilesSha256(files), runs });
  } catch (e) { fail(`not benched: ${e.message}`); }
  const out = outFile ?? (opt("out") ? resolve(opt("out")) : inside(dir, BENCH_FILE));
  writeFileSync(out, JSON.stringify(bench, null, 2) + "\n");
  const problems = benchProblems(bench, { filesSha256: drawnFilesSha256(files), id: t.manifest.id, type: t.manifest.type });
  for (const size of FULL_SIZES) {
    const row = (look) => ["1", "0.5", "0.25"].map((d) => { const c = bench.cases.find((x) => x.size === size && x.detail === d && x.look === look); return `D${d} ${c.median_ms}ms ${c.ratio}×`; }).join("  ");
    console.log(`${size}  defaults: ${row("defaults")}  ·  extremes: ${row("extreme")}`);
  }
  console.log(`wrote ${out}${problems.length ? "" : ": pack --listing takes it"}`);
  if (problems.length) fail(`but pack --listing would refuse it:\n  ${listed(problems)}`);
}

/** How each kind of check is run, for the list and the explanation. */
const HOW = { auto: "mm-scene check", bench: "mm-scene bench (a Mac's GPU)", host: "the app (the app's own tests)", "auto+host": "mm-scene check, and the app" };
const typesOf = (c) => (c.types.length === 3 ? "every scene" : c.types.map((k) => TYPES[k].name).join(", "));

/** Text wrapped at `width` columns. */
function wrap(text, width = 100) {
  const lines = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    if (line && line.length + 1 + word.length > width) { lines.push(line); line = word; }
    else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines.join("\n");
}

function cmdStandard() {
  if (positional.length > 1) usageFail(`mm-scene standard takes one check id, not ${positional.length}; the ids are ${STANDARD.map((c) => c.id).join(" ")}`);
  if (positional.length === 0) {
    if (flags.has("--json")) return console.log(JSON.stringify(STANDARD.map((c) => explain(c.id)), null, 2));
    for (const c of STANDARD) console.log(`${c.id.padEnd(4)} ${c.name.padEnd(40)} ${typesOf(c)}`.padEnd(70) + `  ${HOW[c.how] ?? c.how}`);
    return;
  }
  const e = explain(positional[0]);
  if (!e) usageFail(`mm-scene standard: no check ${positional[0]}; the ids are ${STANDARD.map((c) => c.id).join(" ")}`);
  if (flags.has("--json")) return console.log(JSON.stringify(e, null, 2));
  const out = [`${e.id}  ${e.name}: ${e.types.length === 3 ? "every scene" : `${typesOf(e)} scenes`}, run by ${HOW[e.how] ?? e.how}`, wrap(e.description.replace(/[^.]$/, "$&."))];
  if (e.limits.length) {
    const w = Math.max(...e.limits.map((l) => l.key.length));
    const v = Math.max(...e.limits.map((l) => `${l.value} ${l.unit}`.length));
    out.push("", "Limits", ...e.limits.map((l) => `  ${l.key.padEnd(w)}  ${`${l.value} ${l.unit}`.padEnd(v)}  ${l.meaning}`));
  }
  if (e.provisional) out.push("", "Its limits are provisional: set without a vetted scene of its type yet.");
  out.push("", wrap(`Fix: ${e.remedy}`), `Run again: ${e.rerun ?? "the app's own tests"}`);
  console.log(out.join("\n"));
}

/** How the catalog marks what an added scene can't use yet (catalog.mjs `packages: false`). */
const BUILT_IN_ONLY = "(built-in scenes only today)";

function cmdCatalog() {
  console.log("Types:");
  for (const [k, t] of Object.entries(TYPES)) console.log(`  ${k.padEnd(12)} ${t.name}: ${t.blurb}`);
  console.log("\nTags (Themeable declared in scene.js as tags: [\"themeable\"]; Reacts to earned from feeds and capabilities):", Object.values(TAGS).join(", "));
  console.log("\nCapabilities (★ the user is asked):");
  for (const [k, c] of Object.entries(CAPABILITIES)) console.log(`  ${(c.consent ? "★ " : "  ") + k.padEnd(14)} ${c.packages ? "" : `${BUILT_IN_ONLY} `}${c.blurb}`);
  const feedsBuiltIn = Object.values(FEEDS).every((f) => f.packages === false);
  console.log(`\nFeeds (${feedsBuiltIn ? `${BUILT_IN_ONLY.slice(1, -1)}; ` : ""}param overrides the app computes):`);
  for (const [k, f] of Object.entries(FEEDS)) console.log(`  ${k.padEnd(18)} ${f.range.join(" to ")}  ${!feedsBuiltIn && f.packages === false ? `${BUILT_IN_ONLY} ` : ""}${f.blurb}`);
  console.log("\nWhat an added scene can't do yet (each a \"not yet\", with no date):");
  for (const r of notYet()) console.log(`  ${r.name}: the app ${r.does[0].toLowerCase()}${r.does.slice(1)} ${r.check}`.replace(/`/g, ""));
}

/** mm-scene browser [--json]: what draws the checks (judge) and the stills (look); browser install fetches the pin. */
async function cmdBrowser() {
  if (positional[0] === "install") {
    const p = pinned() ?? (await browserInfo()); // no playwright-core: browserInfo throws the npm ci line
    const withDeps = flags.has("--with-deps"), cached = pinnedInCache();
    // --with-deps still installs the system libraries when the browser is cached (a CI cache hit, or a new machine
    // sharing a cache): Playwright's installer skips the download and installs only them.
    if (cached && !withDeps) { console.log(`the pinned Chromium (rev ${p.revision}, ${p.version}) is already in ${tilde(cacheDir())}`); return; }
    await installPinned({ withDeps });
    const pin = `the pinned Chromium (rev ${p.revision}, ${p.version})`;
    console.log(cached ? `installed the system libraries for ${pin}, already in ${tilde(cacheDir())}` : `installed ${pin} into ${tilde(cacheDir())}`);
    return;
  }
  // Checks need the judge; stills take an installed browser when the pinned one is missing.
  const tryInfo = async (purpose) => { try { return await browserInfo({ purpose }); } catch (e) { if (e?.exitCode === EXIT_ENV) return { missing: e.message }; throw e; } };
  const judge = await tryInfo("judge"), look = await tryInfo("look");
  if (judge.missing && look.missing) throw Object.assign(new Error(judge.missing), { friendly: true, exitCode: EXIT_ENV });
  if (flags.has("--json")) console.log(JSON.stringify(JSON.parse(JSON.stringify({ judge, look }, (k, v) => tilde(v)))));
  else {
    const said = (b) => (b.missing ? `none (${b.missing.replace(/^mm-scene: /, "")})` : `${b.label} ${b.version}`);
    console.log(`checks (verdicts): ${said(judge)}`);
    console.log(`stills:            ${said(look)}`);
    const p = pinned();
    if (p) console.log(`playwright-core ${p.playwright}, pinned Chromium rev ${p.revision} (${p.version}) ${pinnedInCache() ? "in" : "not in"} ${tilde(cacheDir())}`);
  }
  if (judge.missing) process.exit(EXIT_ENV);
}

/** mm-scene doctor [--json] [--online]: what this machine has and lacks. */
async function cmdDoctor() {
  const r = await doctor({ online: flags.has("--online") });
  console.log(flags.has("--json") ? JSON.stringify(r) : formatDoctor(r));
  if (r.rows.some((x) => x.ok === false)) process.exit(EXIT_ENV);
}
