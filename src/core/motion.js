// Telling a still screen from a moving one, on small grey thumbnails.

/**
 * Block average of a grey image (one byte per pixel, rows without padding). With `step`, only
 * every step-th pixel of every step-th row counts: much faster on large screens, still smooth.
 * @returns {Uint8Array} tw × th
 */
export function thumbnail(gray, width, height, tw = 160, th = 90, step = 1) {
  const sums = new Float64Array(tw * th);
  const counts = new Uint32Array(tw * th);
  const column = new Uint16Array(width);
  for (let x = 0; x < width; x++) column[x] = Math.min(tw - 1, Math.floor((x * tw) / width));
  for (let y = 0; y < height; y += step) {
    const rowBase = Math.min(th - 1, Math.floor((y * th) / height)) * tw;
    const src = y * width;
    for (let x = 0; x < width; x += step) {
      const k = rowBase + column[x];
      sums[k] += gray[src + x];
      counts[k] += 1;
    }
  }
  const out = new Uint8Array(tw * th);
  for (let k = 0; k < out.length; k++) out[k] = counts[k] ? Math.round(sums[k] / counts[k]) : 0;
  return out;
}

/**
 * Compares each thumbnail with the previous one. "moving" when the mean difference outside the
 * masks passes `threshold`; "stable" once `stableFrames` comparisons in a row stayed under it.
 * @param {{threshold?:number, stableFrames?:number, width?:number}} options width: thumbnail width
 */
export function createMotionGate({ threshold = 6, stableFrames = 2, width = 160 } = {}) {
  let previous = null;
  let still = 0;
  let difference = 0;
  return {
    /** Mean change between the last two thumbnails, in grey levels. */
    get difference() {
      return difference;
    },
    /** @param {Array<{x, y, w, h}>} masks thumbnail rectangles left out, such as the badges shown */
    push(thumb, masks = []) {
      const before = previous;
      previous = thumb;
      if (!before || before.length !== thumb.length) {
        still = 0;
        return 'settling';
      }
      const masked = new Uint8Array(thumb.length);
      const height = thumb.length / width;
      for (const m of masks) {
        const x0 = Math.max(0, Math.floor(m.x));
        const y0 = Math.max(0, Math.floor(m.y));
        const x1 = Math.min(width, Math.ceil(m.x + m.w));
        const y1 = Math.min(height, Math.ceil(m.y + m.h));
        for (let y = y0; y < y1; y++) masked.fill(1, y * width + x0, y * width + x1);
      }
      let sum = 0;
      let n = 0;
      for (let k = 0; k < thumb.length; k++) {
        if (masked[k]) continue;
        sum += Math.abs(thumb[k] - before[k]);
        n += 1;
      }
      difference = n ? sum / n : 0;
      if (difference > threshold) {
        still = 0;
        return 'moving';
      }
      still += 1;
      return still >= stableFrames ? 'stable' : 'settling';
    },
  };
}
