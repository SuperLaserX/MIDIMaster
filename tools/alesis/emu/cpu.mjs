// A plain 8031 / 8032 for the Alesis effects units (Wedge, MIDIVerb 4, Microverb 4, MIDIVerb III): the instruction
// set, timers 0 / 1 and serial port of the Virus host core (tools/virus/abc/i8051.mjs), with the 8051's own interrupt
// system instead of the 80C535's: IE at A8h, IP at B8h (one priority bit a source), sources IE0 03, TF0 0B, IE1 13,
// TF1 1B, RI / TI 23 (and TF2 / EXF2 2B on an 8032, T2CON C8h bits 7 / 6).
import { I8051 } from '../../virus/abc/i8051.mjs';

const TCON = 0x88 - 0x80, IE = 0xa8 - 0x80, IP = 0xb8 - 0x80, SCON = 0x98 - 0x80, T2CON = 0xc8 - 0x80;

// [vector, IE bit, request test, clear on vectoring]
const SOURCES = [
  [0x03, 0, (s) => s[TCON] & 0x02, (s) => { if (s[TCON] & 0x01) s[TCON] &= ~0x02; }],
  [0x0b, 1, (s) => s[TCON] & 0x20, (s) => { s[TCON] &= ~0x20; }],
  [0x13, 2, (s) => s[TCON] & 0x08, (s) => { if (s[TCON] & 0x04) s[TCON] &= ~0x08; }],
  [0x1b, 3, (s) => s[TCON] & 0x80, (s) => { s[TCON] &= ~0x80; }],
  [0x23, 4, (s) => s[SCON] & 0x03, () => {}],
  [0x2b, 5, (s) => s[T2CON] & 0xc0, () => {}],
];

const TMOD = 0x89 - 0x80, TL0 = 0x8a - 0x80, TH0 = 0x8c - 0x80, SBUF = 0x99 - 0x80;

export class I8031 extends I8051 {
  /**
   * strict (set by a board that needs it, the Quadraverb 2): the 8051's own timer rules where the core is lenient:
   * counter mode (C/T set) counts pulses on T0 / T1 (none: nothing drives the pins), timer 0 mode 3 splits into TL0
   * (TR0, TF0) and TH0 (counting machine cycles with TR1, setting TF1) while timer 1 keeps running for the baud rate
   * without its interrupt; and the receiver loses a byte that arrives while REN is off or while RI is still set (the
   * byte before not read yet), as the chip does (rxLost counts them by reason) instead of holding it back.
   */
  tick(n) {
    if (!this.strict) { super.tick(n); return; }
    const s = this.sfr, tcon = s[TCON], tmod = s[TMOD];
    const m0 = tmod & 3, m1 = (tmod >> 4) & 3;
    if (m0 === 3) {
      if ((tcon & 0x10) && !(tmod & 0x04)) { const v = s[TL0] + n; if (v > 0xff) s[TCON] |= 0x20; s[TL0] = v & 0xff; }
      if (tcon & 0x40) { const v = s[TH0] + n; if (v > 0xff) s[TCON] |= 0x80; s[TH0] = v & 0xff; }
    } else {
      if ((tcon & 0x10) && !(tmod & 0x04)) this.timer(0, m0, n);
      if ((tcon & 0x40) && !(tmod & 0x40) && m1 !== 3) this.timer(1, m1, n);
    }
    if (this.txDue >= 0 && this.cycles >= this.txDue) { this.tx.push(this.txByte); this.txDue = -1; s[SCON] |= 0x02; }
    if (this.rxQueue.length && this.cycles >= this.rxNext) {
      const v = this.rxQueue.shift();
      // bytes back to back keep their pace; after a pause the next one starts now
      this.rxNext = (this.cycles - this.rxNext < this.byteCycles ? this.rxNext : this.cycles) + this.byteCycles;
      this.rxLost ??= { ren: 0, overrun: 0, f7: 0 };
      const kept = (s[SCON] & 0x10) && !(s[SCON] & 0x01);
      if (!(s[SCON] & 0x10)) this.rxLost.ren++;
      else if (s[SCON] & 0x01) this.rxLost.overrun++;
      if (kept) { s[SBUF] = v; s[SCON] |= 0x01; } else if (v === 0xf7) this.rxLost.f7++; // (a lost F7: often harmless)
    }
  }

  interrupts() {
    const s = this.sfr;
    if (!(s[IE] & 0x80)) return;
    const cur = this.levels.length ? this.levels[this.levels.length - 1] : -1;
    let best = null, bestLevel = -1;
    for (const src of SOURCES) {
      if (!(s[IE] & (1 << src[1])) || !src[2](s)) continue;
      const level = (s[IP] >> src[1]) & 1;
      if (level > cur && level > bestLevel) { best = src; bestLevel = level; }
    }
    if (!best) return;
    best[3](s);
    this.push(this.pc & 0xff); this.push(this.pc >> 8);
    this.pc = best[0];
    this.levels.push(bestLevel);
    this.cycles += 2;
    this.tick(2);
  }
}
