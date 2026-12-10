"""Runs the Prophet-5 / Prophet-10 Rev4 Main OS 2.1.0 (prophet5_main_2.1.0.syx) in unicorn, to read what the
instrument shows and what it does with the MIDI it gets.

The update file is decoded by tools/sequential/p5r4_ldr.py: an Analog Devices loader stream for an ADSP-SC57x (an ARM
Cortex-A5 beside a SHARC+ core); the ARM application is its first executable, Thumb-2 code loaded at 0x2002E000 in the
L2 SRAM with its data up to 0x200505A4 and its .bss to 0x200874CC. It is loaded here as the boot ROM would leave it
(the blocks written, the fills applied); unicorn runs it as a Cortex-A9 (the same ARMv7-A Thumb-2 and VFP).

Memory: L2 0x20000000-0x20100000, the L2 cache controller 0x10000000, the system peripherals 0x30000000-0x32000000
and the SHARC's L1 seen from the ARM 0x28000000 as plain memory (reads give what was last written; the SPI2 status
0x31044040 and data 0x31044050 always read "done"), the program flash 0x60000000 (16 MB, erased) as the OS reads it
memory-mapped (0x2003E2F8). Replaced here (hardware only): the L2 cache set-up 0x200430C0, the loader of another
device's image 0x2003E600, the flash sector write 0x2003E3E4 (acts on the modelled flash), the delays, and the MIDI
drivers at their boundary (bytes in through 0x200342A8 (port, &byte), out through 0x200341B0 (data, length) for SysEx
and the channel senders' UART / USB writers). A call returns to STOP (an address the code never reaches).

    boot    (internal) the entry 0x2002E001 (modes, .bss cleared, the C runtime) and main 0x2003D340 up to its call of
            the scheduler start 0x200313D8: every module initialised, the UI active object started.
    midi    each case on a freshly booted OS: `flash` written first, then MIDI set up (`globals`), `edit` and `poke`,
            then each step's messages in through the OS's own input on `port` (0 = MIDI DIN, 1 = USB); a step's element
            is a MIDI message or {"wait": true}: time passes on the state an MTS dump leaves the UI in (wait_received)

    python -I tools/sequential/p5r4_emu.py <prophet5_main_2.1.0.syx> <mode> <in.json> <out.json>
"""
import json
import os
import struct
import sys

from unicorn import Uc, UcError, UC_ARCH_ARM, UC_MODE_THUMB, UC_HOOK_CODE, UC_HOOK_MEM_READ
from unicorn.arm_const import (UC_CPU_ARM_CORTEX_A9, UC_ARM_REG_PC, UC_ARM_REG_SP, UC_ARM_REG_LR, UC_ARM_REG_R0, UC_ARM_REG_R1,
                               UC_ARM_REG_R2, UC_ARM_REG_R3, UC_ARM_REG_C1_C0_2, UC_ARM_REG_FPEXC)

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from p5r4_ldr import decode_syx  # noqa: E402
from take5_ldr import parse_ldr  # noqa: E402

L2, L2_SIZE = 0x20000000, 0x00100000
SYS, SYS_SIZE = 0x30000000, 0x02000000
L2CC = 0x10000000
SHL1 = 0x28000000
STACKS = 0x3F000000
STACK = 0x3F0F0000
STOP = 0x3F0FFF00  # a call returns here
FLASH, FLASH_SIZE = 0x60000000, 0x01000000
SPI_STATUS, SPI_RX = 0x31044040, 0x31044050
FLASH_WRITE = 0x2003E3E4  # (address, buffer, length): 4 KB sectors erased and programmed
MAIN_SCHED = 0x2003D5E0  # main's call of the scheduler start
PARAMS, GLOBAL_COUNT = 99, 29
EDIT = 0x2007B9C4  # the edit buffer: layer A's 99 words, layer B's at +0xC6
GLOBALS = 0x2007AA84  # the 29 global words
PARAM_SET = 0x2003CCB8  # (source, layer, parameter, value, link): the edit buffer, CC / NRPN out
GLOBAL_SET = 0x20037B74  # (source, global, value)
# the UI active object (QP): get an event (0x200318A4), dispatch it (vtable [1]), free it (0x200319EC), as its thread
# does (0x200313A4); its queue holds events while the front event (me + 0x0C) is set
AO, AO_GET, QF_GC = 0x20057390, 0x200318A4, 0x200319EC
# the MIDI input: the 1 ms timer callback 0x200342EE reads bytes through 0x200342A8 (port 0 = MIDI DIN, 1 = USB),
# applies running status and the channel filter, collects and dispatches SysEx (0x20034C1C), and puts channel
# messages into a FreeRTOS message buffer (0x2003011C) that the MIDI task (0x200344AC) hands to the CC / NRPN
# parser 0x20033D88, which posts events to the UI active object
MIDI_START, MIDI_STEP, MIDI_READ, MIDI_OVF = 0x2003D6E8, 0x200342EE, 0x200342A8, 0x200342D0
MSG_SEND, CC_PARSE = 0x2003011C, 0x20033D88
UART_WRITE, USB_WRITE = 0x20032C88, 0x200337D0  # (handle, length, data), (length, data): 0 = sent
# the SysEx input's event to the UI (0x2003BDAC: type, command, ...: 0 idle, 1 a request, 6 done) and the countdown of the
# state an MTS dump leaves the UI in (Os.wait_received)
SYSEX_EVENT, RECEIVED_COUNT = 0x2003BDAC, 0x2005754C


