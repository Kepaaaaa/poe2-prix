import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatAge, formatPrice, median, summarize } from '../src/core/price.js';
import { buildPriceBook } from '../src/core/ninja.js';
import { ninjaCurrency } from './helpers.js';

const book = buildPriceBook({ Currency: ninjaCurrency });

test('median of odd and even lists', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 3, 2]), 2.5);
  assert.equal(median([]), null);
});

test('price book converts currencies to divine and finds items by name', () => {
  assert.equal(book.toDivine('divine'), 1);
  assert.equal(book.toDivine('chaos'), 0.04);
  assert.equal(book.toDivine('unknown'), null);
  assert.equal(book.exaltedPerDivine, 300);
  assert.equal(book.byName('exalted orb').divine, 1 / 300);
});

test('summarize: median, range, fragile estimate', () => {
  const s = summarize(
    [
      { amount: 3, currency: 'exalted' },
      { amount: 1, currency: 'divine' },
      { amount: 25, currency: 'chaos' },
    ],
    book,
  );
  assert.equal(s.priced, 3);
  assert.equal(s.min, 0.01);
  assert.equal(s.max, 1);
  assert.equal(s.median, 1);
  assert.equal(s.fragile, true);
});

test('unknown currency is excluded', () => {
  const s = summarize(
    [
      { amount: 6, currency: 'exalted' },
      { amount: 2, currency: 'mystery-shard' },
      { amount: null, currency: null },
    ],
    book,
  );
  assert.equal(s.count, 3);
  assert.equal(s.priced, 1);
  assert.equal(s.median, 6 / 300);
  assert.equal(s.rows[1].divine, null);
  assert.ok(Number.isFinite(s.median));
});

test('formatPrice: exalted under one divine, divine above, French decimals', () => {
  assert.equal(formatPrice(3 / 300, book), '3 ex');
  assert.equal(formatPrice(1.5, book), '1,5 div');
  assert.equal(formatPrice(250, book), '250 div');
  assert.equal(formatPrice(null, book), '?');
});

test('formatAge', () => {
  const now = Date.parse('2026-12-21T18:00:00Z');
  assert.equal(formatAge('2026-12-21T17:50:00Z', now), 'il y a 10 min');
  assert.equal(formatAge('2026-12-21T15:00:00Z', now), 'il y a 3 h');
  assert.equal(formatAge('2026-12-18T18:00:00Z', now), 'il y a 3 j');
});
