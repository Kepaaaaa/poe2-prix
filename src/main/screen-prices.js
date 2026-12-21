// Prices on screen: while the game is in front, watch its area; once the picture is still, read
// the names on it and show a badge beside each priced one. No Electron here: the capture, the
// badge layer and the screen helper are passed in.
import { badgeArea, planBadges } from '../core/badges.js';
import { buildDictionary, findNames } from '../core/labels.js';
import { createMotionGate } from '../core/motion.js';

const POLL_MS = 1000;
const READ_EVERY_MS = 1000;
const SUMMARY_MS = 5000; // how often the log sums up the picture's motion and the reads
const THUMB_W = 160;
const THUMB_H = 90;

/** How much to enlarge a frame before reading it: labels are smaller on small screens. */
export function ocrScale(height) {
  return Math.min(2, Math.max(1, 1620 / height));
}

/** The priced names found in the lines read, for the log: names from the price list, never the screen's other text. */
function namesIn(lines, dict) {
  return lines.flatMap((l) => findNames((l.words ?? []).map((w) => w[0]), dict).map((m) => m.entry.name));
}

/** Where a badge sits, in thumbnail pixels: change there is our own drawing, not the game's. */
function maskOf(badge, frame) {
  const area = badgeArea(badge);
  const sx = THUMB_W / frame.width;
  const sy = THUMB_H / frame.height;
  return { x: area.x * sx - 1, y: area.y * sy - 1, w: area.w * sx + 2, h: area.h * sy + 2 };
}

/**
 * @param {object} deps
 * @param {{start():Promise<{lang:string|null}>, game():Promise<object>, ocr(gray, w, h, opts):Promise<{lines}>, stop():Promise<void>}} deps.helper
 * @param {() => Promise<object>} deps.getMarket
 * @param {() => {minBadgeEx:number|'div'}} deps.getSettings
 * @param {{start(rect):Promise<void>, stop():void, grab():Promise<{gray, rgba, width, height}>, onThumb(cb):void, onEnded?(cb):void}} deps.capture
 *   rect: the game's client area in physical screen pixels; thumbnails are 160 × 90 grey images of it
 * @param {{show(list, frame, rect):void, clear():void}} deps.badges list in the frame's pixels
 * @param {(text:string) => void} deps.notify a balloon
 * @param {() => void} [deps.onDisabled] screen prices turned themselves off
 */
