# Sequential Circuits Six-Trak

Six-voice analog synthesizer (1984): one oscillator per voice (saw, triangle and pulse at once, noise), a 4-pole
low-pass, three envelopes (oscillator, filter, amp), an LFO, glide and unison; a six-track sequencer; 100 programs
(00-99). A two-digit display and one knob: the 36 program parameters are printed on the panel by number. Editor:
`js/devices/defs/sequential-six-trak.js` (catalog id `sequential-sixtrak`). No unit: checked by running its own OS in
an emulator (below), not on hardware.

## Sources

- ROMs (`z:\firmwares\Sequential Circuits Six-Trak v1.1.zip`, `... Six-Trak (9).zip`, unpacked into
  `re/sequential/six-trak/fw/`): Z80 images of 16 KB (v1.1, a v1.1 omni-off build, "(9)"). All three hold the
  program tables at the same addresses. Headless Ghidra (z80), listing `re/sequential/six-trak/sixtrak.lst`.
- David Barnhart, "Changing Six-Trak Parameters Over MIDI" (the parameter numbers, CCs and bit widths):
  `re/sequential/six-trak/docs/`.
- Working notes: `docs/devices/sequential-six-trak-handoff.md`.

## SysEx (the receiver at 0x1686, the sender at 0x187E)

| Message | Meaning |
|---|---|
| `F0 01 00 pp F7` | request program pp (00-99); `F0 01 00 7F F7` the sequencer memory |
| `F0 01 05 pp <32 nibbles> F7` | program pp: 16 bytes, each as two data bytes, low nibble first (the unit sends it; sent to the unit it is stored in slot pp, then a memory checksum is updated) |
| `F0 01 05 7F <nibbles> F7` | the sequencer memory (0x4AC0-0x4AFB, 0x4B00-0x57FF); received, the unit restarts |
| `F0 01 7F F7` | the unit answers `F0 01 7F F7` |
| `F0 01 7E F7` | the unit takes parameter changes from now on (what CONTROL RECORD + 4 does) |
| `F0 01 7B ch`, `7D n`, `7C n` | the multi (stack) mode and its voices (not used by the editor) |

`F0 01 08 ...` is taken as `05`. Programs live at 0x4480 + 16 * pp.

## The program (16 bytes)

27 fields in one bit stream, LSB first (the width table at 0x38A2); the 36 parameters are placed by the table at
0x387E: 25 value fields, the ten switches as bits of two 6-bit fields, the keyboard amount in bits 4-5 of the second.
The widths equal the chart's for every parameter. The OS clamps the oscillator frequency at 48 (four octaves).

| Field | Bits | Parameter | Field | Bits | Parameter |
|---|---|---|---|---|---|
| 0 | 6 | 0 osc frequency (0-48) | 14 | 4 | 21 filter env amount |
| 1 | 5 | 1 osc fine | 15-18 | 4 | 23-26 filter A D S R |
| 2 | 4 | 2 glide | 19 | 6 | 29 filter osc tri mod |
| 3 | 4 | 4 osc env amount | 20 | 4 | 34 voice volume |
| 4-7 | 4 | 6-9 osc env A D S R | 21-24 | 4 | 30-33 amp A D S R |
| 8 | 6 | 13 pulse width | 25 | 6 | saw (10), tri (11), pulse (12), osc env invert (5), filter env invert (22), unison (35) |
| 9 | 4 | 15 LFO frequency | 26 | 6 | LFO square (17), osc LFO (3), pulse LFO (14), filter LFO (27), keyboard amount 0-2 (28) |
| 10 | 5 | 16 LFO amount | 11 | 5 | 18 osc / noise mix |
| 12 | 7 | 19 cutoff | 13 | 6 | 20 resonance |

## Live edits

Parameter n is CC n + 2, the value left-justified in 7 bits (a 4-bit value v as v * 8). The unit ignores them until
`F0 01 7E F7` (or CONTROL RECORD + 4); the editor sends that first (again after 30 s without edits).

## MIDI modes and the six voices

CC 125 omni on -> mode 0, CC 124 omni off / CC 127 poly -> mode 3, CC 126 mono -> mode 4 (the mode byte 0x40F7);
`F0 01 7B ch F7` sets mode 4 with basic channel ch (0x4387). In mode 4 voice n plays on channel ch + n - 1 and a
program change there loads that program into voice n only (checked in the board model; the MAX does the same).

## The sequencer memory (3388 bytes: 0x4AC0-0x4AFB, then 0x4B00-0x57FF)

| Address | Bytes | Meaning |
|---|---|---|
| 0x4AC0 | 2, 2, 2 | sequence 1: start, end (addresses in the event ring), speed |
| 0x4AC6 | 6, 6 | sequence 1: the program of each track (FF = the track is not used: its voice stays free), each track's volume (0-15) |
| 0x4AD2 | 6, 6 | stack 1: a program per voice (FF = the voice is not in the stack), a volume per voice |
| 0x4ADE | 6, 6 | stack 2 |
| 0x4AEA | 2, 2, 2, 6, 6 | sequence 2, as sequence 1 |
| 0x4B00 | 3328 | the events of both sequences in a ring; each recording starts where the other sequence ends |

