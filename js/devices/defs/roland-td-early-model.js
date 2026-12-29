// Early Roland V-Drums and drum modules (TD-10, TD-6, TD-5): what their messages have in common. Built from their owner's manuals alone
// (docs/devices/roland-td-10.md, roland-td-6.md, roland-td-5.md); nothing ran in an emulator or on hardware. No DOM.
//
//   F0 41 <device> <model> <11 request | 12 data> <address, 4 bytes> <size, 4 bytes | data> <sum> F7
//
// Every setting has an address and is kept in the unit's memory at once: there is no edit buffer. An object is the bytes of its address blocks in their order.
//   const M = tdModel({ name, model: [bytes], objects })
//     objects  { key: { count, word, blocks: (n) => [[address (3 bytes), bytes]...], runs: [[first, bytes]...] } }   runs: bytes the unit takes only together,
//              from their first one (a name, a value of four half bytes, the steps of a chain)
//     bulk     (key, n) -> [address (4 bytes), size (4 bytes)] | null   the request for a whole object; the answers may have the address with 40h added
//     alias    { first address byte: the one it stands for }   the same data at a second address (the HPD-15 sends whole objects from there)
import { writeParam } from '../../core/model/memmap.js';

export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const options = (text, first = 0) => text.split('|').map((t, i) => [first + i, t]);
export const ONOFF = options('OFF|ON');
const plus = (v) => (v > 0 ? `+${v}` : String(v));
/** A setting whose middle value c is shown as 0. */
export const centre = (min, max, c, more) => ({ min, max, format: (v) => plus(v - c), parse: (t) => Math.round(Number(t)) + c, ...more });
export const from1 = (n) => ({ options: upTo(n).map((i) => [i, String(i + 1)]) });
export const tenths = (min, max, unit) => ({ min, max, format: (v) => `${(v / 10).toFixed(1)}${unit}`, parse: (t) => Math.round(parseFloat(t) * 10) });
export const one = (key, label, offset, group, section, more) => ({ key, label, offset, group, section, ...more });
const NOTE = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
export const noteText = (v) => `${v} (${NOTE[v % 12]}${Math.floor(v / 12) - 1})`;
export const NOTES = upTo(128).map((v) => [v, noteText(v)]);
export const CHANNELS = [...upTo(16).map((i) => [i, `CH ${i + 1}`]), [16, 'OFF']];
/** A value of four half bytes; signed: negative ones in two's complement. */
export const wide = (d, at) => (d[at] << 12) | (d[at + 1] << 8) | (d[at + 2] << 4) | d[at + 3];
export const putWide = (d, at, v) => { for (let i = 0; i < 4; i++) d[at + i] = (v >> (12 - 4 * i)) & 15; };
export const signed = (d, at) => { const v = wide(d, at); return v > 0x7fff ? v - 0x10000 : v; };
export const MASTER_TUNE = { nibbles: 4, min: 0, max: 509, format: (v) => `${((4153 + v) / 10).toFixed(1)}Hz`, parse: (t) => Math.round(parseFloat(t) * 10) - 4153 };

/** The settings of a trigger input that these units share, by the byte of the first of them; types with their own list. */
export const triggerRows = (crosstalk) => [
  ['Sensitivity', from1(16)], ['Threshold', { options: upTo(16).map((v) => [v, String(v)]), help: 'Softer hits are ignored' }],
  ['Velocity curve', { options: options('LINEAR|EXP1|EXP2|LOG1|LOG2|SPLINE|LOUD1|LOUD2') }],
  ['Scan time', { ...tenths(0, 40, 'ms'), help: 'How long the signal is measured' }],
  ['Retrigger cancel', { ...from1(16), help: 'Against a second note while the head still moves' }],
  ['Mask time', { options: upTo(17).map((v) => [v, `${4 * v}ms`]), help: 'No second hit in this time' }],
  ['Crosstalk cancel', { options: options(crosstalk), help: 'Against notes from a hit on another pad of the same stand' }],
];

