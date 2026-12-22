// Devices added to the firmware collection after js/devices/catalog-data.js was generated
// (tools/firmware/catalog.py). Kept here by hand until the catalog is rebuilt from the new archives;
// an id that the generated catalog also has is ignored here.
//
// CATALOG_FIXES corrects fields of generated entries that the firmware scan got wrong (applied to the
// generated entries when this module loads, so they hold after the catalog is rebuilt).

import { CATALOG as GENERATED } from './catalog-data.js';

export const CATALOG_FIXES = {
  // the scan found MIDI strings only ("Y?"); the v1.02 firmware's MIDI receiver and dumps are mapped
  // (docs/devices/viscount-efx10.md)
  'viscount-efx10': { midi: 'Y' },
  // the scan guessed a 6800 / 6502: the MAIN ROM is Z80 code, the Final processor a Z8002 (docs/devices/sequential-prophet-t8.md)
  'sequential-prophett8': { cpu: ['Z80', 'Z8002'] },
};
for (const c of GENERATED) if (CATALOG_FIXES[c.id]) Object.assign(c, CATALOG_FIXES[c.id]);

export const CATALOG_EXTRA = [
  {
    id: 'dreadbox-nymphes', maker: 'Dreadbox', model: 'Nymphes', type: 'syn', midi: 'Y', sysex: '00 21 35',
    cpu: ['STM32 (ARM Cortex-M4)'], archives: ['Dreadbox/Nymphes/Nymphes-Firmware-Update-V2.1.zip'], evidence: { added: 'by hand, 2026-12-07' }, strings: [],
  },
  {
    id: 'dreadbox-typhon', maker: 'Dreadbox', model: 'Typhon', type: 'syn', midi: 'Y', sysex: '00 21 35',
    cpu: ['STM32 (ARM Cortex-M7)'], archives: ['Dreadbox/Typhon/Typhon-Updater-4.2.1-windows.zip'], evidence: { added: 'by hand, 2026-12-08' }, strings: [],
  },
  {
    id: 'roland-vsynth-xt', maker: 'Roland', model: 'V-Synth XT', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['SH-4'], archives: ['Roland V-Synth XT v2.02.zip'], evidence: { added: 'by hand, 2026-11-23' }, strings: [],
  },
  // The XT's other two engines are separate applications with their own MIDI implementation.
  {
    id: 'roland-vsynth-xt-vc1', maker: 'Roland', model: 'V-Synth XT VC-1 (D-50)', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['SH-4'], archives: ['Roland V-Synth XT v2.02.zip'], evidence: { added: 'by hand, 2026-11-24' }, strings: [],
  },
  {
    id: 'roland-vsynth-xt-vc2', maker: 'Roland', model: 'V-Synth XT VC-2 (Vocal Designer)', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['SH-4'], archives: ['Roland V-Synth XT v2.02.zip'], evidence: { added: 'by hand, 2026-11-24' }, strings: [],
  },
  // The SYSTEM-8: three Roland BMC chips (Cortex-M cores + DSPs) and an STM32F103 panel CPU; the OS is
  // encrypted, the engines (SYSTEM-8 and PLUG-OUTs) are LZSS images in the update (docs/devices/roland-system8.md).
  {
    id: 'roland-system8', maker: 'Roland', model: 'SYSTEM-8', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['Roland BMC', 'STM32F103'], archives: ['Roland System 8_sys_v132 .zip'], evidence: { added: 'by hand, 2026-11-26' }, strings: [],
  },
  // The PLUG-OUT engines of the SYSTEM-8 (Roland Cloud plug-outs installed into its slots 1-3): one editor each for
  // their patches (js/devices/defs/roland-system8-engines.js).
  {
    id: 'roland-system8-jupiter8', maker: 'Roland', model: 'SYSTEM-8 PLUG-OUT JUPITER-8', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['Roland BMC'], archives: ['Roland System 8_sys_v132 .zip'], evidence: { added: 'by hand, 2026-11-27; from the plug-out region 0 image and plugin script' }, strings: [],
  },
  {
    id: 'roland-system8-sh101', maker: 'Roland', model: 'SYSTEM-8 PLUG-OUT SH-101', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['Roland BMC'], archives: ['Roland System 8_sys_v132 .zip'], evidence: { added: 'by hand, 2026-11-27; from the plug-out region 0 image and plugin script' }, strings: [],
  },
  {
    id: 'roland-system8-juno106', maker: 'Roland', model: 'SYSTEM-8 PLUG-OUT JUNO-106', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['Roland BMC'], archives: ['Roland System 8_sys_v132 .zip'], evidence: { added: 'by hand, 2026-11-27; from the plug-out region 0 image and plugin script' }, strings: [],
  },
  {
    id: 'roland-system8-jx3p', maker: 'Roland', model: 'SYSTEM-8 PLUG-OUT JX-3P', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['Roland BMC'], archives: ['Roland System 8_sys_v132 .zip'], evidence: { added: 'by hand, 2026-11-27; from the plug-out region 0 image and plugin script' }, strings: [],
  },
  {
    id: 'roland-system8-juno60', maker: 'Roland', model: 'SYSTEM-8 PLUG-OUT JUNO-60', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['Roland BMC'], archives: ['Roland System 8_sys_v132 .zip'], evidence: { added: 'by hand, 2026-11-27; from the plug-out region 0 image and plugin script' }, strings: [],
  },
  {
    id: 'roland-system8-jupiter4', maker: 'Roland', model: 'SYSTEM-8 PLUG-OUT JUPITER-4', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['Roland BMC'], archives: ['Roland System 8_sys_v132 .zip'], evidence: { added: 'by hand, 2026-11-27; from the plug-out region 0 image and plugin script' }, strings: [],
  },
  {
    id: 'roland-system8-promars', maker: 'Roland', model: 'SYSTEM-8 PLUG-OUT PROMARS', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['Roland BMC'], archives: ['Roland System 8_sys_v132 .zip'], evidence: { added: 'by hand, 2026-11-27; from the plug-out region 0 image and plugin script' }, strings: [],
  },
  {
    id: 'roland-system8-sh2', maker: 'Roland', model: 'SYSTEM-8 PLUG-OUT SH-2', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['Roland BMC'], archives: ['Roland System 8_sys_v132 .zip'], evidence: { added: 'by hand, 2026-11-27; from the plug-out region 0 image and plugin script' }, strings: [],
  },
  {
    id: 'roland-system8-system100', maker: 'Roland', model: 'SYSTEM-8 PLUG-OUT SYSTEM-100', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['Roland BMC'], archives: ['Roland System 8_sys_v132 .zip'], evidence: { added: 'by hand, 2026-11-27; from the plug-out region 0 image and plugin script' }, strings: [],
  },
  // The first SuperNova (1998) and the Nova family: Novation's OS-update MIDI files, decoded with
  // tools/novation/os_mid.py (docs/devices/novation-supernova.md, novation-nova.md, novation-nova2.md).
  {
    id: 'novation-supernova', maker: 'Novation', model: 'Supernova', type: 'syn', midi: 'Y', sysex: '00 20 29',
    cpu: ['H8/300H'], archives: ['supernova-os2.zip'], evidence: { added: 'by hand, 2026-11-25; from its OS 4.1 image' }, strings: [],
  },
  {
    id: 'novation-nova', maker: 'Novation', model: 'Nova (desktop and Laptop)', type: 'syn', midi: 'Y', sysex: '00 20 29',
    cpu: ['H8/300H'], archives: ['nova-laptop-os3.zip'], evidence: { added: 'by hand, 2026-11-25' }, strings: [],
  },
  {
    id: 'novation-nova2', maker: 'Novation', model: 'Nova II Keyboard', type: 'syn', midi: 'Y', sysex: '00 20 29',
    cpu: ['H8/300H'], archives: ['nova-ii-keyboard-os2.zip'], evidence: { added: 'by hand, 2026-11-25' }, strings: [],
  },
  // The Virus TI family: the TI2 OS (an 8051-family uPSD3212 host, two DSP56367) and Virus Control's
  // parameter description, both in the Virus TI Software Suite 5.1.7 (docs/devices/access-virus-ti2.md).
  {
    id: 'access-virus-ti2', maker: 'Access', model: 'Virus TI2', type: 'syn', midi: 'Y', sysex: '00 20 33',
    cpu: ['uPSD3212', 'DSP56367'], archives: ['Virus TI Software Suite 5.1.7.00 64-bit (1).msi'], evidence: { added: 'by hand, 2026-11-25' }, strings: [],
  },
  // The other TI models running the same host OS (vti_2.bin; vti.bin for the first TI differs in one byte):
  // thin files over the TI2 editor, not checked on those units (docs/devices/access-virus-ti-models.md).
  ...[['access-virus-ti2-keyboard', 'Virus TI2 Keyboard'], ['access-virus-ti2-polar', 'Virus TI2 Polar'], ['access-virus-ti-desktop', 'Virus TI Desktop'],
    ['access-virus-ti-keyboard', 'Virus TI Keyboard'], ['access-virus-ti-polar', 'Virus TI Polar']].map(([id, model]) => ({
    id, maker: 'Access', model, type: 'syn', midi: 'Y', sysex: '00 20 33',
    cpu: ['uPSD3212', 'DSP56367'], archives: ['Virus TI Software Suite 5.1.7.00 64-bit (1).msi'], evidence: { added: 'by hand, 2026-11-26' }, strings: [],
  })),
  // The Virus TI Snow: its own host OS build (vti_snow.bin: 4 parts, banks of 64), mapped from the firmware
  // (docs/devices/access-virus-snow.md); not checked on a Snow.
  {
    id: 'access-virus-snow', maker: 'Access', model: 'Virus TI Snow', type: 'syn', midi: 'Y', sysex: '00 20 33',
    cpu: ['uPSD3212', 'DSP56367'], archives: ['Virus TI Software Suite 5.1.7.00 64-bit (1).msi'], evidence: { added: 'by hand, 2026-11-26' }, strings: [],
  },
  // The earlier Virus models (8051 host, DSP56300): editors over access-virus-abc.js with tables read from each
  // model's host OS (docs/devices/access-virus-abc.md). The Virus B and C are in the generated catalog.
  ...[['access-virus-kb', 'Virus kb', 'Virus_OSB490x050_INT.zip'], ['access-virus-indigo', 'Virus Indigo', 'Virus_OSB490x050_INT.zip'],
    ['access-virus-rack', 'Virus Rack', 'Access/Virus Rack Classic/Virus_rackC_OSR210x071_INT.zip'], ['access-virus-classic', 'Virus Classic', 'Virus_Classic490x061_INT.zip'],
    ['access-virus-kc', 'Virus KC', 'Virus_OSC650x352_INT (1).zip'], ['access-virus-indigo2', 'Virus Indigo 2', 'Virus_OSC650x352_INT (1).zip'],
    ['access-virus-rack-xl', 'Virus Rack XL', 'Virus_rackXL_OS650x79_INT (1).zip'], ['access-virus-a', 'Virus A', 'Virus_A_Series_OS280-EN.zip']].map(([id, model, archive]) => ({
    id, maker: 'Access', model, type: 'syn', midi: 'Y', sysex: '00 20 33',
    cpu: ['8051', 'DSP56300'], archives: [archive], evidence: { added: 'by hand, 2026-11-26' }, strings: [],
  })),
  // Dave Smith Instruments (Sequential) Mopho, Tetra and Prophet '08: OS updates packed in 1024-byte blocks; the
  // Tetra Main OS is a readable PIC32 image, the others are encrypted (docs/devices/dsi-*.md).
  {
    id: 'sequential-mopho', maker: 'Sequential', model: 'Mopho', type: 'syn', midi: 'Y', sysex: '01',
    cpu: ['encrypted OS'], archives: ['Sequential/Mopho/Mopho_OS+ReadMe.zip'], evidence: { added: 'by hand, 2026-12-08' }, strings: [],
  },
  {
    id: 'sequential-tetra', maker: 'Sequential', model: 'Tetra', type: 'syn', midi: 'Y', sysex: '01',
    cpu: ['PIC32 (MIPS32)'], archives: ['Sequential/Tetra/Tetra_OS_M1.5_V1.2.zip'], evidence: { added: 'by hand, 2026-12-08' }, strings: [],
  },
  {
    id: 'sequential-prophet-08', maker: 'Sequential', model: "Prophet '08", type: 'syn', midi: 'Y', sysex: '01',
    cpu: ['encrypted OS'], archives: ["Sequential/Prophet '08/Prophet08_KEY_OS+ReadMe-M2.3-V1.5.zip"], evidence: { added: 'by hand, 2026-12-08' }, strings: [],
  },
  // The Evolver: the update holds only the DSP OS (the Main PIC, which handles MIDI, is replaced as a chip) and the
  // factory programs (docs/devices/dsi-evolver.md).
  {
    id: 'sequential-evolver', maker: 'Sequential', model: 'Evolver', type: 'syn', midi: 'Y', sysex: '01',
    cpu: ['PIC (Main, not in the update)', 'DSP'], archives: ['Sequential/Evolver/Evolver_OS+ReadMes.zip'], evidence: { added: 'by hand, 2026-12-08' }, strings: [],
  },
  // The Pro 2: its Main OS 1.4.0.1 is a readable PIC32 image (docs/devices/dsi-pro2.md).
  {
    id: 'sequential-pro-2', maker: 'Sequential', model: 'Pro 2', type: 'syn', midi: 'Y', sysex: '01',
    cpu: ['PIC32 (MIPS32)'], archives: ['Sequential/Pro 2/Pro2_OS1.4ReadMe.zip'], evidence: { added: 'by hand, 2026-12-08' }, strings: [],
  },
  // The Prophet 12: its Main OS 1.4.2.3 is a readable PIC32 image (docs/devices/dsi-prophet12.md).
  {
    id: 'sequential-prophet-12', maker: 'Sequential', model: 'Prophet 12', type: 'syn', midi: 'Y', sysex: '01',
    cpu: ['PIC32 (MIPS32)'], archives: ['Sequential/Prophet 12/Prophet12_Keyboard_OS1.4.2.3-ReadMe.zip'], evidence: { added: 'by hand, 2026-12-08' }, strings: [],
  },
  // The Tempest: its Main OS 1.5.0.2 is a readable PIC32 image (docs/devices/dsi-tempest.md); a drum machine.
  {
    id: 'sequential-tempest', maker: 'Sequential', model: 'Tempest', type: 'drm', midi: 'Y', sysex: '01',
    cpu: ['PIC32 (MIPS32, Main)', 'Voice, Panel and SAM processors'], archives: ['Sequential/Tempest/Tempest_OS_1.5.0.2.zip'], evidence: { added: 'by hand, 2026-12-08' }, strings: [],
  },
  // The Prophet-6: its Main OS 1.7.5 is a readable PIC32MZ image (docs/devices/dsi-prophet6.md).
  {
    id: 'sequential-prophet-6', maker: 'Sequential', model: 'Prophet-6', type: 'syn', midi: 'Y', sysex: '01',
    cpu: ['PIC32MZ (MIPS32)'], archives: ['Sequential/Prophet-6/Prophet-6_OS-1.7.5ReadMe.zip'], evidence: { added: 'by hand, 2026-12-08' }, strings: [],
  },
  // The OB-6 (built by Sequential on the Prophet-6 platform): its Main OS 1.8.0 is a readable PIC32MZ image
  // (docs/devices/oberheim-ob6.md).
  {
    id: 'oberheim-ob-6', maker: 'Oberheim', model: 'OB-6', type: 'syn', midi: 'Y', sysex: '01',
    cpu: ['PIC32MZ (MIPS32)'], archives: ['Oberheim/OB-6/OB-6_OS-1.8.0.zip'], evidence: { added: 'by hand, 2026-12-09' }, strings: [],
  },
  // The Prophet Rev2: its Main OS 1.2.5 is a readable PIC32MZ image (docs/devices/dsi-rev2.md).
  {
    id: 'sequential-prophet-rev2', maker: 'Sequential', model: 'Prophet Rev2', type: 'syn', midi: 'Y', sysex: '01',
    cpu: ['PIC32MZ (MIPS32)'], archives: ['Sequential/Prophet Rev2/Rev2_OS_1.2.5.zip'], evidence: { added: 'by hand, 2026-12-09' }, strings: [],
  },
  // The Trigon-6 (2023, the Prophet-6 / OB-6 platform): its Main OS 1.1.2 is a readable PIC32MZ image
  // (docs/devices/dsi-trigon6.md).
  {
    id: 'sequential-trigon-6', maker: 'Sequential', model: 'Trigon-6', type: 'syn', midi: 'Y', sysex: '01',
    cpu: ['PIC32MZ (MIPS32)'], archives: ['Sequential/Trigon-6/Trigon6_OS_Main_1.1.2-1.zip'], evidence: { added: 'by hand, 2026-12-09' }, strings: [],
  },
  // The Take 5 (2021): its Main OS 2.1.0.2 is an Analog Devices loader stream for an ADSP-SC57x whose ARM program is
  // readable (docs/devices/seq-take5.md).
  {
    id: 'sequential-take-5', maker: 'Sequential', model: 'Take 5', type: 'syn', midi: 'Y', sysex: '01',
    cpu: ['ADSP-SC57x (ARM Cortex-A5 + 2 SHARC+)'], archives: ['Sequential/Take 5/Take-5-Main-OS-2.1.0.2-and-Panel-OS-1.1.2.zip'], evidence: { added: 'by hand, 2026-12-09' }, strings: [],
  },
  // The Prophet-5 / Prophet-10 Rev4 (2020): its Main OS 2.1.0 is an Analog Devices loader stream for an ADSP-SC57x whose
  // ARM program is readable (docs/devices/seq-prophet5rev4.md). One editor for both: the identity reply tells them apart.
  {
    id: 'sequential-prophet-5-rev4', maker: 'Sequential', model: 'Prophet-5 Rev4', type: 'syn', midi: 'Y', sysex: '01',
    cpu: ['ADSP-SC57x (ARM Cortex-A5 + SHARC+)'], archives: ['Sequential/Prophet-5 Rev4/Prophet-5-10-Main-OS-2.1.0-and-Panel-OS-1.1.3.zip'], evidence: { added: 'by hand, 2026-12-09' }, strings: [],
  },
  // The Pro 3 (2020): its Main OS 1.2.1.0 is an Analog Devices loader stream for an ADSP-SC57x whose ARM program is
  // readable (docs/devices/seq-pro3.md).
  {
    id: 'sequential-pro-3', maker: 'Sequential', model: 'Pro 3', type: 'syn', midi: 'Y', sysex: '01',
    cpu: ['ADSP-SC57x (ARM Cortex-A5 + SHARC+)'], archives: ['Sequential/Pro 3/Pro-3-OS-1.2.1.0.zip'], evidence: { added: 'by hand, 2026-12-09' }, strings: [],
  },
  // The Prophet X / XL (2018): its OS update holds the PIC32MZ main OS (readable), an x86-64 QNX program (the sample and
  // voice engine, readable) and a Xilinx bitstream (docs/devices/seq-prophetx.md).
  {
    id: 'sequential-prophet-x', maker: 'Sequential', model: 'Prophet X', type: 'syn', midi: 'Y', sysex: '01',
    cpu: ['PIC32MZ', 'x86-64 (QNX)'], archives: ['Sequential/Prophet X/Prophet_X_OS_2.2.2.0.0README.zip'], evidence: { added: 'by hand, 2026-12-09' }, strings: [],
  },
  // The Fourm (2025): only its keybed controller's OS is published (Keys 1.0.0.2: an STM32G0 Cortex-M0+ image, readable);
  // the main OS that handles programs and MIDI is not, so the editor follows Sequential's documents (docs/devices/seq-fourm.md).
  {
    id: 'sequential-fourm', maker: 'Sequential', model: 'Fourm', type: 'syn', midi: 'Y', sysex: '01',
    cpu: ['STM32G0 (Cortex-M0+, keybed controller; the main CPU unknown)'], archives: ['Sequential/Fourm/Fourm-Key-OS-1.0.0.2.zip'], evidence: { added: 'by hand, 2026-12-09' }, strings: [],
  },
  // GliGli's replacement OS for the Prophet-600 (2.0, 2014): a Teensy++ 2.0 (AT90USB1286) in the Z80 socket, open source
  // (github.com/gligli/p600fw); its own presets and messages, so an editor beside the original's (docs/devices/sequential-prophet600-gligli.md).
  {
    id: 'sequential-prophet600-gligli', maker: 'Sequential', model: 'Prophet-600 (GliGli 2.0)', type: 'syn', midi: 'Y', sysex: '00 61 16',
    cpu: ['AT90USB1286 (AVR, Teensy++ 2.0)'], archives: ['Sequential Circuits_Prophet_600 (gligli V 2.0).zip'], evidence: { added: 'by hand, 2026-12-10' }, strings: ['GliGli\'s P600 upgrade Ver 2.00'],
  },
  // The TR-8S: its OS 3.00 update is encrypted (3-key 3DES, the SYSTEM-8's key slot); the editor follows the unit and
  // Roland's TR Editor (docs/devices/roland-tr-8s.md). A drum machine with user samples.
  {
    id: 'roland-tr-8s', maker: 'Roland', model: 'TR-8S', type: 'drm', midi: 'Y', sysex: '41',
    cpu: ['Roland BMC (ARM)'], archives: ['Roland/TR-8S/tr8s_sys_v300.zip'], evidence: { added: 'by hand, 2026-12-14' }, strings: [],
  },
  {
    id: 'korg-opsix', maker: 'Korg', model: 'opsix', type: 'syn', midi: 'Y', sysex: '42',
    cpu: ['Raspberry Pi CM3 (ARM Cortex-A53, Linux)'], archives: ['korg/opsix/opsix_system_update_3_1_2.zip'], evidence: { added: 'by hand, 2026-12-15' }, strings: [],
  },
  {
    id: 'korg-modwave', maker: 'Korg', model: 'modwave', type: 'syn', midi: 'Y', sysex: '42',
    cpu: ['Raspberry Pi CM3 (ARM Cortex-A53, Linux)'], archives: ['korg/modwave/modwave_system_update_2_2_1.zip'], evidence: { added: 'by hand, 2026-12-16' }, strings: [],
  },
  // The microX (OS 1.05, shared with the X50): SH-3 image read for every parameter (docs/devices/korg-microx.md).
  {
    id: 'korg-microx', maker: 'Korg', model: 'microX', type: 'syn', midi: 'Y', sysex: '42',
    cpu: ['SuperH SH-3 (big endian)'], archives: ['Korg/MicroX/microX_V105.zip'], evidence: { added: 'by hand, 2026-12-21' }, strings: [],
  },
  // The X50: the microX's OS 1.05 image with its model bit clear (4 program banks, no external control sets, its own
  // ROM lists); built on the microX's editor (docs/devices/korg-x50.md).
  {
    id: 'korg-x50', maker: 'Korg', model: 'X50', type: 'syn', midi: 'Y', sysex: '42',
    cpu: ['SuperH SH-3 (big endian)'], archives: ['Korg/MicroX/microX_V105.zip'], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
  },
  // The TRITON Le (OS 1.5.1): the microX's ancestor, read from its update image and Korg's MIDI Implementation; built on
  // the microX's editor with its songs and cue lists (docs/devices/korg-triton-le.md).
  {
    id: 'korg-triton-le', maker: 'Korg', model: 'Triton Le', type: 'syn', midi: 'Y', sysex: '42',
    cpu: ['SuperH SH-3 (big endian)'], archives: ['Korg/Triton Le/TLe_V151.zip'], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
  },
  // The volca nubass (1.07): the update's audio (FSK) decoded to an STM32F4 image, its MIDI receiver read and run in an
  // emulator; MIDI IN only (docs/devices/korg-volca-nubass.md).
  {
    id: 'korg-volca-nubass', maker: 'Korg', model: 'volca nubass', type: 'syn', midi: 'Y', sysex: '42',
    cpu: ['STM32F4 (ARM Cortex-M4)'], archives: ['korg/volca nubass/volca_nubass_updater_0107.zip'], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
  },
  // The TherapSID (MKI): open-source firmware (github.com/twistedelectrons/TherapSID), 4.0 read from its source, which
  // matches the released image; its whole memory as a panel dump (F0 64), no request (docs/devices/twisted-electrons-therapsid.md).
  {
    id: 'twisted-electrons-therapsid', maker: 'Twisted Electrons', model: 'TherapSID', type: 'syn', midi: 'Y', sysex: '64',
    cpu: ['ATmega1284P (AVR)'], archives: ['Twisted-Electrons/TherapSID/TherapSID 4.0.syx'], evidence: { added: 'by hand, 2026-12-21' }, strings: [],
  },
  {
    id: 'waldorf-protein', maker: 'Waldorf', model: 'Protein', type: 'syn', midi: 'Y', sysex: '3E',
    cpu: ['ESP32-S3 (Xtensa LX7)'], archives: ['Waldorf/Protein/1.03b3/Firmware/Protein Firmware 1.03b3/PROTEIN.UF2'], evidence: { added: 'by hand, 2026-12-21' }, strings: [],
  },
];
