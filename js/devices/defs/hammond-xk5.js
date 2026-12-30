// Hammond XK-5: organ with drawbars and three-contact keys, percussion, vibrato and chorus, Leslie simulation, tubes and transformer,
// overdrive, a multi effect, equalizer and reverb, six external zones; 100 user and 100 factory patches for the upper part and for the lower
// part with the pedal. From its own program 1.502 (ARM), whose message handlers were run in an emulator; docs/devices/hammond-xk5.md.
import { armOrgan } from './hammond-arm.js';
import { EFFECTS, NOW } from './hammond-arm-params.js';
import { SECTIONS, LISTS } from './hammond-xk5-table.js';
import { volume, plain, words, keys, FEET } from './hammond-arm-sets.js';

const upTo = (n) => Array.from({ length: n }, (_, i) => i), G = Object.fromEntries(SECTIONS.map(([name], i) => [name, i])), g = (...names) => names.map((n) => G[n]);
/** Custom sets: the unit takes each value but sends none. [page, name, address, which number of the address counts, how many, kind]. */
const CUSTOM = [
  ['cabinet', 'Speaker', [0, 6, 0], 0, 1, `L${LISTS.length}`],
  ...[['Slow Speed Horn', 1, '2x:0:20:1:0:0:101'], ['Slow Speed Drum', 2, '2x:0:20:1:0:0:101'], ['Fast Speed Horn', 3, '2x:0:200:1:0:0:301'], ['Fast Speed Drum', 4, '2x:0:200:1:0:0:301'], ['Mic. Width Horn', 13, 'n:0:40'], ['Mic. Width Drum', 14, 'n:0:40'], ['Mic. Center Horn', 15, 'i:-50:50'], ['Mic. Center Drum', 16, 'i:-50:50'], ['Mic. Distance Horn', 17, '2n:30:200'], ['Mic. Distance Drum', 18, '2n:30:200'],
    ['Rise Time Horn', 5, `L${LISTS.length + 1}`], ['Rise Time Drum', 6, 'x::1.0:0.5:1:0:23'], ['Fall Time Horn', 7, `L${LISTS.length + 1}`], ['Fall Time Drum', 8, 'x::1.0:0.5:1:0:23'], ['Brake Time Horn', 9, `L${LISTS.length + 1}`], ['Brake Time Drum', 10, 'x::1.0:0.5:1:0:23'], ['Delay Time Horn', 11, `L${LISTS.length + 2}`], ['Delay Time Drum', 12, `L${LISTS.length + 2}`],
    ['Level Horn', 19, 'x:-Inf:-76:1:0:0:77'], ['Level Drum', 20, 'x:-Inf:-76:1:0:0:77'], ['Level Sub Bass', 21, 'x:-Inf:-76:1:0:0:77']].map(([name, i, kind]) => ['cabinet', name, [0, 6, i], 0, 1, kind]),
  ...[['Volume', 1, 'n:0:127'], ['Detune', 2, 'i:-50:50'], ['Chiff', 3, `L${LISTS.length + 3}`], ['Cut Off', 4, 'i:-64:0'], ['Pan Direction', 5, 'pan'], ['Pan Imaging', 6, `L${LISTS.length + 4}`]].map(([name, i, kind]) => ['pipes', name, [0x40, i, 0], 2, 20, kind]),
  ...[["16' key: 16'", 1], ["16' key: 5 1/3'", 2], ["16' key: 8'", 3], ["16' key: 4'", 4], ["16' key: 2 2/3'", 5], ["16' key: 2'", 6], ["16' key: 1 3/5'", 7], ["16' key: 1 1/3'", 8], ["8' key: 8'", 9], ["8' key: 4'", 10], ["8' key: 2 2/3'", 11], ["8' key: 2'", 12], ["8' key: 1 3/5'", 13], ["8' key: 1 1/3'", 14]].map(([name, i]) => ['sub', name, [0x50, 0, i], 0, 1, 'n:0:8']),
];
const MORE = ['145 Front|145 Rear|147 Front|147 Rear|122 Front|122 Rear|Cone Type|PR-40', '0.8|1.0|1.2|1.4|1.6|1.8|2.0|2.2|2.4|2.6|2.8|3.0|3.2|3.4|3.6|3.8|4.0|4.2|4.4|4.6|4.8|5.0|5.5|6.0|6.5|7.0|7.5|8.0|8.5|9.0|9.5|10.0|10.5|11.0|11.5|12.0|12.5', '0.0|0.2|0.4|0.6|0.8|1.0', 'Off|Soft|Mid|Loud', 'Fix|LtoR|RtoL|Pyr.|Inv.'];

