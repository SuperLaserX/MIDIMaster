// Boss RV-70 digital stereo reverb (1994): from its MIDI Implementation (version 1.02) and owner's manual (fromDocs, docs/devices/boss-rv70.md).
//
//   F0 41 0n 69 11 <address 3> <size 3> cs F7    request (n: MIDI channel less one)
//   F0 41 0n 69 12 <address 3> <data> cs F7      data, both ways. Every number goes as nibbles, low one first
//   00 04 00 + 2 a program: a whole program (212 nibbles: algorithm, 0, 35 pairs of number and value), closed by 04 00 00 00
//   20 00 00: the program that plays, read one pair a message; 20 02 00: one pair to it; 20 03 00: its algorithm; 20 10 00: go to a program (not sent: see the notes)
//   00 00 00 / 10 00 00: system, as a block / one setting
//
// Data here: byte 0 the algorithm, then two bytes (signed, high first) for each of the 49 setting numbers.

import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { storeKeeper } from './store-keeper.js';
import { programList } from '../generic/program-list.js';
import { range, clamp, msOf, secondsOf } from './boss-me-multi.js';

const ID = 'boss-rv70', UNIT = 'Boss RV-70', MODEL = 0x69, PROGRAMS = 199, COUNT = 49, SIZE = 1 + 2 * COUNT, PAIRS = 35, WIRE = 2 + 6 * PAIRS;
export const ALGOS = ['Room 1', 'Room 2', 'Room 3', 'Hall 1', 'Hall 2', 'Garage', 'Non-linear', 'Room series', 'Hall series', 'Room parallel', 'Hall parallel'];
const REVERB = range(21), DELAY = [...range(10), 11, 29, ...range(7, 31), ...range(9, 12), 48], GATE = [1, 2, 8, 11, ...range(10, 21), ...range(9, 12), ...range(11, 37)];
/** The setting numbers of an algorithm in the order of its places in a program (tables 2.2.3). */
export const placesOf = (a) => (a === 6 ? GATE : a > 6 ? DELAY : REVERB);

