// What the host gives every scene's shader: the GLSL header (after the #version and precision lines), and the names a
// param key may not take. Loaded by the pages before runtime.js, and by tools/scenes-to-metal.mjs, so the web preview
// and the Mac app's Metal versions see exactly the same header.
(function (g) {
  const RESERVED = [
    "res", "scale", "phase", "time", "dt", "ground", "raised", "blue", "link", "cyan", "orange", "field", "grain", "prev",
    "level", "bass", "mid", "treble", "beat", "beats", "centroid", "audio", "tone", "spectrum4", "wave4", "chroma4",
    "waveL4", "waveR4", "wavePrev4", "waveLPrev4", "waveRPrev4", "agents4", "coarse", "coarseEvery",
    "image0", "image1", "image2", "image3", "grid", "bars", "downbeat", "gridBeat", "stems", "lock", "hostSwitch",
  ];
  // A built-in scene's shader switch: the feature switch whose state the host passes to its shader as
  // u_hostSwitch (1 on, 0 off), so a new path in the shader ships behind it (the switch SOP). The Mac app has the same
  // table (FeatureSwitch.sceneShaderSwitches); the web preview turns one on with ?switch=<name>, and web/check.mjs with
  // --switch <name>. Off, the Mac binds a 1x1 stand-in for the scene's images and never reads their files: all of them,
  // or, when any entry says `switched: true`, only those (the rest are the scene's own, read either way).
  const SHADER_SWITCHES = { weather: "weatherFiberTexture", earth: "earthNightDetail" };
  // Images a built-in scene ships with (images: ["palm.png", ...], kept in web/scenes/images/<id>/): at most sixteen,
  // each a PNG named in lower-case letters, digits, hyphens and underscores, or an entry { file, wrap, from, compress,
  // switched }:
  // wrap "clamp" (the default), "repeat" or "repeat-x" (repeat across, clamped down: a map of the globe); from the id of
  // another built-in scene whose web/scenes/images/<from>/ holds the file (one copy on disk and in memory); compress
  // true lets the Mac's compressed texture tier read it as ASTC, made on the Mac (the web preview ignores it); switched
  // true reads it only with the scene's shader switch on (SHADER_SWITCHES). Its shader
  // reads them as u_image0 to u_image15, in that order, filtered (linear, with mipmaps). Built-in scenes only: the app
  // never loads an added scene's images, and an added scene's header (web/scene-api-<n>.js) declares none.
  // A list of at most four plain names is laid out as it always was (LEGACY_IMAGES: every u_image<i> declared, at
  // texture and sampler 1 + i on Metal); any other list is numbered per pass (samplers()), so a pass reads only its own
  // images and the passes' outputs, under the 16 textures a shader may read (texturesProblem).
  const MAX_IMAGES = 16;
  const LEGACY_IMAGES = 4;
  const MAX_TEXTURES = 16;
  const IMAGE_WRAPS = ["clamp", "repeat", "repeat-x"];
  const IMAGE_NAME = /^[a-z0-9][a-z0-9_-]*\.png$/;
  const SCENE_ID = /^[a-z0-9][a-z0-9-]*$/;
  /** One entry of `images` as { file, wrap, from, compress } (from null for the scene's own folder), or null when it isn't one. */
  function imageEntry(e) {
    if (typeof e === "string") return IMAGE_NAME.test(e) ? { file: e, wrap: "clamp", from: null, compress: false, switched: false } : null;
    if (!e || typeof e !== "object" || Array.isArray(e)) return null;
    if (Object.keys(e).some((k) => !["file", "wrap", "from", "compress", "switched"].includes(k))) return null;
    if (typeof e.file !== "string" || !IMAGE_NAME.test(e.file)) return null;
    if (e.wrap !== undefined && !IMAGE_WRAPS.includes(e.wrap)) return null;
    if (e.from !== undefined && (typeof e.from !== "string" || !SCENE_ID.test(e.from))) return null;
    if (e.compress !== undefined && typeof e.compress !== "boolean") return null;
    if (e.switched !== undefined && typeof e.switched !== "boolean") return null;
    return { file: e.file, wrap: e.wrap ?? "clamp", from: e.from ?? null, compress: e.compress ?? false, switched: e.switched ?? false };
  }
  /** Why a scene's images can't be used, or "" when they can (or it has none). */
  function imagesProblem(sc) {
    if (sc?.images === undefined) return "";
    if (!Array.isArray(sc.images)) return "images must be a list of PNG file names";
    if (sc.images.length > MAX_IMAGES) return `images: at most ${MAX_IMAGES}`;
    const bad = sc.images.find((f) => !imageEntry(f));
    if (bad !== undefined) {
      return typeof bad === "string" || typeof bad?.file !== "string" || !IMAGE_NAME.test(bad.file)
        ? `images: ${JSON.stringify(typeof bad === "string" ? bad : bad?.file ?? bad)} is not a PNG named in lower-case letters, digits, hyphens and underscores`
        : `images: ${JSON.stringify(bad)} is not { file, wrap: "clamp" | "repeat" | "repeat-x", from: "<scene id>", compress: true | false, switched: true | false }`;
    }
    const where = sc.images.map((f) => { const e = imageEntry(f); return `${e.from ?? ""}/${e.file}`; });
    if (new Set(where).size !== where.length) return "images: a file is named twice";
    return "";
  }
  /** The scene's images as { file, wrap, from, compress, switched }, in order; none when they can't be used (imagesProblem says why). */
  const imageEntries = (sc) => (Array.isArray(sc?.images) && !imagesProblem(sc) ? sc.images.map(imageEntry) : []);
  /** The scene's image files, in order; none when they can't be used (imagesProblem says why). */
  const images = (sc) => imageEntries(sc).map((e) => e.file);
  /** The folder under web/scenes/images/ an image entry is read from. */
  const imageDir = (sc, e) => e.from ?? sc.id;
  // Passes (web/scenes/README.md, "Passes and tables"): a built-in scene may list `passes`, drawn in order
  // each into a texture of its own before the scene's own `frag`, which still draws the picture last. A table pass,
  // { id, size: [w, h], frag, once: true } or { ..., when: ["blue", "haze", "agents4[4]"] }, is drawn at its fixed
  // size into RGBA16F (linear, clamped) on the first frame after a load or reset, and a `when` table again when the
  // value of a uniform it names changes (exactly), or a table it reads was rebuilt; at most one such rebuild a frame
  // (tableBuilds). Every pass gets the same header and the same values as the scene's own, plus u_passRes (the size of
  // the target it draws into) and, for each pass listed before it that its source reads, pass<Id>(uv),
  // pass<Id>Fetch(ivec2), pass<Id>Size() and pass<Id>Cubic(uv). A layer pass, { id, scale: 1 | 0.5 | 0.333 | 0.25,
  // frag, history: true, maxSize: [w, h] }, is drawn on every frame at that fraction of the scene's buffer each way, no
  // larger than maxSize (layerSize: both sides by one factor, so it keeps the buffer's shape); with history it also
  // reads its own last output, pass<Id>Prev(uv), and every pass gets the values that frame was drawn with (u_<name>Prev),
  // u_reset (1 when there is no history) and u_frame (frames since the reset). A timed table, { id, size, frag,
  // every: seconds } (with `when` too if it wants), keeps two builds, pass<Id> for an instant behind the scene's time and
  // pass<Id>Next for one ahead, with u_pass<Id>Mix to blend them (0 at the first's instant, 1 at the second's); its own
  // pass gets u_passAhead, the scene seconds from now to the instant it is building for (timedStep).
  // A scene with passes is numbered per pass, may not also be a coarse-field or feedback scene, and is drawn without
  // host jitter on every frame (noTemporal, no adaptiveDraw).
  const MAX_PASSES = 8;
  const MAX_TABLE = [4096, 2048];
  const PASS_ID = /^[a-z][A-Za-z0-9]{0,31}$/;
  const PASS_KEYS = ["id", "size", "frag", "once", "when", "every", "scale", "history", "maxSize"];
  const LAYER_SCALES = [1, 0.5, 0.333, 0.25];
  // A timed table's interval, in scene seconds; at most this many builds a wall second however fast time goes.
  const MIN_EVERY = 0.05, MAX_EVERY = 31536000, MAX_BUILDS_A_SECOND = 15;
  const MAX_SETTLE = 8;
  /** A layer's size for a scene buffer w by h: its scale of each side, then, with a pixel cap (maxSize: [w, h]), both
   * sides shrunk by the one factor that fits it (the layer keeps the buffer's shape), at least 1. */
  function layerSize(w, h, scale, max) {
    const sw = Math.max(1, Math.round(w * scale)), sh = Math.max(1, Math.round(h * scale));
    const k = max ? Math.min(1, max[0] / sw, max[1] / sh) : 1;
    return k < 1 ? [Math.max(1, Math.round(sw * k)), Math.max(1, Math.round(sh * k))] : [sw, sh];
  }
  const PALETTE_ROLES = ["ground", "raised", "blue", "link", "cyan", "orange"];
  /** The name a pass's output goes by in GLSL: pass<Id>, its id with a capital first letter. */
  const passName = (id) => `pass${id[0].toUpperCase()}${id.slice(1)}`;
  /** Whether `src` reads the pass with this id (calls one of its helpers). */
  const readsPass = (src, id) => new RegExp(`\\b${passName(id)}(?:Next)?(?:Fetch|Size|Cubic)?\\s*\\(`).test(src);
  /** Whether `src` reads the previous output of the pass with this id. */
  const readsPrev = (src, id) => new RegExp(`\\b${passName(id)}Prev\\s*\\(`).test(src);
  /** Why a scene's passes can't be used, or "" when they can (or it has none). */
  function passesProblem(sc) {
    if (sc?.passes === undefined) return "";
    const list = sc.passes;
    if (!Array.isArray(list) || !list.length) return "passes must be a list of { id, size, frag, once | when }";
    if (list.length > MAX_PASSES) return `passes: at most ${MAX_PASSES}`;
    if (sc.coarse) return "passes: a scene with passes can't also have coarse fields";
    if (sc.feedback) return "passes: a scene with passes can't also be a feedback scene";
    const keys = new Set((sc.params ?? []).map((p) => p?.key));
    const slots = Number(sc.agents?.slots) || 0;
    const seen = new Set();
    for (const p of list) {
      if (!p || typeof p !== "object" || Array.isArray(p)) return "passes: each pass is { id, size, frag, once | when }";
      const id = p.id;
      if (typeof id !== "string" || !PASS_ID.test(id) || id === "coarse") return `passes: ${JSON.stringify(id)} is not an id of letters and digits starting with a lower-case letter`;
      const at = `passes: ${id}`;
      if (seen.has(id)) return `${at} is listed twice`;
      seen.add(id);
      const other = Object.keys(p).find((k) => !PASS_KEYS.includes(k));
      if (other !== undefined) return `${at}: ${JSON.stringify(other)} is not a pass's key`;
      if (typeof p.frag !== "string" || !p.frag) return `${at}: frag must be its GLSL`;
      if (p.scale !== undefined) {
        if (!LAYER_SCALES.includes(p.scale)) return `${at}: scale must be one of ${LAYER_SCALES.join(", ")}`;
        if (p.size !== undefined || p.once !== undefined || p.when !== undefined || p.every !== undefined) return `${at}: a layer (scale) has no size, once, when or every`;
        if (p.history !== undefined && p.history !== true) return `${at}: history must be true`;
        const m = p.maxSize;
        if (m !== undefined && !(Array.isArray(m) && m.length === 2 && m.every((n) => Number.isInteger(n) && n >= 1 && n <= 16384))) {
          return `${at}: maxSize must be [w, h], whole numbers up to 16384`;
        }
        continue;
      }
      if (p.history !== undefined || p.maxSize !== undefined) return `${at}: history and maxSize are for a layer (scale)`;
      const s = p.size;
      if (!Array.isArray(s) || s.length !== 2 || !s.every((n) => Number.isInteger(n) && n >= 1) || s[0] > MAX_TABLE[0] || s[1] > MAX_TABLE[1]) {
        return `${at}: size must be [w, h], whole numbers up to ${MAX_TABLE[0]} by ${MAX_TABLE[1]}`;
      }
      if ((p.once === undefined) === (p.when === undefined && p.every === undefined)) return `${at}: a table is built once: true, or when: [names] and/or every: seconds`;
      if (p.every !== undefined && !(typeof p.every === "number" && Number.isFinite(p.every) && p.every >= MIN_EVERY && p.every <= MAX_EVERY)) {
        return `${at}: every must be scene seconds from ${MIN_EVERY} to ${MAX_EVERY}`;
      }
      if (p.once !== undefined && p.once !== true) return `${at}: once must be true`;
      if (p.when !== undefined) {
        if (!Array.isArray(p.when) || !p.when.length) return `${at}: when must list the uniforms it is rebuilt for`;
        for (const n of p.when) {
          const slot = typeof n === "string" ? /^agents4\[(\d+)\]$/.exec(n) : null;
          const ok = typeof n === "string" && (keys.has(n) || PALETTE_ROLES.includes(n) || (slot && Number(slot[1]) < slots));
          if (!ok) return `${at}: when: ${JSON.stringify(n)} is not one of its params, a palette color or agents4[i] of its brain`;
        }
      }
    }
    // A pass reads only the passes before it, and a table no layer (a table is built seldom; a layer moves every frame).
    for (let i = 0; i < list.length; i++) {
      const later = list.slice(i).find((q) => readsPass(list[i].frag, q.id));
      if (later) return `passes: ${list[i].id} reads ${passName(later.id)}, which isn't drawn before it`;
      const layer = list[i].scale === undefined && list.slice(0, i).find((q) => q.scale !== undefined && readsPass(list[i].frag, q.id));
      if (layer) return `passes: the table ${list[i].id} reads the layer ${layer.id}; a table reads only tables`;
      const timed = list[i].scale === undefined && list.slice(0, i).find((q) => q.every !== undefined && readsPass(list[i].frag, q.id));
      if (timed) return `passes: the table ${list[i].id} reads the timed table ${timed.id}; only layers and the scene's own pass read one`;
      // Prev only in a history layer's own pass.
      const prev = list.find((q) => readsPrev(list[i].frag, q.id) && !(q.id === list[i].id && q.history === true));
      if (prev) return `passes: ${list[i].id} reads ${passName(prev.id)}Prev; only a history layer reads its own`;
    }
    if (list.some((q) => readsPrev(String(sc.frag ?? ""), q.id))) return "passes: the scene's own pass can't read a pass's Prev";
    if (sc.settle !== undefined && !(Number.isInteger(sc.settle) && sc.settle >= 1 && sc.settle <= MAX_SETTLE)) return `settle must be a whole number from 1 to ${MAX_SETTLE}`;
    for (const k of keys) if (typeof k === "string" && (/^pass[A-Z]/.test(k) || /Prev$/.test(k))) return `param key "${k}" clashes with the host's pass names; rename it`;
    return "";
  }
  /** The scene's passes in draw order, none when they can't be used: a table as { id, kind: "table", size, frag, once,
   * when }, a layer as { id, kind: "layer", scale, history, frag }. */
  const passes = (sc) => (Array.isArray(sc?.passes) && sc.passes.length && !passesProblem(sc)
    ? sc.passes.map((p) => (p.scale !== undefined
      ? { id: p.id, kind: "layer", scale: p.scale, history: p.history === true, maxSize: p.maxSize ? [p.maxSize[0], p.maxSize[1]] : null, frag: p.frag }
      : { id: p.id, kind: "table", size: [p.size[0], p.size[1]], frag: p.frag, once: p.once === true, when: p.when ? [...p.when] : [], every: p.every ?? 0 }))
    : []);
  /** Whether a scene with passes has a history layer (the Prev values in every pass's header). */
  const hasHistory = (sc) => passes(sc).some((p) => p.history);
  /** How many times a still draws the layers at one instant before the scene's pass (settle, 1 to 8; 1 by default). */
  const settle = (sc) => (passes(sc).length && Number.isInteger(sc.settle) ? sc.settle : 1);
  // Volumes (built-in scenes): volumes: [{ file: "cloud-noise.png", tiles: [16, 8] }], up to two, each a PNG atlas of
  // tiles[0] x tiles[1] slices (left to right, then top to bottom: slice k at column k % tiles[0], row k / tiles[0]) in
  // web/scenes/images/<id>/, read as u_volume<i> (sampler3D: trilinear with mipmaps, repeating on every axis, RGBA8),
  // at most 128 texels a side. Numbered per pass, as images.
  const MAX_VOLUMES = 2, MAX_VOLUME_SIDE = 128;
  /** Why a scene's volumes can't be used, or "". */
  function volumesProblem(sc) {
    if (sc?.volumes === undefined) return "";
    const v = sc.volumes;
    if (!Array.isArray(v) || !v.length) return "volumes must be a list of { file, tiles: [across, down] }";
    if (v.length > MAX_VOLUMES) return `volumes: at most ${MAX_VOLUMES}`;
    for (const e of v) {
      if (!e || typeof e !== "object" || Object.keys(e).some((k) => k !== "file" && k !== "tiles")) return "volumes: each is { file, tiles: [across, down] }";
      if (typeof e.file !== "string" || !IMAGE_NAME.test(e.file)) return `volumes: ${JSON.stringify(e.file)} is not a PNG named in lower-case letters, digits, hyphens and underscores`;
      const t = e.tiles;
      if (!Array.isArray(t) || t.length !== 2 || !t.every((n) => Number.isInteger(n) && n >= 1) || t[0] * t[1] > MAX_VOLUME_SIDE) {
        return `volumes: ${e.file}: tiles must be [across, down], at most ${MAX_VOLUME_SIDE} slices`;
      }
    }
    if (new Set(v.map((e) => e.file)).size !== v.length) return "volumes: a file is named twice";
    return "";
  }
  /** The scene's volumes as { file, tiles }, in order; none when they can't be used. */
  const volumes = (sc) => (Array.isArray(sc?.volumes) && !volumesProblem(sc) ? sc.volumes.map((e) => ({ file: e.file, tiles: [e.tiles[0], e.tiles[1]] })) : []);
  // Tiles (built-in scenes): tiles: [{ id: "color", pack: "earth-color.mmtiles", kind: "rgb", levels: 3,
  // cells: [120, 60], camera: [0, 1, 2, 3] }], up to two sets of streamed tiles (tools/scenes/earth-tiles-lib.mjs has
  // the .mmtiles format). Each tile is a 752x752 slot (720 texels and a 16-texel border); level 0 is the finest, with
  // cells[0] x cells[1] tiles over the globe (equirectangular), each level up half as many each way. kind "rgb" (color)
  // or "height" (16-bit meters + 1000, read with tile<Id>Meters). camera: the brain slots that hold the camera, from
  // which the host chooses the tiles. The pass reads u_tiles<i> (sampler2DArray: the cache, two mips a slot) through
  // u_tilePage, with helpers tile<Id>At, tile<Id>, tile<Id>Cubic. A scene without them gets none of this. Numbered
  // per pass, as images; a missing pack draws nothing (every At reads w 0).
  const MAX_TILE_SETS = 2, TILE_PAYLOAD = 720, TILE_BORDER = 16, TILE_SLOT = TILE_PAYLOAD + 2 * TILE_BORDER, MAX_TILE_LEVELS = 4;
  const TILE_ID = /^[a-z][a-z0-9]*$/, TILE_PACK = /^[a-z0-9][a-z0-9_-]*\.mmtiles$/, TILE_KINDS = ["rgb", "height"];
  /** Why a scene's tiles can't be used, or "". */
  function tilesProblem(sc) {
    if (sc?.tiles === undefined) return "";
    const t = sc.tiles;
    if (!Array.isArray(t) || !t.length) return "tiles must be a list of { id, pack, kind, levels, cells, camera }";
    if (t.length > MAX_TILE_SETS) return `tiles: at most ${MAX_TILE_SETS}`;
    const keys = ["id", "pack", "kind", "levels", "cells", "camera"];
    for (const e of t) {
      if (!e || typeof e !== "object" || Object.keys(e).some((k) => !keys.includes(k))) return "tiles: each is { id, pack, kind, levels, cells, camera }";
      if (typeof e.id !== "string" || !TILE_ID.test(e.id)) return `tiles: id ${JSON.stringify(e.id)} is not a lower-case word`;
      if (typeof e.pack !== "string" || !TILE_PACK.test(e.pack)) return `tiles: ${e.id}: pack ${JSON.stringify(e.pack)} is not an .mmtiles file name`;
      if (!TILE_KINDS.includes(e.kind)) return `tiles: ${e.id}: kind is one of ${TILE_KINDS.join(", ")}`;
      if (!Number.isInteger(e.levels) || e.levels < 1 || e.levels > MAX_TILE_LEVELS) return `tiles: ${e.id}: levels 1 to ${MAX_TILE_LEVELS}`;
      const c = e.cells, top = 2 ** (e.levels - 1);
      if (!Array.isArray(c) || c.length !== 2 || !c.every((n) => Number.isInteger(n) && n >= 1 && n <= 256 && n % top === 0)) {
        return `tiles: ${e.id}: cells is [across, down] at level 0, each 1 to 256 and divisible by ${top}`;
      }
      if (e.camera !== undefined && (!Array.isArray(e.camera) || !e.camera.every((n) => Number.isInteger(n) && n >= 0))) return `tiles: ${e.id}: camera is a list of brain slots`;
    }
    if (new Set(t.map((e) => e.id)).size !== t.length) return "tiles: an id is named twice";
    return "";
  }
  /** The scene's tile sets as { id, pack, kind, levels, cells, camera, row } (row: its first row in the page table). */
  const tiles = (sc) => {
    if (!Array.isArray(sc?.tiles) || tilesProblem(sc)) return [];
    let row = 0;
    return sc.tiles.map((e) => { const r = row; row += e.cells[1]; return { id: e.id, pack: e.pack, kind: e.kind, levels: e.levels, cells: [e.cells[0], e.cells[1]], camera: [...(e.camera ?? [])], row: r }; });
  };
  /** The page table's size [width, height]: two texels a level-0 cell (the tile there and its parent), the sets' rows
   * one under the other. [0, 0] without tiles. */
  const tilePageSize = (sc) => { const t = tiles(sc); return t.length ? [2 * Math.max(...t.map((e) => e.cells[0])), t.reduce((a, e) => a + e.cells[1], 0)] : [0, 0]; };
  const tileName = (id) => id[0].toUpperCase() + id.slice(1);
  /** Whether a pass's source reads a tile set (by its helpers or its sampler). */
  const readsTiles = (src, t, i) => new RegExp(`\\btile${tileName(t.id)}(?:At|Cubic|Meters)?\\b|\\bu_tiles${i}\\b`).test(src);
  /** Whether the scene's textures are numbered per pass (samplers()): more than four images, an entry in object form,
   * passes, volumes or tiles. Every other scene keeps its fixed numbering and its header, byte for byte. */
  const numbered = (sc) => {
    const list = Array.isArray(sc?.images) && !imagesProblem(sc) ? sc.images : [];
    return list.length > LEGACY_IMAGES || list.some((e) => typeof e !== "string") || passes(sc).length > 0 || volumes(sc).length > 0 || tiles(sc).length > 0;
  };
  /** The source of one of the scene's passes: its own (pass undefined), its coarse pass's, or the pass with that id. */
  const passSource = (sc, pass) => String(pass === undefined ? sc?.frag ?? ""
    : pass === "coarse" ? sc?.coarse?.frag ?? "" : passes(sc).find((p) => p.id === pass)?.frag ?? "");
  /** The indices (in `passes`) of the passes one of the scene's passes reads: those before it its source names (the
   * scene's own pass: any of them). */
  function passReads(sc, pass) {
    const ps = passes(sc);
    const before = pass === undefined ? ps.length : ps.findIndex((p) => p.id === pass);
    const src = passSource(sc, pass);
    return ps.slice(0, Math.max(0, before)).map((p, i) => (readsPass(src, p.id) ? i : -1)).filter((i) => i >= 0);
  }
  /** For a scene numbered per pass: the textures one of its passes reads, each with its texture and sampler index,
   * compactly from 0 in a fixed order (its previous frame or coarse fields, then its images in their order, then the
   * passes it reads in theirs). An image counts only where the pass's source names u_image<i>, so a pass pays only for
   * what it reads. Null for any other scene. */
  function samplers(sc, pass) {
    if (!numbered(sc)) return null;
    const names = [];
    if (sc.feedback && pass !== "coarse") names.push("u_prev");
    if (sc.coarse && pass !== "coarse") names.push("u_coarse");
    const src = passSource(sc, pass);
    imageEntries(sc).forEach((_, i) => { if (new RegExp(`\\bu_image${i}\\b`).test(src)) names.push(`u_image${i}`); });
    volumes(sc).forEach((_, i) => { if (new RegExp(`\\bu_volume${i}\\b`).test(src)) names.push(`u_volume${i}`); });
    const tileReads = tiles(sc).map((t, i) => readsTiles(src, t, i));
    tileReads.forEach((r, i) => { if (r) names.push(`u_tiles${i}`); });
    if (tileReads.some(Boolean)) names.push("u_tilePage");
    const ps = passes(sc);
    for (const i of passReads(sc, pass)) {
      names.push(`u_${passName(ps[i].id)}`);
      if (ps[i].every) names.push(`u_${passName(ps[i].id)}Next`);
    }
    const self = ps.find((p) => p.id === pass);
    if (self?.history) names.push(`u_${passName(self.id)}Prev`);
    return Object.fromEntries(names.map((n, i) => [n, i]));
  }
  /** Why a pass of the scene reads more textures than a shader may (MAX_TEXTURES: Metal's samplers, WebGL2's
   * guaranteed units), or "". */
  function texturesProblem(sc) {
    for (const pass of [undefined, ...(sc?.coarse ? ["coarse"] : []), ...passes(sc).map((p) => p.id)]) {
      const n = Object.keys(samplers(sc, pass) ?? {}).length;
      if (n > MAX_TEXTURES) return `${pass ? `its ${pass} pass` : "its pass"} reads ${n} textures; at most ${MAX_TEXTURES}`;
    }
    return "";
  }
  /** Which tables to build this frame, as indices in draw order (MetalRenderer's ScenePasses.builds does the
   * same): every one with no build yet (a load or reset builds them all, whole); otherwise the first `when` table whose
   * named values changed, at most one a frame; then every table that reads a table being built. `tables` is
   * [{ when: bool, reads: [indices] }], `built` and `changed` one bool each. */
  // A layer has no build: tableBuilds is given the tables alone (a table reads only tables).
  function tableBuilds(tables, built, changed) {
    const out = new Set();
    tables.forEach((_, i) => { if (!built[i]) out.add(i); });
    if (!out.size) {
      const i = tables.findIndex((t, k) => t.when && changed[k]);
      if (i >= 0) out.add(i);
    }
    tables.forEach((t, i) => { if (!out.has(i) && t.reads.some((j) => out.has(j))) out.add(i); });
    return [...out].sort((a, b) => a - b);
  }
  /** A timed table's next step (MetalRenderer's ScenePasses.timedStep does the same): `st` its two builds' instants
   * { a, b } in scene seconds (null after a reset), `t` the scene's time now, `rate` scene seconds a wall second, and
   * `recent` how many builds it made in the last wall second (`rate`: the scene seconds moved in the last wall second). Returns the instants to build now ({ cur, next }: null
   * for none) and the state after them. A reset builds both (now and now + every). When time reaches the second, the
   * second becomes the first and one build is made for after it: every seconds on, or further when time runs so fast
   * that would be more than MAX_BUILDS_A_SECOND a wall second. Past that many builds it waits (Mix holds at 1). Time
   * that stands still, or runs back before the first, builds nothing until it moves on or resets. */
  function timedStep(st, t, every, rate, recent) {
    if (!st) return { cur: t, next: t + every, st: { a: t, b: t + every } };
    if (t < st.b || recent >= MAX_BUILDS_A_SECOND) return { cur: null, next: null, st };
    const ahead = Math.max(every, Math.abs(rate) / MAX_BUILDS_A_SECOND);
    const b = Math.max(st.b, t) + ahead;
    return { cur: null, next: b, st: { a: st.b, b } };
  }
  /** How far between a timed table's two builds the scene's time is, 0 to 1. */
  const timedMix = (st, t) => (st && st.b > st.a ? Math.min(1, Math.max(0, (t - st.a) / (st.b - st.a))) : 0);
  // Where the Metal conversion binds each sampler (tools/scenes-to-metal.mjs, sdk/lib/metal.mjs) for a scene with
  // images: numbered per pass, samplers(sc, pass); otherwise texture and sampler 0 its previous frame or its coarse
  // fields, as for every scene, and u_image<i> at 1 + i, whichever of them its shader reads. Scenes without images keep
  // spirv-cross's own numbering (0 for their one texture).
  function samplerBindings(sc, pass) {
    if (numbered(sc)) return samplers(sc, pass);
    const n = images(sc).length;
    if (!n) return null;
    return Object.fromEntries([["u_prev", 0], ["u_coarse", 0], ...Array.from({ length: n }, (_, i) => [`u_image${i}`, 1 + i])]);
  }
  // Host names a built-in scene's param key may not take besides RESERVED (which, with the frozen scene API headers,
  // is the makers' list and stays as it is): the slots and uniforms only built-in scenes get.
  const BUILTIN_RESERVED = [
    ...Array.from({ length: MAX_IMAGES - LEGACY_IMAGES }, (_, i) => `image${LEGACY_IMAGES + i}`),
    "volume0", "volume1", "passRes", "reset", "frame", "tiles0", "tiles1", "tilePage",
  ];
  // A pass's header (scenes with passes only): its target's size, then the read helpers of the passes it reads. The
  // same uniforms in every pass, so one block of values serves them all.
  // With layers it also gets u_reset and u_frame, and with a history layer the values the frame in Prev was drawn with.
  const READ = (n, u, about) => `uniform highp sampler2D ${u};   // ${about}
vec4 ${n}(vec2 uv) { return texture(${u}, uv); }
vec4 ${n}Fetch(ivec2 p) { return texelFetch(${u}, clamp(p, ivec2(0), textureSize(${u}, 0) - 1), 0); }
ivec2 ${n}Size() { return textureSize(${u}, 0); }
vec4 ${n}Cubic(vec2 uv) {
  vec2 size = vec2(textureSize(${u}, 0)), p = uv * size, c = floor(p - 0.5) + 0.5, f = p - c;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2, t0 = (c - 1.0) / size, t3 = (c + 2.0) / size, t12 = (c + w2 / w12) / size;
  vec4 r = texture(${u}, vec2(t12.x, t0.y)) * (w12.x * w0.y) + texture(${u}, vec2(t0.x, t12.y)) * (w0.x * w12.y)
         + texture(${u}, t12) * (w12.x * w12.y) + texture(${u}, vec2(t3.x, t12.y)) * (w3.x * w12.y)
         + texture(${u}, vec2(t12.x, t3.y)) * (w12.x * w3.y);
  return r / (w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y);
}
`;
  const PASS_READS = (sc, pass) => {
    const ps = passes(sc);
    const layers = ps.some((p) => p.kind === "layer");
    const prev = hasHistory(sc) ? `
// History (a layer with history: true): the values the frame now in its Prev was drawn with. Reproject with your own
// camera function on them; u_resPrev differs from u_res across an Auto detail step.
${sc.agents ? `uniform vec4 u_agents4Prev[${sc.agents.slots}];\n` : ""}uniform float u_phasePrev;
uniform float u_timePrev;
uniform vec2 u_resPrev;
${(sc.params ?? []).map((p) => `uniform float u_${p.key}Prev;` + (p.drift !== undefined ? `\nuniform float u_${p.key}DriftPrev;` : "")).join("\n")}
` : "";
    const self = ps.find((p) => p.id === pass);
    const timed = ps.filter((p) => p.every);
    const mixes = timed.length ? `uniform float u_passAhead;   // in a timed table's own pass: scene seconds from now to the instant it is building for
${timed.map((p) => `uniform float u_${passName(p.id)}Mix;   // ${p.id}: 0 at pass${passName(p.id).slice(4)}'s instant, 1 at its Next's`).join("\n")}
` : "";
    return `
// Passes (passes: [...]): u_passRes is the size in texels of the target this pass draws into (u_res stays the scene's
// own buffer). Each pass this one reads: pass<Id>(uv) bilinear and clamped, pass<Id>Fetch(texel), pass<Id>Size(),
// pass<Id>Cubic(uv) (Catmull-Rom in 5 reads, for a clean upsample).
uniform vec2 u_passRes;
${layers ? `uniform float u_reset;     // 1 when there is no history (a cut, a resize, a gap, a still's first settle frame)
uniform float u_frame;     // frames since the reset, for sample sequences only: never move anything by it
` : ""}${mixes}${prev}${passReads(sc, pass).map((i) => READ(passName(ps[i].id), `u_${passName(ps[i].id)}`,
      ps[i].kind === "table" ? `${ps[i].id}, ${ps[i].size[0]}x${ps[i].size[1]}` : `${ps[i].id}, ${ps[i].scale} of the buffer`) +
      (ps[i].every ? READ(`${passName(ps[i].id)}Next`, `u_${passName(ps[i].id)}Next`, `${ps[i].id}'s next build`) : "")).join("")}${
      self?.history ? `// This layer's own last output (black while u_reset is 1).
${READ(`${passName(self.id)}Prev`, `u_${passName(self.id)}Prev`, `${self.id}'s previous frame`)}` : ""}`;
  };
  const IMAGES = (n) => `
// The scene's own images (images: [...], in order), linear with mipmaps, clamped to their edges.
${Array.from({ length: n }, (_, i) => `uniform highp sampler2D u_image${i};`).join("\n")}
`;
  // A scene numbered per pass declares only the images the pass reads.
  // A scene with volumes declares the ones the pass reads.
  const VOLUMES_READ = (sc, pass) => {
    const read = volumes(sc).map((e, i) => [e, i]).filter(([, i]) => `u_volume${i}` in samplers(sc, pass));
    return read.length ? `
// The scene's volumes this pass reads (volumes: [...]), trilinear with mipmaps, repeating on every axis.
${read.map(([e, i]) => `uniform highp sampler3D u_volume${i};   // ${e.file}, ${e.tiles[0] * e.tiles[1]} slices`).join("\n")}
` : "";
  };
  const IMAGES_READ = (sc, pass) => {
    const read = imageEntries(sc).map((e, i) => [e, i]).filter(([, i]) => `u_image${i}` in samplers(sc, pass));
    return read.length ? `
// The scene's own images this pass reads (images: [...], u_image<i> the i-th), linear with mipmaps.
${read.map(([e, i]) => `uniform highp sampler2D u_image${i};   // ${e.file}, ${e.wrap}`).join("\n")}
` : "";
  };
  // A scene with tiles declares the sets the pass reads, the page table and their helpers (tilesProblem, above).
  const TILES_READ = (sc, pass) => {
    const s = samplers(sc, pass), read = tiles(sc).map((t, i) => [t, i]).filter(([, i]) => `u_tiles${i}` in s);
    if (!read.length) return "";
    const [pw, ph] = tilePageSize(sc), S = TILE_SLOT, B = TILE_BORDER, P = TILE_PAYLOAD;
    const set = ([t, i]) => {
      const N = tileName(t.id), cells = `ivec2(${t.cells[0]}, ${t.cells[1]})`;
      return `
// ${t.id}: tile${N}At(uv) is x the slot, y the level, z the fade-in (0 to 1), w 1 where a tile covers uv (0: none, draw
// the base map). tile${N}(uv, lod0) reads it, faded in over its parent; lod0 is the level of detail in level-0 texels,
// held to the tile's own level and its two mips. tile${N}Cubic(uv) reads it magnified (a cubic B-spline, mip 0).
vec4 tile${N}At(vec2 uv) { return mmTilePage(uv, ${t.row}, ${cells}, 0); }
vec4 mmTile${N}Read(vec4 a, vec2 uv, float lod0) {
  return textureLod(u_tiles${i}, vec3(mmTileSt(uv, a.y, ${cells}), a.x), clamp(lod0 - a.y, 0.0, 2.0));
}
vec4 mmTile${N}Cubic(vec4 a, vec2 uv) {
  vec2 p = mmTileSt(uv, a.y, ${cells}) * ${S}.0 - 0.5, i = floor(p), f = p - i, f2 = f * f, f3 = f2 * f;
  vec2 w0 = (-f3 + 3.0 * f2 - 3.0 * f + 1.0) / 6.0, w1 = (3.0 * f3 - 6.0 * f2 + 4.0) / 6.0;
  vec2 w2 = (-3.0 * f3 + 3.0 * f2 + 3.0 * f + 1.0) / 6.0, w3 = f3 / 6.0, g0 = w0 + w1, g1 = w2 + w3;
  vec2 h0 = (i - 0.5 + w1 / g0) / ${S}.0, h1 = (i + 1.5 + w3 / g1) / ${S}.0;
  return g0.y * (g0.x * textureLod(u_tiles${i}, vec3(h0, a.x), 0.0) + g1.x * textureLod(u_tiles${i}, vec3(h1.x, h0.y, a.x), 0.0)) +
    g1.y * (g0.x * textureLod(u_tiles${i}, vec3(h0.x, h1.y, a.x), 0.0) + g1.x * textureLod(u_tiles${i}, vec3(h1, a.x), 0.0));
}
vec4 tile${N}(vec2 uv, float lod0) {
  vec4 a = tile${N}At(uv);
  if (a.w < 0.5) return vec4(0.0);
  vec4 c = mmTile${N}Read(a, uv, lod0);
  if (a.z < 1.0) {
    vec4 p = mmTilePage(uv, ${t.row}, ${cells}, 1);
    if (p.w > 0.5) c = mix(mmTile${N}Read(p, uv, lod0), c, a.z);
  }
  return c;
}
vec4 tile${N}Cubic(vec2 uv) {
  vec4 a = tile${N}At(uv);
  if (a.w < 0.5) return vec4(0.0);
  vec4 c = mmTile${N}Cubic(a, uv);
  if (a.z < 1.0) {
    vec4 p = mmTilePage(uv, ${t.row}, ${cells}, 1);
    if (p.w > 0.5) c = mix(mmTile${N}Cubic(p, uv), c, a.z);
  }
  return c;
}
${t.kind === "height" ? `// A height texel in meters (16-bit code, meters + 1000).
float tile${N}Meters(vec4 texel) { return texel.r * 65535.0 - 1000.0; }
` : ""}`;
    };
    return `
// The scene's streamed tiles this pass reads (tiles: [...]): land tiles in caches of ${S}x${S} slots (array textures,
// two mips a slot: ${P} texels and a ${B}-texel border), found through one page table, u_tilePage (${pw}x${ph}, RGBA8: two
// texels a level-0 cell, the tile resident there and its parent; R + 256 x G's low nibble the slot, G's high nibble
// the level, B the fade-in, A 255 when present). uv is equirectangular: u 0 at 180° W, v 0 at 90° N.
${read.map(([t, i]) => `uniform highp sampler2DArray u_tiles${i};   // ${t.id}: ${t.pack}, ${t.kind}, ${t.levels} levels, ${t.cells[0]}x${t.cells[1]} at level 0`).join("\n")}
uniform highp sampler2D u_tilePage;
vec4 mmTilePage(vec2 uv, int row0, ivec2 cells, int k) {
  ivec2 c = clamp(ivec2(floor(vec2(fract(uv.x), uv.y) * vec2(cells))), ivec2(0), cells - ivec2(1));
  vec4 e = floor(texelFetch(u_tilePage, ivec2(2 * c.x + k, row0 + c.y), 0) * 255.0 + 0.5);
  float hi = floor(e.g / 16.0);
  return vec4(e.r + 256.0 * (e.g - 16.0 * hi), hi, e.b / 255.0, e.a > 127.0 ? 1.0 : 0.0);
}
// Where uv falls in a level's tile, in the slot's texture coordinates (inside its border).
vec2 mmTileSt(vec2 uv, float level, ivec2 cells) {
  return (${B}.0 + fract(vec2(fract(uv.x), uv.y) * vec2(cells) / exp2(level)) * ${P}.0) / ${S}.0;
}
${read.map(set).join("")}`;
  };
  const AUDIO = `
// Music: all 0 when there is no sound (u_audio fades to 0), so a scene stays itself in silence.
uniform float u_level;     // loudness, 0 to 1, levelled so quiet and loud music both fill the range
uniform float u_bass;      // 0 to 1, about 30 to 150 Hz
uniform float u_mid;       // 0 to 1, about 150 Hz to 2 kHz
uniform float u_treble;    // 0 to 1, about 2 to 16 kHz
uniform float u_beat;      // 1 on a beat, falling to 0 over about 0.3 s
uniform float u_beats;     // beats counted so far (whole numbers), for alternating or stepping on the beat
uniform float u_centroid;  // brightness of the sound, 0 dark to 1 bright
uniform float u_audio;     // 1 while music is playing, easing to 0 in silence
uniform vec2 u_tone;       // the music's tonal centre on the circle of fifths, as (cos, sin), smoothed over seconds
uniform vec4 u_spectrum4[16];
uniform vec4 u_wave4[128];
uniform vec4 u_chroma4[3];
// The spectrum in 64 bands, x 0 (bass) to 1 (treble), interpolated; 0 to 1.
float audioSpectrum(float x) {
  float f = clamp(x, 0.0, 1.0) * 63.0;
  int i = int(f);
  int j = min(i + 1, 63);
  return mix(u_spectrum4[i / 4][i % 4], u_spectrum4[j / 4][j % 4], fract(f));
}
// The waveform, 512 points across x 0 to 1 (32 ms of sound, triggered so it holds still), interpolated; -1 to 1.
float audioWave(float x) {
  float f = clamp(x, 0.0, 1.0) * 511.0;
  int i = int(f);
  int j = min(i + 1, 511);
  return mix(u_wave4[i / 4][i % 4], u_wave4[j / 4][j % 4], fract(f));
}
// How present each pitch class is, k 0 (C) to 11 (B); 0 to 1.
float audioChroma(int k) {
  int i = clamp(k, 0, 11);
  return u_chroma4[i / 4][i % 4];
}
`;
  const GRID = `
// The music's grid and stems, where the host can follow them: all 0 until it can, so blend by u_lock, never switch on it.
uniform vec4 u_grid;       // x beat phase (0 on a beat, rising to 1 at the next), y beat in the bar (0 = bar 1),
                           // z beats per bar (0 unknown), w tempo in beats a minute (0 unknown)
uniform float u_bars;      // bars counted so far (whole numbers), as u_beats counts beats
uniform float u_downbeat;  // 1 on bar 1 as it lands, falling to 0 over about 0.3 s; scaled by u_lock.x
uniform float u_gridBeat;  // 1 on each beat of the grid as it lands, falling to 0 over about 0.3 s; scaled by u_lock.x
uniform vec4 u_stems;      // how present vocals, drums, bass and other instruments are, 0 to 1, eased over seconds
uniform vec4 u_lock;       // how far to trust them, 0 to 1: x the grid, y the stems (z and w are 0)
`;
  const STEREO = `
// Stereo scenes only: the left and right channels' waveforms, on the same trigger and scale as audioWave, and all
// three traces as they were the frame before (for blurring the beam's motion between frames).
uniform vec4 u_waveL4[128];
uniform vec4 u_waveR4[128];
uniform vec4 u_wavePrev4[128];
uniform vec4 u_waveLPrev4[128];
uniform vec4 u_waveRPrev4[128];
float audioWaveL(float x) {
  float f = clamp(x, 0.0, 1.0) * 511.0;
  int i = int(f);
  int j = min(i + 1, 511);
  return mix(u_waveL4[i / 4][i % 4], u_waveL4[j / 4][j % 4], fract(f));
}
float audioWaveR(float x) {
  float f = clamp(x, 0.0, 1.0) * 511.0;
  int i = int(f);
  int j = min(i + 1, 511);
  return mix(u_waveR4[i / 4][i % 4], u_waveR4[j / 4][j % 4], fract(f));
}
`;
  const FEEDBACK = `
// The scene's own previous frame (feedback scenes only), uv 0 to 1 as gl_FragCoord.xy / u_res.
uniform sampler2D u_prev;
vec3 prevFrame(vec2 uv) { return texture(u_prev, uv).rgb; }
`;
  // Scenes with a brain (agents) only: what its write() left, as vec4s.
  const AGENTS = (n) => `
uniform vec4 u_agents4[${n}];
`;
  // Coarse-field scenes only (coarse: { every, frag }): what is smooth over many pixels (a noise field, a height) is
  // worked out by coarse.frag once every few buffer pixels each way, in a pass of its own before the scene's, and read
  // back at full size. `every` is the spacing at 2160 rows (2 to 16, 4 by default); a smaller buffer takes
  // proportionally fewer pixels between samples, so they sit as densely on the picture, but at least 2, so the pass
  // still costs a quarter as much when Auto detail halves the buffer's sides.
  const coarseEvery = (sc) => Math.min(16, Math.max(2, Math.round(Number(sc.coarse?.every) || 4)));
  const coarseStep = (every, h) => Math.min(16, Math.max(2, Math.round((every * h) / 2160)));
  // The coarse pass's size for a buffer w by h at that step: a sample every `step` pixels from the first pixel's
  // centre, with one more before and two after, so the scene's pass can interpolate right up to its edges.
  const coarseSize = (w, h, step) => [Math.floor((Math.max(1, w) - 1) / step) + 4, Math.floor((Math.max(1, h) - 1) / step) + 4];
  const COARSE_READ = `
// Coarse fields: the four values coarse.frag left, at buffer position at (as gl_FragCoord.xy), interpolated
// bicubically (Catmull-Rom: through every sample, with smooth slopes, so dFdx and dFdy of them stay smooth too).
uniform float u_coarseEvery;   // buffer pixels between samples this frame
uniform highp sampler2D u_coarse;
vec4 coarseField(vec2 at) {
  vec2 u = (at - 0.5) / u_coarseEvery + 1.0;
  vec2 c = floor(u), t = u - c, t2 = t * t, t3 = t2 * t;
  vec4 wx = vec4(-0.5 * t3.x + t2.x - 0.5 * t.x, 1.5 * t3.x - 2.5 * t2.x + 1.0, -1.5 * t3.x + 2.0 * t2.x + 0.5 * t.x, 0.5 * t3.x - 0.5 * t2.x);
  vec4 wy = vec4(-0.5 * t3.y + t2.y - 0.5 * t.y, 1.5 * t3.y - 2.5 * t2.y + 1.0, -1.5 * t3.y + 2.0 * t2.y + 0.5 * t.y, 0.5 * t3.y - 0.5 * t2.y);
  ivec2 top = textureSize(u_coarse, 0) - 1;
  ivec4 xs = clamp(ivec4(int(c.x)) + ivec4(-1, 0, 1, 2), 0, top.x);
  ivec4 ys = clamp(ivec4(int(c.y)) + ivec4(-1, 0, 1, 2), 0, top.y);
  vec4 s = vec4(0.0);
  for (int j = 0; j < 4; j++) {
    s += wy[j] * (wx.x * texelFetch(u_coarse, ivec2(xs.x, ys[j]), 0) + wx.y * texelFetch(u_coarse, ivec2(xs.y, ys[j]), 0)
                + wx.z * texelFetch(u_coarse, ivec2(xs.z, ys[j]), 0) + wx.w * texelFetch(u_coarse, ivec2(xs.w, ys[j]), 0));
  }
  return s;
}
`;
  const COARSE_PASS = `
// The coarse pass: this sample stands for the buffer pixel coarsePixel() (its centre, as gl_FragCoord.xy is there),
// one every u_coarseEvery pixels each way. Write the four values the scene's pass reads with coarseField to outColor.
uniform float u_coarseEvery;   // buffer pixels between samples this frame
vec2 coarsePixel() { return (floor(gl_FragCoord.xy) - 1.0) * u_coarseEvery + 0.5; }
`;
  // A param's own clock (built-in scenes only; web/scenes/README.md, "A param's own clock"): a slider with
  // drift: [[v0, t0], [v1, t1], ...] (values ascending, at least 2 knots, |t| at most MAX_TURNS) also reaches the
  // shader as u_<key>Drift, a number in [0, 1) the host moves on by turns(drift, value) turns a loop as the scene's time
  // passes, beside the phase, so a change of value changes how fast it goes, never where it is. turns() is piecewise
  // linear between the knots, held past the ends, and exactly t on a knot; whole at the param's default, so there the
  // clock is the phase itself and the loop has no seam. Every host keeps it with this arithmetic (the Mac app's
  // SceneDrift in SceneLibrary.swift too).
  const MAX_TURNS = 64;
  // Where a clock with no history meets the phase (ThemeStills.phase): a still drawn there holds still at any value.
  const DRIFT_PIVOT = 0.25;
  /** Turns a loop at value v of a drift table. */
  function turns(table, v) {
    const n = table.length;
    if (!(v > table[0][0])) return table[0][1];
    if (v >= table[n - 1][0]) return table[n - 1][1];
    for (let i = 0; i < n - 1; i++) {
      const [v0, t0] = table[i], [v1, t1] = table[i + 1];
      if (v < v1) return t0 + (t1 - t0) * (v - v0) / (v1 - v0);
    }
    return table[n - 1][1];
  }
  /** y as a turn, 0 to 1 (1 itself taken as 0). */
  const wrapTurn = (y) => { const w = y - Math.floor(y); return w >= 1 ? 0 : w; };
  /** A clock with no history at phase: the phase itself where the rate is 1, otherwise turned about DRIFT_PIVOT. */
  function closedDrift(table, v, phase) {
    const t = turns(table, v);
    return t === 1 ? phase : wrapTurn(DRIFT_PIVOT + t * (phase - DRIFT_PIVOT));
  }
  /** The keys of a scene's params with a clock, in order. */
  const driftKeys = (sc) => (sc?.params ?? []).filter((p) => p?.drift !== undefined).map((p) => p.key);
  /** Why a scene's drift tables can't be used, or "" when they can (or it has none). */
  function driftProblem(sc) {
    const keys = new Set((sc?.params ?? []).map((p) => p?.key));
    for (const p of sc?.params ?? []) {
      if (p?.drift === undefined) continue;
      const t = p.drift, at = `param ${p.key}: drift`;
      if (p.options !== undefined) return `${at} is for sliders, not menus`;
      if (!Array.isArray(t) || t.length < 2) return `${at} needs at least 2 knots, [[value, turns], ...]`;
      for (let i = 0; i < t.length; i++) {
        const k = t[i];
        if (!Array.isArray(k) || k.length !== 2 || !k.every((x) => typeof x === "number" && Number.isFinite(x))) return `${at}: knot ${i} is not [value, turns]`;
        if (Math.abs(k[1]) > MAX_TURNS) return `${at}: knot ${i} turns more than ${MAX_TURNS} times a loop`;
        if (i > 0 && !(k[0] > t[i - 1][0])) return `${at}: the knots' values must ascend`;
      }
      const d = Number(p.default ?? 0), at0 = turns(t, d);
      if (!Number.isInteger(at0)) return `${at}: ${at0} turns a loop at its default ${d}, not a whole number, so the loop would seam`;
      if (keys.has(`${p.key}Drift`)) return `param key "${p.key}Drift" clashes with the host's u_${p.key}Drift; rename it`;
    }
    return "";
  }
  // The header for a scene's own pass, or with pass "coarse" for its coarse pass, or with a pass's id for that pass
  // (the same uniforms, so one block of values serves them all; no previous frame there).
  function header(sc, pass) {
    // A menu marked crossfade also gets each option's share of the picture (in the order of its options, up to 8),
    // all 0 while the value set shows alone, so the shader can blend the looks instead of jumping.
    // A slider with a drift table also gets its own clock (turns(), above).
    const params = (sc.params ?? [])
      .map((p) => `uniform float u_${p.key};` + (p.crossfade ? `\nuniform vec4 u_${p.key}Mix[2];` : "") + (p.drift !== undefined ? `\nuniform float u_${p.key}Drift;` : ""))
      .join("\n");
    return `uniform vec2 u_res;
uniform float u_scale;
uniform float u_phase;
uniform float u_time;
uniform float u_dt;        // scene seconds since the last frame (speed, music and the battery glide included; 0 when still)
${SHADER_SWITCHES[sc.id] ? "uniform float u_hostSwitch; // the scene's shader switch (SHADER_SWITCHES): 1 on, 0 off\n" : ""}uniform vec3 u_ground, u_raised, u_blue, u_link, u_cyan, u_orange;
${AUDIO}${GRID}${sc.stereo ? STEREO : ""}${sc.feedback && pass !== "coarse" ? FEEDBACK : ""}${sc.agents ? AGENTS(sc.agents.slots) : ""}${
      sc.coarse ? (pass === "coarse" ? COARSE_PASS : COARSE_READ) : ""}${numbered(sc) ? IMAGES_READ(sc, pass) + VOLUMES_READ(sc, pass) + TILES_READ(sc, pass) : images(sc).length ? IMAGES(images(sc).length) : ""}${params}${
      passes(sc).length ? PASS_READS(sc, pass) : ""}
#line 1
`;
  }
  // Motion blur's weights, as the Mac app has them (MotionBlur.weights in MetalRenderer.swift): the scene
  // between frames drawn at times `due` (seconds, ascending) taken as moving straight from one to the next by time,
  // held at the first before it and the last after it, and each frame's share of that averaged over a to b. They add
  // up to 1, and depend only on the times, so an exposure blurs as much whatever the frame rate.
  function motionBlurWeights(due, a, b) {
    const n = due.length;
    const w = new Array(n).fill(0);
    if (!n) return w;
    if (!(b > a)) {
      if (a <= due[0] || n === 1) { w[0] = 1; return w; }
      for (let k = 0; k < n - 1; k++) {
        if (a < due[k + 1]) {
          const u = (a - due[k]) / Math.max(1e-12, due[k + 1] - due[k]);
          w[k] = 1 - u; w[k + 1] = u;
          return w;
        }
      }
      w[n - 1] = 1;
      return w;
    }
    if (a < due[0]) w[0] += Math.min(b, due[0]) - a;
    for (let k = 0; k < n - 1; k++) {
      const s = Math.max(a, due[k]), e = Math.min(b, due[k + 1]);
      if (!(e > s)) continue;
      const mid = ((s + e) / 2 - due[k]) / Math.max(1e-12, due[k + 1] - due[k]);
      w[k] += (e - s) * (1 - mid);
      w[k + 1] += (e - s) * mid;
    }
    if (b > due[n - 1]) w[n - 1] += b - Math.max(a, due[n - 1]);
    return w.map((x) => x / (b - a));
  }
  g.AMBIENT_HOST = {
    RESERVED, SHADER_SWITCHES, header, coarseEvery, coarseStep, coarseSize, motionBlurWeights, MAX_IMAGES, images, imagesProblem, samplerBindings,
    LEGACY_IMAGES, MAX_TEXTURES, IMAGE_WRAPS, BUILTIN_RESERVED, imageEntry, imageEntries, imageDir, numbered, samplers, texturesProblem,
    MAX_PASSES, MAX_TABLE, passName, passesProblem, passes, passReads, tableBuilds, LAYER_SCALES, MAX_SETTLE, layerSize, hasHistory, settle,
    MIN_EVERY, MAX_EVERY, MAX_BUILDS_A_SECOND, timedStep, timedMix, MAX_VOLUMES, MAX_VOLUME_SIDE, volumesProblem, volumes,
    MAX_TURNS, DRIFT_PIVOT, turns, wrapTurn, closedDrift, driftKeys, driftProblem,
    MAX_TILE_SETS, TILE_PAYLOAD, TILE_BORDER, TILE_SLOT, MAX_TILE_LEVELS, tilesProblem, tiles, tilePageSize, tileName,
  };
})(typeof window !== "undefined" ? window : globalThis);
