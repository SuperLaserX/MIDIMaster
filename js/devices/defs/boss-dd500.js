// Boss DD-500 delay: the patches of 99 banks, the bank and system settings, from its OS 2.03 (docs/devices/boss-dd500.md).
// Twelve kinds of delay; each bank holds patch A, B and C. The bank being played answers and is heard as it is edited.

import { rq1, dt1, intToAddr } from '../../core/midi/roland.js';
import { byteName } from '../generic/namefield.js';
import { programChoices } from '../generic/program-list.js';
import { A, lay, range, settings, unit, nameOf, setName } from './boss-500-kit.js';
import { dd500Translator } from './boss-500-translate.js';
import * as D from './boss-dd500-data.js';

const MODEL = [0, 0, 0, 0x4d], BANKS = 99, BANK_STEP = A(0, 4), PART = A(0, 0, 0x10), COUNT = 3 * BANKS;
const S = settings({ MODEL, LISTS: D.LISTS, FMTS: D.FMTS });
const LETTERS = ['A', 'B', 'C'], state = { target: 0 };
const PATCH = lay([[A(0x30) + PART, 476]], () => state.target * PART), BANK = lay([[A(0x30), 6]]);
const SYSTEM = lay([[A(0x10), 44], [A(0x10, 0, 0x10), 34], [A(0x20), 3 * 384]]), PLAY = lay([[0, 3]]);
export const patchName = (n) => `${String(Math.floor(n / 3) + 1).padStart(2, '0')}${LETTERS[n % 3]}`;
export const memoryAt = (n) => (Math.floor(n / 3) + 1) * BANK_STEP + (n % 3) * PART;

// ------------------------------------------------------------------ patches as a list
const patchChoices = (ctx) => programChoices(ctx, { object: 'patch', values: range(COUNT), label: patchName, slot: (v) => [0, v] });
const patchList = { format: undefined, parse: undefined, options: patchChoices(null), dynamic: (_d, ctx) => ({ options: patchChoices(ctx) }) };

