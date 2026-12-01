# Differential check of the JS Z80 (tools/art/emu/z80.mjs) against the Python one (tools/art/z80.py), the half run by
# Python: z80_diff.mjs writes a memory image and the cases, this runs each case and writes the state after every step.
#   python -I tools/art/emu/z80_diff.py <memory.bin> <cases.json> <out.json>
import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
from z80 import Z80  # noqa: E402


def main():
    mem0 = open(sys.argv[1], 'rb').read()
    cases = json.load(open(sys.argv[2]))
    out = []
    for case in cases:
        mem = bytearray(mem0)
        writes = []

        def rd(a):
            return mem[a & 0xFFFF]

        def wr(a, v):
            mem[a & 0xFFFF] = v & 0xFF
            writes.append([a & 0xFFFF, v & 0xFF])

        cpu = Z80(rd, wr, lambda p: (p & 0xFF) ^ 0x5A, lambda p, v: None)
        r = case['regs']
        cpu.r = [r['b'], r['c'], r['d'], r['e'], r['h'], r['l'], 0, r['a']]
        cpu.f = r['f']
        cpu.ix, cpu.iy, cpu.sp, cpu.pc = r['ix'], r['iy'], r['sp'], r['pc']
        states = []
        for _ in range(case['steps']):
            del writes[:]
            try:
                cpu.step()
            except Exception as e:  # an instruction the Python core does not know
                states.append({'error': str(e)})
                break
            states.append([cpu.pc, cpu.sp, cpu.r[7], cpu.f, cpu.r[0], cpu.r[1], cpu.r[2], cpu.r[3], cpu.r[4], cpu.r[5], cpu.ix, cpu.iy, list(writes)])
        out.append(states)
    json.dump(out, open(sys.argv[3], 'w'))


if __name__ == '__main__':
    main()
