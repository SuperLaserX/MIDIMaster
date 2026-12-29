// Yamaha TG100 (VER=1.10): its own SysEx protocol (model 27), the system settings with the reverb, the 16 parts, the 64 internal
// voices and the notes of the drum part. Ranges, texts and behaviour from its operating system. docs/devices/yamaha-tg100.md.

import { PRESETS, DO_VOICES, CM_VOICES, WAVES, KIT_NOTES } from './yamaha-tg100-data.js';
import { programChoices } from '../generic/program-list.js';

export { PRESETS, WAVES };
export const YAMAHA = 0x43, MODEL = 0x27, ASK = 0x7a;
const ASK_TEXT = Array.from('LM  0068RQ', (c) => c.charCodeAt(0));
export const PARTS = 16, PART_SIZE = 24, VOICES = 64, VOICE_SIZE = 96, NOTE_LOW = 27, NOTES = 82, OFF = 16;
export const SETTINGS_SIZE = 10, REVERB_AT = 10, REVERB_SIZE = 6, SYSTEM_SIZE = SETTINGS_SIZE + REVERB_SIZE, MODE_AT = 7, MONO = 3;
export const DRUM_SIZE = NOTES * 3, PARTS_SIZE = PARTS * PART_SIZE;
/** Where the objects lie: the addresses are those of the unit's own memory. */
const BASE = 0xc0000, PRESET_BASE = 0x90410, VERSION = 0x90400;
export const PLACES = { system: 0, parts: 0x10, voice: 0x190, drums: 0x1990 };
const END = PLACES.drums + DRUM_SIZE;

export const MODE = { GM: 0, DO: 1, CM: 2 };
export const MODES = [[0, 'General MIDI'], [1, 'Disk Orchestra'], [2, 'C/M']];
export const modeOf = (ctx) => ctx?.data?.system?.[MODE_AT] ?? MODE.GM;

// ------------------------------------------------------------------ messages
const seven = (n) => [(n >> 14) & 127, (n >> 7) & 127, n & 127];
const sum = (b) => (128 - (b.reduce((x, y) => x + y, 0) & 127)) & 127;
const dev = (ctx) => (ctx?.deviceId ?? 0) & 15;
/** Data for an address of the unit's memory (at: from the start of its working memory). */
export function message(ctx, at, data) { const b = [...seven(BASE + at), ...data]; return [0xf0, YAMAHA, 0x10 | dev(ctx), MODEL, ...b, sum(b), 0xf7]; }
function ask(ctx, addr, count) { const b = [...seven(addr), ...seven(count), 0, 0, 0, 0, 0, 0, 0, 0, 0]; return [0xf0, YAMAHA, 0x20 | dev(ctx), ASK, ...ASK_TEXT, ...b, sum(b), 0xf7]; }
export const request = (ctx, at, count) => ask(ctx, BASE + at, count);
export const presetRequest = (ctx, n) => ask(ctx, PRESET_BASE + n * VOICE_SIZE, VOICE_SIZE);
export const versionRequest = (ctx) => ask(ctx, VERSION, 16);

const framed = (raw) => raw?.length > 8 && raw[0] === 0xf0 && raw[1] === YAMAHA && raw[raw.length - 1] === 0xf7;
const isAsk = (raw) => framed(raw) && (raw[2] & 0xf0) === 0x20 && raw[3] === ASK && ASK_TEXT.every((c, i) => raw[4 + i] === c);
export const isOwn = (raw) => (framed(raw) && (raw[2] & 0xf0) === 0x10 && raw[3] === MODEL) || isAsk(raw);
/** { request, device, at (from the start of the working memory; negative: the preset voices), data | count, ok } or null. */
export function parse(raw) {
  if (!isOwn(raw)) return null;
  const request = isAsk(raw), body = Array.from(raw).slice(request ? 14 : 4, -1), n = (i) => (body[i] << 14) | (body[i + 1] << 7) | body[i + 2];
  const m = { request, device: raw[2] & 15, at: n(0) - BASE, ok: (body.reduce((a, b) => a + b, 0) & 127) === 0 && body.every((x) => x < 128) };
  return request ? { ...m, count: n(3) } : { ...m, data: body.slice(3, -1) };
}
/** Which object a place belongs to: { key, at (in the object's data; voices: in the voice), slot } or null. */
export function placeOf(at) {
  if (!(at >= 0 && at < END)) return null;
  if (at >= PLACES.drums) return { key: 'drums', at: at - PLACES.drums };
  if (at >= PLACES.voice) { const n = at - PLACES.voice; return { key: 'voice', slot: Math.floor(n / VOICE_SIZE), at: n % VOICE_SIZE }; }
  if (at >= PLACES.parts) { const n = at - PLACES.parts; return { key: 'parts', at: partOf(Math.floor(n / PART_SIZE)) * PART_SIZE + (n % PART_SIZE) }; }
  return { key: 'system', at };
}
/** The unit keeps part 10 first, then parts 1-9 and 11-16. */
export const blockOf = (part) => (part === 9 ? 0 : part < 9 ? part + 1 : part);
export const partOf = (block) => (block === 0 ? 9 : block < 10 ? block - 1 : block);
export const partLabel = (p) => (p === 9 ? 'Part 10 (drums)' : `Part ${p + 1}`);
const partPlace = (o) => PLACES.parts + blockOf(Math.floor(o / PART_SIZE)) * PART_SIZE + (o % PART_SIZE);

