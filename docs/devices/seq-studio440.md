# Sequential Circuits Studio 440

A 12-bit sampling drum machine and sequencer (1986-1987): 32 sounds in 512K words of sample memory (768 KB), each with
two parameter sets (the second one under ALT PARAMS: "1" and "1a" on its screens), analog filters and amplifiers, 8
velocity pads playing 4 user kits (KT:1-KT:4) and 4 preset banks (BK:A-BK:D), a pattern / song sequencer with MIDI
tracks, SMPTE / MIDI Time Code on the SMPTE board (a 6803 "timing chip"), a 3.5" disk and SCSI; Sample Dump came with
PointSource's "Studio 440 PLUS!" update (OS 2.13 on). Catalog id `sequential-studio440` (families: groovebox).

Editor: `js/devices/defs/seq-studio440.js` (definition, pads, the cue message, Branch Library hooks, demo unit),
`seq-studio440-sds.js` (Sample Dump messages and flows as the OS does them), `seq-studio440-samples.js` (the Samples
page), `seq-studio440-pads.js` (the Pads page). Tests: `tests/seq-studio440.test.js`. No unit was connected:
everything was checked by running the 440's own OS (2.30, and 2.10) in an emulator ("Emulator check" below), not on
hardware.

**The 440 has no System Exclusive of its own.** Over MIDI it sends and takes its samples by the Sample Dump Standard
(from OS 2.13 on), plays its pads and sounds from notes, takes program changes for its 16 MIDI programs and a few
controllers, and records any SysEx into a sequence. Its sounds' settings, kits, sequences, songs and system settings
are never sent or taken over MIDI: they live in its memory and on its disks ("Not over MIDI", with the evidence).

## Sources

| What | Where |
|---|---|
| OS 2.10 (Sequential, "440 Version 2.10 02-February-88"): both EPROMs (msb = even bytes, lsb = odd bytes) | `z:\firmwares\Sequential Circuits - Studio440 EPROM Firmware [Low and High] (v2.10).zip` -> `re/sequential/studio440/work/s440_v210.bin` (md5 7fa57e35...) |
| OS 2.20 (PointSource): only the odd-byte EPROM | `Sequential Circuits Studio 440 v220.zip` -> `work/s440_v220_odd.bin` (df373328...) |
| OS 2.30 (PointSource, "440 Version 2.30 08-Oct-92"): only the even-byte EPROM | `Sequential Circuits Studio 440 v230.zip` |
| The OS source ("unreleased v2.21"): 68000 assembler (HP xasm), a git copy made in 2020; its CHANGES run to 2.23, "i called this version 2.30"; `CODE.IMG` (the built image, 127028 bytes) and `CODE.SYM` (5549 symbols) | `Sequential Circuits Studio 440_unrelease_v2.21_Source.zip` -> `re/sequential/studio440/src221/studio440_os` |
| The 2.30 image: CODE.IMG with the 2.30 EPROM's even bytes; they differ only in the unused exception vectors 30-33h and C0-FFh (0 in CODE.IMG, FF in the EPROM), so the source IS 2.30 | `tools/sequential/s440_image.py` -> `work/s440_v230.bin` (e3d116aa...) |
| SMPTE board (6803) v1.50 (the "v150" archive is the same file) | `Sequential Circuits (SCI) Studio 440 SMPTE v1.50.zip`, `...Studio 440 v150.zip` (e45020f7...); listing `work/smpte150.lst` (`tools/yamaha/hd6303_dis.py`, base E000) |
| PointSource's Sample Dump manual ("MIDI Sample Dump - Quick Instructions" and "The Long-winded Discussion", 890412) | `src221/studio440_os/SAMPDUMP.DOC`; the programmer's notes `SDSNOTES` |
| Specifications | notebook.zoeblade.com/Studio_440.html (rates, memory, sync) |

No owner's manual or MIDI implementation chart was found online; names are the OS's screen texts (its `DC.B` / `ASC`
strings) and the source's labels.

