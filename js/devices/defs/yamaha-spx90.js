// Yamaha SPX90 and SPX90II (effects units; OS SPX90 V1.1 and V1.2, SPX90II V1.1): the editor from their EPROMs (see
// docs/devices/yamaha-spx90.md). Every parameter, range and value text is what the unit's own display gives
// (yamaha-spx90-fw.js, written by tools/yamaha/spx90/spx90_fw.mjs); the messages and layouts are in yamaha-spx90-common.js;
// all of it is checked against the three programs in an emulator (tools/yamaha/spx90/check_editor.mjs).
//   effect    a memory: its title, one of 30 program types with that type's parameters, balance and output level, BYPASS.
//             The unit takes no parameter changes: Send writes the memory into a user memory (31-90) and plays it with a
//             program change
//   system    the program change tables A-D with their MIDI channels
// The two units share the format. The SPX90II has longer delays, faster modulation and one more parameter; which one is
// connected shows in the ROM memory FREEZE A (its END is the end of the recording: 2000 or 500).

import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy as tidyReport } from './translate-helpers.js';
import { programChoices } from '../generic/program-list.js';
import { TYPES, PARAMS, SPX90_RANGES, SPX90_LACKS, TEXTS, CHARS } from './yamaha-spx90-fw.js';
import { needsUnit } from './unit-presets.js';
import { neutral } from './yamaha-fx-start.js';
import * as M from './yamaha-spx90-common.js';
import { FACTOR, lcdChar, number, parseText, setWord, shape, tidy, unfold, word } from './yamaha-spx1000-common.js';

export { TYPES, PARAMS };
const { O, SIZE, SYS_SIZE, BANK, ROM, MEMORIES } = M;
const FAMILY = 'yamaha-spx90', II = 0, OLD = 1, UNITS = ['SPX90II', 'SPX90'];
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const BANK_NAMES = ['A', 'B', 'C', 'D'];
const FREEZE_A = 25, END_AT = O.data + 16;

/** What the editor knows of the unit: which one it is (known: found out, not only chosen), the user memory Send writes,
 *  the bank it selected, the tables, whether the ones shown came from the unit, the byte each memory keeps, the undo list. */
export const unit = { model: II, known: false, target: MEMORIES, bank: null, tables: null, sysRead: false, kept: new Map(), undo: [] };
let session;
export function forget() { unit.known = false; unit.bank = null; unit.tables = null; unit.sysRead = false; unit.kept.clear(); unit.undo = []; }
const same = (ctx) => { if (ctx && ctx.loaded !== session) { session = ctx.loaded; forget(); } };

// ------------------------------------------------------------------ texts
/** Firmware parameter k on unit u: {k, name, min, max, signed, table}. */
export const par = (k, u = II) => { const [name, lo, hi, signed, table] = PARAMS[k], r = u === OLD ? SPX90_RANGES[k] : null; return { k, name, min: r?.[0] ?? lo, max: r?.[1] ?? hi, signed: !!signed, table }; };
const shown = (k) => PARAMS[k][4] >= 0;
const lacks = (t, off, u) => u === OLD && SPX90_LACKS.some(([a, b]) => a === t && b === off);
export const valueText = (k, v) => unfold(TEXTS[PARAMS[k][4]], v);
const CODE_OF = new Map([...CHARS, ...range(0x20, 0x7d)].reverse().map((c) => [lcdChar(c), c])); // TITLE EDIT's characters win
const CODES = new Set(CODE_OF.values());
const TITLE_CHARS = [...new Set([...CHARS, ...range(0x20, 0x7d)].map(lcdChar))].join('');
export const titleOf = (d) => Array.from(d.subarray(0, M.TITLE), lcdChar).join('').replace(/\s+$/, '');
export function setTitle(d, text) {
  const t = [...String(text ?? '')].filter((c) => CODE_OF.has(c));
  for (let i = 0; i < M.TITLE; i++) d[i] = i < t.length ? CODE_OF.get(t[i]) : 0x20;
  return d;
}

// ------------------------------------------------------------------ memories
export const typeOf = (d) => d[O.type] & 0x3f;
export const typeName = (t) => TYPES[t - 1]?.[0] ?? `type ${t}`;
export const nameOf = (d) => titleOf(d).trim() || typeName(typeOf(d));
const PRESET_NAMES = TYPES.map(([name]) => name); // each type's name is its ROM memory's title
const LEVELS = [[0, 48], [2, 88]]; // BALANCE, OUT LVL
/** The parameters of type t that unit u has and a memory sets: [offset in the data, parameter]. */
export const partsOf = (t, u = II) => [...LEVELS, ...(TYPES[t - 1]?.[1] ?? []).filter(([off, k]) => shown(k) && !lacks(t, off, u))];
const valueAt = (d, off, k) => word(d, O.data + off, !!PARAMS[k][3]);

/** Our own start values where the general ones (yamaha-fx-start.js) do not fit. */
const START = [[/^REC MODE$/, 'MANUAL'], [/^VIB FRQ$/, '6.0 Hz'], [/^VIB RISE$/, '600ms'], [/^VIB DEPTH$/, '30 %'], [/^PANNING$/, '525ms'], [/^HOLD LEVEL$/, '80%'], [/^BASE KEY$/, 'C 3'], [/^INPUT TRG\.$/, 'OFF'], [/^DIRECTION$/, 'L-→R'], [/^HI FRQ$/, '4.0 kHz']];
/** Neutral settings of program type t (1-30) under its ROM memory's title. The ROM memories' own settings are read from the unit. */
export function start(t, seed = 0, u = unit.model) {
  const d = setTitle(new Uint8Array(SIZE), typeName(t));
  d[O.type] = t;
  for (const [i, [off, k]] of partsOf(t, u).entries()) {
    const p = par(k, u), text = (v) => valueText(k, v), own = START.find(([re]) => re.test(p.name))?.[1];
    const typed = own ?? (p.name === 'DELAY' ? (t >= 21 ? '1.0ms' : '20.0ms') : t === 8 && off < 12 && /DLY/.test(p.name) ? (off === 4 ? '200.0ms' : '240.0ms') : null);
    setWord(d, O.data + off, typed ? parseText(text, p.min, p.max, typed) : neutral(p.name, p.min, p.max, text, seed && seed + i));
  }
  return d;
}
/** Settings of ROM memory i for the demo unit: neutral ones, varied by its number (the emulator check puts the ROM's here). */
export const demoRom = { of: null };
const demoPreset = (i) => (demoRom.of ? Uint8Array.from(demoRom.of[i]) : start(i + 1, i + 1));

