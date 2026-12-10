// The commands mm-scene takes: each one's flags and help lines, the one place a command or flag is added.
// A flag is a "switch" (on when given) or a "value" (the next argument, or --name=value; each repeat is kept).
// This file imports nothing, so tests and tools can load the table cheaply. lib/cli.mjs runs the commands.

/** The exit code of a usage error (an unknown command, subcommand or flag, a flag without its value). */
export const EXIT_USAGE = 2;
/** The exit code of a missing environment: no browser to draw with, the SDK's dependencies not installed. */
export const EXIT_ENV = 3;

/** Flags every command takes. */
export const GLOBAL = { help: "switch" };

export const COMMANDS = {
  new: {
    flags: { type: "value", dir: "value" },
    help: [
      "mm-scene new <id> [--type ambient|music|performance] [--dir <parent>]",
      "                       a new scene package from the starter",
    ],
  },
  check: {
    flags: {
      quick: "switch", strict: "switch", listing: "switch", gpu: "switch", "no-draw": "switch", only: "value",
      verbose: "switch", json: "switch", builtin: "switch",
    },
    help: [
      "mm-scene check [dir | file.mmscene] [--quick] [--strict] [--listing] [--gpu] [--no-draw] [--only E7,M7] [--verbose] [--json]",
      "                       every contract rule: manifest, rights, shader, brain, Metal, flashes, pace,",
      "                       frame-rate and detail independence, loop seam, palettes, themes, music, cost.",
      "                       --strict: what pack requires; --gpu: measure cost on this Mac's GPU (enforced);",
      "                       a bundle: its hashes and frozen definition too",
      "mm-scene check --builtin <slug|all>    the same for the app's own scenes (from the Motion Magic repo)",
    ],
  },
  bench: {
    flags: {
      full: "switch", builtin: "switch", browser: "switch", app: "value", size: "value", frames: "value", json: "switch",
      out: "value",
    },
    help: [
      "mm-scene bench [dir | --builtin <slug,slug|all>] [--app <Motion Magic Desktop.app>] [--browser]",
      "               [--size 3840x1080] [--frames 120] [--json]",
      "                       the GPU checks on this Mac (E12, A4, M1, H5): built-in scenes in the installed app",
      "                       (the app's --bench, the real Metal shader), others in Chromium on the GPU",
      "mm-scene bench --full [dir | file.mmscene] [--app <Motion Magic Desktop.app>] [--out bench.json]",
      "                       the full bench a marketplace submission carries: bench.json, timed in Motion",
      "                       Magic Desktop (the free download works) at 1920x1080, 3840x2160, 7680x4320 and",
      "                       3840x1080, every Detail, the defaults and the most extreme look",
    ],
  },
  standard: {
    flags: { json: "switch" },
    help: [
      "mm-scene standard [<id>] [--json]",
      "                       every check by id, and how each is tested; with an id (E7, any case), what it",
      "                       measures, its limits and how to fix it",
    ],
  },
  preview: {
    flags: { port: "value" },
    help: ["mm-scene preview [dir] [--port 5178]   the scene live in your browser with its controls and demo music"],
  },
  still: {
    flags: { out: "value", theme: "value", time: "value", audio: "value" },
    help: ["mm-scene still [dir] [--out preview.png] [--theme id] [--time s] [--audio demo|test|fast|silence]"],
  },
  metal: {
    flags: {},
    help: ["mm-scene metal [dir]                   write metal/<id>.metal and .json"],
  },
  pack: {
    flags: { out: "value", listing: "switch", gpu: "switch", unsigned: "switch", verbose: "switch" },
    help: [
      "mm-scene pack [dir] [--out dist] [--listing] [--gpu] [--unsigned] [--verbose]",
      "                       check strictly, convert, take the preview still and write <id>-<version>.mmscene,",
      "                       signed with your dev key once you have one; --listing also needs a valid",
      "                       bench.json (mm-scene bench --full) and packs it; --verbose: each step on stderr",
    ],
  },
  verify: {
    flags: { key: "value" },
    help: ["mm-scene verify <file.mmscene> [--key <keyId>=<base64>]"],
  },
  install: {
    flags: { app: "value" },
    help: [
      "mm-scene install <file.mmscene> [--app <path>]",
      "                       add it to Motion Magic Desktop on this Mac (offers your key's trust link first)",
    ],
  },
  "dev-key": {
    flags: { host: "value" },
    subcommands: {
      new: { name: "value", "no-open": "switch", "no-wait": "switch", yes: "switch" },
      wait: {},
      renew: { install: "switch", app: "value" },
      install: { app: "value", out: "value" },
      status: { online: "switch", json: "switch" },
      revoke: { yes: "switch" },
    },
    help: [
      "mm-scene dev-key new [--name \"<display name>\"] [--no-open] [--no-wait] [--yes]",
      "                       make your dev key (in your login keychain) and get it certified on sieveme.com",
      "mm-scene dev-key wait  finish a sign-in started with --no-wait",
      "mm-scene dev-key renew [--install]     a fresh certificate (free; a free copy plays for 24 h from it)",
      "mm-scene dev-key install [--app <path>] [--out <file.mmdevkey>]",
      "                       make this Mac trust your key, and print the link for testers",
      "mm-scene dev-key status [dir] [--online] [--json]",
      "mm-scene dev-key revoke [--yes]        (each dev-key command takes --host <url>; Mac only)",
    ],
  },
  sign: {
    flags: { key: "value", "key-id": "value" },
    help: [
      "mm-scene sign <file.mmscene> --key <private.pem> --key-id <keyId>",
      "                       for checks with a throwaway key; the marketplace signs with its own key",
    ],
  },
  browser: {
    flags: { json: "switch" },
    subcommands: { install: { "with-deps": "switch" } },
    optionalSub: true,
    help: [
      "mm-scene browser [--json]   which browser draws the checks and stills, and its version",
      "mm-scene browser install [--with-deps]",
      "                       fetch the SDK's pinned Chromium into Playwright's shared cache",
      "                       (--with-deps: its system libraries too, on Linux)",
    ],
  },
  doctor: {
    flags: { json: "switch", online: "switch" },
    help: [
      "mm-scene doctor [--json] [--online]",
      "                       what this machine has and lacks: Node, browser, Metal converter, Command Line Tools,",
      "                       Motion Magic Desktop, macOS and chip, this SDK's version (--online: the latest)",
    ],
  },
  catalog: {
    flags: {},
    help: ["mm-scene catalog                       the types, tags, capabilities and feeds a manifest may use"],
  },
};

