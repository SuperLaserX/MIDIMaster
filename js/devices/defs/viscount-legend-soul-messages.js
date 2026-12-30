// Viscount Legend Soul family: the messages of its editor port, from its own program (1.07); see docs/devices/viscount-legend-soul.md.
import { range, UNITS, SIZE, NAME, PROGRAMS, P, LIVE, FX, RV, RO, VC, OM, PB, SETTINGS_SIZE, KEYS, clean, isClean, nameOf, setName, programParams, initPreset, initReverb, initFx, initRotary, initVc, initOrgan, fxCount, VC_IDS, ORGAN_IDS, real, putReal, reverbAllows, rotaryAllows, fxAllows, vcAllows, organAllows, settingAllows, settingAt, isOrder } from './viscount-legend-soul-params.js';

const H = [0xf0, 0x31, 0x1e], END = 0xf7, u8 = (a) => Uint8Array.from(a);
export const msg = (...b) => u8([...H, ...b, END]), flat = (msgs) => u8(msgs.flatMap((m) => Array.from(m)));
const cmd = (op, a = 0, b = 0, c = 0, v = 0) => msg(op, a, b, c, v);
export const isOurs = (b) => b?.length > 8 && H.every((v, i) => b[i] === v) && b[b.length - 1] === END && Array.prototype.every.call(b.slice(1, -1), (v) => v < 128);
const w = new DataView(new ArrayBuffer(4));
const five = (v) => { w.setFloat32(0, v); const n = w.getUint32(0); return [n & 127, n >>> 7 & 127, n >>> 14 & 127, n >>> 21 & 127, n >>> 28]; }, floatOf = (b) => { w.setUint32(0, (b[0] | b[1] << 7 | b[2] << 14 | b[3] << 21 | b[4] << 28) >>> 0); return w.getFloat32(0); };

