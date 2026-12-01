// Fujitsu FR (FR30 family) CPU core, for running routines of the Yamaha EX5 / EX5R / EX7 firmware in Node
// (tools/yamaha/ex5_texts.mjs: the value formatters of the edit pages). Instruction set as in
// tools/yamaha/fr_dis.py (a port of MAME's frdasm.cpp); semantics from the FR30 family instruction manual.
//
//   const cpu = new FR30(rom);            // rom: the CPU image (re/ex5/img/*.bin), mapped at 200000h
//   cpu.call(addr, [r4, r5, r6, r7])      // runs a routine until it returns; -> R4
//   cpu.mem: the 16 MB address space outside the ROM (RAM, I/O), byte array; cpu.r: R0-R15
//
// Not modelled: interrupts, the I/O registers (plain memory), the user / system stack switch (R15 is one
// register), cycle counts, coprocessor instructions. DIV0S computes the signed quotient and remainder at once
// (MDL, MDH; DIV1-DIV4S then do nothing); DIV0U / DIV1 step as the CPU does (MDH may be set between them).

export class FR30Error extends Error {}

const RET_MAGIC = 0xfffffff0;

export class FR30 {
  constructor(rom, romBase = 0x200000) {
    this.rom = rom;
    this.romBase = romBase;
    this.romEnd = romBase + rom.length;
    this.mem = new Uint8Array(0x1000000);
    this.r = new Uint32Array(16);
    this.pc = 0;
    this.rp = 0;
    this.tbr = 0;
    this.mdh = 0;
    this.mdl = 0;
    this.n = 0; this.z = 0; this.v = 0; this.c = 0; this.ilm = 0; this.ccrHi = 0;
    this.steps = 0;
    this.trace = null; // (pc) => void
  }

  // ---- memory (big-endian; word accesses ignore the low two address bits, half words the low bit) ----
  rd8(a) {
    a >>>= 0;
    if (a >= this.romBase && a < this.romEnd) return this.rom[a - this.romBase];
    return this.mem[a & 0xffffff];
  }
  rd16(a) { a &= ~1; return (this.rd8(a) << 8) | this.rd8(a + 1); }
  rd32(a) { a &= ~3; return ((this.rd8(a) << 24) | (this.rd8(a + 1) << 16) | (this.rd8(a + 2) << 8) | this.rd8(a + 3)) >>> 0; }
  wr8(a, v) {
    a >>>= 0;
    if (a >= this.romBase && a < this.romEnd) return; // ROM
    this.mem[a & 0xffffff] = v & 0xff;
  }
  wr16(a, v) { a &= ~1; this.wr8(a, v >> 8); this.wr8(a + 1, v); }
  wr32(a, v) { a &= ~3; this.wr8(a, v >>> 24); this.wr8(a + 1, v >>> 16); this.wr8(a + 2, v >>> 8); this.wr8(a + 3, v); }

  /** A NUL-terminated string at a (latin1). */
  str(a, max = 256) {
    let s = '';
    for (let k = 0; k < max; k++) {
      const c = this.rd8(a + k);
      if (!c) break;
      s += String.fromCharCode(c);
    }
    return s;
  }

  get ps() { return ((this.ilm & 0x1f) << 16) | (this.ccrHi & 0x30) | (this.n << 3) | (this.z << 2) | (this.v << 1) | this.c; }
  set ps(v) { this.ilm = (v >>> 16) & 0x1f; this.setCcr(v & 0xff); }
  get ccr() { return (this.ccrHi & 0x30) | (this.n << 3) | (this.z << 2) | (this.v << 1) | this.c; }
  setCcr(v) { this.ccrHi = v & 0x30; this.n = (v >> 3) & 1; this.z = (v >> 2) & 1; this.v = (v >> 1) & 1; this.c = v & 1; }

  getRs(k) { return [this.tbr, this.rp, this.r[15], this.r[15], this.mdh, this.mdl][k] >>> 0; }
  setRs(k, v) {
    v >>>= 0;
    if (k === 0) this.tbr = v; else if (k === 1) this.rp = v; else if (k === 2 || k === 3) this.r[15] = v; else if (k === 4) this.mdh = v; else if (k === 5) this.mdl = v;
  }

