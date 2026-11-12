// The SDK as sieveme.com's dev-key issuer's client: JSON over HTTPS under <host>/api/motion-magic/dev-keys/. The API is
// proposed in release/dev-keys.md ("The issuer's API") and final once the site's issuer ships it.
//
// Every request is signed by the dev key's private half (proof of possession), over plain text both sides rebuild byte
// for byte; its first line is used by no other signature in Motion Magic:
//   motionmagic-devkey-request-v1\n op <op>\n key <publicKey>\n ts <ts>\n nonce <nonce>\n [name <name>\n] [session <id>\n]
// The code a person types on sieveme.com is the first 40 bits of SHA-256 over the `new` request's text, in Crockford
// base32 as XXXX-XXXX, so a sign-in someone else started never matches their own terminal.
//
// What is sent: the public key, the display name when given, timestamps, nonces and signatures. No machine name, email
// or account detail. Whatever the server says is data: only its HTTP status and `error`/`state` codes steer the CLI, and
// its `message` is shown as one line of at most 200 characters.
import { createHash, randomBytes, sign as edSign } from "node:crypto";
import { shownLine } from "./check.mjs";
import { publicRawOf, readName } from "./devkey.mjs";

export const REQUEST_PREFIX = "motionmagic-devkey-request-v1\n";
export const DEFAULT_HOST = "https://sieveme.com";
export const API_PATH = "/api/motion-magic/dev-keys";
export const OPS = ["new", "poll", "renew", "revoke"];
/** The fewest seconds between polls, and how long a sign-in may take. */
export const MIN_INTERVAL = 5;
export const SESSION_SECONDS = 900;
const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** An error the CLI shows as its message alone, with the issuer's code when there is one. */
export const issuerError = (message, code) => Object.assign(new Error(message), { friendly: true, code });

/**
 * The issuer's address: https only, except http on this Mac (127.0.0.1, localhost) for the stand-in issuer. Returns its
 * origin, no trailing slash.
 */
export function hostOf(given) {
  const raw = given || process.env.MM_DEVKEY_HOST || DEFAULT_HOST;
  let u;
  try { u = new URL(raw); } catch { throw issuerError(`${shownLine(raw)} isn't an address (https://…)`); }
  const local = u.hostname === "127.0.0.1" || u.hostname === "localhost";
  if (!(u.protocol === "https:" || (u.protocol === "http:" && local)) || u.username || u.password)
    throw issuerError(`the issuer must be an https:// address (http only for 127.0.0.1): ${shownLine(raw)}`);
  return u.origin;
}

/** A display name as the request and the certificate take it: one line, NFC, 1…64 bytes, not only spaces. */
export function checkName(name) {
  if (name == null) return null;
  const s = readName(Buffer.from(String(name).normalize("NFC"), "utf8"));
  if (s == null) throw issuerError("--name is one line of at most 64 bytes, with something besides spaces and no control or direction characters");
  return s;
}

/** The text a request's signature covers. */
export function requestText({ op, publicKey, ts, nonce, name, session }) {
  if (!OPS.includes(op)) throw new Error(`no op ${op}`);
  let t = `${REQUEST_PREFIX}op ${op}\nkey ${publicKey}\nts ${ts}\nnonce ${nonce}\n`;
  if (op === "new" && name != null) t += `name ${name}\n`;
  if (op === "poll") t += `session ${session}\n`;
  return t;
}

/** The code for a `new` request's text: XXXX-XXXX, Crockford base32 of SHA-256's first 40 bits. */
export function requestCode(text) {
  const h = createHash("sha256").update(text, "utf8").digest();
  let bits = 0n;
  for (let i = 0; i < 5; i++) bits = (bits << 8n) | BigInt(h[i]);
  let out = "";
  for (let i = 7; i >= 0; i--) out += CROCKFORD[Number((bits >> BigInt(i * 5)) & 31n)];
  return `${out.slice(0, 4)}-${out.slice(4)}`;
}

/**
 * A signed request body: { v: 1, op, publicKey, ts, nonce, …, sig }, and its text. `ts` (seconds) and `nonce` are made
 * here unless given (the vectors give them).
 */
export function signRequest(privateKey, { op, name, session, ts = Math.floor(Date.now() / 1000), nonce = randomBytes(16).toString("base64url") }) {
  const publicKey = publicRawOf(privateKey).toString("base64url");
  const fields = { op, publicKey, ts, nonce, ...(op === "new" && name != null ? { name } : {}), ...(op === "poll" ? { session } : {}) };
  const text = requestText(fields);
  const sig = edSign(null, Buffer.from(text, "utf8"), privateKey).toString("base64url");
  return { body: { v: 1, ...fields, sig }, text };
}

/** What an error code means, for a person. */
const WORDS = {
  clock: "sieveme.com says this Mac's clock is off: check the date and time in System Settings, then try again",
  revoked: "sieveme.com says this key was revoked: make a new one with mm-scene dev-key new",
  "unknown-key": "sieveme.com doesn't know this key: make a new one with mm-scene dev-key new",
  "rate-limited": "sieveme.com has had enough renewals of this key today; try again tomorrow",
  "name-taken": "sieveme.com refused that display name; pick another with --name",
  "key-taken": "sieveme.com already has this key on another account: make a new one with mm-scene dev-key new",
};

