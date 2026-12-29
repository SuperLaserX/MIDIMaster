// A Blast Beats for the demo and the tests: it answers as firmware 7.1 does (compared with it in
// tests/twisted-electrons-blast-beats-emu.test.js), and a card in memory with a made-up song.
import * as D from './twisted-electrons-blast-beats-data.js';

const { upTo } = D, step = (s, fresh) => D.parse(s) ?? fresh;
/** The message the unit sends for its pattern. */
export function liveMessage(d, { track = 0, page = 0 } = {}) {
  const b = [0xf0, 0x7d, 0x42, 0x42, 0x01, d[D.P.place], track, page, ...upTo(10).map((t) => Math.min(3, d[D.PD.counts + t]))];
  for (const i of upTo(64)) b.push(d[i] & 63); for (const i of upTo(64)) b.push(upTo(4).reduce((x, s) => x | D.hit(d, 6 + s, i) << s, 0)); for (const s of upTo(4)) for (const i of upTo(64)) b.push(D.note(d, s, i)); for (const s of upTo(4)) b.push(D.octave(d, 6 + s) + 8); return Uint8Array.from([...b, 0xf7]);
}
const ORDER = [0, 1, 0x1e, 0x1f, 0x20, 0x21, 0x22, 0x23, 9, 0xa, 0xb, 0xc, 0xd, 0x46, 0x47, 0x48, 3, 4, 5, 6, 7, 0x12, 0x13, 8, 0xf, 0x1d, 0x17, 0x18, 0x19, 0x1a];
export const settingsMessage = (d) => Uint8Array.from([0xf0, 0x7d, 0x42, 0x42, 0x11, ORDER.length, ...ORDER.flatMap((n) => [n, d[n < 2 ? D.VERSION + n : D.settingAt(n)]]), 0xf7]);
export function demoPattern(n) {
  const d = D.initPattern(n), len = [16, 32, 16, 64][n % 4]; for (const t of upTo(10)) D.setLength(d, t, len);
  for (const i of upTo(len)) { if (i % 4 === 0 || (n % 3 === 1 && i % 16 === 10)) D.setHit(d, 0, i, 1); if (i % 8 === 4) D.setHit(d, 1, i, 1); if (i % 2 === 0) D.setHit(d, i % 8 === 6 ? 4 : 3, i, 1); if ((i + n) % 11 === 9) D.setHit(d, 2, i, 1); if (i % 32 === 0) D.setHit(d, 5, i, 1); for (const s of upTo(4)) if ((i * (s + 3) + n) % (5 + s) === 0) { D.setHit(d, 6 + s, i, 1); D.setNote(d, s, i, [0, 24, 24, 12][s] + [0, 3, 7, 10, 12][(i + n + s) % 5]); } }
  d[D.PD.kit] = n % 3; d[D.PD.swing] = n % 4; d[D.P.scale] = n % 10; D.setNudge(d, 3, 2, 2); d[D.P.lanes + 64 * 2 + 4] = 5; D.setMove(d, 0x05, 4, 9); D.setMove(d, 0x05, 12, 3); return d;
}
export const demoDrums = (n) => { const d = D.initDrums(); for (const i of upTo(39)) if (i && d[i]) d[i] = Math.max(1, Math.min(15, d[i] + ((n * 7 + i * 5) % 5) - 2)); return d; };
export const demoSynths = (n) => Uint8Array.from(upTo(4).flatMap((s) => { const d = D.initSynth(), r = (k, m) => (n * 7 + s * 5 + k * 3) % m; d[3] = D.ALGORITHM_FROM[r(1, 5)]; d[2] = r(2, 8) * 2; d[0] = 6 + r(3, 6); d[7] = 7 + r(4, 7); d[0xe] = 6 + r(5, 8); d[1] = r(6, 3) * 2; d[4] = 1 + r(7, 4); d[9] = 1 + r(8, 3); d[0x12] = 1 + r(9, 4); d[6] = 5 + r(10, 9); d[0xd] = 7 + r(11, 7); return [...d]; }));
/** The files of a card: a song of two patterns in bank 1, song 1, and the ten kits of variation 1. */
export function demoFiles() {
  const out = new Map(); let auto = D.initAuto(); const song = 'SONGS/BANK1/SONG1/';
  for (const n of upTo(4)) { const w = D.writePattern(demoPattern(n), n, auto); auto = w.auto; const [a, b, c] = D.PATTERN_FILES(n); out.set(song + a, w.patd); out.set(song + b, w.pats); out.set(song + c, w.nudg); }
  const s = D.readSong(auto, null); D.setTempo(s, 118); s[D.SONG.last] = 3; s.set([0, 1, 0, 2], D.SONG.chain); const w = D.writeSong(s, auto); out.set(`${song}AUTO.BB`, w.auto); out.set(`${song}CHAIN.BB`, w.chain);
  for (const k of upTo(D.KITS)) { out.set(`KITS/BANK1/DRUM${k + 1}.BB`, demoDrums(k)); out.set(`KITS/BANK1/SYNT${k + 1}.BB`, demoSynths(k)); } return out;
}

