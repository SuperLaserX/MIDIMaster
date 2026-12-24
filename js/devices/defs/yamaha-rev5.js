// Yamaha REV5 (digital reverberator, OS V1.0 '8706'): the editor from its EPROM (see docs/devices/yamaha-rev5.md). Every
// parameter, range and value text is what the unit's own display routines give (yamaha-rev5-fw.js, written by
// tools/yamaha/rev5/rev5_fw.mjs); the messages and layouts are in yamaha-rev5-common.js; all of it is checked against
// the OS in an emulator (tools/yamaha/rev5/check_editor.mjs).
//   effect    a memory: its title, one of 39 program types with that type's parameters, the initial delay, the three
//             first reflections, the three-band equaliser, balance, output level and phase, and the BYPASS, MUTE and
//             EQ ON keys. The unit takes no parameter changes: Send writes the memory into a user memory (31-90) and
//             plays it with a program change
//   system    the program change tables of the banks A-D
// The unit takes and answers nothing while a UTILITY page is shown.

import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy as tidyReport } from './translate-helpers.js';
import { programChoices } from '../generic/program-list.js';
import { FIRMWARE, TYPES, EQ, INITIAL, REF, LEVEL, PARAMS, TEXTS, FACTORY, CHARS, TIMES } from './yamaha-rev5-fw.js';
import { needsUnit } from './unit-presets.js';
import { neutral } from './yamaha-fx-start.js';
import * as M from './yamaha-rev5-common.js';

export { FIRMWARE, TYPES, PARAMS, FACTORY, EQ, INITIAL, REF, LEVEL };
const { O, SIZE, SYS_SIZE, MEMORIES, USER, FACTOR, number, parseText, shape, isUser, memoryOfType, typeOfMemory } = M;
const FAMILY = 'yamaha-rev5';
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const BANK_NAMES = ['A', 'B', 'C', 'D'];

/** What the editor knows of the unit: the bank it selected there (null: not known, the unit doesn't tell), the user
 *  memory Send writes and whether the tables shown came from the unit. */
const unit = { bank: null, target: USER[1], sysRead: false };

// ------------------------------------------------------------------ texts
/** Firmware parameter k: {k, name, min, max, signed, table}. */
export const par = (k) => { const [name, min, max, table] = PARAMS[k]; return { k, name, min, max, signed: min < 0, table }; };
export const valueText = (k, v) => M.unfold(TEXTS[PARAMS[k][3]], v);
const CODES = [...CHARS, ...range(0x20, 0x7d).filter((c) => !CHARS.includes(c))]; // TITLE EDIT's, then the other ASCII ones
const CODE_OF = new Map(CODES.map((c) => [M.lcdChar(c), c]));
const TITLE_CHARS = [...CODE_OF.keys()].join('');
export const titleOf = (d) => Array.from(d.subarray(0, M.TITLE), M.lcdChar).join('').replace(/\s+$/, '');
export function setTitle(d, text) {
  const t = [...String(text ?? '')].filter((c) => CODE_OF.has(c));
  for (let i = 0; i < M.TITLE; i++) d[i] = i < t.length ? CODE_OF.get(t[i]) : 0x20;
  return d;
}

// ------------------------------------------------------------------ memories
/** Neutral settings of program type t (1-39) under its ROM memory's title. The ROM memories' own settings are read from the unit. */
export function start(t, seed = 0) {
  const d = setTitle(new Uint8Array(SIZE), typeName(t));
  d[O.type] = t;
  for (const [i, [off, k]] of wordsOf(t).entries()) { const p = par(k); M.setWord(d, O.data + off, neutral(p.name, p.min, p.max, (v) => valueText(k, v), seed && seed + i)); }
  return d;
}
/** What the demo unit's ROM memories hold, by program type: made up, or what a check puts here (the EPROM's). */
export const demoRom = { of: null };
export const demoPreset = (t) => (demoRom.of ? Uint8Array.from(demoRom.of[t - 1]) : start(t, t));
export const typeOf = (d) => d[O.type];
export const typeName = (t) => TYPES[t - 1]?.[0] ?? `type ${t}`;
export const nameOf = (d) => titleOf(d).trim() || typeName(typeOf(d));
const PRESET_NAMES = TYPES.map(([name]) => name); // each type's name is its ROM memory's title

const shapes = new Map();
const shapeOf = (k) => { if (!shapes.has(k)) { const p = par(k); shapes.set(k, { signed: p.signed, ...shape((v) => valueText(k, v), p.min, p.max) }); } return shapes.get(k); };

