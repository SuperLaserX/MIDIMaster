// Korg R3 (2006): the controllers of its panel, live in both directions. The controller list is from the midi.guide project, checked against the owner's
// manual; neither gives the layout of the SysEx dumps, and no program of the unit was read. docs/devices/korg-r3.md
import { openTable, fx, sw } from './cc-unknown.js';
import { steps } from './cc-live.js';
import { analogTranslator } from './cc-analog-translate.js';

const signed = (v) => (v > 0 ? `+${v}` : String(v)), whole = (t) => { const m = /^\s*([+-]?\d+(?:\.\d+)?)/.exec(t); return m ? Number(m[1]) : null; };
/** -63 to +63: 64 is zero, 0 and 1 are both the lowest. */
const MID = { def: 64, format: (v) => signed(Math.max(1, v) - 64), parse: (t) => { const v = whole(t); return v === null ? null : v + 64; } };
const PAN = { def: 64, format: (v) => (v < 64 ? `L${64 - Math.max(1, v)}` : v > 64 ? `R${v - 64}` : 'center'), parse: (t) => { const m = /^\s*([LR])\s*(\d+)/i.exec(t); return m ? 64 + (m[1].toUpperCase() === 'L' ? -1 : 1) * Number(m[2]) : /^\s*c/i.test(t) ? 64 : null; } };
const SEMI = { def: 64, format: (v) => signed(Math.round((v * 48) / 127) - 24), parse: (t) => { const v = whole(t); return v === null ? null : Math.round(((v + 24) * 127) / 48); }, help: 'In semitones' };
const DB = { def: 64, format: (v) => `${signed(Math.round((v * 60) / 127) / 2 - 15)} dB`, parse: (t) => { const v = whole(t); return v === null ? null : Math.round(((v + 15) * 127) / 30); } };
const WET = { def: 0, format: (v) => (v === 0 ? 'dry' : v === 127 ? 'wet' : String(v)) };
const wave = steps([0, 'Saw'], [16, 'Pulse'], [32, 'Triangle'], [48, 'Sine'], [64, 'Formant'], [80, 'Noise'], [96, 'DWGS'], [112, 'Audio In']), LFOS = steps([0, 'Saw'], [26, 'Square'], [51, 'Triangle'], [77, 'S&H'], [102, 'Random']);
export const SOURCES = steps([0, 'EG1'], [12, 'EG2'], [21, 'EG3'], [32, 'LFO1'], [44, 'LFO2'], [53, 'Velocity'], [64, 'Pitch bend'], [76, 'Mod wheel'], [85, 'Key track'], [96, 'MIDI 1'], [107, 'MIDI 2'], [117, 'MIDI 3']);
export const TARGETS = steps([0, 'Pitch'], [9, 'OSC2 pitch'], [17, 'OSC1 control 1'], [26, 'OSC1 level'], [34, 'OSC2 level'], [43, 'Noise level'], [51, 'Filter 1 type'], [60, 'Cutoff 1'], [68, 'Resonance 1'], [77, 'Cutoff 2'], [85, 'Drive / wave shape'], [95, 'Amp level'], [102, 'Pan'], [111, 'LFO1 frequency'], [119, 'LFO2 frequency']);
const BALANCE = { def: 0, format: (v) => { const at = [[0, 0, 'LPF 24'], [31, 33, 'LPF 12'], [63, 65, 'HPF'], [95, 97, 'BPF'], [127, 127, 'Thru']]; const i = at.findIndex(([, b]) => v <= b); return v >= at[i][0] ? at[i][2] : `${at[i - 1][2]} > ${at[i][2]} ${v}`; }, help: 'Goes from one filter type to the next: LPF 24 dB, LPF 12 dB, HPF, BPF, Thru' };

