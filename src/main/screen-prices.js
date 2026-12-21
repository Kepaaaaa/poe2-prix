// Prices on screen: while the game is in front, watch its area. Once a second, while the picture
// holds together (still, or sliding as the camera follows the character), read the names on it and
// show a badge beside each priced one; between reads, the badges follow the scene. No Electron
// here: the capture, the badge layer and the screen helper are passed in.
import { planBadges } from '../core/badges.js';
import { buildDictionary, findNames } from '../core/labels.js';
import { createTracker, moveFramePoint } from '../core/track.js';

const POLL_MS = 1000;
const READ_EVERY_MS = 1000;
const SUMMARY_MS = 5000; // how often the log sums up the picture's motion and the reads
const THUMB_W = 160;
const THUMB_H = 90;
const STEADY = 2; // pictures in a row the scene was followed before a read
const SAME_PX = 48; // a badge read this close to one on screen, with the same text, is that one again

/** How much to enlarge a frame before reading it: labels are smaller on small screens. */
export function ocrScale(height) {
  return Math.min(2, Math.max(1, 1620 / height));
}

/** The priced names found in the lines read, for the log: names from the price list, never the screen's other text. */
function namesIn(lines, dict) {
  return lines.flatMap((l) => findNames((l.words ?? []).map((w) => w[0]), dict).map((m) => m.entry.name));
}

/** The badges where a map of the scene's move takes them; size: the frame's, in pixels. */
function carried(list, map, size) {
  return list.map((badge) => {
    const [x, y] = moveFramePoint(map, badge.x, badge.y, size.width, size.height, THUMB_W, THUMB_H);
    return { ...badge, x, y };
  });
}

