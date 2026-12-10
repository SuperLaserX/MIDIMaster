# Sequential Circuits TOM

A sampling drum machine (Model 420, 1985): 8 sounds in two internal 32 KB sound ROMs and up to 7 more from a
260-series cartridge, played on four voices by the "wonder chip" (U143), each note with its own tuning (32 steps),
volume (8 levels), pan (left, centre, right) and reverse; 100 patterns and 100 songs (sub songs, repeats, tempo and
volume changes) in 8 KB of battery-backed RAM (up to 32 KB with Model 871 chips); Improv, Stack, Reframe, Human
Factor, auto repeat, a four-digit display, a programmable footswitch, clock in / out, tape, MIDI. Catalog id
`sequential-tom` (type `drm`: the Drum machines family by type, no families.js rule needed).

Editor: `js/devices/defs/seq-tom.js` (definition: the memory and instrument objects, the instrument messages,
Branch / Head Library hooks, demo unit), `seq-tom-data.js` (the memory codec: songs, patterns, pointers, the dump,
what a song plays), `seq-tom-ui.js` (Get / Send and the RAM installed, for the pages), `seq-tom-patterns.js` (the
Patterns page), `seq-tom-songs.js` (the Songs page). Tests: `tests/seq-tom.test.js`. No unit was connected:
everything was checked by running the TOM's own OS v1.6 in an emulator ("Emulator check" below), not on hardware.

Over MIDI the TOM sends and takes **its whole program** (every pattern and song) as one System Exclusive dump of
variable length, plays its sounds from notes, keeps velocity / CC 1, pitch bend and pan keys as the volume, tuning and
pan of the sound the next note plays (its instrument settings), selects patterns (program change) and songs (Song
Select), and follows Start / Continue / Stop / Clock. Its instrument settings, MIDI channel, mode and options are not
in the dump: no message reads them.

## Sources

