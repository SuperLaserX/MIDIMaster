// Yamaha TG33 board around the H8/500 core (tools/yamaha/h8500.mjs), enough to run the OS's own code for
// parameter handling and its display pages (re/tg33, docs/devices/yamaha-tg33-handoff.md).
//
// Memory (from the code): ic2 XI117 at 0x80000 (pages 8-9; its first 32 bytes are a PJMP table the
// internal ROM uses), ic3 XI118 at 0xA0000 (pages A-B), RAM at 0x40000-0x5FFFF (the voice edit buffer at
// 0x47A12, the system at 0x47A0C, MIDI buffers at 0x50F21 / 0x51021), the HD44780 LCD at 0x60000 (command /
// busy) and 0x60001 (data), on-chip RAM and registers at 0xFD80-0xFFFF. The H8/523's internal mask ROM (page 0
// below 0xFD80: the vector table, the reset code, some routines) is not dumped: calls into it are skipped and
// logged, reads return 0.
//
//   const m = new Tg33Machine();          loads re/tg33/fw/ic2.bin and ic3.bin
//   m.call(0x9b3d, {r0: 1})              run a routine at 24-bit address until it returns (JSR or PJSR frame)
//   m.screen()                            ['line 1', 'line 2'] as the LCD shows them
//   m.ram (Uint8Array 0x20000 at 0x40000), m.peek(addr) / m.poke(addr, v)

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { H8500 } from './h8500.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

export class Lcd44780 {
  constructor() { this.ddram = new Uint8Array(0x80).fill(0x20); this.ac = 0; this.inc = 1; this.cg = new Uint8Array(64); this.cgMode = false; this.log = []; }
  command(v) {
    if (v & 0x80) { this.ac = v & 0x7f; this.cgMode = false; return; }
    if (v & 0x40) { this.ac = v & 0x3f; this.cgMode = true; return; }
    if (v & 0x20) return; // function set
    if (v & 0x10) { if (v & 0x08) return; this.ac = (this.ac + (v & 0x04 ? 1 : -1)) & 0x7f; return; } // cursor shift
    if (v & 0x08) return; // display on/off
    if (v & 0x04) { this.inc = v & 0x02 ? 1 : -1; return; } // entry mode
    if (v & 0x02) { this.ac = 0; return; } // home
    if (v & 0x01) { this.ddram.fill(0x20); this.ac = 0; } // clear
  }
  data(v) {
    if (this.cgMode) { this.cg[this.ac & 63] = v; this.ac = (this.ac + 1) & 0x3f; return; }
    this.ddram[this.ac & 0x7f] = v;
    this.ac = (this.ac + this.inc) & 0x7f;
  }
  lines(width = 16) {
    const t = (from) => Array.from(this.ddram.subarray(from, from + width), (c) => (c >= 32 && c < 127 ? String.fromCharCode(c) : `\\${c.toString(16)}`)).join('');
    return [t(0), t(0x40)];
  }
}

export class Tg33Machine {
  constructor({ ic2 = `${ROOT}re/tg33/fw/ic2.bin`, ic3 = `${ROOT}re/tg33/fw/ic3.bin` } = {}) {
    this.ic2 = readFileSync(ic2);
    this.ic3 = readFileSync(ic3);
    this.ram = new Uint8Array(0x20000); // 0x40000-0x5ffff
    this.chip = new Uint8Array(0x10000); // page 0: on-chip RAM and registers (0xfd80-0xffff)
    this.lcd = new Lcd44780();
    this.unmapped = new Map(); // address -> count (reads / writes outside the map)
    this.skipped = new Map(); // internal-ROM call target -> count
    const self = this;
    this.cpu = new H8500({
      r8(a) { return self.read(a); },
      w8(a, v) { self.write(a, v); },
    });
    this.cpu.onCall = (target, kind) => {
      const page = target >> 16;
      if (page === 0 && (target & 0xffff) < 0xfd80) {
        // internal ROM: not dumped; the call is skipped (its result registers stay as they are)
        this.skipped.set(target, (this.skipped.get(target) || 0) + 1);
        return true;
      }
      return this.hooks?.(target, kind) || false;
    };
    this.cpu.onTrap = (v) => { throw new Error(`exception ${v} at ${this.cpu.ppc.toString(16)}`); };
    this.cpu.tp = 0x04;
    this.cpu.r[7] = 0xf000; // stack in RAM page 4 (the OS's own stack page is set by the internal ROM)
  }

