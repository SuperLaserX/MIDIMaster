// SHARC+ disassembler (ADSP-SC5xx / ADSP-215xx cores), written from Analog Devices' public documents:
//   - "SHARC+ Core Programming Reference" Rev 1.5 (82-100131-01): chapters 13-18 (instruction types, their encode
//     tables and the VISA forms), 27 (register codes); re/sequential/take5/docs/sharc/sc58x-2158x-prm.pdf;
//   - "SHARC Processor Programming Reference" (ADSP-2136x/2137x/214xx) Rev 2.4: chapter 10 (the opcode bit maps of
//     every ISA / VISA type, in text), chapter 12 (compute, short compute and shift-immediate opcodes), the
//     condition codes and the universal register codes; re/sequential/take5/docs/sharc/adsp-214xx-pgr.pdf.
// The SHARC+ manual's opcode figures are partly wrong (several are copies of another type's figure); where the two
// documents differ the bit positions were settled on the Take 5's own SHARC+ programs (frame accesses through I6 /
// I7, the call sequence's pushed return address one less than the next instruction's address, branch targets
// landing on decoded instruction starts: tools/sequential/take5_sharc.mjs check). The bits so settled: Type 5's
// destination is 29-23; Type 7's bit 39 (w) and bit 23 (l): 00 MODIFY, 10 (NW), 01 (SW), 11 the 7d B2W / W2B; 15b is
// UREG 29-23, DATA7 22-16; 000 00010 the shift-immediate without a memory move; 000 10101 the SHARC+ 19a (SW) / (NW)
// modify; 000 1101x the 14d; a b form (32-bit) has compute bits 22-19 = 0111, a d form 0110.
//
// Memory: ISA (traditional, 48-bit) instructions sit at normal-word addresses, 6 bytes each, little-endian
// (byte address = 0x240000 + 6 * (nw - 0x90000) inside L1 block 0; the same rule in every block). VISA instructions
// sit at short-word addresses (byte address = 2 * sw), as 16-bit little-endian parcels, the most significant parcel
// first; an instruction is 1, 2 or 3 parcels (16, 32 or 48 bits) and its length comes from its own bits.
//
//   import { decodeVisa, decodeIsa, format } from './sharc_dis.mjs';
//   const ins = decodeVisa((sw) => parcel at sw, sw);  -> { pc, len (parcels), type, text, flow, target, mem, imm }
//   ins.flow: 'jump' | 'call' | 'ret' | 'rti' | 'ijump' | 'icall' | 'do' | 'stop' | undefined (ins.cjump: a CJUMP);
//   ins.cond: the 5-bit condition (31 = always); ins.conditional: a conditional branch; ins.target: the direct /
//   PC-relative target (same space); ins.mem: [{ dir: 'r' | 'w', space: 'dm' | 'pm', addr? (absolute), i?, m?, off?,
//   pre?, reg, size (bytes), se?, value? }]; ins.imm: [{ reg, v }]; for sharc_emu.mjs also cmp (the 23-bit compute
//   field), sc (short compute), shf (shift immediate), move, swap, modify / modifyReg, conv, sreg, loop, stack, rframe,
//   db, la, el, ind.
//
// CLI: node tools/sequential/sharc_dis.mjs IMAGE BASEBYTE (visa|isa) FROM [COUNT]
//   IMAGE is a flat byte image whose first byte is at SHARC byte address BASEBYTE (hex); FROM is a short-word (VISA)
//   or normal-word (ISA) address (hex); prints COUNT (default 40) instructions.

import fs from 'node:fs';

export const COND = ['EQ', 'LT', 'LE', 'AC', 'AV', 'MV', 'MS', 'SV', 'SZ', 'FLAG0_IN', 'FLAG1_IN', 'FLAG2_IN',
  'FLAG3_IN', 'TF', 'BM', 'NOT LCE', 'NE', 'GE', 'GT', 'NOT AC', 'NOT AV', 'NOT MV', 'NOT MS', 'NOT SV', 'NOT SZ',
  'NOT FLAG0_IN', 'NOT FLAG1_IN', 'NOT FLAG2_IN', 'NOT FLAG3_IN', 'NOT TF', 'NBM', 'TRUE'];
export const TERM = COND.map((c, i) => (i === 15 ? 'LCE' : i === 31 ? 'FOREVER' : c));

const SYS = ['USTAT1', 'USTAT2', 'MODE1', 'MMASK', 'MODE2', 'FLAGS', 'ASTATX', 'ASTATY', 'STKYX', 'STKYY', 'IRPTL',
  'IMASK', 'IMASKP', 'MODE1STK', 'USTAT3', 'USTAT4'];
const MISC6 = ['FADDR', 'DADDR', 'UREG_62', 'PC', 'PCSTK', 'PCSTKP', 'LADDR', 'CURLCNTR', 'LCNTR', 'EMUCLK', 'EMUCLK2',
  'PX', 'PX1', 'PX2', 'TPERIOD', 'TCOUNT'];
/** Universal register name from its 7-bit code (SHARC+ Programming Reference table "UREG Syntax"). */
export function ureg(c) {
  const g = c >> 4, n = c & 15;
  return ['R' + n, 'I' + n, 'M' + n, 'L' + n, 'B' + n, 'S' + n, MISC6[n], SYS[n]][g];
}
export const sysreg = (n) => SYS[n];

const sx = (v, bits) => (v & (1 << (bits - 1)) ? v - (1 << bits) : v);
const hex = (v) => (v < 0 ? '-0x' + (-v).toString(16) : '0x' + v.toString(16));

// ---- compute field (23 bits) --------------------------------------------------------------------------------------

