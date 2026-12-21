// Loot filter generated from market prices: our blocks first, then the player's own filter.
// The game applies the first block that matches, so our styles win for valuable items and
// the base filter decides for everything else. Under NeverSink's filter, an item gets a block
// of ours only where today's price ranks it higher than NeverSink does: never lower.

import { readBaseTiers } from './base-tiers.js';

export const FILTER_FILE = 'poe2-prix.filter';

const TIERS = ['top', 'high', 'mid', 'low'];
// NeverSink's own scale, in Exalted Orbs: its S tier starts near 100 ex, a near 15, b near 5.
const TIER_EX = { top: 100, high: 15, mid: 5, low: 2 };
const TIER_RANK = { top: 4, high: 3, mid: 2, low: 1 }; // as base-tiers.js ranks NeverSink's
const MAX_STACK = 5000; // larger stacks are not looked at

// NeverSink's PoE2 styles: currency tiers S, A, B and C, unique tiers 1, 2, 3 and its lowest shown
// one. A player used to NeverSink sees and hears the same thing, tiered on today's prices.
// A style without border or background keeps the game's own.
const NEVERSINK_S = {
  text: [255, 0, 0], border: [255, 0, 0], bg: [255, 255, 255], size: 45,
  effects: ['PlayAlertSound 6 300', 'PlayEffect Red', 'MinimapIcon 0 Red Star'],
};

const STACKABLE_STYLE = {
  top: NEVERSINK_S,
  high: {
    text: [255, 255, 255], border: [255, 255, 255], bg: [245, 105, 90], size: 45,
    effects: ['PlayAlertSound 1 300', 'PlayEffect Red', 'MinimapIcon 0 Red Circle'],
  },
  mid: {
    text: [0, 0, 0], border: [0, 0, 0], bg: [245, 105, 90], size: 42,
    effects: ['PlayAlertSound 2 300', 'PlayEffect Yellow', 'MinimapIcon 1 Yellow Circle'],
  },
  low: {
    text: [0, 0, 0], border: [0, 0, 0], bg: [245, 139, 87], size: 42,
    effects: ['PlayAlertSound 2 300', 'PlayEffect White', 'MinimapIcon 1 Yellow Circle'],
  },
};

const UNIQUE_STYLE = {
  top: NEVERSINK_S,
  high: {
    text: [255, 255, 255], border: [255, 255, 255], bg: [188, 96, 37], size: 45,
    effects: ['PlayAlertSound 1 300', 'PlayEffect Red', 'MinimapIcon 0 Yellow Star'],
  },
  mid: {
    text: [188, 96, 37], border: [188, 96, 37], bg: [53, 13, 13], size: 42,
    effects: ['PlayAlertSound 3 300', 'PlayEffect Brown', 'MinimapIcon 1 Brown Star'],
  },
  low: {
    text: [188, 96, 37], border: null, bg: null, size: 40,
    effects: ['PlayAlertSound 3 300', 'PlayEffect Brown', 'MinimapIcon 2 Brown Star'],
  },
};

/** The tier of a price in Exalted Orbs: top, high, mid, low, or null below 2 ex. */
export const tierOfEx = (ex) => TIERS.find((t) => ex >= TIER_EX[t]) ?? null;

/** "top" from 100 ex, "high" from 15 ex, "mid" from 5 ex, "low" from 2 ex, null below. */
export function tierFor(divine, exaltedPerDivine) {
  if (!(divine > 0) || !(exaltedPerDivine > 0)) return null;
  return tierOfEx(divine * exaltedPerDivine);
}

/** Our tier where it ranks above the base filter's, null where the base filter does as well. */
const raise = (tier, baseRank) => (tier && TIER_RANK[tier] > baseRank ? tier : null);

/**
 * Stack sizes from 1 cut where a tier changes: ours, the stack's price crossing a threshold,
 * and the base filter's, at its own stack conditions. Each range keeps one tier.
 * @returns {Array<{tier:string, from:number, to:number}>} to is Infinity for the last range
 */
function stackRanges(unitEx, rankAt, baseBreaks) {
  const points = new Set([1, ...baseBreaks]);
  for (const t of TIERS) points.add(Math.ceil(TIER_EX[t] / unitEx - 1e-9));
  const sorted = [...points].filter((n) => n >= 1 && n <= MAX_STACK).sort((a, b) => a - b);
  const ranges = [];
  sorted.forEach((from, i) => {
    const to = i + 1 < sorted.length ? sorted[i + 1] - 1 : Infinity;
    const tier = raise(tierOfEx(unitEx * from), rankAt(from));
    const last = ranges.at(-1);
    if (last && last.tier === tier) last.to = to;
    else ranges.push({ tier, from, to });
  });
  return ranges.filter((r) => r.tier);
}

function stackConditions(from, to) {
  return [...(from > 1 ? [`StackSize >= ${from}`] : []), ...(to < Infinity ? [`StackSize <= ${to}`] : [])];
}

