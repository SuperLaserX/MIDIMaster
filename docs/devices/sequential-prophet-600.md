# Sequential Circuits Prophet-600

Six-voice analog synthesizer (1982), the first synthesizer with MIDI: two oscillators a voice (A with sync), a
one-knob mixer, a 4-pole low-pass filter, filter and amplifier ADSRs, an LFO, Poly-Mod, glide and unison; 100
programs (00-99) and a two-sequence recorder. Editor: `js/devices/defs/sequential-prophet-600.js` (catalog id
`sequential-prophet600`). No unit: checked by running its own OS in an emulator (below), not on hardware.

## Sources

- The original OS ROM (`z:\firmwares\Sequential Circuits_Prophet_600_EPROM-Schematics.zip`, 8 KB, Z80):
  `re/sequential/prophet-600/fw/p600.bin`, the headless Ghidra listing `p600.lst`, the knob handlers `mk2.c`. Working
  notes: `docs/devices/sequential-prophet-600-handoff.md`.
- GliGli's P600 firmware 2.0 (`Sequential Circuits_Prophet_600 (gligli V 2.0).zip`): the SCI factory programs
  (`Prophet600OriginalFactoryPatches.syx`) and its source (github.com/gligli/p600fw, `common/import.c`): the
  `z80Patch_t` layout its importer reads the original programs with (the field names used here).

## SysEx (receiver 0x0DCD, sender 0x0E48 / 0x0E86)

After `F0 01`: `00 pp F7` asks, the unit answers `02 pp <data> F7`; `02 pp <data> F7` sent to it stores. Each byte
travels as two nibbles, low first.

| pp | Data |
|---|---|
| 00-99 | program pp: 16 bytes at 0x31C0 + 16 * pp |
| 0x7F | the sequencer memory: 1548 bytes, 0x21F4-0x27FF (not taken while a sequence plays or records) |

A stored program is not heard until it is selected (a program change reloads it into the edit buffer at 0x2028).
No parameter CCs: the CC handler takes the mod wheel (CC 1) and 123-127.

## The program (16 bytes)

One bit stream, LSB first. The 22 knobs in the widths at 0x1FE8 (packed from the edit buffer by 0x1835), then the 16
switches (the two bytes at 0x2085 / 0x2086):

| Bits | Fields |
|---|---|
| 0-111 | Osc A pulse width 7, Poly-Mod filter env 4, LFO frequency 4, Poly-Mod osc B 7, LFO initial amount 5, Osc B frequency 6, Osc A frequency 6, Osc B fine 7, mixer 6, cutoff 7, resonance 6, filter envelope amount 4, filter release / sustain / decay / attack 4 each, amp release / sustain / decay / attack 4 each, glide 4, Osc B pulse width 7 |
| 112-119 | Osc A square, Osc B square, keyboard full, keyboard half, LFO shape (1 = triangle, 0 = square: the LFO code at 0x0988), LFO to freq, LFO to PW, LFO to filter |
| 120-127 | Osc A saw, Osc A triangle, sync, Osc B saw, Osc B triangle, Poly-Mod to freq A, Poly-Mod to filter, unison (read by the voice assigner) |

The knob handlers (a jump table at 0x1A9A) show what the values do: both oscillator frequencies stop at 48 semitones
(0x06B1, 0x06C4), though the panel stores up to 63 at the top of the knob (the factory programs hold such values); the
mixer gives oscillator A 63 - value and oscillator B the value (0x0709).

## The sequencer memory (0x21F4-0x27FF)

Two sequences share a ring of 2-byte events at 0x2200-0x27FF; each recording starts where the other sequence ends.

| Offset | Bytes | Meaning |
|---|---|---|
| 0 | 2 | sequence 1 start (an even address 0x2200-0x27FE; the OS checks it with 0x163F) |
| 2 | 2 | sequence 2 start |
| 4 | 2 | sequence 1 end |
| 6 | 2 | sequence 2 end |
| 8 | 2 | sequence 1 speed: added to a 16-bit tick count every timer interrupt; 0x0100 = as recorded |
| 10 | 2 | sequence 2 speed |
| 12 | 1536 | events: [time, key]. Time: timer interrupts since the previous event. Key: bits 0-5 the key (MIDI note - 35, as the unit sends it at 0x11FE), bit 7 set = key down, clear = key up; 0x41 = 255 interrupts with no event, 0x42 = the end (playback loops to the start) |