/** Values inside the ranges unit u has for the memory's type; an unknown type becomes the first. */
export function fit(d, u = unit.model) {
  const o = Uint8Array.from(d.subarray(0, SIZE));
  if (!TYPES[typeOf(o) - 1]) o.set(start(1, 0, u).subarray(O.data), O.data);
  for (const [off, k] of partsOf(typeOf(o), u)) { const p = par(k, u), v = valueAt(o, off, k), c = Math.max(p.min, Math.min(p.max, v)); if (c !== v) setWord(o, O.data + off, c); }
  for (let i = 0; i < M.TITLE; i++) if (!CODES.has(o[i])) o[i] = 0x20;
  return o;
}
/** The names of the parameters whose values unit u does not have. */
export const beyond = (d, u) => partsOf(typeOf(d)).filter(([off, k]) => { const p = par(k, u), v = valueAt(d, off, k); return lacks(typeOf(d), off, u) ? v !== 0 : v < p.min || v > p.max; }).map(([, k]) => PARAMS[k][0]);

// The unit does not store the last byte of a dump: the ninth parameter keeps its low byte. MIDI TRG. (types 18, 20, 28) is
// all in that byte; TRG. MSK (FREEZE A) and DELAY (PARAMETRIC EQ.) keep a part of it.
const ninth = (t, u = unit.model) => partsOf(t, u).find(([off]) => off === 20)?.[1] ?? null;
/** The value of the ninth parameter the unit has after d is written over a memory whose last byte is `low`; `word`: what to send. */
export function ninthAfter(d, low, u = unit.model) {
  const k = ninth(typeOf(d), u);
  if (k === null) return null;
  const p = par(k, u), want = valueAt(d, 20, k);
  const reach = range(0, p.max >> 8).map((h) => (h << 8) | low), inside = reach.filter((v) => v >= p.min && v <= p.max);
  const got = (inside.length ? inside : reach).reduce((a, v) => (Math.abs(v - want) < Math.abs(a - want) ? v : a));
  return { name: p.name, want, got, text: (v) => (v < p.min || v > p.max ? String(v) : valueText(k, v)) };
}
/** The memory as it is best sent to memory m: inside the unit's ranges, and the nearest ninth parameter. */
export function outData(m, d) {
  const o = fit(d), low = unit.kept.get(m), n = low === undefined ? null : ninthAfter(o, low);
  if (n) setWord(o, O.ninth, (n.got & 0xff00) | (n.want & 0xff)); // (the low byte sent is what was wanted: it is not stored)
  return o;
}

