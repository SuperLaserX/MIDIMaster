// Korg Prophecy (OS 2.0): programs, arpeggio patterns, global settings. Checked against its own program (docs/devices/korg-prophecy.md).
//
// What shapes the messages:
//   a program has an edit buffer, which can be read; single changes (41) go into it at any time, on every page of the unit;
//   patterns have none, and a single change goes to the pattern on the unit's display, which no message tells: they travel whole;
//   with Memory Protect on the unit says nothing to a store: the editor reads back what it stored;
//   a program change loads a program in play mode only: an opened program is also sent into the edit buffer.

import { korgRefusal } from './korg-refusal.js';
import { storeWatched } from '../generic/answers.js';
import { toast } from '../../core/ui/dom.js';
import { formatParam, writeParam } from '../../core/model/memmap.js';
import * as C from './korg-prophecy-codec.js';
import * as P from './korg-prophecy-params.js';
import * as T from './korg-prophecy-translate.js';
import { simulate } from './korg-prophecy-sim.js';

const { FN, SIZE, COUNT, M } = C;
const NAME = 'Prophecy';
const GLOBAL = 0, PROGRAM = 1, PATTERN = 2;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const same = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);
const two = (n) => String(n).padStart(2, '0');
const s8 = (v) => (v << 24) >> 24;
const SYSEX = 178, TRANSMIT = 188, PROTECT = 163, CHANNEL = 176;
const waitFor = (bytes) => 3000 + bytes * 0.32 * 1.6;

// ready: the port the unit was asked on; global: its settings as last read or sent; at: where the program shown came from; pattern: the
// pattern shown; put: a pattern waiting to be sent
const unit = { api: null, ready: null, global: null, at: [0, 0], pattern: P.USER, put: null, timers: {}, sentAt: 0, lsb: null, msb: null };
const ch = (ctx) => (ctx?.deviceId ?? 0) & 15;
const portOf = (api) => `${api.g.transport?.output?.name ?? ''}:${ch(api.ctx)}`;
const later = (key, run, ms) => { clearTimeout(unit.timers[key]); unit.timers[key] = setTimeout(() => Promise.resolve(run()).catch((err) => toast(err.message, 'bad', 8000)), ms); unit.timers[key]?.unref?.(); };
let before = Promise.resolve();
/** Jobs of several messages go one after the other. */
const inTurn = (run) => { const mine = before.then(run); before = mine.catch(() => {}); return mine; };

// ------------------------------------------------------------------ reading and writing
async function ask(api, bytes, ok, size) {
  unit.api = api;
  let failed = null;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await api.g.client.request(bytes, { timeout: waitFor(size), match: (_m, raw) => ok(C.parse(raw)) });
      const m = C.parse(Uint8Array.from(r.raw ?? r));
      if (m.good) return m;
      failed = new Error(`The ${NAME} sent damaged data. Try again.`);
    } catch (err) { failed = err; }
  }
  throw failed;
}
const readGlobal = async (api) => { const d = (await ask(api, M.globalReq(ch(api.ctx)), (m) => m?.fn === FN.global, 663)).global; unit.global = Uint8Array.from(d); return d; };
const readEdit = async (api) => (await ask(api, M.editReq(ch(api.ctx)), (m) => m?.fn === FN.edit, 619)).program;
const readProgram = async (api, b, i) => (await ask(api, M.programReq(ch(api.ctx), b, i), (m) => m?.fn === FN.program && m.head[0] === b && m.head[1] === i, 622)).data;
const readPattern = async (api, i) => (await ask(api, M.patternReq(ch(api.ctx), i), (m) => m?.fn === FN.pattern && m.head[0] === i, 155)).data;
const change = (ctx, group, no, v) => M.change(ch(ctx), group, no, v);

