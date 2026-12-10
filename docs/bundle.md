# The bundle

What `mm-scene pack` writes and Motion Magic Desktop reads: one `.mmscene` file, its frozen definition and its signature. The package it is made from is in [The Magic Scene™ API](scene-api.md).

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
