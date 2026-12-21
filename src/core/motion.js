// Small grey thumbnails of the game's picture: what the tracker follows from one picture to the next.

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
