// The Poly Evolver (Rack 2004, Keyboard 2005: four Evolver voices as one instrument) on top of the Evolver editor
// (dsi-evolver.js, which loads this): its combos (four parts that each play a stored program) and its own globals.
// Everything here is traced in the Poly Evolver Keyboard's Main OS 2.2 (dsPIC30F, readable: the "Main" file of
// sequential.com's Poly_Evolver_Key_OS_2.2_2.2_3.5.zip, unpacked by tools/sequential/pek_unpack.mjs and read in Ghidra:
// re/sequential/evolver/poly-os), with the Poly Evolver Keyboard manual 1.4 for the names: the SysEx receiver
// (0xD06E: the byte count each command waits for; 0xD234: what each does), the combo maxima (PSV 0x85D6), the globals'
// number -> setting table (0x85B8) and maxima (0x8564), the screen strings (one table of 450 at PSV 0x88F4: the
// combo part labels 176-191 and every value list), the combo and global display routines (0x7C7A, 0x7DBE), the
// combo pack / unpack (0xDEBE, 0xDD02) and the identity reply. tools/sequential/check_pek.mjs checks this file
// against those tables. The Rack's Main OS 2.1 (PIC18) shows the same combo pages (its strings only; not traced).
// No unit and no emulator: nothing is checked on hardware. docs/devices/dsi-evolver.md ("Poly Evolver").
//
// SysEx (F0 01 20 01 ..., the Evolver's ID: the manual and the OS): 2A nn <2 nibbles> a combo parameter (0-79; only
// in Combo mode), 21 bb cc a stored combo's request (banks 0-2), 22 bb cc <92 packed> a combo (80 bytes), 37 <92> the
// combo edit buffer (taken in Combo mode), 38 its request (OS 2.2 answers "F0 01 20 01 37" with no data and no F7: not
// used), 30 / 31 Program / Combo mode, 09 nn <2> a global (0-27), 0F <56 nibbles> the 28 globals (sent on 0E).
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { programList } from '../generic/program-list.js';
import { DSI, packMS, unpackMS, named, cents, nameAt, setNameAt, OFF_ON, CLOCK_DIVIDE, CHANNELS, NOTES_C3, globalsFromNibbles, globalsToNibbles } from './dsi-common.js';

export const POLY_ID = 0x21;
export const COMBO_SIZE = 80;
const NAME_AT = 64;
const H = [0xf0, DSI, 0x20, 0x01];
const pad3 = (v) => String(v + 1).padStart(3, '0');
const signed = (centre) => (v) => (v === centre ? '0' : v > centre ? `+${v - centre}` : String(v - centre));

// ------------------------------------------------------------------ combo part values (the OS's string table)
/** Part Mode (strings 425-429): voices from part 1 on, four in all. */
const MODES = named(['Off', 'Poly 4', 'Poly 3', 'Poly 2', 'Mono']);
/** MIDI mode (418-421). */
const MIDI_MODES = named(['Off', 'Notes', 'Cntrls', 'On All']);
/** Sequencer (430-431: "Disabl", "Enable" in a 6-character field). */
const SEQ = named(['Disable', 'Enable']);
/** Trigger (246-259): the 16-character screen texts. */
const TRIGGERS = named(['Sequencer or Key', 'Sequencer Only', 'Keyboard Only', 'Key, Resets Seq', 'Key, Gates Seq', 'KeyGates Seq Rst', 'Ext Audio Input',
  'ExtIn, ResetsSeq', 'ExtIn, Gates Seq', 'ExtIn GateSeqRst', 'Key GatesSeqOnce', 'Key GateSeqOnceR', 'Ext In Steps Seq', 'Key Steps Seq']);
const BANK4 = named(['1', '2', '3', '4']);

