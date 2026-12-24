// A simulated XBase 999 / 888 for the demo and the tests: it takes messages as their OS does in the emulator. That it
// answers the request is the manual's word (the sending is in the boot ROM, which no file holds). The kits and patterns
// here are our own.
import * as M from './jomox-xbase999-memory.js';
import { xbaseParams } from './jomox-xbase999-params.js';

const { L, H, REC, S, P, DRUMS } = M;
export const PRODUCT = { 999: 0x59, 888: 0x38 };

export function demoBanks(unit) {
  const banks = [0, 1, 2, 3].map((n) => M.initBank(unit, n));
  const kit = (name, set) => { const d = M.initKit(unit); for (const [at, v] of set) d[at] = v; return M.setName(d, name); };
  const kits = [
    kit('Round', [[L(0), 90], [H(1), 170], [L(5), 120]]), kit('Short', [[L(0), 160], [H(1), 60], [L(6), 70], [L(13), 40]]),
    kit('Noisy', [[L(3), 120], [H(5), 230], [H(2), 90], [L(16), 4]]), kit('Low', [[L(0), 30], [H(0), 160], [H(1), 220], [L(8), 40], [L(10), 70]]),
  ];
  kits.forEach((k, i) => banks[0].set(k, i * REC));
  const put = (n, from, { a = {}, b = {}, accents = [], last = 16, scale = 0, alt = false, shuffle = 0, track = [] }) => {
    const d = M.initPattern(unit);
    for (let k = 0; k < M.STEPS; k++) M.kitIntoStep(d, k, kits[from], unit);
    [a, b].forEach((hits, part) => { for (const [key, steps] of Object.entries(hits)) for (const k of steps) { M.setOn(d, 'hits', part, k, DRUMS.indexOf(key), true); if (accents.includes(k)) M.setOn(d, 'accents', part, k, DRUMS.indexOf(key), true); } });
    for (let k = 1; k < 16; k += 2) for (const [at, shift] of Object.values(M.SHIFT)) d[k * REC + at] |= (shuffle & 15) << shift;
    for (const [k, note] of track) d[k * REC + H(S.notes[0])] = 0x80 | note;
    d[P.last] = last; d[P.scale] = scale; d[P.flags] = alt ? 1 : 0;
    banks[n >> 4].set(d, M.AREAS.patterns.at(n));
    return d;
  };
  const every = (n, from = 0) => Array.from({ length: Math.ceil((16 - from) / n) }, (_, i) => from + i * n);
  put(0, 0, { a: { kick: every(4), ch: every(2), oh: every(4, 2), clap: [4, 12] }, accents: [0, 8] });
  put(1, 1, { a: { kick: [0, 7, 10], snare: [4, 12], ch: every(2), rim: [3, 11] }, b: { kick: [0, 7, 10, 13], snare: [4, 12, 15], ch: every(2), crash: [0] }, alt: true, shuffle: 2, track: [[0, 12], [3, 12], [6, 15], [10, 19]] });
  // each step its own pitch
  const d = put(2, 2, { a: { kick: [0, 3, 6, 9, 11, 14], lotom: [5, 13], hitom: [7, 15] }, last: 16 });
  for (let k = 0; k < 16; k++) { d[k * REC + L(0)] = 40 + ((k * 53) % 120); d[k * REC + L(10)] = 60 + ((k * 31) % 150); }
  banks[0].set(d, M.AREAS.patterns.at(2));
  put(16, 3, { a: { kick: [0, 6], snare: [3, 9], ride: every(3) }, scale: 2, last: 12 });
  return banks;
}

export function simulate(unit) {
  const X = xbaseParams(unit), product = PRODUCT[unit], banks = demoBanks(unit);
  // ready: BloadRDY was entered on the panel (the demo's unit always has it); answers: whether it takes the request
  const st = { banks, edit: null, ready: true, answers: true, pattern: 0, kit: 0, high: 0, notes: [], playing: false, taken: 0, mix: X.initMix() };
  st.edit = M.partFrom(banks[0], 'kits', 0);
  const chOf = () => banks[0][M.SETTINGS + L(0)] & 15;
  return {
    state: st,
    /** Bdump entered on the panel: the bank the pattern is in. */
    panel: () => [M.dumpOf(banks[st.pattern >> 4], product, st.pattern >> 4, chOf())],
    handle(b) {
      if (b[0] === 0xf0) {
        if (M.isRequest(b, product) && b.length === 6 && st.answers) return this.panel();
        if (!M.isDump(b, product) || !st.ready) return [];
        banks[st.pattern >> 4].set(M.bankOf(b)); st.taken++;
        return [];
      }
      if (b[0] >= 0xf8) { if (b[0] === 0xfa || b[0] === 0xfb) st.playing = true; if (b[0] === 0xfc) st.playing = false; return []; }
      if ((b[0] & 15) !== chOf()) return [];
      const op = b[0] & 0xf0;
      if (op === 0x90 && b[2]) st.notes.push(b[1]);
      if (op === 0xb0) {
        if (b[1] === 32) st.high = b[2];
        else if (b[1] === 62 && b[2] === 64) banks[0].set(st.edit, st.kit * REC);
        else if (b[1] >= 33 && b[1] <= 40) st.mix[b[1] - 33] = b[2];
        else if (X.FULL && b[1] === 93 && b[2] >= 31 && b[2] <= 48) st.mix[X.PANNED.length + (b[2] - 31 >> 1)] = b[2] - 31 & 1;
        else X.applyController(st.edit, b[1], b[2]);
      }
      if (op === 0xc0) { if (st.high & 8) st.pattern = b[1] & 63; else { st.kit = (st.high & 1) << 7 | b[1]; st.edit = M.partFrom(banks[0], 'kits', st.kit); } }
      return [];
    },
  };
}
