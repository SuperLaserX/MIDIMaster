"""Put a drum map back from a 49 bulk backup by single DT1s (41 m1-m8 rr): play note, assign group, pan, reverb, chorus
and the Rx. note off / on bits, the parameters the unit's 49 bulk carries (OS 1.03 leaves LEVEL out; see
docs/devices/roland-mc303.md "Stage 2 findings"). Only notes whose value differs from the unit's are sent.

  python -I tools/roland/mc303/drum_restore.py re/roland/mc303/backup/<name>/sm_drum_map1.syx 0
"""
import sys
import time

sys.path.insert(0, __file__.rsplit('drum_restore.py', 1)[0])
import mc303probe as P  # noqa: E402


def image(path):
    buf = {}
    for m in P.dt1s([x for x in split(open(path, 'rb').read())]):
        a = (m[0][2] << 7) | m[0][3]
        for i, x in enumerate(m[1]):
            buf[a + i] = x
    return buf


def split(b):
    out, cur = [], None
    for x in b:
        if x == 0xF0:
            cur = [x]
        elif cur is not None:
            cur.append(x)
            if x == 0xF7:
                out.append(cur)
                cur = None
    return out


def values(buf, m):
    base = (m << 4) << 7
    at = lambda i: (buf.get(base + 2 * i, 0) << 4) | buf.get(base + 2 * i + 1, 0)  # noqa: E731
    out = {}
    for j, k in enumerate([0, 2, 3, 4, 5]):
        for n in range(128):
            out[(k, n)] = at(j * 128 + n)
    for n in range(128):
        bits = at(5 * 128 + n)
        out[(6, n)] = bits & 1
        out[(7, n)] = (bits >> 1) & 1
    return out


def main():
    path, m = sys.argv[1], int(sys.argv[2])
    want = values(image(path), m)
    mi, mo = P.open_ports()
    try:
        _, buf = P.bulk(mi, mo, '00 49 %X0 00' % m, '00 00 0E 18')
        have = values({(a & 0x3FFF): v for a, v in buf.items()}, m)
        sent = 0
        for (k, n), v in sorted(want.items()):
            if have.get((k, n)) != v:
                mo.send_message(P.dt1([0, 0x41, (m << 4) | (k + 1), n], [v]))
                sent += 1
                time.sleep(0.03)
        print('MAP%d: %d values sent' % (m + 1, sent))
    finally:
        mi.close_port()
        mo.close_port()


if __name__ == '__main__':
    main()
