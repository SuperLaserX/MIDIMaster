// A small AVR core (the AT90USB1286 of a Teensy++ 2.0: 128 KB flash, 16-bit PC, 8 KB SRAM at 0100-20FF, RAMPZ for
// ELPM / SPM), written to run GliGli's Prophet-600 firmware hex (tools/sequential/p600g_board.mjs). The whole
// instruction set of that core (no DES / XCH / LAS / LAC / LAT, which it lacks); cycle counts from the AVR
// instruction set manual for a 16-bit PC. The board supplies the I/O space (0x20-0xFF), the interrupts and SPM.
//
//   const cpu = new AVR(board); cpu.loadFlash(image); cpu.reset(); cpu.run(untilCycle)
//   board: read(addr) -> byte | undefined (undefined: plain memory), write(addr, v) -> true when handled,
//          irq() -> vector number (1..) or 0, ack(vector), spm(cpu), nextEvent (cycle), event(cpu)

const I = 0x80, T = 0x40, H = 0x20, S = 0x10, V = 0x08, N = 0x04, Z = 0x02, C = 0x01;
const SREG = 0x5f, SPL = 0x5d, SPH = 0x5e, RAMPZ = 0x5b;

// instruction kinds
const K = {};
['ILL', 'NOP', 'MOVW', 'MULS', 'MULSU', 'FMUL', 'FMULS', 'FMULSU', 'CPC', 'SBC', 'ADD', 'CPSE', 'CP', 'SUB', 'ADC', 'AND', 'EOR', 'OR', 'MOV',
  'CPI', 'SBCI', 'SUBI', 'ORI', 'ANDI', 'LDDZ', 'LDDY', 'STDZ', 'STDY', 'LDS', 'LDZP', 'LDZM', 'LPM', 'LPMP', 'ELPM', 'ELPMP', 'LDYP', 'LDYM',
  'LDX', 'LDXP', 'LDXM', 'POP', 'STS', 'STZP', 'STZM', 'STYP', 'STYM', 'STX', 'STXP', 'STXM', 'PUSH', 'COM', 'NEG', 'SWAP', 'INC', 'ASR', 'LSR',
  'ROR', 'DEC', 'JMP', 'CALL', 'BSET', 'BCLR', 'RET', 'RETI', 'SLEEP', 'BREAK', 'WDR', 'LPM0', 'ELPM0', 'SPM', 'IJMP', 'EIJMP', 'ICALL', 'EICALL',
  'ADIW', 'SBIW', 'CBI', 'SBIC', 'SBI', 'SBIS', 'MUL', 'IN', 'OUT', 'RJMP', 'RCALL', 'LDI', 'BRBS', 'BRBC', 'BLD', 'BST', 'SBRC', 'SBRS']
  .forEach((n, i) => { K[n] = i; });
export const KINDS = K;

