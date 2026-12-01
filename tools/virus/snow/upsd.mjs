// The ST uPSD3212 the Virus TI family's host OS runs on (the Snow's here): the 8051 core of tools/virus/abc/i8051.mjs
// with the uPSD321x peripherals in place of the 80C535's:
//
//   interrupts  INT0 0003, timer 0 000B, INT1 0013, timer 1 001B, UART0 0023, timer 2 002B, I2C 0043, UART1 004B; IE A8 /
//               IP B8 for the 8052 sources, IEA A7 / IPA B7 (bit 1 I2C, bit 4 UART1); two priority levels
//   timer 2     the 8052's: T2CON C8 (TF2 7, EXF2 6, TR2 2, CP/RL2 0), auto-reload from RCAP2 CA / CB, TL2 CC / TH2 CD
//   UART0       SCON 98 / SBUF 99 (the MIDI In / Out sockets), byteCycles a byte
//   UART1       SCON2 9A / SBUF2 9B in mode 2 (9 bits: TB8 bit 3, RB8 bit 2; the USB controller's link), byte1Cycles
//   I2C         S1CON DC, S1STA DD, S1DAT DE, S1ADR DF: the board's hooks
//
// Clock: the OS runs UART0 from timer 1 in mode 2 with TH1 = FCh, which gives 31250 baud at 24 MHz with SMOD set (set by
// the boot code, which is not in the OS image); 12 clocks a machine cycle, so one MIDI byte = 640 machine cycles.
import { I8051 } from '../abc/i8051.mjs';

const TCON = 0x88, SCON = 0x98, SBUF = 0x99, SCON2 = 0x9a, SBUF2 = 0x9b, IE = 0xa8, IP = 0xb8, IEA = 0xa7, IPA = 0xb7;
const T2CON = 0xc8, RCAP2L = 0xca, RCAP2H = 0xcb, TL2 = 0xcc, TH2 = 0xcd;
const s = (c, a) => c.sfr[a - 0x80];

// [vector, flag test, flag clear on vectoring, IE / IEA register and bit for the priority]
const SOURCES = [
  [0x03, (c) => (s(c, TCON) & 0x02) && (s(c, IE) & 0x01), (c) => { if (s(c, TCON) & 0x01) c.sfr[TCON - 0x80] &= ~0x02; }, IP, 0],
  [0x0b, (c) => (s(c, TCON) & 0x20) && (s(c, IE) & 0x02), (c) => { c.sfr[TCON - 0x80] &= ~0x20; }, IP, 1],
  [0x13, (c) => (s(c, TCON) & 0x08) && (s(c, IE) & 0x04), (c) => { if (s(c, TCON) & 0x04) c.sfr[TCON - 0x80] &= ~0x08; }, IP, 2],
  [0x1b, (c) => (s(c, TCON) & 0x80) && (s(c, IE) & 0x08), (c) => { c.sfr[TCON - 0x80] &= ~0x80; }, IP, 3],
  [0x23, (c) => (s(c, SCON) & 0x03) && (s(c, IE) & 0x10), () => {}, IP, 4],
  [0x2b, (c) => (s(c, T2CON) & 0xc0) && (s(c, IE) & 0x20), () => {}, IP, 5],
  [0x43, (c) => c.i2cIrq && c.i2cIrq() && (s(c, IEA) & 0x02), () => {}, IPA, 1],
  [0x4b, (c) => (s(c, SCON2) & 0x03) && (s(c, IEA) & 0x10), () => {}, IPA, 4],
];

