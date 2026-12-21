import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  baseForGameChoice, filtersDir, gameFilterChoice, listBaseFilters, resolveBaseFilter, writeFilterFile,
} from '../src/main/filter-file.js';

const named = (filters) => filters.map(({ file, name }) => ({ file, name }));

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
  assert.deepEqual(named(await listBaseFilters(dir)), [
    { file: 'A.FILTER', name: 'A.FILTER' },
    { file: 'b.filter', name: 'b.filter' },
  ]);
});

test('lists the online filters the game keeps, by their name', async (t) => {
  const dir = await tempDir(t);
  await mkdir(path.join(dir, 'OnlineFilters'));
  await writeFile(path.join(dir, 'OnlineFilters', 'ER174xSj'),
    '#Online Item Filter\r\n#name:NeverSink-2semistr-PoE2\r\n#version:1.0.0c\r\n#realm:poe2\r\nShow\r\n');
  await writeFile(path.join(dir, 'OnlineFilters', 'junk'), 'Show\n');
  await writeFile(path.join(dir, 'Zed.filter'), '');
  assert.deepEqual(named(await listBaseFilters(dir)), [
    { file: 'OnlineFilters/ER174xSj', name: 'NeverSink-2semistr-PoE2 (en ligne)' },
    { file: 'Zed.filter', name: 'Zed.filter' },
  ]);
});

test('each filter says when it last changed', async (t) => {
  const dir = await tempDir(t);
  await mkdir(path.join(dir, 'OnlineFilters'));
  await writeFile(path.join(dir, 'OnlineFilters', 'ER174xSj'), '#Online Item Filter\n#name:NeverSink\n');
  await writeFile(path.join(dir, 'Mine.filter'), '');
  const when = new Date('2026-12-17T18:47:00Z');
  await utimes(path.join(dir, 'Mine.filter'), when, when);
  const filters = await listBaseFilters(dir);
  assert.equal(filters.find((f) => f.file === 'Mine.filter').modified, when.getTime());
  assert.ok(filters.find((f) => f.file === 'OnlineFilters/ER174xSj').modified > when.getTime());
});

test("reads the game's own filter choice from its settings", async (t) => {
  const dir = await tempDir(t);
  assert.equal(await gameFilterChoice(dir), null);
  await writeFile(path.join(dir, 'poe2_production_Config.ini'),
    '[UI]\r\nitem_filter_sound_volume2=100\r\nitem_filter=ER174xSj\r\nitem_filter_loaded_successfully=ER174xSj\r\n');
  assert.equal(await gameFilterChoice(dir), 'ER174xSj');
});

test("the game's choice names one of the listed filters", () => {
  const list = [
    { file: 'OnlineFilters/ER174xSj', name: 'NeverSink-2semistr-PoE2 (en ligne)' },
    { file: 'Mine.filter', name: 'Mine.filter' },
  ];
  assert.equal(baseForGameChoice('ER174xSj', list), 'OnlineFilters/ER174xSj');
  assert.equal(baseForGameChoice('Mine', list), 'Mine.filter');
  assert.equal(baseForGameChoice('mine.filter', list), 'Mine.filter');
  assert.equal(baseForGameChoice('poe2-prix', list), null);
  assert.equal(baseForGameChoice(null, list), null);
});

test("a base never chosen follows the game's choice; an explicit one stays", () => {
  const list = [
    { file: 'OnlineFilters/ER174xSj', name: 'NeverSink-2semistr-PoE2 (en ligne)', modified: 1000 },
    { file: 'OnlineFilters/kqOAXpIN', name: 'CopyOf_NeverSink-2semistr-PoE2 (en ligne)', modified: 2000 },
  ];
  assert.equal(resolveBaseFilter(null, list, 'ER174xSj'), 'OnlineFilters/ER174xSj');
  assert.equal(resolveBaseFilter('', list, 'ER174xSj'), '');
  assert.equal(resolveBaseFilter('Mine.filter', list, 'ER174xSj'), 'Mine.filter');
});

test('with the game already on our filter, the base is the filter changed last', () => {
  const list = [
    { file: 'OnlineFilters/ER174xSj', name: 'NeverSink-2semistr-PoE2 (en ligne)', modified: 2000 },
    { file: 'OnlineFilters/kqOAXpIN', name: 'CopyOf_NeverSink-2semistr-PoE2 (en ligne)', modified: 1000 },
  ];
  assert.equal(resolveBaseFilter(undefined, list, 'poe2-prix.filter'), 'OnlineFilters/ER174xSj');
  assert.equal(resolveBaseFilter(null, list, null), 'OnlineFilters/ER174xSj'); // the game's settings unread
  assert.equal(resolveBaseFilter(null, list, 'Deleted.filter'), 'OnlineFilters/ER174xSj');
  assert.equal(resolveBaseFilter(null, [], 'poe2-prix.filter'), '');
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
