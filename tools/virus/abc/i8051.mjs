// An 8051 core (the Siemens 80C535 / 80C537 superset the Virus A / B / C host runs on), for running the host OS of
// those Virus models in Node (tools/virus/abc/board.mjs). Every 8051 instruction with its machine cycles (12
// oscillator periods each); interrupts with the 80C535's four priority levels; timers 0 / 1 (modes 0-3) and timer 2
// (reload mode); serial port 0 (mode 1: received bytes come from rx(), sent bytes go to tx with TI set one byte time
// later). Ports, the A/D converter and everything off chip go through the board's hooks:
//
//   const cpu = new I8051({ code(a), xread(a), xwrite(a, v), sfrRead(a, rmw) -> value | undefined, sfrWrite(a, v) });
//   cpu.reset(); cpu.step() -> machine cycles
//
// SFR addresses (80C535): P0 80, SP 81, DPL 82, DPH 83, PCON 87, TCON 88, TMOD 89, TL0 8A, TL1 8B, TH0 8C, TH1 8D,
// P1 90, SCON 98, SBUF 99, P2 A0, IEN0 A8, IP0 A9, P3 B0, IEN1 B8, IP1 B9, IRCON C0, CCEN C1, T2CON C8, CRCL CA, CRCH CB,
// TL2 CC, TH2 CD, PSW D0, ADCON D8, ADDAT D9, DAPR DA, ACC E0, P4 E8, B F0, P5 F8.

const ACC = 0xe0, B = 0xf0, PSW = 0xd0, SP = 0x81, DPL = 0x82, DPH = 0x83;
const TCON = 0x88, TMOD = 0x89, TL0 = 0x8a, TL1 = 0x8b, TH0 = 0x8c, TH1 = 0x8d, SCON = 0x98, SBUF = 0x99;
const IEN0 = 0xa8, IP0 = 0xa9, IEN1 = 0xb8, IP1 = 0xb9, IRCON = 0xc0, T2CON = 0xc8, CRCL = 0xca, CRCH = 0xcb, TL2 = 0xcc, TH2 = 0xcd;

// cycles per opcode (1 unless listed)
const CYC = new Uint8Array(256).fill(1);
for (const o of [0x02, 0x10, 0x12, 0x20, 0x22, 0x30, 0x32, 0x40, 0x43, 0x50, 0x53, 0x60, 0x63, 0x70, 0x72, 0x73, 0x75, 0x76, 0x77,
  0x80, 0x82, 0x83, 0x85, 0x86, 0x87, 0x90, 0x92, 0x93, 0xa0, 0xa2, 0xa3, 0xa6, 0xa7, 0xb0, 0xb4, 0xb5, 0xb6, 0xb7, 0xc0, 0xd0,
  0xd5, 0xe0, 0xe2, 0xe3, 0xf0, 0xf2, 0xf3]) CYC[o] = 2;
for (let i = 0; i < 8; i++) { CYC[0x01 + 32 * i] = 2; CYC[0x11 + 32 * i] = 2; CYC[0x88 + i] = 2; CYC[0xa8 + i] = 2; CYC[0xb8 + i] = 2; CYC[0xd8 + i] = 2; }
CYC[0x84] = 4; CYC[0xa4] = 4;
CYC[0xa2] = 1; CYC[0x92] = 2;

