// Line 6 M13: the editor. Messages, memory and texts are from the unit's own program (2.04); see docs/devices/line6-m13.md.
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { startTransfer } from '../generic/dumpjob.js';
import { programChoices } from '../generic/program-list.js';
import { SIZE, SETUP_SIZE, BODY, NAME, G, PARAMS, SETUP_PARAMS, SETUP_GROUPS, LETTERS, range, word, putWord, nameOf, setName, clean, cleanSetup, initScene, initSetup, isAutoSave, fxGroup, slotGroup, unitAt, putModel } from './line6-m13-params.js';
import { toCommon as effectsOf, fromCommon as effectsFrom } from './line6-m13-translate.js';

const UNIT = 'M13', H = [0xf0, 0x00, 0x01, 0x0c, 0x0e], END = 0xf7, FAMILY = 'line6-m13';
const equal = (a, b) => a?.length === b?.length && a.every((v, i) => v === b[i]), msg = (...b) => Uint8Array.from([...H, ...b, END]), flatBytes = (msgs) => Uint8Array.from(msgs.flatMap((m) => Array.from(m)));

// ------------------------------------------------------------------ places: 4 folders of 12 scenes
export const FOLDERS = 4, SCENES = 12;
/** The names of the manual: program number 0 is scene 1C, 11 is 4A. */
export const sceneName = (i) => `${1 + Math.trunc(i / 3)}${'CBA'[i % 3]}`;
const placeName = (f, i) => `folder ${f + 1}, scene ${sceneName(i)}`;

