# Dave Smith Instruments Tetra

Four-voice analog desktop synth (2009): four Mopho-type voices (two oscillators with sub-oscillators, the Curtis
low-pass, three envelopes, four LFOs, a four-track 16-step sequencer per program), feedback instead of the Mopho's
audio input. Programs have two layers (Stack / Split); combos put a program on each of the four voices; Multi Mode
plays the voices on four MIDI channels. Editor: `js/devices/defs/dsi-tetra.js` (catalog id `sequential-tetra`),
shared parts in `dsi-common.js`. No unit: checked by running its own OS in an emulator, not on hardware.

## Sources

- The OS update `z:\firmwares\Sequential\Tetra\Tetra_OS_M1.5_V1.2.zip`: `Tetra_Main_1.5.syx` and
  `Tetra_Voice_1.2.syx`, each one SysEx message `F0 01 26 6D/6E` with 128 blocks of 1024 bytes, each block packed on
  its own (1171 bytes) and a 2-byte tail. Unpacked (`tools/sequential/check_dsi_tables.mjs unpackOs`), the Main OS is
  a PIC32 (MIPS32) image at 0x9D000000 ("TETRA Main1.5", its own crt0 at 0x9D01D020: gp 0xA0008020); the Voice OS is
  encrypted. Ghidra project and listings in `re/sequential/tetra/` (`tetra.lst`, `crt0.lst`).
- The Tetra Operation Manual 1.0 (MIDI chapter). Where it and the OS differ, the OS is followed (below).

## MIDI (the dispatcher 0x9D00C6F4, its jump table 0x9D01C14C)

| Message | Meaning |
|---|---|
| `F0 01 26 05 bb pp F7` | request program pp of bank bb (0-3) |
| `F0 01 26 06 F7` | request the program edit buffer |
| `F0 01 26 0E F7` | request the globals |
| `F0 01 26 21 cc F7` / `38 xx F7` | request combo cc / the combo edit buffer (xx not read) |
| `F0 01 26 02 bb pp <439> F7` | a program (384 bytes packed): stored into bank bb, program pp |
| `F0 01 26 03 <439> F7` | the program edit buffer |
| `F0 01 26 22 cc <1171> F7` / `37 <1171> F7` | a combo (1024 bytes packed) / the combo edit buffer |
| `F0 01 26 0F <40 nibbles> F7` | the globals reply: 20 values, low nibble first (the manual: 10); not taken when received |
| NRPN 0-183 / 200-383 | program layer A / B (99, 98, 6, 38; the OS applies the value at both 6 and 38) |
| NRPN 512 + 256 p + n | combo part p, program NRPN n; taken only in Combo mode (the OS's mode byte, bit 1) |
| NRPN 384-411 | globals (map 0x9D019560: NRPN - 384 -> index; 391, Parameter Receive, is ignored) |

The OS also reads Mopho (`F0 01 25`) and Prophet '08 (`F0 01 23 / 24`) program messages through import tables
(0x9D0197A4; the NRPN map), which the Mopho and Prophet '08 editors are checked against.

## The program (384 bytes)

Layer A is bytes 0-199 (the name at 184-199), layer B bytes 200-383 (no name). The OS's maps: byte -> NRPN at
0x9D0196DC, NRPN -> byte at 0x9D019934, the range of each byte at 0x9D019AC4. Byte order differs from the NRPN order
(e.g. byte 5 is Sub Osc 1 = NRPN 114); layer B's NRPN is A's + 200. Where the 1.0 manual differs:

- NRPN 95 is Unison Mode (byte 93) and 96 Key Assign (byte 94); the manual's program table swaps them, its combo table
  does not.
- 15 arpeggiator modes (Up ... 3 Oct Random; the manual: 4); destinations 0-47; sequence tracks 2 and 4 add 48
  "Seq 1 / Seq 3 Slew"; split point and Push It note reach 120 (C10).
- Bytes 115, 116, 118, 119 have range 0 (unused). The split point, keyboard mode, the four assignable knobs and the
  editor byte are layer A's; layer B's copies are kept as read (the OS reads the keyboard mode at 0xA0001358, layer
  A, only).

Value texts are the OS's display strings (LFO sync as cycle lengths "32 steps" ... "1/16 step", clock divide, the
modes, destinations, sources).

## Combos (1024 bytes)

Four parts of 256 bytes, each a layer-A program (bytes 0-199; 200-255 unused); the OS's combo buffer at 0xA0000410
holds part p's byte b at 256 p + b. Part 1's name is the combo's ("Edit Combo Name"), parts 2-4 keep part names
("Edit Part Name", 0x9D004748). Parts 2-4 take no Unison On, Arpeggiator Mode / On, assignable knobs or editor byte
(0x9D011D10); no part has a split point or keyboard mode; Unison Mode is not taken as an NRPN in a combo.

## Globals (20 words at 0xA000189C, in the Global menu's order)

Transpose, Fine Tune, MIDI Channel, Clock (Internal, V1 Master, MIDI Out, MIDI In, MIDI In / Out), Parameter Send,
Parameter Receive, MIDI Controllers, MIDI SysEx, MIDI Out Select, Poly Chain (Off, Out 1, Out 4, Out 8, Out 12, In
End, In / Out 4, In / Out 8), Multi Mode, Local Control, Mode Lock (Off, Program, Combo; no NRPN), Audio Out (Stereo,
Mono, Quad, Quad LR34), Pot Mode, Balance Voice 1-4 (-14..+14; NRPN 403, 408-410), MIDI Program Change (Enable,
Disable; NRPN 411). Maxima at 0x9D0195E8, value texts from the display routine 0x9D0036B8.

## Editor

- Program page in six tabs (A / B: Voice, Modulation, Sequencer), the sequencers as step grids, the name box; every
  change sent as its NRPN. Switching layer A's arpeggiator on switches its gated sequencer off and back (as the OS
  does). 4 banks x 128 slots with Edit, Store, Play (CC 32 + program change).
- Combo page (twelve tabs: Part 1-4 x Voice / Modulation / Sequencer), combo and part name boxes, the MIDI channels
  page for Multi Mode (part n on the global channel + n - 1), 128 combo slots.
- Global page: the 20 globals, each change as its NRPN.
- Translators (family `dsi-tetra`): programs and combos (the whole data in `extra`).

## Checked in an emulator of its own OS (no unit)

`tools/sequential/tetra_emu.py` runs the Main OS in unicorn from its crt0 state (gp, .data, .bss), sets the globals
the MIDI code reads, puts bytes into the MIDI ring as the UART interrupt does (0x9D016EB0) and steps the parser
(0x9D00B688); bytes leave through 0x9D010658 / 0x9D0106BC / 0x9D0105A0. `node tools/sequential/check_tetra.mjs`:

- a random program sent to the edit buffer is the OS's buffer word for word, and 06 answers with the editor's own
  message; the same for a combo (37 / 38);
- each of the 353 program and 684 combo NRPNs, and the name characters, changes only its own byte to the value sent
  (layer A's arpeggiator / gated sequencer exclusion included);
- the globals reply decodes to the OS's words; each of the 19 global NRPNs changes only its own word (391 ignored);
- program and combo requests are answered in the editor's framing.

`tools/sequential/check_dsi_tables.mjs` holds the three DSI editors to the OS's tables. Results:
`re/sequential/tetra/check_os.json`, `check.json`; both run in `tests/dsi.test.js` when the OS is in `re/`.

## Open

- Stored programs and combos live in memory outside the PIC32 (not modelled): stores are checked by their framing.
- A hardware check when a Tetra is connected.
