// Client-side rate limiting for the PoE trade API.
//
// The API describes its limits in response headers:
//   X-Rate-Limit-Policy: trade-search-request-limit
//   X-Rate-Limit-Rules: Ip
//   X-Rate-Limit-Ip: 5:10:60,15:60:300,30:300:1800      max hits : window (s) : penalty (s)
//   X-Rate-Limit-Ip-State: 1:10:0,1:60:0,1:300:0        hits     : window (s) : active restriction (s)
// We never send a request that would fill a window (one request of margin), we send one
// request at a time per policy, and we wait out any restriction or 429.

/** Limits observed on 21 December 2026, used until the first response tells us more. */
export const DEFAULT_LIMITS = {
  search: '5:10:60,15:60:300,30:300:1800,600:21600:3600',
  fetch: '12:4:10,16:12:300,50:300:300,1000:21600:1800',
};

function triples(value) {
  if (!value) return [];
  return value
    .split(',')
    .map((part) => part.split(':').map(Number))
    .filter((t) => t.length === 3 && t.every(Number.isFinite));
}

/**
 * @param {{get(name:string):string|null}} headers
 * @returns {{policy:string|null, limits:Array<{max:number,window:number}>, state:Array<{hits:number,window:number,restricted:number}>}|null}
 */
export function parseRateHeaders(headers) {
  const rules = headers.get('x-rate-limit-rules');
  if (!rules) return null;
  const limits = [];
  const state = [];
  for (const rule of rules.split(',').map((r) => r.trim()).filter(Boolean)) {
    for (const [max, window] of triples(headers.get(`x-rate-limit-${rule}`))) limits.push({ max, window });
    for (const [hits, window, restricted] of triples(headers.get(`x-rate-limit-${rule}-state`))) {
      state.push({ hits, window, restricted });
    }
  }
  return { policy: headers.get('x-rate-limit-policy'), limits, state };
}

function defaultSleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortReason(signal));
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortReason(signal));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function abortReason(signal) {
  if (signal?.reason instanceof Error) return signal.reason;
  const e = new Error('Aborted');
  e.name = 'AbortError';
  return e;
}

export class RateLimiter {
  /**
   * @param {{now?:()=>number, sleep?:(ms:number, signal?:AbortSignal)=>Promise<void>, defaults?:Object<string,string>, margin?:number}} opts
   */
  constructor({ now = Date.now, sleep = defaultSleep, defaults = DEFAULT_LIMITS, margin = 1 } = {}) {
    this.now = now;
    this.sleep = sleep;
    this.margin = margin;
    this.defaults = defaults;
    this.policies = new Map();
  }

  policy(key) {
    if (!this.policies.has(key)) {
      this.policies.set(key, {
        limits: triples(this.defaults[key]).map(([max, window]) => ({ max, window })),
        server: [], // [{hits, window, at}]
        sends: [], // timestamps of our own requests
        blockedUntil: 0,
        tail: Promise.resolve(), // serialises requests: one in flight per policy
      });
    }
    return this.policies.get(key);
  }

  /** Milliseconds to wait before the next request of this policy may leave. */
  waitMs(key) {
    const p = this.policy(key);
    const now = this.now();
    const longest = Math.max(0, ...p.limits.map((l) => l.window)) * 1000;
    p.sends = p.sends.filter((t) => t > now - longest);

    const candidates = new Set([Math.max(now, p.blockedUntil)]);
    for (const l of p.limits) {
      for (const t of p.sends) candidates.add(t + l.window * 1000);
      for (const s of p.server) if (s.window === l.window) candidates.add(s.at + l.window * 1000);
    }
    const start = Math.max(now, p.blockedUntil);
    const sorted = [...candidates].filter((t) => t >= start).sort((a, b) => a - b);
    for (const t of sorted) {
      if (p.limits.every((l) => this.count(p, l, t) < Math.max(1, l.max - this.margin))) return t - now;
    }
    return sorted.at(-1) - now; // unreachable in practice: the last window always clears
  }

  // Requests counted in window `l` at time `t`. The server's count includes requests we
  // cannot see (the trade site in a browser on the same IP): we keep it alive for a whole
  // window after we read it, which errs on the side of waiting.
  count(p, l, t) {
    const from = t - l.window * 1000;
    const own = p.sends.filter((s) => s > from && s <= t).length;
    let best = own;
    for (const s of p.server) {
      if (s.window !== l.window || t >= s.at + l.window * 1000) continue;
      const after = p.sends.filter((x) => x > s.at && x > from && x <= t).length;
      best = Math.max(best, s.hits + after);
    }
    return best;
  }

  /** Update the policy from a response. */
  record(key, headers, status) {
    const p = this.policy(key);
    const now = this.now();
    const parsed = parseRateHeaders(headers);
    if (parsed) {
      if (parsed.limits.length) p.limits = parsed.limits;
      p.server = parsed.state.map((s) => ({ hits: s.hits, window: s.window, at: now }));
      const restricted = Math.max(0, ...parsed.state.map((s) => s.restricted));
      if (restricted > 0) p.blockedUntil = Math.max(p.blockedUntil, now + restricted * 1000);
    }
    if (status === 429) {
      const retry = Number(headers.get('retry-after'));
      const seconds = Number.isFinite(retry) && retry > 0 ? retry : 60;
      p.blockedUntil = Math.max(p.blockedUntil, now + seconds * 1000);
    }
  }

  /**
   * Run `send` when the policy allows it, one at a time, and record its response.
   * @template {{headers:{get(n:string):string|null}, status:number}} R
   * @param {string} key policy key ("search", "fetch")
   * @param {() => Promise<R>} send
   * @param {{signal?:AbortSignal, onWait?:(ms:number)=>void}} opts
   * @returns {Promise<R>}
   */
  schedule(key, send, { signal, onWait } = {}) {
    const p = this.policy(key);
    const run = async () => {
      for (;;) {
        if (signal?.aborted) throw abortReason(signal);
        const ms = this.waitMs(key);
        if (ms <= 0) break;
        onWait?.(ms);
        await this.sleep(Math.min(ms, 1000), signal);
      }
      p.sends.push(this.now());
      const res = await send();
      this.record(key, res.headers, res.status);
      return res;
    };
    const result = p.tail.then(run, run);
    p.tail = result.catch(() => {});
    return result;
  }
}
