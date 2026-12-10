// The MCP server's tools, resources, prompts and instructions (server.mjs keeps the transport). Every tool has a title
// and annotations (hints a client may use to run read-only tools in parallel or ask before a write), and an inputSchema
// that refuses arguments it doesn't take (server.mjs validates each call against it before run). A tool's tool result
// is complete as text; isError means the tool couldn't do its job, not that a scene has errors.
//
// A tool runs as run(args, ctx), ctx = { progress, signal, base } (server.mjs): progress(message) sends a progress
// notification when the call asked for them; signal aborts when the client cancels the call; base is the folder a
// relative dir resolves against ({ dir, from }: the client's root, else the server's cwd). The three drawing tools
// (check, still, pack) take turns in one lane (lane.mjs), and check, pack and metal run as mm-scene children that
// stream their steps and are killed on cancel.
import { readFileSync, existsSync, statSync } from "node:fs";
import { join, dirname, resolve, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn, execFileSync } from "node:child_process";
import { makeLane, Canceled } from "./lane.mjs";
export { Canceled };
import { formatReport, shown } from "../lib/check.mjs";
import { still } from "../lib/still.mjs";
import { CAPABILITIES, FEEDS, TYPES, TAGS, API_VERSION, PACKAGE_GRANTS, notYet, notYetLine } from "../lib/catalog.mjs";
import { RUNS } from "../lib/render.mjs";
import { servePreview } from "../lib/preview.mjs";
import { validId } from "../lib/manifest.mjs";
import { devKeyStatus, formatDevKeyStatus, CONTRIBUTING } from "../lib/devkey.mjs";
import { DOCS, doc } from "../lib/docs.mjs";

export const sdk = join(dirname(fileURLToPath(import.meta.url)), "..");
const cli = join(sdk, "bin", "mm-scene.mjs");
export const log = (...a) => console.error("[mm-scene-mcp]", ...a.map((x) => (x instanceof Error ? shown(x.stack ?? x) : typeof x === "string" ? shown(x) : x)));
/** The previews this server started, by port; the server closes them on shutdown. */
export const previews = new Map();

/** Annotations: a read-only tool changes nothing the person keeps (scene_check's Metal compile cache lives outside the
 *  scene folder); a writer adds or rewrites files of its own and never deletes the person's. No tool reaches past this
 *  Mac, so openWorldHint is false throughout. */
const reads = (title) => ({ title, annotations: { title, readOnlyHint: true, openWorldHint: false } });
const writes = (title, idempotentHint) => ({ title, annotations: { title, readOnlyHint: false, destructiveHint: false, idempotentHint, openWorldHint: false } });
/** An object schema that takes only the properties it names. */
const args = (properties, extra = {}) => ({ type: "object", properties, additionalProperties: false, ...extra });

