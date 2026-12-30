// Mutable Instruments Ambika: programs of the six parts, the multi, the settings and the files of its card, for system 1.0. From
// the system itself, run in an emulator (tools/mutable/ambika.mjs). Notes: docs/devices/mutable-instruments-ambika.md.
//
// F0 00 21 02 00 04 <command> <argument> [data as nibbles, high first] <sum of the data, two nibbles> F7
//   01 [112] a patch   02 [72] a sequence (the part from byte 8 on)   04 [56] the multi   05 [84] a part, all used at once, nothing is stored
//   11 12 15 ask for them, 13: patch and part, 14: the multi and all parts. Argument: the part 1-6, 0 the one that the display shows
//   0F / 1F [address, low first, + data] write / read the memory; not in a manual. Read: names and settings. Written: only the settings
// Never sent: a part over 6 (it writes over other memory) and any other 0F. The memory card is out of reach by MIDI: program changes load from it.

import { startTransfer } from '../generic/dumpjob.js';
import { downloadBlob, pickFiles } from '../../core/ui/dom.js';
import { PATCH, PART, NAME, PSIZE, MSIZE, GSIZE, STEPS, PARTS, SEQ_AT, PAT_AT, NAME_AT, range, PATCH_ROWS, PART_ROWS, MATRIX_GROUP, OP_GROUP, FILTER2, SEQ_GROUP, RESERVED, CLOCK_ROWS, CHANNELS, NOTE, OFF_ON, knobOptions, partOptions, SETTING_ROWS, INPUT_BITS, noteText, noteOf } from './mutable-instruments-ambika-data.js';
import { ambikaTranslator } from './mutable-instruments-ambika-translate.js';

const N = 'Ambika', HEAD = [0xf0, 0x00, 0x21, 0x02, 0x00, 0x04], SEQ = 72, CARD_BANKS = 26, PER_BANK = 128;
const SIZES = { 0x01: PATCH, 0x02: SEQ, 0x04: MSIZE, 0x05: PART, 0x11: 0, 0x12: 0, 0x13: 0, 0x14: 0, 0x15: 0, 0x1f: 2 };

// ------------------------------------------------------------------ messages
const starts = (raw) => !!raw && raw.length > 9 && HEAD.every((b, i) => raw[i] === b);
export const dataOf = (raw) => Uint8Array.from({ length: (raw.length - 11) >> 1 }, (_, i) => ((raw[8 + 2 * i] & 15) << 4) | (raw[9 + 2 * i] & 15));
const sum = (d) => Array.from(d).reduce((a, b) => a + b, 0) & 255;
/** The command of a whole message with the right length and sum, or null. */
export function kindOf(raw) {
  if (!starts(raw) || raw[raw.length - 1] !== 0xf7) return null;
  const c = raw[6], size = c === 0x0f ? raw[7] + 2 : SIZES[c];
  return size !== undefined && raw.length === 11 + 2 * size && ((raw[raw.length - 3] << 4) | raw[raw.length - 2]) === sum(dataOf(raw)) ? c : null;
}
export const msg = (cmd, arg = 0, data = []) => { const s = sum(data); return [...HEAD, cmd, arg, ...Array.from(data).flatMap((b) => [b >> 4, b & 15]), s >> 4, s & 15, 0xf7]; };
const nrpn = (ch, n, v) => { const b = v & 255; return [[0xb0 | ch, 99, n >> 7], [0xb0 | ch, 98, n & 127], [0xb0 | ch, 6, b >> 7], [0xb0 | ch, 38, b & 127]]; };
/** Bytes of the answer to a request, 0 for other messages. */
const answerSize = (k, n) => { const long = (x) => 11 + 2 * x, prog = long(PATCH) + long(PART); return { 0x11: long(PATCH), 0x12: long(SEQ), 0x13: prog, 0x14: long(MSIZE) + PARTS * prog, 0x15: long(PART), 0x1f: long(n + 2) }[k] ?? 0; };
/** part: 0-5, or null for the one that the display shows. */
const arg = (part) => (part == null ? 0 : part + 1);
export const M = {
  patch: (d, part) => msg(0x01, arg(part), d.slice(0, PATCH)), part: (d, part) => msg(0x05, arg(part), d.slice(PATCH, PATCH + PART)), multi: (d) => msg(0x04, 0, d),
  askProgram: (part) => msg(0x13, arg(part)), askPart: (part) => msg(0x15, arg(part)), askAll: () => msg(0x14),
  peek: (at, n) => msg(0x1f, n, [at & 255, at >> 8]), poke: (at, v) => msg(0x0f, 1, [at & 255, at >> 8, v]),
};
const both = (d, part) => [M.patch(d, part), M.part(d, part)];

// ------------------------------------------------------------------ a program: patch, part, name (the name is only in the files of the card)
const nameBytes = (t) => range(NAME).map((i) => { const c = String(t).charCodeAt(i); return i === NAME - 1 ? 0 : c >= 32 && c <= 126 ? c : 32; });
export const programName = (d) => String.fromCharCode(...d.subarray(NAME_AT, NAME_AT + NAME - 1)).replace(/[^\x20-\x7e]/g, ' ').trimEnd();
export const putName = (d, t) => { const o = Uint8Array.from(d); o.set(nameBytes(t), NAME_AT); return o; };
const program = (patch, part, name = '') => { const d = initProgram(); if (patch) d.set(patch); if (part) d.set(part, PATCH); return putName(d, name); };
export function initProgram() {
  const d = new Uint8Array(PSIZE);
  d.set([1, 0, 0, 0, 1, 0, 0, 8, 32, 0, 0, 0, 0, 0, 0, 0, 90, 10, 0, 90, 0, 0, 24, 0]);
  for (const [i, e] of [[0, 40, 0, 40], [0, 60, 40, 40], [0, 40, 100, 30]].entries()) d.set([...e, 0, 15 + 64, 0, 0], 24 + 8 * i);
  d.set([0, 64], 48);
  d.set([2, 18, 63, 14, 18, 16, 16, 4, 32], 50); // envelope 3 and velocity to the volume, bend to the pitch
  d.set([110, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 10, 16, 16, 16, 1], PATCH); // volume ... polyphony
  for (const i of range(STEPS)) d.set([60 | 0x80, 100], PAT_AT + 2 * i);
  d.set(nameBytes(''), NAME_AT);
  return d;
}

