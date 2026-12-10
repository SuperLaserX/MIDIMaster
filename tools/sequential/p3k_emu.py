# The Sequential Circuits Prophet 3000's own OS (2.04A, from the system disk image: re/sequential/prophet3000/work/
# p3k_os204a.bin, loaded at 40000h as the boot ROM 1.0 loads it) run on Unicorn's 68000, with the hardware its MIDI,
# panel and sample side need, as the OS's code uses it (docs/devices/seq-prophet3000.md):
#   the boot ROM 1.0 at 0-3FFF (its exception vectors: the autovectors jump into the OS's JMP table at 40024-4003E);
#   CPU RAM 40000-7FFFF (the boot clears it and loads the OS at 40000h: done here, then the OS starts at 40000h);
#   the MIDI ACIA (6850 at 20200 / 20202, interrupt level 6, 3125 bytes a second both ways);
#   the remote panel's ACIA (6850 at 21E00 / 21E02, level 1) with a model of the panel: the OS's display messages
#   (8x ... FF and an XOR checksum) are answered FDh and drawn into an 8 x 40 text screen (8Bh hh ll text: text at
#   position hh ll = row * 40 + column), keys (80h-8Dh: the dial, the cursor switches, F1-F6) go to the OS;
#   the timer (level 3, every TICK_US; reading 21000h acknowledges it) and the level meters it reads (20400h with the
#   ADC flags at 20E01h bits 0-1);
#   the sample-memory / voice controller at 21400h: +0 command word, +2 a mode word, +4 the read address, +8 the write
#   address (long words, in sample words), +C the data port (each access steps its address); MEM_WORDS of sample RAM
#   (1M words = 2 MB, the standard unit; addresses above it are not there, as the OS's memory probe at 44E92 expects);
#   recording: the OS's record command (+0 = 7xxx with bit 3 of the low byte: see _ctl) fills the range from the
#   input model (a test tone) and raises level 5 with the "done" status bit as the hardware does;
#   the disk drive answered empty (no disk), the SMPTE latch quiet, the analog registers written only.
# Time: one instruction is taken as one microsecond, counted per translated block; the emulation stops only between
# blocks and interrupts are entered by small routines that push the real SR (Unicorn's M68K loses the condition codes
# when stopped mid-block or when SR is read: tools/sequential/s440_emu.py). Needs `pip install unicorn capstone`.
#
#   e = P3K(boot, os); e.boot(); e.send([...]); e.run_ms(50); e.take() -> bytes sent on MIDI OUT; e.screen() -> 8 lines
#   python -I tools/sequential/p3k_emu.py BOOT OS [--serve]   (--serve: JSON lines on stdin / stdout, below)
import copy
import json
import pickle
import struct
import sys
from array import array
import capstone
from unicorn import Uc, UC_ARCH_M68K, UC_MODE_BIG_ENDIAN, UC_HOOK_MEM_READ, UC_HOOK_MEM_WRITE, UC_HOOK_INTR, UC_HOOK_BLOCK
from unicorn.m68k_const import UC_M68K_REG_PC, UC_M68K_REG_SR, UC_M68K_REG_A7, UC_CPU_M68K_M68000

IO = 0x20000
RAM = 0x40000
US_PER_BYTE = 320          # MIDI: 10 bits at 31250 baud
PANEL_US = 320             # the panel link (its rate is not in the code: taken as MIDI's)
TICK_US = 1000             # the level-3 timer
ADC_POLLS = 3              # the input ADC: a new conversion (left, right in turn) every 3 polls of its flags
MEM_WORDS = 0x100000       # 1M words of sample RAM (2 MB)
TRAMP = 0x100000           # a page of the emulator's own (not on the 3000's bus): exception entry routines
SCRATCH = TRAMP + 0x1000


def test_tone(n, ch):
    """The input the emulator records: a 440 Hz-ish tone (at 44.1 kHz) on the left, a fifth above on the right,
    as 16-bit two's complement words."""
    import math
    f = 0.0627 if ch == 0 else 0.0940
    return int(round(12000 * math.sin(n * f))) & 0xFFFF


