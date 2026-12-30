// Korg phase8 (1.3): eight struck bars, each with Velocity, Envelope and an echo (Shift); two variations of eight steps, motion for
// every knob, eight programs. Everything is from its own program, run in an emulator, with the names of its manual
// (docs/devices/korg-phase8.md, tests/korg-phase8*).
import * as D from './korg-phase8-data.js';
import { simulate } from './korg-phase8-sim.js';
import { toolsOf } from './korg-phase8-tools.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { formatParam } from '../../core/model/memmap.js';
import { toast } from '../../core/ui/dom.js';

const { NAME, M, is, fnOf, numberOf, upTo, VOICES, PROGRAMS, LANES } = D, TAKEN = 0x23, BAD = [0x24, 0x26], DUMPS = [0x40, 0x4c, 0x51], READ = ['sysex', 'reply'], CAN = ['sysex', 'cc', 'notes', 'program', 'reply'];
const same = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]), label = (n) => String(n + 1), clientOf = (api) => api.g?.client ?? api.client;

/** One message and the unit's answer. */
async function ask(api, bytes, want, timeout = 12000, opts = {}) {
  let r;
  try { r = await clientOf(api).request(bytes, { match: (_m, raw) => is(want, ...BAD)(raw), timeout, ...opts }); } catch (err) {
    if (/No reply/.test(err?.message ?? '')) throw new Error(`The ${NAME} did not answer. Check its MIDI channel and both MIDI connections.`);
    throw err;
  }
  if (r?.superseded) return null; const raw = Uint8Array.from(r.raw ?? r); if (fnOf(raw) === want) return raw;
  throw new Error(`The ${NAME} did not take the message.`);
}
const read = async (api, bytes, want) => { const d = D.dump(await ask(api, bytes, want)); if (!d) throw new Error(want === 0x4c ? 'This memory holds no program.' : `The answer of the ${NAME} was damaged. Read it again.`); return d; };
const readEdit = (api) => read(api, M.askEdit(api.ctx), 0x40), readProgram = (api, n) => read(api, M.askProgram(api.ctx, n), 0x4c);

// ------------------------------------------------------------------ a copy of what a store replaces (def.beforeWrite)
const kept = new WeakMap(), storesIn = (msgs) => [...new Set(msgs.filter(is(0x4c)).map(numberOf))];
async function beforeWrite(api, msgs, { dumpAsked = false } = {}) {
  const key = api.g.loadedKeys ?? api.g, done = kept.get(key) ?? new Set(), list = storesIn(msgs).filter((n) => !done.has(n)), got = []; kept.set(key, done);
  if (!list.length || dumpAsked && list.length === PROGRAMS) return true;
  try {
    for (const [k, n] of list.entries()) { api.g.setBusy?.(1, `Copying program ${label(n)} first: ${k + 1} of ${list.length}`); got.push([n, await readProgram(api, n)]); }
  } catch (err) {
    api.g.setBusy?.(0); if (err?.cancelled) throw err; if (!(await api.confirm('Store without a copy?', `${err.message} What is in the memory will be lost.`, 'Store without a copy'))) return false;
  } finally { api.g.setBusy?.(0); }
  if (!got.length || !api.g.host?.library?.put) return true;
  await api.g.host.library.put({ device: api.g.entry.id, name: `Backup of program${got.length > 1 ? 's' : ''} ${got.map(([n]) => label(n)).join(', ')} before a store`, bytes: new Uint8Array(got.flatMap(([n, d]) => [...M.store(api.ctx, n, d)])), kind: 'sysex', notes: `${NAME}, ${new Date().toLocaleString()}: what the unit held before it was replaced. Send it to put it back.` });
  got.forEach(([n]) => done.add(n)); api.g.emit?.('library'); return true;
}