/** Once a connection: the settings are read, and the unit is told to send what is changed on its panel (off in a new one). */
async function ready(api) {
  unit.api = api;
  if (unit.ready === portOf(api)) return;
  const d = await readGlobal(api);
  if (!(d[SYSEX] & 1)) {
    api.send(change(api.ctx, GLOBAL, TRANSMIT, 1)); d[SYSEX] |= 1; unit.global[SYSEX] |= 1;
    toast(`SysEx Transmit switched on in the ${NAME} (Global): the pages follow its panel now.`, 'info', 6000);
  }
  unit.ready = portOf(api);
}
/** The page takes the unit's edit buffer once changes rest. */
const rereadProgram = () => { if (unit.api) later('edit', async () => unit.api.g.setObjectData('program', await inTurn(() => readEdit(unit.api))), 200); };
/** What must go before a store: Memory Protect off, where it is on. */
function unlock(ctx, bit) {
  if (!((unit.global?.[PROTECT] ?? 0) & (1 << bit))) return [];
  unit.global[PROTECT] &= ~(1 << bit);
  const g = unit.api?.g, d = g?.objectData?.global;
  if (d) { const x = Uint8Array.from(d); x[PROTECT] &= ~(1 << bit); g.setObjectData('global', x); }
  toast(`Memory Protect (${bit ? 'Pattern' : 'Program'}) switched off in the ${NAME}.`, 'info', 5000);
  return [change(ctx, GLOBAL, 170 + bit, 0)];
}

// ------------------------------------------------------------------ program
/** Bank select and program change for a place, by the unit's own maps; [] when they cannot reach it. */
function select(b, i, ctx) {
  const G = unit.global ?? P.initGlobal(), c = ch(ctx), pc = G[186 + 64 * b + i];
  if (!(G[179] & 2) || range(64, (n) => G[186 + 64 * b + n]).indexOf(pc) !== i) return [];
  const [lsb, msb] = [s8(G[180 + 2 * b]), s8(G[181 + 2 * b])];
  return [...(msb < 0 ? [] : [[0xb0 | c, 0, msb]]), ...(lsb < 0 ? [] : [[0xb0 | c, 32, lsb]]), [0xc0 | c, pc]].map((x) => Uint8Array.from(x));
}
const sendProgram = (d, ctx) => [M.edit(ch(ctx), d)];
const banks = C.BANKS.map((t, b) => [b, `Bank ${t}`]);
const refused = (m) => { if (m?.fn === FN.writeError && !storeWatched()) toast(`The ${NAME} could not store it.`, 'warn', 6000); };
const firstOf = (key, size) => (msgs) => { for (const r of msgs) { const m = C.parse(r); if (!m?.good) continue; const d = key === 'global' ? m.global : (m[key] ?? m[`${key}s`]?.[0]?.d); if (d?.length === size) return Uint8Array.from(d); } return null; };
const LETTERS = 'Letters, digits, spaces and punctuation';

