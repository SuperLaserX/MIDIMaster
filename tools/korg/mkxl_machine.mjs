// The Korg microKORG XL board for its OS 1.04 (microKORGXL_SYS_0104.VSB) on the SH-3 core (tools/korg/sh3.mjs),
// run from reset: the boot block at A0000000 sets up the bus, scans the panel for the start-up key combinations and
// copies the program from flash 0x1000 to SDRAM 0C000000, then the OS runs with its interrupts (TMU0 / TMU1, the
// SCIF that carries MIDI), the LCD, the panel, the DSP host port and the flash (user memory).
//
// Found running it (docs/devices/korg-microkorg-xl.md, "The board in the emulator"):
// - Memory: area 0 flash (2 MB, AMD command set in word mode: AAA / 554, unlock bypass 20 / A0 / 90 00, sector
//   erase 80 / 30), area 3 SDRAM 8 MB at 0C000000 (stack 0C7EA400), on-chip I/O at A4000000 and FFFFFxxx.
// - Interrupts: INTEVT2 at A4000000 read by the handler at VBR + 600 (table 0C035958: 8 bytes per code, SR then
//   handler): 400 TMU0, 420 TMU1, 900-960 the SCIF at A4410000 (ERI / RXI / BRI / TXI), A20 (USB, left off).
// - MIDI: the SCIF at A4410000 (SCSMR 0, SCBRR 4, SCSCR 8, SCFSR 14, SCFCR 18, SCFDR 1C, SCFTDR 20, SCFRDR 24).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SH3, ShError } from './sh3.mjs';
import { loadImage } from './mkxl_fw.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const hex = (v, n = 8) => (v >>> 0).toString(16).padStart(n, '0');
export const FLASH_SIZE = 0x200000;
export const SDRAM_SIZE = 0x800000;
const SCIF = 0xa4410000;
const PADR = 0xa4000120; // port A data: the LCD
// port H data: bit 0 the DSP busy line (0C012F2C), bits 3 / 6 the power state (0C020AFC: table 0C03599C gives 3 =
// AC adapter or good batteries, 1 low, 0 empty; with 0 the OS refuses dumps and writes after its debounce, 500 ticks)
const PHDR = 0xa400012e;
export const PCM_WAVES = 64;
const HPI = 0xb6000000;  // area 5: the host port of the sound DSP (+0 HPIC, +2 HPID, +4-7 HPIA)

/** The DSP host port as the OS uses it (0C0130xx-0C01327x): HPIC at +0 (bit 3 HRDY, bit 1 DSPINT, bit 2 HINT),
 *  HPID at +2 (16-bit data, high byte first, the address moving on by 2 per halfword), HPIA at +4-+7 (big endian).
 *  The DSP itself is not run: its memory keeps what the host writes, and `onHint` answers what the OS waits for. */
export class Hpi {
  constructor() { this.mem = new Map(); this.addr = 0; this.hpic = 0x0008; this.log = []; this.lat = 0; }
  get16(a) { return this.mem.get(a >>> 0) ?? 0; }
  set16(a, v) { this.mem.set(a >>> 0, v & 0xffff); }
  read(o, size) {
    if (o === 0) return size === 1 ? 0 : this.hpic | 0x08;
    if (o === 1) return this.hpic & 0xff | 0x08;
    if (o === 2) {
      if (size === 2) { const v = this.get16(this.addr); this.addr = (this.addr + 2) >>> 0; return v; }
      return this.get16(this.addr) >> 8;
    }
    if (o === 3) { const v = this.get16(this.addr) & 0xff; this.addr = (this.addr + 2) >>> 0; return v; }
    if (o >= 4) return (this.addr >>> ((7 - o) * 8)) & 0xff;
    return 0;
  }
  write(o, v, size) {
    if (o === 0) { this.hpic = v & 0xffff; if ((v & 2) && this.onDspint) this.onDspint(this); return; }
    if (o === 2) {
      if (size === 2) { this.set16(this.addr, v); this.addr = (this.addr + 2) >>> 0; return; }
      this.lat = v & 0xff; return;
    }
    if (o === 3) { this.set16(this.addr, (this.lat << 8) | (v & 0xff)); this.addr = (this.addr + 2) >>> 0; return; }
    if (o >= 4 && o <= 7) {
      if (size === 2) { const sh = (6 - o) * 8; this.addr = ((this.addr & ~(0xffff << sh)) | ((v & 0xffff) << sh)) >>> 0; return; }
      const sh = (7 - o) * 8; this.addr = ((this.addr & ~(0xff << sh)) | ((v & 0xff) << sh)) >>> 0;
    }
  }
}

/** The factory programs and global of Korg's microKORG XL Sound Editor 1.1 (Preset Data/MKXL_FactoryPreset.mkxl_all,
 *  chunks 6140PrgD: 32-byte header + 496 bytes, the program in the first 346; 6140GlbD: the global in the first 100). */