// ------------------------------------------------------------------ the page's controls
const shapes = new Map();
const shapeOf = (k, u) => { const key = `${k}/${u}`; if (!shapes.has(key)) { const p = par(k, u); shapes.set(key, { signed: p.signed, ...shape((v) => valueText(k, v), p.min, p.max) }); } return shapes.get(key); };
/** What the display's short names stand for: the start of a tooltip. */
const HELP = [
  [/^REV TIME$/, 'Reverb time'], [/^HIGH$/, 'Decay of the high frequencies: the higher, the brighter'], [/^HPF$/, 'High-pass filter; THRU: none'], [/^LPF$/, 'Low-pass filter; THRU: none'],
  [/^TYPE$/, 'Pattern of the reflections'], [/^ROOM SIZE$/, 'Spacing of the reflections'], [/^LIVENESS$/, 'How slowly the reflections fade'], [/F\.B( GAIN)?|F\.B\. GAIN/, 'Amount fed back'],
  [/^MOD\. FRQ$|SPEED$/, 'Speed of the movement'], [/^DM DEPTH$/, 'Depth of the delay modulation (pitch)'], [/^AM DEPTH$/, 'Depth of the level modulation'], [/DEPTH$/, 'Depth of the movement'], [/^MOD\. DLY$/, 'Delay that is modulated'],
  [/PITCH$/, 'Shift in semitones'], [/FINE$/, 'Fine shift in cents'], [/^BASE KEY$/, 'The MIDI note that plays the original pitch; other notes shift it. OFF: notes do nothing'],
  [/^TRG\. LEVEL$/, 'Input level that triggers'], [/^TRG\. DLY$/, 'From the trigger to the start. Minus: the sound is delayed, so that it starts before the trigger'], [/^TRG\. MSK$/, 'No new trigger for this long'], [/^MIDI TRG\.$/, 'ON: MIDI notes trigger too'], [/^INPUT TRG\.$/, 'ON: the input level plays the recording'],
  [/^ATTACK$/, 'Time to open'], [/^DECAY$/, 'Time to fall to DECAY LVL'], [/^DECAY LVL$/, 'Level after the decay'], [/^HOLD$/, 'Time at that level'], [/^HOLD LEVEL$/, 'Level while it holds'], [/^RELEASE$/, 'Time to close, or for the gain to come back'], [/^PANNING$/, 'Time of the movement'], [/^DIRECTION$/, 'Way the sound moves'], [/^L\/R BALANCE$/, 'Where the sound ends between the sides'],
  [/^VIB DLY$/, 'From the trigger to the start of the vibrato'], [/^VIB RISE$/, 'Time until its full depth'], [/^VIB FRQ$/, 'Speed of the vibrato'], [/^REC MODE$/, 'AUTO: recording starts at the trigger. MANUAL: with the key'], [/^(START|END)$/, 'Place in the recording'],
  [/ (FRQ|Q|GAIN)$/, 'The band\'s frequency, gain and width (Q: higher is narrower)'], [/^BALANCE$/, 'Direct sound (0) against effect (100)'], [/^OUT LVL$/, 'Output level'], [/DLY$|^DELAY$/, 'Delay time'],
];
const helpOf = (name) => { const x = HELP.find(([re]) => re.test(name)); return x ? `${name}: ${/^(MIDI|AUTO|ON|The MIDI)/.test(x[1]) ? x[1] : `${x[1].charAt(0).toLowerCase()}${x[1].slice(1)}`}` : name; };
/** [card, label] of a parameter of type t: names that start alike share a card. */
export function place(t, name) {
  let m;
  if ((m = /^([12]) (.+)$/.exec(name))) return [`Voice ${m[1]}`, m[2]];
  if ((m = /^([LR])(?:ch)? (PITCH|FINE|DLY|F\.B)$/.exec(name))) return [m[1] === 'L' ? 'Left' : 'Right', m[2]];
  if (t === 25 || t === 26) return /^(REC|TRG\. DLY)/.test(name) ? ['Recording', name] : /^(PITCH|FINE|BASE)/.test(name) ? ['Pitch', name] : ['Playback', name];
  if (t === 30) return name === 'DELAY' ? ['Effect', name] : ['Equaliser', name];
  if (/TRG\./.test(name)) return ['Trigger', name];
  if (/^(HPF|LPF)$/.test(name)) return ['Filters', name];
  if (t === 20 && /^(HOLD|RELEASE)$/.test(name)) return ['Gate', name];
  return ['Effect', name];
}
const NOT_TAKEN = { 79: 'The unit does not take this over MIDI: set it on the unit and store it there', 86: 'The unit takes this only in steps of 256 over MIDI', 16: 'The unit takes this only in steps of 25.6 ms over MIDI' };
const effectParams = [
  {
    key: 'type', label: 'Program type', group: 'Memory', offset: O.type, get: typeOf, set: (d, v) => { d[O.type] = (d[O.type] & 0x80) | v; }, options: TYPES.map((T, i) => [i + 1, T[0]]), control: 'list', relayout: true,
    help: 'The kind of effect (the types of the 30 ROM memories). A new one starts with neutral settings',
    after: (d, v) => { const own = PRESET_NAMES.includes(tidy(titleOf(d))), s = start(v), by = d[O.type] & 0x80; d.set(s.subarray(own ? 0 : O.data), own ? 0 : O.data); d[O.type] = v | by; },
  },
  { key: 'bypass', label: 'BYPASS', group: 'Memory', offset: O.type, get: (d) => d[O.type] >> 7, set: (d, v) => { d[O.type] = (d[O.type] & 0x7f) | (v ? 0x80 : 0); }, options: [[0, 'Off'], [1, 'On']], control: 'switch', help: 'Kept with the memory. On: only the direct sound' },
  { key: 'model', label: 'Unit', group: 'Memory', offset: O.type, get: () => unit.model, set: (_d, v) => { unit.model = v; }, options: UNITS.map((n, i) => [i, n]), control: 'list', relayout: true, generator: false, readOnly: false, help: 'The unit you have. The editor finds it out when it reads a memory. The SPX90 has shorter delays and slower modulation', after: (d) => { d.set(fit(d)); } },
];
for (const [i, T] of TYPES.entries()) {
  const t = i + 1;
  for (const [off, k] of [...T[1]]) {
    if (!shown(k)) continue;
    const name = PARAMS[k][0], [group, label] = place(t, name);
    effectParams.push({
      key: `t${t}_${off}`, label, group, offset: O.data + off, size: 2, t, k, ...shapeOf(k, II), help: off === 20 ? `${helpOf(name)}. ${NOT_TAKEN[k]}` : helpOf(name),
      dynamic: (d) => (typeOf(d) !== t || lacks(t, off, unit.model) ? { hidden: true } : shapeOf(k, unit.model)),
    });
  }
}
for (const [off, k] of LEVELS) effectParams.push({ key: `l${off}`, label: PARAMS[k][0], group: 'Level', offset: O.data + off, size: 2, k, ...shapeOf(k, II), help: helpOf(PARAMS[k][0]) });
const T30 = Object.fromEntries(TYPES[29][1].map(([off, k]) => [PARAMS[k][0], `t30_${off}`]));
const plainHz = (text) => { const n = number(text); return n ? n.n * (FACTOR[n.unit] ?? 1) : null; };
const cut = (type, name, thru) => ({ type, freq: T30[name], label: name, hz: (_v, _k, text) => plainHz(text) || thru });
const groupInfo = {
  Equaliser: { eq: { range: 15, bands: [cut('lowcut', 'HPF', 1), ...['MID', 'HI'].map((b) => ({ type: 'peak', freq: T30[`${b} FRQ`], gain: T30[`${b} GAIN`], q: T30[`${b} Q`], label: b })), cut('highcut', 'LPF', 1e6)] } },
  Recording: { note: 'RECORD, OVER DUB and PLAY are keys of the unit. The recording itself is not part of a memory.' },
};

// ------------------------------------------------------------------ reading, playing and storing a memory
const request = async (api, msg, ok, what) => {
  const reply = await api.g.client.request(Uint8Array.from(msg), { match: (_x, raw) => { const y = M.parse(raw); return !!y && ok(y); }, timeout: 3000 });
  const y = M.parse(reply.raw ?? reply);
  if (!y.ok) throw new Error(`${what}: the checksum does not match`);
  return y;
};
const askMemory = async (api, m) => { const d = (await request(api, M.request(chOf(api.ctx), 'M', m), (y) => y.kind === 'memory' && y.m === m, `Memory ${m}`)).data; unit.kept.set(m, d[O.kept]); return d; };
/** Once for each connection: which unit it is, and what its program change tables play. */
export async function meet(api) {
  same(api.ctx);
  if (!unit.known) { const d = await askMemory(api, FREEZE_A); unit.model = word(d, END_AT) > SPX90_RANGES[31][1] ? II : OLD; unit.known = true; }
  if (!unit.tables) unit.tables = await askTables(api);
}
async function askTables(api) {
  const d = new Uint8Array(SYS_SIZE);
  for (const b of range(0, 3)) d.set((await request(api, M.request(chOf(api.ctx), 'T', b + 1), (y) => y.kind === 'bank' && y.b === b + 1, `Bank ${BANK_NAMES[b]}`)).table, BANK * b);
  return d;
}
const tablesNow = (ctx) => unit.tables ?? (ctx?.data?.system?.length === SYS_SIZE ? ctx.data.system : initSystem());
/** The messages that make the unit play memory m. It does not tell its bank: a program change that all four tables give
 *  needs none; else a bank that holds m is selected first. None when no table holds m. */
