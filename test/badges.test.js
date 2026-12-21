import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  UNIQUE_TEXT, badgeMaxEx, formatBadge, isUniqueLabel, labelColours, planBadges, toDip,
} from '../src/core/badges.js';
import { badgeArea, badgeFont } from '../src/core/badges.js';
import { buildDictionary } from '../src/core/labels.js';

const st = (divine) => ({ kind: 'stackable', divine });
const ub = (min, max) => ({ kind: 'uniqueBase', min, max });

const dict = buildDictionary({
  stackables: [{ name: 'Divine Orb', divine: 1 }, { name: 'Vaal Orb', divine: 4.33 / 300 }],
  uniqueBases: [{ base: 'Shrine Sceptre', min: 0.19, max: 0.66 }, { base: 'Torment Club', min: 0.001, max: 0.02 }],
});
const opts = { exaltedPerDivine: 300, minEx: 1 };

const DARK = [12, 10, 8];

/** An image of the background colour with text-coloured stripes inside `box`: one column in three. */
function frameWithText(colour, box, { bg = DARK, width = 300, height = 60 } = {}) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) rgba.set([...bg, 255], i * 4);
  for (let y = box.y; y < box.y + box.h; y++) {
    for (let x = box.x; x < box.x + box.w; x += 3) rgba.set([...colour, 255], (y * width + x) * 4);
  }
  return { rgba, width };
}
const sceptreLine = { words: [['SHRINE', 10, 10, 60, 20], ['SCEPTRE', 75, 10, 70, 20]] };
const sceptreBox = { x: 10, y: 10, w: 135, h: 20 };

test('prices under 10 keep one decimal', () => {
  assert.deepEqual(formatBadge(st(4.33 / 300), 300), { text: '4,3', unit: 'ex' });
});

test('prices from 10 are whole numbers', () => {
  assert.deepEqual(formatBadge(st(221 / 300), 300), { text: '221', unit: 'ex' });
});

test('1 div and more are in divines', () => {
  assert.deepEqual(formatBadge(st(6.01), 300), { text: '6', unit: 'div' });
});

test('range unit follows the maximum', () => {
  assert.deepEqual(formatBadge(ub(0.19, 0.66), 300), { text: '57–198', unit: 'ex' });
  assert.deepEqual(formatBadge(ub(0.5, 2), 300), { text: '0,5–2', unit: 'div' });
  assert.deepEqual(formatBadge(ub(0.2, 0.2), 300), { text: '60', unit: 'ex' });
});

test('the threshold reads the maximum of a range', () => {
  assert.equal(badgeMaxEx(ub(0.001, 0.02), 300), 6);
  assert.equal(badgeMaxEx(st(1), 300), 300);
});

test('below the threshold nothing is shown', () => {
  const line = { words: [['VAAL', 10, 10, 40, 20], ['ORB', 54, 10, 30, 20]] };
  const frame = frameWithText([200, 200, 200], { x: 10, y: 10, w: 74, h: 20 });
  assert.equal(planBadges([line], dict, frame, { ...opts, minEx: 5 }).length, 0);
  assert.equal(planBadges([line], dict, frame, opts).length, 1);
});

const near = (actual, expected) => actual.every((v, i) => Math.abs(v - expected[i]) <= 3);

test('the text colour is told from the background', () => {
  const frame = frameWithText([255, 255, 255], sceptreBox, { bg: [188, 96, 37] });
  const { text, bg } = labelColours(frame.rgba, frame.width, sceptreBox);
  assert.ok(near(text, [255, 255, 255]), `${text}`);
  assert.ok(near(bg, [188, 96, 37]), `${bg}`);
});

test("unique labels: the game's colour and the unique styles of NeverSink's tiers", () => {
  assert.equal(isUniqueLabel({ text: [170, 100, 40], bg: DARK }), true); // the game's, tiers 3 and 4
  assert.equal(isUniqueLabel({ text: [188, 96, 37], bg: [53, 13, 13] }), true); // tier 3
  assert.equal(isUniqueLabel({ text: [255, 255, 255], bg: [188, 96, 37] }), true); // tier 2
  assert.equal(isUniqueLabel({ text: [0, 0, 0], bg: [190, 100, 40] }), true); // several uniques on the base
  assert.equal(isUniqueLabel({ text: [225, 70, 70], bg: [250, 250, 250] }), true); // tier 1, red on white
});

