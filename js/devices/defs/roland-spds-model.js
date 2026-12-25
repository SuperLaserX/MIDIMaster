// Roland SPD-S: its messages, its settings as parameters, first values. From its own program (roland-spds-data.js, made by tools/roland/td/spds_extract.mjs);
// docs/devices/roland-spds.md. No DOM.
//
// F0 41 <device> 00 67 <11 request | 12 data> <address, 4 bytes> <data> <sum> F7. Two objects: the setup at 70, all 128 patches together at 71. Each goes in
// blocks of 112 bytes, 7 in 8 as in the V-Drums modules; the address counts the blocks in its second and third byte. A transfer begins with the object's
// first block and ends with its last one; blocks between them may be left out, and what they hold stays as it is.
import * as D from './roland-spds-data.js';
import { pack, unpack, BLOCK } from './roland-td-bulk.js';

export { D };
export const PATCH = 332, PATCHES = 128, NAME_AT = 24, NAME_LENGTH = 8, PAD_AT = 32, PAD = 20, INPUT_AT = 26, INPUT = 12;
export const OBJECTS = { setup: { at: 0x70, size: 206 }, patches: { at: 0x71, size: PATCH * PATCHES } };
export const PADS = ['PAD 1', 'PAD 2', 'PAD 3', 'PAD 4', 'PAD 5', 'PAD 6', 'PAD 7', 'PAD 8', 'PAD 9', 'TRIG IN 1', 'TRIG IN 2', 'FOOT SW 1', 'FOOT SW 2']; // two more have no name and no socket
/** ms between two messages as the unit itself sends, and until it has saved what came. */
export const GAP = 100, SETTLE = 2000;
export const WAVES = 899, INTERNAL = 399;
export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const HEAD = [0xf0, 0x41], MODEL = [0x00, 0x67], KEYS = Object.keys(OBJECTS);

// ---------------------------------------------------------------- messages
export const blocksOf = (key) => Math.ceil(OBJECTS[key].size / BLOCK);
const lengthOf = (key, b) => Math.min(BLOCK, OBJECTS[key].size - b * BLOCK);
const sum = (body) => (128 - (body.reduce((a, v) => a + v, 0) & 127)) & 127;
const message = (dev, cmd, body) => Uint8Array.from([...HEAD, dev & 31, ...MODEL, cmd, ...body, sum(body), 0xf7]);
export const request = (key, dev) => message(dev, 0x11, [OBJECTS[key].at, 0, 0, 0, 0, blocksOf(key) >> 7, blocksOf(key) & 127, 0]);
const blockMessage = (key, b, data, dev) => message(dev, 0x12, [OBJECTS[key].at, b >> 7, b & 127, 0, ...pack(data)]);
/** The messages of an object, or of some of its blocks. */
export const messages = (key, data, dev, blocks = upTo(blocksOf(key))) => blocks.map((b) => blockMessage(key, b, data.subarray(b * BLOCK, (b + 1) * BLOCK), dev));
export const patchBlocks = (n) => { const a = Math.floor((n * PATCH) / BLOCK), z = Math.floor(((n + 1) * PATCH - 1) / BLOCK); return upTo(z - a + 1).map((i) => a + i); };
/** The blocks that store some patches: theirs, and the first and the last of all, which open and close a transfer. */
export const transferBlocks = (list) => [...new Set([0, ...list.flatMap(patchBlocks), blocksOf('patches') - 1])].sort((a, b) => a - b);

