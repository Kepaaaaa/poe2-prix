import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createChecker } from '../src/core/checker.js';
import { buildPriceBook } from '../src/core/ninja.js';
import { buildStatIndex } from '../src/core/stats.js';
import { baseTypesFrom } from '../src/core/categories.js';
import { TradeClient } from '../src/core/trade.js';
import { RateLimiter } from '../src/core/ratelimit.js';
import { fixture, gzJson, headers, ninjaCurrency } from './helpers.js';

const index = buildStatIndex(gzJson('stats'));
const baseTypes = baseTypesFrom(gzJson('items'));

function listing(id, amount, currency) {
  return {
    id,
    listing: {
      indexed: '2026-12-21T16:00:00Z',
      price: { type: '~price', amount, currency },
      account: { name: 'acc', lastCharacterName: `char${id}`, online: { league: 'X' } },
    },
    item: {},
  };
}

/** Fake trade API: counts calls, answers searches with `ids` and fetches with listings. */
function fakeApi({ ids = ['a', 'b', 'c'], prices = { a: [1, 'exalted'], b: [3, 'exalted'], c: [1, 'divine'] }, gate } = {}) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    if (gate) await gate;
    const h = headers({ 'X-Rate-Limit-Rules': 'Ip', 'X-Rate-Limit-Ip': '50:10:60', 'X-Rate-Limit-Ip-State': '1:10:0' });
    if (url.includes('/search/')) {
      return { ok: true, status: 200, headers: h, json: async () => ({ id: 'Q1', total: 42, result: ids }) };
    }
    const requested = url.match(/fetch\/([^?]+)/)[1].split(',');
    return {
      ok: true,
      status: 200,
      headers: h,
      json: async () => ({ result: requested.map((id) => listing(id, ...prices[id])) }),
    };
  };
  return { fetch, calls };
}

function setup(api, { now = () => Date.parse('2026-12-21T18:00:00Z'), book } = {}) {
  const states = [];
  const trade = new TradeClient({ fetch: api.fetch, limiter: new RateLimiter(), userAgent: 'poe2-prix/0.1' });
  const checker = createChecker({
    trade,
    getBook: async () => book ?? buildPriceBook({ Currency: ninjaCurrency }),
    getIndex: async () => index,
    getBaseTypes: async () => baseTypes,
    getSettings: () => ({ league: 'Conquerors of Wraeclast', percent: 85 }),
    emit: (s) => states.push(s),
    now,
  });
  return { checker, states };
}

test('a rare item gives a trade estimate', async () => {
  const api = fakeApi();
  const { checker, states } = setup(api);
  assert.equal(await checker.check(fixture('rare-with-implicit')), true);
  const result = states.at(-1);
  assert.equal(result.phase, 'result');
  assert.equal(result.source, 'trade');
  assert.equal(result.total, 42);
  assert.equal(result.read, 3);
  assert.equal(result.median, '3 ex');
  assert.equal(result.min, '1 ex');
  assert.equal(result.max, '1 div');
  assert.equal(result.fragile, true);
  assert.deepEqual(result.rows[0], { price: '1 ex', asked: '1 exalted', age: 'il y a 2 h', seller: 'chara' });
  assert.match(result.url, /^https:\/\/www\.pathofexile\.com\/trade2\/search\/poe2\/Conquerors%20of%20Wraeclast\/Q1$/);
  assert.equal(states[0].phase, 'loading');
  // One search, one fetch of three listings, User-Agent sent.
  assert.equal(api.calls.length, 2);
  assert.equal(api.calls[0].init.headers['User-Agent'], 'poe2-prix/0.1');
  assert.equal(api.calls[0].init.method, 'POST');
});

test('20 listings are read in two fetches of 10', async () => {
  const ids = Array.from({ length: 30 }, (_, i) => `id${i}`);
  const prices = Object.fromEntries(ids.map((id, i) => [id, [i + 1, 'exalted']]));
  const api = fakeApi({ ids, prices });
  const { checker, states } = setup(api);
  await checker.check(fixture('rare-with-implicit'));
  assert.equal(api.calls.length, 3);
  assert.equal(api.calls[1].url.match(/fetch\/([^?]+)/)[1].split(',').length, 10);
  assert.equal(states.at(-1).read, 20);
  assert.equal(states.at(-1).fragile, false);
});

test('text that is not an item emits nothing', async () => {
  const api = fakeApi();
  const { checker, states } = setup(api);
  assert.equal(await checker.check('just some text'), false);
  assert.equal(states.length, 0);
  assert.equal(api.calls.length, 0);
});

