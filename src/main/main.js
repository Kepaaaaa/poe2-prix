// Electron main process: watches the clipboard, shows the overlay, writes the market loot filter,
// shows prices beside the names on screen, owns the tray icon. It never sends input to the game,
// never reads its memory and never writes the clipboard. The screen is read only while the game is
// in front, and no image is kept, except those the player saves for calibration.

import { app, BrowserWindow, Menu, Tray, clipboard, ipcMain, nativeImage, screen, shell } from 'electron';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { isItemText } from '../core/parse.js';
import { buildStatIndex } from '../core/stats.js';
import { baseTypesFrom } from '../core/categories.js';
import { RateLimiter } from '../core/ratelimit.js';
import { TRADE_SITE, TradeClient, userAgent } from '../core/trade.js';
import { NinjaClient } from '../core/ninja.js';
import { buildMarket } from '../core/market.js';
import { buildFilter } from '../core/filter.js';
import { cachedJson } from '../core/cache.js';
import { createChecker } from '../core/checker.js';
import { loadSettings, saveSettings } from './settings.js';
import {
  filtersDir, gameFilterChoice, listBaseFilters, resolveBaseFilter, writeFilterFile,
} from './filter-file.js';
import { bgraFromRgba } from '../core/image.js';
import { ScreenHelper } from './screen-helper.js';
import { createScreenPrices } from './screen-prices.js';
import { createBadgeLayer, createImageCapture, createScreenCapture, loadIcons } from './screen-windows.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const DAY = 24 * 60 * 60 * 1000;
const BOOK_MAX_AGE = 30 * 60 * 1000;
const CLIPBOARD_POLL_MS = 250;
const CURSOR_POLL_MS = 200;
const CLOSE_DISTANCE_PX = 150;
const OVERLAY_WIDTH = 440;
const SAMPLE_DELAY_MS = 5000;
const SCENE_TIMEOUT_MS = 120000;
const BADGE_THRESHOLDS = [[1, '1 ex'], [5, '5 ex'], [20, '20 ex'], ['div', '1 div']];
const KNOWN_LEAGUES = ['Conquerors of Wraeclast', 'HC Conquerors of Wraeclast', 'Standard', 'Hardcore'];

// POE2_PRIX_HOME=<dir> runs a separate copy (own settings, cache and single-instance lock)
// beside the player's; POE2_PRIX_FILTER_DIR=<dir> writes the loot filter there, not in the game's folder.
// A separate copy never watches the clipboard, so two copies never query the trade site twice.
const separateCopy = Boolean(process.env.POE2_PRIX_HOME);
app.setPath('userData', process.env.POE2_PRIX_HOME || path.join(app.getPath('appData'), 'poe2-prix'));
const userData = app.getPath('userData');
const settingsFile = path.join(userData, 'settings.json');
const cacheDir = path.join(userData, 'cache');
const samplesDir = path.join(app.getAppPath(), 'samples');
const filterDir = process.env.POE2_PRIX_FILTER_DIR || filtersDir(app.getPath('documents'));

// For checks without the game: POE2_PRIX_TEST_ITEM=<file> prices that file at startup,
// POE2_PRIX_CAPTURE=<png> saves the overlay once a result is shown, then quits.
// POE2_PRIX_SCREEN_TEST=<png> reads that image as if the game showed it; with POE2_PRIX_CAPTURE,
// the badges are drawn on it off screen and saved there, then the tool quits.
const testItemFile = process.env.POE2_PRIX_TEST_ITEM;
const captureFile = process.env.POE2_PRIX_CAPTURE;
const screenTestFile = process.env.POE2_PRIX_SCREEN_TEST;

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
let baseFilters = [];
let screenPrices = null;
let badgeLayer = null;
let lastMarket = null;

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
const getUniques = memo(async () => {
  const league = settings.league;
  const file = path.join(cacheDir, `uniques-${encodeURIComponent(league)}.json`);
  return cachedJson(file, BOOK_MAX_AGE, async () => {
    const lines = await ninja.uniques(league);
    if (!lines.length) throw new Error('poe.ninja: no unique prices');
    return lines;
  });
}, BOOK_MAX_AGE);

