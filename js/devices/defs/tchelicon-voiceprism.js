// TC-Helicon VoicePrism Plus (OS 1.05), a vocal harmony, effects and voice modelling processor; see docs/devices/tchelicon-voiceprism.md.
// Messages, memory and simulator: tchelicon-voiceprism-common.js; the controls and the translator: tchelicon-voiceprism-preset.js.
import { programChoices } from '../generic/program-list.js';
import * as X from './tchelicon-voiceprism-common.js';
import * as P from './tchelicon-voiceprism-preset.js';

const { PRESETS, SONGS, equal, parse, range } = X, UNIT = 'VoicePrism Plus', flat = (msgs) => Uint8Array.from(msgs.flatMap((m) => Array.from(m)));
/** What the editor knows of the unit, for one connection. `edit`: the preset as the editor sent it last; null: not known. */
const unit = { target: 0, song: 0, edit: null, presets: new Map(), songs: new Map(), undo: [], ch: null }; let session; const watched = new WeakSet();
const forget = () => { unit.edit = null; unit.presets.clear(); unit.songs.clear(); unit.undo = []; }, same = (ctx) => { if (ctx && ctx.loaded !== session) { session = ctx.loaded; forget(); } return unit; }, chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const keepItem = (q) => { if (q.n !== null) (q.kind === 'preset' ? unit.presets : unit.songs).set(q.n, q.data); };
/** What leaves changes what the editor knows: a store, a program change, a file. */
function watch(g) {
  if (!g?.transport?.on || watched.has(g)) return; watched.add(g); const off = g.transport.on('connection', forget), lost = g.transport.on('traffic', (e) => { const b = e?.data; if (e?.dir === 'in' || !b) return; if ((b[0] & 0xf0) === 0xc0) unit.edit = null; });
  g.on?.('destroyed', () => { forget(); off?.(); lost?.(); });
}

// ------------------------------------------------------------------ reading: the unit sends only from its own page
const STEPS_FOR = Object.fromEntries([['preset', 'the DUMP PRESET knob to the preset'], ['presets', 'the DUMP PRESET knob past 128, to all presets'], ['song', 'the DUMP SONG knob to the song'], ['songs', 'the DUMP SONG knob to all songs']].map(([k, t]) => [k, `On the unit press UTILITY and go to MIDI DUMP. Turn ${t}, then press the knob.`]));
/** Wait for a dump. `take(item)` gets each whole preset or song; a value ends the wait. A dump that stops ends it after two seconds with `over()`. */
function waitFor(api, what, take, { stop, over } = {}) {
  const tr = api.g?.transport; if (!tr?.on) return Promise.reject(new Error('No MIDI input is open.')); same(api.ctx); watch(api.g); api.toast?.(`${STEPS_FOR[what]} The editor waits for it.`, 'info', 20000);
  return new Promise((resolve, reject) => {
    let off = null, tick = null, until = Date.now() + 90000, last = 0, held = []; const finish = (f, v) => { clearInterval(tick); off?.(); f(v); };
    tick = setInterval(() => { if (stop?.()) finish(resolve, null); else if (last && Date.now() - last > 2000 && over?.() !== undefined) finish(resolve, over()); else if (Date.now() > until) finish(reject, new Error(`Nothing arrived. ${STEPS_FOR[what]}`)); }, 250);
    off = tr.on('sysex', (raw) => { const m = parse(raw); if (!m) return; until = Date.now() + 20000; last = Date.now(); held.push(Uint8Array.from(raw)); if (m.what !== 'store' && m.what !== 'songstore') return; const { items } = X.collect(held); held = []; for (const q of items) { keepItem(q); const v = take(q); if (v !== undefined) { finish(resolve, v); return; } } });
    if (tr.sim?.panel && typeof tr._reply === 'function') tr.sim.panel(what).forEach((m) => tr._reply(m, 200)); // the demo's page
  });
}
const readings = {};
/** All presets or all songs, once for each connection. Two readers share one wait. */
async function need(api, kind, stop) {
  same(api.ctx); const map = unit[`${kind}s`], total = kind === 'preset' ? PRESETS : SONGS; if (map.size >= total) return true;
  readings[kind] ||= waitFor(api, `${kind}s`, (q) => (q.kind === kind && map.size >= total ? true : undefined), { stop, over: () => (map.size > 1 ? true : undefined) }).finally(() => { readings[kind] = null; }); return !!(await readings[kind]);
}

