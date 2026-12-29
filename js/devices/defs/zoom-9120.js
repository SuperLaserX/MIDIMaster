// Zoom 9120: from its operation manual, MIDI implementation p. 1-14 (fromDocs).
//
// F0 52 ch 05 <function> <data> F7   (ch 7F: any)     all of it only while the Bulk Load page is open on the unit; 17 opens it
//   17 open the page, answer 14 done or 1F refused       11 -> 21 <11 bytes>   the program that plays, both ways
//   13 -> 22 <99 x 11 bytes>   all programs, both ways   12 n   stores what plays as program n (1-99)
//   16 -> 23 <153 bytes>   controller number, program change table, two user scales, both ways
// Without that page: NRPN 0 / n = setting n, 127 / 0 = category, 127 / 1 = algorithm; the value is rounded down from value x steps / 128.
// A program: category, algorithm, nine settings. The type of a stereo delay is 2 or 3 there, and 0 or 1 by NRPN.

import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy, clamp } from './translate-helpers.js';
import { storeKeeper } from './store-keeper.js';
import { chan } from './cc-live.js';

const ID = 'zoom-9120', UNIT = 'Zoom 9120', SIZE = 11, COUNT = 99, SYSTEM = 153, MAP = 1, SCALES = 129;
const range = (n, from = 0) => Array.from({ length: n }, (_, i) => i + from);
const msg = (fn, data = []) => [0xf0, 0x52, 0x7f, 0x05, fn, ...Array.from(data, (x) => x & 127), 0xf7];
export const M = { open: () => msg(0x17), askNow: () => msg(0x11), now: (d) => msg(0x21, d), askAll: () => msg(0x13), all: (d) => msg(0x22, d), store: (n) => msg(0x12, [n + 1]), askSystem: () => msg(0x16), system: (d) => msg(0x23, d) };
const LENGTH = { 0x21: SIZE, 0x22: SIZE * COUNT, 0x23: SYSTEM, 0x12: 1, 0x11: 0, 0x13: 0, 0x14: 0, 0x16: 0, 0x17: 0, 0x1f: 0 };
const ours = (raw) => !!raw && raw.length > 5 && raw[0] === 0xf0 && raw[1] === 0x52 && raw[3] === 0x05 && raw.at(-1) === 0xf7;
/** The function of a message of the right length, or null. */
export const kind = (raw) => (ours(raw) && LENGTH[raw[4]] === raw.length - 6 ? raw[4] : null);
const is = (fn) => (raw) => kind(raw) === fn, dataOf = (raw) => Uint8Array.from(raw.slice(5, -1));

