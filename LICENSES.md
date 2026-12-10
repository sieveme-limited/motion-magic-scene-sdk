# Licenses in the Magic Scene™ SDK

Each path in the SDK and the license it is under. This is the one place that names what is not Apache-2.0.

| Path | License |
|---|---|
| Everything not named below (`bin/`, `lib/`, `mcp/`, `schema/`, `docs/`, `test/`, `vendor/host.js`, `vendor/scene-api-*.js`, `vendor/scene-contract.md`, `vendor/reference.js`) | Apache-2.0 ([LICENSE](LICENSE), [NOTICE](NOTICE)) |
| `starter/` | 0BSD ([starter/LICENSE](starter/LICENSE)) |
| `vendor/metal-tools/` | Their own licenses (glslang, SPIRV-Cross, Emscripten), with notices in [vendor/LICENSES/](vendor/LICENSES) |
| `vendor/LICENSES/` | The third-party notices themselves |
| `playwright-core` (installed by npm, not shipped here) | Apache-2.0, Microsoft |

**Marks.** The Apache License 2.0 grants no trademark rights (section 6). Anyone may implement the scene format; what
it may be called follows [docs/trademarks.md](docs/trademarks.md).

**Catalog scenes.** The scenes in the Motion Magic catalog are not part of the SDK. They are listed under the Motion
Magic contributor terms (`LicenseRef-MotionMagic-Contributor-1.0`).

**Earlier versions.** Versions up to 0.1.x were released under the PolyForm Noncommercial License 1.0.0, and that
release stays as it was for those who received it.