// every card in its order; the knob assignments with a row for each knob
const peCard = (e) => ({ group: `PE${e + 1}`, wide: true, rows: [{ label: '', keys: [`pe${e}On`] }, ...range(5, (k) => ({ label: `Knob ${k + 1}`, keys: ['To', 'L', 'R', 'C'].map((x) => `pe${e}k${k}${x}`) }))] });
const groupsOf = (params) => [...new Set(params.filter((p) => !p.hidden).map((p) => p.group))];
const programLayout = groupsOf(P.PROGRAM).filter((g) => g !== 'Filter 2').flatMap((g) => (g === 'Filter 1' ? [g, 'Filter 2'] : [g])).map((group) => (/^PE\d$/.test(group) ? peCard(Number(group[2]) - 1) : { group }));
/** The graph of an envelope with four times; the unit has no sustain level for the pitch and no release level for the amp. */
const stages = (id, bipolar, { sustain, release } = {}) => {
  const at = (n) => `v${id}_${n}`, r = sustain === undefined ? 7 : 6;
  return { envelope: { times: [at(1), at(3), at(5), at(r)], levels: [at(2), at(4), sustain ?? at(6), release ?? at(r + 1)], start: at(0), sustain: 2, bipolar } };
};
const programObj = {
  key: 'program', page: 'Program', label: 'Program', icon: '◆', size: SIZE.program, cols: 3, autoLoad: true, params: P.PROGRAM, sections: P.PROGRAM_SECTIONS, init: () => P.initProgram(), layout: programLayout,
  note: 'Changes play at once; Store keeps them.',
  groupInfo: {
    'Pitch EG': stages(0x1e, true, { sustain: 0 }), 'Amp EG': stages(0x26, false, { release: 0 }), ...Object.fromEntries(range(4, (e) => [`EG ${e + 1}`, stages(0x29 + e, true)])),
    ...Object.fromEntries(['Amp EG', ...range(4, (e) => `EG ${e + 1}`)].map((e) => [`${e}: Keyboard Track`, { envelope: false }])), // amounts, no shape of their own
    PE1: { note: 'With PE1 active, the five knobs move these parameters between Left and Right (% of their range).' },
    'Knob Positions': { note: 'Where the knobs stand; stored with the program.' },
    Wheels: { note: 'What each wheel sends: select the same source where it should act.' },
  },
  emptySection: (s) => (s === 'osc2' ? 'The selected oscillator set has one oscillator.' : null),
  generator: { exclude: ['Category', 'Knob Positions'] },
  name: (d) => C.text(d), setName: (d, n) => C.putText(d, n), nameField: { length: 16, get: (d) => C.text(d), set: (d, t) => C.putText(d, t), help: LETTERS, send: sendProgram },
  fetch: (api) => inTurn(async () => { await ready(api); return readEdit(api); }),
  sendParam: (p, v, d, ctx) => {
    if (p.group === 'Knob Positions' && d[524] & 15) rereadProgram(); // in play mode the unit moves the parameters of the knob
    // the unit's knobs take another assignment only with a whole program: it follows once the changes rest
    if (p.knob !== undefined && unit.api) later('knobs', () => { const g = unit.api.g; if (g.objectData.program) unit.api.send(sendProgram(g.objectData.program, unit.api.ctx)); }, 300);
    return p.key === P.SET_KEY ? sendProgram(d, ctx) : p.no ? [change(ctx, PROGRAM, p.no, v)] : [];
  },
  sendAll: { label: 'Send', title: 'Send the whole program to the edit buffer; nothing is stored', build: sendProgram },
  toSyx: (d, ctx) => M.edit(ch(ctx), d), fromSyx: firstOf('program', SIZE.program),
  receive: (raw, d) => {
    const m = C.parse(raw);
    refused(m);
    if (m?.fn === FN.edit && m.good) return Uint8Array.from(m.program);
    if (m?.group !== PROGRAM) return null;
    // another oscillator set: the unit has loaded values of its own
    if (m.no === P.SET_NO) { rereadProgram(); return null; }
    if (m.no >= 1 && m.no <= 16) { const x = Uint8Array.from(d); x[m.no - 1] = m.value; return x; }
    const p = P.PROGRAM.find((x) => x.no === m.no);
    if (!p) return null;
    const out = Uint8Array.from(d);
    writeParam(out, p, P.fromByte(p, m.value));
    return out;
  },
  actions: [{ label: 'Init', title: 'A plain program; nothing is stored', run: (api) => { const d = P.initProgram(); api.setData(d); api.send(sendProgram(d, api.ctx)); } }],
  slots: {
    label: 'Programs', banks, count: COUNT.programs, slotLabel: (b, i) => `${C.BANKS[b]}${two(i)}`, name: (d) => C.text(d), writable: () => true,
    scanBank: (api, b, onName) => inTurn(async () => { await ready(api); (await ask(api, M.bankReq(ch(api.ctx), b), (m) => m?.fn === FN.program && m.programs?.length === 64 && m.programs[0].bank === b, 39141)).programs.forEach((x) => onName(x.n, C.text(x.d))); }),
    recall: (b, i, ctx) => { unit.at = [b, i]; return select(b, i, ctx); },
    fetch: (api, b, i) => inTurn(async () => { await ready(api); const d = await readProgram(api, b, i); unit.at = [b, i]; api.send([...select(b, i, api.ctx), M.edit(ch(api.ctx), d)]); return d; }),
    store: (b, i, ctx, d) => { unit.at = [b, i]; return [...unlock(ctx, 0), M.edit(ch(ctx), d), M.store(ch(ctx), b, i)]; },
    stored: (api, b, i, d) => inTurn(async () => same(await readProgram(api, b, i), d)),
  },
  toCommon: T.programToCommon, fromCommon: T.programFromCommon,
};

