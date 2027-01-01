// Roland EG-101 Groovekeyboard (1998), built from its MIDI Implementation and Owner's Manual, not from a program and not checked on a unit:
// docs/devices/roland-eg101.md. Its sound source has the address map of the GS parts, reverb and chorus under a model number of its own, 00 18,
// one setting in a message, and no GS reset, bulk or drum map. So the pages are those of roland-gs.js, and the messages go through unitForm / gsForm.
// Drum instruments go by NRPN, styles by bank select and program change on channel 10. The editor only sends.
import { parseDt1 } from '../../core/midi/roland.js';
import { readParam } from '../../core/model/memmap.js';
import * as SC_DATA from './roland-sc-data.js';
import { upTo } from './roland-air-control.js';
import { PART_SIZE, BLOCK_OF_PART } from './roland-gs.js';
import { soundCanvas } from './roland-sc-common.js';
import { arrangerPage } from './roland-e96-arranger.js';
import { TONES, DRUM_SETS, STYLES } from './roland-eg101-data.js';

const ID = 'roland-eg101', NAME = 'EG-101', DEV = 0x10, MODEL = [0, 0x18], LAST_CC = 95, SAMPLE_CH = 10;
const list = (x) => (x?.length && typeof x[0] !== 'number' ? x : x?.length ? [x] : []);
/** A GS message with the unit's own model number, and back. The checksum does not cover the model. */
export const unitForm = (m) => (m[0] === 0xf0 && m[1] === 0x41 && m[3] === 0x42 ? [...m.slice(0, 3), ...MODEL, ...m.slice(4)] : m);
const isOurs = (m) => m?.[0] === 0xf0 && m[1] === 0x41 && m[3] === MODEL[0] && m[4] === MODEL[1] && m[5] === 0x12 && !!parseDt1(m, MODEL, 3)?.ok;
export const gsForm = (m) => Uint8Array.from([...m.slice(0, 3), 0x42, ...m.slice(5)]);