// ------------------------------------------------------------------ messages. An object (a scene, the setup) is a run of data messages of 128 bytes
const SETUP = 5, EDIT = 6, STORED = 3, HEAD = 0x18, ASK = { setup: 5, edit: 6, folders: [3, 7, 8, 9] }, ASKS = [3, 5, 6, 7, 8, 9, 0x7e, 0x7f];
function pack(d) { const out = []; for (let i = 0; i < d.length; i += 7) { const g = Array.from(d.subarray(i, i + 7)); out.push(g.reduce((s, x, k) => s | (x >> 7) << (6 - k), 0), ...g.map((x) => x & 127)); } return out; }
function unpack(b) { const out = []; for (let i = 0; i < b.length; i += 8) for (let k = 1; k < 8 && i + k < b.length; k++) out.push(b[i + k] | ((b[i] >> (6 - k + 1)) & 1) << 7); return Uint8Array.from(out); }
const sum7 = (a) => a.reduce((s, v) => s + v, 0) & 127;
/** The unit's own check of an object: the sum of all its words after the first. */
export function checksum(d) { let t = 0; for (let a = 4; a < d.length; a += 4) t = (t + word(d, a)) >>> 0; return t === 0xffffffff ? 0xfffffffe : t === 0 ? 0xfffffffe : t; }
/** An object as messages: its head is made new, its body is what the editor holds. */
function objectMessages(type, folder, scene, body) {
  const d = Uint8Array.from(body); d.fill(0, 0, BODY); putWord(d, 4, d.length); d[8] = type; d[0xa] = folder; d[0xb] = scene; d[0xd] = 0x0e; putWord(d, 0x10, 1); putWord(d, 0xfc, 0xffffffff); putWord(d, 0, checksum(d));
  const out = []; for (let i = 0; i < d.length; i += 128) { const p = [127, ...pack(d.subarray(i, i + 128))]; out.push(msg(1, i / 128, ...p, sum7(p))); } return out;
}
export const editMessages = (d) => objectMessages(EDIT, 0, 0, d);
export function storeMessages(f, i, d) { if (!(f >= 0 && f < FOLDERS && i >= 0 && i < SCENES)) throw new Error('No such scene.'); return objectMessages(STORED, f, i, d); }
export const setupMessages = (d) => objectMessages(SETUP, 0, 0, d);
const request = (cmd, n) => (n === undefined ? msg(0, cmd) : msg(0, cmd, n)), answer = (seq, status = 0) => msg(2, seq, status);
const IDENTITY = Uint8Array.from([0xf0, 0x7e, 0x7f, 0x06, 0x01, END]);
export const parseIdentity = (b) => (b?.length === 17 && b[1] === 0x7e && b[3] === 6 && b[4] === 2 && b[5] === 0 && b[6] === 1 && b[7] === 0x0c && b[8] === 0x0e ? { version: String.fromCharCode(...b.slice(12, 16)) } : null);
const isOurs = (b) => b?.length > 6 && H.every((v, i) => b[i] === v) && b[b.length - 1] === END && Array.prototype.every.call(b.slice(1, -1), (v) => v < 128);
/** {what: data, ask, answer, other, broken}. "other" is everything that the editor neither uses nor sends. */
export function parse(raw) {
  if (!isOurs(raw)) return null; const op = raw[5], a = raw.slice(6, -1);
  if (op === 1) { const n = a[1] + 1, p = a.slice(1, -1); if (a.length < 4 || p.length !== 1 + n + Math.ceil(n / 7) || sum7(p) !== a[a.length - 1]) return { what: 'broken' }; return { what: 'data', seq: a[0], bytes: unpack(p.slice(1)) }; }
  if (op === 2) return a.length === 2 ? { what: 'answer', seq: a[0], status: a[1] } : { what: 'broken' };
  if (op === 0 && ASKS.includes(a[0]) && a.length < 3) return { what: 'ask', cmd: a[0], n: a[1] }; return { what: 'other', op };
}
const headOf = (d) => ({ type: d[8], folder: d[0xa], scene: d[0xb], size: word(d, 4) });
const known = (h) => (h.type === SETUP ? h.size === SETUP_SIZE : (h.type === EDIT || (h.type === STORED && h.folder < FOLDERS && h.scene < SCENES)) && h.size === SIZE);
/** Puts data messages together. push(m) gives the object {type, folder, scene, data} with its last message, or null. */
function collector() {
  let parts = [], next = 0;
  return { push(m) {
    if (m.seq === 0) { parts = []; next = 0; } if (m.seq !== next) { parts = []; next = 0; return null; } parts.push(m.bytes); next++;
    const size = parts[0].length >= HEAD ? word(parts[0], 4) : 0; if (size !== SIZE && size !== SETUP_SIZE) return null; if (parts.length * 128 < size) return null;
    const d = new Uint8Array(size); parts.forEach((p, i) => d.set(p.subarray(0, size - i * 128), i * 128)); parts = []; next = 0; const h = headOf(d); if (word(d, 0) !== checksum(d) || !known(h)) return null;
    return { type: h.type, folder: h.folder, scene: h.scene, data: bare(h.type === SETUP ? cleanSetup(d) : clean(d)) };
  } };
}
/** The head is not a part of the sound. */
const bare = (d) => { d.fill(0, 0, BODY); return d; };
/** The objects in a list of messages, and the other messages. */
export function objectsIn(msgs) { const c = collector(), objects = [], rest = []; for (const raw of msgs) { const m = parse(raw); if (m?.what !== 'data') { rest.push(raw); continue; } const o = c.push(m); if (o) objects.push(o); } return { objects, rest }; }
const again = (o) => (o.type === STORED ? storeMessages(o.folder, o.scene, o.data) : o.type === EDIT ? editMessages(o.data) : setupMessages(o.data));
function refused(raw) {
  const m = parse(raw); if (m?.what === 'broken') return 'message(s) that are damaged'; if (m?.what === 'other') return 'message(s) that the editor never sends';
  return m?.what === 'data' && m.seq === 0 && !known(headOf(m.bytes)) ? 'scene(s) for a place that the unit does not have' : null;
}

