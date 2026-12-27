// Yamaha SEQTRAK (2.00.2): the project: mixer, key, scales and chords, pattern lengths, effects, master EQ and the audio
// inputs; and the settings of the unit. docs/devices/yamaha-seqtrak.md.

import * as C from './yamaha-seqtrak-common.js';
import * as P from './yamaha-seqtrak-params.js';
import { sendSetting, nameField, THRU, LPHP } from './yamaha-seqtrak-sound.js';

const K = 'project', at = (hi, mid) => C.at(K, hi, mid);
const MAIN = at(0x30, 0x40), SCALES = 8, CHORD_TRACKS = [7, 8, 9], KEYS = 7, NOTES = 4;
const scaleOf = (d) => d[MAIN + 126];
export const SCALE_AT = at(0x30, 0x4d);
export const partAt = (t) => at(0x30, 0x50 + t), mixAt = (t) => at(0x31, 0x10 + t);

// ------------------------------------------------------------------ parameters
const trackParams = (t) => {
  const section = `track${t + 1}`, group = (g) => (g === 'Track' ? C.TRACKS[t] : `${C.TRACKS[t]}: ${g.toLowerCase()}`);
  const part = P.blockParams('part', partAt(t), `t${t + 1}_`, { group, section }), mix = P.blockParams('common', mixAt(t), `t${t + 1}m`, { group: () => C.TRACKS[t], section, only: (lo) => [25, 26, 27].includes(lo) });
  const pattern = part.findIndex((p) => p.lo === 15);
  part[pattern] = { ...part[pattern], dynamic: (d) => ({ max: d[MAIN + 121] ? 5 : 2 }) };
  if (t === C.SAMPLER) part.splice(part.findIndex((p) => p.lo === 12), 1); // the unit keeps it at 0
  return [...part.filter((p) => p.group === C.TRACKS[t]), ...mix, ...part.filter((p) => p.group !== C.TRACKS[t])];
};
const [, , NOTE_LOW, NOTE_HIGH, , NOTE_TEXT] = P.rowOf('scale', 0);
const scaleParams = Array.from({ length: SCALES * KEYS }, (_, i) => {
  const s = Math.floor(i / KEYS), k = i % KEYS;
  return { offset: SCALE_AT + s * 16 + k, key: `s${s + 1}_${k + 1}`, group: 'Scales', section: 'scales', label: `Scale ${s + 1} key ${k + 1}`, bytes: 1, ...P.valueFields(NOTE_LOW, NOTE_HIGH, NOTE_TEXT), keyRange: false };
});
const chordAt = (t, s) => at(0x30, (s < 4 ? 0x60 : 0x70) + t) + (s % 4) * 32;
const [, , CHORD_LOW, CHORD_HIGH, , CHORD_TEXT, CHORD_VALUES] = P.rowOf('chord', 0);
const chordNotes = P.valueFields(CHORD_LOW, CHORD_HIGH, CHORD_TEXT, CHORD_VALUES);
const chordOptions = { options: chordNotes.options.map(([v, l]) => [v, v === 0 ? 'none' : l]) };
const chordParams = CHORD_TRACKS.flatMap((t) => Array.from({ length: SCALES }, (_, s) => Array.from({ length: KEYS * NOTES }, (_x, i) => {
  const k = Math.floor(i / NOTES), n = i % NOTES;
  return { offset: chordAt(t, s) + i, key: `c${t}_${s + 1}_${k + 1}_${n + 1}`, group: `${C.TRACKS[t]} chords, scale ${s + 1}`, section: `chords${t}`, label: `Key ${k + 1} note ${n + 1}`, bytes: 1, min: CHORD_LOW, max: CHORD_HIGH, ...chordOptions, keyRange: false, dynamic: (d) => ({ hidden: scaleOf(d) !== s }) };
})).flat());

