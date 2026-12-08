// Hitachi H8/500 CPU core (maximum mode: CP / DP / EP / TP / BR page registers), a port of MAME's
// h8500.lst / h8500.cpp semantics (BSD-3-Clause, R. Belmont, AJR) without the cycle timing.
// Written for the Yamaha TG33 OS (H8/523, re/tg33): tools/yamaha/tg33_machine.mjs runs its parameter
// handlers and display pages.
//
//   const cpu = new H8500({ r8(addr), w8(addr, v) });   addresses are 24-bit (page << 16 | offset)
//   cpu.cp / cpu.pc / cpu.r[0..7] / cpu.sr / cpu.dp / cpu.ep / cpu.tp / cpu.br
//   cpu.step()                    one instruction
//   cpu.onCall(target24, kind)    optional: return true to skip a call (the call is treated as done)
//   cpu.onTrap(vector)            optional: TRAPA / exceptions (vector number); default throws

export const SR_C = 0x0001, SR_V = 0x0002, SR_Z = 0x0004, SR_N = 0x0008;
const SR_MASK = 0x870f;
const s8 = (x) => ((x & 0xff) ^ 0x80) - 0x80;
const s16 = (x) => ((x & 0xffff) ^ 0x8000) - 0x8000;

export class H8500 {
  constructor(bus) {
    this.bus = bus;
    this.r = new Uint16Array(8);
    this.sr = 0x0700;
    this.cp = 0; this.dp = 0; this.ep = 0; this.tp = 0; this.br = 0;
    this.pc = 0;
    this.steps = 0;
    this.onCall = null;
    this.onTrap = null;
  }

  // ---------------------------------------------------------------- memory
  r8(a) { return this.bus.r8(a & 0xffffff) & 0xff; }
  w8(a, v) { this.bus.w8(a & 0xffffff, v & 0xff); }
  r16(a) { return (this.r8(a) << 8) | this.r8((a & 0xff0000) | ((a + 1) & 0xffff)); }
  w16(a, v) { this.w8(a, v >> 8); this.w8((a & 0xff0000) | ((a + 1) & 0xffff), v); }
  fetch8() { const v = this.r8((this.cp << 16) | this.pc); this.pc = (this.pc + 1) & 0xffff; return v; }
  fetch16() { const hi = this.fetch8(); return (hi << 8) | this.fetch8(); }
  push16(v) { const sp = (this.r[7] - 2) & 0xffff; this.w16((this.tp << 16) | sp, v); this.r[7] = sp; }
  pop16() { const sp = this.r[7]; const v = this.r16((this.tp << 16) | sp); this.r[7] = (sp + 2) & 0xffff; return v; }
  r8r(n) { return this.r[n & 7] & 0xff; }
  w8r(n, v) { this.r[n & 7] = (this.r[n & 7] & 0xff00) | (v & 0xff); }

