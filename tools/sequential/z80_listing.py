# A recursive Z80 listing for the small Sequential Circuits ROMs (Drumtraks, TOM): follows jumps and calls from the
# entry points (reset, RST n, NMI 66h and any extra given), marks data where no code reaches, and lists the cross
# references. Uses the z80dis package (pip install z80dis). Run with python -I.
#
#   python -I tools/sequential/z80_listing.py rom.bin out.lst [extra entry hex ...] [--table addr:count ...]
#   --table A:N  a table of N little-endian code pointers at A (jump tables the code indexes)
import sys
from collections import defaultdict
from z80dis import z80

STOP = {'JP', 'JR', 'RET', 'RETI', 'RETN', 'HALT'}


def main(argv):
    rom_path, out = argv[0], argv[1]
    rest = argv[2:]
    rom = open(rom_path, 'rb').read()
    n = len(rom)
    entries = [0x00, 0x08, 0x10, 0x18, 0x20, 0x28, 0x30, 0x38, 0x66]
    tables = []
    i = 0
    while i < len(rest):
        if rest[i] == '--table':
            a, c = rest[i + 1].split(':')
            tables.append((int(a, 16), int(c)))
            i += 2
        else:
            entries.append(int(rest[i], 16))
            i += 1
    for a, c in tables:
        for k in range(c):
            entries.append(rom[a + 2 * k] | rom[a + 2 * k + 1] << 8)
    code = {}
    xref = defaultdict(set)
    todo = [e for e in entries if e < n]
    while todo:
        pc = todo.pop()
        while pc < n and pc not in code:
            d = z80.decode(rom[pc:pc + 4], pc)
            if d.status != z80.DECODE_STATUS.OK or d.len == 0:
                break
            txt = z80.disasm(rom[pc:pc + 4], pc)
            code[pc] = (d.len, txt)
            op = d.op.name
            tgt = None
            for (t, v) in d.operands:
                if t == z80.OPER_TYPE.ADDR and op in ('JP', 'JR', 'CALL', 'DJNZ'):
                    tgt = v
            if op == 'RST':
                tgt = d.operands[0][1]
            if tgt is not None:
                xref[tgt].add(pc)
                if tgt < n:
                    todo.append(tgt)
            uncond = op in ('RET', 'RETI', 'RETN', 'HALT') and len([o for o in d.operands if o[0] == z80.OPER_TYPE.COND]) == 0
            if op in ('JP', 'JR') and not any(o[0] == z80.OPER_TYPE.COND for o in d.operands):
                uncond = True
            # data references (LD A,(nn), LD HL,nn ...)
            for (t, v) in d.operands:
                if t in (z80.OPER_TYPE.ADDR_DEREF, z80.OPER_TYPE.IMM) and isinstance(v, int) and v > 0xff and op not in ('JP', 'JR', 'CALL', 'DJNZ'):
                    xref[v].add(pc)
            pc += d.len
            if uncond:
                break
    lines = []
    a = 0
    while a < n:
        if a in code:
            ln, txt = code[a]
            lab = ''
            if a in xref:
                lab = 'L%04X: ' % a
                refs = ' '.join('%04X' % r for r in sorted(xref[a])[:12])
                lines.append('%-7s ; <- %s' % ('', refs))
            raw = ' '.join('%02X' % b for b in rom[a:a + ln])
            lines.append('%04X  %-12s %s%s' % (a, raw, lab, txt))
            a += ln
        else:
            s = a
            while a < n and a not in code and a - s < 16:
                a += 1
            chunk = rom[s:a]
            asc = ''.join(chr(b) if 32 <= b < 127 else '.' for b in chunk)
            lines.append('%04X  db %-48s ; %s' % (s, ' '.join('%02X' % b for b in chunk), asc))
    # RAM references
    lines.append('')
    lines.append('; RAM / IO references')
    for v in sorted(xref):
        if v >= n:
            lines.append('; %04X <- %s' % (v, ' '.join('%04X' % r for r in sorted(xref[v]))))
    open(out, 'w').write('\n'.join(lines) + '\n')
    print('code bytes', sum(v[0] for v in code.values()), 'of', n)


if __name__ == '__main__':
    main(sys.argv[1:])
