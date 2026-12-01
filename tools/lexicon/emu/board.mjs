// Lexicon boards around the JS Z80 (tools/art/emu/z80.mjs), as their firmware addresses them: the LXP-15 (v2.00) first;
// the 8251 UART, the LCD and the timer interrupt are shared with the LXP-1 / LXP-5 boards (units.mjs). This stands in for
// a hardware check: no unit is connected. check_editor.mjs sends the editors' own messages through it.
//
// LXP-15 (survey in docs/devices/lexicon-lxp15.md "Emulator check"):
//   0000-7FFF  one 32 KB bank of the 64 KB EPROM: OUT (80h) bank A = image 0000-7FFF, OUT (40h) bank B = image 8000-FFFF
//              (the firmware keeps the bank in I and restores it with OUT (C),A)
//   8000-FFFF  RAM: 8000-A17F the 128 registers, A180-A200 the active setup, stack below BC80, E000-E3FF shared with the
//              slave processor (kept as RAM: the slave and the DSP are not emulated)
//   00h-03h    the LCD (2 x 40, HD44780): 03 command, 02 data, 01 status (busy, address), 00 data read
//   28h / 29h  an 8251 UART for MIDI (data; status / mode / command): 31250 baud, x16 clock (mode 4Eh)
//   20h / 30h  key rows (20h bits 4 / 5) read on 30h bits 0-2 (active low); 30h bit 4 the ADC ready flag; 38h the two gray
//              encoders (high nibble ADJUST, low nibble PAGE); 18h the ADC (foot pedals, never ready here: nothing plugged)
//   INT        a timer, latched until the CPU takes it (mode 1, RST 38h through the word at A372h). Its rate is from the
//              firmware: the LFO advances its phase every 128th interrupt by the increment at A69Bh (800 phase units of 256 a
//              cycle) and the LFO Rate display shows the increment / 76 as hundredths of a hertz, so the interrupt runs at
//              26 214 400 / 7600 = 3449 Hz (290 us). The power-up Interrupt Test (174A) checks it too: one within 80 and
//              none within 10 of its 40 T delay units. The receive and transmit state machines run in that interrupt (one byte
//              each at most, RST 08h): a MIDI byte takes 320 us, so the 8251 is read in time only because 290 < 320.
//   CPU clock  not printed anywhere we have; 4 MHz assumed (the debounce loop 24AF is then 10 ms); opts.mhz changes it.
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Z80 } from '../../art/emu/z80.mjs';
import { messages } from '../../alesis/emu/board.mjs';

export { messages };
export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const IRQ_HZ = 26214400 / 7600;

