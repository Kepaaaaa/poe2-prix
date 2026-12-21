import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

// Before version 2, baseFilter '' (none) was the default, saved on every start: it was no choice.
const SETTINGS_VERSION = 2;

export const DEFAULT_SETTINGS = {
  version: SETTINGS_VERSION,
  league: 'Conquerors of Wraeclast',
  percent: 85,
  contact: '',
  saveSamples: false,
  screenPrices: true, // prices beside the labels on the ground
  minBadgeEx: 1, // smallest price shown there, in Exalted Orbs
  // The player's own filter, copied after our blocks: a file of the filter folder, such as
  // OnlineFilters/<id> for one followed on the website. null: never chosen, take the game's; '': none.
  baseFilter: null,
};

export function loadSettings(file) {
  try {
    const saved = JSON.parse(readFileSync(file, 'utf8'));
    if (!(saved.version >= 2) && saved.baseFilter === '') delete saved.baseFilter;
    return { ...DEFAULT_SETTINGS, ...saved, version: SETTINGS_VERSION };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(file, settings) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(settings, null, 2)}\n`);
}
