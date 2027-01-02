'use strict';
/* The page. All money rules live in logic.js. */
const $ = (q, r = document) => r.querySelector(q);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const NAMES = { bank: 'Bank', cash: 'Cash', wallet: 'Wallet' };
// On the laptop the entries live in a file, through server.py. The hosted page keeps them in the browser.
const LOCAL = location.hostname === '127.0.0.1' || location.port === '8737';
const BOX = {
  file: 'finapp.json', mark: 'finapp', items: d => d.entries, join: (d, entries) => ({ ...d, entries }), merge: (...a) => mergeEntries(...a), same: (a, b) => doc(a) === doc(b), fresh: entries => ({ ...L.blank(), entries }),
  labels: l => { setLabels(l); if (!LOCAL) keep('finapp.labels', l); },
  after: () => { const over = L.overpaid(S.data); if (over) toast(`${over.who} was paid back more than was owed. Delete one of the two in Entries.`, { bad: true }); },
};
const S = { labels: null, tab: 'home', data: null, test: false, month: null, dlg: null, saving: false };

/* ---------- small helpers ---------- */
const today = () => {
  const t = S.test && new URLSearchParams(location.search).get('today');
  return t && L.validDate(t) ? t : L.ymd(new Date());
};
const thisMonth = () => L.ym(today());
const fmt = n => {
  const a = Math.abs(n), whole = Number.isInteger(a);
  return (n < 0 ? '−' : '') + '৳' + a.toLocaleString('en-IN', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 });
};
const asDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d || 1); };
const monthName = m => asDate(m).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
const dayName = s => s === today() ? 'Today' : asDate(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(s.slice(0, 4) === today().slice(0, 4) ? {} : { year: 'numeric' }) });
const incomeName = e => e.name || 'Income';
const sorted = es => [...es].sort((a, b) => b.date.localeCompare(a.date) || b.created - a.created);

function toast(msg, { undo, bad } = {}) {
  const t = $('#toast');
  t.className = bad ? 'show bad' : 'show';
  t.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button type="button" data-act="undo">Undo</button>' : ''}`;
  clearTimeout(S.toastTimer);
  S.toastTimer = setTimeout(() => { t.className = ''; t.innerHTML = ''; }, undo || bad ? 9000 : 3500);
}

