// What a scene package may ask for, and the rules each kind of scene is held to. One list for the SDK, the MCP server
// and the docs; the Mac app keeps the same names in mac/Sources/Shared/ScenePackages.swift. Every limit of a scene
// definition lives here and nowhere else in lib/ (the DEFINITION section below; test/run.mjs's guard fails on a copy),
// and each value mirrored from the app's Swift is held to it by test/run.mjs's drift test, the Random palette by the
// shared fixture test/fixtures/random-palette.json.

// Scene API 2: API 1 with the music's grid and stems (web/scene-api-2.js); the SDK packs and checks both.
export const API_VERSION = 2;
export const MANIFEST_VERSION = 1;
export const BUNDLE_FORMAT = "motionmagic.scene/1";

/** Scene types (Josh 2026-10-17: three clear categories, each with its own standards). Reacting to the time, the
 *  weather or touch is a tag on top. Only a Music scene hears the music: the app never moves any other with it, whatever
 *  its Follow the music setting says (Josh 2026-10-19). */
export const TYPES = {
  ambient: {
    name: "Ambient",
    blurb: "Calm and cheap, for all day behind your work (smoke, silk, ocean). The app may draw it at a fraction of the refresh and blend up to full rate.",
    costBudget: 1.0, // times the smoke scene's cost per pixel
    costLimit: 2.0, // warn above this
  },
  music: {
    name: "Music",
    mark: "♪",
    blurb: "Drawn from the music (scope, bars, karaoke bar). Never below 60 fps and drawn on every refresh, so its shader must be cheap; the app lowers its detail, never its frame rate.",
    costBudget: 0.6,
    costLimit: 1.2,
    minFps: 60,
    fullRate: true,
  },
  performance: {
    name: "High performance",
    blurb: "Looks first with a smooth frame rate (the koi pond). The app lists it only while Performance mode is on, and runs it at the Performance power step or higher; the checks give it the widest cost budget.",
    costBudget: 3.0,
    costLimit: 8.0,
  },
};

/**
 * Capabilities: what a scene may use. `consent` ones are rights the user grants (shown on install, like a phone app's
 * permissions); the others are engine features the user is told about. `reason` in the manifest says why, in the
 * scene's own words. A scene never gets the network, files, the clock or raw audio: data reaches it only as uniforms
 * and feeds the host computes.
 *
 * `packages` is what the app grants an added scene today (ScenePackages.grantable): it refuses a package that asks for a
 * capability or feed marked false, so only built-in scenes have those for now.
 */
export const CAPABILITIES = {
  music: {
    consent: true,
    packages: true,
    blurb: "Hears what the Mac plays (levels, beat, spectrum, a 32 ms waveform), measured on the Mac and never recorded or sent. Only Music scenes may ask for it.",
  },
  "music.stereo": { consent: false, packages: true, requires: ["music"], blurb: "Left and right waveforms as well as the mix." },
  feedback: { consent: false, packages: true, blurb: "Reads its own previous frame (trails, warps). Costs one extra frame of memory." },
  agents: {
    consent: false,
    packages: false,
    blurb: "Runs a small JavaScript brain each frame (creatures that remember where they are), sandboxed with no network, files or clock.",
  },
  touch: {
    consent: true,
    tag: "touch",
    packages: false,
    requires: ["agents"],
    blurb: "Feels clicks on the desktop picture (and Feed actions) through its brain.",
  },
  location: {
    consent: true,
    packages: false,
    blurb: "Uses your approximate location (about 1 km) to work out the weather and daylight. The scene never sees it; only the feeds below reach it.",
  },
  "full-rate": { consent: false, packages: true, blurb: "Drawn on every refresh, never at a lower rate; detail gives way instead. Music scenes always are, without asking." },
};

/**
 * Feeds: live values the host computes and lays over one of the scene's params (the user's slider is the fallback when
 * the feed is off or offline). Each eases smoothly; the scene still reads its own param uniform. Every feed is `packages: false`: the app
 * doesn't drive feeds for an added scene yet, so only built-in scenes have them.
 */
