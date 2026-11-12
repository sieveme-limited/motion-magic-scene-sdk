// Dev keys, as a scene maker's tools see them: reading a dev certificate (format 1, MMDK1-…) and what this Mac holds of
// a maker's key, read-only. A dev key is the maker's own Ed25519 pair; sieveme.com signs its public half into a dev
// certificate, Motion Magic Desktop trusts that certificate after asking, and then plays scenes signed with the key
// (bundle signature v3). The private half never leaves the Mac: nothing here reads it, only whether the keychain holds
// it. Trust is the app's call, so nothing here checks the certificate's CA signature either.
//
// The certificate's layout: 0 format (1) · 1 CA key id · 2 product (1) · 3 flags (0) · 4–7 issued, seconds since
// 2026-01-01 (uint32 BE) · 8–15 certificate id · 16–23 account id · 24–55 the dev public key (raw Ed25519) · 56 name
// length n (1…64) · 57… the display name (UTF-8, NFC, one line) · then 64 bytes of signature. Its text is `MMDK1-` and
// the bytes in base64url without padding; its link `motionmagic://devkey/<text>`. In the Motion Magic repo,
// tools/devkey/devkey.mjs re-exports this and adds the issuer's half (certificate signing, the full check, the revoked
// list).
import { createHash, createPrivateKey, createPublicKey, sign as edSign, verify as edVerify } from "node:crypto";
import { closeSync, existsSync, lstatSync, openSync, readFileSync, readSync, readdirSync } from "node:fs";
import { homedir, platform } from "node:os";
import { join } from "node:path";
import { shownLine } from "./check.mjs";
import { signedMessage } from "./bundle.mjs";
import { keyInfo } from "./keychain.mjs";

export const EPOCH_MS = Date.UTC(2026, 0, 1);
export const SIGNED_PREFIX = "motionmagic-devcert-v1\n";
export const TEXT_PREFIX = "MMDK1-";
export const LINK_PREFIX = "motionmagic://devkey/";
export const FILE_EXTENSION = "mmdevkey";
export const HEADER_BYTES = 57;
export const SIGNATURE_BYTES = 64;
export const MAX_NAME_BYTES = 64;
export const SIGNATURE_VERSION = 3;
export const WINDOW_HOURS = 24;
/** The scalars ScenePackages.oneLine drops besides controls and line breaks: the direction marks. */
const DIRECTION = new Set([0x061c, 0x200e, 0x200f, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069]);

/**
 * Whether this SDK has `mm-scene dev-key`; the guidance follows it. On in the repo; the public export refuses it until
 * sieveme.com's production issuer answers and a public release trusts the production CA (release/sdk.md).
 */
export const COMMANDS_READY = true;
/** Whether sieveme.com's production issuer answers (release/sdk.md, Before). Set by hand once it does. */
export const PRODUCTION_ISSUER_LIVE = true;

/**
 * The dev-CA public halves the app trusts (DevKeys.testCA, DevKeys.productionCA), raw 32-byte Ed25519 in base64; null
 * while the app's is nil. Public, so mirrored here; the drift test keeps them equal to the Swift.
 */
export const DEV_CAS = { 0: "iQ9/2J4BPqOnXw9eoAaR5pFA9WCq3/Ws11P2PhJJTm8=", 1: "DDP0K4k5TEZwhTDqcZG02HHSyeSIl0PLix9UHODhN4Y=" };
/** Who a CA key id stands for, in what people read. */
export const CA_NAMES = { 0: "the test issuer (tester and local builds only)", 1: "sieveme.com", 255: "the vectors' CA (no build trusts it)" };
export const caName = (id) => CA_NAMES[id] ?? `CA ${id}`;

/**
 * Where a maker's dev key lives, so the commands and the status agree: the private half in the login keychain, the
 * certificate beside it in the maker's config, and the copies the app trusts in its own folder.
 */
export const CUSTODY = {
  keychainService: "Motion Magic dev key",
  keychainAccount: "motionmagic-dev-key",
  cert: (home) => join(home, ".config", "motionmagic", "dev-cert"),
  trusted: (home) => join(home, "Library", "Application Support", "Motion Magic", "dev-keys"),
};

