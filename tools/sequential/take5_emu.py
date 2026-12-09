"""Runs single functions of the Sequential Take 5 Main OS 2.1.0.2 (Take5_Main_v2.1.0.2.syx) in unicorn, to read what
the instrument shows and what it does with what it gets.

The update file is decoded by tools/sequential/take5_ldr.py: an Analog Devices loader stream for an ADSP-SC57x (an ARM
Cortex-A5 beside two SHARC+ cores); the ARM application is its second executable, Thumb-2 code loaded at 0x89402000
(DDR) with its .bss in DDR and in the L2 SRAM (0x20000000). It is loaded here as the boot ROM would leave it (the
blocks written, the fills applied); unicorn runs it as a Cortex-A9 (the same ARMv7-A Thumb-2 and VFP instruction set).

Memory: DDR 0x89000000-0x89800000 (the heap from 0x89000000), L2 0x20000000-0x20040000, the system peripherals
0x30000000-0x32000000 as plain memory (reads give what was last written), the program flash at 0x60000000 (16 MB,
erased) as the OS reads it memory-mapped. Replaced here (hardware only): the cache / MMU set-up, the SPI2 flash
driver (read 0x8941D60C and sector write 0x8941D900 act on the modelled flash), the USB controller set-up, the TWI
temperature read, and the MIDI drivers at their boundary (bytes in through 0x89408BBC, out through the UART and USB
writers 0x89407274 / 0x89407F14). A call returns to STOP (an address the code never reaches).

    texts   the value display routine 0x89412FE4 (parameter, value, text buffer) for every value of each parameter;
            what it reads of the edit buffer (0x8961270C, one 16-bit word a parameter) is set first from `program`
            in:  [{param, max, program: {p: v}}]     out: [[text for 0..max], ...]

    midi    each case on a freshly booted OS (the entry and main up to QF::run; MIDI started (0x8940AADC); the
            three ready reports dispatched, which load the globals and the current program; every global to its
            default, then `globals`): `flash` written first ([[address, bytes]]), `edit` (words) and `poke` after
            the set-up, then each step's messages in through the OS's own input on `port` (0 = MIDI DIN, 1 = USB)
            in:  [{name, port, globals: {g: v}, flash, edit, poke, steps: [[message, ...], ...], read: [[address,
                   count, "b"|"h"]], flashRead: [[address, count]], editAfter, texts: [[p, v]], gtexts: [[g, v]],
                   calls: [[function, args...]] (run after the steps; r0 returned)}]
            out: [{name, sent: [{din, usb} per step], sets: [[[parameter, value]] per step] (the parameter setter's
                   calls), gsets: [...] (the global setter's), sharc: [[[core, word]] per step] (the words written
                   into the mailboxes to the SHARC+ cores, 0x894030C0), read, flash, edit, globals (0-48), texts,
                   gtexts, calls, error}]

    seq     the step sequencer (run_seq): an 03 dump in, then the player 0x8941C598 tick by tick
            in:  [{frame: [the 03 message], ticks}]   out: [{events: [["on", tick, note, velocity] | ["rel" | "off",
                   tick, note]], error}]

    python -I tools/sequential/take5_emu.py <Take5_Main_v2.1.0.2.syx> texts|midi|seq <in.json> <out.json>
"""
import json
import os
import struct
import sys

from unicorn import Uc, UcError, UC_ARCH_ARM, UC_MODE_THUMB, UC_HOOK_CODE, UC_HOOK_INTR
from unicorn.arm_const import (UC_CPU_ARM_CORTEX_A9, UC_ARM_REG_PC, UC_ARM_REG_SP, UC_ARM_REG_LR, UC_ARM_REG_R0, UC_ARM_REG_R1,
                               UC_ARM_REG_R2, UC_ARM_REG_R3, UC_ARM_REG_R4, UC_ARM_REG_C1_C0_2, UC_ARM_REG_FPEXC)

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from take5_ldr import decode_syx, parse_ldr  # noqa: E402

