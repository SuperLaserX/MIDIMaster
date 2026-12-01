// The ART Multiverb Alpha 2 / Alpha 2 SE board around the Z80 (z80.mjs), as the firmware addresses it (survey in
// docs/devices/art-multiverb-alpha2.md "Emulator check"):
//
//   0000-9FFF  the EPROM image's first 40 KB
//   A000-BFFF  an 8 KB page of the image chosen by OUT (28h): page p = image p x 2000h (FFh past the image)
//   C000-DFFF  battery-backed RAM (stack below C096, MIDI rings DE00 in / DF00 out)
//   E000-FFFF  the DSP's parameter memory (written by the effect code, read back; F0xx status words)
//   60h-63h    a 6850-style ACIA for MIDI: OUT 60h control (17h master reset, 95h 8N1 /16 with the receive interrupt,
//              B5h with the transmit interrupt too), OUT 61h transmit data, IN 62h status (bit 0 receive full, 1
//              transmit empty, 5 overrun, 7 IRQ), IN 63h receive data; 31250 baud
//   1Ch        IN clears the timer interrupt (the other INT source; RST 38 goes to the handler, which reads the ACIA
//              status first and jumps to the timer part when its IRQ bit is clear)
//   70h-72h    the LCD (HD44780): OUT 70h command, OUT 71h data, IN 72h busy flag (bit 7)
//   10h / 14h  panel keys and the data wheel (read by the timer interrupt)
//
// The CPU clock and the timer rate are not printed anywhere we have; they are taken from the code: the timer counts
// the sampler length in ticks and divides by 12 for its 10 ms display units (1200 Hz), and the LCD start-up delays
// (4B2B: 1127 T a unit for 100 us) allow up to 11.27 MHz. The board runs a 6 MHz Z80 (one MIDI byte = 1920 T);
// the timing checks also run at a slower clock (opts.mhz).
import { Z80 } from './z80.mjs';
import { TextLcd } from '../../alesis/emu/board.mjs';

// ports written that need no model: 00-03 the serial lines of the analog / DSP control chips (0 clock, 2 data, 1 and 3
// selects), 04-06 and 24 / 27 / 85 / FD control latches, 40-47 the DSP's control registers and the LED / column latch
const OUTPUTS = new Set([0x00, 0x01, 0x02, 0x04, 0x05, 0x06, 0x24, 0x27, 0x40, 0x41, 0x42, 0x43, 0x44, 0x45, 0x46, 0x47, 0x85, 0xfd]);
const RDRF = 0x01, TDRE = 0x02, OVRN = 0x20, IRQ = 0x80;

