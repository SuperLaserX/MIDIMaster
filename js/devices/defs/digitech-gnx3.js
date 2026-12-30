// DigiTech GNX3 (OS 1.5), guitar workstation with modelled amps: the editor for its effects over MIDI. Messages, reading, storing, files, simulator; the preset itself: digitech-gnx3-preset.js.
// Taken from the unit's own OS and checked against it in an emulator: docs/devices/digitech-gnx3.md.
import { partsDump } from '../generic/partsdump.js';
import * as P from './digitech-gnx3-preset.js';

const MODEL = 'GNX3', PRODUCT = 0x5a, ALL = 0x7e, FACTORY = 0, USER = 1, EDIT = 2, AMP = 3, CAB = 4, BULK = 7, USERS = 65, AMPS = 9;
const range = (n, from = 0) => Array.from({ length: n }, (_, i) => from + i), flat = (m) => Uint8Array.from(m.flatMap((x) => Array.from(x))), wait = (ms) => new Promise((f) => { setTimeout(f, ms); }), equal = (a, b) => a?.length === b?.length && Array.prototype.every.call(a, (v, i) => v === b[i]);
const session = { g: null, loaded: undefined, known: false, undo: [], flow: null };

// ------------------------------------------------------------------ messages
/** Groups of seven bytes; a byte before each group holds their top bits. */
export const pack = (a) => { const o = []; for (let i = 0; i < a.length; i += 7) { const g = a.slice(i, i + 7); o.push(g.reduce((m, v, n) => m | (v >> 7 & 1) << (6 - n), 0), ...g.map((v) => v & 127)); } return o; };
export const unpack = (a) => { const o = []; for (let i = 0; i < a.length; i += 8) for (let n = 1; n < 8 && i + n < a.length; n++) o.push(a[i + n] | (a[i] >> (7 - n) & 1) << 7); return o; };
const xor = (a) => a.reduce((x, v) => x ^ v, 0), msg = (cmd, ...data) => { const b = [0, 0, 0x10, ALL, PRODUCT, cmd, ...pack(data)]; return Uint8Array.from([0xf0, ...b, xor(b), 0xf7]); };
const isOurs = (b) => b?.length > 8 && b[0] === 0xf0 && !b[1] && !b[2] && b[3] === 0x10 && (b[5] === PRODUCT || (b[5] === 0x7f && b[6] === 2 && unpack(Array.from(b.slice(7, -2)))[2] === PRODUCT)) && b[b.length - 1] === 0xf7; // the unit answers "who are you" to everybody (7F 7F)
const chars = (t, n = P.NAME_ROOM) => [...Array.from(String(t).padEnd(n).slice(0, n), (c) => c.charCodeAt(0) & 127), 0], string = (a, i) => { const e = a.indexOf(0, i); return e < 0 ? null : [String.fromCharCode(...a.slice(i, e)), e + 1]; };
const number = (v) => (v < 128 ? [v] : v < 256 ? [0x81, v] : [0x82, v >> 8 & 255, v & 255]);
const KINDS = { 1: 'askWho', 2: 'who', 7: 'askAmps', 8: 'amps', 9: 'askGlobals', 0x0a: 'globals', 0x12: 'askNames', 0x13: 'names', 0x20: 'askPreset', 0x21: 'start', 0x22: 'end', 0x24: 'values', 0x26: 'links', 0x28: 'table', 0x29: 'askModel', 0x2a: 'model', 0x2c: 'value', 0x2d: 'load', 0x2e: 'copy', 0x7e: 'yes', 0x7f: 'no' };
/** {what, ...}: see KINDS; 'broken' for a wrong checksum or length, 'other' for a command that the editor does not use. */
export function parse(raw) {
  if (!isOurs(raw)) return null; const cmd = raw[6], what = KINDS[cmd], body = Array.from(raw.slice(1, -2)), broken = { what: 'broken', cmd }; if (xor(body) !== raw[raw.length - 2]) return broken; if (!what) return { what: 'other', cmd }; const a = unpack(body.slice(6)), need = (n) => a.length >= n;
  switch (what) {
    case 'who': return need(3) ? { what, product: a[2] } : broken;
    case 'askPreset': case 'load': return need(3) ? { what, bank: a[1], n: a[2] } : broken; case 'askNames': return need(2) ? { what, bank: a[1] } : broken; case 'askModel': return need(5) ? { what, bank: a[1], n: a[2], place: a[4] } : broken;
    case 'names': { const list = []; for (let i = 2, s; list.length < a[1]; i = s[1]) { s = string(a, i); if (!s) return broken; list.push(s[0]); } return { what, list }; }
    case 'amps': { const out = { what, amps: [], cabs: [] }; let i = 3; for (let k = 0; k < a[2]; k++) { const list = a[i] === 0x3c ? out.amps : out.cabs, count = a[i + 2]; i += 3; for (let j = 0; j < count; j++) { const s = string(a, i + 1); if (!s) return broken; list[a[i]] = s[0].trim(); i = s[1]; } } return out; }
    case 'start': { const s = need(4) ? string(a, 3) : null; return s ? { what, bank: a[1], n: a[2], name: s[0].trimEnd() } : broken; }
    case 'values': case 'links': return need(4) ? { what, bank: a[1], n: a[2], a } : broken; case 'table': return { what };
    case 'model': return need(8) ? { what, bank: a[1], n: a[2], cls: a[3], place: a[4], data: a.slice(5) } : broken;
    case 'value': { if (!need(5)) return broken; let i = 4, v = a[i++]; if (v > 127) { const k = v & 127; v = 0; for (let j = 0; j < k; j++) v = v * 256 + (a[i++] ?? 0); } return { what, at: a[2], p: a[3], v }; }
    case 'copy': { const s = need(6) ? string(a, 5) : null; return s ? { what, bank: a[1], n: a[2], toBank: a[3], to: a[4], name: s[0].trimEnd() } : broken; }
    case 'globals': return a.length === G_SIZE ? { what, a } : broken; default: return { what };
  }
}
const valueMessage = (at, p, v) => msg(0x2c, 2, 0, at, p, ...number(v), 0), linksMessage = (d) => msg(0x26, 2, EDIT, 0, ...P.linkBytes(d)), complete = (d) => range(4).every((n) => P.model(d, n));
/** The messages of a preset for a place, in the order of the unit's own dump. Its table 28h stays out: the unit makes it itself. */
const presetMessages = (bank, i, d) => [msg(0x21, 1, bank, i, ...chars(P.nameOf(d)), 0, 0, 0), msg(0x24, 2, bank, i, ...P.blockBytes(d)), ...P.BLOCKS.flatMap((b) => { const a = b.model === undefined ? null : P.model(d, b.model); return a ? [msg(0x2a, 1, bank, i, b.cls, b.at, ...a)] : []; }), msg(0x26, 2, bank, i, ...P.linkBytes(d)), msg(0x22, 1)];
const TYPES = P.BLOCKS.filter(P.typed);
/** A preset whose amp and cabinet data the editor does not have (a new or translated one), for what plays: value by value. The unit loads each model when its type is chosen; it then sets its own values and
 * changes the channel, so the values and the channel follow. Warp (6.4) follows the amp warp (6.2). A message with all values (24h) does not do here: without the amp data the unit takes amp number 99.
 * The first message stops the pedal and the LFOs of the preset before: they would go on moving values. */