DDR, DDR_SIZE = 0x89000000, 0x00800000  # the heap from 0x89000000, the application from 0x89402000
L2, L2_SIZE = 0x20000000, 0x00040000
SYS, SYS_SIZE = 0x30000000, 0x02000000
STACK = 0x897F0000
STOP = 0x897FFF00  # an address in DDR the code never reaches: a call returns here
EDIT = 0x8961270C  # the edit buffer: one 16-bit word a parameter (0x3BA words)
WORDS = 0x3BA
SHOW_VALUE = 0x89412FE4  # (parameter, value, char *out)
PARAM_SET = 0x8941BB8C  # (source, parameter, value): the clamp, the edit buffer, the SHARC cores, CC / NRPN out
GLOBAL_SHOW = 0x8940F654  # (global, char *out): the current value's text
GLOBALS = 0x89612368  # the global words (0-48; 0-26 in the globals dump)
GLOBAL_SET, GLOBAL_RESET = 0x8940ED84, 0x8940F040  # (source, global, value); every global to its default
MAILBOX_SEND = 0x894030C0  # (mailbox, core, word): a word into the ARM's queue to SHARC core 1 or 2 (L2 0x20004000)
# the MIDI input: the input step reads bytes through 0x89408BBC (port 0 = MIDI DIN, 1 = USB), applies running status
# and the channel filter, collects SysEx (0x89409EE8 / 0x89409604) and puts channel messages into a FreeRTOS message
# buffer (handle at 0x895F82CC); the MIDI task's loop (0x89408E44) takes them out, and with MIDI Control on passes them
# to the CC / NRPN parser 0x8940847C, which posts events to the UI state machine
MIDI_STEP, MIDI_READ, MSGBUF, MIDI_TASK_LOOP = 0x89408BEC, 0x89408BBC, 0x895F82CC, 0x89408E44
MIDI_START = 0x8940AADC  # the message buffer, the 1 ms timer running the input step, the MIDI task (created, not run)
UART_WRITE, USB_WRITE = 0x89407274, 0x89407F14  # (handle, length, data), (length, data): 0 = sent
# the QP active objects: the UI state machine and the graphics; get an event (0x89406238), dispatch it (vtable [1]),
# free it (0x894063D8), as their threads do (0x89405BDC); a queue holds events while its front event (me + 0x0C) is set
UI, GFX = 0x89604584, 0x89604470
AO_GET, AO_DISPATCH, QF_GC = 0x89406238, 0x89405DD8, 0x894063D8
FLASH, FLASH_SIZE = 0x60000000, 0x01000000
FLASH_INIT, FLASH_READ, FLASH_WRITE = 0x8941D264, 0x8941D60C, 0x8941D900  # SPI2 set-up; (address, buffer, length)