const MASTERS = [['Master effect 1', 0x43, 'insert'], ['Master effect 2', 0x44, 'filter'], ['Master effect 3', 0x45, 'filter'], ['Master effect 4', 0x46, 'comp']];
const effectParams = [
  P.single('reverbTail', 70, at(0x30, 0x41), 'rev', 'Reverb', 'effects', 'Reverb'), ...P.effectParams('reverb', at(0x30, 0x41), 'rev', 'Reverb', 'effects'), P.single('reverbTail', 68, at(0x30, 0x41), 'rev', 'Reverb', 'effects', 'Return level'), P.single('reverbTail', 69, at(0x30, 0x41), 'rev', 'Reverb', 'effects', 'Return pan'),
  P.single('delayTail', 71, at(0x30, 0x42), 'del', 'Delay', 'effects', 'Delay'), ...P.effectParams('delay', at(0x30, 0x42), 'del', 'Delay', 'effects'), P.single('delayTail', 68, at(0x30, 0x42), 'del', 'Delay', 'effects', 'Return level'), P.single('delayTail', 69, at(0x30, 0x42), 'del', 'Delay', 'effects', 'Return pan'), P.single('delayTail', 70, at(0x30, 0x42), 'del', 'Delay', 'effects', 'To the reverb'),
  ...MASTERS.flatMap(([group, mid, kind], i) => [P.single('masterTail', 71, at(0x30, mid), `m${i + 1}`, group, 'master', 'Effect'), ...P.effectParams(kind, at(0x30, mid), `m${i + 1}`, group, 'master'), ...P.sideChain(at(0x30, mid), `m${i + 1}`, group, 'master')]),
  ...P.blockParams('eq', at(0x30, 0x47), 'eq', { section: 'master' }),
  ...P.blockParams('ad', at(0x30, 0x4b), 'ad', { section: 'inputs' }), ...P.effectParams('insert', at(0x30, 0x49), 'ai', 'Input effect', 'inputs', { side: true }), ...P.sideChain(at(0x30, 0x49), 'ai', 'Input effect', 'inputs', true),
  ...P.effectParams('lphp', at(0x30, 0x4a), 'af', 'Input LP / HP filter', 'inputs', { fixed: true }), ...P.blockParams('digital', at(0x30, 0x4c), 'us', { section: 'inputs' }),
];
const MUTES = Array.from({ length: C.PADS }, (_, i) => ({ offset: MAIN + 99, key: `mute${i + 1}`, group: 'Sampler pads', section: 'project', label: `Mute pad ${i + 1}`, lo: 99, bytes: 1, options: [[0, 'Off'], [1, 'On']], get: (d) => (d[MAIN + 99] >> i) & 1, set: (d, v) => { d[MAIN + 99] = v ? d[MAIN + 99] | (1 << i) : d[MAIN + 99] & ~(1 << i); } }));
const mainParams = P.blockParams('project', MAIN, 'g', { section: 'project' }).filter((p) => p.lo !== 99).map((p) => (p.lo === 104 ? { ...p, options: [[0, 'Off'], ...C.TRACKS.map((l, i) => [i + 1, l])] } : p));
export const PARAMS = [...mainParams, ...MUTES, ...Array.from({ length: 11 }, (_, t) => trackParams(t)).flat(), ...scaleParams, ...chordParams, ...effectParams];

// ------------------------------------------------------------------ data
export function init(name = 'Init Project') {
  const d = new Uint8Array(C.sizeOf(K));
  const NAME = { 0x40: 'project', 0x47: 'eq', 0x4b: 'ad', 0x4c: 'digital', 0x4d: 'scale' };
  for (const x of C.LAYOUT.project) {
    if (x.hi !== 0x30) continue;
    const block = NAME[x.mid] ?? (x.mid >> 4 === 5 ? 'part' : x.mid >> 4 >= 6 ? 'chord' : null);
    if (block) C.start(d, block, x.at);
  }
  const fx = (mid, kind, code, tail) => { const o = at(0x30, mid); P.startEffect(kind, d, o, code); if (tail) C.start(d, tail, o); };
  fx(0x41, 'reverb', P.typesOf('reverb')[1][0], 'reverbTail'); fx(0x42, 'delay', P.typesOf('delay')[1][0], 'delayTail'); fx(0x43, 'insert', THRU, 'masterTail'); fx(0x44, 'filter', THRU, 'masterTail'); fx(0x45, 'filter', THRU, 'masterTail'); fx(0x46, 'comp', THRU, 'masterTail'); fx(0x49, 'insert', THRU, 'insertTail'); fx(0x4a, 'lphp', LPHP);
  d.set([2, 0, 0, 16], at(0x30, 0x4a) + P.FX_AT);
  C.setName(d, 0, C.PROJECT_NAME.length, name);
  return d;
}
/** Puts the sound of a track into a project. */
export function putSound(d, track, sound, kind) {
  for (const x of C.LAYOUT[kind]) {
    const b = C.LAYOUT.project.find((y) => y.hi === x.hi && y.mid === (x.mid | track));
    if (b) d.set(sound.subarray(x.at, x.at + x.size), b.at);
  }
  return d;
}
export const projectOf = (msgs) => { const r = C.apply(K, msgs, init()); return r.count ? r.data : null; };

