# Dave Smith Instruments Tempest

Analog drum machine (2011, designed with Roger Linn): 6 voices, each with two analog oscillators, two sample
oscillators (464 samples: noises, drums, the Prophet VS waves), a lowpass and a highpass filter, five envelopes with
peak hold, two LFOs and eight mod paths; 32 Sounds per Beat, 16 Beats per Project, all saved in its flash. Editor:
`js/devices/defs/dsi-tempest.js` (catalog id `sequential-tempest`, a drum machine; the sound codec
`dsi-tempest-sound.js`, beats, projects and saved files `dsi-tempest-beat.js`, the Beat Events page
`dsi-tempest-events-view.js`) with the generated `dsi-tempest-data.js` and `dsi-tempest-beat-data.js`. No unit.

## Sources

- The OS update `z:\firmwares\Sequential\Tempest\Tempest_OS_1.5.0.2.zip`: Main 1.5.0.2, Voice 1.5, Panel 1.3, SAM 1.1.
  The Main update (`F0 01 28 71`, 599 559 bytes: 1024-byte blocks packed one by one, as the other DSI OSes) is a
  readable PIC32 image at 0x9D000000 (crt0 0x9D07D000: gp 0xA0008190, .data from 0x9D0794A4); Ghidra project and
  listing in `re/sequential/tempest/`. The whole OS is decompiled by `re/sequential/tempest/ghscripts/DecompAll.java`
  (as for the Pro 2 and Prophet 12: 44 functions reached only through pointers made first) into
  `re/sequential/tempest/tempest_decomp.c`. The Voice, Panel and SAM images are not readable text and are not needed.
- The Operation Manual 1.4 (Feb 2015) and the OS 1.4.1 / 1.5 addendum: parameter names, the Save/Load export and
  import, the MIDI settings. Neither documents a SysEx format.

## MIDI

The Tempest has no parameter CCs or NRPNs for sounds and answers no dump request. Its Save/Load menu exports Sounds,
Beats and Projects as SysEx (`F0 01 28 cmd ... F7`, from RAM or from flash files) and it loads what it receives:

| cmd | What | Loads into |
|---|---|---|
| 60 | a Sound from RAM (157 bytes) | the sound selected on the unit |
| 5F / 5C | a Beat from RAM (below) | the current beat / a beat pad |
| 5E | a Project from RAM, then its beats as 5C (below) | RAM |
| 63 / 62 / 61 | a Sound / Beat / Project file from flash (below) | flash, at the path in the message |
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

## Beats (5F / 5C)

The Tempest exports a beat with Save/Load, Export Beat in RAM over MIDI (`F0 01 28 5F ... F7`, to the current beat)
and, inside a project export, as `F0 01 28 5C nn ... F7` (to beat pad nn). One stream in the usual groups, read by
its import 0x9D041764 (`5F`: the current beat; `5C`: byte 4) and written by its sender 0x9D0414C8:

