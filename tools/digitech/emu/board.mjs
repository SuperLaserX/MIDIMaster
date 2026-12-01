// The DigiTech HD6303 units (DSP-256, DSP-256XL, DSP-128 Plus, MEQ 28 / 14 / 7) as boards around the HD6303 core of
// tools/yamaha/hd6303.mjs: each unit's own EPROM from its reset vector with empty RAM (the firmware initialises it as
// after a battery failure), its on-chip timer interrupt (the display, key and switch scan), its serial port at 31250 baud
// (the SCI clock comes in on P22: RMCR 0Ch) and the I/O its code addresses. This stands in for a hardware check: no unit
// is connected. check_editor.mjs sends the editors' own messages through it.
//
//   const b = unit('dsp256'); exchange(b, bytes, { quiet }) -> messages the unit sent; b.mem; b.press(code)
//
// The E clock is not in the firmware (the SCI runs from an external clock). The delay routines say 1 MHz: the DSP-256's
// S3F0F counts 250 x 4 cycles for each unit of A (1 ms at 1 MHz). One MIDI byte is then 320 cycles; o.clock sets it.
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HD6303, HD6303Error } from '../../yamaha/hd6303.mjs';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/** Find a byte pattern ('C1 20 ?? ..') in an image: the offsets. */
export function find(img, pat, from = 0) {
  const t = pat.split(/\s+/).map((x) => (x === '??' ? -1 : parseInt(x, 16)));
  const out = [];
  for (let i = from; i + t.length <= img.length; i++) {
    let k = 0;
    while (k < t.length && (t[k] < 0 || img[i + k] === t[k])) k++;
    if (k === t.length) out.push(i);
  }
  return out;
}
export const word = (img, a) => (img[a] << 8) | img[a + 1];

/** An HD44780 (command / data writes): enough to read the screen the firmware writes. */
export class Lcd {
  constructor() { this.dd = new Uint8Array(128).fill(0x20); this.addr = 0; this.cg = false; this.cga = 0; this.cgram = new Uint8Array(64); }
  command(v) {
    if (v & 0x80) { this.addr = v & 0x7f; this.cg = false; } else if (v & 0x40) { this.cga = v & 0x3f; this.cg = true; }
    else if (v === 1) { this.dd.fill(0x20); this.addr = 0; this.cg = false; } else if (v === 2 || v === 3) { this.addr = 0; this.cg = false; }
  }
  data(v) {
    if (this.cg) { this.cgram[this.cga] = v; this.cga = (this.cga + 1) & 0x3f; return; }
    this.dd[this.addr & 0x7f] = v; this.addr = (this.addr + 1) & 0x7f;
  }
  line(n, w = 16) { return String.fromCharCode(...this.dd.subarray(n * 0x40, n * 0x40 + w)).replace(/[^\x20-\x7e]/g, '~'); }
}

const CPU_FIELDS = ['a', 'b', 'x', 'sp', 'pc', 'cc', 'cycles', 'waiting', 'sleeping', 'lastPc', 'irq1', 'nmiPending', 'frc', 'ocr', 'tcsr', 'tcsrRead',
  'frcLatch', 'frcWriteHi', 'trcsr', 'rmcr', 'rdr', 'nextRx', 'tdreAt', 'trcsrRead', 'lost'];

export class Board {
  /** image: the EPROM file; m: the unit's model (units.mjs): clock, rom(img) -> [[data, base]], read / write (I/O), init. */
  constructor(image, m) {
    this.image = image;
    this.m = m;
    this.mem = new Uint8Array(0x10000);
    this.isRom = new Uint8Array(0x10000);
    for (const [data, base] of m.rom(image)) { this.mem.set(data, base); this.isRom.fill(1, base, base + data.length); }
    this.isRam = new Uint8Array(0x10000);
    for (const [s, e] of m.ram) this.isRam.fill(1, s, e);
    this.unknown = new Map();
    this.traps = 0;
    this.restarts = 0;
    this.restarting = false;
    this.resetPc = (this.mem[0xfffe] << 8) | this.mem[0xffff];
    this.clock = m.clock ?? 1_000_000;
    this.cpu = new HD6303({ read: (a) => this.read(a), write: (a, v) => this.write(a, v) }, { byteCycles: Math.round(this.clock * 320e-6) });
    m.init?.(this);
  }

