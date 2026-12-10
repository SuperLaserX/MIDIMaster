# Sequential Circuits Drumtraks

A sampling drum machine (Model 400, 1983-1984): 13 drums from 8-bit sound EPROMs on six audio channels (one drum of a
channel at a time), each with a PER INSTRUMENT VOLUME and TUNING of 16 steps, ACCENT, 99 patterns (00-98) of up to 99
measures in any time signature and 99 songs (00-98) of up to 100 steps in 7680 bytes of battery-backed memory (3289
notes), a four-digit LED display, cassette and clock sync, and MIDI. Catalog id `sequential-drumtraks` (type `drm`:
the Drum machines family by type, no families.js rule needed).

Editor: `js/devices/defs/seq-drumtraks.js` (definition: the memory and mix objects, the mix messages, Branch / Head
Library hooks, demo unit), `seq-drumtraks-data.js` (the memory codec: songs, patterns, tables, the dump),
`seq-drumtraks-ui.js` (Get / Send of the memory for the pages), `seq-drumtraks-patterns.js` (the Patterns page),
`seq-drumtraks-songs.js` (the Songs page). Tests: `tests/seq-drumtraks.test.js`. No unit was connected: everything was
checked by running the Drumtraks's own OS v0.5 in an emulator ("Emulator check" below), not on hardware.

Over MIDI the Drumtraks sends and takes **its whole program** (every song and pattern) as one System Exclusive dump,
plays its drums from notes, keeps CC 1 / pitch bend as the volume / tuning of the next drum played, and follows Song
Select, Start, Stop and Clock. Its mix (each drum's volume and tuning) and its MIDI channel are not in the dump: no
message reads them (2100-2119 and 21FD lie below the dumped 2200-3FFF).

## Sources

| What | Where |
|---|---|
| OS v0.5: 8 KB, Z80 (md5 7a9303ef...) | `z:\firmwares\Sequential Circuits DRUMTRAKS OS v0.5.zip` -> `re/sequential/drumtraks/work/dt05.bin`; listing `work/dt05.lst` (`tools/sequential/z80_listing.py`) |
| OS v0.4: 8 KB (md5 a9c63494...) | `...DRUMTRAKS OS v0.4.zip` -> `work/dt04.bin`: see below, not runnable |
| Sound EPROMs (the factory set and others: Bass, Snare, Rim, Toms, Hats, Perc 1 / 2, Crash and Ride in four 2764s each, and extra sounds) | `Sequential Circuits (SCI) Drumtraks Sounds EPROM dump.zip` |
| Operation Manual CM400A (November 1983, 75 pages, scanned) with the "400 DRUMTRAKS MIDI IMPLEMENTATION" (December 17, 1983) and its Tables 1-7 | polynominal.com's Drumtraks page -> `re/sequential/drumtraks/dl/manual.pdf`; OCR text `dl/manual_ocr.txt` |
| Service manual (scanned) | the same page -> `dl/service.pdf` |

**v0.4** is not a usable image: it is the v0.5 program (the same code, shifted where they differ) with about a third
of its 1-bits missing (bits 0, 1 and 7 most; e.g. `3E 0F D3 E4 ED 56 31 FC` reads `3C 0C 50 64 6C 56 30 7C`), a failed
read. Its receiver for `F0 01 00` / `F0 01 06` can still be made out at 0BC2 (v0.5's 0CAE, 271 bytes on), so the
editor's messages are the same; the memory layout cannot be checked in it.

The unit's display shows only digits and a few letters (T for tempo, U for a volume change, E for a song's end, Er for
ERASE INSTRUMENT): the editor's names are the panel's and the MIDI implementation's (SELECT PATTERN FUNCTIONS: PATTERN
#, RECORD MODE, ERASE INSTRUMENT, ERROR CORRECT, SWING %, TIME SIGNATURE, # OF MEASURES, ERASE PATTERN, COPY/APPEND
TO; SELECT SONG FUNCTIONS: SONG #, ERASE SONG, COPY/APPEND TO, BUILD MODE with PATTERN #, VOL CHANGE, TEMPO CHANGE,
INSERT, DELETE; the drums as Table 7 names them), and the values are the ones its display shows (tempo 40-250 BPM
from the table at 1E37, swing 50-70 % from 1F8F, error correct and beat note 1/2 ... 1/96 from 1F85).

## The hardware (from the OS)

