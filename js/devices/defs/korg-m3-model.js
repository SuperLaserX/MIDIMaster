// The Korg M3 (OS 2.0.5; 61, 73, 88 and the module: one program) as a model for the korg-m50-*.js builders: its tables, ROM names, sizes and
// places, its banks, RADIAS programs and KARMA. docs/devices/korg-m3.md.
import * as D from './korg-m3-data.js';
import * as N from './korg-m3-names.js';
import { INIT } from './korg-m3-init.js';
import { KNOB, list, pad, putText } from './korg-m50-params.js';
import { KARMA_LISTS, karmaParams, karmaSections, noteMapGrid } from './korg-m3-karma.js';
import { withRadias, bands, sequenceGrids, radiasAdjust, plainRadias, isRadias, radiasBanks, learnBank, radiasToCommon, radiasRead, RADIAS_SECTIONS, bandGrid } from './korg-m3-radias.js';
import { m3Objects, M3_KINDS, demoRequest, demoData, demoKeep, motionFits, motionKept, GE_INFO } from './korg-m3-objects.js';
import { GE_SIZE, TEMPLATE_SIZE, sealed } from './korg-m3-kge.js';

const LFO = D.PROGRAM.find((r) => r[1] === 'Common LFO' && r[2] === 'Waveform');
/** Samples whose names are not in the OS: in the unit's RAM, on boards that came later. */
const unnamed = Array(1000).fill('');
const RADIAS_SIZE = 3672;
const letters = (n) => [...'ABCDEFG'.slice(0, n)], user = (first, lsb) => letters(7).map((x, n) => ({ id: first + n, code: 0x40 + n, lsb: lsb + n, label: `U-${x}` }));
const int = (n) => letters(n).map((x, b) => ({ id: b, code: b, lsb: b, label: `I-${x}` }));
/** The controllers of KARMA and the X-Y mode are global settings; these are the OS's own first ones. */
const given = [['KARMA CC', 'KARMA', { 'KARMA On/Off': 14, 'KARMA Latch': 31, Scene: 30, ...Object.fromEntries(list(8, (k) => [`Slider ${k + 1}`, 22 + k])), ...Object.fromEntries(list(8, (k) => [`SW ${k + 1}`, 102 + k])) }], ['X-Y CC', 'X-Y', { 'X (X-Y Mode)': 118, 'Y (X-Y Mode)': 119 }]]
  .flatMap(([from, card, usual]) => D.GLOBAL.filter((r) => r[1] === from).map(([, , label, at]) => [card, label, usual[label], at, /On\/Off|Latch|^SW/.test(label), from]));
const section = (keys) => keys.map((k) => (typeof k === 'string' ? { key: k, label: k } : k));

const BANKS = { program: [...int(6), ...user(17, 8)], combi: [...int(7), ...user(7, 8)] };
// the file's banks: INT-F 8000h, the user banks 20000h + n (docs/devices/korg-m3.md, ".PCG")
const pcgBanks = (kind) => BANKS[kind].map((b) => [b.code >= 0x40 ? 0x20000 + b.code - 0x40 : kind === 'program' && b.id === 5 ? 0x8000 : b.id, 128, `Bank ${b.label}`, b.id, 0]);

