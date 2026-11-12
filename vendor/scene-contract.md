# How a scene plugs into Motion Magic

Packaging, the manifest, the three types (Ambient, Music ♪, High performance), rights and every check a scene must pass are the scene API in `docs/scene-api.md`; `mm-scene check` runs them. This page is how the scene itself is written.

Motion Magic is the live Mac app for the Neo G9: desktop wallpaper, screen saver and a settings window. It draws a scene the same way in every place: your scene is the `scene.js` in its package, which the app loads beside its own scenes. A scene is one fragment shader plus its list of controls. The host does everything else.

## The file

Write one classic script (not an ES module, so it loads from `file://` inside the app), your package's `scene.js`:

```js
Ambient.registerScene({
  id: "silk",                 // the slug; also the file name
  name: "Silk",               // shown in the scene menu
  period: 1800,               // seconds of scene time per full loop (default 1800, the 30-minute loop)
  minDetail: 0.5,             // optional: the lowest fraction of native resolution it still looks right at (0.25 to 1, default 0.35)
  params: [                   // the scene's own controls, shown under the shared ones
    { key: "size",  label: "Size",  min: 0.2, max: 3, step: 0.01, default: 1 },
    { key: "mood",  label: "Mood",  options: [["Abyss", 0], ["Bloom", 1], ["Mist", 2]], default: 1 },
    { key: "mist",  label: "Mist",  min: 0, max: 1, step: 0.01, default: 0.5, when: { mood: [2] } }, // shown only for Mist
  ],
  frag: `
    void main() {
      vec2 uv = gl_FragCoord.xy / u_res;
      float a = 6.2831853 * u_phase;           // the loop phase as an angle
      vec3 col = mix(u_ground, u_blue, 0.5 + 0.5 * sin(uv.x * 4.0 * u_size + a));
      outColor = vec4(col, 1.0);
    }
  `,
});
```

A scene may also set `music: true` (it is listed as reacting to music, marked ♪) and `feedback: true` (it can read its own previous frame; see below). `stereo: true` adds `audioWaveL(x)` and `audioWaveR(x)`, the left and right channels on the same trigger and scale as `audioWave` (scope). A scene without `music: true` never moves with the music, whatever Follow the music says, and the app's Automatic listening ignores it; `noMusic: true` (smoke) says so too and is no longer needed. `ownMusic: true` is for a scene that hears the music and draws it its own way: Follow the music never speeds it up or pulses the whole picture's light with the beat (scope). `fullRate: true` draws it on every refresh on the Mac, never at the Power divisor or a lower rate; Auto lowers its detail instead (scope). Every scene but a ♪ one is drawn at every screen pixel on a Retina screen, as Full resolution would, except on battery or in Low Power Mode (Josh: all scenes sharp; only high movement and audio get an exception): `sharp: false` opts a scene of fast, soft motion out, and `sharp: true` opts a ♪ scene in. Make it cheap enough for that (work out per-frame things once a frame, in a stateless brain: Brains, below); Auto detail draws a scene that isn't smaller. `noTemporal: true` keeps a scene of crisp cut-outs moving across it off MetalFX temporal upscaling when it is drawn smaller than the screen, which would smear them (paper strata, weather). `adaptiveDraw: { maxGapMs: 100 }` lets the Mac draw a calm scene less often while its motion is slow, as seldom as once in that many milliseconds (34 to 1000), blending between the frames it draws (smoke, silk); set it only on a scene with nothing that lasts less than the gap (a flash, a spark, a cut), as one could fall between two drawn frames. Today the Mac goes no further than 100 ms whatever the scene allows, and 67 ms while it upscales the frames. `fast: { rain: 0.01 }` in the block names the scene's own sliders that bring something small and fast the measure could miss (a streak of rain, a thin ribbon, a bolt), each with a line: while the magnitude of one's value is over its line, the scene is drawn at its fixed rate (weather). A fullRate scene may carry the block: it is drawn on every refresh unless its measured motion is slow, and then no further apart than `maxGapMs` (weather: 34, so every second or fourth refresh at 120 Hz); a noTemporal one may too, and is still never temporally upscaled. A music or feedback scene, or one with a brain that steps (init, step, write), is always drawn at the fixed rate, so the checks refuse the block there. Wrap the file in `(function () { ... })();` if it declares top-level `const` or `let` names, because every scene file shares one global scope.

## What the host gives the shader

The host puts this before `frag` (do not repeat it):