**2.20** (= 2.14, PointSource's first release with Sample Dump): its odd EPROM holds the same Sample Dump texts
("MIDIdata", "Rcvng sample", "Sample transfer", "MIDI sample dump", "Rcv samp number", "Request sample") 1174 bytes
on, and the odd bytes of 2.30's SYSEXCL module match it at that offset in 1097 of 1173 bytes (the others: the low bytes
of relocated addresses). Not runnable alone; taken as 2.30's Sample Dump code. **2.10** has no Sample Dump (none of
those texts; the emulator check below).

## The hardware (EQUATES, ROMVECS)

68000 at 8 MHz, always in supervisor state. ROM 0-1FFFF (two 64 KB EPROMs), RAM FFF80000-FFFFFFFF (cleared at every
power-up: nothing survives without a disk). Interrupts: level 2 the 24 PPQN clock, 3 the 1 ms realtime (REAL_TIME,
976.6 Hz), 4 UART B transmit, 5 the timing chip, 6 UART A (MIDI IN and OUT A); TRAP #0 / #1 system calls.

| Address | What |
|---|---|
| 20000 / 20002 | UART A (6850): MIDI IN, MIDI OUT A |
| 20040 / 20042 | UART B: MIDI OUT B (transmit only) |
| 20080-20086 | floppy controller |
| 200C0 / 20101 | the timing chip (6803 on the SMPTE board): write / read, handshake on SWITCH_INPUT D14 |
| 20200-202C0 | four sample-memory chips (MISC 1, PITCH 3 / 5, ADDRHI / MID / LO 7 / 9 / B): address generators; RD_SAM_RAM 20300 and WR_SAM_RAM 20340 single-step the data (D15-D4) |
| 20400 / 20440 | LEDs; PAD_CONTROL (pad select D10-D8, thresholds) |
| 20481 / 20483 | LCD (2 x 16 characters) |
| 204C1 / 20500 | controller ADC (pads, data slider, volume, pan, pitch, level, trigger) |
| 20540-2054D | panel switch rows (D7-D0) and flags (footswitches, PLAY/STOP, PAD ON, timing chip ready) |
| 20580-205C1 | SCSI (NCR 5380) |
| 20601-20607 | 8254: refresh, the 6803's MIDI clock, the sampling clock |

## MIDI implementation (OS 2.30)

The MIDI IN channel (SYSTEM MIDI 1, CHANNELS "IN:xx"; RAM MIDI_IN_CHANNEL) is also the Sample Dump channel. "IN TO:"
routes MIDI IN to the SOUNDS or the SEQUENCER (SOUND_SEQ_SWITCH; **SEQUENCER at power-up**: notes and program
changes are then only recorded and echoed, not played). MIDI MODE: OFF, OMNI, POLY, MAPPED (MIDI_MODE 0-3).