const dirArg = { type: "string", description: "The scene package folder (holding scene.json and scene.js). Default: the client's project folder (its root), else the server's folder; a relative path resolves against it." };
export const TOOLS = [
  {
    name: "scene_contract",
    ...reads("Scene API contract"),
    description: "The Magic Scene API (Motion Magic Desktop's scenes): how a scene plugs into the engine, the manifest (scene.json), types, Reacts-to tags, capabilities (rights), themes, a summary of the standards every scene is checked against (each in full in the resource mmscene://docs/standard), and dev keys (signing a scene to try it on a Mac). What only built-in scenes can use is left out (mmscene://docs/built-in-only). Read this before writing or changing a scene.",
    inputSchema: args({}),
    run: () => text(contractText()),
  },
  {
    name: "scene_catalog",
    ...reads("Scene catalog"),
    description: "The types, Reacts-to tags, capabilities and feeds a scene.json may use, as JSON. A capability or feed with packages: false is for built-in scenes only today: the app refuses an added scene that asks for it (a plain check warns; pack and check --strict refuse it). packageGrants lists the capabilities an added scene may have; notYet lists everything an added scene can't do yet, with what the app and the checks do about each.",
    inputSchema: args({}),
    run: () => text(JSON.stringify({ api: API_VERSION, types: TYPES, tags: TAGS, capabilities: CAPABILITIES, feeds: FEEDS, packageGrants: PACKAGE_GRANTS, notYet: notYet() }, null, 2)),
  },
  {
    name: "scene_new",
    ...writes("New scene", false),
    description: "Make a new scene package from the starter (a small scene that passes every check) in a new folder named after the id.",
    inputSchema: args({
      id: { type: "string", description: "Lower-case id with hyphens, like northern-lights" },
      parent: { type: "string", description: "Folder to make it in (default: the current folder)" },
      type: { type: "string", enum: Object.keys(TYPES), description: "ambient (calm, cheap), music (drawn from the music, ♪, cheap and always 60 fps or more) or performance (looks first)" },
    }, { required: ["id"] }),
    run: async (a, ctx = {}) => {
      if (!validId(a.id)) return text("id: 3 to 40 lower-case letters, digits and single hyphens, like northern-lights", true);
      const f = sceneDir(a.parent, ctx);
      const r = await runChild(["new", a.id, "--dir", f.dir, "--type", a.type ?? "ambient"]);
      return withFolder(text(childText(r), r.code !== 0), f);
    },
  },
  {
    name: "scene_check",
    ...reads("Check a scene"),
    description: "Check a scene against the vetting standard: every message starts with its check id (E1-E13 for every scene, A1-A5 Ambient, M1-M8 Music, H1-H5 High performance; mmscene://docs/standard explains each). Covers the manifest and rights, the shader's hygiene, the Metal conversion, flashes (seizure safety), frame rates, motion timing (moves by time, never by frame count), palettes and Random, themes, sizes and Detail, pace, the loop seam, and the music. Errors must be fixed; warnings should be. Takes a minute or a few (quick: about half; only: just some checks).",
    inputSchema: args({
      dir: dirArg,
      quick: { type: "boolean", description: `Shorter runs: flashes over ${RUNS.quick.seconds} s at ${RUNS.quick.fps} fps instead of ${RUNS.full.seconds} s at ${RUNS.full.fps} fps` },
      strict: { type: "boolean", description: "What pack requires (a Themeable scene's six themes)" },
      listing: { type: "boolean", description: "Also the stricter rules a marketplace listing needs" },
      gpu: { type: "boolean", description: "Draw on this machine's GPU so cost is measured and enforced (on a Mac)" },
      draw: { type: "boolean", description: "Run the drawing checks (default true); false for the fast static checks only" },
      only: { type: "array", items: { type: "string", pattern: "^[EAMHeamh][0-9]+$" }, description: "Just these checks, by id (e.g. [\"E7\", \"M7\"]), to re-check a fix quickly" },
    }),
    run: async (a, ctx = {}) => {
      const f = sceneDir(a.dir, ctx);
      const missing = noScene(f);
      if (missing) return missing;
      const argv = ["check", f.dir, "--json", "--verbose", ...(a.quick ? ["--quick"] : []), ...(a.strict ? ["--strict"] : []),
        ...(a.listing ? ["--listing"] : []), ...(a.gpu ? ["--gpu"] : []), ...(a.draw === false ? ["--no-draw"] : []), ...(a.only?.length ? ["--only", a.only.join(",")] : [])];
      return drawing("scene_check", ctx, async (say) => {
        const c = await runChild(argv, { onLine: stepsTo(say), signal: ctx.signal });
        if (c.stopped === "canceled") throw new Canceled();
        let r;
        try { r = JSON.parse(c.stdout); } catch { r = null; }
        if (!r || typeof r !== "object" || !Array.isArray(r.errors)) return withFolder(text(`scene_check couldn't check the scene${c.stopped === "timeout" ? " (it ran past 10 minutes)" : ""}:\n${lastLines(c.stderr)}`, true), f);
        r.folder = f.dir;
        // A scene with errors is a check that did its job: the first line says FAIL and how many, and isError stays false.
        const n = (k) => `${r[k].length} ${k.slice(0, -1)}${r[k].length === 1 ? "" : "s"}`;
        const verdict = `${r.ok ? "ok" : "FAIL"}: ${n("errors")}, ${n("warnings")}`;
        return { content: [{ type: "text", text: `${verdict}\n${formatReport(r)}\n${folderLine(f)}` }, { type: "text", text: JSON.stringify(r) }], isError: false };
      });
    },
  },
  {
    name: "scene_still",
    ...reads("Look at a scene"),
    description: "Render the scene and return the frames as images to look at (1920x540 by default, the screen's 32:9 shape, without the host's grain and vignette). Pass several times to see motion. Stateful scenes (feedback, brains) run for a few seconds up to each time.",
    inputSchema: args({
      dir: dirArg,
      times: { type: "array", items: { type: "number" }, minItems: 1, maxItems: 4, description: "Scene seconds to show (default [300]); at most 4" },
      theme: { type: "string", description: "A theme id (default: sieveme)" },
      audio: { type: "string", enum: ["silence", "demo", "test", "fast"], description: "Music, through the app's own analysis: silence, the app's Demo rhythm (default), its Test signal (a steady stereo tone), or a fast 180 bpm track with sixteenths" },
      params: { type: "object", description: "Param values to try, by key", additionalProperties: { type: "number" } },
      width: { type: "integer", minimum: 320, maximum: 3840, description: "Width in pixels, 320 to 3840 (default 1920; height is width x 9/32)" },
    }),
    run: async (a, ctx = {}) => {
      const f = sceneDir(a.dir, ctx);
      const missing = noScene(f);
      if (missing) return missing;
      const scene = join(f.dir, "scene.js");
      const w = a.width ?? 1920;
      return drawing("scene_still", ctx, async (say) => {
        const content = [];
        for (const t of a.times ?? [300]) {
          // A cancel stops before the next frame; the frame being drawn closes its browser on the way out.
          if (ctx.signal?.aborted) throw new Canceled();
          say(`t = ${t} s`);
          const png = await still(scene, { time: t, theme: a.theme ?? null, audio: a.audio ?? "demo", params: a.params ?? {}, w, h: Math.round((w * 9) / 32) });
          if (png.error) return withFolder(text(`shader error:\n${png.error}`, true), f);
          content.push({ type: "text", text: `t = ${t} s` }, { type: "image", data: png.toString("base64"), mimeType: "image/png" });
        }
        content[0] = { type: "text", text: `${content[0].text}\n${folderLine(f)}` };
        return { content };
      });
    },
  },
  {
    name: "scene_metal",
    ...writes("Convert to Metal", true),
    description: "Convert the scene's GLSL to Metal for the Mac app (metal/<id>.metal and .json), with the SDK's own pinned glslang and spirv-cross.",
    inputSchema: args({ dir: dirArg }),
    run: async (a, ctx = {}) => {
      const f = sceneDir(a.dir, ctx);
      const missing = noScene(f);
      if (missing) return missing;
      // Out of the lane: it opens no browser and takes seconds.
      const tr = tracker(ctx);
      try {
        const c = await runChild(["metal", f.dir], { onLine: (l) => l.trim() && tr.step(l.trim()), signal: ctx.signal });
        if (c.stopped === "canceled") throw new Canceled();
        return withFolder(text(childText(c), c.code !== 0), f);
      } finally { tr.stop(); }
    },
  },
  {
    name: "scene_pack",
    ...writes("Pack a scene", true),
    description: "Check strictly, convert to Metal, take the preview still and write dist/<id>-<version>.mmscene, the file a user double-clicks to install.",
    inputSchema: args({ dir: dirArg, listing: { type: "boolean", description: "Apply the marketplace listing rules" } }),
    run: async (a, ctx = {}) => {
      const f = sceneDir(a.dir, ctx);
      const missing = noScene(f);
      if (missing) return missing;
      return drawing("scene_pack", ctx, async (say) => {
        const c = await runChild(["pack", f.dir, "--verbose", ...(a.listing ? ["--listing"] : [])], { onLine: stepsTo(say), signal: ctx.signal });
        if (c.stopped === "canceled") throw new Canceled();
        const r = withFolder(text(childText(c), c.code !== 0), f);
        return { ...r, content: [...r.content, { type: "text", text: packNote(devKeyStatus({ dir: f.dir }), a.listing) }] };
      });
    },
  },
  {
    name: "scene_dev_key",
    ...reads("Dev key status"),
    description: "The person's dev key, read-only: whether this Mac has one (the keychain item's presence, never its secret), its sieveme.com certificate (name, short fingerprint, the 24 hours a free copy plays its scenes), whether Motion Magic Desktop on this Mac trusts it, how dist/'s bundles are signed, any private key lying in the scene folder, and every step from here with the next one marked and who does it. Call it when they ask about keys, signing, certificates, 'unsigned', trying a scene in Motion Magic Desktop or sharing it with testers, and before packing for anyone else. It never makes, reads, moves or deletes a key.",
    inputSchema: args({ dir: dirArg }),
    run: (a, ctx = {}) => {
      const f = sceneDir(a.dir, ctx);
      const s = devKeyStatus({ dir: f.dir });
      return { content: [{ type: "text", text: `${formatDevKeyStatus(s)}\n${folderLine(f)}` }, { type: "text", text: JSON.stringify(s) }] };
    },
  },
  {
    name: "scene_preview",
    ...writes("Live preview", true),
    description: "Start a live preview in the user's browser (controls, themes, demo music; reloads on save) and return its address for them to open.",
    inputSchema: args({ dir: dirArg, port: { type: "integer", minimum: 1024, maximum: 65535, description: "The port to serve on, 1024 to 65535 (default 5178)" } }),
    run: async (a, ctx = {}) => {
      const f = sceneDir(a.dir, ctx);
      const dir = f.dir;
      const port = a.port ?? 5178;
      if (!Number.isInteger(port) || port < 1024 || port > 65535) return text("port: a whole number from 1024 to 65535", true);
      let served = previews.get(port);
      if (served && served.dir !== dir) return text(`port ${port} already previews ${served.dir}; pick another port`, true);
      // Kept while it starts, so a second call for the same port waits for this one rather than starting another.
      if (!served) {
        served = { dir, ready: servePreview(dir, port, { log }) };
        previews.set(port, served);
        served.ready.then((s) => { served.server = s; }, () => previews.delete(port));
      }
      try { await served.ready; }
      catch (e) { return text(e.code === "EADDRINUSE" ? `port ${port} is already in use; pick another port` : `the preview couldn't start: ${e.message}`, true); }
      return text(`Open http://127.0.0.1:${port}/?live in a browser. It reloads when scene.js changes.\n${folderLine(f)}`);
    },
  },
];

