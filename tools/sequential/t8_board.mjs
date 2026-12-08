// The Prophet-T8's main (Z80) board around the JS Z80 (tools/art/emu/z80.mjs), enough to run its 3.6 MAIN ROM's MIDI
// side: ROM 0000-1FFF, RAM everywhere else but the UART, the 2651 USART at C000-C007 on NMI, RST 38h from a fixed
// timer, I/O ports answered with idle values. The Z8002 "Final" processor is not run: the shared RAM (E000-E7FF)
// is plain RAM here, and E054 bit 5 (the Final processor's handshake: set when it has started, awaited at reset;
// awaited clear before the main loop) reads set until the reset wait (0x0026) has seen it; the mailbox flags E054 bit 3
// (a message posted at E056, 0x111C) and E055 bit 1 (0x182B) are cleared 2000 T after they are set, as the Final
// processor takes them. At reset the Z80
// copies 268 bytes from E780 to 6680 and runs them (its setup: the MIDI rings, the 2651's mode, then 0x00B5): the
// Final processor puts them there from its ROM (the MSB / LSB pair interleaved, bytes 0x13E2-0x14ED); pass that image
// as `final` and the board does the same.
//   2651 as the ROM uses it: read C000 = received byte, C001 = status (bit 0 TxRDY, bit 1 RxRDY), C003 = command;
//   write C004 = byte to send, C007 = command (bit 0 TxEN, bit 2 RxEN). The NMI handler (0x66) reads a byte into
//   the ring at (0x61EE), and while TxEN sends the ring from (0x61E8) to (0x61EA).
//   docs/devices/sequential-prophet-t8.md.
//
//   const b = new T8Board(rom); b.boot(); b.send([...bytes]); b.settle(); b.takeSent() -> bytes
import { Z80 } from '../art/emu/z80.mjs';

const BYTE_T = 1280; // one MIDI byte (320 us) at 4 MHz
// flags the Z80 sets for the Final processor and waits to see cleared (every such wait loop in the ROM): E054 bit 0
// (0x1EE1), bit 1 (0x023A), bit 3 (a message at E056, 0x1122), bit 5 (tune the oscillators, 0x1EA9: power-up and MIDI
// Tune Request), E055 bit 1 (0x182B), bit 2 (0x02A8), E061 bit 4 (0x0221)
const MAILBOX = { 0xe054: 0x2b, 0xe055: 0x06, 0xe061: 0x10 };

export class T8Board {
  constructor(rom, { final = null, byteT = 2000, timerT = 20000, ports = {} } = {}) {
    ports = { 0x02: 0x00, ...ports }; // port 2: the panel's switch row selected on port 12h (active high: idle 0)
    this.mem = new Uint8Array(0x10000);
    this.mem.set(rom.subarray(0, 0x2000));
    if (final) this.mem.set(final.subarray(0x13e2, 0x13e2 + 0x10c), 0xe780);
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
  }
  txReady() { return this.cpu.cycles >= this.txBusyUntil; }
  // TxRDY needs the transmitter enabled (command bit 0), as on the 2651
  status() { return (this.txReady() && this.cmd & 1 ? 1 : 0) | (this.rx != null ? 2 : 0); }
  read(a) {
    if (a === 0xc000) { const v = this.rx ?? 0; this.rx = null; return v; }
    if (a === 0xc001) return this.status();
    if (a === 0xc003) return this.cmd;
    const box = MAILBOX[a];
    if (box && this.mem[a] & box && this.cpu.cycles >= (this.ackAt[a] ?? 0)) this.mem[a] &= ~box; // the Final processor took the message
    if (a === 0xe054 && !this.finalSeen) { if (this.cpu.pc >= 0x26 && this.cpu.pc <= 0x2a) this.finalSeen = true; return this.mem[a] | 0x20; } // the Final processor has started
    return this.mem[a];
  }
  write(a, v) {
    if (a < 0x2000) return;
    if (a === 0xc004) { this.sent.push(v); this.txBusyUntil = this.cpu.cycles + BYTE_T; return; }
    if (a === 0xc007 || a === 0xc003) { this.cmd = v; return; }
    if (MAILBOX[a] && v & MAILBOX[a] && !(this.mem[a] & MAILBOX[a])) this.ackAt[a] = this.cpu.cycles + 2000;
    this.mem[a] = v;
  }
  send(bytes) { this.rxq.push(...bytes); }
  takeSent() { const s = this.sent; this.sent = []; return s; }
  run(t) {
    const cpu = this.cpu, end = cpu.cycles + t;
    while (cpu.cycles < end) {
      cpu.step();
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
