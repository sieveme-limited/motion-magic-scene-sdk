// Color for the checks: OKLCH, the app's Random palette (a port of mac/Sources/Shared/SettingsUI/RandomPalette.swift
// with a seeded generator, so the 24 palettes the checks draw with are the same every run), and whether a theme's
// palette keeps the color harmony its description names. paletteFrom is the port's pure core: the app's
// RandomPalette.palette(harmony:base:draws:) gives the same hexes for the same draws, which the shared fixture
// test/fixtures/random-palette.json holds on both sides (test/run.mjs here, mac/Tests/PaletteChecks.swift there).
import { PALETTE_ROLES } from "./catalog.mjs";

/** AmbientSettings.brand (and web/runtime.js BRAND): the sieveme palette. */
export const BRAND = { ground: "#0a1428", raised: "#1b325b", blue: "#2d68bb", link: "#5b8fd6", cyan: "#06b6d4", orange: "#f87825" };
export const ROLES = PALETTE_ROLES;

/** RandomPalette.harmonies: each harmony's hues, as offsets from the random one. */
export const HARMONIES = [
  ["Complementary", [0, 180]],
  ["Split complementary", [0, 150, 210]],
  ["Analogous", [-30, 0, 30]],
  ["Triadic", [0, 120, 240]],
  ["Square", [0, 90, 180, 270]],
  ["Monochrome", [0]],
];

export const hexToRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
const hueDistance = (a, b) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };

/** OKLCH (l 0-1, c, h degrees) of an sRGB hex colour. */
export function oklch(hex) {
  const [r, g, b] = hexToRgb(hex).map(toLinear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { l: L, c: Math.hypot(A, B), h: ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360 };
}

function linearSRGB(l, c, h) {
  const a = c * Math.cos((h * Math.PI) / 180), b = c * Math.sin((h * Math.PI) / 180);
  const l3 = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m3 = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s3 = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3,
    -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3,
    -0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3,
  ];
}
function hex(l, c, h) {
  let chroma = c, rgb = linearSRGB(l, chroma, h);
  for (let tries = 0; tries < 60 && rgb.some((v) => v < -1e-4 || v > 1 + 1e-4); tries++) { chroma *= 0.95; rgb = linearSRGB(l, chroma, h); }
  return "#" + rgb.map((v) => Math.round(toGamma(Math.min(Math.max(v, 0), 1)) * 255).toString(16).padStart(2, "0")).join("");
}