```glsl
#version 300 es
precision highp float;
out vec4 outColor;
uniform vec2  u_res;      // the size of the buffer you draw into, in pixels (native size times the detail fraction)
uniform float u_scale;    // u_res.y / 1080: multiply pixel-sized things by this so they look the same at every size
uniform float u_phase;    // 0 to 1 over one loop, then wraps; seamless if the scene is a seamless loop in the phase
uniform float u_time;     // u_phase * period, in seconds (0 to period)
uniform float u_dt;       // scene seconds since the previous frame: speed (the scene's own too), music and the battery glide included, 0 when still
uniform vec3  u_ground, u_raised, u_blue, u_link, u_cyan, u_orange;  // the palette, sRGB 0 to 1
uniform float u_<key>;    // one float per entry in params, by key (an option's value for a menu)
uniform vec4  u_<key>Mix[2];  // menus marked crossfade only: each option's share, in options order ([i / 4][i % 4]), all 0 when one shows alone
uniform float u_<key>Drift;   // built-in sliders with drift only: the param's own clock, 0 to 1, read as fract(k * D) or TAU * k * D with a whole k (A param's own clock, below)

// Music, for every scene (all 0 in silence; u_audio eases between 1 while music plays and 0):
uniform float u_level, u_bass, u_mid, u_treble;  // 0 to 1, leveled so quiet and loud music both fill the range
uniform float u_beat;      // 1 on a beat, falling to 0 over about 0.3 s
uniform float u_beats;     // beats so far (whole numbers)
uniform float u_centroid;  // brightness of the sound, 0 dark to 1 bright
uniform float u_audio;     // 1 while music plays, easing to 0 in silence
uniform vec2  u_tone;      // tonal center on the circle of fifths as (cos, sin), smoothed over seconds: slow color drift
float audioSpectrum(float x);  // 64 bands, x 0 (bass) to 1 (treble), 0 to 1
float audioWave(float x);      // 512 points across x 0 to 1 (32 ms of sound, each point the average of its samples), -1 to 1;
                               // triggered on the rising zero crossing that best matches the last frame, so it holds still
float audioChroma(int k);      // pitch class k 0 (C) to 11 (B), 0 to 1

// The music's grid and stems, where the host can follow them (scene API 2 on, and every built-in scene); all 0 until it
// can, so blend by u_lock, never switch on it:
uniform vec4  u_grid;      // x beat phase (0 on a beat, rising to 1 at the next), y beat in the bar (0 = bar 1),
                           // z beats per bar (0 unknown), w tempo in beats a minute (0 unknown)
uniform float u_bars;      // bars counted so far (whole numbers), as u_beats counts beats
uniform float u_downbeat;  // 1 on bar 1 as it lands, falling to 0 over about 0.3 s; scaled by u_lock.x
uniform float u_gridBeat;  // 1 on each beat of the grid as it lands, falling to 0 over about 0.3 s; scaled by u_lock.x
uniform vec4  u_stems;     // how present vocals, drums, bass and other instruments are, 0 to 1, eased over seconds
uniform vec4  u_lock;      // how far to trust them, 0 to 1: x the grid, y the stems (z and w are 0)

// Feedback scenes only (scale every per-frame amount by u_dt, e.g. zoom = pow(zoomPer60th, u_dt * 60.0) and
// decay = pow(decayPer60th, u_dt * 60.0), so it looks the same at 60, 120 or 240 Hz and stops with the glide):
vec3 prevFrame(vec2 uv);   // your previous frame, uv = gl_FragCoord.xy / u_res (MilkDrop-style warps, trails)

// Built-in scenes with images only (images: [...], below):
uniform highp sampler2D u_image0, ..., u_image3;  // one per image, in order
```

The exact header is `vendor/host.js` in the SDK. Music analysis is the same in the SDK's preview and in the Mac app.

