import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { DEFAULT_SETTINGS, loadSettings, saveSettings } from '../src/main/settings.js';

async function settingsFile(t, saved) {
  const dir = await mkdtemp(path.join(tmpdir(), 'poe2-prix-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'settings.json');
  if (saved) await writeFile(file, JSON.stringify(saved));
  return file;
}

test('a first run gets the defaults', async (t) => {
  assert.deepEqual(loadSettings(await settingsFile(t)), DEFAULT_SETTINGS);
});

test('an empty base filter saved before it could be chosen means never chosen', async (t) => {
  // Versions where "none" was the default saved it on every start: it was no choice.
  const old = { league: 'Conquerors of Wraeclast', percent: 85, screenPrices: true, minBadgeEx: 1, baseFilter: '' };
  const settings = loadSettings(await settingsFile(t, old));
  assert.equal(settings.baseFilter, null);
  assert.equal(settings.percent, 85);
});

test('a base filter chosen since stays as it is, "none" included', async (t) => {
  const file = await settingsFile(t);
  saveSettings(file, { ...loadSettings(file), baseFilter: '' });
  assert.equal(loadSettings(file).baseFilter, '');
  saveSettings(file, { ...loadSettings(file), baseFilter: 'OnlineFilters/ER174xSj' });
  assert.equal(loadSettings(file).baseFilter, 'OnlineFilters/ER174xSj');
  assert.match(await readFile(file, 'utf8'), /"baseFilter": "OnlineFilters\/ER174xSj"/);
});

test('an old named base filter is kept', async (t) => {
  const settings = loadSettings(await settingsFile(t, { baseFilter: 'Mine.filter' }));
  assert.equal(settings.baseFilter, 'Mine.filter');
});
