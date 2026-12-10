# Magic Scene™ SDK

Make your own scenes, the live pictures Motion Magic Desktop draws on your desktop. A scene you add shows on your
desktop and in Motion Magic's own screen saver; the macOS screen saver can't show it yet. Describe a scene to Claude Code and it writes, looks at and checks it for you, or write the shader yourself. Then send
it to us for review.

**New here? Start with [Make your own scene for Motion Magic](docs/getting-started.md),** then
[submit your scene for review](docs/submitting.md).

**Publish it, free.** Publishing costs nothing, and every scene we accept is free for everyone, with your name on it.
Your scene stays yours: you let us ship it, list it and share it ([submitting](docs/submitting.md)).

## Quick start

```sh
git clone https://github.com/sieveme-limited/motion-magic-scene-sdk
cd motion-magic-scene-sdk && npm link     # puts mm-scene and mm-scene-mcp on your PATH
mkdir -p ~/scenes && cd ~/scenes           # your scenes live outside the SDK's folder
mm-scene new northern-lights               # a folder with a small working scene to change into yours
cd northern-lights && npm install
claude                                     # with Claude Code: say what you'd like to see
npm run preview                            # or by hand: watch it live while you edit scene.js
```

## Docs

- [docs/getting-started.md](docs/getting-started.md): from nothing to your scene in Motion Magic Desktop, with Claude
  Code or on your own.
- [docs/scene-api.md](docs/scene-api.md): the Magic Scene API's entry page: packages, scene.json, the three types
  (Ambient, Music, High performance), tags (Themeable, Reacts to) and rights, with a summary of each page below.
- [docs/dev-keys.md](docs/dev-keys.md): signing your scenes with your own dev key, to try them on your Macs and your
  testers'.
