// The app's music, offline and exact: its built-in sources (the Test signal and the Demo rhythm, from
// mac/Sources/App/AudioCapture.swift) and a few more for the checks, run sample by sample through a port of its
// analysis (mac/Sources/App/AudioAnalyzer.swift), stepped on the scene's own frame times. So the checks hear what a
// scene hears in the app, with no microphone and no permission prompt. Loaded by lib/harness.html, and by Node for tests.
(function (g) {
  const RATE = 48000, RING = 8192, N = 2048, BANDS = 64, WAVE = 512, LO = 30, HI = 16000;
  const SPAN = 1536, SEARCH = 1024;

  // ───────────── sources ─────────────

  const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);

  /** A source: `sample(t)` gives [left, right] at t seconds, in order (the noise is one seeded sequence). */
  function source(kind) {
    let noiseState = 0x12345678;
    const noise = () => {
      noiseState = (Math.imul(noiseState, 1664525) + 1013904223) >>> 0;
      return (noiseState >>> 8) / (1 << 24) * 2 - 1;
    };
    // The Demo rhythm (AudioCapture.demoValue), at its 118 bpm with hats on eighths, or `bpm` with hats on `hats` notes.
    const rhythm = (bpm, hats) => (t) => {
      const beatLen = 60 / bpm, beat = t / beatLen;
      const inBeat = (beat % 1) * beatLen;
      const beatIndex = Math.floor(beat) % 4, bar = Math.floor(beat / 4) % 4;
      const roots = [57, 53, 48, 55], thirds = [3, 4, 4, 4];
      const n = noise();
      let l = 0, r = 0;
      const add = (x, pan = 0) => { l += x * (1 - pan); r += x * (1 + pan); };
      add(Math.sin(2 * Math.PI * (50 * inBeat + 2.2 * (1 - Math.exp(-inBeat * 28)))) * Math.exp(-inBeat * 7) * 0.9);
      if (beatIndex === 1 || beatIndex === 3) add(n * Math.exp(-inBeat * 16) * 0.35, 0.35);
      const per = hats / 4; // hats per beat
      const hat = ((beat * per) % 1) * beatLen / per;
      add(n * Math.exp(-hat * 70) * 0.12, Math.floor(beat * per) % 2 === 0 ? -0.6 : -0.25);
      const root = roots[bar];
      add(Math.sin(2 * Math.PI * hz(root - 12) * t) * 0.28);
      const drift = 0.6 * Math.sin((2 * Math.PI * t) / 8);
      for (const [m, pan] of [[root, -0.6], [root + thirds[bar], drift], [root + 7, 0.6]]) add(Math.sin(2 * Math.PI * hz(m + 12) * t) * 0.05, pan);
      return [l * 0.5, r * 0.5];
    };
    // The Test signal (AudioCapture.testValue): 120 bpm, a 110 Hz tone on the left, a 165.25 Hz one on the right.
    const test = (t) => {
      const beatLen = 0.5, inBeat = t % beatLen;
      const pulse = 0.6 + 0.4 * Math.exp(-inBeat * 6);
      const kick = Math.sin(2 * Math.PI * (50 * inBeat + 2.2 * (1 - Math.exp(-inBeat * 28)))) * Math.exp(-inBeat * 7) * 0.5;
      const eighth = t % (beatLen / 2);
      const tick = noise() * Math.exp(-eighth * 70) * 0.1, tickLeft = Math.floor(t / (beatLen / 2)) % 2 === 0;
      const l = (Math.sin(2 * Math.PI * 110 * t) * 0.5 + Math.sin(2 * Math.PI * 330 * t) * 0.12) * pulse + kick + (tickLeft ? tick : 0);
      const phase = (165.25 * t) % 1;
      const r = (4 * Math.abs(phase - 0.5) - 1) * 0.45 * pulse + kick + (tickLeft ? 0 : tick);
      return [l * 0.5, r * 0.5];
    };
    switch (kind) {
      case "test": return test;
      case "samples": return () => [0, 0]; // pushed by the caller (create's push)
      case "demo": return rhythm(118, 8);
      case "fast": return rhythm(180, 16); // Build's beat-safety case: 180 bpm sixteenths
      case "speechlike": return speechlike(noise);
      default: return null; // silence: nothing reaches the analysis, as with the source off
    }
  }

  // Speech-like noise for the beat twin's gate (the SDK has no `say`): noise through a vowel-ish band, its loudness
  // shaped into syllables at an uneven 3 to 6 a second, in phrases with pauses between them, a voice's pitch under it.
  function speechlike(noise) {
    let lp = 0, bp = 0, syl = 0, sylLen = 0.2, phrase = 0, phraseLen = 2.2, pitch = 0;
    return (t) => {
      if (t >= phrase + phraseLen + 0.45) { phrase = t; phraseLen = 1.5 + 2 * (noise() * 0.5 + 0.5); }
      if (t >= syl + sylLen) { syl = t; sylLen = 0.16 + 0.17 * (noise() * 0.5 + 0.5); }
      const speaking = t < phrase + phraseLen;
      const u = (t - syl) / sylLen, env = speaking ? Math.sin(Math.PI * Math.min(1, u)) ** 2 : 0;
      pitch += (2 * Math.PI * (120 + 25 * Math.sin(t * 1.3))) / RATE;
      const n = noise();
      lp += 0.08 * (n - lp); bp += 0.3 * (lp - bp);
      const v = (0.5 * (lp - bp) * 4 + 0.25 * Math.sin(pitch) + 0.1 * Math.sin(2 * pitch)) * env * 0.6;
      return [v, v];
    };
  }

  // ───────────── the music's grid ─────────────────────
  // The twin of GridModel (mac/Sources/Shared/MusicGrid.swift), from the numbers its encode() gives (the saver relay's
  // v2 order): gridValues(model, t) is a pure function of time, equal to GridModel.values(at:) to 1e-6
  // (mac/Tests/MusicGridChecks.swift runs this in a JSContext). Keep web/audio.js's and sdk/lib/audio-sim.js's copies
  // the same. A model here is that array of 46 numbers; gridModel() makes one.
  const GRID_COUNT = 46, PULSE_FALL = 0.15, PULSE_GAP = 1 / 3, PULSE_SLACK = 0.005;
  const GRID_SILENT = Object.freeze({ phase: 0, beatInBar: 0, beatsPerBar: 0, bpm: 0, bars: 0, downbeat: 0, gridBeat: 0, lock: 0 });
  const f32 = Math.fround;
  /** A model's numbers: an exact clock (period s, a bar 1 at t0, meter beats a bar) from `start`, the lock's eases
   *  [{ from, to, start, duration }] (at most three). */
  function gridModel({ period, t0, meter, start = -1e300, locks = [{ from: 1, to: 1, start: -1e300, duration: 0 }] }) {
    const d = [1, start, -1e300, period, t0, meter, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...new Array(14).fill(0)];
    const kept = locks.slice(-3);
    for (let i = 0; i < 3; i++) {
      const e = kept[i];
      d.push(...(e ? [1, f32(e.from), f32(e.to), e.start, e.duration] : [0, 0, 0, 0, 0]));
    }
    return d;
  }
  function gridValues(d, t) {
    if (!Array.isArray(d) && !(d instanceof Float64Array)) return GRID_SILENT;
    if (d.length !== GRID_COUNT || d[0] !== 1 || !Number.isFinite(t)) return GRID_SILENT;
    const clock = (i) => ({ period: d[i], t0: d[i + 1], meter: d[i + 2], barOrigin: d[i + 3], barBase: d[i + 4] });
    const grid = (i) => ({ since: d[i], clock: clock(i + 1), slew: d[i + 6] === 1 ? { from: clock(i + 7), start: d[i + 12], end: d[i + 13] } : null });
    const start = d[1], top = grid(2), earlier = d[16] === 1 ? grid(17) : null;
    const locks = [0, 1, 2].map((i) => 31 + 5 * i).filter((b) => d[b] === 1)
      .map((b) => ({ from: d[b + 1], to: d[b + 2], start: d[b + 3], duration: d[b + 4] }));
    const pos = (c, x) => (x - c.t0) / c.period;
    function position(g, x) {
      if (g === top && earlier && x < top.since) return position(earlier, x);
      const s = g.slew;
      if (!s || x >= s.end) return pos(g.clock, x);
      if (!(x > s.start)) return pos(s.from, x);
      const u = (x - s.start) / (s.end - s.start), w = u * u * (3 - 2 * u);
      return pos(s.from, x) + w * (pos(g.clock, x) - pos(s.from, x));
    }
    function timeOfBeat(g, k) {
      const after = g.clock.t0 + k * g.clock.period, s = g.slew;
      if (!s || after >= s.end) return after;
      const pre = s.from.t0 + k * s.from.period;
      if (pre <= s.start) return pre;
      let lo = s.start, hi = s.end;
      for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (position(g, mid) < k) lo = mid; else hi = mid; }
      return hi;
    }
    function ease(e, x) {
      if (!(e.duration > 0)) return x < e.start ? e.from : e.to;
      const u = f32(Math.max(0, Math.min(1, (x - e.start) / e.duration)));
      const r = f32(f32(f32(f32(e.to - e.from) * u) * u) * f32(3 - 2 * u)); // Float's order, as Swift has it
      return f32(e.from + r);
    }
    function lockValue(x) {
      if (!locks.length) return 0;
      let e = null;
      for (const l of locks) if (l.start <= x) e = l;
      return ease(e ?? { from: locks[0].from, to: locks[0].from, start: locks[0].start, duration: 0 }, x);
    }
    const g = earlier && t < top.since ? earlier : top, c = g.clock;
    const p = position(g, t), k = Math.floor(p), m = c.meter;
    const inBar = (k - c.barOrigin) - m * Math.floor((k - c.barOrigin) / m);
    const rate = (position(g, t + 1e-3) - position(g, t - 1e-3)) / 2e-3;
    const lock = lockValue(t);
    let beatAt = timeOfBeat(g, k), barAt = timeOfBeat(g, k - inBar);
    // At most three pulses a second (GridModel.pulseGap, pulseSlack; mm-8107): above 180 bpm on every second beat.
    const period = g.slew && t < g.slew.end ? Math.min(c.period, g.slew.from.period) : c.period;
    const gap = PULSE_GAP * (1 - PULSE_SLACK);
    if (period < gap) {
      const stride = Math.ceil(gap / period), n = Math.floor((k - c.barOrigin) / m);
      if (m * period < gap) {
        const bs = Math.ceil(gap / (m * period));
        barAt = timeOfBeat(g, c.barOrigin + (n - (n - bs * Math.floor(n / bs))) * m);
        beatAt = barAt;
      } else {
        let j = 0;
        while (j + stride <= inBar && (m - j - stride) * period >= gap) j += stride;
        beatAt = timeOfBeat(g, k - inBar + j);
      }
    }
    const pulse = (at) => (at >= start ? f32(lock * f32(Math.exp(-(t - at) / PULSE_FALL))) : 0);
    return {
      phase: f32(p - k), beatInBar: f32(inBar), beatsPerBar: f32(m), bpm: f32(60 * (Number.isFinite(rate) && rate > 0 ? rate : 1 / c.period)),
      bars: f32(c.barBase + Math.floor((k - c.barOrigin) / m)), downbeat: pulse(barAt), gridBeat: pulse(beatAt), lock,
    };
  }

  /** What a scene hears of the grid and stems (u_grid, u_bars, u_downbeat, u_gridBeat, u_stems, u_lock) at t. */
  function gridFeatures(model, t, out = {}) {
    const v = gridValues(model, t);
    out.grid = [v.phase, v.beatInBar, v.beatsPerBar, v.bpm];
    out.bars = v.bars; out.downbeat = v.downbeat; out.gridBeat = v.gridBeat;
    out.stems = [0, 0, 0, 0];
    out.lock = [v.lock, 0, 0, 0];
    return out;
  }

  // ───────────── the beat twin ─────────────────────
  // Line for line the twin of GridModel's moves and GridFollower (mac/Sources/Shared/MusicGrid.swift) and of BeatTwin
  // (mac/Sources/Shared/BeatTwin.swift): the music's tempo, beat and bar 1 from the analysis's own hops, on the sound's
  // clock. A grid here is an object; gridEncode() gives GridModel.encode()'s numbers, which gridValues() reads. This
  // block is the same in web/audio.js and sdk/lib/audio-sim.js (sdk/test/run.mjs holds them to it), and
  // mac/Tests/AudioChecks.swift holds audio-sim.js's to the Swift's numbers on the same samples.
  const rnd = (x) => Math.sign(x) * Math.round(Math.abs(x)); // Swift's rounded(): halves away from 0
  const clamp01 = (x) => Math.max(0, Math.min(1, x));
  const big = (x) => (Number.isFinite(x) ? x : x < 0 ? -1e300 : 1e300);
  const clockPos = (c, t) => (t - c.t0) / c.period;
  function gridParams(period, t0, meter) {
    return { period: Number.isFinite(period) ? Math.min(2, Math.max(0.15, period)) : 0.5, t0: Number.isFinite(t0) ? t0 : 0, meter: Math.min(12, Math.max(2, meter)) };
  }
  function makeGrid(p, at, lock = 1, rise = 2) {
    const clock = { period: p.period, t0: p.t0, meter: p.meter, barOrigin: 0, barBase: 0 };
    clock.barBase = -Math.floor(Math.floor(clockPos(clock, at)) / p.meter);
    return { clock, since: at, start: at, slewFrom: null, slewStart: 0, slewEnd: 0, earlier: null, locks: [{ from: 0, to: f32(clamp01(lock)), start: at, duration: rise }] };
  }
  function easeAt(e, t) {
    if (!(e.duration > 0)) return t < e.start ? e.from : e.to;
    const u = f32(clamp01((t - e.start) / e.duration));
    return f32(e.from + f32(f32(f32(f32(e.to - e.from) * u) * u) * f32(3 - 2 * u)));
  }
  function lockValue(m, t) {
    if (!m.locks.length) return 0;
    let e = null;
    for (const l of m.locks) if (l.start <= t) e = l;
    return easeAt(e ?? { from: m.locks[0].from, to: m.locks[0].from, start: m.locks[0].start, duration: 0 }, t);
  }
  function addLock(m, e) {
    m.locks = m.locks.filter((l) => !(l.start > e.start)).concat([e]);
    if (m.locks.length > 3) m.locks = m.locks.slice(m.locks.length - 3);
  }
  function setLock(m, target, at, over) { addLock(m, { from: lockValue(m, at), to: f32(clamp01(target)), start: at, duration: Math.max(0, over) }); }
  function position(m, t) {
    if (m.earlier && t < m.since) return position(m.earlier, t);
    const f = m.slewFrom;
    if (!f || t >= m.slewEnd) return clockPos(m.clock, t);
    if (!(t > m.slewStart)) return clockPos(f, t);
    const x = (t - m.slewStart) / (m.slewEnd - m.slewStart), w = x * x * (3 - 2 * x);
    return clockPos(f, t) + w * (clockPos(m.clock, t) - clockPos(f, t));
  }
  function gridEncode(m) {
    const c = (k) => (k ? [k.period, big(k.t0), k.meter, k.barOrigin, k.barBase] : [0, 0, 0, 0, 0]);
    const g = (x) => [big(x.since), ...c(x.clock), x.slewFrom ? 1 : 0, ...c(x.slewFrom), big(x.slewStart), big(x.slewEnd)];
    const out = [1, big(m.start), ...g(m), ...(m.earlier ? [1, ...g(m.earlier)] : new Array(15).fill(0))];
    for (let i = 0; i < 3; i++) {
      const e = m.locks[i];
      out.push(...(e ? [1, e.from, e.to, big(e.start), e.duration] : [0, 0, 0, 0, 0]));
    }
    return out;
  }
  const gridAt = (m, t) => gridValues(gridEncode(m), t);
  function slew(m, p, at) {
    if (p.meter !== m.clock.meter) return relock(m, p, at);
    if (!(at >= m.since) || (m.slewFrom && !(at >= m.slewEnd))) return;
    const from = m.clock, e = at + from.period;
    const n = rnd(clockPos(from, e) - (e - p.t0) / p.period);
    m.slewFrom = from; m.slewStart = at; m.slewEnd = e;
    m.clock = { ...from, period: p.period, t0: p.t0 - n * p.period };
  }
  function relock(m, p, at, fall = 0.5, rise = 2, lock = 1) {
    const low = Math.max(at + Math.max(0, fall), m.since);
    const shown = gridAt(m, low).bars;
    const next = { period: p.period, t0: p.t0, meter: p.meter, barOrigin: 0, barBase: 0 };
    next.barBase = shown - Math.floor(Math.floor(clockPos(next, low)) / p.meter);
    m.earlier = { ...m, earlier: null };
    m.slewFrom = null; m.clock = next; m.since = low;
    const now = lockValue(m, at);
    addLock(m, { from: now, to: 0, start: at, duration: Math.max(0, fall) });
    addLock(m, { from: 0, to: f32(clamp01(lock)), start: low, duration: rise });
  }
  /** The grid `d` seconds later (a grid on the sound's clock put on the host's). */
  function gridShifted(m, d) {
    if (!m || d === 0 || !Number.isFinite(d)) return m;
    return {
      ...m, clock: { ...m.clock, t0: m.clock.t0 + d }, since: m.since + d, start: m.start + d,
      slewFrom: m.slewFrom && { ...m.slewFrom, t0: m.slewFrom.t0 + d }, slewStart: m.slewFrom ? m.slewStart + d : m.slewStart, slewEnd: m.slewFrom ? m.slewEnd + d : m.slewEnd,
      earlier: m.earlier && gridShifted(m.earlier, d), locks: m.locks.map((l) => ({ ...l, start: l.start + d })),
    };
  }

  const FOLLOW = Object.freeze({ agreePeriod: 0.02, agreePhase: 0.06, follow: 0.5, deadPeriod: 0.001, deadPhase: 0.002, rise: 0.25, step: 0.5, fall: 1, disagreeLimit: 2, octaveWait: 3, barWait: 3 });
  function gridFollower(c = FOLLOW) { return { c, model: null, disagreements: 0, octaveRun: 0, barRun: 0, octavePeriod: 0, barShift: 0 }; }
  function followerRead(F, p, t, trusted) {
    const c = F.c;
    if (!F.model) {
      F.model = makeGrid(p, t, 0, 0);
      if (trusted) setLock(F.model, c.rise, t, c.step);
      return;
    }
    const m = F.model, period = m.clock.period, ratio = p.period / period;
    const mine = (t - p.t0) / p.period;
    let e = (mine - position(m, t)) % 1;
    if (e > 0.5) e -= 1; else if (e < -0.5) e += 1;
    const lockNow = lockValue(m, t);
    const fallen = trusted ? Math.max(0, f32(lockNow - c.rise)) : 0;
    if (Math.abs(ratio - 2) < 0.06 || Math.abs(ratio - 0.5) < 0.03) {
      F.octaveRun = F.octavePeriod > 0 && Math.abs(p.period / F.octavePeriod - 1) < 0.03 ? F.octaveRun + 1 : 1;
      F.octavePeriod = p.period;
      F.disagreements = 0; F.barRun = 0;
      if (F.octaveRun >= c.octaveWait) {
        relock(m, p, t, 0.25, c.step, trusted ? Math.min(lockNow, c.rise) : 0);
        F.octaveRun = 0;
      } else setLock(m, fallen, t, trusted ? c.step : c.fall);
    } else if (Math.abs(ratio - 1) < c.agreePeriod && Math.abs(e * period) < c.agreePhase) {
      F.octaveRun = 0; F.disagreements = 0;
      const n = rnd(mine);
      const readingBar = n - p.meter * Math.floor(n / p.meter);
      const gridBar = gridAt(m, p.t0 + n * p.period + (e + 0.3) * period).beatInBar;
      const shift = (((gridBar - readingBar) % p.meter) + p.meter) % p.meter;
      if (shift !== 0) { F.barRun = shift === F.barShift ? F.barRun + 1 : 1; F.barShift = shift; } else F.barRun = 0;
      if (F.barRun >= c.barWait || p.meter !== m.clock.meter) {
        relock(m, p, t, 0.25, c.step, trusted ? lockNow : 0);
        F.barRun = 0;
      } else {
        if (Math.abs(ratio - 1) >= c.deadPeriod || Math.abs(e * period) >= c.deadPhase) {
          slew(m, gridParams(period + c.follow * (p.period - period), p.t0 + (1 - c.follow) * e * p.period, p.meter), t);
        }
        setLock(m, trusted ? Math.min(1, f32(lockNow + c.rise)) : 0, t, trusted ? c.step : c.fall);
      }
    } else {
      F.octaveRun = 0; F.barRun = 0;
      F.disagreements++;
      if (F.disagreements >= c.disagreeLimit) {
        relock(m, p, t, 0.5, 0, 0);
        if (trusted) setLock(m, c.rise, m.since, c.step);
        F.disagreements = 0;
      } else setLock(m, fallen, t, trusted ? c.step : c.fall);
    }
  }
  function followerLose(F, t) {
    if (!F.model) return;
    F.disagreements = 0; F.octaveRun = 0; F.barRun = 0;
    if (!(lockValue(F.model, t) > 0 || lockValue(F.model, t + 10) > 0)) return;
    setLock(F.model, 0, t, F.c.fall);
  }

  const TWIN = Object.freeze({
    ringSeconds: 8, lineSeconds: 8, phaseSeconds: 4, everySeconds: 0.5, firstSeconds: 2.5, minBPM: 60, maxBPM: 200, priorBPM: 120, priorOctaves: 1,
    onsetDelay: 0.035, gatePeriodicity: 0.2, gateFloor: 0.15, gateLowShare: 0.55, gateStrong: 0.4, barSure: 0.3, ternary: 0.8, halfKick: 0.8, kickFloor: 0.3, broadWeight: 0.5, coarse: 16,
  });
  /** BeatTwin(hop:): hop(lowFlux, broad, bands, audible, t) once a hop, newRun(t), silence(t); .follower.model the grid. */
  function beatTwin(hop) {
    const size = Math.round(TWIN.ringSeconds / hop), every = Math.max(1, Math.round(TWIN.everySeconds / hop));
    const first = Math.round(TWIN.firstSeconds / hop), lagMin = Math.floor(60 / TWIN.maxBPM / hop), lagMax = Math.ceil(60 / TWIN.minBPM / hop);
    const onset = new Float64Array(size), low = new Float64Array(size), spectra = new Float64Array(size * TWIN.coarse);
    const x = new Float64Array(size), y = new Float64Array(size), ac = new Float64Array(size), acLow = new Float64Array(size);
    const T = { hop, size, hops: 0, follower: gridFollower(), reading: null };
    let head = 0, quiet = 0, heard = null, beats = [], recent = [];

    const prior = (lag) => { const o = Math.log2(60 / (lag * hop) / TWIN.priorBPM) / TWIN.priorOctaves; return Math.exp(-0.5 * o * o); };
    function near(a, c, w, maxLag) {
      const r = rnd(c);
      let best = -Infinity;
      for (let j = Math.max(lagMin - 1, r - w); j <= Math.min(maxLag, r + w); j++) if (j >= 1) best = Math.max(best, a[j]);
      return Number.isFinite(best) ? best : 0;
    }
    function strength(a, back, n) {
      const i = Math.floor(back), u = back - i;
      const v = (k) => (k < 0 || k >= n ? 0 : a[(head - 1 - k + 2 * size) % size]);
      return v(i) * (1 - u) + v(i + 1) * u;
    }
    function fitted() {
      const m = beats.length;
      let sn = 0, st = 0;
      for (const b of beats) { sn += b.n; st += b.t; }
      const mn = sn / m, mt = st / m;
      let snn = 0, snt = 0;
      for (const b of beats) { snn += (b.n - mn) * (b.n - mn); snt += (b.n - mn) * (b.t - mt); }
      const period = snn > 0 ? snt / snn : 0.5;
      return { period, at: mt - mn * period };
    }
    function estimate(t) {
      if (quiet >= every) { T.reading = null; beats = []; recent = []; followerLose(T.follower, t); return; }
      const n = Math.min(T.hops, size);
      if (n < first) return;
      let mx = 0, my = 0;
      for (let i = 0; i < n; i++) {
        const k = (head - n + i + 2 * size) % size;
        x[i] = onset[k]; y[i] = low[k];
        mx += x[i]; my += y[i];
      }
      mx /= n; my /= n;
      let ex = 0, ey = 0, sumLow = 0, sumAll = 0;
      for (let i = 0; i < n; i++) {
        sumLow += y[i]; sumAll += x[i];
        x[i] -= mx; y[i] -= my;
        ex += x[i] * x[i]; ey += y[i] * y[i];
      }
      if (!(ex > 1e-12)) { T.reading = null; followerLose(T.follower, t); return; }
      const maxLag = Math.min(4 * lagMax + 1, n - 2);
      for (let lag = Math.max(1, lagMin - 1); lag <= maxLag; lag++) {
        let dx = 0, dy = 0;
        for (let i = 0; i < n - lag; i++) { dx += x[i + lag] * x[i]; dy += y[i + lag] * y[i]; }
        ac[lag] = dx / (n - lag) / (ex / n);
        acLow[lag] = ey > 1e-12 ? dy / (n - lag) / (ey / n) : 0;
      }
      function score(lag) {
        let cx = 0, cy = 0, w = 0;
        for (let k = 1; k <= 4; k++) {
          if (!(k * lag + 1 <= maxLag)) continue;
          const q = 1 / k, c = k * lag, r = k > 1 ? 1 : 0;
          cx += q * Math.max(0, near(ac, c, r, maxLag));
          cy += q * Math.max(0, near(acLow, c, r, maxLag));
          w += q;
        }
        return w > 0 ? ((cx + cy) / w) * prior(lag) : 0;
      }
      let best = lagMin, bestScore = -Infinity;
      for (let lag = lagMin; lag <= Math.min(lagMax, maxLag - 1); lag++) {
        const s = score(lag);
        if (s > bestScore) { bestScore = s; best = lag; }
      }
      const third = rnd((best * 2) / 3);
      if (third >= lagMin && score(third) >= TWIN.ternary * bestScore) best = third;
      const half = rnd(best / 2);
      if (half >= lagMin && acLow[best] >= TWIN.kickFloor && near(acLow, best / 2, 1, maxLag) >= TWIN.halfKick * acLow[best]) best = half;
      let lag = best;
      for (let k = 4; k >= 1; k--) {
        if (!(k * best + 2 <= maxLag)) continue;
        let j = k * best;
        for (let d = -1; d <= 1; d++) if (ac[k * best + d] + acLow[k * best + d] > ac[j] + acLow[j]) j = k * best + d;
        const a = ac[j - 1] + acLow[j - 1], b = ac[j] + acLow[j], c = ac[j + 1] + acLow[j + 1];
        const den = a - 2 * b + c;
        if (den < 0) { lag = (j + Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / den))) / k; break; }
      }
      const periodicity = Math.max(0, ac[best]);
      const lowShare = sumAll > 0 ? sumLow / sumAll : 0;

      const span = Math.min(n, TWIN.phaseSeconds / hop), phases = Math.ceil(lag);
      const comb = (ph) => { let s = 0; for (let b = ph; b < span - 1; b += lag) s += strength(onset, b, n); return s; };
      let bestPhase = 0, bestComb = -Infinity;
      const combs = new Float64Array(phases);
      for (let ph = 0; ph < phases; ph++) {
        combs[ph] = comb(ph);
        if (combs[ph] > bestComb) { bestComb = combs[ph]; bestPhase = ph; }
      }
      let phase = bestPhase;
      const a = combs[(bestPhase - 1 + phases) % phases], c = combs[(bestPhase + 1) % phases];
      const den = a - 2 * bestComb + c;
      if (den < 0) phase += Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / den));
      let period = lag * hop;
      let beat = t - phase * hop - TWIN.onsetDelay;

      const lastBeat = beats[beats.length - 1];
      if (lastBeat) {
        const p0 = beats.length >= 3 ? fitted().period : period;
        const k = rnd((beat - lastBeat.t) / p0), off = beat - (lastBeat.t + k * p0);
        if (k >= 1 && Math.abs(period / p0 - 1) < 0.03 && Math.abs(off) < 0.04) beats.push({ n: lastBeat.n + k, t: beat });
        else beats = [{ n: 0, t: beat }];
      } else beats = [{ n: 0, t: beat }];
      while (beats.length && beats[beats.length - 1].t - beats[0].t > TWIN.lineSeconds) beats.shift();
      if (beats.length >= 3 && beats[beats.length - 1].t - beats[0].t >= 1.5) {
        const line = fitted();
        period = line.period;
        beat = line.at + beats[beats.length - 1].n * line.period;
      }

      const slot = [0, 0, 0, 0];
      const perHop = period / hop, back0 = (t - beat) / hop;
      let prev = new Float64Array(TWIN.coarse), cur = new Float64Array(TWIN.coarse);
      function spectrum(k, out) {
        const from = back0 + k * perHop, to = from - perHop;
        const hi = Math.floor(from), lo = Math.ceil(Math.max(0, to));
        if (!(hi < n && lo <= hi && to >= 0)) return false;
        out.fill(0);
        for (let h = lo; h <= hi; h++) {
          const i = (head - 1 - h + 2 * size) % size;
          for (let q = 0; q < TWIN.coarse; q++) out[q] += spectra[i * TWIN.coarse + q];
        }
        const m = hi - lo + 1;
        for (let q = 0; q < TWIN.coarse; q++) out[q] /= m;
        return true;
      }
      let k = 1, held = spectrum(1, cur);
      while (held && k < 64) {
        held = spectrum(k + 1, prev);
        if (!held) break;
        let d = 0;
        for (let q = 0; q < TWIN.coarse; q++) d += Math.abs(cur[q] - prev[q]);
        slot[k % 4] += d;
        const keep = cur; cur = prev; prev = keep;
        k++;
      }
      const order = [0, 1, 2, 3].sort((i, j) => slot[j] - slot[i] || i - j);
      const confidence = slot[order[0]] > 0 ? (slot[order[0]] - slot[order[1]]) / slot[order[0]] : 0;
      let down = order[0];
      if (confidence < TWIN.barSure || n < size) {
        const m = T.follower.model;
        if (m && (lockValue(m, t) >= 0.5 || heard === null)) down = gridAt(m, beat + 0.3 * period).beatInBar;
        else if (heard !== null) { const q = rnd((beat - heard) / period); down = q - 4 * Math.floor(q / 4); }
      }
      const t0 = beat - down * period;
      recent.push(periodicity);
      if (recent.length > 4) recent.shift();
      const mean = recent.reduce((s, v) => s + v, 0) / 4;
      const trusted = mean >= TWIN.gatePeriodicity && periodicity >= TWIN.gateFloor && (lowShare >= TWIN.gateLowShare || mean >= TWIN.gateStrong);
      T.reading = { period, beat, t0, periodicity, lowShare, barConfidence: confidence, trusted };
      followerRead(T.follower, gridParams(period, t0, 4), t, trusted);
    }
    T.hop = function (lowFlux, broad, bands, audible, t) {
      onset[head] = audible ? lowFlux + TWIN.broadWeight * broad : 0;
      low[head] = audible ? lowFlux : 0;
      const per = Math.max(1, Math.floor(bands.length / TWIN.coarse));
      for (let c = 0; c < TWIN.coarse; c++) {
        let v = 0;
        for (let b = c * per; b < Math.min(bands.length, (c + 1) * per); b++) v += bands[b];
        spectra[head * TWIN.coarse + c] = audible ? v / per : 0;
      }
      head = (head + 1) % size;
      T.hops++;
      if (audible) quiet = 0; else quiet++;
      if (heard === null && lowFlux + TWIN.broadWeight * broad > 0.05) heard = t - TWIN.onsetDelay;
      if (T.hops % every === 0) estimate(t);
    };
    T.newRun = function (t) {
      onset.fill(0); low.fill(0); spectra.fill(0);
      head = 0; T.hops = 0; quiet = 0; heard = null; beats = []; recent = []; T.reading = null;
      followerLose(T.follower, t);
    };
    T.silence = (t) => followerLose(T.follower, t);
    return T;
  }
  // ───────────── end of the beat twin ─────────────

  // ───────────── the analysis (AudioAnalyzer.swift) ─────────────

  // A 2048-point FFT, radix 2, in place on re/im.
  const rev = new Uint16Array(N), cosT = new Float64Array(N / 2), sinT = new Float64Array(N / 2);
  for (let i = 0, bits = Math.log2(N); i < N; i++) { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); rev[i] = r; }
  for (let i = 0; i < N / 2; i++) { cosT[i] = Math.cos((2 * Math.PI * i) / N); sinT[i] = -Math.sin((2 * Math.PI * i) / N); }
  function fft(re, im) {
    for (let i = 0; i < N; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let size = 2; size <= N; size <<= 1) {
      const half = size >> 1, step = N / size;
      for (let s = 0; s < N; s += size) for (let k = 0; k < half; k++) {
        const c = cosT[k * step], sn = sinT[k * step], a = s + k, b = a + half;
        const tr = re[b] * c - im[b] * sn, ti = re[b] * sn + im[b] * c;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
      }
    }
  }
  const hann = Float64Array.from({ length: N }, (_, n) => 0.5 * (1 - Math.cos((2 * Math.PI * n) / N)));
  const edges = Array.from({ length: BANDS + 1 }, (_, i) => LO * Math.pow(HI / LO, i / BANDS));
  const CENTRES = Array.from({ length: BANDS }, (_, b) => Math.sqrt(edges[b] * edges[b + 1])), BIN_HZ = RATE / N;
  // The beat grid (AudioAnalyzer.onsetHop, onsetLag): a hop of 1/120 s, compared with the levels 2 hops before, in the
  // bands under 200 Hz.
  const HOP = Math.max(1, Math.round(RATE / 120)), LAG = 2;
  const LOW_BANDS = CENTRES.map((c, b) => (c < 200 ? b : -1)).filter((b) => b >= 0);
  const FIFTHS = Array.from({ length: 12 }, (_, k) => { const a = (2 * Math.PI * ((k * 7) % 12)) / 12; return [Math.cos(a), Math.sin(a)]; });
  const ease = (v, x, dt, up, down) => v + (x - v) * (1 - Math.exp(-dt / (x > v ? up : down)));

  function points(t, s, peak, out) {
    for (let i = 0; i < WAVE; i++) {
      const a = s + Math.floor((i * SPAN) / WAVE), b = Math.max(a + 1, s + Math.floor(((i + 1) * SPAN) / WAVE));
      let acc = 0;
      for (let j = a; j < b; j++) acc += t[j];
      out[i] = Math.max(-1, Math.min(1, acc / (b - a) / peak));
    }
  }
  function trigger(t, end, peak, previous) {
    const latest = end - SPAN, earliest = Math.max(1, latest - SEARCH), hyst = 0.05 * peak;
    let prevEnergy = 0;
    for (let k = 0; k < WAVE; k++) prevEnergy += previous[k] * previous[k];
    let best = latest, bestScore = -Infinity, armed = false;
    for (let i = earliest; i <= latest; i++) {
      if (t[i - 1] < -hyst) armed = true;
      if (!armed || !(t[i - 1] < 0 && t[i] >= 0)) continue;
      armed = false;
      let score = ((i - earliest) / Math.max(1, SEARCH)) * 0.3;
      if (prevEnergy > 1e-3) {
        let dot = 0, e = 0;
        for (let k = 0; k < WAVE; k += 8) { const v = t[i + Math.floor((k * SPAN) / WAVE)] / peak; dot += v * previous[k]; e += v * v; }
        score += dot / Math.max(1e-4, Math.sqrt((e * prevEnergy) / 8));
      }
      if (score > bestScore) { bestScore = score; best = i; }
    }
    return best;
  }

  /**
   * A run of music for one check: `kind` (silence, test, demo, fast, speechlike, or samples: what `push` gives), `gain` (1 as the app's sources play; louder
   * clips at full scale like a real signal), `channel` (both, or its mono mix on the left or the right only, so the two
   * differ only in side), `startAt` (silence before that many seconds, then the source from its start: a step) and
   * `stopAt` (the source also plays from 0 until then: a step after a short rest, as after a break in a song, so the
   * app's "music is playing" ease is already up), and `gapAt` with `gapFor` (no sound reaches it for that many seconds
   * from then while it plays on, as when the app stops listening and starts again; from half a second, a new run of
   * sound, AudioAnalyzer.runStart). `features(dt)` moves on dt seconds and returns what a scene hears this frame, the
   * same fields as AudioFeatures.swift. With `samples`, `push(mono, left, right)` hands it a chunk at the time it has
   * reached, as an audio thread does AudioAnalyzer (a gap of half a second between chunks starts a new run), and
   * `twin()` gives the beat twin (its reading, and its grid on the sound's clock as gridEncode's numbers).
   */
  function create({ kind = "silence", gain = 1, channel = "both", startAt = 0, stopAt = 0, gapAt = 0, gapFor = 0 } = {}) {
    const src = source(kind);
    const ring = new Float32Array(RING), ringL = new Float32Array(RING), ringR = new Float32Array(RING);
    // `written` counts the samples that reached it, `sound` the sound's own samples (more by those a gap left out).
    let pos = 0, written = 0, sound = 0, now = 0, last = 0, lastBeat = -1;
    const gap0 = Math.floor(gapAt * RATE), gap1 = gap0 + Math.round(gapFor * RATE);
    // The beat twin (AudioAnalyzer.twin), on the sound's own clock (a hop's end sample over the rate), and how far the
    // frames' clock runs ahead of it (eased, as the app's).
    let twin = null, twinOffset = null, twinBase = 0, twinStopped = false; // AudioAnalyzer.twinBase, twinStopped
    const pushed = kind === "samples";
    let lastPush = -Infinity;
    const f = {
      grid: [0, 0, 0, 0], bars: 0, downbeat: 0, gridBeat: 0, stems: [0, 0, 0, 0], lock: [0, 0, 0, 0],
      level: 0, bass: 0, mid: 0, treble: 0, beat: 0, beats: 0, centroid: 0, audio: 0, tone: [1, 0],
      spectrum: new Float32Array(BANDS), wave: new Float32Array(WAVE), waveL: new Float32Array(WAVE), waveR: new Float32Array(WAVE),
      wavePrev: new Float32Array(WAVE), waveLPrev: new Float32Array(WAVE), waveRPrev: new Float32Array(WAVE), chroma: new Float32Array(12),
    };
    const bandsSmooth = new Float32Array(BANDS);
    let peak = 1e-4, levelPeak = 1e-3, wavePeak = 0.05, fluxMean = 0;
    // Beats are looked for on a grid of the sound's own time (AudioAnalyzer.onsetHop, onsetLag): the sample the last hop
    // ended at (-1 before the first), the low bands' levels at the last LAG + 1 hops, oldest first, their own peak, and
    // "music is playing" for beats (AudioAnalyzer.onsetAudio: f.audio's ease, stepped on the grid from each hop's sound).
    let onsetEnd = -1, onsetLevels = [], onsetLogs = [], onsetPeak = 1e-4, onsetAudio = 0, onsetRun = -1;
    // The sample the run of sound begins at (AudioAnalyzer.runStart): where samples first reach it, or where they reach
    // it again after a gap of half a second or more; and that gap, in seconds (endless before the first).
    let runStart = stopAt > 0 || pushed ? 0 : Math.max(0, Math.floor((startAt - 0.5) * RATE)), runGap = Infinity;
    const re = new Float64Array(N), im = new Float64Array(N), mags = new Float64Array(N / 2), hopMags = new Float64Array(N / 2);
    const raw = new Float64Array(BANDS), hopBands = new Float64Array(BANDS);

    // The magnitude spectrum of the N samples of `t` ending at `e`, Hann windowed, scaled as vDSP's real FFT then 1/n.
    function magnitudes(t, e, out) {
      for (let i = 0; i < N; i++) { re[i] = t[e - N + i] * hann[i]; im[i] = 0; }
      fft(re, im);
      for (let k = 0; k < N / 2; k++) out[k] = (2 * Math.hypot(re[k], im[k])) / N;
    }
    // Each band's level in `m`: the mean of its bins, tilted up 3 dB per octave above 200 Hz. Returns the largest.
    function bandLevels(m, out) {
      let max = 0;
      for (let b = 0; b < BANDS; b++) {
        const i0 = Math.floor(edges[b] / BIN_HZ), i1 = Math.min(Math.max(i0 + 1, Math.ceil(edges[b + 1] / BIN_HZ)), N / 2);
        let acc = 0;
        for (let i = i0; i < i1; i++) acc += m[i];
        out[b] = (acc / Math.max(1, i1 - i0)) * Math.sqrt(Math.max(1, CENTRES[b] / 200));
        max = Math.max(max, out[b]);
      }
      return max;
    }
    const all = new Float32Array(RING), allL = new Float32Array(RING), allR = new Float32Array(RING);
    const clip = (x) => Math.max(-1, Math.min(1, x));

    function push(until) {
      if (pushed) return;
      const target = Math.floor(until * RATE);
      for (; sound < target; sound++) {
        if (sound >= gap0 && sound < gap1) continue; // nothing reaches it
        if (sound === gap1 && gapFor >= 0.5) { runStart = written; runGap = gapFor; }
        const t = sound / RATE;
        let l = 0, r = 0;
        if (t >= startAt || t < stopAt) {
          [l, r] = src(t >= startAt ? t - startAt : t);
          l = clip(l * gain); r = clip(r * gain);
          if (channel !== "both") { const m = (l + r) / 2; [l, r] = channel === "left" ? [m, 0] : [0, m]; } // the same sound, on one side
        }
        ring[pos] = (l + r) / 2; ringL[pos] = l; ringR[pos] = r;
        pos = (pos + 1) % RING;
        written++;
      }
    }

    function features(dtIn) {
      now += Math.max(0, dtIn);
      // Like the app, which analyses once a frame for every view: under 4 ms since the last look, the same features.
      if (last !== 0 && now - last < 0.004) return f;
      const dt = last === 0 ? 0 : Math.min(0.25, Math.max(1e-3, now - last));
      last = now;
      // Samples (zeros before the step) reach it, as from a live source; half a second into a gap, the app stops counting
      // it live (AudioAnalyzer: no chunk for 0.5 s), until samples reach it again.
      const live = pushed ? now - lastPush < 0.5
        : !!src && (stopAt > 0 || now >= startAt - 0.5) && !(gapFor >= 0.5 && now >= gapAt + 0.5 && now < gapAt + gapFor);
      if (src) push(now);
      if (!live) {
        if (onsetEnd >= 0 && twin && twinOffset !== null) twin.silence(now - twinOffset);
        twinStopped = true;
        gridFeatures(twin?.follower.model && twinOffset !== null ? gridEncode(gridShifted(twin.follower.model, twinOffset)) : null, now, f);
        onsetEnd = -1; onsetLevels = []; onsetLogs = [];
        f.audio = ease(f.audio, 0, dt, 0.5, 0.5);
        for (const k of ["level", "bass", "mid", "treble", "centroid"]) f[k] = ease(f[k], 0, dt, 0.1, 0.4);
        for (let i = 0; i < BANDS; i++) bandsSmooth[i] = ease(bandsSmooth[i], 0, dt, 0.05, 0.3);
        f.spectrum = bandsSmooth;
        for (const a of [f.wave, f.waveL, f.waveR, f.wavePrev, f.waveLPrev, f.waveRPrev]) a.fill(0);
        f.beat = lastBeat < 0 ? 0 : Math.exp(-(now - lastBeat) / 0.15);
        return f;
      }
      for (let i = 0; i < RING; i++) { const k = (pos + i) % RING; all[i] = ring[k]; allL[i] = ringL[k]; allR[i] = ringR[k]; }
      const end = RING;

      // Loudness and the waveform.
      let sum = 0, peakAbs = 0;
      for (let i = end - N; i < end; i++) { sum += all[i] * all[i]; peakAbs = Math.max(peakAbs, Math.abs(all[i])); }
      const rms = Math.sqrt(sum / N);
      levelPeak = Math.max(rms, levelPeak * Math.exp(-dt / 8), 1e-3);
      f.level = ease(f.level, Math.min(1, rms / levelPeak), dt, 0.03, 0.25);
      f.audio = ease(f.audio, rms > 0.003 ? 1 : 0, dt, 0.3, 1.5);
      wavePeak = Math.max(peakAbs, wavePeak * Math.exp(-dt / 4), 0.05);
      f.wavePrev.set(f.wave); f.waveLPrev.set(f.waveL); f.waveRPrev.set(f.waveR);
      const start = trigger(all, end, wavePeak, f.wave);
      points(all, start, wavePeak, f.wave);
      points(allL, start, wavePeak, f.waveL);
      points(allR, start, wavePeak, f.waveR);

      // Magnitude spectrum, and the bands leveled against a slowly falling peak.
      magnitudes(all, end, mags);
      const binHz = BIN_HZ;
      peak = Math.max(bandLevels(mags, raw), peak * Math.exp(-dt / 8), 1e-4);
      let num = 0, den = 0, bass = 0, mid = 0, treble = 0, nb = 0, nm = 0, nt = 0;
      for (let b = 0; b < BANDS; b++) {
        const x = Math.min(1, Math.sqrt(raw[b] / peak));
        bandsSmooth[b] = ease(bandsSmooth[b], x, dt, 0.03, 0.25);
        const c = CENTRES[b];
        num += c * raw[b]; den += raw[b];
        if (c < 150) { bass += bandsSmooth[b]; nb++; } else if (c < 2000) { mid += bandsSmooth[b]; nm++; } else { treble += bandsSmooth[b]; nt++; }
      }
      f.spectrum = bandsSmooth;
      f.bass = bass / Math.max(1, nb); f.mid = mid / Math.max(1, nm); f.treble = treble / Math.max(1, nt);
      const cen = den > 0 ? Math.log2(Math.max(LO, num / den) / LO) / Math.log2(HI / LO) : 0;
      f.centroid = ease(f.centroid, Math.max(0, Math.min(1, cen)), dt, 0.3, 0.3);

      // Beats: a jump in low-frequency energy well above its recent average, at most three a second (a third of a second
      // apart, to within half a hop: mm-8107), looked for every 1/120 s of the sound against the sound 1/60 s before, up to the sound this frame shows, so the beats found are
      // the same at any frame rate. Samples here arrive exactly up to the frame's time, so the app's `behind` is 0.
      const shown = written;
      // The first time, a new run of sound, or so far behind that the ring no longer holds the next hop's window: start
      // again on whole hops, a first look or a new run from the run's start while the ring still holds it, so its first
      // hops don't depend on the frame rate. Over the gap before a new run the beat gate fades as f.audio does.
      const fresh = onsetEnd < 0 || onsetRun !== runStart, begun = onsetRun !== runStart || twinStopped;
      if (fresh || shown - (onsetEnd + HOP) > RING - N) {
        const from = runStart - (runStart % HOP) - HOP;
        if (onsetRun !== runStart) { onsetAudio *= Math.exp(-Math.max(0, runGap - 0.5) / 0.5); onsetRun = runStart; }
        onsetEnd = fresh && from >= shown - HOP - (RING - N) ? from : shown - (shown % HOP) - HOP;
        onsetLevels = []; onsetLogs = [];
        if (begun && twinOffset !== null) twinBase = now - (shown - onsetEnd) / RATE - twinOffset - onsetEnd / RATE;
        twinStopped = false;
        if (!twin) twin = beatTwin(HOP / RATE); else twin.newRun(onsetEnd / RATE + twinBase);
      }
      while (onsetEnd + HOP <= shown) {
        onsetEnd += HOP;
        const e = end - (shown - onsetEnd);
        let sq = 0;
        for (let i = e - N; i < e; i++) sq += all[i] * all[i];
        onsetAudio = ease(onsetAudio, Math.sqrt(sq / N) > 0.003 ? 1 : 0, HOP / RATE, 0.3, 1.5);
        magnitudes(all, e, hopMags);
        onsetPeak = Math.max(bandLevels(hopMags, hopBands), onsetPeak * Math.exp(-HOP / RATE / 8), 1e-4);
        const levels = LOW_BANDS.map((b) => Math.min(1, Math.sqrt(hopBands[b] / onsetPeak)));
        const logs = Array.from(hopBands, (v) => Math.log10(1 + 1000 * Math.min(1, v / onsetPeak)) / 3);
        onsetLevels.push(levels);
        onsetLogs.push(logs);
        if (onsetLevels.length > LAG + 1) { onsetLevels.shift(); onsetLogs.shift(); }
        if (onsetLevels.length <= LAG) continue;
        let flux = 0, broad = 0;
        for (let j = 0; j < levels.length; j++) flux += Math.max(0, levels[j] - onsetLevels[0][j]);
        for (let j = 0; j < BANDS; j++) broad += Math.max(0, logs[j] - onsetLogs[0][j]);
        twin.hop(flux, (broad * LOW_BANDS.length) / BANDS, logs, onsetAudio > 0.5, onsetEnd / RATE + twinBase);
        const at = now - (shown - onsetEnd) / RATE; // a beat counts from its hop's time
        if (flux > fluxMean * 1.6 + 0.04 && at - lastBeat > 1 / 3 - HOP / RATE / 2 && onsetAudio > 0.5) { lastBeat = at; f.beats++; }
        fluxMean = ease(fluxMean, flux, HOP / RATE, 1, 1);
      }
      f.beat = lastBeat < 0 ? 0 : Math.exp(-(now - lastBeat) / 0.15);
      // The twin's grid on the frames' clock: the sound shown now is `shown` samples in.
      const offset = now - shown / RATE - twinBase;
      twinOffset = twinOffset !== null && Math.abs(offset - twinOffset) < 0.1 ? twinOffset + (offset - twinOffset) * (1 - Math.exp(-dt / 2)) : offset;
      gridFeatures(twin?.follower.model ? gridEncode(gridShifted(twin.follower.model, twinOffset)) : null, now, f);

      // Pitch classes and the tonal center.
      const pc = new Float64Array(12);
      for (let i = Math.ceil(55 / binHz), e = Math.min(N / 2, Math.floor(4000 / binHz)); i < e; i++) {
        const k = (((Math.round(12 * Math.log2((i * binHz) / 440)) + 9) % 12) + 12) % 12;
        pc[k] += mags[i];
      }
      const pmax = Math.max(...pc, 1e-9);
      let tx = 0, ty = 0;
      for (let k = 0; k < 12; k++) {
        f.chroma[k] = ease(f.chroma[k], pc[k] / pmax, dt, 1.5, 1.5);
        tx += f.chroma[k] * FIFTHS[k][0]; ty += f.chroma[k] * FIFTHS[k][1];
      }
      const tl = Math.hypot(tx, ty);
      if (tl > 1e-6) {
        const a = 1 - Math.exp(-dt / 3);
        const x = f.tone[0] + (tx / tl - f.tone[0]) * a, y = f.tone[1] + (ty / tl - f.tone[1]) * a;
        const l = Math.max(Math.hypot(x, y), 1e-6);
        f.tone = [x / l, y / l];
      }
      return f;
    }
    /** A chunk of sound (Float32Arrays or arrays, the same length) `dt` seconds on from the time reached, as
     *  AudioAnalyzer.push(at:); `features(0)` then reads at that time. */
    function pushChunk(mono, left = mono, right = mono, dt = 0) {
      if (!pushed) return;
      now += Math.max(0, dt);
      if (now - lastPush >= 0.5) { runStart = written; runGap = now - lastPush; }
      for (let i = 0; i < mono.length; i++) {
        const v = Number.isFinite(mono[i]) ? Math.max(-16, Math.min(16, mono[i])) : 0;
        ring[pos] = v; ringL[pos] = left[i] ?? v; ringR[pos] = right[i] ?? v;
        pos = (pos + 1) % RING;
        written++;
      }
      lastPush = now;
    }
    const twinState = () => ({ reading: twin?.reading ?? null, model: twin?.follower.model ? gridEncode(twin.follower.model) : null });
    return { features, push: pushChunk, twin: twinState };
  }

  g.MMAudio = { create, RATE, gridValues, gridModel, GRID_COUNT, beatTwin, gridEncode, gridFollower, followerRead, followerLose, gridParams };
})(typeof window !== "undefined" ? window : globalThis);
