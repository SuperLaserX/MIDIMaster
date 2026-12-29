// TC Electronic M5000: a frame with up to four DSP cards; each card runs one effect. Built from TC's "M5000 System-Exclusive" document (2.00 of
// 1997) and the owner's manual; not checked on a unit. The document has no message that stores a program: the editor changes what plays, loads
// programs, and keeps sounds as files. Parameters: tcelectronic-m5000-data.js. See docs/devices/tcelectronic-m5000.md.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { partsDump } from '../generic/partsdump.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { ALGOS, KIND, LIMIT_TIMES, LISTS, RATIOS, SETTINGS, THIRDS, TIMES, WIDTHS, clampTo, dbOf, dbStep, eqHz, eqStep, nearest, range, speedOf, speedStep } from './tcelectronic-m5000-data.js';

const UNIT = 'M5000', FAMILY = 'm5000', MAKER = 0x33, CARDS = 4, ROM = 1, RAM = 2, FILE = 3, NO = -32768;
const num = (v) => typeof v === 'number' && Number.isFinite(v), opts = (l, from = 0) => l.map((t, i) => [from + i, t]), equal = (a, b) => a?.length === b?.length && Array.prototype.every.call(a, (v, i) => v === b[i]), flat = (msgs) => Uint8Array.from(msgs.flatMap((m) => Array.from(m))), wait = (ms) => new Promise((f) => { setTimeout(f, ms); });

// ------------------------------------------------------------------ messages
const two = (v) => [v >> 7 & 127, v & 127], from2 = (h, l) => { const v = h << 7 | l; return v > 8191 ? v - 16384 : v; };
const idOf = (ctx) => (ctx?.deviceId ?? 0) & 127, msg = (id, card, type, ...a) => Uint8Array.from([0xf0, MAKER, id, card, type, ...a, 0xf7]);
export const setValues = (id, card, pairs) => msg(id, card, 0, ...pairs.flatMap(([p, v]) => [...two(p), ...two(v)])), askValues = (id, card, list) => msg(id, card, 1, ...list.flatMap(two));
export const recall = (id, card, n) => msg(id, card, 2, ...two(n)), askInfo = (id, card, n) => msg(id, card, 3, ...two(n));
const charOf = (c) => (c < 32 || c > 126 ? 32 : c), text8 = (t) => Array.from(String(t ?? '').padEnd(8).slice(0, 8), (c) => charOf(c.charCodeAt(0)));
export const infoMessage = (id, card, { name, n, algo, edited }) => msg(id, card, 5, ...text8(name), ...two(n), algo & 127, edited ? 1 : 0);
/** A program number of the messages: bank 1 ROM, 2 RAM, 3 FILE; bank 0 is what plays. */
export const place = (bank, i) => i + (bank << 12), bankOf = (n) => n >> 12, indexOf = (n) => n & 0xfff;
const placeText = (n) => (bankOf(n) ? `${['', 'ROM', 'RAM', 'FILE'][bankOf(n)]} ${indexOf(n)}` : 'What plays');

const SET_BY_ID = new Map(SETTINGS.map((s) => [s.id, s])), sameBase = (algo, p) => { const a = ALGOS[algo]; return !!a?.rows && p >= a.base && p < a.base + a.rows.length; };
/** The effect that a parameter number belongs to: REVERB-2 for the four that only it has. */
const algoOf = (p) => (sameBase(1, p) ? 1 : Number(Object.keys(ALGOS).find((k) => sameBase(k, p))) || null), isKnown = (p) => SET_BY_ID.has(p) || p === 0x401 || p === 0x402 || !!algoOf(p) || (p >= 0x1a44 && p <= 0x1a4f) || (p >= 0x1d36 && p <= 0x1d38);
const isOurs = (b) => b?.length > 5 && b[0] === 0xf0 && b[1] === MAKER && b[3] <= CARDS && b[4] <= 5 && b[b.length - 1] === 0xf7 && Array.prototype.every.call(b.slice(1, -1), (v) => v < 128);
/** {what: set, ask, recall, askInfo, askSystem, info, broken; id, card, pairs, list, n, name, algo, edited}. Clavia units use the same maker number: a set or an info must hold what this unit has. */
export function parse(raw) {
  if (!isOurs(raw)) return null; const [, , id, card, type] = raw, a = Array.from(raw.slice(5, -1)), broken = { what: 'broken', id, card };
  if (type === 0) { if (!a.length || a.length % 4) return broken; const pairs = range(a.length / 4).map((i) => [a[4 * i] << 7 | a[4 * i + 1], from2(a[4 * i + 2], a[4 * i + 3])]); return pairs.every(([p]) => isKnown(p)) ? { what: 'set', id, card, pairs } : broken; }
  if (type === 1) return a.length && a.length % 2 === 0 ? { what: 'ask', id, card, list: range(a.length / 2).map((i) => a[2 * i] << 7 | a[2 * i + 1]) } : broken;
  if (type === 2 || type === 3) return a.length === 2 ? { what: type === 2 ? 'recall' : 'askInfo', id, card, n: a[0] << 7 | a[1] } : broken; if (type === 4) return { what: 'askSystem', id, card };
  return a.length === 12 && a.slice(0, 8).every((c) => c >= 32) && a[10] > 0 && a[11] < 2 ? { what: 'info', id, card, name: String.fromCharCode(...a.slice(0, 8)).trim(), n: a[8] << 7 | a[9], algo: a[10], edited: a[11] } : broken;
}

// ------------------------------------------------------------------ the sound: effect, name, program, then the values in the order of the document
const HEAD = 16, MOST = Math.max(...Object.values(ALGOS).map((a) => a.rows?.length ?? 0));
export const SIZE = HEAD + 2 * MOST;
export const algoIn = (d) => d[0], rowsIn = (d) => ALGOS[d[0]]?.rows ?? [], raw = (d, i) => { const v = d[HEAD + 2 * i] << 8 | d[HEAD + 2 * i + 1]; return v > 32767 ? v - 65536 : v; }, setRaw = (d, i, v) => { d[HEAD + 2 * i] = v >> 8 & 255; d[HEAD + 2 * i + 1] = v & 255; return d; };
export const nameOf = (d) => String.fromCharCode(...Array.from(d.slice(1, 9), charOf)).trim(), setName = (d, t) => { d.set(text8(t), 1); return d; };
const placeIn = (d) => d[9] << 8 | d[10], setHead = (d, m) => { d[0] = m.algo; setName(d, m.name); d[9] = m.n >> 8; d[10] = m.n & 255; d[11] = m.edited ? 1 : 0; return d; };
export function initSound(algo = 1, { name = ALGOS[algo]?.name ?? 'Init', n = 0, set = {} } = {}) { const d = setHead(new Uint8Array(SIZE), { algo, name, n, edited: 0 }); rowsIn(d).forEach((r, i) => setRaw(d, i, r ? r[4] : NO)); for (const [i, v] of Object.entries(set)) setValue(d, Number(i), v); return d; }

