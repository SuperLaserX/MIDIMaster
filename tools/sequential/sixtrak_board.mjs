// Sequential Circuits Z80 boards (Six-Trak, MAX, Multi-Trak, Prophet-600) around the JS Z80 (tools/art/emu/z80.mjs), enough to
// run their OS's MIDI side: ROM from 0000, RAM everywhere else that is not the ACIA, the 6850 ACIA on NMI, the RST 38h
// timer, I/O ports answered with idle values (panel, keyboard, voice hardware).
//
//   Six-Trak: ACIA status / receive data read at E000 / E001, control / transmit data written at 6000 / 6001; the
//     8253 counter 2 on ports 2-3 drives RST 38h (modelled in mode 0 at half the CPU clock: an assumption that sets
//     only how often the voice update runs). docs/devices/sequential-six-trak-handoff.md.
//   MAX: ACIA control / transmit at C000 / C001, status / receive at C002 / C003; RST 38h from a fixed timer the
//     handler acknowledges on ports 1E / 1F (10 ms here, an assumption: at 5 ms the voice update starved the main
//     program), the tuning counter input on 1C, port 4 idle at 0. intdocs/SEQUENTIAL_PLAN.md.
//
//   const b = new SixTrak(rom); b.run(t); b.send([...bytes]); b.settle(); b.takeSent() -> bytes
import { Z80 } from '../art/emu/z80.mjs';

const RDRF = 0x01, TDRE = 0x02, IRQ = 0x80;
const BYTE_T = 1280; // one MIDI byte (320 us) at 4 MHz
const PIT_T = 2; // T-states per count of the Six-Trak's 8253

export const BOARDS = {
  sixtrak: { romSize: 0x4000, acia: { ctrl: 0x6000, txd: 0x6001, stat: 0xe000, rxd: 0xe001 }, timer: { pit: 2 } },
  max: { romSize: 0x4000, acia: { ctrl: 0xc000, txd: 0xc001, stat: 0xc002, rxd: 0xc003 }, timer: { period: 40000, ack: [0x1e, 0x1f] }, ports: { 0x1c: (b) => (b.cpu.cycles >> 10) & 1, 0x04: 0x00 } }, // 1C bit 0: the oscillator the tuning counts (a square wave here)
  // the Multi-Trak: the MAX's ACIA; RST 38h reads its source on port 15 (bit 0 low: a byte on port 17, bit 1: 0x0204, else the timer), acknowledged on
  // ports 0E / 0F (docs/devices/sequential-multi-trak-handoff.md)
  multitrak: { romSize: 0x4000, acia: { ctrl: 0xc000, txd: 0xc001, stat: 0xc002, rxd: 0xc003 }, timer: { period: 40000, ack: [0x0e, 0x0f] }, ports: { 0x15: 0x01, 0x04: 0x00 } }, // 15: bit 0 low = a byte on port 17, bit 1 = the 0x0204 source; 0x01 = the timer
  // the Prophet-600: the Six-Trak's ACIA addresses; 8 KB of ROM; RST 38h from the 8253's counter 0 (ports 0 / 3), reloaded
  // with 10000 by the handler; the switch matrix (port A, the row on port 8) idle at 0 (nothing pressed);
  // port 9 bit 2: the oscillator the tuning counts (a square wave here); bit 4 low (high repeats the tuning of voice 1), the rest high
  // the ACIA's interrupt reaches NMI through port E bit 5 (off while tuning); the NMI handler writes 0 then 0x20 there,
  // which makes a new edge when the ACIA still asks (a byte received while one was being sent)
  // rxPending: the bytes waiting in the OS's 64-byte input ring (3140-317F, written by the NMI at 3182, read at 3183)
  p600: { romSize: 0x2000, acia: { ctrl: 0x6000, txd: 0x6001, stat: 0xe000, rxd: 0xe001 }, timer: { pit: 0 }, nmiGate: { port: 0x0e, mask: 0x20 }, rxPending: (b) => (b.mem[0x3182] - b.mem[0x3183]) & 0x3f, ports: { 0x0a: 0x00, 0x09: (b) => 0xeb | (((b.cpu.cycles >> 9) & 1) << 2) } },
};

