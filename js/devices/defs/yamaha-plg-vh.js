// The PLG100-VH plug-in board (vocal harmony, an insertion effect) as a page of the MU100R, MU128, MU1000 and SW1000XG, written from its
// manual (docs/devices/yamaha-plg100vh.md). Its settings are the XG "unique insertion effect" (04 n, n the number of the board) and
// controllers on its harmony channel. Send only.
//
// Object data: 00 type, 01-0A parameters 1-10, 0B the part it works on, 0C harmony channel, 0D melody channel, 0E-10 parameters 11-13,
// 11 mute, 12-14 volume, 15-17 pan, 18-1A detune of the harmony notes 1-3, 1B the number of the board (0, 1).

import { YAMAHA, XG_MODEL, OFF, NOT_CHECKED, wire, xg, withBoard } from './yamaha-plg-board.js';

export const KEY = 'plgvh', SETTING = 'plgVh', SIZE = 28;
const TYPE = 0, PART = 11, HARMONY = 12, MELODY = 13, MUTE = 17, BOARD = 27;
/** The types: number, name, the choices of Mode, the parameters it lacks. */
export const TYPES = [
  [0x00, 'Thru', [], []],
  [0x59, 'Vocoder', ['no transposition', 'automatic', '-3 octaves', '-2 octaves', '-1 octave', '+1 octave', '+2 octaves', '+3 octaves'], []],
  [0x5a, 'Chordal', ['duet above', 'duet below', 'duet above + bass', 'trio above', 'trio above & below', 'trio below', 'trio above & below + bass', 'quartet above', 'quartet above & below', 'quartet below'], []],
  [0x5b, 'Detune', ['low (7 cents)', 'mid-low (11 cents)', 'mid-high (15 cents)', 'high (20 cents)'], [2, 5, 6, 7, 8, 9]],
  [0x5c, 'Chromatic', ['octave below', '3rd below', '5th below', 'unison', '3rd above', '5th above', 'octave above'], []],
];
const typeOf = (d) => TYPES.find((t) => t[0] === d[TYPE]) ?? TYPES[0];
const DEFAULTS = [0, 0, 0, 64, 0, 1, 1, 84, 44, 64, 39, 47, 0];
const place = (n) => (n <= 10 ? n : n + 3); // parameter n in the data
/** The address of a place of the data, or null: a controller. */
const low = (at) => (at === TYPE ? 0 : at < PART ? at + 1 : at === PART ? 0x0c : at <= MELODY ? 0x14 + at - HARMONY : at < MUTE ? 0x20 + at - 14 : null);
const placeOf = (l) => (l >= 2 && l <= 0x0b ? l - 1 : l === 0x0c ? PART : l === 0x14 || l === 0x15 ? HARMONY + l - 0x14 : l >= 0x20 && l <= 0x22 ? 14 + l - 0x20 : null);
const NRPN = { [MUTE]: [0, 0], ...Object.fromEntries([16, 32, 48].flatMap((first, g) => [0, 1, 2].map((i) => [18 + 3 * g + i, [2, first + i]]))) };

// ------------------------------------------------------------------ messages
const address = (d, at) => [4, d[BOARD], low(at)];
/** The message of one place of the data; null: a controller while the harmony channel is off. */
export function message(ctx, d, at) {
  if (at === TYPE) return xg(ctx, address(d, at), [d[TYPE], 0]);
  if (low(at) !== null) return xg(ctx, address(d, at), [d[at]]);
  if (d[HARMONY] > 15) return null;
  const s = 0xb0 | d[HARMONY], [msb, lsb] = NRPN[at];
  return [[s, 99, msb], [s, 98, lsb], [s, 6, d[at]], [s, 99, 127], [s, 98, 127]];
}
/** A message of the board: { board, cells: [[place, value], ...] }, or null. */
export function parse(raw) {
  if (!raw || raw.length < 9 || raw[0] !== 0xf0 || raw[1] !== YAMAHA || raw[3] !== XG_MODEL || raw[raw.length - 1] !== 0xf7) return null;
  const kind = raw[2] & 0xf0, isBulk = kind === 0, from = isBulk ? 6 : 4;
  if ((!isBulk && kind !== 0x10) || raw[from] !== 4 || raw[from + 1] > 1) return null;
  const l = raw[from + 2], data = Array.from(raw.slice(from + 3, isBulk ? -2 : -1));
  if (!data.length || (isBulk && (raw[4] * 128 + raw[5] !== data.length || Array.from(raw.slice(4, -1)).reduce((s, x) => s + x, 0) & 127))) return null;
  const cells = data.flatMap((v, i) => (l + i === 0 ? [[TYPE, TYPES.some((t) => t[0] === v) ? v : 0]] : placeOf(l + i) === null ? [] : [[placeOf(l + i), v]]));
  return cells.length ? { board: raw[from + 1], cells } : null;
}
export const isBoard = (raw) => !!parse(raw);

