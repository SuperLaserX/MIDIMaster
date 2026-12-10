// GliGli's Prophet-600 firmware 2.0 (a Teensy++ 2.0 in the Z80 socket) on the AVR core (avr_core.mjs): the hex from
// `Sequential Circuits_Prophet_600 (gligli V 2.0).zip` runs as it is, and this board answers its Z80-bus bit-banging
// with the Prophet-600's own hardware. docs/devices/sequential-prophet600-gligli.md.
//
// The Teensy drives the Z80 bus from its ports (firmware/p600firmware.c of the 2.0 source):
//   B: A3-A7 (B5-B7: A8, A9, A12 are never driven), C: D7, D0, D1, INT, NMI (input), Halt, MREQ, IORQ,
//   D: A13-A15, CLK, D4, D3, D5, D6, E: -, D2, -, -, INT4 (the NMI wire), A0-A2, F: RFSH, M1, RESET, BUSREQ, WAIT,
//   BUSACK, WR, RD. A write is PORTF = 0x87 (WR low), a read PORTF = 0x47 (RD low) then PINC / PIND / PINE.
// Memory decodes on A13-A15 and A0 (the Teensy never drives A8-A12): 4000 / 4001 the 14-bit DAC (low / high), 6000 /
// 6001 the 6850's control / transmit data, E000 / E001 its status / receive data. I/O ports: 08 the scan row (bits
// 0-3) and display column (0x10 LEDs, 0x20 left digit, 0x40 right digit), 09 the display data (write) and the bit
// inputs (read: 0 tape in, 1-2 the tuner's flip-flop and counter, 3 the pot comparator, 5 the footswitch), 0A the pot
// multiplexer (write) and the switch matrix (read), 0B the gates, 0D the sample-and-hold select, 0E misc (bit 5 lets
// the 6850's interrupt reach NMI; 0, 1, 3, 4 the tuner's flip-flop; 2 tape out).
// The 6850's IRQ, gated by port 0E bit 5, is the Z80 NMI line: the Teensy reads it on C4 and takes it on INT4 (E4,
// low level), as `UART_USE_HW_INTERRUPT` in synth.h wires it.
//
// The storage is the AVR's flash at 0x10000-0x1DFFF (224 pages of 256 bytes: presets 0-99, the manual preset at page
// 219, the settings at 220-221), written by SPM through the Teensy bootloader's "SPM; RET" at 0x1FE4A (the HalfKay
// code is not in the hex: those two instructions are put there). Page erase and write take 4.5 ms each (the datasheet's
// longest; interrupts are off meanwhile, as blHack_program_page leaves them).
//
//   const b = new P600G(hexText, { settings }); b.boot(); b.send([...]); b.settle(); b.takeSent()

import { AVR, parseHex } from './avr_core.mjs';

export const CPU_HZ = 16000000;
export const BYTE_T = 5120; // one MIDI byte (320 us) at 16 MHz
export const MS = 16000;
export const STORAGE = 0x10000; // STORAGE_ADDR = 0x1E000 - STORAGE_SIZE
export const PAGE = 256;
export const MANUAL_PAGE = 219, SETTINGS_PAGE = 220;
export const MAGIC = [0xa5, 0x16, 0x61, 0x00]; // STORAGE_MAGIC 0x006116a5, little-endian
const SPM_T = 72000; // 4.5 ms
const SPM_AT = 0x1fe4a; // the Teensy++ bootloader's SPM / RET (teensy_bootloader_hack.h: .bootloader + 0xE4A)

// AT90USB1286 registers (data addresses) and vectors
const R = { PINB: 0x23, DDRB: 0x24, PORTB: 0x25, PINC: 0x26, DDRC: 0x27, PORTC: 0x28, PIND: 0x29, DDRD: 0x2a, PORTD: 0x2b, PINE: 0x2c, DDRE: 0x2d, PORTE: 0x2e, PINF: 0x2f, DDRF: 0x30, PORTF: 0x31,
  TIFR0: 0x35, TIFR2: 0x37, EIFR: 0x3c, EIMSK: 0x3d, EECR: 0x3f, TCCR0A: 0x44, TCCR0B: 0x45, TCNT0: 0x46, OCR0A: 0x47, SPMCSR: 0x57, TIMSK0: 0x6e, TIMSK2: 0x70, EICRB: 0x6a };
const VEC_INT4 = 5, VEC_T0A = 21;
const PRESCALE = [0, 1, 8, 64, 256, 1024, 0, 0];