// ------------------------------------------------------------------ what is known of the unit that is connected
/** Places in the memory of the system that this editor knows; proven with a part before anything else is read there. */
export const RAM = { multi: 0x3ac, program: 0x3e4, next: 0x15b, settings: 0xcc0, page: 0xcd0, active: 0xcd7, name: 0xd43, loaded: 0xd56 };
const LIBRARY_PAGE = 13;
const unit = { part: 0, known: false };
const multiOf = (ctx) => (ctx?.data?.multi && ctx.loaded?.has?.('multi') ? ctx.data.multi : null);
const channelIn = (m, part) => { const c = m[4 * part]; return c ? (c - 1) & 15 : 0; };
const channelOf = (ctx, part = unit.part) => { const m = multiOf(ctx); return m ? channelIn(m, part) : ctx?.channel ?? 0; };
const listeners = (m, ch) => range(PARTS).filter((p) => !m[4 * p] || m[4 * p] === ch + 1);
const blocked = (ctx, bit) => !!(ctx?.data?.global && ctx.loaded?.has?.('global') && ctx.data.global[0] & bit);
/** Single changes go by NRPN when only this part listens on its channel; else the patch or the part goes whole. */
const alone = (ctx) => { const m = multiOf(ctx); return !!m && listeners(m, channelIn(m, unit.part)).length === 1 && !blocked(ctx, 4); };
const whole = (d, at) => Object.assign([at < PATCH ? M.patch(d, unit.part) : M.part(d, unit.part)], { sendKey: at < PATCH ? 'whole:patch' : 'whole:part' });
const live = (at) => (_v, ctx, d) => (alone(ctx) ? nrpn(channelOf(ctx), at, d[at]) : whole(d, at));

// ------------------------------------------------------------------ parameters
const spec = (at, { signed, ...type }) => ({ ...type, ...(signed ? { get: (d) => (d[at] << 24) >> 24, set: (d, v) => { d[at] = v & 255; } } : {}) });
const reserved = (list) => list.map((b) => ({ key: `r${b}`, offset: b, group: 'Reserved', label: `Byte ${b}`, min: 0, max: 255, readOnly: true, hidden: true, generator: false, send: () => null }));
const SEQ_CARD = 'Step sequences', PAT_CARD = 'Note pattern';
const stepParams = range(STEPS).flatMap((i) => {
  const a = PAT_AT + 2 * i, b = a + 1, section = 'steps', twin = (_v, ctx, d) => (alone(ctx) ? [a, b].flatMap((x) => nrpn(channelOf(ctx), x, d[x])) : whole(d, a));
  return [
    ...[0, 1].map((k) => ({ key: `s${k}_${i}`, offset: SEQ_AT + STEPS * k + i, section, group: SEQ_CARD, label: `Step ${i + 1} Sequence ${'AB'[k]}`, min: 0, max: 255, send: live(SEQ_AT + STEPS * k + i) })),
    { key: `n${i}`, offset: a, section, group: PAT_CARD, label: `Step ${i + 1} Note`, min: 0, max: 127, format: noteText, parse: noteOf, get: (d) => d[a] & 127, set: (d, v) => { d[a] = (d[a] & 128) | v; }, send: live(a) },
    { key: `g${i}`, offset: a, section, group: PAT_CARD, label: `Step ${i + 1} Play`, options: [[0, 'Rest'], [1, 'Note'], [2, 'Tied']], get: (d) => (d[a] & 128 ? (d[b] & 128 ? 2 : 1) : 0), set: (d, v) => { d[a] = (d[a] & 127) | (v ? 128 : 0); d[b] = (d[b] & 127) | (v === 2 ? 128 : 0); }, send: twin },
    { key: `v${i}`, offset: b, section, group: PAT_CARD, label: `Step ${i + 1} Velocity`, min: 0, max: 127, get: (d) => d[b] & 127, set: (d, v) => { d[b] = (d[b] & 128) | v; }, send: live(b) },
  ];
});
const P_PARAMS = [
  ...[...PATCH_ROWS, ...PART_ROWS].map(([at, section, group, label, type, help, slot]) => ({ key: `p${at}`, offset: at, section, group, label, ...(help ? { help } : {}), ...(slot ? { slot } : {}), ...spec(at, type), send: live(at) })),
  ...stepParams, ...reserved(RESERVED).map((p) => ({ ...p, section: 'part' })),
];
const sendMulti = (_v, _ctx, d) => Object.assign([M.multi(d)], { sendKey: 'whole:multi' });
const partNote = (i) => `Part ${i + 1}`;
const VOICE = (v) => ({
  key: `voice${v}`, offset: 3, section: 'voices', group: 'Voicecards', label: `Voicecard ${v + 1}`, options: [[0, 'Not used'], ...partOptions.map(([p, l]) => [p + 1, l])], control: 'list', send: sendMulti,
  get: (d) => range(PARTS).find((p) => d[4 * p + 3] & (1 << v)) + 1 || 0, set: (d, x) => { for (const p of range(PARTS)) d[4 * p + 3] = (d[4 * p + 3] & ~(1 << v)) | (x === p + 1 ? 1 << v : 0); },
});
const M_PARAMS = [
  ...range(PARTS).flatMap((i) => [['Channel', CHANNELS], ['Lowest key', NOTE], ['Highest key', NOTE]].map(([label, type], k) => ({ key: `m${4 * i + k}`, offset: 4 * i + k, section: `part${i}`, group: partNote(i), label, ...type, ...(k === 2 ? { help: 'Lower than the lowest key: the part plays outside the range' } : {}), send: sendMulti }))),
  ...range(6).map(VOICE),
  ...CLOCK_ROWS.map(([at, group, label, type, help]) => ({ key: `m${at}`, offset: at, section: 'clock', group, label, ...(help ? { help } : {}), ...type, send: sendMulti })),
  ...range(8).flatMap((i) => { const at = 28 + 3 * i, group = `Knob ${i + 1}`; return [
    { key: `k${i}p`, offset: at, section: 'knobs', group, label: 'Part', options: partOptions, control: 'list', send: sendMulti },
    { key: `k${i}t`, offset: at + 1, section: 'knobs', group, label: 'Setting', options: knobOptions, control: 'list', get: (d) => d[at + 1] * 16 + d[at + 2], set: (d, v) => { d[at + 1] = v >> 4; d[at + 2] = v & 15; }, send: sendMulti },
  ]; }),
  ...reserved(range(4, 52)).map((p) => ({ ...p, section: 'clock' })),
];
export function initMulti() {
  const d = new Uint8Array(MSIZE);
  for (const i of range(PARTS)) d.set([i + 1, 0, 127, i ? 0 : 0x3f], 4 * i);
  d.set([120, 0, 0, 4], 24);
  [16, 17, 22, 23, 26, 28, 8, 42].forEach((id, i) => d.set([0, id, id === 26 || id === 28 ? 2 : 0], 28 + 3 * i));
  return d;
}

