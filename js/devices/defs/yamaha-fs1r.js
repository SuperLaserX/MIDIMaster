// Yamaha FS1R (OS 1.20): voices of eight voiced and eight unvoiced operators, performances of four parts with effects and controls, formant
// sequences and the system settings, live over MIDI (docs/devices/yamaha-fs1r.md).
import * as F from './yamaha-fs1r-format.js';
import * as D from './yamaha-fs1r-data.js';
import * as Q from './yamaha-fs1r-fseq.js';
import * as TR from './yamaha-fs1r-translate.js';
import { fs1rSimulator } from './yamaha-fs1r-sim.js';
import { drawCurves, drawEnvelope } from './yamaha-fs1r-draw.js';
import { algorithmGallery, algorithmCard, scalingGraph } from './yamaha-dx-draw.js';
import { loadObject } from '../generic/objects.js';

const number = F.pick, same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
// After a dump the FS1R answers the next request only once its display is done: about 2.9 s after the first request began.
const WAIT = 8000, FSEQ_WAIT = 16000;

// ------------------------------------------------------------------ reading
const isBlock = (a) => (raw) => raw[6] === a[0] && raw[7] === a[1] && raw[8] === a[2] && !!F.parseDump(raw);
async function read(api, a, timeout = a[0] >> 1 === 0x30 ? FSEQ_WAIT : WAIT) {
  const r = await api.g.client.request(Uint8Array.from(F.askDump(api.ctx, a)), { match: (_m, raw) => isBlock(a)(raw), timeout });
  return F.parseDump(r.raw ?? r).data;
}
const kept = (a, whole = (d) => d) => async (api, _b, i, d) => same(await read(api, a(i)), whole(d));

// ------------------------------------------------------------------ what the unit loads by itself (an effect type's settings, a chosen sound): the page reads again
const OPEN = new WeakMap(); // objectData (ctx.data) -> { g, timer }
const know = (api) => { if (api.g.objectData && !OPEN.has(api.g.objectData)) OPEN.set(api.g.objectData, { g: api.g, timer: 0 }); };
function readAgain(ctx, obj, ms) {
  const o = OPEN.get(ctx?.data);
  if (!o) return;
  clearTimeout(o.timer);
  o.timer = setTimeout(() => {
    o.g.setBusy?.(1, `Reading the ${obj.label.toLowerCase()}`);
    loadObject(o.g, obj).catch((err) => o.g.error?.(err, `Read the ${obj.label.toLowerCase()}`)).finally(() => o.g.setBusy?.(0));
  }, ms);
}