  read(a) {
    if (this.isRom[a] || this.isRam[a]) return this.mem[a];
    const v = this.m.read?.(this, a);
    if (v !== undefined) return v & 0xff;
    this.note('r', a);
    return 0xff;
  }
  write(a, v) {
    if (this.isRam[a]) { this.mem[a] = v; return; }
    if (this.isRom[a]) return;
    if (this.m.write?.(this, a, v)) return;
    this.note('w', a);
  }
  note(k, a) { const key = `${k}${a.toString(16).padStart(4, '0')}@${this.cpu.lastPc.toString(16)}`; this.unknown.set(key, (this.unknown.get(key) || 0) + 1); }

  /** One instruction; an illegal opcode takes the HD6303's trap (vector FFEEh) as the chip does. */
  step() {
    const c = this.cpu;
    try { return c.step(); } catch (e) {
      if (!(e instanceof HD6303Error) || !/illegal opcode/.test(e.message)) throw e;
      this.traps++;
      c.pc = c.lastPc;
      c.pushw(c.pc); c.pushw(c.x); c.push(c.a); c.push(c.b); c.push(c.cc);
      c.cc |= 0x10;
      c.pc = c.rw(0xffee);
      c.tick(12);
      return 12;
    }
  }
  /** Run `cycles` (or until stop(board) is true: true then). */
  run(cycles, stop) {
    const c = this.cpu, end = c.cycles + cycles, tick = this.m.tick, reset = this.resetPc;
    while (c.cycles < end) {
      this.step();
      // a restart (the firmware jumps to its reset code): busy until the main loop runs again
      if (c.pc === reset) { this.restarts++; this.restarting = true; } else if (this.restarting && c.pc === this.mainLoop) this.restarting = false;
      if (tick) tick(this);
      if (stop && stop(this)) return true;
    }
    return false;
  }
  ms(n) { this.run(Math.round(this.clock * n / 1000)); }

  save() {
    const c = this.cpu, s = {};
    for (const k of CPU_FIELDS) s[k] = c[k];
    s.ram = c.ram.slice(); s.reg = c.reg.slice(); s.rx = c.rx.slice(); s.tx = c.tx.slice();
    return { cpu: s, mem: this.mem.slice(), unit: structuredClone(this.m.save ? this.m.save(this) : {}) };
  }
  restore(s) {
    const c = this.cpu;
    for (const k of CPU_FIELDS) c[k] = s.cpu[k];
    c.ram.set(s.cpu.ram); c.reg.set(s.cpu.reg); c.rx = s.cpu.rx.slice(); c.tx = s.cpu.tx.slice();
    this.mem.set(s.mem);
    this.restarts = 0; this.restarting = false; this.traps = 0;
    this.m.load?.(this, structuredClone(s.unit));
  }
  /** Bytes a..a+n-1 as the CPU reads them (RAM, internal RAM). */
  ram(a, n) { return Uint8Array.from({ length: n }, (_, i) => this.cpu.read(a + i)); }
  setRam(a, bytes) { for (let i = 0; i < bytes.length; i++) this.cpu.write(a + i, bytes[i]); }
}

/** Split MIDI bytes into messages (SysEx whole, channel messages with running status). */
export function messages(bytes) {
  const out = [];
  let cur = null, status = 0, need = 0;
  for (const x of bytes) {
    if (x === 0xf0) { cur = [x]; continue; }
    if (cur) { if (x >= 0x80 && x !== 0xf7 && x < 0xf8) { cur = null; } else { if (x < 0xf8) cur.push(x); if (x === 0xf7) { out.push(Uint8Array.from(cur)); cur = null; } continue; } }
    if (x >= 0xf8) continue;
    if (x >= 0x80) { status = x; need = (x & 0xf0) === 0xc0 || (x & 0xf0) === 0xd0 ? 1 : 2; out.push([x]); continue; }
    if (!status || !out.length) continue;
    const last = out[out.length - 1];
    if (Array.isArray(last) && last.length <= need && last[0] === status) last.push(x);
    else out.push([status, x]);
  }
  return out.map((m) => Uint8Array.from(m));
}

