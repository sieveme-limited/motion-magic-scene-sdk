#!/usr/bin/env node
// mm-scene-mcp: a Model Context Protocol server (stdio) for writing scenes with Claude Code. It gives the
// model what a person gets from the CLI plus eyes: the contract, the checks, and stills it can look at.
//
//   claude mcp add motionmagic-scene -- mm-scene-mcp      (after npm link in the SDK; or the starter's .mcp.json)
//
// No dependencies: newline-delimited JSON-RPC 2.0 on stdin and stdout, logs on stderr.
import { readFileSync, existsSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { createInterface } from "node:readline";
import { runCheck, formatReport, shown } from "../lib/check.mjs";
import { still } from "../lib/still.mjs";
import { CAPABILITIES, FEEDS, TYPES, TAGS, API_VERSION } from "../lib/catalog.mjs";
import { servePreview } from "../lib/preview.mjs";
import { validId } from "../lib/manifest.mjs";
import { devKeyStatus, formatDevKeyStatus, devKeyLine, CONTRIBUTING } from "../lib/devkey.mjs";

const sdk = join(dirname(fileURLToPath(import.meta.url)), "..");
const cli = join(sdk, "bin", "mm-scene.mjs");
const VERSION = JSON.parse(readFileSync(join(sdk, "package.json"), "utf8")).version;
const log = (...a) => console.error("[mm-scene-mcp]", ...a.map((x) => (x instanceof Error ? shown(x.stack ?? x) : typeof x === "string" ? shown(x) : x)));
const previews = new Map();

const dirArg = { type: "string", description: "The scene package folder (holding scene.json and scene.js). Default: the current folder." };
const TOOLS = [
  {
    name: "scene_contract",
    description: "The Magic Scene API (Motion Magic Desktop's scenes): how a scene plugs into the engine, the manifest (scene.json), types, Reacts-to tags, capabilities (rights), feeds, themes, the standards every scene is checked against, the house look, and dev keys (signing a scene to try it on a Mac). Read this before writing or changing a scene.",
    inputSchema: { type: "object", properties: {} },
    run: () => {
      // The shader contract: the repo's own when the SDK sits in it, else the SDK's copy.
      const repo = join(sdk, "..", "web", "scenes", "README.md");
      const contract = readFileSync(existsSync(repo) ? repo : join(sdk, "vendor", "scene-contract.md"), "utf8");
      return text(`${readFileSync(join(sdk, "docs", "scene-api.md"), "utf8")}

---

# The shader contract

${contract.replace(/^# .*\n/, "")}

---

${doc("dev-keys")}`);
    },
  },
  {
    name: "scene_catalog",
    description: "The types, Reacts-to tags, capabilities and feeds a scene.json may use, as JSON.",
    inputSchema: { type: "object", properties: {} },
    run: () => text(JSON.stringify({ api: API_VERSION, types: TYPES, tags: TAGS, capabilities: CAPABILITIES, feeds: FEEDS }, null, 2)),
  },
  {
    name: "scene_new",
    description: "Make a new scene package from the starter (a small scene that passes every check) in a new folder named after the id.",
    inputSchema: {
      type: "object",
      required: ["id"],
      properties: {
        id: { type: "string", description: "Lower-case id with hyphens, like northern-lights" },
        parent: { type: "string", description: "Folder to make it in (default: the current folder)" },
        type: { type: "string", enum: Object.keys(TYPES), description: "ambient (calm, cheap), music (drawn from the music, ♪, cheap and always 60 fps or more) or performance (looks first)" },
      },
    },
    run: (a) => (validId(a.id) ? runCli(["new", a.id, "--dir", a.parent ?? ".", "--type", a.type ?? "ambient"]) : text("id: 3 to 40 lower-case letters, digits and single hyphens, like northern-lights", true)),
  },
  {
    name: "scene_check",
    description: "Check a scene against the vetting standard: every message starts with its check id (E1-E13 for every scene, A1-A5 Ambient, M1-M8 Music, H1-H5 High performance; scene_contract explains each). Covers the manifest and rights, the shader's hygiene, the Metal conversion, flashes (seizure safety), frame rates, motion timing (moves by time, never by frame count), palettes and Random, themes, sizes and Detail, pace, the loop seam, and the music. Errors must be fixed; warnings should be. Takes a minute or a few (quick: about half; only: just some checks).",
    inputSchema: {
      type: "object",
      properties: {
        dir: dirArg,
        quick: { type: "boolean", description: "Shorter runs (4 s instead of 8 s of flash analysis)" },
        strict: { type: "boolean", description: "What pack requires (a Themeable scene's six themes)" },
        listing: { type: "boolean", description: "Also the stricter rules a marketplace listing needs" },
        gpu: { type: "boolean", description: "Draw on this machine's GPU so cost is measured and enforced (on a Mac)" },
        draw: { type: "boolean", description: "Run the drawing checks (default true); false for the fast static checks only" },
        only: { type: "array", items: { type: "string", pattern: "^[EAMH][0-9]+$" }, description: "Just these checks, by id (e.g. [\"E7\", \"M7\"]), to re-check a fix quickly" },
      },
    },
    run: async (a) => {
      const r = await runCheck(resolve(a.dir ?? "."), { quick: a.quick, strict: a.strict, listing: a.listing, gpu: a.gpu, draw: a.draw !== false, only: a.only });
      delete r._metal;
      return { content: [{ type: "text", text: formatReport(r) }, { type: "text", text: JSON.stringify(r) }], isError: !r.ok };
    },
  },
  {
    name: "scene_still",
    description: "Render the scene and return the frames as images to look at (1920x540 by default, the screen's 32:9 shape, without the host's grain and vignette). Pass several times to see motion. Stateful scenes (feedback, brains) run for a few seconds up to each time.",
    inputSchema: {
      type: "object",
      properties: {
        dir: dirArg,
        times: { type: "array", items: { type: "number" }, description: "Scene seconds to show (default [300]); at most 4" },
        theme: { type: "string", description: "A theme id (default: sieveme)" },
        audio: { type: "string", enum: ["silence", "demo", "test", "fast"], description: "Music, through the app's own analysis: silence, the app's Demo rhythm (default), its Test signal (a steady stereo tone), or a fast 180 bpm track with sixteenths" },
        params: { type: "object", description: "Param values to try, by key", additionalProperties: { type: "number" } },
        width: { type: "number", description: "Width in pixels (default 1920; height is width x 9/32)" },
      },
    },
    run: async (a) => {
      const scene = join(resolve(a.dir ?? "."), "scene.js");
      if (!existsSync(scene)) return text(`no scene.js in ${a.dir ?? "."}`, true);
      const w = Math.max(320, Math.min(3840, Math.round(a.width ?? 1920)));
      const content = [];
      for (const t of (a.times ?? [300]).slice(0, 4)) {
        const png = await still(scene, { time: t, theme: a.theme ?? null, audio: a.audio ?? "demo", params: a.params ?? {}, w, h: Math.round((w * 9) / 32) });
        if (png.error) return text(`shader error:\n${png.error}`, true);
        content.push({ type: "text", text: `t = ${t} s` }, { type: "image", data: png.toString("base64"), mimeType: "image/png" });
      }
      return { content };
    },
  },
  {
    name: "scene_metal",
    description: "Convert the scene's GLSL to Metal for the Mac app (metal/<id>.metal and .json), with the SDK's own pinned glslang and spirv-cross.",
    inputSchema: { type: "object", properties: { dir: dirArg } },
    run: (a) => runCli(["metal", resolve(a.dir ?? ".")]),
  },
  {
    name: "scene_pack",
    description: "Check strictly, convert to Metal, take the preview still and write dist/<id>-<version>.mmscene, the file a user double-clicks to install.",
    inputSchema: { type: "object", properties: { dir: dirArg, listing: { type: "boolean", description: "Apply the marketplace listing rules" } } },
    run: async (a) => {
      const dir = resolve(a.dir ?? ".");
      const r = await runCli(["pack", dir, ...(a.listing ? ["--listing"] : [])]);
      return { ...r, content: [...r.content, { type: "text", text: packNote(devKeyStatus({ dir }), a.listing) }] };
    },
  },
  {
    name: "scene_dev_key",
    description: "The person's dev key, read-only: whether this Mac has one (the keychain item's presence, never its secret), its sieveme.com certificate (name, short fingerprint, the 24 hours a free copy plays its scenes), whether Motion Magic Desktop on this Mac trusts it, how dist/'s bundles are signed, any private key lying in the scene folder, and every step from here with the next one marked and who does it. Call it when they ask about keys, signing, certificates, 'unsigned', trying a scene in Motion Magic Desktop or sharing it with testers, and before packing for anyone else. It never makes, reads, moves or deletes a key.",
    inputSchema: { type: "object", properties: { dir: dirArg } },
    run: (a) => {
      const s = devKeyStatus({ dir: resolve(a.dir ?? ".") });
      return { content: [{ type: "text", text: formatDevKeyStatus(s) }, { type: "text", text: JSON.stringify(s) }] };
    },
  },
  {
    name: "scene_preview",
    description: "Start a live preview in the user's browser (controls, themes, demo music; reloads on save) and return its address for them to open.",
    inputSchema: { type: "object", properties: { dir: dirArg, port: { type: "number" } } },
    run: async (a) => {
      const dir = resolve(a.dir ?? ".");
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
      return text(`Open http://127.0.0.1:${port}/?live in a browser. It reloads when scene.js changes.`);
    },
  },
];

/** One of the SDK's guides, docs/<name>.md. */
const doc = (name) => readFileSync(join(sdk, "docs", `${name}.md`), "utf8");

/** What a packed bundle's signing means, after scene_pack. */
function packNote(s, listing) {
  const lines = [];
  if (s.strays.length) lines.push(`WARNING: the scene folder holds what looks like a private key (${s.strays.join(", ")}). Tell the person, and have them move it out of the folder before they share, commit or submit anything.`);
  const last = s.packed.at(-1);
  if (last) lines.push(`Signing: ${last.file} is ${last.signed}. ${last.signed === "unsigned" ? "Motion Magic Desktop adds it only in tester and local builds. Sign scenes with a free dev key: mm-scene dev-key new (scene_dev_key has the steps)." : ""}`.trim());
  if (listing) lines.push(`To submit: the person uploads the .mmscene themselves at ${CONTRIBUTING.submit} (never upload it or fill in that form for them). No dev key is needed to submit.`);
  lines.push("scene_dev_key has the person's key state and the next step.");
  return lines.join("\n");
}

/** The guides and the live key state, as MCP resources a client can attach. */
const RESOURCES = [
  ...[["getting-started", "Getting started: from nothing to a scene in Motion Magic Desktop"], ["scene-api", "The Magic Scene API in full"],
    ["dev-keys", "Dev keys: signing a scene to try on your Macs and your testers'"], ["submitting", "Submitting a scene for review: the contribution protocol"]]
    .map(([name, title]) => ({ uri: `mmscene://docs/${name}`, name, title, mimeType: "text/markdown", read: () => doc(name) })),
  { uri: "mmscene://dev-key/status", name: "dev-key-status", title: "This Mac's dev key, read-only", mimeType: "application/json", read: () => JSON.stringify(devKeyStatus({ dir: process.cwd() }), null, 2) },
];

/** Prompts: the two processes a person asks for by name. */
const PROMPTS = [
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
    text: () => `Get my scene ready to submit for review. Read mmscene://docs/submitting (or the SDK's docs/submitting.md). Go through its checklist with me: fill in publisher.name, publisher.id (never my email), credits and summary in scene.json with me, keep the license id, set listing.price to "free" (every published scene is free; credit is refused), then scene_pack with listing until it packs. Show me preview.png. Then tell me where the .mmscene is and that I upload it myself at ${CONTRIBUTING.submit}; don't upload it or fill in the form for me. A dev key isn't needed to submit.`,
  },
];