const live = (d) => [linksMessage(range(8).reduce((x, n) => P.setLink(x, n, 255, 0, 0, 0) ?? x, Uint8Array.from(d))), ...TYPES.map((b) => valueMessage(b.at, 0, P.typeOf(d, b))), ...P.BLOCKS.flatMap((b) => (b.kinds[P.typeOf(d, b)]?.[2] ?? []).filter(([p]) => b.at !== 6 || p === 2 || p === 3).map(([p]) => valueMessage(b.at, p, P.get(d, b.at, p)))), linksMessage(d), valueMessage(6, 1, P.get(d, 6, 1))];
/** Stores what plays, with the values that the pedal and the LFOs gave it. Eight characters: a longer text stays in the text buffer of the unit, and the presets stored after it lose their amp numbers. */
const copyMessage = (i, name) => msg(0x2e, 1, EDIT, 0, USER, i, ...chars(name, P.NAME), 0);
/** What plays: heard, not stored. */
const whole = (d) => (complete(d) ? presetMessages(EDIT, 0, d) : live(d));
const storeMessages = (i, d) => (complete(d) ? presetMessages(USER, i, d) : [...whole(d), copyMessage(i, P.nameOf(d))]);
/** A copy with every value in its range. */
const tidied = (d) => { const x = Uint8Array.from(d); P.repair(x); return x; };
const loadMessage = (b, i) => msg(0x2d, 1, b, i, 0), modelMessages = (i, d) => [[AMP, 0x3c, 7, 0], [CAB, 0x3d, 8, 1]].flatMap(([bank, cls, place, n]) => { const a = P.model(d, n, P.PAIR); return a ? [msg(0x2a, 1, bank, i, cls, place, ...a)] : []; });
const pairName = (d) => P.modelName(d, 0, P.PAIR) || P.modelName(d, 1, P.PAIR) || P.pairText(d), slotName = (b, i) => (b === FACTORY ? `F${i + 1}` : String(i + 1));

/** Puts the parts of a preset together. */
class Parts {
  constructor(name) { this.d = P.init(name); this.seen = new Set(); this.bad = false; }
  add(m) { if (m.what === 'values') { const s = P.readBlocks(this.d, m.a, 3); if (s) this.seen.add('values'); else this.bad = true; } else if (m.what === 'links') { if (P.readLinks(this.d, m.a, 3)) this.seen.add('links'); else this.bad = true; } else if (m.what === 'model' && m.place >= 7 && m.place <= 10) { if (P.setModel(this.d, m.place - 7, m.data)) this.seen.add(`model${m.place}`); else this.bad = true; } }
  get ok() { return !this.bad && this.seen.has('values') && this.seen.has('links'); }
}

// ------------------------------------------------------------------ reading
const same = (api) => { if (api?.g) session.g = api.g; const l = api?.ctx?.loaded; if (l !== undefined && l !== session.loaded) { Object.assign(session, { loaded: l, known: false, undo: [], flow: null }); P.session.amps = []; P.session.cabs = []; } };
const NO_ANSWER = `No answer. Connect MIDI In and MIDI Out of the ${MODEL}, and leave its Utility and Store pages.`, pause = (ms) => wait(session.pause ?? ms);
async function once(api, message, good, timeout) { const r = await api.g.client.request(message, { match: (_m, raw) => !!good(parse(raw)), timeout }); return parse(r.raw ?? r); }
async function meet(api) { same(api); if (session.known) return; for (let k = 0; k < 2; k++) { try { await once(api, msg(1, 1, 0x7f, 0x7f), (m) => m?.what === 'who' && m.product === PRODUCT, 1500); session.known = true; return; } catch (err) { if (err?.cancelled) throw err; if (k) throw new Error(NO_ANSWER, { cause: err }); } } }
async function ask(api, message, good, timeout = 2500) { await meet(api); for (let k = 0; ; k++) { try { return await once(api, message, good, timeout); } catch (err) { if (err?.cancelled) throw err; if (err?.refused) throw new Error(`The ${MODEL} did not accept the request.`, { cause: err }); if (k) throw new Error(NO_ANSWER, { cause: err }); } } }
/** A preset, stored or what plays. The sound does not change. */
async function readPlace(api, bank, n) {
  await meet(api); for (let k = 0; ; k++) {
    let parts = null, name = ''; const good = (raw) => { const m = parse(raw); if (!m) return false; if (m.what === 'start' && m.bank === bank && m.n === n) { parts = new Parts(m.name); name = m.name; return false; } if (parts && m.what === 'end') return true; if (parts) { parts.add(m); if (m.what === 'broken') parts.bad = true; } return false; };
    try { await api.g.client.request(msg(0x20, 1, bank, n, 11), { match: (_m, raw) => good(raw), timeout: 6000 }); if (parts.ok && complete(parts.d)) return P.setName(parts.d, name); throw new Error('a part is missing'); } catch (err) { if (err?.cancelled) throw err; if (k) throw new Error(parts ? `The preset did not arrive complete. Get it again.` : NO_ANSWER, { cause: err }); }
  }
}
const readEdit = (api) => readPlace(api, EDIT, 0), readNames = async (api, bank) => (await ask(api, msg(0x12, 1, bank), (m) => m?.what === 'names')).list;
async function readAmpNames(api) { const m = await ask(api, msg(7, 1), (x) => x?.what === 'amps'); P.session.amps = Object.assign(m.amps, { known: true }); P.session.cabs = Object.assign(m.cabs, { known: true }); return m; }
async function readAmp(api, i) {
  const names = await readAmpNames(api), d = new Uint8Array(P.PAIR_SIZE); let n = 0;
  for (const [bank, cls, place, k, list] of [[AMP, 0x3c, 7, 0, names.amps], [CAB, 0x3d, 8, 1, names.cabs]]) if (list[i] !== undefined) { const m = await ask(api, msg(0x29, 1, bank, i, cls, place), (x) => x?.what === 'model' && x.bank === bank && x.n === i && x.cls === cls); if (P.setModel(d, k, m.data, P.PAIR)) n++; }
  if (!n) throw Object.assign(new Error(`User amp ${i + 1} is empty. The Amp Save button of the unit makes one.`), { empty: true }); return d;
}
async function sendAll(api, msgs) { for (const m of msgs) { await api.g.client.send(m); await pause(gapAfter(m)); } }
async function load(api, b, i) { await meet(api); await sendAll(api, [loadMessage(b, i)]); return readEdit(api); }