export const FEEDS = {
  "clock.day": { range: [0, 1], tag: "time", packages: false, stress: 0.9, blurb: "Local time of day, 0 midnight to 1 the next midnight." },
  "clock.hour": { range: [0, 24], tag: "time", packages: false, stress: 22, blurb: "Local time of day in hours, 0 to 24." },
  "clock.sunHour": { range: [0, 24], tag: "time", packages: false, stress: 22, blurb: "The sun's time at Greenwich: UTC plus the equation of time, 12 when the sun is over longitude 0. No location." },
  "clock.sunLatitude": { range: [-23.44, 23.44], tag: "time", packages: false, stress: 20, blurb: "The latitude the sun is straight over now (its declination), degrees. No location." },
  "sky.moonPhase": { range: [0, 1], tag: "time", packages: false, stress: 0.5, blurb: "The moon's phase, 0 new, 0.5 full." },
  "daylight.sun": { range: [0, 2], tag: "time", packages: false, needs: "location", stress: 1.5, blurb: "0 sunrise, 1 sunset, 2 the next sunrise, following the real sun where you are." },
  ...Object.fromEntries(
    [
      ["cloud", "Cloud cover"], ["rain", "Rain"], ["snow", "Falling snow"], ["hail", "Hail"], ["lying", "Snow on the ground"],
      ["ice", "Ice and frost"], ["storm", "Thunderstorm"], ["fog", "Fog"], ["heat", "Heat"], ["tornado", "Tornado watch (0.25) or warning (1)"],
      ["severe", "Severe weather alert"],
    ].map(([k, blurb]) => [`weather.${k}`, { range: [0, 1], tag: "weather", packages: false, needs: "location", blurb }]),
  ),
  "weather.wind": { range: [-1, 1], tag: "weather", packages: false, needs: "location", blurb: "Wind across the screen, -1 full to the left, 1 full to the right." },
};

/** What minAppVersion does today (Josh 2026-11-19): the app never reads it from a bundle. */
export const MIN_APP_VERSION = "Optional. The app does not refuse a bundle on it today; the marketplace index carries it.";
/** Leads the schema's description of what the app can't grant an added scene yet. */
export const BUILT_IN_ONLY_SCHEMA = "Built-in scenes only today: the app refuses an added scene that asks for it.";

/** The capabilities the app grants an added scene today (`packages: true`; ScenePackages.grantable). */
export const PACKAGE_GRANTS = Object.keys(CAPABILITIES).filter((c) => CAPABILITIES[c].packages);
/**
 * What a manifest asks for that the app refuses in an added scene today: the declared capabilities and the feed names
 * marked `packages: false`. Fields that aren't plain objects give empty lists (checkManifest says what is wrong with them).
 */
export function ungrantable(manifest) {
  const plain = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
  const caps = plain(manifest?.capabilities), feeds = plain(manifest?.feeds);
  return {
    capabilities: Object.keys(caps).filter((c) => Object.hasOwn(CAPABILITIES, c) && CAPABILITIES[c].packages === false),
    feeds: [...new Set(Object.values(feeds).filter((f) => typeof f === "string" && Object.hasOwn(FEEDS, f) && FEEDS[f].packages === false))].sort(),
  };
}

/** A scene's tags. Themeable (Josh 2026-10-17) is the author's: `tags: ["themeable"]` in scene.js says any colors may
 *  recolor it (the theme selector, Yours, Random and Remix), and the checks then hold it to the palette; the app draws
 *  a scene without it in sieveme colors only. Time of day, Weather and Touch are earned from feeds and capabilities,
 *  never claimed, and the app shows them as "Reacts to". */
export const TAGS = { themeable: "Themeable", time: "Time of day", weather: "Weather", touch: "Touch" };
export const REACTS_TO = ["time", "weather", "touch"];
/** Tags a scene may declare in scene.js. */
export const DECLARED_TAGS = ["themeable"];

