// Moog Muse: the sequences (.mmseq), the chains of sequences (.bank) and the key maps of the chord mode (keymap1-8.mmc). The files
// were read from the reader and the writer of the system 1.4 and checked by letting its program load and save them in an emulator.
// Notes: docs/devices/moog-muse.md. All three go only by the disk of the unit: no MIDI message carries them.

import { downloadBlob, pickFiles } from '../../core/ui/dom.js';
import { range, ROWS, DIVISIONS } from './moog-muse-data.js';

const N = 'Muse', BANKS = 16, SLOTS = 16;
const two = (i) => String(i).padStart(2, '0'), clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const view = (d) => new DataView(d.buffer, d.byteOffset, d.byteLength), latin = (d) => new TextDecoder('latin1').decode(d);
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], noteText = (v) => `${NOTES[((v % 12) + 12) % 12]}${Math.floor(v / 12) - 1}`;
const list = (s) => s.split('|').map((x, i) => [i, x]);
const FILE_ONLY = 'Only in the file: MIDI does not carry it', quiet = () => null;

// ------------------------------------------------------------------ the text format: names with a value or a group in braces
const number = (v) => { const s = v.toFixed(6).replace(/0+$/, ''); return s.endsWith('.') ? `${s}0` : s; };
/** A file as {name: text | {…}}, or null when it is not such a text. */
export function parseText(text) {
  const token = /\s*(?:([A-Za-z*][\w*-]*)\s*[:=]\s*(\{|"[^"]*"|[^;{}\s]+)|([};,]))/y, root = {}, stack = [root];
  let at = 0;
  while (at < text.length) {
    if (!text.slice(at).trim()) break;
    token.lastIndex = at; const m = token.exec(text); if (!m) return null;
    at = token.lastIndex;
    if (m[3] === '}') { stack.pop(); if (!stack.length) return null; } else if (m[1]) { const top = stack.at(-1); if (m[2] === '{') { top[m[1]] = Object.create(null); stack.push(top[m[1]]); } else top[m[1]] = m[2]; }
  }
  return stack.length === 1 ? root : null;
}

// ------------------------------------------------------------------ a sequence: name, settings, 64 steps of two timbres' chances, 8 recorded controls and 8 + 8 notes
export const SEQ_NAME = 12, STEPS = 64, VOICES = 8, LANES = 8;
const HEAD = 44, STEP = 240, CHANCE = 20, RECORD = 40, NOTE_AT = 48, NOTE = 12;
export const SEQ_SIZE = HEAD + STEPS * STEP;
/** name of the file: [type, offset, lowest, highest, start]. f: float, u: 0-255, i: -128 to 127, b: switch. */
const SETTING = {
  BPM: ['f', 12, 30, 300, 120], ClockDiv: ['f', 16, 0, 1, 0.72], ClockDivType: ['u', 24, 0, 3, 0], NoteProbUnipolar: ['b', 25, 0, 1, 0], PostTimeQtzMode: ['u', 26, 0, 4, 0], Length: ['u', 27, 0, 63, 15],
  Direction: ['u', 28, 0, 3, 0], Swing: ['f', 20, -1, 1, 0], Scale: ['u', 29, 0, 16, 0], ScaleRoot: ['u', 30, 60, 71, 60], PatchLockPatch: ['i', 31, -1, 15, -1], PatchLockBank: ['i', 32, -1, 15, -1],
  ...Object.fromEntries(range(LANES).map((i) => [`ParamRecordLane${i + 1}`, ['i', 33 + i, -1, 127, -1]])),
};
const CHANCES = { NoteProbability: ['f', 0, 0, 1, 0], NoteProbRange: ['u', 16, 0, 60, 12], GateLengthProbability: ['f', 4, 0, 1, 0], GateLengthProbRange: ['u', 17, 0, 100, 40], VelocityProbability: ['f', 8, 0, 1, 0], VelocityProbRange: ['u', 18, 0, 127, 50], GateProbability: ['f', 12, 0, 1, 1] };
const NOTE_ROW = { Velocity: ['u', 0, 1, 127, 100], Timbre: ['u', 1, 0, 1, 0], Pitch: ['u', 2, 0, 96, 0], Active: ['b', 3, 0, 1, 0], GateLength: ['f', 8, 0.01, 64, 0.5], TimeOffset: ['i', 4, -23, 23, 0], IsTie: ['b', 5, 0, 1, 0] };
const RECORDED = ['i', 0, -1, 127, -1];
const get = (d, at, [t, o]) => (t === 'f' ? view(d).getFloat32(at + o, true) : t === 'i' ? view(d).getInt8(at + o) : d[at + o]);
const put = (d, at, [t, o], v) => { if (t === 'f') view(d).setFloat32(at + o, v, true); else if (t === 'i') view(d).setInt8(at + o, v); else d[at + o] = v; };
const textOf = ([t], v) => (t === 'f' ? number(v) : t === 'b' ? (v ? 'true' : 'false') : String(v));
const stepAt = (s) => HEAD + s * STEP, chanceAt = (s, t) => stepAt(s) + t * CHANCE, recordAt = (s, lane) => stepAt(s) + RECORD + lane, noteAt = (s, n) => stepAt(s) + NOTE_AT + n * NOTE;
/** Every value of a sequence in the order of its file: visit(path, spec, address). */
function walk(visit) {
  for (const [k, spec] of Object.entries(SETTING)) visit(['Settings', k], spec, 0);
  for (const s of range(STEPS)) {
    const step = ['Steps', `Step${s + 1}`];
    for (const [t, T] of ['A', 'B'].entries()) for (const [k, spec] of Object.entries(CHANCES)) visit([...step, `${k}${T}`], spec, chanceAt(s, t));
    for (const l of range(LANES)) visit([...step, `ParamRecord${l + 1}`], RECORDED, recordAt(s, l));
    for (const v of range(VOICES)) for (const [c, C] of ['Note', 'CoinToss'].entries()) for (const [k, spec] of Object.entries(NOTE_ROW)) visit([...step, `${C}${v + 1}`, k], spec, noteAt(s, v + c * VOICES));
  }
}
export function initSequence() { const d = new Uint8Array(SEQ_SIZE); walk((_p, spec, at) => put(d, at, spec, spec[4])); return d; }
const FILE_CHARS = ` abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789;=@!#$%&'()+,-]^_\`{}~`;
export const sequenceName = (d) => String.fromCharCode(...d.subarray(0, SEQ_NAME)).replace(/\0.*$/s, '').trimEnd();
export const nameSequence = (d, t) => { const o = Uint8Array.from(d), s = [...String(t)].filter((c) => FILE_CHARS.includes(c)).join('').slice(0, SEQ_NAME); for (const i of range(SEQ_NAME)) o[i] = i < s.length ? s.charCodeAt(i) : 0; return o; };
/** The file of a sequence, as the system writes it. */
export function sequenceFile(d) {
  let out = 'Version = 3;\n', open = [];
  const close = (to) => { while (open.length > to) { open.pop(); out += `${'  '.repeat(open.length)}};\n`; } };
  walk((path, spec, at) => {
    const groups = path.slice(0, -1); let same = 0; while (same < open.length && open[same] === groups[same]) same++;
    close(same);
    for (const g of groups.slice(same)) { const pad = '  '.repeat(open.length); out += `${pad}${g} : \n${pad}{\n`; open.push(g); }
    out += `${'  '.repeat(open.length)}${path.at(-1)} = ${textOf(spec, get(d, at, spec))};\n`;
  });
  close(0);
  return new TextEncoder().encode(out);
}
const versionOf = (bytes) => { const m = /^\s*Version\s*[=:]\s*(\d+)\s*;/.exec(latin(bytes.subarray(0, 64))); return m && bytes.length < 1 << 20 ? Number(m[1]) : null; };
function valueOf([t, , lo, hi, start], s) {
  if (s === undefined) return null;
  if (t === 'b') return /^true$/i.test(s) ? 1 : /^false$/i.test(s) ? 0 : null;
  const v = Number(s); return Number.isFinite(v) ? clamp(t === 'f' ? v : Math.trunc(v), lo, hi) : start;
}
/** {version, data, missing: number of values that got their start} of a .mmseq file, or null when it is none. */
export function readSequenceFile(bytes, name = '') {
  const version = versionOf(bytes); if (version === null) return null;
  const f = parseText(new TextDecoder().decode(bytes)); if (typeof f?.Settings !== 'object' || typeof f.Steps !== 'object') return null;
  if (version > 3) throw new Error(`This sequence comes from a newer system (file version ${version}). The editor knows version 3, system 1.4.`);
  let d = initSequence(), missing = 0;
  walk((path, spec, at) => {
    const groups = path.slice(0, -1).reduce((o, k) => (typeof o?.[k] === 'object' ? o[k] : undefined), f), key = path.at(-1);
    // before both timbres had their own chances, a file held one value for both
    const v = valueOf(spec, groups?.[key] ?? (path.length === 3 && /Prob\w*[AB]$/.test(key) ? groups?.[key.slice(0, -1)] : undefined));
    if (v === null) missing++; else put(d, at, spec, v);
  });
  const stem = String(name).split(/[\\/]/).pop().replace(/\.mmseq$/i, '');
  if (stem) d = nameSequence(d, stem);
  return { version, data: d, missing };
}

// ------------------------------------------------------------------ the page of a sequence
/** The line of notes that the page shows: 0-7 the notes, 8-15 the coin toss notes. */
export const line = { note: 0 };
const LINES = [...range(VOICES).map((i) => `Note ${i + 1}`), ...range(VOICES).map((i) => `Coin toss note ${i + 1}`)];
/** Gate lengths as the grid sets them: 0.01-1 step, then by quarters to 8, then whole steps to 64. */
export const GATES = [...range(100).map((i) => (i + 1) / 100), ...range(28).map((i) => 1.25 + i / 4), ...range(56).map((i) => 9 + i)];
const nearest = (v) => GATES.reduce((b, x, i) => (Math.abs(x - v) < Math.abs(GATES[b] - v) ? i : b), 0);
/** A parameter that leaves a value between its own steps as it is until it is moved. */
const held = (p) => ({ ...p, set: (d, v) => { if (v !== p.get(d)) p.set(d, v); }, send: quiet });
const chance = (at, spec) => ({ min: 0, max: 100, get: (d) => Math.round(get(d, at(), spec) * 100), set: (d, v) => put(d, at(), spec, v / 100), format: (v) => `${v}%` });
const plain = (at, spec, more = {}) => ({ min: spec[2], max: spec[3], get: (d) => get(d, at(), spec), set: (d, v) => put(d, at(), spec, v), ...more });
const at = (s) => () => noteAt(s, line.note), isOn = (d, s) => get(d, noteAt(s, line.note), NOTE_ROW.Active);
const shown = (s) => ({ dynamic: (d) => ({ hidden: !isOn(d, s) }) });
const noteOf = (s) => { const m = /^\s*([a-g])(#|b)?\s*(-?\d)\s*$/i.exec(String(s)); return m ? { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }[m[1].toLowerCase()] + (m[2] === '#' ? 1 : m[2] ? -1 : 0) + 12 * (Number(m[3]) + 1) : /^\s*-?\d+\s*$/.test(s) ? Number(s) : null; };
const parsePitch = (s) => { if (/^\s*(rest|off|-+|–)?\s*$/i.test(s)) return -1; const v = noteOf(s); return v === null ? null : clamp(v, 0, 96); };
const noteParams = (s) => [
  ['Note', { min: -1, max: 96, get: (d) => (isOn(d, s) ? get(d, at(s)(), NOTE_ROW.Pitch) : -1), set: (d, v) => { put(d, at(s)(), NOTE_ROW.Active, v < 0 ? 0 : 1); if (v >= 0) put(d, at(s)(), NOTE_ROW.Pitch, v); }, format: (v) => (v < 0 ? 'Rest' : noteText(v)), parse: parsePitch, relayout: true }],
  ['Gate', { min: 0, max: GATES.length - 1, get: (d) => nearest(get(d, at(s)(), NOTE_ROW.GateLength)), set: (d, v) => put(d, at(s)(), NOTE_ROW.GateLength, GATES[v]), format: (v) => String(GATES[v]), parse: (t) => { const v = Number.parseFloat(t); return Number.isFinite(v) ? nearest(v) : null; }, ...shown(s) }],
  ['Velocity', { ...plain(at(s), NOTE_ROW.Velocity), ...shown(s) }],
  ['Timing', { ...plain(at(s), NOTE_ROW.TimeOffset, { format: (v) => (v > 0 ? `+${v}` : String(v)) }), ...shown(s) }],
  ['Timbre', { options: [[0, 'A'], [1, 'B']], get: (d) => get(d, at(s)(), NOTE_ROW.Timbre), set: (d, v) => put(d, at(s)(), NOTE_ROW.Timbre, v), ...shown(s) }],
  ['Tie', { options: [[0, 'Off'], [1, 'On']], get: (d) => get(d, at(s)(), NOTE_ROW.IsTie), set: (d, v) => put(d, at(s)(), NOTE_ROW.IsTie, v), ...shown(s) }],
].map(([label, p]) => held({ key: `${label.toLowerCase()}${s + 1}`, offset: noteAt(s, 0), section: 'notes', group: 'Notes', label: `Step ${s + 1} ${label}`, ...p }));
const CHANCE_LANES = [['Play', 'GateProbability'], ['Note chance', 'NoteProbability'], ['Note range', 'NoteProbRange'], ['Gate chance', 'GateLengthProbability'], ['Gate range', 'GateLengthProbRange'], ['Velocity chance', 'VelocityProbability'], ['Velocity range', 'VelocityProbRange']];
const chanceParams = (t, s) => CHANCE_LANES.map(([label, k]) => { const spec = CHANCES[k], where = () => chanceAt(s, t); return held({ key: `${k}${'AB'[t]}${s + 1}`, offset: where(), section: 'chance', group: `Chances of timbre ${'AB'[t]}`, label: `Step ${s + 1} ${label}`, ...(spec[0] === 'f' ? chance(where, spec) : plain(where, spec, k === 'GateLengthProbRange' ? { format: (v) => `${v}%` } : {})) }); });
const recordParams = (l, s) => held({ key: `record${l + 1}_${s + 1}`, offset: recordAt(s, l), section: 'record', group: 'Recorded values', label: `Step ${s + 1} Control ${l + 1}`, ...plain(() => recordAt(s, l), RECORDED, { format: (v) => (v < 0 ? 'None' : String(v)), parse: (t) => (/^\s*(none|off|-+)?\s*$/i.test(t) ? -1 : /^\s*\d+\s*$/.test(t) ? clamp(Number(t), 0, 127) : null) }) });
/** The controls that a sequence can record: all that have a CC. */
export const CONTROLS = new Map([...ROWS.filter((r) => r.cc !== null).map((r) => [r.cc, `${r.group}: ${r.label}`]), [1, 'Mod wheel'], [3, 'Mute the main output'], [11, 'Expression'], [64, 'Sustain pedal'], [71, 'Hold'], [110, 'Sequencer note value'], [116, 'Tempo']]);
const CONTROL_LIST = [[-1, 'None'], ...[...CONTROLS].sort((a, b) => a[1].localeCompare(b[1], 'en', { numeric: true })).map(([cc, label]) => [cc, `${label} (CC ${cc})`])];
// ---- note values: 8 of them; "All" has 24 with the dotted and triplet ones
const TYPES = ['straight', 'triplet', 'dotted', 'combined'], SPAN = 23, groupOf = (i) => Math.floor(i / 3);
const placeNow = (d) => { const i = Math.floor(get(d, 0, SETTING.ClockDiv) * SPAN + 1e-4); return get(d, 0, SETTING.ClockDivType) === 3 ? i : 3 * groupOf(i) + 1; };
const setPlace = (d, v) => put(d, 0, SETTING.ClockDiv, Math.min(1, Math.round((v + 0.5) / SPAN * 1000) / 1000));
const valuesFor = (type) => (type === 3 ? DIVISIONS.clock.combined.map((t, i) => [i, t]) : DIVISIONS.clock[TYPES[type]].map((t, i) => [3 * i + 1, t]));
const setting = (key, label, p, group = 'Sequence') => held({ key, offset: SETTING[key]?.[1] ?? 0, section: 'settings', group, label, help: FILE_ONLY, get: (d) => get(d, 0, SETTING[key]), set: (d, v) => put(d, 0, SETTING[key], v), ...p });
const SCALES = 'None|Major|Natural minor|Harmonic minor|Melodic minor|Minor blues|Major blues|Minor pentatonic|Major pentatonic|Whole tone|Whole-half diminished|Half-whole diminished|Dorian|Phrygian|Lydian|Mixolydian|Locrian';
const none16 = (word) => [[-1, 'None'], ...range(16).map((i) => [i, `${word} ${i + 1}`])];
const SEQ_PARAMS = [
  ...range(STEPS).flatMap(noteParams), ...range(2).flatMap((t) => range(STEPS).flatMap((s) => chanceParams(t, s))),
  ...range(LANES).map((l) => { const spec = SETTING[`ParamRecordLane${l + 1}`]; return held({ key: `lane${l + 1}`, offset: spec[1], section: 'record', group: 'Recorded controls', label: `Control ${l + 1}`, help: 'The control whose values this lane plays', options: CONTROL_LIST, control: 'list', get: (d) => get(d, 0, spec), set: (d, v) => put(d, 0, spec, v), dynamic: (d) => { const v = get(d, 0, spec); return v < 0 || CONTROLS.has(v) ? {} : { options: [...CONTROL_LIST, [v, `CC ${v}`]] }; } }); }),
  ...range(LANES).flatMap((l) => range(STEPS).map((s) => recordParams(l, s))),
  setting('BPM', 'Tempo', { min: 300, max: 3000, get: (d) => Math.round(get(d, 0, SETTING.BPM) * 10), set: (d, v) => put(d, 0, SETTING.BPM, v / 10), format: (v) => `${(v / 10).toFixed(1)} BPM`, parse: (t) => { const v = Number.parseFloat(t); return Number.isFinite(v) ? clamp(Math.round(v * 10), 300, 3000) : null; } }),
  setting('Length', 'Length', { min: 0, max: 63, format: (v) => String(v + 1), parse: (t) => (/^\s*\d+\s*$/.test(t) ? clamp(Number(t) - 1, 0, 63) : null), help: 'Steps that play' }),
  setting('Direction', 'Direction', { options: list('Forward|Backward|Forward and backward|Random') }),
  setting('ClockDivType', 'Note values', { options: list('Straight|Triplet|Dotted|All'), relayout: true, help: 'The kinds of note values to choose from' }),
  setting('ClockDiv', 'Note value', { options: valuesFor(3), control: 'list', get: placeNow, set: setPlace, dynamic: (d) => ({ options: valuesFor(get(d, 0, SETTING.ClockDivType)) }), help: 'Length of a step' }),
  setting('Swing', 'Swing', { min: 25, max: 75, get: (d) => clamp(Math.round(50 + 50 * get(d, 0, SETTING.Swing)), 25, 75), set: (d, v) => put(d, 0, SETTING.Swing, (v - 50) / 50), format: (v) => `${v}%`, help: '50% is even' }),
  setting('PostTimeQtzMode', 'Time quantize', { options: list('Off|1/64|1/32|1/16|1/8') }),
  setting('NoteProbUnipolar', 'Random notes', { options: list('Above and below|Only above'), help: 'Where the notes of Note chance lie' }),
  setting('Scale', 'Scale', { options: list(SCALES), control: 'list', help: 'Notes go to the nearest note of the scale' }, 'Scale and patch'),
  setting('ScaleRoot', 'Root', { options: range(12).map((i) => [60 + i, NOTES[i]]), control: 'list' }, 'Scale and patch'),
  setting('PatchLockBank', 'Locked patch: bank', { options: none16('Bank'), control: 'list', help: 'The patch that comes with the sequence' }, 'Scale and patch'),
  setting('PatchLockPatch', 'Locked patch: patch', { options: none16('Patch'), control: 'list', help: 'The patch that comes with the sequence' }, 'Scale and patch'),
];
const placeFields = (name, length, what) => [...(name === null ? [] : [{ key: 'name', label: 'Name', type: 'text', value: name, maxlength: length }]), { key: 'bank', label: 'Bank', type: 'select', value: '1', options: range(BANKS, 1).map((i) => ({ value: String(i), label: String(i) })) }, ...(what ? [{ key: 'slot', label: what, type: 'select', value: '1', options: range(SLOTS, 1).map((i) => ({ value: String(i), label: String(i) })) }] : [])];
const COPY = `Copy the file to the disk of the ${N} (Disk mode) or to a USB stick.`;
async function pick(ext, read, what) {
  const [file] = await pickFiles(ext); if (!file) return null;
  const f = read(new Uint8Array(await file.arrayBuffer()), file.name); if (!f) throw new Error(`${file.name} is not ${what} of the ${N}.`);
  return f;
}
const openedText = (f, what) => `${what} is in the editor. It goes back to the unit as a file.${f.missing ? ` ${f.missing} values that the file did not have got their starting values.` : ''}`;
const STEP_END = { end: (d) => get(d, 0, SETTING.Length) + 1 };
const CHANCE_INFO = { note: 'For each step, in percent. Play: how often the step plays. The other chances: how often a value changes, and by how much at most.', steps: { ...STEP_END, height: 34, lanes: { Play: 'Step plays' }, hints: { 'Note chance': 'How often the note changes, or a coin toss note plays in its place', 'Note range': 'Semitones. With more than one note in the step: whole octaves', 'Gate chance': 'How often the length changes', 'Velocity chance': 'How often the velocity changes', 'Velocity range': 'Velocity 0-127' } } };
export const sequenceObj = {
  key: 'sequence', mainlib: false, page: 'Sequence', icon: '▦', label: 'Sequence', size: SEQ_SIZE, autoLoad: false, init: initSequence, params: SEQ_PARAMS, cols: 3, name: sequenceName,
  nameField: { length: SEQ_NAME, chars: FILE_CHARS, get: sequenceName, set: nameSequence, help: 'The name is the name of the file' },
  target: { label: 'Show', options: () => LINES.map((l, i) => [i, l]), value: () => line.note, set: (v) => { line.note = clamp(Number(v) || 0, 0, LINES.length - 1); } },
  sections: [{ key: 'notes', label: 'Notes' }, { key: 'chance', label: 'Chances' }, { key: 'record', label: 'Recorded controls' }, { key: 'settings', label: 'Settings' }],
  layout: [{ group: 'Notes', wide: true }, { group: 'Chances of timbre A', wide: true }, { group: 'Chances of timbre B', wide: true }, { group: 'Recorded controls', wide: true }, { group: 'Recorded values', wide: true }, { group: 'Sequence' }, { group: 'Scale and patch' }],
  groupInfo: {
    Notes: { note: 'A step holds up to 8 notes and 8 coin toss notes: choose under Show which one the grid sets. The lowest Note is a rest.', steps: { ...STEP_END, zero: { Note: -1 }, height: 60, hints: { Gate: 'Length in steps', Timing: 'Earlier or later, in 1/24 of a step', Timbre: 'Which timbre plays the note', Tie: 'Goes over into the next note' } } },
    'Chances of timbre A': CHANCE_INFO, 'Chances of timbre B': CHANCE_INFO,
    'Recorded values': { note: 'Values 0-127 that the controls chosen above get at each step. The lowest value is None: the control stays as it is.', steps: { ...STEP_END, height: 34 } },
  },
  note: `A sequence goes to the ${N} only as a file: MIDI does not carry it.`,
  actions: [
    { label: 'Open a sequence file', title: 'A .mmseq file from the disk of the unit, into the editor', run: async (api) => { const f = await pick('.mmseq', readSequenceFile, 'a sequence file'); if (f) { api.setData(f.data); api.toast(openedText(f, sequenceName(f.data) || 'The sequence'), 'info', 8000); } return false; } },
    { label: 'Save as a sequence file', title: 'A .mmseq file for the disk of the unit', run: async (api) => {
      const x = await api.form('Save as a sequence file', placeFields(sequenceName(api.data) || 'sequence', SEQ_NAME, 'Sequence'), 'Save', `${COPY} Each sequence folder holds one file: remove the old one.`); if (!x) return false;
      const file = `${sequenceName(nameSequence(api.data, x.name)).trim() || 'sequence'}.mmseq`;
      downloadBlob(sequenceFile(api.data), file); api.toast(`Saved. Place on the disk: library/sequences/bank${two(Number(x.bank))}/seq${two(Number(x.slot))}/${file}`, 'good', 12000); return false;
    } },
    { label: 'Init', title: 'An empty sequence with 16 steps', run: (api) => { api.setData(initSequence()); return false; } },
  ],
};

// ------------------------------------------------------------------ the chain of a bank of sequences: 8 places and "one time"
export const CHAIN = 8;
export const initChain = () => Uint8Array.from([...Array(CHAIN).fill(255), 0]);
export const chainFile = (d) => new TextEncoder().encode(`Version = 0;\nSettings : \n{\n  ChainOneShot = ${d[CHAIN] ? 'true' : 'false'};\n${range(CHAIN).map((i) => `  ChainOrder${i + 1} = ${view(d).getInt8(i)};\n`).join('')}};\n`);
export function readChainFile(bytes) {
  const version = versionOf(bytes); if (version === null) return null;
  const f = parseText(new TextDecoder().decode(bytes)); if (typeof f?.Settings !== 'object' || f.Settings.ChainOrder1 === undefined) return null;
  if (version > 0) throw new Error(`This chain comes from a newer system (file version ${version}). The editor knows system 1.4.`);
  const d = initChain(); let missing = 0;
  for (const i of range(CHAIN)) { const v = valueOf([, , -1, 15, -1], f.Settings[`ChainOrder${i + 1}`]); if (v === null) missing++; else view(d).setInt8(i, v); }
  d[CHAIN] = valueOf(['b'], f.Settings.ChainOneShot) ?? 0;
  return { version, data: d, missing };
}
export const chainObj = {
  key: 'chain', mainlib: false, page: 'Chain', icon: '⛓', label: 'Chain of sequences', size: CHAIN + 1, autoLoad: false, init: initChain, cols: 4, name: () => '',
  params: [...range(CHAIN).map((i) => held({ key: `chain${i + 1}`, offset: i, group: 'Chain', label: `Place ${i + 1}`, options: none16('Sequence'), control: 'list', help: 'A sequence of the same bank', get: (d) => view(d).getInt8(i), set: (d, v) => view(d).setInt8(i, v) })),
    held({ key: 'oneShot', offset: CHAIN, group: 'Chain', label: 'Play', options: [[0, 'Again and again'], [1, 'One time']], get: (d) => (d[CHAIN] ? 1 : 0), set: (d, v) => { d[CHAIN] = v; } })],
  layout: [{ group: 'Chain', wide: true }], note: `The sequences of a bank that play one after the other. The chain goes to the ${N} only as the file of the bank.`,
  actions: [
    { label: 'Open a bank file', title: 'A .bank file from a folder of sequences on the disk of the unit', run: async (api) => { const f = await pick('.bank', readChainFile, 'a bank file'); if (f) { api.setData(f.data); api.toast(openedText(f, 'The chain'), 'info', 8000); } return false; } },
    { label: 'Save as a bank file', title: 'A .bank file for the disk of the unit', run: async (api) => {
      const x = await api.form('Save as a bank file', placeFields(null, 0, null), 'Save', `${COPY} It takes the place of the .bank file in the folder. The name of the file is the name of the bank.`); if (!x) return false;
      const b = two(Number(x.bank)); downloadBlob(chainFile(api.data), `bank${b}.bank`); api.toast(`Saved. Place on the disk: library/sequences/bank${b}/bank${b}.bank`, 'good', 12000); return false;
    } },
  ],
};

// ------------------------------------------------------------------ a key map of the chord mode: for each of 128 keys up to 8 notes
export const KEYS = 128, CHORD = 8, KEY = 36, MAP_SIZE = 4 + KEYS * KEY, MAPS = 8;
const cell = (key, i) => 4 + key * KEY + 4 * i, countAt = (key) => 4 + key * KEY + 4 * CHORD;
export const chordCount = (d, key) => view(d).getInt32(countAt(key), true);
export const chordOffset = (d, key, i) => view(d).getInt32(cell(key, i), true);
/** A map without chords: each key plays itself. */
export function initMap() { const d = new Uint8Array(MAP_SIZE), v = view(d); v.setInt32(0, 1, true); for (const k of range(KEYS)) v.setInt32(countAt(k), 1, true); return d; }
/** Puts these distances from the key (semitones) on a key. */
export function putChord(d, key, offsets) { const v = view(d); for (const i of range(CHORD)) v.setInt32(cell(key, i), offsets[i] ?? 0, true); v.setInt32(countAt(key), Math.min(CHORD, offsets.length), true); }
const chordOf = (d, key) => range(chordCount(d, key)).map((i) => chordOffset(d, key, i));
export function readMapFile(bytes) {
  if (bytes.length !== MAP_SIZE) return null;
  const d = Uint8Array.from(bytes), v = view(d), version = v.getInt32(0, true);
  if (version > 1 && version < 100) throw new Error(`This key map comes from a newer system (file version ${version}). The editor knows version 1, system 1.4.`);
  if (version !== 1 && version !== 0) return null;
  for (const k of range(KEYS)) { if (chordCount(d, k) < 0 || chordCount(d, k) > CHORD) return null; for (const i of range(CHORD)) if (Math.abs(chordOffset(d, k, i)) > 127) return null; }
  return { version, data: d };
}
const NOTE_LIST = [[-1, '–'], ...range(128).map((n) => [n, noteText(n)])];
const chordParam = (key, i) => held({
  key: `k${key}_${i + 1}`, offset: cell(key, i), group: noteText(key), label: `Note ${i + 1}`, section: SPANS.find(([a, b]) => key >= a && key <= b)[2], options: NOTE_LIST, control: 'list',
  get: (d) => (i < chordCount(d, key) ? clamp(key + chordOffset(d, key, i), 0, 127) : -1),
  set: (d, v) => { const c = chordOf(d, key); if (v < 0) { if (i < c.length) c.splice(i, 1); } else if (i < c.length) c[i] = v - key; else c.push(v - key); putChord(d, key, c); },
  relayout: true,
});
const SPANS = [[36, 59, 'low', 'Keys C2 to B3'], [60, 83, 'mid', 'C4 to B5'], [84, 107, 'high', 'C6 to B7'], [0, 35, 'below', 'C-1 to B1'], [108, 127, 'above', 'C8 to G9']];
const transpose = (d, by) => { const o = Uint8Array.from(d); for (const k of range(KEYS)) putChord(o, k, chordOf(d, k).map((x) => x + by)); return o; };
export const mapObj = {
  key: 'keymap', mainlib: false, page: 'Chord map', icon: '▤', label: 'Chord map', size: MAP_SIZE, autoLoad: false, init: initMap, cols: 4, name: () => '',
  params: SPANS.flatMap(([a, b]) => range(b - a + 1, a)).flatMap((k) => range(CHORD).map((i) => chordParam(k, i))),
  sections: SPANS.map(([, , key, label]) => ({ key, label, rows: { match: /^[A-G]#?-?\d$/, title: 'Chords', head: 'Key', note: 'What each key plays in the chord mode, up to 8 notes. The dash takes a note away. A key without notes is silent; a key that you did not change plays itself.' } })),
  layout: SPANS.flatMap(([a, b]) => range(b - a + 1, a)).map((k) => ({ group: noteText(k) })),
  note: `The ${N} has 8 chord maps and keeps the notes as distances from the key. A map goes to the ${N} only as a file, and the unit reads it when you switch it on.`,
  actions: [
    { label: 'Open a chord map', title: 'keymap1.mmc to keymap8.mmc from the disk of the unit', run: async (api) => { const f = await pick('.mmc', readMapFile, 'a chord map'); if (f) { api.setData(f.data); api.toast('The chord map is in the editor. It goes back to the unit as a file.', 'info', 8000); } return false; } },
    { label: 'Save as a chord map', title: 'A .mmc file for the disk of the unit', run: async (api) => {
      const x = await api.form('Save as a chord map', [{ key: 'map', label: 'Chord map', type: 'select', value: '1', options: range(MAPS, 1).map((i) => ({ value: String(i), label: String(i) })) }], 'Save', `${COPY} It takes the place of the file with the same name.`); if (!x) return false;
      const file = `keymap${Number(x.map)}.mmc`; downloadBlob(Uint8Array.from(api.data), file); api.toast(`Saved. Place on the disk: library/chords/${file}. Then switch the unit off and on.`, 'good', 12000); return false;
    } },
    { label: 'Init', title: 'Each key plays itself', run: (api) => { api.setData(initMap()); return false; } },
    { label: 'Octave down', title: 'All notes one octave lower', run: (api) => { api.setData(transpose(api.data, -12)); return false; } },
    { label: 'Octave up', title: 'All notes one octave higher', run: (api) => { api.setData(transpose(api.data, 12)); return false; } },
  ],
};

// ------------------------------------------------------------------ the three kinds of files in the Branch Library
const kind = (ext, label, word, page, read, nameOf) => ({
  kind: ext.slice(1), label: `${N} ${label}`, accept: ext, ext,
  identify: (bytes, name) => { const f = read(bytes, name); return f ? { name: nameOf(f.data, name), notes: `${N} ${word}` } : null; },
  actions: [{ label: 'Open in the editor', title: `Into the ${page.page} page. Nothing is sent`, run: async (api, entry) => {
    const f = read(entry.bytes, entry.name); if (!f) throw new Error(`This is not a ${word} of the ${N}.`);
    api.g.setObjectData(page.key, f.data); api.g.nav?.(page.key); api.toast(openedText(f, entry.name), 'info', 8000); return false;
  } }],
});
const fileName = (d, name) => String(name).split(/[\\/]/).pop().replace(/\.\w+$/, '');
export const seqFiles = [
  kind('.mmseq', 'sequence files', 'sequence file', sequenceObj, readSequenceFile, (d, name) => sequenceName(d) || fileName(d, name) || 'Sequence'),
  kind('.bank', 'sequence bank files', 'bank file of sequences', chainObj, readChainFile, (d, name) => fileName(d, name) || 'Chain'),
  kind('.mmc', 'chord maps', 'chord map', mapObj, readMapFile, (d, name) => fileName(d, name) || 'Chord map'),
];
