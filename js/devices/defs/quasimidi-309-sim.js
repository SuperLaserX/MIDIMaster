// Rave-O-Lution 309 demo unit: answers as its OS 2.0E does (tests/quasimidi-raveolution-emu.test.js runs the same
// messages through that OS), with its three options. Its patterns, motif and song were made for the demo.
import { DUMP, FORMAT_309, MAKER, REQUEST, fromNibbles, toNibbles } from './quasimidi-common.js';
import { toModel, toMotif } from './quasimidi-groove.js';
import * as P from './quasimidi-309-params.js';

const { range, RAW } = P;
export function demoMotif() {
  const p = toModel(null, P.PARTS.map((label, i) => ({ key: `P${i}`, label, channel: i })), undefined, FORMAT_309), note = (part, s, n, vel = 100, gate = 5) => p.events.push({ part: `P${part}`, tick: 6 * s, note: n, vel, gate });
  for (const s of [0, 4, 8, 12]) { note(0, s, 36); note(2, s + 2, 46); }
  for (const s of [4, 12]) note(1, s, 38);
  for (const s of [3, 7, 11]) note(3, s, 40, 70);
  [[0, 36], [3, 36], [6, 48], [10, 39], [14, 43]].forEach(([s, n]) => note(4, s, n));
  return toMotif(p, FORMAT_309).data;
}
export function simulate() {
  const mem = {
    system: P.initSystem(), song: P.initSong(), parts: range(5, (i) => P.initSound(i).slice(0, RAW)), loops: range(8, () => P.initSound(4).slice(0, RAW)),
    sounds: range(5, (t) => range(128, (i) => { const d = P.initSound(t).slice(0, RAW); d[1] = i; d[2] = i % [26, 25, 7, 10, 28][t]; return d; })),
    sets: range(20, P.initSet), patterns: range(100, P.initPattern), songs: range(16, () => ({ head: P.initSong(), steps: Uint8Array.from(range(396, (k) => ((k & 3) === 3 ? 0x1f : 0))) })), motifs: new Map([[0, demoMotif()]]),
  };
  P.songName.set(mem.songs[0].head, 'DemoSong'); P.songName.set(mem.song, 'DemoSong'); mem.songs[0].steps.set([4, 0, 0, 0, 4, 1, 5, 1]);
  range(5).forEach((i) => { mem.patterns[0][8 * i] = 0; });
  const st = { mem, playing: false, overflow: false };
  /** The bytes at an address: { d, nib }. */
  function block(h, m) {
    if (h === 0) return { d: mem.system };
    if (h === 1) return m === 0 ? { d: mem.song.subarray(P.N, P.X) } : m < 6 ? { d: mem.parts[m - 1] } : m < 14 ? { d: mem.loops[m - 6] } : m < 16 ? { d: mem.song.subarray(P.X + RAW * (m - 14)) } : null;
    if (h === 3) return { d: mem.song.subarray(0, 8) };
    if (h >= 5 && h <= 9) return { d: mem.sounds[h - 5][m] };
    if (h >= 0x0a && h <= 0x13) return m < 12 ? { d: mem.sets[h - 0x0a].subarray(6 * m) } : null;
    if (h === 0x14) return m < 100 ? { d: mem.patterns[m] } : null;
    if (h >= 0x15 && h <= 0x24) { const s = mem.songs[h - 0x15]; return m === 0 ? { d: s.head.subarray(0, 8) } : m === 1 ? { d: s.head.subarray(P.N, P.X) } : m < 0x65 ? { d: s.steps.subarray(4 * (m - 2)), nib: true } : m === 0x66 || m === 0x67 ? { d: s.head.subarray(P.X + RAW * (m - 0x66)) } : null; }
    if (h >= 0x50 && h <= 0x63) return m < 12 ? { d: mem.sets[h - 0x50].subarray(6 * m), nib: true } : null;
    return null;
  }
  function sysex(b) {
    if (b[1] === 0x7e && (b[2] === 0x7f || b[2] === mem.system[0]) && b[3] === 6 && b[4] === 1) return [[0xf0, 0x7e, mem.system[0], 6, 2, MAKER, P.S.model, 1, 1, 1, 0x32, 0x2e, 0x30, 0x30, 0xf7]];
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
      if (part < 0 || part > 4) return [];
      if ((b[0] & 0xf0) === 0xb0) { if (mem.system[4] && P.CC[b[1]] !== undefined) mem.parts[part][P.CC[b[1]]] = b[2]; } else if ((b[0] & 0xf0) === 0xc0 && mem.system[3]) { mem.parts[part].set(mem.sounds[part][b[1]]); mem.parts[part][1] = b[1]; }
      return [];
    },
  };
}