// ------------------------------------------------------------------ sending
const whole = (ctx, d) => { same(ctx).edit = Uint8Array.from(d); return Object.assign(X.presetMessages(d), { sendKey: null }); }, KEPT = (g, p) => g === 0 && p === 0;
/** Only what differs from what the unit has. When that is not known, the whole preset. Each message counts: the queue must drop none. */
function live(_p, _v, d0, ctx) { const d = X.clean(d0), was = same(ctx).edit; if (!was) return whole(ctx, d); const out = X.changes(X.PRESET, was, d, KEPT); unit.edit = d; return Object.assign(out, { sendKey: null }); }
const setupMessage = (p, d) => { const e = X.SETUP.groups.find((q) => q.list.some((x) => x.o === p.offset)); return X.valueMessage(X.SETUP, e.g, e.list.find((x) => x.o === p.offset), d); };
const change = (ctx, n) => Uint8Array.from([0xc0 | chOf(ctx), n]);

// ------------------------------------------------------------------ storing, the backup, Put back
const writes = (msgs) => X.collect(msgs).items.filter((q) => q.n !== null), textFor = (w) => (w.length === 1 ? `${w[0].kind} ${w[0].n + 1}` : ['preset', 'song'].map((k) => [k, w.filter((q) => q.kind === k).length]).filter(([, n]) => n).map(([k, n]) => `${n} ${k}${n > 1 ? 's' : ''}`).join(', '));
const store = (kind, n, d) => (kind === 'preset' ? X.storePreset(n, d) : X.storeSong(n, d)), before = (q) => (q.kind === 'preset' ? unit.presets : unit.songs).get(q.n);
/** The unit cannot send on request: what a store replaces is kept when the editor has received it since the connection was made. */
async function beforeWrite(api, msgs) {
  same(api.ctx); watch(api.g); const w = writes(msgs), undo = w.filter(before).flatMap((q) => store(q.kind, q.n, before(q))); if (undo.length) {
    if (api.g.host?.library?.put) { await api.g.host.library.put({ device: api.g.entry.id, name: `Before a store: ${textFor(w.filter(before))}`, bytes: flat(undo), kind: 'sysex', notes: `${UNIT}, ${new Date().toLocaleString()}: what a store replaced. Send it to put it back.` }); api.g.emit?.('library'); }
    unit.undo.push(undo); if (unit.undo.length > 20) unit.undo.shift();
  } for (const q of w) { keepItem(q); if (q.kind === 'preset') unit.edit = Uint8Array.from(q.data); } return true;
}
const putBack = {
  label: 'Put back', title: 'Undo the last store: write what it replaced', available: () => unit.undo.length > 0,
  run: async (api) => {
    const last = unit.undo.at(-1); if (!last || !(await api.confirm('Put back', `Write back what the last store replaced: ${textFor(writes(last))}?`, 'Put back'))) return false;
    for (const m of last) await api.g.client.send(m); unit.undo.splice(unit.undo.indexOf(last), 1); for (const q of writes(last)) { keepItem(q); if (q.kind === 'preset') unit.edit = Uint8Array.from(q.data); } api.toast('The last store is undone.', 'good'); api.g.emit?.('refresh'); return true;
  },
};
const nameIn = (ctx, key, n) => String(ctx?.names?.[key]?.get?.(`0:${n}`) || '').trim();
const slots = (kind, count, label) => {
  const map = () => unit[`${kind}s`]; return {
    label, banks: [[0, `${label} 1-${count}`]], count: () => count, slotLabel: (_b, i) => String(i + 1), name: X.nameOf, scanNote: () => `The unit sends its ${kind}s from its own page. Press Read names, then: ${STEPS_FOR[`${kind}s`]}`,
    fetch: async (api, _b, i) => { same(api.ctx); unit[kind === 'preset' ? 'target' : 'song'] = i; if (!map().has(i) && !(await need(api, kind))) throw new Error('Stopped.'); const d = map().get(i); if (!d) throw new Error(`The unit did not send ${kind} ${i + 1}.`); if (kind === 'preset') unit.edit = null; return Uint8Array.from(d); },
    scanBank: async (api, _b, onName, stop) => { if (await need(api, kind, stop)) for (const [i, d] of map()) onName(i, X.nameOf(d)); },
    store: (_b, i, ctx, d) => { same(ctx); return store(kind, i, X.clean(d, kind === 'preset' ? X.PRESET : X.SONG)); },
    storeQuestion: (_b, i, ctx, d) => { same(ctx); const was = map().get(i), t = was ? X.nameOf(was) : nameIn(ctx, kind, i); return `Store "${X.nameOf(d)}" as ${kind} ${i + 1}? It replaces ${t ? `"${t}"` : `that ${kind}`}.${was ? '' : ` The editor has not received it, so it cannot put it back. To be safe, press Read names first.`}`; },
    note: `The unit sends its ${kind}s only from its own MIDI DUMP page. Read names tells you what to press.`,
  };
};

