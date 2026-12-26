// Songs for the AY3: files of AY-3-8910 / YM2149 registers (.ym, .psg) that the user loads, sent frame by frame in the unit's
// AYMID messages (docs/devices/twisted-electrons-ay3.md). No song comes with the editor.
//   parseSong(bytes, fileName) -> { name, author, format, clock (Hz of its sound chip), rate (frames a second), loop, frames: [Map] } | throws
import { REGS, upTo, startMessage, stopMessage, frameMessage } from './twisted-electrons-ay3-data.js';
import { unpackLh5 } from './lh5.js';

/** The bits each register has: periods 12, 5 and 16 bits, mixer, levels, envelope shape. */
const BITS = [255, 15, 255, 15, 255, 15, 31, 63, 31, 31, 31, 255, 255, 15];
const MOST = 400000; // frames: more than two hours
const text = (b, at) => { let s = ''; while (at < b.length && b[at]) s += String.fromCharCode(b[at++]); return [s.trim(), at + 1]; };
const be = (b, at, n) => { let v = 0; for (let i = 0; i < n; i++) v = v * 256 + (b[at + i] ?? 0); return v; };
const le = (b, at, n) => { let v = 0; for (let i = n - 1; i >= 0; i--) v = v * 256 + (b[at + i] ?? 0); return v; };
const id = (b, at, n) => String.fromCharCode(...b.slice(at, at + n));

/** The file inside an LHA archive (.ym files are packed so), or the bytes as they are. */
export function unpackArchive(b) {
  const method = id(b, 2, 5); if (!/^-lh[05]-$/.test(method)) { if (/^-l[hz].-$/.test(method)) throw new Error(`This file is packed with ${method}: unpack it first.`); return b; }
  const packed = le(b, 7, 4), size = le(b, 11, 4), level = b[20]; let at = level === 2 ? le(b, 0, 2) : b[0] + 2, left = packed;
  if (size > 32e6) throw new Error('The packed file is too large.');
  if (level === 1) for (let n = le(b, at - 2, 2); n && at < b.length; n = le(b, at - 2, 2)) { at += n; left -= n; }
  const data = b.slice(at, at + left), out = method === '-lh0-' ? data : unpackLh5(data, size);
  if (!out || out.length !== size) throw new Error('The packed file is damaged.');
  return out;
}

function frameOf(read, shapeKept = true) {
  const f = new Map(); for (const r of upTo(REGS)) { const v = read(r); if (r === 13 && shapeKept && v === 255) continue; f.set(r, v & BITS[r]); } return f;
}
function parseYm(b) {
  const kind = id(b, 0, 4);
  if (/^YM[23]/.test(kind)) {
    const loops = kind === 'YM3b', n = Math.floor((b.length - 4 - (loops ? 4 : 0)) / REGS), at = b.length - 4; if (!n) throw new Error('The song is empty.');
    return { name: '', author: '', format: kind.slice(0, 3), clock: 2000000, rate: 50, loop: loops ? Math.min(n - 1, be(b, at, 4)) : 0, frames: upTo(Math.min(n, MOST)).map((i) => frameOf((r) => b[4 + r * n + i])) };
  }
  if (!/^YM[56]!$/.test(kind) || id(b, 4, 8) !== 'LeOnArD!') throw new Error(`This kind of song is not supported (${kind}).`);
  const n = be(b, 12, 4), attributes = be(b, 16, 4), drums = be(b, 20, 2), clock = be(b, 22, 4), rate = be(b, 26, 2), loop = be(b, 28, 4); let at = 34 + be(b, 32, 2);
  for (let i = 0; i < drums; i++) at += 4 + be(b, at, 4);
  let name, author; [name, at] = text(b, at); [author, at] = text(b, at); [, at] = text(b, at);
  if (!n || n > MOST || at + n * 16 > b.length || !clock || !rate) throw new Error('The song is damaged.');
  const place = attributes & 1 ? (r, i) => at + r * n + i : (r, i) => at + i * 16 + r;
  return { name, author, format: kind.slice(0, 3), clock, rate, loop: Math.min(n - 1, loop), frames: upTo(n).map((i) => frameOf((r) => b[place(r, i)])) };
}
/** PSG: register writes with frame marks. It does not name its clock: most are for the ZX Spectrum. */
function parsePsg(b) {
  const frames = []; let now = null; const next = (n) => { while (n-- > 0 && frames.length < MOST) { now = new Map(); frames.push(now); } };
  for (let at = 16; at < b.length;) {
    const c = b[at++]; if (c === 0xfd) break; if (c === 0xff) next(1); else if (c === 0xfe) next(b[at++] * 4);
    else { if (at >= b.length) break; const v = b[at++]; if (!now) next(1); if (c < REGS) now.set(c, v & BITS[c]); }
  }
  if (!frames.length) throw new Error('The song is empty.');
  return { name: '', author: '', format: 'PSG', clock: 1773400, rate: b[5] > 9 && b[4] > 9 ? b[5] : 50, loop: 0, frames };
}
export function parseSong(bytes) {
  const b = unpackArchive(Uint8Array.from(bytes)); if (id(b, 0, 4) === 'PSG\x1a') return parsePsg(b); if (id(b, 0, 2) === 'YM') return parseYm(b);
  throw new Error('This is not a .ym or .psg song.');
}

