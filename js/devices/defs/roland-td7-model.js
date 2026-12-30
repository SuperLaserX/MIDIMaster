// Roland TD-7 (1992): its addresses, settings and first values, from the MIDI implementation (p. 158-163) and the text of its owner's manual.
// Messages: roland-td-early-model.js; names: roland-td7-data.js; docs/devices/roland-td-7.md. No DOM.
//   00 pp 00 xx  patch pp     00 pp tt xx  its triggers (tt 01-12h)     00 pp nn xx  its notes (nn 23-5Dh)     01 ii ii xx  instrument
//   02 00 gg xx  performance section     03 00 00 xx  system     04 00 cc xx  chain     05 ...  sequencer (not described)
import { tdModel, instruments, upTo, options, ONOFF, centre, from1, tenths, one, noteText, nameText, wideRuns } from './roland-td-early-model.js';
import { GROUPS, INSTS, OFF, WAVES, hasNuance } from './roland-td7-data.js';

export { OFF, upTo, noteText };
export const PATCHES = 32, INSTRUMENTS = 512, CHAINS = 8, NAME = 6;
export const I = instruments(INSTS, GROUPS, OFF);
const LEVEL = { min: 0, max: 15 }, plus = (v) => (v > 0 ? `+${v}` : String(v));
const NOTE_LIST = upTo(59).map((i) => [35 + i, noteText(35 + i)]), NOTE_OFF = [...NOTE_LIST, [127, 'OFF']];
/** A signed value of 7-bit bytes in two's complement, shown times `step`. */
const signedBytes = (at, bits, limit, step) => ({
  size: bits > 7 ? 2 : 1, min: -limit, max: limit, control: 'text', format: (v) => plus(v * step), parse: (t) => Math.round(Number(t) / step),
  get: (d) => { const v = bits > 7 ? (d[at] << 7) | d[at + 1] : d[at], full = 1 << bits; return v >= full / 2 ? v - full : v; },
  set: (d, v) => { const u = v & ((1 << bits) - 1); if (bits > 7) { d[at] = u >> 7; d[at + 1] = u & 127; } else d[at] = u; },
});
export const instAt = (d, at) => (d[at] << 7) | d[at + 1], putInst = (d, at, n) => { d[at] = n >> 7; d[at + 1] = n & 127; };
const voice = (key, at, group, section) => I.voice(key, at, group, section, { size: 2, get: (d) => instAt(d, at), set: (d, n) => putInst(d, at, n) });
const wideTime = (label, at, group) => one(`c${at}`, label, at, group, 'fx', { nibbles: 2, min: 1, max: 225, control: 'text', format: (v) => `${2 * v}ms`, parse: (t) => Math.round(parseFloat(t) / 2) });

