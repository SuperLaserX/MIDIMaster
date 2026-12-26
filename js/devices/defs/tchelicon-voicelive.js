// TC-Helicon VoiceLive (OS 1.30), a vocal harmony, effects and pitch correction pedal; see docs/devices/tchelicon-voicelive.md.
// Messages, memory and simulator: tchelicon-voicelive-common.js; the controls and the translator: tchelicon-voicelive-preset.js.
import { partsDump } from '../generic/partsdump.js';
import { programChoices } from '../generic/program-list.js';
import * as X from './tchelicon-voicelive-common.js';
import * as P from './tchelicon-voicelive-preset.js';

const { PRESETS, SONGS, ask, equal, idOf, parse, range } = X, UNIT = 'VoiceLive', flat = (msgs) => Uint8Array.from(msgs.flatMap((m) => Array.from(m)));
const unit = { target: 0, song: 0, undo: [], dumpAt: -1e9, sentAt: 0 }; let session; const watched = new WeakSet(), forget = () => { unit.undo = []; };
const same = (ctx) => { if (ctx && ctx.loaded !== session) { session = ctx.loaded; forget(); } return unit; }, now = () => globalThis.performance?.now?.() ?? Date.now(), chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const NO_ANSWER = `No answer. Connect both MIDI cables. On the ${UNIT}, set the MIDI filter to Off and compare the SysEx ID (SYXID) with the one here.`;

// ------------------------------------------------------------------ reading
async function request(api, bytes, ok, timeout = 1500) {
  same(api.ctx); watch(api.g); for (let k = 0; k < 2; k++) { try { const r = await api.g.client.request(bytes, { match: (_m, raw) => !!ok(raw), timeout }); return ok(r.raw ?? r); } catch { /* once more */ } } throw new Error(NO_ANSWER);
}
const is = (what, n) => (raw) => { const m = parse(raw); return m?.what === what && (n === undefined || m.n === n) ? m : null; };
/** n = 0: the edit buffer, or the song that plays. */
const readPreset = async (api, n) => X.clean((await request(api, ask.preset(idOf(api.ctx), n), is('preset', n))).data), readSong = async (api, n) => X.cleanSong((await request(api, ask.song(idOf(api.ctx), n), is('song', n))).data), readSetup = async (api) => (await request(api, ask.setup(idOf(api.ctx)), is('setup'))).data;
/** A change on the panel comes as controllers or a program change: the editor then reads the edit buffer. */
function watch(g) {
  if (!g?.transport?.on || watched.has(g)) return; watched.add(g); let timer = null, setup = false;
  const follow = () => { clearTimeout(timer); timer = setTimeout(async () => { if (g.destroyed || !g.connected || g.job || !g.unitHolds?.has('preset')) return; if (Date.now() - unit.sentAt < 700) { follow(); return; } const api = { g, ctx: g.ctx }; try { g.setObjectData('preset', await readPreset(api, 0), { fromUnit: true }); if (setup && g.unitHolds.has('setup')) g.setObjectData('setup', await readSetup(api), { fromUnit: true }); setup = false; } catch { /* the next change */ } }, 500); timer?.unref?.(); };
  const SETUP_CC = [47, 48, 49, 50, 54, 57, 44, 60, 80, 81, 82, 83, 85, 86, 87, 10, 13, 102, 103];
  const off = g.transport.on('connection', forget), lost = g.transport.on('traffic', (e) => { const s = e?.data?.[0] & 0xf0; if (e?.dir !== 'in' || (s !== 0xb0 && s !== 0xc0) || Date.now() - unit.sentAt < 400) return; if (s === 0xb0 && SETUP_CC.includes(e.data[1])) setup = true; follow(); });
  g.on?.('destroyed', () => { clearTimeout(timer); forget(); off?.(); lost?.(); });
}

