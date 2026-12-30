// Line 6 POD xt: the editor. Messages, memory and texts are from the unit's own program (flash memory 3.01); see docs/devices/line6-podxt.md.
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { startTransfer } from '../generic/dumpjob.js';
import { programChoices } from '../generic/program-list.js';
import { AMPS, CABS, STOMPS, MODS, DELAYS, WAHS, REVERBS, FOCUS } from './line6-podxt-data.js';
import { SIZE, SET, NAME, S, PARAMS, GROUPS as G, clean, initProgram, nameOf, setName, range, num, clampTo, hzText, parseHz, percent, tweaks, LIMITS } from './line6-podxt-params.js';
import { toCommon as effectsOf, fromCommon as effectsFrom } from './line6-podxt-translate.js';

const UNIT = 'POD xt', H = [0xf0, 0x00, 0x01, 0x0c, 0x03], END = 0xf7, MEMBERS = [0x02, 0x05, 0x0a], FAMILY = 'line6-podxt';
const equal = (a, b) => a?.length === b?.length && a.every((v, i) => v === b[i]), msg = (...b) => Uint8Array.from([...H, ...b, END]), flatBytes = (msgs) => Uint8Array.from(msgs.flatMap((m) => Array.from(m)));

// ------------------------------------------------------------------ memory: 384 places of one kind
// Programs 1A-16D are places 0-63 and 17A-32D 192-255; amp setups 64-127 and 256 on; effect setups 128-191.
export const BANKS = [
  { label: 'Programs', count: 128, place: (i) => (i < 64 ? i : i + 128), name: (i) => `${1 + (i >> 2)}${'ABCD'[i & 3]}`, what: 'program' },
  { label: 'Effect setups', count: 64, place: (i) => 128 + i, name: (i) => `FX${i + 1}`, what: 'effect setup' },
  { label: 'Amp setups', count: AMPS.length, place: (i) => (i < 64 ? 64 + i : 192 + i), name: (i) => `AMP${i}`, what: 'amp setup' },
];
const WHERE = new Map(BANKS.flatMap((b, k) => range(b.count).map((i) => [b.place(i), [k, i]])));
const placeName = (n) => { const w = WHERE.get(n); return w ? `${BANKS[w[0]].what} ${BANKS[w[0]].name(w[1])}` : `place ${n}`; };
/** An amp setup is the setup of one amp: its place says which. */
const fitted = (n, d0) => { const d = clean(d0), w = WHERE.get(n); if (w?.[0] === 2) d[SET + S.amp] = w[1]; return d; };

// ------------------------------------------------------------------ messages
const split = (n) => [n >> 7, n & 127];
export const editMessage = (d) => msg(0x74, 0x02, ...d), storeMessage = (n, d) => msg(0x71, 0x02, ...split(n), ...d), FINISH = msg(0x72), askEdit = msg(0x75), askPlaces = (n, count) => msg(0x73, ...split(n), ...split(count));
const askSystem = (n) => msg(0x57, n), systemMessage = (n, v) => msg(0x56, n, (v >> 12) & 15, (v >> 8) & 15, (v >> 4) & 15, v & 15);
const IDENTITY = Uint8Array.from([0xf0, 0x7e, 0x7f, 0x06, 0x01, END]);
export const parseIdentity = (b) => (b?.length === 17 && b[1] === 0x7e && b[3] === 6 && b[4] === 2 && b[5] === 0 && b[6] === 1 && b[7] === 0x0c && b[8] === 3 && MEMBERS.includes(b[10]) ? { member: b[10], version: Array.from(b.slice(12, 16), (v) => v.toString(16)).join('') } : null);
const isOurs = (b) => b?.length > 6 && H.every((v, i) => b[i] === v) && b[b.length - 1] === END && Array.prototype.every.call(b.slice(1, -1), (v) => v < 128);
/** {what: edit, store, finish, ask, system, done, no, other, broken}. "other" is everything that the editor neither uses nor sends. */
export function parse(raw) {
  if (!isOurs(raw)) return null; const op = raw[5], a = raw.slice(6, -1), broken = { what: 'broken' };
  if (op === 0x74) return a.length === 1 + SIZE && MEMBERS.includes(a[0]) ? { what: 'edit', data: a.slice(1) } : broken;
  if (op === 0x71) { const n = a[1] << 7 | a[2]; return a.length === 3 + SIZE && MEMBERS.includes(a[0]) && n < 384 ? { what: 'store', n, data: a.slice(3) } : broken; }
  if (op === 0x72) return a.length ? broken : { what: 'finish' }; if (op === 0x75) return a.length ? broken : { what: 'ask', edit: true };
  if (op === 0x73) return a.length === 4 ? { what: 'ask', n: a[0] << 7 | a[1], count: a[2] << 7 | a[3] } : broken; if (op === 0x57) return a.length === 1 ? { what: 'ask', system: a[0] } : broken;
  if (op === 0x56) return a.length === 5 && a.slice(1).every((v) => v < 16) ? { what: 'system', id: a[0], value: a[1] << 12 | a[2] << 8 | a[3] << 4 | a[4] } : broken;
  if (op === 0x61 || op === 0x65 || op === 0x66) return a.length === 2 ? { what: 'load', op, n: a[0] << 7 | a[1] } : broken;
  if (op === 0x50) return { what: 'done' }; if (op === 0x51) return { what: 'no' }; return { what: 'other', op };
}
/** Global settings: their numbers in the unit. Not here: 10 MIDI channel (used only after the next start) and 1B MIDI OUT / THRU (on Thru, the unit does not answer). */
const SYSTEM = [0x1f, 0x2d, 0x2e, 0x2f, 0x1a, 0x1e], CHANNEL = 0x10;
const refused = (raw) => { const m = parse(raw); return m?.what === 'broken' ? 'message(s) that are damaged' : m?.what === 'other' || (m?.what === 'system' && !SYSTEM.includes(m.id)) ? 'message(s) that the editor never sends' : null; };

