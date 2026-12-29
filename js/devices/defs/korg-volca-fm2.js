// Korg volca fm2: 64 programs (a DX7 voice, four envelope offsets and an octave), thirteen knobs and 16 sequences of 16 steps with six
// notes and motion. It has MIDI IN and OUT: everything is read and written. From Korg's documents alone, never read from its program
// (docs/devices/korg-volca-fm2.md): fromDocs.
import * as F from './korg-volca-fm2-data.js';
import { buildDX, isVoiceBulk, isBankBulk } from './yamaha-dx.js';
import { DX7_FW, DX7_LABELS, DX7_HELP } from './yamaha-dx7.js';
import { parseBulk } from './yamaha-dx-sysex.js';
import { initVoice, vmemToVced, OPON, VOICE_SIZE } from './yamaha-dx-voice.js';
import { isSequence as isFirst } from './korg-volca-fm-data.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { sysexMessages } from '../../core/midi/smf.js';
import { pickFiles } from '../../core/ui/dom.js';
import { hashBytes, tidy } from './translate-helpers.js';

const { NAME, FN, upTo, msg } = F, u8 = (l) => Uint8Array.from(l), FAMILY = 'korg-volca-fm2', ch = (ctx) => (ctx?.channel ?? 0) & 15;
const same = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);
const initSound = () => F.soundOf(initVoice(DX7_FW.INIT));
const isIdentity = (r) => r?.[0] === 0xf0 && r[1] === 0x7e && r[3] === 6 && r[4] === 2 && r[5] === 0x42 && r[6] === 0x2f && r[7] === 1 && r[8] === 8 && !r[9];

/** Demo mode: a unit that answers as the document says. */
export function simulate({ channel = 0 } = {}) {
  const st = {
    channel, programs: upTo(F.PROGRAMS).map((n) => { const d = initSound(); base.setName(d, `DEMO ${n + 1}`); d[134] = n % 32; return d; }),
    sequences: upTo(F.SEQUENCES).map((n) => { const d = F.initSequence(); d[F.O.program] = n; return d; }), knobs: F.initKnobs(), notes: [], playing: false,
  };
  st.voice = u8(st.programs[0]); st.sequence = u8(st.sequences[0]);
  const status = (fn) => msg.status(fn, st.channel);
  function one(b) {
    if (b[0] === 0xf0 && b[1] === 0x7e) return b[3] === 6 && b[4] === 1 ? [u8([0xf0, 0x7e, st.channel, 6, 2, 0x42, 0x2f, 1, 8, 0, 12, 0, 1, 0, 0xf7])] : [];
    if (b[0] === 0xf0 && b[1] === 0x42 && b[2] === 0x50 && !b[3]) return [u8([0xf0, 0x42, 0x50, 1, st.channel, b[4], 0x2f, 1, 8, 0, 12, 0, 1, 0, 0xf7])];
    if (F.isOwn(b)) {
      if ((b[2] & 15) !== st.channel) return [];
      switch (b[6]) {
        case FN.askProgram: return [msg.program(st.voice, st.channel)]; case FN.askSequence: return [msg.sequence(st.sequence, st.channel)];
        case FN.askStoredProgram: return [b[7] < F.PROGRAMS && b.length === 9 ? msg.storeProgram(b[7], st.programs[b[7]], st.channel) : status(FN.format)];
        case FN.askStoredSequence: return [b[7] < F.SEQUENCES && b.length === 9 ? msg.storeSequence(b[7], st.sequences[b[7]], st.channel) : status(FN.format)];
        default: { const m = F.parse(b); if (!m) return [status(FN.format)]; if (m.n === null) st[m.kind] = m.data; else (m.kind === 'voice' ? st.programs : st.sequences)[m.n] = m.data; return [status(FN.done)]; }
      }
    }
    if (b[0] === 0xfa || b[0] === 0xfb) st.playing = true; if (b[0] === 0xfc) st.playing = false; if (b[0] >= 0xf0 || (b[0] & 15) !== st.channel) return [];
    if ((b[0] & 0xf0) === 0xb0) { const k = F.KNOBS.findIndex((x) => x[2] === b[1]); if (k >= 0) st.knobs[k] = b[2]; } if ((b[0] & 0xf0) === 0x90 && b[2]) st.notes.push([b[1], b[2]]);
    return [];
  }
  return { state: st, handle(b) { if (b[0] === 0xf0) return one(b); const out = []; for (let i = 0; i < b.length;) { let n = 1; while (i + n < b.length && b[i + n] < 128) n++; out.push(...one(b.slice(i, i + n))); i += n; } return out; } };
}