const ALU_FIX = {
  0x01: 'Rn = Rx + Ry', 0x02: 'Rn = Rx - Ry', 0x05: 'Rn = Rx + Ry + CI', 0x06: 'Rn = Rx - Ry + CI - 1',
  0x09: 'Rn = (Rx + Ry)/2', 0x0a: 'COMP(Rx, Ry)', 0x0b: 'COMPU(Rx, Ry)', 0x25: 'Rn = Rx + CI', 0x26: 'Rn = Rx + CI - 1',
  0x29: 'Rn = Rx + 1', 0x2a: 'Rn = Rx - 1', 0x22: 'Rn = -Rx', 0x30: 'Rn = ABS Rx', 0x21: 'Rn = PASS Rx',
  0x40: 'Rn = Rx AND Ry', 0x41: 'Rn = Rx OR Ry', 0x42: 'Rn = Rx XOR Ry', 0x43: 'Rn = NOT Rx',
  0x61: 'Rn = MIN(Rx, Ry)', 0x62: 'Rn = MAX(Rx, Ry)', 0x63: 'Rn = CLIP Rx BY Ry',
};
const ALU_FLT = {
  0x81: 'Fn = Fx + Fy', 0x82: 'Fn = Fx - Fy', 0x91: 'Fn = ABS (Fx + Fy)', 0x92: 'Fn = ABS (Fx - Fy)',
  0x89: 'Fn = (Fx + Fy)/2', 0x8a: 'COMP(Fx, Fy)', 0xa2: 'Fn = -Fx', 0xb0: 'Fn = ABS Fx', 0xa1: 'Fn = PASS Fx',
  0xa5: 'Fn = RND Fx', 0xbd: 'Fn = SCALB Fx BY Ry', 0xad: 'Rn = MANT Fx', 0xc1: 'Rn = LOGB Fx',
  0xd9: 'Rn = FIX Fx BY Ry', 0xc9: 'Rn = FIX Fx', 0xdd: 'Rn = TRUNC Fx BY Ry', 0xcd: 'Rn = TRUNC Fx',
  0xda: 'Fn = FLOAT Rx BY Ry', 0xca: 'Fn = FLOAT Rx', 0xc4: 'Fn = RECIPS Fx', 0xc5: 'Fn = RSQRTS Fx',
  0xe0: 'Fn = Fx COPYSIGN Fy', 0xe1: 'Fn = MIN(Fx, Fy)', 0xe2: 'Fn = MAX(Fx, Fy)', 0xe3: 'Fn = CLIP Fx BY Fy',
};
const SHIFT = {
  0x00: 'Rn = LSHIFT Rx BY Y', 0x20: 'Rn = Rn OR LSHIFT Rx BY Y', 0x04: 'Rn = ASHIFT Rx BY Y',
  0x24: 'Rn = Rn OR ASHIFT Rx BY Y', 0x08: 'Rn = ROT Rx BY Y', 0xc4: 'Rn = BCLR Rx BY Y', 0xc0: 'Rn = BSET Rx BY Y',
  0xc8: 'Rn = BTGL Rx BY Y', 0xcc: 'BTST Rx BY Y', 0x44: 'Rn = FDEP Rx BY F', 0x4c: 'Rn = FDEP Rx BY F (SE)',
  0x64: 'Rn = Rn OR FDEP Rx BY F', 0x6c: 'Rn = Rn OR FDEP Rx BY F (SE)', 0x40: 'Rn = FEXT Rx BY F',
  0x48: 'Rn = FEXT Rx BY F (SE)', 0x80: 'Rn = EXP Rx', 0x84: 'Rn = EXP Rx (EX)', 0x88: 'Rn = LEFTZ Rx',
  0x8c: 'Rn = LEFTO Rx', 0x90: 'Rn = FPACK Fx', 0x94: 'Fn = FUNPACK Rx', 0x74: 'BITDEP Rx BY F', 0x50: 'Rn = BITEXT Rx',
  0x58: 'Rn = BITEXT Rx (NU)', 0x7c: 'BFFWRP = Rn', 0x70: 'Rn = BFFWRP',
};
const MULTI = {
  0x04: ['Rm = R3-0 * R7-4 (SSFR)', 'Ra = R11-8 + R15-12'], 0x05: ['Rm = R3-0 * R7-4 (SSFR)', 'Ra = R11-8 - R15-12'],
  0x06: ['Rm = R3-0 * R7-4 (SSFR)', 'Ra = (R11-8 + R15-12)/2'],
  0x08: ['MRF = MRF + R3-0 * R7-4 (SSF)', 'Ra = R11-8 + R15-12'], 0x09: ['MRF = MRF + R3-0 * R7-4 (SSF)', 'Ra = R11-8 - R15-12'],
  0x0a: ['MRF = MRF + R3-0 * R7-4 (SSF)', 'Ra = (R11-8 + R15-12)/2'],
  0x0c: ['Rm = MRF + R3-0 * R7-4 (SSFR)', 'Ra = R11-8 + R15-12'], 0x0d: ['Rm = MRF + R3-0 * R7-4 (SSFR)', 'Ra = R11-8 - R15-12'],
  0x0e: ['Rm = MRF + R3-0 * R7-4 (SSFR)', 'Ra = (R11-8 + R15-12)/2'],
  0x10: ['MRF = MRF - R3-0 * R7-4 (SSF)', 'Ra = R11-8 + R15-12'], 0x11: ['MRF = MRF - R3-0 * R7-4 (SSF)', 'Ra = R11-8 - R15-12'],
  0x12: ['MRF = MRF - R3-0 * R7-4 (SSF)', 'Ra = (R11-8 + R15-12)/2'],
  0x14: ['Rm = MRF - R3-0 * R7-4 (SSFR)', 'Ra = R11-8 + R15-12'], 0x15: ['Rm = MRF - R3-0 * R7-4 (SSFR)', 'Ra = R11-8 - R15-12'],
  0x16: ['Rm = MRF - R3-0 * R7-4 (SSFR)', 'Ra = (R11-8 + R15-12)/2'],
  0x18: ['Fm = F3-0 * F7-4', 'Fa = F11-8 + F15-12'], 0x19: ['Fm = F3-0 * F7-4', 'Fa = F11-8 - F15-12'],
  0x1a: ['Fm = F3-0 * F7-4', 'Fa = FLOAT R11-8 BY R15-12'], 0x1b: ['Fm = F3-0 * F7-4', 'Ra = FIX F11-8 BY R15-12'],
  0x1c: ['Fm = F3-0 * F7-4', 'Fa = (F11-8 + F15-12)/2'], 0x1d: ['Fm = F3-0 * F7-4', 'Fa = ABS F11-8'],
  0x1e: ['Fm = F3-0 * F7-4', 'Fa = MAX (F11-8, F15-12)'], 0x1f: ['Fm = F3-0 * F7-4', 'Fa = MIN (F11-8, F15-12)'],
};
const MR = { 0: 'MR0F', 1: 'MR1F', 2: 'MR2F', 4: 'MR0B', 5: 'MR1B', 6: 'MR2B' };