// ------------------------------------------------------------------ what the editor knows of the unit, for one connection
const unit = { target: [0, 0], who: null, setup: null, undo: [] };
let session; const forget = () => Object.assign(unit, { who: null, setup: null, undo: [] }), same = (ctx) => { if (ctx && ctx.loaded !== session) { session = ctx.loaded; forget(); } return unit; }, watched = new WeakSet();
const NO_ANSWER = `No answer. Connect both MIDI cables, and leave the tuner of the ${UNIT}.`;
const hear = (raw) => { const m = parse(raw); return m?.what === 'data' ? m : null; };
/** Ask for objects. The unit waits a moment for our word after each message, so each one gets it. */
async function read(api, bytes, count, ok, onOne) {
  same(api.ctx); let why = NO_ANSWER;
  for (let k = 0; k < 2; k++) {
    const c = collector(), got = [];
    try {
      await api.g.client.request(bytes, { timeout: 1500, quiet: 1500, match: () => false, complete: () => got.length >= count, collect: (_m, raw) => { const m = hear(raw); if (!m) return false; api.g.client.sendNow(answer(m.seq)); const o = c.push(m); if (o && ok(o)) { got.push(o); onOne?.(o, got.length); } return true; } });
      return got;
    } catch (err) { if (err?.cancelled) throw err; if (got.length) why = `Only ${got.length} of ${count} scenes came. Read again.`; }
  }
  throw new Error(why);
}
const readSetup = async (api) => { const d = (await read(api, request(ASK.setup), 1, (o) => o.type === SETUP))[0].data; unit.setup = d.slice(); return d; };
const readEdit = async (api) => (await read(api, request(ASK.edit), 1, (o) => o.type === EDIT))[0].data;
const readOne = async (api, f, i) => (await read(api, request(ASK.folders[f], i), 1, (o) => o.type === STORED && o.folder === f && o.scene === i))[0].data;
async function readFolder(api, f, onOne) { const seen = new Map(); await read(api, request(ASK.folders[f]), SCENES, (o) => o.type === STORED && o.folder === f && !seen.has(o.scene) && !!seen.set(o.scene, o.data), (o) => onOne?.(o.scene, o.data)); return range(SCENES).map((i) => seen.get(i)); }
/** Which unit it is, and its setup: the channel that it hears. */
async function ready(api) {
  same(api.ctx); if (api.g.transport?.on && !watched.has(api.g)) { watched.add(api.g); const off = api.g.transport.on('connection', forget); api.g.on?.('destroyed', () => { forget(); off?.(); }); }
  if (unit.who) return unit.who; let who = null; for (let k = 0; k < 2 && !who; k++) { try { const r = await api.g.client.request(IDENTITY, { match: (_m, raw) => !!parseIdentity(raw), timeout: 1500 }); who = parseIdentity(r.raw ?? r); } catch (err) { if (err?.cancelled) throw err; } }
  if (!who) throw new Error(NO_ANSWER); await readSetup(api); unit.who = who; return who;
}
const chOf = (ctx) => { const c = same(ctx).setup?.[0x105]; return c >= 0 && c < 16 ? c : (ctx?.channel ?? 0) & 15; };
const load = (ctx, f, i) => Uint8Array.from([0xc0 | chOf(ctx), f * SCENES + i]);

/** Send objects, and wait for the unit's word after each message. */
async function write(api, msgs) {
  for (const m of msgs) { const seq = parse(m).seq, r = await api.g.client.request(m, { timeout: 3000, match: (_m, raw) => { const a = parse(raw); return a?.what === 'answer' && (a.seq === seq || a.status > 0); } }); if (parse(r.raw ?? r)?.status) throw new Error(`The ${UNIT} did not take it. Try again.`); }
}
/** The whole scene: a change is heard at once. A later change takes the place of one that still waits. */
const whole = (d) => Object.assign(editMessages(clean(d)), { sendKey: 'scene:edit' });

