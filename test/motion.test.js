import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createMotionGate, thumbnail } from '../src/core/motion.js';

const W = 320;
const H = 180;

/** A grey image made of 8 × 8 tiles of fixed pseudo-random shades, moved right by `shift` pixels. */
function scene(shift = 0) {
  const gray = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const tx = Math.floor((x - shift + W) / 8);
      const ty = Math.floor(y / 8);
      gray[y * W + x] = (tx * 73 + ty * 151 + ((tx * ty) % 7) * 29) % 256;
    }
  }
  return gray;
}

test('a thumbnail averages blocks', () => {
  const gray = new Uint8Array(4 * 2).fill(10);
  gray[0] = 30;
  gray[1] = 50;
  gray[4] = 70;
  gray[5] = 90; // the top-left 2 × 2 block averages to 60
  assert.deepEqual([...thumbnail(gray, 4, 2, 2, 1)], [60, 10]);
});

test('identical frames become stable after 2 frames', () => {
  const gate = createMotionGate();
  const t = thumbnail(scene(), W, H);
  assert.deepEqual([gate.push(t), gate.push(t), gate.push(t)], ['settling', 'settling', 'stable']);
});

test('a camera shift is motion', () => {
  const gate = createMotionGate();
  gate.push(thumbnail(scene(), W, H));
  gate.push(thumbnail(scene(), W, H));
  assert.equal(gate.push(thumbnail(scene(8), W, H)), 'moving');
  assert.equal(gate.push(thumbnail(scene(8), W, H)), 'settling');
});

test('a small local change stays stable', () => {
  const gate = createMotionGate();
  const a = thumbnail(scene(), W, H);
  const b = Uint8Array.from(a);
  for (let y = 10; y < 14; y++) for (let x = 20; x < 24; x++) b[y * 160 + x] = 255 - b[y * 160 + x];
  gate.push(a);
  gate.push(a);
  assert.equal(gate.push(b), 'stable');
});

test('masked regions are ignored', () => {
  const gate = createMotionGate();
  const a = thumbnail(scene(), W, H);
  const b = Uint8Array.from(a);
  for (let y = 0; y < 45; y++) for (let x = 0; x < 80; x++) b[y * 160 + x] = 255 - b[y * 160 + x];
  gate.push(a);
  gate.push(a);
  assert.equal(gate.push(b, [{ x: 0, y: 0, w: 80, h: 45 }]), 'stable');
  assert.equal(createMotionGateAfter(a).push(b), 'moving');
});

function createMotionGateAfter(thumb) {
  const gate = createMotionGate();
  gate.push(thumb);
  return gate;
}

test('a thumbnail can skip pixels to go faster on large screens', () => {
  const gray = Uint8Array.from([0, 100, 10, 110, 200, 50, 210, 60, 20, 120, 30, 130, 220, 70, 230, 80]);
  assert.deepEqual([...thumbnail(gray, 4, 4, 2, 2, 2)], [0, 10, 20, 30]);
  assert.deepEqual([...thumbnail(gray, 4, 4, 2, 2)], [88, 98, 108, 118]);
});