// the settings: only in the memory of the system
const poke = (at) => (_v, _ctx, d) => (unit.known ? [M.poke(RAM.settings + at, d[at])] : null);
const lost = () => (unit.known ? {} : { hidden: true });
const G_PARAMS = [
  ...INPUT_BITS.map(([bit, label]) => ({ key: `in${bit}`, offset: 0, group: 'Messages that the unit takes', label, options: OFF_ON.options, control: 'switch', dynamic: lost, get: (d) => (d[0] & bit ? 0 : 1), set: (d, v) => { d[0] = v ? d[0] & ~bit : d[0] | bit; },
    ...(bit === 1 ? { readOnly: true, help: 'Only on the unit: without SysEx the editor cannot reach it', send: () => null } : { send: poke(0) }) })),
  ...SETTING_ROWS.map(([at, group, label, type, help]) => ({ key: `g${at}`, offset: at, group, label, ...(help ? { help } : {}), ...type, dynamic: lost, send: poke(at) })),
  ...reserved(range(GSIZE - 7, 7)),
];
const initSettings = () => { const d = new Uint8Array(GSIZE); d.set([0, 0, 1, 0, 1, 1, 1]); return d; };
const isSettings = (d) => d.length === GSIZE && d[0] < 16 && d[1] < 5 && d.slice(2, 7).every((x) => x < 2) && d.slice(7, 15).every((x) => x === 0);

/** A reader of NRPN: (raw) -> [byte of the program, value] or null. The unit names a number once for all channels, then sends values only. */
function listener() {
  let hi = 0, n = -1, msb = 0;
  return (raw) => {
    if ((raw[0] & 0xf0) !== 0xb0) return null;
    const [, c, v] = raw;
    if (c === 99) hi = v; else if (c === 98) { n = (hi << 7) | v; msb = 0; } else if (c === 6) msb = v; else if (c === 38 && n >= 0 && n < PATCH + PART) return [n, ((msb & 1) << 7) | v];
    return null;
  };
}

// ------------------------------------------------------------------ reading
/** Asks and collects until `n` messages of the kinds came. */
async function collect(api, ask, kinds, n) {
  const got = [];
  await api.request(ask, (raw) => { if (kinds.includes(kindOf(raw))) got.push(Uint8Array.from(raw)); return got.length >= n; }, (raw) => raw);
  return got.slice(0, n);
}
const programOf = (msgs, name) => { const a = msgs.find((m) => m[6] === 0x01), b = msgs.find((m) => m[6] === 0x05), s = msgs.find((m) => m[6] === 0x02), d = program(a && dataOf(a), b && dataOf(b), name); if (!b && s) d.set(dataOf(s), PATCH + 8); return a || b || s ? d : null; };
const readProgram = async (api, part) => programOf(await collect(api, M.askProgram(part), [0x01, 0x05], 2));
/** {multi, parts: [program]}: all that the unit plays now. */
const wholeOf = (msgs) => { const m = msgs.find((x) => kindOf(x) === 0x04); return { multi: m ? dataOf(m) : null, parts: range(PARTS).map((p) => programOf(msgs.filter((x) => [0x01, 0x05].includes(kindOf(x)) && x[7] === p + 1))) }; };
const readAll = async (api) => wholeOf(await collect(api, M.askAll(), [0x04, 0x01, 0x05], 1 + 2 * PARTS));
const wholeMsgs = ({ multi, parts }) => [...parts.flatMap((d, p) => (d ? both(d, p) : [])), ...(multi ? [M.multi(multi)] : [])];
const peek = (api, at, n) => api.request(M.peek(at, n), (raw) => kindOf(raw) === 0x0f && raw[7] === n, (raw) => dataOf(raw).slice(2));
/** Is this the system whose memory the editor knows? Part 1 is read in both ways and must be the same. */
async function learn(api) {
  unit.known = false;
  const [m] = await collect(api, M.askPart(0), [0x05], 1), there = await peek(api, RAM.program + PATCH, PART), s = await peek(api, RAM.settings, GSIZE);
  unit.known = same(dataOf(m), there) && isSettings(s);
  return unit.known ? s : null;
}
const same = (a, b) => a.length === b.length && Array.from(a).every((x, i) => x === b[i]);
const slotText = (bank, i) => `${String.fromCharCode(64 + bank)}${String(i).padStart(3, '0')}`;
const load = (ch, bank, i) => [[0xb0 | ch, 0, bank], [0xc0 | ch, i]];
const loadedAt = (bytes, part) => { const k = 2 * (3 * part + 2); return bytes[k] | (bytes[k + 1] << 8); };
/** A program of the card. The unit gives only what it plays: it loads the program, then gets back what it played. */
async function readCard(api, bank, i) {
  const all = await readAll(api), part = unit.part, ch = channelIn(all.multi, part), known = !!(await learn(api).catch(() => null));
  for (const m of load(ch, bank - 1, i)) await api.send(m);
  let d;
  try {
    if (known && loadedAt(await peek(api, RAM.loaded, 6 * PARTS), part) !== ((bank - 1) << 8 | i)) throw new Error(`${slotText(bank, i)} did not load: it is empty, there is no card, or the unit does not take program changes.`);
    d = await readProgram(api, part);
  } finally { for (const p of listeners(all.multi, ch)) for (const m of both(all.parts[p], p)) await api.send(m); }
  return d;
}
/** The names of a bank: the library page of the unit loads the name with the program, and the editor reads it there. */
async function scanCard(api, bank, onName, count = PER_BANK) {
  if (!(await learn(api))) throw new Error('The names cannot be read from this system.');
  if ((await peek(api, RAM.page, 1))[0] !== LIBRARY_PAGE) throw new Error('Open the library page of the unit first (the 8th switch), then read the names again.');
  const all = await readAll(api), part = (await peek(api, RAM.active, 1))[0], ch = channelIn(all.multi, part);
  // a transfer sends without the queue of the page: the pauses are made here, also for the sounds that go back after a stop
  const pause = (m) => (api.g?.demo ? null : new Promise((ok) => setTimeout(ok, Math.ceil(m.length * 0.32) + def.gapAfter(m) + def.minGap)));
  const back = async () => { for (const p of listeners(all.multi, ch)) for (const m of both(all.parts[p], p)) { api.g.transport.send(Uint8Array.from(m)); await pause(m); } };
  await startTransfer(api.g, { title: `Reading the names of card bank ${slotText(bank, 0)[0]}`, direction: 'read', done: () => null, stopped: 'Stopped.', run: async (io) => {
    const get = async (at, n) => { const m = M.peek(at, n), w = io.waitFor((raw) => kindOf(raw) === 0x0f && raw[7] === n, 3000); io.send(m); const [r] = await Promise.all([w, pause(m)]); if (!r) throw new Error('No answer from the unit.'); return dataOf(r).slice(2); };
    try {
      for (const i of range(count)) {
        for (const m of load(ch, bank - 1, i)) { io.send(m); await pause(m); }
        const there = loadedAt(await get(RAM.loaded, 6 * PARTS), part) === ((bank - 1) << 8 | i);
        onName(i, there ? String.fromCharCode(...(await get(RAM.name, NAME - 1))).replace(/[^\x20-\x7e]/g, ' ').trimEnd() || '(no name)' : '');
        io.progress(i + 1, count, 'programs');
      }
    } finally { await back(); }
    return true;
  } });
}

