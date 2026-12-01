// A Korg MS2000 board around an H8S core (tools/korg/ms2000_h8s.mjs) so that the OS 1.05 image runs:
// flash 000000-0FFFFF (the OS 1.05 image at 0, the rest from the flash dump: preload and program
// memories), RAM 400000-47FFFF, on-chip RAM FFDC00-FFFBFF, the H8S/2357 registers the OS uses: SCI1 =
// MIDI (vectors 84-86), TPU2 / TPU4 TGIA (vectors 44 / 56), interrupt priorities IPRA-IPRK, the DMAC and
// SCI0 as far as the DSP link needs (always ready; the DSP is not modelled).
// - Panel: key rows selected by P5DR bits 0-2, read on PORT6 (0 = pressed); nothing pressed, except that
//   the start-up scan (000BFA) must not read all rows as FF (the OS then waits for a MIDI OS update).
// - Model: PORTA bit 5, 1 = MS2000 (keyboard), 0 = MS2000R (rack) (006D56, 020534).
// - LCD: the OS builds the screen in 402D92 (32 characters) and its flush routine (006F4E) sends each
//   changed character to the HD44780 on port 2, clearing it in the buffer; the machine records what is
//   sent there (`screen()`).
//
// const m = new Ms2000Machine(); m.boot(); m.send([...]); m.run(cycles); m.screen()
import { readFileSync } from 'node:fs';
import { H8S } from './ms2000_h8s.mjs';

const ROOT = new URL('../../', import.meta.url);
export const OS105 = new URL('re/ms2000/fw/os105/X811v105.sys', ROOT);
export const FLASH = new URL('re/ms2000/fw/full/flash.bin', ROOT);

// H8S/2357 interrupt sources used here: vector -> [IPR register offset (FFFEC4 + n), high nibble?]
// (IPRJ: SCI0 in the high bits, the DMAC in the low bits as the OS relies on: the SCI0 transmit interrupt
// that ends a DSP transfer clears DTIE before the DMAC end interrupt, whose handler is a bare RTE, is taken)
const IPR = { 44: [6, true], 56: [7, true], 72: [9, false], 73: [9, false], 74: [9, false], 75: [9, false], 80: [9, true], 81: [9, true], 82: [9, true], 83: [9, true], 84: [10, true], 85: [10, true], 86: [10, true], 87: [10, true] };

export class Ms2000Machine {
  constructor(opt = {}) {
    this.mem = new Uint8Array(0x1000000);
    const flash = readFileSync(opt.flash || FLASH);
    this.mem.set(flash.subarray(0, 0x100000), 0);
    const os = readFileSync(opt.os || OS105);
    this.mem.set(os, 0);
    this.reg = new Uint8Array(0x200); // FFFE00-FFFFFF
    this.cpu = new H8S(this);
    this.cycles = 0;
    this.ioLog = new Map();
    this.midiIn = [];
    this.midiOut = [];
    this.byteGap = opt.byteGap ?? 640; // cycles per MIDI byte (31250 baud at about 20 MHz)
    this.rxAt = 0;
    this.txAt = 0;
    this.ssr1 = 0x84;
    this.rdr1 = 0;
    this.tcnt = { 2: 0, 4: 0 };
    this.pending = new Set();
    this.flashWrites = 0;
    this.dmaDone = 0;
    this.watch = null;
    this.ext = opt.ext || {};
    this.rack = opt.rack ?? true;
    // the OS code ends before its tables (2E000-3FFFF); from RAM only its flash routines run (400000-4005FF,
    // copied from 430200 at start); anything else is a crash
    this.codeEnd = opt.codeEnd ?? 0x2e000;
    this.keys = new Uint8Array(8).fill(0xff); // panel rows, 0 = pressed
    this.lcd = new Uint8Array(32).fill(0x20);
    this.breaks = new Map([[0x6f70, (m) => { m.lcd[m.cpu.getW(1) & 31] = m.cpu.getB(8) & 0x7f; }]]);
  }
  /** Reset and run until the Program Play page is up. */
  boot(maxCycles = 60e6) {
    this.reset();
    this.run(maxCycles, (m) => /^[A-H]\d\d:/.test(m.screen()[0]));
    this.run(2e6);
  }