/**
 * Play bytes into the unit's serial port at MIDI speed and run until it has been quiet for `quiet` cycles after the last
 * byte in or out (and its busy() is false); returns the messages it sent. paced: the next message may come `quiet`
 * cycles after the last byte went in, whatever the unit is doing (as the app paces messages: minGap after each).
 */
export function exchange(b, bytes, { quiet = 300000, max = 400e6, each = null, done = null, paced = false } = {}) {
  const c = b.cpu;
  const t0 = c.tx.length;
  c.midiIn(Array.from(bytes));
  const end = c.cycles + max;
  let last = c.cycles, n = c.tx.length, seen = 0;
  while (c.cycles < end) {
    b.run(2000);
    if (each && c.tx.length !== n) {
      const ms = messages(c.sent(t0)).filter((m) => m[0] !== 0xf0 || m[m.length - 1] === 0xf7);
      for (; seen < ms.length; seen++) each(ms[seen]);
      if (done && done() && !c.rx.length) { b.run(20000); break; }
    }
    const busy = c.rx.length > 0 || (!paced && (c.cycles < c.tdreAt || (c.reg[0x11] & 0x04) || b.m.busy?.(b)));
    if (busy || c.tx.length !== n) { last = c.cycles; n = c.tx.length; continue; }
    if (c.cycles - last >= quiet) break;
  }
  return messages(c.sent(t0));
}

// ======================================================================== units
const at = (p) => join(ROOT, p);

/**
 * DSP-256 / DSP-256XL (64 KB EPROM, 2000-FFFF mapped): RAM 0020-1FFF (8 KB, battery backed) with the HD44780 at 0100
 * (instruction; bit 7 busy) / 0101 (data), the remote / foot controller code on 0200 (bits 0-3, active low: 0Fh none;
 * 0201 low bits read into a lamp byte), the DSP and display latches 0300-0305 inside it. The panel keys (S5F75 / S5FAF in
 * the timer interrupt, every 3000 cycles): 0305 bits 0-3 select one of four columns (table 5F71: 04 02 01 08), whose
 * three keys come back on port 1 bits 5-7 (high = pressed); key code = the bit's place in the 16-bit word
 * col0>>4 + col1 : col2>>4 + col3, plus 1 (S6005). The receive interrupt (60A3) queues bytes in a ring at 0725h (in 8Bh,
 * out 85h; 101 slots in the DSP-256, whose last is the 42h buffer's first byte, 100 at 0727h in the XL); a full ring
 * shows a message, waits for a key and restarts, so does an overrun or framing error (27DBh / 27FBh).
 */