/** Put the messages for an object into a copy of its data: { data, count, slot (of the first voice) }. */
export function applyMessages(key, msgs, base) {
  const data = Uint8Array.from(base);
  let count = 0, slot = null;
  for (const raw of msgs) {
    const m = parse(raw);
    if (!m || m.request || !m.ok) continue;
    let mine = false;
    m.data.forEach((v, i) => { const p = placeOf(m.at + i); if (p?.key !== key || (key === 'voice' && p.slot !== (slot ??= p.slot))) return; data[p.at] = v; mine = true; });
    if (mine) count++;
  }
  return { data, count, slot };
}

export const settingsMessages = (d, ctx) => [message(ctx, 0, d.slice(0, SETTINGS_SIZE)), message(ctx, REVERB_AT, d.slice(REVERB_AT, SYSTEM_SIZE))];
export const partMessages = (d, ctx) => Array.from({ length: PARTS }, (_, b) => message(ctx, PLACES.parts + b * PART_SIZE, d.slice(partOf(b) * PART_SIZE, (partOf(b) + 1) * PART_SIZE)));
export const voiceMessage = (d, slot, ctx) => message(ctx, PLACES.voice + slot * VOICE_SIZE, d);
export const drumMessages = (d, ctx) => Array.from({ length: NOTES }, (_, i) => message(ctx, PLACES.drums + 3 * i, d.slice(3 * i, 3 * i + 3)));

const CC = (ch, ...pairs) => pairs.map(([c, v]) => [0xb0 | ch, c, v]);
/** The unit plays with the bend range of its controller (RPN 0) only: the byte of the part alone changes nothing you hear. */
export const bendMessages = (ch, v) => CC(ch, [101, 0], [100, 0], [6, v], [101, 127], [100, 127]);
/** Program changes for a unit whose Receive Program Change may be off: it is on while they go out. */
const heard = (ctx, on, msgs) => (on === 0 ? [message(ctx, 5, [1]), ...msgs, message(ctx, 5, [0])] : msgs);
/** The bank a program belongs to in a mode where the unit picks the bank. */
const MODE_BANK = { [MODE.DO]: 0x70, [MODE.CM]: 0x7f };

/**
 * The same settings as messages that this unit takes in this mode (a file, a library entry, a whole send):
 * - Device Number and Exclusive stay as they are on the unit: another value would end the connection;
 * - the sound module mode goes first, alone: it puts the parts, the reverb and most settings back to its start values;
 * - the reverb goes last and its type alone: the unit loads the time and level of a type some time later, when it is not busy
 *   (def.gapAfter gives it that time), and would replace those sent before;
 * - a bank sent to a part in the modes Disk Orchestra and C/M breaks the part in the unit's program: its voice goes as a program
 *   change; so does Mono/Poly in Disk Orchestra, where every part is Poly: it is left out;
 * - the bend range goes as RPN 0 too (not for the drum part, which takes none); the notes of the drum part follow the parts, because a kit loads its own pan and reverb.
 */
export function forUnit(msgs, ctx) {
  let mode = modeOf(ctx), listens = ctx?.data?.system?.[5];
  const out = [], drums = [], reverb = [], parts = partsInit(), seen = new Set(), voiced = new Set();
  for (const raw of msgs) {
    const m = parse(raw), p = m && !m.request && m.ok ? placeOf(m.at) : null;
    if (!p) { out.push(Array.from(raw)); continue; }
    const c = { deviceId: m.device }, piece = (from, to, list = out) => { const a = Math.max(from - m.at, 0), b = Math.min(to - m.at, m.data.length); if (b > a) list.push(message(c, m.at + a, m.data.slice(a, b))); };
    if (p.key === 'drums') drums.push(Array.from(raw));
    else if (p.key === 'voice') out.push(Array.from(raw));
    else if (p.key === 'system') {
      const has = MODE_AT - m.at;
      listens = m.data[5 - m.at] ?? listens;
      if (has >= 0 && has < m.data.length) { mode = m.data[has]; piece(MODE_AT, MODE_AT + 1); }
      piece(0, 3); piece(5, MODE_AT); piece(MODE_AT + 1, SETTINGS_SIZE); piece(REVERB_AT, REVERB_AT + 1, reverb); piece(REVERB_AT + 1, SYSTEM_SIZE, reverb);
    } else {
      let at = m.at;
      while (at < m.at + m.data.length && at < PLACES.voice) {
        const block = Math.floor((at - PLACES.parts) / PART_SIZE), start = PLACES.parts + block * PART_SIZE, end = Math.min(start + PART_SIZE, m.at + m.data.length), part = partOf(block), o = part * PART_SIZE;
        for (let i = at; i < end; i++) { parts[o + i - start] = m.data[i - m.at]; seen.add(o + i - start); }
        if (mode === MODE.GM) piece(at, end);
        else {
           const mono = mode === MODE.DO ? start + MONO : end; piece(Math.max(at, start + 2), Math.min(end, mono)); piece(Math.max(at, mono + 1), end); if (seen.has(o) && seen.has(o + 1)) voiced.add(part); }
        at = end;
      }
    }
  }
  // programs and bend ranges go by channel: when two parts share one with different values, or a part has none, the parts take
  // turns on channel 1 and then get their own channels back
  const turns = [], byte = (p, a) => { const i = p * PART_SIZE + a; return seen.has(i) ? parts[i] : ctx?.data?.parts?.[i]; };
  const c = { deviceId: dev(ctx) }, channel = (p, ch) => message(c, partPlace(p * PART_SIZE + 2), [ch]);
  const others = Array.from({ length: PARTS }, (_, p) => p).filter((p) => p !== 9), programs = mode === MODE.GM ? [] : others.filter((p) => voiced.has(p) && byte(p, 0) === MODE_BANK[mode]);
  const bends = others.filter((p) => seen.has(p * PART_SIZE + BEND)), mine = others.filter((p) => programs.includes(p) || bends.includes(p));
  const say = (p, ch) => { if (programs.includes(p)) turns.push([0xc0 | ch, byte(p, 1)]); if (bends.includes(p)) turns.push(...bendMessages(ch, byte(p, BEND))); };
  const clash = (p) => byte(p, 2) === OFF || others.some((q) => q !== p && byte(q, 2) === byte(p, 2) && ((programs.includes(p) && byte(q, 1) !== byte(p, 1)) || (bends.includes(p) && byte(q, BEND) !== byte(p, BEND))));
  if (others.every((p) => byte(p, 2) !== undefined) && mine.some(clash)) {
    for (const p of others) turns.push(channel(p, OFF));
    for (const p of mine) { turns.push(channel(p, 0)); say(p, 0); turns.push(channel(p, OFF)); }
    for (const p of others) turns.push(channel(p, byte(p, 2)));
  } else for (const p of mine) if (byte(p, 2) < OFF) say(p, byte(p, 2));
  out.push(...(programs.length ? heard(c, listens, turns) : turns));
  return [...out, ...drums, ...reverb];
}
/** Every setting but the mode (it would put the parts back to its start values), the Device Number and Exclusive. */
export const systemSend = (d, ctx) => forUnit([message(ctx, 0, d.slice(0, 3)), message(ctx, 5, d.slice(5, MODE_AT)), message(ctx, 8, d.slice(8, SETTINGS_SIZE)), message(ctx, REVERB_AT, d.slice(REVERB_AT))], ctx);
/** A write that is no setting: the unit has commands there, which put everything back or start its dump. */
export const isCommand = (raw) => { const m = parse(raw); return !!m && !m.request && !placeOf(m.at); };

