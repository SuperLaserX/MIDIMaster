"""Runs the Sequential Prophet Rev2's own Main OS 1.2.5 (Rev2_Main_1.2.5.0.0.syx: a PIC32MZ MIPS32 image at 0x9D000000)
in unicorn, to read what the instrument shows and to check what it does with what the editor sends
(js/devices/defs/dsi-rev2.js; no unit: the OS's own code is the check). Same platform as the Prophet-6 / OB-6
(tools/sequential/p6_emu.py, ob6_emu.py): a 74K core (MIPS32r2 ext / ins, the DSP lwx / lbux with Status.MX).

crt0 0x9D001000 is followed in part: gp 0x80007FF0, its data init 0x9D0E7298 (records at 0x9D0DEA9C) copies .data;
.bss stays zero. The program flash (a 25-series NOR chip on SPI2 or SPI3, see SpiFlash) is modelled.

    display  the value text routine 0x9D0BF24C (parameter, value, buffer: appends the text) for each value of each
             parameter; with `poke` first (the gated sequencer's destinations for its note texts, the layer shown)
             in:  [{p, max, poke: [[address, value, size]]}, ...]   out: [[text for 0..max], ...]
    globals  the global value texts (see GLOBAL_SHOW)
             in:  [[global, max], ...]                                  out: {global: [text for 0..max]}
    midi     MIDI in through the OS's own DIN input step 0x9D0D19A0 (the ring 0x8000AD8C, read / write index
             0x800000FC / 0x800000FE; running status, the channel filter by global 2 (and 21, Multi Mode), the CC /
             NRPN parser 0x9D0D16C4, the SysEx collector 0x8000CEB0 and its receiver 0x9D0DC8B8 / 0x9D0DC058 /
             0x9D0DC320), the events dispatched to the panel state machine (0x80014140, dispatcher 0x9D0E530C).
             Booted as far as its main loop: the Basic Program (0x9D0CA9C0), the global defaults (0x9D0CB470), the
             panel state machine (constructor 0x9D0A1B34, init 0x9D0E6618: its initial state loads the program from
             the modelled flash), one pass of the input step (it drops what it reads until then). What it sends on the
             DIN port is read from its MIDI-out ring (0x80008D8C, read / write index 0x800000F8 / 0x800000FA) and the
             UART (U1TXREG: the input step moves one byte of the ring there a pass).
             in:  [{name, globals: {i: v}, program: [2048 words] (the edit buffer to start from), slots: [[bank,
                   program, [bytes]]], poke: [[address, value, size]], steps: [[message, ...], ...], diff: [address,
                   words], watch: [[address, size]], read: [[address, count, "b"|"h"]], readslots: [[bank, program]],
                   reads: [first, last] (log every load from the edit buffer of a layer's words first-last, by the
                   loading instruction), voice: true (collect the voice processor's words), calls: [[address, args]]}]
             out: [{name, sent: [[bytes] per step], voice: [[words] per step], diffs: [[[index, old, new]] per step],
                   watch: [[values] per step], read: [...], slots: [[bytes]], reads: {pc: [words]}, error}]
    fn       OS functions on an edit buffer (booted as for midi): the receive clamp 0x9D0CAEB0, the format upgrade
             0x9D0C3B2C (format, layer), the setter's limit 0x9D0CAE74 (parameter, value), the sequence length
             0x9D0D8C1C (layer) ...
             in:  [{program: [2048 words], poke: [[address, value, size]], calls: [[address, args...]], edit: true}]
             out: [{ret: [v0 per call], edit: [2048 words] | null, error}]

    python -I tools/sequential/rev2_emu.py <Rev2_Main_1.2.5.0.0.syx> display|globals|midi|fn <in.json> <out.json>
"""
import json
import sys