/** Prices for the loot filter and the screen: stackables by name, uniques by base type. */
async function getMarket() {
  const book = await getBook();
  const uniques = await getUniques().catch((e) => {
    console.error('[uniques]', e);
    return null;
  });
  if (lastMarket?.book !== book || lastMarket?.uniques !== uniques) {
    lastMarket = { book, uniques, market: buildMarket(book, uniques ?? []) }; // rebuilt when prices change
  }
  return lastMarket.market;
}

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
  const filterChanged = leagueChanged || ('baseFilter' in changes && changes.baseFilter !== settings.baseFilter);
  const screenChanged = 'screenPrices' in changes && changes.screenPrices !== settings.screenPrices;
  settings = { ...settings, ...changes };
  saveSettings(settingsFile, settings);
  if (leagueChanged) {
    getBook.reset();
    getUniques.reset();
  }
  updateTrayMenu();
  if (filterChanged) regenerateFilter({ notify: true });
  if (screenChanged) screenPrices?.setEnabled(settings.screenPrices).catch((e) => console.error('[screen]', e));
}

function balloon(content) {
  tray?.displayBalloon({ title: 'PoE2 Prix', content });
}

async function refreshBaseFilters() {
  const list = await listBaseFilters(filterDir);
  if (JSON.stringify(list) !== JSON.stringify(baseFilters)) {
    baseFilters = list;
    updateTrayMenu();
  }
  return list;
}

/**
 * A base never chosen takes the filter the game uses now (NeverSink, for most), or the one changed
 * last when the game already uses ours, and keeps it. Returns whether it took one.
 */
async function adoptGameFilter(filters) {
  if (settings.baseFilter != null) return false;
  const base = resolveBaseFilter(null, filters, await gameFilterChoice(filterDir));
  if (!base) return false; // no other filter in the folder: ask again next time
  settings = { ...settings, baseFilter: base };
  saveSettings(settingsFile, settings);
  updateTrayMenu();
  return true;
}

