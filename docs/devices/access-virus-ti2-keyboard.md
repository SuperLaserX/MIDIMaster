# Access Virus TI2 Keyboard

The TI2 editor with this name (`js/devices/defs/access-virus-ti2-keyboard.js` over `access-virus-ti2.js`); the editor itself:
`access-virus-ti2.md`; the evidence for this model: `access-virus-ti-models.md`.

**What was checked (2026-11-30, from the firmware):** the Software Suite 5.1.7 holds one TI2 OS image (`vti_2.bin`),
and its updater writes it to every TI2, Desktop, Keyboard or Polar (it picks the image by generation; the model
letter in the unit's serial number only names it). The user's TI2 Desktop runs that image (its code memory read by
request 3B equals `vti_2.bin` at all seven recorded places, including the build number at 0009-000A), and the host OS
has no model check (it never reads the device information block that holds the model letter). So the editor's
messages were checked on the same host OS code, on the TI2 Desktop (edit buffers, banks, stores, a remote template
write, each restored byte for byte). Keyboard and Polar add keys, wheels and pedals; their global settings are in the
shared description. Not checked on a Virus TI2 Keyboard (only a TI2 Desktop was connected).

## Name box

Single and multi names: 10 characters, printable ASCII (the name bytes as the editor keeps them, 20h-7Eh), sent with the whole single or multi as Send to Virus sends it (the editor has no checked message for one name character). Remote template name: 16 characters, printable ASCII, written with Write to the Virus (Rename template... removed). (generic/namefield.js; queue row 28, 2026-12-02.)

## Generator (queue row 60)

The Virus single's Generator settings (`virusSingleGenerator` in access-virus-ti2.js; see access-virus-ti2.md): the Single page's cards as parts, the labels, panel selections, output balance, Backup values and kept bytes left alone, the whole single once and then the changes when quicker. The same host OS code as the TI2 and the Snow, whose OS in the emulator takes the generated singles as sent (`node tools/virus/gen_check.mjs snow`).