// ------------------------------------------------------------------ the pages
const songParams = P.makeSongParams((n) => unit.presets.get(n)), wide = (group) => ({ group, wide: true });
const presetObject = {
  key: 'preset', page: 'Preset', icon: '♫', label: 'Preset', size: X.SIZE, init: () => X.initPreset(), params: P.presetParams, cols: 4, sections: P.SECTIONS, groupInfo: P.GROUPS, namesFrom: ['preset'], category: () => 'none', patchKinds: ['effect'], toCommon: P.toCommon, fromCommon: P.fromCommon, fetchOnOpen: false, autoLoad: false,
  layout: [wide('Harmony'), ...range(4).map((v) => ({ group: `Voice ${v + 1}` })), wide('Knobs of the first screen'), { group: 'Kept controllers' }, wide('Levels'), wide('Sends'), wide('FX1'), wide('FX2'), ...['Lead', 'Harmony'].flatMap((t) => [wide(`${t} compressor and gate`), { group: `${t} EQ 1` }, { group: `${t} EQ 2` }]), wide('Voice model'), wide('Styles'), ...range(4).map((v) => wide(`Voice ${v + 1} for each sung note`))],
  sendParam: live, name: X.nameOf, setName: X.setName, nameField: { length: X.NAME, get: X.nameOf, set: X.setName, help: 'Up to 21 characters', send: (d, ctx) => live(null, 0, d, ctx) },
  note: 'Changes play at once and are not stored. The first change sends the whole preset. When you choose another preset on the unit, press Send. Store keeps the changes.', target: { label: 'Preset', title: 'The preset for Send as a file', options: (ctx) => programChoices(ctx, { object: 'preset', count: PRESETS, label: (n) => String(n + 1) }), value: () => unit.target, set: (v) => { unit.target = Number(v); } },
  fetch: (api) => waitFor(api, 'preset', (q) => (q.kind === 'preset' ? (unit.edit = null, unit.target = q.n ?? unit.target, q.data) : undefined)),
  toSyx: (d) => X.storePreset(unit.target, X.clean(d)), fromSyx: (msgs) => X.collect(msgs).items.find((q) => q.kind === 'preset')?.data ?? null,
  sendAll: { label: 'Send', title: 'Send the whole preset: heard, not stored', memory: false, build: (d, ctx) => whole(ctx, X.clean(d)) }, actions: [putBack],
  slots: { ...slots('preset', PRESETS, 'Presets'), recall: (_b, i, ctx) => { same(ctx).edit = null; return [change(ctx, i)]; } },
};
const songObject = {
  key: 'song', page: 'Songs', icon: '☰', label: 'Song', size: X.SONG_SIZE, init: () => X.initSong(), params: songParams, cols: 6, notLive: true, mainlib: false, generator: false, namesFrom: ['preset'], fetchOnOpen: false, autoLoad: false, name: X.nameOf, setName: X.setName, nameField: { length: X.NAME, get: X.nameOf, set: X.setName, help: 'Up to 21 characters' },
  sections: P.SONG_SECTIONS, layout: [wide('Song'), ...P.SONG_BLOCKS.flatMap((t) => [wide(`Presets of the song, ${t.toLowerCase()}`), wide(t)])],
  groupInfo: Object.fromEntries(P.SONG_BLOCKS.map((t) => [t, { wide: true, steps: { lanes: { Harmony: 'Harmony', Key: 'Key or root' } }, note: 'Each step sets the harmony with its scale or chord, and the key. The mode must be that of the preset of the step: the editor sets it when it has received the presets.' }])),
  note: 'A song goes through presets step by step. Changes stay here until you send or store them.', fetch: (api) => waitFor(api, 'song', (q) => (q.kind === 'song' ? (unit.song = q.n ?? unit.song, q.data) : undefined)),
  toSyx: (d) => X.storeSong(unit.song, X.cleanSong(d)), fromSyx: (msgs) => X.collect(msgs).items.find((q) => q.kind === 'song')?.data ?? null,
  sendAll: { label: 'Send', title: 'Make this the current song, not stored', memory: false, build: (d) => X.songMessages(X.cleanSong(d)) }, actions: [putBack], slots: slots('song', SONGS, 'Songs'),
};
const setupMessages = (d) => P.setupParams.map((p) => setupMessage(p, d));
const setupObject = {
  key: 'setup', page: 'Setup', icon: '⚙', label: 'Setup', size: X.SETUP_SIZE, init: X.initSetup, params: P.setupParams, cols: 4, mainlib: false, generator: false, namesFrom: ['preset'], fetchOnOpen: false, autoLoad: false, sections: [{ key: 'unit', label: 'Unit' }, { key: 'midi', label: 'MIDI and pedals' }, { key: 'cc', label: 'Controllers' }],
  layout: [wide('Panel'), wide('Voice'), wide('Digital'), { group: 'MIDI' }, { group: 'Global' }, { group: 'Chord now' }, wide('Footswitches'), wide('Main'), wide('Voices'), wide('Voice model')], groupInfo: { Main: { note: 'The controller number of each function. Two functions with the same number both follow it.' } },
  sendParam: (p, _v, d) => [setupMessage(p, d)], note: 'The unit cannot send its setup: this page starts with the values of a new unit. A change goes to the unit at once, the other values stay as they are there.',
  toSyx: setupMessages, fromSyx: (msgs) => { const l = msgs.map(parse).filter((m) => m?.what === 'value' && m.t === 0); if (!l.length) return null; const d = X.initSetup(); for (const m of l) d[m.q.o] = m.data[0]; return X.clean(d, X.SETUP); },
  sendAll: { label: 'Send', title: 'Send every setting of this page', question: () => 'Replace all settings of the unit that this page shows? The unit cannot send the old ones, so they are lost.', build: setupMessages },
};

