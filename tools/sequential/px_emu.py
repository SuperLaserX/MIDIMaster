"""Runs the Sequential Prophet X's own Main OS 2.2.2 (the PIC32MZ record of PxUpdate_V2.2.2.0.0.bin: a MIPS32 image at
0x9D000000, see tools/sequential/px_split.py) in unicorn, to read what the instrument shows and to check what it does with
what the editor sends (js/devices/defs/seq-prophetx.js; no unit: the OS's own code is the check). Same platform as the
Prophet Rev2 (tools/sequential/rev2_emu.py): a 74K core (MIPS32r2 ext / ins, the DSP lwx / lbux with Status.MX).

crt0 0x9D001000 is followed in part: gp 0x80007FF0, its data init 0x9D081090 (records at 0x9D001480) copies .data; .bss
stays zero. The program flash (a 25-series NOR chip on SPI2, chip select 0x8000 on 0xBF860134 / 0xBF860138) is modelled.
What the Main OS sends to the audio processor (the x86 QNX program of the same update) goes through 0x9D075B18 (a word,
four bytes MSB first on an 8-bit port): the emulator records each word at that function.

    display  the value text routine 0x9D05F7F4 (parameter, value, buffer: appends the text) for each value of each
             parameter; with `poke` first, and `vpoke` before each value (bytes written at an address: e.g. the name
             of the tuning the OS has loaded for that value, which the display reads from its tuning buffer)
             in:  [{p, max, poke: [[address, value, size]], vpoke: [[address, [[bytes] for 0..max]]]}, ...]
             out: [[text for 0..max], ...]
    globals  the global value texts 0x9D0610FC (global, buffer); `vpoke` as for display
             in:  [[global, max, vpoke?], ...]                          out: {global: [text for 0..max]}
    midi     MIDI in through the OS's own DIN input step 0x9D05DECC (the ring 0x8001AA10, read / write index
             0x80000154 / 0x80000156; running status, the channel filter by global 2 (and 16, Multi Mode), the CC / NRPN
             parser, the SysEx collector 0x80022B34 and its receiver 0x9D078694 / 0x9D077EA4 / 0x9D07814C), the events
             dispatched to the panel state machine (0x80052E18, dispatcher 0x9D07E838).
             Booted as far as its main loop: the Basic Program (0x9D04CD14), the global defaults (0x9D04CF9C), the panel
             state machine (constructor 0x9D01D250, init 0x9D0800FC), one pass of the input step (it drops what it reads
             until then). What it sends on the DIN port is read from its MIDI-out ring (0x80012A10, read / write index
             0x80000150 / 0x80000152) and the UART (U1TXREG).
             in:  [{name, globals: {i: v}, program: [3438 words] (the edit buffer to start from), slots: [[bank, program,
                   [bytes]]], poke: [[address, value, size]], steps: [[message, ...], ...], diff: [address, words],
                   watch: [[address, size]], read: [[address, count, "b"|"h"]], readslots: [[bank, program]],
                   at: [[address, [[address, value, size], ...]]] (pokes made each time the OS reaches an address),
                   reads: [first, last] (log every load from the edit buffer of a layer's words first-last, by the
                   loading instruction), voice: true (collect the audio processor's words), calls: [[address, args]],
                   dir: [[group, category, [name, ...]]] (the audio processor's instruments; default: every slot holds
                   one named G<g>C<c>N<n>), asked: true (list the instrument queries),
                   flash: [[address, [bytes]]] (written into the program flash before the boot), init: [[address,
                   args...]] (OS functions called after the boot, before the steps), readflash: [[address, count]]}]
                   A step's element is a MIDI message, or {"call": [address, args...]} to run an OS function there
                   (e.g. what a Global menu command calls); what it sends is part of the step's output.
             out: [{name, sent: [[bytes] per step], usb: [[bytes the OS hands its USB port] per step], voice: [[words] per step], diffs: [[[index, old, new]] per step],
                   watch: [[values] per step], read: [...], slots: [[bytes]], reads: {pc: [words]}, flash: [[bytes]], error}]
    fn       OS functions on an edit buffer (booted as for midi)
             in:  [{program: [3438 words], poke: [[address, value, size]], calls: [[address, args...]], edit: true}]
             out: [{ret: [v0 per call], edit: [3438 words] | null, error}]

    python -I tools/sequential/px_emu.py <PxUpdate_V2.2.2.0.0.bin> display|globals|midi|fn <in.json> <out.json>
"""
import json
import struct
import sys

