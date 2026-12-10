"""Runs the Sequential Pro 3 Main OS 1.2.1.0 (Pro3_Main_1.2.1.0.syx) in unicorn, to read what the instrument shows and
what it does with what it gets.

The update file is decoded by tools/sequential/pro3_ldr.py: an Analog Devices loader stream for an ADSP-SC57x; the ARM
application is its second executable, Thumb-2 code loaded at 0x88402000 (DDR) with its .bss in DDR. It is loaded here
as the boot ROM would leave it (the blocks written, the fills applied); unicorn runs it as a Cortex-A9 (the same
ARMv7-A Thumb-2 and VFP instruction set). The OS is the Take 5's design (FreeRTOS, QP active objects; the Pro 3's is
the older code base): tools/sequential/take5_emu.py.

Memory: DDR 0x88000000-0x89000000, L2 0x20000000-0x20100000, the system peripherals 0x30000000-0x32000000 as plain
memory, the SHARC windows, the program flash at 0x60000000 (16 MB, erased) as the OS reads it memory-mapped. Replaced
here (hardware only): the cache set-up, delays and busy loops, the display controller, the SPI flash set-up (reads
0x8842AC0C and writes 0x8842AEC0 act on the modelled flash), the USB controller, SPI transfers to the voice board, the
TWI temperature read, and the MIDI drivers at their boundary (bytes in through 0x88408680, out through the UART and USB
writers 0x88406EB8 / 0x88407AA0). A call returns to STOP (an address the code never reaches).

    texts   the value display routine 0x8841415C (parameter, value, text buffer) for every value of each parameter;
            what it reads of the edit buffer (0x886623C8, one 16-bit word a parameter) is set first from `program`
            in:  [{param, max, program: {p: v}, fn}]     out: [[text for 0..max], ...]
            (fn: another display routine of the same form, e.g. 0x884148DC, the sequencer track destination)
    gtexts  the global display 0x8840DEA8 (global, buffer) for every value: in [{g, max}]  out: [[text], ...]
    midi    each case on a freshly booted OS (the entry and main up to the scheduler start; MIDI started (0x88426B74);
            the two ready reports dispatched (signal 20), which load the globals and the current program; every
            global to its default (0x8840D6D0), then `globals`): `flash` written first ([[address, bytes]]), `edit`
            (words) and `poke` after the set-up, then each step's messages in through the OS's own input on `port`
            (0 = MIDI DIN, 1 = USB)
            in:  [{name, port, globals: {g: v}, bootFlash: [[address, bytes]] (written before the boot: what the OS
                   reads at start-up), flash, flashFiles: [[address, file]], edit, poke, steps: [[message, ...], ...],
                   read: [[address, count, "b"|"h"]], flashRead: [[address, count]], editAfter, texts: [[p, v]],
                   gtexts: [[g, v]], calls: [[function, args...]] (run after the steps; r0 returned)}]
                   A step's element is a MIDI message, {"call": [function, args...]} (an OS function run there), or
                   {"wait": true}: time passes on a "Received N sysex messages." screen (see wait_received)
            out: [{name, sent: [{din, usb} per step], sets: [[[parameter, value]] per step] (the parameter setter's
                   calls), gsets: [...] (the global setter's), read, flash, edit, globals (0-52), texts, gtexts,
                   calls, error, mailbox (with `mailbox: true`: the words sent to the SHARC+ per step, 0x88426760)}]
    seq     the step sequencer (run_seq): an 03 dump in, the play button's start, then the player 0x884292F4 tick by
            tick; what it schedules for each step (0x88427814 notes, 0x884278CC values) and, with `watch`, the edit
            buffer words it reads
            in:  [{frame, ticks, watch}]     out: [{events: [['note'|'value', tick, args...]], reads, error}]
    steps   the sequencer's step screen 0x88410748 (run_steps): an 03 dump in, then for each [track, step position,
            page] the screen drawn; the text of its lines 0-7 (0x88415484) and the texts drawn (0x8840DBE8)
            in:  [{frame, show: [[track, position, page], ...]}]     out: [[{lines, drawn, error}, ...], ...]

    python -I tools/sequential/pro3_emu.py <Pro3_Main_1.2.1.0.syx> texts|gtexts|midi|seq|steps <in.json> <out.json>
    python -I tools/sequential/pro3_emu.py <Pro3_Main_1.2.1.0.syx> boot [count] [hex address to dump ...]
"""
import json
import os
import re
import struct
import sys

