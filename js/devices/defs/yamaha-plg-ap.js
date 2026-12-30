// The PLG150-AP plug-in board (acoustic piano) as a page of the units that can carry it, from its manual and its own program
// (docs/devices/yamaha-plg150ap.md). It has 64 preset voices and offsets to them, no voice memory: the page is a set of settings.
//
// Object data: 00 voice (0-63), 01 velocity curve, 02 the part the board plays (0-15, 7F off), 03-1B the offsets of the part (61 pp 00-18).

import { YAMAHA, PARTS, wire, dev, partOptions, needPart, XG_HOST, withBoard } from './yamaha-plg-board.js';

export const KEY = 'plgap', SETTING = 'plgAp', MODEL = 0x67, BANK = [32, 1];
export const VOICE = 0, CURVE = 1, ASSIGN = 2, PART = 3, PART_SIZE = 0x19, SIZE = PART + PART_SIZE;
const CHECKED = 'Checked with the board\'s own program in an emulator, not with the board.';

/** The preset voices, each with the offsets it has a use for: r reverb, c chorus, f LFO frequency, d LFO depth, b feedback, w dry/wet, o offset, v drive, k clip curve, t delay time. */
export const VOICES = ['CFGrand', 'CFBrite', 'CFLove', 'CFRock', 'CFGrnd2', 'CFR&R', 'CFDark', 'CFGrnd3', 'CFTack1', 'CFMono', 'CFRckMn', 'CFLovMn', 'OldBlue', '1968:wvk', 'CFOct1', 'CFOct2', 'CFTack2', 'CFHonky', 'CFHouse', 'BndPass:c',
  'Squishy:bwt', '1960s:wvk', 'Dulcim:rc', 'Reversd:cwvk', 'Engulf:cwvk', 'Cycling:cfdbwo', 'Harmony:cbwt', 'Haunted:cbwt', 'Drops:bwt', 'S&H Pno:rcfd', 'CQuencd:rcbwt', 'InSpace:rcbwt'].map((x) => x.split(':'));
const STRETCH = VOICES.length, COUNT = 2 * STRETCH;
export const voiceName = (i) => `${VOICES[i % STRETCH][0]}${i < STRETCH ? '' : '*'}`;
const uses = (i, letter) => (VOICES[i % STRETCH]?.[1] ?? '').includes(letter);

// ------------------------------------------------------------------ messages
const change = (ctx, addr, bytes) => [0xf0, YAMAHA, 0x10 | dev(ctx), MODEL, ...addr, ...bytes, 0xf7];
const bulk = (ctx, addr, data) => { const body = [data.length >> 7, data.length & 127, ...addr, ...data]; return [0xf0, YAMAHA, dev(ctx), MODEL, ...body, -body.reduce((s, x) => s + x, 0) & 127, 0xf7]; };
export const assignMsg = XG_HOST('unit').assign(7);
/** A message of the board: { at (its place in the page's data), part (or null), data }, or null. The PLG150-DR and PC have other addresses of the same model. */
export function parse(raw) {
  if (!raw || raw.length < 9 || raw[0] !== 0xf0 || raw[1] !== YAMAHA || raw[3] !== MODEL || raw[raw.length - 1] !== 0xf7) return null;
  const kind = raw[2] & 0xf0, isBulk = kind === 0;
  if (!isBulk && kind !== 0x10) return null;
  const from = isBulk ? 6 : 4, [h, m, l] = raw.slice(from, from + 3), data = Array.from(raw.slice(from + 3, isBulk ? -2 : -1));
  if (!data.length || (isBulk && (raw[4] * 128 + raw[5] !== data.length || Array.from(raw.slice(4, -1)).reduce((s, x) => s + x, 0) & 127))) return null;
  if (h === 1 && m === 0 && l === 0 && data.length === 1) return { at: CURVE, part: null, data };
  return h === 0x61 && m < PARTS && l + data.length <= PART_SIZE ? { at: PART + l, part: m, data } : null;
}
export const isBoard = (raw) => !!parse(raw);

