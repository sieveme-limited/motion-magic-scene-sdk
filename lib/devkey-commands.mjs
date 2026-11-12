// mm-scene dev-key new|wait|renew|install|status|revoke, pack's signing, and install's app finder. Everything that
// touches the world comes in `deps` (the keychain, the issuer, `open`, the clock, the terminal), so the checks run each
// command against a key store in memory and a stand-in issuer; bin/mm-scene.mjs passes the real ones.
//
// What lives where (lib/devkey.mjs CUSTODY): the private half in the login keychain (lib/keychain.mjs); the certificate
// in ~/.config/motionmagic/dev-cert; a sign-in in progress in ~/.config/motionmagic/dev-session; the keys this Mac
// trusts in the app's own folder, read-only here. Nothing private is ever written to a file, printed or put on a command
// line.
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, platform } from "node:os";
import { basename, dirname, join } from "node:path";
import { shownLine } from "./check.mjs";
import {
  CUSTODY, DEV_CAS, FILE_EXTENSION, LINK_PREFIX, WINDOW_HOURS, caName, checkCA, dateOf, devKeyStatus, fingerprint,
  formatDevKeyStatus, privateKeyFromPkcs8, publicRawOf, readCert, secondsOf, shortFingerprint, signBundleV3, state,
} from "./devkey.mjs";
import { friendly, OFF_MAC, promotePending } from "./keychain.mjs";
import { issuerClient, hostOf, MIN_INTERVAL, SESSION_SECONDS } from "./issuer.mjs";

export const BUNDLE_ID = "com.sieveme.motionmagic";
export const STORE_BUNDLE_ID = "com.sieveme.motionmagic.appstore";
export const APP_NAME = "Motion Magic Desktop";
export const GET_IT = "https://motionmagicdesktop.com";
export const sessionPath = (home) => join(home, ".config", "motionmagic", "dev-session");
const TRUST_WAIT_S = 120;

/** The real world, for bin/mm-scene.mjs. `store` is made only when a command needs the keychain. */
export function realDeps({ store, ask } = {}) {
  return {
    home: homedir(),
    platform: platform(),
    store,
    client: (host) => issuerClient({ host }),
    open: (target, app) => execFileSync("open", app ? ["-a", app, target] : [target], { stdio: "ignore" }),
    now: () => new Date(),
    sleep: (ms) => new Promise((ok) => setTimeout(ok, ms)),
    isTTY: Boolean(process.stdin.isTTY && process.stdout.isTTY),
    ask,
    out: (line = "") => console.log(line),
    run: (cmd, args) => execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 15000 }),
  };
}

// MARK: files

/** A folder of this user's, made 0700, never through a link. */
function privateDir(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const st = lstatSync(dir);
  if (!st.isDirectory() || (typeof process.getuid === "function" && st.uid !== process.getuid()))
    throw friendly(`${dir} isn't a folder of yours; move it aside and try again`);
  chmodSync(dir, 0o700);
}

/** Writes `text` to `path` (0600) through a temporary file in the same folder, refusing a path that is a link. */
export function writePrivate(path, text) {
  privateDir(dirname(path));
  try { if (!lstatSync(path).isFile()) throw friendly(`${path} isn't a plain file; move it aside and try again`); } catch (e) { if (e.friendly) throw e; }
  const tmp = join(dirname(path), `.${basename(path)}.${randomBytes(6).toString("hex")}`);
  writeFileSync(tmp, text, { mode: 0o600, flag: "wx" });
  renameSync(tmp, path);
}

/** A small plain file of this user's as text, or null. */
function readSmall(path, max = 8192) {
  try {
    const st = lstatSync(path);
    if (!st.isFile() || st.size > max || (typeof process.getuid === "function" && st.uid !== process.getuid())) return null;
    return readFileSync(path, "utf8");
  } catch { return null; }
}

export const readCertFile = (home) => readSmall(CUSTODY.cert(home))?.trim() || null;

