// The browser the SDK draws with: Playwright from the SDK's own node_modules (playwright-core, pinned in package.json,
// never a global copy), and which browser it drives. Every drawing command and the repo's tools launch through here.
//
// Which browser, in order: CHROME (an explicit executable), else MM_SCENE_BROWSER (chromium, chrome or msedge: that one
// only), else the default order for the purpose. A check's verdicts ("judge") come from DEFAULT_ORDER.judge; stills and
// the preview ("look") may use an installed browser first. The order was measured: every check's verdict on the
// starter and the app's own scenes, per browser, on macOS and Linux.
import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { join, dirname } from "node:path";
import { homedir, platform } from "node:os";
import { fileURLToPath } from "node:url";
import { EXIT_ENV } from "./commands.mjs";

export { EXIT_ENV };

const here = dirname(fileURLToPath(import.meta.url));
const sdkDir = join(here, "..");

/** An error the command line prints as its message alone, with no stack: it says what to do. */
export const friendly = (message) => Object.assign(new Error(message), { friendly: true });
/** A friendly error about this machine (no browser, no dependencies): mm-scene exits with EXIT_ENV. */
export const envError = (message) => Object.assign(friendly(message), { exitCode: EXIT_ENV });

/** `p` with the home folder written as ~, for anything a person may paste into a bug report. */
export const tilde = (p) => {
  const home = homedir();
  return typeof p === "string" && home && (p === home || p.startsWith(home + "/")) ? "~" + p.slice(home.length) : p;
};

export const NO_BROWSER = "mm-scene: no browser to draw with. Run: mm-scene browser install";
export const NO_DEPS = () => `mm-scene: the SDK's dependencies aren't installed. Run: npm ci  (in ${tilde(sdkDir)})`;

/** The browsers MM_SCENE_BROWSER may name. */
export const KINDS = ["chromium", "chrome", "msedge"];

/** The default order per purpose: "chromium" is the pinned headless shell in Playwright's cache. Only it judges: an
 *  installed Chrome or Edge runs the new headless mode, whose pictures differ enough to change verdicts (size and
 *  Detail SSIM, the NaN check), and it updates itself under you. They draw stills when the pinned build is missing. */
export const DEFAULT_ORDER = { judge: ["chromium"], look: ["chromium", "chrome", "msedge"] };

/** The software GL flags (any machine, same pictures) or the GPU's (costs measured, not estimated). */
export const launchArgs = (gpu) => gpu
  ? [process.platform === "darwin" ? "--use-angle=metal" : "--use-angle=default", "--enable-gpu", "--ignore-gpu-blocklist"]
  : ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"];

let loaded;
/** playwright-core, from the SDK's own node_modules only. */
export function playwright() {
  if (loaded) return loaded;
  try {
    loaded = createRequire(join(sdkDir, "package.json"))("playwright-core");
  } catch {
    throw envError(NO_DEPS());
  }
  return loaded;
}

/** The pinned Chromium revision and version playwright-core wants (its browsers.json), or null without playwright-core. */
export function pinned() {
  try {
    const pkg = createRequire(join(sdkDir, "package.json")).resolve("playwright-core/package.json");
    const list = JSON.parse(readFileSync(join(dirname(pkg), "browsers.json"), "utf8")).browsers;
    const shell = list.find((b) => b.name === "chromium-headless-shell") ?? list.find((b) => b.name === "chromium");
    return { revision: shell.revision, version: shell.browserVersion, playwright: JSON.parse(readFileSync(pkg, "utf8")).version, dir: dirname(pkg) };
  } catch {
    return null;
  }
}

