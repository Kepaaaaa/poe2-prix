// Where the game looks for loot filters, and writing ours there without a half-written file.
import { mkdir, readdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { FILTER_FILE } from '../core/filter.js';

export function filtersDir(documentsDir) {
  return path.join(documentsDir, 'My Games', 'Path of Exile 2');
}

/** The player's own filters in that folder, ours left out. */
export async function listBaseFilters(dir) {
  let names;
  try {
    names = await readdir(dir);
  } catch {
    return [];
  }
  return names
    .filter((n) => n.toLowerCase().endsWith('.filter') && n.toLowerCase() !== FILTER_FILE)
    .sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
}

/** Writes a temporary file, then renames it over the old filter. Returns the filter's path. */
export async function writeFilterFile(dir, text) {
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, FILTER_FILE);
  const tmp = `${file}.tmp`;
  await writeFile(tmp, text, 'utf8');
  await rename(tmp, file);
  return file;
}
