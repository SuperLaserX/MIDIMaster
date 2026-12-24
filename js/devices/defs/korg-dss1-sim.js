// Demo mode of the DSS-1: its side of the messages, as its system program 3.6 takes them (docs/devices/korg-dss1.md).
// Requests for the mode are taken in every mode; all the rest waits until the unit is in Play mode, as in the unit.
import * as P from './korg-dss1-params.js';

const { MODEL, PROGRAMS, VALUES, SIZE, NAME_AT, MULTISOUNDS, SOUND_AT, SOUND_SIZE, M, fnOf } = P;
const NAMES = ['STRING', 'BRASS', 'CHOIR', 'EPIANO', 'BELLS', 'BASS', 'ORGAN', 'VOICES'];
/** Made-up programs, so that lists show something. */
function made(i) {
  const d = P.initProgram(), put = (o) => { for (const [k, v] of Object.entries(o)) { const p = P.BY_KEY.get(k); if (p.set) p.set(d, v); else d[p.offset] = v + (p.bias || 0); } };
  put({ ms1: i % 2, ms2: (i + 1) % 2, mix: 40 + ((i * 13) % 61), detune: (i * 5) % 20, cutoff: 50 + ((i * 11) % 78), reso: (i * 7) % 30, egInt: (i * 5) % 40, fa: (i % 6) * 4, fd: 20 + (i % 20), aa: (i % 5) * 6, ar: 10 + (i % 30),
    mgSelect: i % 4, mgInt: i % 8, time1: 20 + ((i * 37) % 400), fx1: i % 3 ? 6 : 0, assign: i % 9 === 8 ? 2 : 1 });
  return P.withName(d, `${NAMES[i % NAMES.length]} ${(i >> 3) + 1}`);
}
function madeMs(i) {
  const d = P.withMsName(P.initMultisound(), ['STRINGS', 'PIANO'][i]), keys = [48, 60, 72, 127];
  d[11] = keys.length | (i ? 0 : 0x40);
  keys.forEach((top, k) => { const at = SOUND_AT + k * SOUND_SIZE, from = k * 15000, loop = from + 8000; d.set([top, Math.min(top, 36 + 12 * k), 64, 64, 64, 15000 & 255, 15000 >> 8, 0, from & 255, from >> 8, 0, 15000 & 255, 15000 >> 8, 0, loop & 255, loop >> 8, 0, 7000 & 255, 7000 >> 8, 0, 0], at); });
  d[8] = 60000 & 255; d[9] = 60000 >> 8; d[12] = P.highestShift(d);
  return d;
}

/** The wave memory: the made-up multisounds hold decaying tones, the rest is silence. */
const madeWave = () => { const w = new Uint16Array(P.WORDS).fill(0x2000); for (let i = 0; i < 120000; i++) { const t = i % 15000; w[i] = (0x800 + Math.round(1900 * Math.exp(-t / 6000) * Math.sin(t / (20 - Math.floor(i / 15000) * 2)))) << 2; } return w; };