/** Writes our loot filter in the game's folder. A failure always shows a balloon, a success when asked. */
async function regenerateFilter({ notify = false } = {}) {
  try {
    const market = await getMarket();
    const knownBases = await getBaseTypes().catch(() => undefined);
    const filters = await refreshBaseFilters();
    const adopted = await adoptGameFilter(filters);
    const baseFile = settings.baseFilter || '';
    const baseName = filters.find((f) => f.file === baseFile)?.name ?? baseFile;
    let baseText = '';
    let baseMissing = false;
    if (baseFile) {
      try {
        baseText = await readFile(path.join(filterDir, baseFile), 'utf8');
      } catch {
        baseMissing = true;
      }
    }
    const text = buildFilter(market, { league: settings.league, baseText, baseName, knownBases });
    const file = await writeFilterFile(filterDir, text);
    debugLog(`[filter] written ${file}`);
    if (baseMissing) {
      balloon(`Filtre écrit sans « ${baseName} », introuvable dans le dossier des filtres.`);
    } else if (adopted) {
      balloon(`Sous les prix, le filtre ${baseName} et ses couleurs et sons. `
        + 'Rechoisissez poe2-prix dans les options du jeu pour le recharger.');
    } else if (notify) {
      balloon('Filtre mis à jour. Rechoisissez-le dans les options du jeu pour le recharger.');
    }
  } catch (e) {
    console.error('[filter]', e);
    debugLog(`[filter] failed: ${e.message}`);
    balloon(`Filtre de marché non écrit : ${e.message}`);
  }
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

/** Calibration: the game's area as it is now, saved in samples/ (the tool keeps no other image). */
async function saveScreenSample() {
  try {
    const frame = await screenPrices?.snapshot();
    if (!frame) {
      balloon("Aucune image enregistrée : le jeu n'était pas au premier plan.");
      return;
    }
    const bgra = bgraFromRgba(frame.rgba);
    const image = nativeImage.createFromBitmap(Buffer.from(bgra.buffer, bgra.byteOffset, bgra.byteLength), {
      width: frame.width,
      height: frame.height,
    });
    mkdirSync(samplesDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    writeFileSync(path.join(samplesDir, `ecran-${stamp}.png`), image.toPNG());
    balloon('Image du jeu enregistrée dans le dossier samples du projet.');
  } catch (e) {
    console.error('[samples]', e);
    balloon(`Image non enregistrée : ${e.message}`);
  }
}

/** Check without the game: the scene with its badges, saved once, then the tool quits. */
let sceneSaved = false;
async function saveScene(count) {
  if (sceneSaved) return;
  sceneSaved = true;
  debugLog(`[screen] scene drawn with ${count} badges`);
  await new Promise((r) => setTimeout(r, 300));
  const image = await badgeLayer.capture();
  writeFileSync(captureFile, image.toPNG());
  app.quit();
}

function setupScreenPrices() {
  const helper = new ScreenHelper({ tempFile: path.join(app.getPath('temp'), `poe2-prix-${process.pid}.gray`) });
  const scene = screenTestFile ? createImageCapture(screenTestFile) : null;
  badgeLayer = createBadgeLayer({
    here,
    background: scene?.dataUrl ?? null,
    stayHidden: Boolean(scene && captureFile),
    onDrawn: scene && captureFile ? saveScene : undefined,
    log: debugLog,
  });
  screenPrices = createScreenPrices({
    helper: scene
      ? {
          start: () => helper.start(),
          stop: () => helper.stop(),
          ocr: (...args) => helper.ocr(...args),
          game: async () => scene.game,
        }
      : helper,
    getMarket,
    getSettings: () => settings,
    capture: scene ?? createScreenCapture({ here, log: debugLog }),
    badges: badgeLayer,
    notify: balloon,
    onDisabled: () => updateSettings({ screenPrices: false }),
    log: debugLog,
  });
  getMarket()
    .then((market) => loadIcons(market.icons, path.join(cacheDir, 'icons'), ua))
    .then((icons) => badgeLayer.setIcons(icons))
    .catch((e) => debugLog(`[screen] icons: ${e.message}`));
  if (scene) {
    screenPrices.start();
    if (captureFile) {
      setTimeout(() => {
        debugLog('[screen] no badges drawn in time');
        app.exit(1);
      }, SCENE_TIMEOUT_MS);
    }
  } else if (settings.screenPrices) {
    screenPrices.start();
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
      label: 'Filtre de marché',
      submenu: [
        {
          label: 'Filtre de base',
          submenu: [
            {
              label: 'Aucun',
              type: 'radio',
              checked: !settings.baseFilter,
              click: () => updateSettings({ baseFilter: '' }),
            },
            ...baseFilters.map((f) => ({
              label: f.name.replaceAll('&', '&&'),
              type: 'radio',
              checked: f.file === settings.baseFilter,
              click: () => updateSettings({ baseFilter: f.file }),
            })),
          ],
        },
        { label: 'Mettre à jour le filtre', click: () => regenerateFilter({ notify: true }) },
        {
          label: 'Ouvrir le dossier des filtres',
          click: () => {
            mkdirSync(filterDir, { recursive: true });
            shell.openPath(filterDir);
          },
        },
      ],
    },
    {
      label: "Prix à l'écran",
      type: 'checkbox',
      checked: settings.screenPrices,
      click: (item) => updateSettings({ screenPrices: item.checked }),
    },
    {
      label: 'Prix affichés à partir de',
      submenu: BADGE_THRESHOLDS.map(([value, label]) => ({
        label,
        type: 'radio',
        checked: settings.minBadgeEx === value,
        click: () => updateSettings({ minBadgeEx: value }),
      })),
    },
    {
      label: 'Enregistrer une image dans 5 s',
      enabled: settings.screenPrices,
      click: () => setTimeout(saveScreenSample, SAMPLE_DELAY_MS),
    },
    { type: 'separator' },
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
let stopping = false;
app.on('before-quit', (event) => {
  if (stopping || !screenPrices) return;
  stopping = true;
  event.preventDefault();
  const done = new Promise((r) => setTimeout(r, 2000));
  Promise.race([screenPrices.stop(), done]).finally(() => app.quit()); // ends the helper, deletes its image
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
  refreshBaseFilters().catch(() => {});
  regenerateFilter();
  tray.on('mouse-enter', () => refreshBaseFilters().catch(() => {}));
  setupScreenPrices();

  if (testItemFile) {
    overlay.webContents.once('did-finish-load', () => onItemCopied(readFileSync(testItemFile, 'utf8')));
  } else if (!separateCopy) {
    watchClipboard();
    tray.displayBalloon({
      title: 'PoE2 Prix',
      content: 'Prêt. Copiez un objet en jeu avec Ctrl+C.',
    });
  }
});