function dsp256(file) {
  return {
    file,
    clock: 1_000_000,
    rom: (img) => [[img.subarray(0x2000), 0x2000]],
    ram: [[0x0020, 0x0100], [0x0102, 0x0200], [0x0202, 0x0300], [0x0306, 0x2000]],
    init(b) {
      const img = b.image;
      const cols = find(img, 'CE ?? ?? 3A A6 00 84 0F F6');  // S5F9D: the column table
      b.colTable = Array.from(img.subarray(word(img, cols[0] + 1), word(img, cols[0] + 1) + 4));
      b.lcd = new Lcd();
      b.out = new Uint8Array(6);
      b.held = new Set();
      b.foot = 0x0f; // the remote switch code on 0200 bits 0-3, active low: 0Fh = none (S4809: code = ~input & 0Fh)
      b.cpu.regRead[0x02] = (c) => {
        const col = b.colTable.indexOf(b.out[5] & 0x0f);
        let bits = 0;
        for (const k of b.held) if (((k - 1) >> 2) === col) bits |= 1 << (4 + ((k - 1) & 3));
        return (c.reg[0x02] & 0x1f) | (bits & 0xe0);
      };
      // the receive ring and the restart messages: found in the receive interrupt / queue routine
      const q = find(img, 'CC ?? ?? D3 ?? 18 32 A7 00')[0];
      b.ring = { base: word(img, q + 1), in: img[q + 4] };
      const o = find(img, 'DC ?? 93 ?? 27 03 BD')[0];  // S3E75: ldd out / subd in / beq
      b.ring.out = img[o + 1];
      const full = find(img, 'DC ?? 93 ?? 26 10 CE ?? ??')[0];
      b.ring.fullMsg = word(img, full + 7);
      const err = find(img, '85 40 27 17 CE ?? ?? 85 80 27 03 CE ?? ??')[0];
      b.errMsg = [word(img, err + 5), word(img, err + 12)];
      b.mainLoop = find(img, 'BD ?? ?? BD ?? ?? BD ?? ?? 20 F5')[0];
      // the program loaded (S4E20): its 22 bytes (edit buffer) and its title, as tools/digitech/dsp256_fw.py finds them
      const ld = find(img, 'C1 7F 23 0A C0 80 86 16 3D C3 ?? ?? 20 06 86 16 3D C3 ?? ?? DD C0 CC ?? ??')[0];
      const tt = find(img, 'C0 80 86 10 3D C3 ?? ?? 20 06 86 10 3D C3 ?? ?? 18 3C DF C0 CE ?? ??')[0];
      b.at = { edit: word(img, ld + 23), title: word(img, tt + 21) };
      b.waitKey = find(img, '7F 00 83 96 83 27 FC 4F 5F 97 83')[0] + 3; // S43D6: a message waits for any key
    },
    // from reset with empty RAM: the battery check (55h fill at 1F25h) fails, its message waits for a key, then the
    // factory initialisation (42F7h) and the main loop
    boot(b) {
      const seen = { wait: 0 };
      if (!b.run(20e6, () => b.cpu.pc === b.waitKey)) throw new Error('no battery message');
      seen.screen = [b.lcd.line(0), b.lcd.line(1)];
      b.press(2);
      if (!b.run(40e6, () => b.cpu.pc === b.mainLoop)) throw new Error('no main loop');
      b.ms(1000);
      b.bootScreen = seen.screen;
    },
    save: (b) => ({ lcd: { dd: b.lcd.dd, addr: b.lcd.addr }, out: b.out, foot: b.foot }),
    load(b, s) { b.lcd.dd.set(s.lcd.dd); b.lcd.addr = s.lcd.addr; b.out.set(s.out); b.foot = s.foot; b.held = new Set(); },
    read(b, a) {
      if (a === 0x0100) return b.lcd.addr & 0x7f; // never busy
      if (a === 0x0101) return b.lcd.dd[b.lcd.addr & 0x7f];
      if (a === 0x0200) return b.foot;
      if (a === 0x0201) return 0;
      if (a >= 0x0300 && a <= 0x0305) return b.out[a - 0x300];
      return undefined;
    },
    write(b, a, v) {
      if (a === 0x0100) { b.lcd.command(v); return true; }
      if (a === 0x0101) { b.lcd.data(v); return true; }
      if (a >= 0x0300 && a <= 0x0305) { b.out[a - 0x300] = v; return true; }
      return false;
    },
    busy: (b) => b.restarting || b.cpu.rw(b.ring.in) !== b.cpu.rw(b.ring.out),
    // a key held for `hold` ms, then released (the scan debounces four of its rounds of four columns)
    press(b, code, { hold = 150, release = 150 } = {}) { b.held.add(code); b.ms(hold); b.held.delete(code); b.ms(release); },
  };
}

/**
 * A 7-segment display read back as text: the firmware's own font (o.font: characters 30h onwards; o.digits: the 16
 * digit codes) turned around, bit `dp` the point. ':' (the point alone) shows " .", ';' (segment g alone) "-".
 */
