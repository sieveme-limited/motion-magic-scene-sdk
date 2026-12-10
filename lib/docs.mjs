// The SDK's guides, docs/<name>.md, in one ordered list: the MCP server's resources, the README's Docs list and the
// tests all follow it. A new page joins the list here (a test holds the list to the files in docs/).
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const sdk = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Each page: its name (docs/<name>.md), title, a one-line summary, who it is for (maker or agent) and whether the MCP
 *  server offers it as a resource (mmscene://docs/<name>). */
export const DOCS = [
  { name: "getting-started", title: "Getting started: from nothing to a scene in Motion Magic Desktop", summary: "From nothing to your scene in Motion Magic Desktop, with Claude Code or on your own.", audience: "maker", resource: true },
  { name: "scene-api", title: "The Magic Scene™ API", summary: "The entry page: packages, scene.json, the three types, tags, rights, and a summary of each page below.", audience: "agent", resource: true },
  { name: "dev-keys", title: "Dev keys: signing a scene to try on your Macs and your testers'", summary: "Signing your scenes with your own dev key, to try them on your Macs and your testers'.", audience: "maker", resource: true },
  { name: "submitting", title: "Submitting a scene for review: the contribution protocol", summary: "What review looks at, how to submit, what happens next, and selling your scene.", audience: "maker", resource: true },
  { name: "standard", title: "The standards: every check a scene must pass", summary: "Every check by id, its limits and how it's measured.", audience: "agent", resource: true },
  { name: "api-2", title: "API 2 against API 1", summary: "What scene API 2 (the music's grid and stems) adds to API 1.", audience: "agent", resource: true },
  { name: "bundle", title: "The bundle and its signature", summary: "The .mmscene format, the frozen definition and its signatures.", audience: "agent", resource: true },
  { name: "built-in-only", title: "Built-in scenes only, today", summary: "What only Motion Magic's own scenes can use today: brains, touch, location, feeds, images, coarse fields, a param's own clock.", audience: "agent", resource: true },
  { name: "platforms", title: "Platforms: what runs on macOS, Linux and Windows", summary: "What each step runs on, and what needs a Mac, the app or a GPU.", audience: "maker", resource: true },
  { name: "stability", title: "What stays stable", summary: "What stays stable, and what an added scene can't do yet.", audience: "maker", resource: true },
  { name: "trademarks", title: "Trademarks", summary: "How to name what you make with the SDK.", audience: "maker", resource: false },
];

/** One page's text, docs/<name>.md. */
export const doc = (name) => readFileSync(join(sdk, "docs", `${name}.md`), "utf8");
