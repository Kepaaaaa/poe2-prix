// What the screen prices and the loot filter need to know about the market:
// stackable items by name, unique items grouped by base type, the exalted rate.

/** A unique needs at least this many listings on poe.ninja to count. */
export const MIN_UNIQUE_LISTINGS = 3;

/**
 * Unidentified uniques on the ground show only their base type: price them as a range.
 * Corrupted lines are left out (a fresh drop is not corrupted), and so are thin ones.
 * @param {Array<{baseType:string, primaryValue:number, listingCount?:number, corrupted?:boolean}>} lines
 * @returns {Map<string, {min:number, max:number}>} values in Divine Orbs
 */
export function groupUniques(lines, { minListings = MIN_UNIQUE_LISTINGS } = {}) {
  const bases = new Map();
  for (const line of lines) {
    const v = line.primaryValue;
    if (line.corrupted || !line.baseType || typeof v !== 'number' || !(v > 0)) continue;
    if ((line.listingCount ?? 0) < minListings) continue;
    const range = bases.get(line.baseType);
    if (range) {
      range.min = Math.min(range.min, v);
      range.max = Math.max(range.max, v);
    } else {
      bases.set(line.baseType, { min: v, max: v });
    }
  }
  return bases;
}

/** "Uncut Skill Gem (Level 20)" → {base: "Uncut Skill Gem", level: 20}. */
export function gemLevel(name) {
  const m = /^(.+?) \(Level (\d+)\)$/.exec(name ?? '');
  return m ? { base: m[1], level: Number(m[2]) } : null;
}

/**
 * @param {{exaltedPerDivine:number|null, items:Array<{name, divine, image}>, icons:object}} book
 * @param {Array<object>} uniqueLines poe.ninja unique lines
 */
export function buildMarket(book, uniqueLines) {
  const stackables = book.items.map((item) => ({ ...item, ...(gemLevel(item.name) ?? {}) }));
  const uniqueBases = [...groupUniques(uniqueLines)].map(([base, range]) => ({ base, ...range }));
  return { exaltedPerDivine: book.exaltedPerDivine, stackables, uniqueBases, icons: book.icons };
}