// buttons (p600Button_t) and pots (p600Pot_t) of synth.h
export const BUTTONS = { 0: 0, 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, arpUD: 10, arpAssign: 11, preset: 12, record: 13, toTape: 14, fromTape: 15, seq1: 16, seq2: 17, tune: 18,
  aSqr: 24, bSqr: 25, filFull: 26, filHalf: 27, lfoShape: 28, lfoFreq: 29, lfoPW: 30, lfoFil: 31, aSaw: 32, aTri: 33, sync: 34, bSaw: 35, bTri: 36, pmodFA: 37, pmodFil: 38, unison: 39 };
export const POTS = { mixer: 0, cutoff: 1, resonance: 2, filEnvAmt: 3, filRel: 4, filSus: 5, filDec: 6, filAtt: 7, ampRel: 8, ampSus: 9, ampDec: 10, ampAtt: 11, glide: 12, bPW: 13, mVol: 14, mTune: 15, pitchWheel: 16, modWheel: 22,
  speed: 23, aPW: 24, pmodFilEnv: 25, lfoFreq: 26, pmodOscB: 27, lfoAmt: 28, freqB: 29, freqA: 30, freqBFine: 31 };
// the CVs (p600CV_t)
export const CV = { osc1A: 0, osc1B: 6, fil1: 12, amp1: 18, pmodOscB: 24, volA: 25, volB: 26, mVol: 27, aPW: 28, extFil: 29, resonance: 30, bPW: 31 };

/** The settings record (storage.c settings_save, version 3) as two flash pages. */
export function settingsPages({ tunes = theoreticalTunes(), presetNumber = 0, benderMiddle = 0x7fff, presetMode = 0, receive = -1, voiceMask = 0x3f, send = 0, syncMode = 0, version = 3 } = {}) {
  const b = new Uint8Array(2 * PAGE);
  let p = 0;
  const w8 = (v) => { b[p++] = v & 0xff; };
  const w16 = (v) => { w8(v); w8(v >> 8); };
  MAGIC.forEach(w8); w8(version);
  for (const row of tunes) for (const t of row) w16(t);
  w16(presetNumber); w16(benderMiddle); w8(presetMode); w8(receive); w8(voiceMask); w8(send); w8(syncMode);
  return b;
}
/** tuner_init's theoretical tuning: 8 octaves x 18 CVs (oscillators 5000 + j * 65536 / 11, filters 10000 + j * 65536 / 22). */
export function theoreticalTunes() {
  return Array.from({ length: 8 }, (_, j) => Array.from({ length: 18 }, (_, i) => Math.trunc(i < 12 ? 5000 + j * (65536 / 11) : 10000 + j * (65536 / 22)) & 0xffff));
}

export class P600G {
  constructor(hexText, { settings = {}, pages = {}, pots = {}, byteT = BYTE_T } = {}) {
    const { image } = parseHex(hexText);
    this.image = image;
    this.byteT = byteT;
    this.cpu = new AVR(this);
    this.cpu.loadFlash(image);
    // the HalfKay bootloader's SPM; RET (not in the hex)
    this.cpu.flash[SPM_AT] = 0xe8; this.cpu.flash[SPM_AT + 1] = 0x95;
    this.cpu.flash[SPM_AT + 2] = 0x08; this.cpu.flash[SPM_AT + 3] = 0x95;
    if (settings) this.cpu.flash.set(settingsPages(settings), STORAGE + SETTINGS_PAGE * PAGE);
    for (const [n, bytes] of Object.entries(pages)) this.setPage(+n, bytes);
    // ports
    this.ext = { [R.PINB]: 0, [R.PINC]: 0xff, [R.PIND]: 0xff, [R.PINE]: 0xff, [R.PINF]: 0xff };
    this.lastF = 0xff;
    // timer 0
    this.t0Next = Infinity;
    // the 6850
    this.acia = { cr: 0, rdr: 0, rdrf: false, ovrn: false, tdr: null, shiftUntil: 0, rx: [], rxNext: Infinity, sent: [], reset: true };
    // the panel and voice hardware
    this.port = new Uint8Array(16);
    this.rows = new Uint8Array(16);
    this.display = [0, 0, 0];
    this.dac = 0;
    this.cvs = new Uint16Array(32);
    this.cvWrites = 0;
    this.gates = 0;
    this.pots = new Uint16Array(32);
    // pots at rest: half way, except the volume up and the wheels centred (the mod wheel down)
    this.pots.fill(0x8000);
    this.pots[POTS.modWheel] = 0;
    this.pots[POTS.mVol] = 0xc000;
    for (const [k, v] of Object.entries(pots)) this.pots[POTS[k] ?? +k] = v;
    this.footswitch = 1; // released
    this.spmBuf = new Uint8Array(PAGE).fill(0xff);
    this.spmUntil = 0;
    this.flashWrites = []; // [{page, at}]
    this.nextEvent = 0;
    this.displayLog = null; // [{at, col, v}] when recording
  }

