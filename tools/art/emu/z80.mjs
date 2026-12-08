// A Z80 for running effects-unit firmware from reset (the ART Multiverb Alpha 2 family first): every documented
// instruction, the undocumented ones firmware uses (IXH / IXL / IYH / IYL, SLL, the DDCB register copies, ED NOPs),
// the X / Y flag bits, the R register, T-state timing per instruction, and the interrupt system: IM 0 / 1 / 2 on the
// INT line (level, sampled after each instruction, one instruction late after EI), NMI (edge) and HALT.
//
//   const cpu = new Z80({ read(a), write(a, v), input(port16), output(port16, v), irq() -> bool, vector() -> byte })
//   cpu.step()        one instruction (or an interrupt acceptance, or 4 T while halted); returns its T-states
//   cpu.cycles        T-states since reset;  cpu.nmi() raises NMI
//
// Decoding follows the x / y / z / p / q scheme of "Decoding Z80 opcodes"; timings are the Zilog manual's (prefixed
// forms include the prefix's 4 T). tools/art/z80.py is the older Python core (no interrupts, no timing) whose results
// the generator used; tests/art-z80.test.js checks this one.

export const FS = 0x80, FZ = 0x40, FY = 0x20, FH = 0x10, FX = 0x08, FP = 0x04, FN = 0x02, FC = 0x01;
const SZ = new Uint8Array(256), SZP = new Uint8Array(256);
for (let v = 0; v < 256; v++) {
  SZ[v] = (v & 0xa8) | (v ? 0 : FZ);
  let p = v; p ^= p >> 4; p ^= p >> 2; p ^= p >> 1;
  SZP[v] = SZ[v] | (p & 1 ? 0 : FP);
}
const IM_OF = [0, 0, 1, 2, 0, 0, 1, 2];

export class Z80 {
  constructor(bus) {
    this.bus = bus;
    this.rd = bus.read;
    this.wr = bus.write;
    this.reset();
  }

  reset() {
    this.a = 0xff; this.f = 0xff; this.b = 0; this.c = 0; this.d = 0; this.e = 0; this.h = 0; this.l = 0;
    this.a2 = 0xff; this.f2 = 0xff; this.b2 = 0; this.c2 = 0; this.d2 = 0; this.e2 = 0; this.h2 = 0; this.l2 = 0;
    this.ix = 0xffff; this.iy = 0xffff; this.sp = 0xffff; this.pc = 0;
    this.i = 0; this.r = 0; this.r7 = 0;
    this.iff1 = 0; this.iff2 = 0; this.im = 0;
    this.halted = false; this.eiDelay = false; this.nmiPending = false;
    this.cycles = 0;
    this.ints = 0; // interrupts accepted (NMI and maskable)
    this.irqs = 0; // maskable interrupts accepted
  }

  /** Save / restore every register (for snapshots). */
  save() {
    const o = {};
    for (const k of ['a', 'f', 'b', 'c', 'd', 'e', 'h', 'l', 'a2', 'f2', 'b2', 'c2', 'd2', 'e2', 'h2', 'l2', 'ix', 'iy', 'sp', 'pc', 'i', 'r', 'r7', 'iff1', 'iff2', 'im', 'halted', 'eiDelay', 'nmiPending', 'cycles', 'ints', 'irqs']) o[k] = this[k];
    return o;
  }
  load(o) { Object.assign(this, o); }

  nmi() { this.nmiPending = true; }

  // ------------------------------------------------------------------ memory helpers
  fetch() { const v = this.rd(this.pc); this.pc = (this.pc + 1) & 0xffff; return v; }
  fetchOp() { this.r = (this.r + 1) & 0x7f; return this.fetch(); }
  fetchS() { const v = this.fetch(); return v < 0x80 ? v : v - 0x100; }
  fetch16() { const lo = this.fetch(); return lo | (this.fetch() << 8); }
  read16(a) { return this.rd(a) | (this.rd((a + 1) & 0xffff) << 8); }
  write16(a, v) { this.wr(a, v & 0xff); this.wr((a + 1) & 0xffff, (v >> 8) & 0xff); }
  push(v) { this.sp = (this.sp - 1) & 0xffff; this.wr(this.sp, (v >> 8) & 0xff); this.sp = (this.sp - 1) & 0xffff; this.wr(this.sp, v & 0xff); }
  pop() { const v = this.rd(this.sp) | (this.rd((this.sp + 1) & 0xffff) << 8); this.sp = (this.sp + 2) & 0xffff; return v; }

