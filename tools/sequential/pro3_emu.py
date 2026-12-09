"""Runs the Sequential Pro 3 Main OS 1.2.1.0 (Pro3_Main_1.2.1.0.syx) in unicorn: boots it and runs single functions, to
read what the instrument shows and what it does with what it gets. (Work in progress: boot only.)

python -I tools/sequential/pro3_emu.py <Pro3_Main_1.2.1.0.syx> boot
"""
import json
import os
import struct
import sys

from unicorn import Uc, UcError, UC_ARCH_ARM, UC_MODE_THUMB, UC_HOOK_CODE, UC_HOOK_INTR, UC_HOOK_MEM_UNMAPPED
from unicorn.arm_const import (UC_CPU_ARM_CORTEX_A9, UC_ARM_REG_PC, UC_ARM_REG_SP, UC_ARM_REG_LR, UC_ARM_REG_R0, UC_ARM_REG_R1,
                               UC_ARM_REG_R2, UC_ARM_REG_R3, UC_ARM_REG_R4, UC_ARM_REG_R5, UC_ARM_REG_R6, UC_ARM_REG_R7,
                               UC_ARM_REG_C1_C0_2, UC_ARM_REG_FPEXC)
REGS = [UC_ARM_REG_R0, UC_ARM_REG_R1, UC_ARM_REG_R2, UC_ARM_REG_R3, UC_ARM_REG_R4, UC_ARM_REG_R5, UC_ARM_REG_R6, UC_ARM_REG_R7]

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from take5_ldr import parse_ldr  # noqa: E402
from pro3_ldr import decode_syx  # noqa: E402

DDR, DDR_SIZE = 0x88000000, 0x01000000
L2, L2_SIZE = 0x20000000, 0x00100000
SYS, SYS_SIZE = 0x30000000, 0x02000000
SHL1, SHL1_SIZE = 0x28000000, 0x01000000
SHDDR, SHDDR_SIZE = 0x80000000, 0x01000000
STACK = 0x88FF0000
STOP = 0x88FFFF00
FLASH, FLASH_SIZE = 0x60000000, 0x01000000
ENTRY = 0x88402001
MAIN_BEFORE_RUN = 0x88426AE8  # main's call of 0x884054C4 (the scheduler start)
FLASH_READ, FLASH_WRITE = 0x8842AC0C, 0x8842AEC0
# hardware only, answered here: (address, r0)
BOOT_STUBS = [
    (0x8842FE20, 0),  # the L1 / L2 cache set-up (the PL310 L2 cache controller at 0x10000000)
    (0x8840ACE8, 0), (0x8840AD28, 0), (0x8840AD74, 0), (0x8840AD86, 0),  # delays (a timer tick count, busy loops)
    (0x8842B1EC, 0), (0x8842B0F4, 0),  # the display controller's set-up (bit-banged, polls its status)
    (0x8842A8C0, 0),  # the SPI flash set-up (pins, SPI2, the flash's status register polled); reads / writes modelled
]