// ------------------------------------------------------------------ the effects: name, then for each setting its name, steps and display
const lin = (from, step = 1, unit = '', digits = 0) => ({ format: (v) => `${from < 0 && from + v * step > 0 ? '+' : ''}${(from + v * step).toFixed(digits)}${unit}`, parse: (t) => Math.round((Number.parseFloat(t) - from) / step) });
const pick = (...a) => ({ options: a.map((x, i) => [i, x]), control: 'list' }), help = (text) => ({ help: text }), hid = help('Not on the display of the unit');
const N = {}, ONE = lin(1), MS = lin(0, 1, ' ms'), MS2 = lin(0, 2, ' ms'), SEC = lin(0, 0.1, ' s', 1), FB = lin(-98, 2), SEMI = lin(-12, 1, ' st'), CENT = lin(-50, 1, ' ct'), TONE = lin(-12);
const LONG = help('The unit shows 0.3 to 10 s for the 58 steps'), REV = { format: (v) => `${((v + 5) / 10).toFixed(1)} s`, parse: (t) => Math.round(Number.parseFloat(t) * 10) - 5 };
const INTERVALS = pick('7 down', '6 down', '5 down', '4 down', '3 down', '3 minor down', '2 down', 'User scale 1', 'User scale 2', '2 up', '3 minor up', '3 up', '4 up', '5 up', '6 up', '7 up'), KEYS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const tail = [['Reverb time', 58, LONG], ['Pre delay', 101, MS], ['High damp', 16, N]];
const PLATE = [...tail, ['Attack', 101, N], ['Density', 16, N], ['Tone', 16, N], ['Early reflection time L', 101, hid], ['Early reflection time R', 101, hid], ['Early reflection level', 101, hid]];
const ROOM = [...tail, ['Attack', 101, N], ['Early reflection level', 101, N], ['Early reflection time', 101, MS], ['Density', 16, hid], ['Tone', 16, hid], ['Diffusion', 16, hid]];
const HALL = [...tail, ['Density', 16, N], ['Early reflection level', 101, N], ['Early reflection time', 101, MS]];
export const EFFECTS = [
  [0, 0, 'Chorus', [['Depth', 100, ONE], ['Rate', 100, ONE], ['Tone', 25, TONE], ['Tap width', 101, N], ['Color', 101, N]]],
  [0, 1, 'Chorus > Reverb', [['Depth', 101, N], ['Rate', 100, ONE], ['Delay time', 101, lin(0, 10, ' ms')], ['Delay mix', 101, N], ['Reverb time', 96, REV], ['Reverb mix', 101, N], ['Delay feedback', 100, hid], ['Reverb tone', 16, hid]]],
  [1, 0, 'Mono Delay', [['Type', 2, pick('Mono Echo', 'Ping Pong')], ['Time', 21, SEC], ['Time, fine', 100, MS], ['Feedback', 99, FB], ['High cut', 16, N], ['High damp', 16, N], ['Second tap time', 20, { ...SEC, ...hid }], ['Second tap time, fine', 100, { ...MS, ...hid }], ['Second tap level', 101, hid]]],
  [1, 1, 'Stereo Delay', [['Type', 2, pick('Stereo 2 ch', 'Stereo X FB')], ['Time L', 11, SEC], ['Time L, fine', 100, MS], ['Feedback L', 99, FB], ['Time R', 11, SEC], ['Time R, fine', 100, MS], ['Feedback R', 99, FB], ['Second tap time', 101, { ...lin(0, 10, ' ms'), ...hid }], ['Second tap level', 101, hid]]],
  [2, 0, 'Stereo Pitch', [['Pitch L', 25, SEMI], ['Fine L', 101, CENT], ['Mix L', 101, N], ['Pitch R', 25, SEMI], ['Fine R', 101, CENT], ['Mix R', 101, N], ['Width', 11, hid]]],
  [2, 1, 'Pitch > Reverb', [['Pitch', 25, SEMI], ['Fine', 101, CENT], ['Pitch mix', 101, N], ['Reverb time', 96, REV], ['Reverb mix', 101, N], ['Reverb tone', 16, hid]]],
  [3, 0, 'Karaoke', [['Vocal cancel', 101, N], ['Key control', 11, lin(-5, 1, ' st')]]],
  [3, 1, 'Surround', [['Mode', 2, pick('Front Out', 'Rear Out')], ['Color', 100, ONE], ['Delay time', 101, MS]]],
  [3, 2, 'Sweep Flanger', [['Mode', 5, pick('Mono Up', 'Stereo Up', 'Mono Down', 'Stereo Down', 'Tri LFO')], ['Depth', 100, ONE], ['Rate', 100, ONE], ['Feedback', 100, N]]],
  [4, 0, 'Pedal > Pitch', [['Pitch', 27, { options: [[0, 'Down to silence'], [1, '-24'], ...range(25).map((i) => [i + 2, i > 12 ? `+${i - 12}` : String(i - 12)])], control: 'list' }], ['Control', 3, pick('Pedal', 'MIDI controller', 'Pitch bend')], ['Sweep time', 11, N]]],
  [4, 1, 'MIDI > HPS', [['Key', 12, pick(...KEYS)], ['Interval L', 16, INTERVALS], ['Interval R', 16, INTERVALS], ['Width', 11, N]]],
  [4, 2, 'Hold Delay', [['Time', 21, { format: (v) => (v ? `${(v / 10).toFixed(1)} s` : 'Tap'), parse: (t) => (/tap/i.test(t) ? 0 : Math.round(Number.parseFloat(t) * 10)) }], ['Time, fine', 100, MS], ['Control', 2, pick('Trigger key', 'MIDI controller')]]],
  [5, 0, 'Early Reflection', [['Room size', 101, N], ['Shape', 31, lin(-15)], ['Pre delay', 101, MS2], ['Density', 11, N], ['Low EQ', 11, N], ['High EQ', 11, N]]],
  [6, 0, 'Gate Reverb', [['Reverb time', 97, { format: (v) => `${v ? ((v + 4) / 10).toFixed(1) : '0.0'} s`, parse: (t) => Math.max(0, Math.round(Number.parseFloat(t) * 10) - 4) }], ['Hold time', 56, help('The unit shows 0.1 to 2.0 s for the 56 steps')], ['Decay time', 11, N], ['Pre delay', 101, MS2], ['Density', 11, N], ['Tone', 11, N], ['Sensitivity', 100, ONE], ['Control', 5, pick('Signal L and R', 'Signal R', 'Trigger key', 'MIDI controller', 'MIDI note')]]],
  [7, 0, 'Plate 1', PLATE], [7, 1, 'Plate 2', PLATE], [8, 0, 'Room 1', ROOM], [8, 1, 'Room 2', ROOM],
  [9, 0, 'Hall 1', [...HALL, ['Tone', 16, hid], ['Attack', 101, hid], ['Diffusion', 16, hid]]],
  [9, 1, 'Hall 2', [...HALL, ['Attack', 101, hid], ['Reverb time crossover', 28, hid], ['High reverb time', 25, hid]]],
];
const indexOf = (d) => EFFECTS.findIndex(([c, a]) => c === d[0] && a === d[1]), effectOf = (d) => EFFECTS[indexOf(d)], isStereo = (d) => d[0] === 1 && d[1] === 1;
const START = { 'Vocal cancel': 100, Width: 10, 'Reverb time': 20, 'Pre delay': 20, Mix: 60, Tone: 8, Rate: 30, Feedback: 60, Sensitivity: 80, Color: 50 };
/** A plain program of one effect: our own values. */
export function plain(k) {
  const [c, a, , list] = EFFECTS[k], d = new Uint8Array(SIZE); d[0] = c; d[1] = a;
  list.forEach(([label, steps, x], i) => { d[2 + i] = x.options ? 0 : x === SEMI || x === CENT || x === TONE || (x.format && x.format(Math.floor(steps / 2)) === '0') || /Key control|Shape/.test(label) ? Math.floor(steps / 2) : Math.min(steps - 1, START[label] ?? (/mix|level/i.test(label) ? 40 : /time/i.test(label) ? 3 : Math.floor(steps / 2))); });
  if (c === 1 && a === 1) d[2] = 2;
  return d;
}
const text = (d) => effectOf(d)?.[2] ?? 'Unknown effect';

