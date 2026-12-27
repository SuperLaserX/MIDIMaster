// The demo DrumBrute: its messages as its program 1.2.1 answers them, its one pattern buffer included (compared with it by
// tests/arturia-drumbrute.test.js); beats of our own.
import * as X from './arturia-drumbrute-codec.js';
import { initSettings, PER_QUARTER } from './arturia-drumbrute-params.js';

function beat(tempo, last, rows, change) {
  const d = X.initPattern(); d[0] = (tempo * 100) >> 8; d[1] = (tempo * 100) & 255;
  for (let t = 0; t < X.TRACKS; t++) d[X.trackAt('last', t)] = last;
  for (const [t, vel, ...steps] of rows) for (const i of steps) { d[X.stepAt('on', t, i - 1)] = 1; d[X.stepAt('velocity', t, i - 1)] = vel; }
  change?.(d);
  return d;
}
const DEMO = [
  beat(120, 16, [[0, 120, 1, 5, 9, 13], [3, 110, 5, 13], [6, 80, 3, 7, 11, 15], [15, 60, 2, 6, 10, 14]]),
  beat(96, 16, [[0, 120, 1, 8, 11], [2, 115, 5, 13], [6, 90, 1, 3, 5, 7, 9, 11, 13, 15], [7, 100, 16]], (d) => { d[X.P.swing] = 58; d[X.stepAt('repeat', 6, 14)] = 3; d[X.stepAt('shift', 2, 12)] = 56; }),
  beat(132, 32, [[1, 120, 1, 7, 17, 23, 27], [4, 95, 4, 12, 20, 28], [8, 100, 3, 11, 19], [9, 110, 29, 31], [16, 85, 32]]),
];

export function simulate() {
  const st = { patterns: new Map(DEMO.map((d, i) => [i, d])), settings: initSettings(), buffer: X.initPattern(), at: null, dirty: false, last: 0, playing: false };
  const stored = (k) => st.patterns.get(k) ?? X.initPattern();
  const store = () => { if (st.dirty && st.at !== null) st.patterns.set(st.at, Uint8Array.from(st.buffer)); st.dirty = false; };
  const busy = () => { if (Date.now() - st.last > 500) { store(); st.at = null; } st.last = Date.now(); };
  const ACK = X.message(0x1c, 0);
  const keyIn = (bank, pattern) => { const b = bank - 0x1a, p = pattern - 1; return b >= 0 && b < X.BANKS && p >= 0 && p < X.COUNT ? b * X.COUNT + p : null; };
  function toWrite(key) { busy(); if (st.at !== key) { store(); st.at = key; } st.dirty = true; }
  return {
    state: st, stored, flush() { store(); st.at = null; }, ticksPerStep: () => 24 / PER_QUARTER[stored(0)[X.P.division]],
    handle(raw) {
      if (raw[0] === 0xfa || raw[0] === 0xfb) { st.playing = true; return []; }
      if (raw[0] === 0xfc) { st.playing = false; return []; }
      if (raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 1) return [[0xf0, 0x7e, 0x7f, 6, 2, 0, 0x20, 0x6b, 5, 0, 1, 1, 0, 1, 2, 1, 0xf7]];
      if (!X.isOwn(raw)) return [];
      if (raw[6] === 0x01 && raw[8] === 0x41) return [X.setSetting(raw[9], st.settings[raw[9]]), ACK];
      const set = X.settingOf(raw);
      if (set) { [st.settings[set[0]]] = [set[1]]; return []; }
      if (raw[6] === 0x0b) {
        const n = raw[9], key = keyIn(raw[10], raw[11]), idx = Array.from(raw.slice(12, 11 + n)), p = X.PIECES.find((x) => x.param === raw[8] && x.idx.join() === idx.join());
        if (key === null || !p) return [ACK];
        busy(); if (st.at !== key) { st.buffer = Uint8Array.from(stored(key)); st.at = key; }
        return [X.message(0x0c, 0, ...Array.from(raw.slice(8, 11 + n)), p.count, ...p.get(st.buffer)), ACK];
      }
      const piece = X.pieceOf(raw);
      if (piece) { toWrite(piece.bank * X.COUNT + piece.index); piece.piece.put(st.buffer, piece.values); return [ACK]; }
      if (raw[6] === 0x21 && raw[8] === 0x65) { const key = keyIn(raw[9], raw[10]); if (key !== null) { toWrite(key); st.buffer[X.P.poly] = raw[11] ? 1 : 0; } return [ACK]; }
      return [];
    },
  };
}