/** The 16 bytes of a part: [byte, key, label (the screen's), group, values, help]. */
const PART_ROWS = [
  [0, 'mode', 'Mode', 'Voices', MODES, 'The voices this part plays: given from part 1 on, four in all (parts asking for more get none).'],
  [1, 'program', 'Program', 'Voices', null], [2, 'bank', 'Bank', 'Voices', BANK4],
  [11, 'volume', 'Volume', 'Voices', [0, 100]], [9, 'transpose', 'Transpose', 'Voices', [0, 72, signed(36)], 'In semitones; added to the global Transpose.'],
  [10, 'fine', 'Fine Freq', 'Voices', [0, 100, cents], 'In cents; added to the global Fine Tune.'],
  [3, 'midiMode', 'MIDI mode', 'MIDI', MIDI_MODES, 'What the part takes from MIDI: nothing, notes, controllers, or both.'],
  [4, 'channel', 'MIDI Ch', 'MIDI', CHANNELS, 'All: any channel. A program change on the part\'s channel changes its program (channel 1 changes the combo).'],
  [12, 'lowKey', 'Low Key', 'Range', NOTES_C3], [13, 'highKey', 'High Key', 'Range', NOTES_C3],
  [14, 'lowVel', 'Lo Velocity', 'Range', [0, 127]], [15, 'highVel', 'Hi Velocity', 'Range', [0, 127]],
  [5, 'seq', 'Sequencer', 'Sequencer', SEQ, 'Only parts with the sequencer enabled start with START / STOP or MIDI Start.'],
  [6, 'tempo', 'Tempo', 'Sequencer', [30, 250], 'BPM; used when the sequencer is enabled.'],
  [7, 'clockDiv', 'Clock Div', 'Sequencer', CLOCK_DIVIDE], [8, 'trigger', 'Trigger', 'Sequencer', TRIGGERS, 'Replaces the program\'s Trigger in this part.'],
];
export const COMBO_PARAMS = [0, 1, 2, 3].flatMap((p) => PART_ROWS.map(([n, key, label, group, spec, help]) => {
  const at = 16 * p + n;
  const base = { key: `p${p + 1}${key[0].toUpperCase()}${key.slice(1)}`, label, group, section: `p${p + 1}`, offset: at, size: 1, number: at, ...(help ? { help } : {}) };
  const q = key === 'program' ? { ...base, ...programList({ object: 'program', count: 128, label: pad3, bankOf: (d) => d[16 * p + 2] }) }
    : Array.isArray(spec[0]) ? { ...base, options: spec } : { ...base, min: spec[0], max: spec[1], control: 'knob', ...(spec[2] ? { format: spec[2] } : {}) };
  return { ...q, get: (d) => d[at], set: (d, v) => { d[at] = v; } };
}));
const COMBO_BY_KEY = new Map(COMBO_PARAMS.map((p) => [p.key, p]));
export const COMBO_SECTIONS = [1, 2, 3, 4].map((n) => ({ key: `p${n}`, label: `Part ${n}` }));
const COMBO_LAYOUT = ['Voices', 'MIDI', 'Range', 'Sequencer'].map((group) => ({ group }));