// ------------------------------------------------------------------ the program
const programOf = (api) => api.g.objectData?.program ?? D.initProgram();
/** A changed program into the page, and to the unit as the one being played. */
function put(api, d, what = 'Program') {
  api.g.setObjectData('program', d);
  if (api.g.connected !== false) ask(api, M.edit(api.ctx, d), TAKEN, 12000, { key: 'program:all' }).catch((err) => { if (!err?.cancelled) api.g.error?.(err, what); });
}
const TOOLS = toolsOf(put);
const whole = (ctx, d) => Object.assign([M.edit(ctx, d)], { sendKey: 'program:all' }), FAMILY = 'korg-phase8'; // only the latest waits in the queue
const PARAMS = D.programParams(), motions = LANES.map((l) => [l, l.voice === undefined ? `${l.label} Motion` : `${l.label} Motion ${l.voice + 1}`]);
const toCommon = (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: `${NAME} program, ${D.programWord(d)}`, extra: { family: FAMILY, program: toBase64(d), match: hashBytes(d) } });
function fromCommon(c, was) {
  const r = emptyReport(), mine = c?.extra?.family === FAMILY && c.extra.program ? fromBase64(c.extra.program) : null; if (D.isProgram(mine)) { r.mapped.push('the whole program'); return { data: mine, report: r, choices: [] }; }
  r.dropped.push('a pattern of another unit'); return { data: Uint8Array.from(D.isProgram(was) ? was : D.initProgram()), report: tidy(r), choices: [] };
}
const program = {
  key: 'program', page: 'Program', icon: '◆', label: 'Program', size: D.SIZE, cols: 3, init: D.initProgram, params: PARAMS, name: () => '', autoLoad: true, needs: READ,
  sections: [{ key: 'main', label: 'All voices' }, ...upTo(VOICES).map((v) => ({ key: `v${v}`, label: `Voice ${v + 1}` })), { key: 'motion', label: 'Motion' }],
  layout: [...['Modulation', 'Level', 'Timing', 'Mute', 'Quantize A', 'Quantize B'].map((group) => ({ group })), { group: 'Skip', wide: true }, ...upTo(VOICES).flatMap((v) => [{ group: `Voice ${v + 1}` }, { group: `Envelope Motion ${v + 1}`, wide: true }, { group: `Velocity Motion ${v + 1}`, wide: true }]), ...motions.filter(([l]) => l.voice === undefined).map(([, group]) => ({ group, wide: true }))],
  groupInfo: {
    Skip: { wide: true, pattern: D.activeGrid, note: 'The voice jumps over a skipped step, so its sequence is shorter. For variations A and B.' },
    ...Object.fromEntries(motions.map(([l, g]) => [g, { wide: true, pattern: D.motionGrid(l.key, l.label), note: 'Eight steps, four values each. A change here replaces the finer movement of that quarter step.' }])),
  },
  note: `The program being played on the ${NAME}. Knobs are heard at once. Any other change sends the whole program: 6 seconds on a MIDI cable, less over USB. Store keeps it.`,
  fetch: readEdit,
  sendParam: (p, _v, d, ctx) => (p.cc && !(p.key === 'shift' && !d[D.AT.SHIFT_LANE + 1]) ? M.cc(ctx, p.cc, d[p.offset]) : whole(ctx, d)),
  sendAll: { label: `Send to the ${NAME}`, title: 'Send the whole program as the one being played (not stored)', memory: false, build: (d, ctx) => whole(ctx, d) },
  toSyx: (d, ctx) => M.edit(ctx, d), fromSyx: (msgs) => { const m = msgs.find(is(0x40, 0x4c)); return m ? D.dump(m) : null; },
  receive: (raw, d, ctx) => {
    if ((raw[0] & 0xf0) === 0xc0 && (raw[0] & 15) === D.chOf(ctx)) { ctx?.loaded?.delete?.('program'); return null; } // another program was loaded there
    if (fnOf(raw) === 0x40) return D.dump(raw); if (!d || raw[0] !== (0xb0 | D.chOf(ctx))) return null;
    const e = D.takeCC(d, raw[1], raw[2]); return e && !same(e, d) ? e : null;
  },
  actions: [{ label: 'Init', title: 'A program without steps (not sent until you change something or select Send)', run: (api) => api.setData(D.initProgram()) }, ...TOOLS.actions],
  slots: {
    label: 'Programs', banks: [[0, 'Programs']], count: PROGRAMS, slotLabel: (_b, i) => label(i), name: D.programWord, needs: READ, storeNeeds: READ,
    // not a program change: once a program was read over MIDI, version 1.3 answers it with another dump and loads nothing
    play: async (api, _b, i) => { const d = await readProgram(api, i); await ask(api, M.edit(api.ctx, d), TAKEN); api.g.setObjectData('program', d, { fromUnit: true }); },
    fetch: (api, _b, i) => readProgram(api, i),
    scanNote: () => 'Reads all eight programs: about 50 seconds on a MIDI cable, less over USB.',
    scanBank: async (api, _b, onName) => { for (const i of upTo(PROGRAMS)) onName(i, D.programWord(await readProgram(api, i))); },
    store: (_b, i, ctx, d) => Object.assign([M.store(ctx, i, d)], { sendKey: null }),
  },
  toCommon, fromCommon,
};
// ------------------------------------------------------------------ what no program keeps
const live = {
  key: 'live', page: 'Live', icon: '▦', label: 'Live', size: 1, cols: 2, needs: 'cc', init: () => Uint8Array.of(64), name: () => '', mainlib: false, toSyx: null,
  params: [{ key: 'tempo', label: 'Tempo', group: 'Live', offset: 0, size: 1, min: 0, max: 127, cc: 31, format: (v) => `${Math.round(D.bpm(v))} BPM`, help: 'Its own tempo, while no other clock is present. With Tempo Range Slow (Global): 20 to 180 BPM.' }],
  note: `No program keeps this, and the ${NAME} cannot say where its knob stands.`,
  sendParam: (_p, _v, d, ctx) => M.cc(ctx, 31, d[0]), sendAll: { label: 'Send', title: 'Send this setting', memory: false, build: (d, ctx) => [M.cc(ctx, 31, d[0])] },
  receive: (raw, d, ctx) => (raw[0] === (0xb0 | D.chOf(ctx)) && raw[1] === 31 && raw[2] !== d?.[0] ? Uint8Array.of(raw[2]) : null),
  actions: [{ label: 'Silence', title: 'All voices off', run: (api) => api.send(M.cc(api.ctx, 120, 0)) }],
};
const global = {
  key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: D.GLOBAL, init: D.initGlobal, autoLoad: true, notLive: true, params: D.GLOBAL_PARAMS, cols: 2, name: () => '', mainlib: false, needs: READ,
  layout: ['MIDI', 'Clock', 'Unit'].map((group) => ({ group })), note: `Send stores these settings in the ${NAME} at once.`,
  fetch: (api) => read(api, M.askGlobal(api.ctx), 0x51),
  sendAll: { label: `Send to the ${NAME}`, title: 'Send the global settings: the unit stores them at once', memory: true, build: (d, ctx) => [M.global(ctx, d)] },
  toSyx: (d, ctx) => M.global(ctx, d), fromSyx: (msgs) => { const m = msgs.find(is(0x51)); return m ? D.dump(m) : null; }, receive: (raw) => (fnOf(raw) === 0x51 ? D.dump(raw) : null),
};

