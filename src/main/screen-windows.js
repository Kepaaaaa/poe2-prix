// Electron side of the prices on screen: the hidden capture page, the badge layer above the game,
// the currency icons, and, for checks without the game, a still image in place of the screen.
import { BrowserWindow, desktopCapturer, ipcMain, nativeImage, screen } from 'electron';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { badgeFont, toDip } from '../core/badges.js';
import { grayFromRgba, rgbaFromBgra } from '../core/image.js';
import { thumbnail } from '../core/motion.js';

const MAX_FPS = 10;
const START_TIMEOUT_MS = 10000;
const GRAB_TIMEOUT_MS = 5000;
const ICON_MAX_BYTES = 512 * 1024;
const ICON_TYPES = { '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg' };

function lockedPage(win) {
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
}

/** The screen holding the game's area (physical pixels), its capture source, and the area within it. */
async function sourceFor(rect) {
  const centre = { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 };
  const displays = screen.getAllDisplays().map((d) => ({ d, p: screen.dipToScreenRect(null, d.bounds) }));
  const holds = ({ p }) => centre.x >= p.x && centre.x < p.x + p.width && centre.y >= p.y && centre.y < p.y + p.height;
  const primary = screen.getPrimaryDisplay().id;
  const { d, p } = displays.find(holds) ?? displays.find(({ d: x }) => x.id === primary) ?? displays[0];
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } });
  const source = sources.find((s) => s.display_id === String(d.id)) ?? (sources.length === 1 ? sources[0] : null);
  if (!source) throw new Error("écran du jeu introuvable parmi les sources de capture");
  return {
    sourceId: source.id,
    display: { w: p.width, h: p.height },
    crop: { x: rect.x - p.x, y: rect.y - p.y, w: rect.w, h: rect.h },
  };
}

/**
 * The screen, through a hidden page: start(rect) on the game's area, thumbnails, grab() on demand.
 * `findSource` picks what to capture (a check can name one of its own windows).
 */
export function createScreenCapture({ here, log = () => {}, findSource = sourceFor }) {
  let win = null;
  let loaded = null;
  let session = 0;
  let nextGrab = 0;
  let thumbCallback = () => {};
  let endedCallback = () => {};
  const waiting = new Map();

  function wait(key, ms) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        waiting.delete(key);
        reject(new Error('la capture ne répond pas'));
      }, ms);
      waiting.set(key, { resolve, reject, timer });
    });
  }

  function answer(key, value) {
    const w = waiting.get(key);
    if (!w) return;
    clearTimeout(w.timer);
    waiting.delete(key);
    w.resolve(value);
  }

  function ensure() {
    if (win && !win.isDestroyed()) return loaded;
    win = new BrowserWindow({
      show: false,
      width: 320,
      height: 200,
      skipTaskbar: true,
      focusable: false,
      title: 'PoE2 Prix, capture',
      webPreferences: {
        preload: path.join(here, 'preload-capture.cjs'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        backgroundThrottling: false,
      },
    });
    lockedPage(win);
    const page = win;
    page.webContents.on('render-process-gone', (_e, details) => {
      log(`[capture] page gone: ${details.reason}`);
      for (const [key, w] of waiting) {
        clearTimeout(w.timer);
        w.reject(new Error('la page de capture s’est arrêtée'));
        waiting.delete(key);
      }
      if (win === page) win = null;
      if (!page.isDestroyed()) page.destroy();
    });
    page.webContents.on('console-message', (e) => log(`[capture] console: ${e.message}`));
    loaded = page.loadFile(path.join(here, '..', 'renderer', 'capture.html'));
    return loaded;
  }

  const fromPage = (e) => win && !win.isDestroyed() && e.sender === win.webContents;
  ipcMain.on('capture-started', (e, id, error) => fromPage(e) && answer(`start ${id}`, error));
  ipcMain.on('capture-thumb', (e, bytes, seq) => fromPage(e) && thumbCallback(bytes, seq));
  ipcMain.on('capture-frame', (e, id, frame) => fromPage(e) && answer(`grab ${id}`, frame));
  ipcMain.on('capture-ended', (e, id) => fromPage(e) && id === session && endedCallback());

  return {
    async start(rect) {
      const source = await findSource(rect);
      await ensure();
      session += 1;
      const id = session;
      win.webContents.send('capture-start', { session: id, maxFps: MAX_FPS, ...source });
      const error = await wait(`start ${id}`, START_TIMEOUT_MS);
      if (error) throw new Error(error);
    },
    stop() {
      session += 1;
      if (win && !win.isDestroyed()) win.webContents.send('capture-stop');
    },
    async grab() {
      if (!win || win.isDestroyed()) throw new Error('capture arrêtée');
      nextGrab += 1;
      const id = nextGrab;
      win.webContents.send('capture-grab', id);
      const frame = await wait(`grab ${id}`, GRAB_TIMEOUT_MS);
      if (frame.error) throw new Error(frame.error);
      return frame;
    },
    onThumb(callback) {
      thumbCallback = callback;
    },
    onEnded(callback) {
      endedCallback = callback;
    },
    destroy() {
      if (win && !win.isDestroyed()) win.destroy();
      win = null;
    },
  };
}

