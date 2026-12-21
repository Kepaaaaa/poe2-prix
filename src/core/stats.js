// Match modifier lines from a copied item to the stat ids of the trade API
// (https://www.pathofexile.com/api/trade2/data/stats).

const NUMBER = /[+-]?\d+(?:\.\d+)?/g;

// Which API stat groups to try, in order, for each origin found in the copied text.
const GROUPS_BY_SOURCE = {
  explicit: ['explicit'],
  fractured: ['fractured', 'explicit'],
  desecrated: ['desecrated', 'explicit'],
  crafted: ['crafted', 'explicit'],
  implicit: ['implicit'],
  rune: ['rune', 'explicit'],
  enchant: ['enchant'],
  skill: ['skill'],
};

const SWAPS = [
  ['reduced', 'increased'],
  ['less', 'more'],
];

/** Normalise a stat text: numbers become "#", a leading sign is dropped. */
export function templateOf(text) {
  return text
    .replace(NUMBER, '#')
    .replace(/[+-]#/g, '#')
    .replace(/\s+/g, ' ')
    .trim();
}

function apiKey(text) {
  return text
    .replace(/ \(Local\)$/, '')
    .replace(/[+-]#/g, '#')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Build a lookup table from the trade API stats file.
 * @returns {Map<string, Map<string, Array<{id:string,text:string,local:boolean,option?:string}>>>}
 */
export function buildStatIndex(statsJson) {
  const index = new Map();
  for (const group of statsJson.result) {
    const byKey = new Map();
    for (const entry of group.entries) {
      const key = apiKey(entry.text);
      const [id, option] = entry.id.split('|');
      const value = { id, text: entry.text, local: / \(Local\)$/.test(entry.text) };
      if (option !== undefined) value.option = option;
      for (const k of new Set([key, FUZZY_PREFIX + fuzzyKey(key)])) {
        if (!byKey.has(k)) byKey.set(k, []);
        byKey.get(k).push(value);
      }
    }
    index.set(group.id, byKey);
  }
  return index;
}

const FUZZY_PREFIX = '~';

// Last-resort key: the game writes "an additional Arrow" where the API says "# additional Arrows".
function fuzzyKey(template) {
  return template
    .toLowerCase()
    .replace(/\ban?\b/g, '#')
    .replace(/(\w)s\b/g, '$1');
}

function pick(candidates, local) {
  if (!candidates || candidates.length === 0) return null;
  if (local) return candidates.find((c) => c.local) ?? candidates[0];
  return candidates.find((c) => !c.local) ?? candidates[0];
}

function lookup(index, groups, key, local) {
  for (const g of groups) {
    const found = pick(index.get(g)?.get(key), local);
    if (found) return { ...found, group: g };
  }
  return null;
}

function swapWords(template) {
  let swapped = template;
  let changed = false;
  for (const [a, b] of SWAPS) {
    const re = new RegExp(`\\b(${a}|${b})\\b`);
    swapped = swapped.replace(re, (w) => {
      changed = true;
      return w === a ? b : a;
    });
  }
  return changed ? swapped : null;
}

/** Value compared by the trade site: the average for "# to #" damage ranges. */
export function filterValue(template, values) {
  if (values.length === 0) return null;
  if (values.length >= 2 && /# to #/.test(template)) return (values[0] + values[1]) / 2;
  return values[0];
}

/**
 * Find the trade stat for one parsed modifier.
 * @param {ReturnType<typeof buildStatIndex>} index
 * @param {{text:string, source:string, values:number[]}} mod
 * @param {{local?: boolean}} opts local = the item is a weapon or an armour piece
 * @returns {{id:string, text:string, group:string, value:number|null, option?:string}|null}
 */
export function matchMod(index, mod, { local = false } = {}) {
  const groups = GROUPS_BY_SOURCE[mod.source] ?? ['explicit'];
  const template = templateOf(mod.text);

  const direct = lookup(index, groups, template, local);
  if (direct) {
    return { ...direct, value: direct.option ? null : filterValue(template, mod.values) };
  }

  const swapped = swapWords(template);
  if (swapped) {
    const found = lookup(index, groups, swapped, local);
    if (found) {
      const v = filterValue(template, mod.values);
      return { ...found, value: v == null ? null : -v };
    }
  }

  const fuzzy = lookup(index, groups, FUZZY_PREFIX + fuzzyKey(template), local);
  if (fuzzy) {
    // "an additional Arrow" carries no number: it means one.
    const v = filterValue(template, mod.values) ?? 1;
    return { ...fuzzy, value: fuzzy.option ? null : v };
  }
  return null;
}