// ------------------------------------------------------------------ the page Pattern: both variations of the program being played
let said = '';
function keep(api, bank, i, p) {
  const r = D.fromModel(p, programOf(api), i), text = [r.more ? `${r.more} hits left out: a step has room for four.` : '', r.other ? `${r.other} notes left out: the ${NAME} has eight voices.` : ''].filter(Boolean).join(' ');
  if (text && text !== said && typeof document !== 'undefined') toast(text, 'warn', 5000); said = text;
  if (!same(r.data, programOf(api))) put(api, r.data, 'Pattern');
}
const groove = {
  pages: ['pattern'], ppq: 2 * D.TICKS, noteOctave: -1, kits: () => D.KIT, kitsLocal: true, parts: [{ key: 'voices', label: 'Voices', kind: 'drum', channel: 0, kit: 'voices' }],
  patterns: {
    label: 'Pattern', banks: [['E', 'Being played']], count: () => 2, slotLabel: (_b, i) => `Variation ${D.VARIATIONS[i]}`, empty: () => D.toModel(D.initProgram(), 0),
    autoRead: 'groove-read', autoKey: () => 'program', unread: (api) => !api.g.loadedKeys?.has('program'),
    open: (api, _b, i) => D.toModel(programOf(api), i),
    read: async (api, _b, i) => { api.g.setObjectData('program', await readEdit(api), { fromUnit: true }); return D.toModel(programOf(api), i); },
    keep, write: async (api, bank, i, p) => { keep(api, bank, i, p); return []; }, itemKey: (_b, i) => `pattern:${i}`, writable: () => true,
    grids: [[D.TICKS, '1/8 (step)'], [D.TICKS / 2, '1/16'], [D.TICKS / 4, '1/32']], lengths: () => [[D.LENGTH, '8 steps']], lengthTicks: true, window: { bars: 1 }, limits: { grid: 1, velocity: [127, 127], maxGate: D.LENGTH - 1 },
    getTitle: () => `Read the program being played on the ${NAME}`,
    note: () => `Every change goes to the ${NAME} at once: 6 seconds on a MIDI cable, less over USB. Store keeps it (Program).`,
  },
  transport: { tempo: { min: 20, max: 300, step: 0.1 }, clock: 'send', start: () => [[0xfa]], stop: () => [[0xfc]], cont: () => [[0xfb]], unitNote: `The ${NAME} plays the variation selected with its A-B switch.` },
};