from unicorn import Uc, UcError, UC_ARCH_ARM, UC_MODE_THUMB, UC_HOOK_CODE, UC_HOOK_INTR, UC_HOOK_MEM_READ
from unicorn.arm_const import (UC_CPU_ARM_CORTEX_A9, UC_ARM_REG_PC, UC_ARM_REG_SP, UC_ARM_REG_LR, UC_ARM_REG_R0, UC_ARM_REG_R1,
                               UC_ARM_REG_R2, UC_ARM_REG_R3, UC_ARM_REG_R4, UC_ARM_REG_R5, UC_ARM_REG_R6, UC_ARM_REG_R7,
                               UC_ARM_REG_C1_C0_2, UC_ARM_REG_FPEXC)

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from take5_ldr import parse_ldr  # noqa: E402
from pro3_ldr import decode_syx  # noqa: E402

REGS = [UC_ARM_REG_R0, UC_ARM_REG_R1, UC_ARM_REG_R2, UC_ARM_REG_R3, UC_ARM_REG_R4, UC_ARM_REG_R5, UC_ARM_REG_R6, UC_ARM_REG_R7]
DDR, DDR_SIZE = 0x88000000, 0x01000000
L2, L2_SIZE = 0x20000000, 0x00100000
SYS, SYS_SIZE = 0x30000000, 0x02000000
SHL1, SHL1_SIZE = 0x28000000, 0x01000000
SHDDR, SHDDR_SIZE = 0x80000000, 0x01000000
STACK = 0x88FF0000
STOP = 0x88FFFF00
FLASH, FLASH_SIZE = 0x60000000, 0x01000000
CODE_LO, CODE_HI = 0x88402000, 0x88438E68
ENTRY = 0x88402001
MAIN_BEFORE_RUN = 0x88426AE8  # main's call of 0x884054C4 (the scheduler start)
FLASH_READ, FLASH_WRITE = 0x8842AC0C, 0x8842AEC0  # (address, buffer, length)
# hardware only, answered here: (address, r0)
BOOT_STUBS = [
    (0x8842FE20, 0),  # the L1 / L2 cache set-up (the PL310 L2 cache controller at 0x10000000)
    (0x8840ACE8, 0), (0x8840AD28, 0), (0x8840AD74, 0), (0x8840AD86, 0),  # delays (a timer tick count, busy loops)
    (0x8842B1EC, 0), (0x8842B0F4, 0),  # the display controller's set-up (bit-banged, polls its status)
    (0x8842A8C0, 0),  # the SPI flash set-up (pins, SPI2, the flash's status register polled); reads / writes modelled
    (0x8842C988, 0), (0x8842C9B4, 0),  # the USB device controller open and start (the MUSBMHDRC at 0x310C0000, polled)
    (0x8840A0DC, 0),  # the TWI temperature sensor read (polls the TWI)
]
# a wavetable (0-63) copied from the flash (0x800000 + n * 0x18000) to the SHARC+ in 24 blocks of 4 KB, each waiting for
# the SHARC+'s acknowledgement (which never comes here): answered at once, the calls recorded (Os.wavetables)
WAVETABLE_TO_SHARC = 0x8840D1FC
SPI_DMA, SPI_DONE = 0x8842A4BC, 0x886551E2  # the SPI DMA start; the completion flag its interrupt callback sets

