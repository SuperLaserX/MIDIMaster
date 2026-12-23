// Demo mode: a Hydrasynth in memory. It answers as OS 2.2.0 does (tests/asm-hydrasynth-emu.test.js): long messages in pieces,
// the next one only after 17.

import * as X from './asm-hydrasynth-codec.js';
import { L, FX } from './asm-hydrasynth-data.js';
import { applyNrpn, effectStart, moduleOf } from './asm-hydrasynth-params.js';
import { initMulti, multiFrom, MULTI_NAME, MULTI_BANKS } from './asm-hydrasynth-multi.js';

const NAMES = ['Glass Tide', 'Copper Bass', 'Slow Bloom', 'Night Train', 'Paper Bells', 'Wide Saws', 'Hollow Reed', 'Pulse Garden'];
export function putName(d, text, at = X.NAME_AT) { for (let i = 0; i < X.NAME_LENGTH + 1; i++) d[at + i] = i < X.NAME_LENGTH ? text.charCodeAt(i) || 0 : 0; return d; }

function demoPatch(n, ribbon) {
  const d = X.initPatch(ribbon);
  putName(d, `${NAMES[n % 8]} ${1 + (n >> 3)}`);
  X.setWord(d, 2, n); d[X.CATEGORY_AT] = [0, 2, 13, 16, 14, 11, 17, 15][n % 8]; X.setWord(d, X.COLOUR_AT, 1 + (n % 32));
  X.set(d, 29, (n * 7) % L.WAVES.length); X.set(d, 43, (n * 11) % L.WAVES.length); X.set(d, 126, n % 3 ? 700 : 0);
  X.set(d, 143, 300 + ((n * 37) % 700)); X.set(d, 146, 600); X.set(d, 228, 400); X.set(d, 241, (n % 4) * 120); X.set(d, 244, 350);
  X.set(d, 60, n % 8); X.set(d, 66, n % 2 ? 512 : 0); X.set(d, 187, 256);
  if (n % 4 === 1) { X.set(d, 28, 1); for (let i = 0; i < 8; i++) X.set(d, 34 + i, i ? 2 + ((n + 9 * i) % L.WAVES.length) : n % 200); }
  effectStart(d, 164, n % (FX.length + 1), 0);
  if (n % 5 === 2) { X.set(d, 297, 10); X.set(d, 305, 16); for (let i = 0; i < 64; i++) X.set(d, i < 8 ? 308 + i : 791 + i, 512 + 40 * ((i * 7) % 12)); }
  for (const [i, src, dst, dep] of [[0, 6, 19, 512 + 8 * (n % 4)], [1, 22, 88, 700]]) { X.setWord(d, X.MATRIX.source + 2 * i, src); X.setWord(d, X.MATRIX.target + 2 * i, dst); X.setWord(d, X.MATRIX.module + 2 * i, moduleOf(dst)); X.setWord(d, X.MATRIX.depth + 2 * i, dep); }
  return d;
}