// ---------------------------------------------------------------- a patch: common, triggers, notes
export const TRIGGERS = upTo(18).map((i) => ({ at: 47 + i * 11, label: `${(i >> 1) + 1} ${i % 2 ? 'RIM' : 'HEAD'}`, unit: `${i % 2 ? 'R' : 'T'}${(i >> 1) + 1}`, input: i >> 1 }));
export const NOTES = upTo(59).map((i) => ({ note: 35 + i, at: 47 + 18 * 11 + i * 8 }));
export const SEQUENCES = [[0, 'OFF'], ...upTo(48).map((i) => [i + 1, i < 24 ? `User ${i + 1}` : `Preset ${i + 1}`])];
const CURVES = options('Norm1|Norm2|Norm3|Norm4|Fix32|Fix64|Fix96|Fix127'), GATE = tenths(1, 40, 's');
const common = (key, label, at, group, section, more) => one(key, label, at, group, section, more);
export const COMMON_PARAMS = [
  common('pc', 'Program change', 0, 'Patch', 'patch', { options: upTo(128).map((v) => [v, String(v + 1)]), help: 'The program number that selects this patch, and that the patch sends' }),
  common('pcOff', 'Program change use', 1, 'Patch', 'patch', { options: options('ON|OFF') }),
  ...upTo(3).flatMap((i) => voice(`pfm${i}`, 8 + 2 * i, `Performance sound ${i + 1}`, 'patch')),
  common('fx1', 'Type', 0x0e, 'Effect 1', 'fx', { options: options('HALL|ROOM|PLATE|DELAY'), help: 'Each type keeps its own values below' }),
  ...['Hall', 'Room', 'Plate'].flatMap((n, i) => [['Out level', {}], ['Reverb time', {}], ['Pre LPF', { help: 'Higher: fewer high tones go into the reverb' }]].map(([l, m], j) => common(`c${0x0f + 3 * i + j}`, l, 0x0f + 3 * i + j, n, 'fx', { ...LEVEL, ...m }))),
  common('c24', 'Out level', 0x18, 'Delay', 'fx', LEVEL), wideTime('Time L', 0x19, 'Delay'), wideTime('Time R', 0x1b, 'Delay'), common('c29', 'Pre LPF', 0x1d, 'Delay', 'fx', LEVEL), common('c30', 'Feedback', 0x1e, 'Delay', 'fx', LEVEL),
  common('fx2', 'Type', 0x1f, 'Effect 2', 'fx', { options: options('CHORUS|FLANGER'), help: 'Each type keeps its own values below' }),
  common('c32', 'Out level', 0x20, 'Chorus', 'fx', LEVEL), common('c33', 'Rate', 0x21, 'Chorus', 'fx', { min: 0, max: 31 }), common('c34', 'Depth', 0x22, 'Chorus', 'fx', LEVEL),
  common('c35', 'Out level', 0x23, 'Flanger', 'fx', LEVEL), common('c36', 'Rate', 0x24, 'Flanger', 'fx', { min: 0, max: 31 }), common('c37', 'Feedback', 0x25, 'Flanger', 'fx', LEVEL), common('c38', 'Depth', 0x26, 'Flanger', 'fx', LEVEL), common('c39', 'Delay time', 0x27, 'Flanger', 'fx', { min: 0, max: 31, help: '0 to 31 is about 1 to 30 ms' }),
  common('c40', 'Control mode', 0x28, 'Hi-hat pedal', 'patch', { options: options('OFF|Decay -W|Decay -N|Decay +N|Decay +W|Pitch -W|Pitch -N|Pitch +N|Pitch +W|Nuance|HiHat 1|HiHat 2'), help: 'What the pedal changes. W: wide, N: narrow. HiHat 1: from Sound 1 (open) to Sound 2 (closed). HiHat 2: another note when the pedal is down' }),
  common('c41', 'Assign', 0x29, 'Hi-hat pedal', 'patch', { options: [[0, 'ALL'], ...upTo(9).map((i) => [i + 1, `Trigger ${i + 1}`])], help: 'The input whose sound the pedal changes' }),
  common('c42', 'Pedal curve', 0x2a, 'Hi-hat pedal', 'patch', from1(4)), common('c43', 'Note', 0x2b, 'Hi-hat pedal', 'patch', { options: NOTE_OFF, help: 'The note that the pedal plays when it goes down' }),
  common('c44', 'Gate time', 0x2c, 'Hi-hat pedal', 'patch', GATE), common('c45', 'Velocity curve', 0x2d, 'Hi-hat pedal', 'patch', { options: CURVES }), common('c46', 'Sequence', 0x2e, 'Hi-hat pedal', 'patch', { options: SEQUENCES, help: 'The pedal starts this pattern' }),
];
const TRIG_ROWS = [
  ['Note', { options: NOTE_OFF, help: 'The note this input plays' }], ['Gate time', GATE], ['Crosstalk group', { options: [[0, 'OFF'], ...upTo(4).map((i) => [i + 1, String(i + 1)])], help: 'Inputs of the same group do not set each other off' }],
  ['Velocity curve', { options: CURVES }], ['Max dynamic', { ...from1(16), help: 'The hit that gives the highest velocity' }], ['Min dynamic', { ...from1(16), help: 'The hit that gives the lowest velocity' }],
  ['Min velocity', { options: upTo(16).map((v) => [v, String(v + 1)]), help: 'The velocity of the softest hit: 16 steps from 1 to 64' }], ['Mask time', { options: upTo(32).map((v) => [v, `${4 * v}ms`]), help: 'No second hit in this time' }],
  ['Threshold', { ...from1(16), help: 'Softer hits are ignored' }], ['Choke', { options: ONOFF, help: 'A grip on the edge of the pad stops the sound' }], ['Sequence', { options: SEQUENCES, help: 'A hit starts this pattern' }],
];
export const LAYERS = options('OFF|Velo Mix|Velo Sw 1|Velo Sw 2|Velo Cross 1|Velo Cross 2');
const noteParams = ({ note, at }) => {
  const g = `Note ${noteText(note)}`, k = `n${note}`;
  return [
    ...voice(`${k}.a`, at + 3, g, 'notes').map((p) => ({ ...p, label: p.label === 'Group' ? 'Group 1' : 'Sound 1' })), one(`${k}.ap`, 'Pitch 1', at + 2, g, 'notes', { ...signedBytes(at + 2, 7, 48, 100), help: 'In cents: 100 is a semitone' }),
    ...voice(`${k}.b`, at + 6, g, 'notes').map((p) => ({ ...p, label: p.label === 'Group' ? 'Group 2' : 'Sound 2' })), one(`${k}.bp`, 'Pitch 2', at + 5, g, 'notes', { ...signedBytes(at + 5, 7, 48, 100), help: 'In cents: 100 is a semitone' }),
    one(`${k}.l`, 'Layer', at, g, 'notes', { options: LAYERS, help: 'How the velocity brings in Sound 2. OFF: Sound 1 alone' }), one(`${k}.v`, 'Layer value', at + 1, g, 'notes', { ...from1(8), help: 'The velocity at which it does so' }),
  ];
};
export const PATCH_PARAMS = [
  ...COMMON_PARAMS, ...NOTES.flatMap(noteParams),
  ...TRIGGERS.flatMap((t, i) => TRIG_ROWS.map(([label, more], j) => one(`t${i}.${j}`, label, t.at + j, t.label, 'trig', more))),
];
const KEYS = new Map(PATCH_PARAMS.map((p) => [p.key, p]));
export const param = (key) => KEYS.get(key) ?? null;
export const patchName = nameText(2, NAME);

