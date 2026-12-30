// Mutable Instruments Shruthi-1: patches, sequences, settings and the user wave, for system 1.02. From the system itself, run in
// an emulator (tools/mutable/shruthi.mjs). Notes: docs/devices/mutable-instruments-shruthi-1.md.
//
// F0 00 21 02 00 02 <command> <argument> [data as nibbles, high first] <sum of the data, two nibbles> F7. Older files: F0 00 20 77 00 02.
//   01 [92] a patch, played at once   02 [32] the steps   03 [1032] the user wave (kept until power off)   04 [15] the settings, kept
//   05 step [2]   06 [8] the name   07 [42] all of the sequencer   21 / 22 [slot, 2 bytes] store the patch / the sequence that plays
//   31 / 32 random patch / sequence   40-43 block [128] a piece of the memory   11 12 14-17 1a 1b 1c 50 ask for them
// A store into a slot that the memory does not have lands in another slot (no check in the unit), so the size is asked first.
// Never sent: the pages of a system update (command 7E and 7F).

import { startTransfer } from '../generic/dumpjob.js';
import { splitSysex } from '../../core/ui/dom.js';
import { PSIZE, SEQ_SIZE, GSIZE, STEPS, range, PATCH_ROWS, PLAY_ROWS, MATRIX_ROWS, MATRIX_GROUP, OPERATORS, OP_GROUP, BOARD_CELLS, BOARD_GROUP, BOARDS, SETTING_ROWS, CONTROLS, scaled } from './mutable-instruments-shruthi-1-data.js';
import { shruthiTranslator } from './mutable-instruments-shruthi-1-translate.js';

const N = 'Shruthi-1', HEAD = [0xf0, 0x00, 0x21, 0x02, 0x00, 0x02], OLD = [0xf0, 0x00, 0x20, 0x77, 0x00, 0x02];
const WAVES = 8, POINTS = 128, WSIZE = WAVES * (POINTS + 1), ALL = 42, BLOCK = 128;
const INTERNAL = 16, PER_BANK = 64, BANK_SIZE = 8192, EEPROM = 2048, MAX_BANKS = 7;
const EMPTY_NAME = '--------', NAME_AT = 68, VERSION = 91;
const SIZES = { 0x01: PSIZE, 0x02: 32, 0x03: WSIZE, 0x04: GSIZE, 0x05: 2, 0x06: 8, 0x07: ALL, 0x0a: 4, 0x0b: 0, 0x0c: 2, 0x21: 2, 0x22: 2, 0x31: 0, 0x32: 0, 0x40: BLOCK, 0x41: BLOCK, 0x42: BLOCK, 0x43: BLOCK, 0x50: 0, ...Object.fromEntries([0x11, 0x12, 0x14, 0x15, 0x16, 0x17, 0x1a, 0x1b, 0x1c].map((c) => [c, 0])) };

// ------------------------------------------------------------------ messages
const starts = (raw) => !!raw && raw.length > 9 && [HEAD, OLD].some((h) => h.every((b, i) => raw[i] === b));
const dataOf = (raw) => Uint8Array.from({ length: (raw.length - 11) >> 1 }, (_, i) => ((raw[8 + 2 * i] & 15) << 4) | (raw[9 + 2 * i] & 15));
const sum = (d) => Array.from(d).reduce((a, b) => a + b, 0) & 255;
/** The command of a whole message with the right length and sum, or null. */
export function kindOf(raw) {
  if (!starts(raw) || raw[raw.length - 1] !== 0xf7) return null;
  const c = raw[6], size = SIZES[c];
  return size !== undefined && raw.length === 11 + 2 * size && ((raw[raw.length - 3] << 4) | raw[raw.length - 2]) === sum(dataOf(raw)) ? c : null;
}
export const msg = (cmd, arg = 0, data = []) => { const s = sum(data); return [...HEAD, cmd, arg, ...Array.from(data).flatMap((b) => [b >> 4, b & 15]), s >> 4, s & 15, 0xf7]; };
const nrpn = (ch, n, v) => { const b = v & 255; return [[0xb0 | ch, 99, n >> 7], [0xb0 | ch, 98, n & 127], [0xb0 | ch, 6, b >> 7], [0xb0 | ch, 38, b & 127]]; };
export const slotNumber = (bank, i) => (bank ? INTERNAL + (bank - 1) * PER_BANK + i : i);
const placeOf = (n) => (n < INTERNAL ? [0, n] : [1 + Math.floor((n - INTERNAL) / PER_BANK), (n - INTERNAL) % PER_BANK]);
const slotLabel = (bank, i) => String(slotNumber(bank, i) + 1).padStart(3, '0');
const blockAt = (raw) => (raw[6] - 0x40) * 128 + raw[7];

// ------------------------------------------------------------------ the patch
const nameBytes = (t) => range(8).map((i) => { const c = String(t).charCodeAt(i); return c >= 32 && c <= 126 ? c : 32; });
export const patchName = (d) => String.fromCharCode(...d.subarray(NAME_AT, NAME_AT + 8)).replace(/[^\x20-\x7e]/g, ' ').trimEnd();
export const putName = (d, t) => { const o = Uint8Array.from(d); o.set(nameBytes(t), NAME_AT); return o; };
/** What the unit accepts as a patch. */
export const isPatch = (d) => d.length === PSIZE && range(16, 8).every((i) => d[i] < 128) && [0x21, 0x25].includes(d[VERSION]);
const PLAY = [0, 0, 120, 0, 0, 1, 0, 7];
/** A patch of an older system has no sequencer settings and other uses of the last bytes: as the unit reads it. */
export function current(data) {
  const d = Uint8Array.from(data);
  if (d[VERSION] === 0x25) return d;
  if (d[89] === 0x6e && d[90] === 0x67) d.fill(0, 84, VERSION);
  d.set(PLAY, 76); d[VERSION] = 0x25;
  return d;
}
/** A patch as it goes out: a name the display can show, and the mark of this system. */
const clean = (data) => { const d = current(data); d.set(nameBytes(String.fromCharCode(...d.subarray(NAME_AT, NAME_AT + 8))), NAME_AT); return d; };
export function initPatch() {
  const d = new Uint8Array(PSIZE);
  d.set([1, 0, 0, 0, 1, 0, 0, 8, 32, 0, 0, 0, 90, 10, 24, 0, 0, 60, 40, 40, 0, 40, 100, 30, 0, 80, 0, 0, 0, 48, 0, 0]);
  d.set([20, 1, 63, 21, 1, 16, 8, 6, 32, 0, 6, 0, 1, 0, 0, 19, 0, 0, 0, 2, 0, 1, 3, 0, 21, 0, 0, 23, 0, 0, 7, 0, 0, 22, 0, 0], 32);
  d.set(nameBytes('Init'), NAME_AT); d.set(PLAY, 76); d[VERSION] = 0x25;
  return d;
}