export class UPSD3212 extends I8051 {
  constructor(bus) {
    super(bus);
    this.byteCycles = 640; // a MIDI byte at 31250 baud, 0.5 us machine cycles
    this.byte1Cycles = 59; // UART1 mode 2 at fosc / 64: 11 bits of 64 clocks = 58.7 machine cycles
  }
  reset() {
    super.reset();
    this.rx1Queue = []; this.rx1Next = 0; this.tx1 = []; this.tx1Due = -1; this.tx1Byte = null;
    this.rx1Gate = null; // () => true while the USB controller may send (its flow control)
    this.rx1Ready = -1; this.rx1PacketAt = -1e9;
    this.packetGap = 250; // machine cycles (125 us) from one USB-MIDI packet to the next: what the USB side delivers
  }
  /** 9-bit bytes into UART1: [byte, bit 8]. */
  rx1(items) { for (const it of items) this.rx1Queue.push(it); }
  wr(a, v) {
    if (a === SBUF2) {
      v &= 0xff;
      this.tx1Byte = [v, (this.sfr[SCON2 - 0x80] >> 3) & 1];
      this.tx1Due = this.cycles + this.byte1Cycles;
      this.sfr[SCON2 - 0x80] &= ~0x02;
      return;
    }
    if (a === SBUF2 || a === IEA || a === IPA) this.skipIrq = true;
    super.wr(a, v);
  }
  rd(a, rmw = false) {
    if (a === SBUF2) return this.sbuf2 ?? 0;
    return super.rd(a, rmw);
  }
  tick(n) {
    const c = this.sfr;
    const tcon = c[TCON - 0x80], tmod = c[0x89 - 0x80];
    if (tcon & 0x10) this.timer(0, tmod & 3, n);
    if ((tcon & 0x40) && (tmod & 0x30) !== 0x30) this.timer(1, (tmod >> 4) & 3, n);
    // timer 2 (8052): counts machine cycles while TR2; overflow sets TF2 and reloads from RCAP2 (auto-reload)
    const t2 = c[T2CON - 0x80];
    if (t2 & 0x04) {
      let v = ((c[TH2 - 0x80] << 8) | c[TL2 - 0x80]) + n;
      while (v > 0xffff) { v = v - 0x10000 + ((c[RCAP2H - 0x80] << 8) | c[RCAP2L - 0x80]); c[T2CON - 0x80] |= 0x80; }
      c[TH2 - 0x80] = v >> 8; c[TL2 - 0x80] = v & 0xff;
    }
    // UART0
    if (this.txDue >= 0 && this.cycles >= this.txDue) { this.tx.push(this.txByte); this.txDue = -1; c[SCON - 0x80] |= 0x02; }
    if (this.rxQueue.length && this.cycles >= this.rxNext && (c[SCON - 0x80] & 0x11) === 0x10) {
      c[SBUF - 0x80] = this.rxQueue.shift();
      c[SCON - 0x80] |= 0x01;
      this.rxNext = this.cycles + this.byteCycles;
    }
    // UART1 (9 bits): RB8 takes bit 8
    if (this.tx1Due >= 0 && this.cycles >= this.tx1Due) { this.tx1.push(this.tx1Byte); this.tx1Due = -1; c[SCON2 - 0x80] |= 0x02; if (this.onTx1) this.onTx1(this.tx1Byte); }
    // the controller sends a byte one byte time after the host's go-ahead (rx1Gate: P1.1 toggled since the last byte),
    // a packet's first byte no sooner than packetGap after the previous packet began (its USB side)
    if (this.rx1Queue.length && this.rx1Gate && !this.rx1Gate()) this.rx1Ready = -1;
    else if (this.rx1Queue.length && this.rx1Ready < 0) this.rx1Ready = Math.max(this.cycles + this.byte1Cycles, this.rx1Queue[0][1] ? this.rx1PacketAt + this.packetGap : 0);
    if (this.rx1Queue.length && this.rx1Ready >= 0 && this.cycles >= this.rx1Ready && (c[SCON2 - 0x80] & 0x11) === 0x10) {
      this.rx1Ready = -1;
      if (this.rx1Queue[0][1]) this.rx1PacketAt = this.cycles;
      const [b, b8] = this.rx1Queue.shift();
      if (this.onRx1) this.onRx1();
      this.sbuf2 = b;
      c[SCON2 - 0x80] = (c[SCON2 - 0x80] & ~0x04) | (b8 ? 0x04 : 0) | 0x01;
      this.rx1Next = this.cycles + this.byte1Cycles;
    }
  }
  interrupts() {
    if (!(this.sfr[IE - 0x80] & 0x80)) return;
    const cur = this.levels.length ? this.levels[this.levels.length - 1] : -1;
    let best = null, bestLevel = -1;
    for (const src of SOURCES) {
      if (!src[1](this)) continue;
      const level = (this.sfr[src[3] - 0x80] >> src[4]) & 1;
      if (level > cur && level > bestLevel) { best = src; bestLevel = level; }
    }
    if (!best) return;
    best[2](this);
    this.push(this.pc & 0xff); this.push(this.pc >> 8);
    this.pc = best[0];
    this.levels.push(bestLevel);
    this.cycles += 2;
    this.tick(2);
  }
}
