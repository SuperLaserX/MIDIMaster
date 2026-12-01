// The Rocktron Intellifex LTD v1.0 board as its own code addresses it, for the 8031 emulator of the Alesis work
// (tools/alesis/emu: cpu.mjs, board.mjs, emu.mjs). Addresses from the image (re/fx/rocktron-intellifex/ltd10.bin, listing
// ltd10.rdis.lst):
//
//   code       0000-7FFF  the 27C256 (an 8032: IRAM 80h-FFh is the work buffer of a preset or a message)
//   XRAM 0000-1FFF        the 8 KB EEPROM: program map 0001-0080, controller assignments 0081 + 32n, the 55-byte
//                         presets 0A81 + 55n, globals 1BE9-1BEE, titles 1BEF + 13n. Written a byte at a time by 0C9B /
//                         0CB5, which wait 15 timer 0 ticks (IRAM 3Eh) after each write; reads during a write cycle
//                         return the complement of bit 7 (DATA polling, as the 28C64 does)
//   8000-8007             output latches: 8004 / 8006 digit selects, 8005 / 8007 the 16 segments (timer 0 interrupt
//                         14E3 shows IRAM 70h-7Fh one character a tick through the font at 1834), 8003 the LEDs
//   8002                  front panel (read, active low): bit 0 the TAP / mode key (2F.5), bit 5 the ENTER key (2E.5),
//                         bits 1 / 2 the column (block) encoder, 3 / 4 the row (page) encoder, 6 / 7 the value encoder
//   P1                    bits 4 / 5 the preset knob (IRAM 33h), bit 3 RECALL (2E.3), 6 / 7 keys (2E.6, 2E.7), 0-2
//                         the footswitches
//   8100-87FF             DSP registers (written with P2 81h / 85h-87h): 8100 bit 7 busy, 8200 bits 2 / 3 ready (a
//                         DSP that does not answer within 100 ticks restarts the unit: 00C1 "RESETTING DSP");
//                         8500 read = the input level converter
//   timer 0 (mode 1)      about 1.2 ms a tick: display multiplex, IRAM 3Eh tick counter, panel scan (39h = debounce)
//   serial (mode 1)       31250 baud from timer 1 (TH1 FFh); receiver state machine 1A3A, sender ring IRAM 45h-6Fh
//
// The DSP and the converters are not modelled (no sound): their registers take writes and read 0.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export const FILE = 're/fx/rocktron-intellifex/ltd10.bin';

/** A 28C64-type parallel EEPROM (8 KB): a write starts a write cycle of `busy` machine cycles; until it ends a read
 *  returns the complement of bit 7 of the byte written (DATA polling) and further writes are lost. */
export class Eeprom28 {
  constructor(size = 0x2000, busy = 10000) { this.mem = new Uint8Array(size).fill(0xff); this.size = size; this.busy = busy; this.busyUntil = 0; this.last = 0; this.writes = 0; this.lost = 0; }
  read(a, now) { return now < this.busyUntil ? (~this.last & 0x80) : this.mem[a % this.size]; }
  write(a, v, now) {
    if (now < this.busyUntil) { this.lost++; return; }
    this.mem[a % this.size] = v; this.last = v; this.busyUntil = now + this.busy; this.writes++;
  }
}

/** The 16-segment display as text: IRAM 70h-7Fh through the font at 1834 (as tools/rocktron/intellifex_fw.py reads it). */
export function displayText(image, chars) {
  const font = (c) => (image[0x1834 + (c - 0x20) * 2] << 8) | image[0x1835 + (c - 0x20) * 2];
  const glyph = new Map();
  for (let c = 0x20; c < 0x60; c++) if (!glyph.has(font(c))) glyph.set(font(c), String.fromCharCode(c));
  const ARROW = { 0x9b: 'Y>', 0x9c: 'H>', 0x9d: 'S>', 0x9e: 'T>' };
  let s = '';
  for (const c of chars) {
    if (ARROW[c]) { s += ARROW[c]; continue; }
    if (c === 0x21) { s += 'o'; continue; }
    if (c < 0x20 || c > 0xff) { s += '?'; continue; }
    const f = font(c);
    const base = f & 0x7fff ? (glyph.get(f & 0x7fff) ?? '?') : '';
    s += f & 0x8000 ? `${base !== ' ' ? base : ''}.` : (base || ' ');
  }
  return s;
}

