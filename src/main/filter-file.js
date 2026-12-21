// Where the game looks for loot filters, and writing ours there without a half-written file.
import { mkdir, open, readFile, readdir, rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { FILTER_FILE } from '../core/filter.js';

export function filtersDir(documentsDir) {
  return path.join(documentsDir, 'My Games', 'Path of Exile 2');
}

const ONLINE_DIR = 'OnlineFilters';
const ONLINE_MARK = '#Online Item Filter';
const GAME_CONFIG = 'poe2_production_Config.ini';

async function list(dir) {
  try {
    return await readdir(dir);
  } catch {
    return [];
  }
}

/** When a file last changed, in milliseconds; 0 when it cannot be read. */
async function modifiedAt(file) {
  try {
    return Math.round((await stat(file)).mtimeMs);
  } catch {
    return 0;
  }
}

/** The name an online filter carries in its first lines ("#name:..."), or null for other files. */
async function onlineName(file) {
  let handle;
  try {
    handle = await open(file, 'r');
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(512), 0, 512, 0);
    const head = buffer.toString('utf8', 0, bytesRead).replace(/^\uFEFF/, '');
    if (!head.startsWith(ONLINE_MARK)) return null;
    return head.match(/^#name:(.+)$/m)?.[1].trim() || null;
  } catch {
    return null;
  } finally {
    await handle?.close();
  }
}

/**
 * The player's own filters in that folder, ours left out, and the online filters the game keeps
 * in OnlineFilters (followed on the website, NeverSink's for one). `file` is relative to the folder;
 * `modified` is when it last changed (the game rewrites an online filter it updates).
 * @returns {Promise<Array<{file:string, name:string, modified:number}>>}
 */
export async function listBaseFilters(dir) {
  const local = [];
  for (const n of await list(dir)) {
    if (!n.toLowerCase().endsWith('.filter') || n.toLowerCase() === FILTER_FILE) continue;
    local.push({ file: n, name: n, modified: await modifiedAt(path.join(dir, n)) });
  }
  const online = [];
  for (const id of await list(path.join(dir, ONLINE_DIR))) {
    const file = path.join(dir, ONLINE_DIR, id);
    const name = await onlineName(file);
    if (name) online.push({ file: `${ONLINE_DIR}/${id}`, name: `${name} (en ligne)`, modified: await modifiedAt(file) });
  }
  return [...local, ...online].sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
}

/** The filter chosen in the game's options (item_filter in its settings file), or null. */
export async function gameFilterChoice(dir) {
  try {
    const text = await readFile(path.join(dir, GAME_CONFIG), 'utf8');
    return text.match(/^item_filter=(.+?)\s*$/m)?.[1] || null;
  } catch {
    return null;
  }
}

/** Which listed filter the game's choice names: an online filter's id, or a filter's name. */
export function baseForGameChoice(choice, filters) {
  if (!choice) return null;
  const wanted = choice.toLowerCase();
  const found = filters.find((f) => {
    const file = f.file.toLowerCase();
    return file === `${ONLINE_DIR.toLowerCase()}/${wanted}` || file === wanted || file === `${wanted}.filter`;
  });
  return found?.file ?? null;
}

/**
 * The base filter to copy after our blocks. A setting never made (null) follows the filter the
 * game uses, so a player coming from NeverSink keeps its look; '' is "none", chosen on purpose.
 * When the game already uses ours (or its choice is unknown), the filter changed last is taken:
 * the game rewrites the online filter it keeps up to date, and the player edits the one in use.
 */
export function resolveBaseFilter(setting, filters, gameChoice) {
  if (typeof setting === 'string') return setting;
  const chosen = baseForGameChoice(gameChoice, filters);
  if (chosen) return chosen;
  const latest = filters.reduce((best, f) => (!best || f.modified > best.modified ? f : best), null);
  return latest?.file ?? '';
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