  // ---------------------------------------------------------------- flags
  nz8(v) { v &= 0xff; return (v & 0x80 ? SR_N : 0) | (v === 0 ? SR_Z : 0); }
  nz16(v) { v &= 0xffff; return (v & 0x8000 ? SR_N : 0) | (v === 0 ? SR_Z : 0); }
  nzv8(v) { this.sr = (this.sr & ~(SR_N | SR_Z | SR_V)) | this.nz8(v); }
  nzv16(v) { this.sr = (this.sr & ~(SR_N | SR_Z | SR_V)) | this.nz16(v); }
  add8(a, b) {
    const res = (a & 0xff) + (b & 0xff);
    let f = 0;
    if (!(res & 0xff)) f |= SR_Z; else if (res & 0x80) f |= SR_N;
    if (~(a ^ b) & (a ^ res) & 0x80) f |= SR_V;
    if (res & 0x100) f |= SR_C;
    this.sr = (this.sr & ~0xf) | f;
    return res & 0xff;
  }
  add16(a, b) {
    const res = (a & 0xffff) + (b & 0xffff);
    let f = 0;
    if (!(res & 0xffff)) f |= SR_Z; else if (res & 0x8000) f |= SR_N;
    if (~(a ^ b) & (a ^ res) & 0x8000) f |= SR_V;
    if (res & 0x10000) f |= SR_C;
    this.sr = (this.sr & ~0xf) | f;
    return res & 0xffff;
  }
  sub8(a, b) {
    a &= 0xff; b &= 0xff;
    const res = (a - b) & 0x1ff;
    let f = 0;
    if (!(res & 0xff)) f |= SR_Z; else if (res & 0x80) f |= SR_N;
    if ((a ^ b) & (a ^ res) & 0x80) f |= SR_V;
    if (a < b) f |= SR_C;
    this.sr = (this.sr & ~0xf) | f;
    return res & 0xff;
  }
  sub16(a, b) {
    a &= 0xffff; b &= 0xffff;
    const res = (a - b) & 0x1ffff;
    let f = 0;
    if (!(res & 0xffff)) f |= SR_Z; else if (res & 0x8000) f |= SR_N;
    if ((a ^ b) & (a ^ res) & 0x8000) f |= SR_V;
    if (a < b) f |= SR_C;
    this.sr = (this.sr & ~0xf) | f;
    return res & 0xffff;
  }
  addx(a, b, w) {
    const m = w ? 0xffff : 0xff, top = w ? 0x8000 : 0x80;
    const c = this.sr & SR_C ? 1 : 0;
    const res = (a & m) + (b & m) + c;
    let sr = this.sr & ~(SR_N | SR_V | SR_C);
    if (res & m) sr &= ~SR_Z;
    if (res & top) sr |= SR_N;
    if (~(a ^ b) & (a ^ res) & top) sr |= SR_V;
    if (res > m) sr |= SR_C;
    this.sr = sr;
    return res & m;
  }
  subx(a, b, w) {
    const m = w ? 0xffff : 0xff, top = w ? 0x8000 : 0x80;
    const c = this.sr & SR_C ? 1 : 0;
    const res = ((a & m) - (b & m) - c);
    let sr = this.sr & ~(SR_N | SR_V | SR_C);
    if (res & m) sr &= ~SR_Z;
    if (res & top) sr |= SR_N;
    if ((a ^ b) & (a ^ res) & top) sr |= SR_V;
    if (res < 0) sr |= SR_C;
    this.sr = sr;
    return res & m;
  }
  shift(kind, v, w) {
    const m = w ? 0xffff : 0xff, top = w ? 0x8000 : 0x80;
    v &= m;
    const c = this.sr & SR_C ? 1 : 0;
    let f = 0, out;
    switch (kind) {
      case 'shal': if (v & top) f |= SR_C; if ((v & (top | (top >> 1))) === (top >> 1) || (v & (top | (top >> 1))) === top) f |= SR_V; out = (v << 1) & m; break;
      case 'shar': if (v & 1) f |= SR_C; out = (v >> 1) | (v & top); break;
      case 'shll': if (v & top) f |= SR_C; out = (v << 1) & m; break;
      case 'shlr': if (v & 1) f |= SR_C; out = v >> 1; break;
      case 'rotl': if (v & top) f |= SR_C; out = ((v << 1) | (v & top ? 1 : 0)) & m; break;
      case 'rotr': if (v & 1) f |= SR_C; out = (v >> 1) | (v & 1 ? top : 0); break;
      case 'rotxl': if (v & top) f |= SR_C; out = ((v << 1) | c) & m; break;
      case 'rotxr': if (v & 1) f |= SR_C; out = (v >> 1) | (c ? top : 0); break;
      default: throw new Error(kind);
    }
    if (!out) f |= SR_Z; else if (out & top) f |= SR_N;
    if (kind === 'shlr' || kind === 'shar' && false) { /* N from result */ }
    this.sr = (this.sr & ~0xf) | f;
    return out;
  }
  dadd(a, b) {
    const c = this.sr & SR_C ? 1 : 0;
    let res = (a & 0x0f) + (b & 0x0f) + c;
    if (res >= 0x0a) res += 0x06;
    res += (a & 0xf0) + (b & 0xf0);
    if (res >= 0xa0) res += 0x60;
    this.sr &= ~SR_C;
    if (res & 0xff) this.sr &= ~SR_Z;
    if (res & 0x100) this.sr |= SR_C;
    return res & 0xff;
  }
  dsub(a, b) {
    const c = this.sr & SR_C ? 1 : 0;
    let res = (a & 0x0f) - (b & 0x0f) - c;
    let borrow = 0;
    if (res < 0) { res -= 6; borrow = 1; }
    res = (res & 0x0f) + ((a & 0xf0) - (b & 0xf0) - (borrow << 4));
    let cy = 0;
    if (res < 0) { res -= 0x60; cy = 1; }
    this.sr &= ~SR_C;
    if (res & 0xff) this.sr &= ~SR_Z;
    if (cy) this.sr |= SR_C;
    return res & 0xff;
  }