export class AlphaBoard {
  /**
   * image: the EPROM (Uint8Array); model: the addresses emu.mjs layout() finds in the image (MIDI rings, the MIDI INPUT
   * ERROR flag, the DSP test program); opts.mhz: the CPU clock.
   */
  constructor(image, model = {}, { mhz = 6 } = {}) {
    this.image = image;
    this.model = model;
    this.mhz = mhz;
    this.byteT = Math.round(320 * mhz); // one MIDI byte (10 bits at 31250 baud)
    this.tickT = Math.round(mhz * 1e6 / 1200); // the 1200 Hz timer
    this.ram = new Uint8Array(0x4000); // C000-FFFF (C000-DFFF battery RAM, E000-FFFF the DSP's memory)
    this.bank = 0;
    this.lcd = new TextLcd(128);
    this.ports = new Uint8Array(256); // last value written to each port
    this.unknown = new Map();
    this.hooks = new Map();
    // ACIA
    this.cr = 0x03; this.sr = TDRE; this.rdr = 0; this.tdr = -1; this.shift = -1; this.shiftEnd = 0;
    this.rxQueue = []; this.rxNext = 0; this.tx = [];
    this.rxLost = 0; // bytes lost to overrun
    this.errorAt = model.midiError ?? -1; this.midiErrors = 0;
    this.ringIn = model.rxIn ?? -1; this.ringMax = 0; // the most bytes the 256-byte receive ring held
    // timer
    this.timer = false; this.nextTick = this.tickT;
    this.apStart = -1e9; this.ports3 = 0; this.apTest = false;
    this.inputs = { 0x14: 0xff, 0x00: 0xff, 0x02: 0xff };
    // the panel: 16 keys in 8 columns (OUT 47h drives one column low, 7Fh first) x 2 rows (IN 10h bits 0-1, low =
    // pressed); the data wheel's two phases on IN 10h bits 2-3
    this.keys = new Set(); this.wheel = 0x0c;
    const self = this;
    this.cpu = new Z80({
      read: (a) => (a < 0xa000 ? image[a] : a < 0xc000 ? self.paged(a) : a === 0xf04e ? self.apFlag() : self.ram[a - 0xc000]),
      write: (a, v) => {
        if (a < 0xc000) { self.note('w', a); return; }
        self.ram[a - 0xc000] = v;
        if (a === self.errorAt && v) self.midiErrors++; // MIDI INPUT ERROR (the main loop shows it and clears the flag)
        else if (a === self.ringIn) { const fill = (v - self.ram[self.ringIn - 0xc000 + 1]) & 0xff; if (fill > self.ringMax) self.ringMax = fill; } // the receive ring's fill
      },
      input: (p) => self.input(p & 0xff),
      output: (p, v) => self.output(p & 0xff, v),
      irq: () => self.timer || !!(self.status() & IRQ),
    });
  }

  /** F04E: the start-up test (55BA) loads its 80-byte program into the DSP memory (F000), starts it with a pulse on
   *  port 3 and waits for the program to clear F04E and then set it to 1; nothing else reads it. The DSP is not
   *  emulated: a pulse with that program in place drives F04E as it would (0, then 1 after 0.5 ms). */
  apFlag() {
    if (!this.apTest) return this.ram[0x304e];
    this.ram[0x304e] = this.cpu.cycles - this.apStart < 3000 ? 0 : 1;
    return this.ram[0x304e];
  }
  apPulse() {
    const p = this.model.apProgram;
    this.apStart = this.cpu.cycles;
    this.apTest = !!p && p.every((v, i) => this.ram[0x3000 + i] === v);
  }

  paged(a) {
    const o = this.bank * 0x2000 + (a - 0xa000);
    return o < this.image.length ? this.image[o] : 0xff;
  }

  note(kind, a) {
    const k = `${kind}${a.toString(16).padStart(4, '0')}@${this.cpu.pc.toString(16)}`;
    this.unknown.set(k, (this.unknown.get(k) || 0) + 1);
  }

  /** IN 10h: the rows of the column OUT 47h selects (a key = column * 2 + row) and the wheel phases. */
  panel() {
    const sel = this.ports[0x47];
    let v = 0xf0 | this.wheel | 3;
    for (const k of this.keys) if (!(sel & (0x80 >> (k >> 1)))) v &= ~(1 << (k & 1));
    return v;
  }

