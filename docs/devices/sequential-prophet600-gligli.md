# Prophet-600 with GliGli's firmware 2.0

GliGli's replacement OS for the Sequential Circuits Prophet-600 (2014): a Teensy++ 2.0 (AT90USB1286, AVR) in the
Z80 socket drives the synth's own hardware. It has its own presets and messages, so it has its own editor beside the
original OS's (`sequential-prophet600`, docs/devices/sequential-prophet-600.md). Editor:
`js/devices/defs/sequential-prophet-600-gligli.js` (catalog id `sequential-prophet600-gligli`; the SCI factory
programs in `sequential-prophet-600-gligli-factory.js`). No unit: checked by running the zip's own hex on an AVR
emulator (below), not on hardware.

## Sources

- `z:\firmwares\Sequential Circuits_Prophet_600 (gligli V 2.0).zip`, copied to `re/sequential/prophet-600/gligli-fw/zip/`
  and extracted to `gligli-fw/x/`: `p600firmware_stable_2_0.hex` (the Teensy image, 2014-06-01 09:41),
  `p600firmware_stable_2_0.syx` (the same as firmware update pages), the 2.0 manual (PDF; its text in
  `gligli-fw/work/manual.txt`), `Prophet600OriginalFactoryPatches.syx` (the 100 SCI programs, 1997) and the Readme
  ("Stable 2.0").
- The source: github.com/gligli/p600fw cloned to `re/sequential/prophet-600/p600fw-src/`, the 2.0 release checked out
  in `re/sequential/prophet-600/p600fw-2.0/` (commit 3d91987 "preparing 2.00 release", 2014-06-01 09:42, which set
  `RELEASE "Ver 2.00"`). The hex is that build: it shows "GliGli's P600 upgrade Ver 2.00", holds ui.c's screen texts
  in ui.c's order (0xD891-0xDA6D), and everything run against it behaves as that source says (storage version 3, the
  controller map, the importer's quirks).
- Not covered: the later community releases (v2022-2 and on: storage version 8, preset names, patch dump requests
  `F0 00 61 16 02`, an external EEPROM). They are other OSes; `re/sequential/prophet-600/gligli/` holds copies of that
  later source.

## Messages (midi.c, synth.c, ui.c)

Received:

| Message | What the 2.0 OS does |
|---|---|
| `F0 00 61 16 01 <data> F7` | Stores a preset: the data is groups of 5 (4 bytes as their low 7 bits, then a byte of their top bits, bit 0 = the first), decoded to the preset number then the page's bytes; written to that flash page, the rest of the page zero. No range check: numbers 100-223 write those pages too (219 is the manual preset, 220-221 the settings) |
| `F0 01 02 pp <32 nibbles> F7` | An original Prophet-600 program, imported into preset pp (0-99) by import.c (below) |
| CC 16-45 / 80-109 | Preset mode only: continuous parameter 0-29, coarse = bits 9-15, fine = bits 2-8 (bits 0-1 cleared) |
| CC 48-72 | Preset mode only: stepped parameter 0-24 = value >> (7 - its bits) |
| CC 0 = 0 / 1 | Manual / preset mode (saves the settings, loads the preset); CC 1 the mod wheel |
| Program change 0-99 | Preset mode only: loads the preset and saves its number in the settings; ignored for the preset playing and for an empty slot |
| Note on / off, bend | Notes from MIDI note 24 (key 0); on the receive channel (omni by default) |
| Clock, Start | With Sync = MIDI: clock and restart for the arpeggiator |
| `F0 00 61 16 6B ...` | Firmware pages, taken only by the updater at power-on with From Tape + To Tape held (not an editor object) |

Sent: notes (+24), bend and CC 1 on the send channel; every stored preset as `F0 00 61 16 01` messages when From
Tape + 6 is pressed ("presets dumped"). The 2.0 OS answers no request: nothing sends a single preset, the sound
playing or the settings.

## The preset (a 256-byte flash page; storage.c, version 3)

| Offset | Bytes | Fields |
|---|---|---|
| 0 | 4 | the mark A5 16 61 00 (STORAGE_MAGIC): a page without it is an empty slot |
| 4 | 1 | the storage version (3; 1 and 2 load too) |
| 5 | 50 | continuous 0-24, 16 bits little-endian: Osc A Frequency, A Level (the Mixer knob), A Pulse Width, Osc B Frequency, B Level (the Glide knob), B Pulse Width, B Fine, Cutoff, Resonance, Filter Envelope Amount, filter Release / Sustain / Decay / Attack, amplifier Release / Sustain / Decay / Attack, Poly-Mod Filter Env, Poly-Mod Osc B, LFO Frequency, LFO Amount, Glide ("glide"), Amp Velocity ("amp Velo"), Filter Velocity ("fil Velo") |
| 55 | 23 | stepped 0-22, a byte each: A Saw, A Tri, A Square, B Saw, B Tri, B Square, Sync, Poly-Mod Freq A, Poly-Mod Filter, LFO Shape (0-5), LFO Range, LFO destinations (bits: 0 Freq, 1 Filter, 2 VCA, 3 PW, 4 only A, 5 only B), keyboard tracking (bit 0 half, bit 1 full), filter env exponential, filter env slow, amp env exponential, amp env slow, Unison, Priority, Bend Range (semitones), Bend Target, Mod Wheel Range (the wheel shifted right by it), Osc Pitch Mode |
| 78 | 10 | continuous 25-29: Mod Delay, Vibrato Speed, Vibrato Amount, Unison Detune, Arpeggiator Speed |
| 88 | 2 | stepped 23-24: Mod Wheel Target, Vibrato Target |
| 90 | 6 | the chord Unison plays: semitones above the root (the root always played as 0), 255 = none; all 255 = plain unison |
| 96 | 160 | zero (the loader reads 96 bytes) |

