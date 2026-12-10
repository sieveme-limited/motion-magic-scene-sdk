# API 2 against API 1

What scene API 2 adds to API 1. A scene says which it was written for in scene.json's `api` ([The Magic Scene™ API](scene-api.md#scenejson)).

Scene API 2 is API 1 with the music's grid and stems; nothing else changes, and the app draws an API 1 scene as it
always has. `mm-scene new` writes `"api": 2`. API 2 adds, after the music uniforms:

| Uniform | |
|---|---|
| `u_grid` (vec4) | x how far through the beat (0 on a beat, rising to 1 at the next), y the beat in the bar (0 is bar 1), z beats per bar, w tempo in beats a minute (z and w 0 while unknown) |
| `u_bars` | bars counted so far, whole numbers, as `u_beats` counts beats |
| `u_downbeat`, `u_gridBeat` | 1 on bar 1 (on each beat of the grid) as it lands, falling to 0 over about 0.3 s; already scaled by `u_lock.x` |
| `u_stems` (vec4) | how present vocals, drums, bass and other instruments are, 0 to 1, eased over seconds |
| `u_lock` (vec4) | how far to trust them, 0 to 1: x the grid, y the stems; z and w are 0 |

- **All 0, with lock 0, until the app follows the music**: in silence, with speech, on a Mac that can't follow it, and
  for the seconds before it locks on. Blend by `u_lock`, never switch on it: mix from the scene as it is without the
  grid to what the grid lets it do by `u_lock.x` (the stems by `u_lock.y`), so at lock 0 it is the scene it would be
  in API 1. `mix(u_beat, u_downbeat, u_lock.x)` accents bar 1; `smoothstep(0.67, 1.0, u_grid.x)` lands on the beat;
  `mod(u_bars, 2.0)` counts a 2-bar phrase; `u_stems.y * u_lock.y` follows the drums.
- **`u_beat` and `u_beats` stay what's heard** (onsets), as in API 1.
- **Flashes come only from `u_beat`, `u_gridBeat` or `u_downbeat`**, which the app dims under Dim Flashing Lights, never
  from `u_grid.x` alone. Motion may use the phase freely: a zoom, a step, a ring's travel. E7 and M7 apply. The app hands a scene at most three of each pulse a second: above 180 bpm the grid's pulses land on every second beat (every third above 360), and heard beats come at least a third of a second apart, while `u_grid` and `u_bars` keep every beat.
- **`u_lock.zw` stay 0 for an API 2 scene, for good.** A later API gives them a meaning; don't read them.
- **Names**: `grid`, `bars`, `downbeat`, `gridBeat`, `stems` and `lock` are reserved in API 2, so none can be a
  param's key (an API 1 scene keeps a param it already has by one of those names). An API 1 scene can't read the new
  uniforms: `check` refuses it (E2), as the app does; set `"api": 2`. Reading any of them makes a scene a Music scene,
  which must ask for `music`.
