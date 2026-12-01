// The Alesis Quadraverb 2 (v2.01e, the one image in the collection: re/fx/alesis-quadraverb2/fw/qv2_v201e.bin, not in
// git) as the emulator runs it: the 128 KB EPROM on the board its own code addresses (ported from tools/alesis/qv2_board.py
// and qv2_emu.py, which drove the panel for the generator qv2_fw.py). 8031 at 12 MHz (SCON 70h, TMOD 27h: timer 1
// mode 2 reload FFh for 31250 baud, timer 0 mode 3 with TL0 counting the encoder's pulses on T0 and TH0 the 128 us
// tick on TF1; the CPU runs in its strict mode for these, cpu.mjs).
//
//   code       two 64 KB banks: a write to 8008 selects the bank fetches and MOVC read (0 = image 0-FFFF, 1 = image
//              10000-1FFFF); 0000-17C1 and FF00-FFFF are the same in both
//   0000-7FFF  RAM: system 0000-1BFF (00E0-00E7 the MIDI page, 00F0-00FE GLOBAL, 0100 + 1Ah n the block data, 0300
//              the route matrix, 0900 the program STORE and the dumps pack (7488), 0C00 the MIDI program table, 0200
//              the 32 LCD characters); 1C00 + 100h n the user programs, in two RAM banks picked by P1.5: high = User 0
//              (the state the firmware leaves it in), low = User 1 (written and read with P1.5 low around each MOVX)
//   1000-13FF  (system RAM) the MIDI receive ring: serial interrupt 003B, write pointer 16h:19h (R1 of bank 3), read
//              pointer 15h:18h (R0); full = "MIDI INPUT BUFFER OVERFLOW" (005E); 1400-14FF the transmit ring (bank 2
//              R0 = 10h read, R1 = 11h write; 21.0 = sending)
//   8002       the key matrix columns (bits 4-7, low = driven); P1.0-P1.3 read the rows
//   8004 / 8005  the LCD controller command / data
//   8008       the code bank latch
//   8010-801C  the ASIC / DSP registers: 801B reads the status (bit 0 answers each write to 8017, bit 2 set: no BAD
//              SAMPLE CLOCK)
//   P1         P1.0-P1.3 key rows, P1.4 the encoder direction, P1.5 the RAM bank, P1.6 / P1.7 footswitches
//   P3         P3.4 the encoder pulses (T0), P3.5 its push button (ENTER, low = pressed)
//
// Power-up (1827): with no key held and the RAM marker 0084 = 43 53 missing (the RAM empty) the firmware clears the
// system RAM and sets its defaults (1958: SYSTEM EXCLUSIVE RECEIVE ON, GLOBAL, Preset 00) but leaves the user memories
// as the RAM held them; with PROGRAM and the two keys beside it held (column 4, rows 3, 2 and 1) it also initialises
// both user banks (18B5: blank name, INPUT -> OUT) and the MIDI program table (194A: 000 = User0-00 ...). The emulator
// powers up the second way (the keys are let go at 18AB), runs to the main loop DC05 and on until the power-up banner
// has gone. MIDI goes through the serial port at 31250 baud (board.mjs exchange()).
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TextLcd } from './board.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/** Front panel keys: [column bit of 8002, row bit of P1] (qv2_emu.py KEYS). */
export const KEYS = {
  block: [4, 0], program: [4, 3], right: [5, 0], left: [5, 1], bypass: [5, 2], store: [5, 3],
  config: [6, 0], routing: [6, 1], edit: [6, 2], mix: [6, 3], global: [7, 0], name: [7, 1], midi: [7, 2], mod: [7, 3],
};

