// Behringer Wave: from the maker's manual. Its program is not here: fromDocs.
//
// F0 00 20 32 00 01 39 00 <packet> ... F7, checksum = the sum of the data & 127
//   74 05 b p        ask for a program          74 06 b p 0 <121> sum    the answer, or store it    74 0A b p s   stored (s = 1)
//   74 07            ask for the edit buffer    74 08 0 <121> sum        the answer, or load it     74 0C s       loaded
//   74 0D / 0E / 12  the same for the sequence of a program (578 bytes)    74 0F / 10 / 14  the sequence that plays
//   74 5D n w 0 <309> sum   wave w (0-63) of user table n                  74 5E n w s      received
//   74 5F / 60 0 <1536> sum the names of the 96 user tables                75 / 76 0 <20> sum  the global settings
// 74 04 (calibration) is never sent. Single settings go as controllers and NRPNs, after controller 31 (which group).

import { startTransfer } from '../generic/dumpjob.js';
import { pickFiles } from '../../core/ui/dom.js';
import { parseWav, mixToMono } from '../../core/wav.js';
import { toWords, fromWords } from '../../core/wavetable/table.js';
import { messages, listener, chan } from './cc-live.js';
import { NAME, PSIZE, GSIZE, SSIZE, STEPS, VOICES, GROUP, GROUP_SIZE, GROUP_ROWS, GLOBAL_ROWS, KEYB, DIV, LISTEN_WT, LISTEN_TR, FIRST_TR, FIRST_WT, FRAMES, FRAME, range, waveOptions } from './behringer-wave-data.js';
import { waveTranslator } from './behringer-wave-translate.js';

const ID = 'behringer-wave', MAKER = [0xf0, 0x00, 0x20, 0x32, 0x00, 0x01, 0x39], HEAD = [...MAKER, 0], WAVE_BYTES = 309, NAMES_BYTES = 1536, PROGRAMS = 100;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const sum = (d) => d.reduce((a, b) => a + b, 0) & 127, seven = (d, n) => Array.from({ length: n }, (_, i) => (d[i] ?? 0) & 127);
const pack = (head, d, n) => { const b = seven(d, n); return [...HEAD, ...head, 0, ...b, sum(b), 0xf7]; };
const M = {
  askProgram: (b, p) => [...HEAD, 0x74, 0x05, b, p, 0xf7], store: (b, p, d) => pack([0x74, 0x06, b, p], d, PSIZE),
  askEdit: () => [...HEAD, 0x74, 0x07, 0xf7], edit: (d) => pack([0x74, 0x08], d, PSIZE),
  askSequence: (b, p) => [...HEAD, 0x74, 0x0d, b, p, 0xf7], storeSequence: (b, p, d) => pack([0x74, 0x0e, b, p], d, SSIZE),
  askSequenceEdit: () => [...HEAD, 0x74, 0x0f, 0xf7], sequenceEdit: (d) => pack([0x74, 0x10], d, SSIZE),
  wave: (n, w, block) => pack([0x74, 0x5d, n, w], block, WAVE_BYTES),
  askNames: () => [...HEAD, 0x74, 0x5f, 0xf7], askGlobals: () => [...HEAD, 0x75, 0xf7], globals: (d) => pack([0x76], d, GSIZE),
};
// messages with data: packet -> [name, bytes before the version, bytes of data]
const DATA = { 0x06: ['program', 2, PSIZE], 0x08: ['edit', 0, PSIZE], 0x0e: ['sequence', 2, SSIZE], 0x10: ['sequenceEdit', 0, SSIZE], 0x5d: ['wave', 2, WAVE_BYTES], 0x60: ['names', 0, NAMES_BYTES] };
const PLAIN = { 0x05: ['askProgram', 2], 0x07: ['askEdit', 0], 0x0d: ['askSequence', 2], 0x0f: ['askSequenceEdit', 0], 0x5f: ['askNames', 0], 0x0a: ['stored', 3], 0x0c: ['loaded', 1], 0x12: ['sequenceStored', 3], 0x14: ['sequenceLoaded', 1], 0x5e: ['waveReceived', 3] };
const starts = (raw) => !!raw && raw.length > 9 && MAKER.every((b, i) => raw[i] === b);
/** A whole message of the Wave: { kind, at: [bank, program ...], data }, or null (another form, a wrong length or checksum). */
export function read(raw) {
  if (!starts(raw) || raw.at(-1) !== 0xf7) return null;
  const n = raw.length, body = (kind, from, extra, size) => {
    if (n !== from + extra + 1 + size + 2) return null;
    const data = Uint8Array.from(raw.slice(from + extra + 1, -2));
    return sum(data) === raw[n - 2] ? { kind, at: Array.from(raw.slice(from, from + extra)), data } : null;
  };
  if (raw[8] === 0x75) return n === 10 ? { kind: 'askGlobals', at: [] } : null;
  if (raw[8] === 0x76) return body('globals', 9, 0, GSIZE);
  if (raw[8] !== 0x74) return null;
  const d = DATA[raw[9]], p = PLAIN[raw[9]];
  if (d) return body(d[0], 10, d[1], d[2]);
  return p && n === 11 + p[1] ? { kind: p[0], at: Array.from(raw.slice(10, 10 + p[1])) } : null;
}
const kindOf = (raw) => read(raw)?.kind ?? null;
const isFrom = (kind, ...at) => (raw) => { const x = read(raw); return x?.kind === kind && at.every((v, i) => x.at[i] === v); };
const dataOf = (raw) => read(raw).data;