// ------------------------------------------------------------------ voice
const page = { part: 0 }; // the part whose voice the page edits
const opOn = (d) => (o) => d[F.op(o - 1) + 0x16] > 0;
const opLevel = (d, o) => d[F.op(o - 1) + 0x16] / 99;
const drawScaling = (o) => ({ data }) => { const at = F.op(o) + 0x17; return scalingGraph({ bp: data[at], ld: data[at + 1], rd: data[at + 2], lc: data[at + 3], rc: data[at + 4], bpText: (v) => F.noteName(v + 21) }); };
const operatorGroups = (o) => { const g = `Voiced operator ${o + 1}`, n = `Unvoiced operator ${o + 1}`, k = (s) => [1, 2, 3, 4].map((i) => `o${o + 1}${s}${i}`); return [
  { group: g }, { group: `${g} EG`, wide: true, rows: [{ label: 'Level', keys: k('el') }, { label: 'Time', keys: k('et') }, { label: '', keys: [`o${o + 1}ho`, `o${o + 1}es`] }] }, { group: `${g} level scaling` }, { group: `${g} frequency EG` }, { group: `${g} sensitivity` },
  { group: n }, { group: `${n} EG`, wide: true, rows: [{ label: 'Level', keys: k('ml') }, { label: 'Time', keys: k('mt') }, { label: '', keys: [`o${o + 1}nh`, `o${o + 1}ms`] }] }, { group: `${n} frequency EG` }, { group: `${n} sensitivity` },
]; };
const five = (k) => [0, 1, 2, 3, 4].map((i) => ({ label: `Set ${i + 1}`, keys: [`${k}${i}t`, `${k}${i}d`] }));
const VOICE = {
  key: 'voice', page: 'Voice', icon: '♪', label: 'Voice', size: F.VOICE_SIZE, autoLoad: true, cols: 3,
  init: F.voiceInit, fetch: (api) => { know(api); return read(api, F.addressOf.voice(page.part)); },
  target: { label: 'Part', title: 'The part of the performance whose voice this page reads and edits', options: () => [0, 1, 2, 3].map((i) => [i, `Part ${i + 1}`]), value: () => page.part, set: (v) => { page.part = Number(v); } },
  params: F.VOICE_PARAMS, sendParam: (p, v, d, ctx) => F.sendVoiceParam(p, v, d, ctx, page.part), sections: F.VOICE_SECTIONS, sectionLabel: 'Page',
  layout: [
    { group: 'Voice' }, { group: 'LFO 1' }, { group: 'LFO 2' }, { group: 'Pitch EG', wide: true, rows: [{ label: 'Level', keys: ['pl0', 'pl1', 'pl2', 'pl3', 'pl4'] }, { label: 'Time', keys: ['pt1', 'pt2', 'pt3', 'pt4'] }, { label: '', keys: ['pr', 'ps', 'pv'] }] },
    { group: 'Filter' }, { group: 'Filter EG', wide: true, rows: [{ label: 'Level', keys: ['fl1', 'fl2', 'fl3', 'fl4'] }, { label: 'Time', keys: ['ft1', 'ft2', 'ft3', 'ft4'] }, { label: '', keys: ['fd', 'fdv', 'fav', 'fts'] }] },
    { group: 'Formant control', rows: five('fo') }, { group: 'FM control', rows: five('fm') },
    ...Array.from({ length: 8 }, (_, o) => operatorGroups(o)).flat(),
  ],
  groupInfo: {
    Voice: { draw: ({ data }) => algorithmCard({ algorithms: D.ALGORITHMS, current: data[F.ALGORITHM], on: opOn(data), level: (o) => opLevel(data, o) }) },
    'Pitch EG': { envelope: false }, Filter: { note: 'Works in parts whose Filter is on.' }, 'Filter EG': { envelope: false },
    'Formant control': { note: 'What the Formant knob, and the control destination Formant, moves.' }, 'FM control': { note: 'What the FM knob, and the control destination FM, moves.' },
    ...Object.fromEntries(Array.from({ length: 8 }, (_, o) => [[`Voiced operator ${o + 1} EG`, { envelope: false, draw: drawEnvelope(o, false) }], [`Unvoiced operator ${o + 1} EG`, { envelope: false, draw: drawEnvelope(o, true) }], [`Voiced operator ${o + 1} level scaling`, { draw: drawScaling(o) }], [`Voiced operator ${o + 1} frequency EG`, { envelope: false }], [`Unvoiced operator ${o + 1} frequency EG`, { envelope: false }]]).flat()),
  },
  galleries: [algorithmGallery({ algorithms: D.ALGORITHMS, param: 'alg', on: opOn, level: opLevel, note: 'How the eight voiced operators connect: those on the output line sound, the others modulate the operator below them; the accent loop is the feedback. The unvoiced operators always sound by themselves.' })],
  name: F.voiceName, setName: F.setVoiceName, category: TR.category,
  nameField: { length: F.VOICE_NAME, label: 'Voice name', get: F.voiceName, set: F.setVoiceName, help: '10 characters: letters, digits, signs and spaces.', send: (d, ctx, before) => F.nameChanges(F.VOICE_NAME, (i) => F.voiceAddress(i, page.part))(d, ctx, before) },
  note: 'Live over MIDI, the voice of the part chosen above. Store keeps it; choosing a voice or performance on the FS1R drops what is not stored.',
  sendAll: { label: 'Send to FS1R', title: 'Send the whole voice to the part (about 0.2 s); no memory is changed', build: (d, ctx) => F.dumpMsg(ctx, F.addressOf.voice(page.part), d) },
  toSyx: (d, ctx) => F.dumpMsg(ctx, F.addressOf.voice(0), d),
  fromSyx: (msgs) => { const x = msgs.map(F.parseDump).find((m) => m?.kind === 'voice'); return x ? Uint8Array.from(x.data) : null; },
  receive: (raw, d) => {
    const x = F.parseDump(raw), m = x ? null : F.parseChange(raw);
    if (x) return x.kind === 'voice' && !x.stored && x.no === page.part ? Uint8Array.from(x.data) : null;
    return m?.kind === 'voice' && m.no === page.part ? F.applyChange(d, m) : null;
  },
  slots: {
    label: 'Voice', banks: F.VOICE_BANKS.slice(1).map((n, i) => [i, n]), count: 128, slotLabel: (_b, i) => number(i), name: F.voiceName, writable: (b) => b === 0, readable: (b) => b === 0, namesOnOpen: false,
    names: (b) => (b ? D.VOICE_NAMES[b - 1] : null),
    fetch: (api, _b, i) => read(api, F.addressOf.storedVoice(i)),
    recall: (b, i, ctx) => { readAgain(ctx, VOICE, 300); const at = F.part(page.part); return [F.change(ctx, F.perfAddress(at + 1), b + 1), F.change(ctx, F.perfAddress(at + 2), i)]; },
    store: (_b, i, ctx, d) => F.dumpMsg(ctx, F.addressOf.storedVoice(i), d), stored: kept(F.addressOf.storedVoice),
    note: (b) => (b ? 'Play puts the preset into the part and reads it from there.' : 'Play puts the voice into the part. While the FS1R keeps memory for Fseqs (System page) it has voices 001 to 064 only. A read takes about 3 s.'),
  },
  toCommon: TR.toCommon, fromCommon: TR.fromCommon,
};

