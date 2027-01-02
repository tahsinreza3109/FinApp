'use strict';
/* The fitness page: drawing, logging, gym mode. The rules are in fit-logic.js. */
const $ = (q, el = document) => el.querySelector(q), $$ = (q, el = document) => [...el.querySelectorAll(q)];
const LOCAL = location.hostname === '127.0.0.1' || location.port === '8737', KEY = 'fit.data';
const CALM = matchMedia('(prefers-reduced-motion: reduce)');
const S = { data: null, date: '', all: false, pop: null, undo: null, queue: Promise.resolve(), ball: null, gym: null, now: null };
const esc = v => String(v).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const num = (v, d = 0) => Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const nice = (date, o = { day: 'numeric', month: 'short' }) => new Date(date + 'T12:00:00').toLocaleDateString('en-GB', o);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const today = () => S.now || new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const day = () => S.data.days[S.date] || {};
const dayName = () => S.date === today() ? 'Today' : S.date === L.addDays(today(), -1) ? 'Yesterday' : nice(S.date, { weekday: 'long' });

/* ---------- saving ---------- */
let toastTimer;
function toast(text, { bad } = {}) {
  const t = $('#toast'); t.textContent = text; t.className = bad ? 'on bad' : 'on';
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.className = ''; }, bad ? 7000 : 2600);
}
async function load() {
  if (LOCAL) {
    const r = await fetch('api/fit'), j = await r.json();
    if (!r.ok) throw new Error(j.error);
    const fake = new URLSearchParams(location.search).get('today');
    if (j.test && fake) S.now = fake;
    S.data = j.data ? L.validate(j.data) : L.blank();
  } else S.data = kept(KEY) ? L.validate(kept(KEY)) : L.blank();
  S.saved = S.data;
}
// Writes the data and gives its new number, or null when another tab saved in between.
async function write(data, baseRev, reason) {
  if (!LOCAL) {
    if ((kept(KEY)?.rev || 0) !== baseRev) return null;
    try { keep(KEY, { ...data, rev: baseRev + 1 }); } catch { throw new Error('This browser has no room to save.'); }
    S.saved = data;
    return baseRev + 1;
  }
  let r;
  try { r = await fetch('api/fit', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data, baseRev, reason }) }); }
  catch { throw new Error('Open TrackBud again from its shortcut, then change something here to save it all.'); }
  if (r.status === 409) return null;
  const j = await r.json(); if (!r.ok) throw new Error(j.error);
  S.saved = data;
  return j.rev;
}
/* The page answers at once and saves behind it, one save after another. */
let waiting = 0;
async function save(reason) {
  try {
    while (S.merging) await new Promise(r => setTimeout(r, 20));
    for (let n = 0, rev = null; rev === null && n < 5; n++) {
      const sent = S.data, was = S.saved;
      rev = await write(sent, sent.rev, reason);
      if (rev !== null) { S.data = { ...S.data, rev }; break; }
      // Another tab saved first: take its changes, put this page's on top, and save again.
      await load();
      const far = S.data;
      S.data = L.join(far, L.merge(L.items(was), L.items(sent), L.items(far)));
      render();
    }
  } catch (e) { toast(`Not saved. ${e.message}`, { bad: true }); }
  if (!--waiting) { S.saving = false; sync(); }
}
function change(fn, { undo = true, reason } = {}) {
  const before = S.data, next = structuredClone(before);
  S.data = fn(next) || next;
  if (undo) S.undo = { before, after: S.data };
  render();
  waiting++; S.saving = true;
  S.queue = S.queue.then(() => save(reason));
}
const BOX = { file: 'fit.json', mark: 'fit', items: L.items, join: L.join, merge: L.merge, same: L.same, fresh: list => L.join(L.blank(), list) };
const changeDay = (fn, o) => change(d => { const x = d.days[S.date] ||= {}; fn(x); x.edited = Date.now(); }, o);
const field = (label, html) => `<label class="field"><span>${label}</span>${html}</label>`;

/* ---------- top strip ---------- */
function drawStrip() {
  const start = L.weekStart(S.date), t = today(), C = 2 * Math.PI * 15;
  $('#strip').innerHTML = `<button type="button" class="step" data-act="shift" data-id="-7" aria-label="Week before">‹</button>` + Array.from({ length: 7 }, (_, i) => {
    const k = L.addDays(start, i), f = L.fill(S.data, k);
    return `<button type="button" class="dot${k === t ? ' today' : ''}" data-act="pick" data-id="${k}" ${k > t ? 'disabled' : ''} aria-pressed="${k === S.date}" aria-label="${nice(k, { weekday: 'long', day: 'numeric', month: 'long' })}, ${Math.round(f * 100)}% done">
      <small>${nice(k, { weekday: 'short' }).slice(0, 2)}</small><svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15"/><circle class="arc" cx="18" cy="18" r="15" stroke-dasharray="${C * f} ${C}"/></svg><b>${Number(k.slice(8))}</b></button>`;
  }).join('') + `<button type="button" class="step" data-act="shift" data-id="7" aria-label="Week after" ${L.addDays(start, 7) > t ? 'disabled' : ''}>›</button>`;
}

