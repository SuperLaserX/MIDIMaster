"""The K2000's ROM keymap names, read from its setup ROM, and the K2000's own display of them.

The K2000 OS knows three object regions (region table at 0x1867FA in OS 3.87J): its own EPROM
("EROM", 0x191C3E: pages, titles, tables, LFO shapes... no keymaps), the setup ROM ("SROM", mapped
at 0x200000, its object directory from 0x200020) and program RAM ("PRAM"). At boot it checks the
"SROM" mark at 0x200000 / 0x240000 / 0x280000 to size the setup ROM (0x1B1EB6). The factory
programs, setups, keymaps and sample headers are all in the setup ROM, so the keymap names are
there too.

This script:
  1. interleaves each setup ROM EPROM pair (HI = even bytes), walks its object directory and lists
     the keymaps (object type 133) with IDs 1-199;
  2. checks that every setup ROM given has the same keymap objects 1-199, byte for byte;
  3. with --os, runs the OS's own object name display (display routine 0x268 -> 0x141E38, the
     Program Editor's KeyMap field) under the 68000 emulator (fwemu.py) with the setup ROM mapped
     at 0x200000, and checks that it shows "<id> <name>" for every keymap and "<id> Not Found" for
     every ID without one;
  4. writes js/devices/kurzweil-k2000/model/romkeymaps.js.

usage (from the repository root; defaults are the images under re/):
  python -I tools/k2000/rom_keymaps.py [--setup HI LO]... [--vx HI LO] [--os OS.bin] [--out FILE]
"""
import json
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
ROOT = os.path.dirname(os.path.dirname(HERE))
FW = os.path.join(ROOT, 're', 'firmware')

DEFAULT_SETUPS = [
    # K2000 setup ROM V1.30 ("for V2.xx/V3.xx", 1998, no option ROM objects)
    (os.path.join(FW, 'Kurzweil K2000 Setup EPROM firmware v13', 'Kurzweil-Setup-V130-HI.dat'),
     os.path.join(FW, 'Kurzweil K2000 Setup EPROM firmware v13', 'Kurzweil-Setup-V130-LO.dat')),
    # K2000 setup ROM V1.0 (with the Orchestral ROM option objects 900-999)
    (os.path.join(FW, 'Kurzweil k2000 OS V3.01J', 'KURZWEIL', 'ROM 1 - SETUP HI - 241A V1.0.bin'),
     os.path.join(FW, 'Kurzweil k2000 OS V3.01J', 'KURZWEIL', 'ROM 1 - SETUP LO - 6989 V1.0.bin')),
]
DEFAULT_VX = (os.path.join(FW, 'Kurzweil K2VX Setup V5', 'K2VX SETUP HI V 5.00 676D.BIN'),
              os.path.join(FW, 'Kurzweil K2VX Setup V5', 'K2VX SETUP LO V 5.00 5E13.BIN'))
DEFAULT_OS = os.path.join(ROOT, 're', 'k2000', 'k2000_387J.bin')
DEFAULT_OUT = os.path.join(ROOT, 'js', 'devices', 'kurzweil-k2000', 'model', 'romkeymaps.js')

T_KEYMAP = 133
KEYMAP_DESC = 0x19E26A   # KeyMap parameter (Table 100:8 group 29 item 0), display routine 0x268
SROM_BASE = 0x200000


def interleave(hi_path, lo_path):
    hi, lo = open(hi_path, 'rb').read(), open(lo_path, 'rb').read()
    if len(hi) != len(lo):
        raise SystemExit(f'{hi_path}: EPROM halves differ in size')
    img = bytearray(len(hi) * 2)
    img[0::2] = hi
    img[1::2] = lo
    return bytes(img)


def srom(img):
    """The setup ROM's object area: the first 'SROM' mark (images may be mirrored or padded)."""
    at = img.find(b'SROM')
    if at < 0:
        raise SystemExit('no SROM mark')
    length = struct.unpack('>I', img[at + 4:at + 8])[0]   # the directory's end, from the mark
    return img[at:min(len(img), at + length + 4)]


def directory(rom):
    """{(type, id): {name, off, size}} from the object directory at 0x20 (blocks of entries)."""
    u16 = lambda a: struct.unpack('>H', rom[a:a + 2])[0]
    s32 = lambda a: struct.unpack('>i', rom[a:a + 4])[0]
    objs = {}
    p = 0x20
    while p + 4 <= len(rom):
        bs = s32(p)
        if bs >= 0 or bs < -0x400000:
            break
        end = p - bs
        o = p + 4
        while o + 6 <= end:
            h, sz = u16(o), u16(o + 2)
            if not sz:
                break
            name = rom[o + 6:rom.index(b'\0', o + 6)].decode('latin1')
            typ, oid = ((h >> 10) + 96, h & 1023) if h & 0x8000 else (h >> 8, h & 255)
            objs.setdefault((typ, oid), {'name': name, 'off': o, 'size': sz})
            o += sz + (sz & 1)
        p = end
    return objs


def keymaps(rom, objs):
    return {i: (o['name'], rom[o['off']:o['off'] + o['size']]) for (t, i), o in objs.items() if t == T_KEYMAP and 1 <= i <= 199}


