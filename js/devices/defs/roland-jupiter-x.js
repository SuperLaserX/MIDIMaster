// Roland Jupiter-X and Jupiter-Xm: one memory map (the X has a few more controls). The editor is zencore-synth.js; here is
// what these models have: IDs, tone banks, the JUPITER-X model tone. Sources and what is assumed: docs/devices/roland-jupiter-x.md.
// Not checked on a unit.

import { zencoreSynth } from './zencore-synth.js';
import { JUNO_X, JUPITER_X } from './zencore-scene-data.js';

const range = (n, f) => Array.from({ length: n }, (_, i) => f(i + 1));
const STAGES = ['ATTACK', 'DECAY', 'SUSTAIN', 'RELEASE'];
const eg = (doc, screen, section, card) => STAGES.map((x) => [`${doc} ${x}`, `${screen} ${x}`, section, card]);

/** [name in the MIDI Implementation, name on the screen, section, card, more] of the JUPITER-X tone. */
const ROWS = [
  ...range(4, (n) => [
    [`OSC${n} WAVEFORM`, 'WAVE', { relayout: true }], [`OSC${n} COARSE TUNE`, 'COARSE'], [`OSC${n} FINE TUNE`, 'FINE TUNE'], [`OSC${n} LEVEL`, 'LEVEL'], [`OSC${n} PW PWM`, 'PW'], [`OSC${n} PW MODE`, 'PW MOD'], [`OSC${n} DELAY TIME SYNC`, 'DLY SYNC', { relayout: true }],
    [`OSC${n} DELAY TIME`, 'DLY TIME'], [`OSC${n} DELAY TIME (Note)`, 'DLY NOTE'], [`OSC${n} PAN`, 'PAN', { default: 64 }], [`OSC${n} ALTERNATE PAN DEPTH`, 'ALT PAN', { default: 64 }],
  ].map(([name, label, more]) => [name, `OSC${n} ${label}`, 'osc', `OSC${n}`, more])).flat(),
  ...[['12', '1-2'], ['34', '3-4']].flatMap(([k, t]) => [[`OSC${k} MOD MODE`, `OSC${t} MODE`, 'osc', 'Oscillator modulation', { relayout: true }], [`OSC${k} XMOD DEPTH`, `OSC${t} XMOD`, 'osc', 'Oscillator modulation', { input: 'number' }]]),
  ['OSC1/2 VELOCITY SENS', 'OSC1&2 VSENS', 'osc', 'Oscillator modulation'], ['OSC3/4 VELOCITY SENS', 'OSC3&4 VSENS', 'osc', 'Oscillator modulation'],
  ['PITCH ENV1/2 LINK SWITCH', 'PENV1&2 LINK SW', 'pitch', 'Pitch envelope 1'],
  ...range(2, (n) => { const card = `Pitch envelope ${n}`; return [...eg(`PITCH ENV${n}`, `PENV${n}`, 'pitch', card), [`PITCH ENV${n} DEPTH`, `PENV${n} DEPTH`, 'pitch', card], [`PITCH ENV${n} VELOCITY SENS`, `PENV${n} VEL SENS`, 'pitch', card], [`PITCH ENV${n} DESTINATION SELECT`, `PENV${n} DEST SEL`, 'pitch', card], [`PITCH ENV${n} KEY FOLLOW`, `PENV${n} KEY FLW`, 'pitch', card]]; }).flat(),
  ['FILTER CUTOFF FREQ', 'FILTER FREQ', 'filter', 'Filter'], ['FILTER RESONANCE', 'FILTER RESO', 'filter', 'Filter'], ['FILTER HPF', 'HPF CUTOFF', 'filter', 'Filter'], ['FILTER SLOPE', 'FILTER SLOPE', 'filter', 'Filter'], ['FILTER TYPE', 'FILTER TYPE', 'filter', 'Filter'],
  ['FILTER KEY FOLLOW', 'FILTER KEY FLW', 'filter', 'Filter'], ['FILTER VELOCITY SENS', 'FILTER VSENS', 'filter', 'Filter'], ['FILTER ENV1/2 LINK SWITCH', 'FENV1&2 LINK SW', 'filter', 'Filter envelope 1'],
  ...range(2, (n) => { const card = `Filter envelope ${n}`; return [...eg(`FILTER ENV${n}`, `FENV${n}`, 'filter', card), [`FILTER ENV${n} DEPTH`, `FENV${n} DEPTH`, 'filter', card], [`FILTER ENV${n} VELOCITY SENS`, `FENV${n} VEL SENS`, 'filter', card], [`FILTER ENV${n} KEY FOLLOW`, `FENV${n} KEY FLW`, 'filter', card]]; }).flat(),
  ['AMP LEVEL', 'AMP LEVEL', 'filter', 'Amp envelope'], ...eg('AMP ENV', 'AENV', 'filter', 'Amp envelope'), ['AMP ENV VELOCITY SENS', 'AENV VEL SENS', 'filter', 'Amp envelope'], ['AMP ENV KEY FOLLOW', 'AENV KEY FLW', 'filter', 'Amp envelope'],
  ...range(2, (n) => [
    ['WAVE FORM', 'WAVE'], ['SYNC SWITCH', 'SYNC SW', { relayout: true }], ['RATE', 'RATE'], ['RATE (Note)', 'RATE NOTE'], ['DELAY TIME', 'DLY TIME'], ['KEY TRIGGER', 'KEY TRG'], ['PITCH DESTINATION SELECT', 'DEST SEL', { options: ['ALL', 'OSC1', 'OSC2', 'OSC3', 'OSC4', 'OSC12', 'OSC34'].map((t, i) => [i, t]) }],
    ['PITCH DEPTH', 'PCH DEPTH'], ['FILTER DEPTH', 'FLT DEPTH'], ['AMP DEPTH', 'AMP DEPTH'], ['PAN DEPTH', 'PAN DEPTH'],
  ].map(([name, label, more]) => [`LFO${n} ${name}`, `LFO${n} ${label}`, 'lfo', `LFO${n}`, more])).flat(),
  ['KEY MODE', 'KEY MODE', 'common', 'Character'], ['UNISON DETUNE', 'UNISON DETUNE', 'common', 'Character'], ['PITCH DRIFT', 'PITCH DRIFT', 'common', 'Character'], ['CONDITION', 'CONDITION', 'common', 'Character'],
  ['BENDER PITCH DEPTH UP', 'BEND RANGE UP', 'common', 'Bend and modulation'], ['BENDER PITCH DEPTH DOWN', 'BEND RANGE DOWN', 'common', 'Bend and modulation'], ['BENDER FILTER DEPTH', 'BEND FREQ SENS', 'common', 'Bend and modulation'],
  ['MODULATION LFO DEPTH', 'MOD LFO SENS', 'common', 'Bend and modulation'], ['MODULATION LFO RATE SENS', 'MOD LFO RATE', 'common', 'Bend and modulation'],
  ['PORTAMENTO MODE', 'PORTA MODE', 'common', 'Portamento'], ['PORTAMENTO TIME', 'PORTA TIME', 'common', 'Portamento'], ['PORTAMENTO CURVE TYPE', 'PORTA CURVE', 'common', 'Portamento'],
  ['AFTER TOUCH SENS LFO', 'AFT MOD SENS', 'common', 'Aftertouch'], ['AFTER TOUCH SENS FREQ', 'AFT FREQ SENS', 'common', 'Aftertouch'], ['AFTER TOUCH SENS LEVEL', 'AFT LEVEL SENS', 'common', 'Aftertouch'], ['AFTER TOUCH SENS PITCH', 'AFT PITCH SENS', 'common', 'Aftertouch'],
];
function jupiterXRows(off, blocks) {
  const params = blocks.rowParams('MDLJPX', off, { section: 'osc', group: 'Tone' });
  const names = blocks.rowNames('MDLJPX');
  const at = (n) => params[names.indexOf(n)].offset;
  const dynamic = {};
  /** Shown only while the other setting has (or has not) the value. */
  const only = (name, other, test) => { const o = at(other); dynamic[name] = (d) => ({ hidden: !test(d[o]) }); };
  for (let n = 1; n <= 4; n++) {
    const wave = at(`OSC${n} WAVEFORM`);
    dynamic[`OSC${n} PW PWM`] = (d) => ({ help: ['Shape of the wave', 'Pulse width', 'Shape of the wave', 'Shape of the wave', 'Shape of the wave', 'Detune', 'No effect on NOISE'][d[wave]] });
    only(`OSC${n} DELAY TIME`, `OSC${n} DELAY TIME SYNC`, (v) => v === 0); only(`OSC${n} DELAY TIME (Note)`, `OSC${n} DELAY TIME SYNC`, (v) => v !== 0);
  }
  for (const k of ['12', '34']) only(`OSC${k} XMOD DEPTH`, `OSC${k} MOD MODE`, (v) => v === 3);
  for (const n of [1, 2]) { only(`LFO${n} RATE`, `LFO${n} SYNC SWITCH`, (v) => v === 0); only(`LFO${n} RATE (Note)`, `LFO${n} SYNC SWITCH`, (v) => v !== 0); }
  return ROWS.map(([name, label, section, group, more]) => ({ ...params[names.indexOf(name)], label, section, group, ...more, ...(dynamic[name] ? { dynamic: dynamic[name] } : {}) }));
}
const adsr = (p) => ({ envelope: { keys: Object.fromEntries(STAGES.map((x) => [x.toLowerCase(), `${p}_${x.toLowerCase()}`])) } });

