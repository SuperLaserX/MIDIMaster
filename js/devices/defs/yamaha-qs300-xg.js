// Yamaha QS300: the tone generator over MIDI in the XG format (model 4C): system, effects, the 16 parts and the two drum setups.
// The tables and messages are those of the shared XG core (yamaha-xg-core.js). Here is what the QS300 has of its own: its answers
// carry no checksum, and several hold the values of other addresses than the ones asked for (all of it read from the operating
// system 01.05 in the project's H8/300H emulator; docs/devices/yamaha-qs300.md). canon() turns answers into common XG messages.

import { PART_SIZE, drumAt, isXg, noteText, parseXg as common, xgBulk, xgCore, xgRequest, xgSet } from './yamaha-xg-core.js';
import * as data from './yamaha-qs300-data.js';

const channelName = (c) => (c > 15 ? 'Off' : String(c + 1).padStart(2, '0'));
const isReverb = (t) => t[0] < 5 || (t[0] >= 0x10 && t[0] < 0x14);

/** The answer to a request, as sent: no checksum before the end. */
export function parseAnswer(raw) {
  if (!isXg(raw) || (raw[2] & 0xf0) || raw.length < 11) return null;
  const n = raw[4] * 128 + raw[5];
  return raw.length === n + 10 || (raw.length === 11 && raw[6] === 2 && raw[8] === 0x40) ? { bulk: true, addr: Array.from(raw.slice(6, 9)), data: Array.from(raw.slice(9, -1)) } : null;
}
/**
 * The values as they are in the unit: a part that was never given a channel reports channel 1, while it receives its own; the
 * second byte of a reverb or chorus type comes doubled.
 */
function tidy([h, m, l], d) {
  if (h === 8 && !l && d.length > 4 && !d[4]) d[4] = m;
  if (h === 2 && (l === 0 || l === 0x20) && d.length > 1) d[1] >>= 1;
  return d;
}
/** Settings of two bytes (42-55): bit 0 of each first byte comes with the pair after it. */
export const uncarry = (d) => d.map((v, i) => (i % 2 ? v : (v & 0x7e) | ((d[i + 2] ?? 0) & 1)));
export const carry = (d) => d.map((v, i) => (i % 2 ? v : (v & 0x7e) | (i ? d[i - 2] & 1 : 0)));
/** A message with its data under the addresses they belong to: bulk dump, parameter change or an answer; null: another one. */
export function parseXg(raw) {
  const m = common(raw);
  if (m) return m;
  const a = parseAnswer(raw);
  if (!a) return null;
  const [h, mid, low] = a.addr;
  if (h === 2 && mid === 1 && low >= 0x40) return low === 0x42 ? { ...a, addr: [2, 1, 0x41], data: [a.data[0], ...uncarry(a.data.slice(1, 21)), ...a.data.slice(21)] } : null; // canon() puts these together
  if (h === 8 && low) return low >= 0x2a && low < 0x3f ? { ...a, addr: [8, mid, low + 7] } : null;
  return { ...a, data: tidy(a.addr, a.data) };
}

export const XG_UNIT = {
  data, parts: 16, parse: parseXg,
  channelText: channelName, channels: [...Array.from({ length: 16 }, (_, c) => [c, channelName(c)]), [127, 'Off']],
  channelHelp: 'The MIDI channel the part receives, until the QS300 shows another page: then part 1 receives channel 1, part 2 channel 2, and so on.',
  noteText,
  keyAssign: { options: [[0, 'Single'], [1, 'Multi'], [2, 'Inst']], help: 'What a repeated note does: Single stops the one before, Multi lets it sound on, Inst is for drum parts.' },
  partModes: [[0, 'Normal'], [1, 'Drum'], [2, 'Drum setup 1'], [3, 'Drum setup 2'], [4, 'User Kit']],
  partMode: 'Normal: a voice. Drum: a kit as it is. Drum setup 1, 2: a kit with settings of its own, which can be edited. User Kit: the QS300\'s own kit.',
  systemInit: [0, 4, 0, 0, 127, 127, 64], velocityLimits: [1, 127],
  tailUnread: true,
  fxParam: (_kind, type, i) => {
    const own = type[5].find((p) => p[0] === i), text = own?.[1] === 'InitDelay' ? data.INIT_DELAY : own?.[1] === 'Delay Time' && type[0] === 0x14 ? data.LONG_DELAY : null;
    return text ? { label: own[1], panel: true, min: 0, max: isReverb(type) ? 63 : 127, format: (v) => text[v] ?? String(v) } : undefined;
  },
};
const CORE = xgCore(XG_UNIT);

