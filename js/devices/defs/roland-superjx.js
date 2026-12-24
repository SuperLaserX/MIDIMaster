// What the Roland JX-10 and MKS-70 share: the patch of two tones, the memory cartridge (M-64C) and its messages. From the
// units' own operating systems (JX-10 2.30, MKS-70 1.08 and 1.03), run in an emulator; docs/devices/roland-jx10.md and
// roland-mks70.md. The tone is the JX-8P's: roland-jx-tone.js.
import { programList } from '../generic/program-list.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy as tidyReport, clamp } from './translate-helpers.js';
import * as T from './roland-jx-tone.js';

const { upTo, TONE } = T;
export const MODEL = 0x24, TONES = 50, PATCHES = 64, REC = 48;
/** The patch as edited here: 0-52 as the MKS-70's messages number them, 53-60 what only the JX-10 has. */
export const PATCH = 61, SENT = 53, PNAME = 18;
export const sevens = (d) => Array.from(d, (v) => v & 127);
export const nibbles = (d) => Array.from(d).flatMap((v) => [v >> 4 & 15, v & 15]);
export const joined = (n) => Uint8Array.from({ length: n.length >> 1 }, (_, i) => (n[2 * i] & 15) << 4 | (n[2 * i + 1] & 15));
export const patchLabel = (i) => `${'ABCDEFGH'[i >> 3]}${(i & 7) + 1}`;

// ------------------------------------------------------------------ what the display writes
/** Where the display's 0-99 goes up, for 0-127; and its -50 to +50. */
const RISE = '0101111110111011110111011110111011110111011110111011110111011111011101110111101110111101110111101110111101110111111111111111000';
const RISE50 = '1111101110111101110111101110111101110111101110111101110111111010101111110111011110111011110111011110111011110111011110111011111';
const climb = (s, from) => { const out = [from]; for (const c of s) out.push(out.at(-1) + Number(c)); return out; };
const LEVELS = climb(RISE, 0), CENTRED = climb(RISE50, -50);
const signed = (v) => (v > 0 ? `+${v}` : String(v));
export const levelText = (v) => String(LEVELS[v]);
export const centredText = (v) => (v === 63 ? '-0' : signed(CENTRED[v]));
const NOTES = ['A', 'A#', 'B', 'C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#'];
/** A split point: 0 is the lowest key of an 88-key keyboard, A0. */
export const keyText = (v) => `${NOTES[v % 12]}${Math.floor((v + 9) / 12)}`;

// ------------------------------------------------------------------ names
export const names = (size, chars) => ({
  get: (d) => String.fromCharCode(...Array.from(d.slice(0, size), (c) => ((c &= 127) < 32 || c > 126 ? 32 : c))).trimEnd(),
  set: (d, text) => { const out = Uint8Array.from(d); for (let i = 0; i < size; i++) out[i] = chars.includes(text[i] ?? ' ') ? (text[i] ?? ' ').charCodeAt(0) : 32; return out; },
});
export const patchName = (d) => names(PNAME, '').get(d);

// ------------------------------------------------------------------ the patch
export const ASSIGN = [[0, 'Poly 1'], [4, 'Poly 2'], [1, 'Unison 1'], [5, 'Unison 2'], [2, 'Mono 1'], [6, 'Mono 2']];
const BEND = [2, 3, 4, 7];
const from7 = (v) => (v & 64 ? (v & 127) - 128 : v & 127);
/** Six ways: the key mode, and what Dual does instead when X-fade or T-voice is on. */
const modeOf = (d) => (d[24] === 0 && d[51] ? 3 + d[51] : d[24]);
const within = (v, lo, hi, or) => (v >= lo && v <= hi ? v : or);

