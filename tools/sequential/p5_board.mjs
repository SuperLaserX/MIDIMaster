// Sequential Circuits Prophet-5 Rev 3.0 CPU board (PCB 3) around the JS Z80 (tools/art/emu/z80.mjs), enough to run its
// OS V8.1 (3 x 2708 at 0000-0BFF; re/sequential/prophet-5/work/p5_v81.bin) with its panel, program memory, voice
// latches, CV refresh and cassette interface. The map follows MAME's prophet5.cpp (from the Rev 3.0 technical manual):
//
//   memory  0000-0BFF ROM (mirror 8000); 0C00-0FFF the 1 KB program memory, read; 8C00-8FFF the same memory, written
//           only while the back-panel RECORD ENABLE switch is up (else a write is a read); 1000-13FF RAM (mirror 9000);
//           1800-1803 the 8253 (tuning counters; mirror).
//   in      01 the switch row chosen on port 10 (rows 0-2 the program switches, 3 the program buttons 1-8, 4 RECORD,
//           BANK SELECT, A-440, TUNE, TO CASS, FROM CASS, -, PRESET; 8-15 the keyboard); 02 bit 0 CASSETTE IN, 1 the
//           release footswitch, 2 the tune flip-flop, 3 gate input connected, 4 RECORD ENABLE, 5 the tune counter;
//           04 the ADC window comparator (bit 0 below, bit 1 above the reference; bit 2 TP301).
//   out     00 / 08 LED drive / sink; 10 switch row; 18 pot mux (bits 0-2 the pot, 3-5 the three muxes' inhibits, low
//           active); 20 misc latch (bit 2 CASSETTE OUT); 28 clear INT; 30 / 31 / 32 the program switch latches
//           (U335 / U334 / U333); 33 the S&H mux address (bits 0-2); 38 the five S&H mux inhibits (low active);
//           39 gates; 3A / 3B the DAC's low / high 7 bits.
//
// Model: pots are numbers 0-127 compared with the DAC's high 7 bits (the OS's tracking ADC settles on them); the tune
// counter output reads 1 (each tuning step runs to the OS's own time-out, so a boot takes about 2 s of emulated time);
// the cassette input follows a function of time (cassetteIn(seconds) -> 0 / 1); every change of CASSETTE OUT is kept
// with its T-state. CVs: the DAC value latched into channel 8 * mux + address whenever a mux is enabled (MAME's CV
// numbering: 0-20 the program CVs FILT ATTACK ... PMOD ENV AMT, 21 UNISON, 22 SEQ OUT, 24-33 oscillators, 34-38 filters).
//
//   const b = new Prophet5(rom, { nvram }); b.boot(); b.press(['RECORD', 'TO CASS']) ...
import { Z80 } from '../art/emu/z80.mjs';

export const CLOCK = 2_500_000; // 5 MHz crystal / 2 (U325)
// switch matrix: name -> [row, bit] (MAME's switch_row_n ports)
export const SWITCHES = {
  'OSC A SQR': [0, 0], 'OSC A SAW': [0, 1], 'OSC A SYNC': [0, 2], 'OSC B SAW': [0, 3], 'OSC B TRI': [0, 4], 'OSC B SQR': [0, 5], 'OSC B KBD': [0, 6], UNISON: [0, 7],
  'PMOD FREQ A': [1, 0], 'PMOD PW A': [1, 1], 'PMOD FILT': [1, 2], 'LFO SAW': [1, 3], 'LFO TRI': [1, 4], 'LFO SQR': [1, 5], 'FILT KBD': [1, 6], RELEASE: [1, 7],
  'WMOD FREQ A': [2, 0], 'WMOD FREQ B': [2, 1], 'WMOD PW A': [2, 2], 'WMOD PW B': [2, 3], 'WMOD FILT': [2, 4], 'OSC B LO': [2, 5],
  PS1: [3, 0], PS2: [3, 1], PS3: [3, 2], PS4: [3, 3], PS5: [3, 4], PS6: [3, 5], PS7: [3, 6], PS8: [3, 7],
  RECORD: [4, 0], 'BANK SELECT': [4, 1], 'A-440': [4, 2], TUNE: [4, 3], 'TO CASS': [4, 4], 'FROM CASS': [4, 5], PRESET: [4, 7],
};
// the program latches' bits (MAME: U335 / U334 / U333 bit handlers; the panel switch of the same row and bit)
export const LATCH_BITS = [
  ['OSC A PULSE', 'OSC A SAW', 'OSC A SYNC', 'OSC B SAW', 'OSC B TRI', 'OSC B PULSE', 'OSC B KBD', 'UNISON (firmware only)'],
  ['PMOD FREQ A', 'PMOD PW A', 'PMOD FILT', 'LFO SAW', 'LFO TRI', 'LFO SQR', 'FILT KBD', 'RELEASE (firmware only)'],
  ['WMOD FREQ A', 'WMOD FREQ B', 'WMOD PW A', 'WMOD PW B', 'WMOD FILT', 'OSC B LO FREQ', '(not connected)', '(not connected)'],
];
// MAME's CV channels 0-20 (prophet5_audio_device: CV_FILT_ATTACK ...) and the pots on mux 2 / 1 / 0 (pot_16-23, 8-15, 0-7)
export const CV_NAMES = ['FILT ATTACK', 'FILT DECAY', 'FILT SUSTAIN', 'FILT RELEASE', 'AMP ATTACK', 'AMP DECAY', 'AMP SUSTAIN', 'AMP RELEASE',
  'FILT CUTOFF', 'FILT ENV AMT', 'MIX OSC B', 'OSC B PW', 'MIX OSC A', 'OSC A PW', 'MIX NOISE', 'FILT RESONANCE', 'GLIDE', 'LFO FREQ',
  'WMOD SRC MIX', 'PMOD OSC B', 'PMOD ENV AMT', 'UNISON', 'SEQ OUT'];