export function playMessages(m, ctx) {
  const t = tablesNow(ctx), ch = chOf(ctx), at = (b, p) => t[BANK * b + 1 + p];
  const p = range(0, 127).find((x) => [0, 1, 2, 3].every((b) => at(b, x) === m));
  if (p !== undefined) return [[0xc0 | ch, p]];
  for (const b of [...new Set([unit.bank ?? 0, 0, 1, 2, 3])]) {
    const q = range(0, 127).find((x) => at(b, x) === m);
    if (q !== undefined) { unit.bank = b; return [M.selectBank(ch, b + 1), [0xc0 | ch, q]]; }
  }
  return [];
}
const memorySend = (m, d, ctx) => [M.memoryDump(chOf(ctx), m, outData(m, d)), ...playMessages(m, ctx)];
const userName = (m, ctx) => ctx?.names?.effect?.get?.(`1:${m - ROM - 1}`);
/** What the unit will not take of this memory, in words. */
function losses(m, d) {
  const over = beyond(d, unit.model), low = unit.kept.get(m), n = low === undefined ? null : ninthAfter(fit(d), low), k = ninth(typeOf(d));
  const out = over.length ? [`The ${UNITS[unit.model]} does not have the values of ${over.join(', ')}: they go to its limit.`] : [];
  if (n ? n.got !== n.want : k !== null) out.push(n ? `${n.name} will be ${n.text(n.got)}: the unit does not take it over MIDI.` : `${PARAMS[k][0]} stays as it is in the memory: the unit does not take it over MIDI.`);
  return out.join(' ');
}
const storeQuestion = (m, d, ctx) => { const now = userName(m, ctx), more = losses(m, d); return `Write "${nameOf(d)}" into memory ${m} of the unit${now ? `, which holds "${String(now).trim()}"` : ', replacing what it holds'}?${more ? ` ${more}` : ''}`; };
const memOf = (bank, i) => (bank ? ROM + 1 : 1) + i;
async function readAndPlay(api, bank, i) {
  const m = memOf(bank, i);
  needsUnit(api, 'SPX90', bank ? 'its memories' : 'its ROM memories');
  await meet(api);
  const d = await askMemory(api, m), out = playMessages(m, api.ctx);
  if (bank) unit.target = m;
  if (out.length) api.send(out); else api.toast?.(`No program change plays memory ${m}: put it into a table on the System page.`, 'warn', 8000);
  return d;
}

// ------------------------------------------------------------------ before and after a write
const memoriesIn = (msgs) => new Map(msgs.map((m) => M.parse(m)).filter((x) => x?.kind === 'memory' && x.ok && x.m > ROM && x.m <= MEMORIES).map((x) => [x.m, x.data]));
/** Read what a write replaces (for Put back) and the byte the unit will keep. */
async function beforeWrite(api, msgs) {
  await meet(api);
  const undo = [], want = memoriesIn(msgs), tell = [];
  for (const [m, d] of want) { undo.push(M.memoryDump(chOf(api.ctx), m, await askMemory(api, m))); const n = ninthAfter(fit(d), unit.kept.get(m)); if (n && n.got !== n.want) tell.push(`memory ${m} keeps ${n.name} ${n.text(n.got)}`); }
  if (undo.length) { unit.undo.push(undo); if (unit.undo.length > 20) unit.undo.shift(); }
  if (tell.length) api.toast?.(`${tell.length > 3 ? `${tell.length} memories keep a part of their last parameter` : tell.join('; ').replace(/^m/, 'M')}: the unit does not take it over MIDI. Set it on the unit and store it there.`, 'warn', 10000);
  return true;
}
/** Read back what was stored. */
async function afterSend(api, msgs) {
  const lost = [], unread = [], hex = (d) => Array.from(d).join();
  for (const [m, d] of memoriesIn(msgs)) {
    try {
      const x = await askMemory(api, m), k = ninth(typeOf(d));
      if (hex(x) === hex(d)) continue;
      const y = Uint8Array.from(x); y[O.kept] = d[O.kept];
      if (hex(y) !== hex(d)) lost.push(`memory ${m}`); else if (k !== null) lost.push(`memory ${m} (only ${PARAMS[k][0]}: the unit does not take it)`);
    } catch { unread.push(`memory ${m}`); break; }
  }
  return { lost, unread };
}
const putBack = {
  label: 'Put back', title: 'Undo the last store: write what it replaced', available: () => unit.undo.length > 0,
  run: async (api) => {
    const last = unit.undo.at(-1);
    if (!last || !(await api.confirm('Put back', 'Write what the last store replaced back into the unit?', 'Put back'))) return false;
    for (const m of last) { await api.g.client.send(Uint8Array.from(m)); await new Promise((r) => { setTimeout(r, 20); }); }
    unit.undo.pop();
    const r = await afterSend(api, last);
    if (r.lost.length || r.unread.length) api.toast(`Not put back: ${[...r.lost, ...r.unread].join(', ')}.`, 'warn', 10000); else api.toast('The last store is undone. Load the memory again to hear it.', 'good');
    api.g.emit?.('refresh');
    return true;
  },
};