export const PRESET = path.join(ROOT, 're/microkorg-xl/dl/preset/MKXL_FactoryPreset.mkxl_all');
export function factoryPreset(file = PRESET) {
  if (!fs.existsSync(file)) return null;
  const b = fs.readFileSync(file);
  const programs = [];
  let global = null;
  for (let o = 0; o + 32 <= b.length;) {
    const tag = b.toString('latin1', o, o + 8), size = b.readUInt16LE(o + 10), hsize = b.readUInt16LE(o + 8);
    if (tag === '6140PrgD') programs.push(Uint8Array.from(b.subarray(o + hsize, o + hsize + 346)));
    if (tag === '6140GlbD') global = Uint8Array.from(b.subarray(o + hsize, o + hsize + 100));
    o += tag === '6140AllD' || tag === '6140PrgS' ? hsize : hsize + size;
  }
  return programs.length === 128 && global ? { programs, global } : null;
}
// The user region (flash 0xA0000-0xCFFFF, region 1 of the table at 0C0010B8): a header "KORGX6140USR" with offsets
// (+14h preload programs, +18h preload global, +1Ch the user block, +20h / +24h / +2Ch other data, FFFFFFFFh = none)
// and the user block (64 KB, the OS keeps a copy at 0C0D8AAC and writes it back whole on a store): 55 AA, the 128
// programs at +10h + n x 180h (346 bytes each), the global at +D000h (100 bytes).
export const USER = 0xa0000, USER_BLOCK = 0xb0000, SLOT = 0x180, GLOBAL_AT = 0xd000;
export function userRegion({ programs, global }) {
  const r = new Uint8Array(0x30000).fill(0xff);
  r.set(Buffer.from('KORGX6140USR', 'latin1'), 0);
  const w32 = (o, v) => { r[o] = v >>> 24; r[o + 1] = v >>> 16; r[o + 2] = v >>> 8; r[o + 3] = v; };
  w32(0x1c, USER_BLOCK - USER);
  w32(0x20, 0);
  const u = USER_BLOCK - USER;
  r[u] = 0x55; r[u + 1] = 0xaa;
  programs.forEach((p, n) => r.set(p.subarray(0, 346), u + 0x10 + n * SLOT));
  r.set(global.subarray(0, 100), u + GLOBAL_AT);
  return r;
}

export class XlBoard {
  constructor({ img = loadImage(), trace = false, user = null } = {}) {
    this.img = img;
    this.flash = new Uint8Array(FLASH_SIZE).fill(0xff);
    this.flash.set(img.flash);
    const data = user || factoryPreset();
    if (data) this.flash.set(userRegion(data), USER);
    this.ram = new Uint8Array(SDRAM_SIZE);
    this.reg = new Map(); // on-chip and unknown device registers: last value written
    this.unknown = new Map(); // address -> count of accesses with no model
    this.trace = trace;
    this.cycles = 0;
    this.midiIn = []; // bytes waiting for the SCIF receiver
    this.midiOut = []; // bytes the SCIF sent
    this.pending = new Map(); // INTEVT code -> level of interrupts asserted
    // flash command state (word mode)
    this.fl = { step: 0, bypass: false, writes: [], erases: [] };
    // TMU: 3 channels
    this.tmu = [0, 1, 2].map(() => ({ tcor: 0xffffffff, tcnt: 0xffffffff, tcr: 0, acc: 0 }));
    this.tstr = 0;
    const self = this;
    this.bus = {
      r8: (a) => self.read(a, 1),
      r16: (a) => self.read(a, 2),
      r32: (a) => self.read(a, 4),
      w8: (a, v) => self.write(a, v, 1),
      w16: (a, v) => self.write(a, v, 2),
      w32: (a, v) => self.write(a, v, 4),
    };
    this.cpu = new SH3(this.bus);
    this.breaks = new Map(); // pc -> fn(board)
    this.lcd = new Hd44780();
    this.hpi = new Hpi();
    // OS functions that return at once with r0 = value: 0C05065C loads the PCM wave data from flash 0xD0000 ("KORG
    // X6140PCM": multisample names and tables, sample data to the DSP), which the system update does not hold
    // 0C004CC0 is a delay loop (r0 x 10 x 10 instructions) for the LCD and HPI timing, which the models here need not
    this.stubs = new Map([[0x0c05065c, 1], [0x0c004cc0, 0]]);
    // the loader also sets the number of PCM/DWGS waves (0C0CF698), which bounds the wave select (range type 28,
    // 0C050CD8): 64, the Owner's Manual list (the names stay empty: they are the ROM's)
    this.breaks.set(0x0c05065c, (b) => { b.write(0x0c0cf698, PCM_WAVES, 4); });
  }
  /** The whole machine state, to start each check from the same point. */
  snapshot() {
    const c = this.cpu;
    return {
      ram: this.ram.slice(), flash: this.flash.slice(), reg: new Map(this.reg), cycles: this.cycles, intevt: this.intevt,
      cpu: { r: c.r.slice(), bank: c.bank.slice(), sr: c.sr, gbr: c.gbr, vbr: c.vbr, ssr: c.ssr, spc: c.spc, mach: c.mach, macl: c.macl, pr: c.pr, pc: c.pc, dsp: { ...c.dsp }, sleeping: c.sleeping },
      tmu: this.tmu.map((t) => ({ ...t })), tstr: this.tstr, scif: this.scif && { ...this.scif, rx: [...this.scif.rx] },
      fl: { step: 0, bypass: false, writes: [], erases: [] },
      lcd: { ddram: this.lcd.ddram.slice(), cgram: this.lcd.cgram.slice(), ac: this.lcd.ac, cg: this.lcd.cg, four: this.lcd.four, hi: this.lcd.hi, rphase: this.lcd.rphase, inc: this.lcd.inc, on: this.lcd.on },
      hpi: { mem: new Map(this.hpi.mem), addr: this.hpi.addr, hpic: this.hpi.hpic, lat: this.hpi.lat },
    };
  }
  restore(st) {
    this.ram.set(st.ram); this.flash.set(st.flash); this.reg = new Map(st.reg); this.cycles = st.cycles; this.intevt = st.intevt;
    const c = this.cpu;
    c.r.set(st.cpu.r); c.bank.set(st.cpu.bank);
    Object.assign(c, { sr: st.cpu.sr, gbr: st.cpu.gbr, vbr: st.cpu.vbr, ssr: st.cpu.ssr, spc: st.cpu.spc, mach: st.cpu.mach, macl: st.cpu.macl, pr: st.cpu.pr, pc: st.cpu.pc, dsp: { ...st.cpu.dsp }, sleeping: st.cpu.sleeping });
    this.tmu = st.tmu.map((t) => ({ ...t })); this.tstr = st.tstr; this.scif = st.scif && { ...st.scif, rx: [...st.scif.rx] };
    this.fl = { step: 0, bypass: false, writes: [], erases: [] };
    Object.assign(this.lcd, { ...st.lcd, ddram: st.lcd.ddram.slice(), cgram: st.lcd.cgram.slice() });
    Object.assign(this.hpi, { ...st.hpi, mem: new Map(st.hpi.mem) });
    this.midiIn = []; this.midiOut = [];
  }
  /** The LCD as two lines of text (custom characters as {n}). */
  display() { return this.lcd.lines().map((l) => l.map((c) => (c >= 32 && c < 127 ? String.fromCharCode(c) : `{${c}}`)).join('')); }