  // ---------------------------------------------------------------- effective addresses
  // ea: {kind: 'imm'|'reg'|'mem', w, reg, addr, value, mode, n}
  decodeEA(ea) {
    const w = (ea >> 3) & 1;
    if (ea === 0x04) return { kind: 'imm', w: 0, value: this.fetch8() };
    if (ea === 0x0c) return { kind: 'imm', w: 1, value: this.fetch16() };
    if (ea === 0x05 || ea === 0x0d) return { kind: 'mem', w, addr: (this.br << 8) | this.fetch8() };
    if (ea === 0x15 || ea === 0x1d) return { kind: 'mem', w, addr: (this.dp << 16) | this.fetch16() };
    const n = ea & 7;
    const hi = ea & 0xf0;
    if (hi === 0xa0) return { kind: 'reg', w, reg: n };
    const page = (n <= 3 ? this.dp : n <= 5 ? this.ep : this.tp) << 16;
    const step = w ? 2 : 1;
    // the stack pointer always moves by a word (MAME: @-R7 / @R7+ byte accesses are promoted)
    const st = (n === 7 && (hi === 0xb0 || hi === 0xc0)) ? 2 : step;
    switch (hi) {
      case 0xb0: return { kind: 'mem', w, addr: page | ((this.r[n] - st) & 0xffff), mode: 'pre', n, step: st, promote: st !== step };
      case 0xc0: return { kind: 'mem', w, addr: page | this.r[n], mode: 'post', n, step: st, promote: st !== step };
      case 0xd0: return { kind: 'mem', w, addr: page | this.r[n] };
      case 0xe0: { const d = s8(this.fetch8()); return { kind: 'mem', w, addr: page | ((this.r[n] + d) & 0xffff) }; }
      case 0xf0: { const d = s16(this.fetch16()); return { kind: 'mem', w, addr: page | ((this.r[n] + d) & 0xffff) }; }
      default: throw new Error(`bad EA ${ea.toString(16)}`);
    }
  }
  commit(e) {
    if (e.committed) return;
    e.committed = true;
    if (e.mode === 'pre') this.r[e.n] = (this.r[e.n] - e.step) & 0xffff;
    else if (e.mode === 'post') this.r[e.n] = (this.r[e.n] + e.step) & 0xffff;
  }
  rd(e, w = e.w) {
    if (e.kind === 'imm') return e.value;
    if (e.kind === 'reg') return w ? this.r[e.reg] : this.r8r(e.reg);
    let v;
    if (e.promote && !w) v = this.r16(e.addr) & 0xff;
    else v = w ? this.r16(e.addr) : this.r8(e.addr);
    this.commit(e);
    return v;
  }
  wr(e, v, w = e.w) {
    if (e.kind === 'reg') { if (w) this.r[e.reg] = v & 0xffff; else this.w8r(e.reg, v); return; }
    if (e.kind === 'imm') throw new Error('write to an immediate');
    if (e.promote && !w) this.w16(e.addr, v & 0xff);
    else if (w) this.w16(e.addr, v); else this.w8(e.addr, v);
    this.commit(e);
  }