export function tidyPatch(d) {
  const o = Uint8Array.from({ length: PATCH }, (_, i) => d[i] ?? DEFAULTS[i]);
  for (let i = 0; i < SENT; i++) o[i] &= 127;
  for (let i = 0; i < PNAME; i++) if (o[i] < 32 || o[i] > 126) o[i] = 32;
  o[23] &= 0x60; o[24] &= 3; o[51] = o[24] === 0 && o[51] <= 2 ? o[51] : 0; o[52] &= 1; o[50] &= 1; if (o[48] > 2) o[48] = 0;
  for (const at of [29, 38]) { if (o[at] > 99) o[at] = 0; if (!ASSIGN.some(([v]) => v === o[at + 2])) o[at + 2] = 0; for (const k of [4, 6, 7]) o[at + k] &= 1; o[at + 8] = 0; const s = from7(o[at + 1]); o[at + 1] = Math.max(-24, Math.min(24, s)) & 127; }
  o[53] = within(o[53], 0, 16, 16); o[54] = within(o[54], 0, 16, 16); for (let i = 55; i < 59; i++) o[i] = within(o[i], 0, 128, 128); o[59] = within(o[59], 0, 4, 4); o[60] = within(o[60], 0, 127, 39);
  return o;
}
const DEFAULTS = (() => {
  const d = new Uint8Array(PATCH).fill(32, 0, PNAME);
  d.set([64, 64, 39, 38, 0, 0, 0, 127, 0, 0, 0], 18);
  for (const at of [29, 38]) d.set([0, 0, 0, 64, 1, 0, 0, 1, 0], at);
  d.set([100, 0, 64, 0, 0, 0, 16, 16, 128, 128, 128, 128, 4, 39], 47); d[38] = 1;
  return d;
})();
export const initPatch = () => { const d = Uint8Array.from(DEFAULTS); d.set(Array.from('INIT PATCH', (c) => c.charCodeAt(0))); return d; };

/** Into the 48 bytes of the memories. `old`: the record there, whose unused bits stay. */
export function pack(w) {
  const r = new Uint8Array(REC), b = (v, bit) => (v >> bit & 1) << 7, s8 = (v) => from7(v) & 255;
  r.set(sevens(w.slice(0, PNAME)));
  r.set([w[18] | b(w[23], 5), w[19], w[20] | b(w[24], 1), w[21] | b(w[24], 0), w[22], w[25], w[26] | b(w[51], 1), w[27] | b(w[51], 0), w[28] | b(w[23], 6),
    w[29] | b(w[33], 0), s8(w[30]), w[32], w[34] | b(w[35], 0), w[36] & 1, w[38] | b(w[42], 0), s8(w[39]), w[41], w[43] | b(w[44], 0), w[45] & 1,
    w[47] | b(w[48], 1), w[49] | b(w[48], 0), w[31] << 5 | w[53], w[40] << 5 | w[54], w[55], w[56], w[57], w[58], w[60] | b(w[50], 0), w[59], w[52] & 1], PNAME);
  return r;
}
/** The patch in 48 bytes. */
export function unpack(r) {
  const w = Uint8Array.from(DEFAULTS), lo = (i) => r[i] & 127, hi = (i) => r[i] >> 7;
  for (let i = 0; i < PNAME; i++) w[i] = lo(i);
  w[18] = lo(18); w[19] = lo(19); w[20] = lo(20); w[21] = lo(21); w[22] = lo(22); w[23] = hi(18) << 5 | hi(26) << 6; w[24] = hi(20) << 1 | hi(21); w[25] = lo(23); w[26] = lo(24); w[27] = lo(25); w[28] = lo(26);
  for (const [at, x, key] of [[29, 27, 39], [38, 32, 40]]) { w[at] = lo(x); w[at + 1] = lo(x + 1); w[at + 2] = r[key] >> 5; w[at + 3] = lo(x + 2); w[at + 4] = hi(x); w[at + 5] = lo(x + 3); w[at + 6] = hi(x + 3); w[at + 7] = r[x + 4] & 1; w[at + 24 - (at === 38 ? 8 : 0)] = r[key] & 31; }
  w[47] = lo(37); w[48] = hi(37) << 1 | hi(38); w[49] = lo(38); w[50] = hi(45); w[51] = hi(24) << 1 | hi(25); w[52] = r[47] & 1;
  w[55] = r[41]; w[56] = r[42]; w[57] = r[43]; w[58] = r[44]; w[59] = r[46]; w[60] = lo(45);
  return tidyPatch(w);
}