export const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === MODEL[0] && raw[4] === MODEL[1] && (raw[5] === 0x11 || raw[5] === 0x12);
export const isRequest = (raw) => isOwn(raw) && raw[5] === 0x11;
/** A sound data message: { key, block, data, last }, else null. */
export function parse(raw) {
  if (!isOwn(raw) || raw[5] !== 0x12 || raw.length < 13 || raw[raw.length - 1] !== 0xf7) return null;
  const body = raw.subarray(6, raw.length - 2), key = KEYS.find((k) => OBJECTS[k].at === body[0]), block = (body[1] << 7) | body[2];
  if (!key || body[3] || block >= blocksOf(key) || sum(body) !== raw[raw.length - 2]) return null;
  const n = lengthOf(key, block);
  return body.length - 4 === n + Math.ceil(n / 7) ? { key, block, data: unpack(body.subarray(4)), last: block === blocksOf(key) - 1 } : null;
}
/** What messages hold: { setup | patches: { data, has: the blocks that came, count } }. */
export function gather(msgs) {
  const out = {};
  for (const m of msgs) {
    const p = parse(Uint8Array.from(m)); if (!p) continue;
    const o = (out[p.key] ??= { data: new Uint8Array(OBJECTS[p.key].size), has: new Set() });
    o.data.set(p.data, p.block * BLOCK); o.has.add(p.block);
  }
  for (const [key, o] of Object.entries(out)) o.whole = o.has.size === blocksOf(key);
  return out;
}
export const patchOf = (all, n) => all.slice(n * PATCH, (n + 1) * PATCH);
export const patchesIn = (o) => (o ? upTo(PATCHES).filter((n) => patchBlocks(n).every((b) => o.has.has(b))) : []);

// ---------------------------------------------------------------- parameters
const LISTS = D.LISTS.map((x) => x.split('|')), OCTAVES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteText = (v) => (v < 0 ? 'OFF' : `${v} (${OCTAVES[v % 12]}${Math.floor(v / 12) - 1})`);
const NOTE_LIST = upTo(129).map((i) => [i - 1, noteText(i - 1)]);
/** The waves have no names over MIDI. */
export const waveText = (v) => (v ? `${v}${v > INTERNAL ? ' (card)' : ''}` : 'OFF');
const WAVE_LIST = upTo(WAVES + 1).map((v) => [v, waveText(v)]);
function param(r, at, key, extra) {
  const [label, off, size, lo, hi, , shown] = r, p = { key, label, offset: at + off, size: Math.abs(size), ...(size < 0 ? { signed: true } : {}) };
  if (shown === 'tempo') Object.assign(p, { min: lo, max: hi, format: (v) => (v / 10).toFixed(1), parse: (t) => Math.round(parseFloat(t) * 10) });
  else if (shown === 'note') p.options = NOTE_LIST;
  else if (shown === '+') Object.assign(p, { min: lo, max: hi, format: (v) => (v > 0 ? `+${v}` : String(v)) });
  else if (typeof shown === 'number') { const t = LISTS[shown]; Object.assign(p, t.length <= 32 && !(lo < 0 && /^-/.test(t[0])) ? { options: t.map((x, k) => [lo + k, x]) } : { min: lo, max: hi, format: (v) => t[v - lo] ?? String(v), parse: (x) => { const k = t.findIndex((y) => y.toLowerCase() === String(x).trim().toLowerCase()); return k < 0 ? NaN : lo + k; } }); } else Object.assign(p, { min: lo, max: hi });
  return Object.assign(p, extra);
}
const rowOf = (rows, name) => rows.find((r) => r[0] === name);
const put = (d, r, at, v = r[5]) => { if (Math.abs(r[2]) === 2) { d[at + r[1]] = (v >> 8) & 255; d[at + r[1] + 1] = v & 255; } else d[at + r[1]] = v & 255; };

