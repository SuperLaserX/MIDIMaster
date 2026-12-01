// A Korg microKorg board for its OS 1.03, on the MS2000 board model (tools/korg/ms2000_machine.mjs: the same
// H8S, flash, RAM, SCI1 MIDI, TPU, DMAC / SCI0 DSP link). The firmware archive holds the whole 29LV800B flash
// (z:/firmwares/korg/microKorg/Korg_microKorg_v1.03.zip) read as little-endian words: re/microkorg/fw/flash.bin
// is that dump with the bytes of each word swapped (`node tools/korg/microkorg_machine.mjs swap IN OUT`).
// Its layout is the MS2000 one: OS at 0 (reset 000810h), 040000 "KORG 01 00 58 01" (DSP data), 0A0000
// "KORG 01 00 58 02" the user memory (global 0A0010, 128 programs 0A0400), 0B0000 the preload (factory) programs.
//
// What differs from the MS2000 board (found running the OS):
// - Panel and keyboard: P1DR bits 0-3 select a row, P1DR bits 5-7 and P2DR drive the LED matrix (the OS keeps it in
//   406808-40682F). With PBDR bit 0 set the OS reads the panel, rows 0-7 on PORT5 and PORT4 (0 = pressed): PORT5
//   row 3 / PORT4 row 3 bits 0-2 the EDIT SELECT 2 positions PATCH 1 ... MIDI, row 4 / PORT4 row 4 bits 0-2 EDIT
//   SELECT 1 VOICE ... LFO 2 (no bit: PERFORM), row 5 the BANK SELECT dial 1-8, row 6 the keys (below), row 7 the
//   PROGRAM NUMBER keys 1-8. With PBDR bit 0 clear it reads the keyboard: rows 0-4 the first contacts of 40 keys,
//   rows 8-12 the second ones (PANEL below; found pressing each bit and reading the edit state, the display, the
//   LEDs and the edit buffer).
// - A/D (ADDRA-ADDRD, two scan groups by ADCSR CH2): 0 / 1 the wheels, 2 the battery, 3-7 knobs 1-5. A low
//   battery reading puts the OS into its battery warning ("bAt", FFF134 = 4), where it ignores SysEx.
// - Display: 3 seven-segment digits, 40680C (first), 40680B, 40680A, segments a-g in bits 7-1, the point in bit 0;
//   the OS converts characters with its routine at 022F36 (font in the boot block at 001816); `text()` reads back
//   the characters it converted.
// - RAM: edit buffer 4027B8 (the synth timbres: a vocoder program's data is kept elsewhere; read it with 10),
//   compare buffer 4028B6, global 402BB0 (global MIDI channel 402BB9).
//
// const m = new MicrokorgMachine(); m.boot(); m.send([...]); m.run(cycles); m.led()
import { readFileSync, writeFileSync } from 'node:fs';
import { Ms2000Machine } from './ms2000_machine.mjs';
import { unpack, pack } from '../../js/devices/defs/korg-ms2000.js';

const ROOT = new URL('../../', import.meta.url);
export const MK_FLASH = new URL('re/microkorg/fw/flash.bin', ROOT);
export const RAM = { edit: 0x4027b8, compare: 0x4028b6, global: 0x402bb0, channel: 0x402bb9, mode: 0xfff134, led: 0x406808 };
const CHAR_SEG = 0x22f36;
// the OS segment routine: the font index it reads at 6860 (001815 + index) and the digit write at 6876; index 0
// is "-", 1-10 the digits, 11-36 A-Z, 37-62 a-z, then _ / # (space) % $ & (found calling its entries 6932, ASCII,
// and 6834, hex digits, with every code)
const FONT_READ = 0x6860, DIGIT_WRITE = 0x6876;
const FONT = `-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_/# %$&`;
// The panel matrix (PORT5 rows unless `p4`): [row, bit]
export const PANEL = {
  keys: {
    shift: [6, 0], bankSide: [6, 1], timbreSelect: [6, 2], write: [6, 3], octaveUp: [6, 4], octaveDown: [6, 5],
    arpeggiator: [6, 6], ...Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`program${i + 1}`, [7, i]])),
  },
  // EDIT SELECT 1 positions 0-10 (VOICE ... LFO 2) are edit pages 0-10, EDIT SELECT 2 positions 0-10 (PATCH 1 ...
  // MIDI) pages 11-21; PERFORM is PORT4 bit 3 of each dial row (with no contact the OS keeps the last position)
  page: (n) => (n < 8 ? [4, n] : n < 11 ? [4, n - 8, 'p4'] : n < 19 ? [3, n - 11] : [3, n - 19, 'p4']),
  perform: [[4, 3, 'p4'], [3, 3, 'p4']],
  bank: (g) => [5, g],
};
export const PAGES = ['VOICE', 'PITCH', 'OSC 1', 'OSC 2', 'MIXER', 'FILTER', 'FILTER EG', 'AMP', 'AMP EG', 'LFO 1', 'LFO 2',
  'PATCH 1', 'PATCH 2', 'PATCH 3', 'PATCH 4', 'MOD FX', 'DELAY', 'EQ', 'ARPEG. A', 'ARPEG. B', 'GLOBAL', 'MIDI'];

