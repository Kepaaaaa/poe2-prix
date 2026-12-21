import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RateLimiter, parseRateHeaders } from '../src/core/ratelimit.js';
import { fakeClock, headers } from './helpers.js';

const ok = (h = {}) => ({ status: 200, headers: headers(h) });

function limiter(clock, defaults = { search: '5:10:60' }) {
  return new RateLimiter({ now: clock.now, sleep: clock.sleep, defaults });
}

test('parseRateHeaders reads rules, limits and state', () => {
  const parsed = parseRateHeaders(headers({
    'X-Rate-Limit-Policy': 'trade-search-request-limit',
    'X-Rate-Limit-Rules': 'Ip',
    'X-Rate-Limit-Ip': '5:10:60,15:60:300',
    'X-Rate-Limit-Ip-State': '1:10:0,3:60:0',
  }));
  assert.equal(parsed.policy, 'trade-search-request-limit');
  assert.deepEqual(parsed.limits, [{ max: 5, window: 10 }, { max: 15, window: 60 }]);
  assert.deepEqual(parsed.state, [{ hits: 1, window: 10, restricted: 0 }, { hits: 3, window: 60, restricted: 0 }]);
  assert.equal(parseRateHeaders(headers({})), null);
});

test('5 per 10 s: four requests leave at once, the fifth waits for the window', async () => {
  const clock = fakeClock();
  const rl = limiter(clock);
  const sentAt = [];
  for (let i = 0; i < 5; i++) {
    await rl.schedule('search', async () => {
      sentAt.push(clock.now());
      return ok();
    });
  }
  const t0 = sentAt[0];
  assert.deepEqual(sentAt.slice(0, 4).map((t) => t - t0), [0, 0, 0, 0]);
  assert.equal(sentAt[4] - t0, 10_000);
});

test('server state slows us down at once, even for requests we did not make', async () => {
  const clock = fakeClock();
  const rl = limiter(clock);
  // The trade site in a browser already used 4 of the 5 searches.
  rl.record('search', headers({ 'X-Rate-Limit-Rules': 'Ip', 'X-Rate-Limit-Ip': '5:10:60', 'X-Rate-Limit-Ip-State': '4:10:0' }), 200);
  assert.equal(rl.waitMs('search'), 10_000);
});

test('penalty blocks every send until it expires', async () => {
  const clock = fakeClock();
  const rl = limiter(clock);
  rl.record('search', headers({ 'X-Rate-Limit-Rules': 'Ip', 'X-Rate-Limit-Ip': '5:10:60', 'X-Rate-Limit-Ip-State': '6:10:60' }), 200);
  const start = clock.now();
  let sentAt = null;
  await rl.schedule('search', async () => {
    sentAt = clock.now();
    return ok();
  });
  assert.ok(sentAt - start >= 60_000, `sent after ${sentAt - start} ms`);
});

test('429 with Retry-After blocks the policy', async () => {
  const clock = fakeClock();
  const rl = limiter(clock);
  rl.record('search', headers({ 'Retry-After': '30' }), 429);
  assert.equal(rl.waitMs('search'), 30_000);
  assert.equal(rl.waitMs('fetch'), 0, 'other policies are not blocked');
});

test('onWait is told how long the wait is', async () => {
  const clock = fakeClock();
  const rl = limiter(clock);
  rl.record('search', headers({ 'Retry-After': '3' }), 429);
  const waits = [];
  await rl.schedule('search', async () => ok(), { onWait: (ms) => waits.push(ms) });
  assert.deepEqual(waits, [3000, 2000, 1000]);
});

test('an aborted wait rejects and sends nothing', async () => {
  const clock = fakeClock();
  const rl = limiter(clock);
  rl.record('search', headers({ 'Retry-After': '30' }), 429);
  const controller = new AbortController();
  let sent = 0;
  const p = rl.schedule('search', async () => {
    sent += 1;
    return ok();
  }, { signal: controller.signal, onWait: () => controller.abort() });
  await assert.rejects(p, { name: 'AbortError' });
  assert.equal(sent, 0);
  assert.equal(rl.policy('search').sends.length, 0);
});

test('one request in flight at a time per policy', async () => {
  const rl = new RateLimiter({ defaults: { search: '100:10:60' } });
  let inFlight = 0;
  let maxInFlight = 0;
  const send = async () => {
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((r) => setTimeout(r, 5));
    inFlight -= 1;
    return ok();
  };
  await Promise.all([rl.schedule('search', send), rl.schedule('search', send), rl.schedule('search', send)]);
  assert.equal(maxInFlight, 1);
});

test('limits from the headers replace the defaults', async () => {
  const clock = fakeClock();
  const rl = limiter(clock);
  rl.record('search', headers({ 'X-Rate-Limit-Rules': 'Ip', 'X-Rate-Limit-Ip': '2:10:60', 'X-Rate-Limit-Ip-State': '0:10:0' }), 200);
  await rl.schedule('search', async () => ok());
  // max 2, margin 1: the second request must wait for the window.
  assert.equal(rl.waitMs('search'), 10_000);
});
