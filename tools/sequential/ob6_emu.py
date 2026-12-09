"""Runs single functions of the Oberheim OB-6 Main OS 1.8.0 (OB6_Main_1.8.0.syx: a PIC32MZ MIPS32 image at 0x9D000000,
its 16-byte header included) in unicorn, to read what the instrument shows and what it does with what it gets. The
OB-6 OS is the Prophet-6's (tools/sequential/p6_emu.py) at other addresses; this adds a model of its SPI flash, so a
program dump is followed from the receiver through the flash write to the load, and a program request is answered
from the flash.

crt0 is followed: sp, gp 0x80007FF0, then its data init (0x9D0C4010) copies .data; .bss stays zero. The serial flash
(SPI3: SPI3STAT 0xBF821410, SPI3BUF 0xBF821420, chip select RA15 through LATACLR / LATASET 0xBF860134 / 0xBF860138)
is modelled as a 25-series NOR chip: 03 read, 02 page program, 20 4 KB sector erase, 06 / 04 write enable / disable,
05 status (never busy). Programs live at (bank * 100 + program) * 0x400, the 16 alternative tunings at 0xFD000 /
0xFE000. Then:

    globals  the global display routine 0x9D0B1E48 (position, global) for each value of each global, the value set
             first in the globals' words (0x800035FC); a text drawn by 0x9D0B1B50 or a number by 0x9D0B1984
             in:  [[global, max], ...]           out: {global: [text for 0..max]}
    load     the program load 0x9D0A9EA8 (bank, program): the 1024 bytes read from the flash, one word per
             parameter into the edit buffer (0x80000280); it then turns Hold (94) off and sets 105 to 0
             in:  [[1024 bytes], ...]            out: [[1024 words], ...]
    clamp    0x9D0B0274, what a received edit buffer goes through: a value over its maximum becomes its default
             in:  [[1024 bytes], ...]            out: [[1024 words], ...]
    seq      the step sequencer: the program in the edit buffer, playing on (0x80017FE2), the start 0x9D0B7E74
             (step 0, clock counter), then the clock tick 0x9D0B84CC (which plays a step through 0x9D0B8248 and
             releases at the gate time) `ticks` times; the notes it starts (0x9D0BE734: note, velocity) and the
             releases (0x9D0B8168) are collected
             in:  [{program: [1024 bytes], transpose: key (60 = none), ticks}, ...]
             out: [[["on", note, velocity] | ["off"], ...], ...]
    midi     MIDI in through the OS's own input: each message's bytes go into the MIDI-in ring (0x8000CE08, write
             index 0x800000D2) and the input step 0x9D0A6DF0 runs until the ring is read (the running status and
             channel filter, the CC / NRPN parser 0x9D0A6944, the SysEx collector and receiver 0x9D0BB3EC, the
             events dispatched to the panel state machine 0x9D09E81C). What it sends is read from its MIDI-out
             ring (0x8000AE08) and the SysEx byte sender (0x9D0A58CC); the words sent to the voice processor
             (0x9D0B8C74) are collected.
             in:  [{name, globals: {i: v}, program: [1024 bytes] (the edit buffer to start from), flash: [[address,
                   [bytes]]] (the flash before), poke: [[address, value, size]], steps: [[message, ...], ...], diff:
                   [address, words], watch: [[address, size]], read: [[address, count, "b"|"h"]], flashRead:
                   [[address, count]]}]
             out: [{name, sent: [[bytes] per step], voice: [[words] per step], diffs: [[[index, old, new]] per
                   step], watch: [[values] per step], read: [...], flash: [[bytes] per flashRead], error}]

    python -I tools/sequential/ob6_emu.py <OB6_Main_1.8.0.syx> globals|load|clamp|seq|midi <in.json> <out.json>
"""
import json
import sys

from unicorn import Uc, UcError, UC_ARCH_MIPS, UC_MODE_MIPS32, UC_MODE_LITTLE_ENDIAN, UC_HOOK_CODE, UC_HOOK_MEM_READ, UC_HOOK_MEM_WRITE
from unicorn.mips_const import (UC_CPU_MIPS32_74KF, UC_MIPS_REG_CP0_STATUS, UC_MIPS_REG_PC, UC_MIPS_REG_SP, UC_MIPS_REG_GP, UC_MIPS_REG_RA, UC_MIPS_REG_A0, UC_MIPS_REG_A1,
                                UC_MIPS_REG_A2, UC_MIPS_REG_A3, UC_MIPS_REG_V0)