// ------------------------------------------------------------------ programs
const text = (d, at, n) => String.fromCharCode(...d.slice(at, at + n)).replace(/[^\x20-\x7e]/g, ' ').trimEnd();
const programName = (d) => text(d, 0, NAME);
const ascii = (t, n) => Array.from({ length: n }, (_, i) => { const c = String(t).charCodeAt(i); return c >= 32 && c < 127 ? c : 32; });
const putText = (d, t) => { const o = Uint8Array.from(d); o.set(ascii(t, NAME)); return o; };
export function initProgram() {
  const d = new Uint8Array(PSIZE);
  for (const g of GROUP) { d[g + 17] = 64; d[g + 18] = 127; d[g + 19] = 40; d[g + 20] = 127; d[g + 22] = 127; d[g + 28] = 64; d[g + 29] = 127; d[g + 30] = 40; d[g + 15] = 64; d[g + 26] = 64; d[g + 33] = 127; d[g + 38] = 3; d[g + 39] = 4; d[g + 43] = 1; }
  d[17] = 36;
  return putText(d, 'Init');
}
const userNames = new Map(); // what the unit said of its user tables; until then the names of the manual
const userName = (n) => userNames.get(n) ?? null;
const setNames = (d) => { for (const i of range(96)) userNames.set(FIRST_TR + i, text(d, 16 * i, 16) || 'Empty'); };
const TABS = { analog: 'Analog', digital: 'Digital', tuning: 'Tuning' }, AB = ['A', 'B'];
const row = (r) => ({ ...(r.cc !== undefined ? { cc: r.cc } : { nrpn: [0, r.nrpn] }) });
const pick = (cc) => ({ key: 'group', cc });
const COMMON = [
  { key: 'wavetb', offset: 16, label: 'WAVE/TRAN', group: 'Program', options: waveOptions(), nrpn: 0, dynamic: () => ({ options: waveOptions(userName) }), help: 'Names of user tables: Read user names' },
  { key: 'keyb', offset: 18, label: 'KEYB', group: 'Program', options: KEYB, nrpn: 2, help: 'With two sounds A plays the upper keys and B the lower ones' },
  { key: 'split', offset: 17, label: 'SPLT', group: 'Program', max: 99, control: 'number', nrpn: 1, help: 'The lowest key of the upper part, in the modes 4 to 8. 0 to 12 is the lowest octave' },
];
const PARAMS = [
  ...COMMON.map(({ nrpn, ...p }) => ({ ...p, section: 'program', where: { nrpn }, send: (v, ctx) => messages({ nrpn: [0, nrpn] }, v, chan(ctx)) })),
  ...AB.flatMap((ab, g) => GROUP_ROWS.map(([at, tab, group, label, { cc, nrpn, noReceive, ...rest }]) => ({
    ...rest, ...(rest.options ? {} : { min: 0, max: rest.max ?? 127 }), key: `${ab.toLowerCase()}${at}`, offset: GROUP[g] + at, section: `${ab}${tab}`, group: `${ab}: ${group}`, label, where: { cc, nrpn, g, at, noReceive },
    send: (v, ctx) => [...messages({ cc: 31 }, g, chan(ctx)), ...messages(row({ cc, nrpn }), v, chan(ctx))],
  }))),
];
const LIVE = [...COMMON.map((p) => ({ key: p.key, nrpn: [0, p.nrpn], at: p.offset, one: true })), ...GROUP_ROWS.filter((r) => !r[4].noReceive).map(([at, , , , r]) => ({ key: `g${at}`, ...row(r), at })), pick(31)];
/** What controllers do to a program: (raw, d, ctx) -> a changed copy or null. The unit says which group is meant. */
function follower() {
  const take = listener(LIVE, (_r, ctx) => chan(ctx)), top = new Map(PARAMS.map((p) => [p.offset, p.options ? p.options.at(-1)[0] : p.max]));
  let group = 0;
  return (raw, d, ctx) => {
    let o = null;
    for (const { row: r, v } of take(raw, ctx)) {
      if (r.key === 'group') { group = Math.min(2, v); continue; }
      for (const at of r.one ? [r.at] : AB.map((_, g) => g).filter((g) => group === 2 || group === g).map((g) => GROUP[g] + r.at)) { o ??= Uint8Array.from(d); o[at] = Math.min(top.get(at) ?? 127, v); }
    }
    return o;
  };
}

