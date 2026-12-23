// Devices added to the firmware collection after js/devices/catalog-data.js was generated
// (tools/firmware/catalog.py). Kept here by hand until the catalog is rebuilt from the new archives;
// an id that the generated catalog also has is ignored here.
//
// CATALOG_FIXES corrects fields of generated entries that the firmware scan got wrong (applied to the
// generated entries when this module loads, so they hold after the catalog is rebuilt).

import { CATALOG as GENERATED } from './catalog-data.js';

export const CATALOG_FIXES = {
  // the K4r has an entry of its own below (docs/devices/kawai-k4.md)
  // the K1rII has an entry of its own below (docs/devices/kawai-k1.md)
  'kawai-k1': { cpu: ['uPD78310'] },
  'kawai-k3': { model: 'K3/K3m', cpu: ['8051'] },
  'kawai-k11': { cpu: ['TMP90C051F (TLCS-90)'] },
  'kawai-gmega': { cpu: ['TMP90C051F (TLCS-90)'] },
  'kawai-k4': { model: 'K4', cpu: ['uPD78310'] },
  'kawai-k5': { model: 'K5/K5m', cpu: ['V40 (uPD70208)'] },
  // the scan found MIDI strings only ("Y?"); the v1.02 firmware's MIDI receiver and dumps are mapped
  // (docs/devices/viscount-efx10.md)
  'viscount-efx10': { midi: 'Y' },
  // the scan guessed a 6800 / 6502: the MAIN ROM is Z80 code, the Final processor a Z8002 (docs/devices/sequential-prophet-t8.md)
  'sequential-prophett8': { cpu: ['Z80', 'Z8002'] },
  // the scan guessed a 68000: the EPROM is H8/500 code, and serves the YDP2006 as well (docs/devices/yamaha-ydg2030.md)
  'yamaha-ydg2030': { model: 'YDG2030', type: 'fx', midi: 'Y', cpu: ['H8/500'] },
  // the scan found no CPU or guessed a 68000: H8/532 code in all four (docs/devices/sony-dps7.md)
  'sony-dpsd7': { cpu: ['H8/500'] },
  'sony-dpsf7': { cpu: ['H8/500'] },
  'sony-dpsm7': { cpu: ['H8/500'] },
  'sony-dpsr7': { cpu: ['H8/500'] },
  // the scan found no CPU: H8/500 code (docs/devices/sony-hrmp5.md)
  'sony-hrmp5': { cpu: ['H8/500'] },
  // the scan found no CPU: F2MC-16L code (docs/devices/sony-dpsv55.md)
  'sony-dpsv55': { cpu: ['F2MC-16L'] },
  // the scan guessed a 68000: H8/300H code (docs/devices/sony-dpsv77.md)
  'sony-dpsv77': { cpu: ['H8/300H'] },
};
for (const c of GENERATED) if (CATALOG_FIXES[c.id]) Object.assign(c, CATALOG_FIXES[c.id]);

