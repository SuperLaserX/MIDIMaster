# Sequential Circuits Prophet VS

Eight-voice vector synthesizer (1986): four digital wave oscillators (128 waves: 96 in ROM, 32 user waves) mixed by
the joystick and a five-point mix envelope, analog low-pass filters, filter and amp envelopes with loops, two LFOs, a
modulation matrix (7 sources, 49 routings), chorus, arpeggiator, split and double modes; 100 programs, cartridge.
Editor: `js/devices/defs/sequential-prophet-vs.js` (catalog id `sequential-prophetvs`), the format in
`sequential-prophet-vs-format.js`. No unit: checked by running its own OS in an emulator (below), not on hardware.

## Sources

- The v1.2 OS (`z:\firmwares\Sequential Circuits (SCI) Prophet VS v1.2 [High and Low].zip`, two 32 KB EPROMs
  interleaved into a 68000 image): `re/sequential/prophet-vs/fw/vs12.bin`, headless Ghidra listing `vs.lst`, strings
  `strings.txt`. Working notes: `docs/devices/sequential-prophet-vs-handoff.md`.
- Vector Surgeon (a Java VS editor, source in `d:\midi\vectorsurgeon-src`): its parameter list (order, widths), wave
  names and the factory banks (`re/sequential/prophet-vs/patches/`). Everything used from it was checked against the
  ROM or the running OS.

## MIDI

The whole implementation of the v1.2 OS, from a second pass through its parser (0x4A54; channel messages 0x5986,
system 0x5994, controllers 0x4FD2) and its senders (2026-12-08). The global settings (receive mode, channels, the five
MIDI options, arpeggiator channel, overflow, local, pitch wheel range, tune, transpose) are set on the panel only:
no message reads or writes them.

| Received | Meaning |
|---|---|
| `F0 01 00 pp F7` | request: pp < 100 a program, 100 or more all 100, `7F` the 32 user waves (from the memory selected: internal or the cartridge) |
| `F0 01 0A pp <data> F7` | a dump; each 16-bit word as 4 nibbles, high first. pp < 100: one program (82 bytes) **stored into internal slot pp** (select it to hear it); 100-126: all 100 programs; `7F`: the user waves |
| `F0 01 7E F7` | sets the five MIDI options (wheels, programs, pressure, joystick, parameters) to TRANSMIT+RECEIVE |
| `F0 01 7A nn F7` | switches a latch (0xFFE400 bit 4 when nn = 8) and resets the UART: not used by the editor |
| `F0 7E cc 01 nn ...` | Sample Dump header for user wave nn (0-31; others ignored); the bits give 2, 3 or 4 bytes a sample |
| `F0 7E cc 02 pp ...` | Sample Dump packets: 128 samples read across them, the checksum not checked, no handshake; after the last sample the VS sends `F0 7E cc 7D pp F7` |
| `F0 7E cc 03 nn ...` | Sample Dump request: the VS sends wave nn (below) |
| Note on / off, poly pressure, channel pressure, pitch bend | played (pressure and wheels as the MIDI options allow) |
| Program change | 0-99 select a program; 126 selects the cartridge (when one is in), 127 the internal memory (0x5378; MIDI PROGRAMS on) |
| CC 1, 4 | modulation (wheels option) |
| CC 2, 3 | taken as pressure |
| CC 6, 38, 98, 99 | parameter changes (below) |
| CC 7 | volume |
| CC 10 / 42 | a voice's pan (14 bits) |
| CC 16 / 48, 17 / 49 | the joystick X and Y (joystick option) |
| CC 31 | per voice (multi mode) |
| CC 64, 69 | sustain, hold |
| CC 122, 123 | local control, all notes off |
| F8, FA, FB, FC | clock, start, continue, stop: the arpeggiator |

| Sent | When |
|---|---|
| Notes, pitch bend, channel pressure | played (left and right channels of a split: 0xB813 / 0xB815) |
| Program change | a program selected; 126 or 127 when the memory is switched |
| CC 1, CC 16 / 17 | the mod wheel, the joystick |
| CC 98, 99, 38, 6 | every panel edit, with MIDI PARAMETERS on transmit (0x56FC): the same messages it takes |
| `F0 01 0A pp ...` | PROGRAM DUMP on the panel, or the answer to a request |
| `F0 7E cc 01 ...` + 3 packets | the answer to a Sample Dump request: the header (12 bits, length 255), about half a second later three packets of 60 samples with checksum 0, no handshake; the first 128 samples are the wave. Waves 0-31 come from the selected memory; for 32-127 the OS reads program ROM (0xA0C0 + 192 n), not the ROM waves, so only 0-31 are useful |

Parameter changes (with MIDI PARAMETERS on): CC 98 = the parameter (0-101), CC 99 = 0 (for a routing switch: CC 99 =
1 and CC 98 = source × 16 + destination), CC 38 = the data's low bit in bit 6, CC 6 = its high 7 bits. The OS treats
the 8-bit value v as its data slider: the field becomes floor(v × N / 256), minus N / 2 for bipolar fields (0x3A44);
a routing switch turns on when v ≥ 128. Not taken by NRPN: the split point and the arpeggiator rate (set on the unit
by a key and the rate control) and the chorus switches; they travel with the whole program. **In Single mode the link
program's NRPN restarts the unit** (its handler calls a callback twice and the first call leaves A6 at 0; the
emulator shows the jump to 0): the editor sends the link program, double detune and double delay only in a split or
double program.

## The program (82 bytes)

116 fields MSB-first, 647 bits, in the widths of the table at 0x48F6 (the unpacker 0x3E22 fills the edit buffer at
0xFFC000 a byte per field): the 102 parameters in their NRPN order, then the seven routing rows as byte pairs (bit k
of a row = its k-th destination). Signed: the mix envelope's X / Y levels, the voice pans, the pressure / velocity /
keyboard / filter envelope amounts.

