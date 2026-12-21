import { test } from 'node:test';
import assert from 'node:assert/strict';

import { FILTER_FILE, buildFilter, tierFor } from '../src/core/filter.js';

const market = {
  exaltedPerDivine: 300,
  stackables: [
    { name: 'Perfect Exalted Orb', divine: 2.2 },
    { name: 'Divine Orb', divine: 1 },
    { name: 'Essence of Hysteria', divine: 0.73 },
    { name: 'Vaal Orb', divine: 0.0144 },
    { name: 'Orb of Alchemy', divine: 0.0036 },
    { name: 'Uncut Skill Gem (Level 20)', divine: 3.1, base: 'Uncut Skill Gem', level: 20 },
    { name: 'Bad "Quote"', divine: 5 },
  ],
  uniqueBases: [
    { base: 'Shrine Sceptre', min: 0.19, max: 0.66 },
    { base: 'Torment Club', min: 0.001, max: 0.002 },
  ],
};
const opts = { league: 'Conquerors of Wraeclast', date: new Date(2026, 11, 21, 20, 15) };

/** The block that contains `needle`, from its Show line to the next blank line. */
function blockWith(text, needle) {
  return text.split(/\n\s*\n/).find((b) => b.includes(needle)) ?? '';
}

const KEYWORDS = new Set(['Show', 'BaseType', 'Rarity', 'ItemLevel', 'SetFontSize', 'SetTextColor', 'SetBorderColor',
  'SetBackgroundColor', 'PlayAlertSound', 'PlayEffect', 'MinimapIcon']);
const COLOURS = new Set(['Red', 'Green', 'Blue', 'Brown', 'White', 'Yellow', 'Cyan', 'Grey', 'Orange', 'Pink', 'Purple']);
const SHAPES = new Set(['Circle', 'Diamond', 'Hexagon', 'Square', 'Star', 'Triangle', 'Cross', 'Moon', 'Raindrop', 'Kite',
  'Pentagon', 'UpsideDownHouse']);

test('items are sorted into tiers by price', () => {
  assert.equal(tierFor(1, 300), 'top');
  assert.equal(tierFor(0.1, 300), 'high');
  assert.equal(tierFor(0.01, 300), 'mid');
  assert.equal(tierFor(0.005, 300), null);
});

test('each tier block lists its base types with ==', () => {
  const out = buildFilter(market, opts);
  assert.match(out, /Show # poe2-prix top\n\tBaseType == "Divine Orb" "Perfect Exalted Orb"\n/);
  const top = blockWith(out, 'BaseType == "Divine Orb"');
  for (const line of ['SetFontSize 45', 'SetTextColor 200 20 30 255', 'SetBorderColor 200 20 30 255',
    'SetBackgroundColor 255 255 255 255', 'PlayAlertSound 6 300', 'PlayEffect Red', 'MinimapIcon 0 Red Star']) {
    assert.ok(top.includes(`\t${line}`), line);
  }
  const high = blockWith(out, '"Essence of Hysteria"');
  assert.ok(high.includes('\tSetBackgroundColor 217 101 28 255'));
  assert.ok(high.includes('\tPlayEffect Orange Temp'));
  const mid = blockWith(out, '"Vaal Orb"');
  assert.ok(mid.includes('\tSetTextColor 58 42 0 255'));
  assert.equal(/PlayEffect|PlayAlertSound|MinimapIcon/.test(mid), false);
});

test('unique bases get Rarity Unique and keep the unique text colour', () => {
  const block = blockWith(buildFilter(market, opts), '"Shrine Sceptre"');
  assert.ok(block.includes('\tRarity Unique'));
  assert.ok(block.includes('\tSetTextColor 175 96 37 255'));
  assert.ok(block.includes('\tSetBackgroundColor 30 15 5 255'));
  assert.ok(block.includes('\tPlayEffect Brown Temp'));
});

test('uncut gems use base type and item level', () => {
  const block = blockWith(buildFilter(market, opts), '"Uncut Skill Gem"');
  assert.match(block, /\tBaseType == "Uncut Skill Gem"\n\tItemLevel == 20\n/);
  assert.ok(block.includes('\tSetFontSize 45'));
});

test('below 2 ex nothing is written', () => {
  const out = buildFilter(market, opts);
  assert.equal(out.includes('Orb of Alchemy'), false);
  assert.equal(out.includes('Torment Club'), false);
});

test('names the trade site does not know are left out', () => {
  const knownBases = new Set(['Divine Orb', 'Essence of Hysteria', 'Uncut Skill Gem']);
  const out = buildFilter(market, { ...opts, knownBases });
  assert.match(out, /BaseType == "Divine Orb"\n/);
  assert.equal(out.includes('Perfect Exalted Orb'), false);
  assert.equal(out.includes('Shrine Sceptre'), false);
  assert.match(out, /BaseType == "Uncut Skill Gem"/);
});

test('names with a double quote are skipped', () => {
  assert.equal(buildFilter(market, opts).includes('Quote'), false);
});

test('our blocks come before the base filter', () => {
  const out = buildFilter(market, { ...opts, baseText: 'Show\n\tRarity Rare\n', baseName: 'NeverSink.filter' });
  assert.ok(out.lastIndexOf('# poe2-prix') < out.indexOf('Rarity Rare'));
  assert.match(out, /# Filtre de base : NeverSink\.filter/);
});

test('base filter is appended without its BOM', () => {
  const out = buildFilter(market, { ...opts, baseText: '\uFEFFShow\r\n\tRarity Rare\r\n', baseName: 'NeverSink.filter' });
  assert.equal(out.includes('\uFEFF'), false);
  assert.match(out, /Show\r\n\tRarity Rare/);
});

test('every line uses a known keyword', () => {
  const ours = buildFilter(market, opts);
  for (const raw of ours.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const [keyword, ...args] = line.split('#')[0].trim().split(/\s+/);
    assert.ok(KEYWORDS.has(keyword), `unknown keyword in: ${line}`);
    if (keyword === 'PlayEffect') assert.ok(COLOURS.has(args[0]) && (!args[1] || args[1] === 'Temp'), line);
    if (keyword === 'MinimapIcon') assert.ok(['0', '1', '2'].includes(args[0]) && COLOURS.has(args[1]) && SHAPES.has(args[2]), line);
    if (keyword === 'SetFontSize') assert.ok(Number(args[0]) >= 1 && Number(args[0]) <= 45, line);
    if (keyword.startsWith('Set') && keyword.endsWith('Color')) {
      assert.equal(args.length, 4, line);
      assert.ok(args.every((n) => Number.isInteger(Number(n)) && Number(n) >= 0 && Number(n) <= 255), line);
    }
    if (keyword === 'PlayAlertSound') assert.ok(Number(args[0]) >= 1 && Number(args[0]) <= 16 && Number(args[1]) <= 300, line);
  }
});

test('header says the file is rewritten', () => {
  const head = buildFilter(market, opts).split('\n').slice(0, 4).join('\n');
  assert.match(head, /Conquerors of Wraeclast/);
  assert.match(head, /21\/12\/2026 20:15/);
  assert.match(head, /réécrit par poe2-prix/);
  assert.equal(FILTER_FILE, 'poe2-prix.filter');
});
