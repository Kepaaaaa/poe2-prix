import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isItemText, parseItem, parseModLine } from '../src/core/parse.js';
import { fixture } from './helpers.js';

test('ignores text that is not an item', () => {
  assert.equal(isItemText('hello'), false);
  assert.equal(parseItem('Rarity: Rare'), null);
  assert.equal(parseItem(''), null);
});

test('rare bow: header, weapon properties, advanced mods', () => {
  const item = parseItem(fixture('rare-item'));
  assert.equal(item.itemClass, 'Bows');
  assert.equal(item.rarity, 'Rare');
  assert.equal(item.name, 'Oblivion Strike');
  assert.equal(item.baseType, 'Rider Bow');
  assert.equal(item.itemLevel, 80);
  assert.deepEqual(item.properties.physical, [36, 61]);
  assert.deepEqual(item.properties.elemental, [[27, 36], [9, 13], [5, 82]]);
  assert.equal(item.properties.aps, 1.2);
  assert.equal(item.properties.crit, 5);
  assert.deepEqual(item.mods.map((m) => m.text), [
    'Adds 5 to 82 Lightning Damage',
    'Adds 27 to 36 Fire Damage',
    'Adds 9 to 13 Cold Damage',
    '+57 to Accuracy Rating',
    '15% increased Light Radius',
  ]);
  assert.deepEqual(item.mods[1].values, [27, 36]);
  assert.ok(item.mods.every((m) => m.source === 'explicit'));
});

test('advanced values strip roll ranges, thousands separators and unscalable markers', () => {
  const crossbow = parseItem(fixture('high-damage-rare-item'));
  assert.deepEqual(crossbow.properties.physical, [414, 1043]);
  assert.equal(crossbow.quality, 29);
  const map = parseItem(fixture('rare-map'));
  const curse = map.mods.find((m) => m.text.startsWith('Players are periodically Cursed'));
  assert.equal(curse.text, 'Players are periodically Cursed with Elemental Weakness');
  assert.deepEqual(parseModLine('+143(124-151) to Evasion Rating').values, [143]);
  assert.deepEqual(parseModLine('48(50-46)% reduced Duration of Bleeding on You').values, [48]);
  assert.deepEqual(parseModLine('+4.95(4.41-5)% to Critical Hit Chance').values, [4.95]);
});

test('simple and advanced copies of the same ring give the same mods', () => {
  const advanced = parseItem(fixture('rare-with-implicit'));
  const simple = parseItem(fixture('reconstructed-simple-ring'));
  const view = (i) => i.mods.map((m) => [m.text, m.source, m.values]);
  assert.deepEqual(view(simple), view(advanced));
  assert.deepEqual(advanced.mods[0], {
    text: '+8% to all Elemental Resistances',
    source: 'implicit',
    values: [8],
  });
});

test('modifier origins: rune, enchant, implicit, skill, fractured, desecrated', () => {
  const item = parseItem(fixture('item-all-the-modifier-types'));
  const bySource = (s) => item.mods.filter((m) => m.source === s).map((m) => m.text);
  assert.deepEqual(bySource('enchant'), ['45% increased Elemental Damage with Attacks']);
  assert.deepEqual(bySource('rune'), ['18% increased Physical Damage', 'Gain 30 Mana per enemy killed']);
  assert.deepEqual(bySource('implicit'), ['Loads an additional bolt']);
  assert.deepEqual(bySource('skill'), ['Grants Skill: Level 18 Cackling Companions']);
  assert.deepEqual(bySource('fractured'), ['Adds 10 to 273 Lightning Damage']);
  assert.deepEqual(bySource('desecrated'), ['Gain 21 Mana per enemy killed']);
  assert.equal(item.corrupted, true);
  assert.equal(item.fractured, true);
  assert.deepEqual(item.properties.elemental, [[10, 273]]);
});

test('line suffixes (desecrated), (fractured) override the header', () => {
  const item = parseItem(fixture('high-damage-rare-item'));
  const flaring = item.mods.find((m) => m.text === 'Adds 54 to 94 Physical Damage');
  assert.equal(flaring.source, 'desecrated');
  const speed = item.mods.find((m) => m.text === '25% increased Attack Speed');
  assert.equal(speed.source, 'fractured');
});

