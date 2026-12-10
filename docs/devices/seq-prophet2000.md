# Sequential Circuits Prophet 2000 / 2002 / 2002+

12-bit sampler (1985-1987): eight voices with analog filters (CEM3379) and amplifiers, a 3.5" disk drive; the 2000 is
a 61-key velocity keyboard, the 2002 and 2002+ are racks. 16 sounds (each a sample with its analog settings) in two
memory halves, 16 maps (keyboard layouts with a global scaling of the sounds' settings), 12 presets (two maps, the
keyboard mode, LFO, stack, arpeggiator and MIDI setup). One editor serves all three models (catalog ids
`sequential-prophet2000` and `sequential-prophet2002`): their OSes share the MIDI receiver and senders byte for byte.

Editor: `js/devices/defs/seq-prophet2000.js` (objects, texts, translators, demo unit, live sending, copies),
`seq-prophet2000-format.js` (messages, Sample Dump, the memory flows, backup / restore, Prophet2012's files, the OS's key
layout and map scaling), `seq-prophet2000-samples.js` (the Samples page), `seq-prophet2000-keymaps.js` (the Key Maps
page). Tests: `tests/seq-prophet2000.test.js`. No unit was connected: everything was checked by running the unit's own
OS in an emulator ("Emulator check" below), not on hardware. The features of the user's own editor, Prophet2012, were
read from its code and built where the OS supports them ("Prophet2012" below).

## Sources

| What | Where |
|---|---|
| OS 4.3B (Prophet 2000, and the 2002+: both archives hold the same image) | `z:\firmwares\Prophet 2000 4.3.zip`, `...Prophet 2002+ (2002 plus) [v4.3B].zip` -> `re/sequential/prophet2000/work/p2000_43b.bin` (md5 3183690a...) |
| OS 4.x (an earlier 4.x; the image has no version text) | `...Prophet 2000 (v4.xx).zip` -> `work/p2000_4xx.bin` |
| OS 3.0 (2000) | `Prophet_P2000_V3.0.zip` -> `work/p2000_30.bin` |
| OS 3.1 (2002): A = the 2000's v3.0 with 30 hooks, B = a second ROM (its code at 7000-7513) | `Sequential_Circuits_Prophet_2002_V3.1.zip` -> `work/p2002_31a.bin`, `p2002_31b.bin` |
| Owner's manual CM2000C with the "Prophet 2000 System Exclusive, V3.0 Firmware" document (pages 8-16 to 8-28) and the addendum CN2000-2 | synthfool.com (`re/sequential/prophet2000/docs/p2000_owners_manual.pdf`, scanned: pages read as images) |
| Service manual (schematics) | synthfool.com (`docs/p2000_service_manual.pdf`) |
| French manual (CM2000B) | audiofanzine.com (`docs/prophet-2000-2002-manuel-fr.pdf`) |
| "The New Standard" (the Sample Dump Standard on the Prophet 2000), Music Technology, Dec 1986 | muzines.co.uk |
| Prophet2012 (Marius Goebel, 2018 build; the user's installed editor) | copied from `C:\Program Files (x86)\Prophet2012\` into `re/sequential/prophet2000/prophet2012/` (md5 232e37d9...), read statically only (never run): Ghidra project `re/sequential/prophet2000/p2012ghidra`, decompile `p2012work/p2012.c` (0x469000-0x4d9000, its own code), strings and their references `p2012work/strings.txt`, `p2012.c.xrefs`; helper listings in `p2012work/` |

Ghidra project `re/sequential/prophet2000/ghidra` (headless; `ghscripts/P2kSetup.java` maps RAM / I/O and DP = 52h,
`P2kDecomp.java` makes functions at every call target, at the parameter tables' handlers and at the gaps, then
decompiles all: `work/p43b.c` and the listing `work/p43b.c.lst`, 399 functions). Other listings: `work/*.lst`
(`tools/yamaha/m6809_dis.py`).

## The hardware (from the OS code)

A 6809 (2 MHz assumed: the Sample Dump header wait comes out at the documented "at least two seconds").

| Address | What |
|---|---|
| 0000-0003 | 8253: counter 0 the tune clock, counter 1 the ACIA clock (F0 01 7A n F7 loads it: 500000 / n baud), counter 2 the analog inputs' conversion timer (knob, wheels: channel in RAM 5252) |
| 1000-1003 | disk controller (WD177x-style) |
| 2000 / 2040 | sample memory write port (high nibble, then the low byte writes the word and steps the write channel) |
| 2080-21D0 | status, display / LEDs, panel column select (2140), voice latches |
| 21E0-21FF | four sample address generators (21E0 read channel, 21E8 write channel; registers 3-5 an address, bit 7 of 3 marks the end address) |
| 3000 / 3001 | 6850 ACIA (MIDI), FIRQ |
| 4000 | the keyboard processor's latch (IRQ) |
| 4001 | panel switch rows; 4004 / 4005 sample memory read port; 4006 footswitches (bit 0 AUX, bit 1 alternate release, 0 = down) |
| 5000-7FFF | RAM (DP 52xx). 4.3B: sound records 534A (16 x 76), presets 1-6 580A, maps 1-8 5924, presets 7-12 59D4, maps 9-16 5AEE; with two memories the second set at 6000 / 7000 |
| 8000-FFFF | the OS EPROM (vectors: reset 90F6, FIRQ E527, IRQ through RAM 5000 = E571) |

Sample memory: 12-bit words, 256K (a 2000), 512K (expanded 2000, 2002) or 1M words (two 512K memories); the OS sizes it
at reset by writing a word at 0E0000 and 060000 and reading it back (9296). The display: two 7-segment digits and a
sign / "1" column (RAM 523C-523E); the 7-segment texts are at D827-D92A, the parameter matrix tables at D92C-DC01 (66
entries: class, min, max, the record offset or handler, display routine, text list, EXECUTE handler).

### The OS versions

- 3.0 and 4.x / 4.3B: the same SysEx receiver (FB32 in 4.3B, F966 in 3.0) and senders; the parameter ranges are the
  same except DYNAMIC ALLOCATION (0-1 in 3.x, 0-2 in 4.x: "FO", notes play the selected sound).
- 4.3B only: two memories (a 1M-word unit, RAM 5348): program changes 12-23 select presets 1-12 of the second memory
  (F9B3), every message works on the memory selected.
- 2002 v3.1 = 2000 v3.0 with 30 hooks (103 bytes) into its second ROM, for the 2002's own board (signature AAh at
  6E80; program change and channel handling, F829 / F6D6 / F779); the SysEx receiver and senders are unchanged. Not
  emulated (its board is not documented); the v3.0 run covers its MIDI SysEx.

