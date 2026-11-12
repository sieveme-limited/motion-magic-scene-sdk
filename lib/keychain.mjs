// Where a maker's dev key lives: a generic password in the login keychain (service "Motion Magic dev key", account
// motionmagic-dev-key; lib/devkey.mjs CUSTODY), its secret the private half as base64 PKCS#8 DER, its comment
// `fp=<16 hex>`, the public half's fingerprint. A key being certified waits under the account motionmagic-dev-key-pending.
//
// Everything goes through /usr/bin/security. The secret is never on a command line (`ps` would show it): writes send
// the command on standard input to `security -i`. Reads that need the secret (-w) are for signing only; status reads
// attributes alone, which never show or ask for it. Mac only: off a Mac, dev keys aren't kept.
import { execFileSync } from "node:child_process";
import { platform } from "node:os";
import { CUSTODY } from "./devkey.mjs";

export const SECURITY = "/usr/bin/security";
/** Literal, not built from CUSTODY: lib/devkey.mjs imports this module, so CUSTODY isn't set yet when it loads. */
export const PENDING_ACCOUNT = "motionmagic-dev-key-pending";
export const OFF_MAC = "dev keys live in a Mac's login keychain; run this on your Mac";
export const LOCKED = "Your login keychain is locked. Run this in Terminal on the Mac, or unlock it with security unlock-keychain.";

/** A friendly error: the CLI prints its message alone. */
export const friendly = (message) => Object.assign(new Error(message), { friendly: true });

const account = (pending) => (pending ? PENDING_ACCOUNT : CUSTODY.keychainAccount);
const isFp = (s) => typeof s === "string" && /^[0-9a-f]{16}$/.test(s);

/**
 * The keychain file every call names: the login keychain by default. MM_SCENE_KEYCHAIN names another (a throwaway one
 * in the checks on a test VM); see test/run.mjs.
 */
function keychainArg() {
  const kc = process.env.MM_SCENE_KEYCHAIN;
  if (!kc) return [];
  if (!/\.keychain(-db)?$/.test(kc) || /["\\\n]/.test(kc)) throw friendly("MM_SCENE_KEYCHAIN must name a .keychain-db file");
  return [kc];
}

/** What security's error says, mapped to the person's words. */
function why(e, what) {
  const err = String(e?.stderr ?? "");
  if (/User interaction is not allowed|-25308|locked/i.test(err)) return friendly(LOCKED);
  return friendly(`security couldn't ${what} the dev key in your keychain${e?.status ? ` (exit ${e.status})` : ""}`);
}

/** The Mac's keychain, through /usr/bin/security. `exec` stands in for execFileSync in the checks. */
export function macKeychain({ exec = execFileSync } = {}) {
  const run = (args, opts = {}) => exec(SECURITY, [...args, ...keychainArg()], { stdio: ["pipe", "pipe", "pipe"], timeout: 30000, ...opts });
  const base = (pending) => ["-s", CUSTODY.keychainService, "-a", account(pending)];
  return {
    kind: "keychain",
    /** { present, fingerprint }: attributes only. */
    info({ pending = false } = {}) {
      let out;
      try { out = String(run(["find-generic-password", ...base(pending)], { encoding: "utf8" })); }
      catch (e) { if (e.status === 44) return { present: false, fingerprint: null }; throw why(e, "look for"); }
      const fp = out.match(/"icmt"<blob>="fp=([0-9a-f]{16})"/)?.[1] ?? null;
      return { present: true, fingerprint: fp };
    },
    /** The private half's PKCS#8 DER, for signing only. The caller zeroes it when done. */
    read({ pending = false } = {}) {
      let out;
      try { out = run(["find-generic-password", ...base(pending), "-w"]); }
      catch (e) { if (e.status === 44) return null; throw why(e, "read"); }
      const b64 = Buffer.from(out).toString("latin1").trim();
      if (Buffer.isBuffer(out)) out.fill(0);
      return Buffer.from(b64, "base64");
    },
    write(der, fp, { pending = false } = {}) {
      if (!isFp(fp)) throw new Error("a fingerprint is 16 lowercase hex digits");
      const kc = keychainArg().map((k) => ` "${k}"`).join("");
      const b64 = Buffer.from(der).toString("base64");
      const stdin = `add-generic-password -U -s "${CUSTODY.keychainService}" -a ${account(pending)} -j "fp=${fp}" -l "${CUSTODY.keychainService}" -w "${b64}"${kc}\n`;
      try { exec(SECURITY, ["-i"], { input: stdin, stdio: ["pipe", "pipe", "pipe"], timeout: 30000 }); }
      catch (e) { throw why(e, "keep"); }
      // security -i reports a failed command on its output and still exits 0: read the item back.
      if (this.info({ pending }).fingerprint !== fp) throw friendly("security couldn't keep the dev key in your keychain");
    },
    remove({ pending = false } = {}) {
      try { run(["delete-generic-password", ...base(pending)]); }
      catch (e) { if (e.status !== 44) throw why(e, "delete"); }
    },
  };
}

/** A keychain in memory, for the checks and off a Mac's logic: never written anywhere. */
export function memoryStore() {
  const items = new Map();
  return {
    kind: "memory",
    items,
    info({ pending = false } = {}) { const i = items.get(account(pending)); return { present: !!i, fingerprint: i?.fp ?? null }; },
    read({ pending = false } = {}) { const i = items.get(account(pending)); return i ? Buffer.from(i.der) : null; },
    write(der, fp, { pending = false } = {}) { if (!isFp(fp)) throw new Error("bad fingerprint"); items.set(account(pending), { der: Buffer.from(der), fp }); },
    remove({ pending = false } = {}) { items.delete(account(pending)); },
  };
}

/** The pending key becomes the key: written under the main account (replacing any before it), then the pending removed. */
export function promotePending(store) {
  const der = store.read({ pending: true });
  const { fingerprint } = store.info({ pending: true });
  if (!der || !fingerprint) throw friendly("the key being certified isn't in your keychain any more: run mm-scene dev-key new again");
  try { store.write(der, fingerprint); } finally { der.fill(0); }
  store.remove({ pending: true });
  return fingerprint;
}

/** This Mac's store, or a refusal off a Mac. */
export function defaultStore() {
  if (platform() !== "darwin") throw friendly(OFF_MAC);
  return macKeychain();
}

/** The key's attributes for the status: { present, fingerprint }, or null when the keychain can't be asked. */
export function keyInfo() {
  try { return platform() === "darwin" ? macKeychain().info() : null; } catch { return null; }
}