// ------------------------------------------------------------------ parts, effects and master
/** The manual prints no levels or pans of the drum sets, and no page shows them: roland-gs.js wants values for the first kit only. */
const kits = DRUM_SETS.map(([pc, n], i) => [pc, n, 0, i ? null : SC_DATA.UNITS.sc33.kits[0][3]]);
const NAME_AT = 8, NAME_LENGTH = 16, noName = (hex) => hex.slice(0, 2 * NAME_AT) + '20'.repeat(NAME_LENGTH) + hex.slice(2 * (NAME_AT + NAME_LENGTH)); // the map has no patch name
const SC = soundCanvas({
  id: ID, name: NAME, data: { ...SC_DATA.UNITS.sc33, system: noName(SC_DATA.UNITS.sc33.system), ident: '', kits, tones: 0 }, pools: { ...SC_DATA, TONES: [TONES] }, generation: 2, ident: /^$/, coverage: '',
  options: { voices: 24, fallback: false, kitRound: 0, bendMin: 0x40, voiceLimit: false, receiveBank: true },
});
const { GS } = SC, base = (key) => SC.def.objects.find((o) => o.key === key);
for (const p of GS.PARTS) {
  if (p.mid !== 0x10) continue;
  if (p.a === 0x1f || p.a === 0x20) p.max = LAST_CC;
  if (p.a >= 0x30 && p.a <= 0x37) { p.min = 0; p.max = 127; }
}
/** The addresses of the map: 40 00 00-06, 40 01 30-36 and 38-3F. */
const SYSTEM_KEYS = new Set(['tune', 'volume', 'keyShift', 'pan', 'revMacro', 'revChar', 'revLpf', 'revLevel', 'revTime', 'revFb', 'revToCho', 'choMacro', 'choLpf', 'choLevel', 'choFb', 'choDelay', 'choRate', 'choDepth', 'choToRev']);
const wires = GS.PARTS.filter((p) => p.wire && !p.hidden && !(p.mid === 0x10 && p.a > 0x40 && p.a <= 0x4b)); // the twelve scale tunings are one setting
const CHECK = (addr, data) => { let s = 0; for (const x of [...addr, ...data]) s += x; return (128 - (s & 127)) & 127; };
const set = (addr, data) => [0xf0, 0x41, DEV, ...MODEL, 0x12, ...addr, ...data, CHECK(addr, data), 0xf7];
const AT_TUNING = 0x40, tuningOf = (d, b) => GS.PARTS.find((p) => p.block === b && p.mid === 0x10 && p.a === AT_TUNING).wire.get(d);
const order = (p) => (p.mid === 0x10 && p.a === 0x15 ? 0 : p.mid === 0x10 && !p.a ? 1 : 2);
/** All settings of some parts. `changed`: only those that are not at their starting value, and the tone. */
function partsMessages(d, blocks = BLOCK_OF_PART, changed = false) {
  const first = GS.partsDefaults(), same = (p) => String(p.wire.get(d)) === String(p.wire.get(first));
  return blocks.flatMap((b) => wires.filter((p) => p.block === b).sort((x, y) => order(x) - order(y)).flatMap((p) => {
    const tuning = p.mid === 0x10 && p.a === AT_TUNING, bytes = tuning ? tuningOf(d, b) : p.wire.get(d);
    if (changed && order(p) === 2 && (tuning ? String(bytes) === String(tuningOf(first, b)) : same(p))) return [];
    return [set([0x40, p.mid | b, p.a], bytes)];
  }));
}
const SYSTEM = GS.SYSTEM.filter((p) => SYSTEM_KEYS.has(p.key)), macroFirst = (p) => (/Macro$/.test(p.key) ? 0 : 1);
/** One message for each setting: the macros first, since they set the others of their effect. */
const systemMessages = (d, ctx) => [...SYSTEM].sort((a, b) => macroFirst(a) - macroFirst(b)).flatMap((p) => { const own = parseDt1(list(GS.sendParam(p, readParam(d, p), d, ctx)).at(-1), [0x42], 3); return own ? [set(own.addr, own.data)] : []; });
const incoming = (f) => (msgs) => f(msgs.filter(isOurs).map(gsForm));
const NOTE = `Send only: the page does not show what the ${NAME} has. Click Starting values to begin with the values shown at first.`;
function page(key, params, build, title) {
  const o = { ...base(key), params, note: NOTE, sendParam: (p, v, d, ctx) => list(GS.sendParam(p, v, d, ctx)).map(unitForm), sendAll: { label: `Send to ${NAME}`, title, memory: false, build }, toSyx: (d, ctx) => build(d, ctx).flat(), fromSyx: incoming(base(key).fromSyx) };
  for (const k of ['fetch', 'autoLoad', 'nameField', 'setName']) delete o[k];
  return o;
}
const parts = page('gsParts', GS.PARTS, (d) => partsMessages(d), 'All settings of the 16 parts, one message each. Takes some time');
parts.init = () => { const d = GS.partsDefaults(); for (const b of BLOCK_OF_PART) if (b) d[b * PART_SIZE] = 64; return d; }; // the first tone of the chart: the unit has none in bank 0
const isTuning = (p) => p.mid === 0x10 && p.a >= AT_TUNING && p.a <= AT_TUNING + 11, single = parts.sendParam;
parts.sendParam = (p, v, d, ctx) => (isTuning(p) ? [set([0x40, 0x10 | p.block, AT_TUNING], tuningOf(d, p.block))] : single(p, v, d, ctx)); // only the first of the twelve has an address
const system = page('gsSystem', SYSTEM, systemMessages, 'Reverb, chorus and master settings');

// ------------------------------------------------------------------ drum instruments: NRPN on the channel of a drum part
const GROUPS = [['SD', 11, 15], ['CLP', 16, 16], ['BD', 17, 24], ['TOM/PERC', 25, 25], ['SD', 26, 26], ['CLP', 27, 27], ['SD', 28, 28], ['TOM/PERC', 29, 29], ['HH', 30, 30], ['TOM/PERC', 31, 31], ['HH', 32, 32], ['TOM/PERC', 33, 33], ['HH', 34, 34], ['BD', 35, 36],
  ['TOM/PERC', 37, 37], ['SD', 38, 38], ['CLP', 39, 39], ['SD', 40, 40], ['TOM/PERC', 41, 41], ['HH', 42, 42], ['TOM/PERC', 43, 43], ['HH', 44, 44], ['TOM/PERC', 45, 45], ['HH', 46, 46], ['TOM/PERC', 47, 48], ['CYM', 49, 49], ['TOM/PERC', 50, 50], ['CYM', 51, 55], ['TOM/PERC', 56, 56],
  ['CYM', 57, 57], ['TOM/PERC', 58, 58], ['CYM', 59, 59], ['TOM/PERC', 60, 82], ['HIT', 83, 94], ['OTHERS', 95, 118]];