const effect = {
  key: 'effect', page: 'Memory', icon: '◆', label: 'Memory', size: SIZE, cols: 4, notLive: true, namesFrom: ['effect', 'system'],
  init: () => start(1),
  params: effectParams,
  groupInfo,
  nameField: { length: M.TITLE, get: titleOf, set: setTitle, chars: TITLE_CHARS, label: 'Title', help: 'Letters, digits, ä ö ü, symbols and katakana. Stored with the memory' },
  note: () => `Edited here: the unit takes no single parameter changes. Send writes this into memory ${unit.target} and plays it.`,
  target: {
    label: 'Memory', title: 'The user memory Send writes (31-90)',
    options: (ctx) => range(ROM + 1, MEMORIES).map((m) => { const n = userName(m, ctx); return [m, n ? `${m} ${String(n).trim()}` : String(m)]; }),
    value: () => unit.target,
    set: (v) => { unit.target = Number(v); },
  },
  name: nameOf,
  category: () => 'none',
  patchKinds: ['effect'],
  sendAll: { label: 'Send', title: 'Write this into the memory selected above (31-90) and play it', question: (d, ctx) => storeQuestion(unit.target, d, ctx), build: (d, ctx) => memorySend(unit.target, d, ctx) },
  actions: [putBack],
  slots: {
    label: 'Memories', banks: [[0, 'ROM 1-30'], [1, 'User 31-90']],
    count: (bank) => (bank ? MEMORIES - ROM : ROM),
    slotLabel: (bank, i) => String(memOf(bank, i)),
    names: (bank) => (bank ? null : PRESET_NAMES),
    note: (bank) => (bank ? 'Edit reads a memory and plays it. Store writes the one edited here.' : 'Edit reads the memory from the unit, which has to be connected, and plays it. There is one ROM memory for each type.'),
    writable: (bank) => bank === 1,
    name: nameOf,
    fetch: readAndPlay,
    fetchName: async (api, bank, i) => (bank ? nameOf(await askMemory(api, memOf(bank, i))) : PRESET_NAMES[i]),
    recall: (bank, i, ctx) => playMessages(memOf(bank, i), ctx),
    play: async (api, bank, i) => { await readAndPlay(api, bank, i); },
    store: (bank, i, ctx, d) => { const m = memOf(bank, i); unit.target = m; return memorySend(m, d, ctx); },
    storeQuestion: (bank, i, ctx, d) => storeQuestion(memOf(bank, i), d, ctx),
  },
  toSyx: (d, ctx) => M.memoryDump(chOf(ctx), unit.target, d),
  fromSyx: (msgs) => { for (const raw of msgs) { const x = M.parse(raw); if (x?.kind === 'memory' && x.ok) return x.data; } return null; },
  toCommon,
  fromCommon,
};

// ------------------------------------------------------------------ program change tables
/** As the factory initialisation sets them: program n plays memory n (91-128: 1-38). */
export function initSystem() { return Uint8Array.from({ length: SYS_SIZE }, (_, i) => (i % BANK ? ((i % BANK) - 1) % MEMORIES + 1 : 0)); }
const ROM_NAMES = new Map(PRESET_NAMES.map((n, i) => [`0:${i}`, n]));
const memNames = (ctx) => { const m = new Map(ROM_NAMES); ctx?.names?.effect?.forEach?.((n, k) => { if (!String(k).startsWith('0:')) m.set(k, n); }); return m; };
const slotOf = (v) => (v ? (v <= ROM ? [0, v - 1] : [1, v - ROM - 1]) : null);
const memList = { object: 'effect', values: range(0, MEMORIES), label: (v) => (v ? String(v) : '--'), slot: slotOf };
const CHANNELS = [[0, '1 or OMNI'], ...range(1, 15).map((v) => [v, String(v + 1)]), [16, 'OFF']];
const sysParams = [
  { key: 'bank', label: 'BANK', group: 'MIDI', section: 'set', offset: 0, get: () => unit.bank ?? 255, set: (_d, v) => { unit.bank = v === 255 ? null : v; }, options: [[255, 'Not known'], ...BANK_NAMES.map((n, b) => [b, n])], control: 'list', select: true, help: 'Selects the bank on the unit. The unit does not tell which one is selected. When the unit is switched on again, the bank gets the MIDI channel of the bank used before' },
  ...BANK_NAMES.map((n, b) => ({ key: `ch${b}`, label: `Channel, bank ${n}`, group: 'MIDI', section: 'set', offset: BANK * b, bank: b, options: CHANNELS, control: 'list', help: 'It works when you next choose this bank on the unit. OMNI cannot be set over MIDI: a table that is sent makes it channel 1' })),
  ...range(0, 3).flatMap((b) => range(0, 127).map((p) => ({
    key: `b${b}p${p}`, label: `PGM ${p + 1}`, section: BANK_NAMES[b], group: `Bank ${BANK_NAMES[b]}, PGM ${p - (p % 16) + 1}-${p - (p % 16) + 16}`, offset: BANK * b + 1 + p, bank: b,
    control: 'list', options: programChoices(null, { ...memList, names: ROM_NAMES }), dynamic: (_d, ctx) => ({ options: programChoices(ctx, { ...memList, names: memNames(ctx) }) }),
    help: `Program change ${p + 1} plays this memory while bank ${BANK_NAMES[b]} is selected (-- nothing)`,
  }))),
];
const tableDump = (b, d, ctx) => M.bankDump(chOf(ctx), b + 1, d.subarray(BANK * b, BANK * (b + 1)));
const allTables = (d, ctx) => range(0, 3).map((b) => tableDump(b, d, ctx));
const intoSystem = (d, x) => { if (x?.kind !== 'bank' || !x.ok || x.b < 1 || x.b > 4) return false; d.set(x.table, BANK * (x.b - 1)); return true; };
const system = {
  key: 'system', mainlib: false, page: 'System', icon: '⚙', label: 'System', size: SYS_SIZE, cols: 4, autoLoad: true, namesFrom: ['effect'],
  init: initSystem,
  params: sysParams,
  sections: [{ key: 'set', label: 'Settings' }, ...BANK_NAMES.map((n) => ({ key: n, label: `Program changes ${n}` }))],
  warning: () => (unit.sysRead ? null : 'These tables have not been read from the unit: changes stay here until Get from device or Send.'),
  note: 'A change is stored on the unit at once. It writes the whole table of a bank, and a bank on OMNI then has channel 1.',
  fetch: async (api) => { same(api.ctx); await meet(api); const d = await askTables(api); unit.tables = Uint8Array.from(d); unit.sysRead = true; return d; },
  receive: (raw, data) => { const d = Uint8Array.from(data); if (!intoSystem(d, M.parse(raw))) return null; unit.tables = Uint8Array.from(d); return d; },
  sendParam: (p, v, d, ctx) => {
    if (p.select) return v === 255 ? [] : [M.selectBank(chOf(ctx), v + 1)];
    if (!unit.sysRead) return [];
    unit.tables = Uint8Array.from(d);
    return [tableDump(p.bank, d, ctx)];
  },
  sendAll: {
    label: 'Send', title: 'Send the four program change tables with their channels',
    question: () => `${unit.sysRead ? 'Replace the four program change tables of the unit?' : 'The unit\'s tables have not been read. Replace them by the ones shown here? Cancel and use Get from device to keep them.'} A bank on OMNI will have channel 1.`,
    build: (d, ctx) => { unit.sysRead = true; unit.tables = Uint8Array.from(d); return allTables(d, ctx); },
  },
  actions: [{ label: 'Factory tables', title: 'The tables the factory initialisation writes (program n plays memory n); Send stores them', run: (api) => { api.setData(initSystem()); } }],
  toSyx: (d, ctx) => allTables(d, ctx).flat(),
  fromSyx: (msgs) => { const d = initSystem(); let any = false; for (const raw of msgs) any = intoSystem(d, M.parse(raw)) || any; return any ? d : null; },
};