// ------------------------------------------------------------------ live changes
const whole = (ctx, d) => { unit.dumpAt = now(); unit.sentAt = Date.now(); return Object.assign([X.presetMessage(idOf(ctx), 0, X.clean(d))], { sendKey: 'preset:edit' }); };
/** One value by its own message. For a moment after a whole send everything goes whole: a value that waits before it in the queue would be undone by it. */
function live(p, _v, d, ctx) { if (p.id === null || now() - unit.dumpAt < 1500) return whole(ctx, d); unit.sentAt = Date.now(); return Object.assign([X.valueMessage(idOf(ctx), 0, p.id, X.val(X.clean(d), p.id))], { sendKey: `preset:${p.id}` }); }
const liveSetup = (p, _v, d, ctx) => { unit.sentAt = Date.now(); return Object.assign([X.valueMessage(idOf(ctx), 1, p.id, X.setupVal(d, p.id))], { sendKey: `setup:${p.id}` }); };
const change = (ctx, n) => Uint8Array.from([0xc0 | chOf(ctx), n]);

// ------------------------------------------------------------------ storing, the backup, Put back
const KINDS = { preset: { read: readPreset, message: X.presetMessage, text: (n) => `preset ${n}`, clean: X.clean }, song: { read: readSong, message: X.songMessage, text: (n) => `song ${n}`, clean: X.cleanSong }, setup: { read: readSetup, message: (id, _n, d) => X.setupMessage(id, d), text: () => 'the setup', clean: (d) => Uint8Array.from(d) } };
/** What messages write into the memory: [{kind, n, data}]. Place 0 is the edit buffer. */
function writes(msgs) { const w = new Map(); for (const m of msgs.map(parse)) if (m && KINDS[m.what] && (m.n || m.what === 'setup')) w.set(`${m.what}${m.n ?? ''}`, { kind: m.what, n: m.n, data: KINDS[m.what].clean(m.data) }); return [...w.values()]; }
const textFor = (w) => (w.length === 1 ? KINDS[w[0].kind].text(w[0].n) : ['preset', 'song', 'setup'].map((k) => [k, w.filter((q) => q.kind === k).length]).filter(([, n]) => n).map(([k, n]) => (k === 'setup' ? 'the setup' : `${n} ${k}${n === 1 ? '' : 's'}`)).join(', '));
async function keep(g, name, msgs, notes) { if (!g.host?.library?.put) return; await g.host.library.put({ device: g.entry.id, name, bytes: flat(msgs), kind: 'sysex', notes: `${UNIT}, ${new Date().toLocaleString()}: ${notes}` }); g.emit?.('library'); }
/** Before a write: read what it replaces, into the Branch Library and for "Put back". */
async function beforeWrite(api, msgs) {
  const w = writes(msgs); if (!w.length) return true; const undo = []; for (const q of w) undo.push(KINDS[q.kind].message(idOf(api.ctx), q.n, await KINDS[q.kind].read(api, q.n)));
  await keep(api.g, `Before a store: ${textFor(w)}`, undo, 'what a store replaced. Send it to put it back.'); unit.undo.push(undo); if (unit.undo.length > 20) unit.undo.shift(); return true;
}
/** The unit protects some values of the setup itself: its SysEx ID, the current preset and song, the pedal calibration. */
const OWN = [24, 25, 26, 45, 46, 51, 52, 53, 54], alike = (kind, a, b) => (kind === 'setup' ? range(X.SETTINGS).every((i) => OWN.includes(i) || X.setupVal(a, i) === X.setupVal(b, i)) : equal(a, b));
/** Read back what was stored; what is different is stored once more. */
async function afterSend(api, msgs) {
  const w = writes(msgs), lost = [], unread = [];
  for (const q of w) { const K = KINDS[q.kind]; try { if (alike(q.kind, await K.read(api, q.n), q.data)) continue; await api.g.client.send(K.message(idOf(api.ctx), q.n, q.data)); if (!alike(q.kind, await K.read(api, q.n), q.data)) lost.push(K.text(q.n)); } catch { unread.push(K.text(q.n)); break; } } return { lost, unread };
}
const putBack = {
  label: 'Put back', title: 'Undo the last store: write what it replaced', available: () => unit.undo.length > 0,
  run: async (api) => {
    const last = unit.undo.at(-1); if (!last || !(await api.confirm('Put back', `Write back what the last store replaced: ${textFor(writes(last))}?`, 'Put back'))) return false;
    for (const m of last) await api.g.client.send(m); unit.undo.splice(unit.undo.indexOf(last), 1); const r = await afterSend(api, last);
    if (r.lost.length || r.unread.length) { api.toast(`Not put back: ${[...r.lost, ...r.unread].join(', ')}.`, 'warn', 10000); return true; } api.toast('The last store is undone.', 'good'); api.g.emit?.('refresh'); return true;
  },
};
const nameIn = (ctx, key, n) => String(ctx?.names?.[key]?.get?.(`0:${n}`) || '').trim();
const slots = (kind, key, count, label, more) => {
  const K = KINDS[kind], store = (i, ctx, d) => [K.message(idOf(ctx), i + 1, K.clean(d))];
  return {
    label, banks: [[0, `${label} 1-${count}`]], count: () => count, slotLabel: (_b, i) => String(i + 1), scanNote: () => (kind === 'preset' ? 'It takes about 20 seconds. The sound does not change.' : 'It takes about 5 seconds.'),
    fetch: (api, _b, i) => K.read(api, i + 1), scanBank: async (api, _b, onName, stop) => { for (const i of range(count)) { if (stop?.()) return; onName(i, more.name(await K.read(api, i + 1))); } },
    store: (_b, i, ctx, d) => store(i, ctx, d), stored: async (api, _b, i, d) => { const r = await afterSend(api, store(i, api.ctx, d)); if (r.unread.length) throw new Error('No answer.'); return !r.lost.length; },
    storeQuestion: (_b, i, ctx, d) => { const was = nameIn(ctx, key, i); return `Store "${more.name(d)}" as ${kind} ${i + 1}? It replaces ${was ? `"${was}"` : `that ${kind}`}.`; }, ...more,
  };
};