// ------------------------------------------------------------------ a copy of what a part held
const kept = { saved: new Set(), last: null };
const TAKES = [0x01, 0x02, 0x05];
async function beforeWrite(api, msgs, { dumpAsked } = {}) {
  const at = [...new Set(msgs.filter((m) => TAKES.includes(kindOf(m)) && m[7] <= PARTS).map((m) => m[7]))], all = msgs.some((m) => kindOf(m) === 0x04) || at.length > 2;
  if (!at.length && !all) return true;
  let old;
  try { old = all ? [{ key: 'all', what: 'the multi and all parts', msgs: wholeMsgs(await readAll(api)) }] : await Promise.all(at.map(async (a) => ({ key: `part${a}`, what: a ? `part ${a}` : 'the part shown', msgs: both(await readProgram(api, a ? a - 1 : null), a ? a - 1 : null) }))); } catch (err) {
    if (err?.cancelled) throw err;
    if (!(await api.confirm('Send without a copy?', `The editor could not read what this replaces: ${err?.message || err} What the part plays now will be lost if it is not on the card.`, 'Send without a copy', true))) return false;
    old = [];
  }
  kept.last = old.length ? old.flatMap((x) => x.msgs) : null;
  const fresh = dumpAsked ? [] : old.filter((x) => !kept.saved.has(x.key));
  if (fresh.length && api.g?.host?.library?.put) {
    try {
      await api.g.host.library.put({ device: api.g.entry.id, name: `Backup of ${fresh.map((x) => x.what).join(' and ')}`, bytes: Uint8Array.from(fresh.flatMap((x) => x.msgs).flat()), kind: 'sysex', notes: `${N}, ${new Date().toLocaleString()}: what the unit played before it was replaced.` });
      for (const x of fresh) kept.saved.add(x.key);
      api.g.emit?.('library');
    } catch (err) { api.g.error?.(err, 'Keeping a copy in the Branch Library'); }
  }
  return true;
}
const putBack = {
  label: 'Put back', title: 'Sends again what the last file or library send replaced', available: () => !!kept.last,
  run: async (api) => {
    const back = kept.last;
    if (!back || !(await api.confirm('Put back', 'Send again what the last file or library send replaced?', 'Put back'))) return false;
    for (const m of back) await api.g.client.send(m);
    kept.last = null; api.toast('The sounds from before are back.', 'good'); api.g.emit?.('refresh');
    return false;
  },
};