function fill(t, { n, x, y, m, a, s, xm, ym, xa, ya }) {
  return t.replace(/Rn|Fn|Rx|Fx|Ry|Fy|Rm|Fm|Ra|Fa|Rs|Fs|R3-0|F3-0|R7-4|F7-4|R11-8|F11-8|R15-12|F15-12/g, (k) => {
    const p = k[0];
    switch (k.slice(1)) {
      case 'n': return p + n; case 'x': return p + x; case 'y': return p + y;
      case 'm': return p + m; case 'a': return p + a; case 's': return p + s;
      case '3-0': return p + xm; case '7-4': return p + (4 + ym); case '11-8': return p + (8 + xa); case '15-12': return p + (12 + ya);
      default: return k;
    }
  });
}

function mulMod(op) {
  const x = op & 0x10 ? 'S' : 'U', y = op & 0x20 ? 'S' : 'U', f = op & 8 ? 'F' : 'I', r = op & 1 ? 'R' : '';
  return ` (${x}${y}${f}${r})`;
}

/** Text of a 23-bit compute field ('' for none). */
export function compute(c) {
  if (c === 0) return '';
  const n = (c >> 8) & 15, x = (c >> 4) & 15, y = c & 15;
  if (!(c & 0x400000)) {
    const cu = (c >> 20) & 3, op = (c >> 12) & 0xff;
    if (cu === 0) {
      if ((op & 0xf0) === 0x70) return `R${n} = R${x} + R${y}, R${op & 15} = R${x} - R${y}`;
      if ((op & 0xf0) === 0xf0) return `F${n} = F${x} + F${y}, F${op & 15} = F${x} - F${y}`;
      const t = ALU_FIX[op] || ALU_FLT[op];
      return t ? fill(t, { n, x, y }) : `ALU?${hex(op)}(${n},${x},${y})`;
    }
    if (cu === 1) {
      if (op === 0x30) return `F${n} = F${x} * F${y}`;
      if (op === 0x14) return 'MRF = 0';
      if (op === 0x16) return 'MRB = 0';
      const hi = op >> 6;
      const acc = (op >> 1) & 3;
      if (hi === 1) return [`R${n} = R${x} * R${y}`, '?', `MRF = R${x} * R${y}`, `MRB = R${x} * R${y}`][acc] + mulMod(op);
      if (hi === 2 || hi === 3) {
        const s = hi === 2 ? '+' : '-';
        return [`R${n} = MRF ${s} R${x} * R${y}`, `R${n} = MRB ${s} R${x} * R${y}`, `MRF = MRF ${s} R${x} * R${y}`,
          `MRB = MRB ${s} R${x} * R${y}`][acc] + mulMod(op);
      }
      if ((op & 0xf0) === 0) {
        const mod = ` (${op & 1 ? 'S' : 'U'}${op & 8 ? 'F' : 'I'})`;
        return [`R${n} = SAT MRF`, `R${n} = SAT MRB`, 'MRF = SAT MRF', 'MRB = SAT MRB'][acc] + mod;
      }
      if ((op & 0xf8) === 0x18) {
        const mod = ` (${op & 1 ? 'S' : 'U'}F)`;
        return [`R${n} = RND MRF`, `R${n} = RND MRB`, 'MRF = RND MRF', 'MRB = RND MRB'][acc] + mod;
      }
      return `MUL?${hex(op)}(${n},${x},${y})`;
    }
    if (cu === 2) {
      const t = SHIFT[op];
      return t ? fill(t, { n, x, y }).replace(' BY Y', ` BY R${y}`).replace(' BY F', ` BY R${y}`) : `SHIFT?${hex(op)}(${n},${x},${y})`;
    }
    return `COMPUTE?${hex(c)}`;
  }
  // multifunction
  const mop = (c >> 16) & 0x3f;
  const m = (c >> 12) & 15, a = (c >> 8) & 15, xm = (c >> 6) & 3, ym = (c >> 4) & 3, xa = (c >> 2) & 3, ya = c & 3;
  if ((mop & 0x20)) {
    const s = mop & 15, fl = mop & 0x10;
    const P = fl ? 'F' : 'R';
    return `${P}${m} = ${P}${xm} * ${P}${4 + ym}${fl ? '' : ' (SSFR)'}, ${P}${a} = ${P}${8 + xa} + ${P}${12 + ya}, ${P}${s} = ${P}${8 + xa} - ${P}${12 + ya}`;
  }
  if ((mop & 0x3e) === 0) {
    const d = c & 0x10000 ? 1 : 0, ai = (c >> 12) & 15, rk = (c >> 8) & 15;
    const mr = MR[ai] || `MR?${ai}`;
    return d ? `${mr} = R${rk}` : `R${rk} = ${mr}`;
  }
  const t = MULTI[mop];
  if (!t) return `MULTI?${hex(c)}`;
  return t.map((s) => fill(s, { m, a, xm, ym, xa, ya })).join(', ');
}