// ------------------------------------------------------------------ texts, files, complete dump
const WORDS = { 0x10: 'request the program being played', 0x0e: 'request the global settings', 0x40: 'program being played', 0x51: 'global settings', 0x23: 'taken', 0x24: 'refused', 0x26: 'message not understood' }, PARAM = new Map(PARAMS.filter((p) => p.cc).map((p) => [p.cc, p]));
function describe(b) {
  if (!b?.length) return null;
  if ((b[0] & 0xf0) === 0xb0) { const p = PARAM.get(b[1]), l = D.BY_CC.get(b[1]); return b[1] === 31 ? `${NAME} Tempo: ${b[2]}` : l ? `${NAME} ${l.voice === undefined ? '' : `voice ${l.voice + 1} `}${l.label}: ${p.options ? p.options[p.get({ [p.offset]: b[2] })][1] : formatParam(p, b[2])}` : null; }
  const fn = fnOf(b); if (fn === null) return null; if (DUMPS.includes(fn) && !D.dump(b)) return `${NAME} ${WORDS[fn] ?? 'program'}, damaged`;
  return `${NAME} ${fn === 0x1c ? `request program ${label(numberOf(b))}` : fn === 0x4c ? `program ${label(numberOf(b))}` : WORDS[fn] ?? `message ${fn.toString(16).toUpperCase()}h`}`;
}
const USB = /phase ?8/i, MENU = 'hold RECORD while you switch it on, MOD TYPE in the middle';
export default {
  simulate, deviceId: false, sds: false, deviceIds: ['korg-phase8'],
  sysex: { manufacturer: [0x42], model: [0, 1, D.PRODUCT] },
  identity: (r) => r?.[1] === 0x7e && r[3] === 6 && r[4] === 2 && r[5] === 0x42 && r[6] === D.PRODUCT && r[7] === 1, describeIdentity: (r) => (r?.[5] === 0x42 && r[6] === D.PRODUCT && r[7] === 1 ? NAME : null),
  coverage: `Edits the eight voices, modulation, motion and both variations of the ${NAME}, reads and stores its eight programs, and sets its global settings.`,
  unitSetup: [
    { name: 'MIDI channel', value: 'the channel selected here', where: 'hold QUANTIZE while you switch it on, turn SHIFT, then START', need: 'everything this editor sends and reads.', required: true, more: 'The upper lights are channels 1 to 8, the lower lights 9 to 16.' },
    { name: 'MIDI CC RX', value: 'On', where: `${MENU}, key 5`, need: 'the knobs of this editor.', required: true, more: 'On from the factory. Also on the Global page.' },
    { name: 'MIDI CC TX', value: 'On', where: `${MENU}, key 6`, need: 'following the knobs of the unit.', more: 'On from the factory. Also on the Global page.' },
    { name: 'MIDI Route', value: 'USB+MIDI', where: `${MENU}, key 2`, need: 'use over the MIDI sockets.', more: 'With USB the sockets are off.' },
  ],
  link: ({ output = '', input = '' } = {}) => (USB.test(output) || USB.test(input) ? { key: 'usb', label: `USB (${output || input})`, short: 'USB', can: CAN, note: 'Everything works over USB, and fast.' } : { key: 'din', label: `MIDI ("${output}")`, short: 'MIDI', can: CAN, note: 'Everything works. A whole program takes 6 seconds each way.' }),
  ports: { output: USB, input: USB }, isOwn: D.isOwn, recognise: (raw) => fnOf(raw) !== null, isRequest: is(0x10, 0x1c, 0x0e), describe,
  gapAfter: (raw) => ({ 0x40: 40, 0x4c: 100, 0x51: 60 }[fnOf(raw)] ?? 0),
  awaitOnSend: (raw) => (DUMPS.includes(fnOf(raw)) ? { answer: is(TAKEN, ...BAD), ok: is(TAKEN), timeout: 12000 } : null),
  // 60 opens its hardware tests, and a program number above 8 would write into other parts of its memory: neither ever goes out
  skipOnSend: (b) => {
    if (b[0] !== 0xf0 || (b[1] === 0x7e && b[3] === 6)) return null; const fn = fnOf(b); if (fn === null) return `not a message of the ${NAME}`;
    if (fn === 0x10 || fn === 0x0e) return null; if (fn === 0x1c) return numberOf(b) < PROGRAMS ? null : 'program outside the memory';
    if (!DUMPS.includes(fn)) return 'message this editor does not send'; if (!D.dump(b)) return 'damaged dump'; return fn === 0x4c && numberOf(b) >= PROGRAMS ? 'program outside the memory' : null;
  },
  rewriteOnSend: (raw, ctx) => { if (!DUMPS.includes(fnOf(raw)) || (raw[2] & 15) === D.chOf(ctx)) return null; const m = Uint8Array.from(raw); m[2] = 0x30 | D.chOf(ctx); return [m]; },
  sendQuestion: (msgs) => {
    const l = storesIn(msgs).map(label), what = [l.length ? `program${l.length > 1 ? 's' : ''} ${l.join(', ')}` : '', msgs.some(is(0x51)) ? 'the global settings' : ''].filter(Boolean);
    return what.length ? { title: `Send to the ${NAME}`, text: `This replaces ${what.join(' and ')} on the ${NAME}.`, ok: 'Send', ...(l.length === PROGRAMS ? { dumpFirst: true } : {}) } : null;
  },
  beforeWrite, groove, files: TOOLS.files, objects: [program, live, global],
  libraryItems: (msgs) => msgs.flatMap((raw, k) => { const fn = fnOf(raw), data = D.dump(raw); return !data ? [] : [{ key: `m${k}`, label: fn === 0x51 ? 'Global settings' : fn === 0x4c ? `Program ${label(numberOf(raw))}` : 'Program', name: fn === 0x51 ? '' : D.programWord(data), object: fn === 0x51 ? 'global' : 'program', data, msgs: [raw] }]; }),
  requests: [...upTo(PROGRAMS).map((i) => ({ label: `Program ${label(i)}`, bytes: (ctx) => M.askProgram(ctx, i) })), { label: 'Global settings', bytes: (ctx) => M.askGlobal(ctx) }, { label: 'Program being played', bytes: (ctx) => M.askEdit(ctx) }],
  fullDumpNote: 'A program holds both variations of its pattern, with the motion.',
  fullDump: [
    ...upTo(PROGRAMS).map((i) => ({ request: `Program ${label(i)}`, entry: 'Programs', expect: 1, accept: (raw) => fnOf(raw) === 0x4c && numberOf(raw) === i, timeout: 12000, seconds: 6.2 })),
    { request: 'Global settings', entry: 'Global settings', expect: 1, accept: is(0x51), timeout: 4000, seconds: 0.1 },
  ],
  midiNotes: ['Notes 36 to 43 play voices 1 to 8, or 60 to 67 (MIDI Transpose), or the pitches of the bars (MIDI Note Assignment).', 'Program change 0 to 7: programs 1 to 8. After an editor read a program, version 1.3 answers program changes with a dump and loads nothing, until you load a program on the unit.', 'Song position, Start, Continue, Stop and clock.'],
};
export const _test = { TOOLS, program, live, global, groove, beforeWrite };
