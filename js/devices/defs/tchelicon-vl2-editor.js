// The editor of the TC-Helicon VoiceLive 2, VoiceLive Rack and the units of the VoiceLive Touch, for a unit of tchelicon-vl2-common.js with the controls of tchelicon-vl2-preset.js or tchelicon-touch-preset.js:
// reading, live changes, storing with a backup, the pages, files and the definition. See docs/devices/tchelicon-voicelive2.md.
import { partsDump } from '../generic/partsdump.js';
import { programChoices } from '../generic/program-list.js';
import * as X from './tchelicon-vl2-common.js';
import { makeControls } from './tchelicon-vl2-preset.js';

const { equal, flat, idOf, range } = X, clock = () => globalThis.performance?.now?.() ?? Date.now();
const DANGER = { 0x50: 'delete a preset', 0x51: 'start an update', 0x52: 'write an update', 0x53: 'end an update', 0x54: 'use service functions', 0x55: 'use service functions', 0x57: 'use the test functions', 0x7a: 'use the test functions', 0x7e: 'use the test functions' };
/** u: the unit. rack: it is the VoiceLive Rack. controls: made already, for another kind of unit. bank: the controller for the bank. */
export function makeEditor(u, { rack, controls, bank = 32, minutes = 4, scanTime = 15, storeNote = 'Store keeps all steps, the name and the tags.', setupNote = 'The editor keeps the SysEx ID and the pedal calibration as they are.', unitSetup, coverage }) {
  const { UNIT, PRESETS } = u, P = controls ?? makeControls(u, rack), NOW = u.atSetup(u.IDS.now), NOTES = controls ? -1 : u.at(948), SCALE = u.at(834);
  const unit = { g: null, setupAt: -1e9, now: 0, target: 0, undo: [], own: null, dumpAt: -1e9, sentAt: 0, timer: null, reads: new Set() }; const watched = new WeakSet();
  const NO_ANSWER = `No answer. Connect USB or both MIDI cables. On the ${UNIT}, compare the SysEx ID (Setup) with the one here.`;
  function watch(g) { if (!g || watched.has(g)) return; watched.add(g); const forget = () => { unit.undo = []; unit.own = null; clearTimeout(unit.timer); unit.timer = null; unit.reads.clear(); }; const off = g.transport?.on?.('connection', forget); g.on?.('destroyed', () => { forget(); off?.(); }); }

  // ------------------------------------------------------------------ reading
  /** Sends a request and waits for its last part. take(message) gives a result, or undefined to wait on. */
  async function request(api, bytes, take, quiet = 1200) {
    watch(api.g); unit.g = api.g;
    for (let k = 0; k < 2; k++) {
      let got; const see = (_m, raw) => { const m = u.parse(raw); if (!m || got !== undefined) return false; const r = take(m); if (r === undefined) return ['head', 'part', 'setupPart'].includes(m.what); got = r; return true; };
      try { await api.g.client.request(bytes, { collect: see, complete: () => got !== undefined, quiet, timeout: 1500 }); if (got !== undefined) return got; } catch { /* once more */ }
    } throw new Error(NO_ANSWER);
  }
  /** A stored preset, or null when the place is empty. n = 0: the edit buffer, one step. */
  function readPreset(api, n) { const j = u.joiner(); return request(api, u.ask.preset(idOf(api.ctx), n), (m) => { if (m.what === 'done') return m.n === n ? null : undefined; const r = j(m); return r?.what === 'preset' && r.n === n ? r.data : undefined; }); }
  async function readSetup(api) { const j = u.joiner(), d = await request(api, u.ask.setup(idOf(api.ctx)), (m) => (j(m)?.data)); unit.own = Uint8Array.from(d); unit.now = u.setupVal(d, NOW); return d; }
  /** The SysEx ID, the pedal calibration and the number of the preset in use go into the unit with a whole setup. The editor sends those the unit has. */
  const keepOwn = (d0) => { const d = u.cleanSetup(d0); if (unit.own) { P.SETUP_KEPT.forEach((i) => u.setSetup(d, i, u.setupVal(unit.own, i))); if (unit.now) u.setSetup(d, NOW, unit.now); } return d; };
  const readHead = (api, n) => request(api, u.ask.head(idOf(api.ctx), n), (m) => (m.what === 'head' && m.n === n ? m : m.what === 'done' && m.n === n ? null : undefined)), readValue = (api, n) => request(api, u.ask.value(idOf(api.ctx), n), (m) => (m.what === 'value' && m.n === n ? m.v : undefined));
  /** The preset in use: all its steps as stored, and the edit buffer in the step that is most like it. The edit buffer has the name of its preset: with another name the number is not right. */
  async function readCurrent(api) { unit.now = await readValue(api, u.SETUP[NOW][0]); const buffer = await readPreset(api, 0); if (!buffer) throw new Error(NO_ANSWER); const stored = unit.now ? await readPreset(api, unit.now) : null, fits = !!stored && X.textOf(stored) === X.textOf(buffer); if (fits) unit.target = unit.now - 1; return u.mergeStep(fits ? stored : null, buffer); }

  // ------------------------------------------------------------------ live changes
  const whole = (ctx, d) => { unit.dumpAt = clock(); unit.sentAt = Date.now(); return Object.assign(u.editMessages(idOf(ctx), d), { sendKey: 'preset:edit' }); };
  /** The unit sets the values of a style by itself. The editor reads the edit buffer (and the setup when one of its styles was changed) when the changes stop. */
  function readSoon(what) {
    clearTimeout(unit.timer); unit.reads.add(what); const g = unit.g; if (!g) return; const again = () => { unit.timer = setTimeout(go, 500); unit.timer?.unref?.(); };
    const go = async () => {
      unit.timer = null; if (g.destroyed || !g.connected || g.job) return; if (Date.now() - unit.sentAt < 400) { again(); return; } const at = unit.sentAt, api = { g, ctx: g.ctx }, got = {};
      try { for (const k of unit.reads) got[k] = await (k === 'setup' ? readSetup(api) : readPreset(api, 0)); } catch { return; } if (at !== unit.sentAt) { again(); return; } unit.reads.clear(); const d = got.preset && g.objectData?.preset && Uint8Array.from(g.objectData.preset);
      if (d) { range(u.VALUES).forEach((i) => u.setVal(d, i, u.valAt(got.preset, 0, i))); g.setObjectData('preset', d, { edit: true, key: 'style', sent: true }); } if (got.setup && g.objectData?.setup) g.setObjectData('setup', got.setup, { edit: true, key: 'style', sent: true });
    }; again();
  }
  /** One value by its own message. For a moment after a whole send everything goes whole: what waits in the queue would undo a single value. */
  function live(p, _v, d, ctx) {
    if (p.key === 'steps' || p.key.startsWith('tag')) return []; /* only stored */ if (P.LOADS.has(p.index)) readSoon('preset'); if (p.id === null || clock() - unit.dumpAt < 1500) return whole(ctx, d); unit.sentAt = Date.now();
    /* after the notes of HardTune the scale once more: only then the unit uses them */ return Object.assign([u.valueMessage(idOf(ctx), p.id, u.val(d, p.index)), ...(p.index === NOTES ? [u.valueMessage(idOf(ctx), u.PRESET[SCALE][0], u.val(d, SCALE))] : [])], { sendKey: `preset:${p.id}` });
  }
  const wholeSetup = (ctx, d) => Object.assign(u.setupMessages(idOf(ctx), keepOwn(d)), { sendKey: 'setup:all' });
  function liveSetup(p, _v, d, ctx) { unit.sentAt = Date.now(); if (P.SETUP_LOADS.has(p.index)) readSoon('setup'); if (P.SETUP_TOUCHES.has(p.index)) readSoon('preset'); if (p.id === null || clock() - unit.setupAt < 1000) { unit.setupAt = clock(); return wholeSetup(ctx, d); } return Object.assign([u.valueMessage(idOf(ctx), p.id, u.setupVal(d, p.index))], { sendKey: `setup:${p.id}` }); }
  const change = (ctx, n) => { const c = (ctx?.channel ?? 0) & 15; return [Uint8Array.of(0xb0 | c, bank, n >> 7), Uint8Array.of(0xc0 | c, n & 127)]; };

  // ------------------------------------------------------------------ storing, the backup, Put back
  /** What messages write into the memory: [{what, n, data, msgs}]. Place 0 is the edit buffer. */
  const writes = (msgs) => { const w = new Map(); for (const q of u.join(msgs)) if (q.n || q.what === 'setup') w.set(`${q.what}${q.n}`, q); return [...w.values()]; };
  const nameOne = (q) => (q.what === 'setup' ? 'the setup' : `preset ${q.n}`), textFor = (w) => { if (w.length === 1) return nameOne(w[0]); const n = w.filter((q) => q.what === 'preset').length; return [n ? `${n} preset${n === 1 ? '' : 's'}` : '', w.length > n ? 'the setup' : ''].filter(Boolean).join(' and '); };
  const messages = (id, q) => (q.what === 'setup' ? u.setupMessages(id, keepOwn(q.data)) : u.presetMessages(id, q.n, q.data)), readOne = (api, q) => (q.what === 'setup' ? readSetup(api) : readPreset(api, q.n));
  async function keep(g, name, msgs, notes) { if (!g.host?.library?.put) return; await g.host.library.put({ device: g.entry.id, name, bytes: flat(msgs), kind: 'sysex', notes: `${UNIT}, ${new Date().toLocaleString()}: ${notes}` }); g.emit?.('library'); }
  /** Before a write: read what it replaces, into the Branch Library and for "Put back". */
  async function beforeWrite(api, msgs) {
    const w = writes(msgs), undo = []; if (!w.length) return true; for (const q of w) { const data = await readOne(api, q); if (data) undo.push({ what: q.what, n: q.n, data }); } if (!undo.length) return true;
    await keep(api.g, `Before a store: ${textFor(undo)}`, undo.flatMap((q) => messages(idOf(api.ctx), q)), 'what a store replaced. Send it to put it back.'); unit.undo.push(undo); if (unit.undo.length > 20) unit.undo.shift(); return true;
  }
  const alike = (q, d) => !!d && (q.what === 'setup' ? range(u.SETTINGS).every((i) => P.SETUP_KEPT.includes(i) || u.setupVal(u.cleanSetup(q.data), i) === u.setupVal(d, i)) : equal(q.data, d));
  /** Read back what was stored; what is different is stored once more. */
  async function check(api, w) { const lost = [], unread = []; for (const q of w) { try { if (q.what === 'setup') for (const m of messages(X.ANY, q)) await api.g.client.send(m); /* a file can bring another SysEx ID: the unit always hears 7F */ if (alike(q, await readOne(api, q))) continue; for (const m of messages(idOf(api.ctx), q)) await api.g.client.send(m); if (!alike(q, await readOne(api, q))) lost.push(nameOne(q)); } catch { unread.push(nameOne(q)); break; } } return { lost, unread }; }
  const afterSend = (api, msgs) => check(api, writes(msgs));
  const putBack = {
    label: 'Put back', title: 'Undo the last store: write what it replaced', available: () => unit.undo.length > 0,
    run: async (api) => {
      const last = unit.undo.at(-1); if (!last || !(await api.confirm('Put back', `Write back what the last store replaced: ${textFor(last)}?`, 'Put back'))) return false;
      for (const q of last) for (const m of messages(idOf(api.ctx), q)) await api.g.client.send(m); unit.undo.splice(unit.undo.indexOf(last), 1); const r = await check(api, last);
      if (r.lost.length || r.unread.length) { api.toast(`Not put back: ${[...r.lost, ...r.unread].join(', ')}.`, 'warn', 10000); return true; } api.toast('The last store is undone.', 'good'); api.g.emit?.('refresh'); return true;
    },
  };
  const nameIn = (ctx, n) => String(ctx?.names?.preset?.get?.(`0:${n}`) || '').trim(), storeSlot = (i, ctx, d) => u.presetMessages(idOf(ctx), i + 1, u.clean(d));

  // ------------------------------------------------------------------ the pages
  const presetObject = {
    key: 'preset', page: 'Preset', icon: '♫', label: 'Preset', size: u.SIZE, init: () => u.initPreset(), params: P.presetParams, cols: 4, sections: P.SECTIONS, layout: P.LAYOUT, groupInfo: P.GROUPS, namesFrom: ['preset'], category: () => 'none', patchKinds: ['effect'], toCommon: P.toCommon, fromCommon: P.fromCommon,
    sendParam: live, name: X.nameOf, setName: u.setName, nameField: { length: X.NAME, chars: u.chars, get: X.textOf, set: u.setName, help: 'Up to 15 characters. The unit takes a new name with Store' },
    note: 'Changes play at once and are not stored. ' + storeNote, target: { label: 'Preset', title: 'The preset for Send as a file', options: (ctx) => programChoices(ctx, { object: 'preset', count: PRESETS, label: (n) => String(n + 1) }), value: () => unit.target, set: (v) => { unit.target = Number(v); } },
    fetch: readCurrent, toSyx: (d, ctx) => flat(u.presetMessages(idOf(ctx), unit.target + 1, u.clean(d))), fromSyx: (msgs) => u.join(msgs).find((q) => q.what === 'preset')?.data ?? null,
    sendAll: { label: 'Send', title: 'Send the shown step: heard, not stored', memory: false, build: (d, ctx) => Array.from(whole(ctx, d)) }, actions: [putBack],
    slots: {
      label: 'Presets', banks: [[0, `Presets 1-${PRESETS}`]], count: () => PRESETS, slotLabel: (_b, i) => String(i + 1), scanNote: () => `It takes about ${scanTime} seconds. The sound does not change.`, name: X.nameOf,
      fetch: async (api, _b, i) => { const d = await readPreset(api, i + 1); if (!d) throw new Error(`Preset ${i + 1} is empty.`); unit.target = i; return d; },
      scanBank: async (api, _b, onName, stop) => { for (const i of range(PRESETS)) { if (stop?.()) return; const m = await readHead(api, i + 1); onName(i, m ? String.fromCharCode(...m.name.filter(Boolean)).trim() : ''); } },
      store: (_b, i, ctx, d) => storeSlot(i, ctx, d), stored: async (api, _b, i, d) => { const r = await check(api, u.join(storeSlot(i, api.ctx, d))); if (r.unread.length) throw new Error('No answer.'); return !r.lost.length; },
      storeQuestion: (_b, i, ctx, d) => { const was = nameIn(ctx, i), n = X.countOf(d); return `Store "${X.nameOf(d)}"${n > 1 ? ` with its ${n} steps` : ''} as preset ${i + 1}? It replaces ${was ? `"${was}"` : 'what is there'}.`; },
      recall: (_b, i, ctx) => { unit.now = i + 1; return change(ctx, i); }, note: 'Play uses a program change on the MIDI channel of this page.',
    },
  };
  const setupObject = {
    key: 'setup', page: 'Setup', icon: '⚙', label: 'Setup', size: u.SETUP_SIZE, init: u.initSetup, params: P.setupParams, cols: 4, mainlib: false, generator: false, namesFrom: ['preset'], sections: P.SETUP_SECTIONS, layout: P.SETUP_LAYOUT,
    sendParam: liveSetup, note: `Changes work at once. ${setupNote}`, fetch: readSetup, toSyx: (d, ctx) => flat(u.setupMessages(idOf(ctx), d)), fromSyx: (msgs) => u.join(msgs).find((q) => q.what === 'setup')?.data ?? null,
    sendAll: { label: 'Send', title: 'Send the whole setup', question: () => 'Replace the whole setup of the unit? The editor keeps the old one in the Branch Library.', build: (d, ctx) => u.setupMessages(idOf(ctx), keepOwn(d)) }, actions: [putBack],
  };

  // ------------------------------------------------------------------ files and the definition
  function describe(raw) {
    const m = u.parse(raw); if (!m) return null; const place = m.n ? ` ${m.n}` : ' in use';
    return { ask: `${UNIT} request: ${m.of === 'value' ? `value ${m.n}` : m.of === 'setup' ? 'setup' : `preset${place}`}`, head: m.what === 'head' ? `${UNIT} preset${place} "${String.fromCharCode(...m.name.filter(Boolean)).trim()}", ${m.count} step${m.count === 1 ? '' : 's'}` : '', part: `${UNIT} preset, part ${m.k + 1}`, setupPart: `${UNIT} setup, part ${m.k + 1}`, value: `${UNIT}: value ${m.n} is ${m.v}`, done: `${UNIT}: ${X.RESULTS[m.code] || `answer ${m.code}`}`, broken: `${UNIT}: damaged message` }[m.what] || (DANGER[m.op] ? `${UNIT}: ${DANGER[m.op]}` : `${UNIT} message ${m.op?.toString(16)}h`);
  }
  const libraryItems = (msgs) => u.join(msgs).map((q, i) => (q.what === 'setup' ? { key: `u-${i}`, label: 'Setup', name: '', object: 'setup', data: q.data, msgs: q.msgs } : { key: `p${q.n}-${i}`, label: q.n ? `Preset ${q.n}` : 'Edit buffer', name: X.nameOf(q.data), object: 'preset', data: q.data, msgs: q.msgs }));
  const sendQuestion = (msgs) => { const w = writes(msgs); return w.length ? { title: 'Store', ok: 'Send', text: `This replaces ${textFor(w)}.`, more: 'The editor reads what is replaced first and keeps it in the Branch Library.' } : null; };
  const refused = (raw) => { const m = u.parse(raw); return DANGER[m?.op] ? 'message(s) that delete a preset, update or test the unit' : m?.what === 'broken' ? 'message(s) that are damaged' : m?.what === 'other' ? 'message(s) of an unknown kind' : m?.what === 'value' && !(u.PRESET.some(([i]) => i === m.n) || u.SETUP.some(([i]) => i === m.n)) ? 'message(s) for values the unit does not have' : null; };
  /** The ID of the unit goes into messages of files. */
  const rewriteOnSend = (raw, ctx) => { const m = u.parse(raw); if (!m || !ctx || m.id === idOf(ctx)) return null; const out = Uint8Array.from(raw); out[4] = idOf(ctx); return [out]; };
  /** The parts of a complete dump: the editor can read a part that did not come later (partsdump.js). Empty places are left out. */
  const dumpSpec = (g) => ({
    text: `${PRESETS} presets and the setup. Over MIDI cables it takes about ${minutes} minutes, over USB less. The sound does not change.`, name: 'Everything', what: 'all presets and the setup', notes: `${UNIT}: all presets and the setup. Send it to put them back.`,
    plan: () => { const api = { g, ctx: g.ctx }, id = idOf(g.ctx); return [{ label: 'Setup', read: async () => flat(u.setupMessages(id, await readSetup(api))) }, ...range(PRESETS).map((n) => ({ label: `Preset ${n + 1}`, read: async () => { const d = await readPreset(api, n + 1); if (!d) return null; g.setSlotName?.('preset', 0, n, X.nameOf(d)); return flat(u.presetMessages(id, n + 1, d)); } }))]; },
  });
  const completeDump = (g) => partsDump(g, dumpSpec(g)), missingParts = (g, entry) => partsDump(g, dumpSpec(g), entry);
  /** The pause after a message: longer after the last part of a preset, when the unit loads or stores it. */
  const pace = { n: 0, last: 0 };
  const gapAfter = (b) => { const s = b[0] & 0xf0; if (s === 0xc0) return 300; const m = b[0] === 0xf0 ? u.parse(b) : null; if (m?.what === 'head') { pace.n = m.n; pace.last = u.PACKETS * m.count - 1; return 5; } if (m?.what === 'part') return m.k === pace.last ? (pace.n ? 400 : 60) : 3; return m?.what === 'setupPart' ? (m.k === u.SETUP_PACKETS - 1 ? 300 : 3) : m?.what === 'value' ? 5 : 0; };

  const M = { UNIT, u, P, unit, dumpSpec, parse: u.parse, writes, beforeWrite, afterSend, putBack, live, liveSetup, readCurrent, readPreset, readSetup, refused, describe, libraryItems, sendQuestion, gapAfter, presetObject, setupObject }, model = u.MODEL.toString(16);
  const def = {
    unitSetup, coverage, sysex: { manufacturer: [0x00, 0x01, 0x38], model: u.MODEL, deviceIdDefault: 0 }, identity: (r) => r[5] === 0 && r[6] === 1 && r[7] === 0x38 && r[8] === u.MODEL, keyboard: false, controllers: false, panic: false, minGap: 2, gapAfter, describe, recognise: u.isOurs, isOwn: u.isOurs, isRequest: (raw) => u.parse(raw)?.what === 'ask',
    missingParts, completeDump, completeDumpTitle: 'Read all presets and the setup and save them in the Branch Library', skipOnSend: refused, rewriteOnSend, simulate: u.simulate, libraryItems, sendQuestion, beforeWrite, afterSend, objects: [presetObject, setupObject],
    midiNotes: [
      `SysEx F0 00 01 38 <SysEx ID> ${model} <command> <data> F7. Numbers have seven bits in a byte, the high ones first: a preset number two bytes, a value four.`,
      `Requests: 45 <preset 1-${PRESETS}, 0 = edit buffer>, 46 the same but only its name, 15 00 the setup, 47 <number> one value. The unit answers with 20 and 21, 20, 13 and 22. An empty preset gives 34 02.`,
      `Command 22 also sets one value. There is no answer. The unit gives the preset in use as value ${u.SETUP[NOW][0]}.`,
      'After a whole preset or setup the unit answers 34 01.', `Bank select CC ${bank} with 0 to ${PRESETS - 1 >> 7}, then a program change: preset 1 to ${PRESETS}.`, 'The editor does not send 50 (deletes a preset), 51 to 53 (update), 54, 55, 57, 7A and 7E (service and tests).',
    ],
  };
  return { def, M };
}
