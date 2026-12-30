// A simulated MoonWind and MoonWind Mk II for the demo and the tests: controllers, program changes and dumps as their programs
// do them in the emulator (tests/jomox-moonwind-emu.test.js holds the two together). The sounds here are our own.
import * as F from './jomox-moonwind-format.js';
import { presetParams } from './jomox-moonwind-params.js';
import { writeParam } from '../../core/model/memmap.js';

export function demo(m) {
  const P = new Map(presetParams(m).map((p) => [p.key, p])), singles = F.upTo(m.singles).map(() => F.initSingle(m)), seqs = F.upTo(F.SEQS).map(() => F.initSeq(m));
  const put = (n, name, v) => { for (const [k, x] of Object.entries(v)) if (P.has(k)) writeParam(singles[n], P.get(k), x); F.writeName(singles[n], name); };
  put(0, 'TwoBands', { 'cut.l': 180, 'cut.r': 330, 'shape.l': 2, 'shape.r': 2, 'res.l': 260, 'res.r': 220, routing: 1, fx: 8, p1: 60, p2: 90, fb: 40 });
  put(1, 'SlowWave', { 'cut.l': 240, 'cut.r': 240, 'rate.l': 12, 'int.l': 70, 'wave.l': 2, 'rate.r': 17, 'int.r': 60, 'wave.r': 3, fx: 0, p1: 70 });
  put(2, 'InSeries', { routing: 2, 'shape.r': 1, 'cut.l': 300, 'cut.r': 120, 'q.l': 90, 'q.r': 60, fx: 6, 'env.l': 64, 'env.r': -40 });
  put(3, 'HalfBar', { 'rate.l': 132, 'rate.r': 133, 'int.l': 100, 'int.r': 50, 'wave.l': 4, 'wave.r': 7, noise: 40, nvol: 20, 'cv1.to': 12, 'cv1.amt': 9 });
  if (m.singles > 256) put(300, 'Upstairs', { 'cut.l': 100 });
  const s = seqs[0];
  F.upTo(F.STEPS).forEach((i) => { F.setWord(s, 6 * i, 120 + (i * 5 % 16) * 20); F.setWord(s, 6 * i + 1, 420 - (i * 3 % 16) * 18); F.setWord(s, 6 * i + 2, i % 4 ? 60 : 300); F.setWord(s, 6 * i + 4, 40 * (i % 8)); });
  F.setWord(s, F.AT.bars, 2); s.set(singles[1], F.SOUND_AT); if (m.key === 'mk2') F.setWord(s, F.AT.clock, 2 | 1 << 8);
  return { singles, seqs };
}

export function simulate(m) {
  const st = { ...demo(m), edit: null, number: 0, bank: 0, latch: {}, rcv: true, stored: 0 };
  const choose = (n) => { st.number = n; st.edit = Uint8Array.from(st.singles[n]); };
  choose(0);
  return {
    state: st,
    /** SgAllGo or SeqGo pressed: the unit never sends sequence 31. */
    panel: (what = 'singles') => (what === 'seqs' ? st.seqs.slice(0, 31) : st.singles).map((d, i) => F.message(m, i, d)),
    handle(b) {
      if (b[0] === 0xf0) {
        const x = st.rcv ? F.parse(m, b) : null;
        if (!x || x.n >= F.placesOf(m, b[4])) return [];
        st[x.seq ? 'seqs' : 'singles'][x.n] = x.data; st.stored++;
        if (!x.seq) choose(x.n);
        return [];
      }
      if (b[0] >= 0xf0 || b[0] & 15) return [];
      if ((b[0] & 0xf0) === 0xc0 && 128 * st.bank + b[1] < m.singles) choose(128 * st.bank + b[1]);
      if ((b[0] & 0xf0) === 0xb0) { if (b[1] === 32) st.bank = b[2] < 4 ? b[2] : 0; else F.control(m, st.edit, st.latch, b[1], b[2], true); }
      return [];
    },
  };
}