/** What the display's short names stand for: the start of a tooltip. */
const HELP = [
  [/^(REV TIME|REV[12] TIME)$/, 'Reverb time'], [/HIGH$/, 'Decay of the high frequencies: the higher, the brighter'], [/^([12] )?LOW$/, 'Decay of the low frequencies'], [/(DIFFUSION|(ER|REV) DIF)$/, 'Density of the reflections, from separate to smooth'],
  [/^INI DLY$/, 'Delay before the effect starts'], [/^LPF FRQ\.$/, 'Low-pass filter; THRU: none'], [/^ER\/REV BAL$/, 'Early reflections against reverb'], [/^REV1\/2 BAL$/, 'First reverb against second reverb'], [/^PITCH BAL$/, 'Balance of the pitch change'], [/^REV MIX$/, 'Share of the reverb'],
  [/^(REV|ER|REV1|REV2) DLY$/, 'Delay before it starts'], [/^DENSITY$/, 'Density of the reflections'], [/^TRG LEVEL$/, 'Input level that opens the gate'], [/^TRG DLY$/, 'From the trigger to the opening'], [/^HOLD$/, 'Time the gate stays open'], [/^RELEASE$/, 'Time the gate takes to close'], [/^GATE LVL$/, 'Level with the gate closed'],
  [/^MIDI TRG\.$/, 'ON: MIDI notes trigger too'], [/^BASE KEY$/, 'The MIDI note that plays the original pitch; other notes shift it. OFF: notes do nothing'], [/FINE$/, 'Fine adjustment'], [/PITCH$/, 'Shift in semitones'],
  [/^ROOM SIZE$/, 'Spacing of the reflections'], [/^LIVENESS$/, 'How slowly the reflections fade'], [/^ER NUMBER$/, 'How many reflections'], [/^MODE$/, 'Pattern of the reflections'], [/F\.B( |$)|F\.B\. GAIN$|^FB GAIN$/, 'Amount fed back; minus turns the phase'],
  [/^(MOD\. FRQ|PAN SPEED)$/, 'Speed of the movement'], [/^DM DEPTH$/, 'Depth of the delay modulation (pitch)'], [/^AM DEPTH$/, 'Depth of the level modulation'], [/DEPTH$/, 'Depth of the movement'], [/^MOD\. DLY$/, 'Delay that is modulated'], [/^DIRECTION$/, 'Direction of the movement'],
  [/LVL$/, 'Level'], [/(DLY|DELAY)$/, 'Delay time'],
];
function helpOf(name, k) {
  if (PARAMS[k][1] >= 0 && /F\.B\. GAIN$/.test(name)) return `${name}: amount fed back`;
  if (k === 28) return 'GATE LVL'; // the types without gate parameters have it too
  const x = HELP.find(([re]) => re.test(name));
  return x ? `${name}: ${x[1].charAt(0).toLowerCase()}${x[1].slice(1)}`.replace(/: mIDI/, ': MIDI') : name;
}

/** [card, label] of a parameter of type t (g 0 PARAMETER, 1 INT. PARAM.): names that belong together share a card. */
export function place(t, g, name) {
  let m;
  const er = TYPES[t - 1][1].some(([, k]) => PARAMS[k][0] === 'MODE'), pitch = TYPES[t - 1][1].some(([, k]) => PARAMS[k][0] === 'PITCH');
  if (t === 39 && (m = /^([12]) (.+)$/.exec(name))) return [`Reverb ${m[1]}`, m[2]];
  if ((m = /^REV([12]) (.+)$/.exec(name))) return [`Reverb ${m[1]}`, m[2]];
  if ((m = /^([12]) (.+)$/.exec(name))) return [`Voice ${m[1]}`, m[2]];
  if ((m = /^([LR]) (.+)$/.exec(name))) return [m[1] === 'L' ? 'Left' : 'Right', m[2]];
  if ((m = /^([LRC])ch (.+)$/.exec(name))) return [{ L: 'Left', R: 'Right', C: 'Centre' }[m[1]], m[2]];
  if (/^(TRG|HOLD|RELEASE|MIDI TRG|GATE)/.test(name)) return ['Gate', name];
  if (t === 31 && /^(DELAY|FB )/.test(name)) return ['Echo', name];
  if (/^FB /.test(name)) return ['Feedback', name];
  if (/BAL$|^REV MIX$/.test(name)) return ['Mix', name];
  if (/^(MODE|LIVENESS|ROOM SIZE|ER )/.test(name) || (er && name === 'DIFFUSION')) return ['Early reflections', name];
  if (/^(REV |HIGH$|LOW$|DIFFUSION$)/.test(name) && !(t === 7 || t === 8)) return ['Reverb', name];
  if (/^(MOD\.|[DA]M )/.test(name) || (name === 'F.B. GAIN' && t === 9)) return ['Modulation', name];
  if (/^(PAN SPEED|DIRECTION|DEPTH)$/.test(name)) return ['Pan', name];
  if (name === 'BASE KEY' || (pitch && /^(PITCH|FINE|DELAY|F\.B\. GAIN)$/.test(name))) return ['Pitch', name];
  return [g ? 'More' : 'Main', name];
}

