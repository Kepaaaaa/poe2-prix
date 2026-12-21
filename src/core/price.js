// Turn listings into a price estimate, and format prices and ages for the overlay.

export function median(values) {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Fewer priced listings than this and the estimate is flagged as fragile. */
export const FRAGILE_BELOW = 5;

/**
 * @param {Array<{amount:number|null, currency:string|null}>} listings
 * @param {{toDivine(c:string):number|null}} book
 */
export function summarize(listings, book) {
  const rows = listings.map((l) => {
    const rate = l.amount != null ? book.toDivine(l.currency) : null;
    return { ...l, divine: rate == null ? null : l.amount * rate };
  });
  const values = rows.filter((r) => r.divine != null).map((r) => r.divine);
  return {
    count: rows.length,
    priced: values.length,
    median: median(values),
    min: values.length ? Math.min(...values) : null,
    max: values.length ? Math.max(...values) : null,
    fragile: values.length < FRAGILE_BELOW,
    rows,
  };
}

const fr = (n, digits) => n.toLocaleString('fr-BE', { maximumFractionDigits: digits });

function compact(n) {
  if (n >= 100) return fr(Math.round(n), 0);
  if (n >= 10) return fr(n, 1);
  return fr(n, 2);
}

/** "3 ex" under one Divine Orb, "1,5 div" above. */
export function formatPrice(divine, book) {
  if (divine == null || !Number.isFinite(divine)) return '?';
  if (divine < 1 && book.exaltedPerDivine) return `${compact(divine * book.exaltedPerDivine)} ex`;
  return `${compact(divine)} div`;
}

/** Listing price as written by the seller, e.g. "5 exalted". */
export function formatAsked(amount, currency) {
  if (amount == null) return 'sans prix';
  return `${compact(amount)} ${currency ?? ''}`.trim();
}

export function formatAge(iso, now = Date.now()) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const minutes = Math.max(0, Math.round((now - t) / 60000));
  if (minutes < 60) return `il y a ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `il y a ${hours} h`;
  return `il y a ${Math.round(hours / 24)} j`;
}