// Values that limit each other. Numbers are places in the list of the effect.
const LOW_X = 8, MID_X = 9, GATE = [3, 4, 5, 6], GATE_MAX = 500, DYN = { low: 5, mid: 6 }, BAND = (b) => 8 + 20 * b, METER = 18, REF = 19, COMP = 0, EXP = 8;
const bandAt = (d, i) => (d[0] === 14 && i >= 8 && i < 68 ? { b: Math.floor((i - 8) / 20), k: (i - 8) % 20 } : null);
/** The lowest and the highest value that parameter i can have now. */
export function limits(d, i) {
  const r = rowsIn(d)[i]; let [, , low, high] = r; const v = raw(d, i), held = (j, q) => (raw(d, j) === NO ? q : raw(d, j));
  if (d[0] === 5 && GATE.includes(i)) { const others = GATE.filter((j) => j !== i).reduce((a, j) => a + Math.max(0, held(j, 0)), 0); high = Math.max(low, Math.min(500, Math.max(v, GATE_MAX - others))); }
  if (d[0] === 14) { if (i === DYN.low) high = Math.min(high, held(DYN.mid, high)); if (i === DYN.mid) low = Math.max(low, held(DYN.low, low)); const b = bandAt(d, i); if (b?.k === COMP) low = Math.max(low, held(BAND(b.b) + EXP, low)); if (b?.k === EXP) high = Math.min(high, held(BAND(b.b) + COMP, high)); }
  return [low, high];
}
/** Values that the unit moves together with parameter i: [[place, value]]. */
function followers(d, i, v) {
  if (d[0] === 10 && i === LOW_X && raw(d, MID_X) !== NO && v > raw(d, MID_X)) return [[MID_X, v]]; if (d[0] === 10 && i === MID_X && raw(d, LOW_X) !== NO && v < raw(d, LOW_X)) return [[LOW_X, v]];
  const b = bandAt(d, i); return b && (b.k === METER || b.k === REF) ? range(3).filter((n) => n !== b.b).map((n) => [BAND(n) + b.k, v]) : [];
}
/** Sets a value as the unit does. */
export function setValue(d, i, v) { const [a, b] = limits(d, i), x = clampTo(v, a, b); for (const [j, w] of followers(d, i, x)) setRaw(d, j, w); return setRaw(d, i, x); }
/** Takes values that the unit told; the ones that move together stay together. */
function take(d, pairs) { const a = ALGOS[d[0]]; for (const [p, v] of pairs) if (sameBase(d[0], p) && a.rows[p - a.base]) { const i = p - a.base; for (const [j, w] of followers(d, i, v)) if (bandAt(d, i)) setRaw(d, j, w); setRaw(d, i, v); } return d; }
/** Marks all values of the effect as not told yet. */
function blank(d) { const a = ALGOS[d[0]]; (a?.rows ?? []).forEach((_, i) => setRaw(d, i, NO)); return a; }
/** The values that go to the unit: linked ones once, those that it did not tell not at all. */
const sent = (d) => rowsIn(d).map((r, i) => [r, i]).filter(([r, i]) => r && raw(d, i) !== NO && !(bandAt(d, i)?.b && [METER, REF].includes(bandAt(d, i).k))).map(([, i]) => i);
/** Values that must go out once more, because the unit limits each by the others: the order cannot be right at once. */
const again = (d) => (d[0] === 5 ? GATE : d[0] === 14 ? [DYN.low, ...range(3).map((b) => BAND(b) + COMP)] : []).filter((i) => raw(d, i) !== NO);
const CHUNK = 16, chunks = (l, n = CHUNK) => range(Math.ceil(l.length / n)).map((i) => l.slice(n * i, n * i + n));
/** The messages that set a whole sound on a card that runs its effect. */
export function soundMessages(id, card, d) { const base = ALGOS[d[0]]?.base, pair = (i) => [base + i, raw(d, i)], more = again(d); return [...chunks(sent(d)), ...(more.length ? [more] : [])].map((l) => setValues(id, card, l.map(pair))); }
const soundFile = (d, id, card) => [infoMessage(id, card, { name: nameOf(d), n: placeIn(d), algo: d[0], edited: d[11] }), ...soundMessages(id, card, d)];

// ------------------------------------------------------------------ the settings of a card
const S_SIZE = 2 * SETTINGS.length, sRaw = (d, i) => { const v = d[2 * i] << 8 | d[2 * i + 1]; return v > 32767 ? v - 65536 : v; }, sSet = (d, i, v) => { d[2 * i] = v >> 8 & 255; d[2 * i + 1] = v & 255; return d; }, sAt = (key) => SETTINGS.findIndex((s) => s.key === key);
export const initSettings = (x = {}) => { const d = new Uint8Array(S_SIZE); SETTINGS.forEach((s, i) => sSet(d, i, x[s.key] ?? s.first)); return d; };
const settingPairs = (d) => SETTINGS.map((s, i) => [s, i]).filter(([s, i]) => !s.ro && sRaw(d, i) !== NO).map(([s, i]) => [s.id, sRaw(d, i)]), settingMessages = (id, card, d) => [setValues(id, card, settingPairs(d))];
const takeSettings = (d, pairs) => { for (const [p, v] of pairs) { const i = SETTINGS.findIndex((s) => s.id === p); if (i >= 0) sSet(d, i, v); } return d; };

// ------------------------------------------------------------------ reading
const session = { g: null, loaded: undefined, card: 1, undo: [], running: new Map(), algos: new Map(), pending: new Set() };
const same = (api) => { if (api?.g) session.g = api.g; const l = api?.ctx?.loaded; if (l !== undefined && l !== session.loaded) Object.assign(session, { loaded: l, undo: [], running: new Map(), algos: new Map(), pending: new Set() }); };
const liveId = (api) => (api.g?.ctx?.deviceId ?? api.ctx?.deviceId ?? 0) & 127, CARD_TEXT = (c) => `DSP card ${c}`;
const noAnswer = (card) => `No answer from card ${card}. Connect both MIDI cables. On the ${UNIT}, compare the SysEx Device# with the device ID here. Is there a card ${card}?`;
async function ask(api, message, good, { tries = 2, timeout = 900, card = session.card } = {}) { same(api); for (let k = 0; k < tries; k++) { try { const r = await api.g.client.request(message, { match: (_m, b) => (good(b) ?? null) !== null, timeout }); return good(r.raw ?? r); } catch (err) { if (err?.cancelled) throw err; } } throw new Error(noAnswer(card)); }
/** What a card plays (n 0) or what a program is: {name, n, algo, edited}. */
async function readInfo(api, card, n = 0, how) {
  const m = await ask(api, askInfo(liveId(api), card, n), (b) => { const q = parse(b); return q?.what === 'info' && (n ? q.n === n : q.card === card || q.card === 0) ? q : null; }, { card, ...how }); if (n) session.algos.set(n, m.algo); else session.running.set(card, m.algo); return m;
}
/** Values of a card. The unit can answer in more than one message, and says nothing about a parameter that it does not have. */
async function readValues(api, card, list) {
  const got = new Map(); for (const part of chunks(list)) { let left = part; for (let k = 0; k < 6 && left.length; k++) { const m = await ask(api, askValues(liveId(api), card, left), (b) => { const q = parse(b); return q?.what === 'set' && q.card === card && q.pairs.some(([p]) => left.includes(p)) ? q : null; }, { card, tries: got.size ? 1 : 2, timeout: got.size ? 500 : 900 }).catch((err) => { if (err?.cancelled || !got.size) throw err; return null; }); if (!m) break; for (const [p, v] of m.pairs) got.set(p, v); left = left.filter((p) => !got.has(p)); } } return got;
}
async function readSound(api, card = session.card) {
  const m = await readInfo(api, card), d = setHead(new Uint8Array(SIZE), m), a = blank(d); if (!a?.rows) return d;
  const got = await readValues(api, card, a.rows.map((r, i) => (r ? a.base + i : null)).filter((p) => p !== null)); return take(d, got);
}
async function readSettings(api, card = session.card) { const d = new Uint8Array(S_SIZE); SETTINGS.forEach((_, i) => sSet(d, i, NO)); return takeSettings(d, await readValues(api, card, SETTINGS.map((s) => s.id))); }
/** Loads a program and waits until the card plays it. */
async function load(api, n, card = session.card) {
  await api.g.client.send(recall(liveId(api), card, n)); for (let k = 0; k < 12; k++) { await wait(session.pause ?? 150); const m = await readInfo(api, card, 0, { tries: 1 }).catch((err) => { if (err?.cancelled) throw err; return null; }); if (m?.n === n) return m; } throw new Error(`${placeText(n)} did not load on card ${card}. Is there a program in that place?`);
}
/** Makes a card run an effect: only a program that has it can do that. False: no program has it. */
async function runEffect(api, card, algo, wish = 0) {
  if ((await readInfo(api, card)).algo === algo) return true;
  const is = async (n) => { try { return (await readInfo(api, card, n, { tries: 1, timeout: 500 })).algo === algo; } catch (err) { if (err?.cancelled) throw err; return false; } }, tried = new Set();
  for (const n of [...(bankOf(wish) ? [wish] : []), ...(ALGOS[algo]?.first ? [place(ROM, ALGOS[algo].first)] : []), ...[...session.algos].filter(([, x]) => x === algo).map(([n]) => n)]) { if (tried.has(n)) continue; tried.add(n); if (await is(n)) return (await load(api, n, card)).algo === algo; }
  let silent = 0; for (const i of range(ROMS, 1)) { const n = place(ROM, i); if (tried.has(n)) continue; const before = session.algos.size; if (await is(n)) return (await load(api, n, card)).algo === algo; silent = session.algos.size === before && !session.algos.has(n) ? silent + 1 : 0; if (silent > 5) break; } return false;
}

