// Yamaha DX7s: the DX7II-D's voice (VCED + ACED) and performance formats with one voice per
// performance. Built on the DX7II definition (yamaha-dx7ii.js): the DX7s v1.3 firmware
// (z:/firmwares/Yamaha/Yamaha DX7S V1.3 ...zip, 32 KB at 8000h) has the same bulk headers ("LM  8973PE",
// "LM  8973PM", "LM  8973S ", "LM  MCRYE"...), and its receiver (C273) takes the DX7II's parameter-change
// groups and numbers (18h 0-49h, 19h performance 0-34h and system 40h-53h).
//
// Labels, value texts and ranges are the DX7s's own (docs/devices/yamaha-dx7s.md): each edit page has a
// list of the bytes it edits (table 9B1C, by page number RAM 36A1h; resolved to the voice 28C6h, additional
// data 2961h, performance 2FF2h or system 3058h at 99A5), the maxima of the same entries (tables 9BCD /
// 9BED) and the label texts (0-terminated, each group followed by its pointer table: DEA9, DEF3, DF14,
// DF76, DFDD, E041, E0C3, E21A, E2F1, E399, E4C9, E517, E537, E69E, E76E). Every maximum there is
// the DX7II's, except the micro tuning table (4Bh: CRT 1-63). Checked in an emulator of its v1.3 OS (tools/yamaha/check_editor.mjs dx7s), not on a DX7s.

import { buildDX7II } from './yamaha-dx7ii.js';
import { MICRO_NAMES_DX7S, dx7sSysParams, dx7sPced, SYS_INIT_DX7S, amsFromAcedDX7s } from './yamaha-dx7s-data.js';

