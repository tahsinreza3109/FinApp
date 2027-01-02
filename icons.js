'use strict';
/* What both pages share: the line icons, drawn on a 24 by 24 grid, and the move from tab to tab on a phone. */
const ICON = {
  home: 'M4 11 12 4l8 7v8a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19zM9.5 20.5V15h5v5.5',
  scale: 'M6.5 4h11A2.5 2.5 0 0 1 20 6.5v11a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5v-11A2.5 2.5 0 0 1 6.5 4zM7.5 11.5a4.7 4.7 0 0 1 9 0zM12 11.5l1.5-2.5',
  flame: 'M12 3c.5 3.5 5.8 5.2 5.8 10.7A5.8 5.8 0 0 1 12 20.5a5.8 5.8 0 0 1-5.8-5.7c0-2.4 1.3-3.8 2-5.6 1.1.8 1.8 1.7 2 2.8C11.9 9.6 12.4 6 12 3z',
  bolt: 'M13 3 5.5 13.5H11L10 21l8.5-11H13z',
  route: 'M4 19h10.5a3.5 3.5 0 0 0 0-7h-5a3.5 3.5 0 0 1 0-7H20M17.5 2.5 20 5l-2.5 2.5',
  moon: 'M20 14.2A8.3 8.3 0 1 1 9.8 4a6.8 6.8 0 0 0 10.2 10.2z',
  tape: 'M3.5 10.5a5 4.5 0 1 0 10 0 5 4.5 0 1 0-10 0V18h17v-5h-8M8 18v-2.5M12 18v-2.5M16 18v-2.5M8.5 10.5h.01',
  pen: 'M4 20l1-4.5L16 4.5a2 2 0 0 1 3 0l.5.5a2 2 0 0 1 0 3L8.5 19zM14 6.5l3.5 3.5',
  barbell: 'M2 12h20M6 6.5v11M9 8.5v7M18 6.5v11M15 8.5v7',
  dumbbell: 'M7 7v10M4 9.5v5M17 7v10M20 9.5v5M7 12h10',
  kettle: 'M8.8 9.5 8 6.5A2.5 2.5 0 0 1 10.5 3.5h3A2.5 2.5 0 0 1 16 6.5l-.8 3M8.8 9.5h6.4a6.3 6.3 0 0 1 1.3 11h-9a6.3 6.3 0 0 1 1.3-11z',
  cable: 'M5 3h14M12 3v5M12 8l-5.5 5h11zM5 17h14M8 20.5h8',
  hang: 'M3 5h18M8 5v6.5a4 4 0 0 0 8 0V5M12 19v2',
  timer: 'M12 21a7.8 7.8 0 1 0 0-15.6A7.8 7.8 0 0 0 12 21zM12 9.5v4l2.5 1.5M9.5 2.5h5',
  calendar: 'M6 5.5h12A1.5 1.5 0 0 1 19.5 7v11.5A1.5 1.5 0 0 1 18 20H6a1.5 1.5 0 0 1-1.5-1.5V7A1.5 1.5 0 0 1 6 5.5zM4.5 10h15M8.5 3.5v4M15.5 3.5v4',
  sliders: 'M4 8h8M17 8h3M4 16h3M12 16h8M14.5 5.5v5M9.5 13.5v5',
  undo: 'M8.5 5 4.5 9l4 4M4.5 9H14a5.5 5.5 0 0 1 0 11h-4',
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5 20 20',
  plus: 'M12 5.5v13M5.5 12h13', minus: 'M5.5 12h13', check: 'M5.5 12.5l4.3 4.3L18.5 8',
  left: 'M14.5 5.5 8 12l6.5 6.5', right: 'M9.5 5.5 16 12l-6.5 6.5', down: 'M5.5 9.5 12 16l6.5-6.5',
  play: 'M8 5.5v13l10.5-6.5z', trend: 'M4 7l6 6 3.5-3.5L20 16M20 11v5h-5', target: 'M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 12h.01',
  plate: 'M12 19.5a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15zM12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  egg: 'M12 3.5c3.3 0 6.2 5.3 6.2 9.7A6.2 6.2 0 0 1 12 20a6.2 6.2 0 0 1-6.2-6.8c0-4.4 2.9-9.7 6.2-9.7zM9 13.5a3 3 0 0 0 2 3',
  cloche: 'M4 16a8 8 0 0 1 16 0zM2.5 19h19M12 8V6M10.5 5.5h3M8 13a4.5 4.5 0 0 1 2.5-2',
  bowl: 'M3.5 11.5h17a8.5 8.5 0 0 1-5 7.5h-7a8.5 8.5 0 0 1-5-7.5zM8 8c-1-1.5 1-2 0-3.5M12 8c-1-1.5 1-2 0-3.5M16 8c-1-1.5 1-2 0-3.5',
  leaf: 'M5 19C4 10 9 4.5 19.5 4.5 20 14 15 19.5 7.5 17.5M5 19.5c1.5-4.5 4.5-7.5 8.5-9',
  fruit: 'M12 8c-2-1.5-6.5-1-6.5 4.5 0 4 2.5 8 4.5 8 1 0 1.3-.5 2-.5s1 .5 2 .5c2 0 4.5-4 4.5-8C18.5 7 14 6.5 12 8zM12 8c0-2 1-4 3-4.5',
  drop: 'M12 3.5c3 4 5.8 6.8 5.8 10.7a5.8 5.8 0 0 1-11.6 0C6.2 10.3 9 7.5 12 3.5zM9.3 14.5a2.8 2.8 0 0 0 2.2 2.7',
  tub: 'M5 7.5h14l-1.5 11.5a1.5 1.5 0 0 1-1.5 1.5H8A1.5 1.5 0 0 1 6.5 19zM4 4.5h16v3H4zM8 13c1.3-1 2.7 1 4 0s2.7 1 4 0',
  mug: 'M5 9h11v7.5a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3zM16 11h1.5a2.5 2.5 0 0 1 0 5H16M8.5 6.5c-.7-1 .7-1.5 0-2.7M12.5 6.5c-.7-1 .7-1.5 0-2.7',
  glass: 'M6 4.5h12l-1.5 16h-9zM7 10.5h10M13 4.5l2-2.5',
  bread: 'M12 18.5c5 0 8.5-2.5 8.5-6S17 6.5 12 6.5 3.5 9 3.5 12.5s3.5 6 8.5 6zM8.5 11.5h.01M13 10h.01M15.5 13.5h.01M11 14.5h.01',
  cookie: 'M12 20.5A8.5 8.5 0 1 1 13 3.6 3.5 3.5 0 0 0 16.5 8 3.5 3.5 0 0 0 20.4 11 8.5 8.5 0 0 1 12 20.5zM8.5 10h.01M9.5 15h.01M14 14.5h.01',
  burger: 'M4 10.5c0-3.5 3.5-5.5 8-5.5s8 2 8 5.5zM4 14c1.5-1 2.5 1 4 0s2.5 1 4 0 2.5 1 4 0 2.5 1 4 0M4.5 17h15v.5a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2z',
  wedge: 'M12 4.5 20.5 19h-17zM8.5 15h.01M12 12h.01M14.5 16h.01',
  wallet: 'M4.5 7.5h14A1.5 1.5 0 0 1 20 9v9a1.5 1.5 0 0 1-1.5 1.5h-14A1.5 1.5 0 0 1 3 18V6.5A1.5 1.5 0 0 1 4.5 5H16v2.5M20 11.5h-4a2 2 0 0 0 0 4h4',
  swap: 'M4 8.5h15M15.5 5 19 8.5 15.5 12M20 15.5H5M8.5 12 5 15.5 8.5 19', income: 'M12 3.5v11M7.5 10.5 12 15l4.5-4.5M4.5 16v3A1.5 1.5 0 0 0 6 20.5h12a1.5 1.5 0 0 0 1.5-1.5v-3',
  receipt: 'M6 3.5h12v17l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5-2 1.5zM9 8h6M9 12h6', list: 'M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01', pie: 'M11 4a8.3 8.3 0 1 0 9 9h-9zM14.5 3.5a7.5 7.5 0 0 1 6 6h-6z',
};
/* TrackBud opens on the side used last. Coming from the other side, the page is simply there, without its opening show. */
let LEAVING = false, QUICK = false;
try {
  const side = location.pathname.endsWith('fit.html') ? 'fit.html' : './', open = sessionStorage.getItem('track.open');
  sessionStorage.setItem('track.open', '1');
  if (!open && side === './' && !location.hash && !location.search && localStorage.getItem('track.side') === 'fit.html') { LEAVING = true; location.replace('fit.html'); }
  else { localStorage.setItem('track.side', side); QUICK = !!open; document.documentElement.classList.toggle('quick', QUICK); }
} catch { /* storage is off: open as usual */ }
document.addEventListener('click', e => { if (e.target.closest?.('.apps a[aria-current]')) e.preventDefault(); });
const icon = name => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON[name] || ICON.plate}"/></svg>`;
for (const el of document.querySelectorAll('[data-icon]')) el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon));

