// Parser for the item text Path of Exile 2 puts on the clipboard (Ctrl+C or Ctrl+Alt+C).
// Pure functions only: no I/O, no Electron.

const SEPARATOR = /^-{8}$/;

const MARKERS = [
  [/^Corrupted$/, 'corrupted'],
  [/^Unidentified\b/, 'unidentified'],
  [/^Mirrored$/, 'mirrored'],
  [/^Fractured Item$/, 'fractured'],
];

// Suffix that some lines carry to tell where the modifier comes from.
const SOURCE_SUFFIX = /\s\((implicit|rune|enchant|crafted|fractured|desecrated)\)$/;

/** True when the text looks like an item copied from the game. */
export function isItemText(text) {
  if (typeof text !== 'string') return false;
  const t = normalizeNewlines(text).replace(/^\uFEFF/, '').trimStart();
  if (t.startsWith('Item Class: ')) return true;
  // Some gems are copied without the "Item Class" line.
  return /^Rarity: [A-Za-z]+\n[^\n]+\n(?:[^\n]+\n)?-{8}/.test(t);
}

/**
 * Parse an item copied from the game.
 * @param {string} text
 * @returns {object|null} ParsedItem, or null when the text is not an item.
 */
export function parseItem(text) {
  if (!isItemText(text)) return null;
  const sections = splitSections(text);
  if (sections.length === 0) return null;

  const item = {
    itemClass: null,
    rarity: null,
    name: null,
    baseType: null,
    quality: 0,
    itemLevel: null,
    gemLevel: null,
    stackSize: null,
    mapTier: null,
    properties: {
      physical: null,
      elemental: [],
      chaos: null,
      aps: null,
      crit: null,
      armour: null,
      evasion: null,
      energyShield: null,
      spirit: null,
      block: null,
    },
    mods: [],
    corrupted: false,
    unidentified: false,
    mirrored: false,
    fractured: false,
    note: null,
  };

  parseHeader(sections[0], item);

  const itemLevelIndex = sections.findIndex((s) => s.some((l) => /^Item Level: \d+/.test(l)));

  sections.slice(1).forEach((lines, i) => {
    const index = i + 1;
    if (lines.length === 1 && applyMarker(lines[0], item)) return;
    if (lines.every((l) => applyMarker(l, item))) return;

    if (itemLevelIndex === -1 || index <= itemLevelIndex) {
      parseProperties(lines, item);
      return;
    }
    if (isRequirementSection(lines) || lines[0].startsWith('Sockets:')) return;
    parseModSection(lines, item);
  });

  if (item.mapTier == null && item.baseType) {
    const m = item.baseType.match(/\(Tier (\d+)\)$/);
    if (m) item.mapTier = Number(m[1]);
  }
  return item;
}

function normalizeNewlines(text) {
  return text.replace(/\r\n?/g, '\n');
}

function splitSections(text) {
  const sections = [];
  let current = [];
  for (const raw of normalizeNewlines(text).replace(/^\uFEFF/, '').split('\n')) {
    const line = raw.trim();
    if (SEPARATOR.test(line)) {
      if (current.length) sections.push(current);
      current = [];
    } else if (line !== '') {
      current.push(line);
    }
  }
  if (current.length) sections.push(current);
  return sections;
}

function parseHeader(lines, item) {
  const names = [];
  for (const line of lines) {
    let m;
    if ((m = line.match(/^Item Class: (.+)$/))) item.itemClass = m[1];
    else if ((m = line.match(/^Rarity: (.+)$/))) item.rarity = m[1];
    else names.push(line);
  }

  switch (item.rarity) {
    case 'Rare':
    case 'Unique':
      if (names.length >= 2) {
        item.name = names[0];
        item.baseType = names[1];
      } else {
        // Unidentified rares and uniques only show their base.
        item.baseType = names[0] ?? null;
      }
      break;
    case 'Magic':
      item.name = names[0] ?? null;
      break;
    case 'Normal':
      item.baseType = names[0] ? names[0].replace(/^Superior /, '') : null;
      item.name = item.baseType;
      break;
    default:
      // Gems, currency and other stackables: the single line is both name and type.
      item.name = names[0] ?? null;
      item.baseType = names[0] ?? null;
  }
}

function applyMarker(line, item) {
  for (const [re, key] of MARKERS) {
    if (re.test(line)) {
      item[key] = true;
      return true;
    }
  }
  const note = line.match(/^Note: (.+)$/);
  if (note) {
    item.note = note[1];
    return true;
  }
  return false;
}

