// Hammond XK-1 (2005), from its manual (docs/devices/hammond-xk1.md): the XK-3's messages (hammond-xk3.js) with this organ's own settings. How it works: hammond-live.js.
import XK3 from './hammond-xk3.js';
import { ON, list } from './live-rows.js';
import { follow, hammondDumps, hammondObject, nrpn, values } from './hammond-live.js';

const NAME = 'XK-1', BANKS = 12, FAST = values(0, 27, (v) => (v ? `${372 + 3 * v} rpm` : 'Stopped')), SLOW = values(0, 99, (v) => (v ? `${21 + 3 * v} rpm` : 'Stopped'));
const rowsOf = (key) => XK3.objects.find((o) => o.key === key)._rows, key = (n) => (n === 11 ? 'Adjust' : String(n + 1));
const knob = (max, o = {}) => ({ min: 0, max, control: 'knob', ...o }), s = nrpn;
const FOOT = rowsOf('settings').find((r) => r.key === 'fsTip').options, BY_WHEELS = { wheelsB: ['Real B-3', "80's Clean", 'Noisy', 'Noisy 60'], wheelsM: ['Full Flats', 'Husky', 'Flute Lead'], wheelsX: ['Classic X-5', 'Voxy Full', 'Cheap Tr.s'] };

/** The XK-3's rows: without `out`, with `change`, and with new rows after the one they name. */
const from = (rows, { out, change, after }) => rows.filter((r) => !out(r)).flatMap((r) => [{ ...r, ...change[r.key] }, ...(after[r.key] ?? [])]);
const SOUND = [
  ...from(rowsOf('sound'), {
    out: (r) => ['vibrato', 'vibMode', 'odType', 'blend', 'crossover', 'odPhase'].includes(r.key),
    change: {
      preset: { help: 'Bank and number. The other values are not known after this', ...values(0, BANKS * 12 - 1, (v) => `${Math.floor(v / 12) + 1} - ${key(v % 12)}`) },
      lowerPreset: { program: { out: (v) => [null, v], in: (_bank, n) => (n < 12 ? n : null) }, help: 'In the bank that is chosen. The drawbars and voice of the lower and pedal parts', ...values(0, 11, key) },
      slowHorn: SLOW, slowBass: SLOW, fastHorn: FAST, fastBass: FAST,
      odExp: { label: 'Expression', control: undefined, on: undefined, ...list('Overdrive before expression', 'Expression before overdrive', 'Overdrive only') },
      pedVoice: list('Normal', 'Muted', 'Synth 1', 'Synth 2'),
      ...Object.fromEntries([0, 1, 2].map((n) => [`z${n}damper`, list('Off', 'Foot switch tip', 'Foot switch ring')])),
    },
    after: {
      barLevel: [
        s('vibMode', 'vibrato', 'Vibrato', 'Mode', [9, 2], list('Off', '1', '2', '3')), s('chorus', 'vibrato', 'Vibrato', 'Vibrato or chorus', [9, 3], list('Vibrato', 'Chorus')),
      ],
      vibRate: [
        s('vibTremolo', 'vibrato', 'Vibrato', 'Tremolo', [9, 0x15], knob(15, { help: 'How much the level moves too' })), s('vibEmphasis', 'vibrato', 'Vibrato', 'Chorus emphasis', [9, 0x16], knob(9, { format: (v) => `${v} dB`, parse: (t) => { const x = Number.parseInt(t, 10); return Number.isFinite(x) ? x : null; } })),
        ...['V1', 'V2', 'V3', 'C1', 'C2', 'C3'].map((t, i) => s(`depth${t}`, 'vibrato', 'Vibrato depth', t, [9, 0x0f + i], knob(15))),
      ],
      revTime: [s('leslieReverb', 'eq', 'Reverb', 'Leslie on reverb', [10, 10], ON)],
      pedUp: [
        s('extra', 'extra', 'Extra voice', 'Extra voice', [0x30, 0], ON), s('extraType', 'extra', 'Extra voice', 'Instrument', [0x30, 1], list("Electric piano 60's", "Electric piano 70's", "Electric piano 80's", 'Clavi. 1', 'Clavi. 2', 'Vibes', 'Saw Lead', 'Funny Lead')),
        s('extraOctave', 'extra', 'Extra voice', 'Octave', [0x30, 2], values(0x3e, 0x42, (v) => `${v > 64 ? '+' : ''}${v - 64}`)), s('extraVolume', 'extra', 'Extra voice', 'Volume', [0x30, 3], knob(127, { def: 100 })),
        s('extraVelocity', 'extra', 'Extra voice', 'Velocity', [0x30, 4], { ...list('Off', '1', '2', '3', '4'), help: 'Higher: loud also with a light touch' }), s('extraWheel', 'extra', 'Extra voice', 'Modulation wheel', [0x30, 5], ON),
      ],
    },
  }),
];
const SETTINGS = [
  ...from(rowsOf('settings'), {
    out: (r) => ['fsDevice', 'fs2', 'bars', 'demoSwitch'].includes(r.key) || /^load/.test(r.key),
    change: {
      expSource: list('Expression pedal (normal)', 'Expression pedal (reverse)', 'MIDI IN'),
      fsTip: { label: 'Tip', options: FOOT }, fsRing: { label: 'Ring', options: FOOT },
      ...Object.fromEntries(Object.entries(BY_WHEELS).map(([k, l]) => [k, list(...l)])),
    },
    after: { tone: [s('button', 'unit', 'Panel', 'Extra Voice / Reverb button', [2, 7], list('Extra Voice', 'Reverb', 'Pedal Sustain', 'External Zone', 'Lower Octave', 'Leslie Brake', 'Leslie On', 'Leslie Fast', 'Leslie On Reverb'))] },
  }),
  ...Array.from({ length: BANKS }, (_, b) => ['Upper registration', 'Split, manual bass', 'External zones', 'Reverb, equalizer', 'Leslie, vibrato, overdrive', 'Drawbar voice', 'Percussion', 'Extra voice'].map((label, i) => s(`load${b}_${i}`, 'load', `Bank ${b + 1}`, label, [0x60 + b, i], ON))).flat(),
];