/** The 8251 as the Lexicon firmware drives it: reset sequence 00 00 00 40, mode, commands (TxEN 01, RxE 04, ER 10h, IR 40h). */
export class Uart8251 {
  constructor(cpu, byteT) {
    this.cpu = cpu; this.byteT = byteT;
    this.state = 'mode'; this.syncLeft = 0; this.modeByte = 0; this.cmd = 0;
    this.rdr = 0; this.rxReady = false; this.err = 0; // err: 08 PE, 10h OE, 20h FE
    this.thr = -1; this.shift = -1; this.shiftEnd = 0;
    this.rxQueue = []; this.rxNext = 0; this.tx = [];
    this.rxLost = 0; this.overruns = 0; this.rxOff = 0;
  }
  status() {
    return (this.thr < 0 ? 0x01 : 0) | (this.rxReady ? 0x02 : 0) | (this.thr < 0 && this.shift < 0 ? 0x04 : 0) | this.err | 0x80;
  }
  readData() { this.rxReady = false; return this.rdr; }
  control(v) {
    if (this.state === 'mode') {
      this.modeByte = v;
      if ((v & 3) === 0) { this.state = 'sync'; this.syncLeft = v & 0x80 ? 1 : 2; } else this.state = 'command';
      return;
    }
    if (this.state === 'sync') { if (--this.syncLeft <= 0) this.state = 'command'; return; }
    if (v & 0x40) { this.state = 'mode'; this.cmd = 0; this.rxReady = false; this.err = 0; return; }
    this.cmd = v;
    if (v & 0x10) this.err = 0;
  }
  writeData(v) {
    if (this.shift < 0) { this.shift = v; this.shiftEnd = this.cpu.cycles + this.byteT; } else this.thr = v;
  }
  /** Bring the transmitter and receiver up to the CPU's cycle count. */
  tick(now) {
    if (this.shift >= 0 && now >= this.shiftEnd) {
      this.tx.push(this.shift);
      if (this.thr >= 0) { this.shift = this.thr; this.thr = -1; this.shiftEnd += this.byteT; } else this.shift = -1;
    }
    if (this.rxQueue.length && now >= this.rxNext) {
      const v = this.rxQueue.shift();
      // bytes back to back keep their pace; after a pause the next one starts now
      this.rxNext = (now - this.rxNext < this.byteT ? this.rxNext : now) + this.byteT;
      if (!(this.cmd & 0x04) || this.state !== 'command') { this.rxOff++; this.rxLost++; return; }
      if (this.rxReady) { this.err |= 0x10; this.overruns++; this.rxLost++; } // overrun: the byte before is lost
      this.rdr = v; this.rxReady = true;
    }
  }
  rx(bytes) {
    if (!this.rxQueue.length && this.rxNext < this.cpu.cycles) this.rxNext = this.cpu.cycles + this.byteT;
    for (const x of bytes) this.rxQueue.push(x);
  }
  busy() { return this.rxQueue.length > 0 || this.shift >= 0 || this.thr >= 0; }
  save() { const { cpu, ...s } = this; return structuredClone({ ...s, tx: [], rxQueue: [] }); }
  load(s) { Object.assign(this, structuredClone(s)); }
}

/** An HD44780 with reads (the LXP-15 display test reads its RAM back), two lines of 40: the address runs 27h -> 40h -> 67h -> 00h. */
export class Lcd {
  constructor() { this.dd = new Uint8Array(128).fill(0x20); this.cgram = new Uint8Array(64); this.addr = 0; this.cg = false; }
  next(a) { a = (a + 1) & 0x7f; return a === 0x28 ? 0x40 : a === 0x68 ? 0x00 : a; }
  command(v) {
    if (v & 0x80) { this.addr = v & 0x7f; this.cg = false; } else if (v & 0x40) { this.addr = v & 0x3f; this.cg = true; }
    else if (v === 0x01) { this.dd.fill(0x20); this.addr = 0; this.cg = false; } else if ((v & 0xfe) === 0x02) { this.addr = 0; this.cg = false; }
  }
  write(v) {
    if (this.cg) { this.cgram[this.addr & 0x3f] = v; this.addr = (this.addr + 1) & 0x3f; return; }
    this.dd[this.addr & 0x7f] = v; this.addr = this.next(this.addr);
  }
  read() {
    if (this.cg) { const v = this.cgram[this.addr & 0x3f]; this.addr = (this.addr + 1) & 0x3f; return v; }
    const v = this.dd[this.addr & 0x7f]; this.addr = this.next(this.addr); return v;
  }
  line(n, w = 40) { return String.fromCharCode(...this.dd.subarray(n * 0x40, n * 0x40 + w)).replace(/[^\x20-\x7e]/g, '~'); }
}

// gray code of the two 16-position encoders (table 69CA): position -> the code on port 38h
const DECODE = [0x05, 0x06, 0x04, 0x03, 0x08, 0x07, 0x09, 0x0a, 0x00, 0x0f, 0x01, 0x02, 0x0d, 0x0e, 0x0c, 0x0b];
const ENC = Array.from({ length: 16 }, (_, p) => DECODE.indexOf(p));
// ports written that need no model: the meter LEDs share 20h; 08h-11h four analog level latches (ramped by 675B); 18h-1Eh start
// an ADC channel; C0h steps the audio DRAM address; E0h a control latch (88h at start-up)
const OUTPUTS = new Set([0x08, 0x09, 0x10, 0x11, 0x18, 0x19, 0x1a, 0x1b, 0x1c, 0x1d, 0x1e, 0xc0, 0xe0]);