/** Playwright's shared browser cache, as playwright-core finds it. */
export function cacheDir() {
  const env = process.env.PLAYWRIGHT_BROWSERS_PATH;
  if (env === "0") return join(pinned()?.dir ?? sdkDir, ".local-browsers");
  if (env) return env;
  if (platform() === "darwin") return join(homedir(), "Library", "Caches", "ms-playwright");
  if (platform() === "win32") return join(process.env.LOCALAPPDATA ?? homedir(), "ms-playwright");
  return join(process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache"), "ms-playwright");
}

/** Whether the pinned headless shell (what a headless launch of "chromium" runs) is in the cache. */
export function pinnedInCache() {
  const p = pinned();
  return !!p && existsSync(join(cacheDir(), `chromium_headless_shell-${p.revision}`, "INSTALLATION_COMPLETE"));
}

/** Where an installed Chrome or Edge lives, by Playwright's own channel paths (Mac and Linux). */
const CHANNEL_PATHS = {
  chrome: { darwin: ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"], linux: ["/opt/google/chrome/chrome"] },
  msedge: { darwin: ["/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"], linux: ["/opt/microsoft/msedge/msedge"] },
};
const LABEL = { chromium: "Chromium (pinned)", chrome: "Google Chrome", msedge: "Microsoft Edge" };

/** One candidate, or null when it isn't on this machine. */
function candidate(kind) {
  if (kind === "chromium") {
    const p = pinned();
    if (!p || !pinnedInCache()) return null;
    return { kind: "pinned", label: `${LABEL.chromium} rev ${p.revision}` };
  }
  const path = (CHANNEL_PATHS[kind]?.[platform()] ?? []).find((f) => existsSync(f));
  return path ? { kind: "channel", channel: kind, executable: path, label: LABEL[kind] } : null;
}

/**
 * The browser a purpose draws with: { kind: "path" | "channel" | "pinned", channel?, executablePath?, label }.
 * Throws a friendly EXIT_ENV error when none is on this machine.
 */
export function resolveBrowser({ purpose = "judge" } = {}) {
  if (process.env.CHROME) {
    if (existsSync(process.env.CHROME)) return { kind: "path", executablePath: process.env.CHROME, label: `CHROME ${tilde(process.env.CHROME)}` };
  }
  const forced = process.env.MM_SCENE_BROWSER;
  if (forced && !KINDS.includes(forced)) throw envError(`mm-scene: MM_SCENE_BROWSER is ${JSON.stringify(forced)}; it takes ${KINDS.join(", ")}`);
  for (const kind of forced ? [forced] : DEFAULT_ORDER[purpose] ?? DEFAULT_ORDER.judge) {
    const c = candidate(kind);
    if (c) return c;
  }
  throw envError(NO_BROWSER);
}

/** The launch options for a resolved browser. */
export const launchOptions = (b, gpu) => ({
  ...(b.kind === "path" ? { executablePath: b.executablePath } : {}),
  ...(b.kind === "channel" ? { channel: b.channel } : {}),
  args: launchArgs(gpu),
});

/** Launches the browser for a purpose; resolves to { browser, resolved }. A missing executable is said plainly. */
export async function launchBrowser({ gpu = false, purpose = "judge" } = {}) {
  const pw = playwright();
  const resolved = resolveBrowser({ purpose });
  try {
    return { browser: await pw.chromium.launch(launchOptions(resolved, gpu)), resolved };
  } catch (e) {
    if (/Executable doesn't exist|is not found at|Chromium distribution .* is not found/i.test(e?.message ?? "")) throw envError(NO_BROWSER);
    throw e;
  }
}

/** What a purpose draws with here: { kind, channel?, label, version, pinned: { revision, version, playwright, cached } }. */
export async function browserInfo({ purpose = "judge" } = {}) {
  const p = pinned();
  const base = { purpose, pinned: p && { revision: p.revision, version: p.version, playwright: p.playwright, cached: pinnedInCache() } };
  const { browser, resolved } = await launchBrowser({ purpose });
  try {
    return { ...base, kind: resolved.kind, channel: resolved.channel, label: resolved.label, version: browser.version() };
  } finally {
    await browser.close().catch(() => {});
  }
}

/** Fetches the pinned Chromium's headless shell into Playwright's shared cache with playwright-core's own installer. */
export function installPinned({ withDeps = false } = {}) {
  playwright();
  const p = pinned();
  const args = [join(p.dir, "cli.js"), "install", "--only-shell", ...(withDeps ? ["--with-deps"] : []), "chromium"];
  return new Promise((res, rej) => {
    const child = spawn(process.execPath, args, { stdio: "inherit" });
    child.on("error", rej);
    child.on("exit", (code) => (code === 0 ? res() : rej(envError(`mm-scene: the browser install failed (exit ${code}); run mm-scene browser install again`))));
  });
}