def load_app(syx):
    """The ARM application's blocks: [(address, bytes)] as the boot ROM writes them (fills expanded)."""
    u = decode_syx(syx)
    blocks, _ = parse_ldr(u)
    firsts = [i for i, b in enumerate(blocks) if not b.get('bad') and 'FIRST' in b['names']]
    out = []
    for b in blocks[firsts[1] + 1:firsts[2]]:
        if 'FILL' in b['names']:
            out.append((b['addr'], struct.pack('<I', b['arg']) * (b['count'] // 4) + bytes(b['count'] % 4)))
        elif b['data'] is not None:
            out.append((b['addr'], u[b['data']:b['data'] + b['count']]))
    return out


class Os:
    def __init__(self, blocks):
        self.uc = uc = Uc(UC_ARCH_ARM, UC_MODE_THUMB)
        uc.ctl_set_cpu_model(UC_CPU_ARM_CORTEX_A9)
        uc.mem_map(DDR, DDR_SIZE)
        uc.mem_map(L2, L2_SIZE)
        uc.mem_map(SYS, SYS_SIZE)
        uc.mem_map(FLASH, FLASH_SIZE)  # the program flash, read memory-mapped through SPI2
        uc.mem_write(FLASH, bytes([0xFF]) * FLASH_SIZE)
        for a, data in blocks:
            uc.mem_write(a, data)
        # the VFP on (CPACR cp10 / cp11 full access, FPEXC.EN)
        uc.reg_write(UC_ARM_REG_C1_C0_2, uc.reg_read(UC_ARM_REG_C1_C0_2) | (0xF << 20))
        uc.reg_write(UC_ARM_REG_FPEXC, 0x40000000)
        self.stubs = {}
        self.flash_writes = []

    def stub(self, addr, fn=None, ret=0):
        """Answer the function at addr here: fn() runs, r0 = its result (or ret), back to lr."""
        def hook(uc, a, size, _):
            r = fn() if fn else ret
            uc.reg_write(UC_ARM_REG_R0, (r if r is not None else ret) & 0xFFFFFFFF)
            uc.reg_write(UC_ARM_REG_PC, uc.reg_read(UC_ARM_REG_LR))
        self.uc.hook_add(UC_HOOK_CODE, hook, begin=addr, end=addr)

    def reg(self, r):
        return self.uc.reg_read(r)

    def call(self, fn, *args, count=20_000_000):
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

    def poke(self, a, v, n=2):
        self.uc.mem_write(a, (int(v) & ((1 << (8 * n)) - 1)).to_bytes(n, 'little'))

    def peek(self, a, n=2):
        return int.from_bytes(self.uc.mem_read(a, n), 'little')

    def boot(self, count=200_000_000):
        """The entry (0x89402001: modes, stacks, .bss cleared, the C runtime) and main 0x8940A6CC up to its call of
        QF::run 0x89405C1C (0x8940AABE): every module initialised, the active objects started (their initial
        transitions run, their FreeRTOS tasks created but never scheduled). The cache / MMU setup is skipped."""
        uc = self.uc
        self.stub(0x89402180)            # VBAR, the vector table hooks, IRQs on (ARM code)
        self.stub(0x89421EA8, ret=0)     # adi_mmu_Init: page tables, MMU on
        self.stub(0x89421CD0, ret=0)     # the L1 / L2 cache set-up (the L2 cache controller at 0x10000000)
        self.stub(FLASH_INIT, ret=0)
        self.stub(0x89407E38)            # the USB device controller set-up (polls the controller)
        self.stub(0x8940C848, ret=0)     # the TWI temperature sensor read (polls the TWI)
        self.stub(FLASH_READ, self._flash_read)
        self.stub(FLASH_WRITE, self._flash_write)
        self.intr = []
        uc.hook_add(UC_HOOK_INTR, lambda uc_, n, _: self.intr.append((n, uc_.reg_read(UC_ARM_REG_PC))))
        uc.emu_start(0x89402001, 0x8940AABE, count=count)
        return uc.reg_read(UC_ARM_REG_PC)

    def _flash_read(self):
        # 0x8941D60C: a memory-mapped read of the flash (0x60000000 | address) under the flash mutex
        a, dst, n = self.reg(UC_ARM_REG_R0), self.reg(UC_ARM_REG_R1), self.reg(UC_ARM_REG_R2)
        if a > 0xFFFFFF or n > FLASH_SIZE - a:
            return 3
        self.uc.mem_write(dst, bytes(self.uc.mem_read(FLASH + a, n)))
        return 0

    def _flash_write(self):
        # 0x8941D900: 4 KB sectors erased and programmed (0x8941D73C), each read back and compared
        a, src, n = self.reg(UC_ARM_REG_R0), self.reg(UC_ARM_REG_R1), self.reg(UC_ARM_REG_R2)
        n = (n + 0xFFF) & ~0xFFF
        if a > 0xFFFFFF or a & 0xFFF or n > FLASH_SIZE - a:
            return 4
        self.uc.mem_write(FLASH + a, bytes(self.uc.mem_read(src, n)))
        self.flash_writes.append((a, n))
        return 0

    # ------------------------------------------------------------------ MIDI through the OS's own input
    def midi_setup(self, globals_=None):
        """After boot: every global to its default (0x8940F040), then the given ones (the OS's own setter), the byte
        feeder at the driver boundary and the output writers hooked."""
        self.rx = {0: [], 1: []}
        self.sent = []
        self.call(MIDI_START)
        # the three "ready" reports (signal 20, index 0-2) the top state 0x89413C08 waits for: then it loads the
        # globals and the current program from the flash (0x89413A20) and lets MIDI and panel events through
        # (UI + 0x184 = 1)
        for i in range(3):
            self.dispatch(20, struct.pack('<H', i))
        self.drain()
        self.call(GLOBAL_RESET)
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
        return self.peek(h, 4) == self.peek(h + 4, 4)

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
            # the MIDI task's loop body from its receive to its jump back (r4 = &handle, r3 = wait forever)
            uc.reg_write(UC_ARM_REG_SP, STACK - 0x40)
            uc.reg_write(UC_ARM_REG_R4, MSGBUF)
            uc.reg_write(UC_ARM_REG_R3, 0xFFFFFFFF)
            uc.emu_start(0x89408E48 | 1, MIDI_TASK_LOOP, count=20_000_000)
        self.drain()

    def midi_out(self):
        """What the OS sent since the last call: {'din': [bytes], 'usb': [bytes]}."""
        out = {'din': [], 'usb': []}
        for port, b in self.sent:
            out[port].extend(b)
        self.sent = []
        return out

    def show_global(self, g, v):
        self.poke(GLOBALS + 2 * g, v)
        buf = STACK + 0x100
        self.uc.mem_write(buf, b'\0' * 64)
        self.call(GLOBAL_SHOW, g, buf)
        return self.cstr(buf)

    def text(self, p, v):
        buf = STACK + 0x100
        self.uc.mem_write(buf, b'\0' * 64)
        self.call(SHOW_VALUE, p, v, buf)
        return self.cstr(buf)


def run_case(blocks, c):
    """One `midi` case on a freshly booted OS."""
    t = Os(blocks)
    t.boot()
    for a, data in c.get('flash', []):
        t.uc.mem_write(FLASH + a, bytes(data))
    t.midi_setup(c.get('globals', {}))
    if c.get('edit') is not None:
        t.set_words(EDIT, list(c['edit']) + [0] * (WORDS - len(c['edit'])))
    for a, v, n in c.get('poke', []):
        t.poke(a, v, n)
    sets, gsets, sharc = [], [], []
    t.uc.hook_add(UC_HOOK_CODE, lambda uc, a, s, d: sets.append([uc.reg_read(UC_ARM_REG_R1), uc.reg_read(UC_ARM_REG_R2)]),
                  begin=PARAM_SET, end=PARAM_SET)
    t.uc.hook_add(UC_HOOK_CODE, lambda uc, a, s, d: sharc.append([uc.reg_read(UC_ARM_REG_R1), uc.reg_read(UC_ARM_REG_R2)]),
                  begin=MAILBOX_SEND, end=MAILBOX_SEND)
    t.uc.hook_add(UC_HOOK_CODE, lambda uc, a, s, d: gsets.append([uc.reg_read(UC_ARM_REG_R1), uc.reg_read(UC_ARM_REG_R2)]),
                  begin=GLOBAL_SET, end=GLOBAL_SET)
    t.midi_in([0xFE], c.get('port', 0))  # active sensing first: the first message after the set-up
    t.midi_out()
    res = {'name': c.get('name'), 'sent': [], 'sets': [], 'gsets': [], 'sharc': [], 'error': None}
    try:
        for step in c['steps']:
            sets.clear()
            gsets.clear()
            sharc.clear()
            for m in step:
                t.midi_in(m, c.get('port', 0))
            res['sent'].append(t.midi_out())
            res['sets'].append(sets[:])
            res['gsets'].append(gsets[:])
            res['sharc'].append(sharc[:])
    except UcError as e:
        res['error'] = f'{e} at {t.reg(UC_ARM_REG_PC):x}'
    res['read'] = [list(t.uc.mem_read(a, n)) if k == 'b' else t.words(a, n) for a, n, k in c.get('read', [])]
    res['flash'] = [list(t.uc.mem_read(FLASH + a, n)) for a, n in c.get('flashRead', [])]
    res['edit'] = t.words(EDIT, WORDS) if c.get('editAfter') else None
    res['globals'] = [t.global_(g) for g in range(49)]
    res['texts'] = [t.text(p, v) for p, v in c.get('texts', [])]
    res['gtexts'] = [t.show_global(g, v) for g, v in c.get('gtexts', [])]
    res['calls'] = [t.call(a, *args) for a, *args in c.get('calls', [])]
    return res


SEQ_START, SEQ_TICK, NOTE_ON, NOTE_OFF, RELEASE = 0x8941C384, 0x8941C598, 0x8941DEC8, 0x8941DF80, 0x8941C104
SEQ_COUNTER = 0x896178B0  # the clock tick counter (96 a quarter note, wraps at 6144)


def run_seq(blocks, c):
    """The step sequencer: the program in through an 03 dump, playing on (UI + 0xAA = 1), the start 0x8941C384, then
    the player 0x8941C598 once a clock tick, `ticks` times. The note-ons (0x8941DEC8) and releases (0x8941C104,
    0x8941DF80) it makes are collected, not played."""
    t = Os(blocks)
    t.boot()
    t.midi_setup({})
    t.midi_in([0xFE], 1)
    t.midi_in(c['frame'], 1)
    ev, tick = [], [0]
    t.stub(NOTE_ON, lambda: ev.append(['on', tick[0], t.reg(UC_ARM_REG_R1) & 0xFFFF, t.reg(UC_ARM_REG_R2) & 0xFFFF]))
    t.stub(NOTE_OFF, lambda: ev.append(['off', tick[0], t.reg(UC_ARM_REG_R1) & 0xFFFF]))
    t.stub(RELEASE, lambda: ev.append(['rel', tick[0], t.reg(UC_ARM_REG_R1) & 0xFFFF]))
    t.poke(UI + 0xAA, 1, 2)
    try:
        t.call(SEQ_START)
        for i in range(c['ticks']):
            tick[0] = i
            t.call(SEQ_TICK)
    except UcError as e:
        return {'error': f'{e} at {t.reg(UC_ARM_REG_PC):x}', 'events': ev}
    return {'error': None, 'events': ev}


def main():
    syx, mode, src, dst = sys.argv[1:5]
    blocks = load_app(open(syx, 'rb').read())
    items = json.load(open(src))
    out = []
    if mode == 'texts':
        t = Os(blocks)
        for it in items:
            for p, v in (it.get('program') or {}).items():
                t.poke(EDIT + 2 * int(p), v)
            texts = []
            for v in range(it['max'] + 1):
                try:
                    texts.append(t.text(it['param'], v))
                except UcError as e:
                    texts.append(f'!{e} @{t.reg(UC_ARM_REG_PC):x}')
                    break
            out.append(texts)
    elif mode == 'midi':
        out = [run_case(blocks, c) for c in items]
    elif mode == 'seq':
        out = [run_seq(blocks, c) for c in items]
    json.dump(out, open(dst, 'w'))


if __name__ == '__main__':
    main()