// ------------------------------------------------------------------ files and the definition
function describe(raw) {
  const m = parse(raw); if (!m) return null; const what = { 0: 'setup', 1: 'preset', 2: 'song' }[m.t]; const name = m.what === 'group' && m.t && m.g === 0 ? ` "${X.nameOf(m.data)}"` : '';
  return { group: `${UNIT} ${what}, part ${m.g + 1}${name}`, value: `${UNIT}: one value of the ${what}`, store: `${UNIT}: store preset ${m.n + 1}`, songstore: `${UNIT}: store song ${m.n + 1}`, upgrade: `${UNIT}: system upgrade`, broken: `${UNIT}: damaged message` }[m.what];
}
function libraryItems(msgs) {
  const { items, rest } = X.collect(msgs); return [...items.map((q, i) => ({ key: `${q.kind[0]}${q.n ?? 'e'}-${i}`, label: q.n === null ? (q.kind === 'preset' ? 'Edit buffer' : 'Current song') : `${q.kind === 'preset' ? 'Preset' : 'Song'} ${q.n + 1}`, name: X.nameOf(q.data), object: q.kind, data: q.data, msgs: q.msgs })), ...rest.map((raw, i) => ({ key: `x${i}`, label: describe(raw) || 'Other message', name: '', object: null, msgs: [raw] }))];
}
const sendQuestion = (msgs) => { const w = writes(msgs); return w.length ? { title: 'Store', ok: 'Send', text: `This replaces ${textFor(w)}.`, more: 'The unit does not send on request. The editor keeps what is replaced only when it has received it since the connection was made.' } : null; };
const refused = (raw) => ({ upgrade: 'message(s) of the system upgrade, which erase the system of the unit', broken: 'message(s) that are damaged' }[parse(raw)?.what] || null);
/** The unit answers nothing, so there is time for each message (measured with its OS). */
const gapAfter = (b) => { const s = b[0] & 0xf0; if (s === 0xc0) return 300; const m = b[0] === 0xf0 ? parse(b) : null; return m?.what === 'store' || m?.what === 'songstore' ? 400 : m?.what === 'group' ? 15 : m?.what === 'value' ? 6 : 0; };