/** The kind of every 16-bit opcode. */
function decodeTable() {
  const t = new Uint8Array(65536);
  for (let op = 0; op < 65536; op++) t[op] = decode(op);
  return t;
}
function decode(op) {
  const hi4 = op >> 12;
  switch (hi4) {
    case 0x0:
      if (op === 0) return K.NOP;
      switch ((op >> 8) & 0x0f) {
        case 0x1: return K.MOVW;
        case 0x2: return K.MULS;
        case 0x3: return [K.MULSU, K.FMUL, K.FMULS, K.FMULSU][((op >> 6) & 2) | ((op >> 3) & 1)];
        default: break;
      }
      return [K.ILL, K.CPC, K.SBC, K.ADD][(op >> 10) & 3];
    case 0x1: return [K.CPSE, K.CP, K.SUB, K.ADC][(op >> 10) & 3];
    case 0x2: return [K.AND, K.EOR, K.OR, K.MOV][(op >> 10) & 3];
    case 0x3: return K.CPI;
    case 0x4: return K.SBCI;
    case 0x5: return K.SUBI;
    case 0x6: return K.ORI;
    case 0x7: return K.ANDI;
    case 0x8: case 0xa: return (op & 0x0200) ? ((op & 8) ? K.STDY : K.STDZ) : ((op & 8) ? K.LDDY : K.LDDZ);
    case 0x9: {
      const sub = (op >> 9) & 7; // bits 11-9
      const low = op & 0x0f;
      if (sub === 0) return [K.LDS, K.LDZP, K.LDZM, K.ILL, K.LPM, K.LPMP, K.ELPM, K.ELPMP, K.ILL, K.LDYP, K.LDYM, K.ILL, K.LDX, K.LDXP, K.LDXM, K.POP][low];
      if (sub === 1) return [K.STS, K.STZP, K.STZM, K.ILL, K.ILL, K.ILL, K.ILL, K.ILL, K.ILL, K.STYP, K.STYM, K.ILL, K.STX, K.STXP, K.STXM, K.PUSH][low];
      if (sub === 2) {
        if ((op & 0x0e) === 0x0c) return K.JMP;
        if ((op & 0x0e) === 0x0e) return K.CALL;
        if (low === 8) {
          if (op & 0x0100) {
            const x = (op >> 4) & 0x0f;
            return { 0: K.RET, 1: K.RETI, 8: K.SLEEP, 9: K.BREAK, 10: K.WDR, 12: K.LPM0, 13: K.ELPM0, 14: K.SPM }[x] ?? K.ILL;
          }
          return (op & 0x80) ? K.BCLR : K.BSET;
        }
        if (low === 9) {
          const x = op & 0x01f0;
          return { 0x000: K.IJMP, 0x010: K.EIJMP, 0x100: K.ICALL, 0x110: K.EICALL }[x] ?? K.ILL;
        }
        return [K.COM, K.NEG, K.SWAP, K.INC, K.ILL, K.ASR, K.LSR, K.ROR, K.ILL, K.ILL, K.DEC, K.ILL, K.ILL, K.ILL, K.ILL, K.ILL][low];
      }
      if (sub === 3) return (op & 0x0100) ? K.SBIW : K.ADIW;
      if (sub === 4) return (op & 0x0100) ? K.SBIC : K.CBI;
      if (sub === 5) return (op & 0x0100) ? K.SBIS : K.SBI;
      return K.MUL; // 1001 11rd
    }
    case 0xb: return (op & 0x0800) ? K.OUT : K.IN;
    case 0xc: return K.RJMP;
    case 0xd: return K.RCALL;
    case 0xe: return K.LDI;
    case 0xf: {
      const x = (op >> 9) & 7;
      if (x <= 1) return K.BRBS;
      if (x <= 3) return K.BRBC;
      if (op & 8) return K.ILL;
      return [K.BLD, K.BST, K.SBRC, K.SBRS][x - 4];
    }
    default: return K.ILL;
  }
}
const TABLE = decodeTable();
const twoWords = (op) => (op & 0xfe0f) === 0x9000 || (op & 0xfe0f) === 0x9200 || (op & 0xfe0c) === 0x940c;
export const isTwoWord = twoWords;

export class AVR {
  constructor(board, { flashSize = 0x20000, dataSize = 0x2100 } = {}) {
    this.board = board;
    this.flash = new Uint8Array(flashSize);
    this.dataSize = dataSize;
    this.data = new Uint8Array(dataSize);
    this.pc = 0; // word address
    this.cycles = 0;
    this.noIrq = 0; // instructions to run before an interrupt may be taken (after SEI / RETI)
    this.halted = false;
    this.trace = null; // (pc) => void
  }
  loadFlash(img, at = 0) { this.flash.set(img, at); }
  word(a) { return this.flash[2 * a] | (this.flash[2 * a + 1] << 8); }
  reset() { this.pc = 0; this.data.fill(0); this.data[SPL] = (this.dataSize - 1) & 0xff; this.data[SPH] = (this.dataSize - 1) >> 8; this.noIrq = 0; }

