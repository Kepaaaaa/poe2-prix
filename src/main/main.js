// Electron main process: watches the clipboard, shows the overlay, owns the tray icon.
// It never sends input to the game, never reads its memory and never writes the clipboard.

import { app, BrowserWindow, Menu, Tray, clipboard, ipcMain, nativeImage, screen, shell } from 'electron';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { isItemText } from '../core/parse.js';
import { buildStatIndex } from '../core/stats.js';
import { baseTypesFrom } from '../core/categories.js';
import { RateLimiter } from '../core/ratelimit.js';
import { TRADE_SITE, TradeClient, userAgent } from '../core/trade.js';
import { NinjaClient } from '../core/ninja.js';
import { cachedJson } from '../core/cache.js';
import { createChecker } from '../core/checker.js';
import { loadSettings, saveSettings } from './settings.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const DAY = 24 * 60 * 60 * 1000;
const BOOK_MAX_AGE = 30 * 60 * 1000;
const CLIPBOARD_POLL_MS = 250;
const CURSOR_POLL_MS = 200;
const CLOSE_DISTANCE_PX = 150;
const OVERLAY_WIDTH = 440;
const KNOWN_LEAGUES = ['Conquerors of Wraeclast', 'HC Conquerors of Wraeclast', 'Standard', 'Hardcore'];

app.setPath('userData', path.join(app.getPath('appData'), 'poe2-prix'));
const userData = app.getPath('userData');
const settingsFile = path.join(userData, 'settings.json');
const cacheDir = path.join(userData, 'cache');
const samplesDir = path.join(app.getAppPath(), 'samples');

// For checks without the game: POE2_PRIX_TEST_ITEM=<file> prices that file at startup,
// POE2_PRIX_CAPTURE=<png> saves the overlay once a result is shown, then quits.
const testItemFile = process.env.POE2_PRIX_TEST_ITEM;
const captureFile = process.env.POE2_PRIX_CAPTURE;

if (!app.requestSingleInstanceLock()) {
  app.exit(0); // another copy is running: it reopens its last result (second-instance)
}

let settings = loadSettings(settingsFile);
saveSettings(settingsFile, settings); // creates the file on first run, so it can be edited

const ua = userAgent(settings.contact);
const limiter = new RateLimiter();
const trade = new TradeClient({ limiter, userAgent: ua });
const ninja = new NinjaClient({ userAgent: ua });

let overlay = null;
let tray = null;
let lastState = null;
let leagues = KNOWN_LEAGUES;
let cursorTimer = null;

function memo(load, maxAgeMs) {
  let value = null;
  let at = 0;
  const get = () => {
    if (!value || Date.now() - at > maxAgeMs) {
      at = Date.now();
      value = load().catch((e) => {
        value = null;
        throw e;
      });
    }
    return value;
  };
  get.reset = () => {
    value = null;
  };
  return get;
}

const getIndex = memo(
  async () => buildStatIndex(await cachedJson(path.join(cacheDir, 'stats.json'), DAY, () => trade.data('stats'))),
  DAY,
);
const getBaseTypes = memo(
  async () => baseTypesFrom(await cachedJson(path.join(cacheDir, 'items.json'), DAY, () => trade.data('items'))),
  DAY,
);
const getBook = memo(() => ninja.load(settings.league), BOOK_MAX_AGE);

const logFile = process.env.POE2_PRIX_LOG;

function debugLog(line) {
  if (logFile) appendFileSync(logFile, `${new Date().toISOString()} ${line}\n`);
}

function emit(state) {
  debugLog(JSON.stringify(state));
  lastState = state;
  overlay?.webContents.send('state', state);
  updateTrayMenu();
}

const checker = createChecker({
  trade,
  getBook,
  getIndex,
  getBaseTypes,
  getSettings: () => settings,
  emit,
});

function updateSettings(changes) {
  const leagueChanged = changes.league && changes.league !== settings.league;
  settings = { ...settings, ...changes };
  saveSettings(settingsFile, settings);
  if (leagueChanged) getBook.reset();
  updateTrayMenu();
}