ROM 0000-1FFF; RAM 2000-3FFF (battery backed: 2100-2119 the mix, 21FD the MIDI channel, 2200-3FFF the program);
6850 ACIA: status / receive E000 / E001, control / transmit C000 / C001, its interrupt on NMI through a gate on port
F4 bit 3 (the handler pulses it at 0086); 8253 at FC-FF (counter 0 / 417, counter 1 / tempo number + 24 at 2 MHz: 48
interrupts a quarter note on RST 38h when port F4 bit 0 selects the internal clock; counter 2 times the knobs, IN FE);
switch matrix: row written to port E4 (9-14, bit 3 the strobe), six columns on port 20 (9: SELECT SONG FUNCTIONS,
SELECT PATTERN FUNCTIONS, -, -, RUN/STOP, ENTER; 10: BASS, ACCENT, TEMPO FASTER, SLOWER; 11 / 12: drums 1-6 / 7-12; 13
/ 14: keys 0-9, INC, DEC); port 40 the footswitches and the cassette input; the voices: a channel's trigger on port
F0, its sample select on EC, its volume and rate on E8 (tables 1EB7: channel, mask, bits, trigger; 1FD7 volume curve;
1D30 the 16 rates of each drum).

## MIDI implementation (OS v0.5)

Received (the parser 0AF3; Omni On at power-up, Omni Off on CC 124 listens to the channel at 21FD, 15 from the factory):

- **Note on** 35-58 (Table 1, the table 1FE7): Bass 35/36, Rim 37, Snare 38/40, Claps 39, Tom 1 41/43, Closed
  Hi-Hat 42/44, Tom 2 45/47, Open Hi-Hat 46, Crash 49, Ride 51, Tamb 54, Cowbell 56, Cabasa 58; others ignored.
  Velocity 64 plays at the drum's own volume, any other sets the hit's volume to velocity / 8 (after one such note,
  64 too is taken as 8: 21A0 bit 4 stays set). Keys 65-80 held set the tuning of the notes played (65 = 15 ... 80 =
  0; 81-84 = 0) and re-strike a held drum at it. In RECORD MODE a received note is recorded with its own volume and
  tuning (a three-byte event).
