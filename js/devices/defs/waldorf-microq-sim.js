// Demo mode: a Micro Q (rack, no memory card) in memory, answering as its own program does (tests/waldorf-microq-emu.test.js).

import * as X from './waldorf-microq-codec.js';

const rename = (d, at, text) => { for (let i = 0; i < 16; i++) d[at + i] = text.charCodeAt(i) || 32; return d; };
const KINDS = [
  // name, category, bytes
  ['Saw brass', 'Poly', { 8: 2, 24: 2, 40: 2, 63: 100, 65: 80, 78: 60, 80: 20, 87: 90, 199: 30, 201: 70, 202: 60, 128: 1, 129: 40 }],
  ['Pulse bass', 'Bass', { 8: 1, 9: 70, 17: 40, 24: 1, 63: 90, 58: 1, 78: 34, 80: 60, 87: 100, 201: 50, 202: 10 }],
  ['Soft pad', 'Pad ', { 8: 3, 24: 2, 19: 70, 63: 110, 77: 2, 78: 80, 211: 70, 217: 80, 144: 8, 145: 60 }],
  ['Alt wave keys', 'Keys', { 8: 5, 24: 6, 63: 70, 78: 90, 209: 64, 213: 80, 214: 30, 144: 7, 145: 30 }],
];
function demoSound(n) {
  const [name, category, bytes] = KINDS[n % KINDS.length];
  const d = X.initSound();
  for (const [b, v] of Object.entries(bytes)) d[b] = v;
  d[161] = 30 + (n % 70); d[78] = Math.min(127, d[78] + (n % 9) * 4);
  rename(d, 363, `${name} ${Math.floor(n / KINDS.length) + 1}`);
  for (let i = 0; i < 4; i++) d[379 + i] = category.charCodeAt(i);
  return X.cleanSound(d);
}

