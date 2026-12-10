// Checks a scene.json manifest. The JSON Schema (schema/scene-manifest.schema.json) gives editors completion; this is
// the authority, because some rules span fields (a feed's param must exist, touch needs agents, and so on).
import { openSync, fstatSync, statSync, readSync, closeSync, realpathSync, constants as fsc } from "node:fs";
import { sep } from "node:path";
import { API_VERSION, MANIFEST_VERSION, TYPES, CAPABILITIES, FEEDS, BUILT_IN_IDS, MARKETPLACE_LICENSES, MIN_APP_VERSION, ungrantable, ID_RE } from "./catalog.mjs";

// ID_RE lives in catalog.mjs (one home); re-exported for callers that import it here.
export { ID_RE };
/** A scene id the app takes (and the only kind ever used in a file name). */
/** Paid scenes aren't offered yet; "credit" is refused for a listing and warned about otherwise. */
export const PAID_NOT_OFFERED = 'Paid scenes aren\'t offered yet: every published scene is free. Set listing.price to "free".';
export const validId = (id) => typeof id === "string" && ID_RE.test(id) && id.length >= 3 && id.length <= 40;

/**
 * Where in `v` a string (a value or a key) isn't well-formed Unicode: a lone surrogate, like half an emoji. JSON.stringify
 * writes one as a lone \udXXX escape, which the app's JSON reader (JSONSerialization) refuses, file and all. null when none.
 * Walked with a list rather than recursion, so no nesting in a stranger's bundle can overflow the stack, one entry a level
 * deep and nothing made for an item but its place (a path is spelled out only for the one reported), so a list of
 * millions in a bundle's report takes no more than the list itself.
 */
export function brokenString(v, at = "") {
  if (typeof v === "string") return v.isWellFormed() ? null : at || "a string";
  if (!v || typeof v !== "object") return null;
  // Depth first, a key before its value, as it reads: each level its object, its keys and how far through them it is.
  const level = (x) => ({ x, keys: Array.isArray(x) ? null : Object.keys(x), i: 0 });
  const todo = [level(v)];
  // Where the item just looked at is: each level's current key, from the top.
  const path = () => {
    let s = at;
    for (const f of todo) { const k = f.keys ? f.keys[f.i - 1] : f.i - 1; s = f.keys ? `${s}${s ? "." : ""}${k.toWellFormed()}` : `${s}[${k}]`; }
    return s || "a string";
  };
  while (todo.length) {
    const f = todo[todo.length - 1];
    if (f.i >= (f.keys ? f.keys.length : f.x.length)) { todo.pop(); continue; }
    const k = f.keys ? f.keys[f.i] : f.i;
    f.i++;
    if (f.keys && !k.isWellFormed()) return path();
    const y = f.x[k];
    if (typeof y === "string") { if (!y.isWellFormed()) return path(); }
    else if (y && typeof y === "object") todo.push(level(y));
  }
  return null;
}
/** How deeply `v` nests arrays and objects (0 for a plain value), walked without recursion, one entry a level deep. */
export function nesting(v) {
  if (!v || typeof v !== "object") return 0;
  const level = (x) => ({ x, keys: Array.isArray(x) ? null : Object.keys(x), i: 0 });
  const todo = [level(v)];
  let max = 0;
  while (todo.length) {
    if (todo.length > max) max = todo.length;
    const f = todo[todo.length - 1];
    if (f.i >= (f.keys ? f.keys.length : f.x.length)) { todo.pop(); continue; }
    const y = f.x[f.keys ? f.keys[f.i] : f.i];
    f.i++;
    if (y && typeof y === "object") todo.push(level(y));
  }
  return max;
}
/** The deepest nesting the app's JSON reader takes (JSONSerialization stops at 512); nothing a scene needs comes near. */
export const MAX_NESTING = 512;
export const BROKEN = "holds a broken character (a lone surrogate, like half an emoji), which the app can't read";

