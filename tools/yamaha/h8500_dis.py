"""Hitachi H8/500 disassembler (maximum mode: pages, PJMP / PJSR / PRTS), ported from MAME's h8500dasm.cpp
(BSD-3-Clause, AJR). Used for the Yamaha TG33 OS (H8/523, re/tg33).

    python -I tools/yamaha/h8500_dis.py ROMMAP START [COUNT]
        ROMMAP: "ic2.bin@0x00000,ic3.bin@0x80000"; START: a 24-bit address; COUNT: instructions (default 40)

As a module: Rom(spec) and dis(rom, addr) -> (length, text, target or None).
"""
import sys

GENERAL = [None, None, None, None, 'ADD', 'ADDS', 'SUB', 'SUBS', 'OR', None, 'AND', None, 'XOR', None, 'CMP', None,
           'MOV', 'LDC', 'MOV', 'STC', 'ADDX', 'MULXU', 'SUBX', 'DIVXU', None, None, None, None, None, None, None, None]
BITOPS = ['BSET', 'BCLR', 'BNOT', 'BTST']
UNARY = ['SWAP', 'EXTS', 'EXTU', 'CLR', 'NEG', 'NOT', 'TST', 'TAS', 'SHAL', 'SHAR', 'SHLL', 'SHLR', 'ROTL', 'ROTR', 'ROTXL', 'ROTXR']
BRANCHES = ['BRA', 'BRN', 'BHI', 'BLS', 'BCC', 'BCS', 'BNE', 'BEQ', 'BVC', 'BVS', 'BPL', 'BMI', 'BGE', 'BLT', 'BGT', 'BLE']


class Rom:
    def __init__(self, spec):
        self.parts = []
        for item in spec.split(','):
            path, at = item.rsplit('@', 1)
            self.parts.append((int(at, 0), open(path, 'rb').read()))

    def r8(self, a):
        for base, data in self.parts:
            if base <= a < base + len(data):
                return data[a - base]
        return 0xff

    def r16(self, a):
        return (self.r8(a) << 8) | self.r8(a + 1)


def s8(x):
    return x - 256 if x & 0x80 else x


def s16(x):
    return x - 65536 if x & 0x8000 else x


def reg(n):
    return 'FP' if n == 6 else 'SP' if n == 7 else 'R%d' % n


def creg(n, w):
    if n == 0 and w:
        return 'SR'
    return {1: 'CCR', 3: 'BR', 4: 'EP', 5: 'DP', 7: 'TP'}.get(n, 'CR%d' % n)


def reglist(x):
    out, start = [], -1
    for n in range(9):
        if start == -1 and (x >> n) & 1:
            start = n
        elif start != -1 and not (x >> n) & 1:
            out.append(reg(start) if n - 1 == start else '%s-%s' % (reg(start), reg(n - 1)))
            start = -1
    return '(' + ','.join(out) + ')'


def fea(ea, disp):
    if ea >= 0xe0:
        if ea >= 0xf0:
            d = "H'%04X" % (disp & 0xffff)
        else:
            d = '%d' % s16(disp & 0xffff) if -9 <= s16(disp & 0xffff) <= 9 else ("-H'%02X" % (-s16(disp & 0xffff)) if s16(disp & 0xffff) < 0 else "H'%02X" % disp)
        return '@(%s, %s)' % (d, reg(ea & 7))
    if ea >= 0xb0:
        k = ea & 0xf0
        return '@' + ('-' if k == 0xb0 else '') + reg(ea & 7) + ('+' if k == 0xc0 else '')
    if ea >= 0xa0:
        return reg(ea & 7)
    return "@H'%04X:16" % (disp & 0xffff) if (ea >> 4) & 1 else "@H'%02X:8" % (disp & 0xff)