  get bc() { return (this.b << 8) | this.c; }
  set bc(v) { this.b = (v >> 8) & 0xff; this.c = v & 0xff; }
  get de() { return (this.d << 8) | this.e; }
  set de(v) { this.d = (v >> 8) & 0xff; this.e = v & 0xff; }
  get hl() { return (this.h << 8) | this.l; }
  set hl(v) { this.h = (v >> 8) & 0xff; this.l = v & 0xff; }
  get af() { return (this.a << 8) | this.f; }
  set af(v) { this.a = (v >> 8) & 0xff; this.f = v & 0xff; }

  // xy: 0 = HL, 1 = IX, 2 = IY
  getHL(xy) { return xy === 0 ? (this.h << 8) | this.l : xy === 1 ? this.ix : this.iy; }
  setHL(xy, v) { v &= 0xffff; if (xy === 0) { this.h = v >> 8; this.l = v & 0xff; } else if (xy === 1) this.ix = v; else this.iy = v; }
  /** rp table: BC DE HL SP */
  getRP(p, xy) { return p === 0 ? this.bc : p === 1 ? this.de : p === 2 ? this.getHL(xy) : this.sp; }
  setRP(p, v, xy) { v &= 0xffff; if (p === 0) this.bc = v; else if (p === 1) this.de = v; else if (p === 2) this.setHL(xy, v); else this.sp = v; }
  /** rp2 table: BC DE HL AF */
  getRP2(p, xy) { return p === 3 ? this.af : this.getRP(p, xy); }
  setRP2(p, v, xy) { if (p === 3) this.af = v; else this.setRP(p, v, xy); }
  /** r table B C D E H L - A (6 = (HL) is handled by the caller); with xy, H / L are IXH / IXL (IYH / IYL). */
  getR(r, xy) {
    switch (r) {
      case 0: return this.b; case 1: return this.c; case 2: return this.d; case 3: return this.e;
      case 4: return xy === 0 ? this.h : (this.getHL(xy) >> 8);
      case 5: return xy === 0 ? this.l : (this.getHL(xy) & 0xff);
      default: return this.a;
    }
  }
  setR(r, v, xy) {
    switch (r) {
      case 0: this.b = v; break; case 1: this.c = v; break; case 2: this.d = v; break; case 3: this.e = v; break;
      case 4: if (xy === 0) this.h = v; else this.setHL(xy, (this.getHL(xy) & 0xff) | (v << 8)); break;
      case 5: if (xy === 0) this.l = v; else this.setHL(xy, (this.getHL(xy) & 0xff00) | v); break;
      default: this.a = v;
    }
  }
  /** The (HL) operand's address: HL, or IX / IY + d (d fetched here). */
  addrHL(xy) { return xy === 0 ? (this.h << 8) | this.l : (this.getHL(xy) + this.fetchS()) & 0xffff; }
  cond(c) {
    const f = this.f;
    switch (c) {
      case 0: return !(f & FZ); case 1: return !!(f & FZ); case 2: return !(f & FC); case 3: return !!(f & FC);
      case 4: return !(f & FP); case 5: return !!(f & FP); case 6: return !(f & FS); default: return !!(f & FS);
    }
  }