export function simulate({ banks = X.BANKS, favourites = 32, ribbon = false } = {}) {
  const deluxe = banks > X.BANKS;
  const cache = new Map();
  const patch = (n) => { if (!cache.has(n)) { const d = demoPatch(n, ribbon); if (deluxe) for (let i = 1122; i < 1130; i++) X.set(d, i, 128); cache.set(n, d); } return cache.get(n); };
  const multis = new Map();
  const multi = (n) => { if (!multis.has(n)) { const d = MULTI_NAME.set(initMulti(), `${NAMES[n % 8]} / ${NAMES[(n + 3) % 8].split(' ')[0]}`.slice(0, 16)); X.setWord(d, 0, n); d[21] = n % 2; multis.set(n, d); } return multis.get(n); };
  const st = {
    patch, multi, number: 0, edit: Uint8Array.from(patch(0)), stored: [],
    favourites: Array.from({ length: favourites }, (_, i) => i),
    scales: Array.from({ length: 32 }, (_, n) => putName(new Uint8Array(X.SCALE), `Micro#${n + 1}`, 0)),
  };
  let out = null; // the pieces still to go, one per 17
  let into = []; // the pieces coming in
  let nrpn = {};
  const reply = (body) => { const l = X.messages(body); if (l.length < 2) return l; out = l; return [l[0]]; };

  function run(cmd, d) {
    const [a, b] = d;
    const here = a < banks && b < X.SLOTS;
    const list = (l) => l.flatMap((d, i) => [...(i ? [58] : []), ...d]);
    switch (cmd) {
      case X.CMD.hello: return reply([1, 0, ...Array.from(Array.from({ length: banks }, (_, i) => X.bankName(i)).join(':'), (c) => c.charCodeAt(0)), 0]);
      case X.CMD.version: return reply([0x29, 0, 0xdc, 0, deluxe ? 3 : 4]);
      case X.CMD.names:
        if (deluxe && a >= 128 && a < 128 + MULTI_BANKS) return reply([3, 0, a, ...list(Array.from({ length: X.SLOTS }, (_, i) => multi(X.SLOTS * (a - 128) + i).slice(2, 19)))]);
        return a < banks ? reply([3, 0, a, ...list(Array.from({ length: X.SLOTS }, (_, i) => patch(X.SLOTS * a + i).slice(X.NAME_AT, X.NAME_AT + 17)))]) : null;
      case X.CMD.multi: return deluxe && a < MULTI_BANKS && b < X.SLOTS ? reply([0x21, 0, a, b, ...multi(X.SLOTS * a + b)]) : null;
      case X.CMD.setMulti: {
        const n = X.SLOTS * a + b; const m = deluxe && a < MULTI_BANKS && b < X.SLOTS ? multiFrom(d.slice(2)) : null; if (!m) return null;
        X.setWord(m, 0, n); multis.set(n, m);
        return reply([0x23, 0, a, b]);
      }
      case X.CMD.read: return here ? reply([5, 0, a, b, ...patch(X.SLOTS * a + b)]) : null;
      case X.CMD.write: {
        if (!here || d.length !== X.PATCH + 2) return null;
        const p = X.patchFrom(d.slice(2), deluxe ? 16 : 8); if (!p) return null;
        X.setWord(p, 2, X.SLOTS * a + b); cache.set(X.SLOTS * a + b, p);
        return reply([7, 0, a, b]);
      }
      case X.CMD.load: { const p = X.patchFrom(d, deluxe ? 16 : 8); if (p) st.edit = p; return reply([0x0b, 0]); }
      case X.CMD.select: if (!here) return null; st.number = X.SLOTS * a + b; st.edit = Uint8Array.from(patch(st.number)); return reply([0x0d, 0, a, b, b, 0]);
      case X.CMD.store: st.stored.push(a ?? 0); return reply([0x15, 0]);
      case X.CMD.favourites: return reply([0x1d, 0, ...st.favourites.flatMap((n) => [n & 255, n >> 8])]);
      case X.CMD.setFavourites: st.favourites = Array.from({ length: favourites }, (_, i) => d[2 * i] | (d[2 * i + 1] << 8)); return reply([0x1f, 0]);
      case X.CMD.scale: return a < 32 ? reply([0x25, 0, a, ...st.scales[a]]) : null;
      case X.CMD.setScale: if (a > 31 || d.length !== X.SCALE + 1) return null; st.scales[a] = d.slice(1); return reply([0x27, 0, a]);
      default: return null;
    }
  }

  function handle(raw) {
    if ((raw[0] & 0xf0) === 0xb0) {
      nrpn[raw[1]] = raw[2];
      if (raw[1] === 38) applyNrpn(st.edit, nrpn[99], nrpn[98], nrpn[6], raw[2]);
      return null;
    }
    const m = X.parse(raw);
    if (!m) return null;
    if (m.cmd === X.CMD.piece + 1) { const next = out?.[m.data[0] + 1]; return next ? [next] : null; }
    const p = X.pieceOf(m);
    if (!p) return run(m.cmd, m.data);
    const got = X.M.got(p.part, p.parts);
    if (p.part === 0) into = [];
    if (p.part !== into.length) return null;
    into.push(raw);
    if (p.part < p.parts - 1) return [got];
    const [w] = X.join(into); into = [];
    return [got, ...(run(w.cmd, w.data) || [])];
  }
  return { state: st, handle };
}
