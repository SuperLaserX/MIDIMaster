// The demo RD-8: its messages as its OS 2.0.6 answers them (compared with it by tests/behringer-rd8-emu.test.js), beats of our own.
import * as X from './behringer-rd8-codec.js';
import { PER_QUARTER, withRepeat } from './behringer-rd8-params.js';

const { F, G, P, S, SHARED } = X;
function beat(tempo, rows, more = {}) {
  const d = X.initPattern(); d[SHARED.pattern.tempo] = tempo; d[P.last] = more.last ?? 16;
  for (const [t, ...steps] of rows) for (const i of steps) d[P.track(t) + i - 1] = 1;
  more.change?.(d);
  return d;
}
const hat = [11, 1, 3, 5, 7, 9, 11, 13, 15];
const DEMO = [
  beat(118, [[0, 5, 13], [1, 1, 7, 11], [2, 5, 13], hat]),
  beat(118, [[0, 5, 13], [1, 1, 4, 7, 11], [2, 5, 13], hat, [10, 3], [8, 4, 12]], { change: (d) => { d[P.track(11) + 14] = withRepeat(1, 3); d[P.track(8) + 3] |= 4; d[SHARED.pattern.probability] = 60; } }),
  beat(118, [[1, 1, 9], [3, 5, 6], [4, 9, 10], [5, 13, 14], [7, 16]], { change: (d) => { d[P.track(7) + 15] |= 8; d[SHARED.pattern.flam] = 12; } }),
  beat(96, [[1, 1, 11, 17, 27], [2, 9, 25], [11, 1, 5, 9, 13, 17, 21, 25, 29], [6, 4, 20]], { last: 32 }),
];

export function simulate() {
  const st = { patterns: new Map(), songs: new Map(), song: 0, live: [], liveSong: null, settings: X.initSettings(), playing: false, id: 0, version: [2, 0, 6] };
  const stored = (s, p) => st.patterns.get(16 * s + p) ?? ((s === 0 && DEMO[p]) || X.initPattern());
  const storedSong = (s) => st.songs.get(s) ?? demoSong(s);
  function demoSong(s) {
    const d = X.initSong();
    if (s === 0) { d.set([0, 1, 2, 3], S.parts); d.set([3, 3, 1, 2], S.repeats); d[SHARED.song.tempo] = 118; }
    return d;
  }
  st.live = Array.from({ length: 16 }, (_, p) => stored(0, p)); st.liveSong = storedSong(0);
  const id = () => st.settings[G.id];
  const said = (ok) => [X.message(id(), 0x01, ok ? 0 : 1, 0)];
  const dump = (flags, s, p, d) => [X.message(id(), 0x78, flags, s, p, ...X.pack(d))];
  function write(m) {
    const [flags, s, p] = m.data, x = X.dumpOf(X.message(0, 0x78, ...m.data));
    if (!x || flags & 0x10 && !(flags & 1)) return said(false); // 10: the unit stores something else; the editor never sends it
    if (x.kind === 'settings') { const d = X.cleanSettings(x.data); d[G.song] = st.settings[G.song]; d[G.pattern] = st.settings[G.pattern]; st.settings = d; st.playing = false; return said(true); }
    const d = x.kind === 'song' ? X.cleanSong(x.data) : X.cleanPattern(x.data), store = flags & 0x50;
    if (store) (x.kind === 'song' ? st.songs : st.patterns).set(x.kind === 'song' ? s : 16 * s + p, d);
    if (!(flags & 0x10) && (!store || s === st.song)) { if (x.kind === 'song') st.liveSong = d; else st.live[p] = d; }
    if (!(flags & 0x10)) st.playing = false;
    return said(true);
  }
  function set(o, values, tops) { for (const [i, v] of values.entries()) { if (v > tops[i]) return said(false); st.settings[o[i]] = v; } return said(true); }
  function take(m) {
    const d = m.data, s = st.settings;
    if (![0, 2, 3].includes(m.cmd) && m.id && m.id !== id()) return [];
    switch (m.cmd) {
      case 0x00: s[G.id] = d[0]; return said(true);
      case 0x02: return [X.message(id(), 0x03, 0)];
      case 0x08: return [X.message(id(), 0x09, 0, ...st.version)];
      case 0x0e: return set([G.midiOut, G.midiIn, G.usbOut, G.usbIn], d.slice(1), [16, 17, 16, 17]);
      case 0x1a: st.playing = false; return set([G.clockMode], [d[0] - 100], [4]);
      case 0x1b: st.playing = false; return set([G.clockSource], d, [3]);
      case 0x28: return set([G.toUsb, G.softThru, G.toMidi], d, [1, 1, 1]);
      case 0x29: s.set(d.slice(0, 11), G.notes); return said(true);
      case 0x2a: return set([G.chain], d, [2]);
      case 0x2c: return d[0] > 1 ? said(false) : set([G.triggers + d[0]], [d[1]], [11]);
      case 0x2d: return d.length < 15 ? said(false) : set(Array.from(d.slice(0, 15), (_v, i) => G.prefs + i), d.slice(0, 15), Array.from({ length: 15 }, (_v, i) => (i === 9 ? 1 : 2)));
      case 0x77: {
        const [flags, a, b] = d;
        if (flags & 0x20) { const g = Uint8Array.from(s); g[G.clockMode] += 100; return dump(F.SETTINGS, 0, 0, g); }
        if (a > 15 || b > 15) return said(false);
        const live = !(flags & 0x10) && a === st.song;
        return flags & 1 ? dump(live ? 0x01 : 0x11, a, b, live ? st.live[b] : stored(a, b)) : dump(live ? 0x00 : 0x10, a, 0, live ? st.liveSong : storedSong(a));
      }
      case 0x78: return write(m);
      default: return [];
    }
  }
  return {
    state: st, stored, storedSong, ticksPerStep: () => 24 / PER_QUARTER[st.live[0][SHARED.pattern.stepSize]],
    handle(raw) {
      if (raw[0] === 0xfa || raw[0] === 0xfb) { st.playing = [1, 2].includes(st.settings[G.clockSource]); return []; }
      if (raw[0] === 0xfc) { st.playing = false; return []; }
      if (raw[0] !== 0xf0) return [];
      const m = X.parse(raw);
      if (m) return st.settings[G.usbOut] === 16 && ![0x02, 0x08].includes(m.cmd) ? (take(m), []) : take(m);
      const old = X.isOwn(raw) ? X.dumpOf(raw) : null;
      return old ? take(X.parse(X.storeOf(old))) : [];
    },
  };
}
