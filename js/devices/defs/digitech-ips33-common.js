// DigiTech IPS-33 SmartShift (OS 1.06): messages, the unit's memory as the editor knows it, simulator. The bytes come from the unit's own OS,
// run in an emulator (tools/digitech/vocalist); see docs/devices/digitech-ips33.md.
//
// The unit takes SysEx only while its display shows LoAd, and it stores only whole lists: all 99 presets or all 16 harmonies.
import { scaleOf } from './digitech-dhp33-program.js';

export const UNIT = 'IPS-33', PRODUCT = 0x02;
/** What the unit stores: how many, bytes of one, the commands. "one" is the unit's answer for a single one, without its number. */
export const STORE = { preset: { n: 99, size: 4, one: 0x42, all: 0x41, ask: 0x01, askAll: 0x00, list: 'presets' }, harmony: { n: 16, size: 24, one: 0x44, all: 0x43, ask: 0x03, askAll: 0x02, list: 'harmonies' } };
export const KINDS = Object.keys(STORE), N = STORE.preset.n;
const HEAD = [0xf0, 0x00, 0x00, 0x10], range = (n) => Array.from({ length: n }, (_, i) => i);
export const chOf = (ctx) => (ctx?.channel ?? 0) & 15;

// ------------------------------------------------------------------ a preset: type, two transpositions + 64, key
export const F = { type: 0, shift: 1, key: 3 }, SIZE = 4, ZERO = 64, KEY_C = 7;
/** Numbers of the type: 0 chromatic, 1-58 scales, 59-62 detune, 63 bypass, 64-79 user harmonies. The display shows them from 1. */
export const T = { detune: 59, bypass: 63, user: 64, last: 79 };
export const KIND = { chromatic: 0, scale: 1, detune: 2, user: 3, bypass: 4 };
export const kindOf = (t) => (t >= T.user ? KIND.user : t === T.bypass ? KIND.bypass : t >= T.detune ? KIND.detune : t ? KIND.scale : KIND.chromatic), kind = (d) => kindOf(d[F.type]);
const COUNT = [7, 7, 7, 7, 7, 7, 7, 7, 6, 8, 8, 5, 5, 6];
/** The highest transposition: an octave in semitones or in steps of the scale; 15 steps of detune. */
export const reach = (t) => { const k = kindOf(t); return k === KIND.scale ? COUNT[scaleOf(t)[0]] : k === KIND.detune ? 15 : 12; };
/** User harmonies and Bypass have no transpositions of their own; the unit sends these bytes for them. */
export function clean(d0) { const d = Uint8Array.from(d0), t = d[F.type]; if (t >= T.user) d.set([t, ZERO + 1], F.shift); else if (t === T.bypass) d.fill(ZERO, F.shift, F.shift + 2); return d; }
const moves = (t) => t < T.bypass;
export const wellFormed = (d) => d?.length === SIZE && Array.prototype.every.call(d, (v) => v < 128) && d[F.type] <= T.last && d[F.key] < 15 && (!moves(d[F.type]) || range(2).every((q) => { const v = d[F.shift + q] - ZERO; return v !== 0 && Math.abs(v) <= reach(d[F.type]); }));
/** A user harmony: for each of the 12 notes from the key the transposition of voice 1 and of voice 2, in semitones + 64. */
export const goodHarmony = (d) => d?.length === 24 && Array.prototype.every.call(d, (v) => Math.abs(v - ZERO) <= 12);
export const GOOD = { preset: wellFormed, harmony: goodHarmony }, tidyOf = (k, d) => (k === 'preset' ? clean(d) : Uint8Array.from(d));

