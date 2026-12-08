// A Sequential Circuits Six-Trak board around the JS Z80 (tools/art/emu/z80.mjs), enough to run its OS's MIDI side:
// ROM 0000-3FFF, RAM 4000-5FFF, the 6850 ACIA on NMI (status / receive data read at E000 / E001, control / transmit
// data written at 6000 / 6001; docs/devices/sequential-six-trak-handoff.md), the RST 38h timer, ports 00-0F answered
// with idle values (panel, keyboard, voice hardware).
//
//   const b = new SixTrak(rom); b.run(t); b.send([...bytes]); b.run(t); b.takeSent() -> bytes
import { Z80 } from '../art/emu/z80.mjs';

const RDRF = 0x01, TDRE = 0x02, IRQ = 0x80;
const BYTE_T = 1280; // one MIDI byte (320 us) at 4 MHz
const TIMER_T = 8000; // the RST 38h timer period (2 ms at 4 MHz; the OS re-arms it on port 2)

export class SixTrak {
  constructor(rom, { ports = {} } = {}) {
    this.rom = Uint8Array.from(rom.subarray ? rom.subarray(0, 0x4000) : rom.slice(0, 0x4000));
    this.ram = new Uint8Array(0x2000);
    this.cr = 0; this.sr = TDRE; this.rdr = 0;
    this.sent = []; this.rxq = []; this.rxAt = 0; this.txDoneAt = 0;
    this.nmiLine = false; this.timerAt = TIMER_T; this.timer = false; this.lastInts = 0;
    this.ports = ports; this.outs = new Map(); this.unknown = new Map();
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
    if (a < 0x4000) return this.rom[a];
    if (a < 0x6000) return this.ram[a - 0x4000];
    if (a === 0xe000) return this.status();
    if (a === 0xe001) { this.sr &= ~RDRF; return this.rdr; }
    this.note('r', a);
    return 0xff;
  }
  write(a, v) {
    if (a >= 0x4000 && a < 0x6000) { this.ram[a - 0x4000] = v; return; }
    if (a === 0x6000) { this.cr = v; return; }
    if (a === 0x6001) { this.sent.push(v); this.sr &= ~TDRE; this.txDoneAt = this.cpu.cycles + BYTE_T; return; }
    this.note('w', a);
  }
  input(p) { return p in this.ports ? (typeof this.ports[p] === 'function' ? this.ports[p](this) : this.ports[p]) : 0xff; }
  output(p, v) { this.outs.set(p, v); if (p === 0x02) this.timer = false; }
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
    while (cpu.cycles < end) {
      cpu.step();
      if (cpu.ints !== this.lastInts) { this.lastInts = cpu.ints; this.timer = false; }
      if (cpu.cycles >= this.timerAt) { this.timer = true; this.timerAt += TIMER_T; }
      if (!(this.sr & TDRE) && cpu.cycles >= this.txDoneAt) this.sr |= TDRE;
      if (this.rxq.length && !(this.sr & RDRF) && cpu.cycles >= this.rxAt) { this.rdr = this.rxq.shift(); this.sr |= RDRF; this.rxAt = cpu.cycles + BYTE_T; }
      const line = !!(this.status() & IRQ);
      if (line && !this.nmiLine) cpu.nmi();
      this.nmiLine = line;
    }
  }
  /** Run until the receive queue is empty and the board has been idle on the transmit side for `quiet` T-states. */
  settle({ quiet = 400000, limit = 200_000_000 } = {}) {
    const start = this.cpu.cycles;
    let lastTx = this.cpu.cycles, n = this.sent.length;
    while (this.cpu.cycles - start < limit) {
      this.run(20000);
      if (this.sent.length !== n) { n = this.sent.length; lastTx = this.cpu.cycles; }
      if (!this.rxq.length && this.cpu.cycles - lastTx > quiet) break;
    }
  }
  ramAt(a, n) { return this.ram.slice(a - 0x4000, a - 0x4000 + n); }
}