// ------------------------------------------------------------------ translator
function toCommon(d0) { const d = bare(clean(d0)); return { model: 1, kind: 'effect', name: nameOf(d).trim(), effects: effectsOf(d), extra: { family: FAMILY, model: FAMILY, data: Array.from(d), match: hashBytes(d) } }; }
function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra; if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === SIZE) { r.mapped.push('Scene (exact)'); return { data: bare(clean(x.data)), report: tidy(r) }; }
  const d = bare(clean(base || initScene())), used = new Set(), fx = c?.effects || {}; effectsFrom(fx, d, r, (k) => used.add(k));
  for (const k of Object.keys(fx)) if (!used.has(k)) r.dropped.push(`Effect ${k}`); if (used.size) { if (c.name) setName(d, c.name); } else r.dropped.push('No effect in the source sound: the scene keeps its values');
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ storing, the backup, Put back
const key = (f, i) => f * SCENES + i, writes = (msgs) => { const w = new Map(); for (const o of objectsIn(msgs).objects) if (o.type === STORED) w.set(key(o.folder, o.scene), o.data); return w; }, spot = (n) => [Math.trunc(n / SCENES), n % SCENES];
const stores = (w) => [...w].flatMap(([n, d]) => storeMessages(...spot(n), d)), count = (w) => (w.size === 1 ? placeName(...spot([...w.keys()][0])) : `${w.size} scenes`);
async function keep(g, name, msgs, notes) { if (!g.host?.library?.put) return; await g.host.library.put({ device: g.entry.id, name, bytes: flatBytes(msgs), kind: 'sysex', notes: `${UNIT}, ${new Date().toLocaleString()}: ${notes}` }); g.emit?.('library'); }
const readSome = async (api, list) => { const out = new Map(); for (const n of list) out.set(n, await readOne(api, ...spot(n))); return out; };
/** Before a write: read what it replaces, into the Branch Library and for "Put back". */
async function beforeWrite(api, msgs) {
  const w = writes(msgs); if (!w.size) return true; await ready(api); const undo = stores(await readSome(api, [...w.keys()]));
  await keep(api.g, `Before a store: ${count(w)}`, undo, 'what a store replaced. Send it to put it back.'); unit.undo.push(undo); if (unit.undo.length > 10) unit.undo.shift(); return true;
}
/** Read back what was stored; what is different is stored once more. */
async function afterSend(api, msgs) {
  same(api.ctx); if (objectsIn(msgs).objects.some((o) => o.type === SETUP)) { unit.setup = null; try { await readSetup(api); } catch { /* not known: as Auto Save */ } } const w = writes(msgs), lost = [], unread = []; if (!w.size) return { lost, unread };
  try {
    const bad = new Map(); for (const [n, d] of await readSome(api, [...w.keys()])) if (!equal(d, w.get(n))) bad.set(n, w.get(n));
    if (bad.size) { await write(api, stores(bad)); for (const [n, d] of await readSome(api, [...bad.keys()])) if (!equal(d, w.get(n))) lost.push(placeName(...spot(n))); }
  } catch { unread.push(w.size === 1 ? count(w) : 'the scenes'); }
  return { lost, unread };
}
const putBack = {
  label: 'Put back', title: 'Undo the last store: write what it replaced', available: () => unit.undo.length > 0,
  run: async (api) => {
    const last = unit.undo.at(-1); if (!last || !(await api.confirm('Put back', 'Write what the last store replaced back into the unit?', 'Put back'))) return false;
    await write(api, last); unit.undo.splice(unit.undo.indexOf(last), 1); const back = await afterSend(api, last), bad = [...back.lost, ...back.unread];
    api.toast(bad.length ? `Not put back: ${bad.join(', ')}.` : 'The last store is undone.', bad.length ? 'warn' : 'good', bad.length ? 10000 : 4000); api.g.emit?.('refresh'); return true;
  },
};

// ------------------------------------------------------------------ the pages
const nameIn = (ctx, f, i) => String(ctx?.names?.scene?.get?.(`${f}:${i}`) || '').trim();
/** Only with Manual Save does a scene that arrives stay out of the memory: with Auto Save the unit stores it when another scene is chosen. A setup that was
 *  not read counts as Auto Save, so that Audition (edit buffer only, never stored) does not send. The setup is read again with each scene. */
