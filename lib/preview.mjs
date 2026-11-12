// mm-scene preview: serves the scene live (lib/harness.html in live mode) and reloads the page when scene.js changes.
// The page draws the scene from its definition as the sandbox reads it (scene.def.json here), as the checks do; only a
// scene with a brain has its scene.js served, for the brain's code.
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { hostPath, loadSceneFileAsync } from "./scene.mjs";
import { SHARED, PAGE_HEADERS, apiScript, packageApi } from "./render.mjs";

const here = dirname(fileURLToPath(import.meta.url));

/** Serves the preview of the package in `dir` on 127.0.0.1:`port`; rejects (never throws out of band) when the port
 *  can't be had. `log` says where it is (the MCP server's goes to stderr, its stdout being the protocol). */
export async function servePreview(dir, port = 5178, { log = console.log } = {}) {
  const scene = join(dir, "scene.js");
  // Only this machine's own address for it: another website can't reach the preview through a name of its own.
  const hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  const server = createServer(async (req, res) => {
    try {
      if (!hosts.has(req.headers.host ?? "")) { res.writeHead(403); res.end(); return; }
      const path = new URL(req.url, "http://x").pathname;
      const headers = { ...PAGE_HEADERS, "cache-control": "no-store" };
      if (path === "/version") { res.writeHead(200, headers); res.end(String((await stat(scene)).mtimeMs)); return; }
      if (path === "/scene.def.json") {
        const loaded = await loadSceneFileAsync(scene);
        res.writeHead(200, { ...headers, "content-type": "application/json" });
        res.end(JSON.stringify(loaded.error ? { error: loaded.error } : { def: loaded.registered[0] ?? null, api: packageApi(scene) }));
        return;
      }
      const brain = path === "/scene.js" && (await loadSceneFileAsync(scene)).registered[0]?.agents;
      const file = path === "/" ? join(here, "harness.html") : path === "/host.js" ? hostPath() : path === "/scene.js" ? (brain ? scene : null) : SHARED[path] ?? apiScript(path) ?? null;
      if (!file) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { ...headers, "content-type": file.endsWith(".html") ? "text/html" : "text/javascript" });
      res.end(await readFile(file));
    } catch { if (!res.headersSent) res.writeHead(400); res.end(); }
  });
  // A port already taken is an error event, which with no listener would end the whole process (the MCP server with
  // every preview it serves): it rejects this instead.
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => { server.off("error", reject); resolve(); });
  });
  log(`preview: http://127.0.0.1:${port}/?live  (reloads when scene.js changes; Ctrl-C to stop)`);
  return server;
}
