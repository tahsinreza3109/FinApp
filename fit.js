'use strict';
/* The fitness page: drawing and logging. The rules are in fit-logic.js. */
const $ = (q, el = document) => el.querySelector(q), $$ = (q, el = document) => [...el.querySelectorAll(q)];
const LOCAL = location.hostname === '127.0.0.1' || location.port === '8737', KEY = 'fit.data';
const CALM = matchMedia('(prefers-reduced-motion: reduce)');
const S = { data: null, date: '', all: false, pop: null, range: 'all', ring: 'kcal', lift: null, undo: null, queue: Promise.resolve(), ball: null, rest: 0, now: null };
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
  $('#strip').innerHTML = `<button type="button" class="step" data-act="shift" data-id="-7" aria-label="Week before">${icon('left')}</button>` + Array.from({ length: 7 }, (_, i) => {
    const k = L.addDays(start, i), f = L.fill(S.data, k);
    return `<button type="button" class="dot${k === t ? ' today' : ''}" data-act="pick" data-id="${k}" ${k > t ? 'disabled' : ''} aria-pressed="${k === S.date}" aria-label="${nice(k, { weekday: 'long', day: 'numeric', month: 'long' })}, ${Math.round(f * 100)}% done">
      <small>${nice(k, { weekday: 'short' }).slice(0, 2)}</small><svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15"/><circle class="arc" cx="18" cy="18" r="15" stroke-dasharray="${C * f} ${C}" ${f ? '' : 'hidden'}/></svg><b>${Number(k.slice(8))}</b></button>`;
  }).join('') + `<button type="button" class="step" data-act="shift" data-id="7" aria-label="Week after" ${L.addDays(start, 7) > t ? 'disabled' : ''}>${icon('right')}</button>`;
}

