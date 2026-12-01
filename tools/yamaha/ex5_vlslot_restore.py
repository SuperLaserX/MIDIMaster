"""Put a user VL voice back exactly (VL257-272, 57 31 00 nn) from a backup file.

  python -I tools/yamaha/ex5_vlslot_restore.py BACKUP.syx [SOURCE_WAVE]

Measured on an EX5 (2026-11-30): the unit stores a user VL voice in a canonical form of its own (reserve bytes
61 / 69 become 01, the breakpoint bytes of some groups are rewritten); the result depends only on the data (the
same input always gives the same bytes, and storing the result again changes nothing), not on the loaded VL wave.
The factory "InitVL" in the user slots is not in that form, so it cannot be stored back byte for byte; a backup
the unit itself wrote by a store can. The tool still loads SOURCE_WAVE into Pre1 077 first (the earlier theory
that the breakpoints come from the loaded wave), then stores and compares.
"""
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ex5live as X  # noqa: E402

f = sys.argv[1]
src = int(sys.argv[2]) if len(sys.argv) > 2 else 256
m = list(open(f, 'rb').read())
addr = tuple(m[6:9])
data = m[9:-2]
mi, mo = X.open_ports()
for x in ([0xB0, 0, 63], [0xB0, 32, 0], [0xC0, 76]):
    mo.send_message(x)
    time.sleep(0.05)
time.sleep(1.0)
mo.send_message(X.pchange(0x5B, (0x60, 0, 3), src, 3))
time.sleep(1.0)
eb = X.read_vl(mi, mo)
print('VL edit buffer after loading wave', src + 1, ':', bytes(eb[9:19]), 'equal to the backup data' if eb[9:-2] == data else 'differs from the backup data')
mo.send_message(X.bulk(0x57, addr, data))
time.sleep(len(m) / 3125 + 0.6)
v = X.read_vl(mi, mo, addr)
d = [(i, data[i], v[9 + i]) for i in range(len(data)) if v[9 + i] != data[i]]
print('slot', ' '.join(f'{x:02X}' for x in addr), 'identical to the backup' if not d else f'{len(d)} bytes differ {d[:8]}')
