// How loud the base filter (NeverSink's) already shows an item, so our blocks only ever raise it.
// NeverSink tags each block: "Show # $type->currency $tier->a !currency_a", the last word naming
// its style. Its S style ranks 4, its a, b and c styles 3 to 1, hidden items 0.

const AREA_LEVEL = 80; // NeverSink is read as in late maps
const RARITIES = ['Normal', 'Magic', 'Rare', 'Unique'];
const ACTION = /^(Set|Play|MinimapIcon|CustomAlertSound|DisableDropSound|EnableDropSound)/;
const OPERATOR = /^(==|!=|<=|>=|<|>|=|!)$/;

function styleRank(kind, head) {
  if (kind !== 'Show') return 0;
  const style = head.match(/!(\w+)/)?.[1] ?? '';
  if (style === 'apex_stier') return 4;
  if (/_a$/.test(style)) return 3;
  if (/_b$/.test(style)) return 2;
  if (/_c$/.test(style)) return 1;
  if (/_[de]$/.test(style) || style === 'utility_unknownitem') return 0;
  return Infinity; // a style of its own (stacks of splinters, multi-unique bases...): left alone
}

function parseCondition(line) {
  const tokens = [...line.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2]);
  const key = tokens.shift();
  const op = OPERATOR.test(tokens[0] ?? '') ? tokens.shift() : '';
  return { key, op, values: tokens };
}

function compare(x, op, values) {
  const nums = values.map(Number);
  const [v] = nums;
  switch (op) {
    case '<': return x < v;
    case '<=': return x <= v;
    case '>': return x > v;
    case '>=': return x >= v;
    case '!=': case '!': return !nums.includes(x);
    default: return nums.includes(x);
  }
}

/** Whether one condition holds for a plain item lying on the ground. */
function holds({ key, op, values }, item) {
  switch (key) {
    case 'BaseType':
      if (op === '==') return values.includes(item.name);
      if (op === '!=' || op === '!') return !values.includes(item.name);
      return values.some((v) => item.name.includes(v));
    case 'Class':
      return true; // the base type already names the item
    case 'Rarity': {
      if (!item.unique) return false; // currency and gems have none
      const ranks = values.map((v) => RARITIES.indexOf(v));
      return compare(RARITIES.indexOf('Unique'), op, ranks);
    }
    case 'StackSize':
      return compare(item.stack, op, values);
    case 'GemLevel':
      return item.gemLevel != null && compare(item.gemLevel, op, values);
    case 'AreaLevel':
      return compare(AREA_LEVEL, op, values);
    case 'Quality':
    case 'Sockets':
      return compare(0, op, values);
    default:
      // True/False conditions (Corrupted, Mirrored...) are false for a plain item; any other
      // condition is a special case that does not decide its usual look
      return values.length === 1 && /^false$/i.test(values[0]);
  }
}

function parseBlocks(text) {
  const blocks = [];
  let block = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const kind = line.match(/^(Show|Hide|Minimal)\b/)?.[1];
    if (kind) {
      block = { kind, head: line, rank: styleRank(kind, line), conditions: [], continues: false };
      blocks.push(block);
    } else if (block && line && !line.startsWith('#') && !ACTION.test(line)) {
      if (line === 'Continue') block.continues = true;
      else block.conditions.push(parseCondition(line));
    }
  }
  // blocks that go on to the next ones do not decide; blocks without a base type are not read
  return blocks.filter((b) => !b.continues && b.conditions.some((c) => c.key === 'BaseType'));
}

/**
 * @returns {null | {forItem(name:string, options?:{unique?:boolean, gemLevel?:number}):
 *   {rankAt(stack:number):number, stackBreaks:number[]}}}
 *   null when the filter has no NeverSink tier tags: nothing then holds our tiers back.
 */
export function readBaseTiers(text) {
  if (!/^Show\b.*\$tier->/m.test(text ?? '')) return null;
  const blocks = parseBlocks(text);
  const cache = new Map();
  return {
    forItem(name, { unique = false, gemLevel } = {}) {
      const key = `${name}|${unique}|${gemLevel}`;
      if (cache.has(key)) return cache.get(key);
      const probe = { name, unique, gemLevel, stack: 1 };
      const candidates = blocks.filter((b) => b.conditions.every((c) => c.key !== 'BaseType' || holds(c, probe)));
      const stackBreaks = [...new Set(candidates.flatMap((b) => b.conditions
        .filter((c) => c.key === 'StackSize')
        .flatMap((c) => c.values.map(Number).filter(Number.isFinite).flatMap((v) => [v, v + 1]))))]
        .sort((a, b) => a - b);
      const result = {
        stackBreaks,
        rankAt(stack) {
          const item = { ...probe, stack };
          return candidates.find((b) => b.conditions.every((c) => holds(c, item)))?.rank ?? 0;
        },
      };
      cache.set(key, result);
      return result;
    },
  };
}
