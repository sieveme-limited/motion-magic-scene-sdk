# Working on this scene

This folder is a scene package for Motion Magic Desktop, made with the Magic Scene™ SDK: `scene.json` (the manifest) and `scene.js` (the scene). The
`motionmagic-scene` MCP server in `.mcp.json` has the tools; read `scene_contract` before changing anything.

- The person you're helping may not be a programmer. Talk in plain words about what they'll see, not about shader
  code; show them stills as you go, and offer `scene_preview` so they can watch it live with its controls.
- Look at your work: `scene_still` renders frames you can see (pass several `times` to see motion). Don't judge a
  scene from its code alone.
- Finish every change with `scene_check` until it reports no errors, and fix warnings where you can.
- The house look: slow and smooth, never distracting from the screen; colors only from the six palette uniforms;
  orange faded in by opacity, never mixed with blue; no grain or vignette of your own (the app adds them).
- Keep `colourNames` in `scene.js` true to what each palette color draws (two words at most): Settings labels the
  color pickers with them.
- Never bright or fast flashes (seizure safety). Everything with state moves by `u_dt`, so it looks the same at 60 and
  120 fps. Stateless scenes loop seamlessly in `u_phase`.
- Keep the id in `scene.json` and `scene.js` the same, and never rename it after release.
- Declare every capability the scene uses in `scene.json`, with a reason a person would accept.
- When they're happy with it ("pack it for submission"): fill in `publisher.name`, `publisher.id`, `credits` and
  `summary` in `scene.json` with them, then `scene_pack` with `listing`. Tell them where the `.mmscene` is, how to try
  it in Motion Magic Desktop (the SDK's `docs/getting-started.md`, "See it in Motion Magic Desktop"), and that they
  submit it themselves at https://sieveme.com/motion-magic/scenes/submit. Never upload it or fill in that form for them.
  The `submit-for-review` prompt walks it. Nothing is listed, shipped or sold without their yes.
- Keys and signing: call `scene_dev_key` whenever they ask about keys, signing, certificates or "unsigned", and follow
  its steps and rules. Never ask for, show, open, move or delete a key file; the sieveme.com sign-in and the app's
  Trust prompt are theirs to click. A dev key is for trying a scene on their Macs; submitting doesn't need one.