/** The addresses every guide and the MCP server give for contributing; one list, so they can't drift. */
export const CONTRIBUTING = {
  submit: "https://sieveme.com/motion-magic/scenes/submit",
  commercial: "https://sieveme.com/motion-magic/scenes/commercial",
  // The contributor terms an accepted scene is listed under, published once counsel has reviewed them.
  terms: "https://sieveme.com/motion-magic/scenes/terms",
  allowUnsigned: "defaults write com.sieveme.motionmagic allowUnsignedScenes -bool true",
};

/** The DER prefixes of an Ed25519 key: SPKI before the raw public half, PKCS#8 before the 32-byte seed. */
const SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");
export const PKCS8_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");
export const publicKeyFromRaw = (raw) =>
  createPublicKey({ key: Buffer.concat([SPKI_PREFIX, Buffer.from(raw)]), format: "der", type: "spki" });
export const publicRawOf = (key) => createPublicKey(key).export({ format: "der", type: "spki" }).subarray(-32);
/** A private key from its PKCS#8 DER (bytes, or base64 as the keychain holds it). */
export const privateKeyFromPkcs8 = (der) =>
  createPrivateKey({ key: Buffer.isBuffer(der) ? der : Buffer.from(der, "base64"), format: "der", type: "pkcs8" });

export const isId16 = (s) => typeof s === "string" && /^[0-9a-f]{16}$/.test(s);
export const secondsOf = (date) => Math.floor((date.getTime() - EPOCH_MS) / 1000);
export const dateOf = (seconds) => new Date(EPOCH_MS + seconds * 1000);

/** The first 8 bytes of SHA-256 over the raw public key, as 16 lowercase hex digits. */
export const fingerprint = (publicRaw) => createHash("sha256").update(Buffer.from(publicRaw)).digest().subarray(0, 8).toString("hex");
/** What people see: its first 4 bytes, uppercase, `ABCD-1234`. */
export const shortFingerprint = (fp) => `${fp.slice(0, 4)}-${fp.slice(4, 8)}`.toUpperCase();

/** A format-1 certificate's fields, or null when its bytes aren't laid out as one (the text doesn't read). */
export function decode(bytes) {
  const b = Buffer.from(bytes);
  if (b.length < HEADER_BYTES + SIGNATURE_BYTES || b.length !== HEADER_BYTES + b[56] + SIGNATURE_BYTES) return null;
  const n = b[56];
  return {
    format: b[0], caKeyId: b[1], product: b[2], flags: b[3], issued: b.readUInt32BE(4),
    certId: b.subarray(8, 16).toString("hex"), accountId: b.subarray(16, 24).toString("hex"),
    publicKey: b.subarray(24, 56).toString("base64"), nameBytes: b.subarray(HEADER_BYTES, HEADER_BYTES + n),
    payload: b.subarray(0, HEADER_BYTES + n), signature: b.subarray(HEADER_BYTES + n),
  };
}

export const formatText = (bytes) => TEXT_PREFIX + Buffer.from(bytes).toString("base64url");
export const link = (text) => LINK_PREFIX + text;

/**
 * The bytes of a certificate's text, or null when it doesn't read: the `MMDK1-` prefix, then base64url without
 * padding, written the one way it encodes (so a text has one form). Whitespace and line breaks anywhere are ignored.
 */
export function parseText(text) {
  if (typeof text !== "string") return null;
  const s = text.replace(/\s/g, "");
  if (!s.startsWith(TEXT_PREFIX)) return null;
  const body = s.slice(TEXT_PREFIX.length);
  if (!/^[A-Za-z0-9_-]+$/.test(body) || body.length % 4 === 1) return null;
  const bytes = Buffer.from(body, "base64url");
  return bytes.toString("base64url") === body ? bytes : null;
}

/**
 * A display name is 1…64 bytes of UTF-8 in NFC, with no control, line-break or direction character, and something in
 * it besides spaces. Returns the name, or null.
 */
export function readName(nameBytes) {
  const b = Buffer.from(nameBytes);
  if (b.length < 1 || b.length > MAX_NAME_BYTES) return null;
  let s;
  try { s = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(b); } catch { return null; }
  if (s.normalize("NFC") !== s) return null;
  for (const ch of s) {
    const u = ch.codePointAt(0);
    if (/\p{Cc}/u.test(ch) || u === 0x2028 || u === 0x2029 || DIRECTION.has(u)) return null;
  }
  return /^\p{Zs}*$/u.test(s) ? null : s;
}

