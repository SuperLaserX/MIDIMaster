// Roland TR-1000, from Roland's documents only: the MIDI Implementation Chart 1.50, the Reference Manual, the Owner's Manual and the guide
// of the TR-1000 APP. docs/devices/roland-tr1000.md. Its program is not used.
//
// The chart says that the unit has no System Exclusive. Over MIDI it takes and sends controllers for the knobs, notes for the instruments,
// program changes for patterns and kits, clock, start, stop and continue. Nothing can be asked.
import { table, controlObject, wholeTranslator, airDef, list, get, upTo, channelOf } from './roland-air-control.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { padsPage } from './roland-tr1000-pads.js';

const UNIT = 'TR-1000';
/** The instruments in the order of the panel: [key, name, note, note of layer A, note of layer B or the alternate sound, first channel in Each Track Ch.] */
const INSTS = [
  ['BD', 'BASS DRUM', 36, 35, 99, 1], ['SD', 'SNARE DRUM', 38, 40, 104, 3], ['LT', 'LOW TOM', 43, 41, 105, 5], ['HT', 'HIGH TOM', 50, 48, 112, 7],
  ['RS', 'RIM SHOT', 37, null, 56, 9], ['HC', 'HAND CLAP', 39, null, 54, 10], ['CH', 'CLOSED HIHAT', 42, null, 44, 11], ['OH', 'OPEN HIHAT', 46, null, 58, 12], ['CC', 'CRASH CYMBAL', 49, null, 61, 13], ['RC', 'RIDE CYMBAL', 51, null, 63, 14],
  ['TRG', 'TRIGGER OUT', 84, null, null, 15],
];
const instOf = new Map(INSTS.map((x) => [x[0], x])), layered = (x) => x[3] !== null;

// ------------------------------------------------------------------ the knobs
const HELP = {
  TUNE: 'The tuning or pitch.', DECAY: 'How long it sounds.', MIX: 'The balance of the layers A and B.', LEVEL: 'The level fader.', CTRL: 'What [KNOB ASSIGN] gives this knob.', CTRL1: 'What [KNOB ASSIGN] gives this knob.', CTRL2: 'What [KNOB ASSIGN] gives this knob.', CTRL3: 'What [KNOB ASSIGN] gives this knob.',
};
/** [instrument, first controllers] : the numbers of the chart, knob by knob. */
const PART_CC = {
  BD: [22, 23, 24, 25, 26, 27, 28], SD: [29, 30, 31, 46, 47, 48, 49], LT: [50, 51, 52, 53, 54, 55, 56], HT: [57, 58, 59, 60, 61, 62, 63],
  RS: [80, 81, 82, 83], HC: [84, 85, 86, 87], CH: [102, 103, 104, 105], OH: [106, 107, 108, 109], CC: [110, 111, 112, 113], RC: [114, 115, 116, 117],
};
const knobsOf = (n) => (n === 7 ? ['TUNE', 'DECAY', 'MIX', 'CTRL1', 'CTRL2', 'CTRL3', 'LEVEL'] : ['TUNE', 'DECAY', 'CTRL', 'LEVEL']);
const groupOf = (key) => `${key} ${instOf.get(key)[1]}`, switched = { ...list('OFF', 'ON') };
const KNOBS = table([
  ['morph', 'MORPH', 'MORPH', 127, 0, 'The slider. It works while [MORPH] is on.', { cc: 89, control: 'fader' }],
  ['extin', 'EXT IN', 'EXT IN', 127, 0, 'The input level of the EXTERNAL IN jacks.', { cc: 9 }],
  ['revLevel', 'LEVEL', 'REVERB', 127, 0, 'The reverb volume.', { cc: 91 }], ['revTime', 'TIME', 'REVERB', 127, 64, 'The reverb time.', { cc: 90 }],
  ['dlyLevel', 'LEVEL', 'DELAY', 127, 0, 'The delay volume.', { cc: 12 }], ['dlyTime', 'TIME', 'DELAY', 127, 64, 'The delay time.', { cc: 13 }], ['dlyFeedback', 'FEEDBACK', 'DELAY', 127, 0, 'The delay that goes back to the input.', { cc: 14 }],
  ['mfxOn', 'ON', 'MASTER FX', switched, 0, 'The master effect on or off.', { cc: 15, how: 'switch', control: 'switch' }], ...[1, 2, 3].map((n) => [`mfx${n}`, `CTRL ${n}`, 'MASTER FX', 127, 64, 'Moves the master effect. What it does depends on its type.', { cc: 15 + n }]),
  ['afxOn', 'ON', 'ANALOG FX', switched, 0, 'The analog effect on or off.', { cc: 19, how: 'switch', control: 'switch' }], ['afxFilter', 'FILTER', 'ANALOG FX', 127, 127, 'The cutoff of the filter.', { cc: 20 }], ['afxDrive', 'DRIVE', 'ANALOG FX', 127, 0, 'The distortion.', { cc: 21 }],
  ...Object.entries(PART_CC).flatMap(([key, ccs]) => knobsOf(ccs.length).map((k, i) => [`${key.toLowerCase()}${k}`, k.replace(/(\d)/, ' $1'), groupOf(key), 127, k === 'LEVEL' ? 100 : 64, HELP[k], { cc: ccs[i], ...(k === 'LEVEL' ? { control: 'fader' } : {}) }])),
]);
const PARTS = Object.keys(PART_CC).map(groupOf), FX = ['REVERB', 'DELAY', 'MASTER FX', 'ANALOG FX'], REST = ['MORPH', 'EXT IN'];
const knobs = controlObject(UNIT, KNOBS, {
  key: 'knobs', page: 'Knobs', icon: '◆', label: 'Knobs', layout: [...PARTS, ...FX, ...REST].map((group) => ({ group })), groupInfo: Object.fromEntries(PARTS.map((g) => [g, { envelope: false }])),
  note: `The knobs of the ${UNIT} move this page too. The unit cannot send the positions it has now.`,
  generator: { exclude: REST, parts: [...PARTS, ...FX].map((g) => ({ key: g, label: g, groups: [g] })) }, ...wholeTranslator('roland-tr1000', 'kit', () => KNOBS.init(), 'TR-1000 knobs'),
});

