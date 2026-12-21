// Currency rates and stackable item prices from poe.ninja (values in Divine Orbs).

export const NINJA_BASE = 'https://poe.ninja/poe2/api/economy/exchange/current/overview';

export const NINJA_TYPES = [
  'Currency', 'Fragments', 'Runes', 'Essences', 'SoulCores', 'Idols', 'Omens', 'UncutGems',
  'Expedition', 'Delirium', 'Breach', 'Ritual', 'Abyss', 'Verisium',
];

// Unique items, priced by poe.ninja from the trade site (values in Divine Orbs too).
export const NINJA_UNIQUE_BASE = 'https://poe.ninja/poe2/api/economy/stash/current/item/overview';

export const NINJA_UNIQUE_TYPES = [
  'UniqueWeapons', 'UniqueArmours', 'UniqueAccessories', 'UniqueFlasks', 'UniqueJewels',
  'UniqueCharms', 'UniqueTablets',
];

/**
 * @param {Object<string, {core?:object, lines?:Array, items?:Array}>} overviews by type
 * @param {number} loadedAt
 */
export function buildPriceBook(overviews, loadedAt = Date.now()) {
  const byId = new Map([['divine', 1]]);
  const byName = new Map();
  const items = new Map(); // name -> {name, divine, image}
  const icons = { divine: null, exalted: null };
  let exaltedPerDivine = null;

  for (const overview of Object.values(overviews)) {
    if (!overview) continue;
    const values = new Map((overview.lines ?? []).map((l) => [l.id, l.primaryValue]));
    for (const [id, v] of values) if (typeof v === 'number' && v > 0) byId.set(id, v);
    for (const item of overview.items ?? []) {
      const v = values.get(item.id);
      if (typeof v === 'number' && v > 0) {
        byName.set(item.name.toLowerCase(), { id: item.id, divine: v });
        items.set(item.name, { name: item.name, divine: v, image: item.image ?? null });
      }
    }
    for (const core of overview.core?.items ?? []) {
      if (core.id in icons && core.image) icons[core.id] = core.image;
    }
    const rate = overview.core?.rates?.exalted;
    if (overview.core?.primary === 'divine' && typeof rate === 'number' && rate > 0) exaltedPerDivine = rate;
  }
  if (!exaltedPerDivine && byId.get('exalted')) exaltedPerDivine = 1 / byId.get('exalted');
  byName.set('divine orb', { id: 'divine', divine: 1 });
  items.set('Divine Orb', { name: 'Divine Orb', divine: 1, image: icons.divine });

  return {
    loadedAt,
    exaltedPerDivine: exaltedPerDivine ?? null,
    items: [...items.values()],
    icons,
    toDivine: (currency) => (currency && byId.has(currency) ? byId.get(currency) : null),
    byName: (name) => (name ? (byName.get(name.toLowerCase()) ?? null) : null),
  };
}

export class NinjaClient {
  constructor({ fetch = globalThis.fetch, userAgent = 'poe2-prix/0.1', sleep } = {}) {
    this.fetch = fetch;
    this.userAgent = userAgent;
    this.sleep = sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  async overview(league, type) {
    const url = `${NINJA_BASE}?league=${encodeURIComponent(league)}&type=${encodeURIComponent(type)}`;
    const res = await this.fetch(url, { headers: { Accept: 'application/json', 'User-Agent': this.userAgent } });
    if (!res.ok) throw new Error(`poe.ninja ${type}: HTTP ${res.status}`);
    return res.json();
  }

  /** Load every type one after the other, gently. Only "Currency" is required. */
  async load(league) {
    const overviews = {};
    for (const type of NINJA_TYPES) {
      try {
        overviews[type] = await this.overview(league, type);
      } catch (e) {
        if (type === 'Currency') throw e;
      }
      await this.sleep(250);
    }
    return buildPriceBook(overviews);
  }

  /** Unique item lines of every type, one type after the other. A type that fails is skipped. */
  async uniques(league) {
    const lines = [];
    for (const type of NINJA_UNIQUE_TYPES) {
      const url = `${NINJA_UNIQUE_BASE}?league=${encodeURIComponent(league)}&type=${encodeURIComponent(type)}`;
      try {
        const res = await this.fetch(url, { headers: { Accept: 'application/json', 'User-Agent': this.userAgent } });
        if (!res.ok) throw new Error(`poe.ninja ${type}: HTTP ${res.status}`);
        lines.push(...((await res.json()).lines ?? []));
      } catch {
        // one missing category must not cost the others
      }
      await this.sleep(250);
    }
    return lines;
  }
}
