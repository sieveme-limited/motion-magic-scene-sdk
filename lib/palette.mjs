// Color for the checks: OKLCH, the app's Random palette (a port of mac/Sources/App/RandomPalette.swift with a seeded
// generator, so the 24 palettes the checks draw with are the same every run), and whether a theme's palette keeps the
// color harmony its description names.

export const BRAND = { ground: "#0a1428", raised: "#1b325b", blue: "#2d68bb", link: "#5b8fd6", cyan: "#06b6d4", orange: "#f87825" };
export const ROLES = Object.keys(BRAND);

const HARMONIES = [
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

/** One Random palette, as the app makes it; `harmony` picks one (0-5), else the generator does. */
export function randomPalette(rnd, harmony) {
  const [name, offsets] = HARMONIES[harmony ?? Math.floor(rnd() * HARMONIES.length)];
  const base = rnd() * 360;
  const hues = offsets.map((o) => (((o + base) % 360) + 360) % 360);
  const warm = hues.reduce((a, b) => (hueDistance(b, 50) < hueDistance(a, 50) ? b : a));
  let rest = hues.filter((h) => h !== warm);
  if (!rest.length) rest = [warm];
  const cool = rest.reduce((a, b) => (hueDistance(b, 255) < hueDistance(a, 255) ? b : a));
  const others = rest.filter((h) => h !== cool);
  const lightHue = others[0] ?? cool, cyanHue = others[1] ?? lightHue, mono = hues.length === 1;
  const pick = ([l0, l1], [c0, c1], h) => hex(l0 + rnd() * (l1 - l0), c0 + rnd() * (c1 - c0), h);
  return {
    harmony: name,
    palette: {
      ground: pick([0.15, 0.2], [0.02, 0.045], cool),
      raised: pick([0.25, 0.33], [0.05, 0.09], cool),
      blue: mono ? pick([0.42, 0.48], [0.12, 0.16], cool) : pick([0.45, 0.55], [0.12, 0.16], cool),
      link: mono ? pick([0.55, 0.61], [0.12, 0.15], lightHue) : pick([0.64, 0.74], [0.1, 0.14], lightHue),
      cyan: mono ? pick([0.86, 0.92], [0.04, 0.07], cyanHue) : pick([0.76, 0.88], [0.07, 0.12], cyanHue),
      orange: mono ? pick([0.74, 0.8], [0.15, 0.19], warm) : pick([0.7, 0.78], [0.15, 0.19], warm),
    },
  };
}

const luminance = (h) => { const [r, g, b] = hexToRgb(h).map(toLinear); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };

/**
 * Remix, as the app does it (RandomPalette.remix: "randomize where the colors go"): the same six colors in new roles.
 * Ground and raised take two of the three darkest; the other four go anywhere. Returns the remixed palette and the map
 * role -> the role whose color it took.
 */
export function remix(palette, rnd) {
  const shuffle = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const dark = [...ROLES].sort((a, b) => luminance(palette[a]) - luminance(palette[b])).slice(0, 3);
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