// ------------------------------------------------------------------ arpeggio patterns
const withKind = (d, n) => { const x = Uint8Array.from(d); x[P.KIND_AT] = Math.min(n, P.USER); return x; };
const PATTERN_GAP = 200; // 50 ms on the wire, 100 ms in the unit
/** The pattern as it is now; while one follows another quickly only the last goes out. */
function sendPattern(d, ctx) {
  if (unit.api && !unit.api.g.loadedKeys?.has('pattern')) { toast('Open a pattern first: it is sent whole.', 'warn', 5000); return []; }
  const n = unit.pattern, wait = unit.sentAt + PATTERN_GAP - Date.now();
  if (wait > 0 && unit.api) { unit.put = [n, d, ctx]; later('pattern', () => { const [k, x, c] = unit.put ?? []; unit.put = null; if (x) { unit.sentAt = Date.now(); unit.api.send(M.pattern(ch(c), k, withKind(x, k))); } }, wait); return []; }
  unit.sentAt = Date.now(); unit.put = null;
  return [...unlock(ctx, 1), M.pattern(ch(ctx), n, withKind(d, n))];
}
const patternObj = {
  key: 'pattern', page: 'Arpeggio patterns', label: 'Arpeggio pattern', icon: '⋰', size: SIZE.pattern, cols: 3, autoLoad: true, params: P.PATTERN, init: () => P.initPattern(unit.pattern), noName: true,
  note: 'Changes go into the unit\'s memory at once.',
  groupInfo: {
    Steps: {
      wide: true, note: 'Tone: which of the held keys plays, 1 the first (LOOP: back to step 1). Velocity 1-127 and Gate (% of the step) count with both set to STEP above. Offset moves the note by % of a step.',
      steps: { lanes: { Tone: 'Tone', Velocity: 'Velocity', Gate: 'Gate %', Offset: 'Offset %' }, end: (d) => P.patternLength(d) },
    },
    Pattern: { note: 'UP to RAND have no steps of their own: only PAT1 to PAT5 do.' },
  },
  name: () => P.PATTERNS[unit.pattern],
  fetch: (api) => inTurn(async () => { await ready(api); return readPattern(api, unit.pattern); }),
  sendParam: (_p, _v, d, ctx) => sendPattern(d, ctx),
  sendAll: { memory: true, label: 'Send', title: 'Replace the pattern in the unit', build: (d, ctx) => [...unlock(ctx, 1), M.pattern(ch(ctx), unit.pattern, withKind(d, unit.pattern))] },
  toSyx: (d, ctx) => M.pattern(ch(ctx), unit.pattern, withKind(d, unit.pattern)), fromSyx: firstOf('pattern', SIZE.pattern),
  receive: (raw) => {
    const m = C.parse(raw);
    // the message does not say which pattern the panel changes
    if (m?.group === PATTERN && unit.api) later('heard', async () => { const n = unit.pattern, d = await inTurn(() => readPattern(unit.api, n)); if (n === unit.pattern) unit.api.g.setObjectData('pattern', d); }, 250);
    return null;
  },
  slots: {
    label: 'Arpeggio patterns', banks: [[0, 'Patterns']], count: COUNT.patterns, slotLabel: (_b, i) => P.PATTERNS[i], name: () => P.PATTERNS[unit.pattern], names: () => [...P.PATTERNS], writable: () => true,
    fetch: (api, _b, i) => inTurn(async () => { await ready(api); const d = await readPattern(api, i); unit.pattern = i; return d; }),
    store: (_b, i, ctx, d) => { unit.pattern = i; unit.put = null; return [...unlock(ctx, 1), M.pattern(ch(ctx), i, withKind(d, i))]; },
    stored: (api, _b, i, d) => inTurn(async () => same(await readPattern(api, i), withKind(d, i))),
  },
  toCommon: T.patternToCommon, fromCommon: T.patternFromCommon,
};