// ------------------------------------------------------------------ the settings of the unit: read only, because the unit takes them only inside a full dump
const G_SIZE = 266, G_BANKS = 8, G_MAP = 138, OUTS = ['Mono', 'Stereo', 'Guitar left, recorder right', 'Mono, guitar only', 'Stereo, guitar only'], SYSTEMS = ['Direct', 'Input of a 1x12 combo', 'Effect return of a 1x12 combo', 'Input of a 2x12 combo', 'Effect return of a 2x12 combo', 'Input of a 4x12 amp', 'Effect return of a 4x12 amp'], pairs = (l) => l.map((t, i) => [i, t]);
const only = (offset, key, label, group, help, more) => ({ key, label, group, offset, readOnly: true, help, get: (d) => d[offset], ...more }), onOff = { options: [[0, 'Off'], [1, 'On']], control: 'list' };
const mapText = (v) => (v < USERS ? `User ${v + 1}` : `Factory ${v - USERS + 1}`), bankText = (d, i) => { const o = G_BANKS + 9 * i; return String.fromCharCode(...d.slice(o, o + 8)).replace(/\0.*/s, '').trim(); };
const globalParams = [
  only(127, 'analog', 'Analog output', 'Outputs', 'ANLG OUT on the unit', { options: pairs(OUTS), control: 'list' }), only(128, 'target', 'Amplifier', 'Outputs', 'TARG SYS on the unit: what the unit is connected to', { options: pairs(SYSTEMS), control: 'list' }), only(130, 'digital', 'Digital output', 'Outputs', 'DIGI OUT on the unit', { options: pairs(['Guitar and recorder', 'Dry guitar', 'Guitar', 'Recorder']), control: 'list' }), only(129, 'digitalLevel', 'Digital level', 'Outputs', 'DIGI LVL on the unit', { min: 0, max: 255, format: (v) => String(v + 1) }),
  only(4, 'volumePedal', 'Volume pedal update', 'Pedal', 'VOLUMPDL on the unit. On: a new preset keeps the volume of the pedal', onOff), only(133, 'channel', 'MIDI channel', 'MIDI', 'MIDICHNL on the unit, for program changes and controllers', { options: [...range(16).map((i) => [i, String(i + 1)]), [16, 'All'], [17, 'Off']], control: 'list' }), only(134, 'merge', 'MIDI merge', 'MIDI', 'MIDIMRGE on the unit. On: MIDI In goes on to MIDI Out', onOff),
  ...range(13).map((i) => only(G_BANKS + 9 * i, `bank${i}`, `Bank ${i + 1}`, 'User banks', `Name of the bank with the user presets ${5 * i + 1} to ${5 * i + 5}`, { control: 'list', options: [[0, '']], get: () => 0, dynamic: (d) => ({ options: [[0, bankText(d, i) || '(no name)']] }) })),
  ...range(128).map((i) => only(G_MAP + i, `map${i}`, `Program ${i + 1}`, 'Program changes', 'The preset that this program change loads', { control: 'list', options: range(130).map((v) => [v, mapText(v)]) })),
];
const initGlobals = () => { const d = new Uint8Array(G_SIZE); d[0] = 1; d[1] = 3; d[4] = 1; d[5] = 16; d[127] = 1; range(13).forEach((i) => { `BANK ${i + 1}`.padEnd(8).split('').forEach((c, k) => { d[G_BANKS + 9 * i + k] = c.charCodeAt(0); }); }); range(128).forEach((i) => { d[G_MAP + i] = i; }); return d; };
const readGlobals = async (api) => Uint8Array.from((await ask(api, msg(9, 1), (m) => m?.what === 'globals')).a);