// ---------------------------------------------------------------- an instrument
export const PAN = [...upTo(7).map((i) => `L${7 - i}`), 'C', ...upTo(7).map((i) => `R${i + 1}`), 'RND'].map((t, i) => [i, t]);
export const EXT = { K: 'kick', S: 'snare', T: 'tom', H: 'hi-hat', C: 'cymbal', P: 'percussion', M: 'mallets', E: 'effect', B: 'bass' };
const inst = (key, label, at, group, more) => one(key, label, at, group, 'inst', more);
export const INST_PARAMS = [
  inst('ext', 'Extension', 5, 'Sound', { options: upTo(26).map((i) => { const c = String.fromCharCode(65 + i); return [65 + i, EXT[c] ? `${c} ${EXT[c]}` : c]; }), help: 'The letter after the full stop of the name: the kind of sound' }),
  inst('wave', 'Waveform', 6, 'Sound', { nibbles: 2, min: 0, max: 255, options: WAVES.map((t, i) => [i, t]), control: 'list', relayout: true }),
  inst('pitch', 'Pitch', 10, 'Sound', { ...signedBytes(10, 10, 480, 10), help: 'In cents: 100 is a semitone' }), inst('decay', 'Decay', 12, 'Sound', centre(0, 62, 31)),
  inst('nuance', 'Nuance', 14, 'Sound', { ...centre(0, 14, 7), help: 'Drums: lower is nearer the rim. Cymbals: lower is nearer the edge. Mallets: higher is a softer mallet', dynamic: (d) => (hasNuance((d[6] << 4) | d[7]) ? { disabled: false } : { disabled: true, help: 'No effect on this waveform' }) }),
  inst('bril', 'Brilliance', 15, 'Sound', LEVEL), inst('damp', 'Attack damp', 16, 'Sound', { ...LEVEL, help: 'Higher: a softer attack' }),
  inst('bend', 'Dynamic pitch bend', 18, 'Pitch bend', { min: -7, max: 7, format: plus, get: (d) => (d[18] > 7 ? d[18] - 16 : d[18]), set: (d, v) => { d[18] = v & 15; }, help: 'How far a hard hit bends the pitch' }), inst('time', 'Bend time', 17, 'Pitch bend', { min: 0, max: 31 }),
  inst('poly', 'Polyphony', 8, 'Voices', { options: options('Poly|Mono'), help: 'Mono: a new hit stops the one before' }), inst('group', 'Assign group', 9, 'Voices', { options: [[0, 'OFF'], ...upTo(31).map((i) => [i + 1, `Exc ${i + 1}`])], help: 'Instruments of the same group stop each other, as an open and a closed hi-hat' }),
  inst('level', 'Out level', 21, 'Output', LEVEL), inst('pan', 'Panning', 13, 'Output', { options: PAN, help: 'RND: another place at each hit' }), inst('send1', 'Send 1', 20, 'Output', { ...LEVEL, help: 'To Effect 1, or the output INDIVIDUAL 1 (System)' }), inst('send2', 'Send 2', 19, 'Output', { ...LEVEL, help: 'To Effect 2, or the output INDIVIDUAL 2 (System)' }),
];
export const instName = nameText(0, 5);
/** As the unit shows it: five characters, a full stop, the extension. */
export const instLabel = (d) => `${instName.get(d) || '(no name)'}.${String.fromCharCode(d[5])}`;

