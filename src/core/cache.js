// A JSON file cache with a maximum age, for the trade API reference data.

import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

/**
 * Return the cached JSON if it is younger than maxAgeMs, otherwise load it again.
 * When loading fails, an old copy is better than nothing: it is returned if there is one.
 * @param {string} file
 * @param {number} maxAgeMs
 * @param {() => Promise<object>} load
 * @param {() => number} now
 */
export async function cachedJson(file, maxAgeMs, load, now = Date.now) {
  let age = Infinity;
  try {
    age = now() - (await stat(file)).mtimeMs;
  } catch {
    // no cached copy yet
  }
  if (age < maxAgeMs) return JSON.parse(await readFile(file, 'utf8'));
  try {
    const data = await load();
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify(data));
    return data;
  } catch (e) {
    if (age !== Infinity) return JSON.parse(await readFile(file, 'utf8'));
    throw e;
  }
}