export { doc };

/** What scene_contract sends: the entry page, the shader contract (the repo's own when the SDK sits in it, else the
 *  SDK's copy, which leaves out what only built-in scenes can use) and the dev-keys guide. */
export function contractText({ inRepo = existsSync(join(sdk, "..", "web", "scenes", "README.md")) } = {}) {
  const contract = readFileSync(inRepo ? join(sdk, "..", "web", "scenes", "README.md") : join(sdk, "vendor", "scene-contract.md"), "utf8");
  return `${doc("scene-api")}

---

# The shader contract

${contract.replace(/^# .*\n/, "")}

---

${doc("dev-keys")}`;
}

/** What a packed bundle's signing means, after scene_pack. */
export function packNote(s, listing) {
  const lines = [];
  if (s.strays.length) lines.push(`WARNING: the scene folder holds what looks like a private key (${s.strays.join(", ")}). Tell the person, and have them move it out of the folder before they share, commit or submit anything.`);
  const last = s.packed.at(-1);
  if (last) lines.push(`Signing: ${last.file} is ${last.signed}. ${last.signed === "unsigned" ? "Motion Magic Desktop adds it only in tester and local builds. Sign scenes with a free dev key: mm-scene dev-key new (scene_dev_key has the steps)." : ""}`.trim());
  if (listing) lines.push(`To submit: the person uploads the .mmscene themselves at ${CONTRIBUTING.submit} (never upload it or fill in that form for them). No dev key is needed to submit.`);
  lines.push("scene_dev_key has the person's key state and the next step.");
  return lines.join("\n");
}