// ------------------------------------------------------------------ start values
export const REVERBS = ['Hall1', 'Hall2', 'Room1', 'Room2', 'Plate1', 'Plate2', 'Delay1', 'Delay2'];
/** The time and level a reverb type starts with: the unit loads them with the type. */
export const REVERB_START = [[33, 62], [41, 65], [20, 66], [14, 67], [7, 68], [15, 60], [40, 65], [35, 63]];
export const systemInit = () => Uint8Array.from([8, 0, 0x40, 0x10, 1, 1, 1, 0, 0x7f, 1, 0, ...REVERB_START[0], 0, 0, 0]);
const PART = [0x38, 0, 0, 1, 8, 0, 64, 100, 8, 8, 0, 127, 4, 64, 64, 64, 64, 64, 2, 15, 0, 64, 0, 0];
const BEND = 0x12;
export function partsInit() {
  const d = new Uint8Array(PARTS_SIZE);
  for (let p = 0; p < PARTS; p++) { d.set(PART, p * PART_SIZE); d[p * PART_SIZE + 2] = p; }
  return d;
}
const ELEMENT = [0, 1, 64, 64, 64, 64, 64, 64, 8, 0, 8, 0, 8, 0, 8, 0, 0, 4, 0, 0, 0, 0, 0, 1, 1, 0, 63, 63, 63, 63, 64, 64, 64, 64, 64, 0];
export const ELEMENT_AT = [0x18, 0x3c], ELEMENT_SIZE = 36, NAME_AT = 0x10, NAME_LENGTH = 8;
export function voiceInit(name = 'Init') {
  const d = new Uint8Array(VOICE_SIZE);
  d.set([0, 100, 100, 64, 64, 64, 10, 0, 10, 0, 0, 60, 64, 64, 0, 60]);
  for (const at of ELEMENT_AT) d.set(ELEMENT, at);
  return setName(d, name);
}
export const drumsInit = () => { const d = new Uint8Array(DRUM_SIZE); for (let i = 0; i < NOTES; i++) d.set([127, 0, 4], 3 * i); return d; };
export const nameOf = (d) => String.fromCharCode(...d.slice(NAME_AT, NAME_AT + NAME_LENGTH)).trimEnd();
export function setName(d, name) { const t = String(name ?? '').padEnd(NAME_LENGTH).slice(0, NAME_LENGTH); for (let i = 0; i < NAME_LENGTH; i++) { const c = t.charCodeAt(i); d[NAME_AT + i] = c >= 32 && c < 128 ? c : 32; } return d; }