- **The grid and stems**: the beat and bar the music is on, and what comes next, and how present each
  instrument is. Nothing fills them until a source follows the music (the beat-tracker twins and macOS 27's music
  analysis, coming), so today they are 0 with a lock of 0 from real sound; the made-up music of the gallery's stills and
  the built-in demo sources carry their own exact grid.
  - **Blend, never switch.** Mix from what the scene does today to what the grid lets it do by `u_lock.x` (the stems by
    `u_lock.y`). At a lock of 0 it is today's scene, so silence, speech and the seconds before a lock leave it itself.
  - **`u_beat` and `u_beats` stay onsets**: what is heard, kicks off the grid included.
  - **Flashes come only from `u_beat`, `u_gridBeat` or `u_downbeat`**, which the host dims under Dim Flashing Lights,
    never from `u_grid.x` alone. Motion may use the phase freely: a zoom, a step, a ring's travel. The host hands a scene at most three of each pulse a second: above 180 bpm the grid's pulses land on every second beat (every third above 360), and heard beats come at least a third of a second apart, while `u_grid` and `u_bars` keep every beat.
  - **Time, not frames**: every value is a function of the frame's own display time, so the same music gives the same
    values at 60, 120 and 240 fps, and a frame drawn ahead gets its own.
  - `u_lock.zw` stay 0 in scene API 2.
  - Idioms: land on the beat with `smoothstep(0.67, 1.0, u_grid.x)`; count a 2-bar phrase with `mod(u_bars, 2.0)`; a
    bar-1 accent `mix(u_beat, u_downbeat, u_lock.x)`; drums `u_stems.y * u_lock.y`.