/** The six palette uniforms. */
export const PALETTE_UNIFORMS = /\bu_(ground|raised|blue|link|cyan|orange)\b/;
/**
 * GLSL without its comments, exactly as the app reads it (SceneLibrary.withoutComments) and GLSL does, in one pass: a
 * line comment runs to its newline (a "/*" inside one opens nothing), a block comment becomes a space, and a "/*" that
 * nothing closes is left in, so nothing after it is hidden. Linear in the shader's length, whatever a stranger puts in
 * it: once a "*\/" isn't found, no later "/*" looks for one. '/', '*' and '\n' are ASCII, so reading UTF-16 units here
 * gives what the app's UTF-8 bytes give.
 */
export function withoutComments(src) {
  src = String(src ?? "");
  let out = "", i = 0, from = 0, closes = true;
  while (i < src.length) {
    if (src[i] === "/" && i + 1 < src.length) {
      if (src[i + 1] === "/") {
        out += src.slice(from, i);
        const n = src.indexOf("\n", i + 2);
        i = from = n < 0 ? src.length : n;
        continue;
      }
      if (src[i + 1] === "*" && closes) {
        const j = src.indexOf("*/", i + 2);
        if (j >= 0) { out += src.slice(from, i) + " "; i = from = j + 2; continue; }
        closes = false;
      }
    }
    i++;
  }
  return out + src.slice(from);
}
/**
 * A call of prevFrame as the app finds one (ScenePackages.used(by:), `\bprevFrame\s*\(` through ICU): ICU's \s is
 * Unicode White_Space, which holds U+0085 (NEL) where JavaScript's doesn't, so it is added here. (JavaScript's also
 * holds U+FEFF, which ICU's doesn't; that only makes this stricter.) The audio names have no \s, and a \b JavaScript
 * finds is one ICU finds or stricter, so they need nothing.
 */