## MIDI implementation (the OS's receiver and senders)

| Received | Meaning |
|---|---|
| `F0 01 00 pp F7` | request: pp 00-0F sound 1-16, 40-4B preset 1-12, 60-6F map 1-16; it becomes the current one and is answered (a preset request also selects the preset, which sends its program change with option 3 on). Other pp ignored. The F7 is not needed. **A preset request answers with the preset that was selected** (FBE7 writes 532D and calls 9BC7, which only marks the new preset for the main loop; F4C1 then sends from <47>, the current one) and the main loop selects the new one afterwards (9BE1 / A7A8): asked twice, the second answer is the preset asked for (Prophet2012 asks twice too). A preset dump right behind its request (no gap) still goes into the preset selected before; after the editor's 120 ms gap it goes into the new one. Sound and map requests select first (C3D8 / C205) and answer with their own record |
| `F0 01 11 pp <data> F7` | a dump, each byte as two: **the low nibble first**, then the high nibble in bits 3-6 (b1 = v & 0F, b2 = (v >> 1) & 78; the OS rebuilds b1 \| b2 << 1, FC80). pp 00-3F a sound (152 bytes), 40-5F a preset (94), 60-7D a map (44). **The dump goes into the current sound / preset / map; pp's number is ignored.** A sound with pp 00-2F keeps the current sound's memory positions (SBEG and SFIN kept, the other six moved by the SBEG difference), root key and map slots (bytes 46, 48-71); pp 30-3F takes everything as sent |
| `F0 01 11 7E ss F7` | delete: ss 00-0F a sound, 10 half A, 11 half B, 12 all; about 3.4 s (the sounds above move down), then ACK `F0 7E cc 7F pp F7` (pp: the last Sample Dump packet number it handled, 00 after power-on; a waiting Sample Dump handshake looks the same, so the editor drops waiting handshakes before a delete or recover) |
| `F0 01 11 7F ss F7` | recover memory of sound ss: trims before START and after SEND to the 1K boundary, moves the sounds above down, fixes the half's used count; about 3.5 s, then ACK |
| `F0 01 7A nn F7` | MIDI speed: 500000 / nn baud (10h normal, 08 double), nn below 4 ignored; the OS clears its MIDI buffers and waits |
| `F0 01 7E F7` | all eight MIDI options on (RAM 5283 only: until another preset is selected) |
| `F0 7E cc 03 ss 00 F7` | Sample Dump request (ss 00-0F; the sound becomes the current one). A sound never sampled answers CANCEL |
| `F0 7E cc 01 ...` | Sample Dump header: the sample goes into the current sound's memory (below) |
| Note on / off, CC 1-4 (mod), 7 (volume), 64 / 69 (alternate release), 122 (local), 123 (all notes off), pressure, pitch bend, program change 0-11 (4.3B: 0-23) | as the manual (CM2000C 8-10 to 8-15); receive options: bit 4 mod wheel, 5 pitch wheel, 6 program changes, 7 pressure |
| F8 / FA / FC | the arpeggiator's MIDI clock |