def os_display(os_path, rom, objs):
    """The text the OS shows in the KeyMap field for IDs 1-199 (setup ROM at 0x200000)."""
    from fwemu import Firmware, ROM_BASE

    def find_entry(self, uc, addr, size, ud):       # 0x1032EA / 0x103310: the directory entry
        key = self._arg(0)
        obj = self.objects.get(((key >> 16) & 0xffff, key & 0xffff))
        self._ret(obj['entry'] if obj else 0)

    def data_of(self, uc, addr, size, ud):          # 0x10B90A: entry + 4 + name block length
        h = self._arg(0)
        self._ret(h + 4 + struct.unpack('>H', bytes(uc.mem_read(h + 4, 2)))[0] if h else 0)

    Firmware._find_object, Firmware._deref = find_entry, data_of
    fw = Firmware(os_path)
    fw.uc.mem_write(SROM_BASE, rom)
    fw.objects = {k: {'entry': SROM_BASE + o['off']} for k, o in objs.items()}
    fmt = KEYMAP_DESC + 6 + struct.unpack('>h', fw.rom[KEYMAP_DESC + 6 - ROM_BASE:KEYMAP_DESC + 8 - ROM_BASE])[0]
    out = {}
    for i in range(1, 200):
        fw.reset_ram()
        s, err = fw.display(0x268, fmt, i, KEYMAP_DESC)
        if err:
            raise SystemExit(f'keymap {i}: emulator error {err}')
        out[i] = s.rstrip()
    return out


def main(argv):
    setups, vx, os_path, out = [], DEFAULT_VX, DEFAULT_OS, DEFAULT_OUT
    a = list(argv)
    while a:
        k = a.pop(0)
        if k == '--setup':
            setups.append((a.pop(0), a.pop(0)))
        elif k == '--vx':
            vx = (a.pop(0), a.pop(0))
        elif k == '--os':
            os_path = a.pop(0)
        elif k == '--out':
            out = a.pop(0)
        else:
            raise SystemExit(__doc__)
    setups = setups or DEFAULT_SETUPS

    roms = [srom(interleave(*s)) for s in setups]
    dirs = [directory(r) for r in roms]
    maps = [keymaps(r, d) for r, d in zip(roms, dirs)]
    base = maps[0]
    for s, m in zip(setups[1:], maps[1:]):
        if m != base:
            diff = sorted(i for i in set(m) | set(base) if m.get(i) != base.get(i))
            raise SystemExit(f'{os.path.basename(s[0])}: keymaps differ from the first setup ROM at {diff}')
    empty = [i for i in range(1, 200) if i not in base]
    print(f'{len(base)} ROM keymaps, IDs {min(base)}-{max(base)}; no keymap object at {empty[0]}-{empty[-1]}'
          f' ({len(empty)} IDs); equal byte for byte in {len(setups)} setup ROM(s)')

    if os_path and os.path.exists(os_path):
        shown = os_display(os_path, roms[0], dirs[0])
        bad = [i for i in range(1, 200) if shown[i] != (f'{i} {base[i][0]}' if i in base else f'{i} Not Found')]
        if bad:
            raise SystemExit(f'OS display differs at {bad[:10]}: {[shown[i] for i in bad[:5]]}')
        print(f'OS display checked for IDs 1-199 ({os.path.basename(os_path)}): "1 {base[1][0]}" ... "{empty[0]} Not Found"')

    if vx and all(os.path.exists(p) for p in vx):
        vrom = srom(interleave(*vx))
        vmap = keymaps(vrom, directory(vrom))
        same = [i for i in base if vmap.get(i, (None,))[0] == base[i][0]]
        extra = {i: vmap[i][0] for i in sorted(vmap) if i not in base}
        print(f'K2vx setup ROM: same names at {len(same)} of {len(base)} IDs; its own keymaps: {extra}')

    lines = [
        '// K2000 base ROM keymap names (object type 133, IDs 1-199), for programs read without a K2000 (files, the',
        '// Head Library). Generated by tools/k2000/rom_keymaps.py from the K2000 setup ROM, where the K2000 keeps',
        '// its factory objects (the OS has no keymaps of its own): setup ROM V1.30 and V1.0 hold the same keymap',
        '// objects 1-176, byte for byte. IDs 177-199 have no keymap object there: the K2000 shows "<id> Not Found"',
        '// for them (OS 3.87 run in an emulator). Do not edit; see docs/devices/kurzweil-k2000.md, "ROM keymaps".',
        '',
        'export const ROM_KEYMAPS = {',
    ]
    row = []
    for i in sorted(base):
        row.append(f'{i}: {json.dumps(base[i][0])},')
        if len(row) == 6:
            lines.append('  ' + ' '.join(row))
            row = []
    if row:
        lines.append('  ' + ' '.join(row))
    lines += [
        '};',
        '',
        f'/** The last ROM keymap ID; {max(base) + 1}-199 are empty in the K2000 setup ROM. */',
        f'export const LAST_ROM_KEYMAP = {max(base)};',
        '',
        '/** The base ROM keymap name of `id`, or null. */',
        'export const romKeymapName = (id) => ROM_KEYMAPS[id] ?? null;',
        '',
    ]
    open(out, 'w', newline='\n').write('\n'.join(lines))
    print(f'wrote {out}')


if __name__ == '__main__':
    main(sys.argv[1:])