EDIT = 0x886623C8  # the edit buffer: one 16-bit word a parameter (0xFFD words); the morph target's 0x1FFA bytes on
WORDS = 0xFFD
SHOW_VALUE = 0x8841415C  # (parameter, value, char *out)
PARAM_SET = 0x884260F4  # (source, parameter, value): the clamp, the edit buffer, the voices, CC / NRPN out
GLOBALS = 0x88661F5C  # the global words (0-52; all of them in the globals dump)
GLOBAL_SET, GLOBAL_INIT, GLOBAL_SHOW = 0x8840D3EC, 0x8840D6D0, 0x8840DEA8  # (source, g, v); every global to its default; (g, out)
# the MIDI input: the input step reads bytes through 0x88408680 (port 0 = MIDI DIN, 1 = USB), applies running status
# and the channel filter, collects SysEx into a 32 KB ring and parses it (0x88409168), and puts channel messages into a
# FreeRTOS message buffer (handle at 0x88648304); the MIDI task's loop (0x884088B8) takes them out and passes them to
# the CC / NRPN parser 0x88408060, which posts events to the UI state machine
MIDI_STEP, MIDI_READ, MSGBUF = 0x884086A8, 0x88408680, 0x88648304
MIDI_TASK_RECV, MIDI_TASK_LOOP = 0x884088C6, 0x884088BE
MIDI_FLAG = 0x88657C98  # the MIDI task waits while this byte is set
MIDI_START = 0x88426B74  # the message buffer, the 1 ms timer running the input step, the MIDI task (created, not run)
UART_WRITE, USB_WRITE = 0x88406EB8, 0x88407AA0  # (handle, length, data), (length, data): 0 = sent
# the QP active objects: the UI state machine and the graphics; get an event (0x88405990), dispatch it (vtable [1]),
# free it (0x88405AD8), as their threads do (0x88405490); a queue holds events while its front event (me + 0x0C) is set
UI, GFX = 0x88649614, 0x886494E0
AO_GET, AO_DISPATCH, QF_GC = 0x88405990, 0x88405638, 0x88405AD8
# the SysEx input's event to the UI (type, command, ...: 0 idle, 1 a request, 6 done) and the "Received N sysex messages."
# screen's countdown (Os.wait_received)
SYSEX_EVENT, RECEIVED_COUNT = 0x884243D4, 0x886498AC


