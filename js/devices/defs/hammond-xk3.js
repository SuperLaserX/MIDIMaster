// Hammond XK-3, from its manual (docs/devices/hammond-xk3.md): drawbars by controller, every other setting by NRPN. How it works: hammond-live.js.
import { ON, list, signed } from './live-rows.js';
import { drawbars, follow, hammondDumps, hammondObject, keyName, nrpn, values } from './hammond-live.js';

const NAME = 'XK-3', KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const one = (n) => values(0, n - 1, (v) => String(v + 1)), knob = (max, o = {}) => ({ min: 0, max, control: 'knob', ...o }), keys = (a, b) => values(a, b, keyName), key0 = (a, b) => values(a, b, (v) => keyName(v + 36));
const plain = (f) => ({ format: f, parse: (t) => { const x = Number.parseFloat(t); return Number.isFinite(x) ? x : null; } });
const seconds = (max, step) => knob(max, { format: (v) => `${((v + 1) * step).toFixed(1)} s`, parse: (t) => { const x = Number.parseFloat(t); return Number.isFinite(x) ? Math.round(x / step) - 1 : null; } });
const DB = signed(9, ' dB'), HALF = 'Half tones';
const DELAYS = [4.7, 5.1, 5.6, 6.2, 6.7, 7.4, 8.1, 8.8, 9.4, 10.3, 11.2, 12.3, 13.5, 14.7, 16, 17.5, 18.7, 20.5, 22.5, 24.5, 27, 29.5, 31, 32, 35.5, 37.5, 41, 45, 49, 53.5, 59, 62.5, 68.5, 75, 82, 90, 98.5, 105, 120, 125, 140, 150, 165, 180, 195, 215, 235, 250, 275, 300, 330, 360, 395, 430, 470, 500, 550, 600, 655, 720, 790, 860, 940, 1000];
const DECAY = values(0, 9, (v) => (v === 9 ? 'C' : String(v + 1))), CLICKS = list('Slow attack', 'No click', 'Soft click', 'Normal click', 'Max click');