function readSession(home) {
  const t = readSmall(sessionPath(home));
  if (!t) return null;
  try {
    const s = JSON.parse(t);
    return typeof s?.session === "string" && typeof s.host === "string" && typeof s.fingerprint === "string" ? s : null;
  } catch { return null; }
}

/** Whether the app on this Mac trusts this certificate's key: its file in the app's dev-keys folder names the same key. */
export function trustedHere(home, cert) {
  const t = readSmall(join(CUSTODY.trusted(home), `${cert.fingerprint}.${FILE_EXTENSION}`));
  return t != null && readCert(t).cert?.publicKey === cert.publicKey;
}

// MARK: helpers

const needMac = (deps) => { if (deps.platform !== "darwin") throw friendly(OFF_MAC); };
const storeOf = (deps) => { needMac(deps); if (!deps.store) throw friendly(OFF_MAC); return deps.store; };
const localTime = (date) => date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/** A yes/no on a terminal; without one, `yes` (from --yes) or the default. */
async function confirm(deps, question, { yes = false, dflt = false } = {}) {
  if (yes) return true;
  if (!deps.isTTY || !deps.ask) return dflt;
  const a = String(await deps.ask(`${question} `)).trim().toLowerCase();
  return a === "" ? dflt : a === "y" || a === "yes";
}

/** The private key in the store, for signing; the DER is zeroed once the key object is made. */
function loadKey(store, { pending = false } = {}) {
  const der = store.read({ pending });
  if (!der) return null;
  try { return privateKeyFromPkcs8(der); } finally { der.fill(0); }
}

/**
 * A certificate from the issuer, checked before anything is kept: it reads, it is for `publicRaw`, and its CA signature
 * holds where this SDK knows the CA. Returns readCert's cert.
 */
export function acceptCert(text, publicRaw, devCAs = DEV_CAS) {
  const r = readCert(text);
  if (!r.cert) throw friendly(`sieveme.com's certificate doesn't read (${r.problem}), so nothing was kept; try again`);
  if (r.cert.fingerprint !== fingerprint(publicRaw)) throw friendly("sieveme.com's certificate isn't for this key, so nothing was kept; try again, and tell sieveme if it happens again");
  if (checkCA(text, devCAs) === "bad") throw friendly("the certificate wasn't issued by sieveme.com, so nothing was kept");
  return r.cert;
}

function windowLine(cert, now) {
  const s = state(cert, { limited: true, now: secondsOf(now) });
  return s.state === "running"
    ? `On a free copy of ${APP_NAME}, scenes signed with this key play until ${localTime(dateOf(s.until))} (${WINDOW_HOURS} hours). Renewing is free: mm-scene dev-key renew. An unlocked copy ignores the ${WINDOW_HOURS} hours.`
    : `On a free copy, its ${WINDOW_HOURS} hours are over: renew (free) with mm-scene dev-key renew. An unlocked copy still plays its scenes.`;
}

function testIssuerLine(cert) {
  return cert.caKeyId === 0 ? `This key is from the test issuer: it plays in local and tester builds of ${APP_NAME}, not in a public release.` : null;
}

// MARK: dev-key new and wait