// ------------------------------------------------------------------ wheels, matrix, leakage and contacts: four organ types, each with wheels of its own
const VOLUME = volume(-73, 0.5, 155), TYPES = ['A-100', 'B-3', 'C-3', 'Mellow'], NOTES = keys(61), LOWEST = 36;
const wheel = (i) => (i < 12 ? String(i + 1) : i < 24 ? `F${i - 11}` : i < 103 ? String(i - 11) : `F${i - 11}`);
/** Places in the memory: wheel set k of type t (name 10, levels 108 x 2, high-pass 108, 108 without a name, trim 108, leakage 85 x 32 x 2), its matrix, contact set k. */
const wheelSet = (t, k) => 0x61c8 + t * 0x4632 + k * 0x1766, matrixSet = (t, k) => 0x17a90 + (3 * t + k) * 0x1300, contactSet = (k) => 0x2601e + k * 0x4d0a;
const byType = (name, address, n, kind, at) => ({ name, rows: TYPES, rowAt: upTo(4).map((t) => 0x10 + t), cols: upTo(n).map(wheel), colAt: upTo(n), kind, base: [0x10, address, 0], row: 0, col: 2, at });
// lower: the program counts the six values from 0, not from 1 as for upper and in the manual
const CONTACTS = [['attack', plain()], ['attack variation', plain()], ['release', plain()], ['release variation', plain()], ['physical contact', words(['1', '2', '3'])], ['delay', plain()]];
const contacts = (part) => CONTACTS.map(([name, kind], i) => { const rows = part ? FEET : [...FEET, 'Percussion']; return { name: `${part ? 'Lower' : 'Upper'}: ${name}`, rows, rowAt: rows.map((_, g) => (part ? i : i + 1) * 16 + g), cols: NOTES, colAt: upTo(61).map((n) => LOWEST + n), kind, base: [0x60 + part, 0, 0], row: 1, col: 2, at: (part ? 60 + 9 * i : 10 * i) }; });
const sets = [
  { key: 'wheels', page: 'Tone wheels', icon: '⚙', label: 'Custom tone wheels', rowName: 'Organ type', colName: 'Wheel', valueName: 'Value', tableName: 'Value', names: TYPES.map((label, t) => ({ label, address: [0x10 + t, 0, 0] })),
    help: 'Volume and high-pass of each tone wheel, and how much leakage it brings. Each organ type has its own wheels.',
    tables: [byType('Level', 1, 108, VOLUME, 10), byType('High-pass', 2, 108, plain(), 226), byType('Leakage trim', 3, 85, plain(), 442)],
    stored: { count: 3, at: (t, r, c, k) => wheelSet(r, k) + t.at + c * (t.kind.two ? 2 : 1), name: (i, k) => wheelSet(i, k) } },
  { key: 'matrix', page: 'Matrix', icon: '▦', label: 'Volume of each key and drawbar', rowName: 'Drawbar', colName: 'Key', tableName: 'Organ type',
    help: 'Drag over cells, click a drawbar name for its row or the top line for a key, then set the volume. Upper and lower share these values. The rows of the pedal are not on the display of the unit and have no names there.',
    tables: TYPES.flatMap((name, t) => [
      { name, type: t, rows: [...FEET, 'Percussion second', 'Percussion third'], rowAt: upTo(11), cols: NOTES, colAt: upTo(61).map((n) => LOWEST + n), kind: VOLUME, base: [0x20 + t, 0, 0], row: 2, col: 1 },
      { name: `${name}, pedal`, type: t, rows: upTo(8).map((i) => `Pedal ${i + 1}`), rowAt: upTo(8).map((i) => 11 + i), cols: keys(25), colAt: upTo(25).map((n) => LOWEST + n), kind: VOLUME, base: [0x20 + t, 0, 0], row: 2, col: 1 },
    ]),
    stored: { count: 3, at: (t, r, c, k) => matrixSet(t.type, k) + t.rowAt[r] * 256 + t.colAt[c] * 2 } },
  { key: 'leakage', page: 'Leakage', icon: '≋', label: 'Leakage from wheel to wheel', rowName: 'Wheel', colName: 'Leaking wheel', tableName: 'Organ type', help: 'How much of a leaking wheel (across) is heard with a wheel (down).',
    tables: TYPES.map((name, t) => ({ name, type: t, rows: upTo(85).map(wheel), rowAt: upTo(85), cols: upTo(31).map((i) => wheel(72 + i)), colAt: upTo(31).map((i) => 72 + i), kind: VOLUME, base: [0x30 + t, 0, 0], row: 1, col: 2 })),
    stored: { count: 3, at: (t, r, c, k) => wheelSet(t.type, k) + 550 + r * 64 + c * 2 } },
  { key: 'contacts', page: 'Contacts', icon: '▷', label: 'Contacts under the keys', rowName: 'Drawbar', colName: 'Key', valueName: 'Value', tableName: 'Part', nameTo: [0x60, 0, 0],
    help: 'How each drawbar comes in and goes out, which of the three contacts plays it, and how long after it (127 is about 800 ms).', tables: [...contacts(0), ...contacts(1)],
    stored: { count: 3, at: (t, r, c, k) => contactSet(k) + 10 + (t.at + r) * 128 + t.colAt[c], name: (_, k) => contactSet(k) } },
];
// where the other sets lie in the memory, for the values in the order of CUSTOM
const CABINET = [10, 12, 14, 16, 18, 28, 29, 30, 31, 32, 34, 20, 21, 22, 23, 24, 25, 26, 27, 36, 37, 38], PIPES = [10, 30, 70, 50, 90, 110];
const stored = {
  cabinet: { count: 8, base: (k) => 0x25e90 + 0x28 * k, at: (i) => CABINET[i] },
  pipes: { count: 3, base: (k) => 0x3473c + 0x82 * k, at: (i) => PIPES[Math.floor(i / 20)] + (i % 20) },
  sub: { count: 3, base: (k) => 0x25fd0 + 0x1a * k, at: (i) => 10 + i },
};

