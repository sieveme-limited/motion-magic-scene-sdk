# Make your own scene for Motion Magic

By the end of this page you'll have your own scene running on your Mac, and a file you can send us for review.

A scene is one of the live, slowly moving pictures Motion Magic Desktop draws on your desktop. A scene you add
shows on your desktop and in Motion Magic's own screen saver; the macOS screen saver can't show it yet. Each one is a small shader (a program that colors every pixel) plus a few settings: controls such as
speed or glow, and themes that recolor it. Every scene is one of three types:

- **Ambient:** calm and cheap to draw, for all day behind your work.
- **Music ♪:** drawn from the music you're playing, and smooth at 60 frames a second or more.
- **High performance:** the looks come first, for a powerful Mac.

There are two ways to make one. **With Claude Code** you describe the scene in your own words, and Claude writes it,
looks at it and checks it for you. You don't need to know how to write shaders. **On your own** you write the shader
yourself, and the same tools check it. Both start the same way.

## What you need

- **A Mac with Apple silicon and macOS 26 or later, with Motion Magic Desktop** (https://motionmagicdesktop.com), to
  see your scene on your own screen. The Mac App Store edition can't add your own scenes. You can make a scene on any
  computer.
- **Node.js 22 or later.** Check with `node --version`. If it's missing, install it with nvm, which puts Node in your
  home folder, so neither Node nor the SDK's tools need an administrator's password. In Terminal, run these one at a
  time:

  ```sh
  touch ~/.zshrc
  ```

  ```sh
  curl -fsSL https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.8/install.sh | bash
  ```

  Then quit Terminal, open it again, and run:

  ```sh
  nvm install 24
  ```

  `node --version` now prints v24 and a little more. If you installed Homebrew yourself, `brew install node@24` does the
  same in one step (Homebrew prints a line to add Node to your PATH; run it); on any other account Homebrew stops with
  "Permission denied". The installer from nodejs.org asks for an administrator's password, and `npm link` below then
  needs the fix under "When something goes wrong".

- **Git.** Check with `git --version`. On a Mac, running it the first time offers to install it.
- **Claude Code**, if you'd like Claude's help (recommended). Install it from https://claude.com/claude-code, then
  check with `claude --version`.
- **Chromium for Playwright**, which the SDK uses to draw your scene for checks and stills:

  ```sh
  npm i -g playwright@latest
  ```

  ```sh
  npx playwright install chromium
  ```

  Check with `npx playwright --version`. Running `mm-scene check --quick` in a scene folder later also tells you if
  Chromium is missing.

- The Metal conversion (glslang and spirv-cross) comes with the SDK; there's nothing to install.
- **The Command Line Tools** (on a Mac, optional), so `mm-scene check` compiles that Metal as the app does. Check with
  `xcode-select -p`; install with `xcode-select --install`. Without them the check says the Metal wasn't compiled and
  goes on. A compile proves the Metal builds on your Mac's macOS; the app does a little more, and an older macOS may
  still differ.

## Get the SDK

The SDK is a set of tools called `mm-scene`, plus an MCP server that lets Claude Code use them. Download it and
connect it to your terminal:

```sh
git clone https://github.com/sieveme-limited/motion-magic-scene-sdk
```

```sh
cd motion-magic-scene-sdk && npm link
```

Check that it worked. This should print the list of `mm-scene` commands:

```sh
mm-scene --help
```

## Start a scene

Keep your scenes in a folder of their own, outside the SDK's folder, so updating the SDK never touches them:

```sh
mkdir -p ~/scenes && cd ~/scenes
```

Pick a short name for your scene in lower-case letters with hyphens, such as `northern-lights`. Then make its folder
and step into it:

```sh
mm-scene new northern-lights
```

```sh
cd northern-lights && npm install
```

For a scene that moves with the music, add `--type music` to `mm-scene new`. For one that puts its looks first, add
`--type performance`.

Your folder already holds a small working scene (soft bands of light), so you can see something straight away and
change it into yours. The two files that matter are `scene.json` (its name, who made it, its type) and `scene.js`
(the scene itself).

## With Claude Code (recommended)

1. In your scene's folder, start Claude Code:

   ```sh
   claude
   ```

2. Claude Code asks whether to use the `motionmagic-scene` MCP server from this folder. Say yes. That gives Claude the
   scene tools, and its eyes: it can render your scene and look at the pictures.
3. Say what you'd like, in your own words. For example:
   - "Make this into a slow aurora over a dark sea."
   - "Use deep greens and a pale gold, and make it calmer."
   - "Start the preview so I can watch it."
   - "Make it a music scene that swells with the bass."
   - "Check it and fix anything that fails."
4. Claude reads the rules every scene follows, writes the scene, renders stills to look at its own work and runs the
   checks. You'll see the pictures it makes. Ask for changes as often as you like ("slower", "less orange", "the
   bands are too sharp").
5. Watch it live. Ask Claude to "start the preview", or run `npm run preview` in another terminal window, and open the
   address it gives you. The preview has the scene's controls, themes and demo music, and it reloads whenever the
   scene changes.

Claude can see stills but not your screen. You're the judge of how it feels on your own display, at full size, over
a few minutes. Leave it running for a while before you call it done.

When you're happy, say **"pack it for submission"**. Claude runs every check with the listing rules and writes your
scene's file to `dist/`, for example `dist/northern-lights-0.1.0.mmscene`. You then upload that file yourself, as
[submitting](submitting.md) shows; Claude never sends it for you.

## On your own

1. Start the live preview, and open the address it prints:

   ```sh
   npm run preview
   ```

2. Open `scene.js` in your editor. The shader is the `frag` text, and the controls and themes are just above it. Save
   the file and the preview reloads.
3. Check it as you go. Each problem comes with an id such as `E7`, and `mm-scene standard` explains every id:

   ```sh
   mm-scene check --quick
   ```

4. Take a still at a given moment, for example 10 minutes in:

   ```sh
   mm-scene still --time 600
   ```

5. When it's ready, put your own details in `scene.json`: `publisher` (your name and a short handle; not your email,
   since scene.json goes to everyone who adds the scene), `credits` (everyone who made it) and `summary` (what it looks like, in one sentence). Then pack it with the listing
   rules:

   ```sh
   mm-scene pack --listing
   ```