// ------------------------------------------------------------------ the settings (tables 2.2.2, 2.2.3)
const hzText = (v) => (v < 1000 ? `${v} Hz` : `${(v / 1000).toFixed(v < 10000 ? 2 : 1)} kHz`), hzOf = (t) => { const n = Number.parseFloat(t); return Math.round(/k/i.test(t) ? n * 1000 : n); };
const HZ = { format: hzText, parse: hzOf, control: 'number' }, MS = { format: (v) => `${v} ms`, parse: (t) => Math.round(Number.parseFloat(t) * (/\d\s*s/i.test(t) ? 1000 : 1)) };
const DB = { format: (v) => `${v > 0 ? '+' : ''}${v} dB`, parse: (t) => Number.parseInt(t, 10) }, PCT = { format: (v) => `${v}%`, parse: (t) => Number.parseInt(t, 10) };
const Q = { format: (v) => (v === 2 ? 'Shelving' : (v / 10).toFixed(1)), parse: (t) => (/^s/i.test(t) ? 2 : Math.round(10 * Number.parseFloat(t))), help: 'Lowest: a shelf. From 0.3 up: a peak, narrower with a higher Q' };
const SEC = { format: (v) => `${(v / 100).toFixed(2)} s`, parse: (t) => Math.round(Number.parseFloat(t) * (/ms/i.test(t) ? 0.1 : 100)) };
const NOTE = 'The manual gives no unit for this number';
// number, key, card, label, min, max, start value, more
const SPECS = [
  [0, 'size', 'Reverb', 'Room size', 1, 10, 5], [3, 'time', 'Reverb', 'Reverb time', 6, 3200, 200, SEC], [1, 'pre', 'Reverb', 'Pre delay', 0, 400, 20, MS],
  [8, 'dens', 'Reverb', 'Density', 0, 99, 80], [10, 'rdens', 'Reverb', 'Release density', 0, 99, 50], [9, 'er', 'Reverb', 'Early reflections', 0, 99, 50], [48, 'rev', 'Reverb', 'Reverb level', 0, 100, 80],
  [4, 'hdf', 'Damping', 'HF damp frequency', 4000, 20000, 8000, HZ], [5, 'hd', 'Damping', 'HF damp', -36, 0, -6, DB], [6, 'ldf', 'Damping', 'LF damp frequency', 50, 4000, 200, HZ], [7, 'ld', 'Damping', 'LF damp', -36, 0, 0, DB],
  [21, 'dir', 'Non-linear', 'Direction', 0, 2, 1, { options: [[0, '>>> left to right'], [1, '<<>> no panning'], [2, '<<< right to left']], control: 'list' }], [29, 'scale', 'Time', 'Time scale', 10, 100, 100, PCT],
  [22, 't1', 'Envelope', 'Time 1', 0, 1000, 10, MS], [26, 'l1', 'Envelope', 'Level 1', 0, 100, 100], [23, 't2', 'Envelope', 'Time 2', 0, 1000, 100, MS], [27, 'l2', 'Envelope', 'Level 2', 0, 100, 80],
  [24, 't3', 'Envelope', 'Time 3', 0, 1000, 100, MS], [28, 'l3', 'Envelope', 'Level 3', 0, 100, 60], [25, 't4', 'Envelope', 'Time 4', 0, 1000, 50, MS],
  [31, 'dtl', 'Delay', 'Left time', 0, 500, 250, MS], [32, 'dll', 'Delay', 'Left level', 0, 99, 50], [33, 'dtr', 'Delay', 'Right time', 0, 500, 375, MS], [34, 'dlr', 'Delay', 'Right level', 0, 99, 50],
  [35, 'dtc', 'Delay', 'Center time', 0, 500, 500, MS], [36, 'dlc', 'Delay', 'Center level', 0, 99, 50], [37, 'fb', 'Delay', 'Feedback', 0, 99, 20],
  [30, 'bal', 'Moving filter', 'Filter', 0, 100, 0, { help: '0: nothing goes through the filter. 100: everything' }], ...range(5).flatMap((i) => [[38 + 2 * i, `f${i + 1}`, 'Moving filter', `Frequency ${i + 1}`, 24, 120, 72, { help: NOTE, lineStart: true }], [39 + 2 * i, `q${i + 1}`, 'Moving filter', `Q ${i + 1}`, 1, 10, 3]]),
  [12, 'lf', 'Equalizer', 'Low frequency', 200, 2000, 200, { ...HZ, lineStart: true }], [13, 'lg', 'Equalizer', 'Low gain', -12, 12, 0, DB], [14, 'lq', 'Equalizer', 'Low Q', 2, 100, 2, Q],
  [15, 'mf', 'Equalizer', 'Mid frequency', 200, 8000, 1000, { ...HZ, lineStart: true }], [16, 'mg', 'Equalizer', 'Mid gain', -12, 12, 0, DB], [17, 'mq', 'Equalizer', 'Mid Q', 3, 100, 10, { ...Q, help: 'Narrower with a higher Q' }],
  [18, 'hf', 'Equalizer', 'High frequency', 1500, 20000, 6000, { ...HZ, lineStart: true }], [19, 'hg', 'Equalizer', 'High gain', -12, 12, 0, DB], [20, 'hq', 'Equalizer', 'High Q', 2, 100, 2, Q],
  [2, 'cut', 'Output', 'High cut', 170, 20000, 16000, HZ], [11, 'out', 'Output', 'Output level', 0, 100, 100],
].map(([n, key, group, label, min, max, start, more = {}]) => ({ n, key, group, label, min, max, start, more }));
const BY = new Map(SPECS.map((s) => [s.n, s])), METRES = { format: (v) => `${(v / 10).toFixed(1)} m`, parse: (t) => Math.round(10 * Number.parseFloat(t)) };
/** The limits of a setting in an algorithm: [min, max]. */
export function limits(a, n) {
  if (n === 0) return a === 0 ? [56, 326] : [1, a === 2 || a === 4 || a === 5 ? 8 : 10];
  if (n === 1 && a > 6) return [0, 200]; if (n === 10 && (a === 1 || a === 3)) return [0, 0];
  const s = BY.get(n); return [s.min, s.max];
}
export const get = (d, n) => ((d[1 + 2 * n] << 24) >> 16) | d[2 + 2 * n], put = (d, n, v) => { d[1 + 2 * n] = (v >> 8) & 255; d[2 + 2 * n] = v & 255; };
const algo = (d) => Math.min(d[0], 10), K = Object.fromEntries(SPECS.map((s) => [s.key, s.n]));
/** Another algorithm: what both have stays, if it fits; the rest starts with our own values. */
function change(d, a, all = false) {
  const old = new Set(all ? [] : placesOf(algo(d))); d[0] = a;
  for (const n of placesOf(a)) { const [min, max] = limits(a, n), v = get(d, n); if (!old.has(n) || v < min || v > max) put(d, n, n === 0 && a === 0 ? 150 : clamp(BY.get(n).start, min, max)); }
  return d;
}
const init = (a = 3) => change(new Uint8Array(SIZE), a, true), tag = (d) => `${ALGOS[algo(d)]}${algo(d) === 6 ? ` ${get(d, K.scale)}%` : ` ${(get(d, K.time) / 100).toFixed(1)} s`}`;