/* ---------- weight path ---------- */
const G = {};
function geometry() {
  const s = S.data.settings, box = $('#path').getBoundingClientRect(), w = Math.max(300, box.width), h = Math.max(200, box.height);
  const all = L.weights(S.data, s.startDate, today()).map(x => x.kg), top = Math.max(s.start, ...all) + 0.8, low = Math.min(s.goal, ...all) - 0.8;
  // On a wide screen the line starts after the big number. On a phone the number sits under it.
  const m = { l: w > 700 ? Math.ceil($('.now').offsetWidth) + 70 : 30, r: 46, t: w > 700 ? 30 : 24, b: 34 }, span = L.diff(s.startDate, s.goalDate);
  Object.assign(G, { w, h, span, x: date => m.l + (w - m.l - m.r) * L.clamp(L.diff(s.startDate, date) / span, 0, 1), y: kg => m.t + (h - m.t - m.b) * (top - kg) / (top - low),
    date: px => L.addDays(s.startDate, Math.round(L.clamp((px - m.l) / (w - m.l - m.r), 0, 1) * span)), base: h - m.b });
}
function drawPath() {
  const s = S.data.settings, ready = s.start && s.goal && s.goalDate && s.startDate;
  $('#hero').classList.toggle('empty', !ready);
  if (!ready) { $('#kg').textContent = '0.0'; $('#kg-note').textContent = 'Nothing here yet. Press Connect to bring in your plan.'; $('#kg-add').hidden = true; return; }
  geometry();
  const { w, h, x, y } = G, A = [x(s.startDate), y(s.start)], B = [x(s.goalDate), y(s.goal)], C = [x(s.goalDate), y(s.okay || s.goal)];
  let months = '', k = s.startDate.slice(0, 8) + '01';
  while (k <= s.goalDate) {
    if (k >= s.startDate) months += `<line class="tick" x1="${x(k)}" x2="${x(k)}" y1="${G.base + 4}" y2="${G.base + 10}"/><text x="${x(k)}" y="${h - 8}" text-anchor="middle">${nice(k, { month: 'short' })}</text>`;
    k = L.addDays(k, 32).slice(0, 8) + '01';
  }
  const bands = (S.data.plan.periods || []).filter(p => p.to >= s.startDate && p.from <= s.goalDate).map(p => `<rect class="period" x="${x(p.from)}" y="${G.base + 1}" width="${x(p.to) - x(p.from)}" height="3" rx="1.5"><title>${esc(p.name)}</title></rect>`).join('');
  const logged = L.weights(S.data, s.startDate, S.date), line = [[...A], ...logged.map(p => [x(p.date), y(L.average(S.data, p.date))])];
  const svg = $('#path'); svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  svg.innerHTML = `<polygon class="band" points="${A} ${C} ${B}"/><line class="axis" x1="${A[0]}" x2="${B[0]}" y1="${G.base + 4}" y2="${G.base + 4}"/>${bands}${months}
    <line class="course" x1="${A[0]}" y1="${A[1]}" x2="${B[0]}" y2="${B[1]}" pathLength="1"/>
    <text class="end" x="${B[0] + 10}" y="${B[1] + 5}">${num(s.goal)}</text>${s.okay ? `<text class="end dim" x="${C[0] + 10}" y="${C[1] + 5}">${num(s.okay)}</text>` : ''}
    ${logged.map(p => `<circle class="read" cx="${x(p.date)}" cy="${y(p.kg)}" r="2"/>`).join('')}
    ${logged.length ? `<polyline class="real" points="${line.join(' ')}"/>` : ''}
    <g id="scrub" hidden><line y1="10" y2="${G.base + 4}"/><circle r="4"/></g>
    <g id="ball"><circle r="13"/><g class="seams"><path d="M-13 0H13M0-13V13M-8.8-9.6Q0 0-8.8 9.6M8.8-9.6Q0 0 8.8 9.6"/></g></g>`;
  const c = L.current(S.data, S.date), pace = L.pace(S.data, S.date), left = L.diff(S.date, s.goalDate), down = s.start - c.kg;
  rollBall(S.date, c.kg);
  $('#kg-note').textContent = c.kind === 'start' ? 'Your starting weight' : `${c.kind === 'average' ? '7-day average' : `Last weighed ${nice(c.date)}`}${Math.abs(down) >= 0.05 ? `, ${num(Math.abs(down), 1)} kg ${down > 0 ? 'down' : 'up'}` : ''}`;
  $('#kg-add').hidden = false; $('#kg-add').textContent = day().weight ? `${dayName()}: ${num(day().weight, 1)} kg` : 'Add weight';
  $('#kg-add').classList.toggle('done', !!day().weight);
  $('#goal').innerHTML = `<strong>${num(s.goal)} kg by ${nice(s.goalDate)}</strong><span>${plural(Math.max(0, left), 'day')} left, ${num(Math.max(0, c.kg - s.goal), 1)} kg to go</span>${pace ? `<span>At this pace: ${num(pace.atGoal, 0)} kg</span>` : ''}${L.stalled(S.data, S.date) ? '<span class="lit">No drop for 3 weeks. Cut the dinner rice to 100 g.</span>' : ''}`;
}
/* The ball rolls to where you are. When the weight changes it takes two small hops. */
let roll;
function rollBall(date, kg) {
  const from = S.ball || { date: S.data.settings.startDate, kg: S.data.settings.start + 0.01, turn: 0 }, a = [G.x(from.date), G.y(from.kg)], b = [G.x(date), G.y(kg)];
  const dist = Math.hypot(b[0] - a[0], b[1] - a[1]), turn = from.turn + (b[0] - a[0]) / 13 * 57.3, hop = S.ball && Math.abs(kg - from.kg) > 0.01 ? 26 : 0;
  const put = (x, y, r, v) => { const g = $('#ball'); if (!g) return; g.setAttribute('transform', `translate(${x} ${y})`); $('.seams', g).setAttribute('transform', `rotate(${r})`); $('#kg').textContent = num(v, 1); };
  const moved = !S.ball || from.date !== date || from.kg !== kg;
  S.ball = { date, kg, turn };
  cancelAnimationFrame(roll);
  if (CALM.matches || !moved || (dist < 1 && !hop)) return put(b[0], b[1], turn, kg);
  const time = L.clamp(dist * 2.2, 650, 1500); let t0;
  put(a[0], a[1], from.turn, from.kg);
  roll = requestAnimationFrame(function step(t) {
    t0 ??= t; const p = Math.min(1, (t - t0) / time), e = 1 - (1 - p) ** 3, air = hop * Math.abs(Math.sin(p * Math.PI * 2)) * (1 - p);
    put(a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e - air, from.turn + (turn - from.turn) * e, from.kg + (kg - from.kg) * e);
    if (p < 1) roll = requestAnimationFrame(step);
  });
}
function scrub(e) {
  const g = $('#scrub'), tip = $('#tip'); if (!g || !G.w) return;
  if (!e) { g.setAttribute('hidden', ''); tip.hidden = true; return; }
  const box = $('#path').getBoundingClientRect(), date = G.date((e.clientX - box.left) * G.w / box.width), goal = L.target(S.data, date), x = G.x(date), y = G.y(goal), me = date <= today() && L.average(S.data, date);
  g.removeAttribute('hidden'); $('line', g).setAttribute('x1', x); $('line', g).setAttribute('x2', x); $('circle', g).setAttribute('cx', x); $('circle', g).setAttribute('cy', y);
  const p = L.period(S.data, date);
  tip.hidden = false; tip.innerHTML = `<b>${nice(date, { weekday: 'short', day: 'numeric', month: 'short' })}</b><span>Target ${num(goal, 1)} kg</span>${me ? `<span class="lit">You ${num(me, 1)} kg</span>` : ''}${p ? `<span>${esc(p.name)}</span>` : ''}`;
  tip.style.left = `${L.clamp(x * box.width / G.w, 66, box.width - 66)}px`; tip.style.top = `${Math.max(tip.offsetHeight + 6, y * box.height / G.h - 14)}px`;
}

