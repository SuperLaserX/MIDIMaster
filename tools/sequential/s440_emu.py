# The Sequential Circuits Studio 440's own OS (a 68000 image: v2.30 from the source tree's CODE.IMG, v2.10 from its two
# EPROMs; tools/sequential/s440_image.py) run on Unicorn, with the hardware its MIDI side needs, as the OS's source
# (re/sequential/studio440/src221/studio440_os: EQUATES, ROMVECS, LEVEL6, REALTIME, SAMSUBS) describes it:
#   ROM 0-1FFFF; system RAM FFF80000-FFFFFFFF (cleared by the OS at reset); peripherals at 20000-207FF.
#   UART A (6850 at 20000 / 20002: MIDI IN and MIDI OUT A) on the level-6 interrupt, receive and transmit, at MIDI's
#   3125 bytes a second; the 1 ms realtime interrupt (level 3, 976.6 Hz: REAL_TIME); the four sample-memory chips
#   (CHIP1-4 at 20200 + 40h each: MISC 1, ADDRHI 7, ADDRMID 9, ADDRLO B) with their single-step data ports (RD_SAM_RAM
#   20300, WR_SAM_RAM 20340) over 512K words of 12-bit sample memory (the word's bits 15-4); the LCD (HD44780 at 20481 /
#   20483: two lines of 16 characters); the panel switch rows (SWITCH_INPUT 20540 + 2n: none down, footswitches and
#   PLAY/STOP open, the timing chip ready); the timing chip (6803) port (TC_WRITE 200C0: bytes collected, nothing
#   comes back); the pads (PAD_CONTROL's selected pad against the comparator flag D11 and the ADC); the SCSI chip,
#   floppy controller, other ADC channels, DACs and LEDs answered idle.
# Time: one instruction is taken as one microsecond (8 MHz 68000, about 8 cycles an instruction), counted per translated
# block (UC_HOOK_BLOCK), and the emulation stops only between blocks: Unicorn's SR read drops (and clobbers) the
# condition codes it keeps aside and its instruction-count stop leaves them stale, so interrupts are entered by small
# routines in a page of the emulator's own (TRAMP) that push the real SR, TRAP / RTE are done in an interrupt hook, and
# an RTE takes a waiting interrupt at once as the 68000 does. Needs `pip install unicorn capstone`.
#
#   s = S440(rom); s.boot(); s.send([...]); s.run_ms(50); s.take() -> bytes sent on MIDI OUT A; s.screen() -> 2 lines
#   python -I tools/sequential/s440_emu.py ROM [CODE.SYM] [--serve]   (--serve: JSON lines on stdin / stdout, below)
import json
import struct
import sys
import capstone
from unicorn import Uc, UC_ARCH_M68K, UC_MODE_BIG_ENDIAN, UC_HOOK_MEM_READ, UC_HOOK_MEM_WRITE, UC_HOOK_INTR, UC_HOOK_BLOCK
from unicorn.m68k_const import UC_M68K_REG_PC, UC_M68K_REG_SR, UC_M68K_REG_A7, UC_CPU_M68K_M68000

IO = 0x20000
RAM = 0xFFF80000
SAM_WORDS = 0x80000
US_PER_BYTE = 320          # MIDI: 10 bits at 31250 baud
TICK_US = 1024             # the realtime interrupt: 976.6 Hz
TRAMP = 0x100000           # a page of the emulator's own (not on the 440's bus): exception entry routines
SCRATCH = TRAMP + 0x1000   # its data in a page of their own (a write into a page holding code makes Unicorn retranslate)


def load_symbols(path):
    """CODE.SYM of the v2.30 build: '0 NAME 0ADDRH' lines -> {name: address (32 bits)}."""
    out = {}
    for line in open(path, encoding='latin-1'):
        p = line.split()
        if len(p) == 3 and p[0] == '0' and p[2].upper().endswith('H'):
            try:
                out[p[1]] = int(p[2][:-1], 16) & 0xFFFFFFFF
            except ValueError:
                pass
    return out