/**
 * The client. `fetch` and `host` stand in for the checks; each request gives up after `timeoutMs`.
 * @returns {{ host, startSession, poll, renew, revoke, revokedList }}
 */
export function issuerClient({ host, fetch = globalThis.fetch, timeoutMs = 15000 } = {}) {
  const origin = hostOf(host);
  async function call(path, body, method = "POST") {
    let res;
    try {
      res = await fetch(`${origin}${path}`, {
        method, signal: AbortSignal.timeout(timeoutMs), redirect: "error",
        headers: body ? { "content-type": "application/json", accept: "application/json" } : { accept: "application/json" },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (e) {
      throw issuerError(`couldn't reach ${origin} (${e?.name === "TimeoutError" ? "no answer in time" : shownLine(e?.cause?.code ?? e?.message ?? "error")}); check the connection and try again`);
    }
    let json = null;
    const text = await res.text().catch(() => "");
    if (text.length <= 64 * 1024) { try { json = JSON.parse(text); } catch {} }
    if (json === null || typeof json !== "object" || Array.isArray(json)) json = {};
    return { status: res.status, json };
  }
  const failure = ({ status, json }, what) => {
    const code = typeof json.error === "string" ? json.error : typeof json.state === "string" ? json.state : null;
    const said = typeof json.message === "string" ? ` (sieveme.com: ${shownLine(json.message).slice(0, 200)})` : "";
    return issuerError(`${WORDS[code] ?? `${what} failed: HTTP ${status}${code ? `, ${shownLine(code).slice(0, 40)}` : ""}`}${said}`, code);
  };
  return {
    host: origin,
    /** Starts a sign-in for `privateKey`'s public half: { session, code, url, interval, expiresIn }, its code checked as ours. */
    async startSession(privateKey, { name } = {}) {
      const { body, text } = signRequest(privateKey, { op: "new", name: checkName(name) ?? undefined });
      const r = await call(`${API_PATH}/session`, body);
      if (r.status !== 201 && r.status !== 200) throw failure(r, "starting the sign-in");
      const { session, code, url } = r.json;
      const mine = requestCode(text);
      if (typeof session !== "string" || !/^[A-Za-z0-9_-]{8,128}$/.test(session)) throw issuerError("sieveme.com's answer has no session; try again");
      if (code !== mine) throw issuerError("sieveme.com's code isn't the one this Terminal made, so nothing was kept; try again, and tell sieveme if it happens again");
      let link;
      try { link = new URL(url); } catch { throw issuerError("sieveme.com's answer has no sign-in address"); }
      if (link.origin !== origin) throw issuerError(`the sign-in address isn't on ${origin}, so it wasn't opened`);
      const interval = Math.max(MIN_INTERVAL, Number.isFinite(r.json.interval) ? r.json.interval : MIN_INTERVAL);
      const expiresIn = Math.min(SESSION_SECONDS, Number.isFinite(r.json.expiresIn) ? r.json.expiresIn : SESSION_SECONDS);
      return { session, code: mine, url: link.href, interval, expiresIn };
    },
    /** One poll: { state: "pending" | "approved" | "denied" | "expired" | "slow-down", cert?, interval? }. */
    async poll(privateKey, session) {
      const { body } = signRequest(privateKey, { op: "poll", session });
      const r = await call(`${API_PATH}/session/poll`, body);
      const state = r.json.state;
      if (r.status === 200 && state === "approved" && typeof r.json.cert === "string") return { state, cert: r.json.cert.trim() };
      if (r.status === 202 || state === "pending") return { state: "pending" };
      if (r.status === 429 || state === "slow-down") return { state: "slow-down", interval: Number.isFinite(r.json.interval) ? r.json.interval : undefined };
      if (state === "denied" || state === "expired") return { state };
      if (r.status === 410) return { state: "expired" };
      if (r.status === 403) return { state: "denied" };
      throw failure(r, "waiting for the sign-in");
    },
    /** A fresh certificate for the same key, signed by the key itself (no sign-in): the certificate's text. */
    async renew(privateKey) {
      const r = await call(`${API_PATH}/renew`, signRequest(privateKey, { op: "renew" }).body);
      if (r.status === 200 && typeof r.json.cert === "string") return r.json.cert.trim();
      throw failure(r, "renewing");
    },
    /** Revokes the key, and so every certificate of it: the fingerprint the issuer revoked. */
    async revoke(privateKey) {
      const r = await call(`${API_PATH}/revoke`, signRequest(privateKey, { op: "revoke" }).body);
      if (r.status === 200) return typeof r.json.revoked === "string" ? r.json.revoked : null;
      throw failure(r, "revoking");
    },
    /** The public revoked list (motionmagic-devkey-revoked/1), or a problem. */
    async revokedList() {
      const r = await call("/motion-magic/dev-keys/revoked.json", null, "GET");
      if (r.status !== 200) return { problem: `sieveme.com's revoked list answered HTTP ${r.status}` };
      const j = r.json;
      const ids = (k) => Array.isArray(j[k]) && j[k].every((x) => typeof x === "string" && /^[0-9a-f]{16}$/.test(x));
      if (j.format !== "motionmagic-devkey-revoked/1" || typeof j.generated !== "string" || !ids("keys") || !ids("certs"))
        return { problem: "sieveme.com's revoked list doesn't read" };
      return { list: j };
    },
  };
}