  // ------------------------------------------------------------------ flash storage
  page(n) { return this.cpu.flash.slice(STORAGE + n * PAGE, STORAGE + (n + 1) * PAGE); }
  setPage(n, bytes) { const a = STORAGE + n * PAGE; this.cpu.flash.fill(0xff, a, a + PAGE); this.cpu.flash.set(bytes.subarray ? bytes.subarray(0, PAGE) : bytes.slice(0, PAGE), a); }

  // ------------------------------------------------------------------ time and events
  get now() { return this.cpu.cycles; }
  schedule() {
    const a = this.acia;
    this.nextEvent = Math.min(this.t0Next, a.rxNext, a.tdr !== null || a.shiftUntil > this.now ? a.shiftUntil : Infinity, this.spmUntil > this.now ? this.spmUntil : Infinity);
  }
  event() {
    const t = this.now;
    if (t >= this.t0Next) {
      this.data[R.TIFR0] |= 0x02; // OCF0A
      this.t0Next += this.t0Period();
    }
    const a = this.acia;
    if (t >= a.rxNext) {
      const byte = a.rx.shift();
      if (a.rdrf) a.ovrn = true; // the new byte is lost, the old one stays
      else { a.rdr = byte; a.rdrf = true; }
      a.rxNext = a.rx.length ? a.rxNext + this.byteT : Infinity;
      this.rxCount = (this.rxCount || 0) + 1;
      this.updateNmi();
    }
    if (a.shiftUntil && t >= a.shiftUntil) {
      if (a.tdr !== null) { a.sent.push({ b: a.tdr, at: a.shiftUntil + this.byteT }); a.shiftUntil += this.byteT; a.tdr = null; }
      else a.shiftUntil = 0;
      this.updateNmi();
    }
    if (this.spmUntil && t >= this.spmUntil) { this.spmUntil = 0; this.data[R.SPMCSR] &= ~0x01; }
    this.schedule();
  }
  t0Period() { const ps = PRESCALE[this.data[R.TCCR0B] & 7]; return ps ? (this.data[R.OCR0A] + 1) * ps : Infinity; }
  get data() { return this.cpu.data; }

  // ------------------------------------------------------------------ interrupts
  get irqPending() { const d = this.cpu.data; return (this.nmi && (d[R.EIMSK] & 0x10) !== 0) || ((d[R.TIFR0] & d[R.TIMSK0] & 0x02) !== 0); }
  irq() {
    const d = this.data;
    // INT4: low level on E4 (EICRB ISC41:40 = 00)
    if ((d[R.EIMSK] & 0x10) && (d[R.EICRB] & 0x03) === 0 && this.nmi) return VEC_INT4;
    if ((d[R.TIMSK0] & 0x02) && (d[R.TIFR0] & 0x02)) return VEC_T0A;
    return 0;
  }
  ack(v) { if (v === VEC_T0A) this.data[R.TIFR0] &= ~0x02; }

  // ------------------------------------------------------------------ SPM (the bootloader's SPM / RET)
  spm(cpu) {
    const d = cpu.data;
    const cmd = d[R.SPMCSR];
    const z = (d[0x5b] << 16) | d[30] | (d[31] << 8);
    const pageAt = z & ~(PAGE - 1);
    if ((cmd & 0x3f) === 0x03) { cpu.flash.fill(0xff, pageAt, pageAt + PAGE); this.spmUntil = this.now + SPM_T; } // erase
    else if ((cmd & 0x3f) === 0x01) { this.spmBuf[z & 0xfe] = d[0]; this.spmBuf[(z & 0xfe) + 1] = d[1]; d[R.SPMCSR] &= ~1; } // buffer fill
    else if ((cmd & 0x3f) === 0x05) { // page write
      for (let i = 0; i < PAGE; i++) cpu.flash[pageAt + i] &= this.spmBuf[i];
      this.spmBuf.fill(0xff);
      this.spmUntil = this.now + SPM_T;
      if (pageAt >= STORAGE && pageAt < STORAGE + 224 * PAGE) this.flashWrites.push({ page: (pageAt - STORAGE) / PAGE, at: this.now });
    } else if ((cmd & 0x3f) === 0x11) d[R.SPMCSR] &= ~1; // RWW enable
    else d[R.SPMCSR] &= ~1;
    this.schedule();
  }