export function simulate() {
  const st = { patterns: upTo(16).map(demoPattern), n: 0, setup: D.initSetup(), kit: new Uint8Array(D.KIT), assigned: new Uint8Array(16), notes: [], contact: false, tool: false, playing: false, mutes: 0 };
  const channel = (n) => st.setup[D.settingAt(n)], write = (n, v) => { const i = D.settingAt(n); if (i >= 0) st.setup[i] = Math.min(D.SETTINGS[i][1], v); };
  return { state: st, handle(raw) {
    const now = st.patterns[st.n], k = raw[0] & 0xf0, c = raw[0] & 15, show = () => (st.contact && !st.playing ? [liveMessage(now)] : []);
    if (raw[0] === 0xfa) st.playing = true; else if (raw[0] === 0xfc) st.playing = false;
    if (raw[0] === 0xf0) {
      const m = step(raw, null); if (!m) return []; if (m.kind === 'ask') { if (m.what === 'settings') { st.tool = true; return [settingsMessage(st.setup)]; } st.contact = true; return [liveMessage(now)]; }
      if (m.kind === 'drum' || m.kind === 'synth') st.contact = true;
      if (m.kind === 'drum' && m.track < 6 && D.hit(now, m.track, m.step & 63) !== m.on) { D.setHit(now, m.track, m.step & 63, m.on); return show(); }
      if (m.kind === 'synth' && m.synth < 4) { D.setHit(now, 6 + m.synth, m.step & 63, m.on); if (m.on) D.setNote(now, m.synth, m.step & 63, m.note); return show(); }
      if (m.kind === 'set') { st.tool = true; for (const [n, v] of m.list) write(n, v); } return [];
    }
    if (k === 0x80 || (k === 0x90 && !raw[2])) { if (st.tool) write(raw[1], raw[2]); return []; } if (k === 0x90) st.notes.push([c, raw[1]]);
    if (k === 0xb0) { const v = raw[2] >> 3; if (c === channel(9)) { for (const [at, n] of D.DRUM_CC) if (n === raw[1]) { st.kit[at] = v; if (at === 0x13) st.kit[0x97] = 1; } } for (const s of upTo(4)) if (c === channel(0xa + s) && raw[1] >= D.SYNTH_CC && raw[1] < D.SYNTH_CC + D.SYNTH) st.kit[D.SYNTH_AT + D.SYNTH * s + raw[1] - D.SYNTH_CC] = v; }
    if (k === 0xc0 && c === channel(0x48)) { if (raw[1] < 16) { st.n = raw[1]; return st.contact ? [liveMessage(st.patterns[st.n])] : []; } if (raw[1] < 26) st.assigned[st.n] = raw[1] - 16; } return [];
  } };
}