| Sent | When |
|---|---|
| `F0 01 11 pp <data> F7` | the answer to a request (pp = the requested number) |
| `F0 7E cc 01 ...` + packets | the answer to a Sample Dump request (below) |
| ACK / NAK / CANCEL | Sample Dump handshakes; ACK after a delete or recover |
| Program change, notes, mod / pitch wheel, pressure, CC 69, F8 / FA / FC | with the preset's transmit options (bit 0 mod wheel, 1 pitch wheel, 2 program changes, 3 mod wheel as pressure) |

### Sample Dump (the OS's own conventions)

- **Out** (F52E): header with 12 bits, the period of the sound's rate (FA00 / 7D00 / 5DC0 ns: 15625 / 31250 / 41667 Hz),
  **length = SFIN - SBEG while it sends SFIN - SBEG + 1 words** (the whole memory of the sound, not START-END), the
  sustain loop relative to SBEG, loop type 00; it waits about 2.7 s for ACK / WAIT / CANCEL (anything else ends it;
  nothing: open loop), then 60 words a packet (v >> 5, v << 2 & 7C) and about 20 ms for each packet's handshake (ACK:
  the next, WAIT: holds, timeout: the next). **The last packet is short**: F701 pads it with fewer bytes than it lacks
  (words left - 1 bytes), so it carries 121 - y data bytes. **A NAK is honoured only when the packet number equals
  the high byte of SBEG** (F6B6 compares RAM 5207, which holds SBEG's high byte there; the last packet's path reads
  the number right): in practice only the last packet is resent.
- **In** (FDB9): any format (2, 3 or 4 bytes a word; above 12 bits the 13th bit rounds), ACK after the header and each
  good packet, NAK on a bad checksum (a NAK the sender misses: the next packet number is taken as "go on"), CANCEL
  when the sound's memory is full (no handshake for that packet). The header's number and rate are ignored; **its
  length is taken as the last word's index**: SEND = SBEG + length (clamped to SFIN), the loop clamped into it, both
  loops at the sustain loop, START = SBEG, SAMSTAT 31h; it takes SEND - SBEG + 1 words. A status byte ends it (CANCEL),
  an early F7 is a bad packet. After every Sample Dump it receives it writes zeros at 3FFFD-3FFFF (AB8B).
- The editor sends length = words - 1 and the words; the OS's CANCEL after the packet that fills it ends the send.

### The memory and a new sample

Sounds 1-8 live in half A, 9-16 in half B (128K or 256K words a half). The OS keeps each half's used memory as a count
(RAM 525B / 525D, 256-word units; 525F / 5261 for the second memory); SIZE on the panel allocates a deleted sound at
the top (B960 / C0A7), a delete or recover moves the sounds above down and fixes the count, a sound dump with forced
positions (30h + n) does not. The Samples page follows the System Exclusive document's recipe when a sample does not
fit the sound's memory: delete the sound, request it (current), send it as 30h + n with SBEG at the top of its half
and SFIN 1K above the 1K boundary after the sample, recover its memory (SFIN trimmed, the count right), request it,
Sample Dump, then the sound dump (pp = n) with the rate and loop. The editor keeps the last 1K of half A's 256K free
(3FFFD-3FFFF are zeroed after each Sample Dump).

## The sound (76 bytes)