// ------------------------------------------------------------------ performance
const TYPES = [F.REVERB, F.VARIATION, F.INSERTION], RELOADS = [...TYPES, F.FSEQ_PART, F.FSEQ_BANK, F.FSEQ_NO];
// the unit changes these itself: loop points without a sequence, and the parts' channel ranges so that 16 channels are enough
const ADJUSTED = [0x1a, 0x1c, 0x1e, ...[0, 1, 2, 3].flatMap((i) => [F.part(i) + 3, F.part(i) + 4])];
function sendPerf(p, v, d, ctx) {
  if (TYPES.includes(p.offset)) F.effectStart(d, p.offset);
  if (RELOADS.includes(p.offset) && (TYPES.includes(p.offset) || d[F.FSEQ_PART])) readAgain(ctx, PERFORMANCE, 500);
  if (ADJUSTED.includes(p.offset)) readAgain(ctx, PERFORMANCE, 600);
  return F.sendPerfParam(p, v, d, ctx);
}
const partGroups = (i) => ['Part', 'Sends', 'Tone', 'EG', 'Pitch', 'Range'].map((group) => ({ group, section: `part${i + 1}` }));
const matrixRows = (i) => [{ label: 'To', keys: [`c${i}t`, `c${i}d`] }, { label: 'Parts', keys: [1, 2, 3, 4].map((x) => `c${i}p${x}`) }, { label: 'From', keys: F.SOURCES.slice(0, 7).map(([n]) => `c${i}${n}`) }, { label: '', keys: F.SOURCES.slice(7).map(([n]) => `c${i}${n}`) }];
const PERFORMANCE = {
  key: 'performance', page: 'Performance', icon: '▤', label: 'Performance', size: F.PERF_SIZE, autoLoad: true, cols: 3, namesFrom: ['voice', 'fseq'],
  init: F.performanceInit, fetch: (api) => { know(api); return read(api, F.addressOf.performance()); },
  params: F.PERF_PARAMS, sendParam: sendPerf, sections: F.PERF_SECTIONS, sectionLabel: 'Page',
  layout: [{ group: 'Performance' }, ...partGroups(0).map(({ group }) => ({ group })), ...['Reverb', 'Variation', 'Insertion', 'Equalizer'].map((group) => ({ group })), ...Array.from({ length: 8 }, (_, i) => ({ group: `Control ${i + 1}`, wide: true, rows: matrixRows(i) })), { group: 'Formant sequence' }],
  groupInfo: {
    EG: { envelope: false }, Reverb: { note: 'A new type brings its own settings; the page reads them from the FS1R.' },
    Equalizer: { eq: { bands: [{ type: 'lowshelf', freq: 'eqb5', gain: 'eqb4', q: 'eqb6' }, { type: 'peak', freq: 'eqb9', gain: 'eqb8', q: 'eqba' }, { type: 'highshelf', freq: 'eqbc', gain: 'eqbb', q: 'eqbd' }], range: 12 } },
    'Formant sequence': { note: 'A sequence brings its own loop, pitch mode, velocity and delay when it is chosen; the page reads them.' },
  },
  name: F.perfName, setName: F.setPerfName, category: TR.perfCategory,
  nameField: { length: F.PERF_NAME, label: 'Performance name', get: F.perfName, set: F.setPerfName, help: '12 characters: letters, digits, signs and spaces.', send: F.nameChanges(F.PERF_NAME, F.perfAddress) },
  note: 'Live over MIDI. The performance keeps which voices its parts play, not the voices themselves: store edited voices on the Voice page.',
  sendAll: { label: 'Send to FS1R', title: 'Send the whole performance to what plays now; the parts load their voices again (edited ones that are not stored are lost). No memory is changed', build: (d, ctx) => F.perfDump(ctx, F.addressOf.performance(), d) },
  toSyx: (d, ctx) => F.perfDump(ctx, F.addressOf.performance(), d),
  fromSyx: (msgs) => { const x = msgs.map(F.parseDump).find((m) => m?.kind === 'performance'); return x ? Uint8Array.from(x.data) : null; },
  receive: (raw, d) => {
    const x = F.parseDump(raw), m = x ? null : F.parseChange(raw);
    if (x) return x.kind === 'performance' && !x.stored ? Uint8Array.from(x.data) : null;
    return m?.kind === 'performance' ? F.applyChange(d, m) : null;
  },
  slots: {
    label: 'Performance', banks: F.PERF_BANKS.map((n, i) => [i, n]), count: 128, slotLabel: (_b, i) => number(i), name: F.perfName, writable: (b) => b === 0, readable: (b) => b === 0, namesOnOpen: false,
    names: (b) => (b ? D.PERFORMANCE_NAMES[b - 1] : null),
    fetch: (api, _b, i) => read(api, F.addressOf.storedPerformance(i)),
    recall: (b, i, ctx) => { readAgain(ctx, PERFORMANCE, 700); const c = ctx.channel & 15; return [[0xb0 | c, 0, 63], [0xb0 | c, 32, 64 + b], [0xc0 | c, i]]; },
    store: (_b, i, ctx, d) => F.perfDump(ctx, F.addressOf.storedPerformance(i), d), stored: kept(F.addressOf.storedPerformance, F.safeChannels),
    note: (b) => (b ? 'Play chooses the preset on the FS1R and reads it from there.' : 'Play chooses the performance on the FS1R. A read takes about 3 s.'),
  },
  multi: {
    page: 'MIDI channels', label: 'Parts', count: 4, section: (i) => `part${i + 1}`, partLabel: (i) => `Part ${i + 1}`,
    columns: [{ label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Up to', params: ['Channel Max'] }, { label: 'Voice', params: ['Voice Bank', 'Voice'], role: 'patch' }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Notes', params: ['Lowest Note', 'Highest Note'] }],
    note: '"performance" is the Performance Channel of the System page. Parts 1 and 2 take every channel from Channel up to Up to; all parts together can have 16.',
  },
  toCommon: TR.perfToCommon, fromCommon: TR.perfFromCommon,
};

