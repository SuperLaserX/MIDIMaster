// Boss SE-70 effects processor: the settings of a patch, the system settings and the program map, as its OS 1.01 shows and takes
// them (docs/devices/boss-se70.md). A patch is 142 bytes: algorithm, master level, the switches of its effects, the settings of its
// algorithm, from byte 104 four assigns, from byte 130 the name. A message carries the bytes the algorithm uses, in its own order.

import { programList } from '../generic/program-list.js';
import { TEXTS, LAYOUTS, ALGORITHMS, PRESETS } from './boss-se70-data.js';

export { PRESETS };
export const MODEL = 0x61, SIZE = 142, NAME = 130, CHARS = 12, ASSIGNS = 4, USERS = 100, PLAYED = 100, SYSTEM = 101, MAP = 102;
const TARGET = 104, SOURCE = 108, MAX = 112, MIN = 120, MODE = 128;
const range = (n, from = 0) => Array.from({ length: n }, (_, i) => from + i), list = (...t) => t.map((x, i) => [i, x]);
const ONOFF = list('Off', 'On'), word = (d, o) => d[o] * 256 + d[o + 1], setWord = (d, o, v) => { d[o] = v >> 8; d[o + 1] = v & 255; };

// ------------------------------------------------------------------ messages
const sum = (b) => (128 - (b.reduce((a, x) => a + x, 0) & 127)) & 127;
const message = (cmd, body, ctx) => [0xf0, 0x41, ctx?.deviceId ?? 0, MODEL, cmd, ...body, sum(body), 0xf7];
/** Data for patch or area n from item `at` on. */
export const put = (ctx, n, at, data) => message(0x12, [n, at >> 7, at & 127, ...data], ctx);
/** A request for all of patch or area n. */
export const ask = (ctx, n) => message(0x11, [n, 0, 0, 0, 2, 0], ctx);
/** The items of an algorithm's messages: [kind, byte]; kind 0 the byte, 1 and 3 the halves of a word, 2 and 4 the halves of a byte. */
const ITEMS = LAYOUTS.map((l) => l.flatMap(([t, b, n]) => (t === 0 ? range(n, b).map((x) => [0, x]) : [[t, b], [t + 2, b]])));
export const itemsOf = (n) => ITEMS[(ALGORITHMS[n] ?? ALGORITHMS[0])[1]];
const item = (d, [t, b]) => (t === 0 ? d[b] & 127 : t === 1 ? (word(d, b) >> 7) & 127 : t === 3 ? d[b + 1] & 127 : t === 2 ? d[b] >> 7 : d[b] & 127);
/** All of a patch as the unit sends it. The patch being played has one item more: a zero that makes the unit take what came before. */
export const patchData = (d) => itemsOf(d[0]).map((x) => item(d, x));
export const patchMessage = (d, ctx, n) => put(ctx, n, 0, patchData(d));
export const playMessages = (d, ctx) => [put(ctx, PLAYED, 0, [...patchData(d), 0])];
/** Items of a message into a patch, from item `at` on. */
export function take(d, at, data) {
  const items = itemsOf(at === 0 ? data[0] : d[0]);
  data.forEach((v, i) => { const x = items[at + i]; if (!x) return; const [t, b] = x; if (t === 0) d[b] = v; else if (t === 1) setWord(d, b, (v << 7) | (word(d, b) & 127)); else if (t === 3) setWord(d, b, (word(d, b) & 0x3f80) | v); else if (t === 2) d[b] = ((v & 1) << 7) | (d[b] & 127); else d[b] = (d[b] & 128) | v; });
  return d;
}
/** Some bytes of the patch being played, then the zero at its end: heard at once. */
export function change(ctx, d, bytes) {
  const items = itemsOf(d[0]), want = items.map(([, b], i) => (bytes.includes(b) ? i : -1)).filter((i) => i >= 0), out = [];
  for (const i of want) { const l = out.at(-1); if (l && l[0] + l[1] === i) l[1]++; else out.push([i, 1]); }
  return [...out.map(([i, n]) => put(ctx, PLAYED, i, items.slice(i, i + n).map((x) => item(d, x)))), put(ctx, PLAYED, items.length, [0])];
}

