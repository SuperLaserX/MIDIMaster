# Decode the nanopb 0.4 message descriptors in the Typhon main image (linked at 0x08020200).
# Descriptor layouts: the old build (firmware.sys) packs u16 field_count, u32 field_info, u32 submsg_info,
# u32 default_value, u32 field_callback; the 4.2.1 builds (typhon1/2.syx) use nanopb 0.4.5's struct:
# field_info, submsg_info, default_value, field_callback, u16 field_count, u16 required, u16 largest_tag.
# usage: python -I typhon_desc.py typhon_main.bin [out.json]
import struct, sys, json
d = open(sys.argv[1], 'rb').read()
B = 0x08020200
E = B + len(d)
def u32(a): return struct.unpack_from('<I', d, a - B)[0]
def u16(a): return struct.unpack_from('<H', d, a - B)[0]
def inflash(v): return B <= v < E
LT = {0: 'BOOL', 1: 'VARINT', 2: 'UVARINT', 3: 'SVARINT', 4: 'FIXED32', 5: 'FIXED64', 6: 'BYTES', 7: 'STRING', 8: 'SUBMSG', 9: 'SUBMSG_CB', 10: 'EXT', 11: 'FIXBYTES'}
HT = {0: 'required', 1: 'optional', 2: 'repeated', 3: 'oneof'}
def fields(fi, count):
    out = []; i = 0
    for _ in range(count):
        w0 = u32(fi + 4 * i); kind = w0 & 3; typ = (w0 >> 8) & 0xff
        if kind == 0:
            arr = 1; tag = (w0 >> 2) & 0x3f; so = (w0 >> 24) & 0xf; do = (w0 >> 16) & 0xff; ds = (w0 >> 28) & 0xf; n = 1
        elif kind == 1:
            w1 = u32(fi + 4 * i + 4)
            arr = (w0 >> 16) & 0xfff; tag = ((w0 >> 2) & 0x3f) | ((w1 >> 28) << 6); so = (w0 >> 28) & 0xf; do = w1 & 0xffff; ds = (w1 >> 16) & 0xfff; n = 2
        elif kind == 2:
            w1, w2, w3 = (u32(fi + 4 * i + 4 * k) for k in (1, 2, 3))
            arr = w0 >> 16; tag = ((w0 >> 2) & 0x3f) | ((w1 >> 8) << 6); so = w1 & 0xff; do = w2; ds = w3; n = 4
        else:
            w1, w2, w3, w4 = (u32(fi + 4 * i + 4 * k) for k in (1, 2, 3, 4))
            arr = w4; tag = ((w0 >> 2) & 0x3f) | ((w1 >> 8) << 6); so = w1 & 0xff; do = w2; ds = w3; n = 8
        out.append(dict(tag=tag, ltype=LT.get(typ & 0xf, typ & 0xf), htype=HT[(typ >> 4) & 3], atype=(typ >> 6) & 3, arr=arr, off=do, size=ds, size_off=so))
        i += n
    if u32(fi + 4 * i) != 0: raise ValueError('no terminator')
    return out
descs = {}
def candidates():
    for a in range(B, E - 24, 2):
        fc = u16(a)
        if 1 <= fc <= 64: yield a, fc, struct.unpack_from('<IIII', d, a - B + 2)
        if a % 4 == 0:
            fi, sub, dv, cb = struct.unpack_from('<IIII', d, a - B)
            fc, rc, lt = struct.unpack_from('<HHH', d, a - B + 16)
            if 1 <= fc <= 64 and rc <= fc and fc <= lt <= 64: yield a, fc, (fi, sub, dv, cb)
for a, fc, (fi, sub, dv, cb) in candidates():
    if not inflash(fi) or fi & 3 or fi >= a: continue
    if sub and not inflash(sub): continue
    if dv and not inflash(dv): continue
    if cb and not (inflash(cb) and cb & 1): continue
    try: fl = fields(fi, fc)
    except Exception: continue
    tags = [f['tag'] for f in fl]
    if len(set(tags)) != fc or min(tags) < 1: continue
    subs = []
    if sub:
        k = 0
        while True:
            p = u32(sub + 4 * k)
            if p == 0 or k > 64: break
            subs.append(p); k += 1
    descs[a] = dict(addr=a, count=fc, field_info=fi, submsg_info=sub, defaults=dv, callback=cb, fields=fl, subs=subs)
for a, x in sorted(descs.items()):
    print('desc %08x fields %2d info %08x submsgs %s defaults %08x cb %08x' % (a, x['count'], x['field_info'], [hex(s) for s in x['subs']], x['defaults'], x['callback']))
    si = 0
    for f in x['fields']:
        extra = ''
        if f['ltype'] in ('SUBMSG', 'SUBMSG_CB'):
            extra = ' -> %08x' % x['subs'][si] if si < len(x['subs']) else ' -> ?'; si += 1
        print('   tag %3d %-8s %-9s arr %3d off %5d size %4d sizeoff %d%s' % (f['tag'], f['ltype'], f['htype'], f['arr'], f['off'], f['size'], f['size_off'], extra))
if len(sys.argv) > 2:
    json.dump({hex(a): x for a, x in descs.items()}, open(sys.argv[2], 'w'), indent=1)