// interrupt sources in natural priority order: [vector, group, flag test, flag clear on vectoring]
const SOURCES = [
  [0x03, 0, (c) => (c.sfr[TCON - 0x80] & 0x02) && (c.sfr[IEN0 - 0x80] & 0x01), (c) => { if (c.sfr[TCON - 0x80] & 0x01) c.sfr[TCON - 0x80] &= ~0x02; }],
  [0x43, 0, (c) => (c.sfr[IRCON - 0x80] & 0x01) && (c.sfr[IEN1 - 0x80] & 0x01), (c) => { c.sfr[IRCON - 0x80] &= ~0x01; }],
  [0x0b, 1, (c) => (c.sfr[TCON - 0x80] & 0x20) && (c.sfr[IEN0 - 0x80] & 0x02), (c) => { c.sfr[TCON - 0x80] &= ~0x20; }],
  [0x4b, 1, (c) => (c.sfr[IRCON - 0x80] & 0x02) && (c.sfr[IEN1 - 0x80] & 0x02), (c) => { c.sfr[IRCON - 0x80] &= ~0x02; }],
  [0x13, 2, (c) => (c.sfr[TCON - 0x80] & 0x08) && (c.sfr[IEN0 - 0x80] & 0x04), (c) => { if (c.sfr[TCON - 0x80] & 0x04) c.sfr[TCON - 0x80] &= ~0x08; }],
  [0x53, 2, (c) => (c.sfr[IRCON - 0x80] & 0x04) && (c.sfr[IEN1 - 0x80] & 0x04), (c) => { c.sfr[IRCON - 0x80] &= ~0x04; }],
  [0x1b, 3, (c) => (c.sfr[TCON - 0x80] & 0x80) && (c.sfr[IEN0 - 0x80] & 0x08), (c) => { c.sfr[TCON - 0x80] &= ~0x80; }],
  [0x5b, 3, (c) => (c.sfr[IRCON - 0x80] & 0x08) && (c.sfr[IEN1 - 0x80] & 0x08), (c) => { c.sfr[IRCON - 0x80] &= ~0x08; }],
  [0x23, 4, (c) => (c.sfr[SCON - 0x80] & 0x03) && (c.sfr[IEN0 - 0x80] & 0x10), () => {}],
  [0x63, 4, (c) => (c.sfr[IRCON - 0x80] & 0x10) && (c.sfr[IEN1 - 0x80] & 0x10), (c) => { c.sfr[IRCON - 0x80] &= ~0x10; }],
  [0x2b, 5, (c) => (c.sfr[IRCON - 0x80] & 0xc0) && (c.sfr[IEN0 - 0x80] & 0x20), () => {}],
  [0x6b, 5, (c) => (c.sfr[IRCON - 0x80] & 0x20) && (c.sfr[IEN1 - 0x80] & 0x20), (c) => { c.sfr[IRCON - 0x80] &= ~0x20; }],
];

export class I8051 {
  constructor(bus) {
    this.bus = bus;
    this.iram = new Uint8Array(256);
    this.sfr = new Uint8Array(128);
    this.byteCycles = 320; // one MIDI byte at 31250 baud with a 12 MHz clock (1 us machine cycles)
    this.reset();
  }

  reset() {
    this.iram.fill(0);
    this.sfr.fill(0);
    for (const a of [0x80, 0x90, 0xa0, 0xb0, 0xe8, 0xf8]) this.sfr[a - 0x80] = 0xff;
    this.sfr[SP - 0x80] = 7;
    this.pc = 0;
    this.cycles = 0;
    this.levels = []; // priority levels of the interrupts being served
    this.skipIrq = false;
    this.rxQueue = [];
    this.rxNext = 0;
    this.tx = [];
    this.txDue = -1;
    this.txByte = -1;
    this.trace = null;
  }

  // ---------------------------------------------------------------- serial
  /** MIDI bytes into serial port 0, one byte time apart. */
  rx(bytes) { for (const b of bytes) this.rxQueue.push(b & 0xff); }

  // ---------------------------------------------------------------- memory
  get a() { return this.sfr[ACC - 0x80]; }
  set a(v) { this.sfr[ACC - 0x80] = v & 0xff; }
  get psw() { return this.sfr[PSW - 0x80]; }
  get dptr() { return (this.sfr[DPH - 0x80] << 8) | this.sfr[DPL - 0x80]; }
  set dptr(v) { this.sfr[DPH - 0x80] = (v >> 8) & 0xff; this.sfr[DPL - 0x80] = v & 0xff; }
  get cy() { return this.sfr[PSW - 0x80] >> 7; }
  set cy(v) { if (v) this.sfr[PSW - 0x80] |= 0x80; else this.sfr[PSW - 0x80] &= 0x7f; }
  rb() { return this.sfr[PSW - 0x80] & 0x18; }
  r(n) { return this.iram[this.rb() + n]; }
  setr(n, v) { this.iram[this.rb() + n] = v & 0xff; }

