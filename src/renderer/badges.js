// Badge layer: a value and a currency icon beside each priced name, where the main process says.
// Each badge has an id: a badge already on screen keeps its element, and glides to its new place
// while the scene moves; only new ones pop in.
const box = document.getElementById('badges');
const background = document.getElementById('background');
let icons = {};
let list = [];
const elements = new Map(); // id → element

function fill(el, badge) {
  el.className = badge.tier ? `badge tier-${badge.tier}` : 'badge';
  el.style.left = `${badge.x}px`;
  el.style.top = `${badge.y}px`;
  el.style.fontSize = `${badge.font}px`;
  const content = `${badge.text}|${badge.unit}|${icons[badge.unit] ? 'icon' : 'text'}`;
  if (el.dataset.content === content) return; // unchanged: keep the icon as it is, no flicker
  el.dataset.content = content;
  const value = document.createElement('span');
  value.textContent = badge.text;
  let unit;
  if (icons[badge.unit]) {
    unit = document.createElement('img');
    unit.src = icons[badge.unit];
    unit.alt = badge.unit;
  } else {
    unit = document.createElement('span');
    unit.className = 'unit';
    unit.textContent = badge.unit;
  }
  el.replaceChildren(value, unit);
}

function draw() {
  const seen = new Set();
  for (const badge of list) {
    seen.add(badge.id);
    let el = elements.get(badge.id);
    if (el) {
      fill(el, badge); // kept in the page: taking it out would replay its animation
      continue;
    }
    el = document.createElement('div');
    fill(el, badge);
    elements.set(badge.id, el);
    box.append(el);
  }
  for (const [id, el] of elements) {
    if (seen.has(id)) continue;
    el.remove();
    elements.delete(id);
  }
}

window.layer.onBadges(async (value) => {
  list = value;
  draw();
  await Promise.all([...box.querySelectorAll('img')].map((img) => img.decode().catch(() => {})));
  requestAnimationFrame(() => requestAnimationFrame(() => window.layer.drawn(value.length)));
});
window.layer.onIcons((value) => {
  icons = value || {};
  draw();
});
window.layer.onBackground((url) => {
  document.body.classList.add('scene'); // a check over a picture
  background.src = url;
  background.hidden = false;
});