// ------------------------------------------------------------------ parameters
const range = (n) => Array.from({ length: n }, (_, i) => i), plus = (v) => (v > 0 ? `+${v}` : String(v)), signed = { bias: 64, min: -64, max: 63, format: plus };
const choices = (...names) => ({ max: names.length - 1, options: names.map((n, i) => [i, n]) }), ON = { ...choices('off', 'on'), control: 'switch' };
const channels = { control: 'list', options: [...range(16).map((c) => [c, String(c + 1)]), [OFF, 'off']] };
const AUTO = 'Works with Harmony Gender Type Auto.', LEAD = 'Not while Lead Gender Type is off.', SEMI = { max: 12, format: (v) => `${v} semitone${v === 1 ? '' : 's'}` };
const q = (key, label, group, offset, more) => ({ key, label, group, section: 'board', offset, size: 1, min: 0, max: 127, ...more });
/** Parameter n of the effect: hidden for the types that lack it. */
const fx = (n, key, label, group, more = {}) => q(key, label, group, place(n), { ...more, dynamic: (d) => (d[TYPE] === 0 || typeOf(d)[3].includes(n) ? { hidden: true } : more.dynamic?.(d) ?? {}) });
const balance = (v) => (v === 64 ? 'L=H' : v < 64 ? `L${64 - v}>H` : `L<H${v - 64}`);
const pan = (v) => (v === 0 ? 'Random' : v === 64 ? 'C' : v < 64 ? `L${64 - v}` : `R${v - 64}`);
export function setType(d) { DEFAULTS.forEach((v, i) => { d[place(i + 1)] = v; }); }
const paramsFor = (parts) => [
  q('type', 'Harmony Type', 'Effect', TYPE, { max: 0x5c, control: 'list', relayout: true, options: TYPES.map(([v, n]) => [v, n]), after: setType, help: 'Vocoder: sings the notes you play. Chordal: harmonies for the chords you play. Detune: a chorus. Chromatic: one fixed interval. A new type starts with the values of the manual.' }),
  q('part', 'Insert Part', 'Effect', PART, { control: 'list', options: [...range(parts).map((p) => [p, `Part ${p + 1}`]), [64, 'AD1'], [65, 'AD2'], [OFF, 'off']], help: 'The part the effect works on: AD1 for a microphone at input 1.' }),
  q('board', 'Board', 'Effect', BOARD, { ...choices('first', 'second'), help: 'Which PLG100-VH, if the unit has two.' }),
  q('harmonyCh', 'Harmony Channel', 'Channels', HARMONY, { ...channels, help: 'The channel of the notes and chords for the harmony. No other part should play it.' }),
  q('melodyCh', 'Melody Channel', 'Channels', MELODY, { ...channels, help: 'The channel whose notes give the pitch of the lead voice (Lead Pitch Correction).' }),
  fx(1, 'mode', 'Mode', 'Harmony', { control: 'list', dynamic: (d) => { const modes = typeOf(d)[2]; return { max: modes.length - 1, options: modes.map((n, i) => [i, n]) }; } }),
  fx(10, 'balance', 'Lead/Harmony Balance', 'Harmony', { min: 1, format: balance }),
  fx(3, 'leadType', 'Lead Gender Type', 'Lead voice', { ...choices('off', 'unison', 'male', 'female'), help: 'With a lead voice, two harmony notes are left of three.' }),
  fx(4, 'leadDepth', 'Lead Gender Depth', 'Lead voice', { ...signed, help: LEAD }), fx(5, 'pitch', 'Lead Pitch Correction', 'Lead voice', { ...ON, help: `The lead voice takes the pitch of the notes on the melody channel. ${LEAD}` }),
  fx(2, 'gender', 'Harmony Gender Type', 'Harmony gender', { ...choices('off', 'Auto'), help: 'Auto: harmonies get the other gender than the singer.' }),
  fx(6, 'upperAt', 'Upper Threshold', 'Harmony gender', { ...SEMI, help: `Harmonies up to this far above the melody keep their gender. ${AUTO}` }), fx(8, 'upperDepth', 'Upper Gender Depth', 'Harmony gender', { ...signed, help: AUTO }),
  fx(7, 'lowerAt', 'Lower Threshold', 'Harmony gender', { ...SEMI, help: `Harmonies up to this far below the melody keep their gender. ${AUTO}` }), fx(9, 'lowerDepth', 'Lower Gender Depth', 'Harmony gender', { ...signed, help: AUTO }),
  fx(11, 'vibDepth', 'Vibrato Depth', 'Vibrato'), fx(12, 'vibRate', 'Vibrato Rate', 'Vibrato'), fx(13, 'vibDelay', 'Vibrato Delay', 'Vibrato'),
  q('mute', 'Harmony Mute', 'Harmony notes', MUTE, { max: 127, options: [[0, 'off'], [127, 'on']], control: 'switch' }),
  ...range(3).flatMap((i) => [q(`volume${i + 1}`, `Harmony ${i + 1} Volume`, 'Harmony notes', 18 + i), q(`pan${i + 1}`, `Harmony ${i + 1} Pan`, 'Harmony notes', 21 + i, { format: pan }), q(`detune${i + 1}`, `Harmony ${i + 1} Detune`, 'Harmony notes', 24 + i, signed)]),
];
export const init = () => { const d = new Uint8Array(SIZE); d[TYPE] = 0x59; setType(d); d[PART] = d[HARMONY] = d[MELODY] = OFF; d.fill(127, 18, 21); d.fill(64, 21, 27); return d; };

