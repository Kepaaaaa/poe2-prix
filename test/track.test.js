import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createTracker, estimateMotion, moveFramePoint, sceneMask } from '../src/core/track.js';
import { shot, slide } from './scene.js';

const W = 640; // the screen the scene's thumbnails are taken from
const H = 360;
const PX = W / 160; // screen pixels per thumbnail pixel

/** Where the map puts a screen point, against where it should be: the error in screen pixels. */
function error(map, [x, y], [ex, ey]) {
  const [mx, my] = moveFramePoint(map, x, y, W, H);
  return Math.hypot(mx - ex, my - ey);
}

test('the scene mask leaves out the globes, the skill bar, the minimap and the quest list', () => {
  const mask = sceneMask(160, 90);
  const at = (x, y) => mask[y * 160 + x];
  assert.equal(at(80, 40), 1); // the middle of the scene
  assert.equal(at(80, 80), 0); // the skill bar
  assert.equal(at(5, 85), 0); // the life globe
  assert.equal(at(150, 10), 0); // the minimap
  assert.equal(at(150, 50), 0); // the quest list
  assert.equal(at(20, 40), 1);
});

test('the same picture twice is still', () => {
  const a = shot(slide(0, 0));
  const step = estimateMotion(a, a, 160, 90);
  assert.equal(step.kind, 'still');
});

test('a scene slid by whole pixels is followed', () => {
  const step = estimateMotion(shot(slide(0, 0)), shot(slide(20, -12)), 160, 90);
  assert.equal(step.kind, 'moved');
  assert.ok(error(step.map, [320, 180], [340, 168]) < 1, `off by ${error(step.map, [320, 180], [340, 168])}`);
});

test('a slide of a fraction of a thumbnail pixel is measured to a screen pixel', () => {
  const step = estimateMotion(shot(slide(0, 0)), shot(slide(9.6, 6.8)), 160, 90);
  assert.equal(step.kind, 'moved');
  for (const [x, y] of [[320, 180], [100, 60], [450, 220]]) {
    const off = error(step.map, [x, y], [x + 9.6, y + 6.8]);
    assert.ok(off < 1, `off by ${off} at ${x},${y}`);
  }
});

test('a fast slide is caught', () => {
  // 14 thumbnail pixels in a tenth of a second: 224 pixels on a 2560 screen, a dodge roll.
  const step = estimateMotion(shot(slide(0, 0)), shot(slide(-56, 28)), 160, 90);
  assert.equal(step.kind, 'moved');
  assert.ok(error(step.map, [320, 180], [264, 208]) < 1);
});

test('the parts of the screen that stay put do not hold the scene back', () => {
  const mask = sceneMask(160, 90);
  const hud = (x, y) => !mask[Math.floor(y / PX) * 160 + Math.floor(x / PX)];
  const step = estimateMotion(shot(slide(0, 0), { hud }), shot(slide(14, 10), { hud }), 160, 90);
  assert.equal(step.kind, 'moved');
  assert.ok(error(step.map, [300, 150], [314, 160]) < 1);
});

test('a tilted view, where the bottom slides more than the top, is followed everywhere', () => {
  // The scene moves 20 % faster at the bottom of the screen than at the top: a slide alone would
  // be 3 pixels off at the top and at the bottom.
  const k = (y) => 1 + 0.2 * (y / H - 0.5);
  const before = shot(slide(0, 0));
  const after = shot((x, y) => [x - 40 * k(y), y - 20 * k(y)]);
  const step = estimateMotion(before, after, 160, 90);
  assert.equal(step.kind, 'moved');
  for (const [x, y] of [[320, 30], [320, 180], [100, 250]]) {
    // A point that was at (x, y) is found again where the slide at its new place takes it.
    let ny = y + 20 * k(y);
    for (let i = 0; i < 8; i++) ny = y + 20 * k(ny);
    const off = error(step.map, [x, y], [x + 40 * k(ny), ny]);
    assert.ok(off < 1, `off by ${off} at ${x},${y}`);
  }
});

test('another picture is not a move', () => {
  const step = estimateMotion(shot(slide(0, 0)), shot(slide(0, 0), { seed: 42 }), 160, 90);
  assert.equal(step.kind, 'lost');
});

test('a panel opened over half the scene is not a move', () => {
  const panel = (x) => x < W / 2;
  const before = shot(slide(0, 0));
  const after = shot((x, y) => (panel(x) ? [x + 9000, y] : [x - 8, y]));
  assert.equal(estimateMotion(before, after, 160, 90).kind, 'lost');
});

test('a screen that turns another shade all over is not a move', () => {
  const before = new Uint8Array(160 * 90).fill(100);
  const after = new Uint8Array(160 * 90).fill(180);
  assert.equal(estimateMotion(before, after, 160, 90).kind, 'lost');
});

test('the tracker carries a point from an older image to the latest', () => {
  const tracker = createTracker();
  assert.equal(tracker.push(shot(slide(0, 0)), 1).kind, 'first');
  assert.equal(tracker.push(shot(slide(12, 0)), 2).kind, 'moved');
  assert.equal(tracker.push(shot(slide(12, 0)), 2).kind, 'repeat');
  assert.equal(tracker.push(shot(slide(20, 8)), 3).kind, 'moved');
  assert.ok(error(tracker.since(1), [320, 180], [340, 188]) < 1);
  assert.ok(error(tracker.since(2), [320, 180], [328, 188]) < 1);
  assert.ok(error(tracker.since(3), [320, 180], [320, 180]) < 0.01);
});

test('an image from before the picture changed, or not yet seen, is out of reach', () => {
  const tracker = createTracker();
  tracker.push(shot(slide(0, 0)), 1);
  tracker.push(shot(slide(10, 0)), 2);
  assert.equal(tracker.push(shot(slide(0, 0), { seed: 42 }), 3).kind, 'lost');
  tracker.push(shot(slide(10, 0), { seed: 42 }), 4);
  assert.equal(tracker.since(2), null);
  assert.notEqual(tracker.since(3), null);
  assert.equal(tracker.since(5), null);
  assert.equal(tracker.since(undefined), null);
});