const FIRST_NOTE = 11, LAST_NOTE = 118, NOTES = upTo(LAST_NOTE - FIRST_NOTE + 1).map((i) => FIRST_NOTE + i), KEY = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const groupOf = (n) => GROUPS.find(([, a, b]) => n >= a && n <= b)[0], noteName = (n) => `${KEY[n % 12]}${Math.floor(n / 12) - 1}`;
const pan = (v) => (!v ? 'Random' : v === 64 ? 'Center' : v < 64 ? `L${64 - v}` : `R${v - 64}`), semis = (v) => `${v > 64 ? '+' : ''}${v - 64}`;
const DRUM_VALUES = [['Pitch', 0x18, semis], ['Level', 0x1a, String], ['Pan', 0x1c, pan], ['Reverb', 0x1d, String], ['Chorus', 0x1e, String]], OWN = 'As the set';
const DRUM_CH = 0, DRUM_AT = 1, DRUM_SIZE = DRUM_AT + NOTES.length * DRUM_VALUES.length;
const nrpn = (ch, msb, lsb, v) => [[0xb0 | ch, 99, msb], [0xb0 | ch, 98, lsb], [0xb0 | ch, 6, v], [0xb0 | ch, 99, 127], [0xb0 | ch, 98, 127]];
/** The unit takes NRPN only when Rx.NRPN of the part is on; at power on it is off. */
const nrpnOn = (ch) => set([0x40, 0x10 | BLOCK_OF_PART[ch], 0x0a], [1]);
const channelOf = (d) => (d[DRUM_CH] ? 15 : 9);
const drumParams = [{ key: 'drumCh', label: 'Drum part', group: 'Part', section: 'all', offset: DRUM_CH, options: [[0, 'Channel 10 (Drums)'], [1, 'Channel 16 (Drum Set on the keyboard)']], control: 'list', send: () => [], help: 'The part that these settings go to' }];
const OCTAVES = [...new Set(NOTES.map((n) => Math.floor(n / 12)))];
for (const n of NOTES) DRUM_VALUES.forEach(([label, msb, format], i) => drumParams.push({
  key: `d${n}_${i}`, label, group: `${noteName(n)} (${n}) ${groupOf(n)}`, section: `o${Math.floor(n / 12)}`, offset: DRUM_AT + (n - FIRST_NOTE) * DRUM_VALUES.length + i, min: 0, max: 128,
  format: (v) => (v ? format(v - 1) : OWN), help: v0Help(label), send: (v, _c, d) => (v ? [nrpnOn(channelOf(d)), ...nrpn(channelOf(d), msb, n, v - 1)] : []),
}));
function v0Help(label) { return `${label === 'Pitch' ? 'In semitones. ' : ''}${OWN}: nothing is sent. To go back to the set's own value, select the drum set again.`; }
const drumMessages = (d) => { const ch = channelOf(d), out = []; NOTES.forEach((n, k) => DRUM_VALUES.forEach(([, msb], i) => { const v = d[DRUM_AT + k * DRUM_VALUES.length + i]; if (v) out.push(...nrpn(ch, msb, n, v - 1)); })); return out.length ? [nrpnOn(ch), ...out] : []; };
const drums = {
  key: 'drumSounds', page: 'Drum instruments', icon: '▤', label: 'Drum instruments', size: DRUM_SIZE, init: () => new Uint8Array(DRUM_SIZE), params: drumParams, cols: 5, mainlib: false, generator: false, name: () => '',
  sections: [{ key: 'all', label: 'Part' }, ...OCTAVES.map((o) => ({ key: `o${o}`, label: `${noteName(Math.max(FIRST_NOTE, o * 12))} to ${noteName(Math.min(LAST_NOTE, o * 12 + 11))}` }))], sectionLabel: 'Keys',
  note: 'Changes single instruments of the drum set that is selected. Selecting a drum set brings its own values back. The names are the mute groups of the manual.',
  sendAll: { label: `Send to ${NAME}`, title: 'Every instrument that has a value here', memory: false, build: drumMessages },
};

