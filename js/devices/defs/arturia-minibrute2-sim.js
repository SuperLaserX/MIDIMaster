// The demo MiniBrute 2 / 2S: its messages as its program 1.0.18 answers them, its one bank in memory included (compared with it by
// tests/arturia-minibrute-2.test.js); sequences of our own.
import * as X from './arturia-minibrute2-codec.js';
import { initSettings } from './arturia-minibrute2-params.js';

const STORE_MS = 20000;
function line(m, tempo, notes, change) {
  const d = X.initSequence(); d[0] = (tempo * 100) >> 8; d[1] = (tempo * 100) & 255;
  for (let t = 0; t < 3; t++) d[X.trackAt('length', t)] = notes.length;
  notes.forEach((n, i) => { if (n) { d[X.stepAt('note', i)] = n; d[X.stepAt('on0', i)] = 1; d[X.stepAt('on1', i)] = 1; d[X.stepAt('value1', i)] = i % 4 ? 84 : 112; } });
  change?.(d, m);
  return d;
}
const demo = (m) => [
  line(m, 118, [36, 0, 48, 36, 0, 39, 41, 0, 36, 0, 48, 46, 0, 43, 41, 39], (d) => { d[X.stepAt('gate', 5)] = 100; d[X.stepAt('slide', 6)] = 30; }),
  line(m, 104, [48, 0, 0, 55, 0, 0, 58, 0, 60, 0, 0, 58, 0, 55, 0, 53], (d) => { d[X.P.swing] = 58; for (let i = 0; i < 16; i += 2) { d[X.stepAt('on2', i)] = 1; d[X.stepAt('value2', i)] = i * 8; } }),
  line(m, 126, [33, 33, 0, 45, 33, 0, 43, 45], (d, k) => { d[X.stepAt('repeat', 3)] = 3; if (k.s) { d[X.trackAt('type', 2)] = X.TYPE.lfo; for (let i = 0; i < 64; i++) d[X.stepAt('second2', i)] = 60; d[X.stepAt('on2', 0)] = 1; d[X.stepAt('value2', 0)] = 105; } }),
];

export function simulate(m) {
  const st = { stored: new Map(demo(m).map((d, i) => [i, d])), settings: initSettings(), bank: 0, own: 0, slots: [], last: 0, remote: false };
  const fresh = () => ({ data: X.initSequence(), used: false });
  const load = (b) => { st.bank = b; st.slots = Array.from({ length: X.COUNT }, (_x, i) => { const d = st.stored.get(b * X.COUNT + i); return d ? { data: Uint8Array.from(d), used: true } : fresh(); }); };
  const store = () => st.slots.forEach((x, i) => { if (x.used) st.stored.set(st.bank * X.COUNT + i, Uint8Array.from(x.data)); });
  const select = (b) => { if (b !== st.bank) { store(); load(b); } };
  const leave = () => { if (st.remote) { store(); load(st.own); st.remote = false; } };
  const busy = () => { if (st.remote && Date.now() - st.last > STORE_MS) leave(); if (!st.remote) { st.own = st.bank; st.remote = true; } st.last = Date.now(); };
  const ACK = X.message(0x1c, 0);
  load(0);
  return {
    state: st, stored: (k) => st.stored.get(k) ?? X.initSequence(), leave,
    handle(raw) {
      if (raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 1) return [[0xf0, 0x7e, 0x7f, 6, 2, 0, 0x20, 0x6b, 4, 0, 4, 1, 0x49, 0x12, 0, 1, 0xf7]];
      if (!X.isOwn(raw)) return [];
      if (raw[6] === 0x01 && raw[8] === 0x41) return [X.setSetting(raw[9], st.settings[raw[9]]), ACK];
      const set = X.settingOf(raw), bank = X.bankOf(raw);
      if (set) { [st.settings[set[0]]] = [set[1]]; return []; }
      if (bank !== null) { busy(); select(bank); return raw[6] === 0x0b ? [X.message(0x0c, 0, 0x5f, 0, raw[10], 1, 0x20), ACK] : [ACK]; }
      if (raw[6] === 0x0b) {
        busy();
        const n = raw[9], slot = st.slots[raw[11] - 1], idx = Array.from(raw.slice(12, 11 + n)), p = X.PIECES.find((x) => x.param === raw[8] && x.idx.join() === idx.join());
        const values = !slot ? null : raw[8] === 0x7a ? [slot.used ? 1 : 0] : p?.get(slot.data);
        return values ? [X.message(0x0c, 0, ...Array.from(raw.slice(8, 11 + n)), values.length, ...values), ACK] : [ACK];
      }
      const x = X.pieceOf(raw);
      if (x) { busy(); const slot = st.slots[x.index]; if (x.used !== undefined) slot.used = x.used; else x.piece.put(slot.data, x.values); return [ACK]; }
      return [];
    },
  };
}
