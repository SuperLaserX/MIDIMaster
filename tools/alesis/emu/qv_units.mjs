// The Alesis Quadraverb family (Quadraverb v1.07 / v1.03, Quadraverb Plus v2.03 / v2.02, Quadraverb GT v1.03 / v1.00)
// as the emulator runs them: each CPU-order image (re/fx/alesis-quadraverb/, not in git; the dumps have the low address
// lines reversed, tools/alesis/qv_unscramble.py) on the board its own code addresses. 8031 at 12 MHz (timer 1 reload
// FFh, SCON 70h: 31250 baud). Every address the checks need is found in the image by a code pattern (detect()).
//
//   0000-01FF  the DSP's coefficient / program registers (written only; the code never reads the DSP)
//   0200 / 0201  the LCD controller command / data (HD44780, 2 x 16; the firmware keeps the screen at RAM 83E0-83FF)
//   0400, 0600, 0800  output latches
//   8000-FFFF  RAM (32 KB, battery backed): 8000 the MIDI receive ring (v1: 256 bytes at P2 80h, bank 3 R1 = 19h
//              write, R0 = 18h read; v2 / GT: 8000-8FFF, the page in 6Bh / 6Ch), 8100 the transmit ring (bank 2 R0 =
//              10h read, R1 = 11h write), 8300 the edit buffer (+ work bytes to 83CF), 83E0 the screen, 8500 the MIDI
//              page (8500-8509, the program table 850A + n; GT: 8590 / 8591 the global cabinet), CE00 + 80h n the 100
//              programs. 8394 / 8395 (v2: 83C6 / 83C7) = D5 37 when initialised.
//   P1         the key matrix (P1.4-P1.7 drive, P1.0-P1.3 read: all high, nothing pressed); P3.4 / P3.5 footswitches
//
// A cold start (RAM empty) clears 8000-BFFF and leaves the programs as the RAM held them; the setup then runs the
// firmware's own RECALL ALL (the STORE / RECALL page: the 90 Alesis programs into memory 00-89, 5E7F in v1.07) and
// sets SYSEX ENABLE ON through the MIDI page's own routine (descriptor +14: 6A81 in v1.07), as a user does on the panel
// before using an editor. Both run from the main loop (callFromLoop).
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TextLcd } from './board.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const QV = 're/fx/alesis-quadraverb';

const find = (d, re, what) => {
  const s = Buffer.from(d).toString('latin1');
  const m = re.exec(s);
  if (!m) throw new Error(`pattern for ${what} not found`);
  return m;
};
const w16 = (s) => (s.charCodeAt(0) << 8) | s.charCodeAt(1);

/** Every address the emulator and the plan need, from code patterns (v1.03, v1.07, v2.0x, GT v1.0x). */
export function detect(d) {
  const A = {};
  // the main loop calls the MIDI handler in register bank 3: SETB RS1 / SETB RS0 / LCALL / CLR RS0 / CLR RS1
  let m = find(d, /\xd2\xd4\xd2\xd3\x12([\s\S]{2})\xc2\xd3\xc2\xd4/, 'main loop');
  A.mainLoop = m.index; A.midiHandler = w16(m[1]);
  // the serial interrupt's ring-full path (after INC R1 the write pointer met the read pointer)
  const isr = Buffer.from(d.subarray(0x23, 0x70)).toString('latin1');
  m = /\xe5\x99\xf3\x09[\s\S]*?\xb5\x19[\s\S](?:\xe5\x6b\xb5\x6c[\s\S])?/.exec(isr);
  A.overflow = 0x23 + m.index + m[0].length;
  A.v2 = /\xe5\x6b\xb5\x6c/.test(m[0]);
  // RECALL ALL: for n = 0..89: copy Alesis program n into the edit buffer, set the store number, store
  m = find(d, /\x75([\s\S])\x00\xe4\x12[\s\S]{2}\x90\x83[\s\S]\xe5\1\xf0\x12[\s\S]{2}\x05\1\xe5\1\xb4\x5a/, 'RECALL ALL');
  A.recallAll = m.index;
  // the MIDI page's SYSEX ENABLE descriptor (byte 05, list of two values): +14 = the routine that applies the page
  m = find(d, /\x05[\s\S]\x01\x00\x00\x00\x00\x00\x00\x01\x00\x00([\s\S]{2})([\s\S]{2})\s*SYSEX ENABLE/, 'SYSEX ENABLE');
  A.midiApply = w16(m[2]);
  A.initMark = A.v2 ? 0x83c6 : 0x8394;
  return A;
}

