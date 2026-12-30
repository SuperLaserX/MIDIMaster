// Haken Audio Continuum family (EaganMatrix): the editor. Messages from the maker's HakenMidi.h and overlay guide (firmware 10.81); see docs/devices/haken-continuum.md.
// The unit takes and sends controllers and poly pressure on MIDI channel 16, no SysEx, so the answers are collected here and not by the client.
import { startTransfer } from '../generic/dumpjob.js';
import { loadObject } from '../generic/objects.js';
import { downloadBlob, pickFiles } from '../../core/ui/dom.js';
import { isSmf, writeSmf } from '../../core/midi/smf.js';
import * as M from './haken-continuum-model.js';
import * as P from './haken-continuum-params.js';
import { UNITS, FORMULA } from './haken-continuum-data.js';
import { drawMatrix } from './haken-continuum-matrix.js';
import { presetPart, simplePreset, categoryOf } from './haken-continuum-translate.js';

const { AT, SIZE, NAME, TEXT, range, formAt, cellAt, textOf, putText, plainName, emptyPreset } = M, u8 = (a) => Uint8Array.from(a), UNIT = 'EaganMatrix unit', NO_ANSWER = `No answer from the ${UNIT}. Close the Haken Editor and other programs that use its USB connection, then read again.`;
const cut = (err) => !!err?.cancelled, three = (n) => String(n + 1).padStart(3, '0'), CC = M.CH16;

// ---------------------------------------------------------------- a preset as one library message
const BOX = [0xf0, 0x7d, 0x48, 0x4b], EDIT = 127, FOR_EDIT = 1; // <F0 7D 48 4B> <0 stored, 1 edit buffer> <place> <the preset> F7: only for files here, never sent
export const box = (d, n = null) => u8([...BOX, n === null ? FOR_EDIT : 0, n ?? EDIT, ...d, 0xf7]);
export function unbox(raw) { if (raw?.length !== SIZE + 7 || BOX.some((b, i) => raw[i] !== b) || raw[4] > 1 || raw[SIZE + 6] !== 0xf7) return null; const data = u8(raw.slice(6, SIZE + 6)); return data.some((v) => v > 127) ? null : { stored: raw[4] === 0, n: raw[5], data: tidy(data) }; }
/** Nothing in the column that is not there, no unknown points. */
function tidy(d) { for (const r of range(M.ROWS)) for (const c of range(M.COLS)) { const at = cellAt(r, c); if (c === 11 || (d[at] & 63) > 60 || !(d[at] & 63)) d.fill(0, at, at + 3); } if (!d[AT.FSEL] || d[AT.FSEL] > M.FORMULAS) d[AT.FSEL] = 1; if (d[AT.RSEL] >= M.ROWS) d[AT.RSEL] = 0; if (d[AT.CSEL] >= M.COLS || d[AT.CSEL] === 11) d[AT.CSEL] = 0; return d; }

