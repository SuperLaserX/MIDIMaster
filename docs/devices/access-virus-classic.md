# Access Virus Classic

The Virus Classic (2004) has the Virus B's engine and its own OS build, 4.9 x061 (26.03.04, boot
text "VIRUS CLASSIC"), from the update `Virus_Classic490x061_INT.zip` (first MIDI file decoded with
`re/virus/old/osupd.py`). That build is the B OS 4.9's code with everything from 2A3C on moved by
-44h; its tables were read the same way (`python -I tools/virus/abc_tables.py extract classic ...`,
then `js classic ...` -> `js/devices/defs/access-virus-classic-os.js`). Its editor:
`js/devices/defs/access-virus-classic.js`; details in [access-virus-b.md](access-virus-b.md) and
[access-virus-abc.md](access-virus-abc.md). Not checked on a Classic (none was connected).

Emulator check (2026-11-30): the editor's messages run through the Classic 4.9 x061 OS's own receiver in an emulator (validated in
an emulator of its OS, not on hardware); see [access-virus-abc.md](access-virus-abc.md), "Emulator check".

## Name box

Single and multi names: 10 characters, printable ASCII (the name bytes as the editor keeps them, 20h-7Eh), sent with the whole single or multi as Send to Virus sends it (the editor has no checked message for one name character). (generic/namefield.js; queue row 28, 2026-12-02.)

## Generator (queue row 60)

The Virus single's Generator settings (`virusSingleGenerator` in access-virus-ti2.js; see access-virus-abc.md): the Single page's cards as parts, the labels, panel selections, output balance, Backup values and kept bytes left alone, the whole single once and then the changes when quicker. Checked in the emulator of its host OS (`node tools/virus/gen_check.mjs classic`): 11 generated singles (random, mix, mutate, patch maker, four morph steps, a pad move) sent whole, then each as the page sends it after the one before: the edit buffer read back equal after each.
