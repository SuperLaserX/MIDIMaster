"""The Typhon's own code (firmware 4.2.1) run in an emulator (Unicorn, Cortex-M) against the editor's presets.

usage: python -I tools/dreadbox/typhon_check.py IMAGE DESC.json CASES.json OUT.json
  IMAGE: re/typhon/typhon1_img.bin (typhon1.syx decoded, linked at 0x08020200)
  DESC:  re/typhon/desc1.json (tools/dreadbox/typhon_desc.py: the firmware's nanopb descriptors)
  CASES: tools/dreadbox/typhon_cases.mjs

For every case:
  1. the payload through the firmware's pb_decode with the Preset descriptor: decoded; every value the editor set
     found at its place in the firmware's struct (the offsets from the firmware's own descriptors), every has_ flag
     and repeated count as the editor's;
  2. that struct through the firmware's pb_encode: the same bytes as the editor's payload;
  3. that struct through the import handler FUN_0804f3ec (what the unit does with a 0B preset): it must reach the
     save (FUN_080bb3c4) for a preset the editor calls complete, and the refusal (0D, 0x0804F9CC) otherwise.
"""
import json
import struct
import sys

BASE = 0x08020200
PB_DECODE = None   # set below (main)
PB_ENCODE = None
PRESET = 0x080C6F3C

IMPORT = 0x0804F3EC   # the queued handler of a decoded 0B preset
IMPORT_SAVE = 0x080BB3C4  # reached when the preset is taken (converted, saved, 0C sent)
IMPORT_REFUSE = 0x0804F9CC  # the 0D reply
OBJ = 0x2004_0000       # the handler's object: +0x88 the MIDI out queue object, +0x108 the decoded preset
RAM, RAM_SIZE = 0x20000000, 0x80000
STUBS = 0x30000000
DATA = 0x20010000
STREAM = 0x20008000
DEST = 0x20020000
OUT = 0x20030000
STACK = 0x2007F000


def struct_place(descs, path):
    """(offset, size, kind, has_offset | None, count_offset | None) of a tag path in the Preset struct."""
    d = descs[hex(PRESET)]
    base = 0
    i = 0
    has = cnt = None
    while i < len(path):
        tag = path[i]
        subs = iter(d['subs'])
        f = None
        for x in d['fields']:
            sub = next(subs) if x['ltype'] in ('SUBMSG', 'SUBMSG_CB') else None
            if x['tag'] == tag:
                f = x
                break
        if f is None:
            raise KeyError(f'no tag {tag} in {path}')
        rep = f['htype'] == 'repeated'
        off = base + f['off']
        has = off - f['size_off'] if f['htype'] == 'optional' else None
        cnt = off - f['size_off'] if rep else None
        if rep:
            off += path[i + 1] * f['size']
            i += 1
        if f['ltype'] in ('SUBMSG', 'SUBMSG_CB') and i + 1 < len(path):
            d = descs[hex(sub)]
            base = off
            i += 1
            continue
        return off, f['size'], f['ltype'], has, cnt
    raise KeyError(f'path ends in a message: {path}')


def count_place(descs, path):
    """The offset of the count of the repeated field at `path` (tags only; the last one is the repeated field)."""
    d = descs[hex(PRESET)]
    base = 0
    for i, tag in enumerate(path):
        subs = iter(d['subs'])
        for x in d['fields']:
            sub = next(subs) if x['ltype'] in ('SUBMSG', 'SUBMSG_CB') else None
            if x['tag'] == tag:
                f = x
                break
        else:
            raise KeyError(f'no tag {tag} in {path}')
        if i == len(path) - 1:
            return base + f['off'] - f['size_off']
        base += f['off']
        d = descs[hex(sub)]
    raise KeyError(path)


