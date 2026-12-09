// A small SHARC+ core emulator (one processing element, SISD, byte-addressed data), enough to run the compiled C code
// of the Take 5's SHARC+ programs: the parameter handlers and what they call. Written from the same Analog Devices
// documents as tools/sequential/sharc_dis.mjs (the SHARC+ Core Programming Reference and the ADSP-214xx Programming
// Reference: chapter 11's operation and flag definitions, chapter 6's byte-space address scaling), on top of that
// decoder's structured fields.
//
//   import { Sharc } from './sharc_emu.mjs';
//   const cpu = new Sharc({ rd, load, store });       rd(sw) -> 16-bit code parcel; load(ba, size) / store(ba, size, v)
//   cpu.R[4] = ...; cpu.call(entry, { stubs, maxSteps }) runs a C function until it returns to the caller
//   stubs: Map sw -> (cpu) => result | undefined: a callee replaced by JS (its arguments in R4 / R8 / R12)
//
// Modelled: R0-R15 (32-bit; the 40-bit extension is not), I / M / L / B (circular buffers when L is not 0), the
// ALU / multiplier / shifter flags the conditions use (AZ AN AV AC MN MV SV SZ BTF), MRF / MRB (as 80-bit BigInts),
// delayed branches (two delay slots), CJUMP / RFRAME, JUMP / CALL / RTS, DO loops (counter and termination), the PC
// stack, conditions and ELSE clauses, byte / short / word / long accesses with the byte-space scaling of modifiers
// and offsets. Not modelled: SIMD and broadcast modes, interrupts, the 40-bit floating-point format (single precision
// as IEEE float32), saturation and the truncation mode, system and core MMR side effects (they are plain memory).
// An operation it does not know throws, naming the instruction, so a run never silently does the wrong thing.

import { decodeVisa, format } from './sharc_dis.mjs';

const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
const toF = (bits) => { u32[0] = bits >>> 0; return f32[0]; };
const fromF = (x) => { f32[0] = x; return u32[0]; };
const s32 = (v) => v | 0;

export class Sharc {
  constructor({ rd, load, store }) {
    this.rd = rd; this.load = load; this.store = store;
    this.R = new Uint32Array(16); this.I = new Uint32Array(16); this.M = new Int32Array(16);
    this.L = new Uint32Array(16); this.B = new Uint32Array(16);
    this.fl = { AZ: 0, AN: 0, AV: 0, AC: 0, MN: 0, MV: 0, SV: 0, SZ: 0, BTF: 0 };
    this.MRF = 0n; this.MRB = 0n; this.PX = 0;
    this.sys = {}; // USTAT1.., MODE1.., other universal registers kept as plain values
    this.pc = 0; this.pending = null; this.loops = []; this.pcstk = []; this.entered = null;
    this.steps = 0; this.trace = null;
  }

  // ---- registers by name -------------------------------------------------------------------------------------
  get(name) {
    const k = name[0], n = Number(name.slice(1));
    if (/^R\d+$/.test(name)) return this.R[n];
    if (/^I\d+$/.test(name)) return this.I[n];
    if (/^M\d+$/.test(name)) return this.M[n] >>> 0;
    if (/^L\d+$/.test(name)) return this.L[n];
    if (/^B\d+$/.test(name)) return this.B[n];
    if (name === 'LCNTR' || name === 'CURLCNTR') return this.loops.length ? this.loops[this.loops.length - 1].count >>> 0 : (this.sys.LCNTR || 0);
    if (k === 'S' && /^S\d+$/.test(name)) throw new Error(`PEy register ${name} (SIMD) not modelled`);
    return this.sys[name] >>> 0 || 0;
  }
  set(name, v) {
    v >>>= 0;
    const n = Number(name.slice(1));
    if (/^R\d+$/.test(name)) this.R[n] = v;
    else if (/^I\d+$/.test(name)) this.I[n] = v;
    else if (/^M\d+$/.test(name)) this.M[n] = v | 0;
    else if (/^L\d+$/.test(name)) this.L[n] = v;
    else if (/^B\d+$/.test(name)) { this.B[n] = v; this.I[n] = v; } // writing B also loads I (circular buffer set-up)
    else if (/^S\d+$/.test(name)) throw new Error(`PEy register ${name} (SIMD) not modelled`);
    else this.sys[name] = v;
  }

