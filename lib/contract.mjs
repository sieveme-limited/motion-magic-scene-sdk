// The shader contract as a package maker reads it. The repo's web/scenes/README.md is written for both readers: a
// passage only the repo has sits between <!-- repo-only --> and <!-- /repo-only -->, and the package maker's text in
// its place is an <!-- sdk: … --> comment. GitHub shows neither, so the repo's copy reads as before; this drops the
// first and unwraps the second, for vendor/scene-contract.md.

// Material only Motion Magic's own scenes can use today sits between <!-- built-in-only --> and
// <!-- /built-in-only -->: the package maker's contract leaves it out, and builtInContract gives it to
// docs/built-in-only.md. A repo-only fence may sit inside a built-in-only one.

const REPO = ["<!-- repo-only -->", "<!-- /repo-only -->"];
const BUILT_IN = ["<!-- built-in-only -->", "<!-- /built-in-only -->"];

/** Splits text on one kind of fence: what lies outside (kept) and each fenced passage (cut), in order. Throws for a
 *  fence left open, closed twice or nested in itself. */
function fences(text, [OPEN, CLOSE]) {
  let kept = "";
  const cut = [];
  for (let at = 0; ;) {
    const open = text.indexOf(OPEN, at);
    const close = text.indexOf(CLOSE, at);
    if (close >= 0 && (open < 0 || close < open)) throw new Error(`${CLOSE} without ${OPEN} at line ${lineOf(text, close)}`);
    if (open < 0) { kept += text.slice(at); break; }
    const end = text.indexOf(CLOSE, open + OPEN.length);
    const nested = text.indexOf(OPEN, open + OPEN.length);
    if (end < 0 || (nested >= 0 && nested < end)) throw new Error(`${OPEN} at line ${lineOf(text, open)} is never closed`);
    kept += text.slice(at, open);
    cut.push(text.slice(open + OPEN.length, end));
    at = end + CLOSE.length;
    // A fence on lines of its own takes its line break with it.
    if (kept.endsWith("\n") && text[at] === "\n") at++;
  }
  return { kept, cut };
}

/** The repo-only passages dropped and the sdk comments unwrapped. */
function forPackage(text) {
  return fences(text, REPO).kept.replace(/<!-- sdk:(\s)([^]*?)\s*-->(\n?)/g, (_, space, body, nl) => (space === "\n" ? `${body}\n` : `${body}${nl}`));
}

/** The package maker's contract from the repo's: no built-in-only or repo-only passages. Throws for a fence left
 *  open, closed twice or nested in itself. */
export function packageContract(text) {
  fences(text, REPO); // the repo-only fences are checked across the whole text, built-in-only passages included
  return forPackage(fences(text, BUILT_IN).kept);
}

/** The built-in-only passages, in order, as a package maker reads them (for docs/built-in-only.md). Throws as
 *  packageContract does. */
export function builtInContract(text) {
  fences(text, REPO); // the repo-only fences are checked across the whole text, as packageContract checks them
  return fences(text, BUILT_IN).cut.map((part) => forPackage(part).trim()).join("\n\n") + "\n";
}

const lineOf = (text, i) => text.slice(0, i).split("\n").length;
