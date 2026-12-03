# Access Virus Indigo

The Virus Indigo (2002, keyboard) runs the Virus B OS 4.9 (its boot text "VIRUS Indigo"; the readme
names it with the b and kb). Its editor is the Virus b's (`js/devices/defs/access-virus-indigo.js`
over `access-virus-abc.js` and the B OS tables): see [access-virus-b.md](access-virus-b.md) and
[access-virus-abc.md](access-virus-abc.md). Not checked on an Indigo (none was connected). The
Indigo 2 runs the C OS (not done yet).

Emulator check (2026-11-30): the editor's messages run through the B 4.9 OS's own receiver in an emulator (validated in
an emulator of its OS, not on hardware); see [access-virus-abc.md](access-virus-abc.md), "Emulator check".

## Name box

Single and multi names: 10 characters, printable ASCII (the name bytes as the editor keeps them, 20h-7Eh), sent with the whole single or multi as Send to Virus sends it (the editor has no checked message for one name character). (generic/namefield.js; queue row 28, 2026-12-02.)