  // ---- conditions ----------------------------------------------------------------------------------------------
  lce() { const t = this.loops[this.loops.length - 1]; return t && t.count !== undefined && t.count <= 1; }
  cond(c) {
    if (c === 31) return true;
    const f = this.fl;
    const base = [f.AZ, f.AN, f.AN || f.AZ, f.AC, f.AV, f.MV, f.MN, f.SV, f.SZ, 0, 0, 0, 0, f.BTF, 0, 0];
    if (c === 15) return !this.lce();
    if (c < 16) return !!base[c];
    return !base[c - 16];
  }

  // ---- data addressing (byte space: modifiers and offsets are scaled by the access size) -----------------------
  ea(m, write) {
    if (m.addr !== undefined) return m.addr >>> 0;
    const i = m.i, I = this.I[i] >>> 0;
    if (I < 0x200000) throw new Error(`word-space access through I${i} = ${I.toString(16)} not modelled`);
    const scale = m.size === 8 ? 4 : m.size || 4;
    const mod = m.off !== undefined ? m.off : this.M[m.m];
    if (m.pre) return (I + mod * scale) >>> 0;
    // post-modify: address I, then I += M (circular when L is set)
    let next = (I + mod * scale) >>> 0;
    if (this.L[i]) {
      const b = this.B[i] >>> 0, len = this.L[i] * scale;
      while (next >= b + len) next -= len;
      while (next < b) next += len;
    }
    m._update = { i, v: next };
    return I;
  }

