"""Runs single functions of the Sequential Take 5 Main OS 2.1.0.2 (Take5_Main_v2.1.0.2.syx) in unicorn, to read what
the instrument shows and what it does with what it gets.

The update file is decoded by tools/sequential/take5_ldr.py: an Analog Devices loader stream for an ADSP-SC57x (an ARM
Cortex-A5 beside two SHARC+ cores); the ARM application is its second executable, Thumb-2 code loaded at 0x89402000
(DDR) with its .bss in DDR and in the L2 SRAM (0x20000000). It is loaded here as the boot ROM would leave it (the
blocks written, the fills applied); unicorn runs it as a Cortex-A9 (the same ARMv7-A Thumb-2 and VFP instruction set).

Memory: DDR 0x89400000-0x89800000, L2 0x20000000-0x20040000, the system peripherals 0x30000000-0x32000000 as plain
memory (reads give what was last written). A call returns to STOP (a halfword the image never reaches).

    texts   the value display routine 0x89412FE4 (parameter, value, text buffer) for every value of each parameter;
            what it reads of the edit buffer (0x8961270C, one 16-bit word a parameter) is set first from `program`
            in:  [{param, max, program: {p: v}}]     out: [[text for 0..max], ...]

    python -I tools/sequential/take5_emu.py <Take5_Main_v2.1.0.2.syx> texts <in.json> <out.json>
"""
import json
import os
import struct
import sys

from unicorn import Uc, UcError, UC_ARCH_ARM, UC_MODE_THUMB, UC_HOOK_CODE
from unicorn.arm_const import (UC_CPU_ARM_CORTEX_A9, UC_ARM_REG_PC, UC_ARM_REG_SP, UC_ARM_REG_LR, UC_ARM_REG_R0, UC_ARM_REG_R1,
                               UC_ARM_REG_R2, UC_ARM_REG_R3, UC_ARM_REG_C1_C0_2, UC_ARM_REG_FPEXC)

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from take5_ldr import decode_syx, parse_ldr  # noqa: E402

DDR, DDR_SIZE = 0x89400000, 0x00400000
L2, L2_SIZE = 0x20000000, 0x00040000
SYS, SYS_SIZE = 0x30000000, 0x02000000
STACK = 0x897F0000
STOP = 0x897FFF00  # an address in DDR the code never reaches: a call returns here
EDIT = 0x8961270C  # the edit buffer: one 16-bit word a parameter (0x3BA words)
WORDS = 0x3BA
SHOW_VALUE = 0x89412FE4  # (parameter, value, char *out)


def load_app(syx):
    """The ARM application's blocks: [(address, bytes)] as the boot ROM writes them (fills expanded)."""
    u = decode_syx(syx)
    blocks, _ = parse_ldr(u)
    firsts = [i for i, b in enumerate(blocks) if not b.get('bad') and 'FIRST' in b['names']]
    out = []
    for b in blocks[firsts[1] + 1:firsts[2]]:
        if 'FILL' in b['names']:
            out.append((b['addr'], struct.pack('<I', b['arg']) * (b['count'] // 4) + bytes(b['count'] % 4)))
        elif b['data'] is not None:
            out.append((b['addr'], u[b['data']:b['data'] + b['count']]))
    return out


class Os:
    def __init__(self, blocks):
        self.uc = uc = Uc(UC_ARCH_ARM, UC_MODE_THUMB)
        uc.ctl_set_cpu_model(UC_CPU_ARM_CORTEX_A9)
        uc.mem_map(DDR, DDR_SIZE)
        uc.mem_map(L2, L2_SIZE)
        uc.mem_map(SYS, SYS_SIZE)
        for a, data in blocks:
            uc.mem_write(a, data)
        # the VFP on (CPACR cp10 / cp11 full access, FPEXC.EN)
        uc.reg_write(UC_ARM_REG_C1_C0_2, uc.reg_read(UC_ARM_REG_C1_C0_2) | (0xF << 20))
        uc.reg_write(UC_ARM_REG_FPEXC, 0x40000000)
        self.stubs = {}

    def stub(self, addr, fn=None, ret=0):
        """Answer the function at addr here: fn() runs, r0 = its result (or ret), back to lr."""
        def hook(uc, a, size, _):
            r = fn() if fn else ret
            uc.reg_write(UC_ARM_REG_R0, (r if r is not None else ret) & 0xFFFFFFFF)
            uc.reg_write(UC_ARM_REG_PC, uc.reg_read(UC_ARM_REG_LR))
        self.uc.hook_add(UC_HOOK_CODE, hook, begin=addr, end=addr)

    def reg(self, r):
        return self.uc.reg_read(r)

    def call(self, fn, *args, count=20_000_000):
        uc = self.uc
        uc.reg_write(UC_ARM_REG_SP, STACK)
        for r, v in zip((UC_ARM_REG_R0, UC_ARM_REG_R1, UC_ARM_REG_R2, UC_ARM_REG_R3), args):
            uc.reg_write(r, v & 0xFFFFFFFF)
        uc.reg_write(UC_ARM_REG_LR, STOP | 1)
        uc.emu_start(fn | 1, STOP, count=count)
        return uc.reg_read(UC_ARM_REG_R0)

    def cstr(self, a, n=64):
        b = bytes(self.uc.mem_read(a, n))
        return b.split(b'\0')[0].decode('latin1')

    def words(self, a, n):
        return list(struct.unpack(f'<{n}H', bytes(self.uc.mem_read(a, 2 * n))))

    def set_words(self, a, ws):
        self.uc.mem_write(a, struct.pack(f'<{len(ws)}H', *[int(w) & 0xFFFF for w in ws]))

    def poke(self, a, v, n=2):
        self.uc.mem_write(a, (int(v) & ((1 << (8 * n)) - 1)).to_bytes(n, 'little'))

    def peek(self, a, n=2):
        return int.from_bytes(self.uc.mem_read(a, n), 'little')

    def text(self, p, v):
        buf = STACK + 0x100
        self.uc.mem_write(buf, b'\0' * 64)
        self.call(SHOW_VALUE, p, v, buf)
        return self.cstr(buf)


def main():
    syx, mode, src, dst = sys.argv[1:5]
    blocks = load_app(open(syx, 'rb').read())
    items = json.load(open(src))
    t = Os(blocks)
    out = []
    if mode == 'texts':
        for it in items:
            for p, v in (it.get('program') or {}).items():
                t.poke(EDIT + 2 * int(p), v)
            texts = []
            for v in range(it['max'] + 1):
                try:
                    texts.append(t.text(it['param'], v))
                except UcError as e:
                    texts.append(f'!{e} @{t.reg(UC_ARM_REG_PC):x}')
                    break
            out.append(texts)
    json.dump(out, open(dst, 'w'))


if __name__ == '__main__':
    main()
