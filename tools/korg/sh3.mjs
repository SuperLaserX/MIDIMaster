// A SuperH SH-3 CPU core (big endian, integer instruction set with the SH-3 system instructions, delayed branches,
// MAC, register banks; the SH-DSP repeat / modulo control registers are kept as values, the DSP data path and the
// FPU are not modelled). Written from the SH-3 / SH-3E / SH3-DSP programming manual for the Korg microKORG XL OS
// (an SH3-DSP host: tools/korg/mkxl_fw.mjs). The bus is { r8, r16, r32, w8, w16, w32 } on 32-bit addresses.

export class ShError extends Error {
  constructor(msg, cpu) { super(msg + (cpu ? ` at ${hex(cpu.pc)}` : '')); this.cpu = cpu; }
}
const hex = (v) => (v >>> 0).toString(16).padStart(8, '0');
const s8 = (v) => (v << 24) >> 24;
const s12 = (v) => (v << 20) >> 20;
const s16 = (v) => (v << 16) >> 16;

export class SH3 {
  constructor(bus) {
    this.bus = bus;
    this.r = new Int32Array(16);
    this.bank = new Int32Array(8); // the other bank of R0-R7
    this.reset();
  }
  reset() {
    this.r.fill(0); this.bank.fill(0);
    this.sr = 0x700000f0; // MD=1 RB=1 BL=1 I=15
    this.gbr = 0; this.vbr = 0; this.ssr = 0; this.spc = 0;
    this.mach = 0; this.macl = 0; this.pr = 0;
    this.pc = 0xa0000000;
    this.dsp = { mod: 0, rs: 0, re: 0, rc: 0, dsr: 0 };
    this.cycles = 0;
    this.sleeping = false;
  }
  get t() { return this.sr & 1; }
  set t(v) { this.sr = v ? (this.sr | 1) : (this.sr & ~1); }
  get s() { return (this.sr >> 1) & 1; }
  get q() { return (this.sr >> 8) & 1; }
  set q(v) { this.sr = v ? (this.sr | 0x100) : (this.sr & ~0x100); }
  get m() { return (this.sr >> 9) & 1; }
  set m(v) { this.sr = v ? (this.sr | 0x200) : (this.sr & ~0x200); }
  /** Write SR, swapping R0-R7 when the RB bit changes (privileged mode with MD=1). */
  setSr(v) {
    v |= 0; // MD RB BL, M Q I3-0 S T and the SH3-DSP bits (DSP, RC, RF) kept as written
    const oldRb = (this.sr >> 29) & 1, newRb = (v >> 29) & 1;
    if (oldRb !== newRb) for (let i = 0; i < 8; i++) { const x = this.r[i]; this.r[i] = this.bank[i]; this.bank[i] = x; }
    this.sr = v;
  }
  r8(a) { return this.bus.r8(a >>> 0); }
  r16(a) { if (a & 1) throw new ShError(`word read ${hex(a)}`, this); return this.bus.r16(a >>> 0); }
  r32(a) { if (a & 3) throw new ShError(`long read ${hex(a)}`, this); return this.bus.r32(a >>> 0); }
  w8(a, v) { this.bus.w8(a >>> 0, v & 0xff); }
  w16(a, v) { if (a & 1) throw new ShError(`word write ${hex(a)}`, this); this.bus.w16(a >>> 0, v & 0xffff); }
  w32(a, v) { if (a & 3) throw new ShError(`long write ${hex(a)}`, this); this.bus.w32(a >>> 0, v >>> 0); }

