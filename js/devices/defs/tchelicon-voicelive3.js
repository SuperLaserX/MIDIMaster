// TC-Helicon VoiceLive 3 (OS 2.3), a vocal and guitar effects unit with a looper; see docs/devices/tchelicon-voicelive3.md.
// Messages, memory and simulator: tchelicon-voicelive3-common.js; ranges and texts: -table.js; the controls and the translator: -preset.js.
import { partsDump } from '../generic/partsdump.js';
import { programChoices } from '../generic/program-list.js';
import * as X from './tchelicon-voicelive3-common.js';
import * as P from './tchelicon-voicelive3-preset.js';
import { phantomGuard } from './tchelicon-phantom.js';

const { PRESETS, ask, equal, flat, idOf, join, parse, range } = X, UNIT = 'VoiceLive 3';
const unit = { g: null, now: 0, target: 0, undo: [], own: null, dumpAt: -1e9, sentAt: 0, timer: null }; const watched = new WeakSet(), clock = () => globalThis.performance?.now?.() ?? Date.now();
const NO_ANSWER = `No answer. Connect USB or both MIDI cables. On the ${UNIT}, compare the SysEx ID (Setup, MIDI page) with the one here.`;
function watch(g) { if (!g || watched.has(g)) return; watched.add(g); const forget = () => { unit.undo = []; unit.own = null; unit.power = undefined; clearTimeout(unit.timer); unit.timer = null; }; const off = g.transport?.on?.('connection', forget); g.on?.('destroyed', () => { forget(); off?.(); }); }

// ------------------------------------------------------------------ reading
/** Sends a request and waits for its last part. take(message) gives a result, or undefined to wait on. */
async function request(api, bytes, take, quiet = 1200) {
  watch(api.g); unit.g = api.g;
  for (let k = 0; k < 2; k++) {
    let got; const see = (_m, raw) => { const m = parse(raw); if (!m || got !== undefined) return false; const r = take(m); if (r === undefined) return ['head', 'part', 'setupPart'].includes(m.what); got = r; return true; };
    try { await api.g.client.request(bytes, { collect: see, complete: () => got !== undefined, quiet, timeout: 1500 }); if (got !== undefined) return got; } catch { /* once more */ }
  } throw new Error(NO_ANSWER);
}
/** A stored preset, or null when the place is empty. n = 0: the edit buffer, one step. */
function readPreset(api, n) { const j = X.joiner(); return request(api, ask.preset(idOf(api.ctx), n), (m) => { if (m.what === 'done') return m.n === n ? null : undefined; const r = j(m); return r?.what === 'preset' && r.n === n ? r.data : undefined; }); }
async function readSetup(api) { const j = X.joiner(), d = await request(api, ask.setup(idOf(api.ctx)), (m) => (j(m)?.data)); unit.own = Uint8Array.from(d); phantom.note(d); unit.now = X.setupVal(d, 1); return d; }
/** The SysEx ID, the pedal calibration and the number of the preset in use go into the unit with a whole setup. The editor sends those the unit has. */
const keepOwn = (d0) => { const d = X.cleanSetup(d0); if (unit.own) { P.SETUP_KEPT.forEach((i) => X.setSetup(d, i, X.setupVal(unit.own, i))); if (unit.now) X.setSetup(d, 1, unit.now); } return d; };
const readHead = (api, n) => request(api, ask.head(idOf(api.ctx), n), (m) => (m.what === 'head' && m.n === n ? m : m.what === 'done' && m.n === n ? null : undefined)), readValue = (api, n) => request(api, ask.value(idOf(api.ctx), n), (m) => (m.what === 'value' && m.n === n ? m.v : undefined));
/** The preset in use: all its steps as stored, and the edit buffer in the step that is most like it. The edit buffer has the name of its preset: with another name the number is not right. */
async function readCurrent(api) { unit.now = await readValue(api, 1); const buffer = await readPreset(api, 0); if (!buffer) throw new Error(NO_ANSWER); const stored = unit.now ? await readPreset(api, unit.now) : null, fits = !!stored && X.textOf(stored) === X.textOf(buffer); if (fits) unit.target = unit.now - 1; return X.mergeStep(fits ? stored : null, buffer); }

