# Sequential Circuits Prophet 3000

16-bit stereo sampler (1987-1988, rack with a remote control panel): 8 voices with analog filters (CEM3387) and
amplifiers, 2 MB of sample memory, 16 / 32 / 44.1 / 48 kHz, a 1.6 MB 3.5" floppy drive, MIDI In / Out / Thru,
SMPTE / Clock jacks, a SCSI option (Prophet 3002). Catalog id `sequential-prophet3000` (type smp: family sampler).
The operating system loads from floppy disk at power-up; the collection holds only the boot and SMPTE EPROMs, but a
dump of an **OS 2.04A system disk** was found online (queue row 51) and is readable 68000 code.

Editor (queue row 51a): `js/devices/defs/seq-prophet3000.js` (definition, presets and modes, Branch Library and Head
Library hooks, demo unit), `seq-prophet3000-sds.js` (Sample Dump messages and flows as the OS does them),
`seq-prophet3000-samples.js` (the Samples page), `seq-prophet3000-presets.js` (the Presets page). Tests:
`tests/seq-prophet3000.test.js`. **No unit was connected:** everything was checked by running OS 2.04A itself in an
emulator ("Emulator check" below), not on hardware.

## Sources

| What | Where |
|---|---|
| Boot 1.0 (1988), a 68000 boot ROM in two 8 KB EPROMs: "Boot 1.0 MS 1988 SCI" (even bytes, md5 2b0b66f3...), "Boot 1.0 LS 1988 SCI" (odd bytes, b3f85590...) | `z:\firmwares\Sequential Circuits (SCI) Prophet 3000 EPROM Firmware.zip` -> `re/sequential/prophet3000/fw/`; interleaved `work/boot10.bin` (16 KB), listing `work/boot10.lst` |
| SMPTE 1.6 (1988), one 8 KB EPROM for a 6801-family processor (e619abc6...) | the same zip; listing `work/smpte16.lst` (`tools/yamaha/hd6303_dis.py`, base E000, its jump tables followed) |
| **OS 2.04A system disk** ("2.04A   13 DEC  1988", disk name "BLANK"), dumped by a user (sbmayer99) of the HxC floppy emulator forum, Feb 2015: `P3000_OS204a.img.zip` (raw image, 1 638 400 bytes, md5 8a0d0c7b...) and `P3000_OS204a.hfe.zip` (the same disk for the HxC / Gotek) | hxc2001.com/floppy/forum/viewtopic.php?p=10679 (attachments `download/file.php?id=696` and `id=697`) -> `re/sequential/prophet3000/dl/`; the OS extracted to `work/p3k_os204a.bin` (121 856 bytes, md5 df2cc6ff...), strings `work/os204a_strings.txt`, listing `work/os204a.lst` |
| Operation Manual CM3000C (March 1988, Stanley Jungleib), with the MIDI Implementation Chart "Level 2.0" | archive.org item `manualzilla-id-5697626` ("Sequential Circuits Prophet 3000 User Manual") -> `dl/manual/p3000_user_manual_manualzilla.pdf`, text `dl/manual/manual.txt` (`pdftotext -layout`) |
| Specifications, parts, the remote panel cable, the WCP 1.6A SCSI software | winecountrysequential.com/3000.html (archived copy, Jan 2024: the live page is disabled) |
| Reviews | Sound On Sound, Nov 1987 (muzines.co.uk/articles/sequential-prophet-3000/2536); vintagesynth.com ("the last OS version of the p3000 was 3.0B": not found anywhere as a file) |