// ------------------------------------------------------------------ messages
const chan = (ctx) => (ctx?.channel ?? 0) & 15, wrap = (ctx, cmd, body) => [0xf0, 0x41, chan(ctx), MODEL, cmd, ...body, (128 - (body.reduce((s, x) => s + x, 0) & 127)) & 127, 0xf7];
const three = (x) => [(x >> 14) & 127, (x >> 7) & 127, x & 127], BULK = 0x200, SINGLE = 0x10 << 14, TEMP = 0x20 << 14, PAIR = TEMP + 0x100, ALGO = TEMP + 0x180, INFO = TEMP + 0x200, GOTO = TEMP + 0x800, END = 4 << 14;
const ask = (ctx, at, size) => wrap(ctx, 0x11, [...three(at), ...three(size)]), set = (ctx, at, data) => wrap(ctx, 0x12, [...three(at), ...data]);
const nib = (v, n) => range(n).map((i) => (v >> (4 * i)) & 15), pairOf = (d, n) => [...nib(n, 2), ...nib(get(d, n), 4)];
/** A program as the unit keeps it. The places an algorithm does not use repeat its last setting, so they change nothing. */
function wire(d) { const p = placesOf(algo(d)); return [algo(d), 0, ...range(PAIRS).flatMap((i) => pairOf(d, p[Math.min(i, p.length - 1)]))]; }
const pairInto = (d, x) => { const n = x[0] | (x[1] << 4), v = x[2] | (x[3] << 4) | (x[4] << 8) | (x[5] << 12); if (n < COUNT) put(d, n, v); };
function unwire(x) { const a = Math.min(x[0], 10), d = init(a), used = placesOf(a).length; for (let i = PAIRS - 1; i >= 0; i--) if (i < used) pairInto(d, x.slice(2 + 6 * i, 8 + 6 * i)); return d; }
const ours = (m) => m?.[0] === 0xf0 && m[1] === 0x41 && m[2] < 16 && m[3] === MODEL && (m[4] === 0x11 || m[4] === 0x12) && m.length > 9 && m[m.length - 1] === 0xf7;
/** {cmd, area, slot, at, data} or null */
export function parse(m) {
  if (!ours(m)) return null;
  const body = Array.from(m.slice(5, -2)), x = (body[0] << 14) | (body[1] << 7) | body[2], data = body.slice(3), r = (area, slot, at) => ({ cmd: m[4], area, slot, at, data });
  if ((body.reduce((s, y) => s + y, 0) + m[m.length - 2]) & 127) return null;
  if (x === END) return r('end', null, 0); if (x === ALGO) return r('algo', -1, 0); if (x === PAIR) return r('pair', -1, 0); if (x >= INFO && x < INFO + 8) return r('info', null, x - INFO); if (x === GOTO) return r('goto', null, 0);
  if (x >= TEMP && x < TEMP + WIRE) return r('temp', -1, x - TEMP);
  const single = x >= SINGLE ? SINGLE : 0, y = x - single;
  if (y < 2 || (y >= 0x80 && y < 0x180)) return r(single ? 'sys1' : 'sys', null, y);
  if (y >= BULK && y < BULK + 0x100 * PROGRAMS && (y & 255) < WIRE) return r(single ? 'single' : 'bulk', (y - BULK) >> 8, y & 255);
  return null;
}
const baseOf = (slot) => BULK + 0x100 * slot, askProgram = (ctx, slot) => ask(ctx, baseOf(slot), WIRE), end = (ctx) => set(ctx, END, [0]);
const store = (d, ctx, slot) => [set(ctx, baseOf(slot), wire(d)), end(ctx)], pairMsg = (d, ctx, n) => set(ctx, PAIR, pairOf(d, n));
const play = (d, ctx) => [set(ctx, ALGO, [algo(d)]), ...placesOf(algo(d)).map((n) => pairMsg(d, ctx, n))], goto_ = (ctx, v) => set(ctx, GOTO, nib(v, 2));