// ---------------------------------------------------------------- performance sections, system, chains
const PFM_CONTROL = options('OFF|Decay -W|Decay -N|Decay +N|Decay +W|Pitch -W|Pitch -N|Pitch +N|Pitch +W|Nuance'), FOLLOW = options('-2|-1|-1/2|-1/4|-1/8|0|+1/8|+1/4|+1/2|+1|+2');
export const PFM_PARAMS = upTo(3).flatMap((g) => {
  const p = (i, label, more) => one(`g${g}.${i}`, label, g * 10 + i, `Performance section ${g + 1}`, 'pfm', more);
  return [
    p(0, 'Low note', { options: NOTE_LIST }), p(1, 'High note', { options: NOTE_LIST }), p(3, 'Level', LEVEL), p(2, 'Control mode', { options: PFM_CONTROL, help: 'What the control change (System) changes. W: wide, N: narrow' }),
    p(4, 'Follow: note', { options: NOTE_LIST, help: 'The note at which key follow changes nothing' }), p(5, 'Follow: pitch', { ...signedBytes(g * 10 + 5, 8, 99, 10), help: 'Cents for each key: +100 is a normal scale' }),
    p(7, 'Follow: decay', { min: -7, max: 7, format: plus, get: (d) => (d[g * 10 + 7] > 7 ? d[g * 10 + 7] - 16 : d[g * 10 + 7]), set: (d, v) => { d[g * 10 + 7] = v & 15; } }), p(8, 'Follow: nuance', { options: FOLLOW }), p(9, 'Follow: pan', { options: FOLLOW }),
  ];
});
const CH = upTo(16).map((i) => [i, `CH ${i + 1}`]), CH_OFF = [...CH, [127, 'OFF']], sys = (at, label, group, more) => one(`s${at}`, label, at, group, 'sys', more);
export const INST_CH = 1, CTRL_CH = 5, PC_RX = 12;
export const SYSTEM_PARAMS = [
  sys(0, 'Triggers send', 'MIDI channels', { options: CH }), sys(1, 'Instrument section', 'MIDI channels', { options: CH }), ...upTo(3).map((i) => sys(2 + i, `Performance section ${i + 1}`, 'MIDI channels', { options: CH_OFF })), sys(5, 'Patch control', 'MIDI channels', { options: CH, help: 'Program changes come and go on this channel' }),
  sys(12, 'Program change in', 'MIDI switches', { options: ONOFF }), sys(13, 'Program change out', 'MIDI switches', { options: ONOFF }), sys(14, 'Note off in', 'MIDI switches', { options: ONOFF, help: 'ON: the end of a note stops the sound' }), sys(18, 'Volume in', 'MIDI switches', { options: ONOFF }), sys(19, 'Pan in', 'MIDI switches', { options: ONOFF }), sys(20, 'Hold in', 'MIDI switches', { options: ONOFF }), sys(22, 'Aftertouch', 'MIDI switches', { options: ONOFF, help: 'In and out: chokes' }),
  sys(16, 'MIDI OUT', 'MIDI switches', { options: ONOFF, help: 'OFF: the pads and patch changes send nothing. Dumps still go out' }), sys(15, 'MIDI mix', 'MIDI switches', { options: ONOFF, help: 'ON: what comes in goes out again' }), sys(21, 'Local control', 'MIDI switches', { options: ONOFF, help: 'OFF: the pads send notes but do not play the sounds' }),
  sys(17, 'Interface mode', 'MIDI', { options: options('STANDARD|MIDI-SOUND|TRIG-MIDI'), help: 'MIDI-SOUND: only a sound module. TRIG-MIDI: only a trigger converter' }), sys(6, 'Control change', 'MIDI', { options: options('FOOT (4)|MODU (1)|HOLD (64)|GNL1 (16)|GNL2 (17)'), help: 'The controller of the hi-hat pedal' }), sys(8, 'Pitch bend range', 'MIDI', { options: [[0, 'OFF'], ...upTo(12).map((i) => [i + 1, String(i + 1)])], help: 'In semitones' }),
  sys(7, 'Instrument section level', 'Sound', LEVEL), sys(10, 'Send 1 goes to', 'Sound', { options: options('OFF|EFFECT 1|INDIVIDUAL 1') }), sys(11, 'Send 2 goes to', 'Sound', { options: options('OFF|EFFECT 2|INDIVIDUAL 2') }), sys(9, 'Footswitch', 'Sound', { options: options('Mode 1|Mode 2|S on S') }),
];
const PATCH_LIST = upTo(PATCHES).map((i) => [i, String(i + 1)]);
export const CHAIN_PARAMS = upTo(CHAINS).flatMap((c) => [
  one(`c${c}.n`, 'Steps', c * 17, `Chain ${c + 1}`, 'chain', from1(16)),
  ...upTo(16).map((s) => one(`c${c}.${s}`, `Step ${s + 1}`, c * 17 + 1 + s, `Chain ${c + 1}`, 'chain', { options: PATCH_LIST, dynamic: (d) => (s > d[c * 17] ? { disabled: true, help: 'After the last step' } : { disabled: false }) })),
]);