/** Shift-immediate field (Type 6) with the 4-bit DATAEX extension. */
export function shiftImm(c, dataex) {
  const op = ((c >> 16) & 0x3f) << 2, d8 = (c >> 8) & 0xff, n = (c >> 4) & 15, x = c & 15;
  const t = SHIFT[op];
  if (!t) return `SHIFTIMM?${hex(c)}`;
  let s = fill(t, { n, x, y: 0 });
  if (/ BY F/.test(s)) {
    const d12 = (dataex << 8) | d8;
    s = s.replace(' BY F', ` BY ${d12 & 0x3f}:${d12 >> 6}`);
  } else if (/ BY Y/.test(s)) {
    s = s.replace(' BY Y', ` BY ${/SHIFT|ROT/.test(t) ? sx(d8, 8) : d8}`);
  } else if (/BFFWRP = /.test(s)) s = `BFFWRP = ${d8 & 0x7f}`;
  else if (/BITEXT/.test(s)) s += ` BY ${(dataex << 8) | d8}`;
  return s;
}

const SHORT = ['Rn = Rn + Rx', 'Rn = Rn - Rx', 'Rn = PASS Rx', 'COMP (Rn, Rx)', 'Rn = NOT Rx', 'Rn = Rx + 1',
  'Rn = Rx - 1', 'Rn = Rn * Rx (SSI)', 'Fn = Fn + Fx', 'Fn = Fn - Fx', 'Fn = FLOAT Rx', 'COMP (Fn, Fx)',
  'Rn = Rn AND Rx', 'Rn = Rn OR Rx', 'Rn = Rn XOR Rx', 'Fn = Fn * Fx'];
export function shortCompute(c) {
  return fill(SHORT[(c >> 8) & 15], { n: (c >> 4) & 15, x: c & 15 });
}

// ---- instruction decode -------------------------------------------------------------------------------------------

/**
 * Length in parcels of the VISA instruction whose first two parcels are p0, p1.
 * Returns 0 for an encoding not known here.
 */
export function visaLength(p0, p1) {
  const top3 = p0 >> 13, c7 = p1 & 0x7f, bform = (c7 >> 3) === 7;
  const b39 = (p0 >> 7) & 1;
  switch (top3) {
    case 1: case 2: case 3: return bform ? 2 : 3;
    case 4:
      if (!(p0 & 0x1000)) return 3; // Type 6a with memory move
      if (p0 & 0x10) return 1; // Type 3c
      switch ((p0 >> 2) & 7) {
        case 2: return 2; // 15b
        case 1: return 2; // 16b
        case 0: return 3; // 16a
        default: return 0;
      }
    case 5: return 3; // 15a
    case 6: return (p0 >> 12) === 0xc ? 1 : 0; // 2c; 1101 not known
    case 7: return 0;
    default: break;
  }
  const sub = (p0 >> 8) & 0x1f;
  switch (sub) {
    case 0x00: return p0 & 1 ? 1 : 3;
    case 0x01: return b39 ? 2 : 3;
    case 0x02: return 3;
    case 0x04: return b39 && (p1 & 0x80) ? 3 : bform ? 2 : 3; // 7d (w and l set) is always 48-bit
    case 0x06: case 0x07: return 3;
    case 0x08: case 0x09: return bform ? 2 : 3;
    case 0x0a: case 0x0b: return b39 ? 1 : 3;
    case 0x0c: case 0x0d: case 0x0e: return 3;
    case 0x0f: return b39 ? 2 : 3;
    case 0x10: case 0x11: case 0x12: case 0x13: return 3;
    case 0x14: case 0x15: case 0x16: case 0x17: return 3;
    case 0x18: return 3;
    case 0x19: return p0 & 1 ? 1 : 3;
    case 0x1a: case 0x1b: return 3;
    default: return 0;
  }
}

function access(space, pre, i, m, isImm) {
  const mm = isImm ? hex(m) : 'M' + m;
  return `${space}(${pre ? `${mm}, I${i}` : `I${i}, ${mm}`})`;
}

/**
 * Decode one instruction from its 48-bit view (parcels p0, p1, p2: bits 47-32, 31-16, 15-0; a 32-bit VISA
 * instruction has p2 = 0, a 16-bit one p1 = p2 = 0). len: parcels for VISA (1-3) or 0 for ISA (always 48 bits).
 * pc: the instruction's address (short-word for VISA, normal-word for ISA), for PC-relative targets.
 */