const manual = () => !!unit.setup && !isAutoSave(unit.setup);
const auditionWhy = (setup) => (!setup ? 'The setup is not read yet: a tried sound could be stored. Read the scene or the setup first.' : isAutoSave(setup) ? 'Auto Save is on: a tried sound would be stored. Set Saving to Manual Save on the Setup page, then Write setup.' : null);
const sceneObject = {
  key: 'scene', page: 'Scene', icon: '♫', label: 'Scene', size: SIZE, init: () => initScene(), params: PARAMS, cols: 4, namesFrom: ['scene'], category: () => 'none', patchKinds: ['scene', 'effect'], toCommon, fromCommon, sendParam: (_p, _v, d) => whole(d),
  sections: [{ key: 'scene', label: 'Scene' }, ...range(4).map((u) => ({ key: `fx${u + 1}`, label: `FX unit ${u + 1}` }))],
  layout: [{ group: G.scene }, { group: G.gate }, { group: G.path }, ...range(4).flatMap((u) => [{ group: fxGroup(u), wide: true }, ...LETTERS.map((_, s) => ({ group: slotGroup(u, s) }))])], groupInfo: {},
  name: (d) => nameOf(d).trim(), setName, nameField: { length: NAME, get: nameOf, set: setName, help: 'Up to 20 letters, digits and signs', send: (d) => whole(d) },
  note: (ctx) => (same(ctx).setup && !isAutoSave(unit.setup) ? 'Changes play at once and are not stored. Store keeps them.' : 'Changes play at once. With Auto Save on, the unit stores the changed scene when you go to another one. Audition needs Manual Save: choose it on the Setup page, then Write setup.'),
  target: { label: 'Scene', title: 'The place for Send as a file', options: (ctx) => range(FOLDERS).flatMap((f) => programChoices(ctx, { object: 'scene', bank: f, count: SCENES, label: (i) => `${f + 1}: ${sceneName(i)}` }).map(([v, t]) => [f * SCENES + Number(v), t])), value: () => key(...unit.target), set: (v) => { unit.target = spot(Number(v)); } },
  fetch: async (api) => { await ready(api); await readSetup(api); return readEdit(api); },
  toSyx: (d) => storeMessages(...unit.target, clean(d)), fromSyx: (msgs) => objectsIn(msgs).objects.find((o) => o.type !== SETUP)?.data ?? null,
  sendAll: { label: 'Send', title: 'Send the whole scene: it plays at once', get memory() { return !manual(); }, auditionWhy: (ctx) => auditionWhy(same(ctx).setup), build: (d) => editMessages(clean(d)) }, actions: [putBack],
  slots: {
    label: 'Scenes', banks: range(FOLDERS).map((f) => [f, `Folder ${f + 1}`]), count: SCENES, slotLabel: (_f, i) => sceneName(i), name: (d) => nameOf(d).trim(), scanNote: () => 'The sound does not change.',
    fetch: async (api, f, i) => { await ready(api); unit.target = [Number(f), i]; return readOne(api, Number(f), i); }, scanBank: async (api, f, onName) => { await ready(api); await readFolder(api, Number(f), (i, d) => onName(i, nameOf(d).trim())); },
    recall: (f, i, ctx) => [load(ctx, Number(f), i)],
    play: async (api, f, i) => { await ready(api); await api.g.client.send(load(api.ctx, Number(f), i)); unit.target = [Number(f), i]; await readSetup(api); return readEdit(api); },
    store: (f, i, _ctx, d) => { unit.target = [Number(f), i]; return storeMessages(Number(f), i, clean(d)); },
    storeQuestion: (f, i, ctx, d) => { const was = nameIn(ctx, f, i); return `Store "${nameOf(d).trim()}" in ${placeName(Number(f), i)}? It replaces ${was ? `"${was}"` : 'that scene'}.`; },
    stored: async (api, f, i, d) => { const r = await afterSend(api, storeMessages(Number(f), i, clean(d))); if (r.unread.length) throw new Error('No answer.'); return !r.lost.length; },
  },
};
/** The unit loads its scene again with a new setup. So the editor reads the scene that plays first, and sends it back. */
const writeSetup = {
  label: 'Write setup', title: 'Write these settings into the unit. The scene that plays stays as it is', sends: true,
  run: async (api) => {
    const d = api.data; await ready(api); const plays = await readEdit(api), now = await readSetup(api), out = cleanSetup(d); out[0x100] = now[0x100]; out[0x101] = now[0x101];
    await write(api, setupMessages(out)); await write(api, editMessages(plays)); unit.setup = null; const back = await readSetup(api), bad = SETUP_PARAMS.filter((p) => (p.get ? p.get(back) !== p.get(out) : back[p.offset] !== out[p.offset])).map((p) => p.label);
    api.toast(bad.length ? `The ${UNIT} did not take: ${bad.join(', ')}.` : 'The setup is written.', bad.length ? 'warn' : 'good', bad.length ? 10000 : 4000); return !bad.length;
  },
};
const setupObject = {
  key: 'setup', page: 'Setup', icon: '⚙', label: 'Setup', size: SETUP_SIZE, init: () => initSetup(), params: SETUP_PARAMS, cols: 3, name: () => '', generator: false, mainlib: false, notLive: true, sections: [{ key: 'setup', label: 'Setup' }], layout: SETUP_GROUPS.map((group) => ({ group })), groupInfo: {},
  note: 'Changes wait for Write setup.', fetch: async (api) => { await ready(api); return readSetup(api); }, actions: [writeSetup],
  toSyx: (d) => setupMessages(cleanSetup(d)), fromSyx: (msgs) => objectsIn(msgs).objects.find((o) => o.type === SETUP)?.data ?? null,
};

