"""Runs single functions of the DSI Tempest Main OS 1.5.0.2 (a MIPS32 PIC32 image at 0x9D000000) in unicorn.

The sound parameters live in external RAM (the PIC32's parallel master port, PMP: 16-bit words), one byte per
parameter, read and written through two routines (0x9D0444E0 get (beat, sound, parameter), 0x9D044454 set (beat, sound,
parameter, value)); the MIDI byte sender 0x9D060608 (port, byte) is hooked to collect what goes out. Modes:

    display  the sound parameter display routine 0x9D004AA8 (beat, sound, parameter) for every value of each
             parameter, the others at their defaults: out.json {param: [text for 0..max]}
    export   the "Export Sound over MIDI" sender 0x9D040C74 (port, beat, sound) for each sound given:
             out.json [[sysex bytes], ...] (in.json: [[147 parameter values], ...])
    import   the receiver's unpacker 0x9D031C20 (133 unpacked bytes -> 147 parameters, with its range and version
             fixes) for each block given: out.json [[147 values], ...] (in.json: [[133 bytes], ...])

Beats and projects (the 5F / 5C / 5E messages): the OS's own export and import run on a modelled memory. The PMP
memory is a dict of 16-bit words (the read 0x9D048494 and the writes 0x9D048628 / 0x9D0485A0, and the sound store
0x9D031F44, are hooked): a beat's 32 sounds at beat * 0xA00 + sound * 0x50 (+ parameter / 2: even parameters in the
low byte), its sequence at 0xAA00 + beat * 0x3000 + (step * 8 + lane) * 4 + word (384 steps of 8 ticks, 8 lanes, an
event = 4 words; empty: words 0x3780, 0, 0, 0). In the PIC32's RAM: the beat records at 0xA0004A8C + beat * 0x294,
the per-sound mixer at 0xA0007A1C + beat * 0x180 (32 words of mute / solo / delay bits, volume, pan, delay amount;
then 32 records of 8 bytes: voice assign, choke 1, choke 2, type, a copy of the type, -, the sound file reference),
the project at 0xA0009A5C and the play lists at 0xA000B25C + list * 0x4DC. What a received message holds is fed to
the OS's byte reader 0x9D05FF78 (it unpacks the 8-byte groups itself, 0x9D04335C).

    beat-export     the 5F sender 0x9D041474 (port, beat) (or, with "pad", the project's 5C header + 0x9D0414C8)
                    in:  [{beat, rec: [660], mix: [384], seq: [[step, lane, w0, w1, w2, w3]], sounds: [[147] x 32],
                           pad: bool}]
                    out: [[sysex bytes]]
    beat-import     the receiver 0x9D041764 (beat) for a 5F (beat = the current one, given) or a 5C (beat = its
                    byte 4) message, on a memory first filled as "pre" (a beat model, as for beat-export) gives
                    in:  [{msg: [bytes], beat, pre}]
                    out: [{ret, rec, mix, seq, sounds, read: bytes read, over: bytes asked for past the message}]
    project-export  the 5E sender 0x9D042AA8 (port): the project parameters and play lists, then a 5C message for
                    each beat whose reference is FFFF
                    in:  [{proj: [0x66 bytes from 0xA0009A5C], lists: [[0x4DC] x 5], beats: [16 beat models]}]
                    out: [[sysex bytes of every message, one after another]]
    project-import  the receivers for a project export: 0x9D042F74 for the 5E message, 0x9D041764 for each 5C
                    in:  [{msgs: [[bytes]], pre: {proj, lists, beats}}]
                    out: [{ret: [per message], proj, lists, beats: [16 x {rec, mix, seq, sounds}], over}]
    file-export     a saved file sent by the OS's file export (0x9D041C40 / 0x9D040F20) from a modelled file
                    in:  [{kind: project | beat | sound, path, words: [16-bit words as stored]}]
                    out: [{sent: [sysex bytes], opened: [paths]}]
    file-import     a 61 / 62 / 63 message through the OS's file import (0x9D042094 in its states, 0x9D041178)
                    in:  [{msg: [bytes]}]
                    out: [{ret, written: [16-bit words written to the file], opened: [paths], read, over}]
    call            OS functions on a memory set up by pokes: in: [{pre: {proj, lists, beats}, init: [beat numbers to
                    initialise with the OS's beat init 0x9D000010], poke: [[address, value, size]], pmp: [[word,
                    value]], calls: [[fn, args...] | ["poke", address, value, size] | ["read", address, count]],
                    read: [[address, count]], beats: [numbers]}];
                    out: [{ret: [v0], str: [the C string at v0, or null], read, beats: [beat models], sent: [bytes]}]

    python -I tools/sequential/tempest_emu.py <Tempest_Main.syx> <mode> <in.json> <out.json>

display's in.json: [[param, max] or [param, max, {other param: value}], ...]; the keys of out.json are
"param" or "param/other=value".
"""
import json
import struct
import sys

