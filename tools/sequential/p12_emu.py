"""Runs the Prophet 12's own Main OS 1.4.2.3 (P12_Keyboard_Main_1.4.2.3.syx: a MIPS32 PIC32 image at 0x9D000000) in
unicorn, to check what it does with what the editor sends (js/devices/defs/dsi-prophet12.js; no unit: the OS's own code
is the check). The display routine for the program parameters stays in pro2_emu.py (profile p12, used by
p12_extract.mjs); this file holds the MIDI input and the OS functions, as the Pro 2's midi / fn modes do.

    midi     MIDI in through the OS's own input. Booted as far as its main loop: the Basic Program into the edit buffer
             (0x9D005F7C: both layers, 0xA0001FB4 / 0xA00023B4, 512 words each), the global defaults (0x9D0078A0), the
             panel state machine (a QP-style hierarchical state machine at 0xA0000A20: constructor 0x9D008D34, init
             0x9D01A880, whose initial state 0x9D011D3C loads the current program from the program flash and enters the
             play state 0x9D013648). Each message's bytes go into the MIDI-in ring (0xA000BB50, write index 0xA000079C:
             what the UART interrupt 0x9D000E04 does) and the input step 0x9D02C474 runs until the ring is read (running
             status, the channel filter by global 2, the NRPN parser 0x9D02B90C, the SysEx collector 0xA000E4A0 and its
             receiver 0x9D0330A0 / 0x9D032A6C / 0x9D032C94); the events go to the state machine through its dispatcher
             0x9D01A4E4 (the main loop's first pass is run first: until it has run once, the input step drops what it
             reads, a start-up flag at gp - 0x7FEA). What it sends on the MIDI port is read from its MIDI-out ring (0xA0009B50, write index
             0xA0000798); the words sent to the six voice processors (0x9D00524C to all, 0x9D0052F4 to one) are
             collected.
             The program flash (SPI1, chip select RD14) is modelled as in pro2_emu.py; the 792 slots at (bank * 99 +
             program) * 1024, layer A's 512 bytes then layer B's.
             in:  [{name, globals: {i: v}, program: [1024 words] (the edit buffer to start from), slots: [[bank,
                   program, [1024 bytes]]], poke: [[address, value, size]], steps: [[message, ...], ...], diff: [address,
                   words], watch: [[address, size]], read: [[address, count, "b"|"h"]], readslots: [[bank, program]],
                   reads: [first word, last word] (log every load from the edit buffer and its copies 0xA00017B4 /
                   0xA0003080 in that word range, by the loading instruction), calls: [[address, args...]]}]
             out: [{name, sent: [[bytes] per step], dsp: [[[target, word]] per step], diffs: [[[index, old, new]] per
                   step], watch: [[values] per step], read: [...], slots: [[1024 bytes]], reads: {pc: [words]}, error}]
    fn       OS functions on an edit buffer (booted as for midi): the receive clamp 0x9D00631C, the format upgrade
             0x9D002FDC (format, layer), the setter's limit 0x9D0062B0 (layer, parameter, value), the lock length
             0x9D033348 (layer)
             in:  [{program: [1024 words], poke: [[address, value, size]], calls: [[address, args...]], edit: true}]
             out: [{ret: [v0 per call], edit: [1024 words] | null, error}]

    python -I tools/sequential/p12_emu.py <P12_Keyboard_Main_1.4.2.3.syx> midi|fn <in.json> <out.json>
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # pro2_emu.py: the image unpacking, the flash model

from unicorn import Uc, UcError, UC_ARCH_MIPS, UC_MODE_MIPS32, UC_MODE_LITTLE_ENDIAN, UC_HOOK_CODE, UC_HOOK_MEM_READ, UC_HOOK_MEM_WRITE, UC_HOOK_INTR, UC_ERR_EXCEPTION  # noqa: E402,E501
from unicorn.mips_const import UC_CPU_MIPS32_74KF, UC_MIPS_REG_PC, UC_MIPS_REG_SP, UC_MIPS_REG_GP, UC_MIPS_REG_RA, UC_MIPS_REG_A0, UC_MIPS_REG_A1, UC_MIPS_REG_A2, UC_MIPS_REG_A3, UC_MIPS_REG_V0  # noqa: E402,E501
from pro2_emu import Os, SpiFlash, PROFILES, unpack_os, phys, FLASH, RAM, SFR, LATDCLR, LATDSET, SPI1STAT, SPI1BUF, SPI4STAT, FLASH_CS  # noqa: E402

EDIT, GLOBALS, COPY, COPY2 = 0xA0001FB4, 0xA00027B4, 0xA0003080, 0xA00017B4
N_GLOBALS = 38
DSP_ALL, DSP_ONE, DSP_ASK = 0x9D00524C, 0x9D0052F4, 0x9D005438
DELAY = 0x9D007F98
BASIC = 0x9D005F7C
GLOBALS_INIT = 0x9D0078A0
HSM, HSM_CTOR, HSM_INIT = 0xA0000A20, 0x9D008D34, 0x9D01A880
MIDI_STEP = 0x9D02C474
GP = 0xA00086F0
IN_RING, IN_READ, IN_WRITE = 0xA000BB50, GP - 0x7F56, GP - 0x7F54
OUT_RING, OUT_READ, OUT_WRITE = 0xA0009B50, GP - 0x7F5A, GP - 0x7F58
SLOT = 1024
REGS = [getattr(__import__('unicorn.mips_const', fromlist=['x']), f'UC_MIPS_REG_{i}') for i in range(32)]


class P12(Os):
    def __init__(self, image):
        # as Os, with a MIPS32r2 core: the Prophet 12's OS uses ext / ins / seb / seh, which the default core lacks
        self.prof = prof = PROFILES['p12']
        self.uc = uc = Uc(UC_ARCH_MIPS, UC_MODE_MIPS32 + UC_MODE_LITTLE_ENDIAN)
        uc.ctl_set_cpu_model(UC_CPU_MIPS32_74KF)
        uc.mem_map(FLASH, 0x100000)
        uc.mem_map(RAM, 0x40000)
        uc.mem_map(SFR, 0x100000)
        uc.mem_map(0x1FC00000, 0x10000)
        uc.mem_write(FLASH, image)
        src, n = prof['data']
        uc.mem_write(phys(0xA0000000), image[src:src + n])
        uc.reg_write(UC_MIPS_REG_GP, prof['gp'])
        self.flash = SpiFlash()
        self.cs = False
        self.dsp = []
        self.reads = None
        self.read_range = (0, -1)
        stubs = {DSP_ALL: lambda: self.dsp.append(['all', self.reg(UC_MIPS_REG_A0)]),
                 DSP_ONE: lambda: self.dsp.append([self.reg(UC_MIPS_REG_A0), self.reg(UC_MIPS_REG_A1)]),
                 DSP_ASK: None, DELAY: None}
        for a, fn in stubs.items():
            uc.hook_add(UC_HOOK_CODE, self._stub(fn), begin=a, end=a)
        uc.hook_add(UC_HOOK_MEM_READ, self._sfr_read, begin=SFR, end=SFR + 0xFFFFF)
        uc.hook_add(UC_HOOK_MEM_WRITE, self._sfr_write, begin=SFR, end=SFR + 0xFFFFF)
        self.image = image
        self.trap = None
        uc.hook_add(UC_HOOK_INTR, self._intr)

    def _intr(self, uc, intno, _):
        self.trap = f'CPU exception {intno} at {uc.reg_read(UC_MIPS_REG_PC):x}'
        uc.emu_stop()

    def reg(self, r):
        return self.uc.reg_read(r)

    def _stub(self, fn):
        def hook(uc, addr, size, _):
            if fn:
                fn()
            uc.reg_write(UC_MIPS_REG_V0, 0)
            ra = uc.reg_read(UC_MIPS_REG_RA)
            uc.reg_write(UC_MIPS_REG_PC, ra)
            if ra == self.prof['stop']:
                uc.emu_stop()
        return hook

    def log_reads(self, first, last):
        # every load from the edit buffer and its two copies, by the loading instruction: decoded in a code hook (a
        # memory read hook on these addresses breaks unicorn 2.1 on loads in branch delay slots)
        self.reads, self.read_range = {}, (first, last)
        for lo, hi in ((0x9D000000, 0x9D039620), (0x9D07F000, 0x9D080000)):
            self.uc.hook_add(UC_HOOK_CODE, self._load, begin=lo, end=hi - 1)

    def _load(self, uc, addr, size, _):
        w = int.from_bytes(self.image[addr - 0x9D000000:addr - 0x9D000000 + 4], 'little')
        if (w >> 26) not in (0x20, 0x21, 0x23, 0x24, 0x25):
            return
        base = uc.reg_read(REGS[(w >> 21) & 31]) if (w >> 21) & 31 else 0
        ea = (base + ((w & 0xFFFF) ^ 0x8000) - 0x8000) & 0xFFFFFFFF
        for b, tag in ((EDIT, 'E'), (COPY, 'C'), (COPY2, 'K')):
            if b <= ea < b + 2048:
                wd = (ea - b) // 2
                if self.read_range[0] <= wd % 512 <= self.read_range[1]:
                    self.reads.setdefault('%08x' % addr, set()).add(f'{tag}{wd}')
                return

    def _sfr_read(self, uc, access, addr, size, value, _):
        if addr == phys(SPI1STAT) or addr == phys(SPI4STAT):
            uc.mem_write(addr, (0x0B).to_bytes(4, 'little'))
        elif addr == phys(SPI1BUF):
            uc.mem_write(addr, self.flash.out.to_bytes(4, 'little'))

    def _sfr_write(self, uc, access, addr, size, value, _):
        if addr == phys(LATDCLR) and value & FLASH_CS:
            self.cs = True
            self.flash.select()
        elif addr == phys(LATDSET) and value & FLASH_CS:
            if self.cs:
                self.flash.deselect()
            self.cs = False
        elif addr == phys(SPI1BUF) and self.cs:
            self.flash.xfer(value & 0xFF)

    def call(self, fn, *args, count=40_000_000):
        uc = self.uc
        uc.reg_write(UC_MIPS_REG_SP, 0xA001F800)
        uc.reg_write(UC_MIPS_REG_GP, self.prof['gp'])
        regs = (UC_MIPS_REG_A0, UC_MIPS_REG_A1, UC_MIPS_REG_A2, UC_MIPS_REG_A3)
        for r, v in zip(regs, args):
            uc.reg_write(r, v & 0xFFFFFFFF)
        for i, v in enumerate(args[4:]):  # o32: arguments 5+ on the stack at sp + 0x10
            uc.mem_write(phys(0xA001F800 + 0x10 + 4 * i), (v & 0xFFFFFFFF).to_bytes(4, 'little'))
        uc.reg_write(UC_MIPS_REG_RA, self.prof['stop'])
        self.trap = None
        uc.emu_start(fn, self.prof['stop'], count=count)
        if self.trap:
            raise UcError(UC_ERR_EXCEPTION)
        return self.reg(UC_MIPS_REG_V0)

    def words(self, a, n):
        b = bytes(self.uc.mem_read(phys(a), 2 * n))
        return [int.from_bytes(b[2 * i:2 * i + 2], 'little') for i in range(n)]

    def poke(self, a, v, n=2):
        self.uc.mem_write(phys(a), int(v).to_bytes(n, 'little'))

    def peek(self, a, n=2):
        return int.from_bytes(self.uc.mem_read(phys(a), n), 'little')

    def set_slot(self, bank, prog, data):
        a = (bank * 99 + prog) * SLOT
        self.flash.mem[a:a + SLOT] = bytes(int(x) & 0xFF for x in data)

    def get_slot(self, bank, prog):
        a = (bank * 99 + prog) * SLOT
        return list(self.flash.mem[a:a + SLOT])

    def set_edit(self, program):
        self.uc.mem_write(phys(EDIT), b''.join(int(x).to_bytes(2, 'little') for x in list(program) + [0] * (1024 - len(program))))

    def boot(self, globals_, program, slots):
        for b, p, d in slots:
            self.set_slot(b, p, d)
        self.call(BASIC)
        self.call(GLOBALS_INIT)
        self.call(HSM_CTOR)
        self.call(HSM_INIT, HSM, 0)
        for i, v in globals_.items():
            self.poke(GLOBALS + 2 * int(i), v)
        self.call(MIDI_STEP)  # the main loop's first pass: clears the start-up flag (gp - 0x7FEA) that drops what the first read finds
        if program is not None:
            self.set_edit(program)
        self.dsp = []

    def midi_in(self, msg):
        w = self.peek(IN_WRITE)
        for b in msg:
            self.poke(IN_RING + w, b, 1)
            w = (w + 1) & 0x1FFF
        self.poke(IN_WRITE, w)
        for _ in range(len(msg) + 8):
            if self.peek(IN_READ) == w:
                break
            self.call(MIDI_STEP)

    def midi_out(self):
        r, w = self.peek(OUT_READ), self.peek(OUT_WRITE)
        out = []
        while r != w:
            out.append(self.peek(OUT_RING + r, 1))
            r = (r + 1) & 0x1FFF
        self.poke(OUT_READ, w)
        return out


def run_midi(image, items):
    out = []
    for c in items:
        t = P12(image)
        sent, dsp, diffs, watch, err, slots = [], [], [], [], None, []
        try:
            t.boot(c.get('globals', {}), c.get('program'), c.get('slots', []))
            t.midi_out()
            for a, v, n in c.get('poke', []):
                t.poke(a, v, n)
            if c.get('reads'):
                t.log_reads(*c['reads'])
            dif = c.get('diff')
            before = t.words(*dif) if dif else None
            for step in c['steps']:
                t.dsp = []
                for m in step:
                    t.midi_in(m)
                sent.append(t.midi_out())
                dsp.append(t.dsp)
                if dif:
                    now = t.words(*dif)
                    diffs.append([[i, a, b] for i, (a, b) in enumerate(zip(before, now)) if a != b])
                    before = now
                watch.append([t.peek(a, n) for a, n in c.get('watch', [])])
            for call in c.get('calls', []):
                t.call(call[0], *call[1:])
        except UcError as e:
            err = f'{e}{" (" + t.trap + ")" if t.trap else ""} at {t.uc.reg_read(UC_MIPS_REG_PC):x} (ra {t.uc.reg_read(UC_MIPS_REG_RA):x})'
        read = []
        for a, n, k in c.get('read', []):
            read.append(list(t.uc.mem_read(phys(a), n)) if k == 'b' else t.words(a, n))
        for b, p in c.get('readslots', []):
            slots.append(t.get_slot(b, p))
        reads = {k: sorted(v) for k, v in (t.reads or {}).items()}
        out.append({'name': c.get('name'), 'sent': sent, 'dsp': dsp, 'diffs': diffs, 'watch': watch, 'read': read, 'slots': slots,
                    'reads': reads, 'error': err})
    return out


def run_fn(image, items):
    t = P12(image)
    t.boot({}, None, [])
    out = []
    for c in items:
        rets, err = [], None
        try:
            if 'program' in c:
                t.set_edit(c['program'])
            for a, v, n in c.get('poke', []):
                t.poke(a, v, n)
            for call in c.get('calls', []):
                rets.append(t.call(call[0], *call[1:]) & 0xFFFFFFFF)
        except UcError as e:
            err = f'{e}{" (" + t.trap + ")" if t.trap else ""} at {t.uc.reg_read(UC_MIPS_REG_PC):x}'
        out.append({'ret': rets, 'edit': t.words(EDIT, 1024) if c.get('edit') else None, 'error': err})
    return out


def main():
    syx, mode, src, dst = sys.argv[1:5]
    image = unpack_os(open(syx, 'rb').read())
    items = json.load(open(src))
    json.dump(run_midi(image, items) if mode == 'midi' else run_fn(image, items), open(dst, 'w'))


if __name__ == '__main__':
    main()