from unicorn import Uc, UcError, UC_ARCH_MIPS, UC_MODE_MIPS32, UC_MODE_LITTLE_ENDIAN, UC_HOOK_CODE, UC_HOOK_MEM_READ, UC_HOOK_MEM_WRITE, UC_HOOK_INTR, UC_ERR_EXCEPTION
from unicorn.mips_const import (UC_CPU_MIPS32_74KF, UC_MIPS_REG_CP0_STATUS, UC_MIPS_REG_PC, UC_MIPS_REG_SP, UC_MIPS_REG_GP, UC_MIPS_REG_RA, UC_MIPS_REG_A0,
                                UC_MIPS_REG_A1, UC_MIPS_REG_A2, UC_MIPS_REG_A3, UC_MIPS_REG_V0)

FLASH, RAM, SFR = 0x1D000000, 0x00000000, 0x1F800000
GP = 0x80007FF0
SP = 0x8007F000
STOP = 0x9D0011C0  # in crt0, never reached by the OS's own calls: the return address that ends a call
DATA_INIT = 0x9D081090
SHOW = 0x9D05F7F4
BUF = 0x8007C000  # a scratch buffer for the display routine (below the stack)
EDIT = 0x8000046C  # layer A's 1719 words, layer B's at + 0x6B7 words
LAYER = 0x6B7
WORDS = 2 * LAYER
GLOBALS, GLOBAL_SHOW = 0x80006FDC, 0x9D0610FC  # the global words; the global value text (global, buffer)


def records(d):
    """The update's records (tools/sequential/px_split.py): F0 01, then per record [type] 7B v1-v5 7A len(4, BE) data
    c1 c2, F7."""
    p, out = 1, []
    while d[p] != 0xF7:
        kind = d[p]
        assert d[p + 1] == 0x7B and d[p + 7] == 0x7A
        n = struct.unpack('>I', d[p + 8:p + 12])[0]
        out.append((kind, d[p + 12:p + 12 + n]))
        p += 12 + n + 2
    return out


def pic32_image(path):
    for kind, data in records(open(path, 'rb').read()):
        if kind == 3:
            return data
    raise SystemExit('no PIC32 record')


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

    def call(self, fn, *args, count=40_000_000):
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
        if uc.reg_read(UC_MIPS_REG_PC) != STOP:
            self.trap = f'{fn:x} did not return within {count} instructions (at {uc.reg_read(UC_MIPS_REG_PC):x})'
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
    """A 25-series serial NOR flash on SPI2 (SPI2STAT 0xBF821410, SPI2BUF 0xBF821420), selected by 0x8000 low (LATxCLR /
    LATxSET 0xBF860134 / 0xBF860138): 03 read, 02 page program, 20 4 KB sector erase, D8 64 KB erase, 06 / 04, 05 status
    (never busy). Programs 4 KB apart (0x9D0742D0 / 0x9D046B5C): banks 0-3 at (bank * 128 + program) * 0x1000, 4-7 at
    0x800000 + ..., 8-11 at 0xA00000 + ...; layer B at + 0x800."""

    def __init__(self, size=0x1000000):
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


def slot_address(bank, prog):
    if bank < 4:
        return (bank * 128 + prog) * 0x1000
    if bank < 8:
        return 0x800000 + ((bank - 4) * 128 + prog) * 0x1000
    return 0xA00000 + ((bank - 8) * 128 + prog) * 0x1000