export const PG = { play: 'Key mode and balance', split: 'Split points', bend: 'Portamento and bender', after: 'Aftertouch', chase: 'Chase play', send: 'MIDI send' };
const halfName = (x) => (x.length === 1 ? `Tone ${x}` : `${x} tone`);
/** The settings, with the unit's own words. upper / lower: ['UPPER', 'Upper'], ['LOWER', 'Lower'] on the JX-10. */
export function patchParams({ upper, lower, balance, jx10 = false }) {
  const fader = (key, label, group, offset, help, more = {}) => ({ key, label, group, offset, size: 1, min: 0, max: 127, control: 'fader', format: levelText, help, ...more });
  const list = (key, label, group, offset, options, help) => ({ key, label, group, offset, size: 1, options, help });
  const onOff = (key, label, group, offset, help) => list(key, label, group, offset, [[0, 'OFF'], [1, 'ON']], help);
  const half = (side, k, at, short) => {
    const group = side, off = (b) => at + b;
    return [
      { ...list(`${k}Tone`, 'TONE', group, off(0), null, `1-50 the memory's, 51-100 presets. ${short} TONE NUMBER on the display.`), ...programList({ object: 'tone', count: 100, label: (v) => (v < TONES ? String(v + 1) : `${v + 1} ${PRESET_NAMES[v - TONES]}`), slot: (v) => (v < TONES ? [0, v] : null) }) },
      { key: `${k}Shift`, label: 'CHROMATIC SHIFT', group, offset: off(1), size: 1, min: -24, max: 24, format: signed, get: (d) => from7(d[off(1)]), set: (d, v) => { d[off(1)] = v & 127; }, help: 'In semitones.' },
      list(`${k}Assign`, 'KEY ASSIGN', group, off(2), ASSIGN, 'How the keys share this tone\'s six voices.'),
      fader(`${k}Detune`, 'UNISON DETUNE', group, off(3), 'How far the voices of a unison are apart.', { format: centredText }),
      onOff(`${k}Hold`, 'HOLD', group, off(4), 'Whether the hold pedal works on this tone.'),
      fader(`${k}Lfo`, 'LFO MOD DEPTH', group, off(5), 'How much LFO the modulation adds.'),
      onOff(`${k}Porta`, 'PORTAMENTO', group, off(6), 'Whether this tone glides.'),
      onOff(`${k}Bend`, 'BENDER', group, off(7), 'Whether this tone follows the bender.'),
    ];
  };
  const [a, b] = [upper, lower];
  return [
    { ...list('mode', 'KEY MODE', PG.play, 24, [[0, 'Dual'], [1, 'Split'], [2, `${a[1]} whole`], [3, `${b[1]} whole`], [4, 'X-fade'], [5, 'T-voice']], 'X-fade: how hard you play moves from one tone to the other. T-voice: how hard you play selects the tone.'),
      get: modeOf, set: (d, v) => { d[24] = v > 3 ? 0 : v; d[51] = v > 3 ? v - 3 : 0; } },
    fader('balance', 'BALANCE', PG.play, 18, `The level of the two tones against each other. ${balance} BALANCE on the display.`),
    fader('detune', 'DUAL DETUNE', PG.play, 19, 'How far the two tones are apart.', { format: centredText }),
    fader('volume', 'TOTAL VOLUME', PG.play, 25, 'The level of the patch.'),
    { key: 'splitUp', label: 'UPPER SPLIT POINT', group: PG.split, offset: 20, size: 1, min: 7, max: 83, format: keyText, help: `The lowest key of ${a[1].length === 1 ? 'tone A' : 'the Upper tone'}. With T-voice it is the threshold of the velocity: E1 low, G#7 high.` },
    { key: 'splitLo', label: 'LOWER SPLIT POINT', group: PG.split, offset: 21, size: 1, min: 6, max: 82, format: keyText, help: `The highest key of ${b[1].length === 1 ? 'tone B' : 'the Lower tone'}.` },
    fader('portaTime', 'PORTAMENTO TIME', PG.bend, 22, 'For the tones with PORTAMENTO on.'),
    { ...list('bend', 'BENDER RANGE', PG.bend, 23, [...BEND.map((v, i) => [i, String(v)]), ...(jx10 ? [] : [[4, '12']])], 'In semitones.'),
      get: (d) => (!jx10 && d[52] ? 4 : d[23] >> 5), set: (d, v) => { if (v === 4) d[52] = 1; else { d[23] = v << 5; d[52] = 0; } } },
    fader('afterVib', 'VIB', PG.after, 26, 'Pressing harder adds vibrato. AFTER TOUCH VIB on the display.'), fader('afterBri', 'BRI', PG.after, 27, 'Pressing harder makes it brighter. AFTER TOUCH BRI on the display.'), fader('afterVol', 'VOL', PG.after, 28, 'Pressing harder makes it louder. AFTER TOUCH VOL on the display.'),
    ...half(halfName(a[1]), 'a', 29, a[0]), ...half(halfName(b[1]), 'b', 38, b[0]),
    onOff('chase', 'CHASE PLAY', PG.chase, 50, 'The second tone follows the first after the time, as an echo.'),
    list('chaseMode', 'MODE', PG.chase, 48, [[0, `${a[0][0]}-${b[0].at(0)}`], [1, `${a[0][0]}-${b[0].at(0)}-${b[0].at(0)}`], [2, `${a[0][0]}-${b[0].at(0)}-${a[0][0]}`]], `Which tone sounds after which: ${a[0][0]} ${a[1]}, ${b[0].at(0)} ${b[1]}.`),
    fader('chaseTime', 'TIME', PG.chase, 49, 'The time between them.', { min: 3 }), fader('chaseLevel', 'LEVEL', PG.chase, 47, 'How loud the echoes are.'),
    ...(jx10 ? [
      ...[['a', a], ['b', b]].flatMap(([k, x], i) => {
        const none = (key, label, at, base, help) => ({ key: `${k}${key}`, label: `${x[0]} ${label}`, group: PG.send, offset: at, size: 1, options: upTo(129).map((v) => [v === 0 ? 128 : v - 1, v === 0 ? 'OFF' : base(v - 1)]), help });
        return [
          { key: `${k}SendCh`, label: `${x[0]} CHANNEL`, group: PG.send, offset: 53 + i, size: 1, options: [[16, 'As the MIDI setting'], ...upTo(16).map((v) => [v, String(v + 1)])], help: 'The channel this half of the keyboard sends on with this patch.' },
          none('SendPc', 'PROGRAM', 55 + i, (v) => String(v + 1), 'The program change sent when this patch is selected.'), none('SendVol', 'VOLUME', 57 + i, String, 'The volume sent when this patch is selected.'),
        ];
      }),
      list('sendMode', 'KEY MODE', PG.send, 59, [[4, 'OFF'], [0, 'Split'], [1, 'Upper'], [2, 'Lower'], [3, 'Layer']], 'How the keyboard is shared for the notes it sends. MIDI SEND KEY MODE on the display.'),
      { key: 'sendSplit', label: 'SPLIT', group: PG.send, offset: 60, size: 1, min: 7, max: 83, format: keyText, help: 'MIDI SEND SPLIT on the display.' },
    ] : []),
  ];
}
/** The cards of the patch page. */
export const patchLayout = (upper, lower, jx10) => {
  const card = (group, ...lists) => ({ group, rows: lists.map((keys) => ({ label: '', keys })) });
  const half = (g, k) => card(halfName(g), [`${k}Tone`], [`${k}Shift`, `${k}Detune`, `${k}Lfo`], [`${k}Assign`, `${k}Hold`, `${k}Porta`, `${k}Bend`]);
  return [card(PG.play, ['mode'], ['balance', 'detune', 'volume']), half(upper, 'a'), half(lower, 'b'), card(PG.split, ['splitLo', 'splitUp']), card(PG.bend, ['bend'], ['portaTime']), card(PG.after, ['afterVib', 'afterBri', 'afterVol']),
    card(PG.chase, ['chase', 'chaseMode'], ['chaseTime', 'chaseLevel']), ...(jx10 ? [card(PG.send, ['aSendCh', 'aSendPc', 'aSendVol'], ['bSendCh', 'bSendPc', 'bSendVol'], ['sendMode', 'sendSplit'])] : [])];
};