// ------------------------------------------------------------------ what the editor asks and says
export const OPEN = cmd(1, 0, 0, 0, 127);
export const ASK = {
  program: () => cmd(0x0c), load: (n) => cmd(0x0c, 0, n, 0, 1), name: (n) => cmd(0x0d, 0, n, 0, 1), settings: () => cmd(0x10), bars: (g, m, n) => cmd(0x12, m, n, 0, g), barsName: (g, m, n) => cmd(0x15, m, n, 0, g),
  reverb: (c) => cmd(0x1b, 0, c), vc: (c) => cmd(0x22, 0, c), fx: (k, c) => cmd(0x29, k, c), rotary: (c) => cmd(0x30, 0, c), organ: (m) => cmd(0x34, 0, m), names: { reverb: () => cmd(0x19), vc: () => cmd(0x20), rotary: () => cmd(0x2e), fx: (k) => cmd(0x27, k) },
};
export const live = (at, v) => cmd(0x0a, 0, at, 0, v), organMessages = (t, m) => [live(P.type, t), live(P.model, m)], setting = (n, v) => cmd(0x0f, 0, n, 0, v), KEEP_SETTINGS = cmd(0x11);
export const editMessage = (d, n = 0) => msg(0x0b, 0, n, ...clean(d)), programMessages = (n, d) => { if (!(n >= 0 && n < PROGRAMS)) throw new Error('No such program.'); return [editMessage(d, n), cmd(0x0e, 0, n)]; };
const letters = (d, at) => { const t = nameOf(d, at); return range(NAME).map((i) => (i < t.length ? t.charCodeAt(i) : 0)); }, named = (op, a, b, d, at) => msg(op, a, b, ...letters(d, at));
/** The unit writes a drawbar preset into the set of the organ that plays, so that one is chosen first. */
export function presetMessages(d) { const g = d[0] >> 1, m = d[0] & 1, n = d[1]; return [...organMessages(g > 1 ? 2 : g, g === 3 ? 1 : 0), msg(0x13, m, n, ...d.slice(PB, PB + 9)), named(0x16, m, n, d, 2), cmd(0x14, m, n), cmd(0x17, m, n)]; }
export const one = {
  reverb: (d, i) => cmd(0x1d, d[0], i, 0, d[RV.head + i]), rotary: (d, i) => cmd(0x32, d[0], i, 0, d[RO.head + i]), fx: (d, i) => msg(0x2b, d[0], d[1], i, d[FX.head + i]), vc: (d, i) => msg(0x24, d[0], i, ...five(real(VC, d, i))), organ: (d, i) => msg(0x35, d[0], i, ...five(real(OM, d, i))),
};
/** Everything of a custom preset, and the command that keeps it. */
export const custom = {
  reverb: (d) => [...range(RV.n).map((i) => one.reverb(d, i)), named(0x3b, 0, d[0], d, 1), cmd(0x1e, 0, d[0])], vc: (d) => [...VC_IDS.map((i) => one.vc(d, i)), named(0x3c, 0, d[0], d, 1), cmd(0x25, 0, d[0])],
  fx: (d) => [...range(fxCount(d[0])).map((i) => one.fx(d, i)), named(0x3a, d[0], d[1], d, 2), cmd(0x2c, d[0], d[1])], rotary: (d) => [...range(RO.n).map((i) => one.rotary(d, i)), named(0x3d, 0, d[0], d, 1), cmd(0x33, 0, d[0])], organ: (d) => [...ORGAN_IDS.map((i) => one.organ(d, i)), cmd(0x36, 0, d[0])],
};
export const nameMessage = { reverb: (d) => named(0x3b, 0, d[0], d, 1), vc: (d) => named(0x3c, 0, d[0], d, 1), fx: (d) => named(0x3a, d[0], d[1], d, 2), rotary: (d) => named(0x3d, 0, d[0], d, 1) };
/** Which preset of a program is this custom one. */
export const choose = { reverb: (d) => [live(P.reverb, d[0])], vc: (d) => [live(P.vc, d[0])], fx: (d) => [live(P.fxKind, d[0]), live(P.fx, d[1])], rotary: (d) => [live(P.rotary, d[0])] };
export const contactMessage = (d, m, key) => msg(0x41, m, key, ...d.slice(9 * (m * KEYS + key), 9 * (m * KEYS + key) + 9)), KEEP_CONTACTS = cmd(0x42), contactMessages = (d) => [...[0, 1].flatMap((m) => range(KEYS).map((k) => contactMessage(d, m, k))), KEEP_CONTACTS];

