// The H8S/2000 additions to the H8/300H core (tools/novation/h8/cpu.mjs) that the Korg MS2000 OS uses:
// STM / LDM, EXR (interrupt control mode 2: EXR saved and restored with the CCR and PC), bit
// instructions on @aa:16 / @aa:32, shifts and rotates by 2, TAS. Written from the H8S/2600 and H8S/2000
// programming manual; checked by booting the MS2000 OS 1.05 (tools/korg/ms2000_machine.mjs).
import { H8, H8Error } from '../novation/h8/cpu.mjs';

const SHIFT2 = { 0x4: [0, 0], 0x5: [1, 1], 0x7: [3, 2], 0xc: [8, 0], 0xd: [9, 1], 0xf: [0xb, 2] };

export class H8S extends H8 {
  constructor(bus) {
    super(bus);
    this.exr = 7;
  }
  reset() { super.reset(); this.exr = 7; }
  /** Exception in interrupt control mode 2: EXR (word) then CCR:PC go on the stack. */
  exception(n, level) {
    this.sp = this.sp - 2;
    this.w16(this.sp, this.exr << 8);
    this.push32(((this.ccr << 24) | this.pc) >>> 0);
    this.ccr |= 0x80;
    this.exr &= 0x7f;
    if (level !== undefined) this.exr = (this.exr & ~7) | level;
    this.pc = this.r32(n * 4) & 0xffffff;
    this.sleeping = false;
  }
  /** Request interrupt vector n at priority level (0-7); taken when above the EXR mask (NMI always). */
  interrupt(n, level = 0) {
    if (n !== 7 && level <= (this.exr & 7)) return false;
    this.exception(n, n === 7 ? 7 : level);
    return true;
  }
  step() {
    const pc0 = this.pc;
    const w0 = this.r16(pc0);
    const op = w0 >> 8, x = w0 & 0xff, hi = x >> 4, lo = x & 15;
    const take = (n) => { this.lastPc = pc0; this.pc = (pc0 + n) & 0xffffff; };
    switch (op) {
      case 0x01: {
        const w1 = this.r16(pc0 + 2);
        if ((x === 0x10 || x === 0x20 || x === 0x30) && (w1 >> 8) === 0x6d) { // STM / LDM
          take(4);
          const n = (x >> 4) + 1, r = w1 & 7;
          if (w1 & 0x80) for (let i = 0; i < n; i++) this.push32(this.r[r + i]);
          else for (let i = 0; i < n; i++) this.r[r - i] = this.pop32();
          return 6 + 2 * n;
        }
        if (x === 0x41) { // EXR
          const sub = w1 >> 8, y = w1 & 0xff;
          if (sub === 0x04) { take(4); this.exr |= y; return 2; }
          if (sub === 0x05) { take(4); this.exr ^= y; return 2; }
          if (sub === 0x06) { take(4); this.exr &= y; return 2; }
          if (sub === 0x07) { take(4); this.exr = y; return 2; }
          if (sub === 0x6d) { // LDC @ERs+,EXR / STC EXR,@-ERd
            take(4);
            const er = (y >> 4) & 7;
            if (y & 0x80) { const a = (this.getL(er) - 2) >>> 0; this.setL(er, a); this.w16(a, this.exr << 8); } else { const a = this.getL(er); this.setL(er, a + 2); this.exr = this.r16(a) >> 8; }
            return 6;
          }
          throw new H8Error(`0141${w1.toString(16)} at ${pc0.toString(16)}`);
        }
        if (x === 0xe0 && (w1 >> 8) === 0x7b && (w1 & 0x0f) === 0x0c) { // TAS @ERd
          take(4);
          const a = this.getL((w1 >> 4) & 7), v = this.r8(a);
          this.logic(v, 0);
          this.w8(a, v | 0x80);
          return 8;
        }
        break;
      }
      case 0x02: if (hi === 1) { take(2); this.setB(lo, this.exr); return 2; } break; // STC EXR,Rd
      case 0x03: if (hi === 1) { take(2); this.exr = this.getB(lo); return 2; } break; // LDC Rs,EXR
      case 0x10: case 0x11: case 0x12: case 0x13: {
        const s2 = SHIFT2[hi];
        if (s2) {
          take(2);
          const [sub, sz] = s2;
          this.set(lo, this.shift(op, sub, this.shift(op, sub, this.get(lo, sz), sz), sz), sz);
          return 2;
        }
        break;
      }
      case 0x56: { // RTE: CCR:PC, then EXR
        take(2);
        const v = this.pop32();
        this.ccr = v >>> 24;
        this.pc = v & 0xffffff;
        this.exr = this.r16(this.sp) >> 8;
        this.sp = this.sp + 2;
        return 10;
      }
      case 0x6a: {
        if ((hi & 7) === 1 || (hi & 7) === 3) { // bit instructions on @aa:16 / @aa:32
          let a, n;
          if ((hi & 7) === 1) { const aa = this.r16(pc0 + 2); a = aa & 0x8000 ? 0xff0000 | aa : aa; n = 4; } else { a = ((this.r16(pc0 + 2) << 16) | this.r16(pc0 + 4)) & 0xffffff; n = 6; }
          const w1 = this.r16(pc0 + n);
          take(n + 2);
          this.bitMem(a, w1 >> 8, w1 & 0xff, (x & 8) !== 0);
          return 8;
        }
        break;
      }
      default: break;
    }
    return super.step();
  }
}

export { H8Error };