// ------------------------------------------------------------------ the tone's settings with this display's numbers
const FINE = (p) => ({ ...p, format: centredText });
export const TONE_PARAMS = T.PARAMS.map((p) => (p.key === 'fine2' ? FINE(p) : p.options || p.min !== 0 ? p : { ...p, format: levelText }));

// ------------------------------------------------------------------ the presets in the program EPROM
export const PRESETS = 50;
export const PRESET_NAMES = ['PIANO 1', 'E.GRAND 1', 'PIANO 3', 'CELLO SECT', 'ARCO STRNG', 'LO STRINGS', 'HI STRINGS', 'BEE-THREE', 'ORGAN 1', 'CALIOPE', 'PIPE ORGAN', 'DRYSTLDRUM', 'MUSIC BOX', 'WINDCHIMES', 'E. BASS', 'SYNTH BASS', 'SOUNDTRACK',
  'HOLLOW PAD', 'FLUTE 1', 'FRETNOT 1', 'BIG OL PAD', 'STABBRASS2', 'POLYSYNTH2', 'GOWESTBRS2', 'GOWESTBRS1', 'POLY BRASS', 'GAMELANET', 'CELESTE 2', 'AGOGO BELL', 'SYNDULCIMR', 'GUITARCLAV', 'PERKEPIANO', 'PIANO 4', 'SYNC LEAD',
  'SEQ*1', 'RECORDERS', 'BRIGHT BOW', 'STRINGS 1', 'STRINGS 2', 'CHOIR', 'MAY.S WIND', 'MARIMBA', 'METALLET', 'SYNTHBELL2', 'XMAS BELLS', 'VIBES', 'CHURCHBELL', 'RES BELL', 'KALIMBA 2', 'GOWESTVOX'];