  /** General exception / interrupt: SPC, SSR, then VBR + offset with MD=1 RB=1 BL=1. */
  exception(offset, expevt, pc = this.pc) {
    this.spc = pc >>> 0; this.ssr = this.sr;
    this.expevt = expevt;
    this.setSr(this.sr | 0x70000000);
    this.pc = (this.vbr + offset) >>> 0;
    this.sleeping = false;
  }
  /** Interrupt request with INTEVT code at priority level; taken when level > I mask and BL=0. */
  interrupt(intevt, level) {
    if (this.sr & 0x10000000) return false;
    if (level <= ((this.sr >> 4) & 15)) return false;
    this.intevt = intevt;
    this.exception(0x600, intevt);
    this.sr = (this.sr & ~0xf0) | ((level & 15) << 4);
    return true;
  }

  /** Executes the instruction at pc (and a delay slot with it). */
  step() {
    const pc = this.pc >>> 0;
    const op = this.r16(pc);
    this.pc = (pc + 2) >>> 0;
    this.cycles++;
    this.exec(op, pc, false);
  }
  /** Runs the delay slot instruction at a then jumps to target. */
  delay(a, target) {
    const op = this.r16(a);
    this.cycles++;
    this.exec(op, a, true);
    this.pc = target >>> 0;
  }