// ------------------------------------------------------------------ simulator
const demo = (n) => { const d = initScene(`Demo ${1 + Math.trunc(n / 12)}-${sceneName(n % 12)}`), list = PARAMS.find((p) => p.key === 'f1amodel').options; for (const u of range(4)) { d[unitAt(u)] = (n >> u) & 1; d[unitAt(u) + 1] = (n + u) % 3; if (n) putModel(d, u, (n + u) % 3, list[(n * 7 + u * 29) % list.length][0]); } return bare(clean(d)); };
/** A unit for demo mode and the tests, by the rules of its program. */
function simulate() {
  const st = { scenes: range(FOLDERS * SCENES).map(demo), setup: initSetup(), c: collector(), seq: 0, changed: false }; st.edit = st.scenes[0].slice(); const place = () => key(st.setup[0x100], st.setup[0x101]);
  const go = (n) => { if (st.changed && isAutoSave(st.setup)) st.scenes[place()] = st.edit.slice(); [st.setup[0x100], st.setup[0x101]] = spot(n); st.edit = st.scenes[n].slice(); st.changed = false; };
  return {
    state: st,
    handle(b) {
      if (equal(Array.from(b), Array.from(IDENTITY))) return [Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 2, 0, 1, 0x0c, 0x0e, 0x40, 0, 0, 0x30, 0x32, 0x30, 0x34, END])];
      const s = b[0] & 0xf0, ch = st.setup[0x105]; if (s < 0xf0 && ch < 16 && (b[0] & 15) !== ch) return [];
      if (s === 0xc0) { if (b[1] < FOLDERS * SCENES) go(b[1]); return []; }
      if (s === 0xb0) { const n = b[1] - 11; if (n >= 0 && n < 12) { const a = unitAt(Math.trunc(n / 3)); if (b[2] > 63) { st.edit[a] = 1; st.edit[a + 1] = n % 3; } else if (st.edit[a + 1] === n % 3) st.edit[a] = 0; st.changed = true; } return []; }
      const m = b[0] === 0xf0 ? (isOurs(b) ? parse(b) : null) : null; if (!m) return [];
      if (m.what === 'ask') {
        const f = ASK.folders.indexOf(m.cmd), folder = (k) => range(SCENES).flatMap((i) => storeMessages(k, i, st.scenes[key(k, i)])), setup = () => setupMessages(st.setup);
        if (m.cmd === ASK.setup) return setup(); if (m.cmd === ASK.edit) return editMessages(st.edit); if (m.cmd === 0x7e) return [...range(FOLDERS).flatMap(folder), ...setup()]; const k = f < 0 ? st.setup[0x100] : f; return m.n < SCENES ? storeMessages(k, m.n, st.scenes[key(k, m.n)]) : folder(k);
      }
      if (m.what === 'broken') { st.seq = -1; return [answer(b[6], 1)]; } if (m.what !== 'data') return [];
      if (m.seq === 0) st.seq = 0; if (m.seq !== st.seq) return [answer(m.seq, 2)]; st.seq++; const o = st.c.push(m); if (!o) return [answer(m.seq)]; st.seq = -1;
      if (o.type === EDIT) { st.edit = o.data; st.changed = true; } if (o.type === STORED) st.scenes[key(o.folder, o.scene)] = o.data; if (o.type === SETUP) { const n = key(o.data[0x100], o.data[0x101]); go(n); st.setup = o.data; } return [answer(m.seq)];
    },
  };
}