  // ------------------------------------------------------------------ data space
  rd(a) {
    if (a >= 0x20 && a < 0x100) { const v = this.board.read(a, this); if (v !== undefined) return v & 0xff; }
    return a < this.dataSize ? this.data[a] : 0;
  }
  wr(a, v) {
    v &= 0xff;
    if (a >= 0x20 && a < 0x100 && this.board.write(a, v, this)) return;
    if (a < this.dataSize) this.data[a] = v;
  }
  get sp() { return this.data[SPL] | (this.data[SPH] << 8); }
  set sp(v) { this.data[SPL] = v & 0xff; this.data[SPH] = (v >> 8) & 0xff; }
  push8(v) { const s = this.sp; this.data[s] = v & 0xff; this.sp = s - 1; }
  pop8() { const s = this.sp + 1; this.sp = s; return this.data[s]; }
  pushPC(pc) { this.push8(pc); this.push8(pc >> 8); }
  popPC() { const hi = this.pop8(); return (hi << 8) | this.pop8(); }
  get sreg() { return this.data[SREG]; }
  set sreg(v) { this.data[SREG] = v; }

  /** Take interrupt `vec` (vector number: the handler at word 2 * vec). */
  interrupt(vec) {
    this.pushPC(this.pc);
    this.data[SREG] &= ~I;
    this.pc = vec * 2;
    this.cycles += 5;
  }

  /** Run until `until` cycles (or halted). */
  run(until) {
    const b = this.board;
    const d = this.data;
    while (this.cycles < until && !this.halted) {
      if (this.cycles >= b.nextEvent) b.event(this);
      if (this.noIrq) this.noIrq--;
      else if ((d[SREG] & I) && b.irqPending) { const v = b.irq(this); if (v) { b.ack(v, this); this.interrupt(v); continue; } }
      this.step();
    }
  }