// ------------------------------------------------------------------ what the editor knows of the unit, for one connection
const unit = { target: [0, 0], who: null, channel: null, pc: null, undo: [], dumpAt: -1e9, sentAt: 0, loadAt: 0, follow: null, want: null, last: null, toast: null };
let session; const watched = new WeakSet(), forget = () => { Object.assign(unit, { who: null, channel: null, pc: null, undo: [], want: null, last: null }); };
const same = (ctx) => { if (ctx && ctx.loaded !== session) { session = ctx.loaded; forget(); } return unit; };
const NO_ANSWER = `No answer. Connect both MIDI cables, or USB with the Line 6 driver, and leave the tuner of the ${UNIT}.`;
async function ask(api, bytes, ok, more = {}) {
  same(api.ctx); watch(api.g); for (let k = 0; k < 2; k++) { try { const r = await api.g.client.request(bytes, { match: (_m, raw) => !!ok(raw), timeout: 1500, ...more }); return more.collect ? r : ok(r.raw ?? r); } catch (err) { if (err?.cancelled) throw err; } } throw new Error(NO_ANSWER);
}
const readSystem = async (api, id) => (await ask(api, askSystem(id), (raw) => { const m = parse(raw); return m?.what === 'system' && m.id === id ? m : null; })).value;
/** Which unit it is, the channel it hears, and whether it takes program changes. */
async function ready(api) {
  same(api.ctx); if (api.toast) unit.toast = (...a) => api.toast(...a); if (unit.who) return unit.who; const who = await ask(api, IDENTITY, parseIdentity);
  unit.channel = await readSystem(api, CHANNEL); unit.pc = await readSystem(api, 0x1a); unit.who = who; return who;
}
const readEdit = async (api) => { const d = clean((await ask(api, askEdit, (raw) => { const m = parse(raw); return m?.what === 'edit' ? m : null; })).data); unit.last = d.slice(); return d; };
/** Places from `n` on, as the unit sends them: one message each, then the end message. */
async function readPlaces(api, n, count, onOne) {
  const want = (m) => m?.what === 'store' && m.n >= n && m.n < n + count, r = await ask(api, askPlaces(n, count), (raw) => parse(raw)?.what === 'finish', { timeout: 4000, collect: (_m, raw) => want(parse(raw)) });
  const got = new Map(); for (const x of r.messages || []) { const m = parse(x.raw ?? x); if (want(m)) { got.set(m.n, clean(m.data)); onOne?.(m.n); } }
  if (got.size !== count) throw new Error(`Only ${got.size} of ${count} sounds came. Read again.`); return range(count).map((i) => got.get(n + i));
}
const readOne = async (api, n) => (await readPlaces(api, n, 1))[0];
/** The parts of a bank that lie together in the memory: [first index, count]. */
const runsOf = (b) => { const out = []; for (let i = 0; i < BANKS[b].count; i += 32) out.push([i, Math.min(32, BANKS[b].count - i)]); return out; };
async function readBank(api, b, onOne) { const out = []; for (const [i, n] of runsOf(b)) { (await readPlaces(api, BANKS[b].place(i), n)).forEach((d) => { onOne?.(out.length, d); out.push(d); }); } return out; }
const chOf = (ctx) => { const c = same(ctx).channel; return c >= 0 && c < 16 ? c : (ctx?.channel ?? 0) & 15; };
const load = (ctx, b, i) => { unit.loadAt = Date.now(); const n = BANKS[b].place(i); return b ? msg(b === 1 ? 0x66 : 0x65, ...split(n)) : same(ctx).pc === 0 ? msg(0x61, ...split(n)) : Uint8Array.from([0xc0 | chOf(ctx), i]); };
/** The unit tells of a change on its panel: controllers for a knob or a button. The editor then reads the edit buffer again. */
function watch(g) {
  if (!g?.transport?.on || watched.has(g)) return; watched.add(g); let timer = null;
  const follow = () => {
    clearTimeout(timer); timer = setTimeout(async () => {
      if (g.destroyed || !g.connected || g.job || !g.unitHolds?.has('program')) return; if (Date.now() - unit.sentAt < 400) { follow(); return; }
      try { const d = await readEdit({ g, ctx: g.ctx }), w = unit.want; unit.want = null; g.setObjectData('program', d, { fromUnit: true }); if (w && d[SET + w[0]] !== w[1]) unit.toast?.(`The ${UNIT} did not take this model. It needs a model pack of the maker.`, 'warn', 8000); } catch { /* the next change */ }
    }, 450); timer?.unref?.();
  };
  unit.follow = follow;
  const off = g.transport.on('connection', forget), lost = g.transport.on('traffic', (e) => { const s = e?.data?.[0] & 0xf0; if (s === 0xc0 && e.dir !== 'in') unit.loadAt = Date.now(); else if (e?.dir === 'in' && (s === 0xb0 || (s === 0xc0 && Date.now() - unit.loadAt > 2000))) follow(); });
  g.on?.('destroyed', () => { clearTimeout(timer); if (unit.follow === follow) unit.follow = null; forget(); off?.(); lost?.(); });
}