function createOverlay() {
  overlay = new BrowserWindow({
    width: OVERLAY_WIDTH,
    height: 220,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    movable: true,
    skipTaskbar: true,
    alwaysOnTop: true,
    fullscreenable: false,
    minimizable: false,
    maximizable: false,
    hasShadow: false,
    title: 'PoE2 Prix',
    webPreferences: {
      preload: path.join(here, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  overlay.setAlwaysOnTop(true, 'screen-saver');
  overlay.loadFile(path.join(here, '..', 'renderer', 'overlay.html'));
  overlay.webContents.on('did-finish-load', () => {
    if (lastState) overlay.webContents.send('state', lastState);
  });
  overlay.on('blur', () => {
    if (!captureFile) hideOverlay();
  });
  overlay.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  overlay.webContents.on('will-navigate', (e) => e.preventDefault());
}

function placeNearCursor() {
  const cursor = screen.getCursorScreenPoint();
  const area = screen.getDisplayNearestPoint(cursor).workArea;
  const [w, h] = overlay.getSize();
  let x = cursor.x + 24;
  if (x + w > area.x + area.width) x = cursor.x - 24 - w;
  x = Math.max(area.x, Math.min(x, area.x + area.width - w));
  const y = Math.max(area.y, Math.min(cursor.y - 60, area.y + area.height - h));
  overlay.setPosition(Math.round(x), Math.round(y));
}

function showOverlay() {
  if (!overlay) createOverlay();
  placeNearCursor();
  overlay.show();
  overlay.focus();
  startCursorWatch();
}

function hideOverlay() {
  stopCursorWatch();
  if (overlay?.isVisible()) overlay.hide();
  checker.cancel();
}

// Close the overlay when the mouse goes well away from it (to the next item, or back to the game).
function startCursorWatch() {
  stopCursorWatch();
  cursorTimer = setInterval(() => {
    if (!overlay?.isVisible() || captureFile) return;
    const c = screen.getCursorScreenPoint();
    const b = overlay.getBounds();
    const dx = Math.max(b.x - c.x, 0, c.x - (b.x + b.width));
    const dy = Math.max(b.y - c.y, 0, c.y - (b.y + b.height));
    if (Math.hypot(dx, dy) > CLOSE_DISTANCE_PX) hideOverlay();
  }, CURSOR_POLL_MS);
}

function stopCursorWatch() {
  if (cursorTimer) clearInterval(cursorTimer);
  cursorTimer = null;
}

function saveSample(text) {
  try {
    mkdirSync(samplesDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    writeFileSync(path.join(samplesDir, `${stamp}.txt`), text);
  } catch (e) {
    console.error('[samples]', e);
  }
}

function onItemCopied(text) {
  if (settings.saveSamples) saveSample(text);
  showOverlay();
  checker.check(text);
}

async function readClipboard() {
  try {
    const text = await clipboard.readText(); // asynchronous since Electron 45
    return typeof text === 'string' ? text : '';
  } catch {
    return null; // the clipboard can be locked by another program for a moment
  }
}

async function watchClipboard() {
  let last = await readClipboard(); // what was there before we started is not a new copy
  debugLog('watching the clipboard');
  let busy = false;
  setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      const text = await readClipboard();
      if (text === null || text === last) return;
      last = text;
      const isItem = isItemText(text);
      debugLog(`clipboard changed (${text.length} chars, item: ${isItem})`);
      if (isItem) onItemCopied(text);
    } finally {
      busy = false;
    }
  }, CLIPBOARD_POLL_MS);
}

function trayIcon() {
  // 32×32 gold coin drawn in code: no image file to ship.
  const size = 32;
  const buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x - 15.5, y - 15.5);
      const i = (y * size + x) * 4; // BGRA
      if (d <= 15) {
        const rim = d > 12;
        buf[i] = rim ? 20 : 60;
        buf[i + 1] = rim ? 110 : 180;
        buf[i + 2] = rim ? 160 : 230;
        buf[i + 3] = 255;
      }
    }
  }
  return nativeImage.createFromBitmap(buf, { width: size, height: size });
}