// ------------------------------------------------------------------ the files of the card: RIFF, form MBKS, a name and the objects
const TYPES = { PAT: ['PATCH', 'patch'], SEQ: ['SEQUENCE', 'sequence'], PRO: ['PROGRAM', 'program'], MUL: ['MULTI', 'multi'] };
const chars = (s) => [...s].map((c) => c.charCodeAt(0)), le = (n) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, n >>> 24];
/** objects: [[object 1-5, part 1-6 or 0, bytes]] */
export function cardFile(name, objects) {
  const body = [...chars('MBKS'), ...chars('name'), ...le(NAME), ...nameBytes(name), ...objects.flatMap(([kind, part, d]) => [...chars('obj '), ...le(d.length + 4), kind, part, 0, 0, ...d])];
  return Uint8Array.from([...chars('RIFF'), ...le(body.length), ...body]);
}
/** {name, type: 'PAT' | 'SEQ' | 'PRO' | 'MUL', objects} or null. */
export function readCardFile(bytes) {
  const b = Uint8Array.from(bytes), v = new DataView(b.buffer), id = (i) => String.fromCharCode(...b.subarray(i, i + 4));
  if (b.length < 24 || id(0) !== 'RIFF' || id(8) !== 'MBKS') return null;
  let name = ''; const objects = [];
  for (let i = 12; i + 8 <= b.length;) {
    const n = v.getUint32(i + 4, true), at = i + 8;
    if (at + n > b.length) break;
    if (id(i) === 'name') name = String.fromCharCode(...b.subarray(at, at + Math.min(n, NAME))).replace(/\0.*$/s, '').replace(/[^\x20-\x7e]/g, ' ').trimEnd();
    if (id(i) === 'obj ' && n > 4 && n - 4 === SIZES[b[at]] && b[at + 1] <= PARTS) objects.push([b[at], b[at + 1], b.slice(at + 4, at + n)]);
    i = at + n;
  }
  const has = (k) => objects.some((x) => x[0] === k), type = has(4) ? 'MUL' : has(1) && has(5) ? 'PRO' : has(1) ? 'PAT' : has(2) || has(5) ? 'SEQ' : null;
  return type ? { name, type, objects } : null;
}
export const programFile = (d) => cardFile(programName(d), [[1, 0, d.slice(0, PATCH)], [5, 0, d.slice(PATCH, PATCH + PART)]]);
export const multiFile = ({ multi, parts }, name) => cardFile(name, [[4, 0, multi], ...parts.flatMap((d, p) => [[1, p + 1, d.slice(0, PATCH)], [5, p + 1, d.slice(PATCH, PATCH + PART)]])]);
/** The programs in a card file, over `base` for a file that holds only a patch or only a sequence. */
const programsIn = (f, base = null) => (f.type === 'MUL' ? range(PARTS, 1) : [0]).map((p) => {
  const x = f.objects.filter((o) => o[1] === p && o[0] !== 4), d = base ? Uint8Array.from(base) : initProgram();
  for (const [k, , bytes] of x) d.set(bytes, k === 1 ? 0 : k === 2 ? PATCH + 8 : PATCH);
  return x.length ? { part: p, data: putName(d, p ? `${f.name.slice(0, 13)} ${p}` : f.name) } : null;
}).filter(Boolean);
const cardMsgs = (f) => wholeMsgs({ multi: f.objects.find((x) => x[0] === 4)[2], parts: range(PARTS).map((p) => programsIn(f).find((x) => x.part === p + 1)?.data ?? null) });
const place = (type) => ({ key: 'bank', label: `Bank on the card (${TYPES[type][0]})`, type: 'select', value: '0', options: range(CARD_BANKS).map((b) => ({ value: String(b), label: String.fromCharCode(65 + b) })) });
async function saveCard(api, type, name, build) {
  const x = await api.form('Save as a card file', [{ key: 'name', label: 'Name', type: 'text', value: name, maxlength: NAME - 1 }, place(type), { key: 'slot', label: 'Number', type: 'number', value: 0, min: 0, max: PER_BANK - 1 }], 'Save', 'Copy the file to the folder named below on the memory card. The unit then has it under this number.');
  if (!x) return false;
  const bytes = await build(x.name), file = `${String(Math.max(0, Math.min(PER_BANK - 1, Number(x.slot) || 0))).padStart(3, '0')}.${type}`;
  downloadBlob(bytes, file);
  api.toast(`Saved. Place on the card: /${TYPES[type][0]}/BANK/${String.fromCharCode(65 + Number(x.bank))}/${file}`, 'good', 12000);
  return false;
}
async function openCard(accept) {
  const [file] = await pickFiles(accept);
  if (!file) return null;
  const f = readCardFile(new Uint8Array(await file.arrayBuffer()));
  if (!f) throw new Error(`${file.name} is not a file of an ${N} card.`);
  return f;
}
const files = [{
  kind: 'card', label: `${N} card files`, accept: '.pro,.pat,.seq,.mul', ext: '.pro',
  identify: (bytes) => { const f = readCardFile(bytes); return f ? { name: f.name || TYPES[f.type][1], notes: `${N} ${TYPES[f.type][1]} from a card` } : null; },
  patches: (bytes) => { const f = readCardFile(bytes); return f ? programsIn(f).map((x) => ({ object: 'program', name: programName(x.data), data: x.data, tags: [] })) : []; },
  actions: [{ label: `Send to the ${N}`, title: 'Played at once, not stored', needs: 'sysex', run: async (api, entry) => {
    const f = readCardFile(entry.bytes);
    let ms;
    if (!f) throw new Error(`This is not a file of an ${N} card.`);
    if (f.type === 'MUL') { if (!(await api.confirm('Send', 'Replace the multi and the sounds of all six parts? Nothing is stored on the card.', 'Send'))) return false; ms = cardMsgs(f); } else {
      const x = await api.form('Send', [{ key: 'part', label: 'Part', type: 'select', value: String(unit.part), options: partOptions.map(([v, l]) => ({ value: String(v), label: l })) }], 'Send');
      if (!x) return false;
      const p = Number(x.part), [{ data }] = programsIn(f, await readProgram(api, p)); ms = f.type === 'PAT' ? [M.patch(data, p)] : f.type === 'SEQ' ? [M.part(data, p)] : both(data, p);
    }
    if (!(await beforeWrite(api, ms))) return false;
    for (const m of ms) await api.g.client.send(m);
    api.g.emit?.('refresh'); api.toast('Sent. The unit plays it; nothing is stored.', 'good');
    return true;
  } }],
}];

