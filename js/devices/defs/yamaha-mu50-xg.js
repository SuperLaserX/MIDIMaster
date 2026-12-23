// Yamaha MU50: the XG tone generator over MIDI (model 4C), on the shared XG core. Ranges, couplings and texts from the V1.06
// operating system run in the project's H8/300H interpreter (docs/devices/yamaha-mu50.md). Here: what the MU50 has of its own,
// the voices of its other sound module modes, and the ten bytes of settings of its own SysEx model (49).
//
// "System" data: 0-6 XG system (00 00 00-06), 7 sound module (the editor's; the MU50 has no message that tells it), 8-17 the
// settings (model 49, 00 00 00-09).

import { xgCore, xgSet, xgRequest, parseXg, signed, YAMAHA, PART_SIZE, checksum } from './yamaha-xg-core.js';
import * as data from './yamaha-mu50-data.js';

export * from './yamaha-xg-core.js';

// ------------------------------------------------------------------ the sound module modes
export const MODE = { XG: 0, TG300B: 1, CM: 2, DOC: 3, PERFORM: 4 };
export const MODES = [[0, 'XG'], [1, 'TG300B'], [2, 'C/M'], [3, 'DOC'], [4, 'PERFORM']]; // the order on the panel
const MODE_AT = 7;
export const modeOf = (ctx) => ctx?.data?.system?.[MODE_AT] ?? MODE.XG;

const n3 = (v) => String(v).padStart(3, '0');
const pairs = (s) => new Map(s.split('|').filter(Boolean).map((x) => { const i = x.indexOf(':'); return [Number(x.slice(0, i)), x.slice(i + 1)]; }));
const numbered = (names) => names.map((n, p) => [p, `${n3(p + 1)} ${n}`]);
const plain = Array.from({ length: 128 }, (_, p) => [p, n3(p + 1)]);
const kitList = (kits) => Object.entries(kits).map(([p, n]) => [Number(p), `${n3(Number(p) + 1)} ${n}`]);
/** The voices and kits of a unit's other sound module modes, from its tables (the MU15 has TG300B only):
 *  { SOUNDS: { mode: { banks, kits, voices(msb, lsb, kit) } }, kitOf(part, ctx) }. */
export function otherModes(data) {
  const TG0 = data.TG_VOICES.split('|');
  const TG_LISTS = new Map(Object.entries(data.TG_BANKS).map(([b, s]) => { const own = pairs(s); return [Number(b), numbered(TG0.map((n, p) => own.get(p) ?? n))]; }));
  TG_LISTS.set(0, numbered(TG0));
  const TG_KIT_LIST = kitList(data.TG_KITS);
  const TG_BANK_OPTIONS = [...TG_LISTS.keys()].sort((a, b) => a - b).map((b) => [b * 128, b > 125 ? `C/M ${n3(b)}` : `Bank ${n3(b)}`]);
  const SOUNDS = { [MODE.TG300B]: { banks: TG_BANK_OPTIONS, kits: [[0, 'Drum kits']], voices: (msb, _l, kit) => (kit ? TG_KIT_LIST : TG_LISTS.get(msb) ?? plain) } };
  if (data.CM_VOICES) {
    const CM_KIT_LIST = kitList(data.CM_KITS), CM_LIST = numbered(data.CM_VOICES.split('|')), DOC_LIST = numbered(data.DOC_VOICES.split('|'));
    SOUNDS[MODE.CM] = { banks: [[127 * 128, 'C/M']], kits: [[0, 'Drum kit']], voices: (_m, _l, kit) => (kit ? CM_KIT_LIST : CM_LIST) };
    SOUNDS[MODE.DOC] = { banks: [[0, 'DOC']], kits: [[0, 'DOC']], voices: () => DOC_LIST };
  }

  const NOTE_LISTS = new Map();
  /** The kit of a drum part in the modes TG300B and C/M (part: [bank MSB, program], null: no part): { name, notes }; XG: null. */
  function kitOf(part, ctx) {
    const mode = modeOf(ctx);
    if (mode !== MODE.TG300B && mode !== MODE.CM) return null;
    const pgm = part?.[1] ?? (mode === MODE.CM ? 127 : 0);
    const kits = mode === MODE.CM ? data.CM_KITS : data.TG_KITS;
    const key = `${mode}/${pgm}`;
    if (!NOTE_LISTS.has(key)) {
      const notes = pairs(mode === MODE.CM ? data.CM_NOTES : data.TG_NOTES);
      if (mode === MODE.TG300B) for (const [n, x] of pairs(data.TG_KIT_NOTES[pgm] ?? '')) if (x) notes.set(n, x); else notes.delete(n);
      NOTE_LISTS.set(key, [...notes].sort((a, b) => a[0] - b[0]));
    }
    return { name: kits[pgm] ?? kits[0] ?? kits[127], notes: NOTE_LISTS.get(key) };
  }
  return { SOUNDS, kitOf };
}
const { SOUNDS, kitOf: kitOfMode } = otherModes(data);
export const kitOf = kitOfMode;
const sounds = (ctx) => SOUNDS[modeOf(ctx)] ?? null;
export const voicesOf = (mode) => SOUNDS[mode].voices(0, 0, false);

