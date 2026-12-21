import { test } from 'node:test';
import assert from 'node:assert/strict';

import { isUniqueLabel } from '../src/core/badges.js';
import { FILTER_FILE, buildFilter, tierFor } from '../src/core/filter.js';

const market = {
  exaltedPerDivine: 300,
  stackables: [
    { name: 'Perfect Exalted Orb', divine: 2.2 },
    { name: 'Divine Orb', divine: 1 },
    { name: 'Essence of Hysteria', divine: 0.1 },
    { name: 'Greater Exalted Orb', divine: 0.023 },
    { name: 'Vaal Orb', divine: 0.0144 },
    { name: 'Orb of Alchemy', divine: 0.0036 },
    { name: 'Uncut Skill Gem (Level 20)', divine: 3.1, base: 'Uncut Skill Gem', level: 20 },
    { name: 'Bad "Quote"', divine: 5 },
  ],
  uniqueBases: [
    { base: 'Shrine Sceptre', min: 0.05, max: 0.2 },
    { base: 'Torment Club', min: 0.001, max: 0.002 },
  ],
};
const opts = { league: 'Conquerors of Wraeclast', date: new Date(2026, 11, 21, 20, 15) };

/** The blocks that contain every needle, each from its Show line to the next blank line. */
function blocksWith(text, ...needles) {
  return text.split(/\n\s*\n/).filter((b) => needles.every((n) => b.includes(n)));
}
const blockWith = (text, ...needles) => blocksWith(text, ...needles)[0] ?? '';

const KEYWORDS = new Set(['Show', 'BaseType', 'Rarity', 'GemLevel', 'StackSize', 'SetFontSize', 'SetTextColor', 'SetBorderColor',
  'SetBackgroundColor', 'PlayAlertSound', 'PlayEffect', 'MinimapIcon']);
const COLOURS = new Set(['Red', 'Green', 'Blue', 'Brown', 'White', 'Yellow', 'Cyan', 'Grey', 'Orange', 'Pink', 'Purple']);
const SHAPES = new Set(['Circle', 'Diamond', 'Hexagon', 'Square', 'Star', 'Triangle', 'Cross', 'Moon', 'Raindrop', 'Kite',
  'Pentagon', 'UpsideDownHouse']);

test("items are sorted into tiers on NeverSink's scale", () => {
  assert.equal(tierFor(0.34, 300), 'top'); // 102 ex
  assert.equal(tierFor(0.06, 300), 'high'); // 18 ex
  assert.equal(tierFor(0.02, 300), 'mid'); // 6 ex
  assert.equal(tierFor(0.01, 300), 'low'); // 3 ex
  assert.equal(tierFor(0.005, 300), null); // 1.5 ex
});