// ------------------------------------------------------------------ storing, the copy, Put back
/** A preset sent value by value (see live) begins at message k: the type of each block that has one. */
const inOrder = (msgs, k) => TYPES.every((b, i) => { const m = msgs[k + i] && parse(msgs[k + i]); return m?.what === 'value' && m.at === b.at && m.p === 0; });
/** What messages change for good: {users: Map place -> preset, amps: Set of places}; edit: what plays then. */
function writes(msgs) {
  const users = new Map(), amps = new Map(); let edit = null, open = null;
  for (const [k, raw] of msgs.entries()) {
    const m = parse(raw); if (!m) continue;
    if (m.what === 'start') open = { bank: m.bank === BULK ? USER : m.bank, n: m.n, parts: new Parts(m.name) }; else if (m.what === 'end' && open) { const d = P.setName(open.parts.d, open.parts.d && P.nameOf(open.parts.d)); if (open.parts.ok) { P.repair(d); if (open.bank === EDIT) edit = d; else if (open.bank === USER) users.set(open.n, d); } open = null; }
    else if (m.what === 'model' && (m.bank === AMP || m.bank === CAB)) { const d = amps.get(m.n) ?? new Uint8Array(P.PAIR_SIZE); if (P.setModel(d, m.bank - AMP, m.data, P.PAIR)) amps.set(m.n, d); } else if (open && ['values', 'links', 'model'].includes(m.what)) open.parts.add(m);
    else if (m.what === 'value' && m.at === 1 && m.p === 0 && !open && inOrder(msgs, k)) { edit = P.init(); P.setType(edit, P.BLOCKS[0], m.v); } else if (m.what === 'load') edit = null; else if (m.what === 'copy' && m.bank === EDIT && m.toBank === USER) { if (edit && m.name) P.setName(edit, m.name); users.set(m.to, edit && Uint8Array.from(edit)); } else if (m.what === 'links' && m.bank === EDIT && edit) P.readLinks(edit, m.a, 3); else if (m.what === 'value' && edit) { const b = P.BLOCKS.find((q) => q.at === m.at); if (b && m.p === 0) { if (P.typeOf(edit, b) !== m.v) P.setType(edit, b, m.v); } else P.put(edit, m.at, m.p, m.v); }
  } return { users, amps, edit };
}
const textFor = (w) => [w.users.size === 1 ? `user preset ${slotName(USER, [...w.users.keys()][0])}` : w.users.size ? `${w.users.size} user presets` : '', w.amps.size === 1 ? `user amp ${[...w.amps.keys()][0] + 1}` : w.amps.size ? `${w.amps.size} user amps` : ''].filter(Boolean).join(' and ');
async function beforeWrite(api, msgs) {
  same(api); const w = writes(msgs), undo = []; if (!w.users.size && !w.amps.size) return true;
  for (const i of w.users.keys()) undo.push(...storeMessages(i, await readPlace(api, USER, i))); for (const i of w.amps.keys()) { try { undo.push(...modelMessages(i, await readAmp(api, i))); } catch (err) { if (!err?.empty) throw err; } } if (w.edit) undo.push(...whole(await readEdit(api)));
  if (undo.length && api.g.host?.library?.put) { await api.g.host.library.put({ device: api.g.entry.id, name: `Before a store: ${textFor(w)}`, bytes: flat(undo), kind: 'sysex', notes: `${MODEL}, ${new Date().toLocaleString()}: what a store replaced. Send it to put it back.` }); api.g.emit?.('library'); }
  if (undo.length) { session.undo.push(undo); if (session.undo.length > 20) session.undo.shift(); } return true;
}
/** Read back what went out: the user presets, the user amps, else what plays. */
async function afterSend(api, msgs) {
  same(api); const w = writes(msgs), lost = [], unread = [], tryIt = async (what, f) => { try { await f(); } catch (err) { if (err?.cancelled) throw err; unread.push(what); } };
  for (const [i, d] of w.users) if (d) { const what = `User preset ${slotName(USER, i)}`; await tryIt(what, async () => { if (P.differences(await readPlace(api, USER, i), d, !complete(d)).length) lost.push(what); }); if (unread.length > 2) break; }
  for (const [i, d] of w.amps) { const what = `User amp ${i + 1}`; await tryIt(what, async () => { const now = await readAmp(api, i); if ([0, 1].some((n) => { const a = P.model(d, n, P.PAIR); return a && !equal(a, P.model(now, n, P.PAIR)); })) lost.push(what); }); }
  if (!w.users.size && w.edit) await tryIt('What plays', async () => { lost.push(...P.differences(await readEdit(api), w.edit, true).filter((t) => t !== 'Name' || complete(w.edit))); }); return { lost, unread };
}
const putBack = {
  label: 'Put back', title: 'Undo the last store: write what it replaced', available: () => session.undo.length > 0,
  run: async (api) => {
    const last = session.undo.at(-1); if (!last || !(await api.confirm('Put back', `Write back what the last store replaced: ${textFor(writes(last))}?`, 'Put back'))) return false;
    await sendAll(api, last); session.undo.splice(session.undo.indexOf(last), 1); const r = await afterSend(api, last), bad = [...r.lost, ...r.unread]; if (bad.length) api.toast(`Not put back: ${bad.join(', ')}.`, 'warn', 10000); else api.toast('The last store is undone.', 'good'); api.g.emit?.('refresh'); return true;
  },
};

// ------------------------------------------------------------------ following the unit
let timer = null;
/** The unit loaded a preset, or set values together with a type: read what plays. */
function readAgain(ms = 500) { const g = session.g; if (!g?.client || !g.setObjectData) return; clearTimeout(timer); timer = setTimeout(async () => { try { if (g.connected !== false) g.setObjectData('preset', await readEdit({ g, ctx: g.ctx })); } catch { /* the page keeps what it has; Get from device reads again */ } }, session.pause ?? ms); }
function followed(raw, d) { const m = parse(raw); if (m?.what === 'load') { readAgain(); return null; } if (m?.what !== 'value') return null; if (m.p === 0) { readAgain(); return null; } if (P.slotOf(d, m.at, m.p) < 1) return null; const x = Uint8Array.from(d); P.put(x, m.at, m.p, m.v); return equal(x, d) ? null : x; }