  exec(op, pc, slot) {
    const R = this.r;
    const n = (op >> 8) & 15, m = (op >> 4) & 15;
    const branchInSlot = () => { if (slot) throw new ShError(`branch in delay slot ${op.toString(16)}`, this); };
    switch (op >> 12) {
      case 0x0: {
        const lo = op & 15;
        switch (lo) {
          case 0x2: {
            const k = (op >> 4) & 15;
            if (k === 0) R[n] = this.sr;
            else if (k === 1) R[n] = this.gbr;
            else if (k === 2) R[n] = this.vbr;
            else if (k === 3) R[n] = this.ssr;
            else if (k === 4) R[n] = this.spc;
            else if (k === 5) R[n] = this.dsp.mod;
            else if (k === 6) R[n] = this.dsp.rs;
            else if (k === 7) R[n] = this.dsp.re;
            else if (k & 8) R[n] = this.bank[k & 7];
            else throw this.bad(op, pc);
            return;
          }
          case 0x3: {
            const k = (op >> 4) & 15;
            if (k === 0) { branchInSlot(); this.pr = pc + 4; this.delay(pc + 2, pc + 4 + R[n]); return; } // bsrf
            if (k === 2) { branchInSlot(); this.delay(pc + 2, pc + 4 + R[n]); return; } // braf
            if (k === 8 || k === 9 || k === 0xa || k === 0xb || k === 0xc) return; // pref, ocbi, ocbp, ocbwb, movca-ish
            throw this.bad(op, pc);
          }
          case 0x4: this.w8(R[n] + R[0], R[m]); return;
          case 0x5: this.w16(R[n] + R[0], R[m]); return;
          case 0x6: this.w32(R[n] + R[0], R[m]); return;
          case 0x7: this.macl = Math.imul(R[n], R[m]); return;
          case 0x8: {
            switch (op) {
              case 0x0008: this.t = 0; return;
              case 0x0018: this.t = 1; return;
              case 0x0028: this.mach = 0; this.macl = 0; return;
              case 0x0038: return; // ldtlb
              case 0x0048: this.sr &= ~2; return;
              case 0x0058: this.sr |= 2; return;
            }
            throw this.bad(op, pc);
          }
          case 0x9: {
            if (op === 0x0009) return;
            if ((op & 0xff) === 0x19) { this.m = 0; this.q = 0; this.t = 0; return; } // div0u
            if ((op & 0xff) === 0x29) { R[n] = this.t; return; } // movt
            throw this.bad(op, pc);
          }
          case 0xa: {
            const k = (op >> 4) & 15;
            if (k === 0) R[n] = this.mach;
            else if (k === 1) R[n] = this.macl;
            else if (k === 2) R[n] = this.pr;
            else if (k === 6) R[n] = this.dsp.dsr;
            else if (k >= 7) R[n] = 0; // A0 / X0 / X1 / Y0 / Y1 (DSP data path not modelled)
            else throw this.bad(op, pc);
            return;
          }
          case 0xb: {
            if (op === 0x000b) { branchInSlot(); this.delay(pc + 2, this.pr); return; } // rts
            if (op === 0x001b) { this.sleeping = true; return; } // sleep
            if (op === 0x002b) { // rte
              branchInSlot();
              const target = this.spc;
              const ssr = this.ssr;
              this.delay(pc + 2, target);
              this.setSr(ssr);
              return;
            }
            throw this.bad(op, pc);
          }
          case 0xc: R[n] = s8(this.r8(R[m] + R[0])); return;
          case 0xd: R[n] = s16(this.r16(R[m] + R[0])); return;
          case 0xe: R[n] = this.r32(R[m] + R[0]); return;
          case 0xf: { // mac.l @Rm+,@Rn+
            const a = this.r32(R[n]); R[n] += 4;
            const b = this.r32(R[m]); R[m] += 4;
            let acc = (BigInt(this.mach) << 32n) | BigInt(this.macl >>> 0);
            acc += BigInt(a) * BigInt(b);
            if (this.s) { const lo = -(1n << 47n), hi = (1n << 47n) - 1n; if (acc < lo) acc = lo; if (acc > hi) acc = hi; }
            this.mach = Number((acc >> 32n) & 0xffffffffn) | 0; this.macl = Number(acc & 0xffffffffn) | 0;
            return;
          }
        }
        throw this.bad(op, pc);
      }
      case 0x1: this.w32(R[n] + (op & 15) * 4, R[m]); return;
      case 0x2: {
        switch (op & 15) {
          case 0x0: this.w8(R[n], R[m]); return;
          case 0x1: this.w16(R[n], R[m]); return;
          case 0x2: this.w32(R[n], R[m]); return;
          case 0x4: { const v = R[m]; R[n] -= 1; this.w8(R[n], v); return; }
          case 0x5: { const v = R[m]; R[n] -= 2; this.w16(R[n], v); return; }
          case 0x6: { const v = R[m]; R[n] -= 4; this.w32(R[n], v); return; }
          case 0x7: { const q = R[n] < 0 ? 1 : 0, mm = R[m] < 0 ? 1 : 0; this.q = q; this.m = mm; this.t = q ^ mm; return; } // div0s
          case 0x8: this.t = (R[n] & R[m]) === 0 ? 1 : 0; return;
          case 0x9: R[n] &= R[m]; return;
          case 0xa: R[n] ^= R[m]; return;
          case 0xb: R[n] |= R[m]; return;
          case 0xc: { const x = R[n] ^ R[m]; this.t = ((x & 0xff000000) === 0 || (x & 0xff0000) === 0 || (x & 0xff00) === 0 || (x & 0xff) === 0) ? 1 : 0; return; }
          case 0xd: R[n] = ((R[m] << 16) | ((R[n] >>> 16) & 0xffff)); return;
          case 0xe: this.macl = Math.imul(R[n] & 0xffff, R[m] & 0xffff) | 0; return;
          case 0xf: this.macl = Math.imul(s16(R[n]), s16(R[m])); return;
        }
        throw this.bad(op, pc);
      }
      case 0x3: {
        switch (op & 15) {
          case 0x0: this.t = R[n] === R[m] ? 1 : 0; return;
          case 0x2: this.t = (R[n] >>> 0) >= (R[m] >>> 0) ? 1 : 0; return;
          case 0x3: this.t = R[n] >= R[m] ? 1 : 0; return;
          case 0x4: this.div1(n, m); return;
          case 0x5: { const p = BigInt(R[n] >>> 0) * BigInt(R[m] >>> 0); this.mach = Number(p >> 32n) | 0; this.macl = Number(p & 0xffffffffn) | 0; return; }
          case 0x6: this.t = (R[n] >>> 0) > (R[m] >>> 0) ? 1 : 0; return;
          case 0x7: this.t = R[n] > R[m] ? 1 : 0; return;
          case 0x8: R[n] = (R[n] - R[m]) | 0; return;
          case 0xa: { const a = R[n] >>> 0, b = R[m] >>> 0, t = this.t; const d = a - b - t; R[n] = d | 0; this.t = d < 0 ? 1 : 0; return; }
          case 0xb: { const a = R[n], b = R[m]; const d = (a - b) | 0; this.t = ((a ^ b) & (a ^ d)) < 0 ? 1 : 0; R[n] = d; return; }
          case 0xc: R[n] = (R[n] + R[m]) | 0; return;
          case 0xd: { const p = BigInt(R[n]) * BigInt(R[m]); this.mach = Number((p >> 32n) & 0xffffffffn) | 0; this.macl = Number(p & 0xffffffffn) | 0; return; }
          case 0xe: { const a = R[n] >>> 0, b = R[m] >>> 0; const s = a + b + this.t; R[n] = s | 0; this.t = s > 0xffffffff ? 1 : 0; return; }
          case 0xf: { const a = R[n], b = R[m]; const s = (a + b) | 0; this.t = (~(a ^ b) & (a ^ s)) < 0 ? 1 : 0; R[n] = s; return; }
        }
        throw this.bad(op, pc);
      }
      case 0x4: return this.exec4(op, pc, n, m, slot);
      case 0x5: R[n] = this.r32(R[m] + (op & 15) * 4); return;
      case 0x6: {
        switch (op & 15) {
          case 0x0: R[n] = s8(this.r8(R[m])); return;
          case 0x1: R[n] = s16(this.r16(R[m])); return;
          case 0x2: R[n] = this.r32(R[m]); return;
          case 0x3: R[n] = R[m]; return;
          case 0x4: { const v = s8(this.r8(R[m])); if (n !== m) R[m] += 1; R[n] = v; return; }
          case 0x5: { const v = s16(this.r16(R[m])); if (n !== m) R[m] += 2; R[n] = v; return; }
          case 0x6: { const v = this.r32(R[m]); if (n !== m) R[m] += 4; R[n] = v; return; }
          case 0x7: R[n] = ~R[m]; return;
          case 0x8: { const v = R[m]; R[n] = (v & 0xffff0000) | ((v & 0xff) << 8) | ((v >> 8) & 0xff); return; }
          case 0x9: { const v = R[m]; R[n] = (v << 16) | ((v >>> 16) & 0xffff); return; }
          case 0xa: { const b = R[m] >>> 0, t = this.t; const d = 0 - b - t; R[n] = d | 0; this.t = (b !== 0 || t) ? 1 : 0; return; }
          case 0xb: R[n] = (-R[m]) | 0; return;
          case 0xc: R[n] = R[m] & 0xff; return;
          case 0xd: R[n] = R[m] & 0xffff; return;
          case 0xe: R[n] = s8(R[m]); return;
          case 0xf: R[n] = s16(R[m]); return;
        }
        throw this.bad(op, pc);
      }
      case 0x7: R[n] = (R[n] + s8(op)) | 0; return;
      case 0x8: {
        const d = op & 0xff;
        switch (n) {
          case 0x0: this.w8(R[m] + (d & 15), R[0]); return;
          case 0x1: this.w16(R[m] + (d & 15) * 2, R[0]); return;
          case 0x2: this.dsp.rc = d; return; // setrc #imm (SH-DSP)
          case 0x4: R[0] = s8(this.r8(R[m] + (d & 15))); return;
          case 0x5: R[0] = s16(this.r16(R[m] + (d & 15) * 2)); return;
          case 0x8: this.t = R[0] === s8(d) ? 1 : 0; return;
          case 0x9: branchInSlot(); if (this.t) this.pc = (pc + 4 + s8(d) * 2) >>> 0; return;
          case 0xb: branchInSlot(); if (!this.t) this.pc = (pc + 4 + s8(d) * 2) >>> 0; return;
          case 0xc: this.dsp.rs = (pc + 4 + s8(d) * 2) >>> 0; return; // ldrs
          case 0xd: { branchInSlot(); const t = this.t; this.delay(pc + 2, t ? pc + 4 + s8(d) * 2 : pc + 4); return; }
          case 0xe: this.dsp.re = (pc + 4 + s8(d) * 2) >>> 0; return; // ldre
          case 0xf: { branchInSlot(); const t = this.t; this.delay(pc + 2, !t ? pc + 4 + s8(d) * 2 : pc + 4); return; }
        }
        throw this.bad(op, pc);
      }
      case 0x9: R[n] = s16(this.r16((slot ? pc + 2 : pc + 4) + (op & 0xff) * 2)); return;
      case 0xa: branchInSlot(); this.delay(pc + 2, pc + 4 + s12(op) * 2); return;
      case 0xb: branchInSlot(); this.pr = pc + 4; this.delay(pc + 2, pc + 4 + s12(op) * 2); return;
      case 0xc: {
        const d = op & 0xff;
        switch (n) {
          case 0x0: this.w8(this.gbr + d, R[0]); return;
          case 0x1: this.w16(this.gbr + d * 2, R[0]); return;
          case 0x2: this.w32(this.gbr + d * 4, R[0]); return;
          case 0x3: this.exception(0x100, 0x160, pc + 2); this.tra = d << 2; return; // trapa
          case 0x4: R[0] = s8(this.r8(this.gbr + d)); return;
          case 0x5: R[0] = s16(this.r16(this.gbr + d * 2)); return;
          case 0x6: R[0] = this.r32(this.gbr + d * 4); return;
          case 0x7: R[0] = (((slot ? pc - 2 : pc) & ~3) + 4 + d * 4) | 0; return;
          case 0x8: this.t = (R[0] & d) === 0 ? 1 : 0; return;
          case 0x9: R[0] &= d; return;
          case 0xa: R[0] ^= d; return;
          case 0xb: R[0] |= d; return;
          case 0xc: this.t = (this.r8(this.gbr + R[0]) & d) === 0 ? 1 : 0; return;
          case 0xd: { const a = this.gbr + R[0]; this.w8(a, this.r8(a) & d); return; }
          case 0xe: { const a = this.gbr + R[0]; this.w8(a, this.r8(a) ^ d); return; }
          case 0xf: { const a = this.gbr + R[0]; this.w8(a, this.r8(a) | d); return; }
        }
        throw this.bad(op, pc);
      }
      case 0xd: R[n] = this.r32((((slot ? pc - 2 : pc) & ~3) + 4 + (op & 0xff) * 4) >>> 0); return; // in a slot PC is the branch + 4
      case 0xe: R[n] = s8(op); return;
      case 0xf: throw this.bad(op, pc);
    }
  }

