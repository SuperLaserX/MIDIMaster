// Zilog Z8000 disassembler for the non-segmented CPUs (Z8002 / Z8004), written from the Zilog "Z8000 CPU Technical
// Manual" (January 1983: chapter 6, the instruction descriptions and their nonsegmented instruction formats, and
// appendix C, the op code map; re/sequential/prophet-t8/docs/z8000/). Used for the Prophet-T8's "Final" processor
// (a Z8002A; its ROM is the MSB / LSB 2732 pair interleaved, MSB first: tools/sequential/t8_final.mjs).
//
//   import { decode, format } from './z8000_dis.mjs';
//   const ins = decode((a) => word at a, pc); format(ins) -> 'LD R2,0xC5A0(R3)'
//   ins: { pc, len, mn, op (base name), sz ('b' | 'w' | 'l' | 'q'), ops: [operands], flow, target, next }
//   operand: { t: 'R', r, sz } register (RHn / RLn for bytes, RRn longs, RQn quads) | { t: 'IM', v } immediate |
//            { t: 'IR', r } @Rn | { t: 'DA', a } direct address | { t: 'X', a, r } a(Rn) | { t: 'BA', r, d } Rn(#d) |
//            { t: 'BX', r, x } Rn(Rx) | { t: 'RA', a } a relative address resolved | { t: 'CC', cc } |
//            { t: 'CTL', c } a control register | { t: 'FLG', f } flag bits (C Z S P/V in bits 3-0) |
//            { t: 'PORT', p } an I/O port | { t: 'N', v } a count (shifts, INC / DEC, LDM, bit numbers)
//   flow: 'jump' | 'cjump' | 'call' | 'ret' | 'cret' | 'iret' | 'stop' | 'ijump' (a computed jump) | undefined
//
// CLI: node tools/sequential/z8000_dis.mjs IMAGE [--from A --to B] [--follow A,B,...] [--psa A] [--base B]
//   --follow: recursive descent from the given entries (and, with --psa, the reset / trap / interrupt PCs of the
//   program status area), printing every reached instruction in address order with labels for branch targets.
//   Addresses are hex. IMAGE is a flat big-endian image of the program space (base 0 unless --base).

export const CC = ['F', 'LT', 'LE', 'ULE', 'OV', 'MI', 'Z', 'C', '', 'GE', 'GT', 'UGT', 'NOV', 'PL', 'NZ', 'NC'];
export const CTL = ['?0', '?1', 'FCW', 'REFRESH', 'PSAPSEG', 'PSAP', 'NSPSEG', 'NSP'];
const s16 = (v) => (v & 0x8000 ? v - 0x10000 : v);
const s8 = (v) => (v & 0x80 ? v - 0x100 : v);
const SZ_SUFFIX = { b: 'B', w: '', l: 'L', q: 'L' };

