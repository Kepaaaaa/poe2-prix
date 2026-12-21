import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boundFor, buildTradeBody, planCheck } from '../src/core/query.js';
import { buildStatIndex } from '../src/core/stats.js';
import { baseTypesFrom } from '../src/core/categories.js';
import { parseItem } from '../src/core/parse.js';
import { fixture, gzJson } from './helpers.js';

const ctx = { index: buildStatIndex(gzJson('stats')), baseTypes: baseTypesFrom(gzJson('items')) };
const plan = (name, extra = {}) => planCheck(parseItem(fixture(name)), { ...ctx, ...extra });
const statFilters = (p) => p.body.query.stats?.[0].filters ?? [];

test('boundFor keeps 85 % of the value, rounded towards a wider search', () => {
  assert.deepEqual(boundFor(143, 85), { min: 121 });
  assert.deepEqual(boundFor(4.95, 85), { min: 4.2 });
  assert.deepEqual(boundFor(-48, 85), { max: -40 });
});

test('rare ring: category, non-unique, every mod at 85 %', () => {
  const p = plan('rare-with-implicit');
  assert.equal(p.kind, 'trade');
  assert.equal(p.title, 'Rune Loop, Prismatic Ring');
  assert.deepEqual(p.body.query.filters.type_filters.filters, {
    category: { option: 'accessory.ring' },
    rarity: { option: 'nonunique' },
  });
  assert.equal(p.body.query.type, undefined);
  assert.equal(p.body.query.status.option, 'online');
  assert.deepEqual(p.body.sort, { price: 'asc' });
  const evasion = statFilters(p).find((f) => f.id === 'explicit.stat_2144192055');
  assert.deepEqual(evasion.value, { min: 121 });
  assert.equal(statFilters(p).length, 5);
  const light = p.criteria.find((c) => c.label.startsWith('5% increased Light Radius'));
  assert.equal(light.enabled, false, 'filler mods are offered but switched off');
});

test('a switched-off criterion leaves the search body', () => {
  const p = plan('rare-with-implicit');
  const key = p.criteria.find((c) => c.statId === 'explicit.stat_2144192055').key;
  const off = plan('rare-with-implicit', { toggled: { [key]: false } });
  assert.equal(statFilters(off).length, 4);
  assert.ok(!statFilters(off).some((f) => f.id === 'explicit.stat_2144192055'));
});

test('percent setting changes the minimums', () => {
  const p = plan('rare-with-implicit', { percent: 100 });
  assert.deepEqual(statFilters(p).find((f) => f.id === 'explicit.stat_2144192055').value, { min: 143 });
});

test('weapon: physical DPS criterion, local damage mods switched off by default', () => {
  const p = plan('bow-three-augments');
  const pdps = p.criteria.find((c) => c.key === 'pdps');
  // (288 + 534) / 2 × 1.27 = 521.97 → 521 → 85 % = 442
  assert.equal(pdps.min, 442);
  assert.equal(pdps.enabled, true);
  assert.deepEqual(p.body.query.filters.equipment_filters.filters.pdps, { min: 442 });
  const physMod = p.criteria.find((c) => c.label.startsWith('151% increased Physical Damage'));
  assert.equal(physMod.enabled, false);
  const rune = p.criteria.find((c) => c.label.startsWith('38% increased Physical Damage'));
  assert.equal(rune.enabled, false);
  const leech = p.criteria.find((c) => c.label.startsWith('Leeches'));
  assert.equal(leech.enabled, true);
});

test('armour: defence criteria, local defence mods switched off', () => {
  const p = plan('armour-high-value-rare-item');
  assert.deepEqual(p.body.query.filters.equipment_filters.filters.ar, { min: 2613 });
  const localArmour = p.criteria.find((c) => c.label.startsWith('103% increased Armour'));
  assert.equal(localArmour.enabled, false);
  const strength = p.criteria.find((c) => c.label.startsWith('+32 to Strength'));
  assert.equal(strength.enabled, true);
  const bleeding = p.criteria.find((c) => c.label.startsWith('48% reduced Duration'));
  assert.deepEqual([bleeding.max, bleeding.enabled], [-40, true]);
});