  // ---------------------------------------------------------------- bus
  read(a, size) {
    a >>>= 0;
    const top = a >>> 29;
    if (top < 7) { // P0-P3 (and U0): physical address
      const p = a & 0x1fffffff;
      if (p >= 0x0c000000 && p < 0x0c000000 + SDRAM_SIZE) return rd(this.ram, p - 0x0c000000, size);
      if (p < FLASH_SIZE) return this.flashRead(p, size);
    }
    return this.ioRead(a, size);
  }
  write(a, v, size) {
    a >>>= 0;
    const top = a >>> 29;
    if (top < 7) {
      const p = a & 0x1fffffff;
      if (p >= 0x0c000000 && p < 0x0c000000 + SDRAM_SIZE) { if (this.onRam) this.onRam(p, v, size); wr(this.ram, p - 0x0c000000, v, size); return; }
      if (p < FLASH_SIZE) { this.flashWrite(p, v, size); return; }
    }
    this.ioWrite(a, v, size);
  }

  // ---------------------------------------------------------------- flash (AMD command set, word mode)
  flashRead(p, size) {
    if (this.fl.status) { // a program / erase in progress reads status: report done at once (DQ7 = data)
      this.fl.status = false;
    }
    return rd(this.flash, p, size);
  }
  flashWrite(p, v, size) {
    const f = this.fl;
    const w = v & 0xffff;
    const cmdA = p & 0xfff;
    if (f.program) { // the word after A0
      f.program = false;
      const old = (this.flash[p] << 8) | this.flash[p + 1];
      const nv = old & w;
      this.flash[p] = nv >> 8; this.flash[p + 1] = nv & 0xff;
      f.writes.push(p);
      if (this.onFlash) this.onFlash('write', p, w);
      return;
    }
    if (f.bypass) {
      if ((w & 0xff) === 0xa0) { f.program = true; return; }
      if ((w & 0xff) === 0x90) { f.exitBypass = true; return; }
      if (f.exitBypass && (w & 0xff) === 0x00) { f.bypass = false; f.exitBypass = false; return; }
      return;
    }
    if ((w & 0xff) === 0xf0) { f.step = 0; return; }
    if (f.step === 0 && cmdA === 0xaaa && (w & 0xff) === 0xaa) { f.step = 1; return; }
    if (f.step === 1 && cmdA === 0x554 && (w & 0xff) === 0x55) { f.step = 2; return; }
    if (f.step === 2 && cmdA === 0xaaa) {
      const c = w & 0xff;
      f.step = 0;
      if (c === 0xa0) { f.program = true; return; }
      if (c === 0x20) { f.bypass = true; return; }
      if (c === 0x80) { f.step = 3; return; }
      if (c === 0x90 || c === 0x98) { f.step = 0; return; }
      return;
    }
    if (f.step === 3 && cmdA === 0xaaa && (w & 0xff) === 0xaa) { f.step = 4; return; }
    if (f.step === 4 && cmdA === 0x554 && (w & 0xff) === 0x55) { f.step = 5; return; }
    if (f.step === 5) {
      f.step = 0;
      if ((w & 0xff) === 0x30) { const [s, e] = sectorOf(p); this.flash.fill(0xff, s, e); f.erases.push(s); if (this.onFlash) this.onFlash('erase', s, e - s); return; }
      if ((w & 0xff) === 0x10) { this.flash.fill(0xff); f.erases.push(-1); return; }
    }
    f.step = 0;
    this.note('flash write', p, w);
  }

