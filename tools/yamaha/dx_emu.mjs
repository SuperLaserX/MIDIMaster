// The Yamaha DX family boards around the HD6303 core (hd6303.mjs): each model's own operating system
// runs from its reset vector as on the unit, with its RAM, its MIDI port (the CPU's serial port) and
// enough of its I/O (LCD, panel, cartridge, sound chips as write-only latches) that the OS boots, runs
// its main loop and answers MIDI. tools/yamaha/check_editor.mjs sends the editors' own messages to it.
// This stands in for a hardware check (no DX family unit is available).
//
//   const u = await DXUnit.create('dx7'); u.boot(); u.midi([...]); u.settle(); u.sent(); u.ram(a, n)
//
// The memory maps come from each OS's code (docs/devices/yamaha-*.md, "Emulator").

import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { HD6303 } from './hd6303.mjs';
import { M6809 } from '../m6809/cpu.mjs';

/**
 * A 6809 (tools/m6809/cpu.mjs) with a 6850 ACIA as its MIDI port, behind the HD6303's interface
 * (step, cycles, rx / tx, trcsr bit 7 = a byte waiting, midiIn, sent, read, rw, ww, call), so that the
 * boards and check_editor.mjs treat both CPUs alike. The ACIA's interrupt drives the line `aciaLine`
 * (the DX5: NMI); `irqEvery` cycles raise IRQ until the CPU takes it (a timer the OS does not
 * acknowledge).
 */
class M6809Acia {
  constructor(bus, { byteCycles, acia, aciaLine = 'nmi', irqEvery = 0 }) {
    this.bus = bus;
    this.byteCycles = byteCycles;
    this.acia = acia;
    this.aciaLine = aciaLine;
    this.irqEvery = irqEvery;
    this.nextIrq = irqEvery;
    this.ctrl = 3; this.rdr = 0; this.rdrf = false; this.ovrn = false;
    this.rx = []; this.nextRx = 0; this.tx = []; this.tdreAt = 0;
    this.cpu = new M6809({ read: (a) => this.busRead(a), write: (a, v) => this.busWrite(a, v) });
  }
  get cycles() { return this.cpu.cycles; }
  get pc() { return this.cpu.pc; }
  get trcsr() { return this.rdrf ? 0x80 : 0; }
  busRead(a) {
    if (a === this.acia) return (this.rdrf ? 1 : 0) | (this.cycles >= this.tdreAt ? 2 : 0) | (this.ovrn ? 0x20 : 0) | (this.rdrf && (this.ctrl & 0x80) ? 0x80 : 0);
    if (a === this.acia + 1) { this.rdrf = false; this.ovrn = false; return this.rdr; }
    return this.bus.read(a);
  }
  busWrite(a, v) {
    if (a === this.acia) { if ((v & 3) === 3) { this.rdrf = false; this.ovrn = false; } this.ctrl = v; return; }
    if (a === this.acia + 1) { this.tx.push([this.cycles, v]); this.tdreAt = Math.max(this.cycles, this.tdreAt) + this.byteCycles; return; }
    this.bus.write(a, v);
  }
  read(a) { return this.busRead(a & 0xffff); }
  write(a, v) { this.busWrite(a & 0xffff, v & 0xff); }
  rw(a) { return (this.read(a) << 8) | this.read(a + 1); }
  ww(a, v) { this.write(a, v >> 8); this.write(a + 1, v); }
  midiIn(bytes) { for (const b of bytes) this.rx.push(b & 0xff); if (this.nextRx < this.cycles) this.nextRx = this.cycles; }
  sent(n = 0) { return this.tx.slice(n).map(([, b]) => b); }
  reset() { this.cpu.reset(); }
  step() {
    const cpu = this.cpu;
    if (this.rx.length && this.cycles >= this.nextRx) {
      if ((this.ctrl & 3) === 3) this.rx.shift(); // in reset: lost
      else { if (this.rdrf) this.ovrn = true; this.rdr = this.rx.shift(); this.rdrf = true; }
      this.nextRx = this.cycles + this.byteCycles;
    }
    cpu[this.aciaLine] = this.rdrf && (this.ctrl & 0x80) !== 0 && (this.ctrl & 3) !== 3;
    if (this.irqEvery && this.cycles >= this.nextIrq) { cpu.irq = true; this.nextIrq += this.irqEvery; }
    const c = cpu.step();
    if (cpu.irq && cpu.pc === cpu.r16(0xfff8)) cpu.irq = false; // taken
    return c;
  }
  /** Run the subroutine at addr until it returns (registers restored after). */
  call(addr, { maxCycles = 50_000_000, a, b, x } = {}) {
    const cpu = this.cpu;
    const saved = { pc: cpu.pc, a: cpu.a, b: cpu.b, x: cpu.x, y: cpu.y, u: cpu.u, cc: cpu.cc, dp: cpu.dp };
    if (a !== undefined) cpu.a = a & 0xff;
    if (b !== undefined) cpu.b = b & 0xff;
    if (x !== undefined) cpu.x = x & 0xffff;
    const SENT = 0xfff0;
    cpu.push16s(SENT);
    const s0 = cpu.s;
    cpu.pc = addr;
    const end = this.cycles + maxCycles;
    while (!(cpu.pc === SENT && cpu.s === ((s0 + 2) & 0xffff))) {
      this.step();
      if (this.cycles > end) throw new Error(`call ${addr.toString(16)}: cycle limit at ${cpu.pc.toString(16)}`);
    }
    Object.assign(cpu, saved);
  }
}

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const FW = (p) => `${ROOT}re/dx/fw/${p}`;