// ------------------------------------------------------------------ live changes
const whole = (ctx, d) => { unit.dumpAt = clock(); unit.sentAt = Date.now(); return Object.assign(X.presetMessages(idOf(ctx), 0, d), { sendKey: 'preset:edit' }); };
/** The unit sets the values of a style by itself. The editor reads the edit buffer when the changes stop. */
function readSoon() {
  clearTimeout(unit.timer); const g = unit.g; if (!g) return; const again = () => { unit.timer = setTimeout(go, 500); unit.timer?.unref?.(); };
  const go = async () => { unit.timer = null; if (g.destroyed || !g.connected || g.job) return; if (Date.now() - unit.sentAt < 400) { again(); return; } const at = unit.sentAt; let b; try { b = await readPreset({ g, ctx: g.ctx }, 0); } catch { return; } if (at !== unit.sentAt) { again(); return; } const d = g.objectData?.preset && Uint8Array.from(g.objectData.preset); if (!b || !d) return; range(X.VALUES).forEach((i) => X.setVal(d, i, X.valAt(b, 0, i))); g.setObjectData('preset', d, { edit: true, key: 'style', sent: true }); }; again();
}
/** One value by its own message where the unit has one, else the whole edit buffer. For a moment after a whole send everything goes whole: what waits in the queue would undo a single value. */
function live(p, _v, d, ctx) {
  if (p.key === 'steps' || p.key.startsWith('tag')) return []; /* only stored */ if (P.LOADS.has(p.index)) readSoon(); if (p.id === null || clock() - unit.dumpAt < 1500) return whole(ctx, d); unit.sentAt = Date.now();
  return Object.assign([X.valueMessage(idOf(ctx), p.id, X.val(d, p.index))], { sendKey: `preset:${p.id}` });
}
const wholeSetup = (ctx, d) => { phantom.hold(d); return Object.assign(X.setupMessages(idOf(ctx), keepOwn(d)), { sendKey: 'setup:all' }); };
function plainSetup(p, d, ctx) { unit.sentAt = Date.now(); if (p.id === null || clock() - unit.setupAt < 1000) { unit.setupAt = clock(); return wholeSetup(ctx, d); } return Object.assign([X.valueMessage(idOf(ctx), p.id, X.setupVal(d, p.index))], { sendKey: `setup:${p.id}` }); }
const phantom = phantomGuard(unit, P.setupParams, plainSetup);
const liveSetup = (p, _v, d, ctx, from) => phantom.live(p, d, ctx, from) ?? plainSetup(p, d, ctx);
unit.setupAt = -1e9;
const change = (ctx, n) => { const c = (ctx?.channel ?? 0) & 15; return [Uint8Array.of(0xb0 | c, 32, n >> 7), Uint8Array.of(0xc0 | c, n & 127)]; };

// ------------------------------------------------------------------ storing, the backup, Put back
/** What messages write into the memory: [{what, n, data, msgs}]. Place 0 is the edit buffer. */
const writes = (msgs) => { const w = new Map(); for (const q of join(msgs)) if (q.n || q.what === 'setup') w.set(`${q.what}${q.n}`, q); return [...w.values()]; };
const nameOne = (q) => (q.what === 'setup' ? 'the setup' : `preset ${q.n}`), textFor = (w) => { if (w.length === 1) return nameOne(w[0]); const n = w.filter((q) => q.what === 'preset').length; return [n ? `${n} preset${n === 1 ? '' : 's'}` : '', w.length > n ? 'the setup' : ''].filter(Boolean).join(' and '); };
const messages = (id, q) => (q.what === 'setup' ? X.setupMessages(id, keepOwn(q.data)) : X.presetMessages(id, q.n, q.data)), readOne = (api, q) => (q.what === 'setup' ? readSetup(api) : readPreset(api, q.n));
async function keep(g, name, msgs, notes) { if (!g.host?.library?.put) return; await g.host.library.put({ device: g.entry.id, name, bytes: flat(msgs), kind: 'sysex', notes: `${UNIT}, ${new Date().toLocaleString()}: ${notes}` }); g.emit?.('library'); }
/** Before a write: read what it replaces, into the Branch Library and for "Put back". */
async function beforeWrite(api, msgs) {
  const w = writes(msgs), undo = []; if (!w.length) return true; for (const q of w) { const data = await readOne(api, q); if (data) undo.push({ what: q.what, n: q.n, data }); } w.forEach((q) => { if (q.what === 'setup') phantom.note(q.data); }); if (!undo.length) return true;
  await keep(api.g, `Before a store: ${textFor(undo)}`, undo.flatMap((q) => messages(idOf(api.ctx), q)), 'what a store replaced. Send it to put it back.'); unit.undo.push(undo); if (unit.undo.length > 20) unit.undo.shift(); return true;
}
const alike = (q, d) => !!d && (q.what === 'setup' ? range(X.SETTINGS).every((i) => P.SETUP_KEPT.includes(i) || X.setupVal(X.cleanSetup(q.data), i) === X.setupVal(d, i)) : equal(q.data, d));
/** Read back what was stored; what is different is stored once more. */
async function check(api, w) { const lost = [], unread = []; for (const q of w) { try { if (q.what === 'setup') for (const m of messages(X.ANY, q)) await api.g.client.send(m); /* a file can bring another SysEx ID: the unit always hears 7F */ if (alike(q, await readOne(api, q))) continue; for (const m of messages(idOf(api.ctx), q)) await api.g.client.send(m); if (!alike(q, await readOne(api, q))) lost.push(nameOne(q)); } catch { unread.push(nameOne(q)); break; } } return { lost, unread }; }
const afterSend = (api, msgs) => check(api, writes(msgs));
const putBack = {
  label: 'Put back', title: 'Undo the last store: write what it replaced', available: () => unit.undo.length > 0,
  run: async (api) => {
    const last = unit.undo.at(-1); if (!last || !(await api.confirm('Put back', `Write back what the last store replaced: ${textFor(last)}?${last.map((q) => (q.what === 'setup' ? phantom.says(q.data) : '')).join('')}`, 'Put back'))) return false;
    for (const q of last) for (const m of messages(idOf(api.ctx), q)) await api.g.client.send(m); unit.undo.splice(unit.undo.indexOf(last), 1); const r = await check(api, last);
    if (r.lost.length || r.unread.length) { api.toast(`Not put back: ${[...r.lost, ...r.unread].join(', ')}.`, 'warn', 10000); return true; } api.toast('The last store is undone.', 'good'); api.g.emit?.('refresh'); return true;
  },
};
const nameIn = (ctx, n) => String(ctx?.names?.preset?.get?.(`0:${n}`) || '').trim(), storeSlot = (i, ctx, d) => X.presetMessages(idOf(ctx), i + 1, X.clean(d));

