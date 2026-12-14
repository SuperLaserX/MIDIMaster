# Korg microKORG XL

Virtual analog synthesizer and vocoder (2009) with Korg's MMT engine (the R3 / RADIAS family): per program two
timbres (Single / Layer / Split / Multi), each with OSC1 (8 waves incl. 64 PCM/DWGS), OSC2, noise, two filters,
waveshaper, amp, 3 EGs, 2 LFOs, 6 virtual patches and a 2-band EQ; a 16-band vocoder; two master effects (17
types); the arpeggiator. 128 programs A11-B88 (BANK A / B, PROGRAM GENRE 1-8, PROGRAM CATEGORY 1-8). MIDI IN / OUT
and USB-MIDI. Queue row 26 (intdocs/EDITOR_QUEUE.md); work state: `docs/devices/korg-microkorg-xl-handoff.md`.

Editor: `js/devices/defs/korg-microkorg-xl.js` with the data generated from the OS in
`js/devices/defs/korg-microkorg-xl-os.js` (`node tools/korg/mkxl_gen.mjs re/microkorg-xl/work/texts.json`);
tests `tests/korg-microkorg-xl.test.js`. **No microKORG XL is connected**: nothing was sent over MIDI. The editor is
validated in an emulator of its OS (the whole OS 1.04 booted from reset on a model of the board, its receiver run
against the editor's messages: "The board in the emulator", "Check plan"), not on hardware.

## Sources (`re/microkorg-xl/`, git-ignored)

- OS 1.04: `z:/firmwares/korg/microKORG XL/MKXL_Updater_0104.zip` (= Korg's System Updater 1.04 download), read with
  Python zipfile into `re/microkorg-xl/fw/zip/`: `microKORGXL_SYS_0104.VSB` (655 616 bytes), `kmupdate.exe` (not
  run), Readme / ReleaseNote PDFs (1.04: "hang-ups while editing effect parameters via the Sound Editor fixed").
- korg.com (public downloads, 2026-12-01) in `re/microkorg-xl/dl/`: MIDI Implementation rev 1.01 (2009.04.27)
  `microKORG_XL_MIDIimp.txt`, MIDI Implementation Chart, Owner's Manual E1 (`.pdf`, text `.txt`), Easy Start Guide,
  Sound Editor 1.1.0 for Windows (`MkXL_Editor_100E.zip`, below); XL+: Owner's Manual E1, Sound Editor 1.0.0
  (`MkXL_Plus_Editor_100E.zip`, unpacked in `re/microkorg-xl/se-plus/`: the handoff's XL+ notes). **No XL+ system update and no XL+ MIDI implementation** on the US or JP download
  pages (checked 2026-12-01).
- The XL Sound Editor 1.1 zip holds `Preset Data/MKXL_FactoryPreset.mkxl_all` (read with Python zipfile into
  `re/microkorg-xl/dl/preset/`): chunks "6140AllD" / "6140PrgS" (headers), 128 x "6140PrgD" (32-byte header, 496
  bytes: the 346-byte program, FFh, a hash, comment "MKXL Preset" and category), "6140GlbD" (the 100-byte global =
  the factory global of the OS image), "6140LibP". The 128 factory programs (A11 SYNBRASS ... B88 AUDIO IN) are the
  emulator's user memory. Its `Setup_E.exe` (an older InstallShield stream: entries of a 260-byte name and a 52-byte
  header, each file XOR-coded as in `tools/korg/is_stream.py` but not compressed) gives the MSI and
  `mkxl_soundeditor.exe` (`re/microkorg-xl/se/`): its value list *SynthPcm is the Owner's Manual PCM/DWGS list in
  mixed case (A.Piano, Rose EP ... Noise4); its parameter tables name program byte 15 bits 0-3 "Category" and global
  byte 2 bits 0-1 "Audio In Thru" (below).

## The OS image

- **Container:** not compressed or scrambled. A 0x100-byte header ("KORG SYSTEM FILE", "microKORG XL", "SYSTEM",
  version 01 04 at 0x2A, 7E (the model ID) at 0x2C) and a 640 KB (0xA0000) flash image; flash 0x72000 on is erased
  (FFh). Flash 0x0000-0x0FFF is the boot block (reset code at 0, run at A0000000: BSC set-up, exception stubs at
  +0x100 / +0x400 / +0x600); flash 0x1000-0x71FFF is the program **linked at 0C000000** (SDRAM, area 3), with its
  own header "KORG" 01 04 7E at 0C003000. Found by scoring the 32-bit literals 0C0xxxxx against function prologues:
  every target lands on one with the image at flash 0x1000 = 0C000000 (none with other bases).
- **CPU:** SuperH SH-3, big endian, with the SH-DSP extension (SH3-DSP family): reset at A0000000 with VBR vectors
  (not an SH-2 vector table). The on-chip peripherals the OS uses are laid out as on the SH7705 group: bus state
  controller at A4FD0000 (CMNCR, CSnBCR / WCR, SDCR), INTC (IPRA / IPRB FFFFFEE2 / E4, IPRC A4000016, IPRE A400001A,
  IPRF A4080000, INTEVT2 A4000000), TMU at FFFFFE90, A/D at A4000080-88 (the knobs), ports A4000100-13A, the SCIF
  at A4410000 (MIDI) and the USB function at A4480000; SH-DSP instructions (setrc, ldrs / ldre, ldc MOD / RS / RE).
  The MMT engine runs on a separate DSP the SH-3 loads and feeds through a host port in area 5 (B6000000; service
  texts "HPI RD", "HPI TEST", "DSP BOOT", "HINT"). The display: below ("The board in the emulator").
- **Memory map (as used):** 00000000 flash (A0000000 uncached, 2 MB), 0C000000 SDRAM (8 MB: program, BSS from
  0C071000, stack 0C7EA400), A4000000 / FFFFFxxx on-chip I/O, B6000000 the DSP host port. The flash regions (table
  0C0010B8): 0-9FFFFh the system (the VSB file), A0000h-CFFFFh the user region, D0000h-1FFFFFh the PCM data ("KORG
  X6140PCM": multisample names and tables, sample data for the DSP), which the system update does not hold.
- Ghidra: headless project `re/microkorg-xl/ghidra` (program `mkxl_ram.bin` at 0C000000, language SuperH4 BE, 942
  functions seeded from the literal pool targets by `ghscripts/XlSeed.java`), queries with `sh re/microkorg-xl/xl.sh
  OUT dec:ADDR | dis:A-B | refs:ADDR | lit:VALUE ...` (`ghscripts/XlRefs.java`).

## Where things are (OS 1.04)

| What | Address | Notes |
|---|---|---|
| MIDI SysEx receiver | 0C019678 on | a GBR state machine (one function per state, next state at @GBR): F0 -> 42 / 7E / 7F; 42 -> 50 (Search Device) / 3g; 3g -> 7E; then the function: 12, 10, 1C, 0E, 11, 40, 4C, 51, 4E, 41, 7F (12, 4E, 7F not in the MIDI implementation) |
| 41 fields | 0C01AE90-0C01AFC0 | ID, sub ID and value each 14 bits **LSB first** (pp PP qq QQ vv VV, as table (8) says; NOTE 4 has the order wrong); the value sign-extended from 14 bits; F7 -> a message to the parameter task (0C0230C8) |
| receive sizes | 0C01A8BC, 0C01AC86 | program **346 bytes (15Ah)**, global 100 (64h) |
| program records | 0C06DAA0 | 430 x 16 bytes: range type, name entry, bit width / shift / mask, dump offset (u16) |
| record vtables | 0C069938 | 430 x 6 functions: step, get, set, **format**, ... |
| 41 ID -> records | 0C06F580 | ID 00 -> record 0, 11h / 21h -> 31, 12h / 22h -> 198, 19h / 29h -> 221, 40h-43h -> 225 / 238 / 270 / 291, 50h -> 307, 60h -> 403, 61h -> 406 |
| range table | 0C070548 | per type: min, max (s16), bias << 8 (64 for -63..63, 8 for the octave, 4 for formant shift) |
| effect types | 0C062C58 | 18 descriptors: name, CTRL 1 / 2 default (+0Ah / +0Bh), parameter count (+0Eh), 16-byte parameter list (+24h: name, default, range class) |
| global records | 0C06C410, vtables 0C06CFE8 | 96 records in four groups (0C06CA10): 8 global, 11 MIDI, 65 CC map, 12 user scale |
| edit buffer pointer | 0C071360 | global pointer 0C071358 |
| INIT program | 0C06F893 (flash 0x70893) | "INITPROG", 346 bytes |
| factory global | 0C06F9ED (flash 0x709ED) | 100 bytes (a second variant at 0x70A51: other routing / clock) |
| value line | 0C0BB7AC | the 8 characters a formatter writes; dots through 0C04B120 |
| display strings | 0C062xxx-0C069xxx | 8-character texts with a dot mask ({text, dots} entries) |
| SysEx task handlers | 0C031DA8 | by the code the receiver posts (0C01A5A8 -> queue 0C0BBB24): 0Ch the 41 (0C01B010 -> 0C03E706: lookup, clamp, set, then the follow-ups), 06h the 12, 0Bh the 4E, 12h the 7F |
| OSC1 control classes | 0C054A64 | wave x 4 + OSC MOD -> class; memories per timbre and class at 0C0CEDC4 (FUN_0c03f3ca) |
| effect sync switches | 0C05F728 | 6 bytes per type: switch, off, on, twice (FUN_0c046408) |
| LFO phase table | 0C031AF4 | 32 x u16 (10 degree steps), indexed by LFO byte +68 / +72 bits 0-4 (FUN_0c018348) |
| user data | 0C0D8AAC (RAM copy) | programs at +10h + n x 180h, global at +D000h; flash block at region 1 + [+1Ch] |
| LCD font / segments | 0C00749C, 0C00759C, 0C00779C | glyph mask per character, CGRAM bits per cell, dot bit per cell (0C0037C4) |
| power state | 0C0BB0A7 | from port H bits 3 / 6 (table 0C03599C); 0 = battery empty: dumps refused (0C02188C) |

## The board in the emulator (stage 2)

`tools/korg/mkxl_machine.mjs` (XlBoard, XlOs) runs the whole OS 1.04 from reset on the SH-3 core
(`tools/korg/sh3.mjs`; disassembler `tools/korg/sh3dis.mjs`), about 30 million instructions a second:

- **Boot:** the boot block at A0000000 sets the bus and SDRAM (A4FD0000), scans the panel for start-up keys (port B
  rows, port E keys; none pressed = the normal start), copies flash 1000h-A0000h to 0C000000 and jumps to 0C003010:
  BSS cleared, VBR 0C02E008, the interrupt priorities, then the inits; the display shows the start-up logo, then the
  program ("A11 [note]120 / SYNBRASS") after about 25 million instructions. `XlOs` keeps that state as a snapshot.
- **Interrupts:** the handler at VBR + 600h reads INTEVT2 and jumps through 0C035958 (8 bytes per code: SR, handler):
  400h TMU0 and 420h TMU1 (level 3: the system tick 0C0BF6C0 and the task timing), 900h-960h the SCIF (level 6),
  A20h USB (left off). TMU counts at P/4 ... P/256 with the CPU at 4 x P.
- **MIDI:** the SCIF at A4410000 (SCSMR 0, SCBRR 4, SCSCR 8 = RIE TE RE, SCFSR 14, SCFCR 18, SCFDR 1C, SCFTDR 20,
  SCFRDR 24) with a 64-byte receive FIFO; the receive handler 0C0229E4 reads every byte into the SysEx state machine
  (0C019678 on, GBR 0C0BCB24); answers go out by TXI. The OS sends active sensing and MIDI clock (F8).
- **LCD:** an HD44780-type controller in 4-bit mode on port A (A4000120 bits 0-3 data, bit 4 RS, bit 5 R/W, bit 6 E;
  driver 0C0031D8-0C0036D8). The glass is a custom segment LCD: DDRAM shows the 8 user characters 08h-0Fh on line 1,
  and the CGRAM pixels are the segments: 16 character cells (two lines of 8) of 16 segments and a dot each, the edit /
  global / battery indicators and the level meter. The OS keeps the characters at 0C0BB7CC (pending 0C0BB79C; a
  formatter writes line 2 at 0C0BB7AC) and draws each with its font (0C00749C: a 16-bit segment mask per character
  code; every printable character has its own glyph; space, '.' and control codes are blank) through the segment
  table (0C00759C: 16 CGRAM bit numbers per cell) and the dot table (0C00779C: the dot after a cell, lit for a
  character with bit 7, a '.' or a '!'). `XlOs.lcdText()` reads the 16 cells back from the CGRAM.
- **DSP host port** (area 5, B6000000): +0 control (bit 3 ready), +2 data (16 bits, high byte first), +4-+7 address.
  The OS loads 32640 words at 800000h, then sends messages into a ring at 01000000h (5 halfwords: 6, id, 0, address,
  value) and reads a status block at 1013h; port D bit 1 and port H bit 0 are its busy lines. The DSP is not run:
  its memory keeps what the OS writes. The OS posts sound-engine updates into two queues (0C0BAEDC / 0C0BAEE2,
  0C01C1C0 sends them with a tick delay); when one holds 733h entries, the next effect type change makes the OS load
  both effects again with their defaults (FUN_0c04a66e, FUN_0c04abfe). A real DSP takes them at its pace; the check
  waits until they are empty between messages (the editor's 10 ms gap plus MIDI time is enough for one effect type
  change; a burst of about 70 type changes faster than that could hit it on a unit too).
- **Flash:** AMD command set in word mode (AAA / 554; unlock bypass 20, A0, 90 00; sector erase 80 / 30), 2 MB. The
  user region (A0000h): header "KORGX6140USR" with offsets (+14h preload programs, +18h preload global, +1Ch the user
  block, +20h / +24h / +2Ch other data; FFFFFFFFh = none); the user block (64 KB, RAM copy 0C0D8AAC): 55 AA, program
  n at +10h + n x 180h (346 bytes), the global at +D000h. A store compares the program with its slot and writes the
  whole block back (erase, 32768 words). The emulator builds the region from the Sound Editor's factory preset file
  (or 128 INIT programs and the factory global of the image when that file is missing); Memory Protect off.
- **Inputs:** port H bit 3 high (the AC adapter: power state 3 from table 0C03599C; bit 6 alone gives 1, none 0 =
  battery empty, after a 500-tick debounce the OS then answers 24 to a global dump: FUN_0c02188c), port H bit 0 low
  (DSP not busy). The panel (keys on port E by port B rows, the dials, the knobs on the A/D) is not driven: the OS
  reads it as it is, with the dial positions not matching the program ("*" after the number after a program change).
- **Left out:** the PCM loader (0C05065C, flash D0000h) returns at once with the wave count 64 (0C0CF698: the range of
  the wave select); the delay loop 0C004CC0 returns at once (LCD / port timing); USB off.

## Program (346 bytes) and what the OS says against the MIDI implementation

Every parameter of the editor is one OS record (byte, bit field, range and bias from the OS, the 41 ID / sub ID
from the ID map); the bytes no record covers are exactly the "not use" / dummy bits of Tables 1-6 (a test lists
them), and the editor has two of them as parameters as well (the LFO start phase, below). Where the MIDI
implementation differs, the editor follows the OS:

- **Program size 346**, not 342 (NOTE 1): the arpeggio data is 338-345 as Table 1 says (steps at 342); a dump is
  5 + 396 + 1 bytes.
- **Split Key** (sub ID 1Bh) is byte 14, which Table 1 calls a dummy byte. Byte 15 bits 0-3 (sub ID 1Ch, 0-15) is a
  record without display text: Korg's Sound Editor 1.1 calls it Category (Bass, Lead, Synth Hard ... Vocoder, User:
  its list *Category) and the factory programs hold matching values (MG BASS Bass, VOC PULS Vocoder ...); the editor
  shows it as Category (the OS takes it from a 41 and stores it, checked in the emulator, and does nothing else).
- **Timbre IDs:** the high nibble is the timbre, the low nibble the group: 11h (Table 6 "+0"), 12h ("+1", the
  patches), 19h (EQ) for timbre 1; 21h / 22h / 29h for timbre 2 (Table 2's "1x" / "x1~x2" read the other way).
- **41 value:** the shown value (EG1 INT -63 is 41 value -63, stored 01h); the OS setters were run for every value.
- **Formant hold** (vocoder +46-77, 16 bands of 0-32767, low byte first): the 41 setter of the OS writes only the
  low byte, so the editor sends the whole program for these.
- **Effect type:** a new type writes that type's parameter defaults and CTRL 1 / 2 assigns (from the descriptor;
  parameters beyond its count keep their bytes): the editor does the same.
- PCM/DWGS wave select is byte 19 (range type 28: 0 to the wave count - 1, set at run time from the PCM data,
  0C050CD8); the OS copies the wave names from the PCM data in flash at run time (FUN_0c05065c; record 58 shows the
  8-character name, 0C04C964), so they are not in the OS image or the system update: the editor uses the Owner's
  Manual list (64 names), which Korg's Sound Editor 1.1 has too (*SynthPcm, mixed case).
- **OSC1 Control 1 / 2 follow the wave and OSC MOD** (the receiver run, stage 2): the setters (0C04DCE2 / 0C04DD56),
  getter (0C04DA0E) and formatters (0C04C758 / 0C04C830) take the class of the timbre (category table 0C054A64: SAW
  ... SINE give the OSC MOD 0-3 as the class, FORMANT 4, NOISE 5, PCM/DWGS 6, AUDIO IN 7): Control 1 is -63..+63
  (stored + 64) with AUDIO IN and "---" with PCM/DWGS; Control 2 is -63..+63 with FORMANT ("+00") and NOISE ("LPF63
  ... CNT ... HPF63"), 0-31 stored x 4 shown 01-32 with VPM, 0 with AUDIO IN, and not used with PCM/DWGS (byte 19 is
  the wave select). OSC MOD is WAVEFORM for waves 4-7. A 41 wave or OSC MOD change makes the OS recall Control 1 / 2
  from memories it keeps per timbre and class (FUN_0c03f4de / FUN_0c03f3ca, RAM 0C0CEDC4), reset by a program load
  (each class then starts at shown value 0; PCM/DWGS only recalls Control 1). The editor has Control 1 / 2 per class
  (`OSC1_CLASSES` in the generated file, texts swept per class) and sends the whole program for a wave or OSC MOD
  change, starting the controls of a new class where the unit starts them after a load.
- **Effect CTRL assigns follow the sync switches:** when BPM SYNC, LFO SYNC or OSC MODE of an effect changes (a 41),
  the OS moves a CTRL 1 / 2 assign that points at the switch's off parameter (TIME, LFO FREQ, FIXD.FREQ) to its on
  parameter (the synced one) and back (table 0C05F728: switch, off, on, twice per type; FUN_0c046408). The editor
  does the same (`sync` in FX_TYPES).
- **LFO start phase:** bits 0-4 of LFO1 / LFO2 byte +68 / +72 of a timbre are "not use" in Table 2 and have no OS
  record or page, but OS 1.04 reads them when Key Sync is TIMBRE or VOICE: the index into its phase table
  (0C031AF4: 0-31 x 10 degrees, FUN_0c018348) the LFO starts at. The factory programs hold 0. The editor has them
  as "Start Phase" (sends the whole program).
- **Unison byte:** timbre byte +4 bits 4-7 are "not use", but some OS code tests the whole byte (zero = unison off:
  0C00C9C2 and others) where the rest masks bits 0-3: set in timbre 1 they changed the DSP messages in 7 of the 8
  programs tried. They must stay 0 (the factory programs and the INIT program hold 0; the editor keeps them as read
  and never sets them).
- The other dummy / not-use bits and byte 15 bits 0-3 (record 28, the Category), byte 208 bit 6 (record 230) and the effect byte 0
  bit 7 do nothing in OS 1.04 (`tools/korg/mkxl_unused.mjs`: each byte's free bits flipped in turn in eight programs
  (SINGLE, LAYER, SPLIT, MULTI, vocoder, PCM/DWGS, arpeggiator, LFO key sync), loaded, a note held and released, in the
  emulated OS: the same DSP messages and display; `re/microkorg-xl/work/unused_*.json`).

Value texts: every value of every record was formatted by the OS's own formatter on an SH-3 core
(`tools/korg/mkxl_fw.mjs sweep`): 156 program records, OSC1 Control 1 / 2 in each of the 20 wave / OSC MOD classes,
all 18 effect types' parameters (FX2 shows the same texts as FX1), 96 global records, about 40 000 values;
`mkxl_gen.mjs` writes them as short patterns or shared lists and the test compares every editor text with a fresh
sweep. The texts keep the OS's own characters ('"OFF"', '"FX OFF"', leading zeros as in "000.01Hz", "02.24kHz"); 1Dh
is shown as "-1" (C-1) and 1Ah as "±" (CC#16±). **What the LCD shows:** a formatter writes 8 characters into line 2
of the display buffer (0C0BB7AC) and marks dots (0C04B120: the dot after a character, not a character of its own);
the OS's LCD driver draws each with its own glyph, leading zeros included. The check plan puts every distinct OS
text (3 461) into line 2, lets the OS draw it and reads the LCD controller back (`XlOs.lcdText()`): every one shows
as the text the editor gives (the dots after the right characters, no zero suppression).

## Global (100 bytes)

Signed bytes (the factory global holds 00 for Transpose and the user scale, FFh for NO.ASSIGN in the CC map): Table 7
says "12+/-12" for Transpose, the OS and its factory data say a signed byte. Byte 2 bits 0-1 (INPUT1 / INPUT2 /
INPUT1+2: unnamed global record 2, formatter 0C04D1FC) is "not use" in Table 7: the record is on no page (the GLOBAL
pages are MST TUNE, TRANSPOS, VELCURVE, POSITION, KNOBMODE, PROTECT, LCDLIGHT; MIDI: MIDI CH, LOCAL, CLOCK,
ROUTING; MIDI FLT; MIDICTRL; CC MAP: page table 0C063A74 on) and OS 1.04 does nothing with it; the same for the
not-use bits and dummy bytes of Table 7 (byte 2 bit 6, byte 3 bits 4-7, byte 5 bits 0, 1, 6, byte 9 bits 1, 2, 6, 7,
bytes 10-15, 28-31, 97-99): each flipped in a global dump before a vocoder program is played, the OS sends the same
DSP messages and shows the same (`tools/korg/mkxl_unused.mjs --global`). The editor shows the input select as
Audio In with the OS texts. Korg's Sound Editors (XL 1.1, XL+ 1.0) call byte 2 bits 0-1 "Audio In Thru" (Off / Ext
1+2), but the THRU of SHIFT + VOCODER is a RAM flag in OS 1.04 (0C03E048 + 1Ch: FUN_0c042b92 toggles it and shows THRU
ON / THRU OFF, the boot clears it), not saved in the global. The global formatters read the value themselves (r6, or the global through 0C071358 for
MIDI1-3.SRC): all 10 032 texts swept. Send writes it whole (51; notLive). **A global dump keeps the unit's own** Memory Protect (byte 2 bit 7), MIDI
channel (all of byte 4), Routing (byte 5 bits 4-5) and SysEx filter (byte 9 bit 5): the receiver run with each of
them changed (`unitGlobal`); these four are read-only in the editor, set on the unit. With Routing USB only the unit
ignores MIDI IN.

## Messages and the editor

- Header F0 42 3g 7E; identity family 7E 00, member 00 00, version as OS 1.04 sends it: 04 01 01 00. Search Device
  (F0 42 50 00 dd F7) answers F0 42 50 01 0g dd 7E 00 00 00 04 01 01 00 F7.
- Read: 10 -> 40 (edit buffer), 1C pp 00 -> 4C (one program; the edit buffer stays), 0E -> 51.
- Live edits: one 41 per change (ID, sub ID, shown value), as the panel transmits; **OS 1.04 answers no 41** (the
  MIDI implementation says 23 / 24; an unknown ID or sub ID is ignored). Send writes the whole program (40, answer
  23); Store 40 + 11 pp 00 (answers 23, 21); Play: bank select 00 00 and a program change. Whole programs for the
  formant hold levels (the 41 setter writes the low byte), the OSC1 wave and OSC MOD, the LFO start phase and Rename.
- Memory Protect on: 11 -> 22, 4C -> 24, 51 -> 24, 40 -> 23 (the edit buffer is not protected).
- Not in the MIDI implementation (the receiver takes them, stage 2): 12 (mode request) -> 42 00 00 00 04 (a constant:
  the mode functions 0C0156EC / 0C01548C are empty in 1.04); 4E mm 00 (mode change) -> 23, no effect; 7F nn 00: nn 0
  / 1 set a flag the OS keeps and never reads otherwise (0C0BCC8D) and answer 23, nn 2 asks for it (7F 03 ff), nn 3+
  -> 26. They are leftovers of Korg's shared SysEx code; the editor sends none of them.
- Slots: the 8 genres (PROGRAM GENRE), 16 each (bank A categories 1-8, bank B 1-8), labels A11-B88.
- Complete dump: the current program, 128 one-program requests (group "Programs") and the global; the Branch Library
  sends 4C items as they are (each writes its program), answers waited for (awaitOnSend).
- Translator `korg-microkorg-xl` (timbre 1 to the shared model, timbre 2 as a layer, the whole program in `extra`).
- MIDI channels page: timbre 1 on the global channel, timbre 2 with T2.MIDI.CH (byte 13, shown on the Timbre 2 tab:
  its own channel in MULTI, GLOBAL = the global channel), Voice Assign, Level and Transpose of each.

## Check plan (stage 2)

`node tools/korg/mkxl_check.mjs [OUT] [--quick] [--only=a,b] [--part=i/n]` (results in `re/microkorg-xl/work/`; the
test runs the quick plan with a quarter of the live edits). The editor's own code builds every message; the OS keeps
or answers:

| Check | What | Result (2026-12-01, `re/microkorg-xl/work/check.json`) |
|---|---|---|
| identity | inquiry and Search Device: the editor's identity / describeIdentity, not the microKorg | OK: "Korg microKORG XL (OS 1.04)" |
| requests | the editor's requests (10, 0E) and the one-program request of all 128 slots | OK: 40 (402 bytes), 51 (121), 4C (404) x 128 |
| unlisted | 12, 4E, 7F (not in the MIDI implementation) | OK: as described above; edit buffer and global unchanged |
| read | 10 = the edit buffer; 1C n = the user memory copy and the flash for every n; 0E = the global | OK |
| liveEdits | every program parameter, every value (formant hold levels: 70 values; effect parameters with each of the 18 types), the editor's own messages (41, or the whole 40), the edit buffer compared after each, read back with 10 every 40th; the OS's sound-engine queues emptied between messages | OK: 58 098 changes, 1 449 read back with 10 |
| name | eight 41 (ID 0, sub 0-7) and Rename (40) | OK |
| loads | 40 and 4C of a SINGLE, LAYER, SPLIT, MULTI and vocoder program: edit buffer, user memory, flash, 1C back | OK: kept as sent |
| store | 40 + 11 into A11, A88, B11, B88, A45; the other 127 slots unchanged | OK: 23, 21 |
| protect | Memory Protect on: 11, 4C, 51, 40 | OK: 22, 24, 24, 23; flash kept |
| play | bank select + program change for six slots: edit buffer = that program, display | OK |
| global | every global parameter at its ends and middle sent whole (51 built by Send), 0E and flash back; then Memory Protect, channel, Routing and SysEx filter changed | OK: 284 dumps; the unit keeps those four |
| display | every distinct OS value text drawn by the OS into the LCD and read back from it | OK: 3 461 texts (1 417 with leading zeros, 1 272 with dots) |
| completeDump | fullDump (10, 128 x 1C, 0E) into Branch Library items | OK: 130 messages, 129 programs + global |
| sendBack | the Branch Library page sending a complete dump with eight programs moved round (40, 128 x 4C, 51, 40) | OK: flash, user memory, edit buffer and global as sent; 131 answers 23 |

## XL+

Its own editor, `korg-microkorg-xl-plus` (`docs/devices/korg-microkorg-xl-plus.md`): the XL program, global and
messages under the XL+ model ID 00 01 19 (identity family 19 01), its PCM/DWGS names (waves 1-28 differ), genres and
Auto Power Off (global byte 99 bit 0), built by `xlDevice()` of this definition. Korg posts no XL+ OS: the XL
emulator results hold for it as far as the XL+ OS treats the XL messages as OS 1.04 does.

## Out-of-range bytes: the OS getters clamp

The OS getters (record vtable slot 2; effect parameters through their descriptors) clamp a stored value outside the
range when they read it: T2.MIDI.CH (17+ reads 16), the amp pan and the 16 vocoder band pans (0 reads 1, 128+ reads
127: records 116 and 238-268) and the effect type (18-127 read 17); effect parameters read the byte signed, less the
bias, clamped (bit 7 set reads the minimum; CHORUS LFO SPRD 146 reads -18). The other records return the field as
stored. The editor reads these the same way (`CLAMPED` and the effect parameter getters; it never writes such
values): the XL factory programs hold some (band pans of 0 in the programs without the vocoder, FX1 LFO SPRD of
CHORUS 146 in 49 programs, FX2 DRY/WET 128 with type 0). `tests/korg-microkorg-xl.test.js` reads every value 0-255 of
every program field and effect parameter (every type) with the OS getter and the editor: all equal.

## Name box

Program name: 8 characters, printable ASCII (the OS font 0C00749C has a glyph for each; a . or ! lights the dot of the cell before); each changed character sent as its 41 (ID 0, sub ID 0-7), which the OS takes (the name row above). (generic/namefield.js; queue row 28, 2026-12-02.)

## Generator (queue row 60)

The Generator page is the generic one (`js/devices/generic/generator.js`, `views/generator.js`); the settings are `GENERATOR` in korg-microkorg-xl.js (the XL and the XL+ share it).
- Parts: the Program page's cards: Voice (voice mode, scale, arp assign, split key); for each timbre T1 / T2: Voice & Pitch (with the knob assigns), Oscillators, Mixer, Filters, Amp, EGs, LFOs, Virtual Patch, EQ; Vocoder, Vocoder Bands, Vocoder Filter; MST FX1, MST FX2; Arpeggio (with its steps); the name.
- Left alone: Category (a label), Octave and Latch (playing settings), timbre 2's MIDI Ch (MULTI: the MIDI channels page), the formant hold levels (typed values), byte 208 bit 6 (read only).
- Sending: the whole program once, then each change as its 41 when that is quicker (the changes the Program page sends as the whole program, the OSC1 wave and OSC MOD or an LFO start phase, go so here too), else the whole program; the page counts the pause the unit takes after a whole program (def.gapAfter, 150 ms).
- Checked in the emulator of the XL OS 1.04 (`node tools/korg/gen_check.mjs xl`): 12 generated programs sent whole, then each as the page sends it after the one before: the edit buffer equal after each.
- Speed (Node, this PC): a brood of 16 about 50 ms, a morph step about 3 ms.