// ------------------------------------------------------------------ the unit's tables
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteText = (n) => `${NAMES[n % 12]}${Math.floor(n / 12) - 2}`;
const channelText = (c) => (c > 15 ? 'Off' : String(c + 1).padStart(2, '0'));
const CHANNELS = [...Array.from({ length: 16 }, (_, c) => [c, channelText(c)]), [127, 'Off']];
const semis = (v) => `${signed(v)} semitones`;
const SWITCH = { options: [[0, 'Off'], [1, 'On']], control: 'switch' };
const RECEIVE = ['Pitch Bend', 'Channel After Touch', 'Program Change', 'Control Change', 'Poly After Touch', 'Note Message', 'RPN', 'NRPN', 'Modulation', 'Volume', 'Pan', 'Expression', 'Hold 1', 'Portamento', 'Sostenuto', 'Soft Pedal', 'Bank Select'];
const control = (title, a) => [
  [a, `${title} Pitch Control`, title, { min: 0x28, max: 0x58, format: semis }], [a + 1, `${title} Filter Control`, title, { format: signed }], [a + 2, `${title} Amplitude Control`, title, { format: signed }],
  [a + 3, `${title} PMod Depth`, title, {}], [a + 4, `${title} FMod Depth`, title, {}], [a + 5, `${title} AMod Depth`, title, {}],
];
const CC = { min: 0, max: 95, control: 'cc' };
const VELOCITY = { min: 1, max: 127 };
const PART_MORE = [
  [0x6d, 'Velocity Limit Low', 'Pitch and range', VELOCITY],
  [0x6e, 'Velocity Limit High', 'Pitch and range', VELOCITY],
  ...control('Poly After Touch', 0x53),
  [0x59, 'AC1 Controller', 'AC1', { ...CC, help: 'The controller that works as AC1 on this part.' }], ...control('AC1', 0x5a),
  [0x60, 'AC2 Controller', 'AC2', { ...CC, help: 'The controller that works as AC2 on this part.' }], ...control('AC2', 0x61),
  ...NAMES.map((n, i) => [0x41 + i, `Tuning ${n}`, 'Scale tuning', { format: (v) => `${signed(v)} cent` }]),
  ...RECEIVE.map((n, i) => [0x30 + i, `Receive ${n}`, 'Receive', SWITCH]),
];

/** An effect parameter the MU50 treats in its own way (the QY700's OS keeps some values free or fixed). */
function ownFx(kind, type, i, list) {
  const room = (type[0] >= 1 && type[0] <= 4) || (type[0] >= 0x10 && type[0] <= 0x13);
  if (room && i === 13) return { label: 'High Damp', panel: false, ...list('damp', 1) };
  if (type[0] >= 0x10 && type[0] <= 0x13 && i === 9) return { label: 'Dry/Wet', panel: false, ...list('dryWet', 1) };
  if (type[0] === 0x48 && i === 10) return { label: 'Stage', panel: false, min: 3, max: 10 };
  return undefined;
}