const key = (id, label, offset, bit, help) => ({ key: id, label, group: 'Memory', section: 'main', offset, get: (d) => (d[offset] >> bit) & 1, set: (d, v) => { d[offset] = (d[offset] & ~(1 << bit)) | ((v & 1) << bit); }, options: [[0, 'Off'], [1, 'On']], control: 'switch', help });
const effectParams = [
  {
    key: 'type', label: 'Program type', group: 'Memory', section: 'main', offset: O.type, options: TYPES.map((T, i) => [i + 1, T[0]]), control: 'list',
    help: 'The kind of effect (that of the 39 ROM memories). A new one starts with neutral settings',
    after: (d, v) => {
      const own = PRESET_NAMES.includes(M.tidy(titleOf(d))); // still a ROM memory's title: the new type's then
      d.set(start(v).subarray(own ? 0 : O.data), own ? 0 : O.data);
    },
  },
  key('bypass', 'BYPASS', O.keys, 0, 'The BYPASS key: On plays the direct sound only. Kept with the memory'),
  key('mute', 'MUTE', O.keys, 1, 'The MUTE key. Kept with the memory'),
];
for (const [i, T] of TYPES.entries()) {
  const t = i + 1;
  [T[1], T[2]].forEach((list, g) => list.forEach(([off, k]) => {
    const name = PARAMS[k][0], [group, label] = place(t, g, name);
    effectParams.push({ key: `t${t}_${off}`, label, group, section: g ? 'internal' : 'main', offset: O.data + off, size: 2, t, k, ...shapeOf(k), help: helpOf(name, k), dynamic: (d) => (typeOf(d) === t ? {} : { hidden: true }) });
  }));
}
const SIDES = { C: 'Centre', L: 'Left', R: 'Right' };
for (const [off, k] of INITIAL) effectParams.push({ key: `d${off}`, label: PARAMS[k][0], group: 'Initial delay', section: 'early', offset: O.data + off, size: 2, k, ...shapeOf(k), help: helpOf(PARAMS[k][0], k) });
for (const [off, k] of REF) {
  const [, side, what] = /^([CLR])ch (.+)$/.exec(PARAMS[k][0]);
  effectParams.push({ key: `d${off}`, label: what, group: `First reflection ${SIDES[side].toLowerCase()}`, section: 'early', offset: O.data + off, size: 2, k, ...shapeOf(k), help: `${PARAMS[k][0]}: ${what === 'DLY' ? 'time' : 'level'} of this first reflection` });
}
const BANDS = { LOW: 'Low band', MID: 'Mid band', HI: 'High band' };
effectParams.push({ ...key('eqon', 'EQ ON', O.eqOn, 0, 'The EQ ON key: the equaliser works. Kept with the memory'), group: 'Equaliser', section: 'eq' });
const eqAt = Object.fromEntries(EQ.map(([off, k]) => [PARAMS[k][0], O.data + off]));
const TYPE_OF = { LOW: eqAt['LOW EQ.'], HI: eqAt['HI EQ.'] }; // 0 PEAK, 1 SHLV
for (const [off, k] of EQ) {
  const name = PARAMS[k][0], [, band, what] = /^(LOW|MID|HI) (.+)$/.exec(name);
  effectParams.push({
    key: `e${off}`, label: what === 'EQ.' ? 'TYPE' : what, group: BANDS[band], section: 'eq', offset: O.data + off, size: 2, k, ...shapeOf(k),
    help: { 'EQ.': 'PEAK: a bell; SHLV: everything beyond the frequency', Q: `${name}: width of the band; higher is narrower` }[what] ?? name,
    ...(what === 'Q' && band !== 'MID' ? { dynamic: (d) => (M.word(d, TYPE_OF[band]) ? { hidden: true } : {}) } : {}),
  });
}
// for the curve: 1 while a band works as this shape
const curveOn = (id, on) => effectParams.push({ key: id, label: id, group: 'Equaliser', section: 'eq', offset: O.eqOn, get: (d) => ((d[O.eqOn] & 1) && on(d) ? 1 : 0), set: () => {}, options: [[0, 'Off'], [1, 'On']], readOnly: true, generator: false, dynamic: () => ({ hidden: true }) });
for (const b of ['LOW', 'HI']) { curveOn(`${b}shelf`, (d) => M.word(d, TYPE_OF[b]) === 1); curveOn(`${b}peak`, (d) => M.word(d, TYPE_OF[b]) === 0); }
curveOn('MIDpeak', () => true);
for (const [off, k] of LEVEL) effectParams.push({ key: `l${off}`, label: PARAMS[k][0], group: 'Level', section: 'early', offset: O.data + off, size: 2, k, ...shapeOf(k), help: { BALANCE: 'BALANCE: direct sound (0) against effect (100)', 'OUT LVL': 'OUT LVL: output level' }[PARAMS[k][0]] ?? 'OUT PHASE: the phase switch of the LEVEL page' });

const eqKey = (name) => `e${EQ.find(([, k]) => PARAMS[k][0] === name)[0]}`;
const band = (b, type) => ({ type, on: `${b}${type === 'peak' ? 'peak' : 'shelf'}`, freq: eqKey(`${b} FRQ.`), gain: eqKey(`${b} GAIN`), ...(type === 'peak' ? { q: eqKey(`${b} Q`) } : {}), label: b });
const groupInfo = { Equaliser: { eq: { range: 15, bands: [band('LOW', 'lowshelf'), band('LOW', 'peak'), band('MID', 'peak'), band('HI', 'highshelf'), band('HI', 'peak')] } } };

// ------------------------------------------------------------------ playing a memory
const sysOf = (ctx) => (ctx?.data?.system?.length === SYS_SIZE ? ctx.data.system : initSystem());
/** The messages that make the unit play memory m. The unit doesn't tell which bank is selected: a program change that
 *  plays m in every bank goes alone, else the select of a bank whose table holds m goes first; none when no table does. */
export function playMessages(m, ctx) {
  const sys = sysOf(ctx), ch = chOf(ctx), at = (b, p) => sys[M.PROGRAMS * b + p];
  const programs = range(0, M.PROGRAMS - 1), all = [0, 1, 2, 3];
  const p = programs.find((x) => (unit.bank === null ? all : [unit.bank]).every((b) => at(b, x) === m));
  if (p !== undefined) return [[0xc0 | ch, p]];
  for (const b of all) {
    const q = programs.find((x) => at(b, x) === m);
    if (q === undefined) continue;
    unit.bank = b;
    return [M.selectBank(ch, b + 1), [0xc0 | ch, q]];
  }
  return [];
}
const memorySend = (m, d, ctx) => [M.memoryDump(chOf(ctx), m, d), ...playMessages(m, ctx)];

