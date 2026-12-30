// The PLG150-AN plug-in board as pages of the units that can carry it (MU100R, MU128, MU1000, SW1000XG), written from its manual
// (docs/devices/yamaha-plg150an.md). It is an AN1x with one scene and an amp simulator: the same messages (model 5C) and nearly the
// same voice. Send only: the manual gives the board no answers.
//
// Object data: 000-795 a voice laid out as the AN1x's (yamaha-an1x-format.js; the place of its scene 2 is not used); 796-79B the six
// bytes the board's scene is longer (74-79); 79C-7BD the board's values of the part (09 pp); 7BE-7C9 its system (00 08); 7CA-7E5 the
// AN1x system (00 00); 7E6 the part it plays (0-15, 7F off).

import * as F from './yamaha-an1x-format.js';
import * as D from './yamaha-an1x-data.js';
import * as TR from './yamaha-an1x-translate.js';
import { drawTrack } from './yamaha-an1x-freeeg.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { PRESETS } from './yamaha-plg-an-names.js';
import { PARTS, OFF, NOT_CHECKED, wire, dev, partOptions, needPart, XG_HOST, withBoard } from './yamaha-plg-board.js';

const { HEAD_SIZE, SCENE, SCENE_SIZE, SEQ, SEQ_SIZE, VARI, ARP_SEQ, ARP_TYPE, KBD_MODE, HOLD, FEG_SCENE } = F;
export const KEY = 'plgan', PATTERN_KEY = 'plganPattern', SETTING = 'plgAn', FAMILY = 'yamaha-plg150an';
export const TAIL = F.VOICE_SIZE, TAIL_SIZE = 6, PART = TAIL + TAIL_SIZE, PART_SIZE = 0x22, OWN = PART + PART_SIZE, OWN_SIZE = 12, SYS = OWN + OWN_SIZE, SYS_SIZE = 28, ASSIGN = SYS + SYS_SIZE, SIZE = ASSIGN + 1;
/** The scene as the board has it, and its whole voice: common and Free EG, scene, step pattern. */
export const BOARD_SCENE = SCENE_SIZE + TAIL_SIZE, BOARD_VOICE = HEAD_SIZE + BOARD_SCENE + SEQ_SIZE;
const S = SCENE[0], AMP = 13;
export const BANK = 36, USER = 2;
const n3 = (i) => String(i + 1).padStart(3, '0');

// ------------------------------------------------------------------ messages
const XG = XG_HOST('unit');
export const assignMsg = XG.assign(3);
/** The address of byte at of the page's data; null: scene 2's place, or the part's values while no part is chosen. */
export function addressOf(at, d) {
  if (at < HEAD_SIZE) return [0x10, at >> 7, at & 127];
  if (at < S + SCENE_SIZE) return [0x10, 0x10, at - S];
  if (at >= SEQ && at < TAIL) return [0x10, 0x0e, at - SEQ];
  if (at >= TAIL && at < PART) return [0x10, 0x10, SCENE_SIZE + at - TAIL];
  if (at >= PART && at < OWN) return d[ASSIGN] < PARTS ? [9, d[ASSIGN], at - PART] : null;
  if (at >= OWN && at < SYS) return [0, 8, at - OWN];
  return at >= SYS && at < ASSIGN ? [0, 0, at - SYS] : null;
}
const scene = (d) => [...d.subarray(S, S + SCENE_SIZE), ...d.subarray(TAIL, PART)];
/** What the board has fixed or does not use, as its manual gives it. */
function settle(d) {
  d[F.SCENE_SELECT] = 1; d[F.LAYER] &= 1; d[VARI] = AMP;
  for (let t = 0; t < 4; t++) d[FEG_SCENE + 2 * t] &= 1;
  return d;
}
const head = (d) => settle(d).subarray(0, HEAD_SIZE);
export const editDumps = (ctx, d) => [F.dumpMsg(ctx, [0x10, 0, 0], head(d)), F.dumpMsg(ctx, [0x10, 0x10, 0], scene(d)), F.dumpMsg(ctx, [0x10, 0x0e, 0], d.subarray(SEQ, TAIL))];
export const boardVoice = (d) => Uint8Array.from([...head(d), ...scene(d), ...d.subarray(SEQ, TAIL)]);
const KINDS = { [HEAD_SIZE]: 'head', [BOARD_SCENE]: 'scene', [SCENE_SIZE]: 'scene', [SEQ_SIZE]: 'seq' };
/** A dump of the board (or of an AN1x, which it takes too): { kind: voice, pattern, head, scene, seq, part, own, system; no, an1x, data }, or null. */
export function parseDump(raw) {
  if (raw?.[0] !== 0xf0 || raw[1] !== F.YAMAHA || raw[2] & 0xf0 || raw[3] !== F.MODEL || raw.at(-1) !== 0xf7) return null;
  const n = raw[4] * 128 + raw[5], [h, m, l] = [raw[6], raw[7], raw[8]];
  if (raw.length !== n + 11 || l !== 0) return null;
  let sum = 0;
  for (let i = 4; i < raw.length - 1; i++) { if (raw[i] > 127) return null; sum += raw[i]; }
  if (sum & 127) return null;
  const out = (kind, more) => ({ kind, no: m, an1x: false, data: Uint8Array.from(raw.slice(9, 9 + n)), ...more });
  if (h === 0x20 && n === BOARD_VOICE) return out('voice');
  if (h === 0x11 && n === F.VOICE_SIZE) return out('voice', { an1x: true });
  if (h === 1 && n === SEQ_SIZE) return out('pattern');
  if (h === 9 && m < PARTS && n === PART_SIZE) return out('part');
  if (h === 0 && m === 8 && n === OWN_SIZE) return out('own');
  if (h === 0 && m === 0 && n === SYS_SIZE) return out('system');
  if (h !== 0x10 || KINDS[n] !== { 0: 'head', 0x10: 'scene', 0x0e: 'seq' }[m]) return null;
  return out(KINDS[n], { an1x: n === SCENE_SIZE });
}
/** A changed value of the board: { at (its place in the page's data), bytes }, or null. */
export function parseChange(raw) {
  if (raw?.[0] !== 0xf0 || raw[1] !== F.YAMAHA || (raw[2] & 0xf0) !== 0x10 || raw[3] !== F.MODEL || raw.length < 9 || raw.length > 10 || raw.at(-1) !== 0xf7) return null;
  const [h, m, l] = [raw[4], raw[5], raw[6]], bytes = Array.from(raw.slice(7, -1)), end = l + bytes.length;
  const at = h === 0x10 && m === 0 && end <= F.COMMON_SIZE ? l : h === 0x10 && m === 0x10 && end <= BOARD_SCENE ? (l < SCENE_SIZE ? S + l : TAIL + l - SCENE_SIZE)
    : h === 0x10 && m === 0x0e && end <= SEQ_SIZE ? SEQ + l : h === 9 && m < PARTS && end <= PART_SIZE ? PART + l : h === 0 && m === 8 && end <= OWN_SIZE ? OWN + l : h === 0 && m === 0 && end <= SYS_SIZE ? SYS + l : -1;
  return at < 0 ? null : { at, bytes };
}
export const isBoard = (raw) => !!parseDump(raw) || !!parseChange(raw);

