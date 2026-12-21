// Client for the official PoE2 trade API. Every search and fetch goes through the rate limiter.

export const TRADE_BASE = 'https://www.pathofexile.com/api/trade2';
export const TRADE_SITE = 'https://www.pathofexile.com/trade2/search/poe2';

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export function userAgent(contact) {
  const c = typeof contact === 'string' ? contact.trim() : '';
  return c ? `poe2-prix/0.1 (contact: ${c})` : 'poe2-prix/0.1';
}

/** Keep what the overlay needs from one fetched listing. */
export function toListing(r) {
  const listing = r?.listing ?? {};
  return {
    id: r?.id ?? null,
    amount: listing.price?.amount ?? null,
    currency: listing.price?.currency ?? null,
    indexed: listing.indexed ?? null,
    seller: listing.account?.lastCharacterName ?? listing.account?.name ?? null,
    online: Boolean(listing.account?.online),
  };
}

export class TradeClient {
  /**
   * @param {{fetch?:typeof fetch, limiter:import('./ratelimit.js').RateLimiter, userAgent?:string}} opts
   */
  constructor({ fetch = globalThis.fetch, limiter, userAgent: ua = userAgent('') }) {
    this.fetch = fetch;
    this.limiter = limiter;
    this.userAgent = ua;
  }

  async request(key, url, init = {}, { signal, onWait } = {}) {
    for (let attempt = 0; ; attempt++) {
      const res = await this.limiter.schedule(
        key,
        () =>
          this.fetch(url, {
            ...init,
            signal,
            headers: { Accept: 'application/json', 'User-Agent': this.userAgent, ...init.headers },
          }),
        { signal, onWait },
      );
      // The limiter has recorded the 429 and will wait before the retry.
      if (res.status === 429 && attempt === 0) continue;
      if (!res.ok) {
        let message = `HTTP ${res.status}`;
        try {
          const body = await res.json();
          if (body?.error?.message) message = body.error.message;
        } catch {
          // not JSON
        }
        throw new ApiError(res.status, message);
      }
      return res.json();
    }
  }

  /** POST a search. Returns { id, total, result: string[] } (result holds up to 100 listing ids). */
  search(league, body, opts) {
    return this.request(
      'search',
      `${TRADE_BASE}/search/poe2/${encodeURIComponent(league)}`,
      { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } },
      opts,
    );
  }

  /** GET up to 10 listings of a search. */
  async fetchListings(queryId, ids, opts) {
    if (ids.length === 0) return [];
    if (ids.length > 10) throw new Error('fetchListings takes at most 10 ids');
    const url = `${TRADE_BASE}/fetch/${ids.join(',')}?query=${encodeURIComponent(queryId)}&realm=poe2`;
    const json = await this.request('fetch', url, {}, opts);
    return (json.result ?? []).filter(Boolean).map(toListing);
  }

  /** Reference data: "leagues", "stats", "items", "static", "filters". */
  data(name, opts) {
    return this.request('data', `${TRADE_BASE}/data/${name}`, {}, opts);
  }
}

export function tradeSiteUrl(league, queryId) {
  return `${TRADE_SITE}/${encodeURIComponent(league)}/${encodeURIComponent(queryId)}`;
}
