"""Runs single functions of a DSI PIC32 OS (Pro 2 Main 1.4.0.1, Prophet 12 Main 1.4.2.3: MIPS32 images at
0x9D000000, some MIPS16e) in unicorn, to read what the instrument shows for each parameter value and, for the Pro 2,
what it does with what it gets over MIDI.

Each image's crt0 is followed: sp, gp, .data copied (the profile below), .bss left zero. Then:

    display  the program parameter display routine for each value: out.json {param: [text for 0..max]}
    globals  the global display routine for each value of each global (set first in the globals' words)

    python -I tools/sequential/pro2_emu.py <os.syx> display|globals <params.json> <out.json> [pro2|p12]

params.json: [[param, max], ...].

The Pro 2 only:

    midi     MIDI in through the OS's own input. Booted as far as its main loop: the Basic Program into the edit
             buffer (0x9D02D768), the global defaults (0x9D02E8CC), the event records (0x9D017BE0), the panel state
             machine (a QP-style hierarchical state machine at 0xA0001104: constructor 0x9D0032A8, init 0x9D0371AC,
             which loads program 1-1 from the program flash and enters the play state 0x9D00EDD4). Each message's
             bytes go into the MIDI-in ring (0xA000BA44, write index 0xA0000D9E: what the UART interrupt 0x9D02888C
             does) and the input step 0x9D02A48C runs until the ring is read (running status, the channel filter by
             global 2, CC 99 / 98 / 6 / 38 / 96 / 97 / 101 / 100, the SysEx collector 0xA000FCAC and its receiver
             0x9D02C014 / 0x9D02BA18 / 0x9D02BC38); the events go to the state machine through its dispatcher
             0x9D036E10 (NRPN, SysEx requests: event 0xB). What it sends is read from its MIDI-out ring (0xA0009A44,
             write index 0xA0000D9A); the words sent to the voice processor (0x9D030100) are collected.
             The program flash (SPI1, chip select RD14) is modelled: read (03), page program (02), sector erase
             (20), status (05), write enable (06); the 792 slots at (bank * 99 + program) * 1024.
             in:  [{name, globals: {i: v}, program: [1024 bytes] (the edit buffer to start from), slots: [[bank,
                   program, [1024 bytes]]] (flash contents), poke: [[address, value, size]], steps: [[message, ...],
                   ...], diff: [address, words], watch: [[address, size]], read: [[address, count, "b"|"h"]],
                   getter: true (log every parameter the getter 0x9D02D750 is asked for, by caller), readslots:
                   [[bank, program]], calls: [[address, args...]] (OS functions run after the steps)}]
             out: [{name, sent: [[bytes] per step], dsp: [[words] per step], diffs: [[[index, old, new]] per step],
                   watch: [[values] per step], read: [...], slots: [[1024 bytes]], getter: {caller: [params]},
                   error}]
    fn       OS functions on an edit buffer (booted as for midi): the receive clamp 0x9D02D9DC, the format upgrade
             0x9D025FD4, the sequencer's step addressing (0x9D038A68 values, 0x9D038990 slew / velocity / tie,
             0x9D038948 track 1 slews, 0x9D038F54 / 0x9D038860 the on bits, 0x9D039100 ties, 0x9D03AF24 note tracks)
             in:  [{program: [1024 words], poke: [[address, value, size]], calls: [[address, args...]], edit: true}]
             out: [{ret: [v0 per call], edit: [1024 words] | null, error}]

    python -I tools/sequential/pro2_emu.py <Pro2_Main_1.4.0.1.syx> midi|fn <in.json> <out.json>
"""
import json
import sys

from unicorn import (Uc, UcError, UC_ARCH_MIPS, UC_MODE_MIPS32, UC_MODE_LITTLE_ENDIAN, UC_HOOK_CODE, UC_HOOK_MEM_READ, UC_HOOK_MEM_WRITE,
                     UC_HOOK_INTR, UC_ERR_EXCEPTION)