const dx = buildDX({ id: 'korg-volca-fm2', name: NAME, fw: DX7_FW, labels: DX7_LABELS, help: DX7_HELP, requests: false, functionParams: null });
const base = dx.objects[0];

// ------------------------------------------------------------------ reading and storing: one program or sequence at a time
const KIND = { voice: ['program', FN.storeProgram, msg.askStoredProgram, msg.storeProgram], sequence: ['sequence', FN.storeSequence, msg.askStoredSequence, msg.storeSequence] };
const readStored = (api, kind, n) => api.request(KIND[kind][2](n, ch(api.ctx)), (r) => { const m = F.parse(r); return m?.fn === KIND[kind][1] && m.n === n; }, (r) => F.parse(r).data);
/** The settings that the document names, so that a reserved place that the unit fills by itself does not count. */
const shown = (kind, d) => (kind === 'voice' ? F.programBytes(d).subarray(0, 139) : d.filter((_, i) => !(i === 8 || i === 10 || i === 11 || i === 14 || (i > 73 && i < 80) || i > 1887 || (i > 79 && i < F.O.func && (((i - 80) % 112 > 11 && (i - 80) % 112 < 18) || ((i - 80) % 112 > 29 && (i - 80) % 112 < 43) || (i - 80) % 112 > 107)))));
const unit = { undo: [] }; // what the last stores replaced: [[message, ...], ...]
const storesOf = (l) => l.map((r) => F.parse(r)).filter((m) => m && m.n !== null);
/** Before a store: what it replaces is read and kept for Put back. */
async function beforeWrite(api, msgs) {
  const list = storesOf(msgs), old = []; if (!list.length) return true;
  for (const m of list) old.push(KIND[m.kind][3](m.n, await readStored(api, m.kind, m.n), ch(api.ctx)));
  unit.undo.push(old); if (unit.undo.length > 10) unit.undo.shift(); return true;
}
const isStatus = (r) => [FN.done, FN.failed, FN.format].includes(F.fnOf(r));
const refusal = (r) => ({ [FN.failed]: `The ${NAME} could not load the data.`, [FN.format]: `The ${NAME} found an error in the message.` }[F.fnOf(r)] ?? null);
const awaitOnSend = (b) => (F.parse(b) ? { answer: isStatus, ok: (r) => F.fnOf(r) === FN.done, timeout: 4000 } : null);
/** One message, and the unit's word that it took it. */
const put = (api, m) => api.request(m, isStatus, (r) => { const no = refusal(r); if (no) throw new Error(no); return true; });
const putBack = {
  label: 'Put back', title: 'Undo the last store: write what it replaced', available: () => unit.undo.length > 0,
  run: async (api) => {
    const last = unit.undo.at(-1); if (!last || !(await api.confirm('Put back', `Write what the last store replaced back into the ${NAME}?`, 'Put back'))) return false;
    for (const m of last) await put(api, m); unit.undo.pop(); api.toast('The last store is undone.', 'good'); api.g?.emit?.('refresh'); return true;
  },
};

