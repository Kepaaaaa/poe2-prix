// Orchestrates one price check: parse, plan, query (trade API or poe.ninja), summarise.
// It reports progress through emit(state); states are plain objects sent to the overlay.

import { parseItem } from './parse.js';
import { planCheck } from './query.js';
import { buildPriceBook } from './ninja.js';
import { formatAge, formatAsked, formatPrice, summarize } from './price.js';
import { tradeSiteUrl } from './trade.js';

export const LISTINGS_TO_READ = 20;
export const ROWS_SHOWN = 5;
export const CACHE_MS = 5 * 60 * 1000;

function isAbort(e) {
  return e?.name === 'AbortError';
}

export function friendlyError(e) {
  if (e?.name === 'ApiError') {
    if (e.status === 400 && /Unknown item base type/i.test(e.message)) {
      return "Le site d'échange ne connaît pas ce type d'objet. A-t-il été renommé ou retiré du jeu\u00a0?";
    }
    if (e.status === 400) return `L'API d'échange refuse cette recherche\u00a0: ${e.message}`;
    if (e.status === 429) return "L'API d'échange limite les recherches. Réessayez dans une minute.";
    if (e.status >= 500) return "L'API d'échange ne répond pas correctement pour le moment.";
    return `L'API d'échange a répondu ${e.message}`;
  }
  if (e instanceof TypeError) return "Pas de réponse de l'API d'échange. Vérifiez la connexion.";
  return e?.message ?? String(e);
}

/**
 * @param {{
 *   trade: import('./trade.js').TradeClient,
 *   getBook: () => Promise<ReturnType<typeof buildPriceBook>>,
 *   getIndex: () => Promise<Map>,
 *   getBaseTypes: () => Promise<Set<string>>,
 *   getSettings: () => {league:string, percent:number},
 *   emit: (state:object) => void,
 *   now?: () => number,
 * }} deps
 */
export function createChecker({ trade, getBook, getIndex, getBaseTypes, getSettings, emit, now = Date.now }) {
  let seq = 0;
  let current = null;
  const cache = new Map();

  async function safeBook() {
    try {
      return await getBook();
    } catch {
      return buildPriceBook({});
    }
  }

  async function start(item, opts) {
    current?.controller.abort();
    const controller = new AbortController();
    const cur = {
      id: ++seq,
      item,
      controller,
      toggled: opts.toggled ?? {},
      percent: opts.percent,
      fixBase: opts.fixBase,
    };
    current = cur;
    try {
      await run(cur);
    } catch (e) {
      if (isAbort(e) || controller.signal.aborted) return;
      emit({ id: cur.id, phase: 'error', title: cur.title ?? '', message: friendlyError(e) });
    }
  }

  async function run(cur) {
    const settings = getSettings();
    const percent = cur.percent ?? settings.percent;
    const [index, baseTypes] = await Promise.all([getIndex(), getBaseTypes()]);
    let plan = planCheck(cur.item, { index, baseTypes, percent, toggled: cur.toggled, fixBase: cur.fixBase });
    cur.title = plan.title;
    const head = { id: cur.id, title: plan.title, league: settings.league, rarity: cur.item.rarity };

    if (plan.kind === 'ninja') {
      emit({ ...head, phase: 'loading' });
      const book = await safeBook();
      if (cur.controller.signal.aborted) return;
      const hit = book.byName(plan.name);
      if (hit) {
        emit({
          ...head,
          phase: 'result',
          source: 'ninja',
          quantity: plan.quantity,
          unit: formatPrice(hit.divine, book),
          total: plan.quantity > 1 ? formatPrice(hit.divine * plan.quantity, book) : null,
        });
        return;
      }
      plan = plan.fallback;
    }

    const view = {
      ...head,
      percent,
      fixBase: plan.fixBase,
      canFixBase: plan.canFixBase,
      criteria: plan.criteria.map(({ key, label, min, max, option, enabled, unmatched }) => ({
        key, label, min, max, option, enabled, unmatched: Boolean(unmatched),
      })),
    };
    emit({ ...view, phase: 'loading' });

    const signal = cur.controller.signal;
    const onWait = (ms) => emit({ ...view, phase: 'waiting', waitMs: ms });
    let data = await searchAndRead(settings.league, plan.body, { signal, onWait });
    let relaxed = null;
    if (data.total === 0 && plan.relaxed) {
      // One second search, never more: any N-1 of the N modifiers.
      relaxed = { atLeast: plan.relaxed.atLeast, of: plan.relaxed.of };
      emit({ ...view, phase: 'loading', relaxed });
      data = await searchAndRead(settings.league, plan.relaxed.body, { signal, onWait });
    }
    if (signal.aborted) return;

    const book = await safeBook();
    const s = summarize(data.listings, book);
    emit({
      ...view,
      phase: 'result',
      source: 'trade',
      relaxed,
      total: data.total,
      read: s.count,
      priced: s.priced,
      fragile: s.fragile,
      median: formatPrice(s.median, book),
      min: formatPrice(s.min, book),
      max: formatPrice(s.max, book),
      rows: s.rows.slice(0, ROWS_SHOWN).map((r) => ({
        price: r.divine == null ? '?' : formatPrice(r.divine, book),
        asked: formatAsked(r.amount, r.currency),
        age: formatAge(r.indexed, now()),
        seller: r.seller ?? '',
      })),
      url: tradeSiteUrl(settings.league, data.queryId),
    });
  }

  async function searchAndRead(league, body, { signal, onWait }) {
    const key = JSON.stringify([league, body]);
    const cached = cache.get(key);
    if (cached && now() - cached.at < CACHE_MS) return cached.data;
    const search = await trade.search(league, body, { signal, onWait });
    const ids = (search.result ?? []).slice(0, LISTINGS_TO_READ);
    const listings = [];
    for (let i = 0; i < ids.length; i += 10) {
      listings.push(...(await trade.fetchListings(search.id, ids.slice(i, i + 10), { signal, onWait })));
    }
    const data = { queryId: search.id, total: search.total ?? 0, listings };
    cache.set(key, { at: now(), data });
    return data;
  }

  return {
    /** Price the copied text. Resolves false when the text is not an item. */
    async check(text) {
      const item = parseItem(text);
      if (!item) return false;
      await start(item, {});
      return true;
    },
    /** Search again for the current item with criteria switched, another percent or a fixed base. */
    async recheck({ toggled = {}, percent, fixBase } = {}) {
      if (!current) return;
      await start(current.item, {
        toggled: { ...current.toggled, ...toggled },
        percent: percent ?? current.percent,
        fixBase: fixBase ?? current.fixBase,
      });
    },
    cancel() {
      current?.controller.abort();
    },
  };
}