/** The board for tools/alesis/emu/board.mjs (Board): EEPROM, latches, panel inputs. */
export const intellifex = {
  name: 'Intellifex LTD v1.0',
  file: FILE,
  check: (d) => d.length === 32768 && /ROCKTRON INTELLIFEX-LTD/.test(String.fromCharCode(...d.subarray(0x4000, 0x8000))),
  ram: [],
  strict: true,
  mainLoop: 0x0140,
  bootCycles: 20e6,
  init(b) {
    b.ee = new Eeprom28(0x2000, 10000);
    b.cpu.strict = true;
    b.panel = 0x00; // 8002 active bits (the pins read the complement)
    b.p1 = 0x00; // P1 active bits
    b.latch = {};
  },
  save: (b) => ({ mem: b.ee.mem, panel: b.panel, p1: b.p1 }),
  load(b, s) { b.ee.mem.set(s.mem); b.ee.busyUntil = 0; b.ee.writes = 0; b.ee.lost = 0; b.panel = s.panel; b.p1 = s.p1; },
  xread(b, a) {
    if (a < 0x2000) return b.ee.read(a, b.cpu.cycles);
    if (a === 0x8002) return ~b.panel & 0xff;
    if ((a & 0xff00) === 0x8200) return 0x0c; // DSP handshake: bits 2 and 3 ready (11D3 / 11EA wait for them)
    if (a >= 0x8000 && a < 0x8800) return 0; // 8100 bit 7 = DSP busy (11BB waits for 0), 8500 = the level converter
    return undefined;
  },
  xwrite(b, a, v) {
    if (a < 0x2000) { b.ee.write(a, v, b.cpu.cycles); return true; }
    if (a >= 0x8000 && a < 0x8800) { b.latch[a] = v; return true; }
    return false;
  },
  sfrRead(b, a, rmw) {
    if (a === 0x90 && !rmw) return ~b.p1 & 0xff;
    return undefined;
  },
  busy: (b) => b.cpu.cycles < b.ee.busyUntil,
  text: (b) => displayText(b.image, b.cpu.iram.subarray(0x70, 0x80)),
  // from a blank EEPROM the unit boots to EXT MEMORY ERRORS on preset 160: FACTORY RESTORE with ENTER CODE 249 through
  // the panel (what a user does), then a power cycle (it recalls PWR ON PR, preset 1)
  setup(b) { factoryRestore(b, 249); powerCycle(b); },
};

// ------------------------------------------------------------------ the front panel, as a user works it
// Encoders are two-bit Gray codes; the timer 0 interrupt counts one step per edge (1640-1729, 15CA): with the bits
// [x, y] of an encoder, a step up flips x when x != y and y when x == y (the reverse steps down).
const ENC = { block: ['panel', 1, 2], page: ['panel', 3, 4], value: ['panel', 6, 7], preset: ['p1', 5, 4] };
const KEYS = { enter: ['panel', 5], tap: ['panel', 0], recall: ['p1', 3], k6: ['p1', 6], k7: ['p1', 7] };
const TICK = 1200; // one timer 0 tick, about