def load_app(syx):
    """The ARM application's blocks: [(address, bytes)] as the boot ROM writes them (fills expanded)."""
    u = decode_syx(syx)
    blocks, _ = parse_ldr(u)
    firsts = [i for i, b in enumerate(blocks) if not b.get('bad') and 'FIRST' in b['names']]
    out = []
    for b in blocks[firsts[1] + 1:firsts[2]]:
        if 'FILL' in b['names']:
            out.append((b['addr'], (struct.pack('<I', b['arg']) * (b['count'] // 4 + 1))[:b['count']]))
        elif b['data'] is not None:
            out.append((b['addr'], u[b['data']:b['data'] + b['count']]))
    return out


class Os:
    def __init__(self, blocks):
        self.uc = uc = Uc(UC_ARCH_ARM, UC_MODE_THUMB)
        uc.ctl_set_cpu_model(UC_CPU_ARM_CORTEX_A9)
        for base, size in ((DDR, DDR_SIZE), (L2, L2_SIZE), (SYS, SYS_SIZE), (SHL1, SHL1_SIZE), (SHDDR, SHDDR_SIZE), (FLASH, FLASH_SIZE)):
            uc.mem_map(base, size)
        uc.mem_write(FLASH, bytes([0xFF]) * FLASH_SIZE)
        for a, data in blocks:
            uc.mem_write(a, data)
        # the VFP on (CPACR cp10 / cp11 full access, FPEXC.EN)
        uc.reg_write(UC_ARM_REG_C1_C0_2, uc.reg_read(UC_ARM_REG_C1_C0_2) | (0xF << 20))
        uc.reg_write(UC_ARM_REG_FPEXC, 0x40000000)
        self.flash_writes = []
        self.sent = []

    def stub(self, addr, fn=None, ret=0):
        """Answer the function at addr here: fn() runs, r0 = its result (or ret), back to lr."""
        def hook(uc, a, size, _):
            r = fn() if fn else ret
            uc.reg_write(UC_ARM_REG_R0, (r if r is not None else ret) & 0xFFFFFFFF)
            uc.reg_write(UC_ARM_REG_PC, uc.reg_read(UC_ARM_REG_LR))
        self.uc.hook_add(UC_HOOK_CODE, hook, begin=addr, end=addr)

    def reg(self, r):
        return self.uc.reg_read(r)

    def call(self, fn, *args, count=40_000_000):
        uc = self.uc
        uc.reg_write(UC_ARM_REG_SP, STACK)
        for r, v in zip((UC_ARM_REG_R0, UC_ARM_REG_R1, UC_ARM_REG_R2, UC_ARM_REG_R3), args):
            uc.reg_write(r, v & 0xFFFFFFFF)
        uc.reg_write(UC_ARM_REG_LR, STOP | 1)
        uc.emu_start(fn | 1, STOP, count=count)
        return uc.reg_read(UC_ARM_REG_R0)

    def cstr(self, a, n=64):
        b = bytes(self.uc.mem_read(a, n))
        return b.split(b'\0')[0].decode('latin1')

    def words(self, a, n):
        return list(struct.unpack(f'<{n}H', bytes(self.uc.mem_read(a, 2 * n))))

    def set_words(self, a, ws):
        self.uc.mem_write(a, struct.pack(f'<{len(ws)}H', *[int(w) & 0xFFFF for w in ws]))

    def peek(self, a, n=2):
        return int.from_bytes(self.uc.mem_read(a, n), 'little')

    def poke(self, a, v, n=2):
        self.uc.mem_write(a, (int(v) & ((1 << (8 * n)) - 1)).to_bytes(n, 'little'))

    def _flash_read(self):
        a, dst, n = self.reg(UC_ARM_REG_R0), self.reg(UC_ARM_REG_R1), self.reg(UC_ARM_REG_R2)
        if a > 0xFFFFFF or n > FLASH_SIZE - a:
            return 3
        self.uc.mem_write(dst, bytes(self.uc.mem_read(FLASH + a, n)))
        return 0

    def _flash_write(self):
        a, src, n = self.reg(UC_ARM_REG_R0), self.reg(UC_ARM_REG_R1), self.reg(UC_ARM_REG_R2)
        if a > 0xFFFFFF or n > FLASH_SIZE - a:
            return 4
        self.uc.mem_write(FLASH + a, bytes(self.uc.mem_read(src, n)))
        self.flash_writes.append((a, n))
        return 0

    def skip_busy_loops(self):
        """Delay loops 'nop; subs rN,#1; bne nop': the counter set to 1 when the loop starts."""
        img = bytes(self.uc.mem_read(CODE_LO, CODE_HI - CODE_LO))
        for m in re.finditer(rb'\x00\xbf\x01([\x38-\x3f])[\xfb-\xfc]\xd1', img):
            a = CODE_LO + m.start()
            reg = REGS[m.group(1)[0] & 7]
            self.uc.hook_add(UC_HOOK_CODE, lambda uc, addr, size, _, r=reg: uc.reg_write(r, 1), begin=a, end=a)

    def boot(self, count=400_000_000):
        """The entry (0x88402001: modes, .bss cleared, the C runtime) and main 0x88426788 up to its call of the
        scheduler start 0x884054C4: every module initialised, the active objects started (their initial transitions
        run, their FreeRTOS tasks created but never scheduled)."""
        uc = self.uc
        for a, r in BOOT_STUBS:
            self.stub(a, ret=r)
        self.skip_busy_loops()
        self.stub(SPI_DMA, lambda: self.poke(SPI_DONE, 1, 1))
        self.wavetables = []
        self.stub(WAVETABLE_TO_SHARC, lambda: self.wavetables.append(self.reg(UC_ARM_REG_R0)))
        self.stub(FLASH_READ, self._flash_read)
        self.stub(FLASH_WRITE, self._flash_write)
        self.intr = []
        uc.hook_add(UC_HOOK_INTR, lambda uc_, n, _: self.intr.append((n, uc_.reg_read(UC_ARM_REG_PC))))
        uc.reg_write(UC_ARM_REG_SP, STACK)
        uc.emu_start(ENTRY, MAIN_BEFORE_RUN, count=count)
        return uc.reg_read(UC_ARM_REG_PC)

    # ------------------------------------------------------------------ MIDI through the OS's own input
    def midi_setup(self, globals_=None):
        """After boot: MIDI started, the two ready reports dispatched, every global to its default (0x8840D6D0), then
        the given ones (the OS's own setter), the byte feeder at the driver boundary and the output writers hooked."""
        self.rx = {0: [], 1: []}
        self.sent = []
        self.call(MIDI_START)
        for i in range(2):
            self.dispatch(20, struct.pack('<H', i))
        self.drain()
        self.call(GLOBAL_INIT)
        for g, v in (globals_ or {}).items():
            self.call(GLOBAL_SET, 1, int(g), v)
        self.midi_out()

        def read_byte():
            port, dst = self.reg(UC_ARM_REG_R0), self.reg(UC_ARM_REG_R1)
            q = self.rx.get(port)
            if not q:
                return 0
            self.poke(dst, q.pop(0), 1)
            return 1

        def write(port):
            def fn():
                if port == 'din':
                    n, src = self.reg(UC_ARM_REG_R1), self.reg(UC_ARM_REG_R2)
                else:
                    n, src = self.reg(UC_ARM_REG_R0), self.reg(UC_ARM_REG_R1)
                self.sent.append((port, list(self.uc.mem_read(src, n))))
                return 0
            return fn
        self.stub(MIDI_READ, read_byte)
        self.stub(UART_WRITE, write('din'))
        self.stub(USB_WRITE, write('usb'))

    def dispatch(self, sig, payload=b''):
        """A static event (pool 0: never freed) straight into the UI state machine."""
        ev = STACK + 0x800
        self.uc.mem_write(ev, struct.pack('<HBB', sig, 0, 0) + payload)
        return self.call(AO_DISPATCH, UI, ev)

    def global_(self, g):
        return self.peek(GLOBALS + 2 * g)

    def _msgbuf_empty(self):
        h = self.peek(MSGBUF, 4)
        return h == 0 or self.peek(h, 4) == self.peek(h + 4, 4)

    def drain(self):
        for _ in range(64):
            busy = False
            for ao in (UI, GFX):
                while self.peek(ao + 0x0C, 4):
                    busy = True
                    e = self.call(AO_GET, ao)
                    if ao == UI:
                        self.call(AO_DISPATCH, ao, e)
                    self.call(QF_GC, e)
            if not busy:
                return

    def midi_in(self, msg, port=0):
        """One message's bytes in on a port; the input step runs until they are read, the MIDI task takes out what
        it queued, the UI state machine handles what was posted."""
        self.rx[port].extend(int(b) & 0xFF for b in msg)
        for _ in range(len(msg) + 4):
            self.call(MIDI_STEP)
            if not self.rx[port]:
                break
        self.call(MIDI_STEP)
        uc = self.uc
        for _ in range(64):
            if self._msgbuf_empty():
                break
            # the MIDI task's loop body from its receive to its jump back (r4 = 0, r5 = the wait flag, r6 = sp + 4)
            uc.reg_write(UC_ARM_REG_SP, STACK - 0x40)
            uc.reg_write(UC_ARM_REG_R4, 0)
            uc.reg_write(UC_ARM_REG_R5, MIDI_FLAG)
            uc.reg_write(UC_ARM_REG_R6, STACK - 0x40 + 4)
            uc.emu_start(MIDI_TASK_RECV | 1, MIDI_TASK_LOOP, count=40_000_000)
        self.drain()

    def midi_out(self):
        """What the OS sent since the last call: {'din': [bytes], 'usb': [bytes]}."""
        out = {'din': [], 'usb': []}
        for port, b in self.sent:
            out[port].extend(b)
        self.sent = []
        return out

    def wait_received(self):
        """Time passing after a 5C (play lists) or an MTS dump: the UI's main state 0x8841BF58 shows "Received %d sysex
        messages." (state 0x8841804C, screen 0x33) and arms a countdown (0x8842507C: 84 into 0x886498AC); the Panel
        Timer (xTimerCreate at 0x884269C8: every 6 ticks, callback 0x88424CC8) counts it down and at 0 posts the SysEx
        idle event (0x884243D4 with type 0), which takes the UI back to the main state. Until then that state takes
        requests (5D, 05, 06, 0E) without answering them. Here the countdown is run out at once."""
        if self.peek(RECEIVED_COUNT, 4):
            self.poke(RECEIVED_COUNT, 0, 4)
            self.call(SYSEX_EVENT, 0, 0, 0, 0)
            self.drain()

    def show_global(self, g, v):
        self.poke(GLOBALS + 2 * g, v)
        buf = STACK + 0x100
        self.uc.mem_write(buf, b'\0' * 64)
        self.call(GLOBAL_SHOW, g, buf)
        return self.cstr(buf)

    def text(self, p, v, fn=SHOW_VALUE):
        buf = STACK + 0x100
        self.uc.mem_write(buf, b'\0' * 64)
        self.call(fn, p, v, buf)
        return self.cstr(buf)


def run_case(blocks, c):
    """One `midi` case on a freshly booted OS."""
    t = Os(blocks)
    for a, data in c.get('bootFlash', []):
        t.uc.mem_write(FLASH + a, bytes(data))
    t.boot()
    for a, data in c.get('flash', []):
        t.uc.mem_write(FLASH + a, bytes(data))
    for a, path in c.get('flashFiles', []):  # [[address, file]]: a flash image written before the boot's MIDI set-up
        t.uc.mem_write(FLASH + a, open(path, 'rb').read())
    t.midi_setup(c.get('globals', {}))
    if c.get('edit') is not None:
        t.set_words(EDIT, list(c['edit']) + [0] * (WORDS - len(c['edit'])))
    for a, v, n in c.get('poke', []):
        t.poke(a, v, n)
    sets, gsets = [], []
    t.uc.hook_add(UC_HOOK_CODE, lambda uc, a, s, d: sets.append([uc.reg_read(UC_ARM_REG_R1), uc.reg_read(UC_ARM_REG_R2)]),
                  begin=PARAM_SET, end=PARAM_SET)
    t.uc.hook_add(UC_HOOK_CODE, lambda uc, a, s, d: gsets.append([uc.reg_read(UC_ARM_REG_R1), uc.reg_read(UC_ARM_REG_R2)]),
                  begin=GLOBAL_SET, end=GLOBAL_SET)
    mail = []
    if c.get('mailbox'):  # the words the OS sends the SHARC+ voice program (0x88426760: parameter << 16 | value, ...)
        t.uc.hook_add(UC_HOOK_CODE, lambda uc, a, s, d: mail.append(uc.reg_read(UC_ARM_REG_R0)), begin=MAILBOX, end=MAILBOX)
    t.midi_in([0xFE], c.get('port', 0))  # active sensing first: the first message after the set-up
    t.midi_out()
    res = {'name': c.get('name'), 'sent': [], 'sets': [], 'gsets': [], 'error': None}
    try:
        for step in c['steps']:
            sets.clear()
            gsets.clear()
            for m in step:
                if isinstance(m, dict) and m.get('wait'):
                    t.wait_received()
                elif isinstance(m, dict):
                    t.call(m['call'][0], *m['call'][1:])
                    t.drain()
                else:
                    t.midi_in(m, c.get('port', 0))
            res['sent'].append(t.midi_out())
            res['sets'].append(sets[:])
            res['gsets'].append(gsets[:])
            if c.get('mailbox'):
                res.setdefault('mailbox', []).append(mail[:])
                mail.clear()
    except UcError as e:
        res['error'] = f'{e} at {t.reg(UC_ARM_REG_PC):x}'
    res['read'] = [list(t.uc.mem_read(a, n)) if k == 'b' else t.words(a, n) for a, n, k in c.get('read', [])]
    res['flash'] = [list(t.uc.mem_read(FLASH + a, n)) for a, n in c.get('flashRead', [])]
    res['edit'] = t.words(EDIT, WORDS) if c.get('editAfter') else None
    res['globals'] = [t.global_(g) for g in range(53)]
    res['texts'] = [t.text(p, v) for p, v in c.get('texts', [])]
    res['gtexts'] = [t.show_global(g, v) for g, v in c.get('gtexts', [])]
    res['calls'] = [t.call(a, *args) for a, *args in c.get('calls', [])]
    res['wavetables'] = t.wavetables
    return res


MAILBOX = 0x88426760  # the ARM's send to the SHARC+ (through its mailbox object; 0x8842543C: parameter << 16 | value)
SEQ_START, SEQ_TICK = 0x88417AE0, 0x884292F4  # (UI, 0, 1, 1): the play button's start; the player, once a clock tick
NOTE_STEP, VALUE_STEP = 0x88427814, 0x884278CC  # what the player schedules for a step (note tracks / every track)
SEQ_TICKS = 0x88683E70  # the clock tick counter (24 a sixteenth: 96 a quarter note, wraps at 6144)


def run_seq(blocks, c):
    """The step sequencer: the program in through an 03 dump on USB, the start (0x88417AE0: UI, 0, 1, 1, as the play
    button), then the player 0x884292F4 once a clock tick, `ticks` times. What it schedules for each step is
    collected at the two schedulers' entries (they run on): 0x88427814 (track, note, next note, velocity, start, end,
    length: a note on a note track, once per ratchet) and 0x884278CC (track, value, next value, start, end, length:
    every track's value). `watch`: the edit buffer words read while it plays (the parameter numbers)."""
    t = Os(blocks)
    t.boot()
    t.midi_setup({})
    t.midi_in([0xFE], 1)
    t.midi_in(c['frame'], 1)
    ev, tick = [], [0]
    uc = t.uc

    def args(n):
        regs = [uc.reg_read(r) for r in (UC_ARM_REG_R0, UC_ARM_REG_R1, UC_ARM_REG_R2, UC_ARM_REG_R3)]
        sp = uc.reg_read(UC_ARM_REG_SP)
        return regs + list(struct.unpack(f'<{n - 4}I', bytes(uc.mem_read(sp, 4 * (n - 4)))))
    uc.hook_add(UC_HOOK_CODE, lambda u, a, s, d: ev.append(['note', tick[0]] + [x if x < 0x80000000 else x - 0x100000000 for x in args(7)]), begin=NOTE_STEP, end=NOTE_STEP)
    uc.hook_add(UC_HOOK_CODE, lambda u, a, s, d: ev.append(['value', tick[0]] + [x if x < 0x80000000 else x - 0x100000000 for x in args(6)]), begin=VALUE_STEP, end=VALUE_STEP)
    reads = set()
    if c.get('watch'):
        uc.hook_add(UC_HOOK_MEM_READ, lambda u, acc, a, size, v, d: reads.add((a - EDIT) // 2), begin=EDIT, end=EDIT + 2 * WORDS - 1)
        uc.ctl_flush_tb()  # code translated before the hook was added reads without it otherwise
    try:
        t.call(SEQ_START, UI, 0, 1, 1)
        for i in range(c['ticks']):
            tick[0] = i
            t.call(SEQ_TICK)
    except UcError as e:
        return {'error': f'{e} at {t.reg(UC_ARM_REG_PC):x}', 'events': ev}
    return {'error': None, 'events': ev, 'reads': sorted(reads)}


STEP_SCREEN = 0x88410748  # the sequencer's step screen (a state handler of the graphics object: me, event 0x12 draws it)
SCREEN_LINE = 0x88415484  # (line 0-7, alignment, text): a line of the soft-knob screen (centred, or the fallback text when wider than 63 px)
TEXT_AT = 0x8840DBE8  # (x, y, text): the text drawn, character by character (0x8840DBBC)


def run_steps(blocks, c):
    """The step screen 0x88410748 for each [track, step position, page]: the program in through an 03 dump on USB, the
    UI's track (UI + 0x80), step position (UI + 0x86) and page (UI + 0x82: 0 Velocity, 1 Duration, 2 Ratchet) set as the
    track select / step knob / soft buttons leave them, then the screen drawn (event 0x12 with a frame number after the
    graphics object's: GFX + 0xD4); the text of each line (0x88415484's) and the texts drawn (0x8840DBE8's)."""
    t = Os(blocks)
    t.boot()
    t.midi_setup({})
    t.midi_in([0xFE], 1)
    t.midi_in(c['frame'], 1)
    uc = t.uc
    lines, drawn = {}, []
    uc.hook_add(UC_HOOK_CODE, lambda u, a, s, d: lines.__setitem__(u.reg_read(UC_ARM_REG_R0), t.cstr(u.reg_read(UC_ARM_REG_R2))), begin=SCREEN_LINE, end=SCREEN_LINE)
    uc.hook_add(UC_HOOK_CODE, lambda u, a, s, d: drawn.append(t.cstr(u.reg_read(UC_ARM_REG_R2))), begin=TEXT_AT, end=TEXT_AT)
    out = []
    for track, pos, page in c['show']:
        t.poke(UI + 0x80, track)
        t.poke(UI + 0x86, pos)
        t.poke(UI + 0x82, page)
        lines.clear()
        drawn.clear()
        ev = STACK + 0x800
        uc.mem_write(ev, struct.pack('<HBBI', 0x12, 0, 0, (t.peek(GFX + 0xD4, 4) + 1) & 0xFFFFFFFF))
        try:
            t.call(STEP_SCREEN, GFX, ev)
            out.append({'lines': [lines.get(i) for i in range(8)], 'drawn': drawn[:]})
        except UcError as e:
            out.append({'error': f'{e} at {t.reg(UC_ARM_REG_PC):x}', 'lines': [lines.get(i) for i in range(8)]})
    return out


def main():
    syx, mode = sys.argv[1:3]
    blocks = load_app(open(syx, 'rb').read())
    if mode == 'boot':
        t = Os(blocks)
        try:
            pc = t.boot(count=int(sys.argv[3]) if len(sys.argv) > 3 else 400_000_000)
            print('stopped at', hex(pc))
        except UcError as e:
            print('error', e, hex(t.reg(UC_ARM_REG_PC)), 'lr', hex(t.reg(UC_ARM_REG_LR)))
        for a in sys.argv[4:]:
            a = int(a, 16)
            print(hex(a), ' '.join(f'{v:08x}' for v in struct.unpack('<16I', bytes(t.uc.mem_read(a, 64)))))
        return
    src, dst = sys.argv[3:5]
    items = json.load(open(src))
    out = []
    if mode == 'texts':
        t = Os(blocks)
        t.boot()
        for it in items:
            for p, v in (it.get('program') or {}).items():
                t.poke(EDIT + 2 * int(p), v)
            texts = []
            for v in range(it['max'] + 1):
                try:
                    texts.append(t.text(it['param'], v, it.get('fn', SHOW_VALUE)))
                except UcError as e:
                    texts.append(f'!{e} @{t.reg(UC_ARM_REG_PC):x}')
                    break
            out.append(texts)
    elif mode == 'gtexts':
        t = Os(blocks)
        t.boot()
        for it in items:
            texts = []
            for v in range(it['max'] + 1):
                try:
                    texts.append(t.show_global(it['g'], v))
                except UcError as e:
                    texts.append(f'!{e} @{t.reg(UC_ARM_REG_PC):x}')
                    break
            out.append(texts)
    elif mode == 'midi':
        out = [run_case(blocks, c) for c in items]
    elif mode == 'seq':
        out = [run_seq(blocks, c) for c in items]
    elif mode == 'steps':
        out = [run_steps(blocks, c) for c in items]
    json.dump(out, open(dst, 'w'))


if __name__ == '__main__':
    main()