// ------------------------------------------------------------------ writing, the copy, Put back
/** The sounds and the settings in messages: {sounds: [{card, algo, info, pairs, msgs}], settings: Map card -> pairs}. An info message starts a new sound. */
export function split(msgs) {
  const sounds = [], settings = new Map(), open = new Map();
  for (const b of msgs) { const m = parse(b); if (m?.what === 'info') { const s = { card: m.card, algo: m.algo, info: m, pairs: [], msgs: [b] }; sounds.push(s); open.set(m.card, s); } else if (m?.what === 'set') {
    const own = m.pairs.filter(([p]) => SET_BY_ID.has(p)), fx = m.pairs.filter(([p]) => algoOf(p)); if (own.length) settings.set(m.card, [...(settings.get(m.card) ?? []), ...own]); if (!fx.length) continue;
    let s = open.get(m.card); if (!s || !fx.every(([p]) => sameBase(s.algo, p) || (algoOf(p) === 4 && s.algo === 1 && !s.info))) { s = { card: m.card, algo: algoOf(fx[0][0]), info: null, pairs: [], msgs: [] }; sounds.push(s); open.set(m.card, s); } if (fx.some(([p]) => algoOf(p) === 4)) s.algo = 4; s.pairs.push(...fx); s.msgs.push(b); } }
  return { sounds, settings };
}
function soundFrom(s) { const d = setHead(new Uint8Array(SIZE), s.info ?? { algo: s.algo, name: ALGOS[s.algo]?.name, n: 0, edited: 0 }); blank(d); return take(d, s.pairs); }
async function keep(api, bytes, name, notes) { if (!api.g.host?.library?.put) return; await api.g.host.library.put({ device: api.g.entry.id, name, bytes: flat(bytes), kind: 'sysex', notes: `${UNIT}, ${new Date().toLocaleString()}: ${notes}` }); api.g.emit?.('library'); }
const remember = (step) => { session.undo.push(step); if (session.undo.length > 20) session.undo.shift(); };
/** Before a write: keep what it replaces, then load a program with the right effect. */
async function beforeWrite(api, msgs) {
  same(api); const { sounds, settings } = split(msgs), last = new Map(sounds.map((s) => [s.card, s])), step = { sounds: [], settings: [] }; if (!last.size && !settings.size) return true;
  for (const [card] of settings) step.settings.push([card, await readSettings(api, card)]); for (const [card] of last) step.sounds.push([card, await readSound(api, card)]); const id = liveId(api);
  if (step.settings.length) await keep(api, step.settings.flatMap(([c, d]) => settingMessages(id, c, d)), 'Before a send: settings', 'the settings that a send replaced. Send it to put them back.');
  const lost = step.sounds.filter(([, d]) => d[11] && ALGOS[d[0]]?.rows); if (lost.length) await keep(api, lost.flatMap(([c, d]) => soundFile(d, id, c)), `Before a send: ${lost.map(([, d]) => nameOf(d)).join(', ')}`, 'the changed sound that a send replaced. Send it to hear it again.');
  for (const [card, s] of last) if (!(await runEffect(api, card, s.algo, s.info?.n))) { api.toast?.(`No program of this ${UNIT} has the effect ${ALGOS[s.algo]?.name ?? s.algo}. It can be an option that is not installed. Nothing is sent.`, 'warn', 10000); return false; } remember(step); return true;
}
/** Read back; what is different goes out once more, then its names are told. */
async function afterSend(api, msgs) {
  same(api); const { sounds, settings } = split(msgs), lost = new Set(), unread = [], want = new Map(), add = (card, pairs) => { const m = want.get(card) ?? new Map(); for (const [p, v] of pairs) m.set(p, v); want.set(card, m); }; for (const [c, p] of settings) add(c, p); for (const s of sounds) add(s.card, s.pairs);
  for (const [card, map] of want) { try { let bad = [...map]; for (let k = 0; k < 3 && bad.length; k++) { if (k) { for (const l of chunks(bad)) await api.g.client.send(setValues(liveId(api), card, l)); await wait(session.pause ?? 300); } const got = await readValues(api, card, bad.map(([p]) => p)); bad = bad.filter(([p, v]) => got.get(p) !== v); } for (const [p] of bad) lost.add(labelOf(p)); } catch (err) { if (err?.cancelled) throw err; unread.push(CARD_TEXT(card)); } } return { lost: [...lost], unread };
}
async function sendWait(api, m) { await api.g.client.send(m); if (session.pause === undefined) await wait(gapAfter(m)); }
/** Plays a sound again on a card: its program, then its values. Gives what did not come back. */
async function restore(api, card, d) {
  if (bankOf(placeIn(d))) await load(api, placeIn(d), card).catch((err) => { if (err?.cancelled) throw err; }); if (!(await runEffect(api, card, d[0], placeIn(d)))) return [nameOf(d)];
  const out = soundMessages(liveId(api), card, d); for (const m of out) await sendWait(api, m); const r = await afterSend(api, out); return [...r.lost, ...r.unread];
}
const putBack = {
  label: 'Put back', title: 'Undo the last send: play again what it replaced', available: () => session.undo.length > 0,
  run: async (api) => {
    const step = session.undo.at(-1), what = step && [...step.sounds.map(([c, d]) => `"${nameOf(d)}" on card ${c}`), ...step.settings.map(([c]) => `the settings of card ${c}`)].join(' and '); if (!step || !(await api.confirm('Put back', `Put back ${what}?`, 'Put back'))) return false; const bad = [];
    for (const [card, d] of step.settings) { const out = settingMessages(liveId(api), card, d); for (const m of out) await sendWait(api, m); const r = await afterSend(api, out); bad.push(...r.lost, ...r.unread); } for (const [card, d] of step.sounds) bad.push(...await restore(api, card, d));
    session.undo.splice(session.undo.indexOf(step), 1); if (bad.length) api.toast(`Not put back: ${bad.slice(0, 5).join(', ')}.`, 'warn', 10000); else api.toast('The last send is undone.', 'good'); api.g.emit?.('refresh'); return true;
  },
};

