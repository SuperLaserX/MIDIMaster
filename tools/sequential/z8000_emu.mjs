// A Zilog Z8002 (non-segmented Z8000) CPU core, executing the instructions z8000_dis.mjs decodes. Written from the
// Zilog "Z8000 CPU Technical Manual" (January 1983: chapter 6, each instruction's operation and flags; chapter 7,
// interrupts and the program status area; re/sequential/prophet-t8/docs/z8000/), for the Prophet-T8's "Final"
// processor (tools/sequential/t8_board.mjs). System mode only (the T8 never leaves it); no segmentation, no EPU.
// Block translate (TR*), string compare (CPS*), block I/O and MREQ are not implemented (they throw): the T8's code
// has none of them.
//
//   const cpu = new Z8002({ read8(a), write8(a, v), input(port, word), output(port, v, word), mbit() -> bool,
//                           mo(bit) });
//   cpu.reset(); cpu.step(); cpu.nvi = true (a pending non-vectored interrupt; cleared when taken); cpu.nmi()
//   cpu.cycles: an estimate from the manual's cycle counts (enough to pace the interrupt clock)
import { decode } from './z8000_dis.mjs';

const F_C = 0x80, F_Z = 0x40, F_S = 0x20, F_V = 0x10, F_D = 0x08, F_H = 0x04;
const MASK = { b: 0xff, w: 0xffff, l: 0xffffffff };
const SIGN = { b: 0x80, w: 0x8000, l: 0x80000000 };
const BITS = { b: 8, w: 16, l: 32 };
const parityEven = (v) => { v &= 0xff; v ^= v >> 4; v ^= v >> 2; v ^= v >> 1; return !(v & 1); };