// ------------------------------------------------------------------ an AN1x voice as the board's, and back
/** The AN1x's Algorithm is two settings here: Sync Mode and, with VCO1 as the master, FM Algorithm. */
export function fromAn1x(voice, base = init()) {
  const d = Uint8Array.from(base), sync = voice[S + F.ALGORITHM], amp = voice[VARI] === AMP;
  d.set(voice.subarray(0, S + SCENE_SIZE)); d.set(voice.subarray(SEQ, SEQ + SEQ_SIZE), SEQ);
  d[S + F.ALGORITHM] = sync ? 1 : 0; d[TAIL + 5] = sync || 3;
  d.set([64, 0, 5, 0], TAIL + 1);
  d[0x1b] = 0;
  if (!amp) { d.set(base.subarray(0x1c, 0x24), 0x1c); d[S + 0x42] = 1; } // no other effect: dry
  return settle(d);
}
/** The AN1x voice, or null when a setting has no place there. */
export function toAn1x(d) {
  const sync = d[S + F.ALGORITHM], v = Uint8Array.from(d.subarray(0, F.VOICE_SIZE)), t = d.subarray(TAIL, PART);
  const same = sync < 2 && d[S + F.WAVE1] < (sync ? 5 : 4) && d[S + 0x20] < 4 && d[S + 0x16] < 7 && d[S + 0x1d] < 7 && d[S + 0x26] < 7 && !d[0x1b] && t[1] === 64 && !t[2] && t[3] === 5 && !t[4]
    && [0, 1, 2, 3].every((i) => d[FEG_SCENE - 1 + 2 * i] < D.TRACKS.length) && Array.from({ length: SETS }, (_, i) => d[S + F.MTX + 3 * i + 1]).every((x) => x < D.MATRIX.length);
  if (sync) v[S + F.ALGORITHM] = t[5] || 3;
  for (let i = 0; i < 4; i++) v[FEG_SCENE + 2 * i] = (v[FEG_SCENE + 2 * i] & 1) * 5;
  v.set(v.slice(S, S + SCENE_SIZE), SCENE[1]);
  return same ? v : null;
}