// ------------------------------------------------------------------ texts of values
const unpack = (runs) => runs.flatMap((r) => { if (!Array.isArray(r)) return [r]; const [from, step, n, digits, unit, plus] = r; return range(n).map((i) => { const v = from + step * i; return `${plus && v > 1e-9 ? '+' : ''}${(Math.abs(v) < 1e-9 ? 0 : v).toFixed(digits)}${unit}`; }); });
const texts = TEXTS.map(unpack), key = (t) => String(t).toLowerCase().replace(/[\s×]/g, ''), number = (x) => { const m = /[-+]?\d+(\.\d+)?/.exec(x); return m ? Number(m[0]) * (/\d *k/i.test(x) ? 1000 : 1) : NaN; };
/** A setting's values as a switch, a list or a knob. */
const VALUES = texts.map((all, t) => {
  if (all.join() === 'Off,On') return { options: ONOFF, control: 'switch' };
  if (all.length <= 21 && !(TEXTS[t].length === 1 && Array.isArray(TEXTS[t][0]) && all.length > 6)) return { options: all.map((x, i) => [i, x]), control: 'list' };
  const plain = all.map((x) => (/^[A-Z]+$/i.test(x) ? NaN : number(x)));
  return {
    min: 0, max: all.length - 1, format: (v) => all[v] ?? String(v), ...(all.length > 200 && plain.every((y, j) => y === j) ? { control: 'number' } : {}),
    parse: (x) => { const k = key(x), i = all.findIndex((y) => key(y) === k); if (i >= 0) return i; const n = number(String(x)); if (!Number.isFinite(n)) return undefined; let best = -1; plain.forEach((y, j) => { if (Number.isFinite(y) && (best < 0 || Math.abs(y - n) < Math.abs(plain[best] - n))) best = j; }); return best < 0 ? undefined : best; },
  };
});
export const valueText = (t, v) => texts[t][v] ?? String(v);
const last = (t) => texts[t].length - 1;
/** The highest value of a setting. */
export const topValue = (s) => last(s.text);

// ------------------------------------------------------------------ algorithms
/** n, name, effects {name, title, at, bit} in the order of the signal (at < 0: always on), settings {head, label, at, size, text, when}, targets. */
export const ALGOS = ALGORITHMS.map(([name, , chain, settings, targets], n) => {
  const heads = [...new Set(settings.map((s) => s[0]))], always = (x, where) => (x === 'NS' ? heads.find((h) => /Suppressor/.test(h) && (!where || h.startsWith(where))) : heads[0]);
  return {
    n, name, targets, effects: chain.map(([x, where, at = -1, bit = 0, title = always(x, where)]) => ({ name: x, where, title, at, bit })),
    settings: settings.map(([head, label, at, size, text, when]) => ({ head, label, at, size, text, when })),
  };
});
export const algorithm = (d) => ALGOS[d[0]] ?? ALGOS[0];
export const shows = (s, d) => !s.when || (d[s.when[0]] >= s.when[1] && d[s.when[0]] <= s.when[2]);
export const valueOf = (s, d) => (s.size === 2 ? word(d, s.at) : d[s.at]);
export const putValue = (s, d, v) => { if (s.size === 2) setWord(d, s.at, v); else d[s.at] = v; };
export const isOn = (e, d) => e.at < 0 || !!((d[e.at] >> e.bit) & 1);
export const setOn = (e, d, v) => { if (e.at >= 0) d[e.at] = (d[e.at] & ~(1 << e.bit)) | (v ? 1 << e.bit : 0); };

