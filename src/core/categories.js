// Item classes as written in copied text, mapped to the trade API categories
// (https://www.pathofexile.com/api/trade2/data/filters, "type_filters" > "category").

const CATEGORY_BY_CLASS = {
  Claws: 'weapon.claw',
  Daggers: 'weapon.dagger',
  'One Hand Swords': 'weapon.onesword',
  'One Hand Axes': 'weapon.oneaxe',
  'One Hand Maces': 'weapon.onemace',
  Spears: 'weapon.spear',
  Flails: 'weapon.flail',
  'Two Hand Swords': 'weapon.twosword',
  'Two Hand Axes': 'weapon.twoaxe',
  'Two Hand Maces': 'weapon.twomace',
  Quarterstaves: 'weapon.warstaff',
  Talismans: 'weapon.talisman',
  Bows: 'weapon.bow',
  Crossbows: 'weapon.crossbow',
  Wands: 'weapon.wand',
  Sceptres: 'weapon.sceptre',
  Staves: 'weapon.staff',
  'Fishing Rods': 'weapon.rod',
  Traps: 'weapon.trap',
  Helmets: 'armour.helmet',
  'Body Armours': 'armour.chest',
  Gloves: 'armour.gloves',
  Boots: 'armour.boots',
  Quivers: 'armour.quiver',
  Shields: 'armour.shield',
  'Tower Shields': 'armour.towershield',
  Targes: 'armour.targe',
  'Crest Shields': 'armour.crestshield',
  Bucklers: 'armour.buckler',
  Foci: 'armour.focus',
  Amulets: 'accessory.amulet',
  Rings: 'accessory.ring',
  Belts: 'accessory.belt',
  'Skill Gems': 'gem.activegem',
  'Support Gems': 'gem.supportgem',
  'Meta Gems': 'gem.metagem',
  Jewels: 'jewel',
  'Life Flasks': 'flask.life',
  'Mana Flasks': 'flask.mana',
  Charms: 'flask.charm',
  Waystones: 'map.waystone',
  Tablet: 'map.tablet',
  Tablets: 'map.tablet',
  'Map Fragments': 'map.fragment',
  Logbooks: 'map.logbook',
  Breachstones: 'map.breachstone',
  'Pinnacle Keys': 'map.bosskey',
  Relics: 'sanctum.relic',
  Omen: 'currency.omen',
  Omens: 'currency.omen',
  Runes: 'currency.rune',
  'Soul Cores': 'currency.soulcore',
  Idols: 'currency.idol',
};

export function categoryForClass(itemClass) {
  return itemClass ? (CATEGORY_BY_CLASS[itemClass] ?? null) : null;
}

/** Weapons and armour pieces have "local" modifiers that change their own properties. */
export function isLocalCategory(category) {
  return typeof category === 'string' && (category.startsWith('weapon') || category.startsWith('armour'));
}

/** All base types known to the trade API (items.json), for magic item names. */
export function baseTypesFrom(itemsJson) {
  const set = new Set();
  for (const group of itemsJson.result) {
    for (const entry of group.entries) {
      if (entry.type) set.add(entry.type);
    }
  }
  return set;
}

/** "Crackling Temple Maul of the Brute" → "Temple Maul": the longest known base in the name. */
export function resolveBaseType(fullName, baseTypes) {
  if (!fullName) return null;
  let best = null;
  for (const base of baseTypes) {
    if (base.length > (best?.length ?? 0) && containsWord(fullName, base)) best = base;
  }
  return best;
}

function containsWord(haystack, needle) {
  const i = haystack.indexOf(needle);
  if (i === -1) return false;
  const before = i === 0 ? ' ' : haystack[i - 1];
  const after = haystack[i + needle.length] ?? ' ';
  return before === ' ' && after === ' ';
}