// ------------------------------------------------------------------ the sequence: [steps in use, rotation, 16 x 2 bytes]
const SEQ = 2, REST = [60, 0];
export function initSequence() { const d = new Uint8Array(SEQ_SIZE); d[0] = STEPS; range(STEPS).forEach((i) => d.set([60, 0x40], SEQ + 2 * i)); return d; }
/** The 32 bytes for the memory: two zero bytes end the sequence, so a rest keeps a note and the rest of the steps is empty. */
export const stepBytes = (d, all = false) => range(STEPS).flatMap((i) => { const s = [d[SEQ + 2 * i], d[SEQ + 1 + 2 * i]]; return i >= d[0] && !all ? [0, 0] : s[0] || s[1] ? s : REST; });
const fromSteps = (b, length, rotation = 0) => { const d = new Uint8Array(SEQ_SIZE), end = range(STEPS).find((i) => !b[2 * i] && !b[2 * i + 1]) ?? STEPS; d[0] = Math.max(1, Math.min(STEPS, length ?? end)); d[1] = rotation & 15; d.set(b, SEQ); return d; };
const fromAll = (b) => fromSteps(b.slice(10), b[8], b[9]);
const unused = (b) => b.every((x) => x === 255) || b.every((x) => x === 0);

// ------------------------------------------------------------------ what is known of the unit that is connected
const unit = { banks: null };
const total = () => INTERNAL + PER_BANK * (unit.banks ?? 1);
const settingsOf = (ctx) => (ctx?.data?.global && ctx.loaded?.has?.('global') ? ctx.data.global : null);
const channelOf = (ctx) => { const c = settingsOf(ctx)?.[5]; return c ? (c - 1) & 15 : ctx?.channel ?? 0; };
const boardOf = (ctx) => settingsOf(ctx)?.[9] ?? null;

export const M = {
  patch: (d) => msg(0x01, 0, clean(d)), storePatch: (n) => msg(0x21, 0, [n >> 8, n & 255]), sequence: (b) => msg(0x02, 0, b), storeSequence: (n) => msg(0x22, 0, [n >> 8, n & 255]),
  global: (d) => msg(0x04, 0, d), step: (d, i) => msg(0x05, i, [d[SEQ + 2 * i], d[SEQ + 1 + 2 * i]]), wave: (d) => msg(0x03, 0, d),
  askPatch: () => msg(0x11), askAll: () => msg(0x17), askGlobal: () => msg(0x14), askNumber: () => msg(0x1a), askBanks: () => msg(0x1b), askVersion: () => msg(0x1c), askMemory: () => msg(0x50),
};
const select = (ch, n) => [[0xb0 | ch, 0, n >> 7], [0xc0 | ch, n & 127]];
/** The steps, then their number and the rotation: the unit counts the steps itself when it takes them. */
const wholeSequence = (d, ctx) => [M.sequence(stepBytes(d, true)), ...nrpn(channelOf(ctx), 108, d[0]), ...nrpn(channelOf(ctx), 109, d[1])];