  push(v) { this.r[15] = (this.r[15] - 4) >>> 0; this.wr32(this.r[15], v); }
  pop() { const v = this.rd32(this.r[15]); this.r[15] = (this.r[15] + 4) >>> 0; return v; }

  nz(v) { v >>>= 0; this.n = v >>> 31; this.z = v === 0 ? 1 : 0; return v; }
  add(a, b, cin = 0) {
    const s = a + b + cin;
    const r = s >>> 0;
    this.c = s > 0xffffffff ? 1 : 0;
    this.v = (((a ^ r) & (b ^ r)) >>> 31) & 1;
    return this.nz(r);
  }
  sub(a, b, bin = 0) {
    const r = (a - b - bin) >>> 0;
    this.c = a < b + bin ? 1 : 0;
    this.v = (((a ^ b) & (a ^ r)) >>> 31) & 1;
    return this.nz(r);
  }
  cond(k) {
    const { n, z, v, c } = this;
    switch (k) {
      case 0: return true; case 1: return false; case 2: return z === 1; case 3: return z === 0;
      case 4: return c === 1; case 5: return c === 0; case 6: return n === 1; case 7: return n === 0;
      case 8: return v === 1; case 9: return v === 0; case 10: return (n ^ v) === 1; case 11: return (n ^ v) === 0;
      case 12: return ((n ^ v) | z) === 1; case 13: return ((n ^ v) | z) === 0; case 14: return (c | z) === 1; default: return (c | z) === 0;
    }
  }