export const UNITS = {
  lxp15: { name: 'LXP-15 v2.00', file: 're/fx/lexicon-lxp15/fw/lxp15_v2.bin', size: 0x10000, id: 'Version 2.00', idAt: 0x1162, def: 'lexicon-lxp15' },
  lxp1: { name: 'LXP-1 v1.06', file: 're/fx/lexicon-lxp1/fw/lxp1_v106.bin', size: 0x8000, id: 'LXP Version 1.06', idAt: 0, def: 'lexicon-lxp1' },
  lxp5: { name: 'LXP-5 v1.12', file: 're/fx/lexicon-lxp5/fw/lxp5_v112.bin', size: 0x8000, id: 'LXP5 Version 1.12', idAt: 0, def: 'lexicon-lxp5' },
};
export const present = (key) => existsSync(join(ROOT, UNITS[key].file));
export function image(key) {
  const u = UNITS[key];
  const d = new Uint8Array(readFileSync(join(ROOT, u.file)));
  if (d.length !== u.size || !String.fromCharCode(...d.subarray(u.idAt, u.idAt + 48)).includes(u.id)) throw new Error(`${u.file} is not the ${u.name} image`);
  return d;
}

export class Lxp15Board {
  /** image: the 64 KB EPROM; opts.mhz the CPU clock, opts.irqHz the timer interrupt rate. */
  constructor(img, { mhz = 4, irqHz = IRQ_HZ } = {}) {
    this.image = img;
    this.mhz = mhz;
    this.clock = mhz * 1e6;
    this.tickT = this.clock / irqHz;
    this.bank = 0;
    this.ram = new Uint8Array(0x8000);
    this.lcd = new Lcd();
    this.row = 0; this.keys = new Set(); this.adjust = 0; this.page = 0;
    this.unknown = new Map();
    this.hooks = new Map();
    this.timer = false; this.nextTick = this.tickT; this.missedTicks = 0;
    const self = this;
    this.cpu = new Z80({
      read: (a) => (a < 0x8000 ? img[self.bank * 0x8000 + a] : self.ram[a - 0x8000]),
      write: (a, v) => { if (a >= 0x8000) self.ram[a - 0x8000] = v; else self.note('w', a); },
      input: (p) => self.input(p & 0xff),
      output: (p, v) => self.output(p & 0xff, v),
      irq: () => self.timer,
    });
    this.uart = new Uart8251(this.cpu, Math.round(320e-6 * this.clock));
  }

  note(kind, a) {
    const k = `${kind}${a.toString(16).padStart(4, '0')}@${this.cpu.pc.toString(16)}`;
    this.unknown.set(k, (this.unknown.get(k) || 0) + 1);
  }
  input(p) {
    switch (p) {
      case 0x00: return this.lcd.read();
      case 0x01: return this.lcd.addr & 0x7f; // never busy
      case 0x28: return this.uart.readData();
      case 0x29: return this.uart.status();
      case 0x30: {
        let v = 0xff & ~0x10; // the ADC is never ready (no pedal)
        for (const k of this.keys) if ((k < 3 && this.row & 0x10) || (k >= 3 && this.row & 0x20)) v &= ~(1 << (k % 3));
        return v;
      }
      case 0x38: return (ENC[this.adjust & 15] << 4) | ENC[this.page & 15];
      default: this.note('i', p); return 0xff;
    }
  }
  output(p, v) {
    switch (p) {
      case 0x80: this.bank = 0; return;
      case 0x40: this.bank = 1; return;
      case 0x20: this.row = v & 0x30; return;
      case 0x28: this.uart.writeData(v); return;
      case 0x29: this.uart.control(v); return;
      case 0x03: this.lcd.command(v); return;
      case 0x02: this.lcd.write(v); return;
      default: if (!OUTPUTS.has(p)) this.note('o', p);
    }
  }

