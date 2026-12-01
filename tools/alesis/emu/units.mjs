// The Alesis effects units as the emulator runs them: each unit's EPROM image (re/fx/<unit>/, not in git) and its
// board as its own code addresses it. Only what the firmware needs to boot, show its display and talk MIDI is modelled;
// the DSP is a register file that answers the status bits the code waits for (it plays no sound).
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TextLcd } from './board.mjs';
import { QV_UNITS } from './qv_units.mjs';
import { QV2_UNITS } from './qv2_units.mjs';
import { INTELLIFEX_UNITS } from '../../rocktron/intellifex_emu.mjs';
import { EFX10_UNITS } from '../../viscount/efx10_emu.mjs';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/**
 * Wedge W1 v1.02 (64 KB, 8031 at 12 MHz; addresses from the image):
 *   0000-000F  DSP registers (MOVX with DPH 0 / P2 0): 04 / 05 data and latch, 07 written before 13C8 waits for
 *              register 0B bit 0 to change (the DSP's sample frame), 0B bit 7 busy (1659 waits while set)
 *   2000 / 2001  display controller command / data (HD44780 style: 38 0C 01 at 05D2; the text line at 00h, 0683;
 *              the segment patterns at 40h)
 *   4000       panel latch (0308 writes IRAM 20h; keys come back on P3.2-P3.5, all high = none pressed)
 *   6000       output latch (0432)
 *   A000-BFFF  RAM (8 KB, battery backed: A3FD / A3FE = CE BA marks it initialised, 0160)
 *   P1         the slider converter (11B0): P1.6 low resets a ramp, each P1.5 pulse steps it; P1.0-P1.3 go low
 *              when it passes slider A-D, P1.4 when it ends. The sliders stand still (nobody moves them).
 */
/** Slider converter pins: P1.6 low resets the ramp, each P1.5 rising edge steps it; sliders at 1/2 of 512 steps. */
function ramp(b) {
  const n = b.rampAt;
  let v = b.cpu.sfr[0x10];
  if (n > (b.sliders?.[0] ?? 256)) v &= ~0x01;
  if (n > (b.sliders?.[1] ?? 256)) v &= ~0x02;
  if (n > (b.sliders?.[2] ?? 256)) v &= ~0x04;
  if (n > (b.sliders?.[3] ?? 256)) v &= ~0x08;
  if (n > 512) v &= ~0x10;
  return v;
}

/**
 * The Wedge / MIDIVerb 4 board: o.dsp = base of the DSP registers (16 of them), o.lcd = display controller
 * command address (data at + 1), o.latches = [[mask, value], ...] output latches, o.ram = RAM ranges.
 */
function wedgeFamily(o) {
  return {
    ...o,
    init(b) { b.dsp = new Uint8Array(16); b.frame = 0; b.lcd = new TextLcd(); b.latch = {}; b.p1 = 0xff; b.rampAt = 0; },
    save: (b) => ({ dsp: b.dsp, frame: b.frame, dd: b.lcd.ddram, addr: b.lcd.addr, p1: b.p1, rampAt: b.rampAt }),
    load(b, s) { b.dsp.set(s.dsp); b.frame = s.frame; b.lcd.ddram.set(s.dd); b.lcd.addr = s.addr; b.p1 = s.p1; b.rampAt = s.rampAt; },
    xread(b, a) {
      if ((a & 0xff00) === o.dsp) {
        const r = a & 0x0f;
        if (o.status) return o.status(b, r);
        if (r === 0x0b) { b.frame ^= 1; return (b.dsp[r] & 0x7e) | b.frame; }
        return b.dsp[r];
      }
      if ((a & 0xff00) === o.lcd) return 0;
      return undefined;
    },
    xwrite(b, a, v) {
      if ((a & 0xff00) === o.dsp) { b.dsp[a & 0x0f] = v; return true; }
      if ((a & 0xff00) === o.lcd) { if (a & 1) b.lcd.data(v); else b.lcd.command(v); return true; }
      for (const [mask, at] of o.latches) if ((a & mask) === at) { b.latch[at] = v; return true; }
      return false;
    },
    sfrRead: (b, a, rmw) => (a === 0x90 && !rmw ? ramp(b) : undefined),
    sfrWrite(b, a, v) {
      if (a === 0x90) {
        if (!(v & 0x40) && (b.p1 & 0x40)) b.rampAt = 0;
        if (!(b.p1 & 0x20) && (v & 0x20)) b.rampAt++;
        b.p1 = v;
      }
    },
    text: (b) => b.lcd.text(0, 24),
  };
}

const wedge = wedgeFamily({
  name: 'Wedge W1 v1.02',
  file: 're/fx/alesis-wedge/fw/wedge_v102.bin',
  check: (d) => String.fromCharCode(...d.subarray(0x75, 0x81)) === 'ALESIS WEDGE',
  ram: [[0xa000, 0xc000]],
  mainLoop: 0x01be,
  dsp: 0x0000, lcd: 0x2000, latches: [[0xe000, 0x4000], [0xe000, 0x6000]],
});

