// Draws the screen fixtures used by the tests: labels in the loot filter's styles on a dark,
// blotchy ground. Writes test/fixtures/screens/labels.gray.gz + labels.json (a grey image as the
// screen capture gives it: BT.709 luma, limited range) and scene.png (a whole 1280 × 720 scene).
// Run from the project folder: npx electron scripts/make-screen-fixtures.cjs
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.on('window-all-closed', () => {}); // the second drawing comes after the first window is gone
const out = path.join(__dirname, '..', 'test', 'fixtures', 'screens');

// text colour, background, border
const STYLES = {
  top: ['rgb(200,20,30)', 'rgb(255,255,255)', 'rgb(200,20,30)'],
  high: ['rgb(255,255,255)', 'rgb(217,101,28)', 'rgb(255,178,122)'],
  mid: ['rgb(58,42,0)', 'rgb(227,193,78)', 'rgb(255,240,176)'],
  currency: ['rgb(170,158,130)', 'rgba(0,0,0,0.7)', 'transparent'],
  unique: ['rgb(175,96,37)', 'rgba(0,0,0,0.9)', 'rgb(175,96,37)'],
  rare: ['rgb(255,255,119)', 'rgba(0,0,0,0.8)', 'transparent'],
  gem: ['rgb(27,162,155)', 'rgba(0,0,0,0.8)', 'rgb(27,162,155)'],
};

// [name, style, font px, left, top]
const LABELS = [
  ['Divine Orb', 'top', 28, 20, 20],
  ['Greater Exalted Orb', 'high', 26, 260, 20],
  ['Chaos Orb', 'currency', 24, 20, 84],
  ["Gemcutter's Prism", 'currency', 24, 170, 84],
  ['Vaal Orb', 'mid', 26, 20, 144],
  ['Shrine Sceptre', 'unique', 26, 220, 144],
  ['Uncut Skill Gem (Level 19)', 'gem', 22, 20, 204],
];

const SCENE = [
  ['Divine Orb', 'top', 26, 140, 180],
  ['Greater Exalted Orb', 'high', 24, 600, 120],
  ['Vaal Orb', 'mid', 22, 900, 330],
  ['Chaos Orb', 'currency', 20, 250, 420],
  ['Scroll of Wisdom', 'currency', 18, 700, 520],
  ['Shrine Sceptre', 'unique', 22, 420, 280],
  ['Shrine Sceptre', 'rare', 22, 900, 560],
  ['Uncut Skill Gem (Level 19)', 'gem', 20, 80, 600],
];

function page(width, height, labels) {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const blots = Array.from({ length: Math.round((width * height) / 9000) }, () => {
    const size = 10 + rnd() * 90;
    const [r, g, b] = [80 + rnd() * 120, 60 + rnd() * 80, 40 + rnd() * 60].map(Math.round);
    return `<div style="position:absolute;left:${rnd() * width}px;top:${rnd() * height}px;width:${size}px;`
      + `height:${size}px;border-radius:50%;background:rgba(${r},${g},${b},0.35)"></div>`;
  }).join('');
  const boxes = labels.map(([name, style, size, left, top]) => {
    const [colour, bg, border] = STYLES[style];
    return `<div style="position:absolute;left:${left}px;top:${top}px;font:${size}px Georgia;font-variant:small-caps;`
      + `color:${colour};background:${bg};border:2px solid ${border};padding:2px 8px;white-space:nowrap">`
      + `${name.replace("'", '&#39;')}</div>`;
  }).join('');
  return `<body style="margin:0;width:${width}px;height:${height}px;overflow:hidden;position:relative;`
    + `background:radial-gradient(circle at 40% 50%,#4a3b2a,#14100c)">${blots}${boxes}</body>`;
}

async function render(width, height, labels) {
  const win = new BrowserWindow({ show: false, width, height, useContentSize: true, frame: false });
  await win.loadURL(`data:text/html,${encodeURIComponent(page(width, height, labels))}`);
  await new Promise((r) => setTimeout(r, 300));
  const image = await win.webContents.capturePage();
  win.destroy();
  return image;
}

/** BGRA → luma as the video stream gives it (BT.709, limited range 16-235). */
function toGray(bgra) {
  const gray = Buffer.alloc(bgra.length / 4);
  for (let i = 0; i < gray.length; i++) {
    const [b, g, r] = [bgra[i * 4], bgra[i * 4 + 1], bgra[i * 4 + 2]];
    gray[i] = Math.round(16 + (219 * (0.2126 * r + 0.7152 * g + 0.0722 * b)) / 255);
  }
  return gray;
}

app.whenReady().then(async () => {
  fs.mkdirSync(out, { recursive: true });
  const labels = await render(640, 260, LABELS);
  const { width, height } = labels.getSize();
  fs.writeFileSync(path.join(out, 'labels.gray.gz'), zlib.gzipSync(toGray(labels.toBitmap()), { level: 9 }));
  const names = [...new Set(LABELS.map(([name]) => name))];
  fs.writeFileSync(path.join(out, 'labels.json'), `${JSON.stringify({ width, height, names }, null, 2)}\n`);
  const scene = await render(1280, 720, SCENE);
  fs.writeFileSync(path.join(out, 'scene.png'), scene.toPNG());
  console.log('labels', width, height, 'scene', JSON.stringify(scene.getSize()));
  app.quit();
});