export async function devKeyNew(deps, { name, host, noOpen = false, noWait = false, yes = false } = {}) {
  const store = storeOf(deps);
  const client = deps.client(hostOf(host));
  const had = store.info().present || readCertFile(deps.home) != null;
  if (had) {
    deps.out(`You have a dev key already. Approving a new one revokes the old one, and scenes signed with the old key stop playing on testers' Macs once they trust your new link.`);
    if (!(await confirm(deps, "Replace it? [y/N]", { yes }))) throw friendly(deps.isTTY ? "kept your dev key; nothing changed" : "kept your dev key; pass --yes to replace it");
  }
  const { privateKey } = generateKeyPairSync("ed25519");
  const raw = publicRawOf(privateKey);
  const fp = fingerprint(raw);
  const der = privateKey.export({ format: "der", type: "pkcs8" });
  try { store.write(der, fp, { pending: true }); } finally { der.fill(0); }
  let started;
  try { started = await client.startSession(privateKey, { name }); }
  catch (e) { store.remove({ pending: true }); throw e; }
  const expiresAt = new Date(deps.now().getTime() + started.expiresIn * 1000).toISOString();
  writePrivate(sessionPath(deps.home), JSON.stringify({ host: client.host, session: started.session, code: started.code, fingerprint: fp, expiresAt, interval: started.interval }) + "\n");
  deps.out(`Sign in on ${new URL(client.host).hostname} and type this code: ${started.code}`);
  deps.out(`Only approve key ${shortFingerprint(fp)}, the one this Terminal made.`);
  deps.out(`  ${started.url}`);
  if (!noOpen) { try { deps.open(started.url); } catch { deps.out("(open the address above in your browser)"); } }
  if (noWait) { deps.out("Then run: mm-scene dev-key wait"); return { state: "started", code: started.code, fingerprint: fp }; }
  return waitForApproval(deps, client);
}

export async function devKeyWait(deps, { host } = {}) {
  storeOf(deps);
  const s = readSession(deps.home);
  if (!s) throw friendly("No sign-in is waiting: run mm-scene dev-key new.");
  return waitForApproval(deps, deps.client(hostOf(host ?? s.host)));
}

async function waitForApproval(deps, client) {
  const store = deps.store;
  const s = readSession(deps.home);
  if (!s) throw friendly("No sign-in is waiting: run mm-scene dev-key new.");
  const pending = store.info({ pending: true });
  const key = pending.present && pending.fingerprint === s.fingerprint ? loadKey(store, { pending: true }) : null;
  const drop = () => { rmSync(sessionPath(deps.home), { force: true }); };
  if (!key) { drop(); throw friendly("The key this sign-in is for isn't in your keychain any more: run mm-scene dev-key new again."); }
  let interval = Math.max(MIN_INTERVAL, Number(s.interval) || MIN_INTERVAL);
  const until = Math.min(Date.parse(s.expiresAt) || 0, deps.now().getTime() + SESSION_SECONDS * 1000);
  deps.out(`Waiting for the sign-in (code ${s.code}); Ctrl-C leaves it for mm-scene dev-key wait.`);
  for (;;) {
    if (deps.now().getTime() > until) { drop(); store.remove({ pending: true }); throw friendly("The sign-in expired: run mm-scene dev-key new again."); }
    const r = await client.poll(key, s.session);
    if (r.state === "approved") {
      const cert = acceptCert(r.cert, publicRawOf(key));
      promotePending(store);
      writePrivate(CUSTODY.cert(deps.home), r.cert + "\n");
      drop();
      deps.out(`Your dev key ${cert.short} is certified for ${shownLine(cert.name)} by ${caName(cert.caKeyId)}.`);
      const t = testIssuerLine(cert);
      if (t) deps.out(t);
      deps.out(windowLine(cert, deps.now()));
      deps.out("Next: mm-scene dev-key install, so this Mac trusts it.");
      return { state: "approved", cert };
    }
    if (r.state === "denied") { drop(); store.remove({ pending: true }); throw friendly("The sign-in was declined on sieveme.com, so nothing was kept."); }
    if (r.state === "expired") { drop(); store.remove({ pending: true }); throw friendly("The sign-in expired: run mm-scene dev-key new again."); }
    if (r.state === "slow-down") interval = Math.max(interval + MIN_INTERVAL, Number(r.interval) || 0);
    await deps.sleep(interval * 1000);
  }
}

// MARK: renew

