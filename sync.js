'use strict';
/* Keeps devices the same through encrypted files in a private GitHub repository.
   GitHub only ever sees scrambled text: the lock key stays on the devices. */
const same = (a, b) => JSON.stringify(a, Object.keys(a).sort()) === JSON.stringify(b, Object.keys(b).sort());
const doc = d => JSON.stringify([...d.entries].sort((a, b) => a.id < b.id ? -1 : 1).map(e => Object.keys(e).sort().map(k => [k, e[k]])));

/* base: the entries at the last sync, or null on a device that has not synced yet.
   A change on one side wins over no change. If both changed the same entry, the later edit wins,
   and an edit wins over a delete. */
function mergeEntries(base, mine, theirs) {
  const by = l => new Map((l || []).map(e => [e.id, e])), B = by(base), M = by(mine), T = by(theirs), out = [];
  const when = e => e.edited || e.created;
  for (const id of new Set([...T.keys(), ...M.keys()])) {
    const b = B.get(id), m = M.get(id), t = T.get(id);
    let e;
    if (m && t) e = b && same(m, b) ? t : b && same(t, b) ? m : when(m) > when(t) ? m : t;
    else { e = m || t; if (b && same(e, b)) e = null; }
    if (e) out.push(e);
  }
  // Each place has one starting amount: the shared one stays.
  return out.filter(e => e.type !== 'opening' || T.has(e.id) || !out.some(o => o.type === 'opening' && o.account === e.account && T.has(o.id)))
    .sort((a, b) => a.created - b.created || (a.id < b.id ? -1 : 1));
}
if (typeof module !== 'undefined') module.exports = { mergeEntries, doc };

/* Money and Fitness share the keys and this code, but each keeps its own file. BOX, made in app.js and fit.js, says which:
   file, mark (name of the kept base), items(data), join(data, items), merge(base, mine, theirs), same(a, b), fresh(items). */
const STORE = 'data-dump';
const Sync = { key: null, busy: false, again: false, state: '', error: '', last: 0 };
const keep = (k, v) => v === null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v));
const kept = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const toB64 = u => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
const fromB64 = s => Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0));
const url64 = s => s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const through = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

const lockKey = secret => crypto.subtle.importKey('raw', fromB64(secret.replace(/-/g, '+').replace(/_/g, '/')), 'AES-GCM', false, ['encrypt', 'decrypt']);
async function lock(value, secret) {
  const iv = crypto.getRandomValues(new Uint8Array(12)), plain = await through(new TextEncoder().encode(JSON.stringify(value)), new CompressionStream('gzip'));
  return JSON.stringify({ finapp: 1, iv: toB64(iv), box: toB64(new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await lockKey(secret), plain))) });
}
async function unlock(text, secret) {
  try {
    const f = JSON.parse(text), plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(f.iv) }, await lockKey(secret), fromB64(f.box));
    return JSON.parse(new TextDecoder().decode(await through(new Uint8Array(plain), new DecompressionStream('gzip'))));
  } catch { throw new Error(`The storage was locked by another device. Use the link from that device. If you no longer have it, delete ${BOX.file} in ${STORE} on GitHub and connect again.`); }
}

async function github(key, path, options = {}, accept = 'application/vnd.github+json') {
  let res;
  try {
    res = await fetch(`https://api.github.com${path}`, { cache: 'no-store', ...options, headers: { Accept: accept, Authorization: `Bearer ${key.token}`, ...(options.body ? { 'Content-Type': 'application/json' } : {}) } });
  } catch { throw Object.assign(new Error('No internet. It will sync later.'), { offline: true }); }
  if (res.status === 401) throw new Error('GitHub did not accept the key. It may have expired or been deleted.');
  if (res.status === 429 || (res.status === 403 && res.headers.get('x-ratelimit-remaining') === '0')) throw new Error('GitHub asked to wait. It will try again.');
  if (res.status === 403) throw new Error('The key may not write here. Give it "Contents: Read and write".');
  if (res.status >= 500) throw new Error('GitHub has a problem right now. It will try again.');
  return res;
}
async function pull(key) {
  const path = `/repos/${key.repo}/contents/${BOX.file}`, res = await github(key, path);
  if (res.status === 404) return { sha: undefined, data: null, labels: null };
  if (!res.ok) throw new Error(`GitHub answered ${res.status}.`);
  const f = await res.json(), text = f.content ? new TextDecoder().decode(fromB64(f.content)) : await (await github(key, path, {}, 'application/vnd.github.raw+json')).text();
  const got = await unlock(text, key.secret);
  L.validate(got.data);
  return { sha: f.sha, ...got };
}
// False when another device saved in between.
async function push(key, value, sha) {
  const content = toB64(new TextEncoder().encode(await lock(value, key.secret)));
  const res = await github(key, `/repos/${key.repo}/contents/${BOX.file}`, { method: 'PUT', body: JSON.stringify({ message: 'Sync', content, sha }) });
  if (res.status === 409 || res.status === 422) return false;
  if (res.status === 404) throw new Error(`The key cannot open ${key.repo}.`);
  if (!res.ok) throw new Error(`GitHub answered ${res.status}.`);
  return true;
}

