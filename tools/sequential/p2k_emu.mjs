// The Sequential Circuits Prophet 2000 / 2002 / 2002+ board around the 6809 core (tools/m6809/cpu.mjs): its own OS
// (v3.0, v3.1, v4.x, v4.3B; one 32 KB EPROM at 8000-FFFF) runs as on the unit, so that the editor's messages can be
// checked against the sampler's own receiver and transmitter (tools/sequential/check_p2000.mjs).
//
// Memory map (from the OS code; docs/devices/seq-prophet2000.md "Emulator"):
//   0000-0003  8253 timer: counter 0 the tune clock, counter 1 the ACIA clock (16 = 31250 baud; F0 01 7A n F7
//              sets it), counter 2 the analog inputs' conversion timer (read back LSB, MSB; the analog
//              channel being converted is RAM 5252: the knob and wheels stay where they are here)
//   1000-1003  disk controller (WD177x-style: status 1000, track 1001, sector 1002, data 1003): no disk, the OS
//              times out on the index pulses and starts with its own presets
//   2000/2040  sample memory write port (high nibble, then the low byte writes the word at the write channel's
//              address and steps it)
//   2080-21C8  status, LEDs, panel column select (2140) and the voice latches
//   21E0-21FF  four sample address generators (8 registers each: 0 command, 3-5 an address, bit 7 of 3 marks the
//              end address, 6 the mode); 21E0 is the read channel, 21E8 the write channel
//   3000/3001  6850 ACIA (MIDI): status/control, data; its interrupt is the FIRQ
//   4000       the keyboard processor's latch (IRQ while it holds a byte; nothing is played here)
//   4001       panel switch rows of the column selected at 2140
//   4004/4005  sample memory read port (high nibble, then the low byte, which steps the read channel)
//   4006       footswitches (bit 0 AUX, bit 1 alternate release; 0 = pressed)
//   5000-7FFF  RAM (the OS clears it at reset; direct page 52xx)
//   8000-FFFF  OS ROM
// Sample memory: 12-bit words, 256K (a Prophet 2000), 512K (expanded 2000, 2002) or 1M words (two 512K memories
// switched by the OS, 5347; the 2002+ at full size); the OS measures it at reset (9296: words at 0E0000 and 060000).
//
//   const p = new Prophet2000(rom, { words: 0x80000 }); p.powerOn(); p.midiIn([...]); p.settle(); p.messages()

import { M6809 } from '../m6809/cpu.mjs';

export const CPU_HZ = 2000000;
export const BYTE_CYCLES = Math.round(CPU_HZ * 10 / 31250); // 640 cycles a MIDI byte

/** Where the OS keeps things (v4.3B; other versions: addressesFor()). */
export const RAM = {
  curSound: 0x5220, // word: the current sound's 76-byte record
  curPreset: 0x5247, // word: the current preset's 47-byte record
  curMap: 0x524b, // word: the current map's 22-byte record
  param: 0x5225, // the parameter selected on the matrix (0-65)
  values: 0x5cfe, // the panel value of each parameter
  display: 0x523c, // right digit, left digit, sign / "1" column
  presetNo: 0x532d,
  half: 0x5347, // 0 / FF: which 512K memory (1M-word units)
  dual: 0x5348, // FF when the unit has two memories
  blocks: 0x5263, // 64K-word blocks a memory half holds (2 or 4)
};

export class Prophet2000 {
  constructor(rom, { words = 0x80000 } = {}) {
    this.rom = rom;
    this.ram = new Uint8Array(0x10000);
    this.words = words;
    this.smem = new Uint16Array(0x100000);
    this.gens = [0, 1, 2, 3].map(() => ({ regs: new Uint8Array(8), cur: 0, end: 0 }));
    this.wrHigh = 0;
    this.rdLow = 0;
    this.acia = { ctrl: 0, rx: [], rdr: 0, rdrf: false, ovrn: false, nextRx: 0, tdre: true, txAt: 0 };
    this.tx = []; // [cycle, byte]
    this.analog = [0x4000, 0x4000, 0x4000, 0x4000]; // counter 2 read-backs per analog channel
    this.panelRows = new Uint8Array(3); // pressed switches per scanned column (1 = pressed)
    this.col = 0;
    this.foot = 0xff;
    this.pit = { latch: [0, 0, 0], mode: [0, 0, 0] };
    this.cpu = new M6809({ read: (a) => this.read(a), write: (a, v) => this.write(a, v) });
    this.watches = null;
  }