  // ---------------------------------------------------------------- on-chip I/O
  note(what, a, v) {
    const k = `${what} ${hex(a)}`;
    this.unknown.set(k, (this.unknown.get(k) || 0) + 1);
    if (this.trace) console.log(`${what} ${hex(a)} ${v === undefined ? '' : hex(v)} pc ${hex(this.cpu.pc)}`);
  }
  ioRead(a, size) {
    switch (a) {
      case 0xa4000000: return this.intevt ?? 0; // INTEVT2
      case 0xfffffe92: return this.tstr;
      case 0xfffffe98: return this.tmu[0].tcnt;
      case 0xfffffea4: return this.tmu[1].tcnt;
      case 0xfffffeb0: return this.tmu[2].tcnt;
      case 0xfffffe9c: return this.tmu[0].tcr;
      case 0xfffffea8: return this.tmu[1].tcr;
      case 0xfffffeb4: return this.tmu[2].tcr;
    }
    if (a >= SCIF && a < SCIF + 0x28) return this.scifRead(a - SCIF, size);
    if (a >= HPI && a < HPI + 8) return this.hpi.read(a - HPI, size);
    if (a === PHDR) return ((this.reg.get(PHDR) ?? 0) & ~0x49) | 0x08; // power: the AC adapter (bit 3); the DSP not busy (bit 0)
    if (a === PADR) { // the LCD bus: data lines while E and R/W are high
      const v = this.reg.get(PADR) ?? 0;
      return (v & 0x60) === 0x60 ? (v & 0xf0) | this.lcd.peek(v & 0x10) : v;
    }
    if (this.ioHook) { const r = this.ioHook(a, size); if (r !== undefined) return r; }
    if (!this.reg.has(a)) this.note('read', a);
    return this.reg.get(a) ?? 0;
  }
  ioWrite(a, v, size) {
    switch (a) {
      case 0xfffffe92: this.tstr = v & 7; return;
      case 0xfffffe94: this.tmu[0].tcor = v >>> 0; return;
      case 0xfffffe98: this.tmu[0].tcnt = v >>> 0; return;
      case 0xfffffe9c: this.tmu[0].tcr = v & 0xffff; return;
      case 0xfffffea0: this.tmu[1].tcor = v >>> 0; return;
      case 0xfffffea4: this.tmu[1].tcnt = v >>> 0; return;
      case 0xfffffea8: this.tmu[1].tcr = v & 0xffff; return;
      case 0xfffffeac: this.tmu[2].tcor = v >>> 0; return;
      case 0xfffffeb0: this.tmu[2].tcnt = v >>> 0; return;
      case 0xfffffeb4: this.tmu[2].tcr = v & 0xffff; return;
    }
    if (a >= SCIF && a < SCIF + 0x28) { this.scifWrite(a - SCIF, v, size); return; }
    if (a >= HPI && a < HPI + 8) { this.hpi.write(a - HPI, v, size); return; }
    if (a === PADR) {
      const old = this.reg.get(PADR) ?? 0;
      this.reg.set(PADR, v & 0xff);
      if ((old & 0x40) && !(v & 0x40)) { if (old & 0x20) this.lcd.readDone(old & 0x10); else this.lcd.nibble(old & 0x10, old & 15); }
      return;
    }
    if (this.ioWriteHook && this.ioWriteHook(a, v, size)) return;
    if (!this.reg.has(a)) this.note('write', a, v);
    this.reg.set(a, v);
  }