| Received | Meaning |
|---|---|
| Note on / off, POLY or OMNI (IN TO: SOUNDS) | keys 35-60 play the pads of the MIDI program's two kits (KEY_CONV_TBL, 3AB4: 35 / 36 PAD1, 38 / 40 PAD2, 41 / 43 PAD3, 45 / 47 PAD4, 46 PAD5, 42 / 44 PAD6, 49 / 51 PAD7, 37 / 39 PAD8 of the left kit; 48, 50, 52, 53 / 54, 55 / 56, 57 / 58, 59, 60 PAD1-8 of the right kit); key 61 toggles ALT PARAMS; keys 65-96 are pitch keys (pitch 0-31): a held pitch key plays the pad keys at that pitch, a pitch key struck while pad keys are held plays them at it; other keys ignored |
| Note on / off, MAPPED | each sound on its own channel (S_MIDI_CHAN), from its root key to its high key (S_ROOT_KEY / S_HIGH_KEY: CHANNEL / ROOT / HI screens) |
| Program change 0-15 (POLY / OMNI) | MIDI program 1-16 (CUR_MIDI_PROG): its two kits (PROG screen "L:x R:x", kits 1-4 / banks A-D), "S-KEY TRIG" (CUR_TRIG_FLAG: whether the pad keys sound by themselves or only with a pitch key) and the mod wheel / pitch wheel / pressure routings ("NOTHING", "PITCH (POS)" / "(INV)", "PAN ...", "LEVEL ..."); 16 and up ignored; MAPPED mode ignores program changes |
| CC 1 (mod wheel) | its routing; CC 2, 3, 4 (breath, DX7 pressure, foot) act as pressure; CC 7 as "MIDI VOLUME GOES TO:" NOTHING / MAIN VOLUME / LEVEL; CC 64 turns ALT PARAMS on and off with the pedal when "HOLD PEDAL TO ALT. PARAMS" is ON; CC 0, 5, 6, 8-10 and others ignored |
| Channel pressure, pitch bend | their routings (POLY / OMNI) |
| `F0 7E cc 03 ss ss F7` | Sample Dump request (below) |
| `F0 7E cc 01 ...` | Sample Dump header (below) |
| Any other SysEx | recorded into the sequence while recording with IN TO: SEQUENCER (SYSXI_RECORD), else ignored |
| Clock, start / stop / continue, song position, song select, MIDI Time Code | on the SMPTE board's MIDI in, through the 6803 (PRO_TC); the main MIDI IN ignores them |

| Sent | When |
|---|---|
| Notes on MIDI OUT (A or B, OUT channel) | a pad hit, when the panel's kit is one of the MIDI program's two: the pitch key (65 + pitch), the pad's key (left 36 40 43 47 46 44 49 39, right 48 50 52 53 55 57 59 60: PAD_CONV_TBL, 425C), then both with velocity 0 at once; MAPPED: the sound's channel and key |
| CC 7 | the VOLUME pot (XMIT_VOLUME) |
| Sequencer tracks | notes, controllers, program changes and recorded SysEx on OUT A / B |
| Sample Dump | the answer to a request, and SYSTEM MIDI 2's "Dump sample" / "Request sample" |
| `F0 01 10 ss vv pp aa ll F7` | to the SMPTE board's MIDI out (the 6803 passes it on: command F0 -> E771, collected until F7 at E783, sent by its SCI) on every live pad hit while the transport is stopped (XMIT_LIVE 41F4 -> TRY_MTC): ss the sound (n x 2, + 1 for its ALT PARAMS version), velocity (0 when the pad is released), pitch 0-31, pan 0-31, level 0-31; for a cue-sheet program to record. The editor names it (describe) |

## Sample Dump (SYSEXCL, 117D6-120FF)

The OS's own conventions, all checked in the emulator:

- **Request** `F0 7E cc 03 ss ss F7`: cc must be its MIDI IN channel; the sample number 0-31 (the high byte 0); the
  sound becomes CURRENT_SOUND and is sent. A deleted sound: no answer, "Sample not there - can't dump it" on screen.
  Ignored while the sequencer plays (XPORT_STATE bit 3).
