# Access Virus TI Keyboard

The TI2 editor with this name (`js/devices/defs/access-virus-ti-keyboard.js` over `access-virus-ti2.js`); the editor itself:
`access-virus-ti2.md`; the evidence for this model: `access-virus-ti-models.md`.

**What was checked (2026-11-30, from the firmware):** the Software Suite 5.1.7's updater writes the first TI's image
(`vti.bin`) to every first TI, Desktop, Keyboard or Polar (it picks the image by generation, not by model). Its host
OS equals the TI2's (`vti_2.bin`) byte for byte except 000A, the low byte of the OS build number (263 here, 261 in
the TI2 image), which the updater reads and the host OS never addresses; the DSP and USB controller code are
identical. So the editor's messages were checked on the same host OS code, on the user's TI2 Desktop. The OS tables
re-extracted from `vti.bin` equal the TI2's. Its ROM banks: A-S the first TI factory sounds (format 8, the Suite's
`BackupTIROMA`-`S` byte for byte), T-Z 128 singles named "Empty" each; the start-up count gives 26 ROM banks as on
the TI2. The editor converts format 8 as the TI2 unit did for three of these sounds (recorded). Not checked on a
Virus TI Keyboard (only a TI2 Desktop was connected).

## Firmware references from the editor's former page texts

The page texts were rewritten in plain language (2026-11-27); these details they held are kept here.

- The model: its OS image (vti.bin, Software Suite 5.1.7) has the TI2 host code except one byte (000A: 07, in the TI2 image 05), the same DSP code and its own ROM banks (the first TI factory sounds, format 8, shown converted as the OS plays them). Not checked on this model: only a TI2 Desktop was connected.

## Name box

Single and multi names: 10 characters, printable ASCII (the name bytes as the editor keeps them, 20h-7Eh), sent with the whole single or multi as Send to Virus sends it (the editor has no checked message for one name character). Remote template name: 16 characters, printable ASCII, written with Write to the Virus (Rename template... removed). (generic/namefield.js; queue row 28, 2026-12-02.)

## Generator (queue row 60)

The Virus single's Generator settings (`virusSingleGenerator` in access-virus-ti2.js; see access-virus-ti2.md): the Single page's cards as parts, the labels, panel selections, output balance, Backup values and kept bytes left alone, the whole single once and then the changes when quicker. The same host OS code as the TI2 and the Snow, whose OS in the emulator takes the generated singles as sent (`node tools/virus/gen_check.mjs snow`).