Tools (read only, `python -I`, in `re/sequential/prophet3000/tools/`): `p3k_boot.py` (interleave, vectors, strings,
68000 listing with capstone), `p3k_disk.py` (the disk header and the OS as the boot loads it), `p3k_strings.py`,
`p3k_dis.py` (linear 68000 listing of the OS at 40000h). Ghidra (row 51a): the OS imported raw at 40000h as
68000 (`re/sequential/prophet3000/ghidra`, project `p3k`; `ghscripts/P3kSetup.java` maps the RAM and I/O and makes the
JMP table's handlers functions, `P3kDecomp.java` decompiles every function: `work/os204a.c`, `.c.lst`; `ghscripts/run.sh`).
The OS and boot ROM run only inside the emulator `tools/sequential/p3k_emu.py` ("Emulator check").

Searched without a result: synthfool.com (Sequential Circuits / Prophet_Series: the 2000, 5, T8, VS only), archive.org
(only the manual), the HxC forum (only this disk), Wine Country Sequential (sells disks and manuals, no downloads),
general searches for other OS versions (2.x, 3.0, 3.0B), a service manual, schematics or a MIDI implementation document.

## The boot ROM 1.0

68000 (vectors: SSP 62000h, reset 100h; every other vector jumps into RAM at 40006h-4003Eh, the 6-byte JMP table at the
start of the loaded OS). The ROM is 16 KB at 0 (code and texts up to 149Dh, the rest FFh).

| Address | What (from the boot's use) |
|---|---|
| 20001 / 20003 | floppy controller (uPD765 type: main status RQM / DIO / EXM, data register; commands SPECIFY 03, RECALIBRATE 07, SEEK 0F, SENSE INTERRUPT 08, READ 46 with 1024-byte sectors, 10 a track) |
| 20C00 | control latch (copy in RAM 7F02C; bit 4 the controller's terminal count, bit 5 set before the load) |
| 20E01 | status inputs: bit 3 (0 at reset = power-up diagnostics), bit 4 the index pulse, bit 5 the controller's interrupt |
| 21601 / 21801 | drive control (motor, select: 80h / 88h / 8Ch) / data rate |
| 20600, 20800, 21400 | voice and sample-memory hardware set to rest (20800: 8 blocks of 16 bytes) |
| 21E00 / 21E02 | 6850 ACIA to the remote control panel (95h: 8N1, receive interrupt) |
| 40000-7FFFF | CPU RAM (256 KB): the boot clears it and loads the OS at 40000h |

What it does:
- At reset with 20E01 bit 3 low: "PROPHET 3000 POWERUP DIAGNOSTICS", a walking-bit test of the CPU RAM ("CPU RAM TEST
  FAILED" with the chips U259-U267, "LOAD SYSTEM ANYWAY?" YES / NO on the panel's keys 88h / 8Dh, "SYSTEM LOAD
  ABORTED").
- Otherwise: clears the RAM, shows " READY TO LOAD SYSTEM" / "Please insert System Disk", measures the drive's speed
  from the index pulses, reads cylinder 0 sector 1 and checks "(C)SEQUENTIAL-1987" + "3000" and disk "01" ("NOT
  SYSTEM DISK", "This disk does not contain the system. Please insert Disk 1 of the set."), shows " LOADING THE
  OPERATING SYSTEM", "Disk Name:", "System Version:", "Please wait" with ABORT, reads the OS (its length from the
  header) from cylinder 1 on, head 0, a whole track at a time, with retries ("SYSTEM LOAD ERROR", "There is a problem
  reading the system from this disk.", RETRY), and jumps to 40000h.
- The panel protocol (polled): messages `8x ... FF` followed by an XOR checksum (8Bh = text at a position: two bytes,
  then the characters; 88h / 8Ah / 8Ch / 8Dh other display commands), answered FDh (taken) or FEh (send again, twice
  at most); keys come back as single bytes (88h, 8Dh).
- **No MIDI:** the boot never touches the MIDI ACIA (20200h, see below) or any other port: it cannot load an OS over
  MIDI and sends nothing. The OS is on disk only.

## The SMPTE ROM 1.6

A 6801-family program (6801 vector layout at FFF0-FFFF: reset E000, SCI E81B, timer compare E34D, capture E369, IRQ1
E388; internal registers 00-1F, RAM 80-FF) for the SMPTE / clock board. Its external bus: 8000h read (a byte from the
68000, IRQ1), 4000h write (a byte to the 68000, handshake on port 2 bit 3). What it does:
- reads time code with its input-capture timer and keeps hours / minutes / seconds / frames (frame-rate tables at the
  end of the ROM), and generates timing with its output-compare timer;
- sends on its SCI: MIDI clock F8, Start FA, Continue FB, Stop FC, MIDI Time Code quarter frames F1, and bytes passed
  from the 68000 (command 1: the following bytes go straight out until FFh; command 0: collects an F0 ... F7 message and
  sends it whole);
- receives on its SCI: real-time bytes (F8-FF) and, in most modes, MTC quarter frames (F1) handled itself; every other
  byte is passed to the 68000 through 4000h;
- other commands from the 68000 (low nibble 0-14): start / continue / stop, modes, multi-byte settings (frame rate,
  tempo, offsets); status codes back F4-FE;
- at reset, if memory at 0100h begins with "FOA", jumps to 0104h (an expansion hook).
Which jacks its serial port and timers drive is not shown by the ROM, and no schematics were found (the March 1988
manual calls the SMPTE / Clock jacks "for future use"). OS 2.04A has cue lists ("CUE LIST", "LOAD / SAVE CUE LIST")
and reads a byte latch at 21A01h on interrupt level 2, probably this board's 4000h.

## The OS 2.04A disk

The disk: 80 cylinders x 2 heads x 10 sectors of 1024 bytes (1.6 MB, HD MFM); the image is ordered cylinder by cylinder.

| Where | What |
|---|---|
| cylinder 0 head 0 sector 1 | the header: "(C)SEQUENTIAL-1987" "3000", words 0001 0001, the disk name at 3Ah ("BLANK" + spaces, 20 characters), the system version at 4Eh ("2.04A   13 DEC  1988"), disk "01" of set "01" at 62h, the OS length at 66h (0001DC00h = 121 856 bytes) |
| cylinders 1-12 head 0 | the OS, loaded at 40000h (what the boot reads) |
| cylinders 79 down to 68 head 0 | a second copy of the OS, byte for byte the same (not read by the boot ROM) |
| everything else | empty: no presets or samples on this disk |

The OS (68000): a JMP to 40188h, then the vector JMP table (level 1 51E14h the panel ACIA, level 2 40138h the 21A01h
latch, level 3 45186h the timer at 21000h, level 4 RTE, level 5 400EAh the voice / sample-memory controller, level 6
40044h MIDI). Hardware it adds to the boot's: **MIDI ACIA at 20200h / 20202h** (receive ring 61B9Eh of 512 bytes,
transmit ring 61A9Ah, running status), the sample-memory / voice controller at 21400h (+0 command word, +4 / +8
addresses, +C data: samples are read and written a word at a time), analog registers at 20800h-20874h, 20400h, 20A00h.
Screen texts in English, e.g. " MIDI MAIN / MASTER CONFIGURATION   p90", " MIDI MODE 4 - MULTI ROUTING        p92",
" MIDI MESSAGE ENABLE/DISABLE", "MIDI STATUS", the edit pages (filter, amp envelope, envelope 1, LFO 1 / 2,
modulation, output, mapping, sample tuning, loops, DSP), recording, memory and disk pages.

## MIDI in OS 2.04A (from its code, run in the emulator)

The March 1988 manual's chart (Level 2.0) says System Exclusive is neither sent nor recognized and that "the OUT jack has
no function (yet)". OS 2.04A (December 1988) adds the Sample Dump Standard, `F0 01 7E`, a program-change send and an
overflow output. MIDI bytes are taken in by the level-6 interrupt into a 512-byte ring and parsed by the level-3 timer
interrupt (45186h, at interrupt level 2) through a coroutine parser at 4294Ch / 429D6h (status bytes: channel messages
through the table at 43756h; F8-FF skipped; F7 ignored). Base channel 5F45Fh, mode 5F45Eh (0 Mode 1, 1 Mode 3, 2
Mode 4: Mode 4 takes the channels its table 5F49Ch enables), the four receive options 5F460h-5F463h (Pitch Wheel,
Preset Select, Pressure, Midi Cntrlrs: the MIDI MESSAGE ENABLE/DISABLE page p93), Overflow 5F46Dh.

| Received | What the OS does |
|---|---|
| Note off / on (8n / 9n) | plays the presets as the MIDI settings say: Mode 1 (omni), Mode 3 (base channel), Mode 4 (each channel its own preset and voices: the p92 table); Middle C and the note range (p90). **In Mode 4 every channel message (notes, controllers, the mode controllers too) is taken only on the channels the p92 table uses** (5F49Ch; empty at power-up: then MIDI cannot bring it out of Mode 4, only the panel) |
| Program change Cn pp | (Preset Select on) preset pp + 1 (presets 1-128: 43532h), **only on the main page, the preset LIST and the EDIT page (p101)** (43542h: their page handlers 52074h / 521F6h / 52830h); a preset that does not exist is not chosen; in Mode 4 it sets the channel's preset (5F47Ch) instead |
| Pitch bend (En) | Pitch Wheel on |
| Channel pressure (Dn), poly pressure (An, taken as channel pressure) | Pressure on |
| Control change | always: **64** (value bit 6) the envelopes' second release rate (5F46Fh 2 / 0), **123** all notes off, **125 / 127 / 126** Mode 1 / 3 / 4 (any value; 43404h; the manual's BN 7D 00 / 7F 00 / 7E 00), 124 ignored; with Midi Cntrlrs on: **7** volume to every voice (Mode 4: the channel's voices) and the two numbers set as "Controller 1 / 2" (p90) to the modulation matrix ("MIDI CTRL 1 / 2"); the OS takes number + 31 (not + 32) as their low byte |
| `F0 01 7E` | the four receive options on (42A5Ch); nothing else (the OS acts on the 7E: no F7 needed) |
| `F0 7E cc 03 ss ss F7` | Sample Dump request: **the current range** is sent (cc and the number are not read) |
| `F0 7E cc 01 ...` | Sample Dump header: received **into the current range** (below) |
| any other SysEx (other `F0 7E` sub-ids, other makers, `F0 01` but 7E) | read to its end and ignored: there is no other receiver |

| Sent | When |
|---|---|
| Sample Dump | the answer to a request (below) |
| Program change Cn pp on the base channel | a preset chosen on the panel (the dial on the main page: 51A5Ah -> 43618h; Preset Select on); the footswitch set to PRESET INC / DEC (OTHER page) |
| CC 64 00 / 7F on the base channel | the footswitch set to ALT. RELEASE (405CCh) |
| A note | the footswitch set to TRIGGER SOUND (4369Ah) |
| Notes, controllers, pressure, bend (running status) | Overflow Mode (EN/DIS page): every second note-on received is sent out instead of played (43068h), the rest copied out, for a second unit |

**Not over MIDI** (the parser above is the only receiver; no code sends them): presets, maps, the analog and sample
parameters (start / end points, loops, tuning, envelopes, filter, DSP), names, the MIDI settings, master tune; they live
in its memory and on disk ("ALL PRESETS"). So the editor has no objects and no translators (nothing parametric travels,
as on the Studio 440), and no MIDI channels page: Mode 4 makes the unit multitimbral, but its channel table (p92) is
set on the panel and kept on disk only.

## Sample Dump (42A8Eh receive, 42C06h send)

The current range is the one on the EDIT SOUND page (p133, "Range/Root: n/C 1  16.0 kHz  0.1 sec."): a pointer
(5F560h) to its block in the range table at 70000h (4A220h makes it: +00 number, +02 rate 0-3, +0C the stereo
partner's offset or FFFFh, +0E / +12 the first / last word of its memory, +16 / +1A the start / end points, +1E / +22
the sustain loop, +27 its flags, +28 / +2C the release loop, +31 its flags: bit 7 on, bit 6 FORWARD (else
BACK/FORWARD)). With no preset loaded the pointer is 0 and a request is answered from address 0 (the boot ROM): a
header whose period is none of the four (the editor says so).

**The dump it sends** (all checked in the emulator):
- Header `F0 7E <base channel> 01 xx 00 10 <period> <length> <loop start> <loop end> <type> F7`: **xx is the low byte of
  register D3 as the interrupted code left it** (the header routine 42E94h writes D3 into the number's first byte and
  the request path never sets it; the second byte is the template's 00). In the emulator D3 at the timer interrupt
  changes every 2 ms with the idle loop and is 80h or more about half the time (4 to 5 requests in 10 got such a
  byte), which breaks the header on the cable (a status byte inside the SysEx; Web MIDI drops it): the editor asks
  again (CANCEL, 250 ms and a little more each time, the request; up to ten times). 16 bits; the period of the
  range's rate (42FE8h: 62500 / 31250 / 22676 / 20833 ns = 16 / 32 / 44.1 / 48 kHz); **length = last - first: the
  range's memory less one word**
  (the block's last word never goes out); the **release loop** relative to the first word, **sent even when that
  loop is off**; type 00 when +31 bit 6 is set (FORWARD), else 01 (never 7F).
- Then it waits about 3.8 s (38 x 100 ms delay loops, at 8 MHz) and looks for an answer between the delays: ACK starts
  the packets at once, WAIT holds until the next message (then that one is taken as the answer), NAK / CANCEL /
  anything else ends the dump, nothing at all = open loop. A request sent during this wait is read as the answer
  (and ends that dump): after a CANCEL the next request waits 250 ms.
- Packets `F0 7E ch 02 pp <40 words x 3 bytes> ck F7`: each word + 8000h (the memory is two's complement, the dump
  offset binary), bits 15-9, 8-2, 1-0; after the last word silence (8000h) to the packet's end; the checksum right.
  After each packet it waits about 35 ms: ACK or nothing sends the next, WAIT holds, NAK with the number of the packet
  it has just sent sends that one again, a NAK of an older packet goes on, CANCEL or anything else ends it. Its
  256-byte transmit ring puts it a packet or two ahead of the cable, so a receiver's NAK of the packet it just got is
  passed over: the editor does not rely on NAK (a damaged packet ends the read with a message).
- **A stereo range sends its left channel only.** A stereo recording is two blocks one after the other (left, then
  right), each with its own range block; the preset's range list holds only the left one (the right is reached only
  through the left's +0C link: 48FD6h), so the current range is never the right channel.

**A dump it takes** (into the current range, in place):
- The header's number, channel and period are not read: the range keeps its rate. Formats up to 14 bits are read as 2
  bytes a word (60 a packet), 15 bits and more as 3 (40 a packet). It answers ACK 00.
- Room = last - first (the dump's length). A sample of L words: when L <= room, L words from the first word, the end
  point at first + L (the word after the last one received: it plays one old word more), the loop points as sent (not
  clamped); when longer, room words (the rest is not read), the end point at the last word, a loop start past the room
  at the first word, a loop end past it at the last word. Always: the start point at the first word, the **release
  loop on** (FORWARD for type 00, BACK/FORWARD for any other, 7F included), **the sustain loop off**; the rate, the
  memory and the other settings as they were. No memory is allocated or freed.
- A good packet is answered ACK with the **next** packet's number, a bad checksum NAK with its own number (then the
  same packet is taken again: the write address goes back); after the last word (mid-packet when the sample is cut)
  it sends **CANCEL** and stops reading (the rest of that packet is ignored by the parser). Anything but a data packet
  ends the receive without an answer.
- Into a stereo range: the left block only (the right block untouched).

## The editor

- **Samples**: the current range: "What it holds" (a header-only read: request, header, CANCEL: its length, rate and
  release loop); Save WAV (a closed-loop read: ACK each packet; the release loop as the WAV loop), To Head Library (a
  sample patch with the WAV, named by the user: names never travel); Send file (WAV / AIFF: both channels mixed, or
  the left or the right one) and From Head Library: the range's rate and room are read first, the audio resampled to
  that rate and cut to the room (`fitToRange`), 16 bits, the file's loop as the release loop (FORWARD or BACK/FORWARD),
  or both loop points on the last word when there is none (the unit always turns its release loop on). Plain-language
  notes: choose the range on the unit; it keeps its rate and length.
- **Presets**: presets 1-128 as a list (program change; numbers only), previous / next, "Turn MIDI messages on"
  (`F0 01 7E`), Mode 1 / 3 / 4 (CC 125 / 127 / 126), the release switch (CC 64 on / off), all notes off (CC 123); notes
  from the Controllers page.
- **Branch Library**: the complete dump is the current range (the only thing the unit can be asked for: presets, other
  ranges and settings are disk only): one item; each attempt is a CANCEL (ends a dump the OS still waits to send;
  ignored otherwise) and the request; a broken header leaves packets the step does not take, and the attempt is made
  again (`retry`); sent back each message after its answer (`awaitOnSend`: ACK; CANCEL after the last packet).
- **Head Library**: samples as WAV samples (kind `sample`); `recognise` and `isOwn` take `F0 01 7E` (its only own
  message; a command, so `isRequest` too: never imported as data); Sample Dump is universal; `describe` names every
  Sample Dump message and `F0 01 7E`.
- `sds: false` (its own Samples page replaces the generic one); no editor objects, so no translators; no MIDI channels
  page (Mode 4's table is panel and disk only). Demo mode answers as the OS does (header, packets, ACK with the next
  number, CANCEL after the last word, the cut).

## Emulator check

`tools/sequential/p3k_emu.py` runs OS 2.04A on Unicorn's 68000 (machinery from `s440_emu.py`: time counted per
translated block, one instruction taken as a microsecond, interrupts entered by small routines that push the real SR):
- the boot ROM 1.0 at 0 (its vectors: the autovectors jump into the OS's JMP table), the OS loaded at 40000h as the boot
  loads it, CPU RAM to 7FFFFh;
- the MIDI ACIA (20200h / 20202h, level 6, 3125 bytes a second both ways); the timer (level 3, 1 ms; reading 21000h
  acknowledges it);
- the remote panel's ACIA (21E00h / 21E02h, level 1) with a model of the panel: the OS's messages `8x ... FF` and their
  XOR checksum answered FDh (FEh for a bad checksum), drawn into an 8 x 40 text screen (8Ah clear, 81h the title line,
  8Bh / 94h text at hh ll = row x 40 + column, 89h the main page's large preset line); keys 80h / 81h the dial up /
  down, 82h / 83h fast, 84h-87h the cursor switches (84h up, 86h down), 88h-8Dh F1-F6;
- the floppy controller (uPD765, polled, terminal count on the 20C00h latch) and drive with the system disk image (the
  OS reads its header at power-up: "Disk Name: BLANK"); the drive's index pulse counted in the disk code's own polls
  (59AC2h measures the speed in loops: 33739-35826 at 300 rpm);
- the input ADC the record code polls (20400h, flags at 20E01h: a new conversion, left and right in turn, every three
  polls);
- the sample-memory controller at 21400h (+4 read / +8 write address, +C data, each access stepping it) over 1M words.
  The voice hardware's recording (a voice channel writes the ADC into the memory) is not modelled: after a recording
  the check fills each range's memory with a pattern (what the hardware recorded); everything else (the setup pages,
  the processing, the range blocks, the dumps) is the OS's own code.
- The OS's p200 page message (SAMPLE RECORDING SETUP) lacks its end mark, so the OS goes on sending p204's texts
  ("RECORDING p204", "Recording in progress.") after it; the panel model draws them over the setup page (the OS's
  page is p200 all the same). Whether the real panel shows them is not in the code.

`tools/sequential/check_p3000.mjs` drives it through JSON lines and runs the editor's own messages and flows
(`seq-prophet3000-sds.js`, the definition's complete-dump step and `awaitOnSend`) against it; results in
`re/sequential/prophet3000/check.json`; **all 47 checks as the OS**:

1. power-up on the main page with the system disk ("NO PRESETS"); the memory probe finds 1M words (2 MB);
2. no preset: the OS answers a request from an empty pointer (no range: the editor says so);
3. five recordings made on the panel as a user makes them (RECORD, SAMPLE RECORDING SETUP: rate, MONAURAL / STEREO,
   USER MAPPING, the time; LEVELS, GO; NEXT, DONE): mono at 44.1, 16, 48 and 32 kHz and stereo at 44.1 kHz, preset 1
   with five ranges; each made current on EDIT SOUND's Range/Root with the dial;
4. a stereo recording: two blocks one after the other, each its own range block, the preset listing the left one;
5. for every range: the header-only read gives the range (period, memory less one word, the release loop relative to
   the first word, its type) and the read gives every word of its memory (offset binary); the stereo range sends its
   left block only;
6. the request's channel and number are not read; the header's first number byte varies with the interrupted code
   (bytes seen, headers broken by a byte of 80h or more); `readHeader` gets a whole one by asking again;
7. handshakes when it sends: open loop (no answer: the first packet about 3 s later in emulated time, then one after
   another), WAIT holds it, ACK starts it, CANCEL after the header ends it, a NAK of the packet just received is passed
   over, a NAK of the packet it has just sent brings it again, closed loop (an ACK a packet) brings the whole range;
8. samples in (48 kHz mono and the stereo range): ACK 00, ACK with the next number, CANCEL after the last word; the
   range block as `rangeAfterReceive` says (end point, release loop on and FORWARD, sustain loop off, rate kept); every
   word in its memory, the rest of the range and the next memory untouched; the stereo range's right block untouched;
   read back: the header has the range's memory (not the sample's length) and every word sent;
9. a longer sample (its header's number, channel and period not read): cut at the room with CANCEL mid-packet, the
   next memory untouched, the loop clamped, BACK/FORWARD; a 14-bit sample (2 bytes a word, 60 a packet), the rate kept;
   a bad checksum: NAK, the same packet again taken in its place;
10. the complete-dump step (as `js/devices/generic/fulldump.js` runs it: each attempt a CANCEL and the request, made
    again after a broken header): one Branch Library item; sent back message by message after each answer: the range
    restored word for word;
11. program change 0 / 1 selects preset 1 / 2 on the main page (5: none, nothing changes), not on EDIT SOUND; a preset
    chosen with the panel's dial goes out as a program change; CC 127 / 125 / 126: Mode 3 / 1 / 4; in Mode 4 with its
    empty routing table no channel takes a mode controller back; `F0 01 7E` turns the four options on (a program change
    is taken again); CC 64 the release switch; a note plays a voice and CC 123 turns it off.

The quick plan (three ranges: mono 16 and 48 kHz, stereo 44.1 kHz; the same checks) runs in
`tests/seq-prophet3000.test.js` when the OS image is in `re/` (about a minute and a half; the full plan a few minutes).

## Sample limits (for the sampler tools list)

8 voices; sample memory sized by the OS at power-up (44E92h writes 5555h / AAAAh at word 100000h, 200000h, 300000h and
reads them back; the first that fails sets the size): 1M, 2M, 3M or 4M words of 16 bits (2, 4, 6, 8 MB; the standard
unit 2 MB), counted in 1K-word blocks (5F548h the size, 5F54Ch the free part; a recording takes whole K words); rates
16 / 32 / 44.1 / 48 kHz; mono or stereo (a stereo range: two blocks, left then right, on a voice pair); presets 1-128,
each a map of ranges; a start / end point, a sustain and a release loop per range (FORWARD or BACK/FORWARD); transfer:
Sample Dump both ways for the current range only, 16 bits (3 bytes a word, 40 a packet; it takes 8-14 bits as 2
bytes), the range's memory less one word out, at most that in (cut), the range keeps its rate and memory, only the
release loop travels (turned on when received), a stereo range's left channel only; names: none over MIDI (disk only).

## Open

- A hardware check when a Prophet 3000 is connected: Sample Dump timing on a real interface (the 3.8 s and 35 ms
  windows were counted from the code's delay loops at 8 MHz), how often the header's unset byte breaks it on a real
  unit, what the real panel shows after the p200 page.
- Conveniences: reading a stereo range's two channels into one WAV (the right one cannot be the current range: the
  user would have to make a mono copy on the unit); the boot ROM path with a floppy model (the OS is loaded straight
  at 40000h here).
- A later OS (3.0B is named by one site) has not been found as a file.