  // ---- compute ---------------------------------------------------------------------------------------------------
  aluFix(op, x, y, n, out) {
    const f = this.fl;
    const res = (v, carry = 0, ov = 0) => { v >>>= 0; f.AZ = +(v === 0); f.AN = v >>> 31; f.AV = ov; f.AC = carry; out.push(['R' + n, v]); };
    const add = (a, b, c = 0) => { const r = (a >>> 0) + (b >>> 0) + c; const v = r >>> 0; res(v, +(r > 0xffffffff), +((~(a ^ b) & (a ^ v)) >>> 31)); };
    const sub = (a, b, c = 1) => add(a, ~b >>> 0, c);
    switch (op) {
      case 0x01: return add(x, y);
      case 0x02: return sub(x, y);
      case 0x05: return add(x, y, f.AC);
      case 0x06: return add(x, ~y >>> 0, f.AC);
      case 0x09: { const r = (s32(x) + s32(y)) >> 1; return res(r); }
      case 0x0a: f.AZ = +(s32(x) === s32(y)); f.AN = +(s32(x) < s32(y)); f.AV = 0; f.AC = 0; return;
      case 0x0b: f.AZ = +((x >>> 0) === (y >>> 0)); f.AN = +((x >>> 0) < (y >>> 0)); f.AV = 0; f.AC = 0; return;
      case 0x21: return res(x);
      case 0x22: return sub(0, x);
      case 0x25: return add(x, 0, f.AC);
      case 0x26: return add(x, 0xffffffff, f.AC);
      case 0x29: return add(x, 1);
      case 0x2a: return add(x, 0xffffffff);
      case 0x30: return res(Math.abs(s32(x)));
      case 0x40: return res(x & y);
      case 0x41: return res(x | y);
      case 0x42: return res(x ^ y);
      case 0x43: return res(~x);
      case 0x61: return res(Math.min(s32(x), s32(y)));
      case 0x62: return res(Math.max(s32(x), s32(y)));
      case 0x63: { const lim = Math.abs(s32(y)); return res(Math.max(-lim, Math.min(lim, s32(x)))); }
      default: return null;
    }
  }
  aluFlt(op, xb, yb, n, out) {
    const f = this.fl, x = toF(xb), y = toF(yb);
    const resF = (v) => { v = Math.fround(v); f.AZ = +(v === 0); f.AN = +(v < 0 || Object.is(v, -0)); f.AV = +!Number.isFinite(v); f.AC = 0; out.push(['R' + n, fromF(v)]); };
    const resI = (v) => { v |= 0; f.AZ = +(v === 0); f.AN = +(v < 0); f.AV = 0; f.AC = 0; out.push(['R' + n, v >>> 0]); };
    const fix = (v) => { const r = Math.round(v); if (!Number.isFinite(r) || r > 2147483647) return 2147483647; if (r < -2147483648) return -2147483648; return r; };
    const trunc = (v) => { const r = Math.trunc(v); if (r > 2147483647) return 2147483647; if (r < -2147483648) return -2147483648; return r; };
    switch (op) {
      case 0x81: return resF(x + y);
      case 0x82: return resF(x - y);
      case 0x91: return resF(Math.abs(x + y));
      case 0x92: return resF(Math.abs(x - y));
      case 0x89: return resF((x + y) / 2);
      case 0x8a: f.AZ = +(x === y); f.AN = +(x < y); return;
      case 0xa2: return resF(-x);
      case 0xb0: return resF(Math.abs(x));
      case 0xa1: return resF(x);
      case 0xa5: return resF(x);
      case 0xbd: return resF(x * 2 ** s32(yb));
      case 0xc9: return resI(fix(x));
      case 0xd9: return resI(fix(x * 2 ** s32(yb)));
      case 0xcd: return resI(trunc(x));
      case 0xdd: return resI(trunc(x * 2 ** s32(yb)));
      case 0xad: { // MANT: the magnitude's mantissa with the hidden bit, as an unsigned 1.31 number
        const e = (xb >>> 23) & 0xff, m = xb & 0x7fffff;
        const v = e ? ((0x800000 | m) << 8) >>> 0 : (m << 9) >>> 0;
        f.AZ = +(v === 0); f.AN = 0; f.AV = 0; f.AC = 0; out.push(['R' + n, v]); return;
      }
      case 0xc1: { const e = (xb >>> 23) & 0xff; return resI(e ? e - 127 : -128); } // LOGB
      case 0xca: return resF(s32(xb));
      case 0xda: return resF(s32(xb) * 2 ** s32(yb));
      case 0xc4: return resF(1 / x);
      case 0xc5: return resF(1 / Math.sqrt(x));
      case 0xe0: return resF(Math.abs(x) * (y < 0 || Object.is(y, -0) ? -1 : 1));
      case 0xe1: return resF(Math.min(x, y));
      case 0xe2: return resF(Math.max(x, y));
      case 0xe3: { const lim = Math.abs(y); return resF(Math.max(-lim, Math.min(lim, x))); }
      default: return null;
    }
  }
  mul(op, xb, yb, n, out) {
    const f = this.fl;
    if (op === 0x30) { const v = Math.fround(toF(xb) * toF(yb)); f.MN = +(v < 0); f.MV = 0; out.push(['R' + n, fromF(v)]); return true; }
    if (op === 0x14) { this.MRF = 0n; return true; }
    if (op === 0x16) { this.MRB = 0n; return true; }
    const hi = op >> 6, acc = (op >> 1) & 3, frac = (op >> 3) & 1, xs = (op >> 4) & 1, ys = (op >> 5) & 1, rnd = op & 1;
    if (hi === 0) return null;
    const X = xs ? BigInt(s32(xb)) : BigInt(xb >>> 0), Y = ys ? BigInt(s32(yb)) : BigInt(yb >>> 0);
    let p = X * Y;
    if (frac) p <<= 1n;
    const fromMR = hi === 1 ? 0n : (acc === 1 || acc === 3 ? this.MRB : this.MRF);
    const r = hi === 1 ? p : hi === 2 ? fromMR + p : fromMR - p;
    const toReg = (v) => {
      // integer results: the low 32 bits; fractional: the high 32 bits of the 64-bit product (rounded when R)
      if (!frac) return Number(BigInt.asUintN(32, v));
      return Number(BigInt.asUintN(32, (v + (rnd ? 0x80000000n : 0n)) >> 32n));
    };
    const target = hi === 1 ? ['R', null, 'MRF', 'MRB'][acc] : ['R', 'R', 'MRF', 'MRB'][acc];
    if (target === null) return null;
    if (target === 'R') { const v = toReg(r) >>> 0; f.MN = v >>> 31; f.MV = 0; out.push(['R' + n, v]); }
    else this[target] = BigInt.asIntN(80, r);
    return true;
  }
  shift(op, xb, y, n, rn, out, isImm) {
    const f = this.fl;
    const res = (v) => { v >>>= 0; f.SZ = +(v === 0); out.push(['R' + n, v]); };
    const shl = (v, k) => (k >= 32 || k <= -32 ? 0 : k >= 0 ? (v << k) >>> 0 : v >>> -k);
    const sy = isImm ? y : s32(y);
    switch (op) {
      case 0x00: f.SV = 0; return res(shl(xb, sy));
      case 0x20: f.SV = 0; return res(rn | shl(xb, sy));
      case 0x04: { f.SV = 0; const v = sy >= 0 ? shl(xb, sy) : (sy <= -32 ? (s32(xb) < 0 ? -1 : 0) : s32(xb) >> -sy); return res(v); }
      case 0x24: { f.SV = 0; const v = sy >= 0 ? shl(xb, sy) : (sy <= -32 ? (s32(xb) < 0 ? -1 : 0) : s32(xb) >> -sy); return res(rn | v); }
      case 0x08: { const k = ((sy % 32) + 32) % 32; return res(k ? ((xb << k) | (xb >>> (32 - k))) : xb); }
      case 0xc0: f.SV = +(sy > 31 || sy < 0); return res(sy >= 0 && sy < 32 ? xb | (1 << sy) : xb);
      case 0xc4: f.SV = +(sy > 31 || sy < 0); return res(sy >= 0 && sy < 32 ? xb & ~(1 << sy) : xb);
      case 0xc8: f.SV = +(sy > 31 || sy < 0); return res(sy >= 0 && sy < 32 ? xb ^ (1 << sy) : xb);
      case 0xcc: f.SV = +(sy > 31 || sy < 0); f.SZ = +(!(sy >= 0 && sy < 32) || !((xb >>> sy) & 1)); f.BTF = f.SZ ? 0 : 1; return;
      case 0x40: case 0x48: case 0x44: case 0x4c: case 0x64: case 0x6c: {
        const bit6 = y & 0x3f, len6 = (y >> 6) & 0x3f;
        const mask = len6 >= 32 ? 0xffffffff : ((1 << len6) - 1) >>> 0;
        if (op === 0x40 || op === 0x48) {
          let v = bit6 >= 32 ? 0 : (xb >>> bit6) & mask;
          if (op === 0x48 && len6 && len6 < 32 && (v >>> (len6 - 1)) & 1) v |= ~mask;
          f.SV = 0; return res(v);
        }
        let v = xb & mask;
        if ((op === 0x4c || op === 0x6c) && len6 && len6 < 32 && (v >>> (len6 - 1)) & 1) v |= ~mask;
        const dep = bit6 >= 32 ? 0 : (v << bit6) >>> 0;
        const keep = (op === 0x64 || op === 0x6c) ? rn & ~((mask << bit6) >>> 0) : 0;
        f.SV = 0; return res(dep | keep);
      }
      case 0x88: { let k = 0; while (k < 32 && !((xb >>> (31 - k)) & 1)) k++; f.SZ = +(k === 0); f.SV = +(k === 32); out.push(['R' + n, k]); return; }
      case 0x8c: { let k = 0; while (k < 32 && ((xb >>> (31 - k)) & 1)) k++; f.SZ = +(k === 0); f.SV = +(k === 32); out.push(['R' + n, k]); return; }
      default: return null;
    }
  }

