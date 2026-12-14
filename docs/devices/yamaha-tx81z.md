# Yamaha TX81Z (and the 4-operator DX family)

Definition: `js/devices/defs/yamaha-tx81z.js` over the 4-operator code `yamaha-dx4.js` (voice
format, packing, the 8 algorithms, parameters, builder, translator), shared with the DX11
(`yamaha-dx11.md`), DX21 (`yamaha-dx21.md`) and DX100/DX27 (`yamaha-dx100.md`). Graphics:
`yamaha-dx-draw.js` (algorithm diagram and chooser; a 4-op EG graph). Tests:
`tests/yamaha-dx4.test.js`, `tests/yamaha-tx81z.test.js`. **Checked against its own v1.6 OS in an emulator ("Emulator
check" below, 47 checks), not yet on a TX81Z.**

## Sources: firmware and documents

- TX81Z v1.6 (`z:/firmwares/Yamaha_TX81Z_ROM_v1.6 _03-Feb-88.zip`, 64 KB, two 32 KB banks; file
  offsets below; v1.0-v1.5 and Yamaha's 1987 change log are also in the collection).
- **From the firmware:** the maximum of every VCED, ACED and PCED byte (table at 05F1: the 13 operator
  maxima, the 25 voice maxima, the 5 + 3 ACED maxima, the 12 instrument and 4 common PCED maxima), the
  INIT VOICE (packed, 0088), the labels of the edit screens (2849-2BE5: ALG, Feedback(OP4), Wave, Speed,
  Delay, P Mod Depth, A Mod Depth, Sync, P Mod Sens., AMS, EBS, KVS, Fix Range, CRS, FIN, OSW, DET, AR,
  D1R, D1L, D2R, RR, SHFT, OUT, RS, LS, Middle C, Poly/Mono, P Bend Range, Full Time/Fingered, FC Volume,
  P. Bias, EG Bias, Reverb Rate...), the value texts (saw up, square, triangl, S/Hold; norm/altr; delay,
  pan, chord; the micro tuning names 2EB5-2F57; MAX NOTES, RECEIVE CH, LIMIT/L, LIMIT/H, INST DETUNE,
  NOTE SHIFT, OUT ASSIGN, LFO SELECT, MICTUN= 2E5B-2EAD), the bulk headers ("LM  8976AE", "PE", "PM",
  "S0"-"S2", "LM  MCRTE0/1", "LM  976CRT") and the packing of the additional data in the voice memory
  (routine 8431: SHFT<<4 | FIX<<3 | FIXRG, then OSW<<4 | FINE per operator). The voice memory layout
  was checked against the 128 preset records (e.g. LatelyBass: PMS 5 in byte 45, transpose 12) and the
  init voices of the TX81Z, DX11 and DX100 (all packed) and the DX21 (in edit form, which fixes the
  VCED byte order).
- The DX100 v1.1 firmware's SysEx parser (B0D5): sub-status 0 bulk, 1 parameter change (12h voice),
  2 dump requests answered for formats 3 and 4.
- **From the TX81Z's MIDI code and screens (2026-11-26, third session)** — the lower bank (CPU
  8000-FFFF, file 0000-7FFF) holds the screens and the packing, the upper bank (file 8000-FFFF) the
  MIDI code; each calls the other through 8039 (index in RAM 40h; lower table 8202, upper table 8264).
  Listings: `python -I tools/yamaha/hd6303_dis.py lower.bin 8000 OUT 8039 tab:8202:13 tab:A184:31
  sw:B54A bt:B563 bt:B55E --auto` and `... upper.bin 8000 OUT 8039 tab:8264:30 E246 E28B E2C2 E2D9
  E306 E3EB E456 E4C3 E543 E5BE E62A E635 sw:AB7C bt:AB95 bt:AB90 --auto` (`bt:` is new: a routine
  followed by an inline table of byte offsets). Screen strings end in a display-type byte (< 20h) and
  use word tokens (>= 80h, dictionary ABF0); the display routines are the table A184.
  - **Frequency display** (type 3, A1E0; the DX11 has the same code at its 3600): RATIO: CRS indexes
    table B4EA, bits 0-1 pick 1 / sqrt 2 / pi/2 / sqrt 3 (A2A8: 100, 141, 157, 173), bits 2-5 a step
    n; ratio = (16 n + FIN) x multiplier / 16 (n = 0: 8 + FIN), with roundings for sqrt 2 (FIN 0) and
    0.70 / 0.86 -> 0.71 / 0.87; shown "CRS(RATIO)=1.06". FIX: ((CRS & 3Ch) x 4, or 8) + FIN, shifted
    left by the fix range: "FIN(FIX)=  440Hz". Fix range (A494): 255Hz, 510Hz, 1KHz ... 32KHz. FIN
    0-15 is accepted at every CRS (the receive check 8645 uses the maximum 15).
  - **Performance memory** (PMEM, RAM 6E45, 24 x 76): packing 8509 / unpacking 846B of the lower bank
    (per instrument OUT<<5 | voice bit 7<<4 | MAX NOTES, voice, LFO SELECT<<5 | RECEIVE CH, LIMIT/L,
    LIMIT/H, DETUNE, MICROTUNE<<6 | NOTE SHIFT, volume; MICTUN; key<<3 | effect<<1 | assign; name).
    The bulk "LM  8976PM" (sender E246) holds 32 records: 1-24, then eight copies of the SINGLE
    template (AF13). Init templates (87A6 ...): singl, dual, split, mono8, poly4. The PCED bulk
    (sender E383) is the RAM copy in order with the voice number split into its bit 7 and the rest.
  - **System** ("LM  8976S0", 27 bytes, sender E4C3): RAM 7565-756F (Master Tune, Basic Rcv.Ch,
    Transmit Ch, P.Change, Cont.Change, Pitch Bend, Note on/off, Exclusive, Mem Protect, Combine,
    A.Touch -> BC: labels in the order of the page table B5E5 and the screen records 20-23, 75-82 of
    A76C) and the 16-character power-on message (7740, "<Good morning!!>" at cold start, shown under
    UTILITY MODE). Value texts: omn (Basic Rcv.Ch 16), off/com/ind, off/norm/G1-G16, all/odd/even.
  - **Program change table** ("LM  8976S1", sender E543): 128 entries sent as bit 7 then the low
    seven bits; 0-159 voices, A0h-B7h PF01-PF24 (display A13A); cold start PGM n = voice n.
  - **Effects** ("LM  8976S2", 55 bytes, 75F1): Delay Time ((v+1)/100 s), Pitch Shift (-24..+24),
    Feedback, Effect Level, Select (LFO/velocity/note), Direction, Pan Range (maxima C7BB), then 12
    keys x 4 chord notes (key's note + value - 24, 49 = none "*"; display A098); cold start 99C9.
  - **Micro tuning** ("LM  MCRTE0" 12 keys from C3, "LM  MCRTE1" 128 keys): per key note 13-108 and
    fine 0-63 (64ths of a semitone; check C7A1); display A051 shows the nearest note with +0..+32 or
    the next note -31..-1.
  - **Parameter changes** (receiver D8DD): group 10h = PCED (0-109), 12h = VCED (0-86 and 93), 13h =
    ACED (0-22; 40h-4Bh are panel switches), and longer messages under 10h: `7B pp vv` system,
    `7C pp vv` effects, `7D kk note fine` octave micro tuning, `7E kk note fine` full micro tuning,
    `7F pp hh ll` program change table.
- **From Yamaha's 4-op data format:** the operator order OP4, OP2, OP3, OP1 in the data, the parameter
  change numbers (voice 12h, additional data 13h, performance 10h), and the PCED byte order (matches
  the firmware's maximum table: 8, 159 over two bytes, 16, 127, 127, 14, 48, 99, 3, 3, 1). Both are
  now confirmed by the firmware's receiver D8DD and the PCED sender E383 (below).

## Objects

- **Voice** (117 bytes: VCED 0-92, the operator switches 93, ACED 94-116): per operator AR D1R D2R RR D1L LS RS EBS
  AME KVS OUT CRS DET and FIX, Fix Range, FIN, OSW (W1-W8), SHFT; voice ALG, Feedback, LFO, sensitivities,
  Middle C, Poly/Mono, P Bend Range, portamento, sustain/portamento switches, controllers, name;
  Reverb Rate, FC Pitch/Amplitude. CRS and FIN are labelled and valued as the TX81Z shows them:
  "CRS(RATIO)" / "FIN(RATIO)" with the ratio including FIN, "CRS(FIX)" / "FIN(FIX)" with the frequency
  in Hz (CRS in brackets, four CRS values per step); Fix Range as 255Hz-32KHz. The DX11 shares this.
  Read by request ("LM  8976AE" then format 3); parameter changes 12h / 13h. Seen in the emulator of the v1.6 OS
  and followed by the editor:
  - **Operator switches** (OP1-OP4, parameter 93: bit 3 OP1 .. bit 0 OP4; receiver DA3F -> RAM 776E-7771, the
    "E1111" of the EDIT screens): in no bulk; a voice bulk and every voice selected turn all four on, so a whole
    voice is sent as "LM  8976AE", format 3, then parameter 93 when one is off.
  - **Not kept** (read only, the editor holds what the TX81Z answers): chorus (byte 70, answered 0), the pitch EG
    (87-92, answered 99 99 99 50 50 50) and the EG shift of OP1 (ACED byte 19): its parameter change 13h 13h is
    ignored (D93E handles 00h-12h) and the voice check 8645 clears it in every voice received or stored (the 32-voice
    bulk too); the SHFT page shows OP1 "of".
  - **Sustain / portamento switches** (68, 69): kept from a voice bulk, but their parameter changes are ignored
    (DAFC): a change sends the whole voice.
  - **FIN 0-7 while CRS is 0-3** (the step with n = 0; the check 8668 brings it to 7 in a received voice, the data
    entry stops at 7, a bare FIN change above 7 is refused): the editor offers 0-7 there, and a CRS change into 0-3
    brings FIN to 7 and sends it after the CRS (the TX81Z itself keeps FIN on a CRS change).
  - **Compare** action: parameter 93 (to reach voice EDIT) and EDIT/COMPARE (43h): the TX81Z plays and answers the
    stored voice ("c" on its screen); pressed again, the edited one.
- **32 internal voices** (format 4, VMEM): kept by the editor, read by request; Edit, Store (whole
  bank, after Mem Protect off), Play: PLAY/PERFORM (a program change acts only in play) and the program change
  the table gives (below).
- **Performance** (PCED, "LM  8976PE", 110 bytes): eight instruments (MAX NOTES, voice I01-I32 or
  A-D presets over two bytes, RECEIVE CH 1-16/omni, LIMIT/L-H, INST DETUNE, NOTE SHIFT, volume, OUT
  ASSIGN, LFO SELECT, MICROTUNE) and MICTUN table, Assign, Effect, micro tune key, name. The
  **MIDI channels** page lists the eight instruments with voice and channel. The initial
  performance is the firmware's SINGLE template; Init offers the five templates.
- **24 performance memories** (PMEM, "LM  8976PM"): the performance page's slot list (PF01-PF24):
  Get 24 performances / Read names, Edit (unpacks a memory), Store (packs into the editor's copy and
  sends all 32 records, after Mem Protect off), Send memories, Play through the program change table.
- **Play through the program change table** (voices and memories): the TX81Z takes program changes only in play
  (single or performance) and maps them through its table. The editor reads the table (once; it becomes the
  Program changes page's data), presses PLAY/PERFORM (from UTILITY or EDIT back to play; between single and
  performance play it toggles, and a program change works in both) and sends a PGM whose entry is the voice or
  memory. When no PGM selects it, PGM 128 is pointed at it (`10 7F 7F hh ll`), PLAY, program change 127, PGM 128
  set back, then PLAY (and PLAY again for a performance: the table change leaves the TX81Z in UTILITY, from where
  PLAY returns to single play). Needs P.Change on (a warning when the System page shows it off).
- **Mem Protect**: the TX81Z turns it on at every power-on (C56B) and then refuses every bulk ("Memory
  Protected"); Store, Send bank and Send memories send Mem Protect off (`10 7B 08 00`) first.
- **Performance rules**: MAX NOTES of an instrument at most 8; while the eight add up to more than 8 the TX81Z sets
  the last instrument that has notes to 0 (for a change and for a whole PCED alike); the editor applies the same rule
  and offers each instrument what the ones before it leave. The PCED sender E383 shifts each instrument's voice byte
  1 left in RAM before adding the voice's bit 7, at every send (also the one the TX81Z makes when it enters
  performance play), so after the first send a bank D voice answers 3, 7 ...: the editor keeps bit 0.
- **Effects numbers**: the receiver DD1C (pages DD4A) takes number 4 for Direction (byte 5) and 5 for Select (byte 4);
  the editor sends them so.
- **System setup** ("LM  8976S0"): the UTILITY and MIDI control pages and the power-on message
  (Message action); changes as `10 7B pp vv`. Init: the firmware's values with Mem Protect off.
- **Program change table** ("LM  8976S1"): PGM 1-128 -> I01-D32 or PF01-PF24; changes `10 7F`.
- **Effects** ("LM  8976S2"): delay, pan and the chords of the twelve keys; changes `10 7C`.
- **Micro tuning** octave ("LM  MCRTE0") and full keyboard ("LM  MCRTE1"): note and fine per key;
  changes `10 7D` / `10 7E`; Init = equal temperament. Head Library: as a tuning (cents per key).
- Branch Library: the memories become 24 performances, the other dumps their objects. The effects and
  the program change table travel exactly between TX81Zs only (no shared form).

## Head Library

Family `yamaha-dx` with `ops: 4`: TX81Z / DX11 / DX21 / DX100 voices load into each other exactly
(the models without additional data drop it, reported). A 6-operator voice is reduced to four
operators (carriers and modulators by role and level, the 4-op algorithm with the same number of
carriers; reported), and a 4-operator voice goes onto a DX7 as OP3-OP6 of the 6-op algorithm with the
same connections. Other families build on algorithm 5 (two FM pairs).

## Panel switches

`F0 43 1n 13 pp vv F7` (receiver DF29; key codes from table DF87 into the key handler S8A08). Each receiver reaches
its screen by pressing these keys itself (DDD7 UTILITY, DE08 voice EDIT, DE65 performance EDIT). Seen in the emulator:

| pp | Key code | What it does (from play) |
|---|---|---|
| 40h | - | vv >= 40h: restarts the TX81Z (jmp 8000h); not offered |
| 41h | 3 pressed / 4 released | STORE: while held "Mem Str I04>" (or "Memory Protected"); in EDIT "EG Copy OP1>OP" |
| 42h | 5 | UTILITY (from performance play: the performance utility "P.UT") |
| 43h | 6 | EDIT/COMPARE: voice EDIT (performance EDIT from performance play); in EDIT: compare |
| 44h | 7 | PLAY/PERFORM: single <-> performance play; from UTILITY or EDIT back to the play mode it came from |
| 45h / 46h | 8 / 9 | the parameter keys down / up; in play: the voice bank (I, D, C, B, A) |
| 47h / 48h | 2 / 1 | -1/NO, +1/YES (in play: the voice or performance, wrapping) |
| 49h / 4Ah | 0Ah / 0Bh pressed, 0Dh / 0Eh released | master volume down / up (RAM 776Dh + / - 2; repeats until released), or the cursor after 4Bh |
| 4Bh | 0Ch | CURSOR: switches 49h / 4Ah to the cursor (RAM 7790h) |

42h-48h and 4Bh act on vv >= 40h only. Offered: Compare (voice page) and the Play of voices and performance
memories; the rest move the TX81Z's own screens, and the master volume is not in any dump (relative steps only).

## Emulator check

`node tools/yamaha/check_editor.mjs tx81z` (plan in `tools/yamaha/check_dx4.mjs`: the shared 4-op part `dx4Family`
and the TX81Z's own part; test `tests/yamaha-dx-emu.test.js`, skipped without the firmware) runs the v1.6 OS
(`re/dx/fw/tx81z/lower.bin`, `upper.bin`) in `tools/yamaha/dx_emu.mjs`: an HD6303X (RAM 40h-FFh on chip; port 6 at 17h,
DDR 16h); the two 32 KB halves at 8000h chosen by port 6 bit 3 (1 = upper, the MIDI code; both halves start alike at
8000h, so the reset runs on into the upper half; every vector stub of the lower half sets the bit first); RAM
6000h-7FFFh (stack 7FFFh; MIDI in ring 7E0Ch-7EE7h, written by the SCI interrupt E014 at 00BAh, read at 00B6h); the
OPZ at 2000h / 2001h (never busy); the LCD (2 x 16) at 4000h / 4001h with its address counter read back (the screens
save and restore the cursor) and the custom characters in CGRAM; the panel keys (port 2 bits 5-7, port 5, port 6
bits 0-2, low when pressed: all up). The battery-backed RAM is first set as the TX81Z's own initialisation leaves it
(lower half 9539: mode 0, operator switches on, master tune 40h; 9998: the 32 voices from the presets (table 876B),
the 24 performance memories, effects, program change table and message; 96C4: the system setup with Exclusive on),
run as subroutines in the lower half; then the OS powers on (about 25 M cycles). Every result is read through the
TX81Z's own answers to the editor's requests and its RAM. RAM used: 6001 + 78 x n the voices, 6A67 the voice edit
buffer (87 VCED bytes, then the ACED at 6ABE), 6DD7 the performance, 6E45 the memories (76 bytes), 7565-756F the
system (756Ch Exclusive, 756Dh Mem Protect, 7566h Basic Rcv.Ch), 7571 the program change table (a byte per PGM),
75F1 the effects, 7740 the message, 776D master volume, 776E-7771 the operator switches, 7772 the mode (0 UTILITY, 1
EDIT, 2 PLAY SINGLE, 4 performance UTILITY, 5 PERFORMANCE EDIT, 6 performance play), 7779 the memory selected.

47 checks, all equal:

- boot; Mem Protect on after power-on (a 32-voice bulk refused);
- the voice: INIT sent whole, every parameter as a live edit (twice), renamed, both range ends, read through the
  answers to "LM  8976AE" and format 3 and the switches in RAM; all 16 operator switch combinations (RAM and the
  EDIT screen), after a whole voice and a voice selected; the bytes it does not keep; FIN at CRS 0-3;
- the 32 internal voices: Store into I05 (Mem Protect off first), Get, all 32 played by the editor from EDIT,
  UTILITY, single and performance play in turn and read back equal to the editor's Edit of the slot; Compare;
- the panel switch codes from play (mode, screen, RAM);
- the performance: the SINGLE template whole, every parameter as a live edit (twice), the five Init templates, the
  MAX NOTES rule, the byte 1 shift; the 24 memories: Get equal to RAM 6E45h, Store into PF12, Edit, Play of PF01 /
  06 / 12 / 24 from four modes (the table set back), Play through a PGM already in the table (two messages), the
  Branch Library's 24 items;
- the system setup (every setting, the message, Init), the program change table, the effects and both micro tuning
  tables: every value as a live edit (twice), Init whole, the answers and RAM equal;
- Exclusive off: no answer, no change; Basic Rcv.Ch 2: SysEx on channel 1 ignored, on channel 2 answered.

Found by the check and fixed in the editor (2026-11-30): the operator switches (now offered) after the voice bulk;
chorus, the pitch EG and OP1's EG shift read only; the sustain / portamento switches sent with the whole voice; FIN
0-7 at CRS 0-3; the MAX NOTES rule; the PCED byte 1 shift; Select / Direction numbers; Mem Protect off before every
bulk store (the bulks were refused after a power-on). Added: Play of voices and performance memories through the
program change table, Compare.

## Open

- The pan Direction's second glyph is a custom LCD character (taken as output II).
- The DX11 shares these objects (`buildTX81Z` options pmems, effects, templates, perfParams, sysParams, at, peg);
  its differences are in `yamaha-dx11.md` (checked in the emulator of its OS).
- Not checked on a TX81Z (checked in the emulator of its v1.6 OS).

## Firmware references from the editor's former page texts

The page texts were rewritten in plain language (2026-11-27); these details they held are kept here.

- Master Tune: shown as -64..+63 (A37E).
- Delay Time: shown as (value + 1) / 100 seconds (A6D4).
- The firmware's initial setup (96C4, 954A; Mem Protect off), not sent until you press Send
- PGM n = voice n (the firmware's cold start, 99AB; UTILITY "Init P.Cng Tbl?"), not sent until you press Send

## Name box

Voice name: 10 characters 20h-7Fh as the HD44780 LCD (A00 ROM) shows them (5Ch the yen sign, 7Eh / 7Fh arrows); each changed character sent as a group 4 parameter change 100h + 77-86 (checked in the emulator). Performance name: 10 characters (A00), group 4 parameter changes 100-109. Power-on message: a box labelled Message, 16 characters (A00), each changed character a 7Bh change of bytes 11-26 (checked in the emulator). (generic/namefield.js; queue row 28, 2026-12-02.)

## Generator (queue row 59)

The Generator page is the generic one (`js/devices/generic/generator.js`, `views/generator.js`); the family's settings are `voiceGenerator` in yamaha-dx-voice.js, switched on by buildDX4 (yamaha-dx4.js).
- Parts: the Voice tab's cards, Algorithm first (Algorithm, LFO, Play mode, Controllers, Voice: no pitch EG), and OP1-OP4 (each operator tab, with its FIX, range, FIN, wave and EG shift); the name is its own part. Genetics keeps ticked parts from the mother; the Patch Maker takes each part from another voice.
- Left alone: the operator on/off switches (edit buffer only, not in a voice dump: every result has all 4 on, as a voice the TX81Z loads), the name characters (the name box is bred on its own); the bytes the TX81Z does not keep (chorus, the pitch EG, OP1's EG shift: read only).
- Algorithm: made first. **Keep operator roles** (a switch above the tools, on by default): an operator's settings come only from a voice in which it is a carrier (or a modulator) as in the result's algorithm. A child takes such an operator from the parent whose algorithm it has; the morpher changes it half way, with the algorithm; the Patch Maker keeps it as the first part's voice (Algorithm) and says which. Off: from any voice. Voices on the same algorithm (or the same carriers) are not affected. Tick Algorithm under "Keep the mother's" to keep the mother's algorithm.
- Sending: Play sends the voice as the editor's Send does (the additional data "LM  8976AE", then format 3; the operator switches after it when one is off). The morpher sends it once, then a change as its parameter change when that is quicker, else the whole voice: each SysEx message waits the TX81Z's pause (60 ms or more), so the whole voice goes once two or three values change (`shorter: 'time'`), and whenever a changed value is one the TX81Z takes no change of in the voice before (`locks`).
- Checked in the emulator of its OS (`node tools/yamaha/check_editor.mjs tx81z`, the generator steps): 11 generated voices (random, mix, mix with roles off, mutate, patch maker, four morph steps, a pad move) sent whole and as the changes from the one before, and every parameter that differs between two random voices changed alone: the edit buffer equal after each.
- Speed (Node, this PC): a brood of 16 about 10 ms.
