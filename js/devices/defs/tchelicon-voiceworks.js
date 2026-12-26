// TC-Helicon VoiceWorks, a vocal harmony, effects and pitch correction rack unit, from the maker's SysEx document 1.4; see docs/devices/tchelicon-voiceworks.md.
// Messages, memory and simulator: tchelicon-voiceworks-common.js; the controls and the translator: tchelicon-voiceworks-preset.js.
import { partsDump } from '../generic/partsdump.js';
import * as L from './tchelicon-voicelive-common.js';
import * as X from './tchelicon-voiceworks-common.js';
import * as P from './tchelicon-voiceworks-preset.js';

const { PRESETS, FACTORY, SONGS, ask, idOf, parse } = X, { range, equal, nameOf, songName } = L, UNIT = 'VoiceWorks', flat = (msgs) => Uint8Array.from(msgs.flatMap((m) => Array.from(m)));
const unit = { target: FACTORY + 1, song: 1, undo: [], dumpAt: -1e9 }; let session; const forget = () => { unit.undo = []; };
const same = (ctx) => { if (ctx && ctx.loaded !== session) { session = ctx.loaded; forget(); } return unit; }, now = () => globalThis.performance?.now?.() ?? Date.now();
const NO_ANSWER = `No answer. Connect both MIDI cables. On the ${UNIT}, set the MIDI filter to Off and compare its SysEx ID with the one here.`;

// ------------------------------------------------------------------ reading
async function request(api, bytes, ok, timeout = 2000) {
  same(api.ctx); for (let k = 0; k < 2; k++) { try { const r = await api.g.client.request(bytes, { match: (_m, raw) => !!ok(raw), timeout }); return ok(r.raw ?? r); } catch { /* once more */ } } throw new Error(NO_ANSWER);
}
const is = (what, n) => (raw) => { const m = parse(raw); return m?.what === what && (n === undefined || m.n === n) ? m : null; };
/** n = 0: the edit buffer, 1-100 factory, 101-200 user. A preset with a scale shows how the unit packs it: the editor sends it the same way. */
async function readPreset(api, n) { const m = await request(api, ask.preset(idOf(api.ctx), n), is('preset', n)); if (m.low !== null) X.order.low = m.low; return X.clean(m.data); }
const readSong = async (api, n) => X.cleanSong((await request(api, ask.song(idOf(api.ctx), n), is('song', n))).data), readSetup = async (api) => X.cleanSetup((await request(api, ask.setup(idOf(api.ctx)), is('setup'))).data);

// ------------------------------------------------------------------ live changes
const whole = (ctx, d) => { unit.dumpAt = now(); return Object.assign([X.presetMessage(idOf(ctx), 0, X.clean(d))], { sendKey: 'preset:edit' }); };
/** One value by its own message. For a moment after a whole send everything goes whole: a value that waits before it in the queue would be undone by it. */
const live = (p, _v, d, ctx) => (p.id === null || now() - unit.dumpAt < 1500 ? whole(ctx, d) : Object.assign([X.valueMessage(idOf(ctx), 0, p.id, L.val(X.clean(d), p.id))], { sendKey: `preset:${p.id}` }));
const liveSetup = (p, _v, d, ctx) => (X.NEVER.includes(p.id) ? [] : Object.assign([X.valueMessage(idOf(ctx), 1, p.id, L.setupVal(d, p.id))], { sendKey: `setup:${p.id}` }));

