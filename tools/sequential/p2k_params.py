"""The Prophet 2000 / 2002 OS's parameter matrix tables (66 entries, one per matrix position, 4 rows x 16 columns
plus two hidden ones), printed one row per parameter with the panel name. Tables found in v4.3B: three byte tables at
T0 (D92C), T0+66, T0+132 and the word tables right after them: value address / handler, display routine (two halves),
the 7-segment text list, the EXECUTE handler. Read only.

Usage: python -I tools/sequential/p2k_params.py ROM [T0]
"""
import sys
sys.path.insert(0, __file__.rsplit('\\', 1)[0].rsplit('/', 1)[0])
from p2k_seg7 import text

NAMES = [
    'SOUND NUMBER', 'RECORD SAMPLE', 'SIZE', 'RATE', 'START', 'END', 'RECOVER MEMORY', 'DELETE', 'TUNE SAMPLE',
    'SUSTAIN START', 'SUSTAIN END', 'RELEASE START', 'RELEASE END', 'LOOP MODE', 'COMBINE SAMPLES', 'COPY/APPEND',
    'MAP NUMBER', 'BUILD KEYBOARD MAP', 'RELATIVE MIX', 'DYNAMIC ALLOCATION', 'SELECT MAPS', 'KEYBOARD MODE',
    'VELOCITY THRESHOLD', 'SPLIT POINT', 'TRANSPOSE', 'MIDI MODES', 'MIDI CHANNEL', 'MIDI OPTIONS', 'MASTER TUNE',
    'PITCH WHEEL RANGE', 'REVERSE SAMPLE', 'VELOCITY SAMPLE START POINT',
    'FILTER CUT-OFF', 'FILTER RESONANCE', 'FILTER KEYBOARD TRACK', 'FILTER ENVELOPE AMOUNT', 'FILTER ATTACK',
    'FILTER DECAY', 'FILTER SUSTAIN', 'FILTER RELEASE', 'AMP ATTACK', 'AMP DECAY', 'AMP SUSTAIN', 'AMP RELEASE',
    'VEL ATTACK RATE', 'VEL RELEASE RATE', 'VEL FILTER PEAK', 'VEL AMPLIFIER PEAK',
    'STACK NUMBER OF VOICES', 'STACK DELAY', 'STACK DETUNE', 'LFO RATE', 'LFO INITIAL AMOUNT', 'LFO VELOCITY AMOUNT',
    'LFO VIBRATO', 'LFO FILTER', 'LFO AMP', 'ARP MODE', 'ARP NUMBER OF OCTAVES', 'ARP REPEATS PER KEY', 'ARP RATE',
    'ARP TRANSPOSE', 'ARP SPLIT POINT', 'LOAD ONE SOUND', '(64)', '(65)',
]

rom = open(sys.argv[1], 'rb').read()
T0 = int(sys.argv[2], 16) if len(sys.argv) > 2 else 0xD92C
N = 66


def b(a):
    return rom[a - 0x8000]


def w(a):
    return b(a) << 8 | b(a + 1)


tb = [T0 + k * N for k in range(3)]
tw = [T0 + 3 * N + k * 2 * N for k in range(6)]
print('byte tables %s, word tables %s' % (' '.join('%04X' % t for t in tb), ' '.join('%04X' % t for t in tw)))
for p in range(N):
    bs = ' '.join('%02X' % b(t + p) for t in tb)
    ws = ' '.join('%04X' % w(t + 2 * p) for t in tw)
    tl = w(tw[4] + 2 * p)
    print('%2d %-28s %s | %s | %s' % (p, NAMES[p], bs, ws, text(rom[tl - 0x8000:tl - 0x8000 + 2])))