// ------------------------------------------------------------------ parameters: the AN1x's, with what the board has more, less or otherwise
const SETS = 15;
const list = (names, from = 0) => names.map((n, i) => [from + i, n]);
const plus = (v) => (v > 0 ? `+${v}` : String(v));
const SIGNED = { bias: 64, min: -64, max: 63, format: plus }, AMOUNT = { min: 0, max: 127 };
const EDGE_WAVES = [...D.WAVES, 'multi-saw'], SYNC_WAVES = [...D.SYNC_WAVES, 'square', 'noise'], WAVES2 = [...D.WAVES, 'triangle', 'sine'];
const SRC = ['fixed', 'PEG', 'FEG', 'LFO1', 'LFO2'], PWM = [...SRC, 'LFO2 phase', 'LFO2 fast'];
export const MATRIX = [...D.MATRIX.slice(0, -1), 'Amp simulator Dry:Wet', 'PEG Attack'], TRACKS = [...D.TRACKS.map((t) => (t === 'Algorithm' ? 'Sync Mode' : t)), 'PEG Attack', 'LFO2 Wave', 'FM Algorithm'];
const synced = (d) => d[S + F.ALGORITHM] > 0, multi = (d) => !synced(d) && d[S + F.WAVE1] === 4, soft = (d) => d[S + 0x20] > 3;
const isSeq = (d) => d[ARP_SEQ] === 1, picks = (d) => isSeq(d) && d[KBD_MODE] >= 2;
const setWith = (at, fix) => ({ get: (d) => d[at], set: (d, v) => { d[at] = v; fix(d); } });
const p = (key, label, section, group, offset, more = {}) => ({ key, label, section, group, offset, size: 1, ...more });
const two = (at, bias = 0) => ({ size: 2, get: (d) => d[at] * 128 + d[at + 1] - bias, set: (d, v) => { d[at] = (v + bias) >> 7; d[at + 1] = (v + bias) & 127; } });

const NO = new Set(['scene', 'pan', 'sep', 'cm0s', 'cm0p', 'cm0d', 'cm1s', 'cm1p', 'cm1d', 'vtype', 'v5', 'v6', 'dtype', 'dret', 'rtype', 'rret', 'conn', 'ascene', 's2wet']);
const SECTION = { s1osc: 'osc', s1vcf: 'vcf', s1mtx: 'mtx' };
const MORE = {
  layer: { label: 'Unison', group: 'Voice', options: list(['off', 'on']), control: 'switch', relayout: false }, det: { group: 'Voice' },
  split: { group: 'Voice', help: 'Where the keys that move or select the step pattern end.' },
  s1wet: { label: 'Dry:Wet', group: 'Amp simulator', dynamic: undefined, format: (v) => (v === 64 ? 'D=W' : v < 64 ? `D${64 - v}>W` : `D<W${v - 64}`) },
  atype: { dynamic: (d) => (!isSeq(d) ? { options: list(D.ARPEGGIOS), min: 0, max: 29 } : picks(d) ? { label: 'Pattern of key C#1', help: 'The next keys play the next patterns.', options: Array.from({ length: 128 }, (_, i) => [i, F.patternText(i)]), min: 0, max: 127 } : { hidden: true }) },
  s1_03: { bias: 0, ...AMOUNT, format: String },
  s1_0f: { label: 'Sync Mode', options: list(['off', 'VCO1 to VCO2', 'VCO2 to VCO1']), help: 'VCO1 to VCO2: the synced sound comes from inside VCO1, with its own Sync Pitch.', ...setWith(S + F.ALGORITHM, (d) => { if (!synced(d)) d[S + F.WAVE1] = Math.min(4, d[S + F.WAVE1]); }) },
  s1_13: { dynamic: (d) => ({ hidden: d[S + F.ALGORITHM] !== 1 }) },
  s1_16: { options: list(['VCO2', 'VCO1', 'VCO1 sub', 'PEG', 'FEG', 'LFO1', 'LFO2', 'VCO2 output']) },
  s1_17: { relayout: true, max: 6, dynamic: (d) => ({ options: list(synced(d) ? SYNC_WAVES : EDGE_WAVES), min: 0, max: synced(d) ? 6 : 4 }) },
  s1_1b: { dynamic: (d) => (multi(d) ? { label: 'Mix' } : {}) },
  s1_1c: { dynamic: (d) => (multi(d) ? { label: 'Detune', bias: 0, ...AMOUNT, format: String } : {}) },
  s1_1d: { options: list([...PWM, 'VCO2']), dynamic: (d) => ({ hidden: multi(d) }) },
  s1_20: { relayout: true, options: list(WAVES2) },
  s1_23: { dynamic: (d) => ({ hidden: soft(d) }) }, s1_24: { dynamic: (d) => ({ hidden: soft(d) }) },
  s1_25: { dynamic: (d) => (soft(d) ? { label: 'X-Mod Depth' } : {}) },
  s1_26: { options: list([...PWM, 'VCO1']), dynamic: (d) => (soft(d) ? { label: 'X-Mod Source', options: list(SRC), min: 0, max: 4 } : {}) },
  ...Object.fromEntries([1, 2, 3, 4].flatMap((t) => [
    [`v${t}`, { section: 'fx', group: 'Amp simulator' }], [`f${t - 1}p`, { options: list(TRACKS), get: undefined, set: undefined }],
    [`f${t - 1}s`, { label: 'Track', options: list(['off', 'on']), control: 'switch', get: (d) => d[FEG_SCENE + 2 * (t - 1)] & 1, set: (d, v) => { d[FEG_SCENE + 2 * (t - 1)] = v; }, help: '' }],
  ])),
};
function adapted(x) {
  let q = { ...x, ...(MORE[x.key] ?? {}) };
  q.section = SECTION[q.section] ?? q.section;
  if (q.section === 'mtx') {
    q.group = 'Control matrix';
    const at = q.offset, bend = (d) => d[at - 1] === 2 || d[at - 1] === 3;
    if (/^Parameter/.test(q.label)) q.options = list(MATRIX);
    if (/^Depth/.test(q.label)) q = { ...q, dynamic: (d) => (bend(d) ? { min: -24, max: 24 } : { min: -64, max: 63 }) };
  }
  return Object.fromEntries(Object.entries(q).filter(([, v]) => v !== undefined));
}
const last = `Parameter ${SETS + 1}`;
const VOICE = F.VOICE_PARAMS.filter((x) => !/^s2/.test(x.section) && !/^[dr]\d$/.test(x.key) && !NO.has(x.key) && !(x.section === 's1mtx' && (x.label === last || x.label.endsWith(` ${SETS + 1}`)))).map(adapted);
const LFO = [[3, 'VCO1'], [2, 'VCO2'], [0, 'VCF'], [1, 'VCA']].map(([bit, n]) => p(`lfo${bit}`, `${n} by`, 'osc', 'LFO', TAIL + 4, { options: list(['LFO1', 'LFO2']), get: (d) => (d[TAIL + 4] >> bit) & 1, set: (d, v) => { d[TAIL + 4] = (d[TAIL + 4] & ~(1 << bit)) | (v << bit); }, help: `The LFO that ${n === 'VCF' ? 'moves the filter' : n === 'VCA' ? 'moves the level' : `moves the pitch of ${n}`}.` }));
const TAILS = [
  p('oct', 'Octave Shift', 'voice', 'Voice', TAIL + 1, { bias: 64, min: -2, max: 2, format: plus }), p('pega', 'PEG Attack', 'osc', 'Pitch EG', TAIL + 2, AMOUNT),
  p('lfo2w', 'LFO2 Wave', 'osc', 'LFO', TAIL + 3, { options: list(D.LFO_WAVES) }), ...LFO,
  p('fmalg', 'FM Algorithm', 'osc', 'Sync / FM', TAIL + 5, { options: list(['both', 'master', 'slave'], 1), help: 'What the FM moves.', dynamic: (d) => ({ hidden: d[S + F.ALGORITHM] !== 1 }) }),
  p('gain', 'Output Gain', 'fx', 'Amp simulator', 0x1b, { options: list(['0 dB', '+6 dB', '+12 dB']) }),
];
const CONTROLLER = F.VOICE_PARAMS.find((x) => x.key === 'qcc').options;
const cc = (key, label, group, offset, help) => p(key, label, 'board', group, offset, { options: CONTROLLER, control: 'list', help });
const OFFSETS = ['LFO2 Speed', 'Sync Pitch', 'FM Depth', 'VCO Detune', 'VCO1 Edge', 'VCO1 Pulse Width', 'VCO1 PWM Depth', 'VCO2 Edge', 'VCO2 Pulse Width', 'VCO2 PWM Depth', 'VCO1 Level', 'VCO2 Level', 'Ring Mod', 'Noise Level', 'VCA Feedback', 'VCF Mod Depth',
  'FEG Depth', 'FEG Attack', 'FEG Decay', 'FEG Sustain', 'FEG Release', 'VCA Mod Depth', 'AEG Attack', 'AEG Decay', 'AEG Sustain', 'AEG Release', 'Distortion Gain'];