// ------------------------------------------------------------------ what comes in
const text = (a) => { const e = a.indexOf(0); return String.fromCharCode(...(e < 0 ? a : a.slice(0, e))).replace(/[^ -~]/g, '').trim(); }, floats = (a, n) => range(n).map((i) => floatOf(a.slice(5 * i, 5 * i + 5)));
const LISTS = { 0x19: 'reverb', 0x20: 'vc', 0x2e: 'rotary' }, NAMED = { 0x3a: 'fx', 0x3b: 'reverb', 0x3c: 'vc', 0x3d: 'rotary' }, STORES = { 0x1e: 'reverb', 0x25: 'vc', 0x33: 'rotary', 0x36: 'organ' }, REQUESTS = new Set([0x0c, 0x0d, 0x10, 0x12, 0x15, 0x19, 0x1b, 0x20, 0x22, 0x27, 0x29, 0x2e, 0x30, 0x34]);
/** {what, ...} of a message of the unit or of the editor; "other" is everything that the editor does not use. */
export function parse(raw) {
  if (!isOurs(raw)) return null; const op = raw[3], a = raw[4], b = raw[5], x = Array.from(raw.slice(6, -1)), n = raw.length, short = n === 9, v = raw[7];
  if (op === 1 && short) return { what: 'open', on: v > 0 }; if (op === 2 && n === 11 && a === 4 && b === 0x41) return { what: 'hello', type: raw[6], version: `${raw[7]}.${String(raw[8]).padStart(2, '0')}` };
  if (op === 9 && n === 13) return { what: 'effect', kind: raw[7], fx: raw[8], amount: raw[9], rate: raw[10], flag: raw[11] };
  if (op === 0x0a && short && !a) return { what: 'live', at: b, v }; if (op === 0x0b && n === 7 + SIZE) return { what: 'program', n: b, data: u8(x) }; if (op === 0x0e && short) return { what: 'store', kind: 'program', n: b };
  if (op === 0x0d && n === 27) return { what: 'name', of: 'program', n: b, text: text(x) }; if (op === 0x0f && short && !a) return { what: 'setting', n: b, v }; if (op === 0x10 && n === 7 + SETTINGS_SIZE) return { what: 'settings', data: u8(x) }; if (op === 0x11 && short) return { what: 'store', kind: 'settings' };
  if (op === 0x12 && n === 16) return { what: 'bars', bank: a * 2 + (b & 3), n: b >> 2, data: x }; if (op === 0x15 && n === 27) return { what: 'barsName', bank: a * 2 + (b & 3), n: b >> 2, chars: x };
  if (op === 0x13 && n === 16) return { what: 'setBars', m: a, n: b, data: x }; if (op === 0x16 && n === 27) return { what: 'setBarsName', m: a, n: b, chars: x }; if ((op === 0x14 || op === 0x17) && short) return { what: 'store', kind: op === 0x14 ? 'bars' : 'barsName', m: a, n: b };
  if (op === 0x1b && n === 7 + RV.bytes) return { what: 'block', of: 'reverb', c: b, data: x }; if (op === 0x30 && n === 7 + RO.bytes) return { what: 'block', of: 'rotary', c: b, data: x }; if (op === 0x29 && n === 7 + FX.bytes) return { what: 'block', of: 'fx', k: a, c: b, data: x };
  if (op === 0x22 && n === 7 + 5 * VC.n) return { what: 'block', of: 'vc', c: b, data: floats(x, VC.n) }; if (op === 0x34 && n === 7 + 5 * OM.n) return { what: 'block', of: 'organ', c: b, data: floats(x, OM.n) };
  if (op === 0x1d && short) return { what: 'one', of: 'reverb', c: a, i: b, v }; if (op === 0x32 && short) return { what: 'one', of: 'rotary', c: a, i: b, v }; if (op === 0x2b && short) return { what: 'one', of: 'fx', k: a, c: b, i: raw[6], v }; if ((op === 0x24 || op === 0x35) && n === 12) return { what: 'one', of: op === 0x24 ? 'vc' : 'organ', c: a, i: b, v: floatOf(x) };
  if (NAMED[op] && n === 27) return { what: 'customName', of: NAMED[op], k: op === 0x3a ? a : 0, c: b, chars: x }; if (op === 0x2c && short) return { what: 'store', kind: 'fx', k: a, c: b }; if (STORES[op] && short) return { what: 'store', kind: STORES[op], c: b };
  if (LISTS[op] && n === 27) return { what: 'listName', of: LISTS[op], n: b, text: text(x) }; if (op === 0x27 && n === 27) return { what: 'listName', of: `fx${a}`, n: b, text: text(x) }; if (op === 0 && short) return { what: 'end', of: raw[6], count: v };
  if (op === 0x41 && n === 16) return { what: 'contact', m: a, key: b, data: x }; if (op === 0x42 && short) return { what: 'store', kind: 'contacts' }; if (REQUESTS.has(op) && short) return { what: 'ask', op, a, b, load: op === 0x0c && v > 0 }; return { what: 'other', op };
}