  // ------------------------------------------------------------------ ACIA
  status() {
    let s = this.sr & ~IRQ;
    const rie = this.cr & 0x80, tie = (this.cr & 0x60) === 0x20;
    if ((rie && (s & (RDRF | OVRN))) || (tie && (s & TDRE))) s |= IRQ;
    return s;
  }
  input(p) {
    switch (p) {
      case 0x62: return this.status();
      case 0x63: { const v = this.rdr; this.sr &= ~(RDRF | OVRN); return v; }
      case 0x1c: this.timer = false; return 0xff;
      case 0x72: return 0x00; // LCD never busy
      case 0x10: return this.panel();
      default:
        if (p in this.inputs) return this.inputs[p];
        this.note('i', p);
        return 0xff;
    }
  }
  output(p, v) {
    this.ports[p] = v;
    switch (p) {
      case 0x28: this.bank = v; return;
      case 0x03: if (!v && this.ports3) this.apPulse(); this.ports3 = v; return; // the DSP start pulse
      case 0x60:
        if ((v & 3) === 3) { this.sr = TDRE; this.tdr = -1; } // master reset (the shifting byte finishes)
        this.cr = v; return;
      case 0x61:
        if (this.shift < 0) { this.shift = v; this.shiftEnd = this.cpu.cycles + this.byteT; this.sr |= TDRE; } else { this.tdr = v; this.sr &= ~TDRE; }
        return;
      case 0x70: this.lcd.command(v); return;
      case 0x71: this.lcd.data(v); return;
      default:
        if (OUTPUTS.has(p)) return;
        this.note('o', p);
    }
  }
  /** Bring the ACIA and the timer up to the CPU's cycle count. */
  devices() {
    const now = this.cpu.cycles;
    if (now >= this.nextTick) { this.timer = true; this.nextTick += this.tickT; }
    if (this.shift >= 0 && now >= this.shiftEnd) {
      this.tx.push(this.shift);
      if (this.tdr >= 0) { this.shift = this.tdr; this.tdr = -1; this.shiftEnd += this.byteT; this.sr |= TDRE; } else this.shift = -1;
    }
    if (this.rxQueue.length && now >= this.rxNext) {
      const v = this.rxQueue.shift();
      // bytes back to back keep their pace; after a pause the next one starts now
      this.rxNext = (now - this.rxNext < this.byteT ? this.rxNext : now) + this.byteT;
      if (this.sr & RDRF) { this.sr |= OVRN; this.rxLost++; } else { this.rdr = v; this.sr |= RDRF; }
    }
  }
  /** Queue MIDI bytes for the receiver (they arrive one byte time apart). */
  rx(bytes) {
    if (!this.rxQueue.length && this.rxNext < this.cpu.cycles) this.rxNext = this.cpu.cycles + this.byteT;
    for (const x of bytes) this.rxQueue.push(x);
  }

  /** Run `t` T-states (or until stop(cpu) is true). A hook returning true returns from the hooked routine. */
  run(t, stop) {
    const c = this.cpu;
    const end = c.cycles + t;
    while (c.cycles < end) {
      const h = this.hooks.size ? this.hooks.get(c.pc) : undefined;
      if (h && h(c, this)) { c.pc = c.pop(); continue; }
      c.step();
      this.devices();
      if (stop && stop(c)) return true;
    }
    return false;
  }

  /** The LCD text (two lines of 16). */
  text() { return `${this.lcd.text(0, 16)}|${this.lcd.text(0x40, 16)}`; }
  peek(a, n = 1) { return Array.from({ length: n }, (_, i) => this.cpu.rd((a + i) & 0xffff)); }
  poke(a, bytes) { bytes.forEach((v, i) => { this.ram[a + i - 0xc000] = v; }); }

  save() {
    return { cpu: this.cpu.save(), ram: this.ram.slice(), bank: this.bank, dd: this.lcd.ddram.slice(), addr: this.lcd.addr, ports: this.ports.slice(),
      cr: this.cr, sr: this.sr, rdr: this.rdr, timer: this.timer, nextTick: this.nextTick, inputs: { ...this.inputs }, keys: [...this.keys], wheel: this.wheel };
  }
  load(s) {
    this.cpu.load(s.cpu); this.ram.set(s.ram); this.bank = s.bank; this.lcd.ddram.set(s.dd); this.lcd.addr = s.addr; this.ports.set(s.ports);
    this.cr = s.cr; this.sr = s.sr; this.rdr = s.rdr; this.timer = s.timer; this.nextTick = s.nextTick; this.inputs = { ...s.inputs }; this.keys = new Set(s.keys); this.wheel = s.wheel;
    this.tdr = -1; this.shift = -1; this.rxQueue = []; this.rxNext = 0; this.tx = []; this.rxLost = 0; this.midiErrors = 0;
  }
}
