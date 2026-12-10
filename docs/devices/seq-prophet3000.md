# Sequential Circuits Prophet 3000

16-bit stereo sampler (1987-1988, rack with a remote control panel): 8 voices with analog filters (CEM3387) and
amplifiers, 2 MB of sample memory, 16 / 32 / 44.1 / 48 kHz, a 1.6 MB 3.5" floppy drive, MIDI In / Out / Thru,
SMPTE / Clock jacks, a SCSI option (Prophet 3002). Catalog id `sequential-prophet3000` (type smp). Queue row 51 (a
verdict): **no editor yet**. The operating system loads from floppy disk at power-up; the collection holds only the
boot and SMPTE EPROMs, but a dump of an **OS 2.04A system disk** was found online and is readable. With it an editor
can be built and checked in an emulator of that OS (proposal below). No unit.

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
`p3k_dis.py` (linear 68000 listing of the OS at 40000h). Nothing from the ROMs or the disk was run.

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

## MIDI in OS 2.04A (from its code)

The March 1988 manual's chart (Level 2.0) says System Exclusive is neither sent nor recognized and that "the OUT jack has
no function (yet)". OS 2.04A (December 1988) adds the Sample Dump Standard, a program-change send and an overflow
output. The parser is at 429D6h (status bytes: channel messages through the table at 43756h; F8-FF skipped):

| Received | What the OS does |
|---|---|
| Note off / on (8n / 9n) | plays the presets as the MIDI settings say: Mode 1 (omni), Mode 3 (one channel), Mode 4 (each channel its own preset and voices: the p92 table); Middle C and the note range (p90) |
| Program change Cn pp | preset pp + 1 (presets 1-128), when Preset Select is enabled |
| Pitch bend, channel pressure (poly pressure as channel pressure) | when Pitch Wheel / Pressure are enabled |
| Control change | always: 64 (value bit 6) switches the envelopes' release rate 4 / 4A, 123 all notes off, 125 / 127 / 126 select Mode 1 / 3 / 4 (4340Eh; the manual's BN 7D 00 / 7F 00 / 7E 00), 124 ignored; when Midi Cntrlrs is enabled: 7 (volume) to every voice, and the two numbers set as "Controller 1 / 2" (p90) to the modulation matrix |
| `F0 7E cc 03 ss ss F7` | Sample Dump request: **the current range** is sent (the sample number and the channel are not read) |
| `F0 7E cc 01 ss ss ee pp pp pp ll ll ll aa aa aa bb bb bb tt F7` | Sample Dump header: received **into the current range, in place** (the sample number, the channel and the period are not read: the range keeps its rate) |
| `F0 01 7E` | turns the four receive options (Preset Select, Pitch Wheel, Pressure, Controllers) on; nothing else |

| Sent | When |
|---|---|
| Sample Dump: `F0 7E <channel> 01 00 00 10 <period> <length> <loop start> <loop end> <type> F7`, packets `F0 7E ch 02 pp <40 words x 3 bytes> ck F7` | after a request: sample number 00 and a second byte the table routine fills from a register (42EB8h: to check in the emulator), 16 bits, the period of the range's rate (62500 / 31250 / 22676 / 20833 ns = 16 / 32 / 44.1 / 48 kHz), the loop relative to the start, type 00 forward or 01 back and forth; waits for ACK / WAIT (no answer: open loop), ACK goes on, NAK sends the packet again, WAIT holds, CANCEL stops |
| Program change | when a preset is chosen on the unit (51A5Ah -> 43618h; Preset Select enabled, presets 1-128), on the base channel |
| Notes, controllers, pressure, bend, note offs (running status) | Overflow Mode (EN/DIS page): every second note-on received is sent out instead of played (43068h), the rest copied out, for a second unit |

Receiving a sample (42A8Eh): formats up to 14 bits as 2 bytes a word (60 words a packet), 15 bits and more as 3 bytes
(40 words); words go straight into the range's memory through the controller; a sample longer than the range is cut
to the range's length (no new memory is allocated), the loop points clamped into it; the header is answered ACK 00,
each good packet with ACK carrying the **next** packet's number (packet 0 is answered "ACK 1"), a bad checksum with
NAK and the same packet is taken again; after the last word the OS sends CANCEL (7D) and stops reading. Anything but
a data packet ends the receive.

Not over MIDI: presets, maps, the analog and sample parameters, names, the MIDI settings and master tune (all on disk
only, saved with "ALL PRESETS"). The current range is set on the panel (and, on the sample edit pages, by the last key
played: 43C6Ah).

## Proposed editor (not built; main queues it as its own row)

Like the Studio 440's (`docs/devices/seq-studio440.md`): no parameter objects travel over MIDI, so the editor is a
sample tool plus playing.
- **Samples page** for the current range: read it (request; header-only read then CANCEL; full read with ACK / NAK;
  WAV out, To Head Library), send a WAV / AIFF / Head Library sample into it (16 bits, 3 bytes a word; resampled to the
  range's own rate, read from a request's header first, since the header's period is ignored; at most the range's
  length; mono, or one channel at a time until stereo ranges are checked), honouring the OS's packet numbering and
  the closing CANCEL; plain-language notes that the range must be chosen on the unit and keeps its length and rate.
- **Presets**: program change 1-128 as a number list (names never travel), the Mode messages (BN 7D / 7F / 7E 00),
  the "all receive options on" message `F0 01 7E`.
- Branch Library: the current range's dump as one item; Head Library samples (kind `sample`); recognise only
  `F0 01 7E` (Sample Dump is universal); describe every Sample Dump message.
- No translators (nothing parametric over MIDI), no MIDI channels page (Mode 4's table is panel and disk only).
- **Emulator**: Unicorn's 68000 as `tools/sequential/s440_emu.py`: the OS image at 40000h (or boot ROM 1.0 with a
  uPD765 model reading the .img), RAM 40000-7FFFF, the MIDI ACIA 20200 / 20202 on level 6, the panel ACIA 21E00 /
  21E02 on level 1 with the panel protocol above (to select a preset / range and read the screen), the 21000h timer on
  level 3, a model of the 21400h controller with a 1M-word sample RAM, the other latches as plain registers. Checks:
  the request and header as above, every word in and out, NAK / WAIT / CANCEL, the truncation, the current range by
  program change and key, stereo ranges.
- Open for that row: stereo ranges in a dump; how the OS sizes the sample memory; whether a later OS (3.0B is named by
  one site) exists as a file.

## Sample limits (manual, reviews, OS 2.04A)

8 voices; 2 MB of 16-bit sample memory (1M words: 10.6 s stereo / 21.2 s mono at 48 kHz by Wine Country, 10.9 / 21.8 s
by Sound On Sound), 4 MB with the Rev B voice IC (Wine Country; "up to 8 MB" in the 1987 review); rates 16 / 32 / 44.1 /
48 kHz; mono or stereo recording (stereo ranges use voice pairs 1/2, 3/4...); presets 1-128 by program change, each a
map of sample ranges ("up to 64 multi-samples" a preset, 1987 review); a sustain and a release loop per range (forward
or back / forward); transfer: Sample Dump both ways in OS 2.04A, 16 bits, one range at a time (the current one), no
names, the range keeps its rate and length.

## Verdict

OS disk image found (OS 2.04A, `re/sequential/prophet3000/dl/`): an editor is possible and can be checked in an
emulator of the OS. The manual alone would not do: its MIDI implementation (March 1988) predates the Sample Dump the
OS added, and holds nothing else an editor could send but notes and program changes.