export async function devKeyRenew(deps, { host, install = false, app } = {}) {
  const store = storeOf(deps);
  const key = loadKey(store);
  if (!key) throw friendly("No dev key on this Mac: run mm-scene dev-key new.");
  const client = deps.client(hostOf(host));
  const text = await client.renew(key);
  const cert = acceptCert(text, publicRawOf(key));
  writePrivate(CUSTODY.cert(deps.home), text + "\n");
  deps.out(`Renewed: ${shownLine(cert.name)}'s dev key ${cert.short}, issued ${cert.issuedAt}.`);
  deps.out(windowLine(cert, deps.now()));
  deps.out("To carry it: run mm-scene dev-key install on this Mac, and pack again for your testers.");
  if (install) await devKeyInstall(deps, { app });
  return { cert };
}

// MARK: install (trust)

export async function devKeyInstall(deps, { app, out } = {}) {
  needMac(deps);
  const text = readCertFile(deps.home);
  const r = text ? readCert(text) : null;
  if (!r?.cert) throw friendly(text ? `Your certificate file doesn't read (${r.problem}): run mm-scene dev-key renew.` : "No dev certificate on this Mac: run mm-scene dev-key new.");
  const found = findDesktopApps(deps, { given: app });
  const chosen = chooseApp(deps, found);
  if (chosen.flavor === "public release" && r.cert.caKeyId === 0) throw friendly("This key is from the test issuer; a public release won't trust it. Use a tester or local build.");
  const link = LINK_PREFIX + text;
  if (out) {
    if (!out.endsWith(`.${FILE_EXTENSION}`)) throw friendly(`--out names a .${FILE_EXTENSION} file`);
    writeFileSync(out, text + "\n");
    deps.out(`wrote ${out}`);
  }
  deps.open(link, chosen.path);
  await awaitTrust(deps, r.cert);
  deps.out(`Send testers this link, or the .${FILE_EXTENSION} file from --out; each Mac asks before it trusts your key:`);
  deps.out(`  ${link}`);
  return { link };
}

/** Waits up to 2 minutes for the app to trust `cert`'s key on this Mac (on a terminal, or when `always`). */
async function awaitTrust(deps, cert, { always = false } = {}) {
  if (trustedHere(deps.home, cert)) { deps.out("Trusted on this Mac."); return true; }
  if (!deps.isTTY && !always) { deps.out(`Answer Trust in ${APP_NAME}.`); return false; }
  deps.out(`Answer Trust in ${APP_NAME}…`);
  for (let i = 0; i < TRUST_WAIT_S; i++) {
    await deps.sleep(1000);
    if (trustedHere(deps.home, cert)) { deps.out("Trusted on this Mac."); return true; }
  }
  deps.out(`Not trusted yet. It shows under Settings > Performance > Developer Keys once you answer Trust.`);
  return false;
}

// MARK: status

export async function devKeyStatusCommand(deps, { dir = null, online = false, json = false, host } = {}) {
  const info = deps.platform === "darwin" && deps.store ? (() => { try { return deps.store.info(); } catch { return null; } })() : null;
  const s = devKeyStatus({ home: deps.home, dir, now: deps.now(), keychain: info ? info.present : null, keyFingerprint: info?.fingerprint ?? null });
  if (online && s.cert?.name) {
    const r = await deps.client(hostOf(host)).revokedList();
    s.revoked = r.problem ? { problem: r.problem }
      : { revoked: r.list.keys.includes(s.cert.fingerprint) || r.list.certs.includes(s.cert.certId), asOf: r.list.generated };
  }
  if (json) { deps.out(JSON.stringify(s, null, 2)); return s; }
  deps.out(formatDevKeyStatus(s));
  if (s.revoked) deps.out(s.revoked.problem ? `Revoked list: ${s.revoked.problem}.` : s.revoked.revoked ? "REVOKED on sieveme.com: make a new key with mm-scene dev-key new." : `Not revoked as of ${shownLine(s.revoked.asOf)}.`);
  return s;
}

// MARK: revoke