/** A HD44780 LCD on an 8-bit bus: enough to read the screen the OS writes (2 x 40 characters). */
class Lcd {
  constructor() { this.ddram = new Uint8Array(128).fill(0x20); this.cgram = new Uint8Array(64); this.cg = false; this.addr = 0; this.inc = 1; }
  command(v) {
    if (v & 0x80) { this.addr = v & 0x7f; this.cg = false; } else if (v & 0x40) { this.cgAddr = v & 0x3f; this.cg = true; } // CGRAM: the custom characters
    else if (v === 1) { this.ddram.fill(0x20); this.addr = 0; }
    else if (v === 2 || v === 3) this.addr = 0;
    else if ((v & 0xfc) === 4) this.inc = v & 2 ? 1 : -1;
    else if ((v & 0xf8) === 0x10) this.addr = (this.addr + (v & 4 ? 1 : -1)) & 0x7f; // cursor shift
  }
  data(v) { if (this.cg) { this.cgram[this.cgAddr] = v; this.cgAddr = (this.cgAddr + 1) & 0x3f; return; } this.ddram[this.addr & 0x7f] = v; this.addr = (this.addr + this.inc) & 0x7f; }
  read() { const v = this.ddram[this.addr & 0x7f]; this.addr = (this.addr + this.inc) & 0x7f; return v; }
  line(n, w = 40) { return String.fromCharCode(...this.ddram.subarray(n * 0x40, n * 0x40 + w)).replace(/[^\x20-\x7e]/g, '?'); }
  text(w = 40) { return `${this.line(0, w)}\n${this.line(1, w)}`; }
}