// ------------------------------------------------------------------ live changes
const now = () => globalThis.performance?.now?.() ?? Date.now();
/** The whole program. A model that the unit has not confirmed yet stays out of it. */
const whole = (d0) => { const d = clean(d0), w = unit.want; if (w && unit.last) d[SET + w[0]] = unit.last[SET + w[0]]; unit.last = d.slice(); unit.dumpAt = now(); unit.sentAt = Date.now(); return Object.assign([editMessage(d)], { sendKey: 'program:edit' }); };
/** A setting goes by its controller. A model too, and the editor then reads the program: the unit may change other settings with it, or not take the model. The unit also works out speed and time from a tempo note. For a moment after a whole send, the rest goes whole. */
function live(p, d, ctx) {
  if (!p.model && !unit.want && now() - unit.dumpAt < 1000) return whole(d); unit.sentAt = Date.now(); const v = p.get ? p.get(d) : d[p.offset];
  if (p.model) { unit.want = p.cc(v)[0]; unit.follow?.(); } else if (p.reads) unit.follow?.(); return p.cc(v).map(([c, x]) => Uint8Array.from([0xb0 | chOf(ctx), c, x]));
}

// ------------------------------------------------------------------ translator
function toCommon(d0) { const d = clean(d0); return { model: 1, kind: 'effect', name: nameOf(d).trim(), effects: effectsOf(d), extra: { family: FAMILY, model: FAMILY, data: Array.from(d), match: hashBytes(d) } }; }
function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra; if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === SIZE) { r.mapped.push('Program (exact)'); return { data: clean(x.data), report: tidy(r) }; }
  const d = clean(base || initProgram()), used = new Set(), fx = c?.effects || {}; effectsFrom(fx, d, r, (...k) => k.forEach((q) => used.add(q)));
  for (const k of Object.keys(fx)) if (!used.has(k)) r.dropped.push(`Effect ${k}`); if (used.size) { if (c.name) setName(d, c.name); } else r.dropped.push('Nothing in the source sound that an amp modeller has: the program keeps its values');
  return { data: clean(d), report: tidy(r) };
}