/**
 * A package's file, read only when it is a regular file of at most `max` bytes, as a .mmscene is: a FIFO, a device or a
 * folder (or a symlink to one) is refused, never read or waited on, and with `within` (the package's folder) so is a
 * symlink to a file outside it. Its type and size are looked at before it is opened, and again on what was opened (opened
 * without waiting for a writer), which must be the same file, so the file checked is the file read. null when there is
 * no such file; otherwise throws with the reason (with `size` when it is too large).
 */
export function readRegular(path, max, { within } = {}) {
  let st;
  try { st = statSync(path); } catch (e) { if (e.code === "ENOENT") return null; throw new Error(`it can't be read (${e.code ?? e.message})`); }
  const big = (size) => Object.assign(new Error(`it is ${Math.ceil(size / 1024)} KB, larger than ${max >> 10} KB`), { size });
  if (!st.isFile()) throw new Error("it isn't a file");
  if (st.size > max) throw big(st.size);
  if (within !== undefined) {
    const root = realpathSync(within), real = realpathSync(path);
    if (!real.startsWith(root + sep)) throw new Error("it is a link to a file outside the scene's folder");
  }
  let fd;
  try { fd = openSync(path, fsc.O_RDONLY | (fsc.O_NONBLOCK ?? 0) | (fsc.O_NOCTTY ?? 0)); }
  catch (e) { throw new Error(`it can't be opened (${e.code ?? e.message})`); }
  try {
    const f = fstatSync(fd);
    if (!f.isFile() || f.ino !== st.ino || f.dev !== st.dev) throw new Error("it changed while it was read");
    // At most one byte past the limit, in case it grew since.
    const buf = Buffer.alloc(Math.min(f.size, max) + 1);
    let n = 0, k;
    while (n < buf.length && (k = readSync(fd, buf, n, buf.length - n, n)) > 0) n += k;
    if (n > max) throw big(n);
    return buf.subarray(0, n);
  } finally { closeSync(fd); }
}
const SEMVER_RE =/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
const SPDX_RE = /^(LicenseRef-[A-Za-z0-9.-]+|[A-Za-z0-9.+-]+)$/;
// The starter's stand-ins for its maker (starter/scene.json): fine while making a scene, refused for a listing.
const STARTER_HANDLE = "yourhandle";
const starterName = (name) => typeof name === "string" && name.trim().toLowerCase() === "your name";
const KNOWN = new Set(["$schema", "manifestVersion", "id", "name", "version", "summary", "description", "type", "api", "minAppVersion",
  "entry", "preview", "publisher", "credits", "license", "capabilities", "feeds", "listing", "builtIn"]);

/**
 * @param {object} m the parsed manifest
 * @param {{ builtIn?: boolean, forListing?: boolean, forPack?: boolean }} opts builtIn: a first-party scene (may use a
 *   built-in id); forListing: the stricter rules a marketplace listing needs (preview, marketplace license, a real maker);
 *   forPack: what a bundle that goes to anyone else needs (no brain)
 * @returns {{ errors: string[], warnings: string[], info: string[] }} a plain check (neither forPack nor forListing) warns
 *   where pack and a listing refuse what the app can't grant an added scene yet (catalog.mjs `packages: false`)
 */
