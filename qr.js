/* A small QR code maker: text in, SVG out. Byte mode, lowest error correction, up to version 20. */
(function (root) {
  'use strict';
  const ECC = [0, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28];
  const BLOCKS = [0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8];
  const mul = (x, y) => { let z = 0; for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; } return z; };
  const raw = v => { let n = (16 * v + 128) * v + 64; if (v > 1) { const a = Math.floor(v / 7) + 2; n -= (25 * a - 10) * a - 55; if (v > 6) n -= 36; } return n; };
  const capacity = v => Math.floor(raw(v) / 8) - ECC[v] * BLOCKS[v];
  function divisor(n) {
    const r = Array(n).fill(0); r[n - 1] = 1;
    for (let i = 0, root = 1; i < n; i++, root = mul(root, 2)) for (let j = 0; j < n; j++) { r[j] = mul(r[j], root); if (j + 1 < n) r[j] ^= r[j + 1]; }
    return r;
  }
  function remainder(data, div) {
    const r = div.map(() => 0);
    for (const b of data) { const f = b ^ r.shift(); r.push(0); div.forEach((c, i) => { r[i] ^= mul(c, f); }); }
    return r;
  }
  function matrix(text) {
    const bytes = [...new TextEncoder().encode(text)];
    let v = 1;
    while (v <= 20 && 4 + (v < 10 ? 8 : 16) + bytes.length * 8 > capacity(v) * 8) v++;
    if (v > 20) throw new Error('Too long for a QR code.');
    const bits = [], put = (n, len) => { for (let i = len - 1; i >= 0; i--) bits.push((n >>> i) & 1); };
    put(4, 4); put(bytes.length, v < 10 ? 8 : 16); bytes.forEach(b => put(b, 8));
    const cap = capacity(v) * 8;
    put(0, Math.min(4, cap - bits.length)); put(0, (8 - bits.length % 8) % 8);
    for (let p = 0xec; bits.length < cap; p ^= 0xec ^ 0x11) put(p, 8);
    const data = []; for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
    // Blocks with their error correction, then woven together.
    const n = BLOCKS[v], total = Math.floor(raw(v) / 8), short = n - total % n, len = Math.floor(total / n), div = divisor(ECC[v]), blocks = [];
    for (let i = 0, k = 0; i < n; i++) { const d = data.slice(k, k += len - ECC[v] + (i < short ? 0 : 1)), e = remainder(d, div); if (i < short) d.push(null); blocks.push(d.concat(e)); }
    const all = []; for (let i = 0; i < blocks[0].length; i++) blocks.forEach(b => { if (b[i] !== null) all.push(b[i]); });
    const size = v * 4 + 17, m = Array.from({ length: size }, () => Array(size).fill(0)), fixed = m.map(r => r.map(() => false));
    const set = (x, y, on) => { m[y][x] = on ? 1 : 0; fixed[y][x] = true; };
    for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
    const finder = (cx, cy) => { for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) { const d = Math.max(Math.abs(x), Math.abs(y)), X = cx + x, Y = cy + y; if (X >= 0 && X < size && Y >= 0 && Y < size) set(X, Y, d !== 2 && d !== 4); } };
    finder(3, 3); finder(size - 4, 3); finder(3, size - 4);
    if (v > 1) {
      const a = Math.floor(v / 7) + 2, step = Math.floor((v * 8 + a * 3 + 5) / (a * 4 - 4)) * 2, at = [6];
      for (let p = size - 7; at.length < a; p -= step) at.splice(1, 0, p);
      at.forEach((x, i) => at.forEach((y, j) => { if ((i === 0 && j === 0) || (i === 0 && j === a - 1) || (i === a - 1 && j === 0)) return; for (let q = -2; q <= 2; q++) for (let p = -2; p <= 2; p++) set(x + p, y + q, Math.max(Math.abs(p), Math.abs(q)) !== 1); }));
    }
    const format = mask => {
      const d = (1 << 3) | mask; let r = d; for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
      const b = ((d << 10) | r) ^ 0x5412, bit = i => (b >>> i) & 1;
      for (let i = 0; i <= 5; i++) set(8, i, bit(i));
      set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
      for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
      for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
      for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
      set(8, size - 8, 1);
    };
    format(0);
    if (v >= 7) { let r = v; for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25); const b = (v << 12) | r; for (let i = 0; i < 18; i++) { const x = size - 11 + i % 3, y = Math.floor(i / 3); set(x, y, (b >>> i) & 1); set(y, x, (b >>> i) & 1); } }
    let k = 0;
    for (let right = size - 1; right >= 1; right -= 2) { if (right === 6) right = 5; for (let q = 0; q < size; q++) for (let j = 0; j < 2; j++) { const x = right - j, y = ((right + 1) & 2) === 0 ? size - 1 - q : q; if (!fixed[y][x] && k < all.length * 8) { m[y][x] = (all[k >>> 3] >>> (7 - (k & 7))) & 1; k++; } } }
    const MASKS = [(x, y) => (x + y) % 2, (x, y) => y % 2, x => x % 3, (x, y) => (x + y) % 3, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2, (x, y) => x * y % 2 + x * y % 3, (x, y) => (x * y % 2 + x * y % 3) % 2, (x, y) => ((x + y) % 2 + x * y % 3) % 2];
    const apply = i => m.forEach((r, y) => r.forEach((_, x) => { if (!fixed[y][x] && MASKS[i](x, y) === 0) r[x] ^= 1; }));
    const score = () => {
      let s = 0, dark = 0; const line = l => { let run = 1; for (let i = 1; i <= size; i++) { if (l[i] === l[i - 1]) run++; else { if (run >= 5) s += run - 2; run = 1; } } s += (l.join('').match(/(?=10111010000|00001011101)/g) || []).length * 40; };
      for (let i = 0; i < size; i++) { line(m[i]); line(m.map(r => r[i])); }
      m.forEach((r, y) => r.forEach((c, x) => { dark += c; if (y && x && c === r[x - 1] && c === m[y - 1][x] && c === m[y - 1][x - 1]) s += 3; }));
      return s + Math.floor(Math.abs(dark * 20 / (size * size) - 10)) * 10;
    };
    let best = 0, low = Infinity;
    for (let i = 0; i < 8; i++) { apply(i); format(i); const s = score(); if (s < low) { low = s; best = i; } apply(i); }
    apply(best); format(best);
    return m;
  }
  function svg(text) {
    const m = matrix(text), n = m.length + 8;
    return `<svg viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" role="img" aria-label="QR code"><path fill="#fff" d="M0 0h${n}v${n}H0z"/><path d="${m.map((r, y) => r.map((c, x) => c ? `M${x + 4} ${y + 4}h1v1h-1z` : '').join('')).join('')}"/></svg>`;
  }
  if (typeof module !== 'undefined') module.exports = { matrix, svg }; else root.QR = { matrix, svg };
})(typeof self !== 'undefined' ? self : this);