  /** Run `t` T-states (or until stop(cpu) is true: true then). A hook returning true returns from the hooked routine. */
  run(t, stop) {
    const c = this.cpu, u = this.uart;
    const end = c.cycles + t;
    while (c.cycles < end) {
      const h = this.hooks.size ? this.hooks.get(c.pc) : undefined;
      if (h && h(c, this)) { c.pc = c.pop(); continue; }
      const n = c.ints;
      c.step();
      if (c.ints !== n) this.timer = false; // taken: the latch clears
      if (c.cycles >= this.nextTick) { if (this.timer) this.missedTicks++; this.timer = true; this.nextTick += this.tickT; }
      u.tick(c.cycles);
      if (stop && stop(c)) return true;
    }
    return false;
  }
  ms(n) { this.run(Math.round(this.clock * n / 1000)); }

  peek(a, n = 1) { return Array.from({ length: n }, (_, i) => this.cpu.rd((a + i) & 0xffff)); }
  mem(a, n) { return this.ram.slice(a - 0x8000, a - 0x8000 + n); }
  poke(a, bytes) { bytes.forEach((v, i) => { this.ram[a + i - 0x8000] = v; }); }
  screen() { return [this.lcd.line(0), this.lcd.line(1)]; }

  save() {
    return { cpu: this.cpu.save(), ram: this.ram.slice(), bank: this.bank, lcd: { dd: this.lcd.dd.slice(), cg: this.lcd.cgram.slice(), addr: this.lcd.addr, isCg: this.lcd.cg },
      row: this.row, adjust: this.adjust, page: this.page, timer: this.timer, nextTick: this.nextTick, uart: this.uart.save() };
  }
  load(s) {
    this.cpu.load(s.cpu); this.ram.set(s.ram); this.bank = s.bank;
    this.lcd.dd.set(s.lcd.dd); this.lcd.cgram.set(s.lcd.cg); this.lcd.addr = s.lcd.addr; this.lcd.cg = s.lcd.isCg;
    this.row = s.row; this.adjust = s.adjust; this.page = s.page; this.keys = new Set(); this.timer = s.timer; this.nextTick = s.nextTick;
    this.uart.load(s.uart); this.missedTicks = 0;
  }
}

// ------------------------------------------------------------------ the LXP-15 from reset
/** RAM addresses of the v2.00 code (listing re/fx/lexicon-lxp15/lxp15_v2_A.lst). */
export const LXP15 = {
  mainLoop: 0x010b, // the main loop's top (00E5 ... JR 010B)
  registers: 0x8000, setup: 0xa180, map: 0xa253, // the program map (256 bytes; 7n dumps are received at A44E first)
  rxState: 0xa667, rxIdle: 0x3a85, txState: 0xa669, txIdle: 0x3aa2, // the receive / transmit state machines (RST 08h)
  events: [0xa42a, 0xa42c], // the event queue's write / read index (posted by 0840, taken by the main loop 04A5)
  loadPending: 0xa6a7, // the interrupt count when Preset / Registr / Setup # changed: the load follows 1024 interrupts (297 ms) later (6BF0)
  errors: 0xa65d, // receive errors counted by 39ED (8251 PE / OE / FE seen by 0909), which also resets the 8251
  slaveTests: 0x1efa, // CALLed by the power-up (0F57): Slave RAM, WCS, Reset and Communications tests
};

/** Whether the unit still has MIDI bytes to read or send, or events its main loop has not taken. */
export function busy15(b) {
  const r = (a) => b.ram[a - 0x8000] | (b.ram[a - 0x8000 + 1] << 8);
  return b.uart.busy() || b.uart.rxReady || r(LXP15.rxState) !== LXP15.rxIdle || r(LXP15.txState) !== LXP15.txIdle
    || b.ram[LXP15.events[0] - 0x8000] !== b.ram[LXP15.events[1] - 0x8000] || r(LXP15.loadPending) !== 0;
}