// ------------------------------------------------------------------ the pages
const presetObject = {
  key: 'preset', page: 'Preset', icon: '♫', label: 'Preset', size: X.SIZE, init: () => X.initPreset(), params: P.presetParams, cols: 4, sections: P.SECTIONS, layout: P.LAYOUT, groupInfo: P.GROUPS, namesFrom: ['preset'], category: () => 'none', patchKinds: ['effect'], toCommon: P.toCommon, fromCommon: P.fromCommon,
  sendParam: live, name: X.nameOf, setName: X.setName, nameField: { length: X.NAME, chars: X.CHARS, get: X.textOf, set: X.setName, help: 'Up to 15 characters. The unit takes a new name with Store' },
  note: 'Changes play at once and are not stored. Store keeps all steps, the name and the tags.', target: { label: 'Preset', title: 'The preset for Send as a file', options: (ctx) => programChoices(ctx, { object: 'preset', count: PRESETS, label: (n) => String(n + 1) }), value: () => unit.target, set: (v) => { unit.target = Number(v); } },
  fetch: readCurrent, toSyx: (d, ctx) => flat(X.presetMessages(idOf(ctx), unit.target + 1, X.clean(d))), fromSyx: (msgs) => join(msgs).find((q) => q.what === 'preset')?.data ?? null,
  sendAll: { label: 'Send', title: 'Send the shown step: heard, not stored', memory: false, build: (d, ctx) => Array.from(whole(ctx, d)) }, actions: [putBack],
  slots: {
    label: 'Presets', banks: [[0, `Presets 1-${PRESETS}`]], count: () => PRESETS, slotLabel: (_b, i) => String(i + 1), scanNote: () => 'It takes about 20 seconds. The sound does not change.', name: X.nameOf,
    fetch: async (api, _b, i) => { const d = await readPreset(api, i + 1); if (!d) throw new Error(`Preset ${i + 1} is empty.`); unit.target = i; return d; },
    scanBank: async (api, _b, onName, stop) => { for (const i of range(PRESETS)) { if (stop?.()) return; const m = await readHead(api, i + 1); onName(i, m ? String.fromCharCode(...m.name.filter(Boolean)).trim() : ''); } },
    store: (_b, i, ctx, d) => storeSlot(i, ctx, d), stored: async (api, _b, i, d) => { const r = await check(api, join(storeSlot(i, api.ctx, d))); if (r.unread.length) throw new Error('No answer.'); return !r.lost.length; },
    storeQuestion: (_b, i, ctx, d) => { const was = nameIn(ctx, i), n = X.countOf(d); return `Store "${X.nameOf(d)}"${n > 1 ? ` with its ${n} steps` : ''} as preset ${i + 1}? It replaces ${was ? `"${was}"` : 'what is there'}.`; },
    recall: (_b, i, ctx) => { unit.now = i + 1; return change(ctx, i); }, note: 'Play uses a program change on the MIDI channel of this page.',
  },
};
const setupObject = {
  key: 'setup', page: 'Setup', icon: '⚙', label: 'Setup', size: X.SETUP_SIZE, init: X.initSetup, params: P.setupParams, cols: 4, mainlib: false, generator: false, namesFrom: ['preset'], sections: P.SETUP_SECTIONS, layout: P.SETUP_LAYOUT,
  sendParam: liveSetup, note: 'Changes work at once. The editor keeps the SysEx ID and the pedal calibration as they are.', fetch: readSetup, toSyx: (d, ctx) => flat(X.setupMessages(idOf(ctx), d)), fromSyx: (msgs) => join(msgs).find((q) => q.what === 'setup')?.data ?? null,
  sendAll: { label: 'Send', title: 'Send the whole setup', question: (d) => `Replace the whole setup of the unit? The editor keeps the old one in the Branch Library.${phantom.says(d)}`, build: (d, ctx) => X.setupMessages(idOf(ctx), keepOwn(d)) }, actions: [putBack],
};