// ------------------------------------------------------------------ the pages
const presetObject = {
  key: 'preset', page: 'Preset', icon: '♫', label: 'Preset', size: X.SIZE, init: () => X.initPreset(), params: P.presetParams, cols: 4, sections: P.SECTIONS, groupInfo: P.PRESET_GROUPS, namesFrom: ['preset'], category: () => 'none', patchKinds: ['effect'], toCommon: P.toCommon, fromCommon: P.fromCommon,
  layout: [...range(4).map((v) => ({ group: `Voice ${v + 1}` })), { group: 'Harmony', wide: true }, { group: 'Envelope' }, { group: 'Humanize' }, { group: 'Lead and thickening', wide: true }, { group: 'Effects' }, { group: 'Reverb sends' }, { group: 'Delay sends' }, { group: 'Reverb' }, { group: 'Delay' }, { group: 'Pitch correction', wide: true }, { group: 'Custom correction scale', wide: true }, { group: 'Pedal and button' }, ...range(4).map((v) => ({ group: `Voice ${v + 1} for each sung note`, wide: true }))],
  sendParam: live, name: X.nameOf, setName: X.setName, nameField: { length: X.NAME, get: (d) => X.textOf(d, 0, X.NAME), set: X.setName, help: 'Up to 12 characters', send: (d, ctx) => whole(ctx, d) },
  note: 'Changes play at once and are not stored. Store keeps them.', target: { label: 'Preset', title: 'The preset for Send as a file', options: (ctx) => programChoices(ctx, { object: 'preset', count: PRESETS, label: (n) => String(n + 1) }), value: () => unit.target, set: (v) => { unit.target = Number(v); } },
  fetch: (api) => readPreset(api, 0), receive: (raw) => { const m = parse(raw); return m?.what === 'preset' && !m.n ? X.clean(m.data) : null; },
  toSyx: (d, ctx) => X.presetMessage(idOf(ctx), unit.target + 1, X.clean(d)), fromSyx: (msgs) => { const m = msgs.map(parse).find((q) => q?.what === 'preset'); return m ? X.clean(m.data) : null; },
  sendAll: { label: 'Send', title: 'Send the whole preset: heard, not stored', memory: false, build: (d, ctx) => [X.presetMessage(idOf(ctx), 0, X.clean(d))] }, actions: [putBack],
  slots: slots('preset', 'preset', PRESETS, 'Presets', { name: X.nameOf, fetch: (api, _b, i) => { unit.target = i; return readPreset(api, i + 1); }, recall: (_b, i, ctx) => [change(ctx, i)], note: 'Play uses a program change on the MIDI channel. In Song mode the unit takes program changes as songs.' }),
};
const songObject = {
  key: 'song', page: 'Songs', icon: '☰', label: 'Song', size: X.SONG_SIZE, init: () => X.initSong(), params: P.songParams, cols: 6, notLive: true, mainlib: false, generator: false, namesFrom: ['preset'], name: X.songName, setName: X.setSongName, nameField: { length: X.SONG_NAME, get: (d) => X.textOf(d, 0, X.SONG_NAME), set: X.setSongName, help: 'Up to 16 characters' },
  sections: [{ key: 'song', label: 'Song' }], layout: [{ group: 'Song', wide: true }, { group: 'Presets of the song', wide: true }, ...P.STEP_CARDS.map((group) => ({ group, wide: true }))],
  groupInfo: Object.fromEntries(P.STEP_CARDS.map((t) => [t, { wide: true, steps: { lanes: { Harmony: 'Scale or chord', Root: 'Root' } }, note: 'Each step can set a scale (Maj1 to Cust) or a chord (Maj to Sus7) with its root. It counts only when the preset of the step has the same mode. "Own" keeps what the preset has.' }])),
  note: 'A song goes through presets step by step. Changes stay here until you send or store them.', fetch: (api) => readSong(api, 0), receive: (raw) => { const m = parse(raw); return m?.what === 'song' && !m.n ? X.cleanSong(m.data) : null; },
  toSyx: (d, ctx) => X.songMessage(idOf(ctx), unit.song + 1, X.cleanSong(d)), fromSyx: (msgs) => { const m = msgs.map(parse).find((q) => q?.what === 'song'); return m ? X.cleanSong(m.data) : null; },
  sendAll: { label: 'Send', title: 'Make this the current song, not stored', memory: false, build: (d, ctx) => [X.songMessage(idOf(ctx), 0, X.cleanSong(d))] }, actions: [putBack],
  slots: slots('song', 'song', SONGS, 'Songs', { name: X.songName, fetch: (api, _b, i) => { unit.song = i; return readSong(api, i + 1); }, recall: (_b, i, ctx) => [change(ctx, i)], note: 'The unit does not send song 50. Play chooses a song only when the unit is in Song mode (hold SONG).' }),
};
const setupObject = {
  key: 'setup', page: 'Setup', icon: '⚙', label: 'Setup', size: X.SETUP_SIZE, init: X.initSetup, params: P.setupParams, cols: 4, mainlib: false, generator: false, namesFrom: ['preset'], sections: [{ key: 'audio', label: 'Audio' }, { key: 'midi', label: 'MIDI and pedals' }],
  layout: [{ group: 'Mix' }, { group: 'Input' }, { group: 'Output', wide: true }, { group: 'Compressor and gate' }, { group: 'Equalizer', wide: true }, { group: 'MIDI' }, { group: 'Keyboard', wide: true }, { group: 'Global' }, { group: 'Pedal and button' }, { group: 'Direct presets' }], groupInfo: { Mix: { note: 'The same as the MIX knobs of the panel.' } },
  sendParam: liveSetup, note: 'Changes work at once.', fetch: readSetup, receive: (raw) => { const m = parse(raw); return m?.what === 'setup' ? m.data : null; }, toSyx: (d, ctx) => X.setupMessage(idOf(ctx), d), fromSyx: (msgs) => msgs.map(parse).find((q) => q?.what === 'setup')?.data ?? null,
  sendAll: { label: 'Send', title: 'Send the whole setup', question: () => 'Replace the whole setup of the unit? The editor keeps the old one in the Branch Library.', build: (d, ctx) => X.setupMessage(idOf(ctx), d) }, actions: [putBack],
};

