// Loot filter generated from market prices: our blocks first, then the player's own filter.
// The game applies the first block that matches, so our styles win for valuable items and
// the base filter decides for everything else.

export const FILTER_FILE = 'poe2-prix.filter';

/** Unique items keep this text colour: the screen reader recognises unique labels by it. */
export const UNIQUE_TEXT = [175, 96, 37];

const TIERS = ['top', 'high', 'mid'];
const TOP_DIVINE = 1;
const HIGH_EX = 20;
const MID_EX = 2;

const STACKABLE_STYLE = {
  top: {
    text: [200, 20, 30], bg: [255, 255, 255], border: [200, 20, 30], size: 45,
    effects: ['PlayAlertSound 6 300', 'PlayEffect Red', 'MinimapIcon 0 Red Star'],
  },
  high: {
    text: [255, 255, 255], bg: [217, 101, 28], border: [255, 178, 122], size: 42,
    effects: ['PlayAlertSound 2 200', 'PlayEffect Orange Temp', 'MinimapIcon 1 Orange Circle'],
  },
  mid: { text: [58, 42, 0], bg: [227, 193, 78], border: [255, 240, 176], size: 38, effects: [] },
};

const UNIQUE_STYLE = {
  top: {
    text: UNIQUE_TEXT, bg: [255, 255, 255], border: UNIQUE_TEXT, size: 45,
    effects: ['PlayAlertSound 6 300', 'PlayEffect Brown', 'MinimapIcon 0 Brown Star'],
  },
  high: {
    text: UNIQUE_TEXT, bg: [30, 15, 5], border: UNIQUE_TEXT, size: 42,
    effects: ['PlayAlertSound 2 200', 'PlayEffect Brown Temp', 'MinimapIcon 1 Brown Circle'],
  },
  mid: { text: UNIQUE_TEXT, bg: [0, 0, 0], border: UNIQUE_TEXT, size: 38, effects: [] },
};

/** "top" from 1 div, "high" from 20 ex, "mid" from 2 ex, null below. */
export function tierFor(divine, exaltedPerDivine) {
  if (!(divine > 0)) return null;
  if (divine >= TOP_DIVINE) return 'top';
  if (!(exaltedPerDivine > 0)) return null;
  const ex = divine * exaltedPerDivine;
  if (ex >= HIGH_EX) return 'high';
  if (ex >= MID_EX) return 'mid';
  return null;
}

const rgba = ([r, g, b]) => `${r} ${g} ${b} 255`;
const quoted = (names) => [...names].sort().map((n) => `"${n}"`).join(' ');

function block(comment, conditions, style) {
  return [
    `Show # poe2-prix ${comment}`,
    ...conditions,
    `SetFontSize ${style.size}`,
    `SetTextColor ${rgba(style.text)}`,
    `SetBorderColor ${rgba(style.border)}`,
    `SetBackgroundColor ${rgba(style.bg)}`,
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
  const plain = { top: [], high: [], mid: [] };
  const gems = { top: [], high: [], mid: [] };
  const uniques = { top: [], high: [], mid: [] };

  for (const s of market.stackables) {
    const tier = tierFor(s.divine, rate);
    if (!tier) continue;
    if (s.base && s.level) {
      if (usable(s.base)) gems[tier].push(s);
    } else if (usable(s.name)) {
      plain[tier].push(s.name);
    }
  }
  for (const u of market.uniqueBases) {
    const tier = tierFor(u.max, rate);
    if (tier && usable(u.base)) uniques[tier].push(u.base);
  }

  const blocks = [];
  for (const tier of TIERS) {
    if (plain[tier].length) blocks.push(block(tier, [`BaseType == ${quoted(plain[tier])}`], STACKABLE_STYLE[tier]));
    const sortedGems = gems[tier].sort((a, b) => a.base.localeCompare(b.base) || a.level - b.level);
    for (const g of sortedGems) {
      blocks.push(block(`${tier} gemme`, [`BaseType == "${g.base}"`, `ItemLevel == ${g.level}`], STACKABLE_STYLE[tier]));
    }
    if (uniques[tier].length) {
      blocks.push(block(`unique ${tier}`, ['Rarity Unique', `BaseType == ${quoted(uniques[tier])}`], UNIQUE_STYLE[tier]));
    }
  }

  const header = [
    `# poe2-prix : filtre de marché, ligue ${league}, prix du ${stamp(date)}`,
    '# Fichier réécrit par poe2-prix à chaque mise à jour : ne le modifiez pas.',
    '# Paliers : 1 div et plus, de 20 ex à 1 div, de 2 à 20 ex. En dessous, le filtre de base décide.',
  ].join('\n');

  let out = `${header}\n\n${blocks.join('\n\n')}\n`;
  if (baseText) {
    out += `\n# Filtre de base : ${baseName} (recopié tel quel)\n\n${baseText.replace(/^\uFEFF/, '')}`;
  }
  return out;
}
