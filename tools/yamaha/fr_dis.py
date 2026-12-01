"""Fujitsu FR (FR30 family) disassembler, for the Yamaha EX5 / EX5R / EX7 main and TG CPUs.

A port of MAME's frdasm.cpp (BSD-3-Clause, AJR): 16-bit big-endian instruction words; LDI:32 / LDI:20
carry their immediates in the following words; CALL / branches are PC-relative (PC + 2 + disp).

usage:
  python -I tools/yamaha/fr_dis.py IMAGE START [END|+COUNT] [--base 200000]
The image is the CPU's view (re/ex5/img/*.bin, 32-bit words H:L, ROM at 0x200000).
Also used as a module: dis(img, addr, base) -> (text, length, target or None).
"""
import struct
import sys

RS = {0: 'TBR', 1: 'RP', 2: 'SSP', 3: 'USP', 4: 'MDH', 5: 'MDL'}
BR = ['BRA', 'BNO', 'BEQ', 'BNE', 'BC', 'BNC', 'BN', 'BP', 'BV', 'BNV', 'BLT', 'BGE', 'BLE', 'BGT', 'BLS', 'BHI']


def _disp(offs, shift):
    if offs & 0x80:
        return '-0x%X' % ((0x100 - offs) << shift)
    return '0x%X' % (offs << shift)