  /** Execute a 23-bit compute field; returns the register writes [[name, value], ...]. */
  compute(c, text) {
    const out = [];
    if (!c) return out;
    const n = (c >> 8) & 15, x = (c >> 4) & 15, y = c & 15;
    const R = this.R;
    let ok = true;
    if (!(c & 0x400000)) {
      const cu = (c >> 20) & 3, op = (c >> 12) & 0xff;
      if (cu === 0) {
        if ((op & 0xf0) === 0x70) { const a = (R[x] + R[y]) >>> 0, s = (R[x] - R[y]) >>> 0; out.push(['R' + n, a], ['R' + (op & 15), s]); this.fl.AZ = +(a === 0 || s === 0); }
        else if ((op & 0xf0) === 0xf0) { out.push(['R' + n, fromF(toF(R[x]) + toF(R[y]))], ['R' + (op & 15), fromF(toF(R[x]) - toF(R[y]))]); }
        else ok = (op & 0x80 ? this.aluFlt(op, R[x], R[y], n, out) : this.aluFix(op, R[x], R[y], n, out)) !== null;
      } else if (cu === 1) ok = this.mul(op, R[x], R[y], n, out) !== null;
      else if (cu === 2) ok = this.shift(op, R[x], R[y], n, R[n], out, false) !== null;
      else ok = false;
    } else {
      const mop = (c >> 16) & 0x3f;
      const m = (c >> 12) & 15, a = (c >> 8) & 15, xm = (c >> 6) & 3, ym = 4 + ((c >> 4) & 3), xa = 8 + ((c >> 2) & 3), ya = 12 + (c & 3);
      if ((mop & 0x3e) === 0) {
        // MR moves
        const d = c & 0x10000 ? 1 : 0, ai = (c >> 12) & 15, rk = (c >> 8) & 15;
        const reg = ai >= 4 ? 'MRB' : 'MRF', part = ai & 3;
        if (d) {
          const v = BigInt(R[rk] >>> 0);
          const cur = BigInt.asUintN(80, this[reg]);
          const sh = BigInt(part * 32), mask = (part === 2 ? 0xffffn : 0xffffffffn) << sh;
          this[reg] = BigInt.asIntN(80, (cur & ~mask) | ((v << sh) & mask));
        } else out.push(['R' + rk, Number(BigInt.asUintN(32, BigInt.asUintN(80, this[reg]) >> BigInt(part * 32)))]);
      } else if (mop === 0x18 || mop === 0x19 || mop === 0x1c || mop === 0x1d || mop === 0x1e || mop === 0x1f || mop === 0x1a || mop === 0x1b) {
        const p = Math.fround(toF(R[xm]) * toF(R[ym]));
        const fa = toF(R[xa]), fy = toF(R[ya]);
        const alu = { 0x18: fa + fy, 0x19: fa - fy, 0x1c: (fa + fy) / 2, 0x1d: Math.abs(fa), 0x1e: Math.max(fa, fy), 0x1f: Math.min(fa, fy),
          0x1a: s32(R[xa]) * 2 ** s32(R[ya]) }[mop];
        out.push(['R' + m, fromF(p)]);
        if (mop === 0x1b) out.push(['R' + a, Math.round(fa * 2 ** s32(R[ya])) >>> 0]);
        else out.push(['R' + a, fromF(Math.fround(alu))]);
      } else if ((mop & 0x30) === 0x30) {
        const s = mop & 15;
        out.push(['R' + m, fromF(Math.fround(toF(R[xm]) * toF(R[ym])))], ['R' + a, fromF(Math.fround(toF(R[xa]) + toF(R[ya])))],
          ['R' + s, fromF(Math.fround(toF(R[xa]) - toF(R[ya])))]);
      } else ok = false;
    }
    if (!ok) throw new Error(`compute not modelled: ${text}`);
    return out;
  }

