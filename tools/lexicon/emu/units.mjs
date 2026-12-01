// The Lexicon LXP-1 (v1.06) and LXP-5 (v1.12) boards around the JS Z80 (tools/art/emu/z80.mjs), as their firmware addresses
// them. Neither unit has a screen (the Lexicon MRC remote shows their parameters): what the editor checks against is their own
// MIDI receiver, transmitter and RAM. This stands in for a hardware check: no unit is connected. check_editor.mjs sends the
// editors' own messages through it. The 8251 model, exchange() and the snapshot shape are the LXP-15 board's (board.mjs).
//
// Both (one 32 KB EPROM each, survey in docs/devices/lexicon-lxp1.md / lexicon-lxp5.md "Emulator check"):
//   0000-7FFF  the EPROM
//   8000-FFFF  RAM as far as the firmware uses it: LXP-1 C000-DFFF (C000-D87F the 128 registers, DAA2 the active setup, stack
//              below E000), LXP-5 A000-DFFF (A971 the active setup, AA51 the registers, stack below A263); E000-E3FF the DSP
//              host window, kept as RAM (the DSP and the LXP-5 slave processor are not emulated). Other addresses are noted.
//   8251 UART  LXP-1 00h data / 01h status, command; LXP-5 80h / 81h. 31250 baud, x16 clock (mode 4Eh); the command register's
//              DTR / RTS outputs drive LEDs (written all the time, no model needed).
//   INT        a timer, latched until the CPU takes it (mode 1, RST 38h through the word at D89Bh / A05Fh). The receive and
//              transmit state machines run in that interrupt. The rates come from the firmware:
//              LXP-1 4231.7 Hz: the MIDI clock tempo table at 2D49h holds 480 x R / (64 + n) for tempo n (64-191 BPM: the ticks
//                of a quarter note x 8, compared with 8 x the ticks the receiver counts between 24 clocks, 2531 / 253A / 2CFA);
//                every entry gives R = 4231.4-4231.9 Hz.
//              LXP-5 3455 Hz: the tempo delay (2160) makes a delay of (ticks of a quarter note / 27) x k x f / 128 units, where
//                f is the note value (table 2250h: 80h a quarter note, 40h an eighth, FFh a half note ...) and k 7Ah for the
//                64 us delays, 187h for the 20 us delays (2241; units from the MRC texts): a quarter note at f = 80h gives
//                R = 27 / (122 x 64 us) = 3458 Hz or 27 / (391 x 20 us) = 3453 Hz (the LXP-15 runs at 3449 Hz).
//              Both power-up Interrupt Tests (5E7F / 53CE) pass only with 885-1190 T-states between interrupts, so the CPU
//              clock is 3.8-5.0 MHz (LXP-1) and 3.1-4.02 MHz (LXP-5, measured): 4 MHz assumed (it also gives the 8251 its 500 kHz x16
//              clock by 8); opts.mhz changes it (the board scales the interrupt rate with it only if opts.irqHz is not given).
//   Panel      LXP-1: three 16-position gray-coded switches (C0h low nibble the preset selector, 80h high / low nibble the two
//              adjust knobs; table 580Eh / 6416h) and the button (C0h bit 4, active low; held, the unit learns the MIDI channel
//              of any message and a program change stores), C0h bit 6 a footswitch input. LXP-5: 20h bits 0-3 / 00h nibbles
//              the knobs, 20h bit 4 / bit 6 the buttons, OUT 60h the 2-digit program display.
import { Z80 } from '../../art/emu/z80.mjs';
import { Uart8251, messages, image, UNITS } from './board.mjs';

export { messages };

// gray code of the 16-position switches: the firmware's table maps the code read to the position (LXP-1 580Eh / 6416h,
// LXP-5 4A5Dh); ENC maps a position to the code the board returns
const DECODE = [0x06, 0x0d, 0x09, 0x0a, 0x07, 0x0c, 0x08, 0x0b, 0x05, 0x0e, 0x02, 0x01, 0x04, 0x0f, 0x03, 0x00];
const ENC = Array.from({ length: 16 }, (_, p) => DECODE.indexOf(p));
const DECODE5 = [0x05, 0x0c, 0x08, 0x09, 0x06, 0x0b, 0x07, 0x0a, 0x04, 0x0d, 0x01, 0x00, 0x03, 0x0e, 0x02, 0x0f];
const ENC5 = Array.from({ length: 16 }, (_, p) => DECODE5.indexOf(p));

