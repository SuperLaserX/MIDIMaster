// The Virus A / B / C host board around the 8051 core (i8051.mjs), enough to run the host OS from reset and talk MIDI
// to it: the receiver of the editor's SysEx is the host OS's own (B 4.9: serial interrupt 60FC fills the ring at XRAM
// 3000h, the parser 1AE1 takes the bytes, the commands are dispatched at 1F62), so this board is the check that stands in
// for a hardware check (docs/devices/access-virus-abc.md, "Emulator check").
//
// Memory (from the OS code): code 0000-7FFF = flash 00000-07FFF, 8000-FFFF = the 32 KB flash page P5 bits 4-7 select
// (routine 2AC6 in B 4.9); XRAM 0000-7FFF a fixed RAM (edit buffers 0000, multi 1200, global 2400, the MIDI ring 3000,
// OS variables 7Fxx), XRAM 8000-FFFF a RAM page P5 bits 4-7 select (RAM banks A / B at pages A / B, the RAM multis at
// page 9); with P3.3 low XRAM 0400-0407 is the DSP's host port (HI08: ICR, CVR, ISR, IVR, -, RXH/TXH, RXM/TXM, RXL/TXL;
// ICR bit 5 HLEND swaps the byte order). P3.2 is the DSP's host request (INT0, level triggered). The LCD is an HD44780
// on port 1 in 4-bit mode (P1.1-P1.4 data, P1.5 E, P1.6 R/W, P1.7 RS). Panel keys on port 4, knobs on the A/D converter
// (constant here: nobody touches the panel).
//
// The DSP is a stand-in (dsp below): it takes the words the host writes (its boot program, presets, parameter changes)
// and answers what the host waits for at boot (F4 7F ... F7, the reply gearmulator's virusLib documents as sent after
// the DSP booted). It plays no sound and keeps no parameters: what the checks compare is what the host OS keeps and sends.
import { I8051 } from './i8051.mjs';

export class Lcd {
  constructor() { this.ddram = new Uint8Array(128).fill(0x20); this.addr = 0; this.nibble = null; this.cmds = []; this.mode8 = false; this.cg = false; this.cgAddr = 0; this.cgram = new Uint8Array(64); }
  write(rs, byte) {
    if (!rs) {
      this.cmds.push(byte);
      if (byte & 0x80) { this.addr = byte & 0x7f; this.cg = false; } else if (byte & 0x40) { this.cgAddr = byte & 0x3f; this.cg = true; }
      else if (byte === 0x01) { this.ddram.fill(0x20); this.addr = 0; }
      else if (byte === 0x02 || byte === 0x03) this.addr = 0;
      return;
    }
    if (this.cg) { this.cgram[this.cgAddr] = byte; this.cgAddr = (this.cgAddr + 1) & 0x3f; return; }
    this.ddram[this.addr & 0x7f] = byte;
    this.addr = (this.addr + 1) & 0x7f;
  }
  text() {
    const line = (o) => String.fromCharCode(...this.ddram.subarray(o, o + 16)).replace(/[^\x20-\x7e]/g, '?');
    return `${line(0)}|${line(0x40)}`;
  }
}

