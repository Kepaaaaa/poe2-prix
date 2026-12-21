import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createScreenPrices, ocrScale } from '../src/main/screen-prices.js';
import { shot, slide } from './scene.js';

const market = { exaltedPerDivine: 300, stackables: [{ name: 'Divine Orb', divine: 1 }], uniqueBases: [] };
const LINES = [{ text: 'DIVINE ORB', words: [['DIVINE', 10, 10, 50, 20], ['ORB', 64, 10, 30, 20]] }];
/** The same name read (dx, dy) pixels of the frame further. */
const linesAt = (dx, dy) => LINES.map((l) => ({ ...l, words: l.words.map(([w, x, y, ww, hh]) => [w, x + dx, y + dy, ww, hh]) }));
const FRAME = { gray: new Uint8Array(4), rgba: new Uint8Array(16), width: 1280, height: 720 };
const GAME = { isGame: true, x: 0, y: 0, w: 1280, h: 720 };
const still = new Uint8Array(160 * 90).fill(100);
const changed = new Uint8Array(160 * 90).fill(180); // another picture: no camera move makes one from the other
// The scene's thumbnails stand for the 1280 × 720 frame: a slide of 1 is 2 pixels of the frame.
const scene = (dx = 0, dy = 0) => shot(slide(dx, dy));
/** Badges with whole pixels, to compare positions carried along by a measured move. */
const whole = (list) => list.map((b) => ({ ...b, x: Math.round(b.x), y: Math.round(b.y) }));

