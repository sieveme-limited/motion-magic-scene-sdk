# Submit your scene for review

By the end of this page you'll have sent your scene to us, and you'll know what happens next. If you haven't made one
yet, start with [getting started](getting-started.md).

We'd love to see what you make. Good scenes can be included in Motion Magic, either built into the app or offered on
the scene marketplace once it opens, with your name on them.

## What review looks at

1. **Every automatic check.** `mm-scene pack --listing` runs them all, so if it packs, this part has passed.
2. **Your full bench.** Every submission carries one: `mm-scene bench --full` times your scene in Motion Magic Desktop
   at 1920x1080, 3840x2160, 7680x4320 and 3840x1080, at Detail 1, 0.5 and 0.25, at its defaults and at its most extreme
   look, against the reference smoke in the same run. It writes `bench.json`, and `pack --listing` packs it. We time
   your scene again on our own Mac and compare each case's ratio to the smoke with yours. If they agree (within 25% a
   case, and 15% on the median of all cases), your scene gets its power score from it, the same 1 to 5 the built-in
   scenes show. If they don't, the submission is held and we send you both numbers for each case, so you can bench
   again and resubmit. Nothing is listed while it's held, or before we've timed it.
3. **A look on a real Mac.** We watch it on a large, sharp display (8K included) and check:
   - that it keeps a steady frame rate;
   - that it holds up at full size;
   - that it fits the house look: slow and smooth, never distracting from your work, never flashing, with colors
     taken only from its palette.

## Before you submit

- [ ] It's your own work, or you have the rights to everything in it. Anything ported from another site or person (a
  Shadertoy shader, a snippet from a tutorial) is under a license that lets you and us ship it free in Motion Magic.
  Many Shadertoy shaders are noncommercial share-alike by default, which doesn't. Name each source and its license in
  `credits`. `--listing` warns (E14) when scene.js looks ported.
- [ ] `scene.json` has your details:
  - `publisher.name` and `publisher.id`, but not your email: scene.json goes to everyone who gets the scene, so
    `--listing` refuses `publisher.email`. A public link goes in `publisher.url`, and the form below takes your contact
    details;
  - `credits`, with everyone who made it and what they did. Your credit's `contributorId` is the handle of your
    contributor profile on sieveme.com (lower-case letters, digits and hyphens, like `ada`): it's how we know a credit is
    you;
  - a `summary` that says what it looks like in one sentence;
  - `license` still set to `LicenseRef-MotionMagic-Contributor-1.0`, as `mm-scene new` made it
    ([what it means](#the-license-in-scenejson));
  - `listing.price` set to `free` (or left out). Every scene we publish is free for everyone, so `--listing` refuses
    `credit`. `included` means built into the app, which is ours to decide, so `--listing` refuses it too.
- [ ] You've watched it in Motion Magic Desktop for a few minutes and you're happy with it
  ([see it in Motion Magic Desktop](getting-started.md#see-it-in-motion-magic-desktop)).
- [ ] Its full bench is in your scene's folder. On a Mac with
  [Motion Magic Desktop](https://motionmagicdesktop.com/download) installed (the free download works; the Mac App Store
  edition has no bench), run:

  ```sh
  mm-scene bench --full
  ```

  It takes a while (four sizes, three Details, two looks, with the smoke alongside), and writes `bench.json`. Run it
  again whenever you change `scene.js`: pack refuses a bench of other files, and one older than 30 days.
- [ ] `preview.png` looks good. Pack takes this still for you, and it's the picture people see first, so open it and
  have a look.
- [ ] It packs with the listing rules. With Claude Code, say "pack it for submission" (or use the
  `submit-for-review` prompt, which goes through this list with you). On your own, run:

  ```sh
  mm-scene pack --listing
  ```

### The license in scene.json

`LicenseRef-MotionMagic-Contributor-1.0` names the Motion Magic contributor terms, the terms an accepted scene is listed
under. `mm-scene pack --listing` requires it, so a scene sent for review keeps it.

The Motion Magic Contributor Terms will be published at `https://sieveme.com/motion-magic/scenes/terms` once our
lawyer has reviewed them, before we accept the first scene. In short:
- **Free to publish.** Publishing costs you nothing, and every scene we publish is free for everyone. If we ever offer
  paid scenes, bundles or a subscription, that comes only in a new version of the terms, and only for scenes whose
  makers accept it.
- **Your scene stays yours.** You keep the copyright and may share it anywhere else.
- **You let us ship it, list it and share it, free:** a non-exclusive, worldwide license to redistribute it in Motion
  Magic, on motionmagicdesktop.com and sieveme.com, show it and keep it working.
- **You can withdraw it:** its listing comes down within 14 days, and a scene built into the app leaves it in a release
  30 or more days later. Copies people already have keep working.

You're 18 or older to accept them; anyone younger can still make scenes and share them with a dev key. Our thanks:
while you have a scene listed, a free Motion Magic Desktop license.

Until they're published, the license id means only what your scene's `LICENSE` file says: we may review your scene and
contact you about it, and nothing is listed, shipped or sold without your yes.

You can share a scene yourself under another license, such as `MIT`: scene.json takes any SPDX id, and the scene still
packs without `--listing`. Change it back before you submit.

You don't need a [dev key](dev-keys.md) to submit. A dev key is for trying a scene on your own Macs and your testers';
a scene we accept is signed by us before anyone else gets it.

## Submit it

Upload the `.mmscene` file from your scene's `dist/` folder at **https://sieveme.com/motion-magic/scenes/submit**.

Upload it yourself: Claude can pack it for you, but never sends it or fills in the form. The form asks for your name,
email and phone number, so we can talk to you about your scene. If you're signed in to
sieveme.com, they're filled in for you. You'll also confirm that the scene is yours to share, and that we may review
it and contact you about it.

## What happens next

- We review it on a real Mac and get in touch using the details you gave.
- There are three possible outcomes:
  - **accepted for inclusion**;
  - **some changes first**, with notes on what to change;
  - **not this time**.
- **Nothing is listed, shipped or sold without your yes.** The terms for contributors aren't published yet. When they
  are, we'll send them to you. You accept them on sieveme.com, signed in, and an accepted scene goes out only once
  everyone credited with a `contributorId` has. Until then, submitting lets us review your scene and talk to you about
  it, nothing more.
- **How it reaches people:** a scene we pick is built into Motion Magic, in both the Mac App Store edition and Motion
  Magic Desktop. Other accepted scenes become free signed downloads for Motion Magic Desktop on
  motionmagicdesktop.com/scenes. Every scene we publish is free for everyone.
- **Where your name shows:** in your scene's tooltip in Settings, in About Motion Magic for a scene built into the app,
  on its page and your contributor page on sieveme.com, and in the release notes of the version that ships it. Never
  over the scene on the desktop. Links show only on sieveme.com.
- Your scene stays yours.

## Bugs in the SDK

Something wrong with `mm-scene`, the MCP server or these docs? Open an issue on the SDK's repo, as
[CONTRIBUTING.md](../CONTRIBUTING.md) describes. Scenes come through the form above, never as pull requests.

## Selling your scene

A scene you make from the starter is your own, and the SDK puts no non-commercial rule on it: the starter is under
0BSD. A scene listed in the Motion Magic catalog is listed under the contributor terms
([above](#the-license-in-scenejson)). More in [the SDK's license](../README.md#license).

Naming your scene: [trademarks.md](trademarks.md) says how to mention Motion Magic and the Magic Scene™ SDK.