/* ---------- weight path ---------- */
const G = {};
function geometry() {
  const s = S.data.settings, box = $('#path').getBoundingClientRect(), w = Math.max(240, box.width), h = Math.max(120, box.height), t = S.date;
  // "To goal" shows the whole way. "Month" shows the last four weeks and one week ahead.
  const from = S.range === 'month' ? [L.addDays(t, -27), s.startDate].sort()[1] : s.startDate, to = S.range === 'month' ? [L.addDays(from, 34), s.goalDate].sort()[0] : s.goalDate;
  const all = [...L.weights(S.data, from, t).map(x => x.kg), L.target(S.data, from), L.target(S.data, to), L.current(S.data, t).kg], pad = S.range === 'month' ? 0.4 : 0.8, top = Math.max(...all) + pad, low = Math.min(...all) - pad;
  const m = { l: 18, r: 40, t: 18, b: 26 }, span = Math.max(1, L.diff(from, to));
  Object.assign(G, { w, h, from, to, span, x: date => m.l + (w - m.l - m.r) * L.clamp(L.diff(from, date) / span, 0, 1), y: kg => m.t + (h - m.t - m.b) * (top - kg) / (top - low),
    date: px => L.addDays(from, Math.round(L.clamp((px - m.l) / (w - m.l - m.r), 0, 1) * span)), base: h - m.b });
}
function drawPath() {
  const s = S.data.settings, ready = s.start && s.goal && s.goalDate && s.startDate;
  $('#hero').classList.toggle('empty', !ready);
  if (!ready) { $('#kg').textContent = '0.0'; $('#kg-note').textContent = 'Nothing here yet. Press Connect to bring in your plan.'; $('#kg-add').hidden = true; return; }
  geometry();
  const { w, h, x, y, from, to } = G, near = S.range === 'month', okay = s.okay || s.goal, at = (k, goal) => [x(k), y(L.target(S.data, k, goal))], A = at(from), B = at(to), C = at(to, okay), A2 = at(from, okay);
  let marks = '', k = near ? from : s.startDate.slice(0, 8) + '01';
  while (k <= to) {
    if (k >= from && (near || w > 420 || Number(k.slice(5, 7)) % 2 === 0)) marks += `<line class="rule" x1="${x(k)}" x2="${x(k)}" y1="6" y2="${G.base}"/><text x="${x(k)}" y="${h - 6}" text-anchor="middle">${nice(k, near ? { day: 'numeric', month: 'short' } : { month: 'short' })}</text>`;
    k = near ? L.addDays(k, 7) : L.addDays(k, 32).slice(0, 8) + '01';
  }
  const bands = (S.data.plan.periods || []).filter(p => p.to >= from && p.from <= to).map(p => `<rect class="period" x="${x(p.from)}" y="${G.base}" width="${x(p.to) - x(p.from)}" height="3" rx="1.5"><title>${esc(p.name)}</title></rect>`).join('');
  const logged = L.weights(S.data, from, S.date), line = [...(from === s.startDate ? [[x(from), y(s.start)]] : []), ...logged.map(p => [x(p.date), y(L.average(S.data, p.date))])], last = line[line.length - 1];
  const svg = $('#path'); svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  svg.innerHTML = `<defs><linearGradient id="under" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#45e69c" stop-opacity=".34"/><stop offset="1" stop-color="#45e69c" stop-opacity="0"/></linearGradient></defs>
    ${marks}<polygon class="band" points="${A2} ${C} ${B} ${A}"/>${bands}
    <line class="course" x1="${A[0]}" y1="${A[1]}" x2="${B[0]}" y2="${B[1]}"/>
    <text class="end" x="${B[0] + 8}" y="${B[1] + 5}">${trim(L.target(S.data, to), 1)}</text>${!near && s.okay ? `<text class="end dim" x="${C[0] + 8}" y="${C[1] + 5}">${num(s.okay)}</text>` : ''}
    ${line.length > 1 ? `<polygon fill="url(#under)" points="${line[0][0]},${G.base} ${line.join(' ')} ${last[0]},${G.base}"/>` : ''}
    ${logged.map(p => `<circle class="read" cx="${x(p.date)}" cy="${y(p.kg)}" r="${near ? 2.6 : 1.7}"/>`).join('')}
    ${line.length > 1 ? `<polyline class="real" points="${line.join(' ')}"/>` : ''}
    <g id="scrub" hidden><line y1="6" y2="${G.base}"/><circle r="4"/></g>
    <g id="ball"><circle class="halo" r="17"/><circle class="rim" r="8"/><circle r="4.5"/></g>`;
  const c = L.current(S.data, S.date), pace = L.pace(S.data, S.date), left = L.diff(S.date, s.goalDate), down = s.start - c.kg;
  moveBall(S.date, c.kg);
  $('#kg-note').textContent = c.kind === 'start' ? 'Your starting weight' : `${c.kind === 'average' ? '7-day average' : `Last weighed ${nice(c.date)}`}${Math.abs(down) >= 0.05 ? `, ${num(Math.abs(down), 1)} kg ${down > 0 ? 'down' : 'up'}` : ''}`;
  $('#kg-add').hidden = false; $('#kg-add').innerHTML = day().weight ? `${icon('check')}${num(day().weight, 1)} kg` : `${icon('plus')}Add`;
  $('#kg-add').setAttribute('aria-label', day().weight ? `${dayName()}: ${num(day().weight, 1)} kg. Change` : 'Add weight');
  $('#kg-add').classList.toggle('done', !!day().weight);
  $('#goal').innerHTML = `<strong>${num(s.goal)} kg by ${nice(s.goalDate)}</strong><span>${plural(Math.max(0, left), 'day')} left, ${num(Math.max(0, c.kg - s.goal), 1)} kg to go${pace ? `. At this pace: ${num(pace.atGoal, 0)} kg` : ''}</span>${L.stalled(S.data, S.date) ? '<span class="lit">No drop for 3 weeks. Cut the dinner rice to 100 g.</span>' : ''}`;
}
/* The point glides to where you are, and the big number counts with it. */
let roll;
function moveBall(date, kg) {
  const from = S.ball && S.ball.range === S.range ? S.ball : { date: G.from, kg: S.ball ? kg : S.data.settings.start, fresh: true }, a = [G.x(from.date), G.y(from.kg)], b = [G.x(date), G.y(kg)];
  const put = (x, y, v) => { $('#ball')?.setAttribute('transform', `translate(${x} ${y})`); $('#kg').textContent = num(v, 1); };
  const moved = from.fresh || from.date !== date || from.kg !== kg;
  S.ball = { date, kg, range: S.range };
  cancelAnimationFrame(roll);
  if (CALM.matches || !moved) return put(b[0], b[1], kg);
  let t0; put(a[0], a[1], from.kg);
  roll = requestAnimationFrame(function step(t) {
    t0 ??= t; const e = 1 - (1 - Math.min(1, (t - t0) / 900)) ** 4;
    put(a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e, from.kg + (kg - from.kg) * e);
    if (e < 1) roll = requestAnimationFrame(step);
  });
}
function scrub(e) {
  const g = $('#scrub'), tip = $('#tip'); if (!g || !G.w) return;
  if (!e) { g.setAttribute('hidden', ''); tip.hidden = true; return; }
  const box = $('#path').getBoundingClientRect(), date = G.date((e.clientX - box.left) * G.w / box.width), goal = L.target(S.data, date), x = G.x(date), y = G.y(goal), me = date <= today() && L.average(S.data, date);
  g.removeAttribute('hidden'); $('line', g).setAttribute('x1', x); $('line', g).setAttribute('x2', x); $('circle', g).setAttribute('cx', x); $('circle', g).setAttribute('cy', y);
  const p = L.period(S.data, date);
  tip.hidden = false; tip.innerHTML = `<b>${nice(date, { weekday: 'short', day: 'numeric', month: 'short' })}</b><span>Target ${num(goal, 1)} kg</span>${me ? `<span class="lit">You ${num(me, 1)} kg</span>` : ''}${p ? `<span>${esc(p.name)}</span>` : ''}`;
  tip.style.left = `${L.clamp(x * box.width / G.w, 66, box.width - 66)}px`; tip.style.top = `${Math.max(tip.offsetHeight - 10, y * box.height / G.h - 14)}px`;
}