// ------------------------------------------------------------------ parameters
const plus = (v) => (v > 0 ? `+${v}` : String(v)), ZERO = 0x2000;
const p = (key, label, group, offset, more) => ({ key, label, group, section: 'board', offset, size: 1, min: 0, max: 127, ...more });
/** An offset that some voices have no use for: hidden for these. */
const only = (letter) => (letter ? { dynamic: (d) => (uses(d[VOICE], letter) ? {} : { hidden: true }) } : {});
const one = (key, label, group, l, letter, help) => p(key, label, group, PART + l, { bias: 64, min: -64, max: 63, format: plus, help, ...only(letter) });
const wide = (key, label, group, l, letter, help, most = 127) => {
  const at = PART + l;
  return p(key, label, group, at, { size: 2, get: (d) => d[at] * 128 + d[at + 1] - ZERO, set: (d, v) => { d[at] = (v + ZERO) >> 7; d[at + 1] = (v + ZERO) & 127; }, min: -most, max: most, format: plus, help, ...only(letter) });
};
const CURVES = ['Normal', 'Soft 1', 'Soft 2', 'Soft 3', 'Hard 1', 'Hard 2', 'Cross 1', 'Cross 2'], EQ = 'More or less than the voice', FX = 'Effects, more or less than the voice';
const PARAMS = [
  p('assign', 'Part Assign', 'Board', ASSIGN, { control: 'list', options: partOptions, help: 'The part the board plays. On the unit: UTIL, PLUGIN, PLG150-AP, PartAssign.' }),
  p('voice', 'Voice', 'Board', VOICE, { max: COUNT - 1, control: 'list', relayout: true, options: Array.from({ length: COUNT }, (_, i) => [i, `${String(i + 1).padStart(2, '0')} ${voiceName(i)}`]), help: 'Voices with * have equal temperament, the others the stretched tuning of a piano.' }),
  p('curve', 'Velocity Curve', 'Board', CURVE, { max: 7, options: CURVES.map((n, i) => [i, n]), help: 'Soft: loud with a light touch. Hard: loud with a strong touch only. Cross 1 and 2: for two layered voices, 1 for the strong and 2 for the light touch.' }),
  p('pfMode', 'PF Mode', 'Pedal', PART + 4, { max: 1, options: [[0, 'off'], [1, 'on']], control: 'switch', relayout: true, help: 'The sound of a piano\'s damper pedal. Not for a part in mono.' }),
  p('susCurve', 'Sustain Curve', 'Pedal', PART + 5, { max: 1, options: [[0, 'Normal'], [1, 'Step']], help: 'Normal: the damper pedal works by degrees. Step: on or off.', dynamic: (d) => (d[PART + 4] ? {} : { hidden: true }) }),
  one('bassFreq', 'Bass Frequency', EQ, 0), one('bassGain', 'Bass Gain', EQ, 1), one('trebleFreq', 'Treble Frequency', EQ, 2), one('trebleGain', 'Treble Gain', EQ, 3),
  wide('reverb', 'Reverb Send', FX, 6, 'r'), wide('chorus', 'Chorus Send', FX, 8, 'c'),
  wide('lfoFreq', 'Insertion LFO Frequency', FX, 0x0a, 'f'), wide('lfoDepth', 'Insertion LFO Depth', FX, 0x0c, 'd'), one('feedback', 'Insertion Feedback', FX, 0x0e, 'b'),
  wide('dryWet', 'Insertion Dry/Wet', FX, 0x0f, 'w', 'Higher: more effect.'), wide('offset', 'Insertion Offset', FX, 0x11, 'o'), wide('drive', 'Insertion Drive', FX, 0x13, 'v'),
  wide('clip', 'Insertion Clip Curve', FX, 0x15, 'k', 'Higher: a harder edge.'), wide('delay', 'Insertion Delay Time', FX, 0x17, 't', 'In tenths of a millisecond.', 7149),
];
export const init = () => { const d = new Uint8Array(SIZE); d.fill(64, PART); d[PART + 4] = 1; d[PART + 5] = 0; for (const l of [6, 8, 0x0a, 0x0c, 0x0f, 0x11, 0x13, 0x15, 0x17]) d[PART + l + 1] = 0; return d; };