/** What the MU50's own tone generator is besides its names (the MU15 has the same one). */
export const TONE = {
  parts: 16, fxParam: ownFx,
  channelText, channels: CHANNELS, channelHelp: 'The MIDI channel the part receives.',
  noteText,
  keyAssign: { options: [[0, 'Single'], [1, 'Multi']], help: 'What a repeated note does: Single stops the one before, Multi lets it sound on.' },
  partModes: [[0, 'normal'], [1, 'drum'], [2, 'drumS1'], [3, 'drumS2']],
  partMore: PART_MORE,
  systemInit: [0, 4, 0, 0, 127, 0, 64], velocityLimits: [1, 127],
};
const CORE = xgCore({ data, sounds, ...TONE });
export const {
  BANK_OPTIONS, EFFECT_TYPES, KITS, PARTS, PART_MODES, drumsInit, effectsInit, fxParam, kitNotes, loadKit, loadType, partsInit, placeOf,
  systemInit: xgSystemInit, typeOf, voiceName, voiceOptions, objectMessages: xgMessages, BLOCKS, applyMessages, objectMessages,
} = CORE;

// the drum page shows these as they are stored in the modes TG300B and C/M (their kits' own scale), as +/- in XG
const RAW_DRUM = new Set(['Pitch Coarse', 'Cutoff Frequency', 'Resonance', 'EG Attack', 'EG Decay1', 'EG Decay2']);
const drumsOf = (core, inOtherMode) => core.PARAMS.drums.map((p) => (RAW_DRUM.has(p.label) ? { ...p, dynamic: (_d, ctx) => (inOtherMode(ctx) ? { format: String } : {}) } : p));

// a low note limit set above the high one takes the high one along, and the other way round; a new channel switches the
// portamento off
const partsOf = (core) => core.PARAMS.parts.map((p) => {
  const a = p.addr?.[2];
  if (a === 0x04) return { ...p, after: (d) => { d[p.offset - 4 + 0x67] = 0; } };
  if (a !== 0x0f && a !== 0x10) return p;
  const other = a === 0x0f ? p.offset + 1 : p.offset - 1;
  return { ...p, after: (d, v) => { if (a === 0x0f ? d[other] < v : d[other] > v) d[other] = v; } };
});
/** The drum and part parameters of a core with this tone generator; sounds(ctx): not null in another sound module mode than XG. */
export const toneParams = (core, inOtherMode) => ({ parts: partsOf(core), drums: drumsOf(core, inOtherMode) });
const { parts, drums } = toneParams(CORE, sounds);

// ------------------------------------------------------------------ model 49: settings
export const OWN = 0x49;
const dev = (ctx) => (ctx?.deviceId ?? 0) & 15;
export const ownSet = (ctx, addr, bytes) => [0xf0, YAMAHA, 0x10 | dev(ctx), OWN, ...addr, ...bytes, 0xf7];
export const ownRequest = (ctx, addr) => [0xf0, YAMAHA, 0x20 | dev(ctx), OWN, ...addr, 0xf7];
export const ownAsk = (ctx, addr) => [0xf0, YAMAHA, 0x30 | dev(ctx), OWN, ...addr, 0xf7];
export function ownBulk(ctx, addr, bytes) {
  const body = [bytes.length >> 7, bytes.length & 127, ...addr, ...bytes];
  return [0xf0, YAMAHA, dev(ctx), OWN, ...body, checksum(body), 0xf7];
}
export const isOwn = (raw) => raw?.length > 7 && raw[0] === 0xf0 && raw[1] === YAMAHA && raw[3] === OWN;
/** A message of model 49: { bulk, addr, data } or null. */
export function parseOwn(raw) {
  if (!isOwn(raw)) return null;
  const as4c = Array.from(raw); as4c[3] = 0x4c;
  return parseXg(as4c);
}

