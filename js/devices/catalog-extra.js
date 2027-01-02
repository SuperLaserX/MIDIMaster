// Devices added to the firmware collection after js/devices/catalog-data.js was generated
// (tools/firmware/catalog.py). Kept here by hand until the catalog is rebuilt from the new archives;
// an id that the generated catalog also has is ignored here.
//
// CATALOG_FIXES corrects fields of generated entries that the firmware scan got wrong (applied to the
// generated entries when this module loads, so they hold after the catalog is rebuilt).

import { CATALOG as GENERATED } from './catalog-data.js';

export const CATALOG_FIXES = {
  'digitech-vocalist-ws': { cpu: ['8052'] }, // docs/devices/digitech-vocalist-ws.md
  // the K4r has an entry of its own below (docs/devices/kawai-k4.md)
  // the K1rII has an entry of its own below (docs/devices/kawai-k1.md)
  'kawai-k1': { cpu: ['uPD78310'] },
  // its program has no serial port and no MIDI (intdocs/lanes/korg.md, row 12)
  'yamaha-rm1x': { cpu: ['SH7043'] }, // docs/devices/yamaha-rm1x.md
  'yamaha-a4000': { model: 'A4000', cpu: ['SH7043'] }, // the A5000 has an entry of its own below (docs/devices/yamaha-a4000.md)
  'yamaha-qy20': { cpu: ['H8/500'] }, // docs/devices/yamaha-qy20.md
  'yamaha-qy300': { cpu: ['H8/510'] }, // docs/devices/yamaha-qy300.md
  'korg-ddd1': { cpu: ['uPD7810'] }, // docs/devices/korg-ddd1.md
  'korg-ddd5': { cpu: ['uPD7810'] }, // docs/devices/korg-ddd5.md
  'korg-es1': { cpu: ['H8S'] }, // docs/devices/korg-es1.md
  'orban-787a': { sysex: '00 00 21' },
  'korg-sas20': { cpu: ['8085'], midi: 'N', sysex: '' },
  'korg-poly800': { cpu: ['8085'] }, 'korg-ex800': { cpu: ['8085'] }, // docs/devices/korg-poly800.md
  'korg-mex8000': { cpu: ['HD6303'], type: 'oth' }, // keeps other units' sounds: docs/devices/korg-mex8000.md
  'orla-dse12': { type: 'syn', midi: 'Y', sysex: '00 42 6F', cpu: ['6809'] }, // an FM expander, no drum machine: docs/devices/orla-dse12.md
  'evolution-evs1': { cpu: ['8051'], sysex: '00 20 08' },
  'roland-mks80': { cpu: ['8031'] }, // docs/devices/roland-mks80.md
  'roland-s10': { cpu: ['8032'] }, 'roland-mks100': { cpu: ['8032'] }, 'roland-s220': { cpu: ['8032'] }, // docs/devices/roland-s10.md, roland-s220.md
  'roland-dj70': { cpu: ['80C196KB'] }, 'roland-dj70mk2': { cpu: ['80C196KB'] }, // docs/devices/roland-dj70.md
  'roland-s50': { cpu: ['8095'] }, // docs/devices/roland-s50.md
  'roland-s550': { cpu: ['8095'] }, // docs/devices/roland-s550.md
  'roland-s760': { cpu: ['80C196KB'] }, // docs/devices/roland-s760.md
  'roland-sp700': { cpu: ['80C196KB'] }, // docs/devices/roland-sp700.md
  'roland-ms1': { cpu: ['H8/300H'] }, // docs/devices/roland-ms1.md
  'roland-vp9000': { cpu: ['SH-2'] }, // docs/devices/roland-vp9000.md
  'roland-juno106': { cpu: ['uPD7810'] }, // docs/devices/roland-juno106.md
  'roland-mks7': { cpu: ['uPD7810'] }, // docs/devices/roland-mks7.md
  'roland-u110': { cpu: ['P8098'] }, // docs/devices/roland-u110.md
  'roland-u220': { cpu: ['P8098'] }, // docs/devices/roland-u220.md
  'roland-u20': { cpu: ['P8098'] }, // docs/devices/roland-u220.md
  'studiologic-sledge': { cpu: ['DSP56300', 'HCS12', 'AVR32'], sysex: '3E' }, // the Blofeld's board: docs/devices/studiologic-sledge.md
  'hammond-gm1000': { cpu: ['M37702'], sysex: '55' },
  // the scan found no CPU: SH-2A code (docs/devices/hammond-xk3c.md)
  'hammond-xk3c': { cpu: ['SH-2A'], sysex: '55' },
  'gem-equinox': { cpu: ['68360 (CPU32+)'], sysex: '2F' }, // docs/devices/gem-equinox.md
  'gem-rp200': { cpu: ['H8/3003'], sysex: '2F' }, // docs/devices/gem-rp200.md
  'roland-gr1': { cpu: ['80C196KB'] }, // docs/devices/roland-gr1.md
  'yamaha-dsr1000': { type: 'syn', midi: 'Y', cpu: ['HD6303'] }, // HD63B01Y; an FM synthesizer with accompaniment: docs/devices/yamaha-dsr1000.md
  'yamaha-pss480': { type: 'syn', midi: 'Y', cpu: ['65C02'] }, // an FM synthesizer with accompaniment; the PSS-580 has the same program: docs/devices/yamaha-pss480.md
  'yamaha-pss680': { type: 'syn', midi: 'Y', cpu: ['65C02'] },
  'yamaha-hs8': { model: 'Electone HS-4 to HS-8', cpu: ['Mitsubishi 740'] }, // an FM organ, one program for HS-4, 5, 6, 7 and 8 (the detected H8 was a chance find): docs/devices/yamaha-hs8.md
  'kawai-k3': { model: 'K3/K3m', cpu: ['8051'] },
  'kawai-k11': { cpu: ['TMP90C051F (TLCS-90)'] },
  'kawai-ksp10': { cpu: ['TMP96C141 (TLCS-900)'] }, // docs/devices/kawai-ksp10.md
  'kawai-gmega': { cpu: ['TMP90C051F (TLCS-90)'] },
  'kawai-k4': { model: 'K4', cpu: ['uPD78310'] },
  'kawai-k5': { model: 'K5/K5m', cpu: ['V40 (uPD70208)'] },
  // the scan guessed an H8 (docs/devices/casio-fz1.md)
  'casio-fz1': { cpu: ['NEC V50'] },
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
  // the scan said MIDI: OS 2.45 has an RS-232 port only, the II+ is the MIDI model (intdocs/lanes/cheetah-ensoniq.md, row 20)
  'dki-synergy': { midi: 'N', cpu: ['Z80'] },
  // the scan guessed a piano and a 6809 alone: an analog synthesizer, its OS is TMS7002 code (docs/devices/elka-em22.md)
  'elka-em22': { type: 'syn', midi: 'Y', cpu: ['TMS7002', '6809'] },
  // the scan found no CPU: H8/500 code (docs/devices/sony-hrmp5.md)
  'sony-hrmp5': { cpu: ['H8/500'] },
  // the scan said 68000: H8/3006 code (docs/devices/boss-gt3.md)
  'boss-gt3': { cpu: ['H8/300H'] },
  // the scan found no CPU: H8/3002 code (docs/devices/boss-gt5.md)
  'boss-gt5': { cpu: ['H8/300H'] },
  // the scan said 68000: H8S/2312 code (docs/devices/boss-gt6.md)
  'boss-gt6': { cpu: ['H8S'] },
  'boss-gt8': { cpu: ['H8S'] },
  'boss-gtpro': { cpu: ['H8S'] },
  // the scan found no CPU: H8/3067 code (docs/devices/boss-vf1.md)
  'boss-vf1': { cpu: ['H8/300H'] },
  // the scan found no CPU: H8/3002 code (docs/devices/boss-gx700.md)
  'boss-gx700': { cpu: ['H8/300H'] },
  // the scan found no CPU: H8/3002 code (docs/devices/boss-sx700.md)
  'boss-sx700': { cpu: ['H8/300H'] },
  // the scan found no CPU: H8/510 code (docs/devices/boss-se70.md)
  'boss-se70': { cpu: ['H8/500'] },
  // the scan found no CPU: F2MC-16L code (docs/devices/sony-dpsv55.md)
  'sony-dpsv55': { cpu: ['F2MC-16L'] },
  // the scan guessed a 68000: H8/300H code (docs/devices/sony-dpsv77.md)
  'sony-dpsv77': { cpu: ['H8/300H'] },
  // H8/3002 code (docs/devices/redsound-elevata.md)
  'redsound-elevata': { model: 'eleVAta', cpu: ['H8/300H'], sysex: '00 20 3b' },
  // the scan guessed between three: HD63B03 code (docs/devices/cheetah-ms6.md)
  'cheetah-ms6': { cpu: ['HD6303'] },
  // the scan guessed a 6809 family processor: Mitsubishi 740 family code, an M50734 (docs/devices/kawai-r100.md)
  'kawai-r100': { cpu: ['M50734'] },
  // the scan found no CPU: Mitsubishi 740 family code, an M50734 (docs/devices/cheetah-md16.md)
  'cheetah-md16': { model: 'MD16', cpu: ['M50734'] },
  // the scan guessed an H8: 8031 code; the Bit One, in one entry with the Bit 01, has no sound data over MIDI (docs/devices/crumar-bit99.md)
  'crumar-bit99': { sysex: '25', cpu: ['8051'] },
  'crumar-bit01': { model: 'Bit 01', sysex: '25', cpu: ['8051'] },
  // the scan guessed a 6502 or an H8: 6809 code (docs/devices/dynacord-addone.md)
  'dynacord-addone': { cpu: ['6809'] },
  'dynacord-addtwo': { cpu: ['68000'] },
  'dynacord-ads': { cpu: ['68000'] },
  'dynacord-ads-k': { cpu: ['68000'] },
  'dynacord-dls300': { cpu: ['6303'] },
  'tcelectronic-triplec': { cpu: ['DSP56362'] },
  'dynacord-drp20': { cpu: ['6303'] },
  'digitech-gsp5': { cpu: ['6303'] },
  // the scan found no CPU: PIC17C43 code (docs/devices/jomox-airbase99.md)
  'jomox-airbase99': { cpu: ['PIC17C43'] },
  // the scan guessed an H8: PIC17C4x code (docs/devices/jomox-xbase09.md)
  'jomox-xbase09': { cpu: ['PIC17C4x'] },
  'roland-r8': { cpu: ['uPD78210'], archives: ['Roland R-8 (2.02).zip'] }, // the scan guessed an H8 (docs/devices/roland-r8.md)
  'roland-tr707': { cpu: ['HD6303X'] }, // docs/devices/roland-tr707.md
  'roland-tr727': { cpu: ['HD6303X'] },
  'roland-tr909': { cpu: ['uPD7810'] }, // docs/devices/roland-tr909.md
  'roland-d70': { cpu: ['80C196KB'] }, // the scan guessed an H8 (docs/devices/roland-d70.md)
};
for (const c of GENERATED) if (CATALOG_FIXES[c.id]) Object.assign(c, CATALOG_FIXES[c.id]);

