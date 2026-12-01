// The Lexicon MRC (MIDI Remote Controller) v4.00 around the JS Z80 (tools/art/emu/z80.mjs): a port of tools/lexicon/mrc_board.py.
// The MRC is the screen of the LXP-1 and LXP-5 (neither unit has one), so their parameter names and value texts are its own:
// check_editor.mjs runs its display routines for the values the emulated unit holds and compares them with the editor's texts.
//   U102 (64 KB) bank A at 0000-7FFF (the LXP-1 module at 0038h, the LXP-5 module at 1B03h and the text formatting), U103 at
//   8000-9FFF, U104 at A000-BFFF, RAM C000-FFFF; the 2 x 24 LCD is composed in RAM at C068h (48 bytes), port 42h bit 7 is the
//   LCD busy flag (never busy here).
// A display routine takes HL = the column slot, DE = the value (the fader step), BC = the steps and the record's last byte on the
// stack; it writes its 6 characters at C068h + 24 + 6 x slot. The LXP-5 module's routines read the values of its setup record
// (CC20h points at it, values at +9 + slot) as well.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Z80 } from '../../art/emu/z80.mjs';
import { ROOT } from './board.mjs';

export const MRC_DIR = 're/fx/lexicon-mrc';
const FILES = ['mrc400_u102.bin', 'mrc400_u103.bin', 'mrc400_u104.bin'];
export const LCD = 0xc068;
export const mrcPresent = () => FILES.every((f) => existsSync(join(ROOT, MRC_DIR, f)));

export class Mrc {
  constructor() {
    const [a, b, c] = FILES.map((f) => new Uint8Array(readFileSync(join(ROOT, MRC_DIR, f))));
    if (a.length !== 0x10000 || b.length !== 0x2000 || c.length !== 0x2000) throw new Error('not the MRC v4.00 EPROMs');
    this.rom = new Uint8Array(0xc000);
    this.rom.set(a.subarray(0, 0x8000), 0); this.rom.set(b, 0x8000); this.rom.set(c, 0xa000);
    this.ram = new Uint8Array(0x4000);
    const self = this;
    this.cpu = new Z80({
      read: (x) => (x < 0xc000 ? self.rom[x] : self.ram[x - 0xc000]),
      write: (x, v) => { if (x >= 0xc000) self.ram[x - 0xc000] = v; },
      input: (p) => ((p & 0xff) === 0x42 ? 0x00 : 0xff),
      output: () => {},
      irq: () => false,
    });
  }
  read(a) { return a < 0xc000 ? this.rom[a] : this.ram[a - 0xc000]; }
  write(a, v) { if (a >= 0xc000) this.ram[a - 0xc000] = v & 0xff; }
  w(a) { return this.read(a) | (this.read(a + 1) << 8); }
  cstr(a) { let s = ''; while (this.read(a)) s += String.fromCharCode(this.read(a++)); return s; }

  /** Run a routine (registers as given) until it returns. */
  call(routine, regs = {}, max = 2e6) {
    const c = this.cpu;
    Object.assign(c, { iff1: 0, iff2: 0 }, regs);
    c.push(0xffff); c.pc = routine;
    let n = 0;
    while (c.pc !== 0xffff) { c.step(); if (++n > max) throw new Error(`MRC routine ${routine.toString(16)} did not return (pc ${c.pc.toString(16)})`); }
  }

  /** A parameter display routine for fader step `value`: the 6 characters it leaves at its column of line 2, trimmed. */
  display(routine, value, steps, arg, slot = 0) {
    this.ram.fill(0x20, LCD - 0xc000, LCD - 0xc000 + 48);
    const c = this.cpu;
    c.sp = 0xff00;
    c.push(arg & 0xff);
    this.call(routine, { b: (steps >> 8) & 0xff, c: steps & 0xff, d: (value >> 8) & 0xff, e: value & 0xff, h: (slot >> 8) & 0xff, l: slot & 0xff });
    return String.fromCharCode(...this.ram.subarray(LCD - 0xc000 + 24 + 6 * slot, LCD - 0xc000 + 30 + 6 * slot)).trim();
  }

  /** A page routine (no arguments) that composes the whole LCD: [line 1, line 2]. */
  screen(routine) {
    this.cpu.sp = 0xff00;
    this.call(routine);
    const s = String.fromCharCode(...this.ram.subarray(LCD - 0xc000, LCD - 0xc000 + 48));
    return [s.slice(0, 24), s.slice(24)];
  }
}