| What | Where |
|---|---|
| OS v1.6: 16 KB (27128 at 0000), Z80, md5 06c9bea1... (Tauntek's revision of TOM1_5 for its TOM16 cartridge board; Memory Status page 4 shows "r6") and Tauntek's TOM16 cartridge image (16 cartridge images in one 8 Mbit EPROM, `comb.bat`, `readme.txt`; `TOMinbth.bin` is the internal sound ROM pair) | `z:\firmwares\Sequential Circuits TOM v1.6.zip` -> `re/sequential/tom/fw/x/`; `re/sequential/tom/work/tom16.bin`; listing `work/tom16b.lst` (`tools/sequential/z80_listing.py` with the function table 3350's entries) |
| Technical Manual TM420A (July 1985; archive.org `sequential-circuits-420-tom-service-id-10946`): the hardware, the switch and LED matrices (sheet 2), the wonder chip, the sound ROMs | `re/sequential/tom/dl/tom_service.pdf`, OCR `tom_service.txt` |
| The panel's function lists (PATTERN, SONG, CONTROL, 13 each), keys and pads | a panel photo (vintagesynth.com) -> `re/sequential/tom/dl/img/sci_tom.jpg` |
| Operation Manual CM420 / MIDIGUIDE MG420 / MIDI-4 summary | not found online (manualmachine.com's scan answers 403); the reviews (Muzines: E&MM, Electronic Soundmaker, International Musician, One Two Testing, 1985) only name features |

The names are the panel's (its function lists and keys) and the display's: the display is four seven-segment digits
(the OS's character table at 3320: digits, n o P - F i L r C U E d y H A, "T" for 0x31, "]" for 0x0F) showing two-
letter words ("on", "0F" for off, "St", "Ar", "Ci", "Co", "CH", "dd", "HF", "Er", "rF", "L0Ad", "SAUE", "UErY",
"FULL") and values.

## The hardware (from the OS and TM420A)

Z80 at 4 MHz; ROM 0000-3FFF; the 6850 ACIA at 4000-4003 (control / transmit written at 4000 / 4001, status / receive
read at 4002 / 4003), its IRQ on NMI through U149 (the handler 0066 pulses port 87 bit 5); 6000-7FFF: a test ROM is
run when it holds 55 AA (none fitted); RAM 8000-9FFF and up to three more 8 KB chips (A000 / C000 / E000), counted at
power-up (07E0: the count in 8204, the top in 8205). INT (IM 1): the "1 ms" clock (U136: 2 MHz / 2048 = 1.024 ms, read
as port 81 bit 6, cleared by port 87 bit 6) and the clock / tape comparator (cleared by port 87 bit 4). I/O by A0-A2:
port 80 the pan latches, 81 the switch columns (D1-D5; D0 the footswitch), 82 U154 (the sound data's low nibble,
D4 low with a cartridge, D5 high with the LEFT jack used), 83 the filter latch, 84 / C4 the LED column / rows, 85
the switch driver, 86-BE the wonder chip (registers 0-7 by A3-A5), 87 the misc latch (metronome, trigger, clock and
tape out, interrupt resets).

Panel (TM420A sheet 2; column = port 85 bit): 01 REVERSE, SELECT C.S. (CARTRIDGE), BASS, SNARE, TOM 1; 02 TOM 2,
OPEN, CLOSED, CRASH, CLAPS; 04 keys 0-4; 08 keys 5-9; 10 <, >, TEMPO up, TEMPO down, START/STOP; 20 FUNCTION up,
FUNCTION down, PATT GROUP, SONG GROUP, CONTROL GROUP. LEDs: the OS's buffer 8266-826B: the four digits (bit 7:
START/STOP, SELECT CART, DP, EXECUTE), function LEDs 1-8, 9-13 and PATTERN / SONG / CONTROL. Holding PATT, SONG and
CONTROL GROUP at power-up clears the memory; holding FUNCTION up and down keeps the instrument settings.

The functions (the mode at 81D6, its handler from the table at 3350): PATTERN 1 Pattern Number, 2 Metronome, 3 Error
Correct, 4 Erase Instrument, 5 Improv, 6 Stack, 7 Reframe (2-7: Record Mode), 8 Insert, 9 Delete (Single Step), 10
Number of Measures, 11 Time Signature, 12 Copy/Append to, 13 Erase Pattern; SONG 1 Song Number, 2 Pattern Number, 3
Sub Song Number, 4 Start Repeat, 5 End Repeat/Number, 6 Tempo Change, 7 Volume Change, 8 Step Number, 9 Delete (2-9:
Build Song), 10 Initial Tempo, 11 Human Factor, 12 Copy/Append to, 13 Erase Song; CONTROL 1 Instrument Tuning, 2
Instrument Volume, 3 Instrument Pan, 4 Auto Repeat, 5 Memory Status, 6 Programmable Footswitch, 7 Tape Load/Save, 8
External Clock In, 9 Clock Out, 10-13 MIDI Channel Select, Mode, Data Dump, Options. v1.6 adds three functions behind
CONTROL GROUP pressed again on Instrument Tuning (Tauntek's, for the TOM16 board): "5i" and "5C" (00-15, at 826F /
826E, kept in RAM below the dump) and one that loads them into the TOM16 board through the wonder chip's address
(368A) and re-reads the sound headers.

## MIDI implementation (OS v1.6)

Received (the parser 20D3; Mode 1 = Omni on from the factory, channel 01):

- **Notes** (Option 5 on), modes 1 and 3: keys 35-60 play the sounds (the table 343F): Bass 35 / 36, Claps 37 / 39,
  Snare 38 / 40, Tom 1 41 / 43, Closed Hi Hat 42 / 44, Tom 2 45 / 47, Open Hi Hat 46, Crash 49 / 51, cartridge sounds
  1-7 on 48, 50, 52, 53, 55, 57, 59, the Trigger Out 60. Keys 65-96 held give the tuning 00-31 of the notes (Option 1:
  1 = 65-96, 2 = twelve higher, 3 = two steps a key); with Option 3 the drums and tuning keys held play together. Key
  61 toggles reverse, 62 / 63 / 64 set the next note's pan to left / centre / right (Option 8). A note sets its sound's
  instrument settings: the volume from its velocity (Option 2: velocity / 16 + 1, 7 at most), the tuning of a pitch
  bend or held tuning key, the pan of a pan key. In RECORD a received note is recorded as a pad would be. Mode 4: the
  channel is the sound (0-15), keys 36-67 the tuning, 73 reverse, 74-76 pan, 77-83 (odd) the number of stacked hits.
- **CC 1** (Option 5): the volume (0-7; once a value of 64 or more has come the OS reads it / 16) or, with Option 7,
  the pan the next note sets. **Pitch bend**: the tuning (MSB / 4) the next note sets. **CC 123-127**: all notes off,
  Omni off / on, Mono / Poly (on the channel).
- **Program change** 0-99 (Option 4, off from the factory): the pattern (not while playing in PATTERN 2-9).
  **Song Select** 0-99 (Option 5): the song.
- **Start / Continue / Stop / Clock**: with External Clock In at MIDI ("Ci nn", Control 8): Start runs the pattern or
  song shown, each Clock is one tick (24 a quarter note).
- **`F0 01 00`** (the F7 is not read): the program dump request; the OS answers at once.
- **`F0 01 0E <nibbles> F7`**: a program dump: from 82DC on, the low nibble first, no limit (a dump larger than the RAM
  is lost past it), then the F7 restarts the OS (JP 0000). At the restart (0817) the memory is kept when the byte
  before the end pointer is 0 and song 00 starts at 846E; else it is cleared (082A: 200 pointers to single 00 bytes
  from 846E, the end at 8536, and the settings 82D4-82DB to the factory's).

Sent (Option 6 on): each hit as `9n T T K V K 00 T 00` (running status; T the tune key 65 + tuning, K the sound's key
from 3459: 36 40 43 47 46 44 51 39, 48 50 52 53 55 57 59, 60 the Trigger Out, V = volume x 16 + 8), preceded by
`3D 3D 3D 00` when the reverse state changes (Option 8); mode 4 sends `9s 36+tuning V`; a program change when a pattern
is chosen, Song Select when a song is; Start (FA), Continue (FB), Stop (FC), a Clock (F8) each tick while playing;
**Pattern Marker** `F0 01 7F F7` at the end of every pattern pass (054D); the dump on Data Dump (Control 12, 0).

Not in the dump and not reachable over MIDI (82D4-82DB, 82A4-82C3; the editor documents them only): Clock Out
(82D4: .5 1 1.5 2 3 4 6 8 12 24 ppqn, "Co24"), the footswitch (82D5 / 82D6: any panel key, learned; "F5 5T" = START/
STOP, names from 352D), the MIDI channel (82D7, "CH01"), mode (82D8: 1, 3, 4), Option 1 (82DA) and Options 2-8
(82DB bits 1-7: velocity, tuning keys play, program change in, notes in, MIDI out, CC 1 = pan, keys 61-64; B6 from the
factory: " 2on 3on 40F 5on 6on 70F 8on"). Metronome, Error Correct, External Clock In, Auto Repeat and the panel tempo
are kept in the RAM the OS clears at power-up (8000-826C).

## The program memory (the dump)

| Offset | Address | What |
|---|---|---|
| 000-0C7 | 82DC | song pointers 00-99 (little-endian) |
| 0C8-18F | 83A4 | pattern pointers 00-99 |
| 190-191 | 846C | the end pointer (one past the last byte) |
| 192- | 846E | songs 00-99 then patterns 00-99, packed in that order (each ends where the next starts) |

An empty song or pattern is a single 00. A cleared memory is 602 bytes. The dump carries exactly this (2 x length + 4
bytes). The OS's "% free" (Control 5, Memory Status page 1, "1 99") is (top - end) / 69 (8 KB; 152 / 234 / 317 for 16
/ 24 / 32 KB); page 2 shows this pattern's share, page 3 the RAM ("3 08"), page 4 the revision ("4 r6"), page 5 a RAM
test.

**Pattern** (0971 the header, 02D5 / 0336 the events): `n2 S bbbbbb` beats per measure 01-63 and Stack, `n1 iiiiiii`
improv % 00-99, `n0 mmmmmmm` number of measures 01-99 (n2 n1 n0 the beat note: 02 04 06 08 12 16 24 32, "0404" =
4/4); then events: the time since the event before (one byte; a low byte and a high byte `00hhhhhh` from 256 ticks),
`pp I ssss R` (pan 01 L, 10 R, 11 C; I improv; s the sound 0-15; R reverse), `ttttt vvv` (tuning 00-31, volume
00-07). Sound 15 with tuning and volume 0 (`DE 00`) only carries time: every recording ends with one at the loop point;
sound 15 otherwise pulses the Trigger Out. The OS plays beats x beat note x measures (it counts beats and measures,
024A / 0286) and starts again: the times add up to that. A new pattern gets 4/4, improv 50 %, one measure (09B9).

**Song** (09BC, 1A52): the initial tempo (040-240 BPM), `T hhhhhhh` (T initial tempo on; h the human factor 00-99),
steps: 00-63 a pattern, 64-C7 a sub song (song 00-99, the DP lit), C8 Start Repeat ("["), C9-D1 End Repeat ("]1"-
"]9": the part plays n + 1 times), D2-DA / DB-E3 a tempo change "T1"-"T9" faster / slower (DP) by 3n - 2 BPM, E4-E9 /
EA-EF a volume change "U1"-"U6" louder / softer (DP), FF the end ("E"; F0-FE end a song too). A new song gets tempo 100
off, human factor 00 (09F0). The OS's stepping (0568-079D, the editor's `songPlan`): sub songs play and return (their
initial tempo applies when on; 7 deep), a Start Repeat keeps its place (8 deep) and its End Repeat goes back n times
into the level playing, the end of a song or sub song forgets the repeats, an empty pattern stops the song, a sub song
that is empty sends the OS astray (the editor warns), and at the end the song starts again. Volume changes move the
volume level (7 at the start, 1-13) the wonder chip's DAC reference takes (the table 3422); volume 00 stays silent.

## The editor

- **Memory** page (`memory` object, the dump area: variable length): Get (the request), Send (refused when it would
  not pass the OS's check or does not fit the RAM chosen), the memory remaining, free bytes, bytes in use, patterns and
  songs used. Translator: kind `sequence`, exact within the family.
- **Patterns** page: patterns 00-99 with a summary; Beats per measure, Beat note, Number of measures, Improv %, Stack;
  the loop; the notes on a grid (a row per sound named as the pads: `drum-pads.js`; Cart 1-7 and Trigger Out below; a
  column per step of a chosen Error Correct value); a picked note's tick, sound, pan, tuning, volume, reverse and
  improv; every note in a list; Copy/Append to, Reframe and Erase Pattern as the OS does them; MIDI files out (24 ticks
  a quarter, channel 10, the keys the TOM sends, velocity = volume x 16 + 8) and in (keys 35-60, velocity -> volume as
  the OS takes it); a new note takes its sound's settings from the Instruments page; the RAM installed (a device
  setting, 8 KB from the factory) and the memory left in the head.
- **Songs** page: songs 00-99; Initial tempo (on / off, 040-240), Human factor; steps (Pattern Number, Sub Song
  Number, Start Repeat, End Repeat/Number, Tempo Change, Volume Change) shown as the display shows them, with Insert /
  Delete / move, where each pattern first plays (tick, tempo, volume level) and warnings for empty patterns and sub
  songs; Copy/Append to, Erase Song; Song Select to the unit; the song as a MIDI file (the OS's stepping once, tempo
  events at the BPM its tick table plays).
- **Instruments** page (`mix` object, 32 bytes as 82A4-82C3: `pp000000`, `ttttt vvv` for sounds 0-15): Tuning 00-31,
  Volume 00-07, Pan L / C / r for sounds 0-14; each change sends CC 1 (127, then 16 v - 8), pitch bend (MSB 4 t + 2),
  the pan key and the sound's key at the velocity of its volume, and its release (the TOM sets the sound and plays it
  once); "Set all 15 instruments". Not readable: it starts at the power-on C0 85 (centre, 16, 05). Volume 00 needs
  Option 2 off, pan Option 8 on. Translator: kind `rhythm` (levels, tunings, pans by MIDI key).
- **Branch Library**: the complete dump is the one program dump; **Head Library**: recognise = the dump; isRequest =
  the request; isOwn = F0 01 00 / 0E / 7F; describe names the request, the dump and the Pattern Marker.
- No MIDI channels page (one channel; mode 4's channel-per-sound is the TOM's own). DIN only: nothing to declare.
- Demo mode: a unit with three patterns and a song that answers the request and keeps a load only when it passes the
  OS's check.

## Emulator check

`tools/sequential/tom_board.mjs` runs OS v1.6 on the JS Z80 (`tools/art/emu/z80.mjs`, the Six-Trak board model's
`SciBoard`): ROM, RAM of 8-32 KB, the ACIA on NMI, the 1.024 ms clock on INT, the switch matrix (keys pressed as a user
does), the LED buffer read as the display shows it, U154 and the wonder chip's sound memory (the internal ROMs and a
cartridge image) for the header reads, and every voice start logged. `tools/sequential/check_tom.mjs` (no arguments
needed: the OS at `re/sequential/tom/work/tom16.bin`, the sounds at `re/sequential/tom/fw/x/TOMinbth.bin`, a cartridge
`bas8bth.bin`; or `node tools/sequential/check_tom.mjs ROM SOUNDS [OUT.json]`) runs the editor's codec and messages
against it; **all as the OS**:

