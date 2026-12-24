// A simulated SunSyn for the demo and the tests: it takes controllers, program changes and its memory as its OS 2.02 does in the
// emulator (tests/jomox-sunsyn-emu.test.js holds the two together). The sounds here are our own.
import * as M from './jomox-sunsyn-memory.js';
import { PARAMS, MULTI_PARAMS, DESTINATIONS, speedWord } from './jomox-sunsyn-params.js';
import { readParam, writeParam } from '../../core/model/memmap.js';

const P = new Map(PARAMS.map((p) => [p.key, p])), Q = new Map(MULTI_PARAMS.map((p) => [p.key, p]));
const put = (d, map, values) => { for (const [k, v] of Object.entries(values)) writeParam(d, map.get(k), v); return d; };
const to = (name) => DESTINATIONS.indexOf(name);
/** The knobs' controllers: [word, byte (0 low), what 0-127 becomes]. */
const twice = (v) => v << 1, KNOBS = {
  14: [0x13], 15: [0x19], 20: [8], 21: [6], 22: [7], 23: [9], 24: [0x0a], 25: [5], 26: [4], 28: [0x26], 40: [0x1b], 41: [0x1c], 42: [0x1d], 43: [0x1f],
  44: [0x0b], 45: [0x0c], 46: [0x0d], 47: [0x0e], 48: [0x0f], 49: [0x10], 50: [0x11], 51: [0x12], 52: [0x18], 53: [0x1e], 54: [0x1a], 55: [0x14], 56: [0x15], 57: [0x16], 58: [0x17], 61: [0x25],
  59: [0x2a, 0, (v) => 255 - 2 * v], 60: [0x2a, 1, (v) => 255 - 2 * v], 27: [0x26, 1, (v) => v >> 3], 102: [0x27, 0, (v) => v], 103: [0x28, 0, (v) => v],
};
/** One controller into a single, as the unit does it. st.element: the routing element chosen by controller 75. */
export function controller(d, n, v, st) {
  if (KNOBS[n]) { const [w, high = 0, f = twice] = KNOBS[n]; d[2 * w + high] = f(v); return; }
  const set = (k, x) => writeParam(d, P.get(k), x), r = `r${(st.element ?? 0) + 1}`;
  if (n === 29 || n === 30) { const l = n - 29; M.setWord(d, 0x2b + l, speedWord(l, d[0x52 + l] >> 4 & 1, v)); }
  else if (n === 5) set('glide', v); else if (n === 10) set('pan', v & 31); else if (n === 65) set('porta', v > 63 ? 1 : 0);
  else if (n === 75) { st.element = v & 3; st.modifier = 0; } // the unit forgets it here
  else if (n === 31 || n === 62) { if (v < 9) { set(`${r}.${n === 31 ? 's1' : 's2'}`, v ? 8 - v : 8); set(`${r}.mod`, st.modifier ?? 0); } }
  else if (n === 63) { if (v && v < 9) { st.modifier = 8 - v; set(`${r}.mod`, 8 - v); } } else if (n === 68) { if (v < 9) { set(`${r}.dst`, v ? v - 1 : 8); set(`${r}.mod`, st.modifier ?? 0); } }
  else if (n === 88) {
    const two = [['sync', 0], ['inv', 2], ['vco1.wave', 4], ['vco2.wave', 6], ['poles', 16], ['lfo1.trig', 28], ['lfo2.trig', 30], ['colour', 32]].find(([, at]) => v >> 1 === at >> 1);
    if (two) set(two[0], v & 1); else if (v >= 8 && v < 16) set(`lo${(v >> 1) - 3}`, 1 - (v & 1));
    else if (v >= 18 && v < 28) set(`lfo${v < 23 ? 1 : 2}.wave`, (v - 18) % 5); else if (v >= 34 && v < 44) set(`vco${v < 39 ? 1 : 2}.range`, (v - 34) % 5);
  }
}