export class SciBoard {
  constructor(rom, cfg, { ports = {}, byteT = BYTE_T } = {}) {
    this.cfg = cfg;
    this.byteT = byteT; // T-states between received bytes (1280: back to back at 31250 baud)
    this.mem = new Uint8Array(0x10000);
    this.mem.set(rom.subarray ? rom.subarray(0, cfg.romSize) : rom.slice(0, cfg.romSize));
    this.cr = 0; this.sr = TDRE; this.rdr = 0;
    this.sent = []; this.rxq = []; this.rxAt = 0; this.txDoneAt = 0;
    this.nmiLine = false; this.nmiOpen = !cfg.nmiGate; this.timer = false; this.lastInts = 0; this.pitLow = null;
    this.timerAt = cfg.timer.period ?? Infinity;
    this.ports = { ...(cfg.ports || {}), ...ports }; this.outs = new Map(); this.unknown = new Map();
    const self = this;
    this.cpu = new Z80({
      read: (a) => self.read(a),
      write: (a, v) => self.write(a, v),
      input: (p) => self.input(p & 0xff),
      output: (p, v) => self.output(p & 0xff, v),
      irq: () => self.timer,
    });
  }
  read(a) {
    const A = this.cfg.acia;
    if (a === A.stat) return this.status();
    if (a === A.rxd) { this.sr &= ~RDRF; return this.rdr; }
    return this.mem[a];
  }
  write(a, v) {
    const A = this.cfg.acia;
    if (a === A.ctrl) { this.cr = v; return; }
    if (a === A.txd) { this.sent.push(v); this.sr &= ~TDRE; this.txDoneAt = this.cpu.cycles + BYTE_T; return; }
    if (a < this.cfg.romSize) { this.note('w', a); return; }
    this.mem[a] = v;
  }
  input(p) { return p in this.ports ? (typeof this.ports[p] === 'function' ? this.ports[p](this) : this.ports[p]) : 0xff; }
  output(p, v) {
    this.outs.set(p, v);
    if (this.cfg.nmiGate?.port === p) this.nmiOpen = !!(v & this.cfg.nmiGate.mask);
    const T = this.cfg.timer;
    if (T.pit != null) {
      // the 8253: control word on port 3 (the Six-Trak's 0xB0: counter 2, LSB then MSB, mode 0); the counter on its port
      // (2 on the Six-Trak, 0 on the Prophet-600), reloaded by the handler; mode 0 raises RST 38h when the count runs out
      if (p === 0x03 && (v & 0xc0) === T.pit << 6) { this.pitLow = null; this.timer = false; this.timerAt = Infinity; }
      else if (p === T.pit) {
        if (this.pitLow == null) { this.pitLow = v; this.timer = false; this.timerAt = Infinity; }
        else { const n = this.pitLow | (v << 8); this.pitLow = null; this.timerAt = this.cpu.cycles + (n || 0x10000) * PIT_T; }
      }
    } else if (T.ack?.includes(p)) this.timer = false;
  }
  note(k, a) { const key = `${k}${a.toString(16)}`; this.unknown.set(key, (this.unknown.get(key) || 0) + 1); }
  status() {
    let s = this.sr & ~IRQ;
    if (((this.cr & 0x80) && (s & RDRF)) || ((this.cr & 0x60) === 0x20 && (s & TDRE))) s |= IRQ;
    return s;
  }
  /** Queue MIDI bytes for the ACIA to receive, one per byte time. */
  send(bytes) { this.rxq.push(...bytes); }
  takeSent() { const s = this.sent; this.sent = []; return s; }
  /** Run t T-states. */
  run(t) {
    const end = this.cpu.cycles + t;
    const cpu = this.cpu;
    const period = this.cfg.timer.period;
    while (cpu.cycles < end) {
      cpu.step();
      if (cpu.irqs !== this.lastInts) { this.lastInts = cpu.irqs; this.timer = false; } // the timer's request ends when RST 38h is taken (an NMI leaves it)
      if (cpu.cycles >= this.timerAt) { this.timer = true; this.timerAt = period ? this.timerAt + period : Infinity; }
      if (!(this.sr & TDRE) && cpu.cycles >= this.txDoneAt) this.sr |= TDRE;
      if (this.rxq.length && !(this.sr & RDRF) && cpu.cycles >= this.rxAt) { this.rdr = this.rxq.shift(); this.sr |= RDRF; this.rxAt = cpu.cycles + this.byteT; }
      const line = this.nmiOpen && !!(this.status() & IRQ);
      if (line && !this.nmiLine) cpu.nmi();
      this.nmiLine = line;
    }
  }
  /** Run until the receive queue (and the OS's own input ring, where the board knows it) is empty and the board has
   *  been idle on the transmit side for `quiet` T-states. */
  settle({ quiet = 400000, limit = 200_000_000 } = {}) {
    const start = this.cpu.cycles;
    let lastTx = this.cpu.cycles, n = this.sent.length;
    while (this.cpu.cycles - start < limit) {
      this.run(20000);
      if (this.sent.length !== n) { n = this.sent.length; lastTx = this.cpu.cycles; }
      if (!this.rxq.length && !this.cfg.rxPending?.(this) && this.cpu.cycles - lastTx > quiet) break;
    }
  }
  ramAt(a, n) { return this.mem.slice(a, a + n); }
}

export class SixTrak extends SciBoard {
  constructor(rom, opts) { super(rom, BOARDS.sixtrak, opts); }
}
export class Max extends SciBoard {
  constructor(rom, opts) { super(rom, BOARDS.max, opts); }
}
export class MultiTrak extends SciBoard {
  constructor(rom, opts) { super(rom, BOARDS.multitrak, opts); }
}
export class Prophet600 extends SciBoard {
  constructor(rom, opts) { super(rom, BOARDS.p600, opts); }
}