export function decode48(p0, p1, p2, len, pc) {
  const visa = len > 0;
  const lo = ((p1 << 16) | p2) >>> 0;
  const bit = (k) => (k >= 32 ? (p0 >> (k - 32)) & 1 : (lo >>> k) & 1);
  const f = (msb, lsb) => {
    let v = 0;
    for (let k = msb; k >= lsb; k--) v = v * 2 + bit(k);
    return v;
  };
  const ins = { pc, len: visa ? len : 1, type: '?', text: '', mem: [], imm: [], cond: 31 };
  const cond = f(37, 33);
  const ifc = (s) => (cond === 31 ? s : `IF ${COND[cond]} ${s}`);
  const comp = compute(f(22, 0));
  const join = (...xs) => xs.filter(Boolean).join(', ');
  const top3 = p0 >> 13;
  const sub = (p0 >> 8) & 0x1f;
  const c7 = f(22, 16);
  const bform = visa && (c7 >> 3) === 7;
  const dform = (c7 >> 3) === 6;

  const size = (l, x, w) => (w ? (l ? 8 : 4) : l ? 2 : 1); // access bytes of a b / d form
  const subword = (l, x, w, ex) => {
    // SHARC+ byte / short word modifiers of the b / d forms (l x w columns of the encode tables)
    const mods = [];
    if (w) { if (l) mods.push('LW'); } else mods.push((l ? 'SW' : 'BW') + (x ? 'SE' : ''));
    if (ex) mods.push('EX');
    return mods.length ? ` (${mods.join(',')})` : '';
  };

  if (top3 === 1) { // Type 1a / 1b
    const dmd = bit(44), dmi = f(43, 41), dmm = f(40, 38), pmd = bit(37), dmr = f(36, 33);
    const pmi = f(32, 30) + 8, pmm = f(29, 27) + 8, pmr = f(26, 23);
    const dm = dmd ? `DM(I${dmi}, M${dmm}) = R${dmr}` : `R${dmr} = DM(I${dmi}, M${dmm})`;
    const pm = pmd ? `PM(I${pmi}, M${pmm}) = R${pmr}` : `R${pmr} = PM(I${pmi}, M${pmm})`;
    ins.mem.push({ dir: dmd ? 'w' : 'r', space: 'dm', i: dmi, m: dmm, reg: 'R' + dmr, size: 4 },
      { dir: pmd ? 'w' : 'r', space: 'pm', i: pmi, m: pmm, reg: 'R' + pmr, size: 4 });
    if (!bform) ins.cmp = f(22, 0);
    ins.type = bform ? '1b' : '1a';
    ins.text = join(bform ? '' : comp, dm, pm);
    return ins;
  }
  if (top3 === 2) { // Type 3a / 3b / 3d
    const u = bit(44), i0 = f(43, 41), m0 = f(40, 38), g = bit(32), d = bit(31), l = bit(30), ur = f(29, 23);
    const i = i0 + (g ? 8 : 0), m = m0 + (g ? 8 : 0), space = g ? 'PM' : 'DM';
    const acc = access(space, !u, i, m);
    let mod = '', sz = l ? 8 : 4, se = 0;
    if (bform) { mod = subword(l, bit(16), bit(17), 0); sz = size(l, bit(16), bit(17)); se = !bit(17) && bit(16); }
    else if (dform) { mod = subword(l, bit(16), bit(17), bit(18)); sz = size(l, bit(16), bit(17)); se = !bit(17) && bit(16); }
    else if (l) mod = ' (LW)';
    const r = ureg(ur);
    ins.cond = cond;
    if (!bform && !dform) ins.cmp = f(22, 0);
    ins.mem.push({ dir: d ? 'w' : 'r', space: space.toLowerCase(), i, m, pre: !u, reg: r, size: sz, se });
    ins.type = bform ? '3b' : dform ? '3d' : '3a';
    ins.text = ifc(join(bform || dform ? '' : comp, (d ? `${acc} = ${r}` : `${r} = ${acc}`) + mod));
    return ins;
  }
  if (top3 === 3 && !bit(44)) { // Type 4a / 4b / 4d
    const i0 = f(43, 41), g = bit(40), d = bit(39), u = bit(38), off = sx(f(32, 27), 6), r = 'R' + f(26, 23);
    const i = i0 + (g ? 8 : 0), space = g ? 'PM' : 'DM';
    const acc = access(space, !u, i, off, true);
    let mod = '', sz = 4, se = 0;
    if (bform) { mod = subword(bit(18), bit(16), bit(17), 0); sz = size(bit(18), bit(16), bit(17)); se = !bit(17) && bit(16); }
    else if (dform) { mod = subword(bit(18), bit(16), 0, 0); sz = size(bit(18), bit(16), 0); se = bit(16); }
    ins.cond = cond;
    if (!bform && !dform) ins.cmp = f(22, 0);
    ins.mem.push({ dir: d ? 'w' : 'r', space: space.toLowerCase(), i, off, pre: !u, reg: r, size: sz, se });
    ins.type = bform ? '4b' : dform ? '4d' : '4a';
    ins.text = ifc(join(bform || dform ? '' : comp, (d ? `${acc} = ${r}` : `${r} = ${acc}`) + mod));
    return ins;
  }
  if (top3 === 3) { // Type 5a / 5b
    const b5 = (c7 === 0x3f || bform) && visa;
    if (!bit(43)) {
      const src = ureg((f(42, 38) << 2) | f(32, 31)), dst = ureg(f(29, 23));
      ins.type = b5 ? '5b' : '5a';
      ins.text = ifc(join(b5 ? '' : comp, `${dst} = ${src}`));
      ins.move = { src, dst };
      ins.cond = cond;
      if (!b5) ins.cmp = f(22, 0);
    } else {
      ins.type = b5 ? '5b swap' : '5a swap';
      ins.cond = cond;
      ins.swap = { r: f(26, 23), s: f(42, 39) };
      if (!b5) ins.cmp = f(22, 0);
      ins.text = ifc(join(b5 ? '' : comp, `R${f(26, 23)} <-> S${f(42, 39)}`));
    }
    return ins;
  }
  if (top3 === 4 && !bit(44)) { // Type 6a with memory move
    const i0 = f(43, 41), m0 = f(40, 38), g = bit(32), d = bit(31), dataex = f(30, 27), r = 'R' + f(26, 23);
    const i = i0 + (g ? 8 : 0), m = m0 + (g ? 8 : 0), space = g ? 'PM' : 'DM';
    const acc = access(space, false, i, m);
    ins.mem.push({ dir: d ? 'w' : 'r', space: space.toLowerCase(), i, m, reg: r, size: 4 });
    ins.cond = cond;
    ins.shf = { c: f(22, 0), dataex };
    ins.type = '6a';
    ins.text = ifc(join(shiftImm(f(22, 0), dataex), d ? `${acc} = ${r}` : `${r} = ${acc}`));
    return ins;
  }
  if (top3 === 4) { // 1001: 3c / 15b / 16b / 16a
    if (visa && len === 1) {
      const i = f(43, 41), m = f(40, 38), d = bit(37), r = 'R' + f(35, 32);
      ins.type = '3c';
      ins.mem.push({ dir: d ? 'w' : 'r', space: 'dm', i, m, reg: r, size: 4 });
      ins.text = d ? `DM(I${i}, M${m}) = ${r}` : `${r} = DM(I${i}, M${m})`;
      return ins;
    }
    const s = f(36, 34);
    if (visa && s === 2) { // 15b: ureg <-> DM(data7, Ia)
      const i0 = f(43, 41), d = bit(40), g = bit(37) | bit(38), off = sx(f(22, 16), 7), r = ureg(f(29, 23));
      const i = i0 + (g ? 8 : 0), space = g ? 'PM' : 'DM';
      const acc = `${space}(${hex(off)}, I${i})`;
      ins.type = '15b';
      ins.mem.push({ dir: d ? 'w' : 'r', space: space.toLowerCase(), i, off, pre: true, reg: r, size: 4 });
      ins.text = d ? `${acc} = ${r}` : `${r} = ${acc}`;
      return ins;
    }
    const i0 = f(43, 41), m0 = f(40, 38), g = bit(37);
    const i = i0 + (g ? 8 : 0), m = m0 + (g ? 8 : 0), space = g ? 'PM' : 'DM';
    if (visa && s === 1) { // 16b
      const v = sx(p1, 16);
      ins.type = '16b';
      ins.mem.push({ dir: 'w', space: space.toLowerCase(), i, m, value: v >>> 0, size: 4 });
      ins.text = `${space}(I${i}, M${m}) = ${hex(v)}`;
      return ins;
    }
    ins.type = '16a';
    ins.mem.push({ dir: 'w', space: space.toLowerCase(), i, m, value: lo, size: 4 });
    ins.text = `${space}(I${i}, M${m}) = ${hex(lo)}` + (s ? ` (?${s})` : '');
    return ins;
  }
  if (top3 === 5) { // Type 15a: ureg <-> DM(data32, Ia)
    const g = bit(44), i0 = f(43, 41), d = bit(40), l = bit(39), r = ureg(f(38, 32));
    const i = i0 + (g ? 8 : 0), space = g ? 'PM' : 'DM';
    const acc = `${space}(${hex(lo | 0)}, I${i})`;
    ins.type = '15a';
    ins.mem.push({ dir: d ? 'w' : 'r', space: space.toLowerCase(), i, off: lo | 0, pre: true, reg: r, size: l ? 8 : 4 });
    ins.text = (d ? `${acc} = ${r}` : `${r} = ${acc}`) + (l ? ' (LW)' : '');
    return ins;
  }
  if (top3 >= 6) {
    if (visa) { // Type 2c short compute
      ins.type = '2c';
      ins.sc = f(43, 32);
      ins.text = shortCompute(f(43, 32));
      return ins;
    }
    // Type 10a (ISA only): IF cond JUMP (Md,Ic) | (PC,reladdr6), ELSE compute, DM(Ia,Mb) = dreg
    const rel = bit(45), d = bit(44), dmi = f(43, 41), dmm = f(40, 38), r = 'R' + f(26, 23);
    const tgt = rel ? `(PC, ${hex(sx(f(32, 27), 6))})` : `(M${f(29, 27) + 8}, I${f(32, 30) + 8})`;
    if (rel) ins.target = pc + sx(f(32, 27), 6);
    ins.type = '10a';
    ins.flow = rel ? 'jump' : 'ijump';
    if (!rel) ins.ind = { i: f(32, 30) + 8, m: f(29, 27) + 8 };
    ins.cond = cond; ins.conditional = cond !== 31; ins.el = 1; ins.cmp = f(22, 0);
    ins.mem.push({ dir: d ? 'w' : 'r', space: 'dm', i: dmi, m: dmm, reg: r, size: 4, elseOnly: true });
    ins.text = `IF ${COND[cond]} JUMP ${tgt}, ELSE ${join(comp, d ? `DM(I${dmi}, M${dmm}) = ${r}` : `${r} = DM(I${dmi}, M${dmm})`)}`;
    return ins;
  }

  // top3 === 0
  switch (sub) {
    case 0x00:
      if (bit(39)) { ins.type = '22'; ins.text = 'IDLE'; ins.flow = undefined; return ins; }
      if (bit(38)) { ins.type = '26'; ins.text = p0 === 0x0040 ? 'SYNC' : 'EMUIDLE?'; return ins; }
      ins.type = visa && len === 1 ? '21c' : '21a';
      ins.text = 'NOP';
      return ins;
    case 0x01:
      if (visa && bit(39)) { ins.type = '2b'; ins.cmp = f(38, 16); ins.text = compute(f(38, 16)); return ins; }
      ins.type = '2a';
      ins.cond = cond; ins.cmp = f(22, 0);
      ins.text = ifc(comp || 'NOP');
      return ins;
    case 0x02:
      ins.type = '6a nomem';
      ins.cond = cond; ins.shf = { c: f(22, 0), dataex: f(30, 27) };
      ins.text = ifc(shiftImm(f(22, 0), f(30, 27)));
      return ins;
    case 0x04: { // Type 7: w (bit 39) and l (bit 23) = 00 classic MODIFY, 10 (NW), 01 (SW), 11 the 7d B2W / W2B
      const g = bit(38), is0 = f(32, 30), idis = f(26, 24), w = bit(39), l = bit(23);
      const is = is0 + (g ? 8 : 0);
      if (w && l) { // 7d
        const breg = bit(29), toby = bit(28);
        const R = breg ? 'B' : 'I';
        ins.type = '7d';
        ins.cond = cond; ins.cmp = f(22, 0); ins.conv = { reg: R, d: is ^ idis, s: is, toByte: !!toby };
        ins.text = ifc(join(comp, `${R}${is ^ idis} = ${toby ? 'W2B' : 'B2W'}(${R}${is})`));
        return ins;
      }
      const m = f(29, 27) + (g ? 8 : 0);
      const b7 = bform;
      const mod = w ? ' (NW)' : l ? ' (SW)' : '';
      ins.type = b7 ? '7b' : '7a';
      ins.cond = cond; if (!b7) ins.cmp = f(22, 0);
      ins.modifyReg = { d: is ^ idis, s: is, m, scale: w ? 4 : l ? 2 : 1 };
      ins.text = ifc(join(b7 ? '' : comp, (idis ? `I${is ^ idis} = MODIFY(I${is}, M${m})` : `MODIFY(I${is}, M${m})`) + mod));
      return ins;
    }
    case 0x06: case 0x07: { // Type 8a
      const rel = sub & 1, call = bit(39), la = bit(38), db = bit(26), ci = bit(24);
      const a = f(23, 0);
      ins.target = rel ? pc + sx(a, 24) : a;
      ins.flow = call ? 'call' : 'jump';
      ins.cond = cond; ins.conditional = cond !== 31; ins.db = db; ins.la = la;
      const mods = [db && 'DB', la && 'LA', ci && 'CI'].filter(Boolean);
      ins.type = '8a';
      ins.text = ifc(`${call ? 'CALL' : 'JUMP'} ${hex(ins.target)}${mods.length ? ` (${mods.join(',')})` : ''}`);
      return ins;
    }
    case 0x08: case 0x09: { // Type 9a / 9b
      const rel = sub & 1, call = bit(39), la = bit(38), db = bit(26), el = bit(25), ci = bit(24);
      let tgt;
      if (rel) { ins.target = pc + sx(f(32, 27), 6); tgt = hex(ins.target); ins.flow = call ? 'call' : 'jump'; }
      else { tgt = `(M${f(29, 27) + 8}, I${f(32, 30) + 8})`; ins.flow = call ? 'icall' : 'ijump'; ins.ind = { i: f(32, 30) + 8, m: f(29, 27) + 8 }; }
      ins.cond = cond; ins.conditional = cond !== 31; ins.db = db; ins.la = la; ins.el = el;
      if (!bform) ins.cmp = f(22, 0);
      const mods = [db && 'DB', la && 'LA', ci && 'CI'].filter(Boolean);
      ins.type = bform ? '9b' : '9a';
      const c = bform ? '' : comp;
      ins.text = ifc(`${call ? 'CALL' : 'JUMP'} ${tgt}${mods.length ? ` (${mods.join(',')})` : ''}`) + (c ? (el ? `, ELSE ${c}` : `, ${c}`) : '');
      return ins;
    }
    case 0x0a: case 0x0b: { // Type 11a / 11c
      const rti = sub & 1;
      let db, lr, el = 0, c = '';
      if (visa && len === 1) { db = bit(38); lr = bit(32); ins.type = '11c'; }
      else { db = bit(26); el = bit(25); lr = bit(24); c = comp; ins.type = '11a'; }
      ins.flow = rti ? 'rti' : 'ret';
      ins.cond = cond; ins.conditional = cond !== 31; ins.db = db; ins.el = el;
      if (c) ins.cmp = f(22, 0);
      const mods = [db && 'DB', lr && !rti && 'LR'].filter(Boolean);
      ins.text = ifc(`${rti ? 'RTI' : 'RTS'}${mods.length ? ` (${mods.join(',')})` : ''}`) + (c ? (el ? `, ELSE ${c}` : `, ${c}`) : '');
      return ins;
    }
    case 0x0c: case 0x0d: { // Type 12a
      const rel = f(22, 0);
      ins.target = pc + sx(rel, 23);
      ins.flow = 'do';
      ins.type = '12a';
      ins.loop = sub === 0x0c ? { count: f(39, 24), end: ins.target } : { countReg: ureg(f(38, 32)), end: ins.target };
      ins.text = `LCNTR = ${sub === 0x0c ? f(39, 24) : ureg(f(38, 32))}, DO ${hex(ins.target)} UNTIL LCE`;
      return ins;
    }
    case 0x0e: { // Type 13a
      ins.target = pc + sx(f(22, 0), 23);
      ins.flow = 'do';
      ins.type = '13a';
      ins.loop = { term: cond, end: ins.target };
      ins.text = `DO ${hex(ins.target)} UNTIL ${TERM[cond]}`;
      return ins;
    }
    case 0x0f: { // Type 17a / 17b
      const r = ureg(f(38, 32));
      if (visa && bit(39)) {
        const v = sx(p1, 16);
        ins.type = '17b';
        ins.imm.push({ reg: r, v });
        ins.text = `${r} = ${hex(v)}`;
      } else {
        ins.type = '17a';
        ins.imm.push({ reg: r, v: lo });
        ins.text = `${r} = ${hex(lo)}`;
      }
      return ins;
    }
    case 0x10: case 0x11: case 0x12: case 0x13: { // Type 14a
      const g = bit(41), d = bit(40), l = bit(39), r = ureg(f(38, 32)), space = g ? 'PM' : 'DM';
      ins.type = '14a';
      ins.mem.push({ dir: d ? 'w' : 'r', space: space.toLowerCase(), addr: lo, reg: r, size: l ? 8 : 4 });
      ins.text = (d ? `${space}(${hex(lo)}) = ${r}` : `${r} = ${space}(${hex(lo)})`) + (l ? ' (LW)' : '');
      return ins;
    }
    case 0x14: { // Type 18a
      const bop = f(39, 37), sr = SYS[f(36, 33)];
      ins.type = '18a';
      ins.text = `BIT ${['SET', 'CLR', 'TGL', 'BOP3', 'TST', 'XOR', 'BOP6', 'BOP7'][bop]} ${sr} ${hex(lo)}`;
      ins.sreg = { reg: sr, op: bop, v: lo };
      return ins;
    }
    case 0x15: case 0x16: { // Type 19a: sc (41-40) = 10 the classic modify / bitrev (bit 39), 01 the SHARC+ (sw) / (nw) modify
      const br = sub === 0x16 && bit(39), g = bit(38), idis = f(37, 35), is = f(34, 32) + (g ? 8 : 0);
      const d = is ^ idis;
      const mod = sub === 0x15 ? (bit(39) ? ' (NW)' : ' (SW)') : '';
      ins.type = '19a';
      ins.text = (br ? `I${d} = BITREV(I${is}, ${hex(lo | 0)})` : idis ? `I${d} = MODIFY(I${is}, ${hex(lo | 0)})` : `MODIFY(I${is}, ${hex(lo | 0)})`) + mod;
      ins.modify = { d, s: is, v: lo | 0, scale: sub === 0x15 ? (bit(39) ? 4 : 2) : 1, bitrev: !!br };
      return ins;
    }
    case 0x17: { // Type 20a
      const ops = [];
      if (bit(39)) ops.push('PUSH LOOP'); if (bit(38)) ops.push('POP LOOP');
      if (bit(37)) ops.push('PUSH STS'); if (bit(36)) ops.push('POP STS');
      if (bit(35)) ops.push('PUSH PCSTK'); if (bit(34)) ops.push('POP PCSTK');
      if (bit(33)) ops.push('FLUSH CACHE');
      if (lo) ops.push(`CACHE ${hex(lo)}`);
      ins.type = '20a';
      ins.stack = { lpu: bit(39), lpo: bit(38), spu: bit(37), spo: bit(36), ppu: bit(35), ppo: bit(34) };
      ins.text = ops.join(', ') || 'NOP20';
      return ins;
    }
    case 0x18: { // Type 25a cjump
      const rel = bit(38);
      const a = f(23, 0);
      ins.target = rel ? pc + sx(a, 24) : a;
      ins.flow = 'call';
      ins.cjump = true;
      ins.type = '25a';
      ins.text = `CJUMP ${hex(ins.target)} (DB)`;
      return ins;
    }
    case 0x19:
      ins.type = visa && len === 1 ? '25c' : '25a';
      ins.rframe = true;
      ins.text = 'RFRAME';
      return ins;
    case 0x1a: case 0x1b: { // Type 14d: dreg <-> DM(addr32) with the SHARC+ size modifiers
      const d = bit(40), ex = bit(39), l = bit(38), w = bit(37), x = bit(36), r = 'R' + f(35, 32);
      const mods = [];
      if (w) mods.push('NW'); else mods.push((l ? 'SW' : 'BW') + (x && !d ? 'SE' : ''));
      if (ex) mods.push('EX');
      ins.type = '14d';
      ins.mem.push({ dir: d ? 'w' : 'r', space: 'dm', addr: lo, reg: r, size: w ? 4 : l ? 2 : 1 });
      ins.text = (d ? `DM(${hex(lo)}) = ${r}` : `${r} = DM(${hex(lo)})`) + ` (${mods.join(',')})`;
      return ins;
    }
    default:
      ins.type = 'unknown';
      ins.text = `.unknown ${hex(p0)}`;
      ins.flow = 'stop';
      return ins;
  }
}

