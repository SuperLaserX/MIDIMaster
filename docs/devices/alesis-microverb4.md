# Alesis Microverb 4: MIDI implementation from the C4C v1.02 firmware

Source: `alesis_microverb-4.zip` (`alesis_microverb4_c4c_v1-02.bin`, 64 KB, 8051 code, sticker
2-31-0066 C4C V1.02 10/31/95). The zip also holds the C4 v1.01 image (for the M4 DSP board); its SysEx
code is the same at other addresses (header check 0xB76B). All addresses below are in the C4C v1.02
image. Editor: `js/devices/defs/alesis-microverb4.js`; tables (`alesis-microverb4-fw.js`) from
`tools/alesis/microverb4_fw.py`, which reads the descriptors and runs each configuration's Edit A /
Edit B display routine in the 8051 emulator (`tools/alesis/i8051.py`):

    python -I tools/alesis/microverb4_fw.py "<image .bin>" > js/devices/defs/alesis-microverb4-fw.js

**Not checked on hardware** (no Microverb 4 is connected). The editor was validated in an emulator of its own
firmware, C4C v1.02 and C4 v1.01: each image runs in an 8031 emulator with its serial EEPROM, and every
message the editor sends goes through the unit's own MIDI receiver (see "Emulator check" below).

## What a program is