  // ------------------------------------------------------------------ I/O space
  read(a) {
    const d = this.data;
    switch (a) {
      case R.PINB: case R.PINC: case R.PIND: case R.PINE: case R.PINF: {
        const port = d[a + 2], ddr = d[a + 1];
        let ext = this.ext[a];
        if (a === R.PINC) ext = (ext & ~0x10) | (this.nmi ? 0 : 0x10);
        if (a === R.PINE) ext = (ext & ~0x10) | (this.nmi ? 0 : 0x10);
        return (port & ddr) | (ext & ~ddr);
      }
      case R.EECR: return 0;
      case R.TCNT0: return 0;
      default: return undefined;
    }
  }
  write(a, v) {
    const d = this.data;
    switch (a) {
      case R.PORTF: d[a] = v; this.strobe(v); return true;
      case R.TIFR0: d[a] &= ~v; return true; // a one clears
      case R.TIFR2: d[a] &= ~v; return true;
      case R.EIFR: d[a] &= ~v; return true;
      case R.TCCR0B: case R.OCR0A: d[a] = v; this.t0Next = this.now + this.t0Period(); this.schedule(); return true;
      case R.SPMCSR: d[a] = v; return true;
      default: return false;
    }
  }

  // ------------------------------------------------------------------ the Z80 bus
  busAddress() {
    const d = this.data;
    const b = d[R.PORTB], dd = d[R.PORTD], e = d[R.PORTE];
    const low = ((b & 0x1f) << 3) | ((e >> 5) & 7);
    return low | ((dd & 7) << 13);
  }
  busData() {
    const d = this.data;
    const c = d[R.PORTC], dd = d[R.PORTD], e = d[R.PORTE];
    return ((c & 1) << 7) | ((c >> 1) & 3) | (dd & 0x10) | ((dd >> 2) & 0x08) | ((dd >> 1) & 0x60) | ((e << 1) & 0x04);
  }
  strobe(f) {
    const was = this.lastF;
    this.lastF = f;
    const c = this.data[R.PORTC];
    const io = !(c & 0x80) && (c & 0x40); // IORQ low, MREQ high
    const mem = !(c & 0x40) && (c & 0x80);
    if ((was & 0x40) && !(f & 0x40)) { // WR falls
      const a = this.busAddress(), v = this.busData();
      if (io) this.ioWrite(a & 0xff, v); else if (mem) this.memWrite(a, v);
    }
    if ((was & 0x80) && !(f & 0x80)) { // RD falls: the device drives the data pins
      const a = this.busAddress();
      const v = io ? this.ioRead(a & 0xff) : mem ? this.memRead(a) : 0xff;
      this.ext[R.PINC] = (this.ext[R.PINC] & ~0x07) | ((v >> 7) & 1) | ((v & 3) << 1);
      this.ext[R.PIND] = (this.ext[R.PIND] & ~0xf0) | (v & 0x10) | ((v & 0x08) << 2) | ((v & 0x60) << 1);
      this.ext[R.PINE] = (this.ext[R.PINE] & ~0x02) | ((v >> 1) & 0x02);
    }
  }
  memWrite(a, v) {
    switch (a & 0xe001) {
      case 0x4000: this.dac = (this.dac & 0x3f00) | v; break;
      case 0x4001: this.dac = ((v & 0x3f) << 8) | (this.dac & 0xff); break;
      case 0x6000: this.aciaControl(v); break;
      case 0x6001: this.aciaTransmit(v); break;
      default: break;
    }
  }
  memRead(a) {
    const s = this.acia;
    switch (a & 0xe001) {
      case 0xe000: return (s.rdrf ? 0x01 : 0) | (s.tdr === null ? 0x02 : 0) | (s.ovrn ? 0x20 : 0) | (this.aciaIrq ? 0x80 : 0);
      case 0xe001: { const v = s.rdr; s.rdrf = false; s.ovrn = false; this.updateNmi(); return v; }
      default: return 0xff;
    }
  }
  ioWrite(p, v) {
    this.port[p & 15] = v;
    switch (p) {
      case 0x08: { const col = v & 0x70; this.col = col === 0x10 ? 0 : col === 0x20 ? 1 : col === 0x40 ? 2 : -1; this.armed = true; break; }
      case 0x09:
        // display_update blanks (09 = 0), selects the column (08), then writes it (09): the write right after 08 counts
        if (this.armed && this.col >= 0) { this.display[this.col] = v; this.displayLog?.push({ at: this.now, col: this.col, v }); }
        this.armed = false;
        break;
      case 0x0b: this.gates = v; break;
      case 0x0d: if (v !== 0xff) { const bank = [0x08, 0x10, 0x20, 0x40].findIndex((m) => !(v & m)); if (bank >= 0) { this.cvs[bank * 8 + (v & 7)] = this.dac << 2; this.cvWrites++; } } break;
      case 0x0e: this.updateNmi(); break;
      default: break;
    }
  }
  ioRead(p) {
    switch (p) {
      case 0x0a: return this.rows[this.port[8] & 15];
      case 0x09: {
        const mux = this.port[10];
        const pot = (mux & 0x20) ? (mux & 15) : (mux & 0x10) ? 16 + (mux & 15) : -1;
        const lower = pot >= 0 && this.dac < (this.pots[pot] >> 2);
        return 0xc0 | (this.footswitch ? 0x20 : 0) | (lower ? 0x08 : 0);
      }
      default: return 0xff;
    }
  }