  /** Direct address read (rmw: a read-modify-write instruction reads a port's latch). */
  rd(a, rmw = false) {
    if (a < 0x80) return this.iram[a];
    if (a === PSW) { this.parity(); return this.sfr[PSW - 0x80]; }
    if (this.bus.sfrRead) { const v = this.bus.sfrRead(a, rmw, this); if (v !== undefined) return v & 0xff; }
    return this.sfr[a - 0x80];
  }
  wr(a, v) {
    v &= 0xff;
    if (a < 0x80) { this.iram[a] = v; return; }
    // SBUF written: the byte goes out (the receive buffer keeps the last byte received)
    if (a === SBUF) { this.txByte = v; this.txDue = this.cycles + this.byteCycles; this.sfr[SCON - 0x80] &= ~0x02; return; }
    if (a === IEN0 || a === IEN1 || a === IP0 || a === IP1) this.skipIrq = true;
    this.sfr[a - 0x80] = v;
    if (this.bus.sfrWrite) this.bus.sfrWrite(a, v, this);
  }
  ind(a) { return this.iram[a]; }
  setInd(a, v) { this.iram[a] = v & 0xff; }
  bitAddr(b) { return b < 0x80 ? 0x20 + (b >> 3) : b & 0xf8; }
  getBit(b, rmw = false) { return (this.rd(this.bitAddr(b), rmw) >> (b & 7)) & 1; }
  setBit(b, v) {
    const a = this.bitAddr(b);
    const old = this.rd(a, true);
    this.wr(a, v ? old | (1 << (b & 7)) : old & ~(1 << (b & 7)));
  }
  push(v) { const sp = (this.sfr[SP - 0x80] + 1) & 0xff; this.sfr[SP - 0x80] = sp; this.iram[sp] = v & 0xff; }
  pop() { const sp = this.sfr[SP - 0x80]; const v = this.iram[sp]; this.sfr[SP - 0x80] = (sp - 1) & 0xff; return v; }
  parity() {
    let a = this.sfr[ACC - 0x80]; a ^= a >> 4; a ^= a >> 2; a ^= a >> 1;
    this.sfr[PSW - 0x80] = (this.sfr[PSW - 0x80] & 0xfe) | (a & 1);
  }
  code(a) { return this.bus.code(a & 0xffff); }

  // ---------------------------------------------------------------- arithmetic
  add(v, c) {
    const a = this.a; const r = a + v + c;
    let p = this.sfr[PSW - 0x80] & 0x3b;
    if (r > 0xff) p |= 0x80;
    if ((a & 0xf) + (v & 0xf) + c > 0xf) p |= 0x40;
    if (((a ^ r) & (v ^ r) & 0x80)) p |= 0x04;
    this.sfr[PSW - 0x80] = p; this.a = r;
  }
  subb(v) {
    const a = this.a; const c = this.cy; const r = a - v - c;
    let p = this.sfr[PSW - 0x80] & 0x3b;
    if (r < 0) p |= 0x80;
    if ((a & 0xf) - (v & 0xf) - c < 0) p |= 0x40;
    if (((a ^ v) & (a ^ r) & 0x80)) p |= 0x04;
    this.sfr[PSW - 0x80] = p; this.a = r & 0xff;
  }