// ------------------------------------------------------------------ formant sequence
const FSEQ = {
  key: 'fseq', page: 'Fseq', icon: '∿', label: 'Formant sequence', size: F.FSEQ_SIZE, notLive: true, mainlib: false,
  init: Q.fseqInit, fetch: (api) => { know(api); return read(api, F.addressOf.fseq()); }, params: Q.PARAMS,
  layout: [{ group: 'Curves', wide: true }, { group: 'Sequence', wide: true }],
  groupInfo: { Curves: { draw: drawCurves, note: 'Frequency and level of one operator over the frames; draw with the mouse. Faint lines: the other operators (dashed: unvoiced). Upright lines: loop and last frame.' } },
  name: F.fseqName, setName: F.setFseqName,
  nameField: { length: F.FSEQ_NAME, label: 'Fseq name', get: F.fseqName, set: F.setFseqName, help: '8 characters: letters, digits, signs and spaces.' },
  note: 'Send to FS1R plays the edited sequence in the part that the performance names (Performance page, Fseq). It moves the operators whose Fseq is on.',
  sendAll: { label: 'Send to FS1R', title: 'Put the sequence into what plays now (2 to 8 s over a MIDI cable); no memory is changed', build: (d, ctx) => F.dumpMsg(ctx, F.addressOf.fseq(), F.fseqBytes(d)) },
  toSyx: (d, ctx) => F.dumpMsg(ctx, F.addressOf.fseq(), F.fseqBytes(d)),
  fromSyx: (msgs) => { const x = msgs.map(F.parseDump).find((m) => m?.kind === 'fseq'); return x ? Uint8Array.from(x.data) : null; },
  slots: {
    label: 'Fseq', banks: [[0, 'Internal'], [1, 'Preset']], count: (b) => (b ? 90 : 6), slotLabel: (_b, i) => number(i), name: F.fseqName, writable: (b) => b === 0, readable: (b) => b === 0, namesOnOpen: false,
    names: (b) => (b ? D.FSEQ_NAMES : null), scannable: () => false,
    fetch: (api, _b, i) => read(api, F.addressOf.storedFseq(i)),
    recall: (b, i, ctx) => {
      readAgain(ctx, FSEQ, 500);
      const d = ctx.data?.performance, on = d?.[F.FSEQ_PART] || 1;
      if (d) { d[F.FSEQ_BANK] = b; d[F.FSEQ_NO] = i; d[F.FSEQ_PART] = on; }
      return [F.change(ctx, F.perfAddress(F.FSEQ_BANK), b), F.change(ctx, F.perfAddress(F.FSEQ_NO), i), F.change(ctx, F.perfAddress(F.FSEQ_PART), on)];
    },
    store: (_b, i, ctx, d) => F.dumpMsg(ctx, F.addressOf.storedFseq(i), F.fseqBytes(d)),
    stored: async (api, _b, i, d) => same(F.fseqBytes(await read(api, F.addressOf.storedFseq(i))), F.fseqBytes(d)),
    note: (b) => (b ? 'Play puts the preset into the performance and reads it from there.' : 'Internal sequences need memory set aside on the FS1R (System page, Voice memory). One of 256, 384 or 512 frames also takes the 1, 2 or 3 numbers after its own; Store fails when one of those is in use.'),
  },
};