// ------------------------------------------------------------------ what never goes out
const DAMAGED = 'values that the unit does not have', LISTED = new Map(programParams(UNITS['soul-273']).filter((p) => p.options && LIVE.has(p.at) && p.at !== P.fx).map((p) => [p.at, p.options.map(([v]) => v)])), chars = (a) => a.every((v) => v === 0 || v >= 32);
/** Why a message is not for this unit, or null. The unit takes most numbers without a check, so the editor looks at each. */
export function refused(raw) {
  if (raw?.[0] !== 0xf0) return null; if (raw[1] === 0x7e) return raw.length === 6 && raw[3] === 6 && raw[4] === 1 ? null : 'file transfer messages'; if (raw[1] === 0x7d) return 'messages between the parts of the unit'; if (raw[1] !== 0x31) return null;
  const m = parse(raw), bad = (ok) => (ok ? null : DAMAGED); if (!m) return 'messages that the editor never sends';
  switch (m.what) {
    case 'open': case 'settings': case 'bars': case 'barsName': case 'block': case 'listName': return m.what === 'open' ? null : 'answers of the unit';
    case 'ask': return bad(m.op === 0x0c || m.op === 0x0d ? m.b < PROGRAMS : m.op === 0x27 ? m.a < 6 : m.op === 0x29 ? m.a < 6 && m.b < 2 : m.op === 0x12 || m.op === 0x15 ? m.a < 2 && m.b < 9 && raw[7] < 4 : m.op === 0x34 ? m.b < 6 : m.b < 2);
    case 'program': return bad(m.n < PROGRAMS && isClean(m.data)); case 'live': return bad(m.at === P.type ? m.v < 3 : m.at === P.model ? m.v < 6 : m.at === P.fx ? m.v < 16 : LIVE.has(m.at) && (LISTED.get(m.at)?.includes(m.v) ?? true)); case 'setting': return bad(settingAllows(m.n, m.v));
    case 'setBars': return bad(m.m < 2 && m.n < 9); case 'setBarsName': return bad(m.m < 2 && m.n < 9 && chars(m.chars)); case 'customName': return bad(m.k < 6 && m.c < 2 && chars(m.chars)); case 'contact': return bad(m.m < 2 && m.key < KEYS && isOrder(m.data));
    case 'one': return bad(m.of === 'organ' ? m.c < 6 && organAllows(m.i, m.v) : m.c < 2 && (m.of === 'reverb' ? reverbAllows(m.i, m.v) : m.of === 'rotary' ? rotaryAllows(m.i, m.v) : m.of === 'vc' ? vcAllows(m.i, m.v) : m.k < 6 && fxAllows[m.k](m.i, m.v)));
    case 'store': return bad(m.kind === 'program' ? m.n < PROGRAMS : m.kind === 'bars' || m.kind === 'barsName' ? m.m < 2 && m.n < 9 : m.kind === 'organ' ? m.c < 6 : m.kind === 'fx' ? m.k < 6 && m.c < 2 : m.c === undefined || m.c < 2);
    default: return 'messages that the editor never sends';
  }
}

