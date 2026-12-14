# Roland TR-8S: MIDI, the parameter map and the sample memory (research draft)

Status (2026-12-14): queue row 64, stage 2 running (session 2 done). The **write commands are found and checked**
("Writing" below): samples are imported, edited and deleted over USB. The editor (`js/devices/defs/roland-tr-8s.js`)
has the Kit, Pattern settings, Pattern (steps), Mixer, System, Panel state and Samples pages, every byte of a kit,
a pattern and the system named ("Stage 2, session 2" below); the WebMIDI check on the unit is still to do. The design of the sample
manager is in `intdocs/TR8S_SAMPLES.md`. Work files (the maker's editor copy, the OS, manuals, backups, decompiles)
are in the gitignored `re/roland/tr8s/`; scripts in `tools/roland/tr8s/` (`live.mjs` runs the editor's own sample
code on the unit through `tools/system8/midi_bridge.py`).

Checked on the unit (OS 3.00, USB) unless marked *static* (read from the maker's editor code or script only) or
*to check*.

## Sources

| Source | What it gives |
|---|---|
| Roland's TR editor 2.00 for Windows (`C:\Program Files\Roland\TR Editor\`, copied to `re/roland/tr8s/editor/`, read statically, never run) | `Script\Script.xml`: the parameter memory map (every struct, value name, size, range, default), the value text tables, the per-type parameter names (effects, tone types), the motion and step tables; `ToneDetailsConfigTable.dat`: the preset tone list (number, category, type ACB / FM / PCM); the executable (headless Ghidra, `re/roland/tr8s/ghidra`): the command addresses 50 00 00 xx, the block transfer, the step word bits |
| System program 3.00 (`z:\firmwares\Roland\TR-8S\tr8s_sys_v300.zip`) | `TR8S_UP.bin` = a tar of `_tmp/rpg42_m0c0a_up.bin` (`App1_Main`, built 2023/08/29, load 0x60000000, 0x60-byte clear header, payload encrypted with an 8-byte block cipher in ECB mode: 8 zero bytes always encrypt to `6B 4C 9A 85 2C 73 28 31`, 2146 times; the SYSTEM-8's OS is the same format, 3DES) and `_tmp/rpg42_init_param.bin` (the factory memory: header `INIT`, then Okumura LZSS as the SYSTEM-8 regions, `tools/system8/unpack_fw.py lzss_decode`, 0x33FFD0 bytes: the same layout as the block reads below, with the factory pattern and kit names) |
| Manuals (static.roland.com, `re/roland/tr8s/docs/`) | `TR-8S_Reference_eng05_W.pdf` (OS 3.00: every screen, value texts, sample import / edit / delete / optimize, UTILITY), `TR-8S_eng03_W.pdf` (owner's manual), `TR-8S_PresetToneList_eng04_W.pdf` (OS 3.00 preset tones), `TR-8S_MIDIImpleChart_eng03_W.pdf` (CC map, notes; OS 1.10, no SysEx listed), `TR_Editor_eng04_W.pdf` (the maker's editor 2.0) |
| The unit (identity, RQ1 / DT1, the block commands) | `tools/roland/tr8s/tr8slive.py`, `tr8s_backup.py`, `tr8s_decode.py`, `tr8s_cmd.py`, `tr8s_xfer.py`, `tr8s_samples.py`; backups in `re/roland/tr8s/backup/` |

The OS itself cannot be read (encrypted). Everything below comes from the editor's script and code, the manuals and
the unit.

**The OS encryption** (stage 2): the TR-8S and the SYSTEM-8 updates use **the same key**: their headers name the
same crypto mode and key slot (word 0x54: `01 00 02 B6`, 3-key 3DES, slot B6h of the BMC boot ROM key table at
0x012023B0, per the PLUG-OUT SDK's `app1_crypto.py`), and they share 34 250 distinct ciphertext blocks (8 zero
bytes are `6B 4C 9A 85 2C 73 28 31` in both). With the SYSTEM-8's dumped plaintext as an ECB codebook, 21 % of
the TR-8S OS blocks decrypt (`re/roland/tr8s/work/codebook.py`, `tr8s_os_partial.bin`): mostly shared library code
and scattered strings (e.g. "SAMPLE_EDIT", "IMPORT_SOURCE", "RXDT Not Ready!"), not enough to read the MIDI
handler. The whole OS would decrypt with the 24-byte key of slot B6h: the SYSTEM-8's PLUG-OUT code path
(`tools/system8/os_dump.py`, which dumped that OS) could read the boot ROM table if the running OS can see it
(not tried: it needs the SYSTEM-8 and its PLUG-OUT slot, main's call).

## Ports and identity

The TR-8S shows two USB MIDI ports and has MIDI IN / OUT DIN sockets.

| Port | Carries | Checked |
|---|---|---|
| `TR-8S CTRL` (USB only) | Roland SysEx: RQ1 / DT1 on the parameter map, the block commands (50 00 xx xx); every DT1 reply of the unit comes out here; notes play here too | identity, RQ1, DT1, block reads and writes, a note (stage 2) |
| `TR-8S` (USB) | notes, CC, program change, clock / start / stop (the same messages as the DIN sockets) | identity answered here; a DT1 sent here is taken (a kit name changed); an RQ1 sent here is answered on `TR-8S CTRL`, not here |
| MIDI IN / OUT (DIN) | notes, CC, program change, clock / start / stop (MIDI implementation chart); Soft Thru, USB MIDI Thru | *to check*: SysEx in over DIN (likely taken like the `TR-8S` port); replies would come out on `TR-8S CTRL` only, so reading needs USB |
| USB audio | 12 channels (UTILITY USB Audio: MIX, ASGN, INDIV) | not MIDI |
| STORAGE MODE | hold [SHIFT] while connecting USB: the SD card becomes a USB drive; the unit stops responding (no MIDI) | manual |

So: **reads (RQ1 and the block reads) need USB `TR-8S CTRL`**; edits (DT1) work over USB and probably DIN; notes,
CC, program change and clock over any port. `def.link` (stage 2): `TR-8S CTRL` = `sysex, notes, cc, pc`;
`TR-8S` = `notes, cc, pc` (it takes DT1 too, but nothing can be read there); DIN = `notes, cc, pc` until SysEx over
DIN is checked.

**Identity reply** (both USB ports): `F0 7E 10 06 02 41 45 03 00 00 00 03 00 00 F7`: Roland, family `45 03`, member
`00 00`, version `00 03 00 00` (OS 3.00), device ID `10` (UTILITY MIDI Device ID 17-32 = `10`-`1F`).

**SysEx header**: `F0 41 <dev> 00 00 00 45 <cmd> <addr 4 bytes> <data> <sum> F7`, model ID `00 00 00 45`, RQ1 = 11
(address + size, 4 bytes each), DT1 = 12, Roland checksum. Addresses and sizes are 7-bit (each byte 0-127).

**RX / TX Edit Data** (UTILITY MIDI, system MIDI `3B` / `36`): the manual describes them as the panel operations
received / sent as MIDI messages (CC). The maker's editor switches both on when it connects. DT1 writes are taken
with RX Edit Data OFF (checked). On the user's unit both are OFF, RX / TX Prog Chg OFF.

## Notes, CC, program change

From the MIDI implementation chart (OS 1.10; the Reference manual for later settings):

* **Notes** on Pattern Ch (default 10; the unit: 10): BD 36, SD 38, LT 43, MT 47, HT 50, RS 37, HC 39, CH 42, OH 46,
  CC 49, RC 51; the alternate notes (ALT) BD 35, SD 40, LT 41, MT 45, HT 48, RS 56, HC 54, CH 44, OH 55, CC 61, RC 63;
  TRIGGER OUT off. All 23 configurable (system MIDI Inst Note00-22, 2 nibbles each, 128 = OFF; the unit has the
  chart's values). The chart lists note on as `9n` with velocity 80.
* **CC** (sent and received unless noted): 9 SHUFFLE, 12 EXTERNAL IN LEVEL, 14 AUTO FILL IN [ON] (sent only with
  Local Sw SURFACE, not received), 15 MASTER FX [ON], 16 DELAY LEVEL, 17 DELAY TIME, 18 DELAY FEEDBACK, 19 MASTER FX CTRL, 20 / 23 /
  24 BD TUNE / DECAY / LEVEL, 25 / 28 / 29 SD, 46 / 47 / 48 LT, 49 / 50 / 51 MT, 52 / 53 / 54 HT, 55 / 56 / 57 RS,
  58 / 59 / 60 HC, 61 / 62 / 63 CH, 70 AUTO FILL IN [MANUAL TRIG] (as 14), 71 ACCENT, 80 / 81 / 82 OH, 83 / 84 / 85
  CC, 86 / 87 / 88 RC, 91 REVERB LEVEL, 96 BD CTRL, 97 SD CTRL, 102-110 LT ... RC CTRL.
* **Program change** 0-127: on Pattern Ch selects a pattern, on Kit Ch (default 1) a kit (RX / TX Prog Chg; Bank
  Select RX / TX Bank Sel). Clock, Start, Continue (received), Stop, Active Sensing.

## The parameter map (DT1 / RQ1)

| Address | Block | On the unit |
|---|---|---|
| `00 00 00 00` | system: `00 00 00` General (146 bytes: size `00 01 12`), `01 00 00` Category names (32 x 16 characters: USER01-USER32), `02 00 00` Sound, `03 00 00` MIDI | RQ1 / DT1 |
| `01 00 00 00` | sequencer state (66 bytes): KIT_NUM, PTN_NUM, NEXT_PTN_NUM, VOLUME, EXT_IN, SEQ_TRIG, SEQ_START, SCAT_SW, LAST_STEP, MUTE_BTN, MUTE (11 bits), SOLO, ACCENT, SUB_BTN, SHUFFLE, MOTION_REC, NUDGE, RANDOM_PTN, SUB_STEP_MODE, PTN_SEL, CTRL_KNOB1-11, FILLIN_SEL_BTN, MANUAL_TRIG_BTN, AIRALINK_CNCT, CUR TEMPO (40.0-300.0), CUR TEMPO SRC, SERATO CONNECT / GRADE, CTRL MFX SW, PAD PLAY MODE | RQ1 (the unit: kit 125, pattern 1); the maker's editor selects a kit / pattern by writing KIT_NUM / PTN_NUM / NEXT_PTN_NUM / PTN_SEL |
| `03 00 00 00`, `04 00 00 00` | the script's kit / pattern layouts | no reply to RQ1 (editor-side buffers) |
| `05 00 00 00` | the script's per-type name overlays (see "Share areas") | no reply (editor-side) |
| `10 kk 00 00` | user kit kk (0-127, shown 001-128) | RQ1 / DT1 |
| `2p q0 00 00` | user pattern n (0-127, shown 1-01 ... 8-16): p = 0x20 + n / 8, q = n % 8 | RQ1 / DT1 |
| `3t tt 00 00` | tone header, tone n (0-1023): `30 + n / 128`, `n % 128` | RQ1 / DT1 (name write checked) |
| `4t tt 00 00` | sample record of tone n (the same numbering) | RQ1 |
| `50 00 00 cc` | commands (next section) | |
| `50 00 01 nn` | block data chunks | |

**Data forms** (the script's value types): `int1x7` one byte; `int2x4` / `int4x4` / `int8x4` a number as 2 / 4 / 8
nibbles, high first (8 nibbles = a signed 32-bit number); `stringNx7` ASCII characters. Names are 16 characters: letters, digits, space,
`! " # $ % & ' ( ) * + , - . / : ; < = > ? @ [ \ ] ^ _ { | }` and the backquote; preset and kit names are space
padded, user sample names are NUL padded (the unit's own import).

**RQ1 behaviour**: one request for a whole kit (`10 kk 00 00`, size `00 01 00 00`) is answered with 31 DT1s, one per
block (common 105 bytes, reverb, delay, MFX, EXT IN, LFO, CTRL, OUT, REF, 11 instruments, 11 instrument effects). A
pattern (`size 00 0B 00 00`): the common block (193 bytes: size `00 01 41`) and per variation 20 DT1s of 240 bytes and one of 72
(4872 bytes). Tone headers and sample records answer one tone per request (a larger size still gives one tone).
Speeds over USB: all 128 kits 19 s, all 128 patterns 71 s (6.6 MB of SysEx), 1024 tone headers 135 s and 1024
sample records 135 s with a fixed 0.12 s wait per request (counting the bytes would be faster; the block reads below
are faster still).

**Edits** (DT1) change the unit's working memory: a kit or pattern edited this way is saved by the WRITE commands
(`50 00 00 01` / `02`) or by Auto Save (UTILITY Auto Save ON: saved at power off; the unit: OFF). Checked: kit 128's
name and user sample 625's name written, read back, put back.

### Kit (`10 kk 00 00`)

| Offset | Block |
|---|---|
| `00 00 00` | common: NAME (16), KIT LEVEL, KIT GROUP (M) / (S), INST GROUP (BD ... RC) (each a mask of the slave instruments layered with that master: SHIFT+KIT, INST GROUP), SLIDER COLOR (BD ... RC) |
| `00 01 00` | reverb: TYPE (AMBI, ROOM, HALL1, HALL2, PLATE, MOD, HA-DOU), TIME, LEVEL, PRE DELAY, LOW CUT, HIGH CUT, DENSITY |
| `00 02 00` | delay: TYPE (DLY, PAN, TAPE ECHO, PITCH SHFT), TEMPO SYNC, LEVEL, TIME, FEEDBACK, HIGH CUT, HIGH DAMP / F, LOW DAMP / F, TAP TIME, ECHO MODE / BASS / TREBLE / PAN S M L / TAPE DIST / W/F RATE / DEPTH, DELAY RVB SEND, PITCH COARSE / FINE |
| `00 03 00` | MASTER FX: Type (0-20), Sw; `00 03 26` its share area (Ctrl + PRM00-23) |
| `00 04 00` | EXT IN: SideChainSrc / Type / Dpt, Gain, Pan, ReverbSend, DelaySend |
| `00 05 00` | kit LFO: WAVEFORM (SIN, TRI, SAW, SQR, S&H), RATE, TEMPO SYNC |
| `00 06 00` | CTRL: Select (OFF, Pan, ReverbSend, DelaySend, LFO Depth, InstFX, User), User1-4 x 11 instruments (0-35) |
| `00 07 00` | outputs: INST01-11 OUT, EXT IN OUT (MIX, ASSIGN 1-6, ASSIGN A-C) |
| `00 08 00` | KIT REF 1-11 |
| `00 10 00` ... `00 1A 00` | instrument 1-11 (BD, SD, LT, MT, HT, RS, HC, CH, OH, CC, RC): INST TONE (0-1023, 4 nibbles), TUNE, DECAY, LEVEL, GAIN, PAN, REVERB SEND, DELAY SEND, LFO SWITCH / DEST / DEPTH, CATEGORY LOCK; at `+35` the tone's share area (PARAM00-23) |
| `00 20 00` ... `00 2A 00` | instrument 1-11 effect: Type (0-16), at `+07` its share area (Ctrl + PRM00-23) |

### Pattern (`2p q0 00 00`)

| Offset | Block |
|---|---|
| `00 00 00` | common: NAME, TEMPO (40.0-300.0), KIT REFFERENCE (1-128) and its SW, SCALE (common, per instrument, trigger), SHUFFLE (common, per instrument, trigger, switch mask), VARIATION, LAST STEP (per variation A-H, per instrument, trigger, switch mask), FLAM SPACING, SCATTER TYPE / DEPTH / PATTERN / DEPTH per step, AUTO FILL IN SWITCH / CYCLE / SELECT, FILL 1 / 2 LAST STEP, MOTION SW, ACCENT, MASTER PROBABILITY |
| `01 00 00` ... `0A 00 00` | the 10 variations (A-H, FILL 1, FILL 2): at `+00` ACCENT PTN and ACCENT PTN_WEAK (16 bits, bit 0 = step 1); `+08` 11 instruments and the TRIGGER track, 16 step words each (8 nibbles a step, 128 bytes a track); `+0C 08` motion: 11 instruments and two other lanes (OTH0, OTH1), 16 words each; `+19 08` reserved (0x680 bytes) |

**Step word** (32 bits; from the step control of the maker's editor and all 59 119 steps on the unit):

| Bits | Meaning |
|---|---|
| 0-6 | velocity 1-127 (0 = no step; the pads' default 80, weak beats 50 seen) |
| 8-11 | sub step: 0 none, 1 FLAM, 2 = 1/2, 3 = 1/3, 4 = 1/4 |
| 12-14 | kept as they are by the editor (meaning *to check*) |
| 15 | ALT (the instrument's alternate sound) |
| 16-19 | probability: 0 = `---`, 1-10 = 90 % ... 0 % |
| 20-23 | the sub steps' probability (same values), when a sub step is set |
| 24-31 | not used in the unit's data |

**Motion word** (*partly to check*): three 8-bit values, by the editor's motion table "order": order 0 in bits
16-23, order 1 in 8-15, order 2 in 0-7. Instruments: TUNE (order 0, centre 128), DECAY (1), CTRL (2, centre 128).
OTH0 / OTH1: REVERB LEVEL (0), DELAY LEVEL (1), DELAY TIME (2), DELAY FEEDBACK (0), MFX SW (1), MFX DEPTH (2), which
lane holds which *to check*. Bits 24-31 hold flags (bits 29-31 match "this value is set at this step" in most words;
bits 24-28 also seen): *to check* on the unit by recording motion into a scratch pattern.

### Tones: the instrument sounds (`3t tt 00 00`, `4t tt 00 00`)

Tone numbers 0-1023 (shown 1-1024): 0-172 the ACB and FM tones, 173-180 empty, 181-521 the preset samples
(`ToneDetailsConfigTable.dat`, Preset Tone List 3.00), 522-623 empty, **624-1023 the 400 user sample slots** (the
maker's editor checks `0x270 <= tone < 0x270 + 400`). The unit: 173 user samples in 624-796.

Tone header (`3t tt 00 00`, 53 bytes): NAME (16), Category (0 IMPORT, 1 BD, 2 SD, 3 TOM, 4 RS, 5 HC, 6 CH/OH,
7 CC/RC, 8-12 PERC1-5, 13 FX/HIT, 14 VOICE, 15 SYNTH1, 16 SYNTH2, 17 BASS, 18 SCALED, 19 CHORD, 20 OTHERS, 21-52
USER01-32), Type (1 ACB, 2 PCM = SAMPLE, 3 FM, 4 FM model, 5 ACB model; the unit's user samples hold 2 (624-647) or 0
(648-796, category 1): *to check* what the unit shows for them), LOOP (0 / 1), reserved.

Sample record (`4t tt 00 00`, 126 bytes; zero for presets): Address, Address Right, Size, Start, End, End Max,
Sampling Frequency (8 nibbles each), Channel (1 mono, 2 stereo), Gain (0-36 = -18 ... +18 dB), reserved, TONE_ID00-03
(the unit's 96-bit ID, the same as command 14 answers, then a 32-bit counter that grows with each import).

### Share areas: what PARAM / PRM mean

An instrument's share area (`+35`, PARAM00-23, 2 nibbles each) holds the parameters of its tone's kind, and the
MASTER FX and instrument effect share areas (Ctrl + PRM00-23) those of the effect type. The maker's script names them
in overlays (its `05 00 00 00` block, editor-side), chosen by the tone's Type and Category (instrument) or by the
effect Type:

* **Instrument**: ACB BD (BD ATTACK), ACB SD (SD SNAPPY), ACB TOM (COLOR), PCM = every sample, preset or user (Coarse
  Tune, Rate, Spread, Bit Reduce, Attack, Hold Mode / Time / Step, Flt Type / Cutoff / Reso / Attack / Decay / Env /
  Velo), ACB other (Note, Color, VCO, MIX, HPF, VCF, VCA, MOD ...), FM (Morph, FM Coarse) with FM BD / SD / TOM / CYM
  / HC / PER / RTO / FRE, FM model and ACB model variants (OS 3).
* **MASTER FX** Type 0-20: COMPRESSOR, DRIVE, OVERDRIVE, DISTORTION, FUZZ, CRUSHER, PHASER, FLANGER, TRANSIENT,
  TRANSIENT2, LPF, HPF, LPF/HPF, L BOOST, H BOOST, L/H BOOST, ISOLATOR, SBF, NOISE, FATTENER, VINYL SIM (the last two
  OS 3.00: their PRM names from the Reference manual, *to map*).
* **Instrument FX** Type 0-16: COMPRESSOR, DRIVE, CRUSHER, COMP+DRV, TRANSIENT, LPF, HPF, LPF/HPF, L BOOST, H BOOST,
  L/H BOOST, ISOLATOR, THRU, SATURATOR, FREQ SHIFT, RING MOD, SPREAD.

The tables at the end give every offset.

## Commands (`50 00 00 cc`) and block transfers

The maker's editor builds these addresses (its code, headless Ghidra). A command is a DT1 to `50 00 00 cc` whose data
are 7-bit numbers, 4 bytes each, high first (`tr8s_xfer.py`). The unit answers with a DT1 to the same address
holding one status byte (00 = OK), then the data as DT1s to `50 00 01 nn` carrying `1 << nn` bytes each (nn 00-0A:
1 ... 1024 bytes), the largest first (752 bytes = 512 + 128 + 64 + 32 + 16), packed 7-in-8: a byte of high bits
(bit i = bit 7 of byte i) then 7 bytes. Windows hands a long SysEx over in pieces: join them up to F7.

| cc | Data | What | Status |
|---|---|---|---|
| 01 | 2 bytes: pattern 0-127 (7F 7F = the current one?) | WRITE: save the pattern; no answer | checked: the pattern is saved with the current kit as its KIT REFFERENCE (byte 18 of the 41 block) |
| 02 | 2 bytes: kit 0-127 (7F 7F?) | WRITE: save the kit; no answer; the kit becomes the current kit (KIT_NUM) | checked: a renamed kit 128 kept over a power cycle |
| 03 | 2 bytes: tone 624-1023 (7F 7F?) | save a user sample's header and record (what 60 / 70 or DT1 changed); no answer | checked: a sample written with 60 / 70 and saved with 03 kept over a power cycle, one without 03 was gone |
| 10, 11, 12, 13 | | system program update session (enter, end, file name, ...) | *static*; never send |
| 14 | `00` | the unit's ID: reply on `50 00 00 14` with 24 nibbles (96 bits) | checked |
| 15 | `00` | a 1-byte status (00 = ready), asked before the editor changes system settings | *static* |
| 20-24 | | built, never sent | unknown, not tried |
| 30 | `00`, then 752 bytes | write the system block (the 31 layout) | checked (the unit's own block written back) |
| 40 | pattern, count, then 24 504 bytes each | write patterns (the 41 layout; working memory, WRITE 01 saves) | checked (pattern 128 written back; pattern 1 restored) |
| 50 | kit, count, then 1312 bytes each | write kits (the 51 layout; working memory, WRITE 02 saves) | checked (kit 128 written back from a backup) |
| 60 | tone, count, then 36 bytes each | write tone headers (working copy; 03 saves) | checked (a name changed and put back; new samples) |
| 70 | tone, count, then 64 bytes each | write sample records (working copy; 03 saves) | checked |
| 72 | address, size (whole 128 KiB blocks, block aligned), then the audio | write the sample memory (flash: erased and written at once, kept without a save) | checked: any other size answers status 01; a block written twice reads back the second data |
| 31 | `00` | read the system block: 752 bytes (0x2F0) | checked |
| 41 | pattern, count | read patterns: 24 504 bytes (0x5FB8) each | *static* (the backup) |
| 51 | kit, count | read kits: 1312 bytes (0x520) each | checked |
| 61 | tone, count | read tone headers: 36 bytes (0x24) each | checked |
| 71 | tone, count | read sample records: 64 bytes (0x40) each | checked |
| 73 | address, size | read the sample memory | checked: all 173 user samples (35.7 MiB) read in 6 min |
| 74, 75 | size, then chunks | send the system program files (`_m0c0a_up.bin`, `_init_param.bin`) | *static*; never send |

The binary blocks are the unit's own structures (little-endian numbers, e.g. the sample record: seven 32-bit
numbers, channel, gain, 2 reserved, the 16-byte ID). Uploads (74 / 75) go the other way: the command, then the
chunks to `50 00 01 nn`, the unit answering each on `50 00 01 10` with a byte 0-100 (100 = done, more = error).

### Writing (checked on the unit, 2026-12-14)

The x0 commands are the writes: the command (DT1 to `50 00 00 cc` with its numbers), the unit's status on the same
address (00 = OK, 01 = refused), then the host sends the data to `50 00 01 nn` (2^nn bytes, 7-in-8 packed as the
reads, at most 1024 bytes a chunk, the largest power of two that fits) and the unit answers **every chunk** on
`50 00 01 10` with its progress 0-100 (100 = all received). The maker's editor sends its system update the same way
(74 / 75, read from its code: it waits 50 ms after each answer; the unit does not need the pause). Speeds over USB:
the sample memory 128 KiB in 1.35 s (about 95 KB/s); a kit, a header or a record in a few ms.

**A new user sample over USB** (checked: it plays at once on an instrument and, saved, survives a power cycle):

1. 72: the audio into free memory, whole 128 KiB blocks from a block boundary (16-bit little-endian, the left
   channel's samples then the right's, padded with zeros). Free = not covered by any user sample's record (the
   memory map from the 400 records; the area after the last sample reads FF, erased flash; a hole left by a delete
   still holds the old audio).
2. 70: the record in a free user slot (size 0): address, address right (= address for mono, address + size for
   stereo), size (bytes of one channel), start 0, end and end max = frames - 1, the rate (any: 44 100, 48 000 and
   96 000 checked), channels 1 / 2, gain 18 (0 dB), the unit's 96-bit ID (command 14's 24 nibbles as three 32-bit
   words, stored little-endian) and an import number (the largest + 1).
3. 60: the header: name (16, NUL padded), category, type 2, loop.
4. 03 with the tone: saves the header and record (without it they are gone at power off; the audio stays).

**Delete**: the record and header cleared (60 / 70 with zeros) and 03; the audio stays until its blocks are written
again, as after the unit's own delete. **Edit** (name, category, loop, gain, start / end): 60 / 70 with the changed
bytes and 03.

**Kits**: the 51 / 50 block (1312 bytes) starts with the name; each instrument's INST TONE is a 16-bit number at 388
+ 52 x instrument (BD ... RC; kit 125: BD 194, LT 486, RC 435, the same as RQ1 `10 7C 1i 00`). An instrument changed
by DT1 (`10 kk 1i 00`, 4 nibbles) takes the new tone at once and the unit sends the instrument's share area back
(reset for the new tone kind); WRITE kit (02) saves it and selects the kit.

**The maker's backup** (made before a system update, file `tr8s_bak.bin`): system, 128 patterns, 128 kits, 1024 tone
headers, 1024 sample records (0x33FEF0 bytes, the same as the factory image in the OS), then the user sample memory
0x3300000 bytes from 0xD00000 with the gaps zero-filled.

## The sample memory

* **User area** 0x00D00000-0x03FFFFFF: 51 MiB (53 477 376 bytes): about 606 s of mono 44.1 kHz audio in all.
* A sample is **16-bit little-endian at its own rate** (the unit keeps 44.1 kHz and 96 kHz files as they were; the
  import takes 8 / 16 / 24 / 32-bit and 32-bit float WAV up to 96 kHz and AIFF 44.1 / 48 / 96 kHz, mono or stereo:
  Reference p. 41). Stereo: the left channel's samples, then the right's (Address Right = Address + Size). Size is
  the bytes of one channel; End Max = frames - 1; Start / End in frames (the panel moves them in steps of 10).
* Samples are **allocated in 128 KiB blocks** from the start of the area (each next sample starts at the previous
  one's size rounded up to 0x20000): every sample takes at least 128 KiB, so a 0.1 s hit costs as much as 1.49 s of
  mono 44.1 kHz audio. A deleted sample leaves a hole (the unit: one hole of 3.5 MiB) that OPTIMIZE (UTILITY SAMPLE,
  "several tens of minutes") closes.
* At most 400 samples and about 180 s per file at 44.1 kHz mono (Reference p. 41).
* The unit (2026-12-14): 173 samples, 149 stereo 96 kHz and 24 mono 44.1 kHz, 103 s, 35.75 MiB of audio taking
  **47.4 MiB** (11.6 MiB lost to the 128 KiB rounding; 70 samples fit in one block), one 3.5 MiB hole, the area used
  up to 0x3FE0000: **128 KiB free at the end**, so the unit is practically full. The same samples at 48 kHz mono
  would take 22.5 MiB. None of them is used by any of the 128 kits.

Sample management on the unit (Reference pp. 41-44): **import** only from the SD card (`ROLAND\TR-8S\SAMPLE\`, a FILE
or a whole FOLDER: at most 256 files a folder, 256 folders, one level; the name comes from the file name);
**SAMPLE Edit** (Start, End, Gain, Category, Name; "save the sample?" on exit; shared by every kit using it);
**Delete** (several at once); **Category Name** (USER01-32, 16 characters: system `00 01 00 00`); **Optimize**.
BACKUP / RESTORE to the SD card include the samples; FACTORY RESET ALL erases them.

## Stage 1 work on the unit (2026-12-14)

* Backed up first: system, sequencer state, 128 kits, 128 patterns, 1024 tone headers, 1024 sample records
  (`re/roland/tr8s/backup/2026-12-14/`, `2026-12-14p/`), then every user sample as WAV plus its raw records
  (`re/roland/tr8s/backup/samples/`).
* Written and put back (working memory only; Auto Save is OFF and no WRITE was sent): kit 128's name ("TEST",
  then "----", once over each USB port), user sample 625's name ("Cx", then "Cb").
* Not sent: any WRITE (01-03), any x0 command, anything of the update session.

## Stage 2 work on the unit (2026-12-14)

The user allowed any change on the unit. Backed up first (`re/roland/tr8s/backup/2026-12-14s2/`: system, 128
patterns, 128 kits, 1024 headers and records as the block reads send them, in 30 s with `tr8s_blk.py backup`; the
173 user samples unchanged since the stage-1 WAV export, checked record by record). Every step is logged in
`re/roland/tr8s/work/wtest.log`. Done: the writes above tried with the unit's own data (system, pattern 128, kit
128, a header and a record written back unchanged); test samples written into the free block at the end and into
the hole; a power cycle by the user (what 03 / 02 keep); imports with the editor's code (`live.mjs`), played on
kit 125's BD through the unit's USB audio and put back; kit 128 renamed, assigned and put back from the backup;
pattern 1 written once by mistake with WRITE (its kit reference became 128 because WRITE kit had made kit 128
current) and put back from the backup (byte for byte); the current kit set back to 125. A second power cycle:
a sample deleted by the editor (records cleared + 03) stayed deleted; three test samples sent by the editor showed
on the unit's UTILITY / SAMPLE screen like the others (the user), then were deleted. Also checked: notes sent on
TR-8S CTRL play; an unsaved kit edit (DT1) survives switching the current kit away and back. **End state**: headers,
records, kits, patterns and system equal to the backup byte for byte; only free memory holds test audio no
record points at. No user sample was changed or deleted.

## Stage 2, session 2 (2026-12-14): the whole map

**The binary blocks are the unit's C structures.** The block commands 31 / 41 / 51 (and the writes 30 / 40 / 50) carry
the same parameters as RQ1 / DT1, laid out as the firmware's structs: the struct instances in address order, each
field at its natural size and alignment (int1x7 and int2x4 one byte, int4x4 two bytes, int8x4 four, little-endian;
text as bytes), each struct padded to a multiple of 4. That gives exactly 752 (system), 1312 (kit) and 24 504
(pattern) bytes; on the unit's backups every kit, pattern and the system read by block equals its RQ1 reply
(`tools/roland/tr8s/check_bin.mjs`). One difference: a value outside its range in memory (kits made before OS 3 hold
0 in PITCH COARSE / FINE, patterns 0 in MASTER PROBABILITY) is answered by RQ1 as a default (224 / 101 / 101; 224 is
not the script's 226). The map with both layouts is generated from the script (`tools/roland/tr8s/gen_map.py` ->
`js/devices/defs/roland-tr-8s-map.js`).

**Share areas.** An instrument's PARAM00-23 hold its tone kind's parameters in the order of the script's overlay
structs (`instPcm` ...; checked on the unit's kits and resets); which kind: the tone's Type and Category as the
script's CTRL table says (ACB BD / SD / TOM; SAMPLE; FM; FM MODEL Kick / Snare / Tom / Clap / Cymbal / Perc; ACB MODEL
BASS / CH-OH / CC-RC), plus FM tones of the CHORD category, which the table leaves out but the unit treats as FX/HIT ...
OTHERS (Morph and FM Coarse: the unit resets FM Synth Chord's FM Coarse to 24). The MASTER FX share (Ctrl + PRM00-23)
and the INST FX share follow the effect type the same way (FATTENER: Depth, Level; VINYL SIM: Compressor, Noise, Wow
Flut, Level: from the Reference manual, the 2.00 script has no overlay for them). The bytes a kind does not use keep
what was there; the editor lists them per instrument as "unused".

**Checked on the unit** (log `re/roland/tr8s/work/wtest.log`, backup `re/roland/tr8s/backup/2026-12-14s3/`): a new
tone by DT1 resets the new kind's parameters and sends them back (`10 kk 1i 35`) **only on the current kit**; on any
other kit nothing changes, so the editor sends the kind's defaults with the tone (as the unit's panel would). 808
Chromatic Bs resets Attack 128 and ACB Coarse 0 (the maker's table shows ACB Coarse -24 ... +24 around 24: to look at
on the unit); CR78 Hi-Hat Metallic 0; CR78 Guiro 1/2 has no tone parameters. Changing a MASTER FX or INST FX type by DT1
resets nothing. SEQ_START (state `01 00 00 08`) 1 / 0 starts and stops the sequencer. LFO DEST and CTRL User store
the ids of the script's instLfo / instCtrl lists (the unit's kits: 11-25 on sample tones, 36 on FM), not positions.
Every change was put back (kits 125 and 128 written back from what was read, compared equal); nothing was saved.

**The edit buffer** (found in the WebMIDI check): the current kit and the current pattern live in an edit buffer.
DT1 edits and the panel change the buffer; RQ1 reads it; the block reads and writes (51 / 50, 41 / 40) reach only the
kit's or pattern's memory; selecting another kit (KIT_NUM) or pattern (PTN_NUM) puts the buffer back into memory and
loads the new one. So the editor reads the current kit / pattern by RQ1 and everything else by block, and a tool that
restores the current kit writes its block while another kit is current, then selects it. WRITE kit (02) also selects
the kit, and with KitSel PTN the current pattern then takes that kit as its kit (in its working memory). Selecting a
pattern by PTN_NUM loads it and its kit (checked).

**WebMIDI check on the unit** (2026-12-14, scratch Chrome, TR-8S CTRL): Samples: Read (173 samples), Play here
(audio read, waveform), Play on the TR-8S (kit 128's RC borrowed: put back by DT1 while kit 128 is current, since the
edit buffer would otherwise go back into kit 128), import of two WAVs by drop onto kit 128 by category (0798 BD, 0799
CH), edit and save (name, gain +3 dB, read back), delete (back to 173), category name USER32 changed and put back; Kit
page: all kits read with names, kit 128 BD Level changed in the table and read back; Pattern page: 8-16 variation A
read and sent back. Then everything was put back (kits 125 and 128, patterns 1 and 128 from backup s3, raw blocks,
`re/roland/tr8s/work/s2/restore*.mjs`) and a full read (`backup/2026-12-14s3-end`) is equal to s3 byte for byte, the
current kit 125 and pattern 1 as before. Sending a pattern writes an out-of-range byte as the value RQ1 shows for it
(pattern 128's MASTER PROBABILITY 0 became 101: the same meaning).

**The editor** (`roland-tr-8s.js` and `-mem`, `-params`, `-pattern`, `-sim`, `-translate`): Kit (the instruments as
the shared Drum kit table, the kit's settings, the effects, each instrument's tone and INST FX; Send kit, Write kit,
Select on the TR-8S), Pattern settings (Write pattern selects the pattern's own kit first: WRITE stores the current
kit as the pattern's kit), the Pattern page (variations as banks; velocity, sub step, probability, sub probability,
ALT; accent and motion lanes; 1-16 steps), Mixer, Play / Stop, System, Panel state, complete dump (system, 128 kits,
128 patterns by RQ1; a WRITE after each kit and pattern, so sending the dump back saves them), Head Library items and
translators (a kit as rhythm notes; patterns and the panel state between TR-8S units only).

## Open points

* SysEx over DIN, and which port the unit takes RQ1 on there.
* The unit's Optimize and SD import after USB imports (expected to see them: it reads the same records).
* Commands 20-24: unknown (never sent by the maker's editor; not tried).
* Step bits 12-14 (0 in all 59 119 of the unit's steps), the motion word's flag bits, the OTH0 / OTH1 lanes.
* System settings the OS 3.00 screens do not show: Auto Off, SEQ Mode, SCAT TRIG, HH Link, Trig Adjust, SliderLED,
  and which of USB Mode / USB Audio is the GENERAL screen's "USB Audio" (ASGN, INDIV) (all 0 on the unit; shown as
  typed values).
* 808 Chromatic Bs: ACB Coarse after a tone change (0) on the unit's screen; whether the unit's panel loads an effect
  type's defaults when the type changes.
* Whether category names and system settings sent by DT1 survive a power cycle without a WRITE.
* User samples with Type 0 / Category 1 (slots 648-796): what the unit shows.

## Appendix: every struct (from the script; offsets within the struct, Roland 7-bit)

Generated by `python -I tools/roland/tr8s/doc_tables.py re/roland/tr8s/editor/Script/Script.xml OUT.md`. "Shown" is
the value text table a panel control uses (all tables: `re/roland/tr8s/work/map.json`).

### sysGeneral

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | LCD Contrast | 1 byte | 0,9 | 4 |  |
| 00 00 01 | LED Bright | 1 byte | 0,9 | 7 |  |
| 00 00 02 | LED Off Bright | 1 byte | 0,9 | 2 |  |
| 00 00 03 | SliderLED | 1 byte | 0,1 | 0 |  |
| 00 00 04 | SliderColorSource | 1 byte | 0,1 | 0 |  |
| 00 00 05 | Auto Off | 1 byte | 0,2 | 0 |  |
| 00 00 06 | Knob Mode | 1 byte | 0,1 | 0 |  |
| 00 00 07 | WeakBeat | 1 byte | 0,1 | 0 |  |
| 00 00 08 | LED Demo | 1 byte | 0,10 | 5 |  |
| 00 00 09 | Auto Save | 1 byte | 0,1 | 0 |  |
| 00 00 0A | TempoSrc | 1 byte | 0,1 | 0 |  |
| 00 00 0B | TempoSync | 1 byte | 0,3 | 0 |  |
| 00 00 0C | Tempo | 4 nibbles | 400,3000 | 1250 |  |
| 00 00 10 | Sync Out | 1 byte | 0,1 | 1 |  |
| 00 00 11 | Shuffle | 1 byte | 0,1 | 0 |  |
| 00 00 12 | SEQ Mode | 1 byte | 0,1 | 0 |  |
| 00 00 13 | ManualMode | 1 byte | 0,2 | 1 |  |
| 00 00 14 | KitSelect | 1 byte | 0,1 | 1 |  |
| 00 00 15 | M.Trig | 1 byte | 0,1 | 1 |  |
| 00 00 16 | USB Mode | 1 byte | 0,1 | 0 |  |
| 00 00 17 | USB Audio | 1 byte | 0,1 | 0 |  |
| 00 00 18 | SCAT TRIG | 1 byte | 0,2 | 0 |  |
| 00 00 19 | HH Link | 1 byte | 0,1 | 0 |  |
| 00 00 1A | Start Ptn | 2 nibbles | 0,128 | 1 |  |
| 00 00 1C | Start Kit | 2 nibbles | 0,128 | 1 |  |
| 00 00 1E | Last Ptn | 1 byte | 0,127 | 0 |  |
| 00 00 1F | Last Kit | 1 byte | 0,127 | 0 |  |
| 00 00 20 | Ptn Lock | 1 byte | 0,1 | 0 |  |
| 00 00 21 | Slider Color BD | 1 byte | 0,11 | 0 |  |
| 00 00 22 | Slider Color SD | 1 byte | 0,11 | 1 |  |
| 00 00 23 | Slider Color LT | 1 byte | 0,11 | 2 |  |
| 00 00 24 | Slider Color MT | 1 byte | 0,11 | 3 |  |
| 00 00 25 | Slider Color HT | 1 byte | 0,11 | 4 |  |
| 00 00 26 | Slider Color RS | 1 byte | 0,11 | 5 |  |
| 00 00 27 | Slider Color HC | 1 byte | 0,11 | 6 |  |
| 00 00 28 | Slider Color CH | 1 byte | 0,11 | 7 |  |
| 00 00 29 | Slider Color OH | 1 byte | 0,11 | 8 |  |
| 00 00 2A | Slider Color CC | 1 byte | 0,11 | 9 |  |
| 00 00 2B | Slider Color RC | 1 byte | 0,11 | 10 |  |
| 00 00 2C | Inst Pad | 1 byte | 0,3 | 1 |  |
| 00 00 2D | Trig Adjust | 1 byte | 0,12 | 0 |  |
| 00 00 2E | RESERVE100 .. RESERVE101 | 2 nibbles | 0,255 | 0 |  |
| 00 00 32 | RESERVE200 .. RESERVE211 | 8 nibbles | -2147483648,2147483647 | 0 |  |

End: 00 01 12

### sysCategory

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | CATEG_NAME00A | 16 chars |  | ---------------- |  |
| 00 00 10 | CATEG_NAME01A | 16 chars |  | ---------------- |  |
| 00 00 20 | CATEG_NAME02A | 16 chars |  | ---------------- |  |
| 00 00 30 | CATEG_NAME03A | 16 chars |  | ---------------- |  |
| 00 00 40 | CATEG_NAME04A | 16 chars |  | ---------------- |  |
| 00 00 50 | CATEG_NAME05A | 16 chars |  | ---------------- |  |
| 00 00 60 | CATEG_NAME06A | 16 chars |  | ---------------- |  |
| 00 00 70 | CATEG_NAME07A | 16 chars |  | ---------------- |  |
| 00 01 00 | CATEG_NAME08A | 16 chars |  | ---------------- |  |
| 00 01 10 | CATEG_NAME09A | 16 chars |  | ---------------- |  |
| 00 01 20 | CATEG_NAME10A | 16 chars |  | ---------------- |  |
| 00 01 30 | CATEG_NAME11A | 16 chars |  | ---------------- |  |
| 00 01 40 | CATEG_NAME12A | 16 chars |  | ---------------- |  |
| 00 01 50 | CATEG_NAME13A | 16 chars |  | ---------------- |  |
| 00 01 60 | CATEG_NAME14A | 16 chars |  | ---------------- |  |
| 00 01 70 | CATEG_NAME15A | 16 chars |  | ---------------- |  |
| 00 02 00 | CATEG_NAME16A | 16 chars |  | ---------------- |  |
| 00 02 10 | CATEG_NAME17A | 16 chars |  | ---------------- |  |
| 00 02 20 | CATEG_NAME18A | 16 chars |  | ---------------- |  |
| 00 02 30 | CATEG_NAME19A | 16 chars |  | ---------------- |  |
| 00 02 40 | CATEG_NAME20A | 16 chars |  | ---------------- |  |
| 00 02 50 | CATEG_NAME21A | 16 chars |  | ---------------- |  |
| 00 02 60 | CATEG_NAME22A | 16 chars |  | ---------------- |  |
| 00 02 70 | CATEG_NAME23A | 16 chars |  | ---------------- |  |
| 00 03 00 | CATEG_NAME24A | 16 chars |  | ---------------- |  |
| 00 03 10 | CATEG_NAME25A | 16 chars |  | ---------------- |  |
| 00 03 20 | CATEG_NAME26A | 16 chars |  | ---------------- |  |
| 00 03 30 | CATEG_NAME27A | 16 chars |  | ---------------- |  |
| 00 03 40 | CATEG_NAME28A | 16 chars |  | ---------------- |  |
| 00 03 50 | CATEG_NAME29A | 16 chars |  | ---------------- |  |
| 00 03 60 | CATEG_NAME30A | 16 chars |  | ---------------- |  |
| 00 03 70 | CATEG_NAME31A | 16 chars |  | ---------------- |  |

End: 00 04 00

### sysSound

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Local Sw | 1 byte | 0,2 | 1 |  |
| 00 00 01 | Mix Out | 1 byte | 0,1 | 1 |  |
| 00 00 02 | Assign 1 | 1 byte | 0,2 | 1 |  |
| 00 00 03 | Assign 2 | 1 byte | 0,2 | 1 |  |
| 00 00 04 | Assign 3 | 1 byte | 0,2 | 1 |  |
| 00 00 05 | Assign 4 | 1 byte | 0,2 | 1 |  |
| 00 00 06 | Assign 5 | 1 byte | 0,2 | 1 |  |
| 00 00 07 | Assign 6 | 1 byte | 0,2 | 1 |  |
| 00 00 08 | ExtInMode | 1 byte | 0,1 | 0 |  |
| 00 00 09 | RESERVE000 .. RESERVE002 | 2 nibbles | 0,255 | 0 |  |
| 00 00 0F | RESERVE100 .. RESERVE115 | 8 nibbles | -2147483648,2147483647 | 0 |  |

End: 00 01 0F

### sysMidi

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Device ID | 1 byte | 0,15 | 0 |  |
| 00 00 01 | Omni Mode | 1 byte | 0,1 | 0 |  |
| 00 00 02 | Pattern Ch | 1 byte | 0,15 | 9 |  |
| 00 00 03 | Kit Ch | 1 byte | 0,15 | 0 |  |
| 00 00 04 | Inst Note00 | 2 nibbles | 0,128 | 128 |  |
| 00 00 06 | Inst Note01 | 2 nibbles | 0,128 | 128 |  |
| 00 00 08 | Inst Note02 | 2 nibbles | 0,128 | 128 |  |
| 00 00 0A | Inst Note03 | 2 nibbles | 0,128 | 128 |  |
| 00 00 0C | Inst Note04 | 2 nibbles | 0,128 | 128 |  |
| 00 00 0E | Inst Note05 | 2 nibbles | 0,128 | 128 |  |
| 00 00 10 | Inst Note06 | 2 nibbles | 0,128 | 128 |  |
| 00 00 12 | Inst Note07 | 2 nibbles | 0,128 | 128 |  |
| 00 00 14 | Inst Note08 | 2 nibbles | 0,128 | 128 |  |
| 00 00 16 | Inst Note09 | 2 nibbles | 0,128 | 128 |  |
| 00 00 18 | Inst Note10 | 2 nibbles | 0,128 | 128 |  |
| 00 00 1A | Inst Note11 | 2 nibbles | 0,128 | 128 |  |
| 00 00 1C | Inst Note12 | 2 nibbles | 0,128 | 128 |  |
| 00 00 1E | Inst Note13 | 2 nibbles | 0,128 | 128 |  |
| 00 00 20 | Inst Note14 | 2 nibbles | 0,128 | 128 |  |
| 00 00 22 | Inst Note15 | 2 nibbles | 0,128 | 128 |  |
| 00 00 24 | Inst Note16 | 2 nibbles | 0,128 | 128 |  |
| 00 00 26 | Inst Note17 | 2 nibbles | 0,128 | 128 |  |
| 00 00 28 | Inst Note18 | 2 nibbles | 0,128 | 128 |  |
| 00 00 2A | Inst Note19 | 2 nibbles | 0,128 | 128 |  |
| 00 00 2C | Inst Note20 | 2 nibbles | 0,128 | 128 |  |
| 00 00 2E | Inst Note21 | 2 nibbles | 0,128 | 128 |  |
| 00 00 30 | Inst Note22 | 2 nibbles | 0,128 | 128 |  |
| 00 00 32 | USB MIDI Thru | 1 byte | 0,1 | 1 |  |
| 00 00 33 | Soft Thru | 1 byte | 0,1 | 1 |  |
| 00 00 34 | TX Prog Chg | 1 byte | 0,1 | 0 |  |
| 00 00 35 | TX Bank Sel | 1 byte | 0,1 | 0 |  |
| 00 00 36 | TX Edit Data | 1 byte | 0,1 | 0 |  |
| 00 00 37 | TX Nudge | 1 byte | 0,1 | 0 |  |
| 00 00 38 | TX Shuffle | 1 byte | 0,1 | 0 |  |
| 00 00 39 | RX Prog Chg | 1 byte | 0,1 | 0 |  |
| 00 00 3A | RX Bank Sel | 1 byte | 0,1 | 0 |  |
| 00 00 3B | RX Edit Data | 1 byte | 0,1 | 0 |  |
| 00 00 3C | RX FA FC | 1 byte | 0,1 | 1 |  |
| 00 00 3D | RESERVE0 | 4 nibbles | 0,65535 | 0 |  |
| 00 00 41 | RESERVE100 .. RESERVE107 | 8 nibbles | -2147483648,2147483647 | 0 |  |

End: 00 01 01

### stpGeneral

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | KIT_NUM | 1 byte | 0,127 | 0 |  |
| 00 00 01 | PTN_NUM | 1 byte | 0,127 | 0 |  |
| 00 00 02 | NEXT_PTN_NUM | 1 byte | 0,127 | 0 |  |
| 00 00 03 | VOLUME | 2 nibbles | 0,255 | 0 |  |
| 00 00 05 | EXT_IN | 2 nibbles | 0,255 | 0 |  |
| 00 00 07 | SEQ_TRIG | 1 byte | 0,15 | 0 |  |
| 00 00 08 | SEQ_START | 1 byte | 0,1 | 0 |  |
| 00 00 09 | SCAT_SW | 1 byte | 0,1 | 0 |  |
| 00 00 0A | LAST_STEP | 1 byte | 0,15 | 0 |  |
| 00 00 0B | MUTE_BTN | 1 byte | 0,1 | 0 |  |
| 00 00 0C | MUTE | 4 nibbles | 0,65535 | 0 |  |
| 00 00 10 | SOLO | 1 byte | 0,11 | 0 |  |
| 00 00 11 | ACCENT | 2 nibbles | 0,255 | 0 |  |
| 00 00 13 | SUB_BTN | 1 byte | 0,2 | 0 |  |
| 00 00 14 | SHUFFLE | 2 nibbles | 0,255 | 0 |  |
| 00 00 16 | MOTION_REC | 1 byte | 0,1 | 0 |  |
| 00 00 17 | NUDGE | 1 byte | 0,48 | 0 |  |
| 00 00 18 | RANDOM_PTN | 1 byte | 0,2 | 0 |  |
| 00 00 19 | SUB_STEP_MODE | 2 nibbles | 0,255 | 0 |  |
| 00 00 1B | PTN_SEL | 4 nibbles | 0,65535 | 0 |  |
| 00 00 1F | CTRL_KNOB1 | 2 nibbles | 0,255 | 0 |  |
| 00 00 21 | CTRL_KNOB2 | 2 nibbles | 0,255 | 0 |  |
| 00 00 23 | CTRL_KNOB3 | 2 nibbles | 0,255 | 0 |  |
| 00 00 25 | CTRL_KNOB4 | 2 nibbles | 0,255 | 0 |  |
| 00 00 27 | CTRL_KNOB5 | 2 nibbles | 0,255 | 0 |  |
| 00 00 29 | CTRL_KNOB6 | 2 nibbles | 0,255 | 0 |  |
| 00 00 2B | CTRL_KNOB7 | 2 nibbles | 0,255 | 0 |  |
| 00 00 2D | CTRL_KNOB8 | 2 nibbles | 0,255 | 0 |  |
| 00 00 2F | CTRL_KNOB9 | 2 nibbles | 0,255 | 0 |  |
| 00 00 31 | CTRL_KNOB10 | 2 nibbles | 0,255 | 0 |  |
| 00 00 33 | CTRL_KNOB11 | 2 nibbles | 0,255 | 0 |  |
| 00 00 35 | FILLIN_SEL_BTN | 1 byte | 0,1 | 0 |  |
| 00 00 36 | MANUAL_TRIG_BTN | 1 byte | 0,1 | 0 |  |
| 00 00 37 | AIRALINK_CNCT | 2 nibbles | 0,255 | 0 |  |
| 00 00 39 | CUR TEMPO | 4 nibbles | 400,3000 | 400 |  |
| 00 00 3D | CUR TEMPO SRC | 1 byte | 0,3 | 0 |  |
| 00 00 3E | SERATO CONNECT | 1 byte | 0,1 | 0 |  |
| 00 00 3F | SERATO GRADE | 1 byte | 0,1 | 0 |  |
| 00 00 40 | CTRL MFX SW | 1 byte | 0,1 | 0 |  |
| 00 00 41 | PAD PLAY MODE | 1 byte | 0,1 | 0 |  |

End: 00 00 42

### kitCmn

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | NAMEA | 16 chars |  | ---------------- |  |
| 00 00 10 | KIT LEVEL | 1 byte | 0,127 | 107 | gain127: -INF, -53.0dB ... +10.0dB (128) |
| 00 00 11 | KIT GROUP(M) | 1 byte | 0,11 | 0 |  |
| 00 00 12 | KIT GROUP(S) | 4 nibbles | 0,65535 | 0 |  |
| 00 00 16 | INST GROUP(BD) | 4 nibbles | 0,65535 | 0 |  |
| 00 00 1A | INST GROUP(SD) | 4 nibbles | 0,65535 | 0 |  |
| 00 00 1E | INST GROUP(LT) | 4 nibbles | 0,65535 | 0 |  |
| 00 00 22 | INST GROUP(MT) | 4 nibbles | 0,65535 | 0 |  |
| 00 00 26 | INST GROUP(HT) | 4 nibbles | 0,65535 | 0 |  |
| 00 00 2A | INST GROUP(RS) | 4 nibbles | 0,65535 | 0 |  |
| 00 00 2E | INST GROUP(HC) | 4 nibbles | 0,65535 | 0 |  |
| 00 00 32 | INST GROUP(CH) | 4 nibbles | 0,65535 | 0 |  |
| 00 00 36 | INST GROUP(OH) | 4 nibbles | 0,65535 | 0 |  |
| 00 00 3A | INST GROUP(CC) | 4 nibbles | 0,65535 | 0 |  |
| 00 00 3E | INST GROUP(RC) | 4 nibbles | 0,65535 | 0 |  |
| 00 00 42 | SLIDER COLOR(BD) | 1 byte | 0,11 | 0 |  |
| 00 00 43 | SLIDER COLOR(SD) | 1 byte | 0,11 | 1 |  |
| 00 00 44 | SLIDER COLOR(LT) | 1 byte | 0,11 | 3 |  |
| 00 00 45 | SLIDER COLOR(MT) | 1 byte | 0,11 | 3 |  |
| 00 00 46 | SLIDER COLOR(HT) | 1 byte | 0,11 | 3 |  |
| 00 00 47 | SLIDER COLOR(RS) | 1 byte | 0,11 | 1 |  |
| 00 00 48 | SLIDER COLOR(HC) | 1 byte | 0,11 | 1 |  |
| 00 00 49 | SLIDER COLOR(CH) | 1 byte | 0,11 | 2 |  |
| 00 00 4A | SLIDER COLOR(OH) | 1 byte | 0,11 | 2 |  |
| 00 00 4B | SLIDER COLOR(CC) | 1 byte | 0,11 | 2 |  |
| 00 00 4C | SLIDER COLOR(RC) | 1 byte | 0,11 | 2 |  |
| 00 00 4D | RESERVE000 .. RESERVE001 | 2 nibbles | 0,255 | 0 |  |
| 00 00 51 | RESERVE100 .. RESERVE102 | 8 nibbles | -2147483648,2147483647 | 0 |  |

End: 00 00 69

### kitRev

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | REVERB TYPE | 1 byte | 0,6 | 2 | reverbType: AMBI, ROOM, HALL1, HALL2, PLATE, MOD, HA-DOU |
| 00 00 01 | REVERB TIME | 2 nibbles | 0,255 | 150 |  |
| 00 00 03 | REVERB LEVEL | 2 nibbles | 0,255 | 0 | off255: OFF, 1 ... 255 (256) |
| 00 00 05 | REVERB PRE DELAY | 1 byte | 0,100 | 20 |  |
| 00 00 06 | REVERB LOW CUT | 1 byte | 0,17 | 2 | loCutF: FLAT, 20Hz ... 800Hz (18) |
| 00 00 07 | REVERB HIGH CUT | 1 byte | 0,14 | 11 | hiCutF: 630Hz, 800Hz ... FLAT (15) |
| 00 00 08 | REVERB DENSITY | 1 byte | 0,10 | 10 |  |
| 00 00 09 | RESERVE0 | 2 nibbles | 0,255 | 0 |  |
| 00 00 0B | RESERVE100 .. RESERVE107 | 8 nibbles | -2147483648,2147483647 | 0 |  |

End: 00 00 4B

### kitDly

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | DELAY TYPE | 1 byte | 0,3 | 0 | delayType: DLY, PAN, TAPE ECHO, PITCH SHFT |
| 00 00 01 | DELAY TEMPO SYNC | 1 byte | 0,1 | 0 |  |
| 00 00 02 | DELAY LEVEL | 2 nibbles | 0,255 | 0 | off255: OFF, 1 ... 255 (256) |
| 00 00 04 | DELAY TIME | 2 nibbles | 0,255 | 104 | dlySyncTime: 1/32, 1/16T ... 1/1 (256) |
| 00 00 06 | DELAY FEEDBACK | 2 nibbles | 0,255 | 120 |  |
| 00 00 08 | DELAY HIGH CUT | 1 byte | 0,14 | 7 | hiCutF: 630Hz, 800Hz ... FLAT (15) |
| 00 00 09 | DELAY HIGH DAMP | 1 byte | 0,81 | 0 | damp: 0.0dB, -0.5dB ... -INF (82) |
| 00 00 0A | DELAY HIGH DAMP F | 1 byte | 0,13 | 13 | hDampF: 630Hz, 800Hz ... FLAT (15) |
| 00 00 0B | DELAY LOW DAMP | 1 byte | 0,81 | 0 | damp: 0.0dB, -0.5dB ... -INF (82) |
| 00 00 0C | DELAY LOW DAMP F | 1 byte | 0,10 | 0 | lDampF: 80.0Hz, 100Hz, 125Hz, 160Hz, 200Hz, 250Hz, 315Hz, 400Hz, 500Hz, 630Hz, 800Hz |
| 00 00 0D | DELAY TAP TIME | 1 byte | 0,100 | 50 |  |
| 00 00 0E | ECHO MODE | 1 byte | 0,6 | 1 | tapeEchoMode: S, M, L, S+M, S+L, M+L, S+M+L |
| 00 00 0F | ECHO BASS | 1 byte | 0,30 | 15 |  |
| 00 00 10 | ECHO TREBLE | 1 byte | 0,30 | 15 |  |
| 00 00 11 | ECHO PAN S | 2 nibbles | 0,255 | 128 | pan: L127, L126 ... R127 (256) |
| 00 00 13 | ECHO PAN M | 2 nibbles | 0,255 | 128 | pan: L127, L126 ... R127 (256) |
| 00 00 15 | ECHO PAN L | 2 nibbles | 0,255 | 128 | pan: L127, L126 ... R127 (256) |
| 00 00 17 | ECHO TAPE DIST | 1 byte | 0,8 | 4 |  |
| 00 00 18 | ECHO W/F RATE | 2 nibbles | 0,255 | 128 |  |
| 00 00 1A | ECHO W/F DEPTH | 2 nibbles | 0,255 | 128 |  |
| 00 00 1C | DELAY RVB SEND | 2 nibbles | 0,255 | 0 |  |
| 00 00 1E | PITCH COARSE | 2 nibbles | 201,237 | 226 |  |
| 00 00 20 | PITCH FINE | 2 nibbles | 1,201 | 101 |  |
| 00 00 22 | RESERVE000 | 2 nibbles | 0,255 | 0 |  |
| 00 00 24 | RESERVE100 .. RESERVE106 | 8 nibbles | -2147483648,2147483647 | 0 |  |

End: 00 00 5C

### kitMfxCommon

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Type | 1 byte | 0,20 | 11 |  |
| 00 00 01 | Sw | 1 byte | 0,1 | 0 |  |
| 00 00 02 | RESERVE0 | 4 nibbles | 0,65535 | 0 |  |
| 00 00 06 | RESERVE100 .. RESERVE103 | 8 nibbles | -2147483648,2147483647 | 0 |  |

End: 00 00 26

### kitMfxShare

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Ctrl | 1 byte | 0,15 | 0 |  |
| 00 00 01 | PRM00 | 2 nibbles | 0,255 | 0 |  |
| 00 00 03 | PRM01 | 2 nibbles | 0,255 | 0 |  |
| 00 00 05 | PRM02 | 2 nibbles | 0,255 | 0 |  |
| 00 00 07 | PRM03 | 2 nibbles | 0,255 | 0 |  |
| 00 00 09 | PRM04 | 2 nibbles | 0,255 | 0 |  |
| 00 00 0B | PRM05 | 2 nibbles | 0,255 | 0 |  |
| 00 00 0D | PRM06 | 2 nibbles | 0,255 | 0 |  |
| 00 00 0F | PRM07 | 2 nibbles | 0,255 | 0 |  |
| 00 00 11 | PRM08 | 2 nibbles | 0,255 | 0 |  |
| 00 00 13 | PRM09 | 2 nibbles | 0,255 | 0 |  |
| 00 00 15 | PRM10 | 2 nibbles | 0,255 | 0 |  |
| 00 00 17 | PRM11 | 2 nibbles | 0,255 | 0 |  |
| 00 00 19 | PRM12 | 2 nibbles | 0,255 | 0 |  |
| 00 00 1B | PRM13 | 2 nibbles | 0,255 | 0 |  |
| 00 00 1D | PRM14 | 2 nibbles | 0,255 | 0 |  |
| 00 00 1F | PRM15 | 2 nibbles | 0,255 | 0 |  |
| 00 00 21 | PRM16 | 2 nibbles | 0,255 | 0 |  |
| 00 00 23 | PRM17 | 2 nibbles | 0,255 | 0 |  |
| 00 00 25 | PRM18 | 2 nibbles | 0,255 | 0 |  |
| 00 00 27 | PRM19 | 2 nibbles | 0,255 | 0 |  |
| 00 00 29 | PRM20 | 2 nibbles | 0,255 | 0 |  |
| 00 00 2B | PRM21 | 2 nibbles | 0,255 | 0 |  |
| 00 00 2D | PRM22 | 2 nibbles | 0,255 | 0 |  |
| 00 00 2F | PRM23 | 2 nibbles | 0,255 | 0 |  |

End: 00 00 31

### kitExtIn

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | SideChainSrc | 1 byte | 0,11 | 0 |  |
| 00 00 01 | SideChainType | 1 byte | 0,7 | 0 |  |
| 00 00 02 | SideChainDpt | 2 nibbles | 0,255 | 0 |  |
| 00 00 04 | Gain | 2 nibbles | 0,161 | 81 | gain40db: -INF, -40.0dB ... +40.0dB (162) |
| 00 00 06 | Pan | 2 nibbles | 0,255 | 128 | pan: L127, L126 ... R127 (256) |
| 00 00 08 | ReverbSend | 2 nibbles | 0,255 | 0 |  |
| 00 00 0A | DelaySend | 2 nibbles | 0,255 | 0 |  |
| 00 00 0C | RESERVE0 | 2 nibbles | 0,255 | 0 |  |
| 00 00 0E | RESERVE100 .. RESERVE107 | 8 nibbles | -2147483648,2147483647 | 0 |  |

End: 00 00 4E

### kitLfo

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | KIT LFO WAVEFORM | 1 byte | 0,4 | 0 | lfoWaveform: SIN, TRI, SAW, SQR, S&H |
| 00 00 01 | KIT LFO RATE | 2 nibbles | 0,255 | 128 | syncRate: 64.00, 63.75 ... 0.25 (256) |
| 00 00 03 | KIT LFO TEMPO SYNC | 1 byte | 0,1 | 1 |  |
| 00 00 04 | RESERVE0 | 2 nibbles | 0,255 | 0 |  |
| 00 00 06 | RESERVE100 .. RESERVE107 | 8 nibbles | -2147483648,2147483647 | 0 |  |

End: 00 00 46

### kitCtrl

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Select | 1 byte | 0,6 | 0 | ctrlSelect: OFF, Pan, ReverbSend, DelaySend, LFO Depth, InstFX, User |
| 00 00 01 | User100 | 1 byte | 0,35 | 0 |  |
| 00 00 02 | User101 | 1 byte | 0,35 | 0 |  |
| 00 00 03 | User102 | 1 byte | 0,35 | 0 |  |
| 00 00 04 | User103 | 1 byte | 0,35 | 0 |  |
| 00 00 05 | User104 | 1 byte | 0,35 | 0 |  |
| 00 00 06 | User105 | 1 byte | 0,35 | 0 |  |
| 00 00 07 | User106 | 1 byte | 0,35 | 0 |  |
| 00 00 08 | User107 | 1 byte | 0,35 | 0 |  |
| 00 00 09 | User108 | 1 byte | 0,35 | 0 |  |
| 00 00 0A | User109 | 1 byte | 0,35 | 0 |  |
| 00 00 0B | User110 | 1 byte | 0,35 | 0 |  |
| 00 00 0C | User200 | 1 byte | 0,35 | 0 |  |
| 00 00 0D | User201 | 1 byte | 0,35 | 0 |  |
| 00 00 0E | User202 | 1 byte | 0,35 | 0 |  |
| 00 00 0F | User203 | 1 byte | 0,35 | 0 |  |
| 00 00 10 | User204 | 1 byte | 0,35 | 0 |  |
| 00 00 11 | User205 | 1 byte | 0,35 | 0 |  |
| 00 00 12 | User206 | 1 byte | 0,35 | 0 |  |
| 00 00 13 | User207 | 1 byte | 0,35 | 0 |  |
| 00 00 14 | User208 | 1 byte | 0,35 | 0 |  |
| 00 00 15 | User209 | 1 byte | 0,35 | 0 |  |
| 00 00 16 | User210 | 1 byte | 0,35 | 0 |  |
| 00 00 17 | User300 | 1 byte | 0,35 | 0 |  |
| 00 00 18 | User301 | 1 byte | 0,35 | 0 |  |
| 00 00 19 | User302 | 1 byte | 0,35 | 0 |  |
| 00 00 1A | User303 | 1 byte | 0,35 | 0 |  |
| 00 00 1B | User304 | 1 byte | 0,35 | 0 |  |
| 00 00 1C | User305 | 1 byte | 0,35 | 0 |  |
| 00 00 1D | User306 | 1 byte | 0,35 | 0 |  |
| 00 00 1E | User307 | 1 byte | 0,35 | 0 |  |
| 00 00 1F | User308 | 1 byte | 0,35 | 0 |  |
| 00 00 20 | User309 | 1 byte | 0,35 | 0 |  |
| 00 00 21 | User310 | 1 byte | 0,35 | 0 |  |
| 00 00 22 | User400 | 1 byte | 0,35 | 0 |  |
| 00 00 23 | User401 | 1 byte | 0,35 | 0 |  |
| 00 00 24 | User402 | 1 byte | 0,35 | 0 |  |
| 00 00 25 | User403 | 1 byte | 0,35 | 0 |  |
| 00 00 26 | User404 | 1 byte | 0,35 | 0 |  |
| 00 00 27 | User405 | 1 byte | 0,35 | 0 |  |
| 00 00 28 | User406 | 1 byte | 0,35 | 0 |  |
| 00 00 29 | User407 | 1 byte | 0,35 | 0 |  |
| 00 00 2A | User408 | 1 byte | 0,35 | 0 |  |
| 00 00 2B | User409 | 1 byte | 0,35 | 0 |  |
| 00 00 2C | User410 | 1 byte | 0,35 | 0 |  |
| 00 00 2D | RESERVE000 .. RESERVE002 | 2 nibbles | 0,255 | 0 |  |
| 00 00 33 | RESERVE100 .. RESERVE107 | 8 nibbles | -2147483648,2147483647 | 0 |  |

End: 00 00 73

### kitOut

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | INST01 OUT | 1 byte | 0,9 | 0 |  |
| 00 00 01 | INST02 OUT | 1 byte | 0,9 | 0 |  |
| 00 00 02 | INST03 OUT | 1 byte | 0,9 | 0 |  |
| 00 00 03 | INST04 OUT | 1 byte | 0,9 | 0 |  |
| 00 00 04 | INST05 OUT | 1 byte | 0,9 | 0 |  |
| 00 00 05 | INST06 OUT | 1 byte | 0,9 | 0 |  |
| 00 00 06 | INST07 OUT | 1 byte | 0,9 | 0 |  |
| 00 00 07 | INST08 OUT | 1 byte | 0,9 | 0 |  |
| 00 00 08 | INST09 OUT | 1 byte | 0,9 | 0 |  |
| 00 00 09 | INST10 OUT | 1 byte | 0,9 | 0 |  |
| 00 00 0A | INST11 OUT | 1 byte | 0,9 | 0 |  |
| 00 00 0B | EXT IN OUT | 1 byte | 0,9 | 0 | instOutput: MIX, ASSIGN 1, ASSIGN 2, ASSIGN 3, ASSIGN 4, ASSIGN 5, ASSIGN 6, ASSIGN A, ASSIGN B, ASSIGN C |

End: 00 00 0C

### kitRef

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | KIT REF 1 | 1 byte | 0,11 | 0 |  |
| 00 00 01 | KIT REF 2 | 1 byte | 0,11 | 0 |  |
| 00 00 02 | KIT REF 3 | 1 byte | 0,11 | 0 |  |
| 00 00 03 | KIT REF 4 | 1 byte | 0,11 | 0 |  |
| 00 00 04 | KIT REF 5 | 1 byte | 0,11 | 0 |  |
| 00 00 05 | KIT REF 6 | 1 byte | 0,11 | 0 |  |
| 00 00 06 | KIT REF 7 | 1 byte | 0,11 | 0 |  |
| 00 00 07 | KIT REF 8 | 1 byte | 0,11 | 0 |  |
| 00 00 08 | KIT REF 9 | 1 byte | 0,11 | 8 |  |
| 00 00 09 | KIT REF10 | 1 byte | 0,11 | 0 |  |
| 00 00 0A | KIT REF11 | 1 byte | 0,11 | 0 |  |
| 00 00 0B | RESERVE | 2 nibbles | 0,255 | 0 |  |

End: 00 00 0D

### instCommon[0]

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | INST TONE | 4 nibbles | 0,1023 | 72 |  |
| 00 00 04 | INST TUNE | 2 nibbles | 0,255 | 128 |  |
| 00 00 06 | INST DECAY | 2 nibbles | 0,255 | 128 |  |
| 00 00 08 | INST LEVEL | 2 nibbles | 0,255 | 255 |  |
| 00 00 0A | INST GAIN | 2 nibbles | 0,161 | 81 | gain40db: -INF, -40.0dB ... +40.0dB (162) |
| 00 00 0C | INST PAN | 2 nibbles | 0,255 | 128 | pan: L127, L126 ... R127 (256) |
| 00 00 0E | INST REVERB SEND | 2 nibbles | 0,255 | 128 |  |
| 00 00 10 | INST DELAY SEND | 2 nibbles | 0,255 | 224 |  |
| 00 00 12 | INST LFO SWITCH | 1 byte | 0,1 | 1 |  |
| 00 00 13 | INST LFO DEST | 1 byte | 0,37 | 1 |  |
| 00 00 14 | INST LFO DEPTH | 2 nibbles | 0,255 | 128 |  |
| 00 00 16 | CATEGORY LOCK | 1 byte | 0,1 | 0 |  |
| 00 00 17 | RESERVE000 .. RESERVE002 | 2 nibbles | 0,255 | 0 |  |
| 00 00 1D | RESERVE100 .. RESERVE102 | 8 nibbles | -2147483648,2147483647 | 0 |  |

End: 00 00 35

### instShare

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | PARAM00 | 2 nibbles | 0,255 | 0 |  |
| 00 00 02 | PARAM01 | 2 nibbles | 0,255 | 0 |  |
| 00 00 04 | PARAM02 | 2 nibbles | 0,255 | 0 |  |
| 00 00 06 | PARAM03 | 2 nibbles | 0,255 | 0 |  |
| 00 00 08 | PARAM04 | 2 nibbles | 0,255 | 0 |  |
| 00 00 0A | PARAM05 | 2 nibbles | 0,255 | 0 |  |
| 00 00 0C | PARAM06 | 2 nibbles | 0,255 | 0 |  |
| 00 00 0E | PARAM07 | 2 nibbles | 0,255 | 0 |  |
| 00 00 10 | PARAM08 | 2 nibbles | 0,255 | 0 |  |
| 00 00 12 | PARAM09 | 2 nibbles | 0,255 | 0 |  |
| 00 00 14 | PARAM10 | 2 nibbles | 0,255 | 0 |  |
| 00 00 16 | PARAM11 | 2 nibbles | 0,255 | 0 |  |
| 00 00 18 | PARAM12 | 2 nibbles | 0,255 | 0 |  |
| 00 00 1A | PARAM13 | 2 nibbles | 0,255 | 0 |  |
| 00 00 1C | PARAM14 | 2 nibbles | 0,255 | 0 |  |
| 00 00 1E | PARAM15 | 2 nibbles | 0,255 | 0 |  |
| 00 00 20 | PARAM16 | 2 nibbles | 0,255 | 0 |  |
| 00 00 22 | PARAM17 | 2 nibbles | 0,255 | 0 |  |
| 00 00 24 | PARAM18 | 2 nibbles | 0,255 | 0 |  |
| 00 00 26 | PARAM19 | 2 nibbles | 0,255 | 0 |  |
| 00 00 28 | PARAM20 | 2 nibbles | 0,255 | 0 |  |
| 00 00 2A | PARAM21 | 2 nibbles | 0,255 | 0 |  |
| 00 00 2C | PARAM22 | 2 nibbles | 0,255 | 0 |  |
| 00 00 2E | PARAM23 | 2 nibbles | 0,255 | 0 |  |

End: 00 00 30

### instFxCommon

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Type | 1 byte | 0,16 | 12 |  |
| 00 00 01 | RESERVE00 .. RESERVE02 | 2 nibbles | 0,255 | 0 |  |

End: 00 00 07

### instFxShare

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Ctrl | 2 nibbles | 0,255 | 0 |  |
| 00 00 02 | PRM00 | 2 nibbles | 0,255 | 0 |  |
| 00 00 04 | PRM01 | 2 nibbles | 0,255 | 0 |  |
| 00 00 06 | PRM02 | 2 nibbles | 0,255 | 0 |  |
| 00 00 08 | PRM03 | 2 nibbles | 0,255 | 0 |  |
| 00 00 0A | PRM04 | 2 nibbles | 0,255 | 0 |  |
| 00 00 0C | PRM05 | 2 nibbles | 0,255 | 0 |  |
| 00 00 0E | PRM06 | 2 nibbles | 0,255 | 0 |  |
| 00 00 10 | PRM07 | 2 nibbles | 0,255 | 0 |  |
| 00 00 12 | PRM08 | 2 nibbles | 0,255 | 0 |  |
| 00 00 14 | PRM09 | 2 nibbles | 0,255 | 0 |  |
| 00 00 16 | PRM10 | 2 nibbles | 0,255 | 0 |  |
| 00 00 18 | PRM11 | 2 nibbles | 0,255 | 0 |  |
| 00 00 1A | PRM12 | 2 nibbles | 0,255 | 0 |  |
| 00 00 1C | PRM13 | 2 nibbles | 0,255 | 0 |  |
| 00 00 1E | PRM14 | 2 nibbles | 0,255 | 0 |  |
| 00 00 20 | PRM15 | 2 nibbles | 0,255 | 0 |  |
| 00 00 22 | PRM16 | 2 nibbles | 0,255 | 0 |  |
| 00 00 24 | PRM17 | 2 nibbles | 0,255 | 0 |  |
| 00 00 26 | PRM18 | 2 nibbles | 0,255 | 0 |  |
| 00 00 28 | PRM19 | 2 nibbles | 0,255 | 0 |  |
| 00 00 2A | PRM20 | 2 nibbles | 0,255 | 0 |  |
| 00 00 2C | PRM21 | 2 nibbles | 0,255 | 0 |  |
| 00 00 2E | PRM22 | 2 nibbles | 0,255 | 0 |  |
| 00 00 30 | PRM23 | 2 nibbles | 0,255 | 0 |  |

End: 00 00 32

### toneCmn

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | NAMEA | 16 chars |  | ---------------- |  |
| 00 00 10 | Category | 1 byte | 0,52 | 1 |  |
| 00 00 11 | Type | 1 byte | 0,3 | 0 |  |
| 00 00 12 | LOOP | 1 byte | 0,1 | 0 |  |
| 00 00 13 | RESERVE0 | 2 nibbles | 0,255 | 0 |  |
| 00 00 15 | RESERVE100 .. RESERVE103 | 8 nibbles | -2147483648,2147483647 | 0 |  |

End: 00 00 35

### tonePcm

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Address | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 08 | Address Right | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 10 | Size | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 18 | Start | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 20 | End | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 28 | End Max | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 30 | Sampling Frequency | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 38 | Channel | 1 byte | 0,2 | 0 |  |
| 00 00 39 | Gain | 1 byte | 0,36 | 18 |  |
| 00 00 3A | RESERVE0 | 4 nibbles | 0,65535 | 0 |  |
| 00 00 3E | TONE_ID00 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 46 | TONE_ID01 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 4E | TONE_ID02 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 56 | TONE_ID03 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 5E | RESERVE100 .. RESERVE103 | 8 nibbles | -2147483648,2147483647 | 0 |  |

End: 00 00 7E

### ptnCmn

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | NAMEA | 16 chars |  | ---------------- |  |
| 00 00 10 | TEMPO | 4 nibbles | 400,3000 | 1250 |  |
| 00 00 14 | KIT REFFERENCE | 2 nibbles | 1,128 | 1 |  |
| 00 00 16 | SCALE(COMMON) | 1 byte | 0,3 | 2 |  |
| 00 00 17 | INST01 SCALE | 1 byte | 0,4 | 0 |  |
| 00 00 18 | INST02 SCALE | 1 byte | 0,4 | 0 |  |
| 00 00 19 | INST03 SCALE | 1 byte | 0,4 | 0 |  |
| 00 00 1A | INST04 SCALE | 1 byte | 0,4 | 0 |  |
| 00 00 1B | INST05 SCALE | 1 byte | 0,4 | 0 |  |
| 00 00 1C | INST06 SCALE | 1 byte | 0,4 | 0 |  |
| 00 00 1D | INST07 SCALE | 1 byte | 0,4 | 0 |  |
| 00 00 1E | INST08 SCALE | 1 byte | 0,4 | 0 |  |
| 00 00 1F | INST09 SCALE | 1 byte | 0,4 | 0 |  |
| 00 00 20 | INST10 SCALE | 1 byte | 0,4 | 0 |  |
| 00 00 21 | INST11 SCALE | 1 byte | 0,4 | 0 |  |
| 00 00 22 | TRIGGER SCALE | 1 byte | 0,4 | 0 |  |
| 00 00 23 | SHUFFLE(COMMON) | 2 nibbles | 0,255 | 128 |  |
| 00 00 25 | INST01 SHUFFLE | 2 nibbles | 0,255 | 255 |  |
| 00 00 27 | INST02 SHUFFLE | 2 nibbles | 0,255 | 255 |  |
| 00 00 29 | INST03 SHUFFLE | 2 nibbles | 0,255 | 255 |  |
| 00 00 2B | INST04 SHUFFLE | 2 nibbles | 0,255 | 255 |  |
| 00 00 2D | INST05 SHUFFLE | 2 nibbles | 0,255 | 255 |  |
| 00 00 2F | INST06 SHUFFLE | 2 nibbles | 0,255 | 255 |  |
| 00 00 31 | INST07 SHUFFLE | 2 nibbles | 0,255 | 255 |  |
| 00 00 33 | INST08 SHUFFLE | 2 nibbles | 0,255 | 255 |  |
| 00 00 35 | INST09 SHUFFLE | 2 nibbles | 0,255 | 255 |  |
| 00 00 37 | INST10 SHUFFLE | 2 nibbles | 0,255 | 255 |  |
| 00 00 39 | INST11 SHUFFLE | 2 nibbles | 0,255 | 255 |  |
| 00 00 3B | TRIGGER SHUFFLE | 2 nibbles | 0,255 | 255 |  |
| 00 00 3D | SHUFFLE SWITCH | 4 nibbles | 0,65535 | 0 |  |
| 00 00 41 | VARIATION | 2 nibbles | 0,255 | 1 |  |
| 00 00 43 | VARIATON A LAST STEP | 1 byte | 0,15 | 15 |  |
| 00 00 44 | VARIATON B LAST STEP | 1 byte | 0,15 | 15 |  |
| 00 00 45 | VARIATON C LAST STEP | 1 byte | 0,15 | 15 |  |
| 00 00 46 | VARIATON D LAST STEP | 1 byte | 0,15 | 15 |  |
| 00 00 47 | VARIATON E LAST STEP | 1 byte | 0,15 | 15 |  |
| 00 00 48 | VARIATON F LAST STEP | 1 byte | 0,15 | 15 |  |
| 00 00 49 | VARIATON G LAST STEP | 1 byte | 0,15 | 15 |  |
| 00 00 4A | VARIATON H LAST STEP | 1 byte | 0,15 | 15 |  |
| 00 00 4B | INST01 LAST STEP | 1 byte | 0,15 | 15 |  |
| 00 00 4C | INST02 LAST STEP | 1 byte | 0,15 | 15 |  |
| 00 00 4D | INST03 LAST STEP | 1 byte | 0,15 | 15 |  |
| 00 00 4E | INST04 LAST STEP | 1 byte | 0,15 | 15 |  |
| 00 00 4F | INST05 LAST STEP | 1 byte | 0,15 | 15 |  |
| 00 00 50 | INST06 LAST STEP | 1 byte | 0,15 | 15 |  |
| 00 00 51 | INST07 LAST STEP | 1 byte | 0,15 | 15 |  |
| 00 00 52 | INST08 LAST STEP | 1 byte | 0,15 | 15 |  |
| 00 00 53 | INST09 LAST STEP | 1 byte | 0,15 | 15 |  |
| 00 00 54 | INST10 LAST STEP | 1 byte | 0,15 | 15 |  |
| 00 00 55 | INST11 LAST STEP | 1 byte | 0,15 | 15 |  |
| 00 00 56 | TRIGGER LAST STEP | 1 byte | 0,15 | 15 |  |
| 00 00 57 | INST LAST STEP SWITCH | 4 nibbles | 0,65535 | 0 |  |
| 00 00 5B | FLAM SPACING | 1 byte | 0,8 | 1 |  |
| 00 00 5C | SCATTER TYPE | 1 byte | 0,9 | 0 |  |
| 00 00 5D | SCATTER DEPTH | 1 byte | 0,9 | 0 |  |
| 00 00 5E | SCATTER PATTERN STEP 1 | 1 byte | 0,15 | 0 |  |
| 00 00 5F | SCATTER PATTERN STEP 2 | 1 byte | 0,15 | 1 |  |
| 00 00 60 | SCATTER PATTERN STEP 3 | 1 byte | 0,15 | 2 |  |
| 00 00 61 | SCATTER PATTERN STEP 4 | 1 byte | 0,15 | 3 |  |
| 00 00 62 | SCATTER PATTERN STEP 5 | 1 byte | 0,15 | 4 |  |
| 00 00 63 | SCATTER PATTERN STEP 6 | 1 byte | 0,15 | 5 |  |
| 00 00 64 | SCATTER PATTERN STEP 7 | 1 byte | 0,15 | 6 |  |
| 00 00 65 | SCATTER PATTERN STEP 8 | 1 byte | 0,15 | 7 |  |
| 00 00 66 | SCATTER PATTERN STEP 9 | 1 byte | 0,15 | 8 |  |
| 00 00 67 | SCATTER PATTERN STEP10 | 1 byte | 0,15 | 9 |  |
| 00 00 68 | SCATTER PATTERN STEP11 | 1 byte | 0,15 | 10 |  |
| 00 00 69 | SCATTER PATTERN STEP12 | 1 byte | 0,15 | 11 |  |
| 00 00 6A | SCATTER PATTERN STEP13 | 1 byte | 0,15 | 12 |  |
| 00 00 6B | SCATTER PATTERN STEP14 | 1 byte | 0,15 | 13 |  |
| 00 00 6C | SCATTER PATTERN STEP15 | 1 byte | 0,15 | 14 |  |
| 00 00 6D | SCATTER PATTERN STEP16 | 1 byte | 0,15 | 15 |  |
| 00 00 6E | SCATTER DEPTH STEP 1 | 1 byte | 0,5 | 0 |  |
| 00 00 6F | SCATTER DEPTH STEP 2 | 1 byte | 0,5 | 0 |  |
| 00 00 70 | SCATTER DEPTH STEP 3 | 1 byte | 0,5 | 0 |  |
| 00 00 71 | SCATTER DEPTH STEP 4 | 1 byte | 0,5 | 0 |  |
| 00 00 72 | SCATTER DEPTH STEP 5 | 1 byte | 0,5 | 0 |  |
| 00 00 73 | SCATTER DEPTH STEP 6 | 1 byte | 0,5 | 0 |  |
| 00 00 74 | SCATTER DEPTH STEP 7 | 1 byte | 0,5 | 0 |  |
| 00 00 75 | SCATTER DEPTH STEP 8 | 1 byte | 0,5 | 0 |  |
| 00 00 76 | SCATTER DEPTH STEP 9 | 1 byte | 0,5 | 0 |  |
| 00 00 77 | SCATTER DEPTH STEP10 | 1 byte | 0,5 | 0 |  |
| 00 00 78 | SCATTER DEPTH STEP11 | 1 byte | 0,5 | 0 |  |
| 00 00 79 | SCATTER DEPTH STEP12 | 1 byte | 0,5 | 0 |  |
| 00 00 7A | SCATTER DEPTH STEP13 | 1 byte | 0,5 | 0 |  |
| 00 00 7B | SCATTER DEPTH STEP14 | 1 byte | 0,5 | 0 |  |
| 00 00 7C | SCATTER DEPTH STEP15 | 1 byte | 0,5 | 0 |  |
| 00 00 7D | SCATTER DEPTH STEP16 | 1 byte | 0,5 | 0 |  |
| 00 00 7E | AUTO FILL IN SWITCH | 1 byte | 0,1 | 0 |  |
| 00 00 7F | AUTO FILL IN CYCLE | 1 byte | 0,5 | 4 | autoFillInCycle: 32, 16, 12, 8, 4, 2 |
| 00 01 00 | AUTO FILL IN SELECT | 1 byte | 0,10 | 10 | autoFillInSelect: A, B, C, D, E, F, G, H, FILL 1, FILL 2, SCATTER |
| 00 01 01 | FILL 1 LAST STEP | 1 byte | 0,15 | 15 |  |
| 00 01 02 | FILL 2 LAST STEP | 1 byte | 0,15 | 15 |  |
| 00 01 03 | MOTION SW | 1 byte | 0,1 | 0 |  |
| 00 01 04 | ACCENT | 2 nibbles | 0,255 | 0 |  |
| 00 01 06 | KIT REFFERENCE SW | 1 byte | 0,1 | 1 |  |
| 00 01 07 | MASTER PROBABILITY | 2 nibbles | 1,201 | 101 |  |
| 00 01 09 | RESERVE200 .. RESERVE206 | 8 nibbles | -2147483648,2147483647 | 0 |  |

End: 00 01 41

### ptnVar00

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | ACCENT PTN | 4 nibbles | 0,65535 | 0 |  |
| 00 00 04 | ACCENT PTN_WEAK | 4 nibbles | 0,65535 | 0 |  |

End: 00 00 08

### ptnVar01

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | INST01 PTN00 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 08 | INST01 PTN01 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 10 | INST01 PTN02 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 18 | INST01 PTN03 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 20 | INST01 PTN04 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 28 | INST01 PTN05 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 30 | INST01 PTN06 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 38 | INST01 PTN07 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 40 | INST01 PTN08 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 48 | INST01 PTN09 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 50 | INST01 PTN10 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 58 | INST01 PTN11 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 60 | INST01 PTN12 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 68 | INST01 PTN13 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 70 | INST01 PTN14 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 78 | INST01 PTN15 | 8 nibbles | -2147483648,2147483647 | 0 |  |

End: 00 01 00

### ptnVar12

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | TRIG PTN00 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 08 | TRIG PTN01 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 10 | TRIG PTN02 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 18 | TRIG PTN03 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 20 | TRIG PTN04 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 28 | TRIG PTN05 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 30 | TRIG PTN06 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 38 | TRIG PTN07 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 40 | TRIG PTN08 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 48 | TRIG PTN09 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 50 | TRIG PTN10 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 58 | TRIG PTN11 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 60 | TRIG PTN12 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 68 | TRIG PTN13 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 70 | TRIG PTN14 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 78 | TRIG PTN15 | 8 nibbles | -2147483648,2147483647 | 0 |  |

End: 00 01 00

### ptnVar13

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | INST01 PRM00 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 08 | INST01 PRM01 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 10 | INST01 PRM02 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 18 | INST01 PRM03 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 20 | INST01 PRM04 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 28 | INST01 PRM05 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 30 | INST01 PRM06 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 38 | INST01 PRM07 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 40 | INST01 PRM08 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 48 | INST01 PRM09 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 50 | INST01 PRM10 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 58 | INST01 PRM11 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 60 | INST01 PRM12 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 68 | INST01 PRM13 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 70 | INST01 PRM14 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 78 | INST01 PRM15 | 8 nibbles | -2147483648,2147483647 | 0 |  |

End: 00 01 00

### ptnVar24

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | OTH0 PRM00 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 08 | OTH0 PRM01 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 10 | OTH0 PRM02 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 18 | OTH0 PRM03 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 20 | OTH0 PRM04 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 28 | OTH0 PRM05 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 30 | OTH0 PRM06 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 38 | OTH0 PRM07 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 40 | OTH0 PRM08 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 48 | OTH0 PRM09 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 50 | OTH0 PRM10 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 58 | OTH0 PRM11 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 60 | OTH0 PRM12 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 68 | OTH0 PRM13 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 70 | OTH0 PRM14 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 78 | OTH0 PRM15 | 8 nibbles | -2147483648,2147483647 | 0 |  |

End: 00 01 00

### ptnVar25

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | OTH1 PRM00 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 08 | OTH1 PRM01 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 10 | OTH1 PRM02 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 18 | OTH1 PRM03 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 20 | OTH1 PRM04 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 28 | OTH1 PRM05 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 30 | OTH1 PRM06 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 38 | OTH1 PRM07 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 40 | OTH1 PRM08 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 48 | OTH1 PRM09 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 50 | OTH1 PRM10 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 58 | OTH1 PRM11 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 60 | OTH1 PRM12 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 68 | OTH1 PRM13 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 70 | OTH1 PRM14 | 8 nibbles | -2147483648,2147483647 | 0 |  |
| 00 00 78 | OTH1 PRM15 | 8 nibbles | -2147483648,2147483647 | 0 |  |

End: 00 01 00

### kitMfxComp

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Ctrl | 1 byte | 0,2 | 0 |  |
| 00 00 01 | Balance | 2 nibbles | 0,255 | 0 |  |
| 00 00 03 | Attack | 2 nibbles | 0,255 | 10 |  |
| 00 00 05 | Release | 2 nibbles | 0,255 | 20 |  |
| 00 00 07 | Thre | 1 byte | 0,40 | 28 |  |
| 00 00 08 | Gain | 1 byte | 0,80 | 46 |  |
| 00 00 09 | Ratio | 1 byte | 0,13 | 11 |  |
| 00 00 0A | Knee | 1 byte | 0,9 | 4 |  |

End: 00 00 0B

### kitMfxDrv

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Ctrl | 1 byte | 0,9 | 0 |  |
| 00 00 01 | Balance | 2 nibbles | 0,255 | 0 |  |
| 00 00 03 | Drive | 2 nibbles | 0,255 | 128 |  |
| 00 00 05 | Level | 2 nibbles | 0,255 | 45 |  |
| 00 00 07 | HpFreq | 2 nibbles | 0,255 | 64 |  |
| 00 00 09 | PreEqFreq | 2 nibbles | 0,255 | 128 |  |
| 00 00 0B | PreEqL | 2 nibbles | 0,255 | 214 |  |
| 00 00 0D | PreEqH | 2 nibbles | 0,255 | 174 |  |
| 00 00 0F | PostEqFreq | 2 nibbles | 0,255 | 128 |  |
| 00 00 11 | PostEqL | 2 nibbles | 0,255 | 214 |  |
| 00 00 13 | PostEqH | 2 nibbles | 0,255 | 214 |  |

End: 00 00 15

### kitMfxOd

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Ctrl | 1 byte | 0,3 | 0 |  |
| 00 00 01 | Balance | 2 nibbles | 0,255 | 0 |  |
| 00 00 03 | Drive | 2 nibbles | 0,255 | 128 |  |
| 00 00 05 | Tone | 2 nibbles | 0,255 | 128 |  |
| 00 00 07 | Level | 2 nibbles | 0,255 | 45 |  |

End: 00 00 09

### kitMfxDs

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Ctrl | 1 byte | 0,3 | 0 |  |
| 00 00 01 | Balance | 2 nibbles | 0,255 | 0 |  |
| 00 00 03 | Drive | 2 nibbles | 0,255 | 128 |  |
| 00 00 05 | Tone | 2 nibbles | 0,255 | 128 |  |
| 00 00 07 | Level | 2 nibbles | 0,255 | 45 |  |

End: 00 00 09

### kitMfxFz

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Ctrl | 1 byte | 0,3 | 0 |  |
| 00 00 01 | Balance | 2 nibbles | 0,255 | 0 |  |
| 00 00 03 | Drive | 2 nibbles | 0,255 | 128 |  |
| 00 00 05 | Tone | 2 nibbles | 0,255 | 128 |  |
| 00 00 07 | Level | 2 nibbles | 0,255 | 45 |  |

End: 00 00 09

### kitMfxCr

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Ctrl | 1 byte | 0,2 | 0 |  |
| 00 00 01 | Balance | 2 nibbles | 0,255 | 0 |  |
| 00 00 03 | SampleRate | 2 nibbles | 0,255 | 255 |  |
| 00 00 05 | Filter | 2 nibbles | 0,255 | 128 |  |

End: 00 00 07

### kitMfxPh

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Ctrl | 1 byte | 0,4 | 0 |  |
| 00 00 01 | Balance | 2 nibbles | 0,255 | 0 |  |
| 00 00 03 | Rate | 2 nibbles | 0,255 | 128 |  |
| 00 00 05 | Depth | 2 nibbles | 0,255 | 128 |  |
| 00 00 07 | Resonance | 2 nibbles | 0,255 | 32 |  |
| 00 00 09 | Manual | 2 nibbles | 0,255 | 128 |  |
| 00 00 0B | Type | 1 byte | 0,3 | 2 |  |
| 00 00 0C | TempoSync | 1 byte | 0,1 | 1 |  |

End: 00 00 0D

### kitMfxFl

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Ctrl | 1 byte | 0,4 | 0 |  |
| 00 00 01 | Balance | 2 nibbles | 0,255 | 0 |  |
| 00 00 03 | Rate | 2 nibbles | 0,255 | 128 |  |
| 00 00 05 | Depth | 2 nibbles | 0,255 | 128 |  |
| 00 00 07 | Resonance | 2 nibbles | 0,255 | 128 |  |
| 00 00 09 | Manual | 2 nibbles | 0,255 | 128 |  |
| 00 00 0B | LoCutF | 1 byte | 0,17 | 0 |  |
| 00 00 0C | Mode | 1 byte | 0,1 | 0 |  |
| 00 00 0D | TempoSync | 1 byte | 0,1 | 1 |  |

End: 00 00 0E

### kitMfxEfa

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Ctrl | 1 byte | 0,2 | 0 |  |
| 00 00 01 | EnvDepth | 2 nibbles | 0,255 | 0 |  |
| 00 00 03 | Attack | 2 nibbles | 0,255 | 255 |  |
| 00 00 05 | Release | 2 nibbles | 0,255 | 0 |  |

End: 00 00 07

### kitMfxEff

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Ctrl | 1 byte | 0,2 | 0 |  |
| 00 00 01 | EnvDepth | 2 nibbles | 0,255 | 0 |  |
| 00 00 03 | Attack | 2 nibbles | 0,255 | 255 |  |
| 00 00 05 | Release | 2 nibbles | 0,255 | 0 |  |
| 00 00 07 | Q | 1 byte | 0,7 | 3 |  |
| 00 00 08 | HP Level | 2 nibbles | 0,255 | 0 |  |
| 00 00 0A | BP Level | 2 nibbles | 0,255 | 0 |  |
| 00 00 0C | LP Level | 2 nibbles | 0,255 | 214 |  |
| 00 00 0E | Bypass | 2 nibbles | 0,255 | 0 |  |

End: 00 00 10

### kitMfxLpf

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Ctrl | 1 byte | 0,1 | 0 |  |
| 00 00 01 | Depth | 2 nibbles | 0,255 | 0 |  |
| 00 00 03 | Resonance | 2 nibbles | 0,255 | 128 |  |
| 00 00 05 | Type | 1 byte | 0,2 | 2 |  |
| 00 00 06 | Gain | 1 byte | 0,80 | 40 |  |
| 00 00 07 | Clipper | 1 byte | 0,1 | 1 |  |

End: 00 00 08

### kitMfxHpf

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Ctrl | 1 byte | 0,1 | 0 |  |
| 00 00 01 | Depth | 2 nibbles | 0,255 | 0 |  |
| 00 00 03 | Resonance | 2 nibbles | 0,255 | 128 |  |
| 00 00 05 | Type | 1 byte | 0,2 | 2 |  |
| 00 00 06 | Gain | 1 byte | 0,80 | 40 |  |
| 00 00 07 | Clipper | 1 byte | 0,1 | 1 |  |

End: 00 00 08

### kitMfxFlt

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Ctrl | 1 byte | 0,1 | 0 |  |
| 00 00 01 | Depth | 2 nibbles | 0,255 | 128 |  |
| 00 00 03 | Resonance | 2 nibbles | 0,255 | 128 |  |
| 00 00 05 | Type | 1 byte | 0,2 | 2 |  |
| 00 00 06 | Gain | 1 byte | 0,80 | 40 |  |
| 00 00 07 | Clipper | 1 byte | 0,1 | 1 |  |

End: 00 00 08

### kitMfxLbst

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Ctrl | 1 byte | 0,1 | 0 |  |
| 00 00 01 | Boost | 2 nibbles | 0,255 | 0 |  |
| 00 00 03 | Frequency | 2 nibbles | 0,255 | 128 |  |
| 00 00 05 | Gain | 1 byte | 0,80 | 40 |  |

End: 00 00 06

### kitMfxHbst

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Ctrl | 1 byte | 0,1 | 0 |  |
| 00 00 01 | Boost | 2 nibbles | 0,255 | 0 |  |
| 00 00 03 | Frequency | 2 nibbles | 0,255 | 128 |  |
| 00 00 05 | Gain | 1 byte | 0,80 | 40 |  |

End: 00 00 06

### kitMfxBst

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Ctrl | 1 byte | 0,1 | 0 |  |
| 00 00 01 | Boost | 2 nibbles | 0,255 | 128 |  |
| 00 00 03 | Frequency | 2 nibbles | 0,255 | 128 |  |
| 00 00 05 | Gain | 1 byte | 0,80 | 40 |  |

End: 00 00 06

### kitMfxIso

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Ctrl | 1 byte | 0,3 | 2 |  |
| 00 00 01 | Balance | 2 nibbles | 0,255 | 255 |  |
| 00 00 03 | Low | 2 nibbles | 0,255 | 0 |  |
| 00 00 05 | Mid | 2 nibbles | 0,255 | 0 |  |
| 00 00 07 | High | 2 nibbles | 0,255 | 0 |  |

End: 00 00 09

### kitMfxSbf

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Ctrl | 1 byte | 0,2 | 1 |  |
| 00 00 01 | Balance | 2 nibbles | 0,255 | 128 |  |
| 00 00 03 | Band Interval | 2 nibbles | 0,255 | 128 |  |
| 00 00 05 | Band Width | 2 nibbles | 0,255 | 128 |  |
| 00 00 07 | Type | 1 byte | 0,5 | 1 |  |
| 00 00 08 | Gain | 2 nibbles | 0,255 | 255 |  |

End: 00 00 0A

### kitMfxNs

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Ctrl | 1 byte | 0,1 | 0 |  |
| 00 00 01 | Color | 2 nibbles | 0,255 | 0 |  |
| 00 00 03 | Level | 2 nibbles | 0,255 | 214 |  |
| 00 00 05 | Direction | 1 byte | 0,1 | 0 |  |

End: 00 00 06

### instBd

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | BD ATTACK | 2 nibbles | 0,255 | 128 |  |

End: 00 00 02

### instSd

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | SD SNAPPY | 2 nibbles | 0,255 | 128 |  |

End: 00 00 02

### instTom

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | COLOR | 2 nibbles | 0,255 | 128 |  |

End: 00 00 02

### instPcm

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Coarse Tune | 1 byte | 0,48 | 24 |  |
| 00 00 01 | Rate | 2 nibbles | 0,200 | 200 |  |
| 00 00 03 | Spread | 1 byte | 0,100 | 50 |  |
| 00 00 04 | Bit Reduce | 1 byte | 0,12 | 0 |  |
| 00 00 05 | Attack | 2 nibbles | 0,255 | 0 |  |
| 00 00 07 | Hold Mode | 1 byte | 0,2 | 1 |  |
| 00 00 08 | Hold Time | 2 nibbles | 0,255 | 0 |  |
| 00 00 0A | Hold Step | 2 nibbles | 0,255 | 1 |  |
| 00 00 0C | Flt Type | 1 byte | 0,1 | 0 |  |
| 00 00 0D | Flt Cutoff | 2 nibbles | 0,255 | 255 |  |
| 00 00 0F | Flt Reso | 2 nibbles | 0,255 | 0 |  |
| 00 00 11 | Flt Attack | 2 nibbles | 0,255 | 0 |  |
| 00 00 13 | Flt Decay | 2 nibbles | 0,255 | 32 |  |
| 00 00 15 | Flt Env | 2 nibbles | 0,255 | 0 |  |
| 00 00 17 | Flt Velo | 2 nibbles | 0,255 | 0 |  |

End: 00 00 19

### instAcb

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Note | 1 byte | 0,127 | 60 |  |
| 00 00 01 | Color | 2 nibbles | 0,255 | 0 |  |
| 00 00 03 | VCO Env | 2 nibbles | 0,255 | 128 |  |
| 00 00 05 | VCO Attack | 2 nibbles | 0,255 | 3 |  |
| 00 00 07 | VCO Decay | 2 nibbles | 0,255 | 3 |  |
| 00 00 09 | MIX Osc | 2 nibbles | 0,255 | 172 |  |
| 00 00 0B | MIX Noise | 2 nibbles | 0,255 | 0 |  |
| 00 00 0D | HPF Cutoff | 2 nibbles | 0,255 | 0 |  |
| 00 00 0F | VCF Type | 1 byte | 0,5 | 1 |  |
| 00 00 10 | VCF Cutoff | 2 nibbles | 0,255 | 94 |  |
| 00 00 12 | VCF Reso | 2 nibbles | 0,255 | 128 |  |
| 00 00 14 | VCF Env | 2 nibbles | 0,255 | 220 |  |
| 00 00 16 | VCF Attack | 2 nibbles | 0,255 | 0 |  |
| 00 00 18 | VCF Decay | 2 nibbles | 0,255 | 36 |  |
| 00 00 1A | VCF Key | 2 nibbles | 0,255 | 128 |  |
| 00 00 1C | VCF Velo | 2 nibbles | 0,255 | 116 |  |
| 00 00 1E | VCA Attack | 2 nibbles | 0,255 | 0 |  |
| 00 00 20 | MOD Wave | 1 byte | 0,5 | 0 |  |
| 00 00 21 | MOD Rate | 2 nibbles | 0,255 | 116 |  |
| 00 00 23 | MOD Delay | 2 nibbles | 0,255 | 0 |  |
| 00 00 25 | MOD Vco | 2 nibbles | 0,255 | 128 |  |
| 00 00 27 | MOD Vcf | 2 nibbles | 0,255 | 128 |  |
| 00 00 29 | MOD Vca | 2 nibbles | 0,255 | 128 |  |
| 00 00 2B | MOD Trig | 1 byte | 0,1 | 1 |  |

End: 00 00 2C

### instFm

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Morph | 2 nibbles | 0,255 | 128 |  |
| 00 00 02 | FM Coarse | 1 byte | 0,48 | 24 |  |

End: 00 00 03

### instFmBd

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | FM Depth | 2 nibbles | 0,255 | 64 |  |
| 00 00 02 | FM Ratio | 2 nibbles | 0,255 | 19 |  |
| 00 00 04 | FM Decay | 2 nibbles | 0,255 | 100 |  |
| 00 00 06 | FM Feedback | 2 nibbles | 0,255 | 50 |  |
| 00 00 08 | Feedback | 2 nibbles | 0,255 | 0 |  |
| 00 00 0A | Color | 2 nibbles | 0,255 | 0 |  |
| 00 00 0C | HPF Cutoff | 2 nibbles | 0,255 | 0 |  |
| 00 00 0E | LPF Cutoff | 2 nibbles | 0,255 | 255 |  |
| 00 00 10 | LPF Reso | 2 nibbles | 0,255 | 0 |  |
| 00 00 12 | Pit Env | 2 nibbles | 0,255 | 200 |  |
| 00 00 14 | Pit Decay | 2 nibbles | 0,255 | 60 |  |
| 00 00 16 | Body | 2 nibbles | 0,255 | 10 |  |
| 00 00 18 | Click | 2 nibbles | 0,255 | 64 |  |

End: 00 00 1A

### instFmSd

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | FM Depth | 2 nibbles | 0,255 | 70 |  |
| 00 00 02 | FM Ratio | 2 nibbles | 0,255 | 4 |  |
| 00 00 04 | FM Decay | 2 nibbles | 0,255 | 40 |  |
| 00 00 06 | FM Feedback | 2 nibbles | 0,255 | 0 |  |
| 00 00 08 | Feedback | 2 nibbles | 0,255 | 0 |  |
| 00 00 0A | Color | 2 nibbles | 0,255 | 0 |  |
| 00 00 0C | HPF Cutoff | 2 nibbles | 0,255 | 153 |  |
| 00 00 0E | LPF Cutoff | 2 nibbles | 0,255 | 192 |  |
| 00 00 10 | LPF Reso | 2 nibbles | 0,255 | 5 |  |
| 00 00 12 | Pit Env | 2 nibbles | 0,255 | 170 |  |
| 00 00 14 | Pit Decay | 2 nibbles | 0,255 | 10 |  |
| 00 00 16 | Noise | 2 nibbles | 0,255 | 100 |  |

End: 00 00 18

### instFmTom

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | FM Depth | 2 nibbles | 0,255 | 0 |  |
| 00 00 02 | FM Freq | 2 nibbles | 0,255 | 80 |  |
| 00 00 04 | FM Decay | 2 nibbles | 0,255 | 255 |  |
| 00 00 06 | FM Feedback | 2 nibbles | 0,255 | 0 |  |
| 00 00 08 | Feedback | 2 nibbles | 0,255 | 0 |  |
| 00 00 0A | Color | 2 nibbles | 0,255 | 0 |  |
| 00 00 0C | HPF Cutoff | 2 nibbles | 0,255 | 151 |  |
| 00 00 0E | LPF Cutoff | 2 nibbles | 0,255 | 200 |  |
| 00 00 10 | LPF Reso | 2 nibbles | 0,255 | 0 |  |
| 00 00 12 | Pit Env | 2 nibbles | 0,255 | 208 |  |
| 00 00 14 | Pit Decay | 2 nibbles | 0,255 | 255 |  |
| 00 00 16 | Noise | 2 nibbles | 0,255 | 59 |  |

End: 00 00 18

### instFmCym

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | FM Depth | 2 nibbles | 0,255 | 255 |  |
| 00 00 02 | FM Ratio | 2 nibbles | 0,255 | 115 |  |
| 00 00 04 | FM Decay | 2 nibbles | 0,255 | 255 |  |
| 00 00 06 | FM Feedback | 2 nibbles | 0,255 | 128 |  |
| 00 00 08 | Feedback | 2 nibbles | 0,255 | 0 |  |
| 00 00 0A | Color | 2 nibbles | 0,255 | 0 |  |
| 00 00 0C | HPF Cutoff | 2 nibbles | 0,255 | 255 |  |
| 00 00 0E | LPF Cutoff | 2 nibbles | 0,255 | 200 |  |
| 00 00 10 | LPF Reso | 2 nibbles | 0,255 | 6 |  |

End: 00 00 12

### instFmHc

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | FM Depth | 2 nibbles | 0,255 | 255 |  |
| 00 00 02 | FM Ratio | 2 nibbles | 0,255 | 255 |  |
| 00 00 04 | FM Decay | 2 nibbles | 0,255 | 255 |  |
| 00 00 06 | FM Feedback | 2 nibbles | 0,255 | 255 |  |
| 00 00 08 | Feedback | 2 nibbles | 0,255 | 255 |  |
| 00 00 0A | Color | 2 nibbles | 0,255 | 255 |  |
| 00 00 0C | HPF Cutoff | 2 nibbles | 0,255 | 0 |  |
| 00 00 0E | LPF Cutoff | 2 nibbles | 0,255 | 255 |  |
| 00 00 10 | LPF Reso | 2 nibbles | 0,255 | 0 |  |
| 00 00 12 | Claps | 2 nibbles | 0,255 | 0 |  |
| 00 00 14 | Clap Intrvl | 2 nibbles | 0,255 | 0 |  |
| 00 00 16 | Nuance | 2 nibbles | 0,255 | 128 |  |

End: 00 00 18

### instFmPer

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | FM Depth | 2 nibbles | 0,255 | 0 |  |
| 00 00 02 | FM Ratio | 2 nibbles | 0,255 | 9 |  |
| 00 00 04 | FM Decay | 2 nibbles | 0,255 | 255 |  |
| 00 00 06 | FM Feedback | 2 nibbles | 0,255 | 0 |  |
| 00 00 08 | Feedback | 2 nibbles | 0,255 | 86 |  |
| 00 00 0A | Color | 2 nibbles | 0,255 | 0 |  |
| 00 00 0C | HPF Cutoff | 2 nibbles | 0,255 | 0 |  |
| 00 00 0E | LPF Cutoff | 2 nibbles | 0,255 | 255 |  |
| 00 00 10 | LPF Reso | 2 nibbles | 0,255 | 0 |  |
| 00 00 12 | Note | 1 byte | 0,127 | 60 |  |
| 00 00 13 | Pit Env | 2 nibbles | 0,255 | 128 |  |
| 00 00 15 | Pit Attack | 2 nibbles | 0,255 | 0 |  |
| 00 00 17 | Pit Decay | 2 nibbles | 0,255 | 4 |  |
| 00 00 19 | Hrm Level | 2 nibbles | 0,255 | 128 |  |
| 00 00 1B | Hrm Ratio | 2 nibbles | 0,255 | 60 |  |

End: 00 00 1D

### instFmRto

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Note | 1 byte | 0,127 | 60 |  |
| 00 00 01 | FM1 Depth | 2 nibbles | 0,255 | 0 |  |
| 00 00 03 | FM1 Ratio | 2 nibbles | 0,255 | 9 |  |
| 00 00 05 | FM1 Attack | 2 nibbles | 0,255 | 0 |  |
| 00 00 07 | FM1 Decay | 2 nibbles | 0,255 | 128 |  |
| 00 00 09 | FM1 Fbk | 2 nibbles | 0,255 | 0 |  |
| 00 00 0B | OSC2 Level | 2 nibbles | 0,255 | 0 |  |
| 00 00 0D | OSC2 Ratio | 2 nibbles | 0,255 | 19 |  |
| 00 00 0F | OSC2 Fbk | 2 nibbles | 0,255 | 0 |  |
| 00 00 11 | FM2 Depth | 2 nibbles | 0,255 | 0 |  |
| 00 00 13 | FM2 Ratio | 2 nibbles | 0,255 | 9 |  |
| 00 00 15 | FM2 Attack | 2 nibbles | 0,255 | 0 |  |
| 00 00 17 | FM2 Decay | 2 nibbles | 0,255 | 128 |  |
| 00 00 19 | FM2 Fbk | 2 nibbles | 0,255 | 0 |  |
| 00 00 1B | Feedback | 2 nibbles | 0,255 | 0 |  |
| 00 00 1D | Color | 2 nibbles | 0,255 | 0 |  |
| 00 00 1F | HPF Cutoff | 2 nibbles | 0,255 | 0 |  |
| 00 00 21 | LPF Cutoff | 2 nibbles | 0,255 | 255 |  |
| 00 00 23 | LPF Reso | 2 nibbles | 0,255 | 0 |  |
| 00 00 25 | Pit Env | 2 nibbles | 0,255 | 128 |  |
| 00 00 27 | Pit Attack | 2 nibbles | 0,255 | 0 |  |
| 00 00 29 | Pit Decay | 2 nibbles | 0,255 | 128 |  |

End: 00 00 2B

### instFmFre

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Note | 1 byte | 0,127 | 36 |  |
| 00 00 01 | FM1 Depth | 2 nibbles | 0,255 | 0 |  |
| 00 00 03 | FM1 Freq | 2 nibbles | 0,255 | 51 |  |
| 00 00 05 | FM1 Attack | 2 nibbles | 0,255 | 0 |  |
| 00 00 07 | FM1 Decay | 2 nibbles | 0,255 | 128 |  |
| 00 00 09 | FM1 Fbk | 2 nibbles | 0,255 | 0 |  |
| 00 00 0B | OSC2 Level | 2 nibbles | 0,255 | 0 |  |
| 00 00 0D | OSC2 Ratio | 2 nibbles | 0,255 | 19 |  |
| 00 00 0F | OSC2 Fbk | 2 nibbles | 0,255 | 0 |  |
| 00 00 11 | FM2 Depth | 2 nibbles | 0,255 | 0 |  |
| 00 00 13 | FM2 Freq | 2 nibbles | 0,255 | 10 |  |
| 00 00 15 | FM2 Attack | 2 nibbles | 0,255 | 0 |  |
| 00 00 17 | FM2 Decay | 2 nibbles | 0,255 | 128 |  |
| 00 00 19 | FM2 Fbk | 2 nibbles | 0,255 | 0 |  |
| 00 00 1B | Feedback | 2 nibbles | 0,255 | 0 |  |
| 00 00 1D | Color | 2 nibbles | 0,255 | 0 |  |
| 00 00 1F | HPF Cutoff | 2 nibbles | 0,255 | 0 |  |
| 00 00 21 | LPF Cutoff | 2 nibbles | 0,255 | 255 |  |
| 00 00 23 | LPF Reso | 2 nibbles | 0,255 | 0 |  |
| 00 00 25 | Pit Env | 2 nibbles | 0,255 | 128 |  |
| 00 00 27 | Pit Attack | 2 nibbles | 0,255 | 0 |  |
| 00 00 29 | Pit Decay | 2 nibbles | 0,255 | 128 |  |

End: 00 00 2B

### instFxComp

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Ctrl | 2 nibbles | 0,255 | 0 |  |
| 00 00 02 | Balance | 2 nibbles | 0,255 | 128 |  |
| 00 00 04 | Attack | 2 nibbles | 0,255 | 158 |  |
| 00 00 06 | Release | 2 nibbles | 0,255 | 49 |  |
| 00 00 08 | Thre | 1 byte | 0,40 | 8 |  |
| 00 00 09 | Gain | 1 byte | 0,80 | 47 |  |
| 00 00 0A | Ratio | 1 byte | 0,13 | 3 |  |
| 00 00 0B | Knee | 1 byte | 0,9 | 0 |  |

End: 00 00 0C

### instFxDrv

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Ctrl | 2 nibbles | 0,255 | 0 |  |
| 00 00 02 | Balance | 2 nibbles | 0,255 | 128 |  |
| 00 00 04 | Drive | 2 nibbles | 0,255 | 192 |  |
| 00 00 06 | Level | 2 nibbles | 0,255 | 45 |  |
| 00 00 08 | HpFreq | 2 nibbles | 0,255 | 64 |  |
| 00 00 0A | PreEqFreq | 2 nibbles | 0,255 | 128 |  |
| 00 00 0C | PreEqL | 2 nibbles | 0,255 | 214 |  |
| 00 00 0E | PreEqH | 2 nibbles | 0,255 | 174 |  |
| 00 00 10 | PostEqFreq | 2 nibbles | 0,255 | 128 |  |
| 00 00 12 | PostEqL | 2 nibbles | 0,255 | 214 |  |
| 00 00 14 | PostEqH | 2 nibbles | 0,255 | 214 |  |

End: 00 00 16

### instFxCr

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Ctrl | 2 nibbles | 0,255 | 0 |  |
| 00 00 02 | Balance | 2 nibbles | 0,255 | 128 |  |
| 00 00 04 | SampleRate | 2 nibbles | 0,255 | 255 |  |
| 00 00 06 | Filter | 2 nibbles | 0,255 | 128 |  |

End: 00 00 08

### instFxCmpd

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Ctrl | 2 nibbles | 0,255 | 0 |  |
| 00 00 02 | Balance | 2 nibbles | 0,255 | 128 |  |
| 00 00 04 | CmpBalance | 2 nibbles | 0,255 | 255 |  |
| 00 00 06 | DrvBalance | 2 nibbles | 0,255 | 255 |  |
| 00 00 08 | CmpAttack | 2 nibbles | 0,255 | 158 |  |
| 00 00 0A | CmpRelease | 2 nibbles | 0,255 | 49 |  |
| 00 00 0C | CmpThre | 1 byte | 0,40 | 8 |  |
| 00 00 0D | CmpGain | 1 byte | 0,80 | 47 |  |
| 00 00 0E | CmpRatio | 1 byte | 0,13 | 3 |  |
| 00 00 0F | CmpKnee | 1 byte | 0,9 | 0 |  |
| 00 00 10 | DrvDrive | 2 nibbles | 0,255 | 192 |  |
| 00 00 12 | DrvLevel | 2 nibbles | 0,255 | 45 |  |
| 00 00 14 | DrvHpF | 2 nibbles | 0,255 | 64 |  |
| 00 00 16 | DrvPreF | 2 nibbles | 0,255 | 128 |  |
| 00 00 18 | DrvPreL | 2 nibbles | 0,255 | 214 |  |
| 00 00 1A | DrvPreH | 2 nibbles | 0,255 | 174 |  |
| 00 00 1C | DrvPstF | 2 nibbles | 0,255 | 128 |  |
| 00 00 1E | DrvPstL | 2 nibbles | 0,255 | 214 |  |
| 00 00 20 | DrvPstH | 2 nibbles | 0,255 | 214 |  |

End: 00 00 22

### instFxEfa

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Ctrl | 2 nibbles | 0,255 | 0 |  |
| 00 00 02 | EnvDepth | 2 nibbles | 0,255 | 128 |  |
| 00 00 04 | Attack | 2 nibbles | 0,255 | 255 |  |
| 00 00 06 | Release | 2 nibbles | 0,255 | 0 |  |

End: 00 00 08

### instFxLpf

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Ctrl | 2 nibbles | 0,255 | 0 |  |
| 00 00 02 | Depth | 2 nibbles | 0,255 | 128 |  |
| 00 00 04 | Resonance | 2 nibbles | 0,255 | 128 |  |
| 00 00 06 | Type | 1 byte | 0,2 | 2 |  |
| 00 00 07 | Gain | 1 byte | 0,80 | 40 |  |
| 00 00 08 | Clipper | 1 byte | 0,1 | 1 |  |

End: 00 00 09

### instFxHpf

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Ctrl | 2 nibbles | 0,255 | 0 |  |
| 00 00 02 | Depth | 2 nibbles | 0,255 | 128 |  |
| 00 00 04 | Resonance | 2 nibbles | 0,255 | 128 |  |
| 00 00 06 | Type | 1 byte | 0,2 | 2 |  |
| 00 00 07 | Gain | 1 byte | 0,80 | 40 |  |
| 00 00 08 | Clipper | 1 byte | 0,1 | 1 |  |

End: 00 00 09

### instFxFlt

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Ctrl | 2 nibbles | 0,255 | 0 |  |
| 00 00 02 | Depth | 2 nibbles | 0,255 | 128 |  |
| 00 00 04 | Resonance | 2 nibbles | 0,255 | 128 |  |
| 00 00 06 | Type | 1 byte | 0,2 | 2 |  |
| 00 00 07 | Gain | 1 byte | 0,80 | 40 |  |
| 00 00 08 | Clipper | 1 byte | 0,1 | 1 |  |

End: 00 00 09

### instFxLbst

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Ctrl | 2 nibbles | 0,255 | 0 |  |
| 00 00 02 | Boost | 2 nibbles | 0,255 | 128 |  |
| 00 00 04 | Frequency | 2 nibbles | 0,255 | 128 |  |
| 00 00 06 | Gain | 1 byte | 0,80 | 40 |  |

End: 00 00 07

### instFxHbst

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Ctrl | 2 nibbles | 0,255 | 0 |  |
| 00 00 02 | Boost | 2 nibbles | 0,255 | 128 |  |
| 00 00 04 | Frequency | 2 nibbles | 0,255 | 128 |  |
| 00 00 06 | Gain | 1 byte | 0,80 | 40 |  |

End: 00 00 07

### instFxBst

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Ctrl | 2 nibbles | 0,255 | 0 |  |
| 00 00 02 | Boost | 2 nibbles | 0,255 | 128 |  |
| 00 00 04 | Frequency | 2 nibbles | 0,255 | 128 |  |
| 00 00 06 | Gain | 1 byte | 0,80 | 40 |  |

End: 00 00 07

### instFxIso

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Ctrl | 2 nibbles | 0,255 | 0 |  |
| 00 00 02 | Balance | 2 nibbles | 0,255 | 255 |  |
| 00 00 04 | Low | 2 nibbles | 0,255 | 0 |  |
| 00 00 06 | Mid | 2 nibbles | 0,255 | 255 |  |
| 00 00 08 | High | 2 nibbles | 0,255 | 0 |  |

End: 00 00 0A

### instFxThru

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Ctrl | 2 nibbles | 0,255 | 0 |  |

End: 00 00 02

### instFxSatu

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Ctrl | 2 nibbles | 0,255 | 0 |  |
| 00 00 02 | Drive | 1 byte | 0,48 | 11 |  |
| 00 00 03 | PreType | 1 byte | 0,4 | 0 |  |
| 00 00 04 | PreFreq | 2 nibbles | 0,255 | 65 |  |
| 00 00 06 | PreGain | 1 byte | 0,48 | 24 |  |
| 00 00 07 | Post1Type | 1 byte | 0,4 | 3 |  |
| 00 00 08 | Post1Freq | 2 nibbles | 0,255 | 88 |  |
| 00 00 0A | Post1Gain | 1 byte | 0,48 | 24 |  |
| 00 00 0B | Post2Type | 1 byte | 0,4 | 4 |  |
| 00 00 0C | Post2Freq | 2 nibbles | 0,255 | 203 |  |
| 00 00 0E | Post2Gain | 1 byte | 0,48 | 24 |  |
| 00 00 0F | Post3Type | 1 byte | 0,4 | 4 |  |
| 00 00 10 | Post3Freq | 2 nibbles | 0,255 | 149 |  |
| 00 00 12 | Post3Gain | 1 byte | 0,48 | 24 |  |
| 00 00 13 | Post3Q | 2 nibbles | 5,160 | 5 |  |
| 00 00 15 | Sense | 1 byte | 0,60 | 12 |  |
| 00 00 16 | PostGain | 1 byte | 0,60 | 48 |  |
| 00 00 17 | Balance | 2 nibbles | 0,255 | 255 |  |
| 00 00 19 | Level | 2 nibbles | 0,255 | 255 |  |

End: 00 00 1B

### instFxFreq

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Ctrl | 2 nibbles | 0,255 | 0 |  |
| 00 00 02 | Freq | 2 nibbles | 0,255 | 128 |  |
| 00 00 04 | Fine | 2 nibbles | 0,255 | 128 |  |
| 00 00 06 | Balance | 2 nibbles | 0,255 | 255 |  |

End: 00 00 08

### instFxRing

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Ctrl | 2 nibbles | 0,255 | 0 |  |
| 00 00 02 | Freq | 2 nibbles | 0,255 | 0 |  |
| 00 00 04 | Fine | 2 nibbles | 0,255 | 128 |  |
| 00 00 06 | Balance | 2 nibbles | 0,255 | 255 |  |

End: 00 00 08

### instFxSprd

| Offset | Name | Size | Range | Default | Shown |
|---|---|---|---|---|---|
| 00 00 00 | Ctrl | 2 nibbles | 0,255 | 0 |  |
| 00 00 02 | Rate | 2 nibbles | 0,255 | 128 |  |
| 00 00 04 | Mode | 1 byte | 0,1 | 0 |  |
| 00 00 05 | Balance | 2 nibbles | 0,255 | 255 |  |

End: 00 00 07