  /** One instruction at pc. */
  exec() {
    const r = this.r;
    const pc = this.pc;
    if (this.trace) this.trace(pc);
    const op = this.rd16(pc);
    const hi = op >> 8, i = op & 15, j = (op >> 4) & 15, d8 = op & 0xff;
    let len = 2;
    this.steps++;
    switch (hi) {
      case 0x00: r[i] = this.rd32(r[13] + r[j]); break;
      case 0x01: r[i] = this.rd16(r[13] + r[j]); break;
      case 0x02: r[i] = this.rd8(r[13] + r[j]); break;
      case 0x03: r[i] = this.rd32(r[15] + (j << 2)); break;
      case 0x04: r[i] = this.rd32(r[j]); break;
      case 0x05: r[i] = this.rd16(r[j]); break;
      case 0x06: r[i] = this.rd8(r[j]); break;
      case 0x07:
        if (j === 0) { const v = this.pop(); r[i] = v; }
        else if (j === 1) this.ps = r[i];
        else if (j === 8) this.setRs(i, this.pop());
        else if (j === 9) this.ps = this.pop();
        else throw new FR30Error(`bad op ${op.toString(16)} at ${pc.toString(16)}`);
        break;
      case 0x08: r[13] = this.rd32(d8 << 2); break;
      case 0x09: r[13] = this.rd16(d8 << 1); break;
      case 0x0a: r[13] = this.rd8(d8); break;
      case 0x0b: this.push(this.rd32(d8 << 2)); break;
      case 0x0c: this.wr32(r[13], this.rd32(d8 << 2)); r[13] += 4; break;
      case 0x0d: this.wr16(r[13], this.rd16(d8 << 1)); r[13] += 2; break;
      case 0x0e: this.wr8(r[13], this.rd8(d8)); r[13] += 1; break;
      case 0x0f: { // ENTER
        this.wr32(r[15] - 4, r[14]);
        r[14] = r[15] - 4;
        r[15] = r[15] - (d8 << 2);
        break;
      }
      case 0x10: this.wr32(r[13] + r[j], r[i]); break;
      case 0x11: this.wr16(r[13] + r[j], r[i]); break;
      case 0x12: this.wr8(r[13] + r[j], r[i]); break;
      case 0x13: this.wr32(r[15] + (j << 2), r[i]); break;
      case 0x14: this.wr32(r[j], r[i]); break;
      case 0x15: this.wr16(r[j], r[i]); break;
      case 0x16: this.wr8(r[j], r[i]); break;
      case 0x17:
        if (j === 0) this.push(r[i]);
        else if (j === 1) r[i] = this.ps;
        else if (j === 8) this.push(this.getRs(i));
        else if (j === 9) this.push(this.ps);
        else throw new FR30Error(`bad op ${op.toString(16)} at ${pc.toString(16)}`);
        break;
      case 0x18: this.wr32(d8 << 2, r[13]); break;
      case 0x19: this.wr16(d8 << 1, r[13]); break;
      case 0x1a: this.wr8(d8, r[13]); break;
      case 0x1b: this.wr32(d8 << 2, this.pop()); break;
      case 0x1c: this.wr32(d8 << 2, this.rd32(r[13])); r[13] += 4; break;
      case 0x1d: this.wr16(d8 << 1, this.rd16(r[13])); r[13] += 2; break;
      case 0x1e: this.wr8(d8, this.rd8(r[13])); r[13] += 1; break;
      case 0x1f: throw new FR30Error(`INT #${d8} at ${pc.toString(16)}`);
      case 0x80: case 0x81: case 0x88: case 0x89: case 0x90: case 0x91: case 0x98: case 0x99: {
        const a = r[i], m = this.rd8(a);
        const u = hi & 1 ? j << 4 : j;
        if (hi === 0x80) this.wr8(a, m & (0xf0 | j));
        else if (hi === 0x81) this.wr8(a, m & ((j << 4) | 0x0f));
        else if (hi === 0x90 || hi === 0x91) this.wr8(a, m | u);
        else if (hi === 0x98 || hi === 0x99) this.wr8(a, m ^ u);
        else { const t = m & u; this.z = t === 0 ? 1 : 0; this.n = hi === 0x89 ? (t >> 7) & 1 : 0; }
        break;
      }
      case 0x82: r[i] = this.nz(r[i] & r[j]); break;
      case 0x92: r[i] = this.nz(r[i] | r[j]); break;
      case 0x9a: r[i] = this.nz(r[i] ^ r[j]); break;
      case 0x83: this.setCcr(this.ccr & d8); break;
      case 0x93: this.setCcr(this.ccr | d8); break;
      case 0x87: this.ilm = d8 & 0x1f; break;
      case 0x84: case 0x94: case 0x9c: {
        const m = this.rd32(r[i]); const v = hi === 0x84 ? m & r[j] : hi === 0x94 ? m | r[j] : m ^ r[j];
        this.wr32(r[i], this.nz(v)); break;
      }
      case 0x85: case 0x95: case 0x9d: {
        const m = this.rd16(r[i]); const v = (hi === 0x85 ? m & r[j] : hi === 0x95 ? m | r[j] : m ^ r[j]) & 0xffff;
        this.n = v >> 15; this.z = v === 0 ? 1 : 0; this.wr16(r[i], v); break;
      }
      case 0x86: case 0x96: case 0x9e: {
        const m = this.rd8(r[i]); const v = (hi === 0x86 ? m & r[j] : hi === 0x96 ? m | r[j] : m ^ r[j]) & 0xff;
        this.n = v >> 7; this.z = v === 0 ? 1 : 0; this.wr8(r[i], v); break;
      }
      case 0x8a: { const t = r[i]; r[i] = this.rd8(r[j]); this.wr8(r[j], t); break; }
      case 0x8b: r[i] = r[j]; break;
      case 0x8c: for (let k = 0; k < 8; k++) if ((d8 >> k) & 1) r[k] = this.pop(); break;
      case 0x8d: for (let k = 0; k < 8; k++) if ((d8 >> k) & 1) r[8 + k] = this.pop(); break;
      case 0x8e: for (let k = 0; k < 8; k++) if ((d8 >> k) & 1) this.push(r[7 - k]); break;
      case 0x8f: for (let k = 0; k < 8; k++) if ((d8 >> k) & 1) this.push(r[15 - k]); break;
      case 0x97: case 0x9f: {
        const dl = hi === 0x9f;
        if (j === 0) { const t = r[i]; if (dl) { this.pc = pc + 2; return this.delayedJump(t); } this.pc = t; return; }
        if (j === 1) {
          const t = r[i];
          if (dl) { this.rp = pc + 4; this.pc = pc + 2; return this.delayedJump(t); }
          this.rp = pc + 2; this.pc = t; return;
        }
        if (j === 2 && i === 0) {
          const t = this.rp;
          if (dl) { this.pc = pc + 2; return this.delayedJump(t); }
          this.pc = t; return;
        }
        if (!dl) {
          switch (j) {
            case 3: throw new FR30Error(`RETI at ${pc.toString(16)}`);
            case 4: this.divSigned = true; this.divide(r[i], true); break;
            case 5: this.divSigned = false; this.mdh = 0; break; // DIV0U: D0 = D1 = 0, MDH = 0
            case 6: if (!this.divSigned) this.div1(r[i]); break; // DIV1: one unsigned step (the signed sequence is done by DIV0S)
            case 7: break; // DIV2: done by DIV0S
            case 8: r[i] = (r[i] << 24) >> 24; break;
            case 9: r[i] = r[i] & 0xff; break;
            case 10: r[i] = (r[i] << 16) >> 16; break;
            case 11: r[i] = r[i] & 0xffff; break;
            default: throw new FR30Error(`bad op ${op.toString(16)} at ${pc.toString(16)}`);
          }
          break;
        }
        switch (j) {
          case 3: break; // INTE
          case 6: case 7: break; // DIV3, DIV4S
          case 8: r[i] = ((this.rd16(pc + 2) << 16) | this.rd16(pc + 4)) >>> 0; len = 6; break; // the immediate is not word aligned
          case 9: r[15] = r[14] + 4; r[14] = this.rd32(r[15] - 4); break; // LEAVE
          case 10: break; // NOP
          default: throw new FR30Error(`bad op ${op.toString(16)} at ${pc.toString(16)}`);
        }
        break;
      }
      case 0x9b: r[i] = (j << 16) | this.rd16(pc + 2); len = 4; break;
      case 0xa0: r[i] = r[i] + j; break;
      case 0xa1: r[i] = r[i] + j - 16; break;
      case 0xa2: r[i] = r[i] + r[j]; break;
      case 0xa3: r[15] = r[15] + (((d8 << 24) >> 24) << 2); break;
      case 0xa4: r[i] = this.add(r[i], j); break;
      case 0xa5: r[i] = this.add(r[i], (j - 16) >>> 0); break;
      case 0xa6: r[i] = this.add(r[i], r[j]); break;
      case 0xa7: r[i] = this.add(r[i], r[j], this.c); break;
      case 0xa8: this.sub(r[i], j); break;
      case 0xa9: this.sub(r[i], (j - 16) >>> 0); break;
      case 0xaa: this.sub(r[i], r[j]); break;
      case 0xbf: { this.mdl = Math.imul((r[j] << 16) >> 16, (r[i] << 16) >> 16) >>> 0; this.nz(this.mdl); break; } // MULH
      case 0xbb: { this.mdl = Math.imul(r[j] & 0xffff, r[i] & 0xffff) >>> 0; this.nz(this.mdl); break; } // MULUH
      case 0xac: r[i] = this.sub(r[i], r[j]); break;
      case 0xad: r[i] = this.sub(r[i], r[j], this.c); break;
      case 0xae: r[i] = r[i] - r[j]; break;
      case 0xaf: case 0xab: { // MUL, MULU (32 x 32 -> MDH:MDL)
        const p = hi === 0xaf ? BigInt.asIntN(32, BigInt(r[j])) * BigInt.asIntN(32, BigInt(r[i])) : BigInt(r[j]) * BigInt(r[i]);
        this.mdl = Number(BigInt.asUintN(32, p));
        this.mdh = Number(BigInt.asUintN(32, p >> 32n));
        this.n = this.mdl >>> 31; this.z = this.mdl === 0 ? 1 : 0;
        this.v = hi === 0xaf ? (BigInt.asIntN(32, p) === p ? 0 : 1) : (this.mdh ? 1 : 0);
        break;
      }
      case 0xb0: case 0xb1: case 0xb2: case 0xb4: case 0xb5: case 0xb6: case 0xb8: case 0xb9: case 0xba: {
        const s = (hi & 3) === 2 ? r[j] & 31 : (op & 0x1f0) >> 4;
        const a = r[i];
        const kind = hi & 0xfc;
        let v;
        if (kind === 0xb0) { this.c = s ? (a >>> (s - 1)) & 1 : 0; v = s ? a >>> s : a; }
        else if (kind === 0xb4) { this.c = s ? (a >>> (32 - s)) & 1 : 0; v = s ? a << s : a; }
        else { this.c = s ? ((a | 0) >> (s - 1)) & 1 : 0; v = (a | 0) >> s; }
        r[i] = this.nz(v);
        break;
      }
      case 0xb3: this.setRs(j, r[i]); break;
      case 0xb7: r[i] = this.getRs(j); break;
      default:
        if (hi >= 0x20 && hi < 0x80) {
          const g = hi >> 4, s8 = (((op >> 4) & 0xff) << 24) >> 24;
          if (g === 2) r[i] = this.rd32(r[14] + (s8 << 2));
          else if (g === 3) this.wr32(r[14] + (s8 << 2), r[i]);
          else if (g === 4) r[i] = this.rd16(r[14] + (s8 << 1));
          else if (g === 5) this.wr16(r[14] + (s8 << 1), r[i]);
          else if (g === 6) r[i] = this.rd8(r[14] + s8);
          else this.wr8(r[14] + s8, r[i]);
          break;
        }
        if (hi >= 0xc0 && hi < 0xd0) { r[i] = (op >> 4) & 0xff; break; }
        if (hi >= 0xd0 && hi < 0xe0) {
          const d = (op & 0x7ff) << 1;
          const t = pc + 2 + (d >= 0x800 ? d - 0x1000 : d);
          if (hi >= 0xd8) { this.rp = pc + 4; this.pc = pc + 2; return this.delayedJump(t); }
          this.rp = pc + 2; this.pc = t; return;
        }
        if (hi >= 0xe0) {
          const d = d8 << 1;
          const t = pc + 2 + (d >= 0x100 ? d - 0x200 : d);
          const take = this.cond(hi & 15);
          if (hi >= 0xf0) { this.pc = pc + 2; return this.delayedJump(take ? t : pc + 4); }
          this.pc = take ? t : pc + 2; return;
        }
        throw new FR30Error(`bad op ${op.toString(16)} at ${pc.toString(16)}`);
    }
    this.lastLen = len;
    this.pc = pc + len;
  }