// The host's commands to the DSP program (B 4.9: 4C83 writes a word; 431E, 4407, 64AF): F4 75 55 then a command word
//   10 pp 00 / 11 60 00 / 21 .. / 24 ..   a single (part pp, 40 single mode) / the multi / ... to load, 56h words follow
//   22 66 00 / 23 66 00                   a single / multi to bring to the current format, 56h words follow
// the DSP answers each with F4 F4 F4 (nothing to change) or F4 xx F4 and the 56h words of the updated sound (the
// stand-in always says nothing to change);
//   20 01 <bytes>                         MIDI out: the host packs a message three bytes a word (pads with F4) and ends
//                                         with F4 F4 75, 55 20 00; the DSP gives the bytes back one a word (byte << 16),
//                                         which the host's INT0 routine (429A) writes to its serial port
// and F4 F4 7x pp ii vv parameter changes (no answer). Commands go with ICR 31h (HF0 clear); the MIDI bytes the host
// passes on to the DSP (notes, controllers, and the SysEx it receives) go one a word with ICR 39h (HF0 set).
export class Dsp {
  constructor() { this.icr = 0; this.cvr = 0; this.isrHost = 0; this.out = []; this.inWords = []; this.txb = [0, 0, 0]; this.rxb = [0, 0, 0]; this.rxValid = false; this.onWord = null; this.mode = 'idle'; this.left = 0; this.presets = []; this.midiIn = []; }
  take(w) {
    const b2 = w >> 16, b1 = (w >> 8) & 0xff, b0 = w & 0xff;
    if (this.mode === 'preset') {
      this.cur.data.push(b2, b1, b0);
      if (--this.left === 0) { this.mode = 'idle'; this.presets.push(this.cur); this.out.push(0xf4f4f4); }
      return;
    }
    if (this.mode === 'midi') {
      if (w === 0xf4f475) { this.mode = 'midiEnd'; return; }
      for (const x of [b2, b1, b0]) if (x !== 0xf4) this.out.push(x << 16);
      return;
    }
    if (this.mode === 'midiEnd') { this.mode = 'idle'; return; }
    if (this.mode === 'cmd') {
      this.mode = 'idle';
      if ([0x10, 0x11, 0x21, 0x22, 0x23, 0x24].includes(b2)) { this.mode = 'preset'; this.left = 0x56; this.cur = { cmd: b2, arg: b1, data: [] }; return; }
      if (b2 === 0x20 && b1 === 0x01) { this.mode = 'midi'; if (b0 !== 0xf4) this.out.push(b0 << 16); return; }
      return;
    }
    if (w === 0xf47555) this.mode = 'cmd';
  }
  get hreq() { return this.rxAvailable() && (this.icr & 1); }
  rxAvailable() { if (!this.rxValid && this.out.length) { const w = this.out.shift(); this.rxb = [(w >> 16) & 0xff, (w >> 8) & 0xff, w & 0xff]; this.rxValid = true; } return this.rxValid; }
  /** host register read (0-7) */
  read(r) {
    const le = this.icr & 0x20;
    switch (r) {
      case 0: return this.icr;
      case 1: return this.cvr;
      case 2: return (this.rxAvailable() ? 1 : 0) | 0x06;
      case 3: return 0x0f;
      case 5: case 6: case 7: {
        this.rxAvailable();
        const i = le ? 7 - r : r - 5; // 0 high, 2 low
        const v = this.rxb[i];
        if (r === 7) this.rxValid = false; // reading address 7 (RXL, RXH when HLEND is set) completes the word
        return v;
      }
      default: return 0xff;
    }
  }
  write(r, v) {
    const le = this.icr & 0x20;
    switch (r) {
      case 0:
        // the DSP program answers once it runs (gearmulator's virusLib: F40000 7F0000 after the boot); the host then
        // reads one more byte (30h: 0 here) and waits for F7
        if ((v & 1) && !this.booted) { this.booted = true; this.out.push(0xf40000, 0x7f0000, 0x000000, 0xf70000); }
        this.icr = v; return;
      case 1: this.cvr = v & 0x7f; return;
      case 5: case 6: case 7: {
        const i = le ? 7 - r : r - 5;
        this.txb[i] = v;
        if (r === 7) { // writing address 7 (TXL, TXH when HLEND is set) sends the word
          const w = (this.txb[0] << 16) | (this.txb[1] << 8) | this.txb[2];
          // HF0 (ICR bit 3) set: a MIDI byte the host passes on (B 4.9 4D69, from its serial interrupt), not a command
          if (this.icr & 0x08) { this.midiIn.push(w >> 16); return; }
          this.inWords.push(w);
          this.take(w);
          if (this.onWord) this.onWord(w);
        }
        return;
      }
      default:
    }
  }
}

