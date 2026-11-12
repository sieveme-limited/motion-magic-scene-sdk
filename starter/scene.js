// Starter Scene: soft bands of light drifting across a deep ground, with an orange glow that comes and goes. A small,
// complete scene that passes every check; change it into yours. The contract is in the SDK's docs/scene-api.md.
Ambient.registerScene({
  id: "starter-scene",       // must match scene.json's id
  name: "Starter Scene",     // the menu name
  period: 1800,              // one seamless loop every 30 minutes of scene time
  minDetail: 0.35,           // the lowest fraction of native resolution it still looks right at
  // music: true,            // with capabilities.music in scene.json: marked ♪ and drawn from the music
  tags: ["themeable"],       // any colours may recolour it: the theme selector, Yours, Random and Remix
  // What each palette colour draws, at most two words each: Settings labels the colour pickers with these.
  colourNames: { ground: "Background", raised: "Haze", blue: "Bands", link: "Highlights", orange: "Glow" },
  params: [
    { key: "bands", label: "Bands", min: 1, max: 6, step: 0.1, default: 3 },
    { key: "drift", label: "Drift", min: 0, max: 2, step: 0.01, default: 1 },
    { key: "glow", label: "Orange glow", min: 0, max: 1.5, step: 0.01, default: 0.7 },
  ],
  // At least six themes, sieveme first (the colours the theme selector shows first). It starts in sieveme; to start in
  // another, name it: defaultTheme: "dusk".
  themes: [
    { id: "sieveme", name: "sieveme", palette: { ground: "#0a1428", raised: "#1b325b", blue: "#2d68bb", link: "#5b8fd6", cyan: "#06b6d4", orange: "#f87825" }, params: {} },
    { id: "dusk", name: "Dusk", harmony: "Split complementary: amber against violet and teal", palette: { ground: "#120c24", raised: "#2a1f4d", blue: "#4b3a8f", link: "#8a76d6", cyan: "#5fb3c9", orange: "#f2a13b" }, params: { bands: 2.4 } },
    { id: "kelp", name: "Kelp", harmony: "Complementary: deep teal against coral", palette: { ground: "#04161a", raised: "#0b3a3f", blue: "#16706f", link: "#3fa79c", cyan: "#7fd8c4", orange: "#ff7a59" }, params: { drift: 0.7 } },
    { id: "ember", name: "Ember", harmony: "Monochrome warm: charcoal to ember", palette: { ground: "#140d0b", raised: "#2b1a14", blue: "#57301f", link: "#8a4a2a", cyan: "#c98a5a", orange: "#ff8a2b" }, params: { glow: 1.1 }, look: { grain: 0.2 } },
    { id: "glacier", name: "Glacier", harmony: "Cool split: ice blue with a pale gold", palette: { ground: "#0b1620", raised: "#1d3446", blue: "#3f6f8f", link: "#8cb8d4", cyan: "#cfe8f2", orange: "#e8c46a" }, params: { bands: 4, glow: 0.4 }, look: { brightness: 1.1 } },
    { id: "moss", name: "Moss", harmony: "Triadic: moss green, plum and saffron", palette: { ground: "#0d140c", raised: "#22341d", blue: "#4a6b37", link: "#86a35a", cyan: "#a77ab8", orange: "#f0b23a" }, params: { drift: 1.3 } },
  ],
  frag: `
const float TAU = 6.28318530718;

// The loop as a point going round a circle: anything built from (c, s) closes seamlessly after one period.
vec2 loopCircle(float turns) { float a = TAU * u_phase * turns; return vec2(cos(a), sin(a)); }

// Cheap smooth value noise in 3D (one octave); the third axis carries the loop's circle.
float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1.0, 0.0, 0.0)), f.x), mix(hash(i + vec3(0.0, 1.0, 0.0)), hash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
             mix(mix(hash(i + vec3(0.0, 0.0, 1.0)), hash(i + vec3(1.0, 0.0, 1.0)), f.x), mix(hash(i + vec3(0.0, 1.0, 1.0)), hash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y), f.z);
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_res.y;          // sized by height, so it looks the same at any detail
  vec2 c1 = loopCircle(8.0) * u_drift, c3 = loopCircle(24.0) * 0.35 * u_drift;
  float music = 0.0; // a Music scene draws from the music here (mm-scene new --type music fills it in)

  // Two layers of slow warp, each moving round its own circle (whole turns per period, so the loop closes; about
  // smoke's pace, which is Josh's: calm, never pulling the eye).
  float w = noise(vec3(uv * 1.4 + c1, c3.x)) + 0.5 * noise(vec3(uv * 2.9 - c3, c1.y + 4.0));
  float bands = 0.5 + 0.5 * sin((uv.y + 0.35 * w) * u_bands * TAU * 0.5 + TAU * u_phase * 16.0);
  bands = smoothstep(0.15 - 0.12 * music, 0.95 - 0.3 * music, bands);

  // Colour only from the palette uniforms, so themes, Random and the user's colours all work.
  vec3 col = mix(u_ground, u_raised, 0.55 * w);
  col = mix(col, u_blue, 0.45 * bands);
  col = mix(col, u_link, 0.25 * bands * bands * w);

  // Orange by opacity, never as an RGB mix with blue: a soft patch that drifts in and out over minutes.
  float glowPatch = smoothstep(0.55, 0.95, noise(vec3(uv * 0.8 - c1 * 0.6, 9.0 + c3.y)));
  col = mix(col, u_orange, u_glow * (0.55 + 0.35 * music) * glowPatch * (0.6 + 0.4 * bands));

  outColor = vec4(col, 1.0);
}
`,
});