// ------------------------------------------------------------------ system
const SYSTEM = {
  key: 'system', page: 'System', icon: '⚙', label: 'System', size: F.SYSTEM_SIZE, autoLoad: true, mainlib: false,
  init: F.systemInit, fetch: (api) => read(api, F.addressOf.system()), params: F.SYSTEM_PARAMS, sendParam: F.sendSystemParam,
  layout: ['Master', 'MIDI', 'Controller numbers', 'PLAY key', 'Memory'].map((group) => ({ group })), groupInfo: { 'PLAY key': { note: 'The four notes the PLAY key sounds.' } },
  note: 'Live over MIDI.',
  sendAll: { label: 'Send to FS1R', title: 'Send all system settings', build: (d, ctx) => F.dumpMsg(ctx, F.addressOf.system(), d) },
  toSyx: (d, ctx) => F.dumpMsg(ctx, F.addressOf.system(), d), fromSyx: (msgs) => { const x = msgs.map(F.parseDump).find((m) => m?.kind === 'system'); return x ? Uint8Array.from(x.data) : null; },
  receive: (raw, d) => { const x = F.parseDump(raw), m = x ? null : F.parseChange(raw); return x?.kind === 'system' ? Uint8Array.from(x.data) : m?.kind === 'system' ? F.applyChange(d, m) : null; },
};

// ------------------------------------------------------------------ dumps and files
const step = (label, group, a, more) => ({ label, group, entry: group, seconds: 3, expect: 1, retry: 1, timeout: WAIT, bytes: (ctx) => F.askDump(ctx, a), accept: isBlock(a), ...more });
const MAYBE = { retry: 0, timeout: 4500, silentOk: true }; // answered in one of the two memory layouts only
function libraryItems(msgs) {
  return msgs.map((m, i) => {
    const x = F.parseDump(m);
    if (!x) return { key: `other-${i}`, label: 'Other message', name: '', object: null, msgs: [m] };
    const [label, name] = { voice: ['Voice', F.voiceName], performance: ['Performance', F.perfName], fseq: ['Fseq', F.fseqName], system: ['System', () => ''] }[x.kind], slot = x.stored ? { bank: 0, slot: x.no } : {};
    return { key: `${x.kind}-${x.stored ? x.no : `edit${x.no}`}-${i}`, label: x.kind === 'system' ? label : x.stored ? `${label} ${number(x.no)}` : x.kind === 'voice' ? `Voice of part ${x.no + 1}` : `Current ${label.toLowerCase()}`, name: name(x.data), object: x.kind, msgs: [m], ...slot };
  });
}
/** A performance whose parts want too many channels stops the unit when it is loaded (F.stopsUnit). */
const neverSend = (raw) => { const x = raw?.length === F.PERF_SIZE + 11 ? F.parseDump(raw) : null; return x?.kind === 'performance' && F.stopsUnit(x.data) ? 'a performance whose Channel Max settings stop the FS1R' : null; };
/** The parts load their voices after a performance: the next message waits for that (DIN time of the dump included). */
const gapAfter = (raw) => (raw?.length === F.PERF_SIZE + 11 && raw[3] === F.MODEL && raw[6] === 0x10 ? 290 : 0);
const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === F.YAMAHA && raw[3] === F.MODEL && (raw[2] & 0xf0) < 0x20 && (!!F.parseDump(raw) || !!F.parseChange(raw));