// the lists: ROM 1-30, the user memories, ROM 91-99
const LISTS = [[1, 30], USER, [91, MEMORIES]];
const memOf = (bank, i) => LISTS[bank][0] + i;
const slotOf = (m) => { const b = LISTS.findIndex(([lo, hi]) => m >= lo && m <= hi); return b < 0 ? null : [b, m - LISTS[b][0]]; };
const userName = (m, ctx) => ctx?.names?.effect?.get?.(`1:${m - USER[0]}`);
const storeQuestion = (m, d, ctx) => { const now = userName(m, ctx); return `Write "${nameOf(d)}" into memory ${m} of the REV5${now ? `, which holds "${String(now).trim()}"` : ', replacing what it holds'}? No UTILITY page may be shown.`; };
const request = async (api, msg, ok, what) => {
  const reply = await api.g.client.request(Uint8Array.from(msg), { match: (_x, raw) => { const y = M.parse(raw); return !!y && ok(y); }, timeout: 3000 });
  const y = M.parse(reply.raw ?? reply);
  if (!y.ok) throw new Error(`${what}: the checksum does not match`);
  return y;
};
const readMemory = async (api, m) => (await request(api, M.request(chOf(api.ctx), 'M', m), (y) => y.kind === 'memory' && y.m === m, `Memory ${m}`)).data;

const effect = {
  key: 'effect', page: 'Memory', icon: '◆', label: 'Memory', size: SIZE, cols: 4, notLive: true, namesFrom: ['effect', 'system'],
  init: () => start(1),
  params: effectParams,
  sections: [{ key: 'main', label: 'Effect' }, { key: 'internal', label: 'Internal parameters' }, { key: 'early', label: 'First reflections and level' }, { key: 'eq', label: 'Equaliser' }],
  groupInfo,
  nameField: { length: M.TITLE, get: titleOf, set: setTitle, chars: TITLE_CHARS, label: 'Title', help: 'Letters, digits, ä ö ü, symbols and katakana. Stored with the memory' },
  note: () => `Edited here: the REV5 takes no single parameter changes. Send writes this into memory ${unit.target} and plays it.`,
  target: {
    label: 'Memory', title: `The user memory Send writes (${USER[0]}-${USER[1]})`,
    options: (ctx) => range(...USER).map((m) => { const n = userName(m, ctx); return [m, n ? `${m} ${String(n).trim()}` : String(m)]; }),
    value: () => unit.target,
    set: (v) => { unit.target = Number(v); },
  },
  name: nameOf,
  category: () => 'none',
  patchKinds: ['effect'],
  sendAll: { label: 'Send', title: `Write this into the memory chosen above (${USER[0]}-${USER[1]}) and play it`, question: (d, ctx) => storeQuestion(unit.target, d, ctx), build: (d, ctx) => memorySend(unit.target, d, ctx) },
  slots: {
    label: 'Memories', banks: [[0, 'ROM 1-30'], [1, `User ${USER[0]}-${USER[1]}`], [2, `ROM 91-${MEMORIES}`]],
    count: (bank) => LISTS[bank][1] - LISTS[bank][0] + 1,
    slotLabel: (bank, i) => String(memOf(bank, i)),
    names: (bank) => (bank === 1 ? null : range(...LISTS[bank]).map((m) => PRESET_NAMES[typeOfMemory(m) - 1])),
    note: (bank) => (bank === 1 ? 'Edit reads a memory and plays it; Store writes the one edited here.' : 'Edit reads the memory from the unit, which has to be connected, and plays it. There is one ROM memory for each type.'),
    writable: (bank) => bank === 1,
    name: nameOf,
    fetch: async (api, bank, i) => {
      const m = memOf(bank, i);
      if (bank !== 1) needsUnit(api, 'REV5', 'its ROM memories');
      const d = await readMemory(api, m);
      if (bank === 1) unit.target = m;
      const out = playMessages(m, api.ctx);
      if (out.length) api.send(out);
      return d;
    },
    fetchName: async (api, bank, i) => (bank === 1 ? nameOf(await readMemory(api, memOf(bank, i))) : PRESET_NAMES[typeOfMemory(memOf(bank, i)) - 1]),
    recall: (bank, i, ctx) => playMessages(memOf(bank, i), ctx),
    store: (bank, i, ctx, d) => { const m = memOf(bank, i); unit.target = m; return memorySend(m, d, ctx); },
    storeQuestion: (bank, i, ctx, d) => storeQuestion(memOf(bank, i), d, ctx),
  },
  toSyx: (d, ctx) => M.memoryDump(chOf(ctx), unit.target, d),
  fromSyx: (msgs) => { for (const raw of msgs) { const x = M.parse(raw); if (x?.kind === 'memory' && x.ok) return x.data; } return null; },
  toCommon,
  fromCommon,
};