// ------------------------------------------------------------------ files and the definition
const DANGER = { 0x50: 'delete a preset', 0x51: 'start an update', 0x52: 'write an update', 0x53: 'end an update', 0x57: 'use the test functions', 0x7a: 'use the test functions', 0x7e: 'write the serial number' };
function describe(raw) {
  const m = parse(raw); if (!m) return null; const place = m.n ? ` ${m.n}` : ' in use';
  return { ask: `${UNIT} request: ${m.of === 'value' ? `value ${m.n}` : m.of === 'setup' ? 'setup' : `preset${place}`}`, head: m.what === 'head' ? `${UNIT} preset${place} "${String.fromCharCode(...m.name.filter(Boolean)).trim()}", ${m.count} step${m.count === 1 ? '' : 's'}` : '', part: `${UNIT} preset, part ${m.k + 1}`, setupPart: `${UNIT} setup, part ${m.k + 1}`, value: `${UNIT}: value ${m.n} is ${m.v}`, done: `${UNIT}: ${X.RESULTS[m.code] || `answer ${m.code}`}`, broken: `${UNIT}: damaged message` }[m.what] || (DANGER[m.op] ? `${UNIT}: ${DANGER[m.op]}` : `${UNIT} message ${m.op?.toString(16)}h`);
}
const libraryItems = (msgs) => join(msgs).map((q, i) => (q.what === 'setup' ? { key: `u-${i}`, label: 'Setup', name: '', object: 'setup', data: q.data, msgs: q.msgs } : { key: `p${q.n}-${i}`, label: q.n ? `Preset ${q.n}` : 'Edit buffer', name: X.nameOf(q.data), object: 'preset', data: q.data, msgs: q.msgs }));
const sendQuestion = (msgs) => { const w = writes(msgs), power = w.map((q) => (q.what === 'setup' ? phantom.says(q.data) : '')).join(''), one = !power && msgs.map(M.parse).some((m) => m?.what === 'value' && phantom.powers?.(m.n, m.v)); return w.length ? { title: 'Store', ok: 'Send', text: `This replaces ${textFor(w)}.${power}`, more: 'The editor reads what is replaced first and keeps it in the Branch Library.' } : one ? { title: 'Phantom power', ok: 'Send', text: 'This switches phantom power (48 V) on. Some microphones do not take it.' } : null; };
const refused = (raw) => { const m = parse(raw); return DANGER[m?.op] ? 'message(s) that delete a preset, update or test the unit' : m?.what === 'broken' ? 'message(s) that are damaged' : m?.what === 'other' ? 'message(s) of an unknown kind' : m?.what === 'value' && (m.n < 1 || m.n > 474) ? 'message(s) for values the unit does not have' : null; };
/** The ID of the unit goes into messages of files. */
const rewriteOnSend = (raw, ctx) => { const m = parse(raw); if (!m || !ctx || m.id === idOf(ctx)) return null; const out = Uint8Array.from(raw); out[4] = idOf(ctx); return [out]; };
/** The parts of a complete dump: the editor can read a part that did not come later (partsdump.js). Empty places are left out. */
const dumpSpec = (g) => ({
  text: `${PRESETS} presets and the setup. Over MIDI cables it takes about 6 minutes, over USB less. The sound does not change.`, name: 'Everything', what: 'all presets and the setup', notes: `${UNIT}: all presets and the setup. Send it to put them back.`,
  plan: () => { const api = { g, ctx: g.ctx }, id = idOf(g.ctx); return [{ label: 'Setup', read: async () => flat(X.setupMessages(id, await readSetup(api))) }, ...range(PRESETS).map((n) => ({ label: `Preset ${n + 1}`, read: async () => { const d = await readPreset(api, n + 1); if (!d) return null; g.setSlotName?.('preset', 0, n, X.nameOf(d)); return flat(X.presetMessages(id, n + 1, d)); } }))]; },
});
const completeDump = (g) => partsDump(g, dumpSpec(g)), missingParts = (g, entry) => partsDump(g, dumpSpec(g), entry);
/** The pause after a message: longer after the last part of a preset, when the unit loads or stores it. */
const pace = { n: 0, last: 0 };
const gapAfter = (b) => { const s = b[0] & 0xf0; if (s === 0xc0) return 300; const m = b[0] === 0xf0 ? parse(b) : null; if (m?.what === 'head') { pace.n = m.n; pace.last = 10 * m.count - 1; return 5; } if (m?.what === 'part') return m.k === pace.last ? (pace.n ? 400 : 60) : 3; return m?.what === 'setupPart' ? (m.k === 5 ? 300 : 3) : m?.what === 'value' ? 5 : 0; };

