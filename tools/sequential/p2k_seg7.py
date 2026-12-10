"""7-segment texts of the Prophet 2000 / 2002 OS (two digits + a sign / "1" column; segments a-g = bits 0-6, bit 7 the
decimal point). Prints the bytes of a ROM range decoded as characters, two characters a value.

Usage: python -I tools/sequential/p2k_seg7.py ROM START END [width]
"""
import sys

SEG = {
    0x3f: '0', 0x06: '1', 0x5b: '2', 0x4f: '3', 0x66: '4', 0x6d: '5', 0x7d: '6', 0x07: '7', 0x7f: '8', 0x67: '9',
    0x6f: '9', 0x77: 'A', 0x7c: 'b', 0x39: 'C', 0x58: 'c', 0x5e: 'd', 0x79: 'E', 0x71: 'F', 0x3d: 'G', 0x76: 'H',
    0x74: 'h', 0x30: 'I', 0x10: 'i', 0x0e: 'J', 0x1e: 'J', 0x38: 'L', 0x54: 'n', 0x37: 'N', 0x5c: 'o', 0x73: 'P',
    0x67 | 0x80: '9.', 0x50: 'r', 0x78: 't', 0x3e: 'U', 0x1c: 'u', 0x6e: 'y', 0x40: '-', 0x00: ' ', 0x08: '_',
    0x01: '~', 0x48: '=', 0x63: 'o^', 0x33: 'M1', 0x27: 'M2', 0x61: '?', 0x46: '+', 0x31: 'r^', 0x35: 'm',
}


def ch(b):
    dot = '.' if b & 0x80 and b != 0xe7 else ''
    c = SEG.get(b & 0x7f if b != 0xe7 else b)
    return (c if c is not None else '[%02X]' % (b & 0x7f)) + dot


def text(bs):
    return ''.join(ch(b) for b in bs)


if __name__ == '__main__':
    rom = open(sys.argv[1], 'rb').read()
    a, e = int(sys.argv[2], 16), int(sys.argv[3], 16)
    wd = int(sys.argv[4]) if len(sys.argv) > 4 else 2
    while a < e:
        bs = rom[a - 0x8000:a - 0x8000 + wd]
        print('%04X %s  %s' % (a, ' '.join('%02X' % b for b in bs), text(bs)))
        a += wd