- [docs/submitting.md](docs/submitting.md): what review looks at, how to submit, what happens next, and selling your scene.
- [docs/standard.md](docs/standard.md): the standards, every check by id, its limits and how it's measured.
- [docs/api-2.md](docs/api-2.md): what scene API 2 (the music's grid and stems) adds to API 1.
- [docs/bundle.md](docs/bundle.md): the `.mmscene` bundle, the frozen definition and its signatures.
- [docs/built-in-only.md](docs/built-in-only.md): what only Motion Magic's own scenes can use today (brains, touch,
  location, feeds, images, coarse fields, a param's own clock).
- [docs/platforms.md](docs/platforms.md): what each step runs on: macOS, Linux and Windows.
- [docs/stability.md](docs/stability.md): what stays stable, and what an added scene can't do yet.
- [docs/trademarks.md](docs/trademarks.md): how to name what you make with the SDK.
- [CONTRIBUTING.md](CONTRIBUTING.md): reporting a bug or an idea for the SDK itself.
- [CHANGELOG.md](CHANGELOG.md) and [ROADMAP.md](ROADMAP.md): what changed in each release, and what is decided next.
- [vendor/scene-contract.md](vendor/scene-contract.md): the shader contract, which covers the shader's inputs, the
  palette, time and music.

## Install

Node 22 or 24 (the LTS releases), then `npm ci` in the SDK's folder. That installs its one dependency,
playwright-core (pinned, Apache-2.0), which the drawing checks and stills draw through; nothing is installed globally.
`mm-scene browser` says which browser draws and its version; if it finds none, `mm-scene browser install` fetches the
SDK's pinned Chromium into Playwright's shared cache. `mm-scene doctor` lists what this machine has and lacks. The Metal conversion needs nothing to install: glslang and
spirv-cross come with the SDK in `vendor/metal-tools/`, built as WebAssembly and pinned to the versions the app's own
scenes use (`MM_SCENE_METAL_TOOLS=path` uses the `glslangValidator` and `spirv-cross` on your PATH instead). On a
Mac, `check` also compiles the Metal with the Command Line Tools (`xcode-select --install`), as the app does; without
them, or with `MM_SCENE_NO_METAL_COMPILE=1`, it says so and goes on.

Install Node with nvm, as [docs/getting-started.md](docs/getting-started.md#what-you-need) shows, so Node and global
tools need no administrator; `brew install node@24` works only for the account that installed Homebrew. If `npm link`
fails with EACCES, run `npm config set prefix ~/.npm-global` and add `~/.npm-global/bin` to your PATH; don't use sudo.

Which Node packs a scene can matter: `scene.def.json` is what that Node made of scene.js. A scene.js in plain JavaScript
freezes to the same bytes on Node 22 and 24 (the starter and every built-in scene without a brain do, on 22.23.3 and
24.21.0).
One that uses a built-in only newer Nodes have (`Object.groupBy`, say), or puts an error's text or Intl's data in its
definition, can freeze differently under another Node, so verify a bundle under the Node that packed it; `mm-scene
verify` names both when they differ (pack records its Node, V8, ICU and time zone data in the bundle's report).

```sh
npm link                      # in this folder: puts mm-scene and mm-scene-mcp on your PATH (or: npm i -g .)
```

## Commands

```sh
mm-scene new northern-lights [--type ambient|music|performance]
cd northern-lights && npm install
npm run preview               # http://127.0.0.1:5178/?live, reloads on save
mm-scene check                # every rule; --quick, --listing, --no-draw, --only E7,M7, --json
mm-scene bench --browser      # on a Mac: the GPU checks (cost, Detail scaling, 60 fps for Music)
mm-scene standard             # every check by id, for which types, and where it's tested
mm-scene standard E7          # one check: what it measures, its limits and how to fix it
mm-scene still --time 600     # preview.png at 10 minutes in
mm-scene pack --listing       # dist/northern-lights-0.1.0.mmscene, with its frozen definition (scene.def.json)
mm-scene verify dist/*.mmscene    # hashes, signature, and the frozen definition against scene.js
mm-scene install dist/*.mmscene   # on the Mac: finds Motion Magic Desktop (--app), offers your key's trust first
mm-scene dev-key new          # on a Mac: your dev key (login keychain) and its sieveme.com certificate
mm-scene dev-key install      # this Mac trusts your key; prints the link for testers
mm-scene dev-key status       # also: wait, renew (free, no sign-in), revoke
mm-scene catalog              # the types, tags, rights and feeds a manifest may use
mm-scene --version            # the SDK's version, its scene API and Node
```

A flag a command doesn't take is refused, with the ones it does take. `mm-scene help <command>` (or `<command> --help`)
prints one command's lines.

Every check of your scene runs on your own machine; nothing is uploaded.

## Claude Code

A scene folder's `.mcp.json` connects the server when you open the folder in Claude Code, once `npm install` has run
there. Elsewhere:

```sh
claude mcp add mm-scene -- mm-scene-mcp
```

Tools: `scene_contract`, `scene_catalog`, `scene_new`, `scene_check`, `scene_still` (renders frames as images the model
can look at), `scene_metal`, `scene_pack`, `scene_preview`, `scene_dev_key` (your dev key's state and the next step, read-only).
The names are fixed from 0.2: a new tool only adds. Each tool has a title and annotations: the five that only read
(`scene_contract`, `scene_catalog`, `scene_check`, `scene_still`, `scene_dev_key`) say so, which lets Claude Code run them
side by side. An argument a tool doesn't take, or one out of range, comes back as an error naming it and what the tool
takes. A folder whose `.mcp.json` still names the server `motionmagic-scene` keeps working.
Resources: the guides (`mmscene://docs/getting-started`, `…/scene-api`, `…/dev-keys`, `…/submitting`, `…/standard`,
`…/api-2`, `…/bundle`, `…/built-in-only`, `…/platforms`, `…/stability`) and
`mmscene://dev-key/status`. Prompts: `set-up-dev-key` and `submit-for-review`. The server's instructions carry how to
contribute; `scene_dev_key` has your dev key's state (the server asks the keychain only when it is called). The server
needs nothing beyond the SDK and its one dependency, playwright-core. The scene folder's `CLAUDE.md` tells Claude how
to work on a scene.

Long calls: `scene_check`, `scene_still` and `scene_pack` report each step as progress (load, Metal convert and
compile, start the browser, each drawing check), with a heartbeat every 10 s, so Claude Code shows where a check is
and doesn't time it out. Press Esc to cancel one: the check stops and the browser it started closes. They take turns,
one at a time, as two drawings at once would skew each other's timing checks; a call that waits says how many are
ahead. Closing Claude Code stops a running check and its browser.

Which folder: a tool's `dir` when it is absolute; otherwise (a relative `dir`, or none) the client's project folder,
which the server asks for with MCP roots (Claude Code answers with the folder you opened), else the folder the server
was started in. Every tool that acts on a folder
ends its first text with a `Folder:` line naming the one it used.

## What's inside

| Path | |
|---|---|
| `bin/mm-scene.mjs` | The command line |
| `mcp/server.mjs` | The MCP server (stdio) |
| `lib/catalog.mjs` | Types, capabilities, feeds, budgets, and every limit and pattern of a scene definition: the one list, held to the app's Swift by `test/run.mjs`'s drift tests (and the Random palette by `test/fixtures/random-palette.json`, checked on both sides) |
| `lib/manifest.mjs`, `lib/scene.mjs`, `lib/sandbox.mjs` | The checks that need no GPU: manifest, rights, GLSL hygiene, themes, brains; scene.js and its brain run in a child process under Node's permission model |
| `lib/standard.mjs` | The vetting standard: every check's id, types and thresholds |
| `lib/render.mjs`, `lib/harness.html` | The drawing checks in headless Chromium, and the live preview |
| `lib/audio-sim.js`, `lib/flash.js` | The app's music analysis offline (Test signal, Demo rhythm), and the WCAG flash count |
| `lib/palette.mjs` | Random palettes and Remixes as the app makes them, and the harmony check |
| `lib/bench.mjs` | `mm-scene bench`: GPU timings in the app or Chromium (the same field sizes and extreme looks as the app's SceneBench), judged by type |
| `lib/metal.mjs`, `lib/metal-compile.swift` | GLSL to Metal, the same converters and settings the app's own scenes use; on a Mac, the Metal compiled as the app compiles it |
| `lib/contract.mjs` | The shader contract as a package maker reads it |
| `lib/freeze.mjs` | The frozen definition (`scene.def.json`): what scene.js registers, as canonical JSON, the only part of a package the app loads |
| `lib/bundle.mjs` | The `.mmscene` format, hashes and Ed25519 signing (version 2: the key id is signed too) |
| `lib/devkey.mjs` | Dev certificates (`MMDK1-…`) read as the app reads them, bundle signature version 3 (signing and reading), and a maker's key state (`scene_dev_key`) |
| `lib/keychain.mjs` | The dev key's private half in the login keychain, through `/usr/bin/security`, never on a command line |
| `lib/issuer.mjs` | sieveme.com's dev-key issuer, as its client: signed requests, the sign-in code, renew and revoke |
| `lib/devkey-commands.mjs` | `mm-scene dev-key`, pack's signing and install's app finder |
| `test/issuer-stand-in.mjs` | A stand-in issuer on 127.0.0.1 for the checks and for trying `mm-scene dev-key new --host` by hand |
| `lib/app.mjs` | What the app refuses in a bundle (ScenePackages.read, checkDefinition, SceneLayout), ported line for line and in its words; run by check, pack, verify, sign and install |
| `starter/` | What `mm-scene new` copies |
| `lib/metal-tools.mjs` | Runs the vendored glslang and spirv-cross (`vendor/metal-tools/`), checked against their pinned hashes first |
| `vendor/` | Copies from the app: its scene host, the scene API, the shader contract and a reference scene; the Metal converter (`vendor/metal-tools/`); and third-party notices (`vendor/LICENSES/`) |
| `test/run.mjs` | `npm test` |

## Stability

The SDK is in early access (0.x) and free in this version. Scene API headers are frozen, so a scene keeps drawing as it
did; check ids and the bundle format never change meaning. What a 0.x version may change, and what the app promises, is
in [docs/stability.md](docs/stability.md); every change is in the [changelog](CHANGELOG.md).

## License

The Magic Scene™ SDK's tools and scene format are open source, under the Apache License 2.0 ([LICENSE](LICENSE),
[NOTICE](NOTICE)). The starter is under 0BSD ([starter/LICENSE](starter/LICENSE)), so a scene you make from it is
yours, with no notice of ours to carry. What is not under the Apache License 2.0 is listed in
[LICENSES.md](LICENSES.md).

Motion Magic and Magic Scene are trademarks of sieveme limited. Call what you make a scene for Motion Magic, "built with
the Magic Scene™ SDK"; [docs/trademarks.md](docs/trademarks.md) says what a scene's name may use.

Third-party code: `vendor/reference.js` contains simplex noise from webgl-noise (© 2011 Ashima Arts, © 2011-2016
Stefan Gustavson) under the MIT License; its notice is in [vendor/LICENSES/webgl-noise.txt](vendor/LICENSES/webgl-noise.txt).
`vendor/metal-tools/` is glslang 16.6.0 (© The Khronos Group Inc. and others; BSD-3-Clause, BSD-2-Clause, MIT,
Apache-2.0 and GPL-3.0 with the Bison exception), notice in [vendor/LICENSES/glslang.txt](vendor/LICENSES/glslang.txt);
SPIRV-Cross vulkan-sdk-1.4.363.0 (© Arm Limited and others; Apache-2.0, some files also MIT), notice in
[vendor/LICENSES/spirv-cross.txt](vendor/LICENSES/spirv-cross.txt); both built with Emscripten, whose runtime and libc
(MIT) are in them, notice in [vendor/LICENSES/emscripten.txt](vendor/LICENSES/emscripten.txt).

