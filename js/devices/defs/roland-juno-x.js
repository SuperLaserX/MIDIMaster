// Roland Juno-X. The editor is zencore-synth.js; here is what this model has: IDs, tone banks, the JUNO-X model tone.
// Sources and what is assumed: docs/devices/roland-juno-x.md. Not checked on a unit.

import { zencoreSynth } from './zencore-synth.js';
import { JUNO_X } from './zencore-scene-data.js';

/** [name in the MIDI Implementation, name on the screen, section, card, more] of the JUNO-X tone. */
const ROWS = [
  ['LFO WAVE FORM', 'LFO WAVEFORM', 'osc', 'LFO', { options: [[0, 'SIN'], [1, 'SAW-DW'], [2, 'SQR'], [3, 'S&H']] }], ['LFO SYNC SWITCH', 'LFO SYNC', 'osc', 'LFO', { relayout: true }], ['LFO RATE', 'LFO RATE', 'osc', 'LFO'], ['LFO RATE (Note)', 'LFO NOTE', 'osc', 'LFO'],
  ['LFO DELAY TIME', 'LFO DELAY TIME', 'osc', 'LFO'], ['LFO PITCH DEPTH', 'OSC LFO MOD', 'osc', 'LFO'], ['LFO FILTER DEPTH', 'FILTER MOD', 'osc', 'LFO'], ['LFO AMP DEPTH', 'AMP MOD', 'osc', 'LFO'],
  ['SUPER SAW SWITCH', 'SUPER SAW', 'osc', 'Oscillator', { relayout: true }], ['PW MODE', 'PW MODE', 'osc', 'Oscillator'], ['PW PWM (SSAW DETUNE)', 'PULSE WIDTH MOD', 'osc', 'Oscillator'], ['SUB OSC PHASE SHIFT', 'SUB OSC PSHIFT', 'osc', 'Oscillator', { help: 'OFF: as on the JUNO-106, ON: as on the JUNO-60' }],
  ['PITCH', 'OSC PITCH', 'osc', 'Oscillator'], ['OSC DETUNE', 'OSC DETUNE', 'osc', 'Oscillator'], ['OSC PAN SPLIT', 'OSC PAN SPLIT', 'osc', 'Oscillator'],
  ['PW LEVEL (SSAW LEVEL)', 'PW LEVEL', 'osc', 'Mixer'], ['SAW LEVEL', 'SAW LEVEL', 'osc', 'Mixer'], ['SUB OSC LEVEL', 'SUB LEVEL', 'osc', 'Mixer'], ['NOISE LEVEL', 'NOISE LEVEL', 'osc', 'Mixer'],
  ...['ATTACK', 'DECAY', 'SUSTAIN', 'RELEASE'].map((x) => [`PITCH ENV ${x}`, `PENV ${x}`, 'osc', 'Pitch envelope']), ['PITCH ENV DEPTH', 'PENV DEPTH', 'osc', 'Pitch envelope'], ['PITCH ENV VELOCITY SENS', 'PENV VSENS', 'osc', 'Pitch envelope'],
  ['HPF', 'HPF-STEP', 'filter', 'Filter'], ['FILTER TYPE', 'VINTAGE FLT TYPE', 'filter', 'Filter'], ['FILTER CUTOFF FREQ', 'CUTOFF', 'filter', 'Filter'], ['FILTER RESONANCE', 'RESONANCE', 'filter', 'Filter'], ['FILTER ENV DEPTH', 'FLT ENV DEPTH', 'filter', 'Filter'],
  ['FILTER KEY FOLLOW', 'FLT KEY FOLLOW', 'filter', 'Filter'], ['FILTER VELOCITY SENS', 'FLT VSENS', 'filter', 'Filter'], ['AMP LEVEL', 'AMP LEVEL', 'filter', 'Amp'], ['AMP CONTROL SELECT', 'AMP ENV SEL', 'filter', 'Amp', { options: [[0, 'ENV F&A'], [1, 'G-AMP']] }], ['AMP VELOCITY SENS', 'AMP VSENS', 'filter', 'Amp'],
  ...['ATTACK', 'DECAY', 'SUSTAIN', 'RELEASE'].map((x) => [`ENV ${x}`, `ENV ${x}`, 'filter', 'Envelope']),
  ['KEY MODE', 'KEY MODE', 'common', 'Character'], ['PITCH DRIFT', 'PITCH DRIFT', 'common', 'Character'], ['CONDITION', 'CONDITION', 'common', 'Character'], ['PARAMETER EXPANSION SWITCH', 'PARAM EXPANSION', 'common', 'Character'],
  ['BENDER PITCH DEPTH', 'BEND PITCH', 'common', 'Bend and modulation'], ['BENDER FILTER DEPTH', 'BEND FILTER', 'common', 'Bend and modulation'], ['MODULATION LFO DEPTH', 'MODULATION LFO', 'common', 'Bend and modulation'],
  ['PORTAMENTO MODE', 'PORTA MODE', 'common', 'Portamento'], ['PORTAMENTO TIME', 'PORTA TIME', 'common', 'Portamento'], ['PORTAMENTO CURVE TYPE', 'PORTA CRV', 'common', 'Portamento'],
  ['AFTER TOUCH SENS LFO', 'AFT LFO', 'common', 'Aftertouch'], ['AFTER TOUCH SENS FREQ', 'AFT FREQ', 'common', 'Aftertouch'], ['AFTER TOUCH SENS LEVEL', 'AFT LEVEL', 'common', 'Aftertouch'],
];
function junoXRows(off, blocks) {
  const params = blocks.rowParams('MDLJUNOX', off, { section: 'osc', group: 'Tone' });
  const names = blocks.rowNames('MDLJUNOX');
  const [sync, saw] = ['LFO SYNC SWITCH', 'SUPER SAW SWITCH'].map((n) => params[names.indexOf(n)].offset);
  const dynamic = {
    'LFO RATE': (d) => ({ hidden: d[sync] === 1 }), 'LFO RATE (Note)': (d) => ({ hidden: d[sync] !== 1 }), 'PW MODE': (d) => ({ hidden: d[saw] === 1 }),
    'PW PWM (SSAW DETUNE)': (d) => (d[saw] === 1 ? { label: 'SSAW DETUNE' } : {}), 'PW LEVEL (SSAW LEVEL)': (d) => (d[saw] === 1 ? { label: 'SSAW LEVEL' } : {}),
  };
  return ROWS.map(([name, label, section, group, more]) => ({ ...params[names.indexOf(name)], label, section, group, ...more, ...(dynamic[name] ? { dynamic: dynamic[name] } : {}) }));
}
const adsr = (p) => ({ envelope: { keys: { attack: `${p}_attack`, decay: `${p}_decay`, sustain: `${p}_sustain`, release: `${p}_release` } } });