from unicorn import Uc, UcError, UC_ARCH_MIPS, UC_MODE_MIPS32, UC_MODE_LITTLE_ENDIAN, UC_HOOK_CODE, UC_HOOK_MEM_UNMAPPED
from unicorn.mips_const import (UC_MIPS_REG_PC, UC_MIPS_REG_SP, UC_MIPS_REG_GP, UC_MIPS_REG_RA, UC_MIPS_REG_V0,
                                UC_MIPS_REG_A0, UC_MIPS_REG_A1, UC_MIPS_REG_A2, UC_MIPS_REG_A3)

FLASH, RAM, SFR = 0x1D000000, 0x00000000, 0x1F800000
DATA = (0x794A4, 0x1A4)        # crt0: .data source in the image and its length (to 0xA0000000)
GP = 0xA0008190
STOP = 0x9D07D180              # a crt0 address used as the return that ends a call
TABLE = 0x9D0736EC             # 158 records {bits, max, default, name, short name}
GET, SET, SEND = 0x9D0444E0, 0x9D044454, 0x9D060608
DISPLAY, EXPORT, UNPACK = 0x9D004AA8, 0x9D040C74, 0x9D031C20
SRC, DST = 0xA001E000, 0xA001E100
COUNT = 158

# beats and projects
PMP_READ, PMP_WRITES, SOUND_STORE = 0x9D048494, (0x9D048628, 0x9D0485A0), 0x9D031F44
IN_BYTE = 0x9D05FF78
QUIET = (0x9D06AD8C, 0x9D06AD94, 0x9D061150,              # interrupts off / restore, the USB flush
         0x9D064358, 0x9D062C74, 0x9D064464, 0x9D063860)  # screen drawing (text, refresh, width, box)
BEAT_5F, BEAT_SEND, BEAT_IMPORT = 0x9D041474, 0x9D0414C8, 0x9D041764
PROJ_EXPORT, PROJ_IMPORT = 0x9D042AA8, 0x9D042F74
HEADER = 0x9D060678            # (port, command): F0 01 28 command
BEAT_INIT = 0x9D000010
# saved files: the file export 0x9D041C40 (port, command, path) for projects and beats, 0x9D040F20 (port, path) for
# sounds; the file import 0x9D042094 (its states 1 / 2 / 3 at 0xA000033C, the words left at 0xA00002AC) and
# 0x9D041178. The file system calls are hooked: open 0x9D059158 (path, mode), size 0x9D05910C (path), read 0x9D0591B4
# and write 0x9D059250 (buffer, 2, count, file: 16-bit words), close 0x9D059338, error 0x9D059384, remove 0x9D0590C0
FILE_EXPORT, SOUND_FILE_EXPORT, FILE_IMPORT, SOUND_FILE_IMPORT = 0x9D041C40, 0x9D040F20, 0x9D042094, 0x9D041178
F_OPEN, F_SIZE, F_READ, F_WRITE, F_CLOSE, F_ERROR, F_REMOVE = 0x9D059158, 0x9D05910C, 0x9D0591B4, 0x9D059250, 0x9D059338, 0x9D059384, 0x9D0590C0
F_QUIET = (0x9D05B944, 0x9D05D8A0)  # the file system's wait step, the folder refresh after a write
FILE_STATE, FILE_LEFT, FILE_READY = 0xA000033C, 0xA00002AC, 0xA00002E9
PATH_AT = 0xA001A000
REC, REC_SIZE = 0xA0004A8C, 0x294
MIX, MIX_SIZE = 0xA0007A1C, 0x180
PROJ, PROJ_SIZE = 0xA0009A5C, 0x66
LISTS, LIST_SIZE, N_LISTS = 0xA000B25C, 0x4DC, 5
SEQ = 0xAA00
EMPTY = (0x3780, 0, 0, 0)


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