// ------------------------------------------------------------------ global
const sendGlobal = (d, ctx) => { unit.global = Uint8Array.from(d); return [M.global(ch(ctx), d)]; };
const mapLayout = range(12, (i) => ({ group: P.mapGroup(i), wide: true, rows: range(2, (r) => ({ label: `${two(16 * (i & 3) + 8 * r)}-${two(16 * (i & 3) + 8 * r + 7)}`, keys: range(8, (k) => `pc${16 * i + 8 * r + k}`) })) }));
const ccLayout = [...new Set(P.CONTROLLERS.map((_, i) => P.ccGroup(i)))].map((group) => ({ group, wide: true, rows: P.CONTROLLERS.flatMap((t, i) => (P.ccGroup(i) === group ? [{ label: t, keys: ['Out', 'In', 'To', 'Ret'].map((x) => `cc${i}${x}`) }] : [])) }));
const globalLayout = groupsOf(P.GLOBAL).map((group) => [...mapLayout, ...ccLayout].find((x) => x.group === group) ?? { group, ...(/^User Scale 2/.test(group) ? { wide: true } : {}) });
const globalObj = {
  key: 'global', page: 'Global', label: 'Global', icon: '⚙', size: SIZE.global, cols: 3, autoLoad: true, mainlib: false, params: P.GLOBAL, sections: P.GLOBAL_SECTIONS, init: () => P.initGlobal(), layout: globalLayout, generator: false,
  groupInfo: {
    'User Scale 1': { note: 'Cents of each key, the same in every octave. A program selects it as USER_SCALE_1.' },
    'SysEx Filter': { note: 'Transmit lets these pages follow the panel.' },
    'Bank Select': { note: 'The numbers that select a bank; ---: not looked at.' },
    'Panel': { note: "10's Hold keeps the tens of a program number while you press the units." },
    [P.mapGroup(0)]: { note: 'The program change number that selects each program, and that the unit sends for it.' },
    [P.ccGroup(0)]: { note: 'Translation: the controller sent instead. Return: what is received also goes out.' },
  },
  fetch: (api) => inTurn(async () => { await ready(api); return readGlobal(api); }),
  sendParam: (p, v, d, ctx) => {
    if (!p.no) return [];
    unit.global = Uint8Array.from(d);
    if (p.key === 'channel') { const g = unit.api?.g; if (g) setTimeout(() => { g.deviceId = v; unit.ready = portOf(unit.api); }, 0); }
    return [change(ctx, GLOBAL, p.no, v)];
  },
  sendAll: { label: 'Send', title: 'Replace the unit\'s global settings (its channel and SysEx filter stay)', build: sendGlobal },
  toSyx: (d, ctx) => M.global(ch(ctx), d), fromSyx: firstOf('global', SIZE.global),
  receive: (raw, d) => {
    const m = C.parse(raw);
    if (m?.fn === FN.global && m.good) { unit.global = Uint8Array.from(m.global); return Uint8Array.from(m.global); }
    const p = m?.group === GLOBAL ? P.GLOBAL.find((x) => x.no === m.no) : null;
    if (!p) return null;
    const out = Uint8Array.from(d);
    writeParam(out, p, P.fromByte(p, m.value));
    unit.global = Uint8Array.from(out);
    return out;
  },
  actions: [{ label: 'Memory Protect off', title: 'Programs and patterns can be stored to again', run: async (api) => { await ready(api); const m = [0, 1].flatMap((b) => unlock(api.ctx, b)); if (m.length) api.send(m); api.toast('Memory Protect is off.', 'good'); } }],
};