// ------------------------------------------------------------------ the page
const voiceMsgs = (d, ctx, host) => host.choose(ctx, d[ASSIGN], [...BANK, d[VOICE]]);
const settings = (d, ctx, part) => [change(ctx, [1, 0, 0], [d[CURVE]]), bulk(ctx, [0x61, part, 0], d.subarray(PART, PART + 4)), bulk(ctx, [0x61, part, 4], d.subarray(PART + 4, SIZE))];
/** The whole page to the board: the part, its voice, the offsets. */
export function boardMessages(d, ctx, host = XG_HOST('unit')) {
  needPart(d[ASSIGN]);
  return [...(host.fixed ? [] : [assignMsg(ctx, d[ASSIGN])]), ...voiceMsgs(d, ctx, host), ...settings(d, ctx, d[ASSIGN])];
}
export function apply(msgs, base = init()) {
  const d = Uint8Array.from(base), read = msgs.map(parse).filter(Boolean), part = read.find((x) => x.part !== null)?.part;
  for (const x of read) if (x.part === null || x.part === part) d.set(x.data, x.at);
  if (part !== undefined) d[ASSIGN] = part;
  return { data: d, count: read.length };
}
const pageObject = (host) => ({
  key: KEY, page: 'PLG150-AP', icon: '♪', label: 'PLG150-AP settings', size: SIZE, cols: 2, init, mainlib: false,
  params: PARAMS.map((x) => (x.key === 'assign' && host.fixed ? { ...x, options: host.parts, help: host.partHelp } : x)),
  sendParam: (x, _v, d, ctx) => {
    if (x.key === 'assign') return host.fixed ? null : assignMsg(ctx, d[ASSIGN]);
    if (x.key === 'curve') return change(ctx, [1, 0, 0], [d[CURVE]]);
    if (d[ASSIGN] >= PARTS) return null;
    return x.key === 'voice' ? voiceMsgs(d, ctx, host) : change(ctx, [0x61, d[ASSIGN], x.offset - PART], d.subarray(x.offset, x.offset + x.size));
  },
  layout: ['Board', 'Pedal', EQ, FX].map((group) => ({ group })),
  groupInfo: { [EQ]: { note: 'Added to the equalizer of the voice.' }, [FX]: { note: 'Only the settings that the voice has a use for.' } },
  name: (d) => voiceName(d[VOICE]),
  note: (ctx) => `${ctx?.data?.[KEY]?.[ASSIGN] >= PARTS ? host.noPart : ''}${host.setup ?? ''}${CHECKED} Send only: the unit passes no answers of the board on.`,
  sendAll: { label: 'Send to the board', title: 'Send the part, the voice and all settings; no memory is changed', memory: false, build: (d, ctx) => boardMessages(d, ctx, host) },
  toSyx: (d, ctx) => settings(d, ctx, d[ASSIGN] < PARTS ? d[ASSIGN] : 0).flat(),
  fromSyx: (msgs) => { const r = apply(msgs); return r.count ? r.data : null; },
});
/** The definition of a unit with the board's page. */
export const withPlgAp = (def, name, host = XG_HOST(name)) => withBoard(def, {
  setting: SETTING, label: 'A PLG150-AP board is fitted', help: `Adds the page PLG150-AP. The ${name} does not tell over MIDI which boards it has.`,
  coverage: 'Also edits a PLG150-AP plug-in board: part, 64 piano voices, their offsets.',
  isBoard, items: (msgs) => [{ key: 'plgap', label: 'PLG150-AP settings', name: '', object: KEY, msgs }], objects: [pageObject(host)],
  gap: (b, ctx) => {
    if (b[0] !== 0xf0 || b[1] !== YAMAHA) return 0;
    if (isBoard(b)) return wire(b) + 10;
    return host.chooses(b, ctx?.data?.[KEY]?.[ASSIGN]) ? wire(b) + 100 : 0; // it loads a voice
  },
});

