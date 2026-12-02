// A SuperH SH-3 disassembler (the instructions tools/korg/sh3.mjs runs; SH-DSP parallel instructions shown as
// words). disasm(op, pc, r16, r32) -> text; `node tools/korg/sh3dis.mjs FILE BASE FROM TO` lists a range of an image
// loaded at BASE (hex addresses).
const h = (v, n = 0) => (v >>> 0).toString(16).padStart(n, '0');
const s8 = (v) => (v << 24) >> 24;
const s12 = (v) => (v << 20) >> 20;

export function disasm(op, pc, r16, r32) {
  const n = (op >> 8) & 15, m = (op >> 4) & 15, d = op & 0xff;
  const R = (x) => `r${x}`;
  const disp8 = () => h(pc + 4 + s8(d) * 2, 8);
  switch (op >> 12) {
    case 0x0: {
      const lo = op & 15;
      if (lo === 2) return m & 8 ? `stc r${m & 7}_bank,${R(n)}` : `stc ${['sr', 'gbr', 'vbr', 'ssr', 'spc', 'mod', 'rs', 're'][m]},${R(n)}`;
      if (lo === 3) return ['bsrf', '?', 'braf'][m] ? `${['bsrf', '?', 'braf'][m]} ${R(n)}` : ['pref', 'ocbi', 'ocbp', 'ocbwb', 'movca.l'][m - 8] ? `${['pref', 'ocbi', 'ocbp', 'ocbwb', 'movca.l'][m - 8]} @${R(n)}` : `.word ${h(op, 4)}`;
      if (lo === 4) return `mov.b ${R(m)},@(r0,${R(n)})`;
      if (lo === 5) return `mov.w ${R(m)},@(r0,${R(n)})`;
      if (lo === 6) return `mov.l ${R(m)},@(r0,${R(n)})`;
      if (lo === 7) return `mul.l ${R(m)},${R(n)}`;
      if (lo === 8) return ({ 0x08: 'clrt', 0x18: 'sett', 0x28: 'clrmac', 0x38: 'ldtlb', 0x48: 'clrs', 0x58: 'sets' })[op] || `.word ${h(op, 4)}`;
      if (lo === 9) return op === 9 ? 'nop' : (op & 0xff) === 0x19 ? 'div0u' : (op & 0xff) === 0x29 ? `movt ${R(n)}` : `.word ${h(op, 4)}`;
      if (lo === 0xa) return `sts ${['mach', 'macl', 'pr', '?', '?', '?', 'dsr', 'a0', 'x0', 'x1', 'y0', 'y1'][m] || '?'},${R(n)}`;
      if (lo === 0xb) return ({ 0x0b: 'rts', 0x1b: 'sleep', 0x2b: 'rte' })[op] || `.word ${h(op, 4)}`;
      if (lo === 0xc) return `mov.b @(r0,${R(m)}),${R(n)}`;
      if (lo === 0xd) return `mov.w @(r0,${R(m)}),${R(n)}`;
      if (lo === 0xe) return `mov.l @(r0,${R(m)}),${R(n)}`;
      if (lo === 0xf) return `mac.l @${R(m)}+,@${R(n)}+`;
      return `.word ${h(op, 4)}`;
    }
    case 0x1: return `mov.l ${R(m)},@(${(op & 15) * 4},${R(n)})`;
    case 0x2: return [`mov.b ${R(m)},@${R(n)}`, `mov.w ${R(m)},@${R(n)}`, `mov.l ${R(m)},@${R(n)}`, '?', `mov.b ${R(m)},@-${R(n)}`, `mov.w ${R(m)},@-${R(n)}`, `mov.l ${R(m)},@-${R(n)}`, `div0s ${R(m)},${R(n)}`,
      `tst ${R(m)},${R(n)}`, `and ${R(m)},${R(n)}`, `xor ${R(m)},${R(n)}`, `or ${R(m)},${R(n)}`, `cmp/str ${R(m)},${R(n)}`, `xtrct ${R(m)},${R(n)}`, `mulu.w ${R(m)},${R(n)}`, `muls.w ${R(m)},${R(n)}`][op & 15];
    case 0x3: return [`cmp/eq ${R(m)},${R(n)}`, '?', `cmp/hs ${R(m)},${R(n)}`, `cmp/ge ${R(m)},${R(n)}`, `div1 ${R(m)},${R(n)}`, `dmulu.l ${R(m)},${R(n)}`, `cmp/hi ${R(m)},${R(n)}`, `cmp/gt ${R(m)},${R(n)}`,
      `sub ${R(m)},${R(n)}`, '?', `subc ${R(m)},${R(n)}`, `subv ${R(m)},${R(n)}`, `add ${R(m)},${R(n)}`, `dmuls.l ${R(m)},${R(n)}`, `addc ${R(m)},${R(n)}`, `addv ${R(m)},${R(n)}`][op & 15];
    case 0x4: {
      const lo = op & 15, x = op & 0xff;
      if (lo === 0xc) return `shad ${R(m)},${R(n)}`;
      if (lo === 0xd) return `shld ${R(m)},${R(n)}`;
      if (lo === 0xf) return `mac.w @${R(m)}+,@${R(n)}+`;
      if ((x & 0x8f) === 0x83) return `stc.l r${(x >> 4) & 7}_bank,@-${R(n)}`;
      if ((x & 0x8f) === 0x87) return `ldc.l @${R(n)}+,r${(x >> 4) & 7}_bank`;
      if ((x & 0x8f) === 0x8e) return `ldc ${R(n)},r${(x >> 4) & 7}_bank`;
      const t = {
        0x00: 'shll', 0x01: 'shlr', 0x02: 'sts.l mach,@-', 0x03: 'stc.l sr,@-', 0x04: 'rotl', 0x05: 'rotr', 0x06: 'lds.l @+,mach', 0x07: 'ldc.l @+,sr',
        0x08: 'shll2', 0x09: 'shlr2', 0x0a: 'lds ,mach', 0x0b: 'jsr @', 0x0e: 'ldc ,sr', 0x10: 'dt', 0x11: 'cmp/pz', 0x12: 'sts.l macl,@-', 0x13: 'stc.l gbr,@-',
        0x14: 'setrc', 0x15: 'cmp/pl', 0x16: 'lds.l @+,macl', 0x17: 'ldc.l @+,gbr', 0x18: 'shll8', 0x19: 'shlr8', 0x1a: 'lds ,macl', 0x1b: 'tas.b @', 0x1e: 'ldc ,gbr',
        0x20: 'shal', 0x21: 'shar', 0x22: 'sts.l pr,@-', 0x23: 'stc.l vbr,@-', 0x24: 'rotcl', 0x25: 'rotcr', 0x26: 'lds.l @+,pr', 0x27: 'ldc.l @+,vbr', 0x28: 'shll16',
        0x29: 'shlr16', 0x2a: 'lds ,pr', 0x2b: 'jmp @', 0x2e: 'ldc ,vbr', 0x33: 'stc.l ssr,@-', 0x37: 'ldc.l @+,ssr', 0x3e: 'ldc ,ssr', 0x43: 'stc.l spc,@-',
        0x47: 'ldc.l @+,spc', 0x4e: 'ldc ,spc', 0x5e: 'ldc ,mod', 0x6e: 'ldc ,rs', 0x7e: 'ldc ,re', 0x6a: 'lds ,dsr', 0x66: 'lds.l @+,dsr', 0x62: 'sts.l dsr,@-',
      }[x];
      if (!t) return `.word ${h(op, 4)}`;
      if (t.includes('@+')) return t.replace('@+', `@${R(n)}+`);
      if (t.endsWith('@-')) return t + R(n);
      if (t.includes(' ,')) return t.replace(' ,', ` ${R(n)},`);
      if (t.endsWith('@')) return t + R(n);
      return `${t} ${R(n)}`;
    }
    case 0x5: return `mov.l @(${(op & 15) * 4},${R(m)}),${R(n)}`;
    case 0x6: return [`mov.b @${R(m)},${R(n)}`, `mov.w @${R(m)},${R(n)}`, `mov.l @${R(m)},${R(n)}`, `mov ${R(m)},${R(n)}`, `mov.b @${R(m)}+,${R(n)}`, `mov.w @${R(m)}+,${R(n)}`, `mov.l @${R(m)}+,${R(n)}`, `not ${R(m)},${R(n)}`,
      `swap.b ${R(m)},${R(n)}`, `swap.w ${R(m)},${R(n)}`, `negc ${R(m)},${R(n)}`, `neg ${R(m)},${R(n)}`, `extu.b ${R(m)},${R(n)}`, `extu.w ${R(m)},${R(n)}`, `exts.b ${R(m)},${R(n)}`, `exts.w ${R(m)},${R(n)}`][op & 15];
    case 0x7: return `add #${s8(d)},${R(n)}`;
    case 0x8: {
      switch (n) {
        case 0: return `mov.b r0,@(${d & 15},${R(m)})`;
        case 1: return `mov.w r0,@(${(d & 15) * 2},${R(m)})`;
        case 2: return `setrc #${d}`;
        case 4: return `mov.b @(${d & 15},${R(m)}),r0`;
        case 5: return `mov.w @(${(d & 15) * 2},${R(m)}),r0`;
        case 8: return `cmp/eq #${s8(d)},r0`;
        case 9: return `bt ${disp8()}`;
        case 0xb: return `bf ${disp8()}`;
        case 0xc: return `ldrs ${disp8()}`;
        case 0xd: return `bt/s ${disp8()}`;
        case 0xe: return `ldre ${disp8()}`;
        case 0xf: return `bf/s ${disp8()}`;
      }
      return `.word ${h(op, 4)}`;
    }
    case 0x9: { const a = pc + 4 + d * 2; return `mov.w @(${h(a, 8)}),${R(n)}  ; ${r16 ? h(r16(a), 4) : ''}`; }
    case 0xa: return `bra ${h(pc + 4 + s12(op) * 2, 8)}`;
    case 0xb: return `bsr ${h(pc + 4 + s12(op) * 2, 8)}`;
    case 0xc: {
      const t = [`mov.b r0,@(${d},gbr)`, `mov.w r0,@(${d * 2},gbr)`, `mov.l r0,@(${d * 4},gbr)`, `trapa #${d}`, `mov.b @(${d},gbr),r0`, `mov.w @(${d * 2},gbr),r0`, `mov.l @(${d * 4},gbr),r0`,
        `mova @(${h(((pc & ~3) + 4 + d * 4) >>> 0, 8)}),r0`, `tst #${d},r0`, `and #${d},r0`, `xor #${d},r0`, `or #${d},r0`, `tst.b #${d},@(r0,gbr)`, `and.b #${d},@(r0,gbr)`, `xor.b #${d},@(r0,gbr)`, `or.b #${d},@(r0,gbr)`][n];
      return t;
    }
    case 0xd: { const a = ((pc & ~3) + 4 + d * 4) >>> 0; return `mov.l @(${h(a, 8)}),${R(n)}  ; ${r32 ? h(r32(a), 8) : ''}`; }
    case 0xe: return `mov #${s8(d)},${R(n)}`;
    case 0xf: return `.dsp ${h(op, 4)}`;
  }
  return `.word ${h(op, 4)}`;
}

const isMain = process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('tools/korg/sh3dis.mjs');
if (isMain) {
  const fs = await import('node:fs');
  const [file, base, from, to] = process.argv.slice(2);
  const img = fs.readFileSync(file);
  const B = parseInt(base, 16), A = parseInt(from, 16), E = parseInt(to, 16);
  const r16 = (a) => img.readUInt16BE(((a >>> 0) - B) >>> 0), r32 = (a) => img.readUInt32BE(((a >>> 0) - B) >>> 0);
  for (let a = A; a < E; a += 2) console.log(`${h(a, 8)}  ${h(r16(a), 4)}  ${disasm(r16(a), a, r16, r32)}`);
}
