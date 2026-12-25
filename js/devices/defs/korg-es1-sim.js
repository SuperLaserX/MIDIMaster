// Demo mode: an ES-1 that answers as its own program does (tests/korg-es1-emu.test.js holds the two side by side).
import * as D from './korg-es1-data.js';

function demoPattern(tempo, more, lines) {
  const d = D.initPattern(); d[0] = tempo >> 1; d[1] = (tempo & 1) << 7;
  for (const [n, sample, steps, set = {}] of lines) { const p = D.part(n); D.setSample(d, n, sample); for (const s of steps) D.setBit(d, p.steps, s, 1); for (const [k, v] of Object.entries(set)) d[p[k]] = v; }
  more?.(d); return d;
}
export function es1Sim({ protect = 0 } = {}) {
  const four = [0, 4, 8, 12], eight = [0, 2, 4, 6, 8, 10, 12, 14];
  const patterns = D.upTo(D.PATTERNS).map(() => D.initPattern());
  patterns[0] = demoPattern(124, (d) => { d[D.AT.form] = 0; d[D.AT.type] = 9; d[D.AT.edit1] = 90; D.setBit(d, D.AT.accSteps, 0, 1); d[D.AT.accent] = 80; }, [[0, 0, four], [1, 1, [4, 12]], [7, 2, eight, { level: 80 }], [8, 3, [2, 10], { level: 70 }]]);
  patterns[1] = demoPattern(96, (d) => { d[D.AT.form] = 1; d[D.AT.swing] = 8; const p = D.part(5); d[p.motion] = 1; d[p.dest] = 0; D.upTo(16).forEach((s) => { d[p.values + s] = 56 + s; }); }, [[0, 4, [0, 7, 10, 16, 23, 26]], [1, 5, [4, 12, 20, 28]], [5, 6, [2, 6, 11, 14, 18, 22, 27, 30], { flags: 1 }], [7, 2, D.upTo(32)]]);
  patterns[2] = demoPattern(140, (d) => { d[D.AT.form] = 0x20; }, [[0, 0, [0, 6]], [7, 2, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]], [1, 1, [3, 9]]]);
  const songs = D.upTo(D.SONGS).map(() => D.initSong());
  songs[0] = D.songBytes([{ pattern: 0, events: [] }, { pattern: 0, events: [[8, 0x01, 90], [12, 0x81, 0]] }, { pattern: 1, events: [] }, { pattern: 0, events: [] }], songs[0]);
  const global = D.initGlobal(); global[2] = protect;
  const st = { edit: Uint8Array.from(patterns[0]), at: 0, patterns, song: Uint8Array.from(songs[0]), songAt: 0, songs, global, mode: 'pattern', playing: false, muted: D.upTo(D.PARTS).map(() => 0), halves: [0, 0], nrpn: [0, 0], notes: [] };
  const ctx = () => ({ channel: st.global[0] }), say = (fn) => Uint8Array.of(0xf0, 0x42, 0x30 | st.global[0], D.MODEL, fn, 0xf7);
  const go = (i) => { st.at = i; st.edit = Uint8Array.from(st.patterns[i]); };
  return {
    state: st,
    handle(b) {
      const s = b[0], ch = st.global[0];
      if (s === 0xf0) {
        if (b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [Uint8Array.of(0xf0, 0x7e, ch, 6, 2, 0x42, 0x57, 0, 0, 0, 4, 0, 1, 0, 0xf7)];
        if (!D.isOurs(b) || (b[2] & 15) !== ch) return [];
        if (st.playing) return [say(0x24)];
        const fn = b[4], d = D.dump(b);
        if (fn === 0x10) return [D.M.pattern(ctx(), st.edit)];
        if (fn === 0x1c) return [D.M.patterns(ctx(), Uint8Array.from(st.patterns.flatMap((p) => Array.from(p))))];
        if (fn === 0x0a) return [D.M.song(ctx(), st.song)];
        if (fn === 0x0b) return [D.M.songs(ctx(), D.joinSongs(st.songs))];
        if (fn === 0x0e) return [D.M.global(ctx(), st.global)];
        if (fn === 0x11) { st.patterns[b[6] & 127] = D.asStored(st.edit); go(b[6] & 127); return [say(0x21)]; }
        if (fn === 0x1a) { st.songs[b[5] & 15] = Uint8Array.from(st.song); st.songAt = b[5] & 15; return [say(0x21)]; }
        if (!d) return [say([0x40, 0x4c, 0x58, 0x57, 0x51].includes(fn) ? 0x24 : 0x26)];
        if (fn === 0x40) { st.edit = D.asTaken(d); return [say(0x23)]; }
        if (fn === 0x58) { st.song = d; return [say(0x23)]; }
        if (fn === 0x51) { const keep = [st.global[0], st.global[2]]; st.global = Uint8Array.from(d); [st.global[0], st.global[2]] = keep; return [say(0x23)]; }
        if (st.global[2]) return [say(0x24)];
        if (fn === 0x4c) { st.patterns = D.upTo(D.PATTERNS).map((i) => d.slice(i * D.PATTERN, (i + 1) * D.PATTERN)); go(st.at); }
        if (fn === 0x57) { st.songs = D.songsOf(d); st.song = Uint8Array.from(st.songs[st.songAt]); }
        return [say(0x23)];
      }
      if (s === 0xfa || s === 0xfb) { if (st.global[14]) st.playing = true; return []; }
      if (s === 0xfc) { st.playing = false; return []; }
      if ((s & 15) !== ch) return [];
      if ((s & 0xf0) === 0xc0 && st.mode === 'pattern') go(b[1] & 127);
      if ((s & 0xf0) === 0x90 && b[2]) st.notes.push(b[1]);
      if ((s & 0xf0) === 0xb0) for (let i = 1; i + 1 < b.length; i += 3) {
        if (b[i] === 99) st.nrpn[0] = b[i + 1]; else if (b[i] === 98) st.nrpn[1] = b[i + 1];
        else if (b[i] === 6 && st.nrpn[0] === 5 && st.mode === 'pattern') { if (st.nrpn[1] === 0x6b || st.nrpn[1] === 0x6c) { st.halves[st.nrpn[1] - 0x6b] = b[i + 1]; D.mutesFrom(st.muted, st.halves); } else D.takeLive(st.edit, st.nrpn[1], b[i + 1]); }
      }
      return [];
    },
  };
}