/** A still image in place of the screen, as if the game showed it, for checks without the game: one picture, number 1. */
export function createImageCapture(file) {
  const image = nativeImage.createFromPath(file);
  if (image.isEmpty()) throw new Error(`image illisible : ${file}`);
  const { width, height } = image.getSize();
  const rgba = rgbaFromBgra(image.toBitmap());
  const gray = grayFromRgba(rgba);
  const thumb = thumbnail(gray, width, height);
  let timer = null;
  let thumbCallback = () => {};
  return {
    game: { isGame: true, x: 0, y: 0, w: width, h: height },
    dataUrl: image.toDataURL(),
    async start() {
      clearInterval(timer);
      timer = setInterval(() => thumbCallback(thumb, 1), 1000 / MAX_FPS);
    },
    stop() {
      clearInterval(timer);
      timer = null;
    },
    async grab() {
      return { gray, rgba, width, height, seq: 1 };
    },
    onThumb(callback) {
      thumbCallback = callback;
    },
    destroy() {},
  };
}

/**
 * The transparent layer over the game that draws the badges. It never takes the focus or the mouse,
 * and is left out of screen captures. With `background` (a check without the game) it covers that
 * image instead of the game; `stayHidden` keeps it off the screen.
 */
export function createBadgeLayer({ here, background = null, stayHidden = false, onDrawn = () => {}, log = () => {} }) {
  let win = null;
  let loaded = null;
  let icons = null;
  let lastCount = 0;

  function ensure() {
    if (win && !win.isDestroyed()) return loaded;
    win = new BrowserWindow({
      show: false,
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      focusable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      fullscreenable: false,
      minimizable: false,
      maximizable: false,
      hasShadow: false,
      title: 'PoE2 Prix, pastilles',
      webPreferences: {
        preload: path.join(here, 'preload-badges.cjs'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });
    win.setIgnoreMouseEvents(true);
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setContentProtection(true);
    lockedPage(win);
    const page = win;
    loaded = page.loadFile(path.join(here, '..', 'renderer', 'badges.html')).then(() => {
      if (page.isDestroyed()) return;
      if (icons) page.webContents.send('icons', icons);
      if (background) page.webContents.send('background', background);
    });
    return loaded;
  }

  ipcMain.on('badges-drawn', (e, count) => {
    if (win && !win.isDestroyed() && e.sender === win.webContents) onDrawn(count);
  });

  return {
    /**
     * list in the frame's pixels, each badge with an id (the same id: the same badge, moved or
     * not); frame: the frame's size; rect: the game's area in physical screen pixels. Called on
     * every picture while the scene moves: the page moves the badges, it does not draw them again.
     */
    async show(list, frame, rect) {
      await ensure();
      const bounds = background
        ? { x: 0, y: 0, width: frame.width, height: frame.height }
        : screen.screenToDipRect(null, { x: rect.x, y: rect.y, width: rect.w, height: rect.h });
      const now = win.getBounds();
      if (['x', 'y', 'width', 'height'].some((k) => now[k] !== bounds[k])) win.setBounds(bounds);
      const ratio = frame.width / bounds.width;
      const badges = list.map((badge) => {
        const dip = toDip(badge, ratio);
        return {
          id: badge.id,
          x: Math.round(dip.x),
          y: Math.round(dip.y),
          font: badgeFont(dip.h),
          text: dip.text,
          unit: dip.unit,
          tier: dip.tier,
        };
      });
      win.webContents.send('badges', badges);
      const changed = badges.length !== lastCount;
      lastCount = badges.length;
      if (stayHidden) return;
      if (!badges.length) {
        win.hide();
        return;
      }
      if (changed || !win.isVisible()) win.showInactive(); // not on every move: once per new set
      if (changed) {
        log(`[screen] layer: ${badges.length} badges, visible ${win.isVisible()}, `
          + `on top ${win.isAlwaysOnTop()}, bounds ${JSON.stringify(win.getBounds())}`);
      }
    },
    clear() {
      lastCount = 0;
      if (!win || win.isDestroyed()) return;
      win.webContents.send('badges', []);
      if (!stayHidden) win.hide();
    },
    setIcons(value) {
      icons = value;
      if (win && !win.isDestroyed()) win.webContents.send('icons', value);
    },
    async capture() {
      return win.webContents.capturePage(undefined, { stayHidden: true });
    },
  };
}

/** The divine and exalted icons as data addresses, downloaded once into `dir`. */
export async function loadIcons(urls, dir, userAgent) {
  const icons = {};
  for (const [unit, key] of [['div', 'divine'], ['ex', 'exalted']]) {
    const url = urls?.[key];
    if (typeof url !== 'string' || !url.startsWith('https://')) continue;
    const ext = path.extname(new URL(url).pathname).toLowerCase();
    const type = ICON_TYPES[ext];
    if (!type) continue;
    const file = path.join(dir, `${key}${ext}`);
    let bytes = await readFile(file).catch(() => null);
    if (!bytes) {
      const response = await fetch(url, { headers: { 'User-Agent': userAgent } });
      if (!response.ok) throw new Error(`icône ${key} : HTTP ${response.status}`);
      bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length > ICON_MAX_BYTES) throw new Error(`icône ${key} trop grande`);
      await mkdir(dir, { recursive: true });
      await writeFile(file, bytes);
    }
    icons[unit] = `data:${type};base64,${bytes.toString('base64')}`;
  }
  return icons;
}