/**
 * @param {object} deps
 * @param {{start():Promise<{lang:string|null}>, game():Promise<object>, ocr(gray, w, h, opts):Promise<{lines}>, stop():Promise<void>}} deps.helper
 * @param {() => Promise<object>} deps.getMarket
 * @param {() => {minBadgeEx:number|'div'}} deps.getSettings
 * @param {{start(rect):Promise<void>, stop():void, grab():Promise<{gray, rgba, width, height, seq}>, onThumb(cb):void, onEnded?(cb):void}} deps.capture
 *   rect: the game's client area in physical screen pixels; thumbnails are 160 × 90 grey images of it,
 *   passed with the number of their picture (the same again when the screen did not change); a
 *   grabbed frame has the number of its picture too
 * @param {{show(list, frame, rect):void, clear():void}} deps.badges list in the frame's pixels, each
 *   badge with an id: a badge with the same id as before is the same one, moved or not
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
  const tracker = createTracker({ width: THUMB_W, height: THUMB_H });
  let steady = 0; // pictures in a row the scene was followed
  let latestSeq = null;
  let generation = 0; // grows when the picture changes or the target does: a read from before is stale
  let reading = false;
  let lastReadAt = -Infinity;
  let shown = []; // the badges on screen, in the frame's pixels as of the latest picture
  let frameSize = null; // { width, height } of the frames the badges were read on
  let nextId = 1;
  let captureFailed = false;
  const dictionaries = new WeakMap();
  let stats = null;
  let statsSince = now();

  /** Adds to the figures the log sums up every few seconds. */
  function count(key, value = 1) {
    stats ??= {
      images: 0, still: 0, moved: 0, lost: 0, travel: 0, change: 0, trackMs: 0, reads: 0, dropped: 0, failed: 0,
    };
    if (key === 'change') stats.change = Math.max(stats.change, value);
    else if (key in stats) stats[key] += value;
    if (now() - statsSince < SUMMARY_MS) return;
    const s = stats;
    const seconds = (now() - statsSince) / 1000;
    log(`[screen] ${Math.round(seconds)} s: ${s.images} images, ${s.still} still, ${s.moved} moved `
      + `(${Math.round(s.travel / seconds)} px/s), ${s.lost} lost, change up to ${s.change.toFixed(1)}, `
      + `following ${(s.trackMs / Math.max(1, s.images)).toFixed(1)} ms each; ${s.reads} reads, `
      + `${s.dropped} dropped (picture changed, or the game left the front), ${s.failed} failed`);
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
    shown = [];
    badges.clear();
  }

  /** The tracker starts again: nothing seen before is within reach. */
  function forget() {
    tracker.reset();
    steady = 0;
    latestSeq = null;
  }

  function lose() {
    if (!target) return;
    target = null;
    generation += 1;
    forget();
    capture.stop();
    hideBadges();
  }

  /**
   * Gives each badge read the id of the one on screen it is, if any: that one stays as it is, moved
   * a little if need be, and does not pop in again. Also how far off the badges carried along were.
   */
  function keepIds(list) {
    const left = [...shown];
    const drifts = [];
    const kept = list.map((badge) => {
      let best = -1;
      let distance = SAME_PX;
      left.forEach((old, i) => {
        if (old.text !== badge.text || old.unit !== badge.unit) return;
        const d = Math.hypot(old.x - badge.x, old.y - badge.y);
        if (d <= distance) {
          best = i;
          distance = d;
        }
      });
      if (best < 0) return { ...badge, id: nextId++ };
      drifts.push(distance);
      return { ...badge, id: left.splice(best, 1)[0].id };
    });
    return { list: kept, drifts };
  }

  async function draw(list, size) {
    try {
      await badges.show(list, size, target);
    } catch (e) {
      log(`[screen] badges failed: ${e.message}`);
    }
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
      forget();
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
      const { lines, ms } = await helper.ocr(frame.gray, frame.width, frame.height, { scale });
      count('reads');
      if (!(await gameInFront()) || started !== generation || !enabled || !target) {
        count('dropped');
        return;
      }
      const map = tracker.since(frame.seq); // where the scene went since that picture
      if (!map) {
        count('dropped');
        return;
      }
      const setting = getSettings().minBadgeEx;
      const minEx = setting === 'div' ? market.exaltedPerDivine : Number(setting) || 1;
      const size = { width: frame.width, height: frame.height };
      const planned = planBadges(lines, dictionaryFor(market), frame, { exaltedPerDivine: market.exaltedPerDivine, minEx });
      const { list, drifts } = keepIds(carried(planned, map, size));
      shown = list;
      frameSize = size;
      await badges.show(list, frame, target);
      if (started !== generation) hideBadges(); // the picture changed while they were being drawn
      const off = drifts.length
        ? ` (${drifts.length} carried along, off by ${Math.round(drifts.reduce((a, b) => a + b, 0) / drifts.length)} px, `
          + `at most ${Math.round(Math.max(...drifts))})`
        : '';
      log(`[screen] ${frame.width}x${frame.height}: ${lines.length} lines read in ${ms} ms, ${list.length} badges${off}, `
        + `${latestSeq - frame.seq} pictures later; names: ${namesIn(lines, dictionaryFor(market)).join(', ') || 'none'}`);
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

  capture.onThumb((thumb, seq) => {
    if (!enabled || !target) return;
    const began = performance.now();
    const step = tracker.push(thumb, seq);
    latestSeq = seq;
    count('trackMs', performance.now() - began);
    count('images');
    count('change', step.change);
    count(step.kind === 'repeat' ? 'still' : step.kind);
    if (step.kind === 'lost') {
      generation += 1; // a read under way is of a picture out of reach
      steady = 0;
      if (shown.length) hideBadges();
      return;
    }
    steady = step.kind === 'first' ? 0 : steady + 1;
    if (step.kind === 'moved') {
      const size = frameSize ?? { width: target.w, height: target.h };
      const [x, y] = moveFramePoint(step.map, size.width / 2, size.height / 2, size.width, size.height, THUMB_W, THUMB_H);
      count('travel', Math.hypot(x - size.width / 2, y - size.height / 2));
      if (shown.length) {
        shown = carried(shown, step.map, frameSize);
        draw(shown, frameSize);
      }
    }
    if (steady >= STEADY && !reading && now() - lastReadAt >= READ_EVERY_MS) read();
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