export class MicrokorgMachine extends Ms2000Machine {
  constructor(opt = {}) {
    const flash = opt.flash || MK_FLASH;
    super({ ...opt, flash, os: flash, codeEnd: opt.codeEnd ?? 0x2e000, rack: false });
    this.breaks = new Map();
    // A/D channels (0-1023): wheels in the middle, the battery full, the knobs in the middle
    this.ad = opt.ad ? Uint16Array.from(opt.ad) : Uint16Array.from([512, 512, 1023, 512, 512, 512, 512, 512]);
    this.rows = new Uint8Array(16).fill(0xff); // panel rows 0-7 on PORT5 by P1DR bits 0-2, 0 = pressed
    this.rows4 = new Uint8Array(8).fill(0xff); // panel rows 0-7 on PORT4
    this.notes = new Uint8Array(16).fill(0xff); // the keyboard matrix (P1DR rows 0-4 and 8-12), 0 = pressed
    // the characters the OS puts on the display: its segment routine reads the font at 001815 + index (6860, the
    // index in R0L), then writes the digit (6876); `text()` gives them back exactly (no S / 5 ambiguity)
    this.cells = [' ', ' ', ' '];
    this.fontIdx = -1;
    this.breaks.set(FONT_READ, (m) => { m.fontIdx = m.cpu.r[0] & 0xff; });
  }
  w8(a, v) {
    if (a >= RAM.led + 2 && a <= RAM.led + 4) {
      const i = RAM.led + 4 - a, old = this.mem[a];
      if (this.cpu.lastPc === DIGIT_WRITE && this.fontIdx >= 0) this.cells[i] = FONT[this.fontIdx] ?? `{${this.fontIdx}}`;
      else if ((v & 0xfe) === 0) this.cells[i] = ' ';
      else if ((v & 0xfe) !== (old & 0xfe)) this.cells[i] = `{${(v & 0xfe).toString(16)}}`;
    }
    super.w8(a, v);
  }
  /** Close (or open) one panel contact: [row, bit, 'p4'?]. */
  contact([row, bit, port], on = true) {
    const a = port === 'p4' ? this.rows4 : this.rows;
    if (on) a[row] &= ~(1 << bit); else a[row] |= 1 << bit;
  }
  /** Press a key (PANEL.keys name) for `hold` cycles and let it go; `run` cycles after. */
  press(name, { hold = 1e6, after = 1e6 } = {}) {
    this.contact(PANEL.keys[name]); this.run(hold);
    this.contact(PANEL.keys[name], false); this.run(after);
  }
  /** Turn one EDIT SELECT dial to edit page n (0-21) and the other to PERFORM, or both to PERFORM (n < 0). */
  editPage(n, settle = 1e6) {
    for (const r of [3, 4]) { this.rows[r] = 0xff; this.rows4[r] = 0xff; }
    PANEL.perform.forEach((c, i) => { if (n < 0 || (i === 0) !== (n < 11)) this.contact(c); });
    if (n >= 0) this.contact(PANEL.page(n));
    this.run(settle);
  }
  /** The display as text, from the characters the OS converted: 3 characters, a lit point as "." after one. */
  text() {
    const d = this.digits();
    return this.cells.map((c, i) => ((d[i] & 0xfe) ? c : ' ') + (d[i] & 1 ? '.' : '')).join('');
  }
  ioRead(a) {
    if (a >= 0xffff90 && a <= 0xffff97) {
      const ch = ((this.reg[0x198] & 4) ? 4 : 0) + ((a - 0xffff90) >> 1);
      const v = (this.ad[ch] << 6) & 0xffc0;
      return (a & 1) ? v & 0xff : v >> 8;
    }
    // PBDR (FFFF6E) bit 0 picks the matrix: 1 the panel (rows P1DR bits 0-2, read on PORT5 and PORT4), 0 the
    // keyboard (P1DR rows 0-4 the first contacts, 8-12 the second: 40 keys, the time between them the velocity)
    if (a === 0xffff55) return (this.reg[0x16e] & 1) ? this.rows[this.reg[0x160] & 7] : this.notes[this.reg[0x160] & 15];
    if (a === 0xffff54 && (this.reg[0x16e] & 1)) return this.rows4[this.reg[0x160] & 7];
    return super.ioRead(a);
  }
  /** Reset and run until the program number is on the display ("A.11": the start-up message scrolls first). */
  boot(maxCycles = 80e6) {
    this.reset();
    this.run(maxCycles, (m) => [0xef, 0x3f].includes(m.mem[RAM.led + 4]));
    this.run(4e6);
  }
  /** Segments of a character as the OS makes them (its routine 022F36). */
  seg(c) {
    this.font ??= new Map();
    if (!this.font.has(c)) this.font.set(c, this.call(CHAR_SEG, { 0: c.charCodeAt(0) }, 1e5)[0] & 0xff);
    return this.font.get(c);
  }
  /** A text as the display would show it: 3 characters, a point after a character as ".". */
  segments(text) {
    const out = [];
    for (const ch of String(text)) { if (ch === '.' && out.length) out[out.length - 1] |= 1; else out.push(this.seg(ch)); }
    while (out.length < 3) out.unshift(0);
    return out.slice(-3);
  }
  /** The three digits now on the display (segment bytes, first digit first). */
  digits() { return [this.mem[RAM.led + 4], this.mem[RAM.led + 3], this.mem[RAM.led + 2]]; }
  /** True when the display shows `text` (rendered with the OS font). */
  shows(text) { const s = this.segments(text); const d = this.digits(); return s.every((x, i) => x === d[i]); }
  /** The display read back as text: each digit as the first character of the font with its segments. */
  led() {
    if (!this.rev) {
      this.rev = new Map();
      for (const c of '0123456789AbCdEFGHIJKLMnoPqrStUWXYcehiu-_/ ') { const s = this.seg(c); if (!this.rev.has(s)) this.rev.set(s, c); }
    }
    return this.digits().map((s) => `${this.rev.get(s & 0xfe) ?? `{${(s & 0xfe).toString(16)}}`}${s & 1 ? '.' : ''}`).join('');
  }
}