// ------------------------------------------------------------------ the page
const PLACES = range(BOARD), single = (m) => (!m ? [] : Array.isArray(m[0]) ? m : [m]);
const effectMessages = (d, ctx) => PLACES.filter((at) => low(at) !== null).map((at) => message(ctx, d, at));
export const boardMessages = (d, ctx) => [...effectMessages(d, ctx), ...PLACES.filter((at) => low(at) === null).flatMap((at) => single(message(ctx, d, at)))];
export function apply(msgs, base = init()) {
  const d = Uint8Array.from(base), read = msgs.map(parse).filter(Boolean), board = read[0]?.board;
  for (const x of read) if (x.board === board) for (const [at, v] of x.cells) d[at] = v;
  if (read.length) d[BOARD] = board;
  return { data: d, count: read.length };
}
const pageObject = (parts) => ({
  key: KEY, page: 'PLG100-VH', icon: '♫', label: 'PLG100-VH settings', size: SIZE, cols: 2, init, mainlib: false, params: paramsFor(parts),
  sendParam: (p, _v, d, ctx) => {
    if (p.key === 'board') return null;
    return p.key === 'type' ? [TYPE, ...range(13).map((i) => place(i + 1))].map((at) => message(ctx, d, at)) : message(ctx, d, p.offset);
  },
  layout: ['Effect', 'Channels', 'Harmony', 'Lead voice', 'Harmony gender', 'Vibrato', 'Harmony notes'].map((group) => ({ group })),
  groupInfo: { 'Harmony notes': { note: 'Counted from the lowest note. They go over the harmony channel: select it first. The manual gives no start values for the volumes.' } },
  name: (d) => typeOf(d)[1],
  note: `${NOT_CHECKED} Send only: the page does not read the board.`,
  sendAll: { label: 'Send to the board', title: 'Send all settings of the page', memory: false, build: (d, ctx) => boardMessages(d, ctx) },
  toSyx: (d, ctx) => effectMessages(d, ctx).flat(),
  fromSyx: (msgs) => { const r = apply(msgs); return r.count ? r.data : null; },
});
/** The definition of a unit with the board's page; parts: how many parts the unit has. */
export const withPlgVh = (def, name, parts) => withBoard(def, {
  setting: SETTING, label: 'A PLG100-VH board is fitted', help: `Adds the page PLG100-VH. The ${name} does not tell over MIDI which boards it has.`,
  coverage: 'Also edits a PLG100-VH plug-in board (vocal harmony), from its manual.',
  isBoard, items: (msgs) => [{ key: 'plgvh', label: 'PLG100-VH settings', name: '', object: KEY, msgs }], objects: [pageObject(parts)],
  gap: (b) => (isBoard(b) ? wire(b) + 10 : 0),
});
