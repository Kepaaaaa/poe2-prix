import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const DEFAULT_SETTINGS = {
  league: 'Conquerors of Wraeclast',
  percent: 85,
  contact: '',
  saveSamples: false,
  screenPrices: true, // prices beside the labels on the ground
  minBadgeEx: 1, // smallest price shown there, in Exalted Orbs
  baseFilter: '', // the player's own filter, copied after our blocks
};

export function loadSettings(file) {
  try {
    const saved = JSON.parse(readFileSync(file, 'utf8'));
    return { ...DEFAULT_SETTINGS, ...saved };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(file, settings) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(settings, null, 2)}\n`);
}
