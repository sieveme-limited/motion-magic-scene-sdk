// The shader contract as a package maker reads it. The repo's web/scenes/README.md is written for both readers: a
// passage only the repo has sits between <!-- repo-only --> and <!-- /repo-only -->, and the package maker's text in
// its place is an <!-- sdk: … --> comment. GitHub shows neither, so the repo's copy reads as before; this drops the
// first and unwraps the second, for vendor/scene-contract.md.

const OPEN = "<!-- repo-only -->";
const CLOSE = "<!-- /repo-only -->";

/** The package maker's contract from the repo's. Throws for a fence left open or closed twice. */
export function packageContract(text) {
  let out = "";
  for (let at = 0; ;) {
    const open = text.indexOf(OPEN, at);
    const close = text.indexOf(CLOSE, at);
    if (close >= 0 && (open < 0 || close < open)) throw new Error(`${CLOSE} without ${OPEN} at line ${lineOf(text, close)}`);
    if (open < 0) { out += text.slice(at); break; }
    const end = text.indexOf(CLOSE, open + OPEN.length);
    const nested = text.indexOf(OPEN, open + OPEN.length);
    if (end < 0 || (nested >= 0 && nested < end)) throw new Error(`${OPEN} at line ${lineOf(text, open)} is never closed`);
    out += text.slice(at, open);
    at = end + CLOSE.length;
    // A fence on lines of its own takes its line break with it.
    if (out.endsWith("\n") && text[at] === "\n") at++;
  }
  return out.replace(/<!-- sdk:(\s)([^]*?)\s*-->(\n?)/g, (_, space, body, nl) => (space === "\n" ? `${body}\n` : `${body}${nl}`));
}

const lineOf = (text, i) => text.slice(0, i).split("\n").length;