  // ------------------------------------------------------------------ the 6850
  get aciaIrq() { const s = this.acia; return !!((s.cr & 0x80) && (s.rdrf || s.ovrn)) || ((s.cr & 0x60) === 0x20 && s.tdr === null); }
  updateNmi() { this.nmi = this.aciaIrq && !!(this.port[0x0e] & 0x20); }
  aciaControl(v) {
    const s = this.acia;
    if ((v & 3) === 3) { s.rdrf = false; s.ovrn = false; s.tdr = null; s.reset = true; }
    else s.reset = false;
    s.cr = v;
    this.updateNmi();
  }
  aciaTransmit(v) {
    const s = this.acia;
    if (s.tdr !== null) { s.tdr = v; return; } // overwrites a waiting byte (the OS waits for TDRE first)
    if (!s.shiftUntil || s.shiftUntil <= this.now) { s.sent.push({ b: v, at: this.now + this.byteT }); s.shiftUntil = this.now + this.byteT; }
    else s.tdr = v;
    this.updateNmi();
    this.schedule();
  }

  // ------------------------------------------------------------------ the outside world
  /** Run the OS for `ms` milliseconds. */
  run(ms) { this.schedule(); this.cpu.run(this.now + ms * MS); }
  boot(ms = 1500) { this.cpu.reset(); this.cpu.data[0x5d] = 0xff; this.cpu.data[0x5e] = 0x20; this.t0Next = Infinity; this.run(ms); }
  /** Queue MIDI bytes (each one 320 us after the previous at most; `gap` ms before the first). */
  send(bytes, { gap = 0 } = {}) {
    const a = this.acia;
    const list = Array.from(bytes);
    if (!list.length) return;
    const first = this.now + gap * MS;
    if (!a.rx.length) { a.rxNext = Math.max(first, this.now + 1); a.rx.push(...list); }
    else a.rx.push(...list);
    this.schedule();
  }
  /** Run until every queued byte is in and `quiet` ms more. */
  settle(quiet = 30, max = 20000) {
    const end = this.now + max * MS;
    while (this.acia.rx.length && this.now < end) this.run(5);
    this.run(quiet);
  }
  takeSent() { const out = this.acia.sent.map((x) => x.b); this.acia.sent = []; return out; }
  /** Hold a panel button (BUTTONS key) for `ms`, then release it and wait `after` ms. */
  press(name, { ms = 60, after = 60, also = [] } = {}) {
    const keys = [...also, name];
    for (const k of keys) { const n = BUTTONS[k]; this.rows[n >> 3] |= 1 << (n & 7); this.run(ms); }
    for (const k of keys.reverse()) { const n = BUTTONS[k]; this.rows[n >> 3] &= ~(1 << (n & 7)); this.run(after); }
  }
  /** Set the switch-like buttons the OS reads as levels (the panel's latching switches) on or off. */
  hold(name, on) { const n = BUTTONS[name]; if (on) this.rows[n >> 3] |= 1 << (n & 7); else this.rows[n >> 3] &= ~(1 << (n & 7)); }
  key(k, down) { const n = 64 + k; if (down) this.rows[n >> 3] |= 1 << (n & 7); else this.rows[n >> 3] &= ~(1 << (n & 7)); }
}

/** The SysEx and channel messages in a byte stream. */
export function splitMidi(bytes) {
  const out = [];
  let cur = null;
  for (const b of bytes) {
    if (b >= 0xf8) { out.push([b]); continue; }
    if (b === 0xf0) { cur = [b]; continue; }
    if (cur) { cur.push(b); if (b === 0xf7) { out.push(cur); cur = null; } continue; }
    if (b & 0x80) { out.push([b]); continue; }
    if (out.length && out[out.length - 1][0] < 0xf0) out[out.length - 1].push(b);
  }
  return out;
}
