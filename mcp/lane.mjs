// One drawing job at a time: scene_check, scene_still and scene_pack each open a browser and time what it
// draws, so two at once skew every timing-based check (frame rate, cost, motion timing). Jobs run first in, first out;
// a waiting job whose signal aborts leaves the lane, and those behind it move up.

/** The error a job's promise rejects with when its signal aborts while it waits. */
export class Canceled extends Error {
  constructor() { super("canceled"); this.name = "Canceled"; }
}

export function makeLane() {
  /** Waiting jobs, in order: { start, onPlace, ahead }. */
  const waiting = [];
  let busy = false, running = null;

  const tell = () => waiting.forEach((w, i) => {
    const ahead = i + 1; // the running job, then everyone before it
    if (w.ahead !== ahead) { w.ahead = ahead; w.onPlace?.(ahead, running); }
  });

  const next = () => {
    if (busy) return;
    const w = waiting.shift();
    if (!w) return;
    busy = true;
    running = w.label;
    w.start();
    tell();
  };

  return {
    /** Runs job() when the lane is free; onPlace(n, running) says how many are ahead while it waits, and the label of
     *  the job running now (once, and on each change). */
    run(job, { signal, onPlace, label = "a job" } = {}) {
      if (signal?.aborted) return Promise.reject(new Canceled());
      return new Promise((resolve, reject) => {
        const w = { onPlace, ahead: 0, reject, label };
        const onAbort = () => {
          const i = waiting.indexOf(w);
          if (i < 0) return; // already running: the job itself handles the signal
          waiting.splice(i, 1);
          tell();
          reject(new Canceled());
        };
        w.start = () => {
          signal?.removeEventListener("abort", onAbort);
          Promise.resolve().then(job).then(resolve, reject).finally(() => { busy = false; running = null; next(); });
        };
        signal?.addEventListener("abort", onAbort, { once: true });
        waiting.push(w);
        if (busy) tell();
        else next();
      });
    },
    /** Drops every waiting job (shutdown); each rejects with Canceled. */
    clear() {
      for (const w of waiting.splice(0)) w.reject?.(new Canceled());
    },
    get size() { return waiting.length + (busy ? 1 : 0); },
  };
}