const nr = (key, section, group, label, nrpn, more) => ({ key, section, group, label, nrpn, ...more }), sixteen = (f) => Array.from({ length: 16 }, (_, i) => f(i));
const eg = (n, name, ccs, def) => ['Attack', 'Decay', 'Sustain', 'Release'].map((t, i) => fx(`eg${n}.${t[0].toLowerCase()}`, 'env', name, t, ccs[i], { def: def[i], ...(ccs[i] === 65 ? { help: 'The list gives it the number of the portamento switch too (65). If the sound does not change, look at the page "CC# map" of the R3' } : {}) }));
export const TIMBRE = [
  fx('unison', 'osc', 'Voice', 'Unison', 3, { def: 0, ...steps([0, 'Off'], [32, '2 voices'], [64, '3 voices'], [96, '4 voices']) }), fx('porta', 'osc', 'Voice', 'Portamento', 5, { def: 0 }),
  fx('o1.wave', 'osc', 'Oscillator 1', 'Wave', 8, { def: 0, ...wave }), fx('o1.mod', 'osc', 'Oscillator 1', 'Modulation', 9, { def: 0, ...steps([0, 'Waveform'], [32, 'Cross'], [64, 'Unison'], [96, 'VPM']), help: 'Cross, Unison and VPM work with Saw, Pulse, Triangle and Sine' }),
  fx('o1.c1', 'osc', 'Oscillator 1', 'Control 1', 15, { def: 0, help: 'Shape or depth of the modulation. Formant: width. Noise: resonance. Audio In: gain' }), fx('o1.c2', 'osc', 'Oscillator 1', 'Control 2', 17, { def: 0, help: 'Depth of LFO1 on control 1. Unison: phase. VPM: harmonic. DWGS: which of the 64 waves. Formant: shift. Noise: filter mix. Audio In: balance' }),
  fx('o2.wave', 'osc', 'Oscillator 2', 'Wave', 18, { def: 0, ...steps([0, 'Saw'], [32, 'Square'], [64, 'Triangle'], [96, 'Sine']) }), fx('o2.mod', 'osc', 'Oscillator 2', 'Modulation', 19, { def: 0, ...steps([0, 'Off'], [32, 'Ring'], [64, 'Sync'], [96, 'Ring + sync']) }),
  fx('o2.semi', 'osc', 'Oscillator 2', 'Semitone', 20, SEMI), fx('o2.tune', 'osc', 'Oscillator 2', 'Tune', 21, MID),
  fx('m.1', 'osc', 'Mixer', 'Oscillator 1', 23, { def: 127, control: 'fader' }), fx('m.2', 'osc', 'Mixer', 'Oscillator 2', 24, { def: 0, control: 'fader' }), fx('m.noise', 'osc', 'Mixer', 'Noise', 25, { def: 0, control: 'fader' }),
  fx('f.route', 'filter', 'Filters', 'Routing', 26, { def: 0, ...steps([0, 'Single'], [32, 'Serial'], [64, 'Parallel'], [96, 'Individual']) }),
  fx('f1.cut', 'filter', 'Filter 1', 'Cutoff', 74, { def: 127 }), fx('f1.res', 'filter', 'Filter 1', 'Resonance', 71, { def: 0 }), fx('f1.type', 'filter', 'Filter 1', 'Type balance', 27, BALANCE), fx('f1.eg', 'filter', 'Filter 1', 'EG1 intensity', 79, MID), fx('f1.key', 'filter', 'Filter 1', 'Key track', 28, MID),
  fx('f2.type', 'filter', 'Filter 2', 'Type', 29, { def: 0, ...steps([0, 'LPF'], [32, 'HPF'], [64, 'BPF'], [96, 'Comb']) }), fx('f2.cut', 'filter', 'Filter 2', 'Cutoff', 30, { def: 127 }), fx('f2.res', 'filter', 'Filter 2', 'Resonance', 68, { def: 0 }), fx('f2.eg', 'filter', 'Filter 2', 'EG1 intensity', 69, MID), fx('f2.key', 'filter', 'Filter 2', 'Key track', 82, MID),
  fx('a.level', 'filter', 'Amplifier', 'Level', 7, { def: 127 }), fx('a.pan', 'filter', 'Amplifier', 'Pan', 10, PAN), fx('a.drive', 'filter', 'Amplifier', 'Drive / wave shape', 83, { def: 0 }),
  ...eg(1, 'EG1 (filter)', [65, 86, 87, 88], [0, 64, 127, 0]), ...eg(2, 'EG2 (amplifier)', [73, 75, 70, 72], [0, 64, 127, 0]),
  fx('l1.wave', 'env', 'LFO1', 'Wave', 89, { def: 51, ...LFOS }), fx('l1.rate', 'env', 'LFO1', 'Frequency', 90, { def: 64, help: 'With BPM Sync on the R3 it chooses a note length' }), fx('l2.wave', 'env', 'LFO2', 'Wave', 102, { def: 51, ...LFOS }), fx('l2.rate', 'env', 'LFO2', 'Frequency', 76, { def: 64, help: 'With BPM Sync on the R3 it chooses a note length' }),
  ...Array.from({ length: 6 }, (_, i) => i).flatMap((i) => [nr(`p${i + 1}.src`, 'patch', 'Virtual patches', `Patch ${i + 1} source`, [4, i], { def: null, ...SOURCES }), nr(`p${i + 1}.dst`, 'patch', 'Virtual patches', `Patch ${i + 1} destination`, [4, 8 + i], { def: null, ...TARGETS }), fx(`p${i + 1}.int`, 'patch', 'Virtual patches', `Patch ${i + 1} intensity`, 103 + i, MID)]),
  sw('seq.on', 'seq', 'Modulation sequence', 'On', 111, { def: 0 }), ...sixteen((i) => nr(`seq.${i + 1}`, 'seq', 'Modulation sequence', `Step ${i + 1}`, [4, 16 + i], { ...MID, generator: false })),
  fx('eq.low', 'fx', 'Equalizer', 'Low gain', 110, DB), fx('eq.high', 'fx', 'Equalizer', 'High gain', 109, DB),
  ...[1, 2].flatMap((n) => [fx(`ifx${n}.wet`, 'fx', `Insert effect ${n}`, 'Dry / wet', 114 + n, WET), fx(`ifx${n}.knob`, 'fx', `Insert effect ${n}`, 'Effect knob', 11 + n, { def: null, help: 'The setting that the R3 gives to "FxKnob" in this effect' })]),
];
const KNOB = { def: null, generator: false };
export const PROGRAM = [
  nr('mode', 'main', 'Voice', 'Voice mode', [5, 0], { def: 0, ...steps([0, 'Single'], [32, 'Layer'], [64, 'Split'], [96, 'Multi']) }),
  { ...nr('arp.on', 'main', 'Arpeggiator', 'On', [0, 2], { def: 0 }), onoff: true, options: [[0, 'Off'], [127, 'On']], control: 'switch' }, { ...nr('arp.latch', 'main', 'Arpeggiator', 'Latch', [0, 4], { def: 0 }), onoff: true, options: [[0, 'Off'], [127, 'On']], control: 'switch' },
  nr('arp.type', 'main', 'Arpeggiator', 'Type', [0, 7], { def: 0, ...steps([0, 'Up'], [22, 'Down'], [43, 'Alternate 1'], [64, 'Alternate 2'], [86, 'Random'], [107, 'Trigger']) }), nr('arp.gate', 'main', 'Arpeggiator', 'Gate', [0, 10], { ...KNOB, help: 'The number is not the percentage that the R3 shows' }), nr('arp.on.timbre', 'main', 'Arpeggiator', 'Plays', [0, 11], { def: null, ...steps([1, 'Timbre 1'], [2, 'Timbre 2'], [3, 'both timbres']) }),
  fx('mfx.wet', 'main', 'Master effect', 'Dry / wet', 94, WET), fx('mfx.knob', 'main', 'Master effect', 'Effect knob', 114, { ...KNOB, help: 'The setting that the R3 gives to "FxKnob" in this effect' }),
  { ...nr('voc.on', 'vocoder', 'Vocoder', 'Vocoder', [5, 4], { def: 0 }), onoff: true, options: [[0, 'Off'], [127, 'On']], control: 'switch' }, nr('voc.src', 'vocoder', 'Vocoder', 'Cutoff modulation source', [4, 0], { def: null, ...SOURCES, help: 'Without the vocoder this message sets the source of virtual patch 1' }),
  ...sixteen((i) => nr(`voc.l${i + 1}`, 'vocoder', 'Band levels', `Band ${i + 1}`, [4, 64 + i], { def: 127, control: 'fader' })), ...sixteen((i) => nr(`voc.p${i + 1}`, 'vocoder', 'Band pan', `Band ${i + 1}`, [4, 80 + i], PAN)),
];
const map = {
  osc: [{ wave: { key: 'o1.wave', list: [[0, 'saw'], [16, 'pulse'], [32, 'triangle'], [48, 'sine'], [64, 'digital'], [80, 'noise'], [96, 'digital']] }, level: 'm.1' }, { wave: { key: 'o2.wave', list: [[0, 'saw'], [32, 'square'], [64, 'triangle'], [96, 'sine']] }, level: 'm.2' }], noise: 'm.noise', signed: true, slope: 24, mode: 'poly', glide: { time: 'porta' },
  filter: { cutoff: 'f1.cut', resonance: 'f1.res', amount: 'f1.eg', env: ['eg1.a', 'eg1.d', 'eg1.s', 'eg1.r'], type: { key: 'f1.type', list: [[0, 'lpf'], [63, 'hpf'], [95, 'bpf']] } }, amp: { env: ['eg2.a', 'eg2.d', 'eg2.s', 'eg2.r'], level: 'a.level' },
  lfo: [1, 2].map((n) => ({ rate: `l${n}.rate`, wave: { key: `l${n}.wave`, list: [[0, 'saw'], [26, 'square'], [51, 'triangle'], [77, 'sample-hold'], [102, 'random']] } })),
};
const timbre = openTable(TIMBRE), program = openTable(PROGRAM), patches = { group: 'Virtual patches', wide: true, rows: Array.from({ length: 6 }, (_, i) => ({ label: `Patch ${i + 1}`, keys: ['src', 'dst', 'int'].map((k) => `p${i + 1}.${k}`) })) };
/** The 128 programs of a new R3, A-1 to P-8 (owner's manual, pages 83 and 84). */
export const FACTORY = 'Hypnotic,SweepPad,Talk Seq,Komputer,SyncCity,VelSquBs,AlphaMod,Wide Saw,LinerzBs,RingBass,Urban Bs,DigiBass,Smack Bs,BiteBass,HooverBs,Juicy Bs,HardTune,DeepHsLd,Wired Ld,ScreamLd,PhunkyLd,Speakin\',FusionLd,FlyingLd,SpinCode,UnisonHP,5thSplit,Trancer,AmbiDriv,CmbChoir,El Pizzo,HPF Fall,Strings,Warm Pad,AirGlass,5thGlide,PhaseStr,StrngPad,Xtal Pad,BPFSweep,P5 Clav,Wurly EP,VPM EP,ArpOrgan,DirectEP,Jazz Gtr,Wah Clav,NuResoEP,XtalBell,MotionBl,DeciBell,DigiHarp,CrossMod,NoizBell,PolyShot,TubularB,ModSweep,ResoGate,Tronika,FleaComb,Arp Pad,Wave Seq,Glacial,Octagon,ChordHit,5th Stut,SeqVoice,Cyborg,Nz Sweep,P6 Chord,Dust Vox,Syn Drum,MovieSFX,NoiseSeq,Windstrm,FilterFX,Red Zone,Spectra,HypDrive,DSP Cryz,Phospho,ArpPulse,KaossArp,UTurnSeq,RezoBeat,TechSync,BPF Plus,Psy Zoop,Krash Bs,MG Bass,Morph 33,Pulse Bs,UnisonBs,MS20Bass,Oddsy Bs,VPM Bass,Dukey Ld,Pr5 Sync,700sLead,3OSCLead,MG SquLd,A26 Lead,GliderLd,MG 5thLd,OB Jumpr,SolinStr,OB Brass,Jpt8 Dcy,Pr5 Comp,Poly6Pad,PMG Vibe,DW Brass,Beat Vox,Aliens,Futurist,SpecialA,VoicPerc,FormantM,Arigato,MyNameR3,EnsVocod,PulseVoc,Airy Voc,CombCode,5thVocod,SpectMod,Grain FX,Audio In'.split(',');
export const slotName = (i) => `${'ABCDEFGHIJKLMNOP'[i >> 3]}-${(i & 7) + 1}`;
const choose = (blank) => ({ label: 'Select a program...', title: 'Selects a stored program. All settings are "?" then', run: async (api) => {
  const f = await api.form('Select a program', [{ key: 'n', label: 'Program', type: 'select', value: '0', options: FACTORY.map((t, i) => ({ value: String(i), label: `${slotName(i)} ${t}` })) }], 'Select', 'The names are those of a new R3. Changes that you have not stored on the unit are lost.');
  if (f) { api.send([0xc0 | (program.channel(api.ctx) & 15), Math.max(0, Math.min(127, Number(f.n) || 0))]); api.setData(blank()); }
} });