export const { def, _test } = zencoreSynth({
  id: 'roland-juno-x', name: 'JUNO-X', model: [0, 0, 0, 0, 0x12],
  identity: [0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x12, 0x04, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01, 0xf7], // as printed, software revision included
  structs: JUNO_X,
  zencore: { synthPartial: 29, portamentoCurve: [0, 2] },
  sceneAreas: [0x40],
  groups: [ // MIDI Implementation, tone banks
    { name: 'User Tone', msb: 71, lsb: 3, count: 256, kind: 'user' }, { name: 'JUNO-X', msb: 97, lsb: 76, count: 145, kind: 'model' }, { name: 'JUNO-106', msb: 97, lsb: 66, count: 122, kind: 'syn0' }, { name: 'JUNO-60', msb: 97, lsb: 74, count: 137, kind: 'syn0' },
    { name: 'XV-5080', msb: 87, lsb: 78, count: 896, kind: 'zcore' }, { name: 'RD-PIANO', msb: 71, lsb: 69, count: 5, kind: 'rd' }, { name: 'VOCODER', msb: 71, lsb: 70, count: 2, kind: 'voc' },
    { name: 'PR-A', msb: 87, lsb: 92, count: 239, kind: 'zcore' }, { name: 'PR-B', msb: 87, lsb: 64, count: 459, kind: 'zcore' }, { name: 'PR-C', msb: 87, lsb: 68, count: 128, kind: 'zcore' }, { name: 'PR-D', msb: 87, lsb: 69, count: 1109, kind: 'zcore' }, { name: 'PR-X', msb: 71, lsb: 67, count: 35, kind: 'zcore' },
    { name: 'COMMON', msb: 87, lsb: 85, count: 837, kind: 'zcore' }, { name: 'PR-A DRUM', msb: 86, lsb: 64, count: 17, kind: 'kit' }, { name: 'CMN DRUM', msb: 86, lsb: 65, count: 74, kind: 'kit' },
  ],
  demoParts: [['JUNO-X', 0], ['JUNO-106', 0], ['JUNO-60', 0], ['COMMON', 0], ['CMN DRUM', 0]],
  syn0: { key: 'junotone', page: 'JUNO-106 / 60', label: 'JUNO-106 / JUNO-60', icon: '◆', models: [3, 5] },
  modelTone: {
    key: 'junox', page: 'JUNO-X', label: 'JUNO-X tone', icon: '◆', struct: 'MDLJUNOX', bb: 0x40, mfxAt: 2, comAt: 4, rows: junoXRows,
    sections: [{ key: 'osc', label: 'LFO and oscillator' }, { key: 'filter', label: 'Filter and amp' }, { key: 'common', label: 'Playing' }],
    layout: ['LFO', 'Oscillator', 'Mixer', 'Pitch envelope', 'Filter', 'Amp', 'Envelope', 'Character', 'Bend and modulation', 'Portamento', 'Aftertouch', 'Tone', 'MFX', 'MFX control'].map((group) => (group === 'MFX' ? { group, wide: true } : { group })),
    groupInfo: { Envelope: adsr('env'), 'Pitch envelope': adsr('pitch_env') },
    init: (L, d) => {
      const set = (k, v) => { const p = L.p(k); const n = v + (p.bias || 0); if (p.nibbles) for (let i = 0; i < p.nibbles; i++) d[p.offset + i] = (n >> (4 * (p.nibbles - 1 - i))) & 15; else d[p.offset] = n; };
      for (const [k, v] of Object.entries({ pw_mode: 1, saw_level: 255, amp_level: 100, filter_cutoff_freq: 1023, env_sustain: 1023, bender_pitch_depth: 200, modulation_lfo_depth: 20 })) set(k, v);
    },
  },
  unitSetup: [
    { name: 'Rx Exclusive', value: 'ON', where: 'SYSTEM: MIDI Rx', need: 'everything this editor reads and sends.', required: true },
    { name: 'Device ID', value: '17', where: 'SYSTEM: MIDI', need: 'an answer. The Connect page counts from 0: 17 is 16 there.', required: true },
    { name: 'Tx Edit', value: 'ON', where: 'SYSTEM: MIDI Tx', need: 'following what you change on the unit.' },
  ],
  coverage: 'Edits the Juno-X\'s scene with its five parts, zones, effects and arpeggios, the tones of parts 1-4 (ZEN-Core, JUNO-X, JUNO-106, JUNO-60, RD-PIANO) and the system settings, and keeps user scenes. Built from Roland\'s published documents and the readable files of update 1.12: the unit\'s own program is encrypted. Not checked on hardware. Drum kits, vocoder tones and what is inside user tones cannot be reached over MIDI.',
});
export default def;