export async function devKeyRevoke(deps, { yes = false, host } = {}) {
  const store = storeOf(deps);
  const origin = hostOf(host);
  const key = loadKey(store);
  if (!key) throw friendly(`No dev key on this Mac. To revoke one you lost, sign in on ${origin}/motion-magic/developers.`);
  deps.out(`Scenes signed with key ${shortFingerprint(fingerprint(publicRawOf(key)))} stop playing once each Mac gets the revoked list; remove it now under Settings > Performance > Developer Keys.`);
  if (!(await confirm(deps, "Revoke it? [y/N]", { yes }))) throw friendly(deps.isTTY ? "not revoked" : "not revoked: pass --yes to revoke it");
  try { await deps.client(origin).revoke(key); }
  catch (e) { throw friendly(`${e.message}. Your key is kept, so you can try again, or revoke it on ${origin}/motion-magic/developers.`); }
  store.remove();
  rmSync(CUSTODY.cert(deps.home), { force: true });
  deps.out("Revoked, and removed from this Mac.");
}

// MARK: pack's signing

/**
 * How pack signs: { mode: "sign", sign(bundle), note, warning? }, { mode: "unsigned", note }, or a refusal (thrown).
 * `unsigned` is --unsigned.
 */
export function packSigning(deps, { unsigned = false } = {}) {
  const UNSIGNED = `Unsigned: ${APP_NAME} adds it only in tester and local builds. Sign your scenes with a free dev key: mm-scene dev-key new.`;
  if (unsigned) return { mode: "unsigned", note: `Unsigned (--unsigned): ${APP_NAME} adds it only in tester and local builds.` };
  if (deps.platform !== "darwin" || !deps.store) return { mode: "unsigned", note: `Unsigned: dev keys live in a Mac's login keychain, so off a Mac pack doesn't sign. ${APP_NAME} adds an unsigned scene only in tester and local builds.` };
  if (!deps.store.info().present) return { mode: "unsigned", note: UNSIGNED };
  const text = readCertFile(deps.home);
  const cert = text ? readCert(text).cert : null;
  if (!cert) throw friendly("not packed: your dev key has no certificate that reads: run mm-scene dev-key renew, or pack --unsigned");
  const key = loadKey(deps.store);
  if (!key) return { mode: "unsigned", note: UNSIGNED };
  if (fingerprint(publicRawOf(key)) !== cert.fingerprint) throw friendly("not packed: your certificate isn't for the key in your keychain: run mm-scene dev-key renew, or pack --unsigned");
  const over = state(cert, { limited: true, now: secondsOf(deps.now()) }).state === "over";
  return {
    mode: "sign",
    cert,
    sign: (bundle) => signBundleV3(bundle, key, text),
    note: `signed with ${shownLine(cert.name)}'s dev key ${cert.short}`,
    warning: over ? "On a free copy this won't play until you renew (free): mm-scene dev-key renew." : null,
  };
}

// MARK: the app

/** A copy's Info.plist as JSON, or null. */
function infoOf(deps, app) {
  try { return JSON.parse(deps.run("plutil", ["-convert", "json", "-o", "-", join(app, "Contents", "Info.plist")])); } catch { return null; }
}

/** What a copy is, from its Info.plist: the same reading as License.build. */
export function flavorOf(info) {
  if (info?.MMBeta === true) return "tester build";
  return info?.MMRelease === true ? "public release" : "local build";
}

/**
 * The copies of Motion Magic Desktop on this Mac (never the store edition): Spotlight's, plus /Applications and
 * ~/Applications in case Spotlight is off. { apps: [{ path, version, flavor, mtime }], store: bool }.
 */
