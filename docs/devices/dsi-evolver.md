# Dave Smith Instruments Evolver

Monophonic analog / digital desktop synth (2002; the Mono Evolver Keyboard uses the same program format): two analog
oscillators and two digital ones playing Prophet VS waveshapes, stereo analog low-pass filters and VCAs, feedback,
three delay taps, distortion and "hack", four LFOs, three envelopes, a four-track 16-step sequencer. 4 banks of 128
programs, 32 user waveshapes. Editor: `js/devices/defs/dsi-evolver.js` (catalog id `sequential-evolver`), the
Waveshapes page `dsi-evolver-waves.js`. Tag: Firmware Needed. No unit.

## Sources

- The Evolver Operation Manual 3.2a (July 2010; Wayback copy of davesmithinstruments.com) and the Poly Evolver
  Keyboard manual 1.4 (Key Mode's 24 values), `re/sequential/evolver/docs/`.
- The OS package `z:\firmwares\Sequential\Evolver\Evolver_OS+ReadMes.zip`: the DSP OS 3.4 / 3.5 (`F0 01 20 01 77`)
  and two factory sets (512 programs each; the keyboard set with names). The Main (PIC) OS that handles MIDI is
  upgraded by changing the chip and is not published.

## MIDI (`F0 01 20 01` + command)

| Command | Meaning |
|---|---|
| `01 pp lo hi` / `08 ss lo hi` / `09 nn lo hi` | a program parameter (0-127) / sequencer step (0-63) / main parameter (0-14), the value as two nibbles |
| `05 bb pp` / `06` / `0E` / `10 bb pp` / `0B nn` | requests: a program, the edit buffer, the main parameters, a program's name, a waveshape |
| `02 bb pp <220>` / `03 <220>` | a program (stored) / the edit buffer: 192 bytes packed MS bit (128 parameters, 64 steps) |
| `11 bb pp <16>` | a program's name (ASCII) |
| `0A nn <293>` | a waveshape: 128 16-bit words, LS byte first, packed (97-128 can be written) |
| `0F <32 nibbles>` | the 16 main parameters (sent only) |
| `12` / `04` / `13` / `14` | Start / Stop, Reset, Shift on / off (panel buttons; not used by the editor) |

Program change with bank select CC 32; the CCs of the manual's table are not used (every parameter has its SysEx).

## The program (192 bytes)

Byte n is parameter n of the manual's table (0-127), then the steps of tracks 1-4 (128-191: 0-100, Reset, and Off =
a rest on track 1). Value texts from the manual's displays: note names with C3 as middle C, glide 1-100 / F02-F00 /
Off, LFO and delay sync times, destinations 0-68 (+ 69-75 for the sequencer), sources 0-24, triggers 0-13, Key Mode
0-23 (the six priorities, + 6 Mono, + 12 Unison 1, + 18 Unison 2: the factory programs use them). Waveshapes 1-95 are
the Prophet VS ROM waves 32-126 (named from the VS editor's list), 96 the Evolver's own, 97-128 the user waves.

The editor's program is 208 bytes: the 192 plus the slot's name, which travels in its own message (Edit reads both,
Store writes both; the edit buffer has no name).

## Editor

Program page in three tabs (Voice, Modulation, Sequencer; the steps as a step grid), the name box, each change sent as
its parameter or step message; 4 x 128 slots with names; Main parameters page (the current program as a program
list); Waveshapes page (draw, VS shapes and edits, WAV / AIFF import, copy from any of the 128, read and send one at a
time, .syx); the complete dump (programs, names, user waveshapes, main parameters); translator (family
`dsi-evolver`).

## Checked

`tests/dsi-evolver.test.js`: every byte owned once, the messages, names stored with the program, 16-bit waveshapes,
the translator, and every byte of the 1024 factory programs inside the editor's value lists and ranges.

## Open

- The Main OS is not published: nothing is traced to the code that parses MIDI.
- Main parameter 15 ("not available") is kept as read.
- A hardware check.
- The Poly Evolver (combos, four voices) is a separate model for later.