  // ------------------------------------------------------------------ ALU
  alu(op, v) {
    const a = this.a;
    let r;
    switch (op) {
      case 0: case 1:
        r = a + v + (op === 1 ? this.f & FC : 0);
        this.f = SZ[r & 0xff] | ((r >> 8) & FC) | ((a ^ v ^ r) & FH) | ((~(a ^ v) & (a ^ r) & 0x80) ? FP : 0);
        this.a = r & 0xff; return;
      case 2: case 3: case 7:
        r = a - v - (op === 3 ? this.f & FC : 0);
        { const f = ((r >> 8) & FC) | FN | ((a ^ v ^ r) & FH) | (((a ^ v) & (a ^ r) & 0x80) ? FP : 0);
          if (op === 7) { this.f = (SZ[r & 0xff] & ~(FX | FY)) | (v & (FX | FY)) | f; return; }
          this.f = SZ[r & 0xff] | f; }
        this.a = r & 0xff; return;
      case 4: this.a = a & v; this.f = SZP[this.a] | FH; return;
      case 5: this.a = a ^ v; this.f = SZP[this.a]; return;
      default: this.a = a | v; this.f = SZP[this.a];
    }
  }
  inc8(v) { const r = (v + 1) & 0xff; this.f = (this.f & FC) | SZ[r] | ((r & 0x0f) === 0 ? FH : 0) | (r === 0x80 ? FP : 0); return r; }
  dec8(v) { const r = (v - 1) & 0xff; this.f = (this.f & FC) | SZ[r] | FN | ((r & 0x0f) === 0x0f ? FH : 0) | (r === 0x7f ? FP : 0); return r; }
  add16(a, v) {
    const r = a + v;
    this.f = (this.f & (FS | FZ | FP)) | ((r >> 16) & FC) | (((a ^ v ^ r) >> 8) & FH) | ((r >> 8) & (FX | FY));
    return r & 0xffff;
  }
  adc16(v) {
    const a = this.hl, r = a + v + (this.f & FC);
    this.f = ((r >> 8) & (FS | FX | FY)) | ((r & 0xffff) ? 0 : FZ) | (((a ^ v ^ r) >> 8) & FH) | ((~(a ^ v) & (a ^ r) & 0x8000) ? FP : 0) | ((r >> 16) & FC);
    this.hl = r & 0xffff;
  }
  sbc16(v) {
    const a = this.hl, r = a - v - (this.f & FC);
    this.f = ((r >> 8) & (FS | FX | FY)) | ((r & 0xffff) ? 0 : FZ) | (((a ^ v ^ r) >> 8) & FH) | (((a ^ v) & (a ^ r) & 0x8000) ? FP : 0) | FN | ((r >> 16) & FC);
    this.hl = r & 0xffff;
  }
  rot(op, v) {
    let c, r;
    switch (op) {
      case 0: c = v >> 7; r = ((v << 1) | c) & 0xff; break;
      case 1: c = v & 1; r = (v >> 1) | (c << 7); break;
      case 2: c = v >> 7; r = ((v << 1) | (this.f & FC)) & 0xff; break;
      case 3: c = v & 1; r = (v >> 1) | ((this.f & FC) << 7); break;
      case 4: c = v >> 7; r = (v << 1) & 0xff; break;
      case 5: c = v & 1; r = (v >> 1) | (v & 0x80); break;
      case 6: c = v >> 7; r = ((v << 1) | 1) & 0xff; break;
      default: c = v & 1; r = v >> 1;
    }
    this.f = SZP[r] | c;
    return r;
  }
  daa() {
    const a = this.a, lo = a & 0x0f;
    let diff = 0, c = this.f & FC, h;
    if ((this.f & FH) || lo > 9) diff = 0x06;
    if (c || a > 0x99) { diff |= 0x60; c = FC; }
    if (this.f & FN) { h = (this.f & FH) && lo < 6 ? FH : 0; this.a = (a - diff) & 0xff; } else { h = lo > 9 ? FH : 0; this.a = (a + diff) & 0xff; }
    this.f = SZP[this.a] | h | (this.f & FN) | c;
  }

  // ------------------------------------------------------------------ execution
  /** One instruction, or an interrupt acceptance; returns its T-states (also added to cycles). */
  step() {
    let t;
    if (this.nmiPending) {
      this.nmiPending = false;
      this.halted = false; this.iff2 = this.iff1; this.iff1 = 0;
      this.r = (this.r + 1) & 0x7f;
      this.push(this.pc); this.pc = 0x66;
      this.cycles += 11; this.ints++;
      return 11;
    }
    if (this.iff1 && !this.eiDelay && this.bus.irq()) {
      this.halted = false; this.iff1 = 0; this.iff2 = 0;
      this.r = (this.r + 1) & 0x7f;
      this.ints++; this.irqs++;
      if (this.im === 2) {
        const v = this.bus.vector ? this.bus.vector() : 0xff;
        this.push(this.pc); this.pc = this.read16(((this.i << 8) | v) & 0xffff); t = 19;
      } else {
        const v = this.im === 1 ? 0xff : (this.bus.vector ? this.bus.vector() : 0xff);
        this.push(this.pc); this.pc = v & 0x38; t = 13; // IM 0: the RST instruction on the bus
      }
      this.cycles += t;
      return t;
    }
    this.eiDelay = false;
    if (this.halted) { this.r = (this.r + 1) & 0x7f; this.cycles += 4; return 4; }
    t = this.exec(this.fetchOp(), 0);
    this.cycles += t;
    return t;
  }

