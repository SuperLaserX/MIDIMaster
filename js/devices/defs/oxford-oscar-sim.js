// The demo OSCar: its three memories, its panel dump, and what it does with the messages it takes. All sounds here are ours.
import * as P from './oxford-oscar-data.js';

const vary = (i) => {
  const d = P.initVoice(), set = (k, v) => { const p = P.PARAMS.find((x) => x.key === k); if (p.set) p.set(d, v); else d[p.offset] = v; };
  set('wave1', i % 3); set('wave2', [5, 1, 2, 3][i % 4]); set('oscBalance', 40 + ((i * 29) % 90)); set('detune', 128 + ((i * 7) % 30)); set('shift', 1 + (i % 3)); set('pw', (i * 31) % 180);
  set('cutoff', 70 + ((i * 37) % 160)); set('q', (i * 23) % 150); set('separation', (i * 17) % 120); set('envFilter', 128 + ((i * 13) % 110)); set('decay2', 90 + ((i * 11) % 90)); set('sustain2', 40 + ((i * 19) % 180));
  set('attack1', 4 + ((i * 5) % 60)); set('release1', 50 + ((i * 9) % 90)); set('lfoRate', 120 + ((i * 7) % 100)); set('lfoWave', i % 3); if (i % 6 === 5) { set('wave1', 11 + (i % 5)); set('arp', 6); }
  return d;
};
export function simulate({ software = 'm2' } = {}) {
  const waves = new Uint8Array(P.WAVE * P.WAVES), { note, legato, rest, repeat, voice, sequence } = P.EV;
  [[110, 60, 40, 30], [90, 0, 60, 0, 40, 0, 26], [70, 70, 0, 50, 0, 0, 0, 40], [60, 0, 0, 0, 80, 0, 0, 30], [40, 90, 20, 60, 10, 30, 6, 16]].forEach((w, i) => waves.set(w, i * P.WAVE));
  const voices = new Uint8Array(P.VOICE * P.VOICES); P.upTo(P.VOICES).forEach((i) => voices.set(vary(i), i * P.VOICE));
  const list = P.upTo(P.SEQS).map(P.initSeq);
  list[0] = P.seqOf([[note, 60], [repeat, 2], [note, 72], [note, 63], [rest, 0], [note, 67], [legato, 65], [legato, 65]]); list[1] = P.seqOf([[note, 53], [note, 65], [rest, 0], [note, 56], [note, 60], [note, 63]]); list[12] = P.seqOf([[voice, 12], [sequence, 1], [repeat, 2], [voice, 14], [sequence, 2]]);
  const sequences = new Uint8Array(P.SEQ_SIZE[software]); sequences.set(P.sequenceBytes(list, software));
  const st = { software, memory: { [P.KIND.waves]: waves, [P.KIND.voices]: voices, [P.KIND.sequences]: sequences }, at: null, restarts: 0, broken: false };
  return {
    state: st,
    dump: () => [P.KIND.waves, P.KIND.voices, P.KIND.sequences].map((k) => P.message(k, st.memory[k])),
    handle(b) {
      if (!b?.length) return null;
      if ((b[0] & 0xf0) === 0xc0) { if (b[1] < P.VOICES) st.at = b[1]; else st.broken = true; return null; }
      if (b[0] === 0xff) { st.restarts++; return null; }
      const m = P.parse(b); if (!m) return null;
      if (m.bytes.length > st.memory[m.kind].length) st.broken = true; else st.memory[m.kind].set(m.bytes); // (no limit in the unit: a longer one overwrites what comes next)
      return null;
    },
  };
}