// ------------------------------------------------------------------ user tables
/** 16 characters of name and 128 samples (-32768..32767) in the unit's 309 bytes: 7 bytes, their top bits in one byte before them. */
export function packWave(name, words) {
  const src = Array.from(words).flatMap((w) => [(w >> 8) & 255, w & 255]), out = ascii(name, NAME);
  for (let i = 0; i < src.length; i += 7) { const b = src.slice(i, i + 7); out.push(b.reduce((a, x, k) => a | ((x >> 7) << k), 0), ...b.map((x) => x & 127)); }
  return out;
}
export function unpackWave(d) {
  const src = [], words = [];
  for (let i = NAME; i < d.length; i += 8) for (let k = 1; k < 8 && i + k < d.length; k++) src.push(d[i + k] | (((d[i] >> (k - 1)) & 1) << 7));
  for (let i = 0; i + 1 < src.length; i += 2) words.push(((src[i] << 24) >> 16) | src[i + 1]);
  return { name: text(d, 0, NAME), words };
}
const tableMessages = (slot, name, frames) => range(FRAMES).map((w) => M.wave(slot, w, packWave(name, toWords(frames[w] ?? new Float32Array(FRAME), 16))));
/** 64 waves, one after the other, each acknowledged by the unit; the last one makes it keep the table. */
async function sendTable(g, slot, name, frames, title) {
  const msgs = tableMessages(slot, name, frames);
  const done = await startTransfer(g, { title, direction: 'send', done: () => null, stopped: 'Stopped. The unit did not get the last wave, so nothing was stored.', run: async (io) => {
    for (const [w, m] of msgs.entries()) {
      if (io.signal?.aborted) return false;
      io.progress(w, FRAMES, `Wave ${w + 1} of ${FRAMES}`);
      const answer = io.waitFor(isFrom('waveReceived', slot, w), w === FRAMES - 1 ? 6000 : 2500);
      io.send(m);
      const raw = await answer;
      if (!raw) throw new Error(`No answer for wave ${w + 1}. Check SYSEX on the unit.`);
      if (read(raw).at[2] !== 1) throw new Error(`The unit refused wave ${w + 1}.`);
    }
    return true;
  } });
  if (done && slot >= FIRST_TR) userNames.set(slot, String(name).slice(0, NAME).trim() || 'User');
  return done;
}
const slotLabel = (n) => waveOptions(userName)[n][1];
const readNames = { label: 'Read user names', title: 'Asks the unit for the names of its 96 user wavetables and transients', run: async (api) => {
  setNames(await api.request(M.askNames(), isFrom('names'), dataOf));
  api.g.emit?.('refresh');
  api.toast('The names of the user tables are read.', 'good');
} };
const sendTransient = { label: 'Send transient', title: 'A WAV file into a user transient (32 to 63), or only to listen', run: async (api) => {
  const [file] = await (api.pickFiles ?? pickFiles)('.wav', false) ?? [];
  if (!file) return;
  const wav = parseWav(await file.arrayBuffer()), mono = mixToMono(wav.channels), room = FRAMES * FRAME;
  const f = await api.form('Send transient', [
    { key: 'slot', label: 'To', type: 'select', value: String(LISTEN_TR), options: [{ value: String(LISTEN_TR), label: 'Listen only (not stored)' }, ...range(32, FIRST_TR).map((n) => ({ value: String(n), label: slotLabel(n) }))] },
    { key: 'name', label: 'Name', type: 'text', value: file.name.replace(/\.[^.]*$/, '').slice(0, NAME) },
  ], 'Send', `${mono.length > room ? `The unit takes ${room} samples: the rest of the file is cut off.` : `${mono.length} of ${room} samples; the rest is silence.`} A stored transient replaces what is there, and the unit cannot send that back.`);
  if (!f) return;
  const frames = range(FRAMES).map((w) => { const x = new Float32Array(FRAME); x.set(mono.slice(w * FRAME, (w + 1) * FRAME)); return x; });
  if (await sendTable(api.g, Number(f.slot), f.name || 'Transient', frames, 'Sending the transient')) api.toast('The transient is on the unit.', 'good');
} };
const wavetables = {
  page: 'Wavetables', frameLength: FRAME, frames: FRAMES, depth: 16, names: { length: NAME, chars: /[\x20-\x7e]/ }, needs: 'sysex',
  note: '64 waves of 128 samples. The unit keeps a table when the last wave is there.',
  help: 'The unit can not send a wavetable back: keep your own file of each one. "Listen only" plays the table in the present program and does not store it.',
  slots: () => [{ id: LISTEN_WT, label: 'Listen only' }, ...range(64, FIRST_WT).map((n) => ({ id: n, label: slotLabel(n) }))],
  toDevice: (table, { slot = FIRST_WT } = {}) => tableMessages(slot, table.name, table.frames),
  fromDevice: (msgs) => tableOf(msgs)[0] ?? null,
  send: async (g, table, slot = LISTEN_WT) => { if (!(await sendTable(g, slot, table.name, table.frames, 'Sending the wavetable'))) throw new Error('The wavetable was not sent.'); },
  files: [{ ext: '.syx', label: 'Wave wavetable (SysEx)',
    read(buf) { const out = tableOf(split(new Uint8Array(buf))); if (!out.length) throw new Error('No whole Wave wavetable in this file.'); return out; },
    write: (table, { slot } = {}) => Uint8Array.from(tableMessages(slot >= FIRST_WT ? slot : FIRST_WT, table.name, table.frames).flat()) }],
};
const split = (b) => { const out = []; for (let i = b.indexOf(0xf0); i >= 0; i = b.indexOf(0xf0, i + 1)) { const e = b.indexOf(0xf7, i); if (e < 0) break; out.push(b.subarray(i, e + 1)); } return out; };
/** The whole tables among messages: all 64 waves of one number. */
function tableOf(msgs) {
  const by = new Map();
  for (const m of msgs) { const x = read(m); if (x?.kind !== 'wave' || x.at[1] >= FRAMES) continue; if (!by.has(x.at[0])) by.set(x.at[0], []); by.get(x.at[0])[x.at[1]] = unpackWave(x.data); }
  return [...by.values()].filter((w) => range(FRAMES).every((i) => w[i])).map((w) => ({ name: w[0].name, frameLength: FRAME, frames: w.map((x) => fromWords(x.words, 16)) }));
}