// ------------------------------------------------------------------ following the unit
let timer = null, readTimer = null;
/** The unit shortens a value that it cannot take and does not tell it: ask for the value a moment after the last change. */
function askBack(card, list) { if (!session.g?.client) return; for (const p of list) session.pending.add(p); clearTimeout(timer); timer = setTimeout(() => { const all = [...session.pending], g = session.g; session.pending.clear(); for (const l of chunks(all)) Promise.resolve(g?.connected === false ? null : g.client.send(askValues(liveId({ g }), card, l))).catch(() => {}); }, 400); timer.unref?.(); }
/** A program was loaded: read the page again. */
function readAgain() { const g = session.g, card = session.card; if (!g?.client || !g.setObjectData) return; clearTimeout(readTimer); readTimer = setTimeout(async () => { try { const d = await readSound({ g, ctx: g.ctx }, card); if (card === session.card) g.setObjectData('sound', d); } catch { /* the page keeps what it shows */ } }, session.pause ?? 500); readTimer.unref?.(); }

// ------------------------------------------------------------------ the controls
const slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, ''), TYPES = Object.entries(ALGOS).map(([n, a]) => [Number(n), a.name]).sort((a, b) => ALGOS[a[0]].first - ALGOS[b[0]].first), EQ_SHOWN = { width: 0, notchwidth: 1, slope: 2, filter: 3, gain: 0, notchlevel: 1, shelfgain: 2 };
export const soundParams = [{ key: 'algo', label: 'Effect', group: 'Program', offset: 0, control: 'list', options: TYPES, generator: false, get: (d) => d[0], set: (d, v) => { d.set(initSound(v)); }, help: 'Loads the first factory program with this effect: a card takes an effect only with a program. What plays is lost', dynamic: (d) => (ALGOS[d[0]] ? {} : { options: [...TYPES, [d[0], `Effect ${d[0]}`]] }) }];
for (const [n, a] of Object.entries(ALGOS).map(([k, x]) => [Number(k), x])) (a.rows ?? []).forEach((r, i) => {
  if (!r) return; const [label, kind, min, max, , group, help] = r, list = LISTS[kind], b = bandAt([n], i); if (b?.b && (b.k === METER || b.k === REF)) return;
  const eq = n === 15 && group === 'Equalizer' ? { at: rowOfType(a.rows, i), type: EQ_SHOWN[slug(label.replace(/^(Low|High|Mid \d) /, ''))] } : null, tap = n === 13 ? /^Tap (\d+)/.exec(label) : null, linked = b && (b.k === METER || b.k === REF);
  const show = (d) => { if (d[0] !== n || raw(d, i) === NO) return { hidden: true }; if (eq && eq.type !== undefined && raw(d, eq.at) !== NO && raw(d, eq.at) !== eq.type) return { hidden: true }; if (tap && raw(d, TAPS_IN_USE) !== NO && Number(tap[1]) > raw(d, TAPS_IN_USE)) return { hidden: true }; if (list) { const v = raw(d, i), [lo, hi] = limits(d, i); return { options: [...opts(list.slice(lo, hi + 1), lo), ...(v < lo || v > hi ? [[v, list[v] ?? `Value ${v}`]] : [])] }; } const [lo, hi] = limits(d, i); return { min: lo, max: hi }; };
  soundParams.push({ key: `a${n}.${b && !linked ? `${group.split(' ')[0].toLowerCase()}.` : ''}${slug(label)}`, label: linked ? label.replace('Meter range', 'Meter range, all bands').replace('0 dB reference', '0 dB reference, all bands') : label, group: linked ? 'Bands' : group, algo: n, slot: i, offset: HEAD + 2 * i + 1, ...(list ? { control: 'list', options: opts(list.slice(min, max + 1), min) } : { min, max, ...(min < 0 ? { signed: true } : {}), ...KIND[kind] }), ...(help ? { help } : {}), get: (d) => raw(d, i), set: (d, v) => { setValue(d, i, v); }, dynamic: show });
});
function rowOfType(rows, i) { let k = i; while (rows[k][1] !== 'eqtype') k--; return k; }
const TAPS_IN_USE = 6, byKey = new Map(soundParams.map((p) => [p.key, p])), labelOf = (p) => SET_BY_ID.get(p)?.label ?? ALGOS[algoOf(p)]?.rows[p - ALGOS[algoOf(p)].base]?.[0] ?? `value ${p.toString(16)}h`;