// ------------------------------------------------------------------ program change tables
export function initSystem() {
  const d = new Uint8Array(SYS_SIZE);
  FACTORY.tables.forEach((h, b) => d.set(M.unhex(h), M.PROGRAMS * b));
  return d;
}
const ROM_NAMES = new Map(PRESET_NAMES.map((n, i) => [slotOf(memoryOfType(i + 1)).join(':'), n]));
const memNames = (ctx) => { const m = new Map(ROM_NAMES); ctx?.names?.effect?.forEach?.((n, k) => { if (String(k).startsWith('1:')) m.set(k, n); }); return m; };
const memList = () => { const L = { object: 'effect', values: range(0, MEMORIES), label: (v) => (v ? String(v) : '--'), slot: slotOf }; return { control: 'list', options: programChoices(null, { ...L, names: ROM_NAMES }), dynamic: (_d, ctx) => ({ options: programChoices(ctx, { ...L, names: memNames(ctx) }) }) }; };
const sysParams = range(0, 3).flatMap((b) => range(0, M.PROGRAMS - 1).map((p) => ({
  key: `b${b}p${p}`, label: `PGM ${p + 1}`, section: BANK_NAMES[b], group: `Bank ${BANK_NAMES[b]}, PGM ${p - (p % 16) + 1}-${p - (p % 16) + 16}`, offset: M.PROGRAMS * b + p, bank: b, ...memList(),
  help: `Program change ${p + 1} plays this memory while bank ${BANK_NAMES[b]} is selected (-- nothing)`,
})));
const tableDump = (b, d, ctx) => M.bankDump(chOf(ctx), b + 1, d.subarray(M.PROGRAMS * b, M.PROGRAMS * (b + 1)));
const allDumps = (d, ctx) => range(0, 3).map((b) => tableDump(b, d, ctx));
const intoSystem = (d, x) => { if (x?.kind !== 'bank' || !x.ok || x.b < 1 || x.b > 4) return false; d.set(x.table, M.PROGRAMS * (x.b - 1)); return true; };
const system = {
  key: 'system', mainlib: false, page: 'Program changes', icon: '⚙', label: 'Program change tables', size: SYS_SIZE, cols: 4, autoLoad: true, namesFrom: ['effect'],
  init: initSystem,
  params: sysParams,
  sections: BANK_NAMES.map((n) => ({ key: n, label: `Bank ${n}` })),
  warning: () => (unit.sysRead ? null : 'These tables have not been read from the unit: changes stay here until Get from device or Send.'),
  note: 'Which memory each program change plays, for the banks A-D. A change is stored on the unit at once.',
  fetch: async (api) => {
    const d = Uint8Array.from(api.data);
    for (let b = 0; b < 4; b++) intoSystem(d, await request(api, M.request(chOf(api.ctx), 'T', b + 1), (y) => y.kind === 'bank' && y.b === b + 1, `Bank ${BANK_NAMES[b]}`));
    unit.sysRead = true;
    return d;
  },
  receive: (raw, data) => { const d = Uint8Array.from(data); return intoSystem(d, M.parse(raw)) ? d : null; },
  sendParam: (p, _v, d, ctx) => (unit.sysRead ? [tableDump(p.bank, d, ctx)] : []),
  sendAll: {
    label: 'Send', title: 'Send the four program change tables',
    question: () => (unit.sysRead ? 'Replace the four program change tables of the REV5?' : 'The unit\'s tables have not been read. Replace them by the ones shown here? Cancel and use Get from device to keep them.'),
    build: (d, ctx) => { unit.sysRead = true; return allDumps(d, ctx); },
  },
  actions: [
    ...BANK_NAMES.map((n, b) => ({ label: `Select bank ${n}`, title: `The unit's program changes then follow bank ${n}`, run: (api) => { unit.bank = b; api.send([M.selectBank(chOf(api.ctx), b + 1)]); } })),
    { label: 'Factory tables', title: 'The tables the factory initialisation writes (program n plays memory n); Send stores them', run: (api) => { api.setData(initSystem()); } },
  ],
  toSyx: (d, ctx) => allDumps(d, ctx).flat(),
  fromSyx: (msgs) => { const d = initSystem(); let any = false; for (const raw of msgs) any = intoSystem(d, M.parse(raw)) || any; return any ? d : null; },
};