  // ---------------------------------------------------------------- bus
  kind(a) {
    if (a < 0x100000) return 'flash';
    if (a >= 0x400000 && a < 0x480000) return 'ram';
    if (a >= 0xffdc00 && a < 0xfffc00) return 'ram';
    if (a >= 0xfffe00) return 'io';
    return 'ext';
  }
  r8(a) {
    if (a >= 0x400000 && a < 0x480000) { if (this.watch) this.watch(a, false, this.mem[a]); return this.mem[a]; }
    if (a < 0x100000 || (a >= 0xffdc00 && a < 0xfffc00)) { if (this.watch) this.watch(a, false, this.mem[a]); return this.mem[a]; }
    if (a >= 0xfffe00) return this.ioRead(a);
    this.log(a, false);
    const v = this.ext.read?.(a, this);
    return v === undefined ? 0 : v;
  }
  w8(a, v) {
    if ((a >= 0x400000 && a < 0x480000) || (a >= 0xffdc00 && a < 0xfffc00)) { if (this.watch) this.watch(a, true, v); this.mem[a] = v; return; }
    if (a < 0x100000) { this.flashWrite(a, v); return; }
    if (a >= 0xfffe00) { this.ioWrite(a, v); return; }
    this.log(a, true, v);
    this.ext.write?.(a, v, this);
  }
  /**
   * The flash: 16-bit wide, AMD command set as the OS uses it (word address 5555 / 2AAA unlock): A0 program one
   * word, 80 + 30 erase the 64 KB sector, 80 + 10 erase the chip. Work is done at once (status reads = the data).
   */
  flashWrite(a, v) {
    this.ext.flashWrite?.(a, v, this);
    if (!(a & 1)) { this.flashHi = v; return; }
    const word = ((this.flashHi ?? 0) << 8) | v, wa = a >> 1, f = this.flash || (this.flash = { step: 0 });
    this.flashWrites++;
    if (f.step === 'program') { this.mem[a - 1] &= word >> 8; this.mem[a] &= word & 0xff; f.step = 0; return; }
    const cmd = word & 0xff;
    if (cmd === 0xf0) { f.step = 0; return; }
    if (f.step === 0 || f.step === 3) { f.step = wa === 0x5555 && cmd === 0xaa ? f.step + 1 : 0; return; }
    if (f.step === 1 || f.step === 4) { f.step = wa === 0x2aaa && cmd === 0x55 ? f.step + 1 : 0; return; }
    if (f.step === 2) { f.step = cmd === 0xa0 ? 'program' : cmd === 0x80 ? 3 : 0; return; }
    if (f.step === 5) {
      if (cmd === 0x30) this.mem.fill(0xff, a & 0xff0000, (a & 0xff0000) + 0x10000);
      else if (cmd === 0x10 && wa === 0x5555) this.mem.fill(0xff, 0, 0x100000);
      f.step = 0;
    }
  }
  log(a, w, v = 0) {
    let e = this.ioLog.get(a);
    if (!e) { e = { r: 0, w: 0, pc: this.cpu.lastPc, last: 0 }; this.ioLog.set(a, e); }
    if (w) { e.w++; e.last = v; } else e.r++;
  }