export const M = { UNIT, unit, writes, beforeWrite, putBack, watch, live, whole, waitFor, need, setupMessage, refused, describe, libraryItems, sendQuestion, gapAfter, presetObject, songObject, setupObject, forget };
export const def = {
  unitSetup: [
    { name: 'MIDI FILTER', value: 'NONE', where: 'UTILITY, MIDI', need: 'everything: the unit can ignore SysEx.', required: true, more: 'PC also works. SYSEX and SYSEX+PC stop the editor.' },
    { name: 'MIDI CHAN', value: 'The MIDI channel of this page', where: 'UTILITY, MIDI', need: 'Play.', more: 'It is 1 when the unit is new.' },
    { name: 'MIDI DUMP', value: 'Start it when the editor asks', where: 'UTILITY, MIDI DUMP', need: 'reading: the unit sends only from this page.' },
  ],
  coverage: 'Edits presets with their four voices, harmony, custom scale, effects, equalizers, compressors and voice model, the songs, and the setup with all controller numbers. A change plays at once. Stores the 128 presets and 50 songs. The unit sends its memory only from its own MIDI DUMP page: the editor says what to press. It never sends its setup. OS 1.05. Checked with the unit\'s own OS in an emulator, not on hardware.',
  sysex: { manufacturer: [0x00, 0x01, 0x38], model: 0x02 }, deviceId: false, identity: false, keyboard: false, controllers: false, panic: false, minGap: 2, gapAfter, describe, recognise: X.isOurs, isOwn: X.isOurs, isRequest: () => false,
  panelDump: { text: 'press UTILITY and go to MIDI DUMP. Turn the DUMP PRESET knob past 128 to all presets and press it, then do the same with DUMP SONG', quiet: 20000 },
  skipOnSend: refused, simulate: X.simulate, libraryItems, sendQuestion, beforeWrite, objects: [presetObject, songObject, setupObject],
  midiNotes: [
    'SysEx F0 00 01 38 02 <command> ... F7. Seven bytes travel as eight: the first holds their high bits.',
    'Command 01 01 05 writes a group: <0 setup, 1 preset, 2 song> 01 <group> <count, two bytes> <data> <checksum>. Command 00 01 05 writes one setting: the same with <copy> <setting> after the group, without a checksum.',
    'Command 02 <n> stores the edit preset and 03 <n> the current song. The unit does it only when the number inside is the same, else it shows "Error:552".',
    'The unit answers no request. Its panel sends no changes.',
    'Commands 04 to 06 and F0 00 00 0B messages belong to the system upgrade. The editor does not send them.',
    'Controllers 23 to 61 also work, although the manual does not name them: voice levels, pans and genders, and the voice model.',
  ],
};
export default def;
