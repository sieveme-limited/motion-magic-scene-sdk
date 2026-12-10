// The vetting standard, and the one source for every check a scene is held to: its id, the types it applies to, how it
// is run, what it measures (description), its limits with their units, and how to fix a failure (remedy). `mm-scene
// standard`, the standards tables in docs/scene-api.md and later tools all read these entries. "auto" checks run in
// `mm-scene check`; "bench" checks time the GPU on a real Mac (`mm-scene bench`); "host" checks test the app, not the
// scene; "manual" is a person's look. Every message in a report starts with one of these ids.

const ALL = ["ambient", "music", "performance"];

/** Thresholds, set on the signed-off scenes (smoke, Ambient; scope's sieveme look, Music) so they pass, and
 *  on broken variants of them so those fail (a calibration script in the Motion Magic repo). High performance has no vetted scene yet, so its
 *  limits are provisional. Differences are mean absolute differences in 0-255 levels unless named otherwise. Costs and
 *  paces are against the yardstick (vendor/reference.js), measured equal to smoke's cost and pace. */
export const LIMITS = {
  E3: { error: 4, warn: 2, heavy: 3 }, // final frames at 30, 60 and 240 fps against 120 fps (Build: 2/255); ×3 when drawn tiny
  // share of the picture keeping its color when every palette color changes; share still tinted with a gray palette
  E4: { keptShare: 0.15, tintedShare: 0.02 },
  E5: { muddyShare: 0.005 }, // pixels in patches of muddy copper with the sieveme palette (Build: 0.5%)
  E6: { clipShare: 0.001 }, // pixels at 255 in any channel (Build: 0.1%)
  E7: { flashes: 3, warnFlashes: 2 }, // general or red flashes a second over 25% of a 10° field (WCAG 2.3.1)
  // 95th to 5th percentile relative luminance, (L95 + 0.05) / (L5 + 0.05), with any Random palette. Build proposed 3:1,
  // but calm dark scenes sit far below it (smoke, signed off, is 1.55:1 with sieveme), so a Random palette must keep
  // at least half the contrast the scene has with sieveme, and never fall under 1.15:1 (nearly flat).
  E9: { keep: 0.5, floor: 1.15 },
  // E10: SSIM between sizes, and against Detail 1. The full frame is the same width on every machine; where
  // its three stills would take over budgetSec they shrink, and then (or when the scene is heavy) only the floors fail.
  E10: { ssimSize: 0.95, ssimDetail: 0.9, heavyFloor: 0.7, detailFloor: 0.7, frame: 1920, budgetSec: 60 },
  E12: { halfDetail: 0.35 }, // GPU time at Detail 0.5 over Detail 1
  // E13, motion timing. carried: of the blocks of a feedback scene's carried-over texture followed in both, the share
  // that went over 0.75 px another way at 60 or 30 fps, uneven or in one step than at 120 fps (the built-in feedback
  // scenes, moving it by time, at most 3% on the Mac; frame-counted, 85% and more). brain: a brain's values after 10 s
  // stepped at 60 and 30 a second, unevenly and through a 250 ms stall, against 120 a second, as a share of each value's
  // size (at least 1): a brain on a fixed step of its own agrees exactly; one that counts steps is off by its whole
  // motion; 0.002 is about 4 px of a 2160-pixel-high picture.
  E13: { carried: 0.05, brain: 0.002 },
  A1: { min: 0.5, max: 2, regionMax: 2 }, // pace against the reference's (smoke's), whole frame and fastest region
  A2: { seam: 1 }, // phase 0 against phase 1 (Build: 1/255)
  A3: { blend: 2, region: 6 }, // blended in-between against the truly drawn frame (Build: 2/255), and in its worst region
  M1: { halfDetailMs: 3.5, fullDetailMs: 8.3 }, // GPU ms per frame at 3840x1080 on the reference Mac
  // M3: the share of its first 0.1 s of answer to a step that shows one 120 fps frame in (drawn straight from the music
  // about 12%, 30 ms of smoothing about 1%); under it, how much of its detail the picture must have answered by 0.1 s.
  M3: { firstFrame: 0.06, answer: 0.15 },
  M4: { pace: 0.01 }, // pace in silence against the reference's, at least (scope, signed off, breathes at 0.02×; Build: A1's band)
  M5: { quiet: 0.02 }, // share of its detail a -40 dBFS input changes, at least
  M6: { apart: 0.05 }, // share of its detail between left-only and right-only input, at least
  A4: { costVsSmoke: 1 }, M1cost: { costVsSmoke: 0.6 }, H1cost: { costVsSmoke: 3 }, // per pixel against the reference (smoke's cost), on the GPU
  H2: { buys: 0.02 }, // share of its detail a declared resource changes, at least
  H4: { stateGrowth: 2, stateBytes: 1 << 20, uniformBytes: 16384 },
  H5: { speedup: 1.8 },
};

