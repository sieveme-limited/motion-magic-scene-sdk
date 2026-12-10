// The .mmscene bundle: one JSON file the app installs (double-click, or drop on the Settings window). It carries the
// package's files, a SHA-256 for each, the check report, and optionally an Ed25519 signature from the marketplace.
//
//   { "format": "motionmagic.scene/1",
//     "files": { "scene.json": { "utf8": "…" }, "scene.js": { "utf8": "…" }, "scene.def.json": { "utf8": "…" },
//                "metal/<id>.metal": { "utf8": "…" }, "metal/<id>.json": { "utf8": "…" }, "preview.png": { "base64": "…" },
//                "review.json": { "utf8": "…" } },          // review.json: the marketplace's review record, optional
//     "integrity": { "<path>": "<sha256 hex>", … },
//     "report": { … what mm-scene check found; information, not trusted by the app },
//     "signature": { "v": 2, "keyId": "…", "value": "<base64>" } }   // optional: the marketplace's
//     (or "signature": { "v": 3, "cert": "MMDK1-…", "value": "<base64>" }: a maker's dev key, its certificate embedded;
//      the same message with the key id dev-<fingerprint>; lib/devkey.mjs)
//
// scene.def.json is the frozen definition (lib/freeze.mjs): what scene.js registers, as data. The app loads only it,
// never scene.js, which comes along for review.
//
// The signed message (version 2) is plain text the Swift side rebuilds byte for byte: the format line, "key <keyId>",
// then one line per file, sorted by path, "<sha256> <path>", each ending in "\n". The key id is part of what is
// signed, and so is every file: the frozen definition and the review record with the rest.
import { createHash, sign as edSign, verify as edVerify, createPrivateKey, createPublicKey, generateKeyPairSync } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve, sep, dirname } from "node:path";
import { isUtf8 } from "node:buffer";
import { BUNDLE_FORMAT } from "./catalog.mjs";
import { packageHeader, flagErrors } from "./scene.mjs";
import { fragHash } from "./metal.mjs";
import { brokenString, BROKEN, nesting, MAX_NESTING } from "./manifest.mjs";
import { appRefusal } from "./app.mjs";
import { verifyV3, DEV_CAS } from "./devkey.mjs";

const sha = (buf) => createHash("sha256").update(buf).digest("hex");
const TEXT = /\.(json|js|metal|md|txt)$/;
// What the app's Data(base64Encoded:) takes: padded, the standard alphabet, no line breaks or anything else.
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
export const MAX_BYTES = 8 * 1024 * 1024;
export const ALLOWED_PATH = /^(scene\.json|scene\.js|scene\.def\.json|review\.json|bench\.json|preview\.png|LICENSE(\.md|\.txt)?|README\.md|metal\/[a-z0-9-]+\.(metal|json))$/;
/** A signing key's id: it is part of the signed message, so one plain line. */
export const KEY_ID_RE = /^[A-Za-z0-9._-]{1,64}$/;
export const SIGNATURE_VERSION = 2;

/** @param {Record<string, Buffer>} files path -> bytes */
export function makeBundle(files, report = {}) {
  const out = { format: BUNDLE_FORMAT, files: {}, integrity: {}, report };
  for (const path of Object.keys(files).sort()) {
    if (!ALLOWED_PATH.test(path)) throw new Error(`${path} can't go in a scene bundle (only scene.json, scene.js, scene.def.json, review.json, bench.json, metal/, preview.png, LICENSE (.md, .txt), README.md)`);
    const buf = files[path];
    // Text goes in as text, so it must be UTF-8: other bytes would change on the way and fail their checksum.
    if (TEXT.test(path) && !isUtf8(buf)) throw new Error(`${path} isn't UTF-8 text; save it as UTF-8`);
    out.files[path] = TEXT.test(path) ? { utf8: buf.toString("utf8") } : { base64: buf.toString("base64") };
    out.integrity[path] = sha(buf);
  }
  return out;
}

export function signedMessage(bundle, keyId) {
  return `${bundle.format}\nkey ${keyId}\n` + Object.keys(bundle.integrity).sort().map((p) => `${bundle.integrity[p]} ${p}\n`).join("");
}

/**
 * A file's bytes as the app reads them: null when it is missing or the app couldn't read it (an entry that isn't
 * strings only, or base64 its decoder refuses).
 */
export function fileBytes(bundle, path) {
  const files = isObj(bundle?.files) ? bundle.files : {};
  const f = Object.hasOwn(files, path) ? files[path] : undefined;
  if (!isObj(f) || Object.values(f).some((v) => typeof v !== "string")) return null;
  if (f.utf8 !== undefined) return Buffer.from(f.utf8, "utf8");
  return typeof f.base64 === "string" && BASE64.test(f.base64) ? Buffer.from(f.base64, "base64") : null;
}