// ------------------------------------------------------------------ live: NRPN
const nrpn = (ctx, hi, lo, v, steps) => { const s = 0xb0 | chan(ctx); return [[s, 99, hi], [s, 98, lo], [s, 6, Math.ceil((v * 128) / steps)]]; };
const algorithms = (c) => EFFECTS.filter((e) => e[0] === c).length;
const setting = (d, n, ctx) => { const p = effectOf(d)?.[3][n]; if (!p) return []; const v = isStereo(d) && n === 0 ? d[2] & 1 : d[2 + n]; return v < p[1] ? nrpn(ctx, 0, n, v, p[1]) : []; };
const whole = (d, ctx) => (effectOf(d) ? Object.assign([...nrpn(ctx, 127, 0, d[0], 10), ...nrpn(ctx, 127, 1, d[1], algorithms(d[0])), ...effectOf(d)[3].flatMap((_p, n) => setting(d, n, ctx))], { sendKey: 'program' }) : null);
const slot = (n) => ({
  key: `p${n}`, offset: 2 + n, group: 'Settings', label: `Setting ${n + 1}`, min: 0, max: 100, control: 'knob', send: (_v, ctx, d) => Object.assign(setting(d, n, ctx), { sendKey: `p${n}` }),
  ...(n ? {} : { get: (d) => (isStereo(d) ? d[2] & 1 : d[2]), set: (d, v) => { d[2] = isStereo(d) ? 2 | v : v; } }),
  dynamic: (d) => { const p = effectOf(d)?.[3][n]; return p ? { label: p[0], min: 0, max: p[1] - 1, control: p[2].control ?? 'knob', ...p[2] } : { hidden: true }; },
});
const PARAMS = [
  { key: 'effect', offset: 0, size: 2, group: 'Effect', label: 'Effect', options: EFFECTS.map((e, i) => [i, e[2]]), control: 'list', relayout: true, get: (d) => Math.max(0, indexOf(d)), set: (d, v) => { if (v !== indexOf(d) && EFFECTS[v]) d.set(plain(v)); }, send: (_v, ctx, d) => whole(d, ctx), help: 'A new effect starts with plain values' },
  ...range(9).map(slot),
];

