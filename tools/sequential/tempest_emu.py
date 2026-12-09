"""Runs single functions of the DSI Tempest Main OS 1.5.0.2 (a MIPS32 PIC32 image at 0x9D000000) in unicorn.

The sound parameters live in external RAM, one byte per parameter, read and written through two routines that are
hooked here (0x9D0444E0 get (beat, sound, parameter), 0x9D044454 set (beat, sound, parameter, value)); the MIDI byte
sender 0x9D060608 (port, byte) is hooked to collect what goes out. Modes:

    display  the sound parameter display routine 0x9D004AA8 (beat, sound, parameter) for every value of each
             parameter, the others at their defaults: out.json {param: [text for 0..max]}
    export   the "Export Sound over MIDI" sender 0x9D040C74 (port, beat, sound) for each sound given:
             out.json [[sysex bytes], ...] (in.json: [[147 parameter values], ...])
    import   the receiver's unpacker 0x9D031C20 (133 unpacked bytes -> 147 parameters, with its range and version
             fixes) for each block given: out.json [[147 values], ...] (in.json: [[133 bytes], ...])

    python -I tools/sequential/tempest_emu.py <Tempest_Main.syx> display|export|import <in.json> <out.json>

display's in.json: [[param, max] or [param, max, {other param: value}], ...]; the keys of out.json are
"param" or "param/other=value".
"""
import json
import sys

from unicorn import Uc, UcError, UC_ARCH_MIPS, UC_MODE_MIPS32, UC_MODE_LITTLE_ENDIAN, UC_HOOK_CODE, UC_HOOK_MEM_UNMAPPED
from unicorn.mips_const import (UC_MIPS_REG_PC, UC_MIPS_REG_SP, UC_MIPS_REG_GP, UC_MIPS_REG_RA, UC_MIPS_REG_V0,
                                UC_MIPS_REG_A0, UC_MIPS_REG_A1, UC_MIPS_REG_A2, UC_MIPS_REG_A3)

FLASH, RAM, SFR = 0x1D000000, 0x00000000, 0x1F800000
DATA = (0x794A4, 0x1A4)        # crt0: .data source in the image and its length (to 0xA0000000)
GP = 0xA0008190
STOP = 0x9D07D180              # a crt0 address used as the return that ends a call
TABLE = 0x9D0736EC             # 158 records {bits, max, default, name, short name}
GET, SET, SEND = 0x9D0444E0, 0x9D044454, 0x9D060608
DISPLAY, EXPORT, UNPACK = 0x9D004AA8, 0x9D040C74, 0x9D031C20
SRC, DST = 0xA001E000, 0xA001E100
COUNT = 158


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


class Tempest:
    def __init__(self, image):
        self.image = image
        self.uc = uc = Uc(UC_ARCH_MIPS, UC_MODE_MIPS32 + UC_MODE_LITTLE_ENDIAN)
        uc.mem_map(FLASH, 0x100000)
        uc.mem_map(RAM, 0x20000)
        uc.mem_map(SFR, 0x100000)
        uc.mem_map(0x1FC00000, 0x10000)
        uc.mem_write(FLASH, image)
        uc.mem_write(phys(0xA0000000), image[DATA[0]:DATA[0] + DATA[1]])
        uc.reg_write(UC_MIPS_REG_GP, GP)
        self.values = self.defaults()
        self.sent = []
        uc.hook_add(UC_HOOK_CODE, self._code)
        uc.hook_add(UC_HOOK_MEM_UNMAPPED, self._unmapped)

    def record(self, p):
        a = TABLE - 0x9D000000 + 20 * p
        return [int.from_bytes(self.image[a + 4 * k:a + 4 * k + 4], 'little') for k in range(3)]

    def defaults(self):
        return [self.record(p)[2] for p in range(COUNT)]

    def _unmapped(self, uc, access, address, size, value, user):
        print('unmapped', hex(address), 'pc', hex(uc.reg_read(UC_MIPS_REG_PC)), file=sys.stderr)
        return False

    def _code(self, uc, address, size, user):
        if address == GET:
            p = uc.reg_read(UC_MIPS_REG_A2) & 0xFFFF
            uc.reg_write(UC_MIPS_REG_V0, self.values[p] if p < len(self.values) else 0)
        elif address == SET:
            p = uc.reg_read(UC_MIPS_REG_A2) & 0xFFFF
            if p < len(self.values):
                self.values[p] = uc.reg_read(UC_MIPS_REG_A3) & 0xFF
        elif address == SEND:
            self.sent.append(uc.reg_read(UC_MIPS_REG_A1) & 0xFF)
        else:
            return
        uc.reg_write(UC_MIPS_REG_PC, uc.reg_read(UC_MIPS_REG_RA))

    def call(self, fn, *args):
        uc = self.uc
        uc.reg_write(UC_MIPS_REG_SP, 0xA001FF00)
        for r, v in zip((UC_MIPS_REG_A0, UC_MIPS_REG_A1, UC_MIPS_REG_A2, UC_MIPS_REG_A3), args):
            uc.reg_write(r, v)
        uc.reg_write(UC_MIPS_REG_RA, STOP)
        uc.emu_start(fn, STOP, count=5_000_000)
        return uc.reg_read(UC_MIPS_REG_V0)

    def cstr(self, a, n=64):
        b = bytes(self.uc.mem_read(phys(a), n))
        return b.split(b'\0')[0].decode('latin1')


def main():
    syx, mode, src, dst = sys.argv[1:5]
    t = Tempest(unpack_os(open(syx, 'rb').read()))
    out = {} if mode == 'display' else []
    for item in json.load(open(src)):
        if mode == 'display':
            p, mx = item[:2]
            over = item[2] if len(item) > 2 else {}
            texts = []
            for v in range(mx + 1):
                t.values = t.defaults()
                for q, w in over.items():
                    t.values[int(q)] = w
                t.values[p] = v
                try:
                    texts.append(t.cstr(t.call(DISPLAY, 0, 0, p)))
                except UcError as e:
                    texts.append(f'!{e} @{t.uc.reg_read(UC_MIPS_REG_PC):x}')
                    break
            out['/'.join([str(p)] + [f'{q}={w}' for q, w in over.items()])] = texts
        elif mode == 'export':
            t.values = list(item) + t.defaults()[len(item):]
            t.sent = []
            t.call(EXPORT, 0, 0, 0)
            out.append(t.sent)
        else:
            t.uc.mem_write(phys(SRC), bytes(item) + bytes(160 - len(item)))
            t.uc.mem_write(phys(DST), bytes(160))
            t.call(UNPACK, SRC, DST)
            out.append(list(t.uc.mem_read(phys(DST), 147)))
    json.dump(out, open(dst, 'w'))


if __name__ == '__main__':
    main()
