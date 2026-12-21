import { test } from 'node:test';
import assert from 'node:assert/strict';

import { buildDictionary, findNames, maxEdits, normalize } from '../src/core/labels.js';

const market = {
  exaltedPerDivine: 300,
  stackables: [
    { name: "Gemcutter's Prism", divine: 0.003 },
    { name: 'Exalted Orb', divine: 1 / 300 },
    { name: 'Greater Exalted Orb', divine: 0.024 },
    { name: 'Divine Orb', divine: 1 },
    { name: 'Chaos Orb', divine: 0.04 },
    { name: 'Vaal Orb', divine: 0.0144 },
    { name: 'Veal Orb', divine: 0.5 }, // made-up twin of Vaal Orb, for the tie
    { name: 'Uncut Skill Gem (Level 19)', divine: 1, base: 'Uncut Skill Gem', level: 19 },
    { name: 'Uncut Skill Gem (Level 20)', divine: 3, base: 'Uncut Skill Gem', level: 20 },
  ],
  uniqueBases: [{ base: 'Ruby', min: 0.1, max: 0.2 }],
};
const dict = buildDictionary(market);
const names = (words) => findNames(words, dict).map((m) => m.entry.name);

test('names are normalized', () => {
  assert.equal(normalize('Gemcutter’s  Prism!'), 'GEMCUTTERS PRISM');
  assert.equal(normalize('Uncut Skill Gem (Level 19)'), 'UNCUT SKILL GEM LEVEL 19');
});

test('tolerance grows with the length of the name', () => {
  assert.equal(maxEdits(4), 0);
  assert.equal(maxEdits(5), 1);
  assert.equal(maxEdits(16), 2);
});

test('entries know their kind and price', () => {
  const ruby = dict.entries.find((e) => e.name === 'Ruby');
  assert.deepEqual({ kind: ruby.kind, min: ruby.min, max: ruby.max }, { kind: 'uniqueBase', min: 0.1, max: 0.2 });
  const divine = dict.entries.find((e) => e.key === 'DIVINE ORB');
  assert.deepEqual({ kind: divine.kind, divine: divine.divine }, { kind: 'stackable', divine: 1 });
});

test('OCR slip is corrected', () => {
  assert.equal(names(["GEMCUITER'S", 'PRISM'])[0], "Gemcutter's Prism");
});

test('longest name wins', () => {
  assert.deepEqual(names(['GREATER', 'EXALTED', 'ORB']), ['Greater Exalted Orb']);
});

test('two labels on one line are both found', () => {
  assert.deepEqual(names(['DIVINE', 'ORB', 'CHAOS', 'ORB']), ['Divine Orb', 'Chaos Orb']);
});

test('a lone ORB is not a name', () => {
  assert.deepEqual(names(['ORB']), []);
  assert.deepEqual(names(['WTB', 'DIVINE', 'ORB', '50']), ['Divine Orb']);
});

test('a match gives the words it covers', () => {
  const [m] = findNames(['WTB', 'DIVINE', 'ORB', '50'], dict);
  assert.deepEqual({ start: m.start, end: m.end }, { start: 1, end: 3 });
});

test('short names need an exact match', () => {
  assert.deepEqual(names(['RUBI']), []);
  assert.deepEqual(names(['RUBY']), ['Ruby']);
});

test('a tie between two names gives nothing', () => {
  assert.deepEqual(names(['VXAL', 'ORB']), []);
  assert.deepEqual(names(['VAAL', 'ORB']), ['Vaal Orb']);
});

test('gem with level matches the full name', () => {
  assert.deepEqual(names(['UNCUT', 'SKILL', 'GEM', '(LEVEL', '19)']), ['Uncut Skill Gem (Level 19)']);
});

test('a gem level must be read exactly', () => {
  assert.deepEqual(names(['UNCUT', 'SKILL', 'GEM', '(LEVEL', '17)']), []);
  assert.deepEqual(names(['UNCUT', 'SKILL', 'GEM']), []);
});
