// Price badges beside the names read on screen: what they say, and where they go.

import { UNIQUE_TEXT } from './filter.js';
import { findNames } from './labels.js';

export { UNIQUE_TEXT };

const GAP_PX = 8; // between the name and its badge, in image pixels
const UNIQUE_COLOUR_DISTANCE = 45;
const TEXT_SHARE = 0.15; // share of the box's pixels taken as text: those farthest from the background

function number(value) {
  return value.toLocaleString('fr-BE', { maximumFractionDigits: value < 10 ? 1 : 0 });
}

/**
 * "4,3" ex under 1 div, "6" div from 1 div; a unique base shows its range, in the unit of its maximum.
 * @returns {{text:string, unit:'div'|'ex'}}
 */
export function formatBadge(entry, exaltedPerDivine) {
  const low = entry.kind === 'uniqueBase' ? entry.min : entry.divine;
  const high = entry.kind === 'uniqueBase' ? entry.max : entry.divine;
  const unit = high >= 1 ? 'div' : 'ex';
  const factor = unit === 'div' ? 1 : exaltedPerDivine;
  const a = number(low * factor);
  const b = number(high * factor);
  return { text: a === b ? b : `${a}–${b}`, unit };
}

/** What the threshold compares: the price, or the top of the range, in Exalted Orbs. */
export function badgeMaxEx(entry, exaltedPerDivine) {
  return (entry.kind === 'uniqueBase' ? entry.max : entry.divine) * exaltedPerDivine;
}

export function isUniqueColour([r, g, b]) {
  const [ur, ug, ub] = UNIQUE_TEXT;
  return Math.hypot(r - ur, g - ug, b - ub) <= UNIQUE_COLOUR_DISTANCE;
}

const median = (values) => {
  const sorted = Float64Array.from(values).sort();
  return sorted[sorted.length >> 1];
};

/**
 * Colour of the text in a box: the background is the median colour, the text is the average
 * of the pixels farthest from it.
 * @param {Uint8ClampedArray|Uint8Array} rgba
 * @param {{x:number, y:number, w:number, h:number}} box image pixels
 */
export function labelTextColour(rgba, width, box) {
  const height = Math.floor(rgba.length / 4 / width);
  const x0 = Math.max(0, Math.floor(box.x));
  const y0 = Math.max(0, Math.floor(box.y));
  const x1 = Math.min(width, Math.ceil(box.x + box.w));
  const y1 = Math.min(height, Math.ceil(box.y + box.h));
  const r = [];
  const g = [];
  const b = [];
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * width + x) * 4;
      r.push(rgba[i]);
      g.push(rgba[i + 1]);
      b.push(rgba[i + 2]);
    }
  }
  if (!r.length) return [0, 0, 0];
  const bg = [median(r), median(g), median(b)];
  const far = r
    .map((_, i) => ({ i, d: Math.hypot(r[i] - bg[0], g[i] - bg[1], b[i] - bg[2]) }))
    .sort((p, q) => q.d - p.d)
    .slice(0, Math.max(1, Math.round(r.length * TEXT_SHARE)));
  const mean = (channel) => far.reduce((sum, p) => sum + channel[p.i], 0) / far.length;
  return [mean(r), mean(g), mean(b)];
}

/**
 * Badges for the lines the screen helper read.
 * @param {Array<{words:Array<[string, number, number, number, number]>}>} lines words as [text, x, y, w, h]
 * @param {{rgba:Uint8ClampedArray|Uint8Array, width:number}} frame the image the lines were read from
 * @returns {Array<{x, y, h, text, unit}>} x is the badge's left edge, y its vertical centre, in image pixels
 */
export function planBadges(lines, dict, frame, { exaltedPerDivine, minEx }) {
  if (!(exaltedPerDivine > 0)) return [];
  const badges = [];
  for (const line of lines) {
    const words = line.words ?? [];
    for (const { start, end, entry } of findNames(words.map((w) => w[0]), dict)) {
      if (badgeMaxEx(entry, exaltedPerDivine) < minEx) continue;
      const span = words.slice(start, end);
      const x0 = Math.min(...span.map((w) => w[1]));
      const y0 = Math.min(...span.map((w) => w[2]));
      const x1 = Math.max(...span.map((w) => w[1] + w[3]));
      const y1 = Math.max(...span.map((w) => w[2] + w[4]));
      if (entry.kind === 'uniqueBase') {
        const colour = labelTextColour(frame.rgba, frame.width, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
        if (!isUniqueColour(colour)) continue;
      }
      badges.push({ x: x1 + GAP_PX, y: (y0 + y1) / 2, h: y1 - y0, ...formatBadge(entry, exaltedPerDivine) });
    }
  }
  return badges;
}

/** Image pixels to the badge window's pixels: divided by the display's scale, then moved by `origin`. */
export function toDip(badge, scaleFactor, origin = { x: 0, y: 0 }) {
  return {
    ...badge,
    x: origin.x + badge.x / scaleFactor,
    y: origin.y + badge.y / scaleFactor,
    h: badge.h / scaleFactor,
  };
}

/** Text size of a badge, from the height of the line read (both in the same pixels). */
export const BADGE_FONT_RATIO = 1.6;
export const MIN_BADGE_FONT = 18;

export function badgeFont(lineHeight) {
  return Math.round(Math.max(MIN_BADGE_FONT, BADGE_FONT_RATIO * lineHeight));
}

/**
 * The rectangle a badge takes once drawn, a little generously: value, icon, padding and border.
 * In the badge's own pixels.
 */
export function badgeArea(badge) {
  const font = badgeFont(badge.h);
  const w = (badge.text.length * 0.65 + 2.6) * font + 8;
  const h = 1.8 * font;
  return { x: badge.x - 4, y: badge.y - h / 2, w, h };
}
