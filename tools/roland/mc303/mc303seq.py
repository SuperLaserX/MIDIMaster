"""MC-303 sequencer probe (queue row 56): read one sequencer block with RQ1 and then the 48 bulk, to see which sound
module settings the read loaded (the unit loads a pattern's part settings while it sends them). Only RQ1s; put the
sound module back afterwards with mc303live.py restore <backup>/sm_all.syx. See docs/devices/roland-mc303.md.

  python -I tools/roland/mc303/mc303seq.py load "10 00 00 00" "00 00 00 0D" out.json
      RQ1 the block, then the 48 bulk; out.json: { request, reply: [[addr, data]], blocks: 16 x 112 (bulk order) }
  python -I tools/roland/mc303/mc303seq.py read "10 01 67 00" "00 00 00 0D"
      RQ1 only: print the DT1s that came back

Options: --port "MIDI (OCTA-CAPTURE)" --dev 10.
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import mc303probe as P  # noqa: E402


def main():
    cmd = P.ARGS[0]
    mi, mo = P.open_ports()
    try:
        addr, size = P.hx(P.ARGS[1]), P.hx(P.ARGS[2])
        got = P.request(mi, mo, addr, size, first=2.0, quiet=0.8)
        reply = [[' '.join('%02X' % x for x in a), ' '.join('%02X' % x for x in d)] for a, d in got]
        for a, d in reply[:12]:
            print(a, '|', d)
        if cmd == 'load':
            _, buf = P.bulk(mi, mo, '00 48 00 00', '00 00 1D 10')
            base = P.a2i([0, 0x48, 0, 0])
            blocks = [[(buf.get(base + 0x90 + n * 0xE0 + 2 * k, 0) << 4) | buf.get(base + 0x90 + n * 0xE0 + 2 * k + 1, 0)
                       for k in range(112)] for n in range(16)]
            sys1 = [(buf.get(base + 2 * k, 0) << 4) | buf.get(base + 2 * k + 1, 0) for k in range(8)]
            sys2 = [(buf.get(base + 0x10 + 2 * k, 0) << 4) | buf.get(base + 0x10 + 2 * k + 1, 0) for k in range(128)]
            with open(P.ARGS[3], 'w') as f:
                json.dump({'request': [P.ARGS[1], P.ARGS[2]], 'reply': reply, 'blocks': blocks, 'sys1': sys1, 'sys2': sys2}, f)
            print('saved', P.ARGS[3])
    finally:
        mi.close_port()
        mo.close_port()


if __name__ == '__main__':
    main()