/** The hooks every LXP-15 board needs: the slave tests answered as passed, a count of main-loop passes (b.loops). */
function prepare15(b) {
  b.slaveTestsPassed = 0; b.loops = 0;
  b.hooks.set(LXP15.slaveTests, (c, bd) => { if (bd.bank !== 0) return false; c.a = 0; bd.slaveTestsPassed++; return true; });
  b.hooks.set(LXP15.mainLoop, (c, bd) => { if (bd.bank === 0) bd.loops++; return false; });
  b.isBusy = busy15;
  return b;
}

/**
 * Boot the LXP-15 from reset with its RAM empty: the power-up tests (LCD read-back, ROM checksums, RAM, the Interrupt Test)
 * run as they are; the slave processor's tests are answered as passed (the slave and the DSP are not emulated). The empty
 * memory makes the first power-up: the 128 ROM presets copied into the registers. Returns the board at its main loop.
 */
export function boot15(opts = {}) {
  const img = image('lxp15');
  const b = prepare15(new Lxp15Board(img, opts));
  b.powerUp = [];
  const marks = new Map([[0x14b0, 'Display Test'], [0x028c, 'bank check'], [0x02f7, 'ROM checksums'], [0x1877, 'RAM test'], [0x174a, 'Interrupt Test'], [0x0248, 'TEST FAILED']]);
  const T = b.clock;
  const reached = b.run(20 * T, (c) => {
    if (b.bank === 0 && marks.has(c.pc)) { b.powerUp.push(marks.get(c.pc)); marks.delete(c.pc); }
    return c.pc === LXP15.mainLoop && b.bank === 0;
  });
  if (!reached || b.powerUp.includes('TEST FAILED')) throw new Error(`LXP-15: the main loop was not reached (${b.powerUp.join(', ')})`);
  b.bootScreen = b.screen();
  b.run(10 * T, () => b.lcd.line(0).includes('alg:')); // INITIALIZING... (the first power-up), then the setup screen
  b.ms(500);
  b.run(T, (c) => c.pc === LXP15.mainLoop);
  return b;
}

const snapshots = new Map();
/** A fresh LXP-15 at its main loop after the first power-up (one snapshot per clock). */
export function unit15(opts = {}) {
  const k = JSON.stringify(opts);
  let b;
  if (!snapshots.has(k)) {
    b = boot15(opts);
    snapshots.set(k, { s: b.save(), powerUp: b.powerUp, bootScreen: b.bootScreen });
  } else b = prepare15(new Lxp15Board(image('lxp15'), opts));
  const s = snapshots.get(k);
  b.load(s.s);
  b.powerUp = s.powerUp; b.bootScreen = s.bootScreen;
  return b;
}

/**
 * Play bytes into the unit at MIDI speed and run until it has been quiet for `quiet` T-states after the last byte in or out
 * (and nothing is left to read, send or handle, and its main loop has come round again after that); returns the messages it
 * sent. paced: stop `quiet` after the bytes went in, whatever the unit is doing (the app's client sends the next message
 * minGap after the one before).
 */
export function exchange(b, bytes, { quiet = 300000, max = 400e6, each = null, done = null, paced = false, isBusy = b.isBusy } = {}) {
  const c = b.cpu, u = b.uart;
  u.tx = [];
  u.rx(bytes);
  const end = c.cycles + max;
  let last = c.cycles, n = 0, seen = 0, loops = b.loops;
  const chunk = paced ? 1000 : 4000;
  while (c.cycles < end) {
    b.run(chunk);
    if (each && u.tx.length !== n) {
      const ms = messages(u.tx);
      const complete = ms.filter((m) => m[0] !== 0xf0 || m[m.length - 1] === 0xf7);
      for (; seen < complete.length; seen++) each(complete[seen]);
      if (done && done() && u.rxQueue.length === 0) { b.run(20000); break; }
    }
    const active = u.rxQueue.length > 0 || (!paced && (isBusy(b) || b.loops < loops + 2));
    if (!paced && isBusy(b)) loops = b.loops;
    if (active || u.tx.length !== n) { last = c.cycles; n = u.tx.length; continue; }
    if (c.cycles - last >= quiet) break;
  }
  return messages(u.tx);
}