  // ---------------------------------------------------------------- control registers
  getCR(n, w) {
    if (w && n === 0) return this.sr;
    switch (n) { case 1: return this.sr & 0xff; case 3: return this.br; case 4: return this.ep; case 5: return this.dp; case 7: return this.tp; default: return 0; }
  }
  setCR(n, v, w) {
    if (w) {
      if (n === 0) this.sr = v & SR_MASK;
      else if (n === 3) this.br = v & 0xff;
      else if (n === 4) { this.ep = (v >> 8) & 0xff; this.dp = v & 0xff; }
      else if (n === 5) this.dp = v & 0xff;
      return;
    }
    switch (n) {
      case 1: this.sr = (this.sr & 0xff00) | (v & 0x0f); break;
      case 3: this.br = v & 0xff; break;
      case 4: this.ep = v & 0xff; break;
      case 5: this.dp = v & 0xff; break;
      case 7: this.tp = v & 0xff; break;
      default: break;
    }
  }

  // ---------------------------------------------------------------- calls
  call(page, target, kind, retPage) {
    // kind 'p' pushes CP too (PJSR)
    if (this.onCall && this.onCall(((kind === 'p' ? page : this.cp) << 16) | target, kind)) return;
    this.push16(this.pc);
    if (kind === 'p') { this.push16(this.cp); this.cp = page & 0xff; }
    this.pc = target & 0xffff;
  }
  branch(cond, target) { if (cond) this.pc = target & 0xffff; }
  cond(c) {
    const sr = this.sr, C = sr & SR_C, Z = sr & SR_Z, V = sr & SR_V, N = sr & SR_N;
    const nv = (N && !V) || (!N && V);
    switch (c) {
      case 0: return true; case 1: return false;
      case 2: return !(C || Z); case 3: return !!(C || Z);
      case 4: return !C; case 5: return !!C;
      case 6: return !Z; case 7: return !!Z;
      case 8: return !V; case 9: return !!V;
      case 10: return !N; case 11: return !!N;
      case 12: return !nv; case 13: return nv;
      case 14: return !(Z || nv); case 15: return !!(Z || nv);
      default: return false;
    }
  }
  trap(vector) {
    if (this.onTrap) { this.onTrap(vector); return; }
    throw new Error(`exception vector ${vector} at ${this.cp.toString(16)}:${this.pc.toString(16)}`);
  }