// ------------------------------------------------------------------ translation
const clamp01 = (v) => Math.max(0, Math.min(1, v));
/** The words a memory of type t shows: [offset, parameter]. */
const wordsOf = (t) => [...TYPES[t - 1][1], ...TYPES[t - 1][2], ...INITIAL, ...REF, ...EQ, ...LEVEL];
const wordAt = (d, off, k) => M.word(d, O.data + off, PARAMS[k][1] < 0);
const textAt = (d, name) => { const [off, k] = EQ.find(([, x]) => PARAMS[x][0] === name); return valueText(k, wordAt(d, off, k)); };
/** The first parameter of the memory's type whose name matches: {off, k, v, text}. */
function find(d, re) {
  const x = TYPES[typeOf(d) - 1] && wordsOf(typeOf(d)).find(([, k]) => re.test(PARAMS[k][0]));
  if (!x) return null;
  const v = wordAt(d, ...x);
  return { off: x[0], k: x[1], v, text: valueText(x[1], v) };
}
/** Its value in seconds or Hz (as its text shows), else the plain number. */
const inUnits = (text) => { const n = number(text); return n ? n.n * (FACTOR[n.unit] ?? 1) : NaN; };
const amount = (x) => (x ? inUnits(x.text) : NaN);
const REVERB = [1, 2, 3, 4, 5, 6, 10, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39];
const DELAY = [7, 8, 31], MODULATION = [9, 10, 11, 12, 13, 14, 15, 29, 32, 33, 35, 36], PITCH = [26, 27, 28, 34, 37];
const RE = { seconds: /^REV1? TIME$/, delay: /^(Lch DLY|DELAY)$/, feedback: /^(Lch F\.B|FB GAIN)$/, rate: /^(MOD\. FRQ|PAN SPEED)$/, depth: /^(MOD\. DEPTH|DM DEPTH|DEPTH)$/ };
/** The equaliser as bands [{name, kind, hz, gain, q}] (none with EQ ON off). */
export function eqBandsOf(d) {
  if (!(d[O.eqOn] & 1)) return [];
  return ['LOW', 'MID', 'HI'].map((b) => {
    const shelf = b !== 'MID' && M.word(d, TYPE_OF[b]) === 1;
    return { name: b, kind: shelf ? (b === 'LOW' ? 'lowshelf' : 'highshelf') : 'peak', hz: Math.round(inUnits(textAt(d, `${b} FRQ.`))), gain: M.word(d, eqAt[`${b} GAIN`], true), ...(shelf ? {} : { q: M.word(d, eqAt[`${b} Q`]) / 10 }) };
  });
}
function toCommon(d) {
  const t = typeOf(d), type = typeName(t), effects = {}, level = clamp01(M.word(d, O.data + LEVEL[0][0]) / 100);
  if (REVERB.includes(t)) {
    const sec = amount(find(d, RE.seconds)), pre = amount(find(d, /^INI DLY$/)) * 1000;
    effects.reverb = { type, level, ...(Number.isFinite(sec) ? { seconds: sec, time: clamp01(sec / 25) } : {}), preDelayMs: pre, preDelay: clamp01(pre / 500) };
  }
  if (DELAY.includes(t)) {
    const ms = Math.round(amount(find(d, RE.delay)) * 1e4) / 10, fb = amount(find(d, RE.feedback));
    effects.delay = { type, level, ms, time: clamp01(ms / 3000), feedback: clamp01(Math.abs(fb) / 100) };
  }
  if (MODULATION.includes(t)) {
    const hz = amount(find(d, RE.rate)), dep = amount(find(d, RE.depth));
    effects.modulation = { type, level, hz, rate: clamp01(hz / 20), depth: clamp01(dep / 100) };
    if (/CHO/.test(type)) effects.chorus = { ...effects.modulation };
  }
  if (PITCH.includes(t)) effects.pitch = { type, level };
  const bands = eqBandsOf(d);
  if (bands.some((b) => b.gain)) effects.eq = { type: 'Equaliser', bands };
  const data = Array.from(d.slice(0, SIZE));
  return { model: 1, kind: 'effect', name: nameOf(d), effects, extra: { family: FAMILY, model: 'REV5', type, data, match: hashBytes(data) } };
}
/** Values inside the ranges the unit's pages have for the memory's type; an unknown type becomes the first. */
export function fit(d) {
  const o = Uint8Array.from(d.subarray(0, SIZE));
  if (!TYPES[typeOf(o) - 1]) o.set(start(1).subarray(O.data), O.data);
  for (const [off, k] of wordsOf(typeOf(o))) {
    const p = par(k), v = wordAt(o, off, k), c = Math.max(p.min, Math.min(p.max, v));
    if (c !== v) M.setWord(o, O.data + off, c);
  }
  for (let i = 0; i < M.TITLE; i++) if (!CODES.includes(o[i])) o[i] = 0x20;
  return o;
}
function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === SIZE) {
    r.mapped.push('Memory (exact)');
    return { data: fit(Uint8Array.from(x.data, (y) => y & 0xff)), report: tidyReport(r) };
  }
  const fx = c?.effects || {}, has = (k) => fx[k] && (fx[k].level ?? 1) > 0;
  const mod = has('modulation') ? 'modulation' : has('chorus') ? 'chorus' : null;
  const named = (types, e) => types.find((t) => { const w = typeName(t).toLowerCase().split(/[^a-z]+/).filter((y) => y.length > 3 && y !== 'stereo'); return t < 31 && w.some((y) => String(e?.type ?? '').toLowerCase().includes(y)); });
  let t = 0, used = [];
  if (has('delay') && has('reverb')) { t = 31; used = ['delay', 'reverb']; }
  else if (mod && has('reverb')) { t = 32; used = [mod, 'reverb']; }
  else if (has('reverb')) { t = named(REVERB.filter((y) => find(start(y), RE.seconds)), fx.reverb) ?? 1; used = ['reverb']; }
  else if (has('delay')) { t = 8; used = ['delay']; if ((fx.delay.ms ?? 0) > 1400) t = 7; }
  else if (mod) { t = named(MODULATION, fx[mod]) ?? 11; used = [mod]; }
  const d = t ? start(t) : base?.length === SIZE ? Uint8Array.from(base) : start(1);
  if (c?.name) setTitle(d, String(c.name));
  if (!t) r.dropped.push('No reverb, delay or modulation in the source: the memory keeps its effect');
  const set = (re, v, name, u = '') => { const p = find(d, re), n = p && Number.isFinite(v) ? parseText((y) => valueText(p.k, y), PARAMS[p.k][1], PARAMS[p.k][2], `${v}${u}`) : null; if (n === null) return; M.setWord(d, O.data + p.off, n); r.approximated.push(name); };
  for (const k of used) {
    const e = fx[k];
    r.mapped.push(`${k[0].toUpperCase()}${k.slice(1)} as ${typeName(t)}`);
    if (k === 'reverb') {
      set(RE.seconds, e.seconds ?? (Number.isFinite(e.time) ? e.time * 25 : NaN), 'Reverb time', 's');
      set(/^INI DLY$/, e.preDelayMs ?? (Number.isFinite(e.preDelay) ? e.preDelay * 500 : NaN), 'Reverb pre-delay', 'ms');
    } else if (k === 'delay') {
      const ms = e.ms ?? (Number.isFinite(e.time) && e.time <= 1 ? e.time * 3000 : NaN), fb = Math.round(clamp01(e.feedback ?? NaN) * 99);
      for (const re of t === 31 ? [/^DELAY$/] : [/^Lch DLY$/, /^Rch DLY$/]) set(re, ms, 'Delay time', 'ms');
      for (const re of t === 31 ? [/^FB GAIN$/] : [/^Lch F\.B$/, /^Rch F\.B$/]) set(re, fb, 'Delay feedback');
    } else {
      set(RE.rate, e.hz ?? (Number.isFinite(e.rate) ? e.rate * 20 : NaN), 'Modulation speed', 'Hz');
      set(RE.depth, Math.round(clamp01(e.depth ?? NaN) * 100), 'Modulation depth');
    }
  }
  if (used.length) M.setWord(d, O.data + LEVEL[0][0], Math.round(Math.min(1, Math.max(...used.map((k) => fx[k].level ?? 1))) * 100));
  const bands = (Array.isArray(fx.eq?.bands) ? fx.eq.bands : []).filter((b) => Number.isFinite(b?.hz) && b.hz > 0 && ['peak', 'lowshelf', 'highshelf'].includes(b.kind ?? 'peak')).sort((a, b) => a.hz - b.hz);
  if (bands.length) {
    d[O.eqOn] |= 1;
    const free = [...bands], take = (b) => { const kind = b === 'LOW' ? 'lowshelf' : b === 'HI' ? 'highshelf' : 'peak'; let i = free.findIndex((y) => (y.kind ?? 'peak') === kind); if (b !== 'MID' && i < 0 && free.length > 1) i = b === 'LOW' ? 0 : free.length - 1; return i < 0 ? null : free.splice(i, 1)[0]; };
    const got = { LOW: take('LOW'), HI: take('HI') };
    got.MID = take('MID');
    for (const [b, e] of Object.entries(got)) {
      if (!e) { M.setWord(d, eqAt[`${b} GAIN`], 0); continue; }
      const p = par(EQ.find(([, k]) => PARAMS[k][0] === `${b} FRQ.`)[1]);
      if (b !== 'MID') M.setWord(d, TYPE_OF[b], (e.kind ?? 'peak') === 'peak' ? 0 : 1);
      M.setWord(d, eqAt[`${b} FRQ.`], parseText((v) => valueText(p.k, v), p.min, p.max, `${e.hz}Hz`));
      M.setWord(d, eqAt[`${b} GAIN`], Math.max(-15, Math.min(15, Math.round(e.gain || 0))));
      if (Number.isFinite(e.q)) M.setWord(d, eqAt[`${b} Q`], Math.max(1, Math.min(50, Math.round(e.q * 10))));
    }
    r.approximated.push('Equaliser');
    if (free.length) r.dropped.push(`${free.length} more EQ band${free.length > 1 ? 's' : ''}`);
  } else d[O.eqOn] &= 0xfe;
  for (const k of Object.keys(fx)) if (!used.includes(k) && k !== 'eq' && !(k === 'chorus' && mod === 'modulation')) r.dropped.push(`Effect ${k}`);
  return { data: fit(d), report: tidyReport(r) };
}

