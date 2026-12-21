// Badge layer: a value and a currency icon beside each priced name, where the main process says.
// A badge already on screen stays as it is from one read to the next: only new ones pop in.
const box = document.getElementById('badges');
const background = document.getElementById('background');
const SAME_PX = 24; // a badge this close, with the same text, is the same one read again
let icons = {};
let shown = []; // { badge, el }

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

const sameBadge = (a, b) => a.text === b.text && a.unit === b.unit
  && Math.abs(a.x - b.x) <= SAME_PX && Math.abs(a.y - b.y) <= SAME_PX;

function draw(list) {
  const left = [...shown];
  shown = list.map((badge) => {
    const i = left.findIndex((s) => sameBadge(s.badge, badge));
    const el = i >= 0 ? left.splice(i, 1)[0].el : document.createElement('div');
    fill(el, badge);
    if (i < 0) box.append(el); // kept ones stay in place: taking them out would replay their animation
    return { badge, el };
  });
  for (const gone of left) gone.el.remove();
}

window.layer.onBadges(async (list) => {
  draw(list);
  await Promise.all([...box.querySelectorAll('img')].map((img) => img.decode().catch(() => {})));
  requestAnimationFrame(() => requestAnimationFrame(() => window.layer.drawn(list.length)));
});
window.layer.onIcons((value) => {
  icons = value || {};
  draw(shown.map((s) => s.badge));
});
window.layer.onBackground((url) => {
  document.body.classList.add('scene'); // a check over a picture
  background.src = url;
  background.hidden = false;
});