# ------------------------------------------------------------------ booted as far as the main loop, for MIDI in
DELAYS = (0x9D081194, 0x9D0811C4)  # busy waits (counted loops)
BASIC = 0x9D04CD14  # the Basic Program into both layers and the edit buffer's copies; the param -> CC / NRPN maps
GLOBALS_INIT = 0x9D04CF9C  # every global's default through the global setter 0x9D04C860; the global -> NRPN map
HSM, HSM_CTOR, HSM_INIT = 0x80052E18, 0x9D01D250, 0x9D0800FC  # the panel state machine (initial pseudostate 0x9D023328)
MIDI_STEP = 0x9D05DECC  # the DIN input step (main loop)
IN_RING, IN_READ, IN_WRITE, IN_MASK = 0x8001AA10, 0x80000154, 0x80000156, 0x7FFF
OUT_RING, OUT_READ, OUT_WRITE, OUT_MASK = 0x80012A10, 0x80000150, 0x80000152, 0x7FFF
AUDIO_SEND = 0x9D075B18  # a word to the audio processor (the x86 program): (parameter << 16) | value and commands
SPI2BUF, SPI2STAT = 0xBF821420, 0xBF821410  # the program flash
U1TXREG, U1STA = 0xBF822020, 0xBF822010  # the MIDI out UART
USB_SEND = 0x9D06C338  # a byte to the USB MIDI port (global 9, MIDI Sysex Cable, USB: SysEx replies go there, not the ring)
LATCLR, LATSET, FLASH_CS = 0xBF860134, 0xBF860138, 0x8000
SLOT = 0x1000
PENDING, REQ_BANK, REQ_PROG, REQ_A3, REQ_A4 = 0x8000036C, 0x8000034C, 0x80000374, 0x8000037C, 0x80000354
CUR_BANK, CUR_PROG, PROGRAM_LOAD = 0x9D01E01C, 0x9D01E038, 0x9D022EB4

# The audio processor's answers about its sample instruments (it holds the library; the Main OS asks it over the 8-bit
# port and an interrupt brings the answer, neither of which runs here): modelled by a directory.
INST_NAME = 0x9D079534  # (group, category, number): the instrument's 16-character name into 0x80037E7C (number 0: none)
INST_RECORD = 0x9D079340  # (group, category, number): its two display lines into 0x80037E3C / 0x80037E52 (number 0: "1. -----")
INST_FIND = 0x9D079640  # (16-character name): where an instrument of that name is: 0x80037D30 / 34 / 38 (number 0: none)
NAME_BUF, RECORD_BUF, FOUND = 0x80037E7C, 0x80037E3C, 0x80037D30
# The OS's own copy of the library's records in its program flash, written by its library refresh (0x9D042A8C: a 0xFF
# marker, then each group's 17 categories' instrument counts at 0x5FD000; 0x9D042B80: 64 bytes for every number 0..count
# of every category at 0xC00000: two display lines of 22 bytes, loop, velocity layers, 18 zeros), read into its tables at
# start-up (0x9D040ED8: 0x80037E90 + 8 (17 g + c) = count + 1, start or -1). The instrument records of the loaded program
# (0x80037D3C, 64 bytes for layer A's instrument 1, 2, layer B's 1, 2) and the 69 reply (0x9D074954) come from it.
CACHE_COUNTS, CACHE_RECORDS, CACHE_TABLES = 0x5FD000, 0xC00000, 0x9D040ED8


