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
anything it didn't declare. It draws the scene from `scene.def.json` and never runs a package's JavaScript; see The
bundle.

## The bundle

```json
{ "format": "motionmagic.scene/1",
  "files": { "scene.json": { "utf8": "…" }, "scene.js": { "utf8": "…" }, "scene.def.json": { "utf8": "…" },
             "metal/northern-lights.metal": { "utf8": "…" }, "metal/northern-lights.json": { "utf8": "…" },
             "preview.png": { "base64": "…" }, "review.json": { "utf8": "…" } },
  "integrity": { "<path>": "<SHA-256, lower-case hex>" },
  "report": { },
  "signature": { "v": 2, "keyId": "marketplace-2026", "value": "<base64 Ed25519 signature>" } }
```

A bundle holds only `scene.json`, `scene.js`, `scene.def.json`, `review.json` (the marketplace's review record,
optional), `preview.png`, `LICENSE` (`.md`, `.txt`), `README.md` and `metal/<id>.metal` and `.json`, every one listed in
`integrity`. The `report` is what `mm-scene check` found, for information; the app trusts none of it.

**The frozen definition.** `scene.def.json` is what scene.js registers, as data: scene.js is run twice, in two separate
sandboxes, and the two must register exactly the same thing ("scene.js registers something different each time it
runs" otherwise), with no functions in it (a brain, which the app can't run from a package yet). It is JSON with every
object's keys sorted, at every depth (arrays keep their order), and no whitespace between tokens, written by
JavaScript's `JSON.stringify`, so the same definition is always the same bytes. Its `id` must be scene.json's. The app reads `id`, `name`, `period`, `minDetail`, `params` (`key`, `label`,
`default`, `min`, `max`, `step`, `options` as `[label, value]` pairs, `when`, `crossfade`, `pace`), `frag`, `music`, `stereo`,
`feedback`, `fullRate`, `noMusic`, `sharp`, `noTemporal`, `adaptiveDraw` (`maxGapMs`, `fast`), `themes` (`id`, `name`, `harmony`, `palette`, `params`, `look`), `defaultTheme`, `presets`
(`id`, `name`, `params`) and `tags`; a param key is a letter then letters and digits. It takes at most 12 params, 32
themes, 16 presets and 8 tags. A menu has at most 16
options, each with its own label (a `crossfade` menu at most 8: `u_<key>Mix` has a share for the first 8 only, so the
checks refuse more), and its default is one of them; a slider has `min` below `max`, a `step` above 0 and its default
between them; `default`, `min`, `max`, `step` and every option's value are numbers no larger than 1e9 either way; a
`when` names menu params and at most 16 of their values. A theme's id is 1 to 64 lower-case letters, digits and hyphens
and its name at most 64 characters; its palette is `#rrggbb` for the six palette roles, its params stay inside their
slider's range or between the menu's lowest and highest option, and its look (`speed`, `brightness`, `grain`,
`vignette`) is from 0 to 4. The name, a label, an option's label, a theme's harmony and a color name are text of at
most 300 characters (scene.json's own name and summary too), a `period` is at least 1 s, the shader at most 256 KB
(UTF-8) and the Metal version at most 512 KB, and the whole definition nests lists and objects at most 512 deep (as far
as the app's JSON reader goes). It reads each flag (`music`, `stereo`, `feedback`, `fullRate`, `noMusic`, `sharp`, `noTemporal`, a param's
`crossfade` and `pace`) only as `true` or `false`, so the checks take nothing else; and `adaptiveDraw.maxGapMs` only as a number of milliseconds from 34 to 1000, on a scene that isn't music or feedback (any other block it reads as absent, so the checks refuse it; today the app goes no further than 100 ms, and 67 ms while it upscales the frames). `adaptiveDraw.fast` maps the scene's own sliders to lines, each a finite number of 0 or more: while the magnitude of any one's value is over its line, the scene is drawn at its fixed rate, for what is small and fast enough that the app's sparse measure of the motion could miss it (rain, a thin ribbon, a bolt); it reads nothing else there. A fullRate scene with the block is drawn on every refresh unless its measured motion is slow, and a noTemporal one is measured without ever being temporally upscaled. `mm-scene verify` and `mm-scene check
<file.mmscene>` freeze its scene.js again and refuse a `scene.def.json` that isn't byte for byte what it registers, and
they, `sign`, `install` and `pack` (on what it writes) refuse whatever the app would refuse, in its words (`lib/app.mjs`,
a line-for-line port of the app's checks). A scene.js is frozen in UTC with an `en-US` locale and no clock (it can't read
the date or time while it registers its scene; a date made from numbers or text still works), and an error's stack in
it shows only scene.js's own lines, so the same scene.js freezes to the same bytes on any machine with the same Node.
Plain JavaScript freezes the same on Node 20, 21 and 22; a scene.js that uses a built-in only newer Nodes have, or reads
an error's text or Intl's data, can freeze differently under another, and verify then names both (pack records its
Node, V8, ICU and time zone data in the bundle's report).

**The signature** (version 2) is over this text, UTF-8, each line ending in `\n`: the format line, then `key <keyId>`,
then one line per file in `integrity`, sorted by path (byte order), `<sha256> <path>`:

```
motionmagic.scene/1
key marketplace-2026
3f…a1 metal/northern-lights.json
9c…07 metal/northern-lights.metal
…
5e…c2 scene.json
```

The key id is part of what is signed (letters, digits, `.`, `_` and `-`, at most 64), so a signature can't be moved to
another key's name. A signature without `"v": 2` (the first version signed the hashes alone) is refused: sign it again
with `mm-scene sign`, which checks the bundle first.

**Version 3: a dev key.** A scene maker signs with their own key, certified by sieveme.com:
`"signature": { "v": 3, "cert": "MMDK1-…", "value": "<base64>" }`. The message is version 2's, byte for byte, with the
key id `dev-<fingerprint>`: the first 8 bytes of SHA-256 over the dev public key, as 16 lowercase hex digits. The
envelope has no `keyId`; Motion Magic Desktop derives it from the embedded certificate. It plays the scene only on a Mac
that trusts that dev key (its link opened once there), and on a free copy for 24 hours from the certificate's issue
time. [Dev keys](dev-keys.md) is the maker's guide.

`mm-scene pack` signs version 3 whenever your dev key is set up (`--unsigned` doesn't). `mm-scene verify` reads it as
the app does: the envelope is exactly `v`, `cert` and `value`; the certificate reads; the signature holds under the
certificate's key. It then says whose key it is and who issued it ("ok: orbit 1.2.0, signed with Jane Doe's dev key
CE5E-2C1C (issued … by sieveme.com)"), and on a Mac whether this Mac trusts it and how long a free copy plays it.
Whether a Mac trusts the key, and whether it was revoked, only the app on that Mac decides.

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
| `api` | The scene API version it was written for (2, or 1 for a scene written before it; see API 2 against API 1). The app draws a scene with its own API's header, and refuses a newer one than it knows. `minAppVersion` is optional. |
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
| **High performance** (`performance`) | Looks first with a smooth frame rate (the koi pond) | On an idle Mac it may use the GPU and CPU where they buy quality, up to about three times smoke; the busy guard still glides it to a stop when other apps need the Mac. |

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

| Capability | |
|---|---|
| ★ `music` | Music scenes only. Hears what the Mac plays: levels, beat, spectrum, a 32 ms waveform, chroma, and in scene API 2 the music's grid (beat, bar and tempo) and stems (vocals, drums, bass, other) with how far to trust them. Measured on the Mac, never recorded or sent. |
| `music.stereo` | Left and right waveforms too (needs `music`). |
| `feedback` | Reads its own previous frame (trails, warps). One extra frame of memory. |
| `agents` | Runs a small JavaScript brain each frame (creatures that remember where they are), sandboxed: no network, files, clock or DOM. |
| ★ `touch` | Feels clicks on the desktop picture and Feed actions, through its brain (needs `agents`). |
| ★ `location` | Lets the app use your approximate location (about 1 km) for the weather and daylight feeds. The scene never sees it. |
| `full-rate` | Drawn on every refresh, never at a lower rate (Music scenes always are). |

The app refuses a scene that uses one it didn't declare, and `mm-scene check` fails on it. `agents` and `touch` need
the app with scene brains (the koi pond's, draft PR #12), and the app can't run a brain from a package yet: until it
can, `mm-scene pack`, `mm-scene check --strict` and `--listing` refuse a scene that asks for either. They refuse
`location` and feeds the same way, until the app drives feeds for an added scene. A `full-rate` scene outside Music
says `fullRate: true` in scene.js too, or the app refuses it.

A brain is code. `mm-scene check` runs it in the sandbox for its brain checks, but its drawing checks, `mm-scene still`
and `mm-scene preview` run it by loading the scene's scene.js into a browser page, outside the sandbox. The drawing
checks' page can reach only the checks' own server; the preview runs in your own browser, where the page's content
security policy stops it fetching from anywhere but the preview server, but not from navigating elsewhere. Check a
scene with a brain that you didn't write with `--no-draw`, and draw or preview it only if you trust it.

## Feeds

Only the app's own scenes take feeds for now: the app refuses an added scene that declares any (or the `location`
right), so `mm-scene pack` and `check --strict` refuse it too.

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
  [Live feeds](../vendor/scene-contract.md#live-feeds-built-in-scenes)); `mm-scene` drafts the manifest's `feeds` from it.
- **Credit.** Open-Meteo's data is CC BY 4.0: Settings credits it under the switch while Live shows its weather.

## The standards

Every requirement is a program's check (Josh, 2026-10-17: enforced, or at least testable, before any manual review).
Each has an id from the vetting standard, by type: E for every scene, A for Ambient, M for Music, H for High
performance. Every message in a report starts with its id, and the report ends with a row of them (✓ passed, ✗ failed,
! warned, · measured elsewhere or not run). `mm-scene standard` lists them; `mm-scene check --only E7,M7` runs just
those. Errors stop `pack`; warnings should be fixed before a listing. Everything runs on your own machine, never on a
CI pipeline (Josh, 2026-10-17, for cost).

**Scenes move by time, never by frame count** (E13; Josh 2026-10-19: frame-rate insensitivity of motion is a
constant across all scenes). A frame can come a 120th of a second after the last, a 30th, or a quarter second after a
stall, and a scene must be in the same place either way: scale every per-frame move, zoom, turn and fade by `u_dt`
(`pow(1.0 + zoomPer60th, u_dt * 60.0)`, a turn of `ratePer60th * u_dt * 60.0`), weight each frame's light by how long it
stands for. A brain is stepped in fixed ticks by every host, so it only has to move in `step`, never in `write`
(Brains, in the shader contract). The Mac app holds every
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

**Every scene**

| Id | Rule | How it's checked |
|---|---|---|
| E1 | Contract | The manifest is complete and consistent; it declares every right it uses and uses what it declares; scene.js loads in a sandbox with only `Ambient.registerScene` (a world of its own, in a child process that can't touch the machine), registers the same definition every time it runs (`pack` freezes it) and its id is scene.json's; at most 12 controls; a menu's options each have their own label; the definition within the app's bounds (The frozen definition, above), so the app takes what pack makes; a brain that can't be checked for NaN and for giving the same result twice in its time fails; `colourNames` (a Themeable scene's name for what each palette color draws, which Settings labels its color pickers with) uses palette roles, at most two words each, each its own; a color the shader draws with but doesn't name, or names but never reads, warns |
| E2 | Builds the same everywhere | GLSL both dialects accept (no `#version`, `precision`, own uniforms or textures, GLSL 4.50 reserved words); the Metal conversion succeeds; not flat in silence; no NaN or infinity at its defaults, with every slider at its maximum and with every slider at its minimum, each also with no time passing (`u_dt` 0, as the app draws a still), drawn into a float target with `pow` as the Mac's Metal draws it (`powr`: NaN for `pow(0, 0)` and a negative base, unless the exponent is a whole-number literal); a built-in scene's committed Metal matches the converter |
| E3 | The same at any frame rate | The same 10 s drawn at 30, 60 and 240 fps against 120 fps, for every theme that changes the drawing: the final frames differ by over 2/255 warns, over 4/255 fails; a feedback shader that never reads `u_dt` fails |
| E4 | Colors from the palette | vec3 color literals warn; with every palette color swapped, over 15% of the picture keeping its color fails; with every palette color gray, over 2% still tinted fails |
| E5 | Orange by opacity | With sieveme, at four moments: under 0.5% of the picture in patches of muddy copper. Orange faded in by opacity over the ground, the raised color or anything between stays on the line toward orange; a copper pixel well off every such line, toward blue, is orange mixed with a blue. It counts where such copper fills at least half the square around it (a twelfth of the frame's height across, 5 px at least): orange light along a glowing line over navy (scope's trace) has copper's colors too, but reads as light, not as a muddy patch |
| E6 | Nothing clips | At the defaults: under 0.1% of pixels at 255 in any channel. With every slider at its maximum at once, a corner nobody sets, over 0.1% warns |
| E7 | **No bright or fast flashes** (seizure safety) | 10 s at 60 fps, WCAG 2.3.1: general flashes (0.1 in relative luminance with the darker side under 0.8) and saturated red flashes, over 25% of any field a 12th by a quarter of the view: more than 3 a second fails, 2 warns, sudden jumps warn. At the defaults, at the extremes and with every feed at its wildest, in a 32:9 frame in the sieveme palette; and in a 16:9 frame in every theme (the extremes and wild feeds at the default theme), where the field is a fixed fraction of the frame and so spans half as much of the scene: a flash too small to count at 32:9, or one only a theme's colors or params bring out, fails there. Errors name the theme and the frame (`E7 theme "dusk", 16:9: …`). Small slow blinks pass by area |
| E8 | Themes | A Themeable scene has at least six (`pack`), sieveme first with params equal to the defaults; `defaultTheme`, if given, names one of them (warns on a scene that isn't Themeable, where it does nothing); each palette within 40° of the harmony it names; with a style menu, no two themes that only recolor; every theme draws a picture |
| E9 | Readable with any colors | 24 Random palettes, four of each harmony, made as the app makes them (the same every run): the 95th to 5th percentile luminance contrast keeps at least half of what it has with sieveme and never falls under 1.15:1. Eight Remixes of sieveme (its colors in new roles, ground and raised from the three darkest, as the app does it) are held to the same, as a warning for now |
| E10 | The same at any size and Detail | `minDetail` 0.5 or less; SSIM at least 0.95 between two sizes and at least 0.9 between Detail 0.25 or 0.5 and Detail 1 |
| E11 | The host owns finishing | No grain, vignette or brightness params and no vignette in the shader (errors); grain, brightness or exposure in the shader warns |
| E12 | Cost scales with Detail | `mm-scene bench`: at Detail 0.5, at most 35% of Detail 1's GPU time |
| E13 | **Motion timing**: moves by time, never by frame count | Everything moves the same distance in the same time at any frame rate and after any frame history. A scene moved by `u_time` and `u_phase` alone passes by construction. A **brain** is run for 10 s at 120, 60 and 30 frames a second, unevenly (1 to 4 120ths of a second apart) and through a 250 ms stall, stepped in the hosts' fixed ticks (a 120th of a second each) and written every frame as they do: any value ending over 0.2% (of its size, at least 1) from the 120-a-second run fails (one that moves only in `step` lands exactly; one whose `write` changes what it keeps counts frames). A **feedback** scene's carried-over picture is followed: a texture put in as its previous frame has to go the same way in the same time (0.13 s, shorter for one that moves too far to follow) at 120, 60 and 30 fps, uneven and in one long step; over 5% of the blocks that can be followed in both moving more than 0.75 px another way fails. Music scenes also with steady music. What a scene draws over its trails, and how they fade, is taken out, so only motion counts, never a look |

**By type**

| Id | Rule | How it's checked |
|---|---|---|
| A1 | Calm pace | How much changes between frames 1 s apart, against smoke drawn the same way: 0.5× to 2× (under 0.5× warns), and its fastest region at most 2× smoke's fastest |
| A2 | Seamless loop | A stateless scene draws the same at phase 1 as at phase 0 (within 1/255); one with state never jumps |
| A3 | Interpolates cleanly | Drawn at 30 fps and blended up to 120, the in-between against the truly drawn frame: within 2/255 over the frame and 6/255 in its worst region (double edges). Not for a `fullRate` scene: the app draws it on every refresh and never blends it |
| A4 | About smoke's cost | `mm-scene bench`: GPU time at 3840x1080, Detail 1, at most smoke's on the same Mac |
| A5 | Never moves with the music | The app never gives it the music, whatever Follow the music says; to move with the music, make it a Music scene |
| M1 | Never below 60 fps | `mm-scene bench`: 95th percentile GPU time at 3840x1080 under 3.5 ms at Detail 0.5 and 8.3 ms at Detail 1, at the defaults and at its most extreme look |
| M2 | Drawn every refresh | `music: true` and the `music` right; the app then draws it every refresh with a 30 ms buffer (the app's own test) |
| M3 | The picture keeps up with the sound | The Test signal rests 0.3 s and starts again (so the app's "music is playing" ease is up), drawn at 120 fps against the same frames with the rest going on. Averaged over the pixels that answer most, at least 6% of each one's first 0.1 s of answer shows one frame (8 ms) in: drawn straight from the music shows about 12% (the app's analysis window is still filling), 30 ms of smoothing of its own about 1%. A trail that builds its light over frames looks the same to a program, so under 6% it fails only when the picture has answered less than 15% of its detail by 0.1 s, and otherwise warns: judge the onset by eye (scope warns). A picture that barely changes at all in that 0.1 s (1% or less) only warns; M5 judges whether it moves with music |
| M4 | Alive in silence | Not flat, and never frozen: at least 0.01× smoke's pace with no music (scope, signed off, breathes at about 0.02×) |
| M5 | Loud and quiet | The Demo rhythm changes at least 3% of its detail; at -40 dBFS still at least 2%; at full scale it doesn't clip (E6's limit) |
| M6 | Stereo, if declared | With `music.stereo`: the same sound on the left only and on the right only draws differently, by at least 5% of its detail |
| M7 | Beat safe | E7 with 180 bpm sixteenths and with the Demo rhythm, each with its exact grid, in a 32:9 frame in the sieveme palette and in a 16:9 frame in every theme (an API 2 scene that flashes from `u_grid.x`, once a beat, flashes about 2 times a second at 118 bpm and 3 at 180) |
| M8 | The same with music at any frame rate | E3 with the Demo rhythm |
| H1 | Smooth | The app measures it on glass; `mm-scene bench` reports its cost |
| H2 | Pays for quality only | A declared right it doesn't use fails; turning trails or the brain off must change at least 2% of its detail |
| H3 | Busy guard | The app's own test |
| H4 | Memory | A brain's state stays the same size over 10 minutes (under 1 MB); uniforms under 16 KB |
| H5 | Detail rescue | `mm-scene bench`: at least 1.8× faster at Detail 0.5 |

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
reference smoke's, and at 1920x540 (Detail 0.5) against its own. It times the GPU's work alone: the frame's passes drawn
again, each to a target other than the last's (an Apple GPU skips shading an opaque draw that a later one in the same
pass covers), for at least about 25 ms a run, the median of five runs. A frame's JavaScript and its wait are as long as
a cheap scene's whole frame, so timing frames one by one made smoke 1.7 times itself on an M5 Max. It agrees with the
app's `--bench` to a few hundredths of smoke.

Each scene is timed at 3840x1080 (half the G9) at Detail 1, 0.5 and 0.25, at its defaults and at its most extreme
look, with smoke timed alongside as the yardstick: smoke as it was drawn before 2026-10-19 (`vendor/reference-smoke.js`;
the app's own now draws the same picture for less), which the budgets were set against. The field at a Detail is the app's (`MetalRenderer.fieldSize`): the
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
only at three times its limit and E10 only under 0.7, and otherwise warns. `mm-scene check --gpu` on a Mac runs them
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
alone, and there it runs outside the sandbox: see Rights), in a Chromium page that can reach only the checks' own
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

## API 2 against API 1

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

## Built-in scenes

Motion Magic's own scenes are checked by the same rules. A few things are theirs alone for now: a param's own clock
(`drift`, the shader contract's [A param's own clock](../vendor/scene-contract.md#a-params-own-clock-built-in-scenes)),
images, and exceptions to a rule that Josh grants one by one (`BUILT_IN_EXCEPTIONS` in `lib/catalog.mjs`). A package
can't carry images yet, nor `drift`: `check` refuses either (E1), as it does a package that says `builtIn`, and so does
the app.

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

With Claude Code, the starter's `.mcp.json` connects the `motionmagic-scene` MCP server: `scene_contract` (this page and
the shader contract), `scene_catalog` (the types, tags, rights and feeds a scene.json may use), `scene_new`,
`scene_still` (renders frames for the model to look at), `scene_check`, `scene_metal`, `scene_pack` and `scene_preview`.