  read(a) {
    if (this.trace && a >= this.trace.from && a < this.trace.to) this.trace.reads.add(a - this.trace.from);
    const page = a >> 16, off = a & 0xffff;
    if (page >= 8 && page <= 9) return this.ic2[a - 0x80000];
    if (page >= 10 && page <= 11) return this.ic3[a - 0xa0000];
    if (page >= 4 && page <= 5) return this.ram[a - 0x40000];
    if (page === 6) return off === 0 ? 0 : this.lcd.ddram[this.lcd.ac & 0x7f]; // busy flag clear
    // A/D converter: always done (ADCSR ADF); ADDRD (FFE6) = the data entry slider (this.slider, 0-255)
    if (page === 0 && off === 0xffe8) return 0x80 | (this.chip[off] & 0x7f);
    if (page === 0 && off === 0xffe6) return this.slider ?? 0;
    if (page === 0 && off >= 0xfd80) return this.chip[off];
    if (page === 0) { this.note(a); return 0; }
    this.note(a);
    return 0xff;
  }
  write(a, v) {
    const page = a >> 16, off = a & 0xffff;
    if (page >= 4 && page <= 5) { this.ram[a - 0x40000] = v; return; }
    if (page === 6) { if (off === 0) this.lcd.command(v); else this.lcd.data(v); return; }
    if (page === 0 && off >= 0xfd80) { this.chip[off] = v; return; }
    this.note(a, true);
  }
  note(a, w = false) { const k = `${w ? 'w' : 'r'}${a.toString(16)}`; this.unmapped.set(k, (this.unmapped.get(k) || 0) + 1); }

  peek(a) { return this.read(a); }
  poke(a, v) { this.write(a, v); }

  /**
   * Run the routine at `target` (24-bit) as if called with PJSR, until it returns to the sentinel. regs: {r0..r7,
   * dp, ep, br}. maxSteps guards against loops. Returns {steps, regs}.
   */
  call(target, regs = {}, { maxSteps = 2e6, far = true } = {}) {
    const c = this.cpu;
    for (let i = 0; i < 7; i++) if (regs[`r${i}`] !== undefined) c.r[i] = regs[`r${i}`] & 0xffff;
    if (regs.dp !== undefined) c.dp = regs.dp;
    if (regs.ep !== undefined) c.ep = regs.ep;
    if (regs.br !== undefined) c.br = regs.br;
    const SENT_CP = 0xfe, SENT_PC = 0xfffe;
    const sp0 = c.r[7];
    if (far) { c.push16(SENT_PC); c.push16(SENT_CP); } else { c.push16(SENT_PC); }
    const prevCp = c.cp;
    if (!far) c.cp = target >> 16;
    c.cp = target >> 16;
    c.pc = target & 0xffff;
    const start = c.steps;
    while (!(c.pc === SENT_PC && (c.cp === SENT_CP || (!far && c.cp === (target >> 16))))) {
      if (c.steps - start > maxSteps) throw new Error(`no return after ${maxSteps} steps (at ${c.cp.toString(16)}:${c.pc.toString(16)})`);
      c.step();
    }
    c.cp = prevCp;
    c.r[7] = sp0;
    return { steps: c.steps - start, regs: Array.from(c.r) };
  }

  /** Start a routine (far call frame to a sentinel) without running it; then run(steps) as often as wanted. */
  start(target, regs = {}) {
    const c = this.cpu;
    for (let i = 0; i < 7; i++) if (regs[`r${i}`] !== undefined) c.r[i] = regs[`r${i}`] & 0xffff;
    if (regs.br !== undefined) c.br = regs.br;
    c.push16(0xfffe); c.push16(0xfe);
    c.cp = target >> 16; c.pc = target & 0xffff;
    this.returned = false;
  }
  /** Run up to `steps` instructions of the started routine; true once it has returned. */
  run(steps) {
    const c = this.cpu;
    for (let i = 0; i < steps && !this.returned; i++) {
      if (c.cp === 0xfe && c.pc === 0xfffe) { this.returned = true; break; }
      c.step();
    }
    return this.returned;
  }

  screen() { return this.lcd.lines(16); }
}