export const TYPE_AT = 20, TEMPO_AT = 22;
/** Puts an effect type in a patch, with the unit's first values for it. */
export function setEffect(d, t) {
  if (d[TYPE_AT] === t) return;
  d[TYPE_AT] = t; d.fill(0, 0, TYPE_AT);
  for (const r of D.EFFECTS[t]) put(d, r, 0);
}
const CONTROL_HELP = { Knob: 'What the control knob moves', Velocity: 'What the force of a hit moves', Pedal: 'What an expression pedal moves' };
const effectParams = D.EFFECTS.flatMap((rows, t) => rows.map((r) => param(r, 0, `e${t}.${r[1]}`, {
  section: 'fx', group: r[1] >= 16 ? 'Control' : 'Effect', dynamic: (d) => ({ hidden: d[TYPE_AT] !== t }), ...(r[1] >= 16 ? { help: CONTROL_HELP[r[0]] } : {}),
})));
export const padAt = (p) => PAD_AT + p * PAD;
const WAVE_ROWS = { A: ['Wave A', 0], B: ['Wave B', 4] };
const PAD_HELP = {
  'Wave Switch': 'When wave B plays. VELO: with a hard hit; LAYER: with wave A; FOOTSW: chosen with a foot switch set to WAVE SW', 'Velocity Switch Point': 'From this velocity wave B plays', Dynamics: 'OFF: every hit is as loud',
  'Effects Switch': 'The pad goes through the effect. VELO: the force of the hit decides', 'Tempo Sync': 'A phrase plays at the Sync Tempo of the patch', 'Mute Group': 'Pads of one group stop each other', 'Note No.': 'The note it sends and is played by', 'Gate Time (s)': 'How long the note it sends lasts',
  'Dynamic Attack': 'Softer hits start more slowly',
};
const padParams = PADS.flatMap((name, p) => {
  const x = { section: `p${p}`, group: name }, wave = (w) => ({ key: `p${p}.${WAVE_ROWS[w][1]}`, label: WAVE_ROWS[w][0], offset: padAt(p) + WAVE_ROWS[w][1], size: 2, control: 'list', options: WAVE_LIST, help: `1-${INTERNAL}: internal, ${INTERNAL + 1}-${WAVES}: on the card`, ...x });
  const rows = D.PAD.map((r) => param(r, padAt(p), `p${p}.${r[1]}`, { ...x, ...(PAD_HELP[r[0]] ? { help: PAD_HELP[r[0]] } : {}), ...(r[0] === 'Velocity Switch Point' ? { dynamic: (d) => ({ hidden: d[padAt(p) + 8] !== 1 }) } : {}) }));
  return [wave('A'), ...rows.slice(0, 2), wave('B'), ...rows.slice(2)];
});
const PAD_KEYS = new Map(padParams.map((p) => [p.key, p]));
/** A pad's setting by its byte. */
export const padParam = (pad, at) => PAD_KEYS.get(`p${pad}.${at}`) ?? null;
export const PATCH_PARAMS = [
  ...D.PATCH.map((r) => param(r, 0, `c${r[1]}`, { section: r[1] === TYPE_AT ? 'fx' : 'patch', group: r[1] === TYPE_AT ? 'Effect' : 'Patch', ...(r[1] === TYPE_AT ? { get: (d) => d[TYPE_AT], set: setEffect, relayout: true, help: 'A new type starts with the SPD-S\'s first values' } : r[1] === TEMPO_AT ? { help: 'For pads with Tempo Sync, and effects with Phrase Sync' } : {}) })),
  ...effectParams, ...padParams,
];