function text(t, isError = false) { return { content: [{ type: "text", text: t }], isError }; }
/** A tool's result with every text in it shown as text only (lib/check.mjs shown): what a scene or bundle says (a thrown
 *  message, a file name, an id) reaches the model's terminal or chat with its control characters written out. */
const plain = (r) => ({ ...r, content: (r.content ?? []).map((c) => (c.type === "text" ? { ...c, text: shown(c.text) } : c)) });

function runCli(args) {
  return new Promise((res) => execFile(process.execPath, [cli, ...args], { timeout: 600000, maxBuffer: 1 << 24 }, (err, stdout, stderr) =>
    res(text(`${stdout}${stderr}`.trim() || (err ? String(err) : "done"), !!err))));
}

/** What the model knows from the start: the workflow, the contribution protocol and this Mac's dev-key state. */
function instructions() {
  let line;
  try { line = devKeyLine(devKeyStatus({ dir: process.cwd() })); } catch (e) { log(e); line = "Dev key: scene_dev_key has the state."; }
  return [
    "Tools for writing scenes for Motion Magic Desktop with the Magic Scene™ API (live shaders for the Mac desktop, screen saver and lock screen). Read scene_contract first, start from scene_new, look at your work with scene_still, and finish with scene_check until it has no errors.",
    `Contributing: when the person is happy, scene.json gets publisher.name and publisher.id (never an email), credits and summary, then scene_pack with listing; the person uploads the .mmscene themselves at ${CONTRIBUTING.submit} (never upload it or fill in the form for them). Nothing is listed, shipped or sold without their yes. Selling or other commercial use: ${CONTRIBUTING.commercial}. The submit-for-review prompt walks it.`,
    `Keys: a dev key signs a scene so Motion Magic Desktop plays it on the person's Macs and their testers'; it isn't needed to submit. Call scene_dev_key about keys, signing or 'unsigned', and before packing for anyone else; set-up-dev-key walks it. Never ask for, show or move a private key, and the sieveme.com sign-in and the app's Trust prompt are the person's clicks.`,
    line,
  ].join("\n");
}