export function createScreenPrices({
  helper,
  getMarket,
  getSettings,
  capture,
  badges,
  notify,
  onDisabled = () => {},
  log = () => {},
  every = (ms, fn) => {
    const timer = setInterval(fn, ms);
    return () => clearInterval(timer);
  },
  now = Date.now,
}) {
  let enabled = false;
  let cancelPoll = null;
  let polling = false;
  let target = null;
  let gate = createMotionGate({ width: THUMB_W });
  let generation = 0; // grows with every motion or change of target: a read from before is stale
  let reading = false;
  let lastReadAt = -Infinity;
  let shown = false;
  let masks = [];
  let captureFailed = false;
  const dictionaries = new WeakMap();
  let stats = null;
  let statsSince = now();

  function count(key, value = 1) {
    stats ??= { thumbs: 0, moving: 0, stable: 0, maxDifference: 0, reads: 0, dropped: 0, failed: 0 };
    if (key === 'difference') stats.maxDifference = Math.max(stats.maxDifference, value);
    else stats[key] += value;
    if (now() - statsSince < SUMMARY_MS) return;
    const s = stats;
    log(`[screen] ${Math.round((now() - statsSince) / 1000)} s: ${s.thumbs} images, ${s.moving} moving, `
      + `${s.stable} still, change up to ${s.maxDifference.toFixed(1)}; ${s.reads} reads, `
      + `${s.dropped} dropped (motion, or the game left the front), ${s.failed} failed`);
    stats = null;
    statsSince = now();
  }

  function dictionaryFor(market) {
    let dict = dictionaries.get(market);
    if (!dict) {
      dict = buildDictionary(market);
      dictionaries.set(market, dict);
    }
    return dict;
  }

  function hideBadges() {
    shown = false;
    masks = [];
    badges.clear();
  }

  function lose() {
    if (!target) return;
    target = null;
    generation += 1;
    capture.stop();
    hideBadges();
  }

  async function poll() {
    if (polling || !enabled) return;
    polling = true;
    try {
      let game = null;
      try {
        game = await helper.game();
      } catch (e) {
        log(`[screen] game check failed: ${e.message}`);
      }
      if (!enabled) return;
      if (!(game?.isGame && game.w > 0 && game.h > 0)) {
        lose();
        return;
      }
      const same = target && ['x', 'y', 'w', 'h'].every((k) => target[k] === game[k]);
      if (same) return;
      lose();
      const wanted = { x: game.x, y: game.y, w: game.w, h: game.h };
      target = wanted;
      gate = createMotionGate({ width: THUMB_W });
      try {
        await capture.start(wanted);
        captureFailed = false;
      } catch (e) {
        if (target !== wanted) return; // stopped or replaced while starting: not a failure
        target = null;
        log(`[screen] capture failed: ${e.message}`);
        if (!captureFailed) notify(`Capture de l'écran impossible : ${e.message}`);
        captureFailed = true;
      }
    } finally {
      polling = false;
    }
  }

  /**
   * Whether the game is still in front, asked right before and after a read: the regular check
   * comes once a second, and another window may have come in front since. When not, the capture
   * stops at once.
   */
  async function gameInFront() {
    let game = null;
    try {
      game = await helper.game();
    } catch (e) {
      log(`[screen] game check failed: ${e.message}`);
    }
    if (game?.isGame) return true;
    lose();
    return false;
  }

  async function read() {
    reading = true;
    lastReadAt = now();
    const started = generation;
    try {
      const frame = await capture.grab();
      if (!(await gameInFront()) || started !== generation) return; // that frame may not be the game's
      const market = await getMarket();
      const scale = ocrScale(frame.height);
      const { lines } = await helper.ocr(frame.gray, frame.width, frame.height, { scale });
      count('reads');
      if (!(await gameInFront()) || started !== generation || !enabled || !target) {
        count('dropped');
        return;
      }
      const setting = getSettings().minBadgeEx;
      const minEx = setting === 'div' ? market.exaltedPerDivine : Number(setting) || 1;
      const list = planBadges(lines, dictionaryFor(market), frame, { exaltedPerDivine: market.exaltedPerDivine, minEx });
      shown = list.length > 0;
      masks = list.map((b) => maskOf(b, frame));
      await badges.show(list, frame, target);
      if (started !== generation) hideBadges(); // moved while they were being drawn
      log(`[screen] ${frame.width}x${frame.height}: ${lines.length} lines read, ${list.length} badges; `
        + `names: ${namesIn(lines, dictionaryFor(market)).join(', ') || 'none'}`);
    } catch (e) {
      count('failed');
      log(`[screen] read failed: ${e.message}`);
    } finally {
      reading = false;
    }
  }

  capture.onEnded?.(() => {
    log('[screen] capture ended, started again at the next check');
    lose();
  });

  capture.onThumb((thumb) => {
    if (!enabled || !target) return;
    const state = gate.push(thumb, masks);
    count('thumbs');
    count('difference', gate.difference);
    if (state === 'moving' || state === 'stable') count(state);
    if (state === 'moving') {
      generation += 1;
      if (shown) hideBadges();
    } else if (state === 'stable' && !reading && now() - lastReadAt >= READ_EVERY_MS) {
      read();
    }
  });

  async function start() {
    enabled = true;
    if (cancelPoll) return;
    try {
      const { lang } = await helper.start();
      if (!lang) throw new Error('aucune langue de reconnaissance de texte dans Windows');
    } catch (e) {
      enabled = false;
      log(`[screen] helper failed: ${e.message}`);
      notify(`Prix à l'écran coupés : la lecture de l'écran ne démarre pas (${e.message}). `
        + 'Réactivez-les dans le menu. Le filtre de marché marche toujours.');
      onDisabled();
      return;
    }
    if (!enabled || cancelPoll) return;
    cancelPoll = every(POLL_MS, poll);
    await poll();
  }

  async function stop() {
    enabled = false;
    cancelPoll?.();
    cancelPoll = null;
    lose();
    await helper.stop();
  }

  return {
    start,
    stop,
    setEnabled: (on) => (on ? start() : stop()),
    /** The game's area now, for calibration; null when the game is not in front. */
    async snapshot() {
      return target ? capture.grab() : null;
    },
  };
}