  exec4(op, pc, n, m, slot) {
    const R = this.r;
    const lo = op & 15;
    if (lo === 0xc) { // shad
      const s = R[m];
      if (s >= 0) R[n] = R[n] << (s & 31);
      else if ((s & 31) === 0) R[n] = R[n] < 0 ? -1 : 0;
      else R[n] = R[n] >> ((~s & 31) + 1);
      return;
    }
    if (lo === 0xd) { // shld
      const s = R[m];
      if (s >= 0) R[n] = R[n] << (s & 31);
      else if ((s & 31) === 0) R[n] = 0;
      else R[n] = (R[n] >>> ((~s & 31) + 1)) | 0;
      return;
    }
    if (lo === 0xf) { // mac.w @Rm+,@Rn+
      const a = s16(this.r16(R[n])); R[n] += 2;
      const b = s16(this.r16(R[m])); R[m] += 2;
      if (this.s) {
        let v = this.macl + a * b;
        if (v > 0x7fffffff) { v = 0x7fffffff; this.mach |= 1; } else if (v < -0x80000000) { v = -0x80000000; this.mach |= 1; }
        this.macl = v | 0;
      } else {
        let acc = (BigInt(this.mach) << 32n) | BigInt(this.macl >>> 0);
        acc = (acc + BigInt(a * b)) & 0xffffffffffffffffn;
        this.mach = Number(acc >> 32n) | 0; this.macl = Number(acc & 0xffffffffn) | 0;
      }
      return;
    }
    const k = (op >> 4) & 15;
    const x = op & 0xff;
    if ((x & 0x8f) === 0x83) { R[n] -= 4; this.w32(R[n], this.bank[(x >> 4) & 7]); return; } // stc.l Rm_BANK
    if ((x & 0x8f) === 0x87) { this.bank[(x >> 4) & 7] = this.r32(R[n]); R[n] += 4; return; } // ldc.l Rm_BANK
    if ((x & 0x8f) === 0x8e) { this.bank[(x >> 4) & 7] = R[n]; return; } // ldc Rm,Rn_BANK
    switch (x) {
      case 0x00: this.t = R[n] < 0 ? 1 : 0; R[n] <<= 1; return; // shll
      case 0x01: this.t = R[n] & 1; R[n] = R[n] >>> 1; return; // shlr
      case 0x02: R[n] -= 4; this.w32(R[n], this.mach); return;
      case 0x03: R[n] -= 4; this.w32(R[n], this.sr); return;
      case 0x04: { const t = R[n] < 0 ? 1 : 0; R[n] = (R[n] << 1) | t; this.t = t; return; }
      case 0x05: { const t = R[n] & 1; R[n] = (R[n] >>> 1) | (t << 31); this.t = t; return; }
      case 0x06: this.mach = this.r32(R[n]); R[n] += 4; return;
      case 0x07: { const v = this.r32(R[n]); R[n] += 4; this.setSr(v); return; }
      case 0x08: R[n] <<= 2; return;
      case 0x09: R[n] = R[n] >>> 2; return;
      case 0x0a: this.mach = R[n]; return;
      case 0x0b: { branchCheck(this, slot, op); const t = R[n]; this.pr = pc + 4; this.delay(pc + 2, t); return; } // jsr
      case 0x0e: this.setSr(R[n]); return;
      case 0x10: R[n] = (R[n] - 1) | 0; this.t = R[n] === 0 ? 1 : 0; return; // dt
      case 0x11: this.t = R[n] >= 0 ? 1 : 0; return; // cmp/pz
      case 0x12: R[n] -= 4; this.w32(R[n], this.macl); return;
      case 0x13: R[n] -= 4; this.w32(R[n], this.gbr); return;
      case 0x14: this.dsp.rc = R[n] & 0xfff; return; // setrc Rm (SH-DSP)
      case 0x15: this.t = R[n] > 0 ? 1 : 0; return; // cmp/pl
      case 0x16: this.macl = this.r32(R[n]); R[n] += 4; return;
      case 0x17: this.gbr = this.r32(R[n]); R[n] += 4; return;
      case 0x18: R[n] <<= 8; return;
      case 0x19: R[n] = R[n] >>> 8; return;
      case 0x1a: this.macl = R[n]; return;
      case 0x1b: { const a = R[n]; const v = this.r8(a); this.t = v === 0 ? 1 : 0; this.w8(a, v | 0x80); return; } // tas.b
      case 0x1e: this.gbr = R[n]; return;
      case 0x20: this.t = R[n] < 0 ? 1 : 0; R[n] <<= 1; return; // shal
      case 0x21: this.t = R[n] & 1; R[n] >>= 1; return; // shar
      case 0x22: R[n] -= 4; this.w32(R[n], this.pr); return;
      case 0x23: R[n] -= 4; this.w32(R[n], this.vbr); return;
      case 0x24: { const t = R[n] < 0 ? 1 : 0; R[n] = (R[n] << 1) | this.t; this.t = t; return; } // rotcl
      case 0x25: { const t = R[n] & 1; R[n] = (R[n] >>> 1) | (this.t << 31); this.t = t; return; } // rotcr
      case 0x26: this.pr = this.r32(R[n]); R[n] += 4; return;
      case 0x27: this.vbr = this.r32(R[n]); R[n] += 4; return;
      case 0x28: R[n] <<= 16; return;
      case 0x29: R[n] = R[n] >>> 16; return;
      case 0x2a: this.pr = R[n]; return;
      case 0x2b: { branchCheck(this, slot, op); this.delay(pc + 2, R[n]); return; } // jmp
      case 0x2e: this.vbr = R[n]; return;
      case 0x33: R[n] -= 4; this.w32(R[n], this.ssr); return;
      case 0x37: this.ssr = this.r32(R[n]); R[n] += 4; return;
      case 0x3e: this.ssr = R[n]; return;
      case 0x43: R[n] -= 4; this.w32(R[n], this.spc); return;
      case 0x47: this.spc = this.r32(R[n]); R[n] += 4; return;
      case 0x4e: this.spc = R[n]; return;
      case 0x5e: this.dsp.mod = R[n]; return; // ldc Rm,MOD
      case 0x6e: this.dsp.rs = R[n]; return; // ldc Rm,RS
      case 0x7e: this.dsp.re = R[n]; return; // ldc Rm,RE
      case 0x6a: this.dsp.dsr = R[n]; return; // lds Rm,DSR
      case 0x66: this.dsp.dsr = this.r32(R[n]); R[n] += 4; return;
      case 0x62: R[n] -= 4; this.w32(R[n], this.dsp.dsr); return;
    }
    if ((x & 0x0f) === 0x0a || (x & 0x0f) === 0x06 || (x & 0x0f) === 0x02) {
      // lds / lds.l / sts.l of DSP registers A0 X0 X1 Y0 Y1 (not modelled)
      if ((x & 0x0f) === 0x06) R[n] += 4;
      else if ((x & 0x0f) === 0x02) { R[n] -= 4; this.w32(R[n], 0); }
      return;
    }
    throw this.bad(op, pc);
  }