from unicorn.mips_const import (UC_MIPS_REG_PC, UC_MIPS_REG_SP, UC_MIPS_REG_GP, UC_MIPS_REG_RA, UC_MIPS_REG_A0, UC_MIPS_REG_A1,
                                UC_MIPS_REG_A2, UC_MIPS_REG_A3, UC_MIPS_REG_V0)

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

    def call(self, fn, *args, count=2_000_000):
        uc = self.uc
        uc.reg_write(UC_MIPS_REG_SP, 0xA001E000)
        uc.reg_write(UC_MIPS_REG_GP, self.prof['gp'])
        for r, v in zip((UC_MIPS_REG_A0, UC_MIPS_REG_A1, UC_MIPS_REG_A2, UC_MIPS_REG_A3), args):
            uc.reg_write(r, v)
        uc.reg_write(UC_MIPS_REG_RA, self.prof['stop'])
        uc.emu_start(fn, self.prof['stop'], count=count)

    def cstr(self, a, n=48):
        b = bytes(self.uc.mem_read(phys(a), n))
        return b.split(b'\0')[0].decode('latin1')

    def show(self, entry, p, v):
        fn, order = entry
        args = [{'0': 0, 'p': p, 'v': v, 'b': BUF}[c] for c in order]
        self.uc.mem_write(phys(BUF), bytes(48))
        self.call(fn, *args)
        return self.cstr(BUF)


# ------------------------------------------------------------------ the Pro 2's MIDI input, program flash and voice processor
EDIT, GLOBALS = 0xA0006B68, 0xA0007368
GETTER = 0x9D02D750
DSP_SEND = 0x9D030100            # one word to the voice processor (SPI4)
DSP_ASK = 0x9D0301B4             # a word out, a word back
DELAYS = (0x9D02F100, 0x9D02EFE4)  # millisecond / busy-wait loops
INT_SET = 0x9D03CE68             # interrupt enable / flag bits (MIPS16e)
BASIC = 0x9D02D768               # every parameter's default into the edit buffer, its copy and the voice processor
GLOBALS_INIT = 0x9D02E8CC
EVENTS_INIT = 0x9D017BE0
HSM, HSM_CTOR, HSM_INIT, HSM_DISPATCH = 0xA0001104, 0x9D0032A8, 0x9D0371AC, 0x9D036E10
PLAY = 0x9D00EDD4
MIDI_STEP = 0x9D02A48C
IN_RING, IN_READ, IN_WRITE = 0xA000BA44, 0xA0000D9C, 0xA0000D9E   # gp - 0x7F44 / - 0x7F42
OUT_RING, OUT_WRITE = 0xA0009A44, 0xA0000D9A                     # gp - 0x7F46
LATDCLR, LATDSET, SPI1STAT, SPI1BUF = 0xBF8860E4, 0xBF8860E8, 0xBF805810, 0xBF805820
SPI4STAT = 0xBF805E10
FLASH_CS = 0x4000
SLOT = 1024


class SpiFlash:
    """The program flash as the OS drives it: one command per chip select."""

    def __init__(self, size=0x100000):
        self.mem = bytearray(b'\xff' * size)
        self.cmd, self.addr, self.n, self.out = None, 0, 0, 0xFF
        self.page = []

    def select(self):
        self.cmd, self.addr, self.n, self.page = None, 0, 0, []

    def deselect(self):
        if self.cmd == 0x02:
            for i, b in enumerate(self.page):
                a = (self.addr & ~0xFF) | ((self.addr + i) & 0xFF)
                self.mem[a] &= b
        elif self.cmd == 0x20:
            a = self.addr & ~0xFFF
            self.mem[a:a + 0x1000] = b'\xff' * 0x1000
        self.cmd = None

    def xfer(self, b):
        if self.cmd is None:
            self.cmd, self.n, self.out = b, 0, 0xFF
            if b == 0x05:
                self.out = 0
            return
        if self.cmd in (0x03, 0x02, 0x20) and self.n < 3:
            self.addr = (self.addr << 8) | b
            self.n += 1
            self.out = 0xFF
            return
        if self.cmd == 0x03:
            self.out = self.mem[self.addr % len(self.mem)]
            self.addr += 1
        elif self.cmd == 0x02:
            self.page.append(b)
        elif self.cmd == 0x05:
            self.out = 0  # never busy


