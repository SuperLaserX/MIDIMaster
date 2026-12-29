// The demo Tanzmaus and Tanzbär Lite: 64 patterns of our own, the sounds, the notes that MIDI learn takes, and the bank that Shift + Step 9 sends.
import * as D from './mfb-tanz-data.js';

const BEATS = [[0, 4, 8, 12], [4, 12], [2, 7, 10], [4, 15], [6, 9, 14], [3, 11], [2, 6, 10, 14], [5, 13], [0, 8], [2, 10], [0, 1, 3, 4, 5, 7, 8, 9, 11, 12, 13, 15]];
export function simulator(M, CC, at, initSounds) {
  const make = (n) => {
    const d = D.initPattern(M); if (n >= 16) return D.sealed(M, d, n & 15);
    for (const t of M.tracks) if ((n + t.index) % 3 !== 1 || t.index === 0) for (const s of BEATS[t.index % BEATS.length]) D.setLevel(t, d, (s + (t.index ? n : 0)) & 15, [127, 95, 64][(s + n) % 3]);
    if (M.model === 5) for (const s of D.upTo(32)) if (D.levelOf(M.tracks[9], d, s)) D.setLevel(M.tracks[10], d, s, 0);
    if (n % 4 === 1) d[D.lfoAt(M, 0, 'on', 0)] = 1; d[M.shuffle] = n % 5; return D.sealed(M, d, n);
  };
  const st = { patterns: D.upTo(64).map(make), current: 0, cc: initSounds(), playing: false, notes: [], samples: new Map(), sending: false }; let part = [], number = 0;
  return {
    state: st,
    handle(b) {
      if (!b?.length) return null; const k = b[0] & 0xf0;
      if (b[0] === 0xfa || b[0] === 0xfb) st.playing = true; else if (b[0] === 0xfc) st.playing = false;
      else if (k === 0xc0) st.current = b[1] & 63; else if (k === 0x90 && b[2]) st.notes.push([b[0] & 15, b[1]]);
      else if (k === 0xb0) { const i = CC.findIndex((c) => c.cc === b[1]); if (i >= 0) st.cc[i] = b[2]; } else if (b[0] === 0xf0) {
        const m = D.parse(M, b); if (!m) return null;
        if (m.type === 3 && m.ok && !st.playing) {
          if (m.block === 0) { number = m.bytes[0] & 15; part = []; } part[m.block] = m.bytes; // stored part by part, in the bank that is selected
          const n = (st.current & 48) + number, d = Uint8Array.from(st.patterns[n]); d.set(m.bytes, m.block * D.BLOCK); st.patterns[n] = d;
        } else if (M.model === 4 && m.type === 6) st.sending = true; else if (M.model === 4 && m.type === 7) st.sending = false;
        else if (M.model === 4 && m.type === 5 && st.sending && D.crc7(b.slice(1, 58)) === b[58]) { const page = b[7] | (b[8] << 7), v = st.samples.get(page) ?? new Uint16Array(264); for (let i = 0; i < 24; i++) v[b[9] * 24 + i] = b[10 + 2 * i] | (b[11 + 2 * i] << 7); st.samples.set(page, v); }
      }
      return null; // it answers nothing
    },
    dump: (bank = st.current >> 4) => st.patterns.slice(bank * 16, bank * 16 + 16).flatMap((d, i) => D.patternMessages(M, d, i)),
  };
}
