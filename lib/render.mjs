// The checks that draw, by the vetting standard's ids (lib/standard.mjs): compiles with no NaN, flashes, clipping,
// muddy copper, frame-rate independence, the loop seam, interpolation, palettes, sizes and Detail, pace, the music
// checks, and cost. Runs the scene in headless Chromium through lib/harness.html: software GL by default (so costs are
// relative to the smoke scene measured the same way, never absolute), the machine's GPU with --gpu.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync, readFileSync, appendFileSync } from "node:fs";
import { join, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { hostPath, apiHostPath, loadHost, loadSceneFileAsync } from "./scene.mjs";
import { budgetFor, TYPES, stressValue, isThemeable } from "./catalog.mjs";
import { LIMITS } from "./standard.mjs";
import { carryHistories, softGrey, flow, flowDifference, carried } from "./motion.mjs";
import { randomPalettes, remixes, BRAND } from "./palette.mjs";
import { launchBrowser } from "./browser.mjs";

const here = dirname(fileURLToPath(import.meta.url));
/** Scripts the harness page loads besides the scene. */
/** The drawing checks' runs: a full check's flash and motion runs, and --quick's (and a heavy scene's) shorter ones. */
export const RUNS = { full: { seconds: 10, fps: 60 }, quick: { seconds: 4, fps: 30 } };

export const SHARED = { "/audio-sim.js": join(here, "audio-sim.js"), "/flash.js": join(here, "flash.js") };

/** /scene-api-<n>.js, the header of scene API n (web/scene-api-<n>.js) that the page draws a package with, as the app
 *  makes it; undefined for any other path or an API this SDK doesn't have. */
export function apiScript(path) {
  const m = /^\/scene-api-([1-9][0-9]{0,3})\.js$/.exec(path);
  return m && existsSync(apiHostPath(Number(m[1]))) ? apiHostPath(Number(m[1])) : undefined;
}

/** The scene API of the package a scene.js sits in (its scene.json's api), or null: a built-in scene, or the reference
 *  smoke, drawn with today's web/host.js. */
export function packageApi(sceneFile) {
  try {
    const api = JSON.parse(readFileSync(join(dirname(sceneFile), "scene.json"), "utf8")).api;
    return Number.isInteger(api) && api >= 1 ? api : null;
  } catch { return null; }
}

/** The reference scene costs and pace are measured against: an art-free shader with the workload of smoke as it was
 *  drawn before its noise lookups (2026-10-19), measured equal to it in cost and pace, so the budgets keep
 *  the meaning they were set with (the app's smoke now draws the same picture for less). */
export function referencePath() {
  return join(here, "..", "vendor", "reference.js");
}

/** An error the command line prints as its message alone, with no stack: it says what to do. */
export { friendly } from "./browser.mjs";

/** Headers for every harness and preview response: the page may reach nothing but its own server, and its files are
 *  only ever what they say they are. */
export const PAGE_HEADERS = {
  "content-security-policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
    + "connect-src 'self'; worker-src 'none'; frame-src 'none'; child-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'",
  "x-content-type-options": "nosniff",
  "cross-origin-resource-policy": "same-origin",
};

/**
 * Starts the harness server and a browser; `fn(open)` gets `open(sceneFile, def?, api?)`, which resolves to a page with
 * the scene loaded (or { error }). Closes everything afterwards. A package is drawn with its own scene API's header
 * (`api`, else its scene.json's), so a check never passes a scene the app would refuse; a built-in scene (api null)
 * with today's web/host.js.
 *
 * The page draws a scene from its definition as data (`def`, or loadSceneFile's in the sandbox), never running its
 * scene.js, so a scene can't touch what measures it. A scene with a brain is the exception: its brain is code, so its
 * scene.js runs in the page; only first-party scenes have brains (the app refuses one from a package).
 */
export async function withHarness(fn, { gpu = !!process.env.MM_GPU, purpose = "judge" } = {}) {
  let scenes = new Map(); // url path -> file
  const host = loadHost();
  const server = createServer(async (req, res) => {
    try {
      const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
      const file = path === "/" ? join(here, "harness.html") : path === "/host.js" ? hostPath() : SHARED[path] ?? apiScript(path) ?? scenes.get(path);
      if (!file) { res.writeHead(404); res.end(); return; }
      const body = await readFile(file);
      const type = { ".html": "text/html", ".png": "image/png" }[extname(file)] ?? "text/javascript";
      res.writeHead(200, { "content-type": type, ...PAGE_HEADERS });
      res.end(body);
    } catch { if (!res.headersSent) res.writeHead(400); res.end(); }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port, origin = `http://127.0.0.1:${port}`;
  // --gpu: the machine's GPU (Metal on a Mac), so costs are measured, not estimated. Otherwise software GL, which runs
  // anywhere (a cloud machine, CI) and gives the same pictures. lib/browser.mjs picks the browser and its flags.
  let browser, resolved;
  try { ({ browser, resolved } = await launchBrowser({ gpu, purpose })); } catch (e) { server.close(); throw e; }
  const browserName = `${resolved.label} ${browser.version()}`;
  // A page or the browser dying mid-check shows up as "Target page, context or browser has been closed"; say what died.
  let died = null;
  browser.on("disconnected", () => (died ??= "the browser"));
  let n = 0, context;
  const open = async (sceneFile, def, api = packageApi(sceneFile)) => {
    if (!def) {
      const loaded = await loadSceneFileAsync(sceneFile);
      if (loaded.error) return { error: loaded.error };
      def = loaded.registered[0];
      if (!def) return { error: "registerScene was not called" };
    }
    // Only a brain's scene.js is ever served to the page.
    let url = null;
    if (def.agents) { url = `/scene-${++n}.js`; scenes.set(url, sceneFile); }
    // A built-in scene's images (web/scenes/images/<id>/, beside the host): an added scene's are never served, as the
    // app never loads them.
    const imageFiles = host.images ? host.images(def) : [];
    const images = imageFiles.length && existsSync(join(dirname(sceneFile), "..", "host.js"))
      ? imageFiles.map((f, i) => { const u = `/image-${++n}-${i}.png`; scenes.set(u, join(dirname(sceneFile), "images", def.id, f)); return u; })
      : [];
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto(`${origin}/`);
    const info = await page.evaluate((a) => window.MM.load(a), { def, url, images, api });
    if (!info.ok) { await page.close(); return { error: info.error, def }; }
    return { page, info, errors, def };
  };
  try {
    // The pages ask only the harness for files: anything else, a socket included, goes nowhere.
    context = await browser.newContext({ serviceWorkers: "block" });
    context.on("page", (p) => p.on("crash", () => (died ??= "a page's renderer")));
    await context.route((u) => u.origin !== origin, (route) => route.abort());
    // playwright-core is pinned (package.json), well past 1.48 where routeWebSocket came in: it is what shuts a scene's sockets.
    if (typeof context.routeWebSocket !== "function") throw new Error("internal: playwright-core has no routeWebSocket");
    await context.routeWebSocket(() => true, (ws) => ws.close());
    open.browser = browserName;
    return await fn(open);
  } catch (e) {
    if (died) throw new Error(`the drawing browser crashed: ${died} died mid-check (out of memory, or a software GL fault on a very slow frame); run it again with nothing else busy, or on a Mac with --gpu. ${e?.message ?? e}`);
    throw e;
  } finally {
    await browser.close().catch(() => {});
    server.close();
  }
}

const meanAbs = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length; };
const spread = (x) => { let m = 0; for (const v of x) m += v; m /= x.length; let s = 0; for (const v of x) s += Math.abs(v - m); return s / x.length; };
/** How much of a picture's own detail differs between two thumbnails (0 same, 1 all of it). */
export const relDiff = (a, b) => meanAbs(a, b) / Math.max(4, (spread(a) + spread(b)) / 2);

/** SSIM of two gray images (0-255) of the same size, over 8 by 8 windows stepped by 4. */
export function ssim(a, b, w, h) {
  const C1 = (0.01 * 255) ** 2, C2 = (0.03 * 255) ** 2, k = Math.min(8, w, h), step = Math.max(1, k >> 1);
  let sum = 0, n = 0;
  for (let y0 = 0; y0 + k <= h; y0 += step) for (let x0 = 0; x0 + k <= w; x0 += step) {
    let ma = 0, mb = 0;
    for (let y = y0; y < y0 + k; y++) for (let x = x0; x < x0 + k; x++) { ma += a[y * w + x]; mb += b[y * w + x]; }
    ma /= k * k; mb /= k * k;
    let va = 0, vb = 0, cov = 0;
    for (let y = y0; y < y0 + k; y++) for (let x = x0; x < x0 + k; x++) { const da = a[y * w + x] - ma, db = b[y * w + x] - mb; va += da * da; vb += db * db; cov += da * db; }
    va /= k * k - 1; vb /= k * k - 1; cov /= k * k - 1;
    sum += ((2 * ma * mb + C1) * (2 * cov + C2)) / ((ma * ma + mb * mb + C1) * (va + vb + C2));
    n++;
  }
  return n ? sum / n : 1;
}

/** How a 16:9 flash run's message starts: the theme (none for a scene with no themes) and the frame. */
const where16 = (theme) => `${theme ? `theme "${theme}", ` : ""}16:9: `;

const KIND = { silence: "", worst: " at its most extreme settings", fast: " with fast music (180 bpm sixteenths)", demo: " with the Demo rhythm", stress: " with its feeds at their wildest (a storm at night)" };

/** Every numeric param at its maximum, menus at their defaults: the most extreme look (largest, brightest, thickest). */
const worstParams = (def) => Object.fromEntries((def.params ?? []).filter((p) => !p.options && typeof p.max === "number").map((p) => [p.key, p.max]));
/** Every numeric param at its minimum, menus at their defaults: the other corner (no afterglow, no decay, no size). */
const leastParams = (def) => Object.fromEntries((def.params ?? []).filter((p) => !p.options && typeof p.min === "number").map((p) => [p.key, p.min]));

/**
 * Every drawing check for one scene. Messages start with their check id; `ran` lists the ids evaluated.
 * @param open from withHarness
 * @param {string} file scene.js
 * @param {object} manifest
 * @param {{ reference?: { ms: number, pace: number, paceFieldMax: number }, quick?: boolean, def?: object, log?: Function,
 *           stillOut?: (png: Buffer) => Promise<void> }} opts
 */
export async function drawChecks(open, file, manifest, opts = {}) {
  const errors = [], warnings = [], info = [], metrics = {}, ran = new Set(), flashRuns = [];
  const E = (id, s) => { ran.add(id); errors.push(`${id} ${s}`); };
  const W = (id, s) => { ran.add(id); warnings.push(`${id} ${s}`); };
  const I = (id, s) => info.push(`${id} ${s}`);
  const s = await open(file, opts.def, manifest.builtIn === true ? null : manifest.api);
  if (s.error) return { errors: [`E2 shader: ${s.error.trim().split("\n").slice(0, 6).join("\n  ")}`], warnings, info, metrics, ran: ["E2"] };
  const { page } = s;
  const ev = (f, ...a) => page.evaluate(f, ...a);
  const def = s.def;
  if (s.info.agents) I("E1", "its brain ran in the drawing page (code, unlike the rest of a scene): check a scene with a brain this way only if you trust it; the app refuses brains from packages");
  const type = manifest.type;
  const isMusic = type === "music";
  // A stateless brain (frame) draws any phase on its own, as a still does.
  const stateful = s.info.feedback || (s.info.agents && !s.info.stateless);
  let quick = !!opts.quick;
  let FPS = (quick ? RUNS.quick : RUNS.full).fps, SECONDS = (quick ? RUNS.quick : RUNS.full).seconds;
  const log = opts.log ?? (() => {});
  const ref = opts.reference;
  // --only E7,M7: just those checks (and what they need).
  const want = (...ids) => !opts.only?.length || ids.some((i) => opts.only.includes(i));
  const hear = isMusic ? "demo" : "silence"; // what a scene of its type usually hears
  const worst = worstParams(def), least = leastParams(def);
  const thumbAll = () => ev(() => MM.thumb(1e9, 1e9));
  // The frame sizes this machine's speed chose, for the SDK's own CI calibration (MM_SDK_SIZES_OUT).
  const sizes = { scene: manifest.id ?? file, quick: !!opts.quick };
  // Draws the scene into its current state: a stateful scene runs `sec` seconds from t0; a stateless one draws t0.
  const settle = (t0 = 300, sec = 1, fps = 30) => (stateful ? ev(([a, b, c]) => MM.run(a, b, c), [t0, sec, fps]) : ev((t) => MM.frame(t, 1 / 30), t0));
  // E2's NaN check of the frame just drawn (`where` says how), drawn as the app's Metal draws it, and again with no
  // time passing (u_dt 0, as the app draws a still): the Metal's pow is powr, NaN for pow(0, 0) and for a negative
  // base, so a decay of pow(fade, u_dt * 60.0) with its slider at 0 turns black on a Mac once the picture stands still.
  let softPow = false;
  const nanCheck = async (where, hint = "") => {
    const moving = await ev(() => MM.nan());
    if (moving && !moving.powr && !softPow) { softPow = true; I("E2", "NaN: checked with this GL's pow, not the Mac's (powr, NaN for pow(0, 0) and a negative base), as that copy of the shader didn't compile; look at it on the Mac too"); }
    if (moving?.nonFinite > 0) return E("E2", `${(moving.nonFinite * 100).toFixed(2)}% of pixels are NaN or infinite ${where}${hint}`);
    const still = await ev(() => MM.nan({ dt: 0 }));
    if (still?.nonFinite > 0) E("E2", `${(still.nonFinite * 100).toFixed(2)}% of pixels are NaN or infinite ${where} once time stops (u_dt 0, as when the picture stands still); on a Mac pow(0, 0) is NaN, so guard what divides by u_dt or raises to it (u_dt > 0.0 ? pow(x, u_dt * k) : 1.0)`);
  };
  try {
    // 0. How slow is it here? Heavy scenes are checked smaller so a check stays in minutes; the grids the checks read
    // are coarse, so a small frame gives the same answers.
    await ev((a) => MM.reset({ w: 160, h: 45, audio: a }), hear);
    await ev(() => MM.frame(1, 1 / 30));
    const msPx = (await ev(() => MM.time(3))) / (160 * 45);
    const sized = (targetMs, maxW, aspect = 32 / 9) => { const w = Math.max(64, Math.min(maxW, Math.round(Math.sqrt((targetMs / msPx) * aspect) / 4) * 4)); return { w, h: Math.max(18, Math.round(w / aspect)) }; };
    const small = sized(25, 320), tiny = sized(12, 240), mid = sized(150, 960);
    Object.assign(sizes, { msPx: +msPx.toFixed(5), small, tiny, mid });
    // The 16:9 flash runs: about the pixels of `small` (224x126 against 320x90), and `tiny`'s for a heavy scene.
    const small16 = sized(25, 240, 16 / 9), tiny16 = sized(12, 180, 16 / 9);
    if (small.w < 160) I("E2", `draw: checked at ${small.w}x${small.h} because it is slow here; look at it on the Mac too`);
    // A scene that takes over 40 ms a frame even at the smallest size (scope's 128 motion samples in software GL take
    // about 250) is run for shorter spans, so a check stays under half an hour; --gpu on a Mac runs it in full.
    await ev((z) => MM.reset({ ...z, audio: "demo" }), tiny);
    await ev(() => MM.run(1, 0.1, 30));
    const tinyMs = await ev(() => MM.time(3));
    const heavy = !quick && tinyMs > 40;
    Object.assign(sizes, { tinyMs: +tinyMs.toFixed(1), heavy });
    if (heavy) { quick = true; FPS = RUNS.quick.fps; SECONDS = RUNS.quick.seconds; I("E7", `draw: ${tinyMs.toFixed(0)} ms a frame here even at ${tiny.w}x${tiny.h}, so the runs are shortened (flashes over ${RUNS.quick.seconds} s at ${RUNS.quick.fps} fps, frame rates over 3 s); mm-scene check --gpu on a Mac runs them in full`); }
    const E3_SECONDS = heavy ? 3 : quick ? RUNS.quick.seconds : RUNS.full.seconds;
    const renderer = await ev(() => MM.renderer());
    const hardware = !/swiftshader|llvmpipe|software/i.test(renderer);
    metrics.renderer = renderer;
    if (open.browser) metrics.browser = open.browser;

    if (want("E2", "E5", "E6", "M5")) {
    log("still");
    // E2: compiles (it did), draws something, and no NaN. E5: no muddy copper. E6: nothing clips, at the defaults and
    // at its most extreme settings (with loud music for a Music scene: M5).
    await ev(([z]) => MM.reset({ ...z, audio: "silence" }), [mid]);
    await settle(300, 0.5);
    const still = await ev(() => MM.grid(1, 1));
    ran.add("E2");
    if (still.max - still.min < 4) E("E2", `flat frame in silence (levels ${still.min.toFixed(0)} to ${still.max.toFixed(0)}); a scene stays itself without music`);
    const guard = " (black or garbage on some Macs); guard divisions, sqrt, pow and log";
    await nanCheck("at its defaults", guard);
    const st = await ev(() => MM.stats());
    // Orange comes and goes with a scene's moods, so muddy copper is counted at four moments; the worst one counts.
    for (const t of stateful ? [1, 2, 3] : [777, 1234, 1690]) {
      if (stateful) await ev(() => MM.runOn(1, 30)); else await ev((x) => MM.frame(x, 1 / 30), t);
      st.muddy = Math.max(st.muddy, (await ev(() => MM.stats())).muddy);
    }
    metrics.muddy = +(st.muddy * 100).toFixed(2);
    metrics.clip = +(st.clip * 100).toFixed(3);
    ran.add("E5"); ran.add("E6");
    if (st.muddy > LIMITS.E5.muddyShare) E("E5", `${(st.muddy * 100).toFixed(1)}% of the picture is in patches of muddy copper with the sieveme palette (limit ${LIMITS.E5.muddyShare * 100}%); fade orange in by opacity over the ground, never mix it with blue`);
    if (st.clip > LIMITS.E6.clipShare) E("E6", `${(st.clip * 100).toFixed(2)}% of pixels clip at full white at its defaults (limit ${LIMITS.E6.clipShare * 100}%); roll highlights off (a tanh shoulder) before 1.0`);
    if (isMusic) {
      // M5: full-scale music at the defaults doesn't clip either.
      await ev(([z]) => MM.reset({ ...z, audio: { kind: "demo", gain: 1 } }), [mid]);
      await settle(300, 1);
      const loud = await ev(() => MM.stats());
      metrics.clipLoud = +(loud.clip * 100).toFixed(3);
      ran.add("M5");
      if (loud.clip > LIMITS.E6.clipShare) E("M5", `${(loud.clip * 100).toFixed(2)}% of pixels clip at full white with full-scale music (limit ${LIMITS.E6.clipShare * 100}%); roll highlights off before 1.0`);
    }
    {
      // Every slider at its maximum at once (and full-scale music) is a corner nobody sets; there clipping warns.
      await ev(([z, p, a]) => MM.reset({ ...z, params: p, audio: a }), [mid, worst, isMusic ? { kind: "demo", gain: 1 } : "silence"]);
      await settle(300, 1);
      const w = await ev(() => MM.stats());
      metrics.clipWorst = +(w.clip * 100).toFixed(3);
      if (w.clip > LIMITS.E6.clipShare) W("E6", `${(w.clip * 100).toFixed(2)}% of pixels reach full white${isMusic ? " with full-scale music and" : ""} with every slider at its maximum (aim under ${LIMITS.E6.clipShare * 100}%); a shoulder that never reaches white keeps the highlights`);
      await nanCheck("with every slider at its maximum");
    }
    {
      // Every slider at its minimum in silence: no afterglow, no decay, nothing to divide by, where pow(0, ...) and a
      // negative base are NaN on a Mac.
      await ev(([z, p]) => MM.reset({ ...z, params: p, audio: "silence" }), [mid, least]);
      await settle(300, 1);
      await nanCheck("with every slider at its minimum", guard);
    }
    }

    if (isMusic && want("M5", "M3", "M6")) {
      log("music");
      // M5: it moves with the music, and still visibly at -40 dBFS (the app levels loudness, so a quiet track still drives it).
      const at = async (audio) => { await ev(([a, z]) => MM.reset({ ...z, audio: a }), [audio, small]); await ev((h) => (h ? MM.run(40, 1, 30) : MM.run(40, 2, 60)), heavy); return thumbAll(); };
      const silent = await at("silence"), loud = await at("demo"), soft = await at({ kind: "demo", gain: 0.01 });
      const d = relDiff(silent, loud), q = relDiff(silent, soft);
      metrics.musicResponse = +(d * 100).toFixed(1);
      metrics.quietResponse = +(q * 100).toFixed(1);
      ran.add("M5");
      if (d < 0.03) E("M5", `a Music scene that barely changes with music (${(d * 100).toFixed(1)}% of its detail); draw it from the music uniforms`);
      else if (q < LIMITS.M5.quiet) E("M5", `music at -40 dBFS barely moves it (${(q * 100).toFixed(1)}% of its detail, at least ${LIMITS.M5.quiet * 100}%); quiet music should still show`);

      // M3: the picture keeps up with the sound. The Test signal plays, rests 0.3 s (as in a break in a song: the app's
      // "music is playing" ease stays up, so only the scene's answer is timed) and starts again; the next 12 frames at
      // 120 fps (0.1 s) are drawn one at a time, and again with the rest going on, so the scene's own motion cancels.
      // Per pixel, the share of its largest answer in that 0.1 s already there after one frame, averaged over the pixels
      // that answer most: drawn straight from the music about an eighth shows (the app's 43 ms analysis window is still
      // filling, and it eases the levels by about 30 ms); 30 ms of smoothing of its own, a few percent. A trail that
      // builds its light over frames creeps in the same way, so a program can't tell it from smoothing: a low share
      // fails only when the picture has hardly answered after 0.1 s, and otherwise warns.
      const onset = async (startAt) => {
        await ev(([z, a]) => MM.reset({ ...z, audio: { kind: "test", stopAt: 0.7, startAt: a } }), [small, startAt]);
        await ev(() => MM.run(20, 1, 120)); // to the step
        const out = [];
        for (let k = 1; k <= 12; k++) { await ev((t) => MM.frame(t, 1 / 120), 21 + k / 120); out.push(await thumbAll()); }
        return out;
      };
      const after = await onset(1), rest = await onset(1e9);
      const r12 = relDiff(rest[11], after[11]);
      const peak = rest[0].map((_, i) => after.reduce((m, f, k) => Math.max(m, Math.abs(f[i] - rest[k][i])), 0));
      const sorted = Float32Array.from(peak).sort();
      const big = Math.max(3, 0.5 * sorted[Math.floor(sorted.length * 0.95)]);
      let shown = 0, counted = 0;
      for (let i = 0; i < peak.length; i++) if (peak[i] >= big) { shown += Math.abs(after[0][i] - rest[0][i]) / peak[i]; counted++; }
      const share = counted ? shown / counted : null; // null: nothing answers by 3/255 in 0.1 s, too faint to time
      if (share !== null) metrics.attack = +(share * 100).toFixed(0);
      metrics.answer = +(r12 * 100).toFixed(1);
      ran.add("M3");
      if (r12 <= 0.01) W("M3", "the picture barely changes in the first 0.1 s of sound; it should answer at once");
      else if (share !== null && share >= LIMITS.M3.firstFrame) { /* keeps up */ }
      else if (r12 < LIMITS.M3.answer) E("M3", `0.1 s after sound starts the picture has hardly answered (${(r12 * 100).toFixed(0)}% of its detail, at least ${LIMITS.M3.answer * 100}%)${share === null ? "" : `, and one frame in only ${(share * 100).toFixed(0)}% of that shows`}; the app already eases the levels, so add no smoothing of your own on the attack`);
      else W("M3", `one frame (8 ms) after sound starts, ${(share * 100).toFixed(0)}% of its first 0.1 s of answer shows (at least ${LIMITS.M3.firstFrame * 100}% when drawn straight from the music); a trail building its light and smoothing on the attack look the same to a program, so judge the onset by eye`);

      // M6: left and right are heard apart.
      if (manifest.capabilities?.["music.stereo"]) {
        const side = async (channel) => { await ev(([c, z]) => MM.reset({ ...z, audio: { kind: "test", channel: c } }), [channel, small]); await ev(() => MM.run(40, 1, 60)); return thumbAll(); };
        const L = await side("left"), R = await side("right");
        const apart = relDiff(L, R);
        metrics.stereoApart = +(apart * 100).toFixed(1);
        ran.add("M6");
        if (apart < LIMITS.M6.apart) E("M6", `left-only and right-only music draw nearly the same (${(apart * 100).toFixed(1)}% of its detail); a stereo scene shows them apart`);
        // Mirrored layouts (scope: left on top, right below): how close right-only is to left-only flipped top to bottom.
        const w = small.w, h = small.h, flipped = L.map((_, i) => L[(h - 1 - Math.floor(i / w)) * w + (i % w)]);
        metrics.stereoMirror = +(100 - relDiff(flipped, R) * 100).toFixed(0);
      }
    }

    // E4 and E9 hold a Themeable scene (it draws from the palette) to the palette; one with its own colors skips them.
    const themeable = isThemeable(def);
    if (themeable && want("E4")) {
    log("palette");
    // E4: colors come from the palette: with every palette color swapped, nothing should stay the same color.
    {
      const swap = { ground: "#3a0f2e", raised: "#6b2350", blue: "#c2a14a", link: "#f0dc8a", cyan: "#e0562a", orange: "#2fb8a6" };
      const at = async (pal) => { await ev(([p, z]) => MM.reset({ ...z, palette: p, audio: "silence" }), [pal, small]); await settle(300, 1); return ev(() => MM.thumbRGB(80, 23)); };
      const a = await at({}), b = await at(swap);
      let fixed = 0;
      for (let i = 0; i < a.length; i += 3) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) < 6) fixed++;
      const share = fixed / (a.length / 3);
      metrics.ignoresPalette = +(share * 100).toFixed(1);
      // With every palette color the same gray, anything still colored comes from a color of the scene's own (grays,
      // black and white are allowed): the share of the picture tinted by more than 12 levels.
      const grey = Object.fromEntries(["ground", "raised", "blue", "link", "cyan", "orange"].map((k) => [k, "#808080"]));
      const g = await at(grey);
      let tinted = 0;
      for (let i = 0; i < g.length; i += 3) if (Math.max(g[i], g[i + 1], g[i + 2]) - Math.min(g[i], g[i + 1], g[i + 2]) > 12) tinted++;
      const tint = tinted / (g.length / 3);
      metrics.ownColour = +(tint * 100).toFixed(1);
      ran.add("E4");
      if (tint > LIMITS.E4.tintedShare) E("E4", `${(tint * 100).toFixed(0)}% of the picture keeps a color of its own when every palette color is gray (limit ${LIMITS.E4.tintedShare * 100}%); take colors from the six palette uniforms`);
      if (share > LIMITS.E4.keptShare) E("E4", `${(share * 100).toFixed(0)}% of the picture keeps its color when every palette color changes (limit ${LIMITS.E4.keptShare * 100}%); take colors from the six palette uniforms`);
      else if (share > 0.02) W("E4", `${(share * 100).toFixed(0)}% of the picture keeps its color when every palette color changes; take colors from the six palette uniforms`);
    }
    }

    log("flashes");
    // E7 (M7 with music): flash safety over 25% of any field (lib/flash.js), at the defaults, at its most extreme settings, with
    // fast music and the Demo rhythm for a Music scene, and with every feed at its wildest for a fed scene: in a 32:9
    // frame in the sieveme palette. The silent run at the defaults also gives the pace (A1, M4). Then in a 16:9 frame,
    // where the field spans half as much of the scene (a local flash isn't averaged away), every theme at its own look
    // (and with fast and Demo music for a Music scene), and the extremes and wild feeds at the default theme.
    const fed = Object.entries(manifest.feeds ?? {});
    const stress = Object.fromEntries(fed.map(([k, f]) => [k, stressValue(f)]));
    const idOfKind = (kind) => (kind === "fast" || kind === "demo" ? "M7" : "E7");
    const runs = [["silence", {}, "silence"], ["worst", worst, "silence"], ...(isMusic ? [["fast", {}, "fast"], ["demo", {}, "demo"]] : []), ...(fed.length ? [["stress", stress, "silence"]] : [])]
      .filter(([kind]) => (kind === "silence" ? want("E7", "A1", "M4") : want(idOfKind(kind))))
      .map(([kind, params, audio]) => ({ kind, params, audio, theme: null, aspect: "32:9", size: small }));
    const z16 = heavy ? tiny16 : small16;
    const homeTheme = s.info.defaultTheme ?? null;
    for (const theme of s.info.themes.length ? s.info.themes : [null]) {
      for (const [kind, audio] of [["silence", "silence"], ...(isMusic ? [["fast", "fast"], ["demo", "demo"]] : [])])
        if (want(idOfKind(kind))) runs.push({ kind, params: {}, audio, theme, aspect: "16:9", size: z16 });
    }
    if (want("E7")) {
      runs.push({ kind: "worst", params: worst, audio: "silence", theme: homeTheme, aspect: "16:9", size: z16 });
      if (fed.length) runs.push({ kind: "stress", params: stress, audio: "silence", theme: homeTheme, aspect: "16:9", size: z16 });
    }
    for (const { kind, params, audio, theme, aspect, size } of runs) {
      await ev(([z, p, a, t]) => MM.reset({ ...z, params: p, audio: a, theme: t }), [size, params, audio, theme]);
      await ev(() => MM.run(30, 1, 30)); // settle trails and the music first
      const f = await ev(([sec, fps]) => MM.flashRun(31, sec, fps), [SECONDS, FPS]);
      const id = idOfKind(kind);
      ran.add(id);
      const wide = aspect === "32:9";
      flashRuns.push({ key: `${kind}${wide ? "" : "@16x9"}${theme ? `:${theme}` : ""}`, id, kind, aspect, theme, size: `${size.w}x${size.h}`, general: f.worstPerSecond, red: f.redPerSecond, worstAt: f.worstAt });
      if (wide) {
        metrics[`flashes_${kind}`] = f.worstPerSecond;
        if (f.redPerSecond) metrics[`redFlashes_${kind}`] = f.redPerSecond;
      } else {
        // The worst over every theme at 16:9, and the theme it was in.
        if (metrics[`flashes16_${kind}`] === undefined || f.worstPerSecond > metrics[`flashes16_${kind}`]) {
          metrics[`flashes16_${kind}`] = f.worstPerSecond;
          if (theme) metrics[`flashes16Theme_${kind}`] = theme;
        }
        if (f.redPerSecond > (metrics[`redFlashes16_${kind}`] ?? 0)) metrics[`redFlashes16_${kind}`] = f.redPerSecond;
      }
      const pre = wide ? "" : where16(theme);
      const where = f.worstAt ? ` (worst ${Math.round(f.worstAt.x * 100)}% across, ${Math.round(f.worstAt.y * 100)}% up, at ${f.worstAt.second} s)` : "";
      if (f.worstPerSecond > LIMITS.E7.flashes) E(id, `${pre}flashes ${f.worstPerSecond} times a second over a quarter of the view${KIND[kind]}${where} (WCAG limit 3; no bright or fast flashes)`);
      else if (f.worstPerSecond >= LIMITS.E7.warnFlashes) W(id, `${pre}flashes ${f.worstPerSecond} times a second${KIND[kind]}${where}; keep light changes slow and soft`);
      if (f.redPerSecond > LIMITS.E7.flashes) E(id, `${pre}${f.redPerSecond} saturated red flashes a second${KIND[kind]} (WCAG limit 3)`);
      if (f.harshFields) W(id, `${pre}${f.harshFields} of ${f.fields} areas jump in brightness by 0.2 or more within 0.1 s${KIND[kind]}; ease light changes in`);
      if (wide && kind === "silence") { metrics.pace = +f.pace.toFixed(2); metrics.paceRegion = +f.paceFieldMax.toFixed(2); }
    }
    // The reference's pace drawn exactly as this scene's was (same size, span and rate: the pace reads a grid whose cells
    // average fewer pixels in a smaller frame, so only a like-for-like run is a fair yardstick).
    const refPace = metrics.pace !== undefined ? await referencePace(open, small, SECONDS, FPS) : null;
    if (refPace?.pace) {
      const r = metrics.pace / refPace.pace, rr = metrics.paceRegion / refPace.paceFieldMax;
      metrics.paceVsSmoke = +r.toFixed(2);
      metrics.paceRegionVsSmoke = +rr.toFixed(2);
      if (type === "ambient") {
        ran.add("A1");
        if (r > LIMITS.A1.max) E("A1", `moves ${r.toFixed(1)}× as much as the reference (Smoke's pace) a second (at most ${LIMITS.A1.max}×); an Ambient scene never pulls the eye from the screen`);
        else if (r < LIMITS.A1.min) W("A1", `moves ${r.toFixed(2)}× as much as the reference (Smoke's pace) a second; the house pace is about the reference's or a bit faster (${LIMITS.A1.min}× to ${LIMITS.A1.max}×)`);
        if (rr > LIMITS.A1.regionMax) E("A1", `its fastest region moves ${rr.toFixed(1)}× as much as the reference's fastest (Smoke's pace; at most ${LIMITS.A1.regionMax}×)`);
      }
      if (isMusic) {
        ran.add("M4");
        if (r < LIMITS.M4.pace) E("M4", `nearly still in silence (${r.toFixed(2)}× the reference (Smoke's pace), at least ${LIMITS.M4.pace}×); a Music scene keeps breathing with no music`);
      }
    }

    log("frame rate");
    // E3 (M8 with the Demo rhythm): the same 10 s drawn at 30, 60, 120 and 240 fps end on the same frame. A scene
    // with state (trails, a brain) has to step on time (u_dt) for this; a stateless one passes by construction unless
    // the music it hears differs (Music scenes run it with the Test signal and the Demo rhythm).
    if ((stateful || isMusic) && want("E3", "M8")) {
      const sets = (isMusic ? [["E3", "test"], ["M8", "demo"]] : [["E3", "silence"]]).filter(([id]) => want(id));
      const themes = s.info.themes.length ? s.info.themes : [null];
      // Each theme that draws differently (its own params) is a different scene for this.
      const distinct = themes.filter((t, i) => i === 0 || Object.keys((def.themes ?? []).find((x) => x.id === t)?.params ?? {}).length);
      for (const [id, audio] of sets) {
        for (const theme of id === "E3" ? distinct : [themes[0]]) {
          const first = theme === themes[0];
          const rates = first ? (heavy ? (id === "E3" ? [60, 240] : [60]) : [30, 60, 240]) : [60];
          const sec = first ? E3_SECONDS : heavy ? 1.5 : E3_SECONDS / 2;
          const at = async (fps) => { await ev(([a, z, t]) => MM.reset({ ...z, audio: a, theme: t }), [audio, tiny, theme]); await ev(([f, sc]) => MM.run(20, sc, f), [fps, sec]); return thumbAll(); };
          const base = await at(120);
          let worstD = 0, worstFps = 0;
          for (const fps of rates) { const d = meanAbs(await at(fps), base); if (d > worstD) { worstD = d; worstFps = fps; } }
          ran.add(id);
          const key = `${id === "E3" ? "fps" : "fpsMusic"}Difference${theme && theme !== themes[0] ? `_${theme}` : ""}`;
          metrics[key] = +worstD.toFixed(2);
          const what = `${theme && theme !== themes[0] ? `theme "${theme}": ` : ""}drawn at ${worstFps} and at 120 fps, the same moment differs by ${worstD.toFixed(1)}/255${id === "M8" ? " with the Demo rhythm" : ""}`;
          // A scene too slow for software GL is drawn at a few dozen pixels, where a thin line covers whole pixels and
          // sampling differences between frame rates grow; there only a gross difference fails, and --gpu decides.
          const limit = heavy ? LIMITS.E3.error * LIMITS.E3.heavy : LIMITS.E3.error;
          const small = heavy ? `; drawn at ${tiny.w}x${tiny.h} because it is slow here, so mm-scene check --gpu on a Mac decides` : "";
          if (worstD > limit) E(id, `${what} (limit ${limit}${small}); scale every per-frame amount by u_dt and weight each frame's light by its duration`);
          else if (worstD > LIMITS.E3.error) W(id, `${what} (limit ${LIMITS.E3.error}${small})`);
          else if (worstD > LIMITS.E3.warn) W(id, `${what} (aim under ${LIMITS.E3.warn})`);
        }
      }
    } else if (want("E3")) ran.add("E3");

    // E13: motion timing. Everything moves the same distance in the same time at any frame rate. A scene moved by u_time
    // and u_phase alone is where it should be at any frame rate by construction, and a brain is checked where it runs
    // (E13 brain); a feedback scene's carried-over picture is followed here: a texture put in as the frame before has to
    // go the same way in the same time at 120, 60 and 30 fps, uneven, and in one long step (lib/motion.mjs). Music
    // scenes also with music on but steady, so their music-driven rates are held to it without counting how each frame
    // samples a changing level. The same measure as the Mac's core check (mac/Tests/MotionTimingChecks.swift).
    if (want("E13")) {
      if (s.info.feedback) {
        log("motion timing");
        const z = heavy ? tiny : small, lift = 60;
        const modes = isMusic ? (heavy ? ["steady"] : ["silence", "steady"]) : ["silence"];
        // One run from a seed: its seed's gray levels and mean, and the picture it ends on, softened.
        const run = async (audio, kind, steps) => {
          await ev(([zz, a]) => MM.reset({ ...zz, audio: a }), [z, audio]);
          const seeded = await ev(([k, l]) => MM.seed(k, l), [kind, lift]);
          await ev((st) => MM.runSteps(300, st), steps);
          return { seeded, end: softGrey(await thumbAll(), z.w, z.h) };
        };
        const carriedOver = async (audio, steps) => {
          const [t, f, l] = [await run(audio, "texture", steps), await run(audio, "flat", steps), await run(audio, "lighter", steps)];
          return { start: softGrey(t.seeded.grey, z.w, z.h).map((v) => v - t.seeded.mean), end: carried(t.end, f.end, l.end, lift) };
        };
        let worst = 0, worstWhat = "", followed = 0;
        for (const audio of modes) {
          // Over 16 refreshes (0.13 s), or 8 or 4 when it moves (or zooms) so far in that time that under half the blocks
          // with texture can be followed at 120 fps, or they move over 3 px on average: a block that moves further
          // scales and shears on the way, and is followed less exactly than to a tenth of a pixel.
          let histories, start, referenceFlow, window, placeable;
          for (const n of [16, 8, 4]) {
            window = n;
            histories = carryHistories(n);
            const ref = await carriedOver(audio, histories[0].steps);
            start = ref.start;
            placeable ??= flow(start, start, z.w, z.h).filter(Boolean).length;
            referenceFlow = flow(start, ref.end, z.w, z.h);
            const moves = referenceFlow.filter(Boolean).map((v) => Math.hypot(v[0], v[1]));
            if (moves.length * 2 >= placeable && moves.reduce((a, b) => a + b, 0) <= 3 * moves.length) break;
          }
          for (const h of histories.slice(1).filter((x) => !heavy || x.name === "30 fps" || x.name.startsWith("uneven"))) {
            const d = flowDifference(referenceFlow, flow(start, (await carriedOver(audio, h.steps)).end, z.w, z.h));
            followed = Math.max(followed, d.followed);
            if (d.off >= worst) {
              worst = d.off;
              worstWhat = `${audio === "steady" ? "with music, " : ""}at ${h.name} over ${window} 120ths of a second, ${(d.off * 100).toFixed(1)}% of ${d.followed} blocks of what it carries over went another way than at 120 fps (more than 0.75 px at ${z.w}x${z.h}; they move ${d.meanMove.toFixed(1)} px at 120 fps)`;
            }
          }
        }
        metrics.motionTiming = +(worst * 100).toFixed(1);
        if (!followed) I("E13", "nothing it carries over could be followed (it moves more than 8 px in 4 120ths of a second at this size, or fades away first), so only its clock is held to time");
        if (worst > LIMITS.E13.carried) E("E13", `${worstWhat} (limit ${LIMITS.E13.carried * 100}%): it moves by frame count; scale every per-frame move, zoom and turn by u_dt (pow(1.0 + zoom, u_dt * 60.0), a turn of rate * u_dt)`);
        else ran.add("E13");
      } else ran.add("E13");
    }

    if (!stateful && want("A2")) {
      log("loop");
      // A2: a seamless loop: phase 1 draws what phase 0 draws.
      const frameAt = async (ph) => { await ev((z) => MM.reset({ ...z, audio: "silence" }), small); await ev((p) => MM.frame(0, 0, p), ph); return ev(() => MM.thumbRGB(1e9, 1e9)); };
      const d = meanAbs(await frameAt(0), await frameAt(1));
      metrics.loopSeam = +d.toFixed(2);
      if (type === "ambient") {
        ran.add("A2");
        if (d > LIMITS.A2.seam) E("A2", `the loop has a seam: the frame at the end of its ${s.info.period} s period is ${d.toFixed(1)}/255 off the first (limit ${LIMITS.A2.seam}); use time only as cos and sin of whole multiples of 2π·u_phase`);
      }
    } else if (type === "ambient" && want("A2")) I("A2", "a scene with state (trails or a brain) can't repeat exactly; it runs on and never jumps instead");

    if (type === "ambient" && def.fullRate === true && want("A3")) {
      // The app draws a full-rate scene on every refresh and never blends its frames, so there is nothing to interpolate.
      ran.add("A3");
      I("A3", "full-rate: the app draws it on every refresh and never blends its frames");
    } else if (type === "ambient" && want("A3")) {
      log("interpolation");
      // A3: drawn at a quarter of 120 fps and blended up, the in-between frame matches the truly drawn one.
      // Double edges are local (a moving line drawn twice at half strength), so besides the whole frame the worst
      // region counts: cells a 32nd of the width by a quarter of the height.
      let worstD = 0, worstCell = 0;
      const cells = (a, b) => {
        const w = small.w, h = small.h, gx = 32, gy = 4, sum = new Float64Array(gx * gy), cnt = new Float64Array(gx * gy);
        for (let i = 0; i < a.length; i++) { const p = Math.floor(i / 3), x = p % w, y = Math.floor(p / w), c = Math.min(gy - 1, Math.floor((y * gy) / h)) * gx + Math.min(gx - 1, Math.floor((x * gx) / w)); sum[c] += Math.abs(a[i] - b[i]); cnt[c]++; }
        return Math.max(...Array.from(sum, (v, c) => v / cnt[c]));
      };
      for (const t0 of [300, 777, 1234]) {
        const drawAt = async (fps, sec) => { await ev((z) => MM.reset({ ...z, audio: "silence" }), small); if (stateful) await ev(([a, b, c]) => MM.run(a, b, c), [t0 - 2, 2 + sec, fps]); else await ev((t) => MM.frame(t, 1 / 30), t0 + sec); return ev(() => MM.thumbRGB(1e9, 1e9)); };
        const a = await drawAt(30, 0), b = await drawAt(30, 4 / 120), mid = await drawAt(120, 2 / 120);
        const blend = a.map((v, i) => (v + b[i]) / 2);
        worstD = Math.max(worstD, meanAbs(blend, mid));
        worstCell = Math.max(worstCell, cells(blend, mid));
      }
      metrics.interpolation = +worstD.toFixed(2);
      metrics.interpolationRegion = +worstCell.toFixed(2);
      ran.add("A3");
      if (worstD > LIMITS.A3.blend) E("A3", `blending frames drawn at 30 fps misses the truly drawn in-between by ${worstD.toFixed(1)}/255 (limit ${LIMITS.A3.blend}); fast or sharp movement shows double edges at a quarter rate (if it needs every frame, set fullRate: true in scene.js and declare capabilities["full-rate"] in scene.json)`);
      else if (worstCell > LIMITS.A3.region) E("A3", `blending frames drawn at 30 fps misses the truly drawn in-between by ${worstCell.toFixed(1)}/255 in its worst region (limit ${LIMITS.A3.region}): double edges where something moves fast or sharp (if it needs every frame, set fullRate: true in scene.js and declare capabilities["full-rate"] in scene.json)`);
    }

    log("themes");
    // E8: every theme draws. E9: 24 Random palettes (all six harmonies) stay readable, and Remixes of sieveme (warn).
    for (const id of want("E8") ? s.info.themes : []) {
      await ev(([t, z]) => MM.reset({ ...z, theme: t }), [id, { ...tiny, audio: hear }]);
      await settle(300, 0.5);
      const g = await ev(() => MM.grid(1, 1));
      ran.add("E8");
      if (g.max - g.min < 4) (tiny.w >= 160 ? E : I)("E8", `theme "${id}" draws a flat frame${tiny.w >= 160 ? "" : ` at the ${tiny.w}x${tiny.h} it was checked at; look at it bigger`}`);
    }
    if (themeable && want("E9")) {
      const contrastWith = async (o) => { await ev((z) => MM.reset(z), { ...small, audio: hear, ...o }); await settle(300, 0.5); return (await ev(() => MM.stats())).contrast; };
      const own = await contrastWith({});
      let worstC = Infinity, worstPal = null;
      for (const { palette, harmony } of randomPalettes(heavy ? 8 : quick ? 6 : 24)) {
        const c = await contrastWith({ palette });
        if (c < worstC) { worstC = c; worstPal = { harmony, palette }; }
      }
      const need = Math.max(LIMITS.E9.floor, 1 + LIMITS.E9.keep * (own - 1));
      metrics.contrast = +own.toFixed(2);
      metrics.randomContrast = +worstC.toFixed(2);
      ran.add("E9");
      if (worstC < need) E("E9", `with a Random ${worstPal.harmony.toLowerCase()} palette its contrast falls to ${worstC.toFixed(2)}:1, against ${own.toFixed(2)}:1 with sieveme (at least ${need.toFixed(2)}:1; ${JSON.stringify(worstPal.palette)}); keep it readable with any six colors`);
      // Remix (the app's: sieveme's six colors in new roles, ground and raised from the three darkest). It warns for
      // now: whether a scene or the Remix rule should give is still being settled with the theme selector.
      let worstR = Infinity, worstMap = null;
      for (const { palette, map } of remixes(BRAND, heavy ? 2 : quick ? 4 : 8)) {
        const c = await contrastWith({ palette });
        if (c < worstR) { worstR = c; worstMap = map; }
      }
      metrics.remixContrast = +worstR.toFixed(2);
      if (worstR < need) W("E9", `with sieveme remixed (${Object.entries(worstMap).filter(([k, v]) => k !== v).map(([k, v]) => `${k} takes ${v}`).join(", ")}) its contrast falls to ${worstR.toFixed(2)}:1 (at least ${need.toFixed(2)}:1)`);
    }

    if (want("E10")) {
    log("sizes");
    // E10: the same picture at two sizes, and at lower Detail (fewer pixels, upscaled by the app): SSIM at the
    // smaller size. Sized by height, never in pixels. The frames are the same on every machine: sized by
    // speed, a slow machine drew them a third as wide and failed correct scenes on pixel-wide lines. Only when the
    // three stills would take longer than the budget here do they shrink, and then E10 relaxes, never tightens.
    {
      const lowest = Math.max(0.25, Math.min(0.5, s.info.minDetail ?? 0.35));
      const at = (w0, f) => { const w = Math.max(64, Math.round((w0 * f) / 4) * 4); return { w, h: Math.max(18, Math.round((w * 9) / 32)) }; };
      const perGrab = stateful ? 15 : 1; // settle(300, 0.5): 15 frames at 30 fps for a scene that carries state
      const cost = (w0) => perGrab * msPx * [1, 0.5, lowest / 2].reduce((n, f) => { const z = at(w0, f); return n + z.w * z.h; }, 0) / 1000;
      let fullW = LIMITS.E10.frame;
      const projected = cost(fullW);
      if (projected > LIMITS.E10.budgetSec) fullW = Math.max(64, Math.round((fullW * Math.sqrt(LIMITS.E10.budgetSec / projected)) / 4) * 4);
      const shrunk = fullW < LIMITS.E10.frame, small = shrunk || heavy;
      const full = at(fullW, 1);
      if (shrunk) I("E10", `sizes: drawn at ${full.w} wide, not ${LIMITS.E10.frame}, because it is slow here (about ${projected.toFixed(0)} s at full size); mm-scene check --gpu on a Mac decides`);
      sizes.e10Full = full;
      const grab = async (z) => { await ev(([zz]) => MM.reset({ ...zz, audio: "silence" }), [z]); await settle(300, 0.5); return ev(() => MM.thumb(1e9, 1e9)); };
      const down = (img, w, h, tw, th) => { const out = new Float32Array(tw * th), cnt = new Float32Array(tw * th); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = Math.min(th - 1, Math.floor((y * th) / h)) * tw + Math.min(tw - 1, Math.floor((x * tw) / w)); out[c] += img[y * w + x]; cnt[c]++; } return out.map((v, i) => v / cnt[i]); };
      const big = await grab(full);
      const half = at(fullW, 0.5), halfImg = await grab(half);
      const sizeS = ssim(down(big, full.w, full.h, half.w, half.h), halfImg, half.w, half.h);
      metrics.ssimSize = +sizeS.toFixed(3);
      const low = at(fullW, lowest / 2), lowImg = await grab(low); // a quarter-size frame against the half-size one: Detail 0.5 to 1
      const detailS = ssim(down(halfImg, half.w, half.h, low.w, low.h), lowImg, low.w, low.h);
      metrics.ssimDetail = +detailS.toFixed(3);
      metrics.e10Width = full.w;
      ran.add("E10");
      // Drawn small or slowly because it is slow here, a line a pixel wide makes any two sizes look different: only a
      // gross difference fails, and --gpu on a Mac decides.
      const slow = heavy && !shrunk ? "checked with shortened runs because it is slow here" : "drawn that small because it is slow here";
      const sizeFail = small ? LIMITS.E10.heavyFloor : LIMITS.E10.ssimSize;
      if (sizeS < sizeFail) E("E10", `looks different at ${full.w} and ${half.w} wide (SSIM ${sizeS.toFixed(2)}, at least ${sizeFail}); size everything by u_res.y, never in pixels`);
      else if (sizeS < LIMITS.E10.ssimSize) W("E10", `looks different at ${full.w} and ${half.w} wide (SSIM ${sizeS.toFixed(2)}, at least ${LIMITS.E10.ssimSize}), ${slow}; mm-scene check --gpu on a Mac decides`);
      const detailFail = small ? LIMITS.E10.detailFloor : LIMITS.E10.ssimDetail;
      if (detailS < detailFail) E("E10", `looks different at Detail ${lowest} (SSIM ${detailS.toFixed(2)} against Detail 1, at least ${detailFail}); size everything by u_res.y, or raise minDetail to 0.5 at most`);
      else if (detailS < LIMITS.E10.ssimDetail) W("E10", `looks different at Detail ${lowest} (SSIM ${detailS.toFixed(2)} against Detail 1, at least ${LIMITS.E10.ssimDetail}), ${slow}; mm-scene check --gpu on a Mac decides`);
    }
    }

    if ((s.info.feedback || s.info.agents) && want("H2", "E1")) {
      log("resources");
      // H2: each resource it asks for changes the picture (or it isn't buying quality).
      for (const [cap, flag] of [["feedback", "noFeedback"], ["agents", "noAgents"]]) {
        if (!s.info[cap]) continue;
        const at = async (off) => { await ev(([z, f, o]) => MM.reset({ ...z, [f]: o }), [{ ...small, audio: hear }, flag, off]); await ev(() => MM.run(20, 2, 30)); return thumbAll(); };
        const d = relDiff(await at(false), await at(true));
        metrics[`buys_${cap}`] = +(d * 100).toFixed(1);
        if (type === "performance") ran.add("H2");
        if (d < LIMITS.H2.buys) (type === "performance" ? E : W)(type === "performance" ? "H2" : "E1", `turning ${cap} off barely changes the picture (${(d * 100).toFixed(1)}% of its detail); drop it, it costs without buying quality`);
      }
    }

    log("cost");
    // Cost against smoke per pixel, in the same browser, and how it scales with Detail (E12). Software GL is only a
    // guide (much slower than a GPU at some things, such as indexing uniform arrays), so there it only informs; with
    // --gpu (a Mac's GPU) the type's budget is enforced. `mm-scene bench` measures the real thing in the app.
    if (ref?.ms && want("A4", "M1", "H1", "E12")) {
      // On the GPU, at the bench's size (3840x1080, half the G9) and its Detail 0.5 (1920x540), timing the GPU's work
      // alone (MM.gpuTime): a frame's JavaScript and wait are as long as a cheap scene's whole frame at the sizes the
      // other checks draw, which made smoke 1.7x itself and Detail 0.5 cost up to 2.6x Detail 1 on an M5 Max.
      // There reference smoke is timed again between the scene's runs, three times each, and the cost is the median of
      // their ratios: a GPU's speed drifts over the minutes a check takes (its heat, other apps), and against a reference
      // timed at the start the app's own smoke, which in WebGL draws the reference's noise, came out 1.00x one run and
      // 1.04x another.
      const gpu = hardware && ref.gpuMs > 0;
      const z = gpu ? { w: 3840, h: 1080 } : sized(250, 960);
      await ev((zz) => MM.reset(zz), { ...z, audio: hear });
      await ev(() => MM.run(5, 0.1, 30));
      let ms, ratio;
      const yard = gpu ? await open(referencePath()) : null;
      if (yard && !yard.error) {
        await yard.page.evaluate((zz) => MM.reset(zz), z);
        await yard.page.evaluate(() => MM.run(5, 0.2, 30));
        const pairs = [];
        for (let i = 0; i < 3; i++) {
          const r = await yard.page.evaluate(() => MM.gpuTime());
          pairs.push([await ev(() => MM.gpuTime()), r]);
        }
        await yard.page.close();
        const rs = pairs.map(([a, b]) => a / b).sort((a, b) => a - b);
        ratio = rs[1];
        ms = pairs.map(([a]) => a).sort((a, b) => a - b)[1];
      } else {
        ms = await ev(([g, n]) => (g ? MM.gpuTime() : MM.time(n)), [gpu, quick ? 3 : 6]);
        ratio = gpu ? ms / ref.gpuMs : ms / (z.w * z.h) / (ref.ms / (960 * 270));
      }
      metrics.costVsSmoke = +ratio.toFixed(2);
      const hz = { w: Math.round(z.w / 8) * 4, h: Math.round(z.h / 2) };
      await ev((zz) => MM.reset(zz), { ...hz, audio: hear });
      await ev(() => MM.run(5, 0.1, 30));
      const halfMs = await ev(([g, n]) => (g ? MM.gpuTime() : MM.time(n)), [gpu, quick ? 3 : 6]);
      metrics.halfDetailCost = +(halfMs / ms).toFixed(2);
      const { budget, limit } = budgetFor(manifest);
      const id = { ambient: "A4", music: "M1", performance: "H1" }[type] ?? "A4";
      const why = isMusic ? "Music scenes hold 60 fps on slower Macs" : `the ${TYPES[type]?.name ?? type} budget`;
      if (hardware) {
        ran.add(id); ran.add("E12");
        metrics.estMs = +((ms / (z.w * z.h)) * 3840 * 1080).toFixed(2);
        if (ratio > budget) E(id, `costs ${ratio.toFixed(2)}× the reference (Smoke's cost) per pixel on ${renderer}, over the ${budget}× budget (${why})`);
        if (halfMs / ms > LIMITS.E12.halfDetail) E("E12", `at Detail 0.5 it still takes ${((halfMs / ms) * 100).toFixed(0)}% of its Detail 1 time (at most ${LIMITS.E12.halfDetail * 100}%), so Auto can't rescue a slower Mac`);
      } else {
        if (ratio > limit) W(id, `costs roughly ${ratio.toFixed(1)}× the reference (Smoke's cost) per pixel in software GL, past ${limit}× (${why}, budget ${budget}×); run mm-scene bench on a Mac to measure it`);
        else I(id, `costs roughly ${ratio.toFixed(1)}× the reference (Smoke's cost) per pixel in software GL (budget ${budget}×); mm-scene bench measures it on a Mac`);
        I("E12", `at Detail 0.5 it takes about ${((halfMs / ms) * 100).toFixed(0)}% of its Detail 1 time in software GL (at most ${LIMITS.E12.halfDetail * 100}% on the GPU); mm-scene bench measures it`);
      }
    }

    log("the preview");
    // The preview still a listing shows.
    if (opts.stillOut) {
      await ev(() => MM.reset({ w: 1920, h: 540, audio: "demo" }));
      if (stateful) await ev(() => MM.run(10, 4, 30));
      else await ev(() => MM.frame(300, 1 / 30));
      const png = await ev(() => MM.png());
      await opts.stillOut(Buffer.from(png.split(",")[1], "base64"));
    }
    for (const e of s.errors) E("E2", `page error: ${e}`);
  } finally {
    await page.close();
  }
  if (process.env.MM_SDK_SIZES_OUT) {
    sizes.renderer = metrics.renderer;
    sizes.failed = errors.map((e) => e.split(" ")[0]);
    try { appendFileSync(process.env.MM_SDK_SIZES_OUT, JSON.stringify(sizes) + "\n"); } catch {}
  }
  return { errors, warnings, info, metrics, ran: [...ran], flashRuns };
}