- **Note off** (or velocity 0) of the last key: ends a pending CC 1 / bend (0C38).
- **CC 1**: the volume (0-15) the next note sets as its drum's volume (the value / 8 once any value of 64 or more has
  come since power-up, else / 2, at most 15). **Pitch bend**: the tuning (15 - MSB / 8) the next note sets as its
  drum's tuning. Both stay the drum's mix (the PER INSTRUMENT knobs' memory). **CC 124 / 125**: Omni Off / On.
- **Song Select** (F3 nn, 0-99): only at PATTERN # or SONG #: switches to SONG # and selects the song.
- **Start / Continue / Stop / Clock**: ignored unless MIDI clock is chosen on the panel (TEMPO FASTER + SLOWER held,
  ENTER, DEC three times; v0.5 does not switch to it on a Start, unlike the manual). Then RUN waits for the clock;
  Start restarts the running pattern or song from its start, Stop stops, each Clock is one tick (24 a quarter note).
- **`F0 01 00`** (the F7 is not read): the Program Dump Request: the OS answers at once with the dump (interrupts off
  while it sends: about 5 s).
- **`F0 01 06 <15360 nibbles>`**: a Program Dump: 7680 bytes into 2200-3FFF (the low nibble first; the F7 is not read)
  and a restart (JP 0000). At the restart (1113) the memory is kept only if song 00 starts at 2392 and the byte before
  each of patterns 01-99 has bit 7 set; else everything is cleared (1130: empty songs and patterns, the mix back to
  12 / 8, the channel to 15). FD (an undefined status byte) is taken by the NMI as the MIDI test's loop-back mark.

ENTER + 5 (the manual: "Disable Pads Out") switches received notes off and on in v0.5 (21A9: they neither sound nor
record, 0B7C).

Sent: Pads Out (ENTER + 4 switches it on and off; panel hits and sequence playback, not received notes): `9n T 40 K V K 00
T 00`: the tune key T = 80 - tuning at velocity 64, the drum's key K (1D23: 36 40 37 43 47 49 51 44 46 39 54 56 58)
at its volume x 8 (1 for 0), both released (1012; the manual's 1983 chart shows only K). Song Select when a song is
picked. Start (FA) on RUN, a Clock (F8) each tick while playing, Stop (FC). **Pattern Marker** `F0 01 7F F7` at the
end of every pattern (0465). ENTER + 3: the Program Dump Request `F0 01 00 F7` (to load another Drumtraks's program).
ENTER + 7 sends FD and waits for it back (the MIDI test).

## The program memory (the dump; Tables 2-7, checked against the OS)

The manual's Table 2 swaps the pointer tables; the OS (1113, 1141, 1B41, 1B55) and every dump have:

| Bytes | Address | What |
|---|---|---|
| 000-0C7 | 2200 | song pointers 00-99 (little-endian); song 00 always at 2392 |
| 0C8-18F | 22C8 | pattern pointers 00-99 |
| 190-191 | 2390 | the end of song 99 |
| 192- | 2392 | songs, packed upward (song k ends where song k+1 starts) |
| | | free memory (whatever it held: never read) |
| -1DFF | -3FFF | patterns, packed down to the end (pattern 99 ends at 3FFF) |

A cleared memory (1130): songs `80 C0` from 2392, patterns `04 05 81 00 80` from 3E0C; 6578 bytes free. The OS's
"% memory remaining" (hold INC and DEC, 1C28) is 1 + free bytes / 66, at most 99.

**Song** (Table 5; played at 032B-0399): the initial tempo (0-127, the tempo number; 80h none: the panel's tempo),
then steps: 00-63h a pattern (00-99), `100s vvvv` a volume change, `101s tttt` a tempo change (s = 1: softer / slower,
by vvvv / tttt 0-15: the panel's DEC; the tempo number goes up, 035C), E0h an empty step (inserted and not set: skipped),
C0h the end. Volume changes add up (-15..+15, 0375) and stay through the loop, as tempo changes do.

**Pattern** (Table 6; 08C8 reads the prologue, 00FE plays the events): `d2 nnnnnnn` beats per measure (1-99),
`d1 sss eeee` swing (0-5: 50 54 58 62 66 70 %) and error correct (0-9: 1/2 1/4 1/6 1/8 1/12 1/16 1/24 1/32 1/48 1/96),
`d0 mmmmmmm` # of measures (1-99), d2 d1 d0 the beat note (0-7: 1/2 ... 1/32); then events: `time, 00EA dddd` (two
bytes) or `time, 01EA dddd, vvvv pppp` (three bytes: the hit's own volume and tuning), `time, 1xxx xxxx` the END. The
time is the ticks since the event before (24 a quarter note); E (clock extend) makes an event time only: the OS's
fillers (`FC 20`: 252 ticks, when a gap is longer, 1A47) and notes taken out by ERASE INSTRUMENT (E set, the rest kept,
018F); A accent (80 more volume units); d the drum (Table 7). The loop is the END's tick: the time signature's length,
longer after COPY/APPEND TO (the prologue keeps the destination's settings). An empty pattern has its END at 0 (RUN
stops at once). Swing changes only when the beat note is 1/4 and is played, not stored in the times.

## The editor

- **Memory** page (`memory` object, 7680 bytes): Get (the dump request), Send (the whole memory; refused when it would
  not pass the OS's check), the memory remaining, free bytes, patterns with notes, songs built. Translator: kind
  `sequence`, exact within the family (another model's patterns do not translate).
- **Patterns** page: patterns 00-98 by number with a summary; Beats per measure, Beat note, # of measures, Error
  correct, Swing; the loop's length; the notes on a grid (a row per drum named as the panel's keys, `drum-pads.js`; a
  column per step of a chosen note value, the pattern's error correct first; notes between steps drawn narrower and
  listed); a picked note's tick, drum, accent and own volume / tuning (Mix = the two-byte event); every note in a
  list; Copy to / Append to / Erase pattern as the OS does them; MIDI files out (24 ticks a quarter, channel 10, the
  keys the Drumtraks sends, velocity = volume x 8, +31 accented) and in (keys 35-58; 112 and up accented). Changes stay
  in the editor until sent.
- **Songs** page: songs 00-98; the initial tempo (None or one of the 128 tempo numbers, by BPM); steps (Pattern,
  Volume change, Tempo change, Empty step) with Insert / Delete / move; the tempo and volume in force after each step;
  Copy / Append (the appended song's initial tempo dropped, as the manual says) / Erase; Song Select to the unit; the
  song as a MIDI file (its patterns in order, tempo changes as tempo events, volume changes in the velocities).
- **Instruments** page (`mix` object, 26 bytes: 13 volumes, 13 tunings, 00-15 as the knobs show): each change sets
  that drum on the unit (CC 1 at 127, CC 1 at volume x 8 + 4, the drum's key, its release; or pitch bend with MSB
  (15 - tuning) x 8 + 4, the key, its release: never a bend back to the centre, which the OS would keep as tuning 07);
  "Set all 13 instruments". Not readable: it starts at a cleared unit's 12 / 8. Translator: kind `rhythm` (levels and
  tunings by MIDI key; by key from other kits).
- **Branch Library**: the complete dump is the one program dump (one item); **Head Library**: recognise = the dump;
  isRequest = the request; isOwn = F0 01 00 / 06 / 7F; describe names the request, the dump and the Pattern Marker.
- No MIDI channels page (one channel). DIN only: nothing to declare (`link`).
- Demo mode: a unit with three patterns and a song that answers the request and keeps a load only when it passes the
  OS's check.

## Emulator check

`tools/sequential/drumtraks_board.mjs` runs OS v0.5 on the JS Z80 (`tools/art/emu/z80.mjs`, the Six-Trak board
model's `SciBoard`): ROM, RAM, the ACIA on NMI with its gate, the 8253 tempo clock on RST 38h, the switch matrix
(panel keys pressed as a user does), the voice ports. `tools/sequential/check_drumtraks.mjs` runs the editor's codec
and messages against it (results in `re/sequential/drumtraks/work/check.json`); **all as the OS**:

1. cleared: a cold start leaves exactly the editor's empty memory, the mix 12 / 8, channel 15;
2. request: `F0 01 00 F7` is answered with the editor's frame of that memory, byte for byte (15364 bytes);
3. load: two editor-built memories (the demo; a rich one: fillers, three-byte notes, all 13 drums, an appended loop,
   every beat note, a 100-step song, tempo 0 and 127) sent at full MIDI speed: kept byte for byte, the OS's free count
   (2043) = the editor's, a request answers them back;
4. refused: song 00 not at 2392, or a pattern's previous byte without bit 7: the OS clears the memory; the editor
   marks both invalid and Send refuses them;
5. record: pattern 05 set on the panel (TIME SIGNATURE 03, # OF MEASURES 06, SWING +3, ERROR CORRECT 1/8 while
   recording), recorded at 100 BPM from MIDI notes (velocity 64, 100, 40) and a panel hit with ACCENT held: the codec
   reads 3/4, 6 measures, 62 %, 1/8, loop 432, the five notes at their ticks with their volumes; the encoder rebuilds
   the OS's bytes exactly, its 252-tick filler included;
6. build: song 03 built in BUILD MODE (patterns, VOL CHANGE DEC 2, TEMPO CHANGE INC 4, the initial tempo with FASTER
   held, INSERT): read as P5 P5 E V-2 T+4 P7 with the tempo the panel had; rebuilt exactly;
7. unit functions: COPY/APPEND TO onto an empty pattern = Copy to; onto a pattern with notes = the Patterns page's
   Append (same bytes); ERASE PATTERN = `04 05 81 00 80`; ERASE SONG = `80 C0`;
8. play: an editor-built song (patterns, a volume change, a tempo change, an empty step) played from MIDI clock with
   Pads Out on: all 21 hits at the ticks of the editor's song plan with their keys, volumes (x 8) and tune keys, a
   Pattern Marker at each pattern's end, the loop back to the start;
9. mix: the Instruments page's messages set exactly the drums and values sent (2100 / 210D), and "Set all";
10. keys: each key 30-62 strikes Table 1's drum (by the channel trigger, sample select and rate the OS writes; Tom 1
    and Tom 2 share a sample, told apart by their rates) or nothing; the drums' channels are the specifications'; a
    held key 70 sets the snare's tuning to 10.

The whole check runs in `tests/seq-drumtraks.test.js` when the image is in `re/` (about 1 s).

## Sample limits (for the Sampler tools list)

The sounds are on socketed EPROMs, replaced by burning new ones (no MIDI or cassette sample transfer): 8-bit
companded samples (the dump set's notes: "compatible with Oberheim DX or DMX and Linn drum machine" EPROMs), 2732 (4
KB) or 2764 (8 KB) per sound (Bass, Snare, Rim 4 KB; Tom, Hats, the two Perc pairs 8 KB; Crash and Ride four 2764s
each, 32 KB), one sound per drum key (13), played at the drum's rate: 16 tuning steps (the table 1D30). The editor has
no sample tools for it.

## Open

- A hardware check when a Drumtraks is connected (the dump's timing on a real interface; the mix messages audibly).
- v0.4: only if a good read of its EPROM turns up.
- Conveniences: a pattern played from the editor, swing shown on the grid, MIDI clock out to run the unit.