const COMBI = { out: (v) => [Math.floor(v / 12), v % 12], in: (bank, n) => (bank === null || bank > 11 || n > 11 ? null : bank * 12 + n) }, LOWER = { out: (v) => [0, v], in: (_bank, n) => (n < 12 ? n : null) };
const s = nrpn, preset = (key, label, program, part, o, resets, help) => ({ key, section: 'drawbars', group: 'Presets', label, program, part, resets, help, ...o });
const lowerPart = (r) => r.group === 'Lower' || r.group === 'Pedal' || r.section === 'pedal';
const SOUND = [
  preset('preset', 'Combination preset', COMBI, 0, values(0, 143, (v) => `${KEYS[Math.floor(v / 12)]} - ${KEYS[v % 12]}`), () => true, 'Bank key, then preset key. The other values are not known after this'),
  preset('lowerPreset', 'Lower preset', LOWER, 1, values(0, 11, (v) => KEYS[v]), lowerPart, 'The drawbars and voice of the lower and pedal parts'),
  ...drawbars('u', 'drawbars', 'Upper', 80, 0), ...drawbars('l', 'drawbars', 'Lower', 81, 1), ...drawbars('p', 'drawbars', 'Pedal', 82, 2, ["16'", "8'"], 'brown'),
  s('voice', 'drawbars', 'Drawbar voice', 'Type', [0x20, 0], list('B-Type', 'Mellow', 'Brite')), s('clickAttack', 'drawbars', 'Drawbar voice', 'Click attack', [0x20, 1], knob(15)), s('clickRelease', 'drawbars', 'Drawbar voice', 'Click release', [0x20, 2], knob(15)), s('clickLpf', 'drawbars', 'Drawbar voice', 'Click low pass', [0x20, 9], knob(127)),
  s('envAttack', 'drawbars', 'Drawbar voice', 'Envelope attack', [0x20, 3], knob(15)), s('envRelease', 'drawbars', 'Drawbar voice', 'Envelope release', [0x20, 4], knob(15)), s('foldLow', 'drawbars', 'Drawbar voice', 'Fold back low', [0x20, 5], { ...key0(0, 12), help: 'Below this key the lowest wheels repeat' }), s('foldHigh', 'drawbars', 'Drawbar voice', 'Fold back high', [0x20, 6], { ...key0(0x2b, 0x30), help: 'Above this key the highest wheels repeat' }),

  s('second', 'perc', 'Percussion', 'Second', [8, 0], ON), s('third', 'perc', 'Percussion', 'Third', [8, 1], ON), s('fast', 'perc', 'Percussion', 'Decay fast', [8, 2], ON), s('soft', 'perc', 'Percussion', 'Soft', [8, 3], ON),
  s('levelNormal', 'perc', 'Level and decay', 'Normal level', [8, 5], one(16)), s('levelSoft', 'perc', 'Level and decay', 'Soft level', [8, 4], one(16)), s('decaySlow', 'perc', 'Level and decay', 'Slow decay', [8, 7], { ...DECAY, help: 'C: continuous' }), s('decayFast', 'perc', 'Level and decay', 'Fast decay', [8, 6], { ...DECAY, help: 'C: continuous' }),
  s('touch', 'perc', 'Behaviour', 'Touch', [8, 8], ON), s('percVelocity', 'perc', 'Behaviour', 'Velocity', [8, 9], ON), s('keyTrack', 'perc', 'Behaviour', 'Key track', [8, 10], ON), s('cancel1', 'perc', 'Behaviour', "Drawbar 1' cancel", [8, 11], ON), s('barLevel', 'perc', 'Behaviour', 'Drawbar level', [8, 12], list('0 dB', '-3 dB')),

  s('vibrato', 'vibrato', 'Vibrato', 'Vibrato', [9, 2], ON), s('vibMode', 'vibrato', 'Vibrato', 'Mode', [9, 3], list('V1', 'V2', 'V3', 'C1', 'C2', 'C3')), s('vibRate', 'vibrato', 'Vibrato', 'Rate', [9, 4], list('6.10 Hz', '6.50 Hz', '6.83 Hz', '7.00 Hz', '7.25 Hz')),
  s('leslie', 'vibrato', 'Leslie', 'Leslie', [9, 0], ON), s('leslieFast', 'vibrato', 'Leslie', 'Fast', [9, 1], ON), s('leslieBrake', 'vibrato', 'Leslie', 'Brake', [9, 6], ON), s('leslieMod', 'vibrato', 'Leslie', 'Modulation wheel', [9, 8], ON),
  s('cabinet', 'cabinet', 'Cabinet', 'Cabinet', [9, 7], { ...one(8), resets: (r) => r.section === 'cabinet', help: 'The values of another cabinet are not known until you change them' }), s('character', 'cabinet', 'Cabinet', 'Horn character', [6, 14], list('Flat', 'Mid', 'Deep')), s('angle', 'cabinet', 'Cabinet', 'Microphone angle', [6, 12], values(0, 6, (v) => `${30 * v}°`)), s('distance', 'cabinet', 'Cabinet', 'Microphone distance', [6, 13], values(0, 8, (v) => `${(0.3 * (v + 1)).toFixed(1)} m`)),
  ...['Horn', 'Bass'].flatMap((t, i) => { const step = i ? 0.5 : 0.2, c = (k, label, at, o) => s(`${k}${t}`, 'cabinet', t, label, [6, at + i], o); return [
    c('slow', 'Slow speed', 0, values(0, 9, (v) => (v ? `${21 + 3 * v} rpm` : 'Stopped'))), c('fast', 'Fast speed', 2, values(0, 21, (v) => (v ? `${372 + 3 * v} rpm` : 'Stopped'))), c('volume', 'Volume', 10, knob(12, { def: 12, ...signed(12, ' dB') })),
    c('rise', 'Rise time', 4, seconds(24, step)), c('fall', 'Fall time', 6, seconds(24, step)), c('brake', 'Brake time', 8, seconds(24, step))]; }),

  s('od', 'drive', 'Overdrive', 'Overdrive', [9, 9], ON), s('odType', 'drive', 'Overdrive', 'Preamp', [9, 10], list('Dual1', 'Dual2', 'Single')), s('drive', 'drive', 'Overdrive', 'Drive', [9, 5], knob(63)), s('blend', 'drive', 'Overdrive', 'Blend', [9, 11], knob(63)),
  s('odExp', 'drive', 'Overdrive', 'Expression control', [9, 12], ON), s('crossover', 'drive', 'Overdrive', 'Crossover', [9, 13], list('125 Hz', '200 Hz', '300 Hz', '400 Hz', '500 Hz', '800 Hz')), s('odPhase', 'drive', 'Overdrive', 'High phase invert', [9, 14], ON),

  s('bass', 'eq', 'Equalizer', 'Bass', [10, 0], knob(18, { def: 9, ...DB })), s('mid', 'eq', 'Equalizer', 'Mid', [10, 1], knob(18, { def: 9, ...DB })), s('treble', 'eq', 'Equalizer', 'Treble', [10, 2], knob(18, { def: 9, ...DB })), s('midFreq', 'eq', 'Equalizer', 'Mid frequency', [10, 3], list('480 Hz', '580 Hz', '700 Hz', '830 Hz', '1.0 kHz', '1.2 kHz', '1.4 kHz', '1.7 kHz', '2.0 kHz', '2.4 kHz', '2.9 kHz')),
  s('reverb', 'eq', 'Reverb', 'Reverb', [10, 4], ON), s('revType', 'eq', 'Reverb', 'Type', [10, 5], list('Room 1', 'Room 2', 'Live House', 'Hall 1', 'Hall 2', 'Church', 'Plate', 'Delay', 'Panning Delay', 'Reverb + Delay')), s('revDepth', 'eq', 'Reverb', 'Depth', [10, 6], knob(15)), s('revTime', 'eq', 'Reverb', 'Time', [10, 7], knob(31)),
  s('delay', 'eq', 'Reverb', 'Delay time', [10, 9], values(0, 63, (v) => `${DELAYS[v] < 100 ? DELAYS[v].toFixed(1) : DELAYS[v]} ms`)), s('feedback', 'eq', 'Reverb', 'Delay feedback', [10, 8], knob(31, { format: (v) => `${Math.floor(v * 100 / 32)}%`, parse: (t) => { const x = Number.parseFloat(t); return Number.isFinite(x) ? Math.ceil(x * 32 / 100) : null; } })),

  s('pedVoice', 'pedal', 'Pedal voice', 'Type', [0x22, 0], list('Normal', 'Muted', 'Synth')), s('pedAttack', 'pedal', 'Pedal voice', 'Attack', [0x22, 1], CLICKS), s('pedDecay', 'pedal', 'Pedal voice', 'Decay length', [0x22, 7], values(0, 5, (v) => (v === 5 ? 'Cont.' : String(v + 1)))), s('pedVelocity', 'pedal', 'Pedal voice', 'Velocity', [0x22, 8], list('Off', '1', '2', '3', '4')), s('pedMode', 'pedal', 'Pedal voice', 'Keys', [0x22, 6], list('Mono', 'Poly')),
  s('pedSustain', 'pedal', 'Sustain and bend', 'Sustain', [0x22, 4], ON), s('pedLength', 'pedal', 'Sustain and bend', 'Sustain length', [0x22, 5], one(5)), s('pedDown', 'pedal', 'Sustain and bend', 'Bend down', [0x22, 2], { ...values(0, 24), help: HALF }), s('pedUp', 'pedal', 'Sustain and bend', 'Bend up', [0x22, 3], { ...values(0, 12), help: HALF }),

  s('split', 'keys', 'Split', 'Split', [7, 0], ON), s('splitPoint', 'keys', 'Split', 'Split point', [7, 5], keys(0x24, 0x5f)), s('splitOctave', 'keys', 'Split', 'Lower octave', [7, 6], list('0', '+1')), s('manualBass', 'keys', 'Split', 'Manual bass', [7, 1], ON),
  s('keyLow', 'keys', 'Key ranges', 'Upper and lower, low key', [7, 2], keys(0x24, 0x5f)), s('keyHigh', 'keys', 'Key ranges', 'Upper and lower, high key', [7, 3], keys(0x25, 0x60)), s('pedHigh', 'keys', 'Key ranges', 'Pedal, high key', [7, 4], keys(0x24, 0x60)),
  s('bendMode', 'keys', 'Pitch bend', 'Mode', [0x20, 10], { ...list('Bend', 'Motor'), help: 'Motor: as when the motor of the tone wheels is switched off' }), s('bendTime', 'keys', 'Pitch bend', 'Motor time', [0x20, 11], seconds(0x31, 0.1)), s('bendAmp', 'keys', 'Pitch bend', 'Amplitude', [0x20, 12], ON), s('bendDown', 'keys', 'Pitch bend', 'Bend down', [0x20, 7], { ...values(0, 24), help: HALF }), s('bendUp', 'keys', 'Pitch bend', 'Bend up', [0x20, 8], { ...values(0, 12), help: HALF }),

  ...[0, 1, 2].flatMap((n) => { const z = (k, label, i, o) => s(`z${n}${k}`, 'zones', `Zone ${n + 1}`, label, [0x40 + n, i], o); return [
    z('ch', 'Channel', 0, values(0, 16, (v) => (v === 16 ? 'Off' : String(v + 1)))), z('msb', 'Bank MSB', 1, values(0, 127)), z('lsb', 'Bank LSB', 2, values(0, 127)), z('prog', 'Program', 3, one(128)), z('vol', 'Volume', 4, { def: 100 }), z('pan', 'Pan', 5, knob(127, { def: 64, format: (v) => (v === 64 ? 'C' : v < 64 ? `L${64 - v}` : `R${v - 64}`), parse: (t) => { const m = /^\s*([clr])\s*(\d*)/i.exec(t); return m ? 64 + (m[1].toLowerCase() === 'l' ? -Number(m[2]) : m[1].toLowerCase() === 'r' ? Number(m[2]) : 0) : null; } })),
    z('oct', 'Octave', 10, values(0x3e, 0x42, (v) => `${v > 64 ? '+' : ''}${v - 64}`)), z('low', 'Low key', 14, keys(0x24, 0x5f)), z('high', 'High key', 15, keys(0x25, 0x60)), z('vel', 'Velocity', 6, { ...list('Off', '1 Normal', '2', '3', '4 Easy') }), z('exp', 'Expression', 7, list('CC 7 Volume', 'CC 11 Expression')), z('min', 'Expression minimum', 8, knob(63)), z('max', 'Expression maximum', 9, { min: 64, max: 127, def: 127, control: 'knob' }),
    z('bend', 'Pitch bend', 11, ON), z('mod', 'Modulation', 12, ON), z('damper', 'Damper', 13, list('Off', 'Foot switch 1 tip', 'Foot switch 1 ring', 'Foot switch 2'))]; }),
];