// ------------------------------------------------------------------ the 28 globals, by SysEx number (the dump's order)
const POLY_CLOCK = named(['Internal', 'MIDI Out', 'MIDI In', 'MIDI In / Out', 'MIDI In, no Start / Stop (4)', 'MIDI In, no Start / Stop (5)', 'MIDI In, no Start / Stop']);
const PEDALS = named(['Foot Control', 'Breath', 'Expression', 'Volume', 'LP Filter', 'LP Filter Half']);
/** [number, key, label, group, values, help]; 8, 12, 13 and 15 are not used (the OS maps them to no setting). */
const GLOBAL_ROWS = [
  [0, 'program', 'Program', 'Current', null, 'The program playing in Program mode.'], [1, 'bank', 'Bank', 'Current', BANK4],
  [16, 'combo', 'Combo', 'Current', null, 'The combo playing in Combo mode.'], [17, 'comboBank', 'Combo Bank', 'Current', named(['1', '2', '3'])],
  [2, 'volume', 'Master Volume', 'Global', [0, 100]], [3, 'transpose', 'Transpose', 'Global', [0, 72, signed(36)]], [11, 'fine', 'Fine Tune', 'Global', [0, 100, cents]],
  [10, 'inGain', 'Input Gain', 'Global', named(['0 dB', '3 dB', '6 dB', '9 dB', '12 dB', '15 dB', '18 dB', '21 dB', '24 dB']),
    'Set this on the Poly Evolver: it does not take Input Gain correctly over MIDI.'],
  [22, 'pedal1', 'Pedal 1', 'Global', PEDALS], [23, 'pedal2', 'Pedal 2', 'Global', PEDALS],
  [24, 'velCurve', 'Velocity Curve', 'Global', BANK4], [25, 'pressCurve', 'Pressure Curve', 'Global', BANK4],
  [26, 'local', 'Local Control', 'Global', OFF_ON], [27, 'damper', 'Damper Polarity', 'Global', named(['+', '-']), '+ for a normally open pedal, - for a normally closed one.'],
  [4, 'bpm', 'Tempo (BPM)', 'Clock', [30, 250]], [5, 'clockDiv', 'Clock Div', 'Clock', CLOCK_DIVIDE], [6, 'progTempo', 'Prog Tempo', 'Clock', OFF_ON, 'On: a program or combo brings its own tempo.'],
  [7, 'clock', 'Clock', 'Clock', POLY_CLOCK],
  [14, 'channel', 'MIDI Channel', 'MIDI', CHANNELS], [9, 'polyChain', 'Poly Chain', 'MIDI', [[0, 'Off'], ...Array.from({ length: 16 }, (_, i) => [i + 1, String(i + 5)])], 'The voices of all chained units together.'],
  [18, 'midiProgram', 'MIDI Program', 'MIDI', OFF_ON], [19, 'midiPressure', 'MIDI Pressure', 'MIDI', OFF_ON], [20, 'midiControl', 'MIDI Control', 'MIDI', OFF_ON],
  [21, 'midiSysex', 'MIDI SysEx', 'MIDI', OFF_ON, 'Must be On for this editor.'],
];
export const POLY_GLOBAL_COUNT = 28;
/** Set on the unit only: received over SysEx, Input Gain (10) is raised to 30 by OS 2.2 (0xD446), out of its range. */
const NOT_SENT = new Set([10]);
export const POLY_GLOBALS = GLOBAL_ROWS.map(([n, key, label, group, spec, help]) => {
  const base = { key, label, group, offset: n, size: 1, number: n, ...(help ? { help } : {}), ...(NOT_SENT.has(n) ? { readOnly: true } : {}) };
  const q = key === 'program' ? { ...base, ...programList({ object: 'program', count: 128, label: pad3, bankOf: (d) => d[1] }) }
    : key === 'combo' ? { ...base, ...programList({ object: 'combo', count: 128, label: pad3, bankOf: (d) => d[17] }) }
      : Array.isArray(spec[0]) ? { ...base, options: spec } : { ...base, min: spec[0], max: spec[1], control: 'knob', ...(spec[2] ? { format: spec[2] } : {}) };
  return { ...q, get: (d) => d[n], set: (d, v) => { d[n] = v; } };
});

// ------------------------------------------------------------------ messages
const nib = (v) => [v & 15, (v >> 4) & 15];
const first = (d) => (d.subarray ? d.subarray(0, COMBO_SIZE) : d.slice(0, COMBO_SIZE));
export const comboParamMsg = (n, v) => [...H, 0x2a, n & 0x7f, ...nib(v), 0xf7];
export const polyGlobalMsg = (n, v) => [...H, 0x09, n & 0x1f, ...nib(v), 0xf7];
export const requestCombo = (bank, n) => [...H, 0x21, bank & 3, n & 0x7f, 0xf7];
export const comboFrame = (d, bank, n) => [...H, 0x22, bank & 3, n & 0x7f, ...packMS(first(d)), 0xf7];
export const comboEditFrame = (d) => [...H, 0x37, ...packMS(first(d)), 0xf7];
export const programMode = () => [...H, 0x30, 0xf7];
export const comboMode = () => [...H, 0x31, 0xf7];
const ours = (raw) => raw?.[0] === 0xf0 && raw[1] === DSI && raw[2] === 0x20 && raw[3] === 0x01 && raw[raw.length - 1] === 0xf7;
export const isCombo = (raw) => ours(raw) && raw[4] === 0x22 && raw.length === 7 + 92 + 1;
export const isComboEdit = (raw) => ours(raw) && raw[4] === 0x37 && raw.length === 5 + 92 + 1;
export const isPolyGlobals = (raw) => ours(raw) && raw[4] === 0x0f && raw.length === 5 + 2 * POLY_GLOBAL_COUNT + 1;
export function decodeCombo(raw) {
  if (isCombo(raw)) return { bank: raw[5], combo: raw[6], data: unpackMS(raw.slice(7, -1), COMBO_SIZE) };
  if (isComboEdit(raw)) return { data: unpackMS(raw.slice(5, -1), COMBO_SIZE) };
  throw new Error('Not a Poly Evolver combo message.');
}
export const decodePolyGlobals = (raw) => globalsFromNibbles(raw.slice(1), POLY_GLOBAL_COUNT);
export const comboNameOf = (d) => nameAt(d, NAME_AT);
export const setComboName = (d, t) => setNameAt(d, NAME_AT, t);
export const comboLabel = (b, i) => `C${b + 1}-${String(i + 1).padStart(3, '0')}`;