/** The microKorg OS as a unit: messages run to their answers. */
export class MicrokorgOs {
  constructor(opt = {}) {
    this.m = new MicrokorgMachine(opt);
    this.m.boot();
  }
  get channel() { return this.m.mem[RAM.channel] & 15; }
  sx(...b) { return [0xf0, 0x42, 0x30 | this.channel, 0x58, ...b, 0xf7]; }
  /**
   * Send one message and run until its answer: `want` a function code or a list of them; by default the answers a
   * microKorg message gets (dumps 23 / 24 / 26, a write 21 / 22, a request its dump); other messages run `quiet`
   * cycles. A whole 4C / 50 is answered only after its flash work (about 2 x 10^8 cycles).
   */
  send(bytes, { want = null, quiet = 1e6, max = 400e6 } = {}) {
    const m = this.m;
    const f = bytes[0] === 0xf0 && bytes[1] === 0x42 && bytes[3] === 0x58 ? bytes[4] : -1;
    const wants = want !== null ? [].concat(want) : ({ 0x40: [0x23, 0x24, 0x26], 0x4c: [0x23, 0x24, 0x26], 0x51: [0x23, 0x24, 0x26], 0x50: [0x23, 0x24, 0x26],
      0x11: [0x21, 0x22, 0x24, 0x26], 0x10: [0x40, 0x24], 0x1c: [0x4c, 0x24], 0x0e: [0x51, 0x24], 0x0f: [0x50, 0x24] })[f] ?? null;
    m.send(Array.from(bytes));
    const c0 = m.cycles;
    const replies = [];
    while (m.cycles - c0 < max) {
      m.run(500000);
      replies.push(...m.takeSysex());
      if (wants ? replies.some((r) => wants.includes(r[4]) || (r[1] === 0x7e && bytes[1] === 0x7e)) : m.midiIn.length === 0 && m.cycles - c0 > quiet) break;
      if (bytes[1] === 0x7e && replies.length) break;
    }
    return { replies };
  }
  ask(f, want) { const r = this.send(this.sx(f), { want }).replies.find((x) => x[4] === want); return r ? unpack(r.slice(5, -1)) : null; }
  program() { return this.ask(0x10, 0x40)?.slice(0, 254) ?? null; }
  global() { return this.ask(0x0e, 0x51)?.slice(0, 200) ?? null; }
  all() { return this.ask(0x0f, 0x50)?.slice(0, 254 * 128 + 200) ?? null; }
  programs() { return this.ask(0x1c, 0x4c)?.slice(0, 254 * 128) ?? null; }
  load(f, data) { return this.send([...this.sx(f).slice(0, -1), ...pack(data), 0xf7]).replies; }
  write(n) { return this.send(this.sx(0x11, 0, n & 0x7f)).replies; }
  /** The user memory (flash 0A0010 global, 0A0400 programs) as the OS keeps it. */
  flashPrograms() { return this.m.mem.slice(0xa0400, 0xa0400 + 254 * 128); }
  flashGlobal() { return this.m.mem.slice(0xa0010, 0xa0010 + 200); }
  /** The edit buffer as the OS sends it (10): the RAM buffer 4027B8 holds the synth timbres only, a vocoder
   *  program's data is kept elsewhere and put together by the dump. */
  edit() { return this.program(); }
  ramEdit() { return this.m.mem.slice(RAM.edit, RAM.edit + 254); }
}

// node tools/korg/microkorg_machine.mjs swap IN OUT: the archive image with each word's bytes swapped
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop()) && process.argv[2] === 'swap') {
  const d = Uint8Array.from(readFileSync(process.argv[3]));
  for (let i = 0; i + 1 < d.length; i += 2) { const t = d[i]; d[i] = d[i + 1]; d[i + 1] = t; }
  writeFileSync(process.argv[4], d);
  console.log(`swapped ${d.length} bytes -> ${process.argv[4]}`);
}