export const CATALOG_EXTRA = [
  // XG tone generators that take MIDI and never answer: one operating system in three versions (docs/devices/yamaha-db50xg.md)
  {
    id: 'yamaha-db50xg', maker: 'Yamaha', model: 'DB50XG', type: 'syn', midi: 'Y', sysex: '43',
    cpu: ['H8/300H'], archives: ['Yamaha/DB50XG/Yamaha DB50XG (MAME db50xg).zip'], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
  },
  {
    id: 'yamaha-db60xg', maker: 'Yamaha', model: 'DB60XG', type: 'syn', midi: 'Y', sysex: '43',
    cpu: ['H8/300H'], archives: ['Yamaha/DB60XG/Yamaha DB60XG (MAME db60xg).zip'], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
  },
  {
    id: 'yamaha-mu10', maker: 'Yamaha', model: 'MU10', type: 'syn', midi: 'Y', sysex: '43',
    cpu: ['H8/300H'], archives: ['Yamaha/MU10/Yamaha MU10 (MAME mu10).zip'], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
  },
  {
    id: 'yamaha-mu1000', maker: 'Yamaha', model: 'MU1000', type: 'syn', midi: 'Y', sysex: '43',
    cpu: ['SH-2 (SH7043)'], archives: ['Yamaha/MU1000/mu1r1_uw.zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  // the parametric EQ that runs the YDG2030's EPROM: a port tells the OS which of the two it is in
  {
    id: 'yamaha-ydp2006', maker: 'Yamaha', model: 'YDP2006', type: 'fx', midi: 'Y', sysex: '43',
    cpu: ['H8/500'], archives: ['yamaha_ydg2030_ydg2006.zip'], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
  },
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
  // The K-Station and A-Station: one engine, OS-update SysEx files decoded with tools/novation/os_mid.py
  // (docs/devices/novation-kstation.md).
  {
    id: 'novation-kstation', maker: 'Novation', model: 'K-Station', type: 'syn', midi: 'Y', sysex: '00 20 29',
    cpu: ['H8/300H'], archives: ['k-station-os2.zip'], evidence: { added: 'by hand, 2026-12-22; from its OS 2.1.01 image' }, strings: [],
  },
  {
    id: 'novation-astation', maker: 'Novation', model: 'A-Station', type: 'syn', midi: 'Y', sysex: '00 20 29',
    cpu: ['H8/300H'], archives: ['a-station-os2.zip'], evidence: { added: 'by hand, 2026-12-22; from its OS 2.1.02 image' }, strings: [],
  },
  // The KS4, KS5 and KS Rack: one operating system for the three (docs/devices/novation-ks.md).
  {
    id: 'novation-ks4', maker: 'Novation', model: 'KS4', type: 'syn', midi: 'Y', sysex: '00 20 29',
    cpu: ['H8S'], archives: ['ks-45-rack-os3 (1).zip'], evidence: { added: 'by hand, 2026-12-22; from the OS 2.1.02 image' }, strings: [],
  },
  {
    id: 'novation-ks5', maker: 'Novation', model: 'KS5', type: 'syn', midi: 'Y', sysex: '00 20 29',
    cpu: ['H8S'], archives: ['ks-45-rack-os3 (1).zip'], evidence: { added: 'by hand, 2026-12-22; from the OS 2.1.02 image' }, strings: [],
  },
  {
    id: 'novation-ks-rack', maker: 'Novation', model: 'KS Rack', type: 'syn', midi: 'Y', sysex: '00 20 29',
    cpu: ['H8S'], archives: ['ks-45-rack-os3 (1).zip'], evidence: { added: 'by hand, 2026-12-22; from the OS 2.1.02 image' }, strings: [],
  },
  // The XioSynth, 25 and 49 keys (docs/devices/novation-xio.md).
  {
    id: 'novation-xiosynth', maker: 'Novation', model: 'XioSynth', type: 'syn', midi: 'Y', sysex: '00 20 29',
    cpu: ['H8S'], archives: ['xio-sysex-files2.zip'], evidence: { added: 'by hand, 2026-12-22; from its OS 2.1.06 image' }, strings: [],
  },
  // The X-Station, 25, 49 and 61 keys (docs/devices/novation-xio.md).
  {
    id: 'novation-x-station', maker: 'Novation', model: 'X-Station', type: 'syn', midi: 'Y', sysex: '00 20 29',
    cpu: ['H8S'], archives: ['x-station-os2.zip'], evidence: { added: 'by hand, 2026-12-22; from its OS 3.0.03 image' }, strings: [],
  },
  // The Little Phatty Stage and Tribute; the Slim Phatty has the same format (docs/devices/moog-little-phatty.md).
  {
    id: 'moog-little-phatty', maker: 'Moog', model: 'Little Phatty', type: 'syn', midi: 'Y', sysex: '04 05',
    cpu: ['8051'], archives: ['LP_Stage_StageII_v3_12_680_Update_WIN.zip', 'LP_Tribute_v3_12_680_Update_WIN.zip'], evidence: { added: 'by hand, 2026-12-22; from its OS 3.12 image' }, strings: [],
  },
  {
    id: 'moog-sub-phatty', maker: 'Moog', model: 'Sub Phatty', type: 'syn', midi: 'Y', sysex: '04 06',
    cpu: ['TMS320F28069'], archives: ['Sub Phatty v2 Update_WIN.zip'], evidence: { added: 'by hand, 2026-12-23; from its firmware 2.0.1' }, strings: [],
  },
  {
    id: 'moog-minitaur', maker: 'Moog', model: 'Minitaur', type: 'syn', midi: 'Y', sysex: '04 08',
    cpu: ['TMS320F28069'], archives: ['Minitaur_v2_1_WIN.zip'], evidence: { added: 'by hand, 2026-12-23; from its firmware 2.1.1' }, strings: [],
  },
  {
    id: 'moog-sub-37', maker: 'Moog', model: 'Sub 37 / Subsequent 37', type: 'syn', midi: 'Y', sysex: '04 0C',
    cpu: ['TMS320F28069'], archives: ['Sub_37_Firmware_v1.2.0_Download_0.zip', 'Subsequent 37 Firmware v1.2.0.zip'], evidence: { added: 'by hand, 2026-12-23; from firmware 1.2.0, the same file for both' }, strings: [],
  },
  {
    id: 'moog-grandmother', maker: 'Moog', model: 'Grandmother', type: 'syn', midi: 'Y', sysex: '04 16',
    cpu: ['TMS320F28069'], archives: ['Grandmother_Firmware_v1_1_3.syx'], evidence: { added: 'by hand, 2026-12-23; from its firmware 1.1.3' }, strings: [],
  },
  {
    id: 'moog-taurus-3', maker: 'Moog', model: 'Taurus 3', type: 'syn', midi: 'Y', sysex: '04 07',
    cpu: ['TMS320F28335'], archives: ['TaurusFWUpdate_v2_0_2_5Jul12_WIN.zip'], evidence: { added: 'by hand, 2026-12-23; from its firmware 2.0.2' }, strings: [],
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
  // The X5D and X5 keyboards: the X5DR's ROM (OS 1.2) runs in all of them and asks its board which it is (docs/devices/korg-x5dr.md).
  {
    id: 'korg-x5d', maker: 'Korg', model: 'X5D', type: 'syn', midi: 'Y', sysex: '42',
    cpu: ['NEC V25 (x86)'], archives: ['Korg_X5DR_v12.zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  {
    id: 'korg-x5', maker: 'Korg', model: 'X5', type: 'syn', midi: 'Y', sysex: '42',
    cpu: ['NEC V25 (x86)'], archives: ['Korg_X5DR_v12.zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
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
  // The TR (OS 1.0.4): the TRITON Le's successor, read from its update image and Korg's documents; built on the Le's
  // editor (docs/devices/korg-tr.md).
  {
    id: 'korg-tr', maker: 'Korg', model: 'TR', type: 'syn', midi: 'Y', sysex: '42',
    cpu: ['SuperH SH-3 (big endian)'], archives: ['Korg/TR/TR_V104.ZIP'], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
  },
  // The TRITON-Rack (OS 1.5.2): its own family; every value read from its OS image (docs/devices/korg-triton-rack.md).
  {
    id: 'korg-triton-rack', maker: 'Korg', model: 'Triton Rack', type: 'syn', midi: 'Y', sysex: '42',
    cpu: ['SuperH SH-3 (big endian)'], archives: ['Korg/Triton Rack/TRack_V152.ZIP'], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
  },
  // The TRITON STUDIO (OS 2.0.2): the TRITON-Rack's family, every value read from its OS image
  // (docs/devices/korg-triton-studio.md).
  {
    id: 'korg-triton-studio', maker: 'Korg', model: 'Triton Studio', type: 'syn', midi: 'Y', sysex: '42',
    cpu: ['SuperH SH-3 (big endian)'], archives: ['Korg/Triton Studio/TStudio_V202e_Win.zip'], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
  },
  // The TRITON Extreme (OS 1.0.6): the TRITON STUDIO's family, every value read from its OS image
  // (docs/devices/korg-triton-extreme.md).
  {
    id: 'korg-triton-extreme', maker: 'Korg', model: 'Triton Extreme', type: 'syn', midi: 'Y', sysex: '42',
    cpu: ['SuperH SH-3 (big endian)'], archives: ['Korg/Triton Extreme/TExtreme_V106.zip'], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
  },
  // The KARMA (OS 2.0): the TRITON's sounds with the KARMA functions, every value read from its OS image
  // (docs/devices/korg-karma.md).
  {
    id: 'korg-karma', maker: 'Korg', model: 'Karma', type: 'syn', midi: 'Y', sysex: '42',
    cpu: ['SuperH SH-3 (big endian)'], archives: ['Korg/Karma/KARMA_V200.zip'], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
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
  // The Pulse Plus: the Pulse with audio, CV and Gate connections, an OS image of its own (docs/devices/waldorf-pulse.md).
  {
    id: 'waldorf-pulse-plus', maker: 'Waldorf', model: 'Pulse Plus', type: 'syn', midi: 'Y', sysex: '3E',
    cpu: ['68HC11'], archives: ['Waldorf Pulse Plus v201.zip'], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
  },
  // The Pulse 2 (docs/devices/waldorf-pulse2.md).
  {
    id: 'waldorf-pulse2', maker: 'Waldorf', model: 'Pulse 2', type: 'syn', midi: 'Y', sysex: '3E',
    cpu: ['ColdFire V1'], archives: ['Waldorf/Pulse 2/Pulse2V1_20.zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  // The Rocket (docs/devices/waldorf-rocket.md).
  {
    id: 'waldorf-rocket', maker: 'Waldorf', model: 'Rocket', type: 'syn', midi: 'Y', sysex: '3E',
    cpu: ['STM32L1 (ARM Cortex-M3)'], archives: ['Waldorf/Rocket/RocketV1_01.zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  // The RackAttack (docs/devices/waldorf-rackattack.md): a drum synthesizer on the Micro Q's board.
  {
    id: 'waldorf-rackattack', maker: 'Waldorf', model: 'RackAttack', type: 'drm', midi: 'Y', sysex: '3E',
    cpu: ['CPU32'], archives: ['Waldorf/RackAttack/ra103.zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  // The Blofeld (docs/devices/waldorf-blofeld.md): desktop and keyboard run one OS.
  {
    id: 'waldorf-blofeld', maker: 'Waldorf', model: 'Blofeld', type: 'syn', midi: 'Y', sysex: '3E',
    cpu: ['DSP56300', 'HCS12'], archives: ['Waldorf/Blofeld/Blofeld_Firmware_V1.25.zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  // The Q (keyboard and rack) and the Q+: one data format, two OS images (docs/devices/waldorf-q.md).
  {
    id: 'waldorf-q', maker: 'Waldorf', model: 'Q', type: 'syn', midi: 'Y', sysex: '3E',
    cpu: ['CPU32'], archives: ['Waldorf/Q/qos_302.mid'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  {
    id: 'waldorf-qplus', maker: 'Waldorf', model: 'Q+', type: 'syn', midi: 'Y', sysex: '3E',
    cpu: ['CPU32'], archives: ['Waldorf/Q+/q_plus354.zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  {
    id: 'waldorf-protein', maker: 'Waldorf', model: 'Protein', type: 'syn', midi: 'Y', sysex: '3E',
    cpu: ['ESP32-S3 (Xtensa LX7)'], archives: ['Waldorf/Protein/1.03b3/Firmware/Protein Firmware 1.03b3/PROTEIN.UF2'], evidence: { added: 'by hand, 2026-12-21' }, strings: [],
  },
  // String machine (docs/devices/waldorf-streichfett.md).
  {
    id: 'waldorf-streichfett', maker: 'Waldorf', model: 'Streichfett', type: 'syn', midi: 'Y', sysex: '3E',
    cpu: ['STM32F3 (Cortex-M4)'], archives: ['Waldorf/Streichfett/Streichfett_Firmware_V1.14.zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  // String machine with a vocoder (docs/devices/waldorf-stvc.md).
  {
    id: 'waldorf-stvc', maker: 'Waldorf', model: 'STVC', type: 'syn', midi: 'Y', sysex: '3E',
    cpu: ['STM32F4 (Cortex-M4)'], archives: ['Waldorf/STVC/STVC_OS_V1.30.zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  // The Matrix-6R: the Matrix-6 as a rack, the same OS ROM (docs/devices/oberheim-matrix6.md).
  {
    id: 'oberheim-matrix6r', maker: 'Oberheim', model: 'Matrix-6R', type: 'syn', midi: 'Y', sysex: '10',
    cpu: ['6809'], archives: ['Oberheim - Matrix 6R EPROM Firmware (v2.11).zip'], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
  },
  // The S2800 runs the EPROMs of the S3000 and S3200 (docs/devices/akai-s3000.md).
  {
    id: 'akai-s2800', maker: 'Akai', model: 'S2800', type: 'smp', midi: 'Y', sysex: '47',
    cpu: ['NEC V53'], archives: ['Akai/Akai S3000 & S3200 OS Firmware EPROMs v2.0 (fixed).zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  // The VX90: the AX73 as a rack, the same OS (docs/devices/akai-ax73.md).
  {
    id: 'akai-vx90', maker: 'Akai', model: 'VX90', type: 'syn', midi: 'Y', sysex: '47',
    cpu: ['uPD7811'], archives: ['Akai AX73 VX90 v1.4a EPROM Firmware.zip'], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
  },
  // The CZ-1000: the CZ-101 with full-size keys, the same OS (docs/devices/casio-cz101.md).
  {
    id: 'casio-cz1000', maker: 'Casio', model: 'CZ-1000', type: 'syn', midi: 'Y', sysex: '44',
    cpu: ['uPD7811'], archives: ['Casio CZ-101 EPROM Firmware.zip'], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
  },
  // The SQ-80M: the SQ-80 as a rack (docs/devices/ensoniq-esq1.md).
  {
    id: 'ensoniq-sq80m', maker: 'Ensoniq', model: 'SQ-80M', type: 'syn', midi: 'Y', sysex: '0F',
    cpu: ['6809'], archives: ['Ensoniq SQ80m-v1_3.zip', 'Ensoniq SQ80m voice rom 020.zip'], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
  },
  {
    id: 'roland-mv1', maker: 'Roland', model: 'MV-1 Verselab', type: 'seq', midi: 'Y', sysex: '41',
    cpu: [], archives: ['roland/MV-1/mv1_sys_v182.zip'], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
  },
  // The K1rII: the K1r with four outputs and a drum section, its own build of the same OS (docs/devices/kawai-k1.md).
  {
    id: 'kawai-k1r2', maker: 'Kawai', model: 'K1rII', type: 'syn', midi: 'Y', sysex: '40',
    cpu: ['uPD78310'], archives: ['Kawai K1R MK2 V1.0.zip'], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
  },
  // The K4r: the K4 in a rack, its own build of the same OS (docs/devices/kawai-k4.md).
  {
    id: 'kawai-k4r', maker: 'Kawai', model: 'K4r', type: 'syn', midi: 'Y', sysex: '40',
    cpu: ['uPD78310'], archives: ['Kawai_K4r_ROM_v1.4_P207C.zip', 'Kawai k4r V1.3.zip', 'Kawai K4R V1.2.zip'], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
  },
  // The DR-880: drum machine with bass and guitar effects (docs/devices/boss-dr880.md).
  {
    id: 'boss-dr880', maker: 'Boss', model: 'DR-880', type: 'drm', midi: 'Y', sysex: '41',
    cpu: ['V850E1'], archives: ['Boss/DR-880/DR880v2.00.zip'], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
  },
  // The SY-1000: three guitar synthesizers and GT effects, guitar and bass modes (docs/devices/boss-sy1000.md).
  {
    id: 'boss-sy1000', maker: 'Boss', model: 'SY-1000', type: 'syn', midi: 'Y', sysex: '41',
    archives: ['Boss/SY-1000/sy1000_sys_v120.zip'], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
  },
  // The SY-200: the SY-300's small brother, Program Change and Control Change only (docs/devices/boss-sy200.md).
  {
    id: 'boss-sy200', maker: 'Boss', model: 'SY-200', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['Cortex-M4'], archives: ['Boss/SY-200/sy200_sys_v103.zip'], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
  },
  // The SY-300: a virtual analog synthesizer played by a guitar (docs/devices/boss-sy300.md).
  {
    id: 'boss-sy300', maker: 'Boss', model: 'SY-300', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['Cortex-M4'], archives: ['Boss/SY-300/sy300_sys_v103.zip'], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
  },
  // The Andromeda A6 (docs/devices/alesis-andromeda-a6.md); its OS comes as SysEx and MIDI files.
  {
    id: 'alesis-andromeda-a6', maker: 'Alesis', model: 'Andromeda A6', type: 'syn', midi: 'Y', sysex: '00 00 0E',
    cpu: ['ColdFire (MCF5307)'], archives: ['Alesis/Andromeda A6/a6v14012.zip', 'Alesis/Andromeda A6/a6syxv14001.zip'],
    evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  // The HR-16:B: the HR-16 with other voices and an OS that answers over MIDI (docs/devices/alesis-hr16.md).
  {
    id: 'alesis-hr16b', maker: 'Alesis', model: 'HR-16:B', type: 'drm', midi: 'Y', sysex: '00 00 0E',
    cpu: ['8031'], archives: ['Alesis HR16 and HR16 OS and Sound EPROM Firmware (various).zip'], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
  },
  // The JV-1010: the JV-2080's sound engine with the Session waves built in (docs/devices/roland-jv1010.md).
  {
    id: 'roland-jv1010', maker: 'Roland', model: 'JV-1010', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['SH-2'], archives: ['Roland/JV-1010/'], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
  },
  // The XV family: one editor for four units with the same SysEx map (docs/devices/roland-xv-5050.md).
  {
    id: 'roland-xv-88', maker: 'Roland', model: 'XV-88', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['SH-2'], archives: ['Roland/XV-88/'], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
  },
  {
    id: 'roland-xv-3080', maker: 'Roland', model: 'XV-3080', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['SH-2'], archives: ['Roland/XV-3080/'], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
  },
  {
    id: 'roland-xv-5050', maker: 'Roland', model: 'XV-5050', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['SH-2'], archives: ['Roland/XV-5050/'], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
  },
  {
    id: 'roland-xv-5080', maker: 'Roland', model: 'XV-5080', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['SH-2'], archives: ['Roland/XV-5080/'], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
  },
  {
    id: 'roland-juno-x', maker: 'Roland', model: 'Juno-X', type: 'syn', midi: 'Y', sysex: '41',
    cpu: [], archives: ['Roland/Juno-X/junox_sys_v112.zip'], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
  },
  // The K5000S and K5000R: one editor, the same OS 4.04 and the same messages (docs/devices/kawai-k5000.md).
  {
    id: 'kawai-k5000', maker: 'Kawai', model: 'K5000S/K5000R', type: 'syn', midi: 'Y', sysex: '40',
    cpu: ['MB91103'], archives: ['Kawai/K5000S/', 'Kawai/K5000R/'], evidence: { added: 'by hand, 2026-12-22; from the OS 4.04 updates' }, strings: [],
  },
  // The K5000W: the workstation, with a drum kit and a bank of PCM sounds of its own (docs/devices/kawai-k5000w.md).
  {
    id: 'kawai-k5000w', maker: 'Kawai', model: 'K5000W', type: 'syn', midi: 'Y', sysex: '40',
    cpu: ['MB91103'], archives: ['Kawai/K5000W/'], evidence: { added: 'by hand, 2026-12-23; from the OS 4.03 update' }, strings: [],
  },
  // The K2600 and K2600R: the K2500's editor with triples and more algorithms (docs/devices/kurzweil-k2500.md).
  {
    id: 'kurzweil-k2600', maker: 'Kurzweil', model: 'K2600', type: 'syn', midi: 'Y', sysex: '07',
    cpu: [], archives: ['Kurzweil/K2600/'], evidence: { added: 'by hand, 2026-12-23; from the OS 4.11 update' }, strings: [],
  },
  // The K1000's family: one operating system in several units, each with its own sounds (docs/devices/kurzweil-k1000.md).
  {
    id: 'kurzweil-k1000-os2', maker: 'Kurzweil', model: 'K1000 (OS 2)', type: 'syn', midi: 'Y', sysex: '07',
    cpu: ['68000'], archives: ['Kurzweil/Kurzweil K1000 v2.1 OS & KeyScan EPROM.zip'], evidence: { added: 'by hand, 2026-12-23; from the OS 2.1 EPROMs' }, strings: [],
  },
  {
    id: 'kurzweil-k1200', maker: 'Kurzweil', model: 'K1200', type: 'syn', midi: 'Y', sysex: '07',
    cpu: ['68000'], archives: ['Kurzweil/Kurzweil K1000 Pro76 Chip Data.zip.zip'], evidence: { added: 'by hand, 2026-12-23; from the Pro 76 EPROMs' }, strings: [],
  },
  {
    id: 'kurzweil-1000px', maker: 'Kurzweil', model: '1000PX', type: 'syn', midi: 'Y', sysex: '07',
    cpu: ['68000'], archives: ['Kurzweil/Kurzweil K1000 Pro1 Chip Data.zip.zip'], evidence: { added: 'by hand, 2026-12-23; from the Pro I EPROMs' }, strings: [],
  },
  {
    id: 'kurzweil-1000sx', maker: 'Kurzweil', model: '1000SX', type: 'syn', midi: 'Y', sysex: '07',
    cpu: ['68000'], archives: ['Kurzweil/Kurzweil K1000 Pro2 Chip Data.zip.zip'], evidence: { added: 'by hand, 2026-12-23; from the Pro II EPROMs' }, strings: [],
  },
  {
    id: 'kurzweil-1000hx', maker: 'Kurzweil', model: '1000HX', type: 'syn', midi: 'Y', sysex: '07',
    cpu: ['68000'], archives: ['Kurzweil/Kurzweil K1000 Pro3 Chip Data.zip.zip'], evidence: { added: 'by hand, 2026-12-23; from the Pro III EPROMs' }, strings: [],
  },
  {
    id: 'kurzweil-1000gx', maker: 'Kurzweil', model: '1000GX', type: 'syn', midi: 'Y', sysex: '07',
    cpu: ['68000'], archives: ['Kurzweil/Kurzweil K1000 GX Chip Data.zip.zip'], evidence: { added: 'by hand, 2026-12-23; from its EPROMs' }, strings: [],
  },
  // The Micro Modular: its own OS file, one slot, one bank (docs/devices/clavia-nordmodular.md).
  {
    id: 'clavia-micromodular', maker: 'Clavia', model: 'Micro Modular', type: 'syn', midi: 'Y', sysex: '33',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
  },
  // The Nord Lead 4 and its rack 4R: one OS (docs/devices/clavia-nordlead4.md).
  {
    id: 'clavia-nordlead4', maker: 'Clavia', model: 'Nord Lead 4', type: 'syn', midi: 'Y', sysex: '33',
    cpu: ['ARM'], archives: ['Clavia/Nord Lead 4/'], evidence: { added: 'by hand, 2026-12-23; from the OS 1.32 update' }, strings: [],
  },
  // The Nord Lead A1 and its rack A1R: one OS (docs/devices/clavia-nordleada1.md).
  {
    id: 'clavia-nordleada1', maker: 'Clavia', model: 'Nord Lead A1', type: 'syn', midi: 'Y', sysex: '33',
    cpu: ['ARM'], archives: ['Clavia/Nord Lead A1/'], evidence: { added: 'by hand, 2026-12-23; from the OS 1.36 update' }, strings: [],
  },
  // The Nord Electro 2, all models: one OS (docs/devices/clavia-nordelectro2.md).
  {
    id: 'clavia-nordelectro2', maker: 'Clavia', model: 'Nord Electro 2', type: 'pno', midi: 'Y', sysex: '33',
    cpu: ['MC68331'], archives: ['Clavia/Nord Electro 2/'], evidence: { added: 'by hand, 2026-12-22; from the OS 3.04 update' }, strings: [],
  },
  // The MicroFreak: a plain update archive (docs/devices/arturia-microfreak.md).
  {
    id: 'arturia-microfreak', maker: 'Arturia', model: 'MicroFreak', type: 'syn', midi: 'Y', sysex: '00 20 6B',
    cpu: ['STM32F4 (Cortex-M4F)'], archives: ['Arturia/MicroFreak/MicroFreak_Firmware_Update_5_0_0_2084.mff'], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
  },
  // The MiniFreak: a plain update archive; MIDI reaches its knobs only (docs/devices/arturia-minifreak.md).
  {
    id: 'arturia-minifreak', maker: 'Arturia', model: 'MiniFreak', type: 'syn', midi: 'Y', sysex: '00 20 6B',
    cpu: ['STM32H7 (Cortex-M7 + M4)'], archives: ['Arturia/MiniFreak/minifreak__5_0_1.mnf'], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
  },
  // The PolyBrute and PolyBrute 12: one plain update archive, one message set (docs/devices/arturia-polybrute.md).
  {
    id: 'arturia-polybrute', maker: 'Arturia', model: 'PolyBrute', type: 'syn', midi: 'Y', sysex: '00 20 6B',
    cpu: ['STM32F4 (Cortex-M4F)'], archives: ['Arturia/PolyBrute/polybrute__3_1_1_1875.pbf'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  // The DeepMind 12, 6 and 12D: one firmware (encrypted) and one message set (docs/devices/behringer-deepmind12.md).
  {
    id: 'behringer-deepmind-12', maker: 'Behringer', model: 'DeepMind 12/6/12D', type: 'syn', midi: 'Y', sysex: '00 20 32',
    cpu: [], archives: ['Behringer/DeepMind 12/DeepMind-Firmware-v.1.1.2.zip'], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
  },
  {
    id: 'roland-jupiter-x', maker: 'Roland', model: 'Jupiter-X / Xm', type: 'syn', midi: 'Y', sysex: '41',
    cpu: [], archives: ['Roland/Jupiter-X/jupiterx_sys_v303.zip'], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
  },
  {
    id: 'roland-cm32p', maker: 'Roland', model: 'CM-32P', type: 'syn', midi: 'Y', sysex: '41',
    cpu: [], archives: ['Roland/CM-32P/Roland CM-32P (MAME cm32p).zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  {
    id: 'roland-mt100', maker: 'Roland', model: 'MT-100', type: 'syn', midi: 'Y', sysex: '41',
    cpu: [], archives: ['Roland/MT-100/Roland MT-100 (MAME mt100).zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  {
    id: 'roland-d05', maker: 'Roland', model: 'D-05', type: 'syn', midi: 'Y', sysex: '41',
    cpu: [], archives: ['Roland/D-05 update 1.07'], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
  },
  // The Hydrasynths: one patch format, four plain OS images (docs/devices/asm-hydrasynth.md).
  {
    id: 'asm-hydrasynth-explorer', maker: 'ASM', model: 'Hydrasynth Explorer', type: 'syn', midi: 'Y', sysex: '00 20 2B',
    cpu: ['Cortex-A5'], archives: ['ASM/'], evidence: { added: 'by hand, 2026-12-22; OS 2.2.0' }, strings: [],
  },
  {
    id: 'asm-hydrasynth-desktop', maker: 'ASM', model: 'Hydrasynth Desktop', type: 'syn', midi: 'Y', sysex: '00 20 2B',
    cpu: ['Cortex-A5'], archives: ['ASM/'], evidence: { added: 'by hand, 2026-12-22; OS 2.2.0' }, strings: [],
  },
  {
    id: 'asm-hydrasynth-keyboard', maker: 'ASM', model: 'Hydrasynth Keyboard', type: 'syn', midi: 'Y', sysex: '00 20 2B',
    cpu: ['Cortex-A5'], archives: ['ASM/'], evidence: { added: 'by hand, 2026-12-22; OS 2.2.0' }, strings: [],
  },
  {
    id: 'asm-hydrasynth-deluxe', maker: 'ASM', model: 'Hydrasynth Deluxe', type: 'syn', midi: 'Y', sysex: '00 20 2B',
    cpu: ['Cortex-A5'], archives: ['ASM/'], evidence: { added: 'by hand, 2026-12-22; OS 2.2.0' }, strings: [],
  },
  // The Nord Stage Classic and Stage EX: the same program format, two OSes (docs/devices/clavia-nordstage.md).
  {
    id: 'clavia-nordstage', maker: 'Clavia', model: 'Nord Stage Classic', type: 'pno', midi: 'Y', sysex: '33',
    cpu: ['MCF5407'], archives: ['Clavia/Nord Stage/'], evidence: { added: 'by hand, 2026-12-22; from the OS 5.08 update' }, strings: [],
  },
  {
    id: 'clavia-nordstageex', maker: 'Clavia', model: 'Nord Stage EX', type: 'pno', midi: 'Y', sysex: '33',
    cpu: ['MCF5407'], archives: ['Clavia/Nord Stage/'], evidence: { added: 'by hand, 2026-12-22; from the OS 6.08 update' }, strings: [],
  },
  // The Nord Stage 2 and 2 EX: one OS and one program format (docs/devices/clavia-nordstage2.md).
  {
    id: 'clavia-nordstage2', maker: 'Clavia', model: 'Nord Stage 2', type: 'pno', midi: 'Y', sysex: '33',
    cpu: ['MCF5407'], archives: ['Clavia/Nord Stage 2/'], evidence: { added: 'by hand, 2026-12-23; from the OS 3.00 update' }, strings: [],
  },
  // The Nord Wave (docs/devices/clavia-nordwave.md).
  {
    id: 'clavia-nordwave', maker: 'Clavia', model: 'Nord Wave', type: 'syn', midi: 'Y', sysex: '33',
    cpu: ['MCF5407'], archives: ['Clavia/Nord Wave/'], evidence: { added: 'by hand, 2026-12-23; from the OS 2.14 update' }, strings: [],
  },
  // The Nord Electro 3 and 3 HP: one program format, the HP has more in it (docs/devices/clavia-nordelectro3.md).
  {
    id: 'clavia-nordelectro3', maker: 'Clavia', model: 'Nord Electro 3', type: 'pno', midi: 'Y', sysex: '33',
    cpu: ['MCF5407'], archives: ['Clavia/Nord Electro 3/'], evidence: { added: 'by hand, 2026-12-23; from the OS 3.14 update' }, strings: [],
  },
  {
    id: 'clavia-nordelectro3hp', maker: 'Clavia', model: 'Nord Electro 3 HP', type: 'pno', midi: 'Y', sysex: '33',
    cpu: ['MCF5407'], archives: ['Clavia/Nord Electro 3/'], evidence: { added: 'by hand, 2026-12-23; from the OS 3.16 update' }, strings: [],
  },
  // The Nord Electro 4 D, SW73 and HP: one OS and one program format (docs/devices/clavia-nordelectro4.md).
  {
    id: 'clavia-nordelectro4', maker: 'Clavia', model: 'Nord Electro 4', type: 'pno', midi: 'Y', sysex: '33',
    cpu: ['MCF5407'], archives: ['Clavia/Nord Electro 4/'], evidence: { added: 'by hand, 2026-12-23; from the OS 1.22 update' }, strings: [],
  },
  // The Boss DS-330's program in a Sound Canvas (docs/devices/roland-sc33.md).
  {
    id: 'roland-sc33', maker: 'Roland', model: 'SC-33', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['H8/532'], archives: ['Roland/SC-33'], evidence: { added: 'by hand, 2026-12-23; from its ROMs' }, strings: [],
  },
  // Two of the SC-55 generation (docs/devices/roland-sc55.md).
  {
    id: 'roland-sc50', maker: 'Roland', model: 'SC-50', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['H8/532'], archives: ['firmware_found/Roland/SC-50'], evidence: { added: 'by hand, 2026-12-23; from its ROMs' }, strings: [],
  },
  {
    id: 'roland-scb55', maker: 'Roland', model: 'SCB-55', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['H8/532'], archives: ['Roland SCB55_MKII.zip'], evidence: { added: 'by hand, 2026-12-23; from its ROMs' }, strings: [],
  },
  // The Proteus 2000's relatives: the models its two OS 2.26 files name by a number in the unit (docs/devices/emu-proteus2000.md).
  {
    id: 'emu-proteus1000', maker: 'E-mu', model: 'Proteus 1000', type: 'syn', midi: 'Y', sysex: '18',
    cpu: ['MCF5206e'], archives: ['E-mu/Proteus 2000/ProteusV2.26OS64Voice.zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  {
    id: 'emu-b3', maker: 'E-mu', model: 'B-3', type: 'syn', midi: 'Y', sysex: '18',
    cpu: ['MCF5206e'], archives: ['E-mu/Proteus 2000/ProteusV2.26OS64Voice.zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  {
    id: 'emu-b3-128', maker: 'E-mu', model: 'B-3 (128 voices)', type: 'syn', midi: 'Y', sysex: '18',
    cpu: ['MCF5206e'], archives: ['E-mu/Vintage Pro/ProteusV2.26OS128Voice.zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  {
    id: 'emu-xtremelead1', maker: 'E-mu', model: 'Xtreme Lead-1', type: 'syn', midi: 'Y', sysex: '18',
    cpu: ['MCF5206e'], archives: ['E-mu/Proteus 2000/ProteusV2.26OS64Voice.zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  {
    id: 'emu-xtremelead1-128', maker: 'E-mu', model: 'Xtreme Lead-1 (128 voices)', type: 'syn', midi: 'Y', sysex: '18',
    cpu: ['MCF5206e'], archives: ['E-mu/Vintage Pro/ProteusV2.26OS128Voice.zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  {
    id: 'emu-mophatt', maker: 'E-mu', model: "Mo'Phatt", type: 'syn', midi: 'Y', sysex: '18',
    cpu: ['MCF5206e'], archives: ['E-mu/Proteus 2000/ProteusV2.26OS64Voice.zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  {
    id: 'emu-mophatt-128', maker: 'E-mu', model: "Mo'Phatt (128 voices)", type: 'syn', midi: 'Y', sysex: '18',
    cpu: ['MCF5206e'], archives: ['E-mu/Vintage Pro/ProteusV2.26OS128Voice.zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  {
    id: 'emu-planetearth', maker: 'E-mu', model: 'Planet Earth', type: 'syn', midi: 'Y', sysex: '18',
    cpu: ['MCF5206e'], archives: ['E-mu/Proteus 2000/ProteusV2.26OS64Voice.zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  {
    id: 'emu-planetearth-128', maker: 'E-mu', model: 'Planet Earth (128 voices)', type: 'syn', midi: 'Y', sysex: '18',
    cpu: ['MCF5206e'], archives: ['E-mu/Vintage Pro/ProteusV2.26OS128Voice.zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  {
    id: 'emu-virtuoso2000', maker: 'E-mu', model: 'Virtuoso 2000', type: 'syn', midi: 'Y', sysex: '18',
    cpu: ['MCF5206e'], archives: ['E-mu/Vintage Pro/ProteusV2.26OS128Voice.zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  {
    id: 'emu-orbit3', maker: 'E-mu', model: 'Orbit-3', type: 'syn', midi: 'Y', sysex: '18',
    cpu: ['MCF5206e'], archives: ['E-mu/Vintage Pro/ProteusV2.26OS128Voice.zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  {
    id: 'emu-vintagepro', maker: 'E-mu', model: 'Vintage Pro', type: 'syn', midi: 'Y', sysex: '18',
    cpu: ['MCF5206e'], archives: ['E-mu/Vintage Pro/ProteusV2.26OS128Voice.zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  // The Command Stations and the Proteus 2500: the models their OS 2.00 names by a number in the unit (docs/devices/emu-commandstation.md).
  {
    id: 'emu-xl7', maker: 'E-mu', model: 'XL-7', type: 'syn', midi: 'Y', sysex: '18',
    cpu: ['MCF5307'], archives: ['E-mu/Command Station'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  {
    id: 'emu-mp7', maker: 'E-mu', model: 'MP-7', type: 'syn', midi: 'Y', sysex: '18',
    cpu: ['MCF5307'], archives: ['E-mu/Command Station'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  {
    id: 'emu-px7', maker: 'E-mu', model: 'PX-7', type: 'syn', midi: 'Y', sysex: '18',
    cpu: ['MCF5307'], archives: ['E-mu/Command Station'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  {
    id: 'emu-proteus2500', maker: 'E-mu', model: 'Proteus 2500', type: 'syn', midi: 'Y', sysex: '18',
    cpu: ['MCF5307'], archives: ['E-mu/Command Station'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
];