// ------------------------------------------------------------------ storing, the backup, Put back
const KINDS = {
  preset: { read: readPreset, message: (id, n, d) => [X.presetMessage(id, n, d)], text: (n) => P.presetText(n), clean: X.clean },
  song: { read: readSong, message: (id, n, d) => [X.songMessage(id, n, d)], text: (n) => `song ${n}`, clean: X.cleanSong },
  setup: { read: readSetup, message: (id, _n, d) => X.setupValues(id, d), text: () => 'the setup', clean: X.cleanSetup },
};
/** What messages write into the memory: [{kind, n, data, only}]. Place 0 is the edit buffer. `only`: the settings that are in the messages. */
function writes(msgs) {
  const w = new Map(); let u = null;
  for (const m of msgs.map(parse)) {
    if (!m) continue; if ((m.what === 'preset' || m.what === 'song') && m.n) w.set(`${m.what}${m.n}`, { kind: m.what, n: m.n, data: KINDS[m.what].clean(m.data) });
    if (m.what === 'value' && m.group) { u ||= { kind: 'setup', data: X.initSetup(), only: new Set() }; L.setSetup(u.data, m.i, m.v); u.only.add(m.i); w.set('setup', u); }
    if (m.what === 'setup') { u = { kind: 'setup', data: X.cleanSetup(m.data), only: new Set(X.SENDABLE) }; w.set('setup', u); }
  } return [...w.values()];
}
const textFor = (w) => (w.length === 1 ? KINDS[w[0].kind].text(w[0].n) : ['preset', 'song', 'setup'].map((k) => [k, w.filter((q) => q.kind === k).length]).filter(([, n]) => n).map(([k, n]) => (k === 'setup' ? 'the setup' : `${n} ${k}${n === 1 ? '' : 's'}`)).join(', '));
/** Before a write: read what it replaces, into the Branch Library and for "Put back". */
async function beforeWrite(api, msgs) {
  same(api.ctx); const w = writes(msgs); if (!w.length) return true; const undo = []; for (const q of w) { const d = await KINDS[q.kind].read(api, q.n); undo.push(...KINDS[q.kind].message(idOf(api.ctx), q.n, d)); }
  if (api.g.host?.library?.put) { await api.g.host.library.put({ device: api.g.entry.id, name: `Before a store: ${textFor(w)}`, bytes: flat(undo), kind: 'sysex', notes: `${UNIT}, ${new Date().toLocaleString()}: what a store replaced. Send it to put it back.` }); api.g.emit?.('library'); }
  unit.undo.push(undo); if (unit.undo.length > 20) unit.undo.shift(); return true;
}
const alike = (q, now) => (q.kind === 'setup' ? [...q.only].every((i) => L.setupVal(now, i) === L.setupVal(q.data, i)) : equal(now, q.data));
/** Read back what was stored; what is different is stored once more: the unit loses a preset that comes while it tidies its memory. */
async function afterSend(api, msgs) {
  const lost = [], unread = [];
  for (const q of writes(msgs)) { const K = KINDS[q.kind]; try { if (alike(q, await K.read(api, q.n))) continue; for (const m of K.message(idOf(api.ctx), q.n, q.data)) await api.g.client.send(m); if (!alike(q, await K.read(api, q.n))) lost.push(K.text(q.n)); } catch { unread.push(K.text(q.n)); break; } } return { lost, unread };
}
const putBack = {
  label: 'Put back', title: 'Undo the last store: write what it replaced', available: () => unit.undo.length > 0,
  run: async (api) => {
    const last = unit.undo.at(-1); if (!last || !(await api.confirm('Put back', `Write back what the last store replaced: ${textFor(writes(last))}?`, 'Put back'))) return false;
    for (const m of last) await api.g.client.send(m); unit.undo.splice(unit.undo.indexOf(last), 1); const r = await afterSend(api, last);
    if (r.lost.length || r.unread.length) { api.toast(`Not put back: ${[...r.lost, ...r.unread].join(', ')}.`, 'warn', 10000); return true; } api.toast('The last store is undone.', 'good'); api.g.emit?.('refresh'); return true;
  },
};
const nameIn = (ctx, key, b, n) => String(ctx?.names?.[key]?.get?.(`${b}:${n}`) || '').trim();
const slotsOf = (kind, name, place, more) => {
  const K = KINDS[kind], store = (b, i, ctx, d) => K.message(idOf(ctx), place(b, i), K.clean(d));
  return {
    slotLabel: (_b, i) => String(i + 1), name, fetch: (api, b, i) => { unit[kind === 'preset' ? 'target' : 'song'] = place(b, i); return K.read(api, place(b, i)); }, store,
    scanBank: async (api, b, onName, stop) => { for (const i of range(more.size)) { if (stop?.()) return; onName(i, name(await K.read(api, place(b, i)))); } },
    stored: async (api, b, i, d) => { const r = await afterSend(api, store(b, i, api.ctx, d)); if (r.unread.length) throw new Error('No answer.'); return !r.lost.length; },
    storeQuestion: (b, i, ctx, d) => { const was = nameIn(ctx, kind, b, i); return `Store "${name(d)}" as ${kind === 'preset' ? `user preset ${i + 1}` : `song ${i + 1}`}? It replaces ${was ? `"${was}"` : `that ${kind}`}.`; }, ...more,
  };
};