  // ---------------------------------------------------------------- on-chip registers
  ioRead(a) {
    const r = a - 0xfffe00;
    switch (a) {
      case 0xffff84: return this.ssr1;
      case 0xffff7c: return this.reg[0x17c] | 0xc4; // SCI0 (the DSP link): always ready, a byte always in
      case 0xffff7d: return this.dspByte ?? 0;
      case 0xffff85: return this.rdr1;
      case 0xfffff6: case 0xfffe96: { const ch = a === 0xfffff6 ? 2 : 4; return (this.tcnt[ch] >> 8) & 0xff; }
      case 0xfffff7: case 0xfffe97: { const ch = a === 0xfffff7 ? 2 : 4; return this.tcnt[ch] & 0xff; }
      default: {
        const v = this.ext.ioRead?.(a, this);
        if (v !== undefined) return v;
        if (a === 0xffff55) return this.cpu.lastPc < 0xd00 && (this.reg[0x164] & 7) === 0 ? 0xfe : this.keys[this.reg[0x164] & 7];
        if (a === 0xffff59) return this.rack ? 0xdf : 0xff;
        if (a >= 0xffff50 && a <= 0xffff5f) { this.log(a, false); return 0xff; } // port pins
        return this.reg[r];
      }
    }
  }
  ioWrite(a, v) {
    const r = a - 0xfffe00;
    switch (a) {
      case 0xffff84: { // SSR1: flags cleared by writing 0
        const old = this.ssr1;
        let nv = old & (v | 0x07);
        if (!(v & 0x80) && (old & 0x80)) { nv &= ~0x04; this.midiOut.push(this.reg[0x183]); this.txAt = this.cycles + this.byteGap; }
        if (!(v & 0x40) && (old & 0x40)) this.rxAt = this.cycles + this.byteGap;
        this.ssr1 = nv;
        return;
      }
      case 0xfffff5: case 0xfffe95: this.reg[r] &= v | 0xc0; return; // TSR flags cleared by writing 0
      case 0xffff07: // DMABCRL: a transfer that is enabled (DTE) ends at once (the DSP link over SCI0 is not modelled)
        this.reg[r] = v;
        if (v & 0xf0) this.dmaDone = this.cycles + 200;
        this.ext.ioWrite?.(a, v, this);
        return;
      case 0xfffff6: case 0xfffe96: { const ch = a === 0xfffff6 ? 2 : 4; this.tcnt[ch] = (v << 8) | (this.tcnt[ch] & 0xff); return; }
      case 0xfffff7: case 0xfffe97: { const ch = a === 0xfffff7 ? 2 : 4; this.tcnt[ch] = (this.tcnt[ch] & 0xff00) | v; return; }
      default:
        this.reg[r] = v;
        this.ext.ioWrite?.(a, v, this);
    }
  }

  // ---------------------------------------------------------------- peripherals
  tpu(ch, c) {
    const base = ch === 2 ? 0x1f0 : 0x090; // TPU2 FFFFF0, TPU4 FFFE90
    if (!(this.reg[0x1c0] & (1 << ch))) return; // TSTR
    const tcr = this.reg[base];
    const div = [1, 4, 16, 64, 1, 1, 256, 1024][tcr & 7];
    const gra = (this.reg[base + 8] << 8) | this.reg[base + 9];
    let now = this.tcnt[ch] + c / div;
    if (gra && this.tcnt[ch] < gra && now >= gra) {
      this.reg[base + 5] |= 1;
      if (((tcr >> 5) & 7) === 1) now -= gra;
    }
    if (now >= 0x10000) now -= 0x10000;
    this.tcnt[ch] = now;
    if ((this.reg[base + 4] & 1) && (this.reg[base + 5] & 1)) this.pending.add(ch === 2 ? 44 : 56);
  }
  tick(c) {
    this.cycles += c;
    if (this.dmaDone && this.cycles >= this.dmaDone) {
      const b = this.reg[0x107];
      // channel 0B is started by the SCI0 transmit request (TIE), 0A by the receive request (RIE)
      const scr0 = this.reg[0x17a];
      let left = 0;
      for (let ch = 0; ch < 4; ch++) {
        if (!(b & (0x10 << ch))) continue;
        if ((ch === 1 && !(scr0 & 0x80)) || (ch === 0 && !(scr0 & 0x40))) { left++; continue; }
        this.reg[0x107] &= ~(0x10 << ch);
      }
      if (!left) this.dmaDone = 0;
    }
    { // DEND: requested while DTIE = 1 and DTE = 0; SCI0 TXI while TIE = 1 and no transfer runs
      const b = this.reg[0x107];
      if ((this.reg[0x17a] & 0x80) && !(b & 0x30)) this.pending.add(82);
      for (let ch = 0; ch < 4; ch++) if ((b & (1 << ch)) && !(b & (0x10 << ch))) this.pending.add(72 + ch);
    }
    this.tpu(2, c);
    this.tpu(4, c);
    const scr = this.reg[0x182];
    if (!(this.ssr1 & 0x80) && this.cycles >= this.txAt) this.ssr1 |= 0x84;
    if ((scr & 0x80) && (this.ssr1 & 0x80)) this.pending.add(86);
    if ((scr & 0x10) && !(this.ssr1 & 0x40) && this.midiIn.length && this.cycles >= this.rxAt) {
      this.rdr1 = this.midiIn.shift();
      this.ssr1 |= 0x40;
    }
    if ((scr & 0x40) && (this.ssr1 & 0x40)) this.pending.add(85);
  }
  level(v) {
    const p = IPR[v];
    if (!p) return 7;
    const b = this.reg[0xc4 + p[0]];
    return p[1] ? (b >> 4) & 7 : b & 7;
  }
  service() {
    let best = -1, bl = -1;
    for (const v of this.pending) { const l = this.level(v); if (l > bl) { best = v; bl = l; } }
    if (best >= 0 && this.cpu.interrupt(best, bl)) this.pending.delete(best);
    // level-triggered sources come back on the next tick while their flags stay set
    this.pending.clear();
  }

