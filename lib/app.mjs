// What the app refuses in a scene bundle, in its words: ScenePackages.read from scene.json on, its checkDefinition,
// range(of:), usable(theme:) and used(by:), SceneLibrary.definition, withoutComments and packageHeader, and SceneLayout
// (mac/Sources/Shared), ported line for line from origin/build/pr15-on-main at c8d95fa and matched to main at 1f4bde9
// (the period cap); test/run.mjs's drift test holds its words and limits to the Swift. The SDK's own checks say more
// and say it sooner; this is the backstop that makes a bundle the SDK packs or verifies one the app installs. Where
// JavaScript can't tell what the app's reading would (an NSNumber's boolValue, a character count), this and the SDK's
// checks are stricter. Keep it in step with the Swift, and the commit above with it.
import { API_VERSION, BUILT_IN_IDS, APP_BOUNDS, PALETTE_ROLES, LOOK_KEYS, PREV_FRAME, textFits, withoutComments } from "./catalog.mjs";
import { brokenString, nesting, MAX_NESTING } from "./manifest.mjs";
import { packageHeader } from "./scene.mjs";
import { fragHash } from "./metal.mjs";

/** ScenePackages.grantable */
export const GRANTABLE = new Set(["music", "music.stereo", "feedback", "full-rate"]);
/** SceneLibrary.reserved (web/host.js RESERVED): scene API 1's names, and API 2's grid and stems (GRID_KEYS) for an
 *  API 2 package or later (an API 1 package's header never declared them). */
export const RESERVED_KEYS = new Set(["res", "scale", "phase", "time", "dt", "ground", "raised", "blue", "link", "cyan", "orange", "field", "grain", "prev",
  "level", "bass", "mid", "treble", "beat", "beats", "centroid", "audio", "tone", "spectrum4", "wave4", "chroma4",
  "waveL4", "waveR4", "wavePrev4", "waveLPrev4", "waveRPrev4", "agents4", "coarse", "coarseEvery", "image0", "image1", "image2", "image3"]);
const GRID_KEYS = ["grid", "bars", "downbeat", "gridBeat", "stems", "lock"];
/** The param names scene API `api` reserves. */
export const reservedKeys = (api) => (api >= 2 ? new Set([...RESERVED_KEYS, ...GRID_KEYS]) : RESERVED_KEYS);
/** SceneLayout.house, .music, .stereo and .widths (a Map, so no inherited name reads as a width). */
const HOUSE = ["u_res", "u_scale", "u_phase", "u_time", "u_dt", "u_ground", "u_raised", "u_blue", "u_link", "u_cyan", "u_orange"];
const MUSIC = ["u_level", "u_bass", "u_mid", "u_treble", "u_beat", "u_beats", "u_centroid", "u_audio", "u_tone", "u_spectrum4", "u_wave4", "u_chroma4"];
/** SceneLayout.grid: the music's grid and stems, given to a scene whose header declares them (scene API 2 on). */
const GRID = GRID_KEYS.map((k) => `u_${k}`);
const STEREO = ["u_waveL4", "u_waveR4", "u_wavePrev4", "u_waveLPrev4", "u_waveRPrev4"];
const WIDTHS = new Map([["float", 1], ["vec2", 2], ["vec3", 3], ["vec4", 4]]);
/** The largest Metal version and shader the app takes (ScenePackages.read, checkDefinition). */
export const MAX_METAL = 512 * 1024;
const MAX_FRAG = 256 * 1024;
const ID_RE = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const KEY_RE = /^[A-Za-z][A-Za-z0-9]*$/;
const HEX_RE = /^#[0-9a-fA-F]{6}$/;
/** ScenePackages.maxText, maxThemeName and maxParam. */
const MAX_TEXT = APP_BOUNDS.text, MAX_THEME_NAME = APP_BOUNDS.themeName, MAX_PARAM = APP_BOUNDS.number;
// A scene that reads only the grid or the stems hears the music too (scene API 2).
const AUDIO = /\b(u_level|u_bass|u_mid|u_treble|u_beat|u_beats|u_centroid|u_audio|u_tone|audioSpectrum|audioWave|audioChroma|u_grid|u_bars|u_downbeat|u_gridBeat|u_stems|u_lock)\b/;