// ------------------------------------------------------------------ reading and storing: the Bulk Load page must be open
const known = { map: null };
async function opened(api) { // a unit whose page is open already may refuse: go on, the next question decides
  try { await api.request(M.open(), (raw) => [0x14, 0x1f].includes(kind(raw)), () => true); } catch (err) { if (err?.cancelled) throw err; }
}
const ask = async (api, question, fn) => { await opened(api); return api.request(question, is(fn), dataOf); };
const every = (api) => ask(api, M.askAll(), 0x22), cut = (d, i) => d.slice(SIZE * i, SIZE * (i + 1));
const keeper = storeKeeper({
  unit: UNIT, what: 'program', keyOf: (m) => ({ 0x12: m[5] - 1, 0x22: 'all' }[kind(m)] ?? null), ask: () => M.askAll(), answers: () => is(0x22), label: (k) => (k === 'all' ? 'all programs' : `Program ${k + 1}`),
  toStore: (raw, k) => (k === 'all' ? [M.open(), Array.from(raw)] : [M.open(), M.now(cut(dataOf(raw), k)), M.store(k)]),
});
const CANCEL = 'press CANCEL on the unit when you are done';
const programPage = {
  key: 'program', page: 'Program', icon: '◆', label: 'Program', size: SIZE, autoLoad: true, init: () => plain(18), cols: 3, name: text, needs: ['sysex', 'reply'], params: PARAMS, layout: [{ group: 'Effect' }, { group: 'Settings' }],
  note: `What plays now: changes are heard at once. Reading and storing open the Bulk Load page of the unit: ${CANCEL}.`,
  fetch: (api) => ask(api, M.askNow(), 0x21),
  sendAll: { label: 'Send to the 9120', title: 'The program that plays (heard at once, not stored)', memory: false, build: (d, ctx) => whole(d, ctx) ?? [] },
  toSyx: (d) => M.now(d), fromSyx: (msgs) => { const m = msgs.find(is(0x21)); return m ? dataOf(m) : null; }, receive: (raw) => (kind(raw) === 0x21 ? dataOf(raw) : null),
  actions: [{ label: 'Init', title: 'Plain values for this effect (not sent until you change something or press Send)', run: (api) => api.setData(plain(Math.max(0, indexOf(api.data)))) }, keeper.putBack],
  slots: {
    label: 'Programs', banks: [[0, 'Programs 1 to 99']], count: () => COUNT, slotLabel: (_b, i) => String(i + 1), name: text, needs: ['sysex', 'reply'], storeNeeds: ['sysex', 'reply'], recallNeeds: 'pc', note: () => 'Programs have no names: Read names shows the effect.',
    recall: (_b, i, ctx) => { const n = known.map ? known.map.indexOf(i + 1) : i; return n < 0 ? [] : [[0xc0 | chan(ctx), n]]; },
    fetch: async (api, _b, i) => { const d = cut(await every(api), i); await api.g.client.send(Uint8Array.from(M.now(d))); return d; },
    scanBank: async (api, _b, onName) => { const all = await every(api); range(COUNT).forEach((i) => onName(i, text(cut(all, i)))); },
    store: (_b, i, _ctx, d) => [M.open(), M.now(d), M.store(i)],
    stored: async (api, _b, i, d) => cut(await every(api), i).every((x, k) => x === d[k]),
  },
  toCommon, fromCommon,
};
const CCS = [...range(5, 1), ...range(24, 8), ...range(27, 64)], sendSystem = (d) => Object.assign([M.open(), M.system(d)], { sendKey: 'system' });
const system = {
  key: 'system', page: 'Settings', icon: '⚙', label: 'Settings', size: SYSTEM, mainlib: false, generator: false, name: () => '', needs: ['sysex', 'reply'], cols: 2,
  init: () => { const d = new Uint8Array(SYSTEM).fill(12, SCALES); d[0] = 1; for (let i = 0; i < 128; i++) d[MAP + i] = Math.min(i + 1, COUNT); return d; },
  sections: [{ key: 'midi', label: 'Controller, user scales' }, { key: 'map', label: 'Program changes' }],
  params: [
    { key: 'cc', section: 'midi', offset: 0, group: 'MIDI', label: 'Controller', options: CCS.map((c) => [c, String(c)]), control: 'list', help: 'The controller that moves the effects with Control: MIDI controller' },
    ...range(2).flatMap((s) => range(12).map((i) => ({ key: `u${s}.${i}`, section: 'midi', offset: SCALES + 12 * s + i, group: `User scale ${s + 1}`, label: `Step ${i + 1}`, min: -12, max: 12, bias: 12, control: 'number', format: (v) => (v > 0 ? `+${v}` : String(v)), help: 'The shift for this step above the base key' }))),
    ...range(128).map((i) => ({ key: `m${i}`, section: 'map', offset: MAP + i, group: 'Program changes', label: `Change ${i + 1}`, min: 1, max: COUNT, control: 'number' })),
  ].map((p) => ({ ...p, send: (_v, _ctx, d) => sendSystem(d) })),
  layout: [{ group: 'MIDI' }, { group: 'User scale 1' }, { group: 'User scale 2' }, { group: 'Program changes', wide: true }], groupInfo: { ...Object.fromEntries([1, 2].map((n) => [`User scale ${n}`, { note: 'Each step sets the shift in semitones for one of the 12 notes above the key.' }])), 'Program changes': { note: 'Which program each program change selects.' } },
  note: `Each change goes to the unit at once, through its Bulk Load page: ${CANCEL}.`,
  fetch: async (api) => { const d = await ask(api, M.askSystem(), 0x23); known.map = Array.from(d.slice(MAP, SCALES)); return d; },
  sendAll: { label: 'Send to the 9120', title: 'All settings of this page', memory: true, build: (d) => sendSystem(d) },
  toSyx: (d) => M.system(d), fromSyx: (msgs) => { const m = msgs.find(is(0x23)); return m ? dataOf(m) : null; }, receive: (raw) => (kind(raw) === 0x23 ? dataOf(raw) : null),
};