/** The guides and the live key state, as MCP resources a client can attach. */
export const RESOURCES = [
  ...DOCS.filter((d) => d.resource)
    .map(({ name, title }) => ({ uri: `mmscene://docs/${name}`, name, title, mimeType: "text/markdown", read: () => doc(name) })),
  { uri: "mmscene://dev-key/status", name: "dev-key-status", title: "This Mac's dev key, read-only", mimeType: "application/json", read: (ctx = {}) => JSON.stringify(devKeyStatus({ dir: sceneDir(undefined, ctx).dir }), null, 2) },
];

/** Prompts: the two processes a person asks for by name. */
export const PROMPTS = [
  {
    name: "set-up-dev-key",
    title: "Set up my dev key",
    description: "Walk the person through getting a dev key and trying their scene signed in Motion Magic Desktop.",
    text: () => "Help me set up my Motion Magic dev key. First call scene_dev_key. Then tell me in plain words where I stand and what the next step is. Do the steps marked for Claude yourself; for the ones that are mine (the sieveme.com sign-in, the app's Trust prompt, double-clicking the scene) tell me exactly what to click. Follow its rules: never ask me to paste a key or certificate into the chat, and never open, move or delete a key file yourself.",
  },
  {
    name: "submit-for-review",
    title: "Submit my scene for review",
    description: "Get the scene ready for review and tell the person how to send it.",
    text: () => `Get my scene ready to submit for review. Read mmscene://docs/submitting (or the SDK's docs/submitting.md). Go through its checklist with me: fill in publisher.name, publisher.id (never my email), credits and summary in scene.json with me, keep the license id, ask me whether any of the code was ported from another site or person; if so, name the source and its license in credits, and stop if that license doesn't let us ship it (Shadertoy's default CC BY-NC-SA doesn't), set listing.price to "free" (every published scene is free; credit is refused), then have me run \`mm-scene bench --full\` in the scene's folder on a Mac with Motion Magic Desktop installed (the free download works; never the App Store edition), which writes bench.json, then scene_pack with listing until it packs (it refuses a missing, stale or out-of-date bench and says what to do). Show me preview.png. Then tell me where the .mmscene is and that I upload it myself at ${CONTRIBUTING.submit}; don't upload it or fill in the form for me. A dev key isn't needed to submit.`,
  },
];