The stepped parameters' widths (steppedParametersBits) are the controllers' ranges: 1, 1, 1, 1, 1, 1, 1, 1, 1, 3, 2,
6, 2, 1, 1, 1, 1, 1, 2, 4, 2, 3, 2, 1, 2.

Names: none. The edit buffer (struct preset_s at RAM 0x0B88 in the hex: stepped[25], continuous[30], chord[6]) is the
loaded page plus the panel and controller changes; it is never sent.

### Screen texts

The unit shows a two-digit 7-segment display and lamps. A knob's value is shown as value >> 8 (0-255: the last two
digits, the dot steady for 100-199 and blinking for 200-255); the editor shows that number with hundredths after it
(65535 = "255.99"). The keypad's additional parameters (keypad 0-9, first then second press; To Tape lit in preset
mode) scroll "<name> = <value>" with ui.c's texts, which the editor's option lists follow:

| Keypad | First press | Second press |
|---|---|---|
| 0 | speed (Arpeggiator Speed) | speed |
| 1 | lfo shape = pulse-tri / rand-sin / noise-saw (the Shape switch picks the word) | lfo tgt = ab / a / b |
| 2 | Vib spd | lfo range = low / high |
| 3 | Vib amt | mod range = min (5) / low (3) / high (1) / full (0) |
| 4 | mod delay | mod tgt = lfo / Vib |
| 5 | amp shape = fast-exp / fast-lin / slo-exp / slo-lin | fil shape = the same |
| 6 | bend tgt = off / Vco / Vcf / Vol | bend range = 2nd / 3rd / 5th / Oct (2, 3, 5, 12) |
| 7 | glide | prio = last / low / high |
| 8 | detune | pitch = free / semitone / octaVe |
| 9 | amp Velo | fil Velo |

Values only a controller or a stored page can set have no text: the display shows the name and nothing after "="
(checked for LFO range 2, priority 3, bend range 7, mod range 2, LFO shape 6); the editor names them "n (no text)".
The Vibrato Target has no keypad parameter and the 2.0 OS never reads it (the hex reads 0x0BA0 only in the saver at
0x472A and writes it only in the loader at 0x4018; the controller handler writes it by index); the LFO destinations'
bit 2 (mtVCA) is read nowhere in the 2.0 source. Both are shown as stored values with that note.

## Found by running the hex

- Storing writes flash with interrupts off (an erase and a write of 3.7-4.5 ms each), so the bytes arriving meanwhile
  are lost: back to back, every other preset message is lost; 12 ms after each F7 is the least that lands all (at
  4.5 ms a step). The editor waits the message's time on the wire + 20 ms (`gapAfter`) plus `minGap`.
- A program change and CC 0 save the settings (two pages, about 18 ms with interrupts off): a burst sent right after
  loses bytes; the editor waits 40 ms after them, and its Send carries no CC 0.
- The importer of original programs, as compiled, writes the version 1 fields over a copy of the sound playing (gcc
  dropped the uninitialised local of import.c), so mod delay, vibrato, detune, arpeggiator speed, wheel target,
  vibrato target and the chord come from the sound playing. It also puts the original's LFO > PW on the filter bit and
  LFO > Filter on the unused VCA bit, and scales the LFO amount by 16 (0-496: under the dead zone of 512, so no LFO).
  The editor's own conversion (the default) keeps each destination on its own switch, scales the amount to the
  knob's range and takes the missing fields from the basic patch; "Sent as original programs" lets the unit import
  them its way. `unitImport()` models the unit's result exactly (all 100 factory programs checked).
- The dump sends whole chunks of 4 from a buffer the previous message used: after a preset's last byte that is not
  zero, up to 3 stale bytes travel too, and sending the dump back stores them. A plain unison preset (the chord all
  0) picks up the previous preset's wheel target, vibrato target and chord root so (checked; the root is played as 0
  anyway). The editor reads what the unit sends, as the unit would store it.
- Keyboard Full and Half both on track as Full.
- A version 1 page loads with the priority and chord set to their defaults and the other version 2 fields kept from
  the sound playing.
- Program change is ignored for the preset playing: to hear a preset stored over the one playing, select another
  first. Controllers are ignored in manual mode.

## Settings (not over MIDI)

