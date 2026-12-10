// The child process loadSceneFile (lib/scene.mjs) runs a scene's scene.js in, under Node's permission model. It reads
// { src, filename, brain, loadMs, brainMs } on stdin and prints what the scene registered, as plain data, with any
// brain check.
//
// The scene runs in a JavaScript world of its own made here, and only strings come out of it. Everything that touches
// the scene's objects (reading what it registered, running its brain) is code in that world, run with a time limit;
// Node never reads a property of the scene's objects or calls one of its functions itself. So nothing of Node's is ever
// handed to the scene or its brain, and nothing either does can outlast its time.
import vm from "node:vm";
import { types } from "node:util";
import { FUNCTION_MARK, brainCheckSeconds } from "./scene.mjs";
import { LIMITS } from "./standard.mjs";

// Whatever time zone the machine or its caller is in, this world's is UTC (loadSceneFile also starts it so), so nothing
// a scene registers from a date depends on where it was frozen.
process.env.TZ = "UTC";

// Made in the scene's world before the scene runs: Ambient.registerScene, and the functions that read what it
// registered and run its brain. They are fixed on the world's global (a scene can't replace them), keep their own
// copies of the built-ins they use, and return only strings.
const PRELUDE = `(function (g, file, lines) {
  "use strict";
  var list = [], stringify = JSON.stringify, finite = Number.isFinite, abs = Math.abs, isView = ArrayBuffer.isView,
    isArray = Array.isArray, keys = Object.keys, values = Object.values, SetOf = Set, F32 = Float32Array,
    MathObj = Math, random = Math.random, ProxyOf = Proxy, round = Math.round, floor = Math.floor, imul = Math.imul, max = Math.max,
    min = Math.min,
    lengthOf = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Float32Array.prototype), "length").get;
  var brain = null;
  function fix(name, value) { Object.defineProperty(g, name, { value: value, writable: false, enumerable: false, configurable: false }); }
  // A stack names only scene.js's own lines, never the checker's files, Node's, or the wrapper scene.js runs in: those
  // differ from one machine, SDK and Node to the next, so a definition that read them would freeze differently where it
  // is verified. Pinned as accessors that ignore writes, so a scene that assigns them (as the app's JavaScriptCore
  // allows) still loads, and Node, which formats a stack with this world's Error.prepareStackTrace, always gets this one.
  var ErrorOf = Error, errorString = Error.prototype.toString, ignore = function () {};
  var format = function (e, frames) {
    var s; try { s = errorString.call(e); } catch (x) { s = "Error"; }
    for (var i = 0; i < frames.length; i++)
      if (frames[i].getFileName() === file && frames[i].getLineNumber() <= lines) s += "\\n    at " + frames[i];
    return s;
  };
  Object.defineProperty(ErrorOf, "prepareStackTrace", { get: function () { return format; }, set: ignore, enumerable: false, configurable: false });
  Object.defineProperty(g, "Error", { get: function () { return ErrorOf; }, set: ignore, enumerable: false, configurable: false });
  function message(e) { try { return "" + (e !== null && typeof e === "object" && "message" in e ? e.message : e); } catch (x) { return "an error that can't be shown"; } }
  // Roughly how many bytes a brain's state holds (typed arrays by their bytes, numbers as 8).
  function sizeOf(x, seen) {
    if (x === null || typeof x !== "object") return typeof x === "string" ? x.length * 2 : 8;
    if (seen.has(x)) return 0;
    seen.add(x);
    if (isView(x)) return x.byteLength;
    var n = 0, vs = isArray(x) ? x : values(x);
    for (var i = 0; i < vs.length; i++) n += sizeOf(vs[i], seen);
    return n + (isArray(x) ? 0 : keys(x).length * 16);
  }
  // No clock while scene.js registers its scene: a definition that read the date or time would freeze to other bytes
  // whenever it was packed or verified again. Dates made from numbers or text still work; "now" in any form (Date.now,
  // new Date() or Date(), Intl's format() with no date, performance.now and Temporal.Now where there are such) says why.
  var DateOf = Date, construct = Reflect.construct, dtf = Intl.DateTimeFormat.prototype,
    dtfFormat = Object.getOwnPropertyDescriptor(dtf, "format").get, dtfParts = dtf.formatToParts;
  var noNow = function () { throw new ErrorOf("scene.js can't read the date or time while it registers its scene (its definition must come out the same whenever it is frozen); give a date as numbers, like new Date(2024, 5, 1)"); };
  var DateNoNow = new ProxyOf(DateOf, {
    apply: function () { return noNow(); },
    construct: function (t, args, nt) { if (args.length === 0) noNow(); return construct(t, args, nt); }
  });
  function pin(o, k, v) { Object.defineProperty(o, k, { value: v, writable: false, enumerable: false, configurable: false }); }
  pin(DateOf, "now", noNow);
  pin(DateOf.prototype, "constructor", DateNoNow);
  Object.defineProperty(dtf, "format", { get: function () { var f = dtfFormat.call(this); return function (d) { if (d === undefined) noNow(); return f(d); }; }, enumerable: false, configurable: false });
  pin(dtf, "formatToParts", function formatToParts(d) { if (d === undefined) noNow(); return dtfParts.call(this, d); });
  g.Date = DateNoNow;
  var clocks = [g.performance, g.Temporal && g.Temporal.Now];
  for (var c = 0; c < clocks.length; c++) {
    var names = clocks[c] ? Object.getOwnPropertyNames(clocks[c]) : [];
    for (var j = 0; j < names.length; j++) if (typeof clocks[c][names[j]] === "function" && (clocks[c] !== g.performance || names[j] === "now")) pin(clocks[c], names[j], noNow);
  }
  g.window = g;
  fix("Ambient", { registerScene: function (d) { list[list.length] = d; } });
  fix("__mmMessage", message);
  // What was registered, as JSON, with functions as ${JSON.stringify(FUNCTION_MARK)}.
  fix("__mmSerialize", function () {
    try { return "J" + stringify(list, function (k, v) { return typeof v === "function" ? ${JSON.stringify(FUNCTION_MARK)} : v; }); }
    catch (e) { return "E" + message(e); }
  });
  // A brain as the hosts run it, with the clock taken away (scene-api.md: Brains).
  fix("__mmBrainStart", function () {
    try {
      var def = list[0], a = def && def.agents;
      // A stateless brain (frame) runs through the same checks as one that steps: its phase is all it keeps.
      if (a && typeof a.frame === "function" && typeof a.init !== "function") {
        var fr = a;
        a = { slots: fr.slots, init: function () { return { phase: 0 }; }, step: function (st, dt, params, env) { st.phase = env.phase; },
              write: function (st, out, params) { fr.frame(out, st.phase, params, { aspect: 32 / 9, phase: st.phase, width: 1920, height: 540 }); } };
      }
      if (!a || typeof a.init !== "function") return "none";
      var params = {}, ps = def.params || [];
      for (var i = 0; i < ps.length; i++) params[ps[i].key] = ps[i].default;
      brain = { a: a, period: def.period || 1800, params: params, outs: {}, randomCalls: 0 };
      var blocked = function () { throw new Error("Date is not available to a brain; it gets dt"); };
      g.Date = new ProxyOf(function () {}, { construct: blocked, get: blocked, apply: blocked });
      MathObj.random = function () { brain.randomCalls++; return random(); };
      return "ok";
    } catch (e) { return "E" + message(e); }
  });
  // seconds of frames stepS apart from init(), with two touches for the first 2 s, then write(): kept as name. The
  // frames step the brain as the hosts do: in the engine's ticks, a 120th of a second each, as many as a frame's time
  // holds, the rest carried (at most 2 s caught up), each tick with its own moment, and write() after each frame. A
  // pattern other than steady (the
  // motion-timing check, E13): "uneven", frames 1 to 4 120ths of a second apart (seeded), or "stall", 120ths with one
  // frame a quarter second after the last half way; both end on the same moment as a steady run. Returns the frames.
  fix("__mmBrainRun", function (name, stepS, seconds, pattern) {
    try {
      var a = brain.a, st = a.init(), out = new F32(a.slots * 4), size = lengthOf.call(out), t = 0, n = 0, seed = 12345;
      var touches = [{ id: 1, x: 0.1, y: 0.05, kind: 1 }, { id: 2, x: -0.3, y: -0.1, kind: 2 }];
      var total = round(seconds * 120), stallAt = floor(total / 2), carry = 0, frames = 0, tick = 1 / 120;
      for (var i = 0; t < seconds - 1e-9; i++) {
        var dt = stepS;
        if (pattern === "uneven" || pattern === "stall") {
          var k = 1;
          if (pattern === "uneven") { seed = (imul(seed, 1103515245) + 12345) | 0; k = 1 + ((seed >>> 16) & 3); }
          else if (n === stallAt) k = 30;
          k = min(k, total - n);
          // From whole 120ths counted, so every run ends on exactly the same moment.
          dt = (n + k) / 120 - n / 120;
          n += k;
        }
        var next = pattern === "uneven" || pattern === "stall" ? n / 120 : t + dt;
        carry = min(carry + dt, 2);
        while (carry >= tick - 1e-9) {
          carry -= tick;
          var at = next - max(0, carry);
          a.step(st, tick, brain.params, { aspect: 32 / 9, phase: (at / brain.period) % 1, touches: at < 2 ? touches : [] });
        }
        frames++;
        t = next;
        // Written every frame, as the hosts do.
        a.write(st, out, brain.params);
      }
      if (lengthOf.call(out) !== size) return "Ewrite() left its output unreadable (its buffer taken away)";
      brain.outs[name] = out;
      return "ok" + frames;
    } catch (e) { return "E" + message(e); }
  });
  // The runs side by side: every run's values (none NaN or infinite), the first against the second (the same input; a
  // NaN in both is the same, and said once, as NaN), and the first against the third (the same seconds at another step).
  // Lengths are read with the world's own getter, not one a brain could put on its output.
  fix("__mmBrainCompare", function () {
    try {
      var A = brain.outs.a, B = brain.outs.b, C = brain.outs.c, nonFinite = false, differ = false, d = 0, n = 0;
      var runs = values(brain.outs);
      for (var r = 0; r < runs.length; r++) for (var j = 0, m = lengthOf.call(runs[r]); j < m; j++) if (!finite(runs[r][j])) nonFinite = true;
      for (var i = 0, len = lengthOf.call(A); i < len; i++) {
        if (A[i] !== B[i] && (A[i] === A[i] || B[i] === B[i])) differ = true;
        if (finite(A[i])) { d += abs(A[i] - C[i]); n++; }
      }
      // E13: each other run's values against the run at 120 steps a second, as a share of each value's size (at least 1).
      var timing = 0, timingRun = "";
      var others = ["a", "d", "e", "f"];
      for (var o = 0; o < others.length; o++) {
        var R = brain.outs[others[o]];
        if (!R) continue;
        for (var q = 0, len2 = lengthOf.call(C); q < len2; q++) {
          if (!finite(C[q]) || !finite(R[q])) continue;
          var rel = abs(C[q] - R[q]) / max(1, abs(C[q]), abs(R[q]));
          if (rel > timing) { timing = rel; timingRun = others[o]; }
        }
      }
      return "J" + stringify({ nonFinite: nonFinite, differ: differ, stepDiff: n ? d / n : 0, randomCalls: brain.randomCalls, timing: timing, timingRun: timingRun });
    } catch (e) { return "E" + message(e); }
  });
  // Whether the 1-second probe run left a NaN or infinite value: said even when the brain is too slow to be checked
  // further. The length is read with the world's own getter, as above.
  fix("__mmBrainProbeNonFinite", function () {
    try {
      var P = brain.outs.probe;
      if (!P) return "no";
      for (var j = 0, m = lengthOf.call(P); j < m; j++) if (!finite(P[j])) return "yes";
      return "no";
    } catch (e) { return "E" + message(e); }
  });
  // Ten minutes in the engine's ticks: the state's size before and after.
  fix("__mmBrainLong", function () {
    try {
      var a = brain.a, st = a.init(), start = sizeOf(st, new SetOf());
      for (var i = 0; i < 72000; i++) a.step(st, 1 / 120, brain.params, { aspect: 32 / 9, phase: ((i + 1) / 120 / brain.period) % 1, touches: [] });
      return "J" + stringify({ start: start, end: sizeOf(st, new SetOf()) });
    } catch (e) { return "E" + message(e); }
  });
})`;

