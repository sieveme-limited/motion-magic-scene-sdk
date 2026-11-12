// Writes test/fixtures/bench-looks.json: a few scene definitions, a screened cost for each of their candidate looks, and
// the look the SDK's bench picks as the most extreme from those costs (lib/bench.mjs: extremeLooks, midFadeLooks,
// slowestLook), for the app's bench to pick the same from (the app's own checks read it); and the values and colors
// each look, the defaults too, is drawn with, for the app to draw the same. npm test checks that it is current. Run
// after lib/bench.mjs changes how it picks or draws: node sdk/test/bench-looks.mjs (or npm run bench-looks in sdk/).
import { writeFileSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { extremeLooks, midFadeLooks, slowestLook, DEFAULTS_LOOK } from "../lib/bench.mjs";
import { BRAND } from "../lib/palette.mjs";

export const BENCH_LOOKS = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "bench-looks.json");

const size = { key: "size", label: "Size", min: 0.1, max: 2, default: 1 };
const moods = { params: [
  size,
  { key: "mood", label: "Mood", default: 1, crossfade: true, options: [["Calm", 0], ["Bright", 1], ["Storm", 2]] },
  { key: "mist", label: "Mist", min: 0, max: 1, default: 0.5, when: { mood: [2] } },
  { key: "style", label: "Style", default: 0, options: [["Lines", 0], ["Dots", 1]] },
] };
const byName = (costs) => (l) => costs[l.name];

// Each case: a definition, each look's screened cost (by the look and its place) and each mid-fade's. Infinity is a look
// the GPU gave up on, which only the app sees: it costs the most.
const cases = [
  ["a crossfade menu, a slider one option shows and a plain menu: the mid-fade is the slowest", { id: "bench-moods", ...moods },
    byName({ "sliders max": 3, "sliders min": 1, "mood=Calm, sliders max": 2, "mood=Calm, sliders min": 1, "mood=Storm, sliders max": 4,
      "mood=Storm, sliders min": 5, "style=Dots, sliders max": 4.5, "style=Dots, sliders min": 1 }), () => 6],
  ["ties go to the earlier option and the earlier look; a plain menu's look is the slowest", { id: "bench-ties", ...moods },
    byName({ "sliders max": 3, "sliders min": 3, "mood=Calm, sliders max": 3, "mood=Calm, sliders min": 3, "mood=Storm, sliders max": 5,
      "mood=Storm, sliders min": 5, "style=Dots, sliders max": 9, "style=Dots, sliders min": 9 }), () => 6],
  ["two options with the same label are told apart by their place",
    { id: "bench-twins", params: [size, { key: "mood", label: "Mood", default: 1, crossfade: true, options: [["Same", 0], ["Bright", 1], ["Same", 2]] }] },
    (l, i) => [3, 1, 1, 1, 9, 8][i], () => 10],
  ["only a crossfade menu's first 8 options have a share",
    { id: "bench-nine", params: [{ key: "mood", label: "Mood", default: 0, crossfade: true, options: Array.from({ length: 9 }, (_, v) => [`O${v}`, v]) }] },
    (l) => (l.value === 8 ? 99 : l.value === 7 ? 50 : 1), () => 120],
  ["two crossfade menus: each ranks its options by the looks alone, never by the other's mid-fade",
    { id: "bench-two", params: [size, { key: "mood", label: "Mood", default: 0, crossfade: true, options: [["Calm", 0], ["Storm", 1]] },
      { key: "tint", label: "Tint", default: 0, crossfade: true, options: [["Warm", 0], ["Cold", 1]] }] },
    byName({ "sliders max": 1, "sliders min": 1, "mood=Storm, sliders max": 2, "mood=Storm, sliders min": 2, "tint=Cold, sliders max": 1.5,
      "tint=Cold, sliders min": 1.5 }), (f, i) => [3, 7][i]],
  ["looks the GPU gave up on cost the most, the earlier first",
    { id: "bench-faults", params: [size, { key: "mood", label: "Mood", default: 0, crossfade: true, options: [["A", 0], ["B", 1], ["C", 2]] }] },
    byName({ "sliders max": 2, "sliders min": 2, "mood=B, sliders max": Infinity, "mood=B, sliders min": 3, "mood=C, sliders max": 4,
      "mood=C, sliders min": Infinity }), () => Infinity],
  ["a default theme with params of its own: every look, the defaults too, is drawn in no theme",
    { id: "bench-themed", tags: ["themeable"], defaultTheme: "tropic", params: [size,
      { key: "shore", label: "Shore", default: 0, options: [["Open sea", 0], ["Beach", 1]] },
      { key: "birds", label: "Birds", min: 0, max: 1, default: 0, when: { shore: [1] } }],
      themes: [{ id: "sieveme", name: "sieveme" },
        { id: "tropic", name: "Tropic", palette: { ground: "#04141a", cyan: "#4ff0d0" }, params: { size: 1.5, shore: 1, birds: 0.4 } }] },
    byName({ "sliders max": 2, "sliders min": 1, "shore=Beach, sliders max": 3, "shore=Beach, sliders min": 1 }), () => 0],
  ["more than 64 looks: the first 64",
    { id: "bench-many", params: [{ key: "speed", label: "Speed", min: 0.5, max: 3, default: 1, when: { m0: [1, 2] } },
      ...Array.from({ length: 6 }, (_, i) => ({ key: `m${i}`, label: "M", default: 0, crossfade: i === 0, options: Array.from({ length: 7 }, (_, v) => [`O${v}`, v]) }))] },
    (l, i) => ((i * 7) % 11) + 1, () => 11],
];