def load_app(syx):
    u = decode_syx(syx)
    blocks, _ = parse_ldr(u)
    firsts = [i for i, b in enumerate(blocks) if not b.get('bad') and 'FIRST' in b['names']]
    out = []
    for b in blocks[firsts[1] + 1:firsts[2]]:
        if 'FILL' in b['names']:
            out.append((b['addr'], (struct.pack('<I', b['arg']) * (b['count'] // 4 + 1))[:b['count']]))
        elif b['data'] is not None:
            out.append((b['addr'], u[b['data']:b['data'] + b['count']]))
    return out


class Os:
    def __init__(self, blocks):
        self.uc = uc = Uc(UC_ARCH_ARM, UC_MODE_THUMB)
        uc.ctl_set_cpu_model(UC_CPU_ARM_CORTEX_A9)
        for base, size in ((DDR, DDR_SIZE), (L2, L2_SIZE), (SYS, SYS_SIZE), (SHL1, SHL1_SIZE), (SHDDR, SHDDR_SIZE), (FLASH, FLASH_SIZE)):
            uc.mem_map(base, size)
        uc.mem_write(FLASH, bytes([0xFF]) * FLASH_SIZE)
        for a, data in blocks:
            uc.mem_write(a, data)
        uc.reg_write(UC_ARM_REG_C1_C0_2, uc.reg_read(UC_ARM_REG_C1_C0_2) | (0xF << 20))
        uc.reg_write(UC_ARM_REG_FPEXC, 0x40000000)
        self.flash_writes = []

    def stub(self, addr, fn=None, ret=0):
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

    def peek(self, a, n=2):
        return int.from_bytes(self.uc.mem_read(a, n), 'little')

    def poke(self, a, v, n=2):
        self.uc.mem_write(a, (int(v) & ((1 << (8 * n)) - 1)).to_bytes(n, 'little'))

    def _flash_read(self):
        a, dst, n = self.reg(UC_ARM_REG_R0), self.reg(UC_ARM_REG_R1), self.reg(UC_ARM_REG_R2)
        if a > 0xFFFFFF or n > FLASH_SIZE - a:
            return 3
        self.uc.mem_write(dst, bytes(self.uc.mem_read(FLASH + a, n)))
        return 0

    def _flash_write(self):
        a, src, n = self.reg(UC_ARM_REG_R0), self.reg(UC_ARM_REG_R1), self.reg(UC_ARM_REG_R2)
        if a > 0xFFFFFF or n > FLASH_SIZE - a:
            return 4
        self.uc.mem_write(FLASH + a, bytes(self.uc.mem_read(src, n)))
        self.flash_writes.append((a, n))
        return 0

    def skip_busy_loops(self):
        """Delay loops 'nop; subs rN,#1; bne nop': the counter set to 1 when the loop starts."""
        import re
        img = bytes(self.uc.mem_read(0x88402000, 0x88438E68 - 0x88402000))
        for m in re.finditer(rb'\x00\xbf\x01([\x38-\x3f])[\xfb-\xfc]\xd1', img):
            a = 0x88402000 + m.start()
            reg = REGS[m.group(1)[0] & 7]
            self.uc.hook_add(UC_HOOK_CODE, lambda uc, addr, size, _, r=reg: uc.reg_write(r, 1), begin=a, end=a)

    def boot(self, count=400_000_000, trace=False):
        uc = self.uc
        for a, r in BOOT_STUBS:
            self.stub(a, ret=r)
        self.skip_busy_loops()
        self.stub(FLASH_READ, self._flash_read)
        self.stub(FLASH_WRITE, self._flash_write)
        self.intr = []
        uc.hook_add(UC_HOOK_INTR, lambda uc_, n, _: self.intr.append((n, uc_.reg_read(UC_ARM_REG_PC))))
        uc.reg_write(UC_ARM_REG_SP, STACK)
        uc.emu_start(ENTRY, MAIN_BEFORE_RUN, count=count)
        return uc.reg_read(UC_ARM_REG_PC)


def main():
    syx, mode = sys.argv[1:3]
    blocks = load_app(open(syx, 'rb').read())
    if mode == 'boot':
        t = Os(blocks)
        seen = {}

        def hk(uc, a, s, d):
            seen[a] = seen.get(a, 0) + 1
        t.uc.hook_add(UC_HOOK_CODE, hk)
        try:
            pc = t.boot(count=int(sys.argv[3]) if len(sys.argv) > 3 else 50_000_000)
            print('stopped at', hex(pc))
        except UcError as e:
            print('error', e, hex(t.reg(UC_ARM_REG_PC)), 'lr', hex(t.reg(UC_ARM_REG_LR)))
        top = sorted(seen.items(), key=lambda kv: -kv[1])[:20]
        print('hot', [(hex(a), n) for a, n in top])
        print('intr', t.intr[:5])


if __name__ == '__main__':
    main()