// ------------------------------------------------------------------ patterns and kits
const patternName = (v) => `${(v >> 4) + 1}-${String((v & 15) + 1).padStart(2, '0')}`, kitName = (v) => String(v + 1).padStart(3, '0');
const program = (key, label, name, help) => [key, label, 'Select', { options: [[0, '-'], ...upTo(128).map((i) => [i + 1, name(i)])] }, 0, help, { control: 'select', generator: false, noRandom: true }];
const SELECT = table([
  program('pattern', 'Pattern', patternName, 'Bank and pattern. The kit can change with it'), program('kit', 'Kit', kitName, 'Changes the kit alone'),
  ['kitch', 'Kit Ch.', 'Select', { options: upTo(16).map((i) => [i, String(i + 1)]) }, 0, 'As Kit Ch. on the unit. It is not sent', { generator: false, noRandom: true }],
]);
const kitChannel = (d) => get(SELECT, d, 'kitch');
const channelFor = (key, d, ctx) => (key === 'pattern' ? channelOf(ctx) : kitChannel(d));
const choose = (key, d, ctx) => { const v = get(SELECT, d, key); return v ? [0xc0 | channelFor(key, d, ctx), v - 1] : []; };
const again = (key) => ({ label: `Select ${key}`, title: `Sends the ${key} that the page shows once more`, run: async (api) => { const m = choose(key, api.data, api.ctx); if (m.length) await api.send(m); else api.toast(`Choose a ${key} first.`, 'info'); } });
const select = {
  key: 'select', page: 'Pattern and kit', icon: '▤', label: 'Pattern and kit', size: SELECT.size, params: SELECT.params, cols: 4, init: () => SELECT.init(), name: () => '', mainlib: false, generator: false,
  layout: [{ group: 'Select' }], groupInfo: { Select: { note: '"-" means not known. Kit Ch. and the channel of the Connect page should differ.' } },
  note: `Patterns and kits stay on the unit: the ${UNIT} has no MIDI messages for what is in them.`,
  sendParam: (p, _v, d, ctx) => (p.key === 'kitch' ? [] : choose(p.key, d, ctx)),
  actions: [again('pattern'), again('kit')],
  receive: (raw, d, ctx) => {
    if ((raw[0] & 0xf0) !== 0xc0) return null; const ch = raw[0] & 15, key = ch === channelOf(ctx) ? 'pattern' : ch === kitChannel(d) ? 'kit' : null; if (!key || get(SELECT, d, key) === raw[1] + 1) return null;
    const out = Uint8Array.from(d); writeParam(out, SELECT.by.get(key), raw[1] + 1);
    if (key === 'pattern') writeParam(out, SELECT.by.get('kit'), 0); // the kit of the pattern: nobody tells it
    return out;
  },
};

