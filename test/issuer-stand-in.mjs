#!/usr/bin/env node
// A stand-in for sieveme.com's dev-key issuer, for the SDK's checks and for trying mm-scene dev-key by hand: the API in
// lib/issuer.mjs, served on 127.0.0.1 with a throwaway CA made at start (no build of Motion Magic Desktop trusts it,
// so its certificates stop at the app's Trust). The sign-in page is a call the test makes (approve), or --approve-after.
//   node test/issuer-stand-in.mjs [--port 8787] [--approve-after <seconds>]
//   then: mm-scene dev-key new --host http://127.0.0.1:8787
import { createServer } from "node:http";
import { generateKeyPairSync, randomBytes, sign as edSign, verify as edVerify } from "node:crypto";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { requestText, requestCode, API_PATH, OPS } from "../lib/issuer.mjs";
import {
  HEADER_BYTES, SIGNED_PREFIX, fingerprint, formatText, publicKeyFromRaw, publicRawOf, secondsOf,
} from "../lib/devkey.mjs";

/** The stand-in's CA key id: neither the test issuer's (0) nor sieveme.com's (1), so no build trusts it. */
export const STAND_IN_CA = 254;

/** A format-1 certificate for `publicRaw`, signed by `ca`. */
function issue(ca, { publicRaw, name, accountId, issued }) {
  const n = Buffer.from(name, "utf8");
  const b = Buffer.alloc(HEADER_BYTES);
  b[0] = 1; b[1] = STAND_IN_CA; b[2] = 1; b[3] = 0;
  b.writeUInt32BE(issued, 4);
  randomBytes(8).copy(b, 8);
  Buffer.from(accountId, "hex").copy(b, 16);
  Buffer.from(publicRaw).copy(b, 24);
  b[56] = n.length;
  const payload = Buffer.concat([b, n]);
  return formatText(Buffer.concat([payload, edSign(null, Buffer.concat([Buffer.from(SIGNED_PREFIX, "ascii"), payload]), ca)]));
}

/**
 * Starts the stand-in. `switches` change its answers for the checks: clock (every request is off the clock),
 * slowDown (the next poll answers 429), wrongCode (the session's code isn't the request's), otherKeyCert (the
 * approved certificate is for another key), renewError ("revoked" | "unknown-key"), revokeFail.
 */
