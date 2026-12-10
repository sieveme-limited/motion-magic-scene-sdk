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

A scene may also set `music: true` (it is listed as reacting to music, marked ♪) and `feedback: true` (it can read its own previous frame; see below). `stereo: true` adds `audioWaveL(x)` and `audioWaveR(x)`, the left and right channels on the same trigger and scale as `audioWave` (scope). A scene without `music: true` never moves with the music, whatever Follow the music says, and the app's Automatic listening ignores it; `noMusic: true` (smoke) says so too and is no longer needed. `ownMusic: true` is for a scene that hears the music and draws it its own way: Follow the music never speeds it up or pulses the whole picture's light with the beat (scope). `fullRate: true` draws it on every refresh on the Mac, never at the Power divisor or a lower rate; Auto lowers its detail instead (scope). Every scene but a ♪ one is drawn at every screen pixel on a Retina screen, as Full resolution would, except on battery or in Low Power Mode (Josh: all scenes sharp; only high movement and audio get an exception): `sharp: false` opts a scene of fast, soft motion out, and `sharp: true` opts a ♪ scene in. Make it cheap enough for that (work out per-frame things once a frame, in a stateless brain: Brains, in docs/built-in-only.md); Auto detail draws a scene that isn't smaller. `noTemporal: true` keeps a scene of crisp cut-outs moving across it off MetalFX temporal upscaling when it is drawn smaller than the screen, which would smear them (paper strata, weather). `adaptiveDraw: { maxGapMs: 100 }` lets the Mac draw a calm scene less often while its motion is slow, as seldom as once in that many milliseconds (34 to 1000), blending between the frames it draws (smoke, silk); set it only on a scene with nothing that lasts less than the gap (a flash, a spark, a cut), as one could fall between two drawn frames. Today the Mac goes no further than 100 ms whatever the scene allows, and 67 ms while it upscales the frames. `fast: { rain: 0.01 }` in the block names the scene's own sliders that bring something small and fast the measure could miss (a streak of rain, a thin ribbon, a bolt), each with a line: while the magnitude of one's value is over its line, the scene is drawn at its fixed rate (weather). A fullRate scene may carry the block: it is drawn on every refresh unless its measured motion is slow, and then no further apart than `maxGapMs` (weather: 34, so every second or fourth refresh at 120 Hz); a noTemporal one may too, and is still never temporally upscaled. A music or feedback scene, or one with a brain that steps (init, step, write), is always drawn at the fixed rate, so the checks refuse the block there. Wrap the file in `(function () { ... })();` if it declares top-level `const` or `let` names, because every scene file shares one global scope.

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
- **Metal on the Mac:** the Mac app draws the desktop and screen saver with Metal at the display's full rate (120 fps on the G9). `mm-scene check` converts your `frag` (GLSL to SPIR-V to Metal) and holds it against your package's `metal/`, and `mm-scene pack` writes `metal/<id>.metal` and `.json`; the app skips a scene whose Metal version no longer matches its `frag`. Both need `glslangValidator` and `spirv-cross` (`apt install glslang-tools spirv-cross`, or `brew install glslang spirv-cross`). Keep to what GLSL ES 3.00 and GLSL 4.50 both accept: no extensions, no `#version` or `precision` lines of your own, float literals written as floats (`1.0`, not `1`), and no texture sampling of your own (use `prevFrame`, or a built-in scene's own images: Images, in docs/built-in-only.md).
- **Time:** use only `u_phase` / `u_time`. A scene that is a seamless loop in the phase (time only as cos and sin of whole multiples of 2π·u_phase, as all five concepts already are) never shows a seam, however long it runs. Do not read the clock or keep state between frames. Motion whose speed follows a slider (Weather's clouds with the wind) runs on that slider's own clock instead (A param's own clock, in docs/built-in-only.md).
- **Move by time, never by frame count** (motion timing, Josh 2026-10-19): everything must move the same distance in the same time at any frame rate and after any frame history (a frame can come a 120th of a second after the last, a 30th, or a quarter second after a stall). A scene drawn from `u_phase` and `u_time` alone does by construction. A feedback scene scales every per-frame move, zoom, turn and fade by `u_dt` (and takes a long frame in short steps where its motion bends from place to place: warp's ripple), and weights each frame's light by how long it stands for (`1.0 - pow(1.0 - a, u_dt * 120.0)` for an opacity tuned at 120 fps). A brain is stepped in fixed ticks by every host (Brains, in docs/built-in-only.md), so it only has to move in `step`, never in `write`. `mm-scene check` (E13) holds every scene to this, as the app's own checks hold its scenes: a frame-counted scene fails, and `pack` refuses it.
- **Speed and the battery pause** are the host's. It advances the phase at the user's speed and eases it to a stop on battery (then stops drawing) and back up on power. A scene does nothing for this. A scene that moves too fast or too slow at the shared Speed can have a Speed of its own (Controls, below).
- **Color:** take every color from the six palette uniforms, never a literal, because the user can recolor them in settings. Brand defaults: ground #0a1428, raised #1b325b, blue #2d68bb, link #5b8fd6, cyan #06b6d4, orange #f87825. Fade orange in by opacity, not an RGB mix with blue.
- **Grain, vignette and brightness** are the host's, applied at native resolution after your pass, with the user's controls. Do not add your own film grain or vignette. Texture that is part of the look (paper fiber, glass reeds) stays in the scene.
- **Resolution:** you draw at a fraction of native size that the host lowers when a frame runs slow (to hold the display's frame rate), then scales up smoothly. Size everything relative to `u_res.y`, never in fixed pixels. If fine lines break up below some fraction, set `minDetail`.
- **Cost:** it runs all day on a 7680x2160 screen at 120 fps (Josh: "at least 120 FPS ... easy render"). The budget is the reference's cost per pixel at a detail of 0.5 or less: about 5 fbm calls of 4 octaves of 4D simplex per pixel. The SDK's yardstick, `vendor/reference.js`, is that workload with no scene's look, measured equal to Smoke as it was drawn before 2026-10-19 (the app's Smoke now looks its noise's hash and gradients up from tables, the same picture for less; the tables are compiled where `VULKAN` is defined, as the app's Metal is converted, or `GPU_TABLES`, as the SDK's checks define on a GPU, because software GL gives up on arrays that size); cheaper is better. Let the host's detail scaling carry the resolution (keep `minDetail` at 0.5 or below) rather than adding per-pixel work, and avoid loops longer than about 8 iterations around noise.
- **Changes glide (Mac app):** every slider, color, theme and Random reaches the shader as a glide of about a second, never a jump (Josh 2026-10-17): sliders move on a spring, colors in OKLab, and the frames rendered ahead give way so a change starts showing within a tenth of a second. So a scene must look right at every in-between value of a slider. A menu changes what is drawn rather than how much, so the app crossfades the whole picture over 1.5 s when one changes (the scene does nothing for it), unless it sets `crossfade: true`: then the shader also gets `u_<key>Mix`, each option's share of the picture while more than one shows, and blends the options' looks itself (smoke's Mood: sum each mood's weights by its share). The shares glide on the same spring as the sliders, so a change part way through a fade starts from the blend on screen. They are all 0 whenever one value shows alone, which is also all the web preview gives. A slider with its own clock changes how fast the clock goes, never where it is, so motion on it slows, stops and turns with the slider (A param's own clock, in docs/built-in-only.md).
- **Controls:** keep them few (two to five) and meaningful; the shared ones (scene, speed, brightness, grain, vignette, palette, pause on battery) are already there. Defaults are the look Josh chose in your concept. A control that only matters for some values of a menu says so with `when: { <menu key>: [values] }`, and Settings and the preview show it only then.
- **A Speed of its own:** a slider marked `pace: true` is the scene's own Speed, for a scene whose natural pace differs from the others' (Ocean: `{ key: "pace", label: "Speed", min: 0.25, max: 2, step: 0.05, default: 1, pace: true }`, so its beach can keep its natural pace while the others run faster). The host multiplies the scene's clock by its value, held to the slider's range, on top of the Look's Speed and the theme's `look.speed`, exactly as those work: the phase advances that much slower or faster and `u_dt` is that much shorter or longer, so the scene still moves by time (motion timing, above). The value comes from the default, the theme's `params` and the user's slider like any param's, and changes glide in. At most one per scene, a slider (not a menu) with `min` above 0, so the scene never stops; the shader needn't read it.

## What an added scene can't do yet

The sections below describe some things only Motion Magic's own scenes have for now. Each is a "not yet", not a promise
of when. The sections themselves are in docs/built-in-only.md:

<!-- not-yet:start -->
| What | | What the app does | What mm-scene says |
|---|---|---|---|
| `agents` | Runs a small JavaScript brain each frame (creatures that remember where they are), sandboxed with no network, files or clock. | Refuses the scene. | A plain check warns (E1, "built-in scenes only today"); pack and check --strict refuse it. |
| `touch` | Feels clicks on the desktop picture (and Feed actions) through its brain. | Refuses the scene. | A plain check warns (E1, "built-in scenes only today"); pack and check --strict refuse it. |
| `location` | Uses your approximate location (about 1 km) to work out the weather and daylight. The scene never sees it; only the feeds below reach it. | Refuses the scene. | A plain check warns (E1, "built-in scenes only today"); pack and check --strict refuse it. |
| Live feeds | Live values the app lays over a param (time of day, weather): `clock.*`, `sky.moonPhase`, `daylight.sun`, `weather.*`. | Refuses the scene. | A plain check warns (E1, "built-in scenes only today"); pack and check --strict refuse it. |
| Images (`images`) | PNG images the shader samples (`u_image0` to `u_image3`). | Never loads them; a bundle can't carry them, and one whose Metal reads a texture but its previous frame is refused. | E1 refuses a definition that lists any; E2 fails a shader that reads one (its scene API's header declares none). |
| A param's own clock (`drift`) | A slider's `drift`, a clock that moves with the slider's value (`u_<key>Drift`). | Refuses the scene. | E1 refuses it. |
| Coarse fields (`coarse`) | A `coarse` pass worked out every few pixels before the scene's own (`u_coarse`). | Draws the scene without its coarse pass; a bundle can't carry one. | E2 fails a shader that reads `u_coarse` (its scene API's header declares none). |
| Passes and tables (`passes`) | Tables and layers drawn before the scene's pass (`pass<Id>(uv)`). | Draws the scene without them; a bundle can't carry them. | E1 refuses a definition that lists any; E2 fails a shader that reads one (its scene API's header declares none). |
| Volumes (`volumes`) | 3D textures from PNG atlases (`u_volume0`). | Never loads them; a bundle can't carry them. | E1 refuses a definition that lists any. |
<!-- not-yet:end -->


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
- After a scene's own presets, Settings offers **Save…**: the user names the current values of every control, and the mix is kept as `savedPresets.<id>` (a list of `{ name, params }`), shown after them and deleted from its context menu.
- **`presetMenu: "View"`**: the presets as one titled menu row (24 characters at most), Custom when none matches. A preset's `group` titles its section there.
- Presets are data only: a change needs no Metal conversion. The app clamps anything out of range and drops a preset that names no control; `mm-scene check` reports both (E1).


## Check it

Run `npm run preview` in your scene's folder (`mm-scene preview`): it shows the scene with its controls and demo music,
and prints any shader error on the page. `mm-scene check --quick` renders it headless and fails on a compile error or a
flat frame; `mm-scene check` runs every check and converts it to Metal, and `mm-scene pack` makes the `.mmscene`.

The starter's `scene.js` is a worked example of a calm scene.