// ------------------------------------------------------------------ pages
const NARROW = ['Pickup', 'Amp channel', 'Green cabinet', 'Red cabinet', 'Volume'], count = (b) => (b === USER || b === FACTORY ? USERS : 0);
const presetObject = {
  key: 'preset', page: 'Preset', icon: '◆', label: 'Preset', size: P.SIZE, init: () => P.init(), params: P.params, cols: 4, autoLoad: true, name: P.nameOf, setName: P.setName, category: () => 'none', patchKinds: ['effect'], toCommon: P.toCommon, fromCommon: P.fromCommon,
  nameField: { length: P.NAME, get: P.nameOf, set: P.setName, help: `The display shows ${P.NAME} characters. The name goes to the unit with Send or Store` }, layout: P.GROUPS.map((group) => ({ group, ...(NARROW.includes(group) ? {} : { wide: true }) })),
  note: 'Changes play at once and are not stored. Store keeps them. The recorder and the drum machine have no MIDI messages.',
  fetch: async (api) => { await meet(api); if (!P.session.amps.known) { try { await readAmpNames(api); } catch (err) { if (err?.cancelled) throw err; } } return readEdit(api); }, toSyx: (d) => flat(presetMessages(EDIT, 0, tidied(d))), fromSyx: (msgs) => { const w = writes(msgs); return w.edit ?? [...w.users.values()].find(Boolean) ?? null; },
  sendParam: (p, _v, d) => { if (p.link !== undefined) return Object.assign([linksMessage(d)], { sendKey: 'links' }); if (p.p === 0) readAgain(); return Object.assign([valueMessage(p.block, p.p, p.get(d))], { sendKey: `p:${p.key}` }); }, receive: followed,
  sendAll: { label: 'Send', title: 'Send the whole preset: heard, not stored', memory: false, build: (d) => whole(tidied(d)) }, actions: [putBack],
  slots: {
    label: 'Presets', banks: [[FACTORY, 'Factory'], [USER, 'User']], count, autoNames: [USER, FACTORY], slotLabel: slotName, name: P.nameOf, writable: (b) => b === USER, scanNote: 'The sound does not change.', note: (b) => (b === USER ? 'Edit opens a preset here and plays it.' : 'Edit opens a preset here and plays it. Factory presets cannot be replaced.'),
    fetch: load, play: async (api, b, i) => { const d = await load(api, b, i); api.g.setObjectData?.('preset', d); }, fetchName: async (api, b, i) => (await readNames(api, b))[i]?.trim() ?? '', scanBank: async (api, b, onName) => { (await readNames(api, b)).slice(0, USERS).forEach((t, i) => onName(i, t.trim())); },
    store: (b, i, _ctx, d) => { if (b !== USER) throw new Error('The factory presets cannot be replaced.'); return storeMessages(i, tidied(d)); }, stored: async (api, b, i, d) => b === USER && !P.differences(await readPlace(api, b, i), d, !complete(d)).length,
    storeQuestion: (b, i, ctx, d) => { const was = String(ctx?.names?.preset?.get?.(`${b}:${i}`) || '').trim(); return `Store "${P.nameOf(d)}" as user preset ${slotName(b, i)}? It replaces ${was ? `"${was}"` : 'what is there'}.`; },
  },
};
const ampObject = {
  key: 'amp', mainlib: false, page: 'User amps', icon: '▣', label: 'User amp', size: P.PAIR_SIZE, init: () => new Uint8Array(P.PAIR_SIZE), params: [], cols: 2, name: pairName, setName: (d, t) => { P.renameModel(d, 0, t, P.PAIR); return P.renameModel(d, 1, t, P.PAIR); },
  nameField: { length: P.NAME, get: pairName, set: (d, t) => ampObject.setName(d, t), help: 'The amp and its cabinet get this name. It goes to the unit with Store' }, note: 'An amp with its cabinet, made with Amp Save on the unit. Here you copy, rename and keep them.', layout: [], actions: [putBack],
  fetch: async (api) => { const m = await readAmpNames(api), i = range(AMPS).find((n) => m.amps[n] !== undefined || m.cabs[n] !== undefined); if (i === undefined) throw new Error('The unit has no user amps. Its Amp Save button makes one.'); return readAmp(api, i); }, toSyx: (d) => flat(modelMessages(0, d)), fromSyx: (msgs) => [...writes(msgs).amps.values()][0] ?? null,
  slots: {
    label: 'User amps', banks: [[AMP, 'User amps']], count: () => AMPS, autoNames: [AMP], slotLabel: (_b, i) => String(i + 1), name: pairName, writable: () => true, scanNote: 'The sound does not change.', fetch: (api, _b, i) => readAmp(api, i), fetchName: async (api, _b, i) => { const m = await readAmpNames(api); return m.amps[i] ?? m.cabs[i] ?? ''; }, scanBank: async (api, _b, onName) => { const m = await readAmpNames(api); range(AMPS).forEach((i) => onName(i, m.amps[i] ?? m.cabs[i] ?? '')); },
    store: (_b, i, _ctx, d) => { const l = modelMessages(i, d); if (!l.length) throw new Error('There is no amp here yet. Open one first.'); return l; }, stored: async (api, _b, i, d) => { const now = await readAmp(api, i); return [0, 1].every((n) => { const a = P.model(d, n, P.PAIR); return !a || equal(a, P.model(now, n, P.PAIR)); }); }, storeQuestion: (_b, i, ctx, d) => { const was = String(ctx?.names?.amp?.get?.(`${AMP}:${i}`) || '').trim(); return `Store "${pairName(d)}" as user amp ${i + 1}? ${was ? `It replaces "${was}". ` : ''}Presets that use this user amp then sound different.`; },
  },
};
const settingsObject = { key: 'settings', mainlib: false, readOnly: true, page: 'Settings', icon: '⚙', label: 'Settings', size: G_SIZE, init: initGlobals, params: globalParams, cols: 4, autoLoad: true, layout: ['Outputs', 'Pedal', 'MIDI', 'User banks', 'Program changes'].map((group) => ({ group, wide: ['User banks', 'Program changes'].includes(group) })), note: 'Only to look at. Change them with the Utility button of the unit.', fetch: readGlobals };