  // ---------------------------------------------------------------- SCIF (MIDI)
  scifRead(o, size) {
    const s = this.scif ??= { smr: 0, brr: 0xff, scr: 0, fsr: 0x60, fcr: 0, rx: [] };
    switch (o) {
      case 0x00: return s.smr;
      case 0x04: return s.brr;
      case 0x08: return s.scr;
      case 0x14: { // SCFSR: TEND bit 6, TDFE bit 5, BRK 4, RDF bit 1, DR bit 0
        this.fill();
        let v = s.fsr & ~0x03;
        if (s.rx.length) v |= 0x02;
        return v;
      }
      case 0x18: return s.fcr;
      case 0x1c: this.fill(); return s.rx.length; // SCFDR: receive count (0-64) in the low byte, transmit count 0 (sent at once)
      case 0x24: { const b = s.rx.shift(); this.fill(); return b ?? 0; }
    }
    return 0;
  }
  /** The receive FIFO (64 bytes) takes what waits in midiIn. */
  fill() { const s = this.scif; while (s && s.rx.length < 64 && this.midiIn.length) s.rx.push(this.midiIn.shift()); }
  scifWrite(o, v, size) {
    const s = this.scif ??= { smr: 0, brr: 0xff, scr: 0, fsr: 0x60, fcr: 0, rx: [] };
    switch (o) {
      case 0x00: s.smr = v; return;
      case 0x04: s.brr = v; return;
      case 0x08: s.scr = v; return;
      case 0x14: s.fsr = (s.fsr & v) | 0x60; return; // flags cleared by writing 0; TDFE / TEND stay set (the transmitter is always empty)
      case 0x18: s.fcr = v; if (v & 2) s.rx.length = 0; return;
      case 0x20: this.midiOut.push(v & 0xff); if (this.onMidiOut) this.onMidiOut(v & 0xff); return;
    }
  }

  // ---------------------------------------------------------------- interrupts and timers
  /** IPR level of an INTEVT code (IPRA FFFFFEE2, IPRE A400001A, IPRF A4080000). */
  level(code) {
    const r = (a) => this.reg.get(a) ?? 0;
    if (code === 0x400) return (r(0xfffffee2) >> 12) & 15;
    if (code === 0x420) return (r(0xfffffee2) >> 8) & 15;
    if (code === 0x440) return (r(0xfffffee2) >> 4) & 15;
    if (code >= 0x900 && code <= 0x960) return (r(0xa400001a) >> 4) & 15;
    if (code >= 0xa20 && code <= 0xa40) return (r(0xa4080000) >> 4) & 15;
    return 0;
  }
  /** The highest interrupt that is requested and enabled. */
  requests() {
    let best = null;
    for (let ch = 0; ch < 3; ch++) {
      const t = this.tmu[ch];
      if ((t.tcr & 0x120) === 0x120) { const code = 0x400 + ch * 0x20, l = this.level(code); if (!best || l > best[1]) best = [code, l]; }
    }
    const s = this.scif;
    if (s) {
      const l = this.level(0x920);
      this.fill();
      if ((s.scr & 0x40) && s.rx.length) { if (!best || l > best[1]) best = [0x920, l]; } // RIE and data
      if ((s.scr & 0x80) && (s.fsr & 0x20)) { if (!best || l > best[1]) best = [0x960, l]; } // TIE and TDFE
    }
    return best;
  }
  tick(n) {
    // TMU: the count runs at P/4, 16, 64, 256 (TPSC); the CPU clock is taken as 4 x P
    for (let ch = 0; ch < 3; ch++) {
      if (!(this.tstr & (1 << ch))) continue;
      const t = this.tmu[ch];
      const div = [16, 64, 256, 1024][t.tcr & 3] ?? 16;
      t.acc += n;
      while (t.acc >= div) {
        t.acc -= div;
        if (t.tcnt === 0) { t.tcnt = t.tcor; t.tcr |= 0x100; } else t.tcnt = (t.tcnt - 1) >>> 0;
      }
    }
  }

  // ---------------------------------------------------------------- running
  reset() { this.cpu.reset(); }
  run(n, until = null) {
    const cpu = this.cpu;
    const end = this.cycles + n;
    while (this.cycles < end) {
      // interrupts are checked every 64 instructions
      const req = this.requests();
      if (req && req[1] > 0) {
        this.intevt = req[0];
        if (cpu.interrupt(req[0], req[1])) { /* taken */ }
      }
      if (cpu.sleeping) { this.cycles += 64; this.tick(64); if (until && until(this)) return true; continue; }
      for (let k = 0; k < 64; k++) {
        const pc = cpu.pc >>> 0;
        const b = this.breaks.get(pc);
        if (b && b(this) === 'skip') continue;
        const st = this.stubs.get(pc);
        if (st !== undefined) { cpu.r[0] = st; cpu.pc = cpu.pr >>> 0; continue; }
        cpu.step();
        if (cpu.sleeping) break;
      }
      this.cycles += 64;
      this.tick(64);
      if (until && until(this)) return true;
    }
    return false;
  }
}

/** The 8 x 2 character LCD: an HD44780-type controller in 4-bit mode on port A (PADR A4000120 bits 0-3 D4-D7, bit 4
 *  RS, bit 5 R/W, bit 6 E; the OS driver at 0C0031D8-0C0036D8). */
