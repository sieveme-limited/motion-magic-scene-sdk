# Starter Scene

A scene for Motion Magic Desktop. This folder is your scene: `scene.json` says who made it and what kind of scene
it is, and `scene.js` is the scene itself. It starts as soft bands of light, so there's something to see straight away.

## With Claude Code

Run `npm install` once, then start Claude Code here:

```sh
claude
```

Say yes when it asks to use the `mm-scene` server, then describe what you'd like to see. Some examples: "make
this into a slow aurora over a dark sea", "start the preview so I can watch it", "check it and fix anything that fails".
When you're happy, say "pack it for submission".

## On your own

```sh
npm run preview      # the scene live in your browser; it reloads when you save scene.js
npm run check        # every rule a scene is held to
npm run pack         # dist/<id>-<version>.mmscene, the file that adds it to Motion Magic Desktop
```

## Next

The Magic Scene™ SDK's `docs/getting-started.md` shows how to see your scene in Motion Magic Desktop, and
`docs/submitting.md` how to send it to us for review (you upload the file yourself; no dev key needed), and
`docs/dev-keys.md` how to sign your scenes with your own dev key. The full rules are in `docs/scene-api.md`.

`scene.json`'s `license` is what your scene is offered under; a listing in the Motion Magic catalog needs the
contributor terms (`LicenseRef-MotionMagic-Contributor-1.0`).