/** Decode one instruction at pc. rd(a) returns the 16-bit big-endian word at the even address a. */
export function decode(rd, pc) {
  let p = pc;
  const next = () => { const v = rd(p & 0xffff); p += 2; return v; };
  const w0 = next();
  const hi = w0 >> 8, lo = w0 & 0xff, n1 = (w0 >> 4) & 15, n0 = w0 & 15;
  const mode = hi >> 6, op = hi & 0x3f;
  const R = (r, sz = 'w') => ({ t: 'R', r, sz });
  const imm = (sz) => {
    if (sz === 'b') return { t: 'IM', v: next() & 0xff, sz };
    if (sz === 'w') return { t: 'IM', v: next(), sz };
    const h = next(), l = next();
    return { t: 'IM', v: ((h << 16) | l) >>> 0, sz: 'l' };
  };
  // the memory / register operand of the addressing mode bits 15-14 (00 = IR or IM, 01 = DA or X, 10 = R)
  const memOp = (r, sz, immIfZero = false) => {
    if (mode === 0) return r ? { t: 'IR', r } : immIfZero ? imm(sz) : { t: 'BAD' };
    if (mode === 1) { const a = next(); return r ? { t: 'X', a, r } : { t: 'DA', a }; }
    return R(r, sz);
  };
  let ins;
  const mk = (mn, opName, sz, ops, extra = {}) => { ins = { mn, op: opName, sz, ops, ...extra }; };
  const bad = () => mk('.word', 'BAD', 'w', [{ t: 'IM', v: w0 }], { flow: 'stop' });

  if (mode < 3) {
    const sz = op & 1 ? 'w' : 'b';
    switch (op) {
      // two-operand arithmetic and loads: dst = register (bits 3-0), src by the mode (bits 7-4)
      case 0x00: case 0x01: case 0x02: case 0x03: case 0x04: case 0x05: case 0x06: case 0x07:
      case 0x08: case 0x09: case 0x0a: case 0x0b: case 0x20: case 0x21: {
        const base = { 0x00: 'ADD', 0x02: 'SUB', 0x04: 'OR', 0x06: 'AND', 0x08: 'XOR', 0x0a: 'CP', 0x20: 'LD' }[op & 0x3e];
        mk(base + SZ_SUFFIX[sz], base, sz, [R(n0, sz), memOp(n1, sz, true)]);
        break;
      }
      case 0x10: case 0x12: case 0x14: case 0x16: {
        const base = { 0x10: 'CP', 0x12: 'SUB', 0x14: 'LD', 0x16: 'ADD' }[op];
        mk(base + 'L', base, 'l', [R(n0, 'l'), memOp(n1, 'l', true)]);
        break;
      }
      case 0x18: case 0x19: case 0x1a: case 0x1b: {
        const base = op < 0x1a ? 'MULT' : 'DIV', long = !(op & 1);
        mk(base + (long ? 'L' : ''), base, long ? 'l' : 'w', [R(n0, long ? 'q' : 'l'), memOp(n1, long ? 'l' : 'w', true)]);
        break;
      }
      case 0x0c: case 0x0d: { // appendix C table 1
        if (mode === 2) {
          switch (n0) {
            case 0: mk('COM' + SZ_SUFFIX[sz], 'COM', sz, [R(n1, sz)]); break;
            case 1: if (sz === 'b') mk('LDCTLB', 'LDCTLB', 'b', [R(n1, 'b'), { t: 'CTL', c: 'FLAGS' }]); else mk('SETFLG', 'SETFLG', 'w', [{ t: 'FLG', f: n1 }]); break;
            case 2: mk('NEG' + SZ_SUFFIX[sz], 'NEG', sz, [R(n1, sz)]); break;
            case 3: if (sz === 'w') mk('RESFLG', 'RESFLG', 'w', [{ t: 'FLG', f: n1 }]); else bad(); break;
            case 4: mk('TEST' + SZ_SUFFIX[sz], 'TEST', sz, [R(n1, sz)]); break;
            case 5: if (sz === 'w') mk('COMFLG', 'COMFLG', 'w', [{ t: 'FLG', f: n1 }]); else bad(); break;
            case 6: mk('TSET' + SZ_SUFFIX[sz], 'TSET', sz, [R(n1, sz)]); break;
            case 7: if (sz === 'w' && n1 === 0) mk('NOP', 'NOP', 'w', []); else bad(); break;
            case 8: mk('CLR' + SZ_SUFFIX[sz], 'CLR', sz, [R(n1, sz)]); break;
            case 9: if (sz === 'b') mk('LDCTLB', 'LDCTLB', 'b', [{ t: 'CTL', c: 'FLAGS' }, R(n1, 'b')]); else bad(); break;
            default: bad();
          }
          break;
        }
        if (mode === 0 && n1 === 0) { bad(); break; }
        const dst = memOp(n1, sz);
        switch (n0) {
          case 0: mk('COM' + SZ_SUFFIX[sz], 'COM', sz, [dst]); break;
          case 1: mk('CP' + SZ_SUFFIX[sz], 'CP', sz, [dst, imm(sz)]); break;
          case 2: mk('NEG' + SZ_SUFFIX[sz], 'NEG', sz, [dst]); break;
          case 4: mk('TEST' + SZ_SUFFIX[sz], 'TEST', sz, [dst]); break;
          case 5: mk('LD' + SZ_SUFFIX[sz], 'LD', sz, [dst, imm(sz)]); break;
          case 6: mk('TSET' + SZ_SUFFIX[sz], 'TSET', sz, [dst]); break;
          case 8: mk('CLR' + SZ_SUFFIX[sz], 'CLR', sz, [dst]); break;
          case 9: if (sz === 'w' && mode === 0) mk('PUSH', 'PUSH', 'w', [{ t: 'IR', r: n1 }, imm('w')]); else bad(); break;
          default: bad();
        }
        break;
      }
      case 0x0e: case 0x0f: { // extended (EPU) instructions: trap without an EPU
        const w1 = next();
        mk('EXT', 'EXT', 'w', [{ t: 'IM', v: w0 }, { t: 'IM', v: w1 }]);
        break;
      }
      case 0x11: case 0x13: { // PUSHL / PUSH @Rd, src: the stack register in bits 7-4
        const long = op === 0x11, s = long ? 'l' : 'w';
        if (n1 === 0) { bad(); break; }
        mk(long ? 'PUSHL' : 'PUSH', 'PUSH', s, [{ t: 'IR', r: n1 }, mode === 0 ? (n0 ? { t: 'IR', r: n0 } : { t: 'BAD' }) : mode === 1 ? memOp(n0, s) : R(n0, s)]);
        break;
      }
      case 0x15: case 0x17: { // POPL / POP dst, @Rs: the stack register in bits 7-4
        const long = op === 0x15, s = long ? 'l' : 'w';
        if (n1 === 0) { bad(); break; }
        mk(long ? 'POPL' : 'POP', 'POP', s, [mode === 0 ? (n0 ? { t: 'IR', r: n0 } : { t: 'BAD' }) : mode === 1 ? memOp(n0, s) : R(n0, s), { t: 'IR', r: n1 }]);
        break;
      }
      case 0x1c: { // table 2: TESTL, LDM
        if (mode === 2) { if (n0 === 8) mk('TESTL', 'TEST', 'l', [R(n1, 'l')]); else bad(); break; }
        if (n0 === 8) { mk('TESTL', 'TEST', 'l', [memOp(n1, 'l')]); break; }
        if (n0 === 1 || n0 === 9) {
          const w1 = next(), reg = (w1 >> 8) & 15, cnt = (w1 & 15) + 1;
          if (mode === 0 && n1 === 0) { bad(); break; }
          const mem = memOp(n1, 'w');
          if (n0 === 1) mk('LDM', 'LDM', 'w', [R(reg), mem, { t: 'N', v: cnt }]);
          else mk('LDM', 'LDM', 'w', [mem, R(reg), { t: 'N', v: cnt }]);
          break;
        }
        bad();
        break;
      }
      case 0x1d: // LDL @Rd / addr(Rd), RRs
        if (mode === 2 || (mode === 0 && n1 === 0)) { bad(); break; }
        mk('LDL', 'LD', 'l', [memOp(n1, 'l'), R(n0, 'l')]);
        break;
      case 0x1e: // JP cc, @Rd / addr(Rd); RET cc
        if (mode === 2) { if (n1 === 0) mk('RET', 'RET', 'w', [{ t: 'CC', cc: n0 }]); else bad(); break; }
        if (mode === 0 && n1 === 0) { bad(); break; }
        mk('JP', 'JP', 'w', [{ t: 'CC', cc: n0 }, memOp(n1, 'w')]);
        break;
      case 0x1f: // CALL @Rd / addr(Rd)
        if (mode === 2 || n0 !== 0 || (mode === 0 && n1 === 0)) { bad(); break; }
        mk('CALL', 'CALL', 'w', [memOp(n1, 'w')]);
        break;
      case 0x22: case 0x23: case 0x24: case 0x25: case 0x26: case 0x27: { // RES / SET / BIT, static and dynamic
        const base = ['RES', 'SET', 'BIT'][(op - 0x22) >> 1];
        if (mode === 0 && n1 === 0) { // dynamic: the bit number in Rs (bits 3-0), the register in the second word
          const w1 = next();
          mk(base + SZ_SUFFIX[sz], base, sz, [R((w1 >> 8) & 15, sz), R(n0, 'w')]);
          break;
        }
        mk(base + SZ_SUFFIX[sz], base, sz, [memOp(n1, sz), { t: 'N', v: n0 }]);
        break;
      }
      case 0x28: case 0x29: case 0x2a: case 0x2b: { // INC / DEC dst, #n (n - 1 in bits 3-0)
        if (mode === 0 && n1 === 0) { bad(); break; }
        const base = op < 0x2a ? 'INC' : 'DEC';
        mk(base + SZ_SUFFIX[sz], base, sz, [memOp(n1, sz), { t: 'N', v: n0 + 1 }]);
        break;
      }
      case 0x2c: case 0x2d: // EX Rd, src
        if (mode === 0 && n1 === 0) { bad(); break; }
        mk('EX' + SZ_SUFFIX[sz], 'EX', sz, [R(n0, sz), memOp(n1, sz)]);
        break;
      case 0x2e: case 0x2f: // LD @Rd / addr(Rd), Rs; TCC cc, Rd
        if (mode === 2) { mk('TCC' + SZ_SUFFIX[sz], 'TCC', sz, [{ t: 'CC', cc: n0 }, R(n1, sz)]); break; }
        if (mode === 0 && n1 === 0) { bad(); break; }
        mk('LD' + SZ_SUFFIX[sz], 'LD', sz, [memOp(n1, sz), R(n0, sz)]);
        break;
      case 0x30: case 0x31: // LD Rd, Rs(#d) / LDR Rd, rel; LD Rd, Rs(Rx); DAB; EXTS
        if (mode === 0) {
          const d = s16(next());
          if (n1) mk('LD' + SZ_SUFFIX[sz], 'LD', sz, [R(n0, sz), { t: 'BA', r: n1, d }]);
          else mk('LDR' + SZ_SUFFIX[sz], 'LD', sz, [R(n0, sz), { t: 'RA', a: (p + d) & 0xffff }]);
        } else if (mode === 1) {
          if (n1 === 0) { bad(); break; }
          const w1 = next();
          mk('LD' + SZ_SUFFIX[sz], 'LD', sz, [R(n0, sz), { t: 'BX', r: n1, x: (w1 >> 8) & 15 }]);
        } else if (op === 0x30) {
          if (n0) bad(); else mk('DAB', 'DAB', 'b', [R(n1, 'b')]);
        } else if (n0 === 0) mk('EXTSB', 'EXTS', 'b', [R(n1, 'w')]);
        else if (n0 === 0xa) mk('EXTS', 'EXTS', 'w', [R(n1, 'l')]);
        else if (n0 === 7) mk('EXTSL', 'EXTS', 'l', [R(n1, 'q')]);
        else bad();
        break;
      case 0x32: case 0x33: // LD Rd(#d), Rs / LDR rel, Rs; LD Rd(Rx), Rs; shifts and rotates (table 4)
        if (mode === 0) {
          const d = s16(next());
          if (n1) mk('LD' + SZ_SUFFIX[sz], 'LD', sz, [{ t: 'BA', r: n1, d }, R(n0, sz)]);
          else mk('LDR' + SZ_SUFFIX[sz], 'LD', sz, [{ t: 'RA', a: (p + d) & 0xffff }, R(n0, sz)]);
        } else if (mode === 1) {
          if (n1 === 0) { bad(); break; }
          const w1 = next();
          mk('LD' + SZ_SUFFIX[sz], 'LD', sz, [{ t: 'BX', r: n1, x: (w1 >> 8) & 15 }, R(n0, sz)]);
        } else shift(sz);
        break;
      case 0x34: // LDA Rd, Rs(#d) / LDAR Rd, rel; LDA Rd, Rs(Rx); ADCB
      case 0x35: // LDL RRd, Rs(#d) / LDRL; LDL RRd, Rs(Rx); ADC
        if (mode === 2) { mk('ADC' + SZ_SUFFIX[sz], 'ADC', sz, [R(n0, sz), R(n1, sz)]); break; }
        {
          const long = op === 0x35, dst = R(n0, long ? 'l' : 'w');
          const base = long ? 'LD' : 'LDA', mn = long ? 'LDL' : 'LDA';
          if (mode === 0) {
            const d = s16(next());
            if (n1) mk(mn, base, long ? 'l' : 'w', [dst, { t: 'BA', r: n1, d }]);
            else mk(long ? 'LDRL' : 'LDAR', base, long ? 'l' : 'w', [dst, { t: 'RA', a: (p + d) & 0xffff }]);
          } else {
            if (n1 === 0) { bad(); break; }
            const w1 = next();
            mk(mn, base, long ? 'l' : 'w', [dst, { t: 'BX', r: n1, x: (w1 >> 8) & 15 }]);
          }
        }
        break;
      case 0x36: // (reserved: 3600 is a breakpoint trap); LDA Rd, addr / addr(Rs); SBCB
        if (mode === 2) mk('SBCB', 'SBC', 'b', [R(n0, 'b'), R(n1, 'b')]);
        else if (mode === 1) mk('LDA', 'LDA', 'w', [R(n0), memOp(n1, 'w')]);
        else if (w0 === 0x3600) mk('BPT', 'BAD', 'w', [], { flow: 'stop' });
        else bad();
        break;
      case 0x37: // LDL Rd(#d), RRs / LDRL; LDL Rd(Rx), RRs; SBC
        if (mode === 2) { mk('SBC', 'SBC', 'w', [R(n0), R(n1)]); break; }
        if (mode === 0) {
          const d = s16(next());
          if (n1) mk('LDL', 'LD', 'l', [{ t: 'BA', r: n1, d }, R(n0, 'l')]);
          else mk('LDRL', 'LD', 'l', [{ t: 'RA', a: (p + d) & 0xffff }, R(n0, 'l')]);
        } else {
          if (n1 === 0) { bad(); break; }
          const w1 = next();
          mk('LDL', 'LD', 'l', [{ t: 'BX', r: n1, x: (w1 >> 8) & 15 }, R(n0, 'l')]);
        }
        break;
      case 0x38: // table 5: translate
        if (mode !== 2 || n0 & 1) { bad(); break; }
        {
          const w1 = next(), r = (w1 >> 8) & 15, rs = (w1 >> 4) & 15;
          const mn = ['TRIB', 'TRTIB', 'TRIRB', 'TRTIRB', 'TRDB', 'TRTDB', 'TRDRB', 'TRTDRB'][n0 >> 1];
          mk(mn, mn, 'b', [{ t: 'IR', r: n1 }, { t: 'IR', r: rs }, R(r)]);
        }
        break;
      case 0x39: // LDPS @Rs / addr(Rs)
        if (mode === 2 || n0 !== 0 || (mode === 0 && n1 === 0)) { bad(); break; }
        mk('LDPS', 'LDPS', 'w', [memOp(n1, 'w')], { flow: 'stop' });
        break;
      case 0x3a: case 0x3b:
        if (mode === 0) io(sz);
        else if (mode === 1) {
          if (op === 0x3a) { if (lo === 0) mk('HALT', 'HALT', 'w', []); else bad(); } // HALT waits for an interrupt, then goes on
          else if (w0 === 0x7b00) mk('IRET', 'IRET', 'w', [], { flow: 'iret' });
          else if (w0 === 0x7b08) mk('MSET', 'MSET', 'w', []);
          else if (w0 === 0x7b09) mk('MRES', 'MRES', 'w', []);
          else if (w0 === 0x7b0a) mk('MBIT', 'MBIT', 'w', []);
          else if (n0 === 0xd) mk('MREQ', 'MREQ', 'w', [R(n1)]);
          else bad();
        } else block(sz);
        break;
      case 0x3c: case 0x3d:
        if (mode === 0) { if (n1 === 0) { bad(); break; } mk('IN' + SZ_SUFFIX[sz], 'IN', sz, [R(n0, sz), { t: 'IR', r: n1, io: true }]); }
        else if (mode === 1) {
          if (op === 0x3c) {
            if (n1 !== 0 || (n0 & 8)) { bad(); break; }
            const which = [!(n0 & 2) && 'VI', !(n0 & 1) && 'NVI'].filter(Boolean).join(',');
            mk(n0 & 4 ? 'EI' : 'DI', n0 & 4 ? 'EI' : 'DI', 'w', [{ t: 'SYM', s: which || '-', bits: n0 & 3 }]);
          } else if (n0 & 8) mk('LDCTL', 'LDCTL', 'w', [{ t: 'CTL', c: CTL[n0 & 7] }, R(n1)]);
          else mk('LDCTL', 'LDCTL', 'w', [R(n1), { t: 'CTL', c: CTL[n0 & 7] }]);
        } else if (op === 0x3c) mk('RRDB', 'RRDB', 'b', [R(n1, 'b'), R(n0, 'b')]);
        else mk('LDK', 'LDK', 'w', [R(n1), { t: 'N', v: n0 }]);
        break;
      case 0x3e: case 0x3f:
        if (mode === 0) { if (n1 === 0) { bad(); break; } mk('OUT' + SZ_SUFFIX[sz], 'OUT', sz, [{ t: 'IR', r: n1, io: true }, R(n0, sz)]); }
        else if (mode === 1) { if (op === 0x3f) mk('SC', 'SC', 'w', [{ t: 'N', v: lo }]); else bad(); }
        else if (op === 0x3e) mk('RLDB', 'RLDB', 'b', [R(n1, 'b'), R(n0, 'b')]);
        else bad();
        break;
      default: bad();
    }
  } else if (hi < 0xd0) mk('LDB', 'LD', 'b', [R(hi & 15, 'b'), { t: 'IM', v: lo, sz: 'b' }]);
  else if (hi < 0xe0) { const d = w0 & 0xfff, disp = d & 0x800 ? d - 0x1000 : d; mk('CALR', 'CALL', 'w', [{ t: 'RA', a: (p - 2 * disp) & 0xffff }]); }
  else if (hi < 0xf0) mk('JR', 'JP', 'w', [{ t: 'CC', cc: hi & 15 }, { t: 'RA', a: (p + 2 * s8(lo)) & 0xffff }]);
  else { const word = lo & 0x80; mk(word ? 'DJNZ' : 'DBJNZ', 'DJNZ', word ? 'w' : 'b', [R(hi & 15, word ? 'w' : 'b'), { t: 'RA', a: (p - 2 * (lo & 0x7f)) & 0xffff }]); }

  // table 4: rotates (1 or 2 bits), static and dynamic shifts; byte shifts B2, word B3 (and long B3 x5 / x7 / xD / xF)
  function shift(sz0) {
    const rot = { 0: ['RL', 1], 2: ['RL', 2], 4: ['RR', 1], 6: ['RR', 2], 8: ['RLC', 1], 0xa: ['RLC', 2], 0xc: ['RRC', 1], 0xe: ['RRC', 2] }[n0];
    if (rot) { mk(rot[0] + SZ_SUFFIX[sz0], rot[0], sz0, [R(n1, sz0), { t: 'N', v: rot[1] }]); return; }
    let sz2 = sz0, kind;
    switch (n0) {
      case 1: kind = 'SL'; break; case 9: kind = 'SA'; break; case 3: kind = 'SDL'; break; case 0xb: kind = 'SDA'; break;
      case 5: kind = 'SL'; sz2 = 'l'; break; case 0xd: kind = 'SA'; sz2 = 'l'; break; case 7: kind = 'SDL'; sz2 = 'l'; break; case 0xf: kind = 'SDA'; sz2 = 'l'; break;
      default: bad(); return;
    }
    if (sz2 === 'l' && sz0 === 'b') { bad(); return; }
    const w1 = next();
    if (kind === 'SDL' || kind === 'SDA') { mk(kind + SZ_SUFFIX[sz2], kind, sz2, [R(n1, sz2), R((w1 >> 8) & 15)]); return; }
    const b = sz2 === 'b' ? s8(w1 & 0xff) : s16(w1);
    const left = b >= 0;
    const base = kind === 'SL' ? (left ? 'SLL' : 'SRL') : (left ? 'SLA' : 'SRA');
    mk(base + SZ_SUFFIX[sz2], base, sz2, [R(n1, sz2), { t: 'N', v: Math.abs(b) }]);
  }
  // table 3: I/O (3A byte, 3B word)
  function io(sz0) {
    const S = SZ_SUFFIX[sz0];
    switch (n0) {
      case 4: mk('IN' + S, 'IN', sz0, [R(n1, sz0), { t: 'PORT', p: next() }]); return;
      case 5: mk('SIN' + S, 'SIN', sz0, [R(n1, sz0), { t: 'PORT', p: next() }]); return;
      case 6: mk('OUT' + S, 'OUT', sz0, [{ t: 'PORT', p: next() }, R(n1, sz0)]); return;
      case 7: mk('SOUT' + S, 'SOUT', sz0, [{ t: 'PORT', p: next() }, R(n1, sz0)]); return;
      default: break;
    }
    const names = { 0: ['INI', 'INIR'], 1: ['SINI', 'SINIR'], 2: ['OUTI', 'OTIR'], 3: ['SOUTI', 'SOTIR'], 8: ['IND', 'INDR'], 9: ['SIND', 'SINDR'], 0xa: ['OUTD', 'OTDR'], 0xb: ['SOUTD', 'SOTDR'] }[n0];
    if (!names) { bad(); return; }
    const w1 = next(), r = (w1 >> 8) & 15, rd = (w1 >> 4) & 15, rep = (w1 & 15) === 0;
    const mn = names[rep ? 1 : 0] + S;
    mk(mn, names[rep ? 1 : 0], sz0, [{ t: 'IR', r: rd }, { t: 'IR', r: n1 }, R(r)]);
  }
  // table 5: block compare and load (BA byte, BB word)
  function block(sz0) {
    const S = SZ_SUFFIX[sz0];
    const w1 = next(), r = (w1 >> 8) & 15, rd = (w1 >> 4) & 15, c = w1 & 15;
    switch (n0) {
      case 1: case 9: { const base = (n0 === 1 ? 'LDI' : 'LDD') + (c === 0 ? 'R' : ''); mk(base + S, base, sz0, [{ t: 'IR', r: rd }, { t: 'IR', r: n1 }, R(r)]); return; }
      case 0: case 4: case 8: case 0xc: { const base = ['CPI', 'CPIR', 'CPD', 'CPDR'][n0 >> 2]; mk(base + S, base, sz0, [R(rd, sz0), { t: 'IR', r: n1 }, R(r), { t: 'CC', cc: c }]); return; }
      case 2: case 6: case 0xa: case 0xe: { const base = ['CPSI', 'CPSIR', 'CPSD', 'CPSDR'][n0 >> 2]; mk(base + S, base, sz0, [{ t: 'IR', r: rd }, { t: 'IR', r: n1 }, R(r), { t: 'CC', cc: c }]); return; }
      default: bad();
    }
  }

  ins.pc = pc;
  ins.len = p - pc;
  ins.next = p & 0xffff;
  // control flow
  if (!ins.flow) {
    const o = ins.ops;
    if (ins.op === 'JP') {
      const cc = o[0].cc, t = o[1];
      if (cc !== 0) {
        if (t.t === 'RA' || t.t === 'DA') { ins.target = t.a; ins.flow = cc === 8 ? 'jump' : 'cjump'; }
        else ins.flow = cc === 8 ? 'ijump' : 'cijump';
      }
    } else if (ins.op === 'CALL') {
      ins.flow = 'call';
      if (o[0].t === 'RA' || o[0].t === 'DA') ins.target = o[0].a;
    } else if (ins.op === 'RET') { if (o[0].cc !== 0) ins.flow = o[0].cc === 8 ? 'ret' : 'cret'; }
    else if (ins.op === 'DJNZ') { ins.flow = 'cjump'; ins.target = o[1].a; }
  }
  return ins;
}

