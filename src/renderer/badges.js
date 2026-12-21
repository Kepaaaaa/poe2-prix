// Badge layer: a value and a currency icon beside each priced name, where the main process says.
const box = document.getElementById('badges');
const background = document.getElementById('background');
let icons = {};
let shown = [];

function badgeElement(badge) {
  const el = document.createElement('div');
  el.className = 'badge';
  el.style.left = `${badge.x}px`;
  el.style.top = `${badge.y}px`;
  el.style.fontSize = `${badge.font}px`;
  const value = document.createElement('span');
  value.textContent = badge.text;
  el.append(value);
  if (icons[badge.unit]) {
    const img = document.createElement('img');
    img.src = icons[badge.unit];
    img.alt = badge.unit;
    el.append(img);
  } else {
    const unit = document.createElement('span');
    unit.className = 'unit';
    unit.textContent = badge.unit;
    el.append(unit);
  }
  return el;
}

function draw(list) {
  shown = list;
  box.replaceChildren(...list.map(badgeElement));
}

window.layer.onBadges(async (list) => {
  draw(list);
  await Promise.all([...box.querySelectorAll('img')].map((img) => img.decode().catch(() => {})));
  requestAnimationFrame(() => requestAnimationFrame(() => window.layer.drawn(list.length)));
});
window.layer.onIcons((value) => {
  icons = value || {};
  draw(shown);
});
window.layer.onBackground((url) => {
  background.src = url;
  background.hidden = false;
});