/** The whole programs in a list of messages, in their order: [{slot, data}]. slot -1: a program sent to the one that plays. */
export function gather(msgs) {
  const open = new Map(), out = []; let now = null;
  const close = () => { if (now && placesOf(algo(now.data)).every((n) => now.got.has(n))) out.push({ slot: -1, data: now.data }); now = null; };
  for (const raw of msgs) {
    const p = parse(raw); if (p?.cmd !== 0x12) continue;
    if (p.area === 'algo') { close(); now = { data: init(Math.min(p.data[0], 10)), got: new Set() }; continue; }
    if (p.area === 'pair') { if (now && p.data.length === 6) { pairInto(now.data, p.data); now.got.add(p.data[0] | (p.data[1] << 4)); } continue; }
    if (!['bulk', 'single', 'temp'].includes(p.area)) continue;
    const key = `${p.area}${p.slot}`; if (!open.has(key)) open.set(key, []); const x = open.get(key); p.data.forEach((v, i) => { if (p.at + i < WIRE) x[p.at + i] = v; });
    const from = (i) => x[i] !== undefined; if (from(0) && range(placesOf(Math.min(x[0], 10)).length * 6, 2).every(from) && (p.area !== 'bulk' || from(WIRE - 1))) { out.push({ slot: p.slot, data: unwire(x) }); open.delete(key); }
  }
  close(); return out;
}
const collector = (slot) => { const got = []; return { match: (raw) => { const p = parse(raw); if (p?.cmd !== 0x12 || p.area !== 'bulk' || p.slot !== slot) return false; got.push(raw); return gather(got).length > 0; }, data: () => gather(got)[0].data }; };
const read = (api, slot) => { const c = collector(slot); return api.request(askProgram(api.ctx, slot), c.match, () => c.data()); };
/** The program that plays, one setting a message as the manual asks for. */
async function readPlaying(api) {
  const one = (at, n) => api.request(ask(api.ctx, TEMP + at, n), (raw) => { const p = parse(raw); return p?.cmd === 0x12 && p.area === 'temp' && p.at === at && p.data.length >= n; }, (raw) => parse(raw).data);
  const d = init(Math.min((await one(0, 1))[0], 10)); for (const [i] of placesOf(algo(d)).entries()) pairInto(d, await one(2 + 6 * i, 6)); return d;
}
const alike = (a, b) => algo(a) === algo(b) && placesOf(algo(a)).every((n) => get(a, n) === get(b, n));

const waiting = new Map(), label = (slot) => (slot < 0 ? 'The program that plays' : `Program ${slot + 1}`);
const keeper = storeKeeper({
  unit: UNIT, what: 'program', keyOf: (m) => { const p = parse(m); return p?.cmd === 0x12 && ['bulk', 'single'].includes(p.area) ? p.slot : null; }, label, ask: (slot, ctx) => askProgram(ctx, slot),
  answers: (slot) => { const c = collector(slot); waiting.set(slot, c); return c.match; }, toStore: (raw, slot) => store(waiting.get(slot).data(), { channel: raw[2] }, slot),
});

// ------------------------------------------------------------------ the page
const params = [{ key: 'algorithm', label: 'Algorithm', group: 'Algorithm', offset: 0, bytes: SIZE, options: ALGOS.map((t, i) => [i, t]), control: 'list', relayout: true, generator: false, get: algo, set: (d, v) => { if (algo(d) !== v) change(d, v); }, send: (_v, ctx, d) => Object.assign(play(d, ctx), { sendKey: 'algorithm' }), help: 'Settings that both algorithms have stay as they are' },
  ...SPECS.map(({ n, key, group, label: text, min, max, more }) => ({
    key, label: text, group, offset: 1 + 2 * n, size: 2, signed: true, min: n === 0 ? 1 : min, max: n === 0 ? 326 : max, control: 'knob', ...more, get: (d) => get(d, n), set: (d, v) => { const [lo, hi] = limits(algo(d), n); put(d, n, clamp(v, lo, hi)); },
    send: (_v, ctx, d) => (placesOf(algo(d)).includes(n) ? Object.assign([pairMsg(d, ctx, n)], { sendKey: key }) : []),
    dynamic: (d) => { const a = algo(d); if (!placesOf(a).includes(n)) return { hidden: true }; const [lo, hi] = limits(a, n); return lo === hi ? { hidden: true } : more.options ? {} : { min: lo, max: hi, ...(n === 0 && a === 0 ? METRES : {}) }; },
  }))];
const EQ = { range: 12, hz: (v) => v, db: (v) => v, qv: (v) => (v === 2 ? Math.SQRT1_2 : v / 10), bands: [{ type: 'lowshelf', freq: 'lf', gain: 'lg', q: 'lq', label: 'Low' }, { type: 'peak', freq: 'mf', gain: 'mg', q: 'mq', label: 'Mid' }, { type: 'highshelf', freq: 'hf', gain: 'hg', q: 'hq', label: 'High' }] };