test('same search within 5 minutes comes from the cache', async () => {
  const api = fakeApi();
  let t = Date.parse('2026-12-21T18:00:00Z');
  const { checker } = setup(api, { now: () => t });
  await checker.check(fixture('rare-with-implicit'));
  await checker.check(fixture('rare-with-implicit'));
  assert.equal(api.calls.length, 2);
  t += 6 * 60 * 1000;
  await checker.check(fixture('rare-with-implicit'));
  assert.equal(api.calls.length, 4);
});

test('new copy aborts the pending check', async () => {
  let release;
  const gate = new Promise((r) => {
    release = r;
  });
  const api = fakeApi({ gate });
  const { checker, states } = setup(api);
  const first = checker.check(fixture('rare-with-implicit'));
  await new Promise((r) => setTimeout(r, 5));
  const second = checker.check(fixture('reconstructed-exalted-orb'));
  release();
  await Promise.all([first, second]);
  const results = states.filter((s) => s.phase === 'result');
  assert.equal(results.length, 1);
  assert.equal(results[0].title, 'Exalted Orb');
  assert.ok(!states.some((s) => s.phase === 'error'));
});

test('currency is priced by poe.ninja without any trade request', async () => {
  const api = fakeApi();
  const { checker, states } = setup(api);
  await checker.check(fixture('reconstructed-exalted-orb'));
  const result = states.at(-1);
  assert.deepEqual(
    { source: result.source, unit: result.unit, total: result.total, quantity: result.quantity },
    { source: 'ninja', unit: '1 ex', total: '3 ex', quantity: 3 },
  );
  assert.equal(api.calls.length, 0);
});

test('stackable unknown to poe.ninja falls back to a trade search', async () => {
  const api = fakeApi();
  const { checker, states } = setup(api);
  await checker.check(fixture('uncut-skill-gem'));
  assert.equal(states.at(-1).source, 'trade');
  assert.equal(JSON.parse(api.calls[0].init.body).query.type, 'Uncut Skill Gem (Level 19)');
});

test('recheck with a criterion switched off sends a new search without it', async () => {
  const api = fakeApi();
  const { checker, states } = setup(api);
  await checker.check(fixture('rare-with-implicit'));
  const crit = states.at(-1).criteria.find((c) => c.label.startsWith('+143 to Evasion'));
  await checker.recheck({ toggled: { [crit.key]: false } });
  const body = JSON.parse(api.calls.at(-2).init.body);
  assert.equal(body.query.stats[0].filters.length, 4);
  assert.equal(states.at(-1).criteria.find((c) => c.key === crit.key).enabled, false);
});

test('API errors are reported in French', async () => {
  const fetch = async () => ({
    ok: false,
    status: 400,
    headers: headers({}),
    json: async () => ({ error: { code: 2, message: 'Invalid query' } }),
  });
  const { checker, states } = setup({ fetch });
  await checker.check(fixture('rare-with-implicit'));
  assert.equal(states.at(-1).phase, 'error');
  assert.equal(states.at(-1).message, "L'API d'échange refuse cette recherche\u00a0: Invalid query");
});

test('no listing with every criterion: one second search with any N-1 modifiers, never a third', async () => {
  const bodies = [];
  const h = headers({});
  const fetch = async (url, init) => {
    if (url.includes('/search/')) {
      const body = JSON.parse(init.body);
      bodies.push(body);
      const relaxed = body.query.stats?.[0].type === 'count';
      return { ok: true, status: 200, headers: h, json: async () => ({ id: `Q${bodies.length}`, total: relaxed ? 1 : 0, result: relaxed ? ['a'] : [] }) };
    }
    return { ok: true, status: 200, headers: h, json: async () => ({ result: [listing('a', 2, 'exalted')] }) };
  };
  const { checker, states } = setup({ fetch });
  await checker.check(fixture('rare-with-implicit'));
  assert.equal(bodies.length, 2);
  assert.equal(bodies[1].query.stats[0].type, 'count');
  const result = states.at(-1);
  assert.deepEqual(result.relaxed, { atLeast: 4, of: 5 });
  assert.equal(result.median, '2 ex');
  assert.match(result.url, /\/Q2$/);
});

test('still nothing after the second search: no third one', async () => {
  let searches = 0;
  const fetch = async () => {
    searches += 1;
    return { ok: true, status: 200, headers: headers({}), json: async () => ({ id: 'Q', total: 0, result: [] }) };
  };
  const { checker, states } = setup({ fetch });
  await checker.check(fixture('rare-with-implicit'));
  assert.equal(searches, 2);
  assert.equal(states.at(-1).total, 0);
});
