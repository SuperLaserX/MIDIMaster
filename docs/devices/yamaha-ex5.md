# Yamaha EX5 / EX5R / EX7

Definition: `js/devices/defs/yamaha-ex5.js` over the EX-family layer `yamaha-ex-*.js` and the reusable VL engine
`yamaha-vl.js` (catalog id `yamaha-ex5`,
"EX5/EX5R/EX7"). Work in stages: `docs/devices/yamaha-ex5-handoff.md` (state, design, stage plan).

**Unit:** an EX5 (identity member 33h), checked live on port "KS4" (2026-11-30). Backup of everything it answers:
`re/ex5/backup/2026-11-30/` (not in git; `INDEX.md` there).

## Sources

- **Data list** (MIDI data format, MIDI data table, implementation chart): Yamaha's EX5/5R DATA LIST,
  `https://usa.yamaha.com/files/download/other_assets/6/317996/EX5E2.PDF` -> `re/ex5/docs/EX5_DataList_E2.pdf`;
  the MIDI pages as text: `re/ex5/docs/EX5_midi.txt` (`pdftotext -f 42 -l 55 -raw`; `-layout` mixes the columns).
- **Owner's manual** (EX5, EX5R and EX7 in one): `https://usa.yamaha.com/files/download/other_assets/4/317964/EX7E1.PDF`
  -> `re/ex5/docs/EX5_5R_7_OwnersManual_E1.pdf` (+ `.txt`).
- **Firmware** (extracted into `re/ex5/fw/`, never run): main CPU XT350 (L) / XT351 (H) v1.11 (`'01.10.24`,
  "MAIN ROM Ver=1.11"; the 7z and the zip hold the same files), TG CPU XT352 / XT353 v1.14; an older set
  ("Version unknown": XT350C0-XT353C0, 4 x 27C800 in two sides each); EX7: main XT350C0 / XT351C0 v1.03 (the same main
  program, an older version: the main ROM serves EX5, EX5R and EX7, "Synthesizer EX5 / EX5R / EX7" strings), TG
  XT672 / XT673 v1.01 (its own TG program).