function updateTrayMenu() {
  if (!tray) return;
  const menu = Menu.buildFromTemplate([
    {
      label: 'Revoir le dernier objet',
      enabled: Boolean(lastState),
      click: () => {
        showOverlay();
        overlay.webContents.send('state', lastState);
      },
    },
    { type: 'separator' },
    {
      label: 'Ligue',
      submenu: leagues.map((l) => ({
        label: l,
        type: 'radio',
        checked: l === settings.league,
        click: () => updateSettings({ league: l }),
      })),
    },
    {
      label: 'Minimum des modificateurs',
      submenu: [70, 80, 85, 90, 100].map((p) => ({
        label: `${p} %`,
        type: 'radio',
        checked: p === settings.percent,
        click: () => updateSettings({ percent: p }),
      })),
    },
    {
      label: 'Enregistrer les copies dans samples',
      type: 'checkbox',
      checked: settings.saveSamples,
      click: (item) => updateSettings({ saveSamples: item.checked }),
    },
    { label: 'Ouvrir le dossier des réglages', click: () => shell.openPath(userData) },
    { type: 'separator' },
    { label: 'Quitter', click: () => app.quit() },
  ]);
  tray.setContextMenu(menu);
}

async function loadLeagues() {
  try {
    const json = await cachedJson(path.join(cacheDir, 'leagues.json'), DAY, () => trade.data('leagues'));
    const ids = (json.result ?? []).filter((l) => l.realm === 'poe2').map((l) => l.id);
    if (ids.length) leagues = ids;
    if (!leagues.includes(settings.league)) leagues = [settings.league, ...leagues];
    updateTrayMenu();
  } catch (e) {
    console.error('[leagues]', e);
  }
}

ipcMain.on('recheck', (_e, options) => {
  if (options?.percent) updateSettings({ percent: Number(options.percent) });
  checker.recheck(options ?? {});
});
ipcMain.on('close', () => hideOverlay());
ipcMain.on('resize', (_e, height) => {
  const h = Math.max(120, Math.min(Math.round(Number(height) || 0), 900));
  if (overlay && overlay.getSize()[1] !== h) {
    overlay.setSize(OVERLAY_WIDTH, h);
    if (overlay.isVisible()) {
      const [x, y] = overlay.getPosition();
      const area = screen.getDisplayMatching(overlay.getBounds()).workArea;
      overlay.setPosition(x, Math.max(area.y, Math.min(y, area.y + area.height - h)));
    }
  }
});
ipcMain.on('open-trade-site', (_e, url) => {
  if (typeof url === 'string' && url.startsWith(`${TRADE_SITE}/`)) shell.openExternal(url);
});
ipcMain.on('rendered', async (_e, phase) => {
  if (!captureFile || (phase !== 'result' && phase !== 'error')) return;
  await new Promise((r) => setTimeout(r, 400));
  const image = await overlay.webContents.capturePage();
  writeFileSync(captureFile, image.toPNG());
  app.quit();
});

app.on('second-instance', () => {
  if (lastState) {
    showOverlay();
    overlay.webContents.send('state', lastState);
  }
});
app.on('window-all-closed', () => {
  // Stay in the tray.
});

app.whenReady().then(() => {
  createOverlay();
  tray = new Tray(trayIcon());
  tray.setToolTip('PoE2 Prix : Ctrl+C sur un objet en jeu');
  updateTrayMenu();
  loadLeagues();
  // Warm the caches so the first check is quick.
  getIndex().catch((e) => console.error('[stats]', e));
  getBaseTypes().catch((e) => console.error('[items]', e));
  getBook().catch((e) => console.error('[ninja]', e));

  if (testItemFile) {
    overlay.webContents.once('did-finish-load', () => onItemCopied(readFileSync(testItemFile, 'utf8')));
  } else {
    watchClipboard();
    tray.displayBalloon({
      title: 'PoE2 Prix',
      content: 'Prêt. Copiez un objet en jeu avec Ctrl+C.',
    });
  }
});
