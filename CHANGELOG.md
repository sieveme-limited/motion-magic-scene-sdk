# Changelog

Every release of the Magic Scene™ SDK, newest first. What each kind of version may change is in
[docs/stability.md](docs/stability.md). Sections: **Breaking** (what to do), **Added**, **Changed**, **Fixed**,
**Checks** (a check added, retired or reworded) and **Format** (the bundle, scene.json and the scene APIs).

## 0.2.0 (2026-12-09)

### Breaking

- `mm-scene` refuses a flag it doesn't know, as a usage error, where it used to ignore it. Check your scripts for
  misspelled flags.
- A plain `mm-scene check` now warns (E1, "built-in scenes only today") on a scene that asks for something only
  built-in scenes have (a brain, touch, location or a live feed), where it used to pass quietly. `pack` and
  `check --strict` refuse such a scene, as the app does.
- The SDK no longer uses a Playwright installed globally: it pins its own `playwright-core`, installed with `npm ci`.
  Run `mm-scene browser install` once for the browser it draws with.

### Added

- `mm-scene --version`.
- `mm-scene pack --verbose` prints each step, as `check --verbose` does; both now name the load, freeze, Metal and
  browser steps too.
- `mm-scene standard <id>` explains a check: what it measures, its limits and how to fix a failure. The standards
  tables in the scene API are made from the same text.
- `mm-scene doctor` says what is missing on this machine and how to get it; `mm-scene browser` shows the browsers the
  checks and the stills use.
- What an added scene can't do yet is listed in one place, made from the catalog: in the scene API, the shader
  contract, `mm-scene catalog`, `scene_catalog` and the MCP server's instructions.
- [docs/stability.md](docs/stability.md), this changelog and a short [roadmap](ROADMAP.md).
- `presetMenu`: a scene's presets as one Settings menu row with that title, which reads Custom once a control is
  moved off every preset; `mm-scene check` holds it to 1 to 24 characters and to a scene with presets.
- A preset's `group`: in a preset menu, presets sharing a group sit together under that title; `mm-scene check`
  holds it to 1 to 24 characters.

### Changed

- The tools and scene format are now under the Apache License 2.0, and the starter under 0BSD. 0.1.0 stays under
  PolyForm Noncommercial 1.0.0. `mm-scene new` no longer copies the starter's `LICENSE` into a new scene folder.
- `earth` is a built-in scene's id (Earth), so an added scene can't take it.
- Built-in-only docs: Motion Magic's own scenes may now ship up to sixteen images (twelve before), each with a wrap and read from
  another built-in scene's folder. Added scenes still can't carry images; the scene API is unchanged.
- Built-in-only docs: Motion Magic's own scenes may now have passes, tables drawn before the scene's own pass (built
  once, again when a named value changes, or on a timer as two blended builds), layers drawn every frame that may read
  their own last frame, and volumes (3D textures). Added scenes can't have them yet; the scene API is unchanged.

- The MCP server calls itself `mm-scene` (an older `.mcp.json` key still works), agrees a protocol version with the
  client, gives every tool a title and annotations, checks each tool's arguments before running it and names a bad one.
- The MCP server's long calls report progress and can be canceled (Esc in Claude Code), which also closes the browser
  a check started; `scene_check`, `scene_still` and `scene_pack` take turns, one at a time. A relative or missing
  `dir` resolves against the client's project folder (MCP roots), else the server's folder, and each folder tool names
  the folder it used. The server's instructions no longer carry the dev-key state (`scene_dev_key` has it), so a
  session starts without asking the keychain.
- The cost yardstick is an art-free reference shader (`vendor/reference.js`), measured equal to the old one, so the
  budgets are unchanged.
- Every limit of a scene definition has one home in the SDK, held to the app's by tests.
- The docs are shorter pages: the scene API is an entry page, with the standards, API 2, the bundle and what only
  built-in scenes can use on pages of their own ([docs/built-in-only.md](docs/built-in-only.md)), and the shader
  contract leaves the built-in-only sections out. New: [docs/platforms.md](docs/platforms.md), prerequisites at the
  start of getting started, and how to remove what the SDK set up.

### Fixed

- The schema, `mm-scene catalog` and the checks agree on what an added scene may ask for.
- E10 draws the same size on every machine, so a slow machine no longer fails a correct scene on pixel-wide lines.

### Checks

- E1 refuses a definition that lists `tiles` (streamed tiles, built-in scenes only today).
- `mm-scene check` refuses `passes` and `volumes` in an added scene (E1), as it refuses `images`: only Motion Magic's
  own scenes have them for now. The not-yet list has a row for each.
- E1 warns on asks only built-in scenes have (Breaking, above).
- E1 on a brain too slow to be checked in its time also says `write() left NaN or infinite values` when its first
  second already left one, before the time error.
- E10 draws its full frame 1920 wide everywhere, within a time budget, with a Detail floor; it is never stricter on a
  slow machine.
- E14 Provenance: `check --listing` warns (never fails) when `scene.js` looks ported from a shader site (Shadertoy
  names, a shader-site address, a Creative Commons license or a License line other than `scene.json`'s). The submit
  checklist asks for every source and its license.

### Format

- No change: bundle format `motionmagic.scene/1`, `manifestVersion` 1 and scene APIs 1 and 2.

## 0.1.0 (2026-11-02)

The first public release: `mm-scene` to make, check and pack scenes, the MCP server for
Claude Code, the starter scene, scene APIs 1 and 2, bundle format `motionmagic.scene/1` and the shader contract.