export { readParam, writeParam } from '../../core/model/memmap.js';
export {
  YAMAHA, XG, checksum, xgSet, xgRequest, xgBulk, isXg, isTestStart, signed, panText, noteText, SYSTEM_SIZE, EFFECTS_SIZE, FX_BLOCKS, VAR_TAIL, isKitBank, PART_SIZE, PART_BLOCKS, partLabel, NOTE_LOW, DRUM_SIZE, drumAt, DRUM_LIST, NOTE_HIGH, NOTES,
} from './yamaha-xg-core.js';
export const {
  BANK_OPTIONS: XG_BANKS, BLOCKS, CHANNELS, EFFECT_TYPES, INIT, KITS, PARTS, PART_MODES, SYSTEM, applyMessages, channelText, drumsInit, effectsInit, fxParam, kitNotes, loadKit, loadType, objectMessages, partsInit, placeOf, systemInit, typeOf,
} = CORE;
/** Drum setup 1 takes a change of one setting for the notes 24-84 only; for the others it needs the whole note. */
export const noChange = ([h, note] = []) => h === 0x30 && (note < 24 || note > 84);
export function sendParam(p, v, d, ctx) {
  if (!noChange(p.addr)) return CORE.sendParam(p, v, d, ctx);
  const at = drumAt(0, p.addr[1]);
  return xgBulk(ctx, [0x30, p.addr[1], 0], Array.from(d.subarray(at, at + 16)));
}

// ------------------------------------------------------------------ banks of its own: preset and user voices
export const PRESET_BANK = 63 * 128, USER_BANK = 63 * 128 + 1;
const n3 = (v) => String(v).padStart(3, '0');
export const BANK_OPTIONS = [[USER_BANK, 'User voices'], [PRESET_BANK, 'Preset voices'], ...XG_BANKS];
const PRESETS = data.PRESETS.map((n, i) => [i, `${n3(i + 1)} ${n}`]);
/** The voices of a bank. userName(i): the name of user voice i where it is known. */
export function voiceOptions(msb, lsb, userName = null) {
  if (msb === 63) return lsb === 1 ? PRESETS.map(([i]) => [i, `${n3(i + 1)} ${userName?.(i) ?? ''}`.trim()]) : PRESETS;
  return CORE.voiceOptions(msb, lsb);
}
export const voiceName = (msb, lsb, pgm) => (voiceOptions(msb, lsb).find(([p]) => p === pgm)?.[1] ?? n3(pgm + 1)).slice(4);
const ASSIGN = XG_UNIT.keyAssign.options;
const parts = CORE.PARAMS.parts.map((p) => {
  const o = p.part * PART_SIZE, bank = p.key.endsWith('_bank'), a = p.offset - o;
  if (a === 0) return { ...p, help: 'Notes kept for this part. The QS300 does not take a value that brings the sum of all parts over 32.' };
  if (a === 6) return { ...p, dynamic: (d) => (d[o + 7] || d[o + 6] > 1 ? {} : { options: ASSIGN.slice(0, 2) }) };
  if (a === 0x0f || a === 0x10) return { ...p, after: (d) => { const other = o + 0x1f - a; if (d[o + 0x0f] > d[o + 0x10]) d[other] = d[p.offset]; } }; // the limits push each other
  if (!/_(bank|voice)$/.test(p.key)) return p;
  return bank ? { ...p, options: BANK_OPTIONS, dynamic: (d) => (d[o + 1] === 63 && d[o + 2] < 2 ? { options: BANK_OPTIONS } : { options: BANK_OPTIONS, ...p.dynamic(d, null) }) }
    : { ...p, dynamic: (d, ctx) => { const l = voiceOptions(d[o + 1], d[o + 2], (i) => ctx?.names?.voice?.get?.(`0:${i}`)); return { options: l.some(([x]) => x === d[o + 3]) ? l : [...l, [d[o + 3], n3(d[o + 3] + 1)]] }; } };
});
export const PARAMS = { ...CORE.PARAMS, parts };

/**
 * The bank of a part's bulk dump waits for a program: until one comes, the QS300 does not take a change of the part's mode, and a
 * kit puts the part to mode Drum. So the program follows the dump, then the mode of a drum part, then the voice or kit. (A kit brings its
 * settings into the drum setup of the part.)
 */
export function withVoices(msgs, ctx = {}) {
  return msgs.flatMap((raw, i) => {
    const m = common(raw), next = msgs[i + 1] && common(msgs[i + 1]);
    if (!m?.bulk || m.addr[0] !== 8 || m.addr[2] || m.data.length < 8 || (next && !next.bulk && next.addr[0] === 8 && next.addr[1] === m.addr[1])) return [raw];
    const [, msb, lsb, pgm, , , , mode] = m.data, set = (a, v) => Uint8Array.from(xgSet(ctx, [8, m.addr[1], a], [v]));
    return [raw, set(3, pgm), ...(mode ? [set(7, mode)] : []), set(1, msb), set(2, lsb), set(3, pgm)];
  });
}

