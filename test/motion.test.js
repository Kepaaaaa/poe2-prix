import { test } from 'node:test';
import assert from 'node:assert/strict';

import { thumbnail } from '../src/core/motion.js';

test('a thumbnail averages blocks', () => {
  const gray = new Uint8Array(4 * 2).fill(10);
  gray[0] = 30;
  gray[1] = 50;
  gray[4] = 70;
  gray[5] = 90; // the top-left 2 × 2 block averages to 60
  assert.deepEqual([...thumbnail(gray, 4, 2, 2, 1)], [60, 10]);
});

test('a thumbnail can skip pixels to go faster on large screens', () => {
  const gray = Uint8Array.from([0, 100, 10, 110, 200, 50, 210, 60, 20, 120, 30, 130, 220, 70, 230, 80]);
  assert.deepEqual([...thumbnail(gray, 4, 4, 2, 2, 2)], [0, 10, 20, 30]);
  assert.deepEqual([...thumbnail(gray, 4, 4, 2, 2)], [88, 98, 108, 118]);
});