function stackLabel(from, to) {
  if (from === 1 && to === Infinity) return '';
  if (to === Infinity) return `, tas de ${from} et plus`;
  return from === to ? `, tas de ${from}` : `, tas de ${from} à ${to}`;
}

const rgba = ([r, g, b]) => `${r} ${g} ${b} 255`;
const quoted = (names) => [...names].sort().map((n) => `"${n}"`).join(' ');

function block(comment, conditions, style) {
  return [
    `Show # poe2-prix ${comment}`,
    ...conditions,
    `SetFontSize ${style.size}`,
    `SetTextColor ${rgba(style.text)}`,
    ...(style.border ? [`SetBorderColor ${rgba(style.border)}`] : []),
    ...(style.bg ? [`SetBackgroundColor ${rgba(style.bg)}`] : []),
    ...style.effects,
  ].join('\n\t');
}

function stamp(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * @param {{exaltedPerDivine:number|null, stackables:Array<{name, divine, base?, level?}>,
 *          uniqueBases:Array<{base, min, max}>}} market
 * @param {{league:string, date?:Date, baseText?:string, baseName?:string, knownBases?:Set<string>}} options
 *   knownBases: base types the trade site lists. When given, other names are left out: one
 *   base type the game does not know could make it refuse the whole filter.
 */
export function buildFilter(market, { league, date = new Date(), baseText = '', baseName = '', knownBases } = {}) {
  const rate = market.exaltedPerDivine;
  const usable = (name) => typeof name === 'string' && name.length > 0 && !name.includes('"')
    && (!knownBases || knownBases.has(name));
  const base = readBaseTiers(baseText);
  const baseItem = (name, options) => base?.forItem(name, options) ?? { rankAt: () => 0, stackBreaks: [] };
  const byTier = () => Object.fromEntries(TIERS.map((t) => [t, []]));
  const plain = byTier(); // [{from, to, names}]
  const gems = byTier();
  const uniques = byTier();

  const stacks = new Map(); // "tier from to" -> names
  for (const s of market.stackables) {
    if (!(s.divine > 0) || !(rate > 0)) continue;
    if (s.base && s.level) {
      const tier = raise(tierFor(s.divine, rate), baseItem(s.base, { gemLevel: s.level }).rankAt(1));
      if (tier && usable(s.base)) gems[tier].push(s);
    } else if (usable(s.name)) {
      const item = baseItem(s.name);
      for (const { tier, from, to } of stackRanges(s.divine * rate, item.rankAt, item.stackBreaks)) {
        const key = `${tier} ${from} ${to}`;
        if (!stacks.has(key)) stacks.set(key, { tier, from, to, names: [] });
        stacks.get(key).names.push(s.name);
      }
    }
  }
  for (const range of stacks.values()) plain[range.tier].push(range);
  for (const u of market.uniqueBases) {
    const tier = raise(tierFor(u.max, rate), baseItem(u.base, { unique: true }).rankAt(1));
    if (tier && usable(u.base)) uniques[tier].push(u.base);
  }

  const blocks = [];
  for (const tier of TIERS) {
    for (const { from, to, names } of plain[tier].sort((a, b) => a.from - b.from)) {
      const conditions = [`BaseType == ${quoted(names)}`, ...stackConditions(from, to)];
      blocks.push(block(`${tier}${stackLabel(from, to)}`, conditions, STACKABLE_STYLE[tier]));
    }
    const sortedGems = gems[tier].sort((a, b) => a.base.localeCompare(b.base) || a.level - b.level);
    for (const g of sortedGems) {
      blocks.push(block(`${tier} gemme`, [`BaseType == "${g.base}"`, `GemLevel == ${g.level}`], STACKABLE_STYLE[tier]));
    }
    if (uniques[tier].length) {
      blocks.push(block(`unique ${tier}`, ['Rarity Unique', `BaseType == ${quoted(uniques[tier])}`], UNIQUE_STYLE[tier]));
    }
  }

  const header = [
    `# poe2-prix : filtre de marché, ligue ${league}, prix du ${stamp(date)}`,
    '# Fichier réécrit par poe2-prix à chaque mise à jour : ne le modifiez pas.',
    '# Paliers aux styles de NeverSink : 100 ex et plus, de 15 à 100 ex, de 5 à 15 ex, de 2 à 5 ex,',
    '# prix du tas entier. Un objet ne figure ici que si NeverSink le montre moins fort que son prix.',
    '# Pour tout le reste, le filtre de base décide.',
  ].join('\n');

  let out = `${header}\n\n${blocks.join('\n\n')}\n`;
  if (baseText) {
    out += `\n# Filtre de base : ${baseName} (recopié tel quel)\n\n${baseText.replace(/^\uFEFF/, '')}`;
  }
  return out;
}