export const PREV_FRAME = /\bprevFrame[\s\u0085]*\(/;
/** Whether a scene's shader reads the palette. */
export const readsPalette = (def) => PALETTE_UNIFORMS.test(withoutComments(def?.frag));
/** Whether a scene is Themeable: tagged so; a scene that declares no tags at all is judged by whether it reads the
 *  palette (built-in scenes from before tags), so the palette checks still hold it. */
export const isThemeable = (def) => (Array.isArray(def?.tags) ? def.tags.includes("themeable") : readsPalette(def));

/** Licences a marketplace scene may carry. Others (any SPDX id) are allowed for private sideloading only. */
export const MARKETPLACE_LICENSES = ["LicenseRef-MotionMagic-Contributor-1.0"];

/** Scene ids the built-in scenes hold; a package may not take them ("dancers" too, now Karaoke Bar). */
export const BUILT_IN_IDS = [
  "smoke", "silk", "paper-strata", "reeded-glass", "marbled-ink", "scope", "bars", "warp", "tunnel", "dancers",
  "karaoke-bar", "weather", "koi-pond", "ocean", "orbit", "earth",
];

/**
 * What the app takes in an added scene's definition (ScenePackages.checkDefinition, range(of:) and usable(theme:)): text of
 * at most 300 characters (a theme's id and name, and a tag, 64), at most 12 params, a menu of at most 16 options and a
 * `when` of at most 16 values, 32 themes and 8 tags, numbers no larger than 1e9 either way, and look values from 0 to 4.
 */
export const APP_BOUNDS = {
  text: 300, themeName: 64, tag: 64, params: 12, options: 16, when: 16, themes: 32, tags: 8, number: 1e9, look: [0, 4], period: [1, 1_000_000],
  // SceneLibrary's presets prefix(16): Settings shows at most 16.
  presets: 16,
  // An SDK rule over the app's packing: MetalRenderer fills u_<key>Mix with the first 8 options' shares (prefix(8)).
  crossfadeOptions: 8,
  // SceneLibrary.definition clamps minDetail to 0.25 and defaults it to 0.35; the SDK warns below min and refuses above max.
  minDetail: { min: 0.25, max: 0.5, clamp: 0.25, default: 0.35 },
  // SceneLayout.maxSize: the largest uniform block, in bytes.
  uniformBlock: 16384,
};

// ---- DEFINITION: the scene definition's patterns and limits, one copy for lib/. ----

/** ScenePackages.idPattern: a scene's id, a publisher's and a contributor's handle. */
export const ID_RE = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
/** ScenePackages.keyPattern: a param's key. */
export const KEY_RE = /^[A-Za-z][A-Za-z0-9]*$/;
/** ScenePackages.hexPattern: a palette color. */
export const HEX_RE = /^#[0-9a-fA-F]{6}$/;
/** The largest shader (ScenePackages.checkDefinition, frag.utf8.count), in bytes. */
export const MAX_FRAG = 256 * 1024;
/** The largest Metal version the app takes (ScenePackages.read), in bytes. */
export const MAX_METAL = 512 * 1024;
/** The widest gap `adaptiveDraw.maxGapMs` may ask for, in milliseconds: the app reads nothing outside it (SceneLibrary.adaptiveGapMs). */
export const ADAPTIVE_GAP_MS = [34, 1000];
/** SceneLibrary.gridReserved: the music's grid and stems, reserved from scene API 2 on. */
export const GRID_KEYS = ["grid", "bars", "downbeat", "gridBeat", "stems", "lock"];
/** SceneLibrary.reserved (web/host.js RESERVED): scene API 1's names; API 2 adds GRID_KEYS (reservedKeys). */
export const RESERVED_KEYS = new Set(["res", "scale", "phase", "time", "dt", "ground", "raised", "blue", "link", "cyan", "orange", "field", "grain", "prev",
  "level", "bass", "mid", "treble", "beat", "beats", "centroid", "audio", "tone", "spectrum4", "wave4", "chroma4",
  "waveL4", "waveR4", "wavePrev4", "waveLPrev4", "waveRPrev4", "agents4", "coarse", "coarseEvery", "image0", "image1", "image2", "image3"]);
/** The param names scene API `api` reserves. */
export const reservedKeys = (api) => (api >= 2 ? new Set([...RESERVED_KEYS, ...GRID_KEYS]) : RESERVED_KEYS);
/** The grid and stems (scene API 2) are the music's too: a scene that reads only u_grid hears it (ScenePackages.used). */
export const GRID_NAMES = new RegExp(`\\b(${GRID_KEYS.map((k) => `u_${k}`).join("|")})\\b`);
/** What makes a shader hear the music (ScenePackages.used(by:)). */
export const AUDIO_NAMES = new RegExp(/\b(u_level|u_bass|u_mid|u_treble|u_beat|u_beats|u_centroid|u_audio|u_tone|audioSpectrum|audioWave|audioChroma)\b/.source + "|" + GRID_NAMES.source);
/** What makes a shader hear the music in stereo. */
export const STEREO_NAMES = /\b(audioWaveL|audioWaveR)\b/;
/**
 * Exceptions to the standard granted to a built-in scene, by id, each with its day and reason. Only the app's own
 * scenes can have one: the app loads them from its own files, never as a package, so a bound it puts on an added scene
 * (APP_BOUNDS) doesn't hold them, and a package that says builtIn is refused.
 */
export const BUILT_IN_EXCEPTIONS = {
  // Josh 2026-10-25: Weather keeps all fourteen of its controls, the weather's own (all but Sun's dance are live feeds).
  weather: { params: 14, granted: "2026-10-25" },
  // Josh 2026-10-25: Scope keeps its signed-off afterglow. Each frame draws one snapshot of the waveform, and its right
  // trace and mono mix drift in phase between snapshots, so the long trail is a smooth band at 120 fps and separate
  // ghosts at 30 or 60 (E3 and M8 up to 6.9/255 at the check's size; an afterglow of 0.96 instead of 0.97 to 0.98 would
  // pass). These checks still run and say so, as warnings.
  scope: { checks: { E3: "its afterglow keeps per-frame waveform snapshots", M8: "its afterglow keeps per-frame waveform snapshots" }, granted: "2026-10-25" },
};
/** SceneDef.paletteRoles: the six palette colors, which a theme's palette and colourNames name. */
export const PALETTE_ROLES = ["ground", "raised", "blue", "link", "cyan", "orange"];
/** AmbientSettings.lookDefaults' keys: what a theme's look may set. */
export const LOOK_KEYS = ["speed", "brightness", "grain", "vignette"];
/**
 * A param's flags, which the app reads only as true or false (SceneParam): `crossfade`, a menu whose shader blends its
 * options' looks itself (u_<key>Mix); `pace`, the scene's own Speed, a slider whose value scales this scene's clock alone
 * (its phase and u_dt), on top of the Look's Speed and its theme's. A scene has at most one pace slider, and its min is
 * above 0 so the scene never stops.
 */
export const PARAM_FLAGS = ["crossfade", "pace"];
/** `text(v, max:)` in the app: absent or null, or a string of at most `max` characters. The app counts what a reader
 *  sees as one character; this counts code points, never fewer, so it never takes what the app refuses. */
export function textFits(v, max) {
  if (v === undefined || v === null) return true;
  if (typeof v !== "string") return false;
  if (v.length <= max) return true;
  let n = 0;
  for (const _ of v) if (++n > max) return false;
  return true;
}

/** A feed's value for the stress pass of the flash check: the wildest it gets (a storm at night). */
export const stressValue = (feed) => FEEDS[feed]?.stress ?? FEEDS[feed]?.range[1] ?? 1;

/** Tags a scene earns from its manifest and, for Themeable, its definition (scene.js). */
export function tagsFor(manifest, def) {
  const tags = new Set();
  if (def && isThemeable(def)) tags.add("themeable");
  for (const c of Object.keys(manifest.capabilities ?? {})) if (CAPABILITIES[c]?.tag) tags.add(CAPABILITIES[c].tag);
  for (const f of Object.values(manifest.feeds ?? {})) if (FEEDS[f]?.tag) tags.add(FEEDS[f].tag);
  return [...tags];
}

/** The cost budget and limit (times smoke) for a manifest's type. */
export function budgetFor(manifest) {
  const t = TYPES[manifest.type] ?? TYPES.ambient;
  return { budget: t.costBudget, limit: t.costLimit };
}

// ---- NOT YET: what an added scene can't do yet, one list for the docs, the shader contract, the MCP server's
// instructions and mm-scene catalog. Generated from the `packages` flags above and the definition fields below;
// test/run.mjs holds every page to it and proves each row against the app's backstop (lib/app.mjs). ----

/**
 * Fields of a scene definition that only built-in scenes have, which no capability or feed stands for: `app` is what the
 * app does with one in an added scene (ScenePackages.checkDefinition and SceneLibrary.adding): "refuses" the scene, or
 * "ignores" the field and draws the rest. `check` is what mm-scene says about it.
 */
export const DEFINITION_NOT_YET = [
  {
    key: "images",
    name: "Images",
    blurb: "PNG images the shader samples (`u_image0` to `u_image3`).",
    app: "ignores",
    does: "Never loads them; a bundle can't carry them, and one whose Metal reads a texture but its previous frame is refused.",
    check: "E1 refuses a definition that lists any; E2 fails a shader that reads one (its scene API's header declares none).",
  },
  {
    key: "drift",
    name: "A param's own clock",
    blurb: "A slider's `drift`, a clock that moves with the slider's value (`u_<key>Drift`).",
    app: "refuses",
    does: "Refuses the scene.",
    check: "E1 refuses it.",
  },
  {
    key: "coarse",
    name: "Coarse fields",
    blurb: "A `coarse` pass worked out every few pixels before the scene's own (`u_coarse`).",
    app: "ignores",
    does: "Draws the scene without its coarse pass; a bundle can't carry one.",
    check: "E2 fails a shader that reads `u_coarse` (its scene API's header declares none).",
  },
  {
    key: "passes",
    name: "Passes and tables",
    blurb: "Tables and layers drawn before the scene's pass (`pass<Id>(uv)`).",
    app: "ignores",
    does: "Draws the scene without them; a bundle can't carry them.",
    check: "E1 refuses a definition that lists any; E2 fails a shader that reads one (its scene API's header declares none).",
  },
  {
    key: "volumes",
    name: "Volumes",
    blurb: "3D textures from PNG atlases (`u_volume0`).",
    app: "ignores",
    does: "Never loads them; a bundle can't carry them.",
    check: "E1 refuses a definition that lists any.",
  },
];

/** The feeds an added scene can't have yet, by name, grouped as clock.*, weather.* and so on when every one of a group is. */
function feedsNotYet() {
  const out = [], names = Object.keys(FEEDS);
  const groups = [...new Set(names.map((n) => n.split(".")[0]))];
  for (const g of groups) {
    const all = names.filter((n) => n.startsWith(`${g}.`)), not = all.filter((n) => FEEDS[n].packages === false);
    if (not.length === all.length && all.length > 1) out.push(`${g}.*`);
    else out.push(...not);
  }
  return out;
}

/**
 * What an added scene can't do yet, in a fixed order: each capability marked `packages: false`, the feeds as one row,
 * then DEFINITION_NOT_YET. Each row is { kind: "capability" | "feeds" | "definition", key, keys, name, blurb, app, does,
 * check }; `keys` are what the row stands for in a manifest or definition.
 */
export function notYet() {
  const asks = "A plain check warns (E1, \"built-in scenes only today\"); pack and check --strict refuse it.";
  const rows = Object.entries(CAPABILITIES).filter(([, c]) => c.packages === false).map(([key, c]) => ({
    kind: "capability", key, keys: [key], name: `\`${key}\``, blurb: c.blurb, app: "refuses", does: "Refuses the scene.", check: asks,
  }));
  const feeds = Object.keys(FEEDS).filter((f) => FEEDS[f].packages === false);
  if (feeds.length) {
    const tags = [...new Set(feeds.map((f) => FEEDS[f].tag))].map((t) => TAGS[t].toLowerCase());
    rows.push({
      kind: "feeds", key: "feeds", keys: feeds, name: "Live feeds", blurb: `Live values the app lays over a param (${tags.join(", ")}): ${feedsNotYet().map((f) => `\`${f}\``).join(", ")}.`,
      app: "refuses", does: "Refuses the scene.", check: asks,
    });
  }
  for (const d of DEFINITION_NOT_YET) rows.push({ kind: "definition", keys: [d.key], ...d, name: `${d.name} (\`${d.key}\`)` });
  return rows;
}

/** notYet() as a Markdown table: what, what the app does, and the check that says so. Ends with a newline. */
export function notYetMarkdown() {
  const cell = (s) => String(s).replace(/\|/g, "\\|");
  const lines = ["| What | | What the app does | What mm-scene says |", "|---|---|---|---|"];
  for (const r of notYet()) lines.push(`| ${cell(r.name)} | ${cell(r.blurb)} | ${cell(r.does)} | ${cell(r.check)} |`);
  return `${lines.join("\n")}\n`;
}

/** notYet() in one sentence, for an agent's always-loaded instructions. */
export function notYetLine() {
  const rows = notYet();
  const refused = rows.filter((r) => r.app === "refuses").map((r) => r.keys.length > 1 ? "live feeds" : r.keys[0]);
  const ignored = rows.filter((r) => r.app === "ignores").map((r) => r.keys[0]);
  const list = (a, last) => (a.length > 1 ? `${a.slice(0, -1).join(", ")} ${last} ${a.at(-1)}` : a.join(""));
  return `Not yet for an added scene (built-in scenes only): the app refuses a scene that uses ${list(refused, "or")}, and ignores ${list(ignored, "and")} (never loaded or drawn), so leave them out. Each is a "not yet", with no date.`;
}