  // ---------------------------------------------------------------- one instruction
  step() {
    this.steps++;
    this.ppc = (this.cp << 16) | this.pc;
    const op = this.fetch8();
    if (op >= 0xa0 || (op & 0xe7) === 0x05 || op === 0x04 || op === 0x0c) {
      // EA-prefixed (general) form; 04 / 0C are #imm8 / #imm16 EAs
      return this.general(op);
    }
    if (op >= 0x60) {
      const w = (op >> 3) & 1, n = op & 7;
      const d = this.fetch8();
      if (op < 0x80) {
        const addr = (this.br << 8) | d;
        if (op < 0x70) { const v = w ? this.r16(addr) : this.r8(addr); if (w) { this.r[n] = v; this.nzv16(v); } else { this.w8r(n, v); this.nzv8(v); } }
        else { const v = w ? this.r[n] : this.r8r(n); if (w) { this.w16(addr, v); this.nzv16(v); } else { this.w8(addr, v); this.nzv8(v); } }
      } else {
        const addr = (this.tp << 16) | ((this.r[6] + s8(d)) & 0xffff);
        if (op < 0x90) { const v = w ? this.r16(addr) : this.r8(addr); if (w) { this.r[n] = v; this.nzv16(v); } else { this.w8r(n, v); this.nzv8(v); } }
        else { const v = w ? this.r[n] : this.r8r(n); if (w) { this.w16(addr, v); this.nzv16(v); } else { this.w8(addr, v); this.nzv8(v); } }
      }
      return;
    }
    if (op >= 0x40) {
      const n = op & 7;
      switch (op & 0xf8) {
        case 0x40: this.sub8(this.r[n], this.fetch8()); return;
        case 0x48: this.sub16(this.r[n], this.fetch16()); return;
        case 0x50: { const v = this.fetch8(); this.w8r(n, v); this.nzv8(v); return; }
        case 0x58: { const v = this.fetch16(); this.r[n] = v; this.nzv16(v); return; }
        default: break;
      }
    }
    if (op >= 0x20) {
      const c = op & 15;
      if (op & 0x10) { const d = s16(this.fetch16()); this.branch(this.cond(c), this.pc + d); }
      else { const d = s8(this.fetch8()); this.branch(this.cond(c), this.pc + d); }
      return;
    }
    switch (op) {
      case 0x00: return;
      case 0x01: case 0x06: case 0x07: {
        const op2 = this.fetch8();
        if ((op2 & 0xf8) !== 0xb8) throw new Error(`bad SCB ${op.toString(16)} ${op2.toString(16)} at ${this.ppc.toString(16)}`);
        const d = s8(this.fetch8());
        const go = op === 0x01 ? true : op === 0x06 ? !!(this.sr & SR_Z) : !(this.sr & SR_Z);
        if (!go) return;
        const n = op2 & 7;
        this.r[n] = (this.r[n] - 1) & 0xffff;
        if (this.r[n] !== 0xffff) this.pc = (this.pc + d) & 0xffff;
        return;
      }
      case 0x02: { const list = this.fetch8(); for (let i = 0; i < 8; i++) if ((list >> i) & 1) { const v = this.pop16(); if (i !== 7) this.r[i] = v; } return; }
      case 0x03: { const page = this.fetch8(); const t = this.fetch16(); this.call(page, t, 'p'); return; }
      case 0x08: { const v = this.fetch8(); this.trap(16 + (v & 15)); return; }
      case 0x09: if (this.sr & SR_V) this.trap(4); return;
      case 0x0a: { this.sr = this.pop16() & SR_MASK; this.cp = this.pop16() & 0xff; this.pc = this.pop16(); return; }
      case 0x0e: { const d = s8(this.fetch8()); this.call(this.cp, (this.pc + d) & 0xffff, 'j'); return; }
      case 0x1e: { const d = s16(this.fetch16()); this.call(this.cp, (this.pc + d) & 0xffff, 'j'); return; }
      case 0x0f: { this.r[7] = this.r[6]; this.r[6] = this.pop16(); return; }
      case 0x10: { this.pc = this.fetch16(); return; }
      case 0x18: { const t = this.fetch16(); this.call(this.cp, t, 'j'); return; }
      case 0x11: return this.misc11();
      case 0x12: { const list = this.fetch8(); for (let i = 7; i >= 0; i--) if ((list >> i) & 1) { let v = this.r[i]; if (i === 7) v = (v - 2) & 0xffff; this.push16(v); } return; }
      case 0x13: { this.cp = this.fetch8(); this.pc = this.fetch16(); return; }
      case 0x14: { const d = s8(this.fetch8()); this.pc = this.pop16(); this.r[7] = (this.r[7] + d) & 0xffff; return; }
      case 0x1c: { const d = s16(this.fetch16()); this.pc = this.pop16(); this.r[7] = (this.r[7] + d) & 0xffff; return; }
      case 0x17: { const d = s8(this.fetch8()); this.push16(this.r[6]); this.r[6] = this.r[7]; this.r[7] = (this.r[7] + d) & 0xffff; return; }
      case 0x1f: { const d = s16(this.fetch16()); this.push16(this.r[6]); this.r[6] = this.r[7]; this.r[7] = (this.r[7] + d) & 0xffff; return; }
      case 0x19: { this.pc = this.pop16(); return; }
      case 0x1a: return; // SLEEP: nothing to wait for here
      default: throw new Error(`illegal opcode ${op.toString(16)} at ${this.ppc.toString(16)}`);
    }
  }