def general(rom, pc, ea):
    eab, disp = 1, 0
    if ea >= 0xe0 or (ea & 0xe7) == 0x05:
        if (ea >> 4) & 1:
            eab, disp = 3, rom.r16(pc + 1)
        else:
            eab, disp = 2, s8(rom.r8(pc + 1)) & 0xffff
    w = (ea >> 3) & 1
    sz = 'W' if w else 'B'
    op = rom.r8(pc + eab)
    if (ea & 0xf8) == 0xa8 and (op & 0xf8) == 0x90:
        return eab + 1, 'XCH      %s, %s' % (reg(ea & 7), reg(op & 7))
    if GENERAL[op >> 3] is not None:
        t = '%-9s' % ('%s.%s' % (GENERAL[op >> 3], sz))
        if (op & 0xf0) == 0x90:
            t += (creg(op & 7, w) if (op >> 3) & 1 else reg(op & 7)) + ', '
        t += fea(ea, disp)
        if (op & 0xf8) == 0x88:
            t += ', ' + creg(op & 7, w)
        elif (op & 0xf0) != 0x90:
            t += ', ' + reg(op & 7)
        return eab + 1, t
    if (op >> 6) & 1:
        t = '%-9s' % ('%s.%s' % (BITOPS[(op >> 4) & 3], sz))
        t += ('#%d' % (op & 15)) if (op >> 7) & 1 else reg(op & 7)
        return eab + 1, t + ', ' + fea(ea, disp)
    if (op & 0xf0) == 0x10 and ((ea & 0xf8) == 0xa0 or op >= 0x13):
        return eab + 1, '%-9s%s' % ('%s.%s' % (UNARY[op & 15], sz), fea(ea, disp))
    if (op & 0xfc) == 0x04 and (ea & 0xf0) != 0xa0:
        imm = ("#H'%04X" % rom.r16(pc + eab + 1)) if op & 1 else ("#H'%02X" % rom.r8(pc + eab + 1))
        return eab + (3 if op & 1 else 2), '%-9s%s, %s' % ('%s.%s' % ('MOV' if (op >> 1) & 1 else 'CMP', sz), imm, fea(ea, disp))
    if (op & 0xfa) == 0x08:
        return eab + 1, '%-9s#%s%d, %s' % ('ADD.' + sz, '-' if (op >> 2) & 1 else '', 2 if op & 1 else 1, fea(ea, disp))
    if op == 0x00:
        op2 = rom.r8(pc + eab + 1)
        if (op2 & 0xa8) == 0x80 and (ea & 0xf0) != 0xa0:
            if (op2 >> 4) & 1:
                return eab + 2, '%-9s%s, %s' % ('MOVTPE.' + sz, reg(op2 & 7), fea(ea, disp))
            return eab + 2, '%-9s%s, %s' % ('MOVFPE.' + sz, fea(ea, disp), reg(op2 & 7))
        if (op2 & 0xe8) == 0xa0 and (ea & 0xf8) == 0xa0:
            return eab + 2, '%-9s%s, %s' % ('DSUB.B' if (op2 >> 4) & 1 else 'DADD.B', reg(ea & 7), reg(op2 & 7))
    return 1, ".DATA.B  H'%02X" % ea


def misc(rom, pc, ea):
    op = rom.r8(pc + 1)
    page = pc & 0xff0000
    if ea == 0x11 and op >= 0xd0:
        eab, disp = 1, 0
        if op >= 0xe0:
            if (op >> 4) & 1:
                eab, disp = 3, rom.r16(pc + 2)
            else:
                eab, disp = 2, s8(rom.r8(pc + 2)) & 0xffff
        return eab + 1, '%-9s%s' % ('JSR' if (op >> 3) & 1 else 'JMP', fea(op, disp)), None
    if ea == 0x11 and op >= 0xc0:
        return 2, '%-9s@%s' % ('PJSR' if (op >> 3) & 1 else 'PJMP', reg(op & 7)), None
    if (op & 0xf8) == 0xb8:
        t = page | ((pc + 3 + s8(rom.r8(pc + 2))) & 0xffff)
        return 3, '%-9s%s, H\'%05X' % ('SCB/' + {1: 'F', 6: 'NE', 7: 'EQ'}.get(ea, '?'), reg(op & 7), t), t
    if ea == 0x11 and (op & 0xf7) == 0x14:
        if (op >> 3) & 1:
            return 4, "PRTD     #H'%04X" % rom.r16(pc + 2), None
        return 3, "PRTD     #H'%02X" % rom.r8(pc + 2), None
    if ea == 0x11 and op == 0x19:
        return 2, 'PRTS', None
    return 1, ".DATA.B  H'%02X" % ea, None


def immop(rom, pc, w):
    imm = rom.r16(pc + 1) if w else rom.r8(pc + 1)
    op = rom.r8(pc + (3 if w else 2))
    sz = 'W' if w else 'B'
    ok = ((op & 0xf0) != 0x90) if GENERAL[op >> 3] is not None else ((op & 0xc8) == 0x48 and op < 0x70)
    if not ok:
        return 1, ".DATA.B  H'%02X" % (0x0c if w else 0x04)
    name = ('%sC.%s' % (GENERAL[(op & 0xf0) >> 3], sz)) if (op & 0xc8) == 0x48 else ('%s.%s' % (GENERAL[op >> 3], sz))
    imms = ("#H'%04X" % imm) if w else ("#H'%02X" % imm)
    dst = creg(op & 7, w) if ((op >> 3) & 1 and 0x48 <= op < 0x90) else reg(op & 7)
    return (4 if w else 3), '%-9s%s, %s' % (name, imms, dst)


