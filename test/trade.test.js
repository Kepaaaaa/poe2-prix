import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TradeClient, toListing, userAgent } from '../src/core/trade.js';
import { RateLimiter } from '../src/core/ratelimit.js';
import { fakeClock, headers } from './helpers.js';

test('userAgent adds the contact only when it is filled in', () => {
  assert.equal(userAgent(''), 'poe2-prix/0.1');
  assert.equal(userAgent('  '), 'poe2-prix/0.1');
  assert.equal(userAgent('nico#1234'), 'poe2-prix/0.1 (contact: nico#1234)');
});

test('a 429 is retried once, after the Retry-After wait, then succeeds', async () => {
  const clock = fakeClock();
  const sentAt = [];
  let n = 0;
  const fetch = async () => {
    sentAt.push(clock.now());
    n += 1;
    if (n === 1) return { ok: false, status: 429, headers: headers({ 'Retry-After': '20' }), json: async () => ({}) };
    return { ok: true, status: 200, headers: headers({}), json: async () => ({ id: 'Q', total: 0, result: [] }) };
  };
  const client = new TradeClient({ fetch, limiter: new RateLimiter({ now: clock.now, sleep: clock.sleep }) });
  const res = await client.search('Standard', { query: {} });
  assert.equal(res.id, 'Q');
  assert.equal(sentAt.length, 2);
  assert.ok(sentAt[1] - sentAt[0] >= 20_000);
});

test('a second 429 is an error, not a loop', async () => {
  const fetch = async () => ({ ok: false, status: 429, headers: headers({ 'Retry-After': '1' }), json: async () => ({}) });
  const clock = fakeClock();
  const client = new TradeClient({ fetch, limiter: new RateLimiter({ now: clock.now, sleep: clock.sleep }) });
  await assert.rejects(client.search('Standard', {}), { name: 'ApiError', status: 429 });
});

test('toListing keeps price, age, seller', () => {
  assert.deepEqual(
    toListing({
      id: 'x',
      listing: {
        indexed: '2026-12-21T16:29:25Z',
        price: { type: '~price', amount: 1, currency: 'aug' },
        account: { name: 'acc#1', lastCharacterName: 'Char', online: { league: 'L' } },
      },
    }),
    { id: 'x', amount: 1, currency: 'aug', indexed: '2026-12-21T16:29:25Z', seller: 'Char', online: true },
  );
});

test('fetchListings refuses more than 10 ids', async () => {
  const client = new TradeClient({ fetch: async () => ({}), limiter: new RateLimiter() });
  await assert.rejects(client.fetchListings('Q', Array(11).fill('a')), /at most 10/);
});