/** Run until the main loop (0140) is idle: no key, knob or MIDI flag left to handle. */
export function idle(b, max = 30e6) {
  const i = b.cpu.iram;
  return b.run(max, (c) => c.pc === 0x0140 && i[0x2e] === 0 && !(i[0x2a] & 0x86) && !(i[0x2f] & 0x05));
}
/** Turn an encoder (block, page, value, preset) by `steps` (negative = down). */
export function turn(b, enc, steps) {
  const [port, x, y] = ENC[enc];
  for (let n = 0; n < Math.abs(steps); n++) {
    const v = b[port], X = (v >> x) & 1, Y = (v >> y) & 1;
    const flipX = steps > 0 ? X !== Y : X === Y;
    b[port] = v ^ (1 << (flipX ? x : y));
    b.run(3 * TICK + (b.cpu.iram[0x39] * TICK));
    idle(b);
  }
}
/** Press and release a key (enter = 8002 bit 5, the one that starts a dump or a restore). */
export function press(b, key) {
  const [port, bit] = KEYS[key];
  b[port] |= 1 << bit;
  b.run(40 * TICK);
  idle(b);
  b[port] &= ~(1 << bit);
  b.run(40 * TICK);
  idle(b);
}
/** Turn `enc` until read(b) gives `want` (at most `max` steps one way, then the other way). */
export function seek(b, enc, read, want, max = 256) {
  for (const dir of [1, -1]) {
    for (let n = 0; n < max; n++) { if (read(b) === want) return true; turn(b, enc, dir); }
  }
  return read(b) === want;
}

/** Power off and on: the CPU restarts from 0000 with the EEPROM kept, runs to its main loop. */
export function powerCycle(b) {
  b.cpu.reset();
  b.cpu.strict = true;
  b.panel = 0; b.p1 = 0;
  b.ee.busyUntil = 0;
  // with good memory it scrolls its banner (010E / 0124, 0CCC) until a key: RECALL recalls the power-on preset again
  if (!b.run(8e6, (c) => c.pc === 0x0140)) {
    b.p1 |= 0x08;
    b.run(40 * TICK);
    b.p1 &= ~0x08;
    if (!b.run(30e6, (c) => c.pc === 0x0140)) throw new Error('Intellifex: no main loop after the power cycle');
  }
  idle(b);
}
/** Go to a menu page: the block (column) encoder to `block` (2Bh), then the page (row) encoder to `page` (2Dh). */
export function menu(b, block, page = 1) {
  const i = b.cpu.iram;
  if (!seek(b, 'block', () => i[0x2b], block, 24)) throw new Error(`Intellifex: block ${block.toString(16)} not in this preset's menu (${b.unit.text(b)})`);
  if (!seek(b, 'page', () => i[0x2d], page, 24)) throw new Error(`Intellifex: page ${page.toString(16)} not in block ${block.toString(16)}`);
}
/** Choose preset n (0-159) with the preset knob (33h; ENTER on the top level stores it as PWR ON PR, 03BB). */
export function presetKnob(b, n) {
  if (!seek(b, 'preset', () => b.cpu.iram[0x33], n, 170)) throw new Error(`Intellifex: preset ${n + 1} not reached`);
}
/** Recall preset n: the preset knob, then RECALL (P1.3, 037F: only on the top level) loads it (0D6A). */
export function recall(b, n) {
  presetKnob(b, n);
  press(b, 'recall');
  if (b.cpu.iram[0x3f] !== n) throw new Error(`Intellifex: preset ${n + 1} not recalled`);
}
/** FACTORY RESTORE with ENTER CODE `code` (249 or 10): only preset 160 BYPASS has the block (368F row 14). */
export function factoryRestore(b, code) {
  const i = b.cpu.iram;
  if (i[0x30] !== 14) recall(b, 159);
  menu(b, 0x8b, 0x27);
  if (!seek(b, 'value', () => i[0x80], code, 260)) throw new Error('Intellifex: ENTER CODE not set');
  press(b, 'enter');
  if (!b.run(200e6, (c) => c.pc === 0x0140 && /ERRORS/.test(b.unit.text(b)))) throw new Error('Intellifex: the restore did not end');
  idle(b);
}

export const INTELLIFEX_UNITS = { intellifex };
export const presentImage = (root) => existsSync(join(root, FILE));
export const readImage = (root) => new Uint8Array(readFileSync(join(root, FILE)));
