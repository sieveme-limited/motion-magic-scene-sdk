// Flash safety, the WCAG 2.3.1 way (and ITU-R BT.1702's): a general flash is a pair of opposing changes in relative
// luminance of 0.1 or more where the darker side is below 0.8; a red flash a pair of opposing changes of 20 or more
// in (R - G - B) x 320 where either state is saturated red (R / (R + G + B) of 0.8 or more): WCAG's "involving a
// saturated red", as sieveme-studio's release gate reads it (tools/release/qa/flash.ts), so a color resting at the
// saturation cutoff doesn't flash on a one-step 8-bit change (mm-2348). Each counts only where flashes cover
// at least 25% of a 10° field of view at once, so a small slow blink (a firefly) passes by area. More than 3 flashes
// in any one second fails. Points are a grid of the frame in its shape (gridSize, the twin of the app's
// FrameDigest.gridSize); a field is a fixed fraction of the frame, 1/12 of the width by 1/4 of the height, slid by half a
// field. That is 10° on a 49-inch 32:9 screen at arm's length, and stricter than 10° on a 16:9 screen (the safe side;
// the app's flash gate reads the same way, mm-1855). Loaded by lib/harness.html, and by Node.
(function (g) {
  /** Linear relative luminance, the red-flash value and whether red is saturated (1 or 0) of an sRGB pixel (0-255 each). */
  const lin = new Float32Array(256).map((_, c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  function sample(r, gg, b) {
    const R = lin[r], G = lin[gg], B = lin[b];
    const L = 0.2126 * R + 0.7152 * G + 0.0722 * B;
    const red = Math.max(0, (R - G - B) * 320);
    const sat = R + G + B > 0 && R >= 0.8 * (R + G + B) ? 1 : 0;
    return [L, red, sat];
  }

  // Transition frames for one point's series: changes of `step` or more between successive extremes, alternating in
  // direction, with `ok(a, b, sa, sb)` true for the pair (the darker below 0.8 for luminance; either end saturated for
  // red). `sat`, when given, is each frame's saturated flag (1 or 0), carried with the extremes.
  function transitions(series, step, ok, sat) {
    const out = [];
    const s = sat || null;
    let lo = series[0], hi = series[0], loS = s ? s[0] : 1, hiS = loS, dir = 0;
    for (let i = 1; i < series.length; i++) {
      const v = series[i], vs = s ? s[i] : 1;
      if (v > hi) { hi = v; hiS = vs; }
      if (v < lo) { lo = v; loS = vs; }
      if (dir >= 0 && hi - v >= step && ok(hi, v, hiS, vs)) { out.push(i); dir = -1; lo = hi = v; loS = hiS = vs; }
      else if (dir <= 0 && v - lo >= step && ok(lo, v, loS, vs)) { out.push(i); dir = 1; lo = hi = v; loS = hiS = vs; }
    }
    return out;
  }

  /**
   * frames: [{ L: Float32Array, red: Float32Array, sat?: Uint8Array }] for a gw by gh grid of points, at `fps`. `sat`
   * is sample()'s saturated flag; frames without it are read as before mm-2348, with `red` already 0 where red isn't
   * saturated, so a caller that doesn't pass it reads what it read before.
   * Returns the worst flashes per second over 25% of any field, general and red, where the worst field is, and how
   * many fields jump in brightness harshly (0.2 or more within 0.1 s over 25% of the field).
   */
  function analyse(frames, fps, gw, gh) {
    const n = frames.length, P = gw * gh;
    const general = new Array(P), red = new Array(P), harsh = new Uint8Array(P);
    const k = Math.max(1, Math.round(fps * 0.1));
    const hasSat = n > 0 && frames.every((f) => f.sat);
    for (let p = 0; p < P; p++) {
      const L = new Float32Array(n), R = new Float32Array(n), S = hasSat ? new Uint8Array(n) : null;
      for (let i = 0; i < n; i++) { L[i] = frames[i].L[p]; R[i] = frames[i].red[p]; if (S) S[i] = frames[i].sat[p]; }
      general[p] = transitions(L, 0.1, (a, b) => Math.min(a, b) < 0.8);
      red[p] = transitions(R, 20, (a, b, sa, sb) => sa === 1 || sb === 1, S);
      for (let i = k; i < n; i++) if (Math.abs(L[i] - L[i - k]) >= 0.2) { harsh[p] = 1; break; }
    }
    // Flashes (transitions / 2) in the one-second window ending at each frame, per point.
    const perWindow = (tr) => {
      const c = new Float32Array(n);
      for (let i = 0, a = 0, b = 0; i < n; i++) {
        while (b < tr.length && tr[b] <= i) b++;
        while (a < b && tr[a] <= i - fps) a++;
        c[i] = (b - a) / 2;
      }
      return c;
    };
    const G = general.map(perWindow), anyRed = red.some((t) => t.length > 1), Rd = anyRed ? red.map(perWindow) : null;
    const fw = Math.max(1, Math.round(gw / 12)), fh = Math.max(1, Math.round(gh / 4));
    const sx = Math.max(1, Math.floor(fw / 2)), sy = Math.max(1, Math.floor(fh / 2));
    let worst = 0, worstRed = 0, worstAt = null, harshFields = 0, fields = 0;
    const counts = new Float32Array(fw * fh);
    const quartile = (arr, len) => { const s = Array.from(arr.subarray(0, len)).sort((x, y) => y - x); return s[Math.max(0, Math.ceil(len * 0.25) - 1)]; };
    for (let y0 = 0; y0 + fh <= gh; y0 += sy) for (let x0 = 0; x0 + fw <= gw; x0 += sx) {
      fields++;
      let harshN = 0;
      for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) harshN += harsh[(y0 + y) * gw + x0 + x];
      if (harshN >= 0.25 * fw * fh) harshFields++;
      for (const [W, isRed] of anyRed ? [[G, false], [Rd, true]] : [[G, false]]) {
        for (let i = 0; i < n; i++) {
          let m = 0;
          for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) counts[m++] = W[(y0 + y) * gw + x0 + x][i];
          const v = quartile(counts, m); // at least 25% of the field flashes this often
          if (isRed) worstRed = Math.max(worstRed, v);
          else if (v > worst) { worst = v; worstAt = { x: (x0 + fw / 2) / gw, y: 1 - (y0 + fh / 2) / gh, second: +(i / fps).toFixed(1) }; }
        }
      }
    }
    return { worstPerSecond: worst, redPerSecond: worstRed, worstAt, harshFields, fields };
  }

  /** The grid for a w by h frame: at most 96 by 27 points, in the frame's shape, never more points than pixels. The
   *  app's FrameDigest.gridSize (mac/Sources/App/FootageWriter.swift) is its twin; both are held to one table. */
  function gridSize(w, h) {
    const gh = Math.min(27, h);
    const gw = Math.min(w, Math.min(96, Math.max(1, Math.round((gh * w) / h))));
    return [gw, gh];
  }

  g.MMFlash = { sample, analyse, gridSize };
})(typeof window !== "undefined" ? window : globalThis);
