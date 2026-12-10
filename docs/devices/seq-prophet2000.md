# Sequential Circuits Prophet 2000 / 2002 / 2002+

12-bit sampler (1985-1987): eight voices with analog filters (CEM3379) and amplifiers, a 3.5" disk drive; the 2000 is
a 61-key velocity keyboard, the 2002 and 2002+ are racks. 16 sounds (each a sample with its analog settings) in two
memory halves, 16 maps (keyboard layouts with a global scaling of the sounds' settings), 12 presets (two maps, the
keyboard mode, LFO, stack, arpeggiator and MIDI setup). One editor serves all three models (catalog ids
`sequential-prophet2000` and `sequential-prophet2002`): their OSes share the MIDI receiver and senders byte for byte.

Editor: `js/devices/defs/seq-prophet2000.js` (objects, texts, translators, demo unit), `seq-prophet2000-format.js`
(messages, Sample Dump, the memory flows), `seq-prophet2000-samples.js` (the Samples page). Tests:
`tests/seq-prophet2000.test.js`. No unit was connected: everything was checked by running the unit's own OS in an
emulator ("Emulator check" below), not on hardware.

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
| `F0 01 00 pp F7` | request: pp 00-0F sound 1-16, 40-4B preset 1-12, 60-6F map 1-16; it becomes the current one and is answered (a preset request also selects the preset, which sends its program change with option 3 on). Other pp ignored. The F7 is not needed |
| `F0 01 11 pp <data> F7` | a dump, each byte as two: **the low nibble first**, then the high nibble in bits 3-6 (b1 = v & 0F, b2 = (v >> 1) & 78; the OS rebuilds b1 \| b2 << 1, FC80). pp 00-3F a sound (152 bytes), 40-5F a preset (94), 60-7D a map (44). **The dump goes into the current sound / preset / map; pp's number is ignored.** A sound with pp 00-2F keeps the current sound's memory positions (SBEG and SFIN kept, the other six moved by the SBEG difference), root key and map slots (bytes 46, 48-71); pp 30-3F takes everything as sent |
| `F0 01 11 7E ss F7` | delete: ss 00-0F a sound, 10 half A, 11 half B, 12 all; about 3.4 s (the sounds above move down), then ACK `F0 7E cc 7F 00 F7` |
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

## Not over MIDI

MASTER TUNE (RAM 5D1A, 80h = 0 at power-on, 91D6) is in no record and no message: panel only. Everything else the unit
keeps (sounds, maps, presets, samples) travels over MIDI. The disk functions (LOAD / SAVE, the hidden matrix
positions 64 and 65) are panel only.

## The editor

- Sounds, Presets, Maps pages: every byte as a parameter with the display's texts (codes with their meanings), a Slot
  choice; Send writes the slot (its request first: it makes it current), Edit / Store / Play in the slot list (Play =
  the request); the sound's Send keeps the unit's memory positions and map slots, "Send with memory positions" sends
  30h + n. No names on the unit: slots are "Sound 1 (A1)", "Preset 7 (B)", "Map b".
- Samples page: the 16 sounds' memory and samples; Save WAV (START..SEND, the sustain loop as the WAV loop, the
  rate), To Head Library (the sound with its sample as a WAV), Send file (WAV / AIFF, mono, 16 / 31 / 42 kHz, 12 bits,
  the file's loop), From Head Library (any patch's sample), Recover, Delete; the memory per half (detected from the
  sounds, or chosen: 128K / 256K words a half).
- Branch Library: the complete dump (16 sounds, 12 presets, 16 maps; the samples are WAV files on the Samples page);
  dumps sent back go after their requests (`rewriteOnSend`), each waiting for the answer (`awaitOnSend`).
- Head Library: recognise, isOwn, isRequest, libraryItems; translators (family `sequential-prophet2000`): the sound's
  analog settings (envelopes, filter, velocity; the sample, positions and map slots stay the slot's), the preset as a
  performance (keyboard mode, split, transpose, LFO), the map exactly within the family.
- Demo mode answers as the OS does (requests, dumps into the current slot, delete / recover ACK, Sample Dump both
  ways).

## Emulator check

`tools/sequential/p2k_emu.mjs` runs the OS on the repo's 6809 core (`tools/m6809/cpu.mjs`): the memory map above, the
6850 with its FIRQ at 31250 baud, the sample memory with its address generators and ports (no mirroring: the OS's
size test sees 512K), the panel rows and analog inputs at rest, no disk (the OS times out and starts with its own
sounds: single-cycle waves it writes into the sample memory). It boots from reset with empty RAM.
`tools/sequential/check_p2000.mjs` (results `re/sequential/prophet2000/check.json`), on 4.3B, 4.x and 3.0, all OK:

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
   arpeggiator and the LFO on (control: the used map and sound bytes read 2364 times).

The quick plan runs in `tests/seq-prophet2000.test.js` when the images are in `re/`.

## Open

- A hardware check when a Prophet 2000 / 2002 / 2002+ is connected (SDS timing on a real MIDI interface, the 1M-word
  second memory).
- The 2002 v3.1's own board (6E80) is not emulated; its MIDI SysEx is the 2000 v3.0's (checked).
- The generic "Samples (SDS)" page is still listed beside this editor's Samples page (generic feature asked of main).
- The two catalog ids load each other's Head Library patches natively once main adds them as a group to
  `js/core/mainlib/compatible.js` (then `deviceIds` goes back into the definition).
