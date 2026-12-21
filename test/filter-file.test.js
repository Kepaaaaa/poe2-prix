import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { filtersDir, listBaseFilters, writeFilterFile } from '../src/main/filter-file.js';

async function tempDir(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'poe2-prix-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test('the filter folder is under My Games', () => {
  assert.equal(filtersDir(path.join('C:', 'Docs')), path.join('C:', 'Docs', 'My Games', 'Path of Exile 2'));
});

test('lists base filters without ours', async (t) => {
  const dir = await tempDir(t);
  for (const f of ['b.filter', 'A.FILTER', 'poe2-prix.filter', 'notes.txt']) await writeFile(path.join(dir, f), '');
  assert.deepEqual(await listBaseFilters(dir), ['A.FILTER', 'b.filter']);
});

test('a missing folder has no base filters', async (t) => {
  const dir = await tempDir(t);
  assert.deepEqual(await listBaseFilters(path.join(dir, 'nope')), []);
});

test('writes the filter and replaces the old one', async (t) => {
  const dir = await tempDir(t);
  await writeFilterFile(dir, 'old');
  const file = await writeFilterFile(dir, 'new');
  assert.equal(file, path.join(dir, 'poe2-prix.filter'));
  assert.equal(await readFile(file, 'utf8'), 'new');
  assert.deepEqual(await readdir(dir), ['poe2-prix.filter']);
});

test('creates the folder when missing', async (t) => {
  const dir = path.join(await tempDir(t), 'My Games', 'Path of Exile 2');
  const file = await writeFilterFile(dir, 'x');
  assert.equal(await readFile(file, 'utf8'), 'x');
});