  shortCompute(c, text) {
    const op = (c >> 8) & 15, n = (c >> 4) & 15, x = c & 15, R = this.R, out = [];
    let r;
    switch (op) {
      case 0: r = this.aluFix(0x01, R[n], R[x], n, out); break;
      case 1: r = this.aluFix(0x02, R[n], R[x], n, out); break;
      case 2: r = this.aluFix(0x21, R[x], 0, n, out); break;
      case 3: r = this.aluFix(0x0a, R[n], R[x], n, out); break;
      case 4: r = this.aluFix(0x43, R[x], 0, n, out); break;
      case 5: r = this.aluFix(0x29, R[x], 0, n, out); break;
      case 6: r = this.aluFix(0x2a, R[x], 0, n, out); break;
      case 7: r = this.mul(0x70, R[n], R[x], n, out); break;
      case 8: r = this.aluFlt(0x81, R[n], R[x], n, out); break;
      case 9: r = this.aluFlt(0x82, R[n], R[x], n, out); break;
      case 10: r = this.aluFlt(0xca, R[x], 0, n, out); break;
      case 11: r = this.aluFlt(0x8a, R[n], R[x], n, out); break;
      case 12: r = this.aluFix(0x40, R[n], R[x], n, out); break;
      case 13: r = this.aluFix(0x41, R[n], R[x], n, out); break;
      case 14: r = this.aluFix(0x42, R[n], R[x], n, out); break;
      case 15: r = this.mul(0x30, R[n], R[x], n, out); break;
    }
    if (r === null) throw new Error(`short compute not modelled: ${text}`);
    return out;
  }

  shiftImm({ c, dataex }, text) {
    const op = ((c >> 16) & 0x3f) << 2, d8 = (c >> 8) & 0xff, n = (c >> 4) & 15, x = c & 15, out = [];
    let y;
    if ([0x40, 0x48, 0x44, 0x4c, 0x64, 0x6c].includes(op)) y = (dataex << 8) | d8;
    else if ([0x00, 0x20, 0x04, 0x24, 0x08].includes(op)) y = d8 & 0x80 ? d8 - 256 : d8;
    else y = d8;
    if (this.shift(op, this.R[x], y, n, this.R[n], out, true) === null) throw new Error(`shift immediate not modelled: ${text}`);
    return out;
  }