const def = buildDX7II({
  id: 'yamaha-dx7s',
  name: 'DX7s',
  single: true,
  banks64: true,
  // checked in an emulator of its v1.3 OS (tools/yamaha/check_editor.mjs dx7s): its master tuning receiver keeps the
  // value (the DX7II's does not); no PAN button (19h 54h does nothing); VOICE (panel switch 20h) leaves EDIT and
  // performance play, where it takes no program change for a voice (3192h); a voice from memory gets the additional
  // Ams as its DX7 Ams when that is above 3 (B005), else keeps the VMEM's
  masterTuneParam: true,
  panButton: false,
  playButton: 0x20,
  amemFix: amsFromAcedDX7s,
  voice: (v) => { for (const p of v.params) if (/^op\d_ams$/.test(p.key)) Object.assign(p, { max: 7, help: 'The DX7 voice\'s amplitude modulation sensitivity, kept for DX7 compatibility: the DX7s has no page for it. A voice it selects from memory holds 4-7 here when its A mod sens. is above 3.' }); },
  preferBonus: -0.5,
  deviceIds: ['yamaha-dx7ii'],
  // voice pages 6-0Ch (labels DEA9-E0C3, entries 9B44-9B61)
  labels: {
    als: 'Algorithm select', fbl: 'Feedback', opi: 'Osc key sync', trnp: 'Middle C', // DEA9 (+ "Name :")
    pm: 'Frequency', pc: 'F-coarse', pf: 'F-fine', pd: 'Osc detune', // DEF3 and "Frequency(Ratio)" / "Fixed freq (Hz)" (D1B0)
    r: 'EG-R', l: 'EG-L', rs: 'Rate scaling', // DF14
    tl: 'Output level', bp: 'Break point', lc: 'L-curve', rc: 'R-curve', ld: 'L-depth', rd: 'R-depth', // DF76 ("Scal. mode:" first)
    kvs: 'Key velocity', lpms: 'P mod sens.', // DFDD ("A mod sens." edits the additional data's Ams, 9A0F)
    lfks: 'LFO key sync', lfw: 'LFO wave', lfs: 'LFO speed', lfd: 'LFO delay', lpmd: 'LFO PM depth', lamd: 'LFO AM depth', // E041
    pr: 'PEGR', pl: 'PEGL', // E0C3
    ams: 'Ams (DX7 voice)',
  },
  help: {
    ams: 'The DX7 voice\'s amplitude modulation sensitivity (0-3), kept for DX7 compatibility: the DX7s has no page for it (its "A mod sens." page edits the additional Ams 0-7).',
    trnp: 'Middle C: the note middle C plays (C3 = none).',
  },
  texts: {
    CURVES: ['-LIN', '-EXP', '+EXP', '+LIN'], // DF98 -> DF84..DF93
    WAVES: ['Triangl', 'Saw dwn', 'Saw up', 'Square', 'Sine', 'S/Hold'], // E079
    OFFON: ['off', 'on'], // DBB5 / DBB2
    OSC_MODES: ['Ratio', 'Fixed (Hz)'], // "Frequency(Ratio)" DEB3, "Fixed freq (Hz)" DEC4
    PORTA: [['Sus-key p retain', 'Sus-key p follow'], ['Fingerd porta', 'Full time porta']], // E284 + E2BB; E2CF (D8A3)
  },
  // additional data (pages 9, 0Ah, 0Bh, 0Ch, 16h-19h: entries 9B50-9B7A, labels as above and E21A, E2F1, E2F9, E399, the FC page E3BA..)
  aced: {
    op_scm: { label: 'Scal. mode', options: [[0, 'nomal'], [1, 'frac.']], help: 'Scal. mode: normal ("nomal" on the DX7s), or fractional scaling, which the DX7s takes from its cartridge: without one, a voice it selects from memory plays in normal mode (a ? before its name; 8B1E).' },
    op_ams7: { label: 'A mod sens.', help: 'A mod sens. (0-7): amplitude modulation sensitivity, as the DX7s edits it on its sensitivity page.' },
    pegr: { label: 'PEG range', options: [[0, '8oct'], [1, '2oct'], [2, '1oct'], [3, '1/2oct']] }, // E0E9
    vpsw: { label: 'PEG velocity', options: [[0, 'off'], [1, 'on']] },
    pgrs: { label: 'PEG scaling' },
    ltrg: { label: 'LFO mode', options: [[0, 'Single'], [1, 'Multi']] }, // D39B
    pmod: { label: 'KeyMode', options: [[0, 'Poly'], [1, 'Mono'], [2, 'Uni Poly'], [3, 'Uni Mono']] }, // E230
    udtn: { label: 'Unison detune' },
    rndp: { label: 'Random pitch' },
    pbr: { label: 'P-bend range' },
    pbs: { label: 'P-bend step' },
    pbm: { label: 'PB mode', options: [[0, 'Normal'], [1, 'Lowest'], [2, 'Highest'], [3, 'Key-on']] }, // E25F
    porm: { label: 'Porta mode', help: 'Poly: "Sus-key p" retain or follow; mono: Fingerd porta or Full time porta (no label of its own on the DX7s).' },
    pqnt: { label: 'Porta step' },
    pos: { label: 'Porta time' },
    ...Object.fromEntries([['mw', 'MW'], ['fc1', 'FC1'], ['bc', 'BC'], ['at', 'AT'], ['fc2', 'FC2'], ['mc', 'MC']].flatMap(([k, t]) => [
      [`${k}_pmod`, { label: `${t} PM depth` }], [`${k}_amod`, { label: `${t} AM depth` }], [`${k}_egbias`, { label: `${t} EG-bias` }],
      [`${k}_pbias`, { label: `${t} P-bias`, format: (v) => `${v > 50 ? '+' : ''}${v - 50}` }], [`${k}_vol`, { label: `${t} volume` }],
    ])),
    fccs1: { label: 'FC1 -> CS1', options: [[0, 'off'], [1, 'on']], help: 'The page "FC1 -> CS1 :": foot controller 1 acts as continuous slider 1.' },
  },
  pced: dx7sPced(MICRO_NAMES_DX7S),
  sysParams: dx7sSysParams,
  sysInit: SYS_INIT_DX7S,
  coverage: 'Edits the DX7s\'s voices, performances, system setup, micro tunings and fractional scaling. Every voice parameter with its additional settings, the performance, system setup, micro tuning, fractional scaling and the Branch Library, with the DX7s\'s own page names, value texts and ranges; a performance plays voice A only, and settings the DX7s neither shows nor uses are kept read-only; the system setup as its MIDI and exclusive pages show it; the 64 internal voices and the cartridge\'s in the slot list. Checked against the DX7s\'s own software running in an emulator, not yet on a real DX7s.',
});

export default def;