export const POT_NAMES = ['GLIDE', 'LFO FREQ', 'WMOD SRC MIX', 'PMOD OSC B', 'PMOD FILT ENV', 'OSC A FREQ', 'OSC B FREQ', 'OSC B FINE',
  'FILT CUTOFF', 'FILT ENV AMT', 'MIX OSC B', 'OSC B PW', 'MIX OSC A', 'OSC A PW', 'MIX NOISE', 'FILT RESONANCE',
  'FILT ATTACK', 'FILT DECAY', 'FILT SUSTAIN', 'FILT RELEASE', 'AMP ATTACK', 'AMP DECAY', 'AMP SUSTAIN', 'AMP RELEASE'];

export class Prophet5 {
  constructor(rom, { nvram = null, record = true, pots = null, clock = CLOCK } = {}) {
    this.rom = new Uint8Array(0x0c00);
    this.rom.set(rom.subarray(0, 0x0c00));
    this.nv = new Uint8Array(0x400);
    if (nvram) this.nv.set(nvram.subarray(0, 0x400));
    this.ram = new Uint8Array(0x400);
    this.clock = clock;
    this.record = record; // the back-panel RECORD ENABLE switch
    this.pots = pots ? Uint8Array.from(pots) : new Uint8Array(24).fill(64); // MAME pot order (pot_0 ... pot_23)
    this.rows = new Uint8Array(16); // pressed switches per row
    this.row = 0; this.potSel = 0x38; this.dac = 0; this.shAddr = 0;
    this.latch = [0, 0, 0]; this.cv = new Int32Array(40).fill(-1);
    this.misc = 0; this.cassOut = []; this.cassLevel = 0;
    this.cassetteIn = null; // (seconds) -> 0 / 1
    this.pit = new Uint8Array(4);
    this.nvWrites = 0; this.romWrites = 0; this.restarts = 0;
    const self = this;
    this.cpu = new Z80({ read: (a) => self.read(a), write: (a, v) => self.write(a, v), input: (p) => self.input(p & 0xff), output: (p, v) => self.output(p & 0xff, v), irq: () => false });
  }
  get seconds() { return this.cpu.cycles / this.clock; }
  read(a) {
    const x = a & 0x7fff;
    if (x < 0x0c00) return this.rom[x];
    if (x < 0x1000) return this.nv[x - 0x0c00];
    if (x < 0x1400) return this.ram[x - 0x1000];
    if (x >= 0x1800 && x < 0x1c00) return this.pit[x & 3];
    return 0xff;
  }
  write(a, v) {
    const x = a & 0x7fff;
    if (a >= 0x8c00 && a < 0x9000) { if (this.record) { this.nv[a - 0x8c00] = v; this.nvWrites++; } return; }
    if (x >= 0x1000 && x < 0x1400) { this.ram[x - 0x1000] = v; return; }
    if (x >= 0x1800 && x < 0x1c00) { this.pit[x & 3] = v; return; }
    if (x < 0x0c00) this.romWrites++;
  }
  input(p) {
    const q = p & 0x07;
    if (q === 1) return this.rows[this.row] ?? 0; // CSI0: the switch row
    if (q === 2) { // CSI1: misc
      const cin = this.cassetteIn ? (this.cassetteIn(this.seconds) ? 1 : 0) : 1;
      return cin | (1 << 1) | ((this.record ? 1 : 0) << 4) | (1 << 5);
    }
    if (q === 4) { // CSI2: the ADC comparator
      const pot = this.selectedPot();
      if (pot < 0) return 0;
      const ref = (this.dac >> 7) & 0x7f, v = this.pots[pot];
      return v < ref ? 1 : v > ref ? 2 : 0;
    }
    return 0xff;
  }
  selectedPot() {
    const abc = this.potSel & 7, inh = (this.potSel >> 3) & 7;
    for (let m = 0; m < 3; m++) if (!((inh >> m) & 1)) return 8 * m + abc;
    return -1;
  }
  output(p, v) {
    const q = p & 0x3f;
    if (q < 0x30) {
      switch (q & 0x38) {
        case 0x10: this.row = v & 0x0f; return;
        case 0x18: this.potSel = v & 0x3f; return;
        case 0x20: {
          this.misc = v;
          const lvl = (v >> 2) & 1;
          if (lvl !== this.cassLevel) { this.cassLevel = lvl; this.cassOut.push(this.cpu.cycles); }
          return;
        }
        default: return; // LEDs, clear INT
      }
    }
    switch (q & 0x3b) { // CSOH0-7 (mirror 0x04)
      case 0x30: case 0x31: case 0x32: this.latch[q & 3] = v; return;
      case 0x33: this.shAddr = v & 7; return;
      case 0x38: for (let m = 0; m < 5; m++) if (!((v >> m) & 1)) this.cv[8 * m + this.shAddr] = this.dac; return;
      case 0x3a: this.dac = (this.dac & 0x3f80) | (v & 0x7f); return;
      case 0x3b: this.dac = ((v & 0x7f) << 7) | (this.dac & 0x7f); return;
      default: // 0x39 gates
    }
  }
  /** Run for `s` seconds of emulated time. */
  run(s) {
    const end = this.cpu.cycles + Math.round(s * this.clock);
    const cpu = this.cpu;
    while (cpu.cycles < end) { cpu.step(); if (cpu.pc === 0) this.restarts++; } // JP 0: the OS restarts after a tape load / verify
  }
  /** Run until pred() holds (checked every `step` seconds) or `limit` seconds pass; returns whether it held. */
  until(pred, { limit = 60, step = 0.002 } = {}) {
    const end = this.seconds + limit;
    while (this.seconds < end) { this.run(step); if (pred(this)) return true; }
    return false;
  }
  setSwitch(name, on) {
    const [r, bit] = SWITCHES[name];
    if (on) this.rows[r] |= 1 << bit; else this.rows[r] &= ~(1 << bit);
  }
  /** Hold `names` down for `hold` seconds, then release them. */
  press(names, { hold = 0.08, after = 0.08 } = {}) {
    for (const n of [].concat(names)) this.setSwitch(n, true);
    this.run(hold);
    for (const n of [].concat(names)) this.setSwitch(n, false);
    this.run(after);
  }
  /** Power on and run until the OS sits in its main loop (the boot tuning ends). */
  boot({ limit = 30 } = {}) {
    this.cpu.reset();
    this.cpu.sp = 0xffff;
    return this.until((b) => b.inMainLoop(), { limit, step: 0.01 });
  }
  inMainLoop() { const pc = this.cpu.pc; return pc >= 0x025d && pc < 0x02a6; }
  /** The OS's cassette wait loop (083C-0853: after a save or a failed load/verify, flashing until TO / FROM CASS). */
  inCassetteWait() { const pc = this.cpu.pc; return pc >= 0x083c && pc <= 0x0854; }
  ramAt(a, n) { return this.ram.slice(a - 0x1000, a - 0x1000 + n); }
  get bank() { return this.ram[0x90]; }
  get program() { return this.ram[0x91]; }
  /** The edit buffer (0x10E0, 24 bytes) and the live switch bytes (0x1080-0x1082). */
  editBuffer() { return this.ramAt(0x10e0, 24); }
  switchBytes() { return this.ramAt(0x1080, 3); }
}

/** The ROM image of a version: 'v81' (Rev 3.0) or 'v70c' (Rev 2), three 1 KB parts concatenated. */
export function romPath(version = 'v81') {
  return `re/sequential/prophet-5/work/p5_${version}.bin`;
}