// ------------------------------------------------------------------ demo mode: the unit as its OS acts
export function simulate() {
  const rom = (m) => demoPreset(typeOfMemory(m));
  const st = { memories: range(1, MEMORIES).map((m) => (isUser(m) ? demoPreset(FACTORY.user[m - USER[0]]) : rom(m))), system: initSystem(), bank: 0, channel: 0, playing: 1, buffer: demoPreset(1) };
  const mine = (ch) => st.channel === 0 || ch === st.channel - 1;
  return {
    state: st,
    handle(b) {
      if (st.channel === 17) return [];
      if ((b[0] & 0xf0) === 0xc0) {
        const m = mine(b[0] & 15) ? st.system[M.PROGRAMS * st.bank + (b[1] & 0x7f)] : 0;
        if (m && m <= MEMORIES) { st.playing = m; st.buffer = Uint8Array.from(st.memories[m - 1]); }
        return [];
      }
      const x = M.parse(b);
      if (!x || !mine(x.ch)) return [];
      const ch = st.channel ? st.channel - 1 : 0;
      if (x.kind === 'request') {
        if (x.what === 'M') return x.n >= 1 && x.n <= MEMORIES ? [M.memoryDump(ch, x.n, st.memories[x.n - 1])] : [];
        if (x.n < 1 || x.n > 4) return [];
        if (x.what === 'T') return [M.bankDump(ch, x.n, st.system.subarray(M.PROGRAMS * (x.n - 1), M.PROGRAMS * x.n))];
        st.bank = x.n - 1;
        return [];
      }
      if (!x.ok) return [];
      if (x.kind === 'memory') { if (isUser(x.m) && x.data[O.type] >= 1 && x.data[O.type] < 50) st.memories[x.m - 1] = Uint8Array.from(x.data); }
      else if (x.table.every((v) => v <= MEMORIES)) intoSystem(st.system, x);
      return [];
    },
  };
}