export function text(t, isError = false) { return { content: [{ type: "text", text: t }], isError }; }

/** Where a tool acts: an absolute dir as it is; a relative one (or none) against the base, which is the client's root
 *  when it gave one, else the server's cwd. { dir, from }, from naming which, for the Folder line. */
export function sceneDir(arg, { base } = {}) {
  const b = base ?? { dir: process.cwd(), from: "the server's folder" };
  if (typeof arg === "string" && arg !== "") return { dir: isAbsolute(arg) ? resolve(arg) : resolve(b.dir, arg), from: "the dir argument" };
  return { dir: b.dir, from: b.from };
}
export const folderLine = (f) => `Folder: ${f.dir} (from ${f.from})`;
/** A result with the Folder line at the end of its first text block. */
function withFolder(r, f) {
  const i = r.content.findIndex((c) => c.type === "text");
  const content = [...r.content];
  content[i] = { ...content[i], text: `${content[i].text}\n${folderLine(f)}` };
  return { ...r, content };
}

/** A tool's isError result when the folder isn't a scene folder (no such folder, or no scene.js in it), else null. */
function noScene(f) {
  let isDir = false;
  try { isDir = statSync(f.dir).isDirectory(); } catch {}
  if (!isDir) return withFolder(text(`no scene folder at ${f.dir}`, true), f);
  if (!existsSync(join(f.dir, "scene.js"))) return withFolder(text(`no scene.js in ${f.dir}`, true), f);
  return null;
}