/* ---------- rings: the day so far ---------- */
const RINGS = [['kcal', 'Calories', 'flame', '#45e69c', 88], ['protein', 'Protein', 'bolt', '#1fa76c', 70], ['steps', 'Steps', 'route', '#c9f7df', 52]];
function drawRings() {
  const f = L.food(S.data, S.date), t = L.targets(S.data, S.date), steps = day().steps || 0, goal = S.data.settings.steps;
  const V = { kcal: [f.kcal, t.kcal, 'kcal'], protein: [f.protein, t.protein, 'g'], steps: [steps, goal, 'steps'] }, g = $('#rings svg g');
  if (!g.childElementCount) g.innerHTML = RINGS.map(([id, , , c, r]) => `<circle class="track" stroke="${c}" r="${r}" cx="100" cy="100"/><circle stroke="${c}" r="${r}" cx="100" cy="100" stroke-dasharray="0 999" data-act="ring" data-id="${id}"/>`).join('');
  for (const [id, , , , r] of RINGS) {
    const el = $(`[data-id=${id}]`, g), part = L.clamp(V[id][0] / (V[id][1] || 1), 0, 1), C = 2 * Math.PI * r;
    el.setAttribute('class', S.ring === id ? 'on' : 'off'); el.style.strokeOpacity = part ? 1 : 0;
    requestAnimationFrame(() => requestAnimationFrame(() => { el.style.strokeDasharray = `${C * part} ${C}`; }));
  }
  const [v, of, unit] = V[S.ring], left = Math.round(of) - Math.round(v);
  $('#ring-mid').innerHTML = `<b>${num(Math.abs(left))}</b><small>${unit} ${left >= 0 ? 'left' : 'over'}</small>`;
  $('#legend').innerHTML = RINGS.map(([id, name, ic, c]) => `<button type="button" data-act="ring" data-id="${id}" aria-pressed="${S.ring === id}"><span class="tag" style="color:${c}">${icon(ic)}</span><small>${name}</small><span><b>${num(V[id][0])}</b> <small>of ${num(V[id][1])}${id === 'protein' ? ' g' : ''}</small></span></button>`).join('');
}