/** A combo of program 128 of bank 1 (the factory's basic program) on part 1, four voices; parts 2-4 off. */
export function initCombo() {
  const d = new Uint8Array(COMBO_SIZE);
  for (let p = 0; p < 4; p++) d.set([p ? 0 : 1, 127, 0, 3, 0, 0, 120, 6, 2, 36, 50, 90, 0, 127, 0, 127], 16 * p);
  setComboName(d, 'Basic Combo');
  return d;
}
export const INIT_POLY_GLOBALS = () => Uint8Array.of(0, 0, 100, 36, 120, 6, 1, 0, 0, 0, 0, 50, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 0, 3, 0, 0, 1, 0);

// ------------------------------------------------------------------ translator (family "dsi-evolver")
const FAMILY = 'dsi-evolver';
const VOICES = [0, 4, 3, 2, 1];
const MIDI_WHAT = ['off', 'notes', 'controllers', 'all'];
export function comboToCommon(d) {
  const g = (p, k) => COMBO_BY_KEY.get(`p${p + 1}${k}`).get(d);
  const parts = [0, 1, 2, 3].map((p) => ({
    part: p + 1, on: g(p, 'Mode') > 0, voices: VOICES[g(p, 'Mode')], mono: g(p, 'Mode') === 4,
    program: { bank: g(p, 'Bank'), number: g(p, 'Program') },
    ...(g(p, 'Channel') ? { channel: g(p, 'Channel') - 1 } : { omni: true }), midi: MIDI_WHAT[g(p, 'MidiMode')],
    level: g(p, 'Volume') / 100, transpose: g(p, 'Transpose') - 36, fine: g(p, 'Fine') - 50,
    low: g(p, 'LowKey'), high: g(p, 'HighKey'), velLow: g(p, 'LowVel'), velHigh: g(p, 'HighVel'),
    sequencer: { on: !!g(p, 'Seq'), bpm: g(p, 'Tempo'), clockDivide: g(p, 'ClockDiv'), trigger: g(p, 'Trigger') },
  }));
  const on = parts.filter((x) => x.on);
  const split = on.length > 1 && on.some((x, i) => on.some((y, j) => j !== i && (x.low > y.high || x.high < y.low)));
  return {
    model: COMMON_MODEL, kind: 'performance', name: comboNameOf(d), keyMode: on.length < 2 ? 'single' : split ? 'split' : 'layer', parts,
    extra: { family: FAMILY, model: FAMILY, combo: toBase64(first(d)), match: hashBytes(first(d)) },
  };
}
export function comboFromCommon(c, base) {
  const r = emptyReport();
  const d = base && base.length === COMBO_SIZE ? Uint8Array.from(base) : initCombo();
  if (c?.extra?.family === FAMILY && c.extra.combo) { d.set(fromBase64(c.extra.combo).subarray(0, COMBO_SIZE)); r.mapped.push('the whole combo (same family)'); return { data: d, report: r }; }
  if (c?.name) { setComboName(d, c.name); r.mapped.push('name'); }
  const parts = (c?.parts || []).filter(Boolean);
  if (parts.length > 4) r.dropped.push('parts beyond 4');
  let voices = 0;
  parts.slice(0, 4).forEach((pt, p) => {
    const s = (k, v) => { const q = COMBO_BY_KEY.get(`p${p + 1}${k}`); const max = q.options ? q.options.at(-1)[0] : q.max, min = q.options ? 0 : q.min; q.set(d, Math.max(min, Math.min(max, Math.round(v)))); };
    const want = pt.on === false ? 0 : pt.mono || pt.voices === 1 ? 1 : Math.max(1, Math.min(4, pt.voices ?? 1));
    const give = Math.min(want, 4 - voices);
    voices += give;
    s('Mode', [0, 4, 3, 2, 1][give]);
    if (give < want) r.approximated.push(`part ${p + 1}: ${give} of ${want} voices (four in all)`);
    if (typeof pt.channel === 'number') s('Channel', (pt.channel & 15) + 1); else if (pt.omni) s('Channel', 0);
    if (pt.midi) s('MidiMode', Math.max(0, MIDI_WHAT.indexOf(pt.midi)));
    if (typeof pt.level === 'number') s('Volume', pt.level * 100);
    if (typeof pt.transpose === 'number') s('Transpose', 36 + pt.transpose);
    if (typeof pt.fine === 'number') s('Fine', 50 + pt.fine);
    for (const [k, f] of [['LowKey', 'low'], ['HighKey', 'high'], ['LowVel', 'velLow'], ['HighVel', 'velHigh']]) if (typeof pt[f] === 'number') s(k, pt[f]);
    if (pt.sequencer && typeof pt.sequencer.bpm === 'number') s('Tempo', pt.sequencer.bpm);
  });
  for (let p = parts.length; p < 4; p++) COMBO_BY_KEY.get(`p${p + 1}Mode`).set(d, 0);
  if (parts.length) {
    r.mapped.push(`${Math.min(4, parts.length)} part(s): voices, channel, volume, transpose, key and velocity ranges`);
    r.approximated.push('the programs the parts play are left as they were (another model\'s program numbers do not apply)');
  }
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ the objects (added to the Evolver definition)
const comboNameBox = {
  length: 16, help: '16 characters, ASCII 32-127; each change is sent as the combo parameters 64-79', get: comboNameOf, set: (d, t) => setComboName(Uint8Array.from(d), t),
  send: (d) => Array.from({ length: 16 }, (_, i) => comboParamMsg(NAME_AT + i, d[NAME_AT + i])),
};
async function fetchCombo(api, b, i) {
  return api.request(requestCombo(b, i), (raw) => isCombo(raw) && raw[5] === b && raw[6] === i, (raw) => decodeCombo(raw).data);
}
export const COMBO_OBJECT = {
  key: 'combo', page: 'Combo', icon: '▦', label: 'Combo', size: COMBO_SIZE, init: initCombo, params: COMBO_PARAMS, cols: 2, layout: COMBO_LAYOUT, sections: COMBO_SECTIONS,
  namesFrom: ['program'], name: comboNameOf, nameField: comboNameBox, fetchOnOpen: false,
  warning: () => 'Poly Evolver only (Keyboard and Rack): the Evolver has no combos. Live changes reach the Poly Evolver in Combo mode; open a combo from the list to edit it.',
  sendParam: (p, v) => comboParamMsg(p.offset, v),
  sendAll: { label: 'Send to the combo edit buffer', build: (data) => [comboMode(), comboEditFrame(data)] },
  actions: [
    { label: 'Combo mode', title: 'Switch the Poly Evolver to Combo mode', needs: 'sysex', run: (api) => api.send(comboMode()) },
    { label: 'Program mode', title: 'Switch the Poly Evolver to Program mode', needs: 'sysex', run: (api) => api.send(programMode()) },
  ],
  toSyx: (data) => comboEditFrame(data),
  fromSyx: (msgs) => { for (const m of msgs) if (isCombo(m) || isComboEdit(m)) return decodeCombo(m).data; return null; },
  multi: {
    page: 'MIDI channels', label: 'Parts', count: 4, section: (i) => `p${i + 1}`, partLabel: (i) => `Part ${i + 1}`,
    columns: [{ label: 'Mode', params: ['Mode'] }, { label: 'Program', params: ['Bank', 'Program'], role: 'patch' }, { label: 'MIDI', params: ['MIDI mode'] },
      { label: 'Channel', params: ['MIDI Ch'], role: 'channel' }, { label: 'Keys', params: ['Low Key', 'High Key'] }, { label: 'Volume', params: ['Volume'] }],
    on: (i, d) => !!d[16 * i], channels: CHANNELS.slice(1),
    note: 'Parts take voices in order, four in all. Program changes on a part\'s channel change its program; on channel 1 they change the combo.',
  },
  slots: {
    label: 'Combos', banks: [[0, 'Combo bank 1'], [1, 'Combo bank 2'], [2, 'Combo bank 3']], count: 128, slotLabel: comboLabel, needs: 'reply',
    fetch: fetchCombo, fetchName: (api, b, i) => fetchCombo(api, b, i).then(comboNameOf),
    store: (b, i, ctx, data) => comboFrame(data, b, i),
    recall: (b, i) => [comboMode(), polyGlobalMsg(17, b), polyGlobalMsg(16, i)],
    writable: () => true,
    note: () => 'Edit reads a combo (the Poly Evolver loads it to send it, as if selected); Store writes the editor\'s combo into the slot; Play switches to Combo mode and selects it.',
  },
  toCommon: comboToCommon, fromCommon: comboFromCommon,
};
export const SYSTEM_OBJECT = {
  key: 'system', page: 'Poly Global', icon: '⚙', label: 'Poly Evolver globals', size: POLY_GLOBAL_COUNT, init: INIT_POLY_GLOBALS, params: POLY_GLOBALS, cols: 2,
  namesFrom: ['program', 'combo'], name: () => '', fetchOnOpen: false,
  warning: () => 'Poly Evolver only (Keyboard and Rack; Pedal, curves, Local Control and Damper are the Keyboard\'s). Get from device reads them; LCD Contrast and PotMode are set on the unit.',
  request: () => [...H, 0x0e, 0xf7], match: isPolyGlobals, decode: decodePolyGlobals,
  sendParam: (p, v) => (p.readOnly ? null : polyGlobalMsg(p.offset, v)),
  groupInfo: { Current: { note: 'Changing these selects another program or combo.' } },
};
export const POLY_DESCRIBE = { 0x2a: 'Poly Evolver combo parameter', 0x21: 'Poly Evolver combo request', 0x38: 'Poly Evolver combo edit buffer request', 0x30: 'Poly Evolver Program mode', 0x31: 'Poly Evolver Combo mode' };

/** Demo-mode handling of the Poly Evolver's messages (state kept in `st`). */
export function simulatePoly(st, b) {
  st.combos ??= new Map(); st.comboEdit ??= initCombo(); st.poly ??= INIT_POLY_GLOBALS();
  const combo = (bank, n) => st.combos.get(`${bank}:${n}`) || (() => { const d = initCombo(); setComboName(d, `Combo ${bank + 1}-${n + 1}`); return d; })();
  const cmd = b[4];
  if (cmd === 0x21) { const d = combo(b[5], b[6]); st.comboEdit = Uint8Array.from(d); return [comboFrame(d, b[5], b[6])]; }
  if (cmd === 0x2a && b[5] < COMBO_SIZE) st.comboEdit[b[5]] = b[6] | (b[7] << 4);
  if (cmd === 0x09 && b[5] < POLY_GLOBAL_COUNT && !NOT_SENT.has(b[5])) st.poly[b[5]] = b[6] | (b[7] << 4);
  if (isCombo(b)) { const r = decodeCombo(b); st.combos.set(`${r.bank}:${r.combo}`, r.data); st.comboEdit = Uint8Array.from(r.data); }
  if (isComboEdit(b)) st.comboEdit = decodeCombo(b).data;
  return null;
}
export const polyGlobalsFrame = (d) => [...H, 0x0f, ...globalsToNibbles(d), 0xf7];

export const _test = { PART_ROWS, GLOBAL_ROWS, COMBO_BY_KEY, NOT_SENT, MODES, MIDI_MODES, SEQ, TRIGGERS, POLY_CLOCK, PEDALS };