class Directory:
    """{(group, category): [name | [name, layers, loop, second line], ...]} for numbers 1..n; a name is up to 16
    characters (the audio processor's instrument dictionary holds exactly 16: padded with spaces here). With `synthetic`,
    every slot (number 1-255) holds an instrument named 'G<g>C<c>N<n>' (1 velocity layer, no loop), and the OS's own copy
    of the library is left erased."""

    def __init__(self, spec=None, synthetic=False):
        self.d = {}
        self.synthetic = synthetic
        for g, c, names in spec or []:
            self.d[(g, c)] = names

    def entry(self, g, c, n):
        if n <= 0:
            return None
        if self.synthetic:
            return [f'G{g}C{c}N{n}', 1, 0]
        names = self.d.get((g, c), [])
        if n > len(names):
            return None
        e = names[n - 1]
        return e if isinstance(e, list) else [e, 1, 0]

    def name(self, g, c, n):
        e = self.entry(g, c, n)
        return e[0] if e else None

    def find(self, text):
        # CInstrumentDictionary::Find: the first entry whose 16 characters are the name's (the dictionary's order: by group,
        # category and number here)
        if self.synthetic:
            import re
            m = re.fullmatch(r'G(\d+)C(\d+)N(\d+)', text.split(b'\0')[0].decode('latin1').strip())
            return (int(m[1]), int(m[2]), int(m[3])) if m and int(m[1]) < 65 and int(m[2]) < 17 and 0 < int(m[3]) < 256 else None
        for (g, c), names in sorted(self.d.items()):
            for i, nm in enumerate(names):
                nm = nm[0] if isinstance(nm, list) else nm
                if name16(nm) == text:
                    return (g, c, i + 1)
        return None

    def record(self, g, c, n):
        """The 46 bytes the OS keeps of an instrument (0x80037E3C: 0x9D079340's answer): its two display lines (22 bytes
        each: "NN. " and the name; the sound set), loop, velocity layers; number 0 the OS's own "1. -----" (5 layers);
        zeros for an empty slot."""
        rec = bytearray(46)
        if n == 0:
            rec[0:22] = b'1. -----'.ljust(22, b' ')
            rec[22:44] = b' ' * 22
            rec[45] = 5
            return bytes(rec)
        e = self.entry(g, c, n)
        if e:
            rec[0:22] = (b'%02d. ' % (n + 1) + e[0].encode('latin1')).ljust(22, b' ')[:22]
            rec[22:44] = (e[3] if len(e) > 3 else '').encode('latin1').ljust(22, b' ')[:22]
            rec[44], rec[45] = e[2], e[1]
        return bytes(rec)

    def seed(self, mem):
        """The OS's copy of the library in its program flash, as its refresh writes it (0x9D042A8C / 0x9D042B80)."""
        counts = bytearray(b'\xff') + bytearray(65 * 17)
        recs = bytearray()
        for g in range(65):
            for c in range(17):
                n = len(self.d.get((g, c), []))
                counts[1 + 17 * g + c] = n
                for i in range(n + 1):
                    recs += self.record(g, c, i) + bytes(18)
        mem[CACHE_COUNTS:CACHE_COUNTS + len(counts)] = counts
        mem[CACHE_RECORDS:CACHE_RECORDS + len(recs)] = recs


def name16(s):
    return (s or '').encode('latin1')[:16].ljust(16, b' ')


REGS = [getattr(__import__('unicorn.mips_const', fromlist=['x']), f'UC_MIPS_REG_{i}') for i in range(32)]
CODE = (0x9D018000, 0x9D081960)
ACCESSORS = [(0x9D04D300, 0x9D04D324), (0x9D04D324, 0x9D04D3B0), (0x9D04DACC, 0x9D04E970), (0x9D04FA6C, 0x9D04FB10)]  # getter, audio send, setter, knob