- **Reserved names:** a param key may not be any name in `RESERVED` in `vendor/host.js` (the host's own uniforms, such as `res`, `phase`, `orange`, `level`, `beat`, `tone` or `image0`), and a function may not be named `audioSpectrum`, `audioWave`, `audioChroma` or `prevFrame` (its uniform would clash with the host's); the host refuses such a scene. Use for example `warmth` instead of `orange`.
- **Metal on the Mac:** the Mac app draws the desktop and screen saver with Metal at the display's full rate (120 fps on the G9). `mm-scene check` converts your `frag` (GLSL to SPIR-V to Metal) and holds it against your package's `metal/`, and `mm-scene pack` writes `metal/<id>.metal` and `.json`; the app skips a scene whose Metal version no longer matches its `frag`. Both need `glslangValidator` and `spirv-cross` (`apt install glslang-tools spirv-cross`, or `brew install glslang spirv-cross`). Keep to what GLSL ES 3.00 and GLSL 4.50 both accept: no extensions, no `#version` or `precision` lines of your own, float literals written as floats (`1.0`, not `1`), and no texture sampling of your own (use `prevFrame`, or a built-in scene's own images: Images, below).
- **Time:** use only `u_phase` / `u_time`. A scene that is a seamless loop in the phase (time only as cos and sin of whole multiples of 2π·u_phase, as all five concepts already are) never shows a seam, however long it runs. Do not read the clock or keep state between frames. Motion whose speed follows a slider (Weather's clouds with the wind) runs on that slider's own clock instead (A param's own clock, below).
- **Move by time, never by frame count** (motion timing, Josh 2026-10-19): everything must move the same distance in the same time at any frame rate and after any frame history (a frame can come a 120th of a second after the last, a 30th, or a quarter second after a stall). A scene drawn from `u_phase` and `u_time` alone does by construction. A feedback scene scales every per-frame move, zoom, turn and fade by `u_dt` (and takes a long frame in short steps where its motion bends from place to place: warp's ripple), and weights each frame's light by how long it stands for (`1.0 - pow(1.0 - a, u_dt * 120.0)` for an opacity tuned at 120 fps). A brain is stepped in fixed ticks by every host (Brains, below), so it only has to move in `step`, never in `write`. `mm-scene check` (E13) holds every scene to this, as the app's own checks hold its scenes: a frame-counted scene fails, and `pack` refuses it.
- **Speed and the battery pause** are the host's. It advances the phase at the user's speed and eases it to a stop on battery (then stops drawing) and back up on power. A scene does nothing for this. A scene that moves too fast or too slow at the shared Speed can have a Speed of its own (Controls, below).
- **Color:** take every color from the six palette uniforms, never a literal, because the user can recolor them in settings. Brand defaults: ground #0a1428, raised #1b325b, blue #2d68bb, link #5b8fd6, cyan #06b6d4, orange #f87825. Fade orange in by opacity, not an RGB mix with blue.
- **Grain, vignette and brightness** are the host's, applied at native resolution after your pass, with the user's controls. Do not add your own film grain or vignette. Texture that is part of the look (paper fiber, glass reeds) stays in the scene.
- **Resolution:** you draw at a fraction of native size that the host lowers when a frame runs slow (to hold the display's frame rate), then scales up smoothly. Size everything relative to `u_res.y`, never in fixed pixels. If fine lines break up below some fraction, set `minDetail`.
- **Cost:** it runs all day on a 7680x2160 screen at 120 fps (Josh: "at least 120 FPS ... easy render"). The budget is the smoke scene's cost per pixel at a detail of 0.5 or less, which is about 5 fbm calls of 4 octaves of 4D simplex per pixel (smoke as it was drawn before 2026-10-19: in the app it now looks its noise's hash and gradients up from tables, the same picture for less, and the SDK keeps the old one, `vendor/reference-smoke.js`, as the yardstick; the tables are compiled where `VULKAN` is defined, as the app's Metal is converted, or `GPU_TABLES`, as the SDK's checks define on a GPU, because software GL gives up on arrays that size); cheaper is better. Let the host's detail scaling carry the resolution (keep `minDetail` at 0.5 or below) rather than adding per-pixel work, and avoid loops longer than about 8 iterations around noise.
- **Changes glide (Mac app):** every slider, color, theme and Random reaches the shader as a glide of about a second, never a jump (Josh 2026-10-17): sliders move on a spring, colors in OKLab, and the frames rendered ahead give way so a change starts showing within a tenth of a second. So a scene must look right at every in-between value of a slider. A menu changes what is drawn rather than how much, so the app crossfades the whole picture over 1.5 s when one changes (the scene does nothing for it), unless it sets `crossfade: true`: then the shader also gets `u_<key>Mix`, each option's share of the picture while more than one shows, and blends the options' looks itself (smoke's Mood: sum each mood's weights by its share). The shares glide on the same spring as the sliders, so a change part way through a fade starts from the blend on screen. They are all 0 whenever one value shows alone, which is also all the web preview gives. A slider with its own clock changes how fast the clock goes, never where it is, so motion on it slows, stops and turns with the slider (A param's own clock, below).
- **Controls:** keep them few (two to five) and meaningful; the shared ones (scene, speed, brightness, grain, vignette, palette, pause on battery) are already there. Defaults are the look Josh chose in your concept. A control that only matters for some values of a menu says so with `when: { <menu key>: [values] }`, and Settings and the preview show it only then.
- **A Speed of its own:** a slider marked `pace: true` is the scene's own Speed, for a scene whose natural pace differs from the others' (Ocean: `{ key: "pace", label: "Speed", min: 0.25, max: 2, step: 0.05, default: 1, pace: true }`, so its beach can keep its natural pace while the others run faster). The host multiplies the scene's clock by its value, held to the slider's range, on top of the Look's Speed and the theme's `look.speed`, exactly as those work: the phase advances that much slower or faster and `u_dt` is that much shorter or longer, so the scene still moves by time (motion timing, above). The value comes from the default, the theme's `params` and the user's slider like any param's, and changes glide in. At most one per scene, a slider (not a menu) with `min` above 0, so the scene never stops; the shader needn't read it.

## Brains (agents)

A scene can give its creatures a small brain that remembers where they are from one frame to the next (the koi pond's
koi). Add `agents` to the `registerScene` call:

```js
agents: {
  slots: 62,                                // how many vec4s the shader gets, as uniform vec4 u_agents4[slots]
  init() { return { /* any state */ }; },
  step(state, dt, params, env) { /* move everything on by dt scene seconds */ },
  write(state, out, params, env) { /* fill out, a Float32Array of slots * 4, for the moment env gives */ },
},
```

- **Time:** the hosts step a brain in fixed ticks: `dt` is always a 120th of a second of scene time (speed, the battery
  glide and pauses included), as many ticks as a frame's time holds, the rest carried to the next frame, at most two
  seconds caught up after a stall (waking from sleep), each tick with its own `env.phase`. So a brain moves the same
  distance in the same time at 30, 60 or 120 fps and after any frame history, random draws and all, without doing
  anything for it; the Mac app (`SceneBrain.swift`), the web runtime and the SDK all step it this way. Move it
  only in `step`: `write` runs once a frame, so anything it changes would count frames. E13 holds a brain to this (10 s
  at 120, 60 and 30 frames a second, unevenly and through a stall, must end within 0.2% of each other).
- **Its world is the picture's shape:** `env.aspect` is the picture's width over its height, never the drawn field's
  (which Auto detail rounds a little differently at every step), so the koi pond keeps its shape under load.
- **Write once a frame, not per pixel:** whatever is the same for every pixel of a frame (where things are, their
  bounds, their turns) belongs in `write`, so the shader only reads it; a shader that works such things out per pixel
  pays for it 16 million times a frame at 7680×2160. `write` also gets `env` (at least `aspect` and `phase`): a still
  drawn at another moment (a wallpaper, a theme's picture) is written for that moment without the brain moving.
- **env:** `aspect` (width over height), `phase`, `touches`: `{ id, x, y, kind }` in the shader's coordinates
  (screen heights from the center, y up), kind 1 a touch or click on the picture and 2 food, and `palette`: the colors
  the frame is drawn with by role (`ground`, `raised`, `blue`, `link`, `cyan`, `orange`; `[r, g, b]` sRGB 0 to 1, as
  the shader's `u_ground` and the rest), so light worked out from them is worked out once a frame. A touch stays in
  the list for about two seconds; a brain notes the ids it has seen. A host may leave `palette` out (an older one, a
  first write before the first frame): fall back to sieveme's colors.
- **env.music** (a ♪ scene only, `music: true`): `{ playing, tracks, since, last, vocal }`, all numbers. `playing`: 0
  to 1, music heard (as `u_audio`). `tracks`: the song changes heard this session (on the Mac, from Music's or
  Spotify's Now Playing), 0 when none is known. `since`: real seconds from the latest change to this frame's display
  time (0 while `tracks` is 0). `last`: how long the song before it ran, 0 when unknown. `vocal`: the trusted vocal, as
  `u_stems.x * u_lock.y`. It is the frame's own, so frames drawn ahead get their own `since`; every tick of a frame gets
  the same summary. A host may leave it out (an older one, a scene that doesn't hear music, the SDK's runs): behave as
  with no song known.
- **Hosts:** the web runtime runs it every frame and `Ambient.touch(x, y, kind)` adds a touch (the preview: click the
  picture to touch it, double-click for food). The Mac app and its screen saver run the same JavaScript in
  JavaScriptCore: one brain per scene for every display and the screen saver,
  stepped by how far the phase moved, so the desktop and the saver show the same creatures. On the Mac a click on the
  bare desktop is a touch, and the menu bar's Feed the Koi drops food (the koi pond).
- **State is JSON:** the apps render frames up to a second ahead, so they keep what the brain wrote and a copy of its
  state (`JSON.stringify`) every tenth of a second; a touch takes the brain back to just before the next frame and on
  again from there, so it shows at once. Keep the state plain data: no functions, no `Infinity` or `NaN`, and refer to
  things by id rather than by object (a copy breaks shared references).
- A brain is plain JavaScript with no DOM and no clock of its own; seed its own random numbers. Keep `slots` small (at
  most 256).
- **No JIT in the app:** the Mac app runs brains in JavaScriptCore without its JIT, about ten times slower than a
  browser or `node` (Ink rings, 2026-10-19). A brain that takes 0.3 ms in `node` takes 3 ms a frame there, on the
  thread that draws ahead. Time it as the app runs it:
  `JSC_useJIT=false /System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc` on a script that
  `load()`s the scene file and calls `frame()`, and keep it well under a millisecond. Per-pixel culling that needs
  thousands of mapped points is cheaper in the coarse pass (Coarse fields > Culling, below).
- **Stateless brains:** `agents: { slots, frame(out, phase, params, env) { … } }` in place of init, step and write, for
  work that depends only on the phase, the params and the size. The hosts call it for every frame they draw (a still,
  a frame ahead and a frame behind each get exactly their own phase), with `env` holding `aspect`, `phase`, and `width`
  and `height` in drawn pixels. Nothing is kept or rewound. Use it for what's the same for every pixel of a frame, so
  each pixel doesn't work it out again: Paper strata places its visitors and sizes its sheets' ridges there, and keeps
  the shader to drawing.

## Coarse fields

A scene whose costly part is smooth over many pixels (noise fields, a terrain's height) can work that part out once
every few pixels instead of at every one. Add `coarse` to the `registerScene` call (the koi pond and Silk do):

```js
coarse: {
  every: 4,   // pixels between samples each way at 2160 rows (2 to 16, default 4); proportionally fewer on a smaller buffer, at least 2
  frag: `void main() { vec2 at = coarsePixel(); /* ... */ outColor = vec4(height, a, b, c); }`,
},
```

- **The coarse pass:** the host draws `coarse.frag` first, into a float texture, one sample every `u_coarseEvery`
  buffer pixels each way. It gets the same header and values as `frag`, but no `prevFrame`. `coarsePixel()` is the
  buffer pixel the sample stands for: use it wherever `frag` would use `gl_FragCoord.xy`. Write four values to
  `outColor`.
- **Reading it:** `frag` reads them with `coarseField(at)`, with `at` a buffer position (usually `gl_FragCoord.xy`).
  The read is bicubic (Catmull-Rom): it passes through every sample, and its slopes are smooth, so `dFdx` and `dFdy` of
  what it returns are smooth too. Keep in `frag` what needs every pixel: lines, edges, fine texture.
- **Only for what is smooth over the spacing:**
  - A feature a few dozen pixels across reads back at 4 px to within a small fraction of its range.
  - A crease or a step (a hash, `floor`, a hard edge) belongs in `frag`.
  - 4D noise has small seams of its own. Read back, a line drawn across one kinks cleanly instead of breaking into
    specks.
- **Cost:** 16 texel reads a pixel (about 0.3 ms at 7680×2160 on an M5 Max), plus the coarse pass at a sixteenth of
  the pixels. A terrain of 4D noise drawn this way went from 9.8 ms to 1.1 ms at 7680×2160, with the same picture:
  PSNR 61–67 dB against drawing everything per pixel.
- **Reading less:** on the Mac the read is most of the scene pass's cost, and reading bicubically only what needs it
  is cheaper. A scene can read the samples itself (`texelFetch` on `u_coarse`, as `coarseField` does): that terrain
  read its height and its paper mottling from all 16 samples, and two noises that vary over thousands of pixels
  bilinearly from the middle four: about an eighth cheaper over the whole scene, the same picture to 70 dB or more. A
  value with detail a few samples across stays bicubic: read bilinearly, the mottling showed facets on a small buffer.
- **More than four values:** two half floats fit in each channel (`uintBitsToFloat(packHalf2x16(...))`, read back
  with `unpackHalf2x16(floatBitsToUint(...))`, unpacked before they are blended). Silk carries eight this way: the
  cloth's sway and its folds' gradient, its streaks, slubs, glint mask and orange blotches. Keep each pair's high half
  off zero (Silk adds 0.001 to a value from 0 to 1 there and takes it off after the read): a pattern whose high half
  is zero is a denormal float, which a GPU may flush to zero, low half and all. A half float holds about three
  significant figures, so keep anything that needs more (a position the scene's pass draws fine detail from) as a whole
  channel, or take out its large, exact part first (Silk stores its cloth's sway without the drape's turn).
- **Culling:** the coarse pass can also tell the scene's pass what it may skip. Ink rings runs its bath backwards
  there for a ball holding every pixel that reads the sample (within `u_coarseEvery`·√2 of it), its radius grown by
  the most each step can stretch it (an undone drop push by g / √(g² − r²), a comb or whirl by its shear), and flags
  the ring sets whose ink the ball can reach (a bit each, in the whole part of a float it shares with the sway). The
  scene's pass ORs the four samples it reads and skips the rest: bare paper skips the bath. The bound is rigorous, uses
  the frame's own uniforms (music included) and costs a sixteenth of the full chain.
- **Limits:**
  - Built-in scenes only, and not together with `feedback`.
  - `u_coarse` and `u_coarseEvery` are the host's, and `coarseField` and `coarsePixel` are its functions.
  - The Metal conversion writes both passes: `<slug>.metal` and `<slug>.coarse.metal`, each with its
    `.json`.

## Images (built-in scenes)

Images are for Motion Magic's own scenes only, for now: an added scene's images are never loaded, its scene API's
header declares none of the samplers, `mm-scene check` refuses a package that lists any, and the app refuses a bundle
whose Metal reads any texture but its previous frame.

## Themes

A scene that reads well in any six colors is **Themeable** (Josh 2026-10-17: "theamable should also be a tag"): `tags: ["themeable"]` in the `registerScene` call. A scene with no `tags` whose shader reads the palette uniforms counts as themeable too, until it declares its tags. Only then does Settings show its theme selector, and only then does it draw in anything but the sieveme (brand) colors. The selector shows each theme as a mini version of the scene: sieveme first, then **Yours** (the user's own six, the top-level `palette` set on the Colors page; stored as `scenes.<id>.theme: "custom"`, on the sieveme controls and look), then the scene's own themes; the one it starts in is its `defaultTheme` (below). Pointing at a tile shows a still of it over the preview, clicking the tile plays it in the preview, and Use on Desktop / Screen Saver / Both puts it in use (the saver's own theme, when it differs, is `saverScenes.<id>`).

Name what each color draws with `colourNames: { ground: "Background", orange: "Mono beam", ... }` (Josh 2026-10-17: colors named "descriptive or generic", never after the theme's colors). Settings and the preview label that scene's color pickers with them, keyed by role, at most two words, unique in the scene; a role left out shows its generic name by tone (Dark 1, Dark 2, Mid, Light, Accent 1, Accent 2), as the Colors page does, since it paints every scene.

A themeable scene may offer themes: whole looks a user picks with one click (Josh 2026-10-17: at least six per scene, drawn from color theory, sieveme always one). Add them to the `registerScene` call, and name the one it starts in with `defaultTheme`:

```js
defaultTheme: "marble",
themes: [
  { id: "sieveme", name: "sieveme", palette: { /* the brand six */ }, params: { /* the scene's defaults */ } },
  { id: "marble", name: "Marble", palette: { ground: "#…", raised: "#…" }, params: { size: 0.6 }, look: { brightness: 1.1, grain: 0.1 } },
],
```

- At least six; the first has id `sieveme`. The sieveme theme always draws in the brand six, so its palette is for reference only, and its params are the scene's defaults.
- `defaultTheme` (optional): the id of the theme the scene starts in, on a fresh install, in the scene gallery and after Reset Scene (Josh 2026-10-19: each scene's most striking theme, chosen with the others so the scenes together show the range: warm and cool, light and dark, not all navy). Without it, sieveme. It must name one of the scene's themes (`mm-scene check`, E8); the app, the web runtime and the SDK's preview and stills all start there.
- `harmony` (optional): one line on the color-theory idea behind it, shown with the theme in Settings.
- `palette`: any of `ground`, `raised`, `blue`, `link`, `cyan`, `orange`, as hex. `params`: any of the scene's own param keys. `look` (optional): `speed`, `brightness`, `grain`, `vignette`, as the theme wants them at the default Look settings; the user's Look sliders scale them.
- A theme is data only: the shader still reads the six palette uniforms and its params. Themes don't change `fragHash`, so no Metal conversion is needed for a theme change.
- Every theme picker also has **Random** (Josh 2026-10-17, a rule for every scene with themes; the app adds it, so a scene file needs nothing for it): new colors from a color-theory harmony around a random hue, the warmest hue for `orange`, the coolest for `ground`, `raised` and `blue`, in the brand's lightness and chroma ranges. It stores them in `scenes.<id>.randomPalette`, with the harmony in `scenes.<id>.randomHarmony`, on top of the chosen theme's controls and look; picking a theme brings that theme's colors back. So keep a scene readable with any six colors in those roles.
- Under Yours or Random there is also **Remix** (Josh 2026-10-17: "a remix button to randomize where the colors go"): the same six colors in new roles, `scenes.<id>.remix` (role to the role whose color it takes). Ground and raised take two of the three darkest, so the scene keeps a dark ground.
- Picking one stores `scenes.<id>.theme`, except the scene's default theme, which stores none: no `theme` means the default (sieveme is stored as `"sieveme"` when it isn't the default). The scene then draws with the brand six, then Yours or the theme's, then Random's, moved as Remix says, then the user's colors for that scene (`scenes.<id>.palette`), and its params from its defaults, then the theme's, then the user's edits. Reset Scene goes back to the default theme.

## Presets

A scene whose controls make many different pictures can name some of them: `presets` in the `registerScene` call. Settings shows each as a button above the scene's controls, and one click sets every control it names (Josh 2026-10-19: "can I force conditions to play with / create scenes"). Weather's are its weathers: Clear, Downpour, Blizzard, Thick fog and so on.

```js
presets: [
  { id: "clear", name: "Clear", params: { cloud: 0.05, rain: 0, snow: 0, fog: 0 } },
  { id: "thick-fog", name: "Thick fog", params: { cloud: 0.5, fog: 0.9 } },
],
```

- At most 16. `id`: lower-case letters, digits and hyphens, unique in the scene. `name`: at most three words.
- `params`: any of the scene's own param keys, each within its control's range (a menu's value one of its options). A control a preset doesn't name keeps its value, so Weather's presets leave the time of day alone.
- A button is lit while every control it names is at its value. Picking one stores those values as the user's choices (`scenes.<id>.<key>`), as moving the sliders would; Reset Scene clears them.
- After a scene's own presets, Settings offers **Save…**: the user names the current values of every control, and the mix is kept as `savedPresets.<id>` (a list of `{ name, params }`), offered after the scene's own and deleted from its context menu.
- Presets are data only: no Metal conversion is needed for a change. The app clamps anything out of range and drops a preset that names no control; `mm-scene check` reports both (E1).

## A param's own clock (built-in scenes)

Some motion should speed up, slow down or turn with a slider: Weather's clouds with the wind. Its place can't be
`u_phase` times a speed that follows the slider, because a change of speed would move everything by the phase times the
change (Weather's clouds would leap whole screens as the wind rose), and a speed that isn't whole would seam at the
loop's end. Give the slider `drift`, how many turns a loop its own clock makes at each value:

```js
{ key: "wind", label: "Wind", min: -1, max: 1, step: 0.01, default: 0.3, drift: [[-1, -2.4], [0, 0], [0.3, 1], [1, 2.4]] }
```

- The host keeps the clock, `uniform float u_<key>Drift` (0 to 1), and moves it on beside the phase, each frame by the
  phase's move times the turns at the slider's value then (its scene's speed, the battery glide and a catch-up after
  hiding included). So a change of the slider changes how fast it goes, never where it is: motion on it slows, stops and
  turns without a jump, and with the glide (above) the change of speed is smooth too.
- `drift` is a list of `[value, turns]` knots: at least 2, the values ascending, the turns from -64 to 64. Between knots
  the turns are linear, past the ends they hold, and on a knot they are exactly its turns (`turns` in `vendor/host.js`, the
  same arithmetic in every host). At the slider's default they must be a whole number, so the default look loops
  without a seam; at 1 (Weather's, at its default 0.3) the clock is the phase itself, bit for bit.
- Read it only as `fract(k * u_<key>Drift)` or `TAU * k * u_<key>Drift` with a whole `k`, so its own wrap never shows.
- A brain gets it as `env.drift.<key>` in every call: the clock of the frame it writes for.
- With no frames before (a still, a fresh view, the SDK's harness) the clock is the phase where the turns are 1, and
  otherwise the phase turned about 0.25 by them (`wrap(0.25 + turns * (phase - 0.25))`). Theme tiles are drawn at
  0.25, so their motion holds still while the slider moves. Footage (`--render`) runs it from its start the same way.
  The app hands the clock over with the phase wherever the phase goes (the screen saver, the lock screen, another
  display), so a handover doesn't jump either.
- A key may not be another key plus `Drift`. Only the app's own scenes have clocks: scene API 1 has no
  `u_<key>Drift`, and `mm-scene check` and the app refuse an added scene with `drift`.

## Live feeds (built-in scenes)

A built-in scene can have the app drive some of its sliders from live data: `feeds` in the `registerScene` call, each param key mapped to a feed from the scene API's list (docs/scene-api.md > Feeds). Weather's are every control: `sun: "daylight.sun"`, `cloud: "weather.cloud"` and so on.

- Settings shows a **Live / Manual** switch on the scene's settings card. Manual (the default) is the sliders as ever. Live lays the feeds over them: the sliders show the live values, grayed, and touching one or a preset goes back to Manual from the values on show. Live is kept as `scenes.<id>.live`.
- The app works the feeds out once for every scene that asks, and only the feeds it computes count (today `daylight.sun` and the `weather.*` feeds); a key naming another feed, or a menu, is ignored.
- A feed's change eases in and never jumps: a weather feed's over 10 minutes, so it rolls in like real weather, `daylight.sun`'s over 90 s; switching Live on or off glides like any other change of setting. A feed that goes round (`daylight.sun`: 2 is the next day's 0) eases the short way and can pass the end of its range, so read it modulo its period (`mod(u_sun, 2.0)`).
- Offline, or before the first answer, the sliders draw the scene. The web preview has no feeds: the scene works by hand there.
- An added scene can't take feeds yet: the app refuses one that declares any in its scene.json.

## Check it

Run `npm run preview` in your scene's folder (`mm-scene preview`): it shows the scene with its controls and demo music,
and prints any shader error on the page. `mm-scene check --quick` renders it headless and fails on a compile error or a
flat frame; `mm-scene check` runs every check and converts it to Metal, and `mm-scene pack` makes the `.mmscene`.

The starter's `scene.js` is a worked example of a calm scene.
