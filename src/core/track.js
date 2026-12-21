// Following the game's picture from one thumbnail to the next. When the character walks, the camera
// follows it and the whole scene slides, a little more at the bottom of the screen than at the top
// since the view is tilted: an affine map, measured on the scene alone, without the parts of the
// screen that stay put (globes, skill bar, minimap, quest list). Maps take a point of one picture
// to the same point of the scene in the next, in thumbnail pixels: x' = m0 x + m1 y + m2,
// y' = m3 x + m4 y + m5, a pixel's centre at its whole coordinates.

const STILL = 0.75; // mean change, in grey levels, up to which nothing moved
const SMALL = 6; // a change up to this that no move explains is the scene's own life: fire, grass
const CAP = 24; // a difference counts up to this: an odd spot weighs no more
const INLIER = 8; // a pixel this close once moved is explained by the move
const MIN_INLIERS = 0.6; // share of the scene a move must explain
const FIT_SHARE = 0.6; // once moved, the change left is at most this share of the change before...
const MIN_FIT = 3; // ...or this much
const RANGE = 5; // the coarse search, in quarter-size pixels: up to 20 thumbnail pixels per picture
const MIN_OVERLAP = 0.3; // share of the scene two pictures must still have in common
const SCALE = 50; // the affine terms are per 50 pixels, which keeps the sums balanced
const MAX_TILT = 0.05; // an affine term beyond this per pixel, between two pictures, is no camera move
const TEXTURE = 0.25; // mean squared slope a picture needs, across and down, to measure a move
const ITERATIONS = 12;

export const IDENTITY = Object.freeze([1, 0, 0, 0, 1, 0]);

/**
 * 1 where the scene shows, 0 on PoE2's interface, for a thumbnail of the game's area. The interface
 * keeps to the corners and scales with the height: globes, flasks and skill bar along the bottom,
 * minimap and quest list on the right, buffs at the top left.
 */
export function sceneMask(w, h) {
  const mask = new Uint8Array(w * h).fill(1);
  const clear = (x0, y0, x1, y1) => {
    for (let y = Math.max(0, Math.floor(y0)); y < Math.min(h, Math.ceil(y1)); y++) {
      mask.fill(0, y * w + Math.max(0, Math.floor(x0)), y * w + Math.min(w, Math.ceil(x1)));
    }
  };
  clear(0, 0.75 * h, w, h);
  clear(w - 0.285 * h, 0, w, h);
  clear(0, 0, 0.14 * h, 0.07 * h);
  return mask;
}

/** a ∘ b: the map that applies b, then a. */
export function compose(a, b) {
  return [
    a[0] * b[0] + a[1] * b[3], a[0] * b[1] + a[1] * b[4], a[0] * b[2] + a[1] * b[5] + a[2],
    a[3] * b[0] + a[4] * b[3], a[3] * b[1] + a[4] * b[4], a[3] * b[2] + a[4] * b[5] + a[5],
  ];
}

/** Where a map, in thumbnail pixels, takes a point given in the frame's pixels. */
export function moveFramePoint(map, x, y, frameWidth, frameHeight, tw = 160, th = 90) {
  const sx = tw / frameWidth;
  const sy = th / frameHeight;
  const xt = x * sx - 0.5;
  const yt = y * sy - 0.5;
  return [(map[0] * xt + map[1] * yt + map[2] + 0.5) / sx, (map[3] * xt + map[4] * yt + map[5] + 0.5) / sy];
}

function halve(image, w, h) {
  const hw = w >> 1;
  const hh = h >> 1;
  const out = new Float32Array(hw * hh);
  for (let y = 0; y < hh; y++) {
    for (let x = 0; x < hw; x++) {
      const k = 2 * y * w + 2 * x;
      out[y * hw + x] = (image[k] + image[k + 1] + image[k + w] + image[k + w + 1]) / 4;
    }
  }
  return out;
}

function halveMask(mask, w, h) {
  const hw = w >> 1;
  const hh = h >> 1;
  const out = new Uint8Array(hw * hh);
  for (let y = 0; y < hh; y++) {
    for (let x = 0; x < hw; x++) {
      const k = 2 * y * w + 2 * x;
      out[y * hw + x] = mask[k] & mask[k + 1] & mask[k + w] & mask[k + w + 1];
    }
  }
  return out;
}