function isRequirementSection(lines) {
  return lines[0].startsWith('Requires') || lines[0].startsWith('Requirements:');
}

function num(s) {
  return Number(String(s).replace(/,/g, ''));
}

function range(s) {
  const m = s.match(/([\d,]+(?:\.\d+)?)-([\d,]+(?:\.\d+)?)/);
  return m ? [num(m[1]), num(m[2])] : null;
}

function parseProperties(lines, item) {
  const p = item.properties;
  const inRequirements = isRequirementSection(lines);
  for (const line of lines) {
    let m;
    if ((m = line.match(/^Item Level: (\d+)/))) item.itemLevel = Number(m[1]);
    else if ((m = line.match(/^Quality: \+?(\d+)%/))) item.quality = Number(m[1]);
    else if ((m = line.match(/^Stack Size: ([\d,]+)\/([\d,]+)/))) {
      item.stackSize = { value: num(m[1]), max: num(m[2]) };
    } else if (!inRequirements && (m = line.match(/^Level: (\d+)/))) item.gemLevel = Number(m[1]);
    else if ((m = line.match(/^Waystone Tier: (\d+)/))) item.mapTier = Number(m[1]);
    else if (line.startsWith('Physical Damage: ')) p.physical = range(line);
    else if ((m = line.match(/^(Fire|Cold|Lightning) Damage: (.+)$/))) {
      const r = range(m[2]);
      if (r) p.elemental.push(r);
    } else if (line.startsWith('Chaos Damage: ')) p.chaos = range(line);
    else if (line.startsWith('Elemental Damage: ')) {
      for (const part of line.slice('Elemental Damage: '.length).split(',')) {
        // "27-36 (fire)" but also "1,043" is impossible here: elemental parts are separated by ", ".
        const r = range(part);
        if (r) p.elemental.push(r);
      }
    } else if ((m = line.match(/^Critical Hit Chance: ([\d.]+)%/))) p.crit = Number(m[1]);
    else if ((m = line.match(/^Attacks per Second: ([\d.]+)/))) p.aps = Number(m[1]);
    else if ((m = line.match(/^Armour: ([\d,]+)/))) p.armour = num(m[1]);
    else if ((m = line.match(/^Evasion Rating: ([\d,]+)/))) p.evasion = num(m[1]);
    else if ((m = line.match(/^Energy Shield: ([\d,]+)/))) p.energyShield = num(m[1]);
    else if ((m = line.match(/^Spirit: ([\d,]+)/))) p.spirit = num(m[1]);
    else if ((m = line.match(/^Block chance: (\d+)%/i))) p.block = Number(m[1]);
  }
}

function sourceFromHeader(header) {
  if (/\bImplicit Modifier\b/.test(header)) return 'implicit';
  if (/\bFractured\b/.test(header)) return 'fractured';
  if (/\bDesecrated\b/.test(header)) return 'desecrated';
  if (/\bCrafted\b/.test(header)) return 'crafted';
  if (/\bEnchant/.test(header)) return 'enchant';
  return 'explicit';
}

function parseModSection(lines, item) {
  let headerSource = null;
  for (const line of lines) {
    const header = line.match(/^\{ (.*) \}$/);
    if (header) {
      headerSource = sourceFromHeader(header[1]);
      continue;
    }
    const mod = parseModLine(line, headerSource);
    if (mod) item.mods.push(mod);
  }
}

/**
 * Clean one modifier line and read its values.
 * Advanced copies write rolls as "+143(124-151)": only the rolled value is kept.
 */
export function parseModLine(line, defaultSource = null) {
  let text = line
    .replace(/ — Unscalable Value$/, '')
    .replace(/\(\.\.\.\)/g, '')
    .replace(/(\d)\([+-]?[\d.]+-[+-]?[\d.]+\)/g, '$1')
    .replace(/(\d),(?=\d{3}\b)/g, '$1')
    .trim();

  let source = defaultSource ?? 'explicit';
  const suffix = text.match(SOURCE_SUFFIX);
  if (suffix) {
    source = suffix[1];
    text = text.slice(0, suffix.index).trim();
  }
  if (text.startsWith('Grants Skill: ')) source = 'skill';
  if (text === '') return null;

  const values = [];
  for (const m of text.matchAll(/([+-]?)(\d+(?:\.\d+)?)/g)) {
    values.push(m[1] === '-' ? -Number(m[2]) : Number(m[2]));
  }
  return { text, source, values };
}
