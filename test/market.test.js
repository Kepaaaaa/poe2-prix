import { test } from 'node:test';
import assert from 'node:assert/strict';

import { buildMarket, gemLevel, groupUniques } from '../src/core/market.js';
import { NINJA_UNIQUE_TYPES, NinjaClient, buildPriceBook } from '../src/core/ninja.js';
import { ninjaCurrency } from './helpers.js';

const u = (name, baseType, primaryValue, extra = {}) => ({
  name,
  baseType,
  primaryValue,
  listingCount: 10,
  corrupted: false,
  ...extra,
});

const gems = {
  core: { primary: 'divine', rates: { exalted: 300 } },
  items: [{ id: 'g20', name: 'Uncut Skill Gem (Level 20)', image: 'https://x/gem.webp' }],
  lines: [{ id: 'g20', primaryValue: 3 }],
};

test('unique lines are grouped by base with min and max', () => {
  const m = groupUniques([u('A', 'Shrine Sceptre', 0.66), u('B', 'Shrine Sceptre', 0.19), u('C', 'Torment Club', 0.07)]);
  assert.deepEqual(m.get('Shrine Sceptre'), { min: 0.19, max: 0.66 });
  assert.deepEqual(m.get('Torment Club'), { min: 0.07, max: 0.07 });
});

test('corrupted and thin unique lines are left out', () => {
  const m = groupUniques([u('A', 'X', 5, { corrupted: true }), u('B', 'X', 1, { listingCount: 2 }), u('C', 'X', 0.5)]);
  assert.deepEqual(m.get('X'), { min: 0.5, max: 0.5 });
});

test('unique lines without a price are left out', () => {
  const m = groupUniques([u('A', 'Y', 0), u('B', 'Y', null)]);
  assert.equal(m.has('Y'), false);
});

test('gem names give base and level', () => {
  assert.deepEqual(gemLevel('Uncut Skill Gem (Level 20)'), { base: 'Uncut Skill Gem', level: 20 });
  assert.equal(gemLevel('Divine Orb'), null);
});

test('price book lists items with images and the currency icons', () => {
  const currency = {
    ...ninjaCurrency,
    core: {
      ...ninjaCurrency.core,
      items: [
        { id: 'divine', name: 'Divine Orb', image: 'https://x/divine.webp' },
        { id: 'exalted', name: 'Exalted Orb', image: 'https://x/exalted.webp' },
      ],
    },
  };
  const book = buildPriceBook({ Currency: currency, UncutGems: gems });
  assert.deepEqual(book.icons, { divine: 'https://x/divine.webp', exalted: 'https://x/exalted.webp' });
  const gem = book.items.find((i) => i.name === 'Uncut Skill Gem (Level 20)');
  assert.deepEqual(gem, { name: 'Uncut Skill Gem (Level 20)', divine: 3, image: 'https://x/gem.webp' });
  assert.equal(book.items.find((i) => i.name === 'Divine Orb')?.divine, 1);
});

test('market keeps stackables with gem level and the exalted rate', () => {
  const book = buildPriceBook({ Currency: ninjaCurrency, UncutGems: gems });
  const market = buildMarket(book, [u('A', 'Shrine Sceptre', 0.66), u('B', 'Shrine Sceptre', 0.19)]);
  assert.equal(market.exaltedPerDivine, 300);
  const gem = market.stackables.find((s) => s.name === 'Uncut Skill Gem (Level 20)');
  assert.equal(gem.base, 'Uncut Skill Gem');
  assert.equal(gem.level, 20);
  assert.equal(gem.divine, 3);
  assert.equal(market.stackables.find((s) => s.name === 'Chaos Orb').base, undefined);
  assert.deepEqual(market.uniqueBases, [{ base: 'Shrine Sceptre', min: 0.19, max: 0.66 }]);
});

test('uniques are read type by type and a failing type is skipped', async () => {
  const asked = [];
  const fetch = async (url) => {
    const type = new URL(url).searchParams.get('type');
    asked.push(type);
    if (type === 'UniqueArmours') return { ok: false, status: 500 };
    return { ok: true, json: async () => ({ lines: [u(`${type} item`, 'Base', 1)] }) };
  };
  let sleeps = 0;
  const client = new NinjaClient({ fetch, sleep: async () => sleeps++ });
  const lines = await client.uniques('Conquerors of Wraeclast');
  assert.deepEqual(asked, NINJA_UNIQUE_TYPES);
  assert.equal(lines.length, NINJA_UNIQUE_TYPES.length - 1);
  assert.equal(lines.some((l) => l.name === 'UniqueArmours item'), false);
  assert.equal(sleeps, NINJA_UNIQUE_TYPES.length);
  assert.match(asked.join(), /UniqueWeapons/);
});