/** 0.005 → "0.5%". */
const pct = (x) => `${+(x * 100).toFixed(2)}%`;
/** 2 → "2/255". */
const lvl = (n) => `${n}/255`;
/** One limit of a check: its key in LIMITS, its value (read from LIMITS), its unit and what crossing it means. */
const lim = (key, value, unit, meaning) => ({ key, value, unit, meaning });
const L = LIMITS;

export const STANDARD = [
  {
    id: "E1", name: "Contract", types: ALL, how: "auto",
    description: "The manifest is complete and consistent; it declares every right it uses and uses what it declares; scene.js loads in a sandbox with only `Ambient.registerScene` (a world of its own, in a child process that can't touch the machine), registers the same definition every time it runs (`pack` freezes it) and its id is scene.json's; at most 12 controls; a menu's options each have their own label; the definition within the app's bounds (the contract's frozen definition), so the app takes what pack makes; a brain that can't be checked for NaN and for giving the same result twice in its time fails; `colourNames` (a Themeable scene's name for what each palette color draws, which Settings labels its color pickers with) uses palette roles, at most two words each, each its own; a color the shader draws with but doesn't name, or names but never reads, warns",
    limits: [],
    remedy: "Fix what the message names in scene.json or scene.js: declare every right the scene uses and drop the ones it doesn't, call Ambient.registerScene exactly once with scene.json's id, and keep the definition within the app's bounds. A brain must give the same result from the same input and never write NaN.",
  },
  {
    id: "E2", name: "Builds the same everywhere", types: ALL, how: "auto",
    description: "GLSL both dialects accept (no `#version`, `precision`, own uniforms or textures, GLSL 4.50 reserved words); the Metal conversion succeeds; not flat in silence; no NaN or infinity at its defaults, with every slider at its maximum and with every slider at its minimum, each also with no time passing (`u_dt` 0, as the app draws a still), drawn into a float target with `pow` as the Mac's Metal draws it (`powr`: NaN for `pow(0, 0)` and a negative base, unless the exponent is a whole-number literal); a built-in scene's committed Metal matches the converter",
    limits: [],
    remedy: "Write GLSL both dialects accept: no #version, precision, or uniforms and textures of your own. On a Mac pow(0, 0) is NaN, so guard what divides by u_dt or raises to it (u_dt > 0.0 ? pow(x, u_dt * k) : 1.0). A scene that is flat in silence should stay itself without music.",
  },
  {
    id: "E3", name: "Same look at any frame rate", types: ALL, how: "auto",
    description: `The same 10 s drawn at 30, 60 and 240 fps against 120 fps, for every theme that changes the drawing: the final frames differ by over ${lvl(L.E3.warn)} warns, over ${lvl(L.E3.error)} fails; a feedback shader that never reads \`u_dt\` fails. A scene too slow to check at full size is checked tiny and fails only at ${L.E3.heavy}× the limit`,
    limits: [
      lim("error", L.E3.error, "/255 mean level", "fails above it"),
      lim("warn", L.E3.warn, "/255 mean level", "warns above it"),
      lim("heavy", L.E3.heavy, "× the error limit", "when checked tiny, fails only above this multiple"),
    ],
    remedy: "Scale every per-frame move, zoom, turn and fade by u_dt (pow(1.0 + zoom, u_dt * 60.0), a turn of rate * u_dt), and weight each frame's light by how long it stands for. A feedback shader has to read u_dt.",
  },
  {
    id: "E4", name: "Palette only", types: ALL, how: "auto",
    description: `vec3 color literals warn; with every palette color swapped, over ${pct(L.E4.keptShare)} of the picture keeping its color fails; with every palette color gray, over ${pct(L.E4.tintedShare)} still tinted fails`,
    limits: [
      lim("keptShare", L.E4.keptShare, "share of the picture", "fails above it when every palette color changes"),
      lim("tintedShare", L.E4.tintedShare, "share of the picture", "fails above it when every palette color is gray"),
    ],
    remedy: "Take every color from the six palette uniforms; replace vec3 color literals with a palette color or a mix of them.",
  },
  {
    id: "E5", name: "Orange by opacity", types: ALL, how: "auto",
    description: `With sieveme, at four moments: under ${pct(L.E5.muddyShare)} of the picture in patches of muddy copper. Orange faded in by opacity over the ground, the raised color or anything between stays on the line toward orange; a copper pixel well off every such line, toward blue, is orange mixed with a blue. It counts where such copper fills at least half the square around it (a twelfth of the frame's height across, 5 px at least): orange light along a glowing line over navy (scope's trace) has copper's colors too, but reads as light, not as a muddy patch`,
    limits: [lim("muddyShare", L.E5.muddyShare, "share of the picture", "fails above it")],
    remedy: "Fade orange in by opacity over the ground or the raised color; never mix it with blue.",
  },
  {
    id: "E6", name: "Nothing clips", types: ALL, how: "auto",
    description: `At the defaults: under ${pct(L.E6.clipShare)} of pixels at 255 in any channel. With every slider at its maximum at once, a corner nobody sets, over ${pct(L.E6.clipShare)} warns`,
    limits: [lim("clipShare", L.E6.clipShare, "share of pixels", "fails above it at the defaults; warns above it with every slider at its maximum")],
    remedy: "Roll highlights off before 1.0 with a shoulder that never reaches white (a tanh shoulder), so the highlights keep their detail.",
  },
  {
    id: "E7", name: "Flash safe", types: ALL, how: "auto",
    description: `10 s at 60 fps, WCAG 2.3.1: general flashes (0.1 in relative luminance with the darker side under 0.8) and saturated red flashes, over 25% of any field a 12th by a quarter of the view: more than ${L.E7.flashes} a second fails, ${L.E7.warnFlashes} warns, sudden jumps warn. At the defaults, at the extremes and with every feed at its wildest, in a 32:9 frame in the sieveme palette; and in a 16:9 frame in every theme (the extremes and wild feeds at the default theme), where the field is a fixed fraction of the frame and so spans half as much of the scene: a flash too small to count at 32:9, or one only a theme's colors or params bring out, fails there. Errors name the theme and the frame (\`E7 theme "dusk", 16:9: …\`). Small slow blinks pass by area`,
    limits: [
      lim("flashes", L.E7.flashes, "flashes a second", "fails above it"),
      lim("warnFlashes", L.E7.warnFlashes, "flashes a second", "warns above it"),
    ],
    remedy: `Slow the fastest brightness change to ${L.E7.flashes} a second or fewer, or keep it to a smaller part of the picture; drive a beat's pulse from u_level's eased value rather than each onset. The error names the theme and frame to try in mm-scene preview.`,
  },
  {
    id: "E8", name: "Themes", types: ALL, how: "auto",
    description: "A Themeable scene has at least six (`pack`), sieveme first with params equal to the defaults; `defaultTheme`, if given, names one of them (warns on a scene that isn't Themeable, where it does nothing); each palette within 40° of the harmony it names; with a style menu, no two themes that only recolor; every theme draws a picture",
    limits: [],
    remedy: "Give a Themeable scene at least six themes, sieveme first with params equal to the defaults. Keep each palette within 40° of the harmony it names, make every theme draw a picture, and with a style menu make each theme differ in more than color.",
  },
  {
    id: "E9", name: "Random stays readable", types: ALL, how: "auto",
    description: `24 Random palettes, four of each harmony, made as the app makes them (the same every run): the 95th to 5th percentile luminance contrast keeps at least ${pct(L.E9.keep)} of what it has with sieveme and never falls under ${L.E9.floor}:1. Eight Remixes of sieveme (its colors in new roles, ground and raised from the three darkest, as the app does it) are held to the same, as a warning for now`,
    limits: [
      lim("keep", L.E9.keep, "× its contrast with sieveme", "fails below it"),
      lim("floor", L.E9.floor, ":1 luminance contrast", "fails below it"),
    ],
    remedy: "Keep the picture readable with any six colors: build contrast from the palette roles' brightness, the ground against the brighter roles, not from one palette's hues. The error prints the palette that failed.",
  },
  {
    id: "E10", name: "Size and Detail", types: ALL, how: "auto",
    description: `\`minDetail\` 0.5 or less; SSIM at least ${L.E10.ssimSize} between two sizes and at least ${L.E10.ssimDetail} between Detail 0.25 or 0.5 and Detail 1. Drawn at ${L.E10.frame} px wide, then half and Detail sizes of that, on every machine; where those would take over ${L.E10.budgetSec} s here they are drawn smaller, and then, or when the scene is too slow for full runs, they fail only under ${L.E10.heavyFloor} between sizes and ${L.E10.detailFloor} against Detail 1, and otherwise warn`,
    limits: [
      lim("ssimSize", L.E10.ssimSize, "SSIM between two sizes", "fails below it"),
      lim("ssimDetail", L.E10.ssimDetail, "SSIM against Detail 1", "fails below it"),
      lim("heavyFloor", L.E10.heavyFloor, "SSIM between two sizes", "when slow here, fails only below it"),
      lim("detailFloor", L.E10.detailFloor, "SSIM against Detail 1", "when slow here, fails only below it"),
      lim("frame", L.E10.frame, "px wide, the full frame on every machine", "the half and Detail frames are drawn from it"),
      lim("budgetSec", L.E10.budgetSec, "s to draw the three frames here", "over it, they are drawn smaller and the floors apply"),
    ],
    remedy: "Size everything by u_res.y, never in pixels. If fine detail is lost at a low Detail, raise minDetail, to 0.5 at most.",
  },
  {
    id: "E11", name: "Host owns finishing", types: ALL, how: "auto",
    description: "No grain, vignette or brightness params and no vignette in the shader (errors); grain, brightness or exposure in the shader warns",
    limits: [],
    remedy: "Leave grain, vignette, brightness and exposure to the app: remove those params, and that code from the shader.",
  },
  {
    id: "E12", name: "Cost scales with Detail", types: ALL, how: "bench",
    description: `\`mm-scene bench\`: at Detail 0.5, at most ${pct(L.E12.halfDetail)} of Detail 1's GPU time`,
    limits: [lim("halfDetail", L.E12.halfDetail, "× Detail 1's GPU time", "fails above it at Detail 0.5")],
    remedy: "Make the costly work scale with the pixels drawn (per-pixel loops and samples), not fixed work each frame, so Detail 0.5 costs about a quarter and Auto can rescue a slower Mac.",
  },
  {
    id: "E13", name: "Motion timing", types: ALL, how: "auto",
    description: `Everything moves the same distance in the same time at any frame rate and after any frame history. A scene moved by \`u_time\` and \`u_phase\` alone passes by construction. A brain is run for 10 s at 120, 60 and 30 frames a second, unevenly (1 to 4 120ths of a second apart) and through a 250 ms stall, stepped in the hosts' fixed ticks (a 120th of a second each) and written every frame as they do: any value ending over ${pct(L.E13.brain)} (of its size, at least 1) from the 120-a-second run fails (one that moves only in \`step\` lands exactly; one whose \`write\` changes what it keeps counts frames). A feedback scene's carried-over picture is followed: a texture put in as its previous frame has to go the same way in the same time (0.13 s, shorter for one that moves too far to follow) at 120, 60 and 30 fps, uneven and in one long step; over ${pct(L.E13.carried)} of the blocks that can be followed in both moving more than 0.75 px another way fails. Music scenes also with steady music. What a scene draws over its trails, and how they fade, is taken out, so only motion counts, never a look`,
    limits: [
      lim("carried", L.E13.carried, "share of the followed blocks", "fails above it"),
      lim("brain", L.E13.brain, "of each brain value's size", "fails above it"),
    ],
    remedy: "Move by time, never by frame count: scale every per-frame move, zoom and turn by u_dt (pow(1.0 + zoom, u_dt * 60.0), a turn of rate * u_dt). In a brain, move only in step(), never in write(): the hosts step it in fixed ticks.",
  },
  {
    id: "E14", name: "Provenance", types: ALL, how: "auto", listingOnly: true,
    description: "With --listing only: scene.js carries signs of code ported from another site (Shadertoy's mainImage and iTime, iResolution, iMouse, iChannel0-3, iFrame, iTimeDelta, iDate; a shader-site address; a Creative Commons license; a License or SPDX line naming a license other than scene.json's). A warning, never an error: the signs are heuristics.",
    limits: [],
    remedy: "If you ported any of it, make sure its license lets you and us ship it free in Motion Magic, which is sold. Code on Shadertoy is CC BY-NC-SA 3.0 unless its author says otherwise, and that doesn't fit. Ask the author for a license that does, or rewrite it. Name every source and its license in scene.json's credits. If the code is all yours, say so in your submission; this warning doesn't block pack.",
  },
  {
    id: "A1", name: "Calm pace", types: ["ambient"], how: "auto",
    description: `How much changes between frames 1 s apart, against the reference (Smoke's pace) drawn the same way: ${L.A1.min}× to ${L.A1.max}× (under ${L.A1.min}× warns), and its fastest region at most ${L.A1.regionMax}× the reference's fastest`,
    limits: [
      lim("min", L.A1.min, "× the reference's pace", "warns below it"),
      lim("max", L.A1.max, "× the reference's pace", "fails above it"),
      lim("regionMax", L.A1.regionMax, "× the reference's fastest region", "fails above it"),
    ],
    remedy: `Bring it to about the reference's pace (Smoke's, ${L.A1.min}× to ${L.A1.max}×): lower its speeds, or calm its fastest region. An Ambient scene never pulls the eye from the screen.`,
  },
  {
    id: "A2", name: "Seamless loop", types: ["ambient"], how: "auto",
    description: `A stateless scene draws the same at phase 1 as at phase 0 (within ${lvl(L.A2.seam)}); one with state never jumps`,
    limits: [lim("seam", L.A2.seam, "/255 mean level", "fails above it")],
    remedy: "Use time only as cos and sin of whole multiples of 2π·u_phase, so the end of the period draws what its start draws.",
  },
  {
    id: "A3", name: "Interpolates cleanly", types: ["ambient"], how: "auto",
    description: `Drawn at 30 fps and blended up to 120, the in-between against the truly drawn frame: within ${lvl(L.A3.blend)} over the frame and ${lvl(L.A3.region)} in its worst region (double edges). Not for a \`fullRate\` scene: the app draws it on every refresh and never blends it`,
    limits: [
      lim("blend", L.A3.blend, "/255 mean level over the frame", "fails above it"),
      lim("region", L.A3.region, "/255 mean level in the worst region", "fails above it"),
    ],
    remedy: "Soften fast or sharp movement, which shows double edges at a quarter rate. If the scene needs every frame, set fullRate: true in scene.js and declare capabilities[\"full-rate\"] in scene.json.",
  },
  {
    id: "A4", name: "Cost", types: ["ambient"], how: "bench",
    description: `\`mm-scene bench\`: GPU time at 3840x1080, Detail 1, at most ${L.A4.costVsSmoke}× the reference's (Smoke's cost) on the same Mac`,
    limits: [lim("costVsSmoke", L.A4.costVsSmoke, "× the reference's GPU time per pixel", "fails above it (the Ambient budget)")],
    remedy: "Cut its GPU cost to the reference's (Smoke's cost) or less: fewer octaves, loop steps or texture samples per pixel. mm-scene bench measures it on a Mac.",
  },
  {
    id: "A5", name: "Music or not, declared", types: ["ambient"], how: "auto",
    description: "The app never gives it the music, whatever Follow the music says; to move with the music, make it a Music scene. `noMusic` on a scene that uses the music fails",
    limits: [],
    remedy: "An Ambient scene never gets the music, so it needs no noMusic and no music uniforms; drop whichever contradicts the other. To move with the music, make it a Music scene.",
  },
  {
    id: "M1", name: "Never under 60 fps", types: ["music"], how: "bench",
    description: `\`mm-scene bench\`: 95th percentile GPU time at 3840x1080 under ${L.M1.halfDetailMs} ms at Detail 0.5 and ${L.M1.fullDetailMs} ms at Detail 1, at the defaults and at its most extreme look. \`mm-scene check\` estimates it against a budget of ${L.M1cost.costVsSmoke}× the reference (Smoke's cost) per pixel`,
    limits: [
      lim("halfDetailMs", L.M1.halfDetailMs, "ms per frame at Detail 0.5", "fails above it"),
      lim("fullDetailMs", L.M1.fullDetailMs, "ms per frame at Detail 1", "fails above it"),
      lim("costVsSmoke", L.M1cost.costVsSmoke, "× the reference's GPU time per pixel", "fails above it (the Music budget)"),
    ],
    remedy: "Cut its GPU cost at its defaults and at its most extreme look (the report names it): fewer loop steps or samples per pixel, or narrower slider ranges. mm-scene bench measures it on a Mac.",
  },
  {
    id: "M2", name: "Drawn every refresh", types: ["music"], how: "auto+host",
    description: "`music: true` and the `music` right; the app then draws it every refresh with a 30 ms buffer (the app's own test)",
    limits: [],
    remedy: "Set music: true in scene.js and declare the music right in scene.json; the app then draws it on every refresh.",
  },
  {
    id: "M3", name: "Picture keeps up with sound", types: ["music"], how: "auto",
    description: `The Test signal rests 0.3 s and starts again (so the app's "music is playing" ease is up), drawn at 120 fps against the same frames with the rest going on. Averaged over the pixels that answer most, at least ${pct(L.M3.firstFrame)} of each one's first 0.1 s of answer shows one frame (8 ms) in: drawn straight from the music shows about 12% (the app's analysis window is still filling), 30 ms of smoothing of its own about 1%. A trail that builds its light over frames looks the same to a program, so under ${pct(L.M3.firstFrame)} it fails only when the picture has answered less than ${pct(L.M3.answer)} of its detail by 0.1 s, and otherwise warns: judge the onset by eye. A picture that barely changes at all in that 0.1 s (1% or less) only warns; M5 judges whether it moves with music`,
    limits: [
      lim("firstFrame", L.M3.firstFrame, "share of the first 0.1 s of answer, one frame in", "warns below it"),
      lim("answer", L.M3.answer, "share of its detail answered by 0.1 s", "fails below it, with the first frame under its limit"),
    ],
    remedy: "Draw the onset straight from the music uniforms: the app already eases the levels, so add no smoothing of your own on the attack. A trail that builds its light over frames only warns; judge its onset by eye in mm-scene preview.",
  },
  {
    id: "M4", name: "Alive in silence", types: ["music"], how: "auto",
    description: `Not flat, and never frozen: at least ${L.M4.pace}× the reference's pace (Smoke's) with no music (scope, signed off, breathes at about 0.02×)`,
    limits: [lim("pace", L.M4.pace, "× the reference's pace in silence", "fails below it")],
    remedy: "Keep it breathing with no music: give it a slow motion of its own by time, so the picture is neither flat nor frozen in silence.",
  },
  {
    id: "M5", name: "Loud and quiet", types: ["music"], how: "auto",
    description: `The Demo rhythm changes at least 3% of its detail; at -40 dBFS still at least ${pct(L.M5.quiet)}; at full scale it doesn't clip (E6's limit, ${pct(L.E6.clipShare)} of pixels)`,
    limits: [lim("quiet", L.M5.quiet, "share of its detail at -40 dBFS", "fails below it")],
    remedy: "Draw it from the music uniforms so the music shows, quiet music too, and roll highlights off before 1.0 so full-scale music doesn't clip.",
  },
  {
    id: "M6", name: "Stereo, if declared", types: ["music"], how: "auto",
    description: `With \`music.stereo\`: the same sound on the left only and on the right only draws differently, by at least ${pct(L.M6.apart)} of its detail`,
    limits: [lim("apart", L.M6.apart, "share of its detail", "fails below it")],
    remedy: "A scene that declares music.stereo draws the left and right channels differently; otherwise drop the declaration.",
  },
  {
    id: "M7", name: "Beat safe", types: ["music"], how: "auto",
    description: "E7 with 180 bpm sixteenths and with the Demo rhythm, each with its exact grid, in a 32:9 frame in the sieveme palette and in a 16:9 frame in every theme (an API 2 scene that flashes from `u_grid.x`, once a beat, flashes about 2 times a second at 118 bpm and 3 at 180)",
    limits: [
      lim("flashes", L.E7.flashes, "flashes a second", "fails above it"),
      lim("warnFlashes", L.E7.warnFlashes, "flashes a second", "warns above it"),
    ],
    remedy: `Keep beat-driven brightness changes to ${L.E7.flashes} a second or fewer, or to a smaller part of the picture: pulse once a beat at most, from the eased level rather than each onset.`,
  },
  {
    id: "M8", name: "Same look with music at any frame rate", types: ["music"], how: "auto",
    description: "E3 with the Demo rhythm",
    limits: [
      lim("error", L.E3.error, "/255 mean level", "fails above it"),
      lim("warn", L.E3.warn, "/255 mean level", "warns above it"),
      lim("heavy", L.E3.heavy, "× the error limit", "when checked tiny, fails only above this multiple"),
    ],
    remedy: "Scale every per-frame move by u_dt, the ones the music drives too, so steady music draws the same at any frame rate.",
  },
  {
    id: "H1", name: "Smooth", types: ["performance"], how: "host", provisional: true,
    description: `The app measures it on glass; \`mm-scene bench\` reports its cost, and \`mm-scene check\` estimates it against a budget of ${L.H1cost.costVsSmoke}× the reference (Smoke's cost) per pixel`,
    limits: [lim("costVsSmoke", L.H1cost.costVsSmoke, "× the reference's GPU time per pixel", "fails above it (the High performance budget)")],
    remedy: `Keep its cost within the High performance budget (${L.H1cost.costVsSmoke}× the reference (Smoke's cost) per pixel); mm-scene bench reports it, and the app measures its smoothness on glass.`,
  },
  {
    id: "H2", name: "Pays for quality only", types: ["performance"], how: "auto", provisional: true,
    description: `A declared right it doesn't use fails; turning trails or the brain off must change at least ${pct(L.H2.buys)} of its detail`,
    limits: [lim("buys", L.H2.buys, "share of its detail", "fails below it")],
    remedy: "Drop a declared right the scene doesn't use, and drop trails or the brain if turning them off barely changes the picture: they cost without buying quality.",
  },
  {
    id: "H3", name: "Busy guard", types: ["performance"], how: "host", provisional: true,
    description: "The app's own test",
    limits: [],
    remedy: "Nothing to change in the scene: the app's own tests hold its busy guard.",
  },
  {
    id: "H4", name: "Memory", types: ["performance"], how: "auto", provisional: true,
    description: `A brain's state stays the same size over 10 minutes (at most ${L.H4.stateGrowth}× what it starts with, and under ${L.H4.stateBytes >> 20} MB); uniforms under ${L.H4.uniformBytes >> 10} KB`,
    limits: [
      lim("stateGrowth", L.H4.stateGrowth, "× the brain's state at the start", "fails above it over 10 minutes"),
      lim("stateBytes", L.H4.stateBytes, "bytes of brain state", "warns above it"),
      lim("uniformBytes", L.H4.uniformBytes, "bytes of uniforms", "fails above it"),
    ],
    remedy: "Keep a fixed number of agents and a fixed-size state in the brain so it never grows, and keep the uniforms small: trim agent slots or params.",
  },
  {
    id: "H5", name: "Detail rescue", types: ["performance"], how: "bench", provisional: true,
    description: `\`mm-scene bench\`: at least ${L.H5.speedup}× faster at Detail 0.5`,
    limits: [lim("speedup", L.H5.speedup, "× faster at Detail 0.5 than at Detail 1", "fails below it")],
    remedy: `Make the costly work scale with the pixels drawn, so Detail 0.5 runs at least ${L.H5.speedup}× faster and a slower Mac gets a smooth rate.`,
  },
];