// ------------------------------------------------------------------ the shared model
function toEffects(d) {
  const a = algo(d), u = (k, m = 100) => get(d, K[k]) / m, e = {}, bands = [['Low', 'lowshelf', 'l'], ['Mid', 'peak', 'm'], ['High', 'highshelf', 'h']].map(([name, kind, k]) => ({ name, kind: get(d, K[`${k}q`]) === 2 ? kind : 'peak', hz: get(d, K[`${k}f`]), gain: get(d, K[`${k}g`]), q: get(d, K[`${k}q`]) === 2 ? 0.7 : u(`${k}q`, 10) }));
  if (bands.some((b) => b.gain)) e.eq = { type: 'EQ', level: 1, bands };
  if (a > 6) { const [t, l] = [['dtl', 'dll'], ['dtr', 'dlr'], ['dtc', 'dlc']].reduce((x, y) => (u(y[1]) > u(x[1]) ? y : x)); if (u(l)) e.delay = { type: 'Delay', ms: Math.round(get(d, K[t]) * u('scale')), feedback: u('fb'), level: u(l) * u('out') }; }
  const s = a === 6 ? (range(4, 1).reduce((x, i) => x + get(d, K[`t${i}`]), 0) * u('scale')) / 1000 : u('time');
  e.reverb = { type: a === 6 ? 'Gate' : /Hall/.test(ALGOS[a]) ? 'Hall' : 'Room', seconds: Number(s.toFixed(2)), preDelayMs: get(d, K.pre), level: a > 6 ? u('rev') * u('out') : u('out') }; if (!e.reverb.level) delete e.reverb;
  return e;
}
function fromEffects(fx, r) {
  const on = (x) => (x && (x.level ?? 1) > 0 ? x : null), reverb = on(fx.reverb), delay = on(fx.delay), used = new Set(), room = String(reverb?.type ?? ''), hall = !/room|plate|chamber|ambien/i.test(room);
  const d = init(delay ? (hall ? 10 : 9) : /gate|non|reverse/i.test(room) ? 6 : hall ? 3 : 1), a = algo(d), to = (k, v) => { const [lo, hi] = limits(a, K[k]); if (Number.isFinite(v)) put(d, K[k], clamp(Math.round(v), lo, hi)); }, took = (k, t) => { used.add(k); r.approximated.push(t); };
  if (delay) { const ms = msOf(delay), l = 99 * (delay.level ?? 0.5); took('delay', 'Delay as the center delay'); to('dtc', ms); to('dlc', l); to('dll', 0); to('dlr', 0); to('fb', 99 * (delay.feedback ?? 0.3)); to('rev', reverb ? 100 * (reverb.level ?? 0.5) : 0); if (ms > 500) r.approximated.push('Delay time cut to 500 ms'); } else if (reverb) to('out', 100 * (reverb.level ?? 0.5));
  if (reverb) { took('reverb', `Reverb as ${ALGOS[a]}`); const s = secondsOf(reverb); if (a === 6) for (const [k, p] of [['t1', 0.05], ['t2', 0.4], ['t3', 0.4], ['t4', 0.15]]) to(k, 1000 * s * p); else to('time', 100 * s); to('pre', reverb.preDelayMs); }
  const bands = (fx.eq?.bands ?? []).filter((b) => b?.gain); if (bands.length) { took('eq', 'EQ as Equalizer'); for (const b of bands) { const k = /low/i.test(b.kind ?? b.name ?? '') ? 'l' : /high/i.test(b.kind ?? b.name ?? '') ? 'h' : 'm'; to(`${k}g`, b.gain); to(`${k}f`, b.hz); if (k === 'm') to('mq', 10 * (b.q ?? 1)); } }
  return { d, used };
}
function toCommon(d) { return { model: 1, kind: 'effect', name: tag(d), effects: toEffects(d), extra: { family: ID, model: ID, data: Array.from(d), match: hashBytes(d) } }; }
function fromCommon(c) {
  const r = emptyReport(), x = c?.extra; if (x?.family === ID && Array.isArray(x.data) && x.data.length === SIZE) { r.mapped.push('Program (exact)'); return { data: Uint8Array.from(x.data), report: tidy(r) }; }
  const fx = Object.fromEntries(Object.entries(c?.effects ?? {}).filter(([, e]) => e && (e.level ?? 1) > 0)), { d, used } = fromEffects(fx, r);
  for (const k of Object.keys(fx)) if (!used.has(k)) r.dropped.push(`${k[0].toUpperCase()}${k.slice(1)}`); if (!used.size) r.dropped.push('No effect here that this unit has');
  return { data: d, report: tidy(r) };
}