const sections = [
  { key: 'mixer', label: 'Tracks' }, { key: 'project', label: 'Project' }, { key: 'effects', label: 'Reverb and delay' }, { key: 'master', label: 'Master' }, { key: 'inputs', label: 'Audio inputs' },
  { key: 'scales', label: 'Scales' }, ...CHORD_TRACKS.map((t) => ({ key: `chords${t}`, label: `${C.TRACKS[t]} chords` })), ...C.TRACKS.map((l, i) => ({ key: `track${i + 1}`, label: l })),
];
const groups = [...new Set(PARAMS.map((p) => p.group))];
const ROWS = {
  Scales: Array.from({ length: SCALES }, (_, s) => ({ label: `Scale ${s + 1}`, keys: Array.from({ length: KEYS }, (_x, k) => `s${s + 1}_${k + 1}`) })),
  ...Object.fromEntries(CHORD_TRACKS.flatMap((t) => Array.from({ length: SCALES }, (_, s) => [`${C.TRACKS[t]} chords, scale ${s + 1}`, Array.from({ length: KEYS }, (_x, k) => ({ label: `Key ${k + 1}`, keys: Array.from({ length: NOTES }, (_y, n) => `c${t}_${s + 1}_${k + 1}_${n + 1}`) }))]))),
  'Master EQ': [{ label: '', keys: ['eq20'] }, ...[['Low', 0], ['Low mid', 4], ['Mid', 8], ['High mid', 12], ['High', 16]].map(([label, b]) => ({ label, keys: [b, b + 1, b + 2, ...(b % 16 ? [] : [b + 3])].map((lo) => `eq${lo}`) }))],
};
const chordNote = 'The notes of the seven keys while the track plays chords, for the scale of the project. Choose another scale under Project.';
export const page = {
  params: PARAMS, sections, sectionLabel: 'Track', layout: groups.map((group) => ({ group, ...(ROWS[group] ? { rows: ROWS[group], wide: true } : {}) })),
  groupInfo: {
    Scales: { note: 'The notes of the seven keys in each scale. The key of the project and the octave of the track move them.' },
    ...Object.fromEntries(groups.filter((g) => / chords, /.test(g)).map((g) => [g, { note: chordNote }])),
    'Master EQ': { wide: true, eq: { bands: [{ type: 'lowshelf', freq: 'eq1', gain: 'eq0', q: 'eq2', label: 'Low' }, { type: 'peak', freq: 'eq5', gain: 'eq4', q: 'eq6', label: 'Low mid' }, { type: 'peak', freq: 'eq9', gain: 'eq8', q: 'eq10', label: 'Mid' }, { type: 'peak', freq: 'eq13', gain: 'eq12', q: 'eq14', label: 'High mid' }, { type: 'highshelf', freq: 'eq17', gain: 'eq16', q: 'eq18', label: 'High' }], range: 12 } },
  },
  multi: {
    tab: 'mixer', label: 'Tracks', count: C.TRACKS.length, section: (i) => `track${i + 1}`, partLabel: (i) => `${C.TRACKS[i]} (channel ${i + 1})`,
    columns: [{ label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Reverb', params: ['Reverb send'] }, { label: 'Delay', params: ['Delay send'] }, { label: 'Octave', params: ['Octave'] }, { label: 'Pattern', params: ['Pattern'] }, { label: 'Output', params: ['Output'] }],
    note: 'The MIDI channels of the tracks are fixed. Output Off mutes a track.',
  },
};
const address = (x) => [x.hi, x.mid];
export const sendParam = (p, _v, d, ctx, from) => sendSetting(K, address, p, d, ctx, from);
export const field = nameField(C.PROJECT_NAME.length, (d, ctx) => C.change([1, 0x10, 0x16], Array.from(d.slice(0, C.PROJECT_NAME.bytes)), ctx));

// ------------------------------------------------------------------ the settings of the unit (single settings only: it sends no block of them)
export const SYSTEM_SIZE = 48, SYSTEM = P.blockParams('system', 0, 'y');
export const systemInit = () => C.start(new Uint8Array(SYSTEM_SIZE), 'system', 0);
export const systemTakes = (raw, d) => {
  const m = C.parse(raw);
  if (m?.kind !== 'change' || m.model !== C.MODEL || m.at[0] !== 0 || m.at[1] !== 0) return null;
  const n = Uint8Array.from(d); m.data.forEach((v, i) => { if (m.at[2] + i < SYSTEM_SIZE) n[m.at[2] + i] = v; });
  return n;
};
export const systemMessages = (d, ctx) => SYSTEM.map((p) => C.change([0, 0, p.lo], Array.from(d.slice(p.lo, p.lo + p.bytes)), ctx));