  // ---------------------------------------------------------------- sample memory
  // no mirroring: the OS sizes the memory by writing a word above it and reading it back (9296)
  peekWord(a) { return a < this.words ? this.smem[a] : 0; }
  pokeWord(a, v) { if (a < this.words) this.smem[a] = v & 0xfff; }
  genWrite(g, r, v) {
    const G = this.gens[g];
    G.regs[r] = v;
    if (r === 5) {
      const a = ((G.regs[3] & 0x0f) << 16) | (G.regs[4] << 8) | G.regs[5];
      if (G.regs[3] & 0x80) G.end = a; else G.cur = a;
    }
  }

  // ---------------------------------------------------------------- bus
  read(a) {
    if (a >= 0x8000) return this.rom[a - 0x8000];
    if (a >= 0x5000) {
      if (this.watches?.has(a)) this.watches.get(a).push({ pc: this.cpu.lastPc, write: false, value: this.ram[a] });
      return this.ram[a];
    }
    if (a === 0x3000) return this.aciaStatus();
    if (a === 0x3001) { const v = this.acia.rdr; this.acia.rdrf = false; this.acia.ovrn = false; this.updateFirq(); return v; }
    if (a === 0x4000) return 0;
    if (a === 0x4001) return ~this.panelRows[this.col] & 0xff;
    if (a === 0x4004) { const w = this.peekWord(this.gens[0].cur); this.rdLow = w & 0xff; return ((w >> 8) - 8) & 0x0f; }
    if (a === 0x4005) { const v = this.rdLow; this.gens[0].cur = (this.gens[0].cur + 1) & 0xfffff; return v; }
    if (a === 0x4006) return this.foot;
    if (a >= 0x0000 && a <= 0x0003) return this.pitRead(a);
    if (a >= 0x1000 && a < 0x1010) return 0;
    return 0;
  }
  write(a, v) {
    if (a >= 0x8000) return;
    if (a >= 0x5000) {
      if (this.watches?.has(a)) this.watches.get(a).push({ pc: this.cpu.lastPc, write: true, value: v });
      this.ram[a] = v;
      return;
    }
    if (a === 0x3000) { this.acia.ctrl = v; if ((v & 3) === 3) { this.acia.rdrf = false; this.acia.tdre = true; } this.updateFirq(); return; }
    if (a === 0x3001) { this.txByte(v); return; }
    if (a === 0x2000) { this.wrHigh = v; return; }
    if (a === 0x2040) { const G = this.gens[1]; this.pokeWord(G.cur, (((this.wrHigh + 8) & 0x0f) << 8) | v); G.cur = (G.cur + 1) & 0xfffff; return; }
    if (a === 0x2140) { this.col = Math.min(2, Math.max(0, this.panelColumn(v))); return; }
    if (a >= 0x21e0 && a < 0x2200) { this.genWrite((a - 0x21e0) >> 3, a & 7, v); return; }
    if (a <= 0x0003) { this.pitWrite(a, v); return; }
  }
  panelColumn(v) { return this.ram[0x51f2]; } // the scan step the OS is on (98A3: 0-2)
  pitRead(a) {
    if (a === 2) { // counter 2: the analog conversion of the channel in 5252, LSB then MSB
      const ch = this.ram[0x5252] & 3;
      const v = this.analog[ch];
      this.pit.flip = !this.pit.flip;
      return this.pit.flip ? v & 0xff : v >> 8;
    }
    return 0;
  }
  pitWrite(a, v) { if (a === 3) this.pit.flip = false; }