// ---------------------------------------------------------------- setup
export const inputAt = (i) => INPUT_AT + INPUT * i;
const MODE_AT = 7, JACKS = [9, 10];
const SYSTEM_PLACE = (off) => (off >= 8 && off <= 14 ? ['midi', 'MIDI'] : off >= 16 ? ['phrase', 'Phrase maker'] : off === 6 || off === 7 ? ['inputs', 'Inputs'] : off <= 2 && off >= 1 ? ['sys', 'Ambience'] : ['sys', 'System']);
const SYSTEM_HELP = {
  'Ambience Type': 'The room over everything', 'Pad Chase': 'The display follows the pad you hit', 'Input Mix': 'The input is heard with the pads', 'Trigger Input Mode': 'TRGx2: TRIG IN is two pads. HD&RM: one pad with a head and a rim', 'Foot Switch Polarity': 'If a switch works the wrong way round',
  'MIDI Channel': 'One channel for everything', 'Soft Thru': 'MIDI IN goes on to MIDI OUT', 'Device ID': 'The number in its SysEx messages. It can only be set on the SPD-S', 'File Type': 'For waves saved on the card', 'Local Control': 'OFF: the pads only send MIDI',
};
const TRIGGER_KEYS = ['Trigger Type', 'Sensitivity', 'Threshold', 'Velocity Curve', 'Crosstalk Cancel', 'Scan Time (ms)', 'Retrigger Cancel', 'Mask Time (ms)', 'Rim Sensitivity', 'Rim Gain'];
/** What the unit's own pages show for an input: three settings for a pad, all for the trigger sockets, the switch for the foot switches. */
const SHOWN = (i) => (i < 9 ? ['Sensitivity', 'Velocity Curve', 'Mask Time (ms)'] : i < 11 ? TRIGGER_KEYS : ['Control Switch']);
/** What only the unit's test page shows of a built-in pad: how it senses a hit. */
const SENSING = ['Threshold', 'Crosstalk Cancel', 'Scan Time (ms)', 'Retrigger Cancel'];
const SENSING_HELP = { Threshold: 'Softer hits than this give no sound', 'Crosstalk Cancel': 'Higher: hits on other pads trigger this one less', 'Scan Time (ms)': 'How long the unit measures the hit', 'Retrigger Cancel': 'Higher: one hit gives fewer double triggers' };
const oneTrigger = (d) => d[MODE_AT] === 1;
export const SETUP_PARAMS = [
  ...D.SYSTEM.map((r) => { const [section, group] = SYSTEM_PLACE(r[1]); return param(r, 0, `s${r[1]}`, { section, group, ...(SYSTEM_HELP[r[0]] ? { help: SYSTEM_HELP[r[0]] } : {}), ...(r[1] === MODE_AT ? { relayout: true } : {}), ...(r[1] === 12 ? { readOnly: true } : {}) }); }),
  ...PADS.flatMap((name, i) => SHOWN(i).map((label) => {
    const r = rowOf(D.INPUT, label), rim = label.startsWith('Rim'), x = { section: 'inputs', group: name };
    if (JACKS.includes(i)) x.dynamic = (d) => ({ hidden: (i === JACKS[1] && oneTrigger(d)) || (rim && !(oneTrigger(d) && D.RIM[d[inputAt(i)]])) });
    if (label === 'Trigger Type') x.relayout = true;
    return param(r, inputAt(i), `i${i}.${r[1]}`, x);
  })),
  { key: 's4', label: 'Wave List Order', offset: 4, size: 1, section: 'sys', group: 'Not in the manual', options: [[0, 'BY NUMBER'], [1, 'BY NAME']], help: 'The order of the waves when you choose one on the SPD-S' },
  ...upTo(9).flatMap((i) => SENSING.map((label) => { const r = rowOf(D.INPUT, label); return param(r, inputAt(i), `i${i}.${r[1]}`, { section: 'sensing', group: PADS[i], help: SENSING_HELP[label] }); })),
];
/** The first values of the trigger type of each trigger socket, as the unit gives them when a setting is put back. */
export function triggerDefaults(d) {
  for (const i of JACKS) d.set(D.TRIGGER_SET[d[inputAt(i)]], inputAt(i) + 1);
  return d;
}

// ---------------------------------------------------------------- names, first values
export const nameOf = (d) => String.fromCharCode(...d.subarray(NAME_AT, NAME_AT + NAME_LENGTH)).trimEnd();
export function putName(d, text) { for (let i = 0; i < NAME_LENGTH; i++) { const c = String(text).charCodeAt(i); d[NAME_AT + i] = c >= 32 && c < 127 ? c : 32; } return d; }
export function firstPatch() {
  const d = new Uint8Array(PATCH);
  for (const r of D.PATCH) put(d, r, 0);
  d[TYPE_AT] = 255; setEffect(d, 0);
  for (let p = 0; p < 15; p++) { for (const r of D.PAD) put(d, r, padAt(p)); d[padAt(p) + 14] = D.NOTES[p] & 255; }
  return putName(d, 'NewPatch');
}
export function firstSetup() {
  const d = new Uint8Array(OBJECTS.setup.size);
  for (const r of D.SYSTEM) put(d, r, 0);
  for (let i = 0; i < 15; i++) { const o = inputAt(i), t = D.TRIGGERS[i]; d[o] = t; d.set(D.TRIGGER_SET[t], o + 1); d[o + 10] = D.SWITCHES[i]; }
  return d;
}