def load_app(syx):
    """The ARM application's blocks: [(address, bytes)] as the boot ROM writes them (fills expanded)."""
    u = decode_syx(syx)
    blocks, _ = parse_ldr(u)
    firsts = [i for i, b in enumerate(blocks) if not b.get('bad') and 'FIRST' in b['names']]
    out = []
    for b in blocks[firsts[0] + 1:firsts[1]]:
        if 'FILL' in b['names']:
            out.append((b['addr'], (struct.pack('<I', b['arg']) * (b['count'] // 4 + 1))[:b['count']]))
        elif b['data'] is not None:
            out.append((b['addr'], u[b['data']:b['data'] + b['count']]))
    return out


class Os:
    def __init__(self, blocks):
        self.uc = uc = Uc(UC_ARCH_ARM, UC_MODE_THUMB)
        uc.ctl_set_cpu_model(UC_CPU_ARM_CORTEX_A9)
        for a, n in ((L2, L2_SIZE), (SYS, SYS_SIZE), (L2CC, 0x100000), (SHL1, 0x01000000), (STACKS, 0x100000), (FLASH, FLASH_SIZE)):
            uc.mem_map(a, n)
        uc.mem_write(FLASH, bytes([0xFF]) * FLASH_SIZE)
        for a, data in blocks:
            uc.mem_write(a, data)
        uc.reg_write(UC_ARM_REG_C1_C0_2, uc.reg_read(UC_ARM_REG_C1_C0_2) | (0xF << 20))
        uc.reg_write(UC_ARM_REG_FPEXC, 0x40000000)
        self.flash_writes = []

        def spi(uc_, access, addr, size, value, _):
            uc_.mem_write(SPI_STATUS, struct.pack('<I', 0x47000))
            uc_.mem_write(SPI_RX, struct.pack('<I', 2))
        uc.hook_add(UC_HOOK_MEM_READ, spi, begin=SPI_STATUS, end=SPI_RX + 3)

    def stub(self, addr, fn=None, ret=0):
        """Answer the function at addr here: fn() runs, r0 = its result (or ret), back to lr."""
        def hook(uc, a, size, _):
            r = fn() if fn else ret
            uc.reg_write(UC_ARM_REG_R0, (r if r is not None else ret) & 0xFFFFFFFF)
            uc.reg_write(UC_ARM_REG_PC, uc.reg_read(UC_ARM_REG_LR))
        return self.uc.hook_add(UC_HOOK_CODE, hook, begin=addr, end=addr)

    def reg(self, r):
        return self.uc.reg_read(r)

    def call(self, fn, *args, count=50_000_000):
        uc = self.uc
        uc.reg_write(UC_ARM_REG_SP, STACK)
        for r, v in zip((UC_ARM_REG_R0, UC_ARM_REG_R1, UC_ARM_REG_R2, UC_ARM_REG_R3), args[:4]):
            uc.reg_write(r, v & 0xFFFFFFFF)
        if len(args) > 4:  # stack arguments
            sp = STACK - 4 * (len(args) - 4)
            uc.mem_write(sp, struct.pack(f'<{len(args) - 4}I', *[a & 0xFFFFFFFF for a in args[4:]]))
            uc.reg_write(UC_ARM_REG_SP, sp)
        uc.reg_write(UC_ARM_REG_LR, STOP | 1)
        uc.emu_start(fn | 1, STOP, count=count)
        return uc.reg_read(UC_ARM_REG_R0)

    def words(self, a, n):
        return list(struct.unpack(f'<{n}H', bytes(self.uc.mem_read(a, 2 * n))))

    def set_words(self, a, ws):
        self.uc.mem_write(a, struct.pack(f'<{len(ws)}H', *[int(w) & 0xFFFF for w in ws]))

    def poke(self, a, v, n=2):
        self.uc.mem_write(a, (int(v) & ((1 << (8 * n)) - 1)).to_bytes(n, 'little'))

    def peek(self, a, n=2):
        return int.from_bytes(self.uc.mem_read(a, n), 'little')

    def _flash_write(self):
        a, src, n = self.reg(UC_ARM_REG_R0), self.reg(UC_ARM_REG_R1), self.reg(UC_ARM_REG_R2)
        if a > 0xFFFFFF or a & 0xFFF or n & 0xFFF or n > FLASH_SIZE - a:
            return 1
        self.uc.mem_write(FLASH + a, bytes(self.uc.mem_read(src, n)))
        self.flash_writes.append((a, n))
        return 0

    def boot(self, count=400_000_000):
        uc = self.uc
        self.stub(0x200430C0)            # the L2 cache controller set-up (polls it)
        self.stub(0x2003E600)            # streams an image from the flash into another device
        self.stub(0x200401C0)            # the USB controller set-up (polls the controller)
        self.stub(0x20035AB4)            # a TWI read (polls the TWI)
        self.stub(0x200360F0)            # delays (busy loops)
        self.stub(0x200360B0)
        self.stub(FLASH_WRITE, self._flash_write)
        uc.reg_write(UC_ARM_REG_SP, STACK)
        uc.emu_start(0x2002E001, MAIN_SCHED, count=count)
        return uc.reg_read(UC_ARM_REG_PC)

    # ------------------------------------------------------------------ MIDI through the OS's own input
    def midi_setup(self, globals_=None):
        """After boot: MIDI started (0x2003D6E8: the message buffer, the 1 ms input timer and the MIDI task, created,
        not run), the given globals set through the OS's own setter, the byte feeder and the output writers hooked."""
        self.rx = {0: [], 1: []}
        self.sent = []
        self.chan = []
        self.call(MIDI_START)
        # the two "ready" reports (signal 0x12, index 0 and 1) the UI waits for: then it builds its parameter maps,
        # loads the current program and lets MIDI events through (UI + 0x15A = 1, read by the posters 0x2003BD5C /
        # 0x2003BDAC)
        for i in range(2):
            self.dispatch(0x12, struct.pack('<H', i))
        self.drain()
        for g, v in (globals_ or {}).items():
            self.call(GLOBAL_SET, 1, int(g), v)

        def read_byte():
            port, dst = self.reg(UC_ARM_REG_R0), self.reg(UC_ARM_REG_R1)
            q = self.rx.get(port)
            if not q:
                return 0
            self.poke(dst, q.pop(0), 1)
            return 1

        def uart():
            n, src = self.reg(UC_ARM_REG_R1), self.reg(UC_ARM_REG_R2)
            self.sent.append(('din', list(self.uc.mem_read(src, n))))
            return 0

        def usb():
            n, src = self.reg(UC_ARM_REG_R0), self.reg(UC_ARM_REG_R1)
            self.sent.append(('usb', list(self.uc.mem_read(src, n))))
            return 0

        def msg_send():
            # the input step's channel message (6 bytes: port, channel, status, length, data 1, data 2) into the
            # MIDI task's message buffer: kept here and handed to the task's parser after the step
            src, n = self.reg(UC_ARM_REG_R1), self.reg(UC_ARM_REG_R2)
            self.chan.append(bytes(self.uc.mem_read(src, n)))
            return n
        self.stub(MIDI_READ, read_byte)
        self.stub(MIDI_OVF, ret=0)
        self.stub(UART_WRITE, uart)
        self.stub(USB_WRITE, usb)
        self.stub(MSG_SEND, msg_send)
        self.call(MIDI_STEP, 0)
        self.call(MIDI_STEP, 0)

    def dispatch(self, sig, payload=b''):
        """A static event (pool 0: never freed) straight into the UI active object."""
        ev = STACK + 0x800
        self.uc.mem_write(ev, struct.pack('<HBB', sig, 0, 0) + payload)
        vtab = self.peek(AO, 4)
        return self.call(self.peek(vtab + 4, 4) & ~1, AO, ev)

    def drain(self):
        """Every event queued to the UI active object, dispatched as its thread does (0x200313A4)."""
        vtab = self.peek(AO, 4)
        dispatch = self.peek(vtab + 4, 4) & ~1
        for _ in range(256):
            if not self.peek(AO + 0x0C, 4):
                return
            e = self.call(AO_GET, AO)
            self.call(dispatch, AO, e)
            self.call(QF_GC, e)

    def midi_in(self, msg, port=0):
        """One message's bytes in on a port; the input step runs until they are read, the MIDI task's parser takes
        the channel messages it queued, the UI active object handles what was posted."""
        self.rx[port].extend(int(b) & 0xFF for b in msg)
        for _ in range(len(msg) + 4):
            self.call(MIDI_STEP, 0)
            if not self.rx[port]:
                break
            self.drain()
        self.call(MIDI_STEP, 0)
        while self.chan:
            m = self.chan.pop(0)
            buf = STACK + 0x200
            self.uc.mem_write(buf, m + bytes(8))
            self.call(CC_PARSE, m[0], m[1], m[2], buf + 4)
        self.drain()

    def midi_out(self):
        out = {'din': [], 'usb': []}
        for port, b in self.sent:
            out[port].extend(b)
        self.sent = []
        return out

    def wait_received(self):
        """Time passing after an MTS dump: its "done" event (type 6, command 0x67) takes the UI from its main state
        0x20039800 to 0x200387B8, which counts the SysEx messages that follow (UI + 0x164), sets a countdown to 84 on
        entry and on each of them (0x2003C934 into 0x2005754C) and takes requests (05, 06, 0E: type-1 events) without an
        answer; the Panel Timer (xTimerCreate at 0x2003D58A: every 6 ticks, callback 0x2003C4C8) counts it down and at 0
        posts the SysEx idle event (0x2003BDAC with type 0), which takes the UI back. Here the countdown is run out at
        once."""
        if self.peek(RECEIVED_COUNT, 4):
            self.poke(RECEIVED_COUNT, 0, 4)
            self.call(SYSEX_EVENT, 0, 0, 0, 0, 0)
            self.drain()

    def edit(self, layer=0):
        return self.words(EDIT + 0xC6 * layer, PARAMS)

    def globals_(self):
        return self.words(GLOBALS, GLOBAL_COUNT)


# the LED display: three 7-segment digits set by 0x20036A40 (digit, character, dot on, dot) from the font 0x2004E218
# (41 characters: 0-9, A-Z, then o, blank, -, _ and one more); the characters as the segments show them
FONT_CHARS = list('0123456789AbCdEFGHiJKLMnOPqrStUVWXYZo -_') + ['=']
SET_DIGIT = 0x20036A40


def show(t, items):
    """Runs display routines: each item {call: [function, args...], globals: {g: v}, edit: {layer: {p: v}},
    poke: [[address, value, bytes]]} gives the three characters the routine puts on the LED display."""
    digits = {}

    def hook(uc, a, s, d):
        digits[uc.reg_read(UC_ARM_REG_R0)] = uc.reg_read(UC_ARM_REG_R1)
    h = t.uc.hook_add(UC_HOOK_CODE, hook, begin=SET_DIGIT, end=SET_DIGIT)
    out = []
    for it in items:
        for g, v in (it.get('globals') or {}).items():
            t.poke(GLOBALS + 2 * int(g), v)
        for layer, ps in (it.get('edit') or {}).items():
            for p, v in ps.items():
                t.poke(EDIT + 0xC6 * int(layer) + 2 * int(p), v)
        for a, v, n in it.get('poke', []):
            t.poke(a, v, n)
        digits.clear()
        try:
            # a chain: each call's r0 goes where a later call has "ret"
            ret = 0
            for fn, *args in it.get('chain', [it.get('call')]):
                ret = t.call(fn, *[ret if a == 'ret' else a for a in args])
            out.append(''.join(FONT_CHARS[digits[k]] if digits.get(k, 99) < len(FONT_CHARS) else '?' for k in range(3)))
        except UcError as e:
            out.append(f'!{e} @{t.reg(UC_ARM_REG_PC):x}')
    t.uc.hook_del(h)
    return out


def run_case(blocks, c, booted=None):
    """One `midi` case on a freshly booted OS."""
    t = booted or Os(blocks)
    if not booted:
        t.boot()
    for a, data in c.get('flash', []):
        t.uc.mem_write(FLASH + a, bytes(data))
    t.midi_setup(c.get('globals', {}))
    for layer, ws in (c.get('edit') or {}).items():
        t.set_words(EDIT + 0xC6 * int(layer), list(ws) + [0] * (PARAMS - len(ws)))
    for a, v, n in c.get('poke', []):
        t.poke(a, v, n)
    sets, gsets = [], []
    R = lambda r: t.uc.reg_read(r)  # noqa: E731
    t.uc.hook_add(UC_HOOK_CODE, lambda uc, a, s, d: sets.append([R(UC_ARM_REG_R1), R(UC_ARM_REG_R2), R(UC_ARM_REG_R3), R(UC_ARM_REG_R0)]),
                  begin=PARAM_SET, end=PARAM_SET)
    t.uc.hook_add(UC_HOOK_CODE, lambda uc, a, s, d: gsets.append([R(UC_ARM_REG_R1), R(UC_ARM_REG_R2), R(UC_ARM_REG_R0)]),
                  begin=GLOBAL_SET, end=GLOBAL_SET)
    t.midi_in([0xFE], c.get('port', 0))
    t.midi_out()
    res = {'name': c.get('name'), 'sent': [], 'sets': [], 'gsets': [], 'edits': [], 'error': None}
    try:
        for step in c['steps']:
            sets.clear()
            gsets.clear()
            for m in step:
                if isinstance(m, dict) and m.get('wait'):
                    t.wait_received()
                else:
                    t.midi_in(m, c.get('port', 0))
            res['sent'].append(t.midi_out())
            res['sets'].append(sets[:])
            res['gsets'].append(gsets[:])
            if c.get('editEach'):
                res['edits'].append([t.edit(0), t.edit(1), t.peek(AO + 0x19E, 1)])
    except UcError as e:
        res['error'] = f'{e} at {t.reg(UC_ARM_REG_PC):x}'
    res['read'] = [list(t.uc.mem_read(a, n)) if k == 'b' else t.words(a, n) for a, n, k in c.get('read', [])]
    res['flash'] = [list(t.uc.mem_read(FLASH + a, n)) for a, n in c.get('flashRead', [])]
    res['edit'] = [t.edit(0), t.edit(1)] if c.get('editAfter') else None
    res['layer'] = t.peek(AO + 0x19E, 1)
    res['globals'] = t.globals_()
    res['calls'] = [t.call(a, *args) for a, *args in c.get('calls', [])]
    return res


def main():
    syx, mode = sys.argv[1:3]
    blocks = load_app(open(syx, 'rb').read())
    if mode == 'boot':
        import collections
        from unicorn import UC_HOOK_BLOCK
        t = Os(blocks)
        cnt = collections.Counter()
        t.uc.hook_add(UC_HOOK_BLOCK, lambda uc, a, s, d: cnt.__setitem__(a, cnt[a] + 1))
        try:
            pc = t.boot(count=int(sys.argv[3]) if len(sys.argv) > 3 else 400_000_000)
            print('stopped at', hex(pc))
        except UcError as e:
            print('error', e, 'pc', hex(t.reg(UC_ARM_REG_PC)), 'lr', hex(t.reg(UC_ARM_REG_LR)))
        for a, n in cnt.most_common(10):
            print(hex(a), n)
        print('flash writes', [(hex(a), n) for a, n in t.flash_writes[:20]])
        print('cc map', list(t.uc.mem_read(0x2007B648, 99)))
        print('nrpn map', t.words(0x2007B580, 100))
        print('globals', t.words(0x2007AA84, 29))
        print('global nrpn', t.words(0x2007AA48, 30))
        print('edit A', t.words(0x2007B9C4, 99))
        return
    src, dst = sys.argv[3:5]
    items = json.load(open(src))
    out = []
    if mode == 'midi':
        out = [run_case(blocks, c) for c in items]
    elif mode == 'show':
        t = Os(blocks)
        t.boot()
        t.midi_setup({})
        out = show(t, items)
    json.dump(out, open(dst, 'w'))


if __name__ == '__main__':
    main()