export class Hd44780 {
  constructor() {
    this.ddram = new Uint8Array(0x80).fill(0x20);
    this.cgram = new Uint8Array(0x40);
    this.ac = 0; this.cg = false; this.four = false; this.hi = null; this.rphase = 0;
    this.inc = 1; this.on = false; this.log = [];
  }
  /** One E pulse that writes: rs 0 command / 1 data, the 4 data lines. */
  nibble(rs, n) {
    if (!this.four) { this.byte(rs, n << 4); return; }
    if (this.hi === null) { this.hi = n; return; }
    const b = (this.hi << 4) | n; this.hi = null;
    this.byte(rs, b);
  }
  byte(rs, b) {
    if (rs) {
      if (this.cg) this.cgram[this.ac & 0x3f] = b; else this.ddram[this.ac & 0x7f] = b;
      this.ac = (this.ac + this.inc) & 0x7f;
      return;
    }
    if (b & 0x80) { this.ac = b & 0x7f; this.cg = false; return; }
    if (b & 0x40) { this.ac = b & 0x3f; this.cg = true; return; }
    if (b & 0x20) { if (!(b & 0x10)) { this.four = true; this.hi = null; } else { this.four = false; } return; }
    if (b & 0x10) return; // cursor / display shift (not used for the text)
    if (b & 0x08) { this.on = !!(b & 4); return; }
    if (b & 0x04) { this.inc = (b & 2) ? 1 : -1; return; }
    if (b & 0x02) { this.ac = 0; this.cg = false; return; }
    if (b & 0x01) { this.ddram.fill(0x20); this.ac = 0; this.cg = false; this.inc = 1; }
  }
  /** The 4 data lines during an E pulse that reads (rs 0: busy flag 0 and AC; 1: data). */
  peek(rs) {
    const b = rs ? (this.cg ? this.cgram[this.ac & 0x3f] : this.ddram[this.ac & 0x7f]) : (this.ac & 0x7f);
    return this.four ? (this.rphase === 0 ? b >> 4 : b & 15) : b >> 4;
  }
  /** End of a reading E pulse. */
  readDone(rs) {
    if (!this.four) return;
    this.rphase ^= 1;
    if (this.rphase === 0 && rs) this.ac = (this.ac + this.inc) & 0x7f;
  }
  /** The two lines as character codes. */
  lines() { return [Array.from(this.ddram.subarray(0, 8)), Array.from(this.ddram.subarray(0x40, 0x48))]; }
}

function rd(b, o, size) {
  if (size === 1) return b[o];
  if (size === 2) return (b[o] << 8) | b[o + 1];
  return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) | 0;
}
function wr(b, o, v, size) {
  if (size === 1) { b[o] = v; return; }
  if (size === 2) { b[o] = v >> 8; b[o + 1] = v; return; }
  b[o] = v >>> 24; b[o + 1] = v >>> 16; b[o + 2] = v >>> 8; b[o + 3] = v;
}
/** Sector of a flash address: the OS map (0C000000): four boot sectors from the table at 0C001040, then 64 KB. */
function sectorOf(p) {
  if (p < 0x10000) { const b = [0, 0x4000, 0x6000, 0x8000, 0x10000]; for (let i = 0; i < 4; i++) if (p < b[i + 1]) return [b[i], b[i + 1]]; }
  const s = p & ~0xffff; return [s, s + 0x10000];
}

// ---------------------------------------------------------------- the OS as a unit
/** Where the OS keeps things (RAM): the edit buffer and global pointers, the user block copy (programs at +10h +
 *  n x 180h, global at +D000h), the current program number, the 16 characters the display shows. */
export const RAM = { editPtr: 0x0c071360, globalPtr: 0x0c071358, image: 0x0c0d8aac, current: 0x0c0f8aac, shown: 0x0c0bb7cc };
const REALTIME = (x) => x >= 0xf8;
let bootSnap = null;