// ------------------------------------------------------------------ what a store replaces is kept first
const place = ([b, p]) => `${b}-${String(p).padStart(2, '0')}`;
const kept = { saved: new Set(), last: null };
async function beforeWrite(api, msgs, { dumpAsked } = {}) {
  const at = new Map();
  for (const m of msgs) { const x = read(m); if (x?.kind === 'program' || x?.kind === 'sequence') at.set(`${x.kind} ${place(x.at)}`, x); }
  if (!at.size) return true;
  const old = [], again = (x) => (x.kind === 'program' ? M.askProgram(...x.at) : M.askSequence(...x.at));
  try {
    if (at.size < 4) for (const [k, x] of at) old.push({ k, m: await api.request(again(x), isFrom(x.kind, ...x.at), (raw) => Array.from(raw)) });
    else if (!(await startTransfer(api.g, { title: `Copying ${at.size} places first`, direction: 'read', done: () => null, stopped: 'Stopped. Nothing was stored.', run: async (io) => {
      for (const [k, x] of at) {
        if (io.signal?.aborted) return false;
        io.progress(old.length, at.size, k);
        let raw = null;
        for (let t = 0; t < 3 && !raw; t++) { const w = io.waitFor(isFrom(x.kind, ...x.at), 2000); io.send(again(x)); raw = await w; }
        if (!raw) throw new Error(`No answer for ${k}.`);
        old.push({ k, m: Array.from(raw) });
      }
      return true;
    } }))) return false;
  } catch (err) {
    if (err?.cancelled) throw err;
    if (!(await api.confirm('Store without a copy?', `The editor could not read what this replaces: ${err?.message || err} What is there will be lost.`, 'Store without a copy', true))) return false;
  }
  kept.last = old.length ? old.map((x) => x.m) : null;
  const fresh = dumpAsked ? [] : old.filter((x) => !kept.saved.has(x.k));
  if (fresh.length && api.g?.host?.library?.put) {
    try {
      await api.g.host.library.put({ device: api.g.entry.id, name: `Backup of ${fresh.length > 1 ? `${fresh.length} places` : fresh[0].k} before a store`, bytes: Uint8Array.from(fresh.flatMap((x) => x.m)), kind: 'sysex', notes: `Behringer Wave, ${new Date().toLocaleString()}: what the unit held before it was replaced.` });
      for (const x of fresh) kept.saved.add(x.k);
      api.g.emit?.('library');
    } catch (err) { api.g.error?.(err, 'Keeping a copy in the Branch Library'); }
  }
  return true;
}
const putBack = { label: 'Put back', title: 'Stores again what the last store replaced', available: () => !!kept.last, run: async (api) => {
  const back = kept.last;
  if (!back || !(await api.confirm('Put back', `Store again what the last store replaced (${back.length === 1 ? 'one place' : `${back.length} places`})?`, 'Put back'))) return false;
  for (const m of back) await api.g.client.send(m);
  kept.last = null;
  api.toast('What was there before the last store is back.', 'good');
  api.g.emit?.('refresh');
  return false;
} };
const same = (a, b, from = 0) => a.length === b.length && a.every((x, i) => i < from || x === b[i]);
const BANKS = [[0, 'Bank 0'], [1, 'Bank 1']];