test('magic item keeps its full name and no base type', () => {
  const item = parseItem(fixture('magic-item'));
  assert.equal(item.rarity, 'Magic');
  assert.equal(item.name, 'Crackling Temple Maul of the Brute');
  assert.equal(item.baseType, null);
  assert.equal(item.itemLevel, 32);
});

test('normal item drops the Superior prefix', () => {
  const item = parseItem(fixture('normal-item'));
  assert.equal(item.baseType, 'Divine Crown');
  assert.equal(item.properties.armour, 174);
  assert.equal(item.properties.energyShield, 60);
  assert.equal(item.quality, 9);
});

test('unique item: name, base and flavour text kept apart from properties', () => {
  const item = parseItem(fixture('mageblood'));
  assert.equal(item.rarity, 'Unique');
  assert.equal(item.name, 'Mageblood');
  assert.equal(item.baseType, 'Utility Belt');
  assert.ok(item.mods.some((m) => m.text === 'Legacy of Gold'));
  assert.ok(item.mods.some((m) => m.text.startsWith('All Mage')));
});

test('unidentified rare only has its base', () => {
  const item = parseItem(fixture('unidentified-base'));
  assert.equal(item.unidentified, true);
  assert.equal(item.name, null);
  assert.equal(item.baseType, 'Volatile Wand');
  assert.equal(item.itemLevel, 69);
});

test('meta gem without item class', () => {
  const text = fixture('meta-skill-gem');
  assert.ok(text.startsWith('Rarity: Gem'));
  assert.equal(isItemText(text), true);
  const item = parseItem(text);
  assert.equal(item.itemClass, null);
  assert.equal(item.rarity, 'Gem');
  assert.equal(item.name, 'Mirage Archer');
  assert.equal(item.gemLevel, 14);
});

test('uncut gem is a currency-like item', () => {
  const item = parseItem(fixture('uncut-skill-gem'));
  assert.equal(item.rarity, 'Currency');
  assert.equal(item.baseType, 'Uncut Skill Gem (Level 19)');
});

test('currency stack size', () => {
  const item = parseItem(fixture('reconstructed-exalted-orb'));
  assert.equal(item.itemClass, 'Stackable Currency');
  assert.equal(item.name, 'Exalted Orb');
  assert.deepEqual(item.stackSize, { value: 3, max: 5000 });
});

test('armour, jewellery and waystone fixtures', () => {
  const chest = parseItem(fixture('armour-high-value-rare-item'));
  assert.equal(chest.properties.armour, 3075);
  assert.equal(chest.note, '~b/o 10 divine');
  assert.ok(chest.mods.some((m) => m.text === '48% reduced Duration of Bleeding on You'));

  const amulet = parseItem(fixture('new-explicit-type-definitions'));
  assert.deepEqual(
    amulet.mods.filter((m) => m.source === 'enchant').map((m) => m.text),
    ['Allocates Cooked'],
  );
  assert.equal(amulet.mods.find((m) => m.text === '+37% to Cold Resistance').source, 'fractured');
  assert.equal(amulet.mods.find((m) => m.text.includes('Fire and Chaos')).source, 'desecrated');

  const map = parseItem(fixture('rare-map'));
  assert.equal(map.itemClass, 'Waystones');
  assert.equal(map.mapTier, 14);

  const belt = parseItem(fixture('two-implicit-item'));
  assert.equal(belt.mods.filter((m) => m.source === 'implicit').length, 2);
});

test('Windows line endings are accepted', () => {
  const item = parseItem(fixture('rare-item').replace(/\n/g, '\r\n'));
  assert.equal(item.baseType, 'Rider Bow');
  assert.equal(item.mods.length, 5);
});

test('every real fixture parses without throwing', async () => {
  const { readdirSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const dir = fileURLToPath(new URL('./fixtures/items/', import.meta.url));
  for (const f of readdirSync(dir)) {
    const item = parseItem(fixture(f.replace(/\.txt$/, '')));
    assert.ok(item, f);
    assert.ok(item.rarity, f);
  }
});