/** Addresses of the two firmwares (listings re/fx/lexicon-lxp1/lxp1.lst, re/fx/lexicon-lxp5/lxp5.lst). */
export const LXP1 = {
  key: 'lxp1', uart: 0x00, irqHz: 4231.7,
  ram: [0xc000, 0xe3ff],
  mainLoop: 0x01cc, // the main loop's top (017E start-up ... JP 01CC)
  registers: 0xc000, setup: 0xdaa2, channel: 0xd883, // 49-byte registers; the active setup in its 59-byte form; the MIDI channel
  rxState: 0xdbed, rxIdle: 0x012d, // the receive state machine's next state (012D: between messages)
  txState: 0xdcd7, txIdle: 0x2e53, // the transmit pointer state (2E53: nothing to send)
  txQueue: [0xdcf1, 0xdcf3], // the transmit request queue (types 1 setup, 2 register, 3 parameter 2n, 5 all registers, 6 parameter 5n)
  events: [0xd99b, 0xd99d], // the event queue's write / read pointer (posted by 0430 in the interrupt, taken by the main loop 024E)
  button: 0xdd01, // the button state the main loop keeps (DC35: the receiver takes any channel while it is held)
  marks: [[0x5ca7, 'ROM checksum'], [0x5cfd, 'RAM test'], [0x5e7f, 'Interrupt Test'], [0x5911, 'TEST FAILED'], [0x59bc, 'diagnostics']],
};
export const LXP5 = {
  key: 'lxp5', uart: 0x80, irqHz: 3455,
  ram: [0xa000, 0xe3ff],
  mainLoop: 0x0284,
  registers: 0xaa51, setup: 0xa971, channel: 0xa8e4,
  rxState: 0xa6d5, rxIdle: 0x2e5d,
  txState: 0xa6d7, txIdle: 0x2e7a,
  txQueue: [0xa6f2, 0xa6f4],
  events: [0xa35d, 0xa35f], // 125 events above the stack (A263h)
  slaveTests: [0x4dcb, 0x4ef3, 0x4e61, 0x4b98, 0x4bb4], // the slave processor / DSP tests in the power-up list 52CEh
  // work the main loop has not done yet: the parameters waiting for their handler (A466h, 0920 / 095A), the patch sources to go
  // through again (A5E5h, 288E / 2894) and the patch outputs to work out (A5E7h, 2449); a load runs between them
  pending: [0xa466, 0xa5e5, 0xa5e7],
  marks: [[0x531a, 'ROM checksum'], [0x5559, 'RAM test'], [0x53ce, 'Interrupt Test'], [0x4b6d, 'TEST FAILED']],
};

export class LxpBoard {
  /** unit: LXP1 / LXP5; img: the 32 KB EPROM; opts.mhz the CPU clock, opts.irqHz the timer interrupt rate. */
  constructor(unit, img, { mhz = 4, irqHz = unit.irqHz } = {}) {
    this.u = unit;
    this.image = img;
    this.mhz = mhz;
    this.clock = mhz * 1e6;
    this.tickT = this.clock / irqHz;
    this.ram = new Uint8Array(0x8000);
    this.sw = [0, 0, 0]; this.buttons = new Set(); this.display = []; // LXP-1: switch positions; buttons held ('button', 'foot')
    this.unknown = new Map();
    this.hooks = new Map();
    this.timer = false; this.nextTick = this.tickT; this.missedTicks = 0;
    this.loops = 0;
    const self = this, [lo, hi] = unit.ram;
    this.cpu = new Z80({
      read: (a) => { if (a < 0x8000) return img[a]; if (a < lo || a > hi) self.note('r', a); return self.ram[a - 0x8000]; },
      write: (a, v) => { if (a < 0x8000 || a < lo || a > hi) self.note('w', a); if (a >= 0x8000) self.ram[a - 0x8000] = v; },
      input: (p) => self.input(p & 0xff),
      output: (p, v) => self.output(p & 0xff, v),
      irq: () => self.timer,
    });
    this.uart = new Uart8251(this.cpu, Math.round(320e-6 * this.clock));
    this.hooks.set(unit.mainLoop, () => { self.loops++; return false; });
  }

