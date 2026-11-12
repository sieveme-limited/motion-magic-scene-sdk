// Motion timing (E13): where things are at a given time, whatever the frame rate. The measure the drawing check uses on
// a feedback scene's carried-over picture: block matching between two gray pictures. Mirrors the Mac's core check
// (mac/Tests/MotionTimingChecks.swift: softGrey, flow, flowDifference), so a scene is held to the same rule in both.

/** The frame histories a feedback scene's carried-over picture is followed over, `n` 120ths of a second in all: steady
 *  at 120, 60 and 30 fps, uneven (1 to 4 refreshes apart, seeded), and the whole time in one step (a stall). Each is a
 *  list of steps in seconds. */
export function carryHistories(n) {
  let seed = 0x2545f491n;
  const uneven = [];
  for (let left = n; left > 0; ) {
    seed = (seed * 6364136223846793005n + 1442695040888963407n) & 0xffffffffffffffffn;
    const k = Math.min(left, 1 + Number(seed >> 62n));
    uneven.push(k);
    left -= k;
  }
  const steady = (k) => Array.from({ length: n / k }, () => k);
  return [["120 fps", steady(1)], ["60 fps", steady(2)], ["30 fps", steady(4)], ["uneven, 1 to 4 refreshes apart", uneven],
    [`a stall of ${Math.round((n * 1000) / 120)} ms`, [n]]].map(([name, r]) => ({ name, steps: r.map((k) => k / 120) }));
}

/** Gray levels softened over 3 x 3 pixels (w x h, row by row). */
export function softGrey(g, w, h) {
  const s = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let sum = 0, n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx >= 0 && xx < w && yy >= 0 && yy < h) { sum += g[yy * w + xx]; n++; }
    }
    s[y * w + x] = sum / n;
  }
  return s;
}

/**
 * How far things moved from one picture to another (gray levels, w x h): for each block of 12 x 12 pixels with texture
 * enough to follow in both (mean deviation at least 2 levels before, 1 after), the shift within 8 pixels whose block in
 * the later picture correlates best with it (normalised cross-correlation: a brightness or a contrast that changed, as
 * trails fade, isn't movement), to a tenth of a pixel, when that correlation is clear (at least 0.6: content that came
 * or went in between can't be followed). NaN marks pixels not to follow from or onto. null for a block that can't be
 * followed.
 */
export function flow(a, b, w, h) {
  const block = 12, reach = 8, n = block * block, out = [];
  for (let by = reach + 1; by + block + reach + 1 <= h; by += block) {
    for (let bx = reach + 1; bx + block + reach + 1 <= w; bx += block) {
      let mean = 0;
      for (let y = by; y < by + block; y++) for (let x = bx; x < bx + block; x++) mean += a[y * w + x];
      mean /= n;
      let dev = 0, va = 0;
      for (let y = by; y < by + block; y++) for (let x = bx; x < bx + block; x++) { const d = a[y * w + x] - mean; dev += Math.abs(d); va += d * d; }
      if (!(dev / n >= 2)) { out.push(null); continue; } // (NaN fails this too)
      const ncc = (dx, dy) => {
        let mb = 0;
        for (let y = by; y < by + block; y++) for (let x = bx; x < bx + block; x++) mb += b[(y + dy) * w + x + dx];
        if (Number.isNaN(mb)) return { c: -1, dev: 0 }; // drawn over there: no match
        mb /= n;
        let cross = 0, vb = 0, d1 = 0;
        for (let y = by; y < by + block; y++) for (let x = bx; x < bx + block; x++) {
          const db = b[(y + dy) * w + x + dx] - mb;
          cross += (a[y * w + x] - mean) * db; vb += db * db; d1 += Math.abs(db);
        }
        return { c: vb > 1e-3 ? cross / Math.sqrt(va * vb) : 0, dev: d1 / n };
      };
      let best = -Infinity, bestDev = 0, bdx = 0, bdy = 0;
      for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) {
        const r = ncc(dx, dy);
        if (r.c > best || (r.c === best && Math.abs(dx) + Math.abs(dy) < Math.abs(bdx) + Math.abs(bdy))) { best = r.c; bestDev = r.dev; bdx = dx; bdy = dy; }
      }
      if (best < 0.6 || bestDev < 1 || Math.abs(bdx) >= reach || Math.abs(bdy) >= reach) { out.push(null); continue; }
      // To a tenth of a pixel: a parabola through the best shift and its neighbours, each way.
      const refine = (m, c, p) => { const d = m - 2 * c + p; return d < -1e-6 ? Math.max(-0.5, Math.min(0.5, (0.5 * (m - p)) / d)) : 0; };
      out.push([bdx + refine(ncc(bdx - 1, bdy).c, best, ncc(bdx + 1, bdy).c), bdy + refine(ncc(bdx, bdy - 1).c, best, ncc(bdx, bdy + 1).c)]);
    }
  }
  return out;
}

/** Of the blocks both flows could follow, the share whose movement differs by more than `tolerance` pixels, how many,
 *  and how far the reference's moved on average. */
export function flowDifference(reference, other, tolerance = 0.75) {
  let off = 0, n = 0, move = 0;
  for (let i = 0; i < Math.min(reference.length, other.length); i++) {
    const r = reference[i], o = other[i];
    if (!r || !o) continue;
    n++;
    move += Math.hypot(r[0], r[1]);
    if (Math.hypot(r[0] - o[0], r[1] - o[1]) > tolerance) off++;
  }
  return { off: n ? off / n : 0, followed: n, meanMove: n ? move / n : 0 };
}

/**
 * The carried-over picture a run left, from its three seeds (gray levels, w x h): the texture's run less the flat
 * one's is only what was carried over (what the scene draws itself, and what its trails fade towards, is the same in
 * all three), and the lighter run less the flat one is how much of it each pixel kept; dividing by that leaves the
 * texture where it went (a look laid over it at other moments keeps more or less of it, which isn't motion). Where it
 * kept under a tenth (the scene drew over it, or its trails faded it away) there's nothing to follow: those pixels are
 * NaN, and no block is followed from or onto them. Mirrors carriedOver in mac/Tests/MotionTimingChecks.swift.
 */
export function carried(texture, flat, lighter, lift) {
  return Float32Array.from(texture, (v, i) => { const kept = lighter[i] - flat[i]; return kept >= lift / 10 ? ((v - flat[i]) * lift) / kept : NaN; });
}