export async function startStandIn({ port = 0, approveAfter = null, now = () => Date.now() } = {}) {
  const { privateKey: ca } = generateKeyPairSync("ed25519");
  const caRaw = publicRawOf(ca);
  const sessions = new Map(), keys = new Map(), nonces = new Set(), revoked = { keys: [], certs: [] };
  const switches = {};
  const requests = [];
  const issuedSeconds = () => Math.max(secondsOf(new Date(now())), 1);
  let lastIssued = 0;
  const nextIssued = () => (lastIssued = Math.max(issuedSeconds(), lastIssued + 1));

  /** The request's body checked as the issuer would: shape, clock, nonce, signature. { key, fp } or { status, json }. */
  function verify(body, op) {
    if (body?.v !== 1 || body.op !== op || !OPS.includes(op)) return { status: 400, json: { error: "bad-request", message: "not a v1 request" } };
    const raw = typeof body.publicKey === "string" ? Buffer.from(body.publicKey, "base64url") : Buffer.alloc(0);
    if (raw.length !== 32 || raw.toString("base64url") !== body.publicKey) return { status: 400, json: { error: "bad-request" } };
    if (switches.clock || !Number.isInteger(body.ts) || Math.abs(body.ts - Math.floor(now() / 1000)) > 600) return { status: 400, json: { error: "clock", message: "check your clock" } };
    if (typeof body.nonce !== "string" || nonces.has(body.nonce)) return { status: 400, json: { error: "replay" } };
    let good = false;
    try { good = edVerify(null, Buffer.from(requestText(body), "utf8"), publicKeyFromRaw(raw), Buffer.from(String(body.sig), "base64url")); } catch {}
    if (!good) return { status: 401, json: { error: "bad-signature" } };
    nonces.add(body.nonce);
    return { raw, fp: fingerprint(raw) };
  }

  const routes = {
    [`${API_PATH}/session`]: (body) => {
      const v = verify(body, "new");
      if (v.status) return v;
      const id = randomBytes(12).toString("base64url");
      const code = switches.wrongCode ? "AAAA-AAAA" : requestCode(requestText(body));
      const s = { id, raw: v.raw, fp: v.fp, name: body.name ?? "Stand-In Maker", state: "pending", code };
      sessions.set(id, s);
      if (approveAfter != null) setTimeout(() => api.approve(id), approveAfter * 1000).unref();
      return { status: 201, json: { session: id, code, url: `${api.url}/motion-magic/developers/approve?s=${id}`, interval: 5, expiresIn: 900 } };
    },
    [`${API_PATH}/session/poll`]: (body) => {
      const v = verify(body, "poll");
      if (v.status) return v;
      const s = sessions.get(body.session);
      if (!s || s.fp !== v.fp) return { status: 404, json: { error: "unknown-session" } };
      if (switches.slowDown) { switches.slowDown = false; return { status: 429, json: { state: "slow-down", interval: 6 } }; }
      if (s.state === "pending") return { status: 202, json: { state: "pending" } };
      if (s.state === "denied") return { status: 403, json: { state: "denied" } };
      if (s.state === "expired") return { status: 410, json: { state: "expired" } };
      return { status: 200, json: { state: "approved", cert: s.cert } };
    },
    [`${API_PATH}/renew`]: (body) => {
      const v = verify(body, "renew");
      if (v.status) return v;
      const k = keys.get(v.fp);
      if (switches.renewError) return { status: 403, json: { error: switches.renewError } };
      if (!k) return { status: 403, json: { error: "unknown-key" } };
      if (revoked.keys.includes(v.fp)) return { status: 403, json: { error: "revoked" } };
      return { status: 200, json: { cert: issue(ca, { publicRaw: v.raw, name: k.name, accountId: k.accountId, issued: nextIssued() }) } };
    },
    [`${API_PATH}/revoke`]: (body) => {
      const v = verify(body, "revoke");
      if (v.status) return v;
      if (switches.revokeFail) return { status: 503, json: { error: "unavailable", message: "try later" } };
      if (!keys.has(v.fp)) return { status: 403, json: { error: "unknown-key" } };
      if (!revoked.keys.includes(v.fp)) revoked.keys.push(v.fp);
      return { status: 200, json: { revoked: v.fp } };
    },
  };

  const server = createServer((req, res) => {
    const send = ({ status, json }) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(json)); };
    if (req.method === "GET" && req.url === "/motion-magic/dev-keys/revoked.json")
      return send({ status: 200, json: { format: "motionmagic-devkey-revoked/1", generated: new Date(now()).toISOString(), ...revoked } });
    const route = req.method === "POST" ? routes[req.url] : null;
    if (!route) return send({ status: 404, json: { error: "not-found" } });
    let data = "";
    req.on("data", (c) => { data += c; if (data.length > 16384) req.destroy(); });
    req.on("end", () => {
      let body = null;
      try { body = JSON.parse(data); } catch {}
      requests.push({ path: req.url, body });
      send(route(body));
    });
  });
  await new Promise((ok) => server.listen(port, "127.0.0.1", ok));

  const api = {
    url: `http://127.0.0.1:${server.address().port}`,
    ca: { id: STAND_IN_CA, publicRawBase64: caRaw.toString("base64") },
    switches, sessions, requests, revoked,
    /** The sign-in page's Approve: the account's earlier key is revoked (one key per account). */
    approve(id, { accountId = "5a4d000000000001" } = {}) {
      const s = sessions.get(id);
      if (!s || s.state !== "pending") return false;
      for (const [fp, k] of keys) if (k.accountId === accountId && fp !== s.fp && !revoked.keys.includes(fp)) revoked.keys.push(fp);
      const publicRaw = switches.otherKeyCert ? publicRawOf(generateKeyPairSync("ed25519").privateKey) : s.raw;
      s.cert = issue(ca, { publicRaw, name: s.name, accountId, issued: nextIssued() });
      keys.set(s.fp, { accountId, name: s.name });
      s.state = "approved";
      return true;
    },
    deny(id) { const s = sessions.get(id); if (s) s.state = "denied"; },
    expire(id) { const s = sessions.get(id); if (s) s.state = "expired"; },
    /** The one session waiting, for a check that approves it. */
    pending: () => [...sessions.values()].find((s) => s.state === "pending")?.id ?? null,
    close: () => new Promise((ok) => { server.closeAllConnections?.(); server.close(ok); }),
  };
  return api;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
  const s = await startStandIn({ port: Number(opt("--port") ?? 8787), approveAfter: opt("--approve-after") != null ? Number(opt("--approve-after")) : null });
  console.log(`stand-in issuer at ${s.url} (CA ${s.ca.id}, made just now: no build trusts it). Ctrl-C to stop.`);
  console.log(`  mm-scene dev-key new --host ${s.url}${opt("--approve-after") ? "" : "   (nothing approves without --approve-after)"}`);
}