  delayedJump(target) {
    const slot = this.pc;
    this.exec();
    if (this.pc !== slot + this.lastLen) throw new FR30Error(`branch in a delay slot at ${slot.toString(16)}`);
    this.pc = target >>> 0;
  }

  /** One unsigned DIV1 step: MDH:MDL shifted left, MDH - divisor kept when it does not borrow (the soft float
   *  library also divides 64 by 32 bits by setting MDH after DIV0U). */
  div1(d) {
    this.mdh = ((this.mdh << 1) | (this.mdl >>> 31)) >>> 0;
    this.mdl = (this.mdl << 1) >>> 0;
    const t = (this.mdh - d) >>> 0;
    const borrow = this.mdh < d ? 1 : 0;
    this.c = borrow;
    this.z = t === 0 ? 1 : 0;
    if (!borrow) { this.mdh = t; this.mdl = (this.mdl | 1) >>> 0; }
  }

  divide(divisor, signed) {
    const a = this.mdl, b = divisor;
    if (b === 0) { this.mdl = 0; this.mdh = a; return; }
    if (signed) {
      const x = a | 0, y = b | 0;
      const q = Math.trunc(x / y);
      this.mdl = q >>> 0;
      this.mdh = (x - q * y) >>> 0;
    } else {
      this.mdl = Math.floor(a / b) >>> 0;
      this.mdh = (a % b) >>> 0;
    }
  }

  /** Calls the routine at addr with R4-R7 = args; runs until it returns. -> R4. */
  call(addr, args = [], { maxSteps = 5e6, sp = 0xfff000 } = {}) {
    const r = this.r;
    for (let k = 0; k < 4; k++) if (args[k] !== undefined) r[4 + k] = args[k] >>> 0;
    r[15] = sp;
    r[14] = sp;
    this.rp = RET_MAGIC;
    this.pc = addr >>> 0;
    const limit = this.steps + maxSteps;
    while (this.pc !== RET_MAGIC) {
      if (this.steps > limit) throw new FR30Error(`no return from ${addr.toString(16)} (pc ${this.pc.toString(16)})`);
      this.exec();
    }
    return r[4];
  }
}