// ------------------------------------------------------------------ storing, the backup, Put back
function writes(msgs) { const w = new Map(); for (const m of msgs.map(parse)) if (m?.what === 'store') w.set(m.n, fitted(m.n, m.data)); return w; }
/** Each place once (the memory cannot take the same place twice in one write), then the end message once: the unit then moves its whole memory. */
function tidySend(msgs) { const w = writes(msgs); if (!w.size) return msgs.filter((m) => parse(m)?.what !== 'finish'); const rest = msgs.filter((m) => !['store', 'finish'].includes(parse(m)?.what)); return [...rest, ...[...w].map(([n, d]) => storeMessage(n, d)), FINISH]; }
const stores = (w) => [...[...w].map(([n, d]) => storeMessage(n, d)), FINISH];
async function keep(g, name, msgs, notes) { if (!g.host?.library?.put) return; await g.host.library.put({ device: g.entry.id, name, bytes: flatBytes(msgs), kind: 'sysex', notes: `${UNIT}, ${new Date().toLocaleString()}: ${notes}` }); g.emit?.('library'); }
/** These places, read in as few pieces as possible. */
async function readSome(api, list) { const out = new Map(), s = [...list].sort((a, b) => a - b); for (let i = 0; i < s.length;) { let j = i + 1; while (j < s.length && s[j] === s[j - 1] + 1 && j - i < 32) j++; (await readPlaces(api, s[i], j - i)).forEach((d, k) => out.set(s[i] + k, d)); i = j; } return out; }
const count = (w) => (w.size === 1 ? placeName([...w.keys()][0]) : `${w.size} sounds`);
/** Before a write: read what it replaces, into the Branch Library and for "Put back". */
async function beforeWrite(api, msgs) {
  const w = writes(msgs); if (!w.size) return true; await ready(api); const undo = stores(await readSome(api, [...w.keys()]));
  await keep(api.g, `Before a store: ${count(w)}`, undo, 'what a store replaced. Send it to put it back.'); unit.undo.push(undo); if (unit.undo.length > 10) unit.undo.shift(); return true;
}
/** Send, and wait for the unit's word: it says so when the memory is written. */
const isWord = (raw) => ['done', 'no'].includes(parse(raw)?.what);
async function write(api, w) {
  for (const m of stores(w).slice(0, -1)) await api.g.client.send(m); const r = await api.g.client.request(FINISH, { match: (_m, raw) => isWord(raw), timeout: 10000 }); if (parse(r.raw ?? r)?.what !== 'done') throw new Error(`The ${UNIT} did not store.`);
}
/** Read back what was stored; what is different is stored once more. */
async function afterSend(api, msgs) {
  same(api.ctx); const w = writes(msgs), lost = [], unread = []; if (!w.size) return { lost, unread };
  try {
    const bad = new Map(); for (const [n, d] of await readSome(api, [...w.keys()])) if (!equal(d, w.get(n))) bad.set(n, w.get(n));
    if (bad.size) { await write(api, bad); for (const [n, d] of await readSome(api, [...bad.keys()])) if (!equal(d, w.get(n))) lost.push(placeName(n)); }
  } catch { unread.push(w.size === 1 ? count(w) : 'the sounds'); }
  return { lost, unread };
}
const putBack = {
  label: 'Put back', title: 'Undo the last store: write what it replaced', available: () => unit.undo.length > 0,
  run: async (api) => {
    const last = unit.undo.at(-1); if (!last || !(await api.confirm('Put back', 'Write what the last store replaced back into the unit?', 'Put back'))) return false;
    await write(api, writes(last)); unit.undo.splice(unit.undo.indexOf(last), 1); const back = await afterSend(api, last), bad = [...back.lost, ...back.unread];
    api.toast(bad.length ? `Not put back: ${bad.join(', ')}.` : 'The last store is undone.', bad.length ? 'warn' : 'good', bad.length ? 10000 : 4000); api.g.emit?.('refresh'); return true;
  },
};

