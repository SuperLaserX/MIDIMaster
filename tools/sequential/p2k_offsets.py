"""Which bytes of the Prophet 2000 OS's records each routine reads or writes, from a Ghidra listing (P2kDecomp.java's
.lst output: "  addr  MNEMONIC operands"). Tracks, inside each function and in straight order, the registers loaded
with a record pointer (LDU/LDX/LDY/LDD <0x20 the current sound, <0x47 the current preset, <0x4b the current map;
LEA n,R moves it) and lists the "n,R" operands used while a register holds one. A rough static pass (branches are not
followed): the emulator confirms what matters. Read only.

Usage: python -I tools/sequential/p2k_offsets.py LISTING
"""
import sys, re, collections

BASES = {'0x20': 'sound', '0x47': 'preset', '0x4b': 'map'}
lines = open(sys.argv[1], encoding='utf-8', errors='replace').read().splitlines()
uses = collections.defaultdict(lambda: collections.defaultdict(set))
held = {}
func = '?'
for ln in lines:
    if ln.startswith('===='):
        func = ln.split('@')[-1].strip()
        held = {}
        continue
    m = re.match(r'\s+([0-9a-f]+)\s+(\S+)\s*(.*)', ln)
    if not m:
        continue
    addr, mn, ops = m.group(1), m.group(2).upper(), m.group(3)
    lm = re.match(r'LD([UXYD])$', mn)
    if lm:
        r = lm.group(1)
        mm = re.match(r'<(0x[0-9a-f]+)$', ops)
        if mm and mm.group(1) in BASES:
            held[r] = (BASES[mm.group(1)], 0)
            continue
    # indexed operand uses
    for mm in re.finditer(r'(-?0x[0-9a-f]+|-?\d+|[AB]),([UXY])\+*\b', ops):
        off, r = mm.group(1), mm.group(2)
        if r in held and off not in ('A', 'B'):
            kind, base = held[r]
            o = int(off, 16) if 'x' in off else int(off)
            uses[kind][base + o].add('%s:%s %s' % (addr, mn, ops))
    mm = re.match(r',([UXY])$', ops)
    if mm and mm.group(1) in held and not mn.startswith('LEA'):
        kind, base = held[mm.group(1)]
        uses[kind][base].add('%s:%s %s' % (addr, mn, ops))
    le = re.match(r'LEA([UXYS])$', mn)
    if le:
        dst = le.group(1)
        mm = re.match(r'(-?0x[0-9a-f]+|-?\d+)?,([UXY])$', ops)
        if mm and mm.group(2) in held:
            kind, base = held[mm.group(2)]
            o = mm.group(1)
            o = 0 if o is None else (int(o, 16) if 'x' in o else int(o))
            held[dst] = (kind, base + o)
            continue
        held.pop(dst, None)
        continue
    tm = re.match(r'TFR$', mn)
    if tm:
        a, b = [x.strip().upper() for x in ops.split(',')]
        if a in held:
            held[b] = held[a]
        else:
            held.pop(b, None)
        continue
    if lm:
        held.pop(lm.group(1), None)
    if mn in ('JSR', 'LBSR', 'BSR', 'RTS', 'JMP', 'PULS', 'PULU'):
        if mn in ('RTS', 'JMP'):
            held = {}
for kind in ('sound', 'preset', 'map'):
    print('==', kind)
    for off in sorted(uses[kind]):
        s = sorted(uses[kind][off])
        print('%3d (%d uses) %s' % (off, len(s), ' | '.join(s[:6])))
