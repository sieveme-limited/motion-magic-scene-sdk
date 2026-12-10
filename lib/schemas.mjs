// The manifest's JSON Schema (sdk/schema/scene-manifest.schema.json), generated from lib/catalog.mjs: test/vendor.mjs
// writes it, and a test holds the committed file to it. mm-scene check is the authority; the schema is what an editor
// shows while the file is written.
import { TYPES, CAPABILITIES, FEEDS, MANIFEST_VERSION, API_VERSION, MIN_APP_VERSION, BUILT_IN_ONLY_SCHEMA, ID_RE } from "./catalog.mjs";

const ID = ID_RE.source;

/** The scene manifest's JSON Schema (draft 2020-12). */
export function manifestSchema() {
  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: "https://motionmagic.sieveme.com/schema/scene-manifest-1.json",
    title: "Motion Magic scene manifest (scene.json)",
    description: "Generated from lib/catalog.mjs; mm-scene check is the authority (some rules span fields).",
    type: "object",
    required: ["manifestVersion", "id", "name", "version", "summary", "type", "api", "publisher", "credits", "license"],
    additionalProperties: false,
    properties: {
      $schema: { type: "string" },
      manifestVersion: { const: MANIFEST_VERSION },
      id: { type: "string", pattern: ID, minLength: 3, maxLength: 40, description: "Unique scene id; equals the id in scene.js; never changes." },
      name: { type: "string", minLength: 1, maxLength: 32 },
      version: { type: "string", pattern: "^\\d+\\.\\d+\\.\\d+(-[0-9A-Za-z.-]+)?$" },
      summary: { type: "string", minLength: 1, maxLength: 120 },
      description: { type: "string" },
      type: { enum: Object.keys(TYPES), description: Object.entries(TYPES).map(([k, t]) => `${k}: ${t.name}. ${t.blurb}`).join("\n") },
      api: { type: "integer", minimum: 1, maximum: API_VERSION },
      minAppVersion: { type: "string", description: MIN_APP_VERSION },
      entry: { const: "scene.js" },
      preview: { const: "preview.png" },
      publisher: {
        type: "object", required: ["name", "id"], additionalProperties: false,
        properties: { name: { type: "string", minLength: 1 }, id: { type: "string", pattern: ID }, url: { type: "string", pattern: "^https://" }, email: { type: "string" } },
      },
      credits: {
        type: "array", minItems: 1,
        items: {
          type: "object", required: ["name"], additionalProperties: false,
          properties: { name: { type: "string", minLength: 1 }, role: { type: "string" }, url: { type: "string", pattern: "^https://" }, contributorId: { type: "string", pattern: ID, description: "The handle of the contributor's sieveme.com profile; the contributor terms are accepted under it." } },
        },
      },
      license: { type: "string", description: "LicenseRef-MotionMagic-Contributor-1.0 to list on the marketplace; any SPDX id otherwise." },
      capabilities: {
        type: "object", additionalProperties: false,
        properties: Object.fromEntries(Object.entries(CAPABILITIES).map(([k, c]) => [k, { type: "string", minLength: 8, description: `${c.packages ? "" : `${BUILT_IN_ONLY_SCHEMA} `}${c.consent ? "Asked of the user. " : ""}${c.blurb} The value is your reason, in a short sentence.` }])),
      },
      feeds: { type: "object", description: `${Object.values(FEEDS).every((f) => f.packages === false) ? `${BUILT_IN_ONLY_SCHEMA} ` : ""}param key -> feed`, additionalProperties: { enum: Object.keys(FEEDS) } },
      listing: { type: "object", additionalProperties: false, properties: { price: { enum: ["credit", "free", "included"], description: "The price the maker proposes: free. Every published scene is free today, so credit (kept for a later paid version of the contributor terms) is refused for a listing; included (built into the app) is sieveme's alone." }, tags: { type: "array", items: { type: "string" } } } },
      builtIn: { type: "boolean", description: "Only the app's own scene manifests may say this; a package that does is refused." },
    },
  };
}
