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