// ------------------------------------------------------------------ values
const n3 = (v) => String(v).padStart(3, '0');
const signedBy = (mid) => (v) => `${v > mid ? '+' : ''}${v - mid}`;
const signed = signedBy(64), semis = (v) => `${signed(v)} semitones`;
const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteText = (v) => `${KEYS[v % 12]}${Math.floor(v / 12) - 2}`;
const OFF_ON = [[0, 'Off'], [1, 'On']];
/** Pan is a signed half byte: 1-7 right, 15-9 left. */
const PAN = (eight) => [...[9, 10, 11, 12, 13, 14, 15].map((v) => [v, `L${16 - v}`]), [0, 'Center'], ...[1, 2, 3, 4, 5, 6, 7].map((v) => [v, `R${v}`]), [8, eight]];
export const panValue = (v) => (v === 8 ? 0 : v > 8 ? (v - 16) / 7 : v / 7);
export const panByte = (x) => { const v = Math.max(-7, Math.min(7, Math.round(x * 7))); return v < 0 ? 16 + v : v; };
const pair = (at, min, max, more) => ({ size: 2, min, max, get: (d) => d[at] * 16 + d[at + 1], set: (d, v) => { d[at] = v >> 4; d[at + 1] = v & 15; }, ...more });
const TUNE = (at) => pair(at, 0x1c, 0xe4, { format: (v) => `${signedBy(128)(v)} cents` });

export const SYSTEM = [
  { key: 'volume', label: 'Master Volume', offset: 8, min: 0, max: 127, group: 'System' },
  { key: 'tune', label: 'Master Tune', offset: 0, group: 'System', ...TUNE(0) },
  { key: 'transpose', label: 'Transpose', offset: 2, min: 0x28, max: 0x58, format: semis, group: 'System' },
  { key: 'mode', label: 'Sound Module Mode', offset: MODE_AT, options: MODES, control: 'list', readOnly: true, group: 'System', help: 'Which voices the parts play. Change it with the button "Sound module...": the unit puts its parts and most settings of this page back to the start values of the mode.' },
  { key: 'meter', label: 'Velocity Meter', offset: 9, options: [[0, 'Off'], [1, 'Auto'], [2, 'On']], group: 'System', help: 'The bars on the display that show how hard the parts play.' },
  { key: 'program', label: 'Receive Program Change', offset: 5, options: OFF_ON, control: 'switch', group: 'MIDI', help: 'Off: program changes do not select voices.' },
  { key: 'rxvolume', label: 'Receive Volume', offset: 6, options: OFF_ON, control: 'switch', group: 'MIDI', help: 'Off: controller 7 does not change the part volumes.' },
  { key: 'device', label: 'Device Number', offset: 3, options: [...Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]), [16, 'All']], control: 'list', group: 'MIDI', readOnly: true, help: 'Set on the unit. If it is not All, the SysEx device ID on the Connect page must be one lower: 0 for 1.' },
  { key: 'exclusive', label: 'Exclusive', offset: 4, options: OFF_ON, group: 'MIDI', readOnly: true, help: 'Set on the unit. Off: the TG100 takes no SysEx, so this editor cannot reach it.' },
  {
    key: 'reverb', label: 'Reverb Type', offset: REVERB_AT, options: REVERBS.map((n, i) => [i, n]), control: 'list', group: 'Reverb', relayout: true, help: 'A type starts with its own time and level. Reverb time at the start: Hall 1 2.4 s, Hall 2 3.2 s, Room 1 0.6 s, Room 2 0.9 s, Plate 1 3 s, Plate 2 6 s, Delay 1 1.2 s, Delay 2 2 s.',
    get: (d) => d[REVERB_AT], set: (d, v) => { if (v !== d[REVERB_AT]) d.set(REVERB_START[v], REVERB_AT + 1); d[REVERB_AT] = v; },
  },
  { key: 'time', label: 'Reverb Time', offset: REVERB_AT + 1, min: 3, max: 54, group: 'Reverb', help: 'The TG100 has no page for it. For the halls a step is 0.1 seconds; for the delays it sets how long they repeat.' },
  { key: 'level', label: 'Reverb Level', offset: REVERB_AT + 2, min: 0x18, max: 0x46, format: (v) => `${v < 64 ? '' : '+'}${v - 64} dB`, group: 'Reverb' },
];
export function sendSystem(p, _v, d, ctx) {
  if (p.key === 'reverb') return [message(ctx, REVERB_AT, [d[REVERB_AT]]), message(ctx, REVERB_AT + 1, d.slice(REVERB_AT + 1, REVERB_AT + 3))];
  return message(ctx, p.offset, d.slice(p.offset, p.offset + (p.size ?? 1)));
}
export const isReverbType = (raw) => { const m = parse(raw); return !!m && !m.request && m.at <= REVERB_AT && m.at + m.data.length > REVERB_AT; };