// ------------------------------------------------------------------ program
const nameHelp = '10 characters';
async function bankFile(api) {
  if (!api.needsConnection({ both: true, what: 'DX7 bank' })) return;
  const files = await pickFiles('.syx,.mid', false); if (!files?.length) return;
  const bank = sysexMessages(new Uint8Array(await files[0].arrayBuffer())).find(isBankBulk); if (!bank) { api.toast('No bank of 32 DX7 voices in that file.', 'warn'); return; }
  const r = await api.form('DX7 bank', [{ key: 'to', label: 'Replace', type: 'select', value: '0', options: [['0', 'Programs 1-32'], ['32', 'Programs 33-64']] }], 'Store'); if (!r) return;
  const from = Number(r.to), v = parseBulk(bank).data, msgs = upTo(32).map((i) => { const d = F.soundOf(vmemToVced(v.subarray(i * 128, i * 128 + 128))); d[OPON] = 63; return msg.storeProgram(from + i, d, ch(api.ctx)); });
  if (!(await api.confirm('DX7 bank', `Replace programs ${from + 1}-${from + 32} of the ${NAME}? The editor reads them first, so Put back can undo it.`, 'Replace', true))) return;
  try { api.g?.setBusy?.(1, 'Reading the programs'); await beforeWrite(api, msgs); for (const [i, m] of msgs.entries()) { api.g?.setBusy?.(1, `Storing program ${from + i + 1}`); await put(api, m); } } finally { api.g?.setBusy?.(0); }
  api.toast('32 programs stored.', 'good'); api.g?.emit?.('refresh');
}
const programCommon = (d) => {
  const v = u8(d.subarray(0, VOICE_SIZE)); v[144] = Math.max(0, Math.min(48, v[144] + 12 * (d[F.E.octave] - 4))); // (for other units the octave is part of the transpose)
  const c = base.toCommon(v); return { ...c, extra: { ...c.extra, fm2: toBase64(d) } };
};
function programFromCommon(c, was) {
  const mine = c?.extra?.fm2 ? fromBase64(c.extra.fm2) : null; if (mine?.length === F.SOUND) { const r = emptyReport(); r.mapped.push('the whole program'); return { data: u8(mine), report: r }; }
  const r = base.fromCommon(c, was ? u8(was.subarray(0, VOICE_SIZE)) : undefined); return { ...r, data: F.soundOf(r.data) };
}
const fromMessages = (l) => { for (const r of l) { const m = F.parse(r); if (m?.kind === 'voice') return m.data; } const v = base.fromSyx(l); return v ? F.soundOf(v) : null; };
const voiceObject = {
  ...base, page: 'Program', label: 'Program', size: F.SOUND, needs: 'sysex', init: initSound, params: [...base.params, ...F.programParams()],
  layout: [...base.layout.slice(0, 4), { group: 'Envelopes' }, ...base.layout.slice(4)],
  groupInfo: { ...base.groupInfo, Envelopes: { note: `Offsets to the envelopes of all operators, as the knobs of the ${NAME} make them. 0 leaves the voice as it is.` } },
  note: `The program being played. Each change is heard at once. If you turn a knob on the ${NAME}, press Get from device.`,
  request: (ctx) => msg.askProgram(ch(ctx)), match: (r) => F.parse(r)?.fn === FN.program, decode: (r) => F.parse(r).data,
  receive: (r) => { const m = F.parse(r); return m?.fn === FN.program ? m.data : null; },
  sendParam: (_p, _v, d, ctx) => msg.program(d, ch(ctx)), nameField: { ...base.nameField, help: nameHelp, send: (d, ctx) => msg.program(d, ch(ctx)) },
  sendAll: { label: 'Send', title: 'Send the whole program. Nothing is stored', memory: false, build: (d, ctx) => [msg.program(d, ch(ctx))] },
  toSyx: (d, ctx) => [msg.program(d, ch(ctx))], fromSyx: fromMessages, toCommon: programCommon, fromCommon: programFromCommon,
  actions: [
    { label: 'Init', title: 'The start voice of a DX7. Nothing is sent before you change something or press Send', run: (api) => api.setData(initSound()) },
    { label: 'DX7 bank...', title: 'Store the 32 voices of a DX7 bank file in the unit', run: bankFile }, putBack,
  ],
  slots: {
    label: 'Programs', banks: [[0, 'Programs']], count: F.PROGRAMS, slotLabel: (_b, i) => String(i + 1), name: base.slots.name,
    note: () => 'Edit reads the program and plays it on the unit. Store writes the program edited here.',
    fetch: async (api, _b, i) => { const d = await readStored(api, 'voice', i); api.send(msg.program(d, ch(api.ctx))); return d; },
    fetchName: async (api, _b, i) => base.slots.name(await readStored(api, 'voice', i)),
    store: (_b, i, ctx, d) => [msg.storeProgram(i, d, ch(ctx))], storeQuestion: (_b, i, _ctx, d) => `Store "${base.name(d)}" as program ${i + 1}? It replaces that program.`,
    stored: async (api, _b, i, d) => same(shown('voice', await readStored(api, 'voice', i)), shown('voice', d)),
  },
};