const VERSION_HELP = "mm-scene --version [--json]            the SDK's version, its scene API and Node";

/** The help: every command's lines, or one command's (cmd). */
export function helpText(apiVersion, cmd) {
  const head = `mm-scene: make, check and pack scenes for Motion Magic Desktop (Magic Scene™ API ${apiVersion})`;
  const lines = cmd ? COMMANDS[cmd].help : [...Object.values(COMMANDS).flatMap((c) => c.help), VERSION_HELP];
  return `${head}\n\n${lines.map((l) => `  ${l}`).join("\n")}\n`;
}

const isFlag = (a) => a.length > 1 && a.startsWith("-") && a !== "-h";
const dashed = (names) => names.map((n) => `--${n}`).join(", ");

/**
 * Reads mm-scene's arguments (without node and the script). Pure: it never prints or exits.
 * Returns { help: true, cmd? } | { version: { json } } | { error } (one line) |
 * { cmd, sub, switches: Set<"--name">, values: Map<name, string[]>, positional }.
 */
export function parseArgs(argv) {
  const [cmd, ...rest] = argv;
  if (cmd === undefined || cmd === "help" || cmd === "--help" || cmd === "-h") {
    const of = cmd === "help" ? rest[0] : undefined;
    if (of !== undefined && !Object.hasOwn(COMMANDS, of)) return { error: `mm-scene: unknown command ${of}; mm-scene help lists them` };
    if (rest.length > (of === undefined ? 0 : 1)) return { error: "mm-scene help [command]" };
    return { help: true, cmd: of };
  }
  if (cmd === "--version") {
    const extra = rest.filter((a) => a !== "--json");
    if (extra.length) return { error: `mm-scene --version: unknown argument ${extra[0]} (it takes --json)` };
    return { version: { json: rest.includes("--json") } };
  }
  if (!Object.hasOwn(COMMANDS, cmd)) return { error: `mm-scene: unknown command ${cmd}; mm-scene help lists them` };
  const spec = COMMANDS[cmd];
  const subs = spec.subcommands;
  // Read with every flag the command (or any of its subcommands) declares; check against the one in use after.
  const known = { ...GLOBAL, ...spec.flags, ...(subs ? Object.assign({}, ...Object.values(subs)) : {}) };
  const switches = new Set();
  const values = new Map();
  const positional = [];
  const given = [];
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === "-h") { switches.add("--help"); given.push("help"); continue; }
    if (!isFlag(a)) { positional.push(a); continue; }
    if (!a.startsWith("--")) return { error: unknownFlag(cmd, a, spec.flags) };
    const eq = a.indexOf("=");
    const name = eq < 0 ? a.slice(2) : a.slice(2, eq);
    const kind = Object.hasOwn(known, name) ? known[name] : undefined;
    if (!kind) return { error: unknownFlag(cmd, `--${name}`, spec.flags) };
    given.push(name);
    if (kind === "switch") {
      if (eq >= 0) return { error: `mm-scene ${cmd}: --${name} takes no value` };
      switches.add(`--${name}`);
      continue;
    }
    let v;
    if (eq >= 0) v = a.slice(eq + 1);
    else if (i + 1 < rest.length && !rest[i + 1].startsWith("--")) v = rest[++i];
    else return { error: `mm-scene ${cmd}: --${name} needs a value` };
    values.set(name, [...(values.get(name) ?? []), v]);
  }
  if (switches.has("--help")) return { help: true, cmd };
  let sub;
  if (subs) {
    sub = positional.shift();
    // A command whose subcommands are optional (browser) runs bare too.
    if (sub === undefined && spec.optionalSub) {
      const bad = given.find((n) => !Object.hasOwn({ ...GLOBAL, ...spec.flags }, n));
      if (bad) return { error: unknownFlag(cmd, `--${bad}`, spec.flags) };
      return { cmd, sub, switches, values, positional };
    }
    if (sub === undefined || !Object.hasOwn(subs, sub)) return { error: `mm-scene ${cmd}: ${Object.keys(subs).join("|")}` };
    const allowed = { ...GLOBAL, ...spec.flags, ...subs[sub] };
    const bad = given.find((n) => !Object.hasOwn(allowed, n));
    if (bad) return { error: unknownFlag(`${cmd} ${sub}`, `--${bad}`, { ...spec.flags, ...subs[sub] }, cmd) };
  }
  return { cmd, sub, switches, values, positional };
}

function unknownFlag(what, flag, flags, helpCmd = what) {
  const names = Object.keys(flags);
  const takes = names.length ? `it takes ${dashed(names)}` : "it takes no flags";
  return `mm-scene ${what}: unknown flag ${flag} (${takes}; mm-scene help ${helpCmd})`;
}