FLASH, RAM, SFR = 0x1D000000, 0x00000000, 0x1F800000
GP = 0x80007FF0
STOP = 0x9D0011B0  # crt0's last delay slot: the return address that ends a call
DATA_INIT = 0x9D0C4010
GLOBAL_SHOW, SHOW_TEXT, SHOW_NUMBER = 0x9D0B1E48, 0x9D0B1B50, 0x9D0B1984
GLOBALS = 0x800035FC
LOAD, VOICE_SEND, LOAD_FLAG, DELAY = 0x9D0A9EA8, 0x9D0B8C74, 0x9D0C4E68, 0x9D0C4E38
CLAMP = 0x9D0B0274
EDIT = 0x80000280
SPI_STAT, SPI_BUF, CS_CLR, CS_SET, CS_BIT = 0xBF821410, 0xBF821420, 0xBF860134, 0xBF860138, 0x8000
WORDS = 1024  # the edit buffer: parameters 0-895, then 128 words the OS loads, stores and sends but never reads
# the sequencer
SEQ_START, SEQ_TICK, NOTE_ON, RELEASE = 0x9D0B7E74, 0x9D0B84CC, 0x9D0BE734, 0x9D0B8168
PLAYING, TRANSPOSE = 0x80017FE2, 0x80000014
# MIDI
BOOT_PARAMS = 0x9D0AF5F4  # every parameter's default into the edit buffer and the voice processor; the CC / NRPN maps
EVENTS_INIT = 0x9D0C3144  # the event records (MIDI event type 11)
STATE, PANEL = 0x80017FA4, 0x9D09E81C  # the panel state machine and its play-mode handler
MIDI_STEP = 0x9D0A6DF0
IN_RING, IN_WRITE, IN_READ = 0x8000CE08, 0x800000D2, 0x800000D0
OUT_RING, OUT_WRITE = 0x8000AE08, 0x800000CE
SYSEX_SEND = 0x9D0A58CC
FLASH_SIZE = 0x200000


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