/**
 * MIDIVerb 4 v1.04 (64 KB, the Wedge's board family; addresses from the image):
 *   2000-3FFF  RAM (8 KB: transmit ring 2000, receive ring 2100 (F8 clocks stored with a time stamp), variables
 *              22xx, edit buffer 22CC, user bank 2500)
 *   8000 / 8001  display controller command / data (the Wedge's LCD)
 *   9000-900F  DSP registers; 900E reads the status: bit 1 busy (DA2C waits while set), bits 3 and 4 ready (DA5E
 *              waits for both)
 */
const midiverb4 = wedgeFamily({
  name: 'MIDIVerb 4 v1.04',
  file: 're/fx/alesis-midiverb4/fw/midiverb iv 1.04 firmware.bin',
  check: (d) => String.fromCharCode(...d.subarray(0xaec8, 0xaed9)) === 'ALESIS MIDIVERB 4',
  ram: [[0x2000, 0x4000]],
  mainLoop: 0x01cb,
  dsp: 0x9000, lcd: 0x8000, latches: [],
  status: (b, r) => (r === 0x0e ? 0x18 : b.dsp[r]),
});

/** MIDIVerb 4 v1.03: the same board and RAM layout, the code moved (the editor follows v1.04; checked on both). */
const midiverb4v103 = {
  ...midiverb4,
  name: 'MIDIVerb 4 v1.03',
  file: 're/fx/alesis-midiverb4/fw/Alesis MIDIVerb 4 v103 EPROM Firmware.BIN',
  check: (d) => String.fromCharCode(...d.subarray(0xaf7d, 0xaf8e)) === 'ALESIS MIDIVERB 4',
};

/**
 * A 24C02-style serial EEPROM (256 bytes, device address A0h) on two port pins, as the Microverb 4 drives it
 * (start AD7B, stop AD92, byte out AE19, acknowledge AD D5, byte in ADF7, acknowledge polling ADB3): a write
 * cycle takes `busy` machine cycles after the stop, while it answers no address (no acknowledge).
 */
export class I2cEeprom {
  constructor(size = 256, busy = 5000) { this.mem = new Uint8Array(size).fill(0xff); this.size = size; this.busy = busy; this.reset(); this.busyUntil = 0; this.writes = 0; }
  reset() { this.mode = 'idle'; this.r = 0; this.byte = 0; this.out = 1; this.addr = this.addr ?? 0; this.scl = 1; this.sda = 1; this.pending = []; this.masterAck = false; this.cur = 0xff; }
  line() { return this.sda & this.out; }
  /** The master's pins changed (scl / sda = its output latches); now = the CPU cycle count. */
  set(scl, sda, now) {
    const oldLine = this.line(), oldScl = this.scl;
    this.sda = sda;
    if (oldScl && scl) {
      const nl = this.line();
      if (oldLine && !nl) { this.mode = 'addr'; this.r = 0; this.byte = 0; this.out = 1; this.pending = []; } // START
      else if (!oldLine && nl) { this.stop(now); } // STOP
    }
    this.scl = scl;
    if (!oldScl && scl) this.rise();
    else if (oldScl && !scl) this.fall(now);
  }
  stop(now) {
    if (this.mode === 'write' || this.pending.length) {
      for (const [a, v] of this.pending) { this.mem[a] = v; this.writes++; }
      if (this.pending.length) this.busyUntil = now + this.busy;
    }
    this.pending = [];
    this.mode = 'idle'; this.out = 1;
  }
  rise() {
    if (this.mode === 'idle') return;
    this.r++;
    if (this.mode === 'read') { if (this.r === 9) this.masterAck = this.line() === 0; return; }
    if (this.r <= 8) this.byte = ((this.byte << 1) | this.line()) & 0xff;
  }
  fall(now) {
    if (this.mode === 'idle') return;
    if (this.mode === 'read') {
      if (this.r < 8) this.out = (this.cur >> (7 - this.r)) & 1;
      else if (this.r === 8) this.out = 1;
      else if (this.r === 9) {
        if (this.masterAck) { this.addr = (this.addr + 1) % this.size; this.cur = this.mem[this.addr]; this.r = 0; this.out = this.cur >> 7; } else { this.mode = 'done'; this.out = 1; }
      }
      return;
    }
    if (this.mode === 'done') return;
    if (this.r === 8) {
      // the byte is in: acknowledge it (or not: another device address, or a write cycle still running)
      let ack = true;
      if (this.mode === 'addr') { ack = (this.byte & 0xfe) === 0xa0 && now >= this.busyUntil; this.rw = this.byte & 1; }
      else if (this.mode === 'word') this.addr = this.byte % this.size;
      else if (this.mode === 'write') { this.pending.push([this.addr, this.byte]); this.addr = (this.addr & ~7) | ((this.addr + 1) & 7); }
      this.out = ack ? 0 : 1;
      if (!ack) this.mode = 'done';
    } else if (this.r === 9) {
      this.out = 1; this.r = 0; this.byte = 0;
      if (this.mode === 'addr') {
        this.mode = this.rw ? 'read' : 'word';
        if (this.rw) { this.cur = this.mem[this.addr]; this.out = this.cur >> 7; }
      } else if (this.mode === 'word') this.mode = 'write';
    }
  }
}