// ------------------------------------------------------------------ banks, voices, kits
export const BANK = { GM: 0, INTERNAL: 0x40, DO: 0x70, CM: 0x7f };
const BANKS = [[BANK.GM, 'General MIDI'], [BANK.INTERNAL, 'Internal'], [BANK.DO, 'Disk Orchestra'], [BANK.CM, 'C/M']];
/** The unit takes 00-3F as General MIDI, 40-6F as Internal, 70-7E as Disk Orchestra. */
export const bankOf = (b) => (b < 0x40 ? BANK.GM : b < 0x70 ? BANK.INTERNAL : b < 0x7f ? BANK.DO : BANK.CM);
const BANK_PRESETS = { [BANK.GM]: PRESETS.slice(0, 128).map((_, i) => i), [BANK.DO]: DO_VOICES, [BANK.CM]: CM_VOICES };
export const KITS = { 0: 'Standard', 8: 'Room', 16: 'Power', 24: 'Elctrnic', 25: 'Analog', 32: 'Jazz', 40: 'Brush', 48: 'Orchstra', 125: 'Clavinov', 126: 'RX', 127: 'C/M' };
/** The kit a program gives: the last one at or below it; null: silent. */
export const kitOf = (pgm) => (pgm > 55 && pgm < 125 ? null : Object.keys(KITS).map(Number).filter((k) => k <= pgm).at(-1));
const kitList = Object.entries(KITS).map(([p, n]) => [Number(p), `${n3(Number(p) + 1)} ${n}`]);
const VOICE_LISTS = Object.fromEntries(Object.entries(BANK_PRESETS).map(([b, l]) => [b, l.map((x, i) => (x === null ? null : [i, `${n3(i + 1)} ${PRESETS[x]}`])).filter(Boolean)]));
const internalNumber = (v) => n3(v + 1);
/** The name of a part's voice (names: ctx.names.voice, the names read so far). */
export function voiceName(part, bank, pgm, names = null) {
  if (part === 9) return kitOf(pgm) === null ? '' : KITS[kitOf(pgm)];
  const b = bankOf(bank);
  if (b === BANK.INTERNAL) return names?.get?.(`0:${Math.min(pgm, VOICES - 1)}`) ?? `Internal ${internalNumber(Math.min(pgm, VOICES - 1))}`;
  return PRESETS[BANK_PRESETS[b][pgm] ?? -1] ?? '';
}
/** Where a preset voice is played from: [bank, program] or null. */
export function presetPlace(n) {
  for (const b of [BANK.GM, BANK.CM, BANK.DO]) { const i = BANK_PRESETS[b].indexOf(n); if (i >= 0) return [b, i]; }
  return null;
}
function voiceOptions(part, bank, pgm, ctx) {
  const b = bankOf(bank), l = part === 9 ? kitList : b === BANK.INTERNAL ? programChoices(ctx, { object: 'voice', count: VOICES, label: internalNumber }) : VOICE_LISTS[b];
  if (l.some(([v]) => v === pgm)) return l;
  return [...l, [pgm, `${n3(pgm + 1)} ${part === 9 && kitOf(pgm) !== null ? `as ${KITS[kitOf(pgm)]}` : '(no voice)'}`]];
}

const CHANNELS = [...Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]), [OFF, 'Off']];
const NEAR = { min: 0x39, max: 0x47, format: signed };
// [byte, label, group, extra]
const PART_LIST = [
  [2, 'Receive Channel', 'Voice', { options: CHANNELS, control: 'list' }],
  [MONO, 'Mono/Poly', 'Voice', { options: [[0, 'Mono'], [1, 'Poly']], dynamic: (_d, ctx) => (modeOf(ctx) === MODE.DO ? { readOnly: true, help: 'In Disk Orchestra every part is Poly.' } : {}) }],
  [7, 'Volume', 'Mix', {}],
  [9, 'Pan', 'Mix', { options: PAN('Voice'), control: 'list', help: 'Voice: each element keeps the pan of its voice.' }],
  [0x0c, 'Reverb Send', 'Mix', { max: 8 }],
  [6, 'Note Shift', 'Pitch and range', { min: 0x28, max: 0x58, format: semis }],
  [4, 'Tune', 'Pitch and range', { tune: true }],
  [0x0a, 'Note Limit Low', 'Pitch and range', { format: noteText, control: 'list' }],
  [0x0b, 'Note Limit High', 'Pitch and range', { format: noteText, control: 'list' }],
  [8, 'Velocity Sensitivity', 'Pitch and range', { max: 15, help: '0: every note is almost equally loud.' }],
  [0x10, 'EG Attack', 'Envelope and vibrato', { ...NEAR, help: 'Added to the voice. Higher is faster.' }],
  [0x11, 'EG Release', 'Envelope and vibrato', { ...NEAR, help: 'Added to the voice. Higher is faster.' }],
  [0x0d, 'LFO Speed', 'Envelope and vibrato', NEAR],
  [0x0e, 'LFO Depth', 'Envelope and vibrato', { min: 0x31, max: 0x4f, format: signed }],
  [0x0f, 'LFO Delay', 'Envelope and vibrato', { format: signed }],
  [BEND, 'Pitch Bend Range', 'Controllers', { max: 24, bend: true, format: (v) => `${v} semitones`, help: 'Goes out as a controller (RPN 0) on the part\'s channel, so every part on that channel gets it.' }],
  [0x13, 'Modulation Wheel LFO Depth', 'Controllers', { max: 15, help: 'Multiplied by the voice\'s own setting.' }],
  [0x15, 'After Touch Pitch', 'Controllers', { min: 0x28, max: 0x58, format: semis }],
  [0x16, 'After Touch LFO Depth', 'Controllers', { max: 15, help: 'Multiplied by the voice\'s own setting.' }],
];
/** Part bytes that the operating system keeps and never uses. */
export const UNUSED_PART = [0x14, 0x17];
const own = (d, o) => bankOf(d[o]);
/** A program change selects the voice of every part on the channel. */
const byChannel = (d, o) => (d[o + 2] < OFF
  ? { help: 'Goes out as a program change, so every part on this channel gets it.', get: (x) => x[o + 1], set: (x, v) => { x[o + 1] = v; for (let q = 0; q < PARTS; q++) if (q !== 9 && x[q * PART_SIZE + 2] === x[o + 2]) x[q * PART_SIZE + 1] = v; } }
  : { readOnly: true, help: 'In this sound module mode a part needs a Receive Channel for a new voice.' });