def dis(img, addr, base=0x200000):
    """Disassemble one instruction at addr. Returns (text, length, target)."""
    o = addr - base
    if o < 0 or o + 2 > len(img):
        return ('??', 2, None)
    op = struct.unpack_from('>H', img, o)[0]
    hi, i, j = op >> 8, op & 0xF, (op >> 4) & 0xF
    r16 = lambda k: struct.unpack_from('>H', img, o + k)[0]
    r32 = lambda k: struct.unpack_from('>I', img, o + k)[0]
    d8 = op & 0xFF
    if hi in (0x00, 0x01, 0x02):
        return ('%-7s @(R13,R%d),R%d' % (['LD', 'LDUH', 'LDUB'][hi], j, i), 2, None)
    if hi == 0x03:
        return ('LD      @(R15,%d),R%d' % (j << 2, i), 2, None)
    if hi in (0x04, 0x05, 0x06):
        return ('%-7s @R%d,R%d' % (['LD', 'LDUH', 'LDUB'][hi - 4], j, i), 2, None)
    if hi == 0x07:
        t = {0x0: 'LD      @R15+,R%d' % i, 0x1: 'MOV     R%d,PS' % i, 0x8: 'LD      @R15+,%s' % RS.get(i, '?'), 0x9: 'MOV     @R15+,PS'}.get(j)
        return (t or '.DATA.H 0x%04X' % op, 2, None)
    if 0x08 <= hi <= 0x0E or 0x18 <= hi <= 0x1E:
        sh = {0x08: 2, 0x09: 1, 0x0A: 0, 0x0B: 2, 0x0C: 2, 0x0D: 1, 0x0E: 0, 0x18: 2, 0x19: 1, 0x1A: 0, 0x1B: 2, 0x1C: 2, 0x1D: 1, 0x1E: 0}[hi]
        mn = {2: 'DMOV', 1: 'DMOVH', 0: 'DMOVB'}[sh]
        a = '@0x%03X' % (d8 << sh)
        form = {0x08: '%s,R13', 0x09: '%s,R13', 0x0A: '%s,R13', 0x0B: '%s,@-R15', 0x0C: '%s,@R13+', 0x0D: '%s,@R13+', 0x0E: '%s,@R13+',
                0x18: 'R13,%s', 0x19: 'R13,%s', 0x1A: 'R13,%s', 0x1B: '@R15+,%s', 0x1C: '@R13+,%s', 0x1D: '@R13+,%s', 0x1E: '@R13+,%s'}[hi]
        return ('%-7s %s' % (mn, form % a), 2, None)
    if hi == 0x0F:
        return ('ENTER   #0x%X' % (d8 << 2), 2, None)
    if hi in (0x10, 0x11, 0x12):
        return ('%-7s R%d,@(R13,R%d)' % (['ST', 'STH', 'STB'][hi - 0x10], i, j), 2, None)
    if hi == 0x13:
        return ('ST      R%d,@(R15,%d)' % (i, j << 2), 2, None)
    if hi in (0x14, 0x15, 0x16):
        return ('%-7s R%d,@R%d' % (['ST', 'STH', 'STB'][hi - 0x14], i, j), 2, None)
    if hi == 0x17:
        t = {0x0: 'ST      R%d,@-R15' % i, 0x1: 'MOV     PS,R%d' % i, 0x8: 'ST      %s,@-R15' % RS.get(i, '?'), 0x9: 'ST      PS,@-R15'}.get(j)
        return (t or '.DATA.H 0x%04X' % op, 2, None)
    if hi == 0x1F:
        return ('INT     #0x%02X' % d8, 2, None)
    if 0x20 <= hi <= 0x7F:
        grp = hi >> 4
        mn, sh = {2: ('LD', 2), 3: ('ST', 2), 4: ('LDUH', 1), 5: ('STH', 1), 6: ('LDUB', 0), 7: ('STB', 0)}[grp]
        dd = _disp((op >> 4) & 0xFF, sh)
        if grp in (2, 4, 6):
            return ('%-7s @(R14,%s),R%d' % (mn, dd, i), 2, None)
        return ('%-7s R%d,@(R14,%s)' % (mn, i, dd), 2, None)
    rr = {0x82: 'AND', 0x8B: 'MOV', 0x92: 'OR', 0x9A: 'EOR', 0xA2: 'ADDN', 0xA6: 'ADD', 0xA7: 'ADDC', 0xAA: 'CMP', 0xAB: 'MULU',
          0xAC: 'SUB', 0xAD: 'SUBC', 0xAE: 'SUBN', 0xAF: 'MUL', 0xB2: 'LSR', 0xB6: 'LSL', 0xBA: 'ASR', 0xBB: 'MULUH', 0xBF: 'MULH'}
    if hi in rr:
        return ('%-7s R%d,R%d' % (rr[hi], j, i), 2, None)
    mem = {0x84: 'AND', 0x85: 'ANDH', 0x86: 'ANDB', 0x94: 'OR', 0x95: 'ORH', 0x96: 'ORB', 0x9C: 'EOR', 0x9D: 'EORH', 0x9E: 'EORB'}
    if hi in mem:
        return ('%-7s R%d,@R%d' % (mem[hi], j, i), 2, None)
    bop = {0x80: 'BANDL', 0x81: 'BANDH', 0x88: 'BTSTL', 0x89: 'BTSTH', 0x90: 'BORL', 0x91: 'BORH', 0x98: 'BEORL', 0x99: 'BEORH'}
    if hi in bop:
        return ('%-7s #0x%X,@R%d' % (bop[hi], j, i), 2, None)
    if hi == 0x83:
        return ('ANDCCR  #0x%02X' % d8, 2, None)
    if hi == 0x93:
        return ('ORCCR   #0x%02X' % d8, 2, None)
    if hi == 0x87:
        return ('STILM   #0x%02X' % d8, 2, None)
    if hi == 0x8A:
        return ('XCHB    @R%d,R%d' % (j, i), 2, None)
    if 0x8C <= hi <= 0x8F:
        b = 8 if hi & 1 else 0
        regs = ['R%d' % ((b + 7 - k) if hi >= 0x8E else (b + k)) for k in range(8) if d8 >> k & 1]
        return ('%-7s (%s)' % (['LDM0', 'LDM1', 'STM0', 'STM1'][hi - 0x8C], ','.join(regs)), 2, None)
    if hi in (0x97, 0x9F):
        dl = ':D' if hi == 0x9F else ''
        if j == 0:
            return ('JMP%s   @R%d' % (dl, i), 2, None)
        if j == 1:
            return ('CALL%s  @R%d' % (dl, i), 2, None)
        if j == 2 and i == 0:
            return ('RET' + dl, 2, None)
        if hi == 0x97:
            t = {0x3: 'RETI', 0x4: 'DIV0S   R%d' % i, 0x5: 'DIV0U   R%d' % i, 0x6: 'DIV1    R%d' % i, 0x7: 'DIV2    R%d' % i,
                 0x8: 'EXTSB   R%d' % i, 0x9: 'EXTUB   R%d' % i, 0xA: 'EXTSH   R%d' % i, 0xB: 'EXTUH   R%d' % i}.get(j)
            return (t or '.DATA.H 0x%04X' % op, 2, None)
        if j == 8:
            v = r32(2)
            return ('LDI     #0x%08X,R%d' % (v, i), 6, None)
        t = {0x3: 'INTE', 0x6: 'DIV3', 0x7: 'DIV4S', 0x9: 'LEAVE', 0xA: 'NOP'}.get(j)
        if t:
            return (t, 2, None)
        if j >= 0xC:
            return ('COP%s  #%d,0x%04X' % (['OP', 'LD', 'ST', 'SV'][j - 0xC], i, r16(2)), 4, None)
        return ('.DATA.H 0x%04X' % op, 2, None)
    if hi == 0x9B:
        v = (j << 16) | r16(2)
        return ('LDI     #0x%05X,R%d' % (v, i), 4, None)
    if hi in (0xA0, 0xA1, 0xA4, 0xA5, 0xA8, 0xA9):
        v = -(0x10 - j) if hi & 1 else j
        mn = {0xA0: 'ADDN', 0xA1: 'ADDN', 0xA4: 'ADD', 0xA5: 'ADD', 0xA8: 'CMP', 0xA9: 'CMP'}[hi]
        return ('%-7s #%d,R%d' % (mn, v, i), 2, None)
    if hi == 0xA3:
        return ('ADDSP   #%s' % _disp(d8, 2), 2, None)
    if hi in (0xB0, 0xB1, 0xB4, 0xB5, 0xB8, 0xB9):
        mn = {0xB0: 'LSR', 0xB1: 'LSR', 0xB4: 'LSL', 0xB5: 'LSL', 0xB8: 'ASR', 0xB9: 'ASR'}[hi]
        return ('%-7s #%d,R%d' % (mn, (op & 0x1F0) >> 4, i), 2, None)
    if hi == 0xB3:
        return ('MOV     R%d,%s' % (i, RS.get(j, '?')), 2, None)
    if hi == 0xB7:
        return ('MOV     %s,R%d' % (RS.get(j, '?'), i), 2, None)
    if hi == 0xBC:
        return ('LDRES   @R%d+,#%d' % (i, j), 2, None)
    if hi == 0xBD:
        return ('STRES   #%d,@R%d+' % (j, i), 2, None)
    if 0xC0 <= hi <= 0xCF:
        return ('LDI     #0x%02X,R%d' % ((op >> 4) & 0xFF, i), 2, None)
    if 0xD0 <= hi <= 0xDF:
        d = (op & 0x7FF) << 1
        t = addr + 2 + (d - 0x1000 if d >= 0x800 else d)
        return ('%-7s 0x%X' % ('CALL:D' if hi >= 0xD8 else 'CALL', t), 2, t)
    if 0xE0 <= hi <= 0xFF:
        d = d8 << 1
        t = addr + 2 + (d - 0x200 if d >= 0x100 else d)
        return ('%-7s 0x%X' % (BR[hi & 15] + (':D' if hi >= 0xF0 else ''), t), 2, t)
    return ('.DATA.H 0x%04X' % op, 2, None)


def listing(img, start, end, base=0x200000):
    out = []
    a = start
    while a < end:
        t, n, _ = dis(img, a, base)
        raw = img[a - base:a - base + n].hex()
        out.append('%06X  %-12s  %s' % (a, raw, t))
        a += n
    return out


if __name__ == '__main__':
    args = sys.argv[1:]
    base = 0x200000
    if '--base' in args:
        k = args.index('--base')
        base = int(args[k + 1], 16)
        del args[k:k + 2]
    img = open(args[0], 'rb').read()
    s = int(args[1], 16)
    e = args[2] if len(args) > 2 else '+100'
    e = s + int(e[1:], 16) if e.startswith('+') else int(e, 16)
    print('\n'.join(listing(img, s, e, base)))