class Chip:
    """A sample-memory interface chip, as SAMSUBS's SINGLE_STEP_RAM sets it up: the right address (ADDRHI with bit 7)
    and the left address, then a MISC write with bit 3 (jam) loads the current address from the left one (upward,
    bit 5 clear) or the right one (downward, bit 5 set); each data-port access then steps it."""
    def __init__(self):
        self.left = 0
        self.right = 0
        self.hi_right = False
        self.cur = 0
        self.down = False

    def reg(self, r, v):
        if r == 0x07:
            self.hi_right = bool(v & 0x80)
            tgt = 'right' if self.hi_right else 'left'
            setattr(self, tgt, (getattr(self, tgt) & 0xFFFF) | ((v & 0x0F) << 16))
        elif r in (0x09, 0x0B):
            tgt = 'right' if self.hi_right else 'left'
            shift = 8 if r == 0x09 else 0
            setattr(self, tgt, (getattr(self, tgt) & ~(0xFF << shift)) | ((v & 0xFF) << shift))
        elif r == 0x01:
            if v & 0x08:
                self.down = bool(v & 0x20)
                self.cur = self.right if self.down else self.left

    def step(self):
        a = self.cur & (SAM_WORDS - 1)
        self.cur = (self.cur - 1 if self.down else self.cur + 1) & 0xFFFFF
        return a


