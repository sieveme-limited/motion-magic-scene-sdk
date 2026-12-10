# What stays stable

What will not break under you as the Magic Scene™ SDK moves on, and what may. Every change is listed in the
[changelog](../CHANGELOG.md).

## Early access

The SDK is in early access: its versions are 0.x, and it is free in this version. What a 0.x version promises:

- **A patch** (0.2.0 to 0.2.1) never breaks anything on this page.
- **A minor version** (0.2 to 0.3) may change `mm-scene`'s commands and flags, the MCP server's tool names and
  arguments, and the shape of the check report (`check --json`). Each such change is listed under **Breaking** in the
  changelog, with what to do about it.
- **Never, in any 0.x version:**
  - a check id (E1, M3, A4 and so on) changing what it means; a retired id is never used again;
  - a scene API's header changing (below);
  - the bundle format `motionmagic.scene/1`, or `manifestVersion` 1 of scene.json, losing a field or changing what one
    means. They only grow.
- **Where the tools run:** Node 22 and 24, on macOS and Linux. The Metal steps (`check --gpu`, `bench`) need a Mac.
- **Forward only:** each release comes from the SDK's current line. An older 0.x version is never patched; move up to
  the newest.

## Scene APIs are frozen

Each scene API's header (`vendor/scene-api-<n>.js`) is never edited once it is released: a change is a new API with a
new number. A package says its API in scene.json, and is packed, verified and drawn by the checks with its own API's
header, as the app draws it. So a scene written for scene API 1 still draws as it did when a newer API arrives.

## What the app promises

This is Motion Magic Desktop's promise, not the SDK's: the app keeps drawing scenes made for every scene API it has
released. If one is ever retired, the retirement is announced in this changelog and in the app's release notes at least
one app version ahead. There is no fixed period while the SDK is in early access.

## What an added scene can't do yet

Some things only Motion Magic's own scenes have today: brains, touch, location, live feeds, images, a param's own clock
and coarse fields. The list, with what the app and the checks do about each, is in the scene API's
[What an added scene can't do yet](scene-api.md#what-an-added-scene-cant-do-yet). Each row is a "not yet", not a promise
of when.

## Identifiers

The JSON Schema ids under `motionmagic.sieveme.com` are names, not addresses: nothing is served there yet. They stay as
they are.