/** The fixture's text: the colors every look is drawn in, and each case's defaults, its looks with their costs, the
 *  mid-fades made from those costs with theirs, and the look picked, each with the params it is drawn with. The bench
 *  draws every look in no theme (DEFAULTS_LOOK): its params over the definition's defaults, never a theme's. */
export function benchLooksText() {
  const out = cases.map(([name, def, lookCost, fadeCost]) => {
    const defaults = Object.fromEntries(def.params.map((p) => [p.key, p.default]));
    const params = (l) => ({ ...defaults, ...l.params });
    const { looks, capped } = extremeLooks(def);
    const cost = new Map(looks.map((l, i) => [l, lookCost(l, i)]));
    const fades = midFadeLooks(def, looks, cost);
    fades.forEach((f, i) => cost.set(f, fadeCost(f, i)));
    const worst = slowestLook([...looks, ...fades], cost);
    return {
      name, def, capped,
      defaults: { params: params(DEFAULTS_LOOK) },
      looks: looks.map((l) => ({ name: l.name, params: params(l), cost: cost.get(l) })),
      fades: fades.map((f) => ({ name: f.name, params: params(f), mixes: f.mixes, cost: cost.get(f) })),
      extreme: { name: worst.name, params: params(worst), mixes: worst.mixes ?? {} },
    };
  });
  const about = "Made by sdk/test/bench-looks.mjs from lib/bench.mjs; don't edit. A cost is a look's screened median in ms; null is a look the GPU gave up on (only the app sees one), which costs the most. Every look is drawn in no theme: with its params, in the palette's colors.";
  return compact({ about, palette: BRAND, cases: out }) + "\n";
}

/** JSON with two-space indents, each value on one line where it fits in 120 characters. */
function compact(x, indent = "") {
  const flat = JSON.stringify(x);
  if (x === null || typeof x !== "object" || indent.length + flat.length <= 120) return flat;
  const inner = indent + "  ";
  const items = Array.isArray(x) ? x.map((v) => compact(v, inner)) : Object.entries(x).map(([k, v]) => `${JSON.stringify(k)}: ${compact(v, inner)}`);
  return Array.isArray(x) ? `[\n${items.map((s) => inner + s).join(",\n")}\n${indent}]` : `{\n${items.map((s) => inner + s).join(",\n")}\n${indent}}`;
}

if (resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) {
  writeFileSync(BENCH_LOOKS, benchLooksText());
  console.log(`wrote ${BENCH_LOOKS}`);
}
