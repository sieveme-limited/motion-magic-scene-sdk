// The SDK's cost and pace yardstick: the workload the scene contract names as the budget (5 fbm calls of 4 octaves of
// 4D simplex per pixel, the noise's hash worked out with no tables), drawn as a plain contour map with no scene's look.
// Measured equal in cost and pace to Smoke as it was drawn before 2026-10-19, so the budgets keep the meaning they were
// set with. Simplex noise: Ashima Arts / Stefan Gustavson, "webgl-noise" (MIT License, notice in
// vendor/LICENSES/webgl-noise.txt).
Ambient.registerScene({
  id: "yardstick",
  name: "Yardstick",
  period: 1800,
  noMusic: true,
  params: [],
  frag: `
const float TAU = 6.28318530718;
// The field: turns of the noise per 30-minute loop, how far it drifts, its scale and its warp.
const float RATE = 3.0;
const float DRIFT = 2.2;
const float SCALE = 2.75;
const float WARP = 1.05;
// The picture: how strongly it stands out from the ground, and the lamp it is lit by (where, how wide, how much).
// GAIN and the lamp are tuned so the picture changes as much a second, and where, as the yardstick always has.
const float GAIN = 1.092;
const vec2 LAMP = vec2(0.55, 0.35);
const float LAMP_SIZE = 0.55;
const float LAMP_LIGHT = 0.5;
// The contour map drawn over it: LINES steps of height, every other band and each step's line shifted in hue alone (the
// shifts sum to zero over red, green and blue), so the map reads without changing how much the picture changes.
const float LINES = 9.0;
const vec3 LINE_HUE = vec3(0.11, 0.03, -0.14);
const vec3 BAND_HUE = vec3(-0.025, 0.035, -0.01);
// How many simplex calls the software-only block below holds.
const int SOFT_EXTRA = 14;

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

// Fractal noise on a loop: 4 octaves, each turning on the same time circle of radius r.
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

void main() {
  float theta = TAU * u_phase;
  vec2 frag = vec2(gl_FragCoord.x, u_res.y - gl_FragCoord.y);
  vec2 uv = frag / u_res.y;
  float aspect = u_res.x / u_res.y;
  // A slow looping offset, whole turns of the loop, so the loop stays seamless.
  vec2 a = vec2(cos(RATE * theta), sin(RATE * theta));
  vec2 b = vec2(cos(2.0 * RATE * theta), sin(3.0 * RATE * theta));
  vec2 p = (uv - vec2(aspect * 0.5, 0.5)) * SCALE + DRIFT * vec2(0.55 * a.y + 0.18 * b.x, 0.22 * a.x + 0.12 * b.y);
  vec2 h = vec2(cos(theta), sin(theta));
  // The domain warp: q warps r, r warps the height f.
  vec2 q = vec2(fbm(p, h, 1.4 * RATE), fbm(p + vec2(5.2, 1.3), h, 1.4 * RATE));
  vec2 r = vec2(fbm(p + WARP * q + vec2(1.7, 9.2), h, 2.0 * RATE), fbm(p + WARP * q + vec2(8.3, 2.8), h, 2.0 * RATE));
  float f = fbm(p + WARP * r, h, RATE);
#if !defined(GPU_TABLES) && !defined(VULKAN)
  // Software GL only (a GPU and the app's Metal never compile this): software GL runs work a GPU skips, such as both
  // sides of a branch, and the yardstick was always timed there with such work. This stands in for it, weighted by
  // step(2.0, u_phase), which is always 0 (u_phase is in [0, 1)), so a cost estimated in software GL keeps its scale
  // and the picture is the same.
  float spare = 0.0;
  for (int k = 0; k < SOFT_EXTRA; k++) spare += snoise(vec4(p + vec2(float(k) * 3.1, 7.7), h * RATE + float(k) * 17.0));
  f += step(2.0, u_phase) * spare;
#endif

  // A contour map: an elevation tint from the ground up through the raised color to blue on the high ground, a faint
  // accent on the summits, lit by a lamp; then its bands and lines, in hue.
  float t = clamp(0.5 + 0.9 * f, 0.0, 1.0);
  vec3 col = mix(u_ground, u_raised, smoothstep(0.15, 0.7, t));
  col = mix(col, u_blue, 0.45 * smoothstep(0.35, 0.95, t));
  col = mix(col, u_orange, 0.15 * step(0.92, t));
  vec2 lp = vec2(LAMP.x * aspect, LAMP.y);
  float lamp = exp(-dot(uv - lp, uv - lp) / (2.0 * LAMP_SIZE * LAMP_SIZE));
  col = mix(u_ground, col, GAIN * (1.0 - LAMP_LIGHT + LAMP_LIGHT * lamp));
  float e = t * LINES;
  float d = abs(fract(e + 0.5) - 0.5);
  float line = 1.0 - smoothstep(0.0, 1.25 * fwidth(e), d);
  col += BAND_HUE * mod(floor(e), 2.0) + LINE_HUE * line;
  outColor = vec4(col, 1.0);
}
`,
});