/** How often a running job resends its last step, so a client's idle timeout (Claude Code resets its own on each
 *  progress notification) never runs out during one long drawing step. */
export const HEARTBEAT_MS = 10000;

/** Progress for one call: step(name) sends "<name> (<n> s)", n the seconds since the call began, and the heartbeat
 *  resends the last step every HEARTBEAT_MS. Without a progress token (no ctx.progress) it sends nothing. */
function tracker(ctx) {
  const t0 = Date.now();
  let last = null;
  const say = () => last !== null && ctx.progress?.(`${last} (${Math.round((Date.now() - t0) / 1000)} s)`);
  const beat = ctx.progress ? setInterval(say, HEARTBEAT_MS) : null;
  beat?.unref();
  return { step: (name) => { last = name; say(); }, stop: () => clearInterval(beat) };
}

/** The one lane the drawing tools share. */
export const lane = makeLane();

/** A drawing job: waits its turn in the lane (saying how many are ahead), then runs job(say) with say(step) for its
 *  progress. A cancel while waiting rejects with Canceled. */
async function drawing(name, ctx, job) {
  const tr = tracker(ctx);
  try {
    return await lane.run(() => job(tr.step), { signal: ctx.signal, label: name, onPlace: (n, running) => tr.step(`waiting: ${n} ahead (${running})`) });
  } finally { tr.stop(); }
}

/** An onLine for a child run with --verbose: each "  … <step>" line on its stderr becomes a step. */
const stepsTo = (say) => (line) => { const m = line.match(/^\s*… (.+)$/); if (m) say(m[1]); };
const STEP_LINE = /^\s*… /;
/** A child's output as a tool's text: stdout, then stderr without its step lines. */
function childText(c) {
  const err = c.stderr.split("\n").filter((l) => !STEP_LINE.test(l)).join("\n");
  const why = c.stopped === "timeout" ? "\n(stopped: it ran past 10 minutes)" : "";
  return `${c.stdout}${err}`.trim() + why || (c.code !== 0 ? `mm-scene exited with ${c.signal ?? c.code}` : "done");
}
const lastLines = (s, n = 12) => s.split("\n").filter((l) => l.trim() && !STEP_LINE.test(l)).slice(-n).join("\n") || "(no output)";

/** The pids under pid (children, theirs, ...), with each one's command, from one ps listing. */
function descendants(pid) {
  let rows;
  try { rows = execFileSync("ps", ["-A", "-o", "pid=,ppid=,comm="], { encoding: "utf8" }); } catch { return new Map(); }
  const kids = new Map(), comm = new Map();
  for (const row of rows.split("\n")) {
    const m = row.match(/^\s*(\d+)\s+(\d+)\s+(.*)$/);
    if (!m) continue;
    const [p, pp] = [Number(m[1]), Number(m[2])];
    comm.set(p, m[3]);
    if (!kids.has(pp)) kids.set(pp, []);
    kids.get(pp).push(p);
  }
  const out = new Map(), todo = [pid];
  while (todo.length) for (const k of kids.get(todo.pop()) ?? []) if (!out.has(k)) { out.set(k, comm.get(k)); todo.push(k); }
  return out;
}
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };
/** Each still-running pid of a listing, if it is still the same command (a pid can be reused once it exits). */
function survivors(seen) {
  const now = new Map();
  try {
    for (const row of execFileSync("ps", ["-A", "-o", "pid=,comm="], { encoding: "utf8" }).split("\n")) {
      const m = row.match(/^\s*(\d+)\s+(.*)$/);
      if (m) now.set(Number(m[1]), m[2]);
    }
  } catch { return []; }
  return [...seen].filter(([p, c]) => now.get(p) === c).map(([p]) => p);
}

/** The kills under way (cancel, timeout or shutdown); shutdown waits for them before it exits. */
export const killing = new Set();
/** Stops a child and everything it started: SIGINT to its process group (Playwright closes its browsers on it and the
 *  CLI exits), then, if anything of it is left after `grace` ms, SIGKILL to the group and to every descendant seen
 *  before or after (Chromium leads a process group of its own). Resolves once nothing is left. */