// ---------------------------------------------------------------- objects
const pair = (at) => [at, 2];
export const M = tdModel({
  name: 'TD-7', model: [0x58],
  objects: {
    patch: {
      count: PATCHES, word: 'patch', runs: [[2, NAME], ...wideRuns(COMMON_PARAMS), ...[8, 10, 12].map(pair), ...NOTES.flatMap(({ at }) => [pair(at + 3), pair(at + 6)])],
      blocks: (n) => [[[0, n, 0], 47], ...TRIGGERS.map((_, i) => [[0, n, i + 1], 11]), ...NOTES.map(({ note }) => [[0, n, note], 8])],
    },
    inst: { count: INSTRUMENTS, word: 'instrument', runs: [[0, 6], [6, 2], [10, 2]], blocks: (n) => [[[1, n >> 7, n & 127], 22]] },
    pfm: { count: 1, word: 'performance sections', runs: upTo(3).map((g) => pair(g * 10 + 5)), blocks: () => upTo(3).map((g) => [[2, 0, g], 10]) },
    setup: { count: 1, word: 'system', blocks: () => [[[3, 0, 0], 23]] },
    chain: { count: 1, word: 'patch chains', blocks: () => upTo(CHAINS).map((c) => [[4, 0, c], 17]) },
  },
});

// ---------------------------------------------------------------- first values: our own, not the unit's
const first = (g, i = 0) => GROUPS.find(([t]) => t === g)[1] + i, named = (t) => Math.max(0, INSTS.indexOf(t));
const GM = [[[35, 36], 'acoustic kick'], [[37], 'acoustic rim shot snare'], [[38, 40], 'acoustic snare'], [[54], 'tambourine 1'], [[56], 'cowbell high']];
export function forNote(note) {
  const g = GM.find(([n]) => n.includes(note)); if (g) return named(g[1]);
  if ([42, 44, 46].includes(note)) return first('HI-HAT');
  if ([41, 43, 45, 47, 48, 50].includes(note)) return first('TOM', [50, 48, 47, 45, 43, 41].indexOf(note) >> 1);
  if ([49, 51, 52, 53, 55, 57, 59].includes(note)) return first('CYMBAL');
  return first('PERCUSSION', Math.max(0, note - 60) % 40);
}
const HEADS = [[36, 35], [38, 40], [42, 46], [50, 49], [48, 52], [45, 47], [43, 41], [51, 53], [49, 57]];
export function firstPatch() {
  const d = new Uint8Array(M.objects.patch.size); patchName.put(d, 'INIT');
  for (const at of [8, 10, 12]) putInst(d, at, OFF);
  d.set([0, 10, 8, 0, 10, 8, 0, 10, 8, 0, 8, 6, 4, 6, 4, 0, 6, 0, 8, 8, 8, 8, 8, 4, 8, 15, 10, 3, 0, 44, 5, 0, 0], 0x0e);
  TRIGGERS.forEach((t, i) => d.set([HEADS[t.input][i & 1], 5, 0, 0, 11, 2, 0, 10, 2, 0, 0], t.at));
  for (const { note, at } of NOTES) { putInst(d, at + 3, forNote(note)); putInst(d, at + 6, OFF); }
  return d;
}
export function firstInst() { const d = new Uint8Array(22); d.set([...'INIT '].map((c) => c.charCodeAt(0)), 0); d.set([75, 0, 0, 0, 0, 0, 0, 31, 7, 7, 0, 0, 0, 0, 0, 5, 12], 5); return d; }
export const firstPfm = () => Uint8Array.from(upTo(3).flatMap(() => [35, 93, 0, 12, 60, 0, 10, 0, 5, 5]));
export const firstSystem = () => Uint8Array.from([9, 9, 10, 11, 12, 9, 0, 15, 0, 0, 1, 1, 1, 1, 0, 0, 1, 0, 0, 0, 0, 1, 1]);
export const firstChain = () => Uint8Array.from(upTo(CHAINS).flatMap(() => [15, ...upTo(16)]));