// ------------------------------------------------------------------ translation
const clamp01 = (v) => Math.max(0, Math.min(1, v));
/** The first parameter of the type whose name matches: {off, k, v, text}. */
function find(d, re) { const x = partsOf(typeOf(d)).find(([, k]) => re.test(PARAMS[k][0])); if (!x) return null; const v = valueAt(d, ...x); return { off: x[0], k: x[1], v, text: valueText(x[1], v) }; }
/** Its value in seconds or Hz (as its text shows), else the plain number. */
const amount = (x) => { const n = x && number(x.text); return n ? n.n * (FACTOR[n.unit] ?? 1) : NaN; };
const KINDS = {
  reverb: [[1, 2, 3, 4, 5, 6, 16, 17, 20], /^REV TIME$/, /^DELAY$/],
  delay: [[7, 8], /^Lch DLY$/, /^Lch F\.B$/],
  modulation: [[9, 10, 11, 12, 13, 14, 15, 27, 29], /^(MOD\. FRQ|PAN SPEED|VIB FRQ)$/, /^(MOD\. DEPTH|DM DEPTH|DEPTH|VIB DEPTH)$/],
};
/** PARAMETRIC EQ. as bands [{name, kind, hz, gain, q}]. */
export const eqBandsOf = (d) => (typeOf(d) !== 30 ? [] : ['MID', 'HI'].map((name) => ({ name, kind: 'peak', hz: amount(find(d, new RegExp(`^${name} FRQ$`))), gain: find(d, new RegExp(`^${name} GAIN$`)).v, q: find(d, new RegExp(`^${name} Q$`)).v / 10 })));
function toCommon(d) {
  const t = typeOf(d), type = typeName(t), effects = {}, level = d[O.type] & 0x80 ? 0 : clamp01(word(d, O.data) / 100);
  if (KINDS.reverb[0].includes(t)) {
    const sec = amount(find(d, KINDS.reverb[1])), pre = amount(find(d, KINDS.reverb[2])) * 1000;
    effects.reverb = { type, level, ...(Number.isFinite(sec) ? { seconds: sec, time: clamp01(sec / 25) } : {}), preDelayMs: pre, preDelay: clamp01(pre / 500) };
  }
  if (KINDS.delay[0].includes(t)) { const ms = amount(find(d, KINDS.delay[1])) * 1000, fb = amount(find(d, KINDS.delay[2])); effects.delay = { type, level, ms, time: clamp01(ms / 3000), feedback: clamp01(Math.abs(fb) / 100) }; }
  if (KINDS.modulation[0].includes(t)) {
    const hz = amount(find(d, KINDS.modulation[1])), dep = amount(find(d, KINDS.modulation[2]));
    effects.modulation = { type, level, hz, rate: clamp01(hz / 20), depth: clamp01(dep / 100) };
    if (/CHO/.test(type)) effects.chorus = { ...effects.modulation };
  }
  if (t === 18 || t === 19) effects.dynamics = { type, level };
  if (t === 30) effects.eq = { type: 'Equaliser', bands: eqBandsOf(d) };
  const data = Array.from(d.slice(0, SIZE));
  return { model: 1, kind: 'effect', name: nameOf(d), effects, extra: { family: FAMILY, model: UNITS[beyond(d, OLD).length ? II : unit.model], type, data, match: hashBytes(data) } };
}
function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === SIZE) { r.mapped.push('Memory (exact)'); return { data: fit(Uint8Array.from(x.data, (y) => y & 0xff), II), report: tidyReport(r) }; }
  const fx = c?.effects || {}, has = (k) => fx[k] && (fx[k].level ?? 1) > 0;
  const mod = has('modulation') ? 'modulation' : has('chorus') ? 'chorus' : null, words = (e) => String(e?.type ?? '').toLowerCase();
  const named = (kind, e) => KINDS[kind][0].find((t) => typeName(t).toLowerCase().split(/[^a-z]+/).some((y) => y.length > 3 && !['stereo', 'echo', 'delay', 'reverb'].includes(y) && words(e).includes(y)));
  const bands = (Array.isArray(fx.eq?.bands) ? fx.eq.bands : []).filter((b) => Number.isFinite(b?.hz) && b.hz > 0);
  // one effect at a time: the reverb, else the delay, else the modulation, else the equaliser
  const used = has('reverb') ? 'reverb' : has('delay') ? 'delay' : mod ?? (bands.some((b) => b.gain) ? 'eq' : null);
  const t = { reverb: () => named('reverb', fx.reverb) ?? 1, delay: () => 8, eq: () => 30 }[used]?.() ?? (used ? named('modulation', fx[used]) ?? 11 : 0);
  const d = t ? start(t) : base?.length === SIZE ? Uint8Array.from(base) : start(1);
  if (c?.name) setTitle(d, String(c.name));
  if (!t) r.dropped.push('No reverb, delay, modulation or equaliser in the source: the memory keeps its effect');
  else r.mapped.push(`${used === 'eq' ? 'Equaliser' : `${used[0].toUpperCase()}${used.slice(1)}`} as ${typeName(t)}`);
  const set = (re, v, unitText, name) => { const p = find(d, re), q = p && par(p.k, unit.model); if (!p || !Number.isFinite(v)) return; const n = parseText((y) => valueText(p.k, y), q.min, q.max, `${v}${unitText}`); if (n === null) return; setWord(d, O.data + p.off, n); if (!r.approximated.includes(name)) r.approximated.push(name); };
  const e = fx[used];
  if (used === 'reverb') {
    set(KINDS.reverb[1], e.seconds ?? (Number.isFinite(e.time) ? e.time * 25 : NaN), 's', 'Reverb time');
    set(KINDS.reverb[2], e.preDelayMs ?? (Number.isFinite(e.preDelay) ? e.preDelay * 500 : NaN), 'ms', 'Reverb pre-delay');
  } else if (used === 'delay') {
    const ms = e.ms ?? (Number.isFinite(e.time) && e.time <= 1 ? e.time * 3000 : NaN);
    if (ms > (unit.model === OLD ? 250 : 1000)) { d.set(start(7).subarray(O.data), O.data); } // DELAY L,R goes twice as far
    for (const s of ['L', 'R']) { set(new RegExp(`^${s}ch DLY$`), ms, 'ms', 'Delay time'); set(new RegExp(`^${s}ch F\\.B$`), Math.round(clamp01(e.feedback ?? NaN) * 99), '', 'Delay feedback'); }
  } else if (used && used === mod) {
    set(KINDS.modulation[1], e.hz ?? (Number.isFinite(e.rate) ? e.rate * 20 : NaN), 'Hz', 'Modulation speed');
    set(KINDS.modulation[2], Math.round(clamp01(e.depth ?? NaN) * 100), '', 'Modulation depth');
  } else if (used === 'eq') {
    const two = [...bands].filter((b) => b.gain).sort((a, b) => Math.abs(b.gain) - Math.abs(a.gain)).slice(0, 2).sort((a, b) => a.hz - b.hz);
    for (const [i, b] of two.entries()) { const n = i || (two.length < 2 && b.hz > 2000) ? 'HI' : 'MID'; set(new RegExp(`^${n} FRQ$`), b.hz, 'Hz', 'Equaliser bands'); setWord(d, O.data + find(d, new RegExp(`^${n} GAIN$`)).off, Math.max(-15, Math.min(15, Math.round(b.gain))) & 0xffff); if (Number.isFinite(b.q)) set(new RegExp(`^${n} Q$`), b.q, '', 'Equaliser bands'); }
    if (bands.filter((b) => b.gain).length > 2) r.dropped.push('More than two EQ bands');
  }
  if (e && used !== 'eq') setWord(d, O.data, Math.round(Math.min(1, e.level ?? 1) * 100));
  for (const k of Object.keys(fx)) if (k !== used && !(k === 'chorus' && mod === 'modulation' && used === mod)) r.dropped.push(`Effect ${k} (the unit has one effect at a time)`);
  return { data: fit(d), report: tidyReport(r) };
}