function deferred() {
  let resolve;
  const promise = new Promise((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function setup({
  startHelper = async () => ({ lang: 'fr-FR' }),
  ocr = async () => ({ lines: LINES, ms: 5 }),
  captureStart = async () => {},
  showBadges = () => {},
} = {}) {
  const t = {
    game: GAME, clock: 0, tick: null, thumb: null, seq: 0, events: [], shown: [], notes: [], disabled: 0, settings: { minBadgeEx: 1 },
  };
  const helper = {
    start: startHelper,
    game: async () => t.game,
    ocr: (...args) => {
      t.events.push('ocr');
      return ocr(...args);
    },
    stop: async () => t.events.push('helper.stop'),
  };
  const capture = {
    start: async (rect) => {
      t.events.push(`capture.start ${rect.w}x${rect.h}`);
      await captureStart(rect);
    },
    stop: () => t.events.push('capture.stop'),
    grab: async () => ({ ...FRAME, seq: t.seq }), // the picture of the latest thumbnail
    onThumb: (cb) => {
      t.thumb = cb;
    },
    onEnded: (cb) => {
      t.ended = cb;
    },
  };
  const badges = {
    show: (list) => {
      t.shown.push(list);
      return showBadges(list);
    },
    clear: () => t.events.push('badges.clear'),
  };
  t.prices = createScreenPrices({
    helper,
    getMarket: async () => market,
    getSettings: () => t.settings,
    capture,
    badges,
    notify: (text) => t.notes.push(text),
    onDisabled: () => {
      t.disabled += 1;
    },
    every: (_ms, fn) => {
      t.tick = fn;
      return () => {
        t.tick = null;
      };
    },
    now: () => t.clock,
  });
  t.settle = () => new Promise((r) => setTimeout(r, 0));
  /** New pictures, each with its number; again() sends the latest one once more, as the capture does on a still screen. */
  t.push = async (thumb, times = 1) => {
    for (let i = 0; i < times; i++) {
      t.seq += 1;
      t.latest = thumb;
      t.thumb(thumb, t.seq);
      await t.settle();
    }
  };
  t.again = async () => {
    t.thumb(t.latest, t.seq);
    await t.settle();
  };
  return t;
}

test('the capture runs only while the game is in front', async () => {
  const t = setup();
  await t.prices.start();
  await t.settle();
  assert.deepEqual(t.events, ['capture.start 1280x720']);
  t.game = { isGame: false };
  await t.tick();
  assert.deepEqual(t.events.slice(1), ['capture.stop', 'badges.clear']);
});

test('a still screen is read and its badges shown', async () => {
  const t = setup();
  await t.prices.start();
  await t.push(still, 3);
  assert.deepEqual(t.shown, [[{ x: 102, y: 20, h: 20, text: '1', unit: 'div', tier: 'top', id: 1 }]]);
});

test('a frame taken once the game has left the front is never read', async () => {
  // Another window came in front between two checks of the game: its picture stays unread.
  const t = setup();
  await t.prices.start();
  t.game = { isGame: false };
  await t.push(still, 3);
  assert.equal(t.events.filter((e) => e === 'ocr').length, 0);
  assert.deepEqual(t.shown, []);
  assert.ok(t.events.includes('capture.stop'));
});

test('a read that ends with the game out of front shows nothing', async () => {
  const pending = deferred();
  const t = setup({ ocr: () => pending.promise });
  await t.prices.start();
  await t.push(still, 3);
  t.game = { isGame: false };
  pending.resolve({ lines: LINES, ms: 5 });
  await t.settle();
  await t.settle();
  assert.deepEqual(t.shown, []);
  assert.ok(t.events.includes('capture.stop'));
});

test('another picture clears the badges', async () => {
  const t = setup();
  await t.prices.start();
  await t.push(still, 3);
  await t.push(changed);
  assert.equal(t.events.at(-1), 'badges.clear');
});

test('a camera move carries the badges along', async () => {
  const t = setup();
  await t.prices.start();
  await t.push(scene(), 3);
  await t.push(scene(12, 8)); // 24 and 16 pixels of the frame
  assert.deepEqual(whole(t.shown.at(-1)), [{ x: 126, y: 36, h: 20, text: '1', unit: 'div', tier: 'top', id: 1 }]);
  assert.equal(t.events.includes('badges.clear'), false);
});

test('the same picture sent again changes nothing', async () => {
  const t = setup();
  await t.prices.start();
  await t.push(scene(), 3);
  await t.again();
  await t.again();
  assert.equal(t.shown.length, 1);
  assert.equal(t.events.filter((e) => e === 'ocr').length, 1);
});

test('the names are read while the camera moves', async () => {
  const t = setup();
  await t.prices.start();
  for (let i = 0; i < 3; i++) await t.push(scene(12 * i, 0)); // 24 pixels of the frame each time
  assert.equal(t.events.filter((e) => e === 'ocr').length, 1);
  t.clock = 1000;
  await t.push(scene(36, 0));
  assert.equal(t.events.filter((e) => e === 'ocr').length, 2);
});

test('a read made while the camera moves lands where the scene went meanwhile', async () => {
  const pending = deferred();
  const t = setup({ ocr: () => pending.promise });
  await t.prices.start();
  await t.push(scene(0, 0));
  await t.push(scene(6, 4));
  await t.push(scene(12, 8)); // this picture is read
  await t.push(scene(18, 12));
  await t.push(scene(24, 16));
  pending.resolve({ lines: LINES, ms: 5 });
  await t.settle();
  // Read where the scene was at (12, 8), shown where it is at (24, 16): 24 and 16 pixels further.
  assert.deepEqual(whole(t.shown.at(-1)), [{ x: 126, y: 36, h: 20, text: '1', unit: 'div', tier: 'top', id: 1 }]);
});

test('a badge read again where it was carried keeps its number', async () => {
  const reads = [LINES, linesAt(24, 16)];
  const t = setup({ ocr: async () => ({ lines: reads.shift(), ms: 5 }) });
  await t.prices.start();
  await t.push(scene(), 3);
  await t.push(scene(12, 8));
  t.clock = 1000;
  await t.push(scene(12, 8));
  assert.equal(t.events.filter((e) => e === 'ocr').length, 2);
  assert.deepEqual(t.shown.at(-1).map((b) => b.id), [1]);
});

test('a badge read somewhere else is a new one', async () => {
  const reads = [LINES, linesAt(300, 0)];
  const t = setup({ ocr: async () => ({ lines: reads.shift(), ms: 5 }) });
  await t.prices.start();
  await t.push(still, 3);
  t.clock = 1000;
  await t.push(still);
  assert.deepEqual(t.shown.at(-1).map((b) => b.id), [2]);
});

test('a still screen is read again at most once a second', async () => {
  const t = setup();
  await t.prices.start();
  await t.push(still, 6);
  assert.equal(t.events.filter((e) => e === 'ocr').length, 1);
  t.clock = 1000;
  await t.push(still);
  assert.equal(t.events.filter((e) => e === 'ocr').length, 2);
});

test('a read finished after the picture changed is dropped', async () => {
  const pending = deferred();
  const t = setup({ ocr: () => pending.promise });
  await t.prices.start();
  await t.push(still, 3);
  await t.push(changed);
  pending.resolve({ lines: LINES, ms: 5 });
  await t.settle();
  assert.deepEqual(t.shown, []);
});

test('the threshold can be one divine', async () => {
  const t = setup();
  t.settings = { minBadgeEx: 'div' };
  await t.prices.start();
  await t.push(still, 3);
  assert.equal(t.shown[0].length, 1); // a Divine Orb is worth exactly 1 div
});

test('a helper that does not start turns screen prices off and says so', async () => {
  const t = setup({ startHelper: async () => { throw new Error('blocked'); } });
  await t.prices.start();
  assert.equal(t.disabled, 1);
  assert.match(t.notes[0], /Prix à l'écran coupés/);
  assert.equal(t.events.includes('capture.start 1280x720'), false);
  assert.equal(t.tick, null);
});

test('turning screen prices off stops everything', async () => {
  const t = setup();
  await t.prices.start();
  await t.settle();
  await t.prices.setEnabled(false);
  assert.deepEqual(t.events.slice(1), ['capture.stop', 'badges.clear', 'helper.stop']);
  assert.equal(t.tick, null);
});

test('small screens are enlarged more before reading', () => {
  assert.equal(ocrScale(720), 2);
  assert.equal(ocrScale(1080), 1.5);
  assert.equal(ocrScale(1440), 1.125);
  assert.equal(ocrScale(2160), 1);
});

test('a capture that ends by itself starts again at the next check', async () => {
  const t = setup();
  await t.prices.start();
  await t.settle();
  t.ended();
  await t.tick();
  assert.deepEqual(t.events, ['capture.start 1280x720', 'capture.stop', 'badges.clear', 'capture.start 1280x720']);
});

test('turning screen prices off while the capture starts says nothing', async () => {
  const pending = deferred();
  const t = setup({ captureStart: () => pending.promise });
  const starting = t.prices.start();
  await t.settle();
  await t.prices.setEnabled(false);
  pending.resolve(Promise.reject(new Error('stopped')));
  await starting;
  assert.deepEqual(t.notes, []);
});

test('a badge layer that fails does not escape the read', async () => {
  const t = setup({ showBadges: async () => { throw new Error('no window'); } });
  const escaped = [];
  const onRejection = (e) => escaped.push(e);
  process.on('unhandledRejection', onRejection);
  try {
    await t.prices.start();
    await t.push(still, 3);
    await new Promise((r) => setTimeout(r, 10));
  } finally {
    process.off('unhandledRejection', onRejection);
  }
  assert.deepEqual(escaped, []);
});

test('another picture while the badges are being drawn leaves none on screen', async () => {
  const drawing = deferred();
  const t = setup({ showBadges: () => drawing.promise });
  await t.prices.start();
  await t.push(still, 3);
  await t.push(changed);
  drawing.resolve();
  await t.settle();
  assert.equal(t.events.at(-1), 'badges.clear');
});