from unicorn import Uc, UcError, UC_ARCH_MIPS, UC_MODE_MIPS32, UC_MODE_LITTLE_ENDIAN, UC_HOOK_CODE, UC_HOOK_MEM_READ, UC_HOOK_MEM_WRITE, UC_HOOK_INTR, UC_ERR_EXCEPTION
from unicorn.mips_const import (UC_CPU_MIPS32_74KF, UC_MIPS_REG_CP0_STATUS, UC_MIPS_REG_PC, UC_MIPS_REG_SP, UC_MIPS_REG_GP, UC_MIPS_REG_RA, UC_MIPS_REG_A0,
                                UC_MIPS_REG_A1, UC_MIPS_REG_A2, UC_MIPS_REG_A3, UC_MIPS_REG_V0)

FLASH, RAM, SFR = 0x1D000000, 0x00000000, 0x1F800000
GP = 0x80007FF0
SP = 0x8007F000
STOP = 0x9D0011C0  # crt0's last delay slot: the return address that ends a call
DATA_INIT = 0x9D0E7298
SHOW = 0x9D0BF24C
BUF = 0x80070000  # a scratch buffer for the display routine (above .bss, below the stack)
EDIT = 0x8000236C  # layer A's 1024 words, layer B's at + 0x800
WORDS = 2048
GLOBALS, GLOBAL_SHOW = 0x80006CF8, 0x9D0C0C28  # the global words; the global menu's value text (global, buffer)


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
        uc.ctl_set_cpu_model(UC_CPU_MIPS32_74KF)
        uc.mem_map(FLASH, 0x100000)
        uc.mem_map(RAM, 0x80000)
        uc.mem_map(SFR, 0x100000)
        uc.mem_map(0x1FC00000, 0x10000)
        uc.mem_write(FLASH, image[:0x100000])
        uc.reg_write(UC_MIPS_REG_CP0_STATUS, uc.reg_read(UC_MIPS_REG_CP0_STATUS) | 0x01000000)  # MX, as crt0 sets it
        self.image = image
        self.trap = None
        uc.hook_add(UC_HOOK_INTR, self._intr)
        self.call(DATA_INIT)

    def _intr(self, uc, intno, _):
        self.trap = f'CPU exception {intno} at {uc.reg_read(UC_MIPS_REG_PC):x}'
        uc.emu_stop()

    def reg(self, r):
        return self.uc.reg_read(r)

    def stub(self, a, fn=None, ret=0):
        def hook(uc, addr, size, _):
            if fn:
                fn()
            uc.reg_write(UC_MIPS_REG_V0, ret)
            uc.reg_write(UC_MIPS_REG_PC, uc.reg_read(UC_MIPS_REG_RA))
        self.uc.hook_add(UC_HOOK_CODE, hook, begin=a, end=a)

    def call(self, fn, *args, count=20_000_000):
        uc = self.uc
        uc.reg_write(UC_MIPS_REG_SP, SP)
        uc.reg_write(UC_MIPS_REG_GP, GP)
        for r, v in zip((UC_MIPS_REG_A0, UC_MIPS_REG_A1, UC_MIPS_REG_A2, UC_MIPS_REG_A3), args):
            uc.reg_write(r, v & 0xFFFFFFFF)
        for i, v in enumerate(args[4:]):  # o32: arguments 5+ on the stack at sp + 0x10
            uc.mem_write(phys(SP + 0x10 + 4 * i), (v & 0xFFFFFFFF).to_bytes(4, 'little'))
        uc.reg_write(UC_MIPS_REG_RA, STOP)
        self.trap = None
        uc.emu_start(fn, STOP, count=count)
        if self.trap:
            raise UcError(UC_ERR_EXCEPTION)
        return self.reg(UC_MIPS_REG_V0)

    def cstr(self, a, n=64):
        b = bytes(self.uc.mem_read(phys(a), n))
        return b.split(b'\0')[0].decode('latin1')

    def words(self, a, n):
        b = bytes(self.uc.mem_read(phys(a), 2 * n))
        return [int.from_bytes(b[2 * i:2 * i + 2], 'little') for i in range(n)]

    def poke(self, a, v, n=2):
        self.uc.mem_write(phys(a), int(v).to_bytes(n, 'little'))

    def peek(self, a, n=2):
        return int.from_bytes(self.uc.mem_read(phys(a), n), 'little')

    def show(self, p, v):
        self.uc.mem_write(phys(BUF), b'\0' * 64)
        self.call(SHOW, p, v, BUF)
        return self.cstr(BUF)

    def show_global(self, g, v):
        self.poke(GLOBALS + 2 * g, v)
        self.uc.mem_write(phys(BUF), b'\0' * 64)
        self.call(GLOBAL_SHOW, g, BUF)
        return self.cstr(BUF)