/**
 * A good certificate's state on a copy: "playing" when not limited, else "running" until min(issued, now) + the window,
 * then "over". Times in seconds since the epoch.
 */
export function state({ issued }, { limited, now, hours = WINDOW_HOURS }) {
  if (!limited) return { state: "playing" };
  const until = Math.min(issued, now) + hours * 3600;
  return now < until ? { state: "running", until } : { state: "over", since: until };
}

/**
 * What a person can see of a certificate's text, or { problem } when it doesn't read: its name, short fingerprint,
 * issue time and ids. The app's own check (the CA signature, the revoked list) decides whether it's trusted.
 */
export function readCert(text) {
  const bytes = parseText(text);
  if (!bytes || bytes.length < 4) return { problem: "it isn't a dev certificate (MMDK1-…) that reads" };
  if (bytes[0] !== 1 || bytes[3] !== 0) return { problem: "it's made for a newer Motion Magic Desktop; update the SDK" };
  const c = decode(bytes);
  if (!c) return { problem: "it isn't a dev certificate (MMDK1-…) that reads" };
  if (c.product !== 1) return { problem: "it's for another product" };
  const name = readName(c.nameBytes);
  if (name == null) return { problem: "its name can't be shown safely" };
  const fp = fingerprint(Buffer.from(c.publicKey, "base64"));
  return {
    cert: { name, fingerprint: fp, short: shortFingerprint(fp), issued: c.issued, issuedAt: dateOf(c.issued).toISOString(),
      certId: c.certId, accountId: c.accountId, caKeyId: c.caKeyId, publicKey: c.publicKey },
  };
}

/**
 * Whether a certificate's CA signature holds: "good", "bad", or "unknown" when this SDK doesn't hold that CA's public
 * half (DEV_CAS, or the CAs a caller passes, such as the vectors' 255 in the checks).
 */
export function checkCA(text, devCAs = DEV_CAS) {
  const c = decode(parseText(text) ?? []);
  if (!c) return "bad";
  const raw = Object.hasOwn(devCAs, c.caKeyId) ? devCAs[c.caKeyId] : null;
  if (raw == null) return "unknown";
  const pub = publicKeyFromRaw(typeof raw === "string" ? Buffer.from(raw, "base64") : raw);
  return edVerify(null, Buffer.concat([Buffer.from(SIGNED_PREFIX, "ascii"), c.payload]), pub, c.signature) ? "good" : "bad";
}

// MARK: bundle signature v3

/** The bundle signed with a dev key, its certificate embedded: `{ v: 3, cert, value }` over v2's message for `dev-<fp>`. */
export function signBundleV3(bundle, privateKey, certText) {
  const raw = publicRawOf(privateKey);
  const c = decode(parseText(certText) ?? []);
  if (!c || Buffer.from(c.publicKey, "base64").compare(raw) !== 0) throw new Error("the certificate isn't for this dev key");
  const { signature, ...unsigned } = bundle;
  const value = edSign(null, Buffer.from(signedMessage(unsigned, `dev-${fingerprint(raw)}`), "utf8"), privateKey).toString("base64");
  return { ...unsigned, signature: { v: SIGNATURE_VERSION, cert: certText, value } };
}

/** What the app's padded base64 reader (Data(base64Encoded:)) takes. */
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
/** DevKeys.Refusal's first three reasons, the ones a bundle carries in itself; the drift test holds them to the Swift. */
export const V3_REFUSALS = {
  unknownKind: "its signature is of a kind this app doesn't know",
  unreadableCert: "its dev key's certificate can't be read",
  badSignature: "its dev key signature doesn't match its files",
};

/**
 * A v3 signature as the app's DevKeys.verifyBundle reads it, its first three steps in its order and words: the
 * envelope, the certificate, the signature under the certificate's key. Then, where this SDK holds the CA, its
 * signature. Trust on a Mac, the account, the newest certificate and revocation are the app's alone.
 * @returns {{ error?: string, devSigned?: object }}
 */