// ---------------------------------------------------------------- the models
const MODELS = {
  // DX7 (mark I) v1.8: ROM C000-FFFF; RAM 1000-27FF (1000 the 32 voices, battery backed; 2000 work);
  // 8255 at 2800 (A LCD data, B LCD control, C inputs: bit 7 LCD busy, cartridge and protect switches);
  // 2804/2805 OPS, 280A volume DAC, 280C/280E/280F LEDs and panel; 3000-30FF EGS; 4000-4FFF cartridge.
  dx7: {
    rom: [['dx7/DX7-V1-8.OBJ', 0xc000]],
    ram: [[0x1000, 0x2800]],
    clock: 2357000,
    // MIDI in: the SCI interrupt (E902) fills the ring 23F4-256F at 00EE; the main loop (EB80) takes one
    // byte per pass from 00F0
    busy: (u) => u.cpu.rw(0xee) !== u.cpu.rw(0xf0),
    io(u, a, v) { // v undefined = read
      if (a === 0x2800 || a === 0x2801) {
        if (v === undefined) return 0;
        u.p[a] = v;
        // port B (2801): bit 0 RS, bit 1 R/W, bit 2 E; the LCD latches port A (2800) on E falling (FEC7)
        if (a === 0x2801) {
          const pv = u.prev2801 ?? 0;
          if ((pv & 0x04) && !(v & 0x04) && !(pv & 0x02)) { if (pv & 0x01) u.lcd.data(u.p[0x2800] ?? 0); else u.lcd.command(u.p[0x2800] ?? 0); }
          u.prev2801 = v;
        }
        return;
      }
      if (a === 0x2802) return v === undefined ? (u.inputs ?? 0) : undefined;
      return v === undefined ? 0 : undefined;
    },
  },
  // TX7 v1.4: ROM C000-FFFF; RAM 6000-7FFF (601E the 32 voices, 701E the 32 function memories, 7800-79F3
  // the MIDI ring: written by the SCI interrupt FB94 at 79F8, read by the main loop D770 at 79FA);
  // 4000 input (5 = test mode at power-on), 4800 volume DAC, 5000-50FF EGS, 5800/5801 OPS. The battery
  // is measured by stepping the DAC (CDAA) until the comparator on port 5 bit 6 drops: here at 154 (3.0 V).
  // Program changes are taken only on the voice pages (D9DC: page 00D6 = 3Ch / 3Dh), so a low battery
  // (its page) would make the TX7 deaf to them.
  // LCD (16 x 2): data on the HD6301's register 17h (direction 16h), control on port 2 (03h): bit 7 E,
  // bit 6 R/W, bit 5 RS (F88C command, F8B5 data); it latches on E falling.
  tx7: {
    rom: [['tx7/Yamaha TX7 (v1.4).bin', 0xc000]],
    ram: [[0x6000, 0x8000]],
    clock: 2000000,
    ramStart: 0x40, // HD6303X type: RAM 40-FF, port 6 at 16h / 17h
    lcdWidth: 8, // 16 characters as two lines of 8
    busy: (u) => u.cpu.rw(0x79f8) !== u.cpu.rw(0x79fa),
    setup(u) {
      let prev = 0;
      u.cpu.regRead[0x17] = (c) => (c.reg[0x16] ? c.reg[0x17] : 0); // input: never busy
      u.cpu.regRead[0x15] = () => ((u.dac ?? 0) < 154 ? 0x40 : 0); // battery comparator
      u.cpu.regWrite[0x03] = (v, c) => {
        if ((prev & 0x80) && !(v & 0x80) && !(prev & 0x40)) { if (prev & 0x20) u.lcd.data(c.reg[0x17]); else u.lcd.command(c.reg[0x17]); }
        prev = v;
      };
    },
    io(u, a, v) {
      if (v === undefined) return a === 0x4000 ? (u.inputs ?? 0) : 0;
      if (a === 0x4800) u.dac = v;
      return undefined;
    },
  },
  // DX9 (YA3128): ROM C000-FFFF; RAM 0800-17FF (0800-0AA9 the MIDI out ring, 0AAA-0DC9 the MIDI in ring:
  // written by the SCI interrupt C7ED at 00DD, read by C439 at 00DF; 0F00 the voices); 1800-18FF EGS;
  // the panel at 0020 (keys), the A/D converter and the LCD at 0020-002F.
  dx9: {
    rom: [['dx9/dx9.bin', 0xc000]],
    ram: [[0x0800, 0x1800]],
    clock: 2000000,
    lcdWidth: 16,
    // every 64 passes of D89B with nothing else to send, the DX9 sends a bare F0 43 (C427): not an answer
    idleTx: [0xf0, 0x43, 0xfe],
    busy: (u) => u.cpu.rw(0xdd) !== u.cpu.rw(0xdf),
    // the A/D converter: channel written to 0024, done on port 1 bit 4 (D93C), read at 0022. Channels
    // (C37D, scanned in turn, a change is sent): 0 pitch bend (centre 80h), 1 modulation, 2 breath, 3 the
    // data entry slider, 4 the battery (C039)
    setup(u) { u.cpu.regRead[0x02] = (c) => (c.reg[0x02] & 0x0f) | 0x10; u.adc = [0x80, 0, 0, 0, 0xc0]; u.adcCh = 0; },
    io(u, a, v) {
      // the LCD (HD44780, 2 x 16) on the bus: 0028 command / status (never busy here), 0029 data
      if (v !== undefined) { if (a === 0x24) u.adcCh = v & 7; else if (a === 0x28) u.lcd.command(v); else if (a === 0x29) u.lcd.data(v); return undefined; }
      if (a === 0x22) return u.adc[u.adcCh] ?? 0;
      if (a === 0x28) return 0;
      return u.inputs?.[a] ?? 0;
    },
  },
  // TF1 (one TX816 module, iN0104-2): an HD6303X (RAM 40-FF on chip, as the TX7); ROM C000-FFFF; RAM 4000-5FFF
  // (4000 the 32 voices, 5080 the function memories, 52F3 the voice edit buffer, 538F the function data,
  // 53FB master tune, 5400-5407 the module's settings; the SCI interrupt F500 fills the ring 5710-5E3F at
  // 0086, the main loop takes from 0088; it sends from the ring 5580-570F); the two-digit LED display at
  // 77FF / 7800 (seven-segment patterns, F9B7). Port 5: bits 5-7 the three panel keys (0 = pressed, C454;
  // all three at power-on reinitialise), bit 1 a line that, when high, stops every answer (requests D021, the
  // dumps C746 / CA18; low here), bit 0 the battery comparator against the DAC on port 6 (CCF2 steps it until
  // the bit drops; 5407h = steps x 5Ch / 256, here 84 steps = 30, 3.0 V).
  tf1: {
    rom: [['tf1/Yamaha_TF1_iN0104-2.bin', 0xc000]],
    ram: [[0x4000, 0x6000]],
    clock: 2000000,
    ramStart: 0x40,
    lcdWidth: 0,
    busy: (u) => u.cpu.rw(0x86) !== u.cpu.rw(0x88),
    setup(u) {
      u.keys = 0xe0; // no key pressed
      u.cpu.regRead[0x15] = (c) => u.keys | (u.line1 ? 2 : 0) | ((c.reg[0x17] ?? 0) < (u.battery ?? 84) ? 1 : 0);
    },
    io(u, a, v) {
      if (v === undefined) return u.inputs?.[a] ?? 0;
      if (a === 0x77ff || a === 0x7800) { u.led ??= [0, 0]; u.led[a - 0x77ff] = v; }
      return undefined;
    },
  },
  // DX7II v1.9: an HD6303Y (on-chip RAM 40-13F, port 5 DDR at 20h, port 6 control 21h); the 64 KB EPROM as two
  // 32 KB halves at 8000h, chosen by port 5 bit 6 (its A15: 0 lower.bin, 1 upper.bin; pulled up while the pin is an
  // input, so the reset runs in the upper half). The halves call each other through 8039 (index in RAM 87h) and every
  // vector stub switches to the half that holds its handler. RAM 2000-5FFF (the power-on test L F54F; 1000-1FFF kept
  // as RAM too): 2000 / 3000 the voices, 4000 the AMEM, 5000 the system setup, 5055 the performance, 50BB voice A.
  // Port 5 bit 7 high selects a second plane (the tone generator at 1Axx; the FD's extra RAM, which the power-on test
  // at U 8092 looks for at 2000h: none here, as on a DX7II-D). The LCD (2 x 40) at 3Eh (command, bit 7 busy) and 3Fh
  // (data), U 968C / 9697, in the external space 28h-3Fh of the Y type. The panel and keyboard come from a sub-CPU on
  // port 6 with IRQ1 (U E81F): not modelled; panel buttons go in as MIDI panel switch messages (1Bh nn, L A904).
  // Memory protect INT and CRT are set at every power-on (U 8201).
  dx7ii: {
    rom: [],
    banks: ['dx7ii/lower.bin', 'dx7ii/upper.bin'],
    bank: (u) => { const ddr = u.ddr5 ?? 0; return ((u.cpu.reg[0x15] & ddr) | ~ddr) & 0x40 ? 1 : 0; },
    ram: [[0x100, 0x140], [0x1000, 0x6000]],
    clock: 2000000,
    ramStart: 0x40,
    lcdWidth: 40,
    // MIDI in: the SCI interrupt (L A180) fills the ring 5BCA-5CC9 at 0099, the main loop (L A20F) takes from 0095
    busy: (u) => u.cpu.rw(0x95) !== u.cpu.rw(0x99),
    // port 5 bit 7 high: the second plane (the tone generator at 1Axx, the FD's extra RAM): no RAM here
    ramOff: (u, a) => a >= 0x140 && a < 0x8000 && (u.cpu.reg[0x15] & (u.ddr5 ?? 0) & 0x80) !== 0,
    io(u, a, v) {
      // the LCD (HD44780, 2 x 40): 3Eh command / status (bit 7 busy: never here), 3Fh data (U 968C / 9697)
      if (v === undefined) return a === 0x3e ? 0 : u.inputs?.[a] ?? 0;
      if (a === 0x20) u.ddr5 = v;
      else if (a === 0x3e) u.lcd.command(v);
      else if (a === 0x3f) u.lcd.data(v);
      u.p[a] = v;
      return undefined;
    },
  },
  // DX7s v1.3: an HD6303Y like the DX7II's (on-chip RAM 40-13F; port 5 DDR at 20h, port 6 control 21h), ROM 8000-FFFF
  // (32 KB). RAM 2000-3FFF twice, the bank chosen by port 5 bit 6 (L AEDF / ACE2 set it around each access to the voice
  // memory): bank 0 the work RAM (3058 the system setup, 2FF2 the performance, 3459-3558 the MIDI in ring: written
  // by the SCI interrupt BE8B at 008F, read by the main loop at 008B; the stack at 3FFF), bank 1 the 64 voices (2000 /
  // 3000). The LCD (2 x 16) at 30h (command, bit 7 busy) and 31h (data), DD71 / DD8A; the tone generator at 1000-101F;
  // the panel and keyboard sub-CPU on port 6 with IRQ1 (not modelled: buttons go in as 1Bh panel switch messages).
  dx7s: {
    rom: [['dx7s/DX7S-V1-3-27C256.bin', 0x8000]],
    ram: [[0x100, 0x140]],
    clock: 2000000,
    ramStart: 0x40,
    lcdWidth: 16,
    busy: (u) => u.cpu.rw(0x8b) !== u.cpu.rw(0x8f),
    // the battery as the sub-CPU last reported it (33B6h, IRQ1 902C; below 70h the power-on check A9DF shows
    // "Change battery !")
    setup(u) { u.banks2 = [new Uint8Array(0x2000), new Uint8Array(0x2000)]; u.banks2[0][0x33b6 - 0x2000] = 0x90; },
    /** The RAM bank port 5 selects now (bit 6 as an output). */
    ramBank: (u) => ((u.cpu.reg[0x15] & (u.ddr5 ?? 0) & 0x40) ? 1 : 0),
    io(u, a, v) {
      if (a >= 0x2000 && a < 0x4000) {
        const b = u.banks2[u.cfg.ramBank(u)];
        if (v === undefined) return b[a - 0x2000];
        b[a - 0x2000] = v;
        return undefined;
      }
      if (v === undefined) return a === 0x30 ? 0 : u.inputs?.[a] ?? 0;
      if (a === 0x20) u.ddr5 = v;
      else if (a === 0x30) u.lcd.command(v);
      else if (a === 0x31) u.lcd.data(v);
      u.p[a] = v;
      return undefined;
    },
  },
  // TX802 v1.5 (XB224): an HD6303Y (on-chip RAM 40-13F; port 5 DDR at 20h, port 6 control 21h), ROM 8000-FFFF; RAM
  // 2000-5FFF (2000 + TG x 200h the eight voice buffers, 3000 + TG x 100h the micro tuning tables, 3800 the
  // performance, 39E6 / 3D26 the AMEM, 565C memory protect and 565D the system setup, 5CF0-5E7F the MIDI in ring:
  // written by the SCI interrupt 8115 at 0046, read by the main loop at 0048; the stack at 5FFF). 6000-7FFF is a window
  // chosen by the latch at 1200h: 00h the 64 internal voices (8 KB, battery backed), 10h-13h the four 8 KB pages of the
  // data ROM XB536 (texts, maxima, INIT data, the preset voices A / B), 20h-3Fh the cartridge (none here: port 5 bit 6
  // high, S8241). The LCD (2 x 40) at 1600h (command, bit 7 busy) / 1601h (data); the panel keys as a matrix (port 2
  // selects a column, 1000h reads its rows, 1 = pressed: AEB7, AE09); LEDs at 1C00h / 1E00h. The tone generators are fed
  // through port 6 (17h, port 5 bit 7 = address / data) with the handshake flag of 21h bit 7 (D753): always ready here.
  tx802: {
    rom: [['tx802/Yamaha TX802-1.5  XB224 IC6 27C256.bin', 0x8000]],
    ram: [[0x100, 0x140], [0x2000, 0x6000]],
    clock: 2000000,
    ramStart: 0x40,
    lcdWidth: 40,
    busy: (u) => u.cpu.rw(0x46) !== u.cpu.rw(0x48),
    setup(u) {
      u.dataRom = readFileSync(FW('tx802/XB536.bin'));
      u.voiceRam = new Uint8Array(0x2000);
      u.latch = 0;
      u.cpu.regRead[0x15] = (c) => { const ddr = u.ddr5 ?? 0; return (c.reg[0x15] & ddr) | (0x40 & ~ddr); };
    },
    io(u, a, v) {
      if (a >= 0x6000 && a < 0x8000) {
        const l = u.latch;
        if (l === 0) { if (v === undefined) return u.voiceRam[a - 0x6000]; u.voiceRam[a - 0x6000] = v; return undefined; }
        if (v === undefined) return l >= 0x10 && l < 0x14 ? u.dataRom[(l - 0x10) * 0x2000 + a - 0x6000] : 0xff;
        return undefined;
      }
      if (v === undefined) {
        if (a === 0x21) return 0x80; // port 6: the tone generator side is always ready
        if (a === 0x1600) return 0; // LCD never busy
        if (a === 0x1000) return u.keys?.[u.cpu.reg[0x03] & 0x7f] ?? 0; // 1 = pressed (AE09)
        return u.inputs?.[a] ?? 0;
      }
      if (a === 0x20) u.ddr5 = v;
      else if (a === 0x1200) u.latch = v;
      else if (a === 0x1600) u.lcd.command(v);
      else if (a === 0x1601) u.lcd.data(v);
      u.p[a] = v;
      return undefined;
    },
  },
  // TX81Z v1.6: an HD6303X (on-chip RAM 40-FF; port 6 at 17h, its DDR 16h); the 64 KB EPROM as two 32 KB halves at
  // 8000h chosen by port 6 bit 3 (1 = upper.bin: the MIDI code; 0 = lower.bin: the screens and the packing). Both
  // halves start alike at 8000h, so the reset runs on into the upper half (8000 sets the bit, upper 820A); every vector
  // stub of the lower half sets the bit first. RAM 6000-7FFF (battery backed; the stack at 7FFF; 7E0C-7EE7 the MIDI in
  // ring: written by the SCI interrupt E014 at 00BA, read by the main loop at 00B6). The OPZ (YM2414) at 2000h (register)
  // / 2001h (data; bit 7 of a read = busy, 9085); the LCD (2 x 16) at 4000h (command, bit 7 busy) / 4001h (data), C446
  // / C8AD; both never busy here. The panel keys on port 2 bits 5-7, port 5 and port 6 bits 0-2, low when pressed
  // (AC64): all high here.
  tx81z: {
    rom: [],
    banks: ['tx81z/lower.bin', 'tx81z/upper.bin'],
    bank: (u) => (u.cpu.reg[0x17] & 0x08 ? 1 : 0),
    ram: [[0x6000, 0x8000]],
    clock: 2000000,
    ramStart: 0x40,
    lcdWidth: 16,
    busy: (u) => u.cpu.rw(0xba) !== u.cpu.rw(0xb6),
    setup(u) {
      const inputsHigh = (r, ddr) => (c) => (c.reg[r] & ddr(c)) | (~ddr(c) & 0xff);
      u.cpu.regRead[0x03] = inputsHigh(0x03, (c) => c.reg[0x01]);
      u.cpu.regRead[0x15] = () => 0xff;
      u.cpu.regRead[0x17] = inputsHigh(0x17, (c) => c.reg[0x16]);
    },
    io(u, a, v) {
      // the OPZ never busy; the LCD never busy, its address counter read back (the screens save and restore the cursor)
      if (v === undefined) return a === 0x4000 ? u.lcd.addr & 0x7f : a === 0x4001 ? u.lcd.read() : 0;
      if (a === 0x4000) u.lcd.command(v);
      else if (a === 0x4001) u.lcd.data(v);
      return undefined;
    },
  },
  // DX11: an HD6303Y (on-chip RAM 40-13F; port 5 DDR 20h, port 6 control 21h); the 64 KB EPROM as two 32 KB halves at
  // 8000h chosen by port 2 bit 7 (1 = upper.bin, the MIDI code; pulled up while the pin is an input; every vector stub
  // of the lower half sets it; the halves call each other through 804F, index in RAM 40h, tables upper 824C / lower 8177).
  // RAM 2000-5FFF (the stack at 5FFF; 4411-4810 the MIDI in ring: written by the SCI interrupt E7C6 at 00BB, read by the
  // main loop D100 at 00B7 only while MIDI is on, 3AFEh). The OPZ at 1800h / 1801h, the LCD (2 x 16) at 1C00h / 1C01h.
  // The keyboard, wheels and battery come from a sub-CPU on port 6 with IRQ1 (upper 9224: a status byte 80h-ECh, then data;
  // 80h the battery into 438Eh, checked at power-on, 820D): not modelled, so the plan sets 438Eh (a good battery).
  dx11: {
    rom: [],
    banks: ['dx11/lower.bin', 'dx11/upper.bin'],
    bank: (u) => { const ddr = u.cpu.reg[0x01] ?? 0; return ((u.cpu.reg[0x03] & ddr) | ~ddr) & 0x80 ? 1 : 0; },
    ram: [[0x100, 0x140], [0x2000, 0x6000]],
    clock: 2000000,
    ramStart: 0x40,
    lcdWidth: 16,
    busy: (u) => u.cpu.rw(0xbb) !== u.cpu.rw(0xb7),
    setup(u) {
      const inputsHigh = (r, ddr) => (c) => (c.reg[r] & ddr(c)) | (~ddr(c) & 0xff);
      u.cpu.regRead[0x03] = inputsHigh(0x03, (c) => c.reg[0x01]);
      u.cpu.regRead[0x02] = inputsHigh(0x02, (c) => c.reg[0x00]);
    },
    io(u, a, v) {
      if (v === undefined) return a === 0x1c00 ? u.lcd.addr & 0x7f : a === 0x1c01 ? u.lcd.read() : u.inputs?.[a] ?? 0;
      if (a === 0x20) u.ddr5 = v;
      else if (a === 0x1c00) u.lcd.command(v);
      else if (a === 0x1c01) u.lcd.data(v);
      u.p[a] = v;
      return undefined;
    },
  },
  // DX21 v1.5: an HD6303X (RAM 40-FF on chip; the reset A8E3 clears it); ROM 8000-FFFF; RAM 1000-27FF (stack 27FF; 1000
  // the 32 voices, 73 bytes each, 1920 the voice edit buffer, 1C65 the display mode, 253F-263E the MIDI in ring: written
  // by the SCI interrupt E734 at 00DA, read by the main loop at 00D6). The LCD (2 x 16): the byte at 0026 (external),
  // latched by port 2 (bit 7 E, bit 6 R/W, bit 5 RS; EE7D / EE8F), its busy flag on port 5 bit 7 (EC62: never busy here).
  // The OPP at 0024 / 0025; 2800 / 3000 / 3800 strobes of the keyboard and panel scan in the timer interrupt DF2A.
  dx21: {
    rom: [['dx21/DX21romv15.BIN', 0x8000]],
    ram: [[0x1000, 0x2800]],
    clock: 2000000,
    ramStart: 0x40,
    lcdWidth: 16,
    busy: (u) => u.cpu.rw(0xda) !== u.cpu.rw(0xd6),
    setup(u) {
      let prev = 0;
      u.cpu.regRead[0x15] = () => 0; // the LCD never busy
      u.cpu.regWrite[0x03] = (v) => {
        if ((prev & 0x80) && !(v & 0x80) && !(prev & 0x40)) { if (prev & 0x20) u.lcd.data(u.p[0x26] ?? 0); else u.lcd.command(u.p[0x26] ?? 0); }
        prev = v;
      };
    },
    io(u, a, v) {
      if (v === undefined) return u.inputs?.[a] ?? 0;
      u.p[a] = v;
      return undefined;
    },
  },
  // DX100 v1.1 (also the DX27's): an HD6303X (RAM 40-FF on chip); ROM 8000-FFFF; RAM 0800-17FF (stack 17FF; 0800 + 73 x n
  // the voices; 1181-1580 the MIDI in ring: written by the SCI interrupt B849 at 00B9, read by the main loop at 00B5);
  // the LCD (2 x 16) at 2000h (command, bit 7 busy: never here) / 2001h (data); the OPP at 3800h / 3801h. The A/D
  // converter: the channel written to 3000h, done on port 6 bit 4 (949F), the value read at 2800h; channel 5 the battery
  // (0FD9h, 70h-CBh is good, A53D; here 90h), the others at rest (u.adc). The panel: a key matrix scanned by S9557,
  // the column on port 6 bits 0-3, the rows read inverted on port 5; key code = column x 8 + row + 1 (columns 4-5 rows
  // 6-7 only). u.press(code) holds a key for a few scans: 1 +1, 2 -1, 5 FUNCTION, 6 EDIT, 7 PLAY, 26h Bend Mode,
  // 27h Key Shift, 08h-1Fh the voice keys 1-24, 21h-24h the banks D, C, B, A (POS below).
  dx100: {
    rom: [['dx100/DX100 v1.1.bin', 0x8000]],
    ram: [[0x0800, 0x1800]],
    clock: 2000000,
    ramStart: 0x40,
    lcdWidth: 8, // one line of 16 characters, addressed as two lines of 8
    busy: (u) => u.cpu.rw(0xb9) !== u.cpu.rw(0xb5),
    setup(u) {
      u.adc = [0, 0, 0, 0, 0, 0x90, 0, 0]; u.adcCh = 0;
      u.cpu.regRead[0x17] = (c) => (c.reg[0x17] & (c.reg[0x16] ?? 0)) | 0x10;
      const POS = { 1: [0, 0], 2: [0, 1], 3: [0, 2], 5: [0, 3], 6: [0, 4], 7: [0, 5], 0x26: [0, 6], 0x27: [0, 7], 0x21: [4, 6], 0x22: [4, 7], 0x23: [5, 6], 0x24: [5, 7] };
      for (let k = 8; k < 0x20; k++) POS[k] = [1 + ((k - 8) >> 3), (k - 8) & 7];
      const held = new Set();
      u.cpu.regRead[0x15] = (c) => { let bits = 0; for (const k of held) if (POS[k][0] === (c.reg[0x17] & 0x0f)) bits |= 1 << POS[k][1]; return ~bits & 0xff; };
      // press(code) or press(code, hold): code pressed while the key `hold` is held (PLAY held and +1: the second ROM set)
      u.press = (code, hold) => {
        if (hold) { held.add(hold); u.run(2_000_000); }
        held.add(code); u.run(2_000_000); held.delete(code); u.run(2_000_000);
        if (hold) { held.delete(hold); u.run(2_000_000); }
      };
    },
    io(u, a, v) {
      if (v === undefined && a === 0x2800) return u.adc[u.adcCh] ?? 0;
      if (v !== undefined && a === 0x3000) { u.adcCh = v & 7; return undefined; }
      if (v === undefined) return a === 0x2000 ? u.lcd.addr & 0x7f : a === 0x2001 ? u.lcd.read() : u.inputs?.[a] ?? 0;
      if (a === 0x2000) u.lcd.command(v);
      else if (a === 0x2001) u.lcd.data(v);
      u.p[a] = v;
      return undefined;
    },
  },
  // DX5 v6: a 6809 (reset 9100), ROM 8000-FFFF; RAM 4000-7FFF (4000 / 5000 the voices 1-32 / 33-64, 6000 the
  // 64 performance memories, 7000 work: 73A2 the performance, 7400 the system, 76C7 the voice edit). The 6850
  // ACIA at 0060 / 0061 is the MIDI port; its interrupt is the NMI (A66E fills the ring 7882-7A81 at 7879, the
  // main loop A214 takes from 787B); sending is polled (F5D5, ring 7A82-7B01). LCD (2 x 40): data 0085, control
  // 0086 (bit 0 RS, bit 2 E; E0BE / E0C7), latched on E falling. 0020 / 0040 the keyboard (FIRQ), 0090 the A/D
  // converter, 0098-009B the panel, 0008 / 000C the two tone generators.
  dx5: {
    rom: [['dx5/Yamaha DX5 IC12 V6 27256.bin', 0x8000]],
    ram: [[0x4000, 0x8000]],
    clock: 2000000,
    cpu: '6809',
    acia: { acia: 0x60, aciaLine: 'nmi', irqEvery: 5000 },
    busy: (u) => u.cpu.rw(0x787b) !== u.cpu.rw(0x7879),
    io(u, a, v) {
      if (v !== undefined) {
        u.p[a] = v;
        if (a === 0x86) {
          const pv = u.prev86 ?? 0;
          if ((pv & 0x04) && !(v & 0x04) && !(pv & 0x02)) { if (pv & 0x01) u.lcd.data(u.p[0x85] ?? 0); else u.lcd.command(u.p[0x85] ?? 0); }
          u.prev86 = v;
        }
        return undefined;
      }
      return u.inputs?.[a] ?? 0;
    },
  },
};

