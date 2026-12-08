# Prophet-600: handoff (2026-12-08)

Plan: intdocs/SEQUENTIAL_PLAN.md (model 4). Device doc: docs/devices/sequential-prophet-600.md.

## Done

- Editor `js/devices/defs/sequential-prophet-600.js` (`sequential-prophet600`), registered; levels.js FULL
  (2026-12-08): the program, the 100 slots, the sequencer memory named and shown on the Sequences page
  (`js/devices/defs/sequential-sequences-view.js`, MIDI file export / import, read back after sending).
- The generic editor got a `switch` control (a lit panel button for two options; js/core/ui/controls.js switchField),
  used for the Prophet-600's buttons; the SCI editors hide "Read names" (no names).
- Board model `Prophet600` in `tools/sequential/sixtrak_board.mjs` and `tools/sequential/check_p600.mjs` (all pass:
  `re/sequential/prophet-600/check.json`). Tests: `tests/sequential-prophet-600.test.js`.
- The Voices object shared by the Six-Trak / MAX / Multi-Trak got its translator (a performance of six parts), which
  the translator backlog test asked for.

## Board model notes (what the OS needs to boot in the emulator)

- ROM 0000-1FFF; RAM 2000-27FF (work, sequencer) and 3000-37FF (programs at 31C0, MIDI queues at 3100 / 3140).
- ACIA: status / receive E000 / E001, control / transmit 6000 / 6001 (as the Six-Trak).
- RST 38h: the 8253's counter 0 (control on port 3, counter on port 0, reloaded with 10000 by the handler).
- NMI: the ACIA's interrupt gated by port E bit 5; the handler writes 0 then 0x20 there so a request still pending
  makes a new edge. Without the gate a byte received while one was being sent stalls the transmitter.
- Port 9 inputs: bit 2 the tuning counter (a square wave), bit 3 the pot comparator, bit 4 low (high repeats the tuning
  of voice 1 forever: a calibration loop), bits 4-5 = 01 sends the NMI to 0x5300 and bits 3-5 = 011 the reset to
  0x5000 (expansion code), so the idle value is 0xEB plus the square wave.
- Port A (the switch matrix, the row on port 8) idle at 0; 0xFF means every switch pressed.
- DAC at 4000 / 4001 (writes), the ADC by successive approximation (0x0617) on port 9 bit 3.

- Emulator fixes found on the way: the Z80 core counts maskable interrupts apart (`cpu.irqs`), because an NMI taken
  while the timer's request waited used to clear it for good (the Prophet-600's timer stopped during long SysEx);
  the board model can take bytes slower (`byteT`) and waits for the OS's input ring to drain (`rxPending`).

## Next

1. The Sequences page for the Six-Trak, MAX and Multi-Trak (the page takes a codec: parse / build / request /
   frames; their formats: the Six-Trak's notes in its handoff, the Multi-Trak's and MAX's to read from their ROMs),
   then mark the three FULL; the `switch` control for their On / Off parameters.
2. GliGli firmware 2.0 (a separate device entry or a firmware switch): preset format from `storage.c` (version 8,
   `storage_export` / `storage_import`), messages from `midi.c` / `synth.h`; the sources are in
   `re/sequential/prophet-600/gligli/` (more files of github.com/gligli/p600fw `common/` may be needed).
3. Then the plan's model 5, the Prophet VS.