class SpiFlash:
    """A 25-series serial NOR flash on SPI3, selected by RA15 low."""

    def __init__(self):
        self.mem = bytearray(b'\xff' * FLASH_SIZE)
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
        return ((self.tx[1] << 16) | (self.tx[2] << 8) | self.tx[3]) % FLASH_SIZE

    def xfer(self, b):
        if not self.cs:
            self.rx = 0xFF
            return
        self.tx.append(b & 0xFF)
        k = len(self.tx) - 1
        cmd = self.tx[0]
        self.rx = 0xFF
        if cmd == 0x03 and k >= 4:
            self.rx = self.mem[(self.addr() + k - 4) % FLASH_SIZE]
        elif cmd == 0x05 and k >= 1:
            self.rx = 0  # never busy
        elif cmd == 0x02 and k >= 4:
            a = self.addr()
            p = (a & ~0xFF) | ((a + k - 4) & 0xFF)
            self.mem[p] &= b & 0xFF
        elif cmd == 0x20 and k == 3:
            self.erase = (self.addr() & ~0xFFF, 0x1000)
        elif cmd == 0xD8 and k == 3:
            self.erase = (self.addr() & ~0xFFFF, 0x10000)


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
        self.flash = SpiFlash()
        self.shown, self.events, self.voice, self.sysex = [], [], [], []
        # functions answered here (each hook is on its own address: the rest runs without a callback)
        stubs = {
            SHOW_TEXT: lambda: self.shown.append(self.cstr(self.reg(UC_MIPS_REG_A1), 8)),
            SHOW_NUMBER: lambda: self.shown.append(str(self.reg(UC_MIPS_REG_A1))),
            VOICE_SEND: lambda: self.voice.append(self.reg(UC_MIPS_REG_A0)),
            LOAD_FLAG: None, DELAY: None,
            NOTE_ON: lambda: self.events.append(['on', self.reg(UC_MIPS_REG_A1) & 0xFF, self.reg(UC_MIPS_REG_A2) & 0xFF]),
            RELEASE: lambda: self.events.append(['off']),
            SYSEX_SEND: lambda: self.sysex.append(self.reg(UC_MIPS_REG_A0) & 0xFF),
        }
        for a, fn in stubs.items():
            uc.hook_add(UC_HOOK_CODE, self._stub(fn), begin=a, end=a)
        uc.hook_add(UC_HOOK_MEM_READ, self._read, begin=SFR, end=SFR + 0xFFFFF)
        uc.hook_add(UC_HOOK_MEM_WRITE, self._write, begin=SFR, end=SFR + 0xFFFFF)
        self.call(DATA_INIT)

    def reg(self, r):
        return self.uc.reg_read(r)

    def _stub(self, fn):
        def hook(uc, addr, size, _):
            if fn:
                fn()
            uc.reg_write(UC_MIPS_REG_V0, 0)
            uc.reg_write(UC_MIPS_REG_PC, uc.reg_read(UC_MIPS_REG_RA))
        return hook

    def _read(self, uc, access, addr, size, value, _):
        if addr == phys(SPI_STAT):
            uc.mem_write(addr, (1).to_bytes(4, 'little'))
        elif addr == phys(SPI_BUF):
            uc.mem_write(addr, self.flash.rx.to_bytes(4, 'little'))

    def _write(self, uc, access, addr, size, value, _):
        if addr == phys(SPI_BUF):
            self.flash.xfer(value)
        elif addr == phys(CS_CLR) and value & CS_BIT:
            self.flash.select(True)
        elif addr == phys(CS_SET) and value & CS_BIT:
            self.flash.select(False)

    def call(self, fn, *args, count=5_000_000):
        uc = self.uc
        uc.reg_write(UC_MIPS_REG_SP, 0x8007F000)
        uc.reg_write(UC_MIPS_REG_GP, GP)
        for r, v in zip((UC_MIPS_REG_A0, UC_MIPS_REG_A1, UC_MIPS_REG_A2, UC_MIPS_REG_A3), args):
            uc.reg_write(r, v)
        uc.reg_write(UC_MIPS_REG_RA, STOP)
        uc.emu_start(fn, STOP, count=count)

    def cstr(self, a, n=48):
        b = bytes(self.uc.mem_read(phys(a), n))
        return b.split(b'\0')[0].decode('latin1')

    def words(self, a, n):
        b = bytes(self.uc.mem_read(phys(a), 2 * n))
        return [int.from_bytes(b[2 * i:2 * i + 2], 'little') for i in range(n)]

    def poke(self, a, v, n=2):
        self.uc.mem_write(phys(a), int(v).to_bytes(n, 'little'))

    def peek(self, a, n=2):
        return int.from_bytes(self.uc.mem_read(phys(a), n), 'little')

    def set_edit(self, program):
        self.uc.mem_write(phys(EDIT), b''.join(int(x).to_bytes(2, 'little') for x in program))

    def show_global(self, g, v):
        self.poke(GLOBALS + 2 * g, v)
        self.shown = []
        self.call(GLOBAL_SHOW, 6, g)
        return ' '.join(self.shown)

    def load(self, program):
        # the program goes into the flash at bank 0, program 0, and is loaded from there
        self.flash.mem[0:1024] = bytes(int(b) & 0xFF for b in program)
        self.call(LOAD, 0, 0)
        return self.words(EDIT, WORDS)

    def clamp(self, program):
        self.set_edit(program)
        self.call(CLAMP)
        return self.words(EDIT, WORDS)

    def seq(self, program, transpose, ticks):
        self.set_edit(program)
        self.poke(PLAYING, 1)
        self.poke(TRANSPOSE, transpose)
        self.events = []
        self.call(SEQ_START)
        for _ in range(ticks):
            self.call(SEQ_TICK)
        return self.events

    # ------------------------------------------------------------------ MIDI in
    def midi_setup(self, globals_, program):
        self.call(BOOT_PARAMS)
        self.call(EVENTS_INIT)
        self.poke(STATE, PANEL, 4)
        for i, v in globals_.items():
            self.poke(GLOBALS + 2 * int(i), v)
        if program is not None:
            self.set_edit(list(program) + [0] * (1024 - len(program)))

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
        # the MIDI-out ring from its start (nothing drains it here) and the SysEx byte sender
        n = self.peek(OUT_WRITE)
        out = list(self.uc.mem_read(phys(OUT_RING), n)) + self.sysex
        self.poke(OUT_WRITE, 0)
        self.sysex = []
        return out


def main():
    syx, mode, src, dst = sys.argv[1:5]
    image = unpack_os(open(syx, 'rb').read())
    items = json.load(open(src))
    if mode == 'globals':
        t = Os(image)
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
    elif mode == 'seq':
        t = Os(image)
        out = [t.seq(c['program'], c.get('transpose', 60), c['ticks']) for c in items]
    elif mode == 'midi':
        out = []
        for c in items:
            t = Os(image)
            for a, data in c.get('flash', []):
                t.flash.mem[a:a + len(data)] = bytes(data)
            t.midi_setup(c.get('globals', {}), c.get('program'))
            for a, v, n in c.get('poke', []):
                t.poke(a, v, n)
            dif = c.get('diff')
            before = t.words(*dif) if dif else None
            sent, voice, diffs, watch, err = [], [], [], [], None
            try:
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
            except UcError as e:
                err = f'{e} at {t.uc.reg_read(UC_MIPS_REG_PC):x}'
            read = []
            for a, n, k in c.get('read', []):
                read.append(list(t.uc.mem_read(phys(a), n)) if k == 'b' else t.words(a, n))
            flash = [list(t.flash.mem[a:a + n]) for a, n in c.get('flashRead', [])]
            out.append({'name': c.get('name'), 'sent': sent, 'voice': voice, 'diffs': diffs, 'watch': watch, 'read': read, 'flash': flash, 'error': err})
    else:
        t = Os(image)
        out = [(t.load if mode == 'load' else t.clamp)(p) for p in items]
    json.dump(out, open(dst, 'w'))


if __name__ == '__main__':
    main()
