# Sequential Circuits MAX

The Six-Trak's six-voice analog engine with a few panel switches and no programming controls (1984), set up over
MIDI: 100 programs (00-79 ROM presets, 80-99 user programs), the six voices on six channels in Multi mode, the
Six-Trak's two-sequence sequencer. Editor:
`js/devices/defs/sequential-max.js`, built on the Six-Trak's (`sequential-six-trak.js`, `trakDefinition(MODELS.max)`;
catalog id `sequential-max`). No unit: checked by running its own OS in an emulator, not on hardware.

## Sources

- The MAX 5 ROM (`z:\firmwares\Sequential Circuits MAX (5).zip`, a 16 KB Z80 image): `re/sequential/max/max5.bin`,
  headless Ghidra listing `re/sequential/max/max.lst`.
- The Six-Trak's analysis (`docs/devices/sequential-six-trak.md`): the MAX holds the same parameter map (0x38BE) and
  field widths (0x38E4), so its programs are the Six-Trak's 16 bytes.

## What differs from the Six-Trak

- SysEx (receiver 0x0ED6, sender 0x10B4): product **08** where the Six-Trak sends 05 (it takes both). `F0 01 00 pp F7`
  asks for any program (the ROM presets from ROM at 0x2BAA + 16 * pp, the user programs from 0x4480 + 16 * (pp - 80));
  `F0 01 08 pp ...` is stored only for pp 80-99 (`pp - 0x50 < 20`); a write to a ROM preset is ignored.
- The memory dump `F0 01 08 7F`: 0x45C0-0x47FF and 0x8000-0x87FF (2624 bytes): the sequencer memory (below).
- CCs (parameter n is CC n + 2, left-justified) are taken at once: no enable is needed (`F0 01 7E F7` is accepted
  too). The editor sends no enable to the MAX.
- A 37th parameter in its map (field 27, the edit buffer only: the unpacker reads 27 widths, so no program holds it).
- Hardware: the ACIA at C000-C003 (control, transmit, status, receive), a fixed RST 38h timer acknowledged on ports
  1E / 1F, oscillator tuning at power-up through port 1C, port 4 idle at 0; a cartridge is looked for at E080 (AA 55).

## MIDI modes and the six voices (both units)

Checked in the board model for the Six-Trak and the MAX: CC 125 omni on -> mode 0, CC 124 omni off / CC 127 poly ->
mode 3, CC 126 mono -> mode 4; `F0 01 7B ch F7` sets mode 4 with basic channel ch. In mode 4 voice n plays on
channel ch + n - 1 and a program change there loads that program into voice n only. The editor's Voices object
(MIDI mode, basic channel, a program per voice) is the MIDI channels page; the unit reports none of it.

## The sequencer memory (F0 01 08 7F)

The Six-Trak's sequencer (`docs/devices/sequential-six-trak.md`: 2-byte events [time | track, key << 2 | track],
`7F FC` 127 ticks, `<time> FF` the end; per sequence start, end, speed, six track programs, six track volumes) in
the MAX's RAM, without stacks:

| Address | Bytes | Meaning |
|---|---|---|
| 0x45C0 | 18 | sequence 1: start, end (event addresses), speed, program of each track (FF: not used), volume of each track |
| 0x45D2 | 18 | sequence 2: the same |
| 0x45E4-0x47FF, 0x8000-0x87FF | 2588 | the events of both sequences (1294), one ring: after 0x47FF the OS goes on at 0x8000, after 0x87FF back to 0x45E4 (0x29DE, 0x2A5E) |

The ROM holds a demo the OS copies in at a cold start (0x0119: 0x30AA -> 0x45C0 and 0x8000): two sequences, the
first running across the split. The speed control steps by 16 from 64 to 1024 and the display shows speed / 16 - 3
(1-61; 0x1237-0x1263); a tick is 256 / speed timer interrupts. The MAX's timer is fixed hardware and its period is
not in the ROM, so the editor shows times at the Six-Trak's rate (6.912 ms an interrupt): an estimate. The panel's
sequencer switches are matrix row 8 (port 10h low nibble, read on port 4): bit 0 plays (0x441F bit 2), bit 2 sets 0x441F bit
1 (recording, not run here), bit 5 selects sequence 2 (0x4073 bit 4 set: sequence 1); the voices' keys are at 0x40A0 + voice (key = note - 35, bit 7 the gate).

## Editor

As the Six-Trak's (`docs/devices/sequential-six-trak.md`), with two banks: ROM presets 00-79 (read, not written) and
User 80-99. The complete dump reads all 100 programs (two bank entries) and the memory. The Sequences page (the
Six-Trak's: piano roll, events, track programs and volumes, MIDI files in and out) shows the memory with
`MAX_SEQUENCES` (`sequential-six-trak.js`).

## Checked in an emulator of its OS (no unit)

`tools/sequential/sixtrak_board.mjs` (`Max`), `node tools/sequential/check_sixtrak.mjs re/sequential/max/max5.bin
re/sequential/max/check.json --max`: from reset, ten user programs written by the editor land in their slots byte for
byte and are answered with the editor's own messages; four ROM presets are answered from ROM and stay unchanged
after a write; the acknowledge; all 36 parameters' CCs (top and bottom) land in the edit buffer (72 / 72) without
an enable; Multi mode on basic channel 3 with a program per voice loads each voice's program (6 / 6). The board's
timer runs at 10 ms (an assumption: at 5 ms the voice update starved the main program). A short version runs in
`tests/sequential-six-trak.test.js` when the ROM is in `re/`.

`node tools/sequential/check_max_seq.mjs re/sequential/max/max5.bin`: the ROM's demo read with the editor's codec; an
editor-built memory (sequence 1 running across the split) kept after the load and restart and answered byte for
byte; both sequences played from the panel switches, every voice change at the editor's tick (within 3 ticks after
the median offset) and the loops at the editor's lengths (900.2 / 900, 239.9 / 240 ticks).

## Open

- The timer's period (the tempo in time): a hardware check when a MAX is connected.