/* ---------- food ---------- */
// The picture for a food comes from its name, so foods added later get one too.
const FOODS = [[/egg/, 'egg'], [/burger|sandwich/, 'burger'], [/singara|samosa|pizza|fried/, 'wedge'], [/roti|paratha|bread|naan/, 'bread'], [/biscuit|sweet|cake|cookie|chocolate/, 'cookie'], [/coffee|tea\b/, 'mug'], [/yogurt|curd/, 'tub'], [/milk|drink|juice|water|shake/, 'glass'], [/oil|ghee|butter/, 'drop'], [/vegetable|salad|spinach/, 'leaf'], [/fruit|apple|banana|guava|mango|orange|date\b/, 'fruit'], [/chicken|fish|beef|mutton|meat|plate/, 'cloche'], [/rice|dal|chickpea|biryani|khichuri|nut|potato|soup|noodle/, 'bowl']];
const foodIcon = f => icon(FOODS.find(([re]) => re.test(f.name.toLowerCase()))?.[1] || { cup: 'bowl', glass: 'glass', tsp: 'drop' }[f.unit] || 'plate');
const MANY = { cup: 'cups', plate: 'plates', glass: 'glasses' };
const amount = (q, unit) => `${trim(q, 2)} ${(q > 1 && MANY[unit]) || unit}`.trim();
function drawFood() {
  const d = S.data, f = L.food(d, S.date), t = L.targets(d, S.date), p = L.period(d, S.date), list = L.eaten(d, S.date);
  $('#food-title').innerHTML = `${icon('bowl')}${p ? `Food, ${esc(p.name)}` : 'Food'}`;
  $('#kcal').innerHTML = `<b>${num(f.kcal)}</b> of ${num(t.kcal)} kcal`;
  // One piece for each food, as wide as its calories.
  const full = Math.max(t.kcal, f.kcal) || 1;
  $('#stack').innerHTML = list.map(x => `<i class="${S.pop === x.id ? 'pop' : ''}" data-food="${x.id}" style="width:${x.total / full * 100}%" title="${esc(x.name)}: ${num(x.total)} kcal"></i>`).join('');
  drawPick();
  $('#eaten').innerHTML = list.map(x => `<li class="${S.pop === x.id ? 'pop' : ''}" data-food="${x.id}"><span class="tag">${foodIcon(x)}</span><span class="name"><b>${esc(x.name.split(',')[0])}</b><small>${num(x.total)} kcal, ${num(x.grams)} g protein</small></span>
    <button type="button" class="round" data-act="less" data-id="${x.id}" aria-label="Less ${esc(x.name)}">${icon('minus')}</button><button type="button" class="qty" data-act="log" data-id="food:${x.id}" aria-label="Change the amount of ${esc(x.name)}">${esc(amount(x.q, x.unit))}</button><button type="button" class="round" data-act="plus" data-id="${x.id}" aria-label="More ${esc(x.name)}">${icon('plus')}</button></li>`).join('')
    + (!list.length && t.kcal ? '<li class="first">Tap a food to add it.</li>' : '')
    + (f.kcal > t.kcal + 300 ? '<li class="calm">Over for the day. The next meal is a normal one.</li>' : '');
  $('#guide dl').innerHTML = L.mealsFor(d, S.date).map(m => `<dt>${esc(m.name)}</dt><dd>${m.options[0].items.map(i => esc(i.join(' ').replace('Plenty ', 'plenty of '))).join(', ')}<small>${num(m.options[0].kcal)} kcal</small></dd>`).join('');
}
// Tap a food to add its usual portion. Typing narrows the list, and a name that is not there can be added.
function drawPick() {
  const q = $('#find').value.trim().toLowerCase(), all = L.usual(S.data, S.date), hit = q ? all.filter(x => x.name.toLowerCase().includes(q)) : S.all ? all : all.slice(0, 8);
  $('#pick').innerHTML = hit.map(x => `<button type="button" data-act="ate" data-id="${x.id}" title="Add ${esc(x.name)}">${foodIcon(x)}<span>${esc(x.name.split(',')[0])}</span><small>${esc(amount(x.portion, x.unit) || 1)}</small>${day().foods?.[x.id] ? `<em>${icon('check')}</em>` : ''}</button>`).join('')
    + (q && !all.some(x => x.name.toLowerCase() === q) ? `<button type="button" class="new primary" data-act="newfood">${icon('plus')}Add "${esc($('#find').value.trim())}"</button>` : '')
    + (!q && all.length > 8 ? `<button type="button" class="link" data-act="allfoods">${S.all ? 'Show fewer' : `All ${all.length} foods`}</button>` : '');
}
const setFood = (id, q) => { S.pop = id; changeDay(x => { x.foods ||= {}; if (q > 0) x.foods[id] = Math.round(q * 100) / 100; else delete x.foods[id]; }); };