test('each tier block lists its base types with ==', () => {
  const out = buildFilter(market, opts);
  assert.match(out, /Show # poe2-prix top\n\tBaseType == "Divine Orb" "Perfect Exalted Orb"\n/);
  const top = blockWith(out, 'BaseType == "Divine Orb"');
  const has = (block, lines) => {
    for (const line of lines) assert.ok(block.includes(`\t${line}`), line);
  };
  // NeverSink's currency tiers S, A, B and C: its colours, sounds, beams and minimap icons
  has(top, ['SetFontSize 45', 'SetTextColor 255 0 0 255', 'SetBorderColor 255 0 0 255',
    'SetBackgroundColor 255 255 255 255', 'PlayAlertSound 6 300', 'PlayEffect Red', 'MinimapIcon 0 Red Star']);
  has(blockWith(out, '"Essence of Hysteria"\n\tStackSize <= 3'), ['SetFontSize 45', 'SetTextColor 255 255 255 255',
    'SetBackgroundColor 245 105 90 255', 'PlayAlertSound 1 300', 'PlayEffect Red', 'MinimapIcon 0 Red Circle']);
  has(blockWith(out, '"Greater Exalted Orb"\n\tStackSize <= 2'), ['SetFontSize 42', 'SetTextColor 0 0 0 255',
    'SetBackgroundColor 245 105 90 255', 'PlayAlertSound 2 300', 'PlayEffect Yellow', 'MinimapIcon 1 Yellow Circle']);
  has(blockWith(out, '"Vaal Orb"\n\tStackSize <= 1'), ['SetFontSize 42', 'SetTextColor 0 0 0 255',
    'SetBackgroundColor 245 139 87 255', 'PlayAlertSound 2 300', 'PlayEffect White', 'MinimapIcon 1 Yellow Circle']);
});

test("unique bases get Rarity Unique and NeverSink's unique styles", () => {
  const block = blockWith(buildFilter(market, opts), '"Shrine Sceptre"');
  for (const line of ['Rarity Unique', 'SetFontSize 45', 'SetTextColor 255 255 255 255', 'SetBorderColor 255 255 255 255',
    'SetBackgroundColor 188 96 37 255', 'PlayAlertSound 1 300', 'PlayEffect Red', 'MinimapIcon 0 Yellow Star']) {
    assert.ok(block.includes(`\t${line}`), line);
  }
});

test('the screen reader recognises every unique style the filter writes', () => {
  const tiers = {
    ...market,
    uniqueBases: [0.5, 0.1, 0.03, 0.01].map((max, i) => ({ base: `Base ${i}`, min: max, max })),
  };
  const colour = (block, keyword) => block.match(new RegExp(`${keyword} (\\d+) (\\d+) (\\d+)`))?.slice(1).map(Number);
  const blocks = blocksWith(buildFilter(tiers, opts), 'Rarity Unique');
  assert.equal(blocks.length, 4);
  for (const block of blocks) {
    const label = { text: colour(block, 'SetTextColor'), bg: colour(block, 'SetBackgroundColor') ?? [12, 10, 8] };
    assert.ok(isUniqueLabel(label), block);
  }
});

test('the lowest unique tier keeps the game background, like NeverSink', () => {
  const cheap = { ...market, uniqueBases: [{ base: 'Torment Club', min: 0.01, max: 0.01 }] };
  const block = blockWith(buildFilter(cheap, opts), '"Torment Club"');
  assert.ok(block.includes('\tSetTextColor 188 96 37 255'));
  assert.ok(block.includes('\tPlayAlertSound 3 300'));
  assert.ok(block.includes('\tMinimapIcon 2 Brown Star'));
  assert.equal(/SetBackgroundColor|SetBorderColor/.test(block), false);
});

test('uncut gems use base type and gem level, like NeverSink', () => {
  const block = blockWith(buildFilter(market, opts), '"Uncut Skill Gem"');
  assert.match(block, /\tBaseType == "Uncut Skill Gem"\n\tGemLevel == 20\n/);
  assert.ok(block.includes('\tSetFontSize 45'));
});

test('a stack is priced whole', () => {
  const exalted = { exaltedPerDivine: 300, stackables: [{ name: 'Exalted Orb', divine: 1 / 300 }], uniqueBases: [] };
  const out = buildFilter(exalted, opts);
  const low = blockWith(out, 'StackSize >= 2\n\tStackSize <= 4');
  assert.ok(low.includes('BaseType == "Exalted Orb"') && low.includes('SetBackgroundColor 245 139 87 255'), low);
  assert.ok(blockWith(out, 'StackSize >= 5\n\tStackSize <= 14').includes('PlayEffect Yellow'));
  assert.ok(blockWith(out, 'StackSize >= 15\n\tStackSize <= 99').includes('PlayAlertSound 1 300'));
  const top = blockWith(out, 'StackSize >= 100');
  assert.ok(top.includes('PlayAlertSound 6 300') && !top.includes('StackSize <='), top);
  assert.equal(/Exalted Orb"\n\tSet/.test(out), false); // a single orb (1 ex) is left to the base filter
});

/** Our part of the filter, without the base filter copied after it. */
const ours = (out) => out.split('# Filtre de base')[0];

const neverSink = [
  '#Online Item Filter',
  'Show # $type->currency $tier->s !apex_stier',
  '\tBaseType == "Orb of Annulment"',
  'Show # $type->currency->splinter $tier->t1 !apex_stier',
  '\tStackSize >= 20',
  '\tBaseType == "Simulacrum Splinter"',
  'Show # $type->currency $tier->c !currency_c',
  '\tBaseType == "Chaos Orb" "Simulacrum Splinter"',
  'Hide # $type->currency $tier->exhide !utility_minimize',
  '\tBaseType == "Glassblower\'s Bauble"',
  'Show # $type->uniques $tier->multispecial !uniques_x',
  '\tRarity Unique',
  '\tBaseType == "Shrine Sceptre"',
].join('\r\n');
const nsMarket = {
  exaltedPerDivine: 300,
  stackables: [
    { name: 'Orb of Annulment', divine: 0.2 }, // 60 ex: NeverSink's S already
    { name: 'Chaos Orb', divine: 0.04 }, // 12 ex: NeverSink's c, raised
    { name: "Glassblower's Bauble", divine: 0.01 }, // 3 ex: hidden by NeverSink
    { name: 'Simulacrum Splinter', divine: 8.5 / 300 },
  ],
  uniqueBases: [{ base: 'Shrine Sceptre', min: 0.01, max: 2 }],
};
const withNeverSink = (market) => buildFilter(market, { ...opts, baseText: neverSink, baseName: 'NeverSink' });

test("an item is never shown below NeverSink's tier", () => {
  const out = ours(withNeverSink(nsMarket));
  assert.equal(out.includes('Orb of Annulment'), false);
  assert.ok(blockWith(out, '"Chaos Orb"', '\tStackSize <= 1').includes('PlayEffect Yellow')); // its b
});

test('an item NeverSink hides is shown when it is worth it', () => {
  assert.ok(blockWith(ours(withNeverSink(nsMarket)), `"Glassblower's Bauble"\n\tStackSize <= 1`).includes('PlayEffect White'));
});

test("NeverSink's own looks are left alone", () => {
  assert.equal(ours(withNeverSink(nsMarket)).includes('Shrine Sceptre'), false); // several uniques on that base
});

test("NeverSink's stack tiers are kept", () => {
  const out = ours(withNeverSink(nsMarket));
  // 8.5 ex each: b alone, a from 2, S from 12 until NeverSink's own S at 20
  const top = blockWith(out, '"Simulacrum Splinter"\n\tStackSize >= 12');
  assert.ok(top.includes('StackSize <= 19') && top.includes('PlayAlertSound 6 300'), top);
  assert.equal(out.includes('StackSize >= 20'), false);
});

test('a filter without NeverSink tier tags holds nothing back', () => {
  const plainBase = 'Show\n\tBaseType == "Orb of Annulment"\n\tSetFontSize 45\n';
  const out = ours(buildFilter(nsMarket, { ...opts, baseText: plainBase, baseName: 'Mine.filter' }));
  assert.ok(out.includes('"Orb of Annulment"'));
});

test('below 2 ex, a single item is left to the base filter', () => {
  const out = buildFilter(market, opts);
  const alchemy = blocksWith(out, '"Orb of Alchemy"'); // 1.1 ex each
  assert.ok(alchemy.length > 0 && alchemy.every((b) => /StackSize >= \d/.test(b)), alchemy.join('\n\n'));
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
