// The Prophet-T8's boards around two emulated CPUs: its 3.6 MAIN ROM on the JS Z80 (tools/art/emu/z80.mjs) and,
// given the Final processor's ROM (the MSB / LSB 2732 pair interleaved, MSB first), that ROM on the Z8002 core
// (tools/sequential/z8000_emu.mjs). Both run at 6 MHz (the service manual: one 6 MHz clock for both CPUs) in lockstep.
//
// Main (Z80): ROM 0000-1FFF, RAM everywhere else but the UART, the 2651 USART at C000-C007 on NMI, RST 38h from a
// fixed timer, I/O ports answered with idle values.
//   2651 as the ROM uses it: read C000 = received byte, C001 = status (bit 0 TxRDY, bit 1 RxRDY), C003 = command;
//   write C004 = byte to send, C007 = command (bit 0 TxEN, bit 2 RxEN). The NMI handler (0x66) reads a byte into
//   the ring at (0x61EE), and while TxEN sends the ring from (0x61E8) to (0x61EA).
// Common RAM: the Z80's E000-EFFF is the Z8002's C000-CFFF, byte for byte (an even address is the high byte of the
//   Z8002's word: the Z80 writes a voice's key at E236 and the Z8002 reads it as bits 8-14 of the word at C236).
// Final (Z8002): ROM 0000-1FFF, the FIFO to the DAC at 4000-7FFF (59 CVs a block after an FFFF mark; kept as
//   `cvs`), the tune latch at 8000, the 8253 (tune counters, A-440) as I/O ports 0-6, the 0.98 kHz interrupt clock
//   on NVI. Its tune routine (0x07F6: it measures each oscillator and filter through the 8253 and the MI pin) needs
//   the analog voices, which are not modelled: the board skips it, after the time a short tune takes, so the bias
//   tables stay 0 (the theoretical CVs). Everything else is the ROM's own code: its boot (clearing C000-C7FF, the
//   Z80's start-up code from 0x1362 to C700, the "started" flag C054 bit 13 = E054 bit 5), the handshake flags the
//   Z80 sets and waits on, the voices (keys, envelopes, the CVs).
//
// Without the Final ROM (or with finalCpu: false) the Final processor is modelled as before: E054 bit 5 reads set
// until the Z80's reset wait (0x0026) has seen it, and the flags the Z80 waits on are cleared 2000 T after it sets them.
//
//   const b = new T8Board(main, { final }); b.boot(); b.send([...bytes]); b.settle(); b.takeSent() -> bytes
//   b.fin: the Z8002; b.word(a): the Z8002's word at a (C000-CFFF); b.cvs: the last CV block sent to the FIFO
//   docs/devices/sequential-prophet-t8.md.
import { Z80 } from '../art/emu/z80.mjs';
import { Z8002 } from './z8000_emu.mjs';

const BYTE_T = 1280; // one MIDI byte (320 us) at 4 MHz
const NVI_T = 6122; // the 0.98 kHz interrupt clock at 6 MHz
const TUNE_T = 3_000_000; // the time the skipped tune takes (0.5 s)
export const FINAL_TUNE = 0x07f6;
// flags the Z80 sets for the Final processor and waits to see cleared (every such wait loop in the ROM): E054 bit 0
// (0x1EE1), bit 1 (0x023A), bit 3 (a message at E056, 0x1122), bit 5 (tune the oscillators, 0x1EA9: power-up and MIDI
// Tune Request), E055 bit 1 (0x182B), bit 2 (0x02A8), E061 bit 4 (0x0221); used only without the Final processor
const MAILBOX = { 0xe054: 0x2b, 0xe055: 0x06, 0xe061: 0x10 };

