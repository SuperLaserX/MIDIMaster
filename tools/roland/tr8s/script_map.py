"""Flatten the TR-8S parameter tables (the XML parameter script read from the maker's
editor, copied into re/roland/tr8s/editor/Script/) into one address map.

usage:
  python -I script_map.py SCRIPT.xml OUT_DIR

Writes OUT_DIR/map.tsv (block, path, address, size, type, range, default) and
OUT_DIR/map.json (the same plus the string tables and the panel data tables).

Layout rules (read from the script):
  * a <structType> lists child <struct> (type, one or more <address>) and <value> items;
  * a value without <address> follows the previous one; int1x7 = 1 byte, int2x7 = 2 bytes
    (7-bit), int2x4 / int4x4 / int8x4 = 2 / 4 / 8 nibbles, stringNx7 = <size> (hex) bytes;
  * addresses are Roland 7-bit (each byte 0-127) and add as 7-bit numbers.
"""
import json
import re
import sys
import xml.etree.ElementTree as ET

SIZES = {'int1x7': 1, 'int2x7': 2, 'int2x4': 2, 'int4x4': 4, 'int8x4': 8}


def a2i(s):
    v = 0
    for x in s.split():
        v = v * 128 + int(x, 16)
    return v


def i2a(n, ln=4):
    out = []
    for _ in range(ln):
        out.append(n % 128)
        n //= 128
    return ' '.join(f'{x:02X}' for x in reversed(out))


def load(path):
    s = open(path, encoding='utf-8').read()
    # tag names with [ ] , are not XML: make them valid
    s = re.sub(r'<(/?)([A-Za-z_][^>\s]*)>', lambda m: '<' + m.group(1) + re.sub(r'[\[\],]', '_', m.group(2)) + '>', s)
    return ET.fromstring(s.encode('utf-8'))


def text(el, tag, default=None):
    c = el.find(tag)
    return c.text.strip() if c is not None and c.text is not None else default


def main():
    src, out = sys.argv[1], sys.argv[2]
    root = load(src)
    types = {}
    for st in root.iter('structType'):
        types[text(st, 'type')] = st

    rows = []

    def walk(tname, base, path, block):
        """Add the values of struct type `tname` at `base`; return its end offset."""
        st = types[tname]
        pos = 0
        for el in st:
            if el.tag == 'struct':
                ctype = text(el, 'type')
                cname = text(el, 'name', ctype)
                addrs = [a.text.strip() for a in el.findall('address')]
                if not addrs:
                    # no address: the struct follows the previous item
                    pos += walk(ctype, base + pos, path + [cname], block)
                    continue
                for k, a in enumerate(addrs):
                    sub = path + [cname + (f'[{k}]' if len(addrs) > 1 else '')]
                    end = walk(ctype, base + a2i(a), sub, block)
                    pos = max(pos, a2i(a) + end)
            elif el.tag == 'value':
                vtype = text(el, 'type')
                name = text(el, 'name')
                addrs = [a.text.strip() for a in el.findall('address')]
                if vtype == 'stringNx7':
                    size = int(text(el, 'size'), 16)
                else:
                    size = SIZES[vtype]
                rng = text(el, 'range', '')
                dflt = text(el, 'default', '')
                if len(addrs) > 1:
                    # one byte per address (e.g. NAME characters)
                    for k, a in enumerate(addrs):
                        rows.append((block, '.'.join(path + [f'{name}[{k}]']), base + a2i(a), size, vtype, rng, dflt))
                    pos = a2i(addrs[-1]) + size
                    continue
                if addrs:
                    pos = a2i(addrs[0])
                rows.append((block, '.'.join(path + [name]), base + pos, size, vtype, rng, dflt))
                pos += size
        return pos

    # top: one block of each kind (the full lists repeat the same layout)
    blocks = [
        ('sys', 'sys', '00 00 00 00'),
        ('stp', 'stp', '01 00 00 00'),
        ('kit', 'kit', '03 00 00 00'),
        ('ptn', 'ptn', '04 00 00 00'),
        ('alt', 'alt', '05 00 00 00'),
        ('usrKit[0]', 'kit', '10 00 00 00'),
        ('usrPtn[0]', 'ptn', '20 00 00 00'),
        ('tone[0]', 'tone', '30 00 00 00'),
        ('pcm_tone[0]', 'pcm_tone', '40 00 00 00'),
    ]
    for block, t, a in blocks:
        walk(t, a2i(a), [block], block)

    with open(out + '/map.tsv', 'w', encoding='utf-8', newline='\n') as f:
        f.write('block\tpath\taddress\tsize\ttype\trange\tdefault\n')
        for b, p, a, s, t, r, d in rows:
            f.write(f'{b}\t{p}\t{i2a(a)}\t{s}\t{t}\t{r}\t{d}\n')

    strings = {}
    for stt in root.iter('stringTable'):
        n = text(stt, 'name')
        t = stt.find('table')
        if n and t is not None and t.text:
            strings[n] = [x.strip() for x in t.text.replace('\n', ' ').split(',')]
    json.dump({'rows': [dict(block=b, path=p, address=i2a(a), size=s, type=t, range=r, default=d)
                        for b, p, a, s, t, r, d in rows],
               'strings': strings}, open(out + '/map.json', 'w', encoding='utf-8'), indent=1)
    print(len(rows), 'values,', len(strings), 'string tables')


if __name__ == '__main__':
    main()