1. cleared: a cold start leaves exactly the editor's empty memory (602 bytes), the factory settings and instrument
   table, 8 KB, the 8 sounds of the ROM headers;
2. request: `F0 01 00 F7` is answered with the editor's frame of that memory, byte for byte (1208 bytes);
3. load: two editor-built memories (the demo; a rich one: every sound, pan, tuning, volume, reverse, improv, two-byte
   times, a 3FFF filler, 63/2 x 9, a 120-step sub song, every step kind, pattern 99 in use) kept byte for byte,
   answered back, Memory Status "1 96" / "1 95" = the editor's; an 8102-byte memory kept by a 16 KB board ("1 49"),
   cleared by an 8 KB one (the editor refuses it at 8 KB);
4. refused: song 00 elsewhere, or a last byte not 0: the OS clears itself; the editor marks both and refuses them;
5. record: pattern 12 set on the panel (Time Signature 06/08 "0608", 3 measures, Improv 30 % "on30", Stack "5Ton"),
   the Snare tuned 20 / volume 7 / pan L and the Open Hi Hat 10 / R on Control 1-3, recorded with REVERSE, the
   Trigger Out and a MIDI Crash after a pitch bend (tuning 25) at velocity 40 (volume 3): the codec reads every
   field, the encoder rebuilds the OS's bytes exactly; an improv recording sets I;
