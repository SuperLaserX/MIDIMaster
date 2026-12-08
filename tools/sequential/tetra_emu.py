"""Runs the Tetra's Main OS 1.5 (a PIC32 / MIPS32 image at 0x9D000000) in unicorn, far enough to take MIDI.

The image's crt0 (0x9D01D020) is followed: sp = 0xA0008000, gp = 0xA0008020, .bss cleared, .data copied from
0x9D01C6EC. main()'s hardware set-up is not run; instead the globals the MIDI code reads are set (SysEx on, all
channels, parameters received), bytes go into the MIDI ring the way the UART interrupt puts them (0x9D016EB0), and
the parser step (0x9D00B688) runs until the ring is empty. What the OS sends (0x9D010658 / 0x9D0106BC) is
collected. Memory: kseg0 / kseg1 addresses map to physical (flash 0x1D000000, RAM 0x00000000, SFRs 0x1F800000).

    python -I tools/sequential/tetra_emu.py <Tetra_Main_1.5.syx> <requests.json> <out.json>

requests.json: [{"name", "steps": [[message, ...], ...], "diff": [address, count, "b"|"h"|"w"], "read": [[address,
count, kind]...], "globals": {index: value}, "poke": [[address, value, size]...]}]; each case starts from a fresh state. out.json: per case the bytes sent
(per step), the changes in "diff" after each step ([index, old, new]), and the memory read at the end.
"""
import json
import sys

from unicorn import Uc, UcError, UC_ARCH_MIPS, UC_MODE_MIPS32, UC_MODE_LITTLE_ENDIAN, UC_HOOK_CODE, UC_HOOK_MEM_UNMAPPED
from unicorn.mips_const import (UC_MIPS_REG_PC, UC_MIPS_REG_SP, UC_MIPS_REG_GP, UC_MIPS_REG_RA, UC_MIPS_REG_A0,
                                UC_MIPS_REG_V0)

FLASH, RAM, SFR = 0x1D000000, 0x00000000, 0x1F800000
ENTRY_PARSE, RING_PUT = 0x9D00B688, 0x9D016EB0
SENDERS = (0x9D010658, 0x9D0106BC, 0x9D0105A0)  # the MIDI out byte senders
GLOBALS = 0xA000189C
STOP = 0x9D000008  # "b ." after main's call: a return address that ends a call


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


class Tetra:
    def __init__(self, image):
        self.image = image
        self.uc = uc = Uc(UC_ARCH_MIPS, UC_MODE_MIPS32 + UC_MODE_LITTLE_ENDIAN)
        uc.mem_map(FLASH, 0x40000)
        uc.mem_map(RAM, 0x10000)
        uc.mem_map(SFR, 0x100000)
        uc.mem_map(0x1FC00000, 0x10000)
        uc.mem_write(FLASH, image)
        self.sent = []
        self.steps = 0
        uc.hook_add(UC_HOOK_CODE, self._code)
        uc.hook_add(UC_HOOK_MEM_UNMAPPED, self._unmapped)
        # crt0: .bss cleared (fresh map), .data copied
        uc.mem_write(phys(0xA0000000), image[0x1C6EC:0x1C6EC + 0x40])
        uc.reg_write(UC_MIPS_REG_GP, 0xA0008020)

    def _unmapped(self, uc, access, address, size, value, user):
        print('unmapped', hex(address), 'pc', hex(uc.reg_read(UC_MIPS_REG_PC)))
        return False

    def _code(self, uc, address, size, user):
        self.steps += 1
        if address in SENDERS:
            self.sent.append(uc.reg_read(UC_MIPS_REG_A0) & 0xFF)
            uc.reg_write(UC_MIPS_REG_PC, uc.reg_read(UC_MIPS_REG_RA))
        elif address == STOP:
            uc.emu_stop()
        elif self.steps > self.limit:
            print('step limit at', hex(address))
            uc.emu_stop()

    def call(self, fn, a0=0, limit=5_000_000):
        uc = self.uc
        self.steps, self.limit = 0, limit
        uc.reg_write(UC_MIPS_REG_SP, 0xA0007F00)
        uc.reg_write(UC_MIPS_REG_A0, a0)
        uc.reg_write(UC_MIPS_REG_RA, STOP)
        uc.emu_start(fn, STOP)
        return uc.reg_read(UC_MIPS_REG_V0)

    def w16(self, a):
        return int.from_bytes(self.uc.mem_read(phys(a), 2), 'little')

    def gp16(self, off):
        return self.w16(0xA0008020 + off)

    def read(self, a, n, kind):
        if kind == 'b':
            return list(self.uc.mem_read(phys(a), n))
        if kind == 'h':
            return [self.w16(a + 2 * i) for i in range(n)]
        return [int.from_bytes(self.uc.mem_read(phys(a + 4 * i), 4), 'little') for i in range(n)]

    def set_global(self, i, v):
        self.uc.mem_write(phys(GLOBALS + 4 * i), int(v).to_bytes(4, 'little'))

    def feed(self, msg):
        for b in msg:
            self.call(RING_PUT, b)
        # the parser step until both read indices reach the write index
        for _ in range(len(msg) + 50):
            w, r = self.gp16(-0x7E5C), self.gp16(-0x7E5A)
            if w == r:
                break
            self.call(ENTRY_PARSE)


def main():
    syx, reqs, out = sys.argv[1:4]
    image = unpack_os(open(syx, 'rb').read())
    cases = json.load(open(reqs))
    results = []
    for case in cases:
        t = Tetra(image)
        # what main() leaves for MIDI: channel All, NRPN and CC received, controllers and SysEx on
        g = {0: 12, 1: 50, 2: 0, 3: 0, 4: 0, 5: 0, 6: 1, 7: 1}
        g.update({int(k): v for k, v in case.get('globals', {}).items()})
        for i, v in g.items():
            t.set_global(i, v)
        for a, v, n in case.get('poke', []):
            t.uc.mem_write(phys(a), int(v).to_bytes(n, 'little'))
        err = None
        sent, diffs = [], []
        dif = case.get('diff')
        before = t.read(*dif) if dif else None
        try:
            for step in case['steps']:
                t.sent = []
                for m in step:
                    t.feed(m)
                sent.append(t.sent)
                if dif:
                    now = t.read(*dif)
                    diffs.append([[i, a, b] for i, (a, b) in enumerate(zip(before, now)) if a != b])
                    before = now
        except UcError as e:
            err = f'{e} at {hex(t.uc.reg_read(UC_MIPS_REG_PC))}'
        results.append({'name': case['name'], 'sent': sent, 'diffs': diffs, 'error': err,
                        'read': [t.read(a, n, k) for a, n, k in case.get('read', [])]})
    json.dump(results, open(out, 'w'))


if __name__ == '__main__':
    main()
