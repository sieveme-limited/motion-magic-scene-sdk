# Contributing to the Magic Scene™ SDK

Thank you for helping make the Magic Scene SDK better. This repo holds the tools for making scenes for Motion Magic
Desktop: the `mm-scene` command, its MCP server, the starter scene and the docs.

## Bugs and ideas

Open an issue on this repo. For a bug, include:

- the `mm-scene` command you ran and its full output;
- your macOS version and your Node version (`node --version`);
- the scene, or the smallest part of it that shows the problem, if you can share it.

For a security problem, don't open an issue: see [SECURITY.md](SECURITY.md).

## Your own scenes

Scenes don't come here as pull requests. Submit yours at https://sieveme.com/motion-magic/scenes/submit; the
[submitting guide](docs/submitting.md) covers what to send and how it's checked. You upload the file yourself, and you
don't need a [dev key](docs/dev-keys.md) to submit.

## Pull requests

We don't take pull requests yet, since there are no contributor terms. Open an issue instead, and we'll make the
change. Every push and pull request to this repo runs `npm test` on Linux with Node 22 and 24, drawing tests included,
in software GL. What only a Mac can check (the Metal compile, the keychain) is run on a Mac before each release.

## License

The Magic Scene SDK is under the Apache License 2.0, and its starter under 0BSD: [README.md](README.md#license).