// ------------------------------------------------------------------ files
const bankName = (b, i) => (b === EDIT ? 'what plays' : b === AMP ? `user amp ${i + 1}` : b === CAB ? `cabinet of user amp ${i + 1}` : `${b === FACTORY ? 'factory' : 'user'} preset ${slotName(b, i)}`);
function describe(raw) {
  const m = parse(raw); if (!m) return null; const at = m.bank === undefined ? '' : bankName(m.bank, m.n);
  const t = { askWho: 'request: who are you', who: 'it is there', askAmps: 'request: names of the user amps', amps: 'names of the user amps', askGlobals: 'request: settings', globals: 'settings', askNames: 'request: names', names: `${m.list?.length} names`, askPreset: `request: ${at}`, start: `${at}: ${m.name}`, end: 'end of a preset', values: `values of ${at}`, links: `pedal and LFOs of ${at}`, table: 'table of a preset', askModel: `request: ${at}`, model: m.bank === AMP || m.bank === CAB ? at : `amp data of ${at}`, load: `load ${at}`, copy: `copy ${at} to ${bankName(m.toBank, m.to)}`, yes: 'accepted', no: 'not accepted', other: `other command ${m.cmd?.toString(16)}`, broken: 'damaged message' }[m.what];
  return `${MODEL}: ${m.what === 'value' ? `${P.BLOCKS.some((b) => b.at === m.at) ? P.labelOf(P.init(), m.at, m.p) : `value ${m.p} of block ${m.at}`} = ${m.v}` : t}`;
}
function libraryItems(msgs) {
  const items = []; let group = null; const mine = (raws) => writes(raws.map((x) => (parse(x)?.what === 'start' ? msg(0x21, 1, EDIT, 0, ...chars(group.name), 0, 0, 0) : x))).edit;
  msgs.forEach((raw, i) => {
    const m = parse(raw), bytes = Uint8Array.from(raw), loose = { key: `x${i}`, label: describe(raw) || 'Other message', name: '', object: null, msgs: [bytes] };
    if (m?.what === 'start') { group = { key: `p${i}`, label: m.bank === EDIT ? 'What plays' : m.bank === FACTORY ? `Factory ${m.n + 1}` : `User ${m.n + 1}`, name: m.name.trim(), object: 'preset', data: null, msgs: [bytes], done: false }; items.push(group); return; }
    if (group && !group.done && ['values', 'links', 'table', 'end'].includes(m?.what)) { group.msgs.push(bytes); if (m.what === 'end') { group.done = true; group.data = mine(group.msgs); } return; }
    if (m?.what === 'model' && (m.bank === AMP || m.bank === CAB)) { let g = items.find((x) => x.object === 'amp' && x.n === m.n); if (!g) { g = { key: `a${i}`, label: `User amp ${m.n + 1}`, object: 'amp', n: m.n, data: null, msgs: [] }; items.push(g); } g.msgs.push(bytes); g.data = writes(g.msgs).amps.get(m.n); g.name = g.data ? pairName(g.data) : ''; return; }
    if (group && !group.done && m?.what === 'model') { group.msgs.push(bytes); return; } if (group?.done && (m?.what === 'value' || (m?.what === 'links' && m.bank === EDIT))) { group.msgs.push(bytes); group.data = mine(group.msgs); return; }
    if (group?.done && m?.what === 'copy' && m.bank === EDIT) { group.msgs.push(bytes); group.label = `User ${m.to + 1}`; group.name = m.name.trim() || group.name; group.data = mine(group.msgs.slice(0, -1)); group = null; return; }
    group = null; if (m?.what === 'globals') { items.push({ ...loose, label: 'Settings', object: 'settings', data: Uint8Array.from(m.a) }); return; } items.push(loose);
  }); return items.map(({ n, done, ...x }) => (x.data ? x : { ...x, object: null }));
}
/** The whole list once more: a preset without amp and cabinet data takes the other way, parts without their preset stay out. */
function tidySend(msgs) {
  const out = []; let group = null;
  for (const raw of msgs) {
    const m = parse(raw), part = ['values', 'links', 'table', 'end'].includes(m?.what) || (m?.what === 'model' && m.bank !== AMP && m.bank !== CAB);
    if (m?.what === 'start') { group = { bank: m.bank, n: m.n, parts: new Parts(m.name), msgs: [raw] }; continue; } if (!part) { if (m) group = null; out.push(raw); continue; } if (!group) continue;
    group.msgs.push(raw); if (m.what !== 'end') { group.parts.add(m); continue; } const { bank, n, parts } = group; if (parts.ok) { const d = tidied(parts.d); out.push(...(complete(d) ? group.msgs : bank === EDIT ? live(d) : storeMessages(n, d))); } group = null;
  } return out;
}
/** The unit answers each of these messages. */
const awaitOnSend = (raw) => (['start', 'values', 'links', 'model', 'end', 'value', 'load', 'copy'].includes(parse(raw)?.what) ? { answer: (r) => ['yes', 'no'].includes(parse(r)?.what), ok: (r) => parse(r)?.what === 'yes', timeout: 6000 } : null);
const sendQuestion = (msgs) => { const t = textFor(writes(msgs)); return t ? { title: 'Store', ok: 'Send', text: `This replaces ${t}.`, more: 'The editor reads what is replaced first and keeps it in the Branch Library.' } : null; };
/** The highest value that every type of the block takes: a single value from a file comes without its type. */
const always = (at, p) => { const b = P.BLOCKS.find((x) => x.at === at); if (!b) return -1; if (p === 0) return b.kinds.length > 1 ? b.kinds.length - 1 : -1; const l = b.kinds.map((k) => k[2].find((x) => x[0] === p)).filter(Boolean).map((x) => P.limits(x[2])[1]); return l.length ? Math.min(...l) : -1; };
/** What never goes to the unit from a file. Only what the editor itself sends passes: other commands restart the unit, start its loader or rewrite all presets. */
function skipOnSend(raw) {
  if (raw?.[0] === 0xff) return 'a reset message'; const m = parse(raw); if (!m) return raw?.[0] === 0xf0 && raw[3] === 0x10 && !raw[1] && !raw[2] ? 'message(s) of another DigiTech unit' : null; if (m.what === 'broken') return 'message(s) that are damaged';
  const user = (n) => n < USERS, target = (b, n) => (b === EDIT && n === 0) || ((b === USER || b === BULK) && user(n)); if (m.what === 'end') return null; if (['start', 'values', 'links'].includes(m.what)) { if (!target(m.bank, m.n)) return 'preset(s) for a place that cannot be written'; if (m.what === 'start') return null; const d = P.init(); return (m.what === 'values' ? P.readBlocks(d, m.a, 3) : P.readLinks(d, m.a, 3)) ? null : 'message(s) that are damaged'; }
  if (m.what === 'model') { const amp = m.bank === AMP || m.bank === CAB, n = amp ? m.bank - AMP : m.place - 7; if (amp ? m.n >= AMPS || m.place !== 7 + n || m.cls !== 0x3c + n : !target(m.bank, m.n) || n < 0 || n > 3 || m.cls !== (n % 2 ? 0x3d : 0x3c)) return 'amp data for a place that cannot be written'; return P.setModel(new Uint8Array(P.SIZE), n, m.data) ? null : 'message(s) that are damaged'; }
  if (m.what === 'value') return m.v >= 0 && m.v <= always(m.at, m.p) ? null : 'single value(s) that could stop the unit'; if (m.what === 'load') return (m.bank === FACTORY || m.bank === USER) && user(m.n) ? null : 'load message(s) for another place'; if (m.what === 'copy') return m.bank === EDIT && m.n === 0 && m.toBank === USER && user(m.to) ? null : 'copy message(s) to or from another place';
  if (m.what === 'table') return 'table(s) that the unit makes itself'; if (m.what === 'globals') return 'the settings, which the unit takes only in a full dump'; if (/^ask/.test(m.what) || ['who', 'amps', 'names', 'yes', 'no'].includes(m.what)) return 'request(s) and answers'; return m.cmd >= 0x0b && m.cmd <= 0x11 ? 'the frame of a full dump, which can restart the unit' : 'command(s) that can restart the unit or start its loader';
}
/** For every receiver, dumps of the whole memory as single presets, and all values in the range of the unit. */
function rewriteOnSend(raw) {
  const m = parse(raw); if (!m || skipOnSend(raw)) return null; const bank = m.bank === BULK ? USER : m.bank; let out = null;
  if (m.what === 'start') { session.flow = null; out = msg(0x21, 1, bank, m.n, ...chars(m.name.replace(/[^ -~]/g, ' ')), 0, 0, 0); } else if (m.what === 'values') { const d = P.init(), seen = P.readBlocks(d, m.a, 3); P.repair(d); session.flow = d; out = msg(0x24, 2, bank, m.n, ...P.blockBytes(d, seen)); } else if (m.what === 'links') { const d = Uint8Array.from(session.flow ?? P.init()); P.readLinks(d, m.a, 3); P.repair(d); out = msg(0x26, 2, bank, m.n, ...P.linkBytes(d)); }
  else if (m.what === 'model') out = msg(0x2a, 1, bank, m.n, m.cls, m.place, ...m.data); else if (m.what === 'copy') out = copyMessage(m.to, m.name); else { out = Uint8Array.from(raw); out[4] = ALL; out[out.length - 2] = xor(Array.from(out.slice(1, -2))); } return equal(out, raw) ? null : [out];
}
const dumpSpec = (g) => { const api = { g, get ctx() { return g.ctx; }, toast() {} }; return {
  text: `The ${USERS} user presets, the user amps, the settings and what plays. It takes about two minutes.`, name: 'Everything', what: 'the user presets, the user amps and the settings', notes: `${MODEL}: the ${USERS} user presets, the user amps and what played. Send it to put them back. The settings are in it to look at: the unit takes them only from its panel.`,
  plan: async () => { const names = await readAmpNames(api), list = range(AMPS).filter((i) => names.amps[i] !== undefined || names.cabs[i] !== undefined); return [...list.map((i) => ({ label: `User amp ${i + 1}`, read: async () => flat(modelMessages(i, await readAmp(api, i))) })), ...range(USERS).map((i) => ({ label: `User ${i + 1}`, read: async () => { const d = await readPlace(api, USER, i); g.setSlotName?.('preset', USER, i, P.nameOf(d)); return flat(storeMessages(i, d)); } })), { label: 'Settings', read: async () => { const d = await readGlobals(api); g.setObjectData?.('settings', d); return msg(0x0a, ...d); } }, { label: 'What plays', read: async () => flat(whole(await readEdit(api))) }]; },
}; };
/** Pauses in ms after a message: what the OS needs in the emulator, and more for its memory chip after a store. */
function gapAfter(b) { const m = b[0] === 0xf0 ? parse(b) : null; return m ? { start: 90, values: 220, links: 60, model: m.bank === AMP || m.bank === CAB ? 900 : 100, end: 1200, copy: 1500, load: 500, value: m.p === 0 ? 300 : m.at === 4 ? 100 : m.at === 13 ? 120 : 60 }[m.what] ?? 4 : 0; }