| Bytes | Name (panel / document) | Values (the display) |
|---|---|---|
| 0, 1, 2, 3, 4 | Amplifier RELEASE, alternate release, DECAY, SUSTAIN, ATTACK | rates 1-63 (63 "in", infinite), attack 0-62, sustain 0-255 ("OF" at 0, else / 2) |
| 5 | VELOCITY AMPLIFIER PEAK | -127..+127 (128 = 0) |
| 6-11 | Filter release, alternate release, decay, sustain, attack, VELOCITY FILTER PEAK | as 0-5 |
| 12-13 | RESONANCE (16 bits) | the panel's 256 steps (v << 6 \| 3F); shown v / 2 |
| 14-15 | CUT-OFF (16 bits) | 256 steps (v << 7, 7F in the low bits when v is odd); shown v / 2 |
| 16 | ENVELOPE AMOUNT | -127..+127 |
| 17 | KEYBOARD TRACK | 0-255 shown / 2 (the document says bipolar; the display routine C653 shows it unsigned) |
| 18, 19 | VELOCITY ATTACK RATE, RELEASE RATE | -127..+127 |
| 20-43 | SBEG, START, SUST, SUSEND, SRELST, SREND, SEND, SFIN (3 bytes each, word addresses) | dumps carry bits 0-18 (F48B); bit 19 = the second memory inside the OS |
| 44 | SAMSTAT | bit 0 sustain loop, 1 release loop, 2 release loop back-and-forth (MODE "bF"; it turns the sustain loop off, C6B1), 3 REVERSE SAMPLE ("rE"), 4 in memory (0 = deleted), 5 sampled; bits 6-7 never stored |
| 45 | VELOCITY SAMPLE START POINT | -127..+127 |
| 46 | root key (TUNE SAMPLE) | 21-108 as notes (24 = C0, 36 = C1 the 2000's lowest key; A447) |
| 47 | tune table (TUNE SAMPLE's INC / DEC) | 0-22, about 4.5 cents flat each; the display keeps the root key |
| 48-55 | per map slot 1-8 of the sound's half: transposition | signed; shown as the note the root plays at; 58h = "OF" (not in the map) (BUILD KEYBOARD MAP, C924) |
| 56-63 | high key in map slot 1-8 | notes |
| 64-71 | RELATIVE MIX in map slot 1-8 | 0-255 shown / 2 |
| 72 | SRATE (RATE) | FF "16", 00 "31", 01 "42" (kHz) |
| 73-75 | not used | the OS keeps and sends them; no code reads them (checked) |

## The preset (47 bytes)

| Bytes | Name | Values |
|---|---|---|
| 0-1, 2-3 | SELECT MAPS left, right: map 0-7 within the half, the half | maps 1-8, 9 A b C d E F G |
| 4, 5, 6 | LFO RATE, INITIAL AMOUNT, VELOCITY AMOUNT | rate "dC" at 0 else / 2; amount / 2; velocity -127..+127 |
| 7, 8, 9 | VIBRATO, FILTER, AMP | OF, LF, in (off, LFO, inverted) |
| 10 | KEYBOARD MODE | ME SP rO LO LA PC VS VC MC |
| 11 | SPLIT POINT | notes |
| 12 | TRANSPOSE | -12..+12 |
| 13 | DYNAMIC ALLOCATION | OF, On, FO (4.x) |
| 14 | VELOCITY THRESHOLD | 0-127 |
| 15 | STACK NUMBER OF VOICES: bits 0-1 (1 2 4 8), bit 5 stack on with the preset ("+"); other bits never set | |
| 16, 17 | STACK DELAY 0-127, DETUNE 0-63 | |
| 18 | ARP MODE: bits 0-2 (Ud UP dn AS rA), bit 4 arpeggiator on with the preset; other bits never set | |
| 19, 20, 21, 22 | NUMBER OF OCTAVES 1-3, REPEATS PER KEY (1 2 3 4 8 16 rA), RATE ("MI" = MIDI clock, 1-199, +00..+55 = 200-255), TRANSPOSE (nL AL ET) | |
| 23 | ARPTRANON: "not used" (the document); no code reads it (checked) | |
| 24, 25 | ARP SPLIT POINT (note), split type OF / above / below | |
| 26 | PITCH WHEEL RANGE (1-4 semitones) | |
| 27 | MIDI MODES: 0 1 3A 3b 4 1. 3.A 3.b 4. (the point = voice expansion) | |
| 28 | MIDI OPTIONS 1-8 = bits 0-7: transmit mod wheel, pitch wheel, program changes, mod wheel as pressure; receive mod wheel, pitch wheel, program changes, pressure. **The System Exclusive document lists the bits the other way round**; the OS's code (F319, F36B, F416 send; F941, FA00, F9CF, F99A receive) and the French manual's option list give this order | |
| 29, 30 | right channel (3B), base / left channel (0-15 = 1-16) | |
| 31-46 | not used: kept, never read (checked) | |

## The map (22 bytes): global patch scaling

Scalings of the same setting of every sound in the map, 0-255 = 0-200 % (128 = unchanged), shown as the value - 128
with a point (the map's MAP NUMBER EXECUTE: RAM 5264, CB27; the knob, INC and DEC change the byte): amp release,
alternate release, decay, sustain, attack, peak; filter release, alternate release, decay, sustain, attack, peak;
resonance, 13 (not used), cut-off, 15 (not used), envelope amount, keyboard track, velocity attack, velocity release,
20 REVERSE SAMPLE (the voice start tests **bit 7**: clear = the map plays its sounds reversed, A75F; the document says
bit 3), 21 velocity sample start. Bytes 13 and 15: "always 80H" (the document), never read (checked).

## What a map plays (the OS's own tables)

When a preset is selected (and after map edits) the OS builds, for its left and right map, a table of the 88 keys and
a scaled copy of the eight sounds of the map's half; the voices play from these. The editor works both out the same
way (Key Maps page; `keyMap`, `scaledSound` in the format file) and the emulator check compares them with the OS's RAM
(4.3B: keys at 5086 / 50DE, scaled sounds at 5B9E / 5C4E; 7394 / 7444 for the second memory).

- **Keys (A4F2, A59F).** Each sampled sound of the half whose transposition in the map's slot is below 58h marks one
  key: with note = root key + transposition, the mark is note + 12 (31 kHz), + 7 (42 kHz) or + 24 (16 kHz) when that is
  lower than the sound's high key (clamped to 21-108); otherwise the high key, raised to at least note - 30 / - 35 / - 18
  (and A-1). A later sound overwrites an earlier one's mark. Then, from the top key down, every unmarked key takes the
  sound of the next mark above it; keys above the highest mark play nothing. (In merge mode, ME, the left and right
  tables are merged instead, A46F.)
- **Scaling (A5BF, A67A, A6DF).** Bytes 0-11 (the two envelopes and velocity peaks), 16-19 (envelope amount, keyboard
  track, velocity attack / release) and 21 (the sound's byte 45, velocity sample start): map byte x sound byte / 128;
  a product of 8000h or more gives the maximum; then clamped to the parameter matrix's range for that setting (D96E /
  D9B0: rates 1-63, attacks 0-62, the rest 0-255). Bipolar values are scaled from their stored byte, so a scaling above
  128 also moves their 0 up (an envelope amount of 0 with the map at 255 plays +127). Resonance (12-13) and cut-off
  (14-15) are scaled as words (map x word / 128, at most 3FFF / 7FFF). Byte 20 is the sound's sample status with bit 3
  cleared and set again when the map's REVERSE has bit 7 clear (A759-A772). A voice uses the scaled copy, or the sound
  itself in some panel states (D7A3 / D7AE).

## The whole unit: backup and restore

Backup (Samples page, "Back up all (.p2k)"): the 16 sound records, the 12 presets (each asked twice), the 16 maps, and
by Sample Dump the memory of every sampled sound (SBEG..SFIN, SFIN - SBEG + 1 words), kept as a Prophet2012 data file.

Restore ("Restore (.p2k)", from a file made here or by Prophet2012): delete everything (7E 12, ACK), then for each
sound in order: a sampled one gets memory at the top of its half (30h + n, SBEG = the top, SFIN 1K above), recovered
(7F n: the OS counts it), its words by Sample Dump (padded with silence to its memory: a .p2k keeps SFIN - SBEG words),
then its record moved to the new memory and sent as 30h + n (settings, loops, root key, map slots); a sound without a
sample gets its settings, root key and map slots on its deleted memory. Then each map and preset after its request,
and preset 1 selected. The emulator check backs up a unit, writes and reads the .p2k file, restores it into a second
unit with other contents and reads that back: every record, preset, map and word equal; each half's used count (525B
/ 525D, 256-word units) equals the memory the sounds hold.

**Where Prophet2012 and the OS disagree:** Prophet2012's restore deletes everything and then sends each sound as
30h + n with positions it lays out itself (remapMemory: 1K blocks from 0 and from the half's base), its sample, and the
record again, and never recovers. The OS keeps each half's used count only on delete and recover (a forced dump does
not touch it), so after that restore the count is 0 (checked: the emulator after Prophet2012's order) and the next SIZE
or recording on the panel allocates over sound 1. The editor's restore counts every sound.

## Not over MIDI

MASTER TUNE (RAM 5D1A, 80h = 0 at power-on, 91D6) is in no record and no message: panel only. Everything else the unit
keeps (sounds, maps, presets, samples) travels over MIDI. The disk functions (LOAD / SAVE, the hidden matrix
positions 64 and 65) are panel only.

## The editor

- Sounds, Presets, Maps pages: every byte as a parameter with the display's texts (codes with their meanings), a Slot
  choice; Send writes the slot (its request first: it makes it current), Edit / Store / Play in the slot list (Play =
  the request; a preset's Edit asks twice, see the request above); the sound's Send keeps the unit's memory positions
  and map slots, "Send with memory positions" sends 30h + n. No names on the unit: slots are "Sound 1 (A1)",
  "Preset 7 (B)", "Map b".
- Live (one switch for the device, on each of the three pages; Prophet2012's online mode): each change sends the whole
  record into the slot chosen (keyed, so a knob turned fast goes at its latest value), after the slot's request when
  the slot changed or nothing went for 5 s (the panel may have selected another; the client's 120 ms gap after a
  request lets the OS select a preset before its dump). A sound goes as 00-2F; a root key or map slot change as 30h + n
  only when the page's memory positions are those last read from that slot (else not sent live); Memory parameters
  never go live.
- Copies through the unit (each record read first): Sounds "Copy to…" (the settings: bytes 0-19 and 45; with the key
  mapping: also the loop modes, root key, tuning, rate and the eight map slots, as 30h + n with the destination's own
  positions; with the sample: read by Sample Dump and sent with the Samples page's flow, START, the loops and END kept
  relative), "Settings to all" (bytes 0-19 and 45 into all 16 sounds); Maps "Copy to…" (the scalings; with the key
  mapping, when both maps are in the same half: each of the half's sounds' high key, transposition and mix from the
  one slot to the other).
- Prophet2012's files: Open .p2s (a sound's settings into the Sounds page), Open / Save .p2p and .p2m (Presets, Maps);
  on the Samples page Save .p2s and Send file (.p2s: the sound with its memory, moved to the room it gets), Back up all
  and Restore (.p2k).
- Samples page: the 16 sounds' memory and samples; Save WAV (START..SEND, the sustain loop as the WAV loop, the
  rate), Save all WAV (every sampled sound, `_01`..`_16`), Save .p2s, To Head Library (the sound with its sample as a
  WAV), Send file (WAV / AIFF / .p2s; 16 / 31 / 42 kHz, 12 bits, the file's loop; a stereo file mixed or one channel;
  the root key from the WAV's smpl unity note or chosen, sent as 30h + n with the positions just read), From Head
  Library (any patch's sample), Recover, Delete, Back up all / Restore (.p2k); the memory per half (detected from the
  sounds, or chosen: 128K / 256K words a half).
- Key Maps page: a map's keys (a keyboard strip coloured by sound) and the settings each of its sounds plays with
  (the map's scaling applied), as the OS works them out; it reads the map and the eight sounds of its half.
- Sample Dump receive: Prophet2012's repairs of a header that lost its channel byte and a packet that lost "7E cc"; a
  damaged packet or missing words make it cancel and ask again (up to 3 times; the OS resends only its last packet).
- Branch Library: the complete dump (16 sounds, 12 presets each selected by a request whose answer is not kept and then
  asked for, 16 maps; the samples are WAV / .p2k files on the Samples page); dumps sent back go after their requests
  (`rewriteOnSend`), each waiting for the answer (`awaitOnSend`).
- Head Library: recognise, isOwn, isRequest, libraryItems; translators (family `sequential-prophet2000`): the sound's
  analog settings (envelopes, filter, velocity; the sample, positions and map slots stay the slot's), the preset as a
  performance (keyboard mode, split, transpose, LFO), the map exactly within the family.
- Demo mode answers as the OS does (requests, dumps into the current slot, delete / recover ACK, Sample Dump both
  ways).

## Prophet2012

The user's editor (queue row 52b: "implement its functionality into our editor"), read from its code. Where it and the
OS disagree, the OS wins. Its messages: requests `F0 01 00 pp F7` (FUN_0049ba20), dumps always as written by the OS
(sounds always 30h + n, FUN_0049bb80; presets 40h + n; maps 60h + n), delete all `F0 01 11 7E 12 F7` (FUN_0049baa0),
the baud rate `F0 01 7A nn F7` (FUN_0049bb10, for its Burst interface), Sample Dump requests `F0 7E 00 03 nn 00 F7`,
headers with length SFIN - SBEG and the sustain loop (FUN_0049c060), 60-word packets, ACK / WAIT / CANCEL.

| Prophet2012 | The OS | Here |
|---|---|---|
| Presets panel (every preset parameter, Bank A / B, tooltips) | | the Presets page had every byte; its tooltips adopted where the OS agrees (MIDI modes, LFO initial amount and velocity, velocity threshold, arpeggiator split); its "Right Channel (Modes 3A only)" is mode 3B's (the OS) |
| "Select preset %d" then "Get preset %d parameters": two requests per preset | a preset request answers with the preset selected before (FBE7 / F4C1) | adopted: Edit and the complete dump ask twice (before, the editor read the preset selected before: a bug, now fixed and checked) |
| Copy Preset, preset files .p2p | | Store (slot list) copies; Open / Save .p2p |
| Preset keyboard, MIDI keyboard, Send Panic | | the app's Audition keyboard and Panic |
| Map scalings, "Reverse" (byte 20 bit 3), map files .p2m | REVERSE is bit 7 (A75F; bit 3 is ignored) | the Maps page had every byte (bit 7); Open / Save .p2m |
| Scaled Values of Sound n (MapScaleValuesDlg): rates as value x (100 +/- (m - 128) x 100 / 127) %, 63 kept infinite | map x value / 128 with the parameter's range, 63 scaled too, bipolar values from their stored byte (A67A) | Key Maps page, as the OS computes it (checked against its RAM) |
| Key mapping in Map 1..G (per sound) | A4F2 / A59F | Key Maps page: all eight sounds of a map, as the OS lays them out (the rate's limits included; checked) |
| Sample Configuration, Map Configuration, envelope graphs, display values | | the Sounds page had them |
| Online mode: per change the whole record (sounds as 30h + n with its own positions), the request first when the selection changed | dumps go into the current one; a preset is selected by the main loop after its request | Live: sounds as 00-2F (the unit keeps its positions), the root key and map slots as 30h + n only with positions read from that slot (checked: dumps alone after one request; a preset dump 120 ms after its request) |
| Copy Sound (settings; full copy skips byte 7, the filter's alternate release), Copy Parameters to all (0-19, 45), Apply parameter changes to all | | Copy to… (settings 0-19 and 45; + key mapping; + sample) and Settings to all, through the unit (checked); "apply to all" = Settings to all after editing |
| Map copy with Copy Sound Mappings (bytes 48 + m, 56 + m of the half's sounds) | | Maps Copy to… (also the relative mix, 64 + m) (checked) |
| Get all / Send all parameter | | the Branch Library's complete dump and send |
| Transfer to PC (the whole unit with samples), .p2k data files, "Compare Data File with memory content" | | Back up all (.p2k); restored and read back equal in the emulator. The compare is not built |
| Transfer to Prophet | its order leaves the used count at 0 (above) | Restore (.p2k) with the OS's recipe (checked) |
| "!!! DUMP_HEADER corrupted -> fix !!!", "!!! fixed data packet !!!" | the OS sends them whole (F52E, in the emulator) | adopted (a header without its channel byte, a packet without "7E cc"; a header that lost "F0 7E cc" never reaches a browser) (checked with damaged messages) |
| TIMEOUT -> retry (3x), "only received n of m words -> retry" | a NAK is honoured only for the last packet (F6B6) | adopted: cancel and ask again, up to 3 times (checked with a damaged packet) |
| Burst interface (COM port, "masterclock 500.000 baud", clock divider, F0 01 7A nn) | 500000 / nn baud | not built: it needs Prophet2012's own serial hardware; a MIDI interface runs at 31250 baud only |
| RX handshake on / off | without ACKs the OS waits about 20 ms a packet | always handshakes (faster) |
| Extended Memory (512 KW) | | the Samples page's memory size |
| Stereo mode (sounds and maps n / n + 8 edited together; all presets Layer and MIDI 3B) | | not built as a mode: Copy to… (n to n + 8) and the Presets page do it by hand |
| Import Sample: input rate, channel (left / right / both merged), start / end, root key (SF2 only), SoundFont files | | the rate (had); the channel and the root key (from the WAV's smpl unity note, or chosen) adopted; start / end trimming, SoundFonts and the resampling go to the sampler tools |
| Export WAV (SBEG..SFIN - 1, the release loop as smpl), Save all wave files (%s_%.2d.wav) | | Save WAV (START..END with the sustain loop: had); Save all WAV adopted |
| Loop Editor (loop searches, "Intelligent Loop Points"), waveform display and zoom, preview player, Purge (crop + normalise), Reverse of the data, Wave Generator | | sampler tools (intdocs/FUTURE_WORK.md "Sampler tools", credited to Prophet2012); its Reverse only sets SAMSTAT bit 3, which the Sounds page has |
| Delete sample data (local), font size, audio device | | Delete (7E nn) on the Samples page; the rest is its own window |

## Emulator check

`tools/sequential/p2k_emu.mjs` runs the OS on the repo's 6809 core (`tools/m6809/cpu.mjs`): the memory map above, the
6850 with its FIRQ at 31250 baud, the sample memory with its address generators and ports (no mirroring: the OS's
size test sees 512K), the panel rows and analog inputs at rest, no disk (the OS times out and starts with its own
sounds: single-cycle waves it writes into the sample memory). It boots from reset with empty RAM.
`tools/sequential/check_p2000.mjs` (results `re/sequential/prophet2000/check.json`), on 4.3B, 4.x and 3.0, all as the OS:

1. every request answered (16 sounds, 12 presets, 16 maps);
2. a preset and a map dump go into the current one with every byte kept (the number ignored); a sound dump (pp 00-2F)
   keeps the positions, root key and map slots and takes the rest;
3. Sample Dump out: the header and all 16384 words of sound 1 equal to the memory (13.5 s); in: 3000 words stored,
   SEND / the loop / SAMSTAT as above, CANCEL after the last packet;
4. the Samples page's flow for a sample bigger than the sound's memory (20000-40000 words at 42 kHz with a loop):
   room made, every word stored, the record right; the 15 other sounds' samples moved and every word equal; read back
   by the WAV export equal;
5. a program change selects a preset; F0 01 7E F7 and F0 01 7A 10 F7 taken;
6. (4.3B) the editor's value texts equal the OS's display routines' for 4819 values of 43 parameters
   (`tools/sequential/p2k_texts.mjs` runs each matrix position's display routine for every value: texts and the bytes
   written, `re/sequential/prophet2000/texts-*.json`);
7. (4.3B) the unused bytes (sound 73-75, preset 23 and 31-46, map 13 and 15 of every record: 284 bytes) are read only
   by the preset dump sender while the OS selects every preset, plays notes in every keyboard mode with the stack, the
   arpeggiator and the LFO on (control: the used map and sound bytes read 2364 times);
8. (4.3B, after 1) what each request answers, against the records in RAM: a preset request answers with the preset
   selected before (12 / 12), a second request with the one asked for (12 / 12); sounds and maps with their own;
9. a damaged Sample Dump (packet 4 with a flipped bit; the OS ignores the NAK) asked for again; the second time a
   header without its channel byte and packet 6 without "7E cc" repaired; all 16384 words equal, 2 tries;
10. live sending: two sound dumps after one request both taken; a preset's request, then its dump 120 ms later, writes
    the preset asked for (with no gap: the preset selected before);
11. copies: the settings of one sound into all 16 (the rest of every record unchanged), a sound with its key mapping
    (its own positions kept), a map with its sounds' mappings, a sound with its sample (word for word, the loops in
    place);
12. (4.3B) key maps: for 6 random presets (left and right maps of random sounds, roots, rates, transpositions, high
    keys, mixes and scalings) the editor's key tables and scaled sounds equal the OS's own (1056 keys, 2112 scaled
    bytes);
13. the whole unit backed up (16 sounds with all their samples, 12 presets, 16 maps), written as a .p2k file and read
    back, restored into a second emulated unit that held other contents, and read again: everything equal (228 s
    emulated); (4.3B) each half's used count equals the memory its sounds hold, and Prophet2012's restore order leaves
    it at 0.

The quick plan (in the test) leaves out the sample copy and the backup / restore.

The quick plan runs in `tests/seq-prophet2000.test.js` when the images are in `re/`; the full run ends "all as the OS".

## Open

- Prophet2012's Burst interface (faster transfers through its own serial hardware), its Stereo mode as a mode and its
  data file compare are not built (above); its sampler features are listed for the sampler tools.
- Which record byte a voice reads for REVERSE in normal play (the scaled copy's bit 3, set from the map; A759) is not
  traced to the voice hardware; the map's help keeps "bit 7 clear: reversed".

- A hardware check when a Prophet 2000 / 2002 / 2002+ is connected (SDS timing on a real MIDI interface, the 1M-word
  second memory).
- The 2002 v3.1's own board (6E80) is not emulated; its MIDI SysEx is the 2000 v3.0's (checked).
- The generic "Samples (SDS)" page is still listed beside this editor's Samples page (generic feature asked of main).
- The two catalog ids load each other's Head Library patches natively once main adds them as a group to
  `js/core/mainlib/compatible.js` (then `deviceIds` goes back into the definition).