export const PARAMS = Array.from({ length: PARTS }, (_, p) => {
  const o = p * PART_SIZE, base = { section: `p${p}`, part: p }, drum = p === 9;
  return [
    ...(drum ? [] : [{
      ...base, key: `p${p}_bank`, label: 'Bank', offset: o, min: 0, max: 127, group: 'Voice', control: 'list', options: BANKS, relayout: true,
      get: (d) => own(d, o), set: (d, v) => { if (own(d, o) !== v) d[o] = v; },
      dynamic: (_d, ctx) => (modeOf(ctx) === MODE.GM ? {} : { readOnly: true, help: 'The sound module mode (System page) sets the bank.' }),
    }]),
    {
      ...base, key: `p${p}_voice`, label: drum ? 'Drum Kit' : 'Voice', offset: o + 1, min: 0, max: 127, group: 'Voice', control: 'list', options: drum ? kitList : VOICE_LISTS[BANK.GM],
      dynamic: (d, ctx) => ({ options: voiceOptions(p, d[o], d[o + 1], ctx), ...(modeOf(ctx) === MODE.GM ? {} : drum ? { readOnly: true, help: 'The sound module mode (System page) sets the kit.' } : byChannel(d, o)) }),
    },
    ...PART_LIST.filter(([a]) => !drum || a !== BEND).map(([a, label, group, { tune, bend, ...extra }]) => ({
      ...base, key: `p${p}_${a}`, label, offset: o + a, min: 0, max: 127, group, ...(tune ? TUNE(o + a) : extra),
      ...(bend ? { get: (d) => d[o + a], set: (d, v) => { d[o + a] = v; if (d[o + 2] < OFF) for (let q = 0; q < PARTS; q++) if (q !== 9 && d[q * PART_SIZE + 2] === d[o + 2]) d[q * PART_SIZE + a] = v; } } : {}),
    })),
  ];
}).flat();
/** A live change of a part. */
export function sendPart(p, _v, d, ctx) {
  const o = p.part * PART_SIZE, a = p.offset - o, ch = d[o + 2];
  if (a < 2) {
    if (p.part === 9) ctx?.loaded?.delete?.('drums'); // the kit loads its own pan and reverb
    if (modeOf(ctx) === MODE.GM) return message(ctx, partPlace(o), d.slice(o, o + 2));
    return ch < OFF && p.part !== 9 ? heard(ctx, ctx?.data?.system?.[5], [[0xc0 | ch, d[o + 1]]]) : null;
  }
  if (a === BEND && ch < OFF) return bendMessages(ch, d[p.offset]);
  return message(ctx, partPlace(p.offset), d.slice(p.offset, p.offset + (p.size ?? 1)));
}
/** Put a voice on part 1 to hear it. */
export const playOnPart1 = (bank, pgm, ctx) => { ctx?.loaded?.delete?.('parts'); return message(ctx, partPlace(0), [bank, pgm]); };