const BY_PART = ['as the voice', 'off', 'on'];
const acBend = (d) => [2, 3].includes(d[PART + 0x20]);
const PART_PARAMS = [
  p('puni', 'Unison', 'part', 'Part', PART, { options: list(BY_PART) }), p('parp', 'Arpeggio / Sequencer', 'part', 'Part', PART + 1, { options: list(BY_PART) }),
  p('ptmp', 'Tempo', 'part', 'Part', PART + 2, { ...two(PART + 2), min: 0, max: 240, control: 'number', format: (v) => (v === 0 ? 'as the voice' : v < 40 ? 'MIDI clock' : String(v)), set: (d, v) => { const x = v && v < 39 ? 39 : v; d[PART + 2] = x >> 7; d[PART + 3] = x & 127; }, help: '0 as the voice, 39 the MIDI clock, 40-240 beats a minute.' }),
  p('pacd', 'AC1 Destination', 'part', 'Part', PART + 0x20, { options: list(MATRIX), control: 'list', help: 'What the controller AN AC1 moves in this part.', ...setWith(PART + 0x20, (d) => { if (acBend(d)) d[PART + 0x21] = Math.max(40, Math.min(88, d[PART + 0x21])); }) }),
  p('pace', 'AC1 Depth', 'part', 'Part', PART + 0x21, { ...SIGNED, dynamic: (d) => (acBend(d) ? { min: -24, max: 24 } : {}) }),
  ...OFFSETS.map((n, i) => p(`po${i}`, n, 'part', 'More or less than the voice', PART + 4 + i, SIGNED)),
];
const BOARD_PARAMS = [
  p('assign', 'Part Assign', 'board', 'Board', ASSIGN, { min: 0, max: 127, control: 'list', relayout: true, options: partOptions, help: 'The part the board plays. On the unit: UTIL, PLUGIN, PLG150-AN, Part Assign.' }),
  p('curve', 'Velocity Curve', 'board', 'Board', OWN + 2, { options: list(['normal', 'soft 1', 'soft 2', 'easy', 'wide', 'hard']) }),
  p('tune', 'Master Tune', 'board', 'Board', SYS, { ...two(SYS, 512), min: -338, max: 338, format: (v) => `${plus(Number(((v * 98.9) / 338).toFixed(1)))} cent` }),
  p('bypass', 'Effect Bypass', 'board', 'Board', SYS + 5, { options: [[0, 'off'], [4, 'on']], help: 'Of the board\'s amp simulator and equalizer.' }),
  cc('mctl', 'Controller', 'Morphing', OWN + 4, 'It moves the sound from the part\'s voice to the one selected here.'),
  p('mbank', 'To bank', 'board', 'Morphing', OWN + 7, { options: [[36, 'AN banks (036)'], [84, 'XG/A (084)'], [100, 'XG/B (100)']], relayout: true }),
  p('mlsb', 'Bank LSB', 'board', 'Morphing', OWN + 6, { ...AMOUNT, dynamic: (d) => (d[OWN + 7] === BANK ? { options: list(['Preset 1', 'Preset 2', 'User']), min: 0, max: 2 } : {}) }),
  p('mprog', 'To voice', 'board', 'Morphing', OWN + 5, { options: Array.from({ length: 128 }, (_, i) => [i, n3(i)]), control: 'list', dynamic: (d) => { const names = d[OWN + 7] === BANK ? PRESETS[d[OWN + 6]] : null; return names ? { options: names.map((n, i) => [i, `${n3(i)} ${n}`]) } : {}; } }),
  ...[1, 2, 3, 4].map((i) => cc(`ac${i}`, `AN AC${i}`, 'Controllers', OWN + 7 + i, 'A controller number of the board, for the control matrix of its voices.')),
  ...['Scene Control', 'Modulation Wheel', 'Foot Volume', 'Foot Controller', 'Foot Switch', 'Ribbon X', 'Ribbon Z', ...Array.from({ length: 8 }, (_, i) => `Knob ${i + 1}`)].map((n, i) => cc(`c${i}`, n, 'Controllers', SYS + 12 + i, 'The controller number the matrix source of this name listens to.')),
];
export const PARAMS = [...BOARD_PARAMS, ...PART_PARAMS, ...VOICE.filter((x) => x.section === 'voice'), ...VOICE.filter((x) => x.section !== 'voice').concat(TAILS.filter((x) => x.section !== 'voice')), ...TAILS.filter((x) => x.section === 'voice')];
export const SECTIONS = [['board', 'Board'], ['part', 'Part'], ['voice', 'Voice'], ['osc', 'VCO, LFO'], ['vcf', 'VCF, VCA'], ['mtx', 'Matrix'], ['fx', 'Amp and EQ'], ['feg', 'Free EG'], ['arp', 'Arpeggio / Sequencer']];