// ------------------------------------------------------------------ parameters
const live = (n) => (_v, ctx, d) => nrpn(channelOf(ctx), n, VALUE.get(n)(d));
const VALUE = new Map(); // NRPN number -> its value in a patch
const PUT = new Map();
function cell(n, at, bits) {
  const [shift, width] = bits ?? [0, 8], mask = (1 << width) - 1;
  const get = (d) => (d[at] >> shift) & mask, set = (d, v) => { d[at] = (d[at] & ~(mask << shift)) | ((v & mask) << shift); };
  VALUE.set(n, get); PUT.set(n, set);
  return { get, set };
}
function toParam([n, at, bits, section, group, label, type, help], more = {}) {
  const { get, set } = cell(n, at, bits), { signed, ...spec } = type;
  return { key: `p${n}`, offset: at, section, group, label, ...(help ? { help } : {}), ...spec, get: signed ? (d) => (get(d) << 24) >> 24 : get, set, send: live(n), ...more };
}
const BOARD_TEXT = ['High pass, mode or effect', 'Mode 2, effect or flavour', 'Cutoff 2 or parameter 1', 'Resonance 2 or parameter 2'];
const boardParams = BOARD_CELLS.map(({ key, nrpn: n, offset, shift, max }, i) => ({
  ...toParam([n, offset, shift === undefined ? null : [shift, 4], 'filter', BOARD_GROUP, BOARD_TEXT[i], { min: 0, max }]), key, control: 'knob', generator: false,
  dynamic: (_d, ctx) => { const b = boardOf(ctx); if (b === null) return {}; const x = BOARDS[b]?.[key]; return x ? { label: x[0], ...x[1] } : { hidden: true }; },
}));
const opParams = OPERATORS.map(({ key, nrpn: n, offset, label, type, get, set, slot }) => { VALUE.set(n, get); PUT.set(n, set); return { key, offset, section: 'mod', group: OP_GROUP, label, ...type, get, set, send: live(n), slot }; });
const PATCH_PARAMS = [...PATCH_ROWS.map((x) => toParam(x)), ...boardParams, ...MATRIX_ROWS.map(({ row, slot }) => toParam(row, { slot })), ...opParams, ...PLAY_ROWS.map((x) => toParam(x)),
  { key: 'mark', offset: VERSION, section: 'seq', group: 'Reserved', label: 'Mark of the system', min: 0, max: 255, readOnly: true, hidden: true, generator: false, send: () => null }];
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteText = (v) => `${NOTE_NAMES[v % 12]}${Math.floor(v / 12) - 1}`;
const noteOf = (t) => { const m = /^\s*([a-g])([#b]?)\s*(-?\d+)\s*$/i.exec(t); if (!m) { const n = parseInt(t, 10); return Number.isNaN(n) ? null : n; } return (Number(m[3]) + 1) * 12 + { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }[m[1].toLowerCase()] + (m[2] === '#' ? 1 : m[2] ? -1 : 0); };
const stepParams = range(STEPS).flatMap((i) => {
  const a = SEQ + 2 * i, b = a + 1, at = { section: 'steps', group: 'Steps', send: (_v, _ctx, d) => [M.step(d, i)] };
  return [
    { ...at, key: `n${i}`, offset: a, label: `Step ${i + 1} Note`, min: 0, max: 127, format: noteText, parse: noteOf, get: (d) => d[a] & 127, set: (d, v) => { d[a] = (d[a] & 128) | v; } },
    { ...at, key: `g${i}`, offset: a, label: `Step ${i + 1} Play`, options: [[0, 'Rest'], [1, 'Note'], [2, 'Tied']], get: (d) => (d[a] & 128 ? (d[b] & 128 ? 2 : 1) : 0), set: (d, v) => { d[a] = (d[a] & 127) | (v ? 128 : 0); d[b] = (d[b] & 127) | (v === 2 ? 128 : 0); } },
    { ...at, key: `v${i}`, offset: b, label: `Step ${i + 1} Velocity`, min: 0, max: 7, format: (v) => String(v + 1), parse: (t) => parseInt(t, 10) - 1, get: (d) => (d[b] >> 4) & 7, set: (d, v) => { d[b] = (d[b] & 0x8f) | (v << 4); } },
    { ...at, key: `c${i}`, offset: b, label: `Step ${i + 1} Controller`, min: 0, max: 15, get: (d) => d[b] & 15, set: (d, v) => { d[b] = (d[b] & 0xf0) | v; } },
  ];
});
const SEQUENCE_PARAMS = [
  { key: 'length', offset: 0, group: 'Sequence', label: 'Steps', min: 1, max: 16, relayout: true, send: (v, ctx) => nrpn(channelOf(ctx), 108, v) },
  { key: 'rotation', offset: 1, group: 'Sequence', label: 'Start', min: 0, max: 15, format: (v) => `Step ${v + 1}`, parse: (t) => { const n = parseInt(String(t).replace(/^\D+/, ''), 10); return Number.isNaN(n) ? null : n - 1; }, help: 'The step that the sequence starts with. Not stored with the sequence', send: (v, ctx) => nrpn(channelOf(ctx), 109, v) },
  ...stepParams,
];
const G_PARAMS = [
  ...SETTING_ROWS.map(([n, at, group, label, { signed, ...spec }, help]) => ({ key: `g${at}`, offset: at, group, label, ...(help ? { help } : {}), ...spec, ...(signed ? { get: (d) => (d[at] << 24) >> 24, set: (d, v) => { d[at] = v & 255; } } : {}), send: n === null ? () => null : (v, ctx) => nrpn(channelOf(ctx), n, v) })),
  ...[2, 3, 12, 13, 14].map((b) => ({ key: `gr${b}`, offset: b, group: 'Reserved', label: { 2: 'Portamento of the patch', 3: 'Legato of the patch', 12: 'Last patch, low', 13: 'Last patch, high' }[b] ?? `Byte ${b}`, min: 0, max: 255, readOnly: true, hidden: true, send: () => null })),
];
const initGlobal = () => Uint8Array.from([0, 0, 0, 0, 0, 1, 3, 0, 8, 0, 0, 0, 0, 0, 0]);

/** A reader of controllers and NRPN: (raw) -> [NRPN number, value, exact] or null. */
function listener() {
  let hi = 0, n = -1, msb = 0;
  return (raw) => {
    if ((raw[0] & 0xf0) !== 0xb0) return null;
    const [, c, v] = raw;
    if (c === 99) { hi = v; return null; }
    if (c === 98) { n = (hi << 7) | v; msb = 0; return null; }
    if (c === 6) { msb = v; return null; }
    if (c === 38) return n < 0 ? null : [n, ((msb << 7) | v) & 255];
    const x = CONTROLS.get(c);
    return x ? [x.nrpn, scaled(x, v) & 255] : null;
  };
}
const applyTo = (d, [n, v]) => { const put = PUT.get(n); if (!put) return false; put(d, v); return true; };

// ------------------------------------------------------------------ the memory
export const patchAt = (n) => (n < INTERNAL ? 16 + PSIZE * n : EEPROM + BANK_SIZE * Math.floor((n - INTERNAL) / PER_BANK) + PSIZE * ((n - INTERNAL) % PER_BANK));
export const sequenceAt = (n) => (n < INTERNAL ? 1488 + 32 * n : EEPROM + BANK_SIZE * Math.floor((n - INTERNAL) / PER_BANK) + PSIZE * PER_BANK + 32 * ((n - INTERNAL) % PER_BANK));
/** The memory out of the blocks among messages: {read(at, size) -> bytes or null when a piece is missing}. */
function memoryOf(msgs) {
  const at = new Map();
  for (const m of msgs) { const k = kindOf(m); if (k >= 0x40 && k <= 0x43) at.set(blockAt(m), dataOf(m)); }
  return { blocks: at.size, read: (from, size) => { const o = new Uint8Array(size); for (let i = 0; i < size; i++) { const b = at.get((from + i) >> 7); if (!b) return null; o[i] = b[(from + i) & 127]; } return o; } };
}
function slotsIn(msgs) {
  const mem = memoryOf(msgs), out = [];
  if (mem.blocks) for (let n = 0; n < INTERNAL + PER_BANK * MAX_BANKS; n++) {
    const p = mem.read(patchAt(n), PSIZE), s = mem.read(sequenceAt(n), 32);
    out.push({ n, patch: p && isPatch(p) ? current(p) : null, sequence: s && !unused(s) ? s : null });
  }
  return out;
}
const isBlock = (raw) => { const k = kindOf(raw); return k >= 0x40 && k <= 0x43; };
const learnBanks = async (api) => { unit.banks = await api.request(M.askBanks(), (raw) => kindOf(raw) === 0x0b, (raw) => Math.max(0, Math.min(MAX_BANKS, raw[7]))); return unit.banks; };
/** The whole memory, block after block, with a progress line. */
async function readMemory(api, title) {
  const banks = await learnBanks(api), n = EEPROM / BLOCK + (banks * BANK_SIZE) / BLOCK;
  return startTransfer(api.g, { title, direction: 'read', done: () => null, stopped: 'Stopped.', run: async (io) => {
    const at = new Map();
    const all = (raw) => { if (isBlock(raw)) { at.set(blockAt(raw), Array.from(raw)); io.progress(at.size, n, 'memory'); } return at.size >= n; };
    let before = -1, wait = io.waitFor(all, 4000);
    io.send(M.askMemory());
    while (!(await wait) && at.size < n) { if (at.size === before) throw new Error(`The unit stopped after ${at.size} of ${n} parts.`); before = at.size; wait = io.waitFor(all, 3000); }
    return [...at].sort((x, y) => x[0] - y[0]).map((x) => x[1]);
  } });
}
const readPatch = (api) => api.request(M.askPatch(), (raw) => kindOf(raw) === 0x01, (raw) => current(dataOf(raw)));
const readAll = (api) => api.request(M.askAll(), (raw) => kindOf(raw) === 0x07, (raw) => dataOf(raw));
/**
 * The patch and the sequence of a slot. The unit gives only what it plays, so it changes to the slot; `back` says what is
 * put back after that ('patch', 'sequence'). An empty slot has patch null.
 */
async function readSlot(api, n, back) {
  if (n >= INTERNAL + PER_BANK * (await learnBanks(api))) throw new Error(`The memory of this ${N} ends at ${total()}.`);
  const was = { patch: back.includes('patch') ? await readPatch(api) : null, sequence: back.includes('sequence') ? fromAll(await readAll(api)) : null };
  for (const m of select(channelOf(api.ctx), n)) await api.send(m);
  const now = await api.request(M.askNumber(), (raw) => kindOf(raw) === 0x0a, (raw) => { const d = dataOf(raw); return d[0] | (d[1] << 8); });
  if (now !== n) throw new Error('The unit did not change to the slot. Check the MIDI channel.');
  const patch = await readPatch(api), sequence = fromAll(await readAll(api));
  if (was.patch) await api.send(M.patch(was.patch));
  if (was.sequence) for (const m of wholeSequence(was.sequence, api.ctx)) await api.send(m);
  return { patch: patchName(patch) === EMPTY_NAME ? null : patch, sequence };
}

// ------------------------------------------------------------------ storing: a copy first
const kept = { saved: new Set(), last: null };
const target = (m) => { const k = kindOf(m); if (k !== 0x21 && k !== 0x22) return null; const d = dataOf(m); return { kind: k === 0x21 ? 'patch' : 'sequence', n: (d[0] << 8) | d[1] }; };
/** def.beforeWrite: refuses a slot that the unit does not have; what the messages replace goes into the Branch Library first. */
async function beforeWrite(api, msgs, { dumpAsked } = {}) {
  const at = [...new Map(msgs.map(target).filter(Boolean).map((t) => [`${t.kind}${t.n}`, t])).values()];
  const blocks = msgs.some(isBlock), settings = msgs.some((m) => kindOf(m) === 0x04);
  if (!at.length && !blocks && !settings) return true;
  const old = [];
  try {
    if (at.length) {
      const banks = await learnBanks(api), over = at.find((t) => t.n >= INTERNAL + PER_BANK * banks);
      if (over) { api.toast(`This ${N} has ${total()} slots. Slot ${over.n + 1} does not exist, and a store would replace another slot.`, 'bad', 10000); return false; }
    }
    if (blocks || at.length > 6) {
      if (!dumpAsked) { const all = await readMemory(api, 'Copying the memory first'); if (!all) return false; old.push({ key: 'memory', what: 'the whole memory', msgs: all }); }
    } else for (const t of at) {
      const x = await readSlot(api, t.n, ['patch', 'sequence']), what = `${t.kind} ${t.n + 1}`;
      if (t.kind === 'patch' && x.patch) old.push({ key: what, what, msgs: [M.patch(x.patch), M.storePatch(t.n)] });
      if (t.kind === 'sequence') old.push({ key: what, what, msgs: [M.sequence(stepBytes(x.sequence)), M.storeSequence(t.n)] });
    }
    if (settings && !blocks) old.push({ key: 'settings', what: 'the settings', msgs: [M.global(await api.request(M.askGlobal(), (raw) => kindOf(raw) === 0x04, dataOf))] });
  } catch (err) {
    if (err?.cancelled) throw err;
    if (!(await api.confirm('Store without a copy?', `The editor could not read what this replaces: ${err?.message || err} What is there will be lost.`, 'Store without a copy', true))) return false;
  }
  kept.last = old.length ? old.flatMap((x) => x.msgs) : null;
  const fresh = dumpAsked ? [] : old.filter((x) => x.key === 'memory' || !kept.saved.has(x.key));
  if (fresh.length && api.g?.host?.library?.put) {
    const what = fresh.length > 1 ? `${fresh.length} memories` : fresh[0].what;
    try {
      await api.g.host.library.put({ device: api.g.entry.id, name: `Backup of ${what} before a store`, bytes: Uint8Array.from(fresh.flatMap((x) => x.msgs).flat()), kind: 'sysex', notes: `${N}, ${new Date().toLocaleString()}: what the unit held before it was replaced.` });
      for (const x of fresh) kept.saved.add(x.key);
      api.g.emit?.('library');
    } catch (err) { api.g.error?.(err, 'Keeping a copy in the Branch Library'); }
  }
  return true;
}
const putBack = {
  label: 'Put back', title: 'Stores again what the last store replaced', available: () => !!kept.last,
  run: async (api) => {
    const back = kept.last;
    if (!back || !(await api.confirm('Put back', 'Store again what the last store replaced? The unit then plays it.', 'Put back'))) return false;
    for (const m of back) await api.g.client.send(m);
    kept.last = null;
    api.toast('What was there before the last store is back.', 'good');
    api.g.emit?.('refresh');
    return false;
  },
};

// ------------------------------------------------------------------ the user wave: 8 waves of 128 points and one more, equal to the first
const toByte = (x) => Math.max(0, Math.min(255, Math.round(128 + x * 127)));
export const waveBytes = (table) => table.frames.slice(0, WAVES).flatMap((f) => { const b = Array.from(f, toByte); return [...b, b[0]]; });
export const waveFrom = (d) => ({ name: 'User wave', frameLength: POINTS, frames: range(WAVES).map((w) => Float32Array.from({ length: POINTS }, (_, i) => Math.max(-1, (d[w * (POINTS + 1) + i] - 128) / 127))) });
const waveIn = (msgs) => { const m = msgs.find((r) => kindOf(r) === 0x03); return m ? waveFrom(dataOf(m)) : null; };
const wavetables = {
  page: 'User wave', frameLength: POINTS, frames: WAVES, depth: 8, float: false, rate: null, names: null, needs: 'sysex',
  note: 'For oscillators with the wave "User wave": Parameter goes through the 8 waves. The unit keeps them until power off and cannot send them back, so save a file.',
  slots: () => [{ id: 0, label: 'User wave' }],
  toDevice: (table) => [M.wave(waveBytes(table))], fromDevice: waveIn,
  async send(g, table) { await g.client.send(Uint8Array.from(M.wave(waveBytes(table)))); },
  files: [{
    ext: '.syx', label: `${N} user wave (SysEx)`,
    read(buf) { const t = waveIn(splitSysex(buf instanceof Uint8Array ? buf : new Uint8Array(buf))); if (!t) throw new Error(`No ${N} user wave in this file.`); return [t]; },
    write: (table) => Uint8Array.from(M.wave(waveBytes(table))),
  }],
};

// ------------------------------------------------------------------ demo mode: a unit in memory
function simulator() {
  const names = ['Bass', 'Lead', 'Glass', 'Organ', 'Sweep', 'Zap', 'Reso', 'Buzz'];
  const make = (i) => { const d = initPatch(); Object.assign(d, { 0: 1 + (i * 5) % 34, 1: (i * 29) % 128, 4: 1 + (i * 3) % 9, 12: 40 + ((i * 17) % 80), 13: (i * 11) % 50, 14: (i * 7) % 60, 17: 20 + ((i * 13) % 90), 23: 10 + ((i * 9) % 90), 24: i % 5 }); return putName(d, `${names[i % 8]} ${i + 1}`); };
  const steps = (i) => { const d = initSequence(); d[0] = i % 3 ? 16 : 8; for (let s = 0; s < STEPS; s++) d.set([(s % 4 === 3 ? 0 : 128) | (48 + ((s * (i + 3)) % 24)), ((s * 32) & 0x70) | ((s * 3) & 15)], SEQ + 2 * s); return d; };
  const st = { patches: range(80).map((i) => (i < 60 ? make(i) : null)), sequences: range(80).map((i) => Uint8Array.from(stepBytes(steps(i)))), edit: make(0), seq: steps(0), global: initGlobal(), number: 0, bank: 0, wave: null };
  const hear = listener();
  const memory = () => {
    const mem = new Uint8Array(EEPROM + BANK_SIZE).fill(255);
    mem.set(st.global); mem[15] = -sum(st.global) & 255;
    range(80).forEach((n) => { if (st.patches[n]) mem.set(st.patches[n], patchAt(n)); mem.set(st.sequences[n], sequenceAt(n)); });
    mem.set([0xd1, 0xfa], mem.length - 2);
    return mem;
  };
  const load = (n) => { if (n >= 80) return; st.number = n; if (st.patches[n]) st.edit = Uint8Array.from(st.patches[n]); else st.edit = putName(st.edit, EMPTY_NAME); st.seq = fromSteps(st.sequences[n], undefined, st.seq[1]); };
  const all = () => [...[77, 78, 79, 80].map((b) => st.edit[b]), st.edit[81] >> 4, st.edit[81] & 15, st.edit[82], st.edit[83], st.seq[0], st.seq[1], ...st.seq.slice(SEQ)];
  return {
    state: st,
    handle(m) {
      const s = m[0] & 0xf0, ch = m[0] & 15;
      if (s === 0xb0 || s === 0xc0) {
        if (st.global[5] && ch !== st.global[5] - 1) return [];
        if (s === 0xc0) { load(st.bank * 128 + m[1]); return []; }
        if (m[1] === 0) { st.bank = m[2]; return []; }
        const x = hear(m);
        if (!x) return [];
        if (applyTo(st.edit, x)) return [];
        if (x[0] === 108) st.seq[0] = x[1]; else if (x[0] === 109) st.seq[1] = x[1]; else if (x[0] >= 142 && x[0] <= 153) st.global[x[0] - 142] = x[1];
        return [];
      }
      if (!starts(m)) return m[0] === 0xf0 && m[1] !== 0x7e ? null : [];
      const k = kindOf(m), d = k === null ? null : dataOf(m);
      switch (k) {
        case 0x11: return [msg(0x01, 0, st.edit)]; case 0x12: return [msg(0x02, 0, st.seq.slice(SEQ))]; case 0x14: return [msg(0x04, 0, st.global)]; case 0x15: return [M.step(st.seq, m[7] & 15)];
        case 0x16: return [msg(0x06, 0, st.edit.slice(NAME_AT, NAME_AT + 8))]; case 0x17: return [msg(0x07, 0, all())];
        case 0x1a: return [msg(0x0a, 0, [st.number & 255, st.number >> 8, st.number & 255, st.number >> 8])]; case 0x1b: return [msg(0x0b, 1)]; case 0x1c: return [msg(0x0c, 0, [1, 0])];
        case 0x50: { const mem = memory(); return range(mem.length / BLOCK).map((b) => msg(0x40 + (b >> 7), b & 127, mem.slice(b * BLOCK, (b + 1) * BLOCK))); }
        case 0x01: if (isPatch(d)) st.edit = current(d); break;
        case 0x02: st.seq = fromSteps(d, undefined, st.seq[1]); break;
        case 0x03: st.wave = d; break; case 0x04: st.global = d; break; case 0x05: st.seq.set(d, SEQ + 2 * (m[7] & 15)); break; case 0x06: st.edit.set(d, NAME_AT); break;
        case 0x07: st.seq = fromAll(d); break;
        case 0x21: { const n = (d[0] << 8) | d[1]; if (n < 80) st.patches[n] = Uint8Array.from(st.edit); break; }
        case 0x22: { const n = (d[0] << 8) | d[1]; if (n < 80) st.sequences[n] = Uint8Array.from(stepBytes(st.seq)); break; }
        case 0x31: st.edit = putName(make(Math.floor(Math.random() * 500)), patchName(st.edit)); break;
        case 0x32: for (let i = 0; i < STEPS; i++) st.seq.set([32 + Math.floor(Math.random() * 64) + (Math.random() < 0.5 ? 128 : 0), Math.floor(Math.random() * 256)], SEQ + 2 * i); break;
        case 0x40: { const mem = memory(); mem.set(d, blockAt(m) * BLOCK); for (let n = 0; n < 80; n++) { const p = mem.slice(patchAt(n), patchAt(n) + PSIZE); st.patches[n] = isPatch(p) ? p : null; st.sequences[n] = mem.slice(sequenceAt(n), sequenceAt(n) + 32); } break; }
        default:
      }
      return [];
    },
  };
}

// ------------------------------------------------------------------ the pages
const TR = shruthiTranslator({ initPatch, patchName, putName });
const wholePatch = (d) => Object.assign([M.patch(d)], { sendKey: 'whole:patch' });
const groupsOf = (ps) => [...new Set(ps.map((p) => p.group))].filter((g) => g !== 'Reserved');
const rowsFor = (group, n, word) => ({ group, wide: true, rows: range(n, 1).map((i) => ({ label: `${word} ${i}`, keys: PATCH_PARAMS.filter((p) => p.group === group && p.slot === i).map((p) => p.key) })) });
const banks = () => [[0, 'Internal'], ...range(Math.max(1, unit.banks ?? 1), 1).map((b) => [b, unit.banks > 1 ? `External ${b}` : 'External'])];
const slotsFor = (what) => ({
  banks, count: (bank) => (bank ? PER_BANK : INTERNAL), slotLabel, recall: (bank, i, ctx) => select(channelOf(ctx), slotNumber(bank, i)),
  writable: () => true, note: `Reading a slot makes the unit play it for a moment. The number is the one on the display.`, label: what,
});
/** The names out of the whole memory; a sequence has none and shows the name of the patch in its slot. */
const namesFor = (key) => ({
  scanNote: () => `Reads the whole memory of the unit, about ${unit.banks > 1 ? 15 * unit.banks + 10 : 25} seconds. Do not use the unit meanwhile.`,
  scanBank: async (api, bank, onName) => {
    const got = await readMemory(api, 'Reading the names');
    if (!got) return;
    for (const x of slotsIn(got)) { const [b, i] = placeOf(x.n), name = x.patch ? patchName(x.patch) : ''; if (b === bank) onName(i, name); else if (x.patch) api.g?.setSlotName?.(key, b, i, name); }
  },
});
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const patchObj = {
  key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', size: PSIZE, autoLoad: true, init: initPatch, params: PATCH_PARAMS, cols: 3, name: patchName,
  nameField: { length: 8, get: patchName, set: putName, send: (d) => [msg(0x06, 0, clean(d).slice(NAME_AT, NAME_AT + 8))], help: 'Letters, digits, spaces and the usual punctuation' },
  sections: [['osc', 'Oscillators'], ['filter', 'Filter'], ['env', 'Envelopes and LFOs'], ['mod', 'Modulation'], ['seq', 'Sequencer and voice']].map(([key, label]) => ({ key, label })),
  layout: [...groupsOf(PATCH_PARAMS).map((group) => (group === MATRIX_GROUP ? rowsFor(group, 12, 'Slot') : group === OP_GROUP ? rowsFor(group, 2, 'Operator') : { group })), { group: 'Reserved' }],
  groupInfo: {
    [MATRIX_GROUP]: { note: 'Slots with the volume as destination multiply it. All others add to their destination.' }, [OP_GROUP]: { note: 'Each operator combines two sources. Its result is a source of the matrix: Operator 1 or Operator 2.' },
    [BOARD_GROUP]: { note: 'What these settings do depends on the filter board that is built in. Read the Settings page first: the names follow the board. The standard board has none.' },
  },
  note: 'Changes are heard at once and are not stored: use Store on a slot to keep them. The tempo, the sequencer and the arpeggiator belong to the patch, the steps are on the Sequence page.',
  request: () => M.askPatch(), match: (raw) => kindOf(raw) === 0x01, decode: (raw) => current(dataOf(raw)),
  sendAll: { label: `Send to the ${N}`, title: 'Send the whole patch (heard at once, not stored)', memory: false, build: (d) => wholePatch(d) },
  toSyx: (d) => M.patch(d), fromSyx: (msgs) => { const m = msgs.find((x) => kindOf(x) === 0x01 && isPatch(dataOf(x))); return m ? current(dataOf(m)) : slotsIn(msgs).find((x) => x.patch)?.patch ?? null; },
  receive: (() => {
    const hear = listener();
    return (raw, d, ctx) => {
      if (kindOf(raw) === 0x01) return current(dataOf(raw));
      if (kindOf(raw) === 0x06) { const o = Uint8Array.from(d); o.set(dataOf(raw), NAME_AT); return o; }
      if ((raw[0] & 0xf0) !== 0xb0 || (raw[0] & 15) !== channelOf(ctx)) return null;
      const x = hear(raw), o = Uint8Array.from(d);
      return x && applyTo(o, x) ? o : null;
    };
  })(),
  actions: [
    { label: 'Init', title: 'Start from a basic sound (not sent until you change something or press Send)', run: (api) => api.setData(initPatch()) },
    { label: 'Random on the unit', title: 'The unit makes a random patch itself, then the editor reads it. Nothing is stored', sends: true, run: async (api) => { await api.send(msg(0x31)); api.setData(await readPatch(api)); return true; } },
    putBack,
  ],
  slots: {
    ...slotsFor('Patches'), name: patchName,
    fetch: async (api, bank, i) => { const n = slotNumber(bank, i), x = await readSlot(api, n, ['sequence']); if (!x.patch) throw new Error(`Slot ${n + 1} is empty.`); return x.patch; },
    store: (bank, i, _ctx, d) => [M.patch(d), M.storePatch(slotNumber(bank, i))],
    stored: async (api, bank, i, d) => { const x = await readSlot(api, slotNumber(bank, i), ['sequence']); return !!x.patch && same(x.patch, clean(d)); },
    ...namesFor('patch'),
  },
  generator: true, toCommon: (d) => TR.toCommon(d), fromCommon: (c, base) => TR.fromCommon(c, base),
};
const sequenceObj = {
  key: 'sequence', mainlib: false, page: 'Sequence', icon: '▤', label: 'Sequence', size: SEQ_SIZE, autoLoad: true, init: initSequence, params: SEQUENCE_PARAMS, cols: 3,
  sections: [{ key: 'steps', label: 'Steps' }], layout: [{ group: 'Sequence' }, { group: 'Steps', wide: true }],
  groupInfo: { Steps: { note: 'Note, Play and Velocity count in the Sequence mode, and as a rhythm for the arpeggio with the pattern Sequence. Controller, 0 to 15, is a source of the modulation matrix in every mode. Tied: the note goes on without a new start.', steps: { lanes: { Note: 'Note', Play: 'Play', Velocity: 'Velocity', Controller: 'Controller' }, end: (d) => d[0] } } },
  note: 'Changes are used at once and are not stored: use Store on a slot to keep them. The mode and the tempo are in the patch, section Sequencer and voice.',
  request: () => M.askAll(), match: (raw) => kindOf(raw) === 0x07, decode: (raw) => fromAll(dataOf(raw)),
  sendAll: { label: `Send to the ${N}`, title: 'Send the whole sequence (used at once, not stored)', memory: false, build: (d, ctx) => wholeSequence(d, ctx) },
  toSyx: (d) => M.sequence(stepBytes(d)),
  fromSyx: (msgs) => { for (const m of msgs) { const k = kindOf(m); if (k === 0x07) return fromAll(dataOf(m)); if (k === 0x02) return fromSteps(dataOf(m)); } const x = slotsIn(msgs).find((s) => s.sequence); return x ? fromSteps(x.sequence) : null; },
  receive: (raw, d) => { const k = kindOf(raw); if (k === 0x07) return fromAll(dataOf(raw)); if (k === 0x02) return fromSteps(dataOf(raw), undefined, d[1]); if (k === 0x05) { const o = Uint8Array.from(d); o.set(dataOf(raw), SEQ + 2 * (raw[7] & 15)); return o; } return null; },
  actions: [
    { label: 'Init', title: 'Start from 16 rests (not sent until you change something or press Send)', run: (api) => api.setData(initSequence()) },
    { label: 'Random on the unit', title: 'The unit makes random steps itself, then the editor reads them. Nothing is stored', sends: true, run: async (api) => { await api.send(msg(0x32)); api.setData(fromAll(await readAll(api))); return true; } },
    putBack,
  ],
  slots: {
    ...slotsFor('Sequences'), ...namesFor('sequence'), note: 'A slot shows the name of the patch with the same number. Reading a slot makes the unit play it for a moment.',
    fetch: async (api, bank, i) => (await readSlot(api, slotNumber(bank, i), ['patch'])).sequence,
    store: (bank, i, ctx, d) => [...wholeSequence(d, ctx), M.storeSequence(slotNumber(bank, i))],
    stored: async (api, bank, i, d) => same([...(await readSlot(api, slotNumber(bank, i), ['patch'])).sequence.slice(SEQ)], stepBytes(d)),
  },
};
const globalObj = {
  key: 'global', mainlib: false, page: 'Settings', icon: '⚙', label: 'Settings', size: GSIZE, autoLoad: true, init: initGlobal, cols: 3, params: G_PARAMS,
  layout: [...groupsOf(G_PARAMS), 'Reserved'].map((group) => ({ group })),
  note: 'Octave, Scale and Tuning are heard at once. All settings go to the unit and stay there with Store settings.',
  request: () => M.askGlobal(), match: (raw) => kindOf(raw) === 0x04, decode: (raw) => dataOf(raw),
  sendAll: { label: 'Store settings', title: 'Write all settings into the memory of the unit', memory: true, build: (d) => M.global(d) },
  toSyx: (d) => M.global(d), fromSyx: (msgs) => { const m = msgs.find((r) => kindOf(r) === 0x04); return m ? dataOf(m) : null; },
  receive: (raw) => (kindOf(raw) === 0x04 ? dataOf(raw) : null),
};

// ------------------------------------------------------------------ the definition
const LABEL = { 0x01: 'patch', 0x02: 'sequence', 0x03: 'user wave', 0x04: 'settings', 0x06: 'name', 0x07: 'sequencer', 0x0a: 'number that plays', 0x0b: 'size of the memory', 0x0c: 'version', 0x11: 'request: patch', 0x12: 'request: sequence', 0x14: 'request: settings', 0x15: 'request: step', 0x16: 'request: name', 0x17: 'request: sequencer', 0x1a: 'request: number that plays', 0x1b: 'request: size of the memory', 0x1c: 'request: version', 0x31: 'random patch', 0x32: 'random sequence', 0x50: 'request: whole memory' };
const wanted = (k) => (raw) => kindOf(raw) === k;
export const def = {
  credits: { text: 'Mutable Instruments published the source of the Shruthi-1. We used it for reference and checking only; no code was copied. Thank you.' },
  coverage: 'Edits every value of a patch, the steps of a sequence, the settings and the user wave, for system 1.02. Checked with its own system in an emulator, not on hardware.',
  sysex: { manufacturer: [0x00, 0x21, 0x02], model: 0x02, deviceIdDefault: 0 },
  unitSetup: [
    { name: 'midi chan', value: '1', where: 'Settings page of the unit. The Settings page here sets it too', need: 'single changes and the reading of slots. The channel set here must match.' },
    { name: 'midi out', value: 'ctrl', where: 'Settings page of the unit. The Settings page here sets it too', need: 'the editor to follow the knobs of the unit.' },
  ],
  minGap: 5,
  // the unit writes its memory before it reads on
  gapAfter: (m) => { const k = kindOf(m); if (k === null) return (m[0] & 0xf0) === 0xc0 ? 60 : 0; if (k === 0x21 || k === 0x22) return target(m).n < INTERNAL ? 450 : 80; if (isBlock(m)) return blockAt(m) < EEPROM / BLOCK ? 550 : 120; return { 0x04: 120, 0x03: 60 }[k] ?? (k < 8 || k === 0x31 || k === 0x32 ? 20 : 0); },
  recognise: (raw) => kindOf(raw) !== null, isOwn: starts, isRequest: (raw) => { const k = kindOf(raw) ?? 0; return (k >= 0x11 && k <= 0x1c) || k === 0x50; },
  describe: (raw) => {
    const k = kindOf(raw), t = target(raw);
    if (k === null) return null;
    if (t) return `${N}: store the ${t.kind} that plays in slot ${t.n + 1}`;
    if (isBlock(raw)) return `${N} memory, part ${blockAt(raw) + 1}`;
    return `${N} ${k === 0x05 ? `step ${(raw[7] & 15) + 1}` : LABEL[k]}`;
  },
  skipOnSend: (raw) => {
    if (starts(raw) && raw[6] >= 0x7e) return 'it belongs to a system update';
    const t = target(raw);
    if (t && t.n >= INTERNAL + PER_BANK * (unit.banks ?? MAX_BANKS)) return 'the unit has no such slot, and it would replace another one';
    if (kindOf(raw) === 0x01 && !isPatch(dataOf(raw))) return 'it holds no patch';
    return null;
  },
  simulate: simulator, beforeWrite, wavetables,
  libraryItems: (msgs) => {
    const items = [], next = (i) => { const t = msgs[i + 1] ? target(msgs[i + 1]) : null; return t; };
    msgs.forEach((m, i) => {
      const k = kindOf(m), t = next(i), base = { key: String(i), msgs: [Array.from(m)] };
      if (k === 0x01 && isPatch(dataOf(m))) { const data = current(dataOf(m)), at = t?.kind === 'patch'; items.push({ ...base, label: at ? `Patch ${t.n + 1}` : 'Patch that plays', name: patchName(data), object: 'patch', data, ...(at ? { msgs: [Array.from(m), Array.from(msgs[i + 1])] } : {}) }); }
      if (k === 0x02 || k === 0x07) { const at = t?.kind === 'sequence'; items.push({ ...base, label: at ? `Sequence ${t.n + 1}` : 'Sequence that plays', name: '', object: 'sequence', data: k === 0x02 ? fromSteps(dataOf(m)) : fromAll(dataOf(m)), ...(at ? { msgs: [Array.from(m), Array.from(msgs[i + 1])] } : {}) }); }
      if (k === 0x03) items.push({ ...base, label: 'User wave', name: 'User wave' });
      if (k === 0x04) items.push({ ...base, label: 'Settings', name: '', object: 'global', data: dataOf(m) });
    });
    for (const x of slotsIn(msgs)) {
      if (x.patch) items.push({ key: `p${x.n}`, label: `Patch ${x.n + 1}`, name: patchName(x.patch), object: 'patch', data: x.patch, msgs: [M.patch(x.patch), M.storePatch(x.n)] });
      if (x.sequence) { const data = fromSteps(x.sequence); items.push({ key: `s${x.n}`, label: `Sequence ${x.n + 1}`, name: '', object: 'sequence', data, msgs: [M.sequence(stepBytes(data)), M.storeSequence(x.n)] }); }
    }
    return items;
  },
  objects: [patchObj, sequenceObj, globalObj],
  requests: [{ label: 'Patch that plays', bytes: () => M.askPatch() }, { label: 'Sequence that plays', bytes: () => M.askAll() }, { label: 'Settings', bytes: () => M.askGlobal() }],
  fullDump: [
    { label: 'Whole memory', bytes: () => M.askMemory(), accept: isBlock, expect: (got) => got.length >= (EEPROM + BANK_SIZE * MAX_BANKS) / BLOCK, timeout: 3000, quiet: 2000, seconds: 27 },
    { request: 'Patch that plays', expect: 1, accept: wanted(0x01) }, { request: 'Sequence that plays', expect: 1, accept: wanted(0x07) },
  ],
  midiNotes: ['A program change loads the patch and the sequence of a slot: CC 0 with 0 for slots 1 to 128, then the program.', 'All values also by NRPN (CC 99, 98, 6, 38). The most used ones have a controller of their own.'],
};
export const internals = { M, kindOf, msg, dataOf, unit, PATCH_PARAMS, SEQUENCE_PARAMS, G_PARAMS, initPatch, initSequence, initGlobal, VALUE, clean, wholeSequence, fromAll, fromSteps, slotsIn, listener, applyTo, beforeWrite, readSlot };
export default def;
