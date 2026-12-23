// Demo mode: a Microwave II / XT in memory, answering as the unit's own program does (tests/waldorf-microwave2-emu.test.js).

import * as X from './waldorf-microwave2-codec.js';
import { TABLE_NAMES } from './waldorf-microwave2-params.js';

const rename = (d, at, text) => { for (let i = 0; i < 16; i++) d[at + i] = text.charCodeAt(i) || 32; return d; };

function demoSound(n) {
  const d = X.initSound();
  const t = n % TABLE_NAMES.length;
  rename(d, 240, `${TABLE_NAMES[t]} ${'AB'[n >> 7]}${(n % 128) + 1}`);
  d[25] = t; d[26] = (7 * n) % 61; d[36] = (11 * n) % 61; d[62] = 50 + (n % 7) * 11; d[63] = (n * 5) % 60; d[64] = n % 5; d[14] = 66;
  d[119] = n % 4 ? 0 : 60; d[122] = 30 + (n % 64); d[76] = n % 7; d[81] = 40; d[83] = 60; d[86] = 50;
  return d;
}

export function simulate({ xt = false } = {}) {
  const st = {
    mode: 0, number: 0, multiNumber: 0,
    sounds: Array.from({ length: 256 }, (_, n) => demoSound(n)),
    multis: Array.from({ length: 128 }, (_, n) => {
      const d = rename(X.initMulti(), 16, `Demo multi ${n + 1}`);
      for (let i = 0; i < 8; i++) { const b = X.instAt(i); d[b + 1] = (n + 5 * i) % 128; d[b + 2] = i + 2; d[b + 7] = i < 4 ? 1 : 0; d[b + 8] = 34 + 20 * (i % 4); }
      return d;
    }),
    global: X.initGlobal(),
    tables: Array.from({ length: 32 }, (_, t) => { const l = new Array(X.POSITIONS).fill(X.NO_WAVE); l[0] = 1000 + 2 * t; l[60] = 1001 + 2 * t; return l; }),
    waves: new Map(),
    version: '2.33', model: xt ? 3 : 0,
  };
  const shape = (n) => Uint8Array.from({ length: 64 }, (_, i) => { const p = ((i + 0.5) / 128) * 2 * Math.PI; return 128 + Math.round(90 * Math.sin(p) + 34 * Math.sin((2 + (n % 9)) * p)); });
  for (let n = 0; n < X.ROM_WAVES; n++) st.waves.set(n, shape(n));
  for (let n = 0; n < X.USER_WAVES; n++) st.waves.set(X.USER_WAVE + n, shape(n));
  st.sound = Uint8Array.from(st.sounds[0]);
  const partSound = (i) => Uint8Array.from(st.sounds[(st.multi[X.instAt(i)] << 7) | st.multi[X.instAt(i) + 1]]);
  const useMulti = (d) => { st.multi = Uint8Array.from(d); st.parts = Array.from({ length: 8 }, (_, i) => partSound(i)); };
  useMulti(st.multis[0]);
  let bank = 0;

  function handle(raw) {
    if ((raw[0] & 0xf0) === 0xb0 && raw[1] === 32) { bank = raw[2] & 1; return null; }
    if ((raw[0] & 0xf0) === 0xc0) {
      const ch = st.global[4];
      if (ch > 1 && ch - 2 !== (raw[0] & 15)) return null;
      if (!st.mode) { st.number = (bank << 7) | raw[1]; st.sound = Uint8Array.from(st.sounds[st.number]); } else if (st.global[5]) { st.multiNumber = raw[1]; useMulti(st.multis[raw[1]]); }
      return null;
    }
    const own = st.global[6];
    if (raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 1) return [[0xf0, 0x7e, own, 6, 2, 0x3e, 0x0e, 0, st.model, 0, ...Array.from(st.version, (c) => c.charCodeAt(0)), 0xf7]];
    const m = X.parse(raw);
    if (!m || (m.dev !== 0x7f && m.dev !== own)) return null;
    const d = m.data;
    const out = (id, data) => [X.frame(own, id, Array.from(data))];
    const [b, n] = d;
    switch (m.id) {
      case X.ID.soundReq: {
        if (b === 0x20) return out(X.ID.sound, [b, n, ...(st.mode ? st.parts[0] : st.sound)]); // Multi mode: the instrument chosen on the unit
        if (b === 0x30) return st.mode && n < 8 ? out(X.ID.sound, [b, n, ...st.parts[n]]) : null;
        if (b === 0x10) return out(X.ID.sound, [b, n, ...st.sounds.flatMap((x) => Array.from(x))]);
        return b < 2 ? out(X.ID.sound, [b, n, ...st.sounds[(b << 7) | n]]) : null;
      }
      case X.ID.multiReq:
        if (b === 0x20) return out(X.ID.multi, [b, n, ...st.multi]);
        if (b === 0x10) return out(X.ID.multi, [b, n, ...st.multis.flatMap((x) => Array.from(x))]);
        return b ? null : out(X.ID.multi, [b, n, ...st.multis[n]]);
      case X.ID.waveReq: { const w = st.waves.get(X.numberAt(d)); return w ? [X.M.wave(own, X.numberAt(d), w)] : null; }
      case X.ID.tableReq: return n >= X.USER_TABLE ? [X.M.table(own, n, st.tables[n - X.USER_TABLE])] : null;
      case X.ID.globalReq: return out(X.ID.global, st.global);
      case X.ID.modeReq: return [[0xf0, 0x3e, 0x0e, own, X.ID.mode, st.mode, 0xf7]];
      case X.ID.mode: st.mode = d[0] & 1; return null;
      case X.ID.sound:
        for (const [at, x] of X.partsOf(m)) { if (at !== null) st.sounds[at] = Uint8Array.from(x); else if (b === 0x20) { if (!st.mode) st.sound = Uint8Array.from(x); } else if (b === 0x30 && n < 8) st.parts[n] = Uint8Array.from(x); }
        return null;
      case X.ID.multi:
        for (const [at, x] of X.partsOf(m)) { if (at !== null) st.multis[at] = Uint8Array.from(x); else useMulti(x); }
        return null;
      case X.ID.wave: { const w = X.numberAt(d); if (w >= X.USER_WAVE && X.isWave(w)) st.waves.set(w, X.waveBytes(d.slice(2))); return null; }
      case X.ID.table: if (n >= X.USER_TABLE) st.tables[n - X.USER_TABLE] = X.positionsFrom(d.slice(2)); return null;
      case X.ID.global: st.global = Uint8Array.from(d); return null;
      case X.ID.globalParam: if (d[0] < X.GLOBAL) st.global[d[0]] = d[1]; return null;
      case X.ID.soundParam: if (st.global[27] && d[0] < 8) (st.mode ? st.parts[d[0]] : st.sound)[(d[1] << 7) | d[2]] = d[3]; return null;
      case X.ID.multiParam:
        if (!st.mode || !st.global[27]) return null;
        if (d[0] === 0x20) st.multi[d[1]] = d[2];
        else if (d[0] < 8 && d[1] < 28) { st.multi[X.instAt(d[0]) + d[1]] = d[2]; if (d[1] < 2) st.parts[d[0]] = partSound(d[0]); }
        return null;
      default: return null;
    }
  }
  return { state: st, handle };
}
