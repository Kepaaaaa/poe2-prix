import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

import { ScreenHelper, parseHelperLine } from '../src/main/screen-helper.js';
import { buildDictionary, findNames } from '../src/core/labels.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const windows = process.platform === 'win32';

/** A stand-in for the PowerShell process: `reply(request)` gives the answer, or nothing. */
function fakeProcess(reply) {
  const proc = new EventEmitter();
  proc.stdin = new PassThrough();
  proc.stdout = new PassThrough();
  proc.kill = () => {
    proc.killed = true;
    proc.emit('exit', 1);
  };
  let pending = '';
  proc.stdin.on('data', (chunk) => {
    pending += chunk;
    let i;
    while ((i = pending.indexOf('\n')) >= 0) {
      const answer = reply(JSON.parse(pending.slice(0, i)));
      pending = pending.slice(i + 1);
      if (answer) proc.stdout.write(`${JSON.stringify(answer)}\n`);
    }
  });
  setImmediate(() => proc.stdout.write('{"ready":true,"lang":"fr-FR"}\n'));
  return proc;
}

async function tempFile(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'poe2-prix-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return path.join(dir, 'frame.gray');
}

test('garbage lines are skipped', () => {
  assert.equal(parseHelperLine('WARNING: x'), null);
  assert.equal(parseHelperLine(''), null);
  assert.deepEqual(parseHelperLine('{"id":1,"isGame":false}'), { id: 1, isGame: false });
  assert.deepEqual(parseHelperLine('{"t":"a\u0001b"}'), { t: 'ab' });
});

test('answers are matched to their request', async (t) => {
  const helper = new ScreenHelper({
    tempFile: await tempFile(t),
    spawnProcess: () => fakeProcess((req) => ({ id: req.id, isGame: true, x: 1, y: 2, w: 3, h: 4 })),
  });
  t.after(() => helper.stop());
  assert.deepEqual(await helper.start(), { lang: 'fr-FR' });
  assert.deepEqual(await helper.game(), { isGame: true, x: 1, y: 2, w: 3, h: 4 });
});

test('an OCR request sends the image through the frame file', async (t) => {
  const file = await tempFile(t);
  let size = 0;
  let scale = null;
  const helper = new ScreenHelper({
    tempFile: file,
    spawnProcess: () => fakeProcess((req) => {
      size = readFileSync(req.file).length;
      scale = req.scale;
      return { id: req.id, lines: [{ text: 'A', words: [['A', 0, 0, 1, 1]] }], ms: 3 };
    }),
  });
  t.after(() => helper.stop());
  await helper.start();
  const result = await helper.ocr(new Uint8Array(12), 4, 3, { scale: 1.5 });
  assert.equal(size, 12);
  assert.equal(scale, 1.5);
  assert.deepEqual(result, { lines: [{ text: 'A', words: [['A', 0, 0, 1, 1]] }], ms: 3 });
});

test('a request without an answer fails after the timeout', async (t) => {
  const helper = new ScreenHelper({ tempFile: await tempFile(t), timeoutMs: 30, spawnProcess: () => fakeProcess(() => null) });
  t.after(() => helper.stop());
  await helper.start();
  await assert.rejects(helper.game(), /timeout/);
});

test('a dead helper is restarted at most once a minute', async (t) => {
  let clock = 0;
  const spawned = [];
  const helper = new ScreenHelper({
    tempFile: await tempFile(t),
    now: () => clock,
    spawnProcess: () => {
      const proc = fakeProcess((req) => ({ id: req.id, isGame: false }));
      spawned.push(proc);
      return proc;
    },
  });
  t.after(() => helper.stop());
  await helper.start();
  spawned[0].kill();
  clock = 30_000;
  await assert.rejects(helper.game(), /unavailable/);
  clock = 61_000;
  assert.deepEqual(await helper.game(), { isGame: false });
  assert.equal(spawned.length, 2);
});

let shared = null;
function realHelper() {
  shared ??= new ScreenHelper({ tempFile: path.join(tmpdir(), `poe2-prix-test-${process.pid}.gray`) });
  return shared;
}
after(() => shared?.stop());

// Windows OCR misreads small capitals under about 24 px; enlarged 1.5 times, all labels read.
test('reads the labels of the fixture image', { skip: !windows && 'Windows only' }, async () => {
  const helper = realHelper();
  await helper.start();
  const meta = JSON.parse(readFileSync(path.join(here, 'fixtures', 'screens', 'labels.json'), 'utf8'));
  const gray = gunzipSync(readFileSync(path.join(here, 'fixtures', 'screens', 'labels.gray.gz')));
  const { lines } = await helper.ocr(gray, meta.width, meta.height, { scale: 1.5 });
  const divine = lines.flatMap((l) => l.words).find((w) => w[0] === 'DIVINE');
  assert.ok(Math.abs(divine[1] - 31) <= 3 && Math.abs(divine[4] - 20) <= 3, `box in image pixels: ${divine}`);
  const dict = buildDictionary({ stackables: meta.names.map((name) => ({ name, divine: 1 })), uniqueBases: [] });
  const found = lines.flatMap((l) => findNames(l.words.map((w) => w[0]), dict).map((m) => m.entry.name));
  assert.deepEqual([...new Set(found)].sort(), [...meta.names].sort());
});

test('game() answers without a title', { skip: !windows && 'Windows only' }, async () => {
  const helper = realHelper();
  await helper.start();
  const answer = await helper.game();
  assert.equal(typeof answer.isGame, 'boolean');
  for (const [key, value] of Object.entries(answer)) {
    assert.ok(['isGame', 'x', 'y', 'w', 'h'].includes(key), key);
    assert.notEqual(typeof value, 'string');
  }
});