/** Mean capped difference between a and b moved by (dx, dy), on the scene both show; Infinity when too little. */
function shiftCost(a, b, mask, w, h, dx, dy, need) {
  let sum = 0;
  let n = 0;
  const x0 = Math.max(0, -dx);
  const x1 = Math.min(w, w - dx);
  for (let y = Math.max(0, -dy); y < Math.min(h, h - dy); y++) {
    const ra = y * w;
    const rb = (y + dy) * w + dx;
    for (let x = x0; x < x1; x++) {
      if (!mask[ra + x] || !mask[rb + x]) continue;
      const d = Math.abs(b[rb + x] - a[ra + x]);
      sum += d < CAP ? d : CAP;
      n += 1;
    }
  }
  return n >= need ? sum / n : Infinity;
}

/**
 * The whole-pixel slide that matches best: over the whole range at a quarter of the size, then
 * one pixel either way at half size and at full size.
 */
function searchShift(prev, next, w, h, mask, count) {
  const levels = [{ a: prev, b: next, m: mask, w, h, n: count }];
  for (let i = 0; i < 2; i++) {
    const l = levels[i];
    const m = halveMask(l.m, l.w, l.h);
    let n = 0;
    for (let k = 0; k < m.length; k++) n += m[k];
    levels.push({ a: halve(l.a, l.w, l.h), b: halve(l.b, l.w, l.h), m, w: l.w >> 1, h: l.h >> 1, n });
  }
  const at = (l, dx, dy) => shiftCost(l.a, l.b, l.m, l.w, l.h, dx, dy, MIN_OVERLAP * l.n);
  const top = levels[2];
  let best = { cost: at(top, 0, 0), dx: 0, dy: 0 };
  for (let dy = -RANGE; dy <= RANGE; dy++) {
    for (let dx = -RANGE; dx <= RANGE; dx++) {
      const cost = at(top, dx, dy);
      if (cost < best.cost) best = { cost, dx, dy };
    }
  }
  if (!Number.isFinite(best.cost) || Math.abs(best.dx) === RANGE || Math.abs(best.dy) === RANGE) return null;
  for (let level = 1; level >= 0; level--) {
    let fine = { cost: Infinity, dx: 0, dy: 0 };
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const cost = at(levels[level], 2 * best.dx + i, 2 * best.dy + j);
        if (cost < fine.cost) fine = { cost, dx: 2 * best.dx + i, dy: 2 * best.dy + j };
      }
    }
    if (!Number.isFinite(fine.cost)) return null;
    best = fine;
  }
  return best;
}

/** Solves the n × n system a x = b in place (a row by row); null when it has no single answer. */
function solve(a, b, n) {
  let largest = 0;
  for (let i = 0; i < n; i++) largest = Math.max(largest, Math.abs(a[i * n + i]));
  if (!(largest > 0)) return null;
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let row = col + 1; row < n; row++) if (Math.abs(a[row * n + col]) > Math.abs(a[pivot * n + col])) pivot = row;
    if (Math.abs(a[pivot * n + col]) < 1e-9 * largest) return null;
    if (pivot !== col) {
      for (let k = 0; k < n; k++) [a[col * n + k], a[pivot * n + k]] = [a[pivot * n + k], a[col * n + k]];
      [b[col], b[pivot]] = [b[pivot], b[col]];
    }
    for (let row = col + 1; row < n; row++) {
      const f = a[row * n + col] / a[col * n + col];
      for (let k = col; k < n; k++) a[row * n + k] -= f * a[col * n + k];
      b[row] -= f * b[col];
    }
  }
  const x = new Array(n).fill(0);
  for (let row = n - 1; row >= 0; row--) {
    let s = b[row];
    for (let k = row + 1; k < n; k++) s -= a[row * n + k] * x[k];
    x[row] = s / a[row * n + row];
  }
  return x;
}

/**
 * From a whole-pixel slide to the affine map that fits best, by Gauss-Newton steps that weigh down
 * what does not follow (monsters, spells, the character): first a slide alone, then the tilt.
 */
