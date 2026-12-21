import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildStatIndex, matchMod, templateOf } from '../src/core/stats.js';
import { baseTypesFrom, categoryForClass, isLocalCategory, resolveBaseType } from '../src/core/categories.js';
import { parseItem, parseModLine } from '../src/core/parse.js';
import { fixture, gzJson } from './helpers.js';

const index = buildStatIndex(gzJson('stats'));
const baseTypes = baseTypesFrom(gzJson('items'));
const mod = (line, source) => parseModLine(line, source);

test('templateOf replaces numbers and drops signs', () => {
  assert.equal(templateOf('+143 to Evasion Rating'), '# to Evasion Rating');
  assert.equal(templateOf('Adds 27 to 36 Fire Damage'), 'Adds # to # Fire Damage');
  assert.equal(templateOf('-10% to Cold Resistance'), '#% to Cold Resistance');
});

test('evasion on a ring is global, on an armour piece it is local', () => {
  assert.equal(matchMod(index, mod('+143 to Evasion Rating')).id, 'explicit.stat_2144192055');
  const local = matchMod(index, mod('+143 to Evasion Rating'), { local: true });
  assert.equal(local.id, 'explicit.stat_53045048');
  assert.equal(local.value, 143);
});

test('damage ranges compare on their average', () => {
  const m = matchMod(index, mod('Adds 27 to 36 Fire Damage'), { local: true });
  assert.ok(m.id.startsWith('explicit.stat_'));
  assert.equal(m.value, 31.5);
});

test('"reduced" without its own stat becomes a negative "increased"', () => {
  const m = matchMod(index, mod('48% reduced Duration of Bleeding on You'));
  assert.equal(m.id, 'explicit.stat_1692879867');
  assert.equal(m.value, -48);
});

test('option stats: enchant "Allocates" and Mageblood legacies', () => {
  const allocates = matchMod(index, mod('Allocates Doomsayer', 'enchant'));
  assert.deepEqual([allocates.id, allocates.option, allocates.value], ['enchant.stat_2954116742', '57190', null]);
  const legacy = matchMod(index, mod('Legacy of Gold'));
  assert.deepEqual([legacy.id, legacy.option], ['explicit.stat_264262054', '5']);
});

test('implicit, rune, skill and fractured groups', () => {
  assert.equal(matchMod(index, mod('+8% to all Elemental Resistances', 'implicit')).group, 'implicit');
  assert.equal(matchMod(index, mod('+20% to Fire Resistance', 'rune')).id, 'rune.stat_3372524247');
  assert.equal(matchMod(index, mod('Grants Skill: Level 20 Chaos Bolt')).id, 'skill.chaosbolt');
  assert.equal(matchMod(index, mod('+37% to Cold Resistance', 'fractured')).group, 'fractured');
});

test('singular and plural forms still match', () => {
  const arrow = matchMod(index, mod('Bow Attacks fire an additional Arrow', 'rune'));
  assert.deepEqual([arrow.id, arrow.value], ['rune.stat_3885405204', 1]);
  const slots = matchMod(index, mod('Has 2 Charm Slots', 'implicit'));
  assert.deepEqual([slots.id, slots.value], ['implicit.stat_1416292992', 2]);
});

test('unknown line gives null', () => {
  assert.equal(matchMod(index, mod('Countless souls scream in agonising harmony,')), null);
});

test('most explicit mods of the real rare fixtures are found', () => {
  const names = [
    'rare-item', 'rare-with-implicit', 'high-damage-rare-item', 'armour-high-value-rare-item',
    'wand-rare-item', 'two-implicit-item', 'new-explicit-type-definitions', 'spectre-inc-spirit',
    'bow-three-augments', 'item-all-the-modifier-types', 'high-crit-weapon',
  ];
  let total = 0;
  const missing = [];
  for (const n of names) {
    const item = parseItem(fixture(n));
    const local = isLocalCategory(categoryForClass(item.itemClass));
    for (const m of item.mods) {
      total += 1;
      if (!matchMod(index, m, { local })) missing.push(`${n}: ${m.text}`);
    }
  }
  // Report what is missing, and require at least 90 % found.
  assert.ok(missing.length / total <= 0.1, `${missing.length}/${total} not found:\n${missing.join('\n')}`);
});

test('categories and base types', () => {
  assert.equal(categoryForClass('Rings'), 'accessory.ring');
  assert.equal(categoryForClass('Body Armours'), 'armour.chest');
  assert.equal(categoryForClass('Nonsense'), null);
  assert.equal(isLocalCategory('weapon.bow'), true);
  assert.equal(isLocalCategory('accessory.ring'), false);
  assert.equal(resolveBaseType('Crackling Temple Maul of the Brute', baseTypes), 'Temple Maul');
  assert.equal(resolveBaseType('Sprouting Silver Charm of the Bountiful', baseTypes), 'Silver Charm');
  assert.equal(resolveBaseType('Nothing Here', baseTypes), null);
});
