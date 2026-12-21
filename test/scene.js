// A made-up game scene for the tests that follow the camera: a ground with features of many sizes,
// the same at any point every time, seen through a map from screen pixels to ground points.
import { thumbnail } from '../src/core/motion.js';

function hash(x, y, seed) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 982451653)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function noise(x, y, cell, seed) {
  const gx = Math.floor(x / cell);
  const gy = Math.floor(y / cell);
  const fx = x / cell - gx;
  const fy = y / cell - gy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const top = hash(gx, gy, seed) * (1 - sx) + hash(gx + 1, gy, seed) * sx;
  const bottom = hash(gx, gy + 1, seed) * (1 - sx) + hash(gx + 1, gy + 1, seed) * sx;
  return top * (1 - sy) + bottom * sy;
}

const ground = (x, y, seed) => 255 * (0.5 * noise(x, y, 90, seed) + 0.3 * noise(x, y, 37, seed + 7) + 0.2 * noise(x, y, 13, seed + 13));

/**
 * A 160 × 90 thumbnail of a 640 × 360 screen that shows ground point view(x, y) at each pixel.
 * Where hud(x, y) is true, the screen shows a picture of its own that never moves.
 */
export function shot(view, { seed = 1, hud = null } = {}) {
  const W = 640;
  const H = 360;
  const gray = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const [gx, gy] = hud?.(x, y) ? [x + 5000, y + 5000] : view(x + 0.5, y + 0.5);
      gray[y * W + x] = Math.round(ground(gx, gy, seed));
    }
  }
  return thumbnail(gray, W, H, 160, 90);
}

/** The view once the scene slid by (dx, dy) screen pixels. */
export const slide = (dx, dy) => (x, y) => [x - dx, y - dy];
