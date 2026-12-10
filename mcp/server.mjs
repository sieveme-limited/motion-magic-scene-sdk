#!/usr/bin/env node
// mm-scene-mcp: a Model Context Protocol server (stdio) for writing scenes with Claude Code. It gives the
// model what a person gets from the CLI plus eyes: the contract, the checks, and stills it can look at.
//
//   claude mcp add mm-scene -- mm-scene-mcp      (after npm link in the SDK; or the starter's .mcp.json)
//
// The server calls itself mm-scene; a client's own label for it (the key in .mcp.json, such as an older folder's
// motionmagic-scene) is the client's, and the server answers the same under any. No dependencies beyond the SDK's own
// (playwright-core, for drawing): newline-delimited JSON-RPC 2.0 on stdin and stdout, logs on stderr. The tools,
// resources and prompts are in tools.mjs; this file keeps the transport, the protocol version, argument checks,
// progress and cancellation, the client's roots, and shutdown.
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";
import { shown } from "../lib/check.mjs";
import { API_VERSION } from "../lib/catalog.mjs";
import { validate } from "../lib/jsonschema.mjs";
import { TOOLS, RESOURCES, PROMPTS, instructions, text, log, previews, sdk, lane, killing, Canceled } from "./tools.mjs";

const VERSION = JSON.parse(readFileSync(join(sdk, "package.json"), "utf8")).version;
export const NAME = "mm-scene";

/** The MCP revisions this server speaks, newest first. initialize answers the client's when it is here, else the
 *  newest. A request that names its revision in _meta (as revisions after these do, with no initialize) and names
 *  one not here gets UNSUPPORTED_VERSION with this list. */
export const SUPPORTED = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const VERSION_META = "io.modelcontextprotocol/protocolVersion";
const UNSUPPORTED_VERSION = -32022;

// Each tool's schema is checked once here, so a keyword the validator doesn't know stops the server at start, never
// on a call.
for (const t of TOOLS) validate(t.inputSchema, {}, { name: `${NAME}-mcp (${t.name})` });

/** A tool result with every text in it shown as text only (lib/check.mjs shown): what a scene or bundle says (a thrown
 *  message, a file name, an id) reaches the model's terminal or chat with its control characters written out. */
const plain = (r) => ({ ...r, content: (r.content ?? []).map((c) => (c.type === "text" ? { ...c, text: shown(c.text) } : c)) });

/** What a tool takes, for the message after a bad argument: each argument, with its limits where it has them. */
function takes(schema) {
  const props = Object.entries(schema.properties ?? {});
  if (!props.length) return "It takes no arguments.";
  const say = ([k, p]) => {
    const notes = [];
    if ((schema.required ?? []).includes(k)) notes.push("required");
    if (p.enum) notes.push(p.enum.length > 1 ? `${p.enum.slice(0, -1).join(", ")} or ${p.enum.at(-1)}` : String(p.enum[0]));
    if (p.minimum !== undefined && p.maximum !== undefined) notes.push(`${p.type === "integer" ? "a whole number " : ""}${p.minimum} to ${p.maximum}`);
    if (p.type === "array") notes.push(`a list${p.maxItems !== undefined ? ` of at most ${p.maxItems}` : ""}`);
    return notes.length ? `${k} (${notes.join("; ")})` : k;
  };
  return `It takes: ${props.map(say).join(", ")}.`;
}

/** One line per problem with a call's arguments, each argument named as the model wrote it, then what the tool takes;
 *  null when the arguments pass. */