class Panel:
    """The remote control panel as the OS talks to it (51D5C-51F90): it collects a message up to FF, takes the next
    byte as the XOR checksum of the message's bytes before FF, answers FD (or FE when the checksum is wrong) and acts
    on the message; keys are single bytes 80h-8Dh."""
    def __init__(self):
        self.text = [bytearray(b' ' * 40) for _ in range(8)]
        self.large = ''
        self.msg = []
        self.want_ck = False
        self.out = []              # bytes the panel will send (answers, keys)
        self.log = []              # every message (for the check)
        self.bad = 0

    def byte(self, b):
        if self.want_ck:
            x = 0
            for c in self.msg:
                x ^= c
            ok = (x & 0xFF) == b
            if not ok:
                self.bad += 1
            self.out.append(0xFD if ok else 0xFE)
            if ok:
                self.act(self.msg)
            self.msg = []
            self.want_ck = False
            return
        if b == 0xFF and self.msg:
            self.want_ck = True
            return
        self.msg.append(b)

    def act(self, m):
        self.log.append(bytes(m))
        if len(self.log) > 400:
            del self.log[:200]
        if m[0] in (0x8B, 0x94) and len(m) >= 3:     # text (94: inverse, the function key labels) at hh ll
            self.put((m[1] << 8) | m[2], m[3:])
        elif m[0] == 0x81:                            # the page title (line 1)
            self.put(0, m[1:])
        elif m[0] == 0x89 and len(m) >= 3:            # large characters (the main page's preset): kept as text
            self.large = bytes(m[3:]).decode('latin-1')
        elif m[0] == 0x8A:                            # clear the screen (before every page)
            for r in self.text:
                r[:] = b' ' * 40
            self.large = ''

    def put(self, pos, chars):
        for c in chars:
            r, col = divmod(pos, 40)
            if 0 <= r < 8:
                self.text[r][col] = c if 32 <= c < 127 else 0x20
            pos += 1

    def lines(self):
        return [r.decode('latin-1') for r in self.text] + ([self.large] if self.large else [])


class FDC:
    """The floppy controller (uPD765 at 20001 / 20003, polled: the OS reads and writes the data register itself and
    ends a transfer with the terminal count, bit 4 of the 20C00 latch) and the drive, with a disk image in memory
    (80 cylinders x 2 heads x 10 sectors of 1024 bytes, cylinder by cylinder; writes go to that copy only). Its
    interrupt line is bit 5 of 20E01, the drive's index pulse bit 4 (counted in reads of 20E01: the OS measures the
    drive's speed by counting its polling loop between two pulses, 59AC2, and wants 33739-35826 loops)."""
    PARAMS = {0x03: 3, 0x04: 2, 0x07: 2, 0x08: 1, 0x0F: 3, 0x0A: 2, 0x06: 9, 0x05: 9, 0x0D: 6}

    def __init__(self, image=None):
        self.img = bytearray(image) if image else None
        self.cmd = []
        self.res = []
        self.data = bytearray()
        self.pos = 0
        self.mode = None           # None, 'read', 'write', 'format'
        self.irq = False
        self.seek_irq = False
        self.cyl = 0
        self.st0 = 0
        self.wcmd = None
        self.reads = 0
        self.log = []

    def index(self):
        self.reads += 1
        return (self.reads % 35000) < 700

    def msr(self):
        if self.res:
            return 0xD0
        if self.mode == 'read':
            return 0xF0 if self.pos < len(self.data) else 0x30
        if self.mode in ('write', 'format'):
            return 0xB0
        return 0x80 | (0x10 if self.cmd else 0)

    def off(self, c, h, r):
        return ((c * 2 + h) * 10 + (r - 1)) * 1024

    def rd(self):
        if self.res:
            self.irq = False
            return self.res.pop(0)
        if self.mode == 'read' and self.pos < len(self.data):
            b = self.data[self.pos]
            self.pos += 1
            if self.pos == len(self.data):
                self._next_sector()
            return b
        return 0

    def _next_sector(self):
        c = self.wcmd
        c[3] += 1
        if c[3] > c[5]:                       # past EOT: the end of the cylinder
            self._result(0x40, 0x80, 0)
            return
        self._load()

    def _load(self):
        c = self.wcmd
        if self.img is None or c[0] >= 80:
            self._result(0x40, 0x01, 0)
            return
        o = self.off(c[0], c[1] & 1, c[3])
        self.data = bytearray(self.img[o:o + 1024])
        self.pos = 0

    def _result(self, st0, st1, st2):
        c = self.wcmd
        self.mode = None
        self.res = [st0 | (self.cmd0 & 0x07 if hasattr(self, 'cmd0') else 0), st1, st2, c[0], c[1], c[3], c[4]]
        self.irq = True

    def tc(self):
        if self.mode == 'write' and self.pos:
            self._store()
        if self.mode in ('read', 'write'):
            self._result(0x00, 0, 0)

    def _store(self):
        c = self.wcmd
        if self.img is not None and c[0] < 80:
            o = self.off(c[0], c[1] & 1, c[3])
            self.img[o:o + 1024] = bytes(self.data[:1024]).ljust(1024, b'\0')

    def wr(self, b):
        if self.mode == 'write':
            self.data[self.pos] = b
            self.pos += 1
            if self.pos == 1024:
                self._store()
                self.wcmd[3] += 1
                self.pos = 0
            return
        if self.mode == 'format':
            self.data.append(b)
            if len(self.data) >= 4 * self.fmt_n:
                self._result(0, 0, 0)
            return
        self.cmd.append(b)
        op = self.cmd[0] & 0x1F
        need = self.PARAMS.get(op, 1)
        if len(self.cmd) < need:
            return
        cmd, self.cmd = self.cmd, []
        self.log.append(bytes(cmd))
        if len(self.log) > 200:
            del self.log[:100]
        self.cmd0 = cmd[1] if len(cmd) > 1 else 0
        if op == 0x03:                        # SPECIFY
            pass
        elif op == 0x04:                      # SENSE DRIVE STATUS: ready, two-sided, track 0
            self.res = [0x28 | (0x10 if self.cyl == 0 else 0) | (cmd[1] & 7)]
        elif op == 0x07:                      # RECALIBRATE
            self.cyl = 0
            self.st0 = 0x20 | (cmd[1] & 3)
            self.irq = True
            self.seek_irq = True
        elif op == 0x0F:                      # SEEK
            self.cyl = cmd[2]
            self.st0 = 0x20 | (cmd[1] & 3)
            self.irq = True
            self.seek_irq = True
        elif op == 0x08:                      # SENSE INTERRUPT
            if self.seek_irq:
                self.res = [self.st0, self.cyl]
                self.seek_irq = False
            else:
                self.res = [0x80]
            self.irq = False
        elif op == 0x0A:                      # READ ID
            self.wcmd = [self.cyl, (cmd[1] >> 2) & 1, 0, 1, 3]
            self._result(0, 0, 0)
        elif op == 0x06:                      # READ DATA
            self.wcmd = WCmd(cmd)
            self.mode = 'read'
            self._load()
        elif op == 0x05:                      # WRITE DATA
            self.wcmd = WCmd(cmd)
            self.mode = 'write'
            self.data = bytearray(1024)
            self.pos = 0
        elif op == 0x0D:                      # FORMAT A TRACK: the ID bytes, then done
            self.wcmd = WCmd([0, cmd[1], self.cyl, (cmd[1] >> 2) & 1, 1, cmd[2], cmd[3]])
            self.fmt_n = cmd[3]
            self.mode = 'format'
            self.data = bytearray()
        else:
            self.res = [0x80]