/** The microKORG XL OS booted on the board, taking MIDI messages and answering them (send()). */
export class XlOs {
  constructor({ user = null, protect = false } = {}) {
    this.b = new XlBoard({ user: user || withProtect(factoryPreset() || initUser(), protect) });
    if (!user && !protect && bootSnap) this.b.restore(bootSnap);
    else { this.boot(); if (!user && !protect) bootSnap = this.b.snapshot(); }
  }
  /** Reset and run until the display shows the program (about 25 x 10^6 instructions), then a little more. */
  boot() {
    const b = this.b;
    b.reset();
    b.run(200e6, () => b.read(RAM.shown + 8, 1) > 0x20);
    b.run(5e6);
  }
  u8(a) { return this.b.read(a, 1); }
  u32(a) { return this.b.read(a, 4) >>> 0; }
  bytes(a, n) { return Uint8Array.from({ length: n }, (_, i) => this.b.read(a + i, 1)); }
  get channel() { return this.global()[4] & 15; }
  sx(...x) { return [0xf0, 0x42, 0x30 | this.channel, 0x7e, ...x, 0xf7]; }
  /**
   * Send one message and run until its answer: `want` a function code or a list of them (by default the answers
   * the message gets: a request its dump or 24, a dump 23 / 24 / 26, a write 21 / 22, an inquiry its reply); with
   * none, until the OS has taken the message and `quiet` instructions passed with no output.
   */
  send(bytes, { want = null, quiet = 2e6, max = 300e6, drain = false } = {}) {
    const b = this.b;
    const m = Array.from(bytes);
    const f = m[0] === 0xf0 && m[1] === 0x42 && m[3] === 0x7e ? m[4] : -1;
    const wants = want !== null ? [].concat(want) : ({ 0x40: [0x23, 0x24, 0x26], 0x4c: [0x23, 0x24, 0x26], 0x51: [0x23, 0x24, 0x26],
      0x11: [0x21, 0x22, 0x24, 0x26], 0x10: [0x40, 0x24], 0x1c: [0x4c, 0x24], 0x0e: [0x51, 0x24] })[f] ?? null;
    const inquiry = m[1] === 0x7e && m[3] === 0x06;
    b.midiOut.length = 0;
    b.midiIn.push(...m);
    const c0 = b.cycles;
    const replies = [];
    let cur = null, lastOut = c0, other = [];
    while (b.cycles - c0 < max) {
      b.run(50000);
      if (b.midiOut.length) {
        for (const x of b.midiOut) {
          if (REALTIME(x)) continue;
          lastOut = b.cycles;
          if (x === 0xf0) cur = [x];
          else if (cur) { cur.push(x); if (x === 0xf7) { replies.push(cur); cur = null; } }
          else other.push(x);
        }
        b.midiOut.length = 0;
      }
      const taken = !b.midiIn.length && !(b.scif?.rx.length);
      if (inquiry && replies.length) break;
      if (wants ? replies.some((r) => r[1] === 0x42 && wants.includes(r[4])) : taken && b.cycles - lastOut > quiet && b.cycles - c0 > quiet) break;
    }
    // drain: also wait until the sound engine queues are empty (0C0BAEDC / 0C0BAEE2: what the parameter setters post
    // for the DSP), as when the next message comes after the editor's gap; a burst faster than the DSP takes them can
    // fill them (0733h entries), and the OS then loads both effects again with their defaults (FUN_0c04a66e)
    if (drain) b.run(40e6, () => this.queued() === 0);
    return { replies, other, cycles: b.cycles - c0 };
  }
  /** Entries waiting in the two sound engine queues. */
  queued() { return this.b.read(0x0c0baedc, 2) + this.b.read(0x0c0baee2, 2); }
  ask(f, want, ...args) {
    const r = this.send(this.sx(f, ...args), { want }).replies.find((x) => x[4] === want);
    return r ? unpack7(r.slice(want === 0x4c ? 7 : 5, -1)) : null;
  }
  /** The edit buffer as the OS sends it (10 -> 40). */
  program() { return this.ask(0x10, 0x40)?.slice(0, 346) ?? null; }
  /** Program n as the OS sends it (1C -> 4C). */
  programAt(n) { return this.ask(0x1c, 0x4c, n & 0x7f, 0)?.slice(0, 346) ?? null; }
  globalDump() { return this.ask(0x0e, 0x51)?.slice(0, 100) ?? null; }
  /** The edit buffer, global, user image and flash as the OS keeps them. */
  edit() { return this.bytes(this.u32(RAM.editPtr), 346); }
  global() { return this.bytes(this.u32(RAM.globalPtr), 100); }
  image(n) { return this.bytes(RAM.image + 0x10 + n * SLOT, 346); }
  flashProgram(n) { return this.b.flash.slice(USER_BLOCK + 0x10 + n * SLOT, USER_BLOCK + 0x10 + n * SLOT + 346); }
  flashGlobal() { return this.b.flash.slice(USER_BLOCK + GLOBAL_AT, USER_BLOCK + GLOBAL_AT + 100); }
  current() { return this.u32(RAM.current); }
  /** The 16 characters of the display (two lines of 8) as the OS put them: bit 7 = the dot after a character. */
  shown() { return this.bytes(RAM.shown, 16); }
  text() { return [...this.shown()].map((c) => (c & 0x7f) >= 32 && (c & 0x7f) < 127 ? String.fromCharCode(c & 0x7f) + (c & 0x80 ? '.' : '') : `{${c.toString(16)}}`).join(''); }
  snapshot() { return this.b.snapshot(); }
  restore(s) { this.b.restore(s); }
  /**
   * What the LCD shows, read back from the LCD controller's CGRAM: the display is a custom glass whose segments are
   * the CGRAM pixels of the 8 characters on line 1 (DDRAM 08h-0Fh). The OS draws each of the 16 character cells with
   * its 16-segment font (0C00749C: a mask per character code; blank for space, '.' and control codes) through the
   * segment table (0C00759C: 16 CGRAM bit numbers per cell) and lights the dot after a cell (0C00779C) for a
   * character with bit 7, '.' or '!' (0C0037C4). Each cell is read back as the character whose glyph it shows.
   */
  lcdText() { return this.lcdCells().join(''); }
  /** The 16 cells of the LCD (line 1, then line 2): each a character, '.' after it when its dot is lit. */
  lcdCells() {
    const b = this.b;
    if (!this.font) {
      const u16 = (a) => b.read(a, 2), s16 = (a) => (b.read(a, 2) << 16) >> 16;
      const font = Array.from({ length: 128 }, (_, c) => u16(0x0c00749c + 2 * c));
      this.font = { rev: new Map([[0, 32]]), seg: Array.from({ length: 16 }, (_, p) => Array.from({ length: 16 }, (_, k) => s16(0x0c00759c + p * 32 + k * 2))), dot: Array.from({ length: 16 }, (_, p) => s16(0x0c00779c + p * 2)) };
      for (let c = 127; c > 0; c--) if (font[c] && (!this.font.rev.has(font[c]) || (c >= 32 && c < 127))) this.font.rev.set(font[c], c);
    }
    const { rev, seg, dot } = this.font;
    const bit = (i) => (b.lcd.cgram[i >> 3] >> (i & 7)) & 1;
    return Array.from({ length: 16 }, (_, p) => {
      let m = 0; seg[p].forEach((ix, k) => { if (ix >= 0 && bit(ix)) m |= 1 << k; });
      const c = rev.get(m);
      return (c === undefined ? `{?${m.toString(16)}}` : String.fromCharCode(c)) + (bit(dot[p]) ? '.' : '');
    });
  }
  /** Put up to 8 characters (a '.' after one lights its dot) into line 2 as a formatter does (the pending buffer
   *  0C0BB79C + 8) and run until the OS has drawn them. */
  showLine2(text) {
    const chars = [];
    for (const ch of text) { if (ch === '.' && chars.length && !(chars[chars.length - 1] & 0x80)) chars[chars.length - 1] |= 0x80; else chars.push(ch.charCodeAt(0)); }
    while (chars.length < 8) chars.push(0x20);
    chars.slice(0, 8).forEach((c, i) => this.b.write(0x0c0bb79c + 8 + i, c, 1));
    this.b.run(4e6, () => chars.slice(0, 8).every((c, i) => this.b.read(RAM.shown + 8 + i, 1) === c) && this.b.read(0x0c0bb79c + 15, 1) === 0);
    this.b.run(400e3);
  }
}
/** Without the Sound Editor's preset file: 128 copies of the INIT program of the OS (named by slot; the voice mode
 *  n mod 4, the vocoder on in every 8th from 5, OSC1 PCM/DWGS from 6, the arpeggiator on from 7) and its factory
 *  global (both in the image: 0C06F893, 0C06F9ED). */
