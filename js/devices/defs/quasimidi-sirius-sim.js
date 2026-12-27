// Sirius demo unit: answers as its OS 2.05a does (tests/quasimidi-sirius-emu.test.js runs the same messages through that
// OS). Its sounds, patterns, motif and song were made for the demo; nothing is from the unit.
import { DUMP, MAKER, REQUEST, fromNibbles, toNibbles } from './quasimidi-common.js';
import { toMotif, toModel } from './quasimidi-groove.js';
import * as P from './quasimidi-sirius-params.js';
import { VOCODER, TAIL, initVocoder, vocoderName } from './quasimidi-vocoder.js';

const range = (n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(i));
const partList = P.PARTS.map((label, i) => ({ key: `P${i}`, label, kind: 'melodic', channel: i }));
export function demoMotif() {
  const p = toModel(null, partList), note = (part, s, n, vel = 100, gate = 5) => p.events.push({ part: `P${part}`, tick: 6 * s, note: n, vel, gate });
  for (const s of [0, 4, 8, 12]) { note(0, s, 36); note(2, s + 2, 46); }
  for (const s of [4, 12]) note(1, s, 38);
  for (const s of [0, 1, 4, 5, 8, 9, 12, 13]) note(2, s, 42, 70);
  [[0, 48], [3, 48], [6, 60], [10, 51], [14, 55]].forEach(([s, n]) => note(4, s, n));
  return toMotif(p).data;
}
const named = (d, name) => { P.soundName.set(d, name); return d; };

export function simulate() {
  const mem = {
    system: P.initSystem(), common: P.initSong().slice(8), mutes: new Uint8Array(7),
    parts: range(7, (i) => P.initSound(P.typeOf(i)).slice(0, P.soundSize(P.typeOf(i)))),
    sounds: range(5, (t) => range(96, () => P.initSound(t).slice(0, P.soundSize(t)))),
    sets: range(20, P.initSet), patterns: range(100, P.initPattern), songs: range(16, () => ({ head: P.initSong(), steps: Uint8Array.from(range(400, (k) => [0, 0, 12, 127][k & 3])) })),
    vocoders: range(16, (i) => { const d = initVocoder(); vocoderName.set(d, i ? 'INIT' : 'DEMO'); return d; }), motions: range(9, P.initMotion), motifs: new Map([[0, demoMotif()]]),
  };
  const bass = mem.sounds[4][0]; named(bass, 'DemoBass'); bass.set([24, 0, 70, 90], 0x14); bass[0x16] = 40; bass[0x17] = 70; bass[0x20] = 100;
  mem.parts[4].set(bass); mem.parts[4][9] = 0; mem.sounds[4][0].set([0, 0], 9);
  P.songName.set(mem.songs[0].head, 'DemoSong'); mem.songs[0].steps.set([4, 0, 12, 0, 4, 1, 17, 1]);
  range(7).forEach((i) => { mem.patterns[0][8 * i] = 0; });
  const st = { mem, bank: range(7, () => 0), playing: false, overflow: false };
  /** The bytes at an address: { d, at, n, nib }. */
  function block(h, m) {
    if (h === 0 && m === 0) return { d: mem.system };
    if (h === 1) return m === 0 ? { d: mem.common } : m < 8 ? { d: mem.parts[m - 1] } : null;
    if (h === 2 && m === 0) return { d: mem.mutes };
    if (h >= 5 && h <= 9) return m < 96 ? { d: mem.sounds[h - 5][m] } : null;
    if (h >= 0x0a && h <= 0x1d) return m < 12 ? { d: mem.sets[h - 0x0a].subarray(8 * m) } : null;
    if (h === 0x33) return m < 100 ? { d: mem.patterns[m] } : null;
    if (h >= 0x34 && h <= 0x43) { const s = mem.songs[h - 0x34]; return m === 0 ? { d: s.head.subarray(0, 8) } : m === 1 ? { d: s.head.subarray(8) } : m < 101 ? { d: s.steps.subarray(4 * (m - 2)) } : null; }
    if (h >= 0x54 && h <= 0x63) { const v = mem.vocoders[h - 0x54]; return m < 9 ? { d: v.subarray(36 * m), nib: true } : m === 11 ? { d: v.subarray(TAIL, VOCODER), nib: true } : null; }
    if (h >= 0x64 && h <= 0x6c) return m === 0 ? { d: mem.motions[h - 0x64], nib: true } : null;
    return null;
  }
  const load = (part, bank, n) => { const type = P.typeOf(part), d = bank ? named(P.initSound(type), P.romName(type, bank, n)) : mem.sounds[type][n]; mem.parts[part].set(d.subarray(0, P.soundSize(type))); mem.parts[part][9] = bank; mem.parts[part][10] = n; };
  function sysex(b) {
    if (b[1] !== MAKER || b[2] !== mem.system[0] || b[3] !== P.S.model) return [];
    const [op, h, m, l] = b.slice(4), data = b.slice(8, -1), reply = (d) => [[0xf0, MAKER, b[2], P.S.model, DUMP, h, m, l, ...d, 0xf7]];
    if (h === 0x77 && m < 100) {
      if (op === REQUEST) return mem.motifs.has(m) ? reply(toNibbles(mem.motifs.get(m))) : [];
      if (op === DUMP) { const free = range(100).find((i) => !mem.motifs.has(i)); if (free === undefined) st.overflow = true; else mem.motifs.set(mem.motifs.has(m) ? free : m, fromNibbles(data)); }
      return [];
    }
    const x = block(h, m);
    if (!x) return [];
    if (op === REQUEST) { const n = data[0] << 14 | data[1] << 7 | data[2], all = x.d.slice(l, l + n); return reply(x.nib ? toNibbles(all) : Array.from(all, (v) => v & 127)); }
    if (op === DUMP) { if (x.nib) x.d.set(fromNibbles(data).subarray(0, x.d.length)); else x.d.set(data.slice(0, x.d.length - l), l); }
    return [];
  }
  return {
    state: st,
    handle(b) {
      if (b[0] === 0xf0) return sysex(Array.from(b));
      if (b[0] === 0xfa || b[0] === 0xfb) { st.playing = true; return []; }
      if (b[0] === 0xfc) { st.playing = false; return []; }
      const part = (b[0] & 15) - mem.system[0];
      if (part < 0 || part > 6) return [];
      if ((b[0] & 0xf0) === 0xb0) {
        if (b[1] === 0) st.bank[part] = b[2] & 3; else if (mem.system[4] && P.CC[b[1]] !== undefined) mem.parts[part][P.CC[b[1]]] = b[2];
      } else if ((b[0] & 0xf0) === 0xc0 && mem.system[3] && b[1] < 96) load(part, st.bank[part], b[1]);
      return [];
    },
  };
}
