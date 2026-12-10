# Sequential Circuits Split-Eight (verdict: firmware wanted)

The Split-Eight (Model 608, 1985; "Split-8"; built in Japan): eight voices on Curtis CEM3394 chips (the chip of the
Six-Trak, MAX and Multi-Trak), one oscillator a voice, bi-timbral (two programs linked as a split or a layer, each side
on its own MIDI channel), 64 programs, a cassette interface (one jack doubles as the footswitch input), MIDI in / out
(modes 1 and 3, program change, wheels, MIDI off). Catalog / researched id `sequential-split-eight` (researched.js: no
firmware). Queue row 53.

## Verdict

**No editor yet: its OS is not in the collection and was not found online.** It is most likely the Six-Trak / MAX /
Multi-Trak's Z80 platform (same voice chip; the Wikipedia article groups the four as "built around" the CEM3394 with a
Z80), so with its ROM an editor would follow `sequential-six-trak.js` / `sequential-multi-trak.js` and the board model
in `tools/sequential/sixtrak_board.mjs`.

A document-only editor is not possible either: the owner's manual gives the MIDI features but, as the Wikipedia article
on the Split-8 notes, "does not indicate what the request bytes are, nor is there a byte-map of the sysex data". What is
known: the program dump starts from "MIDI Expand" mode and is 2240 bytes, "a string of single-patch packets" (64 x 35
bytes), so single programs load; sent all at once the unit "sporadically 'loses' some patches" ("a 50 millisecond delay
is adequate" between packets). That is not enough to name a single byte.

**Proposed levels.js / FIRMWARE_WANTED**: no editor, so no levels.js entry; the device stays a researched model with
firmware wanted. Entry for `intdocs/FIRMWARE_WANTED.md` (main):

> Sequential Circuits Split-Eight (Model 608, 1985): the OS EPROM(s) of its CPU board (a Z80 like the Six-Trak / MAX
> / Multi-Trak; any version) and, if possible, the owner's manual page on MIDI Expand. Not in the collection; not on
> archive.org, DBWBP's ROM archive or the usual forums (2026-12-10). Leads: Wine Country Sequential (sells Split-8
> parts, owner's manuals, service schematics and the factory sounds on cassette: a service ROM may be among their
> parts), owners on Gearspace (a thread asks for the factory patch list), MAME (no driver yet). A dump of its
> 2240-byte program SysEx (or a factory tape) would help check an editor built from the ROM.

## What would change the verdict

- The OS ROM: build the editor to FULL as the Six-Trak / Multi-Trak were (their Z80 board model and sequence checks),
  the program layout and the SysEx from the code, names from its display texts and the manual.
- A published byte map of the program packet (e.g. from Opcode Galaxy's Split-8 module, which supported it): a
  document-only editor could then be considered, held as "Firmware Needed".

## Searched (2026-12-10)

- `z:\firmwares`: nothing for the Split-Eight.
- Web: "Split-8 / Split-Eight ROM, EPROM, firmware", "Split-8 sysex", manuals: manualmachine.com / manuals.online /
  manualshive.com host the owner's manual behind bot checks (403 / Anubis); an archive.org item labelled as its manual
  (`manualsonline-id-f2cb3224-...`) is a Roland SH-01 MIDI implementation; Wikipedia's article (en.wikipedia.org/wiki/
  Split-8) for the facts above. Downloads were kept in `re/sequential/split-eight/dl/` (nothing of the Split-Eight).