The timer interrupt is the 8253's counter 0 at 2 MHz counting 10000 (schematic SD600-3, "INTERRUPT CLOCK 5 MSEC"),
reloaded by the handler, so a tick is 5 ms plus the interrupt's latency (about 5.02 ms in the emulator). The recorder
(0x116F) gives the first event time 0 and records no key up before the first key down; playback (0x0FAC) starts with
the first event at once, plays each next event after its time, and after the end event starts again (the end's time is
the tail after the last event).

## Editor

- Program: the panel's sections left to right (Poly-Mod, LFO, Oscillator A, Oscillator B, Mixer, Filter, Filter
  Envelope, Amplifier Envelope, Glide / Unison), knobs and switches as on the panel; no names. Send (program 99, then
  its program change), 100 slots (Edit, Store, Play), the Branch Library's complete dump (100 programs and the
  sequencer memory).
- Sequences page: the two sequences as a piano roll and their events, exported to and imported from MIDI files (a
  tick is a MIDI tick at 96 per quarter and 480000 us a quarter, i.e. 5 ms, scaled by the stored speed); Get from
  device, Send (then a read back: see below), Save / Load .syx, Clear.
- Translator (family `sequential-prophet-600`): both oscillators' waves, pulse widths, sync, fine, the mixer, filter
  and envelopes, LFO, glide, unison; the whole program in `extra`.
- The panel's buttons are switches with a lamp (`control: 'switch'`), the knobs knobs.

## Checked in an emulator of its OS (no unit)

`tools/sequential/sixtrak_board.mjs` (`Prophet600`: the Six-Trak's ACIA addresses; RST 38h from the 8253's counter 0
on ports 0 / 3; the ACIA's interrupt reaches NMI through port E bit 5, which the NMI handler turns off and on again;
the switch matrix idle; a square wave on the tuning input, so the power-on tuning finishes) and
`tools/sequential/check_p600.mjs`: twelve programs written by the editor (the basic patch, five factory programs,
random ones) land in their slots byte for byte, are answered with the editor's own messages, and after a program
change sit in the edit buffer as the editor's 38 fields; Send puts its program in the edit buffer; the sequencer
memory comes back at the editor's size, and a changed copy sent back is stored byte for byte; two sequences built by
the editor, loaded and started with the panel's Seq 1 / Seq 2 buttons (switch matrix row 2), play their notes on MIDI
out at the editor's times and loop at the editor's lengths. Results: `re/sequential/prophet-600/check.json`; a short
version in `tests/sequential-prophet-600.test.js`.

Found there: the 5 ms interrupt (voice CVs, envelopes, pots) takes about 70% of the CPU, and the main program then
drains the 64-byte MIDI input ring more slowly than MIDI fills it during a long message. A whole sequencer load at the
full MIDI rate loses bytes (about 20-1400 of 1548 depending on the data and the sound playing); at 500 us a byte it
arrives whole. Real-time bytes inside the SysEx do not help (each one costs the OS as much). Program messages (37
bytes) fit the ring. The Sequences page therefore reads the memory back after sending and says whether it arrived
whole. Unchecked on a unit.

## Open

- GliGli's firmware: 2.0 (the Teensy board many units carry) has its own editor, `sequential-prophet600-gligli`
  (`docs/devices/sequential-prophet600-gligli.md`, queue row 54): it imports the program messages above but stores
  and dumps its own presets (`F0 00 61 16 01 pp ...`, storage version 3) and answers no request. The later community
  firmware (v2022 forks: storage version 8, `F0 00 61 16 02 pp F7` requests, names) is a future editor
  (intdocs/FUTURE_WORK.md, Sequential).
- A hardware check when a Prophet-600 is connected (the sequencer load rate above in particular).