  step() {
    const d = this.data;
    const pc = this.pc;
    if (this.trace !== null) this.trace(pc);
    const op = this.flash[2 * pc] | (this.flash[2 * pc + 1] << 8);
    this.pc = (pc + 1) & 0xffff;
    let cyc = 1;
    const s0 = d[SREG];
    let s = s0;
    const Rd5 = (op >> 4) & 0x1f;
    const Rr5 = (op & 0x0f) | ((op >> 5) & 0x10);
    const Rd4 = 16 + ((op >> 4) & 0x0f);
    const K8 = (op & 0x0f) | ((op >> 4) & 0xf0);
    switch (TABLE[op]) {
      case 1: /* NOP */ break;
      case 2: /* MOVW */ { const dd = ((op >> 4) & 0x0f) * 2, rr = (op & 0x0f) * 2; d[dd] = d[rr]; d[dd + 1] = d[rr + 1]; break; }
      case 3: /* MULS */ { const a = (d[Rd4] << 24) >> 24, bb = (d[16 + (op & 0x0f)] << 24) >> 24; s = this.mulFlags(s, (a * bb) & 0xffff); cyc = 2; break; }
      case 4: /* MULSU */ { const a = (d[16 + ((op >> 4) & 7)] << 24) >> 24, bb = d[16 + (op & 7)]; s = this.mulFlags(s, (a * bb) & 0xffff); cyc = 2; break; }
      case 5: /* FMUL */ { const p = d[16 + ((op >> 4) & 7)] * d[16 + (op & 7)]; s = this.fmulFlags(s, p & 0xffff); cyc = 2; break; }
      case 6: /* FMULS */ { const p = ((d[16 + ((op >> 4) & 7)] << 24) >> 24) * ((d[16 + (op & 7)] << 24) >> 24); s = this.fmulFlags(s, p & 0xffff); cyc = 2; break; }
      case 7: /* FMULSU */ { const p = ((d[16 + ((op >> 4) & 7)] << 24) >> 24) * d[16 + (op & 7)]; s = this.fmulFlags(s, p & 0xffff); cyc = 2; break; }
      case 10: /* ADD */ { const a = d[Rd5], bb = d[Rr5], r = a + bb; d[Rd5] = r; s = addFlags(s, a, bb, r); break; }
      case 14: /* ADC */ { const a = d[Rd5], bb = d[Rr5], r = a + bb + (s & C); d[Rd5] = r; s = addFlags(s, a, bb, r); break; }
      case 13: /* SUB */ { const a = d[Rd5], bb = d[Rr5], r = a - bb; d[Rd5] = r; s = subFlags(s, a, bb, r, false); break; }
      case 9: /* SBC */ { const a = d[Rd5], bb = d[Rr5], r = a - bb - (s & C); d[Rd5] = r; s = subFlags(s, a, bb, r, true); break; }
      case 12: /* CP */ { const a = d[Rd5], bb = d[Rr5]; s = subFlags(s, a, bb, a - bb, false); break; }
      case 8: /* CPC */ { const a = d[Rd5], bb = d[Rr5]; s = subFlags(s, a, bb, a - bb - (s & C), true); break; }
      case 11: /* CPSE */ if (d[Rd5] === d[Rr5]) cyc += this.skip(); break;
      case 15: /* AND */ { const r = d[Rd5] & d[Rr5]; d[Rd5] = r; s = logicFlags(s, r); break; }
      case 16: /* EOR */ { const r = d[Rd5] ^ d[Rr5]; d[Rd5] = r; s = logicFlags(s, r); break; }
      case 17: /* OR */ { const r = d[Rd5] | d[Rr5]; d[Rd5] = r; s = logicFlags(s, r); break; }
      case 18: /* MOV */ d[Rd5] = d[Rr5]; break;
      case 19: /* CPI */ { const a = d[Rd4]; s = subFlags(s, a, K8, a - K8, false); break; }
      case 20: /* SBCI */ { const a = d[Rd4], r = a - K8 - (s & C); d[Rd4] = r; s = subFlags(s, a, K8, r, true); break; }
      case 21: /* SUBI */ { const a = d[Rd4], r = a - K8; d[Rd4] = r; s = subFlags(s, a, K8, r, false); break; }
      case 22: /* ORI */ { const r = d[Rd4] | K8; d[Rd4] = r; s = logicFlags(s, r); break; }
      case 23: /* ANDI */ { const r = d[Rd4] & K8; d[Rd4] = r; s = logicFlags(s, r); break; }
      case 24: /* LDDZ */ case 25: /* LDDY */ case 26: /* STDZ */ case 27: /* STDY */ {
        const q = (op & 7) | ((op >> 7) & 0x18) | ((op >> 8) & 0x20);
        const base = (op & 8) ? (d[28] | (d[29] << 8)) : (d[30] | (d[31] << 8));
        const a = (base + q) & 0xffff;
        if (op & 0x0200) this.wr(a, d[Rd5]); else d[Rd5] = this.rd(a);
        cyc = 2; break;
      }
      case 28: /* LDS */ { const a = this.word(this.pc); this.pc = (this.pc + 1) & 0xffff; d[Rd5] = this.rd(a); cyc = 2; break; }
      case 41: /* STS */ { const a = this.word(this.pc); this.pc = (this.pc + 1) & 0xffff; this.wr(a, d[Rd5]); cyc = 2; break; }
      case 29: /* LDZP */ { const a = d[30] | (d[31] << 8); const v = this.rd(a); this.setW(30, a + 1); d[Rd5] = v; cyc = 2; break; }
      case 30: /* LDZM */ { const a = ((d[30] | (d[31] << 8)) - 1) & 0xffff; this.setW(30, a); d[Rd5] = this.rd(a); cyc = 2; break; }
      case 35: /* LDYP */ { const a = d[28] | (d[29] << 8); const v = this.rd(a); this.setW(28, a + 1); d[Rd5] = v; cyc = 2; break; }
      case 36: /* LDYM */ { const a = ((d[28] | (d[29] << 8)) - 1) & 0xffff; this.setW(28, a); d[Rd5] = this.rd(a); cyc = 2; break; }
      case 37: /* LDX */ d[Rd5] = this.rd(d[26] | (d[27] << 8)); cyc = 2; break;
      case 38: /* LDXP */ { const a = d[26] | (d[27] << 8); const v = this.rd(a); this.setW(26, a + 1); d[Rd5] = v; cyc = 2; break; }
      case 39: /* LDXM */ { const a = ((d[26] | (d[27] << 8)) - 1) & 0xffff; this.setW(26, a); d[Rd5] = this.rd(a); cyc = 2; break; }
      case 42: /* STZP */ { const a = d[30] | (d[31] << 8); this.wr(a, d[Rd5]); this.setW(30, a + 1); cyc = 2; break; }
      case 43: /* STZM */ { const a = ((d[30] | (d[31] << 8)) - 1) & 0xffff; this.setW(30, a); this.wr(a, d[Rd5]); cyc = 2; break; }
      case 44: /* STYP */ { const a = d[28] | (d[29] << 8); this.wr(a, d[Rd5]); this.setW(28, a + 1); cyc = 2; break; }
      case 45: /* STYM */ { const a = ((d[28] | (d[29] << 8)) - 1) & 0xffff; this.setW(28, a); this.wr(a, d[Rd5]); cyc = 2; break; }
      case 46: /* STX */ this.wr(d[26] | (d[27] << 8), d[Rd5]); cyc = 2; break;
      case 47: /* STXP */ { const a = d[26] | (d[27] << 8); this.wr(a, d[Rd5]); this.setW(26, a + 1); cyc = 2; break; }
      case 48: /* STXM */ { const a = ((d[26] | (d[27] << 8)) - 1) & 0xffff; this.setW(26, a); this.wr(a, d[Rd5]); cyc = 2; break; }
      case 31: /* LPM */ d[Rd5] = this.flash[d[30] | (d[31] << 8)]; cyc = 3; break;
      case 32: /* LPMP */ { const a = d[30] | (d[31] << 8); d[Rd5] = this.flash[a]; this.setW(30, a + 1); cyc = 3; break; }
      case 67: /* LPM0 */ d[0] = this.flash[d[30] | (d[31] << 8)]; cyc = 3; break;
      case 33: /* ELPM */ d[Rd5] = this.flash[this.zx() % this.flash.length]; cyc = 3; break;
      case 34: /* ELPMP */ { const a = this.zx(); d[Rd5] = this.flash[a % this.flash.length]; const n = (a + 1) & 0xffffff; this.setW(30, n & 0xffff); d[RAMPZ] = n >> 16; cyc = 3; break; }
      case 68: /* ELPM0 */ d[0] = this.flash[this.zx() % this.flash.length]; cyc = 3; break;
      case 69: /* SPM */ this.board.spm(this); cyc = 4; break;
      case 40: /* POP */ d[Rd5] = this.pop8(); cyc = 2; break;
      case 49: /* PUSH */ this.push8(d[Rd5]); cyc = 2; break;
      case 50: /* COM */ { const r = (~d[Rd5]) & 0xff; d[Rd5] = r; s = (s & ~(V | N | Z | S | C)) | C | (r & 0x80 ? N | S : 0) | (r ? 0 : Z); break; }
      case 51: /* NEG */ { const a = d[Rd5], r = (0 - a) & 0xff; d[Rd5] = r; s = subFlags(s, 0, a, -a, false); break; }
      case 52: /* SWAP */ { const a = d[Rd5]; d[Rd5] = ((a << 4) | (a >> 4)) & 0xff; break; }
      case 53: /* INC */ { const r = (d[Rd5] + 1) & 0xff; d[Rd5] = r; s = incdecFlags(s, r, r === 0x80); break; }
      case 57: /* DEC */ { const r = (d[Rd5] - 1) & 0xff; d[Rd5] = r; s = incdecFlags(s, r, r === 0x7f); break; }
      case 54: /* ASR */ { const a = d[Rd5], r = (a >> 1) | (a & 0x80); d[Rd5] = r; s = shiftFlags(s, r, a & 1); break; }
      case 55: /* LSR */ { const a = d[Rd5], r = a >> 1; d[Rd5] = r; s = shiftFlags(s, r, a & 1); break; }
      case 56: /* ROR */ { const a = d[Rd5], r = (a >> 1) | ((s & C) << 7); d[Rd5] = r; s = shiftFlags(s, r, a & 1); break; }
      case 58: /* JMP */ { const k = ((op >> 3) & 0x3e) | (op & 1); this.pc = ((k << 16) | this.word(this.pc)) & 0xffff; cyc = 3; break; }
      case 59: /* CALL */ { const k = ((op >> 3) & 0x3e) | (op & 1); const to = ((k << 16) | this.word(this.pc)) & 0xffff; this.pushPC(this.pc + 1); this.pc = to; cyc = 4; break; }
      case 60: /* BSET */ s |= 1 << ((op >> 4) & 7); if (((op >> 4) & 7) === 7) this.noIrq = 1; break;
      case 61: /* BCLR */ s &= ~(1 << ((op >> 4) & 7)); break;
      case 62: /* RET */ this.pc = this.popPC(); cyc = 4; break;
      case 63: /* RETI */ this.pc = this.popPC(); s |= I; this.noIrq = 1; cyc = 4; break;
      case 64: /* SLEEP */ case 66: /* WDR */ break;
      case 65: /* BREAK */ this.halted = true; break;
      case 70: /* IJMP */ this.pc = d[30] | (d[31] << 8); cyc = 2; break;
      case 71: /* EIJMP */ this.pc = d[30] | (d[31] << 8); cyc = 2; break;
      case 72: /* ICALL */ case 73: /* EICALL */ this.pushPC(this.pc); this.pc = d[30] | (d[31] << 8); cyc = 3; break;
      case 74: /* ADIW */ case 75: /* SBIW */ {
        const rr = 24 + ((op >> 3) & 6), k = (op & 0x0f) | ((op >> 2) & 0x30);
        const a = d[rr] | (d[rr + 1] << 8);
        const sub = (op & 0x0100) !== 0;
        const r = (sub ? a - k : a + k) & 0xffff;
        d[rr] = r; d[rr + 1] = r >> 8;
        const ah7 = (a >> 15) & 1, r15 = (r >> 15) & 1;
        const v = sub ? (ah7 & (r15 ^ 1)) : ((ah7 ^ 1) & r15);
        const c = sub ? (r15 & (ah7 ^ 1)) : ((r15 ^ 1) & ah7);
        s = (s & ~(V | N | Z | S | C)) | (v ? V : 0) | (r15 ? N : 0) | (r ? 0 : Z) | ((r15 ^ v) ? S : 0) | (c ? C : 0);
        cyc = 2; break;
      }
      case 76: /* CBI */ case 78: /* SBI */ { const a = 0x20 + ((op >> 3) & 0x1f), bit = 1 << (op & 7); const v = this.rd(a); this.wr(a, (op & 0x0200) ? v | bit : v & ~bit); cyc = 2; break; }
      case 77: /* SBIC */ case 79: /* SBIS */ { const a = 0x20 + ((op >> 3) & 0x1f), set = (this.rd(a) >> (op & 7)) & 1; if (set === ((op >> 9) & 1)) cyc += this.skip(); break; }
      case 80: /* MUL */ { const p = d[Rd5] * d[Rr5]; s = this.mulFlags(s, p & 0xffff); cyc = 2; break; }
      case 81: /* IN */ { const a = 0x20 + ((op & 0x0f) | ((op >> 5) & 0x30)); d[Rd5] = this.rd(a); break; }
      case 82: /* OUT */ { const a = 0x20 + ((op & 0x0f) | ((op >> 5) & 0x30)); this.wr(a, d[Rd5]); if (a === SREG) s = d[SREG]; break; }
      case 83: /* RJMP */ { const k = ((op & 0x0fff) << 20) >> 20; this.pc = (this.pc + k) & 0xffff; cyc = 2; break; }
      case 84: /* RCALL */ { const k = ((op & 0x0fff) << 20) >> 20; this.pushPC(this.pc); this.pc = (this.pc + k) & 0xffff; cyc = 3; break; }
      case 85: /* LDI */ d[Rd4] = K8; break;
      case 86: /* BRBS */ case 87: /* BRBC */ {
        const set = (s >> (op & 7)) & 1;
        if (set === (TABLE[op] === 86 ? 1 : 0)) { const k = (((op >> 3) & 0x7f) << 25) >> 25; this.pc = (this.pc + k) & 0xffff; cyc = 2; }
        break;
      }
      case 88: /* BLD */ { const bit = 1 << (op & 7); d[Rd5] = (s & T) ? d[Rd5] | bit : d[Rd5] & ~bit; break; }
      case 89: /* BST */ s = ((d[Rd5] >> (op & 7)) & 1) ? s | T : s & ~T; break;
      case 90: /* SBRC */ case 91: /* SBRS */ { const set = (d[Rd5] >> (op & 7)) & 1; if (set === ((op >> 9) & 1)) cyc += this.skip(); break; }
      default: throw new Error(`AVR: illegal opcode ${op.toString(16).padStart(4, '0')} at ${(pc * 2).toString(16)}`);
    }
    // SREG may have been written through the data space (OUT / STS / ST): only a changed flag set replaces it
    if (s !== s0) d[SREG] = s;
    this.cycles += cyc;
  }
  zx() { return (this.data[RAMPZ] << 16) | this.data[30] | (this.data[31] << 8); }
  setW(r, v) { this.data[r] = v & 0xff; this.data[r + 1] = (v >> 8) & 0xff; }
  skip() { const op = this.word(this.pc); const n = twoWords(op) ? 2 : 1; this.pc = (this.pc + n) & 0xffff; return n; }
  mulFlags(s, p) { this.data[0] = p & 0xff; this.data[1] = p >> 8; return (s & ~(Z | C)) | (p ? 0 : Z) | ((p >> 15) & 1 ? C : 0); }
  fmulFlags(s, p) { const r = (p << 1) & 0xffff; this.data[0] = r & 0xff; this.data[1] = r >> 8; return (s & ~(Z | C)) | (r ? 0 : Z) | ((p >> 15) & 1 ? C : 0); }
}

