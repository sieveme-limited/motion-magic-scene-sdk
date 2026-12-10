# Platforms

What each step of making a scene runs on. You can make and check a scene on any computer; seeing it in Motion Magic
Desktop, and benching it, takes a Mac. Windows is untested: use WSL, where the Linux column applies.

| Step | macOS | Linux | Windows (WSL) | Needs |
|---|---|---|---|---|
| `mm-scene new`, `mm-scene preview` | ✓ | ✓ | ✓ | Your own browser for the preview; no Playwright |
| `mm-scene check`, `mm-scene still` | ✓ | ✓ | ✓ | Playwright's Chromium (`mm-scene browser install`); software GL off a GPU |
| `mm-scene pack` and the Metal conversion | ✓ | ✓ | ✓ | Playwright's Chromium for preview.png; the converters come with the SDK |
| The Metal compile (part of `check`) | ✓ | skipped | skipped | The Command Line Tools; skipped elsewhere, and E2 says so in an info line |
| `mm-scene check --gpu`, `mm-scene bench` | ✓ | | | A Mac's GPU; `bench --full` needs Motion Magic Desktop |
| Dev keys and signed packs | ✓ | unsigned | unsigned | A Mac's login keychain; off a Mac, `pack` writes an unsigned bundle |
| `mm-scene install`, playing the scene | ✓ | | | macOS 26 or later on Apple silicon, with Motion Magic Desktop (not the Mac App Store edition) |
| Submitting | ✓ | ✓ | ✓ | Any browser, at the submit form; no dev key |

## Drawing without a GPU

Software GL (SwiftShader in the pinned Chromium) is the default renderer on every OS, so the SDK's CI draws what an
author's machine draws without `--gpu`. Frame sizes and run lengths follow the machine's speed: a slow machine checks
smaller and shorter, with relaxed limits. Cost and Detail scaling are estimates and at most warnings without a GPU. The
Metal compile is skipped off a Mac, and E2 says so in an info line. [The standards](standard.md) has each check's
limits.