test('unique: name and type, modifiers offered but switched off, corruption kept', () => {
  const p = plan('mageblood');
  assert.equal(p.body.query.name, 'Mageblood');
  assert.equal(p.body.query.type, 'Utility Belt');
  assert.deepEqual(p.body.query.filters.type_filters.filters.rarity, { option: 'unique' });
  assert.deepEqual(p.body.query.filters.misc_filters.filters.corrupted, { option: 'false' });
  assert.equal(p.body.query.stats, undefined);
  assert.ok(p.criteria.length > 0);
  assert.ok(p.criteria.every((c) => !c.enabled));
  const legacy = p.criteria.find((c) => c.label === 'Legacy of Gold');
  const on = plan('mageblood', { toggled: { [legacy.key]: true } });
  assert.deepEqual(statFilters(on), [{ id: 'explicit.stat_264262054', value: { option: 5 }, disabled: false }]);
});

test('gem: name, gem level', () => {
  const p = plan('meta-skill-gem');
  assert.equal(p.body.query.type, 'Mirage Archer');
  assert.deepEqual(p.body.query.filters.misc_filters.filters.gem_level, { min: 14 });
});

test('currency: poe.ninja with the stack size, trade search as fallback', () => {
  const p = plan('reconstructed-exalted-orb');
  assert.equal(p.kind, 'ninja');
  assert.equal(p.name, 'Exalted Orb');
  assert.equal(p.quantity, 3);
  assert.equal(p.fallback.kind, 'trade');
  assert.equal(p.fallback.body.query.type, 'Exalted Orb');
  const uncut = plan('uncut-skill-gem');
  assert.equal(uncut.kind, 'ninja');
  assert.equal(uncut.name, 'Uncut Skill Gem (Level 19)');
});

test('normal and unidentified items search their base and item level', () => {
  const normal = plan('normal-item');
  assert.equal(normal.body.query.type, 'Divine Crown');
  assert.deepEqual(normal.body.query.filters.type_filters.filters.ilvl, { min: 81 });
  const unid = plan('unidentified-base');
  assert.equal(unid.body.query.type, 'Volatile Wand');
  assert.deepEqual(unid.body.query.filters.misc_filters.filters.identified, { option: 'false' });
});

test('magic item: base type found inside the name', () => {
  const p = plan('magic-item');
  assert.equal(p.title, 'Crackling Temple Maul of the Brute, Temple Maul');
  assert.equal(p.canFixBase, true);
  const fixed = plan('magic-item', { fixBase: true });
  assert.equal(fixed.body.query.type, 'Temple Maul');
});

test('waystone: base (with its tier) fixed by default', () => {
  const p = plan('rare-map');
  assert.equal(p.body.query.type, 'Waystone (Tier 14)');
  assert.deepEqual(p.body.query.filters.type_filters.filters.category, { option: 'map.waystone' });
});

test('buildTradeBody leaves out stats when nothing is enabled', () => {
  const body = buildTradeBody({ type: 'Exalted Orb' }, [{ key: 'x', statId: 'a', min: 1, enabled: false }]);
  assert.deepEqual(body, { query: { status: { option: 'online' }, type: 'Exalted Orb' }, sort: { price: 'asc' } });
});

test('a value of 1 keeps a minimum of 1', () => {
  assert.deepEqual(boundFor(1, 85), { min: 1 });
  assert.deepEqual(boundFor(0.5, 85), { min: 0.4 });
});

test('weapon implicits come with the base: switched off by default', () => {
  const p = plan('bow-three-augments');
  const implicit = p.criteria.find((c) => c.label.startsWith('50% reduced Projectile Range'));
  assert.equal(implicit.enabled, false);
  assert.match(p.criteria.find((c) => c.key === 'edps').label, /\(88,3\)$/);
});

test('relaxed body asks for any N-1 of the N enabled modifiers', () => {
  const p = plan('rare-with-implicit');
  assert.equal(p.relaxed.of, 5);
  assert.equal(p.relaxed.atLeast, 4);
  const group = p.relaxed.body.query.stats[0];
  assert.equal(group.type, 'count');
  assert.deepEqual(group.value, { min: 4 });
  assert.equal(group.filters.length, 5);
  assert.deepEqual(p.relaxed.body.query.filters, p.body.query.filters);
  assert.equal(plan('mageblood').relaxed, null, 'nothing to relax without enabled modifiers');
});