def dis(rom, pc):
    """(length, text, branch target or None) of the instruction at 24-bit address pc."""
    op = rom.r8(pc)
    page = pc & 0xff0000
    if op >= 0xa0 or (op & 0xe7) == 0x05:
        n, t = general(rom, pc, op)
        return n, t, None
    if op >= 0x60:
        w = (op >> 3) & 1
        disp = s8(rom.r8(pc + 1)) & 0xffff
        ea = (0xe6 if op >= 0x80 else 0x05) | (op & 0x08)
        if (op >> 4) & 1:
            return 2, '%-9s%s, %s' % ('MOV.' + ('W' if w else 'B'), reg(op & 7), fea(ea, disp)), None
        return 2, '%-9s%s, %s' % ('MOV.' + ('W' if w else 'B'), fea(ea, disp), reg(op & 7)), None
    if op >= 0x40:
        w = (op >> 3) & 1
        imm = ("#H'%04X" % rom.r16(pc + 1)) if w else ("#H'%02X" % rom.r8(pc + 1))
        return (3 if w else 2), '%-9s%s, %s' % (('MOV' if (op >> 4) & 1 else 'CMP') + '.' + ('W' if w else 'B'), imm, reg(op & 7)), None
    if op >= 0x20:
        if (op >> 4) & 1:
            t = page | ((pc + 3 + s16(rom.r16(pc + 1))) & 0xffff)
            return 3, "%-9sH'%05X" % (BRANCHES[op & 15], t), t
        t = page | ((pc + 2 + s8(rom.r8(pc + 1))) & 0xffff)
        return 2, "%-9sH'%05X" % (BRANCHES[op & 15], t), t
    if op == 0x00:
        return 1, 'NOP', None
    if op in (0x03, 0x13):
        t = (rom.r8(pc + 1) << 16) | rom.r16(pc + 2)
        return 4, "%-9s@H'%06X" % ('PJMP' if (op >> 4) & 1 else 'PJSR', t), t
    if op in (0x01, 0x06, 0x07, 0x11):
        return misc(rom, pc, op)
    if op == 0x02:
        return 2, 'LDM.W    @SP+, ' + reglist(rom.r8(pc + 1)), None
    if op in (0x04, 0x0c):
        n, t = immop(rom, pc, (op >> 3) & 1)
        return n, t, None
    if op == 0x08:
        v = rom.r8(pc + 1)
        return 2, 'TRAPA    ' + (("#H'%02X" % (v & 15)) if (v & 0xf0) == 0x10 else 'illegal'), None
    if op == 0x09:
        return 1, 'TRAP/VS', None
    if op == 0x0a:
        return 1, 'RTE', None
    if op in (0x0e, 0x1e):
        if (op >> 4) & 1:
            t = page | ((pc + 3 + s16(rom.r16(pc + 1))) & 0xffff)
            return 3, "BSR      H'%05X" % t, t
        t = page | ((pc + 2 + s8(rom.r8(pc + 1))) & 0xffff)
        return 2, "BSR      H'%05X" % t, t
    if op == 0x0f:
        return 1, 'UNLK     FP', None
    if op in (0x10, 0x18):
        t = page | rom.r16(pc + 1)
        return 3, "%-9s@H'%04X" % ('JSR' if (op >> 3) & 1 else 'JMP', rom.r16(pc + 1)), t
    if op == 0x12:
        return 2, 'STM.W    %s, @-SP' % reglist(rom.r8(pc + 1)), None
    if op in (0x14, 0x1c):
        return ((3, "RTD      #H'%04X" % rom.r16(pc + 1), None) if (op >> 3) & 1 else (2, "RTD      #H'%02X" % rom.r8(pc + 1), None))
    if op in (0x17, 0x1f):
        return ((3, "LINK     FP, #H'%04X" % rom.r16(pc + 1), None) if (op >> 3) & 1 else (2, "LINK     FP, #H'%02X" % rom.r8(pc + 1), None))
    if op == 0x19:
        return 1, 'RTS', None
    if op == 0x1a:
        return 1, 'SLEEP', None
    return 1, ".DATA.B  H'%02X" % op, None


def main():
    rom = Rom(sys.argv[1])
    pc = int(sys.argv[2], 0)
    count = int(sys.argv[3]) if len(sys.argv) > 3 else 40
    for _ in range(count):
        n, text, _t = dis(rom, pc)
        raw = ' '.join('%02X' % rom.r8(pc + i) for i in range(n))
        print('%06X  %-14s %s' % (pc, raw, text))
        pc = (pc & 0xff0000) | ((pc + n) & 0xffff)


if __name__ == '__main__':
    main()
