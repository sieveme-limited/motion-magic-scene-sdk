// The host header of scene API 2: scene API 1's header (web/scene-api-1.js) with the music's grid and stems (portal-63,
// fixed 2026-10-27). The app makes an added scene's header from its API's copy (SceneLibrary.packageHeader), so a later
// change to web/host.js for the built-in scenes never leaves an added scene's Metal version out of date. Never edit it:
// a header change for added scenes is a new API version, in a new file. The SDK packs with the same file
// (sdk/vendor/scene-api-2.js).
(function (g) {
  const RESERVED = [
    "res", "scale", "phase", "time", "dt", "ground", "raised", "blue", "link", "cyan", "orange", "field", "grain", "prev",
    "level", "bass", "mid", "treble", "beat", "beats", "centroid", "audio", "tone", "spectrum4", "wave4", "chroma4",
    "waveL4", "waveR4", "wavePrev4", "waveLPrev4", "waveRPrev4", "grid", "bars", "downbeat", "gridBeat", "stems", "lock",
  ];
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
  function header(sc) {
    // A menu marked crossfade also gets each option's share of the picture (in the order of its options, up to 8),
    // all 0 while the value set shows alone, so the shader can blend the looks instead of jumping.
    const params = (sc.params ?? [])
      .map((p) => `uniform float u_${p.key};` + (p.crossfade ? `\nuniform vec4 u_${p.key}Mix[2];` : ""))
      .join("\n");
    return `uniform vec2 u_res;
uniform float u_scale;
uniform float u_phase;
uniform float u_time;
uniform float u_dt;        // scene seconds since the last frame (speed, music and the battery glide included; 0 when still)
uniform vec3 u_ground, u_raised, u_blue, u_link, u_cyan, u_orange;
${AUDIO}${GRID}${sc.stereo ? STEREO : ""}${sc.feedback ? FEEDBACK : ""}${params}
#line 1
`;
  }
  g.AMBIENT_HOST = { RESERVED, header };
})(typeof window !== "undefined" ? window : globalThis);