class ProphetX(Os):
    def __init__(self, image):
        super().__init__(image)
        self.reads = None
        self.read_range = (0, -1)
        self.flash = SpiFlash()
        self.voice = []
        self.uart = []
        self.dir = Directory(synthetic=True)
        self.asked = []  # the instrument queries the OS made: [kind, group, category, number | name]
        for a in DELAYS:
            self.stub(a)
        self.stub(INST_NAME, self._inst_name)
        self.stub(INST_RECORD, self._inst_record)
        self.stub(INST_FIND, self._inst_find)
        self.usb = []
        self.stub(USB_SEND, lambda: self.usb.append(self.uc.reg_read(UC_MIPS_REG_A0) & 0xFF))
        self.uc.hook_add(UC_HOOK_CODE, self._audio, begin=AUDIO_SEND, end=AUDIO_SEND)
        self.uc.hook_add(UC_HOOK_MEM_READ, self._sfr_read, begin=SFR, end=SFR + 0xFFFFF)
        self.uc.hook_add(UC_HOOK_MEM_WRITE, self._sfr_write, begin=SFR, end=SFR + 0xFFFFF)

    def _audio(self, uc, addr, size, _):
        self.voice.append(uc.reg_read(UC_MIPS_REG_A0) & 0xFFFFFFFF)

    def _args(self):
        return [self.uc.reg_read(r) & 0xFF for r in (UC_MIPS_REG_A0, UC_MIPS_REG_A1, UC_MIPS_REG_A2)]

    def _inst_name(self):
        g, c, n = self._args()
        self.asked.append(['name', g, c, n])
        if n == 0:
            return
        nm = self.dir.name(g, c, n)
        self.uc.mem_write(phys(NAME_BUF), (name16(nm) if nm else b'\0' * 16) + b'\0')

    def _inst_record(self):
        g, c, n = self._args()
        self.asked.append(['record', g, c, n])
        # loop, velocity layers: the audio processor's 0x4033 / 0x4032 answers
        self.uc.mem_write(phys(RECORD_BUF), self.dir.record(g, c, n))

    def _inst_find(self):
        a = self.uc.reg_read(UC_MIPS_REG_A0)
        text = bytes(self.uc.mem_read(phys(a), 16))
        self.asked.append(['find', text.decode('latin1')])
        hit = self.dir.find(text) or (0, 0, 0)
        for k, v in enumerate(hit):
            self.poke(FOUND + 4 * k, v, 4)

    def _sfr_read(self, uc, access, addr, size, value, _):
        if addr == phys(SPI2STAT):
            uc.mem_write(addr, (0x0B).to_bytes(4, 'little'))  # receive buffer full, transmit buffer empty
        elif addr == phys(SPI2BUF):
            uc.mem_write(addr, self.flash.rx.to_bytes(4, 'little'))
        elif addr == phys(U1STA):  # transmit shift register empty
            uc.mem_write(addr, (0x100).to_bytes(4, 'little'))

    def _sfr_write(self, uc, access, addr, size, value, _):
        if addr == phys(SPI2BUF):
            self.flash.xfer(value)
        elif addr == phys(U1TXREG):
            self.uart.append(value & 0xFF)
        elif addr == phys(LATCLR) and value & FLASH_CS:
            self.flash.select(True)
        elif addr == phys(LATSET) and value & FLASH_CS:
            self.flash.select(False)

    def log_reads(self, first, last):
        self.reads, self.read_range = {}, (first, last)
        self.uc.hook_add(UC_HOOK_CODE, self._load, begin=CODE[0], end=CODE[1] - 1)

    def _load(self, uc, addr, size, _):
        o = addr - 0x9D000000
        w = int.from_bytes(self.image[o:o + 4], 'little')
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
            if self.read_range[0] <= wd % LAYER <= self.read_range[1]:
                key = '%08x' % addr
                if any(lo <= addr < hi for lo, hi in ACCESSORS):
                    key += '<%08x' % uc.reg_read(UC_MIPS_REG_RA)
                self.reads.setdefault(key, set()).add(wd)

    def set_slot(self, bank, prog, data):
        a = slot_address(bank, prog)
        self.flash.mem[a:a + SLOT] = bytes(int(x) & 0xFF for x in list(data) + [0xFF] * (SLOT - len(data)))

    def get_slot(self, bank, prog):
        a = slot_address(bank, prog)
        return list(self.flash.mem[a:a + SLOT])

    def set_edit(self, program):
        self.uc.mem_write(phys(EDIT), b''.join(int(x).to_bytes(2, 'little') for x in list(program) + [0] * (WORDS - len(program))))

    def boot(self, globals_, program, slots):
        for b, p, d in slots:
            self.set_slot(b, p, d)
        if not self.dir.synthetic:
            self.dir.seed(self.flash.mem)
            self.call(CACHE_TABLES)
        self.call(BASIC)
        self.call(GLOBALS_INIT)
        self.call(HSM_CTOR)
        self.call(HSM_INIT, HSM, 0)
        for i, v in globals_.items():
            self.poke(GLOBALS + 2 * int(i), v)
        self.call(MIDI_STEP)
        if program is not None:
            self.set_edit(program)
        self.voice = []

    def midi_in(self, msg):
        w = self.peek(IN_WRITE)
        for b in msg:
            self.poke(IN_RING + w, b, 1)
            w = (w + 1) & IN_MASK
        self.poke(IN_WRITE, w)
        for _ in range(len(msg) + 8):
            if self.peek(IN_READ) == w:
                break
            self.call(MIDI_STEP)

    def program_step(self):
        # the main loop's program change step (main 0x9D052940): for each layer whose pending flag (0x8000036C + 4i) has
        # counted down to 0, if the requested bank / program (0x8000034C / 0x80000374 + 4i) differ from the current ones (0x9D01E01C /
        # 0x9D01E038) it loads them (0x9D022EB4); the flag then goes back to -1
        # (a timer counts the flag down from 500 after a bank select or program change: taken here as run out after each
        # step's messages, so a step's bank select and program change load once, as on the unit)
        for i in (0, 1):
            if self.peek(PENDING + 4 * i, 4) == 0xFFFFFFFF:
                continue
            bank, prog = self.peek(REQ_BANK + 4 * i, 4), self.peek(REQ_PROG + 4 * i, 4)
            if bank != self.call(CUR_BANK, i) or prog != self.call(CUR_PROG, i):
                self.call(PROGRAM_LOAD, HSM, bank & 0xFFFF, prog & 0xFFFF, self.peek(REQ_A3 + 4 * i, 2), self.peek(REQ_A4 + 4 * i, 4), 0)
            self.poke(PENDING + 4 * i, 0xFFFFFFFF, 4)

    def midi_out(self):
        r, w = self.peek(OUT_READ), self.peek(OUT_WRITE)
        out, self.uart = self.uart, []
        while r != w:
            out.append(self.peek(OUT_RING + r, 1))
            r = (r + 1) & OUT_MASK
        self.poke(OUT_READ, w)
        return out