  exec(op, xy) {
    const x = op >> 6, y = (op >> 3) & 7, z = op & 7, p = y >> 1, q = y & 1;
    if (x === 1) {
      if (op === 0x76) { this.halted = true; return 4; }
      if (y === 6) { const a = this.addrHL(xy); this.wr(a, this.getR(z, 0)); return xy ? 15 : 7; }
      if (z === 6) { const a = this.addrHL(xy); this.setR(y, this.rd(a), 0); return xy ? 15 : 7; }
      this.setR(y, this.getR(z, xy), xy);
      return 4;
    }
    if (x === 2) {
      if (z === 6) { this.alu(y, this.rd(this.addrHL(xy))); return xy ? 15 : 7; }
      this.alu(y, this.getR(z, xy));
      return 4;
    }
    if (x === 0) {
      switch (z) {
        case 0:
          switch (y) {
            case 0: return 4;
            case 1: { let s = this.a; this.a = this.a2; this.a2 = s; s = this.f; this.f = this.f2; this.f2 = s; return 4; }
            case 2: { const d = this.fetchS(); this.b = (this.b - 1) & 0xff; if (this.b) { this.pc = (this.pc + d) & 0xffff; return 13; } return 8; }
            case 3: { const d = this.fetchS(); this.pc = (this.pc + d) & 0xffff; return 12; }
            default: { const d = this.fetchS(); if (this.cond(y - 4)) { this.pc = (this.pc + d) & 0xffff; return 12; } return 7; }
          }
        case 1:
          if (!q) { this.setRP(p, this.fetch16(), xy); return 10; }
          this.setHL(xy, this.add16(this.getHL(xy), this.getRP(p, xy)));
          return 11;
        case 2:
          switch (y) {
            case 0: this.wr(this.bc, this.a); return 7;
            case 1: this.a = this.rd(this.bc); return 7;
            case 2: this.wr(this.de, this.a); return 7;
            case 3: this.a = this.rd(this.de); return 7;
            case 4: this.write16(this.fetch16(), this.getHL(xy)); return 16;
            case 5: this.setHL(xy, this.read16(this.fetch16())); return 16;
            case 6: this.wr(this.fetch16(), this.a); return 13;
            default: this.a = this.rd(this.fetch16()); return 13;
          }
        case 3: this.setRP(p, this.getRP(p, xy) + (q ? -1 : 1), xy); return 6;
        case 4: case 5:
          if (y === 6) {
            const a = this.addrHL(xy);
            const v = this.rd(a);
            this.wr(a, z === 4 ? this.inc8(v) : this.dec8(v));
            return xy ? 19 : 11;
          }
          this.setR(y, z === 4 ? this.inc8(this.getR(y, xy)) : this.dec8(this.getR(y, xy)), xy);
          return 4;
        case 6:
          if (y === 6) { const a = this.addrHL(xy); this.wr(a, this.fetch()); return xy ? 15 : 10; }
          this.setR(y, this.fetch(), xy);
          return 7;
        default: {
          const a = this.a, keep = this.f & (FS | FZ | FP);
          switch (y) {
            case 0: this.a = ((a << 1) | (a >> 7)) & 0xff; this.f = keep | (this.a & (FX | FY)) | (a >> 7); break;
            case 1: this.a = (a >> 1) | ((a & 1) << 7); this.f = keep | (this.a & (FX | FY)) | (a & 1); break;
            case 2: this.a = ((a << 1) | (this.f & FC)) & 0xff; this.f = keep | (this.a & (FX | FY)) | (a >> 7); break;
            case 3: this.a = (a >> 1) | ((this.f & FC) << 7); this.f = keep | (this.a & (FX | FY)) | (a & 1); break;
            case 4: this.daa(); break;
            case 5: this.a = a ^ 0xff; this.f = (this.f & (FS | FZ | FP | FC)) | FH | FN | (this.a & (FX | FY)); break;
            case 6: this.f = keep | FC | (a & (FX | FY)); break;
            default: this.f = ((this.f & (FS | FZ | FP | FC)) | ((this.f & FC) << 4) | (a & (FX | FY))) ^ FC;
          }
          return 4;
        }
      }
    }
    // x === 3
    switch (z) {
      case 0: if (this.cond(y)) { this.pc = this.pop(); return 11; } return 5;
      case 1:
        if (!q) { this.setRP2(p, this.pop(), xy); return 10; }
        switch (p) {
          case 0: this.pc = this.pop(); return 10;
          case 1: {
            let s;
            s = this.b; this.b = this.b2; this.b2 = s; s = this.c; this.c = this.c2; this.c2 = s;
            s = this.d; this.d = this.d2; this.d2 = s; s = this.e; this.e = this.e2; this.e2 = s;
            s = this.h; this.h = this.h2; this.h2 = s; s = this.l; this.l = this.l2; this.l2 = s;
            return 4;
          }
          case 2: this.pc = this.getHL(xy); return 4;
          default: this.sp = this.getHL(xy); return 6;
        }
      case 2: { const nn = this.fetch16(); if (this.cond(y)) this.pc = nn; return 10; }
      case 3:
        switch (y) {
          case 0: this.pc = this.fetch16(); return 10;
          case 1: return this.execCB(xy);
          case 2: { const n = this.fetch(); this.bus.output((this.a << 8) | n, this.a); return 11; }
          case 3: { const n = this.fetch(); this.a = this.bus.input((this.a << 8) | n) & 0xff; return 11; }
          case 4: { const v = this.read16(this.sp); this.write16(this.sp, this.getHL(xy)); this.setHL(xy, v); return 19; }
          case 5: { const v = this.de; this.de = this.hl; this.hl = v; return 4; }
          case 6: this.iff1 = 0; this.iff2 = 0; return 4;
          default: this.iff1 = 1; this.iff2 = 1; this.eiDelay = true; return 4;
        }
      case 4: { const nn = this.fetch16(); if (this.cond(y)) { this.push(this.pc); this.pc = nn; return 17; } return 10; }
      case 5:
        if (!q) { this.push(this.getRP2(p, xy)); return 11; }
        switch (p) {
          case 0: { const nn = this.fetch16(); this.push(this.pc); this.pc = nn; return 17; }
          case 1: return 4 + this.exec(this.fetchOp(), 1);
          case 2: return this.execED();
          default: return 4 + this.exec(this.fetchOp(), 2);
        }
      case 6: this.alu(y, this.fetch()); return 7;
      default: this.push(this.pc); this.pc = y << 3; return 11;
    }
  }