// ------------------------------------------------------------------ reading: what to ask for, and what the answers are
const ask = (ctx, addr, kind = 0x20) => { const m = xgRequest(ctx, addr); m[2] = (m[2] & 15) | kind; return m; };
/** The addresses of a part that only a request for one value gives (asked for seven addresses below their own). */
export const PART_SINGLES = [0x30, ...Array.from({ length: 0x6f - 0x46 }, (_, i) => 0x46 + i)];
const BATCH = 14; // requests at once; more than about 50 waiting ones are too many for the QS300
const chunks = (list) => Array.from({ length: Math.ceil(list.length / BATCH) }, (_, i) => list.slice(i * BATCH, (i + 1) * BATCH));
const isSingle = (raw) => isXg(raw) && (raw[2] & 0xf0) === 0x10 && raw.length === 9 && raw[4] === 8;
/** Requests that go out together: [address, one value instead of a block]. */
const together = (label, list) => ({
  label, count: list.length, bytes: (ctx) => list.map(([addr, one]) => ask(ctx, addr, one ? 0x30 : 0x20)),
  accept: (raw) => { const one = isSingle(raw), addr = one ? raw.slice(4, 7) : parseAnswer(raw)?.addr; return !!addr && list.some(([a, single]) => !!single === one && a.every((x, i) => x === addr[i])); },
});
/** What reads each object: [{ label, bytes(ctx): the requests, accept(raw), count: the answers }]. */
export const STEPS = {
  system: [together('System', [[[0, 0, 0]]])],
  effects: [together('Effects', [0, 0x10, 0x20, 0x30, 0x40, 0x42, 0x60].map((a) => [[2, 1, a]]))],
  parts: Array.from({ length: CORE.PARTS }, (_, p) => chunks([[[8, p, 0]], [[8, p, 0x2a]], ...PART_SINGLES.map((a) => [[8, p, a - 7], true])]).map((l, i) => together(`Part ${p + 1}${i ? `, more ${i}` : ''}`, l))).flat(),
  drums: [0, 1].flatMap((s) => chunks(CORE.BLOCKS.drums.filter((b) => b.addr[0] === 0x30 + s).map((b) => [b.addr])).map((l) => together(`Drum setup ${s + 1}, notes ${l[0][0][1]}-${l.at(-1)[0][1]}`, l))),
};

/** The variation type 40 and up whose first byte the QS300 leaves out: the one of this second byte whose own values fit best. */
export function guessType(lsb, values) {
  const fit = (t) => values.reduce((n, v, i) => n + (v === t[6][i] ? 1 : 0), 0);
  return CORE.EFFECT_TYPES.variation.filter((t) => t[0] >= 0x40 && t[1] === lsb).map((t) => [fit(t), t]).sort((a, b) => b[0] - a[0])[0]?.[1] ?? null;
}
/**
 * The QS300's answers as common XG bulk dumps, each value under its own address; other messages stay. ctx: the device number;
 * answers: all of them are answers; the ones to requests for one value of a part look like changes, but are under another address.
 */
export function canon(msgs, ctx = {}, answers = false) {
  const out = [], half = new Map(); // part -> its addresses 30-6E as far as they came
  const put = (p, a, v) => { if (!half.has(p)) half.set(p, new Map()); half.get(p).set(a, v & 127); };
  let head = null, rest = null, tail = null;
  for (const raw of msgs) {
    if (answers && isSingle(raw)) { put(raw[5], raw[6] + 7, raw[7]); continue; }
    const a = parseAnswer(raw);
    if (!a || common(raw)) { out.push(raw); continue; }
    const [h, mid, low] = a.addr;
    if (h === 8 && low) { a.data.forEach((v, i) => put(mid, low + 7 + i, v)); continue; }
    if (h === 2 && low === 0x40) { head = a.data; continue; }
    if (h === 2 && low === 0x42) { rest = parseXg(raw).data; continue; }
    if (h === 2 && low === 0x60) { tail = a.data; continue; }
    out.push(Uint8Array.from(xgBulk(ctx, a.addr, tidy(a.addr, a.data).map((v) => v & 127))));
  }
  const bulk = (addr, d) => out.push(Uint8Array.from(xgBulk(ctx, addr, d)));
  if (rest) {
    const values = [...rest.slice(1, 21), ...(tail ? tail.slice(3, 6) : [])];
    const type = head?.length > 2 ? head[1] >> 1 : guessType(rest[0], values)?.[0];
    if (type !== undefined) bulk([2, 1, 0x40], [type, ...rest, ...(tail ? tail.slice(0, 3) : [])]);
    if (tail) bulk([2, 1, 0x70], [...tail.slice(3, 6), ...(CORE.EFFECT_TYPES.variation.find((t) => t[0] === type && t[1] === rest[0])?.[6].slice(23, 26) ?? [0, 0, 0])]);
  }
  for (const [p, m] of half) {
    const all = Array.from({ length: 63 }, (_, i) => m.get(0x30 + i));
    if (all.every((v) => v !== undefined)) bulk([8, p, 0x30], all);
    else for (const [a, v] of m) if (a >= 0x30) bulk([8, p, a], [v]);
  }
  return out;
}