const [sound, settings] = XK3.objects, sections = sound.sections.flatMap((x) => (x.key === 'pedal' ? [x, { key: 'extra', label: 'Extra voice' }] : [x]));
const objects = [
  hammondObject({ key: 'sound', page: 'Sound', icon: '♪', label: 'Sound', unit: NAME, rows: SOUND, note: 'The channel chosen here is that of the upper part: the lower part has the next one, the pedal part the one after that.', groupInfo: { 'Drawbar voice': { envelope: false } }, sections }),
  hammondObject({ key: 'settings', page: 'Settings', icon: '☰', label: 'Settings', unit: NAME, rows: SETTINGS, sections: settings.sections }),
];
const dumps = hammondDumps({ name: NAME, model: [0x10, 0x15], types: [[2, 'Whole memory']], bytes: 64 });
// Its younger sister, the XK-1c, overwrites its own settings when it gets the last packet of its whole dump back. Whether the XK-1 does is not known.
const never = (raw) => {
  if (raw?.[0] !== 0xf0 || raw[1] !== 0x55) return null;
  if (raw[3] === 0x42) return 'it resets the organ';
  if (dumps.recognise(raw)) return 'a dump is only kept: it is not known whether the XK-1 takes it back without damage (its sister XK-1c does not)';
  return dumps.isOwn(raw) && raw[5] === 0x12 ? 'a request that the manual does not have' : null;
};
export default {
  fromDocs: true, sysex: { manufacturer: [0x55] }, deviceId: false, identity: false, minGap: 4, objects,
  coverage: 'Edits the sound that an XK-1 plays: drawbars, percussion, vibrato, Leslie cabinet, overdrive, effects, extra voice, zones, and the settings of the unit. Follows its panel. MIDI cannot ask for the settings. Made from the manual, not checked on a unit.',
  unitSetup: [
    { name: 'NRPN', value: 'ON', required: true, where: 'MENU, page D, MIDI', need: 'every setting but the drawbars.' }, { name: 'REGISTRATION', value: 'ON', where: 'MENU, page D, MIDI', need: 'the drawbars, both ways.' }, { name: 'PROGRAM CHANGE', value: 'ON', where: 'MENU, page D, MIDI', need: 'the choice of presets here.' },
    { name: 'UPPER, LOWER, PEDAL', value: '1, 2, 3', where: 'MENU, page D, MIDI', need: 'the lower and pedal drawbars.', more: 'Another channel for UPPER: choose the same one here. LOWER and PEDAL must be the two after it.' }, { name: 'LESLIE', value: 'XK', where: 'MENU, page D, MIDI', need: 'the editor to follow the cabinet on the panel.' },
  ],
  panelDump: { text: 'MENU, page D, MIDI: SEND DUMP', quiet: 2000 },
  isOwn: dumps.isOwn, recognise: dumps.recognise, describe: dumps.describe, libraryItems: dumps.libraryItems, neverSend: never, skipOnSend: never, simulate: follow(objects),
  midiNotes: ['Presets are stored on the unit only: hold REC/JUMP and press a preset key. What you change here is lost when another preset is chosen.', 'A dump holds all presets, cabinets and settings. The editor keeps it as a file, but does not send it back.', 'The names of presets and cabinets cannot be set by MIDI.'],
  _test: { objects, dumps, never },
};
