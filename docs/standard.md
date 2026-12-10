# The standards

Every check a scene must pass, by id. The package and its manifest are in [The Magic Scene™ API](scene-api.md).

Every requirement is a program's check (decided 2026-10-17: enforced, or at least testable, before any manual review).
Each has an id from the vetting standard, by type: E for every scene, A for Ambient, M for Music, H for High
performance. Every message in a report starts with its id, and the report ends with a row of them (✓ passed, ✗ failed,
! warned, · measured elsewhere or not run). `mm-scene standard` lists them and `mm-scene standard E7` explains one:
what it measures, its limits and how to fix it; `mm-scene check --only E7,M7` runs just those. Errors stop `pack`; warnings should be fixed before a listing. A scene's checks run on your own machine, never on a
CI pipeline (decided 2026-10-17, for cost).

**Scenes move by time, never by frame count** (E13; decided 2026-10-19: frame-rate insensitivity of motion is a
constant across all scenes). A frame can come a 120th of a second after the last, a 30th, or a quarter second after a
stall, and a scene must be in the same place either way: scale every per-frame move, zoom, turn and fade by `u_dt`
(`pow(1.0 + zoomPer60th, u_dt * 60.0)`, a turn of `ratePer60th * u_dt * 60.0`), weight each frame's light by how long it
stands for. A brain is stepped in fixed ticks by every host, so it only has to move in `step`, never in `write`
(Brains, in [Built-in scenes only, today](built-in-only.md#brains-agents)). The Mac app holds every
built-in scene to the same rule with the same measure, and its own clock to the wall clock however its refreshes come.

**Speed is the app's.** It advances a scene's clock at the user's Look > Speed, times its theme's `look.speed`. A scene
whose natural pace differs from the others' can have a Speed of its own: a slider marked `pace: true` (Ocean's is
`{ key: "pace", label: "Speed", min: 0.25, max: 2, step: 0.05, default: 1, pace: true }`). Its value, from the default,
a theme's `params` or the user's slider like any param's and held to its range, multiplies the clock for that scene on
top of the other two, exactly as they do: the phase advances that much slower or faster and `u_dt` is that much shorter
or longer, so a scene that moves by time still does (the preview's Speed works the same way). A scene has at most one,
and it is a slider with `min` above 0, so the scene never stops; the checks (E1) refuse anything else, and the app takes
only such a slider as one.

The thresholds are in `lib/standard.mjs` (`LIMITS`). They are set on the scenes Josh has signed off, so those pass, and
on broken versions of them, so those fail: smoke for Ambient, scope's sieveme look for Music. A script in the Motion Magic
repo re-runs that calibration. High performance has no signed-off scene yet, so its limits are provisional;
a scene that isn't vetted is never a yardstick.

<!-- standard:start -->
**Every scene**

| Id | Rule | How it's checked |
|---|---|---|
| E1 | Contract | The manifest is complete and consistent; it declares every right it uses and uses what it declares; scene.js loads in a sandbox with only `Ambient.registerScene` (a world of its own, in a child process that can't touch the machine), registers the same definition every time it runs (`pack` freezes it) and its id is scene.json's; at most 12 controls; a menu's options each have their own label; the definition within the app's bounds (the contract's frozen definition), so the app takes what pack makes; a brain that can't be checked for NaN and for giving the same result twice in its time fails; `colourNames` (a Themeable scene's name for what each palette color draws, which Settings labels its color pickers with) uses palette roles, at most two words each, each its own; a color the shader draws with but doesn't name, or names but never reads, warns |
| E2 | Builds the same everywhere | GLSL both dialects accept (no `#version`, `precision`, own uniforms or textures, GLSL 4.50 reserved words); the Metal conversion succeeds; not flat in silence; no NaN or infinity at its defaults, with every slider at its maximum and with every slider at its minimum, each also with no time passing (`u_dt` 0, as the app draws a still), drawn into a float target with `pow` as the Mac's Metal draws it (`powr`: NaN for `pow(0, 0)` and a negative base, unless the exponent is a whole-number literal); a built-in scene's committed Metal matches the converter |
| E3 | Same look at any frame rate | The same 10 s drawn at 30, 60 and 240 fps against 120 fps, for every theme that changes the drawing: the final frames differ by over 2/255 warns, over 4/255 fails; a feedback shader that never reads `u_dt` fails. A scene too slow to check at full size is checked tiny and fails only at 3× the limit |
| E4 | Palette only | vec3 color literals warn; with every palette color swapped, over 15% of the picture keeping its color fails; with every palette color gray, over 2% still tinted fails |
| E5 | Orange by opacity | With sieveme, at four moments: under 0.5% of the picture in patches of muddy copper. Orange faded in by opacity over the ground, the raised color or anything between stays on the line toward orange; a copper pixel well off every such line, toward blue, is orange mixed with a blue. It counts where such copper fills at least half the square around it (a twelfth of the frame's height across, 5 px at least): orange light along a glowing line over navy (scope's trace) has copper's colors too, but reads as light, not as a muddy patch |
| E6 | Nothing clips | At the defaults: under 0.1% of pixels at 255 in any channel. With every slider at its maximum at once, a corner nobody sets, over 0.1% warns |
| E7 | **Flash safe** (seizure safety) | 10 s at 60 fps, WCAG 2.3.1: general flashes (0.1 in relative luminance with the darker side under 0.8) and saturated red flashes, over 25% of any field a 12th by a quarter of the view: more than 3 a second fails, 2 warns, sudden jumps warn. At the defaults, at the extremes and with every feed at its wildest, in a 32:9 frame in the sieveme palette; and in a 16:9 frame in every theme (the extremes and wild feeds at the default theme), where the field is a fixed fraction of the frame and so spans half as much of the scene: a flash too small to count at 32:9, or one only a theme's colors or params bring out, fails there. Errors name the theme and the frame (`E7 theme "dusk", 16:9: …`). Small slow blinks pass by area |
| E8 | Themes | A Themeable scene has at least six (`pack`), sieveme first with params equal to the defaults; `defaultTheme`, if given, names one of them (warns on a scene that isn't Themeable, where it does nothing); each palette within 40° of the harmony it names; with a style menu, no two themes that only recolor; every theme draws a picture |
| E9 | Random stays readable | 24 Random palettes, four of each harmony, made as the app makes them (the same every run): the 95th to 5th percentile luminance contrast keeps at least 50% of what it has with sieveme and never falls under 1.15:1. Eight Remixes of sieveme (its colors in new roles, ground and raised from the three darkest, as the app does it) are held to the same, as a warning for now |
| E10 | Size and Detail | `minDetail` 0.5 or less; SSIM at least 0.95 between two sizes and at least 0.9 between Detail 0.25 or 0.5 and Detail 1. Drawn at 1920 px wide, then half and Detail sizes of that, on every machine; where those would take over 60 s here they are drawn smaller, and then, or when the scene is too slow for full runs, they fail only under 0.7 between sizes and 0.7 against Detail 1, and otherwise warn |
| E11 | Host owns finishing | No grain, vignette or brightness params and no vignette in the shader (errors); grain, brightness or exposure in the shader warns |
| E12 | Cost scales with Detail | `mm-scene bench`: at Detail 0.5, at most 35% of Detail 1's GPU time |
| E13 | **Motion timing**: moves by time, never by frame count | Everything moves the same distance in the same time at any frame rate and after any frame history. A scene moved by `u_time` and `u_phase` alone passes by construction. A brain is run for 10 s at 120, 60 and 30 frames a second, unevenly (1 to 4 120ths of a second apart) and through a 250 ms stall, stepped in the hosts' fixed ticks (a 120th of a second each) and written every frame as they do: any value ending over 0.2% (of its size, at least 1) from the 120-a-second run fails (one that moves only in `step` lands exactly; one whose `write` changes what it keeps counts frames). A feedback scene's carried-over picture is followed: a texture put in as its previous frame has to go the same way in the same time (0.13 s, shorter for one that moves too far to follow) at 120, 60 and 30 fps, uneven and in one long step; over 5% of the blocks that can be followed in both moving more than 0.75 px another way fails. Music scenes also with steady music. What a scene draws over its trails, and how they fade, is taken out, so only motion counts, never a look |
| E14 | Provenance (with --listing) | With --listing only: scene.js carries signs of code ported from another site (Shadertoy's mainImage and iTime, iResolution, iMouse, iChannel0-3, iFrame, iTimeDelta, iDate; a shader-site address; a Creative Commons license; a License or SPDX line naming a license other than scene.json's). A warning, never an error: the signs are heuristics. |

**By type**

| Id | Rule | How it's checked |
|---|---|---|
| A1 | Calm pace | How much changes between frames 1 s apart, against the reference (Smoke's pace) drawn the same way: 0.5× to 2× (under 0.5× warns), and its fastest region at most 2× the reference's fastest |
| A2 | Seamless loop | A stateless scene draws the same at phase 1 as at phase 0 (within 1/255); one with state never jumps |
| A3 | Interpolates cleanly | Drawn at 30 fps and blended up to 120, the in-between against the truly drawn frame: within 2/255 over the frame and 6/255 in its worst region (double edges). Not for a `fullRate` scene: the app draws it on every refresh and never blends it |
| A4 | Cost | `mm-scene bench`: GPU time at 3840x1080, Detail 1, at most 1× the reference's (Smoke's cost) on the same Mac |
| A5 | Music or not, declared | The app never gives it the music, whatever Follow the music says; to move with the music, make it a Music scene. `noMusic` on a scene that uses the music fails |
| M1 | Never under 60 fps | `mm-scene bench`: 95th percentile GPU time at 3840x1080 under 3.5 ms at Detail 0.5 and 8.3 ms at Detail 1, at the defaults and at its most extreme look. `mm-scene check` estimates it against a budget of 0.6× the reference (Smoke's cost) per pixel |
| M2 | Drawn every refresh | `music: true` and the `music` right; the app then draws it every refresh with a 30 ms buffer (the app's own test) |
| M3 | Picture keeps up with sound | The Test signal rests 0.3 s and starts again (so the app's "music is playing" ease is up), drawn at 120 fps against the same frames with the rest going on. Averaged over the pixels that answer most, at least 6% of each one's first 0.1 s of answer shows one frame (8 ms) in: drawn straight from the music shows about 12% (the app's analysis window is still filling), 30 ms of smoothing of its own about 1%. A trail that builds its light over frames looks the same to a program, so under 6% it fails only when the picture has answered less than 15% of its detail by 0.1 s, and otherwise warns: judge the onset by eye. A picture that barely changes at all in that 0.1 s (1% or less) only warns; M5 judges whether it moves with music |
| M4 | Alive in silence | Not flat, and never frozen: at least 0.01× the reference's pace (Smoke's) with no music (scope, signed off, breathes at about 0.02×) |
| M5 | Loud and quiet | The Demo rhythm changes at least 3% of its detail; at -40 dBFS still at least 2%; at full scale it doesn't clip (E6's limit, 0.1% of pixels) |
| M6 | Stereo, if declared | With `music.stereo`: the same sound on the left only and on the right only draws differently, by at least 5% of its detail |
| M7 | Beat safe | E7 with 180 bpm sixteenths and with the Demo rhythm, each with its exact grid, in a 32:9 frame in the sieveme palette and in a 16:9 frame in every theme (an API 2 scene that flashes from `u_grid.x`, once a beat, flashes about 2 times a second at 118 bpm and 3 at 180) |
| M8 | Same look with music at any frame rate | E3 with the Demo rhythm |
| H1 | Smooth (provisional limits) | The app measures it on glass; `mm-scene bench` reports its cost, and `mm-scene check` estimates it against a budget of 3× the reference (Smoke's cost) per pixel |
| H2 | Pays for quality only (provisional limits) | A declared right it doesn't use fails; turning trails or the brain off must change at least 2% of its detail |
| H3 | Busy guard (provisional limits) | The app's own test |
| H4 | Memory (provisional limits) | A brain's state stays the same size over 10 minutes (at most 2× what it starts with, and under 1 MB); uniforms under 16 KB |
| H5 | Detail rescue (provisional limits) | `mm-scene bench`: at least 1.8× faster at Detail 0.5 |
<!-- standard:end -->

The music the checks play is the app's own analysis (`lib/audio-sim.js`, a port of `AudioAnalyzer.swift`) fed by its
Test signal and Demo rhythm, plus a 180 bpm track; nothing ever asks macOS for the microphone or system audio. The
grid is the app's beat tracker's, heard from the sound as the app hears it: it finds 120, 118 and 180 bpm with bar 1 on
each source's first beat, and `u_lock.x` rises over about 2 s once it's sure (from about 3 s in) and falls over about
1 s in silence. Where it isn't sure (no steady beat, speech) the lock stays low, so an API 2 scene must look right at
lock 0 too (the checks' silent runs see that). The stems stay 0 (`u_lock.y` 0) until the app hears them.

**Measured on a Mac's GPU.** `mm-scene check` without a GPU draws in software GL: the same pictures, but costs are
only estimates, so E12, A4, M1 and H5 are measured by `mm-scene bench` on a Mac:

```sh
mm-scene bench --builtin smoke,scope   # in the app (the app's --bench): the real Metal shaders, timed by the GPU
mm-scene bench path/to/scene --browser # any scene, in Chromium on the Mac's GPU (Metal through ANGLE)
```

`mm-scene check --gpu` enforces them in Chromium on the GPU, at the scene's defaults: its GPU time at 3840x1080 against
the reference's (Smoke's cost), and at 1920x540 (Detail 0.5) against its own. It times the GPU's work alone: the frame's passes drawn
again, each to a target other than the last's (an Apple GPU skips shading an opaque draw that a later one in the same
pass covers), for at least about 25 ms a run, the median of five runs. A frame's JavaScript and its wait are as long as
a cheap scene's whole frame, so timing frames one by one made smoke 1.7 times itself on an M5 Max. It agrees with the
app's `--bench` to a few hundredths of smoke.

Each scene is timed at 3840x1080 (half the G9) at Detail 1, 0.5 and 0.25, at its defaults and at its most extreme
look, with the yardstick timed alongside: `vendor/reference.js`, an art-free shader with the workload of smoke as it was
drawn before 2026-10-19 (5 fbm calls of 4 octaves of 4D simplex a pixel), measured equal to smoke's cost and pace, which
the budgets were set against (the app's own smoke now draws the same picture for less). The field at a Detail is the app's (`MetalRenderer.fieldSize`): the
width times the Detail, rounded to a multiple of 8 (at least 16), and the height from it at the same aspect. Every look
is drawn in no theme, the same in the app and in Chromium: the defaults are the definition's own values, never those of
its `defaultTheme` (a theme's `params` can differ from them), and each other look sets its params over them, all in
sieveme's colors. The limits were set on smoke and scope timed this way, and a theme's params stay within the ranges
the extreme looks below screen.

The most extreme look is found the same way in the app and in Chromium. The candidates, in order: **sliders max**
(every slider shown at the defaults at its maximum, menus at their defaults), **sliders min**; then for each menu, each
option other than its default in options order, **`<key>=<option label>, sliders max`** and **`…, sliders min`**, with
the sliders shown under that option (`when`) at their maximum or minimum. Sliders not shown keep their defaults. At
most 64 (more sets `extremeCapped`). Each is screened at Detail 1 for 24 frames (the median). Then, for each menu marked
`crossfade`, one more: half-way through a fade between its two costliest options among its first 8 (only those have a
share in `u_<key>Mix`). Every option's cost is the costlier of its two looks: the default's are sliders max and sliders
min, another option's its own two, matched by the option's place in the menu, never by its label. A tie goes to the
earlier option, and within an option to the earlier look. It is drawn at the costlier option with the sliders of its
costliest look and `u_<key>Mix` 0.5 at each of the two options, named
**`<key>=<costlier label>+<other label> mid-fade, sliders max`** (or `min`), and screened too. The slowest screened
look (the earlier on a tie) is timed in full as the extremes, and the report names it (`extremeLook`). A scene too slow for software GL (scope draws at about a quarter of a second a frame
there) is checked at a few dozen pixels with shorter runs, and says so: there a line covers whole pixels, so E3 fails
only at three times its limit and E10 only under 0.7, and otherwise warns. E10's frames are the same width on every
machine; only where a machine would take over a minute to draw them are they drawn smaller, and E10 relaxes the same way. `mm-scene check --gpu` on a Mac runs them
in full and decides.

**Not a program's to judge.** H1's smoothness on glass and H3 (the app measures those), M2's buffer (the app's), and
for H2 whether a scene's CPU or Neural Engine work buys quality. Partly: M3's onset in a scene with a trail (a
trail building its light and smoothing on the attack look the same; only a picture that hardly answers fails), and
E5's muddy copper in thin wisps (only patches count). After every check passes, Josh's eye test: the look he
signs off (which then stays exactly as signed off), texture at viewing distance, orange with a real presence, and the
feel on the G9.

**Checking a scene you didn't write.** The checks run the scene's own JavaScript (scene.js and its brain) and draw its
shader. scene.js runs in a JavaScript world of its own (no code built from strings, no WebAssembly), inside a child
Node process under Node's permission model: it can't write files, read anything outside the SDK's `lib/`, start
processes, workers or native code, or see your environment. Its brain is checked in that same world, and only plain
text comes out of it. Loading, reading the definition and checking the brain each have a time limit, and the child is
killed if it runs over them all together or prints more than 16 MB; scene.js over 1 MB and a shader over 256 KB are
refused. The drawing checks draw the frozen definition, never scene.js (a scene with a brain loads it, for the brain
alone, and there it runs outside the sandbox: see [Rights](scene-api.md#rights-capabilities)), in a Chromium page that can reach only the checks' own
server: no other requests, WebSockets or service workers, and a content security policy on every page. The live preview answers only `127.0.0.1` and `localhost`. A
scene that got out of its world could still reach the network from the child process, and a scene built to fool the
checks may fool them: they are evidence about a scene, not proof against one. Review someone else's scene as a
separate macOS user or in a virtual machine, never with a signing key on the same account, and never run
`npm install` or a package's scripts from it. `mm-scene check their-scene.mmscene` checks a bundle as it is: its
hashes and frozen definition, then the package unpacked into a temporary folder, its rules, Metal and drawing checks
all of the bundle's own `scene.def.json` (what the app loads), not another run of its scene.js. `verify`, `check`,
`sign` and `install` look at a `.mmscene`'s type and size before reading it, as the app does, and refuse anything but a
file of at most 8 MB. A package folder's files (scene.json, scene.js, the README and license, preview.png, metal/) are
read the same way by check, pack, metal and the MCP server: only a plain file, never a FIFO, a device, a folder or a
link to a file outside the folder; pack and metal write only plain files in it, never through a link. Whatever a scene
or bundle says (a thrown message, a file name, an id) is printed with its control characters and bidirectional
overrides written out as `\uXXXX`, so it can't move the cursor, rewrite a line or set the clipboard in your terminal.

The house look (Josh's rules for every scene): slow and smooth, never distracting from the screen; colors only from
the six palette uniforms so themes, Random and the user's own colors all work; orange faded in by opacity, never an
RGB mix with blue; the house grain and vignette are the app's, not the scene's.