// ------------------------------------------------------------------ the pages
const TR = waveTranslator({ id: ID, initProgram, programName, putText });
const copyGroup = (from) => ({ label: `Copy ${AB[from]} to ${AB[1 - from]}`, title: `Gives group ${AB[1 - from]} every setting of group ${AB[from]}`, run: async (api) => {
  const d = Uint8Array.from(api.data); d.copyWithin(GROUP[1 - from], GROUP[from], GROUP[from] + GROUP_SIZE);
  api.setData(d); await api.send(M.edit(d));
} });
const program = {
  key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PSIZE, autoLoad: true, init: initProgram, cols: 4, name: programName,
  params: PARAMS.map(({ where, ...p }) => p),
  nameField: { length: NAME, get: programName, set: putText, help: 'The unit has no display for it, and some versions of its system do not keep it' },
  sections: [{ key: 'program', label: 'Program' }, ...AB.flatMap((ab) => Object.entries(TABS).map(([k, l]) => ({ key: `${ab}${k}`, label: `${ab} ${l}` })))],
  layout: [...new Set(PARAMS.map((p) => p.group))].map((group) => ({ group })),
  groupInfo: Object.fromEntries(AB.map((ab) => [`${ab}: SEMIT`, { note: 'Each of the eight voices, 0 to 63 semitones up.' }])),
  note: 'Changes are heard at once and are not stored: use Store on a program to keep them. Set PAR-COM to 3 on the unit.',
  request: () => M.askEdit(), match: isFrom('edit'), decode: dataOf, receive: null,
  sendAll: { label: 'Send', title: 'Send the whole program to the edit buffer (heard at once, not stored)', memory: false, build: (d) => M.edit(d) },
  toSyx: (d) => M.edit(d), fromSyx: (msgs) => { const x = msgs.map(read).find((y) => y?.kind === 'edit' || y?.kind === 'program'); return x ? x.data : null; },
  actions: [{ label: 'Init', title: 'Start from a plain sound (not sent until you change something or press Send)', run: (api) => api.setData(initProgram()) }, copyGroup(0), copyGroup(1), readNames, sendTransient, putBack],
  slots: {
    label: 'Programs', banks: BANKS, count: () => PROGRAMS, slotLabel: (b, i) => place([b, i]), name: programName,
    recall: (b, i, ctx) => [[0xb0 | chan(ctx), 0, 0], [0xb0 | chan(ctx), 32, b], [0xc0 | chan(ctx), i]],
    fetch: (api, b, i) => api.request(M.askProgram(b, i), isFrom('program', b, i), dataOf),
    store: (b, i, _ctx, d) => M.store(b, i, d),
    // the name is left out: OS 1.0.11 answers "1111111111111111" for every one
    stored: async (api, b, i, d) => { await wait(150); return same(await api.request(M.askProgram(b, i), isFrom('program', b, i), dataOf), Uint8Array.from(d), NAME); },
  },
  generator: true, toCommon: TR.toCommon, fromCommon: TR.fromCommon,
};
{ const follow = follower(); program.receive = (raw, d, ctx) => (raw[0] === 0xf0 ? (kindOf(raw) === 'edit' ? dataOf(raw) : null) : follow(raw, d, ctx)); }