/**
 * The instrument lists of a unit: INSTS, their names; GROUPS, [[label, its first instrument]...]; OFF, the number of OFF or null.
 * voice(...): group (only in the editor) and instrument of a sound, stored as four half bytes.
 */
export function instruments(INSTS, GROUPS, OFF = null) {
  const total = INSTS.length, name = (n) => (n === OFF ? 'OFF' : INSTS[n] ?? '?').replace(/\s+/g, ' '), text = (n) => (n === OFF ? 'OFF' : `${n + 1} ${name(n)}`);
  const groupOf = (n) => (n === OFF ? GROUPS.length : GROUPS.findLastIndex(([, first]) => first <= n));
  const lists = [...GROUPS.map(([, first], g) => upTo((GROUPS[g + 1]?.[1] ?? total) - first).map((i) => [first + i, text(first + i)])), ...(OFF === null ? [] : [[[OFF, 'OFF']]])];
  const labels = [...GROUPS.map(([t], i) => [i, t]), ...(OFF === null ? [] : [[GROUPS.length, 'OFF']])];
  /** allowed(d) -> (instrument) => bool: what this place can play (default: everything); set(d, n): stores it. */
  const voice = (key, at, group, section, { set = (d, n) => putWide(d, at, n), get = (d) => wide(d, at), allowed = null, max = OFF ?? total - 1, size = 4, ...more } = {}) => {
    const fits = (d) => { const ok = allowed?.(d); return ok ? lists.map((l) => l.filter(([n]) => ok(n))) : lists; };
    return [
      one(`${key}.group`, 'Group', at, group, section, { size, options: labels, get: (d) => groupOf(get(d)), set: (d, g) => { if (groupOf(get(d)) !== g) { const first = fits(d)[g]?.[0]; if (first) set(d, first[0]); } }, relayout: true, role: 'filter', help: 'The kind of instrument. Another one starts with its first instrument', dynamic: (d) => (allowed ? { options: labels.filter(([g]) => fits(d)[g].length) } : {}), ...more }),
      one(`${key}.0`, 'Instrument', at, group, section, { ...(size === 4 ? { nibbles: 4 } : {}), size, min: 0, max, format: text, control: 'list', get, set, relayout: true, dynamic: (d) => ({ options: fits(d)[groupOf(get(d))] ?? [] }), ...more }),
    ];
  };
  return { name, text, groupOf, lists, labels, voice, first: Object.fromEntries(GROUPS), names: INSTS.map((_, n) => name(n)) };
}