  misc11() {
    const op = this.fetch8();
    if (op >= 0xd0) {
      // JMP / JSR @Rn, @(d:8,Rn), @(d:16,Rn)
      const n = op & 7;
      let t = this.r[n];
      if (op >= 0xe0) t = (t + ((op >> 4) & 1 ? s16(this.fetch16()) : s8(this.fetch8()))) & 0xffff;
      if ((op >> 3) & 1) this.call(this.cp, t, 'j'); else this.pc = t;
      return;
    }
    if (op >= 0xc0) {
      const n = op & 7;
      const page = this.r[n] & 0xff, t = this.r[(n + 1) & 7];
      if ((op >> 3) & 1) this.call(page, t, 'p'); else { this.cp = page; this.pc = t; }
      return;
    }
    if (op === 0x14 || op === 0x1c) {
      const d = op === 0x1c ? s16(this.fetch16()) : s8(this.fetch8());
      this.cp = this.pop16() & 0xff; this.pc = this.pop16(); this.r[7] = (this.r[7] + d) & 0xffff;
      return;
    }
    if (op === 0x19) { this.cp = this.pop16() & 0xff; this.pc = this.pop16(); return; }
    if ((op & 0xf8) === 0xb8) { // SCB/F written as 11 B8? (not used); treat as illegal
      throw new Error(`unexpected 11 ${op.toString(16)}`);
    }
    throw new Error(`illegal 11 ${op.toString(16)} at ${this.ppc.toString(16)}`);
  }