  // ---------------------------------------------------------------- running
  reset() { this.cpu.reset(); }
  /** Run `cycles` more cycles (or until `until(m)` is true, checked every 256 steps). */
  run(cycles, until) {
    const end = this.cycles + cycles;
    const cpu = this.cpu;
    let n = 0;
    while (this.cycles < end) {
      if (this.breaks && this.breaks.has(cpu.pc)) { if (this.breaks.get(cpu.pc)(this) === 'stop') return 'stop'; }
      const c = cpu.sleeping ? 16 : cpu.step();
      if (cpu.pc >= this.codeEnd && (cpu.pc < 0x400000 || cpu.pc >= 0x400600)) throw new Error(`MS2000 OS crashed: jumped to ${cpu.pc.toString(16)} from ${cpu.lastPc.toString(16)}`);
      this.tick(c);
      if (this.pending.size) this.service();
      if (until && (++n & 255) === 0 && until(this)) return 'until';
    }
    return 'time';
  }
  /** Call an OS routine from the current state (registers as {n: value}); the CPU state is put back after. */
  call(addr, regs = {}, maxCycles = 20e6) {
    const cpu = this.cpu;
    const save = { r: Uint32Array.from(cpu.r), pc: cpu.pc, ccr: cpu.ccr, exr: cpu.exr, sleeping: cpu.sleeping };
    for (const [n, v] of Object.entries(regs)) cpu.r[n] = v >>> 0;
    const RET = 0x2dffe; // a return address outside the code: reaching it ends the call
    cpu.push32(RET);
    cpu.pc = addr;
    cpu.sleeping = false;
    const code = this.codeEnd;
    this.codeEnd = 0x1000000;
    this.breaks.set(RET, () => 'stop');
    let r;
    try { r = this.run(maxCycles); } finally { this.codeEnd = code; this.breaks.delete(RET); }
    if (r !== 'stop') throw new Error(`call ${addr.toString(16)} did not return`);
    const out = Uint32Array.from(cpu.r);
    Object.assign(cpu, { pc: save.pc, ccr: save.ccr, exr: save.exr, sleeping: save.sleeping });
    cpu.r.set(save.r);
    return out;
  }
  send(bytes) { for (const b of bytes) this.midiIn.push(b); }
  /** The 2 x 16 characters the OS has sent to the LCD; custom characters (0-15) as \n (n = 0-7), others as {hex}. */
  screen() {
    const t = Array.from(this.lcd, (c) => (c >= 32 && c < 127 ? String.fromCharCode(c) : c < 16 ? `\\${c & 7}` : `{${c.toString(16)}}`));
    return [t.slice(0, 16).join(''), t.slice(16).join('')];
  }
  takeSysex() {
    const out = [];
    let cur = null;
    for (const b of this.midiOut) {
      if (b >= 0xf8) continue; // real-time bytes (the OS sends MIDI clock) may come inside a SysEx message
      if (b === 0xf0) cur = [b];
      else if (cur) { cur.push(b); if (b === 0xf7) { out.push(Uint8Array.from(cur)); cur = null; } }
    }
    this.midiOut = cur ? cur.slice() : [];
    return out;
  }
  ioReport(limit = 80) {
    return [...this.ioLog.entries()].sort((a, b) => a[0] - b[0]).slice(0, limit).map(([a, e]) => `${a.toString(16).padStart(6, '0')} r${e.r} w${e.w} last=${e.last.toString(16)} pc=${e.pc.toString(16)}`);
  }
}