export class DXUnit {
  constructor(model, cfg, roms) {
    this.model = model;
    this.cfg = cfg;
    this.mem = new Uint8Array(0x10000);
    this.romAt = new Uint8Array(0x10000); // 1 = ROM
    for (const [data, base] of roms) { this.mem.set(data, base); this.romAt.fill(1, base, base + data.length); }
    // banked ROM (the DX7II's two 32 KB halves at 8000h): cfg.banks paths, cfg.bank(u) the half in use
    this.banks = cfg.banks ? cfg.banks.map((b) => readFileSync(FW(b))) : null;
    this.ramAt = new Uint8Array(0x10000);
    for (const [s, e] of cfg.ram) this.ramAt.fill(1, s, e);
    this.p = {};
    this.lcd = new Lcd();
    this.io = new Map(); // unknown I/O seen: address -> count
    const bus = { read: (a) => this.read(a), write: (a, v) => this.write(a, v) };
    const byteCycles = Math.round(cfg.clock * 10 / 31250);
    this.cpu = cfg.cpu === '6809'
      ? new M6809Acia(bus, { byteCycles, ...cfg.acia })
      : new HD6303(bus, { byteCycles, ramStart: cfg.ramStart ?? 0x80 });
    this.cfg.setup?.(this);
  }

  static create(model) {
    const cfg = MODELS[model];
    if (!cfg) throw new Error(`no board for ${model}`);
    const roms = cfg.rom.map(([p, base]) => {
      const f = FW(p);
      if (!existsSync(f)) throw new Error(`firmware not found: ${f}`);
      return [readFileSync(f), base];
    });
    return new DXUnit(model, cfg, roms);
  }