  // ---- one instruction ---------------------------------------------------------------------------------------------
  step() {
    const ins = decodeVisa(this.rd, this.pc);
    if (ins.bad || ins.type === 'unknown') throw new Error(`unknown instruction at ${this.pc.toString(16)}`);
    if (this.trace) this.trace(ins, this);
    this.steps++;
    const next = this.pc + ins.len;
    let branch = null; // { target, db }
    const writes = []; // register writes, applied together at the end
    const cond = ins.cond === undefined ? 31 : ins.cond;
    const ok = this.cond(cond);
    const t = ins.type;

    const doMem = (m) => {
      const ba = this.ea(m, m.dir === 'w');
      const size = m.size || 4;
      if (m.dir === 'w') {
        const v = m.value !== undefined ? m.value : this.get(m.reg);
        if (size === 8) { this.store(ba, 4, v); this.store(ba + 4, 4, this.get(m.reg.replace(/\d+/, (d) => String(Number(d) ^ 1)))); }
        else this.store(ba, size, v);
      } else {
        let v = this.load(ba, size === 8 ? 4 : size) >>> 0;
        if (m.se && size === 1 && (v & 0x80)) v |= 0xffffff00;
        if (m.se && size === 2 && (v & 0x8000)) v |= 0xffff0000;
        writes.push([m.reg, v >>> 0]);
        if (size === 8) writes.push([m.reg.replace(/\d+/, (d) => String(Number(d) ^ 1)), this.load(ba + 4, 4) >>> 0]);
      }
      if (m._update) { writes.push(['I' + m._update.i, m._update.v]); delete m._update; }
    };

    if (ins.flow === 'call' && ins.cjump) {
      // CJUMP: R2 = I6, I6 = I7, then the jump after two delay slots
      this.R[2] = this.I[6]; this.I[6] = this.I[7];
      branch = { target: ins.target, db: true, call: true };
    } else if (ins.rframe) {
      const fp = this.I[6];
      this.I[7] = fp; this.I[6] = this.load(fp, 4) >>> 0;
    } else if (t === '8a' || t === '9a' || t === '9b' || t === '10a' || t === '11a' || t === '11c') {
      let target;
      if (ins.flow === 'ret') target = ok ? this.pcstk.pop() : null;
      else if (ins.flow === 'rti') throw new Error('RTI not modelled');
      else if (ins.ind) target = (this.I[ins.ind.i] + this.M[ins.ind.m]) >>> 0;
      else target = ins.target;
      if (ok && target !== null) {
        if (ins.flow === 'call' || ins.flow === 'icall') this.pcstk.push((ins.db ? next + this.lenAt(next) + this.lenAt(next + this.lenAt(next)) : next) - 1);
        if (ins.la) this.loops.pop();
        // a compiled indirect call is JUMP (M13, I12) (DB) after I6 = I7 (the switch dispatch has no (DB))
        branch = { target: ins.flow === 'ret' ? target + 1 : target, db: !!ins.db, call: !!(ins.ind && ins.ind.m === 13 && ins.db) };
      }
      // compute: with ELSE only when the condition is false, otherwise in parallel with the branch
      if (ins.cmp !== undefined && (ins.el ? !ok : ok)) writes.push(...this.compute(ins.cmp, ins.text));
      if (t === '10a' && !ok) for (const m of ins.mem) doMem(m);
    } else if (ins.loop) {
      const end = ins.loop.end;
      let count;
      if (ins.loop.count !== undefined) count = ins.loop.count;
      else if (ins.loop.countReg) count = this.get(ins.loop.countReg);
      this.loops.push({ start: next, end, count, term: ins.loop.term });
    } else if (ok) {
      if (ins.cmp !== undefined) writes.push(...this.compute(ins.cmp, ins.text));
      if (ins.sc !== undefined) writes.push(...this.shortCompute(ins.sc, ins.text));
      if (ins.shf) writes.push(...this.shiftImm(ins.shf, ins.text));
      for (const m of ins.mem) doMem(m);
      if (ins.move) writes.push([ins.move.dst, this.get(ins.move.src)]);
      if (ins.swap) throw new Error('register swap (SIMD) not modelled');
      for (const im of ins.imm) writes.push([im.reg, im.v >>> 0]);
      if (ins.modifyReg) { const r = ins.modifyReg; writes.push(['I' + r.d, (this.I[r.s] + this.M[r.m] * (this.I[r.s] >= 0x200000 ? r.scale : 1)) >>> 0]); }
      if (ins.modify) { const r = ins.modify; if (r.bitrev) throw new Error('BITREV not modelled'); writes.push(['I' + r.d, (this.I[r.s] + r.v * (this.I[r.s] >= 0x200000 ? r.scale : 1)) >>> 0]); }
      if (ins.conv) { const c = ins.conv; const v = this.get(c.reg + c.s); writes.push([c.reg + c.d, c.toByte ? (v * 4) >>> 0 : v >>> 2]); }
      if (ins.sreg) {
        const { reg, op, v } = ins.sreg, cur = this.get(reg);
        if (op === 0) writes.push([reg, cur | v]); else if (op === 1) writes.push([reg, cur & ~v]); else if (op === 2) writes.push([reg, cur ^ v]);
        else if (op === 4) this.fl.BTF = +((cur & v) === v); else if (op === 5) this.fl.BTF = +(cur === v);
      }
      if (ins.stack) {
        const s = ins.stack;
        if (s.lpu || s.lpo || s.ppu || s.ppo) throw new Error(`stack operation not modelled: ${ins.text}`);
      }
      if (/IDLE|EMUIDLE|SYNC/.test(ins.text) && t !== '21a') { /* nothing */ }
    } else if (ins.mem.length && ins.mem.some((m) => m._update)) for (const m of ins.mem) delete m._update;

    for (const [r, v] of writes) this.set(r, v);

    // flow: pending delayed branch, then a new branch, then loop ends
    let pc = next;
    if (this.pending) {
      this.pending.slots--;
      if (this.pending.slots === 0) { pc = this.pending.target; if (this.pending.call) this.entered = pc; this.pending = null; }
    }
    if (branch) {
      if (branch.db) this.pending = { target: branch.target, slots: 2, call: branch.call };
      else { pc = branch.target; this.pending = null; }
    }
    const top = this.loops[this.loops.length - 1];
    if (top && this.pc === top.end && pc === next) {
      if (top.count !== undefined) {
        top.count--;
        if (top.count > 0) pc = top.start; else this.loops.pop();
      } else if (!this.cond(top.term)) pc = top.start;
      else this.loops.pop();
    }
    this.pc = pc;
    return ins;
  }
  lenAt(sw) { return decodeVisa(this.rd, sw).len; }