/** A string the world returned, or null for anything else (never looked into: it could be a trap). */
const asString = (r) => (typeof r === "string" ? r : null);
/** Whether a thrown value is the time limit's (Node makes it in the scene's world), told without running anything the
 *  scene made: a proxy is never read, and of anything else only its own `code`, as a plain value. */
const timedOut = (e) => typeof e === "object" && e !== null && !types.isProxy(e) && Object.getOwnPropertyDescriptor(e, "code")?.value === "ERR_SCRIPT_EXECUTION_TIMEOUT";

class TimeUp extends Error {}

/** A compile error's message, with its line in scene.js when it is a SyntaxError. Node makes it out here, before any of
 *  the scene's code runs, so reading it runs nothing of the scene's. */
const compileError = (e) => {
  const line = e instanceof SyntaxError ? /^.*:(\d+)\n/.exec(String(e.stack))?.[1] : undefined;
  return `${String(e?.message ?? e)}${line ? ` (line ${line})` : ""}`;
};

let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => (input += d));
process.stdin.on("end", () => {
  const { src, filename, brain, loadMs = 2000, brainMs = 40000 } = JSON.parse(input);
  // A null-prototype global: anything it lacks resolves to the world's own intrinsics, never to one of Node's objects
  // (with `{}`, this.constructor.constructor would be Node's Function, free to compile strings).
  const ctx = vm.createContext(Object.create(null), { codeGeneration: { strings: false, wasm: false }, microtaskMode: "afterEvaluate" });
  // scene.js's last line as V8 numbers it below (in a function scope, from line 1), so a stack shows only its lines.
  const lines = (src + "\n").split(/\r\n|[\n\r\u2028\u2029]/).length - 1;
  vm.runInContext(`${PRELUDE}(this, ${JSON.stringify(filename)}, ${lines});`, ctx);
  const run = (code, ms, opts = {}) => {
    try { return asString(vm.runInContext(code, ctx, { timeout: Math.max(1, Math.round(ms)), ...opts })); }
    catch (e) { if (timedOut(e)) throw new TimeUp(); return null; }
  };
  const out = {};
  // Whether scene.js compiles, in the function scope it runs in, so a syntax error names the author's own tokens and line.
  try { new vm.Script(`(function () {\n${src}\n})`, { filename, lineOffset: -1 }); }
  catch (e) { out.error = `scene.js threw while loading: ${compileError(e)}`; }
  if (!out.error) try {
    // The app's JSContext runs each scene file in its own function scope; a throw is caught in the world, as text.
    const loaded = run(`(function () { try { (function () {\n${src}\n})(); return ""; } catch (e) { return "E" + __mmMessage(e); } })()`, loadMs,
      { filename, lineOffset: -1 });
    if (loaded === null) out.error = "scene.js threw while loading (an error that can't be shown)";
    else if (loaded) out.error = `scene.js threw while loading: ${loaded.slice(1)}`;
  } catch (e) {
    if (!(e instanceof TimeUp)) throw e;
    out.error = `scene.js threw while loading: it ran over ${loadMs / 1000} s and was stopped`;
  }
  out.registered = [];
  if (!out.error) {
    try {
      const json = run(`"" + __mmSerialize()`, loadMs);
      if (json?.startsWith("J")) out.registered = JSON.parse(json.slice(1));
      else out.error = `scene.js's definition can't be read: ${json?.slice(1) ?? "it isn't plain data"}`;
    } catch (e) {
      if (!(e instanceof TimeUp)) throw e;
      out.error = `scene.js's definition took over ${loadMs / 1000} s to read and was stopped`;
    }
  }
  if (!out.error && brain) {
    try { out.brain = checkBrain(run, brain, brainMs); }
    catch (e) {
      if (!(e instanceof TimeUp)) throw e;
      out.error = `scene.js's brain ran over ${brainMs / 1000} s while it was checked, and was stopped`;
    }
  }
  process.stdout.write(JSON.stringify(out));
});

