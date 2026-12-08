# The Prophet VS's own OS (v1.2, a 68000 image) run on Unicorn, enough for its MIDI side: ROM at 0, a cartridge slot
# (empty), RAM 0xFF8000-0xFFDFFF, the I/O page above it answered idle. MIDI comes in as the level-3 interrupt would
# bring it: bytes into the receive ring 0xFFCAB8 (write index 0xFFCAB0/1) and bit 2 of the event flags 0xFFCE12,
# which the main loop (0x248) serves; bytes the OS sends are taken from its transmit ring (0xFFCBB8: written at
# 0xFFCAB4/5, sent from 0xFFCAB6/7, emptied between run chunks) or, for dumps, from its direct UART writes (0x5840). See docs/devices/sequential-prophet-vs-handoff.md.
#
#   vs = VS(rom_bytes); vs.boot(); vs.send([...]); vs.run_ms(50); vs.sent() -> bytes; vs.edit() -> 116-byte buffer
import struct
from unicorn import Uc, UC_ARCH_M68K, UC_MODE_BIG_ENDIAN, UC_HOOK_MEM_READ, UC_HOOK_MEM_WRITE, UC_HOOK_CODE
from unicorn.m68k_const import UC_M68K_REG_PC, UC_M68K_REG_SR, UC_M68K_REG_A7, UC_M68K_REG_D0, UC_CPU_M68K_M68000

HI = 0xFFFF0000  # the OS's short absolute addresses (0xFFxxxx on the 24-bit bus) arrive sign-extended