// ------------------------------------------------------------------ demo mode: the unit as its OS acts
export function simulate(model = II) {
  const st = { model, memories: range(1, MEMORIES).map((m) => demoPreset((m - 1) % ROM)), tables: initSystem(), channels: [0, 0, 0, 0], channel: 0, bank: 0, playing: 1, buffer: demoPreset(0) };
  setWord(st.memories[FREEZE_A - 1], END_AT, model === OLD ? 500 : 2000);
  const mine = (ch) => st.channel === 0 || ch === st.channel - 1;
  return {
    state: st,
    handle(b) {
      if (st.channel === 17) return [];
      if ((b[0] & 0xf0) === 0xc0) {
        if (!mine(b[0] & 15)) return [];
        const m = st.tables[BANK * st.bank + 1 + (b[1] & 0x7f)];
        if (m && m <= MEMORIES) { st.playing = m; st.buffer = Uint8Array.from(st.memories[m - 1]); }
        return [];
      }
      const x = M.parse(b);
      if (!x || !mine(x.ch)) return [];
      const ch = st.channel ? st.channel - 1 : 0;
      if (x.kind === 'request') {
        if (x.what === 'M') return x.n >= 1 && x.n <= MEMORIES ? [M.memoryDump(ch, x.n, st.memories[x.n - 1])] : [];
        if (x.n < 1 || x.n > 4) return [];
        if (x.what === 'U') { st.bank = x.n - 1; return []; }
        const t = st.tables.slice(BANK * (x.n - 1), BANK * x.n); t[0] = Math.max(0, st.channels[x.n - 1] - 1);
        return [M.bankDump(ch, x.n, t)];
      }
      if (!x.ok) return [];
      if (x.kind === 'memory') { if (x.m > ROM && x.m <= MEMORIES && typeOf(x.data) >= 1 && typeOf(x.data) <= ROM) { const old = st.memories[x.m - 1][O.kept]; st.memories[x.m - 1] = Uint8Array.from(x.data); st.memories[x.m - 1][O.kept] = old; } } else if (x.b >= 1 && x.b <= 4 && x.table[0] <= 16 && x.table.subarray(1).every((m) => m <= MEMORIES)) { intoSystem(st.tables, x); st.channels[x.b - 1] = x.table[0] + 1; }
      return [];
    },
  };
}