/* ---------- food ---------- */
const tick = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 10.5 8.6 14 15 6.5"/></svg>';
const meter = (id, part) => { const m = $(id); m.classList.toggle('over', part > 1.1); $('i', m).style.transform = `scaleX(${L.clamp(part, 0, 1)})`; };
const MANY = { cup: 'cups', plate: 'plates', glass: 'glasses' };
const amount = (q, unit) => `${trim(q, 2)} ${(q > 1 && MANY[unit]) || unit}`.trim();
function drawFood() {
  const d = S.data, f = L.food(d, S.date), t = L.targets(d, S.date), p = L.period(d, S.date), list = L.eaten(d, S.date);
  $('#food-title').textContent = p ? `Food, ${p.name}` : 'Food';
  $('#kcal').innerHTML = `<b>${num(f.kcal)}</b> of ${num(t.kcal)} kcal<br><b>${num(f.protein)}</b> of ${num(t.protein)} g protein`;
  meter('#m-kcal', f.kcal / (t.kcal || 1)); meter('#m-protein', f.protein / (t.protein || 1));
  drawPick();
  $('#eaten').innerHTML = list.map(x => `<li class="${S.pop === x.id ? 'pop' : ''}"><span class="name"><b>${esc(x.name)}</b><small>${num(x.total)} kcal, ${num(x.grams)} g protein</small></span>
    <button type="button" class="round" data-act="less" data-id="${x.id}" aria-label="Less ${esc(x.name)}">−</button><button type="button" class="qty" data-act="log" data-id="food:${x.id}" aria-label="Change the amount of ${esc(x.name)}">${esc(amount(x.q, x.unit))}</button><button type="button" class="round" data-act="plus" data-id="${x.id}" aria-label="More ${esc(x.name)}">+</button></li>`).join('')
    + (f.kcal > t.kcal + 300 ? '<li class="calm">Over for the day. The next meal is a normal one.</li>' : '');
  $('#guide dl').innerHTML = L.mealsFor(d, S.date).map(m => `<dt>${esc(m.name)}</dt><dd>${m.options[0].items.map(i => esc(i.join(' ').replace('Plenty ', 'plenty of '))).join(', ')}<small>${num(m.options[0].kcal)} kcal</small></dd>`).join('');
}
// Tap a food to add its usual portion. Typing narrows the list, and a name that is not there can be added.
function drawPick() {
  const q = $('#find').value.trim().toLowerCase(), all = L.usual(S.data, S.date), hit = q ? all.filter(x => x.name.toLowerCase().includes(q)) : S.all ? all : all.slice(0, 10);
  $('#pick').innerHTML = hit.map(x => `<button type="button" data-act="ate" data-id="${x.id}">${esc(x.name)} <small>${esc(amount(x.portion, x.unit))}</small></button>`).join('')
    + (q && !all.some(x => x.name.toLowerCase() === q) ? `<button type="button" class="new" data-act="newfood">Add "${esc($('#find').value.trim())}"</button>` : '')
    + (!q && all.length > 10 ? `<button type="button" class="link" data-act="allfoods">${S.all ? 'Show fewer' : 'All foods'}</button>` : '');
}
const setFood = (id, q) => { S.pop = id; changeDay(x => { x.foods ||= {}; if (q > 0) x.foods[id] = Math.round(q * 100) / 100; else delete x.foods[id]; }); };

/* ---------- training ---------- */
const scheme = ex => `${ex.sets} x ${ex.lo === ex.hi ? ex.hi : `${ex.lo}-${ex.hi}`}${ex.unit === 'sec' ? ' sec' : ''}`;
const setText = (ex, s) => ex.unit === 'kg' ? `${num(s.kg, s.kg % 1 ? 1 : 0)} kg x ${s.reps}` : `${s.reps}${ex.unit === 'sec' ? ' sec' : ''}`;
function drawTrain() {
  const d = S.data, names = Object.keys(d.plan.workouts), box = $('#train');
  if (!names.length) { box.innerHTML = '<header><h2>Training</h2></header>'; return; }
  const w = day().workout, id = L.nextWorkout(d, S.date), start = L.weekStart(S.date), done = L.sessions(d, start, L.addDays(start, 6)).length, goal = d.settings.sessions;
  box.innerHTML = `<header><h2>Session ${id}</h2><p class="hoops" role="img" aria-label="${done} of ${goal} sessions this week">${Array.from({ length: Math.max(goal, done) }, (_, i) => `<i class="${i < done ? 'in' : ''}${i === done - 1 && S.pop === 'session' ? ' pop' : ''}"></i>`).join('')}</p></header>
    <ul class="lifts">${d.plan.workouts[id].map(ex => {
      const sets = w?.sets?.[ex.id], s = L.suggest(d, ex, S.date);
      return `<li class="${sets?.length >= ex.sets ? 'on' : ''}"><span><b>${esc(ex.name)}</b><small>${sets?.length ? esc(setsText(ex, sets)) : scheme(ex)}</small></span>${!sets?.length && s.last && ex.unit === 'kg' ? `<em${s.up ? ' class="lit"' : ''}>${num(s.kg, s.kg % 1 ? 1 : 0)} kg</em>` : ''}</li>`;
    }).join('')}</ul>
    <div class="foot"><button type="button" class="${w?.done ? '' : 'primary'}" data-act="gym">${w?.done ? 'Open session' : w ? 'Continue' : 'Start session'}</button>${!w && names.length > 1 ? `<button type="button" class="link" data-act="other">Do ${names[(names.indexOf(id) + 1) % names.length]} instead</button>` : ''}<span>${done >= goal ? 'Week complete' : done === goal - 1 && goal > 1 ? 'One more this week' : `${goal} a week`}</span></div>`;
}

