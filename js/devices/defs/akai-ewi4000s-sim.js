// The pretend EWI4000s for the demo, as the OS 2.4 behaves in the emulator: 100 sounds, the sound playing, settings kept with a program change.
import * as D from './akai-ewi4000s-data.js';

const SHAPES = [[127, 0, 0], [0, 0, 127], [0, 127, 0], [90, 0, 60]], WORDS = ['Saw', 'Square', 'Triangle', 'Mix'];
/** Sounds of ours, not the factory's. */
export function demoSound(n) {
  const d = D.initSound(`Demo ${WORDS[n % 4]} ${D.shown(n)}`), put = (g, i, v) => { d[D.place(g, i)] = v; };
  SHAPES[n % 4].forEach((v, i) => { put(0x40, 5 + i, v); put(0x41, 5 + i, SHAPES[(n + 1) % 4][i]); });
  put(0x41, 17, (n * 13) % 100); put(0x41, 0, 63 + (n % 3)); put(0x41, 2, 60 + (n % 9)); put(0x48, 1, 60 + (n * 7) % 60); put(0x48, 4, (n * 11) % 127); put(0x72, 1, (n * 5) % 90); put(0x51, 9, n & 1);
  return d;
}
export function simulate() {
  const st = { sounds: Array.from({ length: D.SOUNDS }, (_, n) => (n === 97 ? null : demoSound(n))), playing: demoSound(0), program: 0, settings: D.initSettings(), kept: D.initSettings(), keys: Uint8Array.from({ length: D.KEYS }, (_, i) => i % 12), nrpn: [0, 0] };
  const load = (n) => { if (st.sounds[n]) st.playing = st.sounds[n].slice(); };
  function handle(raw) {
    const [a, b, c] = raw, ch = (a & 15) + 1;
    if (a < 0xf0) {
      if (ch !== st.settings[D.S.channel]) return [];
      if ((a & 0xf0) === 0xc0 && b < D.SOUNDS && b !== st.program) { st.program = b; st.settings[D.S.program] = b; st.kept = st.settings.slice(); load(b); }
      if ((a & 0xf0) !== 0xb0) return [];
      if (b === 99) st.nrpn[0] = c; else if (b === 98) st.nrpn[1] = c;
      else if (b === 6) {
        const [g, n] = st.nrpn, size = D.GROUPS.find((x) => x[0] === g)?.[1];
        if (g === 120 && n < D.SETTINGS) st.settings[n] = c; else if (n < size) st.playing[D.place(g, n)] = c;
      }
      return [];
    }
    if (a === 0xf0 && b === 0x7e && raw[3] === 6 && raw[4] === 1) return [Uint8Array.from([0xf0, 0x7e, st.settings[D.S.channel] - 1, 6, 2, 0x47, 0x64, 0, 0, 0, 2, 4, 0, 1, 0xf7])];
    const m = D.parse(raw); if (!m) return [];
    if (m.kind === 'ask') {
      if (m.what === 'buffer') return [D.bufferMessage(st.playing)];
      if (m.what === 'settings') return [D.settingsMessage(st.kept)];
      if (m.what === 'keys') return [D.message(D.CMD.keys, 0, ...st.keys)];
      return m.n < D.SOUNDS ? [st.sounds[m.n] ? D.storeMessage(m.n, st.sounds[m.n]) : D.message(D.CMD.stored, m.n)] : [];
    }
    if (m.kind === 'play') load(m.n); else if (m.kind === 'stored') st.sounds[m.n] = m.data; else if (m.kind === 'buffer') st.playing = m.data.slice();
    return [];
  }
  return { state: st, handle };
}