// ------------------------------------------------------------------ the notes
const EACH = 1, OFF = 128, NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteText = (n) => `${NOTE_NAMES[n % 12]}${Math.floor(n / 12) - 1} (${n})`, noteList = { options: [[OFF, 'OFF'], ...upTo(128).map((i) => [i, noteText(i)])] };
const SOUNDS = ['Normal', 'Layer A only', 'Layer B only / Alt.'];
const COLUMNS = [['note', 'Inst Note', 2, 'The note of the instrument'], ['a', 'Layer A only', 3, 'The note that plays layer A alone'], ['b', 'Layer B only / Alt.', 4, 'BD to HT: the note of layer B. RS to RC: the note of the alternate sound']];
const NOTES = table([
  ['mode', 'MIDI Mode', 'MIDI Mode', list('Single Ch.', 'Each Track Ch.'), 0, 'As MIDI Mode on the unit', { relayout: true, generator: false }],
  ...COLUMNS.flatMap(([col, group, at, help]) => INSTS.filter((x) => x[at] !== null).map((x) => [`${x[0]}${col}`, x[0], group, noteList, x[at], `${help}. ${x[1]}`, { control: 'select', noRandom: true }])),
]);
const eachTrack = (d) => get(NOTES, d, 'mode') === EACH;
/**
 * The note of a hit. how: { sound: 0 normal, 1 layer A, 2 layer B or alternate, slice: 0 off or 1-16, coarse: -24 to 24 }.
 * -> [channel from 0, note], or null when the chart has none. Each Track Ch.: fixed channels, two for each of BD to HT.
 */
export function hit(d, key, { sound = 0, slice = 0, coarse = 0 } = {}, ctx = {}) {
  const x = instOf.get(key), two = layered(x), first = x[5] - 1;
  if (sound === 1 && !two) return null; if (sound === 2 && x[4] === null) return null;
  if (!eachTrack(d)) { const n = get(NOTES, d, `${key}${'note a b'.split(' ')[sound]}`); return n === OFF ? null : [channelOf(ctx), n]; }
  if (key === 'TRG') return slice || coarse ? null : [first, 114];
  if (slice) return two ? [[first + 1, 15 + slice], [first, slice - 1], [first + 1, slice - 1]][sound] : sound ? null : [first, slice - 1];
  if (coarse) return sound === 0 ? [first, 40 + coarse] : [first + (two && sound === 2 ? 1 : 0), 89 + coarse];
  return [first, 114 + (sound === 2 && !two ? 1 : sound)];
}
/** The instrument of a note that the unit sends, or null. */
export function heard(d, raw, ctx = {}) {
  if ((raw?.[0] & 0xf0) !== 0x90 || !raw[2]) return null; const ch = raw[0] & 15;
  if (eachTrack(d)) return INSTS.find((x) => ch === x[5] - 1 || (layered(x) && ch === x[5]))?.[0] ?? null;
  return ch === channelOf(ctx) ? INSTS.find((x) => ['note', 'a', 'b'].some((c) => { const p = NOTES.by.get(`${x[0]}${c}`); return p && readParam(d, p) === raw[1]; }))?.[0] ?? null : null;
}
const notes = {
  key: 'notes', page: 'Notes', icon: '♪', label: 'Notes', size: NOTES.size, params: NOTES.params, cols: 4, init: () => NOTES.init(), name: () => '', mainlib: false, generator: false, sendParam: () => [],
  layout: [{ group: 'MIDI Mode' }, ...COLUMNS.map(([, group]) => ({ group }))],
  groupInfo: { 'MIDI Mode': { note: 'Each Track Ch.: BD has the channels 1 and 2, TRG has 15. The notes are fixed, so the lists below do not count. Slices need this mode.' } },
  note: 'Set these as on the unit (MENU, SYSTEM, MIDI). Nothing is sent. The Pads page uses them.',
};
const settings = (g) => g.objectData?.notes ?? NOTES.init();