/** The board, one per image. */
function qvBoard(o) {
  return {
    ram: [[0x8000, 0x10000]],
    ...o,
    init(b) { b.lcd = new TextLcd(); b.reg = new Uint8Array(0x1000); b.A = o.A; },
    save: (b) => ({ reg: b.reg, dd: b.lcd.ddram, addr: b.lcd.addr }),
    load(b, s) { b.reg.set(s.reg); b.lcd.ddram.set(s.dd); b.lcd.addr = s.addr; },
    xread(b, a) {
      if (a === 0x200 || a === 0x201) return 0; // the LCD is never busy
      if (a < 0x1000) return b.reg[a];
      return undefined;
    },
    xwrite(b, a, v) {
      if (a === 0x200) { b.lcd.command(v); return true; }
      if (a === 0x201) { b.lcd.data(v); return true; }
      if (a < 0x1000) { b.reg[a] = v; return true; }
      return false;
    },
    // the receive ring holds bytes the parser has not taken, or the transmit ring bytes not sent
    busy(b) {
      const i = b.cpu.iram;
      return i[0x18] !== i[0x19] || (o.A.v2 && i[0x6b] !== i[0x6c]) || i[0x10] !== i[0x11];
    },
    text: (b) => String.fromCharCode(...b.xram.subarray(0x83e0, 0x8400)).replace(/[^\x20-\x7e]/g, '?'),
    // RECALL ALL, then SYSEX ENABLE ON as the MIDI page sets it
    setup(b) {
      callFromLoop(b, o.A.recallAll);
      b.xram[0x8505] = 1;
      callFromLoop(b, o.A.midiApply);
    },
  };
}

/**
 * Call a firmware routine from the main loop (where the panel's page routines run): when the loop reaches its MIDI
 * call site, push that address and jump; run until the routine returns there.
 */
export function callFromLoop(b, addr, max = 50e6) {
  const at = b.A.mainLoop;
  let armed = true, sp = -1;
  b.hooks.set(at, (c) => {
    if (!armed) return false;
    armed = false; sp = c.sfr[0x01];
    c.push(at & 0xff); c.push(at >> 8); c.pc = addr;
    return false;
  });
  const ok = b.run(max, (c) => !armed && c.pc === at && c.sfr[0x01] === sp);
  b.hooks.delete(at);
  if (!ok) throw new Error(`routine ${addr.toString(16)} did not return`);
}

function unitOf(name, file, version, extra = {}) {
  const path = join(ROOT, file);
  // the addresses come from the image (absent: the unit is skipped)
  const A = existsSync(path) ? detect(new Uint8Array(readFileSync(path))) : null;
  return {
    name, file, version,
    check: (d) => d.length === 65536 && new RegExp(`VERSION\\s*NUMBER: ${version.replace('.', '\\.')}`).test(Buffer.from(d).toString('latin1')),
    bootCycles: 40e6,
    ...(A ? { ...qvBoard({ A }), A, mainLoop: A.mainLoop } : { ram: [] }),
    ...extra,
  };
}

export const QV_UNITS = {
  quadraverb: unitOf('Quadraverb v1.07', `${QV}/cpu/qv_v107.bin`, '1.07'),
  quadraverbv103: unitOf('Quadraverb v1.03', `${QV}/cpu/qv_v103.bin`, '1.03'),
  quadraverbPlus: unitOf('Quadraverb Plus v2.03', `${QV}/cpu/qv+v203_cpu.bin`, '2.03'),
  quadraverbPlusv202: unitOf('Quadraverb Plus v2.02', `${QV}/cpu/Qvpv202.bin`, '2.02'),
  // v2.01: the collection files it as Alesis_QuadraVerb+_Firmware_v2.00.zip (and an identical v2.01 copy); the image says 2.01
  quadraverbPlusv201: unitOf('Quadraverb Plus v2.01', `${QV}/cpu/qv+v201_cpu.bin`, '2.01'),
  quadraverbGT: unitOf('Quadraverb GT v1.03', `${QV}/cpu/qvgtv103_cpu.bin`, '1.03'),
  quadraverbGTv100: unitOf('Quadraverb GT v1.00', `${QV}/fw/gt/alesis_quadraverb_plus_gt_alesis_quadraverb-gt_v100_usemapped.bin`, '1.00'),
};