/** The table of favorites: for each bank and key an upper patch and one for lower and pedal, which the unit also sets together. */
const KEYS = 'C C# D D# E F F# G G# A'.split(' '), PLACES = { upper: 0x33a, lower: 0x39e, pedal: 0x402 };
const PATCH_NUMBERS = upTo(200).map((n) => [n, `${n < 100 ? 'U' : 'F'}${String(n % 100).padStart(2, '0')}`]);
const favorites = (from) => upTo(10).flatMap((b) => upTo(10).flatMap((k) => ['upper', 'lower'].map((part) => {
  const offset = PLACES[part] - from + 10 * b + k, twin = PLACES.pedal - from + 10 * b + k, id = `fav.${part}.${b}.${k}`;
  return { key: id, id, label: `${KEYS[k]} ${part === 'upper' ? 'upper' : 'lower, pedal'}`, group: `Favorites: bank ${KEYS[b]}`, offset, size: 1, options: PATCH_NUMBERS, dump: NOW, address: null, ...(part === 'lower' ? { twin, set: (d, v) => { d[offset] = v; d[twin] = v; } } : {}) };
})));

const ZONES = (list) => list.map((n) => `External zone ${n}`);
export default armOrgan({
  name: 'XK-5', family: 'hammond-xk5', model: 0x22, packets: { now: 21, memory: 4373 }, inside: { from: 0x30e, size: 0x540 - 0x30e }, memory: true, memoryTime: '4 minutes', writeTime: '7 minutes', memorySeconds: 230, nameLength: 10, sequence: 2, sets, stored, setNameLength: 10, setNames: { cabinet: [3, 0, 0], pipes: [0x40, 0, 0], sub: [0x50, 0, 0] },
  tables: {
    GROUPS: SECTIONS.map(([section, rows], i) => [i, NOW, null, null, section, rows]), LISTS: [...LISTS, ...MORE], CUSTOM, effects: EFFECTS.xk5, bias: true, readOnly: new Set(['4e5', '4f8', '4e9']),
    help: { 224: 'When the contacts of a key close, earlier or later', 225: 'Higher: the contacts bounce less', 240: 'On: the percussion waits until all keys are up', 243: "On: the 1' drawbar is silent while percussion is on", 244: 'On an old organ the drawbars get softer with percussion', '28d': 'What the expression pedal changes', '27c': 'On: the sound goes past the Leslie', '2a0': 'Which tubes the sound goes through: X7 is the 12AX7, U7 the 12AU7', '4e8': 'The numbers of the Leslie values the unit sends: its own, or those of a Leslie of the 21 series. The unit sets this when a Leslie is connected.' },
  },
  ids: { device: '4f8', receive: '4e9', program: null, regi: null, midiIn: '4e5', individual: null, rx: ['4f5', '4f6', '4f7'], tx: '4f2' },
  pages: [{
    key: 'patch', title: 'Upper patch', icon: '♫', label: 'Upper patch', what: 'patch', from: 0x214, size: 0x9c, nameAt: 0, nameTo: [1, 0, 0], category: 'organ', named: true, note: 'The upper part that plays now, with the effects: changes are heard at once.',
    groups: g('Drawbars upper', 'Organ upper', 'Percussion', 'Vibrato and Leslie', 'Tubes and transformer', 'Overdrive', 'Effect', 'Equalizer', 'Reverb', 'Split and glide', ...ZONES([1, 2, 3])),
    tabs: [
      ['drawbars', 'Drawbars', ['Drawbars upper', 'Organ upper']], ['perc', 'Percussion', ['Percussion']], ['vibrato', 'Vibrato & Leslie', ['Vibrato and Leslie']], ['effects', 'Overdrive & effect', ['Tubes and transformer', 'Overdrive', 'Effect']],
      ['eq', 'Equalizer & reverb', ['Equalizer', 'Reverb']], ['keys', 'Split & glide', ['Split and glide']], ['zones', 'External zones', ZONES([1, 2, 3])],
    ],
    common: { bars: 0x22f, drive: ['28a', '28c'], fx1: ['28e', '28f'], fxAll: true, leslie: ['27c', '27e'], vibrato: ['280'], reverb: ['2a8', '2a9', '2aa', '2ab'], tone: ['298', '29a'] },
  }, {
    key: 'lower', title: 'Lower patch', icon: '♬', label: 'Lower and pedal patch', what: 'patch', from: 0x2b0, size: 0x5e, nameAt: 0, nameTo: [1, 0, 1], category: 'organ', named: true, note: 'The lower part and the pedal that play now: changes are heard at once.',
    groups: g('Drawbars lower', 'Organ lower', 'Drawbars pedal', 'Pedal', 'Pedal to lower', ...ZONES([4, 5, 6])),
    tabs: [['drawbars', 'Lower', ['Drawbars lower', 'Organ lower']], ['pedal', 'Pedal', ['Drawbars pedal', 'Pedal', 'Pedal to lower']], ['zones', 'External zones', ZONES([4, 5, 6])]],
    common: { bars: 0x2bf, vibrato: ['2be'] },
  }],
  settingsGroups: g('Tune', 'Expression', 'Master equalizer', 'Unit', 'Foot switch and buttons', 'Display', 'Favorites', 'MIDI', 'MIDI channels', 'Assignable drawbars: zone', 'Assignable drawbars: controller'),
  moreSettings: favorites,
  settingsTabs: [['tune', 'Tune & sound', ['Tune', 'Master equalizer', 'Expression']], ['pedals', 'Pedals & buttons', ['Foot switch and buttons', 'Display']], ['midi', 'MIDI', ['MIDI', 'MIDI channels', 'Unit', 'Assignable drawbars: zone', 'Assignable drawbars: controller']], ['favorites', 'Favorites', ['Favorites', ...KEYS.map((k) => `Favorites: bank ${k}`)]]],
  loads: { at: 0x466, items: ['Drawbar registration', 'Split and glide', 'External zones', 'Tubes, overdrive, effect, equalizer', 'Vibrato and Leslie', 'Organ sound', 'Reverb', 'Pedal with lower', 'Percussion'], banks: KEYS.map((k) => `Bank ${k}`), note: 'Off: this part stays as it is when a preset key of the bank is pressed. A patch chosen here always comes whole.' },
  settingsInfo: { MIDI: { note: 'MIDI IN, Device ID and Rx dump are set on the unit: MIDI pages of the menu.' }, 'Favorites: bank C': { note: 'What each preset key brings when Use favorites is on.' } },
  slotLabel: 'Patches', programs: [{ page: 'patch', part: 0, bank: 0, label: 'User', nameAt: 0x214, range: [0x214, 0x2b0] }, { page: 'patch', part: 0, bank: 1, label: 'Factory', nameAt: 0x214, range: [0x214, 0x2b0] }, { page: 'lower', part: 1, bank: 0, label: 'User', nameAt: 0x2b0, range: [0x2b0, 0x30e] }, { page: 'lower', part: 1, bank: 1, label: 'Factory', nameAt: 0x2b0, range: [0x2b0, 0x30e] }],
  tag: (x, i) => `${x.bank ? 'F' : 'U'}${String(i).padStart(2, '0')}`,
  programSetup: 'For this the unit must take program changes: set MIDI IN to SEQUENCE (MIDI pages of its menu), and on the Settings page here the receive channel to 1-16.',
  receiveOff: 'The unit refused it: set RECEIVE DUMP to ON (MIDI pages of its menu, SYSTEM EXCLUSIVE MESSAGE).',
  barsCc: { 80: 0x22f, 81: 0x2bf, 82: 0x2fa },
  brings: new Set(['28f', '2a0', '222']),
  start: {
    336: 440, 338: 0, '4f2': 0, '4f3': 1, '4f4': 2, '4f5': 0, '4f6': 1, '4f7': 2, '4f8': 16, '4e5': 2, '4e6': 1, '4e7': 1, '4e9': 1, '4ea': 1, '4eb': 1, '4ec': 1, '4ed': 1, '4ee': 1, '4d0': 1, 319: 6, '31a': 21, '31b': 11, '31e': 1, '31f': 2, 320: 1, 321: 1, 322: 1, 323: 1, 324: 7, 325: 4, 326: 9, 327: 9, 328: 9, 329: 7, 332: 1, 333: 3, 334: 2,
    225: 20, 226: 12, 227: 43, 228: 0, 221: 2, '23c': 22, '23d': 44, '23e': 5, '23f': 13, 240: 1, 243: 1, 244: 0, 247: 59, 249: 2, '24a': 14, 281: 5, 283: 2, 284: 63, 285: 44, 298: 9, 299: 9, '29a': 9, '29b': 7, '29c': 5, '29d': 4, '29e': 9, '29f': 100, '2a0': 0, '2a1': 32, '2a2': 64, '2a3': 10, '2a4': 32, '2a5': 100, '2a6': 32, '2a7': 0, '2a9': 3, '2aa': 24, '2ab': 60, '2bd': 2, '2ca': 59, '2f5': 1, '2f6': 5, '2f8': 1, '2f9': 0,
    '24c': 0, '25c': 1, '26c': 2, '2ce': 0, '2de': 1, '2fe': 0,
  },
  first: { '22f': 8, 230: 8, 231: 8, '2c1': 8, '2fa': 6, 280: 0 },
  demo: [['Three Bars', { '22f': 8, 230: 8, 231: 8, '2c1': 8, '2fa': 6 }], ['Full Organ', { ...Object.fromEntries(upTo(9).map((i) => [(0x22f + i).toString(16), 8])), '27e': 1 }], ['Soft Perc.', { '22f': 8, 230: 6, 231: 8, 238: 1, '23b': 1, 280: 1 }], ['Dirty', { '22f': 8, 231: 8, 232: 5, '28a': 1, '28c': 80 }], ['Flutes', { 231: 8, 232: 6, 237: 3, '2a8': 1 }]],
  unitSetup: [
    { name: 'DEVICE ID', value: '17 (one more than the number here)', required: true, where: 'MIDI pages of the menu, SYSTEM EXCLUSIVE MESSAGE', need: 'everything but notes and controllers.' },
    { name: 'RECEIVE DUMP', value: 'ON', required: true, where: 'MIDI pages of the menu, SYSTEM EXCLUSIVE MESSAGE', need: 'storing, Send, and settings without a message of their own.' },
    { name: 'MIDI IN', value: 'SEQUENCE', where: 'MIDI pages of the menu, MASTER', need: 'Play, Edit and reading names.' },
    { name: 'NRPN', value: 'ON', where: 'MIDI pages of the menu, MASTER, or the Settings page here', need: 'seeing panel changes here.' },
    { name: 'DRAWBAR REGISTRATION', value: 'ON', where: 'MIDI pages of the menu, MASTER, or the Settings page here', need: 'seeing the drawbars move here.' },
  ],
  panelDump: { text: 'On the unit: MIDI pages of the menu, TEMPORARY DUMP or ALL DUMP, then ENTER.', quiet: 3000 },
  coverage: 'Edits what plays: upper patch, lower and pedal patch with drawbars, percussion, vibrato, Leslie, tubes, overdrive, effect, equalizer, reverb and external zones, and the settings with the favorites; sends every value of the custom cabinet, tone wheels, matrix, leakage, contacts, pipes and sub drawbars, and shows the stored sets; stores patches; whole memory in and out. Checked with the message handlers of its own program 1.502 in an emulator, not on hardware.',
  midiNotes: ['Bank 0 with program 1-100: user patches; bank 1: factory patches; the upper part on the upper channel, lower and pedal on the lower channel.', 'The drawbars also travel as controllers 80 (upper), 81 (lower) and 82 (pedal).'],
});