Ranges and value texts were read off the VS's own display while it ran in the emulator: every parameter selected by
NRPN and swept through the data values (`tools/sequential/vs_params.py`, `re/sequential/prophet-vs/params.json`):
waves 0-127 (WAVE#), coarse 0-24 and fine 0-99 (FREQUENCY xx.yy), LFO shapes TRIANGLE / SQUARE / SAWTOOTH / RAMP /
RANDOM, loops OFF / 0→3 / 1→3 / 2→3 / 0↔3 / 1↔3 / 2↔3 (the LCD's arrow characters), repeats C / 1-7, mix X / Y -64..63
(the display shows the resulting A / B / C / D mix), double detune 0-31, double delay 0-508 ms, unison OFF / detune
1-7, pans -63..+63, amounts 0-99 and -99..+99, the arpeggiator's lists, the split point as a note (C3 = 60), keyboard
mode 0 Single, 1 Split, 2 Double (0x35D8 / 0x21C0; no display text). The editor's ranges are the fields' own: some
factory programs hold values the panel cannot set (amp levels of 121, a chorus depth of 106); list codes beyond a list
(arpeggiator scan 7...) stay in the edit buffer after a program change and show as the list's first entry.

## Editor

Everything Vector Surgeon does (its source: `d:\midi\vectorsurgeon-src`), with the TG33 Vector page's controls
where they fit:

- Program: every parameter and routing switch (switches as lit buttons), panel groups by section; the name as a text
  box (8 characters of A-Z, 1-5, space); live NRPN changes (after `F0 01 7E F7`); Send writes program 99 and selects
  it; 100 slots (Edit, Store, Play, names); the Branch Library's complete dump (the bank and the user waves).
- Cartridge: a read-only bank of slots (and a choice on the Bank page): program change 126 selects the cartridge, the
  request answers from it, 127 selects the internal memory again. MIDI cannot write a cartridge (dumps always go to
  the internal memory, 0x4BF6); without a cartridge in, the VS ignores 126 and answers with its internal programs.
- Envelope graphs for the amp and filter envelopes (rates drawn as times, as Vector Surgeon does: higher is longer);
  the mix envelope on the joystick square as the TG33 draws a vector (points dragged, the loop drawn, A / B / C / D
  meters and a table of each point's mix as the VS shows it, the TG33's tools: reverse, mirror, rotate, shrink, grow,
  shapes, centre).
- Tools (Vector Surgeon's actions): amp / filter envelope as ADSR or AHDSR, centre the mix envelope, centre the pans,
  detune the oscillators, one wave for all four.
- The VS's own edits follow: its NRPN messages (MIDI PARAMETERS on transmit) and a PROGRAM DUMP land in the editor.
- Waves page: the 32 user waves as thumbnails and a drawing to draw on; WAV / AIFF / raw files imported as Vector
  Surgeon does (the whole file is one cycle: each of the 128 samples the average of its share), several at once into
  consecutive waves; shapes and edits; copy, paste, swap paste, drag to swap; one-cycle WAV export; Listen; all 32
  read, sent, saved and loaded; one wave read or sent by Sample Dump, which is how each change goes at once.
- Bank page: 100 programs read, sent, saved, loaded (a bank or single programs); copy, paste, swap paste, drag to swap;
  a program into the editor (double-click), the editor's program into a slot, one program stored on the VS.
- Vary page (Vector Surgeon's Vary window): 100 programs from the editor's program, each row changing one parameter
  in every copy: Random (min to max), Set, Copy from another parameter, Program number, Program number + 32; the meta
  parameter Wave sets all four waves; the result goes to the Bank page.
- Vector Surgeon's keyboard and control mapper are the Controllers and Input mappings pages; its NRPN order option is
  not needed (the OS takes the order it sends itself).
- Translator (family `sequential-prophet-vs`): the four oscillators (ROM sine / saw / square / noise by name, others
  as wavetables), the starting mix, filter, envelopes as rates and levels, LFOs, glide, unison, chorus; the whole
  program in `extra`.

## Checked in an emulator of its OS (no unit)

`tools/sequential/vs_emu.py` runs the v1.2 OS on Unicorn (M68000): ROM, RAM, the LCD (HD44780 at 0xFFE101 / 0xFFE103),
MIDI through the OS's receive and transmit rings. `tools/sequential/vs_check.py` with vectors made by the editor
(`tools/sequential/vs_vectors.mjs`), after the factory bank is loaded: 14 programs (6 factory, 8 random) are stored
byte for byte, answered with the editor's own messages, and after a program change sit in the edit buffer as the
editor's 116 fields; the bank request answers the 100 programs; 444 live changes (every parameter at both ends of its
range and between, every routing switch on and off) leave the editor's values; the name box sets the name; no link
change is made in Single mode. Results: `re/sequential/prophet-vs/check.json`. The waves (2026-12-08, `tools/sequential/vs_waves_check.py` with `vs_waves.mjs`): the 32-wave dump is
stored at 0xFFA008 byte for byte and the request answers it; a Sample Dump request answers each of the 32 waves as in RAM; a wave sent
by the editor's Sample Dump lands in its slot and nothing else changes (the emulator has no timer interrupt: the wait
counter 0xC792 is cleared by hand).

## Open

- The global settings are panel only (no message reads or writes them).
- The cartridge path is read from the ROM, not run: the emulator's cartridge probe finds none and clears the type
  (0xCE0E), so program change 126 is ignored there.
- A hardware check when a Prophet VS is connected.