  // ---------------------------------------------------------------- execution
  step() {
    const pc = this.pc;
    if (this.trace) this.trace(this, pc);
    const op = this.code(pc);
    let n = CYC[op];
    const b1 = () => this.code(pc + 1), b2 = () => this.code(pc + 2);
    const rel = (o) => ((o & 0x80) ? o - 256 : o);
    let npc = (pc + 1) & 0xffff;
    const lo = op & 0x0f;
    // operand of the A-group (x4 #imm, x5 dir, x6/x7 @Ri, x8-xF Rn)
    const srcA = () => {
      if (lo === 4) { npc = (pc + 2) & 0xffff; return b1(); }
      if (lo === 5) { npc = (pc + 2) & 0xffff; return this.rd(b1()); }
      if (lo === 6 || lo === 7) return this.ind(this.r(lo & 1));
      return this.r(lo & 7);
    };
    switch (op) {
      case 0x00: break;
      case 0x02: npc = (b1() << 8) | b2(); break;
      case 0x03: { const a = this.a; this.a = (a >> 1) | ((a & 1) << 7); break; }
      case 0x04: this.a = this.a + 1; break;
      case 0x05: { const d = b1(); this.wr(d, this.rd(d, true) + 1); npc = pc + 2; break; }
      case 0x06: case 0x07: { const i = this.r(op & 1); this.setInd(i, this.ind(i) + 1); break; }
      case 0x10: { const bit = b1(); npc = (pc + 3) & 0xffff; if (this.getBit(bit, true)) { this.setBit(bit, 0); npc = (npc + rel(b2())) & 0xffff; } break; }
      case 0x12: { const t = (b1() << 8) | b2(); npc = (pc + 3) & 0xffff; this.push(npc & 0xff); this.push(npc >> 8); npc = t; break; }
      case 0x13: { const a = this.a; const c = this.cy; this.cy = a & 1; this.a = (a >> 1) | (c << 7); break; }
      case 0x14: this.a = this.a - 1; break;
      case 0x15: { const d = b1(); this.wr(d, this.rd(d, true) - 1); npc = pc + 2; break; }
      case 0x16: case 0x17: { const i = this.r(op & 1); this.setInd(i, this.ind(i) - 1); break; }
      case 0x20: { npc = (pc + 3) & 0xffff; if (this.getBit(b1())) npc = (npc + rel(b2())) & 0xffff; break; }
      case 0x22: { const h = this.pop(); const l = this.pop(); npc = (h << 8) | l; break; }
      case 0x23: { const a = this.a; this.a = ((a << 1) | (a >> 7)); break; }
      case 0x30: { npc = (pc + 3) & 0xffff; if (!this.getBit(b1())) npc = (npc + rel(b2())) & 0xffff; break; }
      case 0x32: { const h = this.pop(); const l = this.pop(); npc = (h << 8) | l; this.levels.pop(); this.skipIrq = true; break; }
      case 0x33: { const a = this.a; const c = this.cy; this.cy = a >> 7; this.a = (a << 1) | c; break; }
      case 0x40: npc = (pc + 2) & 0xffff; if (this.cy) npc = (npc + rel(b1())) & 0xffff; break;
      case 0x42: { const d = b1(); this.wr(d, this.rd(d, true) | this.a); npc = pc + 2; break; }
      case 0x43: { const d = b1(); this.wr(d, this.rd(d, true) | b2()); npc = pc + 3; break; }
      case 0x50: npc = (pc + 2) & 0xffff; if (!this.cy) npc = (npc + rel(b1())) & 0xffff; break;
      case 0x52: { const d = b1(); this.wr(d, this.rd(d, true) & this.a); npc = pc + 2; break; }
      case 0x53: { const d = b1(); this.wr(d, this.rd(d, true) & b2()); npc = pc + 3; break; }
      case 0x60: npc = (pc + 2) & 0xffff; if (!this.a) npc = (npc + rel(b1())) & 0xffff; break;
      case 0x62: { const d = b1(); this.wr(d, this.rd(d, true) ^ this.a); npc = pc + 2; break; }
      case 0x63: { const d = b1(); this.wr(d, this.rd(d, true) ^ b2()); npc = pc + 3; break; }
      case 0x70: npc = (pc + 2) & 0xffff; if (this.a) npc = (npc + rel(b1())) & 0xffff; break;
      case 0x72: this.cy = this.cy | this.getBit(b1()); npc = pc + 2; break;
      case 0x73: npc = (this.a + this.dptr) & 0xffff; break;
      case 0x74: this.a = b1(); npc = pc + 2; break;
      case 0x75: this.wr(b1(), b2()); npc = pc + 3; break;
      case 0x76: case 0x77: this.setInd(this.r(op & 1), b1()); npc = pc + 2; break;
      case 0x80: npc = (pc + 2 + rel(b1())) & 0xffff; break;
      case 0x82: this.cy = this.cy & this.getBit(b1()); npc = pc + 2; break;
      case 0x83: this.a = this.code((pc + 1 + this.a) & 0xffff); break;
      case 0x84: {
        const a = this.a, b = this.rd(B);
        let p = this.sfr[PSW - 0x80] & 0x7b;
        if (b === 0) p |= 0x04; else { this.a = Math.floor(a / b); this.wr(B, a % b); }
        this.sfr[PSW - 0x80] = p; break;
      }
      case 0x85: this.wr(b2(), this.rd(b1())); npc = pc + 3; break;
      case 0x86: case 0x87: this.wr(b1(), this.ind(this.r(op & 1))); npc = pc + 2; break;
      case 0x90: this.dptr = (b1() << 8) | b2(); npc = pc + 3; break;
      case 0x92: this.setBit(b1(), this.cy); npc = pc + 2; break;
      case 0x93: this.a = this.code((this.a + this.dptr) & 0xffff); break;
      case 0xa0: this.cy = this.cy | (this.getBit(b1()) ^ 1); npc = pc + 2; break;
      case 0xa2: this.cy = this.getBit(b1()); npc = pc + 2; break;
      case 0xa3: this.dptr = (this.dptr + 1) & 0xffff; break;
      case 0xa4: {
        const r = this.a * this.rd(B);
        let p = this.sfr[PSW - 0x80] & 0x7b;
        if (r > 0xff) p |= 0x04;
        this.sfr[PSW - 0x80] = p; this.a = r & 0xff; this.wr(B, r >> 8); break;
      }
      case 0xa5: throw new Error(`undefined opcode A5 at ${pc.toString(16)}`);
      case 0xa6: case 0xa7: this.setInd(this.r(op & 1), this.rd(b1())); npc = pc + 2; break;
      case 0xb0: this.cy = this.cy & (this.getBit(b1()) ^ 1); npc = pc + 2; break;
      case 0xb2: { const bit = b1(); this.setBit(bit, this.getBit(bit, true) ^ 1); npc = pc + 2; break; }
      case 0xb3: this.cy = this.cy ^ 1; break;
      case 0xb4: case 0xb5: case 0xb6: case 0xb7: case 0xb8: case 0xb9: case 0xba: case 0xbb: case 0xbc: case 0xbd: case 0xbe: case 0xbf: {
        let x, y;
        if (op === 0xb4) { x = this.a; y = b1(); } else if (op === 0xb5) { x = this.a; y = this.rd(b1()); } else if (op < 0xb8) { x = this.ind(this.r(op & 1)); y = b1(); } else { x = this.r(op & 7); y = b1(); }
        this.cy = x < y ? 1 : 0;
        npc = (pc + 3) & 0xffff;
        if (x !== y) npc = (npc + rel(b2())) & 0xffff;
        break;
      }
      case 0xc0: this.push(this.rd(b1())); npc = pc + 2; break;
      case 0xc2: this.setBit(b1(), 0); npc = pc + 2; break;
      case 0xc3: this.cy = 0; break;
      case 0xc4: { const a = this.a; this.a = ((a << 4) | (a >> 4)); break; }
      case 0xc5: { const d = b1(); const v = this.rd(d, true); this.wr(d, this.a); this.a = v; npc = pc + 2; break; }
      case 0xc6: case 0xc7: { const i = this.r(op & 1); const v = this.ind(i); this.setInd(i, this.a); this.a = v; break; }
      case 0xd0: this.wr(b1(), this.pop()); npc = pc + 2; break;
      case 0xd2: this.setBit(b1(), 1); npc = pc + 2; break;
      case 0xd3: this.cy = 1; break;
      case 0xd4: {
        let a = this.a; let c = this.cy;
        if ((a & 0xf) > 9 || (this.sfr[PSW - 0x80] & 0x40)) { a += 6; if (a > 0xff) c = 1; a &= 0x1ff; }
        if (((a >> 4) & 0x1f) > 9 || c) { a += 0x60; if (a > 0xff) c = 1; }
        this.a = a & 0xff; this.cy = c; break;
      }
      case 0xd5: { const d = b1(); const v = (this.rd(d, true) - 1) & 0xff; this.wr(d, v); npc = (pc + 3) & 0xffff; if (v) npc = (npc + rel(b2())) & 0xffff; break; }
      case 0xd6: case 0xd7: { const i = this.r(op & 1); const v = this.ind(i); this.setInd(i, (v & 0xf0) | (this.a & 0x0f)); this.a = (this.a & 0xf0) | (v & 0x0f); break; }
      case 0xe0: this.a = this.bus.xread(this.dptr, this); break;
      case 0xe2: case 0xe3: this.a = this.bus.xread((this.sfr[0xa0 - 0x80] << 8) | this.r(op & 1), this); break;
      case 0xe4: this.a = 0; break;
      case 0xe5: this.a = this.rd(b1()); npc = pc + 2; break;
      case 0xf0: this.bus.xwrite(this.dptr, this.a, this); break;
      case 0xf2: case 0xf3: this.bus.xwrite((this.sfr[0xa0 - 0x80] << 8) | this.r(op & 1), this.a, this); break;
      case 0xf4: this.a = ~this.a; break;
      case 0xf5: this.wr(b1(), this.a); npc = pc + 2; break;
      case 0xf6: case 0xf7: this.setInd(this.r(op & 1), this.a); break;
      default: {
        const hi = op & 0xf0;
        if ((op & 0x1f) === 0x01) { npc = (((pc + 2) & 0xf800) | ((op & 0xe0) << 3) | b1()); break; } // AJMP
        if ((op & 0x1f) === 0x11) { const r = (pc + 2) & 0xffff; this.push(r & 0xff); this.push(r >> 8); npc = (r & 0xf800) | ((op & 0xe0) << 3) | b1(); break; } // ACALL
        if (lo >= 8) {
          const n7 = op & 7;
          switch (hi) {
            case 0x00: this.setr(n7, this.r(n7) + 1); break;
            case 0x10: this.setr(n7, this.r(n7) - 1); break;
            case 0x20: this.add(this.r(n7), 0); break;
            case 0x30: this.add(this.r(n7), this.cy); break;
            case 0x40: this.a = this.a | this.r(n7); break;
            case 0x50: this.a = this.a & this.r(n7); break;
            case 0x60: this.a = this.a ^ this.r(n7); break;
            case 0x70: this.setr(n7, b1()); npc = pc + 2; break;
            case 0x80: this.wr(b1(), this.r(n7)); npc = pc + 2; break;
            case 0x90: this.subb(this.r(n7)); break;
            case 0xa0: this.setr(n7, this.rd(b1())); npc = pc + 2; break;
            case 0xc0: { const v = this.r(n7); this.setr(n7, this.a); this.a = v; break; }
            case 0xd0: { const v = (this.r(n7) - 1) & 0xff; this.setr(n7, v); npc = (pc + 2) & 0xffff; if (v) npc = (npc + rel(b1())) & 0xffff; break; }
            case 0xe0: this.a = this.r(n7); break;
            case 0xf0: this.setr(n7, this.a); break;
            default: throw new Error(`opcode ${op.toString(16)} at ${pc.toString(16)}`);
          }
          break;
        }
        // A-group with #imm / dir / @Ri
        switch (hi) {
          case 0x20: this.add(srcA(), 0); break;
          case 0x30: this.add(srcA(), this.cy); break;
          case 0x40: this.a = this.a | srcA(); break;
          case 0x50: this.a = this.a & srcA(); break;
          case 0x60: this.a = this.a ^ srcA(); break;
          case 0x90: this.subb(srcA()); break;
          case 0xe0: this.a = srcA(); break; // E6/E7
          default: throw new Error(`opcode ${op.toString(16)} at ${pc.toString(16)}`);
        }
      }
    }
    this.pc = npc & 0xffff;
    this.cycles += n;
    this.tick(n);
    if (this.skipIrq) this.skipIrq = false;
    else this.interrupts();
    return n;
  }