/** `as? [String: Any]` */
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
/** `as? NSNumber`: a JSON number or true/false, as a number (one too large for a double, should a reader keep it, as
 *  the infinity it is); null for anything else. */
const nsNumber = (v) => (typeof v === "boolean" ? Number(v) : typeof v === "number" && !Number.isNaN(v) ? v : null);
/** `(v as? NSNumber)?.intValue`: CFNumber clamps a double outside Int64 to its ends, so an infinity is the largest
 *  integer there, never no number. */
const intValue = (v) => { const n = nsNumber(v); return n === null ? null : Math.min(2 ** 63, Math.max(-(2 ** 63), Math.trunc(n))); };
/** `(v as? NSNumber)?.boolValue ?? false` */
const flag = (v) => { const n = nsNumber(v); return n !== null && Math.trunc(n) !== 0; };
const has = (o, k) => Object.hasOwn(o, k);
/** `text(v, max:)`: absent or null, or text of at most `max` characters. */
const text = textFits;
/** `number(v)`: a number a control can take, finite and no larger than maxParam either way; null if not. */
const number = (v) => { const n = nsNumber(v); return n !== null && Math.abs(n) <= MAX_PARAM ? n : null; };
/** `numbers(v, max:)`: one such number, or a list of at most `max` of them. */
const numbers = (v, max) => number(v) !== null || (Array.isArray(v) && v.length <= max && v.every((x) => number(x) !== null));
/** `entries(v, ok)`: absent or null, or an object each entry of which passes `ok`. */
const entries = (v, ok) => v === undefined || v === null || (isObj(v) && Object.entries(v).every(([k, x]) => ok(k, x)));

const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
/** A file read as JSONSerialization reads it: UTF-8 only, no broken strings (lone surrogates), no number too large for
 *  a double and nested no deeper than it reads; undefined if not. */