// ------------------------------------------------------------------ one patch
const rowAt = new Map(D.PATCH.map((r) => [r[0], r])), rateLike = (r) => r[3] === 113;
const T = { categories: ['All'], list: D.TARGETS.map(([label, at]) => { const row = rowAt.get(at); return { category: 'All', label, row, start: label === 'BPM' ? [200, 2500] : row && rateLike(row) ? [row[2], 100] : null }; }) };
const FIELDS = ['on', 'src', 'mode', 'target', 'min', 'max', 'lo', 'hi', 'rate', 'form', 'itrig', 'itime', 'icurve'];
// The delay time: how long each mode allows, and what the unit works out from tempo and note when the mode changes (5CF8Ch, 68A4Ah)
const TIME = 17, BPM = 21, STAGE = 368, DUAL = 352, INPUT = 454, NOTE_MS = [150000, 200000, 225000, 300000, 400000, 450000, 600000, 800000, 900000, 1200000, 1600000, 1800000, 2400000];
const nibbles = (d, at, n) => { let v = 0; for (let i = 0; i < n; i++) v = v * 16 + d[at + i]; return v; }, putNibbles = (d, at, n, v) => { for (let i = 0; i < n; i++) d[at + i] = (v >> (4 * (n - 1 - i))) & 15; };
export function timeRange(d) {
  const mode = d[MODE], wide = d[INPUT] === 1;
  if (mode === 11) return [[3, 300], [6, 600], [12, 1200]][d[STAGE]];
  return [1, mode === 1 ? 700 : mode === 6 ? (wide ? 5000 : 2500) : mode === 8 ? (d[DUAL] > 2 ? 2500 : 5000) : mode === 4 || !wide ? 5000 : 10000];
}
function setMode(d, v) {
  d[MODE] = v; const bpm = nibbles(d, BPM, 6), note = d[v === 7 ? PATTERN_NOTE : NOTE], K = NOTE_MS[note], [lo, hi] = timeRange(d);
  const own = Math.floor((K + (note === 12 ? 0 : bpm >> 1)) / bpm), ms = Math.max(lo, Math.min(hi, own)); putNibbles(d, TIME, 4, ms); if (ms !== own) putNibbles(d, BPM, 6, Math.max(1, Math.floor((K + (ms >> 1)) / ms)));
}
const SECTION = { EQ: 'tone', Damp: 'tone', Ducking: 'tone', Pan: 'tone', 'User pattern': 'pattern', 'Gate steps': 'pattern', 'TAP/CTL footswitch': 'control', 'CTL1 pedal': 'control', 'CTL2 pedal': 'control', 'EXP pedal': 'control', 'Assign input': 'control' };
const MODE = 16, NOTE = 27, PATTERN_NOTE = 351, PATTERN_TYPE = D.PATCH.find((r) => r[7] === 'Pattern' && r[5] === 'Type')[0];
/** What the EXP pedal moves: its first and last value are values of that setting. */
const EXP_ROWS = [null, 17, 28, 29, 30, 32, 33].map((at) => (at === null ? null : rowAt.get(at)));
const expEnds = (fnAt) => (r) => (!/^(Heel|Toe) down$/.test(r[5]) ? {} : { generator: false, dynamic: (d) => { const v = S.values(EXP_ROWS[d[fnAt]] ?? r); return { min: v.min, max: v.max, options: v.options, format: v.format, parse: v.parse }; } });
const expAt = (rows) => rows.find((r) => r[7] === 'EXP pedal' && r[5] === 'Function')[0];
/** Choosing what the EXP pedal moves sets its ends to that setting's own range, as the unit does. */
const expFn = (rows, base, L) => {
  const at = base + expAt(rows), ends = rows.filter((r) => /^(Heel|Toe) down$/.test(r[5])), full = (r) => ({ offset: base + r[0], nibbles: r[1] });
  const put = (d, r, v) => { const { offset, nibbles } = full(r); for (let i = 0; i < nibbles; i++) d[offset + i] = (v >> (4 * (nibbles - 1 - i))) & 15; };
  return { set: (d, v) => { d[at] = v; const t = EXP_ROWS[v]; if (t) { put(d, ends[0], t[2]); put(d, ends[1], rateLike(t) ? 100 : t[3]); } }, get: (d) => d[at], generator: false, relayout: true, send: S.sender(L, [[at, 1], ...ends.map((r) => [base + r[0], r[1]])]) };
};
const patchExtra = (r) => {
  if (r[0] === MODE) return { control: 'list', get: (d) => d[MODE], set: setMode, send: S.sender(PATCH, [[MODE, 1], [TIME, 4], [BPM, 6]]), help: 'The unit then takes the time from tempo and note' };
  if (r[0] === TIME) return { dynamic: (d) => { const [min, max] = timeRange(d); return { min, max }; } };
  if (r[0] === STAGE || r[0] === DUAL || r[0] === INPUT) return { relayout: true, ...(r[0] === INPUT ? { help: 'Used with patch A and B in series. MIX allows longer delays.' } : {}) };
  if (r[7] === 'EXP pedal') return r[5] === 'Function' ? expFn(D.PATCH, 0, PATCH) : expEnds(expAt(D.PATCH))(r);
  if (r[0] === NOTE) return { dynamic: (d) => (d[MODE] === 7 && d[PATTERN_TYPE] === 0 ? { hidden: true } : {}), help: 'The delay time as a note length at this patch\'s BPM' };
  if (r[5] === 'Feedback loop') return { help: 'Sends the feedback through the effect loop; the bank and the system settings switch the loop on.' };
  return {};
};
const patchParams = [
  ...S.name(PATCH, 'INIT PATCH'),
  ...D.PATCH.flatMap((r) => S.table(PATCH, 0, [r], 'p', SECTION[r[7]] ?? 'delay', undefined, patchExtra)),
  ...range(8).flatMap((k) => S.assign(PATCH, D.ASSIGN_AT + 24 * k, D.ASSIGN, `as${k + 1}`, k < 4 ? 'assign1' : 'assign2', `Assign ${k + 1}`, { fields: FIELDS, T, internal: 4, wave: 5, defaults: { 0: 0 } })),
];
{ // a setting that others depend on redraws the page
  const asked = new Set(D.PATCH.flatMap((r) => (r[8] ?? []).map(([a]) => a)));
  for (const p of patchParams) if (asked.has(p.offset) && /^p_/.test(p.key)) p.relayout = true;
}
const SECTIONS = [['delay', 'Delay'], ['pattern', 'Pattern'], ['tone', 'EQ and pan'], ['control', 'Pedals'], ['assign1', 'Assign 1-4'], ['assign2', 'Assign 5-8']].map(([key, label]) => ({ key, label }));
const initPatch = () => S.initial(PATCH, patchParams);