// ------------------------------------------------------------------ translator
const PLACE = Object.fromEntries(Object.entries(ALGOS).filter(([, a]) => a.rows).map(([n, a]) => [n, new Map(a.rows.map((r, i) => [r?.[0], i]).filter(([l]) => l))])), at = (d, label) => PLACE[d[0]]?.get(label), read = (d, label) => { const i = at(d, label); return i === undefined || raw(d, i) === NO ? undefined : raw(d, i); };
const KEY_OF = { 1: 'reverb', 4: 'reverb', 10: 'reverb', 5: 'reverb', 12: 'reverb', 2: 'modulation', 6: 'delay', 9: 'delay', 13: 'delay', 3: 'pitch', 7: 'pitch', 8: 'pitch', 14: 'dynamics', 15: 'eq' }, EQ_NAMES = ['Low', 'Mid 1', 'Mid 2', 'High'], qOf = (oct) => Math.round(100 / (2 * Math.sinh((Math.LN2 / 2) * oct))) / 100, SHELF = 2;
function effectOf(d) {
  const key = KEY_OF[d[0]], type = ALGOS[d[0]]?.name, v = (l) => read(d, l) ?? 0, level = v('Mix') / 100; if (!key) return null;
  if (key === 'reverb') { const seconds = d[0] === 5 ? (v('Hold') + v('Release')) / 1000 : d[0] === 12 ? 0.3 : v('Decay') / 10, pre = [10, 5].includes(d[0]) ? v('Pre delay') : v('Pre delay') / 10; return [key, { type, seconds, time: Math.min(1, seconds / 10), preDelayMs: pre, preDelay: pre / 500, level }]; }
  if (key === 'delay') { const ms = d[0] === 6 ? v('Left delay') : d[0] === 9 ? v('Delay 1') : v('Tap 1 delay') / 10, fb = read(d, 'Feedback') ?? read(d, 'Feedback 1') ?? 0; return [key, { type, ms, time: ms / 1000, feedback: Math.abs(fb) / 100, level }]; }
  if (key === 'modulation') return [key, { type, hz: speedOf(v('Speed')), rate: v('Speed') / 40, depth: v('Depth') / 100, feedback: v('Feedback') / 100, level }];
  if (key === 'pitch') { const two2 = d[0] !== 8, cents = (n) => (d[0] === 3 ? 100 * v(`Pitch ${n}`) + 2 * v(`Fine ${n}`) : v(`Fine ${n}`)); return [key, { type, cents: two2 ? cents(1) : v('Fine'), ...(two2 ? { cents2: cents(2) } : {}), level }]; }
  if (key === 'eq') return [key, { type: 'EQ', level: 1, bands: EQ_NAMES.filter((n) => v(`${n} on`) && [0, SHELF].includes(v(`${n} type`))).map((n) => { const shelf = v(`${n} type`) === SHELF; return { name: n, kind: shelf ? `${n.toLowerCase()} shelf` : 'peak', hz: eqHz(v(`${n} frequency`)), gain: v(`${n} ${shelf ? 'shelf gain' : 'gain'}`) / 10, ...(shelf ? {} : { q: qOf(WIDTHS[v(`${n} width`)]) }) }; }) }];
  const x = (k) => raw(d, BAND(2) + k), stages = [], stage = (type2, k, ratio, times) => { if (ratio > 1) stages.push({ type: type2, threshold: dbOf(x(k)), ratio: ratio === Infinity ? 100 : ratio, attackMs: times[x(k + 2)], releaseMs: TIMES[11 + x(k + 3)] }); };
  stage('compressor', 0, RATIOS[x(1)], TIMES); stage('limiter', 4, x(5) ? Infinity : 1, LIMIT_TIMES); stage('gate', 8, RATIOS[x(9)], TIMES); return [key, { type: stages.map((s) => s.type).join(', ') || 'compressor', level: stages.length ? 1 : 0, stages }];
}
export function toCommon(d0) {
  const d = Uint8Array.from(d0), x = effectOf(d), data = Array.from(d); return { model: COMMON_MODEL, kind: 'effect', name: nameOf(d), effects: x ? { [x[0]]: x[1] } : {}, extra: { family: FAMILY, model: UNIT, type: ALGOS[d[0]]?.name ?? `Effect ${d[0]}`, data, match: hashBytes(data) } };
}
/** One effect of another unit as a sound. */
function make(key, x, r) {
  const t = String(x.type ?? ''), exact = Number(Object.keys(ALGOS).find((n) => ALGOS[n].name === t && KEY_OF[n] === key)) || 0, d = initSound(exact || { reverb: /gate|reverse|non-?lin/i.test(t) ? 5 : /ambien|early/i.test(t) ? 12 : 10, delay: 6, modulation: 2, pitch: num(x.cents2) ? 7 : 8, eq: 15, dynamics: 14 }[key]);
  const w = (label, v) => { const i = at(d, label); if (i !== undefined && num(v)) setValue(d, i, v); }, most = (label, v, unit) => { const i = at(d, label); if (i !== undefined && num(v) && Math.round(v) > rowsIn(d)[i][3]) r.approximated.push(`${label}: ${unit(rowsIn(d)[i][3])} at most`); w(label, v); }, level = () => w('Mix', num(x.level) ? 100 * x.level : NaN);
  if (key === 'reverb') { const s = x.seconds ?? (num(x.time) ? 10 * x.time : NaN), pre = x.preDelayMs ?? (num(x.preDelay) ? 500 * x.preDelay : NaN); if (d[0] === 5) { w('Pre delay', Math.min(150, pre)); w('Release', 0); w('Hold', 1000 * s); } else most('Decay', 10 * s, (v) => `${v / 10} s`); if (d[0] !== 5) w('Pre delay', d[0] === 10 ? Math.min(150, pre) : Math.min(1000, 10 * pre)); if (d[0] === 10) w('Diffusion type', /plate/i.test(t) ? 2 : /room|studio|chamber/i.test(t) ? 3 : 0); level(); }
  else if (key === 'delay') { const ms = x.ms ?? (num(x.time) ? 1000 * x.time : NaN); if (ms > 670) r.approximated.push('Delay: more than 670 ms only with the memory option'); for (const l of ['Left delay', 'Right delay', 'Delay 1', 'Delay 2']) most(l, ms, (v) => `${v} ms`); w('Tap 1 delay', 10 * ms); if (num(x.feedback)) for (const l of ['Feedback', 'Feedback 1', 'Feedback 2']) w(l, 100 * Math.abs(x.feedback)); level(); }
  else if (key === 'modulation') { if (!/chorus|flang/i.test(t)) r.approximated.push(`${t || 'Modulation'} as CHORUS-1`); w('Speed', x.hz > 0 ? speedStep(x.hz) : num(x.rate) ? 40 * x.rate : NaN); w('Depth', num(x.depth) ? 100 * x.depth : NaN); w('Feedback', num(x.feedback) ? 100 * Math.abs(x.feedback) : NaN); if (/flang/i.test(t)) w('Delay', 3); level(); }
  else if (key === 'pitch') { const c = num(x.cents) ? x.cents : num(x.semitones) ? 100 * x.semitones : 0, set = (n, v) => { const p = `Pitch${n}`, f = `Fine${n}`; if (Math.abs(v) > 1200) r.approximated.push('Pitch: one octave at most'); w(p, Math.trunc(Math.max(-1200, Math.min(1200, v)) / 100)); w(f, d[0] === 3 ? (v % 100) / 2 : v); }; if (d[0] === 8) set('', c); else { set(' 1', c); set(' 2', num(x.cents2) ? x.cents2 : c); } level(); }
  else if (key === 'eq') { let n = 0; const low = x.bands.find((b) => /low/.test(b.kind ?? '')), high = x.bands.findLast((b) => /high/.test(b.kind ?? '')); for (const b of x.bands) { const name = b === low ? 'Low' : b === high ? 'High' : ['Mid 1', 'Mid 2'][n++]; if (!name) { r.dropped.push(`EQ ${b.name || 'band'}`); continue; } const shelf = b === low || b === high; w(`${name} on`, 1); w(`${name} frequency`, eqStep(b.hz)); if (Math.abs(b.gain) > 12) r.approximated.push('EQ gain: 12 dB at most'); w(`${name} ${shelf ? 'shelf gain' : 'gain'}`, 10 * b.gain); if (!shelf && b.q > 0) w(`${name} width`, nearest(WIDTHS, (2 / Math.LN2) * Math.asinh(1 / (2 * b.q)))); } }
  else { setValue(d, DYN.low, 0); setValue(d, DYN.mid, 0); for (const s of x.stages) { const k = /gate|expand|suppress/i.test(s.type) ? 8 : /limit/i.test(s.type) ? 4 : 0, y = (j, v) => { if (num(v)) for (const b of range(3)) setValue(d, BAND(b) + k + j, v); }; if (num(s.threshold)) { if (k === 0) for (const b of range(3)) if (raw(d, BAND(b) + EXP) > dbStep(s.threshold)) setValue(d, BAND(b) + EXP, dbStep(s.threshold)); y(0, dbStep(s.threshold)); } y(1, k === 4 ? 1 : s.ratio > 90 ? 15 : s.ratio > 1 ? nearest(RATIOS.slice(0, 15), s.ratio) : num(s.ratio) ? 0 : 6); if (s.attackMs > 0) y(2, nearest(k === 4 ? LIMIT_TIMES : TIMES.slice(0, 16), s.attackMs)); if (s.releaseMs > 0) y(3, nearest(TIMES.slice(11), s.releaseMs)); } }
  return d;
}
export function fromCommon(c) {
  const r = emptyReport(), x = c?.extra; if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === SIZE) { r.mapped.push('Sound (exact)'); const d = Uint8Array.from(x.data); if (c.name && c.name !== nameOf(d)) setName(d, c.name); return { data: d, report: tidy(r) }; }
  const fx = c?.effects ?? {}, want = [], known = { reverb: 'reverb', delay: 'delay', modulation: 'modulation', chorus: 'modulation', pitch: 'pitch', reverb2: 'reverb', delay2: 'delay', modulation2: 'modulation', pitch2: 'pitch' };
  for (const k of Object.keys(known)) { const e = fx[k]; if (e && (e.level ?? 1) > 0) want.push([known[k], { ...(k === 'chorus' ? { type: 'chorus' } : {}), ...e }]); }
  for (const k of ['dynamics', 'compressor']) { const e = fx[k]; if (!e || (e.level ?? 1) <= 0) continue; const all = Array.isArray(e.stages) ? e.stages : [{ ...e, type: e.type || 'compressor' }], stages = all.filter((s) => /comp|limit|dyna|gate|expand|suppress/i.test(s?.type ?? '')); for (const s of all) if (!stages.includes(s)) r.dropped.push(`Effect ${s?.type || 'dynamics'}`); if (stages.length) want.push(['dynamics', { type: 'dynamics', stages }]); }
  const bands = (Array.isArray(fx.eq?.bands) ? fx.eq.bands : []).filter((b) => num(b?.gain) && b.gain && b.hz > 0); if (bands.length && (fx.eq.level ?? 1) > 0) want.push(['eq', { ...fx.eq, bands }]);
  for (const k of Object.keys(fx)) if (fx[k] && !(k in known) && !['dynamics', 'compressor', 'eq'].includes(k)) r.dropped.push(`Effect ${k}`); for (const [k, e] of want.slice(1)) r.dropped.push(`${e.type || k}: a card has one effect`);
  if (!want.length) { r.dropped.push('Nothing the unit has: a reverb without effect sound'); const d = initSound(1, { name: c?.name || 'Init' }); setValue(d, 0, 0); return { data: d, report: tidy(r) }; } const d = setName(make(want[0][0], want[0][1], r), c?.name || 'Init'); r.mapped.push(ALGOS[d[0]].name); return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ the pages