// ------------------------------------------------------------------ files and the definition
function describe(raw) {
  const m = parse(raw); if (!m) return null; const place = m.n ? ` ${m.n}` : '';
  return { ask: `${UNIT} request: ${m.of}${m.of === 'preset' || m.of === 'song' ? place || ' in use' : ''}`, preset: `${UNIT} preset${place} "${m.data ? X.nameOf(m.data) : ''}"`, song: `${UNIT} song${place} "${m.what === 'song' ? X.songName(m.data) : ''}"`, setup: `${UNIT} setup`, value: `${UNIT}: one value of the ${m.group ? 'setup' : 'preset'}`, maps: `${UNIT}: harmony maps`, stored: `${UNIT}: ${m.ok ? 'received' : 'not received'}`, broken: `${UNIT}: damaged message` }[m.what] || `${UNIT} message ${m.op?.toString(16)}h`;
}
const libraryItems = (msgs) => msgs.map((raw, i) => {
  const m = parse(raw), bytes = [Uint8Array.from(raw)]; if (m?.what === 'preset') { const data = X.clean(m.data); return { key: `p${m.n}-${i}`, label: m.n ? `Preset ${m.n}` : 'Edit buffer', name: X.nameOf(data), object: 'preset', data, msgs: bytes }; }
  if (m?.what === 'song') { const data = X.cleanSong(m.data); return { key: `s${m.n}-${i}`, label: m.n ? `Song ${m.n}` : 'Current song', name: X.songName(data), object: 'song', data, msgs: bytes }; } if (m?.what === 'setup') return { key: `u-${i}`, label: 'Setup', name: '', object: 'setup', data: m.data, msgs: bytes };
  return { key: `x${i}`, label: describe(raw) || 'Other message', name: '', object: null, msgs: bytes };
});
const sendQuestion = (msgs) => { const w = writes(msgs); return w.length ? { title: 'Store', ok: 'Send', text: `This replaces ${textFor(w)}.`, more: 'The editor reads what is replaced first and keeps it in the Branch Library.' } : null; };
/** The parts of a complete dump, each one a message of its own: the editor can read a part that did not come later (partsdump.js). */
const dumpSpec = (g) => ({
  text: `${PRESETS} presets, ${SONGS} songs and the setup. It takes about 30 seconds. The sound does not change.`, name: 'Everything', what: 'all presets, songs and the setup', notes: `${UNIT}: all presets, songs and the setup. Send it to put them back.`,
  plan: () => {
    const api = { g, ctx: g.ctx }, id = idOf(g.ctx);
    return [...range(PRESETS).map((n) => ({ label: `Preset ${n + 1}`, read: async () => { const d = await readPreset(api, n + 1); g.setSlotName?.('preset', 0, n, X.nameOf(d)); return X.presetMessage(id, n + 1, d); } })),
      ...range(SONGS).map((n) => ({ label: `Song ${n + 1}`, read: async () => { const d = await readSong(api, n + 1); g.setSlotName?.('song', 0, n, X.songName(d)); return X.songMessage(id, n + 1, d); } })),
      { label: 'Setup', read: async () => X.setupMessage(id, await readSetup(api)) }];
  },
});
const completeDump = (g) => partsDump(g, dumpSpec(g)), missingParts = (g, entry) => partsDump(g, dumpSpec(g), entry);
const refused = (raw) => { const m = parse(raw); return m?.what === 'broken' ? 'message(s) that are damaged' : m?.what === 'maps' ? 'message(s) with harmony maps, which the unit reads wrongly' : m?.what === 'other' ? 'message(s) of an unknown kind' : null; };
/** The ID of the unit goes into messages of files; values the unit does not have become ones it has. */
function rewriteOnSend(raw, ctx) { const m = parse(raw); if (!m || !KINDS[m.what] || !m.data) return null; const out = KINDS[m.what].message(ctx ? idOf(ctx) : m.id, m.n, KINDS[m.what].clean(m.data)); return equal(out, Uint8Array.from(raw)) ? null : [out]; }
const gapAfter = (b) => { const s = b[0] & 0xf0; if (s === 0xc0) return 300; const m = b[0] === 0xf0 ? parse(b) : null; return m?.what === 'preset' || m?.what === 'song' ? (m.n ? 400 : 60) : m?.what === 'setup' ? 500 : m?.what === 'value' ? 8 : 0; };