// ------------------------------------------------------------------ bank, system, play
const bankParams = S.table(BANK, 0, D.BANK, 'bank', undefined, 'Bank', (r) => ({ 'Connection': { help: 'Patch A and B one after the other or side by side' }, 'Output mode': { help: 'MIX: both patches to both outputs. A/B: patch A to output A, B to output B.' }, Sync: { help: 'Patch B takes the tempo of patch A' } })[r[5]] ?? {});
const CTL = SYSTEM.parts[1].offset, MAP = SYSTEM.parts[2].offset;
const sysSection = (r) => (r[7] === 'MIDI' ? 'midi' : r[7] === 'Control changes' ? 'cc' : 'unit');
const systemParams = [
  ...D.SYSTEM.flatMap((r) => S.table(SYSTEM, 0, [r], 'sys', sysSection(r))),
  ...S.table(SYSTEM, CTL, D.CONTROLS, 'ctl', 'control', undefined, (r) => (r[7] !== 'EXP pedal' || r[5] === 'Set by' ? (r[5] === 'Set by' ? { help: 'PATCH: each patch has its own. SYSTEM: the settings below work in every patch.' } : {}) : r[5] === 'Function' ? expFn(D.CONTROLS, CTL, SYSTEM) : expEnds(CTL + expAt(D.CONTROLS))(r))),
  ...range(384).map((i) => ({ ...S.make(SYSTEM, MAP, [3 * i, 3, 0, COUNT - 1, Math.min(i % 128 + 128 * (i >> 7), COUNT - 1), `Program ${(i % 128) + 1}`, null], 'map', `map${i >> 7}`, `Bank ${i >> 7}: ${((i % 128) >> 5) * 32 + 1}-${((i % 128) >> 5) * 32 + 32}`), ...patchList })),
];
const SYSTEM_SECTIONS = [['unit', 'Unit'], ['midi', 'MIDI'], ['cc', 'Control changes'], ['control', 'Pedals'], ['map0', 'Program map 0'], ['map1', 'Program map 1'], ['map2', 'Program map 2']].map(([key, label]) => ({ key, label }));
const playParams = [{ ...S.make(PLAY, 0, [0, 3, 0, COUNT - 1, 0, 'Patch', null], 'play', undefined, 'Playing'), ...patchList, after: () => 'Get the new patch on the Patch page.' }];
const init = { patch: initPatch, bank: () => S.initial(BANK, bankParams), system: () => S.initial(SYSTEM, systemParams), play: () => S.initial(PLAY, playParams) };