export const CATALOG_EXTRA = [
  { id: 'roland-fr8x', maker: 'Roland', model: 'V-Accordion FR-8x', type: 'pno', midi: 'Y', sysex: '41', cpu: ['SH-2A'], archives: ['fr8x_sys_v253.zip'], evidence: { added: 'by hand, 2026-12-25' }, strings: [] },
  // docs/devices/roland-fr-8x.md
  { id: 'roland-tr1000', maker: 'Roland', model: 'TR-1000', type: 'drm', midi: 'Y', sysex: '', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-28' }, strings: [] }, // from its documents: docs/devices/roland-tr1000.md
  { id: 'roland-fr1x', maker: 'Roland', model: 'V-Accordion FR-1x', type: 'pno', midi: 'Y', sysex: '', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-28' }, strings: [] }, // from its manuals: docs/devices/roland-fr-x.md
  { id: 'roland-fr3x', maker: 'Roland', model: 'V-Accordion FR-3x', type: 'pno', midi: 'Y', sysex: '', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-28' }, strings: [] }, // from its manuals: docs/devices/roland-fr-x.md
  { id: 'roland-fr7x', maker: 'Roland', model: 'V-Accordion FR-7x', type: 'pno', midi: 'Y', sysex: '', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-28' }, strings: [] }, // from its manuals: docs/devices/roland-fr-x.md
  { id: 'roland-fr4x', maker: 'Roland', model: 'V-Accordion FR-4x', type: 'pno', midi: 'Y', sysex: '', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-28' }, strings: [] }, // from its manuals: docs/devices/roland-fr-x.md
  { id: 'roland-g70', maker: 'Roland', model: 'G-70', type: 'arr', midi: 'Y', sysex: '41', cpu: ['SH-3'], archives: ['G70v202.zip'], evidence: { added: 'by hand, 2026-12-25' }, strings: [] }, // docs/devices/roland-g70.md
  { id: 'roland-bk5', maker: 'Roland', model: 'BK-5', type: 'arr', midi: 'Y', sysex: '41', cpu: ['SH-2A'], archives: ['bk5_sys_v105.zip'], evidence: { added: 'by hand, 2026-12-25' }, strings: [] }, // docs/devices/roland-bk5.md
  { id: 'roland-ea7', maker: 'Roland', model: 'E-A7', type: 'arr', midi: 'Y', sysex: '41', cpu: ['SH-2A'], archives: ['e_a7_sys_v202.zip'], evidence: { added: 'by hand, 2026-12-25' }, strings: [] }, // docs/devices/roland-ea7.md
  { id: 'roland-ex50', maker: 'Roland', model: 'E-X50', type: 'arr', midi: 'Y', sysex: '41', cpu: ['ARM926'], archives: ['e-x50_sys_v109.zip'], evidence: { added: 'by hand, 2026-12-25' }, strings: [] }, // docs/devices/roland-ex50.md
  { id: 'roland-r8m', maker: 'Roland', model: 'R-8M', type: 'drm', midi: 'Y', sysex: '41', cpu: ['uPD78210'], archives: ['Roland-R-8M-v1.04.zip'], evidence: { added: 'by hand, 2026-12-24' }, strings: [] },
  { id: 'yamaha-magicstomp', maker: 'Yamaha', model: 'Magicstomp', type: 'gtr', midi: 'Y', sysex: '43', cpu: ['H8/300H'], archives: ['UB99MK2_v2.10.mid'], evidence: { added: 'by hand, 2026-12-28' }, strings: [] }, // docs/devices/yamaha-magicstomp.md
  // docs/devices/roland-r8.md
  { id: 'roland-r8mk2', maker: 'Roland', model: 'R-8 MkII', type: 'drm', midi: 'Y', sysex: '41', cpu: ['uPD78213'], archives: ['Roland R8 MKII EPROM v1.0.3.zip'], evidence: { added: 'by hand, 2026-12-24' }, strings: [] },
  // docs/devices/gem-wk8.md
  { id: 'gem-wk8', maker: 'GEM', model: 'WK6 / WK8 LE', type: 'syn', midi: 'Y', sysex: '2F', cpu: ['68360 (CPU32+)'], archives: ['GEM/WK8/wk8le_18092003.zip'], evidence: { added: 'by hand, 2026-12-24' }, strings: [] },
  { id: 'gem-s2r', maker: 'GEM', model: 'S2R / S2 / S3 Turbo', type: 'syn', midi: 'Y', sysex: '2F', cpu: ['68302'], archives: ['GEM/S2R Turbo'], evidence: { added: 'by hand, 2026-12-24' }, strings: [] }, // docs/devices/gem-s2r.md
  { id: 'gem-wk2', maker: 'GEM', model: 'WK2 HD', type: 'syn', midi: 'Y', sysex: '2F', cpu: ['Z80'], archives: ['GEM/WK2/wk2hd_050599.zip', 'GEM/WK2/wk2hdma_050599.zip'], evidence: { added: 'by hand, 2026-12-24' }, strings: [] }, // docs/devices/gem-wk2.md
  { id: 'gem-wk2000', maker: 'GEM', model: 'WK2000 HD', type: 'syn', midi: 'Y', sysex: '2F', cpu: ['Z80'], archives: ['GEM/WK2000HD/wk2000hd_v1.01.zip'], evidence: { added: 'by hand, 2026-12-24' }, strings: [] }, // docs/devices/gem-wk2.md
  { id: 'gem-wk1', maker: 'GEM', model: 'WK1', type: 'syn', midi: 'Y', sysex: '2F', cpu: ['Z80'], archives: ['GEM/WK1/WK1_13062003.zip'], evidence: { added: 'by hand, 2026-12-24' }, strings: [] }, // docs/devices/gem-wk2.md
  { id: 'gem-rp220', maker: 'GEM', model: 'RP220', type: 'pno', midi: 'Y', sysex: '2F', cpu: ['H8/3003'], archives: ['GEM/Gem RP200 version 1.02.zip'], evidence: { added: 'by hand, 2026-12-24' }, strings: [] }, // docs/devices/gem-rp200.md
  { id: 'gem-grp300', maker: 'GEM', model: 'GRP300', type: 'pno', midi: 'Y', sysex: '2F', cpu: ['H8/3003'], archives: ['GEM/Gem RP200 version 1.02.zip'], evidence: { added: 'by hand, 2026-12-24' }, strings: [] }, // docs/devices/gem-rp200.md
  { id: 'gem-ps2600', maker: 'GEM', model: 'PS2600', type: 'syn', midi: 'Y', sysex: '2F', cpu: ['68360 (CPU32+)'], archives: ['GEM/PS2600/ps2600_070300.zip'], evidence: { added: 'by hand, 2026-12-24' }, strings: [] },
  // the AirBase 99's board with its own OS and samples (docs/devices/jomox-jazbase.md)
  {
    id: 'jomox-jazbase', maker: 'Jomox', model: 'JazBase', type: 'drm', midi: 'Y', sysex: '',
    cpu: ['PIC17C43'], archives: ['Jomox/AirBase 99/AirBase99_HexBinaries.zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  // their OS comes as MIDI files, which the scan does not read (docs/devices/jomox-xbase999.md)
  {
    id: 'jomox-xbase888', maker: 'Jomox', model: 'XBase 888', type: 'drm', midi: 'Y', sysex: '',
    cpu: ['PIC17C7xx'], archives: ['Jomox/XBase 888/X888_OS113.MID'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  {
    id: 'jomox-xbase999', maker: 'Jomox', model: 'XBase 999', type: 'drm', midi: 'Y', sysex: '',
    cpu: ['PIC17C7xx'], archives: ['Jomox/XBase 999/X999_OS145.MID'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  {
    id: 'jomox-sunsyn', maker: 'Jomox', model: 'SunSyn', type: 'syn', midi: 'Y', sysex: '',
    cpu: ['PIC17C7xx'], archives: ['Jomox/Sunsyn/SUNOS_202.MID'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  {
    id: 'jomox-neuronium', maker: 'Jomox', model: 'Resonator Neuronium', type: 'syn', midi: 'Y', sysex: '',
    cpu: ['PIC17C7xx'], archives: ['Jomox/Resonator Neuronium/RESOS201.MID'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  // its OS is a raw image for its Dream processor, which the scan does not read (docs/devices/jomox-alphabase-mk2.md)
  {
    id: 'jomox-alphabase-mk2', maker: 'Jomox', model: 'Alpha Base Mk II', type: 'drm', midi: 'Y', sysex: '',
    cpu: ['Dream SAM5000 (P16XT)'], archives: ['Jomox/Alpha Base/AlphaMk2.bin'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  {
    id: 'jomox-alphabase', maker: 'Jomox', model: 'Alpha Base', type: 'drm', midi: 'Y', sysex: '',
    cpu: ['Dream SAM5000 (P16XT)'], archives: ['Jomox/Alpha Base/AlphaBas.bin'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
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
  {
    id: 'yamaha-mu15', maker: 'Yamaha', model: 'MU15', type: 'syn', midi: 'Y', sysex: '43',
    cpu: ['H8S'], archives: ['Yamaha/MU15/Yamaha MU15 (MAME mu15).zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  {
    id: 'yamaha-tg100', maker: 'Yamaha', model: 'TG100', type: 'syn', midi: 'Y', sysex: '43',
    cpu: ['H8/520'], archives: ['Yamaha/TG100/Yamaha TG100 (MAME tg100).zip'], evidence: { added: 'by hand, 2026-12-25' }, strings: [],
  },
  // a sampling sequencer of 2001: settings over MIDI, everything else in files (docs/devices/yamaha-rs7000.md)
  {
    id: 'yamaha-rs7000', maker: 'Yamaha', model: 'RS7000', type: 'seq', midi: 'Y', sysex: '43',
    cpu: ['SH-3'], archives: ['Yamaha/RS7000/r7122up.zip'], evidence: { added: 'by hand, 2026-12-24' }, strings: [],
  },
  // the Motif ES 6, 7 and 8 (docs/devices/yamaha-motif-es.md)
  {
    id: 'yamaha-motif-es', maker: 'Yamaha', model: 'Motif ES', type: 'syn', midi: 'Y', sysex: '43',
    cpu: ['SH-3'], archives: ['Yamaha/Motif ES/moes108.zip'], evidence: { added: 'by hand, 2026-12-25' }, strings: [],
  },
  // the Motif ES line (docs/devices/yamaha-motif-es-rack.md)
  {
    id: 'yamaha-motif-es-rack', maker: 'Yamaha', model: 'Motif ES Rack', type: 'syn', midi: 'Y', sysex: '43',
    cpu: ['SH-3'], archives: ['Yamaha/Motif ES Rack/mres103.zip'], evidence: { added: 'by hand, 2026-12-25' }, strings: [],
  },
  // two small keyboards of 2015 with one program (docs/devices/yamaha-reface-cs.md, yamaha-reface-dx.md)
  {
    id: 'yamaha-reface-cs', maker: 'Yamaha', model: 'reface CS', type: 'syn', midi: 'Y', sysex: '43',
    cpu: ['ARM7TDMI'], archives: ['Yamaha/reface CS/reface_updater_CSDX_v130_win.zip'], evidence: { added: 'by hand, 2026-12-26' }, strings: [],
  },
  {
    id: 'yamaha-reface-dx', maker: 'Yamaha', model: 'reface DX', type: 'syn', midi: 'Y', sysex: '43',
    cpu: ['ARM7TDMI'], archives: ['Yamaha/reface CS/reface_updater_CSDX_v130_win.zip'], evidence: { added: 'by hand, 2026-12-26' }, strings: [],
  },
  // their relatives with sampled sounds, one more program for both (docs/devices/yamaha-reface-cp.md, yamaha-reface-yc.md)
  {
    id: 'yamaha-reface-cp', maker: 'Yamaha', model: 'reface CP', type: 'pno', midi: 'Y', sysex: '43',
    cpu: ['SH-2A'], archives: ['Yamaha/reface CS/reface_updater_CP_v130_win.zip'], evidence: { added: 'by hand, 2026-12-26' }, strings: [],
  },
  {
    id: 'yamaha-reface-yc', maker: 'Yamaha', model: 'reface YC', type: 'pno', midi: 'Y', sysex: '43',
    cpu: ['SH-2A'], archives: ['Yamaha/reface CS/reface_updater_YC_v130_win.zip'], evidence: { added: 'by hand, 2026-12-26' }, strings: [],
  },
  // a groovebox with the message form of the reface units (docs/devices/yamaha-seqtrak.md)
  {
    id: 'yamaha-seqtrak', maker: 'Yamaha', model: 'SEQTRAK', type: 'seq', midi: 'Y', sysex: '43',
    cpu: ['ARM Cortex-R'], archives: ['Yamaha/SEQTRAK/seqtrak_os_updater_v200.zip'], evidence: { added: 'by hand, 2026-12-26' }, strings: [],
  },
  // the rack of the first Motif (docs/devices/yamaha-motif-rack.md)
  {
    id: 'yamaha-motif-rack', maker: 'Yamaha', model: 'MOTIF-RACK', type: 'syn', midi: 'Y', sysex: '43',
    cpu: ['SH-3'], archives: ['Yamaha/MOTIF-RACK/motif_rack_v102.zip'], evidence: { added: 'by hand, 2026-12-25' }, strings: [],
  },
  // From their own program (docs/devices/yamaha-cp4-stage.md).
  { id: 'yamaha-cp4-stage', maker: 'Yamaha', model: 'CP4 Stage', type: 'pno', midi: 'Y', sysex: '43', cpu: [], archives: ['Yamaha/CP4 STAGE/cp4_cp40_v101.zip'], evidence: { added: 'by hand, 2026-12-30; own program 1.01' }, strings: [] },
  { id: 'yamaha-cp40-stage', maker: 'Yamaha', model: 'CP40 Stage', type: 'pno', midi: 'Y', sysex: '43', cpu: [], archives: ['Yamaha/CP4 STAGE/cp4_cp40_v101.zip'], evidence: { added: 'by hand, 2026-12-30; own program 1.01' }, strings: [] },
  // From its own program (docs/devices/yamaha-cp1.md).
  { id: 'yamaha-cp1', maker: 'Yamaha', model: 'CP1', type: 'pno', midi: 'Y', sysex: '43', cpu: [], archives: ['Yamaha/CP1/cp1_v121.zip'], evidence: { added: 'by hand, 2026-12-30; own program 1.21' }, strings: [] },
  // From their Data List and manuals (docs/devices/yamaha-cp5.md, yamaha-cp88.md, yamaha-ck61.md).
  { id: 'yamaha-cp5', maker: 'Yamaha', model: 'CP5', type: 'pno', midi: 'Y', sysex: '43', cpu: [], archives: ['Yamaha/CP5/cp5_v120.zip'], evidence: { added: 'by hand, 2026-12-29; own program 1.20' }, strings: [] },
  { id: 'yamaha-cp50', maker: 'Yamaha', model: 'CP50', type: 'pno', midi: 'Y', sysex: '43', cpu: [], archives: ['Yamaha/CP50/cp50_v120.zip'], evidence: { added: 'by hand, 2026-12-29; own program 1.20' }, strings: [] },
  { id: 'yamaha-cp88', maker: 'Yamaha', model: 'CP88', type: 'pno', midi: 'Y', sysex: '43', cpu: [], archives: ['Yamaha/CP88/cp88_73v200.zip'], evidence: { added: 'by hand, 2026-12-29; own program 2.00' }, strings: [] },
  { id: 'yamaha-ck61', maker: 'Yamaha', model: 'CK61', type: 'pno', midi: 'Y', sysex: '43', cpu: [], archives: ['Yamaha/CK61/ck88_76_61_v200.zip'], evidence: { added: 'by hand, 2026-12-29; own program 2.00' }, strings: [] },
  // From its own program (docs/devices/yamaha-yc61.md).
  { id: 'yamaha-yc61', maker: 'Yamaha', model: 'YC61', type: 'pno', midi: 'Y', sysex: '43', cpu: [], archives: ['Yamaha/YC61/yc88_73_61_v200.zip'], evidence: { added: 'by hand, 2026-12-30; own program 2.00' }, strings: [] },
  // From their Data Lists and manuals (docs/devices/yamaha-cs6x.md).
  { id: 'yamaha-cs6x', maker: 'Yamaha', model: 'CS6x', type: 'syn', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'yamaha-cs6r', maker: 'Yamaha', model: 'CS6R', type: 'syn', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'yamaha-s80', maker: 'Yamaha', model: 'S80', type: 'syn', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // From its Data List and manual (docs/devices/yamaha-qy100.md).
  { id: 'yamaha-qy100', maker: 'Yamaha', model: 'QY100', type: 'seq', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // From its Data List and manual (docs/devices/yamaha-s03.md).
  { id: 'yamaha-s03', maker: 'Yamaha', model: 'S03', type: 'syn', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // the Motif ES line (docs/devices/yamaha-s90.md)
  {
    id: 'yamaha-s90', maker: 'Yamaha', model: 'S90', type: 'syn', midi: 'Y', sysex: '43',
    cpu: ['SH-3'], archives: ['Yamaha/S90/s90104w.zip'], evidence: { added: 'by hand, 2026-12-25' }, strings: [],
  },
  // the MOXF6 and MOXF8 (docs/devices/yamaha-moxf6.md)
  {
    id: 'yamaha-moxf6', maker: 'Yamaha', model: 'MOXF6', type: 'syn', midi: 'Y', sysex: '43',
    cpu: ['SH-2A'], archives: ['Yamaha/MOXF6/moxf_v112.zip'], evidence: { added: 'by hand, 2026-12-25' }, strings: [],
  },
  // the MX49 and MX61 (docs/devices/yamaha-mx49.md)
  {
    id: 'yamaha-mx49', maker: 'Yamaha', model: 'MX49', type: 'syn', midi: 'Y', sysex: '43',
    cpu: ['SH-2A'], archives: ['Yamaha/MX49/mx_v101.zip'], evidence: { added: 'by hand, 2026-12-26' }, strings: [],
  },
  // the DTX-PRO and DTX-PROX (docs/devices/yamaha-dtxpro.md)
  { id: 'yamaha-dtxpro', maker: 'Yamaha', model: 'DTX-PRO', type: 'drm', midi: 'Y', sysex: '43', cpu: ['ARM Cortex-A'], archives: ['Yamaha/DTX-PRO/DTX-PRO_updater_v2.10.zip'], evidence: { added: 'by hand, 2026-12-30' }, strings: [] },
  // the GT-6B, from its documents (docs/devices/boss-gt6b.md)
  { id: 'boss-gt6b', maker: 'Boss', model: 'GT-6B', type: 'gtr', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30' }, strings: [] },
  // the DTX502 (docs/devices/yamaha-dtx502.md)
  {
    id: 'yamaha-dtx502', maker: 'Yamaha', model: 'DTX502', type: 'drm', midi: 'Y', sysex: '43',
    cpu: ['ARM7TDMI'], archives: ['Yamaha/dtx502_updater_v130.zip'], evidence: { added: 'by hand, 2026-12-28' }, strings: [],
  },
  // the DTX900 (docs/devices/yamaha-dtx900.md)
  {
    id: 'yamaha-dtx900', maker: 'Yamaha', model: 'DTX900', type: 'drm', midi: 'Y', sysex: '43',
    cpu: ['SH-4'], archives: ['Yamaha/dtx900m_v110.zip'], evidence: { added: 'by hand, 2026-12-28' }, strings: [],
  },
  // the MOX6 and MOX8 (docs/devices/yamaha-mox6.md)
  {
    id: 'yamaha-mox6', maker: 'Yamaha', model: 'MOX6', type: 'syn', midi: 'Y', sysex: '43',
    cpu: ['SH-2A'], archives: ['Yamaha/MOX6/mox6_mox8_v102.zip'], evidence: { added: 'by hand, 2026-12-25' }, strings: [],
  },
  // the Motif ES line (docs/devices/yamaha-s90es.md)
  {
    id: 'yamaha-s90es', maker: 'Yamaha', model: 'S90 ES', type: 'syn', midi: 'Y', sysex: '43',
    cpu: ['SH-3'], archives: ['Yamaha/S90ES/s9es103.zip'], evidence: { added: 'by hand, 2026-12-25' }, strings: [],
  },
  // the Motif ES line (docs/devices/yamaha-mo6.md)
  {
    id: 'yamaha-mo6', maker: 'Yamaha', model: 'MO6', type: 'syn', midi: 'Y', sysex: '43',
    cpu: ['SH-3'], archives: ['Yamaha/MO6/mo68v102.zip'], evidence: { added: 'by hand, 2026-12-25' }, strings: [],
  },
  // a workstation of 1995: the QY700's voices with editable elements (docs/devices/yamaha-qs300.md)
  {
    id: 'yamaha-qs300', maker: 'Yamaha', model: 'QS300', type: 'syn', midi: 'Y', sysex: '43',
    cpu: ['H8/300H'], archives: ['Yamaha/QS300/Yamaha QS300 (MAME qs300).zip'], evidence: { added: 'by hand, 2026-12-24' }, strings: [],
  },
  {
    id: 'yamaha-vl1', maker: 'Yamaha', model: 'VL1', type: 'syn', midi: 'Y', sysex: '43',
    cpu: ['68000 (TMP68301)'], archives: ['Yamaha/VL1/Yamaha VL1 (MAME vl1).zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  {
    id: 'yamaha-vl1m', maker: 'Yamaha', model: 'VL1-m', type: 'syn', midi: 'Y', sysex: '43',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  {
    id: 'yamaha-vl7', maker: 'Yamaha', model: 'VL7', type: 'syn', midi: 'Y', sysex: '43',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  {
    id: 'yamaha-vl70m', maker: 'Yamaha', model: 'VL70-m', type: 'syn', midi: 'Y', sysex: '43',
    cpu: ['H8/300H'], archives: ['Yamaha/VL70-m/Yamaha_VL70-m_Ver1.11.zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  {
    id: 'yamaha-sw1000xg', maker: 'Yamaha', model: 'SW1000XG', type: 'syn', midi: 'Y', sysex: '43',
    cpu: ['H8/300H'], archives: ['Yamaha/SW1000XG/Yamaha SW1000XG (MAME sw1000xg).zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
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
  // The keyboard: the same application in its own OS image (OS 2.00), built on the XT's modules.
  {
    id: 'roland-vsynth', maker: 'Roland', model: 'V-Synth', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['SH-4'], archives: ['V-Synth/VSYNTHv200.zip'], evidence: { added: 'by hand, 2026-12-24' }, strings: [],
  },
  {
    id: 'roland-vsynth-gt', maker: 'Roland', model: 'V-Synth GT', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['SH-4A'], archives: ['V-Synth GT/V_Synth_GT_Ver_200.zip'], evidence: { added: 'by hand, 2026-12-24' }, strings: [],
  },
  // The VariOS runs the program chosen at power on: its own (a sample player), or one of these two. Each has an SysEx map of its own.
  {
    id: 'roland-varios', maker: 'Roland', model: 'VariOS', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['SH-4'], archives: ['VariOSv107.zip'], evidence: { added: 'by hand, 2026-12-24' }, strings: [],
  },
  {
    id: 'roland-varios-8', maker: 'Roland', model: 'VariOS-8', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['SH-4'], archives: ['VariOS-8_Win120.zip'], evidence: { added: 'by hand, 2026-12-24' }, strings: [],
  },
  {
    id: 'roland-varios-303', maker: 'Roland', model: 'VariOS 303', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['SH-4'], archives: ['VariOS_303_Win120.zip'], evidence: { added: 'by hand, 2026-12-24' }, strings: [],
  },
  {
    id: 'korg-emx1', maker: 'Korg', model: 'Electribe EMX-1', type: 'syn', midi: 'Y', sysex: '42', // docs/devices/korg-emx1.md
    cpu: ['SH-3'], archives: ['EMX_V102.zip'], evidence: { added: 'by hand, 2026-12-24' }, strings: [],
  },
  {
    id: 'korg-esx1', maker: 'Korg', model: 'Electribe ESX-1', type: 'syn', midi: 'Y', sysex: '42', // docs/devices/korg-esx1.md
    cpu: ['SH-3'], archives: ['ESX_V102.zip'], evidence: { added: 'by hand, 2026-12-24' }, strings: [],
  },
  {
    id: 'korg-electribe2', maker: 'Korg', model: 'electribe 2', type: 'syn', midi: 'Y', sysex: '42', // docs/devices/korg-electribe2.md
    cpu: ['AM1802 (ARM926)', 'Blackfin BF523'], archives: ['electribe_system_v202.zip'], evidence: { added: 'by hand, 2026-12-25' }, strings: [],
  },
  {
    id: 'korg-electribe-sampler', maker: 'Korg', model: 'electribe sampler', type: 'smp', midi: 'Y', sysex: '42', // docs/devices/korg-electribe-sampler.md
    cpu: ['AM1802 (ARM926)', 'Blackfin BF523'], archives: ['electribe_sampler_system_v202.zip'], evidence: { added: 'by hand, 2026-12-25' }, strings: [],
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
    id: 'roland-jp08', maker: 'Roland', model: 'JP-08', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['Roland BMC'], archives: ['boutique_sys_121.zip'], evidence: { added: 'by hand, 2026-12-24; docs/devices/roland-boutique.md' }, strings: [],
  },
  {
    id: 'roland-ju06', maker: 'Roland', model: 'JU-06', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['Roland BMC'], archives: ['boutique_sys_121.zip'], evidence: { added: 'by hand, 2026-12-24; docs/devices/roland-boutique.md' }, strings: [],
  },
  {
    id: 'roland-jx03', maker: 'Roland', model: 'JX-03', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['Roland BMC'], archives: ['boutique_sys_121.zip'], evidence: { added: 'by hand, 2026-12-24; docs/devices/roland-boutique.md' }, strings: [],
  },
  {
    id: 'roland-system1', maker: 'Roland', model: 'SYSTEM-1', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['Roland BMC'], archives: ['sys1_sys_v130.zip'], evidence: { added: 'by hand, 2026-12-24; docs/devices/roland-system1.md' }, strings: [],
  },
  {
    id: 'roland-system1m', maker: 'Roland', model: 'SYSTEM-1m', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['Roland BMC'], archives: ['sys1_sys_v130.zip'], evidence: { added: 'by hand, 2026-12-24; docs/devices/roland-system1.md' }, strings: [],
  },
  {
    id: 'roland-se02', maker: 'Roland', model: 'SE-02', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['Roland BMC'], archives: ['se02_sys_v111.zip'], evidence: { added: 'by hand, 2026-12-24; docs/devices/roland-se02.md' }, strings: [],
  },
  {
    id: 'roland-sh01a', maker: 'Roland', model: 'SH-01A', type: 'syn', midi: 'Y', sysex: '',
    cpu: ['Roland BMC'], archives: ['boutique3_sys_108.zip'], evidence: { added: 'by hand, 2026-12-24; docs/devices/roland-sh01a.md' }, strings: [],
  },
  {
    id: 'roland-tb03', maker: 'Roland', model: 'TB-03', type: 'syn', midi: 'Y', sysex: '',
    cpu: ['Roland BMC'], archives: ['boutique2_sys_107.zip'], evidence: { added: 'by hand, 2026-12-24; docs/devices/roland-tb03.md' }, strings: [],
  },
  {
    id: 'roland-tr08', maker: 'Roland', model: 'TR-08', type: 'drm', midi: 'Y', sysex: '',
    cpu: ['Roland BMC'], archives: ['boutique3_sys_108.zip'], evidence: { added: 'by hand, 2026-12-24; docs/devices/roland-tr08.md' }, strings: [],
  },
  {
    id: 'roland-tr09', maker: 'Roland', model: 'TR-09', type: 'drm', midi: 'Y', sysex: '',
    cpu: ['Roland BMC'], archives: ['boutique2_sys_107.zip'], evidence: { added: 'by hand, 2026-12-24; docs/devices/roland-tr09.md' }, strings: [],
  },
  {
    id: 'roland-vp03', maker: 'Roland', model: 'VP-03', type: 'syn', midi: 'Y', sysex: '',
    cpu: ['Roland BMC'], archives: ['boutique2_sys_107.zip'], evidence: { added: 'by hand, 2026-12-24; docs/devices/roland-vp03.md' }, strings: [],
  },
  {
    id: 'roland-sp-404mkii', maker: 'Roland', model: 'SP-404MKII', type: 'smp', midi: 'Y', sysex: '',
    cpu: ['ARM'], archives: ['sp404mk2_sys_v552.zip'], evidence: { added: 'by hand, 2026-12-24; docs/devices/roland-sp-404mkii.md' }, strings: [],
  },
  {
    id: 'roland-sp-606', maker: 'Roland', model: 'SP-606', type: 'smp', midi: 'Y', sysex: '',
    cpu: ['V850'], archives: ['SP606v109.zip'], evidence: { added: 'by hand, 2026-12-24; docs/devices/roland-sp-606.md' }, strings: [],
  },
  {
    id: 'roland-mv-8000', maker: 'Roland', model: 'MV-8000', type: 'smp', midi: 'Y', sysex: '',
    cpu: ['SH'], archives: ['MV8000v354.zip'], evidence: { added: 'by hand, 2026-12-24; docs/devices/roland-mv-8000.md' }, strings: [],
  },
  {
    id: 'roland-mv-8800', maker: 'Roland', model: 'MV-8800', type: 'smp', midi: 'Y', sysex: '',
    cpu: ['SH'], archives: ['MV8800_V101.zip'], evidence: { added: 'by hand, 2026-12-24; docs/devices/roland-mv-8000.md' }, strings: [],
  },
  {
    id: 'roland-sp-808', maker: 'Roland', model: 'SP-808', type: 'smp', midi: 'Y', sysex: '',
    cpu: ['H8S'], archives: ['SP808v1050.zip'], evidence: { added: 'by hand, 2026-12-24; docs/devices/roland-sp-808.md' }, strings: [],
  },
  {
    id: 'roland-sp-808ex', maker: 'Roland', model: 'SP-808EX', type: 'smp', midi: 'Y', sysex: '',
    cpu: ['H8S'], archives: ['SP808EXv1001.zip'], evidence: { added: 'by hand, 2026-12-24; docs/devices/roland-sp-808.md' }, strings: [],
  },
  {
    id: 'roland-tr8', maker: 'Roland', model: 'TR-8', type: 'drm', midi: 'Y', sysex: '',
    cpu: ['Roland BMC'], archives: ['tr8_sys_v161.zip'], evidence: { added: 'by hand, 2026-12-24; docs/devices/roland-tr8.md' }, strings: [],
  },
  {
    id: 'roland-td20', maker: 'Roland', model: 'TD-20', type: 'drm', midi: 'Y', sysex: '41',
    cpu: ['V850'], archives: ['Roland/TD-20/td20_sys_v110.zip'], evidence: { added: 'by hand, 2026-12-24; docs/devices/roland-td20.md' }, strings: [],
  },
  {
    id: 'roland-td12', maker: 'Roland', model: 'TD-12', type: 'drm', midi: 'Y', sysex: '41',
    cpu: ['V850'], archives: ['Roland/TD-12/TD12v1.11.zip'], evidence: { added: 'by hand, 2026-12-24; docs/devices/roland-td12.md' }, strings: [],
  },
  {
    id: 'roland-spds', maker: 'Roland', model: 'SPD-S', type: 'drm', midi: 'Y', sysex: '41',
    cpu: ['V850'], archives: ['Roland/SPD-S/SPD-S_CF_v120.zip'], evidence: { added: 'by hand, 2026-12-24; docs/devices/roland-spds.md' }, strings: [],
  },
  {
    id: 'roland-spdsx', maker: 'Roland', model: 'SPD-SX', type: 'drm', midi: 'Y', sysex: '41',
    cpu: ['ARM'], archives: ['Roland/SPD-SX/spdsx_sys_v110.zip'], evidence: { added: 'by hand, 2026-12-24; docs/devices/roland-spdsx.md' }, strings: [],
  },
  // Roland TD-10 drum module: from its manual (docs/devices/roland-td-10.md).
  {
    id: 'roland-td-10', maker: 'Roland', model: 'TD-10', type: 'drm', midi: 'Y', sysex: '41',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-28; docs/devices/roland-td-10.md' }, strings: [],
  },
  // Roland TD-6 drum module: from its manual (docs/devices/roland-td-6.md).
  {
    id: 'roland-td-6', maker: 'Roland', model: 'TD-6', type: 'drm', midi: 'Y', sysex: '41',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-28; docs/devices/roland-td-6.md' }, strings: [],
  },
  // Roland TD-5 drum module: from its manual (docs/devices/roland-td-5.md).
  {
    id: 'roland-td-5', maker: 'Roland', model: 'TD-5', type: 'drm', midi: 'Y', sysex: '41',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-28; docs/devices/roland-td-5.md' }, strings: [],
  },
  {
    id: 'roland-td8', maker: 'Roland', model: 'TD-8', type: 'drm', midi: 'Y', sysex: '41',
    cpu: ['SH-2'], archives: ['Roland/TD-8/TD8v110.zip'], evidence: { added: 'by hand, 2026-12-24; docs/devices/roland-td8.md' }, strings: [],
  },
  {
    id: 'roland-td15', maker: 'Roland', model: 'TD-15', type: 'drm', midi: 'Y', sysex: '41',
    cpu: ['SH-2A'], archives: ['Roland/TD-15/td15_sys_v114.zip'], evidence: { added: 'by hand, 2026-12-24; docs/devices/roland-td15.md' }, strings: [],
  },
  {
    id: 'roland-td11', maker: 'Roland', model: 'TD-11', type: 'drm', midi: 'Y', sysex: '41',
    cpu: ['SH-2A'], archives: ['Roland/TD-11/td11_sys_v115.zip'], evidence: { added: 'by hand, 2026-12-24; docs/devices/roland-td15.md' }, strings: [],
  },
  {
    id: 'roland-hpd20', maker: 'Roland', model: 'HPD-20', type: 'drm', midi: 'Y', sysex: '41',
    cpu: ['SH-2A'], archives: ['Roland/HPD-20/hpd20_sys_v104.zip'], evidence: { added: 'by hand, 2026-12-25; docs/devices/roland-hpd20.md' }, strings: [],
  },
  {
    id: 'roland-td30', maker: 'Roland', model: 'TD-30', type: 'drm', midi: 'Y', sysex: '41',
    cpu: ['SH-2A'], archives: ['Roland/TD-30/td30_sys_v113.zip'], evidence: { added: 'by hand, 2026-12-25; docs/devices/roland-td30.md' }, strings: [],
  },
  // From the W5/W7 manual: the W7 with 76 keys (docs/devices/yamaha-w5.md).
  { id: 'yamaha-w5', maker: 'Yamaha', model: 'W5', type: 'syn', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // From its MIDI Implementation and Data List (docs/devices/roland-td27.md).
  { id: 'roland-td-27', maker: 'Roland', model: 'TD-27', type: 'drm', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // V-Drums module over SysEx, from Roland's MIDI Implementation (docs/devices/roland-td50.md).
  {
    id: 'roland-td-50', maker: 'Roland', model: 'TD-50', type: 'drm', midi: 'Y', sysex: '41',
    cpu: [], archives: ['Roland/TD-50/td50_sys109.zip'], evidence: { added: 'by hand, 2026-12-25' }, strings: [],
  },
  // V-Drums modules over SysEx, from Roland's MIDI Implementations (docs/devices/roland-td17.md, -td07.md, -td02.md).
  {
    id: 'roland-td-17', maker: 'Roland', model: 'TD-17', type: 'drm', midi: 'Y', sysex: '41',
    cpu: [], archives: ['Roland/TD-17/td17_sys_v210.zip'], evidence: { added: 'by hand, 2026-12-28; docs/devices/roland-td17.md' }, strings: [],
  },
  {
    id: 'roland-td-07', maker: 'Roland', model: 'TD-07', type: 'drm', midi: 'Y', sysex: '41',
    cpu: [], archives: ['Roland/TD-07/td07_sys_v200.zip'], evidence: { added: 'by hand, 2026-12-28; docs/devices/roland-td07.md' }, strings: [],
  },
  {
    id: 'roland-td-02', maker: 'Roland', model: 'TD-02', type: 'drm', midi: 'Y', sysex: '41',
    cpu: [], archives: ['Roland/TD-02/td02_sys_v101.zip'], evidence: { added: 'by hand, 2026-12-28; docs/devices/roland-td02.md' }, strings: [],
  },
  // V-Drums module of the TD-713 and TD-716, from Roland's MIDI Implementation (docs/devices/roland-v71.md).
  {
    id: 'roland-td-713', maker: 'Roland', model: 'V71 / TD-713 / TD-716', type: 'drm', midi: 'Y', sysex: '41',
    cpu: [], archives: ['Roland/V71/v71_sys_v210.zip'], evidence: { added: 'by hand, 2026-12-28; docs/devices/roland-v71.md' }, strings: [],
  },
  {
    id: 'roland-td25', maker: 'Roland', model: 'TD-25', type: 'drm', midi: 'Y', sysex: '41',
    cpu: ['SH-2A'], archives: ['Roland/TD-25/td25_sys_v111.zip'], evidence: { added: 'by hand, 2026-12-25; docs/devices/roland-td25.md' }, strings: [],
  },
  {
    id: 'roland-spd30', maker: 'Roland', model: 'Octapad SPD-30', type: 'drm', midi: 'Y', sysex: '41',
    cpu: ['SH-2A'], archives: ['Roland/SPD-30/spd30_sys_v204.zip'], evidence: { added: 'by hand, 2026-12-25; docs/devices/roland-spd30.md' }, strings: [],
  },
  {
    id: 'roland-td9', maker: 'Roland', model: 'TD-9', type: 'drm', midi: 'Y', sysex: '41',
    cpu: ['SH-2A'], archives: ['Roland/TD-9/td9.bin'], evidence: { added: 'by hand, 2026-12-25; docs/devices/roland-td9.md' }, strings: [],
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
  // The Bass Station II (docs/devices/novation-bass-station-2.md).
  {
    id: 'novation-bass-station-2', maker: 'Novation', model: 'Bass Station II', type: 'syn', midi: 'Y', sysex: '00 20 29',
    cpu: ['Cortex-M3'], archives: ['Bass Station II'], evidence: { added: 'by hand, 2026-12-25; from its system r554' }, strings: [],
  },
  // The UltraNova (docs/devices/novation-ultranova.md).
  {
    id: 'novation-ultranova', maker: 'Novation', model: 'UltraNova', type: 'syn', midi: 'Y', sysex: '00 20 29',
    cpu: ['H8S'], archives: ['ultranova-1.4.exe'], evidence: { added: 'by hand, 2026-12-25; from its OS 2.0.00 image' }, strings: [],
  },
  // The Peak and the Summit (docs/devices/novation-peak.md).
  {
    id: 'novation-peak', maker: 'Novation', model: 'Peak', type: 'syn', midi: 'Y', sysex: '00 20 29',
    cpu: ['Cortex-M4'], archives: ['Peak'], evidence: { added: 'by hand, 2026-12-25; from its system 2.0' }, strings: [],
  },
  {
    id: 'novation-summit', maker: 'Novation', model: 'Summit', type: 'syn', midi: 'Y', sysex: '00 20 29',
    cpu: ['Cortex-M4'], archives: ['Summit'], evidence: { added: 'by hand, 2026-12-25; from its system V2 (build 232)' }, strings: [],
  },
  // docs/devices/mutable-instruments-shruthi-1.md
  {
    id: 'mutable-instruments-shruthi-1', maker: 'Mutable Instruments', model: 'Shruthi-1', type: 'syn', midi: 'Y', sysex: '00 21 02',
    cpu: ['ATmega644P'], archives: ['Shruthi-1'], evidence: { added: 'by hand, 2026-12-25; from its system 1.02' }, strings: [],
  },
  // docs/devices/mutable-instruments-ambika.md
  {
    id: 'mutable-instruments-ambika', maker: 'Mutable Instruments', model: 'Ambika', type: 'syn', midi: 'Y', sysex: '00 21 02',
    cpu: ['ATmega644P'], archives: ['Ambika'], evidence: { added: 'by hand, 2026-12-25; from its system 1.0' }, strings: [],
  },
  // docs/devices/moog-muse.md
  {
    id: 'moog-muse', maker: 'Moog', model: 'Muse', type: 'syn', midi: 'Y', sysex: '',
    cpu: ['ARM (Linux)'], archives: ['Muse'], evidence: { added: 'by hand, 2026-12-25; from its system 1.4' }, strings: [],
  },
  // docs/devices/moog-messenger.md
  {
    id: 'moog-messenger', maker: 'Moog', model: 'Messenger', type: 'syn', midi: 'Y', sysex: '',
    cpu: ['TI C28x (F2837x)'], archives: ['Messenger'], evidence: { added: 'by hand, 2026-12-25; from its system 1.1.0' }, strings: [],
  },
  // docs/devices/moog-subharmonicon.md
  {
    id: 'moog-subharmonicon', maker: 'Moog', model: 'Subharmonicon', type: 'syn', midi: 'Y', sysex: '',
    cpu: ['TI C28x (F2837x)'], archives: ['Subharmonicon'], evidence: { added: 'by hand, 2026-12-26; from its firmware 1.1.1' }, strings: [],
  },
  // docs/devices/moog-mother-32.md
  {
    id: 'moog-mother-32', maker: 'Moog', model: 'Mother-32', type: 'syn', midi: 'Y', sysex: '',
    cpu: ['TI C28x (F2802x)'], archives: ['Mother-32_v2_0_1.zip'], evidence: { added: 'by hand, 2026-12-28; from its firmware 2.0.1' }, strings: [],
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
    cpu: ['8051'], archives: ['LP_Stage_StageII_v3_12_680_Update_WIN.zip', 'LP_Tribute_v3_12_680_Update_WIN.zip', 'StageSystem_v3_21_691.zip', 'Slim Phatty Firmware.zip'], evidence: { added: 'by hand, 2026-12-22; from its OS 3.12 and 3.21 images' }, strings: [],
  },
  {
    id: 'moog-sub-phatty', maker: 'Moog', model: 'Sub Phatty', type: 'syn', midi: 'Y', sysex: '04 06',
    cpu: ['TMS320F28069'], archives: ['Sub Phatty v2 Update_WIN.zip', 'Sub Phatty Firmware v2.2.0.zip'], evidence: { added: 'by hand, 2026-12-23; from its firmware 2.0.1 and 2.2.0' }, strings: [],
  },
  // docs/devices/moog-subsequent-25.md
  {
    id: 'moog-subsequent-25', maker: 'Moog', model: 'Subsequent 25', type: 'syn', midi: 'Y', sysex: '04 1A',
    cpu: ['TMS320F28069'], archives: ['subsequent25_v110.syx', 'subsequent25_v102.syx'], evidence: { added: 'by hand, 2026-12-28; from its firmware 1.0.2 and 1.1.0' }, strings: [],
  },
  // docs/devices/moog-one.md
  {
    id: 'moog-one', maker: 'Moog', model: 'Moog One', type: 'syn', midi: 'Y', sysex: '',
    cpu: [], archives: ['Moog_One_v1.8.2.zip'], evidence: { added: 'by hand, 2026-12-28; from Moog\'s public documents and preset files, its system is encrypted' }, strings: [],
  },
  // docs/devices/technics-kn5000.md
  {
    id: 'technics-kn5000', maker: 'Technics', model: 'SX-KN5000', type: 'arr', midi: 'Y', sysex: '50',
    cpu: ['TMP94C241F'], archives: ['Technics/KN-5000/'], evidence: { added: 'by hand, 2026-12-28' }, strings: [],
  },
  // docs/devices/technics-ax7.md
  {
    id: 'technics-ax5', maker: 'Technics', model: 'SX-AX5', type: 'arr', midi: 'Y', sysex: '50',
    cpu: ['uPD7810'], archives: ['technics_sx-ax7.zip'], evidence: { added: 'by hand, 2026-12-28; one program for the SX-AX7, AX5 and AX3' }, strings: [],
  },
  // docs/devices/technics-ax7.md
  {
    id: 'technics-ax3', maker: 'Technics', model: 'SX-AX3', type: 'arr', midi: 'Y', sysex: '50',
    cpu: ['uPD7810'], archives: ['technics_sx-ax7.zip'], evidence: { added: 'by hand, 2026-12-28; one program for the SX-AX7, AX5 and AX3' }, strings: [],
  },
  {
    id: 'moog-minitaur', maker: 'Moog', model: 'Minitaur', type: 'syn', midi: 'Y', sysex: '04 08',
    cpu: ['TMS320F28069'], archives: ['Minitaur_v2_1_WIN.zip', 'Minitaur Firmware v2.2.1.zip'], evidence: { added: 'by hand, 2026-12-23; from its firmware 2.1.1 and 2.2.1' }, strings: [],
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
    id: 'moog-matriarch', maker: 'Moog', model: 'Matriarch', type: 'syn', midi: 'Y', sysex: '04 17',
    cpu: ['TMS320F2837x'], archives: ['Matriarch Firmware v1.3.0.zip'], evidence: { added: 'by hand, 2026-12-23; from its firmware 1.3.0' }, strings: [],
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
  {
    id: 'pioneer-dj-toraiz-as-1', maker: 'Pioneer DJ', model: 'Toraiz AS-1', type: 'syn', midi: 'Y', sysex: '00 40 05', // docs/devices/toraiz-as1.md
    cpu: ['PIC32MX'], archives: ['TORAIZAS1_v1.0.2.1.exe'], evidence: { added: 'by hand, 2026-12-29, from its OS' }, strings: [],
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
  // The TR-6S: the TR-8S's messages for six instruments; its program is encrypted (docs/devices/roland-tr-6s.md).
  {
    id: 'roland-tr-6s', maker: 'Roland', model: 'TR-6S', type: 'drm', midi: 'Y', sysex: '41',
    cpu: ['Roland BMC (ARM)'], archives: ['Roland/TR-6S/tr6s_sys_v200.zip'], evidence: { added: 'by hand, 2026-12-24' }, strings: [],
  },
  {
    id: 'korg-opsix', maker: 'Korg', model: 'opsix', type: 'syn', midi: 'Y', sysex: '42',
    cpu: ['Raspberry Pi CM3 (ARM Cortex-A53, Linux)'], archives: ['korg/opsix/opsix_system_update_3_1_2.zip'], evidence: { added: 'by hand, 2026-12-15' }, strings: [],
  },
  {
    id: 'korg-modwave', maker: 'Korg', model: 'modwave', type: 'syn', midi: 'Y', sysex: '42',
    cpu: ['Raspberry Pi CM3 (ARM Cortex-A53, Linux)'], archives: ['korg/modwave/modwave_system_update_2_2_1.zip'], evidence: { added: 'by hand, 2026-12-16' }, strings: [],
  },
  {
    id: 'korg-wavestate', maker: 'Korg', model: 'wavestate', type: 'syn', midi: 'Y', sysex: '42', // docs/devices/korg-wavestate.md
    cpu: ['Raspberry Pi CM3 (ARM Cortex-A53, Linux)'], archives: ['korg/wavestate/wavestate_system_update_3_2_1.zip'], evidence: { added: 'by hand, 2026-12-25' }, strings: [],
  },
  {
    id: 'korg-multipoly', maker: 'Korg', model: 'multi/poly', type: 'syn', midi: 'Y', sysex: '42', // docs/devices/korg-multipoly.md
    cpu: ['Raspberry Pi CM4 (ARM Cortex-A72, Linux)'], archives: ['korg/multipoly/multipoly_system_update_1_1_2.zip'], evidence: { added: 'by hand, 2026-12-25' }, strings: [],
  },
  {
    id: 'korg-grandstagex', maker: 'Korg', model: 'Grandstage X', type: 'pno', midi: 'Y', sysex: '42', // docs/devices/korg-grandstagex.md
    cpu: ['ARM Cortex-A (64-bit, Linux)'], archives: ['korg/Grandstage_X/Grandstage_X_system_update_1_5_0.zip'], evidence: { added: 'by hand, 2026-12-26' }, strings: [],
  },
  {
    id: 'korg-m50', maker: 'Korg', model: 'M50', type: 'syn', midi: 'Y', sysex: '42', // docs/devices/korg-m50.md
    cpu: ['ARM (big-endian)'], archives: ['korg/M50/M50-61_V110_E1.zip', 'korg/M50/M50-88_V110_E1.zip'], evidence: { added: 'by hand, 2026-12-25' }, strings: [],
  },
  {
    id: 'korg-krome', maker: 'Korg', model: 'Krome', type: 'syn', midi: 'Y', sysex: '42', // docs/devices/korg-krome.md
    cpu: ['ARM'], archives: ['korg/Krome/KROME_V104_E1.zip'], evidence: { added: 'by hand, 2026-12-25' }, strings: [],
  },
  {
    id: 'korg-drumlogue', maker: 'Korg', model: 'drumlogue', type: 'drm', midi: 'Y', sysex: '42', // docs/devices/korg-drumlogue.md
    cpu: [], archives: ['korg/drumlogue/drumlogue_system_update_v1_3_0.zip'], evidence: { added: 'by hand, 2026-12-25' }, strings: [],
  },
  {
    id: 'korg-minilogue-xd', maker: 'Korg', model: 'minilogue xd', type: 'syn', midi: 'Y', sysex: '42', // docs/devices/korg-minilogue-xd.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-25' }, strings: [],
  },
  {
    id: 'korg-nts-1-mkii', maker: 'Korg', model: 'NTS-1 mkII', type: 'syn', midi: 'Y', sysex: '42', // docs/devices/korg-nts1mk2.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-25' }, strings: [],
  },
  {
    id: 'korg-nts-3', maker: 'Korg', model: 'NTS-3 kaoss pad kit', type: 'fx', midi: 'Y', sysex: '42', // docs/devices/korg-nts3.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-25' }, strings: [],
  },
  {
    id: 'korg-m3', maker: 'Korg', model: 'M3', type: 'syn', midi: 'Y', sysex: '42', // docs/devices/korg-m3.md
    cpu: ['ARM (big-endian)'], archives: ['korg/M3/M3XP_V205.zip', 'korg/M3/M3XP_V200.zip', 'korg/M3/EXB-RADIAS_V200.zip'], evidence: { added: 'by hand, 2026-12-25' }, strings: [],
  },
  // From its MIDI implementation; its system is encrypted (docs/devices/korg-kronos.md).
  {
    id: 'korg-kronos', maker: 'Korg', model: 'KRONOS', type: 'syn', midi: 'Y', sysex: '42',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30; MIDI implementation 1.27' }, strings: [],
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
  // The other 01/W models (OS 58 and 62; the rack from 35 on): the 01/W's editor (docs/devices/korg-01w.md).
  {
    id: 'korg-01wpro', maker: 'Korg', model: '01/W Pro', type: 'syn', midi: 'Y', sysex: '42',
    cpu: ['NEC V50'], archives: ['Korg 01Wfd-ROM-62 (latest OS version).zip', 'Korg 01Wfd-Pro-Prox_v58.zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  {
    id: 'korg-01rw', maker: 'Korg', model: '01R/W', type: 'syn', midi: 'Y', sysex: '42',
    cpu: ['NEC V50'], archives: ['Korg 01RW (latest OS version).rar', 'Korg01rw_rack-fw62-TothCsaba.zip', 'Korg_01RW_09.20.1991_v27.zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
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
  {
    id: 'korg-volca-drum', maker: 'Korg', model: 'volca drum', type: 'drm', midi: 'Y', sysex: '42', // docs/devices/korg-volca-drum.md
    cpu: ['STM32F4 (Cortex-M4F)'], archives: ['korg/volca drum/volca_drum_updater_1_14.zip'], evidence: { added: 'by hand, 2026-12-25' }, strings: [],
  },
  {
    id: 'korg-volca-fm', maker: 'Korg', model: 'volca FM', type: 'syn', midi: 'Y', sysex: '42', // docs/devices/korg-volca-fm.md
    cpu: ['Cypress FM4 (Cortex-M4)'], archives: ['korg/volca FM/volca_fm_updater_0107.zip'], evidence: { added: 'by hand, 2026-12-25' }, strings: [],
  },
  // From Korg's documents alone: the licence of its updates forbids reading its program.
  {
    id: 'korg-volca-fm2', maker: 'Korg', model: 'volca fm2', type: 'syn', midi: 'Y', sysex: '42', // docs/devices/korg-volca-fm2.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-28' }, strings: [],
  },
  {
    id: 'korg-volca-modular', maker: 'Korg', model: 'volca modular', type: 'syn', midi: 'Y', sysex: '42', // docs/devices/korg-volca-modular.md
    cpu: ['STM32F4 (Cortex-M4F)'], archives: ['korg/volca modular/volcamodular_updater_0108.zip'], evidence: { added: 'by hand, 2026-12-25' }, strings: [],
  },
  {
    id: 'korg-volca-sample', maker: 'Korg', model: 'volca sample', type: 'smp', midi: 'Y', sysex: '42', // docs/devices/korg-volca-sample.md
    cpu: ['Cypress FM4 (Cortex-M4)'], archives: ['korg/volca sample/volcasample_updater_1_42.zip'], evidence: { added: 'by hand, 2026-12-25' }, strings: [],
  },
  {
    id: 'korg-nts-1', maker: 'Korg', model: 'NTS-1', type: 'syn', midi: 'Y', sysex: '42', // docs/devices/korg-nts1.md
    cpu: ['STM32F4 (Cortex-M4F)'], archives: ['korg/nts-1/NTS-1_digital_kit_updater_v120_windows.zip'], evidence: { added: 'by hand, 2026-12-25' }, strings: [],
  },
  {
    id: 'korg-phase8', maker: 'Korg', model: 'phase8', type: 'syn', midi: 'Y', sysex: '42', // docs/devices/korg-phase8.md
    cpu: ['STM32H7 (Cortex-M7)'], archives: ['korg/phase8/phase8_Updater_v1_3_Windows.zip'], evidence: { added: 'by hand, 2026-12-25' }, strings: [],
  },
  // Its two programs are encrypted and stay closed: built from their manuals (docs/devices/soundart-chameleon.md).
  { id: 'soundart-chameleon', maker: 'Soundart', model: 'Chameleon', type: 'syn', midi: 'Y', sysex: '', cpu: [], archives: ['Soundart/Chameleon/Australis_v1.21.zip'], evidence: { added: 'by hand, 2026-12-30; from the manuals' }, strings: [] },
  // Built from the maker's own protocol files and checked with its presets (docs/devices/haken-continuum.md).
  { id: 'haken-continuum', maker: 'Haken Audio', model: 'Continuum (EaganMatrix)', type: 'syn', midi: 'Y', sysex: '', cpu: [], archives: ['Haken Audio/Continuum/'], evidence: { added: 'by hand, 2026-12-30; from HakenMidi.h' }, strings: [] },
  // The DMNO: owner's manual and the files of its drive; its program is encrypted (docs/devices/udo-dmno.md).
  {
    id: 'udo-dmno', maker: 'UDO', model: 'DMNO', type: 'syn', midi: 'Y', sysex: '',
    cpu: [], archives: ['UDO/'], evidence: { added: 'by hand, 2026-12-30; firmware 1.72' }, strings: [],
  },
  // UDO's three: owner's manuals only, their programs are encrypted and stay closed (docs/devices/udo-super-6.md).
  {
    id: 'udo-super-6', maker: 'UDO', model: 'Super 6', type: 'syn', midi: 'Y', sysex: '',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-28' }, strings: [],
  },
  {
    id: 'udo-super-gemini', maker: 'UDO', model: 'Super Gemini', type: 'syn', midi: 'Y', sysex: '',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-28' }, strings: [],
  },
  {
    id: 'udo-super-8', maker: 'UDO', model: 'Super 8', type: 'syn', midi: 'Y', sysex: '',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-28' }, strings: [],
  },
  // The TWISTfm: firmware 3.3 run in an emulator (docs/devices/twisted-electrons-twistfm.md).
  {
    id: 'twisted-electrons-twistfm', maker: 'Twisted Electrons', model: 'TWISTfm', type: 'syn', midi: 'Y', sysex: '00 21 7F',
    cpu: ['STM32F405'], archives: ['Twisted-Electrons/firmware-twistfm.zip'], evidence: { added: 'by hand, 2026-12-26' }, strings: [],
  },
  // The MEGAfm: open-source firmware, 5.0 to 5.3 run in an emulator (docs/devices/twisted-electrons-megafm.md).
  {
    id: 'twisted-electrons-megafm', maker: 'Twisted Electrons', model: 'MEGAfm', type: 'syn', midi: 'Y', sysex: '00 21 44',
    cpu: ['ATmega1284P'], archives: ['Twisted-Electrons/firmware-megafm.zip'], evidence: { added: 'by hand, 2026-12-25' }, strings: [],
  },
  // The AY3: open-source firmware, 4.0 to 4.5 run in an emulator (docs/devices/twisted-electrons-ay3.md).
  {
    id: 'twisted-electrons-ay3', maker: 'Twisted Electrons', model: 'AY3', type: 'syn', midi: 'Y', sysex: '00 21 7F',
    cpu: ['ATmega1284P'], archives: ['Twisted-Electrons/AY3V4.5.zip'], evidence: { added: 'by hand, 2026-12-25' }, strings: [],
  },
  // The ACID8 MKII: firmware 3.0 run in an emulator (docs/devices/twisted-electrons-acid8.md).
  {
    id: 'twisted-electrons-acid8', maker: 'Twisted Electrons', model: 'ACID8 MKII', type: 'syn', midi: 'Y', sysex: '00 21 7F',
    cpu: ['ATmega1284P'], archives: ['Twisted-Electrons/firmware-acid8-mkii.zip'], evidence: { added: 'by hand, 2026-12-25' }, strings: [],
  },
  // The hapiNES L: firmware R10 run in an emulator; no SysEx, its memory over a USB serial port (docs/devices/twisted-electrons-hapines.md).
  {
    id: 'twisted-electrons-hapines', maker: 'Twisted Electrons', model: 'hapiNES L', type: 'syn', midi: 'Y', sysex: '',
    cpu: ['STM32F1 (Cortex-M3)'], archives: ['Twisted-Electrons/firmware-hapines-l.zip'], evidence: { added: 'by hand, 2026-12-28' }, strings: [],
  },
  // The Deton8: firmware R11 run in an emulator; its patterns over a USB serial port, kits also as SysEx (docs/devices/twisted-electrons-deton8.md).
  {
    id: 'twisted-electrons-deton8', maker: 'Twisted Electrons', model: 'Deton8', type: 'drm', midi: 'Y', sysex: '7D',
    cpu: ['STM32F1 (Cortex-M3)'], archives: ['Twisted-Electrons/firmware-deton8.zip'], evidence: { added: 'by hand, 2026-12-28' }, strings: [],
  },
  // The Blast Beats: firmware 7.1 (R2 boards) run in an emulator; pattern and settings over SysEx, songs and kits on its card (docs/devices/twisted-electrons-blast-beats.md).
  {
    id: 'twisted-electrons-blast-beats', maker: 'Twisted Electrons', model: 'Blast Beats', type: 'drm', midi: 'Y', sysex: '7D',
    cpu: ['STM32F405 (Cortex-M4)'], archives: ['Twisted-Electrons/firmware-blastbeats.zip'], evidence: { added: 'by hand, 2026-12-28' }, strings: [],
  },
  // The TherapSID (MKI): open-source firmware (github.com/twistedelectrons/TherapSID), 4.0 read from its source, which
  // matches the released image; its whole memory as a panel dump (F0 64), no request (docs/devices/twisted-electrons-therapsid.md).
  {
    id: 'twisted-electrons-therapsid', maker: 'Twisted Electrons', model: 'TherapSID', type: 'syn', midi: 'Y', sysex: '64',
    cpu: ['ATmega1284P (AVR)'], archives: ['Twisted-Electrons/TherapSID/TherapSID 4.0.syx'], evidence: { added: 'by hand, 2026-12-21' }, strings: [],
  },
  // The Wave (docs/devices/waldorf-wave.md).
  {
    id: 'waldorf-wave', maker: 'Waldorf', model: 'Wave', type: 'syn', midi: 'Y', sysex: '3E',
    cpu: ['68000'], archives: ['Waldorf/Wave/w2sys_1700.bin'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  // The M (docs/devices/waldorf-m.md).
  {
    id: 'waldorf-m', maker: 'Waldorf', model: 'M', type: 'syn', midi: 'Y', sysex: '3E',
    cpu: ['STM32L4 (Cortex-M4)'], archives: ['Waldorf/M_FW_1_11.zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  // The Quantum and the Iridiums: one OS, patches as files (docs/devices/waldorf-quantum.md).
  {
    id: 'waldorf-quantum', maker: 'Waldorf', model: 'Quantum', type: 'syn', midi: 'Y', sysex: '3E',
    cpu: ['i.MX6 (ARM Cortex-A9)'], archives: ['Waldorf/Quantum_OS_4.0.6.zip', 'Waldorf/Quantum_OS_3.3.0.zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  {
    id: 'waldorf-quantum-mk2', maker: 'Waldorf', model: 'Quantum MK2', type: 'syn', midi: 'Y', sysex: '3E',
    cpu: ['i.MX6 (ARM Cortex-A9)'], archives: ['Waldorf/Quantum_OS_4.0.6.zip', 'Waldorf/Quantum_OS_3.3.0.zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  {
    id: 'waldorf-iridium', maker: 'Waldorf', model: 'Iridium', type: 'syn', midi: 'Y', sysex: '3E',
    cpu: ['i.MX6 (ARM Cortex-A9)'], archives: ['Waldorf/Iridium/Iridium_OS_4.0.6.zip', 'Waldorf/Iridium/Iridium_OS_3.3.0.zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  {
    id: 'waldorf-iridium-keyboard', maker: 'Waldorf', model: 'Iridium Keyboard', type: 'syn', midi: 'Y', sysex: '3E',
    cpu: ['i.MX6 (ARM Cortex-A9)'], archives: ['Waldorf/Iridium/IridiumKB_OS_4.0.6.zip', 'Waldorf/Iridium/IridiumKB_OS_3.3.0.zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  {
    id: 'waldorf-iridium-core', maker: 'Waldorf', model: 'Iridium Core', type: 'syn', midi: 'Y', sysex: '3E',
    cpu: ['i.MX6 (ARM Cortex-A9)'], archives: ['Waldorf/Iridium/Iridium-Core_OS_4.0.6.zip', 'Waldorf/Iridium/Iridium-Core_OS_3.3.0.zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  // The 3rd Wave (24 voices, keyboard and desktop) and its 8-voice module, two parts (docs/devices/groove-3rdwave.md).
  {
    id: 'groove-synthesis-3rd-wave', maker: 'Groove Synthesis', model: '3rd Wave', type: 'syn', midi: 'Y', sysex: '00 02 4A',
    cpu: [], archives: ['w3_2_0d.zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  {
    id: 'groove-synthesis-3rd-wave-8m', maker: 'Groove Synthesis', model: '3rd Wave 8M', type: 'syn', midi: 'Y', sysex: '00 02 4A',
    cpu: [], archives: ['w3_8Mv2_0d.zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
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
  // The S01: eight banks of one sample (docs/devices/akai-s01.md).
  {
    id: 'akai-s01', maker: 'Akai', model: 'S01', type: 'smp', midi: 'Y', sysex: '47',
    cpu: ['Mitsubishi 740', 'DSP56001'], archives: ['Akai/S01/AKAI S01 Eeproms (Dual AM27C256).zip'], evidence: { added: 'by hand, 2026-12-26; docs/devices/akai-s01.md' }, strings: [],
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
  // The FZ-10M and FZ-20M: the FZ-1 as racks, 2 MB inside, each with its own build of the OS (docs/devices/casio-fz1.md).
  {
    id: 'casio-fz10m', maker: 'Casio', model: 'FZ-10M', type: 'smp', midi: 'Y', sysex: '44',
    cpu: ['NEC V50'], archives: ['Casio/FZ-10M/Casio FZ-1 FZ-10M FZ-20M (MAME fz1 merged).zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  {
    id: 'casio-fz20m', maker: 'Casio', model: 'FZ-20M', type: 'smp', midi: 'Y', sysex: '44',
    cpu: ['NEC V50'], archives: ['Casio/FZ-10M/Casio FZ-1 FZ-10M FZ-20M (MAME fz1 merged).zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  // From their MIDI Implementations and user's guides (docs/devices/casio-ctk-6000.md).
  { id: 'casio-ctk-6000', maker: 'Casio', model: 'CTK-6000 / WK-6500', type: 'arr', midi: 'Y', sysex: '44', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'casio-ctk-7000', maker: 'Casio', model: 'CTK-7000 / WK-7500', type: 'arr', midi: 'Y', sysex: '44', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'casio-ctk-6200', maker: 'Casio', model: 'CTK-6200 / CTK-6300 / WK-6600', type: 'arr', midi: 'Y', sysex: '44', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'casio-ctk-7200', maker: 'Casio', model: 'CTK-7200 / CTK-7300 / WK-7600', type: 'arr', midi: 'Y', sysex: '44', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'casio-at-3', maker: 'Casio', model: 'AT-3 / AT-5', type: 'arr', midi: 'Y', sysex: '44', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // From their MIDI Implementation (docs/devices/casio-wk-3800.md).
  { id: 'casio-wk-3800', maker: 'Casio', model: 'WK-3300 / WK-3800 / WK-8000', type: 'arr', midi: 'Y', sysex: '44', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'casio-px-575r', maker: 'Casio', model: 'PX-410R / PX-575R', type: 'arr', midi: 'Y', sysex: '44', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // From its MIDI Implementation (docs/devices/casio-mz-2000.md).
  { id: 'casio-mz-2000', maker: 'Casio', model: 'MZ-2000', type: 'arr', midi: 'Y', sysex: '44', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // From their MIDI Implementations (docs/devices/casio-ctk-4000.md).
  { id: 'casio-ctk-4000', maker: 'Casio', model: 'CTK-4000 / CTK-5000', type: 'arr', midi: 'Y', sysex: '44', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'casio-ctk-4200', maker: 'Casio', model: 'CTK-4200 / CTK-5300', type: 'arr', midi: 'Y', sysex: '44', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // From their manuals (docs/devices/yamaha-p-120.md, yamaha-p-100.md).
  { id: 'yamaha-cp33', maker: 'Yamaha', model: 'CP33', type: 'pno', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'yamaha-p-120', maker: 'Yamaha', model: 'P-120', type: 'pno', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'yamaha-p-80', maker: 'Yamaha', model: 'P-80', type: 'pno', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'yamaha-p-100', maker: 'Yamaha', model: 'P-100', type: 'pno', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // From their manuals (docs/devices/yamaha-electone.md, hammond-xk3.md, roland-ca30.md).
  { id: 'yamaha-electone-els-01', maker: 'Yamaha', model: 'Electone ELS-01', type: 'pno', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'yamaha-electone-el-900m', maker: 'Yamaha', model: 'Electone EL-900m', type: 'pno', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'yamaha-electone-el-57', maker: 'Yamaha', model: 'Electone EL-57', type: 'pno', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'hammond-xk3', maker: 'Hammond', model: 'XK-3', type: 'pno', midi: 'Y', sysex: '55', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'hammond-xb2', maker: 'Hammond', model: 'XB-2', type: 'pno', midi: 'Y', sysex: '55', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'roland-ca30', maker: 'Roland', model: 'CA-30', type: 'arr', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // From their manuals (docs/devices/roland-e96.md, roland-em15.md).
  { id: 'roland-e96', maker: 'Roland', model: 'E-96', type: 'arr', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // E-28; E-500, E-500 OR, E-300 and KR-75 (one sound source), from their manuals (docs/devices/roland-e28.md, roland-e500.md)
  { id: 'roland-e28', maker: 'Roland', model: 'E-28', type: 'arr', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30; from documents' }, strings: [] },
  { id: 'roland-e500', maker: 'Roland', model: 'E-500', type: 'arr', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30; from documents' }, strings: [] },
  { id: 'roland-e500or', maker: 'Roland', model: 'E-500 OR', type: 'arr', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30; from documents' }, strings: [] },
  { id: 'roland-e300', maker: 'Roland', model: 'E-300', type: 'arr', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30; from documents' }, strings: [] },
  // Home pianos, organs and arrangers from their manuals (docs/devices/roland-kr375.md, roland-at20r.md, roland-small-piano.md, roland-em20.md)
  { id: 'roland-kr375', maker: 'Roland', model: 'KR-375', type: 'pno', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30; from documents' }, strings: [] },
  { id: 'roland-hp555g', maker: 'Roland', model: 'HP-555G', type: 'pno', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30; from documents' }, strings: [] },
  { id: 'roland-at20r', maker: 'Roland', model: 'Atelier AT-20R', type: 'pno', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30; from documents' }, strings: [] },
  { id: 'roland-at30r', maker: 'Roland', model: 'Atelier AT-30R', type: 'pno', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30; from documents' }, strings: [] },
  { id: 'roland-hp330', maker: 'Roland', model: 'HP-330', type: 'pno', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30; from documents' }, strings: [] },
  { id: 'roland-hp530', maker: 'Roland', model: 'HP-530', type: 'pno', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30; from documents' }, strings: [] },
  { id: 'roland-hp245', maker: 'Roland', model: 'HP-245', type: 'pno', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30; from documents' }, strings: [] },
  { id: 'roland-fp9', maker: 'Roland', model: 'FP-9', type: 'pno', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30; from documents' }, strings: [] },
  { id: 'roland-c20', maker: 'Roland', model: 'C-20', type: 'pno', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30; from documents' }, strings: [] },
  { id: 'roland-c50', maker: 'Roland', model: 'C-50', type: 'pno', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30; from documents' }, strings: [] },
  { id: 'roland-em20', maker: 'Roland', model: 'EM-20', type: 'arr', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30; from documents' }, strings: [] },
  { id: 'roland-em30', maker: 'Roland', model: 'EM-30', type: 'arr', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30; from documents' }, strings: [] },
  { id: 'roland-em50', maker: 'Roland', model: 'EM-50', type: 'arr', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30; from documents' }, strings: [] },
  { id: 'roland-kr75', maker: 'Roland', model: 'KR-75', type: 'pno', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30; from documents' }, strings: [] },
  { id: 'roland-e86', maker: 'Roland', model: 'E-86', type: 'arr', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'roland-ra95', maker: 'Roland', model: 'RA-95', type: 'arr', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'roland-em15', maker: 'Roland', model: 'EM-15', type: 'arr', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'roland-em10', maker: 'Roland', model: 'EM-10', type: 'arr', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // From their manuals (docs/devices/kawai-mp9000.md).
  { id: 'kawai-mp9000', maker: 'Kawai', model: 'MP9000', type: 'pno', midi: 'Y', sysex: '40', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'kawai-mp9500', maker: 'Kawai', model: 'MP9500', type: 'pno', midi: 'Y', sysex: '40', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // From its manual (docs/devices/yamaha-ds55.md).
  { id: 'yamaha-ds55', maker: 'Yamaha', model: 'DS55', type: 'syn', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // From its manual (docs/devices/yamaha-spx2000.md).
  { id: 'yamaha-spx2000', maker: 'Yamaha', model: 'SPX2000', type: 'fx', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // From their manuals (docs/devices/kiwi-technics.md).
  { id: 'kiwi-technics-kiwisix', maker: 'Kiwi Technics', model: 'KiwiSix', type: 'syn', midi: 'Y', sysex: '00 21 16', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'kiwi-technics-kiwi-3p', maker: 'Kiwi Technics', model: 'Kiwi-3P', type: 'syn', midi: 'Y', sysex: '00 21 16', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'kiwi-technics-kiwi-8p', maker: 'Kiwi Technics', model: 'Kiwi-8P', type: 'syn', midi: 'Y', sysex: '00 21 16', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'kiwi-technics-kiwi-1000', maker: 'Kiwi Technics', model: 'Kiwi-1000', type: 'syn', midi: 'Y', sysex: '00 21 16', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // From its MIDI implementation and Reference Manual (docs/devices/boss-sde3000d.md).
  { id: 'boss-sde3000d', maker: 'Boss', model: 'SDE-3000D', type: 'fx', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // From their manuals (docs/devices/boss-rv70.md, boss-gs10.md, boss-dr770.md).
  { id: 'boss-rv70', maker: 'Boss', model: 'RV-70', type: 'fx', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'boss-gs10', maker: 'Boss', model: 'GS-10', type: 'fx', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'boss-dr770', maker: 'Boss', model: 'DR-770', type: 'drm', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // From its manual (docs/devices/fender-cyber-twin-se.md).
  { id: 'fender-cyber-twin-se', maker: 'Fender', model: 'Cyber-Twin SE', type: 'fx', midi: 'Y', sysex: '08', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // From its manual (docs/devices/antares-atr-1.md).
  { id: 'antares-atr-1', maker: 'Antares', model: 'ATR-1', type: 'fx', midi: 'Y', sysex: '00 01 26', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // The R3, from its controller list (docs/devices/korg-r3.md).
  { id: 'korg-r3', maker: 'Korg', model: 'R3', type: 'syn', midi: 'Y', sysex: '42', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30; from documents' }, strings: [] },
  // The ER-1, from its NRPN list (docs/devices/korg-electribe-er-1.md).
  { id: 'korg-electribe-er-1', maker: 'Korg', model: 'ELECTRIBE R, ER-1', type: 'drm', midi: 'Y', sysex: '42', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30; from documents' }, strings: [] },
  // The analog volcas, from lists of their controllers (docs/devices/korg-volca-cc.md).
  { id: 'korg-volca-keys', maker: 'Korg', model: 'volca keys', type: 'syn', midi: 'Y', sysex: '42', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'korg-volca-bass', maker: 'Korg', model: 'volca bass', type: 'syn', midi: 'Y', sysex: '42', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'korg-volca-beats', maker: 'Korg', model: 'volca beats', type: 'drm', midi: 'Y', sysex: '42', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'korg-volca-kick', maker: 'Korg', model: 'volca kick', type: 'drm', midi: 'Y', sysex: '42', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // Effects units that take controllers only, from their manuals (docs/devices/tc-electronic-m350.md, zoom-rfx-2000.md, yamaha-rev100.md, behringer-dsp8024.md).
  { id: 'tc-electronic-m350', maker: 'TC Electronic', model: 'M350', type: 'fx', midi: 'Y', sysex: '00 20 1F', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'zoom-rfx-2000', maker: 'Zoom', model: 'RFX-2000', type: 'fx', midi: 'Y', sysex: '52', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'yamaha-rev100', maker: 'Yamaha', model: 'REV100', type: 'fx', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'behringer-dsp8024-ultracurve-pro', maker: 'Behringer', model: 'DSP8024 Ultracurve Pro', type: 'fx', midi: 'Y', sysex: '00 20 32', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // From their manuals (docs/devices/boss-dr202.md, future-retro-777.md, pioneer-dj-djs-1000.md).
  { id: 'boss-dr202', maker: 'Boss', model: 'DR-202', type: 'drm', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'future-retro-777', maker: 'Future Retro', model: '777', type: 'syn', midi: 'Y', sysex: '', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'alphatheta-chordcat', maker: 'AlphaTheta', model: 'Chordcat', type: 'syn', midi: 'Y', sysex: '', cpu: [], archives: ['Chordcat_v141_Win.zip'], evidence: { added: 'by hand, 2026-12-30, from its firmware' }, strings: [] }, // docs/devices/alphatheta-chordcat.md
  { id: 'pioneer-dj-djs-1000', maker: 'Pioneer DJ', model: 'DJS-1000', type: 'smp', midi: 'Y', sysex: '', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // From its own OS 1.52 (docs/devices/oberheim-ob12.md).
  { id: 'oberheim-ob12', maker: 'Oberheim', model: 'OB-12', type: 'syn', midi: 'Y', sysex: '31', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from its OS' }, strings: [] },
  // From their own OS, 1.11 and 1.12 (docs/devices/jomox-moonwind.md).
  { id: 'jomox-moonwind', maker: 'Jomox', model: 'MoonWind', type: 'fx', midi: 'Y', sysex: '31 3F 77', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from its OS' }, strings: [] },
  { id: 'jomox-moonwind-mk2', maker: 'Jomox', model: 'MoonWind Mk II', type: 'fx', midi: 'Y', sysex: '31 3F 78', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from its OS' }, strings: [] },
  // From its manual and its OS V4.55, read (docs/devices/ketron-sd2.md).
  { id: 'ketron-sd2', maker: 'Ketron', model: 'SD2', type: 'syn', midi: 'Y', sysex: '26 7B', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from its manual' }, strings: [] },
  // Its OS 5.4C runs in our emulator (docs/devices/ketron-audya.md).
  { id: 'ketron-audya', maker: 'Ketron', model: 'Audya', type: 'arr', midi: 'Y', sysex: '26 7B', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29' }, strings: [] },
  // Their OS 1.09 runs in our emulator, one program for each board (docs/devices/viscount-legend.md).
  { id: 'viscount-legend', maker: 'Viscount', model: 'Legend', type: 'pno', midi: 'Y', sysex: '31 1E', cpu: ['Cortex-M3'], archives: [], evidence: { added: 'by hand, 2026-12-30; from its OS' }, strings: [] },
  { id: 'viscount-legend-live', maker: 'Viscount', model: 'Legend Live', type: 'pno', midi: 'Y', sysex: '31 1E', cpu: ['Cortex-M3'], archives: [], evidence: { added: 'by hand, 2026-12-30; from its OS' }, strings: [] },
  { id: 'viscount-legend-solo', maker: 'Viscount', model: 'Legend Solo', type: 'pno', midi: 'Y', sysex: '31 1E', cpu: ['Cortex-M3'], archives: [], evidence: { added: 'by hand, 2026-12-30; from its OS' }, strings: [] },
  { id: 'viscount-legend-exp', maker: 'Viscount', model: 'Legend Exp', type: 'pno', midi: 'Y', sysex: '31 1E', cpu: ['Cortex-M3'], archives: [], evidence: { added: 'by hand, 2026-12-30; from its OS' }, strings: [] },
  // Their OS 1.07 runs in our emulator, one program for all four (docs/devices/viscount-legend-soul.md).
  { id: 'viscount-legend-soul-273', maker: 'Viscount', model: 'Legend Soul 273', type: 'pno', midi: 'Y', sysex: '31 1E', cpu: ['Cortex-M4'], archives: [], evidence: { added: 'by hand, 2026-12-30; from its OS' }, strings: [] },
  { id: 'viscount-legend-soul-261', maker: 'Viscount', model: 'Legend Soul 261', type: 'pno', midi: 'Y', sysex: '31 1E', cpu: ['Cortex-M4'], archives: [], evidence: { added: 'by hand, 2026-12-30; from its OS' }, strings: [] },
  { id: 'viscount-legend-273', maker: 'Viscount', model: 'Legend 273', type: 'pno', midi: 'Y', sysex: '31 1E', cpu: ['Cortex-M4'], archives: [], evidence: { added: 'by hand, 2026-12-30; from its OS' }, strings: [] },
  { id: 'viscount-legend-261', maker: 'Viscount', model: 'Legend 261', type: 'pno', midi: 'Y', sysex: '31 1E', cpu: ['Cortex-M4'], archives: [], evidence: { added: 'by hand, 2026-12-30; from its OS' }, strings: [] },
  // Its OS 1.17 runs in our emulator (docs/devices/viscount-legend-70s.md).
  { id: 'viscount-legend-70s', maker: 'Viscount', model: "Legend '70s", type: 'pno', midi: 'Y', sysex: '31 1C', cpu: ['Cortex-M4'], archives: [], evidence: { added: 'by hand, 2026-12-30; from its OS' }, strings: [] },
  // Its OS 1.06 runs in our emulator (docs/devices/viscount-legend-one.md).
  { id: 'viscount-legend-one', maker: 'Viscount', model: 'Legend One', type: 'pno', midi: 'Y', sysex: '', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29' }, strings: [] },
  // One program for all, run in our emulator (docs/devices/ketron-sd9.md).
  { id: 'ketron-sd7', maker: 'Ketron', model: 'SD7', type: 'arr', midi: 'Y', sysex: '', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29' }, strings: [] },
  { id: 'ketron-sd9', maker: 'Ketron', model: 'SD9', type: 'arr', midi: 'Y', sysex: '', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29' }, strings: [] },
  { id: 'ketron-sd40', maker: 'Ketron', model: 'SD40', type: 'arr', midi: 'Y', sysex: '', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29' }, strings: [] },
  { id: 'ketron-sd60', maker: 'Ketron', model: 'SD60', type: 'arr', midi: 'Y', sysex: '', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29' }, strings: [] },
  { id: 'ketron-sd90', maker: 'Ketron', model: 'SD90', type: 'arr', midi: 'Y', sysex: '', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29' }, strings: [] },
  // From its manual (docs/devices/roland-a90ex.md).
  { id: 'roland-a90ex', maker: 'Roland', model: 'A-90EX', type: 'pno', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // docs/devices/gem-genesys.md
  { id: 'gem-genesys', maker: 'GEM', model: 'Genesys Ensemble Grand', type: 'arr', midi: 'Y', sysex: '2F', cpu: ['68360 (CPU32+)'], archives: ['GEM/Genesys Ensemble Grand/Genesys_Ens_Grand_1_03.zip'], evidence: { added: 'by hand, 2026-12-30' }, strings: [] },
  // Groove keyboard, send only, from its documents (docs/devices/roland-eg101.md)
  { id: 'roland-eg101', maker: 'Roland', model: 'EG-101', type: 'arr', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30' }, strings: [] },
  // From its manual (docs/devices/roland-at80.md).
  { id: 'roland-at80', maker: 'Roland', model: 'Atelier AT-80 / AT-90', type: 'pno', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // From its manual (docs/devices/yamaha-psr-6700.md).
  { id: 'yamaha-psr-6700', maker: 'Yamaha', model: 'PSR-6700', type: 'arr', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // From their manuals (docs/devices/kawai-spectra.md, roland-hp1000s.md).
  { id: 'kawai-spectra', maker: 'Kawai', model: 'Spectra KC10', type: 'syn', midi: 'Y', sysex: '40', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'roland-hp1000s', maker: 'Roland', model: 'HP-1000S', type: 'pno', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'roland-hp3500s', maker: 'Roland', model: 'HP-3500S / 4000S / 5000S', type: 'pno', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // From their manuals (docs/devices/roland-e30.md, rodgers-insignia-577.md, kawai-xd5.md).
  { id: 'roland-e30', maker: 'Roland', model: 'E-30', type: 'arr', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'rodgers-insignia-557', maker: 'Rodgers', model: 'Insignia 557', type: 'pno', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'rodgers-insignia-577', maker: 'Rodgers', model: 'Insignia 577', type: 'pno', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'kawai-xd5', maker: 'Kawai', model: 'XD-5', type: 'drm', midi: 'Y', sysex: '40', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // From their manuals (docs/devices/yamaha-psr-8000.md, yamaha-cp300.md, yamaha-p-250.md).
  { id: 'yamaha-psr-8000', maker: 'Yamaha', model: 'PSR-8000', type: 'arr', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'yamaha-psr-3000', maker: 'Yamaha', model: 'PSR-3000', type: 'arr', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30; update 1.80' }, strings: [] },
  { id: 'yamaha-psr-s900', maker: 'Yamaha', model: 'PSR-S900', type: 'arr', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30; update 1.30' }, strings: [] },
  { id: 'yamaha-cvp-609', maker: 'Yamaha', model: 'Clavinova CVP-609', type: 'arr', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30; update 1.23' }, strings: [] },
  { id: 'yamaha-psr-s950', maker: 'Yamaha', model: 'PSR-S950', type: 'arr', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30; update 1.04' }, strings: [] },
  { id: 'yamaha-psr-9000', maker: 'Yamaha', model: 'PSR-9000', type: 'arr', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30; update 3.06' }, strings: [] },
  { id: 'yamaha-cp300', maker: 'Yamaha', model: 'CP300', type: 'pno', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'yamaha-p-250', maker: 'Yamaha', model: 'P-250', type: 'pno', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // From their MIDI Reference (docs/devices/yamaha-cvp-709.md).
  { id: 'yamaha-cvp-709', maker: 'Yamaha', model: 'Clavinova CVP-709', type: 'arr', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'yamaha-cvp-705', maker: 'Yamaha', model: 'Clavinova CVP-705', type: 'arr', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'yamaha-cvp-701', maker: 'Yamaha', model: 'Clavinova CVP-701', type: 'arr', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // From their Data Lists (docs/devices/yamaha-cvp-209.md).
  { id: 'yamaha-cvp-209', maker: 'Yamaha', model: 'Clavinova CVP-209', type: 'arr', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'yamaha-cvp-207', maker: 'Yamaha', model: 'Clavinova CVP-207', type: 'arr', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'yamaha-cvp-205', maker: 'Yamaha', model: 'Clavinova CVP-205 / CVP-203', type: 'arr', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'yamaha-cvp-309', maker: 'Yamaha', model: 'Clavinova CVP-309 / CVP-307', type: 'arr', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'yamaha-cvp-305', maker: 'Yamaha', model: 'Clavinova CVP-305', type: 'arr', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'yamaha-cvp-303', maker: 'Yamaha', model: 'Clavinova CVP-303', type: 'arr', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'yamaha-cvp-301', maker: 'Yamaha', model: 'Clavinova CVP-301', type: 'arr', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'yamaha-cvp-409', maker: 'Yamaha', model: 'Clavinova CVP-409 / CVP-407', type: 'arr', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'yamaha-cvp-405', maker: 'Yamaha', model: 'Clavinova CVP-405', type: 'arr', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'yamaha-cvp-403', maker: 'Yamaha', model: 'Clavinova CVP-403', type: 'arr', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'yamaha-cvp-401', maker: 'Yamaha', model: 'Clavinova CVP-401', type: 'arr', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'yamaha-cvp-509', maker: 'Yamaha', model: 'Clavinova CVP-509', type: 'arr', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'yamaha-cvp-505', maker: 'Yamaha', model: 'Clavinova CVP-505', type: 'arr', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'yamaha-cvp-503', maker: 'Yamaha', model: 'Clavinova CVP-503', type: 'arr', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'yamaha-cvp-501', maker: 'Yamaha', model: 'Clavinova CVP-501', type: 'arr', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'yamaha-psr-1000', maker: 'Yamaha', model: 'PSR-1000', type: 'arr', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'yamaha-psr-1100', maker: 'Yamaha', model: 'PSR-1100', type: 'arr', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'yamaha-psr-2100', maker: 'Yamaha', model: 'PSR-2100', type: 'arr', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // From their MIDI Implementation (docs/devices/casio-ct-s500.md).
  { id: 'casio-ct-s500', maker: 'Casio', model: 'CT-S500', type: 'arr', midi: 'Y', sysex: '44', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'casio-ct-s1000v', maker: 'Casio', model: 'CT-S1000V', type: 'arr', midi: 'Y', sysex: '44', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // From its MIDI Implementation (docs/devices/casio-mz-x500.md).
  { id: 'casio-mz-x500', maker: 'Casio', model: 'MZ-X300 / MZ-X500', type: 'arr', midi: 'Y', sysex: '44', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30; from documents' }, strings: [] },
  // From its MIDI Implementation and tutorial (docs/devices/casio-px-5s.md).
  {
    id: 'casio-px-5s', maker: 'Casio', model: 'Privia PX-5S', type: 'pno', midi: 'Y', sysex: '44',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [],
  },
  // The XW-P1: OS 1.11 from the maker's updater (docs/devices/casio-xw-p1.md).
  {
    id: 'casio-xw-p1', maker: 'Casio', model: 'XW-P1', type: 'syn', midi: 'Y', sysex: '44',
    cpu: ['ARM (v4T)'], archives: ['Casio/XW-P1/XW-P1 Updater for Win-1_11-131218.zip'], evidence: { added: 'by hand, 2026-12-24' }, strings: [],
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
  // The ZEN-Core grooveboxes: tones and kits by addresses others found (docs/devices/roland-mc707.md).
  {
    id: 'roland-mc707', maker: 'Roland', model: 'MC-707', type: 'seq', midi: 'Y', sysex: '41',
    cpu: [], archives: ['roland/MC-707/mc707_sys_v182.zip'], evidence: { added: 'by hand, 2026-12-25' }, strings: [],
  },
  {
    id: 'roland-mc101', maker: 'Roland', model: 'MC-101', type: 'seq', midi: 'Y', sysex: '41',
    cpu: [], archives: ['roland/MC-101/mc101_sys_v182.zip'], evidence: { added: 'by hand, 2026-12-25' }, strings: [],
  },
  // The K1rII: the K1r with four outputs and a drum section, its own build of the same OS (docs/devices/kawai-k1.md).
  {
    id: 'kawai-k1r2', maker: 'Kawai', model: 'K1rII', type: 'syn', midi: 'Y', sysex: '40',
    cpu: ['uPD78310'], archives: ['Kawai K1R MK2 V1.0.zip'], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
  },
  // The A5000: the A4000 with six effects, 126 voices and two MIDI inputs, its own OS file (docs/devices/yamaha-a4000.md).
  {
    id: 'yamaha-a5000', maker: 'Yamaha', model: 'A5000', type: 'smp', midi: 'Y', sysex: '43',
    cpu: ['SH7043'], archives: ['Yamaha - A5000 - OSv1.5.zip'], evidence: { added: 'by hand, 2026-12-25' }, strings: [],
  },
  // The K4r: the K4 in a rack, its own build of the same OS (docs/devices/kawai-k4.md).
  {
    id: 'kawai-k4r', maker: 'Kawai', model: 'K4r', type: 'syn', midi: 'Y', sysex: '40',
    cpu: ['uPD78310'], archives: ['Kawai_K4r_ROM_v1.4_P207C.zip', 'Kawai k4r V1.3.zip', 'Kawai K4R V1.2.zip'], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
  },
  // The Ion: the Micron's bigger brother with four parts and a knob for most settings (docs/devices/alesis-ion.md).
  {
    id: 'alesis-ion', maker: 'Alesis', model: 'Ion', type: 'syn', midi: 'Y', sysex: '00 00 0E',
    cpu: ['ColdFire (MCF5206e)'], archives: ['Alesis/Ion/Ion_OS_v106.zip', 'Alesis/Ion/Ion_OS_v105.zip', 'Alesis/Ion/Ion_OS_v103.zip', 'Alesis/Ion/Ion_OS_v102.zip', 'Alesis/Ion/Ion_OS_v100.zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  // The DR-880: drum machine with bass and guitar effects (docs/devices/boss-dr880.md).
  {
    id: 'boss-dr880', maker: 'Boss', model: 'DR-880', type: 'drm', midi: 'Y', sysex: '41',
    cpu: ['V850E1'], archives: ['Boss/DR-880/DR880v2.00.zip'], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
  },
  // The VG-800 V-Guitar processor: from Roland's MIDI implementation, its main program is encrypted (docs/devices/boss-vg800.md).
  {
    id: 'boss-vg800', maker: 'Boss', model: 'VG-800', type: 'syn', midi: 'Y', sysex: '41',
    cpu: [], archives: ['Boss/VG-800/vg800_sys_v150.zip'], evidence: { added: 'by hand, 2026-12-26; docs/devices/boss-vg800.md' }, strings: [],
  },
  // The SY-1000: three guitar synthesizers and GT effects, guitar and bass modes (docs/devices/boss-sy1000.md).
  {
    id: 'boss-sy1000', maker: 'Boss', model: 'SY-1000', type: 'syn', midi: 'Y', sysex: '41',
    archives: ['Boss/SY-1000/sy1000_sys_v120.zip'], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
  },
  // The GT-10: guitar effects with two preamps and quick settings, on the VG-99's board (docs/devices/boss-gt10.md).
  {
    id: 'boss-gt10', maker: 'Boss', model: 'GT-10', type: 'gtr', midi: 'Y', sysex: '41',
    cpu: ['V850E1'], archives: ['Boss/GT-10/gt10_sys_v102.zip'], evidence: { added: 'by hand, 2026-12-25; docs/devices/boss-gt10.md' }, strings: [],
  },
  // The GT-1000 and GT-1000CORE: from Roland's MIDI implementation, their OS is encrypted (docs/devices/boss-gt1000.md).
  {
    id: 'boss-gt1000', maker: 'Boss', model: 'GT-1000', type: 'gtr', midi: 'Y', sysex: '41',
    cpu: [], archives: ['Boss/GT-1000/gt1000_sys_v402.zip'], evidence: { added: 'by hand, 2026-12-26; docs/devices/boss-gt1000.md' }, strings: [],
  },
  {
    id: 'boss-gt1000core', maker: 'Boss', model: 'GT-1000CORE', type: 'gtr', midi: 'Y', sysex: '41',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-26; docs/devices/boss-gt1000.md' }, strings: [],
  },
  // The GX-100 and GX-10: from Roland's MIDI implementation, their OS is encrypted (docs/devices/boss-gx100.md).
  {
    id: 'boss-gx100', maker: 'Boss', model: 'GX-100', type: 'gtr', midi: 'Y', sysex: '41',
    cpu: [], archives: ['Boss/GX-100/gx100_sys_v205.zip'], evidence: { added: 'by hand, 2026-12-28; docs/devices/boss-gx100.md' }, strings: [],
  },
  {
    id: 'boss-gx10', maker: 'Boss', model: 'GX-10', type: 'gtr', midi: 'Y', sysex: '41',
    cpu: [], archives: ['Boss/GX-10/gx10_sys_v106.zip'], evidence: { added: 'by hand, 2026-12-28; docs/devices/boss-gx100.md' }, strings: [],
  },
  // The GT-100: guitar effects with two preamps, the SY-300's code base (docs/devices/boss-gt100.md).
  {
    id: 'boss-gt100', maker: 'Boss', model: 'GT-100', type: 'gtr', midi: 'Y', sysex: '41',
    cpu: ['Cortex-M4'], archives: ['Boss/GT-100/gt100_sys_v212.zip'], evidence: { added: 'by hand, 2026-12-25; docs/devices/boss-gt100.md' }, strings: [],
  },
  // The GT-100's family: one OS, own settings (docs/devices/boss-gt001.md, boss-gt1.md, boss-ms3.md, boss-katana.md).
  {
    id: 'boss-gt001', maker: 'Boss', model: 'GT-001', type: 'gtr', midi: 'Y', sysex: '41',
    cpu: ['Cortex-M4'], archives: ['Boss/GT-001/gt001_sys_v110.zip'], evidence: { added: 'by hand, 2026-12-25; docs/devices/boss-gt001.md' }, strings: [],
  },
  {
    id: 'boss-gt1', maker: 'Boss', model: 'GT-1', type: 'gtr', midi: 'Y', sysex: '41',
    cpu: ['Cortex-M4'], archives: ['Boss/GT-1/gt1_sys_v109.zip'], evidence: { added: 'by hand, 2026-12-25; docs/devices/boss-gt1.md' }, strings: [],
  },
  {
    id: 'boss-ms3', maker: 'Boss', model: 'MS-3', type: 'gtr', midi: 'Y', sysex: '41',
    cpu: ['Cortex-M4'], archives: ['Boss/MS-3/ms3_sys_v121.zip'], evidence: { added: 'by hand, 2026-12-25; docs/devices/boss-ms3.md' }, strings: [],
  },
  {
    id: 'boss-katana', maker: 'Boss', model: 'Katana', type: 'gtr', midi: 'Y', sysex: '41',
    cpu: ['Cortex-M4'], archives: ['Boss/Katana/katana_sys_v400.zip'], evidence: { added: 'by hand, 2026-12-25; docs/devices/boss-katana.md' }, strings: [],
  },
  // From the page scripts of BOSS TONE STUDIO for SL-2 (docs/devices/boss-sl2.md).
  {
    id: 'boss-sl2', maker: 'Boss', model: 'SL-2', type: 'fx', midi: 'Y', sysex: '41',
    cpu: [], archives: [], evidence: { added: 'by hand, 2027-01-01; address map of BOSS TONE STUDIO for SL-2 1.0.0' }, strings: [],
  },
  // One OS for both (docs/devices/boss-dd500.md, boss-ve500.md).
  {
    id: 'boss-dd500', maker: 'Boss', model: 'DD-500', type: 'fx', midi: 'Y', sysex: '41',
    cpu: ['Cortex-M4'], archives: ['Boss/DD-500/dd500_sys_v203.zip'], evidence: { added: 'by hand, 2026-12-25; docs/devices/boss-dd500.md' }, strings: [],
  },
  {
    id: 'boss-ve500', maker: 'Boss', model: 'VE-500', type: 'voc', midi: 'Y', sysex: '41',
    cpu: ['Cortex-M4'], archives: ['Boss/VE-500/ve500_sys_v110.zip'], evidence: { added: 'by hand, 2026-12-25; docs/devices/boss-ve500.md' }, strings: [],
  },
  {
    id: 'boss-es8', maker: 'Boss', model: 'ES-8', type: 'fx', midi: 'Y', sysex: '41',
    cpu: ['Cortex-M3'], archives: ['Boss/ES-8/es8_sys_v205.zip'], evidence: { added: 'by hand, 2026-12-25; docs/devices/boss-es8.md' }, strings: [],
  },
  {
    id: 'boss-dd200', maker: 'Boss', model: 'DD-200', type: 'fx', midi: 'Y', sysex: '41',
    cpu: ['Cortex-M4'], archives: ['Boss/DD-200/dd200_sys_v114.zip'], evidence: { added: 'by hand, 2026-12-25; docs/devices/boss-dd200.md' }, strings: [],
  },
  {
    id: 'boss-rc505', maker: 'Boss', model: 'RC-505', type: 'fx', midi: 'Y', sysex: '41',
    cpu: ['Cortex-M4'], archives: ['Boss/RC-505/rc505_sys_v201.zip'], evidence: { added: 'by hand, 2026-12-25; docs/devices/boss-rc505.md' }, strings: [],
  },
  {
    id: 'boss-rc300', maker: 'Boss', model: 'RC-300', type: 'fx', midi: 'Y', sysex: '41',
    cpu: ['ARM'], archives: ['Boss/RC-300/rc300_sys_v105.zip'], evidence: { added: 'by hand, 2026-12-25; docs/devices/boss-rc300.md' }, strings: [],
  },
  {
    id: 'boss-rc50', maker: 'Boss', model: 'RC-50', type: 'fx', midi: 'Y', sysex: '',
    cpu: ['V850'], archives: ['Boss/RC-50/RC50_v101.zip'], evidence: { added: 'by hand, 2026-12-25; docs/devices/boss-rc50.md' }, strings: [],
  },
  // The 45000: a looper with four tracks and a mix down on an SD card (docs/devices/electro-harmonix-45000.md).
  { id: 'electro-harmonix-45000', maker: 'Electro-Harmonix', model: '45000', type: 'fx', midi: 'Y', sysex: '', cpu: ['Blackfin'], archives: ['Electro-Harmonix/45000/45000-update-24.zip'], evidence: { added: 'by hand, 2027-01-01; docs/devices/electro-harmonix-45000.md' }, strings: [] },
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
  // The DM10 drum module: a Blackfin, its OS and sound ROM as SysEx files (docs/devices/alesis-dm10.md).
  {
    id: 'alesis-dm10', maker: 'Alesis', model: 'DM10', type: 'drm', midi: 'Y', sysex: '00 00 0E',
    cpu: ['Blackfin'], archives: ['Alesis/DM10/DM10_Firmware_Updates_08052014.zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  // The Strike drum module: a Blackfin; its OS is inside the maker's update for Windows (docs/devices/alesis-strike.md).
  {
    id: 'alesis-strike', maker: 'Alesis', model: 'Strike', type: 'drm', midi: 'Y', sysex: '00 00 0E',
    cpu: ['Blackfin'], archives: ['Alesis/Strike/Strike_Feature_Update_v1.5_PC.zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  // The Strike MultiPad: kits as files on its own USB drive, no SysEx (docs/devices/alesis-strike-multipad.md).
  {
    id: 'alesis-strike-multipad', maker: 'Alesis', model: 'Strike MultiPad', type: 'drm', midi: 'Y', sysex: '',
    cpu: ['ARM'], archives: ['Alesis/Strike MultiPad/'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  // The EWI4000s: OS 2.4 and 2.3 run in an emulator; 100 sounds and the settings over MIDI (docs/devices/akai-ewi4000s.md).
  {
    id: 'akai-ewi4000s', maker: 'Akai', model: 'EWI4000s', type: 'syn', midi: 'Y', sysex: '47',
    cpu: ['Analog Devices Blackfin (ADSP-BF53x)'], archives: ['Akai/EWI4000s/ewi4ks_v2.4_00.zip', 'Akai/EWI4000s/ewi4000s_v2_3_00.zip'], evidence: { added: 'by hand, 2026-12-28' }, strings: [],
  },
  // The MPX16: kits and WAV files on its SD card, no SysEx (docs/devices/akai-mpx16.md).
  {
    id: 'akai-mpx16', maker: 'Akai', model: 'MPX16', type: 'smp', midi: 'Y', sysex: '',
    cpu: ['ARM'], archives: ['Akai/MPX16/'], evidence: { added: 'by hand, 2026-12-28' }, strings: [],
  },
  // The MPX8: kits and WAV files on its SD card, no SysEx (docs/devices/akai-mpx8.md).
  {
    id: 'akai-mpx8', maker: 'Akai', model: 'MPX8', type: 'smp', midi: 'Y', sysex: '',
    cpu: ['Dream SAM'], archives: ['Akai/MPX8/'], evidence: { added: 'by hand, 2026-12-28' }, strings: [],
  },
  // The SamplePad Pro: kits as files on its SD card, no SysEx (docs/devices/alesis-samplepad-pro.md).
  {
    id: 'alesis-samplepad-pro', maker: 'Alesis', model: 'SamplePad Pro', type: 'drm', midi: 'Y', sysex: '',
    cpu: ['ARM'], archives: ['Alesis/SamplePad Pro/'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  // The blackbox: presets as files on its SD card, no SysEx (docs/devices/1010music-blackbox.md).
  {
    id: '1010music-blackbox', maker: '1010music', model: 'Blackbox', type: 'smp', midi: 'Y', sysex: '',
    cpu: ['ARM'], archives: ['1010music/'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  // The nanobox Lemondrop: presets as files on its SD card, no SysEx (docs/devices/1010music-nanobox.md).
  {
    id: '1010music-lemondrop', maker: '1010music', model: 'Lemondrop', type: 'syn', midi: 'Y', sysex: '',
    cpu: ['ARM'], archives: ['1010music/'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  // The nanobox Fireball: presets as files on its SD card, no SysEx (docs/devices/1010music-nanobox.md).
  {
    id: '1010music-fireball', maker: '1010music', model: 'Fireball', type: 'syn', midi: 'Y', sysex: '',
    cpu: ['ARM'], archives: ['1010music/'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  // The nanobox Razzmatazz: presets as files on its SD card, no SysEx (docs/devices/1010music-nanobox.md).
  {
    id: '1010music-razzmatazz', maker: '1010music', model: 'Razzmatazz', type: 'drm', midi: 'Y', sysex: '',
    cpu: ['ARM'], archives: ['1010music/'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  // The nanobox Tangerine: presets as files on its SD card, no SysEx (docs/devices/1010music-nanobox.md).
  {
    id: '1010music-tangerine', maker: '1010music', model: 'Tangerine', type: 'smp', midi: 'Y', sysex: '',
    cpu: ['ARM'], archives: ['1010music/'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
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
  // Keyboards with the JV-2080's sounds, from their manuals (docs/devices/roland-xp30.md, roland-xp60.md).
  {
    id: 'roland-xp30', maker: 'Roland', model: 'XP-30', type: 'syn', midi: 'Y', sysex: '41',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-28; docs/devices/roland-xp30.md' }, strings: [],
  },
  {
    id: 'roland-xp60', maker: 'Roland', model: 'XP-60 / XP-80', type: 'syn', midi: 'Y', sysex: '41',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-28; docs/devices/roland-xp60.md' }, strings: [],
  },
  // An XV-5050 sound engine in the Fantom FA-76's frame, from its manual (docs/devices/roland-xv-2020.md).
  {
    id: 'roland-xv-2020', maker: 'Roland', model: 'XV-2020', type: 'syn', midi: 'Y', sysex: '41',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-28; docs/devices/roland-xv-2020.md' }, strings: [],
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
  // A keytar with ZEN-Core tones, from Roland's MIDI Implementation (docs/devices/roland-ax-edge.md).
  {
    id: 'roland-ax-edge', maker: 'Roland', model: 'AX-Edge', type: 'syn', midi: 'Y', sysex: '41',
    cpu: [], archives: ['Roland/AX-Edge/ax_edge_sys_v111.zip'], evidence: { added: 'by hand, 2026-12-25' }, strings: [],
  },
  // A virtual analog with ZEN-Core tones and an SH-101 model, from Roland's MIDI Implementation (docs/devices/roland-gaia2.md).
  {
    id: 'roland-gaia-2', maker: 'Roland', model: 'GAIA 2', type: 'syn', midi: 'Y', sysex: '41',
    cpu: [], archives: ['Roland/GAIA 2/gaia2_sys_v112.zip'], evidence: { added: 'by hand, 2026-12-25' }, strings: [],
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
  // The K2661: the K2600's editor with this unit's digital outputs and General MIDI sounds (docs/devices/kurzweil-k2661.md).
  {
    id: 'kurzweil-k2661', maker: 'Kurzweil', model: 'K2661', type: 'syn', midi: 'Y', sysex: '07',
    cpu: [], archives: ['Kurzweil/K2661/'], evidence: { added: 'by hand, 2026-12-23; from the OS 1.30 update' }, strings: [],
  },
  // The KSP8: an effects processor with the K2600's KDFX as a unit of its own (docs/devices/kurzweil-ksp8.md).
  {
    id: 'kurzweil-ksp8', maker: 'Kurzweil', model: 'KSP8', type: 'fx', midi: 'Y', sysex: '07',
    cpu: ['68331 (CPU32)'], archives: ['Kurzweil/KSP8/'], evidence: { added: 'by hand, 2026-12-24; from the OS 1.90 update' }, strings: [],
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
  // The PC2 (76 and 88 keys) and the PC1X: one definition (docs/devices/kurzweil-pc2.md).
  {
    id: 'kurzweil-pc2', maker: 'Kurzweil', model: 'PC2', type: 'syn', midi: 'Y', sysex: '07',
    cpu: ['CPU32'], archives: ['Kurzweil/PC2/'], evidence: { added: 'by hand, 2026-12-23; from the OS 4.00 update' }, strings: [],
  },
  {
    id: 'kurzweil-pc1x', maker: 'Kurzweil', model: 'PC1X', type: 'syn', midi: 'Y', sysex: '07',
    cpu: ['CPU32'], archives: ['Kurzweil/PC1X/'], evidence: { added: 'by hand, 2026-12-23; from the OS 2.02 update' }, strings: [],
  },
  // The PC3: an edit buffer, 32 layers, 16 zones (docs/devices/kurzweil-pc3.md).
  {
    id: 'kurzweil-pc3', maker: 'Kurzweil', model: 'PC3', type: 'syn', midi: 'Y', sysex: '07',
    cpu: ['SH-3'], archives: ['Kurzweil/PC3/'], evidence: { added: 'by hand, 2026-12-23; from the OS 2.21 update' }, strings: [],
  },
  // The PC361: the PC3's OS and editor, 61 keys (docs/devices/kurzweil-pc3.md).
  {
    id: 'kurzweil-pc361', maker: 'Kurzweil', model: 'PC361', type: 'syn', midi: 'Y', sysex: '07',
    cpu: ['SH-3'], archives: ['Kurzweil/PC3/'], evidence: { added: 'by hand, 2026-12-25; the OS 2.21 update is for the whole PC3 series' }, strings: [],
  },
  // The SP4-7 and SP76II: one OS file for both, on the PC3's engine (docs/devices/kurzweil-sp4-7.md).
  {
    id: 'kurzweil-sp4-7', maker: 'Kurzweil', model: 'SP4-7', type: 'syn', midi: 'Y', sysex: '07',
    cpu: ['SH-2A'], archives: ['Kurzweil/SP4-7/'], evidence: { added: 'by hand, 2026-12-25; OS 2.41' }, strings: [],
  },
  {
    id: 'kurzweil-sp76ii', maker: 'Kurzweil', model: 'SP76II', type: 'syn', midi: 'Y', sysex: '07',
    cpu: ['SH-2A'], archives: ['Kurzweil/SP4-7/'], evidence: { added: 'by hand, 2026-12-25; the OS 2.41 file names both units' }, strings: [],
  },
  // The Artis and Artis SE: the SP4-7's objects and messages with their own sounds (docs/devices/kurzweil-artis.md).
  {
    id: 'kurzweil-artis', maker: 'Kurzweil', model: 'Artis', type: 'syn', midi: 'Y', sysex: '07',
    cpu: ['SH-2A'], archives: ['Kurzweil/Artis/'], evidence: { added: 'by hand, 2026-12-25; OS 1.31' }, strings: [],
  },
  {
    id: 'kurzweil-artis-se', maker: 'Kurzweil', model: 'Artis SE', type: 'syn', midi: 'Y', sysex: '07',
    cpu: ['SH-2A'], archives: ['Kurzweil/Artis/'], evidence: { added: 'by hand, 2026-12-25; OS 1.11' }, strings: [],
  },
  {
    id: 'kurzweil-forte', maker: 'Kurzweil', model: 'Forte', type: 'syn', midi: 'Y', sysex: '07',
    cpu: ['SH-4A'], archives: ['Kurzweil/Forte/'], evidence: { added: 'by hand, 2026-12-26; OS 4.12' }, strings: [],
  },
  // The SP5-8: the SP4-7's objects and messages with its own sounds and controls (docs/devices/kurzweil-sp5-8.md).
  {
    id: 'kurzweil-sp5-8', maker: 'Kurzweil', model: 'SP5-8', type: 'syn', midi: 'Y', sysex: '07',
    cpu: ['SH-2A'], archives: ['Kurzweil/SP5-8/'], evidence: { added: 'by hand, 2026-12-28; OS 2.20' }, strings: [],
  },
  // The SP6: the Forte SE's code with its own sounds and controls (docs/devices/kurzweil-sp6.md).
  {
    id: 'kurzweil-sp6', maker: 'Kurzweil', model: 'SP6', type: 'syn', midi: 'Y', sysex: '07',
    cpu: ['SH-2A'], archives: ['Kurzweil/SP6/'], evidence: { added: 'by hand, 2026-12-26; OS 1.52' }, strings: [],
  },
  // The Forte SE: the PC4's kind of objects and messages with its own sounds (docs/devices/kurzweil-forte.md).
  {
    id: 'kurzweil-forte-se', maker: 'Kurzweil', model: 'Forte SE', type: 'syn', midi: 'Y', sysex: '07',
    cpu: ['SH-2A'], archives: ['Kurzweil/Forte SE/'], evidence: { added: 'by hand, 2026-12-25; OS 2.20' }, strings: [],
  },
  // The PC4, K2700 and K2088: one OS and one editor, each with its own sounds (docs/devices/kurzweil-pc4.md).
  {
    id: 'kurzweil-pc4', maker: 'Kurzweil', model: 'PC4', type: 'syn', midi: 'Y', sysex: '07',
    cpu: ['ARM'], archives: ['Kurzweil/PC4/'], evidence: { added: 'by hand, 2026-12-24; from the OS 2.00 update' }, strings: [],
  },
  {
    id: 'kurzweil-k2700', maker: 'Kurzweil', model: 'K2700', type: 'syn', midi: 'Y', sysex: '07',
    cpu: ['ARM'], archives: ['Kurzweil/K2700/'], evidence: { added: 'by hand, 2026-12-24; from the OS 2.01 update' }, strings: [],
  },
  {
    id: 'kurzweil-k2088', maker: 'Kurzweil', model: 'K2088', type: 'syn', midi: 'Y', sysex: '07',
    cpu: ['ARM'], archives: ['Kurzweil/K2088/'], evidence: { added: 'by hand, 2026-12-24; from the OS 1.07 update' }, strings: [],
  },
  // The Micro Modular: its own OS file, one slot, one bank (docs/devices/clavia-nordmodular.md).
  {
    id: 'clavia-micromodular', maker: 'Clavia', model: 'Micro Modular', type: 'syn', midi: 'Y', sysex: '33',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
  },
  // The Nord Modular G2, G2X and G2 Engine: one OS (docs/devices/clavia-nord-modular-g2.md).
  {
    id: 'clavia-nord-modular-g2', maker: 'Clavia', model: 'Nord Modular G2', type: 'syn', midi: 'Y', sysex: '33',
    cpu: ['ColdFire'], archives: ['Clavia/Nord Modular G2/'], evidence: { added: 'by hand, 2026-12-28; from the OS 1.62 update' }, strings: [],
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
  // The Poly-800 II: the generated catalog has it under the Poly-800 (docs/devices/korg-poly800.md).
  {
    id: 'korg-poly800ii', maker: 'Korg', model: 'Poly-800 II', type: 'syn', midi: 'Y', sysex: '42',
    cpu: ['8085'], archives: ['Korg Poly-800 II (851005).zip'], evidence: { added: 'by hand, 2026-12-24' }, strings: [],
  },
  // The PolyBrute and PolyBrute 12: one plain update archive, one message set (docs/devices/arturia-polybrute.md).
  {
    id: 'arturia-polybrute', maker: 'Arturia', model: 'PolyBrute', type: 'syn', midi: 'Y', sysex: '00 20 6B',
    cpu: ['STM32F4 (Cortex-M4F)'], archives: ['Arturia/PolyBrute/polybrute__3_1_1_1875.pbf'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  // The Deckard's Dream MK1 (OS 1.x) and MK2 (OS 2.x): one program format (docs/devices/black-corporation-deckards-dream.md).
  {
    id: 'black-corporation-deckards-dream', maker: 'Black Corporation', model: 'Deckard\'s Dream', type: 'syn', midi: 'Y', sysex: '00 48 06',
    cpu: ['STM32F4 (Cortex-M4F)'], archives: ['Black Corporation/Deckard\'s Dream/dd2.3.0.bin', 'Black Corporation/Deckard\'s Dream/dd1.5.0.bin'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  // The Kijimi and the Xerxes: one OS core (docs/devices/black-corporation-kijimi.md, black-corporation-xerxes.md).
  {
    id: 'black-corporation-kijimi', maker: 'Black Corporation', model: 'Kijimi', type: 'syn', midi: 'Y', sysex: '00 48 06',
    cpu: ['XMOS xCORE-200'], archives: ['Black Corporation/Kijimi/kijimi2.0.0.bin', 'Black Corporation/Kijimi/kijimi1.4.6_abb8d76.bin'], evidence: { added: 'by hand, 2026-12-25' }, strings: [],
  },
  {
    id: 'black-corporation-xerxes', maker: 'Black Corporation', model: 'Xerxes', type: 'syn', midi: 'Y', sysex: '00 48 06',
    cpu: ['XMOS xCORE-200'], archives: ['Black Corporation/Xerxes/xerxes1.1.1.bin'], evidence: { added: 'by hand, 2026-12-25' }, strings: [],
  },
  // The DeepMind 12, 6 and 12D: one firmware (encrypted) and one message set (docs/devices/behringer-deepmind12.md).
  {
    id: 'behringer-deepmind-12', maker: 'Behringer', model: 'DeepMind 12/6/12D', type: 'syn', midi: 'Y', sysex: '00 20 32',
    cpu: [], archives: ['Behringer/DeepMind 12/DeepMind-Firmware-v.1.1.2.zip'], evidence: { added: 'by hand, 2026-12-22' }, strings: [],
  },
  // The Neutron, program 2.0.3 (docs/devices/behringer-neutron.md).
  {
    id: 'behringer-neutron', maker: 'Behringer', model: 'Neutron', type: 'syn', midi: 'Y', sysex: '00 20 32',
    cpu: ['ARM'], archives: ['Behringer/Neutron'], evidence: { added: 'by hand, 2026-12-26; from its update 2.0.3 run in an emulator and the names in its app 1.0.1' }, strings: [],
  },
  // The settings of two analog synthesizers, from Behringer's quick start guides (docs/devices/behringer-poly-d.md).
  { id: 'behringer-poly-d', maker: 'Behringer', model: 'Poly D', type: 'syn', midi: 'Y', sysex: '00 20 32', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30; from documents' }, strings: [] },
  { id: 'behringer-wasp-deluxe', maker: 'Behringer', model: 'Wasp Deluxe', type: 'syn', midi: 'Y', sysex: '00 20 32', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30; from documents' }, strings: [] },
  // Three Kurzweils that take programs and controllers only, from their manuals (docs/devices/kurzweil-pc88.md).
  { id: 'kurzweil-pc88', maker: 'Kurzweil', model: 'PC88 / PC88mx', type: 'pno', midi: 'Y', sysex: '07', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30; from documents' }, strings: [] },
  { id: 'kurzweil-me-1', maker: 'Kurzweil', model: 'ME-1', type: 'pno', midi: 'Y', sysex: '07', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30; from documents' }, strings: [] },
  { id: 'kurzweil-micro-piano', maker: 'Kurzweil', model: 'MicroPiano', type: 'pno', midi: 'Y', sysex: '07', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30; from documents' }, strings: [] },
  // The Music Easel, from Buchla's 208MIDI implementation (docs/devices/buchla-music-easel.md).
  { id: 'buchla-music-easel', maker: 'Buchla', model: 'Music Easel', type: 'syn', midi: 'Y', sysex: '', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30; from documents' }, strings: [] },
  // The VP-550, from its owner's manual (docs/devices/roland-vp550.md).
  { id: 'roland-vp550', maker: 'Roland', model: 'VP-550', type: 'syn', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30; from documents' }, strings: [] },
  // The DX1, from its owner's manual and the DX5's format (docs/devices/yamaha-dx1.md).
  { id: 'yamaha-dx1', maker: 'Yamaha', model: 'DX1', type: 'syn', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30; from documents' }, strings: [] },
  // The Bass Station keyboard, from the form the Rack's program uses for it (docs/devices/novation-bassstation.md).
  { id: 'novation-bassstation', maker: 'Novation', model: 'Bass Station', type: 'syn', midi: 'Y', sysex: '00 20 29', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30; from the program of the Rack' }, strings: [] },
  // The Proteus/3, by the programs of the /1 and /2 (docs/devices/emu-proteus3.md).
  { id: 'emu-proteus3', maker: 'E-mu', model: 'Proteus/3', type: 'syn', midi: 'Y', sysex: '18', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30; from its sisters' }, strings: [] },
  // The SY22, by the programs of the SY35 and TG33 (docs/devices/yamaha-sy22.md).
  { id: 'yamaha-sy22', maker: 'Yamaha', model: 'SY22', type: 'syn', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30; from its sisters and its manual' }, strings: [] },
  // A plug-in board with its own MIDI port, from its manual (docs/devices/yamaha-plg100xg.md).
  { id: 'yamaha-plg100xg', maker: 'Yamaha', model: 'PLG100-XG', type: 'syn', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30; from documents' }, strings: [] },
  // The XK-1, from its manual (docs/devices/hammond-xk1.md).
  { id: 'hammond-xk1', maker: 'Hammond', model: 'XK-1', type: 'pno', midi: 'Y', sysex: '55', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30; from documents' }, strings: [] },
  // The Model D, program 1.0.5 (docs/devices/behringer-model-d.md).
  {
    id: 'behringer-model-d', maker: 'Behringer', model: 'Model D', type: 'syn', midi: 'Y', sysex: '00 20 32',
    cpu: ['ARM'], archives: ['Behringer/Model D'], evidence: { added: 'by hand, 2026-12-26; from its update 1.0.5 run in an emulator' }, strings: [],
  },
  // The DrumBrute, program 1.2.1 (docs/devices/arturia-drumbrute.md).
  {
    id: 'arturia-drumbrute', maker: 'Arturia', model: 'DrumBrute', type: 'drm', midi: 'Y', sysex: '00 20 6B',
    cpu: ['ARM'], archives: ['Arturia/DrumBrute'], evidence: { added: 'by hand, 2026-12-26; from its update 1.2.1 run in an emulator' }, strings: [],
  },
  // From the maker's manual 2.0; the update is scrambled (docs/devices/arturia-matrixbrute.md).
  {
    id: 'arturia-matrixbrute', maker: 'Arturia', model: 'MatrixBrute', type: 'syn', midi: 'Y', sysex: '',
    cpu: [], archives: ['Arturia/MatrixBrute'], evidence: { added: 'by hand, 2027-01-01; from its manual' }, strings: [],
  },
  // The MiniBrute 2 and 2S, program 1.0.18 (docs/devices/arturia-minibrute-2.md).
  {
    id: 'arturia-minibrute-2', maker: 'Arturia', model: 'MiniBrute 2', type: 'syn', midi: 'Y', sysex: '00 20 6B',
    cpu: ['ARM'], archives: ['Arturia/MiniBrute 2'], evidence: { added: 'by hand, 2026-12-26; from its update 1.0.18 run in an emulator' }, strings: [],
  },
  {
    id: 'arturia-minibrute-2s', maker: 'Arturia', model: 'MiniBrute 2S', type: 'syn', midi: 'Y', sysex: '00 20 6B',
    cpu: ['ARM'], archives: ['Arturia/MiniBrute 2'], evidence: { added: 'by hand, 2026-12-26; the same program as the MiniBrute 2' }, strings: [],
  },
  // The first Fantom, the FA-76 of 2001 (docs/devices/roland-fantom.md).
  {
    id: 'roland-fantom', maker: 'Roland', model: 'Fantom FA-76', type: 'syn', midi: 'Y', sysex: '41',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-26; from its MIDI Implementation 1.00, no update is known' }, strings: [],
  },
  // The RD-8 (MKI), OS 2.0.6 (docs/devices/behringer-rd8.md).
  {
    id: 'behringer-rd-8', maker: 'Behringer', model: 'RD-8', type: 'drm', midi: 'Y', sysex: '00 20 32',
    cpu: ['STM32F4 (Cortex-M4)'], archives: ['Behringer/RD-8/RD-8.bin'], evidence: { added: 'by hand, 2026-12-23; from its OS' }, strings: [],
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
  // The Leviasynths, from ASM's manual 1.2.1 and SysEx Specification 1.2.0; the program is encrypted (docs/devices/asm-leviasynth.md).
  {
    id: 'asm-leviasynth-keyboard', maker: 'ASM', model: 'Leviasynth Keyboard', type: 'syn', midi: 'Y', sysex: '00 20 2B',
    cpu: [], archives: ['ASM/'], evidence: { added: 'by hand, 2026-12-30; OS 1.2.1' }, strings: [],
  },
  {
    id: 'asm-leviasynth-desktop', maker: 'ASM', model: 'Leviasynth Desktop', type: 'syn', midi: 'Y', sysex: '00 20 2B',
    cpu: [], archives: ['ASM/'], evidence: { added: 'by hand, 2026-12-30; OS 1.2.1' }, strings: [],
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
  // The Nord Stage 3: control changes and program files (docs/devices/clavia-nordstage3.md).
  { id: 'clavia-nordstage3', maker: 'Clavia', model: 'Nord Stage 3', type: 'pno', midi: 'Y', sysex: '', cpu: ['ARM926'], archives: ['Clavia/Nord Stage 3/'], evidence: { added: 'by hand, 2026-12-30; from the OS 2.64 update' }, strings: [] },
  // The Nord Stage 4: control changes, NRPNs and program files (docs/devices/clavia-nordstage4.md).
  { id: 'clavia-nordstage4', maker: 'Clavia', model: 'Nord Stage 4', type: 'pno', midi: 'Y', sysex: '', cpu: ['ARM926'], archives: ['Clavia/Nord Stage 4/'], evidence: { added: 'by hand, 2026-12-30; from the OS 1.66 update' }, strings: [] },
  // The Nord Wave 2: control changes only (docs/devices/clavia-nordwave2.md).
  { id: 'clavia-nordwave2', maker: 'Clavia', model: 'Nord Wave 2', type: 'syn', midi: 'Y', sysex: '', cpu: ['ARM926'], archives: ['Clavia/Nord Wave 2/'], evidence: { added: 'by hand, 2026-12-30; from the OS 1.24 update' }, strings: [] },
  // The Nord C1 and C2 organs (docs/devices/clavia-nordc.md).
  { id: 'clavia-nordc1', maker: 'Clavia', model: 'Nord C1', type: 'pno', midi: 'Y', sysex: '33', cpu: ['MCF5407'], archives: ['Clavia/Nord C1 OS v1.12 Update.zip'], evidence: { added: 'by hand, 2026-12-30; from the OS 1.12 update' }, strings: [] },
  { id: 'clavia-nordc2', maker: 'Clavia', model: 'Nord C2', type: 'pno', midi: 'Y', sysex: '33', cpu: ['MCF5407'], archives: ['Clavia/Nord C2 OS v2.00 Update.zip'], evidence: { added: 'by hand, 2026-12-30; from the OS 2.00 update' }, strings: [] },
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
  // The Nord Electro 5 D and HP: one OS (docs/devices/clavia-nordelectro5.md).
  {
    id: 'clavia-nordelectro5', maker: 'Clavia', model: 'Nord Electro 5', type: 'pno', midi: 'Y', sysex: '33',
    cpu: ['MCF5407'], archives: ['Clavia/Nord Electro 5/'], evidence: { added: 'by hand, 2026-12-23; from the OS 2.04 update' }, strings: [],
  },
  // The Nord Electro 6: control changes and program files (docs/devices/clavia-nordelectro6.md).
  { id: 'clavia-nordelectro6', maker: 'Clavia', model: 'Nord Electro 6', type: 'pno', midi: 'Y', sysex: '', cpu: ['ARM926'], archives: ['Clavia/Nord Electro 6/'], evidence: { added: 'by hand, 2026-12-30; from the OS 2.66 update' }, strings: [] },
  // The Nord Electro 7: control changes and program files (docs/devices/clavia-nordelectro7.md).
  { id: 'clavia-nordelectro7', maker: 'Clavia', model: 'Nord Electro 7', type: 'pno', midi: 'Y', sysex: '', cpu: ['ARM926'], archives: ['Clavia/Electro 7 OS Update v1.40.zip'], evidence: { added: 'by hand, 2026-12-30; from the OS 1.40 update' }, strings: [] },
  // The Nord Piano 4 and the Nord Grand: control changes and program files (docs/devices/clavia-nordpiano4.md).
  { id: 'clavia-nordpiano4', maker: 'Clavia', model: 'Nord Piano 4', type: 'pno', midi: 'Y', sysex: '', cpu: ['ARM926'], archives: ['Clavia/Piano/Update Nord Piano 4 OS v2.66.zip'], evidence: { added: 'by hand, 2026-12-30; from the OS 2.66 update' }, strings: [] },
  { id: 'clavia-nordgrand', maker: 'Clavia', model: 'Nord Grand', type: 'pno', midi: 'Y', sysex: '', cpu: ['ARM926'], archives: ['Clavia/Update Nord Grand OS v1.68.zip'], evidence: { added: 'by hand, 2026-12-30; from the OS 1.68 update' }, strings: [] },
  // The Nord Piano 5: control changes and program files (docs/devices/clavia-nordpiano5.md).
  { id: 'clavia-nordpiano5', maker: 'Clavia', model: 'Nord Piano 5', type: 'pno', midi: 'Y', sysex: '', cpu: ['ARM926'], archives: ['Clavia/Piano/Update Nord Piano 5 OS v1.34.zip'], evidence: { added: 'by hand, 2026-12-30; from the OS 1.34 update' }, strings: [] },
  // The Nord Organ 3: control changes and program files (docs/devices/clavia-nordorgan3.md).
  { id: 'clavia-nordorgan3', maker: 'Clavia', model: 'Nord Organ 3', type: 'pno', midi: 'Y', sysex: '', cpu: ['ARM926'], archives: ['Clavia/Update Nord Organ3 OS v1.00.zip'], evidence: { added: 'by hand, 2026-12-30; from the OS 1.00 update' }, strings: [] },
  // The Nord Grand 2: control changes, NRPNs and program files (docs/devices/clavia-nordgrand2.md).
  { id: 'clavia-nordgrand2', maker: 'Clavia', model: 'Nord Grand 2', type: 'pno', midi: 'Y', sysex: '', cpu: ['ARM926'], archives: ['Clavia/Update Nord Grand 2 OS v1.22.zip'], evidence: { added: 'by hand, 2026-12-30; from the OS 1.22 update' }, strings: [] },
  // The Nord Piano, Piano 2 and Piano 3: one module (docs/devices/clavia-nordpiano123.md).
  { id: 'clavia-nordpiano', maker: 'Clavia', model: 'Nord Piano', type: 'pno', midi: 'Y', sysex: '33', cpu: ['MCF5407'], archives: ['Clavia/Piano/Update Nord Piano OS v1.50.zip'], evidence: { added: 'by hand, 2027-01-01; from the OS 1.50 update' }, strings: [] },
  { id: 'clavia-nordpiano2', maker: 'Clavia', model: 'Nord Piano 2', type: 'pno', midi: 'Y', sysex: '33', cpu: ['MCF5407'], archives: ['Clavia/Piano/Update Nord Piano 2 OS v1.22.zip'], evidence: { added: 'by hand, 2027-01-01; from the OS 1.22 update' }, strings: [] },
  { id: 'clavia-nordpiano3', maker: 'Clavia', model: 'Nord Piano 3', type: 'pno', midi: 'Y', sysex: '33', cpu: ['MCF5407'], archives: ['Clavia/Piano/Update Nord Piano 3 OS v2.04.zip'], evidence: { added: 'by hand, 2027-01-01; from the OS 2.04 update' }, strings: [] },
  // The Deluge with the community firmware c1.3.0, run in an emulator (docs/devices/synthstrom-deluge.md).
  {
    id: 'synthstrom-deluge', maker: 'Synthstrom', model: 'Deluge', type: 'drm', midi: 'Y', sysex: '00 21 7B',
    cpu: ['ARM Cortex-A9'], archives: ['Synthstrom/Deluge'], evidence: { added: 'by hand, 2026-12-28' }, strings: [],
  },
  // From the maker's user guide alone: the licence of its firmware forbids reading its program (docs/devices/m-audio-venom.md).
  {
    id: 'm-audio-venom', maker: 'M-Audio', model: 'Venom', type: 'syn', midi: 'Y', sysex: '00 01 05',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-28; from documents' }, strings: [],
  },
  // The OP-1 (patch files) and the OP-1 field (live), from documents (docs/devices/teenage-engineering-op-1.md, -op-1-field.md).
  {
    id: 'teenage-engineering-op-1', maker: 'Teenage Engineering', model: 'OP-1', type: 'syn', midi: 'Y', sysex: '',
    cpu: [], archives: ['Teenage Engineering/OP-1'], evidence: { added: 'by hand, 2026-12-28; from documents' }, strings: [],
  },
  {
    id: 'teenage-engineering-op-1-field', maker: 'Teenage Engineering', model: 'OP-1 field', type: 'syn', midi: 'Y', sysex: '',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-28; from documents' }, strings: [],
  },
  // Sounds, sound banks and patterns by SysEx, controllers both ways (docs/devices/sonicware-liven-xfm.md).
  {
    id: 'sonicware-liven-xfm', maker: 'Sonicware', model: 'Liven XFM', type: 'syn', midi: 'Y', sysex: '00 48 04',
    cpu: ['TI C674x'], archives: ['Sonicware/Liven XFM/LIVEN_XFM_SYSTEM_3_0_46.syx'], evidence: { added: 'by hand, 2026-12-30; system 3.0.46' }, strings: [],
  },
  // Drum kits and WAV files on its SD card, controllers over MIDI (docs/devices/sonicware-smpltrek.md).
  {
    id: 'sonicware-smpltrek', maker: 'Sonicware', model: 'SmplTrek', type: 'smp', midi: 'Y', sysex: '',
    cpu: ['TI C674x'], archives: ['Sonicware/SmplTrek/SmplTrek v3.2.174.zip'], evidence: { added: 'by hand, 2026-12-30; system 3.2' }, strings: [],
  },
  // Memory and pattern files, read from the data of its own system (docs/devices/sonicware-elz-1.md).
  {
    id: 'sonicware-elz-1', maker: 'Sonicware', model: 'ELZ_1', type: 'syn', midi: 'Y', sysex: '',
    cpu: [], archives: ['Sonicware/ELZ_1/ELZ_1 v7.0.zip'], evidence: { added: 'by hand, 2026-12-28; system 7.0' }, strings: [],
  },
  // The first LXR: both its programs are run in emulators (docs/devices/sonic-potions-lxr.md).
  {
    id: 'sonic-potions-lxr', maker: 'Sonic Potions', model: 'LXR', type: 'drm', midi: 'Y', sysex: '',
    cpu: ['ARM Cortex-M4', 'AVR'], archives: ['Sonic Potions/LXR'], evidence: { added: 'by hand, 2026-12-28' }, strings: [],
  },
  // The LXR-02 (docs/devices/erica-lxr02.md); the Sonic Potions LXR before it is another device.
  {
    id: 'erica-lxr02', maker: 'Erica Synths', model: 'LXR-02', type: 'drm', midi: 'Y', sysex: '',
    cpu: ['ARM Cortex-M7'], archives: ['Erica Synths/LXR-02'], evidence: { added: 'by hand, 2026-12-24' }, strings: [],
  },
  // Remote pages, not editors (docs/devices/erica-remote.md).
  {
    id: 'erica-syntrx2', maker: 'Erica Synths', model: 'Syntrx II', type: 'syn', midi: 'Y', sysex: '',
    cpu: ['ARM Cortex-M7'], archives: ['Erica Synths/Syntrx II'], evidence: { added: 'by hand, 2026-12-24' }, strings: [],
  },
  {
    id: 'erica-db01', maker: 'Erica Synths', model: 'Bassline DB-01', type: 'syn', midi: 'Y', sysex: '',
    cpu: ['ARM Cortex-M4'], archives: ['Erica Synths/Bassline DB-01'], evidence: { added: 'by hand, 2026-12-24' }, strings: [],
  },
  // The Perkons HD-01 (docs/devices/erica-perkons-hd01.md).
  {
    id: 'erica-perkons-hd01', maker: 'Erica Synths', model: 'Perkons HD-01', type: 'drm', midi: 'Y', sysex: '',
    cpu: ['ARM Cortex-M7 + M4'], archives: ['Erica Synths/Perkons HD-01'], evidence: { added: 'by hand, 2026-12-24' }, strings: [],
  },
  // The Nord Drum 2 and 3P: from the makers' manuals, banks and bank managers, their OS is scrambled (docs/devices/clavia-norddrum2.md).
  {
    id: 'clavia-norddrum2', maker: 'Clavia', model: 'Nord Drum 2', type: 'drm', midi: 'Y', sysex: '33',
    cpu: [], archives: ['Clavia/Nord Drum 2 OS v3.00 Update.zip'], evidence: { added: 'by hand, 2026-12-23; from the manual and the factory banks' }, strings: [],
  },
  {
    id: 'clavia-norddrum3p', maker: 'Clavia', model: 'Nord Drum 3P', type: 'drm', midi: 'Y', sysex: '33',
    cpu: [], archives: ['Clavia/Update Nord Drum 3 OS v1.24.zip'], evidence: { added: 'by hand, 2026-12-23; from the manual and the factory banks' }, strings: [],
  },
  // The Boss DS-330's program in a Sound Canvas (docs/devices/roland-sc33.md).
  {
    id: 'roland-sc33', maker: 'Roland', model: 'SC-33', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['H8/532'], archives: ['Roland/SC-33'], evidence: { added: 'by hand, 2026-12-23; from its ROMs' }, strings: [],
  },
  // The SC-88 without its user buttons, on a later OS (docs/devices/roland-sc88.md).
  {
    id: 'roland-sc88vl', maker: 'Roland', model: 'SC-88VL', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['H8/510'], archives: ['ROLAND_SC88_VL (1.04).zip'], evidence: { added: 'by hand, 2026-12-23; from its ROMs' }, strings: [],
  },
  // The SC-88 with a third tone map, insertion effects and patches (docs/devices/roland-sc88pro.md).
  {
    id: 'roland-sc88pro', maker: 'Roland', model: 'SC-88Pro', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['H8/510'], archives: ['Roland/SC-88Pro'], evidence: { added: 'by hand, 2026-12-23; from its ROMs' }, strings: [],
  },
  // The SC-88Pro with a keyboard (docs/devices/roland-sk88pro.md).
  {
    id: 'roland-sk88pro', maker: 'Roland', model: 'SK-88Pro', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['H8/510'], archives: ['Roland/SK-88Pro'], evidence: { added: 'by hand, 2026-12-23; from its program ROM' }, strings: [],
  },
  // The Sound Canvas with four groups of 16 parts and four tone maps (docs/devices/roland-sc8850.md).
  {
    id: 'roland-sc8850', maker: 'Roland', model: 'SC-8850', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['SH-2'], archives: ['Roland/SC-8850'], evidence: { added: 'by hand, 2026-12-23; from its ROMs' }, strings: [],
  },
  // The SC-8850 with two groups of parts and no display (docs/devices/roland-sc8820.md).
  {
    id: 'roland-sc8820', maker: 'Roland', model: 'SC-8820', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['SH-2'], archives: ['Roland/SC-8820'], evidence: { added: 'by hand, 2026-12-23; from its update' }, strings: [],
  },
  // The SC-8820's sound generator in a USB audio interface (docs/devices/roland-scd70.md).
  {
    id: 'roland-scd70', maker: 'Roland', model: 'SC-D70', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['SH-2'], archives: ['Roland/SC-D70'], evidence: { added: 'by hand, 2026-12-23; from its update' }, strings: [],
  },
  // An audio interface and mixer with the XV-5050's kind of sound generator (docs/devices/roland-sd90.md).
  {
    id: 'roland-sd90', maker: 'Roland', model: 'SD-90', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['SH-3'], archives: ['Roland/SD-90'], evidence: { added: 'by hand, 2026-12-24; from its update' }, strings: [],
  },
  // The SD-90's sound generator with user memories and without the mixer (docs/devices/roland-sd80.md).
  {
    id: 'roland-sd80', maker: 'Roland', model: 'SD-80', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['SH-3'], archives: ['Roland/SD-80'], evidence: { added: 'by hand, 2026-12-24; from its flash image' }, strings: [],
  },
  // Fantom-X6, X7 and X8: the XV family's sounds with a sequencer, pads and samples (docs/devices/roland-fantom-x.md).
  {
    id: 'roland-fantom-x', maker: 'Roland', model: 'Fantom-X', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['SH-4'], archives: ['Roland/Fantom-X'], evidence: { added: 'by hand, 2026-12-24; from its update' }, strings: [],
  },
  // Fantom-S and S88, the first of the line (docs/devices/roland-fantom-s.md).
  {
    id: 'roland-fantom-s', maker: 'Roland', model: 'Fantom-S', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['SH-4'], archives: ['Roland/Fantom-S'], evidence: { added: 'by hand, 2026-12-24; from its update' }, strings: [],
  },
  // The Fantom-X as a rack module: one sound in patch mode, no pads (docs/devices/roland-fantom-xr.md).
  {
    id: 'roland-fantom-xr', maker: 'Roland', model: 'Fantom-XR', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['SH-4'], archives: ['Roland/Fantom-X'], evidence: { added: 'by hand, 2026-12-24; from its update' }, strings: [],
  },
  // The smaller Fantom-X (docs/devices/roland-fantom-xa.md).
  {
    id: 'roland-fantom-xa', maker: 'Roland', model: 'Fantom-Xa', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['SH-4'], archives: ['Roland/Fantom-X'], evidence: { added: 'by hand, 2026-12-24; from its update' }, strings: [],
  },
  // The workstation after the Fantom-X, with live sets and studio sets (docs/devices/roland-fantom-g.md).
  {
    id: 'roland-fantom-g', maker: 'Roland', model: 'Fantom-G', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['SH-4A'], archives: ['Roland/Fantom-G'], evidence: { added: 'by hand, 2026-12-25; from its update' }, strings: [],
  },
  // JUNO-D6, D7 and D8 (2024): a ZEN-Core keyboard with eight parts and a sequencer (docs/devices/roland-juno-d6.md).
  {
    id: 'roland-juno-d6', maker: 'Roland', model: 'JUNO-D6', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['ARM'], archives: ['Roland/Juno-D6'], evidence: { added: 'by hand, 2026-12-25; from its MIDI document and its update' }, strings: [],
  },
  // FANTOM-06, 07 and 08 (2022): ZEN-Core and four other engines in 16 zones (docs/devices/roland-fantom-0.md).
  {
    id: 'roland-fantom-0', maker: 'Roland', model: 'FANTOM-0', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['ARM'], archives: ['Roland/FANTOM-06, 07, 08'], evidence: { added: 'by hand, 2026-12-25; from its MIDI document and its update' }, strings: [],
  },
  // FANTOM-6, 7 and 8 (2019): the FANTOM-0's map with V-Piano tones, analog filter, CV/Gate (docs/devices/roland-fantom-6.md).
  {
    id: 'roland-fantom-6', maker: 'Roland', model: 'FANTOM-6', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['ARM'], archives: ['Roland/FANTOM-6, 7, 8'], evidence: { added: 'by hand, 2026-12-26; from its MIDI document and its update' }, strings: [],
  },
  // The Fantom-X's sound blocks with other waves and presets, and a rhythm part in place of the pads (docs/devices/roland-juno-g.md).
  {
    id: 'roland-juno-g', maker: 'Roland', model: 'JUNO-G', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['SH-4'], archives: ['Roland/JUNO-G'], evidence: { added: 'by hand, 2026-12-24; from its update' }, strings: [],
  },
  // The JUNO-G's successor in sound: its blocks, 256 user patches and performances, a vocoder and auto pitch (docs/devices/roland-juno-ds.md).
  {
    id: 'roland-juno-ds', maker: 'Roland', model: 'JUNO-DS', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['SH-2A'], archives: ['Roland/JUNO-DS'], evidence: { added: 'by hand, 2026-12-25; from its update' }, strings: [],
  },
  // The JUNO-G as a stage keyboard: 256 user patches, two SRX boards, a song player (docs/devices/roland-juno-stage.md).
  {
    id: 'roland-juno-stage', maker: 'Roland', model: 'JUNO-STAGE', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['SH-2A'], archives: ['Roland/Juno-Stage'], evidence: { added: 'by hand, 2026-12-25; from its update' }, strings: [],
  },
  // The JUNO-Stage with fewer controllers (docs/devices/roland-juno-di.md).
  {
    id: 'roland-juno-di', maker: 'Roland', model: 'Juno-Di', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['SH-2A'], archives: ['Roland/Juno-Di'], evidence: { added: 'by hand, 2026-12-25; from its update' }, strings: [],
  },
  // Live sets of four layers, studio sets of 16 parts, an 8-track recorder; laid out as the INTEGRA-7 (docs/devices/roland-juno-gi.md).
  {
    id: 'roland-juno-gi', maker: 'Roland', model: 'JUNO-Gi', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['SH-2A'], archives: ['Roland/Juno-Gi'], evidence: { added: 'by hand, 2026-12-25; from its update' }, strings: [],
  },
  // A keytar with 256 Fantom patches, from Roland's MIDI Implementation (docs/devices/roland-ax-synth.md).
  { id: 'roland-ax-synth', maker: 'Roland', model: 'AX-Synth', type: 'syn', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30; from documents' }, strings: [] },
  // A keytar with 150 tones; favorites and settings in a backup on a USB memory (docs/devices/roland-ax09.md).
  {
    id: 'roland-ax09', maker: 'Roland', model: 'Lucina AX-09', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['SH-2A'], archives: ['Roland/Lucina AX-09/ax09_sys_v110.zip'], evidence: { added: 'by hand, 2026-12-25; docs/devices/roland-ax09.md' }, strings: [],
  },
  // A virtual analog with 64 user patches (docs/devices/roland-gaia.md).
  {
    id: 'roland-gaia-sh01', maker: 'Roland', model: 'GAIA SH-01', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['SH-2A'], archives: ['Roland/GAIA SH-01'], evidence: { added: 'by hand, 2026-12-25; docs/devices/roland-gaia.md' }, strings: [],
  },
  // A groovebox with the XV family's sounds: 16 parts, patterns as MIDI files (docs/devices/roland-mc909.md).
  {
    id: 'roland-mc909', maker: 'Roland', model: 'MC-909', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['SH-4'], archives: ['Roland/MC-909'], evidence: { added: 'by hand, 2026-12-24; from its update' }, strings: [],
  },
  // A stage organ with two ensemble parts; 64 favorites, stored on its panel only (docs/devices/roland-vr700.md).
  {
    id: 'roland-vr700', maker: 'Roland', model: 'VR-700', type: 'pno', midi: 'Y', sysex: '41',
    cpu: ['SH-2A'], archives: ['Roland/VR-700'], evidence: { added: 'by hand, 2026-12-24; from its update' }, strings: [],
  },
  // An organ with drawbars, a piano and a synth part; 64 registrations (docs/devices/roland-vr760.md).
  {
    id: 'roland-vr760', maker: 'Roland', model: 'VR-760', type: 'pno', midi: 'Y', sysex: '41',
    cpu: ['SH7709A'], archives: ['VR760v105.zip'], evidence: { added: 'by hand, 2026-12-24; from its update' }, strings: [],
  },
  // The small RD-700SX: 32 setups, from Roland's MIDI document; its program is not at hand (docs/devices/roland-rd300sx.md).
  {
    id: 'roland-rd300sx', maker: 'Roland', model: 'RD-300SX', type: 'pno', midi: 'Y', sysex: '41',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-26; from its MIDI document' }, strings: [],
  },
  // The small RD-700GX: 32 setups, from Roland's MIDI document; its program is not at hand (docs/devices/roland-rd300gx.md).
  {
    id: 'roland-rd300gx', maker: 'Roland', model: 'RD-300GX', type: 'pno', midi: 'Y', sysex: '41',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-25; from its MIDI document' }, strings: [],
  },
  // Stage piano: scenes of three zones, from Roland's MIDI document; the program is encrypted (docs/devices/roland-rd88.md).
  {
    id: 'roland-rd88', maker: 'Roland', model: 'RD-88', type: 'pno', midi: 'Y', sysex: '41',
    cpu: [], archives: ['Roland/RD-88'], evidence: { added: 'by hand, 2026-12-25; from its MIDI document' }, strings: [],
  },
  // Tone wheel organ with eight other tones, 64 presets (docs/devices/roland-vk8.md).
  {
    id: 'roland-vk8', maker: 'Roland', model: 'VK-8', type: 'pno', midi: 'Y', sysex: '41',
    cpu: ['SH7709A'], archives: ['Roland/VK-8'], evidence: { added: 'by hand, 2026-12-25; from its update' }, strings: [],
  },
  // The tone wheel organ of the VK-8 as a module, 36 registrations (docs/devices/roland-vk8.md).
  {
    id: 'roland-vk8m', maker: 'Roland', model: 'VK-8M', type: 'pno', midi: 'Y', sysex: '41',
    cpu: ['SH7709A'], archives: ['Roland/VK-8'], evidence: { added: 'by hand, 2026-12-25; from its update' }, strings: [],
  },
  // Tone wheel organ with three orchestral parts, 64 registrations (docs/devices/roland-vk88.md).
  {
    id: 'roland-vk88', maker: 'Roland', model: 'VK-88', type: 'pno', midi: 'Y', sysex: '41',
    cpu: ['SH7709A'], archives: ['Roland/VK-88'], evidence: { added: 'by hand, 2026-12-24; from its update' }, strings: [],
  },
  // Stage piano with three keyboard zones, 16 parts and 100 setups (docs/devices/roland-rd700.md).
  {
    id: 'roland-rd700', maker: 'Roland', model: 'RD-700', type: 'pno', midi: 'Y', sysex: '41',
    cpu: ['SH7709A'], archives: ['Roland/RD-700'], evidence: { added: 'by hand, 2026-12-25; from its update' }, strings: [],
  },
  // Stage piano with four keyboard zones, 16 parts and 100 setups (docs/devices/roland-rd700gx.md).
  {
    id: 'roland-rd700gx', maker: 'Roland', model: 'RD-700GX', type: 'pno', midi: 'Y', sysex: '41',
    cpu: ['SH-2A'], archives: ['Roland/RD-700GX'], evidence: { added: 'by hand, 2026-12-25; from its update' }, strings: [],
  },
  // Stage piano with live sets of four layers (docs/devices/roland-rd700gx.md).
  {
    id: 'roland-rd700nx', maker: 'Roland', model: 'RD-700NX', type: 'pno', midi: 'Y', sysex: '41',
    cpu: ['SH-2A'], archives: ['Roland/RD-700NX'], evidence: { added: 'by hand, 2026-12-25; from its update' }, strings: [],
  },
  // Stage piano with live sets of three layers (docs/devices/roland-rd700gx.md).
  {
    id: 'roland-rd300nx', maker: 'Roland', model: 'RD-300NX', type: 'pno', midi: 'Y', sysex: '41',
    cpu: ['SH-2A'], archives: ['Roland/RD-300NX'], evidence: { added: 'by hand, 2026-12-25; from its update' }, strings: [],
  },
  // Stage piano with four keyboard zones, 16 parts, two multi-effects and 100 setups (docs/devices/roland-rd700sx.md).
  {
    id: 'roland-rd700sx', maker: 'Roland', model: 'RD-700SX', type: 'pno', midi: 'Y', sysex: '41',
    cpu: ['SH-3'], archives: ['Roland/RD-700SX'], evidence: { added: 'by hand, 2026-12-25; from its update' }, strings: [],
  },
  // From its MIDI implementation, on the V-Piano editor (docs/devices/roland-vpiano-grand.md).
  { id: 'roland-vpiano-grand', maker: 'Roland', model: 'V-Piano Grand', type: 'pno', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // Modelled piano: 28 pianos, settings for each of the 88 keys, 100 user tones (docs/devices/roland-vpiano.md).
  {
    id: 'roland-vpiano', maker: 'Roland', model: 'V-Piano', type: 'pno', midi: 'Y', sysex: '41',
    cpu: ['SH-2A'], archives: ['Roland/V-Piano'], evidence: { added: 'by hand, 2026-12-25; from its update' }, strings: [],
  },
  // Stage organ with piano and synth tones; what plays goes over MIDI, its registrations stay on the panel (docs/devices/roland-vr09.md).
  {
    id: 'roland-vr09', maker: 'Roland', model: 'VR-09', type: 'pno', midi: 'Y', sysex: '41',
    cpu: ['SH-2A'], archives: ['Roland/VR-09'], evidence: { added: 'by hand, 2026-12-25; from its update' }, strings: [],
  },
  // The VR-09 with 73 keys and more tones; one OS for both (docs/devices/roland-vr09.md).
  {
    id: 'roland-vr730', maker: 'Roland', model: 'VR-730', type: 'pno', midi: 'Y', sysex: '41',
    cpu: ['SH-2A'], archives: ['Roland/VR-09'], evidence: { added: 'by hand, 2026-12-25; from its update' }, strings: [],
  },
  // Stage piano: live sets of four layers with tone designers and effects, four MIDI layers (docs/devices/roland-rd800.md).
  {
    id: 'roland-rd800', maker: 'Roland', model: 'RD-800', type: 'pno', midi: 'Y', sysex: '41',
    cpu: ['SH-2A'], archives: ['Roland/RD-800'], evidence: { added: 'by hand, 2026-12-25; from its update' }, strings: [],
  },
  // Stage piano: programs of eight zones, eight MIDI zones, V-Piano tones (docs/devices/roland-rd800.md).
  {
    id: 'roland-rd2000', maker: 'Roland', model: 'RD-2000', type: 'pno', midi: 'Y', sysex: '41',
    cpu: ['SH-2A'], archives: ['Roland/RD-2000'], evidence: { added: 'by hand, 2026-12-25; from its update' }, strings: [],
  },
  // The RD-2000 with two more sets of piano tones (docs/devices/roland-rd800.md).
  {
    id: 'roland-rd2000ex', maker: 'Roland', model: 'RD-2000 EX', type: 'pno', midi: 'Y', sysex: '41',
    cpu: ['SH-2A'], archives: ['Roland/RD-2000 EX'], evidence: { added: 'by hand, 2026-12-26; from its update' }, strings: [],
  },
  // Patches of two tones, rhythm sets and sixteen parts (docs/devices/roland-junod.md).
  {
    id: 'roland-junod', maker: 'Roland', model: 'JUNO-D', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['SH-2'], archives: ['Roland/Juno-D'], evidence: { added: 'by hand, 2026-12-24; from its update' }, strings: [],
  },
  // Patches of two oscillators, rhythm sets and four parts (docs/devices/roland-sh32.md).
  {
    id: 'roland-sh32', maker: 'Roland', model: 'SH-32', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['SH-2'], archives: ['Roland/SH-32'], evidence: { added: 'by hand, 2026-12-24; from its update' }, strings: [],
  },
  // The MC-909's relative with a USB MIDI port (docs/devices/roland-mc808.md).
  {
    id: 'roland-mc808', maker: 'Roland', model: 'MC-808', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['SH-4'], archives: ['Roland/MC-808'], evidence: { added: 'by hand, 2026-12-24; from its update' }, strings: [],
  },
  // Two SuperNATURAL synth tones, an analog tone and a drum kit to a program (docs/devices/roland-jdxi.md).
  {
    id: 'roland-jdxi', maker: 'Roland', model: 'JD-Xi', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['SH-2A'], archives: ['Roland/JD-Xi'], evidence: { added: 'by hand, 2026-12-24; from its update' }, strings: [],
  },
  // Organs: the GS sound source behind MIDI IN, which takes SysEx and sends none (docs/devices/roland-at300.md).
  {
    id: 'roland-at300', maker: 'Roland', model: 'Atelier AT-300 / 100 / 75', type: 'pno', midi: 'Y', sysex: '41',
    cpu: ['SH-2A'], archives: ['Roland/at30075_sys_v120.zip'], evidence: { added: 'by hand, 2026-12-25; from its update' }, strings: [],
  },
  {
    id: 'roland-at900', maker: 'Roland', model: 'Atelier AT-900 / AT-800', type: 'pno', midi: 'Y', sysex: '41',
    cpu: ['SH-4', 'SH-2A'], archives: ['Roland/AT_800_900_900C_V1.22.zip'], evidence: { added: 'by hand, 2026-12-25; from its update' }, strings: [],
  },
  // Classic organ, from its documents (docs/devices/roland-c280.md)
  { id: 'roland-c280', maker: 'Roland', model: 'C-280', type: 'pno', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30' }, strings: [] },
  // GS sound sources of digital pianos, send only, from their documents (docs/devices/roland-kr17.md)
  { id: 'roland-kr17', maker: 'Roland', model: 'KR-17 / KR-15', type: 'pno', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30' }, strings: [] },
  { id: 'roland-kr1077', maker: 'Roland', model: 'KR-1077 / KR-977 / KR-577', type: 'pno', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30' }, strings: [] },
  { id: 'roland-kr377', maker: 'Roland', model: 'KR-377 / KR-277 / HP-557R', type: 'pno', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30' }, strings: [] },
  // Two sound sources, send only, from their documents (docs/devices/roland-at90sl.md)
  { id: 'roland-at90sl', maker: 'Roland', model: 'Atelier AT-90SL / 80SL / 60SL', type: 'pno', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30' }, strings: [] },
  // Digital piano: its own settings and songs both ways, and a GS sound source (docs/devices/roland-fp30.md).
  {
    id: 'roland-fp30', maker: 'Roland', model: 'FP-30', type: 'pno', midi: 'Y', sysex: '41',
    cpu: ['SH-2A'], archives: ['Roland/FP-30'], evidence: { added: 'by hand, 2026-12-25; from its update' }, strings: [],
  },
  // Digital pianos: General MIDI 2 messages one way, from their MIDI Implementations (docs/devices/roland-fp30x.md).
  {
    id: 'roland-fp30x', maker: 'Roland', model: 'FP-30X', type: 'pno', midi: 'Y', sysex: '41',
    cpu: [], archives: ['Roland/FP-30X'], evidence: { added: 'by hand, 2026-12-28; docs/devices/roland-fp30x.md' }, strings: [],
  },
  {
    id: 'roland-fp90x', maker: 'Roland', model: 'FP-90X', type: 'pno', midi: 'Y', sysex: '41',
    cpu: [], archives: ['Roland/fp90x_sys_v104.zip'], evidence: { added: 'by hand, 2026-12-28; docs/devices/roland-fp30x.md' }, strings: [],
  },
  {
    id: 'roland-fp60x', maker: 'Roland', model: 'FP-60X', type: 'pno', midi: 'Y', sysex: '41',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-28; docs/devices/roland-fp30x.md' }, strings: [],
  },
  // Workstation: General MIDI 2 messages one way (docs/devices/roland-gw8.md).
  { id: 'roland-gw8', maker: 'Roland', model: 'GW-8', type: 'arr', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // Workstation: channel messages one way (docs/devices/roland-gw7.md).
  { id: 'roland-gw7', maker: 'Roland', model: 'GW-7', type: 'arr', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // Live by the controllers of the manuals' charts (docs/devices/modal-electronics-00x.md).
  { id: 'modal-electronics-001', maker: 'Modal Electronics', model: '001', type: 'syn', midi: 'Y', sysex: '', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'modal-electronics-008', maker: 'Modal Electronics', model: '008', type: 'syn', midi: 'Y', sysex: '', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // Performances of four layers over XG voices (docs/devices/yamaha-cs1x.md).
  { id: 'yamaha-cs1x', maker: 'Yamaha', model: 'CS1x', type: 'syn', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'yamaha-cs2x', maker: 'Yamaha', model: 'CS2x', type: 'syn', midi: 'Y', sysex: '43', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // Drum machine: settings over its own messages (docs/devices/roland-r-5.md).
  { id: 'roland-r-5', maker: 'Roland', model: 'R-5', type: 'drm', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // Drum module: patches, instruments and system over its own messages (docs/devices/roland-td-7.md).
  { id: 'roland-td-7', maker: 'Roland', model: 'TD-7', type: 'drm', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // Arrangers with a GS module (docs/devices/roland-gs-arrangers.md).
  { id: 'roland-e15', maker: 'Roland', model: 'E-15', type: 'arr', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'roland-e35', maker: 'Roland', model: 'E-35', type: 'arr', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'roland-e70', maker: 'Roland', model: 'E-70', type: 'arr', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'roland-ra90', maker: 'Roland', model: 'RA-90', type: 'arr', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'roland-g600', maker: 'Roland', model: 'G-600', type: 'arr', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'roland-ra800', maker: 'Roland', model: 'RA-800', type: 'arr', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  { id: 'roland-em2000', maker: 'Roland', model: 'EM-2000', type: 'arr', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // The Spectra KC10 as a module (docs/devices/kawai-spectra.md).
  { id: 'kawai-xs1', maker: 'Kawai', model: 'XS-1', type: 'syn', midi: 'Y', sysex: '40', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // MIDI program table and backup (docs/devices/art-sge.md).
  { id: 'art-sge', maker: 'ART', model: 'SGE', type: 'gtr', midi: 'Y', sysex: '1A', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // Patches of two tones, user patches and system (docs/devices/roland-sh201.md).
  { id: 'roland-sh-201', maker: 'Roland', model: 'SH-201', type: 'syn', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // COSM guitar and amp models, user patches, presets and system (docs/devices/roland-vg88.md).
  { id: 'roland-vg-88', maker: 'Roland', model: 'VG-88', type: 'gtr', midi: 'Y', sysex: '41', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] },
  // Digital pianos of 2015-2019: General MIDI 2 messages one way, from one MIDI Implementation (docs/devices/roland-fp10.md).
  {
    id: 'roland-fp10', maker: 'Roland', model: 'FP-10', type: 'pno', midi: 'Y', sysex: '41',
    cpu: [], archives: ['Roland/FP-10'], evidence: { added: 'by hand, 2026-12-28; docs/devices/roland-fp10.md' }, strings: [],
  },
  {
    id: 'roland-kf10', maker: 'Roland', model: 'KF-10', type: 'pno', midi: 'Y', sysex: '41',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-28; docs/devices/roland-fp10.md' }, strings: [],
  },
  {
    id: 'roland-rp102', maker: 'Roland', model: 'RP102', type: 'pno', midi: 'Y', sysex: '41',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-28; docs/devices/roland-fp10.md' }, strings: [],
  },
  {
    id: 'roland-lx17', maker: 'Roland', model: 'LX-17', type: 'pno', midi: 'Y', sysex: '41',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-28; docs/devices/roland-fp10.md' }, strings: [],
  },
  {
    id: 'roland-lx7', maker: 'Roland', model: 'LX-7', type: 'pno', midi: 'Y', sysex: '41',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-28; docs/devices/roland-fp10.md' }, strings: [],
  },
  {
    id: 'roland-hp605', maker: 'Roland', model: 'HP605', type: 'pno', midi: 'Y', sysex: '41',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-28; docs/devices/roland-fp10.md' }, strings: [],
  },
  {
    id: 'roland-hp603', maker: 'Roland', model: 'HP603', type: 'pno', midi: 'Y', sysex: '41',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-28; docs/devices/roland-fp10.md' }, strings: [],
  },
  {
    id: 'roland-hp601', maker: 'Roland', model: 'HP601', type: 'pno', midi: 'Y', sysex: '41',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-28; docs/devices/roland-fp10.md' }, strings: [],
  },
  {
    id: 'roland-gp607', maker: 'Roland', model: 'GP607', type: 'pno', midi: 'Y', sysex: '41',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-28; docs/devices/roland-fp10.md' }, strings: [],
  },
  {
    id: 'roland-dp603', maker: 'Roland', model: 'DP603', type: 'pno', midi: 'Y', sysex: '41',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-28; docs/devices/roland-fp10.md' }, strings: [],
  },
  // Digital piano with a GS sound module that takes SysEx and sends none (docs/devices/roland-kr370.md).
  {
    id: 'roland-kr370', maker: 'Roland', model: 'KR-370', type: 'pno', midi: 'Y', sysex: '41',
    cpu: ['F2MC-16L'], archives: ['Roland/KR-370'], evidence: { added: 'by hand, 2026-12-25; from its ROM' }, strings: [],
  },
  // The JV-880's keyboards: patches, performances, rhythm set and system by SysEx, from their manuals (docs/devices/roland-jv80.md).
  {
    id: 'roland-jv80', maker: 'Roland', model: 'JV-80', type: 'syn', midi: 'Y', sysex: '41',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-28; docs/devices/roland-jv80.md' }, strings: [],
  },
  {
    id: 'roland-jv90', maker: 'Roland', model: 'JV-90', type: 'syn', midi: 'Y', sysex: '41',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-28; docs/devices/roland-jv80.md' }, strings: [],
  },
  {
    id: 'roland-jv1000', maker: 'Roland', model: 'JV-1000', type: 'syn', midi: 'Y', sysex: '41',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-28; docs/devices/roland-jv80.md' }, strings: [],
  },
  // Digital wind instruments with ZEN-Core tones: five scene parts, breath, bite and motion control (docs/devices/roland-ae30.md).
  {
    id: 'roland-ae30', maker: 'Roland', model: 'Aerophone AE-30', type: 'syn', midi: 'Y', sysex: '41',
    cpu: [], archives: ['Roland/AE-30'], evidence: { added: 'by hand, 2026-12-28; docs/devices/roland-ae30.md' }, strings: [],
  },
  {
    id: 'roland-ae20', maker: 'Roland', model: 'Aerophone AE-20', type: 'syn', midi: 'Y', sysex: '41',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-28; docs/devices/roland-ae30.md' }, strings: [],
  },
  // Digital wind instrument: four parts of SuperNATURAL acoustic and PCM tones, breath, bite and thumb control (docs/devices/roland-ae10.md).
  {
    id: 'roland-ae10', maker: 'Roland', model: 'Aerophone AE-10', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['SH-2A'], archives: ['Roland/AE-10'], evidence: { added: 'by hand, 2026-12-25; from its update' }, strings: [],
  },
  // Guitar synthesizer: 469 presets and 99 user patches made from them (docs/devices/roland-gr20.md).
  {
    id: 'roland-gr20', maker: 'Roland', model: 'GR-20', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['V850'], archives: ['Roland/GR-20'], evidence: { added: 'by hand, 2026-12-25; from its update' }, strings: [],
  },
  // Effects processor with 28 algorithms, from its manual (docs/devices/boss-se-50.md).
  {
    id: 'boss-se-50', maker: 'Boss', model: 'SE-50', type: 'fx', midi: 'Y', sysex: '41',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-28; docs/devices/boss-se-50.md' }, strings: [],
  },
  // Guitar synthesizer with 384 tones, two in a patch, from its manual (docs/devices/roland-gr-30.md).
  {
    id: 'roland-gr-30', maker: 'Roland', model: 'GR-30', type: 'syn', midi: 'Y', sysex: '41',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-28; docs/devices/roland-gr-30.md' }, strings: [],
  },
  // Guitar synthesizer with 384 tones, two in a patch, from its manual (docs/devices/roland-gr-33.md).
  {
    id: 'roland-gr-33', maker: 'Roland', model: 'GR-33', type: 'syn', midi: 'Y', sysex: '41',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-28; docs/devices/roland-gr-33.md' }, strings: [],
  },
  // Guitar synthesizer: two PCM tones and a modeling tone (docs/devices/roland-gr55.md).
  {
    id: 'roland-gr55', maker: 'Roland', model: 'GR-55', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['SH-2A'], archives: ['Roland/GR-55'], evidence: { added: 'by hand, 2026-12-24; from its update' }, strings: [],
  },
  // Zoom G9.2tt: ten effect modules, two amp channels (docs/devices/zoom-g92tt.md)
  {
    id: 'zoom-g92tt', maker: 'Zoom', model: 'G9.2tt', type: 'gtr', midi: 'Y', sysex: '52',
    cpu: ['V850ES'], archives: ['Zoom/G9.2tt'], evidence: { added: 'by hand, 2026-12-28; from its update' }, strings: [],
  },
  // TC Electronic G-Major (docs/devices/tcelectronic-gmajor.md)
  {
    id: 'tcelectronic-gmajor', maker: 'TC Electronic', model: 'G-Major', type: 'gtr', midi: 'Y', sysex: '00 20 1F',
    cpu: ['DSP563xx'], archives: ['TC Electronic/G-Major/g-major-firmware-version-1-27.zip'], evidence: { added: 'by hand, 2026-12-28; from its update' }, strings: [],
  },
  // TC Electronic G-Major 2 (docs/devices/tcelectronic-gmajor2.md)
  {
    id: 'tcelectronic-gmajor2', maker: 'TC Electronic', model: 'G-Major 2', type: 'gtr', midi: 'Y', sysex: '00 20 1F',
    cpu: ['DSP563xx'], archives: ['TC Electronic/G-Major 2/gmajortwo_swupdater-102.zip'], evidence: { added: 'by hand, 2026-12-28; from its update' }, strings: [],
  },
  // TC Electronic Nova System (docs/devices/tcelectronic-novasystem.md)
  {
    id: 'tcelectronic-novasystem', maker: 'TC Electronic', model: 'Nova System', type: 'gtr', midi: 'Y', sysex: '00 20 1F',
    cpu: ['DSP563xx'], archives: ['TC Electronic/Nova System/novasystem_pc_swupdater-1_2_02-r688.zip'], evidence: { added: 'by hand, 2026-12-28; from its update' }, strings: [],
  },
  // TC Electronic G-Natural (docs/devices/tcelectronic-gnatural.md)
  {
    id: 'tcelectronic-gnatural', maker: 'TC Electronic', model: 'G-Natural', type: 'gtr', midi: 'Y', sysex: '00 20 1F',
    cpu: ['DSP563xx'], archives: ['TC Electronic/G-Natural/gnatural_pc_swupdater-1_04-r317.zip'], evidence: { added: 'by hand, 2026-12-29; from its update' }, strings: [],
  },
  // TC Electronic G-System (docs/devices/tcelectronic-gsystem.md)
  {
    id: 'tcelectronic-gsystem', maker: 'TC Electronic', model: 'G-System', type: 'gtr', midi: 'Y', sysex: '00 20 1F',
    cpu: ['DSP563xx'], archives: ['TC Electronic/G-System/g-system_win_swupdater-4.5-r1781.exe'], evidence: { added: 'by hand, 2026-12-29; from its update' }, strings: [],
  },
  // TC Electronic G-Sharp (docs/devices/tcelectronic-gsharp.md)
  {
    id: 'tcelectronic-gsharp', maker: 'TC Electronic', model: 'G-Sharp', type: 'gtr', midi: 'Y', sysex: '00 20 1F',
    cpu: ['DSP563xx'], archives: ['TC Electronic/G-Sharp/g-sharp-windows.zip'], evidence: { added: 'by hand, 2026-12-29; from its update' }, strings: [],
  },
  // TC Electronic D-Two (docs/devices/tcelectronic-dtwo.md)
  {
    id: 'tcelectronic-dtwo', maker: 'TC Electronic', model: 'D-Two', type: 'fx', midi: 'Y', sysex: '00 20 1F',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [],
  },
  // TC Electronic M-One (docs/devices/tcelectronic-mone.md)
  {
    id: 'tcelectronic-mone', maker: 'TC Electronic', model: 'M-One', type: 'fx', midi: 'Y', sysex: '00 20 1F',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [],
  },
  // TC Electronic Reverb 4000 (docs/devices/tcelectronic-reverb4000.md)
  {
    id: 'tcelectronic-reverb4000', maker: 'TC Electronic', model: 'Reverb 4000', type: 'fx', midi: 'Y', sysex: '00 20 1F',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30; from its companion program' }, strings: [],
  },
  // TC Electronic M5000 (docs/devices/tcelectronic-m5000.md)
  {
    id: 'tcelectronic-m5000', maker: 'TC Electronic', model: 'M5000', type: 'fx', midi: 'Y', sysex: '33',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [],
  },
  // Peavey Transformer 112 / 212 (docs/devices/peavey-transformer.md)
  {
    id: 'peavey-transformer', maker: 'Peavey', model: 'Transformer 112 / 212', type: 'gtr', midi: 'Y', sysex: '00 00 1B',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [],
  },
  // Peavey BAM 210 (docs/devices/peavey-bam210.md)
  {
    id: 'peavey-bam210', maker: 'Peavey', model: 'BAM 210', type: 'gtr', midi: 'Y', sysex: '00 00 1B',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [],
  },
  // DigiTech GNX3 (docs/devices/digitech-gnx3.md)
  {
    id: 'digitech-gnx3', maker: 'DigiTech', model: 'GNX3', type: 'gtr', midi: 'Y', sysex: '00 00 10',
    cpu: ['8052'], archives: ['DigiTech/GNX3/GNX3 v1.5 Firmware Updater.zip'], evidence: { added: 'by hand, 2026-12-29, from its OS' }, strings: [],
  },
  // DigiTech GNX4 (docs/devices/digitech-gnx4.md)
  {
    id: 'digitech-gnx4', maker: 'DigiTech', model: 'GNX4', type: 'gtr', midi: 'Y', sysex: '00 00 10',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [],
  },
  // DigiTech GNX3000 (docs/devices/digitech-gnx3000.md)
  {
    id: 'digitech-gnx3000', maker: 'DigiTech', model: 'GNX3000', type: 'gtr', midi: 'Y', sysex: '00 00 10',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [],
  },
  // DigiTech RP500 (docs/devices/digitech-rp500.md)
  {
    id: 'digitech-rp500', maker: 'DigiTech', model: 'RP500', type: 'gtr', midi: 'Y', sysex: '00 00 10',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [],
  },
  // Peavey TransFex Pro 212S (docs/devices/peavey-transfex-pro-212s.md)
  {
    id: 'peavey-transfex-pro-212s', maker: 'Peavey', model: 'TransFex Pro 212S', type: 'gtr', midi: 'Y', sysex: '00 00 1B',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [],
  },
  // Peavey Tube Fex (docs/devices/peavey-tube-fex.md)
  {
    id: 'peavey-tube-fex', maker: 'Peavey', model: 'Tube Fex', type: 'gtr', midi: 'Y', sysex: '00 00 1B',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [],
  },
  // DigiTech RP150 (docs/devices/digitech-rp150.md)
  {
    id: 'digitech-rp150', maker: 'DigiTech', model: 'RP150', type: 'gtr', midi: 'Y', sysex: '00 00 10',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [],
  },
  // DigiTech RP155 (docs/devices/digitech-rp155.md)
  {
    id: 'digitech-rp155', maker: 'DigiTech', model: 'RP155', type: 'gtr', midi: 'Y', sysex: '00 00 10',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [],
  },
  // DigiTech RP250 (docs/devices/digitech-rp250.md)
  {
    id: 'digitech-rp250', maker: 'DigiTech', model: 'RP250', type: 'gtr', midi: 'Y', sysex: '00 00 10',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [],
  },
  // DigiTech RP255 (docs/devices/digitech-rp255.md)
  {
    id: 'digitech-rp255', maker: 'DigiTech', model: 'RP255', type: 'gtr', midi: 'Y', sysex: '00 00 10',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [],
  },
  // DigiTech RP355 (docs/devices/digitech-rp355.md)
  {
    id: 'digitech-rp355', maker: 'DigiTech', model: 'RP355', type: 'gtr', midi: 'Y', sysex: '00 00 10',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [],
  },
  // DigiTech RP1000 (docs/devices/digitech-rp1000.md)
  {
    id: 'digitech-rp1000', maker: 'DigiTech', model: 'RP1000', type: 'gtr', midi: 'Y', sysex: '00 00 10',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [],
  },
  // TC Electronic Finalizer (docs/devices/tc-electronic-finalizer.md)
  {
    id: 'tc-electronic-finalizer', maker: 'TC Electronic', model: 'Finalizer', type: 'fx', midi: 'Y', sysex: '00 20 1F',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [],
  },
  // Yamaha REV500 (docs/devices/yamaha-rev500.md)
  {
    id: 'yamaha-rev500', maker: 'Yamaha', model: 'REV500', type: 'fx', midi: 'Y', sysex: '43',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [],
  },
  // V-Guitar and V-Bass systems: two COSM instruments and two effect chains (docs/devices/roland-vg99.md).
  {
    id: 'roland-vg99', maker: 'Roland', model: 'VG-99', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['V850'], archives: ['Roland/VG-99'], evidence: { added: 'by hand, 2026-12-24; from its update' }, strings: [],
  },
  {
    id: 'roland-vb99', maker: 'Roland', model: 'VB-99', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['V850'], archives: ['Roland/VB-99'], evidence: { added: 'by hand, 2026-12-24; from its update' }, strings: [],
  },
  // Four analog and four SuperNATURAL synth parts to a program (docs/devices/roland-jdxa.md).
  {
    id: 'roland-jdxa', maker: 'Roland', model: 'JD-XA', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['SH-2A'], archives: ['Roland/JD-XA'], evidence: { added: 'by hand, 2026-12-24; from its update' }, strings: [],
  },
  // Sixteen parts of SuperNATURAL and PCM sounds, twelve SRX and six ExSN expansions (docs/devices/roland-integra7.md).
  {
    id: 'roland-integra7', maker: 'Roland', model: 'INTEGRA-7', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['SH-2A'], archives: ['Roland/Integra-7'], evidence: { added: 'by hand, 2026-12-24; from its update' }, strings: [],
  },
  // Two live sets of four SuperNATURAL layers, a solo and a percussion part (docs/devices/roland-jupiter80.md).
  {
    id: 'roland-jupiter80', maker: 'Roland', model: 'Jupiter-80', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['SH-2A'], archives: ['Roland/Jupiter-80'], evidence: { added: 'by hand, 2026-12-24; from its update' }, strings: [],
  },
  // The JUPITER-80 with fewer buttons and two knobs (docs/devices/roland-jupiter50.md).
  {
    id: 'roland-jupiter50', maker: 'Roland', model: 'Jupiter-50', type: 'syn', midi: 'Y', sysex: '41',
    cpu: ['SH-2A'], archives: ['Roland/Jupiter-50'], evidence: { added: 'by hand, 2026-12-25; from its update' }, strings: [],
  },
  // The SDE-330's relatives: a reverb and a chorus (docs/devices/roland-srv330.md).
  {
    id: 'roland-srv330', maker: 'Roland', model: 'SRV-330', type: 'fx', midi: 'Y', sysex: '41',
    cpu: ['V55PI'], archives: ['Roland/SDX SRV SDE-330/Roland SDX_SRV_SDE 330 ROM Pack.zip'], evidence: { added: 'by hand, 2026-12-25; from its ROM' }, strings: [],
  },
  {
    id: 'roland-sdx330', maker: 'Roland', model: 'SDX-330', type: 'fx', midi: 'Y', sysex: '41',
    cpu: ['V55PI'], archives: ['Roland/SDX SRV SDE-330/Roland SDX_SRV_SDE 330 ROM Pack.zip'], evidence: { added: 'by hand, 2026-12-25; from its ROM' }, strings: [],
  },
  // docs/devices/roland-rss10.md
  {
    id: 'roland-rss10', maker: 'Roland', model: 'RSS-10', type: 'fx', midi: 'Y', sysex: '41',
    cpu: ['V55PI'], archives: ['Roland/RSS-10/rss10a101.BIN'], evidence: { added: 'by hand, 2026-12-25; from its ROM' }, strings: [],
  },
  // docs/devices/roland-vt4.md
  {
    id: 'roland-vt4', maker: 'Roland', model: 'VT-4', type: 'fx', midi: 'Y', sysex: '41',
    cpu: ['Roland BMC'], archives: ['vt4_sys_v103.zip'], evidence: { added: 'by hand, 2026-12-25; from its OS 1.03' }, strings: [],
  },
  // docs/devices/roland-jd08.md, docs/devices/roland-jx08.md
  {
    id: 'roland-jd08', maker: 'Roland', model: 'JD-08', type: 'syn', midi: 'Y', sysex: '',
    cpu: ['Roland BMC'], archives: ['jd08jx08_sys_v103.zip'], evidence: { added: 'by hand, 2026-12-25; from its manual and MIDI chart' }, strings: [],
  },
  {
    id: 'roland-jx08', maker: 'Roland', model: 'JX-08', type: 'syn', midi: 'Y', sysex: '',
    cpu: ['Roland BMC'], archives: ['jd08jx08_sys_v103.zip'], evidence: { added: 'by hand, 2026-12-25; from its manual and MIDI chart' }, strings: [],
  },
  // docs/devices/roland-sh4d.md
  {
    id: 'roland-sh4d', maker: 'Roland', model: 'SH-4d', type: 'syn', midi: 'Y', sysex: '',
    cpu: [], archives: ['sh4d_sys_v200.zip'], evidence: { added: 'by hand, 2026-12-25; from its manual and MIDI chart' }, strings: [],
  },
  // docs/devices/roland-s1.md, docs/devices/roland-p6.md
  {
    id: 'roland-s1', maker: 'Roland', model: 'S-1', type: 'syn', midi: 'Y', sysex: '',
    cpu: [], archives: ['s1_sys_v102.zip'], evidence: { added: 'by hand, 2026-12-25; from its manual and MIDI chart' }, strings: [],
  },
  {
    id: 'roland-p6', maker: 'Roland', model: 'P-6', type: 'smp', midi: 'Y', sysex: '',
    cpu: [], archives: ['p6_sys_v102.zip'], evidence: { added: 'by hand, 2026-12-25; from its manual and MIDI chart' }, strings: [],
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
  // The Proteus/1 with a keyboard, effects and performance maps, from its owner's manual (docs/devices/emu-proteusmps.md).
  {
    id: 'emu-proteusmps', maker: 'E-mu', model: 'Proteus MPS', type: 'syn', midi: 'Y', sysex: '18',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from its owner\'s manual' }, strings: [],
  },
  // The Proteus/1 with two sound sets and effects; its own part from its owner's manual (docs/devices/emu-proteusfx.md).
  {
    id: 'emu-proteusfx', maker: 'E-mu', model: 'Proteus FX', type: 'syn', midi: 'Y', sysex: '18',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-28, from its manual' }, strings: [],
  },
  // The keyboards of the Proteus 2000 family, from E-mu's "Proteus Family SysEx 2.2" (docs/devices/emu-p2kkeyboards.md).
  {
    id: 'emu-pk6', maker: 'E-mu', model: 'PK-6', type: 'syn', midi: 'Y', sysex: '18',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-28, from E-mu\'s document' }, strings: [],
  },
  {
    id: 'emu-mk6', maker: 'E-mu', model: 'MK-6', type: 'syn', midi: 'Y', sysex: '18',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-28, from E-mu\'s document' }, strings: [],
  },
  {
    id: 'emu-xk6', maker: 'E-mu', model: 'XK-6', type: 'syn', midi: 'Y', sysex: '18',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-28, from E-mu\'s document' }, strings: [],
  },
  {
    id: 'ensoniq-halo', maker: 'Ensoniq', model: 'Halo', type: 'syn', midi: 'Y', sysex: '18',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-28, from E-mu\'s document' }, strings: [],
  },
  // From its owner's manual only (docs/devices/emu-ultraproteus.md): no firmware was found.
  {
    id: 'emu-ultraproteus', maker: 'E-mu', model: 'UltraProteus', type: 'syn', midi: 'Y', sysex: '18',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-28, from its manual' }, strings: [],
  },
  // The Proteus 2000's relatives: the models its two OS 2.26 files name by a number in the unit (docs/devices/emu-proteus2000.md).
  {
    id: 'emu-e4', maker: 'E-mu', model: 'Emulator IV / EOS', type: 'smp', midi: 'Y', sysex: '18',
    cpu: [], archives: ['E-mu/Emulator IV'], evidence: { added: 'by hand, 2026-12-24' }, strings: [],
  },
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
  // The Analog Heat and Analog Heat MKII: OS 1.22 of both run in an emulator (docs/devices/elektron-analog-heat.md).
  {
    id: 'elektron-analog-heat', maker: 'Elektron', model: 'Analog Heat', type: 'fx', midi: 'Y', sysex: '00 20 3C',
    cpu: ['ColdFire (MCF5441x)'], archives: ['Elektron/Analog-Heat'], evidence: { added: 'by hand, 2026-12-26' }, strings: [],
  },
  // The Machinedrum SPS-1 and SPS-1UW, both generations (docs/devices/elektron-machinedrum.md).
  {
    id: 'elektron-machinedrum', maker: 'Elektron', model: 'Machinedrum', type: 'drm', midi: 'Y', sysex: '00 20 3C',
    cpu: ['ColdFire (MCF5206e)'], archives: ['Elektron/Machinedrum'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  // The Monomachine SFX-60 and SFX-6, both generations (docs/devices/elektron-monomachine.md).
  {
    id: 'elektron-monomachine', maker: 'Elektron', model: 'Monomachine', type: 'syn', midi: 'Y', sysex: '00 20 3C',
    cpu: ['ColdFire (MCF5206e)'], archives: ['Elektron/Monomachine'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  // The organs of 2000, one system program (docs/devices/korg-cx3.md); not the CX-3 of 1979.
  {
    id: 'korg-cx3', maker: 'Korg', model: 'CX-3', type: 'pno', midi: 'Y', sysex: '42',
    cpu: ['H8S/2357'], archives: ['Korg/CX-3/BX3.UDT'], evidence: { added: 'by hand, 2026-12-26' }, strings: [],
  },
  {
    id: 'korg-bx3', maker: 'Korg', model: 'BX-3', type: 'pno', midi: 'Y', sysex: '42',
    cpu: ['H8S/2357'], archives: ['Korg/CX-3/BX3.UDT'], evidence: { added: 'by hand, 2026-12-26' }, strings: [],
  },
  // The stage piano of 2009 (docs/devices/korg-sv1.md).
  {
    id: 'korg-sv1', maker: 'Korg', model: 'SV-1', type: 'pno', midi: 'Y', sysex: '42',
    cpu: ['ARM9'], archives: ['Korg/SV-1/sv1.pkg'], evidence: { added: 'by hand, 2026-12-26' }, strings: [],
  },
  // Checked with their operating systems in an emulator (docs/devices/kawai-mp4.md).
  {
    id: 'kawai-mp4', maker: 'Kawai', model: 'MP4', type: 'pno', midi: 'Y', sysex: '40',
    cpu: ['Fujitsu FR'], archives: ['Kawai/MP4/mp4_v212.zip'], evidence: { added: 'by hand, 2026-12-28; OS 2.12' }, strings: [],
  },
  {
    id: 'kawai-mp5', maker: 'Kawai', model: 'MP5', type: 'pno', midi: 'Y', sysex: '40',
    cpu: ['Fujitsu FR'], archives: ['Kawai/MP5/mp5_v115.zip'], evidence: { added: 'by hand, 2026-12-28; OS 1.15' }, strings: [],
  },
  // Checked with their operating systems in an emulator (docs/devices/kawai-mp7.md).
  {
    id: 'kawai-mp11', maker: 'Kawai', model: 'MP11', type: 'pno', midi: 'Y', sysex: '40',
    cpu: ['SH-2A'], archives: ['Kawai/MP11/mp11_v116.zip'], evidence: { added: 'by hand, 2026-12-29; OS 1.16' }, strings: [],
  },
  {
    id: 'kawai-mp11se', maker: 'Kawai', model: 'MP11SE', type: 'pno', midi: 'Y', sysex: '40',
    cpu: ['SH-2A'], archives: ['Kawai/mp11se_v106.zip'], evidence: { added: 'by hand, 2026-12-29; OS 1.06' }, strings: [],
  },
  {
    id: 'kawai-mp7', maker: 'Kawai', model: 'MP7', type: 'pno', midi: 'Y', sysex: '40',
    cpu: ['SH-2A'], archives: ['Kawai/MP7/mp7_v116_en.zip'], evidence: { added: 'by hand, 2026-12-29; OS 1.16' }, strings: [],
  },
  {
    id: 'kawai-mp7se', maker: 'Kawai', model: 'MP7SE', type: 'pno', midi: 'Y', sysex: '40',
    cpu: ['SH-2A'], archives: ['Kawai/mp7se_v106.zip'], evidence: { added: 'by hand, 2026-12-29; OS 1.06' }, strings: [],
  },
  // Checked with their operating system in an emulator (docs/devices/kawai-mp4.md).
  {
    id: 'kawai-mp8', maker: 'Kawai', model: 'MP8', type: 'pno', midi: 'Y', sysex: '40',
    cpu: ['Fujitsu FR'], archives: ['Kawai/MP8/mp8_v215.zip'], evidence: { added: 'by hand, 2026-12-29; OS 2.15' }, strings: [],
  },
  {
    id: 'kawai-mp8ii', maker: 'Kawai', model: 'MP8II', type: 'pno', midi: 'Y', sysex: '40',
    cpu: ['Fujitsu FR'], archives: ['Kawai/MP8II/mp8ii_v115.zip'], evidence: { added: 'by hand, 2026-12-29; OS 1.15' }, strings: [],
  },
  // Checked with its operating system in an emulator (docs/devices/kawai-mp10.md). It takes no System Exclusive.
  { id: 'kawai-mp10', maker: 'Kawai', model: 'MP10', type: 'pno', midi: 'Y', sysex: '', cpu: ['SH-2A'], archives: ['Kawai/MP10/mp10_v107.zip'], evidence: { added: 'by hand, 2026-12-29; OS 1.07' }, strings: [], },
  // Checked with its operating system in an emulator (docs/devices/kawai-ca97.md).
  {
    id: 'kawai-ca97', maker: 'Kawai', model: 'CA97', type: 'pno', midi: 'Y', sysex: '40',
    cpu: ['ARM926'], archives: ['Kawai/CA97/ca97_v110.zip'], evidence: { added: 'by hand, 2026-12-29; program 1.10' }, strings: [],
  },
  // Checked with its operating system in an emulator (docs/devices/kawai-ca97.md).
  {
    id: 'kawai-ca67', maker: 'Kawai', model: 'CA67', type: 'pno', midi: 'Y', sysex: '40',
    cpu: ['ARM926'], archives: ['Kawai/CA67/ca67_v110.zip'], evidence: { added: 'by hand, 2026-12-29; program 1.10' }, strings: [],
  },
  // Checked with its operating system in an emulator (docs/devices/kawai-es920.md).
  {
    id: 'kawai-es920', maker: 'Kawai', model: 'ES920', type: 'pno', midi: 'Y', sysex: '40',
    cpu: ['ARM926'], archives: ['Kawai/es920_v125.zip'], evidence: { added: 'by hand, 2026-12-29; program 1.25' }, strings: [],
  },
  // Checked with its operating system in an emulator (docs/devices/kawai-mp6.md).
  {
    id: 'kawai-mp6', maker: 'Kawai', model: 'MP6', type: 'pno', midi: 'Y', sysex: '40',
    cpu: ['SH-2A'], archives: ['Kawai/MP6/mp6_v113.zip'], evidence: { added: 'by hand, 2026-12-29; OS 1.13' }, strings: [],
  },
  // From its documents only (docs/devices/korg-sv2.md).
  {
    id: 'korg-sv2', maker: 'Korg', model: 'SV-2', type: 'pno', midi: 'Y', sysex: '42',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-28' }, strings: [],
  },
  // Effects unit played on a touch pad, with sample banks (docs/devices/korg-kaoss-pad-kp3.md).
  {
    id: 'korg-kaoss-pad-kp3-plus', maker: 'Korg', model: 'Kaoss Pad KP3+', type: 'fx', midi: 'Y', sysex: '42',
    cpu: ['H8S/2000'], archives: ['korg/Kaoss Pad KP3/KP3PlusUpdater_0104.zip'], evidence: { added: 'by hand, 2026-12-30' }, strings: [],
  },
  // The one before it, from its MIDI implementation only (docs/devices/korg-kaoss-pad-kp3.md).
  {
    id: 'korg-kaoss-pad-kp3', maker: 'Korg', model: 'Kaoss Pad KP3', type: 'fx', midi: 'Y', sysex: '42',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-30' }, strings: [],
  },
  // Synthesizers played on a touch pad, with loop banks (docs/devices/korg-kaossilator-pro.md).
  {
    id: 'korg-kaossilator-pro', maker: 'Korg', model: 'Kaossilator Pro', type: 'syn', midi: 'Y', sysex: '42',
    cpu: ['H8S/2000'], archives: ['korg/Kaossilator Pro/KO1PRO_Updater_0102E.zip'], evidence: { added: 'by hand, 2026-12-30' }, strings: [],
  },
  {
    id: 'korg-kaossilator-pro-plus', maker: 'Korg', model: 'Kaossilator Pro+', type: 'syn', midi: 'Y', sysex: '42',
    cpu: ['H8S/2000'], archives: ['korg/Kaossilator Pro/KOProPlusUpdater_0104.zip'], evidence: { added: 'by hand, 2026-12-30' }, strings: [],
  },
  // Arranger that takes settings and sends none (docs/devices/korg-pa300.md).
  {
    id: 'korg-pa300', maker: 'Korg', model: 'Pa300', type: 'arr', midi: 'Y', sysex: '42',
    cpu: ['ARM'], archives: ['korg/Pa300/Pa300_Operating_System_v211.zip'], evidence: { added: 'by hand, 2026-12-30; OS 2.1.1' }, strings: [],
  },
  // The RK-100S keytar, a microKORG XL inside (docs/devices/korg-rk100s.md).
  {
    id: 'korg-rk100s', maker: 'Korg', model: 'RK-100S', type: 'syn', midi: 'Y', sysex: '42',
    cpu: ['SuperH SH-2A (big endian)'], archives: ['Korg/RK-100S/RK100S_Updater_0102.zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  // The KingKORG (docs/devices/korg-kingkorg.md); the KingKORG NEO is another device with other sounds.
  {
    id: 'korg-kingkorg', maker: 'Korg', model: 'KingKORG', type: 'syn', midi: 'Y', sysex: '42',
    cpu: ['ARM926EJ-S (Toshiba TMPA9xx)'], archives: ['Korg/Kingkorg/KingKORG_Updater_0113.zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  // The minilogue (docs/devices/korg-minilogue.md); the minilogue xd is another device.
  {
    id: 'korg-minilogue', maker: 'Korg', model: 'minilogue', type: 'syn', midi: 'Y', sysex: '42',
    cpu: ['ARM Cortex-M3'], archives: ['Korg/minilogue'], evidence: { added: 'by hand, 2026-12-24' }, strings: [],
  },
  // The monologue (docs/devices/korg-monologue.md).
  {
    id: 'korg-monologue', maker: 'Korg', model: 'monologue', type: 'syn', midi: 'Y', sysex: '42',
    cpu: ['ARM Cortex-M3'], archives: ['Korg/monologue'], evidence: { added: 'by hand, 2026-12-24' }, strings: [],
  },
  // The prologue, 8 and 16 voices (docs/devices/korg-prologue.md).
  {
    id: 'korg-prologue', maker: 'Korg', model: 'prologue', type: 'syn', midi: 'Y', sysex: '42',
    cpu: ['ARM Cortex-M4'], archives: ['Korg/prologue'], evidence: { added: 'by hand, 2026-12-24' }, strings: [],
  },
  // Built from Korg's documents: no system file (docs/devices/korg-kingkorg-neo.md).
  {
    id: 'korg-kingkorg-neo', maker: 'Korg', model: 'KingKORG NEO', type: 'syn', midi: 'Y', sysex: '42',
    cpu: [], archives: ['Korg/KingKorg NEO'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  // The RADIAS and the RADIAS-R, one program (docs/devices/korg-radias.md).
  {
    id: 'korg-radias', maker: 'Korg', model: 'RADIAS', type: 'syn', midi: 'Y', sysex: '42',
    cpu: ['SuperH SH-3 (big endian)'], archives: ['Korg/Radias/RADIAS_Updater_V200.zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  // The TG55 runs the SY55's program (docs/devices/yamaha-sy55.md).
  {
    id: 'yamaha-tg55', maker: 'Yamaha', model: 'TG55', type: 'syn', midi: 'Y', sysex: '43',
    cpu: ['H8/532'], archives: ['Yamaha/Yamaha_SY55_OS_V1.06.zip'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  {
    id: 'roland-mc505', maker: 'Roland', model: 'MC-505', type: 'seq', midi: 'Y', sysex: '41',
    cpu: [], archives: ['Roland MC-505 OS 1.07'], evidence: { added: 'by hand, 2026-12-23' }, strings: [],
  },
  // MASOS 2.0 (Ensoniq) and MASOS_BE: the Mirage's operating systems for sample editors, each on its own boot disk. One editor for
  // both, built from the published MIDI specification; neither program was read (docs/devices/ensoniq-mirage.md).
  {
    id: 'ensoniq-mirage-masos', maker: 'Ensoniq', model: 'Mirage (MASOS)', type: 'smp', midi: 'Y', sysex: '0F',
    cpu: ['6809'], archives: ['Ensoniq/Mirage (the MASOS 2.0 disk images: not read)'], evidence: { added: 'by hand, 2026-12-24' }, strings: [],
  },
  // SoundProcess (Triton, 1986-88): another operating system for the Mirage on its own boot disk. Its own patches, programs and
  // messages (header 00 00 23 01), so an editor beside the one for Ensoniq's OS (docs/devices/ensoniq-mirage.md).
  {
    id: 'ensoniq-mirage-soundprocess', maker: 'Ensoniq', model: 'Mirage (SoundProcess)', type: 'smp', midi: 'Y', sysex: '00 00 23',
    cpu: ['6809'], archives: ['Ensoniq/Mirage (the SoundProcess System Disk images)'], evidence: { added: 'by hand, 2026-12-24' }, strings: [],
  },
  // OS 2.16: the H3000's program with other presets and TIME SQUEEZE (docs/devices/eventide-h3000.md).
  {
    id: 'eventide-h3000se', maker: 'Eventide', model: 'H3000SE', type: 'fx', midi: 'Y', sysex: '1C',
    cpu: ['6809'], archives: ['Eventide H3000SE 2.16 with SV.zip'], evidence: { added: 'by hand, 2026-12-24' }, strings: [],
  },
  // Roger Linn Design: filter effects, amp and drum machine in one (docs/devices/linn-adrenalinn.md).
  {
    id: 'linn-adrenalinn', maker: 'Linn', model: 'AdrenaLinn', type: 'fx', midi: 'Y', sysex: '00 01 37',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents; docs/devices/linn-adrenalinn.md' }, strings: [],
  },
  {
    id: 'linn-adrenalinn-ii', maker: 'Linn', model: 'AdrenaLinn II', type: 'fx', midi: 'Y', sysex: '00 01 37',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents; docs/devices/linn-adrenalinn.md' }, strings: [],
  },
  {
    id: 'linn-adrenalinn-iii', maker: 'Linn', model: 'AdrenaLinn III', type: 'fx', midi: 'Y', sysex: '00 01 37',
    cpu: ['PIC18'], archives: ['Linn/AdrenaLinn/adr3_v303_os.syx'], evidence: { added: 'by hand, 2026-12-29, from its OS; docs/devices/linn-adrenalinn.md' }, strings: [],
  },
  // Three pedals of one build: reverb, modulation, delay (docs/devices/strymon.md).
  {
    id: 'strymon-bigsky', maker: 'Strymon', model: 'BigSky', type: 'fx', midi: 'Y', sysex: '00 01 55',
    cpu: ['SHARC'], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents; docs/devices/strymon.md' }, strings: [],
  },
  {
    id: 'strymon-mobius', maker: 'Strymon', model: 'Mobius', type: 'fx', midi: 'Y', sysex: '00 01 55',
    cpu: ['SHARC'], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents; docs/devices/strymon.md' }, strings: [],
  },
  {
    id: 'strymon-timeline', maker: 'Strymon', model: 'TimeLine', type: 'fx', midi: 'Y', sysex: '00 01 55',
    cpu: ['SHARC'], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents; docs/devices/strymon.md' }, strings: [],
  },
  // Remote pages from the user guides: program change and controllers, no SysEx (docs/devices/headrush.md).
  {
    id: 'headrush-pedalboard', maker: 'Headrush', model: 'Pedalboard', type: 'gtr', midi: 'Y', sysex: '',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents; docs/devices/headrush.md' }, strings: [],
  },
  {
    id: 'headrush-gigboard', maker: 'Headrush', model: 'Gigboard', type: 'gtr', midi: 'Y', sysex: '',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents; docs/devices/headrush.md' }, strings: [],
  },
  {
    id: 'headrush-mx5', maker: 'Headrush', model: 'MX5', type: 'gtr', midi: 'Y', sysex: '',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents; docs/devices/headrush.md' }, strings: [],
  },
  {
    id: 'headrush-prime', maker: 'Headrush', model: 'Prime', type: 'gtr', midi: 'Y', sysex: '',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents; docs/devices/headrush.md' }, strings: [],
  },
  {
    id: 'headrush-core', maker: 'Headrush', model: 'Core', type: 'gtr', midi: 'Y', sysex: '',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents; docs/devices/headrush.md' }, strings: [],
  },
  {
    id: 'headrush-flex-prime', maker: 'Headrush', model: 'Flex Prime', type: 'gtr', midi: 'Y', sysex: '',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents; docs/devices/headrush.md' }, strings: [],
  },
  {
    id: 'headrush-looperboard', maker: 'Headrush', model: 'Looperboard', type: 'fx', midi: 'Y', sysex: '',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents; docs/devices/headrush.md' }, strings: [],
  },
  // Read from its program 10.01, which is packed in seven bits and not encrypted (docs/devices/fractal-ax8.md).
  {
    id: 'fractal-ax8', maker: 'Fractal Audio', model: 'AX8', type: 'fx', midi: 'Y', sysex: '00 01 74',
    cpu: [], archives: ['Fractal Audio/AX8'], evidence: { added: 'by hand, 2027-01-01, from its program; docs/devices/fractal-ax8.md' }, strings: [],
  },
  // Amp and effects units; the maker documents scenes, blocks and names only (docs/devices/fractal-axe-fx-iii.md).
  {
    id: 'fractal-axe-fx-iii', maker: 'Fractal Audio', model: 'Axe-Fx III', type: 'fx', midi: 'Y', sysex: '00 01 74',
    cpu: [], archives: ['Fractal Audio/Axe-Fx III/axefxiii_dsp_rel_33p01.zip'], evidence: { added: 'by hand, 2026-12-29, from documents; docs/devices/fractal-axe-fx-iii.md' }, strings: [],
  },
  {
    id: 'fractal-fm3', maker: 'Fractal Audio', model: 'FM3', type: 'fx', midi: 'Y', sysex: '00 01 74',
    cpu: [], archives: ['Fractal Audio/FM3/fm3_dsp_rel_13p0.zip'], evidence: { added: 'by hand, 2026-12-29, from documents; docs/devices/fractal-axe-fx-iii.md' }, strings: [],
  },
  {
    id: 'fractal-fm9', maker: 'Fractal Audio', model: 'FM9', type: 'fx', midi: 'Y', sysex: '00 01 74',
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents; docs/devices/fractal-axe-fx-iii.md' }, strings: [],
  },
  // One DSP56300 runs everything (docs/devices/eventide-eclipse.md).
  {
    id: 'eventide-eclipse', maker: 'Eventide', model: 'Eclipse', type: 'fx', midi: 'Y', sysex: '1C',
    cpu: ['DSP56300'], archives: ['Eventide/Eclipse/ECLIPSEV4_MacWin.zip'], evidence: { added: 'by hand, 2026-12-29; docs/devices/eventide-eclipse.md' }, strings: [],
  },
  // Two processors, programs made of modules (docs/devices/eventide-h7600.md).
  {
    id: 'eventide-h7600', maker: 'Eventide', model: 'H7600', type: 'fx', midi: 'Y', sysex: '1C',
    cpu: ['68340', 'DSP56300'], archives: ['Eventide/H7600/H7600 5.611 Card.zip'], evidence: { added: 'by hand, 2026-12-26; docs/devices/eventide-h7600.md' }, strings: [],
  },
  {
    id: 'eventide-h8000', maker: 'Eventide', model: 'H8000', type: 'fx', midi: 'Y', sysex: '1C',
    cpu: ['68340', 'DSP56300'], archives: ['Eventide/H8000/H8000_V561_CFCARD.zip'], evidence: { added: 'by hand, 2026-12-26; docs/devices/eventide-h7600.md' }, strings: [],
  },
  {
    id: 'eventide-orville', maker: 'Eventide', model: 'Orville', type: 'fx', midi: 'Y', sysex: '1C',
    cpu: ['68340', 'DSP56300'], archives: ['Eventide/OrvilleV3_win.zip'], evidence: { added: 'by hand, 2026-12-26; docs/devices/eventide-h7600.md' }, strings: [],
  },
  // OS 2.02 is the EX: another product number (36h) and other factory tables (docs/devices/digitech-vocalist-ws.md).
  {
    id: 'digitech-vocalist-ws-ex', maker: 'DigiTech', model: 'Vocalist Workstation EX', type: 'voc', midi: 'Y', sysex: '00 00 10',
    cpu: ['8052'], archives: ['Digitech_Vocalist_Workstation_Firmware_V202.zip'], evidence: { added: 'by hand, 2026-12-25' }, strings: [],
  },
  // Presets, steps and setup from the units' own programs (docs/devices/tchelicon-voicelive2.md).
  {
    id: 'tchelicon-voicelive2', maker: 'TC-Helicon', model: 'VoiceLive 2', type: 'voc', midi: 'Y', sysex: '00 01 38',
    cpu: ['DSP563xx'], archives: ['TC-Helicon/tc-helicon_firmware_updates_201909.zip'], evidence: { added: 'by hand, 2026-12-29; docs/devices/tchelicon-voicelive2.md' }, strings: [],
  },
  {
    id: 'tchelicon-voicelive-rack', maker: 'TC-Helicon', model: 'VoiceLive Rack', type: 'voc', midi: 'Y', sysex: '00 01 38',
    cpu: ['DSP563xx'], archives: ['TC-Helicon/tc-helicon_firmware_updates_201909.zip'], evidence: { added: 'by hand, 2026-12-29; docs/devices/tchelicon-voicelive2.md' }, strings: [],
  },
  // Presets and setup from the unit's own program (docs/devices/tchelicon-voicelive-touch.md).
  {
    id: 'tchelicon-voicelive-touch2', maker: 'TC-Helicon', model: 'VoiceLive Touch 2', type: 'voc', midi: 'Y', sysex: '00 01 38',
    cpu: ['DSP563xx'], archives: ['TC-Helicon/tc-helicon_firmware_updates_201909.zip'], evidence: { added: 'by hand, 2026-12-29; docs/devices/tchelicon-voicelive-touch.md' }, strings: [],
  },
  // Presets and setup from the units' own programs (docs/devices/tchelicon-voicelive-touch.md, tchelicon-play.md).
  {
    id: 'tchelicon-voicelive-touch', maker: 'TC-Helicon', model: 'VoiceLive Touch', type: 'voc', midi: 'Y', sysex: '00 01 38',
    cpu: ['DSP563xx'], archives: ['TC-Helicon/tc-helicon_firmware_updates_201909.zip'], evidence: { added: 'by hand, 2026-12-29; docs/devices/tchelicon-voicelive-touch.md' }, strings: [],
  },
  {
    id: 'tchelicon-voicelive-play', maker: 'TC-Helicon', model: 'VoiceLive Play', type: 'voc', midi: 'Y', sysex: '00 01 38',
    cpu: ['DSP563xx'], archives: ['TC-Helicon/tc-helicon_firmware_updates_201909.zip'], evidence: { added: 'by hand, 2026-12-29; docs/devices/tchelicon-play.md' }, strings: [],
  },
  {
    id: 'tchelicon-voicelive-play-gtx', maker: 'TC-Helicon', model: 'VoiceLive Play GTX', type: 'voc', midi: 'Y', sysex: '00 01 38',
    cpu: ['DSP563xx'], archives: ['TC-Helicon/tc-helicon_firmware_updates_201909.zip'], evidence: { added: 'by hand, 2026-12-29; docs/devices/tchelicon-play.md' }, strings: [],
  },
  {
    id: 'tchelicon-play-acoustic', maker: 'TC-Helicon', model: 'Play Acoustic', type: 'voc', midi: 'Y', sysex: '00 01 38',
    cpu: ['DSP563xx'], archives: ['TC-Helicon/tc-helicon_firmware_updates_201909.zip'], evidence: { added: 'by hand, 2026-12-29; docs/devices/tchelicon-play.md' }, strings: [],
  },
  {
    id: 'tchelicon-play-electric', maker: 'TC-Helicon', model: 'Play Electric', type: 'voc', midi: 'Y', sysex: '00 01 38',
    cpu: ['DSP563xx'], archives: ['TC-Helicon/tc-helicon_firmware_updates_201909.zip'], evidence: { added: 'by hand, 2026-12-29; docs/devices/tchelicon-play.md' }, strings: [],
  },
  {
    id: 'tchelicon-perform-v', maker: 'TC-Helicon', model: 'Perform-V', type: 'voc', midi: 'Y', sysex: '00 01 38',
    cpu: ['DSP563xx'], archives: ['TC-Helicon/tc-helicon_firmware_updates_201909.zip'], evidence: { added: 'by hand, 2026-12-30; docs/devices/tchelicon-perform-v.md' }, strings: [],
  },
  {
    id: 'tchelicon-voicetone-create-xt', maker: 'TC-Helicon', model: 'VoiceTone Create XT', type: 'voc', midi: 'Y', sysex: '00 01 38',
    cpu: ['DSP563xx'], archives: ['TC-Helicon/tc-helicon_firmware_updates_201909.zip'], evidence: { added: 'by hand, 2026-12-30; docs/devices/tchelicon-voicetone-create-xt.md' }, strings: [],
  },
  {
    id: 'tchelicon-voicetone-correct-xt', maker: 'TC-Helicon', model: 'VoiceTone Correct XT', type: 'voc', midi: 'Y', sysex: '00 01 38',
    cpu: ['DSP563xx'], archives: ['TC-Helicon/tc-helicon_firmware_updates_201909.zip'], evidence: { added: 'by hand, 2026-12-30; docs/devices/tchelicon-voicetone-correct-xt.md' }, strings: [],
  },
  {
    id: 'tchelicon-voicetone-c1', maker: 'TC-Helicon', model: 'VoiceTone C1', type: 'voc', midi: 'Y', sysex: '00 01 38',
    cpu: ['DSP563xx'], archives: ['TC-Helicon/tc-helicon_firmware_updates_201909.zip'], evidence: { added: 'by hand, 2026-12-30; docs/devices/tchelicon-singles.md' }, strings: [],
  },
  {
    id: 'tchelicon-voicetone-d1', maker: 'TC-Helicon', model: 'VoiceTone D1', type: 'voc', midi: 'Y', sysex: '00 01 38',
    cpu: ['DSP563xx'], archives: ['TC-Helicon/tc-helicon_firmware_updates_201909.zip'], evidence: { added: 'by hand, 2026-12-30; docs/devices/tchelicon-singles.md' }, strings: [],
  },
  {
    id: 'tchelicon-voicetone-e1', maker: 'TC-Helicon', model: 'VoiceTone E1', type: 'voc', midi: 'Y', sysex: '00 01 38',
    cpu: ['DSP563xx'], archives: ['TC-Helicon/tc-helicon_firmware_updates_201909.zip'], evidence: { added: 'by hand, 2026-12-30; docs/devices/tchelicon-singles.md' }, strings: [],
  },
  {
    id: 'tchelicon-voicetone-h1', maker: 'TC-Helicon', model: 'VoiceTone H1', type: 'voc', midi: 'Y', sysex: '00 01 38',
    cpu: ['DSP563xx'], archives: ['TC-Helicon/tc-helicon_firmware_updates_201909.zip'], evidence: { added: 'by hand, 2026-12-30; docs/devices/tchelicon-singles.md' }, strings: [],
  },
  {
    id: 'tchelicon-voicetone-r1', maker: 'TC-Helicon', model: 'VoiceTone R1', type: 'voc', midi: 'Y', sysex: '00 01 38',
    cpu: ['DSP563xx'], archives: ['TC-Helicon/tc-helicon_firmware_updates_201909.zip'], evidence: { added: 'by hand, 2026-12-30; docs/devices/tchelicon-singles.md' }, strings: [],
  },
  {
    id: 'tchelicon-voicetone-t1', maker: 'TC-Helicon', model: 'VoiceTone T1', type: 'voc', midi: 'Y', sysex: '00 01 38',
    cpu: ['DSP563xx'], archives: ['TC-Helicon/tc-helicon_firmware_updates_201909.zip'], evidence: { added: 'by hand, 2026-12-30; docs/devices/tchelicon-singles.md' }, strings: [],
  },
  {
    id: 'tchelicon-voicetone-x1', maker: 'TC-Helicon', model: 'VoiceTone X1', type: 'voc', midi: 'Y', sysex: '00 01 38',
    cpu: ['DSP563xx'], archives: ['TC-Helicon/tc-helicon_firmware_updates_201909.zip'], evidence: { added: 'by hand, 2026-12-30; docs/devices/tchelicon-singles.md' }, strings: [],
  },
  {
    id: 'tchelicon-harmony-singer', maker: 'TC-Helicon', model: 'VoiceTone Harmony Singer', type: 'voc', midi: 'Y', sysex: '00 01 38',
    cpu: ['DSP563xx'], archives: ['TC-Helicon/tc-helicon_firmware_updates_201909.zip'], evidence: { added: 'by hand, 2026-12-30; docs/devices/tchelicon-singles.md' }, strings: [],
  },
  {
    id: 'tchelicon-harmony-singer-2', maker: 'TC-Helicon', model: 'Harmony Singer 2', type: 'voc', midi: 'Y', sysex: '00 01 38',
    cpu: ['DSP563xx'], archives: ['TC-Helicon/tc-helicon_firmware_updates_201909.zip'], evidence: { added: 'by hand, 2026-12-30; docs/devices/tchelicon-singles.md' }, strings: [],
  },
  {
    id: 'tchelicon-mic-mechanic', maker: 'TC-Helicon', model: 'VoiceTone Mic Mechanic', type: 'voc', midi: 'Y', sysex: '00 01 38',
    cpu: ['DSP563xx'], archives: ['TC-Helicon/tc-helicon_firmware_updates_201909.zip'], evidence: { added: 'by hand, 2026-12-30; docs/devices/tchelicon-singles.md' }, strings: [],
  },
  {
    id: 'tchelicon-mic-mechanic-2', maker: 'TC-Helicon', model: 'Mic Mechanic 2', type: 'voc', midi: 'Y', sysex: '00 01 38',
    cpu: ['DSP563xx'], archives: ['TC-Helicon/tc-helicon_firmware_updates_201909.zip'], evidence: { added: 'by hand, 2026-12-30; docs/devices/tchelicon-singles.md' }, strings: [],
  },
  {
    id: 'tchelicon-duplicator', maker: 'TC-Helicon', model: 'Duplicator', type: 'voc', midi: 'Y', sysex: '00 01 38',
    cpu: ['DSP563xx'], archives: ['TC-Helicon/tc-helicon_firmware_updates_201909.zip'], evidence: { added: 'by hand, 2026-12-30; docs/devices/tchelicon-singles.md' }, strings: [],
  },
  {
    id: 'tchelicon-critical-mass', maker: 'TC-Helicon', model: 'Critical Mass', type: 'voc', midi: 'Y', sysex: '00 01 38',
    cpu: ['DSP563xx'], archives: ['TC-Helicon/tc-helicon_firmware_updates_201909.zip'], evidence: { added: 'by hand, 2026-12-30; docs/devices/tchelicon-singles.md' }, strings: [],
  },
  {
    id: 'tchelicon-talkbox-synth', maker: 'TC-Helicon', model: 'Talkbox Synth', type: 'voc', midi: 'Y', sysex: '00 01 38',
    cpu: ['DSP563xx'], archives: ['TC-Helicon/tc-helicon_firmware_updates_201909.zip'], evidence: { added: 'by hand, 2026-12-30; docs/devices/tchelicon-singles.md' }, strings: [],
  },
  {
    id: 'tchelicon-voicetone-harmony-gxt', maker: 'TC-Helicon', model: 'VoiceTone Harmony-G XT', type: 'voc', midi: 'Y', sysex: '00 01 38',
    cpu: ['DSP563xx'], archives: ['TC-Helicon/tc-helicon_firmware_updates_201909.zip'], evidence: { added: 'by hand, 2026-12-30; docs/devices/tchelicon-voicetone-harmony-gxt.md' }, strings: [],
  },
  {
    id: 'tchelicon-voicetone-synth', maker: 'TC-Helicon', model: 'VoiceTone Synth', type: 'voc', midi: 'Y', sysex: '00 01 38',
    cpu: ['DSP563xx'], archives: ['TC-Helicon/tc-helicon_firmware_updates_201909.zip'], evidence: { added: 'by hand, 2026-12-30; docs/devices/tchelicon-voicetone-synth.md' }, strings: [],
  },
  {
    id: 'tchelicon-perform-vg', maker: 'TC-Helicon', model: 'Perform-VG', type: 'voc', midi: 'Y', sysex: '00 01 38',
    cpu: ['DSP563xx'], archives: ['TC-Helicon/tc-helicon_firmware_updates_201909.zip'], evidence: { added: 'by hand, 2026-12-30; docs/devices/tchelicon-perform-vg.md' }, strings: [],
  },
  {
    id: 'tchelicon-singthing', maker: 'TC-Helicon', model: 'SingThing', type: 'voc', midi: 'Y', sysex: '00 01 38',
    cpu: ['DSP563xx'], archives: ['TC-Helicon/tc-helicon_firmware_updates_201909.zip'], evidence: { added: 'by hand, 2026-12-30; docs/devices/tchelicon-singthing.md' }, strings: [],
  },
  {
    id: 'tchelicon-perform-vk', maker: 'TC-Helicon', model: 'Perform-VK', type: 'voc', midi: 'Y', sysex: '00 01 38',
    cpu: ['DSP563xx'], archives: ['TC-Helicon/tc-helicon_firmware_updates_201909.zip'], evidence: { added: 'by hand, 2026-12-30; docs/devices/tchelicon-perform-vk.md' }, strings: [],
  },
  {
    id: 'tchelicon-perform-ve', maker: 'TC-Helicon', model: 'Perform-VE', type: 'voc', midi: 'Y', sysex: '00 01 38',
    cpu: ['DSP563xx'], archives: ['TC-Helicon/tc-helicon_firmware_updates_201909.zip'], evidence: { added: 'by hand, 2026-12-30; docs/devices/tchelicon-perform-ve.md' }, strings: [],
  },
  // Linux on an ARM processor; presets, steps and setup from its own program (docs/devices/tchelicon-voicelive3.md).
  {
    id: 'tchelicon-voicelive3', maker: 'TC-Helicon', model: 'VoiceLive 3', type: 'voc', midi: 'Y', sysex: '00 01 38',
    cpu: ['ARM (Linux)'], archives: ['TC-Helicon/VoiceLive 3/VoiceLive3 2.3.07 Build379.syx'], evidence: { added: 'by hand, 2026-12-29; docs/devices/tchelicon-voicelive3.md' }, strings: [],
  },
  // From the maker's SysEx document 1.4; its software was not found (docs/devices/tchelicon-voiceworks.md).
  {
    id: 'tchelicon-voiceworks', maker: 'TC-Helicon', model: 'VoiceWorks', type: 'voc', midi: 'Y', sysex: '00 01 38',
    cpu: [], archives: ['(no firmware: the SysEx document 1.4)'], evidence: { added: 'by hand, 2026-12-25' }, strings: [],
  },
  // From the maker's manual; its OS updates are encrypted (docs/devices/radikal-accelerator.md).
  {
    id: 'radikal-accelerator', maker: 'Radikal Technologies', model: 'Accelerator', type: 'syn', midi: 'Y', sysex: '00 01 36',
    cpu: [], archives: ['Radikal Technologies/Accelerator/AccUpdate191b.zip'], evidence: { added: 'by hand, 2026-12-28' }, strings: [],
  },
  // The 300 with the LARC remote: other software (3.5L), more factory programs (docs/devices/lexicon-300.md).
  {
    id: 'lexicon-mpx200', maker: 'Lexicon', model: 'MPX 200', type: 'fx', midi: 'Y', sysex: '06', // docs/devices/lexicon-mpx200.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-28' }, strings: [],
  },
  {
    id: 'lexicon-300l', maker: 'Lexicon', model: '300L', type: 'fx', midi: 'Y', sysex: '06',
    cpu: ['68000'], archives: ['Lexicon M300 Firmware [see note].zip'], evidence: { added: 'by hand, 2026-12-25' }, strings: [],
  },
  {
    id: 'novation-circuit', maker: 'Novation', model: 'Circuit', type: 'drm', midi: 'Y', sysex: '00 20 29', // docs/devices/novation-circuit.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from its reference guide' }, strings: [],
  },
  {
    id: 'novation-circuit-tracks', maker: 'Novation', model: 'Circuit Tracks', type: 'drm', midi: 'Y', sysex: '00 20 29', // docs/devices/novation-circuit.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from its reference guide' }, strings: [],
  },
  {
    id: 'novation-circuit-mono-station', maker: 'Novation', model: 'Circuit Mono Station', type: 'syn', midi: 'Y', sysex: '00 20 29', // docs/devices/novation-circuit-mono-station.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from its reference guide' }, strings: [],
  },
  {
    id: 'novation-circuit-rhythm', maker: 'Novation', model: 'Circuit Rhythm', type: 'drm', midi: 'Y', sysex: '00 20 29', // docs/devices/novation-circuit-rhythm.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from its reference guide' }, strings: [],
  },
  {
    id: 'moog-minimoog-voyager', maker: 'Moog', model: 'Minimoog Voyager', type: 'syn', midi: 'Y', sysex: '04 01', // docs/devices/moog-minimoog-voyager.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from its manual' }, strings: [],
  },
  {
    id: 'moog-mf-104m', maker: 'Moog', model: 'MF-104M', type: 'fx', midi: 'Y', sysex: '', // docs/devices/moog-moogerfooger.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from its manual' }, strings: [],
  },
  {
    id: 'moog-mf-105m', maker: 'Moog', model: 'MF-105M', type: 'fx', midi: 'Y', sysex: '', // docs/devices/moog-moogerfooger.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from its manual' }, strings: [],
  },
  {
    id: 'moog-mf-108m', maker: 'Moog', model: 'MF-108M', type: 'fx', midi: 'Y', sysex: '', // docs/devices/moog-moogerfooger.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from its manual' }, strings: [],
  },
  {
    id: 'modal-electronics-argon8', maker: 'Modal Electronics', model: 'Argon8', type: 'syn', midi: 'Y', sysex: '', // docs/devices/modal-electronics.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from its manual' }, strings: [],
  },
  {
    id: 'modal-electronics-cobalt8', maker: 'Modal Electronics', model: 'Cobalt8', type: 'syn', midi: 'Y', sysex: '', // docs/devices/modal-electronics.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from its manual' }, strings: [],
  },
  {
    id: 'modal-electronics-cobalt5s', maker: 'Modal Electronics', model: 'Cobalt5S', type: 'syn', midi: 'Y', sysex: '', // docs/devices/modal-electronics.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from its manual' }, strings: [],
  },
  {
    id: 'modal-electronics-craftsynth-2', maker: 'Modal Electronics', model: 'CraftSynth 2', type: 'syn', midi: 'Y', sysex: '', // docs/devices/modal-electronics.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from its manual' }, strings: [],
  },
  {
    id: 'modal-electronics-skulpt', maker: 'Modal Electronics', model: 'Skulpt', type: 'syn', midi: 'Y', sysex: '', // docs/devices/modal-electronics.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from its manual' }, strings: [],
  },
  {
    id: 'behringer-wave', maker: 'Behringer', model: 'Wave', type: 'syn', midi: 'Y', sysex: '00 20 32', // docs/devices/behringer-wave.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from its manual' }, strings: [],
  },
  {
    id: 'behringer-pro-800', maker: 'Behringer', model: 'PRO-800', type: 'syn', midi: 'Y', sysex: '00 20 32', // docs/devices/behringer-pro-800.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'behringer-ub-xa', maker: 'Behringer', model: 'UB-Xa', type: 'syn', midi: 'Y', sysex: '00 20 32', // docs/devices/behringer-ub-xa.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'behringer-v-amp-3', maker: 'Behringer', model: 'V-Amp 3', type: 'gtr', midi: 'Y', sysex: '00 20 32', // docs/devices/behringer-v-amp-3.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'behringer-deq2496', maker: 'Behringer', model: 'DEQ2496', type: 'fx', midi: 'Y', sysex: '00 20 32', // docs/devices/behringer-deq2496.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'vox-tonelab-ex', maker: 'Vox', model: 'ToneLab EX', type: 'gtr', midi: 'Y', sysex: '42', // docs/devices/vox-tonelab-ex.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'johnson-j-station', maker: 'Johnson', model: 'J-Station', type: 'gtr', midi: 'Y', sysex: '00 00 10', // docs/devices/johnson-j-station.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'elektron-sidstation', maker: 'Elektron', model: 'SidStation', type: 'syn', midi: 'Y', sysex: '00 20 3C', // docs/devices/elektron-sidstation.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'zoom-9120', maker: 'Zoom', model: '9120', type: 'fx', midi: 'Y', sysex: '52', // docs/devices/zoom-9120.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'zoom-9030', maker: 'Zoom', model: '9030', type: 'gtr', midi: 'Y', sysex: '52', // docs/devices/zoom-9030.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'boss-me5', maker: 'Boss', model: 'ME-5', type: 'gtr', midi: 'Y', sysex: '41', // docs/devices/boss-me5.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'boss-me10', maker: 'Boss', model: 'ME-10', type: 'gtr', midi: 'Y', sysex: '41', // docs/devices/boss-me10.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'boss-dr660', maker: 'Boss', model: 'DR-660', type: 'drm', midi: 'Y', sysex: '41', // docs/devices/boss-dr660.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'boss-dr5', maker: 'Boss', model: 'DR-5', type: 'drm', midi: 'Y', sysex: '41', // docs/devices/boss-dr5.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'schmidt-eightvoice', maker: 'Schmidt', model: 'Eightvoice', type: 'syn', midi: 'Y', sysex: '', // docs/devices/schmidt-eightvoice.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'mfb-tanzmaus', maker: 'MFB', model: 'Tanzmaus', type: 'drm', midi: 'Y', sysex: '00 21 0B', // docs/devices/mfb-tanzmaus.md
    cpu: ['STM32F3'], archives: ['mfb tanzmaus update.rar'], evidence: { added: 'by hand, 2026-12-29, read from its program' }, strings: [],
  },
  {
    id: 'mfb-tanzbar-lite', maker: 'MFB', model: 'Tanzbär Lite', type: 'drm', midi: 'Y', sysex: '00 21 0B', // docs/devices/mfb-tanzbar-lite.md
    cpu: ['STM32F3'], archives: ['mfb tanzbaer lite update.rar'], evidence: { added: 'by hand, 2026-12-29, read from its program' }, strings: [],
  },
  {
    id: 'roland-xp50', maker: 'Roland', model: 'XP-50', type: 'syn', midi: 'Y', sysex: '41', // docs/devices/roland-xp50.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'roland-d5', maker: 'Roland', model: 'D-5', type: 'syn', midi: 'Y', sysex: '41', // docs/devices/roland-d5.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'roland-mc307', maker: 'Roland', model: 'MC-307', type: 'drm', midi: 'Y', sysex: '41', // docs/devices/roland-mc307.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'roland-r70', maker: 'Roland', model: 'R-70', type: 'drm', midi: 'Y', sysex: '41', // docs/devices/roland-r70.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'oberheim-teo-5', maker: 'Oberheim', model: 'TEO-5', type: 'syn', midi: 'Y', sysex: '10', // docs/devices/oberheim-teo-5.md
    cpu: ['ADSP-SC57x (ARM Cortex-A5 + SHARC+)'], archives: ['Oberheim/Teo-5/TEO-5_OS_Main_1.1.0.4.zip'], evidence: { added: 'by hand, 2026-12-29, read from its program' }, strings: [],
  },
  {
    id: 'roland-jv30', maker: 'Roland', model: 'JV-30', type: 'syn', midi: 'Y', sysex: '41', // docs/devices/roland-jv30.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'roland-jv35', maker: 'Roland', model: 'JV-35', type: 'syn', midi: 'Y', sysex: '41', // docs/devices/roland-jv30.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'roland-gp8', maker: 'Roland', model: 'GP-8', type: 'fx', midi: 'Y', sysex: '41', // docs/devices/roland-gp8.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'roland-gp16', maker: 'Roland', model: 'GP-16', type: 'fx', midi: 'Y', sysex: '41', // docs/devices/roland-gp8.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'roland-rsp550', maker: 'Roland', model: 'RSP-550', type: 'fx', midi: 'Y', sysex: '41', // docs/devices/roland-rsp550.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'roland-rd600', maker: 'Roland', model: 'RD-600', type: 'pno', midi: 'Y', sysex: '41', // docs/devices/roland-rd600.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'oberheim-ob-x8', maker: 'Oberheim', model: 'OB-X8', type: 'syn', midi: 'Y', sysex: '10', // docs/devices/oberheim-ob-x8.md
    cpu: ['ADSP-SC57x (ARM Cortex-A5 + SHARC+)'], archives: ['Oberheim/OB-X8/OB-X8-OS-v2.0.0.1.zip'], evidence: { added: 'by hand, 2026-12-29, read from its program' }, strings: [],
  },
  {
    id: 'roland-e660', maker: 'Roland', model: 'E-660', type: 'fx', midi: 'Y', sysex: '41', // docs/devices/roland-e660.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'roland-g800', maker: 'Roland', model: 'G-800', type: 'arr', midi: 'Y', sysex: '41', // docs/devices/roland-g800.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'roland-g1000', maker: 'Roland', model: 'G-1000', type: 'arr', midi: 'Y', sysex: '41', // docs/devices/roland-g1000.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'korg-n5', maker: 'Korg', model: 'N5', type: 'syn', midi: 'Y', sysex: '42', // docs/devices/korg-n5.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'korg-n5ex', maker: 'Korg', model: 'N5EX', type: 'syn', midi: 'Y', sysex: '42', // docs/devices/korg-n5.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'korg-n1', maker: 'Korg', model: 'N1', type: 'syn', midi: 'Y', sysex: '42', // docs/devices/korg-n5.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'korg-n1r', maker: 'Korg', model: 'N1R', type: 'syn', midi: 'Y', sysex: '42', // docs/devices/korg-n5.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'melbourne-instruments-nina', maker: 'Melbourne Instruments', model: 'Nina', type: 'syn', midi: 'Y', sysex: '', // docs/devices/melbourne-instruments-nina.md
    cpu: ['ARM64 (Linux)'], archives: ['Melbourne Instruments/Nina/nina-firmware-3.3.0.swu'], evidence: { added: 'by hand, 2026-12-29, from its manuals and data files' }, strings: [],
  },
  {
    id: 'nonlinear-labs-c15', maker: 'Nonlinear Labs', model: 'C15', type: 'syn', midi: 'Y', sysex: '', // docs/devices/nonlinear-labs-c15.md
    cpu: ['x86-64 (Linux)'], archives: ['Nonlinear Labs/C15/nonlinear-c15-update-26.34.01.tar'], evidence: { added: 'by hand, 2026-12-29, from its manual and its program' }, strings: [],
  },
  {
    id: 'manikin-memotron', maker: 'Manikin', model: 'Memotron', type: 'syn', midi: 'Y', sysex: '00 20 57', // docs/devices/manikin-memotron.md
    cpu: ['MSP430', 'TMS320C6x'], archives: ['memotron_keyboard_os13.zip'], evidence: { added: 'by hand, 2026-12-29, from its OS 1.3' }, strings: [],
  },
  {
    id: 'polyend-medusa', maker: 'Polyend', model: 'Medusa', type: 'syn', midi: 'Y', sysex: '', // docs/devices/polyend-medusa.md
    cpu: ['MK20DX256 (Cortex-M4)'], archives: ['Polyend/Medusa/Medusa_Firmware_4.0.1.zip'], evidence: { added: 'by hand, 2026-12-29, read from its program' }, strings: [],
  },
  {
    id: 'polyend-synth', maker: 'Polyend', model: 'Synth', type: 'syn', midi: 'Y', sysex: '', // docs/devices/polyend-synth.md
    cpu: ['i.MX RT (Cortex-M7)'], archives: ['Polyend/Synth/Synth-2.0.1-Update.zip'], evidence: { added: 'by hand, 2026-12-29, read from its program' }, strings: [],
  },
  {
    id: 'roland-pma5', maker: 'Roland', model: 'PMA-5', type: 'syn', midi: 'Y', sysex: '41', // docs/devices/roland-pma5.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'roland-spd20', maker: 'Roland', model: 'SPD-20', type: 'drm', midi: 'Y', sysex: '41', // docs/devices/roland-spd20.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'roland-spd11', maker: 'Roland', model: 'SPD-11', type: 'drm', midi: 'Y', sysex: '41', // docs/devices/roland-spd11.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'roland-spd8', maker: 'Roland', model: 'SPD-8', type: 'drm', midi: 'Y', sysex: '41', // docs/devices/roland-spd8.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'roland-js30', maker: 'Roland', model: 'JS-30', type: 'smp', midi: 'Y', sysex: '41', // docs/devices/roland-js30.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'rhodes-chroma-polaris', maker: 'Rhodes', model: 'Chroma Polaris', type: 'syn', midi: 'Y', sysex: '08', // docs/devices/rhodes-chroma-polaris.md
    cpu: ['80186'], archives: [], evidence: { added: 'by hand, 2026-12-29, from its manuals and its program' }, strings: [],
  },
  {
    id: 'rhodes-vk1000', maker: 'Rhodes', model: 'VK-1000', type: 'pno', midi: 'Y', sysex: '41', // docs/devices/rhodes-vk1000.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'roland-e600', maker: 'Roland', model: 'E-600', type: 'arr', midi: 'Y', sysex: '41', // docs/devices/roland-e600.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'roland-hpd15', maker: 'Roland', model: 'HandSonic HPD-15', type: 'drm', midi: 'Y', sysex: '41', // docs/devices/roland-hpd15.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'roland-ddr30', maker: 'Roland', model: 'DDR-30', type: 'drm', midi: 'Y', sysex: '41', // docs/devices/roland-ddr30.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'roland-d2', maker: 'Roland', model: 'D2', type: 'syn', midi: 'Y', sysex: '41', // docs/devices/roland-d2.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'roland-srv3030', maker: 'Roland', model: 'SRV-3030', type: 'fx', midi: 'Y', sysex: '41', // docs/devices/roland-srv3030.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'studio-electronics-omega-8', maker: 'Studio Electronics', model: 'Omega 8', type: 'syn', midi: 'Y', sysex: '', // docs/devices/studio-electronics-omega-8.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'studio-electronics-se-1x', maker: 'Studio Electronics', model: 'SE-1X', type: 'syn', midi: 'Y', sysex: '', // docs/devices/studio-electronics-se-1x.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'studio-electronics-atc-1', maker: 'Studio Electronics', model: 'ATC-1', type: 'syn', midi: 'Y', sysex: '', // docs/devices/studio-electronics-atc-1.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'studio-electronics-code', maker: 'Studio Electronics', model: 'Code', type: 'syn', midi: 'Y', sysex: '', // docs/devices/studio-electronics-code.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'red-sound-darkstar', maker: 'Red Sound', model: 'Darkstar', type: 'syn', midi: 'Y', sysex: '', // docs/devices/red-sound-darkstar.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'red-sound-darkstar-xp2', maker: 'Red Sound', model: 'Darkstar XP2', type: 'syn', midi: 'Y', sysex: '', // docs/devices/red-sound-darkstar-xp2.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'creamware-asb-minimax', maker: 'Creamware', model: 'ASB Minimax', type: 'syn', midi: 'Y', sysex: '', // docs/devices/creamware-asb-minimax.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'hughes-kettner-grandmeister-36', maker: 'Hughes & Kettner', model: 'GrandMeister 36', type: 'gtr', midi: 'Y', sysex: '', // docs/devices/hughes-kettner-grandmeister-36.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'jomox-mbase-11', maker: 'Jomox', model: 'MBase 11', type: 'drm', midi: 'Y', sysex: '', // docs/devices/jomox-mbase-11.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'jomox-mbrane-11', maker: 'Jomox', model: 'M.Brane 11', type: 'drm', midi: 'Y', sysex: '', // docs/devices/jomox-mbrane-11.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'jomox-modbrane-11', maker: 'Jomox', model: 'Mod.Brane 11', type: 'drm', midi: 'Y', sysex: '', // docs/devices/jomox-modbrane-11.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'mfb-dominion-club', maker: 'MFB', model: 'Dominion Club', type: 'syn', midi: 'Y', sysex: '', // docs/devices/mfb-dominion-club.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'line6-podxt', maker: 'Line 6', model: 'POD xt', type: 'gtr', midi: 'Y', sysex: '00 01 0C', // docs/devices/line6-podxt.md
    cpu: ['8051', 'SHARC'], archives: ['PODxt_3_01.xtf'], evidence: {}, strings: [],
  },
  {
    id: 'line6-m13', maker: 'Line 6', model: 'M13', type: 'gtr', midi: 'Y', sysex: '00 01 0C', // docs/devices/line6-m13.md
    cpu: ['ARM7'], archives: ['M13_BFlash_2_04_00.syx'], evidence: {}, strings: [],
  },
  // docs/devices/line6-dl4mkii.md
  { id: 'line6-dl4mkii', maker: 'Line 6', model: 'DL4 MkII', type: 'fx', midi: 'Y', sysex: '00 01 0C 25', cpu: ['i.MX RT'], archives: ['Line 6/DL4_MKII_v1.10.0-rc2_0x9f13feb.dl4'], evidence: { added: 'by hand, 2026-12-30; from the 1.10 update' }, strings: [] },
  {
    id: 'line6-dt25', maker: 'Line 6', model: 'DT25', type: 'gtr', midi: 'Y', sysex: '', // docs/devices/line6-dt25.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'line6-dt50', maker: 'Line 6', model: 'DT50', type: 'gtr', midi: 'Y', sysex: '', // docs/devices/line6-dt50.md
    cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29, from documents' }, strings: [],
  },
  {
    id: 'polyend-play', maker: 'Polyend', model: 'Play', type: 'syn', midi: 'Y', sysex: '', // docs/devices/polyend-play.md
    cpu: ['i.MX RT (Cortex-M7)'], archives: ['Polyend/Play/PolyendPlay_v1.6.0.ppf_.zip'], evidence: { added: 'by hand, 2026-12-29, read from its program' }, strings: [],
  },
  {
    id: 'polyend-play-plus', maker: 'Polyend', model: 'Play+', type: 'syn', midi: 'Y', sysex: '', // docs/devices/polyend-play.md
    cpu: ['i.MX RT (Cortex-M7)'], archives: ['Polyend/Play/PlayPlus_v1.3.0.zip'], evidence: { added: 'by hand, 2026-12-29, read from its program' }, strings: [],
  },
  {
    id: 'polyend-tracker', maker: 'Polyend', model: 'Tracker', type: 'syn', midi: 'Y', sysex: '', // docs/devices/polyend-tracker.md
    cpu: ['Kinetis K66 (Cortex-M4)'], archives: ['Polyend/Tracker/PolyendTracker_1.9.2.ptf.zip'], evidence: { added: 'by hand, 2026-12-29, read from its program' }, strings: [],
  },
  {
    id: 'polyend-tracker-mini', maker: 'Polyend', model: 'Tracker Mini', type: 'syn', midi: 'Y', sysex: '', // docs/devices/polyend-tracker-mini.md
    cpu: ['i.MX RT (Cortex-M7)'], archives: ['Polyend/Tracker/TrackerMini_2.2.1.ptf.zip'], evidence: { added: 'by hand, 2026-12-29, read from its program' }, strings: [],
  },
  {
    id: 'polyend-tracker-plus', maker: 'Polyend', model: 'Tracker+', type: 'syn', midi: 'Y', sysex: '', // docs/devices/polyend-tracker-mini.md
    cpu: ['i.MX RT (Cortex-M7)'], archives: ['Polyend/Tracker/TrackerPlus_1.2.0.ptf.zip'], evidence: { added: 'by hand, 2026-12-29, read from its program' }, strings: [],
  },
  {
    id: 'hammond-xk1c', maker: 'Hammond', model: 'XK-1c', type: 'pno', midi: 'Y', sysex: '55', // docs/devices/hammond-xk1c.md
    cpu: ['SH-2A'], archives: ['XK1C_Release1.zip'], evidence: { added: 'by hand, 2026-12-29, from its OS' }, strings: [],
  },
  {
    id: 'hammond-sk1', maker: 'Hammond', model: 'SK1 / SK2', type: 'pno', midi: 'Y', sysex: '55', // docs/devices/hammond-sk.md
    cpu: ['SH-2A'], archives: ['sk_release87.zip'], evidence: { added: 'by hand, 2026-12-29, from its OS' }, strings: [],
  },
  {
    id: 'hammond-skx', maker: 'Hammond', model: 'SKX', type: 'pno', midi: 'Y', sysex: '55', // docs/devices/hammond-sk.md
    cpu: ['SH-2A'], archives: ['skx_release14.zip'], evidence: { added: 'by hand, 2026-12-29, from its OS' }, strings: [],
  },
  {
    id: 'hammond-xk4', maker: 'Hammond', model: 'XK-4', type: 'pno', midi: 'Y', sysex: '55', // docs/devices/hammond-arm.md
    cpu: ['ARM'], archives: ['xk4_release12.zip'], evidence: { added: 'by hand, 2026-12-29, from its OS' }, strings: [],
  },
  {
    id: 'hammond-xk7', maker: 'Hammond', model: 'XK-7', type: 'pno', midi: 'Y', sysex: '55', // docs/devices/hammond-arm.md
    cpu: ['ARM'], archives: ['xk7_release12.zip'], evidence: { added: 'by hand, 2026-12-29, from its OS' }, strings: [],
  },
  {
    id: 'hammond-skpro', maker: 'Hammond', model: 'SK PRO / SKX PRO', type: 'pno', midi: 'Y', sysex: '55', // docs/devices/hammond-arm.md
    cpu: ['ARM'], archives: ['skpro_release20.zip', 'skxpro_release15.zip'], evidence: { added: 'by hand, 2026-12-29, from its OS' }, strings: [],
  },
  {
    id: 'hammond-xk5', maker: 'Hammond', model: 'XK-5', type: 'pno', midi: 'Y', sysex: '55', // docs/devices/hammond-xk5.md
    cpu: ['ARM'], archives: ['xk5release35.zip'], evidence: { added: 'by hand, 2026-12-29, from its OS' }, strings: [],
  },
  {
    id: 'studiologic-numa-compact', maker: 'Studiologic', model: 'Numa Compact', type: 'pno', midi: 'Y', sysex: '', // docs/devices/studiologic-numa-compact.md
    cpu: ['Dream SAM'], archives: ['Numacompact-1.05.dfu'], evidence: { added: 'by hand, 2026-12-29, from its OS' }, strings: [],
  },
  {
    id: 'studiologic-numa-organ', maker: 'Studiologic', model: 'Numa Organ', type: 'pno', midi: 'Y', sysex: '', // docs/devices/studiologic-numa-organ.md
    cpu: ['AT32UC3', 'TMS320C67x'], archives: ['NumaOrgan-Panel_Firmware_3.5.bin'], evidence: { added: 'by hand, 2026-12-29, from its OS' }, strings: [],
  },
  {
    id: 'studiologic-numa-piano', maker: 'Studiologic', model: 'Numa Piano', type: 'pno', midi: 'Y', sysex: '', // docs/devices/studiologic-numa-piano.md
    cpu: ['C8051F340', 'TMS320C67x'], archives: ['DSP_2.0_Panel_1.19.zip'], evidence: { added: 'by hand, 2026-12-29, from its OS' }, strings: [],
  },
  {
    id: 'studiologic-numa-x-piano', maker: 'Studiologic', model: 'Numa X Piano', type: 'pno', midi: 'Y', sysex: '', // docs/devices/studiologic-numa-x-piano.md
    cpu: ['STM32', 'Dream'], archives: ['X-PIANO_FW_UPDATE_3.0.3.bin'], evidence: { added: 'by hand, 2026-12-29, from its OS' }, strings: [],
  },
  {
    id: 'studiologic-numa-concert', maker: 'Studiologic', model: 'Numa Concert', type: 'pno', midi: 'Y', sysex: '', // docs/devices/studiologic-numa-concert.md
    cpu: ['C8051F34x', 'TMS320C67x'], archives: ['Numa Concert Firmware 2.3.fnc'], evidence: { added: 'by hand, 2026-12-29, from its OS' }, strings: [],
  },
  {
    id: 'studiologic-numa-stage', maker: 'Studiologic', model: 'Numa Stage', type: 'pno', midi: 'Y', sysex: '', // docs/devices/studiologic-numa-concert.md
    cpu: ['C8051F34x', 'TMS320C67x'], archives: ['Numa Stage Firmware 2.2.fnc'], evidence: { added: 'by hand, 2026-12-29, from its OS' }, strings: [],
  },
  { id: 'dexibell-combo-j7', maker: 'Dexibell', model: 'Combo J7', type: 'pno', midi: 'Y', sysex: '', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] }, // docs/devices/dexibell.md
  { id: 'dexibell-vivo-s7', maker: 'Dexibell', model: 'Vivo S7', type: 'pno', midi: 'Y', sysex: '', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] }, // docs/devices/dexibell.md
  { id: 'dexibell-vivo-s9', maker: 'Dexibell', model: 'Vivo S9', type: 'pno', midi: 'Y', sysex: '', cpu: [], archives: [], evidence: { added: 'by hand, 2026-12-29; from documents' }, strings: [] }, // docs/devices/dexibell.md
  {
    id: 'studiologic-numa-compact-2x', maker: 'Studiologic', model: 'Numa Compact 2x', type: 'pno', midi: 'Y', sysex: '', // docs/devices/studiologic-numa-compact-2.md
    cpu: ['Dream SAM5000'], archives: ['nc2x_firmware_2.0.1.zip'], evidence: { added: 'by hand, 2026-12-29, from its OS' }, strings: [],
  },
  {
    id: 'studiologic-numa-compact-2', maker: 'Studiologic', model: 'Numa Compact 2', type: 'pno', midi: 'Y', sysex: '', // docs/devices/studiologic-numa-compact-2.md
    cpu: ['Dream SAM5000'], archives: ['nc2_firmware_2.0.1.zip'], evidence: { added: 'by hand, 2026-12-29, from its OS' }, strings: [],
  },
  {
    id: 'studiologic-numa-compact-se', maker: 'Studiologic', model: 'Numa Compact SE', type: 'pno', midi: 'Y', sysex: '', // docs/devices/studiologic-numa-compact-2.md
    cpu: ['Dream SAM5000'], archives: ['NCSE_FW_UPDATE_1.0.2.bin'], evidence: { added: 'by hand, 2026-12-29, from its OS' }, strings: [],
  },
  {
    id: 'hammond-msolo', maker: 'Hammond', model: 'M-solo', type: 'pno', midi: 'Y', sysex: '', // docs/devices/hammond-msolo.md
    cpu: ['ARM'], archives: ['msolo_Release12.zip'], evidence: { added: 'by hand, 2026-12-29, from its OS' }, strings: [],
  },
];