// ------------------------------------------------------------------ the pages
const params = PARAMS.map(({ model: _m, reads: _r, ...p }) => p), byKey = new Map(PARAMS.map((p) => [p.key, p]));
const nameIn = (ctx, b, i) => String(ctx?.names?.program?.get?.(`${b}:${i}`) || '').trim();
const programObject = {
  key: 'program', page: 'Program', icon: '♫', label: 'Program', size: SIZE, init: () => initProgram(), params, cols: 4, namesFrom: ['program'], category: () => 'none', patchKinds: ['effect'], toCommon, fromCommon,
  sendParam: (p, _v, d, ctx) => live(byKey.get(p.key) || p, d, ctx),
  sections: [{ key: 'amp', label: 'Amp' }, { key: 'eq', label: 'Equalizer' }, { key: 'effects', label: 'Effects' }, { key: 'pedals', label: 'Pedals' }],
  layout: [{ group: G.amp, wide: true }, { group: G.cab }, { group: G.comp }, { group: G.gate }, { group: G.eq, wide: true }, { group: G.stomp }, { group: G.mod }, { group: G.delay }, { group: G.reverb }, { group: G.wah }, { group: G.vol }, { group: G.assign }], groupInfo: {},
  name: (d) => nameOf(d).trim(), setName, nameField: { length: NAME, get: nameOf, set: setName, help: 'Up to 16 letters, digits and signs', send: (d) => whole(d) },
  note: 'Changes play at once and are not stored. Store keeps them. Models marked "pack" need a model pack of the maker.',
  target: { label: 'Program', title: 'The program for Send as a file', options: (ctx) => programChoices(ctx, { object: 'program', count: BANKS[0].count, label: BANKS[0].name }), value: () => unit.target[1], set: (v) => { unit.target = [0, Number(v)]; } },
  fetch: async (api) => { await ready(api); return readEdit(api); }, receive: (raw) => { const m = parse(raw); return m?.what === 'edit' ? clean(m.data) : null; },
  toSyx: (d) => [storeMessage(BANKS[0].place(unit.target[1]), clean(d)), FINISH], fromSyx: (msgs) => { const m = msgs.map(parse).find((q) => q?.what === 'store' || q?.what === 'edit'); return m ? clean(m.data) : null; },
  sendAll: { label: 'Send', title: 'Send the whole program: heard, not stored', memory: false, build: (d) => [editMessage(clean(d))] },
  actions: [putBack],
  slots: {
    label: 'Programs', banks: BANKS.map((b, k) => [k, b.label]), count: (b) => BANKS[b]?.count ?? 0, slotLabel: (b, i) => BANKS[b].name(i), name: (d) => nameOf(d).trim(), scanNote: () => 'The sound does not change.',
    fetch: async (api, b, i) => { await ready(api); if (!Number(b)) unit.target = [0, i]; return readOne(api, BANKS[b].place(i)); }, scanBank: async (api, b, onName) => { await ready(api); await readBank(api, b, (i, d) => onName(i, nameOf(d).trim())); },
    recall: (b, i, ctx) => { const m = load(ctx, b, i); unit.follow?.(); return [m]; },
    play: async (api, b, i) => { await ready(api); await api.g.client.send(load(api.ctx, b, i)); if (!Number(b)) unit.target = [0, i]; return readEdit(api); },
    store: (b, i, _ctx, d) => { if (!Number(b)) unit.target = [0, i]; const n = BANKS[b].place(i); return [storeMessage(n, fitted(n, d)), FINISH]; },
    storeQuestion: (b, i, ctx, d) => { const was = nameIn(ctx, b, i), x = BANKS[b]; return `Store "${nameOf(d).trim()}" as ${x.what} ${x.name(i)}? It replaces ${was ? `"${was}"` : `that ${x.what}`}.${Number(b) === 2 ? ` It becomes the setup of the amp ${AMPS[i]}.` : ''}`; },
    stored: async (api, b, i, d) => { const n = BANKS[b].place(i), r = await afterSend(api, [storeMessage(n, fitted(n, d))]); if (r.unread.length) throw new Error('No answer.'); return !r.lost.length; },
  },
};
const OUTS = ['Studio direct', 'Combo, front input', 'Combo, power amp input', 'Stack, front input', 'Stack, power amp input', 'Bose PS-1'], front = (d) => d[0] === 1 || d[0] === 3;
const level = (key, label, offset, help) => ({ key, label, group: 'Output', section: 'g', offset, min: 0, max: 127, format: percent, parse: (t) => { const v = num(t); return v === null ? null : clampTo(v * 1.27, 0, 127); }, help, dynamic: (d) => ({ hidden: !front(d) }) });
const LATER = 'The unit uses it when you switch it on the next time';
const GLOBAL_PARAMS = [
  { key: 'out', label: 'Connected to', group: 'Output', section: 'g', offset: 0, options: OUTS.map((t, i) => [i, t]), control: 'list', relayout: true, help: 'The unit fits its sound to this' },
  level('lows', 'Lows', 1, 'Low tones for the front input of an amp'), { ...level('focus', 'Focus', 2, 'The middle tones that are lifted'), format: (v) => hzText(FOCUS[v]), parse: parseHz(FOCUS) }, level('highs', 'Highs', 3, 'High tones for the front input of an amp'),
  { key: 'pc', label: 'Program change', group: 'MIDI', section: 'g', offset: 4, options: [[0, 'Off'], [1, 'On'], [2, 'On, and sent on']], help: LATER },
  { key: 'contrast', label: 'Display contrast', group: 'Display', section: 'g', offset: 5, min: 0, max: 15, help: LATER },
];
const cleanGlobal = (d) => Uint8Array.from([5, 127, 127, 127, 2, 15], (top, i) => Math.min(top, d?.[i] ?? 0));
const globalObject = {
  key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: SYSTEM.length, init: () => Uint8Array.from([0, 64, 64, 64, 1, 8]), params: GLOBAL_PARAMS, cols: 2, name: () => '', generator: false, mainlib: false,
  sections: [{ key: 'g', label: 'Global' }], layout: [{ group: 'Output' }, { group: 'MIDI' }, { group: 'Display' }], groupInfo: {}, note: 'The unit keeps these settings at once. Set the MIDI channel on the unit.',
  fetch: async (api) => { await ready(api); const out = []; for (const id of SYSTEM) out.push(await readSystem(api, id)); return cleanGlobal(out); },
  sendParam: (p, _v, d) => [systemMessage(SYSTEM[p.offset], cleanGlobal(d)[p.offset])], sendAll: { label: 'Send', title: 'Send all global settings', memory: false, build: (d) => Array.from(cleanGlobal(d), (v, i) => systemMessage(SYSTEM[i], v)) },
  toSyx: (d) => Array.from(cleanGlobal(d), (v, i) => systemMessage(SYSTEM[i], v)), fromSyx: (msgs) => { const got = msgs.map(parse).filter((m) => m?.what === 'system' && SYSTEM.includes(m.id)); if (!got.length) return null; const d = globalObject.init(); for (const m of got) d[SYSTEM.indexOf(m.id)] = Math.min(127, m.value); return cleanGlobal(d); },
};