async function round(first) {
  const key = Sync.key;
  for (let n = 0; n < 5; n++) {
    const far = await pull(key);
    while (S.saving) await new Promise(r => setTimeout(r, 40));
    if (Sync.key !== key) return;
    // An emptied or older local file must not look like a pile of deletes.
    const seen = S.data, mine = BOX.items(seen), b = kept(`${BOX.mark}.base`), base = b && seen.rev >= b.rev && (mine.length || !b.entries.length) ? b.entries : null;
    const entries = far.data ? BOX.merge(base, mine, BOX.items(far.data)) : mine;
    const merged = BOX.join(seen, entries), labels = LOCAL || !far.labels ? S.labels : far.labels;
    L.validate(merged);
    if (!BOX.same(merged, seen) || JSON.stringify(labels) !== JSON.stringify(S.labels)) {
      S.merging = true;
      try {
        const rev = await write(merged, seen.rev, first ? 'import' : undefined);
        if (rev === null) { await load(); continue; }
        // Something logged during that short write is put on top, not lost.
        S.data = { ...(S.data === seen ? merged : BOX.join(merged, BOX.merge(mine, BOX.items(S.data), entries))), rev };
        BOX.labels?.(labels);
      } finally { S.merging = false; }
      render();
      BOX.after?.();
    }
    const rev = S.data.rev;
    if (!far.data || !BOX.same(far.data, merged) || JSON.stringify(far.labels) !== JSON.stringify(labels)) {
      if (!await push(key, { data: BOX.fresh(entries), labels }, far.sha)) continue;
    }
    if (Sync.key === key) keep(`${BOX.mark}.base`, { rev, entries });
    return;
  }
  throw new Error('Other devices are busy saving. It will try again.');
}
async function sync(first = false) {
  if (!Sync.key || !S.data) return;
  if (Sync.busy) { Sync.again = true; return; }
  Sync.busy = true; drawSync();
  try {
    do { Sync.again = false; await round(first); } while (Sync.again);
    Sync.state = 'ok'; Sync.error = ''; Sync.last = Date.now();
  } catch (e) { Sync.state = e.offline ? 'off' : 'bad'; Sync.error = e.message; }
  Sync.busy = false; drawSync();
}