export function initUser() {
  const flash = loadImage().flash;
  const init = flash.subarray(0x70893, 0x70893 + 346);
  const programs = Array.from({ length: 128 }, (_, n) => {
    const d = Uint8Array.from(init);
    d.set(Buffer.from(`INIT${String(n).padStart(3, '0')} `, 'latin1'), 0);
    d[8] = (d[8] & 0x3f) | ((n % 4) << 6);
    if (n % 8 === 5) d[208] |= 0x80;
    if (n % 8 === 6) d[32] = (d[32] & 0xf0) | 6;
    if (n % 8 === 7) d[336] |= 0x80;
    return d;
  });
  return { programs, global: Uint8Array.from(flash.subarray(0x709ed, 0x709ed + 100)) };
}
/** The global with Memory Protect (byte 2 bit 7) on or off. */
export function withProtect(data, on) {
  if (!data) return data;
  const global = Uint8Array.from(data.global);
  global[2] = on ? global[2] | 0x80 : global[2] & 0x7f;
  return { ...data, global };
}
/** Korg 7-bit data: each 7 bytes after a byte holding their top bits. */
export function unpack7(m) {
  const out = [];
  for (let i = 0; i < m.length; i += 8) {
    const hi = m[i];
    for (let k = 0; k < 7 && i + 1 + k < m.length; k++) out.push(m[i + 1 + k] | (((hi >> k) & 1) << 7));
  }
  return Uint8Array.from(out);
}

const isMain = process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('tools/korg/mkxl_machine.mjs');
if (isMain) {
  const b = new XlBoard({ trace: process.argv.includes('--trace') });
  b.reset();
  const n = +(process.argv[2] || 2e6);
  try { b.run(n); } catch (e) { console.log('stopped:', e.message); }
  console.log('pc', hex(b.cpu.pc), 'cycles', b.cycles, 'display', JSON.stringify(String.fromCharCode(...Array.from({ length: 16 }, (_, i) => b.read(RAM.shown + i, 1) & 0x7f))));
  console.log([...b.unknown.entries()].map(([k, v]) => `${k} x${v}`).join('\n'));
}