export function init() {
  const d = new Uint8Array(SIZE);
  d.set(F.voiceInit());
  d[VARI] = AMP; F.effectStart(d, VARI); d[S + 0x42] = 1;
  d.set([0, 64, 0, 5, 0, 3], TAIL);
  d.fill(64, PART + 4, PART + 0x1f); d[PART + 0x21] = 64;
  d.set([0, 0, 0, 0, 0, 0, 0, BANK, 41, 42, 43, 44], OWN);
  d.set([4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 7, 4, 64, 13, 12, 40, 41, 42, 43, 44, 45, 46, 47, 0], SYS);
  return settle(d);
}
const bytesOf = (d, at, n = 1) => Array.from(d.subarray(at, at + n));
const send = (ctx, d, at, n = 1) => { const a = addressOf(at, d); return a && F.change(ctx, a, bytesOf(d, at, n)); };
export function sendParam(x, _v, d, ctx) {
  if (x.key === 'assign') return assignMsg(ctx, d[ASSIGN]);
  if (x.curve !== undefined) return F.dumpMsg(ctx, [0x10, 0, 0], head(d)); // the points go in a dump only
  if (x.key === 'asel' && !d[ARP_SEQ]) return [send(ctx, d, ARP_SEQ), send(ctx, d, ARP_TYPE)];
  if (x.key === 's1_0f') return [send(ctx, d, x.offset), send(ctx, d, S + F.WAVE1)];
  return send(ctx, d, x.offset, x.size);
}