def run_midi(image, items):
    out = []
    for c in items:
        t = ProphetX(image)
        if 'dir' in c:
            t.dir = Directory(c['dir'])
        sent, usb, voice, diffs, watch, err, slots = [], [], [], [], [], None, []
        for a, data in c.get('flash', []):
            t.flash.mem[a:a + len(data)] = bytes(int(x) & 0xFF for x in data)
        try:
            t.boot(c.get('globals', {}), c.get('program'), c.get('slots', []))
            for call in c.get('init', []):
                t.call(call[0], *call[1:])
            t.midi_out()
            t.usb = []
            t.voice = []
            for a, v, n in c.get('poke', []):
                t.poke(a, v, n)
            for pc, pokes in c.get('at', []):
                def at_pc(uc, addr, size, _, pokes=pokes):
                    for a, v, n in pokes:
                        t.poke(a, v, n)
                t.uc.hook_add(UC_HOOK_CODE, at_pc, begin=pc, end=pc)
            if c.get('reads'):
                t.log_reads(*c['reads'])
            dif = c.get('diff')
            before = t.words(*dif) if dif else None
            for step in c['steps']:
                t.voice = []
                for m in step:
                    if isinstance(m, dict):
                        t.call(m['call'][0], *m['call'][1:])
                    else:
                        t.midi_in(m)
                t.program_step()
                sent.append(t.midi_out())
                usb.append(t.usb)
                t.usb = []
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
        flash = [list(t.flash.mem[a:a + n]) for a, n in c.get('readflash', [])]
        reads = {k: sorted(v) for k, v in (t.reads or {}).items()}
        out.append({'name': c.get('name'), 'sent': sent, 'usb': usb, 'voice': voice if c.get('voice') else None, 'diffs': diffs, 'watch': watch, 'read': read, 'slots': slots, 'reads': reads, 'flash': flash, 'asked': t.asked if c.get('asked') else None, 'error': err})
    return out


def run_fn(image, items):
    t = ProphetX(image)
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
    src, mode, inp, dst = sys.argv[1:5]
    image = pic32_image(src)
    items = json.load(open(inp))
    if mode == 'display':
        t = Os(image)
        out = []
        for c in items:
            for a, v, n in c.get('poke', []):
                t.poke(a, v, n)
            texts = []
            for v in range(c['max'] + 1):
                for a, per in c.get('vpoke', []):
                    t.uc.mem_write(phys(a), bytes(per[v]))
                try:
                    texts.append(t.show(c['p'], v))
                except UcError as e:
                    texts.append(f'!{e} {t.trap or ""} @{t.uc.reg_read(UC_MIPS_REG_PC):x}')
                    break
            out.append(texts)
    elif mode == 'globals':
        t = Os(image)
        out = {}
        for g, mx, *rest in items:
            texts = []
            for v in range(mx + 1):
                for a, per in (rest[0] if rest else []):
                    t.uc.mem_write(phys(a), bytes(per[v]))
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