// ------------------------------------------------------------------ the unit
const patchSpaces = LETTERS.map((l, k) => ({ key: `patch${l}`, object: 'patch', L: PATCH, shift: k * PART, step: BANK_STEP, count: BANKS + 1, name: true, memory: (i) => i > 0, label: (i) => (i ? `Patch ${patchName(3 * (i - 1) + k)}` : `Current bank, patch ${l}`) }));
const spaces = [
  ...patchSpaces,
  { key: 'bank', object: 'bank', L: BANK, step: BANK_STEP, count: BANKS + 1, memory: (i) => i > 0, label: (i) => (i ? `Bank ${String(i).padStart(2, '0')} settings` : 'Current bank settings') },
  { key: 'system', object: 'system', L: SYSTEM, count: 1, label: () => 'System settings' },
  { key: 'play', object: 'play', L: PLAY, count: 1, label: () => 'Patch number' },
];
function demo(s, i) {
  if (s.object !== 'patch') return init[s.object]();
  const k = LETTERS.indexOf(s.key.at(-1)), n = i ? 3 * (i - 1) + k : k, d = initPatch(), mode = n % 12;
  setMode(d, mode); return setName(d, `DEMO ${patchParams.find((p) => p.offset === MODE).options[mode][1]}`);
}
const U = unit({
  id: 'dd500', name: 'DD-500', MODEL, family: [0x4d, 0x03], spaces, number: { address: 0, digits: 3 }, demo,
  selected: (st, n) => { const bank = Math.floor(n / 3) + 1; if (n < COUNT) for (const s of [...patchSpaces, spaces[3]]) st.mem.set(`${s.key}:0`, Uint8Array.from(st.at(s, bank))); },
});
const wholeBank = (i) => (ctx) => rq1(MODEL, ctx.deviceId, intToAddr(A(0x30) + i * BANK_STEP), 3 * PART + 476);
const bankKeys = (i) => [...patchSpaces, spaces[3]].map((s) => `${s.key}:${i}`), bankStep = (label, i, more) => U.step(label, bankKeys(i), [PATCH, PATCH, PATCH, BANK], 0, { bytes: wholeBank(i), seconds: 0.9, ...more });
const FULL = [
  U.step('System settings', 'system:0', SYSTEM, 0, { entry: 'System settings', bytes: U.requests(SYSTEM), seconds: 0.8 }), bankStep('Current bank', 0, { entry: 'Current bank' }),
  ...range(BANKS).map((i) => bankStep(`Bank ${String(i + 1).padStart(2, '0')}`, i + 1, { entry: 'Banks 01-99' })),
];
const TR = dd500Translator({ params: patchParams, init: initPatch, size: PATCH.size, textOf: S.textOf });
/** Selects a patch and turns the page to its letter: the bank being played holds all three. */
async function play(api, _bank, i) { await U.select(api, i, patchName(i)); state.target = i % 3; }
const eq = { range: 20, bands: [{ type: 'lowshelf', freq: 100, gain: 'p_38', label: 'Low' }, { type: 'peak', freq: 'p_40', q: 'p_41', gain: 'p_39', label: 'Low-mid' }, { type: 'peak', freq: 'p_43', q: 'p_44', gain: 'p_42', label: 'High-mid' }, { type: 'highshelf', freq: 10000, gain: 'p_45', label: 'High' }] };