  general(ea) {
    const e = this.decodeEA(ea);
    const w = e.w;
    const op = this.fetch8();
    const isImm = e.kind === 'imm';
    if (op === 0x00) {
      const op2 = this.fetch8();
      if (e.kind === 'reg' && (op2 & 0xe8) === 0xa0) { // DADD / DSUB Rs, Rd
        const a = this.r8r(op2 & 7), b = this.r8r(e.reg);
        this.w8r(op2 & 7, (op2 >> 4) & 1 ? this.dsub(a, b) : this.dadd(a, b));
        return;
      }
      if ((op2 & 0xa8) === 0x80) { // MOVTPE / MOVFPE: E-clock peripheral transfer, treated as a plain move
        if ((op2 >> 4) & 1) this.wr(e, w ? this.r[op2 & 7] : this.r8r(op2 & 7));
        else { const v = this.rd(e); if (w) this.r[op2 & 7] = v; else this.w8r(op2 & 7, v); }
        return;
      }
      throw new Error(`illegal 00 ${op2.toString(16)} at ${this.ppc.toString(16)}`);
    }
    const rn = op & 7;
    const hi = op & 0xf8;
    if (op === 0x04) { // CMP:G #imm8 (sign-extended for word)
      const imm = this.fetch8();
      if (w) this.sub16(this.rd(e), s8(imm) & 0xffff); else this.sub8(this.rd(e), imm);
      return;
    }
    if (op === 0x05) { const imm = this.fetch16(); if (w) this.sub16(this.rd(e), imm); else this.sub8(this.rd(e), imm & 0xff); return; }
    if (op === 0x06) { const imm = this.fetch8(); const v = w ? s8(imm) & 0xffff : imm; this.wr(e, v); if (w) this.nzv16(v); else this.nzv8(v); return; }
    if (op === 0x07) { const imm = this.fetch16(); const v = w ? imm : imm & 0xff; this.wr(e, v); if (w) this.nzv16(v); else this.nzv8(v); return; }
    if ((op & 0xfa) === 0x08) { // ADD:Q
      const q = (op & 4) ? -((op & 1) + 1) : (op & 1) + 1;
      const v = this.rd(e);
      // the operand is read and written once (an @Rn+ / @-Rn moves the register once)
      const res = w ? this.add16(v, q & 0xffff) : this.add8(v, q & 0xff);
      e.committed = true;
      this.wrNoCommit(e, res);
      return;
    }
    if ((op & 0xf0) === 0x10) return this.unary(op, e);
    switch (hi) {
      case 0x20: { const s = this.rd(e); if (w) this.r[rn] = this.add16(this.r[rn], s); else this.w8r(rn, this.add8(this.r8r(rn), s)); return; }
      case 0x28: { const s = this.rd(e); this.r[rn] = (this.r[rn] + (w ? s : s8(s))) & 0xffff; return; }
      case 0x30: { const s = this.rd(e); if (w) this.r[rn] = this.sub16(this.r[rn], s); else this.w8r(rn, this.sub8(this.r8r(rn), s)); return; }
      case 0x38: { const s = this.rd(e); this.r[rn] = (this.r[rn] - (w ? s : s8(s))) & 0xffff; return; }
      case 0x40: { const v = this.rd(e) | (w ? this.r[rn] : this.r8r(rn)); if (w) { this.r[rn] = v; this.nzv16(v); } else { this.w8r(rn, v); this.nzv8(v); } return; }
      case 0x50: { const v = this.rd(e) & (w ? this.r[rn] : this.r8r(rn)); if (w) { this.r[rn] = v; this.nzv16(v); } else { this.w8r(rn, v); this.nzv8(v); } return; }
      case 0x60: { const v = this.rd(e) ^ (w ? this.r[rn] : this.r8r(rn)); if (w) { this.r[rn] = v; this.nzv16(v); } else { this.w8r(rn, v); this.nzv8(v); } return; }
      case 0x48: case 0x58: case 0x68:
        if (isImm) { // ORC / ANDC / XORC
          const v = e.value;
          const cur = this.getCR(rn, w);
          const res = hi === 0x48 ? cur | v : hi === 0x58 ? cur & v : cur ^ v;
          if (w) { if (rn === 0) this.sr = res & SR_MASK; }
          else if (rn === 1) this.sr = (this.sr & 0xff00) | (res & 0x0f);
          else { this.setCR(rn, res, false); this.nzv8(res); }
          return;
        }
        return this.bitop(hi === 0x48 ? 0 : hi === 0x58 ? 1 : 2, w ? this.r[rn] : this.r8r(rn), e);
      case 0x70: { const s = this.rd(e); if (w) this.sub16(this.r[rn], s); else this.sub8(this.r8r(rn), s); return; }
      case 0x78: return this.bitop(3, w ? this.r[rn] : this.r8r(rn), e);
      case 0x80: { const v = this.rd(e); if (w) { this.r[rn] = v; this.nzv16(v); } else { this.w8r(rn, v); this.nzv8(v); } return; }
      case 0x88: { // LDC
        if (!w && rn === 4 && e.promote) { const v = this.rd(e, 1); this.ep = (v >> 8) & 0xff; this.dp = v & 0xff; return; }
        const v = this.rd(e);
        this.setCR(rn, v, w);
        return;
      }
      case 0x90: {
        if (e.kind === 'reg' && w) { const a = this.r[e.reg]; this.r[e.reg] = this.r[rn]; this.r[rn] = a; return; } // XCH
        let v = w ? this.r[rn] : this.r8r(rn);
        if (w && e.mode === 'pre' && e.n === rn) v = (v - 2) & 0xffff;
        this.wr(e, v);
        if (w) this.nzv16(v); else this.nzv8(v);
        return;
      }
      case 0x98: { // STC
        if (!w && rn === 4 && e.promote) { this.wr(e, (this.ep << 8) | this.dp, 1); return; }
        let v;
        if (w) v = rn === 0 ? this.sr : rn === 3 ? (this.br << 8) | this.br : rn === 4 ? (this.ep << 8) | this.dp : rn === 5 ? (this.dp << 8) | this.dp : 0;
        else v = this.getCR(rn, false);
        this.wr(e, v);
        return;
      }
      case 0xa0: { const s = this.rd(e); if (w) this.r[rn] = this.addx(this.r[rn], s, 1); else this.w8r(rn, this.addx(this.r8r(rn), s, 0)); return; }
      case 0xa8: { // MULXU
        const s = this.rd(e);
        if (w) { const p = (this.r[rn] * s) >>> 0; this.r[rn] = (p >>> 16) & 0xffff; this.r[(rn + 1) & 7] = p & 0xffff; this.sr = (this.sr & ~0xf) | (p & 0x80000000 ? SR_N : 0) | (p === 0 ? SR_Z : 0); }
        else { const p = this.r8r(rn) * s; this.r[rn] = p & 0xffff; this.sr = (this.sr & ~0xf) | this.nz16(p); }
        return;
      }
      case 0xb0: { const s = this.rd(e); if (w) this.r[rn] = this.subx(this.r[rn], s, 1); else this.w8r(rn, this.subx(this.r8r(rn), s, 0)); return; }
      case 0xb8: { // DIVXU
        if (w) {
          const dv = (this.r[rn] * 65536 + this.r[(rn + 1) & 7]) >>> 0;
          const s = this.rd(e);
          if (s === 0) { this.sr = (this.sr & ~(SR_N | SR_V | SR_C)) | SR_Z; this.trap(3); return; }
          if ((dv >>> 16) >= s) { this.sr = (this.sr & ~(SR_N | SR_Z | SR_C)) | SR_V; return; }
          const q = Math.floor(dv / s), rem = dv % s;
          this.r[rn] = rem; this.r[(rn + 1) & 7] = q;
          this.sr &= ~0xf; this.nzv16(q);
        } else {
          const dv = this.r[rn];
          const s = this.rd(e);
          if (s === 0) { this.sr = (this.sr & ~(SR_N | SR_V | SR_C)) | SR_Z; this.trap(3); return; }
          if ((dv >> 8) >= s) { this.sr = (this.sr & ~(SR_N | SR_Z | SR_C)) | SR_V; return; }
          const q = Math.floor(dv / s), rem = dv % s;
          this.r[rn] = ((rem & 0xff) << 8) | (q & 0xff);
          this.sr &= ~0xf; this.nzv8(q);
        }
        return;
      }
      default: break;
    }
    if (op >= 0xc0) return this.bitop((op >> 4) & 3, op & 15, e);
    throw new Error(`illegal general op ${ea.toString(16)} ${op.toString(16)} at ${this.ppc.toString(16)}`);
  }

