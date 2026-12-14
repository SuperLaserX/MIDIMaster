# Access Virus KC

The Virus KC (2002, keyboard) runs the Virus C OS (the update readme: OS 6.5 for the Virus c, kc and
Indigo-2; the 6.6 flash dump prints "V I R U S    K C" when IRAM 75h is 1). Its editor is the Virus C's
(`js/devices/defs/access-virus-kc.js` over `access-virus-abc.js` and the C OS 6.6 tables): see
[access-virus-c.md](access-virus-c.md) and [access-virus-abc.md](access-virus-abc.md). The keyboard
settings of the global page (KEYBOARD, KEYBOARD MODE, KEYB MODWHEEL / PEDAL 1 / PEDAL 2 / PRESSURE /
VELOCITY menus) are the ones its OS offers. Not checked on a Virus KC (none was connected).

Emulator check (2026-11-30): the editor's messages run through the C 6.6 OS's own receiver in an emulator (validated in
an emulator of its OS, not on hardware); see [access-virus-abc.md](access-virus-abc.md), "Emulator check".

## Name box

Single and multi names: 10 characters, printable ASCII (the name bytes as the editor keeps them, 20h-7Eh), sent with the whole single or multi as Send to Virus sends it (the editor has no checked message for one name character). (generic/namefield.js; queue row 28, 2026-12-02.)

## Generator (queue row 60)

The Virus single's Generator settings (`virusSingleGenerator` in access-virus-ti2.js; see access-virus-abc.md): the Single page's cards as parts, the labels, panel selections, output balance, Backup values and kept bytes left alone, the whole single once and then the changes when quicker. Its OS is the one checked as `c66` (`node tools/virus/gen_check.mjs c66`: 11 generated singles whole and as the page sends them, read back equal).