export function simulate() {
  const st = {
    mode: 0, inst: 0, version: '2.23', loseStores: 0, // stores to lose, as when the unit tidies its flash memory
    sounds: Array.from({ length: 300 }, (_, n) => demoSound(n)),
    multis: Array.from({ length: 100 }, (_, n) => {
      const d = rename(X.initMulti(), 16, `Demo multi ${n + 1}`);
      for (let i = 0; i < X.INSTRUMENTS; i++) { const b = X.instAt(i); d[b] = i % 3; d[b + 1] = (n + 5 * i) % 100; d[b + 7] = i < 4 ? 1 : 0; d[b + 8] = 34 + 20 * (i % 4); }
      if (n % 4 === 3) { d[X.instAt(3)] = 4; d[X.instAt(3) + 1] = n % 20; }
      return d;
    }),
    drums: Array.from({ length: 20 }, (_, n) => rename(X.initDrum(), 368, `Demo drums ${n + 1}`)),
    global: X.initGlobal(),
  };
  st.sound = Uint8Array.from(st.sounds[0]);
  const blank = () => new Uint8Array(X.DRUM);
  function loadPart(i) {
    const b = X.instAt(i); const [bank, n] = [st.multi[b], st.multi[b + 1]];
    if (bank === 4 && n < 20) { st.drum = Uint8Array.from(st.drums[n]); st.drumPart = i; return; }
    if (st.drumPart === i) st.drumPart = -1;
    if (bank < 3) st.parts[i] = Uint8Array.from(st.sounds[100 * bank + n]);
  }
  const useMulti = (d) => { st.multi = Uint8Array.from(d); st.drum = blank(); st.drumPart = -1; st.parts ??= Array.from({ length: X.INSTRUMENTS }, () => X.initSound()); for (let i = 0; i < X.INSTRUMENTS; i++) loadPart(i); };
  useMulti(st.multis[0]);
  let bank = 0;
  const clip = (v, [a, b]) => Math.max(a, Math.min(b, v));
  const edited = () => (st.mode ? st.parts[st.inst] : st.sound);

  function handle(raw) {
    const ch = st.global[24];
    if ((raw[0] & 0xf0) === 0xb0 && raw[1] === 32) { bank = Math.min(3, raw[2]); return null; }
    if ((raw[0] & 0xf0) === 0xc0) {
      if (st.mode || !st.global[57] || (ch && ch - 1 !== (raw[0] & 15))) return null;
      const n = 100 * (st.global[57] === 2 ? bank : st.global[17]) + raw[1];
      if (raw[1] < 100 && n < 300) { st.sound = Uint8Array.from(st.sounds[n]); st.global[17] = Math.floor(n / 100); st.global[18] = n % 100; }
      return null;
    }
    const own = st.global[25];
    if (raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 1) return [[0xf0, 0x7e, own, 6, 2, 0x3e, 0x10, 0, 0, 0, ...Array.from(st.version, (c) => c.charCodeAt(0)), 0xf7]];
    const m = X.parse(raw);
    if (!m || (m.dev !== 0x7f && m.dev !== own)) return null;
    const d = m.data;
    const [b, n] = d;
    const out = (id, x) => [X.frame(own, id, [b, n, ...x])];
    if ([X.ID.sound, X.ID.multi, X.ID.drum].includes(m.id) && b < 0x20 && st.loseStores > 0) { st.loseStores--; return null; }
    const was = st.mode;
    if ([X.ID.multiReq, X.ID.multi, X.ID.multiParam].includes(m.id)) st.mode = 1; // any multi message
    switch (m.id) {
      case X.ID.soundReq:
        if (b === 0x20) return out(X.ID.sound, edited());
        if (b === 0x30 && n < 16) return out(X.ID.sound, st.parts[n]);
        return b < 3 && n < 100 ? out(X.ID.sound, st.sounds[100 * b + n]) : null;
      case X.ID.multiReq:
        // straight from Sound mode, instruments 2-4 are not there yet
        if (b === 0x20) return out(X.ID.multi, was ? st.multi : st.multi.map((v, i) => ([54, 55, 76, 77, 98, 99].includes(i) ? 0 : v)));
        if (b === 1 && n < 10) return out(X.ID.multi, X.initMulti());
        return !b && n < 100 ? out(X.ID.multi, st.multis[n]) : null;
      case X.ID.drumReq:
        if (b === 0x20) return out(X.ID.drum, st.drum);
        if (b === 1 && n < 10) return out(X.ID.drum, X.initDrum());
        return !b && n < 20 ? out(X.ID.drum, st.drums[n]) : null;
      case X.ID.globalReq: { const g = Uint8Array.from(st.global); g[20] = st.inst; g[21] = st.mode; return [X.frame(own, X.ID.global, Array.from(g))]; }
      case X.ID.modeReq: return [X.frame(own, X.ID.mode, [st.mode | (st.inst << 1)])];
      case X.ID.mode: st.mode = b & 1; st.inst = (b >> 1) & 15; return null;
      case X.ID.sound:
        if (b === 0x20) { if (st.mode) st.parts[st.inst] = Uint8Array.from(d.slice(2)); else st.sound = Uint8Array.from(d.slice(2)); } else if (b === 0x30 && n < 16) st.parts[n] = Uint8Array.from(d.slice(2)); else if (b < 3 && n < 100) st.sounds[100 * b + n] = Uint8Array.from(d.slice(2));
        return null;
      case X.ID.multi: if (b === 0x20) useMulti(d.slice(2)); else if (!b && n < 100) st.multis[n] = Uint8Array.from(d.slice(2)); return null;
      case X.ID.drum: if (b === 0x20) { if (st.drumPart >= 0) st.drum = Uint8Array.from(d.slice(2)); } else if (!b && n < 20) st.drums[n] = Uint8Array.from(d.slice(2)); return null;
      case X.ID.global: if (d[0] === 0x31) { st.global = Uint8Array.from(d); st.inst = d[20] & 15; st.mode = d[21] & 1; } return null;
      case X.ID.soundParam: {
        const p = X.paramAt(d.slice(1));
        // in Multi mode effect 1 of instruments 1-4 and effect 2 of the linked one only
        const deaf = st.mode && p >= 128 && p < 160 && (p < 144 ? b > 3 : b !== st.global[35] - 1);
        if (b < 16 && p < X.SOUND && !deaf) {
          const v = p === 58 ? d[3] : clip(d[3], X.soundCheck(p));
          (st.mode ? st.parts[b] : st.sound)[p] = v;
          const k = p >= 128 && p < 160 ? p + 160 : p >= 311 && p < 359 ? p + 9 : -1; // the effects and arpeggiator of a playing drum map
          if (st.mode && b === st.drumPart && k > 0) st.drum[k] = v;
        }
        return null;
      }
      case X.ID.multiParam: { const p = X.paramAt(d); if (p < X.MULTI) { 
        const v = clip(d[2], X.multiCheck(p)); const [i, o] = [Math.floor((p - 32) / 22), (p - 32) % 22];
        st.multi[p] = v;
        if (p >= 32 && o < 2) for (const k of new Set([i, st.inst])) { st.multi[X.instAt(k) + o] = v; loadPart(k); } // the chosen instrument takes it too
        } return null; }
      case X.ID.drumParam: { const p = X.paramAt(d); if ((p < 288 || (p > 367 && p < X.DRUM)) && st.drumPart >= 0) st.drum[p] = d[3]; return null; }
      case X.ID.globalParam: { const p = X.paramAt(d); if (p < X.GLOBAL && ![0, 13].includes(p)) st.global[p] = clip(d[2], X.globalCheck(p)); return null; }
      default: return null;
    }
  }
  return { state: st, handle };
}