/** A bundle's bytes read as the app reads them: { bundle } or { error } (the marketplace's scene index). */
export function parseBundle(raw) {
  if (raw.length > MAX_BYTES) return { error: `the bundle is larger than ${MAX_BYTES >> 20} MB` };
  let bundle;
  try { bundle = JSON.parse(Buffer.from(raw).toString("utf8")); } catch { return { error: "the bundle isn't JSON" }; }
  return isObj(bundle) ? { bundle } : { error: "the bundle isn't an object" };
}

/** The SHA-256 of a bundle's files (its integrity lines, sorted, as the v2 signature covers them): the same files
 *  signed again by another key keep it. */
export const filesSha256 = (bundle) => sha(Object.keys(bundle.integrity).sort().map((p) => `${bundle.integrity[p]} ${p}\n`).join(""));

/**
 * Checks a bundle the way the app does before installing it: its files, their hashes and its signature, then
 * everything the app checks in its manifest, frozen definition and Metal (lib/app.mjs). lib/freeze.mjs checkFrozen
 * also runs its scene.js again, which the app never does.
 * @param {Record<string, string>} trustedKeys keyId -> public key (PEM or base64 raw 32 bytes)
 * @param {{ devCAs?: Record<number, string|null> }} [opts] the dev-CA public halves a v3 certificate is checked against
 * @returns {{ errors: string[], signed: boolean, devSigned?: object, manifest?: object }}
 *   signed: the marketplace's v2 signature holds; devSigned: who signed it with a dev key (v3), as far as the SDK can tell
 */
export function verifyBundle(bundle, trustedKeys = {}, { devCAs = DEV_CAS } = {}) {
  const errors = [];
  if (!isObj(bundle) || bundle.format !== BUNDLE_FORMAT) return { errors: [`not a ${BUNDLE_FORMAT} bundle`], signed: false };
  // The app reads files as { path: { utf8 | base64: string } } and integrity as { path: string }, or not at all.
  if (!isObj(bundle.files) || !isObj(bundle.integrity) || Object.values(bundle.integrity).some((v) => typeof v !== "string"))
    return { errors: [`not a ${BUNDLE_FORMAT} bundle: its files and integrity must be objects (path -> file, path -> SHA-256)`], signed: false };
  // Nested deeper than the app's JSON reader goes, and it refuses the whole file (and nothing here walks it further).
  if (nesting(bundle) > MAX_NESTING)
    return { errors: [`not a ${BUNDLE_FORMAT} bundle: it nests lists and objects more than ${MAX_NESTING} deep, which the app's JSON reader refuses`], signed: false };
  // A lone surrogate anywhere (written as a \udXXX escape) and the app's JSON reader refuses the whole file.
  const broken = brokenString(bundle);
  if (broken) errors.push(`its ${broken} ${BROKEN}`);
  const paths = Object.keys(bundle.files);
  const readable = Object.create(null);
  for (const p of paths) {
    if (!ALLOWED_PATH.test(p)) errors.push(`unexpected file ${p}`);
    const b = fileBytes(bundle, p);
    if (b === null) { errors.push(`${p} can't be read (the app takes { "utf8": text } or { "base64": padded base64 with no line breaks })`); continue; }
    if (bundle.integrity[p] !== sha(b)) errors.push(`${p} doesn't match its SHA-256`);
    readable[p] = b;
  }
  for (const p of Object.keys(bundle.integrity)) if (!paths.includes(p)) errors.push(`${p} is listed but missing`);
  for (const p of ["scene.json", "scene.js"]) if (!paths.includes(p)) errors.push(`${p} is missing`);
  if (!paths.includes("scene.def.json")) errors.push("scene.def.json is missing (the frozen definition the app loads); pack it again with this SDK");
  let manifest;
  try { manifest = JSON.parse(readable["scene.json"]?.toString("utf8") ?? "null"); } catch { errors.push("scene.json is not JSON"); }
  if (manifest?.id) for (const ext of ["metal", "json"]) if (!paths.includes(`metal/${manifest.id}.${ext}`)) errors.push(`metal/${manifest.id}.${ext} is missing`);
  if (readable["scene.def.json"]) {
    let def;
    try { def = JSON.parse(readable["scene.def.json"].toString("utf8")); } catch { errors.push("scene.def.json is not JSON"); }
    // The app reads a flag as true only from a JSON true (or a number), while the header reads it as JavaScript truthiness.
    if (isObj(def)) errors.push(...flagErrors(def).map((e) => `scene.def.json: ${e}`));
    if (def !== undefined && manifest?.id && def?.id !== manifest.id) errors.push(`scene.def.json's id "${def?.id}" isn't scene.json's "${manifest.id}"`);
    // As the app does: the header from scene.def.json and the manifest's API (web/scene-api-<api>.js), and the Metal's
    // layout made from exactly that header and the frozen shader.
    else if (def !== undefined && manifest?.id && readable[`metal/${manifest.id}.json`]) {
      const header = packageHeader(readable["scene.def.json"].toString("utf8"), manifest.api);
      let layout;
      try { layout = JSON.parse(readable[`metal/${manifest.id}.json`].toString("utf8")); } catch { errors.push(`metal/${manifest.id}.json is not JSON`); }
      if (header === null) errors.push(`scene API ${JSON.stringify(manifest.api)} isn't one this SDK (or the app) can make a header for`);
      else if (layout !== undefined && (typeof def?.frag !== "string" || layout?.fragHash !== fragHash(header, def.frag))) errors.push("its Metal version wasn't made from scene.def.json's shader; pack it again");
    }
  }
  // Then everything else the app checks before it installs a bundle, in its words.
  if (!errors.length) {
    const why = appRefusal(readable);
    if (why) errors.push(`the app would refuse it: ${why}`);
  }
  let signed = false, devSigned;
  const sig = bundle.signature;
  if (isObj(sig) && sig.v === 3) {
    // A dev key's: the app's first three steps (lib/devkey.mjs verifyV3); trust on a Mac is the app's.
    const v3 = verifyV3(bundle, { devCAs });
    if (v3.error) errors.push(v3.error);
    else devSigned = v3.devSigned;
  } else if (sig) {
    // Only a key of the list's own, so a key id like "constructor" names none.
    const key = typeof sig.keyId === "string" && Object.hasOwn(trustedKeys, sig.keyId) ? trustedKeys[sig.keyId] : undefined;
    if (sig.v !== SIGNATURE_VERSION) errors.push(`its signature is version ${sig.v ?? 1}; the app takes version ${SIGNATURE_VERSION} (the marketplace's) or 3 (a dev key's) only (sign it again)`);
    else if (Object.hasOwn(sig, "cert")) errors.push("its signature is of a kind this app doesn't know");
    else if (typeof sig.keyId !== "string" || !KEY_ID_RE.test(sig.keyId)) errors.push("its signature names no valid key id");
    // As the app reads it, (sig["value"] as? String).flatMap { Data(base64Encoded: $0) }: a string of padded base64.
    // Checked before the key, so install (which lets an unknown key by) still catches it.
    else if (typeof sig.value !== "string" || !BASE64.test(sig.value)) errors.push("its signature's value isn't padded base64 with no line breaks, which the app can't read");
    else if (!key) errors.push(`signed by an unknown key "${sig.keyId}"`);
    else if (!edVerify(null, Buffer.from(signedMessage(bundle, sig.keyId)), publicKey(key), Buffer.from(sig.value, "base64"))) errors.push("the signature doesn't match");
    else signed = true;
  }
  return { errors, signed, ...(devSigned ? { devSigned } : {}), manifest };
}