The OS checks at power-on that the two sequences abut and fit in the ring (0x31D8) and clears both otherwise.
An event is 2 bytes [b0, b1]: time = b0 & 0x7F (ticks since the previous event), track = (b0 >> 7) | ((b1 & 3) << 1)
(0-5: a track is a voice), key = b1 >> 2 (the MIDI note - 35; **0 = the track's key up**, 0x1D80). `7F FC` adds 127
ticks; `<time> FF` ends the sequence (playback loops; the time is the tail). Recording overdubs: the writer (0x2825)
copies the old events past the new ones.

Time: the sequencer's 16-bit count (its high byte the tick) gains the sequence's speed at every RST 38h interrupt:
13824 counts of the 8253 at 2 MHz (an 8 MHz crystal divided), 6.912 ms. The OS saves the speed on stop (0x2F05) and
plays with it. The speed control sets 80-1024 (the table at 0x38C0); the arpeggiator's rates for the same settings
(0x385E: 165-10 interrupts a step) come to about 50 ticks a step, so a tick is about a 96th of a beat: 28-362 BPM.
Synced to MIDI clock the OS adds one tick a clock instead (0x351D -> 0x2806). The two stacks are the row-3 panel
buttons' modes 0x10 / 0x20 (0x40A1): one key sounds on every voice with a program.

## Editor

- A second object, Voices: the MIDI mode, the basic channel and a program per voice, sent as the mode messages,
  `F0 01 7B ch F7` and program changes; it is the MIDI channels page (the unit reports none of it).
- One object, Program: the 36 parameters in the panel's groups (knobs for values, On / Off for switches, the
  displayed numbers as the ranges). No names (the unit has none).
- 100 slots: Edit reads one, Store writes one, Play sends a program change.
- Branch Library: the complete dump is the 100 programs (one entry) and the sequencer memory.
- Sequences page (`js/devices/defs/sequential-sequences-view.js`, the format in `sequential-trak-sequences.js`): both
  sequences as a piano roll by track and their events, each track's program and volume, the two stacks; MIDI files
  out (a MIDI track and channel per track, 96 ticks a quarter at the sequence's speed) and in (2-6 channels become
  tracks, else the notes are spread over the six one-voice tracks; the speed nearest the file's tempo); Send reads the
  memory back after the unit's restart.
- Translator (family `sequential-six-trak`): waves, noise, pulse width, filter and its envelope, amp envelope, LFO,
  glide, unison; the whole program in `extra`.
- Demo mode: `simulate()`.

## Checked in an emulator of its OS (no unit)

`tools/sequential/sixtrak_board.mjs` runs the v1.1 ROM on the JS Z80 (`tools/art/emu/z80.mjs`): ROM, RAM, the 6850
ACIA on NMI (status / data read at E000 / E001, control / data written at 6000 / 6001), the 8253 counter on port 2-3
that drives RST 38h (modelled at half the CPU clock). `tools/sequential/check_sixtrak.mjs`: from reset, ten programs
written by the editor (the init program and nine random ones) land in their slots byte for byte, the ten requests are
answered with the editor's own messages, the acknowledge comes back, a CC before the enable is ignored, and after it
all 36 parameters' CCs (top and bottom values) land in the edit buffer as the editor's format places them (72 / 72),
and the Voices object's messages (Multi mode on basic channel 3, a program per voice) load each voice's program (6 / 6).
Results: `re/sequential/six-trak/check.json`; a short version runs in `tests/sequential-six-trak.test.js` when the
ROM is in `re/`.

`tools/sequential/check_sixtrak_seq.mjs` (the panel's switch matrix modelled: row in port F's high nibble, read on port
A; rows 8-15 are the keyboard): a sequencer memory built by the editor (two sequences, tracks, a 127-tick gap, a
stack) is loaded, survives the restart and the OS's own check, and is answered byte for byte; the Sequence 1 / 2
buttons (row 3, bits 0 / 1) play it: every voice change (the note / gate bytes 0x40C0 + voice) comes at the editor's
tick and the loop at its length; Stack 1 (row 3 bit 4) sounds one key on exactly the voices the loaded stack gives a
program. A load at the full MIDI rate arrives whole. Results: `re/sequential/six-trak/check_seq.json`.

## Open

- A hardware check when a Six-Trak is connected (the tick: the 8253's 2 MHz clock and the 96th of a beat are inferred).
- The MAX shares this editor (`sequential-max.js`, `docs/devices/sequential-max.md`).
- The omni-off and "(9)" builds were not run (same tables; the v1.1 build was).
- `Sixtrack- CFW - v14.zip` (a custom firmware in the collection): not looked at yet.