  /**
   * Call the C function at entry as the compiled code does (CJUMP entry; DM(I7,M7) = R2; DM(I7,M7) = return) and run
   * until it returns. Stubs replace callees: a stub gets the CPU at the callee's first instruction, returns R0 (or
   * undefined) and the emulator performs the callee's epilogue. stubs is a Map (address -> stub) or a function
   * (address -> stub or undefined), asked for every call the code makes.
   */
  call(entry, { stubs = new Map(), maxSteps = 200000 } = {}) {
    const stubFor = typeof stubs === 'function' ? stubs : (a) => stubs.get(a);
    const RET = 0xfffff0;
    this.R[2] = this.I[6]; this.I[6] = this.I[7];
    this.store(this.I[7], 4, this.R[2]); this.I[7] = (this.I[7] - 4) >>> 0;
    this.store(this.I[7], 4, RET - 1); this.I[7] = (this.I[7] - 4) >>> 0;
    this.pc = entry; this.pending = null;
    const start = this.steps;
    while (this.pc !== RET) {
      if (this.steps - start > maxSteps) throw new Error(`no return after ${maxSteps} instructions (at ${this.pc.toString(16)})`);
      const stub = this.entered === this.pc && stubFor(this.pc);
      this.entered = null;
      if (stub) {
        const r = stub(this);
        if (r !== undefined) this.R[0] = r >>> 0;
        // the callee's epilogue: I12 = DM(M7, I6); JUMP (M14, I12) (DB); RFRAME
        const fp = this.I[6];
        const ret = this.load((fp - 4) >>> 0, 4) >>> 0;
        this.I[7] = fp; this.I[6] = this.load(fp, 4) >>> 0;
        this.pc = ret + 1;
        continue;
      }
      this.step();
    }
  }
}

export { toF, fromF, format };