/* On a phone the pages sit side by side in the order of the tabs. A tab or a swipe slides to the next one. */
(() => {
  const PHONE = matchMedia('(max-width: 700px)'), CALM = matchMedia('(prefers-reduced-motion: reduce)'), GLIDE = 'cubic-bezier(.32, .72, 0, 1)';
  const tabs = [...document.querySelectorAll('.tabs button')], at = () => tabs.findIndex(b => b.dataset.id === document.body.dataset.tab), page = () => document.querySelector('main:not([hidden])');
  let now = at(), hold = null;
  const mark = () => tabs[0].parentElement.style.setProperty('--i', Math.max(0, at()));
  const glide = (from, seen) => { if (PHONE.matches && !CALM.matches) page().animate([{ transform: `translate3d(${from}px, 0, 0)`, opacity: seen }, { transform: 'none', opacity: 1 }], { duration: 460, easing: GLIDE }); };
  new MutationObserver(() => {
    const next = at(), was = now; if (next === was) return;
    now = next; mark(); if (was >= 0) glide(Math.sign(next - was) * Math.min(150, innerWidth * 0.36), 0);
  }).observe(document.body, { attributes: true, attributeFilter: ['data-tab'] });
  mark();
  // The finger pulls the page along. Charts, rulers and text boxes keep their own sideways moves.
  const pull = dx => { const m = page(); m.style.transform = dx ? `translate3d(${dx}px, 0, 0)` : ''; m.style.opacity = dx ? 1 - Math.min(0.5, Math.abs(dx) / innerWidth) : ''; };
  document.addEventListener('touchstart', e => {
    const ok = PHONE.matches && e.touches.length === 1 && !e.target.closest('.top, .tabs, dialog, .canvas, .tile.total, :is(input, textarea, select):focus');
    hold = ok ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: e.timeStamp, dx: 0, on: false } : null;
  }, { passive: true });
  document.addEventListener('touchmove', e => {
    if (!hold) return;
    const dx = e.touches[0].clientX - hold.x, dy = e.touches[0].clientY - hold.y;
    if (!hold.on) {
      if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) { hold = null; return; }
      if (Math.abs(dx) < 12) return;
      hold.on = true;
    }
    hold.dx = tabs[now - Math.sign(dx)] ? dx : dx * 0.2; pull(hold.dx);
  }, { passive: true });
  const drop = e => {
    const h = hold; hold = null; if (!h?.on) return;
    const next = tabs[now - Math.sign(h.dx)], far = Math.abs(h.dx) > innerWidth * 0.24 || (Math.abs(h.dx) > 36 && Math.abs(h.dx) / (e.timeStamp - h.t) > 0.45);
    pull(0);
    if (e.type === 'touchend' && next && far) next.click(); else glide(h.dx, 1);
  };
  document.addEventListener('touchend', drop); document.addEventListener('touchcancel', drop);
})();
