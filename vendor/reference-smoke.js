// Smoke: the first brand loop (sieveme-studio src/ambient/neo-g9), live. Domain-warped 4D simplex fbm on a time circle,
// with Josh's mixer settings of 2026-10-16 as the defaults. Simplex noise: Ashima Arts / Stefan Gustavson,
// "webgl-noise" (MIT License, notice in vendor/LICENSES/webgl-noise.txt).
Ambient.registerScene({
  id: "smoke",
  name: "Smoke",
  tags: ["themeable"], // reads well in any six colours: Yours, Random and Remix work (Josh 2026-10-17 18:39)
  colourNames: { ground: "Background", raised: "Smoke", blue: "Bloom", link: "Mist", cyan: "Mist tint", orange: "Embers" },
  period: 1800,
  noMusic: true, // never moves with the music (Josh 2026-10-17 06:47)
  params: [
    // crossfade: a new mood blends in from the old one over a second or two, never a jump (Josh 2026-10-17 19:12).
    { key: "mood", label: "Mood", options: [["Cycle", -1], ["Abyss", 0], ["Bloom", 1], ["Mist", 2], ["Ember", 3], ["Tide", 4]], default: 1, crossfade: true },
    { key: "size", label: "Form size", min: 0.2, max: 2.5, step: 0.01, default: 0.4 },
    { key: "fold", label: "Folding", min: 0, max: 2.5, step: 0.01, default: 0.75 },
    // How the smoke travels (Josh 2026-10-17 20:14). Wander is the signed-off drift and stays the default. A change
    // crossfades the old motion into the new over the app's 1.5 s picture crossfade, never a jump or a sweep.
    { key: "motion", label: "Motion", options: [["Wander", 0], ["Windy", 1], ["Circular", 2], ["Swirl", 3], ["Breathing", 4], ["Still", 5]], default: 0 },
    { key: "heading", label: "Wind blows", options: [["Left to right", 0], ["Down and right", 45], ["Downward", 90], ["Down and left", 135], ["Right to left", 180], ["Up and left", 225], ["Rising", 270], ["Up and right", 315]], default: 0, when: { motion: [1] } },
    { key: "spin", label: "Turning", options: [["Clockwise", 1], ["Counterclockwise", -1]], default: 1, when: { motion: [2, 3] } },
    { key: "drift", label: "Drift", min: 0, max: 3, step: 0.05, default: 2.2, when: { motion: [0, 1, 2, 4] } },
    { key: "bloom", label: "sieveme blue", min: 0, max: 2, step: 0.01, default: 1 },
    { key: "mist", label: "Light blue mist", min: 0, max: 2.5, step: 0.01, default: 1 },
    { key: "ember", label: "Orange ember", min: 0, max: 3, step: 0.01, default: 1.86 },
    { key: "relief", label: "Relief", min: 0, max: 2, step: 0.01, default: 0 },
    { key: "veins", label: "Marble veins", min: 0, max: 1.5, step: 0.01, default: 0 },
  ],
  // Themes (contract: README.md > Themes): starting points that set the palette, the shared look and smoke's own
  // controls together; every control stays adjustable on top. The first, sieveme, is the default: the vetted brand look,
  // exactly the scene's defaults (Josh's mixer settings of 2026-10-16, no relief, no veins). The others are colour-theory harmonies, plus stones that use the marble veins. Palette roles: ground (the darkest
  // field), raised (the smoke body), blue (the bloom), link and cyan (the light mist on crests, and the marble veins),
  // orange (the ember folds and the fine seams, always faded in by opacity).
  themes: [
    {
      id: "sieveme", name: "sieveme", harmony: "Complementary navy and orange",
      palette: { ground: "#0a1428", raised: "#1b325b", blue: "#2d68bb", link: "#5b8fd6", cyan: "#06b6d4", orange: "#f87825" },
      look: { brightness: 1.05, grain: 0.16, vignette: 0.58 },
      params: { mood: 1, size: 0.4, fold: 0.75, drift: 2.2, bloom: 1, mist: 1, ember: 1.86, relief: 0, veins: 0 },
    },
    {
      id: "marble", name: "Marble", harmony: "Achromatic stone with a gold accent: Nero Marquina",
      palette: { ground: "#0b0c0f", raised: "#26282e", blue: "#454a54", link: "#d9d5cc", cyan: "#fbfaf7", orange: "#d6a84a" },
      look: { brightness: 1.05, grain: 0.12, vignette: 0.5 },
      params: { mood: 0, size: 0.55, fold: 0.55, drift: 1.6, bloom: 0.9, mist: 0.6, ember: 0.7, relief: 0.6, veins: 1 },
    },
    {
      id: "lapis", name: "Lapis", harmony: "sieveme blues as stone, with orange seams like pyrite",
      palette: { ground: "#081126", raised: "#16306a", blue: "#2a5cc4", link: "#7aa6e8", cyan: "#b9d4f5", orange: "#f87825" },
      look: { brightness: 1.05, grain: 0.14, vignette: 0.55 },
      params: { mood: 1, size: 0.5, fold: 0.65, drift: 1.8, bloom: 1, mist: 0.7, ember: 1.2, relief: 0.5, veins: 0.85 },
    },
    {
      id: "dusk", name: "Dusk", harmony: "Complementary: violet against amber",
      palette: { ground: "#0d0a1a", raised: "#271c48", blue: "#5a3ea6", link: "#a58af5", cyan: "#d0c2fd", orange: "#f5a524" },
      look: { brightness: 1.05, grain: 0.16, vignette: 0.58 },
      params: { mood: 3, size: 0.4, fold: 0.8, drift: 2.2, bloom: 1, mist: 0.8, ember: 1.6, relief: 0.35, veins: 0 },
    },
    {
      id: "aurora", name: "Aurora", harmony: "Analogous: green, teal and cyan on a night sky",
      palette: { ground: "#040c12", raised: "#0b2a2c", blue: "#1b8a6b", link: "#5fe0a8", cyan: "#22d3ee", orange: "#b6f04a" },
      look: { brightness: 1.05, grain: 0.14, vignette: 0.6 },
      params: { mood: -1, size: 0.45, fold: 0.9, drift: 2.4, bloom: 1.1, mist: 1.5, ember: 1.5, relief: 0.3, veins: 0 },
    },
    {
      id: "nebula", name: "Nebula", harmony: "Triadic: magenta, sky blue and gold",
      palette: { ground: "#0a0b18", raised: "#1d1f3d", blue: "#a8327c", link: "#4fb4ea", cyan: "#a6e3ff", orange: "#f5c542" },
      look: { brightness: 1.05, grain: 0.18, vignette: 0.6 },
      params: { mood: 4, size: 0.38, fold: 1, drift: 2.2, bloom: 1.1, mist: 2.5, ember: 2.6, relief: 0.3, veins: 0 },
    },
    {
      id: "reef", name: "Coral Reef", harmony: "Split-complementary: coral with jade and deep blue",
      palette: { ground: "#03121a", raised: "#0b3340", blue: "#1d5ea6", link: "#37c39b", cyan: "#8eeed2", orange: "#ff6b57" },
      look: { brightness: 1.05, grain: 0.16, vignette: 0.58 },
      params: { mood: 3, size: 0.42, fold: 0.75, drift: 2.2, bloom: 1, mist: 1.1, ember: 1.8, relief: 0.35, veins: 0 },
    },
    {
      id: "ember", name: "Ember", harmony: "Monochrome: sieveme orange from char to flame",
      palette: { ground: "#110805", raised: "#35140a", blue: "#7e2f0f", link: "#f0a35a", cyan: "#ffd49e", orange: "#f87825" },
      look: { brightness: 1.05, grain: 0.18, vignette: 0.6 },
      params: { mood: 3, size: 0.4, fold: 0.9, drift: 2.2, bloom: 1, mist: 0.6, ember: 2.2, relief: 0.4, veins: 0 },
    },
    {
      id: "graphite", name: "Graphite", harmony: "Monochrome: grays only, the quietest",
      palette: { ground: "#0b0c0e", raised: "#2e3238", blue: "#4a4f58", link: "#8c929c", cyan: "#cfd3da", orange: "#b3b7bf" },
      look: { brightness: 1.1, grain: 0.2, vignette: 0.6 },
      params: { mood: 1, size: 0.45, fold: 0.75, drift: 2, bloom: 1.2, mist: 1.3, ember: 0.8, relief: 0.6, veins: 0 },
    },
  ],
  frag: `
// The flow: 3 turns of the noise per 30-minute loop (Josh's speed 0.2 of the 15x concept pace).
const float FLOW = 3.0;
const float TAU = 6.28318530718;

vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
float mod289(float x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 10.0) * x); }
float permute(float x) { return mod289(((x * 34.0) + 10.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }
float taylorInvSqrt(float r) { return 1.79284291400159 - 0.85373472095314 * r; }

vec4 grad4(float j, vec4 ip) {
  const vec4 ones = vec4(1.0, 1.0, 1.0, -1.0);
  vec4 p, s;
  p.xyz = floor(fract(vec3(j) * ip.xyz) * 7.0) * ip.z - 1.0;
  p.w = 1.5 - dot(abs(p.xyz), ones.xyz);
  s = vec4(lessThan(p, vec4(0.0)));
  p.xyz = p.xyz + (s.xyz * 2.0 - 1.0) * s.www;
  return p;
}

#define F4 0.309016994374947451

float snoise(vec4 v) {
  const vec4 C = vec4(0.138196601125011, 0.276393202250021, 0.414589803375032, -0.447213595499958);
  vec4 i = floor(v + dot(v, vec4(F4)));
  vec4 x0 = v - i + dot(i, C.xxxx);
  vec4 i0;
  vec3 isX = step(x0.yzw, x0.xxx);
  vec3 isYZ = step(x0.zww, x0.yyz);
  i0.x = isX.x + isX.y + isX.z;
  i0.yzw = 1.0 - isX;
  i0.y += isYZ.x + isYZ.y;
  i0.zw += 1.0 - isYZ.xy;
  i0.z += isYZ.z;
  i0.w += 1.0 - isYZ.z;
  vec4 i3 = clamp(i0, 0.0, 1.0);
  vec4 i2 = clamp(i0 - 1.0, 0.0, 1.0);
  vec4 i1 = clamp(i0 - 2.0, 0.0, 1.0);
  vec4 x1 = x0 - i1 + C.xxxx;
  vec4 x2 = x0 - i2 + C.yyyy;
  vec4 x3 = x0 - i3 + C.zzzz;
  vec4 x4 = x0 + C.wwww;
  i = mod289(i);
  float j0 = permute(permute(permute(permute(i.w) + i.z) + i.y) + i.x);
  vec4 j1 = permute(permute(permute(permute(
      i.w + vec4(i1.w, i2.w, i3.w, 1.0))
    + i.z + vec4(i1.z, i2.z, i3.z, 1.0))
    + i.y + vec4(i1.y, i2.y, i3.y, 1.0))
    + i.x + vec4(i1.x, i2.x, i3.x, 1.0));
  vec4 ip = vec4(1.0 / 294.0, 1.0 / 49.0, 1.0 / 7.0, 0.0);
  vec4 p0 = grad4(j0, ip);
  vec4 p1 = grad4(j1.x, ip);
  vec4 p2 = grad4(j1.y, ip);
  vec4 p3 = grad4(j1.z, ip);
  vec4 p4 = grad4(j1.w, ip);
  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x;
  p1 *= norm.y;
  p2 *= norm.z;
  p3 *= norm.w;
  p4 *= taylorInvSqrt(dot(p4, p4));
  vec3 m0 = max(0.6 - vec3(dot(x0, x0), dot(x1, x1), dot(x2, x2)), 0.0);
  vec2 m1 = max(0.6 - vec2(dot(x3, x3), dot(x4, x4)), 0.0);
  m0 = m0 * m0;
  m1 = m1 * m1;
  return 49.0 * (dot(m0 * m0, vec3(dot(p0, x0), dot(p1, x1), dot(p2, x2))) + dot(m1 * m1, vec2(dot(p3, x3), dot(p4, x4))));
}

// Fractal noise on a loop: the time circle has radius r (larger evolves faster); octaves share it, so fine detail
// changes no faster than the broad forms.
float fbm(vec2 p, vec2 circle, float r) {
  float sum = 0.0;
  float amp = 0.5;
  for (int o = 0; o < 4; o++) {
    sum += amp * snoise(vec4(p, circle * r + float(o) * 17.0));
    p = mat2(1.6, 1.2, -1.2, 1.6) * p;
    amp *= 0.5;
  }
  return sum;
}

// Fractal noise for Windy: the along-wind axis (p.x) is wrapped round a cylinder of circumference P in the noise's first
// two dimensions, so the field repeats every P along the wind and a travel of whole P closes the loop with no seam.
// The radius makes one unit along the wind the same length as one across it; octaves double, so each repeats in P too.
// No time circle: the smoke changes as its layers travel at different speeds, with a slow sway in the fourth dimension.
float fbmWind(vec2 p, float P, float travel, float w) {
  float sum = 0.0;
  float amp = 0.5;
  float k = 1.0;
  float R = P / TAU;
  for (int o = 0; o < 4; o++) {
    float a = TAU * (p.x - travel) * k / P;
    sum += amp * snoise(vec4(R * cos(a), R * sin(a), p.y * k + float(o) * 31.0, w + float(o) * 17.0));
    k *= 2.0;
    amp *= 0.5;
  }
  return sum;
}

// The five moods: scale, warp, bloom, mist, ember, light x, light y.
const float M[35] = float[35](
  0.9, 1.3, 0.35, 0.15, 0.25, 0.3, 0.4,
  1.1, 1.4, 0.75, 0.3, 0.2, 0.55, 0.35,
  1.3, 1.3, 0.5, 0.6, 0.15, 0.75, 0.5,
  1.0, 1.7, 0.45, 0.2, 0.75, 0.6, 0.65,
  0.85, 1.9, 0.6, 0.3, 0.5, 0.35, 0.6);

// Each mood's share (summing to 1): one mood held, or all five handing over in turn across the loop.
void moodWeights(float mood, float theta, out float w[5]) {
  float sum = 0.0;
  for (int i = 0; i < 5; i++) {
    w[i] = mood < -0.5 ? pow((1.0 + cos(theta - TAU * float(i) / 5.0)) * 0.5, 6.0) : (abs(mood - float(i)) < 0.5 ? 1.0 : 0.0);
    sum += w[i];
  }
  for (int i = 0; i < 5; i++) w[i] /= sum;
}

// The smoke's three noise layers (q warps r, r warps the field f) for one motion:
// 0 Wander: the signed-off drift, a slow looping path. 1 Windy: a steady breeze toward the heading (degrees, y down),
// with gusts and a meander across it. 2 Circular: the whole field circles. 3 Swirl: it turns about the screen's centre,
// once per loop. 4 Breathing: it slowly swells and settles. 5 Still: it stays put and only changes shape.
// Every motion is whole turns of the loop phase, so the loop stays seamless.
void smokeField(float motion, float heading, float spin, vec2 centred, float scale, float warp, float theta,
                out vec2 q, out vec2 r, out float f) {
  if (abs(motion - 1.0) < 0.5) {
    float hd = radians(heading);
    vec2 d = vec2(cos(hd), sin(hd));
    vec2 p = vec2(dot(centred, d), dot(centred, vec2(-d.y, d.x))) * scale;
    // Repeats every 8 screen heights along the wind, more than the screen is wide at any heading.
    float P = 8.0 * scale;
    float gust = u_drift * (0.12 * sin(2.0 * FLOW * theta) + 0.06 * sin(5.0 * FLOW * theta + 1.3));
    p.y += u_drift * (0.16 * sin(FLOW * theta + 0.7) + 0.07 * sin(3.0 * FLOW * theta + 2.1));
    float sway = 0.35 * sin(theta);
    q = vec2(fbmWind(p, P, 2.0 * P * u_phase + gust, sway), fbmWind(p + vec2(5.2, 1.3), P, 2.0 * P * u_phase + gust, 3.1 - sway));
    vec2 pr = p + warp * q;
    r = vec2(fbmWind(pr + vec2(1.7, 9.2), P, 4.0 * P * u_phase + gust, 7.3 + sway), fbmWind(pr + vec2(8.3, 2.8), P, 4.0 * P * u_phase + gust, 11.9 - sway));
    f = fbmWind(p + warp * r, P, 3.0 * P * u_phase + gust, 15.7 + sway);
    return;
  }
  vec2 h1 = vec2(cos(theta), sin(theta));
  vec2 p;
  if (motion < 0.5) {
    vec2 h2 = u_drift * vec2(cos(FLOW * theta), sin(FLOW * theta));
    vec2 h3 = u_drift * vec2(cos(2.0 * FLOW * theta), sin(2.0 * FLOW * theta));
    vec2 h4 = u_drift * vec2(cos(3.0 * FLOW * theta), sin(3.0 * FLOW * theta));
    vec2 drift = vec2(0.55 * h2.y + 0.18 * h3.x, 0.22 * h2.x + 0.12 * h4.y);
    p = centred * scale + drift;
  } else if (motion < 2.5) {
    // The picture goes round (y down, so a rising angle is clockwise) twice FLOW times a loop, on a circle set by Drift.
    float a = spin * 2.0 * FLOW * theta;
    p = centred * scale - 0.6 * u_drift * vec2(cos(a), sin(a));
  } else if (motion < 3.5) {
    float a = -spin * theta;
    p = mat2(cos(a), sin(a), -sin(a), cos(a)) * centred * scale;
  } else if (motion < 4.5) {
    p = centred * scale * (1.0 + 0.04 * u_drift * sin(4.0 * FLOW * theta));
  } else {
    p = centred * scale;
  }
  q = vec2(fbm(p, h1, 1.4 * FLOW), fbm(p + vec2(5.2, 1.3), h1, 1.4 * FLOW));
  r = vec2(fbm(p + warp * q + vec2(1.7, 9.2), h1, 2.0 * FLOW), fbm(p + warp * q + vec2(8.3, 2.8), h1, 2.0 * FLOW));
  f = fbm(p + warp * r, h1, 1.0 * FLOW);
}

void main() {
  float theta = TAU * u_phase;
  // A mood just picked blends in from those before: the host's share of each option (Cycle, then Abyss to Tide),
  // all 0 once the mood set shows alone.
  float w[5];
  moodWeights(u_mood, theta, w);
  if (dot(u_moodMix[0] + u_moodMix[1], vec4(1.0)) > 0.0) {
    float cyc[5];
    moodWeights(-1.0, theta, cyc);
    float share[5] = float[5](u_moodMix[0].y, u_moodMix[0].z, u_moodMix[0].w, u_moodMix[1].x, u_moodMix[1].y);
    for (int i = 0; i < 5; i++) w[i] = share[i] + u_moodMix[0].x * cyc[i];
  }
  float m[7];
  for (int k = 0; k < 7; k++) { m[k] = 0.0; for (int i = 0; i < 5; i++) m[k] += M[i * 7 + k] * w[i]; }
  float scale = m[0] / max(u_size, 0.05), warp = m[1] * u_fold;
  float bloom = min(1.6, m[2] * u_bloom), mist = min(1.6, m[3] * u_mist), ember = min(2.2, m[4] * u_ember);
  vec2 light = vec2(m[5], m[6]);

  vec2 frag = vec2(gl_FragCoord.x, u_res.y - gl_FragCoord.y);
  vec2 uv = frag / u_res.y;
  float aspect = u_res.x / u_res.y;
  vec2 centred = uv - vec2(aspect * 0.5, 0.5);
  vec2 q, r;
  float f;
  smokeField(u_motion, u_heading, u_spin, centred, scale, warp, theta, q, r, f);
  float t = clamp(0.5 + 0.9 * f, 0.0, 1.0);
  float lift = smoothstep(0.35, 0.95, t);
  vec2 lp = vec2(light.x * aspect, light.y);
  float pool = exp(-dot(uv - lp, uv - lp) / (2.0 * 0.55 * 0.55));
  vec3 col = mix(u_ground, u_raised, smoothstep(0.15, 0.7, t) * (0.55 + 0.45 * pool));
  col = mix(col, u_blue, lift * bloom * (0.35 + 0.65 * pool) * 0.6);
  float crest = smoothstep(0.55, 0.9, t) * smoothstep(0.05, 0.4, length(q));
  vec3 mistCol = mix(u_link, u_cyan, 0.35);
  col = mix(col, mistCol, crest * mist * (0.3 + 0.7 * pool) * 0.6);
  float fold = smoothstep(0.08, 0.4, abs(r.y)) * smoothstep(0.25, 0.6, t) * (1.0 - 0.6 * lift);
  col = mix(col, u_orange, fold * ember * (0.3 + 0.7 * pool) * 0.45);

  // Relief: light the smoke as a surface, from the pool's side, using the screen-space slope of its smoother
  // components (the unwarped q and the once-warped r, not the full fbm, whose per-pixel slope would show the GPU's 2x2
  // derivative blocks). Free: no extra noise. Slope per screen height, so it looks the same at every detail level.
  if (u_relief > 0.001) {
    float hgt = q.x + 0.5 * r.y;
    vec2 g = vec2(dFdx(hgt), -dFdy(hgt)) * u_res.y / scale;
    vec2 toLight = normalize(lp - uv + vec2(1e-4));
    float shade = dot(g, toLight) / (1.0 + length(g));
    col *= 1.0 + u_relief * 0.3 * clamp(shade, -1.0, 1.0) * (0.4 + 0.6 * t);
  }

  // Marble veins: soft, smoky stone veins rather than drawn lines, broken up by the smoke itself. Broad veins run diagonally across the slab,
  // set in the stone and meandering with the smooth q field (bent a little by r); finer branches follow the zero lines
  // of the warped r near them, as in Nero Marquina; sparse thin gold seams take a crossing set. Each vein is a soft profile in field units, not pixels, so its
  // width swells and thins with the field and holds at every Detail level; one side is sharper than the other, like
  // calcite that crystallised against a crack and bled into the stone, and its strength comes and goes along its length.
  // Hairline strands run beside the broad veins. Where a profile is narrower than a pixel it is widened and dimmed by the
  // same amount (and the strands fade to their average), so nothing sparkles or steps. No extra noise.
  if (u_veins > 0.001) {
    float u = dot(centred * scale, vec2(0.8, 0.45)) + 0.75 * q.x + 0.35 * r.y;
    float id = floor(u + 0.5);
    float n1 = u - id;
    float fw1 = fwidth(u);
    float major = 0.35 + 0.65 * fract(sin(id * 12.9898) * 43758.5453);
    float along = major * smoothstep(-0.45, 0.2, q.y + 0.3 * r.x) * (0.35 + 0.65 * smoothstep(-0.2, 0.35, f));
    float s1 = (0.03 + 0.07 * smoothstep(0.15, 0.85, length(r))) * (0.6 + 0.6 * major);
    float e1 = max(s1, 0.8 * fw1);
    float v1 = (n1 > 0.0 ? n1 : -1.15 * n1) / e1;
    float vein = exp(-v1 * v1) * (s1 / e1) * along * (0.4 + 0.6 * smoothstep(-0.3, 0.45, f + 0.5 * r.x));
    float cloud = exp(-abs(n1) / (4.0 * s1)) * along * 0.3;
    float hk = 55.0;
    float hair = pow(0.5 + 0.5 * cos(n1 * hk + 3.0 * f), 10.0);
    hair = mix(hair, 0.176, smoothstep(0.35, 0.9, fw1 * hk / 3.1416));
    hair *= exp(-abs(n1) / (3.0 * s1 + 0.02)) * along * 0.08;
    float n2 = r.x + 0.25 * f;
    float s2 = 0.008 + 0.01 * smoothstep(-0.2, 0.4, f);
    float e2 = max(s2, 0.8 * fwidth(n2));
    float branch = exp(-(n2 * n2) / (e2 * e2)) * (s2 / e2) * exp(-abs(n1) * 8.0) * smoothstep(-0.1, 0.3, q.y);
    col = mix(col, mistCol, clamp(u_veins * (vein * 0.55 + cloud + hair + branch * 0.12), 0.0, 1.0));
    float u3 = dot(centred * scale, vec2(0.35, -0.6)) + 0.6 * q.y + 0.35 * r.x + 0.5;
    float id3 = floor(u3 + 0.5);
    float n3 = u3 - id3;
    float s3 = 0.018;
    float e3 = max(s3, 0.8 * fwidth(u3));
    float gold = step(0.45, fract(sin(id3 * 78.233) * 43758.5453)) * smoothstep(-0.3, 0.3, r.y + 0.3 * f);
    float seam = exp(-(n3 * n3) / (e3 * e3)) * (s3 / e3) * gold * (1.0 - vein);
    col = mix(col, u_orange, clamp(u_veins * seam * 0.4, 0.0, 1.0));
  }
  outColor = vec4(col, 1.0);
}
`,
});