const LEVEL = { ...values(0, 13, (v) => (v ? `${5 * v - 65} dB` : 'Off')) };
const FOOT = list('Off', 'Leslie Fast (alternate)', 'Leslie Fast (momentary)', 'Damper Upper', 'Damper Lower', 'Damper Pedal', 'Preset Forward', 'Preset Reverse', 'Spring Shock', 'Delay Time'), WHEELS = one(5);
const g = (key, group, label, at, o) => nrpn(key, 'unit', group, label, at, o);
const SETTINGS = [
  g('transpose', 'Tune', 'Transpose', [1, 0], { min: 0x3a, max: 0x46, def: 64, control: 'knob', ...signed(64) }), g('tune', 'Tune', 'Master tune', [1, 2], { min: 430, max: 450, def: 440, wide: true, control: 'knob', ...plain((v) => `A = ${v} Hz`), parse: (t) => { const x = /(\d{3})/.exec(t); return x ? Number(x[1]) : null; } }),
  g('expSource', 'Expression', 'Source', [2, 0], list('Pedal 1 (normal)', 'Pedal 1 (reverse)', 'EXP-100', 'MIDI IN')), g('expMin', 'Expression', 'Minimum level', [2, 8], LEVEL), g('expLow', 'Expression', 'Minimum, low tones', [2, 9], LEVEL), g('expHigh', 'Expression', 'Minimum, high tones', [2, 10], LEVEL),
  g('fsDevice', 'Foot switches', 'Foot switch 1 is', [2, 1], list('Foot switch', 'CU-1')), g('fsTip', 'Foot switches', 'Foot switch 1 tip', [2, 2], FOOT), g('fsRing', 'Foot switches', 'Foot switch 1 ring', [2, 3], FOOT), g('fs2', 'Foot switches', 'Foot switch 2', [2, 4], FOOT),
  g('tone', 'Panel', 'Tone knob', [2, 5], list('Bass', 'Mid', 'Treble')), g('bars', 'Panel', 'Drawbars play', [2, 6], list('Upper / Lower', 'A# / B')), g('demoSwitch', 'Panel', 'Demo switch', [2, 7], list('Demo Play', 'Pedal Sustain', 'External Zone', 'Lower Octave', 'Leslie Brake', 'Leslie On', 'Leslie Fast', 'Vibrato On')),
  g('wheelsB', 'Tone wheel sets', 'B-Type', [3, 0], WHEELS), g('wheelsM', 'Tone wheel sets', 'Mellow', [3, 1], WHEELS), g('wheelsX', 'Tone wheel sets', 'Brite', [3, 2], WHEELS),
  nrpn('link', 'load', 'All presets', 'Link lower and pedal', [0x50, 0], { ...ON, help: 'On: a combination preset also brings the lower and pedal parts' }),
  ...KEYS.flatMap((k, b) => ['Upper registration', 'Split, manual bass', 'External zones', 'Reverb, equalizer', 'Leslie, vibrato', 'Drawbar voice', 'Percussion'].map((label, i) => nrpn(`load${b}_${i}`, 'load', `Bank ${k}`, label, [0x60 + b, i], ON))),
];

