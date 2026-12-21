import { test } from 'node:test';
import assert from 'node:assert/strict';

import { grayFromRgba, rgbaFromBgra } from '../src/core/image.js';

test('grey is BT.709 luma in limited range, as the video stream gives it', () => {
  const rgba = Uint8Array.from([0, 0, 0, 255, 255, 255, 255, 255, 255, 0, 0, 255, 0, 255, 0, 255]);
  assert.deepEqual([...grayFromRgba(rgba)], [16, 235, 63, 173]);
});

test('BGRA bitmaps become RGBA', () => {
  assert.deepEqual([...rgbaFromBgra(Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8]))], [3, 2, 1, 4, 7, 6, 5, 8]);
});