function segText(img, o) {
  const map = new Map();
  for (let i = 0; i < 16; i++) { const v = img[o.digits - o.base + i] & ~o.dp & 0xff; if (v && !map.has(v)) map.set(v, '0123456789ABCDEF'[i]); }
  for (let i = 0; i < 0x50; i++) {
    const ch = String.fromCharCode(0x30 + i), v = img[o.font - o.base + i] & ~o.dp & 0xff;
    if (v && !map.has(v) && !':;<=>?@[\\]^_`'.includes(ch)) map.set(v, ch);
  }
  map.set(0, ' ');
  return (codes) => codes.map((v) => (map.get(v & ~o.dp & 0xff) ?? '?') + (v & o.dp ? '.' : '')).join('');
}

/**
 * DSP-128 Plus v2.00 (32 KB EPROM at 8000-FFFF): RAM 4000-5FFF (battery backed: 47FFh = 99h once initialised; programs
 * 5000-55FF; MIDI ring 4800h + in (BEh) / out (BCh), 2041 slots), output latches 2000-2006 (DSP, digits, lamps), keys on
 * 2008h (bits 0-3) and 2009h (bits 2-3; all high on 2008h and 0 on 2009h: none), the expansion socket 6000-7FFF (empty:
 * the address byte, as every address nothing answers). Where nothing answers (0020-007F, 0100-1FFF, 2010-3FFF, 6000-7FFF) the multiplexed bus keeps the address byte: F687's `andb $7F` reads 007Fh this way, and after a battery failure the delay record list pointer (4118h, not set yet) walks from 0100h to the first 0Eh (010Eh). The key
 * debounce (FAF1) loads its count with `ldaa $06`, port 3's address, where the immediate #$06 was meant: here the floating
 * bus gives 06h too. Display: four digits 90h-93h (93h leftmost) through the font at F6B0h, digits E069h.
 * Errors (SDFA4: "Err" + code in ACh, e.g. 0Ch ring full, 0Ah / 0Bh overrun or framing, 0Eh a half pair) wait for a key
 * and restart.
 */
function dsp128p(file) {
  return {
    file,
    clock: 1_000_000,
    rom: (img) => [[img, 0x8000]],
    ram: [[0x4000, 0x6000]],
    init(b) {
      b.out = new Uint8Array(16);
      b.keys = 0x3f;
      b.foot = 0;
      b.text = segText(b.image, { base: 0x8000, font: 0xf6b0, digits: 0xe069, dp: 0x01 });
      b.display = () => b.text([b.cpu.ram[0x93], b.cpu.ram[0x92], b.cpu.ram[0x91], b.cpu.ram[0x90]]);
      b.cpu.regRead[0x06] = () => 0x06;
      b.cpu.regRead[0x02] = (c) => (c.reg[0x02] & 0xe1) | (b.foot & 0x1e);
      b.mainLoop = 0xe07a;
      b.ring = { in: 0xbe, out: 0xbc };
      b.errors = [];
    },
    save: (b) => ({ out: b.out, keys: b.keys }),
    load(b, s) { b.out.set(s.out); b.keys = s.keys; b.errors = []; },
    read(b, a) {
      if (a === 0x2008) return 0xf0 | (b.keys & 0x0f);
      if (a === 0x2009) return (b.keys & 0x30) !== 0x30 ? (b.keys >> 2) & 0x0c : 0;
      if (a >= 0x2000 && a < 0x2010) return b.out[a - 0x2000];
      // nothing else answers: the multiplexed bus keeps the address byte (0020-007F, 0100-1FFF, the empty socket 6000-7FFF)
      return a & 0xff;
    },
    write(b, a, v) {
      if (a >= 0x2000 && a < 0x2010) { b.out[a - 0x2000] = v; return true; }
      return true;
    },
    tick(b) { if (b.cpu.pc === 0xdfa4) b.errors.push({ code: b.cpu.ram[0xac], at: b.cpu.cycles }); },
    busy: (b) => b.restarting || b.cpu.rw(0xbe) !== b.cpu.rw(0xbc),
    // a key as a player presses it: when the display is not scrolling (D3h, the main loop leaves keys alone meanwhile), held
    // until the main loop has taken it (E1h back to 0), then released and that taken too
    press(b, code) {
      const r = b.cpu.ram;
      b.run(4e6, () => r[0xd3] === 0 && r[0xe1] === 0);
      b.keys = code;
      b.run(4e6, () => r[0x87] === code && r[0xe1] === 0);
      b.ms(20);
      b.keys = 0x3f;
      b.run(4e6, () => r[0x87] === 0x3f && r[0xe1] === 0);
      b.ms(50);
    },
    // from reset with empty RAM: "bAtt" (47FFh is not 99h) waits for a key, then the factory initialisation and the main loop
    boot(b) {
      if (!b.run(20e6, () => b.cpu.pc === 0xe011)) throw new Error('no battery message');
      b.bootScreen = [b.display()];
      b.press(0x3e);
      // the factory initialisation, then the program load: its delay records shift 65536 times when their range byte is 2
      // (F203: lsrd / dex / bne with X = 0), about 0.33 s each, as on the unit
      const t = b.cpu.cycles;
      if (!b.run(400e6, () => b.cpu.pc === b.mainLoop)) throw new Error('no main loop');
      b.bootCycles = b.cpu.cycles - t;
      b.ms(1000);
      b.bootScreen.push(b.display());
      b.errors = [];
    },
  };
}

