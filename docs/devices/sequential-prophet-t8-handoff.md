# Prophet-T8: handoff (2026-12-08, model 6 of intdocs/SEQUENTIAL_PLAN.md)

No unit. Sources (all in `re/sequential/prophet-t8/`, not in git):
- ROMs from `z:\firmwares\SCI Prophet T8 v3.6.zip`: `fw/t8main36.bin` (MAIN, 2764, the Z80), `fw/t8final36.bin`
  (MSB / LSB 2732 pair interleaved, MSB first: the Z8002 "Final" processor); the diagnostic ROM in `fw/diag`.
- Ghidra project `ghidra/t8` (z80:LE:16), seeding script `ghscripts/T8Seed.java`, listing `t8.lst`.
- Documents: `docs/operation_djvu.txt` (Operation Manual CM1008B, archive.org OCR), `docs/service_djvu.txt` (Technical
  Manual TM1008A), `docs/aemit_t8.txt` (Sequential's "Prophet-T8 MIDI Implementation", document MIDI-9, 1983, from
  the Wayback Machine copy of users.skynet.be/aemit/seq/t8.html): the 32-byte program bit map. The MIDIGUIDE (MG 1008)
  the manuals cite for the 3.5 / 3.6 MIDI additions was not found.

## Found

- MIDI (Z80 parser 0x1324, a coroutine resumed from (0x6111); bytes from the NMI ring via 0x1F23): notes, channel
  pressure, pitch bend, program change (taken only when RECORD + 1 enabled it: 0x6086 bit 0), CC 1 (mod wheel, 0x6133
  bit 2), CC 64, CC 122 (local), 124-127 (modes: 0x6115), F8 / FA / FC (sequencer clock, 3.5+), F6 (tune, 0x1EA9).
- SysEx (0x1525): `F0 01 00 pp` request, `F0 01 03 pp` + 64 nibbles (low first) program dump / store (32 bytes at
  0x2000 + 32 pp, 0x4000 for 64-127: 0x1615; OUT (4) 4 / 0 around the write), `F0 01 07 nn` + 4 nibbles a word at
  0xE5A0 + 2 nn (read by the Z8002 at C5A0: the temperament?), `F0 01 7F` (0x6133 bits 6 / 7).
- The current programs: left at 0xE040, right at 0xE0C0 (shared RAM, E000-E7FF = the Z8002's C000).
- Programs: L11-L88 = 0-63, R11-R88 = 64-127; program changes 0-63 left, 64-127 right.
- The Z8002 has no Ghidra processor: the zero points of the bipolar knobs (filter env amount, pressure amount, the two
  velocity ENV PEAK knobs) and the temperament table's size are not read.

## Done (2026-12-08)

- The editor (registered), docs/devices/sequential-prophet-t8.md, tests/sequential-prophet-t8.test.js, levels (MISSING:
  the temperament message, a hardware check).
- The board model runs the MAIN OS through its main loop: the Final processor's boot routine (Z8002 image
  0x13E2-0x14ED to E780), every handshake flag (E054 bits 0 / 1 / 3 / 5, E055 bits 1 / 2, E061 bit 4), the panel idle
  (port 2 = 0), the 2651's TxRDY only with TxEN.
- tools/sequential/check_t8.mjs: stores 10 / 10, requests 10 / 10, program changes expand on both sides, 67 / 67
  controls each change only their own place in the expanded table; found from it: the bipolar centres (Poly-Mod
  Filter Env and Pressure amount 64, the velocity ENV PEAK knobs 32) and that the filter's envelope amount is not
  bipolar. The split key is a key number 0-75 = MIDI note - 33 (0x1483 / 0x0C3A).

## Left

- The temperament (F0 01 07 nn): read by the Z8002 at C5A0 (LD R2, C5A0(R3) at 0x1A2 of the interleaved image); a
  Z8000 disassembler would give its size and units.
- A hardware check.