const patch = {
  key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', size: PATCH.size, autoLoad: true, cols: 3, patchKinds: ['effect'], namesFrom: ['patch'],
  init: initPatch, params: patchParams, sections: SECTIONS, name: nameOf, setName, category: () => 'none', toCommon: TR.toCommon, fromCommon: TR.fromCommon,
  nameField: { ...byteName({ at: 0, length: 16 }), group: 'Name', help: 'Letters, digits and signs', send: (d, ctx) => dt1(MODEL, ctx.deviceId, intToAddr(PATCH.parts[0].address + PATCH.move()), Array.from(d.slice(0, 16))) },
  target: { label: 'Patch', title: 'The patch of the bank being played', options: () => LETTERS.map((l, i) => [i, l]), value: () => state.target, set: (v) => { state.target = Number(v); } },
  fetch: (api) => U.read(api, PATCH), receive: U.receive(PATCH), actions: U.actions,
  note: 'Edits patch A, B or C of the bank being played. Store keeps it in a memory.',
  groupInfo: {
    EQ: { eq }, 'Gate steps': { note: 'Each step opens the delay for its length (50 is half of the step) at its level.', steps: { lanes: { length: 'Length', level: 'Level' } } },
    'User pattern': { note: 'Sixteen repeats: when each one comes (in % of the pattern or as a note), how loud and where.', steps: { lanes: { 'Tap time': 'Time', 'Tap level': 'Level', 'Tap pan': 'Pan' } } },
    'Assign input': { note: 'Used by assigns that follow the input.' },
  },
  sendAll: { label: 'Send to DD-500', title: 'Replaces the patch being played, not a memory', memory: false, build: (d, ctx) => U.messages(PATCH, d, ctx.deviceId) },
  toSyx: U.toSyx(PATCH), fromSyx: U.fromSyx('patch', initPatch),
  slots: {
    label: 'Patches', banks: [[0, 'Patches 01A-99C']], count: () => COUNT, slotLabel: (_b, i) => patchName(i), name: nameOf,
    note: () => 'Store writes the editor\'s patch into that memory.',
    play, recall: (_b, i, ctx) => U.choose(ctx.deviceId, i), fetch: (api, _b, i) => U.read(api, PATCH, memoryAt(i)),
    fetchName: async (api, _b, i) => { const L = lay([[PATCH.parts[0].address, 16]]); return nameOf(await U.read(api, L, memoryAt(i))); },
    store: (_b, i, ctx, d) => U.messages(PATCH, d, ctx.deviceId, memoryAt(i)), writable: () => true,
  },
};
const def = {
  ...U.def,
  unitSetup: [{ name: 'DEVICE ID', value: '17', where: 'MIDI menu > DEVICE ID', need: 'every message of this editor.', required: true, more: '17 from the factory: device ID 10 (hex) on this page. For another number set the device ID on this page to match.' }],
  coverage: 'Edits every setting the DD-500 (OS 2.03) stores: 297 patches with all twelve modes, user patterns, pedals and eight assigns, the settings of 99 banks, the system settings and the program map. Checked with its own OS in an emulator, not on hardware.',
  speedTest: { target: { object: 'patch', label: 'Patch being played' } }, fullDump: FULL,
  objects: [
    patch,
    {
      key: 'bank', page: 'Bank', icon: '▤', label: 'Bank', size: BANK.size, autoLoad: true, cols: 3, mainlib: false, init: init.bank, params: bankParams, fetch: (api) => U.read(api, BANK), receive: U.receive(BANK),
      note: 'How patch A and B of the bank being played work together. Store keeps it in a bank.',
      sendAll: { label: 'Send to DD-500', title: 'Replaces the settings of the bank being played, not a stored bank', memory: false, build: (d, ctx) => U.messages(BANK, d, ctx.deviceId) }, toSyx: U.toSyx(BANK), fromSyx: U.fromSyx('bank', init.bank),
      slots: { label: 'Banks', banks: [[0, 'Banks 01-99']], count: () => BANKS, slotLabel: (_b, i) => `Bank ${String(i + 1).padStart(2, '0')}`, fetch: (api, _b, i) => U.read(api, BANK, (i + 1) * BANK_STEP), store: (_b, i, ctx, d) => U.messages(BANK, d, ctx.deviceId, (i + 1) * BANK_STEP), writable: () => true, note: () => 'Only the bank settings, not its patches' },
    },
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System settings', size: SYSTEM.size, autoLoad: true, cols: 3, namesFrom: ['patch'], mainlib: false, init: init.system, params: systemParams, sections: SYSTEM_SECTIONS, fetch: (api) => U.read(api, SYSTEM), receive: U.receive(SYSTEM),
      note: 'Changes go to the DD-500 as you make them.',
      sendAll: { label: 'Send to DD-500', question: () => 'Replace all system settings and the program map of the DD-500?', build: (d, ctx) => U.messages(SYSTEM, d, ctx.deviceId) }, toSyx: U.toSyx(SYSTEM), fromSyx: U.fromSyx('system', init.system),
    },
    { key: 'play', page: 'Play', icon: '▶', label: 'Play', size: PLAY.size, cols: 3, namesFrom: ['patch'], mainlib: false, init: init.play, params: playParams, fetch: (api) => U.read(api, PLAY), receive: U.receive(PLAY), note: 'The patch the DD-500 is playing.' },
  ],
  requests: [{ label: 'Current bank', bytes: wholeBank(0) }, { label: 'System settings', bytes: U.requests(SYSTEM) }],
};
export default def;
export const _test = { memoryAt, S, U, PATCH, BANK, SYSTEM, PLAY, T, state, patchParams, systemParams, bankParams, D };