const ROMS = 250, USERS = 100, BANKS = [[ROM, 'ROM (factory)'], [RAM, 'RAM (user)'], [FILE, 'FILE (from disk or card)']], EMPTY = '(empty)', count = (b) => (b === ROM ? ROMS : USERS), firstOf = (algo) => place(ROM, ALGOS[algo]?.first ?? 1);
const target = { label: 'Card', title: 'The DSP card that this page works on', options: () => range(CARDS, 1).map((c) => [c, String(c)]), value: () => session.card, set: (v) => { session.card = clampTo(Number(v), 1, CARDS); session.pending.clear(); } };
/** Keys of one part of a band; '' is what belongs to none. */
const bandKeys = (group, part) => soundParams.filter((p) => p.group === group && (part ? p.label.startsWith(part) : !/^(Comp|Lim|Exp)/.test(p.label))).map((p) => p.key);
const soundObject = {
  key: 'sound', page: 'Effect', icon: '◆', label: 'Effect', size: SIZE, init: () => initSound(1), params: soundParams, cols: 4, name: nameOf, category: () => 'none', patchKinds: ['effect'], toCommon, fromCommon, target, actions: [putBack],
  nameField: { length: 8, get: (d) => nameOf(d), set: setName, help: 'Up to 8 characters, for files. The unit takes no name over MIDI' },
  layout: [{ group: 'Program' }, { group: 'Levels' }, ...['Bands', 'Reverb', 'Gate', 'Room', 'Delay', 'Pitch', 'Mixer', 'Feedback', 'Pitch search', 'Modulation', 'Filters', 'Stereo', 'Output', 'Meter'].map((group) => ({ group })), ...['Low', 'Mid', 'High'].map((n) => ({ group: `${n} band`, wide: true, rows: ['Compressor', 'Limiter', 'Expander', ''].map((part) => ({ label: part || 'Band', keys: bandKeys(`${n} band`, part) })) })), { group: 'Equalizer', wide: true, rows: EQ_NAMES.map((n) => ({ label: n, keys: soundParams.filter((p) => p.group === 'Equalizer' && p.label.startsWith(`${n} `)).map((p) => p.key) })) }, { group: 'Taps', wide: true, rows: range(18, 1).map((n) => ({ label: `Tap ${n}`, keys: ['delay', 'level', 'pan'].map((k) => `a13.tap${n}${k}`) })) }],
  groupInfo: { Program: { note: (d) => (ALGOS[d[0]]?.rows ? '' : 'The values of this effect are not documented. Set them on the unit.') } },
  note: 'Changes play at once. Store them on the unit (PROGRAM, STORE): MIDI cannot. A file keeps them here.',
  fetch: (api) => readSound(api), toSyx: (d, ctx) => flat(soundFile(d, idOf(ctx), session.card)), fromSyx: (msgs) => { const s = split(msgs).sounds[0]; return s ? soundFrom(s) : null; },
  sendParam: (p, _v, d, ctx) => {
    const id = idOf(ctx), card = session.card; if (p.key === 'algo') { readAgain(); return Object.assign([recall(id, card, firstOf(d[0]))], { sendKey: 'fx:algo' }); }
    const base = ALGOS[d[0]].base, group = d[0] === 10 && [LOW_X, MID_X].includes(p.slot) ? [LOW_X, MID_X] : d[0] === 5 && GATE.includes(p.slot) ? GATE : [p.slot]; askBack(card, group.map((i) => base + i)); return Object.assign([setValues(id, card, (group === GATE ? [p.slot] : group).map((i) => [base + i, raw(d, i)]))], { sendKey: `fx:${p.slot}` });
  },
  receive: (b, d) => {
    const m = parse(b); if (!m || m.card !== session.card) return null; if (m.what === 'recall') { readAgain(); return null; } if (m.what !== 'set') return null;
    const out = take(Uint8Array.from(d), m.pairs.filter(([p]) => !session.pending.has(p))); return equal(out, d) ? null : out;
  },
  sendAll: { label: 'Send', title: 'Send the whole sound to the card: heard, not stored', question: (d) => (session.running.get(session.card) === d[0] ? '' : `Card ${session.card} must load a program with ${ALGOS[d[0]]?.name ?? 'this effect'} first. What plays is lost if you did not store it.`), build: (d, ctx) => soundMessages(idOf(ctx), session.card, d) },
  slots: {
    label: 'Programs', banks: BANKS, count, slotLabel: (_b, i) => String(i + 1), name: nameOf, writable: () => false, scanNote: () => 'The sound does not change.', note: () => 'Edit loads the program on the card and opens it here. MIDI cannot store a program.',
    fetch: async (api, b, i) => { await load(api, place(b, i + 1)); return readSound(api); }, play: async (api, b, i) => { await load(api, place(b, i + 1)); readAgain(); }, fetchName: async (api, b, i) => (await readInfo(api, session.card, place(b, i + 1), { tries: 1 }).catch((err) => { if (err?.cancelled) throw err; return { name: EMPTY }; })).name,
    scanBank: async (api, b, onName, stop) => { await readInfo(api, session.card); let silent = 0; for (const i of range(count(b))) { if (stop?.()) return; let t = EMPTY; if (silent <= (b === ROM ? 80 : 10)) { try { t = (await readInfo(api, session.card, place(b, i + 1), { tries: 1, timeout: 400 })).name; silent = 0; } catch (err) { if (err?.cancelled) throw err; silent++; } } onName(i, t); } },
  },
};
const settingParams = SETTINGS.map((s, i) => { const list = LISTS[s.kind]; return { key: s.key, label: s.label, group: s.group, offset: 2 * i + 1, ...(s.ro ? { readOnly: true, generator: false } : {}), ...(list ? { options: opts(list) } : { min: s.min, max: s.max, ...(s.min < 0 ? { signed: true } : {}), ...KIND[s.kind] }), help: s.help, get: (d) => sRaw(d, i), set: (d, v) => { sSet(d, i, clampTo(v, s.min, s.max)); }, dynamic: (d) => { const v = sRaw(d, i); return v === NO ? { hidden: true } : list && !list[v] ? { options: [...opts(list), [v, `Value ${v}`]] } : {}; } }; });
const settingsObject = {
  key: 'settings', mainlib: false, page: 'Settings', icon: '⚙', label: 'Card settings', size: S_SIZE, init: () => initSettings(), params: settingParams, cols: 4, target, actions: [putBack], layout: [{ group: 'Levels', wide: true }, { group: 'Signal' }, { group: 'Digital' }, { group: 'State' }],
  note: 'Each DSP card has settings of its own. Settings that the unit does not tell are not shown.', fetch: (api) => readSettings(api),
  sendParam: (p, _v, d, ctx) => { const s = SETTINGS[sAt(p.key)]; if (s.ro) return []; askBack(session.card, [s.id]); return Object.assign([setValues(idOf(ctx), session.card, [[s.id, p.get(d)]])], { sendKey: `set:${p.key}` }); },
  receive: (b, d) => { const m = parse(b); if (m?.what !== 'set' || m.card !== session.card) return null; const out = takeSettings(Uint8Array.from(d), m.pairs.filter(([p]) => !session.pending.has(p))); return equal(out, d) ? null : out; },
  sendAll: { label: 'Send', title: 'Send all settings to the card', memory: true, question: () => `Replace the settings of card ${session.card}?`, build: (d, ctx) => settingMessages(idOf(ctx), session.card, d) }, toSyx: (d, ctx) => flat(settingMessages(idOf(ctx), session.card, d)),
  fromSyx: (msgs) => { const p = [...split(msgs).settings.values()][0]; if (!p) return null; const d = new Uint8Array(S_SIZE); SETTINGS.forEach((_, i) => sSet(d, i, NO)); return takeSettings(d, p); },
};