// the blocks both families share, then this one's own; the document's own slips: note numbers without a note, two misprints
const NAMES = { 'Recieve Switch': 'Receive Switch' };
const TEXTS = { 'Keyboard Input Range Lower': 'KEY', 'Keyboard Input Range Upper': 'KEY', 'Grid Note': '4th|8th|8th_3|16th|16th_3|32nd' };
const structs = Object.fromEntries(Object.entries({ ...JUNO_X, ...JUPITER_X }).map(([k, [size, rows]]) => [k, [size, rows.map((r) => (r[3] in NAMES || r[3] in TEXTS ? r.with(3, NAMES[r[3]] ?? r[3]).with(4, TEXTS[r[3]] ?? r[4]) : r))]]));

const identity = [0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x65, 0x03, 0x00, 0x00, 0x01, 0x01, 0x00, 0x05, 0xf7]; // the X's as printed, software revision included
export const { def, _test } = zencoreSynth({
  id: 'roland-jupiter-x', name: 'JUPITER-X', model: [0, 0, 0, 0x65], structs, identity,
  // both answer with the same family and number; the first byte of the revision is printed as 01 for the X and 00 for the Xm
  describeIdentity: (raw) => (raw?.length === 15 && identity.slice(3, 10).every((b, i) => raw[i + 3] === b) ? `Roland JUPITER-X${raw[10] === 0 ? 'm' : ''}, revision ${Array.from(raw.slice(10, 14), (b) => b.toString(16).padStart(2, '0')).join(' ')}` : null),
  ports: { input: /jupiter-?xm?(?![a-z\d])/i, output: /jupiter-?xm?(?![a-z\d])/i }, // the model names; the USB port's real name is not documented
  zencore: { synthPartial: 30, portamentoCurve: [1, 3] },
  sceneAreas: [0x40, 0x60],
  groups: [ // MIDI Implementation, tone banks
    { name: 'User Tone', msb: 71, lsb: 3, count: 512, kind: 'user' }, { name: 'JUPITER-X', msb: 97, lsb: 81, count: 158, kind: 'model' },
    { name: 'JUPITER-8', msb: 97, lsb: 64, count: 116, kind: 'syn0' }, { name: 'JX-8P', msb: 97, lsb: 68, count: 117, kind: 'syn0' }, { name: 'JUNO-106', msb: 97, lsb: 66, count: 122, kind: 'syn0' }, { name: 'SH-101', msb: 97, lsb: 70, count: 102, kind: 'syn0' },
    { name: 'XV-5080', msb: 87, lsb: 78, count: 896, kind: 'zcore' }, { name: 'RD-PIANO', msb: 71, lsb: 69, count: 5, kind: 'rd' }, { name: 'VOCODER', msb: 71, lsb: 70, count: 2, kind: 'voc' },
    { name: 'PR-A', msb: 87, lsb: 92, count: 239, kind: 'zcore' }, { name: 'PR-B', msb: 87, lsb: 64, count: 459, kind: 'zcore' }, { name: 'PR-C', msb: 87, lsb: 68, count: 128, kind: 'zcore' }, { name: 'PR-D', msb: 87, lsb: 69, count: 1109, kind: 'zcore' }, { name: 'PR-X', msb: 71, lsb: 67, count: 35, kind: 'zcore' },
    { name: 'COMMON', msb: 87, lsb: 85, count: 837, kind: 'zcore' }, { name: 'PR-A DRUM', msb: 86, lsb: 64, count: 17, kind: 'kit' }, { name: 'CMN DRUM', msb: 86, lsb: 65, count: 74, kind: 'kit' },
  ],
  demoParts: [['JUPITER-X', 0], ['JUPITER-8', 0], ['JX-8P', 0], ['COMMON', 0], ['CMN DRUM', 0]],
  syn0: { key: 'analogtone', page: 'Analog models', label: 'Analog model tone', icon: '◆', models: [1, 2, 4, 3] },
  modelTone: {
    key: 'jupiterx', page: 'JUPITER-X', label: 'JUPITER-X tone', icon: '◆', struct: 'MDLJPX', bb: 0x50, mfxAt: 3, comAt: 5, rows: jupiterXRows,
    sections: [{ key: 'osc', label: 'Oscillators' }, { key: 'lfo', label: 'LFO' }, { key: 'pitch', label: 'Pitch envelopes' }, { key: 'filter', label: 'Filter and amp' }, { key: 'common', label: 'Playing' }],
    layout: ['OSC1', 'OSC2', 'OSC3', 'OSC4', 'Oscillator modulation', 'LFO1', 'LFO2', 'Pitch envelope 1', 'Pitch envelope 2', 'Filter', 'Filter envelope 1', 'Filter envelope 2', 'Amp envelope', 'Character', 'Bend and modulation', 'Portamento', 'Aftertouch', 'Tone', 'MFX', 'MFX control'].map((group) => (group === 'MFX' ? { group, wide: true } : { group })),
    groupInfo: { 'Pitch envelope 1': adsr('pitch_env1'), 'Pitch envelope 2': adsr('pitch_env2'), 'Filter envelope 1': adsr('filter_env1'), 'Filter envelope 2': adsr('filter_env2'), 'Amp envelope': adsr('amp_env') },
    init: (L, d) => { // one sawtooth, open filter; the rest as most of the unit's presets have it
      const set = (k, v) => { const p = L.p(k); const n = v + (p.bias || 0); if (p.nibbles) for (let i = 0; i < p.nibbles; i++) d[p.offset + i] = (n >> (4 * (p.nibbles - 1 - i))) & 15; else d[p.offset] = n; };
      for (const [k, v] of Object.entries({
        osc1_level: 255, filter_cutoff_freq: 1023, filter_slope: 2, amp_level: 100, amp_env_sustain: 1023, pitch_env1_sustain: 1023, pitch_env2_sustain: 1023, filter_env1_sustain: 1023, filter_env2_sustain: 1023,
        lfo1_rate: 712, lfo2_rate: 712, lfo1_rate_note: 9, lfo2_rate_note: 9, bender_pitch_depth_up: 2, bender_pitch_depth_down: 2, modulation_lfo_depth: 20,
      })) set(k, v);
    },
  },
  unitSetup: [
    { name: 'Rx Exclusive', value: 'ON', where: 'SYSTEM: MIDI Rx', need: 'everything this editor reads and sends.', required: true },
    { name: 'Device ID', value: '17', where: 'SYSTEM: MIDI', need: 'an answer. The Connect page counts from 0: 17 is 16 there.', required: true },
    { name: 'Tx Edit', value: 'ON', where: 'SYSTEM: MIDI Tx', need: 'following what you change on the unit.' },
  ],
  coverage: 'Edits the scene of a Jupiter-X or Jupiter-Xm with its five parts, zones, effects and arpeggios, the tones of parts 1-4 (ZEN-Core, JUPITER-X, JUPITER-8, JX-8P, JUNO-106, SH-101, RD-PIANO) and the system settings, and keeps user scenes. Built from Roland\'s published documents and the readable files of update 3.03: the units\' own program is encrypted. Not checked on hardware. Drum kits, vocoder tones and what is inside user tones cannot be reached over MIDI.',
});
// what only the bigger model has (marked "not used with JUPITER-Xm" in the MIDI Implementation)
for (const p of def.objects.find((o) => o.key === 'system').params) if (/^(Wheel[12]|11-15|Aft Sens$)/.test(p.label) || p.group.startsWith('Color set')) p.help = 'JUPITER-X only';
export default def;