// ------------------------------------------------------------------ simulator
const DEMO = ['CLEANCHR', 'TWEEDY', 'BRITLEAD', 'PLEXIROK', 'JAZZBOX', 'METALHED', 'SURFTREM', 'OCTAFUZZ', 'WHAMMO', 'ACOUSTIC'], demoModel = (n, t) => { const k = n % 2 ? 256 : 587; return [0, 0, ...Array.from(t.toUpperCase().slice(0, 8).padEnd(8), (c) => c.charCodeAt(0)), 0, k >> 8, k & 255, ...range(k).map((i) => (i * 7 + t.length * (n + 1)) & 255)]; };
/** The model that belongs to the type in use, as the unit loads it. */
const fillModels = (d, users = []) => { for (const b of P.BLOCKS) if (b.model !== undefined && !P.model(d, b.model)) { const t = P.typeOf(d, b), u = t - (b.cls === 0x3c ? 20 : 16), mine = u >= 0 && u < AMPS ? users[u] && P.model(users[u], b.model % 2, P.PAIR) : null; P.setModel(d, b.model, mine ?? demoModel(b.model, u >= 0 ? 'DIRECT' : b.kinds[t][0])); } return d; };
const demo = (i) => { const pick = (n) => (i >> n & 1) || n === i % 6; return fillModels(P.init(`${DEMO[i % 10].slice(0, i < 10 ? 8 : 7)}${i >= 10 ? Math.floor(i / 10) : ''}`, { green: 1 + i % 19, greenCab: 1 + i % 15, red: 1 + (i * 7) % 19, redCab: 1 + (i * 3) % 15, ...(pick(0) ? { fx: i % 13 } : {}), ...(pick(1) ? { delay: i % 5 } : {}), ...(pick(2) ? { reverb: i % 10 } : {}), ...(pick(3) ? { dist: i % 10 } : {}), ...(pick(4) ? { comp: 0 } : {}), ...(i % 5 === 3 ? { wham: i % 4 } : {}), '6.1': i % 3, '7.1': 20 + i, '9.1': 60 })); };
const demoAmp = (t) => { const d = new Uint8Array(P.PAIR_SIZE); P.setModel(d, 0, demoModel(0, t), P.PAIR); P.setModel(d, 1, demoModel(1, t), P.PAIR); return d; };
export function simulate() {
  const st = { factory: range(USERS).map((i) => demo(i)), user: range(USERS).map((i) => demo((i + 5) % USERS)), amps: [demoAmp('MY TWIN'), undefined, demoAmp('BIG LEAD')], globals: initGlobals(), edit: null, open: null }; st.edit = Uint8Array.from(st.user[0]);
  const answer = (cmd, ...a) => { const r = Uint8Array.from(msg(cmd, ...a)); r[4] = 0; r[r.length - 2] = xor(Array.from(r.slice(1, -2))); return r; }, yes = (cmd) => [answer(0x7e, 1, cmd, 0)], no = (cmd, why = 6) => [answer(0x7f, 1, cmd, why)], bank = (b) => ({ [FACTORY]: st.factory, [USER]: st.user, [EDIT]: [st.edit] })[b];
  const names = (n, cls) => { const l = st.amps.map((d, i) => [i, d && P.modelName(d, n, P.PAIR)]).filter(([, t]) => t); return [cls, AMPS, l.length, ...l.flatMap(([i, t]) => [i, ...chars(t, 8)])]; };
  return { state: st, turn(at, p, v) { P.put(st.edit, at, p, v); return answer(0x2c, 2, 0, at, p, ...number(v), 0); }, foot(b, i) { st.edit = Uint8Array.from(bank(b)[i]); return answer(0x2d, 1, b, i, 0); }, handle(raw) {
    const m = parse(raw), cmd = raw?.[6]; if (!m || m.what === 'broken') return [];
    switch (m.what) {
      case 'askWho': { const r = Uint8Array.from(answer(2, 1, 0, PRODUCT)); r[4] = 0x7f; r[5] = 0x7f; r[r.length - 2] = xor(Array.from(r.slice(1, -2))); return [r]; } case 'askNames': return bank(m.bank) ? [answer(0x13, 1, USERS, ...bank(m.bank).flatMap((d) => chars(P.nameOf(d))))] : no(cmd); case 'askGlobals': return [answer(0x0a, ...st.globals)]; case 'askAmps': return [answer(8, 2, 0x32, 2, ...names(0, 0x3c), ...names(1, 0x3d))];
      case 'askPreset': { const d = bank(m.bank)?.[m.n]; if (!d) return no(cmd); return presetMessages(m.bank, m.n, d).map((x) => answer(x[6], ...unpack(Array.from(x.slice(7, -2))))); } case 'askModel': { const k = m.bank - AMP, a = st.amps[m.n] && P.model(st.amps[m.n], k, P.PAIR); return a ? [answer(0x2a, 1, m.bank, m.n, 0x3c + k, 7 + k, ...a)] : no(cmd); }
      case 'start': st.open = { bank: m.bank, n: m.n, name: m.name, d: Uint8Array.from(bank(m.bank)?.[m.n] ?? st.edit), parts: new Parts(m.name) }; return yes(cmd); case 'values': case 'links': case 'model': if (m.bank === AMP || m.bank === CAB) { st.amps[m.n] ??= new Uint8Array(P.PAIR_SIZE); P.setModel(st.amps[m.n], m.bank - AMP, m.data, P.PAIR); return yes(cmd); } if (st.open) { const o = st.open; if (m.what === 'values') P.readBlocks(o.d, m.a, 3); else if (m.what === 'links') P.readLinks(o.d, m.a, 3); else P.setModel(o.d, m.place - 7, m.data); } else if (m.what === 'links' && m.bank === EDIT) P.readLinks(st.edit, m.a, 3); return yes(cmd);
      case 'end': { const o = st.open; st.open = null; if (!o) return no(cmd); P.setName(o.d, o.name); if (o.bank === EDIT) st.edit = o.d; else if (o.bank === USER) st.user[o.n] = o.d; return yes(cmd); }
      case 'value': { const b = P.BLOCKS.find((x) => x.at === m.at); if (!b) return no(cmd); if (m.p === 0) { P.setType(st.edit, b, m.v); fillModels(st.edit, st.amps); } else P.put(st.edit, m.at, m.p, m.v); return yes(cmd); } case 'load': { const d = m.bank < EDIT && bank(m.bank)?.[m.n]; if (!d) return no(cmd); st.edit = Uint8Array.from(d); return yes(cmd); } case 'copy': if (m.bank !== EDIT || m.toBank !== USER || m.to >= USERS) return no(cmd); st.user[m.to] = P.setName(Uint8Array.from(st.edit), m.name); return yes(cmd); default: return [];
    }
  } };
}