export const SYSTEM_SIZE = 18;
export const SETTINGS_AT = 8;
const setting = (i, label, extra) => ({ key: `set${i}`, label, offset: SETTINGS_AT + i, min: 0, max: 1, group: 'MU50', own: [0, 0, i], ...extra });
export const SYSTEM = [
  {
    key: 'module', label: 'Sound module', offset: MODE_AT, min: 0, max: 4, options: MODES, group: 'Sound module', readOnly: true, relayout: true,
    help: 'The mode the MU50 was in when it was read. Change it with the button Sound module.',
  },
  ...CORE.SYSTEM,
  setting(3, 'RcvGMExcl', { ...SWITCH, help: 'Take the message GM System On.' }),
  setting(4, 'RcvBankSel', { ...SWITCH, help: 'Take bank selects.' }),
  setting(0, 'Mute Lock', { ...SWITCH, help: 'On: a program change from outside leaves the mutes as they are.' }),
  setting(5, 'DumpIntrval', { options: [50, 100, 150, 200, 300].map((ms, v) => [v, `${ms} ms`]), help: 'The pause between the messages of a dump. The answers to this editor wait as long; after a change the MU50 may answer nothing for 4 seconds.' }),
  setting(8, 'Contrast', { max: 7, format: (v) => String(v + 1) }),
  setting(9, 'Thru Port', { options: Array.from({ length: 8 }, (_, v) => [v, String(v + 1)]), help: 'The port of the computer connection that is passed on at MIDI OUT.' }),
  setting(6, 'Receive channel', { group: 'PERFORM', options: [...Array.from({ length: 16 }, (_, v) => [v, String(v + 1)]), [16, 'all']], control: 'list', help: 'The MIDI channel in the sound module mode PERFORM.' }),
  setting(7, 'SysTran', { group: 'PERFORM', min: 0x28, max: 0x58, format: semis, help: 'Transposes the performances.' }),
];
export const systemInit = () => Uint8Array.from([...xgSystemInit(), MODE.XG, 0, 0, 0, 1, 1, 2, 0, 0x40, 1, 0]);
export const systemMessages = (d, ctx) => [...xgMessages('system', d.subarray(0, 7), ctx), ownBulk(ctx, [0, 0, 0], Array.from(d.subarray(SETTINGS_AT, SETTINGS_AT + 10)))];
/** Put system messages (both models) into the data; { data, count }. */
export function applySystem(msgs, base) {
  const d = Uint8Array.from(base);
  let count = 0;
  for (const raw of msgs) {
    const x = parseXg(raw), o = parseOwn(raw);
    const at = x && placeOf(x.addr)?.key === 'system' ? x.addr[2] : o && !o.addr[0] && !o.addr[1] && o.addr[2] < 10 ? SETTINGS_AT + o.addr[2] : -1;
    if (at < 0) continue;
    const end = at < MODE_AT ? MODE_AT : SYSTEM_SIZE;
    (x ?? o).data.forEach((v, i) => { if (at + i < end) d[at + i] = v & 127; });
    count++;
  }
  return { data: d, count };
}

// The mode changes. XG, TG300B and DOC have a message of their own; the others are reached with the unit's panel keys, which
// it also takes over MIDI (model 49, 0A 00 key: 1 press, 0 release): MODULE, then VALUE + as often as the mode needs, PLAY.
// XG first in every case: in C/M the MU50 does not take the message for TG300B.
export const XG_ON = (ctx) => xgSet(ctx, [0, 0, 0x7e], [0]);
const GS_RESET = [0xf0, 0x41, 0x10, 0x42, 0x12, 0x40, 0x00, 0x7f, 0x00, 0x41, 0xf7];
const DOC_ON = [0xf0, YAMAHA, 0x73, 0x01, 0x14, 0xf7];
const KEY = { play: 0, module: 2, up: 14 };
const press = (ctx, key) => [ownSet(ctx, [0x0a, 0, key], [1]), ownSet(ctx, [0x0a, 0, key], [0])];
export function moduleMessages(mode, ctx) {
  if (mode === MODE.XG) return [XG_ON(ctx)];
  if (mode === MODE.TG300B) return [XG_ON(ctx), GS_RESET];
  if (mode === MODE.DOC) return [XG_ON(ctx), DOC_ON];
  return [XG_ON(ctx), ...press(ctx, KEY.module), ...Array.from({ length: mode }, () => press(ctx, KEY.up)).flat(), ...press(ctx, KEY.play)];
}
const same = (a, b) => a.length === b.length && b.every((x, i) => x === a[i]);
export const isModuleChange = (raw) => { const r = Array.from(raw); return same(r, GS_RESET) || same(r, DOC_ON) || (r.length === 9 && r[1] === YAMAHA && r[3] === 0x4c && !r[4] && !r[5] && r[6] === 0x7e); };