// ------------------------------------------------------------------ the pages
const wide = (group) => ({ group, wide: true });
const presetObject = {
  key: 'preset', page: 'Preset', icon: '♫', label: 'Preset', size: L.SIZE, init: () => X.initPreset(), params: P.presetParams, cols: 4, sections: P.SECTIONS, groupInfo: P.PRESET_GROUPS, namesFrom: ['preset'], category: () => 'none', patchKinds: ['effect'], toCommon: P.toCommon, fromCommon: P.fromCommon,
  layout: [...range(4).map((v) => ({ group: `Voice ${v + 1}` })), wide('Harmony'), { group: 'Envelope' }, { group: 'Humanize' }, wide('Lead and thickening'), { group: 'Effects' }, { group: 'Reverb sends' }, { group: 'Delay sends' }, { group: 'Reverb' }, { group: 'Delay' }, wide('Pitch correction'), wide('Custom correction scale'), ...range(4).map((v) => wide(`Voice ${v + 1} for each sung note`))],
  sendParam: live, name: nameOf, setName: L.setName, nameField: { length: L.NAME, get: (d) => L.textOf(d, 0, L.NAME), set: L.setName, help: 'Up to 12 characters', send: (d, ctx) => whole(ctx, d) },
  note: 'Changes play at once and are not stored. Store keeps them.', target: { label: 'Preset', title: 'The user preset for Send as a file', options: (ctx) => P.presetChoices(ctx).slice(FACTORY), value: () => Math.max(FACTORY + 1, unit.target), set: (v) => { unit.target = Number(v); } },
  fetch: (api) => readPreset(api, 0), receive: (raw) => { const m = parse(raw); return m?.what === 'preset' && !m.n ? X.clean(m.data) : null; },
  toSyx: (d, ctx) => X.presetMessage(idOf(ctx), Math.max(FACTORY + 1, unit.target), X.clean(d)), fromSyx: (msgs) => { const m = msgs.map(parse).find((q) => q?.what === 'preset'); return m ? X.clean(m.data) : null; },
  sendAll: { label: 'Send', title: 'Send the whole preset: heard, not stored', memory: false, build: (d, ctx) => [X.presetMessage(idOf(ctx), 0, X.clean(d))] }, actions: [putBack],
  slots: slotsOf('preset', nameOf, (b, i) => b * FACTORY + i + 1, { label: 'Presets', size: FACTORY, banks: [[0, 'Factory 1-100'], [1, 'User 1-100']], count: () => FACTORY, writable: (b) => b === 1, scanNote: () => 'It takes about 25 seconds for each bank. The sound does not change.', note: 'You can store on the user presets. The unit keeps its factory presets.' }),
};
const songObject = {
  key: 'song', page: 'Songs', icon: '☰', label: 'Song', size: X.SONG_SIZE, init: () => X.initSong(), params: P.songParams, cols: 6, notLive: true, mainlib: false, generator: false, namesFrom: ['preset'], name: songName, setName: L.setSongName, nameField: { length: L.SONG_NAME, get: (d) => L.textOf(d, 0, L.SONG_NAME), set: L.setSongName, help: 'Up to 16 characters' },
  sections: [{ key: 'song', label: 'Song' }], layout: [wide('Song'), wide('Presets of the song'), ...P.STEP_CARDS.map(wide)],
  groupInfo: Object.fromEntries(P.STEP_CARDS.map((t) => [t, { wide: true, steps: { lanes: { Harmony: 'Scale or chord', Root: 'Root' } }, note: 'Each step can set a scale (Maj1 to Cust) or a chord (Maj to Sus7) with its root. "Own" keeps what the preset has.' }])),
  note: 'A song goes through presets step by step. Changes stay here until you store them.', fetch: (api) => readSong(api, unit.song),
  toSyx: (d, ctx) => X.songMessage(idOf(ctx), unit.song, X.cleanSong(d)), fromSyx: (msgs) => { const m = msgs.map(parse).find((q) => q?.what === 'song'); return m ? X.cleanSong(m.data) : null; }, actions: [putBack],
  slots: slotsOf('song', songName, (_b, i) => i + 1, { label: 'Songs', size: SONGS, banks: [[0, `Songs 1-${SONGS}`]], count: () => SONGS, scanNote: () => 'It takes about 10 seconds.' }),
};
const setupObject = {
  key: 'setup', page: 'Setup', icon: '⚙', label: 'Setup', size: X.SETUP_SIZE, init: X.initSetup, params: P.setupParams, cols: 4, mainlib: false, generator: false, sections: [{ key: 'audio', label: 'Audio' }, { key: 'midi', label: 'MIDI and footswitches' }],
  layout: [{ group: 'Mix' }, wide('Input'), wide('Output'), { group: 'Compressor and gate' }, wide('Equalizer'), { group: 'MIDI' }, wide('Keyboard'), { group: 'Global' }, { group: 'Footswitches' }],
  sendParam: liveSetup, note: 'Changes work at once. Some lists show numbers: the document does not name these values.', fetch: readSetup, receive: (raw) => { const m = parse(raw); return m?.what === 'setup' ? X.cleanSetup(m.data) : null; }, toSyx: (d, ctx) => X.setupMessage(idOf(ctx), d), fromSyx: (msgs) => { const m = msgs.map(parse).find((q) => q?.what === 'setup'); return m ? X.cleanSetup(m.data) : null; },
  sendAll: { label: 'Send', title: 'Send every setting that the editor changes', question: () => 'Replace the setup of the unit? The editor keeps the old one in the Branch Library.', build: (d, ctx) => X.setupValues(idOf(ctx), X.cleanSetup(d)) }, actions: [putBack],
};