// ------------------------------------------------------------------ demo mode: a unit in memory
function simulator() {
  const names = ['Bass', 'Lead', 'Glass', 'Organ', 'Sweep', 'Pad', 'Reso', 'Buzz'];
  const make = (i) => { const d = initProgram(); Object.assign(d, { 0: 1 + (i * 5) % 37, 1: (i * 29) % 128, 4: 1 + (i * 3) % 36, 16: 40 + ((i * 17) % 80), 17: (i * 11) % 50, 22: (i * 7) % 60, 33: 20 + ((i * 13) % 90), 43: 10 + ((i * 9) % 90), 28: i % 5 }); for (const s of range(STEPS)) { d[SEQ_AT + s] = (s * 17 * (1 + (i % 3))) & 255; d[SEQ_AT + STEPS + s] = 255 - s * 16; d.set([(s % 4 === 3 ? 0 : 128) | (48 + ((s * (i + 3)) % 24)), 60 + 4 * s], PAT_AT + 2 * s); } return putName(d, `${names[i % 8]} ${i + 1}`); };
  const multi = initMulti(); [0x03, 0x0c, 0x30].forEach((v, p) => { multi[4 * p + 3] = v; });
  const st = { parts: range(PARTS).map(make), multi, global: initSettings(), card: new Map(range(40).map((i) => [i, make(i + 6)])), loaded: new Uint8Array(6 * PARTS + 2), name: nameBytes(''), bank: 0, active: 0 };
  const hear = listener(), at = (a) => (a ? a - 1 : st.active);
  const settle = () => { let free = 0xff; for (const p of range(PARTS)) { st.multi[4 * p + 3] &= free; free &= ~st.multi[4 * p + 3]; } };
  const memory = () => { const r = new Uint8Array(0x1000); r.set(st.multi, RAM.multi); st.parts.forEach((d, p) => r.set(d.slice(0, NAME_AT), RAM.program + RAM.next * p)); r.set(st.global, RAM.settings); r[RAM.page] = LIBRARY_PAGE; r[RAM.active] = st.active; r.set(st.name, RAM.name); r.set(st.loaded, RAM.loaded); return r; };
  const give = (a, p) => [msg(0x01, a, st.parts[p].slice(0, PATCH)), msg(0x05, a, st.parts[p].slice(PATCH, NAME_AT))];
  return {
    state: st,
    handle(m) {
      const s = m[0] & 0xf0, ch = m[0] & 15, on = listeners(st.multi, ch);
      if (s === 0xb0) { if (m[1] === 0) { st.bank = m[2]; return []; } const x = hear(m); if (x && !(st.global[0] & 4)) for (const p of on) st.parts[p][x[0]] = x[1]; return []; }
      if (s === 0xc0) { const n = (st.bank << 8) | m[1], d = st.card.get(n); if (d && !(st.global[0] & 2)) for (const p of on) { st.parts[p] = Uint8Array.from(d); st.loaded.set([n & 255, n >> 8], 2 * (3 * p + 2)); if (p === st.active) st.name = nameBytes(programName(d)); } return []; }
      if (!starts(m)) return m[0] === 0xf0 && m[1] !== 0x7e ? null : [];
      const k = kindOf(m), d = k === null ? null : dataOf(m), a = m[7];
      if (k === null || (k !== 0x0f && k !== 0x1f && a > PARTS)) return [];
      switch (k) {
        case 0x11: return [give(0, at(a))[0]]; case 0x15: return [give(0, at(a))[1]]; case 0x13: return give(0, at(a)); case 0x12: return [msg(0x02, 0, st.parts[at(a)].slice(PATCH + 8, PATCH + 80))];
        case 0x14: return [M.multi(st.multi), ...range(PARTS).flatMap((p) => give(p + 1, p))];
        case 0x01: st.parts[at(a)].set(d); break; case 0x05: st.parts[at(a)].set(d, PATCH); break; case 0x02: st.parts[at(a)].set(d, PATCH + 8); break; case 0x04: st.multi = d; settle(); break;
        case 0x1f: { const from = d[0] | (d[1] << 8); return [msg(0x0f, a, [d[0], d[1], ...memory().slice(from, from + a)])]; }
        case 0x0f: { const from = (d[0] | (d[1] << 8)) - RAM.settings; if (from >= 0 && from < GSIZE) st.global.set(d.slice(2), from); break; }
        default:
      }
      return [];
    },
  };
}

