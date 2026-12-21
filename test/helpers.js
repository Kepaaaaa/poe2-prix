import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));

export function fixture(name) {
  return readFileSync(join(here, 'fixtures', 'items', `${name}.txt`), 'utf8');
}

const jsonCache = new Map();
export function gzJson(name) {
  if (!jsonCache.has(name)) {
    const buf = gunzipSync(readFileSync(join(here, 'fixtures', `${name}.json.gz`)));
    jsonCache.set(name, JSON.parse(buf.toString('utf8')));
  }
  return jsonCache.get(name);
}

/** Fake clock: sleep() advances time instantly and honours abort signals. */
export function fakeClock(start = 1_000_000) {
  let t = start;
  return {
    now: () => t,
    advance: (ms) => {
      t += ms;
    },
    sleep: (ms, signal) => {
      if (signal?.aborted) return Promise.reject(signal.reason ?? abortError());
      t += ms;
      return Promise.resolve();
    },
  };
}

export function abortError() {
  const e = new Error('aborted');
  e.name = 'AbortError';
  return e;
}

/** Minimal Headers-like object. */
export function headers(obj) {
  const lower = Object.fromEntries(Object.entries(obj).map(([k, v]) => [k.toLowerCase(), v]));
  return { get: (k) => lower[k.toLowerCase()] ?? null };
}

/** A small poe.ninja "Currency" overview: 300 exalted per divine, 25 chaos per divine. */
export const ninjaCurrency = {
  core: { primary: 'divine', rates: { exalted: 300 } },
  items: [
    { id: 'exalted', name: 'Exalted Orb' },
    { id: 'chaos', name: 'Chaos Orb' },
    { id: 'divine', name: 'Divine Orb' },
  ],
  lines: [
    { id: 'exalted', primaryValue: 1 / 300 },
    { id: 'chaos', primaryValue: 1 / 25 },
    { id: 'divine', primaryValue: 1 },
  ],
};
