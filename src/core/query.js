// Turn a parsed item into a price check: either a poe.ninja lookup (stackable items)
// or a trade API search body with criteria the overlay can switch on and off.

import { categoryForClass, isLocalCategory, resolveBaseType } from './categories.js';
import { matchMod } from './stats.js';

// Weapon modifiers already counted by the DPS criterion.
const WEAPON_DPS_MODS =
  /^(#% increased Physical Damage|Adds # to # (Physical|Fire|Cold|Lightning) Damage|#% increased Attack Speed)$/;

// Filler modifiers that rarely move a price: offered, but switched off by default so that a
// rare item with six modifiers still finds comparable listings.
const FILLER_MODS = /^(#% increased Light Radius|# to Stun Threshold|#% reduced Attribute Requirements|#% increased Attribute Requirements)$/;

const SOURCE_LABEL = {
  implicit: 'implicite',
  rune: 'augment',
  enchant: 'enchantement',
  crafted: 'artisanal',
  fractured: 'fracturé',
  desecrated: 'profané',
  skill: 'compétence',
};

/** Minimum (or maximum, for negative values) kept by the search: percent of the item's value. */
export function boundFor(value, percent) {
  const p = percent / 100;
  const decimals = Number.isInteger(value) ? 0 : 1;
  const f = 10 ** decimals;
  if (value >= 0) {
    const min = Math.floor(value * p * f) / f;
    // "fires an additional Arrow" is 1: a minimum of 0 would not filter anything.
    return { min: value >= 1 && decimals === 0 ? Math.max(1, min) : min };
  }
  return { max: Math.ceil(value * p * f) / f };
}

function isStackable(item) {
  return item.rarity === 'Currency' || item.stackSize != null;
}

function avg([a, b]) {
  return (a + b) / 2;
}

function frNumber(n) {
  return n.toLocaleString('fr-BE', { maximumFractionDigits: 1 });
}

/**
 * @param {object} item ParsedItem from parse.js
 * @param {{index:Map, baseTypes:Set<string>, percent?:number, toggled?:Object<string,boolean>, fixBase?:boolean}} ctx
 */
export function planCheck(item, ctx) {
  const percent = ctx.percent ?? 85;
  const toggled = ctx.toggled ?? {};

  if (isStackable(item)) {
    const name = item.baseType ?? item.name;
    return {
      kind: 'ninja',
      title: name,
      name,
      quantity: item.stackSize?.value ?? 1,
      fallback: tradePlan(item, { title: name, base: { type: name }, criteria: [], percent, toggled }),
    };
  }

  const category = categoryForClass(item.itemClass);
  const baseType = item.baseType ?? resolveBaseType(item.name, ctx.baseTypes ?? new Set());
  const title = item.name && item.name !== baseType ? `${item.name}, ${baseType ?? '?'}` : (baseType ?? item.name ?? '?');

  if (item.rarity === 'Gem') {
    const criteria = [];
    if (item.gemLevel) {
      criteria.push({ key: 'gem_level', label: 'Niveau de gemme', min: item.gemLevel, filter: ['misc_filters', 'gem_level'], enabled: true });
    }
    if (item.quality > 0) {
      criteria.push({ key: 'quality', label: 'Qualité', min: item.quality, filter: ['type_filters', 'quality'], enabled: true });
    }
    return tradePlan(item, {
      title,
      base: { type: item.name, corrupted: item.corrupted },
      criteria,
      percent,
      toggled,
    });
  }

  if (item.rarity === 'Unique') {
    return tradePlan(item, {
      title,
      base: { name: item.name, type: baseType, rarity: 'unique', corrupted: item.corrupted },
      criteria: modCriteria(item, ctx.index, { category, percent, defaultOn: false }),
      percent,
      toggled,
    });
  }

  if (item.unidentified || item.rarity === 'Normal' || (item.mods.length === 0 && baseType)) {
    const criteria = [];
    if (item.itemLevel) {
      criteria.push({ key: 'ilvl', label: "Niveau d'objet", min: item.itemLevel, filter: ['type_filters', 'ilvl'], enabled: true });
    }
    const base = { type: baseType, rarity: item.rarity?.toLowerCase() };
    if (item.unidentified) base.identified = false;
    return tradePlan(item, { title, base, criteria, percent, toggled });
  }

  // Identified rare or magic item: compare its modifiers.
  const fixBaseDefault = /^(map|jewel|flask)/.test(category ?? '') || !category;
  const fixBase = ctx.fixBase ?? fixBaseDefault;
  const criteria = [
    ...propertyCriteria(item, category, percent),
    ...modCriteria(item, ctx.index, { category, percent, defaultOn: true }),
  ];
  return tradePlan(item, {
    title,
    base: { category, rarity: 'nonunique', type: fixBase ? baseType : undefined },
    criteria,
    percent,
    toggled,
    fixBase,
    canFixBase: Boolean(baseType && category),
  });
}

function propertyCriteria(item, category, percent) {
  const p = item.properties;
  const out = [];
  if (category?.startsWith('weapon') && p.aps) {
    const pdps = p.physical ? avg(p.physical) * p.aps : 0;
    const edps = p.elemental.reduce((s, r) => s + avg(r), 0) * p.aps;
    const dps = [
      { key: 'pdps', label: 'DPS physique', value: pdps },
      { key: 'edps', label: 'DPS élémentaire', value: edps },
    ].filter((d) => d.value > 0).sort((a, b) => b.value - a.value);
    dps.forEach((d, i) => {
      out.push({
        key: d.key,
        label: `${d.label} (${frNumber(d.value)})`,
        ...boundFor(Math.floor(d.value), percent),
        filter: ['equipment_filters', d.key],
        enabled: i === 0,
      });
    });
  }
  if (category?.startsWith('armour')) {
    for (const [key, label, value] of [
      ['ar', 'Armure', p.armour],
      ['ev', 'Évasion', p.evasion],
      ['es', "Bouclier d'énergie", p.energyShield],
    ]) {
      if (value) out.push({ key, label: `${label} (${value})`, ...boundFor(value, percent), filter: ['equipment_filters', key], enabled: true });
    }
  }
  return out;
}

function modCriteria(item, index, { category, percent, defaultOn }) {
  const local = isLocalCategory(category);
  const isWeapon = category?.startsWith('weapon');
  const isArmour = category?.startsWith('armour');
  const out = [];
  item.mods.forEach((mod, i) => {
    const label = SOURCE_LABEL[mod.source] ? `${mod.text} (${SOURCE_LABEL[mod.source]})` : mod.text;
    const m = index ? matchMod(index, mod, { local }) : null;
    if (!m) {
      // Descriptions and flavour text have no number: not worth showing.
      if (/\d/.test(mod.text)) out.push({ key: `mod:${i}`, label, unmatched: true, enabled: false });
      return;
    }
    const apiText = m.text.replace(/ \(Local\)$/, '');
    const covered = (isWeapon && WEAPON_DPS_MODS.test(apiText)) || (isArmour && m.local);
    const filler = FILLER_MODS.test(apiText);
    // Weapon and armour implicits come with the base, and the base is not fixed by default.
    const baseImplicit = mod.source === 'implicit' && local;
    const enabled =
      defaultOn && !covered && !filler && !baseImplicit && mod.source !== 'rune' && mod.source !== 'skill';
    const c = { key: `mod:${i}`, label, statId: m.id, enabled };
    if (m.option !== undefined) c.option = m.option;
    else if (m.value != null) Object.assign(c, boundFor(m.value, percent));
    out.push(c);
  });
  return out;
}

function tradePlan(item, { title, base, criteria, toggled, percent, fixBase, canFixBase }) {
  const final = criteria.map((c) =>
    c.unmatched || !(c.key in toggled) ? c : { ...c, enabled: Boolean(toggled[c.key]) },
  );
  const enabledStats = final.filter((c) => c.enabled && c.statId).length;
  const atLeast = enabledStats >= 2 ? enabledStats - 1 : null;
  return {
    kind: 'trade',
    title,
    body: buildTradeBody(base, final),
    // Second chance when nothing matches every criterion: any N-1 of the N modifiers.
    relaxed: atLeast ? { atLeast, of: enabledStats, body: buildTradeBody(base, final, { atLeast }) } : null,
    criteria: final,
    percent,
    fixBase: Boolean(fixBase),
    canFixBase: Boolean(canFixBase),
  };
}

function numberOrString(v) {
  return /^\d+$/.test(String(v)) ? Number(v) : v;
}

/**
 * Build the JSON body of POST /api/trade2/search/poe2/{league}.
 * With `atLeast`, modifiers form a "count" group: listings need only that many of them.
 */
export function buildTradeBody(base, criteria, { atLeast } = {}) {
  const query = { status: { option: 'online' } };
  if (base.name) query.name = base.name;
  if (base.type) query.type = base.type;
  const filters = {};
  const set = (group, key, value) => {
    filters[group] ??= { filters: {} };
    filters[group].filters[key] = value;
  };
  if (base.category) set('type_filters', 'category', { option: base.category });
  if (base.rarity) set('type_filters', 'rarity', { option: base.rarity });
  if (base.corrupted != null) set('misc_filters', 'corrupted', { option: String(base.corrupted) });
  if (base.identified != null) set('misc_filters', 'identified', { option: String(base.identified) });

  const stats = [];
  for (const c of criteria) {
    if (!c.enabled || c.unmatched) continue;
    const value = {};
    if (c.min != null) value.min = c.min;
    if (c.max != null) value.max = c.max;
    if (c.option != null) value.option = numberOrString(c.option);
    if (c.statId) stats.push({ id: c.statId, value, disabled: false });
    else if (c.filter) set(c.filter[0], c.filter[1], value);
  }
  if (stats.length) {
    query.stats = atLeast
      ? [{ type: 'count', value: { min: atLeast }, filters: stats }]
      : [{ type: 'and', filters: stats }];
  }
  if (Object.keys(filters).length) query.filters = filters;
  return { query, sort: { price: 'asc' } };
}