function addFlags(s, a, b, r) {
  const r8 = r & 0xff;
  const c = r > 0xff;
  const h = ((a & 0x0f) + (b & 0x0f) + (r - a - b)) > 0x0f; // r - a - b = the carry in
  const v = (~(a ^ b) & (a ^ r8) & 0x80) !== 0;
  const n = (r8 & 0x80) !== 0;
  return (s & 0xc0) | (h ? H : 0) | ((n !== v) ? S : 0) | (v ? V : 0) | (n ? N : 0) | (r8 ? 0 : Z) | (c ? C : 0);
}
function subFlags(s, a, b, r, keepZ) {
  const r8 = r & 0xff;
  const cin = (a - b) - r; // the borrow in
  const c = (b + cin) > a;
  const h = ((b & 0x0f) + cin) > (a & 0x0f);
  const v = ((a ^ b) & (a ^ r8) & 0x80) !== 0;
  const n = (r8 & 0x80) !== 0;
  const z = keepZ ? (r8 === 0 && (s & Z) !== 0) : r8 === 0;
  return (s & 0xc0) | (h ? H : 0) | ((n !== v) ? S : 0) | (v ? V : 0) | (n ? N : 0) | (z ? Z : 0) | (c ? C : 0);
}
function logicFlags(s, r) {
  const n = (r & 0x80) !== 0;
  return (s & ~(V | N | Z | S)) | (n ? N | S : 0) | (r ? 0 : Z);
}
function incdecFlags(s, r, v) {
  const n = (r & 0x80) !== 0;
  return (s & ~(V | N | Z | S)) | (v ? V : 0) | (n ? N : 0) | ((n !== v) ? S : 0) | (r ? 0 : Z);
}
function shiftFlags(s, r, c) {
  const n = (r & 0x80) !== 0;
  const v = n !== !!c;
  return (s & ~(V | N | Z | S | C)) | (c ? C : 0) | (n ? N : 0) | (v ? V : 0) | ((n !== v) ? S : 0) | (r ? 0 : Z);
}

/** An Intel HEX file as {image, used: [[from, to]]} (types 00, 01, 02, 04). */
export function parseHex(text, size = 0x20000) {
  const image = new Uint8Array(size).fill(0xff);
  const used = [];
  let base = 0;
  for (const line of text.split(/\r?\n/)) {
    if (!line.startsWith(':')) continue;
    const b = Buffer.from(line.slice(1), 'hex');
    const n = b[0], addr = (b[1] << 8) | b[2], type = b[3];
    let sum = 0;
    for (const x of b) sum = (sum + x) & 0xff;
    if (sum) throw new Error(`HEX checksum: ${line}`);
    if (type === 0) {
      const at = base + addr;
      image.set(b.subarray(4, 4 + n), at);
      const last = used[used.length - 1];
      if (last && last[1] === at) last[1] = at + n; else used.push([at, at + n]);
    } else if (type === 1) break;
    else if (type === 2) base = ((b[4] << 8) | b[5]) << 4;
    else if (type === 4) base = ((b[4] << 8) | b[5]) << 16;
  }
  return { image, used };
}