// ------------------------------------------------------------------ files, the definition
function libraryItems(msgs) {
  const { objects, rest } = objectsIn(msgs);
  return [...objects.map((o, i) => (o.type === SETUP ? { key: `s-${i}`, label: 'Setup', name: '', object: 'setup', data: o.data, msgs: setupMessages(o.data) }
    : { key: `${o.type === EDIT ? 'e' : `p${key(o.folder, o.scene)}`}-${i}`, label: o.type === EDIT ? 'Current scene' : `Folder ${o.folder + 1}, ${sceneName(o.scene)}`, name: nameOf(o.data).trim(), object: 'scene', data: o.data, msgs: again(o) })),
  ...rest.filter((raw) => !parse(raw) || parse(raw).what !== 'answer').map((raw, i) => ({ key: `x${i}`, label: describe(raw) || 'Other message', name: '', object: null, msgs: [Uint8Array.from(raw)] }))];
}
function describe(raw) {
  const m = parse(raw); if (!m) return null; if (m.what === 'data') { const h = m.seq === 0 && m.bytes.length >= HEAD ? headOf(m.bytes) : null; return `${UNIT} ${h && known(h) ? { [SETUP]: 'setup', [EDIT]: 'current scene', [STORED]: placeName(h.folder, h.scene) }[h.type] : 'data'}, part ${m.seq + 1}`; }
  if (m.what === 'ask') return `${UNIT} request: ${m.cmd === ASK.setup ? 'setup' : m.cmd === ASK.edit ? 'current scene' : m.cmd === 0x7e ? 'everything' : m.cmd === 0x7f ? 'the current folder' : m.n < SCENES ? placeName(ASK.folders.indexOf(m.cmd), m.n) : `folder ${ASK.folders.indexOf(m.cmd) + 1}`}`;
  return `${UNIT} ${m.what === 'answer' ? ['answer: taken', 'answer: damaged'][m.status] ?? 'answer: not taken' : m.what === 'broken' ? 'damaged message' : `message ${m.op.toString(16).toUpperCase().padStart(2, '0')}`}`;
}
const sendQuestion = (msgs) => { const w = writes(msgs); return w.size ? { title: 'Store', ok: 'Send', text: `This replaces ${count(w)} in the ${UNIT}.`, more: 'The editor reads what is replaced first and keeps it in the Branch Library.' } : null; };
/** Only whole objects go out: a place once, choices that the unit has. */
function tidySend(msgs) { const { objects, rest } = objectsIn(msgs), last = new Map(); for (const o of objects) last.set(o.type === STORED ? key(o.folder, o.scene) : `t${o.type}`, o); return [...rest.filter((m) => !refused(m) && parse(m)?.what !== 'answer'), ...[...last.values()].flatMap((o) => (o.type === SETUP ? setupMessages(o.data) : again(o)))]; }
const completeDump = (g) => startTransfer(g, {
  title: 'Complete dump', text: 'All 48 scenes in 4 folders, and the setup. It takes about a minute. The sound does not change.', direction: 'read', exclusive: false, hold: false,
  run: async (io) => {
    const api = { g, ctx: g.ctx }, total = FOLDERS * SCENES, stamp = new Date().toLocaleString(); await ready(api); let bytes = 0;
    for (const f of range(FOLDERS)) {
      const list = await readFolder(api, f, (i, d) => { g.setSlotName?.('scene', f, i, nameOf(d).trim()); io.progress(key(f, i) + 1, total, `Folder ${f + 1}`); }), out = list.flatMap((d, i) => storeMessages(f, i, d));
      await keep(g, `Folder ${f + 1} ${stamp}`, out, '12 scenes. Send it to put them back.'); bytes += flatBytes(out).length; io.tally(bytes);
    }
    const s = setupObject.toSyx(await readSetup(api)); await keep(g, `Setup ${stamp}`, s, 'the setup. The unit loads its scene again when you send it.'); io.progress(1, 1, 'Saved'); return bytes + flatBytes(s).length;
  },
  done: (t) => `${UNIT} read (${t}): the scenes and the setup are in the Branch Library.`,
});
/** Milliseconds of work after a message, besides the time on the cable. */
const gapAfter = (b) => { if ((b[0] & 0xf0) === 0xc0) return 400; const m = b[0] === 0xf0 ? parse(b) : null; return m?.what === 'data' ? (m.seq === 15 ? 150 : 5) : 0; };
const awaitOnSend = (raw) => { const m = parse(raw); return m?.what === 'data' ? { answer: (r) => { const a = parse(r); return a?.what === 'answer' && (a.seq === m.seq || a.status > 0); }, ok: (r) => parse(r)?.status === 0, timeout: 3000 } : null; };