function json(bytes) {
  if (!bytes) return undefined;
  try {
    const text = utf8.decode(bytes), v = JSON.parse(text);
    return !overflows(text) && nesting(v) <= MAX_NESTING && brokenString(v) === null ? v : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Whether JSON text holds a number too large for a double (1e400, which JSON.parse reads as Infinity): JSONSerialization
 * refuses the whole file for one. Read from the text, so a value a later duplicate key replaces counts too. Only for text
 * JSON.parse has taken, so every number in it is well formed.
 */
export function overflows(text) {
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    // A string, skipped: its digits are text.
    if (c === 34) { for (i++; i < text.length && text.charCodeAt(i) !== 34; i++) if (text.charCodeAt(i) === 92) i++; continue; }
    if (c !== 45 && (c < 48 || c > 57)) continue;
    let j = i + 1;
    for (let d = text.charCodeAt(j); (d >= 48 && d <= 57) || d === 46 || d === 101 || d === 69 || d === 43 || d === 45; d = text.charCodeAt(++j));
    if (!Number.isFinite(Number(text.slice(i, j)))) return true;
    i = j - 1;
  }
  return false;
}

/**
 * The first thing the app would refuse in a bundle of `files` (path -> bytes, read and matched to their checksums
 * already), in the app's words; null when it would install it. Its signature is the caller's to check.
 * @param {Record<string, Buffer>} files
 * @param {{ builtIns?: string[], metal?: boolean }} opts metal: false for a check without the Metal converter, which
 *   leaves the Metal version out
 * @returns {string | null}
 */
export function appRefusal(files, { builtIns = BUILT_IN_IDS, metal = true } = {}) {
  const file = (p) => (has(files, p) ? files[p] : undefined);
  const m = json(file("scene.json"));
  if (!isObj(m)) return "its scene.json is missing or not JSON";
  const id = m.id;
  if (typeof id !== "string" || !ID_RE.test(id) || id.length < 3 || id.length > 40) return "its id is not valid";
  if (builtIns.includes(id)) return `its id, ${id}, belongs to a built-in scene`;
  const api = intValue(m.api);
  if (api === null || api < 1) return "its scene.json has no api version";
  if (api > API_VERSION) return `it needs a newer Motion Magic Desktop (scene API ${api})`;
  const defData = file("scene.def.json");
  if (!defData) return "it has no frozen definition (scene.def.json): pack it again with a current mm-scene";
  const msl = file(`metal/${id}.metal`), layoutData = file(`metal/${id}.json`);
  if (metal && (!msl || !layoutData)) return "it is missing its Metal version";
  const capabilities = Object.fromEntries(Object.entries(isObj(m.capabilities) ? m.capabilities : {}).filter(([, v]) => typeof v === "string"));
  const refused = Object.keys(capabilities).sort().find((c) => !GRANTABLE.has(c));
  if (refused !== undefined) return `it asks for "${refused}", which this version of the app can't give a scene`;
  if (isObj(m.feeds) && Object.keys(m.feeds).length)
    return `it reads live data (${Object.keys(m.feeds).sort().join(", ")}), which this version of the app can't give a scene`;
  const type = typeof m.type === "string" ? m.type : "";
  if (!["ambient", "music", "performance"].includes(type)) return `its type "${type}" isn't one this app knows`;
  if ((type === "music") !== has(capabilities, "music"))
    return type === "music" ? "it is a Music scene that doesn't ask to hear the music" : "it asks to hear the music but isn't a Music scene";
  if (!text(m.name, MAX_TEXT) || !text(m.summary, MAX_TEXT))
    return `its scene.json has a name or summary that isn't text of ${MAX_TEXT} characters or fewer`;

  const d = checkDefinition(defData, { id, type, capabilities, api });
  if (typeof d === "string") return d;
  const header = packageHeader(utf8.decode(defData), api);
  if (header === null) return `this app can't read scenes made for scene API ${api}`;
  if (!metal) return null;
  if (msl.length > MAX_METAL) return "its Metal version is larger than 512 KB";
  const layout = json(layoutData);
  if (!isObj(layout)) return "its Metal layout isn't JSON";
  const scene = definition(d, header, api);
  if (!scene) return "its definition can't be read";
  if (layout.fragHash !== scene.fragHash) return "its Metal version wasn't made from its shader: pack it again with mm-scene pack";
  return layoutRefusal(layout, scene);
}

/** ScenePackages.checkDefinition: the parsed definition, or why the app refuses it. */
function checkDefinition(data, info) {
  const d = json(data);
  if (!isObj(d)) return "its frozen definition (scene.def.json) isn't one scene's JSON";
  if (d.id !== info.id) return "its definition is registered under another id";
  if (typeof d.frag !== "string" || !d.frag || Buffer.byteLength(d.frag, "utf8") > MAX_FRAG) return "its shader is missing or larger than 256 KB";
  if (has(d, "agents")) return "it has a brain, which this version of the app can't run for an added scene";
  // A param's own clock (drift) is for the app's own scenes: scene API 1 has none.
  if (Array.isArray(d.params) && d.params.some((p) => isObj(p) && has(p, "drift"))) return "its params can't be read";
  if (!text(d.name, MAX_TEXT)) return `its name isn't text of ${MAX_TEXT} characters or fewer`;
  const list = Array.isArray(d.params) ? d.params : null;
  const params = list && list.every(isObj) ? list : [];
  if (params.length !== (list ? list.length : 0)) return "its params can't be read";
  if (params.length > APP_BOUNDS.params) return `it has more than ${APP_BOUNDS.params} params`;
  // The values each param may take.
  const ranges = new Map(), reserved = reservedKeys(info.api);
  for (const p of params) {
    const key = p.key;
    if (typeof key !== "string" || !KEY_RE.test(key) || reserved.has(key) || ranges.has(key))
      return `a param's name (${typeof key === "string" ? key : "?"}) is not one the app can give a scene`;
    const r = range(p, key);
    if (typeof r === "string") return r;
    ranges.set(key, r);
  }
  // A param shown only for some values of others names params, and at most 16 values of each.
  for (const p of params) {
    if (!has(p, "when") || p.when === null) continue;
    if (!isObj(p.when) || !Object.entries(p.when).every(([k, v]) => ranges.has(k) && numbers(v, APP_BOUNDS.when)))
      return `its ${typeof p.key === "string" ? p.key : "?"} param's when can't be read`;
  }
  const tlist = Array.isArray(d.themes) ? d.themes : null;
  const themes = tlist && tlist.every(isObj) ? tlist : [];
  if (themes.length !== (tlist ? tlist.length : 0)) return "its themes can't be read";
  if (themes.length > APP_BOUNDS.themes) return `it has more than ${APP_BOUNDS.themes} themes`;
  const bad = themes.findIndex((t) => !usable(t, ranges));
  if (bad >= 0) return `its theme ${bad + 1} can't be read (a short id and name, #rrggbb colors, params and look in range)`;
  if (!entries(d.colourNames, (role, name) => PALETTE_ROLES.includes(role) && typeof name === "string" && text(name, MAX_TEXT)))
    return "its color names can't be read";
  if (has(d, "tags") && d.tags !== null &&
    !(Array.isArray(d.tags) && d.tags.length <= APP_BOUNDS.tags && d.tags.every((t) => typeof t === "string" && text(t, APP_BOUNDS.tag))))
    return `its tags can't be read, or there are more than ${APP_BOUNDS.tags}`;
  if (has(d, "period")) { const n = nsNumber(d.period); if (n === null || n < APP_BOUNDS.period[0] || n > APP_BOUNDS.period[1]) return "its period isn't a number of seconds"; }
  if (flag(d.music) !== (info.type === "music"))
    return info.type === "music" ? "it is a Music scene whose definition doesn't say music: true" : "its definition says music: true but it isn't a Music scene";
  if (!(flag(d.fullRate) === has(info.capabilities, "full-rate") || info.type === "music"))
    return flag(d.fullRate) ? "it is drawn on every refresh without declaring full-rate" : "it declares full-rate but its definition doesn't say fullRate: true";
  const undeclared = [...used(d)].filter((c) => !has(info.capabilities, c)).sort();
  if (undeclared.length) return `it uses ${undeclared.join(", ")} without declaring it`;
  return d;
}

/**
 * ScenePackages.range(of:key:): a param as a control Settings can show, a menu of at most 16 options (each a label and a
 * number, its default one of them) or a slider (min below max, a step above 0, its default between them), a number left
 * out being the app's default. The [lowest, highest] value it may take, or why the app refuses it.
 */
function range(p, key) {
  for (const k of ["default", "min", "max", "step"])
    if (has(p, k) && number(p[k]) === null) return `its ${key} ${k} isn't a number a control can take`;
  if (!text(p.label, MAX_TEXT)) return `its ${key} label isn't text of ${MAX_TEXT} characters or fewer`;
  const value = number(p.default) ?? 0;
  if (has(p, "options") && p.options !== null) {
    const o = p.options;
    if (!Array.isArray(o) || o.length > APP_BOUNDS.options) return `its ${key} menu can't be read, or has more than ${APP_BOUNDS.options} options`;
    if (o.length) {
      const values = o.map((pair) => (Array.isArray(pair) && pair.length === 2 && typeof pair[0] === "string" && text(pair[0], MAX_TEXT) ? number(pair[1]) : null));
      if (values.includes(null)) return `its ${key} menu can't be read`;
      if (!values.some((v) => Math.abs(v - value) < 1e-9)) return `its ${key} default isn't one of its options`;
      return [Math.min(...values), Math.max(...values)];
    }
  }
  const lo = number(p.min) ?? 0, hi = number(p.max) ?? 1, step = number(p.step) ?? 0.01;
  if (!(lo < hi && step > 0 && Number.isFinite((hi - lo) / step) && value >= lo && value <= hi))
    return `its ${key} slider needs min below max, a step above 0 and its default between them`;
  return [lo, hi];
}

/** ScenePackages.usable(theme:ranges:): an id and name the theme selector can show, #rrggbb colors for the six roles,
 *  values for the scene's own params within their ranges, and a look within 0 to 4. */
function usable(t, ranges) {
  if (typeof t.id !== "string" || !t.id || !text(t.id, MAX_THEME_NAME) || !text(t.name, MAX_THEME_NAME) || !text(t.harmony, MAX_TEXT)) return false;
  const [lookLo, lookHi] = APP_BOUNDS.look;
  return entries(t.palette, (role, hex) => typeof hex === "string" && Buffer.byteLength(hex, "utf8") === 7 && PALETTE_ROLES.includes(role) && HEX_RE.test(hex))
    && entries(t.params, (key, v) => { const n = number(v), r = ranges.get(key); return n !== null && r !== undefined && n >= r[0] && n <= r[1]; })
    && entries(t.look, (key, v) => { const n = number(v); return n !== null && LOOK_KEYS.includes(key) && n >= lookLo && n <= lookHi; });
}

/** ScenePackages.used(by:) */
function used(d) {
  const frag = withoutComments(typeof d.frag === "string" ? d.frag : "");
  const out = new Set();
  if (flag(d.music) || flag(d.stereo) || AUDIO.test(frag)) out.add("music");
  if (flag(d.stereo) || /\b(audioWaveL|audioWaveR)\b/.test(frag)) out.add("music.stereo");
  if (flag(d.feedback) || PREV_FRAME.test(frag)) out.add("feedback");
  if (has(d, "agents")) out.add("agents");
  if (flag(d.fullRate)) out.add("full-rate");
  return out;
}

/** SceneLibrary.definition: what the layout is checked against, or null where the app can't read it. */
function definition(d, header, api) {
  if (typeof d.id !== "string" || typeof d.frag !== "string") return null;
  const list = Array.isArray(d.params) ? d.params : null;
  const params = (list && list.every(isObj) ? list : []).filter((p) => typeof p.key === "string" && !reservedKeys(api).has(p.key));
  if (params.length !== (list ? list.length : 0)) return null;
  return {
    params: params.map((p) => ({ key: p.key, crossfade: flag(p.crossfade) })),
    stereo: flag(d.stereo),
    feedback: flag(d.feedback),
    // SceneDef.hearsGrid: its header declares the grid and stems (scene API 2 on).
    hearsGrid: header.includes("uniform vec4 u_grid;"),
    fragHash: fragHash(header, d.frag),
  };
}

/** SceneLayout(json:) and check(for:): why the app refuses the Metal's layout, or null. */
function layoutRefusal(json, scene) {
  const invalid = (why) => `its Metal version is not valid: ${why}`;
  const size = intValue(json.size);
  if (size === null || size < 1 || size > 16384) return invalid("its uniform block's size");
  if ((intValue(json.bufferIndex) ?? 0) !== 0) return invalid("its uniform block's place");
  const members = isObj(json.members) ? json.members : {};
  if (Object.keys(members).length > 256) return invalid("too many uniforms");
  for (const [name, m] of Object.entries(members)) {
    if (!isObj(m)) return invalid(name);
    const int = (k, otherwise) => (has(m, k) ? intValue(m[k]) : otherwise);
    const width = typeof m.type === "string" ? WIDTHS.get(m.type) : undefined;
    const offset = int("offset", 0), count = int("count", 1), stride = int("stride", 0);
    if (width === undefined || offset === null || count === null || stride === null || offset < 0 || offset > size || stride < 0 || stride > size ||
      count < 1 || count > 1024 || offset + (count - 1) * stride + width * 4 > size) return invalid(name);
  }
  // `json["feedback"] as? Bool`: true, or the number 1.
  const feedback = json.feedback === true || json.feedback === 1;
  if (feedback !== scene.feedback) return invalid(feedback ? "it reads its previous frame, which its definition doesn't ask for" : "it doesn't match its definition");
  const allowed = new Set([...HOUSE, ...MUSIC, ...(scene.stereo ? STEREO : []), ...(scene.hearsGrid ? GRID : [])]);
  for (const p of scene.params) {
    allowed.add(`u_${p.key}`);
    if (p.crossfade) allowed.add(`u_${p.key}Mix`);
  }
  const stray = Object.keys(members).sort().find((k) => !allowed.has(k));
  return stray === undefined ? null : invalid(`it asks for ${stray}, which the app doesn't give it`);
}
