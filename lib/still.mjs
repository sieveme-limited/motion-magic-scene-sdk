// A still of a scene at a time (stateful scenes are run up to it), as PNG bytes: in `theme`, else the one it starts in
// (its defaultTheme, else its first). A look, not a verdict: an installed Chrome or Edge draws it when the pinned
// Chromium isn't there (lib/browser.mjs).
import { withHarness } from "./render.mjs";

export async function still(sceneFile, { theme = null, time = 300, audio = "demo", w = 1920, h = 540, params = {} } = {}) {
  return withHarness(async (open) => {
    const s = await open(sceneFile);
    if (s.error) return { error: s.error };
    await s.page.evaluate((o) => MM.reset(o), { w, h, theme: theme ?? s.info.defaultTheme, audio, params });
    // Trails, a brain and the music all need a run up to the moment.
    if (s.info.feedback || s.info.agents || audio !== "silence") await s.page.evaluate((t) => MM.run(Math.max(0, t - 4), 4, 30), time);
    else await s.page.evaluate((t) => MM.frame(t, 1 / 30), time);
    const url = await s.page.evaluate(() => MM.png());
    return Buffer.from(url.split(",")[1], "base64");
  }, { purpose: "look" });
}