export function tdModel({ name, model, objects, bulk = () => null, alias = {} }) {
  const HEAD = 3 + model.length, sum = (body) => (128 - (body.reduce((a, v) => a + v, 0) & 127)) & 127;
  const message = (dev, cmd, body) => Uint8Array.from([0xf0, 0x41, dev, ...model, cmd, ...body, sum(body), 0xf7]);
  const O = {};
  for (const [key, o] of Object.entries(objects)) {
    const blocks = (n) => { let at = 0; return o.blocks(n).map(([a, len]) => { const b = [a, at, len]; at += len; return b; }); };
    const size = o.blocks(0).reduce((s, [, len]) => s + len, 0), run = new Map();
    for (const [first, len] of o.runs ?? []) for (let i = 0; i < len; i++) run.set(first + i, [first, len]);
    O[key] = { ...o, blocks, size, run: (at) => run.get(at) ?? [at, 1] };
  }
  const place = new Map();
  for (const [key, o] of Object.entries(O)) for (const n of upTo(o.count)) for (const [a, at, len] of o.blocks(n)) place.set(a.join(), { key, n, at, len });

  const size4 = (n) => [0, 0, n >> 7, n & 127];
  const ask = (dev, address, n) => message(dev, 0x11, [...address, ...size4(n)]);
  /** The requests for an object, block by block; only: the first bytes of the blocks still missing. */
  const requests = (dev, key, n, only = null) => O[key].blocks(n).filter(([, at]) => !only || only.has(at)).map(([a, , len]) => ask(dev, [...a, 0], len));
  const bulkRequest = (dev, key, n) => { const b = bulk(key, n); return b && message(dev, 0x11, b.flat()); };
  const messages = (key, n, d, dev) => O[key].blocks(n).map(([a, at, len]) => message(dev, 0x12, [...a, 0, ...d.subarray(at, at + len)]));
  /** The messages that make object n of the unit from `was` into `d`: one for each block, from its first to its last setting that differs. */
  function changes(key, n, was, d, dev) {
    const o = O[key], out = [];
    for (const [a, from, len] of o.blocks(n)) {
      const diff = upTo(len).filter((i) => was[from + i] !== d[from + i]); if (!diff.length) continue;
      const lo = o.run(from + diff[0])[0], [z, w] = o.run(from + diff.at(-1));
      out.push(message(dev, 0x12, [...a, lo - from, ...d.subarray(lo, z + w)]));
    }
    return out;
  }
  const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw.length > HEAD && model.every((v, i) => raw[3 + i] === v) && (raw[HEAD] === 0x11 || raw[HEAD] === 0x12);
  const isRequest = (raw) => isOwn(raw) && raw[HEAD] === 0x11;
  /** Address and data of a whole data message, else null. */
  function bodyOf(raw) {
    if (!isOwn(raw) || raw[HEAD] !== 0x12 || raw.length < HEAD + 7 || raw[raw.length - 1] !== 0xf7) return null;
    const body = Uint8Array.from(raw).subarray(HEAD + 1, raw.length - 2);
    return body.every((v) => v < 128) && sum(body) === raw[raw.length - 2] ? body : null;
  }
  const placeOf = (a, b, c) => place.get([alias[a] ?? a, b, c].join()) ?? (a >= 0x40 && a < 0x50 ? place.get([a - 0x40, b, c].join()) : null) ?? null;
  /** What a data message holds: { key, n, at, data }; null: another message, or a damaged one. */
  function parse(raw) {
    const b = bodyOf(raw), p = b && placeOf(b[0], b[1], b[2]);
    return p && b[3] + b.length - 4 <= p.len ? { key: p.key, n: p.n, at: p.at + b[3], data: b.slice(4) } : null;
  }
  /** The objects in a list of messages: a Map 'key n' -> { key, n, data, has, whole }. */
  function gather(msgs) {
    const out = new Map();
    for (const m of msgs ?? []) {
      const p = parse(Uint8Array.from(m.raw ?? m)); if (!p) continue;
      const id = `${p.key} ${p.n}`, o = out.get(id) ?? { key: p.key, n: p.n, data: new Uint8Array(O[p.key].size), has: new Set() };
      o.data.set(p.data, p.at); p.data.forEach((_, i) => o.has.add(p.at + i)); o.whole = o.has.size === O[p.key].size; out.set(id, o);
    }
    return out;
  }
  /** First bytes of the blocks of an object that did not come whole. */
  const missing = (key, n, o) => new Set(O[key].blocks(n).filter(([, at, len]) => upTo(len).some((i) => !o?.has.has(at + i))).map(([, at]) => at));
  return { name, model, HEAD, objects: O, message, ask, requests, bulkRequest, messages, changes, isOwn, isRequest, bodyOf, parse, gather, missing };
}

/** The bytes of parameters that are wider than one: runs for tdModel. */
export const wideRuns = (params) => [...new Map(params.filter((p) => p.nibbles > 1).map((p) => [p.offset, [p.offset, p.nibbles]])).values()];
export const nameText = (at, length) => ({
  get: (d) => String.fromCharCode(...d.subarray(at, at + length)).trimEnd(),
  put: (d, text) => { for (let i = 0; i < length; i++) { const c = String(text).charCodeAt(i); d[at + i] = c >= 32 && c < 127 ? c : 32; } return d; },
});
/** Sets parameters by their keys: [[key, value]...]. */
export function put(d, params, list) { for (const [key, v] of list) writeParam(d, params.find((p) => p.key === key), v); return d; }