// ------------------------------------------------------------------ messages by name, files, pacing
function describe(raw) {
  const x = raw?.length ? M.parse(raw) : null;
  if (!x) return null;
  const bad = x.ok === false ? ', bad checksum' : '', L = (n) => BANK_NAMES[n - 1] ?? n;
  if (x.kind === 'memory') return `SPX90 memory ${x.m}: ${nameOf(x.data)} (${typeName(typeOf(x.data))})${bad}`;
  if (x.kind === 'bank') return `SPX90 program changes ${L(x.b)}${bad}`;
  return `SPX90 ${x.what === 'U' ? `select bank ${L(x.n)}` : `request ${x.what === 'M' ? `memory ${x.n}` : `program changes ${L(x.n)}`}`}`;
}
function libraryItems(msgs) {
  const items = [], sys = initSystem();
  for (const raw of msgs) {
    const x = M.parse(raw), key = String(items.length);
    if (!x?.ok) continue;
    if (x.kind === 'memory') items.push({ key, label: `Memory ${x.m}`, name: nameOf(x.data), object: 'effect', data: x.data, msgs: [raw] });
    else if (intoSystem(sys, x)) items.push({ key, label: `Program changes ${BANK_NAMES[x.b - 1]}`, name: '', object: 'system', data: Uint8Array.from(sys), msgs: [raw] });
  }
  return items;
}
/** A file goes out on this unit's channel, inside its ranges and with the nearest ninth parameter. */
function rewriteOnSend(raw, ctx) {
  const x = M.parse(raw), ch = chOf(ctx);
  if (!x || x.ok === false) return null;
  const out = x.kind === 'request' ? M.request(ch, x.what, x.n) : x.kind === 'bank' ? M.bankDump(ch, x.b, x.table) : M.memoryDump(ch, x.m, unit.known ? outData(x.m, x.data) : x.data);
  return out.join() === Array.from(raw).join() ? null : [Uint8Array.from(out)];
}
const skipOnSend = (raw) => { const x = M.parse(raw); return x?.kind === 'memory' && x.m <= ROM ? 'ROM memories, which cannot be written' : x?.ok === false ? 'message(s) with a wrong checksum' : null; };
/** The time the unit works on a message (measured with its own programs): a recall holds its main loop, and its input holds 256 bytes. */
function gapAfter(bytes) {
  if ((bytes[0] & 0xf0) === 0xc0) return 300;
  const x = M.parse(bytes);
  return !x ? 0 : x.kind === 'request' ? 5 : x.kind === 'bank' ? 15 : 10;
}
const requestStep = (kind, n, label, group, entry, is, seconds) => ({ label, group, entry, bytes: (ctx) => M.request(chOf(ctx), kind, n), expect: 1, timeout: 3000, seconds, accept: (raw) => { const x = M.parse(raw); return !!x && is(x); } });

export default {
  coverage: 'Edits the memories of the SPX90 and the SPX90II (all 30 program types). Reads and writes the user memories 31-90 and the program change tables A-D. No single parameter changes: Send writes a memory and plays it. Checked with the units\' own OS (SPX90 1.1 and 1.2, SPX90II 1.1) in an emulator, not on hardware.',
  deviceId: false, // its messages carry the MIDI channel only
  identity: false, // and it answers no identity request (no such code in the OS)
  unitSetup: [
    { name: 'MIDI CONTROL', value: 'the channel here, or OMNI', where: 'UTILITY key, the page MIDI CONTROL', need: 'everything this editor reads and sends.', required: true, more: 'Each bank A-D has its own channel; the one of the bank shown counts. OMNI on a fresh unit. With OFF the unit takes nothing.' },
    { name: 'UTILITY pages', value: 'closed', where: 'UTILITY key, until the parameters are back', need: 'playing a memory from here (Send, Edit).', required: true, more: 'The unit still reads and stores memories while such a page is shown, but takes no program change.' },
  ],
  // no def.sysex: SysEx goes on the unit's MIDI channel (or any with OMNI), there is no device ID
  minGap: 5,
  gapAfter,
  requests: [
    { label: 'Memory (the one chosen on the Memory page)', bytes: (ctx) => M.request(chOf(ctx), 'M', unit.target), timeout: 3000 },
    ...BANK_NAMES.map((n, b) => ({ label: `Program changes ${n}`, bytes: (ctx) => M.request(chOf(ctx), 'T', b + 1), timeout: 3000 })),
  ],
  fullDump: [
    ...range(ROM + 1, MEMORIES).map((m) => requestStep('M', m, `Memory ${m}`, 'the 60 user memories', 'User memories 31-90', (x) => x.kind === 'memory' && x.m === m, 0.08)),
    ...range(1, 4).map((n) => requestStep('T', n, `Program changes ${BANK_NAMES[n - 1]}`, 'the program change tables', 'Program changes A-D', (x) => x.kind === 'bank' && x.b === n, 0.1)),
  ],
  isOwn: (raw) => !!M.parse(raw),
  recognise: (raw) => { const x = M.parse(raw); return !!x && x.kind !== 'request' && x.ok; },
  describe,
  libraryItems,
  rewriteOnSend,
  skipOnSend,
  beforeWrite,
  afterSend,
  simulate,
  objects: [effect, system],
  midiNotes: [
    'SysEx is taken when (byte 2 XOR the channel - 1) is 00h (bulk) or 20h (request); any channel with OMNI.',
    'Requests F0 43 2n 7E "LM  8332" k m F7: M (memory 1-90), T (program changes, bank 1-4); U b selects the bank.',
    'Dumps F0 43 0n 7E, the count (7 bits each), "LM  8332" k m, the data, a checksum: -(sum of the counted bytes) & 7Fh, F7. A memory goes as high / low nybbles, then its type and BYPASS.',
    'There is no parameter change message. A memory dump goes into a user memory (31-90) and is not played, even if that memory is playing: a program change plays it.',
    'The unit does not store the last byte of a memory dump. MIDI TRG. of ADR-NOISE GATE, REVERB & GATE and TRIGGERED PAN stays as it was in the memory; TRG. MSK of FREEZE A and DELAY of PARAMETRIC EQ. keep their low byte.',
    'Program change n plays the memory that entry n of the current bank\'s table gives, but not while a UTILITY page is shown. Controllers do nothing. Notes trigger the types with MIDI TRG. and set the pitch from BASE KEY.',
  ],
};

export const _test = { unit, effect, system, effectParams, sysParams, toCommon, fromCommon, describe, libraryItems, gapAfter, playMessages, beforeWrite, afterSend, rewriteOnSend, skipOnSend };