// ------------------------------------------------------------------ the pages
const TR = ambikaTranslator({ initProgram, programName, putName });
const groupsOf = (ps) => [...new Set(ps.map((p) => p.group))].filter((g) => g !== 'Reserved');
const rowsFor = (group, n, word) => ({ group, wide: true, rows: range(n, 1).map((i) => ({ label: `${word} ${i}`, keys: P_PARAMS.filter((p) => p.group === group && p.slot === i).map((p) => p.key) })) });
const cardBanks = range(CARD_BANKS, 1).map((b) => [b, `Card ${String.fromCharCode(64 + b)}`]);
const forPart = (raw, ctx) => ([0x01, 0x02, 0x05].includes(kindOf(raw)) ? raw[7] === 0 || raw[7] === unit.part + 1 : (raw[0] & 0xf0) === 0xb0 && (raw[0] & 15) === channelOf(ctx));
const programObj = {
  key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PSIZE, autoLoad: true, init: initProgram, params: P_PARAMS, cols: 3, name: programName,
  nameField: { length: NAME - 1, get: programName, set: putName, help: 'Letters, digits, spaces and the usual punctuation. The card file keeps the name; MIDI messages do not carry it' },
  target: { label: 'Part', options: () => partOptions, value: () => unit.part, set: (v) => { unit.part = Math.max(0, Math.min(PARTS - 1, Number(v) || 0)); } },
  sections: [['osc', 'Oscillators'], ['filter', 'Filter'], ['env', 'Envelopes and LFOs'], ['mod', 'Modulation'], ['part', 'Part and arpeggio'], ['steps', 'Steps']].map(([key, label]) => ({ key, label })),
  layout: [...groupsOf(P_PARAMS).map((group) => (group === MATRIX_GROUP ? rowsFor(group, 14, 'Slot') : group === OP_GROUP ? rowsFor(group, 4, 'Modifier') : group === SEQ_CARD || group === PAT_CARD ? { group, wide: true } : { group })), { group: 'Reserved' }],
  groupInfo: {
    [MATRIX_GROUP]: { note: 'Slots with the volume as destination multiply it. All others add to their destination.' }, [OP_GROUP]: { note: 'Each modifier combines two sources. Its result is a source of the matrix: Modifier 1 to 4.' },
    [FILTER2]: { note: 'Not on the display. The voicecards with system 1.0 do not use it.' }, [SEQ_GROUP]: { note: 'The tempo and the groove belong to the multi: page Multi, section Clock.' },
    [SEQ_CARD]: { note: 'Each step gives a value from 0 to 255 to the matrix sources Step sequence 1 and 2, in every mode, while the clock runs.', steps: { lanes: { 'Sequence A': 'Sequence 1', 'Sequence B': 'Sequence 2' }, end: (d) => Math.min(STEPS, Math.max(d[124], d[125])) } },
    [PAT_CARD]: { note: 'The notes that play in the mode Note pattern. The pattern is transposed from C4 (60) to the key you hold. Tied: the note goes on without a new start.', steps: { lanes: { Note: 'Note', Play: 'Play', Velocity: 'Velocity' }, end: (d) => Math.min(STEPS, d[126]) } },
  },
  note: 'Changes are heard at once. MIDI cannot store on the card: save on the library page of the unit, or use Save as a card file.',
  fetch: (api) => readProgram(api, unit.part), match: (raw) => kindOf(raw) === 0x01,
  sendAll: { label: `Send to the ${N}`, title: 'Send patch and part to the part chosen (played at once, not stored)', memory: false, build: (d) => Object.assign(both(d, unit.part), { sendKey: 'whole:program' }) },
  toSyx: (d) => both(d, null).flat(),
  fromSyx: (msgs) => { const ok = msgs.filter((m) => TAKES.includes(kindOf(m))); return ok.length ? programOf(ok.filter((m) => m[7] === ok[0][7])) : null; },
  receive: (() => {
    const hear = listener();
    return (raw, d, ctx) => {
      const x = hear(raw), k = kindOf(raw), o = Uint8Array.from(d);
      if (!forPart(raw, ctx)) return null;
      if (k !== null) { o.set(dataOf(raw), k === 0x01 ? 0 : k === 0x02 ? PATCH + 8 : PATCH); return o; }
      if (!x) return null;
      o[x[0]] = x[1]; return o;
    };
  })(),
  actions: [
    { label: 'Init', title: 'Start from a basic sound (not sent until you change something or press Send)', run: (api) => api.setData(initProgram()) },
    { label: 'Save as a card file', title: 'A .PRO file for the memory card of the unit, with the name', run: (api) => saveCard(api, 'PRO', programName(api.data) || 'Program', async (name) => programFile(putName(api.data, name))) },
    { label: 'Open a card file', title: 'A .PRO, .PAT, .SEQ or .MUL file of a memory card, into the editor', run: async (api) => {
      const f = await openCard('.pro,.pat,.seq,.mul'); if (!f) return false;
      const list = programsIn(f, api.data); api.setData((list.find((x) => x.part === unit.part + 1) ?? list[0]).data); api.toast('Loaded into the editor. Use the send button to send it to the unit.', 'info');
      return false;
    } },
    putBack,
  ],
  slots: {
    label: 'Parts and card', banks: [[0, 'Parts'], ...cardBanks], count: (bank) => (bank ? PER_BANK : PARTS), slotLabel: (bank, i) => (bank ? slotText(bank, i) : partNote(i)), name: programName, writable: () => false,
    recall: (bank, i, ctx) => (bank ? load(channelOf(ctx), bank - 1, i) : []),
    play: async (api, bank, i) => { if (bank) { for (const m of load(channelOf(api.ctx), bank - 1, i)) await api.send(m); } else { const c = multiOf(api.ctx)?.[4 * i]; api.toast(`Part ${i + 1} plays ${c === undefined ? 'on the channel set on the page Multi' : c ? `on channel ${c}` : 'on all channels'}.`, 'info'); } },
    fetch: (api, bank, i) => (bank ? readCard(api, bank, i) : readProgram(api, i)),
    note: (bank) => (bank ? 'Programs on the memory card. Play loads one into every part on the channel. Edit loads it for a moment, then the parts get their sounds back.' : 'The sounds that the six parts play now. To put a sound into a part: choose the part at the top of the page, then press Send.'),
    namesOnOpen: false, scanNote: (bank) => (bank ? 'Open the library page of the unit first (the 8th switch). The unit loads all 128 programs one after the other, about a minute, then the parts get their sounds back. Do not use the unit meanwhile.' : 'The parts have no names in the MIDI messages.'),
    scanBank: async (api, bank, onName) => { if (bank) await scanCard(api, bank, onName); },
  },
  generator: true, toCommon: (d) => TR.toCommon(d), fromCommon: (c, base) => TR.fromCommon(c, base),
};
const multiObj = {
  key: 'multi', mainlib: false, page: 'Multi', icon: '▤', label: 'Multi', size: MSIZE, autoLoad: true, init: initMulti, params: M_PARAMS, cols: 3,
  sections: [{ key: 'parts', label: 'Parts' }, { key: 'voices', label: 'Voicecards' }, { key: 'clock', label: 'Clock' }, { key: 'knobs', label: 'Knobs' }, ...range(PARTS).map((i) => ({ key: `part${i}`, label: partNote(i) }))],
  layout: [...groupsOf(M_PARAMS), 'Reserved'].map((group) => ({ group })),
  multi: { tab: 'parts', label: 'Parts', count: PARTS, section: (i) => `part${i}`, partLabel: partNote, columns: [{ label: 'MIDI channel', params: ['Channel'], role: 'channel' }, { label: 'Lowest key', params: ['Lowest key'] }, { label: 'Highest key', params: ['Highest key'] }], on: (i, d) => !!d[4 * i + 3], channels: range(16, 1).map((c) => [c, `Channel ${c}`]), note: 'A part without a voicecard is silent: see the section Voicecards.' },
  groupInfo: { Voicecards: { note: 'Each voicecard plays for one part.' }, Clock: { note: 'For the arpeggios, the sequences and the LFOs that follow the tempo.' }, ...Object.fromEntries(range(8).map((i) => [`Knob ${i + 1}`, { note: 'On the performance page of the unit.' }])) },
  note: 'Each change goes to the unit at once and stops the notes that sound. To keep the multi as the start of the unit: library page (8th switch), more, ini, yes.',
  request: () => M.askAll(), fetch: async (api) => (await readAll(api)).multi, match: (raw) => kindOf(raw) === 0x04, decode: (raw) => dataOf(raw),
  sendAll: { label: 'Send the multi', title: 'Channels, keys, voicecards, clock and knobs (used at once, not stored). The sounds of the parts stay', memory: false, build: (d) => sendMulti(null, null, d) },
  toSyx: (d) => M.multi(d), fromSyx: (msgs) => { const m = msgs.find((x) => kindOf(x) === 0x04); return m ? dataOf(m) : null; }, receive: (raw) => (kindOf(raw) === 0x04 ? dataOf(raw) : null),
  actions: [
    { label: 'Save as a card file', title: 'Reads the multi and the six sounds from the unit and saves a .MUL file for its memory card', needs: 'sysex', run: (api) => saveCard(api, 'MUL', 'Multi', async (name) => multiFile(await readAll(api), name)) },
    { label: 'Send a card file', title: 'Sends the multi and the six sounds of a .MUL file (played at once, not stored)', needs: 'sysex', sends: true, run: async (api) => {
      const f = await openCard('.mul'); if (!f) return false;
      if (f.type !== 'MUL') throw new Error('This file holds no multi.');
      const ms = cardMsgs(f); if (!(await beforeWrite(api, ms))) return false;
      for (const m of ms) await api.g.client.send(m);
      api.setData(f.objects.find((x) => x[0] === 4)[2]); api.g.emit?.('refresh');
      return true;
    } },
    putBack,
  ],
  slots: { label: 'Multis on the card', banks: cardBanks, count: PER_BANK, slotLabel: slotText, writable: () => false, recall: (bank, i) => load(0, CARD_BANKS + bank - 1, i), note: 'Play loads the multi and its six sounds from the memory card. Then press Get from device on the pages.' },
};
const globalObj = {
  key: 'global', mainlib: false, page: 'Settings', icon: '⚙', label: 'Settings', size: GSIZE, autoLoad: true, init: initSettings, cols: 3, params: G_PARAMS,
  layout: [...groupsOf(G_PARAMS), 'Reserved'].map((group) => ({ group })),
  warning: () => (unit.known ? null : 'The settings are not read yet, or the unit has another system than the one this page knows. Set them on the unit.'),
  note: 'Read from the memory of the system by messages that are not in the manual. A change is used at once and is gone at power off. To keep it: library page of the unit (8th switch), more, pref., exit.',
  fetch: async (api) => (await learn(api)) ?? initSettings(), match: () => false,
};