/** Writes a bundle's files into `dir` (a fresh folder), refusing any path the bundle may not hold. */
export function unpackBundle(bundle, dir) {
  for (const p of Object.keys(bundle.files ?? {})) {
    if (!ALLOWED_PATH.test(p)) throw new Error(`unexpected file ${p}`);
    const to = resolve(dir, p);
    if (!to.startsWith(resolve(dir) + sep)) throw new Error(`unexpected file ${p}`);
    const b = fileBytes(bundle, p);
    if (b === null) continue; // verifyBundle says it can't be read
    mkdirSync(dirname(to), { recursive: true });
    writeFileSync(to, b);
  }
}

function publicKey(k) {
  if (k.includes("BEGIN")) return createPublicKey(k);
  return createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: Buffer.from(k, "base64").toString("base64url") }, format: "jwk" });
}

/** A new signing key: { privatePem, publicRaw (base64, what the app's trusted list holds) }. */
export function newKey() {
  const { privateKey, publicKey: pub } = generateKeyPairSync("ed25519");
  return {
    privatePem: privateKey.export({ type: "pkcs8", format: "pem" }),
    publicRaw: Buffer.from(pub.export({ format: "jwk" }).x, "base64url").toString("base64"),
  };
}

export function signBundle(bundle, privatePem, keyId) {
  if (!KEY_ID_RE.test(keyId)) throw new Error("a key id is letters, digits, dots, hyphens and underscores (at most 64)");
  const value = edSign(null, Buffer.from(signedMessage(bundle, keyId)), createPrivateKey(privatePem)).toString("base64");
  return { ...bundle, signature: { v: SIGNATURE_VERSION, keyId, value } };
}