export function dss1Sim() {
  const st = { ch: 0, tx: 0, mode: 0, at: 0, edit: null, programs: Array.from({ length: PROGRAMS }, (_, i) => made(i)), ms: Array.from({ length: MULTISOUNDS }, (_, i) => (i < 2 ? madeMs(i) : new Uint8Array(P.MS_SIZE))), list: [], waiting: [], wave: madeWave(), get count() { return this.list.length; } };
  // the unit's list of multisounds is a table of its own: a multisound's settings do not renew it
  st.list = [0, 1].map((i) => ({ name: P.msName(st.ms[i]), words: st.ms[i][8] | (st.ms[i][9] << 8) | (st.ms[i][10] << 16) }));
  const load = (n) => { st.at = n; st.edit = st.programs[n].slice(); };
  load(0);
  const say = (...x) => Uint8Array.from([0xf0, 0x42, 0x30 | st.tx, MODEL, ...x, 0xf7]);
  /** One message in Play mode. A message it cannot take is answered 24; one it does not know, not at all. */
  function play(b) {
    const fn = fnOf(b), raw = b[4], data = b.length - 6;
    switch (raw) {
      case 0x10: return fn === 0x10 && b[5] < PROGRAMS ? [say(0x40, ...st.programs[b[5]].subarray(0, VALUES))] : [say(0x24)];
      case 0x11: if (!(data === 1 && b[5] < PROGRAMS)) return [say(data === 1 ? 0x22 : 0x24)]; st.programs[b[5]] = st.edit.slice(); st.at = b[5]; return [say(0x21)];
      case 0x17: return data ? [say(0x24)] : [say(0x46, ...st.programs.flatMap((p) => Array.from(p.subarray(NAME_AT, SIZE))))];
      case 0x40: if (data !== SIZE) return [say(0x24)]; st.edit = Uint8Array.from(b.slice(5, 5 + SIZE)); return [say(0x23)];
      case 0x41: { // stored without a check, as the unit does; only the numbers it has are taken here
        if (fn !== 0x41 || b[5] > 77) return null;
        const o = b[5] < 47 ? b[5] : b[5] < 53 ? b[5] + 1 : b[5] + 2; st.edit[o] = b[6]; if (b.length === 9) st.edit[o + 1] = b[7];
        return null;
      }
      case 0x16: return data ? [say(0x24)] : [Uint8Array.from(M.setList({ channel: st.tx }, st.list))];
      case 0x15: return data === 1 && b[5] < MULTISOUNDS && P.soundsOf(st.ms[b[5]]) ? [Uint8Array.from(M.msDump({ channel: st.tx }, b[5], st.ms[b[5]]))] : [say(0x24)];
      case 0x44: if (fn !== 0x44) return [say(0x24)]; { const { number, data: d } = P.msOf(b); st.ms[number] = d; } return [say(0x23)];
      case 0x45: if (fn !== 0x45) return [say(0x24)]; st.list = P.listOf(b); return [say(0x23)];
      case 0x14: case 0x43: {
        if (fn !== raw) return [say(0x24)];
        const [from, to] = [0, 1].map((k) => [0, 1, 2].reduce((s, i) => s | (P.join(b[5 + 6 * k + 2 * i], b[6 + 6 * k + 2 * i]) << (8 * i)), 0)), n = to - from;
        if (n < 0 || n >= P.WORDS || to > P.WORDS) return [say(0x24)];
        if (raw === 0x43) { const v = P.wordsIn(b); st.wave.set(v.map((x) => x & 0x3ffc), from); return [say(v.length === n ? 0x23 : 0x24)]; }
        const body = [...b.slice(5, 17), ...Array.from(st.wave.subarray(from, to)).flatMap((v) => [v & 127, v >> 7])];
        return [say(0x43, ...body, P.sum(body))];
      }
      default: return null;
    }
  }
  return {
    state: st,
    /** The answers to one message: [] when the unit says nothing (it answers no other maker's message and no universal one). */
    handle(b) { return take(b) ?? []; },
  };
  function take(b) {
    {
      if (b[0] === (0xc0 | st.ch)) { if (st.mode === 0) load(b[1] & 31); return null; }
      if (b[0] !== 0xf0 || b[1] !== 0x42) return null;
      if (b.length === 4 && b[2] === (0x40 | st.ch)) return [say()];
      if ((b[2] & 0xf0) !== 0x30 || (b[2] & 15) !== st.ch || b[3] !== MODEL) return null;
      if (b[4] === 0x12) return b.length === 6 ? [say(0x42, st.mode)] : null;
      if (b[4] === 0x13) {
        if (b.length !== 6 || st.mode === 0) return null;
        st.mode = 0; const out = []; // it takes what waited (it sends a program change only when Play mode is entered first after power-on)
        for (const w of st.waiting.splice(0)) out.push(...(play(w) || []));
        return out;
      }
      if (st.mode !== 0) { st.waiting.push(Uint8Array.from(b)); return null; }
      return play(b);
    }
  }
}