// ------------------------------------------------------------------ messages of a file or a store as things: {kind, id, data, stored}
const START = { reverb: (m) => initReverb(m.c), vc: (m) => initVc(m.c), fx: (m) => initFx(m.k, m.c), rotary: (m) => initRotary(m.c), organ: (m) => initOrgan(m.c) }, HEAD = { reverb: RV.head, fx: FX.head, rotary: RO.head }, LENGTH = { reverb: RV.n, rotary: RO.n };
export const need = { reverb: () => LENGTH.reverb, rotary: () => LENGTH.rotary, fx: (d) => fxCount(d[0]), vc: () => VC_IDS.length, organ: () => ORGAN_IDS.length };
export const idOf = (kind, d, n) => (kind === 'program' ? `program:${n}` : kind === 'preset' ? `preset:${d[0]}:${d[1]}` : kind === 'fx' ? `fx:${d[0]}:${d[1]}` : kind === 'settings' || kind === 'contacts' ? kind : `${kind}:${d[0]}`);
export function putBlock(d, m) { if (m.of === 'vc' || m.of === 'organ') m.data.forEach((v, i) => putReal(m.of === 'vc' ? VC : OM, d, i, v)); else d.set(m.data.slice(0, d.length - HEAD[m.of]), HEAD[m.of]); return d; }
export const startOf = (m) => START[m.of](m);
export function things(msgs) {
  const out = new Map(), rest = []; let bank = 0, last = null; const at = (id, make) => { if (!out.has(id)) out.set(id, { ...make(), id, seen: new Set() }); return out.get(id); };
  const preset = (b, n) => at(`preset:${b}:${n}`, () => ({ kind: 'preset', data: initPreset(b, n) })), part = (m) => { const d = startOf(m); return at(idOf(m.of, d), () => ({ kind: m.of, data: d })); };
  for (const raw of msgs) {
    const m = parse(raw), mark = (t, k) => t.seen.add(k); if (!m) { rest.push(raw); continue; }
    if (m.what === 'program') { last = { kind: 'program', id: 'program:edit', n: m.n, data: clean(m.data), seen: new Set(['all']) }; out.set('program:edit', last); } else if (m.what === 'store' && m.kind === 'program') { if (last) { out.delete('program:edit'); out.set(`program:${m.n}`, { ...last, id: `program:${m.n}`, n: m.n, stored: true }); } }
    else if (m.what === 'live' && m.at === P.type) bank = m.v === 2 ? 2 : m.v; else if (m.what === 'live' && m.at === P.model) { if (bank > 1) bank = 2 + (m.v & 1); }
    else if (m.what === 'setBars' || m.what === 'bars') { const t = preset(m.what === 'bars' ? m.bank : bank * 2 + m.m, m.n); t.data.set(m.data, PB); mark(t, 'bars'); } else if (m.what === 'setBarsName' || m.what === 'barsName') { const t = preset(m.what === 'barsName' ? m.bank : bank * 2 + m.m, m.n); setName(t.data, text(m.chars), 2); mark(t, 'name'); }
    else if (m.what === 'block' && m.c < (m.of === 'organ' ? 6 : 2)) { const t = part(m); putBlock(t.data, m); t.seen.add('all'); } else if (m.what === 'customName' && m.c < 2 && m.k < 6) { const t = part(m); setName(t.data, text(m.chars), m.of === 'fx' ? 2 : 1); mark(t, 'name'); }
    else if (m.what === 'one' && !refused(raw)) { const t = part(m); if (m.of === 'vc' || m.of === 'organ') putReal(m.of === 'vc' ? VC : OM, t.data, m.i, m.v); else t.data[HEAD[m.of] + m.i] = m.v; mark(t, m.i); }
    else if (m.what === 'settings' || m.what === 'setting') { const t = at('settings', () => ({ kind: 'settings', data: new Uint8Array(SETTINGS_SIZE).fill(255) })); if (m.what === 'settings') { t.data.set(m.data); mark(t, 'all'); } else { const i = settingAt(m.n); if (i >= 0) { t.data[i] = m.v; mark(t, m.n); } } }
    else if (m.what === 'contact' && isOrder(m.data) && m.m < 2 && m.key < KEYS) { const t = at('contacts', () => ({ kind: 'contacts', data: u8(range(2 * KEYS).flatMap(() => range(9))) })); t.data.set(m.data, 9 * (m.m * KEYS + m.key)); mark(t, m.m * KEYS + m.key); } else if (m.what === 'other') rest.push(raw);
  }
  return { things: [...out.values()], rest };
}
export const whole = (t) => t.seen.has('all') || (t.kind === 'preset' ? t.seen.has('bars') : t.kind === 'settings' || t.kind === 'contacts' ? t.seen.size > 0 : [...t.seen].filter((x) => x !== 'name').length >= need[t.kind](t.data));