// ---------------------------------------------------------------- what the editor knows of the unit, for one connection
const START = () => ({ model: null, version: 0, users: 128, banks: 8, now: null, has: null, busy: 0, undo: [], expect: new Map(), plays: null }), unit = START(); let session;
const forget = () => Object.assign(unit, START()), same = (ctx) => { if (ctx && ctx.loaded !== session) { session = ctx.loaded; forget(); } return unit; }, watched = new WeakSet();
const note = (e) => { if (e.unit) unit.model = e.unit; if (e.version) unit.version = e.version; if (e.place) unit.now = e.place; };
/** Sends `out`, hears the answers into `into`, until done(event). enough(): what came is whole, so silence ends it too. */
async function gather(api, out, { into = emptyPreset(), done, enough = () => false, timeout = 2500 }) {
  const { g } = api, rd = M.createReader((at, v) => { into[at] = v; }, (at) => into[at]); let finish, fail, timer = null; const end = new Promise((a, b) => { finish = a; fail = b; }); end.catch(() => {});
  const arm = () => { clearTimeout(timer); timer = setTimeout(() => (enough() ? finish() : fail(new Error(NO_ANSWER))), timeout); };
  const off = g.transport.on('midi', (raw) => { arm(); const e = rd.feed(raw); if (e) { note(e); if (done(e)) finish(); } }), closed = g.on?.('destroyed', () => fail(Object.assign(new Error('The editor was closed.'), { cancelled: true })));
  unit.busy++; try { for (const m of out) await g.client.send(u8(m)); arm(); await end; return into; } finally { unit.busy--; clearTimeout(timer); off?.(); closed?.(); }
}
let reload = null;
function watch(g) {
  if (watched.has(g)) return; watched.add(g); const scratch = emptyPreset(), into = () => unit.has ?? scratch, make = () => M.createReader((at, v) => { into()[at] = v; }, (at) => into()[at]), heard = make(), sent = make();
  const offs = [g.transport.on('connection', forget),
    g.transport.on('midi', (raw) => { if (unit.busy) return; const was = unit.now, e = heard.feed(raw); if (!e?.place) return; const { hi, lo, pc } = e.place, other = !was || was.pc !== pc || was.lo !== lo || (was.hi !== hi && hi !== 126 && was.hi !== 126); note(e); if (other) { unit.has = null; soon(g); } }),
    // what goes out changes the unit as it changes this copy of it
    g.transport.on('traffic', ({ dir, data }) => { if (dir !== 'out' || !unit.has) return; if (data[0] === 0xcf || (data[0] === CC && data[1] === 109)) { if (data[0] === 0xcf) unit.has = null; return; } sent.feed(data); })];
  g.on?.('destroyed', () => { clearTimeout(reload); offs.forEach((f) => f?.()); watched.delete(g); forget(); });
}
/** Another preset was chosen on the unit: the page follows, when nothing else is going on. */
function soon(g) { clearTimeout(reload); reload = setTimeout(() => { if (unit.busy || g.client?.hold || !g.objectData?.preset) return; loadObject(g, preset).catch((err) => { if (!cut(err)) g.error?.(err, 'Read'); }); }, 600); reload.unref?.(); }
const ready = async (api) => { same(api.ctx); watch(api.g); };

// ---------------------------------------------------------------- reading
/** What the edit buffer holds, without its formulas. */
async function plain(api) {
  const d = emptyPreset(); let name = false, matrix = false; await gather(api, [M.PING, M.TELL_ALL, M.task(M.TASKS.current)], { into: d, done: (e) => { if (e.matrix) matrix = true; if (e.name !== undefined) name = true; return !!e.place && name && matrix; }, enough: () => name && matrix }); return d;
}
/** The whole edit buffer. The unit tells its formulas only in the form of its files. */
async function current(api) {
  const d = await plain(api), f = emptyPreset(); let began = false;
  try { await gather(api, [M.ASK_FILE], { into: f, done: (e) => { if (e.file === 121) began = true; return began && e.file === 124; } }); } catch (err) { if (cut(err)) throw err; throw new Error('The unit did not send its formulas. The editor needs firmware 10.10 or later.'); }
  d.set(f.subarray(AT.FORM, AT.CELL), AT.FORM); unit.has = u8(d); return d;
}
async function load(api, { hi, lo, pc }) {
  try { await gather(api, M.select(hi, lo, pc), { done: (e) => e.place?.pc === pc }); } catch (err) { if (cut(err)) throw err; } // (the one that plays already gives no answer)
  const d = await current(api); if (unit.now && unit.now.pc !== pc) throw new Error('The unit did not load this preset.'); return d;
}
const slotOf = (b, i) => (Number(b) ? { hi: 127, lo: Number(b) - 1, pc: i } : { hi: 0, lo: 0, pc: i });
/** Long sends wait for the unit now and then: it answers a ping when it has done what came before. */
async function sendAll(api, msgs) { let n = 0; for (const m of msgs) { await api.g.client.send(u8(m)); if (++n > 150 && m[0] === CC && m[1] === 56 && m[2] === 127) { n = 0; await pong(api, 600); } } }
async function pong(api, timeout) { try { await gather(api, [M.PING], { into: emptyPreset(), done: (e) => e.pong !== undefined, timeout }); } catch (err) { if (cut(err)) throw err; } }
async function playAgain(api, was) { const at = was.at; if (at && unit.now?.pc !== undefined) await load(api, at.hi === 126 ? { ...at, hi: 0 } : at); await sendAll(api, M.presetMessages(was.data, unit.has)); unit.has = u8(was.data); }
const plays = async (api) => { const data = await current(api); return { data, at: unit.now && { ...unit.now } }; };
/** Reading a stored preset makes the unit play it, so what played is read first and put back. */
async function apart(api, job) { const was = await plays(api); unit.busy++; try { return await job(); } finally { try { await playAgain(api, was); } finally { unit.busy--; } } }
/** The names of the user presets, or of the maker's. */
async function names(api, users) {
  const out = []; let name = '', over = false; await ready(api);
  await gather(api, [M.task(users ? M.TASKS.users : M.TASKS.systems)], { timeout: 3000, enough: () => over, done: (e) => { if (e.name !== undefined) name = e.name; if (e.task === (users ? 55 : 40)) over = true; else if (e.place && !over) (out[e.place.lo] ??= [])[e.place.pc] = plainName(name).trim(); else if (e.place && over) return true; return false; } });
  if (users) unit.users = Math.max(1, out[0]?.length || 128); else unit.banks = Math.max(1, out.length); return out;
}