6. build: song 03 built in Build Song (patterns, Start Repeat, End Repeat 4, Tempo Change 9 and 5 slower, Volume
   Change 6 and 1 softer, Sub Song 00, Initial Tempo 097 " 097", Human Factor 42, Delete): read and rebuilt exactly;
7. unit functions: Copy/Append to onto an empty pattern = a copy, onto 4/4 = the editor's append (measures added),
   onto another time signature refused; Erase Pattern = 00; songs: copy, append (the source's steps before the end),
   Erase Song = 00; Reframe at tick 30 = the editor's rotation;
8. play: an editor-built song (a repeat, a volume change, a sub song with its own tempo and volume change, a tempo
   change, a reversed note, the Trigger Out) played from MIDI clock with notes out: all 17 hits at the ticks, keys,
   velocities, tune keys and reverse of the editor's plan, every voice's DAC volume = the plan's level, a Pattern
   Marker at each pattern's end, the loop back to the start;
9. mix: the Instruments page's messages set exactly the sounds and values sent (volume 1-7 by velocity; 00 with
   Option 2 off), and "Set all 15 instruments";
10. keys: each key 30-100 plays the editor's sound (Trigger Out and the cartridge keys none without a cartridge); a held
    tune key sets the tuning (the voice's rate from 3400);
11. power on: the instrument table back to C0 85 at power-on, kept with FUNCTION up and down held; the memory kept;
12. texts: the display of all 240 song step codes and the end in Build Song, 8 time signatures, measures, improv %,
    stack, initial tempo and human factor = the editor's texts; the factory "CH01", mode "01", "Co24", Options 1-8;
13. cartridge: a cartridge image's sounds after the internal 8 (its headers), played by keys 48-59.

The whole check runs in `tests/seq-tom.test.js` when the images are in `re/` (about 2 s).

## Found by running the OS

- The tempo table (2FD8 / 30D8) is uneven: from 94 BPM the tick periods are one BPM off and some entries are about 4 %
  slow (97 plays at 94.2 BPM, 101 at 97.9); the editor shows the panel's BPM and writes MIDI files at the BPM played.
- The instrument settings go back to C0 85 at every power-on unless FUNCTION up and down are held (08AA).
- Stopping a new pattern before its first pass ends closes it at tick 3FFF with fillers of 3FFF ticks (the playing loop
  stays beats x measures); the editor re-encodes such a pattern to its loop.
- A sub song that is empty sends the song pointer to a stale place (05D8); an empty pattern stops a song; a repeat
  begun before a sub song and ended inside it continues in the song that called it; Copy/Append to refuses another
  time signature (12B7) and 100 measures or more.
- Program changes are ignored while a pattern plays in PATTERN 2-9 (24C5).

## Sample limits (for the Sampler tools list)

No MIDI or tape sample transfer: the sounds are ROM chips. The internal pair (U155 / U156, 2 x 32 KB) holds 8 sounds
(Bass 1500 bytes, Snare 3068, Tom 1 and Tom 2 8188 each, Open Hi Hat 9468, Closed Hi Hat 2044, Crash 29692, Claps
2812); a 260-series cartridge has two 32 KB chips (CS6 / I610 and CS3 / I611) and up to 7 sounds (15 in all; v1.6
pads an internal set of 7 with the OS's silent sound so cartridge sounds start at 8). Each chip's header, read in
nibbles through U154 from word 1 (the odd bytes' low nibbles): 5, A, the count, then per sound its start (a 16-bit word
address: bits 15-14 pick one of the four chips, ORed with the chip read), its length in words and a flag nibble (bit 0:
the voice's 2-pole filter on; the toms have it; bit 2, set on the hats, crash and claps, is not read by v1.6). Samples
are 8-bit companded (the DAC86: sign and 7-bit mu-law magnitude, 00 / 80 the zero), two per word, mono, no loops (a
sound plays its length once, forwards or reversed), no names. Rate: the OS's voice-length table (3500) assumes a sample
period of (64 - r) x 2 us, r the tuning table's value (3400: 0-57): 500 kHz / (64 - r) = 7.8 kHz at tuning 00, 22.7
kHz at the default 16, 71 kHz at 31 (the wonder chip's own counter is not documented: the OS's table is the evidence).
Tauntek's TOM16 packs 16 cartridge images (64 KB each) into one 8 Mbit EPROM, chosen with v1.6's hidden functions.

## Open

- A hardware check when a TOM is connected (the dump's timing on a real interface; the instrument messages audibly).
- Conveniences: a pattern played from the editor, MIDI clock out to run the unit, the Programmable Footswitch and
  Options documented on a page of their own (they cannot be read or set over MIDI).