export const M = { UNIT, unit, dumpSpec, parse, writes, beforeWrite, afterSend, putBack, watch, live, liveSetup, rewriteOnSend, refused, describe, libraryItems, sendQuestion, gapAfter, presetObject, songObject, setupObject };
export const def = {
  unitSetup: [
    { name: 'MIDI cables', value: 'Both, IN and OUT', where: 'On the back', need: 'reading.', required: true },
    { name: 'M.Flt', value: 'Off', where: 'Utilities, MIDI page with M.Flt', need: 'everything: the unit can ignore SysEx.', required: true, more: 'P (program changes) also works. SX and P+SX stop the editor.' },
    { name: 'SYXID', value: 'The device ID of this page', where: 'Utilities, MIDI page with MidiChan', need: 'everything.', required: true, more: 'It is 0 when the unit is new.' },
    { name: 'MidiChan', value: 'The MIDI channel of this page', where: 'Utilities, MIDI page with MidiChan', need: 'Play and program changes.' },
    { name: 'CC-Ctrl', value: 'On', where: 'Utilities, MIDI page with CC-Ctrl', need: 'following the panel.' },
  ],
  coverage: 'Edits presets with their four voices, harmony, effects, pitch correction and custom harmonies, the songs and the setup. A change plays at once. Reads, stores and loads the 99 presets and songs 1 to 49, and follows changes on the panel. OS 1.30. Checked with the unit\'s own OS in an emulator, not on hardware.',
  sysex: { manufacturer: [0x00, 0x01, 0x38], model: 0x4e, deviceIdDefault: 0 }, identity: false, keyboard: false, controllers: false, panic: false, minGap: 2, gapAfter, describe, recognise: X.isOurs, isOwn: X.isOurs, isRequest: (raw) => parse(raw)?.what === 'ask',
  missingParts, completeDump, completeDumpTitle: 'Read all presets, songs and the setup and save them in the Branch Library', skipOnSend: refused, rewriteOnSend, simulate: X.simulate, libraryItems, sendQuestion, beforeWrite, afterSend, objects: [presetObject, songObject, setupObject],
  midiNotes: [
    'SysEx F0 00 01 38 <SysEx ID> 4E <type> <data> F7. A word of 24 bits travels as four bytes of seven bits, the low ones first.',
    'Requests: 45 <preset 1-99, 0 = edit buffer> 00, 14 <song 1-49, 0 = current>, 15 00 the setup, 47 <0 preset, 1 setup> <number> one value. The unit answers with 20, 12, 13 and 22. Type 22 also sets one value.',
    'After a preset or a song the unit answers 34 01. The setup has no answer; the display shows "Success!".',
    'The unit does not change its SysEx ID by SysEx. Type 31 (harmony maps) gives all four voices the map of the first voice, so the editor sends the whole preset.',
    'Program change 0 to 98 loads preset 1 to 99, in Song mode a song. The unit sends controllers and program changes when you use its panel.',
  ],
};
export default def;