class SpiFlash:
    """A 25-series serial NOR flash on SPI2 (SPI2STAT 0xBF821410, SPI2BUF 0xBF821420), selected by RA15 low (LATACLR /
    LATASET 0xBF860134 / 0xBF860138): 03 read, 02 page program, 20 4 KB sector erase, D8 64 KB erase, 06 / 04, 05 status
    (never busy). Programs at (bank * 128 + program) * 0x800, layer B at + 0x400 (0x9D0C47DC / 0x9D0C519C)."""

    def __init__(self, size=0x400000):
        self.size = size
        self.mem = bytearray(b'\xff' * size)
        self.cs = False
        self.tx = []
        self.rx = 0xFF
        self.erase = None

    def select(self, on):
        if on and not self.cs:
            self.tx = []
        if not on and self.cs and self.erase is not None:
            a, n = self.erase
            self.mem[a:a + n] = b'\xff' * n
            self.erase = None
        self.cs = on

    def addr(self):
        return ((self.tx[1] << 16) | (self.tx[2] << 8) | self.tx[3]) % self.size

    def xfer(self, b):
        if not self.cs:
            self.rx = 0xFF
            return
        self.tx.append(b & 0xFF)
        k = len(self.tx) - 1
        cmd = self.tx[0]
        self.rx = 0xFF
        if cmd == 0x03 and k >= 4:
            self.rx = self.mem[(self.addr() + k - 4) % self.size]
        elif cmd == 0x05 and k >= 1:
            self.rx = 0
        elif cmd == 0x02 and k >= 4:
            a = self.addr()
            p = (a & ~0xFF) | ((a + k - 4) & 0xFF)
            self.mem[p] &= b & 0xFF
        elif cmd == 0x20 and k == 3:
            self.erase = (self.addr() & ~0xFFF, 0x1000)
        elif cmd == 0xD8 and k == 3:
            self.erase = (self.addr() & ~0xFFFF, 0x10000)


# ------------------------------------------------------------------ booted as far as the main loop, for MIDI in
DELAYS = (0x9D0E74D8, 0x9D0E750C)  # busy waits (core timer)
BASIC = 0x9D0CA9C0  # the Basic Program into both layers and the edit buffer's copies; the param -> CC / NRPN maps
GLOBALS_INIT = 0x9D0CB470  # every global's default through the global setter; the global -> NRPN map
HSM, HSM_CTOR, HSM_INIT = 0x80014340, 0x9D0A1B34, 0x9D0E6618  # the panel state machine (initial pseudostate 0x9D0A7DD0)
MIDI_STEP = 0x9D0D19A0  # the DIN input step (main loop)
IN_RING, IN_READ, IN_WRITE = 0x8000AD8C, 0x800000FC, 0x800000FE
OUT_RING, OUT_READ, OUT_WRITE = 0x80008D8C, 0x800000F8, 0x800000FA
SPI1BUF, SPI1STAT = 0xBF821020, 0xBF821010  # the voice processor's port: (parameter << 16) | value words (0x9D0DA5F4)
SPI2BUF, SPI2STAT = 0xBF821420, 0xBF821410  # the program flash
U1TXREG = 0xBF822020  # the MIDI out UART: the input step 0x9D0D19A0 moves one byte of the out ring there a pass
LATACLR, LATASET, FLASH_CS = 0xBF860134, 0xBF860138, 0x8000
SLOT = 0x800