  read(a) {
    if (this.banks && a >= 0x8000) return this.banks[this.cfg.bank(this)][a - 0x8000];
    if ((this.romAt[a] || this.ramAt[a]) && !this.cfg.ramOff?.(this, a)) return this.mem[a];
    const v = this.cfg.io(this, a, undefined);
    if (!this.banks2) this.io.set(a, (this.io.get(a) || 0) + 1);
    return v ?? 0;
  }
  write(a, v) {
    if (this.banks && a >= 0x8000) return;
    if (this.ramAt[a] && !this.cfg.ramOff?.(this, a)) { this.mem[a] = v; return; }
    if (this.romAt[a]) return;
    this.cfg.io(this, a, v);
  }

  boot({ cycles = 4_000_000 } = {}) { this.cpu.reset(); this.run(cycles); }
  run(cycles) { const end = this.cpu.cycles + cycles; while (this.cpu.cycles < end) this.cpu.step(); }
  midi(bytes) { this.cpu.midiIn(bytes); }
  /** Run until the MIDI input is consumed and the OS has been quiet (no byte sent) for `quiet` cycles. */
  settle({ quiet = 200_000, max = 200_000_000 } = {}) {
    const end = this.cpu.cycles + max;
    let lastTx = this.cpu.tx.length, since = this.cpu.cycles;
    while (this.cpu.cycles < end) {
      this.cpu.step();
      if (this.cpu.tx.length !== lastTx) { // active sensing (FE) does not count
        const idle = this.cfg.idleTx || [0xfe];
        if (this.cpu.tx.slice(lastTx).some(([, b]) => !idle.includes(b))) since = this.cpu.cycles;
        lastTx = this.cpu.tx.length;
      }
      // quiet counts from the last byte the OS took from its input too (a bulk ends some time after it)
      if (this.cpu.rx.length || (this.cpu.trcsr & 0x80) || this.cfg.busy?.(this)) { since = this.cpu.cycles; continue; }
      if (this.cpu.cycles - since > quiet) return;
    }
    throw new Error(`${this.model}: no settle within ${max} cycles (pc ${this.cpu.pc.toString(16)})`);
  }
  ram(a, n) { return Uint8Array.from({ length: n }, (_, i) => this.cpu.read(a + i)); }
  /** The screen as one line per LCD line (the TX7's 16 characters are addressed as two lines of 8). */
  screen() { const w = this.cfg.lcdWidth ?? 40; return w < 16 ? this.lcd.line(0, w) + this.lcd.line(1, w) : this.lcd.text(w); }
  setRam(a, bytes) { this.mem.set(bytes, a); }
  /** The messages the OS sent since tx position n (a SysEx still open at the end only with open). */
  messages(n = 0, { open = false } = {}) {
    const out = [];
    let cur = null;
    for (const b of this.cpu.sent(n)) {
      if (b >= 0xf8) continue; // real time
      // a SysEx ended by another status byte instead of F7 (the DX9's dumps) is passed on as it is
      if (cur && b >= 0x80 && b !== 0xf7) { if (cur.length > 2) out.push(cur); cur = null; }
      if (b === 0xf0) cur = [b];
      else if (cur) { cur.push(b); if (b === 0xf7) { out.push(cur); cur = null; } }
      else if (b < 0xf8 && b >= 0x80) out.push([b]);
      else if (out.length && out.at(-1)[0] !== 0xf0 && b < 0x80) out.at(-1).push(b);
    }
    if (open && cur && cur.length > 2) out.push(cur); // the DX9 leaves its last SysEx open (no F7)
    return out;
  }
}

export const models = Object.keys(MODELS);
