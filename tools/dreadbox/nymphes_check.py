"""The Nymphes' own code (firmware 2.1) run in an emulator (Unicorn, Cortex-M) against the editor's messages.

usage: python -I tools/dreadbox/nymphes_check.py IMAGE CASES.json OUT.json
  IMAGE: the 2.1 image decoded from nymphes_v2.1.syx (re/nymphes/nymphes_v2.1.bin, loaded at 0x08014000)
  CASES: from tools/dreadbox/nymphes_cases.mjs

For every case:
  1. the frame, byte for byte, through the SysEx receiver FUN_0802f6bc (state machine after F0 00 21 35) and the
     end-of-message check FUN_0802f8bc (CRC, then the completion call with flag, page, bank, preset, length,
     payload): accepted, with the editor's header and payload;
  2. the payload through pb_decode (FUN_0808459c) with the preset descriptor (0x0809EFB4), as FUN_08033024 does
     for a load frame: decoded, every float field found where the editor's own value put it;
  3. that decoded struct through pb_encode (FUN_080854c4), as the unit's sender FUN_0802e01c does: the same bytes
     as the editor's payload.
"""
import json
import struct
import sys

BASE = 0x08014000
RX_BYTES = 0x0802F6BC     # FUN_0802f6bc(ctx**, {ptr, len})
RX_END = 0x0802F8BC       # FUN_0802f8bc(ctx**)
PB_DECODE = 0x0808459C    # FUN_0808459c(istream*, fields, dest, flags)
PB_ENCODE = 0x080854C4    # FUN_080854c4(ostream*, fields, src)
BUF_READ = 0x08080A35     # the istream callback FUN_08033024 uses (PTR_FUN_08080a34_1)
PRESET_FIELDS = 0x0809EFB4

RAM, RAM_SIZE = 0x20000000, 0x80000
STUBS = 0x30000000
CTX = 0x20010000          # the receiver's object (its fields reach +0x13540)
CTXP = 0x20008000         # a word holding CTX (the receiver is called with a pointer to it)
DATA = 0x20009000
STREAM = 0x2000A000
DEST = 0x2000B000
OUT = 0x2000C000
STACK = 0x2007F000