export class Board {
  /** flash: the 512 KB flash image (host code, DSP program, factory banks). */
  constructor(flash) {
    if (flash.length < 0x80000) { const f = new Uint8Array(0x80000).fill(0xff); f.set(flash); flash = f; }
    this.flash = flash;
    this.xram = new Uint8Array(0x8000);
    this.pages = Array.from({ length: 16 }, () => new Uint8Array(0x8000));
    this.lcd = new Lcd();
    this.dsp = new Dsp();
    this.adc = 0x80;
    this.p1pins = 0xff;
    this.hooks = new Map();
    this.xlog = null;
    const self = this;
    this.cpu = new I8051({
      code: (a) => (a < 0x8000 ? self.flash[a] : self.flash[(self.page() << 15) | (a & 0x7fff)]),
      xread: (a) => self.xread(a),
      xwrite: (a, v) => self.xwrite(a, v),
      sfrRead: (a, rmw, c) => self.sfrRead(a, rmw, c),
      sfrWrite: (a, v, c) => self.sfrWrite(a, v, c),
    });
    this.lastP1 = 0xff;
    this.lcdNib = null;
  }
  page() { return this.cpu.sfr[0xf8 - 0x80] >> 4; }
  dspSelected() { return !(this.cpu.sfr[0xb0 - 0x80] & 0x08); }
  xread(a) {
    if (this.dspSelected()) return this.dsp.read(a & 7);
    const v = a < 0x8000 ? this.xram[a] : this.pages[this.page()][a & 0x7fff];
    return v;
  }
  xwrite(a, v) {
    if (this.dspSelected()) { this.dsp.write(a & 7, v); return; }
    if (this.xlog) this.xlog(a, v);
    if (a < 0x8000) this.xram[a] = v; else this.pages[this.page()][a & 0x7fff] = v;
  }
  sfrRead(a, rmw, c) {
    if (rmw) return undefined;
    const latch = c.sfr[a - 0x80];
    if (a === 0x90) {
      // LCD busy flag (P1.4) reads 0 when the LCD drives the bus (R/W high)
      return (latch & 0x40) ? latch & ~0x10 : latch;
    }
    if (a === 0xb0) return (latch & ~0x04) | (this.dsp.hreq ? 0 : 0x04);
    if (a === 0xd9) return this.adc;
    if (a === 0xd8) return latch & ~0x10; // ADCON: conversion done
    return undefined;
  }
  sfrWrite(a, v) {
    if (a === 0x90) {
      // HD44780 4-bit: data latched on E falling edge (P1.5 1 -> 0) with R/W low
      if ((this.lastP1 & 0x20) && !(v & 0x20) && !(v & 0x40)) {
        const nib = (v >> 1) & 0x0f;
        const rs = (v >> 7) & 1;
        if (this.lcd.mode8) {
          // after power-on the LCD takes 8-bit writes (D0-D3 not wired): a function set with DL = 0 selects 4-bit mode
          if (!rs && (nib & 0x0e) === 0x02) this.lcd.mode8 = false;
          if (!rs) this.lcd.cmds.push(nib << 4);
        } else if (this.lcdNib === null) this.lcdNib = { hi: nib, rs };
        else { this.lcd.write(this.lcdNib.rs, (this.lcdNib.hi << 4) | nib); this.lcdNib = null; }
      }
      this.lastP1 = v;
    }
  }
  /** Run n machine cycles (or until stop() returns true). */
  run(cycles, stop) {
    const c = this.cpu;
    const end = c.cycles + cycles;
    while (c.cycles < end) {
      // INT0 level triggered (IT0 = 0): IE0 follows the DSP's host request
      if (!(c.sfr[0x08] & 0x01)) { if (this.dsp.hreq) c.sfr[0x08] |= 0x02; else c.sfr[0x08] &= ~0x02; }
      const h = this.hooks.get(c.pc);
      if (h && h(c)) { const hi = c.pop(); const lo = c.pop(); c.pc = (hi << 8) | lo; continue; }
      c.step();
      if (stop && stop(c)) return true;
    }
    return false;
  }
}
