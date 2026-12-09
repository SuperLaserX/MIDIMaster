"""Runs single functions of a DSI PIC32 OS (Pro 2 Main 1.4.0.1, Prophet 12 Main 1.4.2.3: MIPS32 images at
0x9D000000, some MIPS16e) in unicorn, to read what the instrument shows for each parameter value.

Each image's crt0 is followed: sp, gp, .data copied (the profile below), .bss left zero. Then:

    display  the program parameter display routine for each value: out.json {param: [text for 0..max]}
    globals  the global display routine for each value of each global (set first in the globals' words)

    python -I tools/sequential/pro2_emu.py <os.syx> display|globals <params.json> <out.json> [pro2|p12]

params.json: [[param, max], ...].
"""
import json
import sys

from unicorn import Uc, UcError, UC_ARCH_MIPS, UC_MODE_MIPS32, UC_MODE_LITTLE_ENDIAN
from unicorn.mips_const import (UC_MIPS_REG_PC, UC_MIPS_REG_SP, UC_MIPS_REG_GP, UC_MIPS_REG_RA, UC_MIPS_REG_A0, UC_MIPS_REG_A1,
                                UC_MIPS_REG_A2, UC_MIPS_REG_A3)

FLASH, RAM, SFR = 0x1D000000, 0x00000000, 0x1F800000
BUF = 0xA001F000
# per OS: crt0's .data source and length, gp, a crt0 address used as the return that ends a call; the display
# routines and how their arguments go (p = parameter, v = value, b = the text buffer)
PROFILES = {
    'pro2': {'data': (0x7C0B4, 0xD08), 'gp': 0xA0008CE0, 'stop': 0x9D07FF80,
             'display': (0x9D001E4C, 'pvb'), 'global': (0x9D002544, 'pb'), 'globals': 0xA0007368},
    'p12': {'data': (0x72D4C, 0x714), 'gp': 0xA00086F0, 'stop': 0x9D07D180,
            'display': (0x9D01AFAC, '0pvb'), 'global': (0x9D01B6C0, 'pb'), 'globals': 0xA00027B4},
}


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
    def __init__(self, image, prof):
        self.prof = prof
        self.uc = uc = Uc(UC_ARCH_MIPS, UC_MODE_MIPS32 + UC_MODE_LITTLE_ENDIAN)
        uc.mem_map(FLASH, 0x100000)
        uc.mem_map(RAM, 0x40000)
        uc.mem_map(SFR, 0x100000)
        uc.mem_map(0x1FC00000, 0x10000)
        uc.mem_write(FLASH, image)
        src, n = prof['data']
        uc.mem_write(phys(0xA0000000), image[src:src + n])
        uc.reg_write(UC_MIPS_REG_GP, prof['gp'])

    def call(self, fn, *args):
        uc = self.uc
        uc.reg_write(UC_MIPS_REG_SP, 0xA001E000)
        for r, v in zip((UC_MIPS_REG_A0, UC_MIPS_REG_A1, UC_MIPS_REG_A2, UC_MIPS_REG_A3), args):
            uc.reg_write(r, v)
        uc.reg_write(UC_MIPS_REG_RA, self.prof['stop'])
        uc.emu_start(fn, self.prof['stop'], count=2_000_000)

    def cstr(self, a, n=48):
        b = bytes(self.uc.mem_read(phys(a), n))
        return b.split(b'\0')[0].decode('latin1')

    def show(self, entry, p, v):
        fn, order = entry
        args = [{'0': 0, 'p': p, 'v': v, 'b': BUF}[c] for c in order]
        self.uc.mem_write(phys(BUF), bytes(48))
        self.call(fn, *args)
        return self.cstr(BUF)


def main():
    syx, mode, src, dst = sys.argv[1:5]
    prof = PROFILES[sys.argv[5] if len(sys.argv) > 5 else 'pro2']
    t = Os(unpack_os(open(syx, 'rb').read()), prof)
    out = {}
    for p, mx in json.load(open(src)):
        texts = []
        for v in range(mx + 1):
            try:
                if mode == 'display':
                    texts.append(t.show(prof['display'], p, v))
                else:
                    t.uc.mem_write(phys(prof['globals'] + 2 * p), v.to_bytes(2, 'little'))
                    texts.append(t.show(prof['global'], p, v))
            except UcError as e:
                texts.append(f'!{e} @{t.uc.reg_read(UC_MIPS_REG_PC):x}')
                break
        out[str(p)] = texts
    json.dump(out, open(dst, 'w'))


if __name__ == '__main__':
    main()
