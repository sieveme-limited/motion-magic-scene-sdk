# Dev keys: sign your scenes to try them

A dev key lets Motion Magic Desktop play the scenes you make on your own Macs and your testers' Macs, without turning
on unsigned scenes. You don't need one to [submit a scene for review](submitting.md): scenes we accept are signed by
us.

Dev keys work on a Mac: the private half lives in your login keychain. With Claude Code, ask "what's my dev key
status?" and it tells you where you stand.

## How it works

1. **You make the key on your Mac.** It's a pair: a private half that signs your scenes, and a public half that
   anyone may see. The private half goes into your Mac's login keychain and never leaves your Mac.
2. **sieveme.com certifies it.** You sign in on sieveme.com, and it signs your key's public half into a **dev
   certificate** with your display name. It's free, and nobody has to approve it.
3. **Your Mac trusts it.** Motion Magic Desktop asks before it trusts your certificate, and you answer. It shows under
   Settings > Performance > Developer Keys, with the key's short fingerprint, such as `CE5E-2C1C`.
4. **Pack signs your scene.** Once your key is set up, `mm-scene pack` signs every bundle with it.
5. **Add the scene.** Double-click the `.mmscene` file in `dist/`, or run `mm-scene install`.

Everything is checked on the Mac itself; the app never calls home to play your scene.

## The commands

```sh
mm-scene dev-key new --name "Your Name"   # make the key, sign in on sieveme.com, type the code it prints
mm-scene dev-key install                  # this Mac trusts it (answer Trust); prints your link for testers
mm-scene pack                             # signs with your key
mm-scene install dist/*.mmscene           # add the scene
mm-scene dev-key status                   # where you stand; --online also checks the revoked list
mm-scene dev-key renew                    # a fresh certificate: free, no sign-in
mm-scene dev-key revoke                   # if your key is lost or leaked
```

- **`new`** prints a code such as `ABCD-EF12` and your key's short fingerprint, and opens the sign-in page. Sign in,
  type the code, check the fingerprint is the one in your Terminal, and approve. If you have a key already, it says
  approving the new one revokes the old one, and asks first (`--yes` without a terminal). `--no-wait` stops once the
  code is shown; `mm-scene dev-key wait` then finishes. `--no-open` doesn't open the page.
- **`install`** opens your key's link in Motion Magic Desktop, which asks before it trusts it. `--out key.mmdevkey`
  also writes it as a file for testers. `--app <path>` picks a copy of the app.
- **`renew`** is signed by your key itself, so it needs no browser. It prints when a free copy stops playing its
  scenes. `--install` runs `install` right after.
- **`revoke`** asks first, then revokes the key on sieveme.com and removes it from this Mac. If it can't reach
  sieveme.com, your key is kept so you can try again.

**What is sent to sieveme.com:** your key's public half, the display name you give, the time, a random number used
once, and your key's signature over them. Nothing else: no machine name, no email, no files. Your private key is never
sent.

**With Claude Code:** Claude can start `mm-scene dev-key new --no-wait` and read you the code. You sign in, type the
code and approve on sieveme.com yourself; then Claude runs `mm-scene dev-key wait`.

## The 24 hours

On a free copy of Motion Magic Desktop, a dev-signed scene plays for 24 hours from when its certificate was issued.
Renewing the certificate is free (`mm-scene dev-key renew`): renew, pack again, and add the scene again. An unlocked
copy ignores the 24 hours.
Over a dev-signed scene whose 24 hours are over, the desktop shows a quiet caption.

## Testers

Send a tester the `.mmscene` file and your dev key link (`motionmagic://devkey/…`). Their Mac asks them before it
trusts your key, and Settings lists it. Scenes signed with your key then play there too, with the same 24 hours on a
free copy.

## Keep your key safe

- **The private half stays on your Mac.** Never put it in a scene folder, `dist/`, git, an email, a chat or an upload.
  If you find a key file in a scene folder, move it somewhere only you can read before you share anything.
- **Don't paste your key or your certificate into a chat,** including with Claude. A certificate isn't secret, but it
  names your sieveme.com account.
- **Sign in and answer Trust yourself.** The sieveme.com sign-in and the app's Trust prompt are yours to click, never
  Claude's.
- **A new key replaces the old one.** Making another key revokes the certificates of the one before it.
- `mm-scene sign` is a check tool for a throwaway key. It doesn't make a dev key, and the marketplace's own keys are
  never in a file.

## With Claude Code

The SDK's MCP server knows your key's state, read-only (Claude runs the `mm-scene dev-key` commands like any other):

- Ask "what's my dev key status?" or "help me set up my dev key" (the `set-up-dev-key` prompt). Claude calls
  `scene_dev_key` and tells you where you stand and what to do next.
- `scene_dev_key` reports whether your keychain holds a key (never the key itself), your certificate's name, short
  fingerprint and 24 hours, whether this Mac trusts it, how each bundle in `dist/` is signed, and any key file lying
  in your scene folder.
- Claude never makes, opens, moves or deletes a key file for you, and never asks you for one. It never types the
  sign-in code into a browser.

## Where things are

| What | Where |
|---|---|
| The private half | Your login keychain, item "Motion Magic dev key" |
| A sign-in in progress | `~/.config/motionmagic/dev-session` |
| Your certificate | `~/.config/motionmagic/dev-cert` |
| Keys this Mac trusts | `~/Library/Application Support/Motion Magic/dev-keys/` (Settings > Performance > Developer Keys) |

The Mac App Store edition can't add scenes, signed or not. Motion Magic Desktop from https://motionmagicdesktop.com
can.