// ------------------------------------------------------------------ files
const mayGo = (p) => { const s = SET_BY_ID.get(p); return s ? !s.ro : !!algoOf(p) && !!ALGOS[algoOf(p)].rows[p - ALGOS[algoOf(p)].base]; };
function describe(b) {
  const m = parse(b); if (!m) return null; const on = m.card ? `, card ${m.card}` : '';
  return { set: () => `${UNIT} ${m.pairs.length === 1 ? `${labelOf(m.pairs[0][0])} = ${m.pairs[0][1]}` : `${m.pairs.length} values (${SET_BY_ID.has(m.pairs[0][0]) ? 'settings' : ALGOS[algoOf(m.pairs[0][0])]?.name ?? 'other'})`}${on}`, ask: () => `${UNIT} request: ${m.list.length} value(s)${on}`, recall: () => `${UNIT} load ${placeText(m.n)}${on}`, askInfo: () => `${UNIT} request: name of ${placeText(m.n)}${on}`, askSystem: () => `${UNIT} request: configuration`, info: () => `${UNIT} ${placeText(m.n)} "${m.name}" (${ALGOS[m.algo]?.name ?? `effect ${m.algo}`})`, broken: () => `${UNIT}: damaged message` }[m.what]();
}
function libraryItems(msgs) {
  const { sounds } = split(msgs), used = new Set(sounds.flatMap((s) => s.msgs)), items = [], cards = new Map(); msgs.forEach((b) => { const m = parse(b); if (m?.what === 'set' && m.pairs.some(([p]) => SET_BY_ID.has(p)) && !used.has(b)) cards.set(m.card, [...(cards.get(m.card) ?? []), b]); });
  for (const [c, l] of cards) { l.forEach((b) => used.add(b)); items.push({ key: `settings${c}`, label: `Settings, card ${c}`, name: '', object: 'settings', data: settingsObject.fromSyx(l), msgs: l.map((b) => Uint8Array.from(b)) }); }
  sounds.forEach((s, i) => { const d = soundFrom(s), whole = s.pairs.length > 0; items.push({ key: `s${i}`, label: s.info && bankOf(s.info.n) ? placeText(s.info.n) : ALGOS[s.algo]?.name ?? 'Effect', name: nameOf(d), object: whole ? 'sound' : null, ...(whole ? { data: d } : {}), msgs: s.msgs.map((b) => Uint8Array.from(b)) }); });
  msgs.forEach((b, i) => { if (!used.has(b)) items.push({ key: `x${i}`, label: describe(b) || 'Other message', name: '', object: null, msgs: [Uint8Array.from(b)] }); }); return items;
}
/** Files as they go out. A card plays one sound at a time: only the last one for each card. A file of one card goes to the card chosen here. */
function tidySend(msgs, ctx) {
  const { sounds, settings } = split(msgs), id = idOf(ctx), all = new Set([...sounds.map((s) => s.card), ...settings.keys()]), to = (c) => (all.size === 1 ? session.card : c), last = new Map(sounds.filter((s) => s.pairs.length).map((s) => [s.card, s])); session.left = sounds.length - last.size;
  const out = msgs.filter((b) => !['set', 'info'].includes(parse(b)?.what)); for (const [c, pairs] of settings) for (const l of chunks(pairs.filter(([p]) => mayGo(p)))) out.push(setValues(id, to(c), l)); for (const [c, s] of last) out.push(...soundMessages(id, to(c), soundFrom(s))); return out;
}
const sendQuestion = (msgs) => { const { sounds, settings } = split(msgs), what = [...new Set([...sounds.map((s) => `what plays on card ${s.card}`), ...[...settings.keys()].map((c) => `the settings of card ${c}`)])]; return what.length ? { title: 'Send', ok: 'Send', text: `This replaces ${what.join(' and ')}.${session.left ? ` A card plays one sound at a time: ${session.left} sound(s) stay out.` : ''}`, more: 'A sound is heard and not stored. Store it on the unit: PROGRAM, STORE.' } : null; };
const skipOnSend = (b) => { if (b?.[0] === 0xff) return 'a reset message'; const m = parse(b); if (!m || ['ask', 'askInfo', 'recall', 'info'].includes(m.what)) return null; if (m.what === 'set') return m.pairs.some(([p]) => mayGo(p)) ? null : 'value(s) that the unit does not take'; return m.what === 'broken' ? 'message(s) that are damaged' : 'message(s) of an unknown kind'; };
const rewriteOnSend = (b, ctx) => { const m = parse(b); if (!m || !ctx || m.what === 'broken' || m.id === idOf(ctx)) return null; const c = Uint8Array.from(b); c[2] = idOf(ctx); return [c]; };
/** Pauses in ms after a message. The unit holds 32 values that wait; the document gives no time: "at a pace that works". */
function gapAfter(b) { const m = b[0] === 0xf0 ? parse(b) : null; return m?.what === 'set' ? 10 * m.pairs.length : m?.what === 'recall' ? 300 : m ? 4 : 0; }
function dumpSpec(g) {
  const api = { g, get ctx() { return g.ctx; }, toast() {} }, card = session.card; let before = null, silent = 0; return {
    text: `The settings and the sound of every card, then the ${USERS} RAM programs. Card ${card} plays each RAM program for a moment; at the end it plays what it played before.`, name: 'Everything', what: 'the cards and all RAM programs', notes: `${UNIT}: the cards and the RAM programs as sounds. Send one sound at a time and store it on the unit. Of PARAM.EQ, REVCORE-1 and SAMPLE-1 only the names are here.`,
    plan: () => [...range(CARDS, 1).map((c) => ({ label: `Card ${c}`, read: async () => { let d; try { d = await readSound(api, c); } catch (err) { if (err?.cancelled || c === 1) throw err; return null; } const s = await readSettings(api, c), id = liveId(api); if (c === card) before = d; return flat([...settingMessages(id, c, s), ...soundFile(d, id, c)]); } })),
      ...range(USERS, 1).map((i) => ({ label: `RAM ${i}`, read: async () => { if (silent > 3) return null; if (i === 1) { before ??= await readSound(api, card); remember({ sounds: [[card, before]], settings: [] }); } const n = place(RAM, i); let m; try { m = await readInfo(api, card, n, { tries: 1, timeout: 500 }); } catch (err) { if (err?.cancelled) throw err; silent++; return null; } silent = 0; g.setSlotName?.('sound', RAM, i - 1, m.name); await load(api, n, card); const d = await readSound(api, card); return flat(soundFile(d, liveId(api), card)); } })),
      { label: 'Back to the sound before', read: async () => { if (before) { await restore(api, card, before); session.undo.pop(); readAgain(); } return null; } }],
  };
}