// ------------------------------------------------------------------ voices
const waveText = (i) => { const n = WAVES[i]; return `${n3(i)}${!n ? '' : n[0] === '+' ? ` in ${n.slice(1)}` : ` ${n}`}`; };
export const WAVE_LIST = WAVES.map((_, i) => [i, waveText(i)]);
const SCALING = [[0, '100% (normal)'], [1, '50%'], [2, '20%'], [3, '10%'], [4, '5%'], [5, '0% (every key the same)']];
// [byte, label, group, extra]; a pair of bytes: { pair: [min, max, more] }
const COMMON = [
  [0, 'Elements', 'Voice', { options: [[0, 'One'], [1, 'Two']], relayout: true }],
  [5, 'Portamento Time', 'Voice', { help: 'Used while portamento is on (controller 65).' }],
  [6, 'Modulation Wheel LFO Depth', 'Voice', { max: 15 }],
  [8, 'After Touch LFO Depth', 'Voice', { max: 15, help: 'Multiplied by the part\'s own setting, which starts at 0.' }],
];
/** Voice bytes that the operating system keeps and never uses. */
export const UNUSED_VOICE = [7, 9, ELEMENT_AT[0] + 0x13, ELEMENT_AT[1] + 0x13];
const PER_ELEMENT = (e) => [
  [1 + e, 'Level', 'Mix', {}],
  [3 + e, 'Detune', 'Pitch', { min: 0x20, max: 0x5f, format: signed }],
  [0x0c + e, 'Note Shift', 'Pitch', { min: 0x28, max: 0x58, format: semis }],
  [e ? 0x0e : 0x0a, 'Pitch Scaling', 'Pitch', { options: e ? SCALING.slice(0, 5) : SCALING, control: 'list', help: 'How far the pitch follows the keys, from the center key.' }],
  [e ? 0x0f : 0x0b, 'Scaling Center Key', 'Pitch', { format: noteText, control: 'list' }],
];
const rate = (n) => [0x19 + n, n === 4 ? 'Release Rate' : `Rate ${n}`, 'Pitch EG', { max: 63 }];
const ELEMENT_LIST = [
  [0, 'Wave', 'Wave', { wave: true }],
  [0x10, 'Pan', 'Mix', { options: PAN('Voice (center)'), control: 'list' }],
  [0x23, 'Velocity Curve', 'Mix', { options: Array.from({ length: 8 }, (_, i) => [i, `Curve ${i + 1}`]), control: 'list', help: 'In Disk Orchestra every voice plays with curve 8.' }],
  [2, 'EG Attack', 'Amplitude EG', { min: 0x31, max: 0x4f, format: signed, help: 'Added to the wave\'s own envelope. Higher is faster.' }],
  [3, 'EG Release', 'Amplitude EG', { min: 0x31, max: 0x4f, format: signed, help: 'Added to the wave\'s own envelope. Higher is faster.' }],
  ...[1, 2, 3, 4].flatMap((n) => [
    [3 + n, `Break Point ${n}`, 'Level scaling', { format: noteText, control: 'list' }],
    [6 + 2 * n, `Offset ${n}`, 'Level scaling', { pair: [0, 255, { format: signedBy(128) }] }],
  ]),
  [0x16, 'Wave', 'LFO', { options: [[0, 'Triangle'], [1, 'Sample & hold']] }],
  [0x11, 'Speed', 'LFO', { max: 7 }],
  [0x12, 'Delay', 'LFO', {}],
  [0x14, 'Pitch Depth', 'LFO', { max: 15, help: 'Values above 7 sound like 7.' }],
  [0x15, 'Level Depth', 'LFO', { max: 7 }],
  [0x17, 'Range', 'Pitch EG', { options: [[0, '1/4 octave'], [1, '1/2 octave'], [2, '1 octave']], help: 'How far the highest and the lowest level bend the pitch.' }],
  [0x18, 'Velocity', 'Pitch EG', { options: [[0, 'On'], [1, 'Off']], help: 'On: soft notes bend less.' }],
  [0x19, 'Rate Scaling', 'Pitch EG', { max: 7, help: 'Higher keys run the envelope faster.' }],
  [0x1e, 'Level 0', 'Pitch EG', { format: signed }],
  ...[1, 2, 3, 4].flatMap((n) => [rate(n), [0x1e + n, n === 4 ? 'Release Level' : `Level ${n}`, 'Pitch EG', { format: signed }]]),
];
const voiceParam = (section, at, prefix) => ([a, label, group, { wave, pair: two, ...extra }]) => {
  const o = at + a, name = prefix ? `${prefix} ${group}` : group;
  return { section, key: `v${o}`, label, offset: o, min: 0, max: 127, group: name, ...(wave ? { ...pair(o, 0, WAVES.length - 1), options: WAVE_LIST, control: 'list' } : two ? pair(o, two[0], two[1], two[2]) : extra) };
};
export const VOICE = [
  ...COMMON.map(voiceParam('common', 0, '')),
  ...[0, 1].flatMap((e) => {
    const main = ELEMENT_LIST.map(voiceParam(`e${e}`, ELEMENT_AT[e], `Element ${e + 1}`)), shared = PER_ELEMENT(e).map(voiceParam(`e${e}`, 0, `Element ${e + 1}`));
    return [main[0], ...shared, ...main.slice(1)];
  }),
];
export const sendVoice = (slot) => (p, _v, d, ctx) => message(ctx, PLACES.voice + slot() * VOICE_SIZE + p.offset, d.slice(p.offset, p.offset + (p.size ?? 1)));

// ------------------------------------------------------------------ the notes of the drum part
export const DRUM_COLUMNS = [
  { key: 0, label: 'Level', help: 'A new kit leaves the levels as they are.' },
  { key: 1, label: 'Pan', help: 'Used while the Pan of part 10 is Voice.' },
  { key: 2, label: 'Reverb', help: 'With the Reverb Send of part 10 at 4 as shown here; each step of the part above or below adds or takes one.' },
];
const DRUM_EXTRA = [{}, { max: 15, options: PAN('Off'), control: 'list' }, { max: 8 }];
export const drumAt = (note, k) => 3 * (note - NOTE_LOW) + k;
export const DRUMS = Array.from({ length: NOTES }, (_, i) => DRUM_COLUMNS.map((c) => ({ key: `n${i + NOTE_LOW}_${c.key}`, label: c.label, offset: 3 * i + c.key, min: 0, max: 127, group: noteText(i + NOTE_LOW), help: c.help, ...DRUM_EXTRA[c.key] }))).flat();
export const sendDrum = (p, _v, d, ctx) => message(ctx, PLACES.drums + p.offset, [d[p.offset]]);