// ------------------------------------------------------------------ the frame
export const msg = (ch, op, data = []) => Uint8Array.from([...HEAD, ch & 15, PRODUCT, op, ...data, 0xf7]);
export const isOurs = (b) => b?.length > 7 && HEAD.every((v, i) => b[i] === v) && b[5] === PRODUCT && b[b.length - 1] === 0xf7 && Array.prototype.every.call(b.slice(4, -1), (v) => v < 128);
export const askAll = (ch, k) => msg(ch, STORE[k].askAll), allMessage = (ch, k, list) => msg(ch, STORE[k].all, list.flatMap((d) => Array.from(d)));
/** One preset or harmony with its number: the form for files. The unit ignores it, so it goes out as part of a whole list (merge). */
export const oneMessage = (ch, k, n, d) => msg(ch, STORE[k].one, [n, ...d]);
export const memoryMessages = (ch, u) => KINDS.map((k) => allMessage(ch, k, u[k]));
const BY_OP = new Map(KINDS.flatMap((k) => ['one', 'all', 'ask', 'askAll'].map((w) => [STORE[k][w], [k, w]])));
/** {ch, what: one, all, ask, askAll, broken, other; kind; n (null: the message has no number); data or list} */
export function parse(raw) {
  if (!isOurs(raw)) return null; const ch = raw[4], op = raw[6], data = Uint8Array.from(raw.slice(7, -1)), [k, what] = BY_OP.get(op) || []; if (!k) return { ch, what: 'other', op };
  const s = STORE[k], broken = { ch, what: 'broken', kind: k, op };
  if (what === 'askAll') return data.length ? { ch, what: 'other', op } : { ch, what, kind: k }; if (what === 'ask') return data.length === 1 && data[0] < s.n ? { ch, what, kind: k, n: data[0] } : { ch, what: 'other', op };
  if (what === 'one') return data.length === s.size ? { ch, what, kind: k, n: null, data: tidyOf(k, data) } : data.length === s.size + 1 && data[0] < s.n ? { ch, what, kind: k, n: data[0], data: tidyOf(k, data.slice(1)) } : broken;
  return data.length === s.size * s.n ? { ch, what, kind: k, list: range(s.n).map((i) => tidyOf(k, data.slice(i * s.size, (i + 1) * s.size))) } : broken;
}
/** Why a message from a file stays out, or null. The unit writes a broken 42h or 44h over other places of its memory. */
export function refused(raw) {
  const m = parse(raw); if (!m || m.what === 'ask' || m.what === 'askAll') return null; if (m.what === 'broken') return 'message(s) that are not complete'; if (m.what === 'other') return `message(s) the ${UNIT} does not have`;
  if (m.n === null) return `${m.kind}(s) without a number (open them on the ${m.kind === 'preset' ? 'Presets' : 'Harmonies'} page and store them there)`;
  return (m.list || [m.data]).every(GOOD[m.kind]) ? null : `${STORE[m.kind].list} with values the ${UNIT} does not have`;
}
/** The unit writes 5 to 10 ms for each word of its memory and answers nothing until it is done. */
export function gapAfter(b) { const m = parse(b); return m?.what === 'all' ? (m.kind === 'preset' ? 2000 : 4000) : 0; }

// ------------------------------------------------------------------ what the editor knows of the unit, for one connection
export const unit = { target: { preset: 0, harmony: 0 }, preset: null, harmony: null, saved: false, undo: [] };
let session; const watched = new WeakSet();
const forget = () => { unit.preset = unit.harmony = null; unit.saved = false; unit.undo = []; };
export const same = (ctx) => { if (ctx && ctx.loaded !== session) { session = ctx.loaded; forget(); } return unit; };
export const known = () => KINDS.every((k) => unit[k]);
export const loadMessages = (ch, n) => [Uint8Array.from([0xc0 | ch, n])];
/** Take in what the unit sends (also a dump from its panel), or what went out to it. */
export function seen(_dir, raw) { const m = parse(raw); if (m?.what === 'all') unit[m.kind] = m.list; return m; }
export function watch(g) {
  if (!g?.transport?.on || watched.has(g)) return; watched.add(g);
  const off = g.transport.on('connection', () => { const was = known(); forget(); if (was) g.emit?.('refresh'); }), lost = g.transport.on('traffic', (e) => { if (e?.data?.[0] === 0xf0) seen(e.dir, e.data); });
  g.on?.('destroyed', () => { forget(); off?.(); lost?.(); });
}
export const LOAD_PAGE = `No answer. The display of the ${UNIT} must show LoAd: hold the function select button that goes from Preset Select to Scale Number until it shows CH, then press the other one four times.`;
/** All presets or all harmonies: under a second. */
export async function readList(api, k) {
  same(api.ctx); watch(api.g); let r;
  try { r = await api.g.client.request(askAll(chOf(api.ctx), k), { match: (_m, raw) => { const m = parse(raw); return m?.what === 'all' && m.kind === k; }, timeout: 6000 }); } catch { throw new Error(LOAD_PAGE); }
  seen('in', r.raw ?? r); return unit[k];
}
export async function read(api, k, n) { const d = (await readList(api, k))[n]; unit.target[k] = n; return Uint8Array.from(d); }
export async function readAll(api, progress) { for (const [i, k] of KINDS.entries()) { progress?.(i, `Reading the ${STORE[k].list}`); await readList(api, k); } return unit; }
export const needAll = async (api) => { same(api.ctx); if (!known()) await readAll(api); return unit; };