// ------------------------------------------------------------------ simulator, made from the same document
/** how: {cards, split: answers in small messages, himem: with the memory option, none: numbers without a program at all}. */
export function simulate(how = {}) {
  const cards = range(how.cards ?? 2).map(() => ({ settings: initSettings(), sound: null })), programs = new Map();
  for (const [n, a] of Object.entries(ALGOS)) programs.set(place(ROM, a.first), initSound(Number(n), { name: `Demo ${a.first}`, n: place(ROM, a.first) }));
  [['MyHall', 10, { 3: 45 }], ['WideEcho', 9, { 3: 250, 4: 500, 15: 40, 16: 40 }], ['SlowSwim', 2, { 6: 2, 7: 60 }], ['BigGate', 5, { 5: 200 }], ['Octaves', 7, { 3: 12, 4: 1200, 5: -12, 6: -1200 }], ['Stairs', 13, { 6: 18 }], ['TinyRoom', 12, { 4: 5 }], ['Master 1', 14, { 9: 6, 49: 6 }], ['Tone Box', 15, { 28: 40, 29: 1 }], ['Plate', 4, { 3: 25 }]].forEach(([name, algo, set], i) => programs.set(place(RAM, i + 1), initSound(algo, { name, n: place(RAM, i + 1), set })));
  const st = { cards, programs }, start = (c, n) => { if (programs.has(n)) { c.sound = Uint8Array.from(programs.get(n)); } }; cards.forEach((c, i) => start(c, place(ROM, i ? ALGOS[6].first : 1)));
  const largest = (algo, i) => { const [label] = ALGOS[algo].rows[i]; if (how.himem) return Infinity; return /delay$|^Delay|^Left|^Right/.test(label) && [2, 6, 9].includes(algo) ? 670 : label === 'Pre delay' && [1, 4].includes(algo) ? 2000 : label === 'Reverb feed' ? 1000 : label === 'Pre delay' && algo === 10 ? 150 : Infinity; };
  return { state: st, handle(b) {
    const m = parse(b); if (!m) return []; const c = cards[m.card - 1];
    if (m.what === 'askInfo') { const d = m.n ? programs.get(m.n) : c?.sound; return d ? [infoMessage(m.id, m.n ? 0 : m.card, { name: nameOf(d), n: m.n || placeIn(d), algo: d[0], edited: m.n ? 0 : d[11] })] : []; } if (!c) return [];
    if (m.what === 'recall') { start(c, m.n); return []; }
    if (m.what === 'ask') { const out = []; for (const p of m.list) { const i = SETTINGS.findIndex((s) => s.id === p); if (i >= 0) out.push([p, sRaw(c.settings, i)]); else if (sameBase(c.sound[0], p) && rowsIn(c.sound)[p - ALGOS[c.sound[0]].base]) out.push([p, raw(c.sound, p - ALGOS[c.sound[0]].base)]); } return out.length ? chunks(out, how.split ? 3 : 99).map((l) => setValues(m.id, m.card, l)) : []; }
    if (m.what === 'set') for (const [p, v] of m.pairs) { const i = SETTINGS.findIndex((s) => s.id === p); if (i >= 0) { if (!SETTINGS[i].ro) sSet(c.settings, i, clampTo(v, SETTINGS[i].min, SETTINGS[i].max)); } else if (sameBase(c.sound[0], p)) { const k = p - ALGOS[c.sound[0]].base; if (rowsIn(c.sound)[k]) { setValue(c.sound, k, Math.min(v, largest(c.sound[0], k))); c.sound[11] = 1; } } } return [];
  }, tap(card, n) { start(cards[card - 1], n); return recall(how.id ?? 0, card, n); } };
}

// ------------------------------------------------------------------ definition
export const def = {
  fromDocs: true, sysex: { manufacturer: [MAKER], deviceIdDefault: 0 }, identity: false, keyboard: false, minGap: 2, gapAfter, describe, recognise: (b) => ['set', 'info'].includes(parse(b)?.what), isOwn: (b) => { const m = parse(b); return !!m && m.what !== 'broken'; }, isRequest: (b) => ['ask', 'askInfo', 'askSystem'].includes(parse(b)?.what),
  completeDump: (g) => partsDump(g, dumpSpec(g)), missingParts: (g, entry) => partsDump(g, dumpSpec(g), entry), completeDumpTitle: 'Read the cards and all RAM programs and save them in the Branch Library', skipOnSend, rewriteOnSend, tidySend, libraryItems, sendQuestion, beforeWrite, afterSend, simulate: () => simulate(), objects: [soundObject, settingsObject],
  unitSetup: [
    { name: 'MIDI cables', value: 'Both, IN and OUT', where: 'On the back', need: 'reading.', required: true },
    { name: 'SysEx Device#', value: 'The device ID of this page', where: 'UTILITY, MIDI menu. One number for the whole unit', need: 'everything.', required: true },
  ],
  coverage: 'Edits the 14 effects whose values TC documents, and the settings, on each of four DSP cards. Loads and names the programs, and keeps sounds as files. Built from TC\'s SysEx document and the manual, not checked on a unit. MIDI cannot store a program: that is done on the unit. SAMPLE-1, PARAM.EQ and REVCORE-1 can be loaded, but their values are not documented.',
  midiNotes: [
    'SysEx F0 33 <device ID> <card 1-4> <type> <data> F7. Numbers have 14 bits, the high seven first; negative values are 16384 less.',
    '00 (<number> <value>)...: sets values, and the answer to 01 <number>...: asks for values.',
    '02 <program>: load. 03 <program>: ask for its name; the answer is 05 <8 characters> <program> <effect> <changed>.',
    'A program is its place + 4096 x bank (1 ROM, 2 RAM, 3 FILE); 0 is what plays.',
    'The unit tells only that a program was loaded at its panel. Controllers 10-79 move the values of an effect (list in the manual); the unit does not send them.',
    'TC\'s document names a program dump in its contents, but has no such chapter.',
  ],
};
export default def;
export const _test = { session, SETTINGS, ALGOS, params: soundParams, byKey, settingParams, soundObject, settingsObject, raw, setRaw, placeIn, sRaw, sSet, sAt, soundMessages, soundFile, settingMessages, soundFrom, readSound, readSettings, load, runEffect, putBack, dumpSpec, tidySend, NO, BAND, NONE: EMPTY };