class Tempest:
    def __init__(self, image, pmp_sounds=False):
        self.image = image
        self.pmp_sounds = pmp_sounds  # the sound get / set run their own code on the PMP model
        self.uc = uc = Uc(UC_ARCH_MIPS, UC_MODE_MIPS32 + UC_MODE_LITTLE_ENDIAN)
        uc.mem_map(FLASH, 0x100000)
        uc.mem_map(RAM, 0x20000)
        uc.mem_map(SFR, 0x100000)
        uc.mem_map(0x1FC00000, 0x10000)
        uc.mem_write(FLASH, image)
        self.values = self.defaults()
        self.sent = []
        self.pmp = {}
        self.inbuf, self.inpos, self.over = b'', 0, 0
        self.file, self.fpos, self.opened, self.written = [], 0, [], []
        self.reset()
        # one hook per hooked address (a hook on every instruction would run Python for each one)
        for a in (GET, SET, SEND, PMP_READ, *PMP_WRITES, SOUND_STORE, IN_BYTE, *QUIET, F_OPEN, F_SIZE, F_READ, F_WRITE, F_CLOSE, F_ERROR, F_REMOVE, *F_QUIET):
            uc.hook_add(UC_HOOK_CODE, self._code, begin=a, end=a)
        uc.hook_add(UC_HOOK_MEM_UNMAPPED, self._unmapped)

    def reset(self):
        """RAM cleared and .data loaded again, the PMP memory empty (every sequence slot empty)."""
        self.uc.mem_write(RAM, bytes(0x20000))
        self.uc.mem_write(phys(0xA0000000), self.image[DATA[0]:DATA[0] + DATA[1]])
        self.uc.reg_write(UC_MIPS_REG_GP, GP)
        self.pmp = {}
        self.sent = []

    def record(self, p):
        a = TABLE - 0x9D000000 + 20 * p
        return [int.from_bytes(self.image[a + 4 * k:a + 4 * k + 4], 'little') for k in range(3)]

    def defaults(self):
        return [self.record(p)[2] for p in range(COUNT)]

    def _unmapped(self, uc, access, address, size, value, user):
        print('unmapped', hex(address), 'pc', hex(uc.reg_read(UC_MIPS_REG_PC)), file=sys.stderr)
        return False

    def word(self, a):
        if a in self.pmp:
            return self.pmp[a]
        if a >= SEQ and (a - SEQ) < 16 * 0x3000:
            return EMPTY[(a - SEQ) & 3]
        return 0

    def _code(self, uc, address, size, user):
        if address == GET and not self.pmp_sounds:
            p = uc.reg_read(UC_MIPS_REG_A2) & 0xFFFF
            uc.reg_write(UC_MIPS_REG_V0, self.values[p] if p < len(self.values) else 0)
        elif address == SET and not self.pmp_sounds:
            p = uc.reg_read(UC_MIPS_REG_A2) & 0xFFFF
            if p < len(self.values):
                self.values[p] = uc.reg_read(UC_MIPS_REG_A3) & 0xFF
        elif address == SEND:
            self.sent.append(uc.reg_read(UC_MIPS_REG_A1) & 0xFF)
        elif address == PMP_READ:
            uc.reg_write(UC_MIPS_REG_V0, self.word(uc.reg_read(UC_MIPS_REG_A0)))
        elif address in PMP_WRITES:
            self.pmp[uc.reg_read(UC_MIPS_REG_A0)] = uc.reg_read(UC_MIPS_REG_A1) & 0xFFFF
        elif address == SOUND_STORE:
            # 0x93 bytes from a1 as 16-bit words from word a0 on (the PMP's address increments)
            a, src = uc.reg_read(UC_MIPS_REG_A0), uc.reg_read(UC_MIPS_REG_A1)
            b = bytes(uc.mem_read(phys(src), 0x94))
            for k in range(0, 0x93, 2):
                self.pmp[a + k // 2] = b[k] | (b[k + 1] << 8)
        elif address == IN_BYTE:
            if self.inpos < len(self.inbuf):
                v = self.inbuf[self.inpos]
            else:
                v = 0
                self.over += 1
            self.inpos += 1
            uc.reg_write(UC_MIPS_REG_V0, v)
        elif address in QUIET or address in F_QUIET or address in (F_CLOSE, F_ERROR, F_REMOVE):
            uc.reg_write(UC_MIPS_REG_V0, 0)
        elif address == F_OPEN:
            self.opened.append(self.cstr(uc.reg_read(UC_MIPS_REG_A0), 80))
            self.fpos = 0
            uc.reg_write(UC_MIPS_REG_V0, 1)
        elif address == F_SIZE:
            uc.reg_write(UC_MIPS_REG_V0, 2 * len(self.file))
        elif address in (F_READ, F_WRITE):
            buf, n = uc.reg_read(UC_MIPS_REG_A0), uc.reg_read(UC_MIPS_REG_A2)
            if address == F_READ:
                part = self.file[self.fpos:self.fpos + n]
                self.fpos += len(part)
                uc.mem_write(phys(buf), b''.join(struct.pack('<H', w & 0xFFFF) for w in part))
                uc.reg_write(UC_MIPS_REG_V0, len(part))
            else:
                b = bytes(uc.mem_read(phys(buf), 2 * n))
                self.written += [b[2 * k] | (b[2 * k + 1] << 8) for k in range(n)]
                uc.reg_write(UC_MIPS_REG_V0, n)
        else:
            return
        uc.reg_write(UC_MIPS_REG_PC, uc.reg_read(UC_MIPS_REG_RA))

    def call(self, fn, *args):
        uc = self.uc
        sp = 0xA001FF00
        uc.reg_write(UC_MIPS_REG_SP, sp)
        for r, v in zip((UC_MIPS_REG_A0, UC_MIPS_REG_A1, UC_MIPS_REG_A2, UC_MIPS_REG_A3), args):
            uc.reg_write(r, v & 0xFFFFFFFF)
        for k, v in enumerate(args[4:]):  # o32: the fifth argument on at sp + 16
            uc.mem_write(phys(sp + 16 + 4 * k), struct.pack('<I', v & 0xFFFFFFFF))
        uc.reg_write(UC_MIPS_REG_RA, STOP)
        uc.emu_start(fn, STOP, count=50_000_000)
        return uc.reg_read(UC_MIPS_REG_V0)

    def cstr(self, a, n=64):
        b = bytes(self.uc.mem_read(phys(a), n))
        return b.split(b'\0')[0].decode('latin1')

    # ------------------------------------------------------------------ beats and projects
    def rd(self, a, n):
        return list(self.uc.mem_read(phys(a), n))

    def wr(self, a, b):
        self.uc.mem_write(phys(a), bytes(b))

    def put_beat(self, n, m):
        if m.get('rec') is not None:
            self.wr(REC + n * REC_SIZE, m['rec'])
        if m.get('mix') is not None:
            self.wr(MIX + n * MIX_SIZE, m['mix'])
        for step, lane, *w in m.get('seq') or []:
            for k in range(4):
                self.pmp[SEQ + n * 0x3000 + (step * 8 + lane) * 4 + k] = w[k] & 0xFFFF
        for s, snd in enumerate(m.get('sounds') or []):
            b = list(snd) + [0] * (148 - len(snd))
            for k in range(0, 148, 2):
                self.pmp[n * 0xA00 + s * 0x50 + k // 2] = b[k] | (b[k + 1] << 8)

    def get_beat(self, n):
        seq = []
        for step in range(384):
            for lane in range(8):
                a = SEQ + n * 0x3000 + (step * 8 + lane) * 4
                w = [self.word(a + k) for k in range(4)]
                if tuple(w) != EMPTY:
                    seq.append([step, lane] + w)
        sounds = []
        for s in range(32):
            b = []
            for k in range(74):
                v = self.word(n * 0xA00 + s * 0x50 + k)
                b += [v & 0xFF, v >> 8]
            sounds.append(b[:147])
        return {'rec': self.rd(REC + n * REC_SIZE, REC_SIZE), 'mix': self.rd(MIX + n * MIX_SIZE, MIX_SIZE), 'seq': seq, 'sounds': sounds}

    def put_project(self, pre):
        if not pre:
            return
        if pre.get('proj') is not None:
            self.wr(PROJ, pre['proj'])
        for i, lst in enumerate(pre.get('lists') or []):
            self.wr(LISTS + i * LIST_SIZE, lst)
        for n, m in enumerate(pre.get('beats') or []):
            if m:
                self.put_beat(n, m)

    def feed(self, b):
        self.inbuf, self.inpos, self.over = bytes(b), 0, 0


def main():
    syx, mode, src, dst = sys.argv[1:5]
    image = unpack_os(open(syx, 'rb').read())
    t = Tempest(image, pmp_sounds=mode not in ('display', 'export', 'import'))
    out = {} if mode == 'display' else []
    for item in json.load(open(src)):
        if mode == 'display':
            p, mx = item[:2]
            over = item[2] if len(item) > 2 else {}
            texts = []
            for v in range(mx + 1):
                t.values = t.defaults()
                for q, w in over.items():
                    t.values[int(q)] = w
                t.values[p] = v
                try:
                    texts.append(t.cstr(t.call(DISPLAY, 0, 0, p)))
                except UcError as e:
                    texts.append(f'!{e} @{t.uc.reg_read(UC_MIPS_REG_PC):x}')
                    break
            out['/'.join([str(p)] + [f'{q}={w}' for q, w in over.items()])] = texts
        elif mode == 'export':
            t.values = list(item) + t.defaults()[len(item):]
            t.sent = []
            t.call(EXPORT, 0, 0, 0)
            out.append(t.sent)
        elif mode == 'import':
            t.uc.mem_write(phys(SRC), bytes(item) + bytes(160 - len(item)))
            t.uc.mem_write(phys(DST), bytes(160))
            t.call(UNPACK, SRC, DST)
            out.append(list(t.uc.mem_read(phys(DST), 147)))
        elif mode == 'beat-export':
            t.reset()
            n = item.get('beat', 0)
            t.put_beat(n, item)
            if item.get('pad'):
                t.call(HEADER, 0, 0x5C)
                t.sent.append(n)
                t.call(BEAT_SEND, 0, n, 1)
            else:
                t.call(BEAT_5F, 0, n)
            out.append(t.sent)
        elif mode == 'beat-import':
            t.reset()
            msg = item['msg']
            n = msg[4] if msg[3] == 0x5C else item.get('beat', 0)
            t.put_beat(n, item.get('pre') or {})
            t.feed(msg[5:] if msg[3] == 0x5C else msg[4:])
            r = {}
            try:
                r['ret'] = t.call(BEAT_IMPORT, n)
            except UcError as e:
                r['error'] = f'{e} @{t.uc.reg_read(UC_MIPS_REG_PC):x}'
            r.update(t.get_beat(n))
            r['read'], r['over'] = t.inpos, t.over
            out.append(r)
        elif mode == 'project-export':
            t.reset()
            t.put_project(item)
            t.call(PROJ_EXPORT, 0)
            out.append(t.sent)
        elif mode == 'project-import':
            t.reset()
            t.put_project(item.get('pre'))
            r = {'ret': [], 'over': 0}
            for msg in item['msgs']:
                try:
                    if msg[3] == 0x5E:
                        t.feed(msg[4:])
                        r['ret'].append(t.call(PROJ_IMPORT))
                    elif msg[3] == 0x5C:
                        t.feed(msg[5:])
                        r['ret'].append(t.call(BEAT_IMPORT, msg[4]))
                    else:
                        r['ret'].append(None)
                except UcError as e:
                    r['error'] = f'{e} @{t.uc.reg_read(UC_MIPS_REG_PC):x}'
                    break
                r['over'] += t.over
            r['proj'] = t.rd(PROJ, PROJ_SIZE)
            r['lists'] = [t.rd(LISTS + i * LIST_SIZE, LIST_SIZE) for i in range(N_LISTS)]
            r['beats'] = [t.get_beat(n) for n in range(16)]
            out.append(r)
        elif mode == 'file-export':
            t.reset()
            t.file, t.fpos, t.opened = list(item['words']), 0, []
            path = item['path'].encode('latin1') + bytes(1)
            t.wr(PATH_AT, path)
            if item['kind'] == 'sound':
                t.wr(FILE_READY, [0])
                t.call(SOUND_FILE_EXPORT, 0, PATH_AT)
            else:
                t.wr(FILE_READY, [1])
                t.call(FILE_EXPORT, 0, {'project': 0x61, 'beat': 0x62}[item['kind']], PATH_AT)
            out.append({'sent': t.sent, 'opened': t.opened})
        elif mode == 'file-import':
            t.reset()
            msg = item['msg']
            t.written, t.opened = [], []
            t.feed(msg[4:])
            r = {'ret': []}
            try:
                if msg[3] == 0x63:
                    r['ret'].append(t.call(SOUND_FILE_IMPORT))
                else:
                    # what the receive loop does (0x9D05FF94): state 1 (path, word count, 512 words), state 2 for
                    # each further 512 while more than 999 are left, state 3 for the rest
                    t.wr(FILE_READY, [1])
                    t.wr(FILE_STATE, [1, 0])
                    r['ret'].append(t.call(FILE_IMPORT))
                    while int.from_bytes(bytes(t.rd(FILE_LEFT, 4)), 'little') > 999:
                        t.wr(FILE_STATE, [2, 0])
                        r['ret'].append(t.call(FILE_IMPORT))
                    t.wr(FILE_STATE, [3, 0])
                    r['ret'].append(t.call(FILE_IMPORT))
            except UcError as e:
                r['error'] = f'{e} @{t.uc.reg_read(UC_MIPS_REG_PC):x}'
            r.update({'written': t.written, 'opened': t.opened, 'read': t.inpos, 'over': t.over})
            out.append(r)
        elif mode == 'call':
            t.reset()
            t.put_project(item.get('pre'))
            for n in item.get('init') or []:
                t.call(BEAT_INIT, n)
            for a, v, size in item.get('poke') or []:
                t.wr(a, int(v).to_bytes(size, 'little', signed=v < 0))
            for a, v in item.get('pmp') or []:
                t.pmp[a] = v & 0xFFFF
            r = {'ret': [], 'str': []}
            for fn, *args in item['calls']:
                if fn == 'poke':  # ["poke", address, value, size] between calls
                    t.wr(args[0], int(args[1]).to_bytes(args[2], 'little', signed=args[1] < 0))
                    continue
                if fn == 'read':  # ["read", address, count]: the bytes as a result of their own
                    r['ret'].append(t.rd(args[0], args[1]))
                    r['str'].append(None)
                    continue
                try:
                    v = t.call(fn, *args)
                    r['ret'].append(v)
                    r['str'].append(t.cstr(v) if 0xA0000000 <= v < 0xA0020000 or 0x9D000000 <= v < 0x9D080000 else None)
                except UcError as e:
                    r['ret'].append(None)
                    r['str'].append(f'!{e} @{t.uc.reg_read(UC_MIPS_REG_PC):x}')
            if item.get('read'):
                r['read'] = [t.rd(a, k) for a, k in item['read']]
            if item.get('beats'):
                r['beats'] = [t.get_beat(n) for n in item['beats']]
            r['sent'] = t.sent
            out.append(r)
        else:
            raise SystemExit(f'unknown mode {mode}')
    json.dump(out, open(dst, 'w'))


if __name__ == '__main__':
    main()
