# Dave Smith Instruments Tempest

Analog drum machine (2011, designed with Roger Linn): 6 voices, each with two analog oscillators, two sample
oscillators (464 samples: noises, drums, the Prophet VS waves), a lowpass and a highpass filter, five envelopes with
peak hold, two LFOs and eight mod paths; 32 Sounds per Beat, 16 Beats per Project, all saved in its flash. Editor:
`js/devices/defs/dsi-tempest.js` (catalog id `sequential-tempest`, a drum machine) with the generated
`dsi-tempest-data.js`. No unit.

## Sources

- The OS update `z:\firmwares\Sequential\Tempest\Tempest_OS_1.5.0.2.zip`: Main 1.5.0.2, Voice 1.5, Panel 1.3, SAM 1.1.
  The Main update (`F0 01 28 71`, 599 559 bytes: 1024-byte blocks packed one by one, as the other DSI OSes) is a
  readable PIC32 image at 0x9D000000 (crt0 0x9D07D000: gp 0xA0008190, .data from 0x9D0794A4); Ghidra project and
  listing in `re/sequential/tempest/`. The Voice, Panel and SAM images are not readable text and are not needed.
- The Operation Manual 1.4 (Feb 2015) and the OS 1.4.1 / 1.5 addendum: parameter names, the Save/Load export and
  import, the MIDI settings. Neither documents a SysEx format.

## MIDI

The Tempest has no parameter CCs or NRPNs for sounds and answers no dump request. Its Save/Load menu exports Sounds,
Beats and Projects as SysEx (`F0 01 28 cmd ... F7`, from RAM or from flash files) and it loads what it receives:

| cmd | What | Loads into |
|---|---|---|
| 60 | a Sound from RAM (157 bytes) | the sound selected on the unit |
| 5F / 5C | a Beat from RAM | the current beat / a beat pad |
| 5E | a Project from RAM | RAM |
| 63 / 62 / 61 | a Sound / Beat / Project file from flash | flash, at the place it came from |
| 70 - 74 | sample bank, Main / Voice / Panel / SAM OS | |

The command dispatcher is 0x9D05FF94 (table 0x9D0785D4), the receive messages 0x9D006958 (table 0x9D06F4F8).

## The sound message (60)

`F0 01 28 60`, 152 bytes, `F7`. The 152 are 19 groups: a byte holding the next seven bytes' top bits (bit k = byte
k), then their low 7 bits; unpacked, 133 bytes. They are a bit-stream, least significant bit first: parameters 0-126
in order at the widths of the parameter table, then from byte 110 the 20 name characters at 7 bits each; the rest
is zero.

| Address | What |
|---|---|
| 0x9D0736EC | 158 records {bits, max, default, name, short name}: 0-126 stored, 127-146 the name, 147-157 combined views |
| 0x9D040C74 | Export Sound over MIDI: header (0x9D060678), the bit-stream (0x9D032FBC, which first sets parameter 124 to 3), the packer 0x9D043404, the last-group flush 0x9D0434F0, F7 |
| 0x9D040D34 | the import: 19 groups (0x9D043290), the unpacker 0x9D031C20, the sound memory (one byte per parameter, 160 per sound) |
| 0x9D004AA8 | the display routine (beat, sound, parameter) with its 158-entry table 0x9D06F25C |

The editor keeps a sound as 147 bytes, byte = parameter. Found by running the OS's own code in unicorn
(`tools/sequential/tempest_emu.py`):

- The export's last group is padded oddly: the flush counts a byte it does not write and shifts the top-bit byte
  three more times, so bytes 126 and 127's top bits arrive as bits 2 and 3 instead of 0 and 1. The 20th name
  character's bit 2 travels there; the Tempest's own import reads it from the wrong place and loses it (a sound
  named ...T comes back ...P). The editor reads both places and sends the standard packing.
- The import changes a sound on purpose: Glide Mode other than FixTime becomes FixRate; Format Version (parameter
  124) below 3 sets both LFO Restarts to Note, below 2 turns both Reverses off; a value over its maximum becomes its
  default; a name character below 32 becomes a space.
- Shape shows "Pulse %50" (the OS joins "Pulse", " %" and the number); the editor keeps the OS's text. An exact
  0.00 (oscillators 3 and 4's Pitch) is written "~~~~0.00" (0x9D005404): the tildes are the display font's alignment
  spaces and are left out. Reverse shows 0 / 1; the editor offers Off / On.

`node tools/sequential/tempest_extract.mjs` rebuilds the data (labels from the manual, every value text from the
display routine, the 464 samples as the display shows them: bank x 128 + index).

## Editor

Sound page in four tabs (Oscillators; Filters & Amp; Envelopes, each with its graph and peak hold; LFOs & Mod Paths),
the name as a text box, the sample of oscillators 3 and 4 as one list of the 464. Get waits for the Tempest's export
(16 Sounds, tap the pad, Save/Load, Export Sound in RAM over MIDI); a sound it exports at any time is taken. Every
change goes as a whole sound to the sound selected on the Tempest (RAM only: saving stays on the unit). Translator
(family `dsi-tempest`).

## Checked

`tools/sequential/check_tempest.mjs` (60 random sounds): each exported by the OS and read back by the editor
exactly, the editor's message equal to the OS's in the first 18 groups, and each sent by the editor loaded by the
OS's import exactly, its deliberate changes aside. `tests/dsi-tempest.test.js`: the parameters and name, the
bit-stream round trip, a message produced by the OS's export (the padding quirk), the sample control, the translator
and demo unit, and the data against the OS's table when the OS is in `re/`.

## Open

Beats and Projects (their parameters, the per-sound mixer, the sequence events, the playlists) are exported in
the same way but are not edited yet: the beat sender 0x9D0414C8 sends its parameters as words from the file-format
table 0x9D072E90, the sequence in chunks of up to 2000 events, then its 32 sounds in the sound bit-stream. A
hardware check.