/* ---------- training ---------- */
const scheme = ex => `${ex.sets} x ${ex.lo === ex.hi ? ex.hi : `${ex.lo}-${ex.hi}`}${ex.unit === 'sec' ? ' sec' : ''}`;
// Each exercise keeps one number a day: the most weight, or the most reps or seconds where there is no weight.
const liftKey = ex => ex.unit === 'kg' ? 'kg' : 'reps', liftUnit = ex => ex.unit === 'kg' ? 'kg' : ex.unit === 'sec' ? 'sec' : 'reps';
const best = (ex, sets) => sets?.length ? Math.max(...sets.map(x => x[liftKey(ex)])) : undefined;
const exercise = id => Object.values(S.data.plan.workouts).flat().find(x => x.id === id);
const sessionId = () => { const w = day().workout, used = w && (w.done || Object.keys(w.sets || {}).length); return used ? w.id : S.other?.date === S.date ? S.other.id : L.nextWorkout(S.data, S.date); };
const changeWorkout = fn => { const id = sessionId(); changeDay(x => { if (x.workout?.id !== id) x.workout = { id, sets: {}, done: false }; x.workout.sets ||= {}; fn(x.workout); }); };
function setLift(ex, v) {
  const was = day().workout?.done;
  changeWorkout(w => {
    if (v === null) delete w.sets[ex.id]; else w.sets[ex.id] = [{ [liftKey(ex)]: v }];
    if (S.data.plan.workouts[w.id].every(x => w.sets[x.id]?.length) && !w.done) { w.done = true; S.pop = 'session'; }
  });
  if (!was && day().workout.done) saySession();
}
const saySession = () => { const a = L.weekStart(S.date); toast(`Session done. ${plural(L.sessions(S.data, a, L.addDays(a, 6)).length, 'workout')} this week.`); };
const liftIcon = ex => icon(ex.unit === 'sec' ? 'timer' : ex.unit === 'reps' ? 'hang' : /goblet|kettle/i.test(ex.name) ? 'kettle' : /dumbbell|curl/i.test(ex.name) ? 'dumbbell' : /pull|row|push|cable/i.test(ex.name) ? 'cable' : 'barbell');
// How one exercise has grown.
function spark(ex) {
  const unit = liftUnit(ex), v = Object.keys(S.data.days).filter(k => k <= S.date && S.data.days[k].workout?.sets?.[ex.id]?.length).sort().map(k => ({ k, n: best(ex, S.data.days[k].workout.sets[ex.id]) }));
  if (v.length < 2) return '<div class="spark"><p>Your progress shows here after two sessions.</p></div>';
  const hi = Math.max(...v.map(p => p.n)), lo = Math.min(...v.map(p => p.n)), pts = v.map((p, i) => `${i / (v.length - 1) * 300},${56 - (p.n - lo) / (hi - lo || 1) * 46}`).join(' ');
  return `<div class="spark"><svg viewBox="0 0 300 64" preserveAspectRatio="none" role="img" aria-label="${v.length} sessions"><defs><linearGradient id="grow" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#45e69c" stop-opacity=".3"/><stop offset="1" stop-color="#45e69c" stop-opacity="0"/></linearGradient></defs><polygon fill="url(#grow)" points="0,64 ${pts} 300,64"/><polyline points="${pts}"/></svg><p><span>${nice(v[0].k)}: <b>${trim(v[0].n, 1)} ${unit}</b></span><span>${nice(v[v.length - 1].k)}: <b>${trim(v[v.length - 1].n, 1)} ${unit}</b></span></p></div>`;
}
function drawTrain() {
  const d = S.data, names = Object.keys(d.plan.workouts), box = $('#train');
  if (!names.length) { box.innerHTML = `<header><h2>${icon('dumbbell')}Training</h2></header>`; return; }
  const w = day().workout, id = sessionId(), sets = w?.id === id ? w.sets || {} : {}, start = L.weekStart(S.date), done = L.sessions(d, start, L.addDays(start, 6)).length, goal = d.settings.sessions;
  box.innerHTML = `<header><h2>${icon('dumbbell')}Session ${id}</h2><p class="ticks" role="img" aria-label="${done} of ${goal} sessions this week">${Array.from({ length: Math.max(goal, done) }, (_, i) => `<i class="${i < done ? 'in' : ''}${i === done - 1 && S.pop === 'session' ? ' pop' : ''}">${i < done ? icon('check') : ''}</i>`).join('')}</p></header>
    <ul class="lifts">${d.plan.workouts[id].map(ex => {
      const now = best(ex, sets[ex.id]), last = best(ex, L.lastSets(d, ex.id, S.date)?.sets), u = liftUnit(ex);
      return `<li class="${now !== undefined ? 'on' : ''}"><div><button type="button" class="lift" data-act="lift" data-id="${esc(ex.id)}" aria-expanded="${S.lift === ex.id}"><span class="tag">${now !== undefined ? icon('check') : liftIcon(ex)}</span><span class="name"><b>${esc(ex.name)}</b><small>${scheme(ex)}${last !== undefined ? `, last ${trim(last, 1)} ${u}` : ''}</small></span></button><button type="button" class="best" data-act="log" data-id="lift:${esc(ex.id)}" aria-label="${esc(ex.name)}, ${u === 'kg' ? 'max weight' : u === 'sec' ? 'longest hold' : 'max reps'}">${now !== undefined ? `<b>${trim(now, 1)}</b> ${u}` : `Max ${u}`}</button></div>${S.lift === ex.id ? spark(ex) : ''}</li>`;
    }).join('')}</ul>
    <div class="foot"><button type="button" class="${w?.done ? '' : 'primary'}" data-act="done" aria-pressed="${!!w?.done}">${icon('check')}${w?.done ? 'Done' : 'Mark done'}</button><button type="button" id="rest" data-act="rest"><svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15"/><circle class="arc" cx="18" cy="18" r="15" pathLength="1" stroke-dasharray="1 1"/></svg><span></span></button>${!w?.done && !Object.keys(sets).length && names.length > 1 ? `<button type="button" class="link" data-act="other">${icon('swap')}Do ${names[(names.indexOf(id) + 1) % names.length]}</button>` : ''}</div>
    ${d.plan.hold && !d.settings.cleared ? `<p class="hold">${esc(d.plan.hold)}</p>` : ''}`;
  restTick();
}
/* One rest timer, always 30 seconds. Press to start, press again to stop. */
const REST = 30;
let restTimer, sound;
function restTick() {
  clearTimeout(restTimer);
  const el = $('#rest'); if (!el) return;
  const left = S.rest ? (S.rest - Date.now()) / 1000 : 0;
  if (S.rest && left <= 0) { S.rest = 0; navigator.vibrate?.([120, 80, 120]); beep(); toast('Rest is over.'); }
  el.classList.toggle('run', !!S.rest); $('.arc', el).style.strokeDashoffset = S.rest ? 1 - left / REST : 0;
  $('span', el).textContent = S.rest ? `${Math.ceil(left)} s` : `Rest ${REST} s`; el.setAttribute('aria-label', S.rest ? 'Stop the rest timer' : `Rest ${REST} seconds`);
  if (S.rest) restTimer = setTimeout(restTick, 200);
}
function beep() {
  if (!sound) return;
  for (const at of [0, 0.22]) { const o = sound.createOscillator(), g = sound.createGain(), t = sound.currentTime + at; o.frequency.value = 880; g.gain.setValueAtTime(0.14, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.18); o.connect(g).connect(sound.destination); o.start(t); o.stop(t + 0.2); }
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
  if (id.startsWith('lift:')) {
    const ex = exercise(id.slice(5)), u = liftUnit(ex), w = day().workout, now = w?.id === sessionId() ? best(ex, w.sets?.[ex.id]) : undefined, last = best(ex, L.lastSets(S.data, ex.id, S.date)?.sets);
    return { title: ex.name, unit: u, ...(u === 'kg' ? { max: 250, step: 0.5, major: 10 } : u === 'sec' ? { max: 600, step: 5, major: 6 } : { max: 100, step: 1, major: 5 }), min: 0, digits: 1, now, start: () => now ?? last ?? (u === 'kg' ? ex.start : ex.hi) ?? 0,
      hint: () => `${u === 'kg' ? 'The most weight you lifted' : u === 'sec' ? 'Your longest hold' : 'The most reps in one set'}${last !== undefined ? `. Last time ${trim(last, 1)} ${u}` : ''}`, set: v => setLift(ex, v) };
  }
  if (!id.startsWith('food:')) return { ...LOGS[id], now: day()[id], set: v => changeDay(x => { if (v === null) delete x[id]; else x[id] = v; }) };
  const k = id.slice(5), f = S.data.foods[k], g = f.unit === 'g';
  return { title: f.name, unit: f.unit || (/s$/.test(f.name) ? '' : 'pieces'), min: 0, max: g ? 1000 : 20, step: g ? 5 : 0.25, major: g ? 10 : 4, digits: 2, now: day().foods?.[k], start: () => day().foods?.[k] ?? f.portion, set: v => setFood(k, v || 0),
    hint: v => `${num(v * f.kcal)} kcal, ${num(v * f.protein)} g protein`, food: k };
}
const trim = (v, digits) => num(v, digits).replace(/\.0+$|(\.\d*?)0+$/, '$1');
const lastWaist = () => { const k = Object.keys(S.data.days).filter(k => k <= S.date && S.data.days[k].waist).sort().pop(); return k && S.data.days[k].waist; };
function bars(key, goal) {
  const list = Array.from({ length: 14 }, (_, i) => L.addDays(S.date, i - 13)), v = list.map(k => S.data.days[k]?.[key] || 0), top = Math.max(goal * 1.25, ...v);
  return `<span class="bars" role="img" aria-label="Last 14 days">${v.map((n, i) => `<i class="${n >= goal ? 'hit' : ''}" style="--h:${Math.max(5, n / top * 100)}%" data-say="${nice(list[i])}: ${n ? trim(n, 2) : 'not added'}"></i>`).join('')}<u style="bottom:${goal / top * 100}%"></u></span>`;
}
function drawDay() {
  const d = day(), s = S.data.settings, w = lastWaist();
  const row = (id, ic, value, hint, chart = '') => `<button type="button" class="stat" data-act="log" data-id="${id}"><span class="tag">${icon(ic)}</span><span><small>${LOGS[id].title}</small><b class="${value ? '' : 'none'}">${value || 'Add'}</b><small class="say">${hint}</small></span>${chart}</button>`;
  $('#day').innerHTML = `<header><h2>${dayName()}</h2><p>${nice(S.date, { day: 'numeric', month: 'long' })}</p></header>
    ${row('steps', 'route', d.steps !== undefined && num(d.steps), `Goal ${num(s.steps)}`, bars('steps', s.steps))}
    ${row('sleep', 'moon', d.sleep !== undefined && `${trim(d.sleep, 2)} h`, `Goal ${s.sleep} h`, bars('sleep', s.sleep))}
    ${row('waist', 'tape', d.waist && `${trim(d.waist, 2)} in`, !d.waist && w ? `Last time ${trim(w, 2)} in` : 'Once a week is enough')}
    <label class="note"><small>${icon('pen')}Hardest food moment</small><textarea id="note" rows="2" maxlength="300" placeholder="What made it hard?">${esc(d.note || '')}</textarea></label>
    <div class="actions onphone"><button type="button" data-act="week">${icon('calendar')}Week</button><button type="button" data-act="more">${icon('sliders')}Settings</button></div>`;
}