function refine(prev, next, w, h, mask, count, shift) {
  const gx = new Float32Array(w * h);
  const gy = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const k = y * w + x;
      gx[k] = (next[k + 1] - next[k - 1]) / 2;
      gy[k] = (next[k + w] - next[k - w]) / 2;
    }
  }
  const cx = (w - 1) / 2;
  const cy = (h - 1) / 2;
  const hist = new Uint32Array(256);
  const full = new Float64Array(36);
  const rhs = new Float64Array(6);
  const jac = new Float64Array(6);
  let tukey = 30; // pixels farther than this from the fit do not count; from the residuals of the step before

  // One pass over the scene with parameters p: the residuals, and the normal equations when asked,
  // from every other pixel (a checkerboard), which is plenty for six numbers.
  function pass(p, accumulate) {
    full.fill(0);
    rhs.fill(0);
    hist.fill(0);
    let n = 0;
    let sum = 0;
    let inliers = 0;
    for (let y = 0; y < h; y++) {
      const v = (y - cy) / SCALE;
      for (let x = 0; x < w; x++) {
        const k = y * w + x;
        if (!mask[k] || (accumulate && (x + y) & 1)) continue;
        const u = (x - cx) / SCALE;
        const qx = x + p[0] + p[1] * u + p[2] * v;
        const qy = y + p[3] + p[4] * u + p[5] * v;
        const x0 = Math.floor(qx);
        const y0 = Math.floor(qy);
        if (x0 < 1 || y0 < 1 || x0 > w - 3 || y0 > h - 3) continue;
        if (!mask[Math.round(qy) * w + Math.round(qx)]) continue;
        const fx = qx - x0;
        const fy = qy - y0;
        const i00 = y0 * w + x0;
        const w00 = (1 - fx) * (1 - fy);
        const w10 = fx * (1 - fy);
        const w01 = (1 - fx) * fy;
        const w11 = fx * fy;
        const r = next[i00] * w00 + next[i00 + 1] * w10 + next[i00 + w] * w01 + next[i00 + w + 1] * w11 - prev[k];
        const ar = Math.abs(r);
        n += 1;
        sum += ar < CAP ? ar : CAP;
        if (ar <= INLIER) inliers += 1;
        hist[ar < 255 ? Math.floor(ar) : 255] += 1;
        if (!accumulate || ar >= tukey) continue;
        const t = 1 - (r / tukey) * (r / tukey);
        const weight = t * t;
        const ix = gx[i00] * w00 + gx[i00 + 1] * w10 + gx[i00 + w] * w01 + gx[i00 + w + 1] * w11;
        const iy = gy[i00] * w00 + gy[i00 + 1] * w10 + gy[i00 + w] * w01 + gy[i00 + w + 1] * w11;
        jac[0] = ix;
        jac[1] = ix * u;
        jac[2] = ix * v;
        jac[3] = iy;
        jac[4] = iy * u;
        jac[5] = iy * v;
        for (let i = 0; i < 6; i++) {
          const wi = weight * jac[i];
          rhs[i] -= wi * r;
          for (let j = i; j < 6; j++) full[i * 6 + j] += wi * jac[j];
        }
      }
    }
    let below = 0;
    let median = 0;
    for (; median < 255 && below + hist[median] < n / 2; median++) below += hist[median];
    return { n, residual: n ? sum / n : Infinity, inliers: n ? inliers / n : 0, median: median + 0.5 };
  }

  // Gauss-Newton on the parameters listed in `active`; false when the picture cannot tell.
  function iterate(p, active, rounds) {
    for (let round = 0; round < rounds; round++) {
      const stats = pass(p, true);
      if (stats.n < MIN_OVERLAP * count) return false;
      if (full[0] < TEXTURE * stats.n || full[21] < TEXTURE * stats.n) return false;
      const m = active.length;
      const a = new Float64Array(m * m);
      const b = new Float64Array(m);
      for (let i = 0; i < m; i++) {
        b[i] = rhs[active[i]];
        for (let j = 0; j < m; j++) {
          const [lo, hi] = active[i] <= active[j] ? [active[i], active[j]] : [active[j], active[i]];
          a[i * m + j] = full[lo * 6 + hi];
        }
        a[i * m + i] *= 1 + 1e-3;
      }
      const delta = solve(a, b, m);
      if (!delta) return false;
      let largest = 0;
      for (let i = 0; i < m; i++) {
        p[active[i]] += delta[i];
        largest = Math.max(largest, Math.abs(delta[i]));
      }
      tukey = Math.min(40, Math.max(6, 4.685 * 1.4826 * stats.median));
      if (largest < 2e-3) break;
    }
    return true;
  }

  const slide = [shift.dx, 0, 0, shift.dy, 0, 0];
  if (!iterate(slide, [0, 3], 6)) return null;
  let p = [...slide];
  const tilted = iterate(p, [0, 1, 2, 3, 4, 5], ITERATIONS);
  if (!tilted || [1, 2, 4, 5].some((i) => Math.abs(p[i]) > MAX_TILT * SCALE)) p = slide;
  const fit = pass(p, false);
  if (fit.n < MIN_OVERLAP * count) return null;
  const map = [
    1 + p[1] / SCALE, p[2] / SCALE, p[0] - (p[1] * cx + p[2] * cy) / SCALE,
    p[4] / SCALE, 1 + p[5] / SCALE, p[3] - (p[4] * cx + p[5] * cy) / SCALE,
  ];
  return { map, residual: fit.residual, inliers: fit.inliers };
}