  div1(n, m) {
    const R = this.r;
    const oldQ = this.q;
    let rn = R[n] >>> 0;
    const rm = R[m] >>> 0;
    const q0 = rn >>> 31;
    rn = ((rn << 1) | this.t) >>> 0;
    let tmp1, q;
    if (oldQ === 0) {
      if (this.m === 0) { const tmp0 = rn; rn = (rn - rm) >>> 0; tmp1 = rn > tmp0 ? 1 : 0; q = q0 ? (tmp1 === 0 ? 1 : 0) : tmp1; }
      else { const tmp0 = rn; rn = (rn + rm) >>> 0; tmp1 = rn < tmp0 ? 1 : 0; q = q0 ? tmp1 : (tmp1 === 0 ? 1 : 0); }
    } else {
      if (this.m === 0) { const tmp0 = rn; rn = (rn + rm) >>> 0; tmp1 = rn < tmp0 ? 1 : 0; q = q0 ? (tmp1 === 0 ? 1 : 0) : tmp1; }
      else { const tmp0 = rn; rn = (rn - rm) >>> 0; tmp1 = rn > tmp0 ? 1 : 0; q = q0 ? tmp1 : (tmp1 === 0 ? 1 : 0); }
    }
    R[n] = rn | 0;
    this.q = q;
    this.t = q === this.m ? 1 : 0;
  }

  bad(op, pc) { return new ShError(`unknown instruction ${op.toString(16).padStart(4, '0')}`, Object.assign({}, this, { pc })); }
}

function branchCheck(cpu, slot, op) {
  if (slot) throw new ShError(`branch in delay slot ${op.toString(16)}`, cpu);
}