// ------------------------------------------------------------------ messages by name, files, pacing
function describe(raw) {
  const x = raw?.length ? M.parse(raw) : null;
  if (!x) return null;
  const bad = x.ok === false ? ', bad checksum' : '', L = (n) => BANK_NAMES[n - 1] ?? n;
  if (x.kind === 'request') return `REV5 ${x.what === 'U' ? `select bank ${L(x.n)}` : `request ${x.what === 'M' ? `memory ${x.n}` : `program changes ${L(x.n)}`}`}`;
  return x.kind === 'memory' ? `REV5 memory ${x.m}: ${nameOf(x.data)} (${typeName(typeOf(x.data))})${bad}` : `REV5 program changes ${L(x.b)}${bad}`;
}
function libraryItems(msgs) {
  const items = [], sys = initSystem();
  for (const raw of msgs) {
    const x = M.parse(raw), id = String(items.length);
    if (!x?.ok) continue;
    if (x.kind === 'memory') items.push({ key: id, label: `Memory ${x.m}`, name: nameOf(x.data), object: 'effect', data: x.data, msgs: [raw] });
    else if (intoSystem(sys, x)) items.push({ key: id, label: `Program changes ${BANK_NAMES[x.b - 1]}`, name: '', object: 'system', data: Uint8Array.from(sys), msgs: [raw] });
  }
  return items;
}
/** The pause after a message before the next one (def.gapAfter): its time on the wire and the time the unit is busy with
 *  it (TIMES, measured in the emulator). After a dump it holds its main loop for the 0.3 s "MIDI RECEIVE" shows: messages
 *  that come in then wait in its 2 KB buffer. */
const RECEIVE = 300;
function gapAfter(bytes) {
  const wire = bytes.length * 0.32;
  if ((bytes[0] & 0xf0) === 0xc0) return wire + TIMES.recall;
  const x = M.parse(bytes);
  if (!x) return 0;
  return wire + (x.kind === 'request' ? 20 : RECEIVE + TIMES[x.kind]);
}
const requestStep = (kind, n, label, group, entry, is, seconds) => ({ label, group, entry, bytes: (ctx) => M.request(chOf(ctx), kind, n), expect: 1, timeout: 3000, seconds, accept: (raw) => { const x = M.parse(raw); return !!x && is(x); } });

export default {
  coverage: `Edits the REV5's memories (all 39 program types with every parameter, name and value text its display shows, initial delay, first reflections, the three-band equaliser, balance, output level and phase, BYPASS, MUTE, EQ ON, the title), reads and writes the user memories 31-90, plays any memory, and edits the program change tables A-D. The unit takes no single parameter changes: Send writes a memory and plays it. Its MIDI channel and foot switch range are set on the unit only. Validated in an emulator of its OS (V${FIRMWARE.version}), not on hardware.`,
  deviceId: false, // its messages carry the MIDI channel only
  identity: false, // and it answers no identity request (no such code in the OS)
  unitSetup: [
    { name: 'UTILITY pages', value: 'closed', where: 'UTILITY key, until the program title is back', need: 'everything this editor reads and sends.', required: true },
    { name: 'MIDI CONTROL', value: 'the channel here, or OMNI', where: 'UTILITY key, the page MIDI CONTROL', need: 'everything this editor reads and sends.', required: true, more: 'OMNI on a fresh unit. The page keeps a channel for each bank A-D; the one it shows last counts.' },
  ],
  // no def.sysex: SysEx goes on the unit's MIDI channel (or any with OMNI), there is no device ID
  minGap: 20,
  gapAfter,
  requests: [
    { label: 'Memory (the one chosen on the Memory page)', bytes: (ctx) => M.request(chOf(ctx), 'M', unit.target), timeout: 3000 },
    ...BANK_NAMES.map((n, b) => ({ label: `Program changes ${n}`, bytes: (ctx) => M.request(chOf(ctx), 'T', b + 1), timeout: 3000 })),
  ],
  fullDump: [
    ...range(...USER).map((m) => requestStep('M', m, `Memory ${m}`, 'the 60 user memories', 'User memories 31-90', (x) => x.kind === 'memory' && x.m === m, 0.15)),
    ...range(1, 4).map((n) => requestStep('T', n, `Program changes ${BANK_NAMES[n - 1]}`, 'the program change tables', 'Program changes A-D', (x) => x.kind === 'bank' && x.b === n, 0.1)),
  ],
  isOwn: (raw) => !!M.parse(raw),
  recognise: (raw) => { const x = M.parse(raw); return !!x && x.kind !== 'request' && x.ok; },
  describe,
  libraryItems,
  simulate,
  objects: [effect, system],
  midiNotes: [
    'SysEx is taken when (byte 2 XOR the channel - 1) leaves 00h (bulk) or 20h (request); any channel with OMNI. Nothing is taken or answered while a UTILITY page is shown.',
    'Requests F0 43 2n 7E "LM  8345" k m F7: M (memory 1-99), T (program changes, bank 1-4); U b selects the bank.',
    'Dumps F0 43 0n 7E, the count (7 bits each), "LM  8345" k m, the data, F7 after a checksum: -(sum of the counted bytes) & 7Fh. A memory goes as 115 bytes in high / low nybbles, then two 00h; a table as 128 memory numbers (0 = nothing).',
    'There is no parameter change message. A memory dump goes into a user memory (31-90) and is not played, even if that memory is playing: a program change plays it.',
    'Program change n plays the memory that entry n of the selected bank\'s table gives. Notes trigger the types with MIDI TRG. and set the pitch from BASE KEY. Controllers do nothing.',
  ],
};

export const _test = { unit, effect, system, effectParams, sysParams, toCommon, fromCommon, describe, libraryItems, gapAfter, playMessages, eqBandsOf };