  execCB(xy) {
    let a, op, v;
    if (xy) { a = (this.getHL(xy) + this.fetchS()) & 0xffff; op = this.fetch(); v = this.rd(a); } else {
      op = this.fetchOp();
      if ((op & 7) === 6) { a = this.hl; v = this.rd(a); } else v = this.getR(op & 7, 0);
    }
    const x = op >> 6, y = (op >> 3) & 7, z = op & 7;
    if (x === 1) {
      this.f = (this.f & FC) | FH | (v & (FX | FY)) | ((v & (1 << y)) ? (y === 7 ? FS : 0) : (FZ | FP));
      return xy ? 16 : z === 6 ? 12 : 8;
    }
    const r = x === 0 ? this.rot(y, v) : x === 2 ? v & ~(1 << y) : v | (1 << y);
    if (xy) { this.wr(a, r); if (z !== 6) this.setR(z, r, 0); return 19; }
    if (z === 6) { this.wr(a, r); return 15; }
    this.setR(z, r, 0);
    return 8;
  }

  execED() {
    const op = this.fetchOp();
    const x = op >> 6, y = (op >> 3) & 7, z = op & 7, p = y >> 1, q = y & 1;
    if (x === 1) {
      switch (z) {
        case 0: { const v = this.bus.input(this.bc) & 0xff; if (y !== 6) this.setR(y, v, 0); this.f = (this.f & FC) | SZP[v]; return 12; }
        case 1: this.bus.output(this.bc, y === 6 ? 0 : this.getR(y, 0)); return 12;
        case 2: if (q) this.adc16(this.getRP(p, 0)); else this.sbc16(this.getRP(p, 0)); return 15;
        case 3: { const nn = this.fetch16(); if (q) this.setRP(p, this.read16(nn), 0); else this.write16(nn, this.getRP(p, 0)); return 20; }
        case 4: { const v = this.a; this.a = 0; this.alu(2, v); return 8; }
        case 5: this.pc = this.pop(); this.iff1 = this.iff2; return 14;
        case 6: this.im = IM_OF[y]; return 8;
        default:
          switch (y) {
            case 0: this.i = this.a; return 9;
            case 1: this.r = this.a & 0x7f; this.r7 = this.a & 0x80; return 9;
            case 2: this.a = this.i; this.f = (this.f & FC) | SZ[this.a] | (this.iff2 ? FP : 0); return 9;
            case 3: this.a = this.r7 | (this.r & 0x7f); this.f = (this.f & FC) | SZ[this.a] | (this.iff2 ? FP : 0); return 9;
            case 4: { const a = this.hl, v = this.rd(a); this.wr(a, ((this.a << 4) | (v >> 4)) & 0xff); this.a = (this.a & 0xf0) | (v & 0x0f); this.f = (this.f & FC) | SZP[this.a]; return 18; }
            case 5: { const a = this.hl, v = this.rd(a); this.wr(a, ((v << 4) | (this.a & 0x0f)) & 0xff); this.a = (this.a & 0xf0) | (v >> 4); this.f = (this.f & FC) | SZP[this.a]; return 18; }
            default: return 8;
          }
      }
    }
    if (x === 2 && y >= 4 && z <= 3) {
      const dir = y & 1 ? -1 : 1, rep = y >= 6;
      switch (z) {
        case 0: { // LDI LDD LDIR LDDR
          const v = this.rd(this.hl);
          this.wr(this.de, v);
          this.hl = (this.hl + dir) & 0xffff; this.de = (this.de + dir) & 0xffff; this.bc = (this.bc - 1) & 0xffff;
          const n = (v + this.a) & 0xff;
          this.f = (this.f & (FS | FZ | FC)) | (this.bc ? FP : 0) | (n & FX) | ((n << 4) & FY);
          if (rep && this.bc) { this.pc = (this.pc - 2) & 0xffff; return 21; }
          return 16;
        }
        case 1: { // CPI CPD CPIR CPDR
          const v = this.rd(this.hl), r = (this.a - v) & 0xff, h = (this.a ^ v ^ r) & FH;
          this.hl = (this.hl + dir) & 0xffff; this.bc = (this.bc - 1) & 0xffff;
          const n = (r - (h ? 1 : 0)) & 0xff;
          this.f = (this.f & FC) | FN | (SZ[r] & (FS | FZ)) | h | (this.bc ? FP : 0) | (n & FX) | ((n << 4) & FY);
          if (rep && this.bc && r) { this.pc = (this.pc - 2) & 0xffff; return 21; }
          return 16;
        }
        case 2: { // INI IND INIR INDR
          const v = this.bus.input(this.bc) & 0xff;
          this.wr(this.hl, v);
          this.hl = (this.hl + dir) & 0xffff; this.b = (this.b - 1) & 0xff;
          this.f = (SZ[this.b] & ~FP) | FN | (this.f & FC);
          if (rep && this.b) { this.pc = (this.pc - 2) & 0xffff; return 21; }
          return 16;
        }
        default: { // OUTI OUTD OTIR OTDR
          const v = this.rd(this.hl);
          this.b = (this.b - 1) & 0xff;
          this.bus.output(this.bc, v);
          this.hl = (this.hl + dir) & 0xffff;
          this.f = (SZ[this.b] & ~FP) | FN | (this.f & FC);
          if (rep && this.b) { this.pc = (this.pc - 2) & 0xffff; return 21; }
          return 16;
        }
      }
    }
    return 8; // an ED NOP
  }
}