  // ---------------------------------------------------------------- peripherals
  tick(n) {
    const s = this.sfr;
    const tcon = s[TCON - 0x80], tmod = s[TMOD - 0x80];
    // timer 0 / 1 (count machine cycles; gate and counter inputs not modelled)
    if (tcon & 0x10) this.timer(0, tmod & 3, n);
    if ((tcon & 0x40) && (tmod & 0x30) !== 0x30) this.timer(1, (tmod >> 4) & 3, n);
    // timer 2: input f/12 (T2I = 01), f/24 with T2PS; reload from CRC in mode 10
    const t2 = s[T2CON - 0x80];
    if ((t2 & 3) === 1) {
      this.t2frac = (this.t2frac || 0) + n;
      const div = (t2 & 0x80) ? 2 : 1;
      while (this.t2frac >= div) {
        this.t2frac -= div;
        let v = ((s[TH2 - 0x80] << 8) | s[TL2 - 0x80]) + 1;
        if (v > 0xffff) { v = (t2 & 0x18) === 0x10 ? ((s[CRCH - 0x80] << 8) | s[CRCL - 0x80]) : 0; s[IRCON - 0x80] |= 0x40; }
        s[TH2 - 0x80] = v >> 8; s[TL2 - 0x80] = v & 0xff;
      }
    }
    // serial port 0: a sent byte is done one byte time later (TI); received bytes one byte time apart (RI)
    if (this.txDue >= 0 && this.cycles >= this.txDue) { this.tx.push(this.txByte); this.txDue = -1; s[SCON - 0x80] |= 0x02; }
    // (a byte waits while RI is still set: no overrun in the emulator)
    if (this.rxQueue.length && this.cycles >= this.rxNext && (s[SCON - 0x80] & 0x11) === 0x10) {
      s[SBUF - 0x80] = this.rxQueue.shift();
      s[SCON - 0x80] |= 0x01;
      this.rxNext = this.cycles + this.byteCycles;
    }
  }
  timer(t, mode, n) {
    const s = this.sfr;
    const TL = t ? TL1 : TL0, TH = t ? TH1 : TH0, TF = t ? 0x80 : 0x20;
    for (let i = 0; i < n; i++) {
      if (mode === 2) {
        const v = s[TL - 0x80] + 1;
        if (v > 0xff) { s[TL - 0x80] = s[TH - 0x80]; s[TCON - 0x80] |= TF; } else s[TL - 0x80] = v;
      } else if (mode === 1 || mode === 0) {
        const bits = mode ? 16 : 13;
        let v = mode ? ((s[TH - 0x80] << 8) | s[TL - 0x80]) : ((s[TH - 0x80] << 5) | (s[TL - 0x80] & 0x1f));
        v += 1;
        if (v >= 1 << bits) { v = 0; s[TCON - 0x80] |= TF; }
        if (mode) { s[TH - 0x80] = v >> 8; s[TL - 0x80] = v & 0xff; } else { s[TH - 0x80] = v >> 5; s[TL - 0x80] = (s[TL - 0x80] & 0xe0) | (v & 0x1f); }
      } else {
        // mode 3: timer 0 splits (TL0 with TF0; TH0 counts with TR1 and sets TF1)
        if (t === 0) {
          const v = s[TL0 - 0x80] + 1; s[TL0 - 0x80] = v; if (v > 0xff) s[TCON - 0x80] |= 0x20;
          if (s[TCON - 0x80] & 0x40) { const w = s[TH0 - 0x80] + 1; s[TH0 - 0x80] = w; if (w > 0xff) s[TCON - 0x80] |= 0x80; }
        }
      }
    }
  }
  interrupts() {
    const ien0 = this.sfr[IEN0 - 0x80];
    if (!(ien0 & 0x80)) return;
    const cur = this.levels.length ? this.levels[this.levels.length - 1] : -1;
    let best = null, bestLevel = -1;
    for (const src of SOURCES) {
      if (!src[2](this)) continue;
      const g = src[1];
      const level = (((this.sfr[IP1 - 0x80] >> g) & 1) << 1) | ((this.sfr[IP0 - 0x80] >> g) & 1);
      if (level > cur && level > bestLevel) { best = src; bestLevel = level; }
    }
    if (!best) return;
    best[3](this);
    this.push(this.pc & 0xff); this.push(this.pc >> 8);
    this.pc = best[0];
    this.levels.push(bestLevel);
    this.cycles += 2;
    this.tick(2);
  }
}