// ------------------------------------------------------------------ the part's voice on the Parts page
const choice = (d, ctx, bank, slot, host = XG) => host.choose(ctx, d[ASSIGN], [BANK, bank, slot]);
export const systemMessages = (d, ctx) => [F.dumpMsg(ctx, [0, 8, 0], d.subarray(OWN, SYS)), F.dumpMsg(ctx, [0, 0, 0], d.subarray(SYS, ASSIGN))];
const partMessage = (d, ctx) => F.dumpMsg(ctx, [9, d[ASSIGN] < PARTS ? d[ASSIGN] : 0, 0], d.subarray(PART, OWN));
/** The whole page to the board. A part that plays a voice of the unit gets one of the board first: what plays now is what the voice replaces. */
export function boardMessages(d, ctx, host = XG) {
  needPart(d[ASSIGN]);
  const bank = host.bankOf(ctx, d[ASSIGN]), has = host.fixed && bank === undefined; // a plug-in voice always plays the board
  return [...(host.fixed ? [] : [assignMsg(ctx, d[ASSIGN])]), ...(has || bank === BANK || bank === 84 ? [] : choice(d, ctx, 0, 0, host)), ...systemMessages(d, ctx), partMessage(d, ctx), ...editDumps(ctx, d)];
}
export const toSyx = (d, ctx) => [...editDumps(ctx, d), partMessage(d, ctx), ...systemMessages(d, ctx)].flat();
/** The board's messages, or an AN1x's, put into the page's data. */
export function apply(msgs, base = init()) {
  let d = Uint8Array.from(base), count = 0;
  const all = msgs.map(parseDump).filter(Boolean), an = all.some((x) => x.an1x);
  for (const x of all) {
    if (x.kind === 'pattern') continue;
    count++;
    if (x.kind === 'voice' && x.an1x) d = fromAn1x(x.data, d);
    else if (x.kind === 'voice') { d.set(x.data.subarray(0, S + SCENE_SIZE)); d.set(x.data.subarray(S + SCENE_SIZE, S + BOARD_SCENE), TAIL); d.set(x.data.subarray(S + BOARD_SCENE), SEQ); } else if (x.kind === 'head') d.set(x.data);
    else if (x.kind === 'scene') { if (x.no === 0x10) { d.set(x.data.subarray(0, SCENE_SIZE), S); if (!x.an1x) d.set(x.data.subarray(SCENE_SIZE), TAIL); } } else d.set(x.data, { seq: SEQ, part: PART, own: OWN, system: SYS }[x.kind]);
  }
  if (an && !all.some((x) => x.kind === 'voice')) d = fromAn1x(d.subarray(0, F.VOICE_SIZE), d); // an AN1x's current voice, in its blocks
  return { data: settle(d), count };
}