export const findPresets = (image) => {
  if (image.length !== 0x8000) return null;
  const good = (at) => { for (let i = 0; i < T.FIRST; i++) { const c = image[at + i]; if (c < 32 || c > 95) return false; } for (let i = T.FIRST; i < TONE; i++) if (image[at + i] > 127) return false; return true; };
  const name = (at) => String.fromCharCode(...image.subarray(at, at + T.NAME)).trim();
  for (let at = 0; at + PRESETS * TONE <= image.length; at++) {
    if (!good(at) || name(at) !== PRESET_NAMES[0]) continue;
    if (PRESET_NAMES.every((n, i) => good(at + i * TONE) && name(at + i * TONE) === n)) return image.slice(at, at + PRESETS * TONE);
  }
  return null;
};

// ------------------------------------------------------------------ the memory cartridge, M-64C: one image of 8 KB
export const CART = 0x2000, CART_TONES = 0xa0, CART_PATCHES = 0xc26, BLOCK = 128, BLOCKS = 64;
const OP = { WSD: 0x40, RQD: 0x41, DAT: 0x42, ACK: 0x43, EOD: 0x45, ERR: 0x4e, RJC: 0x4f };
export { OP };
const sum = (b) => -b.reduce((x, y) => x + y, 0) & 127;
export const cartMsg = (op, ch, ...body) => [0xf0, 0x41, op, ch & 15, MODEL, ...(op === OP.WSD || op === OP.RQD ? [0x64, 0x1c] : body), 0xf7];
export const isOwn = (b) => b?.[0] === 0xf0 && b[1] === 0x41 && b[4] === MODEL && b.length > 5 && b.at(-1) === 0xf7;
/** The 128 bytes of a DAT message, null for a damaged one. */
export const blockOf = (b) => { if (!isOwn(b) || b[2] !== OP.DAT || b.length !== 263) return null; const n = b.slice(5, -2); return sum(n) === b[261] && n.every((v) => v < 16) ? joined(n) : null; };
/** The whole image as it is written: announced, 64 blocks, ended. */
export const cartMsgs = (ch, image) => [cartMsg(OP.WSD, ch), ...upTo(BLOCKS).map((k) => { const n = nibbles(image.subarray(k * BLOCK, k * BLOCK + BLOCK)); return cartMsg(OP.DAT, ch, ...n, sum(n)); }), cartMsg(OP.EOD, ch)];
/** Every whole image among the messages. */
export function cartImages(msgs) {
  const out = []; let part = [];
  for (const m of msgs) {
    if (!isOwn(m)) continue;
    const b = blockOf(m);
    if (b) { part.push(b); if (part.length === BLOCKS) { const im = new Uint8Array(CART); part.forEach((x, i) => im.set(x, i * BLOCK)); if (isCart(im)) out.push(im); part = []; } } else part = [];
  }
  return out;
}
/** A cartridge the units know (its first two bytes), without the byte that makes them run a program from it. */
export const isCart = (im) => im?.length === CART && im[0] === 0xa5 && im[1] === 0x2c && im[CART - 1] !== 0xa5;
export const cartTone = (im, i) => im.slice(CART_TONES + TONE * i, CART_TONES + TONE * i + TONE);
export const cartPatch = (im, i) => im.slice(CART_PATCHES + REC * i, CART_PATCHES + REC * i + REC);
export const withTone = (im, i, d) => { const o = Uint8Array.from(im); o.set(d, CART_TONES + TONE * i); return o; };
export const withPatch = (im, i, r) => { const o = Uint8Array.from(im); o.set(r, CART_PATCHES + REC * i); return o; };