REGS = [getattr(__import__('unicorn.mips_const', fromlist=['x']), f'UC_MIPS_REG_{i}') for i in range(32)]
CODE = (0x9D09F700, 0x9D0E8000)  # the Main OS's MIPS32 code
ACCESSORS = [(0x9D0CACAC, 0x9D0CACE8), (0x9D0CACE8, 0x9D0CAD78), (0x9D0CBD6C, 0x9D0CBF70)]  # getter, voice event, setter


class Rev2(Os):
    def __init__(self, image):
        super().__init__(image)
        self.reads = None
        self.read_range = (0, -1)
        self.flash = SpiFlash()
        self.voice = []
        self.uart = []  # bytes the input step moved from the MIDI-out ring to the UART (U1TXREG)
        for a in DELAYS:
            self.stub(a)
        self.uc.hook_add(UC_HOOK_MEM_READ, self._sfr_read, begin=SFR, end=SFR + 0xFFFFF)
        self.uc.hook_add(UC_HOOK_MEM_WRITE, self._sfr_write, begin=SFR, end=SFR + 0xFFFFF)

    def _sfr_read(self, uc, access, addr, size, value, _):
        if addr in (phys(SPI1STAT), phys(SPI2STAT)):
            uc.mem_write(addr, (0x0B).to_bytes(4, 'little'))  # receive buffer full, transmit buffer empty
        elif addr == phys(SPI2BUF):
            uc.mem_write(addr, self.flash.rx.to_bytes(4, 'little'))
        elif addr == phys(0xBF822010):  # U1STA: transmit shift register empty
            uc.mem_write(addr, (0x100).to_bytes(4, 'little'))

    def _sfr_write(self, uc, access, addr, size, value, _):
        if addr == phys(SPI2BUF):
            self.flash.xfer(value)
        elif addr == phys(SPI1BUF):
            self.voice.append(value & 0xFFFFFFFF)
        elif addr == phys(U1TXREG):
            self.uart.append(value & 0xFF)
        elif addr == phys(LATACLR) and value & FLASH_CS:
            self.flash.select(True)
        elif addr == phys(LATASET) and value & FLASH_CS:
            self.flash.select(False)

    def log_reads(self, first, last):
        # every load from the edit buffer, by the loading instruction (lb / lh / lw / lbu / lhu, and the DSP's indexed
        # lwx / lhx / lbux): decoded in a code hook (a memory read hook on these addresses breaks unicorn 2.1 on loads
        # in branch delay slots); kept as {pc: {word}} for the words of a layer in [first, last]
        self.reads, self.read_range = {}, (first, last)
        self.uc.hook_add(UC_HOOK_CODE, self._load, begin=CODE[0], end=CODE[1] - 1)

    def _load(self, uc, addr, size, _):
        w = int.from_bytes(self.image[addr - 0x9D000000:addr - 0x9D000000 + 4], 'little')
        op = w >> 26
        if op in (0x20, 0x21, 0x23, 0x24, 0x25):
            base = uc.reg_read(REGS[(w >> 21) & 31]) if (w >> 21) & 31 else 0
            ea = (base + ((w & 0xFFFF) ^ 0x8000) - 0x8000) & 0xFFFFFFFF
        elif op == 0x1F and (w & 0x3F) == 0x0A and ((w >> 6) & 31) in (0x00, 0x04, 0x06):
            ea = ((uc.reg_read(REGS[(w >> 21) & 31]) if (w >> 21) & 31 else 0) + (uc.reg_read(REGS[(w >> 16) & 31]) if (w >> 16) & 31 else 0)) & 0xFFFFFFFF
        else:
            return
        if EDIT <= ea < EDIT + 2 * WORDS:
            wd = (ea - EDIT) // 2
            if self.read_range[0] <= wd % 1024 <= self.read_range[1]:
                # the getter, the setter and the voice event read for their caller: logged as pc<caller
                key = '%08x' % addr
                if any(lo <= addr < hi for lo, hi in ACCESSORS):
                    key += '<%08x' % uc.reg_read(UC_MIPS_REG_RA)
                self.reads.setdefault(key, set()).add(wd)

    def set_slot(self, bank, prog, data):
        a = (bank * 128 + prog) * SLOT
        self.flash.mem[a:a + SLOT] = bytes(int(x) & 0xFF for x in data)

    def get_slot(self, bank, prog):
        a = (bank * 128 + prog) * SLOT
        return list(self.flash.mem[a:a + SLOT])

    def set_edit(self, program):
        self.uc.mem_write(phys(EDIT), b''.join(int(x).to_bytes(2, 'little') for x in list(program) + [0] * (WORDS - len(program))))

    def boot(self, globals_, program, slots):
        for b, p, d in slots:
            self.set_slot(b, p, d)
        self.call(BASIC)
        self.call(GLOBALS_INIT)
        self.call(HSM_CTOR)
        self.call(HSM_INIT, HSM, 0)
        for i, v in globals_.items():
            self.poke(GLOBALS + 2 * int(i), v)
        # the main loop's first pass: clears the flag (gp - 0x7FD4, set while the OS is busy, e.g. at start-up) that
        # makes the input step drop the bytes it reads
        self.call(MIDI_STEP)
        if program is not None:
            self.set_edit(program)
        self.voice = []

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
        out, self.uart = self.uart, []
        while r != w:
            out.append(self.peek(OUT_RING + r, 1))
            r = (r + 1) & 0x1FFF
        self.poke(OUT_READ, w)
        return out