export function killTree(child, { grace = 3000 } = {}) {
  const pid = child.pid;
  if (!pid) return Promise.resolve();
  const seen = descendants(pid);
  try { process.kill(-pid, "SIGINT"); } catch {}
  const done = (async () => {
    const until = Date.now() + grace;
    while (Date.now() < until) {
      await new Promise((ok) => setTimeout(ok, 100));
      if (!alive(pid) && !survivors(seen).length) return;
      if (alive(pid)) for (const [p, c] of descendants(pid)) seen.set(p, c);
    }
    if (alive(pid)) for (const [p, c] of descendants(pid)) seen.set(p, c);
    try { process.kill(-pid, "SIGKILL"); } catch {}
    for (const p of survivors(seen)) { try { process.kill(p, "SIGKILL"); } catch {} }
  })();
  killing.add(done);
  done.finally(() => killing.delete(done));
  return done;
}

/** Runs mm-scene as a child that leads its own process group: stdout is collected; each stderr line goes to onLine and
 *  is collected too. A signal's abort, or 10 minutes, kills it and all it started (killTree). Resolves to
 *  { code, signal, stdout, stderr, stopped: null | "canceled" | "timeout" }. mm-scene exits 1 both when it refuses a
 *  scene (the tool did its job) and when it fails, so pack and metal take any non-zero exit as isError. */
export function runChild(args, { onLine, signal, timeout = 600000 } = {}) {
  return new Promise((res) => {
    const child = spawn(process.execPath, [cli, ...args], { detached: true, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "", stderr = "", partial = "", stopped = null, ended = false;
    child.stdout.setEncoding("utf8").on("data", (d) => { stdout += d; });
    child.stderr.setEncoding("utf8").on("data", (d) => {
      stderr += d;
      partial += d;
      for (let i; (i = partial.indexOf("\n")) >= 0; partial = partial.slice(i + 1)) onLine?.(partial.slice(0, i));
    });
    const stop = (why) => { if (stopped || ended) return; stopped = why; killTree(child); };
    const timer = setTimeout(() => stop("timeout"), timeout);
    const onAbort = () => stop("canceled");
    signal?.addEventListener("abort", onAbort, { once: true });
    if (signal?.aborted) onAbort();
    const end = (code, sig, extra = "") => {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      if (partial) onLine?.(partial);
      res({ code, signal: sig, stdout, stderr: stderr + extra, stopped });
    };
    child.on("error", (e) => end(null, null, `\n${e.message}`));
    child.on("close", (code, sig) => end(code, sig));
  });
}

/** What the model knows from the start: the workflow and the contribution protocol. Static: no keychain query at
 *  session start; scene_dev_key has the live key state. */
export function instructions() {
  return [
    "Tools for writing scenes for Motion Magic Desktop with the Magic Scene™ API (live shaders for the Mac desktop, screen saver and lock screen). Read scene_contract first, start from scene_new, look at your work with scene_still, and finish with scene_check until it has no errors.",
    `Contributing: when the person is happy, scene.json gets publisher.name and publisher.id (never an email), credits and summary, then scene_pack with listing; the person uploads the .mmscene themselves at ${CONTRIBUTING.submit} (never upload it or fill in the form for them). Nothing is listed, shipped or sold without their yes. Selling: a scene made from the starter (0BSD) is the maker's own to sell; a catalog listing is under the contributor terms. The submit-for-review prompt walks it.`,
    notYetLine(),
    `Keys: a dev key signs a scene so Motion Magic Desktop plays it on the person's Macs and their testers'; it isn't needed to submit. Call scene_dev_key about keys, signing or 'unsigned', and before packing for anyone else; set-up-dev-key walks it. Never ask for, show or move a private key, and the sieveme.com sign-in and the app's Trust prompt are the person's clicks.`,
    "Long calls: scene_check, scene_still and scene_pack take turns, one at a time, and report each step as progress; every tool that acts on a folder ends its first text with a Folder: line naming the one it used.",
  ].join("\n");
}