/**
 * MEQ 28 / 14 / 7 v1.06 (one 32 KB EPROM whose upper half is the program at C000-FFFF): RAM 8000-9FFF (battery backed:
 * settings 813Dh-816Ah, programs 816Bh-8EF3h, MIDI ring 8F7Ah + 80E0h (in) / 80E2h (out), 2048 slots), latches
 * 2000-2003, the LED / key matrix at 4000-4006 (4004h selects one of 8 rows; 4000h bits 0-4 its keys, low = held, bits
 * 6-7 the encoder; row 7 has the model jumpers on bits 3 / 4: bit 4 MEQ 28, bit 3 MEQ 14, neither MEQ 7), the display digits 8Ah / 89h
 * through the font at D6C7h. Where nothing answers (0020-007F: the program keys compare with direct address 0063h) the
 * multiplexed bus keeps the address byte. Port 1 bit 1: the MEQ 28's serial EEPROM answer; no chip is modelled, and its
 * first power-up step (D55E, programs 1-7 to the EEPROM, retried until the chip answers) goes on at D5A2 as the MEQ 14 and
 * MEQ 7 do. Keys go into the key ring 8073h (16 entries, in 8083h) as the matrix scan's DCC6 puts them.
 */
function meq(file, model) {
  return {
    file,
    model,
    clock: 1_000_000,
    rom: (img) => [[img.subarray(0x4000), 0xc000]],
    ram: [[0x8000, 0xa000]],
    init(b) {
      b.io = new Uint8Array(16);
      b.latch = new Uint8Array(4);
      const font = 0xd6c7;
      const map = new Map([[0, ' '], [0x40, '-'], [0x46, '-1'], [0x49, '=']]);
      for (let i = 0; i < 0x50; i++) { const ch = String.fromCharCode(0x30 + i); const v = b.image[font - 0x8000 + i]; if (v && !map.has(v) && !':;<=>?@[\\]^_`'.includes(ch)) map.set(v, ch); }
      b.display = () => [b.cpu.ram[0x8a], b.cpu.ram[0x89]].map((v) => (map.get(v & 0x7f) ?? '?') + (v & 0x80 ? '.' : '')).join('');
      b.cpu.regRead[0x02] = (c) => (c.reg[0x02] & 0xfc) | 0x02;
      b.cpu.hooks.set(0xd55e, (c) => { c.pc = 0xd5a2; return true; });
      b.mainLoop = 0xc8fa;
      b.ring = { in: 0x80e0, out: 0x80e2 };
    },
    save: (b) => ({ io: b.io, latch: b.latch }),
    load(b, s) { b.io.set(s.io); b.latch.set(s.latch); },
    read(b, a) {
      // keys high (none held), the encoder's two bits (6-7) at rest; row 7 has the jumpers on bits 3 / 4 (C79C: bit 3
      // high MEQ 14, else bit 4 high MEQ 28, else MEQ 7), which the key scan's table (C136h) gives no key code
      if (a === 0x4000) return b.io[4] === 0x7f ? 0xe7 | [0x10, 0x08, 0x00][model] : 0xff;
      if (a > 0x4000 && a < 0x4010) return b.io[a - 0x4000];
      if (a >= 0x2000 && a < 0x2004) return b.latch[a - 0x2000];
      return a & 0xff;
    },
    write(b, a, v) {
      if (a >= 0x4000 && a < 0x4010) b.io[a - 0x4000] = v;
      else if (a >= 0x2000 && a < 0x2004) b.latch[a - 0x2000] = v;
      return true;
    },
    busy: (b) => b.restarting || b.cpu.rw(0x80e0) !== b.cpu.rw(0x80e2),
    press(b, code) { const i = b.mem[0x8083]; b.mem[0x8073 + i] = code; b.mem[0x8083] = (i + 1) & 15; b.ms(100); },
    // from reset with empty RAM: "E1" (the A5h fill at 97A5h-9FFFh is missing) waits for a key, then the factory
    // initialisation ("FP") and a restart showing the model number
    boot(b) {
      if (!b.run(40e6, () => b.cpu.pc === 0xdcdc)) throw new Error('no error display');
      b.bootScreen = [b.display()];
      b.press(0x20);
      if (!b.run(80e6, () => b.cpu.pc === b.mainLoop)) throw new Error('no main loop');
      b.ms(3000);
      b.bootScreen.push(b.display());
      b.restarts = 0;
    },
  };
}