// ------------------------------------------------------------------ translator: effects of the shared model
const at = (d, label) => { const list = effectOf(d)?.[3] ?? [], i = list.findIndex((p) => p[0] === label); return i < 0 ? null : { i, v: d[2 + i], u: d[2 + i] / (list[i][1] - 1) }; };
const seconds = (u) => 0.3 + 9.7 * u * u; // of the 58 steps: our estimate
function toCommon(d) {
  const e = {}, u = (l, f = 0.5) => at(d, l)?.u ?? f, c = d[0], v = (l) => at(d, l)?.v ?? 0, name = text(d);
  if (c >= 7) e.reverb = { type: name, time: seconds(u('Reverb time')) / 25, level: 1 };
  else if (c === 5 || c === 6) e.reverb = { type: name, time: 0.03, level: 1 };
  else if (c === 0) { e.modulation = { type: 'Chorus', rate: u('Rate'), depth: u('Depth'), level: 1 }; if (d[1]) { if (v('Delay mix')) e.delay = { type: 'Delay', time: (v('Delay time') * 10) / 3000, feedback: u('Delay feedback'), level: u('Delay mix') }; if (v('Reverb mix')) e.reverb = { type: 'Reverb', time: (v('Reverb time') + 5) / 250, level: u('Reverb mix') }; } }
  else if (c === 1) { const s = d[1] ? ' L' : ''; e.delay = { type: d[1] ? 'Stereo Delay' : d[2] ? 'Ping Pong' : 'Mono Echo', time: Math.min(1, (100 * v(`Time${s}`) + v(`Time${s}, fine`)) / 3000), feedback: Math.abs(v(`Feedback${s}`) - 49) / 49, level: 1 }; }
  else if (c === 2) { e.modulation = { type: 'Pitch', level: u(d[1] ? 'Pitch mix' : 'Mix L') }; if (d[1] && v('Reverb mix')) e.reverb = { type: 'Reverb', time: (v('Reverb time') + 5) / 250, level: u('Reverb mix') }; }
  else if (c === 3 && d[1] === 2) e.modulation = { type: 'Flanger', rate: u('Rate'), depth: u('Depth'), level: 1 };
  else e.modulation = { type: name, level: 1 };
  return { model: 1, kind: 'effect', name, effects: e, extra: { family: ID, model: ID, data: Array.from(d), match: hashBytes(d) } };
}
const live = (e) => e && (e.level ?? 1) > 0;
function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra, fx = c?.effects || {}, mod = [fx.modulation, fx.chorus].find(live);
  if (x?.family === ID && Array.isArray(x.data) && x.data.length === SIZE) { r.mapped.push('Program (exact)'); return { data: Uint8Array.from(x.data), report: tidy(r) }; }
  const has = [live(fx.reverb) && 'reverb', live(fx.delay) && 'delay', mod && 'modulation'].filter(Boolean).sort((a, b) => ((b === 'modulation' ? mod : fx[b]).level ?? 1) - ((a === 'modulation' ? mod : fx[a]).level ?? 1));
  if (!has.length) { r.dropped.push('No effect here that this unit has'); return { data: base ? Uint8Array.from(base) : plain(18), report: tidy(r) }; }
  let d; const put = (l, u) => { const p = at(d, l); if (p && Number.isFinite(u)) d[2 + p.i] = clamp(u * (effectOf(d)[3][p.i][1] - 1), 0, effectOf(d)[3][p.i][1] - 1); }, pitch = /PITCH|DETUNE|HARMON/i.test(mod?.type || ''), flange = /FLANG|PHAS/i.test(mod?.type || '');
  const rev = (u) => put('Reverb time', Math.max(0, ((u ?? 0.1) * 250 - 5) / 95)), used = [];
  if (mod && has.length > 1 && !flange) {
    d = plain(pitch ? 5 : 1); used.push('modulation'); if (pitch) put('Pitch mix', mod.level ?? 0.5); else { put('Rate', mod.rate); put('Depth', mod.depth); put('Delay mix', 0); if (live(fx.delay)) { used.push('delay'); put('Delay time', ((fx.delay.time ?? 0.1) * 3000) / 1000); put('Delay mix', fx.delay.level ?? 0.5); put('Delay feedback', fx.delay.feedback); } }
    put('Reverb mix', 0); if (live(fx.reverb)) { used.push('reverb'); rev(fx.reverb.time); put('Reverb mix', fx.reverb.level ?? 0.5); }
  } else if (has[0] === 'reverb') { const t = fx.reverb.type || ''; d = plain(/GATE/i.test(t) ? 13 : /EARLY|REFL/i.test(t) ? 12 : /PLATE/i.test(t) ? 14 : /ROOM/i.test(t) ? 16 : 18); used.push('reverb'); if (d[0] >= 7) put('Reverb time', Math.sqrt(Math.max(0, ((fx.reverb.time ?? 0.1) * 25 - 0.3) / 9.7))); }
  else if (has[0] === 'delay') { const ms = clamp((fx.delay.time ?? 0.1) * 3000, 1, 2000); d = plain(2); used.push('delay'); d[2] = /PING|PONG|PAN/i.test(fx.delay.type || '') ? 1 : 0; d[3] = Math.floor(ms / 100); d[4] = ms % 100; d[5] = clamp(49 + (fx.delay.feedback ?? 0.3) * 49, 49, 98); }
  else { d = plain(pitch ? 4 : flange ? 8 : 0); used.push('modulation'); if (!pitch) { put('Rate', mod.rate); put('Depth', mod.depth); } }
  r.approximated.push(...used.map((k) => `${k[0].toUpperCase()}${k.slice(1)} → ${text(d)}`)); for (const k of has) if (!used.includes(k)) r.dropped.push(`${k[0].toUpperCase()}${k.slice(1)}: one effect at a time here`);
  for (const k of ['distortion', 'compressor', 'wah', 'eq']) if (live(fx[k])) r.dropped.push(`${k[0].toUpperCase()}${k.slice(1)}`);
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ the demo unit
function simulate() {
  const st = { all: Uint8Array.from(range(COUNT).flatMap((i) => Array.from(plain((i * 7 + 18) % EFFECTS.length)))), system: system.init(), page: false, hi: 0, lo: 0, stored: 0 };
  st.edit = cut(st.all, 0);
  const done = (ok) => [msg(ok ? 0x14 : 0x1f)];
  return { state: st, handle(raw) {
    const s = raw[0] & 0xf0;
    if (s === 0xc0) { st.edit = cut(st.all, st.system[MAP + raw[1]] - 1); return []; }
    if (s === 0xb0) {
      if (raw[1] === 99) st.hi = raw[2]; if (raw[1] === 98) st.lo = raw[2]; if (raw[1] !== 6) return [];
      const v = (n) => Math.floor((raw[2] * n) / 128), e = effectOf(st.edit);
      if (st.hi === 127 && st.lo === 0) st.edit = plain(EFFECTS.findIndex((x) => x[0] === v(10))); else if (st.hi === 127 && st.lo === 1) st.edit = plain(EFFECTS.findIndex((x) => x[0] === e[0] && x[1] === v(algorithms(e[0])))); else if (st.hi === 0 && e[3][st.lo]) st.edit[2 + st.lo] = v(e[3][st.lo][1]) | (isStereo(st.edit) && !st.lo ? 2 : 0);
      return [];
    }
    const k = kind(raw); if (k === 0x17) { st.page = true; return done(true); }
    if (!st.page || k === null) return [];
    switch (k) {
      case 0x11: return [M.now(st.edit)];
      case 0x13: return [M.all(st.all)];
      case 0x16: return [M.system(st.system)];
      case 0x21: st.edit = dataOf(raw); return done(true);
      case 0x22: st.all = dataOf(raw); return done(true);
      case 0x23: st.system = dataOf(raw); return done(true);
      case 0x12: if (raw[5] < 1 || raw[5] > COUNT) return done(false); st.all.set(st.edit, SIZE * (raw[5] - 1)); st.stored++; return done(true);
      default: return [];
    }
  } };
}