export class T8Board {
  constructor(rom, { final = null, finalCpu = true, byteT = 2000, timerT = 20000, ports = {} } = {}) {
    ports = { 0x02: 0x00, ...ports }; // port 2: the panel's switch row selected on port 12h (active high: idle 0)
    this.mem = new Uint8Array(0x10000);
    this.mem.set(rom.subarray(0, 0x2000));
    this.byteT = byteT; this.timerT = timerT;
    this.cmd = 0; this.rx = null; this.rxq = []; this.rxAt = 0; this.sent = []; this.txBusyUntil = 0;
    this.nmiLine = false; this.timer = false; this.timerAt = timerT; this.lastInts = 0;
    this.ports = ports; this.outs = new Map(); this.ackAt = {};
    const self = this;
    this.cpu = new Z80({
      read: (a) => self.read(a), write: (a, v) => self.write(a, v),
      input: (p) => (p & 0xff) in self.ports ? (typeof self.ports[p & 0xff] === 'function' ? self.ports[p & 0xff](self) : self.ports[p & 0xff]) : 0xff,
      output: (p, v) => { self.outs.set(p & 0xff, v); },
      irq: () => self.timer,
    });
    this.fin = null;
    if (final && finalCpu) this.initFinal(final);
    else if (final) this.mem.set(final.subarray(0x13e2, 0x13e2 + 0x10c), 0xe780); // the Z80's start-up code, as the Final processor puts it there
  }
  initFinal(final) {
    const img = final.subarray(0, 0x2000), mem = this.mem;
    this.fifoHi = 0; this.fifo = []; this.cvs = null; this.tuneLatch = 0; this.timerPorts = {}; this.tuneUntil = 0; this.tunes = 0;
    this.fin = new Z8002({
      romEnd: 0x2000,
      read8: (a) => (a < 0x2000 ? img[a] : a >= 0xc000 && a < 0xd000 ? mem[0xe000 + (a - 0xc000)] : 0xff),
      write8: (a, v) => {
        if (a >= 0xc000 && a < 0xd000) mem[0xe000 + (a - 0xc000)] = v;
        else if (a >= 0x4000 && a < 0x8000) { // the FIFO: a word a write; a block starts with FFFF
          if (!(a & 1)) { this.fifoHi = v; return; }
          const w = (this.fifoHi << 8) | v;
          if (w === 0xffff) { if (this.fifo.length) this.cvs = this.fifo; this.fifo = []; } else this.fifo.push(w);
        } else if (a >= 0x8000 && a < 0xc000 && a & 1) this.tuneLatch = v;
      },
      input: () => 0xffff, output: (p, v) => { this.timerPorts[p] = v; }, mbit: () => false,
    });
    this.fin.reset();
    this.nviAt = NVI_T;
  }
  /** The Final processor's word at a (C000-CFFF). */
  word(a) { const o = 0xe000 + (a - 0xc000); return (this.mem[o] << 8) | this.mem[o + 1]; }
  stepFinal(until) {
    const f = this.fin;
    while (f.cycles < until) {
      if (f.cycles < this.tuneUntil) { f.cycles = Math.min(this.tuneUntil, until); continue; }
      if (f.pc === FINAL_TUNE && !f.halted) { f.pc = f.pop16(); this.tuneUntil = f.cycles + TUNE_T; this.tunes++; continue; } // the tune: not modelled
      f.step();
      if (f.cycles >= this.nviAt) { f.nvi = true; while (this.nviAt <= f.cycles) this.nviAt += NVI_T; } // the NVI flip-flop holds one tick
    }
  }
  txReady() { return this.cpu.cycles >= this.txBusyUntil; }
  // TxRDY needs the transmitter enabled (command bit 0), as on the 2651
  status() { return (this.txReady() && this.cmd & 1 ? 1 : 0) | (this.rx != null ? 2 : 0); }
  read(a) {
    if (a === 0xc000) { const v = this.rx ?? 0; this.rx = null; return v; }
    if (a === 0xc001) return this.status();
    if (a === 0xc003) return this.cmd;
    if (!this.fin) {
      const box = MAILBOX[a];
      if (box && this.mem[a] & box && this.cpu.cycles >= (this.ackAt[a] ?? 0)) this.mem[a] &= ~box; // the Final processor took the message
      if (a === 0xe054 && !this.finalSeen) { if (this.cpu.pc >= 0x26 && this.cpu.pc <= 0x2a) this.finalSeen = true; return this.mem[a] | 0x20; } // the Final processor has started
    }
    return this.mem[a];
  }
  write(a, v) {
    if (a < 0x2000) return;
    if (a === 0xc004) { this.sent.push(v); this.txBusyUntil = this.cpu.cycles + BYTE_T; return; }
    if (a === 0xc007 || a === 0xc003) { this.cmd = v; return; }
    if (!this.fin && MAILBOX[a] && v & MAILBOX[a] && !(this.mem[a] & MAILBOX[a])) this.ackAt[a] = this.cpu.cycles + 2000;
    this.mem[a] = v;
  }
  send(bytes) { this.rxq.push(...bytes); }
  takeSent() { const s = this.sent; this.sent = []; return s; }
  run(t) {
    const cpu = this.cpu, end = cpu.cycles + t;
    while (cpu.cycles < end) {
      cpu.step();
      if (this.fin) this.stepFinal(cpu.cycles);
      if (cpu.irqs !== this.lastInts) { this.lastInts = cpu.irqs; this.timer = false; }
      if (cpu.cycles >= this.timerAt) { this.timer = true; this.timerAt += this.timerT; }
      if (this.rxq.length && this.rx == null && cpu.cycles >= this.rxAt) { this.rx = this.rxq.shift(); this.rxAt = cpu.cycles + this.byteT; }
      const line = (this.rx != null && (this.cmd & 4)) || (this.txReady() && (this.cmd & 1));
      if (line && !this.nmiLine) cpu.nmi();
      this.nmiLine = !!line;
    }
  }
  /** Run until nothing is waiting to come in and nothing has gone out for `quiet` T-states. */
  settle({ quiet = 400000, limit = 200_000_000 } = {}) {
    const start = this.cpu.cycles;
    let last = this.sent.length, lastAt = this.cpu.cycles;
    while (this.cpu.cycles - start < limit) {
      this.run(20000);
      if (this.sent.length !== last) { last = this.sent.length; lastAt = this.cpu.cycles; }
      if (!this.rxq.length && this.rx == null && this.cpu.cycles - lastAt >= quiet) return true;
    }
    return false;
  }
  boot(t = 40_000_000) { this.run(t); return this; }
}