  wrNoCommit(e, v) {
    if (e.kind === 'reg') { if (e.w) this.r[e.reg] = v & 0xffff; else this.w8r(e.reg, v); return; }
    if (e.w) this.w16(e.addr, v); else this.w8(e.addr, v);
  }

  // read-modify-write helpers: the EA side effect happens once
  rmw(e, fn) {
    const v = this.rd(e);
    const out = fn(v);
    if (out === undefined) return;
    this.wrNoCommit(e, out);
  }

  bitop(kind, bit, e) {
    const w = e.w;
    const b = bit & (w ? 15 : 7) & 15;
    const mask = 1 << (bit & 15);
    this.rmw(e, (v) => {
      if (v & mask) this.sr &= ~SR_Z; else this.sr |= SR_Z;
      if (kind === 0) return v | mask;
      if (kind === 1) return v & ~mask & (w ? 0xffff : 0xff);
      if (kind === 2) return (v ^ mask) & (w ? 0xffff : 0xff);
      return undefined;
    });
    void b;
  }

  unary(op, e) {
    const w = e.w;
    switch (op) {
      case 0x10: { const v = this.r[e.reg]; const o = ((v & 0xff) << 8) | (v >> 8); this.r[e.reg] = o; this.nzv16(o); return; }
      case 0x11: { const o = s8(this.r8r(e.reg)) & 0xffff; this.r[e.reg] = o; this.nzv16(o); this.sr &= ~SR_C; return; }
      case 0x12: { const o = this.r8r(e.reg); this.r[e.reg] = o; this.nzv16(o); this.sr &= ~SR_C; return; }
      case 0x13: this.wr(e, 0); this.sr = (this.sr & ~(SR_N | SR_V | SR_C)) | SR_Z; return;
      case 0x14: this.rmw(e, (v) => (w ? this.sub16(0, v) : this.sub8(0, v))); return;
      case 0x15: this.rmw(e, (v) => { const o = v ^ (w ? 0xffff : 0xff); if (w) this.nzv16(o); else this.nzv8(o); return o; }); return;
      case 0x16: { const v = this.rd(e); if (w) this.sub16(v, 0); else this.sub8(v, 0); this.sr &= ~(SR_V | SR_C); return; }
      case 0x17: this.rmw(e, (v) => { this.sub8(v, 0); this.sr &= ~(SR_V | SR_C); return v | 0x80; }); return;
      default: {
        const kind = ['shal', 'shar', 'shll', 'shlr', 'rotl', 'rotr', 'rotxl', 'rotxr'][op - 0x18];
        this.rmw(e, (v) => this.shift(kind, v, w));
      }
    }
  }
}