// ------------------------------------------------------------------ the pages
const adsr = (ps) => { const k = (n) => ps.find((x) => x.label === n)?.key; return k('Attack') ? { keys: { attack: k('Attack'), decay: k('Decay'), sustain: k('Sustain'), release: k('Release') } } : false; };
const STEPS = { note: 'Velocity 0 is a rest. Control sends its value as the Control Number.', steps: { lanes: { Note: 'Note', Velocity: 'Velocity', 'Gate Time': 'Gate time', Control: 'Control' }, end: 'qlen' } };
const pageObject = (host) => ({
  key: KEY, page: 'PLG150-AN', icon: '♪', label: 'PLG150-AN voice', size: SIZE, cols: 3, init, params: host.fixed ? PARAMS.map((x) => (x.key === 'assign' ? { ...x, options: host.parts, help: host.partHelp } : x)) : PARAMS,
  sendParam: (x, v, d, ctx) => (x.key === 'assign' && host.fixed ? null : sendParam(x, v, d, ctx)),
  sections: SECTIONS.map(([key, label]) => ({ key, label })), sectionLabel: 'Page',
  layout: [
    ...['Board', 'Morphing', 'Controllers', 'Part', 'More or less than the voice', 'Voice', 'Sync / FM', 'VCO 1', 'VCO 2', 'Mixer', 'LFO', 'Pitch EG', 'VCF', 'Filter EG', 'Amp EG', 'VCA', 'Play'].map((group) => ({ group })),
    { group: 'Control matrix', wide: true, rows: Array.from({ length: SETS }, (_, i) => ({ label: `Set ${i + 1}`, keys: [0, 1, 2].map((k) => `s1_${(F.MTX + 3 * i + k).toString(16)}`) })) },
    ...['Amp simulator', 'Equalizer', 'Free EG'].map((group) => ({ group })), ...[1, 2, 3, 4].map((t) => ({ group: `Track ${t}`, wide: true })),
    ...['Arpeggio / Step sequencer', 'Play effects', 'Pattern'].map((group) => ({ group })), { group: 'Steps', wide: true },
  ],
  groupInfo: {
    'Filter EG': { envelope: adsr }, 'Amp EG': { envelope: adsr }, 'Pitch EG': { envelope: false },
    'Control matrix': { note: 'A source moves a parameter of the voice by its depth.' },
    'More or less than the voice': { note: 'Added to the settings of each voice this part plays.' },
    Equalizer: { eq: { bands: [{ type: 'lowshelf', freq: 'eq0', gain: 'eq1' }, { type: 'peak', freq: 'eq2', gain: 'eq3', q: 'eq4' }, { type: 'highshelf', freq: 'eq5', gain: 'eq6' }], range: 12 } },
    'Free EG': { note: 'Four curves over the Length, each for one parameter.' },
    ...Object.fromEntries([0, 1, 2, 3].map((t) => [`Track ${t + 1}`, { draw: drawTrack(t), note: 'Moves the parameter up or down from its setting; the middle line is no change. Draw with the mouse.' }])),
    Steps: STEPS,
  },
  name: F.nameOf, setName: F.setName, category: TR.category,
  nameField: { length: F.NAME_LEN, label: 'Voice name', section: 'voice', get: F.nameOf, set: F.setName, help: '10 characters: letters, digits, signs and spaces.', send: (d, ctx, before) => F.nameChanges(ctx, d, before) },
  note: (ctx) => `${ctx?.data?.[KEY]?.[ASSIGN] >= PARTS ? host.noPart : ''}${host.setup ?? ''}${NOT_CHECKED} Send only: the board's settings cannot be read over MIDI. After selecting a voice the page does not show its values. Volume, pan, filter and effect sends of the part are ${host.where}.`,
  sendAll: { label: 'Send to the board', title: 'Send the part, the whole voice and the board\'s settings to what plays now; no memory is changed', memory: false, build: (d, ctx) => boardMessages(d, ctx, host) },
  toSyx, fromSyx: (msgs) => { const r = apply(msgs); return r.count ? r.data : null; },
  slots: {
    label: 'Voice', banks: [[0, 'Preset 1'], [1, 'Preset 2'], [USER, 'User']], count: 128, slotLabel: (_b, i) => n3(i), name: F.nameOf,
    names: (bank) => PRESETS[bank] ?? null, writable: (bank) => bank === USER,
    recall: (bank, slot, ctx) => { const d = ctx.data?.[KEY] ?? init(); needPart(d[ASSIGN]); return choice(d, ctx, bank, slot, host); },
    store: (_b, slot, ctx, d) => F.dumpMsg(ctx, [0x20, slot, 0], boardVoice(d)),
    note: () => 'Store puts the page\'s voice into a User memory of the board. The board loses its User memories at power off: keep the voices in the Head Library.',
  },
  toCommon, fromCommon,
});
const PATTERN = {
  key: PATTERN_KEY, page: 'AN step patterns', icon: '▦', label: 'PLG150-AN pattern', size: SEQ_SIZE, notLive: true, mainlib: false,
  init: F.patternInit, params: F.PATTERN_PARAMS, layout: [{ group: 'Pattern' }, { group: 'Steps', wide: true }], groupInfo: { Steps: STEPS },
  note: `${NOT_CHECKED} Its 128 user patterns; voices select them by key (Keyboard Mode "select"). They cannot be read, and the board loses them at power off.`,
  sendAll: { label: 'Put into the voice', title: 'Make it the pattern of the voice that plays now', memory: false, build: (d, ctx) => F.dumpMsg(ctx, [0x10, 0x0e, 0], d) },
  toSyx: (d, ctx) => F.dumpMsg(ctx, [1, 0, 0], d),
  fromSyx: (msgs) => { const x = msgs.map(parseDump).find((m) => m?.kind === 'pattern' || m?.kind === 'seq'); return x ? Uint8Array.from(x.data) : null; },
  slots: { label: 'Pattern', banks: [[0, 'User patterns']], count: 128, slotLabel: (_b, i) => F.patternText(i), scannable: () => false, writable: () => true, store: (_b, i, ctx, d) => F.dumpMsg(ctx, [1, i, 0], d) },
};