const initSequence = () => { const d = new Uint8Array(SSIZE); d[0] = 50; d[1] = 2; return d; };
const play = (v, label) => ({ label, title: `STATE ${label} (NRPN 41; PAR-COM must be 2 or 3)`, run: (api) => api.send(messages({ nrpn: [0, 41] }, v, chan(api.ctx))) });
const sequence = {
  key: 'sequence', mainlib: false, page: 'Sequence', icon: '▦', label: 'Sequence', size: SSIZE, init: initSequence, cols: 2, name: () => '', generator: false,
  params: [{ key: 'gat', offset: 0, group: 'Sequence', label: 'GAT', min: 0, max: 99, send: null }, { key: 'div', offset: 1, group: 'Sequence', label: 'DIV', options: DIV, send: null },
    ...range(STEPS).flatMap((s) => range(VOICES).map((v) => ({ key: `s${s}.${v}`, offset: 2 + VOICES * s + v, group: 'Steps', label: `Step ${s + 1} Voice ${v + 1}`, min: 0, max: 127, control: 'number', send: null }))),
    ...range(STEPS).map((s) => ({ key: `t${s}`, offset: 2 + STEPS * VOICES + s, group: 'Reserved', label: `Step ${s + 1} Attribute`, min: 0, max: 127, readOnly: true, hidden: true, send: () => null }))]
    .map((p) => (p.send ? p : { ...p, send: (_v, _ctx, d) => M.sequenceEdit(d) })),
  layout: [{ group: 'Sequence' }, { group: 'Steps', wide: true }, { group: 'Reserved' }],
  groupInfo: { Steps: { note: 'Eight voices for each of the 64 steps, as the unit numbers them (0 to 127).', steps: {} } },
  note: 'The manual does not say what the numbers of a step mean, and each step has one more byte that is kept as it is. Record on the unit, then read, move and store here.',
  request: () => M.askSequenceEdit(), match: isFrom('sequenceEdit'), decode: dataOf, receive: (raw) => (kindOf(raw) === 'sequenceEdit' ? dataOf(raw) : null),
  sendAll: { label: 'Send', title: 'Send the sequence to the edit buffer (not stored)', memory: false, build: (d) => M.sequenceEdit(d) },
  toSyx: (d) => M.sequenceEdit(d), fromSyx: (msgs) => { const x = msgs.map(read).find((y) => y?.kind === 'sequenceEdit' || y?.kind === 'sequence'); return x ? x.data : null; },
  actions: [play(1, 'Play'), play(0, 'Stop'), putBack],
  slots: {
    label: 'Sequences', banks: BANKS, count: () => PROGRAMS, slotLabel: (b, i) => place([b, i]), scannable: () => false,
    fetch: (api, b, i) => api.request(M.askSequence(b, i), isFrom('sequence', b, i), dataOf), store: (b, i, _ctx, d) => M.storeSequence(b, i, d),
    stored: async (api, b, i, d) => { await wait(150); return same(await api.request(M.askSequence(b, i), isFrom('sequence', b, i), dataOf), Uint8Array.from(d)); },
  },
};

const initGlobals = () => { const d = new Uint8Array(GSIZE); d.set([1, 40, 1, 1, 0, 3, 50, 50, 3, 1, 1, 1, 0, 0, 50, 2, 0, 100, 0, 0]); return d; };
const globals = {
  key: 'globals', mainlib: false, page: 'Global', icon: '⚙', label: 'Global settings', size: GSIZE, init: initGlobals, cols: 3, name: () => '', generator: false,
  params: GLOBAL_ROWS.map(([offset, group, label, x]) => ({ ...x, ...(x.options ? {} : { min: x.min ?? 0 }), key: `m${offset}`, offset, ...(label === 'BPM' ? { size: 2 } : {}), group, label, send: x.readOnly ? () => null : (_v, _ctx, d) => M.globals(d) })),
  layout: ['MIDI', 'Unit', 'Arpeggiator and sequencer'].map((group) => ({ group })),
  note: 'One set for the whole unit. Each change sends all of them, so read them first.',
  request: () => M.askGlobals(), match: isFrom('globals'), decode: dataOf, receive: (raw) => (kindOf(raw) === 'globals' ? dataOf(raw) : null),
  sendAll: { label: 'Send', title: 'Send all global settings; the unit uses them at once', memory: true, build: (d) => M.globals(d) },
  toSyx: (d) => M.globals(d), fromSyx: (msgs) => msgs.map(read).find((y) => y?.kind === 'globals')?.data ?? null,
};