const NOTES = 'The channel chosen here is that of the upper part: the lower part has the next one, the pedal part the one after that.';
const objects = [
  hammondObject({ key: 'sound', page: 'Sound', icon: '♪', label: 'Sound', unit: NAME, rows: SOUND, note: NOTES, groupInfo: { 'Drawbar voice': { envelope: false } }, sections: [{ key: 'drawbars', label: 'Drawbars' }, { key: 'perc', label: 'Percussion' }, { key: 'vibrato', label: 'Vibrato & Leslie' }, { key: 'cabinet', label: 'Cabinet' }, { key: 'drive', label: 'Overdrive' }, { key: 'eq', label: 'Equalizer & reverb' }, { key: 'pedal', label: 'Pedal' }, { key: 'keys', label: 'Keyboard & bend' }, { key: 'zones', label: 'External zones' }] }),
  hammondObject({ key: 'settings', page: 'Settings', icon: '☰', label: 'Settings', unit: NAME, rows: SETTINGS, sections: [{ key: 'unit', label: 'Unit' }, { key: 'load', label: 'Preset loading' }] }),
];
const dumps = hammondDumps({ name: NAME, model: [0x10, 0x14], types: [[7, 'Combination settings'], [8, 'Lower settings'], [9, 'Global settings']] });
export default {
  fromDocs: true, sysex: { manufacturer: [0x55] }, deviceId: false, identity: false, minGap: 4, objects,
  coverage: 'Edits the sound that an XK-3 plays: drawbars, percussion, vibrato, Leslie cabinet, overdrive, effects, zones, and the settings of the unit. Follows its panel. MIDI cannot ask for the settings. Made from the manual, not checked on a unit.',
  unitSetup: [
    { name: 'NRPN', value: 'ON', required: true, where: 'MENU, page D, MIDI', need: 'every setting but the drawbars.' }, { name: 'REGISTRATION', value: 'ON', where: 'MENU, page D, MIDI', need: 'the drawbars, both ways.' }, { name: 'PROGRAM CHANGE', value: 'ON', where: 'MENU, page D, MIDI', need: 'the choice of presets here.' },
    { name: 'UPPER, LOWER, PEDAL', value: '1, 2, 3', where: 'MENU, page D, MIDI', need: 'the lower and pedal drawbars.', more: 'Another channel for UPPER: choose the same one here. LOWER and PEDAL must be the two after it.' }, { name: 'RECEIVE DUMP', value: 'ON', where: 'MENU, page D, MIDI', need: 'sending a dump back.' },
  ],
  panelDump: { text: 'MENU, page D, MIDI: SEND DUMP', quiet: 2000 },
  isOwn: dumps.isOwn, recognise: dumps.recognise, describe: dumps.describe, libraryItems: dumps.libraryItems, gapAfter: dumps.gapAfter, simulate: follow(objects),
  midiNotes: ['Presets are stored on the unit only: hold REC/JUMP and press a preset key. What you change here is lost when another preset is chosen.', 'A dump holds the settings that play now, not the stored presets, cabinets and tone wheels.', 'Names and the levels of single tone wheels do not go over MIDI as settings.'],
  _test: { objects, dumps, COMBI },
};