// ------------------------------------------------------------------ files, dumps
const DUMPS = new Set([FN.edit, FN.program, FN.global, FN.pattern, FN.all]);
const REQUESTS = new Set([FN.editReq, FN.programReq, FN.globalReq, FN.patternReq, FN.allReq, FN.modeReq]);
const placeText = (b, n) => `${C.BANKS[b]}${two(n)}`;
function libraryItems(msgs) {
  return msgs.flatMap((r, i) => {
    const m = C.parse(r), c = m?.ch ?? 0, item = (key, label, object, data, out, name = '') => ({ key: `${i}${key}`, label, name, object, data, msgs: out });
    if (!m?.good) return [{ key: `${i}`, label: `Message ${i + 1}`, name: '', msgs: [r] }];
    if (m.program) return [item('', 'Program (edit buffer)', 'program', m.program, [r], C.text(m.program))];
    return [
      ...(m.global ? [item(':g', 'Global settings', 'global', m.global, [M.global(c, m.global)])] : []),
      ...(m.programs ?? []).map((x) => item(`:p${x.bank}.${x.n}`, `Program ${placeText(x.bank, x.n)}`, 'program', x.d, [M.program(c, x.bank, x.n, x.d)], C.text(x.d))),
      ...(m.patterns ?? []).map((x) => item(`:a${x.n}`, `Arpeggio pattern ${P.PATTERNS[x.n]}`, 'pattern', x.d, [M.pattern(c, x.n, x.d)], P.PATTERNS[x.n])),
    ];
  });
}
const LABELS = [P.GLOBAL, P.PROGRAM, P.PATTERN].map((a) => new Map(a.filter((p) => p.no).map((p) => [p.no, p])));
const TEXT = {
  [FN.editReq]: () => 'request edit buffer', [FN.programReq]: (m) => (m.head[0] & 0x20 ? 'request all programs' : m.head[0] & 0x10 ? `request bank ${C.BANKS[m.head[0] & 1]}` : `request program ${placeText(m.head[0] & 1, m.head[1])}`), [FN.globalReq]: () => 'request global settings', [FN.patternReq]: (m) => (m.head[0] & 0x10 ? 'request all patterns' : `request pattern ${P.PATTERNS[m.head[0]]}`), [FN.allReq]: () => 'request all data', [FN.modeReq]: () => 'request mode',
  [FN.edit]: (m) => `program "${C.text(m.data)}"`, [FN.program]: (m) => (m.programs?.length > 1 ? `bank ${m.programs.length > 64 ? 'A and B' : C.BANKS[m.programs[0].bank]}` : m.programs ? `program ${placeText(m.programs[0].bank, m.programs[0].n)} "${C.text(m.data)}"` : 'program'), [FN.global]: () => 'global settings', [FN.pattern]: (m) => (m.patterns?.length > 1 ? 'all patterns' : `pattern ${P.PATTERNS[m.head[0]] ?? ''}`), [FN.all]: () => 'all data', [FN.mode]: () => 'mode',
  [FN.store]: (m) => `store program ${placeText(m.head[0] & 1, m.head[1])}`, [FN.written]: () => 'stored', [FN.writeError]: () => 'not stored', [FN.ok]: () => 'received', [FN.error]: () => 'refused', [FN.format]: () => 'not understood',
};
function describe(raw) {
  const m = C.parse(raw);
  if (!m) return null;
  if (m.fn === FN.change) { const p = LABELS[m.group]?.get(m.no); return `${NAME} ${p ? `${p.group}: ${p.label}` : `change ${m.group} ${m.no}`} = ${p ? formatParam(p, P.fromByte(p, m.value)) : m.value}`; }
  return `${NAME} ${TEXT[m.fn]?.(m) ?? 'message'}`;
}
/** The unit has told a program change on its panel: the place of the program that follows. */
function hear(raw) {
  const G = unit.global;
  if (!G || raw[0] === 0xf0 || (raw[0] & 15) !== G[CHANNEL]) return null;
  if ((raw[0] & 0xf0) === 0xb0) { if (raw[1] === 0) unit.msb = raw[2]; if (raw[1] === 32) unit.lsb = raw[2]; } else if ((raw[0] & 0xf0) === 0xc0) {
    const b = [0, 1].find((x) => [[180, unit.lsb], [181, unit.msb]].every(([at, v]) => s8(G[at + 2 * x]) < 0 || v === null || G[at + 2 * x] === v)), i = range(64, (n) => G[186 + 64 * (b ?? 0) + n]).indexOf(raw[1]);
    if (b !== undefined && i >= 0) unit.at = [b, i];
  }
  return null;
}
const step = (label, bytes, ok, size, more) => ({ entry: label, label, group: label, bytes: (ctx) => bytes(ch(ctx)), accept: (raw) => { const m = C.parse(raw); return !!m?.good && ok(m); }, expect: 1, retry: 2, timeout: waitFor(size), seconds: Math.max(0.1, size * 0.00032), ...more });
const request = (label, make) => ({ label, bytes: (ctx) => make(ch(ctx)) });
const isMsg = (raw) => !!C.parse(raw);