/** Addresses of the v2.01e firmware the board and the plan use. */
export const QV2 = {
  mainLoop: 0xdc05, // the main loop head (DF0D and others jump back to it)
  parserCall: 0xddf8, // SETB RS1 / SETB RS0 / LCALL B05F: the main loop resumes the MIDI parser coroutine
  overflow: 0x005e, // the serial interrupt's ring-full path ("MIDI INPUT BUFFER OVERFLOW")
  pack: 0x7488, // packs the edit state into 256 bytes (A = the page: 09 -> 0900)
  load: 0x76e9, // unpacks 0900 into the edit state (a 02 64h program)
  sender: 0xbc30, // the program dump sender (B = 0-199, C8h edit buffer, C9h+ everything)
  sysexOn: 0x00e5, // SYSTEM EXCLUSIVE RECEIVE
  midiPage: 0x00e0, // MIDI CHANNEL E0, PROGRAM CHANGE E1, THRU E4, SYSEX E5, SEND MIDI PROGRAM E6 / E7
  globals: 0x00f0,
  table: 0x0c00, // the MIDI program table: 0C00 + n low 8 bits, bit 8 in the bit table 0C80
  bypass: 0x00cf,
  current: 0x00d5, // the program the unit plays: D5 = 1 for User 1, D6 = 0-199 (Preset / User 0 / User 1)
  edit: 0x0100, // the block data, 1Ah bytes a block
  lcd: 0x0200,
};

function board() {
  return {
    name: 'Quadraverb 2 v2.01e',
    file: 're/fx/alesis-quadraverb2/fw/qv2_v201e.bin',
    check: (d) => d.length === 0x20000 && /QUADRAVERB 2/.test(Buffer.from(d).toString('latin1')),
    mainLoop: QV2.mainLoop,
    bootCycles: 60e6,
    settle: 4e6,
    A: QV2,
    // the system RAM 0000-1BFF (the Board's own RAM); 1C00-7FFF through xread / xwrite: User 0 (P1.5 high) in b.xram,
    // User 1 in b.user1
    ram: [[0x0000, 0x1c00]],
    code: (b, a) => b.image[(b.bank << 16) | a],
    init(b) {
      b.cpu.strict = true;
      b.bank = 0;
      b.user1 = new Uint8Array(0x8000);
      b.dsp = new Uint8Array(0x20);
      b.ack = 0;
      b.cols = 0xff;
      // the factory initialisation: PROGRAM, (4,2) and (4,1) held at power-up, let go when it starts (18AB)
      b.enter = false;
      b.keys = [[4, 3], [4, 2], [4, 1]];
      b.hooks.set(0x18ab, () => { b.keys = []; return false; });
      b.lcd = new TextLcd();
      b.A = QV2;
    },
    save: (b) => ({ bank: b.bank, user1: b.user1, dsp: b.dsp, ack: b.ack, cols: b.cols }),
    load(b, s) { b.bank = s.bank; b.user1.set(s.user1); b.dsp.set(s.dsp); b.ack = s.ack; b.cols = s.cols; b.keys = []; },
    xread(b, a) {
      if (a < 0x8000) return (b.cpu.sfr[0x10] & 0x20) ? b.xram[a] : b.user1[a];
      if (a === 0x801b) return 0x04 | b.ack;
      if (a >= 0x8000 && a < 0x8020) return a >= 0x8010 ? b.dsp[a - 0x8000] : 0xff;
      return undefined;
    },
    xwrite(b, a, v) {
      if (a < 0x8000) { if (b.cpu.sfr[0x10] & 0x20) b.xram[a] = v; else b.user1[a] = v; return true; }
      if (a === 0x8002) { b.cols = v; return true; }
      if (a === 0x8004) { b.lcd.command(v); return true; }
      if (a === 0x8005) { b.lcd.data(v); return true; }
      if (a === 0x8008) { b.bank = v & 1; return true; }
      if (a === 0x8017) b.ack ^= 1;
      if (a >= 0x8000 && a < 0x8020) { b.dsp[a - 0x8000] = v; return true; }
      return false;
    },
    // P1 read: the rows of the driven key columns low (P1.0-P1.3), the rest as latched; P3.5 low while ENTER is held
    sfrRead(b, a, rmw) {
      if (rmw) return undefined;
      if (a === 0xb0) return b.enter ? b.cpu.sfr[0x30] & ~0x20 : undefined;
      if (a !== 0x90) return undefined;
      let rows = 0x0f;
      for (const [col, row] of b.keys) if (!((b.cols >> col) & 1)) rows &= ~(1 << row);
      return (b.cpu.sfr[0x10] & 0xf0) | rows;
    },
    // the receive ring holds bytes the parser has not taken, or the transmit ring bytes not sent
    busy(b) {
      const i = b.cpu.iram;
      return i[0x18] !== i[0x19] || i[0x15] !== i[0x16] || i[0x10] !== i[0x11];
    },
    text: (b) => String.fromCharCode(...b.xram.subarray(QV2.lcd, QV2.lcd + 32)).replace(/[^\x20-\x7e]/g, '?'),
  };
}