// ------------------------------------------------------------------ styles, samples
const { _style, _program, receive, ...arranger } = arrangerPage({ name: NAME, styles: STYLES });
arranger.label = 'Styles'; arranger.page = 'Styles';
arranger.params = arranger.params.filter((p) => p.key !== 'styleCh'); // always 10
const PADS = [['Source', 59], ...'ABCD'.split('').flatMap((bank, b) => upTo(4).map((i) => [`${bank}${i + 1}`, 60 + b * 4 + i]))];
arranger.actions = [...arranger.actions, {
  label: 'Play a sample', title: 'Starts or stops a pad of the Sample Player',
  run: async (api) => {
    const r = await api.form('Play a sample', [{ key: 'pad', label: 'Pad', type: 'select', value: '60', options: PADS.map(([n, v]) => ({ value: String(v), label: n })) }, { key: 'on', label: 'Do', type: 'select', value: 'on', options: [{ value: 'on', label: 'Start' }, { value: 'off', label: 'Stop' }] }], 'Send');
    if (r) api.send([r.on === 'on' ? [0x90 | SAMPLE_CH, Number(r.pad), 100] : [0x80 | SAMPLE_CH, Number(r.pad), 64]]);
  },
}];

// ------------------------------------------------------------------ the whole unit
const objects = [parts, system, drums, arranger], now = (g, o) => g.objectData[o.key] ?? o.init();
const START = {
  label: 'Starting values', title: 'Parts, reverb, chorus and master go to the starting values of the manual, on the unit and on these pages', sends: true,
  run: async (api) => {
    if (!(await api.confirm('Starting values', `All parts, reverb, chorus and master settings of the ${NAME} go to the starting values of its manual. This takes some time.`, 'Send'))) return false;
    for (const o of [system, parts]) { const d = o.init(); api.send(o.sendAll.build(d, api.ctx)); api.g.setObjectData(o.key, d); } return true;
  },
};
const CHANGED = {
  label: 'Send changes', title: 'The tone of every part and all settings that are not at their starting value. Quicker than Send to EG-101, for a unit that was just switched on', sends: true,
  run: async (api) => { api.send(partsMessages(now(api.g, parts), BLOCK_OF_PART, true)); return true; },
};
parts.actions = [START, CHANGED]; system.actions = [START]; drums.actions = [];

function simulate() {
  const u = SC.def.simulate(), state = { ...u.state, style: arranger.init() };
  return { state, handle(b) { if (b[0] === 0xf0) { if (isOurs(b)) u.handle(gsForm(b)); } else state.style = receive(b, state.style) ?? state.style; return null; } };
}
const own = (raw) => isOurs(raw) && SC.def.recognise(gsForm(raw));
const { probe, ...shared } = SC.def;
export default {
  ...shared, deviceIds: [ID], simulate, objects, sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: DEV }, deviceId: false, identity: false, fromDocs: true, minGap: 10,
  coverage: 'Edits the sound source of the EG-101: 16 parts, reverb, chorus, master settings and drum instruments; selects styles and their sections, plays the sample pads. The unit cannot send any of it. Not covered: Style User Programs, RPS sets, songs and samples (the unit sends and takes these only from its own panel), the arpeggio and the D Beam. Built from its manuals, not checked on a unit.',
  unitSetup: [{ name: 'MIDI option', value: 'Md2 or Md5', where: 'Press [MIDI/EXIT], hold it and press [TEMPO/VALUE]', need: 'Start and Stop of styles from here.', more: 'The manual shows Md2 as the first setting. Md4, Md5 and Md6 turn Local off: the keys then only send MIDI.' }],
  recognise: own, isOwn: own, isRequest: () => false, describe: (raw) => (own(raw) ? GS.describe(gsForm(raw)) : null),
  libraryItems: (msgs) => GS.libraryItems(msgs.filter(own).map(gsForm)).map((x) => ({ ...x, msgs: x.msgs?.map((m) => Uint8Array.from(unitForm(Array.from(m)))) })),
  fullDump: [], requests: [],
  link: ({ output = '' } = {}) => ({ key: 'din', label: `MIDI IN ("${output}")`, short: 'MIDI IN', can: ['sysex', 'cc', 'pc', 'notes', 'bend'], note: `The ${NAME} does not send its sound settings: its MIDI OUT carries what you play.` }),
  linkNeeds: { reply: `a unit that sends its settings, which the ${NAME} does not` },
  midiNotes: ['Parts of styles and RPS: 10 drums, 2 bass, 1, 3, 5, 7, 8 and 9 the parts "1" to "6". The keyboard plays on 4, with a drum set on 16. The samples are on 11, from note 60.'],
};
export const _test = { GS, set, partsMessages, systemMessages, drumMessages, parts, system, drums, arranger, isOurs };
