# The Magic Scene™ API (version 2)

A scene ("magics" in promo material) is a live picture for Motion Magic Desktop: one
fragment shader plus its controls and themes, drawn by the app behind the desktop icons, on the screen saver and the
lock screen, at the display's full rate. This page is how a scene
is packaged so it can be added to the app, and the rules it is held to. How to write the shader itself (the uniforms,
time, color, music, feedback, brains and themes) is the **shader contract**, which follows this page in
`scene_contract` (or [vendor/scene-contract.md](../vendor/scene-contract.md)).

## A scene package

```
northern-lights/
  scene.json        the manifest: who made it, what type it is, what it reacts to, the rights it needs
  scene.js          Ambient.registerScene({ id, name, params, themes, frag, ... })   (the shader contract)
  preview.png       1920x540, written by mm-scene pack
  metal/            northern-lights.metal and .json, written by mm-scene pack (the app's Metal version)
  README.md, LICENSE   optional, shipped in the bundle
```

`mm-scene pack` turns the folder into one file, `northern-lights-1.0.0.mmscene`, which a person double-clicks to add
it to the app. The bundle is JSON: every file, a SHA-256 for each, the scene's definition frozen as data
(`scene.def.json`), the check report, and optionally the marketplace's Ed25519 signature over the hashes. The app
re-checks the hashes, the signature, the API version and the rights before adding it, and refuses a scene that uses
anything it didn't declare. It draws the scene from `scene.def.json` and never runs a package's JavaScript; see [The
bundle](bundle.md).

## The bundle