const program = {
  key: 'program', page: 'Program', icon: '◆', label: 'Program', size: SIZE, cols: 3, autoLoad: true, init: () => init(), name: tag, needs: ['sysex', 'reply'], params,
  layout: ['Algorithm', 'Reverb', 'Non-linear', 'Time', 'Envelope', 'Delay', 'Damping', 'Moving filter', 'Equalizer', 'Output'].map((group) => ({ group })),
  groupInfo: { Equalizer: { eq: EQ }, Envelope: { envelope: { times: ['t1', 't2', 't3', 't4'], levels: ['l1', 'l2', 'l3', 0], start: 0, sustain: 9 } }, 'Moving filter': { note: 'Five filters, one after the other, while the reverb sounds.' }, Time: { note: 'Stretches all times of this program.' } },
  note: 'The program that plays: changes are heard at once.', fetch: readPlaying, toCommon, fromCommon,
  receive: (raw, d) => { const p = parse(raw); if (p?.cmd !== 0x12 || p.slot !== -1) return null; const x = Uint8Array.from(d ?? init()); if (p.area === 'pair' && p.data.length === 6) pairInto(x, p.data); else if (p.area === 'algo' || (p.area === 'temp' && !p.at)) change(x, Math.min(p.data[0], 10)); else return null; return x; },
  sendAll: { label: 'Send to the RV-70', title: 'The program that plays (heard, not stored)', memory: false, build: play }, toSyx: (d, ctx) => play(d, ctx).flat(), fromSyx: (msgs) => gather(msgs)[0]?.data ?? null,
  actions: [{ label: 'Init', title: 'A plain hall (not sent until you change something or press Send)', run: (api) => api.setData(init()) }, keeper.putBack],
  slots: {
    label: 'Programs', banks: [[0, 'Programs 1-100'], [1, 'Programs 101-199']], count: (b) => (Number(b) ? 99 : 100), slotLabel: (b, i) => String(100 * Number(b) + i + 1), name: tag, needs: ['sysex', 'reply'], storeNeeds: ['sysex', 'reply'], 
    note: () => 'The unit keeps no names: the list shows the algorithm and the reverb time.', recall: () => [], play: async (api, b, i) => { for (const m of play(await read(api, 100 * Number(b) + i), api.ctx)) await api.send(m); },
    fetch: async (api, b, i) => { const d = await read(api, 100 * Number(b) + i); for (const m of play(d, api.ctx)) await api.g.client.send(Uint8Array.from(m)); return d; },
    fetchName: async (api, b, i) => tag(await read(api, 100 * Number(b) + i)), store: (b, i, ctx, d) => store(d, ctx, 100 * Number(b) + i),
    storeQuestion: (b, i, ctx, d) => `Store "${tag(d)}" in program ${100 * Number(b) + i + 1}, replacing what it holds? Boss's document does not prove that the unit takes one program alone. The editor copies the old program first, then reads the new one back and compares.`,
    stored: async (api, b, i, d) => alike(await read(api, 100 * Number(b) + i), d),
  },
};