The full rules are in [scene-api.md](scene-api.md), and the shader's inputs (time, colors, music) are in the shader
contract ([../vendor/scene-contract.md](../vendor/scene-contract.md)).

## See it in Motion Magic Desktop

Motion Magic Desktop plays scenes signed by us, and scenes signed with a dev key it trusts. A dev key is free, takes a
minute to set up, and nobody has to approve it. On a Mac:

1. **Make your dev key:**

   ```sh
   mm-scene dev-key new --name "Your Name"
   ```

   It makes the key on your Mac (its private half goes into your login keychain), opens a sign-in page on
   sieveme.com and prints a code such as `ABCD-EF12`. Sign in, type that code, check the key's short fingerprint
   matches the one in your Terminal, and approve. The certificate comes back on its own.
2. **Trust it on this Mac:**

   ```sh
   mm-scene dev-key install
   ```

   Motion Magic Desktop asks whether to trust your key; answer Trust.
3. **Pack your scene.** `mm-scene pack` now signs it with your dev key.
4. **Add it:**

   ```sh
   mm-scene install dist/*.mmscene
   ```

   or double-click the `.mmscene` file in `dist/`. Motion Magic asks before it adds the scene. Then choose it on the
   Desktop page of the panel that opens from Motion Magic's icon in the menu bar, or in Settings > Scene. It shows on
   your desktop and in Motion Magic's own screen saver.

On a free copy of Motion Magic Desktop, a dev-signed scene plays for 24 hours from when its certificate was issued.
Renewing is free and needs no sign-in: `mm-scene dev-key renew`, then pack again. An unlocked copy ignores the 24 hours.
[Dev keys](dev-keys.md) covers testers, renewing and revoking. You don't need a dev key to submit a scene.

A tester build of Motion Magic Desktop also adds unsigned scenes once you turn them on
(`defaults write com.sieveme.motionmagic allowUnsignedScenes -bool true`; add only scenes you made or trust, and turn it
off with `defaults delete com.sieveme.motionmagic allowUnsignedScenes` when you're done). A public release adds signed
scenes only.

## When something goes wrong

- **"Your login keychain is locked".** You ran `mm-scene dev-key` over SSH or before signing in to the Mac. Run it in
  Terminal on the Mac itself, or unlock the keychain with `security unlock-keychain`.
- **The sign-in page asks for a code.** Type the code your own Terminal printed. If the page shows a key fingerprint
  that isn't the one in your Terminal, don't approve it: someone else started that sign-in.
- **"This key is from the test issuer".** It plays in tester and local builds of Motion Magic Desktop, not in a public
  release.
- **"your certificate isn't for the key in your keychain".** Run `mm-scene dev-key new` to make a new key, or
  `mm-scene pack --unsigned` for now.

- **Claude doesn't have the scene tools.** In the scene's folder, run `npm install` again, then restart `claude`.
  `claude mcp list` should show `motionmagic-scene` as connected.
- **`mm-scene: command not found`.** Run `npm link` again in the `motion-magic-scene-sdk` folder (also after you
  change Node with nvm: each Node has its own global tools).
- **`nvm: command not found`.** Quit Terminal and open it again. If it's still missing, run `touch ~/.zshrc`, then the
  nvm install command again.
- **`npm link` fails with EACCES.** Your Node installs global tools into a folder that needs an administrator. Install
  Node with nvm as under "What you need" instead, or run `npm config set prefix ~/.npm-global` and add
  `~/.npm-global/bin` to your PATH. Don't use sudo.
- **"the drawing checks need Playwright" or "Playwright's Chromium isn't installed".** Run the two Playwright
  commands under "What you need".
- **"the SDK's Metal converter (vendor/metal-tools) is missing or damaged".** A file the SDK converts with is gone or
  changed. Run `git pull` in the `motion-magic-scene-sdk` folder, or clone it again.
- **"Metal not compiled".** The check couldn't compile the Metal on this Mac (no Command Line Tools, or
  `MM_SCENE_NO_METAL_COMPILE=1` is set). It goes on without; install the tools with `xcode-select --install` to have it
  compiled.
- **A check fails.**
  - Read its message first: it says what it saw.
  - The letter tells you which group of rules it's from: E for every scene, A for Ambient, M for Music and H for High
    performance.
  - `mm-scene standard` lists them all.
  - With Claude Code, just say "fix it".
- **The scene won't add to Motion Magic Desktop.** The app says why when it refuses a file. Turn on unsigned scenes
  (above), and check it's Motion Magic Desktop, not the Mac App Store edition.
- **My scene isn't in the list.** Motion Magic Desktop's Settings > Desktop scene shows each added scene it couldn't
  load and why.

## Next

When your scene is packed and you like it on your own screen, [submit it for review](submitting.md).

**Publish it, free.** Publishing costs nothing, and every scene we accept is free for everyone, with your name on it.
Your scene stays yours: you let us ship it, list it and share it. [Submitting](submitting.md) has the details.