export const UNITS = {
  dsp256: { name: 'DSP-256 v1.05', ...dsp256('re/fx/digitech-dsp256/fw/dsp256_v105.bin'), def: 'digitech-dsp256' },
  dsp256v104: { name: 'DSP-256 v1.04', ...dsp256('re/fx/digitech-dsp256/fw/dsp256_v104.bin'), def: 'digitech-dsp256' },
  dsp256xl: { name: 'DSP-256XL (archive 1.08, version page 1.04)', ...dsp256('re/fx/digitech-dsp256xl/fw/dsp256xl_v108.bin'), def: 'digitech-dsp256xl' },
  dsp128p: { name: 'DSP-128 Plus v2.00', ...dsp128p('re/fx/digitech-dsp128plus/fw/dsp128p_v200.bin'), def: 'digitech-dsp128plus' },
  meq28: { name: 'MEQ 28 v1.06', ...meq('re/fx/digitech-meq/fw/meq_v106.bin', 0), def: 'digitech-meq' },
  meq14: { name: 'MEQ 14 v1.06', ...meq('re/fx/digitech-meq/fw/meq_v106.bin', 1), def: 'digitech-meq' },
  meq7: { name: 'MEQ 7 v1.06', ...meq('re/fx/digitech-meq/fw/meq_v106.bin', 2), def: 'digitech-meq' },
};

export const present = (key) => !!UNITS[key] && existsSync(at(UNITS[key].file));
export const image = (key) => new Uint8Array(readFileSync(at(UNITS[key].file)));

const snapshots = new Map();
/** A fresh unit at its main loop, as the first power-up (empty RAM) leaves it; booted once, then from the snapshot. */
export function unit(key, { clock } = {}) {
  const m = { ...UNITS[key], ...(clock ? { clock } : {}) };
  const b = new Board(image(key), m);
  b.key = key;
  b.press = (code, o) => m.press(b, code, o);
  const sk = `${key}@${b.clock}`;
  if (!snapshots.has(sk)) {
    b.cpu.reset();
    // tools/yamaha/hd6303.mjs keeps TDRE (bit 5) in trcsr from its reset value, so it would read as always set; the
    // core also computes it from the time the last byte takes (tdreAt), which is the one the DigiTech transmit
    // interrupts need (an always-set TDRE re-enters the interrupt for ever)
    b.cpu.trcsr &= ~0x20;
    m.boot(b);
    snapshots.set(sk, b.save());
  }
  b.restore(snapshots.get(sk));
  return b;
}