/** A seeded generator in [0, 1). */
export function seeded(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

/**
 * RandomPalette's lightness and chroma ranges (OKLCH) by role, [[l lo, l hi], [c lo, c hi]]: `normal`, and `mono` for a
 * one-hue harmony, where the roles part by lightness alone.
 */
export const RANDOM_RANGES = {
  normal: {
    ground: [[0.15, 0.2], [0.02, 0.045]],
    raised: [[0.25, 0.33], [0.05, 0.09]],
    blue: [[0.45, 0.55], [0.12, 0.16]],
    link: [[0.64, 0.74], [0.1, 0.14]],
    cyan: [[0.76, 0.88], [0.07, 0.12]],
    orange: [[0.7, 0.78], [0.15, 0.19]],
  },
  mono: {
    ground: [[0.15, 0.2], [0.02, 0.045]],
    raised: [[0.25, 0.33], [0.05, 0.09]],
    blue: [[0.42, 0.48], [0.12, 0.16]],
    link: [[0.55, 0.61], [0.12, 0.15]],
    cyan: [[0.86, 0.92], [0.04, 0.07]],
    orange: [[0.74, 0.8], [0.15, 0.19]],
  },
};

/**
 * One Random palette from its draws, as RandomPalette.palette(harmony:base:draws:) makes it: harmony 0-5, base hue in
 * degrees [0, 360), and twelve draws in [0, 1), lightness then chroma for each role in ROLES order. Pure, so the app and
 * the SDK can be fed the same draws.
 */
export function paletteFrom({ harmony, base, draws }) {
  const [name, offsets] = HARMONIES[harmony];
  // As the Swift does it: truncatingRemainder, then 360 added to a negative sum.
  const hues = offsets.map((o) => { const x = o + base; return (x % 360) + (x < 0 ? 360 : 0); });
  const warm = hues.reduce((a, b) => (hueDistance(b, 50) < hueDistance(a, 50) ? b : a));
  let rest = hues.filter((h) => h !== warm);
  if (!rest.length) rest = [warm];
  const cool = rest.reduce((a, b) => (hueDistance(b, 255) < hueDistance(a, 255) ? b : a));
  const others = rest.filter((h) => h !== cool);
  const lightHue = others[0] ?? cool, cyanHue = others[1] ?? lightHue;
  const ranges = RANDOM_RANGES[hues.length === 1 ? "mono" : "normal"];
  const hueOf = { ground: cool, raised: cool, blue: cool, link: lightHue, cyan: cyanHue, orange: warm };
  const palette = {};
  ROLES.forEach((role, i) => {
    const [[l0, l1], [c0, c1]] = ranges[role], dl = draws[2 * i], dc = draws[2 * i + 1];
    palette[role] = hex(l0 + dl * (l1 - l0), c0 + dc * (c1 - c0), hueOf[role]);
  });
  return { harmony: name, palette };
}

/** One Random palette, as the app makes it; `harmony` picks one (0-5), else the generator does. */
export function randomPalette(rnd, harmony) {
  const h = harmony ?? Math.floor(rnd() * HARMONIES.length);
  const base = rnd() * 360;
  return paletteFrom({ harmony: h, base, draws: Array.from({ length: 2 * ROLES.length }, () => rnd()) });
}

const luminance = (h) => { const [r, g, b] = hexToRgb(h).map(toLinear); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
/** RandomPalette.darkest: the three darkest roles of a palette, darkest first. Ground and raised take two of them in a remix. */
export const darkest = (palette) => [...ROLES].sort((a, b) => luminance(palette[a]) - luminance(palette[b])).slice(0, 3);

/**
 * Remix, as the app does it (RandomPalette.remix: "randomize where the colors go"): the same six colors in new roles.
 * Ground and raised take two of the three darkest; the other four go anywhere. Returns the remixed palette and the map
 * role -> the role whose color it took.
 */
export function remix(palette, rnd) {
  const shuffle = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const dark = darkest(palette);
  const back = shuffle(dark).slice(0, 2);
  const sources = [...back, ...shuffle(ROLES.filter((r) => !back.includes(r)))];
  const map = Object.fromEntries(ROLES.map((r, i) => [r, sources[i]]));
  return { palette: Object.fromEntries(ROLES.map((r) => [r, palette[map[r]]])), map };
}

/** Remixes of a palette the checks draw with, the same every run (none equal to the palette itself). */
export function remixes(palette, count = 6) {
  const rnd = seeded(20261018), out = [];
  for (let tries = 0; out.length < count && tries < count * 10; tries++) {
    const r = remix(palette, rnd);
    if (ROLES.some((k) => r.map[k] !== k) && !out.some((o) => ROLES.every((k) => o.map[k] === r.map[k]))) out.push(r);
  }
  return out;
}

/** The 24 Random palettes the checks draw with: four of each harmony, the same every run. */
export function randomPalettes(count = 24) {
  const rnd = seeded(20261017);
  return Array.from({ length: count }, (_, i) => randomPalette(rnd, i % HARMONIES.length));
}

/**
 * Whether a theme's palette keeps the harmony its description names ("Triadic: magenta, sky blue and gold"). The
 * colored roles (chroma 0.04 or more; grays belong to any harmony) must each sit within 40° (smoke's Nebula, signed off, is 36°) of one of the harmony's
 * hues around some base hue. Returns null when the description names no harmony.
 */
export function harmonyFit(description, palette) {
  const text = String(description ?? "").toLowerCase().replace(/-/g, " ");
  // Longest names first, so "split complementary" is not read as "complementary".
  const found = [...HARMONIES].sort((a, b) => b[0].length - a[0].length).find(([name]) => new RegExp(`\\b${name.toLowerCase()}\\b`).test(text));
  if (!found) return null;
  const [name, offsets] = found;
  const hues = ROLES.map((k) => palette[k]).filter(Boolean).map(oklch).filter((c) => c.c >= 0.04).map((c) => c.h);
  if (hues.length < 2) return { harmony: name, ok: true, worst: 0 };
  let best = Infinity;
  for (let base = 0; base < 360; base += 1) {
    const worst = Math.max(...hues.map((h) => Math.min(...offsets.map((o) => hueDistance(h, base + o)))));
    best = Math.min(best, worst);
  }
  return { harmony: name, ok: best <= 40, worst: Math.round(best) };
}

/**
 * The shared Random palette fixture (test/fixtures/random-palette.json): sixteen cases of inputs, the six hexes
 * paletteFrom gives and the three darkest roles. test/vendor.mjs writes it, test/run.mjs holds the committed file to this,
 * and mac/Tests/PaletteChecks.swift holds RandomPalette.palette(harmony:base:draws:) and darkest(_:) to the file. Draws
 * are multiples of 1/1024 and bases of 1/8, so JSON carries them exactly to both sides.
 */
export function randomPaletteFixture() {
  const rnd = seeded(9541), n = 2 * ROLES.length;
  const draws = () => Array.from({ length: n }, () => Math.floor(rnd() * 1024) / 1024);
  const cases = [];
  // Every harmony twice.
  for (let round = 0; round < 2; round++)
    HARMONIES.forEach(([name], harmony) => cases.push({ name: `${name} ${round + 1}`, harmony, base: Math.floor(rnd() * 360 * 8) / 8, draws: draws() }));
  // Analogous at 5°: its -30 crosses 0 (to 335).
  cases.push({ name: "Analogous wrapping past 0", harmony: 2, base: 5, draws: draws() });
  // Complementary at 140°: 140 and 320 are both 90° from 50, a tie for the warm hue (the first wins on both sides).
  cases.push({ name: "warm tie", harmony: 0, base: 140, draws: draws() });
  // The ends of each range.
  cases.push({ name: "every draw 0", harmony: 3, base: 0, draws: Array(n).fill(0) });
  cases.push({ name: "every draw 1023/1024", harmony: 4, base: 359.875, draws: Array(n).fill(1023 / 1024) });
  return {
    note: "Written from lib/palette.mjs paletteFrom; held by test/run.mjs here and by the app's own palette check.",
    roles: ROLES,
    cases: cases.map((c) => { const { palette } = paletteFrom(c); return { ...c, palette, darkest: darkest(palette) }; }),
  };
}