- **CPU images** (`re/ex5/img/`, made from the chip pairs): each pair is one 32-bit big-endian bus, the H chip bits
  31-16 and the L chip bits 15-0, each chip file little-endian per 16-bit word. Both CPUs are **Fujitsu FR (FR30
  family)**, not H8 (the catalog's "H8/16-bit vectors" read the chip halves as 16-bit vectors): ROM at 200000h, the FR
  vector table at 2FFC00h (reset 2F0288 main, 20027E TG). `tools/yamaha/fr_dis.py IMAGE START [END|+N]` disassembles
  (a port of MAME's frdasm.cpp). Ghidra 12 has no FR module. Strings of the main image:
  `re/ex5/img/ex5_main_v111_strings.txt` (address, text).

## Protocol (`yamaha-ex-sysex.js`)

| Message | Bytes |
|---|---|
| Identity reply | `F0 7E 0n 06 02 43 00 41 02 xx 00 00 00 7E F7`, xx = 33h EX5, 34h EX7, 40h EX5R (the data list's "34(EX5/5R)" is the EX7: the EX5 unit answers 33h) |
| Bulk dump | `F0 43 0n id bh bl ah am al dd.. cc F7`; id 5Bh (voices, performances) or 57h (VL) |
| Dump request | `F0 43 2n id ah am al F7` (the receiver also takes 3n) |
| Parameter change | `F0 43 1n id ah am al dd.. F7` |
| Remote switch | `F0 43 1n 5B 0A 00 kk 01/00 F7`: a panel key down / up (Table 16: F1-F8, ten keys, ENTER, EXIT, VOICE, PERFORMANCE, STORE, UTILITY...) |
| Master tune | `F0 43 1n 27 30 00 00 mm ll cc F7` |

n = the Device No (Utility; the unit's is 1, n = 0). Checksum: byte count + address + data + checksum = 0 mod 128.

**Packing.** Voice and performance bulks carry 8-bit data packed 7 to 8: each group of 7 bytes is followed by a byte
with their top bits (bit j = byte j of the group). The data list's NET SIZE is the 8-bit data, GROSS SIZE the
packed count. The VL bulk is plain 7-bit data. **Quirk:** a voice of four elements (764 bytes net, 110 groups)
comes with a count of 880 but 879 data bytes (the last group's top-bit byte, padding only, is left out; checksum
correct). The unit takes a full 880-byte message.

### Bulks (all answered on request; verified 2026-11-30)

| Address | Contents | Size (packed) |
|---|---|---|
| 5B 10 00 00 | Performance edit buffer, common | 152 |
| 5B 3p 00 00 | Performance edit buffer, part p+1 (0-F) | 144 |
| 5B 11 00 nn | Performance nn+1 (1-128): one message, common + 16 parts | 2456 |
| 5B 40 00 00 | Voice edit buffer (common + its elements) | 424-880 normal, up to 19584 drum |
| 5B 60 ee 00 | Voice edit buffer, element ee+1 | 152 |
| 5B 5b 00 nn | Voice nn+1 of bank b: 1 Preset 1, 2 Preset 2, 3 Internal 1, 4 Internal 2 (presets: sent, not received) | as 40 00 00 |
| 57 20 00 00 | VL edit buffer | 1387 (7-bit) |
| 57 31 00 nn | VL user voice nn (00-0F = VL257-VL272) | 1387 |

The receiver (main ROM 2C8058: F0, 43, id 5B / 57 / 27, then the type nibble; bulks 2C9100, requests 2C957C) takes
**only these addresses**: there is **no system / utility dump and no utility parameter change** (the Utility settings
are kept on the unit and saved to disk; the owner's manual has no bulk-dump function either). Over MIDI they can only
be reached by the remote panel keys. A device limit.

Timing: the unit answers a request within ~40 ms (a performance in 0.8 s, a drum voice up to 5 s at DIN speed). After
a voice bulk it ignores requests while it loads the voice: wait 0.3 s after the end of the bulk (measured).

### Voice data (Table 11 / 12)

The voice bulk holds the common block (236 bytes) and then only the elements that are on, 132 bytes each, in order;
the data is padded with zeros to a multiple of 7 before packing. Common byte 14 is the element on/off flags (bit 0-3 =
elements 1-4) for a normal voice, the key count for a drum voice; common byte 59 bits 0-2 the voice type (0 AWM, 1 VL,
2 FDSP, 3 AN-poly, 4 AN-layer, 5 AN+FDSP, 6 Drum), bits 3-4 the insertion type (Type1-3). The factory banks:
Int1/Int2 and Pre1/Pre2, 128 voices each (drum kits up to 14 KB unpacked).

**Edit flags** (bit 7 of bytes 11 and 12: name character 12 and the category; the same two bits of every
performance block). Measured 2026-11-30 (stage 5): the backup's voice edit buffer ("Big Brass", Pre1 081) had them
(20h -> A0h, 08h -> 88h); selecting the voice by bank select + program change clears them (the ROM voice has none), and
neither parameter changes (a name character changed and set back), EDIT / EXIT nor the voice selection keys set them
again; a bulk that carries them is kept as sent (that is how the restore puts them back). In the performance edit
buffer the unit sets them on parts 2-16 after a part bulk or a parameter change (part 1 keeps what it receives), and
on the common block after some bulks; a stored performance keeps them as sent (the backup's performance 001 had them
in memory; during stage 5 they disappeared from it without a store to it, and storing the backup file put them back).
They are status bits, not sound data: the editor clears them when it reads an edit buffer. On receipt the unit also
clears out-of-range bits (element 4 byte 124 of Int1 001 had bit 7 set in memory, range 00-77h).

**AWM element byte 124 bit 7** (stage 8, measured): set in 42 of the 93 four-element voices of the backup (always on
element 4, value 80h: B/C Random Sens 0, Fc Random Sens 0); a voice selected on the EX5 shows it in the edit buffer.
The TG reads only bits 4-6 (B/C Random Sens) and 0-2 (Fc Random Sens) of that byte (TG ROM 23D8DE / 23D946: `>> 4 &
7`; 23D87A: `& 7`), so the bit is no sound data. Over MIDI it cannot be put back: a voice bulk with it into the edit
buffer reads back 00h there, and the EX5 STORE of that buffer writes **70h** into the slot (B/C Random Sens 7: a
different sound; Grusin Split into Int1 001 and Int1 128, read back); a bulk store (53 00 nn) writes 00h. The editor
therefore sends every voice without it (`withoutB124` in `yamaha-ex5.js`: AWM elements only, byte 124 of a VL or AN
element is another field): stored, the slot holds 00h, the same sound (Grusin Split with 00h into Int1 128 read back
exact). The bit is shown read only ("Element byte 124 bits 7-7": no descriptor or page has it, the TG ignores it).

**What sets them (stage 6, measured on the voice edit buffer, `re/ex5/live/stage6_flags_result.json`):** nothing that
MIDI reaches. With Pre1 081 selected (flags clear) they stayed clear after: EXIT / VOICE; EDIT; INC / DEC on the
edit pages F1 and F2 (real edits: the voice type and element bytes changed, the panel's own "edited" state);
EDIT again (Compare on and off, which swapped the edited and original data in the buffer); EXIT out of Edit; the
STORE page opened and left; SCENE 1; KNOB MODE; Performance mode and back. Program changes clear them; a bulk keeps
them as sent; the panel STORE of a buffer without them stores none. In the firmware they lie outside every
descriptor range of parameters 100B / 100C (name character 32-126, category 0-22): no page shows them; the category
lookup for the voice lists (2B9504) returns the edit buffer's byte 12 with its flag for the current voice. Left as a
device detail: the physical knobs, data dial or a disk load (not reachable over MIDI) may set them; the editor
neither shows nor sends them (cleared on read), and a restore puts them back by bulk.

**Parameter changes** (Tables 3-6) address the edit buffer by parameter number, not by byte: 40 00 00-01 11 common
(2 data bytes each), 50 00 00-62 common controls (2), 60 ee 00-5E and 70 ee 00-4C element parameters (3 data bytes).
They act in Voice mode only. Where each one lands in the bulk was measured on the unit (`tools/yamaha/ex5live.py
sweep`, results `re/ex5/live/sweep_voice.json`): see "Parameter map" below.

### Parameter map (measured 2026-11-30)

Every address of Tables 3-6 was set to 0, 1 and its maximum in the edit buffer of a four-element AWM voice (Int1 001
"Grusin Split") and the buffer read back after each (`tools/yamaha/ex5live.py sweep`; 417 addresses; results
`re/ex5/live/sweep_voice.json`, readable `re/ex5/live/voice_map.txt`; `re/ex5/live/regen.sh` rebuilds the map).

- **Common (Table 3, 40 00 00-40 01 11):** address n sets common byte n for n = 0-135 (names clamped to 32-126; effect
  values clamped to the current type's range, e.g. reverb parameter 1 to 69 for the baseline's type; the H address of
  a 16-bit effect value also rewrites the L byte). 40 01 0A-01 10 are the bit fields of byte 136 (Assign Mode bit 7,
  AN/VL Assign bits 5-6, AWM Mono/Poly bit 4, AN/VL Mono/Poly bit 3, bit 2 a reserve bit, Portamento Mode bit 1,
  Portamento Sw bit 0); 40 01 11 byte 137. Ins Type (40 00 3B) is byte 59 bits 3-4.
- **Common control (Table 4, 50 00 00-62):** 50 00 nn sets byte 138 + nn up to 5D (assign switches 138-163, VC depth /
  destination / element 164-211, pitch bend 212-213 (10h-58h), knob scenes 214-231); 5E Arpeggio On = byte 232 bit 7,
  5F Arpeggio Type = byte 232 bits 0-6 (0-99), 60-62 bytes 233-235 (tempo clamped at 220).
- **Element (Tables 5 and 6, 60 ee al / 70 ee al, ee = element slot):** each address sets one field of the element's
  132 bytes (the list: `js/devices/defs/yamaha-ex-awm-map.js`, generated by `tools/yamaha/ex5_awm_gen.py`), e.g. byte 0
  bits 6-7 wave bank, bytes 2-3 the wave number (16 bits, clamped to the bank's last wave), byte 4 random pan bit 7 +
  pan, byte 5 release loop / one shot / REVS / Vce bits 7-4 + scaling pan depth bits 0-3; sensitivities "-7 - +7" are
  stored 0-14 in nibbles.
- **Not taken as parameter changes** (the editor sends the whole voice instead): the voice type (40 00 3C, byte 59
  bits 0-2) and element type (60 ee 01, element byte 0 bits 0-2): ignored; the element switches (40 00 0E, byte 14):
  the unit drops every element; the static filter type (70 ee 3C, element byte 119): the unit also resets the static
  filter's frequencies and gains.
- Bits no parameter change reaches are shown read only ("Other bits"); a 7-bit value's unused top bit belongs to its
  field (the unit clears such bits when it receives a voice).

## Live checks (2026-11-30, EX5 on "KS4")

All writes after the complete backup, with main's OK; the unit was left as it was found (below).

- **Editor messages into the edit buffer** (`tools/yamaha/ex5_plan.mjs` -> `ex5live.py check`; results
  `re/ex5/live/check.log`): 268 steps. Whole voices as the editor sends them (Int1 001, 002, 067, Int2 117, Pre1 081):
  the unit holds exactly the editor's data (Int1 001 apart from the stray bit it clears, above). Every 7th live
  parameter at its maximum and minimum over the common block and all four elements: 251 exact, 14 clamped by the unit
  on their own byte (effect values beyond the current type's range), 2 different: the 16-bit effect values, whose H
  address also rewrites the L byte; the editor now sends H then L, checked again (5 of 5 exact). Element numbering:
  60 01 02 on a voice with element 1 off (Int2 117) sets element **slot** 2 (ee is the slot, not the n-th element on).
- **Store** (`slots.store`, a voice bulk to 53 00 7F): Int1 128 "Wurli Amp" read first (identical to the backup), the
  editor's voice stored (renamed "EX5 TEST"), read back equal to the editor's data; then the backed-up original
  written back and read back **identical to the backup byte for byte**. No Memory Protect message was needed.
  (Stage 6: such a bulk store is only right for a voice of the same size as the slot's; Store now goes through the
  EX5's own STORE: "Drum voices", Store.)
- **Restored:** the voice edit buffer ("Big Brass", with its two flag bits) by sending the backed-up edit-buffer bulk:
  read back identical to the backup; the performance and VL edit buffers were never written and read back identical.
  Mode: Voice mode throughout (never changed).

### Play (2026-12-02, EX5 on "KS4")

The user: Play on a voice did nothing while "Send to edit buffer" worked. Measured: Play's bank select MSB 63 / LSB 2 +
program change for Internal 1 #5 was taken on **none of the 16 channels** (the voice edit buffer read back unchanged
each time; it was then restored byte for byte), while voice bulks to 40 00 00 were taken. So the unit was in Performance
mode or had UTILITY > MIDI receive program change off; neither can be read over MIDI (no utility dump). Play
(`playVoice`, `playPerf`) now sends the program change, reads the edit buffer back, and when its name is not the slot's
sends the voice (or performance) to the edit buffer by SysEx, as Send to edit buffer does, with a note once a session
saying what the unit needs for Play to select the slot itself. The fallback message for Internal 1 #5 (587 bytes, built
by the editor) was taken by the unit ("Pulse Smack" in the edit buffer). A VL voice sent this way keeps the VL wave of
the voice last selected (see VL).

## Value texts (stage 2, from the firmware)

Every value the editor shows comes from the EX5's own edit pages: `tools/yamaha/ex5_texts.mjs` runs the main ROM's
value formatters in an FR30 emulator (`tools/yamaha/fr30.mjs`) and writes `js/devices/defs/yamaha-ex-fw.js`
(generated; readable dump `re/ex5/fw/texts.txt`); `yamaha-ex-texts.js` turns it into options and formats.

- **Parameter descriptors** (main ROM v1.11): one 16-byte record per edit parameter: formatter, initial value, min,
  max, display offset, flags (the formatter gets value + offset: 2BAA36). Parameter numbers are area << 12 | index:
  area 1 the voice common at 28F6D8 (index = Table 3 address 00-91h, then Table 4 + 92h), area 9 the AWM element at
  28EC18 (Table 5 address, then Table 6 + 5Fh). The edit buffer is held one byte per parameter in RAM (72B30C).
- **Effect types** (records: name, descriptor table, (label, parameter id) pairs): reverb 24F304 (13 types),
  chorus 24E854 (18), insertion S 24D9B4 (25), insertion L 24AB94 (80), FDSP 2464E8 (10, B8h each). A type's
  parameter n is the common byte after its type byte + n; 16-bit values (flags 0Eh) are high x 256 + low. The editor
  shows each type's own parameter names, ranges and texts ("Reverb Time 2.1 s", "LPF Cutoff 5.6kHz") and hides the
  bytes a type does not use.
- **Static filter**: 9 records at 245F38 (L/H shelf ... thru) with the 14 parameters each (types 9-11, boost
  6/12/18 dB, use type 8's); type names 2D78A0.
- **DCF1 Type** as the screen shows it (LPF24A, LPF24D, LPF18, LPF12, LPF 6, HPF, BPF, BEF, thru) is a composite
  (area F, F0DCh): getter 3644D0 (filter 1 type bits, Q enable 1 / 2), setter 3642A0 (its table at RAM 7546C0 =
  ROM 29FC78: 0 0 4 0 4 2 1 3 0; LPF24A / 24D / 18 and thru also set filter 2 type 0, Q enables, Cnct seri, gain).
  The editor has it as "DCF1 Type" (whole voice sent); the raw filter 1 type bits stay as "Filter 1 Type (raw)".
- **Waves**: the TG ROM v1.14 (table v0.95 at 3636E4: wave n = entry n, 8-character name, category at +10): 420
  preset waves, shown as the firmware's "0001 Pf:Grnd1" (format 2671EC; checked against the data list's wave list).
  Bank names PRE / RAM / FLS (2D7308); RAM and Flash waves are the unit's own samples (number only).
- **Categories**: 229B8C (short and long names, e.g. "Cp Chrom.Perc").
- **VC destinations**: the rules of the formatter 2C27F4 with the names at 267910 (13 characters each), the
  insertion destinations named by the current insertion type's parameters ("EF1 LFO Freq"), the FDSP ones by the
  FDSP type (2673FC), AN / VL / DR destinations dashed for other voice types.
- **Arpeggio types** (2D6FD2): 50 presets by name ("001:PRE UpOct1"), 51-100 the user arpeggios (named on the unit).
- LCD glyphs: F8 "-2", F9 "-1", FC "+1" (three-digit signed values and octaves), FA an arrow.
- The RAM's initialised data (7543A4, 6A80h bytes from ROM 29F95C; start-up code 2F0508) is loaded into the
  emulator first; the soft float library needs exact DIV0U / DIV1 steps (MDH set between them) and MULU (ABh), which
  `fr_dis.py` had named MULH (fixed: AB MULU, AF MUL, BB MULUH, BF MULH).

**Factory values beyond the firmware ranges.** The descriptor ranges are the true ranges (e.g. Pitch EG Depth 0-127
where the data list says 28h-58h, Detune 53-203, Static Filter Type 0-11, PMD 0-255). Across the 503 normal factory
voices of the backup only these exceed them; the editor keeps and sends them as stored and shows their number with
"(beyond the range)" (a parameter change can only set the firmware range):
Pitch EG Depth / Hold Time /
Level Scaling Sense / FEG Initial Hold / 1st Rate / Fc scaling Sense at 128, D1R and Level Scaling Break Point 1 at
255, Velocity Limit Low 0 (range 1-127), LFO1 Wave 3 (saw / tri / squ), four sensitivities at 15 (range 0-14);
(stage 2 also listed Filter 2 Type 11, Static Filter Type 12 and a fourth sensitivity, I.Touch->AR Sense, at 15:
those were VL and AN element bytes read as AWM fields, gone since element 1 of a VL / AN voice shows its own view;
stage 5 removed FEG 2nd Rate up to 255 (byte 82 bit 7), Freq Vel Sense and PEG Rate Scaling Sense: bytes of the AN
element 2 of AN-layer voices,
stage 3);
common: chorus Low / High Freq and Gain left from an earlier type (0, 28, 64, 69), Insertion-S Low Freq 6, FDSP
Pickup Type 55 / 64, BP Low / BP High 64-103. Knob scenes at 128 and the VC destination element bytes with bits 4-7
set are typed values (their firmware pages draw them graphically: no formatter).

## VL (stage 3)

Two different things are called "VL element" on the EX5:

- **The VL element of a voice** (element 1 of a VL voice, voice type 1, element type 1): the same 132 element bytes and
  the same parameter changes (60 00 al / 70 00 al) as an AWM element, but the EX5 shows it with its own descriptors.
  The main ROM's descriptor lookup (2B9CB0, area 9 at 2B9E5E) reads the element type (parameter 9001h) and takes the
  VL table 2863F4 (AN: 286EB4; a drum voice: 287974; else the AWM table 28EC18). A parameter a VL element does not
  use has no formatter there (the screen shows "---"): the editor hides the AWM view of element 1 and shows the VL
  view (53 parameters: level, pan, the VL wave, coarse / detune, limits, vibrato, pitch scaling, pitch EG, amplitude
  EG, DCF, five-band EQ, switches). Labels: the VL edit pages (page items {parameter id << 16, label}: vibrato
  21C6C4, pitch EG 21D08C, amplitude EG 21F864, DCF and EQ 21DB04; generated as VL_LABELS), else the data list.
- **The VL element data** (Table 7, model 57h, 1387 bytes of 7-bit data): the VL "wave" itself (driver, pipe,
  embouchure, controllers...), held in the VL edit buffer (57 20 00 00) and in the 16 user VL voices (57 31 00 nn =
  waves 257-272). The EX5 has **no screen for these values** (no descriptor, page or string in the main ROM: checked;
  they are edited with Yamaha's VL editor software). `js/devices/defs/yamaha-vl.js` (reusable, no transport) turns
  the data list's Table 7 into parameters (`tools/yamaha/vl_table7.mjs` -> `yamaha-vl-map.js`, 1161 parameters):
  value texts from the data list (C-2..G8, controller numbers off / 1-95 / AT / VELOCITY / PB, named modes, signed
  values as two's complement in 7 bits or over two bytes). `yamaha-ex-vl.js` is the EX5 side (the VL page: VL edit
  buffer, the 16 user VL voices as slots, Init = InitVL, Rename, translator family `yamaha-vl`).

**Measured on the unit (2026-11-30):**

- The VL edit buffer holds the VL wave of the VL voice selected **by program change or on the panel** (a voice bulk
  into the voice edit buffer does not load it: it stays as it was; all zeros after power-on with an AWM voice).
- The VL element of a voice (sweep of Pre1 077 "Trumpet", `re/ex5/live/sweep_vl_element.json`): every VL parameter
  is a whole 7-bit byte (the AWM element packs smaller fields there: EQ frequencies in bytes 116-117...); EQ gains and
  Post EQ are 7-bit two's complement (40h = -64, 78h = -8). The VL wave is bytes 2-3 (16 bits, 0-271 = waves
  1-272; 256-271 the user VL voices); changing it also loads the new wave's EQ into bytes 115-130 (the editor says
  so and the voice is read again to see it). The VL descriptor of the "Bank" (parameter 0) is a screen value: it
  moves the wave number, not byte 0.
- Table 7 parameter changes (`tools/yamaha/ex5_vl_plan.mjs` -> `ex5live.py check`, `re/ex5/live/vl_check.log`):
  one or two data bytes as in the data list, stored as sent, except: name characters are kept at 20h-7Eh (7Fh is
  stored 7Eh); a breakpoint is kept between its neighbours (the editor's range follows them); the child reed
  resonance frequency offsets are clamped by the unit (see "Open" in the handoff).
- The voice bulk addressed to a bank (the backup files: 5B 5b 00 nn) is a store, not an edit-buffer load: checks
  re-address it to 40 00 00 (`re/ex5/live/*_eb.syx`).

VL wave names: the VL board holds them (they are not in the main or TG ROM; the formatter 2D747E prints "001 --:"
without the board). The editor uses the data list's "VL Wave(Element)" list (272 names; 257-272 the user VL voices,
"InitVL" as shipped).

### VL live checks (2026-11-30, EX5 on "KS4")

- `re/ex5/live/vl_check.log` (265 steps): the four VL voices as the editor sends them (exact); InitVL into the VL edit
  buffer (exact); every 9th Table 7 parameter at its maximum and minimum (202 exact; 51 breakpoints the unit kept
  between their neighbours, name characters 7Fh stored 7Eh, 8 child reed resonance offsets: next item); the VL272
  store (below).
- `re/ex5/live/vl_check2.log`: the 52 VL view parameters of element 1 (all but the VL wave) at maximum and minimum
  on Pre1 077: **104 of 104 exact**.
- `re/ex5/live/vl_check3.log`: Embouchure Child Reed Resonance Freq Control (min / max) and their offsets keep only
  8 bits (0-255: the high byte's bit 0) while Extend Control is off, the full 10 bits when it is on (the editor's
  range follows Extend Control). Breakpoints: Pipe/String Short Length Breakpoint 5 is clamped to its neighbours
  (56-68: every value in between exact); but the parameter changes of Vibrato Speed Breakpoint 1 / 2 and
  Amplitude & Filter EG Attack Rate 2 Breakpoint 2 store a fixed value (7, 0, 67) whatever is sent. The editor
  therefore sends any breakpoint change as the whole VL element (a bulk to 20 00 00, exact).
- Storing a user VL voice (57 31 00 nn): the unit stores it in a **canonical form** of its own (stage 5, measured):
  reserve bytes 61 / 69 become 01 and the breakpoint bytes of some groups are rewritten (Pipe/String Decay/Damping,
  the Embouchure controls, Pressure EG...: 101 bytes for "InitVL"). The result depends only on the data: the same
  input gives the same bytes every time, whatever VL wave or VL edit buffer is loaded (VL257 loaded, or the same data
  sent to 20 00 00 first: no change), and a stored voice stored again comes back unchanged (idempotent). The factory
  "InitVL" in the 16 user slots is not in that form, so VL272 cannot be put back byte for byte over MIDI (name and
  every other parameter equal); a voice the EX5 itself stored can. The editor's store note says to fetch the slot.

- After the checks the VL edit buffer was set back with the backup's bulk (all zeros, as after power-on with an AWM
  voice selected): the unit clamps a bulk to the ranges (name characters to 20h, EQ Band 2-5 Freq to 22 / 42 / 64 /
  84), so it now holds those 14 bytes instead of zeros (a volatile buffer: power-on clears it again).

## AN element (stage 3; element 2: stage 5)

Element 2 of an AN-layer voice can be a second AN element (element type 2: 21 factory voices, e.g. Int1 014 "Earth
Lead"); since stage 5 it has the same AN view (keys `e2_an_*`, parameter changes 60 01 al / 70 01 al: live check
`tools/yamaha/ex5_an2_plan.mjs`, `re/ex5/live/an2_check.log`, 171 of 171 exact or clamped on their own byte: FDSP SW
cleared as on element 1).

Element 1 of an AN voice (voice types 3 AN-poly, 4 AN-layer, 5 AN+FDSP; element type 2) uses the same 132 bytes and
parameter changes, shown with the AN descriptors (286EB4, chosen by the element type like the VL ones) and the AN
edit pages' labels (page items: VCO 21883C, VCO modulation 2186EC / 218794, sync 218A64, FM 218ADC, LFO 21C344 -
21C56C, pitch EG 21CF4C, mixer and amplitude EG 21F46C, filter EG 21D794, HPF / filter type 21D83C, VCF 21D89C;
generated as AN_LABELS). Layout measured (sweep of Int1 006 "Snoop Bass", `re/ex5/live/sweep_an_element.json`,
`tools/yamaha/ex5_engine_layout.mjs`): one parameter per byte in parameter order from byte 16 (85 parameters).
Live check (`re/ex5/live/an_check.log`): all 85 at maximum and minimum, 170 of 170 exact or clamped on their own
byte (Coarse Tune kept at 40-88 = -24..+24, the editor's range; FDSP SW cleared on an AN-poly voice). Every value of
the 66 factory AN voices has its firmware text.

**FDSP voices** (voice type 2): AWM elements plus the FDSP type and its parameters in the common block (bytes
115-135, already with the firmware's texts per FDSP type since stage 2) and the element FDSP switches: nothing
engine-specific beyond that. AN+FDSP voices show both.

## Drum voices (stage 4)

`js/devices/defs/yamaha-ex-drum.js`, the Drum voice page (object `drum`). A drum voice (voice type 6) is the common
block (byte 14 = the key count, 1-128) and one 132-byte element per drum key; the editor keeps 236 + 128 x 132 =
17132 bytes (unused key slots: INIT keys). The nine factory kits (Pre2 123-128, Int2 126-128) decode and encode byte
for byte (test).

- **Descriptors:** the main ROM's drum key table 287974 (area 9 for voice type 6: 2B9BA0 picks RAM 72B5BC and this
  table), the same parameter numbers as the AWM element. Labels: the drum key pages 217FA4-21849C (Level, Pan,
  Output Select, Recv Note Off, Key Assign, Alternate Group, Level Vel, Rev / Cho Send, InsEF Elem Sw, Start Offset,
  Loop Length Offset...), else the data list's element names; "Note" for parameter 0Eh (C-2..G8: the key the element
  plays; keys are chosen by note on the EX5). INIT key: the drum descriptors' initial values, sample PRE:0001 (as the
  owner's manual says ADD assigns).
- **Samples:** a drum key plays a sample (bytes 2-3, 1-1484), not a wave: the TG ROM's sample table at 359476 (1Ch-byte
  records: 8-character name, category at +8; 1485 records, the last "SinEnd.1" not selectable: 4095 is stored as
  1484) shown as the formatter 2C1F1C prints it, "1411 Pc:CongaL.1" (matches the data list's drum voice list). The
  sample bank is byte 0 bits 5-6 (a change also moves the sample: the unit set 1023 for bank 3).
- **Layout measured** (2026-11-30, a two-key kit made from Pop Kit: `re/ex5/live/drum_baseline_eb.syx`; sweeps
  `re/ex5/live/sweep_drum_element.json` (every Table 5 / 6 address at 0, 1, max) and `sweep_drum_element2.json` (the
  16-bit fields, values up to 65535)): the AWM byte positions with the drum key's own fields (byte 9 the note, byte 10
  bit 0 Recv Note Off, byte 11 bit 0 Key Assign, byte 5 bits 0-3 Output Select, byte 67 Alternate Group, byte 69
  Level Vel, bytes 107 / 108 Rev / Cho Send). `ee` of 60 ee al is the key slot (checked: 60 01 02 / 60 01 0E set key 2).
  Parameters the unit ignores in a drum voice (no change at any value): Detune 0Dh, LFO 2 and delay 1Fh-2Ah, pitch
  scaling 2Bh-2Dh, PEG rate scaling 3Ch, pitch random 3Dh, level scaling 4Fh / 50h / 52h / 55h / 57h, 6Eh, the filter
  key scaling 79h-81h / 8Fh-95h, A5h, AAh: their bytes are shown read only, named by what an AWM element keeps there
  ("Key byte 8 bits 0-7: AWM Detune"). 17h (slow / fast) is bit 5 of LFO Frequency.
- **The 16-bit offsets** (descriptors 52h Start Offset and 54h Loop Length Offset, 0-65535), measured on the unit's
  own page (stage 5: remote keys EDIT, F2 OSC, F6 Wave, cursor, INC / DEC, the edit buffer read after each):
  **Start Offset = key bytes 62-63, Loop Length Offset = bytes 64-65** (high byte first). The TG reads these two
  halfwords together (TG ROM 2157D6). Parameter changes: 60 kk 51 sets 62-63, 60 kk 53 (and 54) 64-65. Bytes 60-61 are
  descriptor 50h (16 bits, no range, no formatter): no page shows them and no parameter change reaches them; factory
  kits hold values there (500, 25, FFE9h...): shown read only, kept as stored. (Stage 4 had placed Start / Loop at
  60-61 / 62-63 by the descriptor order: corrected.)
- Ranges the unit enforces beyond its descriptors: Fc Random Sense (84h, 98h) 0-7 (descriptor 0-15); Pan 1-127 (one
  factory key holds 0).
- **Live check** (`tools/yamaha/ex5_drum_plan.mjs` -> `ex5live.py check ... --settle 0.6`, logs
  `re/ex5/live/drum_check*.log`): every key 2 parameter at its maximum and minimum, Keys = 3, a rename: all exact
  (232 steps; the first run lost 10 steps to the unit being busy after a large kit: repeated with `--settle 1`,
  `drum_check_redo.log`), Sample Bank = 3 also moves the sample (the editor says to read again).
- **Large drum voices:** a voice bulk of more than 61 keys (about 9.5 KB) sent at full MIDI speed is not written
  completely. Stage 5 found the pattern (86-key Pop Kit, several runs): the common block and keys 1-61 are exact; from
  key 62 on the unit leaves a few bytes as the buffer held them before (byte 127 of every key 62-86, and bytes 126 /
  128 / 130 of key 84), so the result depends on what the edit buffer held (the same kit sent twice looks exact).
  Sent in 512-byte pieces 150 ms apart (`tools/yamaha/winmm_send.py`, MME buffers of one SysEx) the kit arrives exactly
  after a normal voice. Smaller messages: the receiver takes only the whole voice (40 00 00, 5b 00 nn) and single
  elements (Table 12, 60 ee 00, edit buffer; ee = key slot). Element bulks are taken for drum keys, but not byte for
  byte (the element receiver puts 125 in byte 127 and clears static filter values the key's filter type does not
  use: key 84 bytes 126 / 128 / 130), and a store needs the whole voice. So: the whole voice, then element bulks for
  keys 62 on, a second or more after the voice (the unit is busy loading it; back to back they do not land), gives
  every value the EX5 uses. The read side is fine (`ex5live.py --rquiet 0.6`: the unit's reply comes in 1 KB pieces).
  **Stage 6 (done):** the editor sends a kit of more than 61 keys as the whole voice and then keys 62 on as element
  bulks 60 kk 00 (`drumSendMsgs`: Send to edit buffer, whole-voice changes, the Head Library, Store), paced by
  `def.gapAfter` (main's generic feature: the pause from the start of a message to the next; "Pacing" below).
  Checked on the unit (`tools/yamaha/ex5_pace_plan.mjs kits` -> `ex5live.py seq`, the editor's own messages and
  gaps, a normal voice ("Grusin Split") in the edit buffer before each kit): **all nine factory kits (66-105 keys)
  read back byte for byte**, every byte of the voice, not only the values the EX5 uses (the element receiver's
  changes stage 5 saw do not appear when the key's data is the one the whole voice already carried). Margins on FX Kit
  (105 keys): a pause after the voice of 0, 300, 750 and 1500 ms beyond its DIN time (+5 %) and 0 or 60 ms between
  the element bulks: all exact. Control: the whole FX Kit alone at full speed left 30 bytes of key 62 wrong (18
  values the EX5 uses: gain, sensitivities, Q / LFO enables...), so the element bulks are what puts keys 62 on right.

### Pacing (`def.gapAfter`, stage 6)

The EX5 needs a pause after some messages before it takes the next. `def.gapAfter(bytes)` gives the time from the
start of a message to the next one (`PACE` in `yamaha-ex5.js`; DIN time = length / 3125 bytes per second, + 5 %):

| After | Pause | Measured |
|---|---|---|
| a normal voice bulk (40 00 00, 5b 00 nn) | DIN time + 300 ms | requests are ignored while the voice loads (stage 1: 0.3 s) |
| a drum voice of up to 61 keys | DIN time + 600 ms | stage 4 (`--settle 0.6`) |
| a drum voice of more than 61 keys | DIN time + 1000 ms | 0 ms was enough on FX Kit (stage 6): a margin for slow interfaces |
| an element bulk (60 kk 00) | DIN time + 60 ms | 0 ms was enough |
| a program change | 300 ms | the voice loads (the store sequence sends the voice next) |
| a remote panel key (0A 00 kk) | 150 ms | store sequence (below) |
| INC / YES released (the store itself) | 3000 ms | stage 8: the store ends 1.6-1.9 s after the release (the EX5 then sends the bank select and program change of the stored voice; requests in that time get no answer); stage 6 / 7 had 1500 ms, which put the closing EXIT just before that end |
- **Store:** not offered for drum voices. A bulk of the 86-key kit to Internal 1 voice 128 (53 00 7F) at full speed
  left the slot broken (the common block with "86 keys" and the old voice's length); restored from the backup (read
  back identical); a two-key kit stored there next made the EX5 stop answering MIDI (2026-11-30, see the handoff).
  **Firmware (stage 5):** the voice memory is held by the TG CPU; the main CPU keeps an element allocation table of
  1024 slots (RAM 734228h, 2 bytes each: voice id = (bank - 2) x 128 + number, element index, bit 7 = free; free count
  354B1C; the panel's "Element memory full !" is message 95). The panel STORE (job 39A1F0 -> 2B7568) first frees the
  voice's old elements and allocates one per key (drum: 354B72) or per element that is on (normal: 354C7E), stops with
  "Element memory full" when there are too few, then sends the voice to the TG (2B4E16: header bank, number, size =
  236 + 132 x elements, then the data through the TG queue 7291A8). Those two allocators have no other caller: a
  bulk store over MIDI (receiver 2C8BE8 -> data task with class 4, id 23h / 24h = Internal 1 / 2) does not go through
  them, so the main CPU's table is not updated when a MIDI store changes a slot's element count (a normal voice over
  a voice of the same size, as in the editor's Store test, changes nothing there; a drum kit over a 4-element voice
  does). Not traced further (the MIDI store's own path to the TG).
- **Store through the EX5's own STORE (stage 6, offered).** The voice STORE page offers the current voice's bank and
  number as the destination (main ROM 39A6E0: F0A8 = the current bank F0A6, Preset 1 / 2 turned into Internal 1 / 2;
  F0A5 = the current number F0A3). So the editor (`panelStore`) presses EXIT, EXIT, VOICE (the Voice play page; they
  leave the edit buffer as it is: checked), selects the slot by bank select MSB 63 / LSB 2 or 3 + program change, sends
  the voice to the edit buffer (a kit over 61 keys with its element bulks), then presses STORE, ENTER, INC/YES and
  EXIT (remote keys 0A 00 27 / 13 / 17 / 14, on then off, paced by `def.gapAfter`). That is the panel's own path: the
  STORE job frees the slot's elements and allocates the new ones (or shows "Element memory full !" and stores
  nothing). Checked on Internal 1 voice 128 (backed up; `tools/yamaha/ex5_pace_plan.mjs store`, results
  `re/ex5/live/stage6_store_result.json`): Int1 128's own voice renamed "EX5 STORE1" (exact: the sequence lands on Int1 128),
  the two-key kit (the case that hung the unit over a bulk store) "EX5 DRUM2" (exact; the unit answered; selected by
  program change it loads exactly), FX Kit (105 keys, 102 more elements than "Wurli Amp") "EX5 DRUMFX" (exact; the
  unit answered), then "Wurli Amp" stored back the same way (below). After the FX Kit store all 255 other internal
  voices were read and compared with the backup: **255 of 255 identical** (`re/ex5/live/stage6_verify_after_fx_store.log`).
  "Wurli Amp" stored back the same way read back identical to the backup. The drum Store therefore goes this way
  (Internal 1 / 2, as the normal voices). It depends on the unit receiving program changes on the voice channel (Utility MIDI:
  Receive Pgm Chng on, which Play also needs) and on free element memory (1024 elements and drum keys in all; the
  factory set uses 775): with too few the EX5 shows "Element memory full !" and keeps the slot as it was.
- **The bulk store is not safe for normal voices either (stage 6, measured).** A voice bulk of 4 elements ("Grusin
  Split" renamed "EX5 MIDI4") to Int1 128 (53 00 7F) over the 3-element "Wurli Amp": the slot then held the 4-element
  header (byte 14 = 0Fh) with only 3 elements of data (the old length; the unit answered). The MIDI store writes the
  slot's old size, as the stage 4 kit did. So **the voice Store goes through the EX5 STORE too** (`panelStore` for
  both pages), and the Branch Library sends a dump's voice bulks to Internal 1 / 2 as that STORE too (stage 7:
  `def.rewriteOnSend`, "Sending a dump back" below): storing them by bulk is only right while each slot still holds
  a voice of the same size. Int1 128 was then stored back by the panel path and all 256 internal voices compared with
  the backup: all identical. Performances (11 00 nn) and user VL voices (57 31 00 nn) have fixed sizes: their bulk stores
  stay (checked in stages 3 and 5).

## Performances (stage 4)

`js/devices/defs/yamaha-ex-perf.js` + generated `yamaha-ex-perf-map.js` (`tools/yamaha/ex5_perf_gen.mjs`), the
Performance page (object `perf`) and its **MIDI channels** page (`obj.multi`: receive switch, MIDI channel, voice
bank MSB / LSB / program, layer switch, volume, pan, note limits).

- Data: common 132 bytes + 16 parts x 126 = 2148 (one packed bulk 11 00 nn, 2456 bytes); edit buffer 10 00 00 + 3p
  00 00 (17 requests); live parameter changes 10 am al / 3p am al (2 data bytes, Performance mode only); Store = the
  bulk to 11 00 nn; Play = a program change (Performance mode). INIT: the firmware's INIT performance common (main
  ROM 23272C, "Init Perform"), parts from the part descriptors' initial values.
- Descriptors: area 3 performance common 2915E8 (index = Table 1 address, 01 xx = 80h + xx), area B performance part
  290888 (index = Table 2 address); reverb / chorus parameters per type from the same effect records as the voice
  (type bytes 15 / 35). Labels: the performance pages' items (areas 3 and B), the part edit page's text where several
  pages name one parameter ("Cho Send", "Bright", "PB Upper"); else the data list's names (controller depth / curve /
  offset / CC numbers have no page item).
- **Table 2 "reserve" 1D-66 is the part's own voice control set**, shown on the part pages (ids B01D-B066): the 13
  controllers' switches to the 16 control sets (Src Sw; per controller a high byte = sets 9-16 and a low byte = sets
  1-8, bit n = set n+1: the page item ids carry the bit number in bits 8-11), the sets' Dest Depth, Dest Param and
  Elem Sw 1-4 (bits 0-3). The voice common bytes 138-211 have the same layout (VC pages 258A50ff, ids 1092-17AB and
  10CC-13DB).
- **The bulk layout** is the data list's (Tables 8 / 9: the field order, packed fields right-aligned with the first
  listed highest, as measured for the voice), checked against the 128 factory performances and **confirmed by a sweep
  on the unit** (stage 5, Performance mode: every Table 1 / 2 address at 0, 1 and its maximum, the block read back:
  `re/ex5/live/sweep_perf.json`, `node tools/yamaha/ex5_perf_gen.mjs`): every change lands in its data list field.
  Three data list "reserve" rows are stored: Table 1 38h-3Ah = common bytes 56-58 (firmware descriptors -64..+63, no
  page) and Table 2 6Ch = part byte 101 bit 4 (an off / on descriptor, no page): read only, kept as stored. Reverb /
  chorus parameters the baseline's types do not use did not move (clamped to 0): their placement stays the data
  list's. Side effects measured: a part's TG bank or program change also copies the new voice's control sets into
  the part (bytes 24-97; the editor says to read again); an Arp Type change set an out-of-range tempo to 90.
- Bits no parameter uses (part byte 3 bits 4-7, 17 bits 2-3 / 6-7, 100 bits 4-7, 101 bits 4 / 7, 125 bits 6-7; common
  14 bits 1-7, 55 bits 3-7, 112 / 126 bits 1-7; the reserve bytes 34, 56-58) are read only; the Elem Sw bytes' bits
  4-7 (set in factory data as in voices) are read only too.
- **Not taken as parameter changes:** the part's control sets (Table 2 1Dh-66h: no change at any value): the editor
  sends the part's bulk (3p 00 00) instead. The Arp Tempo change stops at 127 (the descriptor range is 0-220, shown
  30-250): above 127 the editor sends the common block (a bulk keeps 128-220).
- **Live check** (stage 5, `tools/yamaha/ex5_perf_plan.mjs` -> `ex5live.py check`, `re/ex5/live/perf_check.log`,
  318 steps): three whole performances as the editor sends them (17 blocks each, every block read back), every 4th
  parameter of the common block and of parts 1, 9 and 16 at maximum and minimum, the MIDI channels page's columns on
  parts 2, 7, 12 and 16, a rename. All exact apart from the unit's own rules: the edit flags (above), the Elem Sw
  bytes' bits 4-7 of parts 3-16 (the unit puts its own there after a part bulk: they are on no page), the control set
  copy on a voice change, Layer Sw refused on some parts (7, 9, 12, 16 of performance 1), MD Bank LSB 127 kept at 2,
  Init Delay / Delay Ofst clamped to the reverb / chorus type.
- **Store** (11 00 nn) checked on performance 128: the editor's data (renamed "EX5 PERFSTOR", part 1 volume changed)
  read back exactly; the backup stored back and read back identical. The unit answers no request for about 1 s after
  a performance store. **Play:** bank select MSB 63 / LSB 64 + program change (the EX5 sends the same when it enters
  Performance mode); a program change alone also works in Performance mode.
- The performance edit buffer after power-on ("Init Perfrom", the backup's) holds 0 in the 13 controller curve fields
  whose range starts at 1 (common bytes 59, 61, 63, 66, 69, 72, 75, 78, 81, 84, 87, 90, 93 low nibble: Bend Wheel ...
  Knob6 Curve): a bulk cannot put those zeros back (the unit keeps 1); a power cycle does. Entering Performance mode
  loads the current performance into this buffer (stage 6: restored by `ex5_restore.py --perf-edit`).
- Translator (`perfToCommon` / `perfFromCommon`, kind `performance`): parts with receive, channel, voice, level,
  pan, transpose, note and velocity limits, layer; the whole performance in `extra` (family `yamaha-ex`).

## Stage 2 leftovers (stage 4)

- **Controller Assign Switch bytes** (common 138-163): 13 controllers x 16 switches "PB to VC1"... (the VC pages'
  Src Sw: low byte bits 0-7 = VC1-8, high byte = VC9-16); a change sends the whole byte (50 00 nn takes 0-255,
  measured in stage 1).
- **VC destination element bytes** (196-211): Elem Sw 1-4 = bits 0-3 (page ids 10CC-13DB); bits 4-7 (set in many
  factory voices) appear on no page and a parameter change clears them: read only, kept as stored.
- **Bytes 111 / 112** (Table 3 71h / 72h, reserve): the firmware has descriptors (a 0-127 level, initial 100; a pan,
  initial C) but no page item: read only. **Byte 136 bit 2** (01 0E): descriptor 108Eh "mlti / sngl" (inverted), no
  page: shown with those texts. **Byte 115 bits 6-7** (data list "Insertion Large / Small"): kept with the FDSP type
  (bits 0-5); what the TG does with them is not known.
- AWM element fix: Velocity Limit Low / High and Level Scaling Break Point 2 were read at bit 1 (a sweep artefact):
  whole 7-bit values at bit 0 (as the VL / AN views and the drum sweep show).
- Texts: the LCD glyphs F0-F6 are the numbers 16-10 in one character (MIDI channels); the AN label "FEG Vel Sens"
  (a regex in `ex5_texts.mjs` cut its last letter).

## Stage 5 (2026-11-30): Branch Library, complete dump, EX7 / EX5R, byte 115

- **Head / Branch Library** (`libraryItems`): voices, drum voices, VL voices (stage 1-4) and now performances: a
  performance memory (11 00 nn) is one item, the edit buffer's common + part blocks (10 00 00, 3p 00 00) together one
  item (edit flags cleared). `recognise` takes every EX bulk (5Bh, 57h).
- **Complete dump** (`def.fullDump`, 675 steps, one request each, about 5.5 minutes at DIN speed): the 128
  performances, Internal 1 / 2 (normal and drum voices), the 16 user VL voices; optional groups: the preset banks (read
  only: the receiver ignores 51 / 52 00 nn) and the edit buffers (voice, VL, performance common + 16 parts). Sending
  a dump back stores the performances and user VL voices; the voice bulks to Internal 1 / 2 were left out in stage 6
  (a bulk store keeps the slot's old size, "Drum voices" above) and go as the EX5 STORE of their slots since stage 7
  ("Sending a dump back" below).
- **EX7 and EX5R:** one main program serves all three (main ROM v1.11 strings "EX5 / EX5R / EX7", the model at RAM
  734D78h, referenced 101 times); the identity reply's member code names the model (`def.describeIdentity`: 33h EX5,
  34h EX7, 40h EX5R). The EX7's TG program (XT672 / 673 v1.01) has the same 420 waves and 1485 samples as the EX5's
  v1.14 (wave records equal at a shifted address, the sample table identical), so the value texts hold. The EX7 lacks
  the VL (its receiver ignores model 57h; VL, AN-layer and AN+FDSP voices are EX5 / EX5R only: owner's manual), has a
  61-key keyboard and one A/D input; the EX5R has no keyboard controls. The editor says so on the VL page and in the
  voice warnings of those voice types; the catalog keeps one entry (main decides on separate entries).
- **Common byte 115 bits 6-7** (data list "Insertion Large / Small"): the unit keeps them as a bulk sends them (all
  four values read back, Int1 001); no parameter change or page reaches them; factory voices use all values across
  voice and insertion types. Kept with the FDSP type byte as stored.

## Sending a dump back (stage 7, 2026-11-30)

- **`def.rewriteOnSend`** (main's generic hook in the Branch Library's send, `librarian.js` `sendMessages`): a voice
  or drum voice bulk to an Internal 1 / 2 slot (53 / 54 00 nn) is sent as the EX5 STORE of that slot (`panelStore`:
  EXIT, EXIT, VOICE, bank select 63 / LSB 2 or 3 + program change nn, the voice into the edit buffer, STORE, ENTER,
  INC/YES, EXIT), with the voice data exactly as dumped (bytes 11 / 12 too) and addressed to the unit's Device No and
  voice channel now (not the dump's); a kit over 61 keys goes as the whole voice and then keys 62 on as element bulks
  (`drumSendMsgs`). A kit over 61 keys to the edit buffer (40 00 00) also goes as `drumSendMsgs` (sent whole it loses
  bytes from key 62). Paced by `def.gapAfter` (the client also keeps its minimum gap, 150 ms by default): about 7 s a
  normal voice, 13 s a 72-key kit; all 256 internal voices of a complete dump about 30 minutes.
- **`def.skipOnSend`** keeps only what cannot go back: a voice bulk to Internal 1 / 2 that cannot be stored (checksum
  wrong, or fewer elements / keys than its header says) and the preset voices (51 / 52 00 nn: the receiver ignores
  them). Everything else goes as it is (performances 11 00 nn, user VL voices, the edit buffers).
- Tests (`tests/yamaha-ex5.test.js`): every one of the 256 internal voices of the backup becomes its slot's STORE with
  its data as dumped; the rest as it is; damaged and preset voices left out; the Branch Library page itself (fake DOM)
  sends a dump of Int1 128, Pre2 123, Int2 126 and performance 1 as two STOREs and the performance, the preset left
  out (toast).
- **Live check tool:** `node tools/yamaha/ex5_sendback.mjs BACKUP_DIR PLAN.json [--swap] [--expect DIR]` runs the
  Branch Library page's own send (`librarian.js` with the app's `DeviceClient`, `def.gapAfter` and the default pace)
  on a dump of backup files and records the messages and their times as a plan for `ex5live.py seq`; `--swap` sends
  each voice to the slot before it (every store changes its slot), `--expect` writes the bulks the slots should then
  hold (for `ex5live.py verify`). Plans, results and logs: `re/ex5/live/stage7/`.
- **Live check (2026-11-30, stopped after the first store).** Before it, the five slots (Int1 001, 011, 019, 128,
  Int2 126) read identical to the backup (`re/ex5/live/stage7/verify_before.log`). The rotated dump (`plan_swap.json`:
  Int1 001 <- Trumpet (VL), Int1 011 <- AN Layer, Int1 019 <- Wurli Amp, Int1 128 <- Alien Kit (72 keys), Int2 126 <-
  Grusin Split; Pre2 123 left out, as the toast said), sent with the page's own timing (`ex5live.py seq`): **the first
  store landed byte for byte (Int1 001 = Trumpet); after it the EX5 took no write at all.** It answers dump requests
  and the identity, but remote keys (EXIT, VOICE, PERFORMANCE), program changes, voice bulks to 40 00 00 and parameter
  changes were ignored (each read back); all 256 internal voices read: only Int1 001 differs from the backup (no store
  went elsewhere). The receiver (2C8058) answers requests itself (2C898E) and hands keys (2D28A6 -> the 64-entry panel
  key queue at 703408, read by the UI task), parameter changes (2BDD76) and bulks (2C8BE8 -> 2D200A) to the
  application task, which seems stuck: most likely a page or dialog after the panel STORE of a VL voice (the first VL
  voice stored this way; stage 6 stored AWM voices and kits only). The user then saw "Init Perform" on the screen
  and power-cycled the unit; it came up in Performance mode (performance 8 "Epic" in the performance edit buffer), so
  the remote keys queued while it was stuck (PERFORMANCE among them) had been acted on later. Stage 8 below.
- **Stage 8 (2026-11-30): the stall searched, the send-back checked again.** Tool: `tools/yamaha/ex5_steps.py`
  (steps with probes between them: a block read back, "does it take writes" by a parameter change of name character
  11 set and set back, the identity; it stops sending as soon as a write is not taken, and logs what the EX5 sends
  meanwhile). Plans and logs: `re/ex5/live/stage8/` (`mkplan.py` splits an editor STORE into its parts).
  - **No stall in 20 panel STOREs with the stage 7 timing** (Int1 001, 011 and 128), then none in the 15 of the
    send-back checks below: a VL voice (Trumpet) stored with pauses and probes between every part and with the
    editor's own timing; an AWM and an AN voice stored over a just selected VL voice (slow and editor timing); a VL
    store followed at once by the next STORE that selects another VL voice and sends an AN voice (the stage 7
    pattern); **the stage 7 messages themselves on the same slots** (`plan_swap.json` messages 1-36: Int1 001 <-
    Trumpet, Int1 011 <- AN Layer): both landed and the EX5 took writes after each. The stall did not come back; its
    cause stays open (Open questions in the handoff). It is not the VL store as such.
  - **The store's end, measured:** after INC/YES is released the EX5 answers no request for 1.6-1.9 s, then sends the
    bank select and program change of the stored voice (it selects it). The editor's closing EXIT came 1.65 s after
    the release, at that end: `PACE.store` is now 3000 ms (the EXIT a second later), about 7 s more for a dump of 5
    voices, about 6 minutes more for all 256.
  - **AWM element byte 124 bit 7** (above): found by the Int1 001 restore (a panel STORE wrote 70h where the dump had
    80h); the editor now sends voices without that bit (the slot then holds 00h, the sound unchanged).
  - **Send-back live check with the new timing** (the Branch Library page's own send, `ex5_sendback.mjs`, as one
    stream with the page's gaps): the backup dump (`plan_backup.json`: the five slots with their own data, Pre2 123
    left out), then the rotated dump (`plan_swap.json`: Int1 001 <- Trumpet (VL), Int1 011 <- AN Layer, Int1 019 <-
    Wurli Amp, Int1 128 <- Alien Kit (72 keys: whole voice + element bulks), Int2 126 <- Grusin Split), then the
    backup dump again. After each, every slot read back equal to what the editor sent (`--expect`: the data as dumped
    with byte 124 bit 7 cleared) and the EX5 took writes; after the rotated dump the other 251 internal voices were
    identical to the backup (256 of 256 as expected); after the last one 255 of 256 identical to the backup and Int1
    001 different only in element 4 byte 124 (00h, the backup 80h, see above); all 128 performances and VL257-VL271
    identical. Logs `log_backup1*.json`, `log_swap.json`, `verify_after_swap.log`, `log_backup2.json`,
    `verify_end.log`.

## Name box

Voice, drum voice and performance names: 12 characters, printable ASCII (the receiver clamps names to 20h-7Eh), each changed character a parameter change to the edit buffer; VL element names 10 characters. (generic/namefield.js; queue row 28, 2026-12-02.)