// ---------------------------------------------------------------- storing, the backup, Put back
const placeText = (n) => `user preset ${n + 1}`, count = (l) => (l.length === 1 ? placeText(l[0]) : `${l.length} user presets`);
/** The user places that these messages write. */
const placesIn = (msgs) => [...new Set(msgs.flatMap((m) => { const b = unbox(m); return b ? (b.stored ? [b.n] : []) : m[0] === CC && m[1] === 112 ? [m[2]] : []; }))];
const store = (d, n, has) => { unit.expect.set(n, u8(d)); return [...M.presetMessages(d, has), ...M.storeMessages(d, n)]; };
async function keep(g, name, boxes, notes) { if (!g.host?.library?.put || !boxes.length) return; const bytes = new Uint8Array(boxes.reduce((a, b) => a + b.length, 0)); let at = 0; for (const b of boxes) { bytes.set(b, at); at += b.length; } await g.host.library.put({ device: g.entry.id, name, bytes, kind: 'sysex', notes: `${UNIT}, ${new Date().toLocaleString()}: ${notes}` }); g.emit?.('library'); }
const there = (list) => { const bad = list.find((n) => n >= unit.users); if (bad !== undefined) throw new Error(`This unit has ${unit.users} user presets, so ${bad + 1} is not there.`); };
async function beforeWrite(api, msgs) {
  const list = placesIn(msgs); if (!list.length) return true; await ready(api); there(list); const was = await plays(api), out = [];
  unit.busy++; try { for (const n of list) out.push(box(await load(api, slotOf(0, n)), n)); } finally { try { await playAgain(api, was); } finally { unit.busy--; } }
  unit.plays = list.length > 1 ? was : null; await keep(api.g, `Before a store: ${count(list)}`, out, 'what a store replaced. Send it to put it back.'); unit.undo.push(out); if (unit.undo.length > 10) unit.undo.shift(); return true;
}
/** Name, matrix and formulas: a unit may round or limit other settings by itself. */
const alike = (a, b) => plainName(textOf(a)).slice(0, 20).trim() === plainName(textOf(b)).slice(0, 20).trim() && [[AT.FORM, AT.CELL], [AT.CELL, AT.FSEL]].every(([x, y]) => { for (let i = x; i < y; i++) if (a[i] !== b[i] && (x !== AT.FORM || M.FORM_IDS.includes((i - AT.FORM) % 128))) return false; return true; });
async function afterSend(api, msgs) {
  same(api.ctx); const list = placesIn(msgs), lost = [], unread = []; if (!list.length) return { lost, unread };
  try {
    await ready(api); await pong(api, 5000); const check = async (n) => { const want = unit.expect.get(n), d = await load(api, slotOf(0, n)); return !want || alike(d, want); };
    for (const n of list) { if (await check(n)) continue; await sendAll(api, store(unit.expect.get(n), n, null)); await pong(api, 5000); if (!(await check(n))) lost.push(placeText(n)); } if (unit.plays) { const was = unit.plays; unit.plays = null; await playAgain(api, was); }
  } catch (err) { if (cut(err)) throw err; unread.push(count(list)); }
  return { lost, unread };
}
const putBack = { label: 'Put back', title: 'Undo the last store: write what it replaced', sends: true, available: () => unit.undo.length > 0, run: async (api) => {
  const last = unit.undo.at(-1); if (!last || !(await api.confirm('Put back', 'Write what the last store replaced back into the unit?', 'Put back'))) return false; await ready(api); const msgs = tidySend(last); if (last.length > 1) unit.plays = await plays(api); await sendAll(api, msgs); unit.undo.pop();
  const r = await afterSend(api, msgs), bad = [...r.lost, ...r.unread]; api.toast(bad.length ? `Not stored: ${bad.join(', ')}.` : 'The last store is undone.', bad.length ? 'warn' : 'good'); api.g.emit?.('refresh'); return !bad.length; } };