/** Decode the VISA instruction at short-word address sw; rd(sw) returns the 16-bit parcel. */
export function decodeVisa(rd, sw) {
  const p0 = rd(sw), p1 = rd(sw + 1);
  const len = visaLength(p0, p1);
  if (!len) return { pc: sw, len: 1, type: 'unknown', text: `.parcel ${hex(p0)}`, flow: 'stop', mem: [], imm: [], bad: true, raw: [p0] };
  const ins = decode48(p0, len > 1 ? p1 : 0, len > 2 ? rd(sw + 2) : 0, len, sw);
  ins.raw = [p0, p1, rd(sw + 2)].slice(0, len);
  return ins;
}

/** Decode the ISA instruction at normal-word address nw; rd48(nw) returns [p0, p1, p2]. */
export function decodeIsa(rd48, nw) {
  const [p0, p1, p2] = rd48(nw);
  const ins = decode48(p0, p1, p2, 0, nw);
  ins.raw = [p0, p1, p2];
  return ins;
}

export function format(ins) {
  const raw = ins.raw.map((p) => p.toString(16).padStart(4, '0')).join(' ');
  return `${ins.pc.toString(16).padStart(6, '0')}  ${raw.padEnd(15)} ${ins.text}`;
}

// ---- memory images ------------------------------------------------------------------------------------------------