// ------------------------------------------------------------------ one tone or patch for a memory (the MKS-70 stores it)
export const storeMsg = (ch, kind, i, d) => [0xf0, 0x41, 0x37, ch & 15, MODEL, kind === 'tone' ? 0x20 : 0x30, 1, 0, i, ...(kind === 'tone' ? sevens(d) : nibbles(d)), 0xf7];
/** {kind, i, data: a tone, or a patch as edited here} | null */
export function storeOf(b) {
  if (!isOwn(b) || b[2] !== 0x37 || b[6] !== 1 || b[7] !== 0) return null;
  if (b[5] === 0x20 && b.length === 69 && b[8] < TONES) return { kind: 'tone', i: b[8], data: T.tidyTone(b.slice(9, -1)) };
  if (b[5] === 0x30 && b.length === 106 && b[8] < PATCHES) return { kind: 'patch', i: b[8], data: unpack(joined(b.slice(9, -1))) };
  return null;
}

/** The sounds of a cartridge image as Branch Library items, each as the message that stores it (roland-mks70.js; the JX-10 puts them into the image). */
export const cartItems = (im, ch, key, places) => [
  ...upTo(TONES).map((i) => { const data = T.tidyTone(cartTone(im, i)); return { key: `${key}t${i}`, label: `${places} tone ${i + 1}`, name: T.getName(data).trim(), object: 'tone', data, msgs: [storeMsg(ch, 'tone', i, data)] }; }),
  ...upTo(PATCHES).map((i) => { const r = cartPatch(im, i), data = unpack(r); return { key: `${key}p${i}`, label: `${places} patch ${patchLabel(i)}`, name: patchName(data).trim(), object: 'patch', data, msgs: [storeMsg(ch, 'patch', i, r)] }; }),
];
/** An image with sounds of our own for demo mode and tests. */
export function demoCart() {
  const im = new Uint8Array(CART); im.set([0xa5, 0x2c]);
  const A = ['SOFT', 'WIDE', 'SLOW', 'GLASS', 'WARM', 'DEEP', 'THIN', 'DARK', 'OPEN', 'COLD'], B = ['PAD', 'BASS', 'HORN', 'LEAD', 'KEYS'];
  upTo(TONES).forEach((i) => im.set(T.makeTone({ range1: i % 3, wave1: 1 + (i % 3), wave2: 1 + (i >> 1) % 3, fine2: 60 + (i * 5) % 9, mix2: (i * 31) % 128, cutoff: 30 + (i * 11) % 90, reso: (i * 9) % 80, vcfEnv: (i * 17) % 100, env1a: (i % 5) * 12, env2a: (i % 4) * 15, env2r: 10 + (i * 5) % 60, chorus: i % 3 }, `${A[i % 10]} ${B[Math.floor(i / 10)]}`), CART_TONES + TONE * i));
  upTo(PATCHES).forEach((i) => { const d = names(PNAME, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ ').set(initPatch(), `${A[i % 10]} ${B[(i >> 1) % 5]} AND ${B[(i >> 3) % 5]}`); d[29] = i % 50; d[38] = (i * 7 + 3) % 50; d[24] = i % 4; d[18] = 40 + i % 48; im.set(pack(d), CART_PATCHES + REC * i); });
  return im;
}

// ------------------------------------------------------------------ translator of the patch (the tones have their own)
const FAMILY = 'roland-superjx', KEY = 21; // the split points count from A0
export function patchToCommon(d) {
  const mode = modeOf(d), split = mode === 1, name = patchName(d).trim();
  const part = (at, on, low, high) => ({ on, channel: 0, program: d[at], level: d[25] / 127, pan: 0, transpose: from7(d[at + 1]), fine: 0, low, high, velLow: 0, velHigh: 127 });
  return {
    model: COMMON_MODEL, kind: 'performance', name, keyMode: ['dual', 'split', 'single', 'single', 'layer', 'velocity-switch'][mode], splitPoint: d[20] + KEY,
    parts: [part(29, mode !== 3, split ? d[20] + KEY : 0, 127), part(38, mode !== 2, 0, split ? d[21] + KEY : 127)],
    extra: { family: FAMILY, model: FAMILY, patch: toBase64(d) },
  };
}
/** jx10: which of the two units takes it. */
export const patchFromCommon = (jx10, chars) => (c, base) => {
  const r = emptyReport(), mine = c.extra?.family === FAMILY && c.extra.patch ? fromBase64(c.extra.patch) : null;
  if (mine?.length === PATCH) {
    const d = tidyPatch(mine); r.mapped.push('the whole patch');
    if (jx10 && d[52]) { d[23] = 0x60; d[52] = 0; r.approximated.push('bender range 12 as 7'); }
    return { data: d, report: r };
  }
  let d = base?.length === PATCH ? tidyPatch(base) : initPatch();
  const on = (c.parts || []).filter((p) => p?.on !== false && !p?.rhythm), split = c.keyMode === 'split', two = split ? on.slice(0, 2).sort((a, b) => (b.low ?? 0) - (a.low ?? 0)) : on.slice(0, 2);
  const mode = two.length < 2 ? 2 : split ? 1 : c.keyMode === 'velocity-switch' ? 5 : 0;
  d[24] = mode > 3 ? 0 : mode; d[51] = mode > 3 ? mode - 3 : 0; r.mapped.push('key mode');
  if (split) { const at = two[1]?.high, up = two[0]?.low || c.splitPoint || 60; d[20] = clamp(up - KEY, 7, 83); d[21] = clamp((Number.isFinite(at) && at < 127 ? at : up - 1) - KEY, 6, 82); r.mapped.push('split point'); }
  two.forEach((p, i) => { const t = Number(p.transpose) || 0; d[30 + 9 * i] = clamp(t, -24, 24) & 127; if (Math.abs(t) > 24) r.approximated.push('transposition'); else if (t) r.mapped.push('transposition'); });
  if (on.length) r.dropped.push('the sounds of its parts (choose the tones)');
  if (on.length > 2) r.dropped.push(`${on.length - 2} more parts`);
  if (c.name != null) { d = names(PNAME, chars).set(d, [...String(c.name).toUpperCase()].filter((x) => chars.includes(x)).join('').slice(0, PNAME)); r.mapped.push('name'); }
  return { data: tidyPatch(d), report: tidyReport(r) };
};
