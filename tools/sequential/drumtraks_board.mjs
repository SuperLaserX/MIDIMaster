// The Sequential Circuits Drumtraks (Model 400) board around the JS Z80 (sixtrak_board.mjs's SciBoard), enough to run
// its OS v0.5 (8 KB at 0000; RAM 2000-3FFF, battery backed): the 6850 ACIA on NMI (status / receive data read at
// E000 / E001, control / transmit data written at C000 / C001), the panel's switch matrix (the row written to port E4
// with bit 3 as the strobe, six columns read on port 20; idle 0, nothing pressed), port 40 (footswitches and the
// cassette input, idle high), port FE (the 8253 counter the knobs are timed with). RST 38h is the clock: the internal
// tempo oscillator when port F4 bit 0 is set (the 8253 at 2 MHz: counter 0 divides by 417 (FC), counter 1 by the tempo
// number + 24 (FD); 48 interrupts a quarter note, 100 BPM at the power-on tempo 36), else CLK IN (not modelled). MIDI
// clock (F8) drives playback after a MIDI Start (the manual's "400 MIDI IMPLEMENTATION", December 1983).
//
//   const b = new Drumtraks(rom); b.boot(); b.send([...]); b.settle(); b.takeSent()
//   b.press = [row, bit] holds a panel switch: the row as written to port E4 (9-14), the bit of port 20 (0-5)
//     9: SELECT SONG FUNCTIONS 0, SELECT PATTERN FUNCTIONS 1, RUN/STOP 4, ENTER 5; 10: BASS 0, ACCENT 1, TEMPO
//     SLOWER / FASTER 2 / 3; 11: drums 1-6; 12: drums 7-12; 13: keys 0-5; 14: keys 6-9, INC 4, DEC 5
import { SciBoard } from './sixtrak_board.mjs';

export const DRUMTRAKS = {
  romSize: 0x2000,
  acia: { ctrl: 0xc000, txd: 0xc001, stat: 0xe000, rxd: 0xe001 },
  timer: {},
  // the OS's MIDI input ring: 2080-20BF, written by the NMI (pointer 2064), read by 0D87 (pointer 2065)
  rxPending: (b) => (b.mem[0x2064] - b.mem[0x2065]) & 0x3f,
};
export const KEYS = {
  song: [9, 0], pattern: [9, 1], run: [9, 4], enter: [9, 5], accent: [10, 1], faster: [10, 2], slower: [10, 3],
  inc: [14, 4], dec: [14, 5],
  digit: (n) => (n < 6 ? [13, n] : [14, n - 6]),
  drum: (d) => (d === 0 ? [10, 0] : d <= 6 ? [11, d - 1] : [12, d - 7]),
};
const T_PER_DIV = 834; // T-states (4 MHz) per count of counter 1: 2 x 417

export class Drumtraks extends SciBoard {
  constructor(rom, opts = {}) {
    super(rom, { ...DRUMTRAKS, timer: {} }, opts);
    this.press = null; this.held = [];
    const self = this;
    this.ports[0x20] = () => {
      const row = (self.outs.get(0xe4) ?? 0) & 0x0f;
      let v = 0;
      for (const k of [self.press, ...self.held]) if (k && k[0] === row) v |= 1 << k[1];
      return v;
    };
    this.ports[0x40] = 0xff;
  }
  output(p, v) {
    super.output(p, v);
    if (p === 0xfd) { this.cfg.timer.period = T_PER_DIV * (v || 256); this.restartClock(); }
    if (p === 0xf4) {
      // bit 3 gates the ACIA's interrupt to NMI: the NMI handler pulses it (0086) so an ACIA still asking (a byte
      // received while one was sent) makes a new edge
      this.nmiOpen = !(v & 0x08);
      this.restartClock();
    }
  }
  /** The internal clock runs while port F4 bit 0 selects it. */
  restartClock() {
    const on = ((this.outs.get(0xf4) ?? 0) & 1) && this.cfg.timer.period;
    if (!on) { this.timerAt = Infinity; return; }
    if (this.timerAt === Infinity) this.timerAt = this.cpu.cycles + this.cfg.timer.period;
  }
  run(t) {
    // the period is read when each run starts (SciBoard): keep runs short enough for tempo changes to land
    const end = this.cpu.cycles + t;
    while (this.cpu.cycles < end) super.run(Math.min(40000, end - this.cpu.cycles));
  }
  /** Power on: run until the OS has set the ACIA up (control 95h: receive interrupts on) and gone idle. */
  boot() {
    for (let k = 0; k < 200 && this.cr !== 0x95 && this.cr !== 0xb5; k++) this.run(200_000);
    this.settle({ quiet: 400000 });
    this.takeSent();
    return this;
  }
  /** The battery-backed memory the dump carries (2200-3FFF). */
  memory() { return this.mem.slice(0x2200, 0x4000); }
  /** A switch held for t T-states, then released for t. */
  tap(row, bit, t = 400000) { this.press = [row, bit]; this.run(t); this.press = null; this.run(t); }
}
