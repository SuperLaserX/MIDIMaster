"""Decode a TR-8S SysEx backup made by tr8s_backup.py.

usage:
  python -I tr8s_decode.py BACKUP_DIR [PATTERN_DIR] tones|samples|kits|patterns|usage|sys

  tones     every tone slot: number, name, category, type, loop
  samples   user samples (tone type USER): name, length, rate, channels, gain, start / end, id
  kits      kit names and the tone of each instrument
  patterns  pattern names, tempo, kit reference
  usage     which kits use each user sample
"""
import os
import sys

MODEL = [0, 0, 0, 0x45]
INST = ['BD', 'SD', 'LT', 'MT', 'HT', 'RS', 'HC', 'CH', 'OH', 'CC', 'RC']


def a2i(a):
    v = 0
    for x in a:
        v = v * 128 + x
    return v


def load(path):
    """{absolute address: byte} from a .syx of DT1 messages."""
    mem = {}
    if not os.path.exists(path):
        return mem
    d = open(path, 'rb').read()
    i = 0
    while True:
        s = d.find(0xF0, i)
        if s < 0:
            break
        e = d.find(0xF7, s)
        m = d[s:e + 1]
        i = e + 1
        if len(m) > 14 and m[1] == 0x41 and list(m[3:7]) == MODEL and m[7] == 0x12:
            base = a2i(m[8:12])
            for k, x in enumerate(m[12:-2]):
                mem[base + k] = x
    return mem


def addr(*b):
    return a2i(b)


def byte(mem, a):
    return mem.get(a, 0)


def nib(mem, a, n):
    """n nibbles, high first (int2x4 / int4x4 / int8x4)."""
    v = 0
    for k in range(n):
        v = v * 16 + (mem.get(a + k, 0) & 0x0F)
    return v


def signed32(v):
    return v - (1 << 32) if v >= 1 << 31 else v


def text(mem, a, n=16):
    return ''.join(chr(mem.get(a + k, 32) or 32) for k in range(n))


CATEGORIES = ['IMPORT', 'BD', 'SD', 'TOM', 'RS', 'HC', 'CH/OH', 'CC/RC', 'PERC1', 'PERC2', 'PERC3', 'PERC4',
              'PERC5', 'FX/HIT', 'VOICE', 'SYNTH1', 'SYNTH2', 'BASS', 'SCALED', 'CHORD', 'OTHERS'] + \
             [f'USER{k:02d}' for k in range(1, 33)]


def tone_addr(t, area=0x30):
    return addr(area + t // 128, t % 128, 0, 0)


def main():
    args = sys.argv[1:]
    bdir = args[0]
    pdir = args[1] if len(args) > 2 else bdir
    what = args[-1]
    tones = load(os.path.join(bdir, 'tones.syx'))
    pcm = load(os.path.join(bdir, 'pcm.syx'))
    kits = load(os.path.join(bdir, 'kits.syx'))
    if what == 'tones':
        for t in range(1024):
            a = tone_addr(t)
            if a not in tones:
                continue
            cat = byte(tones, a + 0x10)
            print(f'{t:4d}  {text(tones, a)}  cat={cat:2d} {CATEGORIES[cat] if cat < len(CATEGORIES) else "?":7s} '
                  f'type={byte(tones, a + 0x11)} loop={byte(tones, a + 0x12)}')
    elif what == 'samples':
        for t in range(1024):
            a, p = tone_addr(t), tone_addr(t, 0x40)
            if nib(pcm, p + 0x10, 8) == 0:  # only user samples have PCM data here
                continue
            f = [signed32(nib(pcm, p + 8 * k, 8)) for k in range(7)]
            ids = [nib(pcm, p + 0x3E + 8 * k, 8) for k in range(4)]
            ch, gain = byte(pcm, p + 0x38), byte(pcm, p + 0x39)
            print(f'{t:4d}  {text(tones, a)}  type={byte(tones, a + 0x11)} loop={byte(tones, a + 0x12)} '
                  f'addr={f[0]:#x} addrR={f[1]:#x} size={f[2]} start={f[3]} end={f[4]} endmax={f[5]} '
                  f'fs={f[6]} ch={ch} gain={gain - 18:+d}dB id={" ".join(f"{x:08X}" for x in ids)}')
    elif what == 'kits':
        for k in range(128):
            b = addr(0x10, k, 0, 0)
            toneids = [nib(kits, b + addr(0, 0x10 + i, 0), 4) for i in range(11)]
            print(f'{k + 1:3d} {text(kits, b)} ' + ' '.join(f'{INST[i]}:{toneids[i]}' for i in range(11)))
    elif what == 'usage':
        use = {}
        for k in range(128):
            b = addr(0x10, k, 0, 0)
            for i in range(11):
                t = nib(kits, b + addr(0, 0x10 + i, 0), 4)
                use.setdefault(t, []).append(f'{k + 1}:{INST[i]}')
        for t in sorted(use):
            if nib(pcm, tone_addr(t, 0x40) + 0x10, 8):  # a user sample: its PCM size is set
                print(f'{t:4d} {text(tones, tone_addr(t))} {" ".join(use[t])}')
    elif what == 'patterns':
        pats = load(os.path.join(pdir, 'patterns.syx'))
        for p in range(128):
            b = addr(0x20 + p // 8, (p % 8) * 16, 0, 0)
            print(f'{p + 1:3d} {text(pats, b)} tempo={nib(pats, b + 0x10, 4) / 10:.1f} kit={nib(pats, b + 0x14, 2)} '
                  f'kitref={byte(pats, b + addr(0, 1, 6))}')
    elif what == 'sys':
        s = load(os.path.join(bdir, 'sys.syx'))
        for a in sorted(s):
            pass
        print(' '.join(f'{s.get(k, 0):02X}' for k in range(0x30)))
        print('categories:', [text(s, addr(0, 1, 0, 0) + 16 * k).strip() for k in range(64)])


if __name__ == '__main__':
    main()