// ------------------------------------------------------------------ demo mode: a unit in memory
function simulate() {
  const words = ['Glass sweep', 'Hollow bass', 'Slow table', 'Upper keys', 'Noise hit', 'Hard sync', 'Wide strings', 'Ring bell'];
  const make = (b, i) => { const d = initProgram(); d[16] = (i * 7 + b) % 31; for (const [k, g] of GROUP.entries()) { d[g + 20] = 40 + ((i * 29 + 31 * k) % 88); d[g + 21] = (i * 13) % 70; d[g + 22] = (i * 37 + 20 * k) % 128; d[g + 32] = (i * 17) % 100; d[g + 36] = [0, 1, 2, 3, 6, 4, 0, 5][i % 8]; d[g + 0] = i % 5; d[g + 27] = i % 8 === 6 ? 60 : 0; } return putText(d, `${words[i % 8]} ${b}${String(i).padStart(2, '0')}`.slice(0, NAME)); };
  const st = { mem: range(2).map((b) => range(PROGRAMS).map((i) => make(b, i))), seq: range(2).map(() => range(PROGRAMS).map(initSequence)), edit: make(0, 0), seqEdit: initSequence(), globals: initGlobals(), bank: 0, waves: new Map(), names: new Uint8Array(NAMES_BYTES), channel: 0, played: null };
  for (const i of range(96)) st.names.set(ascii(waveOptions()[FIRST_TR + i][1].replace(/^\d+ | \(.*$/g, ''), 16), 16 * i);
  for (const s of range(8)) st.seqEdit[2 + VOICES * s] = 36 + [0, 12, 3, 7, 0, 10, 12, 5][s];
  const follow = follower(), ok = (...b) => [[...HEAD, 0x74, ...b, 1, 0xf7]];
  return { state: st, handle(m) {
    if ((m[0] & 0xf0) === 0xb0 && (m[0] & 15) === st.channel) {
      if (m[1] === 32) st.bank = m[2] & 1; if (m[1] === 1) st.played = m[2];
      st.edit = follow(m, st.edit, { channel: st.channel }) ?? st.edit;
      return [];
    }
    if ((m[0] & 0xf0) === 0xc0 && m[1] < PROGRAMS) { st.edit = Uint8Array.from(st.mem[st.bank][m[1]]); st.seqEdit = Uint8Array.from(st.seq[st.bank][m[1]]); return []; }
    if (m[0] !== 0xf0) return [];
    const x = read(m); if (!x) return starts(m) ? [] : m[1] === 0x7e || m[1] === 0x7f ? [] : null;
    const [b, p] = x.at;
    if (b > 1 && /program|sequence/i.test(x.kind)) return [];
    switch (x.kind) {
      case 'askProgram': return [M.store(b, p, st.mem[b][p])]; case 'program': st.mem[b][p] = x.data; return ok(0x0a, b, p);
      case 'askEdit': return [M.edit(st.edit)]; case 'edit': st.edit = x.data; return ok(0x0c);
      case 'askSequence': return [M.storeSequence(b, p, st.seq[b][p])]; case 'sequence': st.seq[b][p] = x.data; return ok(0x12, b, p);
      case 'askSequenceEdit': return [M.sequenceEdit(st.seqEdit)]; case 'sequenceEdit': st.seqEdit = x.data; return ok(0x14);
      case 'askGlobals': return [M.globals(st.globals)]; case 'globals': st.globals = x.data; return [];
      case 'askNames': return [pack([0x74, 0x60], st.names, NAMES_BYTES)];
      case 'wave': st.waves.set(`${b}:${p}`, x.data); if (p === FRAMES - 1 && b >= FIRST_TR) st.names.set(x.data.subarray(0, NAME), 16 * (b - FIRST_TR)); return ok(0x5e, b, p);
      default: return [];
    }
  } };
}

const LABEL = { program: (x) => `program ${place(x.at)}`, edit: () => 'program (edit buffer)', sequence: (x) => `sequence ${place(x.at)}`, sequenceEdit: () => 'sequence (edit buffer)', globals: () => 'global settings', names: () => 'names of the user tables', wave: (x) => `wave ${x.at[1]} of table ${x.at[0]}` };
const isAsk = (k) => /^ask/.test(k || ''), each = (fn) => BANKS.flatMap(([b]) => range(PROGRAMS).map((i) => fn(b, i)));
export default {
  coverage: 'Edits every setting of the 200 programs in both groups, their sequences and the global settings; stores programs and sequences; sends wavetables and transients of your own. Built from the manual, not checked with the unit\'s own program or on hardware. The manual does not explain the bytes of a sequence step. Calibration stays on the unit.',
  fromDocs: true, deviceId: false, identity: false,
  sysex: { manufacturer: [0x00, 0x20, 0x32], model: 0x39 },
  unitSetup: [
    { name: 'MIDI', value: 'your channel, 1 to 16', where: 'Program menu', need: 'every message.', required: true, more: '0 switches MIDI off.' },
    { name: 'SYSEX', value: '1', where: 'Program menu', need: 'reading and storing.', required: true, more: 'The manual gives this value in its Troubleshooting chapter. Its menu chapter calls the same field a manual dump: if the unit sends a dump instead, that is why.' },
    { name: 'PAR-COM', value: '3', where: 'User menu: press Program twice', need: 'changes of single settings in both directions.', more: 'Without it, use Send on the Program page.' },
  ],
  minGap: 2,
  gapAfter: (m) => ({ program: 120, sequence: 200, edit: 40, sequenceEdit: 80, globals: 60, wave: 60 }[kindOf(m)] ?? ((m[0] & 0xf0) === 0xc0 ? 40 : 0)),
  recognise: (raw) => kindOf(raw) !== null, isOwn: starts, isRequest: (raw) => isAsk(kindOf(raw)),
  describe: (raw) => { const x = read(raw); return !x ? null : isAsk(x.kind) ? 'Wave request' : LABEL[x.kind] ? `Wave ${LABEL[x.kind](x)}` : `Wave answer: ${x.at.at(-1) === 1 ? 'received' : 'refused'}`; },
  skipOnSend: (raw) => { if (!starts(raw)) return null; const k = kindOf(raw); return k === null ? 'it is no message of the manual that the editor sends' : LABEL[k] && k !== 'names' ? null : isAsk(k) ? null : 'it is an answer of the unit'; },
  simulate, beforeWrite, wavetables,
  libraryItems: (msgs) => msgs.map((m, i) => { const x = read(m), object = { program: 'program', edit: 'program', sequence: 'sequence', sequenceEdit: 'sequence', globals: 'globals' }[x?.kind]; return object ? { key: String(i), label: LABEL[x.kind](x), msgs: [m], name: object === 'program' ? programName(x.data) : LABEL[x.kind](x), object, data: x.data } : null; }).filter(Boolean),
  objects: [program, sequence, globals],
  requests: [{ label: 'Program (edit buffer)', bytes: () => M.askEdit() }, { label: 'Sequence (edit buffer)', bytes: () => M.askSequenceEdit() }, { label: 'Global settings', bytes: () => M.askGlobals() }],
  fullDump: [
    { label: 'Global settings', bytes: () => M.askGlobals(), expect: 1, accept: isFrom('globals') },
    ...each((b, i) => ({ label: `Program ${place([b, i])}`, entry: `Programs, bank ${b}`, group: `Programs, bank ${b}`, bytes: () => M.askProgram(b, i), expect: 1, timeout: 3000, seconds: 0.1, accept: isFrom('program', b, i) })),
    ...each((b, i) => ({ label: `Sequence ${place([b, i])}`, entry: `Sequences, bank ${b}`, group: `Sequences, bank ${b}`, bytes: () => M.askSequence(b, i), expect: 1, timeout: 3000, seconds: 0.25, accept: isFrom('sequence', b, i) })),
  ],
  midiNotes: ['Bank Select LSB 0 or 1, then Program Change 0-99, selects a program.', 'Controller 31 selects the group that the other controllers change: 0 is A, 1 is B, 2 is both.', 'The settings of the sound go as controllers and as NRPN 0 to 47.'],
  _test: { M, read, PARAMS, sendTransient, tableMessages, tableOf, userNames },
};