// ------------------------------------------------------------------ simulator
const demo = (k, i) => {
  const d = initProgram(k === 0 ? `Demo ${BANKS[0].name(i)}` : k === 1 ? `Demo effect ${i + 1}` : AMPS[i]), set = (n, v) => { d[SET + n] = v; }, base = [1, 2, 14, 16, 18, 20, 22, 26];
  set(S.amp, k === 2 ? i : base[i % 8]); set(S.drive, 20 + (i * 11) % 90); set(S.cab, 1 + i % 24); set(S.stomp, i % 10); set(S.stompOn, i & 1 ? 127 : 0); set(S.mod, i % 11); set(S.modOn, i % 3 ? 0 : 127); set(S.delay, i % 9); set(S.delayOn, i & 2 ? 127 : 0); set(S.reverb, i % 15); return clean(d);
};
/** A unit for demo mode and the tests, by the rules of its program. It has no model packs. */
function simulate() {
  const st = { channel: 16, sys: new Map([[CHANNEL, 16], [0x1a, 1], [0x2d, 64], [0x2e, 64], [0x2f, 64], [0x1e, 8]]), places: Array.from({ length: 384 }, (_, n) => { const w = WHERE.get(n); return w ? demo(...w) : clean(initProgram('')); }), pending: new Map() }; st.edit = st.places[0].slice();
  const top = new Map(LIMITS.map(([n, t]) => [n, t])), KEYS = { [S.amp]: PACKED.AMPS, [S.cab]: PACKED.CABS, [S.stomp]: PACKED.STOMPS, [S.mod]: PACKED.MODS, [S.delay]: PACKED.DELAYS };
  const take = (n, from) => { const a = st.places[n]; if (from === 'all') st.edit = a.slice(); else for (const p of PARAMS) if ((p.section === 'effects') === (from === 'fx') && p.group !== G.wah && p.group !== G.vol && p.group !== G.assign) for (const [c] of p.cc(p.get ? p.get(a) : a[p.offset])) st.edit[SET + c] = a[SET + c]; };
  const ctl = new Set(PARAMS.flatMap((p) => p.cc(p.max ?? p.options.at(-1)[0]).map(([c]) => c)));
  return {
    state: st,
    handle(b) {
      if (equal(Array.from(b), Array.from(IDENTITY))) return [Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 2, 0, 1, 0x0c, 3, 0, 2, 0, 0, 3, 0, 1, END])];
      const s = b[0] & 0xf0; if (s < 0xf0 && st.channel < 16 && (b[0] & 15) !== st.channel) return [];
      if (s === 0xc0) { if (st.sys.get(0x1a)) take(BANKS[0].place(b[1]), 'all'); return []; }
      if (s === 0xb0) { const [, c, v] = b; if (!ctl.has(c) || v > (top.get(c) ?? 127) || KEYS[c]?.(v) || ([S.cab, S.mic, 76].includes(c) && st.edit[SET + S.ampBypass] > 63) || (c === 108 && !tweaks(st.edit).some(([n]) => n === v))) return []; st.edit[SET + c] = v; if (c === S.modSpeed || c === S.modSpeedL) st.edit[SET + S.modNote] = 0; if (c === S.time || c === S.timeL) st.edit[SET + S.timeNote] = 0; return []; }
      const m = b[0] === 0xf0 ? parse(b) : null; if (!m) return [];
      if (m.what === 'ask') {
        if (m.edit) return [editMessage(st.edit)]; if (m.system !== undefined) return [systemMessage(m.system, st.sys.get(m.system) || 0)];
        return [...(m.count ? range(m.count).map((i) => storeMessage(m.n + i, st.places[m.n + i])) : [editMessage(st.places[m.n])]), FINISH];
      }
      if (m.what === 'edit') st.edit = Uint8Array.from(m.data); if (m.what === 'system') st.sys.set(m.id, m.value); if (m.what === 'load') take(m.n, m.op === 0x61 ? 'all' : m.op === 0x66 ? 'fx' : 'amp');
      if (m.what === 'store') { const was = st.pending.get(m.n); st.pending.set(m.n, was ? m.data.map((v, i) => v & was[i]) : Uint8Array.from(m.data)); } if (m.what === 'finish') { for (const [n, d] of st.pending) st.places[n] = d; st.pending.clear(); return [msg(0x50)]; } return [];
    },
  };
}
const PACKED = { AMPS: (v) => v > 36 && v < 101, CABS: (v) => v > 24, STOMPS: (v) => v > 9 && v < 27, MODS: (v) => v > 10, DELAYS: (v) => v > 8 };

