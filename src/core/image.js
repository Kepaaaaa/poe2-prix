// Pixel formats: the screen stream's grey is BT.709 luma in limited range (16-235).

/** RGBA → grey, one byte per pixel, as the Y plane of the screen stream. */
export function grayFromRgba(rgba) {
  const gray = new Uint8Array(rgba.length / 4);
  for (let i = 0, j = 0; i < gray.length; i++, j += 4) {
    gray[i] = Math.round(16 + (219 * (0.2126 * rgba[j] + 0.7152 * rgba[j + 1] + 0.0722 * rgba[j + 2])) / 255);
  }
  return gray;
}

/** BGRA (Windows bitmaps, Electron's nativeImage) → RGBA. */
export function rgbaFromBgra(bgra) {
  const rgba = new Uint8Array(bgra.length);
  for (let j = 0; j < bgra.length; j += 4) {
    rgba[j] = bgra[j + 2];
    rgba[j + 1] = bgra[j + 1];
    rgba[j + 2] = bgra[j];
    rgba[j + 3] = bgra[j + 3];
  }
  return rgba;
}

/** The same swap turns RGBA back into BGRA. */
export const bgraFromRgba = rgbaFromBgra;