/** The mode a set of parts belongs to, from what the unit answered for them (list: the ones read); `last`: where that does not decide it. */
export function moduleOfParts(parts, last = MODE.XG, list = Array.from({ length: PARTS }, (_, p) => p)) {
  const g = (p, a) => parts[p * PART_SIZE + a];
  if (list.every((p) => !g(p, 1) && !g(p, 2) && g(p, 3) === 12 && !g(p, 7))) return MODE.DOC;
  const kits = list.filter((p) => g(p, 7) > 0);
  if (kits.some((p) => g(p, 1) > 125)) return MODE.XG;
  const normal = list.filter((p) => !g(p, 7));
  if (normal.length && normal.every((p) => g(p, 1) > 125)) return MODE.CM;
  if (kits.length) return MODE.TG300B;
  return last === MODE.PERFORM || last === MODE.DOC ? MODE.XG : last;
}

export const PARAMS = { ...CORE.PARAMS, system: SYSTEM, parts, drums };
export const INIT = { ...CORE.INIT, system: systemInit };

/** The message(s) for one changed parameter (its value already in d). */
export function sendParam(p, v, d, ctx) {
  if (p.own) return ownSet(ctx, p.own, [d[p.offset]]);
  const mode = modeOf(ctx);
  if (p.part !== undefined && mode === MODE.CM) {
    const o = p.part * PART_SIZE;
    // C/M: only the program counts; a pan goes out mirrored (what is sent as left is kept as right)
    if (p.kind === 'voice') return [xgSet(ctx, [8, p.part, 3], [d[o + 3]]), xgRequest(ctx, [8, p.part, 0])];
    if (p.addr[2] === 0x0e) return xgSet(ctx, p.addr, [v ? 128 - v : 127]);
  }
  return CORE.sendParam(p, v, d, ctx);
}
/** A drum setup has one kit: the parts in the mode of part p (drumS1, drumS2) all get its kit. */
export function shareKit(d, p) {
  const o = p * PART_SIZE;
  if (d[o + 7] < 2) return;
  for (let q = 0; q < PARTS; q++) if (d[q * PART_SIZE + 7] === d[o + 7]) d.set(d.slice(o + 1, o + 4), q * PART_SIZE + 1);
}
/** All element reserves at 0, before the parts are sent: the unit does not take one that brings the sum with the parts it still
 *  holds over 32, not even in a bulk. */
export const freeReserves = (ctx) => Array.from({ length: PARTS }, (_, p) => xgSet(ctx, [8, p, 0], [0]));
/** An object as bulk dumps, as the unit takes them in its present mode. */
export function messagesFor(key, d, ctx) {
  if (key === 'system') return systemMessages(d, ctx);
  if (key !== 'parts') return objectMessages(key, d, ctx);
  if (modeOf(ctx) !== MODE.CM) return [...freeReserves(ctx), ...objectMessages(key, d, ctx)];
  const e = Uint8Array.from(d);
  for (let p = 0; p < PARTS; p++) { const at = p * PART_SIZE + 0x0e; e[at] = e[at] ? 128 - e[at] : 127; }
  return [...freeReserves(ctx), ...objectMessages(key, e, ctx)];
}