/**
 * How the scene moved from one thumbnail to the next.
 * @returns {{kind:'still'|'moved'|'lost', change:number, map?:number[], residual?:number, inliers?:number}}
 *   still: nothing moved, or only the scene's own life; moved: map says where each point went;
 *   lost: another picture, or one no camera move explains (a panel, a new area, a loading screen)
 */
export function estimateMotion(prev, next, w, h, mask = sceneMask(w, h)) {
  let sum = 0;
  let count = 0;
  for (let k = 0; k < mask.length; k++) {
    if (!mask[k]) continue;
    const d = Math.abs(next[k] - prev[k]);
    sum += d < CAP ? d : CAP;
    count += 1;
  }
  const change = count ? sum / count : 0;
  if (change <= STILL) return { kind: 'still', change, map: IDENTITY };
  const shift = searchShift(prev, next, w, h, mask, count);
  const fit = shift && refine(prev, next, w, h, mask, count, shift);
  if (fit && fit.inliers >= MIN_INLIERS && fit.residual <= Math.max(MIN_FIT, FIT_SHARE * change)) {
    return { kind: 'moved', change, map: fit.map, residual: fit.residual, inliers: fit.inliers };
  }
  if (change <= SMALL) return { kind: 'still', change, map: IDENTITY };
  return { kind: 'lost', change, residual: fit?.residual ?? null, inliers: fit?.inliers ?? 0 };
}

/**
 * Follows the thumbnails as they come, each numbered by the capture, and remembers the moves of
 * the last `keep` pictures: since(seq) tells where a point of picture `seq` is in the latest one.
 * A picture no move explains starts the count again: nothing from before it is within reach.
 */
export function createTracker({ width = 160, height = 90, keep = 100 } = {}) {
  const mask = sceneMask(width, height);
  let previous = null; // { thumb, seq }
  let base = null; // the oldest picture within reach
  let history = []; // { seq, map } for each picture after base that moved, in order

  return {
    /** @returns {{kind:'first'|'repeat'|'still'|'moved'|'lost', change:number, map?:number[]}} */
    push(thumb, seq) {
      if (!previous || previous.thumb.length !== thumb.length) {
        previous = { thumb, seq };
        base = seq;
        history = [];
        return { kind: 'first', change: 0 };
      }
      if (seq === previous.seq) return { kind: 'repeat', change: 0 };
      const step = estimateMotion(previous.thumb, thumb, width, height, mask);
      previous = { thumb, seq };
      if (step.kind === 'lost') {
        base = seq;
        history = [];
      } else if (step.kind === 'moved') {
        history.push({ seq, map: step.map });
        if (history.length > keep) base = history.shift().seq;
      }
      return step;
    },
    /** The map from picture `seq` to the latest, or null when that picture is out of reach. */
    since(seq) {
      if (!Number.isFinite(seq) || base == null || seq < base || seq > previous.seq) return null;
      let map = IDENTITY;
      for (const entry of history) if (entry.seq > seq) map = compose(entry.map, map);
      return map;
    },
    reset() {
      previous = null;
      base = null;
      history = [];
    },
  };
}