export const def = {
  unitSetup: [
    { name: 'Connection', value: 'MIDI IN and OUT', where: 'On the back', need: 'reading.', required: true, more: 'The unit answers each part of a scene, so both cables are needed.' },
    { name: 'MIDI channel', value: 'Any', where: 'Setup, MIDI', need: 'loading a scene.', more: 'The editor reads the channel from the unit.' },
    { name: 'Saving', value: 'MNL SAVE', where: 'Setup, Scenes', need: 'trying sounds without storing them.', more: 'With AUTOSAVE the unit stores a changed scene when another one is chosen.' },
  ],
  coverage: 'Edits every setting of a scene: 4 FX units with 3 effects each, all 109 models, tempo, noise gate and FX loop. A change plays at once. Reads and stores the 48 scenes in 4 folders, and the setup with the looper levels.',
  sysex: { manufacturer: [0x00, 0x01, 0x0c], model: 0x0e }, deviceId: false, identity: false, keyboard: false, controllers: false, panic: false, minGap: 2, gapAfter, describe, recognise: isOurs, isOwn: isOurs, isRequest: (raw) => parse(raw)?.what === 'ask',
  completeDump, completeDumpTitle: 'Read all scenes and the setup and save them in the Branch Library', skipOnSend: refused, tidySend, awaitOnSend, simulate, libraryItems, sendQuestion, beforeWrite, afterSend, objects: [sceneObject, setupObject],
  midiNotes: [
    'SysEx F0 00 01 0C 0E <command> <data> F7. There is no channel in it.',
    'Command 00 asks: 05 the setup, 06 the current scene, 03, 07, 08 and 09 a folder, with a scene number 00-0B for one scene; 7F the current folder, 7E everything.',
    'Command 01 <part> <length - 1> <data, 7 bytes in 8> <check> carries 128 bytes. A scene is 16 parts (2048 bytes), the setup 4 parts (512 bytes). Bytes 0-3 are a sum of all words, byte 8 is the kind: 3 a stored scene, 5 the setup, 6 the current scene. Bytes 10 and 11 are folder and scene.',
    'Command 02 <part> <status> is the answer to a part, in both directions: 0 taken, 1 damaged, 2 not in order.',
    'Program changes 0-47 load a scene: 12 in each folder, 0 is scene 1C and 11 is scene 4A. Controllers 11-22 switch the effects 1A to 4C.',
    'The editor never sends the commands that write the flash memory for an update, and no test commands.',
  ],
};
export const M = { def, unit, PARAMS, SETUP_PARAMS, sceneObject, setupObject, objectsIn, objectMessages, editMessages, storeMessages, setupMessages, request, answer, checksum, refused, tidySend, ready, readFolder, readOne, readEdit, readSetup, write, writes, putBack, writeSetup, toCommon, fromCommon, whole, load, IDENTITY, clean, bare };
export default def;
