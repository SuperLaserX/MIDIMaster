// Demo mode: a Blofeld in memory, answering as its own program does (tests/waldorf-blofeld-emu.test.js). It is in Multi Mode.

import * as X from './waldorf-blofeld-codec.js';
import { CATEGORIES } from './waldorf-blofeld-params.js';

const rename = (d, at, text) => { for (let i = 0; i < 16; i++) d[at + i] = text.charCodeAt(i) || 32; return d; };
const KINDS = [
  // name, category, bytes
  ['Saw brass', 'Poly', { 8: 2, 24: 2, 40: 2, 19: 70, 63: 100, 65: 80, 78: 60, 80: 20, 87: 90, 199: 30, 201: 70, 202: 60, 128: 1, 129: 40, 130: 20 }],
  ['Pulse bass', 'Bass', { 8: 1, 9: 70, 17: 40, 24: 1, 63: 90, 58: 1, 78: 34, 80: 60, 87: 100, 201: 50, 202: 10 }],
  ['Glass table', 'Keys', { 8: 37, 24: 9, 63: 70, 78: 90, 213: 80, 214: 30, 144: 6, 145: 30, 149: 60 }],
  ['Vocal pad', 'Pad', { 8: 34, 24: 23, 19: 70, 63: 110, 77: 2, 78: 80, 211: 70, 217: 80, 144: 8, 145: 60 }],
];
export function demoSound(n) {
  const [name, category, bytes] = KINDS[n % KINDS.length];
  const d = X.initSound();
  for (const [b, v] of Object.entries(bytes)) d[b] = v;
  d[161] = 30 + (n % 70); d[78] = Math.min(127, d[78] + (n % 9) * 4);
  d[X.AT.category] = CATEGORIES.indexOf(category);
  return X.cleanSound(rename(d, X.AT.name, `${name} ${Math.floor(n / KINDS.length) + 1}`));
}

/** multiMode: as the unit's own Multi Mode setting. */
export function simulate({ multiMode = true, version = '1.24' } = {}) {
  const st = {
    version, bank: 0,
    sounds: Array.from({ length: X.BANKS * X.COUNT }, (_, n) => demoSound(n)),
    multis: Array.from({ length: X.COUNT }, (_, n) => {
      const d = rename(X.initMulti(), 0, `Demo multi ${n + 1}`);
      for (let i = 0; i < X.PARTS; i++) { const b = X.partAt(i); d[b] = i % 3; d[b + 1] = (n + 5 * i) % X.COUNT; d[b + 3] = 34 + 20 * (i % 4); d[b + 7] = i + 2; if (i > 3) d[b + 12] |= 0x40; }
      return d;
    }),
    global: X.initGlobal(), waves: new Map(), parts: [], multi: null,
  };
  st.global[X.AT.mode] = multiMode ? 1 : 0;
  const { AT } = X;
  const load = (i, b, n) => { st.parts[i] = Uint8Array.from(st.sounds[X.COUNT * b + n]); };
  const useMulti = (d) => { st.multi = Uint8Array.from(d); for (let i = 0; i < X.PARTS; i++) load(i, d[X.partAt(i)], d[X.partAt(i) + 1]); };
  st.useMulti = useMulti;
  useMulti(st.multis[0]);
  if (!multiMode) for (let i = 0; i < X.PARTS; i++) load(i, 0, 0);

  function handle(raw) {
    const [status, ch] = [raw[0] & 0xf0, raw[0] & 15];
    const own = st.global[AT.channel];
    if (status === 0xb0 && (raw[1] === 0 || raw[1] === 32)) { st.bank = raw[2]; return null; }
    if (status === 0xc0) {
      if (st.global[AT.mode] || (own && own - 1 !== ch) || st.bank >= X.BANKS) return null;
      load(0, st.bank, raw[1]); st.global[AT.sounds] = st.bank; st.global[AT.sounds + 1] = raw[1];
      return null;
    }
    const id = st.global[AT.id];
    if (raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 1) return [[0xf0, 0x7e, id, 6, 2, 0x3e, 0x13, 0, 0, 0, ...Array.from(st.version, (c) => c.charCodeAt(0)), 0xf7]];
    const m = X.parse(raw);
    if (!m || (m.dev !== 0x7f && m.dev !== id)) return null;
    const [b, n] = m.at;
    const place = b < X.BANKS ? X.COUNT * b + n : -1;
    switch (m.id) {
      case X.ID.globalReq: return [X.frame(id, X.ID.global, [], Array.from(st.global))];
      case X.ID.soundReq: {
        const d = b === X.EDIT ? st.parts[n & 15] : st.sounds[place];
        return d ? [X.frame(id, X.ID.sound, [b, n], Array.from(d))] : null;
      }
      case X.ID.multiReq: return b === 0 ? [X.frame(id, X.ID.multi, [b, n], Array.from(st.multis[n]))] : null;
      case X.ID.sound: if (b === X.EDIT) st.parts[n & 15] = X.cleanSound(m.data); else if (place >= 0) st.sounds[place] = X.cleanSound(m.data); return null;
      case X.ID.multi: if (b === X.EDIT) { if (st.global[AT.mode]) useMulti(X.cleanMulti(m.data)); } else if (b === 0) st.multis[n] = X.cleanMulti(m.data); return null;
      case X.ID.global: st.global.set(m.data); return null;
      case X.ID.param: { const p = (m.data[1] << 7) | m.data[2]; if (p < X.SOUND) st.parts[b & 15][p] = m.data[3]; return null; }
      case X.ID.wave: { // in order from wave 0, else the table is not taken
        const w = n === 0 ? [] : st.waves.get(b);
        if (w?.length === n) { w.push(m.data); st.waves.set(b, w); }
        return null;
      }
      default: return null;
    }
  }
  return { state: st, handle };
}