def run_midi(image, items):
    out = []
    for c in items:
        t = Rev2(image)
        sent, voice, diffs, watch, err, slots = [], [], [], [], None, []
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
                t.voice = []
                for m in step:
                    t.midi_in(m)
                sent.append(t.midi_out())
                voice.append(t.voice)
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
        out.append({'name': c.get('name'), 'sent': sent, 'voice': voice if c.get('voice') else None, 'diffs': diffs, 'watch': watch, 'read': read, 'slots': slots, 'reads': reads, 'error': err})
    return out


def run_fn(image, items):
    t = Rev2(image)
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
        out.append({'ret': rets, 'edit': t.words(EDIT, WORDS) if c.get('edit') else None, 'error': err})
    return out


def main():
    syx, mode, src, dst = sys.argv[1:5]
    image = unpack_os(open(syx, 'rb').read())
    items = json.load(open(src))
    if mode == 'display':
        t = Os(image)
        out = []
        for c in items:
            for a, v, n in c.get('poke', []):
                t.poke(a, v, n)
            texts = []
            for v in range(c['max'] + 1):
                try:
                    texts.append(t.show(c['p'], v))
                except UcError as e:
                    texts.append(f'!{e} {t.trap or ""} @{t.uc.reg_read(UC_MIPS_REG_PC):x}')
                    break
            out.append(texts)
    elif mode == 'globals':
        t = Os(image)
        out = {}
        for g, mx in items:
            texts = []
            for v in range(mx + 1):
                try:
                    texts.append(t.show_global(g, v))
                except UcError as e:
                    texts.append(f'!{e} {t.trap or ""} @{t.uc.reg_read(UC_MIPS_REG_PC):x}')
                    break
            out[str(g)] = texts
    elif mode == 'midi':
        out = run_midi(image, items)
    elif mode == 'fn':
        out = run_fn(image, items)
    else:
        raise SystemExit('mode?')
    json.dump(out, open(dst, 'w'))


if __name__ == '__main__':
    main()
