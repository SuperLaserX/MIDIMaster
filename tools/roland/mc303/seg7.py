"""Decode the MC-303 OS's 7-segment display codes (active low: bit 0 = a ... bit 6 = g, bit 7 = dp).

The OS font (FA19C7: 0-9, A b C d E F G H J L N O P q r t U y) and the other shapes found in its
strings. `text(codes)` gives the readable form; unknown shapes print as [xx].

  python -I tools/roland/mc303/seg7.py re/roland/mc303/fw/prog103.bin FA2700 FA2A00   (dump a range)
"""
import sys

BASE = 0xF80000

# segment code -> character (the font's own 28, then other shapes seen in the strings)
FONT = {
    0xC0: '0', 0xF9: '1', 0xA4: '2', 0xB0: '3', 0x99: '4', 0x92: '5', 0x82: '6', 0xF8: '7',
    0x80: '8', 0x90: '9', 0x88: 'A', 0x83: 'b', 0xC6: 'C', 0xA1: 'd', 0x86: 'E', 0x8E: 'F',
    0xC2: 'G', 0x89: 'H', 0xE1: 'J', 0xC7: 'L', 0xC8: 'N', 0x8C: 'P', 0x98: 'q', 0xAF: 'r',
    0x87: 't', 0xC1: 'U', 0x91: 'y',
    # shapes outside the font table
    0xFF: ' ', 0xBF: '-', 0xF7: '_', 0xFE: '^', 0xA7: 'c', 0xAB: 'n', 0xA3: 'o', 0xE3: 'u',
    0x8B: 'h', 0xFB: 'i', 0xCF: 'I', 0xB7: '=', 0x9C: 'o^', 0x8F: 'r^', 0x86 & 0x7F: 'E.',
    0x7F: '.',
}


def ch(c):
    if c in FONT:
        return FONT[c]
    if c & 0x80 == 0 and (c | 0x80) in FONT:  # decimal point lit
        return FONT[c | 0x80] + '.'
    return '[%02X]' % c


def text(codes):
    return ''.join(ch(c) for c in codes)


def main():
    d = open(sys.argv[1], 'rb').read()
    a, b = int(sys.argv[2], 16), int(sys.argv[3], 16)
    for p in range(a, b, 16):
        row = d[p - BASE:p - BASE + 16]
        print('%06X  %s  |%s|' % (p, ' '.join('%02X' % x for x in row), text(row)))


if __name__ == '__main__':
    main()