def main():
    from unicorn import Uc, UC_ARCH_ARM, UC_MODE_THUMB, UC_MODE_MCLASS, UC_HOOK_CODE
    from unicorn.arm_const import (UC_ARM_REG_R0, UC_ARM_REG_R1, UC_ARM_REG_R2, UC_ARM_REG_R3, UC_ARM_REG_SP,
                                   UC_ARM_REG_LR)
    image = open(sys.argv[1], 'rb').read()
    cases = json.load(open(sys.argv[2]))
    rd32 = lambda a: struct.unpack_from('<I', image, a - BASE)[0]
    buf_write = rd32(0x0802EA90)          # the sender's ostream callback (DAT_0802ea90)
    send_fields = rd32(0x0802EA94)        # the sender's descriptor (DAT_0802ea94)

    uc = Uc(UC_ARCH_ARM, UC_MODE_THUMB | UC_MODE_MCLASS)
    uc.mem_map(0x08000000, 0x100000)
    uc.mem_write(BASE, image)
    uc.mem_map(RAM, RAM_SIZE)
    uc.mem_map(STUBS, 0x1000)
    # stubs: bx lr; RET ends a call
    for k in range(8):
        uc.mem_write(STUBS + 0x10 * k, b'\x70\x47')
    RET, ERR, DUMP, DONE = STUBS, STUBS + 0x10, STUBS + 0x20, STUBS + 0x30
    calls = []

    def hook(u, addr, size, _):
        if addr == ERR:
            calls.append(('error', struct.unpack('<i', u.mem_read(u.reg_read(UC_ARM_REG_R1), 4))[0]))
        elif addr == DUMP:
            calls.append(('dump request',))
        elif addr == DONE:
            sp = u.reg_read(UC_ARM_REG_SP)
            p_preset, p_len, payload = struct.unpack('<3I', u.mem_read(sp, 12))
            b = lambda p: u.mem_read(p, 1)[0]
            n = struct.unpack('<H', u.mem_read(p_len, 2))[0]
            calls.append(('done', b(u.reg_read(UC_ARM_REG_R1)), b(u.reg_read(UC_ARM_REG_R2)), b(u.reg_read(UC_ARM_REG_R3)),
                          b(p_preset), n, bytes(u.mem_read(payload, n)).hex()))
    uc.hook_add(UC_HOOK_CODE, hook, begin=STUBS, end=STUBS + 0x100)

    def call(fn, *args):
        regs = (UC_ARM_REG_R0, UC_ARM_REG_R1, UC_ARM_REG_R2, UC_ARM_REG_R3)
        for r, v in zip(regs, args):
            uc.reg_write(r, v)
        uc.reg_write(UC_ARM_REG_SP, STACK)
        uc.reg_write(UC_ARM_REG_LR, RET | 1)
        uc.emu_start(fn | 1, RET, count=5_000_000)
        return uc.reg_read(UC_ARM_REG_R0)

    def vtable(at, fn):  # a function object: a pointer to a table whose first entry is the function
        uc.mem_write(at, struct.pack('<I', fn | 1))
        return at

    results = []
    for case in cases['cases']:
        res = {'name': case['name']}
        # 1. the receiver
        uc.mem_write(CTX, bytes(0x14000))
        uc.mem_write(CTXP, struct.pack('<I', CTX))
        uc.mem_write(CTX + 0x12D10, struct.pack('<I', vtable(0x20007000, ERR)))
        uc.mem_write(CTX + 0x12CE8, struct.pack('<I', vtable(0x20007010, DUMP)))
        uc.mem_write(CTX + 0x12CC0, struct.pack('<I', vtable(0x20007020, DONE)))
        frame = bytes.fromhex(case['frame'])
        body = frame[4:-1]  # after F0 00 21 35, without F7 (the MIDI parser matches the maker and ends the message)
        uc.mem_write(DATA, body)
        uc.mem_write(STREAM, struct.pack('<II', DATA, len(body)))
        calls.clear()
        call(RX_BYTES, CTXP, STREAM)
        call(RX_END, CTXP)
        done = [c for c in calls if c[0] == 'done']
        res['receiver'] = {'calls': [c[:6] for c in calls],
                           'accepted': bool(done) and not any(c[0] == 'error' for c in calls),
                           'payload_equal': bool(done) and done[0][6] == case['payload'],
                           'header': list(frame[6:10])}
        # 2. pb_decode
        payload = bytes.fromhex(case['payload'])
        uc.mem_write(DATA, payload)
        uc.mem_write(DEST, bytes(0x400))
        uc.mem_write(STREAM, struct.pack('<IIII', BUF_READ, DATA, len(payload), 0))
        ok = call(PB_DECODE, STREAM, PRESET_FIELDS, DEST, 0)
        dest = bytes(uc.mem_read(DEST, 0x3DC))
        found, missing = {}, []
        for key, v in case['want'].items():
            if cases['fields'][key]['kind'] != 'f':
                continue
            pat = struct.pack('<f', v)
            at = [i for i in range(0, len(dest) - 3, 4) if dest[i:i + 4] == pat]
            if len(at) == 1:
                found[key] = at[0]
            else:
                missing.append(key)
        ints = {}
        if case['want']:
            ints = {'lfo_settings': list(dest[0x240:0x244]), 'legato': dest[0x244], 'voice_mode': dest[0x245],
                    'chord_1': list(struct.unpack_from('<6i', dest, 0x248)), 'chord_8': list(struct.unpack_from('<6i', dest, 0x248 + 7 * 24))}
        res['decode'] = {'ok': bool(ok), 'floats_found': len(found), 'floats_missing': missing, 'offsets': found, 'ints': ints}
        # 3. pb_encode back
        uc.mem_write(OUT, bytes(0x800))
        uc.mem_write(STREAM, struct.pack('<IIIII', buf_write, OUT, 0x7FD, 0, 0))
        ok2 = call(PB_ENCODE, STREAM, send_fields, DEST)
        n = struct.unpack('<I', uc.mem_read(STREAM + 12, 4))[0]
        enc = bytes(uc.mem_read(OUT, n))
        res['encode'] = {'ok': bool(ok2), 'length': n, 'equal': enc == payload, 'descriptor': hex(send_fields)}
        results.append(res)
        print(case['name'], '| receiver', res['receiver']['accepted'], res['receiver']['payload_equal'],
              '| decode', res['decode']['ok'], res['decode']['floats_found'], 'missing', len(missing),
              '| encode', res['encode']['ok'], n, res['encode']['equal'])
    json.dump(results, open(sys.argv[3], 'w'), indent=1)
    return 0


if __name__ == '__main__':
    sys.exit(main())