function render() {
  const at = document.activeElement, back = at?.dataset?.act && !at.closest('dialog') && `[data-act="${at.dataset.act}"]${at.dataset.id ? `[data-id="${CSS.escape(at.dataset.id)}"]` : ''}`;
  drawStrip(); drawPath(); drawRings(); drawFood(); drawTrain(); drawDay();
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
  box(`<div class="week"><div class="weekhead"><button type="button" class="step" data-act="goweek" data-id="${L.addDays(start, -7)}" aria-label="Week before">${icon('left')}</button><h2 id="dlg-title">${nice(w.start)} to ${nice(w.end)}</h2><button type="button" class="step" data-act="goweek" data-id="${L.addDays(start, 7)}" aria-label="Week after" ${L.addDays(start, 7) > today() ? 'disabled' : ''}>${icon('right')}</button></div>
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

/* ---------- actions ---------- */
// A day put back by Undo counts as edited now, so an older copy on another device does not win.
const stamp = (to, from) => { for (const k of new Set([...Object.keys(to.days), ...Object.keys(from.days)])) if (JSON.stringify(to.days[k]) !== JSON.stringify(from.days[k])) (to.days[k] ||= {}).edited = Date.now(); for (const k of Object.keys(to.foods)) if (JSON.stringify(to.foods[k]) !== JSON.stringify(from.foods[k])) to.foods[k].edited = Date.now(); if (!L.same({ ...to, days: {}, foods: {} }, { ...from, days: {}, foods: {} })) to.settings.edited = to.plan.edited = Date.now(); return to; };
const ACTS = {
  ring: id => { S.ring = id; drawRings(); },
  range: id => { S.range = id; $$('.seg button').forEach(b => b.setAttribute('aria-pressed', b.dataset.id === id)); drawPath(); },
  lift: id => { S.lift = S.lift === id ? null : id; drawTrain(); $(`[data-act=lift][data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true }); },
  pick: id => { S.date = id; render(); },
  shift: id => { const k = L.addDays(S.date, +id); S.date = k > today() ? today() : k; render(); },
  tab: id => { document.body.dataset.tab = id; $$('.tabs button').forEach((b, i) => { b.setAttribute('aria-current', b.dataset.id === id); if (b.dataset.id === id) $('.tabs').style.setProperty('--i', i); }); scrollTo(0, 0); if (id === 'home') drawPath(); },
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
  other: () => { const n = Object.keys(S.data.plan.workouts); S.other = { date: S.date, id: n[(n.indexOf(sessionId()) + 1) % n.length] }; drawTrain(); },
  done: () => { const on = !day().workout?.done; if (on) S.pop = 'session'; changeWorkout(w => { w.done = on; }); if (on) saySession(); },
  rest: () => { try { sound ||= new AudioContext(); sound.resume(); } catch { /* no sound here */ } S.rest = S.rest ? 0 : Date.now() + REST * 1000; restTick(); },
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
/* Light follows the pointer over the glass, and small bars say their number. */
let lit = null;
document.addEventListener('pointermove', e => {
  const c = e.target.closest?.('.card, .stat');
  if (lit && lit !== c) { lit.style.removeProperty('--x'); const s = $('.say', lit); if (s?.dataset.was) { s.textContent = s.dataset.was; delete s.dataset.was; } }
  lit = c; if (!c) return;
  const r = c.getBoundingClientRect(); c.style.setProperty('--x', `${e.clientX - r.left}px`); c.style.setProperty('--y', `${e.clientY - r.top}px`);
  const bar = e.target.closest('[data-say]'), s = $('.say', c);
  if (s && bar) { s.dataset.was ||= s.textContent; s.textContent = bar.dataset.say; } else if (s?.dataset.was) { s.textContent = s.dataset.was; delete s.dataset.was; }
}, { passive: true });
$('#eaten').addEventListener('pointerover', e => { const id = e.target.closest('li')?.dataset.food, st = $('#stack'); st.classList.toggle('peek', !!id); for (const i of st.children) i.classList.toggle('at', i.dataset.food === id); });
$('#eaten').addEventListener('pointerleave', () => $('#stack').classList.remove('peek'));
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
  setTimeout(() => document.body.classList.add('ready'), 900);
  startSync();
  if (!LOCAL && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
})();