// ------------------------------------------------------------------ parameters
const params = [], add = (p) => { params.push(p); return p; };
add({ key: 'algorithm', label: 'Algorithm', section: 'patch', group: 'Algorithm', offset: 0, options: ALGOS.map((a) => [a.n, a.name]), control: 'list', relayout: true, generator: false, help: 'The effects of this patch. Another algorithm starts with its own settings', set: (d, v) => { if (d[0] !== v) start(d, v); }, send: (_v, ctx, d) => playMessages(d, ctx) });
add({ key: 'level', label: 'Master Level', section: 'patch', group: 'Algorithm', offset: 1, min: 0, max: 100, send: (_v, ctx, d) => change(ctx, d, [1]) });
for (const a of ALGOS) {
  const only = (d) => (d[0] === a.n ? {} : { hidden: true }), seen = new Map();
  for (const e of a.effects) if (e.at >= 0) add({ key: `a${a.n}_on${e.at}_${e.bit}`, label: 'Effect', section: 'fx', group: e.title, offset: e.at, options: ONOFF, control: 'switch', relayout: true, algo: a.n, effect: e, get: (d) => (d[e.at] >> e.bit) & 1, set: (d, v) => setOn(e, d, v), send: (_v, ctx, d) => change(ctx, d, [e.at]), dynamic: only });
  const steer = new Set(a.settings.filter((s) => s.when).map((s) => s.when[0]));
  for (const s of a.settings) {
    const twin = seen.get(s.at) ?? 0; seen.set(s.at, twin + 1);
    const p = { key: `a${a.n}_${s.at}${twin ? String.fromCharCode(97 + twin) : ''}`, label: s.label, section: 'fx', group: s.head, offset: s.at, ...VALUES[s.text], setting: s, algo: a.n, send: (_v, ctx, d) => change(ctx, d, [s.at]), dynamic: (d) => (d[0] === a.n && shows(s, d) ? {} : { hidden: true }) };
    if (s.size === 2) Object.assign(p, { size: 2, get: (d) => word(d, s.at), set: (d, v) => setWord(d, s.at, v) });
    if (steer.has(s.at)) p.relayout = true;
    add(p);
  }
}

// ------------------------------------------------------------------ assigns
export const SOURCES = list('Control 1', 'Control 1 & 2', 'Control 1 & 3', 'Control 2', 'Control 3', 'Exp Pedal', 'MIDI After Touch', 'MIDI Pitch Bend', ...[...range(32), ...range(56, 64)].map((n) => `MIDI CC#${n}`));
const PEDAL = 5, FOOT = [[0, 'FS-5L Latch'], [1, 'FS-5U Momentary'], [2, 'FS-5U Latch']], PLAIN = [[0, 'Momentary'], [2, 'Latch']];
const foot = (source) => source >= 1 && source <= 4;
/** Bits of the mode of assign i, in bytes 128 and 129. */
const modeAt = (i) => [MODE + (i >> 1), i % 2 ? 0 : 4], modeOf = (d, i) => { const [o, s] = modeAt(i); return (d[o] >> s) & 3; }, setMode = (d, i, v) => { const [o, s] = modeAt(i); d[o] = (d[o] & ~(3 << s)) | (v << s); };
const cleanMode = (source, v) => (foot(source) ? Math.min(2, v) : v & 2);
export const targetsOf = (d) => [['Not Assign', null], ...algorithm(d).targets];
const topOf = (d, t) => { const x = targetsOf(d)[t]; return x?.[1] == null ? 1 : last(x[1]); };
const aim = (d, i, t) => { if (d[TARGET + i] === t) return; d[TARGET + i] = t; setWord(d, MIN + 2 * i, 0); setWord(d, MAX + 2 * i, topOf(d, t)); };
const all = (i) => [TARGET + i, SOURCE + i, MAX + 2 * i, MIN + 2 * i, modeAt(i)[0]];
range(ASSIGNS).forEach((i) => {
  const base = { section: 'assign', group: `Assign ${i + 1}`, generator: false }, off = (d) => d[TARGET + i] === 0;
  const ends = (d) => { if (off(d)) return { hidden: true }; const v = VALUES[targetsOf(d)[d[TARGET + i]]?.[1]]; if (!v) return {}; return v.options ? { min: 0, max: v.options.length - 1, format: undefined, parse: undefined, ...v, control: 'list' } : { options: undefined, control: undefined, ...v }; };
  add({ ...base, key: `as${i + 1}_target`, label: 'Target', offset: TARGET + i, options: range(38).map((t) => [t, String(t)]), control: 'list', relayout: true, set: (d, t) => aim(d, i, t), send: (_v, ctx, d) => change(ctx, d, all(i)), dynamic: (d) => ({ options: targetsOf(d).map((x, t) => [t, x[0]]) }) });
  for (const [k, label, at, help] of [['min', 'Min', MIN, 'The value when the control is at its lowest or off'], ['max', 'Max', MAX, 'The value when the control is at its highest or on. Below Min: it works the other way round']]) add({ ...base, key: `as${i + 1}_${k}`, label, offset: at + 2 * i, size: 2, min: 0, max: 4800, get: (d) => word(d, at + 2 * i), set: (d, v) => setWord(d, at + 2 * i, v), help, send: (_v, ctx, d) => change(ctx, d, [at + 2 * i]), dynamic: ends });
  add({ ...base, key: `as${i + 1}_source`, label: 'Source', offset: SOURCE + i, options: SOURCES, control: 'list', relayout: true, help: 'Control 2 and 3: foot switches, with their setting on the System page on Assignable. Exp Pedal: needs Effect/Exp Pedal on Exp Pedal there', set: (d, v) => { d[SOURCE + i] = v; setMode(d, i, cleanMode(v, modeOf(d, i))); }, send: (_v, ctx, d) => change(ctx, d, [SOURCE + i, modeAt(i)[0]]), dynamic: (d) => (off(d) ? { hidden: true } : {}) });
  add({ ...base, key: `as${i + 1}_mode`, label: 'Mode', offset: modeAt(i)[0], options: [[0, 'Momentary'], [1, 'FS-5U Momentary'], [2, 'Latch']], control: 'list', get: (d) => cleanMode(d[SOURCE + i], modeOf(d, i)), set: (d, v) => setMode(d, i, v), help: 'Momentary: on while pressed. Latch: each press changes over. FS-5L and FS-5U: the kind of foot switch', send: (_v, ctx, d) => change(ctx, d, [modeAt(i)[0]]), dynamic: (d) => (off(d) || d[SOURCE + i] === PEDAL ? { hidden: true } : { options: foot(d[SOURCE + i]) ? FOOT : PLAIN }) });
});
export const PARAMS = params;
export const SECTIONS = [{ key: 'patch', label: 'Patch' }, { key: 'fx', label: 'Effects' }, { key: 'assign', label: 'Assigns' }];