/**
 * Runs the brain the way the hosts do, with the clock taken away, and checks it is deterministic and keeps to its
 * slots. Each run is one call into the scene's world, timed from out here.
 */
function checkBrain(run, type, budgetMs) {
  const deadline = Date.now() + budgetMs;
  const call = (code) => run(`"" + ${code}`, deadline - Date.now()) ?? "Ean error that can't be shown";
  const costId = { ambient: "A4", music: "M1", performance: "H1" }[type] ?? "A4";
  const errors = [], warnings = [];
  const fail = (r) => { errors.push(`E1 brain: ${r.slice(1)}`); return { errors, warnings }; };
  const started = call("__mmBrainStart()");
  if (started === "none") return undefined;
  if (started !== "ok") return fail(started);
  // A run, timed from out here: its result ("ok" and its frames, or "E" and why not) and its cost a frame (the frame's
  // ticks and its write).
  const timed = (code) => {
    const t0 = process.hrtime.bigint();
    const r = call(code);
    const frames = r.startsWith("ok") ? Number(r.slice(2)) : 0;
    return { r: r.startsWith("ok") ? "ok" : r, ms: Number(process.hrtime.bigint() - t0) / 1e6 / Math.max(1, frames) };
  };
  // A second first, to size the runs below to the time there is.
  const probe = timed(`__mmBrainRun("probe", 1 / 60, 1)`);
  if (probe.r !== "ok") return fail(probe.r);
  // Six runs from init(), every one's output checked for NaN: a and b alike at 60 frames a second (is it
  // deterministic?), and c, d, e, f at 120 and 30 frames a second, unevenly and through a stall (E13: do they all end in
  // the same place?). 10 s each; for a brain too slow for that in what's left, as long as fits: shorter, never skipped.
  // One that can't be checked even so doesn't pass E1.
  const seconds = brainCheckSeconds(probe.ms, deadline - Date.now());
  if (!seconds) {
    // What the probe already shows is said first: a NaN it left is a finding however slow the brain is.
    // A scan of one buffer, given a quarter second even when the budget is all but spent; out of time, it is left unsaid.
    let probeNaN = null;
    try { probeNaN = run(`"" + __mmBrainProbeNonFinite()`, Math.max(250, deadline - Date.now())); }
    catch (e) { if (!(e instanceof TimeUp)) throw e; }
    if (probeNaN === "yes") errors.push("E1 brain: write() left NaN or infinite values");
    errors.push(`E1 brain: at ${probe.ms.toFixed(2)} ms a frame it can't be checked in ${budgetMs / 1000} s (that it is deterministic and leaves no NaN); make step() cheaper`);
    return { errors, warnings, msPerStep: probe.ms };
  }
  const a = timed(`__mmBrainRun("a", 1 / 60, ${seconds})`);
  if (a.r !== "ok") return fail(a.r);
  const msPerStep = a.ms;
  // A frame at 60 a second (two ticks and a write) on the main thread: past 1 ms it's a cost to report, not a hang.
  const slow = msPerStep > 1;
  if (slow) warnings.push(`${costId} brain: ${msPerStep.toFixed(2)} ms a frame (its two ticks and its write, at 60 frames a second); it runs on the main thread, keep it well under 1 ms`);
  for (const [name, stepS, pattern] of [["b", 1 / 60], ["c", 1 / 120], ["d", 1 / 30], ["e", 1 / 120, "uneven"], ["f", 1 / 120, "stall"]]) {
    const r = call(`__mmBrainRun("${name}", ${stepS}, ${seconds}, ${JSON.stringify(pattern ?? "steady")})`);
    if (!r.startsWith("ok")) return fail(r);
  }
  const compared = call("__mmBrainCompare()");
  if (!compared.startsWith("J")) return fail(compared);
  const c = JSON.parse(compared.slice(1));
  if (c.nonFinite) errors.push("E1 brain: write() left NaN or infinite values");
  // Two rules: calling Math.random is a warning on its own; runs that differ are an error whatever the cause, and say
  // so when Math.random was called.
  if (c.randomCalls) warnings.push(`E1 brain: calls Math.random ${c.randomCalls} times; seed your own generator so the desktop and the saver agree`);
  if (c.differ) errors.push(c.randomCalls
    ? `E1 brain: two runs from init() with the same input differ (it calls Math.random ${c.randomCalls} times; seed your own generator); it must be deterministic`
    : "E1 brain: two runs from init() with the same input differ; it must be deterministic");
  // E13: the hosts step a brain in the same ticks however the frames come, so the same seconds at 60 and 30 frames a
  // second, unevenly and through a stall, end where 120 a second does, unless something else counts frames.
  const runName = { a: "60 frames a second", d: "30 frames a second", e: "uneven frames (1 to 4 120ths of a second apart)", f: "a 250 ms stall" };
  if (c.timing > LIMITS.E13.brain) errors.push(`E13 brain: ${seconds} s at ${runName[c.timingRun] ?? c.timingRun} end ${(c.timing * 100).toFixed(2)}% (of the value) away from 120 frames a second (limit ${LIMITS.E13.brain * 100}%): what it writes depends on how many frames there were; the hosts step it in fixed ticks, so move it only in step(), never in write()`);
  // The 10-minute run (72000 ticks, about 36000 frames' worth) is skipped past 1 ms a frame, or where it wouldn't fit in
  // what's left.
  if (slow || msPerStep * 36000 * 1.5 > deadline - Date.now()) return { errors, warnings, msPerStep, stepDiff: c.stepDiff, timing: c.timing, seconds };
  // H4: ten minutes of ticks; the state should stay about the size it started.
  const long = call("__mmBrainLong()");
  if (!long.startsWith("J")) return fail(long);
  const stateBytes = JSON.parse(long.slice(1));
  return { errors, warnings, msPerStep, stepDiff: c.stepDiff, timing: c.timing, seconds, stateBytes };
}