  note(kind, a) {
    const k = `${kind}${a.toString(16).padStart(4, '0')}@${this.cpu.pc.toString(16)}`;
    this.unknown.set(k, (this.unknown.get(k) || 0) + 1);
  }
  input(p) {
    const u = this.u.uart;
    if (p === u) return this.uart.readData();
    if (p === u + 1) return this.uart.status();
    if (this.u.key === 'lxp1') {
      if (p === 0x80) return (ENC[this.sw[1] & 15] << 4) | ENC[this.sw[2] & 15];
      if (p === 0xc0) return 0xa0 | ENC[this.sw[0] & 15] | (this.buttons.has('button') ? 0 : 0x10) | (this.buttons.has('foot') ? 0 : 0x40);
    } else {
      if (p === 0x20) return 0xa0 | ENC5[this.sw[0] & 15] | (this.buttons.has('button') ? 0 : 0x10) | (this.buttons.has('foot') ? 0 : 0x40);
      if (p === 0x00) return (ENC5[this.sw[1] & 15] << 4) | ENC5[this.sw[2] & 15];
    }
    this.note('i', p);
    return 0xff;
  }
  output(p, v) {
    const u = this.u.uart;
    if (p === u) { this.uart.writeData(v); return; }
    if (p === u + 1) { this.uart.control(v); return; }
    if (this.u.key === 'lxp5' && p === 0x60) { this.display.push(v); if (this.display.length > 8) this.display.shift(); return; }
    this.note('o', p);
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
  word(a) { return this.ram[a - 0x8000] | (this.ram[a - 0x8000 + 1] << 8); }

  /** Call a firmware routine with interrupts off (registers as given), return the CPU afterwards; the board state is kept. */
  call(addr, regs = {}, max = 5e6) {
    const c = this.cpu, keep = c.save();
    Object.assign(c, { iff1: 0, iff2: 0 }, regs);
    c.sp = regs.sp ?? (this.u.key === 'lxp1' ? 0xdf00 : 0xa200);
    c.push(0xfff0); c.pc = addr;
    let n = 0;
    while (c.pc !== 0xfff0) { c.step(); if (++n > max) throw new Error(`routine ${addr.toString(16)} did not return`); }
    const out = c.save();
    c.load(keep);
    return out;
  }

  save() {
    return { cpu: this.cpu.save(), ram: this.ram.slice(), sw: [...this.sw], timer: this.timer, nextTick: this.nextTick, uart: this.uart.save(), loops: this.loops };
  }
  load(s) {
    this.cpu.load(s.cpu); this.ram.set(s.ram); this.sw = [...s.sw]; this.buttons = new Set();
    this.timer = s.timer; this.nextTick = s.nextTick; this.uart.load(s.uart); this.missedTicks = 0; this.loops = s.loops;
  }
}

/** Whether the unit still has MIDI bytes to read or send, or events its main loop has not taken. */
export function busyLxp(b) {
  const u = b.u;
  if (b.uart.busy() || b.uart.rxReady || b.word(u.rxState) !== u.rxIdle) return true;
  if (u.events && b.word(u.events[0]) !== b.word(u.events[1])) return true;
  if (u.txState && b.word(u.txState) !== u.txIdle) return true;
  if (u.txQueue && b.word(u.txQueue[0]) !== b.word(u.txQueue[1])) return true;
  if (u.pending && u.pending.some((a) => b.ram[a - 0x8000])) return true;
  return false;
}

function prepare(b) {
  b.isBusy = b.u.busy || busyLxp;
  if (b.u.slaveTests) {
    b.slaveTestsPassed = 0;
    for (const a of b.u.slaveTests) b.hooks.set(a, (c, bd) => { c.a = 0; bd.slaveTestsPassed++; return true; });
  }
  return b;
}

/**
 * Boot a unit from reset with its RAM empty: the power-up tests (ROM checksum, RAM, the Interrupt Test) run as they are; the
 * LXP-5's slave processor / DSP tests are answered as passed (not emulated). Returns the board at its main loop.
 */
export function boot(unit, opts = {}) {
  const b = prepare(new LxpBoard(unit, image(unit.key), opts));
  b.powerUp = [];
  const marks = new Map(unit.marks);
  const T = b.clock;
  const reached = b.run(20 * T, (c) => {
    if (marks.has(c.pc)) { b.powerUp.push(marks.get(c.pc)); marks.delete(c.pc); }
    return c.pc === unit.mainLoop;
  });
  if (!reached || b.powerUp.includes('TEST FAILED')) throw new Error(`${UNITS[unit.key].name}: the main loop was not reached (${b.powerUp.join(', ')})`);
  b.ms(500);
  b.run(T, (c) => c.pc === unit.mainLoop);
  return b;
}

const snapshots = new Map();
/** A fresh unit at its main loop after the first power-up (one snapshot per unit and clock). */
export function unit(key, opts = {}) {
  const u = key === 'lxp1' ? LXP1 : LXP5;
  const k = `${key} ${JSON.stringify(opts)}`;
  let b;
  if (!snapshots.has(k)) {
    b = boot(u, opts);
    snapshots.set(k, { s: b.save(), powerUp: b.powerUp, slave: b.slaveTestsPassed });
  } else b = prepare(new LxpBoard(u, image(key), opts));
  const s = snapshots.get(k);
  b.load(s.s);
  b.powerUp = s.powerUp; b.slaveTestsPassed = s.slave;
  return b;
}