const hex = (v, n = 4) => '0x' + (v >>> 0).toString(16).toUpperCase().padStart(n, '0');
export function regName(r, sz = 'w') {
  if (sz === 'b') return r < 8 ? `RH${r}` : `RL${r - 8}`;
  if (sz === 'l') return `RR${r}`;
  if (sz === 'q') return `RQ${r}`;
  return `R${r}`;
}
/** Format one instruction; names: Map(address -> label) for branch targets and data addresses. */
export function format(ins, names = new Map()) {
  const addr = (a) => names.get(a) ?? hex(a);
  const fmt = (o) => {
    switch (o.t) {
      case 'R': return regName(o.r, o.sz);
      case 'IM': return '#' + hex(o.v, o.sz === 'b' ? 2 : o.sz === 'l' ? 8 : 4);
      case 'N': return '#' + o.v;
      case 'IR': return '@R' + o.r;
      case 'DA': return addr(o.a);
      case 'X': return `${hex(o.a)}(R${o.r})`;
      case 'BA': return `R${o.r}(#${o.d < 0 ? '-' + hex(-o.d) : hex(o.d)})`;
      case 'BX': return `R${o.r}(R${o.x})`;
      case 'RA': return addr(o.a);
      case 'CC': return CC[o.cc];
      case 'CTL': return o.c;
      case 'FLG': return ['C', 'Z', 'S', 'P'].filter((_, i) => o.f & (8 >> i)).join(',') || '-';
      case 'PORT': return hex(o.p);
      case 'SYM': return o.s;
      default: return '?';
    }
  };
  const ops = ins.ops.map(fmt).filter((s) => s !== '');
  return ops.length ? `${ins.mn} ${ops.join(',')}` : ins.mn;
}