const send = (msg) => process.stdout.write(JSON.stringify(msg) + "\n");

async function handle(msg) {
  const { id, method, params } = msg;
  const reply = (result) => id !== undefined && send({ jsonrpc: "2.0", id, result });
  const fault = (code, message) => id !== undefined && send({ jsonrpc: "2.0", id, error: { code, message } });
  switch (method) {
    case "initialize":
      return reply({
        protocolVersion: params?.protocolVersion ?? "2025-06-18",
        capabilities: { tools: {}, resources: {}, prompts: {} },
        serverInfo: { name: "motionmagic-scene", version: VERSION },
        instructions: instructions(),
      });
    case "ping": return reply({});
    case "tools/list": return reply({ tools: TOOLS.map(({ run, ...t }) => t) });
    case "resources/list": return reply({ resources: RESOURCES.map(({ read, ...r }) => r) });
    case "resources/read": {
      const r = RESOURCES.find((x) => x.uri === params?.uri);
      if (!r) return fault(-32002, `unknown resource ${params?.uri}`);
      return reply({ contents: [{ uri: r.uri, mimeType: r.mimeType, text: shown(r.read()) }] });
    }
    case "prompts/list": return reply({ prompts: PROMPTS.map(({ text: _, ...p }) => p) });
    case "prompts/get": {
      const p = PROMPTS.find((x) => x.name === params?.name);
      if (!p) return fault(-32602, `unknown prompt ${params?.name}`);
      return reply({ description: p.description, messages: [{ role: "user", content: { type: "text", text: p.text() } }] });
    }
    case "tools/call": {
      const tool = TOOLS.find((t) => t.name === params?.name);
      if (!tool) return fault(-32602, `unknown tool ${params?.name}`);
      try { return reply(plain(await tool.run(params.arguments ?? {}))); } catch (e) { log(e); return reply(plain(text(`${tool.name} failed: ${e.message}`, true))); }
    }
    default:
      if (method?.startsWith("notifications/")) return;
      return fault(-32601, `method not found: ${method}`);
  }
}

createInterface({ input: process.stdin }).on("line", (line) => {
  if (!line.trim()) return;
  let msg;
  try { msg = JSON.parse(line); } catch { return send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } }); }
  // Whatever a message holds, the server stays up for the next one.
  if (!msg || typeof msg !== "object") return send({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "invalid request" } });
  handle(msg).catch((e) => log(e));
}).on("close", () => { for (const p of previews.values()) p.server?.close(); process.exit(0); });
log(`ready (scene API ${API_VERSION})`);
