import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cachedJson } from '../src/core/cache.js';

test('cachedJson loads once, serves the copy while fresh, keeps it when the network fails', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'poe2-prix-'));
  const file = join(dir, 'sub', 'stats.json');
  let loads = 0;
  const load = async () => {
    loads += 1;
    return { n: loads };
  };
  assert.deepEqual(await cachedJson(file, 60_000, load), { n: 1 });
  assert.deepEqual(await cachedJson(file, 60_000, load), { n: 1 });
  assert.equal(loads, 1);
  const later = () => Date.now() + 120_000;
  assert.deepEqual(await cachedJson(file, 60_000, load, later), { n: 2 });
  const failing = async () => {
    throw new Error('offline');
  };
  assert.deepEqual(await cachedJson(file, 60_000, failing, () => Date.now() + 600_000), { n: 2 });
  await assert.rejects(cachedJson(join(dir, 'none.json'), 60_000, failing), /offline/);
  await rm(dir, { recursive: true, force: true });
});