test('other labels are not unique ones', () => {
  assert.equal(isUniqueLabel({ text: [255, 255, 119], bg: DARK }), false); // a rare
  assert.equal(isUniqueLabel({ text: [200, 200, 200], bg: DARK }), false); // a normal item
  assert.equal(isUniqueLabel({ text: [255, 255, 255], bg: [245, 105, 90] }), false); // currency a
  assert.equal(isUniqueLabel({ text: [0, 0, 0], bg: [245, 139, 87] }), false); // currency c
  assert.equal(isUniqueLabel({ text: [0, 0, 0], bg: [250, 250, 250] }), false); // black on white
});

test('a base type needs a unique label', () => {
  const rare = planBadges([sceptreLine], dict, frameWithText([255, 255, 119], sceptreBox), opts);
  assert.equal(rare.length, 0);
  const unique = planBadges([sceptreLine], dict, frameWithText(UNIQUE_TEXT, sceptreBox), opts);
  assert.deepEqual(unique.map((b) => b.text), ['57–198']);
  const tier2 = planBadges([sceptreLine], dict, frameWithText([255, 255, 255], sceptreBox, { bg: [188, 96, 37] }), opts);
  assert.deepEqual(tier2.map((b) => b.text), ['57–198']);
});

test('badge sits right of the name, centered', () => {
  const line = { words: [['DIVINE', 10, 10, 50, 20], ['ORB', 64, 12, 30, 18]] };
  const frame = frameWithText([200, 200, 200], { x: 10, y: 10, w: 84, h: 20 });
  assert.deepEqual(planBadges([line], dict, frame, opts), [{ x: 102, y: 20, h: 20, text: '1', unit: 'div', tier: 'top' }]);
});

test("a badge takes the tier of its price on the filter's scale", () => {
  const priced = (divine) => buildDictionary({ stackables: [{ name: 'Vaal Orb', divine }], uniqueBases: [] });
  const line = { words: [['VAAL', 10, 10, 40, 20], ['ORB', 54, 10, 30, 20]] };
  const frame = frameWithText([200, 200, 200], { x: 10, y: 10, w: 74, h: 20 });
  const tierAt = (ex) => planBadges([line], priced(ex / 300), frame, opts)[0]?.tier;
  assert.equal(tierAt(150), 'top'); // 100 ex and more: NeverSink's S
  assert.equal(tierAt(20), 'high');
  assert.equal(tierAt(5), 'mid');
  assert.equal(tierAt(2.4), 'low');
  assert.equal(tierAt(1.5), null); // shown, below the filter's tiers
  const unique = planBadges([sceptreLine], dict, frameWithText(UNIQUE_TEXT, sceptreBox), opts);
  assert.equal(unique[0].tier, 'top'); // a range takes its top: 57 to 198 ex
});

test('coordinates are divided by the scale factor', () => {
  const badge = { x: 150, y: 90, h: 30, text: '4,3', unit: 'ex' };
  assert.deepEqual(toDip(badge, 1.5, { x: 10, y: 20 }), { x: 110, y: 80, h: 20, text: '4,3', unit: 'ex' });
});

test('badge text is 1.6 times the height of the line read, 18 px at least', () => {
  assert.equal(badgeFont(20), 32);
  assert.equal(badgeFont(8), 18);
});

test('the area of a badge covers its text and its icon', () => {
  const area = badgeArea({ x: 100, y: 50, h: 20, text: '57–200', unit: 'ex' });
  const font = 32;
  assert.ok(area.x <= 100 && area.x + area.w >= 100 + (6 * 0.6 + 1.1 + 0.9) * font, JSON.stringify(area));
  assert.ok(area.y <= 50 - 0.7 * font && area.y + area.h >= 50 + 0.7 * font, JSON.stringify(area));
});