/* ---------- day ---------- */
const LOGS = {
  weight: { title: 'Weight', unit: 'kg', min: 40, max: 160, step: 0.1, major: 10, digits: 1, start: () => day().weight || L.current(S.data, S.date).kg },
  steps: { title: 'Steps', unit: 'steps', min: 0, max: 40000, step: 100, major: 10, digits: 0, start: () => day().steps ?? S.data.settings.steps },
  sleep: { title: 'Sleep', unit: 'hours', min: 0, max: 14, step: 0.25, major: 4, digits: 2, start: () => day().sleep ?? S.data.settings.sleep },
  waist: { title: 'Waist at the navel', unit: 'inches', min: 24, max: 60, step: 0.25, major: 4, digits: 2, start: () => day().waist ?? lastWaist() ?? 40 },
};
// What the ruler changes: one of the numbers of the day, or the amount of one food.
function ruler(id) {
  if (!id.startsWith('food:')) return { ...LOGS[id], now: day()[id], set: v => changeDay(x => { if (v === null) delete x[id]; else x[id] = v; }) };
  const k = id.slice(5), f = S.data.foods[k], g = f.unit === 'g';
  return { title: f.name, unit: f.unit || (/s$/.test(f.name) ? '' : 'pieces'), min: 0, max: g ? 1000 : 20, step: g ? 5 : 0.25, major: g ? 10 : 4, digits: 2, now: day().foods?.[k], start: () => day().foods?.[k] ?? f.portion, set: v => setFood(k, v || 0),
    hint: v => `${num(v * f.kcal)} kcal, ${num(v * f.protein)} g protein`, food: k };
}
const trim = (v, digits) => num(v, digits).replace(/\.0+$|(\.\d*?)0+$/, '$1');
const setsText = (ex, l) => ex.unit === 'kg' && l.every(x => x.kg === l[0].kg) ? `${trim(l[0].kg, 1)} kg x ${l.map(x => x.reps).join(', ')}` : l.map(x => setText(ex, x)).join(', ');
const lastWaist = () => { const k = Object.keys(S.data.days).filter(k => k <= S.date && S.data.days[k].waist).sort().pop(); return k && S.data.days[k].waist; };
function bars(key, goal) {
  const list = Array.from({ length: 14 }, (_, i) => L.addDays(S.date, i - 13)), v = list.map(k => S.data.days[k]?.[key] || 0), top = Math.max(goal * 1.25, ...v);
  return `<span class="bars" role="img" aria-label="Last 14 days">${v.map((n, i) => `<i class="${n >= goal ? 'hit' : ''}" style="height:${Math.max(4, n / top * 100)}%" title="${nice(list[i])}: ${n ? trim(n, 2) : 'not added'}"></i>`).join('')}<u style="bottom:${goal / top * 100}%"></u></span>`;
}
function drawDay() {
  const d = day(), s = S.data.settings, w = lastWaist();
  const row = (id, value, hint, chart = '') => `<button type="button" class="stat" data-act="log" data-id="${id}"><span><small>${LOGS[id].title}</small><b class="${value ? '' : 'none'}">${value || 'Add'}</b><small>${hint}</small></span>${chart}</button>`;
  $('#day').innerHTML = `<header><h2>${dayName()}</h2><p>${nice(S.date, { day: 'numeric', month: 'long' })}</p></header>
    ${row('steps', d.steps !== undefined && num(d.steps), `Goal ${num(s.steps)}`, bars('steps', s.steps))}
    ${row('sleep', d.sleep !== undefined && `${trim(d.sleep, 2)} h`, `Goal ${s.sleep} h`, bars('sleep', s.sleep))}
    ${row('waist', d.waist && `${trim(d.waist, 2)} in`, !d.waist && w ? `Last time ${trim(w, 2)} in` : 'Once a week is enough')}
    <label class="note"><small>Hardest food moment</small><textarea id="note" rows="2" maxlength="300" placeholder="What made it hard?">${esc(d.note || '')}</textarea></label>
    <div class="actions onphone"><button type="button" data-act="week">Week</button><button type="button" data-act="more">Settings</button></div>`;
}

function render() {
  const at = document.activeElement, back = at?.dataset?.act && !at.closest('dialog') && `[data-act="${at.dataset.act}"]${at.dataset.id ? `[data-id="${CSS.escape(at.dataset.id)}"]` : ''}`;
  drawStrip(); drawPath(); drawFood(); drawTrain(); drawDay();
  $('#undo').hidden = !S.undo; S.pop = null;
  if (back && !at.isConnected) $(back)?.focus({ preventScroll: true });
}