def main():
    global PB_DECODE, PB_ENCODE
    from unicorn import Uc, UC_ARCH_ARM, UC_MODE_THUMB, UC_MODE_MCLASS, UC_HOOK_CODE
    from unicorn.arm_const import (UC_ARM_REG_R0, UC_ARM_REG_R1, UC_ARM_REG_R2, UC_ARM_REG_R3, UC_ARM_REG_SP,
                                   UC_ARM_REG_LR, UC_ARM_REG_PC)
    image = open(sys.argv[1], 'rb').read()
    descs = json.load(open(sys.argv[2]))
    cases = json.load(open(sys.argv[3]))['cases']
    PB_DECODE = int(cases_arg(sys.argv, '--decode') or '0', 16) or DEFAULT_DECODE
    PB_ENCODE = int(cases_arg(sys.argv, '--encode') or '0', 16) or DEFAULT_ENCODE

    uc = Uc(UC_ARCH_ARM, UC_MODE_THUMB | UC_MODE_MCLASS)
    uc.mem_map(0x08000000, 0x200000)
    uc.mem_write(BASE, image)
    uc.mem_map(RAM, RAM_SIZE)
    uc.mem_map(0x24000000, 0x80000)  # AXI SRAM (globals the libraries may touch)
    uc.mem_map(0x0, 0x20000)          # ITCM: the firmware keeps its globals here (the stack top is 0x8000)
    uc.mem_map(0x30010000, 0x38000)
    uc.mem_map(0x38000000, 0x10000)
    uc.mem_map(STUBS, 0x1000)
    for k in range(8):
        uc.mem_write(STUBS + 0x10 * k, b'\x70\x47')  # bx lr
    RET, READ, WRITE = STUBS, STUBS + 0x10, STUBS + 0x20
    src = {'data': b'', 'pos': 0}
    sink = bytearray()

    def hook(u, addr, size, _):
        if addr == READ:  # bool read(pb_istream_t *stream, uint8_t *buf, size_t count)
            buf, n = u.reg_read(UC_ARM_REG_R1), u.reg_read(UC_ARM_REG_R2)
            chunk = src['data'][src['pos']:src['pos'] + n]
            src['pos'] += n
            if buf:
                u.mem_write(buf, chunk)
            u.reg_write(UC_ARM_REG_R0, 1 if len(chunk) == n else 0)
        elif addr == WRITE:  # bool write(pb_ostream_t *stream, const uint8_t *buf, size_t count)
            buf, n = u.reg_read(UC_ARM_REG_R1), u.reg_read(UC_ARM_REG_R2)
            sink.extend(u.mem_read(buf, n))
            u.reg_write(UC_ARM_REG_R0, 1)
    uc.hook_add(UC_HOOK_CODE, hook, begin=STUBS, end=STUBS + 0x100)
    verdict = {'v': None}

    def stop_at(u, addr, size, _):
        if addr == IMPORT_SAVE:
            verdict['v'] = 'accepted'
            u.emu_stop()
        elif addr == IMPORT_REFUSE:
            verdict['v'] = 'refused'
            u.emu_stop()
    uc.hook_add(UC_HOOK_CODE, stop_at, begin=IMPORT_SAVE, end=IMPORT_SAVE + 1)
    uc.hook_add(UC_HOOK_CODE, stop_at, begin=IMPORT_REFUSE, end=IMPORT_REFUSE + 1)

    def call(fn, *args):
        for r, v in zip((UC_ARM_REG_R0, UC_ARM_REG_R1, UC_ARM_REG_R2, UC_ARM_REG_R3), args):
            uc.reg_write(r, v)
        uc.reg_write(UC_ARM_REG_SP, STACK)
        uc.reg_write(UC_ARM_REG_LR, RET | 1)
        uc.emu_start(fn | 1, RET, count=20_000_000)
        return uc.reg_read(UC_ARM_REG_R0)

    def errmsg(at):
        p = struct.unpack('<I', uc.mem_read(at, 4))[0]
        if not p:
            return None
        s = bytes(uc.mem_read(p, 64)).split(b'\0')[0]
        return s.decode('ascii', 'replace')

    results = []
    for case in cases:
        res = {'name': case['name']}
        payload = bytes.fromhex(case['payload'])
        # 1. pb_decode: pb_istream_t {callback, state, bytes_left, errmsg}
        src['data'], src['pos'] = payload, 0
        uc.mem_write(DEST, bytes(0x2000))
        uc.mem_write(STREAM, struct.pack('<IIII', READ | 1, 0, len(payload), 0))
        ok = call(PB_DECODE, STREAM, PRESET, DEST)
        dest = bytes(uc.mem_read(DEST, 0x2000))
        wrong, checked = [], 0
        for key, w in case['want'].items():
            off, size, kind, has, cnt = struct_place(descs, w['path'])
            v = w['value']
            if kind == 'FIXED32':
                got = struct.unpack_from('<f', dest, off)[0]
                same = struct.pack('<f', got) == struct.pack('<f', v)
            elif kind == 'STRING':
                got = dest[off:off + size].split(b'\0')[0].decode('ascii', 'replace')
                same = got == v
            elif size == 1:
                got = dest[off]
                same = got == (v & 0xff)
            else:
                got = struct.unpack_from('<i', dest, off)[0]
                same = got == v
            if has is not None and not dest[has]:
                same = False
                got = f'{got} (has_ not set)'
            checked += 1
            if not same:
                wrong.append({'key': key, 'want': v, 'got': got, 'offset': off})
        counts = []
        for c in case['counts']:
            n = struct.unpack_from('<H', dest, count_place(descs, c['path']))[0]
            counts.append({'key': c['key'], 'want': c['n'], 'got': n})
        res['decode'] = {'ok': bool(ok), 'error': errmsg(STREAM + 12), 'checked': checked, 'wrong': wrong[:20],
                         'wrong_count': len(wrong), 'counts_equal': all(c['want'] == c['got'] for c in counts), 'counts': counts}
        # 2. pb_encode: pb_ostream_t {callback, state, max_size, bytes_written, errmsg}
        sink.clear()
        uc.mem_write(STREAM, struct.pack('<IIIII', WRITE | 1, 0, 0x10000, 0, 0))
        ok2 = call(PB_ENCODE, STREAM, PRESET, DEST)
        res['encode'] = {'ok': bool(ok2), 'error': errmsg(STREAM + 16), 'length': len(sink), 'equal': bytes(sink) == payload}
        if bytes(sink) != payload:
            k = next((i for i in range(min(len(sink), len(payload))) if sink[i] != payload[i]), min(len(sink), len(payload)))
            res['encode']['first_difference'] = k
            res['encode']['editor'] = payload[max(0, k - 8):k + 8].hex()
            res['encode']['firmware'] = bytes(sink[max(0, k - 8):k + 8]).hex()
        # 3. the import handler on the decoded struct
        if res['decode']['ok']:
            uc.mem_write(0x8000, bytes(0x2000))
            uc.mem_write(OBJ, bytes(0x2000))
            uc.mem_write(OBJ + 0x88, struct.pack('<I', OBJ + 0x1C00))
            uc.mem_write(OBJ + 0x108, dest[:0x17B8])
            uc.mem_write(STREAM, struct.pack('<I', OBJ))
            verdict['v'] = None
            try:
                call(IMPORT, STREAM)
            except Exception as e:  # noqa: BLE001
                verdict['v'] = f'error {e}'
            want = 'accepted' if case.get('expectImport') else 'refused'
            res['import'] = {'verdict': verdict['v'], 'expected': want, 'ok': verdict['v'] == want, 'editor_issues': case.get('issues')}
        results.append(res)
        print(case['name'], '| import', res.get('import', {}).get('verdict'), 'expected', res.get('import', {}).get('expected'), '| decode', res['decode']['ok'], res['decode']['error'], 'checked', checked, 'wrong', len(wrong),
              'counts', res['decode']['counts_equal'], '| encode', res['encode']['ok'], len(sink), res['encode']['equal'])
    # the one-field-out presets (typhon_cases.mjs writes CASES_ablate.json): decode and import only
    ablate_path = sys.argv[3].replace('.json', '_ablate.json')
    try:
        ablate = json.load(open(ablate_path))['cases']
    except OSError:
        ablate = []
    disagree = []
    for case in ablate:
        payload = bytes.fromhex(case['payload'])
        src['data'], src['pos'] = payload, 0
        uc.mem_write(DEST, bytes(0x2000))
        uc.mem_write(STREAM, struct.pack('<IIII', READ | 1, 0, len(payload), 0))
        if not call(PB_DECODE, STREAM, PRESET, DEST):
            disagree.append({'name': case['name'], 'firmware': 'not decoded'})
            continue
        dest = bytes(uc.mem_read(DEST, 0x2000))
        uc.mem_write(0x8000, bytes(0x2000))
        uc.mem_write(OBJ, bytes(0x2000))
        uc.mem_write(OBJ + 0x88, struct.pack('<I', OBJ + 0x1C00))
        uc.mem_write(OBJ + 0x108, dest[:0x17B8])
        uc.mem_write(STREAM, struct.pack('<I', OBJ))
        verdict['v'] = None
        call(IMPORT, STREAM)
        want = 'accepted' if case['expectImport'] else 'refused'
        if verdict['v'] != want:
            disagree.append({'name': case['name'], 'firmware': verdict['v'], 'editor': want})
    if ablate:
        print(f'ablation: {len(ablate)} presets, {len(disagree)} verdicts differ from the editor rules', disagree[:12])
    results.append({'name': 'ablation', 'count': len(ablate), 'accepted': sum(1 for c in ablate if c['expectImport']), 'disagree': disagree,
                    'decode': {'ok': True, 'wrong_count': 0, 'counts_equal': True}, 'encode': {'equal': True}, 'import': {'ok': not disagree}})
    json.dump(results, open(sys.argv[4], 'w'), indent=1)
    return 0 if all(r['decode']['ok'] and not r['decode']['wrong_count'] and r['decode']['counts_equal'] and r['encode']['equal']
                    and r.get('import', {}).get('ok') for r in results) else 1


DEFAULT_DECODE = 0x080BFF6C  # pb_decode (FUN_080bff6c: the decoder FUN_080bf3c8 with flags 0)
DEFAULT_ENCODE = 0x080BF008  # pb_encode (FUN_080bf008)


def cases_arg(argv, name):
    return argv[argv.index(name) + 1] if name in argv else None


if __name__ == '__main__':
    sys.exit(main())