export default {
  unitSetup: [{ name: 'SysEX Filter: Receive', value: 'ENABLE', where: 'Global mode, page GLB-15 [SysEX Filter]', need: 'everything this editor reads and sends.', required: true, more: 'On in a new unit.' }],
  coverage: 'Edits every program of banks A and B, the ten arpeggio patterns, both user scales and all global settings; reads, stores and dumps them. Programs on a card: select them on the unit first. Checked with its own OS in an emulator, not on hardware.',
  // measured in its program: a dump keeps it busy with its display, and what follows waits; Memory Protect off needs time before a store
  gapAfter: (b) => { const m = C.parse(b); return !m ? 0 : m.fn === FN.store ? 350 : m.fn === FN.global || m.fn === FN.all || (m.group === GLOBAL && (m.no === 170 || m.no === 171)) ? 500 : m.fn === FN.pattern ? 120 : DUMPS.has(m.fn) ? 250 : 0; },
  parse: hear, simulate,
  sysex: { manufacturer: [0x42], model: C.MODEL_ID, deviceIdDefault: 0 },
  unitName: NAME, describe, refusal: korgRefusal((raw) => C.parse(raw)?.fn), recognise: isMsg, isOwn: isMsg, isRequest: (raw) => REQUESTS.has(C.parse(raw)?.fn), identity: C.identity, libraryItems,
  awaitOnSend: (b) => {
    const fn = C.parse(b)?.fn;
    if (!DUMPS.has(fn) && fn !== FN.store) return null;
    const good = fn === FN.store ? FN.written : FN.ok;
    return { timeout: 3000 + b.length * 0.5, answer: (raw) => [good, FN.error, FN.writeError, FN.format].includes(C.parse(raw)?.fn), ok: (raw) => C.parse(raw)?.fn === good };
  },
  objects: [programObj, patternObj, globalObj],
  requests: [request('Edit buffer', M.editReq), request('Global settings', M.globalReq), request('Arpeggio patterns', M.patternsReq), request('Programs A', (c) => M.bankReq(c, 0)), request('Programs B', (c) => M.bankReq(c, 1)), request('All data', M.allReq)],
  fullDump: [
    step('Global settings', M.globalReq, (m) => m.fn === FN.global, 663), step('Arpeggio patterns', M.patternsReq, (m) => m.patterns?.length === 10 && m.fn === FN.pattern, 1471),
    ...C.BANKS.map((t, b) => step(`Programs ${t}`, (c) => M.bankReq(c, b), (m) => m.programs?.length === 64 && m.programs[0].bank === b, 39141)),
  ],
  _unit: unit,
};