// ------------------------------------------------------------------ files, the definition
function libraryItems(msgs) {
  return msgs.flatMap((raw, i) => {
    const m = parse(raw); if (m?.what === 'finish') return [];
    if (m?.what === 'store') { const data = clean(m.data), w = WHERE.get(m.n); return { key: `p${m.n}-${i}`, label: w ? `${BANKS[w[0]].what[0].toUpperCase()}${BANKS[w[0]].what.slice(1)} ${BANKS[w[0]].name(w[1])}` : `Place ${m.n}`, name: nameOf(data).trim(), object: 'program', data, msgs: [storeMessage(m.n, data), FINISH] }; }
    if (m?.what === 'edit') { const data = clean(m.data); return { key: `e-${i}`, label: 'Edit buffer', name: nameOf(data).trim(), object: 'program', data, msgs: [editMessage(data)] }; } return { key: `x${i}`, label: describe(raw) || 'Other message', name: '', object: null, msgs: [Uint8Array.from(raw)] };
  });
}
function describe(raw) {
  const m = parse(raw); if (!m) return null; const name = m.data ? ` "${nameOf(m.data).trim()}"` : '';
  return `${UNIT} ${{ ask: m.edit ? 'request: edit buffer' : m.system !== undefined ? 'request: global setting' : `request: ${placeName(m.n)}${m.count > 1 ? ` and ${m.count - 1} more` : ''}`, edit: `edit buffer${name}`, store: `${placeName(m.n)}${name}`, finish: 'end of a transfer', load: `load ${placeName(m.n)}`, system: 'global setting', done: 'answer: stored', no: 'answer: not stored', broken: 'damaged message' }[m.what] || `message ${m.op.toString(16).toUpperCase()}`}`;
}
const sendQuestion = (msgs) => { const w = writes(msgs); return w.size ? { title: 'Store', ok: 'Send', text: `This replaces ${count(w)} in the ${UNIT}.`, more: 'The editor reads what is replaced first and keeps it in the Branch Library.' } : null; };
const completeDump = (g) => startTransfer(g, {
  title: 'Complete dump', text: 'All programs, effect setups and amp setups, and the global settings. It takes about 25 seconds over MIDI cables. The sound does not change.', direction: 'read', exclusive: false, hold: false,
  run: async (io) => {
    const api = { g, ctx: g.ctx }; await ready(api); const total = BANKS.reduce((s, b) => s + b.count, 0); let at = 0, bytes = 0; const stamp = new Date().toLocaleString();
    for (const [k, b] of BANKS.entries()) {
      const out = []; for (const [i, n] of runsOf(k)) { io.progress(at, total, b.label); (await readPlaces(api, b.place(i), n)).forEach((d, j) => { g.setSlotName?.('program', k, i + j, nameOf(d).trim()); out.push(storeMessage(b.place(i + j), d)); }); at += n; }
      out.push(FINISH); await keep(g, `${b.label} ${stamp}`, out, `${b.count} ${b.what}s. Send it to put them back.`); bytes += flatBytes(out).length; io.tally(bytes);
    }
    const sys = globalObject.toSyx(await globalObject.fetch(api)); await keep(g, `Global settings ${stamp}`, sys, 'the global settings.'); io.progress(1, 1, 'Saved'); return bytes + flatBytes(sys).length;
  },
  done: (t) => `${UNIT} read (${t}): the sounds and the global settings are in the Branch Library.`,
});
/** Choices the unit does not have become ones it has. */
function rewriteOnSend(raw) {
  const m = parse(raw); if (m?.what !== 'store' && m?.what !== 'edit') return null; const out = m.what === 'store' ? storeMessage(m.n, fitted(m.n, m.data)) : editMessage(clean(m.data)); return equal(out, Uint8Array.from(raw)) ? null : [out];
}
/** Milliseconds of work after a message: the end of a write moves the whole memory. */
const gapAfter = (b) => { const s = b[0] & 0xf0; if (s === 0xc0) return 300; if (s === 0xb0) return [S.amp, S.cab, S.stomp, S.mod, S.delay, S.reverb, S.wah].includes(b[1]) ? 60 : 3; const m = b[0] === 0xf0 ? parse(b) : null; return { edit: 300, load: 300, finish: 2500, store: 20, system: 10 }[m?.what] || 0; };
const awaitOnSend = (raw) => (parse(raw)?.what === 'finish' ? { answer: isWord, ok: (r) => parse(r)?.what === 'done', timeout: 10000 } : null);

