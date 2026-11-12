// The vetting standard (Build's /mnt/project-files/neo-g9/vetting/standard.md): every check a scene is held to, by id,
// for which types, and how it is tested. "auto" checks run in `mm-scene check`; "bench" checks time the GPU on a real
// Mac (`mm-scene bench`); "host" checks test the app, not the scene; "manual" is Josh's eye. Every message in a report
// starts with one of these ids.

const ALL = ["ambient", "music", "performance"];

export const STANDARD = [
  { id: "E1", name: "Contract", types: ALL, how: "auto" },
  { id: "E2", name: "Builds the same everywhere", types: ALL, how: "auto" },
  { id: "E3", name: "Same look at any frame rate", types: ALL, how: "auto" },
  { id: "E4", name: "Palette only", types: ALL, how: "auto" },
  { id: "E5", name: "Orange by opacity", types: ALL, how: "auto" },
  { id: "E6", name: "Nothing clips", types: ALL, how: "auto" },
  { id: "E7", name: "Flash safe", types: ALL, how: "auto" },
  { id: "E8", name: "Themes", types: ALL, how: "auto" },
  { id: "E9", name: "Random stays readable", types: ALL, how: "auto" },
  { id: "E10", name: "Size and Detail", types: ALL, how: "auto" },
  { id: "E11", name: "Host owns finishing", types: ALL, how: "auto" },
  { id: "E12", name: "Cost scales with Detail", types: ALL, how: "bench" },
  { id: "E13", name: "Motion timing", types: ALL, how: "auto" },
  { id: "A1", name: "Calm pace", types: ["ambient"], how: "auto" },
  { id: "A2", name: "Seamless loop", types: ["ambient"], how: "auto" },
  { id: "A3", name: "Interpolates cleanly", types: ["ambient"], how: "auto" },
  { id: "A4", name: "Cost", types: ["ambient"], how: "bench" },
  { id: "A5", name: "Music or not, declared", types: ["ambient"], how: "auto" },
  { id: "M1", name: "Never under 60 fps", types: ["music"], how: "bench" },
  { id: "M2", name: "Drawn every refresh", types: ["music"], how: "auto+host" },
  { id: "M3", name: "Picture keeps up with sound", types: ["music"], how: "auto" },
  { id: "M4", name: "Alive in silence", types: ["music"], how: "auto" },
  { id: "M5", name: "Loud and quiet", types: ["music"], how: "auto" },
  { id: "M6", name: "Stereo, if declared", types: ["music"], how: "auto" },
  { id: "M7", name: "Beat safe", types: ["music"], how: "auto" },
  { id: "M8", name: "Same look with music at any frame rate", types: ["music"], how: "auto" },
  { id: "H1", name: "Smooth", types: ["performance"], how: "host" },
  { id: "H2", name: "Pays for quality only", types: ["performance"], how: "auto" },
  { id: "H3", name: "Busy guard", types: ["performance"], how: "host" },
  { id: "H4", name: "Memory", types: ["performance"], how: "auto" },
  { id: "H5", name: "Detail rescue", types: ["performance"], how: "bench" },
];

/** Thresholds, set on the scenes Josh has signed off (smoke, Ambient; scope's sieveme look, Music) so they pass, and
 *  on broken variants of them so those fail (a calibration script in the Motion Magic repo). High performance has no vetted scene yet, so its
 *  limits are provisional. Differences are mean absolute differences in 0-255 levels unless named otherwise. */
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
  E10: { ssimSize: 0.95, ssimDetail: 0.9, heavyFloor: 0.7 }, // SSIM between sizes, and against Detail 1; 0.7 when drawn tiny
  E12: { halfDetail: 0.35 }, // GPU time at Detail 0.5 over Detail 1
  // E13, motion timing. carried: of the blocks of a feedback scene's carried-over texture followed in both, the share
  // that went over 0.75 px another way at 60 or 30 fps, uneven or in one step than at 120 fps (the built-in feedback
  // scenes, moving it by time, at most 3% on the Mac; frame-counted, 85% and more). brain: a brain's values after 10 s
  // stepped at 60 and 30 a second, unevenly and through a 250 ms stall, against 120 a second, as a share of each value's
  // size (at least 1): a brain on a fixed step of its own agrees exactly; one that counts steps is off by its whole
  // motion; 0.002 is about 4 px of a 2160-pixel-high picture.
  E13: { carried: 0.05, brain: 0.002 },
  A1: { min: 0.5, max: 2, regionMax: 2 }, // pace against smoke's, whole frame and fastest region
  A2: { seam: 1 }, // phase 0 against phase 1 (Build: 1/255)
  A3: { blend: 2, region: 6 }, // blended in-between against the truly drawn frame (Build: 2/255), and in its worst region
  M1: { halfDetailMs: 3.5, fullDetailMs: 8.3 }, // GPU ms per frame at 3840x1080 on the reference Mac
  // M3: the share of its first 0.1 s of answer to a step that shows one 120 fps frame in (drawn straight from the music
  // about 12%, 30 ms of smoothing about 1%); under it, how much of its detail the picture must have answered by 0.1 s.
  M3: { firstFrame: 0.06, answer: 0.15 },
  M4: { pace: 0.01 }, // pace in silence against smoke's, at least (scope, signed off, breathes at 0.02×; Build: A1's band)
  M5: { quiet: 0.02 }, // share of its detail a -40 dBFS input changes, at least
  M6: { apart: 0.05 }, // share of its detail between left-only and right-only input, at least
  A4: { costVsSmoke: 1 }, M1cost: { costVsSmoke: 0.6 }, H1cost: { costVsSmoke: 3 }, // per pixel against smoke, on the GPU
  H2: { buys: 0.02 }, // share of its detail a declared resource changes, at least
  H4: { stateGrowth: 2, stateBytes: 1 << 20, uniformBytes: 16384 },
  H5: { speedup: 1.8 },
};

export const byId = Object.fromEntries(STANDARD.map((c) => [c.id, c]));
export const applies = (id, type) => byId[id]?.types.includes(type) ?? true;
/** The check id a message starts with ("E7 flashes ..." → "E7"). */
export const idOf = (message) => /^([EAMH]\d+)\b/.exec(message)?.[1] ?? null;