// ------------------------------------------------------------------ knobs
const PLAY = [
  { label: 'Play', title: 'Start its sequencer (MIDI Start)', run: (api) => api.send([0xfa]) },
  { label: 'Stop', title: 'Stop its sequencer (MIDI Stop)', run: (api) => api.send([0xfc]) },
];
const COUNT = F.KNOBS.length;
const knobs = {
  key: 'knobs', page: 'Knobs', icon: '◇', label: 'Knobs', size: COUNT, cols: 4, needs: 'cc', init: F.initKnobs, params: F.knobParams(), name: () => '',
  layout: [{ group: 'Voice' }, { group: 'Envelopes' }, { group: 'LFO' }, { group: 'Arpeggiator' }, { group: 'Effects' }],
  note: `The knobs of the ${NAME}, on top of the program. A knob shows its place here when you turn it on the unit.`,
  receive: (r, d, ctx) => { if ((r[0] & 0xf0) !== 0xb0 || (r[0] & 15) !== ch(ctx)) return null; const k = F.KNOBS.findIndex((x) => x[2] === r[1]); if (k < 0) return null; const o = u8(d); o[k] = r[2]; return o; },
  sendParam: (p, _v, d, ctx) => msg.knob(p.offset, d[p.offset], ch(ctx)),
  sendAll: { label: 'Send all', title: 'All thirteen knobs', memory: false, build: (d, ctx) => upTo(COUNT).map((k) => msg.knob(k, d[k], ch(ctx))) },
  toSyx: null, mainlib: false,
};