// ------------------------------------------------------------------ the shared synth model: the AN1x's translator, and what is the board's own
export function toCommon(d) {
  const an = toAn1x(d), v = an ?? Uint8Array.from(d.subarray(0, F.VOICE_SIZE));
  if (!an) v.set(v.slice(S, S + SCENE_SIZE), SCENE[1]);
  const c = TR.toCommon(v), sync = d[S + F.ALGORITHM], w1 = d[S + F.WAVE1], w2 = d[S + 0x20];
  c.pitch.env.attack = d[TAIL + 2] / 127; c.pitch.env.decay = d[S + 3] / 127;
  if (sync && w1 === 5) c.osc[0].wave = 'square';
  if (sync && w1 === 6) c.osc[0].wave = 'noise';
  if (w2 > 3) { c.osc[1].wave = w2 === 4 ? 'triangle' : 'sine'; c.osc[1].pwmDepth = 0; }
  if (sync === 2) { delete c.osc[1].sync; c.osc[0].sync = true; }
  c.voice.octave = d[TAIL + 1] - 64;
  if (c.effects.modulation) c.effects = { modulation: { type: 'Distortion', level: d[S + 0x42] / 127 } }; else c.effects = {};
  const own = toBase64(d.subarray(0, PART));
  c.extra = an ? { ...c.extra, voice: toBase64(an), board: own } : { family: FAMILY, model: FAMILY, board: own, match: c.extra.match };
  return c;
}
export function fromCommon(c, base) {
  const old = base?.length === SIZE ? base : init(), extra = c?.extra ?? {};
  const mine = extra.board ? fromBase64(extra.board) : null, d = Uint8Array.from(old);
  if (mine?.length === PART) { d.set(mine); return { data: settle(d), report: { mapped: ['the whole voice'], approximated: [], dropped: [], missing: [] } }; }
  const an = extra.family === 'yamaha-an1x' && extra.voice ? fromBase64(extra.voice) : null;
  const drive = (e, k) => /dist|overdrive|amp/i.test(`${k} ${e?.type ?? ''}`), all = Object.entries(c?.effects ?? {}).filter(([, e]) => e?.level > 0);
  const effects = Object.fromEntries(all.filter(([k, e]) => drive(e, k)).map(([k, e]) => [k, { ...e, type: 'Distortion' }]));
  const { data, report, choices } = TR.fromCommon(an ? c : { ...c, effects, osc: c?.osc?.map((o, i) => (i === 1 && /^(triangle|sine)$/.test(o?.wave) ? { ...o, wave: 'saw' } : o)) }, old.subarray(0, F.VOICE_SIZE));
  const lost = [];
  if (an) {
    if (![1, 3].includes(an[F.SCENE_SELECT]) || an[F.LAYER] > 1) lost.push('Scene 2');
    if (an[S + 0x42] > 1 && an[VARI] !== AMP) lost.push(`Variation effect ${D.VARIATIONS[an[VARI]]?.[0]}: the board has an amp simulator only`);
    if (an[0x31] || an[0x41]) lost.push('Delay and reverb: use the effects of the unit');
    if (an[0x14] || an[0x17]) lost.push('Common control matrix');
    if (an[F.SCENE_SELECT] === 2) data.set(an.subarray(SCENE[1], SCENE[1] + SCENE_SIZE), S);
  } else {
    if (Object.keys(effects).length) { data[VARI] = AMP; F.effectStart(data, VARI); }
    if (all.length > Object.keys(effects).length) lost.push('Effects: use those of the unit');
  }
  const out = fromAn1x(data, old);
  if (!an) {
    const w = c?.osc?.[1]?.wave, e = c?.pitch?.env;
    if (w === 'triangle' || w === 'sine') out[S + 0x20] = w === 'triangle' ? 4 : 5;
    if (c?.pitch?.envDepth && e) { out[TAIL + 2] = Math.round(127 * Math.max(0, Math.min(1, e.attack ?? 0))); out[S + 3] = Math.round(127 * Math.max(0, Math.min(1, e.decay ?? 0))); }
  }
  const rest = report.dropped.filter((t) => t !== 'Pitch envelope attack');
  return { data: out, report: { ...report, dropped: [...rest, ...lost] }, choices };
}

// ------------------------------------------------------------------ the unit with the board
/** The board's messages sorted: its memories, and the current voice with the settings. */
function items(msgs) {
  const out = [], now = [];
  for (const m of msgs) {
    const x = parseDump(m);
    if (x?.kind === 'voice') out.push({ key: `plgan-${x.an1x ? 'an1x' : 'user'}-${x.no}`, label: `PLG150-AN ${x.an1x ? 'AN1x voice' : 'User'} ${n3(x.no)}`, name: F.nameOf(x.data), object: KEY, msgs: [m], ...(x.an1x ? {} : { bank: USER, slot: x.no }) });
    else if (x?.kind === 'pattern') out.push({ key: `plgan-pattern-${x.no}`, label: `PLG150-AN pattern ${F.patternText(x.no)}`, name: '', object: PATTERN_KEY, msgs: [m], bank: 0, slot: x.no });
    else now.push(m);
  }
  if (now.length) out.unshift({ key: 'plgan', label: 'PLG150-AN voice', name: now.some((m) => parseDump(m)?.kind === 'head') ? F.nameOf(apply(now).data) : '', object: now.some(parseDump) ? KEY : null, msgs: now });
  return out;
}
/** The definition of a unit with the board's pages. */
export const withPlgAn = (def, name, host = XG_HOST(name)) => withBoard(def, {
  setting: SETTING, label: 'A PLG150-AN board is fitted', help: `Adds the pages PLG150-AN and AN step patterns. The ${name} does not tell over MIDI which boards it has.`,
  coverage: 'Also edits a PLG150-AN plug-in board, from its manual: part, voices, Free EG, step patterns.',
  isBoard, items, objects: [pageObject(host), PATTERN],
  gap: (b, ctx) => {
    if (b[0] !== 0xf0 || b[1] !== F.YAMAHA) return 0;
    if (b[3] === F.MODEL) return wire(b) + ((b[2] & 0xf0) === 0 ? 150 : 10);
    return host.chooses(b, ctx?.data?.[KEY]?.[ASSIGN]) ? wire(b) + 100 : 0; // it loads a voice
  },
});