class WCmd(list):
    """A read / write command's C H R N EOT as a list the transfer steps: [C, H, R, N, ... EOT at 5] (result C H R N)."""
    def __init__(self, cmd):
        # cmd: op, HD/US, C, H, R, N, EOT, GPL, DTL -> [C, H, -, R, N, EOT]
        super().__init__([cmd[2], cmd[3], 0, cmd[4], cmd[5], cmd[6]])


class P3K:
    def __init__(self, boot, osimg, mem_words=MEM_WORDS, disk=None):
        self.uc = uc = Uc(UC_ARCH_M68K, UC_MODE_BIG_ENDIAN)
        try:
            uc.ctl_set_cpu_model(UC_CPU_M68K_M68000)
        except Exception:
            pass
        uc.mem_map(0, 0x10000)
        uc.mem_write(0, bytes(boot[:0x4000]))
        uc.mem_map(IO, 0x2000)
        uc.mem_map(RAM, 0x40000)
        uc.mem_write(RAM, bytes(osimg))
        self.rom = bytes(boot)
        uc.mem_map(TRAMP, 0x2000)
        code = bytes.fromhex('40F9') + struct.pack('>I', SCRATCH) + bytes.fromhex('4E75')
        self.probe = TRAMP
        self.tramp = {}
        self.handler = {}
        for level in (1, 2, 3, 5, 6):
            self.tramp[level] = TRAMP + len(code)
            self.handler[level] = struct.unpack('>I', self.rom[0x60 + 4 * level:0x64 + 4 * level])[0]
            code += bytes.fromhex('40E746FC') + struct.pack('>H', 0x2000 | (level << 8))
            code += bytes.fromhex('4EF9') + struct.pack('>I', self.handler[level])
        uc.mem_write(TRAMP, code)
        uc.hook_add(UC_HOOK_MEM_READ, self._read, begin=IO, end=IO + 0x1FFF)
        uc.hook_add(UC_HOOK_MEM_WRITE, self._write, begin=IO, end=IO + 0x1FFF)
        uc.hook_add(UC_HOOK_INTR, self._exception)
        uc.hook_add(UC_HOOK_BLOCK, self._block)
        self.blocks = {}
        self.stop_at = 0
        self.in_tramp = False
        self.tramp_stop = None
        self.retry_at = 0
        self.dis = capstone.Cs(capstone.CS_ARCH_M68K, capstone.CS_MODE_BIG_ENDIAN | capstone.CS_MODE_M68K_000)
        self.now = 0
        self.next_tick = TICK_US
        self.tick_pending = False
        # MIDI ACIA
        self.rx = []
        self.rx_at = 0
        self.rx_byte = None
        self.ctl_m = 0
        self.tx = []
        self.tx_free_at = 0
        # panel ACIA
        self.panel = Panel()
        self.ctl_p = 0
        self.p_rx_byte = None
        self.p_rx_at = 0
        self.p_tx_free_at = 0
        self.keys = []             # key bytes still to press (sent when the panel is idle)
        self.key_at = 0
        # the level meters (20400h, flags at 20E01h)
        self.adc_k = 0
        self.adc_ready = False
        self.adc_polls = 0
        # sample RAM and the controller
        self.mem_words = mem_words
        self.sam = array('H', bytes(2 * mem_words))
        self.c_cmd = 0
        self.c_mode = 0
        self.c_rd = 0
        self.c_wr = 0
        self.c_status = 0
        self.c_irq = False
        self.c_log = []
        self.io_log = None         # a list to log unhandled I/O, or None
        self.input = test_tone     # the record input: a word for conversion n of channel ch (0 left, 1 right)
        self.fdc = FDC(disk)
        self.latch = 0
        self.debug = None

    # ------------------------------------------------------------------ peripherals
    def _read(self, uc, access, address, size, value, user):
        a = address - IO
        base = address & ~1
        val = 0
        if a in (0x200, 0x201):                 # MIDI ACIA status: RDRF bit 0, TDRE bit 1, IRQ bit 7
            st = 0x02 if self.now >= self.tx_free_at else 0x00
            if self.rx_byte is not None:
                st |= 0x01
            if (st & 1 and self.ctl_m & 0x80) or (st & 2 and (self.ctl_m & 0x60) == 0x20):
                st |= 0x80
            val = st
        elif a in (0x202, 0x203):
            val = self.rx_byte if self.rx_byte is not None else 0
            self.rx_byte = None
        elif a in (0x1E00, 0x1E01):             # panel ACIA status
            st = 0x02 if self.now >= self.p_tx_free_at else 0x00
            if self.p_rx_byte is not None:
                st |= 0x01
            if (st & 1 and self.ctl_p & 0x80) or (st & 2 and (self.ctl_p & 0x60) == 0x20):
                st |= 0x80
            val = st
        elif a in (0x1E02, 0x1E03):
            val = self.p_rx_byte if self.p_rx_byte is not None else 0
            self.p_rx_byte = None
        elif a in (0x1000, 0x1001):             # the timer: reading acknowledges it
            self.tick_pending = False
        elif a in (0x400, 0x401):               # the input ADC (levels, recording): it converts left and right in
            k = self.adc_k                      # turn; a read gives the latest conversion (20E01: bit 1 its
            self.adc_ready = False              # channel, bit 0 clear while it is new)
            w = self.input(k >> 1, k & 1) & 0xFFFF
            uc.mem_write(base, struct.pack('>H', w))
            if size == 4:
                uc.mem_write(base + 2, struct.pack('>H', w))
            return
        elif a in (0xE00, 0xE01):               # status inputs: the ADC (bit 0 set until a new conversion is in,
            pc = self.pc()                      # bit 1 its channel), no power-up diagnostics (bit 3 high), the
            index = False                       # drive's index pulse (bit 4), the disk's interrupt (bit 5)
            if 0x58000 <= pc < 0x5C000:         # the disk code polls the index: counted in its own reads
                index = self.fdc.index()
            else:                               # the ADC code polls the converter: a conversion is in after
                self.adc_polls += 1             # every ADC_POLLS reads of this port
                if self.adc_polls >= ADC_POLLS:
                    self.adc_polls = 0
                    self.adc_k += 1
                    self.adc_ready = True
            val = ((self.adc_k & 1) << 1) | (0 if self.adc_ready else 1) | 0x08
            val |= (0x10 if index else 0) | (0x20 if self.fdc.irq else 0)
        elif a in (0x000, 0x001):               # floppy controller main status
            val = self.fdc.msr()
        elif a in (0x002, 0x003):
            val = self.fdc.rd()
        elif 0x1400 <= a < 0x1410:
            val = self._ctl_read(a - 0x1400, size)
            if size == 4:
                uc.mem_write(base, struct.pack('>I', val & 0xFFFFFFFF))
                return
            uc.mem_write(base, struct.pack('>H', val & 0xFFFF))
            return
        else:
            if self.io_log is not None:
                self.io_log.append(('r', address, size, self.pc()))
        uc.mem_write(base, bytes([val & 0xFF, val & 0xFF]))
        if size == 4:
            uc.mem_write(base + 2, bytes([val & 0xFF, val & 0xFF]))

    def _write(self, uc, access, address, size, value, user):
        a = address - IO
        v = value & 0xFFFFFFFF
        if a == 0x200:
            self.ctl_m = v & 0xFF
        elif a == 0x202:
            self.tx.append(v & 0xFF)
            self.tx_free_at = self.now + US_PER_BYTE
        elif a == 0x1E00:
            self.ctl_p = v & 0xFF
        elif a == 0x1E02:
            self.p_tx_free_at = self.now + PANEL_US
            self.panel.byte(v & 0xFF)
        elif 0x1400 <= a < 0x1410:
            self._ctl_write(a - 0x1400, size, v)
        elif a in (0x002, 0x003):
            self.fdc.wr(v & 0xFF)
        elif a == 0xC00:                        # the control latch: bit 4 the floppy controller's terminal count
            if (v & 0x10) and not (self.latch & 0x10):
                self.fdc.tc()
            self.latch = v & 0xFF
        else:
            if self.io_log is not None:
                self.io_log.append(('w', address, size, v, self.pc()))

    # the sample-memory / voice controller (21400h)
    def _ctl_read(self, r, size):
        if r == 0x0:
            return self.c_status
        if r == 0x0C:
            a = self.c_rd
            self.c_rd = (self.c_rd + 1) & 0xFFFFFF
            return self.sam[a] if a < self.mem_words else 0xFFFF
        if r == 0x04:
            return self.c_rd
        if r == 0x08:
            return self.c_wr
        return 0

    def _ctl_write(self, r, size, v):
        if r == 0x0 and size == 4:          # a long write at +0: the command and the mode word
            self._ctl_write(0, 2, v >> 16)
            self._ctl_write(2, 2, v & 0xFFFF)
            return
        if r == 0x4 and size == 4:
            self.c_rd = v & 0xFFFFFF
        elif r == 0x8 and size == 4:
            self.c_wr = v & 0xFFFFFF
        elif r == 0x0:
            self.c_cmd = v & 0xFFFF
            self.c_log.append((self.now, 'cmd', v & 0xFFFF, self.c_rd, self.c_wr, self.c_mode))
            if len(self.c_log) > 2000:
                del self.c_log[:1000]
        elif r == 0x2:
            self.c_mode = v & 0xFFFF
        elif r == 0xC:
            a = self.c_wr
            self.c_wr = (self.c_wr + 1) & 0xFFFFFF
            if a < self.mem_words:
                self.sam[a] = v & 0xFFFF
        elif r == 0xE:
            pass

    # ------------------------------------------------------------------ CPU, interrupts, time
    def pc(self):
        return self.uc.reg_read(UC_M68K_REG_PC)

    def r8(self, a):
        return self.uc.mem_read(a & 0xFFFFFFFF, 1)[0]

    def r16(self, a):
        return struct.unpack('>H', self.uc.mem_read(a & 0xFFFFFFFF, 2))[0]

    def r32(self, a):
        return struct.unpack('>I', self.uc.mem_read(a & 0xFFFFFFFF, 4))[0]

    def mem(self, a, n):
        return bytes(self.uc.mem_read(a & 0xFFFFFFFF, n))

    def _irq(self, level):
        pc = self.pc()
        self.in_tramp = True
        self.tramp_stop = pc
        self._push(pc)
        self.uc.emu_start(self.probe, 0xFFFFFFFF)
        sr = self.r16(SCRATCH)
        taken = level == 7 or ((sr >> 8) & 7) < level
        if taken:
            self._push(pc)
            self.tramp_stop = self.handler[level]
            self.uc.emu_start(self.tramp[level], 0xFFFFFFFF)
            if self.debug:
                self.debug('irq', level, pc, sr, self.pc())
        self.in_tramp = False
        return taken

    def _push(self, pc):
        sp = (self.uc.reg_read(UC_M68K_REG_A7) - 4) & 0xFFFFFFFF
        self.uc.mem_write(sp, struct.pack('>I', pc))
        self.uc.reg_write(UC_M68K_REG_A7, sp)

    def _exception(self, uc, intno, user):
        sp = uc.reg_read(UC_M68K_REG_A7)
        pc = uc.reg_read(UC_M68K_REG_PC)
        if intno == 0x100:                   # RTE
            new_sr, new_pc = struct.unpack('>HI', self.mem(sp, 6))
            lv = self._pending()
            if lv and lv > (new_sr >> 8) & 7 and not self.in_tramp:
                uc.reg_write(UC_M68K_REG_SR, 0x2000 | (lv << 8))
                uc.reg_write(UC_M68K_REG_PC, self.handler[lv])
                return
            uc.reg_write(UC_M68K_REG_A7, (sp + 6) & 0xFFFFFFFF)
            uc.reg_write(UC_M68K_REG_SR, new_sr | 0x2000)
            uc.reg_write(UC_M68K_REG_PC, new_pc)
        else:
            raise RuntimeError('exception %d at %06X' % (intno, pc))

    def _pending(self):
        if self.rx_byte is not None and self.ctl_m & 0x80:
            return 6
        if (self.ctl_m & 0x60) == 0x20 and self.now >= self.tx_free_at:
            return 6
        if self.c_irq:
            return 5
        if self.tick_pending:
            return 3
        if self.p_rx_byte is not None and self.ctl_p & 0x80:
            return 1
        if (self.ctl_p & 0x60) == 0x20 and self.now >= self.p_tx_free_at:
            return 1
        return 0

    def _icount(self, address, size):
        n = self.blocks.get((address, size))
        if n is None:
            code = self.mem(address, size)
            n = sum(1 for _ in self.dis.disasm_lite(code, address)) or max(1, size // 2)
            self.blocks[(address, size)] = n
        return n

    def _events(self):
        while self.now >= self.next_tick:
            self.tick_pending = True
            self.next_tick += TICK_US
        if self.rx_byte is None and self.rx and self.now >= self.rx_at:
            self.rx_byte = self.rx.pop(0)
            self.rx_at = self.now + US_PER_BYTE
        if self.p_rx_byte is None and self.now >= self.p_rx_at:
            if self.panel.out:
                self.p_rx_byte = self.panel.out.pop(0)
                self.p_rx_at = self.now + PANEL_US
            elif self.keys and self.now >= self.key_at and not self.panel.msg and not self.panel.want_ck:
                k = self.keys.pop(0)
                if isinstance(k, tuple):       # ('wait', us): a pause between keys
                    self.key_at = self.now + k[1]
                else:
                    self.p_rx_byte = k
                    self.p_rx_at = self.now + PANEL_US

    def _block(self, uc, address, size, user):
        if self.in_tramp:
            if address == self.tramp_stop:
                uc.emu_stop()
            return
        self._events()
        if self.now >= self.stop_at or (self.now >= self.retry_at and self._pending()):
            uc.emu_stop()
            return
        self.now += self._icount(address, size)

    def run_us(self, us):
        end = self.now + us
        while self.now < end:
            self._events()
            lv = self._pending()
            if lv and self.now >= self.retry_at:
                if not self._irq(lv):
                    self.retry_at = self.now + 100
            self.stop_at = end
            self.uc.emu_start(self.pc(), 0xFFFFFFFF)

    def run_ms(self, ms):
        self.run_us(int(ms * 1000))

    def boot(self, ms=3000):
        self.uc.reg_write(UC_M68K_REG_SR, 0x2700)
        self.uc.reg_write(UC_M68K_REG_A7, 0x62000)
        self.uc.reg_write(UC_M68K_REG_PC, 0x40000)
        self.run_ms(ms)

    # ------------------------------------------------------------------ MIDI and the panel
    def send(self, data):
        if not self.rx and self.rx_at < self.now:
            self.rx_at = self.now
        self.rx.extend(int(b) & 0xFF for b in data)

    def take(self):
        out, self.tx = self.tx, []
        return out

    # ------------------------------------------------------------------ snapshots (a state to go back to)
    STATE = ['now', 'next_tick', 'tick_pending', 'rx', 'rx_at', 'rx_byte', 'ctl_m', 'tx', 'tx_free_at', 'ctl_p',
             'p_rx_byte', 'p_rx_at', 'p_tx_free_at', 'keys', 'key_at', 'adc_k', 'adc_ready', 'adc_polls', 'c_cmd',
             'c_mode', 'c_rd', 'c_wr', 'c_status', 'c_irq', 'latch', 'retry_at', 'panel', 'fdc']

    def snapshot(self):
        return {'ctx': self.uc.context_save(), 'ram': bytes(self.uc.mem_read(RAM, 0x40000)),
                'sam': bytes(self.sam), 'state': {k: copy.deepcopy(getattr(self, k)) for k in self.STATE}}

    def restore(self, snap):
        self.uc.context_restore(snap['ctx'])
        self.uc.mem_write(RAM, snap['ram'])
        self.sam = array('H')
        self.sam.frombytes(snap['sam'])
        for k, v in snap['state'].items():
            setattr(self, k, copy.deepcopy(v))

    def save(self, path, snap=None):
        with open(path, 'wb') as f:
            pickle.dump(snap or self.snapshot(), f)

    def load(self, path):
        with open(path, 'rb') as f:
            self.restore(pickle.load(f))

    def screen(self):
        return self.panel.lines()

    def press(self, keys, ms=150):
        """Press panel keys (80h-8Dh), one after another with `ms` between them, and let the OS run."""
        for k in keys:
            self.keys.append(k)
            self.keys.append(('wait', int(ms * 1000)))
        t = 0
        while self.keys and t < 60000:
            self.run_ms(10)
            t += 10
        self.run_ms(ms)

    # ------------------------------------------------------------------ what a user does on the panel
    # The panel's keys (the OS's handler tables, e.g. 51F92 for the main page): 80h / 81h the dial up / down, 82h /
    # 83h the dial turned fast, 84h-87h the cursor switches (84h up, 86h down), 88h-8Dh the function switches F1-F6.
    DIAL_UP, DIAL_DOWN, FAST_UP, FAST_DOWN, UP, LEFT, DOWN, RIGHT = 0x80, 0x81, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87
    F = [0x88, 0x89, 0x8A, 0x8B, 0x8C, 0x8D]

    def page(self):
        """The page number on line 1 ('p5', 'p133'...)."""
        t = self.screen()[0].split()
        return t[-1] if t and t[-1].startswith('p') else ''

    def record(self, rate=0, stereo=False, seconds_up=0):
        """Record a sample as a user does: from the main page RECORD (F5), or from a recording's result page NEXT
        (F3); on SAMPLE RECORDING SETUP (p200) the time down to 0.1 s (+ 0.1 s per seconds_up), the rate (0-3: 16, 32,
        44.1, 48 kHz), the mode (MONAURAL / STEREO) and the method USER MAPPING (no pitch detection), then LEVELS
        (F1) and GO (F2); waits for the result page (p206)."""
        # (p200's page message in the OS lacks its end mark and runs on into p204's texts: the screen shows
        # "RECORDING p204" over the setup page's fields; the OS's page is p200 all the same)
        p = self.page()
        if p != 'p5' and 'RECORDING DONE' not in self.screen()[0]:
            raise RuntimeError('not on the main page or a recording result: ' + ' / '.join(self.screen()))
        self.press([self.F[4] if p == 'p5' else self.F[2]], 300)
        self.press([self.FAST_DOWN] * 12 + [self.DIAL_UP] * seconds_up, 150)
        self.press([self.UP] + [self.DIAL_DOWN] * 4 + [self.DIAL_UP] * rate, 150)
        self.press([self.UP, self.DIAL_UP if stereo else self.DIAL_DOWN, self.UP, self.DIAL_DOWN], 150)
        self.press([self.DOWN, self.DOWN, self.DOWN], 150)
        self.press([self.F[0]], 300)
        self.press([self.F[1]], 300)
        for _ in range(240):
            if self.page() not in ('p202', 'p204', 'p205', 'p200', ''):
                break
            self.run_ms(250)
        if 'RECORDING DONE' not in self.screen()[0]:
            raise RuntimeError('the recording did not end on its result page: ' + ' / '.join(self.screen()))
        return self.screen()

    def main_page(self):
        """EXIT (F6) until the main page (p5)."""
        for _ in range(6):
            if self.page() == 'p5':
                break
            self.press([self.F[5]], 300)
        return self.page() == 'p5'

    def select_range(self, n):
        """Make range n (1-based, as the EDIT SOUND page numbers them) the current range as a user does: EDIT (F4),
        SOUND (F2), the dial on Range/Root, then back to the main page. Returns the Range/Root line."""
        self.main_page()
        self.press([self.F[3]], 300)
        self.press([self.F[1]], 400)
        for _ in range(40):
            line = self.screen()[2]
            try:
                cur = int(line.split(':')[1].split('/')[0])
            except (IndexError, ValueError):
                raise RuntimeError('no Range/Root field: ' + ' / '.join(self.screen()))
            if cur == n:
                break
            self.press([self.DIAL_UP if cur < n else self.DIAL_DOWN], 150)
        line = self.screen()[2]
        self.main_page()
        return line

    RANGE = 0x5F560      # the current range (a pointer to its block)
    PRESET = 0x5F554     # the current preset

    def range_info(self, a=None):
        """The current range's block as the OS keeps it (4A220: memory first / last word +0E / +12, start / end points
        +16 / +1A, sustain loop +1E / +22 and its flags +27, release loop +28 / +2C and its flags +31, rate +02)."""
        a = self.r32(self.RANGE) if a is None else a
        if not a:
            return None
        return {'addr': a, 'number': self.r16(a), 'rate': self.r8(a + 2), 'partner': self.r16(a + 0xC),
                'first': self.r32(a + 0xE), 'last': self.r32(a + 0x12), 'start': self.r32(a + 0x16),
                'end': self.r32(a + 0x1A), 'susStart': self.r32(a + 0x1E), 'susEnd': self.r32(a + 0x22),
                'susFlags': self.r8(a + 0x27), 'relStart': self.r32(a + 0x28), 'relEnd': self.r32(a + 0x2C),
                'relFlags': self.r8(a + 0x31)}


# ---------------------------------------------------------------------- the JSON-lines server for check_p3000.mjs
def serve(e):
    snaps = {}

    def reply(obj):
        sys.stdout.write(json.dumps(obj) + '\n')
        sys.stdout.flush()
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        q = json.loads(line)
        c = q.get('cmd')
        try:
            if c == 'boot':
                e.boot(q.get('ms', 3000))
                reply({'screen': e.screen(), 'pc': e.pc()})
            elif c == 'send':
                e.send(q['bytes'])
                reply({})
            elif c == 'run':
                e.run_ms(q.get('ms', 1))
                reply({'tx': e.take(), 'rxLeft': len(e.rx) + (1 if e.rx_byte is not None else 0)})
            elif c == 'screen':
                reply({'screen': e.screen()})
            elif c == 'press':
                e.press(q['keys'], q.get('ms', 150))
                reply({'tx': e.take(), 'screen': e.screen()})
            elif c == 'peek':
                reply({'bytes': list(e.mem(q['addr'], q.get('n', 1)))})
            elif c == 'poke':
                e.uc.mem_write(q['addr'] & 0xFFFFFFFF, bytes(q['bytes']))
                reply({})
            elif c == 'words':
                a, n = q['addr'], q['n']
                reply({'words': [e.sam[(a + i)] if a + i < e.mem_words else None for i in range(n)]})
            elif c == 'setwords':
                a = q['addr']
                for i, w in enumerate(q['words']):
                    e.sam[a + i] = w & 0xFFFF
                reply({})
            elif c == 'fill':                # the hardware's recording: a pattern into words first..last
                a, b, seed = q['first'], q['last'], q.get('seed', 1)
                for i in range(a, b + 1):
                    e.sam[i] = ((i - a) * (37 + 2 * seed) + 1000 * seed) & 0xFFFF
                reply({})
            elif c == 'record':
                reply({'screen': e.record(q.get('rate', 0), q.get('stereo', False), q.get('secondsUp', 0)), 'tx': e.take()})
            elif c == 'mainPage':
                reply({'ok': e.main_page(), 'screen': e.screen(), 'tx': e.take()})
            elif c == 'selectRange':
                reply({'line': e.select_range(q['n']), 'range': e.range_info(), 'tx': e.take()})
            elif c == 'range':
                reply({'range': e.range_info(q.get('addr'))})
            elif c == 'snap':
                snaps[q['name']] = e.snapshot()
                reply({})
            elif c == 'restore':
                e.restore(snaps[q['name']])
                reply({})
            elif c == 'saveFile':
                e.save(q['path'], snaps.get(q.get('name')))
                reply({})
            elif c == 'loadFile':
                e.load(q['path'])
                reply({'screen': e.screen()})
            elif c == 'quit':
                reply({})
                return
            else:
                reply({'error': f'unknown {c}'})
        except Exception as ex:
            reply({'error': repr(ex), 'pc': e.pc()})


if __name__ == '__main__':
    boot = open(sys.argv[1], 'rb').read()
    osimg = open(sys.argv[2], 'rb').read()
    disk = open(sys.argv[3], 'rb').read() if len(sys.argv) > 3 and not sys.argv[3].startswith('--') else None
    e = P3K(boot, osimg, disk=disk)
    if '--serve' in sys.argv:
        serve(e)
    else:
        e.io_log = []
        e.boot()
        print('pc %x' % e.pc())
        for l in e.screen():
            print('|' + l + '|')
        seen = {}
        for x in e.io_log:
            k = (x[0], x[1])
            seen[k] = seen.get(k, 0) + 1
        for k, n in sorted(seen.items()):
            print('io', k[0], '%05X' % k[1], n)
        print('panel msgs', len(e.panel.log), [m[:6].hex() for m in e.panel.log[:30]])