// ------------------------------------------------------------------ sequence
const seqToCommon = (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: `${NAME} sequence`, extra: { family: FAMILY, sequence: toBase64(d), match: hashBytes(d) } });
function seqFromCommon(c, was) {
  const r = emptyReport(), x = c?.extra, d = x?.sequence ? fromBase64(x.sequence) : null;
  if (x?.family === FAMILY && F.isSequence(d)) { r.mapped.push('the whole sequence'); return { data: d, report: r, choices: [] }; }
  if (x?.family === 'korg-volca-fm' && isFirst(d)) { r.mapped.push('steps, notes, switches and motion'); r.approximated.push('Transpose and Algorithm motion: the two units divide these knobs differently'); return { data: F.fromFirst(d), report: tidy(r), choices: [] }; }
  r.dropped.push('a pattern of another unit'); return { data: u8(F.isSequence(was) ? was : F.initSequence()), report: tidy(r), choices: [] };
}
const seqName = (d) => `Plays program ${d[F.O.program] + 1}`;
const sequence = {
  key: 'sequence', page: 'Sequence', icon: '♫', label: 'Sequence', size: F.SEQUENCE, cols: 3, notLive: true, needs: 'sysex', init: F.initSequence, params: F.sequenceParams(), name: () => '',
  layout: [{ group: 'Sequence' }, { group: 'Effects' }, { group: 'Steps', wide: true }, { group: 'Motion', wide: true }],
  groupInfo: { Steps: { wide: true, pattern: F.stepsGrid, note: 'Six notes a step. Velocity 0: no note.' }, Motion: { wide: true, pattern: F.motionGrid, note: 'Five values a step. None: the setting of the knob.' } },
  note: `Send puts the sequence into the ${NAME} as the one being played. Store keeps it.`,
  request: (ctx) => msg.askSequence(ch(ctx)), match: (r) => F.parse(r)?.fn === FN.sequence, decode: (r) => F.parse(r).data,
  sendAll: { label: 'Send', title: 'The whole sequence as the one being played. Nothing is stored', memory: false, build: (d, ctx) => [msg.sequence(d, ch(ctx))] },
  actions: [...PLAY, { label: 'Init', title: 'An empty sequence', run: (api) => api.setData(F.initSequence()) }, putBack],
  slots: {
    label: 'Sequences', banks: [[0, 'Sequences']], count: F.SEQUENCES, slotLabel: (_b, i) => String(i + 1), name: seqName, note: () => 'Sequences have no names: the list shows the program that each one plays.',
    fetch: (api, _b, i) => readStored(api, 'sequence', i), store: (_b, i, ctx, d) => [msg.storeSequence(i, d, ch(ctx))], storeQuestion: (_b, i) => `Store this as sequence ${i + 1}? It replaces that sequence.`,
    stored: async (api, _b, i, d) => same(shown('sequence', await readStored(api, 'sequence', i)), shown('sequence', d)),
  },
  toSyx: (d, ctx) => [msg.sequence(d, ch(ctx))], fromSyx: (l) => l.map(F.parse).find((m) => m?.kind === 'sequence')?.data ?? null, toCommon: seqToCommon, fromCommon: seqFromCommon,
};

// ------------------------------------------------------------------ messages
function describe(r) {
  if (!r?.length) return null; if (isIdentity(r)) return `${NAME} identity, version ${r[12]}.${String(r[10]).padStart(2, '0')}`;
  const m = F.parse(r); if (m) { const what = m.kind === 'voice' ? `program "${base.name(m.data)}"` : 'sequence'; return m.n === null ? `${NAME} current ${what}` : `${NAME} ${what}, place ${m.n + 1}`; }
  if (F.isOwn(r)) return isStatus(r) ? `${NAME}: ${refusal(r) ? 'not taken' : 'taken'}` : `${NAME} ${{ [FN.askProgram]: 'request: current program', [FN.askStoredProgram]: `request: program ${r[7] + 1}`, [FN.askSequence]: 'request: current sequence', [FN.askStoredSequence]: `request: sequence ${r[7] + 1}` }[r[6]] ?? `message ${r[6]?.toString(16).toUpperCase()}h`}`;
  return dx.describe(r);
}
const items = (l) => l.flatMap((r, i) => {
  const m = F.parse(r); if (!m) return isVoiceBulk(r) || isBankBulk(r) ? dx.libraryItems([r]).map((x) => { const d = F.soundOf(x.data); return { ...x, key: `${i}-${x.key}`, data: d, msgs: [msg.program(d)] }; }) : [];
  const voice = m.kind === 'voice', what = voice ? 'Program' : 'Sequence';
  return [{ key: `${m.kind[0]}${m.n ?? 'c'}-${i}`, label: m.n === null ? `Current ${what.toLowerCase()}` : `${what} ${m.n + 1}`, name: voice ? base.name(m.data) : '', object: m.kind, data: m.data, msgs: [voice ? msg.program(m.data) : msg.sequence(m.data)] }];
});
function rewriteOnSend(b, ctx) {
  if (isVoiceBulk(b)) return [msg.program(F.soundOf(base.fromSyx([u8(b)])), ch(ctx))]; // (its last byte is a checksum elsewhere and the operator switches here: so it goes in the unit's own form)
  if (F.isOwn(b) && (b[2] & 15) !== ch(ctx)) { const o = u8(b); o[2] = 0x30 | ch(ctx); return [o]; } return null;
}
function sendQuestion(l) {
  const s = storesOf(l), n = (k) => s.filter((m) => m.kind === k).length, part = (k, w) => (n(k) ? [`${n(k)} ${w}${n(k) > 1 ? 's' : ''}`] : []); if (!s.length) return null;
  return { title: 'Replace what is stored', text: `Replace ${[...part('voice', 'program'), ...part('sequence', 'sequence')].join(' and ')} on the ${NAME}? The editor reads them first, so Put back can undo it.`, ok: 'Replace' };
}

