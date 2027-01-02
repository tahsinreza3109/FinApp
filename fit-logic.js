'use strict';
/* Fitness rules. No page code here, so it can be tested alone in Node. */
const L = (() => {
  const DAY = 864e5, toMs = s => Date.parse(s + 'T00:00:00Z');
  const addDays = (s, n) => new Date(toMs(s) + n * DAY).toISOString().slice(0, 10);
  const diff = (a, b) => Math.round((toMs(b) - toMs(a)) / DAY);
  const weekday = s => new Date(toMs(s)).getUTCDay();
  const weekStart = s => addDays(s, -((weekday(s) + 1) % 7)); // Saturday to Friday, so a week closes with the Friday check-in
  const mean = l => l.length ? l.reduce((a, b) => a + b, 0) / l.length : null;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  const blank = () => ({ version: 1, rev: 0, settings: { start: null, startDate: '', goal: null, okay: null, goalDate: '', steps: 8000, sleep: 7, sessions: 3, cleared: true }, plan: { meals: [], periods: [], workouts: {}, hold: '' }, foods: {}, days: {} });
  function validate(d) {
    const ok = d && d.version === 1 && d.settings && d.plan && Array.isArray(d.plan.meals) && d.plan.workouts && d.days && typeof d.days === 'object'
      && Object.keys(d.days).every(k => /^\d{4}-\d\d-\d\d$/.test(k) && d.days[k] && typeof d.days[k] === 'object');
    if (!ok) throw new Error('This is not a fitness backup.');
    d.foods ||= {};
    return d;
  }

  /* ---------- food ---------- */
  const period = (d, date) => (d.plan.periods || []).find(p => date >= p.from && date <= p.to);
  const mealsFor = (d, date) => (period(d, date) || d.plan).meals;
  const targets = (d, date) => mealsFor(d, date).reduce((t, m) => ({ kcal: t.kcal + m.options[0].kcal, protein: t.protein + m.options[0].protein }), { kcal: 0, protein: 0 });
  // A day holds how much of each food was eaten: { egg: 2, rice: 200 }. Calories are worked out from the food list.
  const eaten = (d, date) => Object.entries(d.days[date]?.foods || {}).filter(([id, q]) => d.foods[id] && q > 0).map(([id, q]) => ({ id, q, ...d.foods[id], total: q * d.foods[id].kcal, grams: q * d.foods[id].protein }));
  function food(d, date) {
    const l = eaten(d, date);
    return { kcal: l.reduce((t, x) => t + x.total, 0), protein: l.reduce((t, x) => t + x.grams, 0), logged: l.length > 0 };
  }
  // The foods used most in the last 30 days come first, then the order of the list.
  function usual(d, date) {
    const n = {}, from = addDays(date, -30);
    for (const [k, x] of Object.entries(d.days)) if (k >= from && k <= date) for (const id of Object.keys(x.foods || {})) n[id] = (n[id] || 0) + 1;
    return Object.entries(d.foods).map(([id, f]) => ({ id, ...f })).sort((a, b) => (n[b.id] || 0) - (n[a.id] || 0) || a.order - b.order);
  }

  /* ---------- weight ---------- */
  const weights = (d, from, to) => Object.keys(d.days).filter(k => k >= from && k <= to && d.days[k].weight).sort().map(k => ({ date: k, kg: d.days[k].weight }));
  const average = (d, date) => mean(weights(d, addDays(date, -6), date).map(w => w.kg));
  function current(d, date) {
    const avg = average(d, date);
    if (avg) return { kg: avg, kind: 'average' };
    const before = weights(d, '0000-01-01', date).pop();
    return before ? { kg: before.kg, kind: 'last', date: before.date } : { kg: d.settings.start, kind: 'start' };
  }
  function target(d, date, goal = d.settings.goal) {
    const s = d.settings, part = clamp(diff(s.startDate, date) / diff(s.startDate, s.goalDate), 0, 1);
    return s.start + (goal - s.start) * part;
  }
  // A straight line through the last four weeks. Needs two weeks of readings, or it is only noise.
  function pace(d, date) {
    const w = weights(d, addDays(date, -27), date);
    if (w.length < 6 || diff(w[0].date, w[w.length - 1].date) < 13) return null;
    const xs = w.map(p => diff(date, p.date)), ys = w.map(p => p.kg), mx = mean(xs), my = mean(ys);
    const perDay = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0) / xs.reduce((s, x) => s + (x - mx) ** 2, 0);
    return { perWeek: perDay * 7, atGoal: my + perDay * (Math.max(0, diff(date, d.settings.goalDate)) - mx) };
  }

  /* ---------- training ---------- */
  const isDone = day => !!day?.workout?.done;
  const sessions = (d, from, to) => Object.keys(d.days).filter(k => k >= from && k <= to && isDone(d.days[k])).sort();
  function nextWorkout(d, date) {
    const here = d.days[date]?.workout; if (here) return here.id;
    const names = Object.keys(d.plan.workouts), last = sessions(d, '0000-01-01', addDays(date, -1)).pop();
    return last ? names[(names.indexOf(d.days[last].workout.id) + 1) % names.length] : names[0];
  }
  function lastSets(d, exercise, before) {
    for (const k of Object.keys(d.days).filter(k => k < before).sort().reverse()) {
      const sets = d.days[k].workout?.sets?.[exercise];
      if (sets?.length) return { date: k, sets };
    }
    return null;
  }
  // Every set at the top number means a little more weight, unless the plan says to hold.
  function suggest(d, ex, date) {
    const last = lastSets(d, ex.id, date);
    if (!last) return { kg: ex.start, reps: ex.hi, up: false, last: null };
    const kg = last.sets[last.sets.length - 1].kg ?? ex.start, full = last.sets.length >= ex.sets && last.sets.every(s => s.reps >= ex.hi);
    const up = ex.unit === 'kg' && full && d.settings.cleared;
    return { kg: up ? kg + ex.step : kg, reps: up ? ex.lo : ex.hi, up, last };
  }

  /* ---------- week ---------- */
  function week(d, start, today) {
    const end = addDays(start, 6), days = Array.from({ length: 7 }, (_, i) => addDays(start, i)).filter(k => k <= today);
    const pick = f => days.map(k => f(d.days[k] || {}, k)).filter(v => v !== null && v !== undefined);
    const fed = days.map(k => food(d, k)).filter(f => f.logged), w = pick(x => x.weight), prev = weights(d, addDays(start, -7), addDays(start, -1)).map(x => x.kg);
    return { start, end, weight: mean(w), before: mean(prev), sessions: sessions(d, start, end).length, steps: mean(pick(x => x.steps)), sleep: mean(pick(x => x.sleep)),
      kcal: mean(fed.map(f => f.kcal)), protein: mean(fed.map(f => f.protein)), fed: fed.length, waist: pick(x => x.waist).pop() ?? null,
      notes: pick((x, k) => x.note ? { date: k, text: x.note } : null) };
  }
  // The rule from the plan: three weeks without a lower average means less rice at dinner.
  function stalled(d, today) {
    const avgs = [0, 1, 2, 3].map(i => average(d, addDays(today, -7 * i)));
    return avgs.every(Boolean) && avgs[0] >= avgs[3] - 0.2;
  }
  // Food, training and movement: how much of a day is filled, 0 to 1.
  function fill(d, date) {
    const day = d.days[date] || {}, f = food(d, date), parts = [Math.min(1, f.kcal / (targets(d, date).kcal || 1)), day.steps ? Math.min(1, day.steps / d.settings.steps) : 0];
    return isDone(day) ? Math.min(1, mean(parts) * 0.67 + 0.33) : mean(parts);
  }

  /* ---------- sync ----------
     A day is split into small parts (weight, each food, the workout), so lunch added on the phone
     and steps added on the laptop both stay. Same rules as money: a change beats no change, then the later edit wins. */
  const NESTED = ['foods'];
  function items(d) {
    const out = [];
    if (d.settings.start) out.push({ id: 'settings', v: d.settings, at: d.settings.edited || 0 });
    if (d.plan.meals.length) out.push({ id: 'plan', v: d.plan, at: d.plan.edited || 0 });
    for (const [k, f] of Object.entries(d.foods)) out.push({ id: `food/${k}`, v: f, at: f.edited || 0 });
    for (const [k, x] of Object.entries(d.days)) {
      const at = x.edited || 0, put = (id, v) => out.push({ id: `${k}/${id}`, v, at });
      for (const [f, v] of Object.entries(x)) {
        if (f === 'edited') continue;
        if (NESTED.includes(f)) Object.entries(v).forEach(([m, n]) => put(`${f}/${m}`, n));
        else put(f, v);
      }
    }
    return out;
  }
  function join(d, list) {
    const b = blank(), out = { ...d, settings: b.settings, plan: b.plan, foods: {}, days: {} };
    for (const { id, v, at } of [...list].sort((a, b) => a.id < b.id ? -1 : 1)) {
      if (id === 'settings' || id === 'plan') { out[id] = structuredClone(v); continue; }
      const [k, f, m] = id.split('/');
      if (k === 'food') { out.foods[f] = structuredClone(v); continue; }
      const x = out.days[k] ||= {};
      if (NESTED.includes(f)) (x[f] ||= {})[m] = v; else x[f] = structuredClone(v);
      x.edited = Math.max(x.edited || 0, at);
    }
    return out;
  }
  const flat = v => v && typeof v === 'object' ? Array.isArray(v) ? `[${v.map(flat)}]` : `{${Object.keys(v).filter(k => k !== 'edited' && v[k] !== undefined).sort().map(k => `${k}:${flat(v[k])}`)}}` : JSON.stringify(v);
  const same = (a, b) => flat(items(a).sort((x, y) => x.id < y.id ? -1 : 1).map(i => [i.id, i.v])) === flat(items(b).sort((x, y) => x.id < y.id ? -1 : 1).map(i => [i.id, i.v]));
  function merge(base, mine, theirs) {
    const by = l => new Map((l || []).map(i => [i.id, i])), B = by(base), M = by(mine), T = by(theirs), out = [], eq = (a, b) => flat(a.v) === flat(b.v);
    for (const id of new Set([...T.keys(), ...M.keys()])) {
      const b = B.get(id), m = M.get(id), t = T.get(id);
      let e;
      if (m && t) e = b && eq(m, b) ? t : b && eq(t, b) ? m : m.at > t.at ? m : t;
      else { e = m || t; if (b && eq(e, b)) e = null; }
      if (e) out.push(e);
    }
    return out;
  }
  return { items, join, same, merge, addDays, diff, weekday, weekStart, mean, clamp, blank, validate, period, mealsFor, targets, eaten, food, usual, weights, average, current, target, pace, isDone, sessions, nextWorkout, lastSets, suggest, week, stalled, fill };
})();
if (typeof module !== 'undefined') module.exports = L;