export default {
  coverage: 'The front panel of the R3 over MIDI, live in both directions: a timbre, the arpeggiator, the master effect, the vocoder bands. Built from the controller list of the midi.guide project and the owner\'s manual, not checked with the unit\'s own program or on hardware. A setting is unknown ("?") until it is set or moved. Effect types and the settings without a controller are set on the unit.',
  fromDocs: true, deviceId: false, identity: false, recognise: () => false, isOwn: () => false, requests: [],
  credits: { text: 'The controller list comes from the midi.guide project. Thanks to its authors.', link: 'The list', href: 'https://github.com/pencilresearch/midi' },
  unitSetup: [
    { name: 'MIDI Ch', value: 'the channel on this page', where: 'page 42. MIDI', need: 'everything.', required: true }, { name: 'Ctrl Chg', value: 'Enable', where: 'page 43. MIDIFilt, knob 2', need: 'every setting.', required: true },
    { name: 'CC# map', value: 'as on a new unit', where: 'page 44. MIDI CC#', need: 'most settings.', required: true, more: 'The R3 lets you give other controllers to its knobs. This editor uses those of a new unit.' }, { name: 'SystemEx', value: 'Enable', where: 'page 43. MIDIFilt, knob 4', need: 'saving its dumps.' },
  ],
  panelDump: { text: 'Hold SHIFT and press PROGRAM SELECT 6. Choose "AllData" with the PAGE dial and press 6 again: about 5 and a half minutes', quiet: 8000, expect: 1 },
  simulate: () => { const s = { timbre: timbre.simulate(), program: program.simulate() }; return { state: { timbre: s.timbre.state, program: s.program.state }, handle: (m) => { s.timbre.handle(m); return s.program.handle(m); } }; },
  objects: [
    timbre.page({ key: 'timbre', page: 'Timbre', icon: '◆', label: 'Timbre', unit: 'R3', note: 'Shows one timbre, that of the channel above. Timbre 2 has a channel of its own only in the voice modes Layer and Multi (T2MIDIch).',
      sections: [['osc', 'Oscillators'], ['filter', 'Filters and amplifier'], ['env', 'Envelopes and LFOs'], ['patch', 'Virtual patches'], ['seq', 'Modulation sequence'], ['fx', 'Effects']].map(([key, label]) => ({ key, label })),
      layout: timbre.live.groups.map((group) => (group === patches.group ? patches : group === 'Modulation sequence' ? { group, wide: true } : { group })),
      groupInfo: { 'Modulation sequence': { note: 'Each step moves the setting that the R3 names under "Dest" (page 27). For a pitch 63 is 24 semitones.' } }, actions: [choose(timbre.init)], ...analogTranslator({ id: 'korg-r3', label: 'R3', table: timbre, map }) }),
    program.page({ key: 'program', page: 'Program', icon: '▤', label: 'Program', unit: 'R3', generator: false, mainlib: false, sections: [{ key: 'main', label: 'Program' }, { key: 'vocoder', label: 'Vocoder' }], layout: program.live.groups.map((group) => (/^Band/.test(group) ? { group, wide: true } : { group })), actions: [choose(program.init)] }),
  ],
  midiNotes: ['The knobs of the R3 send the same controllers that it takes.', 'This editor sends controllers only: nothing that stores. Press WRITE on the R3 to keep a sound.'],
  _test: { timbre, program },
};