class S440:
    def __init__(self, rom, symbols=None):
        self.sym = symbols or {}
        self.uc = uc = Uc(UC_ARCH_M68K, UC_MODE_BIG_ENDIAN)
        try:
            uc.ctl_set_cpu_model(UC_CPU_M68K_M68000)
        except Exception:
            pass
        uc.mem_map(0, 0x20000)
        uc.mem_write(0, bytes(rom[:0x20000]))
        uc.mem_map(IO, 0x1000)
        uc.mem_map(RAM, 0x80000)
        # Unicorn's SR read drops the condition codes it keeps aside (and clobbers them), so the 68000's exception
        # entry is done by small routines in a page of their own: MOVE SR,-(A7) pushes the real SR; an interrupt's
        # routine then checks the mask from that copy and either sets the level and jumps to the OS's handler or
        # returns at once (RTE). See _irq and _exception.
        uc.mem_map(TRAMP, 0x2000)
        # the probe: MOVE.W SR,SCRATCH ; RTS (the interrupted PC is pushed first: RTS returns there, flags untouched)
        code = bytes.fromhex('40F9') + struct.pack('>I', SCRATCH) + bytes.fromhex('4E75')
        self.probe = TRAMP
        self.tramp = {}
        self.handler = {}
        for level in (3, 6):
            self.tramp[level] = TRAMP + len(code)
            self.handler[level] = struct.unpack('>I', bytes(rom[0x60 + 4 * level:0x64 + 4 * level]))[0]
            code += bytes.fromhex('40E746FC') + struct.pack('>H', 0x2000 | (level << 8))
            code += bytes.fromhex('4EF9') + struct.pack('>I', self.handler[level])
        self.trap = {}
        for n in range(16):
            self.trap[n] = TRAMP + len(code)
            code += bytes.fromhex('40E74EF9') + bytes(rom[0x80 + 4 * n:0x84 + 4 * n])
        uc.mem_write(TRAMP, code)
        uc.hook_add(UC_HOOK_MEM_READ, self._read, begin=IO, end=IO + 0xFFF)
        uc.hook_add(UC_HOOK_MEM_WRITE, self._write, begin=IO, end=IO + 0xFFF)
        uc.hook_add(UC_HOOK_INTR, self._exception)
        uc.hook_add(UC_HOOK_BLOCK, self._block)
        self.blocks = {}
        self.stop_at = 0
        self.in_tramp = False
        self.tramp_stop = None
        self.retry_at = 0
        self.dis = capstone.Cs(capstone.CS_ARCH_M68K, capstone.CS_MODE_BIG_ENDIAN | capstone.CS_MODE_M68K_000)
        self.sam = [0] * SAM_WORDS
        self.chips = [Chip() for _ in range(4)]
        self.now = 0                 # emulated microseconds
        self.next_tick = TICK_US
        self.tick_pending = False
        self.rx = []                 # bytes still to arrive on MIDI IN (one each US_PER_BYTE)
        self.rx_at = 0
        self.rx_byte = None          # the byte in the 6850's receive register
        self.ctl_a = 0
        self.tx = []                 # bytes sent on MIDI OUT A
        self.tx_free_at = 0
        self.tc = []                 # bytes written to the timing chip
        self.lcd = bytearray(b' ' * 0x80)
        self.lcd_addr = 0
        self.lcd_cg = False
        self.switch_rows = [0] * 8   # switch matrix rows (bits down)
        self.pads_down = {}          # pad 0-7 -> its ADC velocity reading while held
        self.pad_sel = 0
        self.adc_sel = -1
        self.count_rx = 0
        self.debug = None

    # ------------------------------------------------------------------ peripherals
    def _read(self, uc, access, address, size, value, user):
        a = address - IO
        val = None
        if a in (0x000, 0x001):      # UART A status (6850): RDRF bit 0, TDRE bit 1, IRQ bit 7
            st = 0x02 if self.now >= self.tx_free_at else 0x00
            if self.rx_byte is not None:
                st |= 0x01
            val = bytes([st, st])
        elif a in (0x002, 0x003):
            b = self.rx_byte if self.rx_byte is not None else 0
            self.rx_byte = None
            val = bytes([b, b])
        elif a in (0x040, 0x041):    # UART B: transmit empty, nothing received
            val = b'\x02\x02'
        elif a in (0x080, 0x081):    # floppy controller status: not ready
            val = b'\x80\x80'
        elif a in (0x100, 0x101):    # TC_READ: nothing from the timing chip
            val = b'\x00\x00'
        elif a in (0x140, 0x141):    # CLR_1_MSEC
            self.tick_pending = False
            val = b'\x00\x00'
        elif a in (0x300, 0x301):    # RD_SAM_RAM: chip 1 single-step read, data on D15-D4
            w = self.sam[self.chips[0].step()] & 0xFFF0
            val = struct.pack('>H', w)
        elif a in (0x480, 0x481):    # LCD instruction register: never busy, address counter
            val = bytes([self.lcd_addr & 0x7F] * 2)
        elif 0x540 <= a < 0x550:     # switch rows: D7-D0 matrix, D15-D8 flags
            row = (a - 0x540) >> 1
            flags = 0x07             # footswitches 1 / 2 and PLAY/STOP open; the timing chip ready
            if self.pad_sel in self.pads_down:
                flags |= 0x08        # D11 PAD ON: the pad PAD_CONTROL selects is above its threshold
            val = bytes([flags, self.switch_rows[row] & 0xFF])
        elif a in (0x4C0, 0x4C1):    # controller ADC: a pressed pad's velocity; the pots at rest
            v = self.pads_down.get(self.pad_sel, 0) if self.adc_sel == 0 else 0
            val = bytes([v, v])
        elif 0x580 <= a < 0x5D0:     # SCSI (NCR 5380): an empty bus
            val = b'\x00\x00'
        else:
            val = b'\x00\x00'
        base = address & ~1
        uc.mem_write(base, val[:2] if size >= 2 or True else val)
        if size == 4:
            uc.mem_write(base + 2, val[:2])

    def _write(self, uc, access, address, size, value, user):
        a = address - IO
        v = value & 0xFFFFFFFF
        if a == 0x000:
            self.ctl_a = v & 0xFF
        elif a == 0x002:
            self.tx.append(v & 0xFF)
            self.tx_free_at = self.now + US_PER_BYTE
        elif a in (0x0C0, 0x0C1):
            self.tc.append(v & 0xFF)
        elif a in (0x440, 0x441):    # PAD_CONTROL: D10-D8 select the pad for the comparator and the ADC
            self.pad_sel = ((v >> 8) if size >= 2 else v) & 7
        elif 0x500 <= a < 0x510:     # SELECT_CTRL: start a conversion of the pads (0) or a pot
            self.adc_sel = a - 0x500
        elif a in (0x140, 0x141):
            self.tick_pending = False
        elif 0x200 <= a < 0x300:
            k = (a - 0x200) >> 6
            r = (a - 0x200) & 0x3F
            self.chips[k].reg(r, v & 0xFF)
        elif a in (0x340, 0x341):    # WR_SAM_RAM: chip 2 single-step write
            w = (v & 0xFFFF) if size >= 2 else ((v & 0xFF) << 8)
            self.sam[self.chips[1].step()] = w & 0xFFF0
        elif a == 0x481:
            if v & 0x80:                 # set the display address
                self.lcd_addr = v & 0x7F
                self.lcd_cg = False
            elif v & 0x40:               # set the character generator address: data go to the custom characters
                self.lcd_cg = True
        elif a == 0x483:
            if not self.lcd_cg:
                self.lcd[self.lcd_addr & 0x7F] = v & 0xFF
                self.lcd_addr = (self.lcd_addr + 1) & 0x7F

    # ------------------------------------------------------------------ CPU, interrupts, time
    def reg(self, r):
        return self.uc.reg_read(r)

    def pc(self):
        return self.uc.reg_read(UC_M68K_REG_PC)

    def r8(self, a):
        return self.uc.mem_read(a & 0xFFFFFFFF, 1)[0]

    def r16(self, a):
        return struct.unpack('>H', self.uc.mem_read(a & 0xFFFFFFFF, 2))[0]

    def r32(self, a):
        return struct.unpack('>I', self.uc.mem_read(a & 0xFFFFFFFF, 4))[0]

    def w8(self, a, v):
        self.uc.mem_write(a & 0xFFFFFFFF, bytes([v & 0xFF]))

    def w16(self, a, v):
        self.uc.mem_write(a & 0xFFFFFFFF, struct.pack('>H', v & 0xFFFF))

    def mem(self, a, n):
        return bytes(self.uc.mem_read(a & 0xFFFFFFFF, n))

    def addr(self, name):
        return self.sym[name]

    def _irq(self, level):
        """An autovectored interrupt. The probe reads SR inside the CPU (the mask); when the level is above it, the PC
        is pushed here and the trampoline pushes the real SR, sets the mask and jumps to the OS's handler (the 68000's
        exception frame: SR, then the PC). True when it was taken."""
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
        """Unicorn hands TRAP and RTE to this hook instead of running them: the OS's system calls (TRAP #0 / #1,
        CALL in its source) and every interrupt's return are done here as the 68000 does them (SR is never read
        here: a trampoline pushes it)."""
        sp = uc.reg_read(UC_M68K_REG_A7)
        pc = uc.reg_read(UC_M68K_REG_PC)
        if 32 <= intno < 48:             # TRAP #n: the stacked PC is the next instruction's
            sp = (sp - 4) & 0xFFFFFFFF
            uc.mem_write(sp, struct.pack('>I', (pc + 2) & 0xFFFFFFFF))
            uc.reg_write(UC_M68K_REG_A7, sp)
            uc.reg_write(UC_M68K_REG_PC, self.trap[intno - 32])
        elif intno == 0x100:             # RTE
            new_sr, new_pc = struct.unpack('>HI', self.mem(sp, 6))
            lv = self._pending()
            if lv and lv > (new_sr >> 8) & 7 and not self.in_tramp:
                # an interrupt waiting above the mask being restored: the 68000 takes it at once, and its frame is
                # the one already on the stack (the SR and PC the RTE would have restored)
                uc.reg_write(UC_M68K_REG_SR, 0x2000 | (lv << 8))
                uc.reg_write(UC_M68K_REG_PC, self.handler[lv])
                if self.debug:
                    self.debug('chain', lv, new_pc, sp)
                return
            if self.debug:
                self.debug('rte', new_sr, new_pc, sp)
            uc.reg_write(UC_M68K_REG_A7, (sp + 6) & 0xFFFFFFFF)
            uc.reg_write(UC_M68K_REG_SR, new_sr | 0x2000)
            uc.reg_write(UC_M68K_REG_PC, new_pc)
        else:
            raise RuntimeError('exception %d at %06X' % (intno, pc))

    def _pending(self):
        # level 6: a received byte (receive interrupt enabled: CR7), or transmit empty with CR6-5 = 01
        if self.rx_byte is not None and self.ctl_a & 0x80:
            return 6
        if (self.ctl_a & 0x60) == 0x20 and self.now >= self.tx_free_at:
            return 6
        if self.tick_pending:
            return 3
        return 0

    def _icount(self, address, size):
        n = self.blocks.get((address, size))
        if n is None:
            code = self.mem(address, size)
            n = sum(1 for _ in self.dis.disasm_lite(code, address)) or max(1, size // 2)
            self.blocks[(address, size)] = n
        return n

    def _events(self):
        """Time passing: the 1 ms tick, the next MIDI IN byte into the 6850 (one each 320 us, once the last was read)."""
        while self.now >= self.next_tick:
            self.tick_pending = True
            self.next_tick += TICK_US
        if self.rx_byte is None and self.rx and self.now >= self.rx_at:
            self.rx_byte = self.rx.pop(0)
            self.rx_at = self.now + US_PER_BYTE
            self.count_rx += 1

    def _block(self, uc, address, size, user):
        """At the start of each translated block: stop before it when the time is up or an interrupt waits (to try
        it). Stopping only between blocks keeps the condition codes: Unicorn's instruction-count stop leaves them
        stale (an interrupt taken between CMPI and BCC then saw a wrong carry)."""
        if self.in_tramp:                # a probe or an interrupt's trampoline: stop where it hands over
            if address == self.tramp_stop:
                uc.emu_stop()
            return
        self._events()
        if self.now >= self.stop_at or (self.now >= self.retry_at and self._pending()):
            uc.emu_stop()
            return
        self.now += self._icount(address, size)

    def run_us(self, us):
        """Run the OS for `us` microseconds. An interrupt waiting is tried at the next block boundary; while the mask
        holds it off it is tried again every 100 us (and at once by an RTE that lowers the mask)."""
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

    def boot(self, ms=6000):
        ssp, pc = struct.unpack('>II', self.mem(0, 8))
        self.uc.reg_write(UC_M68K_REG_SR, 0x2700)   # supervisor first: setting SR switches the stack pointer
        self.uc.reg_write(UC_M68K_REG_A7, ssp)
        self.uc.reg_write(UC_M68K_REG_PC, pc)
        self.run_ms(ms)

    # ------------------------------------------------------------------ MIDI and the panel
    def send(self, data):
        if not self.rx and self.rx_at < self.now:
            self.rx_at = self.now
        self.rx.extend(int(b) & 0xFF for b in data)

    def take(self):
        out, self.tx = self.tx, []
        return out

    def screen(self):
        t = lambda b: ''.join(chr(c) if 32 <= c < 127 else '?' for c in b)
        return [t(self.lcd[0:16]), t(self.lcd[0x40:0x50])]

    def press(self, row, bit, ms=60):
        self.switch_rows[row] |= 1 << bit
        self.run_ms(ms)
        self.switch_rows[row] &= ~(1 << bit)

    def pad(self, p, value=0xC0, ms=40):
        """Hit pad p (0-7) and hold it `ms`."""
        self.pads_down[p] = value
        self.run_ms(ms)
        del self.pads_down[p]

    def words(self, a, n):
        return [self.sam[(a + i) & (SAM_WORDS - 1)] >> 4 for i in range(n)]


# ---------------------------------------------------------------------- the JSON-lines server for check_s440.mjs
def serve(s):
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
                s.boot(q.get('ms', 6000))
                reply({'screen': s.screen(), 'pc': s.pc()})
            elif c == 'send':
                s.send(q['bytes'])
                reply({})
            elif c == 'run':
                s.run_ms(q.get('ms', 1))
                reply({'tx': s.take(), 'rxLeft': len(s.rx) + (1 if s.rx_byte is not None else 0)})
            elif c == 'screen':
                reply({'screen': s.screen()})
            elif c == 'peek':
                a = s.sym[q['sym']] if 'sym' in q else q['addr']
                reply({'bytes': list(s.mem(a + q.get('off', 0), q.get('n', 1)))})
            elif c == 'poke':
                a = s.sym[q['sym']] if 'sym' in q else q['addr']
                s.uc.mem_write((a + q.get('off', 0)) & 0xFFFFFFFF, bytes(q['bytes']))
                reply({})
            elif c == 'words':
                reply({'words': s.words(q['addr'], q['n'])})
            elif c == 'pad':                 # hit a pad, hold it, then let the OS run on: MIDI out and the bytes to the
                t0 = len(s.tc)               # timing chip meanwhile
                s.pad(q['pad'], q.get('value', 0xC0), q.get('ms', 40))
                s.run_ms(q.get('after', 60))
                reply({'tx': s.take(), 'tc': s.tc[t0:]})
            elif c == 'press':
                s.press(q['row'], q['bit'], q.get('ms', 60))
                reply({'tx': s.take()})
            elif c == 'sym':
                reply({'addr': s.sym.get(q['name'])})
            elif c == 'quit':
                reply({})
                return
            else:
                reply({'error': f'unknown {c}'})
        except Exception as e:  # report and go on
            reply({'error': repr(e), 'pc': s.pc()})


if __name__ == '__main__':
    rom = open(sys.argv[1], 'rb').read()
    syms = load_symbols(sys.argv[2]) if len(sys.argv) > 2 and not sys.argv[2].startswith('--') else {}
    s = S440(rom, syms)
    if '--serve' in sys.argv:
        serve(s)
    else:
        s.boot()
        print('pc %x' % s.pc(), 'screen', s.screen(), 'tc', bytes(s.tc[:40]).hex())