// ------------------------------------------------------------------ files and the definition
function describe(raw) {
  const m = parse(raw); if (!m) return null; const place = !m.n ? '' : m.what === 'song' || m.of === 'song' ? ` ${m.n}` : ` ${P.presetText(m.n)}`;
  return { ask: `${UNIT} request: ${m.of}${m.of === 'preset' ? place || ' in use' : m.of === 'song' ? place : ''}`, preset: `${UNIT} preset${place} "${m.what === 'preset' ? nameOf(m.data) : ''}"`, song: `${UNIT} song${place} "${m.what === 'song' ? songName(m.data) : ''}"`, setup: `${UNIT} setup`, value: `${UNIT}: one value of the ${m.group ? 'setup' : 'preset'}`, maps: `${UNIT}: custom harmonies`, stored: `${UNIT}: ${m.ok ? 'received' : 'not received'}`, broken: `${UNIT}: damaged message` }[m.what] || `${UNIT} message ${m.op?.toString(16)}h`;
}
const libraryItems = (msgs) => msgs.map((raw, i) => {
  const m = parse(raw), bytes = [Uint8Array.from(raw)]; if (m?.what === 'preset') { const data = X.clean(m.data); return { key: `p${m.n}-${i}`, label: m.n ? P.presetText(m.n) : 'Edit buffer', name: nameOf(data), object: 'preset', data, msgs: bytes }; }
  if (m?.what === 'song') { const data = X.cleanSong(m.data); return { key: `s${m.n}-${i}`, label: `Song ${m.n}`, name: songName(data), object: 'song', data, msgs: bytes }; } if (m?.what === 'setup') return { key: `u-${i}`, label: 'Setup', name: '', object: 'setup', data: X.cleanSetup(m.data), msgs: bytes };
  return { key: `x${i}`, label: describe(raw) || 'Other message', name: '', object: null, msgs: bytes };
});
const sendQuestion = (msgs) => { const w = writes(msgs.filter((m) => !refused(m))); return w.length ? { title: 'Store', ok: 'Send', text: `This replaces ${textFor(w)}.`, more: 'The editor reads what is replaced first and keeps it in the Branch Library.' } : null; };
const dumpSpec = (g) => ({
  text: `${PRESETS} presets, ${SONGS} songs and the setup. It takes about a minute. The sound does not change.`, name: 'Everything', what: 'all presets, songs and the setup', notes: `${UNIT}: all presets, songs and the setup. Send it to put them back; the factory presets stay as the unit has them.`,
  plan: () => {
    const api = { g, ctx: g.ctx }, id = idOf(g.ctx);
    return [...range(PRESETS).map((n) => ({ label: P.presetText(n + 1), read: async () => { const d = await readPreset(api, n + 1); g.setSlotName?.('preset', +(n >= FACTORY), n % FACTORY, nameOf(d)); return X.presetMessage(id, n + 1, d); } })),
      ...range(SONGS).map((n) => ({ label: `Song ${n + 1}`, read: async () => { const d = await readSong(api, n + 1); g.setSlotName?.('song', 0, n, songName(d)); return X.songMessage(id, n + 1, d); } })),
      { label: 'Setup', read: async () => X.setupMessage(id, await readSetup(api)) }];
  },
});
const completeDump = (g) => partsDump(g, dumpSpec(g)), missingParts = (g, entry) => partsDump(g, dumpSpec(g), entry);
function refused(raw) {
  const m = parse(raw); if (!m) return null;
  if (m.what === 'broken') return 'message(s) that are damaged'; if (m.what === 'other') return 'message(s) of an unknown kind'; if (m.what === 'preset' && m.n && m.n <= FACTORY) return 'factory preset(s), which the unit keeps itself';
  return m.what === 'value' && m.group && X.NEVER.includes(m.i) ? 'setting(s) that can erase songs, restore presets or close the connection' : null;
}
const neverSend = (raw) => { const m = parse(raw); if (m?.what === 'setup') return 'The whole setup in one message also has the settings for MIDI dump, erase song and restore. The editor sends the other settings one by one.'; return refused(raw) && m.what !== 'broken' ? 'The editor does not send this: it can erase songs, restore presets or close the connection, or the document does not name it.' : null; };
/** The ID of the unit goes into messages of files; the setup goes as single values; values the unit does not have become ones it has. */
function rewriteOnSend(raw, ctx) { const m = parse(raw); if (!m || !KINDS[m.what] || !m.data) return null; const out = KINDS[m.what].message(ctx ? idOf(ctx) : m.id, m.n, KINDS[m.what].clean(m.data)); return out.length === 1 && equal(out[0], Uint8Array.from(raw)) ? null : out; }
/** Not measured on a unit: the pauses are longer than those of the VoiceLive (400, 60 and 8 ms). */
const gapAfter = (b) => { const m = b[0] === 0xf0 ? parse(b) : null; return m?.what === 'preset' || m?.what === 'song' ? (m.n ? 600 : 120) : m?.what === 'value' ? 20 : 0; };