// ------------------------------------------------------------------ the definition
const LABEL = { 0x01: 'patch', 0x02: 'sequence', 0x04: 'multi', 0x05: 'part settings', 0x0f: 'memory', 0x11: 'request: patch', 0x12: 'request: sequence', 0x13: 'request: program', 0x14: 'request: multi with all parts', 0x15: 'request: part settings', 0x1f: 'request: memory' };
export const def = {
  credits: { text: 'Mutable Instruments published the source of the Ambika. We used it for reference and checking only; no code was copied. Thank you.' },
  coverage: 'Edits every value of the six programs, their sequences, the multi and the settings, and the files of the memory card, for system 1.0. Checked with its own system in an emulator, not on hardware.',
  sysex: { manufacturer: [0x00, 0x21, 0x02], model: 0x04, deviceIdDefault: 0 },
  unitSetup: [
    { name: 'inpt filter', value: '....', where: 'Library page (8th switch), more, pref., 1st knob', need: 'the editor to reach the unit. A letter means: these messages are stopped.' },
    { name: 'outp mode', value: 'controllr', where: 'Library page (8th switch), more, pref., 2nd knob. The Settings page here sets it too', need: 'the editor to follow the knobs of the unit.' },
  ],
  minGap: 5,
  // the unit hears nothing while it answers, and with a busy sound up to 150 ms longer (measured): what comes then loses bytes
  gapAfter: (m) => { const k = kindOf(m), n = answerSize(k, m[7]); return (m[0] & 0xf0) === 0xc0 ? 150 : n ? Math.ceil(n * 0.48) + (k === 0x1f ? 25 : 175) : { 0x01: 45, 0x02: 45, 0x05: 30, 0x04: 200 }[k] ?? 0; },
  recognise: (raw) => kindOf(raw) !== null, isOwn: starts, isRequest: (raw) => { const k = kindOf(raw) ?? 0; return k >= 0x11 && k <= 0x1f; },
  describe: (raw) => { const k = kindOf(raw); return k === null ? null : `${N} ${LABEL[k]}${k < 0x20 && ![0x04, 0x14, 0x0f, 0x1f].includes(k) && raw[7] ? `, part ${raw[7]}` : ''}`; },
  skipOnSend: (raw) => {
    if (!starts(raw)) return null;
    if (raw[6] === 0x0f || raw[6] === 0x1f) return 'it is a piece of the memory of the system';
    if (raw[6] < 0x11 && raw[7] > PARTS) return 'the unit has no such part, and it would write over other memory';
    if (raw[6] === 0x03) return 'the unit does not take it';
    return null;
  },
  simulate: simulator, beforeWrite, files,
  libraryItems: (msgs) => {
    const items = [], by = new Map();
    msgs.forEach((m, i) => {
      const k = kindOf(m);
      if (k === 0x04) items.push({ key: `m${i}`, label: 'Multi: channels, keys, voicecards, clock', name: '', object: 'multi', data: dataOf(m), msgs: [Array.from(m)] });
      if (!TAKES.includes(k) || m[7] > PARTS) return;
      const open = by.get(m[7]);
      if (open && !open.some((x) => x[6] === k)) open.push(m); else { const g = [m]; by.set(m[7], g); items.push({ key: `p${i}`, group: g, part: m[7] }); }
    });
    return items.map((x) => (x.group ? { key: x.key, label: x.part ? `Program of part ${x.part}` : 'Program', name: '', object: 'program', data: programOf(x.group), msgs: x.group.map((m) => Array.from(m)) } : x));
  },
  objects: [programObj, multiObj, globalObj],
  requests: [{ label: 'Program of the part shown', bytes: () => M.askProgram(null) }, { label: 'Multi with all parts', bytes: () => M.askAll() }],
  fullDump: [{ label: 'Multi and the six programs', bytes: () => M.askAll(), accept: (raw) => [0x04, 0x01, 0x05].includes(kindOf(raw)), expect: 1 + 2 * PARTS, timeout: 3000, seconds: 1 }],
  midiNotes: ['A program change loads a program from the memory card into every part on its channel: CC 0 with 0 to 25 for the banks A to Z, then the program. CC 0 with 26 to 51: a multi.', 'All values of a program also by NRPN (CC 99, 98, 6, 38) on the channel of the part. The most used ones have a controller of their own.'],
};
export const internals = { unit, P_PARAMS, M_PARAMS, G_PARAMS, both, readAll, readProgram, readCard, scanCard, learn, listener, wholeOf, wholeMsgs, programsIn, cardMsgs, beforeWrite, initSettings, isSettings, nrpn, listeners };
export default def;