export function verifyV3(bundle, { devCAs = DEV_CAS } = {}) {
  const sig = bundle?.signature;
  const keys = sig && typeof sig === "object" ? Object.keys(sig).sort().join(",") : "";
  if (sig?.v !== SIGNATURE_VERSION || keys !== "cert,v,value" || typeof sig.cert !== "string" || typeof sig.value !== "string" || !BASE64.test(sig.value))
    return { error: V3_REFUSALS.unknownKind };
  const c = decode(parseText(sig.cert) ?? []);
  if (!c) return { error: V3_REFUSALS.unreadableCert };
  const raw = Buffer.from(c.publicKey, "base64");
  const fp = fingerprint(raw);
  let good = false;
  try { good = edVerify(null, Buffer.from(signedMessage(bundle, `dev-${fp}`), "utf8"), publicKeyFromRaw(raw), Buffer.from(sig.value, "base64")); } catch {}
  if (!good) return { error: V3_REFUSALS.badSignature };
  const ca = checkCA(sig.cert, devCAs);
  if (ca === "bad") return { error: "its dev key's certificate wasn't issued by sieveme.com" };
  const read = readCert(sig.cert);
  return {
    devSigned: { name: read.cert?.name ?? null, problem: read.problem ?? null, short: shortFingerprint(fp), fingerprint: fp,
      issued: c.issued, issuedAt: dateOf(c.issued).toISOString(), certId: c.certId, caKeyId: c.caKeyId, ca, issuer: caName(c.caKeyId) },
  };
}

/** A regular file of this user's, at most `max` bytes, as text; null otherwise (a link, a folder, too large, missing). */
function smallFile(path, max = 4096) {
  try {
    const st = lstatSync(path);
    if (!st.isFile() || st.size > max || (typeof process.getuid === "function" && st.uid !== process.getuid())) return null;
    return readFileSync(path, "utf8");
  } catch { return null; }
}

/** The first bytes of a file, without reading the rest. */
function head(path, n = 4096) {
  let fd;
  try {
    fd = openSync(path, "r");
    const b = Buffer.alloc(n);
    return b.subarray(0, readSync(fd, b, 0, n, 0)).toString("latin1");
  } catch { return ""; } finally { if (fd !== undefined) closeSync(fd); }
}

const KEY_NAME = /(\.pem|\.key|\.p8|\.p12|\.pfx)$|private/i;
/** Private-key text: PEM, a vectors-style seed, the issuer's `<id>:<PKCS#8>` line, or a bare base64 Ed25519 PKCS#8. */
export const KEY_TEXT = /-----BEGIN [A-Z ]*PRIVATE KEY-----|"seedBase64"|^[0-9]{1,3}:MC4CAQAwBQYDK2Vw|MC4CAQAwBQYDK2VwBCIEI/m;

/**
 * Files in a scene folder (and its dist/, one level down at most) that hold, or are named like, a private key. A
 * scene folder is shared (sent for review, put in git), so a key there is a key given away. Names only.
 */
export function strayKeys(dir) {
  const found = [];
  const look = (d, rel, depth) => {
    let names;
    try { names = readdirSync(d); } catch { return; }
    for (const name of names.slice(0, 500)) {
      if (name === "node_modules" || name === ".git") continue;
      const p = join(d, name);
      let st;
      try { st = lstatSync(p); } catch { continue; }
      if (st.isDirectory() && depth > 0) look(p, `${rel}${name}/`, depth - 1);
      else if (st.isFile() && (KEY_NAME.test(name) || (st.size < 1 << 20 && KEY_TEXT.test(head(p))))) found.push(`${rel}${name}`);
    }
  };
  look(dir, "", 1);
  return found.sort();
}

/** How each .mmscene in dist/ is signed: "unsigned", "v2 <keyId>" (the marketplace's) or "v3 <short>" (a dev key's). */
export function distSignatures(dir) {
  const dist = join(dir, "dist");
  let names;
  try { names = readdirSync(dist).filter((n) => n.endsWith(".mmscene")).sort(); } catch { return []; }
  return names.slice(0, 20).map((file) => {
    let sig;
    try {
      const st = lstatSync(join(dist, file));
      if (!st.isFile() || st.size > 8 * 1024 * 1024) return { file, signed: "unreadable" };
      sig = JSON.parse(readFileSync(join(dist, file), "utf8"))?.signature;
    } catch { return { file, signed: "unreadable" }; }
    if (!sig) return { file, signed: "unsigned" };
    if (sig.v === 3) {
      const c = readCert(sig.cert);
      return { file, signed: c.cert ? `dev key ${c.cert.short}` : "dev key (its certificate doesn't read)" };
    }
    return { file, signed: `marketplace key ${typeof sig.keyId === "string" ? shownLine(sig.keyId) : "?"}` };
  });
}


