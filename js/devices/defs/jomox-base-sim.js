// Jomox AirBase 99 / JazBase in memory, for demo mode and the tests: it takes and answers what the unit's OS does.
import { ROM_NAMES } from './jomox-airbase99-rom.js';

/** P: the unit's model (jomox-base-params.js). */
export function simulator(P) {
  const NAMES = ['Demo Kit', 'Tight', 'Deep', 'Dry Room', 'Minimal', 'Steps', 'Low End', 'Bright'];
  const DEMO_KITS = 40; // named kits in the first bank
  /** Made-up kit `n`: the plain one with other tunes, decays and levels. */
  function madeUp(n, name) {
    const d = P.initKit();
    P.setName(d, name);
    d.fill(n, P.NUMBERS, P.NUMBERS + 10);
    P.PARTS.forEach((p, k) => {
      if (p.startAt) d[p.startAt] = n % 4 ? 0 : 8 * (n % 13);
      if (p.key === 'lf') { d[p.at + 1] = 40 + n * 13 % 200; return; }
      d[p.at] = 20 + (n * 37 + k * 50) % 200;
      d[p.at + p.level] = 150 + (n * 11 + k * 30) % 100;
    });
    return d;
  }
  /** A memory of made-up kits: forty in the first bank, a few in the second, the rest untitled. */
  function demoMemory() {
    const mem = new Uint8Array(P.MEMORY);
    for (let bank = 0; bank < P.USER_BANKS; bank++) {
      for (let i = 0; i < P.KITS; i++) {
        const d = madeUp(i, bank === 0 && i < DEMO_KITS ? `Demo ${P.three(i)}` : bank === 1 && NAMES[i] || 'Untitled');
        if (bank === 0) for (const p of P.PARTS) { mem.set(d.subarray(p.at, p.at + p.size), p.base + p.size * i); if (p.startAt) mem[p.startBase + i] = d[p.startAt]; }
        if (bank === 1 && NAMES[i]) P.PARTS.forEach((p, k) => { d[P.NUMBERS + k] = (i * 7 + k * 3) % DEMO_KITS; });
        mem.set(d.subarray(0, P.RECORD), P.KIT_AREA + P.RECORD * (bank * P.KITS + i));
      }
    }
    mem.set([0x30, 0, 0, 70, 62, 0, 0, 0, 0], P.SYSTEM);
    return mem;
  }

  function simulate() {
    const st = { mem: demoMemory(), edit: null, wait: 0, lost: 0 };
    const sys = (i) => st.mem[P.SYSTEM + i];
    const recall = () => { st.edit = sys(6) === P.ROM ? madeUp(sys(5), ROM_NAMES[sys(5)] ?? '') : P.kitFrom(st.mem, sys(6), sys(5)); };
    recall();
    return {
      state: st,
      handle(m) {
        const ch = sys(1);
        if (m[0] < 0xf0) {
          if ((m[0] & 15) !== ch) return [];
          if ((m[0] & 0xf0) === 0xc0) { st.mem[P.SYSTEM + 6] = Math.min(P.ROM, st.wait >> 1); st.mem[P.SYSTEM + 5] = st.wait >> 1 >= P.ROM ? Math.min(m[1], P.ROM_COUNT - 1) : (st.wait & 1) << 7 | m[1]; recall(); }
          if ((m[0] & 0xf0) === 0xb0) { if (m[1] === 32) st.wait = m[2] & 7; else P.applyController(st.edit, m[1], m[2]); }
          return [];
        }
        if (m[0] === 0xf0 && m[1] === 0x7e) return []; // no answer to an identity request
        const p = P.parse(m);
        if (!p) return [];
        if (p.op === P.ASK) return [P.dumpOf({ channel: ch }, st.mem)];
        if (p.op === P.DUMP || p.channel !== ch) return []; // a whole dump only while the panel waits for it
        const own = st.mem.slice(P.SYSTEM, P.SYSTEM + P.SYSTEM_SIZE);
        st.mem.set(p.data.subarray(0, P.MEMORY - p.at), p.at);
        st.mem.set(own, P.SYSTEM);
        recall();
        return [];
      },
    };
  }

  return { DEMO_KITS, demoMemory, simulate };
}