/**
 * Microverb 4 C4C v1.02 (64 KB, an 8032: its variables and receive ring (52h-69h) are in the internal RAM; no
 * external RAM):
 *   9000-900F  DSP registers (900E status as on the MIDIVerb 4)
 *   8000-80FF  the LED (the digits are kept in IRAM 7Eh / 7Dh / 7Ch, bit 7 = decimal point, font AF7E)
 *   P3.5 / P3.4  serial EEPROM clock / data (I2cEeprom above; P1.1 / P1.0 on the C4 board): the 100 user programs,
 *              two bytes each at 2n / 2n + 1,
 *              and FE / FF = BE BA when initialised (00FA; otherwise the reset at 008B writes the table C1A2)
 *   P1.7 / P1.4  the two buttons, P3.2 / P3.3 the knob (all high: nothing pressed or turned)
 */
function microverbBoard(o) {
  const port = o.i2c[0], scl = o.i2c[1], sda = o.i2c[2];
  return {
    ram: [],
    mainLoop: 0x014d,
    ...o,
    init(b) { b.dsp = new Uint8Array(16); b.ee = new I2cEeprom(); b.led = {}; b.rampAt = 0; b.knobLatch = 0; },
    save: (b) => ({ dsp: b.dsp, mem: b.ee.mem, addr: b.ee.addr }),
    load(b, s) { b.dsp.set(s.dsp); b.ee.mem.set(s.mem); b.ee.addr = s.addr; b.ee.reset(); b.ee.busyUntil = 0; },
    xread(b, a) {
      if ((a & 0xff00) === 0x9000) return (a & 0x0f) === 0x0e ? 0x18 : b.dsp[a & 0x0f];
      return undefined;
    },
    xwrite(b, a, v) {
      if ((a & 0xff00) === 0x9000) { b.dsp[a & 0x0f] = v; return true; }
      if ((a & 0xff00) === 0x8000) { b.led[a & 0xff] = v; return true; }
      if (o.knobRamp && (a & 0xff00) === 0x0000) {
        // the C4 knob converter (B2E9): bit 7 high resets the ramp, each rising edge of bit 5 steps it
        if (v & 0x80) b.rampAt = 0;
        else if ((v & 0x20) && !(b.knobLatch & 0x20)) b.rampAt++;
        b.knobLatch = v;
        return true;
      }
      return false;
    },
    sfrRead(b, a, rmw) {
      if (rmw) return undefined;
      if (a === port) {
        const v = b.cpu.sfr[port - 0x80];
        return (v & ~(1 << sda)) | (b.ee.line() << sda);
      }
      if (o.knobRamp && a === 0xb0) {
        // P3.2 / P3.3: knob A / B passed (both at the middle), P3.4: the ramp ended
        let v = b.cpu.sfr[0x30];
        if (b.rampAt > 128) v &= ~0x0c;
        if (b.rampAt > 256) v &= ~0x10;
        return v;
      }
      return undefined;
    },
    sfrWrite(b, a, v) { if (a === port) b.ee.set((v >> scl) & 1, (v >> sda) & 1, b.cpu.cycles); },
    busy: (b) => b.cpu.cycles < b.ee.busyUntil,
    text: (b) => [0x7e, 0x7d, 0x7c].map((r) => b.cpu.iram[r].toString(16).padStart(2, '0')).join(' '),
  };
}
const isMicroverb4 = (d) => d.length === 65536 && d[0x00b2] === 0x75 && String.fromCharCode(...d.subarray(0x52, 0x5e)) === 'David Simpao';

const microverb4 = microverbBoard({
  name: 'Microverb 4 C4C v1.02',
  file: 're/fx/alesis-microverb4/fw/alesis_microverb4_c4c_v1-02.bin',
  check: isMicroverb4,
  i2c: [0xb0, 5, 4],
});

/** Microverb 4 C4 v1.01 (the M4 DSP board): the same SysEx code at other addresses, receive ring 52h-67h, the serial
 *  EEPROM on P1.1 (clock) / P1.0 (data), the two knobs through a ramp converter (latch 00xx, P3.2 / P3.3, end P3.4). */