/** Recursive descent from entries: returns Map(pc -> ins) and the set of branch / call targets. */
export function follow(rd, entries, { inRange = () => true } = {}) {
  const seen = new Map(), targets = new Set(), calls = new Set(), todo = [...entries];
  entries.forEach((e) => targets.add(e));
  while (todo.length) {
    let pc = todo.pop();
    while (inRange(pc) && !seen.has(pc)) {
      const ins = decode(rd, pc);
      seen.set(pc, ins);
      if (ins.target != null && inRange(ins.target)) { targets.add(ins.target); if (ins.flow === 'call') calls.add(ins.target); todo.push(ins.target); }
      if (['jump', 'ret', 'iret', 'stop', 'ijump'].includes(ins.flow)) break;
      pc = ins.next;
    }
  }
  return { seen, targets, calls };
}

// ------------------------------------------------------------------ CLI
const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (isMain) {
  const { readFileSync } = await import('node:fs');
  const args = process.argv.slice(2);
  const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
  const img = readFileSync(args[0]);
  const base = parseInt(opt('--base') ?? '0', 16);
  const rd = (a) => { const o = a - base; return o >= 0 && o + 1 < img.length ? (img[o] << 8) | img[o + 1] : 0xffff; };
  const inRange = (a) => a >= base && a < base + img.length;
  const words = (s) => (s ? s.split(',').map((x) => parseInt(x, 16)) : []);
  if (opt('--follow') != null || opt('--psa') != null) {
    const entries = words(opt('--follow'));
    const psa = opt('--psa');
    if (psa != null) {
      const a = parseInt(psa, 16);
      for (let k = 4; k <= 0x18; k += 4) entries.push(rd(a + k + 2));
    }
    const { seen, targets, calls } = follow(rd, entries, { inRange });
    const names = new Map([...targets].map((t) => [t, (calls.has(t) ? 'S' : 'L') + t.toString(16).toUpperCase().padStart(4, '0')]));
    let last = -1;
    for (const pc of [...seen.keys()].sort((x, y) => x - y)) {
      const ins = seen.get(pc);
      if (last >= 0 && pc !== last) console.log('');
      if (names.has(pc)) console.log(`${names.get(pc)}:`);
      const ws = []; for (let k = 0; k < ins.len; k += 2) ws.push(rd(pc + k).toString(16).padStart(4, '0'));
      console.log(`  ${pc.toString(16).toUpperCase().padStart(4, '0')}  ${ws.join(' ').padEnd(20)} ${format(ins, names)}`);
      last = ins.next;
    }
  } else {
    let pc = parseInt(opt('--from') ?? args[1] ?? '0', 16);
    const end = parseInt(opt('--to') ?? args[2] ?? (base + img.length).toString(16), 16);
    while (pc < end) {
      const ins = decode(rd, pc);
      const ws = []; for (let k = 0; k < ins.len; k += 2) ws.push(rd(pc + k).toString(16).padStart(4, '0'));
      console.log(`  ${pc.toString(16).toUpperCase().padStart(4, '0')}  ${ws.join(' ').padEnd(20)} ${format(ins)}`);
      pc = ins.next || 0x10000;
      if (ins.next < pc - ins.len) break;
    }
  }
}
