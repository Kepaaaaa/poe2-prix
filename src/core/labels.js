// Recognising item names in text read from the screen. Windows OCR gives words in capitals
// with the odd wrong letter; this finds which market names a line of words contains.

const MAX_SPAN = 6; // longest name, in words

/** Capitals, apostrophes dropped, anything but letters and digits made a space. */
export function normalize(text) {
  return String(text ?? '')
    .toUpperCase()
    .replace(/['’`]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Letters a name may get wrong: none under 5 characters, then one per 8. */
export function maxEdits(length) {
  return length < 5 ? 0 : Math.max(1, Math.floor(length / 8));
}

/**
 * @param {{stackables:Array<{name, divine}>, uniqueBases:Array<{base, min, max}>}} market
 */
export function buildDictionary(market) {
  const entries = [];
  const seen = new Set();
  const add = (entry) => {
    if (!entry.key || seen.has(entry.key)) return;
    seen.add(entry.key);
    entries.push(entry);
  };
  for (const s of market.stackables) add({ key: normalize(s.name), name: s.name, kind: 'stackable', divine: s.divine });
  for (const u of market.uniqueBases) {
    add({ key: normalize(u.base), name: u.base, kind: 'uniqueBase', min: u.min, max: u.max });
  }
  const byWords = new Map();
  for (const e of entries) {
    const n = e.key.split(' ').length;
    if (!byWords.has(n)) byWords.set(n, []);
    byWords.get(n).push(e);
  }
  return { entries, byWords };
}

/** Levenshtein distance, or Infinity as soon as it must exceed `limit`. */
function distance(a, b, limit) {
  if (Math.abs(a.length - b.length) > limit) return Infinity;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > limit) return Infinity;
    prev = cur;
  }
  return prev[b.length] <= limit ? prev[b.length] : Infinity;
}

const digitsOf = (s) => s.replace(/\D/g, '');

/** The closest name with as many words, or null when none is close enough or two are as close. */
function bestMatch(text, candidates) {
  let best = null;
  let bestDistance = Infinity;
  let tie = false;
  const digits = digitsOf(text);
  for (const entry of candidates) {
    if (digitsOf(entry.key) !== digits) continue; // a gem level is read exactly or not at all
    const d = distance(text, entry.key, maxEdits(entry.key.length));
    if (d < bestDistance) {
      best = entry;
      bestDistance = d;
      tie = false;
    } else if (d === bestDistance && d !== Infinity) {
      tie = true;
    }
  }
  if (!best) return null;
  return { entry: tie ? null : best };
}

/**
 * Names found in a line of words, left to right, the longest first at each position.
 * @param {string[]} words as read, in order
 * @returns {Array<{start:number, end:number, entry:object}>} start and end index `words` (end excluded)
 */
export function findNames(words, dict) {
  const tokens = []; // {text, word}
  words.forEach((w, word) => {
    for (const text of normalize(w).split(' ')) if (text) tokens.push({ text, word });
  });
  const found = [];
  let i = 0;
  while (i < tokens.length) {
    let step = 1;
    for (let n = Math.min(MAX_SPAN, tokens.length - i); n >= 1; n--) {
      const candidates = dict.byWords.get(n);
      if (!candidates) continue;
      const text = tokens.slice(i, i + n).map((t) => t.text).join(' ');
      const match = bestMatch(text, candidates);
      if (!match) continue;
      step = n; // a tie still uses up these words: a shorter name inside them would be a guess
      if (match.entry) found.push({ start: tokens[i].word, end: tokens[i + n - 1].word + 1, entry: match.entry });
      break;
    }
    i += step;
  }
  return found;
}