export const def = {
  unitSetup: [
    { name: 'Connection', value: 'MIDI IN and OUT, or USB with Line 6\'s driver', where: 'On the back', need: 'reading.', required: true, more: 'The driver gives the MIDI ports to the computer. The unit takes the same messages on both connections.' },
    { name: 'MIDI output', value: 'OUT', where: 'The System pages, MIDI, OUTPUT', need: 'reading over MIDI cables.', required: true, more: 'On THRU the unit does not answer.' },
    { name: 'MIDI channel', value: 'Any', where: 'The System pages, MIDI, CHANL', need: 'live changes of single settings.', more: 'The unit tells the editor its channel. When it hears all channels, the editor uses the channel of this page.' },
  ],
  credits: { text: 'The numbers of many messages follow the Line 6 driver of Linux by Markus Grabner and others. We used it for reference only; no code was copied. Thanks to its authors.', link: 'Linux', href: 'https://github.com/torvalds/linux' },
  coverage: 'Edits every setting of a program that the unit shows, and the output settings. A change plays at once. Reads and stores the 128 programs, 64 effect setups and 107 amp setups.',
  sysex: { manufacturer: [0x00, 0x01, 0x0c], model: 0x03 }, deviceId: false, identity: false, keyboard: false, controllers: false, panic: false, minGap: 2, gapAfter, describe, recognise: isOurs, isOwn: isOurs, isRequest: (raw) => parse(raw)?.what === 'ask',
  completeDump, completeDumpTitle: 'Read all sounds and the global settings and save them in the Branch Library', skipOnSend: refused, rewriteOnSend, tidySend, awaitOnSend, simulate, libraryItems, sendQuestion, beforeWrite, afterSend, objects: [programObject, globalObject],
  midiNotes: [
    'SysEx F0 00 01 0C 03 <command> <data> F7. There is no channel and no checksum in it. A program is 160 bytes: a name of 32 characters and 128 settings. A setting has the number of its controller.',
    'Command 75 asks for the edit buffer, 74 02 <160 bytes> writes it. Command 73 <place, 2 bytes> <count, 2 bytes> asks for stored sounds: they come as 71 02 <place> <160 bytes>, then 72.',
    'The same messages store: 71 for each place, then 72 once. The unit answers 50 when its memory is written.',
    'Places: programs 1A-16D 0-63, amp setups 0-63 64-127, effect setups 128-191, programs 17A-32D 192-255, amp setups from 64 on 256-362.',
    'Command 57 <number> asks for a global setting, 56 <number> <4 nibbles> sets it.',
    'Controllers 11 and 19 load an amp setup and an effect setup: the editor does not send them. The unit sends a controller for each knob and button that you use.',
    'The editor never sends the commands that write the flash memory for an update.',
  ],
};
export const M = { def, unit, PARAMS, programObject, globalObject, storeMessage, editMessage, askEdit, askPlaces, FINISH, SYSTEM, systemMessage, askSystem, refused, tidySend, live, load, ready, readPlaces, readBank, writes, putBack, toCommon, fromCommon, watch, IDENTITY, PACKED, REVERBS, WAHS, CABS, MODS, DELAYS, STOMPS };
export default def;