export const M = { UNIT, unit, dumpSpec, parse, writes, beforeWrite, afterSend, putBack, live, liveSetup, rewriteOnSend, refused, neverSend, describe, libraryItems, sendQuestion, gapAfter, readPreset, presetObject, songObject, setupObject };
export const def = {
  unitSetup: [
    { name: 'MIDI cables', value: 'Both, IN and OUT', where: 'On the back', need: 'reading.', required: true },
    { name: 'MIDI filter', value: 'Off', where: 'Setup menu, MIDI', need: 'everything: the unit can ignore SysEx.', required: true },
    { name: 'SysEx ID', value: 'The device ID of this page', where: 'Setup menu, MIDI', need: 'everything.', required: true, more: 'It is 0 when the unit is new.' },
  ],
  coverage: 'Edits presets with their four voices, harmony, effects, pitch correction and custom harmonies, the songs and the setup. A change plays at once. Reads the 100 factory and 100 user presets and 50 songs, stores user presets and songs. Built from the maker\'s SysEx document 1.4, not from the unit\'s own software, and not checked on hardware.',
  sysex: { manufacturer: [0x00, 0x01, 0x38], model: X.MODEL, deviceIdDefault: 0 }, identity: false, keyboard: false, controllers: false, panic: false, minGap: 5, gapAfter, describe, recognise: X.isOurs, isOwn: X.isOurs, isRequest: (raw) => parse(raw)?.what === 'ask',
  missingParts, completeDump, completeDumpTitle: 'Read all presets, songs and the setup and save them in the Branch Library', neverSend, skipOnSend: refused, rewriteOnSend, simulate: () => X.simulate(), libraryItems, sendQuestion, beforeWrite, afterSend, objects: [presetObject, songObject, setupObject],
  midiNotes: [
    'SysEx F0 00 01 38 <SysEx ID> 4C <type> <data> F7. A word of 24 bits travels as four bytes of seven bits, the low ones first.',
    'Requests: 45 <preset, low byte, high byte: 0 edit buffer, 1-100 factory, 101-200 user>, 14 <song 0-49>, 15 00 the setup, 47 <0 preset, 1 setup> <number> one value. The unit answers with 20, 12, 13 and 22. Type 22 also sets one value.',
    'After a preset the unit answers 34: 01 received, 00 not. While it tidies its memory it loses presets: the editor reads each one back and sends it again when it is not there.',
    'The editor does not send the settings 34 to 36 (MIDI dump, erase song, restore), the SysEx ID and 48 V, and never the whole setup in one message.',
    'The names of scales, chords, reverbs, vibratos and equalizer frequencies are those of the VoiceLive, which takes the presets of the VoiceWorks as they are.',
  ],
};
export default def;