/** Library messages as what the unit takes; anything else only if it may go out. */
function tidySend(msgs) { const out = []; let has = null; for (const m of msgs) { const b = unbox(m); if (!b) { if (!M.refused(m)) out.push(m); continue; } out.push(...(b.stored ? store(b.data, b.n, has) : M.presetMessages(b.data, has))); has = b.data; } return out; }

// ---------------------------------------------------------------- files of the maker's editor
/** The channel messages of a Standard MIDI File. */
export function channelMessages(b) {
  if (!isSmf(b)) throw new Error('This is not a MIDI file.'); const out = [], len = (p) => b[p] * 2 ** 24 + (b[p + 1] << 16) + (b[p + 2] << 8) + b[p + 3]; let p = 8 + len(4);
  while (p + 8 <= b.length) { const end = Math.min(b.length, p + 8 + len(p + 4)), ours = b[p] === 0x4d && b[p + 1] === 0x54 && b[p + 2] === 0x72; let q = p + 8, st = 0; const vl = () => { let v = 0, x; do { x = b[q++]; v = v * 128 + (x & 127); } while (x & 128 && q < end); return v; }; while (ours && q < end) { vl(); let s = b[q]; if (s & 128) q++; else s = st; if (s === 0xff) { q++; const n = vl(); q += n; } else if (s >= 0xf0) { const n = vl(); q += n; } else if (s < 128) break; else { st = s; const n = (s & 0xe0) === 0xc0 ? 1 : 2; out.push([s, ...b.slice(q, q + n)]); q += n; } } p = end; }
  return out;
}
const fileName = (t) => plainName(t).replace(/[^\w .()'-]+/g, '_').trim() || 'Preset', readFile = async (f) => { const d = tidy(M.fromFile(channelMessages(new Uint8Array(await f.arrayBuffer())))); return textOf(d) ? d : putText(d, f.name.replace(/\.midi?$/i, '')); };
const toFile = (d) => writeSmf({ ppq: 480, tracks: [{ events: M.fileMessages(d, unit.version || 1081).map((bytes, i) => ({ tick: 2 * i, bytes })) }] });
const openFile = { label: 'Open a preset file', title: 'A preset (.mid) of the Haken Editor, from firmware 10.10 or later. It plays at once and is not stored', sends: true, run: async (api) => { const [f] = await pickFiles('.mid,.midi', false); if (!f) return false; const d = await readFile(f); if (api.g.connected) { await ready(api); await sendAll(api, M.presetMessages(d, unit.has)); unit.has = u8(d); } api.setData(d); return true; } };
const saveFile = { label: 'Save as a preset file', title: 'A .mid file that the Haken Editor can open', run: async (api) => { downloadBlob(toFile(api.data), `${fileName(textOf(api.data))}.mid`, 'audio/midi'); return true; } };
const addFiles = { label: 'Add preset files to the Branch Library', title: 'Many .mid files of the Haken Editor at once. The Branch Library then sends them or gives them to the Head Library', run: async (api) => {
  const files = await pickFiles('.mid,.midi', true), out = [], bad = []; if (!files.length) return false; for (const f of files) { try { out.push(box(await readFile(f))); } catch { bad.push(f.name); } } await keep(api.g, `Preset files (${out.length})`, out, `${out.length} preset files.`); api.toast(bad.length ? `${out.length} added. Not readable: ${bad.slice(0, 4).join(', ')}${bad.length > 4 ? ` and ${bad.length - 4} more` : ''}.` : `${out.length} added to the Branch Library.`, bad.length ? 'warn' : 'good', 6000); return true; } };
const copyFormula = { label: 'Copy a formula', title: 'All settings of one formula into another one', sends: true, run: async (api) => {
  const list = FORMULA.map((t, i) => ({ value: String(i + 1), label: t })), r = await api.form('Copy a formula', [{ key: 'from', label: 'From', type: 'select', value: String(api.data[AT.FSEL]), options: list }, { key: 'to', label: 'To', type: 'select', value: '1', options: list }], 'Copy'); if (!r || r.from === r.to) return false;
  const d = u8(api.data), a = formAt(Number(r.from), 0), b = formAt(Number(r.to), 0); d.set(d.slice(a, a + 128), b); d[AT.FSEL] = Number(r.to); if (api.g.connected) await sendAll(api, M.formPoke(Number(r.to), d, M.FORM_IDS)); api.setData(d); return true; } };

// ---------------------------------------------------------------- the preset page
const W_GROUP = [50, 40, 41, 13, 42];
function change(p, d) {
  if (p.look) return null; if (p.macro !== undefined) return M.macroMessages(p.macro, d[AT.HI + p.macro], d[AT.LO + p.macro]); if (p.cell) return M.cellEdit(d, d[AT.RSEL], d[AT.CSEL]);
  if (p.form !== undefined) return M.formPoke(d[AT.FSEL], d, W_GROUP.includes(p.form) ? W_GROUP : [...(p.sign !== undefined ? [p.sign] : []), p.form]);
  if (p.tuning) return [[CC, M.TUNING, d[AT.CC + M.TUNING]]]; if (p.cc !== undefined) return [[0xb0, p.cc, d[AT.CC + p.cc]]]; if (p.mat !== undefined) return M.matPoke(d, [p.mat]); return M.partPoke(p.part, d[p.part]);
}
const hearInto = { d: null, moved: false }, ear = M.createReader((at, v) => { if (hearInto.d[at] !== v) { hearInto.d[at] = v; hearInto.moved = true; } }, (at) => hearInto.d[at]);
/** A pedal or a control moved on the unit: controllers on channel 1. */
function hear(raw, d) { if (unit.busy || raw[0] !== 0xb0 || !d) return null; hearInto.d = u8(d); hearInto.moved = false; ear.feed(raw); return hearInto.moved ? hearInto.d : null; }
const texts = [['i', 'Control i'], ['ii', 'Control ii'], ['iii', 'Control iii'], ['iv', 'Control iv'], ['v', 'Control v'], ['vi', 'Control vi'], ['C', 'Kinds'], ['A', 'Author']].map(([key, label]) => ({
  label, section: 'play', card: 'Names in this preset', length: 40, allow: (c) => c > 31 && c < 127 && c !== 61, get: (d) => P.textParts(d)[key] || '', set: (d, t) => P.putTextPart(d, key, t), send: (d) => M.textMessages(textOf(d, AT.TEXT, TEXT)),
  help: key === 'C' ? 'Codes with _ between them, the main kind first: WI_RS' : key === 'A' ? 'Who made it' : 'Name, or Name_Low_High: Body_Small_Large',
}));
const GROUPS = [...new Set(P.PARAMS.map((p) => p.group))], INFO = Object.fromEntries(GROUPS.map((g) => [g, {}]));
Object.assign(INFO, {
  Matrix: { wide: true, note: 'Each row is a source, each column a setting of the sound. A point multiplies the row by a formula or a number and adds it to the column. Click a point, then set it.', draw: drawMatrix },
  Formula: { note: (d) => { const l = P.usesOf(d, d[AT.FSEL]); return l.length ? `Used: ${l.slice(0, 4).join('; ')}${l.length > 4 ? `; and ${l.length - 4} more` : ''}.` : 'No point of the matrix uses this formula.'; } },
}); for (const g of P.GRAPHS) INFO[g] = { wide: true, note: 'A curve of 48 points for formulas and banks.', steps: { lanes: { '': 'Point' }, ...(g === P.GRAPHS[0] ? {} : { zero: { Point: 48 } }), end: () => 48 } };
const boxed = (msgs) => msgs.map(unbox).find(Boolean)?.data ?? null, nameIn = (ctx, b, i) => String(ctx?.names?.preset?.get?.(`${b}:${i}`) || '').trim();
const looks = (d, was) => { if (was) for (const k of ['FSEL', 'RSEL', 'CSEL']) d[AT[k]] = was[AT[k]]; return tidy(d); };
const preset = {
  key: 'preset', page: 'Preset', navGroup: 'sounds', icon: '▦', label: 'Preset', size: SIZE, init: () => simplePreset(), params: P.PARAMS, cols: 4, sections: P.SECTIONS, layout: GROUPS.map((group) => ({ group })), groupInfo: INFO, namesFrom: ['preset'], category: categoryOf, ...presetPart,
  name: (d) => plainName(textOf(d)), setName: (d, t) => putText(d, t), nameField: [{ length: NAME - 1, get: (d) => plainName(textOf(d)), set: (d, t) => putText(d, t), send: (d) => M.nameMessages(textOf(d)), help: 'Up to 31 letters, digits and signs. In a user place the first 20 stay' }, ...texts],
  note: 'Changes play at once and are not stored. Store keeps them in a user preset. The presets of the maker cannot be changed.',
  fetch: async (api) => { await ready(api); return looks(await current(api), api.data); }, receive: (raw, d) => hear(raw, d), sendParam: (p, _v, d) => change(p, d), sendAll: { label: 'Send', memory: false, title: 'Send the whole preset: it plays at once', build: (d) => M.presetMessages(d, unit.has) }, toSyx: (d) => box(d), fromSyx: boxed, actions: [openFile, saveFile, addFiles, copyFormula, putBack],
  slots: {
    label: 'Presets', banks: () => [[0, 'User'], ...range(unit.banks).map((b) => [b + 1, `Maker ${three(b * 128)}-${three(b * 128 + 127)}`])], count: (b) => (Number(b) ? 128 : unit.users), slotLabel: (b, i) => (Number(b) ? three((Number(b) - 1) * 128 + i) : String(i + 1)), name: (d) => plainName(textOf(d)), scanNote: () => 'The sound does not change.',
    scanBank: async (api, b, onName) => { const all = await names(api, !Number(b)), l = all[Number(b) ? Number(b) - 1 : 0] || []; for (const i of range(Number(b) ? 128 : unit.users)) onName(i, l[i] ?? ''); if (Number(b)) all.forEach((x, k) => { if (k !== Number(b) - 1) x.forEach((t, i) => api.g.setSlotName?.('preset', k + 1, i, t)); }); },
    fetch: async (api, b, i) => { await ready(api); return apart(api, () => load(api, slotOf(b, i))); }, recall: (b, i) => { const s = slotOf(b, i); return M.select(s.hi, s.lo, s.pc); }, play: async (api, b, i) => { await ready(api); const d = await load(api, slotOf(b, i)); api.setData?.(looks(d, api.data)); return d; }, writable: (b) => !Number(b), store: (_b, i, _ctx, d) => store(d, i, unit.has),
    storeQuestion: (b, i, ctx, d) => { const was = nameIn(ctx, b, i); return `Store "${plainName(textOf(d))}" in user preset ${i + 1}? It replaces ${was ? `"${was}"` : 'what is there'}.`; }, stored: async (api, _b, i, d) => { const r = await afterSend(api, [...M.storeMessages(d, i)]); if (r.unread.length) throw new Error('No answer.'); return !r.lost.length; },
  },
};

// ---------------------------------------------------------------- the page of the unit
const settings = {
  key: 'unit', page: 'Unit', navGroup: 'settings', icon: '⚙', label: 'Unit settings', size: SIZE, generator: false, mainlib: false, init: emptyPreset, params: P.UNIT_PARAMS, cols: 4, name: () => '', layout: [...new Set(P.UNIT_PARAMS.map((p) => p.group))].map((group) => ({ group })), groupInfo: {}, note: () => `${unit.model ? `${UNITS[unit.model] ?? 'Unit'}, firmware ${(unit.version / 100).toFixed(2)}. ` : ''}Changes work at once. This editor does not store them: do that in the Haken Editor.`,
  fetch: async (api) => { await ready(api); return plain(api); }, sendParam: (p, _v, d) => change(p, d), toSyx: null, fromSyx: null,
};

// ---------------------------------------------------------------- simulator
/** What the unit sends for its edit buffer (request 16): all settings, but not the formulas. */
export function dumpMessages(d, { hi, lo, pc }, code = 8, version = 1081) {
  const cc = (a, v) => [CC, a, v], streamOf = (id, at, n) => M.stream(id, d.slice(at, at + n));
  return [cc(104, code << 2), cc(102, version >> 7), cc(103, version & 127), ...M.textMessages(textOf(d, AT.TEXT, TEXT)), ...[...M.PRESET_CC, 27, 67, 68].map((n) => [0xb0, n, d[AT.CC + n]]), cc(M.TUNING, d[AT.CC + M.TUNING]), ...range(M.MACROS).flatMap((i) => M.macroMessages(i, d[AT.HI + i], d[AT.LO + i])), ...M.matrixMessages(d), ...M.matPoke(d, [...M.MAT_IDS, ...M.UNIT_IDS]),
    ...streamOf(14, AT.CONV, 30), ...[2, 3, 4].flatMap((id, i) => streamOf(id, AT.GRAPH + i * M.POINTS, M.POINTS)), ...streamOf(5, AT.TRIM0, 48), ...streamOf(6, AT.TRIM1, 48), ...streamOf(11, AT.KIN, 48), ...streamOf(12, AT.BIQ, 48), ...M.nameMessages(textOf(d)), cc(0, hi), cc(32, lo), [0xcf, pc]];
}
function simulate() {
  const demo = (i, t) => { const d = simplePreset({ name: t, oscs: [{ wave: i % 4, octave: 0, level: 0.7 }, { wave: (i + 1) % 4, octave: i % 3 - 1, level: 0.3 }], filter: { type: ['lpf', 'bpf', 'lpf', 'hpf'][i % 4], kHz: [4, 1.2, 9, 0.3][i % 4], bandwidth: 0.6, cascade: i % 2 } }); return P.putTextPart(P.putTextPart(d, 'C', ['WI', 'ST', 'KY', 'PE'][i % 4]), 'A', 'Demo'); };
  const st = { users: range(16).map((i) => demo(i, `Demo ${i + 1}.${i + 1}`)), system: range(24).map((i) => demo(i + 1, `Maker Demo ${i + 1}`)), at: { hi: 0, lo: 0, pc: 0 }, edit: null, tell: false, bank: [0, 0] }; st.edit = u8(st.users[0]); const rd = M.createReader((at, v) => { st.edit[at] = v; }, (at) => st.edit[at]);
  const list = (l, hi, a, b) => [[CC, 109, a], ...l.flatMap((d, i) => [...M.nameMessages(textOf(d)), ...M.textMessages(textOf(d, AT.TEXT, TEXT)), [CC, 0, hi], [CC, 32, i >> 7], [0xcf, i & 127]]), [CC, 109, b]], place = () => [[CC, 0, st.at.hi], [CC, 32, st.at.lo], [0xcf, st.at.pc]], dump = () => (st.tell ? dumpMessages(st.edit, st.at) : place());
  return {
    state: st,
    handle(raw) {
      if (raw[0] === 0xf0) return []; const [s, a, v] = raw;
      if (s === 0xcf) { const l = st.bank[0] === 127 ? st.system : st.users, d = l[st.bank[1] * 128 + a]; if (!d) return []; st.at = { hi: st.bank[0], lo: st.bank[1], pc: a }; st.edit = u8(d); return place(); }
      if (s === CC) { if (a === 0) { st.bank[0] = v; return []; } if (a === 32) { st.bank[1] = v; return []; } if (a === 116) return [[CC, 118, 1]]; if (a === 45 && v === 124) { st.tell = true; return []; } if (a === 110) return v === 100 ? M.fileMessages(st.edit) : []; if (a === 112) { if (st.users[v] && st.bank[0] === 0) { st.users[v] = u8(st.edit); st.at = { hi: 0, lo: 0, pc: v }; } return []; } if (a === 109) return v === 16 ? dump() : v === 32 ? [...list(st.users, 0, 54, 55), ...dump()] : v === 39 ? [...list(st.system, 127, 49, 40), ...dump()] : []; }
      rd.feed(raw); return [];
    },
  };
}

// ---------------------------------------------------------------- library, complete dump
const title = (b) => (b.stored ? `User preset ${b.n + 1}` : 'Preset');
function libraryItems(msgs) { return msgs.map((m, i) => { const b = unbox(m); return b ? { key: b.stored ? `user:${b.n}` : `edit:${i}`, label: title(b), name: plainName(textOf(b.data)), object: 'preset', data: b.data, msgs: [m] } : { key: `x${i}`, label: 'Other message', name: '', object: null, msgs: [m] }; }); }
const sendQuestion = (msgs) => { const l = placesIn(msgs); return l.length ? { title: 'Store', ok: 'Send', text: `This replaces ${count(l)} in the unit.`, more: 'The editor reads what is replaced first and keeps it in the Branch Library.' } : null; };
const completeDump = (g) => startTransfer(g, {
  title: 'Complete dump', text: 'All user presets. The sound changes while they are read, then it is put back. The presets of the maker are not read.', direction: 'read', exclusive: false, hold: false, done: (t) => `User presets read (${t}). They are in the Branch Library.`,
  run: async (io) => { const api = { g, ctx: g.ctx }, out = []; let bytes = 0; const l = (await names(api, true))[0] || []; l.forEach((t, i) => g.setSlotName?.('preset', 0, i, t)); await apart(api, async () => { for (const n of range(unit.users)) { io.progress(n, unit.users, l[n] || `Preset ${n + 1}`); out.push(box(await load(api, slotOf(0, n)), n)); bytes += SIZE; io.tally?.(bytes); } }); await keep(g, `User presets ${new Date().toLocaleString()}`, out, 'all user presets. Send it to put them back.'); io.progress(1, 1, 'Saved'); return bytes; },
});
function describe(raw) { const b = raw[0] === 0xf0 ? unbox(raw) : null; return b ? `${title(b)}: ${plainName(textOf(b.data))}` : null; }

const def = {
  unitSetup: [{ name: 'Firmware', value: '10.10 or later', need: 'this editor.', required: true, more: 'Older firmware sends its presets in another form. The Haken Editor updates the unit.' }],
  coverage: 'Edits a whole EaganMatrix preset live: matrix, the 44 formulas, sources, banks, graphs, output and playing settings. Reads the user presets and the ones of the maker, stores the user presets, opens and saves preset files of the Haken Editor.',
  noSysex: true, identity: false, deviceId: false, channel: false, sds: false, keyboard: true, minGap: 1, gapAfter: (b) => (b[0] === CC && b[1] === 112 ? 300 : b[0] === 0xcf ? 60 : b[0] === CC && b[1] === 56 && b[2] === 127 ? 2 : 0), describe,
  recognise: (raw) => !!unbox(raw), isOwn: (raw) => !!unbox(raw), neverSend: M.refused, skipOnSend: (raw) => (unbox(raw) ? null : M.refused(raw) ? 'not for this unit' : null), tidySend, sendQuestion, beforeWrite, afterSend, completeDump, completeDumpTitle: 'Read all user presets and save them in the Branch Library', simulate, libraryItems, objects: [preset, settings],
  midiNotes: [
    'The editor messages are controllers and poly pressure on MIDI channel 16, through USB. There is no SysEx.', 'CC 109 with 16 asks for the current preset, 32 for the names of the user presets, 39 for the ones of the maker. CC 110 with 100 asks for the preset in the form of a file: only so does the unit tell its formulas.', 'CC 56 opens a stream (0 name, 1 texts, 2 to 4 graphs, 19 a formula, 20 settings of the matrix) and 127 closes it. Poly pressure carries two values.',
    'CC 40, 41 and 44 are the row, the column and the value of a point of the matrix. CC 34 chooses a formula.', 'CC 0, CC 32 and a program change on channel 16 load a preset: CC 0 is 0 for the user presets, 127 for the ones of the maker. CC 112 stores in a user preset.', 'Controls i to vi are CC 12 to 17 on channel 1, the others CC 40 to 63 and 102 to 119. CC 86 or 97 before them gives the low part.',
    'The editor never sends the commands that update, reset, calibrate, erase or test the unit, or that write its settings to its memory.', 'The library keeps a preset as one message that starts with F0 7D 48 4B. It is only for files and never goes to the unit as it is.',
  ],
};
Object.defineProperty(def, 'inner', { enumerable: false, value: { unit, current, plain, load, names, putBack, change, afterSend, beforeWrite, tidySend, toFile, forget, texts } });
export default def;
