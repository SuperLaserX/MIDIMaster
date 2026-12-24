// Demo mode of the DVP-1: its side of the messages, as its own program (850803) takes them. docs/devices/korg-dvp1.md.
// handle() gives the answers; an empty list is silence.
import { writeParam } from '../../core/model/memmap.js';
import { SIZE, PROGRAMS, MODEL, BY_KEY, initProgram } from './korg-dvp1-params.js';

/** Made-up programs, so that lists show something. */
function made(i) {
  const d = initProgram(), put = (o) => { for (const [k, v] of Object.entries(o)) writeParam(d, BY_KEY.get(k), v); };
  put({
    mode: i % 4, shift: (i % 7) - 3, track: i % 3, window: 1 + (i % 8), wave: i % 8, pAttack: i % 5, pDecay: (i * 3) % 12, pInt: i % 4 ? 0 : 6, aAttack: i % 4, aRelease: 2 + (i % 9),
    mgRate: 6 + (i % 6), mgPitch: i % 5, note2: i % 2 ? 4 : 3, note3: 7, coarse: (i % 25) - 12, fine: (i * 7) % 100, chorusOn: (i >> 1) & 1, unisonOn: i % 9 === 8 ? 1 : 0, detune: i % 4,
  });
  return d;
}

export function dvpSim() {
  // all: parameter 84 on 2 (ALL); on 1 the unit takes notes only
  const st = { ch: 0, all: true, at: 0, edit: null, programs: Array.from({ length: PROGRAMS }, (_, i) => made(i)), protect: false };
  const load = (n) => { st.at = n; st.edit = st.programs[n].slice(); };
  load(0);
  return {
    state: st,
    handle(b) {
      if (!st.all || (b[0] < 0xf0 ? (b[0] & 15) : (b[2] & 15)) !== st.ch) return [];
      if (b[0] === (0xc0 | st.ch)) { load(b[1] & 63); return []; }
      if (b[0] !== 0xf0 || b[1] !== 0x42) return [];
      const say = (...x) => [Uint8Array.from([0xf0, 0x42, 0x30 | st.ch, MODEL, ...x, 0xf7])];
      if (b.length === 4 && (b[2] & 0xf0) === 0x40) return say();
      if ((b[2] & 0xf0) !== 0x30 || b[3] !== MODEL) return [];
      const data = b.slice(5, b[b.length - 1] === 0xf7 ? -1 : b.length);
      switch (b[4]) {
        case 0x10: return say(0x40, ...st.edit);
        case 0x40: data.slice(0, SIZE).forEach((v, i) => { st.edit[i] = v & 127; }); return []; // each byte as it comes, no value checked
        case 0x41: if (data.length >= 2 && data[0] < SIZE) st.edit[data[0]] = data[1] & 127; return [];
        case 0x11: if (!data.length) return []; if (st.protect) return say(0x22); st.programs[data[0] & 63] = st.edit.slice(); load(data[0] & 63); return say(0x21);
        default: return [];
      }
    },
  };
}