/* ---------- loading and saving ---------- */
// The user's own names for the places and usual incomes. They are data, so they are not in this code.
function setLabels(l) {
  S.labels = l && typeof l === 'object' ? l : null;
  Object.keys(NAMES).forEach(id => { const n = S.labels?.places?.[id]; if (typeof n === 'string' && n.trim()) NAMES[id] = n.replace(/[<>&"']/g, '').slice(0, 30); });
  document.querySelectorAll('#home .pick input').forEach(i => { i.nextElementSibling.innerHTML = mini(i.value) + NAMES[i.value]; });
}
async function load() {
  if (!LOCAL) {
    const d = kept('finapp.data');
    if (d) L.validate(L.tidy(d));
    S.data = d || L.blank();
    return setLabels(kept('finapp.labels'));
  }
  const res = await fetch('api/data');
  const body = await res.json();
  if (!res.ok) throw new Error(body.error);
  S.test = body.test; S.folder = body.folder;
  if (body.data) L.validate(L.tidy(body.data));
  S.data = body.data || L.blank();
  setLabels(body.labels);
}
// Writes the data and gives its new number, or null when another tab saved in between.
async function write(data, baseRev, reason) {
  if (!LOCAL) {
    if ((kept('finapp.data')?.rev || 0) !== baseRev) return null;
    try { keep('finapp.data', { ...data, rev: baseRev + 1 }); } catch { throw new Error('This browser has no room to save.'); }
    return baseRev + 1;
  }
  let res;
  try {
    res = await fetch('api/data', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ baseRev, data, reason }) });
  } catch {
    throw new Error('TrackBud is not running. Open it again from the desktop shortcut, then retry here.');
  }
  if (res.status === 409) return null;
  const body = await res.json();
  if (!res.ok) throw new Error(body.error);
  return body.rev;
}

/* Saves a change, or throws with a message for the user and changes nothing. */
async function commit(change, msg, { reason, isUndo } = {}) {
  while (S.merging) await new Promise(r => setTimeout(r, 30));
  if (S.saving) throw new Error('Still saving the last one. Try again.');
  S.saving = true;
  try {
    const before = S.data, next = structuredClone(before), out = change(next) || next;
    L.validate(out);
    const over = L.overpaid(out);
    if (over && !L.overpaid(before)) throw new Error(`More would be paid back than was owed (${over.who}).`);
    const rev = await write(out, before.rev, reason);
    if (rev === null) { await load(); render(); throw new Error('Another tab changed the data. This page is now up to date, please try again.'); }
    out.rev = rev;
    S.data = out;
    S.undo = isUndo ? null : { rev: out.rev, before };
    render();
    toast(msg, { undo: !isUndo });
  } finally { S.saving = false; }
  sync();
}
const tryCommit = (...a) => commit(...a).catch(e => toast(`Not saved. ${e.message}`, { bad: true }));

// One step back, until the page is reloaded or another tab changes something.
const canUndo = () => !!S.undo && S.undo.rev === S.data.rev;

/* ---------- Home ---------- */
const ICONS = {
  bank: 'M3 9.500 12 4l9 5.500H3zM5.500 12.500v5M10 12.500v5M14 12.500v5M18.500 12.500v5M3.500 20.500h17',
  cash: 'M5 3.500h14v15.500H5zM12 3.500V19M10 10v2.500M14 10v2.500M7 19v2M17 19v2',
  wallet: 'M4.500 7.500h14a1.500 1.500 0 0 1 1.500 1.500v9a1.500 1.500 0 0 1-1.500 1.500h-14A1.500 1.500 0 0 1 3 18V6.500A1.500 1.500 0 0 1 4.500 5H16v2.500M20 11.500h-4a2 2 0 0 0 0 4h4',
};
const mini = id => `<i class="mini ${id}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[id]}"/></svg></i>`;
// A figure that counts up or down when it changes.
const figure = (key, n) => `<strong data-n="${n}" data-key="${key}">${fmt(n)}</strong>`;

function tile(id) {
  if (!L.opening(S.data, id)) return `<form class="tile ${id}" data-form="start" data-id="${id}" novalidate autocomplete="off">${mini(id)}<label for="start-${id}">${NAMES[id]}: how much is there now?</label>
    <div><input id="start-${id}" name="amount" inputmode="decimal" placeholder="৳ Amount"><button>Save</button></div><p class="error" role="alert"></p></form>`;
  const n = L.balance(S.data, id);
  return `<div class="tile ${id}" draggable="${matchMedia('(hover: hover)').matches}" data-place="${id}" data-act="place" data-id="${id}" role="button" tabindex="0" title="Click to see its history. Drag onto another place to move money.">${mini(id)}<span>${NAMES[id]}<em class="after" data-after="${id}"></em></span>${figure(id, n)}${n < 0 ? '<small>Below zero. An entry is missing.</small>' : ''}</div>`;
}

function totalTile() {
  const days = L.trend(S.data, today()), total = L.r2(L.balance(S.data, 'bank') + L.balance(S.data, 'cash'));
  let line = '', since = '';
  S.days = days;
  if (days.length > 1) {
    const v = days.map(x => x.total), lo = Math.min(...v), span = Math.max(...v) - lo || 1, diff = L.r2(total - v[0]);
    const pts = v.map((n, i) => `${(i / (v.length - 1) * 300).toFixed(1)},${(52 - (n - lo) / span * 44).toFixed(1)}`).join(' ');
    line = `<svg class="line" viewBox="0 0 300 60" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="under" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#45e69c" stop-opacity=".38"/><stop offset="1" stop-color="#45e69c" stop-opacity="0"/></linearGradient></defs>
      <polygon fill="url(#under)" points="0,60 ${pts} 300,60"/><polyline points="${pts}"/></svg><i class="dot"></i>`;
    since = `<small>${diff ? `${fmt(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'} than` : 'Same as'} on ${asDate(days[0].date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</small>`;
  }
  return `<div class="tile total">${line}<span>Total<em class="after" data-after="total"></em></span>${figure('total', total)}${since}</div>`;
}

// Spending of the month, narrowed by the week and the tag that were clicked.
const COLOURS = ['#1fa372', '#c77f22', '#3f8fd8', '#96a51f', '#d66f88'], GREY = '#6f8579';
const weekName = w => {
  const a = +w.from.slice(8), b = +w.to.slice(8);
  return a === b ? `${a}` : `${a} to ${b}`;
};
function scope() {
  const m = S.month, weeks = L.weeks(S.data, m), week = weeks.find(w => w.from === S.week) || null;
  const month = L.moves(S.data, `${m}-01`, `${m}-31`), list = week ? month.filter(x => x.e.date >= week.from && x.e.date <= week.to) : month;
  // The five biggest tags of the month keep a colour each, the rest go together.
  const tags = L.tags(S.data, m), big = new Set([...tags].sort((a, b) => b.amount - a.amount).slice(0, 5)), keys = new Set([...big].map(t => t.tag.toLowerCase()));
  const parts = tags.filter(t => big.has(t)).map((t, i) => ({ key: `t:${t.tag.toLowerCase()}`, tag: t.tag, colour: COLOURS[i], has: k => k === t.tag.toLowerCase(), month: t.amount })).sort((a, b) => b.month - a.month);
  parts.push({ key: 'other', tag: 'Other tags', colour: '#93a89c', has: k => k && !keys.has(k) }, { key: 'none', tag: 'No tag', colour: GREY, has: k => !k });
  const of = (p, l) => L.sum(l.filter(x => p.has(x.tag)), x => x.n);
  parts.forEach(p => { p.month = of(p, month); p.amount = of(p, list); });
  const live = parts.filter(p => p.month > 0), tag = live.find(p => p.key === S.tag) || null;
  weeks.forEach(w => { if (tag) w.spent = of(tag, month.filter(x => x.e.date >= w.from && x.e.date <= w.to)); });
  return { weeks, week, tag, parts: live.filter(p => p.amount > 0 || p === tag), total: L.sum(list, x => x.n), list: tag ? list.filter(x => tag.has(x.tag)) : list };
}

function weekChart({ weeks, week }) {
  const t = today();
  // December 2026 has one counted week, so the coming ones stand beside it.
  const next = S.month < L.FIRST_MONTH && S.month === thisMonth() ? L.weeks(S.data, L.FIRST_MONTH).slice(0, 4) : [];
  const all = [...weeks, ...next], max = Math.max(1, ...weeks.map(w => w.spent));
  return `<ol class="weeks${week ? ' some' : ''}">${all.map(w => {
    const now = t >= w.from && t <= w.to, later = w.from > t, h = later ? 0 : (Math.max(0, w.spent / max) * 100).toFixed(2);
    return `<li class="${now ? 'now' : ''}"><button type="button" data-act="week" data-id="${w.from}" aria-pressed="${w === week}"${later ? ' disabled' : ''}><strong>${later ? '' : fmt(w.spent)}</strong><i><b data-bar="${w.from}" data-h="${h}" style="height:${h}%"></b></i><span>${weekName(w)}<em>${now ? 'this week' : next.length ? asDate(w.from).toLocaleDateString('en-GB', { month: 'short' }) : ''}</em></span></button></li>`;
  }).join('')}</ol>`;
}

function ring({ parts, tag, total }) {
  const whole = L.sum(parts, p => p.amount) || 1, R = 52, C = 2 * Math.PI * R, gap = parts.filter(p => p.amount > 0).length > 1 ? 3 : 0;
  let at = 0;
  const arcs = parts.map(p => {
    if (p.amount <= 0) return '';
    const len = p.amount / whole * C, arc = `<circle class="part${tag && tag !== p ? ' dim' : ''}" data-act="tag" data-id="${esc(p.key)}" r="${R}" cx="70" cy="70" stroke="${p.colour}" stroke-dasharray="${Math.max(1, len - gap).toFixed(2)} ${C.toFixed(2)}" stroke-dashoffset="${(-at).toFixed(2)}"/>`;
    at += len;
    return arc;
  }).join('');
  return `<div class="ring"><div class="donut"><svg viewBox="0 0 140 140" aria-hidden="true"><circle class="track" r="${R}" cx="70" cy="70"/>${arcs}</svg>
      <p class="mid"><span>${tag ? esc(tag.tag) : 'Total'}</span>${figure('spent-' + S.month, tag ? tag.amount : total)}</p><p class="peek" aria-hidden="true"></p></div>
    ${parts.length ? `<ul class="tags" aria-label="Spending by tag">${parts.map(p => `<li><button type="button" data-act="tag" data-id="${esc(p.key)}" data-share="${Math.round(p.amount / whole * 100)}" aria-pressed="${p === tag}"><i style="background:${p.colour}"></i><span>${esc(p.tag)}</span><strong>${fmt(p.amount)}</strong></button></li>`).join('')}</ul>` : `<p class="hint">${S.week ? 'Nothing spent this week.' : 'Nothing moved into the wallet yet.'}</p>`}</div>`;
}

function spendingHTML() {
  const s = scope(), full = S.month >= L.FIRST_MONTH, when = s.week ? `${weekName(s.week)} ${monthName(S.month)}` : full ? monthName(S.month) : 'Since 29 December';
  return `<div class="head"><h2>${icon('pie')}Spent</h2><p class="hint"><span>${when}${s.week || s.tag ? '' : ', moved into the wallet'}</span>${s.list.length ? '<button type="button" class="link" data-act="list">See list</button>' : ''}${s.week || s.tag ? '<button type="button" class="link lit" data-act="all">Show all</button>' : ''}</p></div>
    <div class="charts">${ring(s)}${weekChart(s)}</div>`;
}
// Redraws the two charts only, and keeps the keyboard where it was.
function drawSpending() {
  const a = document.activeElement, act = a?.dataset?.act, id = a?.dataset?.id, inside = a?.closest?.('#spending');
  $('#spending').innerHTML = spendingHTML();
  if (inside) ([...document.querySelectorAll('#spending button')].find(b => b.dataset.act === act && b.dataset.id === id) || $('#spending button'))?.focus({ preventScroll: true });
  countUp();
}

function owesHTML() {
  const d = L.debts(S.data);
  const half = (side, title, empty) => `<div><div class="head"><h2>${icon('receipt')}${title}</h2><button type="button" data-act="debt" data-id="${side}" aria-label="Add to: ${title}">Add</button></div>
    ${figure('owe-' + side, L.sum(d[side], p => p.left))}
    ${d[side].length ? `<ul class="rows">${d[side].map((p, i) => `<li><i class="mini who">${esc([...p.who][0].toUpperCase())}</i><span>${esc(p.who)}</span><strong>${fmt(p.left)}</strong><button type="button" class="link" data-act="payback" data-id="${side}:${i}">Paid back</button></li>`).join('')}</ul>` : `<p class="hint">${empty}</p>`}</div>`;
  return half('me', 'Owed to me', 'Nobody owes you.') + half('them', 'I owe', 'You owe nobody.');
}

const editLink = e => `<button type="button" class="link mild" data-act="edit" data-id="${e.id}">Edit</button>`;
function renderHome() {
  const d = S.data, got = sorted(L.incomes(d, S.month));
  $('#tiles').innerHTML = tile('bank') + tile('cash')
    + totalTile();
  $('#income').innerHTML = `<div class="head sum"><span>${monthName(S.month)}</span>${figure('in-' + S.month, L.sum(got, e => e.amount))}</div>
    ${got.length ? `<ul class="rows">${got.map(e => `<li${e.id === S.fresh ? ' class="fresh"' : ''}>${mini(e.account)}<span>${esc(incomeName(e))}<small>${dayName(e.date)}, ${NAMES[e.account]}</small></span><strong class="plus">+${fmt(e.amount)}</strong>${editLink(e)}</li>`).join('')}</ul>` : '<p class="hint">No income added this month.</p>'}`;
  const names = [...new Set([...sorted(d.entries.filter(e => e.type === 'income')).map(incomeName), ...(S.labels?.names || [])])];
  $('#names').innerHTML = names.map(n => `<option value="${esc(n)}">`).join('');
  const last = sorted(d.entries.filter(e => e.type === 'transfer')).sort((a, b) => b.created - a.created)[0];
  $('#tags').innerHTML = [...new Map(sorted(d.entries.filter(e => e.tag)).reverse().map(e => [e.tag.toLowerCase(), e.tag])).values()].reverse().map(t => `<option value="${esc(t)}">`).join('');
  $('#last-move').innerHTML = last ? `<span>Last: ${NAMES[last.account]} to ${NAMES[last.to]}, ${fmt(last.amount)}${last.tag ? ` for ${esc(last.tag)}` : ''}, ${dayName(last.date)}</span>${editLink(last)}` : '';
  $('#spending').innerHTML = spendingHTML();
  $('#owes').innerHTML = owesHTML();
  // The last amount from each source, ready to tap.
  const usual = names.slice(0, 4).map(n => [n, sorted(d.entries.filter(e => e.type === 'income' && incomeName(e).toLowerCase() === n.toLowerCase()))[0]]);
  $('#usual').innerHTML = usual.map(([n, e]) => `<button type="button" data-act="usual" data-id="${esc(n)}" data-amount="${e ? e.amount : ''}">${esc(n)}${e ? ` <b>${fmt(e.amount)}</b>` : ''}</button>`).join('');
  S.fresh = null;
  countUp();
  preview();
}

/* ---------- movement ---------- */
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const shown = {};
function countUp() {
  document.querySelectorAll('#home [data-key]').forEach(el => {
    const to = +el.dataset.n, from = shown[el.dataset.key] ?? to;
    shown[el.dataset.key] = to;
    if (from === to || calm()) return;
    const t0 = performance.now();
    const tick = now => {
      const p = Math.min(1, (now - t0) / 600);
      el.textContent = fmt(p === 1 ? to : Math.round(from + (to - from) * (1 - (1 - p) ** 3)));
      if (p < 1 && el.isConnected) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  // The bars grow or shrink from where they were.
  document.querySelectorAll('[data-bar]').forEach(el => {
    const was = shown[el.dataset.bar] ?? 0, h = +el.dataset.h;
    shown[el.dataset.bar] = h;
    if (was !== h && !calm()) el.animate([{ height: `${was}%` }, { height: `${h}%` }], { duration: 450, easing: 'cubic-bezier(.2,.8,.2,1)' });
  });
}

/* ---------- what will be left, while typing ---------- */
function preview(form) {
  if (form) S.typing = form;
  const f = S.typing?.elements, amount = f && L.parseAmount(f.amount.value), after = {};
  if (amount && L.validDate(f.date.value) && f.account.value !== f.to?.value) {
    const e = { id: 'preview', type: f.to ? 'transfer' : 'income', created: Date.now(), date: f.date.value, amount, account: f.account.value, to: f.to?.value };
    const d = { ...S.data, entries: [...S.data.entries, e] };
    ['bank', 'cash'].forEach(p => { if (L.opening(d, p) && L.balance(d, p) !== L.balance(S.data, p)) after[p] = L.balance(d, p); });
    const total = x => L.r2(L.balance(x, 'bank') + L.balance(x, 'cash'));
    if (total(d) !== total(S.data)) after.total = total(d);
  }
  document.querySelectorAll('[data-after]').forEach(el => {
    const n = after[el.dataset.after];
    el.textContent = n === undefined ? '' : `${fmt(n)} after`;
    el.classList.toggle('low', n < 0);
  });
}

const spot = id => $(id === 'wallet' ? '#spending' : id === 'form' ? '[data-form=income] .primary' : `.tile.${id}`);
// Three notes travel from one place to the other.
function fly(from, to) {
  const a = spot(from)?.getBoundingClientRect(), b = spot(to)?.getBoundingClientRect();
  if (!a?.width || !b?.width || calm()) return;
  const x = a.left + a.width / 2 - 24, y = a.top + a.height / 2 - 14, dx = b.left + b.width / 2 - 24 - x, dy = b.top + b.height / 2 - 14 - y;
  for (let i = 0; i < 3; i++) {
    const n = document.createElement('i');
    n.className = 'note'; n.textContent = '৳'; n.style.left = `${x}px`; n.style.top = `${y}px`;
    document.body.append(n);
    n.animate([{ transform: 'rotate(-12deg) scale(.6)', opacity: 0 }, { opacity: 1, offset: .15 }, { transform: `translate(${dx / 2}px, ${dy / 2 - 70}px) rotate(10deg)`, opacity: 1, offset: .5 }, { transform: `translate(${dx}px, ${dy}px) rotate(24deg) scale(.6)`, opacity: 0 }],
      { duration: 750, delay: i * 90, easing: 'ease-in-out', fill: 'both' }).onfinish = () => n.remove();
  }
  spot(to).animate([{ transform: 'scale(1)' }, { transform: 'scale(1.025)', borderColor: '#45e69c' }, { transform: 'scale(1)' }], { duration: 420, delay: 720, easing: 'ease-out' });
}

/* ---------- Entries ---------- */
function describe(e) {
  const place = NAMES[e.account];
  switch (e.type) {
    case 'income': return [incomeName(e), `Income, into ${place}`];
    case 'transfer': return [`${place} to ${NAMES[e.to]}`, e.tag ? `For ${e.tag}` : 'Moved'];
    case 'opening': return [place, 'Starting amount'];
    case 'debt': return [e.act === 'new' ? (e.side === 'me' ? `${e.who} owes me` : `I owe ${e.who}`) : (e.side === 'me' ? `${e.who} paid me back` : `I paid ${e.who} back`), place || 'No money moved'];
    default: return [e.type === 'expense' ? 'Spent' : 'Correction', place];
  }
}
const canEdit = e => ['income', 'transfer', 'opening', 'debt'].includes(e.type);
function renderEntries() {
  const es = sorted(S.data.entries.filter(e => !(e.type === 'opening' && e.account === 'wallet')));
  $('#entries').innerHTML = `<section class="panel"><h2>${icon('list')}Entries</h2>${es.length ? `<ul class="rows all">${es.map(e => {
    const [a, b] = describe(e);
    return `<li>${e.who ? `<i class="mini who">${esc([...e.who][0].toUpperCase())}</i>` : mini(e.type === 'transfer' ? e.to : e.account || 'wallet')}<small>${dayName(e.date)}</small><span>${esc(a)}<small>${esc(b)}${e.note ? `. ${esc(e.note)}` : ''}</small></span><strong>${fmt(e.amount)}</strong>
      <span class="acts">${canEdit(e) ? `<button type="button" class="link" data-act="edit" data-id="${e.id}">Edit</button>` : ''}${e.type === 'opening' ? '' : `<button type="button" class="link" data-act="del" data-id="${e.id}">Delete</button>`}</span></li>`;
  }).join('')}</ul>` : '<p class="hint">Nothing yet.</p>'}</section>
  <section class="panel"><h2>Backup</h2><p class="hint">Your data is on this ${LOCAL ? `computer, in <code>${esc(S.folder)}</code>` : 'device, in this browser'}. Save a copy to a USB drive now and then.</p>
    <div class="actions"><button type="button" data-act="export">Save a backup file</button><label class="button">Restore from a file<input type="file" id="import" accept=".json,application/json"></label></div></section>`;
}

function render() {
  const entries = location.hash === '#entries';
  $('#home').hidden = entries; $('#entries').hidden = !entries; $('.stepper').hidden = entries;
  $('#to-entries').textContent = entries ? 'Back' : 'Entries'; $('#to-entries').href = entries ? '#home' : '#entries';
  $('#undo').hidden = !canUndo();
  $('#month').textContent = monthName(S.month);
  $('[data-act=month][data-id="-1"]').disabled = S.month <= '2026-12';
  $('[data-act=month][data-id="1"]').disabled = S.month >= thisMonth();
  document.body.classList.toggle('fit', !entries);
  document.body.dataset.tab = entries ? 'entries' : S.tab;
  document.querySelectorAll('.tabs button').forEach(b => b.setAttribute('aria-current', b.dataset.id === document.body.dataset.tab ? 'page' : 'false'));
  if (entries) renderEntries(); else renderHome();
}

/* ---------- reading forms ---------- */
function read(form) {
  const v = Object.fromEntries(new FormData(form)), fail = m => { throw new Error(m); };
  const kind = form.dataset.form, amount = L.parseAmount(v.amount), e = {};
  if ('name' in v) { e.name = v.name.trim(); if (!e.name) fail('Write where it came from, for example Salary.'); }
  if ('who' in v) { e.who = v.who.trim(); if (!e.who) fail('Write a name.'); }
  if (amount === null) fail('Enter an amount, for example 7000.');
  if (!amount && kind !== 'start' && kind !== 'opening') fail('The amount must be more than zero.');
  e.amount = amount;
  if ('date' in v) {
    if (!L.validDate(v.date)) fail('Pick a date.');
    if (v.date > today()) fail('The date is in the future.');
    e.date = v.date;
  }
  if ('account' in v) e.account = v.account === 'none' ? null : v.account;
  if ('to' in v) { e.to = v.to; if (e.to === e.account) fail('Choose two different places.'); }
  // Only money that goes into the wallet is spending, so only that gets a tag.
  if ('tag' in v) e.tag = e.to === 'wallet' ? v.tag.trim() : '';
  return e;
}
const add = e => d => { S.fresh = crypto.randomUUID(); d.entries.push({ id: S.fresh, created: Date.now(), note: '', ...e }); };

const FORMS = {
  ...SYNC_FORMS,
  income: async f => { const e = read(f); await commit(add({ type: 'income', source: 'other', ...e }), `${e.name}: ${fmt(e.amount)} added to ${NAMES[e.account]}.`); fly('form', e.account); },
  transfer: async f => { const e = read(f); await commit(add({ type: 'transfer', ...e }), `${fmt(e.amount)} moved to ${NAMES[e.to]}.`); fly(e.account, e.to); },
  start: f => { const e = read(f), id = f.dataset.id; return commit(add({ type: 'opening', account: id, date: today(), ...e }), `${NAMES[id]} starts at ${fmt(e.amount)}.`); },
  dlg: async f => { await S.dlg(read(f)); $('#dlg').close(); },
};

/* ---------- the dialog: owed money and edits ---------- */
const field = (label, html) => `<label class="field"><span>${label}</span>${html}</label>`;
const pick = (name, label, opts, on) => `<fieldset class="pick ${opts.length === 4 ? 'four' : ''}"><legend>${label}</legend><div>${opts.map(([id, n]) => `<label><input type="radio" name="${name}" value="${id}" ${id === on ? 'checked' : ''}><span>${n}</span></label>`).join('')}</div></fieldset>`;
function openDialog(title, e, onSave) {
  const debtLabel = (e.side === 'me') === (e.act === 'new') ? 'Money came out of' : 'Money went into';
  S.dlg = onSave;
  $('#dlg').innerHTML = `<h2 id="dlg-title">${esc(title)}</h2><form data-form="dlg" novalidate autocomplete="off">
    ${e.type === 'income' ? field('From', `<input name="name" maxlength="60" list="names" value="${esc(incomeName(e))}">`) : ''}
    ${e.type === 'debt' && e.act === 'new' ? field('Name', `<input name="who" maxlength="60" value="${esc(e.who)}">`) : ''}
    ${field('Amount', `<span class="money-in"><b aria-hidden="true">৳</b><input name="amount" inputmode="decimal" value="${esc(e.amount ?? '')}" placeholder="0"></span>`)}
    ${e.type === 'income' ? pick('account', 'Goes into', Object.entries(NAMES), e.account) : ''}
    ${e.type === 'transfer' ? pick('account', 'From', Object.entries(NAMES), e.account) + pick('to', 'To', Object.entries(NAMES), e.to) + field('For (optional)', `<input name="tag" maxlength="60" list="tags" value="${esc(e.tag ?? '')}">`) : ''}
    ${e.type === 'debt' ? pick('account', debtLabel, [...Object.entries(NAMES), ['none', 'No money moved']], e.account ?? 'none') : ''}
    ${e.type === 'opening' ? '' : field('Date', `<input type="date" name="date" max="${today()}" value="${esc(e.date)}">`)}
    <p class="error" role="alert"></p><div class="actions"><button class="primary">Save</button><button type="button" data-act="close">Cancel</button></div></form>`;
  if (!$('#dlg').open) $('#dlg').showModal();
  ($('#dlg input[name=who]') || $('#dlg input[name=name]') || $('#dlg input[name=amount]')).focus();
}

// A list of entries, with what each one did to a place or to spending.
function openList(title, items) {
  const rows = [...items].sort((a, b) => b.e.date.localeCompare(a.e.date) || b.e.created - a.e.created);
  $('#dlg').innerHTML = `<h2 id="dlg-title">${esc(title)}</h2>${rows.length ? `<ul class="rows">${rows.map(({ e, n, plain }) => {
    const [a, b] = describe(e);
    return `<li>${mini(e.type === 'transfer' ? e.to : e.account || 'wallet')}<span>${esc(e.tag || a)}<small>${dayName(e.date)}, ${esc(e.tag ? a : b)}</small></span><strong class="${!plain && n > 0 ? 'plus' : ''}">${!plain && n > 0 ? '+' : ''}${fmt(n)}</strong>${canEdit(e) ? editLink(e) : ''}</li>`;
  }).join('')}</ul>` : '<p class="hint">Nothing yet.</p>'}<div class="actions"><button type="button" data-act="close">Close</button></div>`;
  if (!$('#dlg').open) $('#dlg').showModal();
  $('#dlg').scrollTop = 0;
  $('#dlg [data-act=close]').focus({ preventScroll: true });
}

const ACTS = {
  ...SYNC_ACTS,
  tab: id => { if (id !== 'entries') S.tab = id; const hash = id === 'entries' ? '#entries' : '#home'; if (location.hash === hash || (id !== 'entries' && location.hash !== '#entries')) { render(); scrollTo(0, 0); } else location.hash = hash; },
  month: n => { S.month = L.addMonth(S.month, +n); S.week = S.tag = null; render(); },
  week: from => { S.week = S.week === from ? null : from; drawSpending(); },
  tag: key => { S.tag = S.tag === key ? null : key; drawSpending(); },
  all: () => { S.week = S.tag = null; drawSpending(); },
  list: () => {
    const s = scope(), when = s.week ? `${weekName(s.week)} ${monthName(S.month)}` : monthName(S.month);
    openList(`${s.tag ? s.tag.tag : 'Spent'}, ${when}`, s.list.map(x => ({ ...x, plain: true })));
  },
  place: id => openList(NAMES[id], S.data.entries.map(e => ({ e, n: L.change(e, id), plain: e.type === 'opening' })).filter(x => x.n || (x.e.type === 'opening' && x.e.account === id))),
  amount: n => { const i = $('[data-form=transfer]').elements.amount; i.value = (+n).toLocaleString('en-IN'); i.focus(); preview(i.form); },
  usual: (n, b) => {
    const f = $('[data-form=income]').elements;
    f.name.value = n; if (b.dataset.amount) f.amount.value = b.dataset.amount;
    f.amount.focus(); f.amount.select(); preview(f.amount.form);
  },
  close: () => $('#dlg').close(),
  undo: () => { if (canUndo()) { const { before } = S.undo; tryCommit(() => structuredClone(before), 'Undone.', { isUndo: true }); } },
  debt: side => openDialog(side === 'me' ? 'Someone owes me' : 'I owe someone', { type: 'debt', side, act: 'new', who: '', account: null, date: today() },
    v => commit(add({ type: 'debt', side, act: 'new', ...v }), 'Saved.')),
  payback: key => {
    const [side, i] = key.split(':'), p = L.debts(S.data)[side][i];
    openDialog(side === 'me' ? `${p.who} paid me back` : `I paid ${p.who} back`, { type: 'debt', side, act: 'paid', amount: p.left, account: null, date: today() },
      v => {
        if (v.amount > p.left) throw new Error(`Only ${fmt(p.left)} is left to pay.`);
        return commit(add({ type: 'debt', side, act: 'paid', who: p.who, ...v }), 'Saved.');
      });
  },
  edit: id => {
    const e = S.data.entries.find(x => x.id === id);
    openDialog(e.type === 'opening' ? `Starting amount, ${NAMES[e.account]}` : 'Change entry', e, v => commit(d => {
      const x = d.entries.find(y => y.id === id);
      if (!x) throw new Error('This entry was deleted on another device.');
      Object.assign(x, v, { edited: Date.now() });
    }, 'Changed.'));
  },
  del: id => {
    tryCommit(d => { d.entries = d.entries.filter(x => x.id !== id); }, 'Deleted.');
  },
  export: () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(S.data, null, 1)], { type: 'application/json' }));
    a.download = `money-backup-${today()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  },
};

async function importFile(input) {
  const file = input.files[0];
  input.value = '';
  if (!file) return;
  try {
    let d;
    try { d = JSON.parse(await file.text()); } catch { throw new Error('This is not a money backup.'); }
    L.validate(L.tidy(d));
    if (!confirm(`Replace what is here now with the ${d.entries.length} entries in this file? A copy of the current data is kept in the backups folder.`)) return;
    await commit(() => d, 'Backup restored.', { reason: 'import' });
  } catch (e) { toast(`Not restored. ${e.message}`, { bad: true }); }
}

/* ---------- events ---------- */
document.addEventListener('click', ev => {
  const b = ev.target.closest('[data-act]');
  if (b) ACTS[b.dataset.act](b.dataset.id, b);
  // A click beside a list closes it. A form stays, so nothing typed is lost.
  else if (ev.target === $('#dlg') && !$('#dlg form')) $('#dlg').close();
});
document.addEventListener('input', ev => { const f = ev.target.form; if (f?.closest('#home') && f.elements.date) preview(f); });
document.addEventListener('keydown', ev => {
  const t = ev.target;
  if ((ev.key === 'Enter' || ev.key === ' ') && t.matches?.('.tile[data-act]')) { ev.preventDefault(); return t.click(); }
  if ($('#dlg').open || !S.data || t.matches?.('input')) return;
  if (ev.key === 'Escape' && (S.week || S.tag)) ACTS.all();
  if ((ev.ctrlKey || ev.metaKey) && !ev.shiftKey && ev.key.toLowerCase() === 'z' && canUndo()) { ev.preventDefault(); ACTS.undo(); }
});

/* ---------- pointing ---------- */
// Pointing at the total line reads the total of that day.
function readLine(ev) {
  const tile = $('.tile.total'), line = tile && $('.line', tile), dot = tile && $('.dot', tile), note = tile && $('small', tile);
  if (!line || !dot) return;
  const r = line.getBoundingClientRect(), t = tile.getBoundingClientRect(), on = tile.contains(ev.target) && ev.clientX >= r.left;
  note.dataset.text ??= note.textContent;
  tile.classList.toggle('reading', on);
  if (!on) { if (note.textContent !== note.dataset.text) note.textContent = note.dataset.text; return; }
  const last = S.days.length - 1, i = Math.max(0, Math.min(last, Math.round((ev.clientX - r.left) / r.width * last))), day = S.days[i];
  const y = $('polyline', line).points[i].y;
  dot.style.left = `${r.left - t.left - tile.clientLeft + i / last * r.width}px`;
  dot.style.top = `${r.top - t.top - tile.clientTop + y / 60 * r.height}px`;
  note.textContent = `${fmt(day.total)} on ${asDate(day.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`;
}
// Pointing at a tag or its slice shows it in the middle of the ring.
function peek(el) {
  const p = $('.peek'), b = el && [...document.querySelectorAll('.tags button')].find(x => x.dataset.id === el.dataset.id);
  if (!p) return;
  $('.donut').classList.toggle('peeking', !!b);
  document.querySelectorAll('.part').forEach(c => c.classList.toggle('off', !!b && c.dataset.id !== b.dataset.id));
  document.querySelectorAll('.tags button').forEach(x => x.classList.toggle('on', x === b));
  if (b) p.innerHTML = `<span>${esc($('span', b).textContent)}</span><strong>${esc($('strong', b).textContent)}</strong><small>${b.dataset.share}%</small>`;
}
document.addEventListener('pointermove', ev => {
  const card = ev.target.closest?.('.panel, .tile');
  if (card) { const r = card.getBoundingClientRect(); card.style.setProperty('--x', `${ev.clientX - r.left}px`); card.style.setProperty('--y', `${ev.clientY - r.top}px`); }
  if (S.lit && S.lit !== card) S.lit.style.setProperty('--x', '-999px');
  S.lit = card;
  readLine(ev);
});
document.addEventListener('pointerover', ev => peek(ev.target.closest?.('[data-act=tag]')));
document.addEventListener('focusin', ev => peek(ev.target.closest?.('[data-act=tag]')));
document.addEventListener('submit', async ev => {
  ev.preventDefault();
  const f = ev.target, err = $('.error', f), kind = f.dataset.form;
  err.textContent = '';
  try {
    await FORMS[kind](f);
    if (kind === 'income' || kind === 'transfer') { f.elements.amount.value = ''; f.elements[kind === 'income' ? 'name' : 'tag'].value = ''; f.elements.date.value = today(); preview(); }
  } catch (e) { err.textContent = e.message; }
});
document.addEventListener('change', ev => {
  const t = ev.target, f = t.form;
  if (t.id === 'import') return importFile(t);
  // Picking the same place on both sides switches the other side.
  if (f && f.elements.to && (t.name === 'account' || t.name === 'to')) {
    const other = f.elements[t.name === 'to' ? 'account' : 'to'];
    if (other.value === t.value) other.value = t.value === 'wallet' ? 'bank' : 'wallet';
  }
  if (f?.closest('#home') && f.elements.date) preview(f);
});
// Drag the bank or the cash onto another place: the move form fills itself.
document.addEventListener('dragstart', ev => {
  const t = ev.target.closest?.('[data-place]');
  if (t) { S.drag = t.dataset.place; ev.dataTransfer.setData('text/plain', NAMES[S.drag]); ev.dataTransfer.effectAllowed = 'move'; document.body.classList.add('dragging'); }
});
const dropPlace = ev => {
  const t = S.drag && ev.target.closest?.('.tile.bank, .tile.cash, #spending'), id = t && (t.id ? 'wallet' : t.dataset.place || t.dataset.id);
  return id && id !== S.drag ? id : null;
};
document.addEventListener('dragover', ev => {
  const id = dropPlace(ev);
  if (id) ev.preventDefault();
  document.querySelectorAll('.over').forEach(x => x.classList.remove('over'));
  if (id) spot(id).classList.add('over');
});
document.addEventListener('drop', ev => {
  const to = dropPlace(ev);
  if (!to) return;
  ev.preventDefault();
  const f = $('[data-form=transfer]').elements;
  f.account.value = S.drag; f.to.value = to; f.amount.focus(); preview(f.amount.form);
});
document.addEventListener('dragend', () => { S.drag = null; document.body.classList.remove('dragging'); document.querySelectorAll('.over').forEach(x => x.classList.remove('over')); });
function freshDates() {
  document.querySelectorAll('#home [name=date]').forEach(i => { if (!i.value || i.value === i.max) i.value = today(); i.max = today(); });
}
addEventListener('hashchange', () => { if (S.data) { render(); scrollTo(0, 0); } });
// Coming back to the page: pick up changes from another tab, and a new day.
addEventListener('focus', async () => {
  sync();
  if (!S.data || S.saving || S.merging || $('#dlg').open || document.activeElement?.closest?.('.tile')) return;
  try {
    const rev = S.data.rev, wasNow = S.month === S.now;
    await load();
    if (wasNow) S.month = thisMonth();
    if (S.data.rev !== rev || S.now !== thisMonth() || S.day !== today()) { S.now = thisMonth(); S.day = today(); freshDates(); render(); }
  } catch { /* the next save will say what is wrong */ }
});

if (!LEAVING) load().then(() => {
  S.month = S.now = thisMonth(); S.day = today();
  freshDates();
  render();
  // A device link opens the hosted page with the key behind the #. It asks first, and it leaves the address at once.
  const link = !LOCAL && location.hash.startsWith('#k=') ? location.hash : '';
  if (location.hash.startsWith('#k=')) history.replaceState(null, '', location.pathname);
  startSync();
  if (link) { try { openSync(link); } catch (e) { toast(e.message, { bad: true }); } }
  if (!LOCAL && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}).catch(e => { document.body.insertAdjacentHTML('beforeend', `<p class="fatal">${esc(e.message)}</p>`); });
