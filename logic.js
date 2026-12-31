/* Money rules. No page code here, so it can be tested on its own.
   Everything shown is worked out from the entries, never stored. */
(function (root) {
  'use strict';

  const START = '2026-12-29';       // spending is counted from this day
  const FIRST_MONTH = '2027-01';    // first full monthly report
  const PLACES = ['bank', 'cash', 'wallet'];

  const r2 = x => Math.round((x + Number.EPSILON) * 100) / 100;
  const sum = (list, f) => r2(list.reduce((t, x) => t + f(x), 0));
  const pad = n => String(n).padStart(2, '0');
  // Local date on purpose: toISOString() would give yesterday in the early morning.
  const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const ym = s => s.slice(0, 7);
  const addMonth = (m, n) => {
    const [y, mo] = m.split('-').map(Number), t = y * 12 + (mo - 1) + n;
    return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}`;
  };
  const validDate = s => {
    if (typeof s !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(s)) return false;
    const [y, m, d] = s.split('-').map(Number);
    return ymd(new Date(y, m - 1, d)) === s;
  };

  function parseAmount(s) {
    const t = String(s ?? '').replace(/[০-৯]/g, c => '০১২৩৪৫৬৭৮৯'.indexOf(c)).replace(/[,\s৳]/g, '');
    if (!/^(\d+\.?\d*|\.\d+)$/.test(t)) return null;
    const n = r2(Number(t));
    return n <= 1e10 ? n : null;
  }

  // "categories", "skips" and "settings" are left over from the first version of the file.
  const blank = () => ({
    app: 'money-tracker', version: 1, rev: 0,
    accounts: [{ id: 'bank', name: 'Bank' }, { id: 'cash', name: 'Cash' }, { id: 'wallet', name: 'Wallet' }],
    categories: [], entries: [], skips: [], settings: {},
  });

  // What one entry adds to one place, or takes from it.
  function change(e, place) {
    if (e.type === 'transfer') return (e.to === place ? e.amount : 0) - (e.account === place ? e.amount : 0);
    if (e.account !== place) return 0;
    // Lending and paying back take money out. Borrowing and being paid back bring it in.
    if (e.type === 'debt') return (e.side === 'me') === (e.act === 'new') ? -e.amount : e.amount;
    return e.type === 'expense' ? -e.amount : e.amount;
  }

  // The starting amount is what was there when it was typed, so older entries are already in it.
  const opening = (d, place) => d.entries.find(e => e.type === 'opening' && e.account === place);
  const after = (e, o) => e.date > o.date || (e.date === o.date && e.created > o.created);
  function balance(d, place) {
    const o = opening(d, place);
    return o ? r2(o.amount + sum(d.entries.filter(e => e !== o && after(e, o)), e => change(e, place))) : 0;
  }

  // Bank and cash together at the end of each day, from the day both amounts were known. At most 30 days.
  function trend(d, today) {
    const os = ['bank', 'cash'].map(p => opening(d, p));
    if (os.some(o => !o)) return [];
    const out = [], first = os[0].date > os[1].date ? os[0].date : os[1].date, [y, m, day] = today.split('-').map(Number);
    for (let i = 29; i >= 0; i--) {
      const date = ymd(new Date(y, m - 1, day - i));
      if (date < first) continue;
      const upTo = { ...d, entries: d.entries.filter(e => e.date <= date) };
      out.push({ date, total: r2(balance(upTo, 'bank') + balance(upTo, 'cash')) });
    }
    return out;
  }

  // Money that goes into the wallet is spent. Money that comes back out of it is not.
  const moves = (d, from, to) => d.entries.filter(e => e.type !== 'opening' && e.type !== 'expense' && e.date >= START && e.date >= from && e.date <= to)
    .map(e => ({ e, n: change(e, 'wallet'), tag: e.type === 'transfer' && e.to === 'wallet' && e.tag ? e.tag.toLowerCase() : '' })).filter(x => x.n);
  const spent = (d, from, to) => sum(moves(d, from, to), x => x.n);

  // Four weeks of seven days, then the days that are left as one short week.
  function weeks(d, month) {
    const [y, m] = month.split('-').map(Number), last = new Date(y, m, 0).getDate(), out = [];
    for (let day = 1; day <= last; day += 7) {
      const from = `${month}-${pad(day)}`, to = `${month}-${pad(day === 29 ? last : day + 6)}`;
      if (to >= START) out.push({ from, to, spent: spent(d, from, to) });
    }
    return out;
  }
  const monthSpent = (d, month) => spent(d, `${month}-01`, `${month}-31`);
  const incomes = (d, month) => d.entries.filter(e => e.type === 'income' && ym(e.date) === month);

  // Spending of a month by tag, in the order the tags were first used. The same tag in another letter case is one tag. Whatever is left has no tag.
  function tags(d, month) {
    const map = new Map();
    d.entries.filter(e => e.type === 'transfer' && e.to === 'wallet' && e.tag && ym(e.date) === month && e.date >= START).forEach(e => {
      const k = e.tag.toLowerCase(), t = map.get(k) || { tag: e.tag, amount: 0 };
      t.amount = r2(t.amount + e.amount);
      map.set(k, t);
    });
    return [...map.values()];
  }

  // What is still open with each person. side 'me': they owe me. side 'them': I owe them.
  function people(d) {
    const map = new Map();
    d.entries.filter(e => e.type === 'debt').forEach(e => {
      const k = `${e.side}|${e.who.trim().toLowerCase()}`;
      const p = map.get(k) || { side: e.side, who: e.who.trim(), left: 0 };
      p.left = r2(p.left + (e.act === 'new' ? e.amount : -e.amount));
      map.set(k, p);
    });
    return [...map.values()];
  }
  function debts(d) {
    const open = side => people(d).filter(p => p.side === side && p.left > 0).sort((a, b) => b.left - a.left);
    return { me: open('me'), them: open('them') };
  }

  function validate(d) {
    const bad = m => { throw new Error(m); };
    if (!d || typeof d !== 'object' || d.app !== 'money-tracker' || d.version !== 1) bad('This is not a FinApp backup.');
    if (!Array.isArray(d.entries) || !Array.isArray(d.categories)) bad('The backup is damaged.');
    const ids = new Set(), opened = new Set();
    d.entries.forEach(e => {
      if (!e || typeof e.id !== 'string' || !/^[\w-]+$/.test(e.id) || ids.has(e.id)) bad('The backup has a missing or repeated id.');
      ids.add(e.id);
      if (!['opening', 'expense', 'income', 'transfer', 'adjust', 'debt'].includes(e.type) || typeof e.amount !== 'number' || !(e.amount >= 0 && e.amount <= 1e10)
        || !validDate(e.date) || !Number.isFinite(e.created) || !(PLACES.includes(e.account) || (e.type === 'debt' && e.account === null))) bad('An entry in the backup is damaged.');
      if ([e.note, e.name, e.tag].some(x => x != null && typeof x !== 'string')) bad('An entry in the backup is damaged.');
      if (e.type === 'opening') { if (opened.has(e.account)) bad('A place has two starting amounts.'); opened.add(e.account); }
      if (e.type === 'transfer' && (!PLACES.includes(e.to) || e.to === e.account)) bad('A move is damaged.');
      if (e.type === 'debt' && (!['me', 'them'].includes(e.side) || !['new', 'paid'].includes(e.act) || typeof e.who !== 'string' || !e.who.trim())) bad('An owed entry is damaged.');
    });
    return true;
  }
  const overpaid = d => people(d).find(p => p.left < 0);

  // Older files call the cash place by another id. Everything here says "cash".
  function tidy(d) {
    const old = Array.isArray(d?.accounts) && d.accounts.map(a => a.id).find(id => !PLACES.includes(id));
    if (!old || !Array.isArray(d.entries)) return d;
    const fix = id => id === old ? 'cash' : id;
    d.accounts.forEach(a => { a.id = fix(a.id); });
    d.entries.forEach(e => { if (e.account) e.account = fix(e.account); if (e.to) e.to = fix(e.to); });
    return d;
  }

  const api = { START, FIRST_MONTH, r2, sum, ymd, ym, addMonth, validDate, parseAmount, blank, opening, balance, trend, change, moves, spent, weeks, monthSpent, tags, incomes, debts, overpaid, tidy, validate };
  if (typeof module !== 'undefined') module.exports = api; else root.L = api;
})(typeof self !== 'undefined' ? self : this);