The Microverb 4 runs the Wedge / MIDIVerb 4 effects (32 configurations with 16 parameters, descriptors
of 128 bytes at 0x3000, the MIDIVerb 4's 144-byte page records) but has a 3-digit LED and two edit
knobs. Programs:

- 100 presets: 26-byte ROM programs at 0xC2A2 (position, configuration, 8-character name, 16 parameters;
  the names never appear on the LED), with their Edit A / Edit B values at 0xC0A2 (read on recall, 0xBC0F).
- 100 user programs, two bytes each in a serial EEPROM (read 0xAD34, write 0xAD58): Edit A with bit 7 =
  "builds on the user bank's own factory program" and Edit B. User program n always builds on preset n
  (bit 7 clear, table 0xC2A2) or on factory program n (bit 7 set, the 26-byte programs at 0xCFA2; 0xBA75).
  A reset writes the table at 0xC1A2 into the EEPROM (0xBAAF).

Edit A and Edit B of a configuration: descriptor bytes +10h / +11h are their maxima; the routines at
+36h / +38h show the value (a display routine of the parameter, LED in IRAM 7Eh/7Dh/7Ch, bit 7 = decimal
point, digit font 0xAF7E) and then jump into the DSP routine (table +40h) of the parameter they drive.
The generator follows that jump to name the knob (REVERB DECAY TIME, INPUT LOWPASS FILTER, CHORUS RATE,
DELAY TIME...). On MULTI TAP DELAY, Edit A addresses the three tap times together (MOV R0,#D6h+i at 0x6731).
Values are listed as the LED shows them (1.97 ... 135 for a hall decay, 059 ... OFF for the filter, -12 ...
12 semitones, SLo / FSt); the LED has no unit marks.

## SysEx

`F0 00 00 0E 12 <dd> <op> ... F7`, header check 0xB6C5, dispatch 0xB72E (jump table 0xB74D). `<dd>` must
equal 1Dh (the MIDI channel - 1) unless Omni is on (bit 2F.1).

| Op | Message | Handling |
|---|---|---|
| 00 | `00 n A B base` | Current program (0xB972): user program n (26h = n + 80h) with Edit A, Edit B and base bit; applied at once |
| 01 | `01 (A B base) x 100` | Every user program (0xB9C0), each checked as below |
| 02 | `02 n A B base` | User program n (0xB9DF) |
| 03 | `03` | Store the current program into its user number (0xB9F7 -> 0xBC4B) |
| 40 / 41 / 7F | request | Current program, user programs, both (0xB865) |
| 42 n | request | Read but answered by nothing (0xB759 passes 2, not the number, to the transmitter) |

A program is refused unless Edit A <= +10h and Edit B <= +11h of the configuration it builds on (0xBA1A); in an 01
message the programs before a refused one are already written. Opcode 00 is not checked: the editor limits Edit
A / B first. Identity reply (0xB7A5): `F0 7E dd 06 02 00 00 0E 00 00 12 00 01 00 02 00 F7` (C4 v1.01: `... 01 00
F7`), but as on the Wedge only to a request with one byte more before F7 (`F0 7E 7F 06 01 00 F7`); the standard
request gets no answer (found in the emulator).

The receive ring is 24 bytes of internal RAM (52h-69h; 22 bytes, 52h-67h, in C4 v1.01), and writing a user
program takes two serial EEPROM writes, each sent bit by bit and polled until the EEPROM has finished. The
unit cannot keep up with an 01 message at MIDI speed: in the emulator the ring overflows (the serial interrupt
sets 2E.6 at 0x0061 and drops the message) after about 9 programs even with no EEPROM write time at all, after
1 with 5 ms. So the editor never sends 01: a dump sent back from the Branch Library goes as one 02 message per
user program (def.rewriteOnSend), and def.gapAfter leaves 20 ms after each 02 / 03 for its two EEPROM writes
(the 24C02 type's slowest write cycle is 10 ms).

The Microverb 4 echoes everything it receives to MIDI Out (soft thru, bit 2F.0, on after a reset); the
editor's reads ignore the echoes of its own messages. Program change selects
0-99 in the current bank; Controller 0 picks the bank (0 = Preset, 1-127 = User, 0xB50F). CC 124 / 125:
Omni off / on. No global settings travel over MIDI.

## Editor

One object, the current program (IRAM 26h: number, bit 7 = user bank; 13h Edit A, 12h Edit B, bit 2F.6 the base; 25h
in C4 v1.01): program number, which ROM program it builds on (preset or user factory),
the configuration (read-only, from that program) and Edit A / Edit B with their LED texts. Slots: the 100
user programs (read with the 41h dump, written with opcode 02; a program stored into slot n builds on
program n) and the 100 presets (from the ROM tables).

## Head Library

Patch kind `effect`. The translator writes Edit A / B into the parameter they drive (when the knob's range
is that parameter's) and runs the Wedge-family translator over the 26-byte program; Microverb 4 to
Microverb 4 is exact (`extra.program`). From another model it finds the first preset whose configuration
holds the wanted effects and sets Edit A / B from the wanted amounts; everything else is the preset's.

## Emulator check

No Microverb 4 is connected, so the check that stands in for a hardware check runs its own firmware in the
8031 emulator of `tools/alesis/emu/` (see `docs/devices/alesis-wedge.md`, "Emulator check", for the tools).
The board (`units.mjs`): no external RAM (an 8032: variables and the receive ring in internal RAM), DSP
registers 9000-900F (900E status as on the MIDIVerb 4), the LED latch 8000, and a 24C02-type serial EEPROM
(`I2cEeprom`: start, stop, acknowledge, a write cycle of 5 ms during which it acknowledges nothing) on P3.5 /
P3.4 (C4C) or P1.1 / P1.0 (C4, whose two knobs also go through a ramp converter at latch 00xx, P3.2-P3.4). Both
images boot from reset with an empty EEPROM: their own reset writes the user programs and the BE BA marker.

    node tools/alesis/emu/check_editor.mjs [--quick] microverb4 microverb4c4   (about 5 s each)

What it checked, on C4C v1.02 and on C4 v1.01 (19 checks each, all equal):
- every request (40h, 41h, 7Fh) answered with the messages and lengths the editor reads (12 and 308 bytes);
  42h n answered by nothing;
- the user programs after a reset equal the editor's user factory table; the 41h dump as the slots read it
  equals the EEPROM;
- the current program read equals the internal RAM; every program number 00-99 with both bases, Edit A and
  Edit B at both ends of their ranges (800 changes, each sent as the editor does: 00 n A B base), read back
  and in the internal RAM;
- Send current program then Store (03) into user 00 and 99; slot Store (02 n) into user 00, 01, 98, 99; each
  read back from the 41h dump and from the EEPROM; a program with Edit A above its maximum refused;
- Play: CC 0 + program change for presets and user programs; all 100 presets recalled on the unit have the
  number and Edit A / B of the editor's PRESET_AB;
- channel and Omni (CC 125 / 124);
- the complete dump (7Fh): 2 messages, 101 library items each parsed; the 01 message sent back as it is
  overflows the receive ring (above); sent back as the Branch Library does (00 and 100 x 02 n, paced by
  minGap and def.gapAfter, not waiting for the unit) with EEPROM write cycles of 5 ms and of 10 ms: a second
  dump equal to the first byte for byte, no overflow.

Found and fixed with it: the 01 overflow (def.rewriteOnSend, def.gapAfter), the identity request (the
definition's simulator now answers as the firmware does).

## Unverified

Everything on hardware; the EEPROM's real write time (the check covers 5 and 10 ms); whether the LED shows the
preset and user values exactly as emulated (no unit marks are lit by these routines).

## Generator (queue row 62)

Not switched on: a program here is a preset number and two knob offsets (Edit A, Edit B); there is nothing to breed.