/**
 * What this Mac holds of the maker's dev key, and the steps from here, read-only. `keychain` is true/false/null to
 * stand in for the keychain (tests, or off a Mac), or undefined to ask it.
 */
export function devKeyStatus({ home = homedir(), dir = null, now = new Date(), keychain, keyFingerprint, commandsReady = COMMANDS_READY } = {}) {
  const nowS = secondsOf(now);
  // The keychain's attributes only (no -w), which never show or ask for the secret: whether it holds the item, and the
  // fingerprint its comment records.
  let key = keychain, fp = keyFingerprint ?? null;
  if (keychain === undefined) {
    const info = platform() === "darwin" ? keyInfo() : null;
    key = info ? info.present : null;
    fp = info?.fingerprint ?? null;
  }
  const certPath = CUSTODY.cert(home);
  const certText = existsSync(certPath) ? smallFile(certPath) : null;
  const read = certText == null ? null : readCert(certText);
  const cert = read?.cert ?? null;
  let window = null, trusted = false;
  if (cert) {
    const s = state(cert, { limited: true, now: nowS });
    window = s.state === "running" ? { state: "running", until: dateOf(s.until).toISOString() } : { state: "over", since: dateOf(s.since).toISOString() };
    const t = smallFile(join(CUSTODY.trusted(home), `${cert.fingerprint}.${FILE_EXTENSION}`));
    trusted = t != null && readCert(t).cert?.publicKey === cert.publicKey;
  }
  const strays = dir ? strayKeys(dir) : [];
  const packed = dir ? distSignatures(dir) : [];
  const status = {
    commandsReady,
    key: key === null ? "unknown" : key ? "in the keychain" : "none",
    keyFingerprint: key ? fp : null,
    keyShort: key && fp ? shortFingerprint(fp) : null,
    // Whether the certificate is for the key the keychain holds: null when either is missing, or the comment is.
    matches: key && fp && cert ? cert.fingerprint === fp : null,
    cert: cert ? { ...cert, path: certPath } : read?.problem ? { problem: read.problem, path: certPath } : null,
    window, trustedHere: trusted, strays, packed,
  };
  status.steps = steps(status);
  status.next = status.steps.find((s) => s.state === "next") ?? null;
  return status;
}

const step = (id, title, who, how, done) => ({ id, title, who, how, done });

/** The process in order, each step done, next, later or not yet in this SDK. */
function steps(s) {
  const has = s.key === "in the keychain" || !!s.cert?.name;
  const list = s.commandsReady ? [
    step("make", "Make your dev key", "Claude or you", "mm-scene dev-key new: the key pair is made on this Mac and its private half goes into your login keychain (Claude can start it with --no-wait and finish with mm-scene dev-key wait)", has),
    step("certify", "Get its certificate from sieveme.com", "you", "sign in on sieveme.com yourself and type the code the Terminal shows; the certificate comes back on its own", !!s.cert?.name && s.matches !== false),
    step("trust", "Trust it on this Mac", "you", "mm-scene dev-key install opens Motion Magic Desktop, which asks; answer Trust yourself (Settings > Performance > Developer Keys shows it)", s.trustedHere),
    step("pack", "Pack your scene signed", "Claude or you", "scene_pack / mm-scene pack signs with your dev key once it's set up", s.packed.some((p) => p.signed.startsWith("dev key"))),
    step("try", "Add it to Motion Magic Desktop", "you", "double-click dist/<id>-<version>.mmscene, or mm-scene install", false),
    step("testers", "Share with testers (optional)", "you", "send them the .mmscene and your dev key link (mm-scene dev-key install prints it); each Mac asks before it trusts your key", false),
    step("renew", "Renew when the 24 hours are over", "Claude or you", "on a free copy a dev-signed scene plays for 24 h from the certificate's issue; mm-scene dev-key renew is free, then pack again. An unlocked copy ignores the 24 h", false),
  ] : [
    step("make", "Make your dev key", "—", "comes with mm-scene dev-key in a coming SDK release; nothing to do yet", has),
    step("unsigned", "Try your scene unsigned for now", "you", `run once: ${CONTRIBUTING.allowUnsigned}; then double-click dist/<id>-<version>.mmscene (add only scenes you made or trust; turn it off when done)`, false),
  ];
  // Contributing never needs a dev key: review signs accepted scenes with the marketplace's key.
  list.push(step("submit", "Submit it for review (optional)", "you", `scene_pack with listing, then upload the .mmscene yourself at ${CONTRIBUTING.submit}; no dev key needed`, false));
  let marked = false;
  return list.map((x) => {
    const { done, ...rest } = x;
    return { ...rest, state: done ? "done" : x.who === "—" ? "not yet" : marked ? "later" : (marked = true, "next") };
  });
}

