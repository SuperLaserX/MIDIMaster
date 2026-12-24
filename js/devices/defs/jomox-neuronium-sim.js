// A simulated Resonator Neuronium for the demo and the tests: it takes controllers, program changes and its memory as its OS
// 2.01 does in the emulator (tests/jomox-neuronium-emu.test.js holds the two together). The presets here are our own.
import * as M from './jomox-neuronium-memory.js';
import { PARAMS } from './jomox-neuronium-params.js';
import { writeParam } from '../../core/model/memmap.js';

const P = new Map(PARAMS.map((p) => [p.key, p]));
export const demoPreset = (name, values) => { const d = M.initPreset(); for (const [k, v] of Object.entries(values)) writeParam(d, P.get(k), v); return M.writeName(d, name); };
export function demoMemory() {
  const d = M.initMemory(), put = (i, name, v) => d.set(demoPreset(name, v), i * M.PRESET);
  put(0, 'Six Bells', { 'n1.note': 48, 'n2.note': 55, 'n3.note': 60, 'n4.note': 64, 'n5.note': 67, 'n6.note': 72, 'n1.ModG': 0, 'n2.ModG': 0, 'n3.ModG': 0, 'n1.r': 160, 'n2.r': 170, 'n3.r': 180 });
  put(1, 'Ring of Two', { 'n1.in2': 200, 'n2.in1': 60, 'n1.fm2': 90, 'n2.fm1': 40, 'n1.cutoff': 120, 'n2.cutoff': 140 });
  put(2, 'Slow Steps', { 'n1.LaSC': 7, 'n1.cut1': 40, 'n1.cut3': 90, 'n1.cut5': 160, 'n1.cut7': 220, 'n1.gon1': 1, 'n1.gon5': 1, 'n1.a': 120 });
  put(3, 'Mating', { 'n1.partner': 4, 'n1.recomb': 2, 'n4.partner': 1, 'n4.recomb': 4, mut: 1, every: 8 });
  return d;
}

const CC = 0x0c, DEEP = '7,7,7,7,4,5,';
export function simulate() {
  const st = { memory: demoMemory(), edit: null, number: 0, ready: false, taken: 0, pressed: [], stage: null, status: 0xb0, listens: true };
  const choose = (n) => { st.number = Math.min(100, n); st.edit = M.presetFrom(st.memory, st.number); };
  choose(0);
  const controller = (n, v) => {
    if (n >= 14 && n < 20) st.edit[M.lo(n - 14, CC)] = 2 * v;
    else if (n >= 116 && n < 122) st.edit[M.hi(n - 116, CC)] = 48 + (v >> 2);
    else if (n >= 100 && n < 106 && st.stage !== null) st.edit[M.lo(st.stage === 0 && n === 103 ? 0 : n - 100, 47 + st.stage)] = st.stage ? 2 * v : 255 - 2 * v; // neuron 4's attack: the unit's own fault
    else if (n === 88) {
      const k = v & 15, last = st.pressed.at(-1);
      st.pressed = [...st.pressed, k].slice(-7);
      st.stage = k === 14 ? 0 : k >= 2 && k <= 5 && (last === 14 || st.stage !== null) ? k - 2 : null;
      st.ready = st.pressed.join() === `${DEEP}4`;
      if (st.pressed.join() === `${DEEP}3`) return [M.dumpOf(st.memory)];
    }
    return [];
  };
  return {
    state: st,
    /** Dmp chosen on the panel. */
    panel: () => [M.dumpOf(st.memory)],
    handle(b) {
      if (b[0] === 0xf0) { if (st.ready && st.status !== 0xc0 && M.isDump(b) && !b[4]) { st.memory = M.memoryOf(b); st.taken++; st.ready = false; } return []; }
      if (b[0] >= 0xf0 || b[0] & 15) return [];
      st.status = b[0] & 0xf0;
      if (st.status === 0xb0 && st.listens) return controller(b[1], b[2]) ?? [];
      if (st.status === 0xc0) choose(b[1]);
      return [];
    },
  };
}