function badArguments(tool, a) {
  const problems = validate(tool.inputSchema, a, { name: `${NAME}-mcp (${tool.name})` });
  if (!problems.length) return null;
  const lines = problems.map((p) => {
    const extra = p.match(/^\(root\) may not have "(.*)"$/);
    if (extra) return `"${extra[1]}" isn't an argument it takes.`;
    const needed = p.match(/^\(root\) must have "(.*)"$/);
    if (needed) return `"${needed[1]}" is required.`;
    return p.replace(/^\//, "");
  });
  return text(`${tool.name}: ${lines.join("\n")}\n${takes(tool.inputSchema)}`, true);
}

// Replies leave in order through one write each; stdout to a pipe is asynchronous on macOS, so shutdown waits for the
// last write's callback before it exits.
let lastWrite = Promise.resolve();
const send = (msg) => {
  const line = JSON.stringify(msg) + "\n";
  lastWrite = new Promise((ok) => process.stdout.write(line, () => ok()));
};

/** The calls still running; on stdin's close the server waits for them before it exits. */
const inFlight = new Set();
/** Each tools/call still running, by its request id, with the AbortController a notifications/cancelled aborts. */
const running = new Map();

// The server's own requests to the client (only roots/list): ids prefixed mm- never collide with the client's, and
// answers come back by id.
let nextOwnId = 0;
const ownRequests = new Map();
function request(method, params) {
  const id = `mm-${++nextOwnId}`;
  return new Promise((ok, no) => {
    ownRequests.set(id, { ok, no });
    send({ jsonrpc: "2.0", id, method, ...(params ? { params } : {}) });
  });
}

// The folder a relative dir resolves against: the client's root when it declared roots and answered roots/list (the
// first file:// root holding a scene.json, else the first file:// root), else the server's cwd.
const ROOTS_WAIT_MS = 2000;
const cwdBase = () => ({ dir: process.cwd(), from: "the server's folder" });
let clientRoots = false;
let base = cwdBase();
let rootsReady = null;
let rootsSaid = null;
const sayBase = (why) => { if (rootsSaid !== why) { rootsSaid = why; log(`folder: ${base.dir} (${why})`); } };
function fetchRoots() {
  let answered = false;
  const asked = request("roots/list").finally(() => { answered = true; }).then((r) => {
    const dirs = (Array.isArray(r?.roots) ? r.roots : []).map((x) => x?.uri).filter((u) => typeof u === "string" && u.startsWith("file://"))
      .map((u) => { try { return fileURLToPath(u); } catch { return null; } }).filter(Boolean);
    if (!dirs.length) { base = cwdBase(); return sayBase("the client gave no file:// root; the server's folder"); }
    base = { dir: dirs.find((d) => existsSync(join(d, "scene.json"))) ?? dirs[0], from: "the client's root" };
    sayBase("the client's root");
  }, (e) => { base = cwdBase(); sayBase(`roots/list failed (${e?.message ?? e}); the server's folder`); });
  const late = new Promise((ok) => setTimeout(ok, ROOTS_WAIT_MS).unref()).then(() => answered || sayBase("no roots/list answer in 2 s; the server's folder"));
  rootsReady = Promise.race([asked, late]);
}
/** The base for a call: waits for a roots/list still pending, up to its 2 s. */
async function baseNow() {
  if (rootsReady) await rootsReady;
  return base;
}

async function handle(msg) {
  const { id, method, params } = msg;
  // An answer to one of the server's own requests.
  if (method === undefined && id !== undefined && ownRequests.has(id)) {
    const w = ownRequests.get(id);
    ownRequests.delete(id);
    return msg.error ? w.no(new Error(msg.error.message ?? "error")) : w.ok(msg.result);
  }
  const reply = (result) => id !== undefined && send({ jsonrpc: "2.0", id, result });
  const fault = (code, message, data) => id !== undefined && send({ jsonrpc: "2.0", id, error: { code, message, ...(data ? { data } : {}) } });
  const asked = params?._meta?.[VERSION_META];
  if (asked !== undefined && !SUPPORTED.includes(asked))
    return fault(UNSUPPORTED_VERSION, `unsupported protocol version ${asked}`, { supported: SUPPORTED, requested: asked });
  switch (method) {
    case "initialize":
      clientRoots = !!params?.capabilities?.roots;
      return reply({
        protocolVersion: SUPPORTED.includes(params?.protocolVersion) ? params.protocolVersion : SUPPORTED[0],
        capabilities: { tools: {}, resources: {}, prompts: {} },
        serverInfo: { name: NAME, version: VERSION },
        instructions: instructions(),
      });
    case "ping": return reply({});
    case "tools/list": return reply({ tools: TOOLS.map(({ run, ...t }) => t) });
    case "resources/list": return reply({ resources: RESOURCES.map(({ read, ...r }) => r) });
    case "resources/read": {
      const r = RESOURCES.find((x) => x.uri === params?.uri);
      if (!r) return fault(-32002, `unknown resource ${params?.uri}`);
      return reply({ contents: [{ uri: r.uri, mimeType: r.mimeType, text: shown(r.read({ base: await baseNow() })) }] });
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
      const a = params.arguments ?? {};
      if (a === null || typeof a !== "object" || Array.isArray(a)) return fault(-32602, `${tool.name}: arguments must be an object`);
      const bad = badArguments(tool, a);
      if (bad) return reply(plain(bad));
      // Progress when the call asked for it: progress rises with each notification; no total, as the steps a check
      // takes depend on its type and only.
      const token = params._meta?.progressToken;
      const controller = new AbortController();
      let n = 0, over = false;
      const progress = token === undefined ? undefined
        : (message) => !over && !controller.signal.aborted && send({ jsonrpc: "2.0", method: "notifications/progress", params: { progressToken: token, progress: ++n, message } });
      if (id !== undefined) running.set(id, controller);
      try {
        const r = await tool.run(a, { progress, signal: controller.signal, base: await baseNow() });
        over = true;
        // A canceled call gets no response.
        if (controller.signal.aborted) return;
        return reply(plain(r));
      } catch (e) {
        over = true;
        if (e instanceof Canceled || controller.signal.aborted) return;
        log(e);
        return reply(plain(text(`${tool.name} failed: ${e.message}`, true)));
      } finally { if (running.get(id) === controller) running.delete(id); }
    }
    case "notifications/initialized":
      if (clientRoots) fetchRoots();
      return;
    case "notifications/roots/list_changed":
      if (clientRoots) fetchRoots();
      return;
    case "notifications/cancelled":
      // An unknown or finished request is ignored.
      running.get(params?.requestId)?.abort();
      return;
    default:
      if (method?.startsWith("notifications/")) return;
      return fault(-32601, `method not found: ${method}`);
  }
}

/** How long shutdown waits for calls still running before it exits anyway. */
const DRAIN_MS = 10000;

let stopping = null;
/** Shutdown (stdin's close, SIGTERM, SIGINT): drop the calls waiting in the lane, let the running ones answer (up to
 *  DRAIN_MS), then cancel what is left so its children and their browsers are killed, close previews, and exit only
 *  once the last reply is written. */
function shutdown(why) {
  stopping ??= (async () => {
    lane.clear();
    const backstop = new Promise((ok) => setTimeout(ok, DRAIN_MS).unref());
    await Promise.race([Promise.allSettled([...inFlight]), backstop]);
    if (inFlight.size) log(`${why}: stopping ${inFlight.size} call(s) still running after ${DRAIN_MS / 1000} s`);
    for (const c of running.values()) c.abort();
    // The aborts start the kills; wait for each to finish (killTree's grace, then SIGKILL).
    await new Promise((ok) => setImmediate(ok));
    await Promise.allSettled([...killing]);
    for (const p of previews.values()) p.server?.close();
    await lastWrite;
    process.stdout.write("", () => process.exit(0));
  })();
  return stopping;
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

const input = createInterface({ input: process.stdin });
input.on("line", (line) => {
  if (!line.trim()) return;
  let msg;
  try { msg = JSON.parse(line); } catch { return send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } }); }
  // Whatever a message holds, the server stays up for the next one.
  if (!msg || typeof msg !== "object") return send({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "invalid request" } });
  const job = handle(msg).catch((e) => log(e));
  inFlight.add(job);
  job.finally(() => inFlight.delete(job));
}).on("close", () => shutdown("stdin closed"));
log(`ready (scene API ${API_VERSION})`);