export const def = {
  sysex: { manufacturer: [0, 0, 0x10], model: PRODUCT, deviceIdDefault: ALL }, identity: false, deviceId: false, keyboard: false, minGap: 2, gapAfter, describe, isOwn: (b) => isOurs(b), isRequest: (b) => /^ask/.test(parse(b)?.what ?? ''), recognise: (raw) => ['start', 'values', 'links', 'model', 'end', 'copy', 'value', 'globals', 'table'].includes(parse(raw)?.what), refusal: (raw) => (parse(raw)?.what === 'no' ? `the ${MODEL} did not accept the message` : null),
  objects: [presetObject, ampObject, settingsObject], simulate, completeDump: (g) => partsDump(g, dumpSpec(g)), missingParts: (g, entry) => partsDump(g, dumpSpec(g), entry), completeDumpTitle: 'Read the user presets, the user amps and the settings and save them in the Branch Library', skipOnSend, rewriteOnSend, tidySend, awaitOnSend, libraryItems, sendQuestion, beforeWrite, afterSend,
  unitSetup: [{ name: 'MIDI cables', value: 'MIDI In and MIDI Out both connected', where: 'On the back of the unit', need: 'reading and storing.', required: true }, { name: 'MIDI merge', value: 'Off', where: 'Utility button, then the Drums button until MIDIMRGE shows', need: 'answers without an echo.' }],
  credits: { text: 'The gdigi project published notes on the messages of the later GNX4. They helped to name the messages of this unit; no code was copied. Thanks to its authors.', link: 'gdigi', href: 'https://github.com/desowin/gdigi' },
  coverage: `Edits every effect, both amps, the pedal, the LFOs and the footswitch, stores the ${USERS} user presets with a copy of what they replace, and copies user amps. The settings are only shown: the unit takes them only from its panel. Its recorder, drum machine and memory card have no MIDI messages.`,
  midiNotes: [
    'SysEx F0 00 00 10 <receiver> 5A <command> <packed data> <checksum> F7. Receiver 7E: every unit. The checksum is the XOR of all bytes after F0. Before every seven data bytes comes a byte with their top bits, the first byte in bit 6. The first data byte is the version of the message.',
    '20 01 <bank> <place> 0B: ask for a preset. Banks: 0 factory, 1 user, 2 what plays (place 0). The answer: 21 (name), 24 (values), four 2A (amps and cabinets), 26 (pedal, LFOs, footswitch), 22 (end). The same messages write a user preset or what plays.',
    '2C 02 00 <block> <number> <value> 00: one setting. 2D 01 <bank> <place> 00: loads a preset. 12: names of a bank. 07: names of the user amps. 29, 2A: one user amp. 09: settings.', 'Program changes load presets by the map of the unit (Settings page). Controllers change most settings: list on page 74 of the manual.',
    'The editor never sends 05, 71, 72 (restart, loader), 0A to 11 (full dump) or 70 to 76 (service).',
  ],
};
export default def;
export const _test = { session, msg, live, complete, tidySend, tidied, parse, whole, storeMessages, presetMessages, loadMessage, valueMessage, linksMessage, modelMessages, readPlace, readEdit, readAmp, readGlobals, writes, putBack, dumpSpec, gapAfter, demo, demoAmp, slotName, pairName, always, AMP, CAB };