class Pro2(Os):
    def __init__(self, image):
        super().__init__(image, PROFILES['pro2'])
        uc = self.uc
        self.flash = SpiFlash()
        self.cs = False
        self.dsp, self.calls = [], {}
        self.getter_log = None
        stubs = {DSP_SEND: lambda: self.dsp.append(self.reg(UC_MIPS_REG_A0)), DSP_ASK: None, INT_SET: None}
        for a in DELAYS:
            stubs[a] = None
        for a, fn in stubs.items():
            uc.hook_add(UC_HOOK_CODE, self._stub(fn), begin=a, end=a)
        uc.hook_add(UC_HOOK_CODE, self._getter, begin=GETTER, end=GETTER)
        uc.hook_add(UC_HOOK_MEM_READ, self._sfr_read, begin=SFR, end=SFR + 0xFFFFF)
        uc.hook_add(UC_HOOK_MEM_WRITE, self._sfr_write, begin=SFR, end=SFR + 0xFFFFF)
        self.trap = None
        uc.hook_add(UC_HOOK_INTR, self._intr)

    def _intr(self, uc, intno, _):
        # a CPU exception (the compiler's divide-by-zero check "teq" among them): the call stops with it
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
            if ra == self.prof['stop']:  # a tail call to a stub: the call ends here
                uc.emu_stop()
        return hook

    def _getter(self, uc, addr, size, _):
        if self.getter_log is not None:
            ra = '%08x' % uc.reg_read(UC_MIPS_REG_RA)
            self.getter_log.setdefault(ra, set()).add(uc.reg_read(UC_MIPS_REG_A0) & 0xFFFF)

    def _sfr_read(self, uc, access, addr, size, value, _):
        if addr == phys(SPI1STAT) or addr == phys(SPI4STAT):
            uc.mem_write(addr, (0x0B).to_bytes(4, 'little'))  # receive buffer full, transmit buffer empty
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

    def call(self, fn, *args, count=20_000_000):
        uc = self.uc
        uc.reg_write(UC_MIPS_REG_SP, 0xA001F800)
        uc.reg_write(UC_MIPS_REG_GP, self.prof['gp'])
        for r, v in zip((UC_MIPS_REG_A0, UC_MIPS_REG_A1, UC_MIPS_REG_A2, UC_MIPS_REG_A3), args):
            uc.reg_write(r, v)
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

    def boot(self, globals_, program, slots):
        for b, p, d in slots:
            self.set_slot(b, p, d)
        self.call(BASIC)
        self.call(GLOBALS_INIT)
        self.call(EVENTS_INIT)
        self.call(HSM_CTOR)
        self.call(HSM_INIT, HSM, 0)  # (it reads the globals back from the flash)
        for i, v in globals_.items():
            self.poke(GLOBALS + 2 * int(i), v)
        self.call(MIDI_STEP)  # the main loop's first pass: clears the start-up flag (.data 1) that drops the first MIDI read
        if program is not None:
            self.uc.mem_write(phys(EDIT), b''.join(int(x).to_bytes(2, 'little') for x in list(program) + [0] * (1024 - len(program))))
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
        n = self.peek(OUT_WRITE)
        out = list(self.uc.mem_read(phys(OUT_RING), n))
        self.poke(OUT_WRITE, 0)
        return out


def run_midi(image, items):
    out = []
    for c in items:
        t = Pro2(image)
        sent, dsp, diffs, watch, err, slots = [], [], [], [], None, []
        try:
            t.boot(c.get('globals', {}), c.get('program'), c.get('slots', []))
            t.midi_out()
            for a, v, n in c.get('poke', []):
                t.poke(a, v, n)
            if c.get('getter'):
                t.getter_log = {}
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
        getter = {k: sorted(v) for k, v in (t.getter_log or {}).items()}
        out.append({'name': c.get('name'), 'sent': sent, 'dsp': dsp, 'diffs': diffs, 'watch': watch, 'read': read, 'slots': slots,
                    'getter': getter, 'error': err})
    return out


def run_fn(image, items):
    """OS functions on an edit buffer: each item {program: [1024], poke: [[address, value, size]], calls: [[address,
    a0, a1, ...], ...], edit: true (return the edit buffer after)} -> {ret: [v0 per call], edit, error}. One booted
    OS for all items (the edit buffer set anew for each)."""
    t = Pro2(image)
    t.boot({}, None, [])
    out = []
    for c in items:
        rets, err = [], None
        try:
            if 'program' in c:
                t.uc.mem_write(phys(EDIT), b''.join(int(x).to_bytes(2, 'little') for x in c['program']))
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
    if mode == 'midi':
        json.dump(run_midi(image, json.load(open(src))), open(dst, 'w'))
        return
    if mode == 'fn':
        json.dump(run_fn(image, json.load(open(src))), open(dst, 'w'))
        return
    prof = PROFILES[sys.argv[5] if len(sys.argv) > 5 else 'pro2']
    t = Os(image, prof)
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