// ------------------------------------------------------------------ system: OMNI, MCR-8, the program of each program change
const SYS = 130, sysAt = (i) => (i < 2 ? i : 0x80 + 2 * (i - 2)), sysData = (d, i) => (i < 2 ? [d[i] & 1] : nib(d[i], 2)), sysMsg = (d, ctx, i) => set(ctx, SINGLE + sysAt(i), sysData(d, i)), askSystem = (ctx) => [ask(ctx, 0, 2), ask(ctx, 0x80, 0x100)];
const initSystem = () => Uint8Array.from([1, 0, ...range(128)]), sysBlocks = (d, ctx) => [set(ctx, 0, [d[0], d[1]]), set(ctx, 0x80, range(128).flatMap((i) => nib(d[2 + i], 2))), end(ctx)];
function systemOf(msgs, from) {
  const x = [], d = from ? Uint8Array.from(from) : new Uint8Array(SYS); for (const m of msgs) { const p = parse(m); if (p?.cmd === 0x12 && (p.area === 'sys' || p.area === 'sys1')) p.data.forEach((v, i) => { x[p.at + i] = v; }); }
  if (!from && ![0, 1, ...range(0x100, 0x80)].every((i) => x[i] !== undefined)) return null; if (!x.length) return null;
  for (const i of range(SYS)) { const at = sysAt(i); if (i < 2 ? x[at] !== undefined : x[at] !== undefined && x[at + 1] !== undefined) d[i] = i < 2 ? x[at] : x[at] | (x[at + 1] << 4); } return d;
}
const sysPart = (from, n) => { const got = []; return { match: (raw) => { const p = parse(raw); if (p?.cmd !== 0x12 || p.area !== 'sys' || p.at < from || p.at >= from + n) return false; got.push(raw); const x = []; for (const m of got) { const q = parse(m); q.data.forEach((_v, i) => { x[q.at + i] = 1; }); } return range(n, from).every((i) => x[i]); }, got }; };
async function readSystem(api) { const a = sysPart(0, 2), b = sysPart(0x80, 0x100), asks = askSystem(api.ctx); await api.request(asks[0], a.match, () => 1); await api.request(asks[1], b.match, () => 1); return systemOf([...a.got, ...b.got]); }
const PICK = { ...programList({ object: 'program', count: PROGRAMS, label: (v) => String(v + 1), slot: (v) => [v < 100 ? 0 : 1, v % 100] }), control: 'list' }, sysSend = (i) => (_v, ctx, d) => Object.assign([sysMsg(d, ctx, i)], { sendKey: `sys${i}` }), SWITCH = { options: [[0, 'Off'], [1, 'On']], control: 'switch' };
const system = {
  key: 'system', mainlib: false, page: 'System', icon: '⚙', label: 'System', size: SYS, cols: 4, namesFrom: ['program'], init: initSystem, fetch: readSystem, needs: ['sysex', 'reply'], sections: [{ key: 'set', label: 'Settings' }, { key: 'map', label: 'Program map' }],
  params: [{ key: 'omni', label: 'OMNI', group: 'Settings', section: 'set', offset: 0, ...SWITCH, help: 'On: program changes count on every channel. SysEx needs the channel of the unit in any case', send: sysSend(0) }, { key: 'mcr', label: 'MCR-8 receive', group: 'Settings', section: 'set', offset: 1, ...SWITCH, help: 'Takes the messages of a Roland MCR-8 controller', send: sysSend(1) },
    ...range(128).map((i) => ({ key: `map${i}`, label: `Program ${i + 1}`, group: `Program changes ${32 * (i >> 5) + 1}-${32 * (i >> 5) + 32}`, section: 'map', offset: 2 + i, ...PICK, send: sysSend(2 + i) }))],
  note: 'Changes are kept by the unit at once.', receive: (raw, d) => (['sys', 'sys1'].includes(parse(raw)?.area) && raw[4] === 0x12 ? systemOf([raw], d ?? initSystem()) : null),
  sendAll: { label: 'Send to the RV-70', title: 'Replaces the system settings and the program map', memory: true, question: 'Replace the system settings and the program map of the RV-70?', build: (d, ctx) => range(SYS).map((i) => sysMsg(d, ctx, i)) }, toSyx: (d, ctx) => sysBlocks(d, ctx).flat(), fromSyx: (msgs) => systemOf(msgs),
};

function simulate() {
  const demo = (i) => { const d = init(i % 11); if (i % 11 !== 6) put(d, K.time, 60 + 20 * (i % 30)); put(d, K.pre, 5 * (i % 12)); return d; };
  const st = { mem: range(PROGRAMS).map(demo), edit: demo(3), system: initSystem(), stored: 0, pending: new Map() }, go = (slot) => { if (slot < PROGRAMS) st.edit = Uint8Array.from(st.mem[slot]); };
  return { state: st, handle(raw) {
    if ((raw[0] & 0xf0) === 0xc0) { go(st.system[2 + raw[1]]); return []; }
    const p = parse(raw); if (!p) return []; const ctx = { channel: raw[2] };
    if (p.cmd === 0x11) {
      const n = (p.data[0] << 14) | (p.data[1] << 7) | p.data[2], out = (at, x) => [Uint8Array.from(set(ctx, at, x))];
      if (p.area === 'info') return out(INFO + p.at, [...'Ver 1.02'].map((c) => c.charCodeAt(0)).slice(p.at, p.at + n)); if (p.area === 'temp') return out(TEMP + p.at, wire(st.edit).slice(p.at, p.at + n));
      if (p.area === 'bulk') return [...out(baseOf(p.slot) + p.at, wire(st.mem[p.slot]).slice(p.at, p.at + n)), Uint8Array.from(end(ctx))]; if (p.area === 'sys') return out(p.at, (p.at < 2 ? [st.system[0], st.system[1]] : range(128).flatMap((i) => nib(st.system[2 + i], 2))).slice(0, n)); return [];
    }
    if (p.area === 'algo') change(st.edit, Math.min(p.data[0], 10)); else if (p.area === 'pair') pairInto(st.edit, p.data); else if (p.area === 'goto') go(p.data[0] | (p.data[1] << 4));
    else if (p.area === 'bulk') { for (const x of gather([raw])) st.pending.set(x.slot, x.data); } else if (p.area === 'end') { for (const [slot, d] of st.pending) { st.mem[slot] = d; st.stored++; } st.pending.clear(); } else if (p.area === 'sys' || p.area === 'sys1') st.system = systemOf([raw], st.system);
    return [];
  } };
}