/* ---------- connecting ---------- */
const forget = () => ['finapp.base', 'fit.base'].forEach(k => keep(k, null));
const deviceLink = k => `https://${k.repo.split('/')[0].toLowerCase()}.github.io/TrackBud/#k=${k.secret}.${k.repo}.${k.token}`;
function readKey(text) {
  const t = text.trim().replace(/^.*#k=/, ''), m = /^([\w-]{22})\.([\w-]+\/[\w.-]+)\.(\w+)$/.exec(t);
  if (m) return { secret: m[1], repo: m[2], token: m[3] };
  if (/^github_pat_\w+$/.test(t)) return { token: t };
  if (/^gh[a-z]_\w+$/.test(t)) throw new Error('This key opens all your repositories. Make a fine-grained key for data-dump only.');
  throw new Error('This is not a GitHub key or a device link.');
}
async function connect(text) {
  const key = readKey(text);
  if (!key.repo) {
    const me = await (await github(key, '/user')).json();
    key.repo = `${me.login}/${STORE}`;
    key.secret = kept('finapp.secret') || url64(toB64(crypto.getRandomValues(new Uint8Array(16))));
  }
  const res = await github(key, `/repos/${key.repo}`);
  if (!res.ok) throw new Error(`The key cannot open ${key.repo}. Make that private repository first, and choose it when you make the key.`);
  if (!(await res.json()).private) throw new Error(`${key.repo} is public. Make it private first.`);
  await pull(key);
  while (Sync.busy) await new Promise(r => setTimeout(r, 40));
  const old = Sync.key;
  forget();
  Sync.key = key;
  await sync(true);
  if (Sync.state !== 'ok') { Sync.key = old; const m = Sync.error; Sync.state = old ? Sync.state : ''; drawSync(); throw new Error(m); }
  keep('finapp.key', key); keep('finapp.secret', key.secret);
  if (navigator.storage?.persist) navigator.storage.persist();
}

function drawSync() {
  const b = $('#sync'), text = !Sync.key ? (LOCAL ? 'Connect phone' : 'Connect') : { ok: 'Synced', off: 'Offline', bad: 'Not synced' }[Sync.state] || 'Syncing';
  b.innerHTML = `${Sync.key ? `<i class="light ${Sync.state}${Sync.busy ? ' busy' : ''}"></i>` : ''}${text}`;
  b.title = Sync.error;
}
const away = (href, text) => `<a href="${href}" target="_blank" rel="noopener noreferrer">${text}</a>`;
function openSync(prefill) {
  const k = Sync.key, box = html => { $('#dlg').innerHTML = html; if (!$('#dlg').open) $('#dlg').showModal(); };
  if (k && !prefill) {
    return box(`<h2 id="dlg-title">${{ ok: 'Synced', off: 'Offline', bad: 'Not synced' }[Sync.state] || 'Syncing'}</h2>
      <p>${Sync.error ? esc(Sync.error) : `Last checked ${Sync.last ? new Date(Sync.last).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : 'just now'}.`}</p>
      <p class="hint">Your entries are locked on this device, then kept in ${esc(k.repo)}. GitHub cannot read them.</p>
      <div id="device"></div>
      <div class="actions"><button type="button" class="primary" data-act="device">Add a device</button><button type="button" data-act="syncnow">Sync now</button><button type="button" data-act="unlink">Disconnect</button><button type="button" data-act="close">Close</button></div>`);
  }
  const asked = prefill && readKey(prefill);
  box(`<h2 id="dlg-title">${asked ? 'Connect this device?' : LOCAL ? 'Connect your phone' : 'Connect this device'}</h2><form data-form="sync" novalidate autocomplete="off">
    ${asked ? `<p>It will share its entries with <strong>${esc(asked.repo)}</strong>. Go on only if this is your own storage.</p><input type="hidden" name="key" value="${esc(prefill)}">`
    : `${LOCAL ? `<ol class="steps"><li>${away(`https://github.com/new?name=${STORE}&visibility=private`, 'Make a private repository')} named <b>${STORE}</b>. Tick "Add a README file".</li>
        <li>${away('https://github.com/settings/personal-access-tokens/new?name=TrackBud&contents=write', 'Make a key')}. Under Repository access, pick "Only select repositories" and choose <b>${STORE}</b>. Under Permissions, set Contents to "Read and write".</li>
        <li>Copy the key and paste it here.</li></ol>` : '<p class="hint">On your laptop, open TrackBud, press Synced, then Add a device. Scan the code with this phone, or paste the link here.</p>'}
      ${field(LOCAL ? 'GitHub key' : 'Device link or GitHub key', '<input type="password" name="key" autocomplete="off">')}`}
    <p class="error" role="alert"></p><div class="actions"><button class="primary">Connect</button><button type="button" data-act="close">Cancel</button></div></form>`);
}
const SYNC_FORMS = {
  sync: async f => {
    const b = $('.primary', f); b.disabled = true; b.textContent = 'Connecting';
    try { await connect(f.elements.key.value); $('#dlg').close(); toast('Connected. Your devices now stay the same.'); }
    finally { b.disabled = false; b.textContent = 'Connect'; }
  },
};
const SYNC_ACTS = {
  sync: () => openSync(),
  syncnow: async () => { await sync(); if ($('#dlg').open) openSync(); },
  device: () => {
    $('#device').innerHTML = `<div class="qr">${QR.svg(deviceLink(Sync.key))}</div><p class="hint">Scan this with the phone camera. Do not share it or post a photo of it: it opens your data.</p><button type="button" class="link lit" data-act="copylink">Copy the link instead</button>`;
    $('[data-act=device]').hidden = true;
  },
  copylink: async () => { try { await navigator.clipboard.writeText(deviceLink(Sync.key)); toast('Link copied.'); } catch { toast('Could not copy. Scan the code.', { bad: true }); } },
  unlink: () => {
    if (!confirm('Stop syncing this device? The entries already on it stay.')) return;
    Sync.key = null; Sync.state = Sync.error = ''; keep('finapp.key', null); forget(); $('#dlg').close(); drawSync();
  },
};
function startSync() {
  Sync.key = kept('finapp.key');
  // The storage was renamed on GitHub in January 2027. The key still opens it.
  if (Sync.key?.repo.endsWith('/finapp-data')) { Sync.key.repo = Sync.key.repo.replace(/finapp-data$/, STORE); keep('finapp.key', Sync.key); }
  drawSync();
  sync();
  setInterval(() => { if (!document.hidden) sync(); }, 60000);
  addEventListener('online', () => sync());
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
}
