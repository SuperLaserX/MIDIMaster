// The NTS-1 mkII of the demo mode: its program, its global settings, its user units and its answers, as Korg's MIDI implementation gives them.
import { unpack, pack } from './korg-ms2000.js';
import { writeParam } from '../../core/model/memmap.js';
import { PRODUCT, isProgram, isGlobal, initProgram, initGlobal, decoder, put } from './korg-nts1mk2-data.js';

/** units: simulatedUnits2 of its loader. */
export function mk2Sim({ units: make, channel = 0 }) {
  const st = { program: initProgram('Demo'), global: initGlobal() }, ch = () => st.global[15], say = (fn, ...x) => Uint8Array.from([0xf0, 0x42, 0x30 | ch(), 0, 1, PRODUCT, fn, ...x, 0xf7]), slots = make(ch), next = decoder(); st.units = slots.units; st.global[15] = channel;
  for (const [k, v] of Object.entries({ osc: 4, shape: 300, lfoRate: 400, lfoDepth: 560, cutoff: 700, peak: 260, attack: 30, release: 420, mod: 2, delay: 1, delayMix: 380, reverb: 4, reverbMix: 420, arp: 2, s1note: 63, s2note: 67, s3note: 70, s4state: 2, s6state: 2 })) put(st.program, k, v);
  for (const s of [0, 1, 2, 3, 5, 7]) put(st.program, `s${s}state`, 1);
  return {
    state: st,
    handle(b) {
      if (b[0] !== 0xf0) { if ((b[0] & 0xf0) === 0xb0 && (b[0] & 15) === ch() && st.global[12]) { const hit = next(b[1], b[2], st.program, null); if (hit) writeParam(st.program, hit.p, hit.v); } return null; }
      const version = [1, 0, 1, 0]; if (b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [Uint8Array.from([0xf0, 0x7e, ch(), 6, 2, 0x42, PRODUCT, 1, 1, 0, ...version, 0xf7])];
      if (b[1] === 0x42 && b[2] === 0x50 && b[3] === 0) return [Uint8Array.from([0xf0, 0x42, 0x50, 1, ch(), b[4], PRODUCT, 1, 1, 0, ...version, 0xf7])];
      if (b[1] !== 0x42 || b[2] !== (0x30 | ch()) || b[5] !== PRODUCT) return null;
      const fn = b[6], data = () => Uint8Array.from(unpack(b.slice(7, -1)));
      if (fn === 0x10) return [say(0x40, ...pack(st.program))]; if (fn === 0x0e) return [say(0x51, ...pack(st.global))]; if (fn === 0x17) return [say(0x47, 5, 2, 0, 0)]; if (fn === 0x18) return [say(0x48, ...pack([0, 0, 1, 0, 0, 192, 0, 0, 16]))];
      if (fn === 0x40) { const d = data(); if (!isProgram(d)) return [say(0x26)]; st.program = d; return []; } if (fn === 0x51) { const d = data(); if (!isGlobal(d)) return [say(0x26)]; st.global = d; return []; }
      return slots.handle(b) ?? [say(0x26)];
    },
  };
}