class VS:
    def __init__(self, rom, trace=False):
        self.uc = uc = Uc(UC_ARCH_M68K, UC_MODE_BIG_ENDIAN)
        try:
            uc.ctl_set_cpu_model(UC_CPU_M68K_M68000)
        except Exception:
            pass
        uc.mem_map(0, 0x20000)               # ROM 0-FFFF, the cartridge 10000-1FFFF (empty: no "FOA" signature)
        uc.mem_write(0, bytes(rom[:0x10000]))
        uc.mem_map(HI, 0x10000)              # FFFF0000-FFFFFFFF: RAM (FF8000-FFDFFF on the real bus) and the I/O page
        self.tx = []
        self.io_reads = {}
        self.screen = bytearray(b' ' * 128)
        self.cursor = 0
        uc.hook_add(UC_HOOK_MEM_READ, self._read, begin=HI + 0xE000, end=HI + 0xFFFF)
        uc.hook_add(UC_HOOK_MEM_WRITE, self._write, begin=HI + 0xE000, end=HI + 0xFFFF)
        # the dump sender writes the UART itself (0x5840: move.b D0,(0xFFE003)); Unicorn's write hook does not carry
        # the byte, so it is taken from D0 there
        uc.hook_add(UC_HOOK_CODE, lambda uc, a, n, u: self.tx.append(uc.reg_read(UC_M68K_REG_D0) & 0xFF), begin=0x5840, end=0x5840)
        self.cycles = 0

    # the I/O page: idle values; the MIDI UART's status says "transmit empty", its data register collects bytes
    def _read(self, uc, access, address, size, value, user):
        a = address & 0xFFFF
        self.io_reads[a] = self.io_reads.get(a, 0) + 1
        if a == 0xE001:
            uc.mem_write(address, b'\x02')   # 6850 status: TDRE, nothing received (input comes by the ring)
        elif a == 0xE201:
            uc.mem_write(address, b'\x02')
        elif a == 0xE101:
            uc.mem_write(address, b'\x00')   # the LCD: never busy

    def _write(self, uc, access, address, size, value, user):
        a = address & 0xFFFF
        if a == 0xE101 and value & 0x80:   # LCD: set the display address (line 2 at 0x40)
            self.cursor = value & 0x7F
        elif a == 0xE103:                    # LCD: a character
            self.screen[self.cursor & 0x7F] = value & 0xFF
            self.cursor = (self.cursor + 1) & 0x7F

    def r8(self, a):
        return self.uc.mem_read(HI + (a & 0xFFFF), 1)[0]

    def r16(self, a):
        return struct.unpack('>H', self.uc.mem_read(HI + (a & 0xFFFF), 2))[0]

    def w8(self, a, v):
        self.uc.mem_write(HI + (a & 0xFFFF), bytes([v & 0xFF]))

    def run(self, n, chunk=20000):
        """n instructions; between chunks the transmit ring is emptied as the level-3 interrupt would."""
        while n > 0:
            k = min(n, chunk)
            self.uc.emu_start(self.uc.reg_read(UC_M68K_REG_PC), 0xFFFFFFFF, count=k)
            self.cycles += k
            n -= k
            self._drain()

    def _drain(self):
        # the transmit ring 0xFFCBB8: the OS writes at 0xCAB4/5, the interrupt sends from 0xCAB6/7
        while self.r16(0xCAB6) != self.r16(0xCAB4):
            i = (self.r8(0xCAB7) + 1) & 0xFF
            self.w8(0xCAB7, i)
            self.tx.append(self.r8(0xCBB8 + i))

    def boot(self, steps=40_000_000, chunk=200_000, fresh=True):
        """From reset to the main loop. fresh: a wrong NV checksum, so the OS sets its global settings up as on a new
        unit (0x2EC, "BAD NV CHECKSUM") instead of trusting blank memory."""
        if fresh:
            self.uc.mem_write(HI + 0xB808, bytes([0x12, 0x34]))
        ssp, pc = struct.unpack('>II', bytes(self.uc.mem_read(0, 8)))
        self.uc.reg_write(UC_M68K_REG_A7, ssp)
        self.uc.reg_write(UC_M68K_REG_SR, 0x2700)
        self.uc.reg_write(UC_M68K_REG_PC, pc)
        done = 0
        while done < steps:
            self.run(chunk)
            done += chunk
            if self.uc.reg_read(UC_M68K_REG_SR) & 0x0700 == 0 and self.pc() in range(0x248, 0x280):
                return True  # interrupts enabled and in the main loop
        return False

    def pc(self):
        return self.uc.reg_read(UC_M68K_REG_PC)

    def send(self, data):
        """Bytes into the receive ring, as the level-3 interrupt puts them, then the flag the main loop serves."""
        for b in data:
            i = (self.r8(0xCAB1) + 1) & 0xFF
            self.w8(0xCAB1, i)
            self.w8(0xCAB8 + i, b)
        self.w8(0xCE12, self.r8(0xCE12) | 0x04)

    def sent(self):
        """Bytes the OS sent (through its transmit ring or straight to the UART), in order."""
        self._drain()
        out, self.tx = self.tx, []
        return out

    def load(self, path, n=4_000_000):
        """Every SysEx message of a .syx file, as received."""
        data = open(path, 'rb').read()
        start = 0
        while True:
            i = data.find(bytes([0xF0]), start)
            if i < 0:
                break
            j = data.find(bytes([0xF7]), i)
            msg = data[i:j + 1]
            for k in range(0, len(msg), 200):   # in pieces the 256-byte ring takes
                self.send(msg[k:k + 200])
                self.run(400_000)
            start = j + 1
        self.run(n)

    def display(self):
        """The two 16-character lines of the LCD."""
        t = lambda b: ''.join(chr(c) if 32 <= c < 127 else '?' for c in b)
        return t(self.screen[0:16]), t(self.screen[0x40:0x50])

    def edit(self):
        return bytes(self.uc.mem_read(HI + 0xC000, 116))

    def program(self, n):
        return bytes(self.uc.mem_read(HI + 0x8000 + 82 * n, 82))


if __name__ == '__main__':
    import sys
    vs = VS(open(sys.argv[1], 'rb').read())
    ok = vs.boot()
    print('booted', ok, 'pc %x' % vs.pc(), 'reads', {('%x' % k): v for k, v in sorted(vs.io_reads.items())})
    print('display', vs.display())