export function findDesktopApps(deps, { given } = {}) {
  needMac(deps);
  const exists = deps.exists ?? existsSync;
  if (given) {
    const info = exists(given) ? infoOf(deps, given) : null;
    if (!info) throw friendly(`${given} isn't a copy of ${APP_NAME}`);
    if (info.CFBundleIdentifier === STORE_BUNDLE_ID) throw friendly(`The Mac App Store edition can't add scenes; ${APP_NAME} from ${GET_IT} can.`);
    if (info.CFBundleIdentifier !== BUNDLE_ID) throw friendly(`${given} isn't a copy of ${APP_NAME}`);
    return { apps: [{ path: given, version: String(info.CFBundleShortVersionString ?? "?"), flavor: flavorOf(info), given: true, mtime: 0 }], store: false };
  }
  const mdfind = (id) => { try { return deps.run("mdfind", [`kMDItemCFBundleIdentifier == '${id}'`]).split("\n").filter((l) => l.endsWith(".app")); } catch { return []; } };
  const paths = new Set(mdfind(BUNDLE_ID));
  for (const p of ["/Applications", join(deps.home, "Applications")]) if (exists(join(p, `${APP_NAME}.app`))) paths.add(join(p, `${APP_NAME}.app`));
  const apps = [];
  for (const path of paths) {
    const info = infoOf(deps, path);
    if (info?.CFBundleIdentifier !== BUNDLE_ID) continue;
    let mtime = 0;
    try { mtime = (deps.mtime ?? ((p) => statSync(p).mtimeMs))(path); } catch {}
    apps.push({ path, version: String(info.CFBundleShortVersionString ?? "?"), flavor: flavorOf(info), mtime });
  }
  return { apps, store: apps.length === 0 && mdfind(STORE_BUNDLE_ID).length > 0 };
}

/** The copy to use: /Applications first, then ~/Applications, then the newest; said aloud. */
export function chooseApp(deps, { apps, store }) {
  if (!apps.length) {
    throw friendly(store
      ? `The Mac App Store edition can't add scenes; ${APP_NAME} from ${GET_IT} can.`
      : `${APP_NAME} isn't installed. Get it at ${GET_IT}, or point to a copy with --app.`);
  }
  const rank = (a) => (a.path.startsWith("/Applications/") ? 0 : a.path.startsWith(join(deps.home, "Applications") + "/") ? 1 : 2);
  const chosen = [...apps].sort((a, b) => rank(a) - rank(b) || b.mtime - a.mtime)[0];
  deps.out(`Using ${APP_NAME} ${shownLine(chosen.version)} (${chosen.flavor}) at ${shownLine(chosen.path)}${chosen.given ? "" : "; pick another with --app"}.`);
  return chosen;
}

/**
 * mm-scene install: tells the person what the chosen copy will say, offers the trust link a dev-signed scene needs, then
 * opens the scene with that copy (the add sheet is the person's click). `verified` is verifyBundle's result.
 */
export async function installScene(deps, file, verified, { app } = {}) {
  needMac(deps);
  const chosen = chooseApp(deps, findDesktopApps(deps, { given: app }));
  const dev = verified.devSigned, signed = verified.signed || !!verified.bundle?.signature;
  if (!signed && chosen.flavor === "public release") throw friendly("not installed: a public release adds only signed scenes: mm-scene dev-key new, then pack again");
  if (dev && dev.caKeyId === 0 && chosen.flavor === "public release") throw friendly("not installed: this key is from the test issuer; a public release won't trust it");
  if (dev) {
    const cert = readCert(verified.bundle.signature.cert).cert;
    if (cert && !trustedHere(deps.home, cert)) {
      const yes = await confirm(deps, `This Mac doesn't trust ${shownLine(cert.name)}'s dev key ${cert.short} yet. Open it in ${APP_NAME} to trust it? [Y/n]`, { dflt: true });
      if (!yes) throw friendly(`not installed: ${APP_NAME} adds it once this Mac trusts the key (mm-scene dev-key install, or its maker's link)`);
      deps.open(LINK_PREFIX + verified.bundle.signature.cert, chosen.path);
      if (!(await awaitTrust(deps, cert, { always: true }))) throw friendly("not installed: answer Trust first, then run mm-scene install again");
    }
  }
  deps.open(file, chosen.path);
  deps.out(`opened ${shownLine(basename(file))} with ${APP_NAME}; it asks before it adds the scene.`);
  return chosen;
}