// ------------------------------------------------------------------ whole patches
/** Starting values, made here: by the name of a setting, the text it starts with. The rest starts at 0. */
const START = [
  [/^Direct ?Lev|^Dir/, '100'], [/^Effect ?Lev/, '50'], [/Tap Level/, '50'], [/^Rev Time/, '2.0s'], [/^Gate Time/, '200ms'], [/^Pre ?D(ela|l)y|PreD(ela|l)y/, '10ms'], [/PreD(ela|l)y|^Pre Delay/, '10.0ms'], [/^Original Key/, 'Off'], [/^Pre Trig/, '0ms'], [/^ER D(ela|l)y/, '15ms'], [/^Dly ?Time|^FB Delay/, '350ms'], [/^Play Time/, '1000ms'], [/^Interval/, '0.50s'], [/^Repeat Count/, '4'],
  [/^Lo-Mid f|^Mid f/, '500Hz'], [/^Hi-Mid f/, '3.15kHz'], [/Mid Q/, '1'], [/Damp/, '-2'], [/Diffusion|Density/, '8'], [/Feedback$|Feedback [LR]$/, '25'], [/^Cross FB|^Mic Mix|Thresh$|^Attack$|^Decay$|^Low? Mix|^-1oct/, '0'], [/Rate/, '35'], [/Pan|Balance/, 'L50 R50'], [/^Freq/, '50.0Hz'], [/^Trigger Level/, '10'],
];
function begin(s) {
  const t = texts[s.text], has = (x) => (t.includes(x) ? t.indexOf(x) : -1), tap = /^DlyTime (\d+)$/.exec(s.label);
  if (tap) return has(`${100 * Number(tap[1])}ms`); if (/Suppressor/.test(s.head)) return s.label === 'Threshold' ? 0 : s.label === 'Level' ? 100 : 20;
  for (const [re, x] of START) if (re.test(s.label) && has(x) >= 0) return has(x);
  for (const x of ['0dB', 'Thru', 'L50 R50']) if (has(x) >= 0) return has(x);
  if (/^-/.test(t[0]) && has('0') >= 0) return has('0');
  return /Level|Lev\b/.test(s.label) ? Math.min(last(s.text), 80) : t.length > 21 ? Math.round(last(s.text) / 2) : 0;
}
/** The first effects of an algorithm that start switched on; guitar effects of the multi algorithms wait to be switched on. */
const QUIET = /slow|wah|ring|feedb|phaser|flanger|vibrato|p\.?shift|pan|od\/?ds|^ds|^od/i;
/** An algorithm with starting values; name, level and assigns stay, but for targets, which are other ones now. */
export function start(d, n) {
  const a = ALGOS[n]; d[0] = n; d.fill(0, 2, TARGET); for (const s of [...a.settings].reverse()) putValue(s, d, begin(s));
  for (const e of a.effects) setOn(e, d, a.effects.length < 4 || !QUIET.test(e.name));
  const now = a.targets.findIndex((x) => x[0] === 'Effect On/Off') + 1;
  range(ASSIGNS).forEach((i) => { d[TARGET + i] = 255; aim(d, i, i ? 0 : now); }); return fitAssigns(d);
}
export function blank(n = 0) { const d = new Uint8Array(SIZE); d[1] = 100; setName(d, 'Init'); return start(d, n); }
function fitAssigns(d) {
  for (const i of range(ASSIGNS)) {
    if (d[TARGET + i] >= targetsOf(d).length) d[TARGET + i] = 0; if (d[SOURCE + i] >= SOURCES.length) d[SOURCE + i] = 0;
    const top = topOf(d, d[TARGET + i]); for (const o of [MIN, MAX]) if (d[TARGET + i] && word(d, o + 2 * i) > top) setWord(d, o + 2 * i, top);
    setMode(d, i, cleanMode(d[SOURCE + i], modeOf(d, i)));
  }
  return d;
}
/** Every value inside its range, and only bytes that a message carries: the unit takes whatever it is sent. */
export function fit(src) {
  const x = Uint8Array.from({ length: SIZE }, (_, i) => src[i] ?? 0); if (x[0] >= ALGOS.length) x[0] = 0; if (x[1] > 100) x[1] = 100;
  const d = take(new Uint8Array(SIZE), 0, patchData(x)); d[0] = x[0];
  for (const s of algorithm(d).settings) if (valueOf(s, d) > last(s.text)) putValue(s, d, last(s.text));
  for (let i = NAME; i < SIZE; i++) if (!CODES.has(d[i])) d[i] = 32;
  return fitAssigns(d);
}