// ------------------------------------------------------------------ the definition
const WORDS = { 0x17: 'open the Bulk Load page', 0x14: 'done', 0x1f: 'refused', 0x11: 'question: the program that plays', 0x21: 'the program that plays', 0x13: 'question: all programs', 0x22: 'all programs', 0x12: 'store', 0x16: 'question: settings', 0x23: 'settings' };
const programs = (m) => { const d = dataOf(m); return range(COUNT).map((i) => cut(d, i)); };
export default {
  coverage: 'Edits every setting of the 20 effects, stores the 99 programs, and edits the program change table and the user scales. Built from the maker\'s MIDI document, not checked on hardware.',
  fromDocs: true, deviceId: false, sysex: { manufacturer: [0x52], model: 0x05 },
  identity: (r) => r?.[0] === 0xf0 && r[1] === 0x7e && r[3] === 6 && r[4] === 2 && r[5] === 0x52 && r[6] === 5,
  unitSetup: [
    { name: 'MIDI channel', value: 'the channel on this page', where: 'UTILITY, page 1', need: 'changes of single settings.' },
    { name: 'Bulk Load page', value: 'closed with CANCEL', when: 'after reading or storing', need: 'normal work on the unit.', more: 'The editor opens this page, because the unit takes and sends its programs only there.' },
  ],
  recognise: (raw) => kind(raw) !== null, isOwn: ours, isRequest: (raw) => [0x11, 0x13, 0x16, 0x17].includes(kind(raw)),
  describe: (raw) => { const k = kind(raw); return k === null ? null : `${UNIT} ${WORDS[k]}${k === 0x12 ? ` as program ${raw[5]}` : ''}`; },
  skipOnSend: (raw) => (!ours(raw) || [0x11, 0x12, 0x13, 0x16, 0x17, 0x21, 0x22, 0x23].includes(kind(raw)) ? null : 'it is no program and no request'),
  gapAfter: (b) => (b[0] !== 0xf0 ? 0 : { 0x17: 200, 0x12: 300, 0x21: 100, 0x22: 1500, 0x23: 300 }[b[4]] ?? 0),
  beforeWrite: async (api, msgs, x) => { if (msgs.some((m) => [0x12, 0x22].includes(kind(m)))) await opened(api); return keeper.beforeWrite(api, msgs, x); }, simulate,
  libraryItems: (msgs) => msgs.flatMap((m, i) => { const k = kind(m); return k === 0x21 ? [{ key: String(i), label: 'Program that plays', msgs: [m], name: text(dataOf(m)), object: 'program', data: dataOf(m) }] : k === 0x22 ? programs(m).map((d, n) => ({ key: `${i}.${n}`, label: `Program ${n + 1}`, msgs: [M.now(d)], name: text(d), object: 'program', data: d })) : k === 0x23 ? [{ key: String(i), label: 'Settings', msgs: [m], name: 'Settings', object: 'system', data: dataOf(m) }] : []; }),
  objects: [programPage, system],
  requests: [{ label: 'Open the Bulk Load page', bytes: () => M.open() }, { label: 'The program that plays', bytes: () => M.askNow() }, { label: 'All programs', bytes: () => M.askAll() }, { label: 'Settings', bytes: () => M.askSystem() }],
  fullDump: [
    { label: 'Bulk Load page', entry: 'Programs', group: 'Programs', bytes: () => M.open(), expect: 1, timeout: 1500, seconds: 0.3, accept: (raw) => [0x14, 0x1f].includes(kind(raw)) },
    { label: 'Programs 1 to 99', entry: 'Programs', group: 'Programs', bytes: () => M.askAll(), expect: 1, timeout: 4000, seconds: 0.5, accept: is(0x22) },
    { label: 'Settings', entry: 'Settings', group: 'Settings', bytes: () => M.askSystem(), expect: 1, timeout: 2000, seconds: 0.2, accept: is(0x23) },
  ],
  midiNotes: ['Controller 7: effect level. Controller 91: 127 mutes the effect, 0 opens it.'],
  _test: { setting, whole },
};