export class Z8002 {
  constructor(bus) {
    this.bus = bus;
    this.r = new Uint16Array(16);
    this.fcw = 0; this.pc = 0; this.psap = 0; this.nsp = 0; this.refresh = 0;
    this.cycles = 0; this.halted = false; this.nvi = false; this.vi = false; this.viVector = 0; this.nmiPending = false;
    this.cache = new Map(); this.cacheLimit = bus.romEnd ?? 0; // decoded instructions of the ROM
    this.trace = null;
  }
  // ---------------------------------------------------------------- memory
  r8(a) { return this.bus.read8(a & 0xffff) & 0xff; }
  w8(a, v) { this.bus.write8(a & 0xffff, v & 0xff); }
  r16(a) { a &= 0xfffe; return (this.r8(a) << 8) | this.r8(a + 1); }
  w16(a, v) { a &= 0xfffe; this.w8(a, v >> 8); this.w8(a + 1, v); }
  r32(a) { return ((this.r16(a) << 16) | this.r16(a + 2)) >>> 0; }
  w32(a, v) { this.w16(a, v >>> 16); this.w16(a + 2, v & 0xffff); }
  rd(a, sz) { return sz === 'b' ? this.r8(a) : sz === 'w' ? this.r16(a) : this.r32(a); }
  wr(a, sz, v) { if (sz === 'b') this.w8(a, v); else if (sz === 'w') this.w16(a, v); else this.w32(a, v); }
  // ---------------------------------------------------------------- registers
  getR(n, sz) {
    const r = this.r;
    if (sz === 'b') return n < 8 ? r[n] >> 8 : r[n - 8] & 0xff;
    if (sz === 'w') return r[n];
    if (sz === 'l') return ((r[n & 14] << 16) | r[(n & 14) + 1]) >>> 0;
    throw new Error('quad register read');
  }
  setR(n, sz, v) {
    const r = this.r;
    if (sz === 'b') { if (n < 8) r[n] = (r[n] & 0xff) | ((v & 0xff) << 8); else r[n - 8] = (r[n - 8] & 0xff00) | (v & 0xff); return; }
    if (sz === 'w') { r[n] = v; return; }
    if (sz === 'l') { r[n & 14] = v >>> 16; r[(n & 14) + 1] = v & 0xffff; return; }
    throw new Error('quad register write');
  }
  getQ(n) { const r = this.r; n &= 12; return (BigInt(r[n]) << 48n) | (BigInt(r[n + 1]) << 32n) | (BigInt(r[n + 2]) << 16n) | BigInt(r[n + 3]); }
  setQ(n, v) { const r = this.r; n &= 12; v = BigInt.asUintN(64, v); r[n] = Number((v >> 48n) & 0xffffn); r[n + 1] = Number((v >> 32n) & 0xffffn); r[n + 2] = Number((v >> 16n) & 0xffffn); r[n + 3] = Number(v & 0xffffn); }
  // ---------------------------------------------------------------- operands
  ea(o) {
    switch (o.t) {
      case 'IR': return this.r[o.r];
      case 'DA': case 'RA': return o.a;
      case 'X': return (o.a + this.r[o.r]) & 0xffff;
      case 'BA': return (this.r[o.r] + o.d) & 0xffff;
      case 'BX': return (this.r[o.r] + this.r[o.x]) & 0xffff;
      default: throw new Error(`no address for operand ${o.t}`);
    }
  }
  get(o, sz) {
    if (o.t === 'R') return this.getR(o.r, sz);
    if (o.t === 'IM' || o.t === 'N') return sz === 'l' ? o.v >>> 0 : o.v & MASK[sz];
    return this.rd(this.ea(o), sz);
  }
  set(o, sz, v) {
    v = sz === 'l' ? v >>> 0 : v & MASK[sz];
    if (o.t === 'R') this.setR(o.r, sz, v); else this.wr(this.ea(o), sz, v);
  }
  // ---------------------------------------------------------------- flags
  flag(f, on) { if (on) this.fcw |= f; else this.fcw &= ~f; }
  zs(v, sz) { this.flag(F_Z, (v & MASK[sz]) === 0 || (sz === 'l' && v >>> 0 === 0)); this.flag(F_S, sz === 'l' ? (v >>> 31) & 1 : v & SIGN[sz]); }
  cc(c) {
    const f = this.fcw, C = !!(f & F_C), Z = !!(f & F_Z), S = !!(f & F_S), V = !!(f & F_V);
    switch (c) {
      case 0: return false; case 8: return true;
      case 1: return S !== V; case 9: return S === V; // LT / GE
      case 2: return Z || S !== V; case 10: return !(Z || S !== V); // LE / GT
      case 3: return C || Z; case 11: return !(C || Z); // ULE / UGT
      case 4: return V; case 12: return !V; // OV / NOV
      case 5: return S; case 13: return !S; // MI / PL
      case 6: return Z; case 14: return !Z; // Z / NZ
      case 7: return C; case 15: return !C; // C / NC
      default: return false;
    }
  }
  add(a, b, sz, carry = 0) {
    const m = MASK[sz], bits = BITS[sz];
    const res = sz === 'l' ? (a + b + carry) : (a + b + carry);
    const r = sz === 'l' ? res % 0x100000000 : res & m;
    this.flag(F_C, res > m);
    const sa = sz === 'l' ? a >>> 31 : (a >> (bits - 1)) & 1, sb = sz === 'l' ? b >>> 31 : (b >> (bits - 1)) & 1, sr = sz === 'l' ? r >>> 31 : (r >> (bits - 1)) & 1;
    this.flag(F_V, sa === sb && sr !== sa);
    this.zs(r, sz);
    if (sz === 'b') { this.flag(F_D, false); this.flag(F_H, ((a & 15) + (b & 15) + carry) > 15); }
    return r >>> 0;
  }
  sub(a, b, sz, borrow = 0) {
    const m = MASK[sz], bits = BITS[sz];
    const res = a - b - borrow;
    const r = sz === 'l' ? (res + 0x100000000) % 0x100000000 : res & m;
    this.flag(F_C, res < 0);
    const sa = sz === 'l' ? a >>> 31 : (a >> (bits - 1)) & 1, sb = sz === 'l' ? b >>> 31 : (b >> (bits - 1)) & 1, sr = sz === 'l' ? r >>> 31 : (r >> (bits - 1)) & 1;
    this.flag(F_V, sa !== sb && sr !== sa);
    this.zs(r, sz);
    if (sz === 'b') { this.flag(F_D, true); this.flag(F_H, (a & 15) - (b & 15) - borrow < 0); }
    return r >>> 0;
  }
  logic(r, sz) { this.zs(r, sz); if (sz === 'b') this.flag(F_V, parityEven(r)); return r; }
  // ---------------------------------------------------------------- stack and interrupts
  push16(v) { this.r[15] = (this.r[15] - 2) & 0xffff; this.w16(this.r[15], v); }
  pop16() { const v = this.r16(this.r[15]); this.r[15] = (this.r[15] + 2) & 0xffff; return v; }
  trap(psaOffset, identifier) {
    // the program status saved on the system stack: PC, FCW, then the identifier (chapter 7)
    this.push16(this.pc); this.push16(this.fcw); this.push16(identifier);
    this.fcw = this.r16(this.psap + psaOffset); this.pc = this.r16(this.psap + psaOffset + 2);
    this.halted = false; this.cycles += 33;
  }
  nmi() { this.nmiPending = true; }
  reset() { this.fcw = this.r16(2); this.pc = this.r16(4); this.halted = false; this.cycles += 5; }
  interrupts() {
    if (this.nmiPending) { this.nmiPending = false; this.trap(0x14, 0); return true; }
    if (this.nvi && this.fcw & 0x0800) { this.nvi = false; this.trap(0x18, 0); return true; }
    if (this.vi && this.fcw & 0x1000) { this.vi = false; this.trap(0x1c, this.viVector); this.pc = this.r16(this.psap + 0x1e + 2 * (this.viVector & 0xff)); return true; }
    return false;
  }
  // ---------------------------------------------------------------- execution
  step() {
    this.interrupts();
    if (this.halted) { this.cycles += 4; return; }
    const pc = this.pc;
    let ins = pc < this.cacheLimit ? this.cache.get(pc) : null;
    if (!ins) { ins = decode((a) => this.r16(a), pc); if (pc < this.cacheLimit) this.cache.set(pc, ins); }
    if (this.trace) this.trace(this, ins);
    this.pc = ins.next;
    this.cycles += 4 + (((ins.len - 2) * 5) >> 1); // 4 a register op, about 2.5 a further byte; MULT / DIV / blocks add theirs below
    this.exec(ins);
  }
  exec(ins) {
    const o = ins.ops, sz = ins.sz;
    switch (ins.op) {
      case 'LD': this.set(o[0], sz, this.get(o[1], sz)); return;
      case 'LDA': this.r[o[0].r] = this.ea(o[1]); return;
      case 'LDK': this.r[o[0].r] = o[1].v; return;
      case 'CLR': this.set(o[0], sz, 0); return;
      case 'EX': { const a = this.get(o[0], sz), b = this.get(o[1], sz); this.set(o[0], sz, b); this.set(o[1], sz, a); return; }
      case 'ADD': this.set(o[0], sz, this.add(this.get(o[0], sz), this.get(o[1], sz), sz)); return;
      case 'ADC': this.set(o[0], sz, this.add(this.get(o[0], sz), this.get(o[1], sz), sz, this.fcw & F_C ? 1 : 0)); return;
      case 'SUB': this.set(o[0], sz, this.sub(this.get(o[0], sz), this.get(o[1], sz), sz)); return;
      case 'SBC': this.set(o[0], sz, this.sub(this.get(o[0], sz), this.get(o[1], sz), sz, this.fcw & F_C ? 1 : 0)); return;
      case 'CP': this.sub(this.get(o[0], sz), this.get(o[1], sz), sz); return;
      case 'AND': this.set(o[0], sz, this.logic(this.get(o[0], sz) & this.get(o[1], sz), sz)); return;
      case 'OR': this.set(o[0], sz, this.logic(this.get(o[0], sz) | this.get(o[1], sz), sz)); return;
      case 'XOR': this.set(o[0], sz, this.logic(this.get(o[0], sz) ^ this.get(o[1], sz), sz)); return;
      case 'COM': this.set(o[0], sz, this.logic(~this.get(o[0], sz) & MASK[sz], sz)); return;
      case 'NEG': { const v = this.get(o[0], sz); const r = this.sub(0, v, sz); this.flag(F_C, v !== 0); this.set(o[0], sz, r); return; }
      case 'TEST': { const v = this.get(o[0], sz); this.zs(v, sz); if (sz === 'b') this.flag(F_V, parityEven(v)); return; }
      case 'TSET': { const v = this.get(o[0], sz); this.flag(F_S, v & SIGN[sz]); this.set(o[0], sz, MASK[sz]); return; }
      case 'INC': case 'DEC': {
        const a = this.get(o[0], sz), c = this.fcw & F_C, h = this.fcw & (F_D | F_H);
        const r = ins.op === 'INC' ? this.add(a, o[1].v, sz) : this.sub(a, o[1].v, sz);
        this.flag(F_C, c); this.fcw = (this.fcw & ~(F_D | F_H)) | h; // INC / DEC leave C (and D, H) alone
        this.set(o[0], sz, r); return;
      }
      case 'BIT': { const n = o[1].t === 'R' ? this.r[o[1].r] & (sz === 'b' ? 7 : 15) : o[1].v; this.flag(F_Z, !((this.get(o[0], sz) >> n) & 1)); return; }
      case 'SET': { const n = o[1].t === 'R' ? this.r[o[1].r] & (sz === 'b' ? 7 : 15) : o[1].v; this.set(o[0], sz, this.get(o[0], sz) | (1 << n)); return; }
      case 'RES': { const n = o[1].t === 'R' ? this.r[o[1].r] & (sz === 'b' ? 7 : 15) : o[1].v; this.set(o[0], sz, this.get(o[0], sz) & ~(1 << n)); return; }
      case 'EXTS': {
        if (sz === 'b') { const v = this.r[o[0].r] & 0xff; this.r[o[0].r] = v & 0x80 ? v | 0xff00 : v; return; }
        if (sz === 'w') { const n = o[0].r & 14; this.r[n] = this.r[n + 1] & 0x8000 ? 0xffff : 0; return; }
        { const n = o[0].r & 12; const s = this.r[n + 2] & 0x8000 ? 0xffff : 0; this.r[n] = s; this.r[n + 1] = s; return; }
      }
      case 'MULT': {
        if (sz === 'w') {
          const n = o[0].r & 14, a = (this.r[n + 1] << 16) >> 16, b = (this.get(o[1], 'w') << 16) >> 16, p = a * b;
          this.r[n] = (p >>> 16) & 0xffff; this.r[n + 1] = p & 0xffff;
          this.flag(F_C, p < -0x8000 || p > 0x7fff); this.flag(F_Z, p === 0); this.flag(F_S, p < 0); this.flag(F_V, false);
          this.cycles += 66; return;
        }
        const n = o[0].r & 12, a = BigInt.asIntN(32, (BigInt(this.r[n + 2]) << 16n) | BigInt(this.r[n + 3])), b = BigInt.asIntN(32, BigInt(this.get(o[1], 'l')));
        const p = a * b; this.setQ(n, p);
        this.flag(F_C, p < -0x80000000n || p > 0x7fffffffn); this.flag(F_Z, p === 0n); this.flag(F_S, p < 0n); this.flag(F_V, false);
        this.cycles += 280; return;
      }
      case 'DIV': {
        if (sz === 'w') {
          const n = o[0].r & 14, a = ((this.r[n] << 16) | this.r[n + 1]) | 0, b = (this.get(o[1], 'w') << 16) >> 16;
          this.cycles += 103;
          if (b === 0) { this.flag(F_V, true); this.flag(F_Z, true); this.flag(F_C, false); return; }
          const q = Math.trunc(a / b), rem = a - q * b;
          if (q > 0x7fff || q < -0x8000) { this.flag(F_V, true); this.flag(F_C, q > 0xffff || q < -0x10000); return; }
          this.r[n] = rem & 0xffff; this.r[n + 1] = q & 0xffff;
          this.flag(F_V, false); this.flag(F_C, false); this.flag(F_Z, q === 0); this.flag(F_S, q < 0); return;
        }
        const n = o[0].r & 12, a = BigInt.asIntN(64, this.getQ(n)), b = BigInt.asIntN(32, BigInt(this.get(o[1], 'l')));
        this.cycles += 740;
        if (b === 0n) { this.flag(F_V, true); this.flag(F_Z, true); return; }
        const q = a / b, rem = a - q * b;
        if (q > 0x7fffffffn || q < -0x80000000n) { this.flag(F_V, true); return; }
        this.setQ(n, (BigInt.asUintN(32, rem) << 32n) | BigInt.asUintN(32, q));
        this.flag(F_V, false); this.flag(F_C, false); this.flag(F_Z, q === 0n); this.flag(F_S, q < 0n); return;
      }
      case 'SLL': case 'SRL': case 'SLA': case 'SRA': case 'SDL': case 'SDA': {
        let n, op = ins.op;
        if (op === 'SDL' || op === 'SDA') { n = (this.r[o[1].r] << 16) >> 16; op = op === 'SDL' ? (n >= 0 ? 'SLL' : 'SRL') : (n >= 0 ? 'SLA' : 'SRA'); n = Math.abs(n); }
        else n = o[1].v;
        this.shift(o[0], sz, op, n); this.cycles += 3 * n + 9; return;
      }
      case 'RL': case 'RLC': case 'RR': case 'RRC': this.rotate(o[0], sz, ins.op, o[1].v); this.cycles += 2 * o[1].v; return;
      case 'RLDB': case 'RRDB': {
        const link = this.getR(o[0].r, 'b'), src = this.getR(o[1].r, 'b');
        let nl, ns;
        if (ins.op === 'RLDB') { ns = ((src << 4) | (link & 15)) & 0xff; nl = (link & 0xf0) | (src >> 4); }
        else { ns = ((link & 15) << 4) | (src >> 4); nl = (link & 0xf0) | (src & 15); }
        this.setR(o[0].r, 'b', nl); this.setR(o[1].r, 'b', ns); this.zs(nl, 'b'); return;
      }
      case 'DAB': this.dab(o[0].r); return;
      case 'JP': if (this.cc(o[0].cc)) { this.pc = this.ea(o[1]); } return;
      case 'CALL': this.push16(this.pc); this.pc = this.ea(o[0]); this.cycles += 6; return;
      case 'RET': if (this.cc(o[0].cc)) { this.pc = this.pop16(); this.cycles += 6; } return;
      case 'DJNZ': { const n = o[0].r; const v = (this.getR(n, sz) - 1) & MASK[sz]; this.setR(n, sz, v); if (v) this.pc = o[1].a; this.cycles += 7; return; }
      case 'TCC': if (this.cc(o[0].cc)) this.set(o[1], sz, this.get(o[1], sz) | 1); return;
      case 'PUSH': {
        const v = this.get(o[1], sz), sp = o[0].r;
        this.r[sp] = (this.r[sp] - (sz === 'l' ? 4 : 2)) & 0xffff; this.wr(this.r[sp], sz, v); return;
      }
      case 'POP': {
        const sp = o[1].r, v = this.rd(this.r[sp], sz);
        this.r[sp] = (this.r[sp] + (sz === 'l' ? 4 : 2)) & 0xffff; this.set(o[0], sz, v); return;
      }
      case 'LDM': {
        const n = o[2].v; this.cycles += 3 * n;
        if (o[0].t === 'R') { let a = this.ea(o[1]); for (let k = 0; k < n; k++) { this.r[(o[0].r + k) & 15] = this.r16(a); a += 2; } }
        else { let a = this.ea(o[0]); for (let k = 0; k < n; k++) { this.w16(a, this.r[(o[1].r + k) & 15]); a += 2; } }
        return;
      }
      case 'LDI': case 'LDIR': case 'LDD': case 'LDDR': {
        const step = (sz === 'b' ? 1 : 2) * (ins.op.startsWith('LDI') ? 1 : -1), rep = ins.op.endsWith('R');
        const d = o[0].r, s = o[1].r, c = o[2].r;
        do {
          this.wr(this.r[d], sz, this.rd(this.r[s], sz));
          this.r[d] = (this.r[d] + step) & 0xffff; this.r[s] = (this.r[s] + step) & 0xffff; this.r[c] = (this.r[c] - 1) & 0xffff;
          this.cycles += 9;
        } while (rep && this.r[c]);
        this.flag(F_V, this.r[c] === 0); return;
      }
      case 'CPI': case 'CPIR': case 'CPD': case 'CPDR': {
        const step = (sz === 'b' ? 1 : 2) * (ins.op.startsWith('CPI') ? 1 : -1), rep = ins.op.endsWith('R');
        const s = o[1].r, c = o[2].r;
        for (;;) {
          this.sub(this.get(o[0], sz), this.rd(this.r[s], sz), sz);
          const hit = this.cc(o[3].cc);
          this.r[s] = (this.r[s] + step) & 0xffff; this.r[c] = (this.r[c] - 1) & 0xffff; this.cycles += 9;
          this.flag(F_Z, hit); this.flag(F_V, this.r[c] === 0);
          if (!rep || hit || !this.r[c]) return;
        }
      }
      case 'IN': case 'SIN': {
        const port = o[1].t === 'PORT' ? o[1].p : this.r[o[1].r];
        this.set(o[0], sz, this.bus.input(port, sz, ins.op === 'SIN') ?? MASK[sz]); this.cycles += 6; return;
      }
      case 'OUT': case 'SOUT': {
        const port = o[0].t === 'PORT' ? o[0].p : this.r[o[0].r];
        this.bus.output(port, this.get(o[1], sz), sz, ins.op === 'SOUT'); this.cycles += 6; return;
      }
      case 'EI': case 'DI': {
        const b = o[0].bits, on = ins.op === 'EI';
        if (!(b & 2)) this.flag(0x1000, on);
        if (!(b & 1)) this.flag(0x0800, on);
        return;
      }
      case 'LDCTL': {
        const names = { FCW: 'fcw', REFRESH: 'refresh', PSAP: 'psap', NSP: 'nsp' };
        if (o[0].t === 'CTL') { const k = names[o[0].c]; if (k) this[k] = this.r[o[1].r]; }
        else { const k = names[o[1].c]; this.r[o[0].r] = k ? this[k] : 0; }
        return;
      }
      case 'LDCTLB':
        if (o[0].t === 'CTL') this.fcw = (this.fcw & 0xff00) | (this.getR(o[1].r, 'b') & 0xfc);
        else this.setR(o[0].r, 'b', this.fcw & 0xff);
        return;
      case 'SETFLG': this.fcw |= o[0].f << 4; return;
      case 'RESFLG': this.fcw &= ~(o[0].f << 4); return;
      case 'COMFLG': this.fcw ^= o[0].f << 4; return;
      case 'NOP': return;
      case 'HALT': this.halted = true; return;
      case 'IRET': this.pop16(); this.fcw = this.pop16(); this.pc = this.pop16(); this.cycles += 9; return;
      case 'SC': this.trap(0x0c, 0x7f00 | o[0].v); return;
      case 'LDPS': { const a = this.ea(o[0]); this.fcw = this.r16(a); this.pc = this.r16(a + 2); return; }
      case 'MSET': this.bus.mo?.(true); return;
      case 'MRES': this.bus.mo?.(false); return;
      case 'MBIT': this.flag(F_S, !!this.bus.mbit?.()); return;
      default: throw new Error(`Z8002: ${ins.mn} at ${ins.pc.toString(16)} is not implemented`);
    }
  }
  shift(dst, sz, op, n) {
    const bits = BITS[sz];
    let v = this.get(dst, sz), c = 0, signChanged = false;
    const msb = (x) => (sz === 'l' ? x >>> 31 : (x >> (bits - 1)) & 1);
    const s0 = msb(v);
    for (let k = 0; k < n; k++) {
      if (op === 'SLL' || op === 'SLA') { c = msb(v); v = sz === 'l' ? (v << 1) >>> 0 : (v << 1) & MASK[sz]; if (msb(v) !== s0) signChanged = true; }
      else if (op === 'SRL') { c = v & 1; v = sz === 'l' ? v >>> 1 : v >> 1; }
      else { c = v & 1; const s = msb(v); v = sz === 'l' ? ((v >>> 1) | (s << 31)) >>> 0 : (v >> 1) | (s << (bits - 1)); }
    }
    this.set(dst, sz, v);
    if (n) this.flag(F_C, c);
    this.zs(v, sz);
    this.flag(F_V, op === 'SLA' ? signChanged : false);
    if (sz === 'b' && op !== 'SLA' && op !== 'SRA') this.flag(F_V, parityEven(v));
  }
  rotate(dst, sz, op, n) {
    const bits = BITS[sz], m = MASK[sz];
    let v = this.get(dst, sz), c = this.fcw & F_C ? 1 : 0;
    const s0 = (v >> (bits - 1)) & 1;
    for (let k = 0; k < n; k++) {
      if (op === 'RL') { c = (v >> (bits - 1)) & 1; v = ((v << 1) | c) & m; }
      else if (op === 'RLC') { const out = (v >> (bits - 1)) & 1; v = ((v << 1) | c) & m; c = out; }
      else if (op === 'RR') { c = v & 1; v = (v >> 1) | (c << (bits - 1)); }
      else { const out = v & 1; v = (v >> 1) | (c << (bits - 1)); c = out; }
    }
    this.set(dst, sz, v);
    this.flag(F_C, c); this.zs(v, sz);
    this.flag(F_V, ((v >> (bits - 1)) & 1) !== s0);
  }
  dab(n) {
    let a = this.getR(n, 'b'); const c = !!(this.fcw & F_C), h = !!(this.fcw & F_H), d = !!(this.fcw & F_D);
    let corr = 0, carry = c;
    if (!d) { if (h || (a & 15) > 9) corr |= 0x06; if (c || a > 0x99) { corr |= 0x60; carry = true; } a = (a + corr) & 0xff; }
    else { if (h) corr |= 0x06; if (c) corr |= 0x60; a = (a - corr) & 0xff; }
    this.setR(n, 'b', a); this.flag(F_C, carry); this.zs(a, 'b');
  }
}
