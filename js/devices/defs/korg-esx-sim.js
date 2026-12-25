// Demo mode: an ESX-1 or EMX-1 that answers as its own program does (tests/korg-esx-emu.test.js holds the two side by side).
import { upTo, patternLabel, PATTERNS, SONGS, setBit, setName, put16 } from './korg-esx-data.js';

export function esxSim(D, { protect = 0 } = {}) {
  const { M } = D, four = [0, 4, 8, 12], start = D.initGlobal(); if (!D.X) D.initGlobal().forEach((v, i) => { start[i] = v; });
  if (!D.X) upTo(35).forEach((i) => { start[D.global.cc + i] = [12, 13, 14, 15, 16, 17, 18, 19, 74, 71, 79, 20, 21, 5, 10, 75, 7, 22, 23, 91, 24, 25, 26, 27, 28, 29, 30, 31, 33, 34, 35, 36, 37, 39, 40][i]; }); // (our own numbers)
  const patterns = upTo(PATTERNS).map((i) => { const d = D.initPattern(), n = setName(d, `Init ${patternLabel(i)}`); return n; });
  const demo = (i, name, bpm, make) => { const d = setName(patterns[i], name); put16(d, 8, bpm * 128); make(d); patterns[i] = d; };
  const hit = (d, n, steps, sound) => { const p = D.parts[n]; if (p.k.sample !== undefined) put16(d, p.at, sound); else d[p.at] = sound; for (const s of steps) setBit(d, p.at + p.k.steps, s, 1); };
  const line = (d, n, sound, notes) => { const p = D.parts[n]; if (p.k.sample !== undefined) put16(d, p.at, sound); notes.forEach(([s, v, g]) => { d[p.at + p.k.notes + s] = v; d[p.at + p.k.gates + s] = g; }); };
  demo(0, 'Demo 1', 126, (d) => { hit(d, 0, four, 0); hit(d, 1, [4, 12], 21); hit(d, 7, [2, 6, 10, 14], 54); line(d, D.keyParts[0], 140, [[0, 36, 7], [6, 36, 3], [10, 39, 5]]); put16(d, D.motionAt(0), D.DESTS.find((x) => x.n === D.keyParts[0] && x.k === 'cutoff').id); upTo(16).forEach((s) => { d[D.motionAt(0) + 2 + s] = 40 + 5 * s; }); D.put(d, D.field(D.keyParts[0], 'motion'), 1); });
  demo(1, 'Demo 2', 94, (d) => { d[0x0b] = 1; d[0x0a] = 6; hit(d, 0, [0, 7, 10, 16, 23], 3); hit(d, 1, [4, 12, 20, 28], 25); hit(d, 8, upTo(32).filter((s) => s % 2 === 0), 55); line(d, D.keyParts[1], 142, [[0, 60, 15], [16, 63, 11]]); });
  demo(2, 'Waltz', 140, (d) => { d[0x0b] = 0x20; d[0x0d] = 11; hit(d, 0, [0], 1); hit(d, 5, [4, 8], 50); });
  const songs = upTo(SONGS).map(() => D.initSong());
  songs[0] = setName(D.songBytes([{ pattern: 0, offset: 0, events: [] }, { pattern: 0, offset: 3, events: [[4, D.NOTE, 10 << 8 | 40, 3], [8, D.DESTS[0].id, 90, 0xaaaa], [12, D.MUTES, 0, 1]] }, { pattern: 1, offset: 0, events: [] }], songs[0]), 'DemoSong');
  start[0] = protect;
  const st = { edit: Uint8Array.from(patterns[0]), at: 0, patterns, song: Uint8Array.from(songs[0]), songAt: 0, songIn: 0, songs, global: start, mode: 'pattern', playing: false, bank: [0, 0], nrpn: {}, notes: [] };
  const ctx = () => ({ channel: st.global[7] & 15 }), say = (fn) => Uint8Array.of(0xf0, 0x42, 0x30 | st.global[7] & 15, D.MODEL, fn, 0xf7);
  const go = (i) => { st.at = i; st.edit = Uint8Array.from(st.patterns[i]); }, goSong = (i) => { st.songAt = st.songIn = i; st.song = Uint8Array.from(st.songs[i]); }; // songAt: selected; songIn: the one held for editing (another comes with Play)
  function one(b) {
    const s = b[0], ch = st.global[7] & 15;
    if (s === 0xf0) {
      if (b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [Uint8Array.of(0xf0, 0x7e, ch, 6, 2, 0x42, D.MODEL, 0, 0, 0, 2, 0, 1, 0, 0xf7)];
      if (!D.isOurs(b) || (b[2] & 15) !== ch || !(st.global[D.global.filter] & 2)) return [];
      if (st.playing) return [say(0x24)];
      const fn = b[4], d = D.dump(b);
      if (fn === 0x10) return [M.pattern(ctx(), st.edit)];
      if (fn === 0x0a) return [M.song(ctx(), st.song)];
      if (fn === 0x0b) return [M.songs(ctx(), D.joinSongs(st.songs))];
      if (fn === 0x0e) return [M.global(ctx(), st.global)];
      if (fn === 0x1c) { const data = new Uint8Array(D.PATTERN * 64); upTo(64).forEach((i) => data.set(st.patterns[(b[5] & 3) * 64 + i], i * D.PATTERN)); return [M.bank(ctx(), b[5] & 3, data)]; }
      if (fn === 0x11) { if (st.global[0]) return [say(0x22)]; const i = (b[5] & 1) << 7 | b[6] & 127; st.edit = D.filled(st.edit); st.patterns[i] = Uint8Array.from(st.edit); st.at = i; return [say(0x21)]; }
      if (fn === 0x1a) { if (st.global[0]) return [say(0x22)]; st.songs[b[5] & 63] = Uint8Array.from(st.song); st.songAt = st.songIn = b[5] & 63; return [say(0x21)]; }
      if (!d) return [say([0x40, 0x4c, 0x58, 0x57, 0x51].includes(fn) ? 0x24 : 0x26)];
      if (fn === 0x40) { st.edit = d; return [say(0x23)]; }
      if (fn === 0x58) { st.song = d; return [say(0x23)]; }
      if (fn === 0x51) { D.KEPT.forEach((i) => { d[i] = st.global[i]; }); st.global = Uint8Array.from(d); return [say(0x23)]; }
      if (st.global[0]) return [say(0x24)];
      if (fn === 0x4c) { upTo(64).forEach((i) => { st.patterns[b[5] * 64 + i] = d.slice(i * D.PATTERN, (i + 1) * D.PATTERN); }); go(st.at); }
      if (fn === 0x57) { st.songs = D.songsOf(d); goSong(st.songIn); }
      return [say(0x23)];
    }
    if (s === 0xf3) { if (st.mode === 'song') st.songAt = b[1] & 63; return []; }
    if (s === 0xfa || s === 0xfb) { if (st.global[D.global.clock]) { st.playing = true; if (st.mode === 'song' && st.songIn !== st.songAt) goSong(st.songAt); } return []; }
    if (s === 0xfc) { st.playing = false; return []; }
    if ((s & 0xf0) === 0x90 && b[2]) st.notes.push([s & 15, b[1]]);
    if ((s & 0xf0) === 0xc0 && (s & 15) === ch && st.mode === 'pattern' && st.global[D.global.filter] & 8) go((st.bank[1] & 1) << 7 | b[1] & 127);
    if ((s & 0xf0) === 0xb0 && st.global[D.global.filter] & 4) {
      const c = b[1], v = b[2], n = st.nrpn[s & 15] ??= [0, 0];
      if (c === 99) n[0] = v; else if (c === 98) n[1] = v; else if (c === 0 || c === 32) { if ((s & 15) === ch) st.bank[c ? 1 : 0] = v; } else D.takeLive(st.edit, s & 15, c === 6 ? n[0] << 7 | n[1] : null, c, v, st.global);
    }
    return [];
  }
  return {
    state: st,
    /** One or several messages in a row. */
    handle(b) {
      if (b[0] === 0xf0) return one(b);
      const out = []; for (let i = 0; i < b.length;) { let n = 1; while (i + n < b.length && b[i + n] < 128) n++; out.push(...one(b.subarray ? b.subarray(i, i + n) : b.slice(i, i + n))); i += n; } return out;
    },
  };
}
