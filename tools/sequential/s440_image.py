# Sequential Circuits Studio 440 OS images from the firmware archives (unzipped into re/sequential/studio440/<version>/).
# The 68000 OS is two 64 KB EPROMs: the high bytes (even addresses, "msb") and the low bytes (odd addresses, "lsb").
#   v2.10: both EPROMs (440msb210.bin, 440lsb210.bin)                       -> work/s440_v210.bin (128 KB)
#   v2.30: only the even EPROM was published ("Studio 440 v230.bin"); the source tree's CODE.IMG (the unreleased
#          2.21 archive, its CHANGES end with "i called this version 2.30") is the whole image: its even bytes equal
#          that EPROM's except the unused exception vectors 0x30-0x33 and 0xC0-0xFF (0 in CODE.IMG, FF in the EPROM)
#          -> work/s440_v230.bin (CODE.IMG with the EPROM's even bytes, FF-padded to 128 KB)
#   v2.20: only the odd EPROM was published (not runnable alone)            -> work/s440_v220_odd.bin (a copy)
# usage: python -I tools/sequential/s440_image.py re/sequential/studio440
import os
import sys

root = sys.argv[1]
work = os.path.join(root, 'work')
os.makedirs(work, exist_ok=True)
rd = lambda *p: open(os.path.join(root, *p), 'rb').read()

msb, lsb = rd('v210', '440msb210.bin'), rd('v210', '440lsb210.bin')
v210 = bytes(b for pair in zip(msb, lsb) for b in pair)
open(os.path.join(work, 's440_v210.bin'), 'wb').write(v210)

img = bytearray(rd('src221', 'studio440_os', 'CODE.IMG'))
even = rd('v230', 'Sequential Circuits Studio 440 v230.bin')
img += b'\xff' * (0x20000 - len(img))
diff = [i for i in range(0, len(even)) if img[2 * i] != even[i]]
assert all(2 * i in range(0x30, 0x34) or 2 * i in range(0xC0, 0x100) or 2 * i >= 0x1F034 for i in diff), diff[:20]
img[0::2] = even
open(os.path.join(work, 's440_v230.bin'), 'wb').write(bytes(img))

open(os.path.join(work, 's440_v220_odd.bin'), 'wb').write(rd('v220', 'Sequential Circuits Studio 440 v220.bin'))
print('v2.10 reset', v210[4:8].hex(), 'v2.30 reset', img[4:8].hex(), 'even bytes differing from CODE.IMG:', len(diff))