const TITLES = { end: 'end of a dump', algo: 'algorithm of the program that plays', pair: 'one setting of the program that plays', info: 'software version', goto: 'go to a program', temp: 'the program that plays', sys: 'system settings', sys1: 'one system setting' }, isBulk = (raw) => { const p = parse(raw); return p?.cmd === 0x12 && ['bulk', 'single', 'algo', 'pair', 'sys', 'sys1', 'end'].includes(p.area); };
export default {
  coverage: 'Edits all 11 algorithms, the program map and the system settings, and stores the 199 programs. Built from Boss\'s MIDI document, not checked on a unit.',
  fromDocs: true, deviceId: false, identity: false, keyboard: false, sysex: { manufacturer: [0x41], model: [MODEL] }, minGap: 20,
  unitSetup: [{ name: 'MIDI channel', value: 'the channel on this page', where: 'MIDI button once, then UP or DOWN', need: 'reading, changes and storing.', required: true, more: 'The RV-70 is set to channel 1 when new. Press MIDI three more times to keep the channel. OMNI does not change this.' }],
  recognise: (raw) => { const p = parse(raw); return !!p && (p.cmd === 0x11 || isBulk(raw)); }, isOwn: ours, isRequest: (raw) => ours(raw) && raw[4] === 0x11,
  describe: (raw) => { if (!ours(raw)) return null; const p = parse(raw); if (!p) return `${UNIT} message that is damaged or unknown`; const [x] = p.cmd === 0x12 && p.area === 'bulk' ? gather([raw]) : []; return `${UNIT} ${p.cmd === 0x11 ? 'request: ' : ''}${TITLES[p.area] ?? `${label(p.slot).toLowerCase()}${x ? `: ${tag(x.data)}` : ''}`}`; },
  skipOnSend: (raw) => (!ours(raw) || parse(raw) ? null : 'it is damaged, or its address is not one of the unit'), gapAfter: (raw) => { const p = parse(raw); return p?.cmd !== 0x12 ? 0 : p.area === 'end' ? 200 : ['bulk', 'algo', 'goto'].includes(p.area) ? 100 : 0; }, beforeWrite: keeper.beforeWrite, simulate,
  libraryItems: (msgs) => { const s = systemOf(msgs); return [...gather(msgs).map((x, i) => ({ key: x.slot < 0 ? `t${i}` : String(x.slot), label: label(x.slot), msgs: x.slot < 0 ? play(x.data, {}) : store(x.data, {}, x.slot), name: tag(x.data), object: 'program', data: x.data })), ...(s ? [{ key: 'system', label: 'System', msgs: sysBlocks(s, {}), name: '', object: 'system', data: s }] : [])]; },
  objects: [program, system], requests: [{ label: 'Program 1', bytes: (ctx) => askProgram(ctx, 0) }, { label: 'System settings', bytes: (ctx) => askSystem(ctx)[0] }, { label: 'Software version', bytes: (ctx) => ask(ctx, INFO, 8) }],
  fullDump: [...range(PROGRAMS).map((s) => ({ label: label(s), entry: `Programs ${s < 100 ? '1-100' : '101-199'}`, group: `Programs ${s < 100 ? '1-100' : '101-199'}`, bytes: (ctx) => askProgram(ctx, s), expect: (got) => gather(got).length > 0, timeout: 2500, seconds: 0.2, accept: (raw) => { const p = parse(raw); return p?.cmd === 0x12 && p.area === 'bulk' && p.slot === s; } })),
    ...[[0, 2, 'System settings'], [0x80, 0x100, 'Program map']].map(([at, n, text], i) => ({ label: text, entry: 'System', group: 'System', bytes: (ctx) => askSystem(ctx)[i], expect: (got) => { const s = sysPart(at, n); return got.some((m) => s.match(m)); }, timeout: 2500, seconds: 0.2, accept: (raw) => { const p = parse(raw); return p?.cmd === 0x12 && p.area === 'sys' && p.at >= at && p.at < at + n; } }))],
  _test: { ask, set, askProgram, askSystem, store, play, wire, unwire, goto_, systemOf, init, get, put, K, SPECS, alike },
};
