import { test } from 'node:test';
import assert from 'node:assert/strict';

import { readBaseTiers } from '../src/core/base-tiers.js';

/** A NeverSink-like filter: tier tags in the Show line, its style name after "!". */
const neverSink = [
  '#Online Item Filter',
  '#name:NeverSink-2semistr-PoE2',
  'Show # $type->decorators $tier->x !gear_unstyled',
  '\tBaseType == "Chaos Orb"',
  '\tSetFontSize 30',
  '\tContinue',
  '',
  'Show # $type->currency->splinter $tier->t1 !fragments_splinter1',
  '\tStackSize >= 20',
  '\tClass == "Stackable Currency"',
  '\tBaseType == "Simulacrum Splinter"',
  'Show # %H8 $type->currency $tier->s !apex_stier',
  '\tClass == "Stackable Currency"',
  '\tBaseType == "Divine Orb" "Orb of Annulment"',
  '\tSetFontSize 45',
  '\tPlayAlertSound 6 300',
  'Show # $type->currency $tier->a !currency_a',
  '\tBaseType == "Orb of Chance"',
  'Show # $type->currency $tier->b !currency_b',
  '\tBaseType == "Chaos Orb"',
  'Show # $type->currency $tier->c !currency_c',
  '\tBaseType == "Exalted Orb" "Simulacrum Splinter"',
  'Hide # $type->currency $tier->exhide !utility_minimize',
  '\tBaseType == "Scroll of Wisdom"',
  'Show # $type->gems->uncut $tier->skill20 !apex_stier',
  '\tGemLevel >= 20',
  '\tBaseType "Uncut Skill Gem"',
  'Show # $type->gems->uncut $tier->spirit18 !typebased_gems2',
  '\tGemLevel 18',
  '\tBaseType "Uncut Spirit Gem"',
  '\tAreaLevel <= 79',
  'Show # $type->uniques $tier->exceptional !uniques_exceptional',
  '\tTwiceCorrupted True',
  '\tRarity Unique',
  '\tBaseType == "Shrine Sceptre"',
  'Show # $type->gear $tier->normal !gear_highlightdrop2',
  '\tRarity <= Rare',
  '\tBaseType == "Shrine Sceptre" "Heavy Belt"',
  'Show # $type->uniques $tier->multispecialhigh !uniques_x',
  '\tRarity Unique',
  '\tBaseType == "Heavy Belt"',
  'Show # $type->uniques $tier->t2 !uniques_a',
  '\tRarity Unique',
  '\tBaseType == "Shrine Sceptre"',
  'Show # $type->currency $tier->restex !utility_unknownitem',
  '\tClass == "Stackable Currency"',
].join('\r\n');

const tiers = readBaseTiers(neverSink);
const rank = (name, options) => tiers.forItem(name, options).rankAt(options?.stack ?? 1);

test('a filter without NeverSink tier tags holds nothing back', () => {
  assert.equal(readBaseTiers('Show\n\tBaseType == "Chaos Orb"\n\tSetFontSize 45\n'), null);
  assert.equal(readBaseTiers(''), null);
});

test('the S style and the a, b and c styles rank 4 to 1', () => {
  assert.equal(rank('Divine Orb'), 4);
  assert.equal(rank('Orb of Chance'), 3);
  assert.equal(rank('Chaos Orb'), 2); // the Continue block before it does not decide
  assert.equal(rank('Exalted Orb'), 1);
});

test('hidden or unlisted items rank 0', () => {
  assert.equal(rank('Scroll of Wisdom'), 0);
  assert.equal(rank('Mirror of Kalandra'), 0);
});

test('a style of its own is left alone', () => {
  assert.equal(rank('Heavy Belt', { unique: true }), Infinity);
});

test('stack sizes are read from the conditions', () => {
  assert.equal(rank('Simulacrum Splinter', { stack: 1 }), 1);
  assert.equal(rank('Simulacrum Splinter', { stack: 20 }), Infinity);
  assert.deepEqual(tiers.forItem('Simulacrum Splinter').stackBreaks, [20, 21]);
});

test('rarity is read for uniques', () => {
  // neither the twice corrupted block nor the rares' one: its tier 2
  assert.equal(rank('Shrine Sceptre', { unique: true }), 3);
});

test('gem level is compared, area level taken as late maps', () => {
  assert.equal(rank('Uncut Skill Gem', { gemLevel: 20 }), 4);
  assert.equal(rank('Uncut Skill Gem', { gemLevel: 19 }), 0);
  assert.equal(rank('Uncut Spirit Gem', { gemLevel: 18 }), 0); // AreaLevel <= 79 does not hold
});