/* ---------- dialogs ---------- */
const box = html => { const d = $('#dlg'); d.innerHTML = html; if (!d.open) d.showModal(); };
const close = () => $('#dlg').close();
/* A ruler to drag, as on a scale. Typing in the number works too. */
function openLog(id) {
  const r = ruler(id), PX = 12, n = Math.round((r.max - r.min) / r.step), had = r.now !== undefined;
  const marks = Array.from({ length: Math.floor(n / r.major) + 1 }, (_, i) => `<span style="left:${i * r.major * PX}px">${id === 'steps' ? `${num(r.min + i * r.major * r.step)}` : num(r.min + i * r.major * r.step)}</span>`).join('');
  box(`<form data-form="log" data-id="${id}" class="ruler" novalidate autocomplete="off"><h2 id="dlg-title">${r.title}</h2><p class="hint" id="calc">${dayName()}, ${nice(S.date)}</p>
    <label class="read-out"><input name="value" inputmode="decimal" aria-label="${r.title} in ${r.unit}"><span>${r.unit}</span></label>
    <div class="scale" tabindex="-1"><div class="tape" style="width:${n * PX}px;--px:${PX}px;--major:${PX * r.major}px">${marks}</div></div><i class="needle"></i>
    <p class="error" role="alert"></p><div class="actions"><button class="primary">Save</button>${had ? `<button type="button" data-act="clear" data-id="${id}">Remove</button>` : ''}<button type="button" data-act="close">Cancel</button></div>${r.food ? `<button type="button" class="link" data-act="editfood" data-id="${r.food}">Change this food's calories</button>` : ''}</form>`);
  const input = $('#dlg input'), scale = $('.scale'), show = v => trim(v, r.digits);
  const go = v => { scale.scrollLeft = (L.clamp(v, r.min, r.max) - r.min) / r.step * PX; };
  const say = v => { if (r.hint) $('#calc').textContent = r.hint(v); };
  let typing = true; const first = r.start(); input.value = show(first); go(first); say(first);
  const mine = () => { typing = false; };
  scale.addEventListener('scroll', () => { if (!typing) { const v = r.min + Math.round(scale.scrollLeft / PX) * r.step; input.value = show(v); say(v); } });
  for (const e of ['pointerdown', 'wheel', 'touchstart']) scale.addEventListener(e, mine, { passive: true });
  input.addEventListener('input', () => { typing = true; const v = Number(input.value.replace(/,/g, '')); if (v) { go(v); say(v); } });
  input.addEventListener('keydown', e => {
    const by = { ArrowUp: 1, ArrowDown: -1 }[e.key]; if (!by) return;
    e.preventDefault(); typing = true; const v = L.clamp((Number(input.value.replace(/,/g, '')) || r.min) + by * r.step, r.min, r.max); input.value = show(v); go(v); say(v);
  });
  let hold = null;
  scale.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse') { hold = { x: e.clientX, at: scale.scrollLeft }; scale.setPointerCapture(e.pointerId); } });
  scale.addEventListener('pointermove', e => { if (hold) scale.scrollLeft = hold.at - (e.clientX - hold.x); });
  for (const e of ['pointerup', 'pointercancel']) scale.addEventListener(e, () => { hold = null; });
  if (matchMedia('(pointer: fine)').matches) { input.focus(); input.select(); }
}
function openFood(id, name = '') {
  const f = S.data.foods[id], one = f ? f.portion : 1, val = v => esc(trim(v, 1).replace(/,/g, ''));
  box(`<form data-form="food" data-id="${id || ''}" novalidate autocomplete="off"><h2 id="dlg-title">${f ? 'Change this food' : 'New food'}</h2><p class="hint">Use the numbers on the packet if there is one. A rough guess is fine.</p>
    ${field('Food', `<input name="name" maxlength="40" value="${esc(f?.name || name)}">`)}
    <div class="two">${field('Usual portion', `<input name="portion" inputmode="decimal" value="${val(one)}">`)}${field('Measured in', `<select name="unit">${[['', 'pieces'], ['g', 'grams'], ['cup', 'cups'], ['tsp', 'teaspoons'], ['plate', 'plates'], ['glass', 'glasses']].map(([v, n]) => `<option value="${v}" ${v === (f?.unit ?? '') ? 'selected' : ''}>${n}</option>`).join('')}</select>`)}
      ${field('Calories in that portion', `<input name="kcal" inputmode="decimal" value="${f ? val(f.kcal * one) : ''}">`)}${field('Protein in it, g (optional)', `<input name="protein" inputmode="decimal" value="${f ? val(f.protein * one) : ''}">`)}</div>
    <p class="error" role="alert"></p><div class="actions"><button class="primary">${f ? 'Save' : 'Add'}</button><button type="button" data-act="close">Cancel</button></div></form>`);
  $(`#dlg [name=${name || f ? 'kcal' : 'name'}]`).focus();
}

function weekText(w) {
  const n = (v, d, u) => v === null ? 'not added' : `${num(v, d)} ${u}`;
  return [`Check-in, ${nice(w.start)} to ${nice(w.end)}`, `Average weight: ${n(w.weight, 1, 'kg')}${w.weight && w.before ? ` (week before ${num(w.before, 1)} kg)` : ''}`, `Waist: ${w.waist ? `${trim(w.waist, 2)} in` : 'not added'}`,
    `Workouts: ${w.sessions}`, `Average steps: ${n(w.steps, 0, '').trim()}`, `Average sleep: ${n(w.sleep, 1, 'h')}`, `Food: ${n(w.kcal, 0, 'kcal')}, ${n(w.protein, 0, 'g protein')} (${plural(w.fed, 'day')} logged)`,
    `Hardest food moment: ${w.notes.length ? w.notes.map(x => `${nice(x.date, { weekday: 'short' })}: ${x.text}`).join('; ') : 'none written'}`].join('\n');
}
function openWeek(start = L.weekStart(S.date)) {
  const d = S.data, s = d.settings, w = L.week(d, start, today()), ch = w.weight && w.before ? w.weight - w.before : null, t = L.targets(d, start);
  const cell = (label, value, hint, ok) => `<div class="${ok ? 'ok' : ''}"><small>${label}</small><b>${value ?? '–'}</b><small>${hint}</small></div>`;
  const names = new Map(Object.values(d.plan.workouts).flat().filter(x => x.unit === 'kg').map(x => [x.id, x.name]));
  const lifts = [...names].map(([id, name]) => {
    const tops = Object.keys(d.days).filter(k => k <= w.end).sort().map(k => d.days[k].workout?.sets?.[id]).filter(x => x?.length).map(x => Math.max(...x.map(y => y.kg)));
    return tops.length && `<tr><th scope="row">${esc(name)}</th><td>${trim(tops[0], 1)} kg</td><td>${trim(tops[tops.length - 1], 1)} kg</td></tr>`;
  }).filter(Boolean).join('');
  box(`<div class="week"><div class="weekhead"><button type="button" class="step" data-act="goweek" data-id="${L.addDays(start, -7)}" aria-label="Week before">‹</button><h2 id="dlg-title">${nice(w.start)} to ${nice(w.end)}</h2><button type="button" class="step" data-act="goweek" data-id="${L.addDays(start, 7)}" aria-label="Week after" ${L.addDays(start, 7) > today() ? 'disabled' : ''}>›</button></div>
    <div class="cells">${cell('Average weight', w.weight && `${num(w.weight, 1)} kg`, ch === null ? 'Needs two weeks' : `${num(Math.abs(ch), 1)} kg ${ch <= 0 ? 'down' : 'up'}`, ch !== null && ch < 0)}${cell('Workouts', w.sessions, `Goal ${s.sessions}`, w.sessions >= s.sessions)}${cell('Steps a day', w.steps && num(w.steps), `Goal ${num(s.steps)}`, w.steps >= s.steps)}${cell('Sleep', w.sleep && `${num(w.sleep, 1)} h`, `Goal ${s.sleep} h`, w.sleep >= s.sleep)}${cell('Calories a day', w.kcal && num(w.kcal), `Target ${num(t.kcal)}`, w.kcal && Math.abs(w.kcal - t.kcal) <= 200)}${cell('Protein a day', w.protein && `${num(w.protein)} g`, `Target ${num(t.protein)} g`, w.protein >= t.protein * 0.9)}</div>
    ${w.notes.length ? `<ul class="notes">${w.notes.map(x => `<li><small>${nice(x.date, { weekday: 'long' })}</small>${esc(x.text)}</li>`).join('')}</ul>` : ''}
    ${lifts ? `<table><thead><tr><th scope="col">Lift</th><th scope="col">First</th><th scope="col">Now</th></tr></thead><tbody>${lifts}</tbody></table>` : ''}
    <div class="actions"><button type="button" class="primary" data-act="copyweek" data-id="${start}">Copy for check-in</button><button type="button" data-act="close">Close</button></div></div>`);
}
function openMore() {
  const s = S.data.settings, p = S.data.plan.periods?.[0], f = (label, name, value, type = 'text') => `<label class="field"><span>${label}</span><input name="${name}" type="${type}" ${type === 'text' ? 'inputmode="decimal"' : ''} value="${esc(value ?? '')}"></label>`;
  box(`<form data-form="more" novalidate autocomplete="off"><h2 id="dlg-title">Settings</h2>
    <div class="two">${f('Goal weight, kg', 'goal', s.goal)}${f('Goal date', 'goalDate', s.goalDate, 'date')}${f('Steps a day', 'steps', s.steps)}${f('Workouts a week', 'sessions', s.sessions)}${p ? f(`${esc(p.name)} starts`, 'from', p.from, 'date') + f(`${esc(p.name)} ends`, 'to', p.to, 'date') : ''}</div>
    ${S.data.plan.hold ? `<label class="switch"><input type="checkbox" name="cleared" ${s.cleared ? 'checked' : ''}><span>The doctor has cleared me to lift heavier</span></label>` : ''}
    <p class="error" role="alert"></p><div class="actions"><button class="primary">Save</button><button type="button" data-act="copyfile">Save a copy</button><button type="button" data-act="restore">Restore a copy</button><button type="button" data-act="close">Close</button></div><input type="file" id="file" accept=".json,application/json" hidden></form>`);
}

/* ---------- gym mode ---------- */
const gymPlan = () => S.data.plan.workouts[day().workout.id];
const gymSets = ex => day().workout.sets?.[ex.id] || [];
function gymLoad(i) {
  const ex = gymPlan()[i], sets = gymSets(ex), s = L.suggest(S.data, ex, S.date), last = sets[sets.length - 1];
  Object.assign(S.gym, { i, kg: last?.kg ?? s.kg, reps: last?.reps ?? s.reps });
}
function openGym() {
  const id = S.other || L.nextWorkout(S.data, S.date); S.other = null;
  if (!day().workout) changeDay(x => { x.workout = { id, sets: {}, done: false }; });
  S.gym = { i: 0, kg: 0, reps: 0, rest: null };
  const at = gymPlan().findIndex(ex => gymSets(ex).length < ex.sets); gymLoad(Math.max(0, at));
  drawGym('in'); if (!$('#gym').open) $('#gym').showModal();
}
function drawGym(move = '') {
  const g = S.gym, list = gymPlan(), ex = list[g.i], sets = gymSets(ex), s = L.suggest(S.data, ex, S.date), full = sets.length >= ex.sets, lastOne = g.i === list.length - 1, held = S.data.plan.hold && !S.data.settings.cleared;
  const dial = (k, v, label) => `<div class="dial"><button type="button" data-act="nudge" data-id="${k}:-1" aria-label="Less ${label}">−</button><div><b>${v}</b><small>${label}</small></div><button type="button" data-act="nudge" data-id="${k}:1" aria-label="More ${label}">+</button></div>`;
  $('#gym').innerHTML = `<div class="gymtop"><div class="bar">${list.map((x, i) => `<button type="button" data-act="goex" data-id="${i}" aria-label="${esc(x.name)}" aria-current="${i === g.i}"><i style="transform:scaleX(${Math.min(1, gymSets(x).length / x.sets)})"></i></button>`).join('')}</div><button type="button" class="quiet" data-act="gymclose">Close</button></div>
    <div class="ex ${move}"><p class="count">Session ${day().workout.id}, ${g.i + 1} of ${list.length}</p><h2 id="gym-title">${esc(ex.name)}</h2>
      <p class="aim">${scheme(ex)}${s.last ? `. Last time ${esc(setsText(ex, s.last.sets))}` : ''}${s.up ? ` <span class="lit">Add ${trim(ex.step, 1)} kg today</span>` : ''}</p>
      <div class="sets">${Array.from({ length: Math.max(ex.sets, sets.length) }, (_, i) => sets[i] ? `<button type="button" class="in${S.pop === 'set' && i === sets.length - 1 ? ' pop' : ''}" data-act="unset" data-id="${i}" title="Remove this set" aria-label="Set ${i + 1}, ${esc(setText(ex, sets[i]))}. Remove"><b>${sets[i].reps}</b></button>` : `<span class="${i === sets.length ? 'next' : ''}">${i + 1}</span>`).join('')}</div>
      <div class="dials">${ex.unit === 'kg' ? dial('kg', trim(g.kg, 1), 'kg') : ''}${dial('reps', g.reps, ex.unit === 'sec' ? 'seconds' : 'reps')}</div></div>
    <div class="gymfoot"><div id="rest" ${g.rest ? '' : 'hidden'}><svg viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="19"/><circle class="arc" cx="22" cy="22" r="19" pathLength="1" stroke-dasharray="1 1"/></svg><span><small>Rest</small><b></b></span><button type="button" class="link" data-act="skip">Skip</button></div>
      ${held ? `<p class="hold">${esc(S.data.plan.hold)}</p>` : ''}
      <div class="gobtns">${g.i ? '<button type="button" class="arrow" data-act="goex" data-id="' + (g.i - 1) + '" aria-label="Exercise before">‹</button>' : ''}${full ? `<button type="button" class="primary" data-act="${lastOne ? 'finish' : 'goex'}" data-id="${g.i + 1}">${lastOne ? 'Finish session' : `Next: ${esc(list[g.i + 1].name)}`}</button>` : `<button type="button" class="primary" data-act="set">Set ${sets.length + 1} done</button>${lastOne ? '<button type="button" data-act="finish">Finish</button>' : `<button type="button" class="arrow" data-act="goex" data-id="${g.i + 1}" aria-label="Next exercise">›</button>`}`}</div></div>`;
  S.pop = null; restTick();
}
let restTimer;
function restTick() {
  clearTimeout(restTimer);
  const g = S.gym, el = $('#rest'); if (!g?.rest || !el) return;
  const left = (g.rest.end - Date.now()) / 1000;
  if (left <= 0) { g.rest = null; el.hidden = true; navigator.vibrate?.([120, 80, 120]); return toast('Rest is over. Next set.'); }
  const n = Math.ceil(left); $('b', el).textContent = `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
  $('.arc', el).style.strokeDashoffset = 1 - left / g.rest.of;
  restTimer = setTimeout(restTick, 200);
}
const goEx = i => { const dir = i > S.gym.i ? 'in' : 'back'; gymLoad(i); drawGym(dir); };

/* ---------- actions ---------- */
// A day put back by Undo counts as edited now, so an older copy on another device does not win.
const stamp = (to, from) => { for (const k of new Set([...Object.keys(to.days), ...Object.keys(from.days)])) if (JSON.stringify(to.days[k]) !== JSON.stringify(from.days[k])) (to.days[k] ||= {}).edited = Date.now(); for (const k of Object.keys(to.foods)) if (JSON.stringify(to.foods[k]) !== JSON.stringify(from.foods[k])) to.foods[k].edited = Date.now(); if (!L.same({ ...to, days: {}, foods: {} }, { ...from, days: {}, foods: {} })) to.settings.edited = to.plan.edited = Date.now(); return to; };
const ACTS = {
  pick: id => { S.date = id; render(); },
  shift: id => { const k = L.addDays(S.date, +id); S.date = k > today() ? today() : k; render(); },
  tab: id => { document.body.dataset.tab = id; $$('.tabs button').forEach(b => b.setAttribute('aria-current', b.dataset.id === id)); scrollTo(0, 0); if (id === 'home') drawPath(); },
  // Takes back this page's last change only. Anything that arrived from another device since then stays.
  undo: () => { const u = S.undo; S.undo = null; if (u) change(d => stamp(L.join(d, L.merge(L.items(u.after), L.items(d), L.items(u.before))), d), { undo: false }); toast('Taken back.'); },
  ...SYNC_ACTS,
  close, log: openLog, week: () => openWeek(), goweek: openWeek, more: openMore,
  clear: id => { close(); ruler(id).set(null); },
  ate: id => { const f = S.data.foods[id]; $('#find').value = ''; setFood(id, (day().foods?.[id] || 0) + f.portion); },
  plus: id => setFood(id, day().foods[id] + S.data.foods[id].step),
  less: id => setFood(id, day().foods[id] - S.data.foods[id].step),
  allfoods: () => { S.all = !S.all; drawPick(); },
  newfood: () => openFood('', $('#find').value.trim()),
  editfood: id => openFood(id),
  other: () => { const n = Object.keys(S.data.plan.workouts); S.other = n[(n.indexOf(L.nextWorkout(S.data, S.date)) + 1) % n.length]; openGym(); },
  gym: openGym,
  gymclose: () => $('#gym').close(),
  goex: id => goEx(+id),
  nudge: id => {
    const [k, by] = id.split(':'), ex = gymPlan()[S.gym.i], step = k === 'kg' ? ex.step : ex.unit === 'sec' ? 5 : 1;
    S.gym[k] = L.clamp(S.gym[k] + by * step, k === 'kg' ? 0 : 1, 500); drawGym(); $(`[data-id="${id}"]`, $('#gym')).focus();
  },
  set: () => {
    const g = S.gym, ex = gymPlan()[g.i]; S.pop = 'set';
    const pop = S.pop; changeDay(x => { const w = x.workout; ((w.sets ||= {})[ex.id] ||= []).push(ex.unit === 'kg' ? { kg: g.kg, reps: g.reps } : { reps: g.reps }); }); S.pop = pop;
    const end = gymSets(ex).length >= ex.sets && g.i === gymPlan().length - 1; g.rest = end ? null : { end: Date.now() + ex.rest * 1000, of: ex.rest };
    drawGym(); $('#gym .primary').focus();
  },
  unset: id => { const ex = gymPlan()[S.gym.i]; changeDay(x => { x.workout.sets[ex.id].splice(+id, 1); }); drawGym(); },
  skip: () => { S.gym.rest = null; $('#rest').hidden = true; },
  finish: () => {
    const any = Object.values(day().workout.sets || {}).some(x => x.length);
    if (!any) return toast('Add at least one set first.', { bad: true });
    S.gym.rest = null; S.pop = 'session'; changeDay(x => { x.workout.done = true; }); $('#gym').close();
    const n = L.sessions(S.data, L.weekStart(S.date), L.addDays(L.weekStart(S.date), 6)).length; toast(`Session done. ${plural(n, 'workout')} this week.`);
  },
  copyweek: async id => { try { await navigator.clipboard.writeText(weekText(L.week(S.data, id, today()))); toast('Copied. Paste it to your coach.'); } catch { toast('Could not copy.', { bad: true }); } },
  copyfile: () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(S.data, null, 1)], { type: 'application/json' })); a.download = `fitness-${today()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); },
  restore: () => $('#file').click(),
};
const wrong = text => { throw new Error(text); };
const FORMS = {
  ...SYNC_FORMS,
  log: f => {
    const r = ruler(f.dataset.id), v = Number(f.elements.value.value.replace(/,/g, ''));
    if (!f.elements.value.value.trim() || !Number.isFinite(v) || v < r.min || v > r.max) wrong(`Enter a number from ${num(r.min)} to ${num(r.max)}.`);
    close(); r.set(v);
  },
  food: f => {
    const v = n => f.elements[n].value.trim(), n = k => Number(v(k).replace(/,/g, '')), name = v('name'), unit = v('unit'), portion = n('portion'), kcal = n('kcal'), protein = n('protein');
    if (!name) wrong('Write the name of the food.');
    if (!(portion > 0 && portion <= 2000)) wrong('Enter the usual portion, for example 1 or 150.');
    if (!v('kcal') || !(kcal >= 0 && kcal < 6000)) wrong('Enter the calories, for example 300.');
    if (!(protein >= 0 && protein < 400)) wrong('Check the protein.');
    const old = f.dataset.id, id = old || `f${Date.now().toString(36)}`, had = S.data.foods[old];
    if (Object.entries(S.data.foods).some(([k, x]) => k !== old && x.name.toLowerCase() === name.toLowerCase())) wrong('That food is already in the list.');
    close(); $('#find').value = '';
    change(d => {
      d.foods[id] = { name, unit, portion, step: had && had.unit === unit ? had.step : unit === 'g' ? 25 : unit === 'cup' || unit === 'plate' ? 0.5 : 1, kcal: kcal / portion, protein: protein / portion, order: had?.order ?? -1, edited: Date.now() };
      if (!had) { const x = d.days[S.date] ||= {}; (x.foods ||= {})[id] = portion; x.edited = Date.now(); }
    });
  },
  more: f => {
    const v = n => f.elements[n]?.value, s = S.data.settings, goal = Number(v('goal')), steps = Number(v('steps').replace(/,/g, '')), sessions = Number(v('sessions'));
    if (!(goal >= 40 && (!s.start || goal < s.start))) wrong('The goal weight must be lower than the starting weight.');
    if (!v('goalDate') || v('goalDate') <= (s.startDate || today())) wrong('The goal date must be later than the start.');
    if (!(steps > 0) || !(sessions >= 1 && sessions <= 7)) wrong('Check the steps and the workouts a week.');
    if (v('from') && v('to') < v('from')) wrong('Ramadan must end after it starts.');
    close(); change(d => { d.settings.edited = Date.now(); Object.assign(d.settings, { goal, goalDate: v('goalDate'), steps, sessions: Math.round(sessions) }); if (d.settings.okay <= goal) d.settings.okay = null; if (f.elements.cleared) d.settings.cleared = f.elements.cleared.checked; if (v('from')) d.plan.edited = Date.now(), Object.assign(d.plan.periods[0], { from: v('from'), to: v('to') }); });
    toast('Saved.');
  },
};
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (b && !b.disabled) return ACTS[b.dataset.act](b.dataset.id);
  if (e.target.id === 'dlg') close();
});
$('#find').addEventListener('input', drawPick);
$('#find').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.value.trim()) $('#pick button')?.click(); });
document.addEventListener('submit', async e => { e.preventDefault(); $('.error', e.target).textContent = ''; try { await FORMS[e.target.dataset.form](e.target); } catch (x) { $('.error', e.target).textContent = x.message; } });
document.addEventListener('change', async e => {
  if (e.target.id === 'note') { const v = e.target.value.trim(); if (v !== (day().note || '')) changeDay(x => { if (v) x.note = v; else delete x.note; }); }
  if (e.target.id === 'file' && e.target.files[0]) {
    try { const d = L.validate(JSON.parse(await e.target.files[0].text())); close(); change(now => stamp({ ...d, rev: now.rev }, now), { reason: 'import' }); toast('Restored. Undo takes it back.'); }
    catch { $('#dlg .error').textContent = 'That file is not a fitness copy.'; }
  }
});
$('#gym').addEventListener('close', () => { clearTimeout(restTimer); render(); });
let touch = null;
$('#gym').addEventListener('touchstart', e => { touch = e.touches[0].clientX; }, { passive: true });
$('#gym').addEventListener('touchend', e => { const dx = e.changedTouches[0].clientX - touch, i = S.gym.i - Math.sign(dx); if (Math.abs(dx) > 70 && gymPlan()[i]) goEx(i); });
$('#path').addEventListener('pointermove', scrub); $('#path').addEventListener('pointerdown', scrub); $('#path').addEventListener('pointerleave', () => scrub());
new ResizeObserver(([e]) => { if (S.data && e.contentRect.width && (Math.abs(e.contentRect.width - G.w) > 1 || Math.abs(e.contentRect.height - G.h) > 1)) drawPath(); }).observe($('#path'));
addEventListener('focus', async () => {
  if (!S.data || S.saving || S.merging || Sync.busy || $('dialog[open]') || document.activeElement?.id === 'note') return;
  const was = S.data; try { await load(); if (S.data.rev !== was.rev) { S.undo = null; render(); } else S.data = was; } catch { S.data = was; }
});
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.data && S.seen !== today()) { if (S.date === S.seen) S.date = today(); S.seen = today(); render(); } });

(async () => {
  try { await load(); } catch (e) { return toast(e.message, { bad: true }); }
  S.date = S.seen = today(); ACTS.tab('home'); render();
  requestAnimationFrame(() => document.body.classList.add('ready'));
  startSync();
  if (!LOCAL && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
})();