const def = {
  simulate, fromDocs: true,
  unitSetup: [
    { name: 'MIDI channel', value: '1, or the one you choose above', where: '{power} Switch on holding MEMORY, then a button 1-16 of the keyboard', need: 'everything this editor reads and sends.', required: true },
    { name: 'MIDI RX ShortMessage', value: 'MdShrt On', where: '{power} Switch on holding FUNC, keyboard button 7 lit, then REC', need: 'the knobs and notes, both ways.', more: 'On from the factory. The unit starts again when you press REC.' },
    { name: 'MIDI Clock Src', value: 'Auto', where: '{power} Switch on holding FUNC, keyboard button 6, then REC', need: 'Play and Stop.', more: 'Auto from the factory.' },
  ],
  coverage: `Reads, edits live and stores the 64 programs (every setting of the DX7 voice, the envelope offsets and the octave) and the 16 sequences with every step, note and motion; the thirteen knobs both ways; DX7 voices and banks. Made from Korg's documents, not checked on a ${NAME}.`,
  midiNotes: [
    'F0 42 3g 00 01 2F fn ... F7, g = the MIDI channel. Data is packed: seven bytes in eight, the high bits first.',
    '12 asks for the current program (answer 42), 1E pp for program pp (4E); 10 for the current sequence (40), 1C ss for sequence ss (4C). The same messages write; 4E and 4C go to the memory. The unit answers 23 (taken), 24 or 26 (not taken).',
    'A single DX7 voice carries the operator switches where a DX7 has its checksum. The editor sends DX7 voices in the unit\'s own form.',
    'Control changes 40-50, 91 and 93 are the knobs. Version 1.10 and later take 64 (sustain) too. There is no program change.',
  ],
  sysex: { manufacturer: [0x42] }, minGap: 20, awaitOnSend, refusal, beforeWrite,
  get requests() {
    return [...upTo(F.PROGRAMS).map((n) => ({ label: `Program ${n + 1}`, entry: 'Programs', bytes: (ctx) => msg.askStoredProgram(n, ch(ctx)), timeout: 2000 })), ...upTo(F.SEQUENCES).map((n) => ({ label: `Sequence ${n + 1}`, entry: 'Sequences', bytes: (ctx) => msg.askStoredSequence(n, ch(ctx)), timeout: 3000 }))];
  },
  identity: isIdentity, isOwn: (r) => F.isOwn(r) || isVoiceBulk(r) || isBankBulk(r), isRequest: (r) => [FN.askProgram, FN.askSequence, FN.askStoredProgram, FN.askStoredSequence].includes(F.fnOf(r)),
  recognise: (r) => !!F.parse(r) || isVoiceBulk(r) || isBankBulk(r), describe, libraryItems: items, rewriteOnSend, sendQuestion,
  skipOnSend: (b) => (b[0] !== 0xf0 || isVoiceBulk(b) || F.parse(b) ? null : isBankBulk(b) ? 'bank(s) of a DX7: use "DX7 bank..." on the Program page' : `not a program or sequence of the ${NAME}`),
  deviceId: false, deviceIds: ['korg-volca-fm2'], objects: [voiceObject, knobs, sequence],
};
export default def;
export const _test = { voiceObject, knobs, sequence, beforeWrite, unit, shown, initSound };