// The display has no names for drum notes; these are the reference manual's drum kit layouts (pages 25-28): [first note, names].
const toms = (k) => ({ 41: `${k} Low Tom 2`, 43: `${k} Low Tom 1`, 45: `${k} Mid Tom 2`, 47: `${k} Mid Tom 1`, 48: `${k} Hi Tom 2`, 50: `${k} Hi Tom 1` });
const listed = (first, s) => Object.fromEntries(s.split('/').map((n, i) => [first + i, n]));
const STANDARD = listed(29, 'Scratch Push/Scratch Pull/Stick/Click Noise/Metronome Click/Metronome Bell/Acoustic Bass Drum/Bass Drum 1/Side Stick/Acoustic Snare/Hand Clap/Electric Snare/Low Floor Tom/Closed Hi-Hat/High Floor Tom/Pedal Hi-Hat/Low Tom/Open Hi-Hat/Low-Mid Tom/Hi-Mid Tom/Crash Cymbal 1/High Tom/Ride Cymbal 1/Chinese Cymbal/Ride Bell/Tambourine/Splash Cymbal/Cowbell/Crash Cymbal 2/Vibraslap/Ride Cymbal 2/High Bongo/Low Bongo/Mute Hi Conga/Open Hi Conga/Low Conga/High Timbale/Low Timbale/High Agogo/Low Agogo/Cabasa/Maracas/Short Whistle/Long Whistle/Short Guiro/Long Guiro/Claves/Hi Wood Block/Low Wood Block/Mute Cuica/Open Cuica/Mute Triangle/Open Triangle/Shaker///Castanets/Taiko Drum High/Taiko Drum Low');
/** What a kit has in place of the Standard kit's notes (own: all its notes). */
const KIT_NAMES = {
  8: toms('Room'),
  16: { 36: 'MONDO kick', 38: 'Gated SD', ...toms('Room') },
  24: { 36: 'Elec BD', 38: 'Elec SD', 40: 'Gated SD', 52: 'Reverse Cymbal', ...toms('Elec') },
  25: { 36: 'Analog Bass Drum', 38: 'Analog Snare Drum', 42: 'Analog CHH', 44: 'Analog CHH', 46: 'Analog OHH', 62: 'Analog Hi Conga', 63: 'Analog Mid Conga', 64: 'Analog Low Conga', 75: 'Analog Claves', ...toms('Analog') },
  40: { 38: 'Brush Swish', 39: 'Brush Slap', 40: 'Brush Roll' },
  48: { 27: 'Closed Hi-Hat', 28: 'Pedal Hi-Hat', 29: 'Open Hi-Hat', 30: 'Ride Cymbal', 36: 'Concert BD', 38: 'Concert SD', 39: 'Castanets', 40: 'Concert SD', 57: 'Crash Cymbal', 59: 'Concert Cymbal', ...Object.fromEntries(Array.from({ length: 13 }, (_, i) => [41 + i, `Timpani ${KEYS[(5 + i) % 12]}`])) },
};
const OWN_NAMES = {
  125: listed(30, 'Brush roll//HH closed heavy//Crash cymbal light/BD light/SD + rim heavy/Ride cymbal cup/SD + rim light/Brush cymbal/SD echo 2/BD normal/Rimshot/SD heavy/Brush shot/SD light/HH pedal/SD echo/Tom 4/HH closed normal/Tom 3/HH open/Tom 2/Tom 1/Ride cymbal normal/E. Tom 3/Crash cymbal normal/E. Tom 2/Crash cymbal normal/E. Tom 1/Conga low/Cabasa/Conga high/Metronome/Bongo high/Timbale low/Claves/Timbale high/Castanets/Cuica low/Cowbell/Cuica high/Handclaps/Agogo low//Agogo high/Bongo low/Cuica low/Tambourine/Crash cymbal normal/Triangle closed/Brush roll/Triangle open'),
  126: listed(27, 'Bass Drum 1/Bass Drum 1/Bass Drum 1/Bass Drum 1/Bass Drum 1/Bass Drum 1/Bass Drum 1/Bass Drum 1/Acoustic Bass Drum/Bass Drum 1/Bass Drum 1/Acoustic Bass Drum/Bass Drum 1/Low Floor Tom/High Floor Tom/Low Tom/Hi-Mid Tom/Acoustic Bass Drum/Bass Drum 1/Side Stick/Low Floor Tom/High Floor Tom/Acoustic Snare/Low Tom/Side Stick/Acoustic Snare/Hi-Mid Tom/Hand Clap/Cowbell//Closed Hi-Hat/Tambourine/Open Hi-Hat/Crash Cymbal 1/Chinese Cymbal/Ride Bell/Ride Cymbal 1/Low Conga/Open Hi Conga/Mute Hi Conga/Low Bongo/High Bongo/Low Timbale/High Timbale///Claves/Low Agogo/High Agogo///Short Whistle//////Electric Snare/Electric Snare/Electric Snare/Acoustic Snare/Acoustic Snare/Acoustic Snare/Acoustic Snare/Acoustic Snare/Acoustic Snare/Acoustic Snare/Acoustic Snare/Electric Snare/Acoustic Snare/Electric Snare/Electric Snare'),
  127: listed(35, 'Acoustic Bass Drum/Acoustic Bass Drum/Rim Shot/Acoustic Snare Drum/Hand Clap/Electric Snare Drum/Acoustic Low Tom/Closed Hi-Hat/Acoustic Low Tom/Open Hi-Hat 2/Acoustic Mid Tom/Open Hi-Hat 1/Acoustic Mid Tom/Acoustic High Tom/Crash Cymbal/Acoustic High Tom/Ride Cymbal///Tambourine//Cowbell////High Bongo/Low Bongo/Mute Hi Conga/Open Hi Conga/Low Conga/High Timbale/Low Timbale/High Agogo/Low Agogo/Cabasa/Maracas/Short Whistle/Long Whistle/Quijada//Claves'),
};
const notesOf = (s) => s.split(' ').flatMap((x) => { const [a, b = a] = x.split('-').map(Number); return Array.from({ length: b - a + 1 }, (_, i) => a + i); });
/** The notes of a kit with an instrument: [note, name] (the note's own name where the manual has none). */
export function kitNotes(pgm) {
  const k = kitOf(pgm);
  if (k === null) return [];
  return notesOf(KIT_NOTES[k] ?? KIT_NOTES[0]).map((n) => [n, (OWN_NAMES[k] ?? { ...STANDARD, ...KIT_NAMES[k] })[n] || noteText(n)]);
}