const qv2 = board();

// ------------------------------------------------------------------ the front panel (as qv2_emu.py drives it)
const MS = 1000; // machine cycles a millisecond
/** Wait while the unit holds a message on its display (25.0, counted down in 0059: after a dump, a SysEx program or a
 *  refusal): the keys are not read meanwhile. */
export function settle(b, limit = 6000) {
  for (let n = 0; n < limit && (b.cpu.iram[0x25] & 1); n += 10) b.run(10 * MS);
}
// The key scan runs from the main loop, which is much slower with a block that has trigger units (PHASOR, STEREO LEZLIE,
// RING MODULATOR, the trigger types: their trigger polling): a key is held until the scan has taken it.
/** Hold a key (KEYS name) until the main loop has read it (the panel or its pages change; 150 ms at the least, 600 at
 *  the most) and let it go for as long. */
export function press(b, key) {
  settle(b);
  const before = JSON.stringify(ui(b));
  b.keys = [KEYS[key]];
  let t = 0;
  for (; t < 600 && (t < 150 || JSON.stringify(ui(b)) === before); t += 10) b.run(10 * MS);
  b.keys = [];
  b.run(Math.max(150, t) * MS);
}
/** Turn the encoder by d detents: the count its timer 0 interrupt keeps in 13h:14h and the moved flag 21.5, until the
 *  main loop has taken it (21.5 clear; 600 ms at the most). */
export function turn(b, d) {
  settle(b);
  const v = d & 0xffff;
  b.cpu.iram[0x13] = v & 0xff;
  b.cpu.iram[0x14] = v >> 8;
  b.cpu.iram[0x21] |= 0x20;
  for (let t = 0; t < 600 && (b.cpu.iram[0x21] & 0x20); t += 10) b.run(10 * MS);
  b.run(40 * MS);
}
/** Push the encoder (ENTER, P3.5 low) as a key is held, and let it go. */
export function enter(b) {
  settle(b);
  const before = JSON.stringify(ui(b)) + b.xram.slice(0, 8).join();
  b.enter = true;
  let t = 0;
  for (; t < 600 && (t < 150 || JSON.stringify(ui(b)) + b.xram.slice(0, 8).join() === before); t += 10) b.run(10 * MS);
  b.enter = false;
  b.run(Math.max(150, t) * MS);
}
/** Where the panel is: mode 3Ah, group 38h / page 39h (counts 36h / 37h), the page record (XDATA 0054) and the
 *  16-bit value the page shows (XDATA 0050). */
export function ui(b) {
  const i = b.cpu.iram, x = b.xram;
  return { mode: i[0x3a], g: i[0x38], ng: i[0x36], p: i[0x39], np: i[0x37], value: (x[0x50] << 8) | x[0x51], text: b.unit.text(b) };
}
/** Show the page of group g / page p of the mode the key `mode` opens (the cursor keys step through the pages). */
export function goPage(b, mode, g, p = 0) {
  press(b, mode);
  for (let n = 0; n < 60; n++) {
    const u = ui(b);
    if (u.g === g && u.p === p) return u;
    press(b, 'right');
  }
  throw new Error(`page ${g}/${p} of ${mode} not reached (${ui(b).text})`);
}
/** Turn the encoder one detent at a time until the page shows v (signed when the page's minimum is negative). */
export function turnTo(b, v, signed = false) {
  for (let n = 0; n < 400; n++) {
    let cur = ui(b).value;
    if (signed && cur & 0x8000) cur -= 0x10000;
    if (cur === v) return true;
    turn(b, v > cur ? 1 : -1);
  }
  return false;
}

export const QV2_UNITS = { quadraverb2: qv2 };
export const qv2Present = () => existsSync(join(ROOT, qv2.file));
