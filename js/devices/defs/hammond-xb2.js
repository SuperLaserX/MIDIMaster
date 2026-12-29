// Hammond XB-2, from its manual of version 2.00 (docs/devices/hammond-xk3.md): drawbars by controller, its touch tabs and menus by NRPN. How it works: hammond-live.js.
import { ON, list } from './live-rows.js';
import { drawbars, follow, hammondDumps, hammondObject, keyName, nrpn, values } from './hammond-live.js';

const NAME = 'XB-2', key0 = (a, b) => values(a, b, (v) => keyName(v + 36)), n = (key, section, group, label, code, o = ON) => nrpn(key, section, group, label, [0, code], o);
const TYPES = list('B-Type', 'Mellow', 'Brite'), ATTACK = list('Slow attack', 'No click', 'Soft click', 'Normal click', 'Max click'), LENGTH = list('Short', 'Mid', 'Long');
const PROGRAM = { out: (v) => [null, v], in: (_bank, x) => (x < 33 ? x : null) };
const speed = { control: 'knob', help: '0 is 15 rpm, 127 is 498 rpm' }, time = { control: 'knob', format: (v) => `${((v + 1) / 10).toFixed(1)} s`, parse: (t) => { const x = Number.parseFloat(t); return Number.isFinite(x) ? Math.round(x * 10) - 1 : null; } };
const chosen = (key, label, help, o) => ({ key, section: 'drawbars', group: 'Presets', label, help, resets: () => true, ...o });
const ROWS = [
  chosen('preset', 'Preset (program)', 'The other values are not known after this', { program: PROGRAM, ...values(0, 32, (v) => String(v + 1)) }), chosen('patch', 'Patch', 'The other values are not known after this', { at: [0, 0x72], ...values(0, 127, (v) => String(v + 1)) }), n('pod', 'drawbars', 'Presets', 'Priority on drawbars', 0x19, { ...ON, help: 'On: the drawbars also work while a preset is chosen' }),
  ...drawbars('u', 'drawbars', 'Upper', 80, 0), ...drawbars('l', 'drawbars', 'Lower', 81, 0),
  ...[['Upper', 0], ['Lower', 1]].flatMap(([t, i]) => [n(`type${i}`, 'drawbars', `${t} voice`, 'Type', 0x38 + i, TYPES), n(`attack${i}`, 'drawbars', `${t} voice`, 'Attack', 0x3b + i, ATTACK), n(`sustain${i}`, 'drawbars', `${t} voice`, 'Sustain', 6 + i), n(`length${i}`, 'drawbars', `${t} voice`, 'Sustain length', 0x1c + i, LENGTH)]),
  n('foldLow', 'drawbars', 'Fold back', 'Low', 0x5b, key0(0, 12)), n('foldHigh', 'drawbars', 'Fold back', 'High', 0x5c, key0(0x2b, 0x30)),
  n('second', 'perc', 'Percussion', 'Second', 0x12), n('third', 'perc', 'Percussion', 'Third', 0x13), n('soft', 'perc', 'Percussion', 'Soft', 0x15), n('fast', 'perc', 'Percussion', 'Fast decay', 0x16), n('level', 'perc', 'Percussion', 'Level', 0x59, values(0, 15, (v) => String(v + 1))),
  n('touch', 'perc', 'Behaviour', 'Touch', 0x57), n('velocity', 'perc', 'Behaviour', 'Velocity', 0x58), n('keyTrack', 'perc', 'Behaviour', 'Key track', 0x73), n('cancel', 'perc', 'Behaviour', 'Drawbar cancel', 0x5a, { ...ON, help: "The 1' drawbar is silent while percussion is on" }),
  n('vibTab', 'effects', 'Vibrato', 'VIBRATO ON tab', 0x46), n('vibUpper', 'effects', 'Vibrato', 'Upper', 0x17), n('vibLower', 'effects', 'Vibrato', 'Lower', 0x18), n('vibMode', 'effects', 'Vibrato', 'Mode', 0x45, list('V1', 'V2', 'V3', 'C1', 'C2', 'C3')), n('vibSpeed', 'effects', 'Vibrato', 'Speed', 0x3f, list('Slow', 'Mid', 'Normal', 'Midfast', 'Fast')),
  n('leslie', 'effects', 'Leslie', 'Leslie', 9), n('leslieFast', 'effects', 'Leslie', 'Fast', 0), n('slowSpeed', 'effects', 'Leslie', 'Slow speed', 0x6e, speed), n('fastSpeed', 'effects', 'Leslie', 'Fast speed', 0x6f, speed), n('rise', 'effects', 'Leslie', 'Rise time', 0x70, time), n('fall', 'effects', 'Leslie', 'Fall time', 0x71, time),
  n('overdrive', 'effects', 'Overdrive and reverb', 'Overdrive', 0x6d), n('reverb', 'effects', 'Overdrive and reverb', 'Reverb', 0x74, list('Room', 'Live', 'Hall', 'Church')),
  n('split', 'split', 'Split', 'Split', 0x69), n('splitKey', 'split', 'Split', 'Split key', 0x6a, key0(0, 60)), n('splitOctave', 'split', 'Split', 'Lower octave', 0x6b, list('Normal', 'Up')), n('splitCancel', 'split', 'Split', 'Lower manual cancel', 0x6c, { ...ON, help: 'The ORGAN SOLO tab then silences only the keys left of the split key' }),
];
const objects = [hammondObject({ key: 'sound', page: 'Sound', icon: '♪', label: 'Sound', unit: NAME, rows: ROWS, on: 0x7f, note: 'The unit can send all of them: its page "Drawbar & switch data out" (hold CANCEL and press 8, SHIFT twice, then 2).', sections: [{ key: 'drawbars', label: 'Drawbars' }, { key: 'perc', label: 'Percussion' }, { key: 'effects', label: 'Vibrato, Leslie & effects' }, { key: 'split', label: 'Split' }] })];
const dumps = hammondDumps({ name: NAME, model: [0x10, 1], types: [[2, 'User memory']] });
export default {
  fromDocs: true, sysex: { manufacturer: [0x55] }, deviceId: false, identity: false, minGap: 4, objects,
  coverage: 'Edits the sound that an XB-2 (version 2.00) plays: drawbars, percussion, vibrato, Leslie, reverb, split. Follows its panel. Backs up its presets and patches as a whole dump. Made from the manual, not checked on a unit.',
  unitSetup: [
    { name: 'NRPN', value: 'ON', required: true, where: 'EDIT, 7 (MIDI/EFFECT), SHIFT: page MIDI2 SYSTEM', need: 'every setting but the drawbars.', more: 'It is OFF when the unit leaves the factory.' }, { name: 'DRAWBAR', value: 'OFF', required: true, where: 'EDIT, 7 (MIDI/EFFECT), SHIFT 11 times: page MIDI12 FILTER', need: 'the drawbars. ON holds them back.' },
    { name: 'PROGNO', value: 'OFF', where: 'EDIT, 7 (MIDI/EFFECT), SHIFT 11 times: page MIDI12 FILTER', need: 'the choice of presets here.' }, { name: 'DATA PROTECT', value: 'OFF', where: 'hold CANCEL and press 8, then SHIFT', need: 'sending a dump back.' },
  ],
  panelDump: { text: 'hold CANCEL and press 8, choose ALL OUT, then 2', quiet: 2000, expect: 65 },
  isOwn: dumps.isOwn, recognise: dumps.recognise, describe: dumps.describe, libraryItems: dumps.libraryItems, gapAfter: dumps.gapAfter, simulate: follow(objects),
  sendQuestion: (msgs) => (msgs.some(dumps.recognise) ? { title: 'Replace the memory', ok: 'Send', text: 'This replaces the presets and patches in the dump on the XB-2.' } : null),
  midiNotes: ['The channel chosen here is that of the upper manual. The drawbars of the lower manual go on the same channel.', 'What you change here is not stored: store it in a preset or patch on the unit.'],
  _test: { objects, dumps },
};
