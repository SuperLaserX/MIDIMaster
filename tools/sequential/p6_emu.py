"""Runs single functions of the Prophet-6 Main OS 1.7.5 (P6_Main_1.7.5.syx: a PIC32MZ MIPS32 image at 0x9D000000,
its 16-byte header included) in unicorn, to read what the instrument shows and what it does to a program it loads.

crt0 is followed: sp, gp 0x80007FF0, then its data init (0x9D09427C) copies .data; .bss stays zero. Then:

    globals  the global display routine 0x9D0870DC (position, global) for each value of each global, the value set
             first in the globals' words (0x80003684); a text drawn by 0x9D086E48 or a number by 0x9D086CC0
             in:  [[global, max], ...]           out: {global: [text for 0..max]}
    load     the program load 0x9D076050 (bank, program): the 1024 bytes read from the flash (its SPI port fed
             here), one word per parameter into the edit buffer (0x80000280), then the format upgrades by
             parameter 105 (the version)
             in:  [[1024 bytes], ...]            out: [[896 parameters], ...]
    clamp    0x9D080CB4, what a received edit buffer goes through: a value over its maximum becomes its default
             in:  [[1024 bytes], ...]            out: [[896 parameters], ...]

    python -I tools/sequential/p6_emu.py <P6_Main_1.7.5.syx> globals|load|clamp <in.json> <out.json>
"""
import json
import sys

from unicorn import Uc, UcError, UC_ARCH_MIPS, UC_MODE_MIPS32, UC_MODE_LITTLE_ENDIAN, UC_HOOK_CODE, UC_HOOK_MEM_READ
from unicorn.mips_const import (UC_CPU_MIPS32_74KF, UC_MIPS_REG_CP0_STATUS, UC_MIPS_REG_PC, UC_MIPS_REG_SP, UC_MIPS_REG_GP, UC_MIPS_REG_RA, UC_MIPS_REG_A0, UC_MIPS_REG_A1,
                                UC_MIPS_REG_A2, UC_MIPS_REG_A3, UC_MIPS_REG_V0)

FLASH, RAM, SFR = 0x1D000000, 0x00000000, 0x1F800000
GP = 0x80007FF0
STOP = 0x9D0011B0  # crt0's last delay slot: the return address that ends a call
DATA_INIT = 0x9D09427C
GLOBAL_SHOW, SHOW_TEXT, SHOW_NUMBER = 0x9D0870DC, 0x9D086E48, 0x9D086CC0
GLOBALS = 0x80003684
LOAD, FLASH_READ, VOICE_SEND, LOAD_FLAG = 0x9D076050, 0x9D075F7C, 0x9D08917C, 0x9D0950C0
CLAMP = 0x9D080CB4
EDIT = 0x80000280
SPI_STAT, SPI_BUF = 0xBF821410, 0xBF821420
PARAMS = 896


def unpack_os(syx):
    body = syx[4:-1]
    out = bytearray()
    for i in range(0, len(body) - 1170, 1171):
        blk = body[i:i + 1171]
        for g in range(0, 1171, 8):
            ms = blk[g]
            for k in range(7):
                if g + 1 + k < 1171:
                    out.append(blk[g + 1 + k] | (((ms >> k) & 1) << 7))
    return bytes(out)


def phys(a):
    return a & 0x1FFFFFFF


class Os:
    def __init__(self, image):
        self.uc = uc = Uc(UC_ARCH_MIPS, UC_MODE_MIPS32 + UC_MODE_LITTLE_ENDIAN)
        uc.ctl_set_cpu_model(UC_CPU_MIPS32_74KF)  # the PIC32MZ's DSP instructions (lwx, lbux)
        uc.mem_map(FLASH, 0x100000)
        uc.mem_map(RAM, 0x80000)
        uc.mem_map(SFR, 0x100000)
        uc.mem_map(0x1FC00000, 0x10000)
        uc.mem_write(FLASH, image[:0x100000])
        uc.reg_write(UC_MIPS_REG_CP0_STATUS, uc.reg_read(UC_MIPS_REG_CP0_STATUS) | 0x01000000)  # MX, as crt0 sets it
        self.shown = []
        self.feed = []
        self.stubs = {VOICE_SEND: None, FLASH_READ: None, LOAD_FLAG: None}
        uc.hook_add(UC_HOOK_CODE, self._code)
        uc.hook_add(UC_HOOK_MEM_READ, self._read, begin=SFR, end=SFR + 0xFFFFF)
        self.call(DATA_INIT)

    def _code(self, uc, addr, size, _):
        if addr == SHOW_TEXT:
            self.shown.append(self.cstr(uc.reg_read(UC_MIPS_REG_A1), 8))
        elif addr == SHOW_NUMBER:
            self.shown.append(str(uc.reg_read(UC_MIPS_REG_A1)))
        elif addr not in self.stubs:
            return
        uc.reg_write(UC_MIPS_REG_V0, 0)
        uc.reg_write(UC_MIPS_REG_PC, uc.reg_read(UC_MIPS_REG_RA))

    def _read(self, uc, access, addr, size, value, _):
        if addr == phys(SPI_STAT):
            uc.mem_write(addr, (1).to_bytes(4, 'little'))
        elif addr == phys(SPI_BUF):
            uc.mem_write(addr, (self.feed.pop(0) if self.feed else 0).to_bytes(4, 'little'))

    def call(self, fn, *args):
        uc = self.uc
        uc.reg_write(UC_MIPS_REG_SP, 0x8007F000)
        uc.reg_write(UC_MIPS_REG_GP, GP)
        for r, v in zip((UC_MIPS_REG_A0, UC_MIPS_REG_A1, UC_MIPS_REG_A2, UC_MIPS_REG_A3), args):
            uc.reg_write(r, v)
        uc.reg_write(UC_MIPS_REG_RA, STOP)
        uc.emu_start(fn, STOP, count=5_000_000)

    def cstr(self, a, n=48):
        b = bytes(self.uc.mem_read(phys(a), n))
        return b.split(b'\0')[0].decode('latin1')

    def words(self, a, n):
        b = bytes(self.uc.mem_read(phys(a), 2 * n))
        return [int.from_bytes(b[2 * i:2 * i + 2], 'little') for i in range(n)]

    def show_global(self, g, v):
        self.uc.mem_write(phys(GLOBALS + 2 * g), v.to_bytes(2, 'little'))
        self.shown = []
        self.call(GLOBAL_SHOW, 6, g)
        return ' '.join(self.shown)

    def load(self, program):
        # per parameter word the loop reads the SPI buffer twice: a flush, then the byte
        self.feed = [x for b in program for x in (0, int(b))]
        self.call(LOAD, 0, 0)
        return self.words(EDIT, PARAMS)

    def clamp(self, program):
        self.uc.mem_write(phys(EDIT), b''.join(int(x).to_bytes(2, 'little') for x in program))
        self.call(CLAMP)
        return self.words(EDIT, PARAMS)


def main():
    syx, mode, src, dst = sys.argv[1:5]
    t = Os(unpack_os(open(syx, 'rb').read()))
    items = json.load(open(src))
    if mode == 'globals':
        out = {}
        for g, mx in items:
            texts = []
            for v in range(mx + 1):
                try:
                    texts.append(t.show_global(g, v))
                except UcError as e:
                    texts.append(f'!{e} @{t.uc.reg_read(UC_MIPS_REG_PC):x}')
                    break
            out[str(g)] = texts
    else:
        out = [(t.load if mode == 'load' else t.clamp)(p) for p in items]
    json.dump(out, open(dst, 'w'))


if __name__ == '__main__':
    main()