A `.mmscene` is JSON: every file with its SHA-256, the frozen definition (`scene.def.json`), the check report and
optionally a signature (version 2, the marketplace's key; version 3, your dev key). The app trusts none of the report and
re-checks the rest. The format, the frozen definition's rules and both signatures are in [The bundle](bundle.md).

## scene.json

```json
{
  "manifestVersion": 1,
  "id": "northern-lights",
  "name": "Northern Lights",
  "version": "1.0.0",
  "summary": "Curtains of aurora folding slowly over a dark sea.",
  "type": "music",
  "api": 2,
  "entry": "scene.js",
  "preview": "preview.png",
  "publisher": { "name": "Ada Example", "id": "ada", "url": "https://example.com" },
  "credits": [{ "name": "Ada Example", "role": "Design and code", "contributorId": "ada" }],
  "license": "LicenseRef-MotionMagic-Contributor-1.0",
  "capabilities": { "music": "The curtains swell with the music you play." },
  "listing": { "price": "free", "tags": ["calm", "nature"] }
}
```

| Field | |
|---|---|
| `id` | 3 to 40 lower-case letters, digits and single hyphens. Unique across the marketplace and never a built-in scene's id. Must equal the `id` in scene.js. Settings are stored under it, so it never changes. |
| `name`, `summary`, `description` | The menu name (32 characters at most), one line (120 at most) and an optional paragraph for the listing. |
| `version` | Semver. A higher version replaces the installed one. |
| `type` | `ambient`, `music` or `performance`; see Types. |
| `api` | The scene API version it was written for (2, or 1 for a scene written before it; see API 2 against API 1). The app draws a scene with its own API's header, and refuses a newer one than it knows. `minAppVersion` is optional. The app does not refuse a bundle on it today; the marketplace index carries it. |
| `publisher` | Who answers for it: `name`, a short `id` handle, optional `url`. An `email` is warned about, and refused for a listing (`--listing`): scene.json ships to everyone who gets the scene, so it is public. Leave it out; the submit form takes your contact details. |
| `credits` | Everyone who made it, with a `role`; shown with the scene in Settings (its tooltip), in About Motion Magic for a scene built into the app, and on the listing. `contributorId` is the handle of the person's contributor profile on sieveme.com (lower-case letters, digits and hyphens): the contributor terms are accepted under it, and an accepted scene ships only once everyone credited with one has accepted them. `url` shows only on sieveme.com, never in the app. |
| `license` | `LicenseRef-MotionMagic-Contributor-1.0` to list it on the marketplace; any SPDX id for scenes you share yourself. |
| `capabilities` | What it uses, each with the reason the user reads. See Rights. |
| `feeds` | Params the app drives from live data. See Feeds: only the app's own scenes take them for now. |
| `listing` | For the marketplace: `price` and `tags`. The price is `free` (or left out): every published scene is free, so `--listing` refuses `credit`, which the format keeps for a later paid version of the contributor terms. `included` (built into the app) is ours alone, so `--listing` refuses it too. |
| `entry`, `preview` | Optional, and only ever `"scene.js"` and `"preview.png"` (the one layout the app loads). |

Only the app's own scenes say `builtIn`; a package that does is refused.

Editors complete and check it from `schema/scene-manifest.schema.json`; `mm-scene check` is the authority.

## Types and Reacts to

Every scene is one of three **types**, each with its own standards (Josh, 2026-10-17):

| Type | For | Standards |
|---|---|---|
| **Ambient** (`ambient`) | Calm and cheap, all day behind your work (smoke, silk, ocean, weather) | About the smoke scene's cost per pixel. The app may draw it at a fraction of the refresh and blend the frames in between. Slow and smooth, never distracting. |
| **Music** ♪ (`music`) | Drawn from the music (scope, bars, karaoke bar) | Never below 60 fps and drawn on every refresh: the app lowers its detail, never its frame rate, so the shader must be cheap (about 0.6 times smoke). It asks for the `music` right, and it stays itself in silence, and before the app follows the music's grid (`u_lock` 0). |
| **High performance** (`performance`) | Looks first with a smooth frame rate (the koi pond) | The app lists it only while Performance mode is on, and runs it at the Performance power step or higher; the checks give it the widest cost budget, up to about three times smoke. |

Only a Music scene hears the music, and a scene that reads any music input, the grid or stems alone included (`u_grid`,
`u_bars`, `u_downbeat`, `u_gridBeat`, `u_stems`, `u_lock`), is one. Any other never moves with it, whatever the app's Follow the music setting says:
that setting only adds to how a Music scene moves (the app speeds it up and swells its light on the beat).

A scene also carries **tags**, earned from what the scene uses rather than claimed, so the menu and the listing can't
be wrong about them, with one exception: **Themeable**, which the author declares in scene.js and the checks then
hold it to. The rest say what it **reacts to**:

| Tag | Earned by |
|---|---|
| **Themeable** | `tags: ["themeable"]` in scene.js: any colors may recolor it, so the app offers the theme selector, Yours (your own colors), Random and Remix. The checks then hold it to the palette: it reads the six palette uniforms and draws only from them (E4), stays readable with any Random palette (E9), and offers at least six themes, sieveme first (E8); `defaultTheme: "<theme id>"` names the one it starts in (else sieveme), and must be one of its themes (E8). Remix is checked too (E9 warns for now). Name what each color draws with `colourNames: { ground: "Background", orange: "Embers" }`: Settings labels the scene's color pickers with them, and a role left out shows a generic name (Dark 1, Dark 2, Mid, Light, Accent 1, Accent 2). Without the tag the app draws it in sieveme colors only, and its themes may only set params. A scene that declares no tags but reads the palette warns, and is checked as Themeable |
| **Time of day** | a `clock.*`, `sky.*` or `daylight.*` feed |
| **Weather** | a `weather.*` feed |
| **Touch** | the `touch` capability (clicks on the desktop picture, through the scene's brain) |

## Rights (capabilities)

A scene never gets the network, files, the clock, raw audio or your location. Everything reaches it as uniforms and
feeds the app computes. What it may use, it declares, with a reason in its own words; the ones marked ★ are shown to
the person when they add the scene, like a phone app's permissions.

| Capability | | Package |
|---|---|---|
| ★ `music` | Music scenes only. Hears what the Mac plays: levels, beat, spectrum, a 32 ms waveform, chroma, and in scene API 2 the music's grid (beat, bar and tempo) and stems (vocals, drums, bass, other) with how far to trust them. Measured on the Mac, never recorded or sent. | ✓ |
| `music.stereo` | Left and right waveforms too (needs `music`). | ✓ |
| `feedback` | Reads its own previous frame (trails, warps). One extra frame of memory. | ✓ |
| `agents` | A small JavaScript brain run each frame ([more](built-in-only.md#agents-touch-and-location)). | built-in only |
| ★ `touch` | Clicks on the desktop picture, through its brain ([more](built-in-only.md#agents-touch-and-location)). | built-in only |
| ★ `location` | Your approximate location, for the feeds ([more](built-in-only.md#agents-touch-and-location)). | built-in only |
| `full-rate` | Drawn on every refresh, never at a lower rate (Music scenes always are). | ✓ |

The app refuses a scene that uses one it didn't declare, and `mm-scene check` fails on it. `agents` and `touch` need
the app with scene brains (the koi pond's draft), and the app can't run a brain from a package yet: until it
can, `mm-scene pack`, `mm-scene check --strict` and `--listing` refuse a scene that asks for either. They refuse
`location` and feeds the same way, until the app drives feeds for an added scene. A plain `mm-scene check` warns
(E1, "built-in scenes only today"), so a draft can keep them for when the app can; Package marks which an added scene
gets today. A `full-rate` scene outside Music
says `fullRate: true` in scene.js too, or the app refuses it.

### What an added scene can't do yet

Only Motion Magic's own scenes have these today. The list is made from the SDK's catalog, and `mm-scene catalog` and
the MCP server's `scene_catalog` print the same rows. Each one is a "not yet", not a promise of when
([stability](stability.md)).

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

A brain is code. `mm-scene check` runs it in the sandbox for its brain checks, but its drawing checks, `mm-scene still`
and `mm-scene preview` run it by loading the scene's scene.js into a browser page, outside the sandbox. The drawing
checks' page can reach only the checks' own server; the preview runs in your own browser, where the page's content
security policy stops it fetching from anywhere but the preview server, but not from navigating elsewhere. Check a
scene with a brain that you didn't write with `--no-draw`, and draw or preview it only if you trust it.

## Feeds

Only the app's own scenes take feeds for now: the app refuses an added scene that declares any (or the `location`
right), so `mm-scene pack` and `check --strict` refuse it too. The feeds, their ranges and how the app works them out
are in [Built-in scenes only, today](built-in-only.md#feeds).

## The standards

Every requirement is a program's check, with an id from the vetting standard by type: E for every scene, A for Ambient,
M for Music, H for High performance. Every message in a report starts with its id, and the report ends with a row of
them (✓ passed, ✗ failed, ! warned, · measured elsewhere or not run). `mm-scene standard` lists them and
`mm-scene standard E7` explains one: what it measures, its limits and how to fix it; `mm-scene check --only E7,M7` runs
just those. The checks are E1, E2, E3, E4, E5, E6, E7, E8, E9, E10, E11, E12, E13, E14 (with --listing), A1, A2, A3, A4, A5, M1, M2, M3, M4, M5, M6, M7, M8, H1, H2, H3, H4 and H5; each, its limits and how it's measured are in
[The standards](standard.md).

## API 2 against API 1

Scene API 2 is API 1 with the music's grid and stems (`u_grid`, `u_bars`, `u_downbeat`, `u_gridBeat`, `u_stems`,
`u_lock`); nothing else changes, and `mm-scene new` writes `"api": 2`. The uniforms and how to blend by `u_lock` are in
[API 2 against API 1](api-2.md).

## Built-in scenes

Motion Magic's own scenes are checked by the same rules. What only they can use today (brains, touch, location, feeds,
images, coarse fields, a param's own clock) is on one page, [Built-in scenes only, today](built-in-only.md).

## Making one

```sh
mm-scene new northern-lights            # from the starter, which passes every check
cd northern-lights && npm install
npm run preview                         # live in the browser with its controls, themes and demo music
mm-scene check                          # every rule above (a minute or two; --quick for less, --gpu on a Mac)
mm-scene bench --browser                # on a Mac: the GPU checks (E12, A4, M1, H5)
mm-scene pack                           # dist/northern-lights-0.1.0.mmscene
mm-scene install dist/*.mmscene         # on the Mac: adds it to Motion Magic Desktop
```

With Claude Code, the starter's `.mcp.json` connects the `mm-scene` MCP server: `scene_contract` (this page and
the shader contract), `scene_catalog` (the types, tags, rights and feeds a scene.json may use), `scene_new`,
`scene_still` (renders frames for the model to look at), `scene_check`, `scene_metal`, `scene_pack` and `scene_preview`.
