# Built-in scenes only, today

An added scene can't use anything on this page yet: the app refuses a package that asks for it, and `mm-scene pack`
and `mm-scene check --strict` refuse it too (a plain `mm-scene check` warns, E1, so a draft can keep it). Each feature
leaves this page the day the app can grant it to an added scene. What an added scene can do is in
[The Magic Scene™ API](scene-api.md) and the shader contract ([vendor/scene-contract.md](../vendor/scene-contract.md)).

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

## Built-in scenes

Motion Magic's own scenes are checked by the same rules. A few things are theirs alone for now: a param's own clock
(`drift`, the shader contract's [A param's own clock](#a-params-own-clock-built-in-scenes), below),
images, and exceptions to a rule granted one by one (`BUILT_IN_EXCEPTIONS` in `lib/catalog.mjs`). A package
can't carry images yet, nor `drift`: `check` refuses either (E1), as it does a package that says `builtIn`, and so does
the app.

## Agents, touch and location

These three rights are in the Rights table of [The Magic Scene™ API](scene-api.md#rights-capabilities), marked
"built-in only". In full:

- **`agents`:** runs a small JavaScript brain each frame (creatures that remember where they are), sandboxed: no
  network, files, clock or DOM. It needs the app with scene brains (the koi pond's draft).
- **★ `touch`:** feels clicks on the desktop picture and Feed actions, through its brain (needs `agents`).
- **★ `location`:** lets the app use your approximate location (about 1 km) for the weather and daylight feeds. The
  scene never sees it.

The app can't run a brain from a package yet, nor drive feeds for an added scene, so `mm-scene pack`,
`mm-scene check --strict` and `--listing` refuse a scene that asks for any of these.

## Feeds

A feed is a live value the app computes and lays over one of the scene's own params; the user's slider is the fallback
when the feed is off or offline, and the value always eases (never jumps). The scene just reads its param uniform, so
it works by hand in the preview.

| Feed | Range | Needs |
|---|---|---|
| `clock.day` | 0 midnight to 1 the next midnight | |
| `clock.hour` | 0 to 24 | |
| `sky.moonPhase` | 0 new, 0.5 full | |
| `daylight.sun` | 0 sunrise, 1 sunset, 2 the next sunrise | `location` |
| `weather.cloud`, `rain`, `snow`, `hail`, `lying`, `ice`, `storm`, `fog`, `heat`, `tornado`, `severe` | 0 to 1 (`tornado`: a watch 0.25, a warning 1; `severe`: one storm flag 0.4, two 1) | `location` |
| `weather.wind` | -1 (to the left) to 1 (to the right) | `location` |

The app computes `daylight.sun` and the `weather.*` feeds today (built 2026-10-19, for the Weather scene); a scene asking
for another keeps its slider. The rest of this section is how they work.

- **Once for every scene.** The app works the feeds out once (LiveFeedCenter), while a scene on show (the desktop's, the
  screen savers' or the Music Saver) is set to Live, and hands one snapshot to every view; the macOS screen saver
  reads it from `feeds.json` beside the settings, a file only you can read.
- **Live or Manual.** A scene that takes feeds gets a Live / Manual switch on its settings card, Manual by default.
  Live lays the feeds over the sliders, which show the live values grayed; touching a slider or a preset goes back to
  Manual from the values on show. It is kept as `scenes.<id>.live`.
- **Where.** Asked only when Live is first turned on; city precision; rounded to 0.01° (about 1 km); sent only to
  Open-Meteo and, in the US, the National Weather Service; never written to disk.
- **The weather.** Open-Meteo's current weather every 15 minutes: the WMO weather code, cloud cover, rain, showers and
  snowfall (as hourly rates), snow depth, temperature and feels-like, wind speed, gusts and direction, visibility. Each
  code draws at least what Weather's own preset of that weather does (Light rain, Downpour, Thick fog), raised by the
  measured rates. Wind is its strength across the screen (a 65 km/h gale is 1), to the left or right as the scene looks
  south: from the west, to the left. Heat runs from 28 °C feels-like (0) to 40 °C (1); frost from 1 °C to -6 °C (0.6).
- **Alerts (US).** The NWS's alerts in force: a tornado watch 0.25 and warning 1 (`weather.tornado`); storm flags
  (`weather.severe`) for alerts about storms, wind, snow, ice or flash floods: 0.4 for a watch or a warning not yet
  begun, 1 for a warning in force. A severe thunderstorm or tornado warning also raises thunder, and hail by its size.
  Heat, cold, fire and river flood alerts raise nothing, so a sunny day under a heat warning stays sunny.
- **The sun.** `daylight.sun` from Open-Meteo's sunrises and sunsets, yesterday to two days ahead.
- **Easing.** A change in a feed eases in and never jumps (a weather feed over 10 minutes, the sun over 90 s), worked
  out from the snapshot's times, so every view shows the same value at the same moment. Switching Live on or off glides like any other change of setting (about a
  second). A feed that goes round (`daylight.sun`) eases the short way and may pass its range's end; read it modulo its
  period.
- **Offline.** A failed fetch retries after 1, 2, 4 and 8 minutes, then every 15. The last snapshot stays, also across
  a relaunch; weather three hours old eases back to the sliders, and the sun does once its last known sunset passes.
- **The scene file.** A built-in scene names its feeds in scene.js (`feeds: { sun: "daylight.sun", cloud:
  "weather.cloud" }`, the shader contract's
  [Live feeds](#live-feeds-built-in-scenes), below); `mm-scene` drafts the manifest's `feeds` from it.
- **Credit.** Open-Meteo's data is CC BY 4.0: Settings credits it under the switch while Live shows its weather.

## From the shader contract

The shader contract's sections for built-in scenes, taken from the app's own copy of the contract.

<!-- contract:built-in:start -->
Built-in scenes only: the host also gives these.
```glsl
uniform float u_<key>Drift;   // built-in sliders with drift only: the param's own clock, 0 to 1, read as fract(k * D) or TAU * k * D with a whole k (A param's own clock, below)

// Built-in scenes with images only (images: [...], below):
uniform highp sampler2D u_image0, ..., u_image11; // one per image, in order (past four: only those the pass reads)
```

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

## Passes and tables (built-in scenes)

Passes and tables are for Motion Magic's own scenes only, for now: `mm-scene check` refuses a package that lists
`passes`, and its scene API's header declares none of their uniforms.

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

A built-in scene can have the app drive some of its sliders from live data: `feeds` in the `registerScene` call, each param key mapped to a feed from the scene API's list (Feeds, on this page). Weather's are every control: `sun: "daylight.sun"`, `cloud: "weather.cloud"` and so on.

- Settings shows a **Live / Manual** switch on the scene's settings card. Manual (the default) is the sliders as ever. Live lays the feeds over them: the sliders show the live values, grayed, and touching one or a preset goes back to Manual from the values on show. Live is kept as `scenes.<id>.live`.
- The app works the feeds out once for every scene that asks, and only the feeds it computes count (today `daylight.sun` and the `weather.*` feeds); a key naming another feed, or a menu, is ignored.
- A feed's change eases in and never jumps: a weather feed's over 10 minutes, so it rolls in like real weather, `daylight.sun`'s over 90 s; switching Live on or off glides like any other change of setting. A feed that goes round (`daylight.sun`: 2 is the next day's 0) eases the short way and can pass the end of its range, so read it modulo its period (`mod(u_sun, 2.0)`).
- Offline, or before the first answer, the sliders draw the scene. The web preview has no feeds: the scene works by hand there.
- An added scene can't take feeds yet: the app refuses one that declares any in its scene.json.
<!-- contract:built-in:end -->