// ------------------------------------------------------------------ storing: whole lists only
const made = new WeakMap(); // whole lists that this editor made for some changes: those changes, so that merge can put them into a list read later
/** The messages that store one preset or harmony: the whole list when it is known, else the single form, which merge completes. */
export const storeOne = (ch, k, n, d) => merge(ch, [oneMessage(ch, k, n, d)])[0];
/** One whole list for each kind out of all that is to be stored. Singles stay as they are while the list of the unit is not known. */
export function merge(ch, msgs) {
  const lists = {}, changes = {}, single = [], rest = [];
  for (const raw of msgs) {
    const m = parse(raw), some = made.get(raw) || (m?.what === 'one' && m.n !== null ? [[m.kind, m.n, m.data]] : null);
    if (!some && m?.what === 'all') { lists[m.kind] = m.list.slice(); changes[m.kind] = null; } else if (!some) rest.push(raw);
    else if (!lists[some[0][0]] && !unit[some[0][0]]) single.push(raw); else for (const [k, n, d] of some) { if (!lists[k]) { lists[k] = unit[k].slice(); changes[k] = []; } lists[k][n] = d; changes[k]?.push([k, n, d]); }
  }
  const whole = KINDS.filter((k) => lists[k]).map((k) => { const m = allMessage(ch, k, lists[k]); if (changes[k]) made.set(m, changes[k]); return m; });
  return [...whole, ...single, ...rest.filter((m, i) => m[0] >> 4 !== 0xc || !rest.slice(i + 1).some((x) => x[0] === m[0]))]; // of the program changes the last one is enough
}
const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
/** Read back what msgs stored and store again what is different: {lost, unread} as def.afterSend gives it. */
export async function verify(api, msgs, label) {
  same(api.ctx); const want = new Map(), lost = [], unread = []; for (const m of msgs.map(parse)) { if (m?.what === 'one' && m.n !== null) want.set(`${m.kind} ${m.n}`, [m.kind, m.n, m.data]); if (m?.what === 'all') m.list.forEach((d, n) => want.set(`${m.kind} ${n}`, [m.kind, n, d])); }
  for (const k of KINDS) {
    const all = [...want.values()].filter((q) => q[0] === k), wrong = () => all.filter(([, n, d]) => !equal(unit[k][n], d)); if (!all.length) continue;
    try { await readList(api, k); if (wrong().length) { const list = unit[k].slice(); all.forEach(([, n, d]) => { list[n] = d; }); await api.g.client.send(allMessage(chOf(api.ctx), k, list)); await readList(api, k); } lost.push(...wrong().map(([, n]) => label(k, n))); } catch { unread.push(all.length === STORE[k].n ? `the ${STORE[k].list}` : all.map(([, n]) => label(k, n)).join(', ')); }
  }
  return { lost, unread };
}
/** Messages that write back the lists that msgs replace. */
export const undoMessages = (ch, msgs) => KINDS.filter((k) => unit[k] && msgs.some((m) => { const q = parse(m); return q?.kind === k && ['one', 'all'].includes(q.what); })).map((k) => allMessage(ch, k, unit[k]));

// ------------------------------------------------------------------ a unit for demo mode and the tests, by the rules the OS follows
export function simulate(make) {
  const st = { channel: 0, page: 'LoAd', now: 0, ...Object.fromEntries(KINDS.map((k) => [k, range(STORE[k].n).map((i) => tidyOf(k, make[k](i)))])) };
  return {
    state: st,
    handle(b) {
      if (b[0] >> 4 === 0xc) { if ((b[0] & 15) === st.channel && b[1] < N) st.now = b[1]; return []; }
      const m = b[0] === 0xf0 && st.page === 'LoAd' ? parse(b) : null; if (!m || m.ch !== st.channel) return [];
      if (m.what === 'askAll') return [allMessage(st.channel, m.kind, st[m.kind])]; if (m.what === 'ask') return [msg(st.channel, STORE[m.kind].one, st[m.kind][m.n])]; if (m.what === 'all') st[m.kind] = m.list; return [];
    },
  };
}