/** The rules every answer about keys carries. */
export const KEY_RULES = [
  "The private half of a dev key never leaves this Mac: never in a scene folder, dist/, git, a chat or an upload. Nothing reads it but mm-scene's signing.",
  "Never paste a key or a certificate into the chat. A certificate isn't secret, but it names the person's sieveme.com account.",
  "The sieveme.com sign-in and the app's Trust prompt are the person's own clicks, never Claude's.",
  "The code mm-scene dev-key new prints is typed by the person on sieveme.com. Claude may read it out from the terminal, never type it into a browser.",
  "mm-scene sign is a check tool for a throwaway key, not a maker's: it doesn't make a dev key. The marketplace's keys are made by sieveme's keyforge and are never in a file.",
  "A dev key is for trying a scene on your own Macs and your testers'. Submitting for review doesn't need one: accepted scenes are signed by the marketplace.",
  "The Mac App Store edition adds no scenes of anyone's, dev-signed or not; Motion Magic Desktop from motionmagicdesktop.com does.",
];

/** The status as text for a person or a model. */
export function formatDevKeyStatus(s) {
  const lines = [];
  if (!s.commandsReady) lines.push("Dev keys: this SDK doesn't make them yet (mm-scene dev-key comes in a coming release). Until then, scenes are tried unsigned.");
  lines.push(`Key: ${s.key}${s.keyShort ? ` (${s.keyShort})` : ""}.`);
  if (s.cert?.name) {
    lines.push(`Certificate: ${shownLine(s.cert.name)}, key ${s.cert.short}, issued ${s.cert.issuedAt}.`);
    if (s.matches === false) lines.push("WARNING: the certificate isn't for the key in your keychain: run mm-scene dev-key new to make a new key and certificate.");
    lines.push(s.window.state === "running"
      ? `On a free copy its scenes play until ${s.window.until}; an unlocked copy ignores that.`
      : `On a free copy its 24 hours ended ${s.window.since}: renew (free), then pack again. An unlocked copy still plays them.`);
    lines.push(s.trustedHere ? "Trusted on this Mac." : "Not trusted on this Mac yet.");
  } else if (s.cert?.problem) lines.push(`Certificate file: ${s.cert.problem}.`);
  else lines.push("Certificate: none.");
  for (const p of s.packed) lines.push(`dist/${shownLine(p.file)}: ${p.signed}.`);
  if (s.strays.length) lines.push(`WARNING: the scene folder holds what looks like a private key: ${s.strays.map(shownLine).join(", ")}. Move it out of the folder (somewhere only you can read) before you share, pack or commit anything; don't open it here.`);
  lines.push("", "Steps:");
  for (const x of s.steps) lines.push(`  [${x.state}] ${x.title} (${x.who}): ${x.how}`);
  lines.push("", "Rules:", ...KEY_RULES.map((r) => `  - ${r}`));
  return lines.join("\n");
}

/** One line for the server's instructions. */
export function devKeyLine(s) {
  if (s.strays.length) return "Dev key: the scene folder holds what looks like a private key; call scene_dev_key and tell the person first.";
  if (s.cert?.name) return `Dev key: ${s.cert.short}, ${s.trustedHere ? "trusted on this Mac" : "not trusted on this Mac yet"}, ${s.window.state === "running" ? `plays on a free copy until ${s.window.until}` : "its 24 hours on a free copy are over (renew is free)"}.`;
  return s.commandsReady ? "Dev key: none yet; scene_dev_key walks the person through making one." : "Dev key: not in this SDK yet; scenes are tried unsigned (scene_dev_key has the steps).";
}