/** The yardstick, the reference in this browser: its milliseconds per frame at 960x270 (cost), and its pace in silence (A1, M4). */
const paceCache = new Map();
/** The reference's pace in silence at a size, span and frame rate, as the flash run measures it (cached for the process). */
function referencePace(open, size, seconds, fps) {
  const key = `${size.w}x${size.h}:${seconds}:${fps}`;
  if (!paceCache.has(key)) paceCache.set(key, (async () => {
    const s = await open(referencePath());
    if (s.error) return null;
    await s.page.evaluate((z) => MM.reset({ ...z, audio: "silence" }), size);
    await s.page.evaluate(() => MM.run(30, 1, 30));
    const f = await s.page.evaluate(([sec, r]) => MM.flashRun(31, sec, r), [seconds, fps]);
    await s.page.close();
    return { pace: f.pace, paceFieldMax: f.paceFieldMax };
  })());
  return paceCache.get(key);
}

export async function reference(open, { quick = false } = {}) {
  const s = await open(referencePath());
  if (s.error) return null;
  const ev = (f, ...a) => s.page.evaluate(f, ...a);
  await ev(() => MM.reset({ w: 960, h: 270 }));
  await ev(() => MM.run(5, 0.2, 30));
  const ms = await ev(() => MM.time(8));
  // On a GPU, also its GPU time at the bench's size, which the cost checks compare there (render.mjs, "cost").
  let gpuMs;
  if (!/swiftshader|llvmpipe|software/i.test(await ev(() => MM.renderer()))) {
    await ev(() => MM.reset({ w: 3840, h: 1080 }));
    await ev(() => MM.run(5, 0.2, 30));
    gpuMs = await ev(() => MM.gpuTime());
  }
  // The pace at the size the flash runs use (small frames; the pace reads a coarse grid, so size hardly matters).
  await ev(() => MM.reset({ w: 320, h: 90 }));
  await ev(() => MM.run(30, 1, 30));
  const f = await ev(([sec, fps]) => MM.flashRun(31, sec, fps), quick ? [RUNS.quick.seconds, RUNS.quick.fps] : [RUNS.full.seconds, RUNS.full.fps]);
  await s.page.close();
  return { ms, gpuMs, pace: f.pace, paceFieldMax: f.paceFieldMax };
}