/** Readers over a flat byte image whose first byte is at SHARC byte address base. */
export function imageReaders(buf, base) {
  const rd = (sw) => {
    const o = sw * 2 - base;
    return o >= 0 && o + 1 < buf.length ? buf[o] | (buf[o + 1] << 8) : 0;
  };
  // ISA: 48-bit word nw within L1 block k sits at the block's byte base + 6 * (nw - block's normal-word base)
  const rd48 = (nw) => {
    const blk = [[0x90000, 0x240000], [0xb0000, 0x2c0000], [0xc0000, 0x300000], [0xe0000, 0x380000]]
      .filter(([n]) => nw >= n).pop();
    const o = blk[1] + 6 * (nw - blk[0]) - base;
    const w = (k) => (o + k + 1 < buf.length && o >= 0 ? buf[o + k] | (buf[o + k + 1] << 8) : 0);
    return [w(4), w(2), w(0)];
  };
  return { rd, rd48 };
}

if (process.argv[1] && process.argv[1].endsWith('sharc_dis.mjs')) {
  const [img, baseHex, mode, fromHex, countS] = process.argv.slice(2);
  if (!img) {
    console.log('usage: node tools/sequential/sharc_dis.mjs IMAGE BASEBYTE (visa|isa) FROM [COUNT]');
    process.exit(1);
  }
  const { rd, rd48 } = imageReaders(fs.readFileSync(img), parseInt(baseHex, 16));
  let a = parseInt(fromHex, 16);
  for (let k = 0; k < Number(countS || 40); k++) {
    const ins = mode === 'isa' ? decodeIsa(rd48, a) : decodeVisa(rd, a);
    console.log(format(ins));
    a += ins.len;
  }
}