const microverb4c4 = microverbBoard({
  name: 'Microverb 4 C4 v1.01',
  file: 're/fx/alesis-microverb4/fw/alesis_microverb4_c4_v1-01.bin',
  check: isMicroverb4,
  i2c: [0x90, 1, 0],
  knobRamp: true,
});

/**
 * A 2816-type parallel EEPROM (2 KB): a write starts a write cycle of `busy` machine cycles; until it ends a read
 * returns the complement of bit 7 of the byte written (DATA polling) and further writes are lost.
 */
export class ParallelEeprom {
  constructor(size = 0x800, busy = 5000) { this.mem = new Uint8Array(size).fill(0xff); this.size = size; this.busy = busy; this.busyUntil = 0; this.last = 0; this.writes = 0; this.lost = 0; }
  read(a, now) { return now < this.busyUntil ? (~this.last & 0x80) : this.mem[a % this.size]; }
  write(a, v, now) {
    if (now < this.busyUntil) { this.lost++; return; }
    this.mem[a % this.size] = v; this.last = v; this.busyUntil = now + this.busy; this.writes++;
  }
}

/**
 * MIDIVerb III v1.01 / v1.00 (32 KB, 8031; addresses from the v1.01 image):
 *   0000-07FF  the EEPROM (2816 type: 0000-06D5 the data a dump carries, 06D6 / 06D7 = E6 3A when initialised;
 *              0075 polls 06D6 until it reads E6 again after each write)
 *   4000-47FF  RAM (41xx the all-data receive buffer, 42xx the MIDI receive ring, 44xx the work copy of EEPROM 06xx)
 *   6000-60FF  the DSP's program / coefficient RAM (written only); P3.4 selects its half, and P3.5 follows P3.4 once
 *              the DSP has switched (1267 waits for it)
 *   6800 / 7000  output latches (the LED digits come from IRAM 28h-2Ah)
 *   P1         the key matrix (P1.7-P1.4 drive, P1.3-P1.0 read: all high, nothing pressed)
 */
function midiverb3Board(o) {
  return {
    ram: [[0x4000, 0x4800]],
    mainLoop: o.mainLoop,
    ...o,
    init(b) { b.ee = new ParallelEeprom(); b.latch = {}; b.restarts = 0; },
    save: (b) => ({ mem: b.ee.mem }),
    load(b, s) { b.ee.mem.set(s.mem); b.ee.busyUntil = 0; b.ee.writes = 0; b.ee.lost = 0; },
    xread(b, a) { return a < 0x800 ? b.ee.read(a, b.cpu.cycles) : undefined; },
    xwrite(b, a, v) {
      if (a < 0x800) { b.ee.write(a, v, b.cpu.cycles); return true; }
      if ((a & 0xff00) === 0x6000) return true;
      if ((a & 0xf800) === 0x6800 || (a & 0xf800) === 0x7000) { b.latch[a & 0xf800] = v; return true; }
      return false;
    },
    sfrRead(b, a, rmw) {
      if (a !== 0xb0 || rmw) return undefined;
      const v = b.cpu.sfr[0x30];
      return (v & ~0x20) | ((v & 0x10) << 1);
    },
    busy: (b) => b.cpu.cycles < b.ee.busyUntil,
    text: (b) => [0x2a, 0x29, 0x28].map((r) => b.cpu.iram[r].toString(16).padStart(2, '0')).join(' '),
  };
}
const midiverb3 = midiverb3Board({
  name: 'MIDIVerb III v1.01',
  file: 're/fx/alesis-midiverb3/mv3v101.bin',
  check: (d) => d.length === 32768 && d[0x3018] === 0xb4 && d[0x3019] === 0x03,
  mainLoop: 0x01af,
  bootCycles: 60e6,
});

/** MIDIVerb III v1.00: 502 bytes differ from v1.01 (the version digit, the SysEx receiver moved, the dump sender);
 *  the same board, main loop and serial interrupt. */
const midiverb3v100 = midiverb3Board({
  name: 'MIDIVerb III v1.00',
  file: 're/fx/alesis-midiverb3/mv3v100.bin',
  check: (d) => d.length === 32768 && d[0x3018] === 0xb4 && d[0x3019] === 0x03,
  mainLoop: 0x01af,
  bootCycles: 60e6,
});

export const UNITS = { wedge, midiverb4, midiverb4v103, microverb4, microverb4c4, midiverb3, midiverb3v100, ...QV_UNITS, ...QV2_UNITS, ...INTELLIFEX_UNITS, ...EFX10_UNITS };

export const present = (key) => existsSync(join(ROOT, UNITS[key].file));
export function image(key) {
  const u = UNITS[key];
  const d = new Uint8Array(readFileSync(join(ROOT, u.file)));
  if (!u.check(d)) throw new Error(`${u.file} is not the ${u.name} image`);
  return d;
}