export function checkManifest(m, opts = {}) {
  const errors = [], warnings = [], info = [];
  const err = (s) => errors.push(`E1 scene.json: ${s}`), warn = (s) => warnings.push(`E1 scene.json: ${s}`);
  if (!m || typeof m !== "object" || Array.isArray(m)) return { errors: ["E1 scene.json: not a JSON object"], warnings, info };
  const broken = brokenString(m);
  if (broken) err(`${broken} ${BROKEN}`);

  for (const k of Object.keys(m)) if (!KNOWN.has(k)) warn(`unknown field "${k}" (ignored)`);
  if (m.manifestVersion !== MANIFEST_VERSION) err(`manifestVersion must be ${MANIFEST_VERSION}`);
  if (!validId(m.id))
    err(`id must be 3 to 40 characters of lower-case letters, digits and single hyphens, starting with a letter (got ${JSON.stringify(m.id)})`);
  else if (BUILT_IN_IDS.includes(m.id) && !opts.builtIn) err(`id "${m.id}" belongs to a built-in scene; pick another`);
  // Only the checks mark a scene built in (a scene file in the repo); a package can't claim it.
  if (m.builtIn !== undefined && !opts.builtIn) err("builtIn is for the app's own scenes; remove it");
  if (typeof m.name !== "string" || !m.name.trim() || m.name.length > 32) err("name must be 1 to 32 characters");
  if (typeof m.version !== "string" || !SEMVER_RE.test(m.version)) err(`version must be semver like 1.0.0 (got ${JSON.stringify(m.version)})`);
  if (typeof m.summary !== "string" || !m.summary.trim()) err("summary is required: one line on what the scene shows");
  else if (m.summary.length > 120) err("summary must be 120 characters or fewer");
  if (m.description !== undefined && typeof m.description !== "string") err("description must be a string");
  if (!(m.type in TYPES)) err(`type must be one of ${Object.keys(TYPES).map((t) => `"${t}"`).join(", ")} (got ${JSON.stringify(m.type)})`);
  if (!Number.isInteger(m.api) || m.api < 1) err(`api must be the scene API version it was written for (now ${API_VERSION})`);
  else if (m.api > API_VERSION) err(`api ${m.api} is newer than this SDK knows (${API_VERSION}); update the SDK`);
  if (m.minAppVersion !== undefined && !SEMVER_RE.test(String(m.minAppVersion))) err("minAppVersion must be semver");
  else if (m.minAppVersion !== undefined) info.push(`E1 scene.json: minAppVersion: ${MIN_APP_VERSION}`);
  if (m.entry !== undefined && m.entry !== "scene.js") err('entry must be "scene.js" (the only layout the app loads)');
  // The bundle and the app know one still, preview.png at the top of the package.
  if (m.preview !== undefined && m.preview !== "preview.png") err('preview must be "preview.png" (mm-scene pack writes it)');
  if (opts.forListing && !m.preview) err("preview is required for a listing (mm-scene still writes one)");

  // Who made it.
  const pub = m.publisher;
  if (!pub || typeof pub !== "object") err("publisher is required: { name, id }");
  else {
    if (typeof pub.name !== "string" || !pub.name.trim()) err("publisher.name is required");
    if (typeof pub.id !== "string" || !ID_RE.test(pub.id)) err("publisher.id must be a short lower-case handle, like sieveme");
    if (pub.url !== undefined && !/^https:\/\//.test(pub.url)) err("publisher.url must be https");
    // A listed scene goes to everyone, so we'd be publishing the address; sideloading only warns.
    if (pub.email !== undefined && opts.forListing && !opts.builtIn)
      err("publisher.email isn't allowed in a listed scene: scene.json goes to everyone who gets it, so the address would be public. Remove it; a public link goes in publisher.url, and the submit form takes your contact details");
    else if (pub.email !== undefined) warn("publisher.email is public: it ships in scene.json to everyone who adds the scene. Leave it out; the submit form takes your contact details");
    if (opts.forListing && starterName(pub.name)) err(`publisher.name is still the starter's "${pub.name}": put your own name`);
    if (opts.forListing && pub.id === STARTER_HANDLE) err(`publisher.id is still the starter's "${STARTER_HANDLE}": pick a handle of your own`);
  }
  if (!Array.isArray(m.credits) || !m.credits.length) err("credits must list at least one person: [{ name, role }]");
  else m.credits.forEach((c, i) => {
    if (!c || typeof c.name !== "string" || !c.name.trim()) err(`credits[${i}].name is required`);
    else if (opts.forListing && starterName(c.name)) err(`credits[${i}].name is still the starter's "${c.name}": name who made it`);
    if (c && c.role !== undefined && typeof c.role !== "string") err(`credits[${i}].role must be a string`);
    if (c && c.url !== undefined && !/^https:\/\//.test(c.url)) err(`credits[${i}].url must be https`);
    // The handle of the contributor's sieveme.com profile: the contributor terms and the release gate key on it.
    if (c && c.contributorId !== undefined && (typeof c.contributorId !== "string" || !ID_RE.test(c.contributorId)))
      err(`credits[${i}].contributorId must be a contributor handle: lower-case letters, digits and single hyphens, like ada (got ${JSON.stringify(c.contributorId)})`);
  });
  if (typeof m.license !== "string" || !SPDX_RE.test(m.license)) err("license must be an SPDX id or LicenseRef-…");
  else if (opts.forListing && !MARKETPLACE_LICENSES.includes(m.license))
    err(`a listing must use ${MARKETPLACE_LICENSES.join(" or ")} (see docs/submitting.md, "The license in scene.json"); "${m.license}" is fine for sideloading`);

  // Rights and features.
  const caps = m.capabilities ?? {};
  if (typeof caps !== "object" || Array.isArray(caps)) err("capabilities must be an object of { capability: reason }");
  else for (const [c, why] of Object.entries(caps)) {
    const def = CAPABILITIES[c];
    if (!def) { err(`capability "${c}" is not one the app grants (${Object.keys(CAPABILITIES).join(", ")})`); continue; }
    if (typeof why !== "string" || why.trim().length < 8) err(`capabilities.${c}: say why in a short sentence; the user reads it before allowing it`);
    for (const r of def.requires ?? []) if (!(r in caps)) err(`capability "${c}" needs "${r}" as well`);
  }
  // What the app can't grant an added scene yet (catalog.mjs `packages: false`, ScenePackages.grantable): a package that
  // goes to anyone else (pack, a listing) is refused; a plain check warns, so a draft can keep it for when the app can.
  const later = ungrantable(m);
  const refuse = (opts.forListing || opts.forPack) && !opts.builtIn;
  for (const c of later.capabilities) {
    // A brain is code the app would run every frame; until it can isolate one (the koi brain's draft), a package has none.
    if (refuse && (c === "agents" || c === "touch")) err(`capabilities.${c}: the app can't run a brain from a package yet`);
    // Location comes with live feeds, which the app doesn't drive for an added scene yet.
    else if (refuse && c === "location") err('capabilities.location: the app can\'t give an added scene live data yet, and refuses one that asks for "location"');
    else if (refuse) err(`capabilities.${c}: ${BUILT_IN_ONLY}`);
    else if (!opts.builtIn) warn(`capabilities.${c}: ${BUILT_IN_ONLY}`);
  }
  const feeds = m.feeds ?? {};
  if (typeof feeds !== "object" || Array.isArray(feeds)) err("feeds must be an object of { paramKey: feed }");
  else for (const [param, feed] of Object.entries(feeds)) {
    const def = FEEDS[feed];
    if (!def) { err(`feeds.${param}: "${feed}" is not a feed the app provides (${Object.keys(FEEDS).join(", ")})`); continue; }
    if (def.needs && !(def.needs in caps)) err(`feeds.${param}: "${feed}" needs the "${def.needs}" capability`);
  }
  // The app refuses any added scene with feeds ("it reads live data"): it doesn't drive them for one yet.
  if (later.feeds.length && refuse)
    err(`feeds: the app can't give an added scene live data yet, and refuses one with feeds (${Object.keys(feeds).sort().join(", ")})`);
  else if (later.feeds.length && !opts.builtIn) warn(`feeds (${later.feeds.join(", ")}): ${BUILT_IN_ONLY}`);
  if (m.type === "music" && !("music" in caps)) err('a Music scene draws from the music: declare capabilities.music');
  if (m.type in TYPES && m.type !== "music" && "music" in caps)
    err(`only a Music scene may hear the music (it carries the Music rules: at least 60 fps, every refresh, a tight budget); make type "music", or drop capabilities.music (the app never moves any other scene with the music)`);
  if ("location" in caps && !Object.values(feeds).some((f) => FEEDS[f]?.needs === "location"))
    warn('capability "location" is declared but no feed uses it; drop it so the user is not asked for nothing');

  if (m.listing !== undefined) {
    const l = m.listing;
    if (typeof l !== "object" || Array.isArray(l)) err("listing must be an object");
    else {
      if (l.price !== undefined && !["credit", "free", "included"].includes(l.price)) err('listing.price must be "credit", "free" or "included"');
      // The maker proposes a price; we decide it at acceptance, and "included" (built into the app) is ours.
      else if (l.price === "included" && opts.forListing && !opts.builtIn)
        err('listing.price "included" means built into the app, which we decide when we accept a scene: propose "free"');
      // Every published scene is free: "credit" stays in the format for a later paid version of the terms.
      else if (l.price === "credit" && !opts.builtIn) (opts.forListing ? err : warn)(PAID_NOT_OFFERED);
      if (l.tags !== undefined && (!Array.isArray(l.tags) || l.tags.some((t) => typeof t !== "string"))) err("listing.tags must be strings");
    }
  }
  return { errors, warnings, info };
}

/** The tail of a plain check's warning for what the app can't grant an added scene yet. */
const BUILT_IN_ONLY = "built-in scenes only today; the app refuses an added scene that asks for it, and pack and check --strict refuse it";

/** Built-in scenes Josh put in the High performance type (2026-10-17: "high performance like the koi pond"). */
const PERFORMANCE_BUILT_INS = ["koi-pond"];
/** The feeds built-in scenes take that their scene files don't declare yet (ocean and koi pond: the time of day they
 *  follow; the app doesn't drive these yet). A scene file's own `feeds` (weather.js, which the app drives) comes first. */
const BUILT_IN_FEEDS = {
  ocean: { hour: "clock.hour", moon: "sky.moonPhase" },
  "koi-pond": { hour: "clock.hour", rain: "weather.rain" },
};

/** A manifest drafted from a scene definition, for built-in scenes that predate manifests and for `mm-scene init`. */
export function draftManifest(def, extra = {}) {
  const caps = {};
  const usesAudio = def.music || def.stereo;
  if (usesAudio) caps.music = "Moves with the music you play.";
  if (def.stereo) caps["music.stereo"] = "Draws the left and right channels apart.";
  if (def.feedback) caps.feedback = "Leaves trails by reading its previous frame.";
  if (def.agents) caps.agents = def.agents.frame ? "Works out once a frame what every pixel would otherwise work out again." : "Its creatures remember where they are between frames.";
  if (def.fullRate) caps["full-rate"] = "Fast motion needs every refresh.";
  const feeds = def.feeds && typeof def.feeds === "object" && !Array.isArray(def.feeds) ? def.feeds : BUILT_IN_FEEDS[def.id] ?? {};
  return {
    manifestVersion: MANIFEST_VERSION,
    id: def.id,
    name: def.name ?? def.id,
    version: "1.0.0",
    summary: `${def.name ?? def.id}.`,
    type: usesAudio ? "music" : (def.agents && !def.agents.frame) || PERFORMANCE_BUILT_INS.includes(def.id) ? "performance" : "ambient",
    api: API_VERSION,
    entry: "scene.js",
    publisher: { name: "sieveme", id: "sieveme", url: "https://sieveme.com" },
    credits: [{ name: "sieveme", role: "Design and code" }],
    license: "LicenseRef-MotionMagic-Contributor-1.0",
    capabilities: { ...caps, ...(Object.values(feeds).some((f) => f.startsWith("weather.") || f.startsWith("daylight.")) ? { location: "Follows the weather and daylight where you are." } : {}) },
    feeds,
    ...extra,
  };
}