export function demoMemory() {
  const d = M.initMemory();
  const single = (i, name, v) => { const s = put(M.initSingle(), P, v); M.writeName(s, M.NAME_AT.singles, name); d.set(s, M.AREAS.singles.at(i)); };
  single(0, 'First Light', { 'vco2.level': 240, cents: 20, cutoff: 90, reso: 60, vcfEnv: 110, 'e1.a': 60, 'e1.d': 160, 'e2.a': 70, 'e2.r': 130, 'v1.dst': 19, 'v1.amt': 50 });
  single(1, 'Slow Sweep', { 'vco1.wave': 1, 'vco1.pw': 100, 'vco2.level': 200, cents: 34, cutoff: 120, 'lfo1.speed': 14, 'r1.s1': 7, 'r1.dst': to('VCF Cutoff'), 'r1.amt': 110, 'e2.a': 90, 'e2.r': 170 });
  single(2, 'Hard Sync', { sync: 1, 'vco1.level': 0, 'vco2.level': 254, semi: 7, 'r1.s2': 3, 'r1.dst': to('VCO 2 FM'), 'r1.amt': 200, 'e2.d': 170, 'e2.s': 0, 'lfo1.wave': 1 });
  single(3, 'Round Bass', { 'vco1.range': 0, 'vco2.range': 1, 'vco2.level': 150, cutoff: 60, reso: 90, vcfEnv: 150, 'e1.d': 80, 'e1.s': 20, 'e2.s': 180, mode: 3, porta: 1, glide: 12 });
  single(4, 'Glass Wave', { 'vco1.level': 0, 'rco1.level': 254, 'rco1.wave': 40, 'rco1.coarse': 3, 'rco2.level': 180, 'rco2.wave': 90, 'rco2.tune': 2, bank: 1, fm12: 24, 'e2.a': 20, 'e2.r': 150 });
  single(5, 'Wide Band', { lo3: 0, lo4: 0, pole3: 90, noise: 80, colour: 1, 'c1.src': 1, 'c1.dst': 19, 'c1.amt': 90, 'lfo2.wave': 4, 'lfo2.sync': 2, 'r2.s2': 7, 'r2.dst': to('VCF Reso'), 'r2.amt': 60 });
  single(128, 'Upper Bank', { cutoff: 200, 'vco1.wave': 1 });
  const m = M.initMulti(); put(m, Q, { single1: 3, channel1: 1, single2: 0, single3: 0, single4: 1, single5: 1, out1: 2 }); [2, 3, 4, 5, 6, 7, 8].forEach((v) => put(m, Q, { [`channel${v}`]: 0 }));
  d.set(M.writeName(m, M.NAME_AT.multis, 'Bass + Pads'), M.AREAS.multis.at(0));
  return d;
}

export function simulate() {
  // ready: "BLoad" was chosen on the panel (the demo's unit always has it)
  const st = { memory: demoMemory(), edit: null, number: 0, ready: true, taken: 0, element: 0, status: 0xb0 };
  const choose = (n) => { st.number = n; st.edit = M.partFrom(st.memory, 'singles', n); st.modifier = readParam(st.edit, P.get(`r${st.element + 1}.mod`)); };
  choose(0);
  return {
    state: st,
    /** BDump chosen on the panel. */
    panel: () => [M.dumpOf(st.memory)],
    handle(b) {
      if (b[0] === 0xf0) { // after a program change the unit takes a SysEx message's bytes for more of them
        if (st.ready && st.status !== 0xc0 && M.isDump(b) && !b[4]) { st.memory = M.memoryOf(b); st.taken++; }
        return [];
      }
      if (b[0] >= 0xf0 || b[0] & 15) return [];
      st.status = b[0] & 0xf0;
      if (st.status === 0xb0) controller(st.edit, b[1], b[2], st);
      if (st.status === 0xc0) choose(b[1]);
      return [];
    },
  };
}
