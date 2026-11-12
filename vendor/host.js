// What the host gives every scene's shader: the GLSL header (after the #version and precision lines), and the names a
// param key may not take. Loaded by the pages before runtime.js, and by tools/scenes-to-metal.mjs, so the web preview
// and the Mac app's Metal versions see exactly the same header.
(function (g) {
  const RESERVED = [
    "res", "scale", "phase", "time", "dt", "ground", "raised", "blue", "link", "cyan", "orange", "field", "grain", "prev",
    "level", "bass", "mid", "treble", "beat", "beats", "centroid", "audio", "tone", "spectrum4", "wave4", "chroma4",
    "waveL4", "waveR4", "wavePrev4", "waveLPrev4", "waveRPrev4", "agents4", "coarse", "coarseEvery",
    "image0", "image1", "image2", "image3", "grid", "bars", "downbeat", "gridBeat", "stems", "lock",
  ];
  // Images a built-in scene ships with (images: ["palm.png", ...], kept in web/scenes/images/<id>/): at most four, each
  // a PNG named in lower-case letters, digits, hyphens and underscores. Its shader reads them as u_image0 to u_image3,
  // in that order, filtered (linear, with mipmaps) and clamped to their edges. Built-in scenes only: the app never
  // loads an added scene's images, and an added scene's header (web/scene-api-<n>.js) declares none.
  const MAX_IMAGES = 4;
  const IMAGE_NAME = /^[a-z0-9][a-z0-9_-]*\.png$/;
  /** Why a scene's images can't be used, or "" when they can (or it has none). */
  function imagesProblem(sc) {
    if (sc?.images === undefined) return "";
    if (!Array.isArray(sc.images)) return "images must be a list of PNG file names";
    if (sc.images.length > MAX_IMAGES) return `images: at most ${MAX_IMAGES}`;
    const bad = sc.images.find((f) => typeof f !== "string" || !IMAGE_NAME.test(f));
    if (bad !== undefined) return `images: ${JSON.stringify(bad)} is not a PNG named in lower-case letters, digits, hyphens and underscores`;
    if (new Set(sc.images).size !== sc.images.length) return "images: a file is named twice";
    return "";
  }
  /** The scene's image files, in order; none when they can't be used (imagesProblem says why). */
  const images = (sc) => (Array.isArray(sc?.images) && !imagesProblem(sc) ? sc.images : []);
  // Where the Metal conversion binds each sampler (tools/scenes-to-metal.mjs, sdk/lib/metal.mjs) for a scene with
  // images: texture and sampler 0 its previous frame or its coarse fields, as for every scene, and u_image<i> at 1 + i,
  // whichever of them its shader reads. Scenes without images keep spirv-cross's own numbering (0 for their one texture).
  function samplerBindings(sc) {
    const n = images(sc).length;
    if (!n) return null;
    return Object.fromEntries([["u_prev", 0], ["u_coarse", 0], ...Array.from({ length: n }, (_, i) => [`u_image${i}`, 1 + i])]);
  }
  const IMAGES = (n) => `
// The scene's own images (images: [...], in order), linear with mipmaps, clamped to their edges.
${Array.from({ length: n }, (_, i) => `uniform highp sampler2D u_image${i};`).join("\n")}
`;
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
  // The header for a scene's own pass, or with pass "coarse" for its coarse pass (the same uniforms, so one block of
  // values serves both; no previous frame there).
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
uniform vec3 u_ground, u_raised, u_blue, u_link, u_cyan, u_orange;
${AUDIO}${GRID}${sc.stereo ? STEREO : ""}${sc.feedback && pass !== "coarse" ? FEEDBACK : ""}${sc.agents ? AGENTS(sc.agents.slots) : ""}${
      sc.coarse ? (pass === "coarse" ? COARSE_PASS : COARSE_READ) : ""}${images(sc).length ? IMAGES(images(sc).length) : ""}${params}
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
    RESERVED, header, coarseEvery, coarseStep, coarseSize, motionBlurWeights, MAX_IMAGES, images, imagesProblem, samplerBindings,
    MAX_TURNS, DRIFT_PIVOT, turns, wrapTurn, closedDrift, driftKeys, driftProblem,
  };
})(typeof window !== "undefined" ? window : globalThis);