export const byId = Object.fromEntries(STANDARD.map((c) => [c.id, c]));
export const applies = (id, type) => byId[id]?.types.includes(type) ?? true;
/** The check id a message starts with ("E7 flashes ..." → "E7"). */
export const idOf = (message) => /^([EAMH]\d+)\b/.exec(message)?.[1] ?? null;

/** One check, explained: its entry plus the command that runs it again (null for one the app tests). Either case; null
 *  for an unknown id. */
export function explain(id) {
  const c = byId[String(id ?? "").toUpperCase()];
  if (!c) return null;
  const rerun = c.how === "auto" || c.how === "auto+host" ? `mm-scene check --only ${c.id}` : c.how === "bench" ? "mm-scene bench" : null;
  return { ...c, limits: c.limits.map((l) => ({ ...l })), rerun };
}

/** The standards tables of docs/scene-api.md (every scene, then by type), written from the entries. */
export function standardTable() {
  const cell = (s) => s.replace(/\|/g, "\\|");
  const rule = (c) =>
    c.id === "E7" ? `**${c.name}** (seizure safety)` : c.id === "E13" ? `**${c.name}**: moves by time, never by frame count` : c.listingOnly ? `${c.name} (with --listing)` : c.provisional ? `${c.name} (provisional limits)` : c.name;
  const table = (rows) => ["| Id | Rule | How it's checked |", "|---|---|---|", ...rows.map((c) => `| ${c.id} | ${cell(rule(c))} | ${cell(c.description)} |`)].join("\n");
  const every = STANDARD.filter((c) => c.id.startsWith("E"));
  const byType = STANDARD.filter((c) => !c.id.startsWith("E"));
  return `**Every scene**\n\n${table(every)}\n\n**By type**\n\n${table(byType)}\n`;
}