// ------------------------------------------------------------------ the definition
const base = airDef({ unit: UNIT, pages: [knobs, select, notes], programs: 128 });
/** The demo unit: takes what the chart says and has no answer. */
function simulate({ channel = 9 } = {}) {
  const x = base.simulate({ channel }), st = x.state; st.kit = null; st.clocks = 0;
  return { state: st, handle(b) { if (b[0] === 0xf8) { st.clocks++; return null; } if (b[0] === 0xc0 && channel !== 0) st.kit = b[1]; return x.handle(b); } };
}
const menu = (rest) => `Press [MENU], open SYSTEM, then ${rest}`;
export default {
  ...base, simulate, noSysex: true, fromDocs: true, defaultChannel: 9, /* Pattern Ch. 10 on a new unit */ sds: false, controllers: false,
  pages: [padsPage({ INSTS, SOUNDS, hit, heard, eachTrack, settings })],
  link: ({ output = '' } = {}) => { const usb = /TR-?1000/i.test(output); return { key: usb ? 'usb' : 'din', label: usb ? 'USB' : `MIDI IN ("${output}")`, short: usb ? 'USB' : 'MIDI IN', can: ['cc', 'notes', 'pc'], note: `The ${UNIT} takes and sends controllers, notes, program changes and clock. Its kits and patterns are edited on the unit.` }; },
  ports: { input: /TR-?1000/i, output: /TR-?1000/i },
  coverage: 'Plays all 66 controllers of the knobs, both ways. Selects patterns and kits, plays every instrument, layer and slice, and starts the pattern with clock. The unit has no MIDI messages for its kits and patterns. From Roland\'s documents, not checked on hardware.',
  unitSetup: [
    { name: 'Pattern Ch.', value: 'the channel chosen here', where: menu('MIDI'), need: 'the knobs, notes and patterns.', required: true, more: 'A new unit has channel 10.' },
    { name: 'Rx Edit Data', value: 'ON', where: menu('MIDI'), need: 'the Knobs page.', required: true, more: 'Tx Edit Data ON: the knobs of the unit move the page.' },
    { name: 'Rx Note', value: 'ON', where: menu('MIDI'), need: 'the Pads page.', required: true, more: 'Set MIDI Mode and Inst Note as on the Notes page.' },
    { name: 'Rx Program Change', value: 'ON', where: menu('MIDI'), need: 'the Pattern and kit page.', required: true, more: 'Set Kit Ch. as on that page. A new unit has channel 1.' },
    { name: 'Rx Start Stop Cont', value: 'ON', where: menu('MIDI'), need: 'Play and Stop.', more: 'Its tempo follows this page when Sync of the project is Auto, or this connection.' },
  ],
  midiNotes: ['Notes of a new unit: 36 BD, 38 SD, 43 LT, 50 HT, 37 RS, 39 HC, 42 CH, 46 OH, 49 CC, 51 RC, 84 TRG.', 'A pattern change can also change the kit. A program change on Kit Ch. changes the kit alone.', 'No controller for ACCENT, mute or the instruments of a kit.'],
  _test: { KNOBS, SELECT, NOTES, INSTS, PART_CC, choose },
};