export const M = { UNIT, unit, dumpSpec, parse, writes, beforeWrite, afterSend, putBack, live, liveSetup, readCurrent, readPreset, readSetup, refused, describe, libraryItems, sendQuestion, gapAfter, presetObject, setupObject };
export const def = {
  unitSetup: [
    { name: 'MIDI cables or USB', value: 'Both cables, IN and OUT, or one USB cable', where: 'On the back', need: 'reading.', required: true },
    { name: 'MIDI, SOURCE', value: 'MIDI PORTS for cables, USB for USB', where: 'Setup, MIDI page', need: 'program changes and controllers.' },
    { name: 'MIDI, SYSEX ID', value: 'The device ID of this page', where: 'Setup, MIDI page', need: 'everything.', required: true, more: 'It is 0 when the unit is new.' },
    { name: 'MIDI, INPUT CHANNEL', value: 'The MIDI channel of this page', where: 'Setup, MIDI page', need: 'Play and program changes.' },
    { name: 'MIDI, INPUT FILTER', value: 'NONE', where: 'Setup, MIDI page', need: 'Play and program changes.' },
  ],
  coverage: 'Edits presets with up to 10 steps: harmony, double, choir, uMod, delay, reverb, HardTune, synth, transducer, rhythmic, the guitar amp and its effects, buttons, pedal and loop triggers, and the setup. A change plays at once. Reads, stores and loads the 500 presets. Loops do not go over MIDI. OS 2.3. Checked with the unit\'s own program in an emulator, not on hardware.',
  sysex: { manufacturer: [0x00, 0x01, 0x38], model: X.MODEL, deviceIdDefault: 0 }, identity: (r) => r[5] === 0 && r[6] === 1 && r[7] === 0x38 && r[8] === X.MODEL, keyboard: false, controllers: false, panic: false, minGap: 2, gapAfter, describe, recognise: X.isOurs, isOwn: X.isOurs, isRequest: (raw) => parse(raw)?.what === 'ask',
  missingParts, completeDump, completeDumpTitle: 'Read all presets and the setup and save them in the Branch Library', skipOnSend: refused, rewriteOnSend, simulate: X.simulate, libraryItems, sendQuestion, beforeWrite, afterSend, opened: phantom.opened, objects: [presetObject, setupObject],
  midiNotes: [
    'SysEx F0 00 01 38 <SysEx ID> 6D <command> <data> F7. Numbers have seven bits in a byte, the high ones first: a preset number two bytes, a value four.',
    'Requests: 45 <preset 1-500, 0 = edit buffer>, 46 the same but only its name, 15 00 the setup, 47 <number> one value. The unit answers with 20 and 21, 20, 13 and 22. An empty preset gives 34 02.',
    'Command 22 also sets one value, numbers 1 to 474. There is no answer. Many preset values have no number: they travel with the whole edit buffer.',
    'After a whole preset or setup the unit answers 34 01.', 'Bank select CC 32 with 0 to 3, then a program change: preset 1 to 500.', 'The editor does not send 50 (deletes a preset), 51 to 53 (update), 57, 7A and 7E (factory tests).',
  ],
};
export default def;