// ------------------------------------------------------------------ name
/** The characters the unit offers, in its order; the arrows are codes 127 and 126. */
export const CHARSET = ' abcdefghijklmnopqrstuvwxyz&#%!?.,:;\'"+-*/<=>()[]{}←→0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const codeOf = (c) => (c === '←' ? 127 : c === '→' ? 126 : c.charCodeAt(0)), CODES = new Set(Array.from(CHARSET, codeOf));
export const nameOf = (d, at = NAME) => Array.from(d.slice(at, at + CHARS), (c) => (c === 127 ? '←' : c === 126 ? '→' : CODES.has(c) ? String.fromCharCode(c) : ' ')).join('').trim();
export function setName(d, name) { const t = [...String(name ?? '')]; for (let i = 0; i < CHARS; i++) { const c = i < t.length ? codeOf(t[i]) : 32; d[NAME + i] = CODES.has(c) ? c : 32; } return d; }

// ------------------------------------------------------------------ system settings and program map
/** 20 bytes as the unit sends the settings, then a byte for each of 128 program changes. */
export const SETTINGS = 20, UTILITY_SIZE = SETTINGS + 128;
export const patchLabel = (v) => String(v + 1);
const PATCHES = { object: 'patch', count: USERS + PRESETS.length, label: (v) => (v < USERS ? patchLabel(v) : `${patchLabel(v)} ${PRESETS[v - USERS]}`), slot: (v) => (v < USERS ? [0, v] : null) };
const sys = (k, label, group, offset, v, extra = {}) => ({ key: k, label, group, section: 'set', offset, ...(Array.isArray(v) ? { options: v, control: 'list' } : v), ...extra });
const two = (o) => ({ size: 2, get: (d) => ((d[o] & 1) << 7) | d[o + 1], set: (d, v) => { d[o] = v >> 7; d[o + 1] = v & 127; } }), level = { min: 0, max: 100 };
const CONTROL = list('Number Up', 'Number Down', 'Assignable'), numbers = { hidden: true };
export const UTILITY_PARAMS = [
  sys('type', 'Tuner Type', 'Tuner', 0, list('for Guitar', 'for Bass', 'for Others'), { get: (d) => Math.min(2, d[0] & 3), set: (d, v) => { d[0] = (d[0] & 4) | v; }, relayout: true }),
  sys('strings', 'String Display', 'Tuner', 0, ONOFF, { control: 'switch', help: 'Shows the string beside the note', get: (d) => (d[0] >> 2) & 1, set: (d, v) => { d[0] = (d[0] & 3) | (v << 2); }, dynamic: (d) => ((d[0] & 3) === 2 ? { hidden: true } : {}) }),
  sys('pitch', 'Tuner Pitch', 'Tuner', 1, range(11).map((i) => [i, `${435 + i}Hz`])),
  sys('flat', 'Flat Tuning', 'Tuner', 2, list('Off', '♭', '♭♭'), { help: 'For strings tuned one or two semitones down. The unit has no page for it' }),
  sys('tuner', 'Tuner Level', 'Tuner', 3, level, { help: 'Volume of the sound while tuning' }),
  sys('tempo', 'Tempo', 'Metronome', 4, { min: 20, max: 275 }, { get: (d) => two(4).get(d) + 20, set: (d, v) => two(4).set(d, v - 20), control: 'number' }),
  ...['1/4', '1/8', '1/16', '1/12'].map((t, i) => sys(`beat${i}`, `${t} Level`, 'Metronome', 6 + i, level)),
  sys('metronome', 'Level', 'Metronome', 10, level),
  sys('pedal', 'Effect/Exp Pedal', 'Controls', 11, list('Effect Remote', 'Exp Pedal'), { help: 'What is plugged into the EFFECT REMOTE / EXP PEDAL jack' }),
  sys('control2', 'Control 2', 'Controls', 12, CONTROL, { relayout: true }), sys('control3', 'Control 3', 'Controls', 13, CONTROL, { relayout: true }),
  ...[['max', 'Number Up/Down Max', 14, 'last'], ['min', 'Number Up/Down Min', 16, 'first']].map(([k, label, o, which]) => { const l = programList(PATCHES); return sys(k, label, 'Controls', o, { ...l, control: 'list' }, { ...two(o), relayout: true, set: (d, v) => { const other = o === 14 ? 16 : 14, now = two(other).get(d); two(o).set(d, o === 16 ? Math.min(v, now) : v); if (o === 14 && now > v) two(16).set(d, v); }, help: `The ${which} patch that a foot switch for the number reaches`, dynamic: (d, ctx) => (d[12] === 2 && d[13] === 2 ? numbers : l.dynamic(d, ctx)) }); }),
  sys('off', 'Effect Off Mode', 'System', 18, list('Direct', 'Mute'), { help: 'What is heard with the effect switched off' }), sys('contrast', 'LCD Contrast', 'System', 19, range(16).map((i) => [i, String(i)])),
  ...range(128).map((i) => ({ key: `map_${i}`, label: `Program change ${i + 1}`, group: `Program changes ${i - (i % 16) + 1}-${i - (i % 16) + 16}`, section: 'map', offset: SETTINGS + i, ...programList(PATCHES), control: 'list' })),
];
export const UTILITY_SECTIONS = [{ key: 'set', label: 'Settings' }, { key: 'map', label: 'Program map' }];
/** Plain settings (made here): program changes to the patches of the same number. */
export function initUtility() { const d = new Uint8Array(UTILITY_SIZE); d.set([4, 5, 0, 100, 0, 100, 100, 50, 0, 0, 30, 1, 2, 2, 1, 16, 0, 0, 0, 10]); for (const i of range(128)) d[SETTINGS + i] = i; return d; }
export function fitUtility(src) {
  const d = Uint8Array.from({ length: UTILITY_SIZE }, (_, i) => src[i] ?? 0); d[2] = Math.min(2, d[2]);
  for (const p of UTILITY_PARAMS) { const hi = p.options ? p.options.at(-1)[0] : p.max, v = p.get ? p.get(d) : d[p.offset]; if (v > hi) { if (p.set) p.set(d, hi); else d[p.offset] = hi; } else if (p.set) p.set(d, v); }
  return d;
}
export const settingsMessage = (d, ctx) => put(ctx, SYSTEM, 0, Array.from(d.slice(0, SETTINGS)));
/** The map in the two parts the unit itself sends. */
export const mapMessages = (d, ctx) => [0, 1].map((k) => put(ctx, MAP, 128 * k, range(64, 64 * k).flatMap((i) => [d[SETTINGS + i] >> 7, d[SETTINGS + i] & 127])));