  // ---------------------------------------------------------------- MIDI (6850)
  aciaStatus() {
    const s = (this.acia.rdrf ? 1 : 0) | (this.acia.tdre ? 2 : 0) | (this.acia.ovrn ? 0x20 : 0);
    return s | (this.firqLine() ? 0x80 : 0);
  }
  firqLine() {
    const rie = this.acia.ctrl & 0x80;
    const tie = (this.acia.ctrl & 0x60) === 0x20;
    return !!((rie && (this.acia.rdrf || this.acia.ovrn)) || (tie && this.acia.tdre));
  }
  updateFirq() { this.cpu.firq = this.firqLine(); }
  txByte(v) {
    const now = this.cpu.cycles;
    const at = Math.max(now, this.acia.txAt);
    this.tx.push([at, v]);
    this.acia.txAt = at + BYTE_CYCLES;
    this.acia.tdre = false;
    this.updateFirq();
  }
  midiIn(bytes, at = null) {
    let t = Math.max(at ?? this.cpu.cycles, this.acia.nextRx);
    for (const b of bytes) { this.acia.rx.push([t, b]); t += BYTE_CYCLES; }
    this.acia.nextRx = t;
  }
  tick() {
    const c = this.cpu.cycles;
    const A = this.acia;
    if (A.rx.length && A.rx[0][0] <= c) {
      const [, b] = A.rx.shift();
      if (A.rdrf) A.ovrn = true; else A.rdr = b;
      A.rdrf = true;
      if (A.ovrn) this.overruns = (this.overruns || 0) + 1;
      this.updateFirq();
    }
    if (!A.tdre && c >= A.txAt) { A.tdre = true; this.updateFirq(); }
  }

  // ---------------------------------------------------------------- running
  stepOne() {
    this.tick();
    this.cpu.step();
  }
  run(cycles) {
    const end = this.cpu.cycles + cycles;
    while (this.cpu.cycles < end) this.stepOne();
  }
  /** Run until the receive queue is empty and nothing has been sent for `quiet` cycles. */
  settle(quiet = 400000, max = 400000000) {
    const start = this.cpu.cycles;
    let last = this.cpu.cycles;
    let n = this.tx.length;
    while (this.cpu.cycles - start < max) {
      this.run(20000);
      if (this.tx.length !== n) { n = this.tx.length; last = this.cpu.cycles; }
      if (this.acia.rx.length) last = this.cpu.cycles;
      if (this.cpu.cycles - last >= quiet) return true;
    }
    return false;
  }
  /** Run until fn() is true (checked every 2000 cycles). */
  until(fn, max = 400000000) {
    const end = this.cpu.cycles + max;
    while (this.cpu.cycles < end) { this.run(2000); if (fn()) return true; }
    return false;
  }
  powerOn() {
    this.ram.fill(0);
    this.cpu.reset();
    // its reset path: RAM cleared, memory sized, presets built (no disk: the index pulses time out)
    this.run(CPU_HZ * 4);
    this.settle();
  }
  /** Bytes sent since `from` (an index into this.tx), split into messages. */
  messages(from = 0) {
    const out = [];
    let cur = null;
    for (const [, b] of this.tx.slice(from)) {
      if (b === 0xf0) { cur = [b]; continue; }
      if (cur) { cur.push(b); if (b === 0xf7) { out.push(Uint8Array.from(cur)); cur = null; } continue; }
      if (b >= 0x80 && b < 0xf0) out.push(Uint8Array.from([b]));
      else if (out.length && b < 0x80) { const l = out[out.length - 1]; out[out.length - 1] = Uint8Array.from([...l, b]); }
    }
    return out;
  }
  peek(a) { return this.ram[a]; }
  peek16(a) { return (this.ram[a] << 8) | this.ram[a + 1]; }
  poke(a, v) { this.ram[a] = v & 0xff; }
  display() { return [this.ram[0x523e], this.ram[0x523d], this.ram[0x523c]]; }
  watch(addrs) { this.watches = new Map(addrs.map((a) => [a, []])); return this.watches; }

  /** Call a ROM routine with registers set, as a JSR from a scratch stack; returns when it returns. */
  call(addr, regs = {}, max = 20000000) {
    const c = this.cpu;
    const save = { a: c.a, b: c.b, x: c.x, y: c.y, u: c.u, s: c.s, pc: c.pc, cc: c.cc, dp: c.dp, waiting: c.waiting };
    c.waiting = 0;
    c.s = 0x5ff0; // under the OS stack
    const ret = 0xfff0; // never executed: the return lands here
    c.push16s(ret);
    Object.assign(c, { a: 0, b: 0, x: 0, y: 0, u: 0, dp: 0x52 }, regs);
    c.cc |= 0x50; // no interrupts inside
    c.pc = addr;
    const end = c.cycles + max;
    while (c.pc !== ret && c.cycles < end) this.stepOne();
    const out = { a: c.a, b: c.b, x: c.x, y: c.y, u: c.u, cc: c.cc, done: c.pc === ret, pc: c.pc, waited: c.waiting };
    Object.assign(c, save);
    return out;
  }
}