The settings record (pages 220-221: the tuning table of 8 octaves x 18 CVs, preset number, bender centre, preset
mode, receive channel (omni), send channel, voice mask, sync mode) is set on the panel only (From Tape + 1-8:
"omni recv", "ch1 send", "bender calibrated", "Vc1", "Vc1 off" / "Vc1 on", "presets dumped", the basic patch, "Int sync" /
"Midi sync" / "tape sync") and never sent. Over MIDI only the mode (CC 0) and the preset number (program change)
reach it; a store message numbered 220 or 221 would overwrite the tuning table, so the editor never numbers one over
99. There is therefore no settings object. The manual preset (page 219) is kept for manual mode, where the panel's
knobs and switches override it; it is never sent either.

## Editor

- Preset page: the panel's sections (Poly-Mod, LFO, Oscillator A / B, Filter, both envelopes, Glide / Unison) and the
  keypad's (Vibrato, Wheels, Velocity, Keyboard, Arpeggiator), the chord as typed values, the stored format read-only;
  the panel's buttons as lit switches, the knobs as knobs. Every change goes out as its controllers (preset mode).
- Send: every parameter but the chord as controllers (85, back to back: the OS keeps up). Preset mode / Manual mode
  (CC 0). Import original programs (.syx with F0 01 02) and Store the SCI factory set (the zip's 100 programs), either
  converted by the editor or sent as original programs, into their own numbers or from a chosen preset.
- Presets 00-99: Edit waits for the unit's dump (From Tape + 6) and keeps it for 10 minutes; Store writes the preset;
  Play sends its program change. Export / import .syx (a preset message, number 99; original programs are converted).
- Branch Library: the complete dump is started on the unit (`panelDump`: From Tape + 6). Head Library: presets
  recognised, listed and sent back paced; translator family `sequential-prophet-600-gligli` (exact within the family;
  the original editor's programs converted as above; other synths by the shared model). Demo mode: a simulated unit
  with 40 converted factory programs, whose dump arrives when Edit waits for it.

## Checked in an emulator of the firmware (no unit)

`tools/sequential/avr_core.mjs` (an AVR core: the AT90USB1286's instruction set, 16-bit PC, RAMPZ / ELPM / SPM) and
`tools/sequential/p600g_board.mjs` (the Teensy's bit-banged Z80 bus decoded as the Prophet-600 sees it: A0-A7 and
A13-A15, the 6850 on NMI = INT4 gated by port 0E bit 5, the switch matrix and display on ports 08 / 09 / 0A, the pot
multiplexer and comparator against the 14-bit DAC, the sample-and-holds on port 0D, the gates on 0B, timer 0 at
2 kHz, the flash pages written by SPM through the HalfKay bootloader's "SPM; RET" at 0x1FE4A, put there since the
bootloader is not in the hex). The settings pages are seeded as a tuned unit's (tuner_init's theoretical table) so
the power-on tuning, whose hardware is not modelled, is skipped.

`node tools/sequential/check_p600g.mjs` (results `re/sequential/prophet-600/gligli-check.json`, about 90 s): all as
the OS.

| Part | What |
|---|---|
| boot | the welcome text in RAM and on the segments; the keypad texts in the hex; the edit buffer found at 0x0B88 |
| store | 20 presets (the basic patch, converted factory programs, random ones, raw bytes) land in their pages byte for byte |
| load | a program change unpacks each into the edit buffer as the editor's fields |
| dump | From Tape + 6 sends the 20 stored presets and no others, each decoding to its page; "presets dumped" |
| cc | 279 controller edits of every parameter and value set exactly that field; none in manual mode |
| send | the editor's Send leaves the edit buffer equal to the preset (but the chord and bits 0-1) |
| originals | the 100 factory programs sent as F0 01 02: each page = `unitImport()` over the sound playing; the editor's conversion differs only in the LFO destinations and amount |
| pacing | back to back 6 of 20 land, paced 20 of 20; 12 ms after an F7 is the least; a burst after a program change loses bytes, alone it lands |
| texts | 75 displays: every keypad parameter and every value with text = the editor's table; knob values' digits and dot |
| modes | CC 0 1 / 0 (Preset lamp, settings saved); program change loads, saves the number, ignored for the one playing, an empty slot and in manual mode |
| versions | a version 1 page; pages over 99 written as numbered |
| quirks | tracking with both switches; no-text values; the stale bytes of a unison preset's dump |
| play | a MIDI note plays a voice (amplifier CV); a panel key goes out as a MIDI note + 24 |

`tests/sequential-prophet-600-gligli.test.js` covers the layout (against storage.c and ui.c when the source is
present), the messages, controllers, texts, both conversions (with the page the hex stores for factory program 0),
the translator, the demo and the hooks, and runs a short store / load / controller / import check on the emulator
when the hex is present.

## Open

- A hardware check when a Prophet-600 with GliGli's 2.0 is connected (the store pacing in particular).
- Conveniences: writing the manual preset (page 219); sending firmware updates (the updater's pages).
- No custom wavetables or samples.