export const M3 = {
  id: 'korg-m3', name: 'M3', product: 0x75, head: [0x75], pcg: 0x75, ...D, ...N, INIT, lfoWaves: LFO[7],
  size: { program: 4208, combi: 7492, song: 13332, kit: 12824, global: 27452, formant: 0x3000, ge: GE_SIZE, geTemplate: TEMPLATE_SIZE, geInfo: GE_INFO },
  at: { mode: 0xcb8, channel: 27394 },
  banks: BANKS, kits: 144, patterns: 0,
  osc2: 0x188, layers: 4, kitKey: 100, // oscillator 2 from oscillator 1; samples by velocity; bytes of a drum kit's key
  samples: [N.MULTISAMPLES, N.STEREO_MULTISAMPLES, unnamed, unnamed, N.EX1_MULTISAMPLES, N.EX1_STEREO_MULTISAMPLES, N.EX2_MULTISAMPLES, N.EX2_STEREO_MULTISAMPLES, N.EX3_MULTISAMPLES, N.EX3_STEREO_MULTISAMPLES, ...list(10, () => unnamed)],
  drumSamples: [N.DRUMSAMPLES, N.STEREO_DRUMSAMPLES, ...list(18, () => unnamed)],
  bankWords: D.TEXTS[D.OSCILLATOR.find((r) => r[2] === 'Bank')[7]],
  double: 154, lastDrumPreset: N.DRUM_TRACKS.length - 1, globalGroup: 0x151, globalSendOnly: (g) => g === 0x151, globalNote: 'Changes of the audio inputs play at once. All others', version: 0x10, topMode: 7, modeAnswers: true, karma: true, drumByNumber: true,
  knobs: ['Off', 'Slider Mod. 5 (CC#17)', 'Slider Mod. 6 (CC#19)', 'Slider Mod. 7 (CC#20)', 'Slider Mod. 8 (CC#21)', ...KNOB.slice(KNOB.indexOf('Master Volume'))],
  panel: { knobs: 'Sliders 1-4', mod: 'Sliders 5-8', mods: [['Slider 5', 17], ['Slider 6', 19], ['Slider 7', 20], ['Slider 8', 21]], given },
  layout: {
    groups: { program: 0x55, programEdit: 0x7c, song: 0xbe, kit: 0xbd, effects: { program: 0x2d, combi: 6, song: 0xfd }, adjust: { program: 0x56, combi: 0x34, song: 0x101 } },
    adjustAt: 0xcd4, partsAt: 0x1644, songShift: 0x1300, tempo: 'KARMA|Tempo',
    global: {
      names: { program: ['Program', 0x3d72, 0x3f22], combi: ['Combination', 0x4ca2, 0x4e52], ge: ['GE', 0x5bd2, 0x5d82] }, scale: (s, k) => 0x3c32 + 12 * s + 11 - k, note: (n) => 0x3d71 - n, kept: [4, 7, 9, 0x6b03],
      setups: { at: 0x0c, size: 0x78, used: 0x3c0c, controls: [[(k) => `Slider ${k + 1}`, 8, 0x18, 'cc'], [(k) => `Switch ${k + 1}`, 8, 0x38, 'cc'], [(k) => `Pad ${k + 1}`, 8, 0x58, 'note']] },
    },
    types: { program: 0, combi: 1, song: 2, global: 3, kit: 4, ge: 6, geTemplate: 7, geInfo: 0x16, control: 8, events: 9, formant: 0x0a, drum: 0x0b, drumEvents: 0x0c, cue: 0x0d },
    bankTypes: { 0x0f: 'program', 0x10: 'program', 0x11: 'combi', 0x12: 'kit', 0x17: 'geInfo' },
    protect: { program: 1, combi: 2, song: 4, control: 4, kit: 8, ge: 0x20, geTemplate: 0x20 },
    modes: ['Combination', 'Combination Edit', 'Program', 'Program Edit', 'Sequencer', 'Sampling', 'Global', 'Media'],
  },
  // a RADIAS program is a kind of message of its own, and shorter
  shortest: { program: RADIAS_SIZE }, moreTypes: { 0x0e: 'program' },
  packed: (kind, d) => (kind === 'program' && isRadias(d) ? [0x0e, d.subarray(0, RADIAS_SIZE)] : kind === 'ge' || kind === 'geTemplate' ? [kind === 'ge' ? 6 : 7, sealed(d)] : null),
  bankType: (kind, bank, programs) => (kind !== 'program' ? null : (programs ? isRadias(programs[BANKS.program.findIndex((b) => b.id === bank) * 128]) : radiasBanks.has(bank)) ? 0x10 : 0x0f),
  learn: learnBank,
  words: { ge: 'user GE', geTemplate: 'GE template', geInfo: 'names of user GE', formant: 'formant motion' },
  refused: { 4: 'the unit is in another mode, or its bank holds the other kind of program (EDS or RADIAS)' },
  modelLists: KARMA_LISTS, namesFrom: ['ge'], moreObjects: m3Objects, moreKinds: M3_KINDS, demoRequest, demoData, demoKeep,
  kept: (kind, d) => (kind === 'formant' ? motionKept(d) : null), never: (m) => (m.kind === 'formant' && m.data && !m.all && !motionFits(m.data) ? 'a formant motion that is longer than its place' : null),
  groupInfo: (kind, params) => ({ 'Custom Note Map': noteMapGrid(params), 'Vocoder Bands': bandGrid(params), ...(kind === 'program' ? sequenceGrids(params) : {}) }),
  adjustOf: (d, part, common) => (plainRadias(M3)(d, part) ? radiasAdjust(M3, common) : null),
  isOtherProgram: isRadias, otherToCommon: (d, more) => { const read = (M3.radiasReader ??= radiasRead(more.params)); return radiasToCommon(d, { ...more, g: read(d) }); },
  moreParams(params) {
    params.program = [...withRadias(M3, params.program), ...karmaParams(M3, 'program')];
    for (const k of ['combi', 'song']) params[k] = [...bands(params[k], M3), ...karmaParams(M3, k)];
  },
  sections: {
    program: section(['Play', 'Basic', 'OSC1', 'Filter1', 'Amp1', 'LFO1', 'OSC2', 'Filter2', 'Amp2', 'LFO2', 'Common', ...RADIAS_SECTIONS, 'Inputs', 'Pads/Drum', 'Vector', 'Tone Adjust', 'Insert FX', 'Master FX', ...karmaSections('program')]),
    sound: section(['Common', 'Pads/Drum', 'Vocoder', 'Inputs', 'Insert FX', 'Master FX', ...karmaSections('combi')]),
    song: section(['Audio tracks']),
    global: section(['Basic', 'MIDI', 'Controllers', 'Inputs', 'User Scale', 'Categories', 'External']),
  },
  globalPages: { Basic: 'Basic', 'KARMA / Drum Track': 'Basic', System: 'Basic', 'Memory Protect': 'Basic', ...Object.fromEntries(['Analog Input 1', 'Analog Input 2', 'S/P DIF L', 'S/P DIF R', 'FireWire L', 'FireWire R'].map((k) => [k, 'Inputs'])) },
  /** Demo mode: INT-F has RADIAS programs. */
  demoProgram(n, init) {
    if (Math.floor(n / 128) !== 5) return null;
    const d = init.radias(), k = n % 4;
    putText(d, 0, `${['Radias Saw', 'Radias Bell', 'Radias Formant', 'Radias Noise'][k]} ${(n & 127) + 1}`);
    d[0xd42] = [0x00, 0x06, 0x04, 0x05][k]; d[0xd44] = [0, 40, 64, 64][k]; d[0xcc2] = n & 15;
    return d;
  },
  pcgKinds: () => ({
    program: { group: 'PRG1', flags: 0x400, bank: 'PBK1', other: 'MBK1', chunk: (items) => (isRadias(items[0]) ? 'MBK1' : 'PBK1'), title: 'Programs', banks: pcgBanks('program') },
    combi: { group: 'CMB1', bank: 'CBK1', title: 'Combinations', banks: pcgBanks('combi') },
    kit: { group: 'DKT1', bank: 'DBK1', title: 'Drum Kits', banks: [[0, 32, '000-031(INT)', 0, 0], ...list(7, (k) => [0x20000 + k, 16, `${pad(32 + 16 * k)}-${pad(47 + 16 * k)}(U-${'ABCDEFG'[k]})`, 0, 32 + 16 * k])] },
    global: { group: 'GLB1', title: 'Global Setting', banks: [] },
    formant: { group: 'FRM1', flat: true, title: 'Formant Motions', banks: [[0, 16, '', 0, 0]] },
    drum: { group: 'DPI1', title: 'Drum Patterns', banks: [] },
  }),
};