| Words | What (the OS's code) |
|---|---|
| 0 | the format, 10 (the import knows 1-10 by the table 0x9D072E90: 530 words for 1-2, 538 after; the editor reads 10, the only one OS 1.4-1.5 writes) |
| 1-2 | BPM x 10 (the float at beat + 0: the export multiplies by 10.0 and truncates, the import adds the tenths) |
| 3-11 | two settings each, high byte first: Swing / Quantize, Beats per Bar / Beat Value, Scale Root / Scale (low byte Scale), Distortion / Compression, Delay Time / Delay Repeats, Beat Roll Rate / Env Trigger, Attack / Peak Hold, Decay / Amount, Beat Volume / Length |
| 12-21, 22-25 | the name (20 characters), the short name (8: the Rename Beat screen's "New Short Name") |
| 26 + 15 x sound | per sound: FFFF (the import ignores it: a sound follows always), Voice Assign, Mute / Solo, Volume / Pan, Sound Type / Delay On (bit 7) + Delay Amount, 0 (ignored), Choke 2 / Choke 1, then its 4 Note FX: sources, destinations, modes, amounts (two slots a word, slot 1 / 3 high) |
| 506-521 | the Beat Events screen's 32 rows (which pad each shows; the beat init sets 0-31): two a word, the even row low |
| 522-537 | the 8 Beat FX: destination / source, then amount / mode |

Then the sequence (0x9D034B08; the import 0x9D0342CC): chunks of a word count (itself included) and 5 words an event
(its step, then its 4 words as stored), 400 events a chunk; a chunk of 2001 words is followed by another (the last
holds the rest, maybe none). Then the 32 sounds, 128 bytes each (the sound bit-stream; the export stamps Format Version
3 first). The beat's place in the PIC32: the record at 0xA0004A8C + beat x 0x294 (the getter 0x9D0003C0 and setter
0x9D000920 by beat parameter number, the display 0x9D003FA0), the mixer at 0xA0007A1C + beat x 0x180 (32 words of mute,
solo, delay bits, volume, pan, delay amount; 32 records of voice assign, chokes, sound type, a copy of the type kept
for the Revert soft key (0x9D017C50), a play state and the sound file reference), the events and sounds in the external
RAM over the PMP (16-bit words: events at 0xAA00 + beat x 0x3000 + (step x 8 + lane) x 4, sounds at beat x 0xA00 + sound
x 0x50). The record's bytes 0x0C-0x27 are derived from the time signature and length (beats, steps and ticks a bar,
a beat and the beat: the setter's cases 3-5) and 0x35-0x37 are play state: neither travels in the message.

An event (the getters 0x9D04BC00, the display 0x9D001D6C):

| Word | Bits |
|---|---|
| 0 | sound 0-4, Tuning 5-11 (60 = 0), Time Shift 12-15 (7 = 0) |
| 1 | Duration 0-7 (24ths of a quarter; 0 = no note), Velocity 8-14, bit 15 never set (its setter 0x9D04F074 has no caller) and only copied by the player into a record nothing reads |
| 2 | FX1 0-6, FX2 7-13 (7-bit signed: -64..+63, the edit 0x9D0480C4), the 32nd grid 14, Reverse 15 |
| 3 | FX3 0-6, FX4 7-13, bits 14-15 never read (kept by the FX setters' masks, set only by an import) |

A step is 8 ticks (96 a quarter: 384 steps = 8 bars of 4/4); the 32nd-grid flag (set when a note is recorded on the
straight 32nd grid, which falls between the steps) moves the note 4 ticks (0x9D04AD2C, 0x9D04B9B4; it has no name on the
screens: the editor calls it 32nd grid). The OS keeps at most 8 notes a step ("No Free Slots") and finds a sound's
note at a step by its first lane (0x9D04BB48); the import puts a step's notes in lanes 0, 1, ... in arrival order and
starts again at lane 0 when a step comes back, and checks neither the step nor the lane: the editor sorts the notes by
step, keeps one per sound and step, 8 a step, steps 0-383.

What the OS does on purpose (run in unicorn, check_tempest_beats.mjs):
- the export sends Decay where Peak Hold belongs (word 9, low byte = beat + 0x2F, not 0x2E): a beat read from the
  Tempest shows Peak Hold = Decay; what the editor sends there is loaded as Peak Hold;
- the import raises Amount below 63 to 63 (-64);
- the import's check 0x9D0011B4: Beat Value 1 or 2 becomes 4, Beats below 2 become 2, a beat longer than 384 steps
  becomes 4/4, 2 bars; values over a table maximum become its default (only sound A1's Note FX are checked); name
  characters outside 33-127 become spaces; the editor offers only what the OS keeps (Beat Value 4 / 8 / 16, Beats and
  Length within 384 steps);
- the sounds' import fixes (above).

## Projects (5E + 5C)

Export Project in RAM over MIDI sends `F0 01 28 5E ... F7` (0x9D042AA8) and then a 5C message for each of the 16 beats
(those whose reference at project + 0x32 is FFFF: in OS 1.5 always, the project init and import set it so). The 5E
stream: 44 words (0x9D03217C; the import 0x9D035330): the format 5, BPM x 10, Play List (the current one) / Beat
Quantize, Quantize / Note Rec Quantize, Beat Roll Rate / Swing, project parameter 2 / Next Beat, Compression /
Distortion, BPM Source / Swing Source, Distortion Source / Compression Source, 16 bytes, the 16 beat references, the
name (20); then the play list format 2 and 4 play lists (0x9D0322F0; the import 0x9D0355AC): FEFE for one without
steps (the import names it "Play List n"), else End (0 Stop Playback, n Loop to Step n, kept within the steps by
0x9D04FC50), 10 words of name and 100 steps (beat 1-16, 0 = end of the list; bars 0-99 = 1-100).

Found by running it: the import reads 112 words for a play list with steps where the export writes 111 (its table
0x9D072E6C counts one word too many; the file loader subtracts 2 and reads files right), so the Tempest's own project
export loads with the play lists after the first one with steps shifted (check_tempest_beats.mjs: 22 of 32 random play
lists). The editor adds that word when it sends (and in the files it writes), reads both layouts, and says so on the
Project page. Also on purpose: the import clears Next Beat and project parameter 8, and keeps RT Rec (parameter 4) and
Pad Hold (10), which the message does not carry.

Project fields that the Tempest stores but never shows or uses (only its project init 0x9D048690, getter / setter
0x9D048844 / 0x9D048960, display 0x9D003B88, export and import touch them; no screen calls the display for them): project
parameter 2 (texts Project / Beat) and the 16 bytes at project + 0x22 (table entries 18-19, "Type"). The editor keeps
them read-only. Next Beat (+0x1D, the beat waiting for the Beat Quantize point, 0x9D04D360) is play state, read-only.

The System menu's settings live in a system block (0xA000CB6C...) that no message carries: the SysEx header sender
0x9D060678 has 9 callers (sound 60, sound file 63, beat 5F, files 61 / 62, project 5E, beat 5C, OS updates 71-73) and the
identity reply is built on its own. The exception: BPM / Swing / Compression / Distortion Source are shown in the
System menu (0x9D002114 cases 0x62-0x65) but stored in the project (+0x19-0x1C), so they travel with it (older projects,
format below 5, took them from the system block).

## Saved files (61 / 62 / 63)

Save/Load, Export saved file over MIDI sends a file of the flash as it is stored (0x9D041C40 for projects and beats,
0x9D040F20 for sounds; "all" sends them one after another); the Tempest writes what it receives into that file
(0x9D042094 in its three states, 0x9D041178). Byte 4 is the path's length with its 0; then in groups the path ("/P/...",
"/B/...", "/S/..."), for a project or beat a 3-byte word count and the words; after a project's or beat's groups two
bytes (a sum at 0xA0000298 that no code writes: 0). A beat file holds the 5F stream, a sound file the 128-byte
bit-stream, a project file the 5E stream with play lists of 111 words and the 16 beats' streams. The editor reads them
(Get, files, the libraries) and writes any sound, beat or project into a file ("Save as a file on the Tempest...",
in a folder the OS names: its strings 0x9D077554-0x9D077678).

## Editor

- **Sound page:** four tabs (Oscillators; Filters & Amp; Envelopes, each with its graph and peak hold; LFOs & Mod Paths),
  the name as a text box, the sample of oscillators 3 and 4 as one list of the 464. Get waits for the Tempest's export;
  every change goes as a whole sound to the sound selected on the Tempest.
- **Beat page** (changes are kept until a Send button): Beat (BPM, swing, quantize, time signature, length, beat roll,
  scale, distortion, compression, beat volume, delay, the compressor envelope), Beat FX (8), Mixer (a grid of the 32
  sounds: volume, pan, mute, solo, delay, delay amount, voice assign, chokes, sound type), Note FX (a grid: 4 slots of
  each sound), Events Rows; name and short name boxes; Send to the current beat (5F) or to a beat pad (5C); open a
  sound of the beat on the Sound page and put it back.
- **Beat Events page:** the notes as the Tempest's Beat Events screen shows them (a row per sound, columns at a chosen
  Quantize value), each note's nine values with the Tempest's texts, all notes as a list, MIDI files out and in (pad A1
  = note 36 ... B16 = 67, channel 10; time shift and the 32nd grid applied; imported notes keep the panel's time shift
  range -4..+3).
- **Pad labels:** the Beat Events rows, the selected note, the note list and the tooltips, and the Beat page's "Open
  a sound..." / "Put a sound..." lists name a pad as the Tempest's Beat Events rows do: the pad, "/", the Sound Type
  the Mixer gives it ("A1/Kick": 0x9D002CAC, called by the screen's drawing 0x9D00BFAC for its 4 rows; the header for
  the selected sound shows the pad and the sound's name instead, "Snd: A1/Basic", 0x9D002BFC), the sound's own name
  after it, muted (shared helper `drum-pads.js` padLabel, `tests/drum-pads.test.js`); they follow a Sound Type change.
  The Note FX grid shows the Sound Type lane above its slots.
- **Project page:** the project settings, the 4 play lists (a grid of 100 steps each, End), their names; Send sends the
  5E message and the 16 beats.
- Value texts all from the OS (`tools/sequential/tempest_beat_extract.mjs` -> `dsi-tempest-beat-data.js`, by running
  its display routines: beat 0x9D003FA0, note 0x9D001D6C, project 0x9D003B88, play list 0x9D0048D8; its Basic Beat
  exported by 0x9D041474). Translators: sound (family `dsi-tempest`), beat (`dsi-tempest-beat`: tempo, the 32 sounds'
  volume / pan / mute) and project (`dsi-tempest-project`: tempo, name). Head Library: a beat lists its 32 sounds, a
  project its 16 beats.

## Checked (no unit: the Tempest's own OS run in unicorn is the check)

- `tools/sequential/check_tempest.mjs`: 60 random sounds through the OS's export and import (above).
- `tools/sequential/check_tempest_beats.mjs` ("all as the OS"): 48 random beats with 14 025 events (every setting
  anywhere in its range, chunks of 0 to 2 full chunks plus a remainder, random sounds) put in the OS's memory and sent
  by its 5F / 5C sender: the editor reads each back and its own message equals the OS's up to the last group; the
  editor's messages through the OS's import: the OS holds the same beat (the deliberate changes above aside); every BPM
  from 30.0 to 250.0 through the import and the export; 8 projects (16 beats each, play lists of 0-100 steps) both
  ways; the OS's own project export through its own import (the shifted play lists); 12 saved files (beats, projects,
  sounds) through the OS's file export and file import, path included.
- `tests/dsi-tempest.test.js`: the OS's own Basic Beat and a 5E project and a sound file from its export, round trips,
  chunking, event rules, controls, the library hooks and translators; `tests/drum-pads.test.js`: the pad labels on
  the Beat Events page (rendered with the test DOM) and the Beat page's lists, before and after a Sound Type change.
- The pages were opened in demo mode in a scratch Chrome (Beat tabs, the mixer grid, Beat Events with notes added,
  Project and a play list; 2026-12-09 the pad labels: A4's Sound Type changed on the Mixer, the Beat Events rows,
  notes and list read A4/Clap).

## Open

A hardware check. Format versions below 10 (beats) and 5 (projects), from OS versions before 1.4, are refused with a
note to load them into the Tempest and export them again (the OS's import converts them).
