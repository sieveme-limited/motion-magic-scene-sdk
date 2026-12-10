// A small JSON Schema (2020-12) validator with no dependencies. It knows the keywords in KEYWORDS (the ones the SDK's
// own schemas and its tools' argument schemas use) and throws on a schema that uses any other, so a schema with a new
// keyword fails loudly instead of passing everything. Formats: date-time only. $ref: local ("#/...") only.
/** The keywords this validator knows. Annotations are read and ignored. */
export const KEYWORDS = new Set([
  "$schema", "$id", "$ref", "$defs", "title", "description",
  "type", "const", "enum", "required", "additionalProperties", "properties", "items", "oneOf", "anyOf", "allOf",
  "if", "then", "else", "pattern", "minLength", "maxLength", "minItems", "maxItems", "uniqueItems", "minimum", "maximum",
  "exclusiveMinimum", "format",
]);
const DATE_TIME = /^\d{4}-\d{2}-\d{2}[Tt]\d{2}:\d{2}:\d{2}(\.\d+)?([Zz]|[+-]\d{2}:\d{2})$/;

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const typeOf = (v) => (v === null ? "null" : Array.isArray(v) ? "array" : Number.isInteger(v) ? "integer" : typeof v);
const typeMatches = (v, t) => t === typeOf(v) || (t === "number" && typeof v === "number");
const at = (path) => path || "(root)";
// Lengths in code points, as JSON Schema counts them.
const length = (s) => [...s].length;

function resolveRef(root, ref) {
  if (!ref.startsWith("#/")) throw new Error(`schema: only local $refs are supported (got ${ref})`);
  let node = root;
  for (const part of ref.slice(2).split("/")) {
    node = node?.[part.replace(/~1/g, "/").replace(/~0/g, "~")];
    if (node === undefined) throw new Error(`schema: $ref ${ref} names nothing`);
  }
  return node;
}

function check(root, schema, v, path, out, name) {
  if (schema === true) return;
  if (schema === false) { out.push(`${at(path)} isn't allowed`); return; }
  for (const k of Object.keys(schema)) if (!KEYWORDS.has(k)) throw new Error(`schema: keyword "${k}" isn't one ${name} knows`);
  if (schema.$ref !== undefined) check(root, resolveRef(root, schema.$ref), v, path, out, name);
  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((t) => typeMatches(v, t))) { out.push(`${at(path)} must be ${types.join(" or ")}`); return; }
  }
  if (schema.const !== undefined && JSON.stringify(v) !== JSON.stringify(schema.const)) out.push(`${at(path)} must be ${JSON.stringify(schema.const)}`);
  if (schema.enum !== undefined && !schema.enum.some((e) => JSON.stringify(e) === JSON.stringify(v)))
    out.push(`${at(path)} must be one of ${schema.enum.map((e) => JSON.stringify(e)).join(", ")} (got ${JSON.stringify(v)})`);
  if (typeof v === "string") {
    if (schema.minLength !== undefined && length(v) < schema.minLength) out.push(`${at(path)} must be at least ${schema.minLength} characters`);
    if (schema.maxLength !== undefined && length(v) > schema.maxLength) out.push(`${at(path)} must be at most ${schema.maxLength} characters`);
    if (schema.pattern !== undefined && !new RegExp(schema.pattern, "u").test(v)) out.push(`${at(path)} doesn't match ${schema.pattern} (got ${JSON.stringify(v)})`);
    if (schema.format === "date-time" && !(DATE_TIME.test(v) && !Number.isNaN(Date.parse(v)))) out.push(`${at(path)} must be a date-time, like 2026-11-02T12:00:00Z`);
  }
  if (typeof v === "number") {
    if (schema.minimum !== undefined && v < schema.minimum) out.push(`${at(path)} must be at least ${schema.minimum}`);
    if (schema.maximum !== undefined && v > schema.maximum) out.push(`${at(path)} must be at most ${schema.maximum}`);
    if (schema.exclusiveMinimum !== undefined && v <= schema.exclusiveMinimum) out.push(`${at(path)} must be more than ${schema.exclusiveMinimum}`);
  }
  if (Array.isArray(v)) {
    if (schema.minItems !== undefined && v.length < schema.minItems) out.push(`${at(path)} must hold at least ${schema.minItems} items`);
    if (schema.maxItems !== undefined && v.length > schema.maxItems) out.push(`${at(path)} must hold at most ${schema.maxItems} items`);
    if (schema.uniqueItems === true && new Set(v.map((x) => canonical(x))).size !== v.length) out.push(`${at(path)} must not repeat an item`);
    if (schema.items !== undefined) v.forEach((item, i) => check(root, schema.items, item, `${path}/${i}`, out, name));
  }
  if (isObject(v)) {
    for (const k of schema.required ?? []) if (!Object.hasOwn(v, k)) out.push(`${at(path)} must have "${k}"`);
    const props = schema.properties ?? {};
    for (const [k, value] of Object.entries(v)) {
      if (Object.hasOwn(props, k)) check(root, props[k], value, `${path}/${k}`, out, name);
      else if (schema.additionalProperties === false) out.push(`${at(path)} may not have "${k}"`);
      else if (isObject(schema.additionalProperties)) check(root, schema.additionalProperties, value, `${path}/${k}`, out, name);
    }
  }
  if (schema.oneOf !== undefined) {
    const results = schema.oneOf.map((s) => { const o = []; check(root, s, v, path, o, name); return o; });
    const passing = results.filter((o) => !o.length).length;
    if (passing === 0) out.push(`${at(path)} matches none of its forms: ${results.map((o) => o[0]).join("; or ")}`);
    else if (passing > 1) out.push(`${at(path)} matches more than one of its forms`);
  }
  if (schema.anyOf !== undefined) {
    const results = schema.anyOf.map((s) => problems(root, s, v, path, name));
    if (!results.some((o) => !o.length)) out.push(`${at(path)} matches none of its forms: ${results.map((o) => o[0]).join("; or ")}`);
  }
  for (const s of schema.allOf ?? []) check(root, s, v, path, out, name);
  if (schema.if !== undefined) {
    const branch = problems(root, schema.if, v, path, name).length ? schema.else : schema.then;
    if (branch !== undefined) check(root, branch, v, path, out, name);
  }
}

const problems = (root, schema, v, path, name) => { const o = []; check(root, schema, v, path, o, name); return o; };
// JSON with sorted keys, so uniqueItems compares objects by value.
const canonical = (v) => JSON.stringify(v, (_, x) => (isObject(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));

/** Every way `value` breaks `schema`, as "<JSON pointer> <why>" strings; none when it passes. Throws on a schema with a
 *  keyword it doesn't know, naming `name` (the file or tool that validates) in that error. */
export function validate(schema, value, { name = "jsonschema.mjs" } = {}) {
  const out = [];
  check(schema, schema, value, "", out, name);
  return out;
}

