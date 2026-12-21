// Overlay page: shows the states sent by the main process. Text from the API (seller names,
// modifier labels) is only ever set through textContent.
'use strict';

const $ = (id) => document.getElementById(id);
const NBSP = '\u00a0';

let latestId = 0;
let current = null;
let toggled = {};

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function boundText(c) {
  if (c.unmatched) return 'inconnu';
  if (c.option != null) return '';
  if (c.min != null) return `≥${NBSP}${String(c.min).replace('.', ',')}`;
  if (c.max != null) return `≤${NBSP}${String(c.max).replace('.', ',')}`;
  return '';
}

function renderSummary(s) {
  const box = $('summary');
  box.replaceChildren();
  if (s.phase === 'result' && s.source === 'ninja') {
    const big = el('div', 'big');
    const unit = el('span');
    unit.append(el('span', 'label', 'Prix unitaire'), el('span', 'value', s.unit));
    big.append(unit);
    if (s.total) {
      const total = el('span');
      total.append(el('span', 'label', `Pile de ${s.quantity}`), el('span', 'value', s.total));
      big.append(total);
    }
    box.append(big, el('div', 'note', 'Cours de poe.ninja, sans recherche sur le site d\u2019échange.'));
    return;
  }
  if (s.phase === 'result' && s.source === 'trade') {
    if (s.priced === 0) {
      box.append(
        el('div', 'note bad', s.total === 0
          ? 'Aucune annonce. Décochez un critère ou baissez le minimum, puis relancez.'
          : 'Aucune annonce avec un prix lisible.'),
      );
      return;
    }
    const big = el('div', 'big');
    const med = el('span');
    med.append(el('span', 'label', 'Médiane'), el('span', 'value', s.median));
    const range = el('span');
    range.append(el('span', 'label', 'Fourchette'), el('span', 'value', `${s.min} à ${s.max}`));
    big.append(med, range);
    box.append(big);
    if (s.relaxed) {
      box.append(el('div', 'note warn', `Aucune annonce avec tous les critères. Ici, au moins ${s.relaxed.atLeast} des ${s.relaxed.of} modificateurs cochés.`));
    }
    const plural = s.read > 1 ? 's' : '';
    box.append(el('div', 'note', `${s.read} annonce${plural} lue${plural} sur ${s.total}, les moins chères d\u2019abord.`));
    if (s.fragile) box.append(el('div', 'note warn', 'Peu d\u2019annonces : estimation fragile.'.replace(' :', `${NBSP}:`)));
  }
}

function renderCriteria(s) {
  const box = $('criteria');
  box.replaceChildren();
  for (const c of s.criteria ?? []) {
    const row = el('label', 'crit');
    const input = el('input');
    input.type = 'checkbox';
    const on = c.key in toggled ? toggled[c.key] : c.enabled;
    input.checked = on && !c.unmatched;
    input.disabled = c.unmatched;
    if (c.unmatched) row.classList.add('unmatched');
    if (!input.checked) row.classList.add('off');
    input.addEventListener('change', () => {
      toggled[c.key] = input.checked;
      row.classList.toggle('off', !input.checked);
    });
    row.append(input, el('span', 'text', c.label), el('span', 'bound', boundText(c)));
    box.append(row);
  }
}

function renderControls(s) {
  const show = Array.isArray(s.criteria);
  $('controls').hidden = !show;
  if (!show) return;
  $('percent').value = s.percent ?? 85;
  $('fixBase').checked = Boolean(s.fixBase);
  $('fixBaseLabel').hidden = !s.canFixBase;
}

function renderRows(s) {
  const box = $('rows');
  box.replaceChildren();
  if (s.phase !== 'result' || !s.rows?.length) return;
  for (const r of s.rows) {
    const row = el('div', 'row');
    row.append(el('span', 'price', r.price), el('span', 'asked', r.asked), el('span', 'age', r.age));
    row.title = r.seller ? `Vendeur${NBSP}: ${r.seller}` : '';
    box.append(row);
  }
}

function renderStatus(s) {
  const status = $('status');
  status.className = 'status';
  const league = s.league ? `${s.league} · ` : '';
  if (s.phase === 'loading') {
    status.textContent = `${league}Recherche`;
    status.classList.add('spinner');
  } else if (s.phase === 'waiting') {
    const seconds = Math.ceil((s.waitMs ?? 0) / 1000);
    status.textContent = `Limite de l\u2019API, recherche dans ${seconds}${NBSP}s`;
    status.classList.add('waiting', 'spinner');
  } else if (s.phase === 'error') {
    status.textContent = s.message;
    status.classList.add('error');
  } else {
    status.textContent = `${league}${s.source === 'ninja' ? 'poe.ninja' : 'API prête'}`;
  }
  const site = $('site');
  site.hidden = !(s.phase === 'result' && s.url);
}

function render(s) {
  if (s.id < latestId) return;
  if (s.id !== latestId) toggled = {};
  latestId = s.id;
  current = s;
  const title = $('title');
  title.textContent = s.title || 'PoE2 Prix';
  title.dataset.rarity = s.rarity ?? '';
  renderSummary(s);
  renderCriteria(s);
  renderControls(s);
  renderRows(s);
  renderStatus(s);
  requestAnimationFrame(() => {
    window.poe2.resize(Math.ceil($('panel').getBoundingClientRect().height) + 8);
    window.poe2.rendered(s.phase);
  });
}

function recheck() {
  if (!current) return;
  const percent = Number($('percent').value);
  window.poe2.recheck({
    toggled,
    percent: Number.isFinite(percent) && percent >= 10 && percent <= 100 ? percent : undefined,
    fixBase: $('fixBase').checked,
  });
}

$('close').addEventListener('click', () => window.poe2.close());
$('recheck').addEventListener('click', recheck);
$('site').addEventListener('click', () => current?.url && window.poe2.openTradeSite(current.url));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') window.poe2.close();
  if (e.key === 'Enter') recheck();
});

window.poe2.onState(render);