export default {
  coverage: 'Edits the FS1R live: the voices of the four parts (16 operators, 88 algorithms, filter, LFOs, formant and FM controls), performances with effects, controls and parts, formant sequences as curves, the 128 performance and voice memories, the six sequence memories and the system settings.',
  sysex: { manufacturer: [F.YAMAHA], deviceIdDefault: 0 }, identity: false,
  minGap: 5, gapAfter,
  unitSetup: [
    { name: 'Device Number', value: 'all, or this editor\'s device number', where: 'UTILITY, SYSTEM, MIDI: Device Num', need: 'everything this editor does.', required: true, more: 'all as delivered.' },
    { name: 'Rcv SysExcl', value: 'on', where: 'UTILITY, SYSTEM, MIDI: Rcv SysExcl', need: 'everything this editor does.', required: true, more: 'on as delivered.' },
    { name: 'RcvBulkDump', value: 'on', where: 'UTILITY, SYSTEM, MIDI: RcvBulkDump', need: 'sending and storing whole voices, performances and Fseqs.', required: true, more: 'on as delivered.' },
    { name: 'Performance Channel', value: 'this editor\'s channel', when: 'for Play of performances', need: 'choosing performances and playing notes.', more: 'Channel 1 as delivered. The System page shows and changes it.' },
  ],
  recognise: isOwn, isOwn,
  isRequest: (raw) => raw?.length === 8 && raw[0] === 0xf0 && raw[1] === F.YAMAHA && (raw[2] & 0xf0) === 0x20 && raw[3] === F.MODEL,
  simulate: fs1rSimulator, neverSend, skipOnSend: neverSend,
  requests: [
    { label: 'System', bytes: (ctx) => F.askDump(ctx, F.addressOf.system()) }, { label: 'Current performance', bytes: (ctx) => F.askDump(ctx, F.addressOf.performance()) },
    ...[0, 1, 2, 3].map((i) => ({ label: `Voice of part ${i + 1}`, bytes: (ctx) => F.askDump(ctx, F.addressOf.voice(i)) })), { label: 'Current Fseq', bytes: (ctx) => F.askDump(ctx, F.addressOf.fseq()) },
    { label: 'Performance 001', bytes: (ctx) => F.askDump(ctx, F.addressOf.storedPerformance(0)) }, { label: 'Voice 001', bytes: (ctx) => F.askDump(ctx, F.addressOf.storedVoice(0)) },
  ],
  fullDump: [
    step('System', 'System', F.addressOf.system()), step('Current performance', 'Current performance', F.addressOf.performance()), ...[0, 1, 2, 3].map((i) => step(`Voice of part ${i + 1}`, 'Voices of the current performance', F.addressOf.voice(i))),
    ...Array.from({ length: 128 }, (_, i) => step(`Performance ${number(i)}`, 'Performances', F.addressOf.storedPerformance(i))),
    ...Array.from({ length: 128 }, (_, i) => step(`Voice ${number(i)}`, i < 64 ? 'Voices 001-064' : 'Voices 065-128 (there without Fseq memory)', F.addressOf.storedVoice(i), i < 64 ? {} : { ...MAYBE, optional: true })),
    ...Array.from({ length: 6 }, (_, i) => step(`Fseq ${number(i)}`, 'Fseqs (there with Fseq memory)', F.addressOf.storedFseq(i), { ...MAYBE, timeout: 13000, seconds: 5, optional: true })),
  ],
  libraryItems, objects: [VOICE, PERFORMANCE, FSEQ, SYSTEM],
};