/** The clocks a song may be made for, and those of the unit (Settings page). */
export const SONG_CLOCKS = [[1000000, 'Amstrad CPC (1 MHz)'], [1773400, 'ZX Spectrum (1.77 MHz)'], [1789773, 'MSX (1.79 MHz)'], [2000000, 'Atari ST (2 MHz)']];
export const UNIT_CLOCKS = [[2000000, 'Atari (2 MHz)'], [16000000 / 9, 'ZX (1.77 MHz)'], [16000000 / 34, 'Legacy (500 kHz)']];

/** Keeps what the unit holds; gives only what changed, with the periods for the clock of the unit. */
export class Registers {
  constructor(scale = 1) { this.scale = scale; this.song = new Uint8Array(REGS); this.song[7] = 63; this.sent = new Int16Array(REGS).fill(-1); this.shape = false; this.mute = [false, false, false]; }
  take(frame) { for (const [r, v] of frame) { this.song[r] = v; if (r === 13) this.shape = true; } }
  wanted() {
    const w = Uint8Array.from(this.song), period = (lo, most) => { const p = Math.min(most, Math.round((this.song[lo] | (this.song[lo + 1] << 8)) * this.scale)); w[lo] = p & 255; w[lo + 1] = p >> 8; };
    period(0, 4095); period(2, 4095); period(4, 4095); period(11, 65535); w[6] = Math.min(31, Math.round(this.song[6] * this.scale));
    this.mute.forEach((m, v) => { if (m) w[7] |= 9 << v; if (m) w[8 + v] = 0; });
    return w;
  }
  /** The changed registers, or null. */
  flush() {
    const w = this.wanted(), out = new Map(); for (const r of upTo(REGS)) if (r === 13 ? this.shape : w[r] !== this.sent[r]) { out.set(r, w[r]); this.sent[r] = w[r]; }
    this.shape = false; return out.size ? out : null;
  }
}

/** Plays a song with times: opts { song, clock (unit), send(bytes, at), now(), lookahead(), repeat, mute }. */
export class SongStream {
  constructor(o) { this.o = { now: () => performance.now(), lookahead: () => 200, lead: 60, slack: 5, repeat: false, ...o }; this.regs = new Registers(o.clock / (o.songClock ?? o.song.clock)); this.running = false; this.at = 0; this.merged = 0; }
  start() { const t = this.o.now() + this.o.lead; this.t0 = this.line = t; this.n = 0; this.at = 0; this.running = true; this.emit(startMessage(), t); this.pump(); }
  emit(m, t) { const at = Math.max(t, this.line); this.o.send(m, at); this.line = at + m.length / 3.125; }
  /** Sends the frames due within the look-ahead; a frame that finds the line busy goes with the next one. */
  pump() {
    const { song } = this.o; while (this.running) {
      const t = this.t0 + (this.n * 1000) / song.rate; if (t > this.o.now() + this.o.lookahead()) return;
      if (this.at >= song.frames.length) { if (!this.o.repeat) { this.stop(); return; } this.at = song.loop; }
      this.regs.take(song.frames[this.at++]); this.n++; this.regs.mute = this.o.mute ?? this.regs.mute;
      if (this.line > t + this.o.slack) { this.merged++; continue; } const m = this.regs.flush(); if (m) this.emit(frameMessage(m), t);
    }
  }
  stop() { if (!this.running) return; this.running = false; this.emit(stopMessage(), Math.max(this.o.now(), this.line)); }
  /** Milliseconds played. */
  position() { return Math.max(0, Math.min(this.o.now() - this.t0, (this.n * 1000) / this.o.song.rate)); }
}