- **It sends** (_SDS_OUT_EXEC): the **current parameter set's START to END** (ALT PARAMS decides which), length = END -
  START + 1 words, 12 bits, the period of its rate (64000 / 32000 / 24000 ns: 15.625 / 31.25 / 41.667 kHz), the loop
  relative to START, loop type 00 forward or 01 back and forth; LOOP OFF goes as 7F with both points at the end. Then
  it waits 2 s for a handshake: none -> open loop, a packet every 60 ms; any handshake -> closed loop: ACK or NAK sends
  the next packet (no packet is ever sent again), WAIT holds until another handshake, CANCEL stops ("MIDI dump halted by
  the receiver"), no answer for 2 s sends the next anyway. Packets always carry 120 data bytes (zeros after the last
  word); the checksum is right. After the last packet it waits for its handshake (or 60 ms open loop) and only then
  leaves: a message arriving meanwhile is swallowed (the complete dump's steps wait 300 ms, `gap`). Right after its
  header it reads no MIDI for about 40 ms (SCAN_SWITCHES with D0 = FFh waits for 1000 scans with every switch up);
  then its handshake parser takes everything waiting before it acts on any of it, so a request queued behind a CANCEL
  is lost (the header-only read waits 150 ms after its CANCEL; found by the emulator check).
- **Header received** (SYSXI_DUMP_HDR): the number must be 0-31 ("Sample number is out of range" and CANCEL, unless
  the option "Rcv samp number: from current snd" is set, or it answers its own "Request sample" within 2 s); length 0
  -> CANCEL ("MIDI dump halted by inapprop data"); more than the free memory after deleting the target (POSTDEL_SAMSPC,
  1K-word blocks) -> CANCEL ("Sample too large - unable to rcv"). Else WAIT at once, the target deleted when it holds
  a sound ("Target sound is being deleted...", the sounds above it move down), then ACK.
- **Packets received** (SDSINX_LOOP): every byte counted, the checksum and the packet number ignored, ACK after each
  packet's F7, and after the last word in the last packet. Any status byte in a packet or a message other than a packet
  -> CANCEL ("by inapprop data"); STOP -> CANCEL ("by you, the user"); more than 1023 bytes waiting in its receive
  buffer -> CANCEL (a sender that ignores WAIT while it deletes a big sound). Words: the top 12 bits of each word's
  first two bytes (a 3- or 4-byte format's other bytes are not read; below 12 bits the low bits are masked); kept in two's
  complement (the word - 8000h). A format of 7 bits or fewer (1 byte a word) never writes a word: the transfer never
  ends (not used by the editor).
- **What it keeps** (`soundFromHeader`): the rate (a period of 50000 ns and up -> 16 KHz, 28571 ns and up -> 31 KHz,
  shorter -> 42 KHz), START = the sample's beginning, END = length - 1, the loop points (clamped to END) and the loop
  type in both parameter sets: 90h "RELEASE --> -->" for type 00, D0h "RELEASE <--->" for any other, 10h "LOOP OFF"
  for 7F or equal points; 1K-word blocks; the name "MIDIdata"; the other settings as a new sound
  (INIT_SND_CTL_BLK, read back in the emulator: VCA attack 0, sustain time 255 = gated, release 10, level 31; VCF
  sustain time 255, release 35, cutoff 99; the rest 0; root key 39, high key 46, mapped MIDI channel off) and the sound put on the pads of its bank (SET_ROOT_PITCH).
- The channel byte in its handshakes and packets is its MIDI IN channel; it ignores the channel of handshakes and
  packets it receives (only the header's and the request's must match).
- After every receive it rewrites the last two words of the memory (7FFFE = silence, 7FFFF = peak, WRITE_ZERO_AND_PEAK):
  a sample filling the whole memory (524288 words, taken on an empty 440) loses its last two words. The editor keeps
  1K words free.

## Not over MIDI (evidence)

- SYS_EX_IN (117D6) is the only SysEx receiver on MIDI IN: it takes `7E cc 01` and `7E cc 03` and nothing else
  (2.10: none at all: MIDI_SYSTEM's F0 goes to MIDI_GARBAGE, 8F96, or to the recording at 4116).
- PointSource's manual (SAMPDUMP.DOC): "The Studio 440 does not currently generate or recognize System Exclusive
  messages of this second sort" (control info: envelopes, tuning, names...).
- The SysEx that the original OS took on the SMPTE board's MIDI in (2.10's TC_SYS_EX, 5236: `F0 01 0C` sound
  parameters and `F0 01 0F` set-up / front panel: only the first bytes read, no action; `F0 01 7A n` (n below 3) a clock change for the 6803 that programs counter 1's mode but writes counter 2, the sampling clock;
  `F0 7E cc 04` MIDI Time Code set-up messages into a 256-event cue list) was removed in 2.22: "none of these things
  were implemented to the point of usability" (PRO_TC, 21-Jun-90); 2.30's F0 entry is NEVER_MIND (5034). The editor
  does not offer the 2.10 / 2.20 cue list.
- The sound block (S_BLK_EQ, 32 x C0h bytes at FFFF8000) is read and written by the panel functions and the disk code
  only: name, begin / finish, rate, mapped MIDI channel, root / high key, status; per parameter set start / end / loop
  points, loop type, velocity start, voice, pan vs pitch, fine tune (6.25 cents), the VCA, VCF and pitch-bend
  envelopes with their pitch and velocity modulation. Kits and banks (PAD_SOUNDS / KIT_SOUNDS, pitches, levels, pans),
  the 16 MIDI programs, sequences (SEQ_MEM), the 12 songs and the system settings: the disk only (DISKCMD1/2,
  DISKMAIN: "PAD AND KIT ARRAYS ARE SAVED TO / LOADED FROM DISK IN SINGLE BLOCK").

## The editor

- **Samples**: the 32 sounds; "Read the 32 sounds" asks each for its header and sends CANCEL (length, rate, loop as
  its screens name them; an empty sound does not answer); per sound: Save WAV (closed loop, the loop as the WAV
  loop), To Head Library (a sample patch with the WAV, its rate and loop), Send file (WAV / AIFF made mono, resampled to
  16 / 31 / 42 KHz, 12 bits, the file's loop as RELEASE --> --> or <--->, or LOOP OFF), From Head Library (any patch's
  sample). The 440's WAIT is honoured while it deletes the old sound; the reason of a refusal is shown.
- **Pads**: the left and right kits' PAD1-8 named as the 440 does ("PAD1 #1", kits KT:1-4 / banks BK:A-D: a bank's
  pads play sounds in order, a user kit's are set on the unit; `js/devices/defs/drum-pads.js`), each key that plays a
  pad, pitch keys, the ALT PARAMS key, MIDI programs 1-16 (program change); notes on the channel chosen on Connect.
- **Branch Library**: the complete dump requests the 32 sounds (deleted ones are skipped; nobody answers the packets,
  so the 440 sends them open loop: about 1000 words a second); one item a sample; sent back on the 440's channel, each
  message after its answer (`awaitOnSend`: through WAIT to ACK for a header, ACK a packet; `rewriteOnSend` moves the
  channel and the checksum).
- **Head Library**: samples go as WAV samples (kind `sample`); recognise takes only the 440's own cue message (Sample
  Dump is universal); isRequest = Sample Dump requests; describe names every Sample Dump message and the cue.
- No editor objects (no translators): nothing parametric travels over MIDI. The generic "Samples (SDS)" page is
  replaced by the Samples page (`sds: false`).
- No MIDI channels page: MAPPED mode makes the 440 multitimbral (each sound on its own channel and key range), but
  those channels (S_MIDI_CHAN, S_ROOT_KEY, S_HIGH_KEY) are set on its panel and kept on disk only; the Pads page plays
  POLY / OMNI, and the Controllers page plays any channel.
- Demo mode answers as the OS does (headers, WAIT / ACK / CANCEL, packets, the open-loop dump).

## Emulator check

`tools/sequential/s440_emu.py` runs the OS on Unicorn's 68000: the memory map above, the 6850 with its level-6
interrupt at 3125 bytes a second both ways, the 1 ms interrupt, the sample-memory chips and their data ports, the LCD,
the switch rows, the pads (comparator and ADC), an empty SCSI bus and floppy; TRAP and RTE done in a hook, interrupts
entered by small routines that push the real SR (Unicorn's SR read drops and clobbers the condition codes, and its
instruction-count stop leaves them stale: the emulator stops only between translated blocks), an RTE takes a waiting
interrupt at once as the 68000 does. It boots from reset ("440 Version 2.30 08-Oct-92", "SCANNING FOR SCSI DEVICES",
"NO SCSI DEVICES WERE DETECTED", "Studio 440 PLUS! from PointSource"). `tools/sequential/check_s440.mjs` drives it
through JSON lines and runs the editor's own messages and flows (`seq-studio440-sds.js`) against it; results in
`re/sequential/studio440/check.json`; **all 36 checks as the OS**:

1. a request for a deleted sound: no answer, "Sample not there";
2. a sample in: WAIT, ACK, an ACK per packet, "Sample transfer is complete"; the sound block as `soundFromHeader`
   (name, status C0h, rate, START / END, loop, both parameter sets, 1K blocks) and every word in the sample memory;
3. read back: the header (number, 12 bits, 32000 ns, length, loop relative to START, type 00) and every word;
4. 16 KHz with a back-and-forth loop (D0h, sent back as type 01, 64000 ns), 42 KHz without a loop (10h; 7F with both
   points at the end, 24000 ns);
5. a sound replaced: WAIT, ACK after the delete; the sounds above moved and every word of the others intact;
6. the rate from the period for 11 periods (22676-125000 ns) = `rateFromPeriod`;
7. refusals: number 33 ("out of range"), length 0 ("inapprop data"), too large ("Sample too large"); the whole free
   memory taken, one word more not;
8. another MIDI channel ignored; on channel 6 the header comes back on channel 6; the header-only read ends with
   CANCEL ("by the receiver"); header reads one after another (the Samples page's scan): each answered, empty ones not;
9. open loop: the first packet 2 s after the header, then one every 60 ms, every word right;
10. WAIT from the receiver holds the 440 (no packet in 3 s), ACK goes on;
11. a complete-dump step (header and packets, one Branch Library item); a request right after the last packet is
    swallowed, 300 ms later answered; the dump sent back as the Branch Library does (each message after its answer):
    stored whole;
12. program change 6 selects MIDI program 6, 21 is ignored (IN TO: SOUNDS);
13. a pad hit: the pitch key 84, the pad key (36 40 43 47 46 44 49 39 for PAD1-8), both off; F0 01 10 (sound,
    velocity, pitch 19, pan 15, level 31) to the timing chip, again with velocity 0 at the release;
14. STOP during a receive: CANCEL, "by you, the user";
15. with the sequencer playing (XPORT_STATE bit 3) a request is ignored;
16. closed loop with a silent receiver: the next packet 2 s later;
17. KEY_CONV_TBL and PAD_CONV_TBL in the 2.30 ROM (3AB4, 425C) and in 2.10 equal the editor's;
18. OS 2.10 boots ("The Sequential / STUDIO 440") and answers neither a Sample Dump request nor a header.

The quick plan runs in `tests/seq-studio440.test.js` when the images are in `re/` (about 30 s).

## Sample limits (for the custom wave list)

32 sample slots (sounds 1-32); 512K words of 12-bit memory shared by all, allocated in 1K-word blocks (one sample can
take the whole memory: 524288 words on an empty unit; the last two words are the OS's); rates 15.625, 31.25, 41.667 kHz
(a received period picks the nearest band: below 20 kHz -> 16, below 35 kHz -> 31, else 42); Sample Dump both ways,
12 bits in 2 bytes a word (8-28-bit formats received: the top 12 bits kept); one loop (forward or back and forth,
received as a release loop; LOOP OFF as 7F); no names over MIDI (a received sample is "MIDIdata"); sample numbers 0-31
(the 440's own "Dump sample" can put any number 1-256 in its header); the target sound is deleted first; ignored while
the sequencer plays.

## Open

- A hardware check when a Studio 440 is connected (Sample Dump timing on a real interface; the 2.20 EPROM pair).
- Conveniences: answering the 440's own "Request sample" (it asks the editor for a sample by number); showing pad hits
  the 440 sends on the Pads page; the 2.10 / 2.20 cue list on the SMPTE board's MIDI in (see above).
- The catalog entry's CPU guess ("H8/16-bit vectors", "6809/6801/6303") is the generator's: the OS is a 68000, the
  SMPTE board a 6803. Its `sysex: "01"` is right only for the cue message.
