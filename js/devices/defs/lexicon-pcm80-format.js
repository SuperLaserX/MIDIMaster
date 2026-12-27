// Lexicon PCM 80 / PCM 81: the program record (706 bytes), the value texts and the SysEx messages. The lists come from
// lexicon-pcm80-data.js. What was proven with the units' own software: docs/devices/lexicon-pcm80.md.
import { TEXTS, COMMON, ALGS, PROGRAM_SETTINGS, SETTINGS, SETTINGS_80, FACTORY_80, FACTORY_81 } from './lexicon-pcm80-data.js';

export const PROGRAM = 706, NAME = 12, KNOB = 9, NONE = 0x7f, PATCHES = 10, POINTS = 8, SOFT = 10;
const range = (n) => Array.from({ length: n }, (_, i) => i), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const MODELS = {
  80: { key: '80', product: 0x07, factory: FACTORY_80, settings: SETTINGS.map((s, i) => SETTINGS_80[i] ?? s) },
  81: { key: '81', product: 0x10, factory: FACTORY_81, settings: SETTINGS },
};
for (const m of Object.values(MODELS)) { m.user = m.factory.length; m.algs = ALGS.filter((a) => m.key === '81' || !a[2]).map((a) => a[0]); }

// ---------------------------------------------------------------- value texts
const lists = [];
/** Text list n, written out. */
export function texts(n) {
  return (lists[n] ??= TEXTS[n].flatMap((x) => (typeof x === 'string' ? [x] : range(x[0]).map((k) => {
    const [, first, step, dec, before, behind, plus] = x, v = first + step * k; let t = String(Math.abs(v)).padStart(dec + 1, '0'); if (dec) t = `${t.slice(0, -dec)}.${t.slice(-dec)}`;
    return `${before}${v < 0 ? '-' : plus ? '+' : ''}${t}${behind}`;
  }))));
}
const DECAY = [242, 291, 329, 363, 395, 425, 454, 483, 512, 541, 570, 600, 629, 660, 691, 723, 755, 789, 824, 860, 897, 935, 975, 1017, 1061, 1106, 1154, 1203, 1256, 1311, 1369, 1430, 1495, 1564, 1637, 1715, 1799, 1888, 1984, 2088, 2200, 2321, 2453, 2598, 2757, 2932, 3126, 3344, 3588, 3864, 4179, 4543, 4967, 5468, 6069, 6802, 7719, 8897, 10468, 12666, 15963, 21456, 32441, 65393];
/** Reverb time in ms / 10: with the link on, the room size sets it too. */
export const decayMs = (v, size, big, link) => (link ? Math.floor(DECAY[v] * Math.max(1, Math.floor((4 + size / 2) / 8 + 0.5)) / (big ? 20 : 10)) : DECAY[v]);
/** Algorithms whose reverb time is half: Concert Hall and Quad>Hall. */
export const HALF_TIME = new Set([4, 49]);
const decayText = (ms) => { const t = ms + 50; return t < 10000 ? `${(Math.floor(t / 10) / 100).toFixed(2)} sec` : `${(Math.floor(t / 100) / 10).toFixed(1)} sec`; };

// ---------------------------------------------------------------- parameters
/** Every algorithm with its parameters by number: {i, group, label, max, text, list, n, beat, key}. */
export const ALGO = {};
for (const [id, name, only81, rows, matrix, own] of ALGS) {
  const all = [own[0], ...COMMON, ...own.slice(1)], params = all.map((p, i) => p && { i, group: p[0], label: p[1], max: p[2], text: p[3], list: p[4], n: p[5], beat: !!p[6], sig: `${i}|${p.slice(0, 4).join('|')}|${p[6]}` });
  const by = (label) => params.find((p) => p && p.label === label);
  ALGO[id] = { id, name, only81: !!only81, rows, matrix, params, used: params.filter(Boolean), size: by('Size'), link: by('Link'), by };
}
export const algo = (d) => ALGO[d?.[2]];
const at = (i) => 66 + 3 * i;
export const word = (d, o) => d[o] | d[o + 1] << 8, setWord = (d, o, v) => { d[o] = v & 255; d[o + 1] = v >> 8 & 255; };
export const isBeat = (d, i) => d[at(i)] === 1, valueOf = (d, i) => word(d, at(i) + 1), offsetOf = (i) => at(i) + 1;
export const setValue = (d, i, v, beat = 0) => { d[at(i)] = beat ? 1 : 0; setWord(d, at(i) + 1, v); };
export const ratio = (echoes, beats) => echoes << 5 | beats, echoesOf = (v) => v >> 5, beatsOf = (v) => v & 31;
/** The unit's own text of value v of parameter p in program d. */
export function textOf(p, v, d) {
  if (p.text >= 0) return texts(p.text)[v] ?? String(v);
  const a = algo(d), size = a?.size ? valueOf(d, a.size.i) : 0, link = a?.link ? valueOf(d, a.link.i) : 0;
  if (p.text === -1) return decayText(decayMs(v, size, HALF_TIME.has(a?.id), link));
  return String(link ? Math.floor(v * (size + 16) / 160) : v);
}

// The 15 settings of the program that are not parameters of the algorithm (words from 36).
export const EXTRA = PROGRAM_SETTINGS.map(([group, name, max, text], i) => ({ i, group, name, max, text })), extraAt = (i) => 36 + 2 * i;

// ---------------------------------------------------------------- patches: 31 bytes from 396
export const patchAt = (p) => 396 + 31 * p;
/** {on, beat, src, i (parameter number or -1), points: [[x, value]]} */
export function patchOf(d, p) {
  const o = patchAt(p), a = algo(d), t = d[o] ? a?.used.find((x) => x.list === d[o + 3] && x.n === d[o + 4]) : null, n = Math.min(POINTS, d[o + 6]);
  return { on: !!d[o] && !!t, beat: d[o + 1] === 1, src: d[o + 2], i: t ? t.i : -1, points: d[o] ? range(n).map((k) => [d[o + 7 + 3 * k], word(d, o + 8 + 3 * k)]) : [] };
}
export function putPatch(d, p, { src, i, points }) {
  const o = patchAt(p), t = algo(d)?.params[i]; d.fill(0, o, o + 31); d[o + 2] = src; if (!t) return d;
  d[o] = 1; d[o + 1] = isBeat(d, i) ? 1 : 0; d[o + 3] = t.list; d[o + 4] = t.n; d[o + 6] = points.length;
  points.forEach(([x, v], k) => { d[o + 7 + 3 * k] = x; setWord(d, o + 8 + 3 * k, v); }); return d;
}
/** The patches that move parameter i start anew when it changes between its own time and the tempo. */
export function refitPatches(d, i) { const l = []; for (const p of range(PATCHES)) { const x = patchOf(d, p); if (x.i === i && x.beat !== isBeat(d, i)) { putPatch(d, p, { ...x, points: freshPoints(d, i) }); l.push(p); } } return l; }
export const freshPoints = (d, i) => (isBeat(d, i) ? [[0, ratio(1, 1)], [127, ratio(4, 1)]] : [[0, 0], [127, algo(d).params[i].max]]);

// ---------------------------------------------------------------- names, soft row
const clean = (t, n) => String(t ?? '').normalize('NFKD').replace(/[^\x20-\x7e]/g, '').slice(0, n).padEnd(n);
const readName = (d, o, n) => String.fromCharCode(...d.slice(o, o + n)).replace(/[^\x20-\x7e]/g, ' ').trim();
export const nameOf = (d) => readName(d, 4, NAME), knobOf = (d) => readName(d, 16, KNOB);
export const setName = (d, t) => { [...clean(t, NAME)].forEach((c, i) => { d[4 + i] = c.charCodeAt(0); }); return d; }, setKnob = (d, t) => { [...clean(t, KNOB)].forEach((c, i) => { d[16 + i] = c.charCodeAt(0); }); return d; };
const MOD = ['LFO', 'AR envelope', 'Left envelope', 'Right envelope', 'Latch', 'Switch 1', 'Switch 2'];
/** The positions of the edit matrix as [byte, text]. */
export function softList(a) {
  const pos = (r, c) => `${r.toString(16).toUpperCase()}.${c}`;
  return [[NONE, 'Nothing'], ...a.matrix.map(([k, list]) => {
    const r = parseInt(k[0], 16), c = parseInt(k[1], 16), l = list.filter((i) => i >= 0).map((i) => a.params[i]).filter(Boolean);
    return [r << 4 | c, `${pos(r, c)} ${l.length ? `${l[0].group}: ${l[0].label}${l.length > 1 ? ' and more' : ''}` : 'ADJUST knob limits'}`];
  }), ...MOD.map((t, c) => [a.rows - 2 << 4 | c, `${pos(a.rows - 2, c)} ${t}`]), ...range(PATCHES).map((c) => [a.rows - 1 << 4 | c, `${pos(a.rows - 1, c)} Patch ${c}`])];
}

// ---------------------------------------------------------------- a program of the editor's own
const HALF = /pan |^Master width|cents|Cents|Semitones|Shift|slope|Tuning|cross feedback/i;
function startValue(a, p) {
  const { label: l, group: g, max } = p, mid = max >> 1, voice = Number(/^Voice (\d)/.exec(l)?.[1] ?? 0), find = (t) => texts(p.text).indexOf(t);
  if (g === 'Sub mixer') return /width/.test(l) ? mid + 45 : /low cut/.test(l) ? 0 : /mix$|level|high cut/.test(l) ? max : 0;
  if (l === 'Input pan left') return 0; if (l === 'Input pan right' || /^Input level|high cut$|^High cut$|^Master rate/i.test(l) && l !== 'Master high cut' && l !== 'Master rate') return max;
  if (/^(Effect|Output) level$/.test(l)) return max - 12; if (/ width$/.test(l) && l !== 'Master width') return mid + 45;
  if (g === 'Delay time') return voice ? Math.min(max, 90 * voice) : l === 'Master' ? mid : l === 'Glide response' ? max : l === 'Glide range' ? 50 : 0;
  if (g === 'Levels' || g === 'Glide') { if (/^Voice \d$|level( left| right)?$/.test(l) && voice | /^[AB] level/.test(l)) return 150; if (/delay/.test(l)) return l[0] === 'A' ? 30 : 60; return l === 'Glide level' ? max : mid; }
  if (g === 'Feedback') return l === 'Master' || l === 'Master feedback' ? max : mid;
  if (g === 'Panning') return voice ? (voice % 2 ? 0 : max) : max;
  if (g === 'Chorus') return /Master/.test(l) ? mid : /depth/.test(l) ? 6 : 25;
  if (g === 'Filters' || g === 'Resonance') return /Master/.test(l) ? (max > 200 ? 121 : max) : /low cut/.test(l) ? 0 : /resonance/.test(l) ? mid : max;
  if (g === 'Reverb design' || g === 'Reverb time') return { Size: 60, Spin: 20, Diffusion: 80, Attack: 30, Spread: 120, Shape: 60, Link: 1, Definition: mid, Depth: 5, Chorus: 3, Duration: 40, 'Reverb output': max, 'Reverb input': max, 'High cut of the decay': 30, 'Low decay': 5, Crossover: 14, 'Mid decay': 35, 'Pre-delay': 10, 'Post delay glide response': max, 'Post delay glide range': 50 }[l] ?? (HALF.test(l) || /Echo feedback/.test(l) ? mid : /delay (left|right)$/.test(l) ? 20 : 0);
  if (g === 'Pitch') return { 'Pitch source': max, 'Highest pitch': max, Splice: max, Correction: max, Tracking: 2, 'Active voices': max, 'Glide response': max, 'Master scale': mid + 100, Varispeed: find('+0.00%'), 'Shift, both sides': mid + 7, Note: 60 }[l] ?? (voice || HALF.test(l) ? mid : 0);
  return { Mix: mid, 'Effect and reverb': mid, 'Voice diffusion': mid, Rate: 50, 'Pulse width': 49, Depth: max, Release: 25, 'Release left': 25, 'Release right': 25, Attack: 5 }[l] ?? 0;
}
export function startProgram(id, name = 'INIT') {
  const a = ALGO[id], d = new Uint8Array(PROGRAM); d.set([0xff, 0xff, id, 0xf0]); setName(d, name); setKnob(d, 'ADJUST'); d.fill(NONE, 26, 36);
  [80, 64, 64, 64, 30, 90, 255, 255, 255, 255, 7, 2, 0, 0, 127].forEach((v, i) => setWord(d, extraAt(i), v)); for (const p of a.used) setValue(d, p.i, startValue(a, p));
  for (const p of range(PATCHES)) putPatch(d, p, { src: 255, i: -1, points: [] });
  d.set([0, 0x10, 0x20, 0x30, 0x40], 26); return d; // places that every algorithm has
}
/** What counts: the unit keeps old bytes in parameters that the algorithm does not have, behind the points of a patch, and in patches without a setting. */
export function plain(d) { const o = Uint8Array.from(d); if (!algo(o)) return o; for (const i of range(110)) if (!algo(o).params[i]) o.fill(0, at(i), at(i) + 3); for (const p of range(PATCHES)) { const x = patchOf(o, p); if (x.on) putPatchRaw(o, p, x); else { o.fill(0, patchAt(p), patchAt(p) + 31); } } return o; }
function putPatchRaw(o, p, x) { const beat = x.beat ? 1 : 0; putPatch(o, p, x); o[patchAt(p) + 1] = beat; }

// ---------------------------------------------------------------- messages
export const T = { config: 0, program: 2, map: 3, mapEntry: 4, chains: 5, chain: 6, chainStep: 7, text: 8, value: 0x0b, soft: 0x12, patch: 0x13, load: 0x15, setup: 0x18, names: 0x1a, adjust: 0x23, nak: 0x7c, request: 0x7f };
const KIND = Object.fromEntries(Object.entries(T).map(([k, v]) => [v, k])), LENGTH = { program: 1421, map: 263, mapEntry: 10, chains: 207, chain: 27, chainStep: 10, text: 46, value: 13, soft: 9, patch: 67, load: 8, setup: 184, request: 12, adjust: 7, nak: 6 };
export const nibbles = (d) => Array.from(d).flatMap((x) => [x & 15, x >> 4 & 15]), sum = (l) => l.reduce((a, b) => a + b, 0) & 127, four = (v) => [v & 15, v >> 4 & 15, v >> 8 & 15, v >> 12 & 15];
export const message = (m, dev, ...b) => [0xf0, 6, m.product, dev, ...b.flat(2), 0xf7];
export const request = (m, dev, type, a = 0, b = 0) => message(m, dev, T.request, type, a, b, 0, 0, 0);
export const programMessage = (m, dev, d, bank = NONE, n = NONE) => { const x = nibbles(d); return message(m, dev, T.program, bank, n, x, sum(x)); };
export const valueMessage = (m, dev, cls, i, v, beat = false) => message(m, dev, T.value, cls, i, beat ? 1 : 0, four(beat ? echoesOf(v) | beatsOf(v) << 8 : v));
export const softMessage = (m, dev, s, v) => message(m, dev, T.soft, s, v === NONE ? [15, 15] : [v >> 4, v & 15]);
export function patchMessage(m, dev, d, p) {
  const x = patchOf(d, p), max = algo(d).params[x.i]?.max || 1, n = x.on ? x.points.length : 0;
  return message(m, dev, T.patch, p, x.src & 15, x.src >> 4, x.on ? x.i : NONE, n, range(POINTS).map((k) => { if (k >= n) return [0, 0, 0, 0, 0, 1, 1]; const [at0, v] = x.points[k]; return x.beat ? [at0, 0, 0, 0, 0, beatsOf(v), echoesOf(v)] : [at0, ...four(Math.round(v * 65535 / max)), 1, 1]; }));
}
export const mapMessage = (m, dev, n, d) => message(m, dev, T.map, n, [...d]), chainsMessage = (m, dev, d) => message(m, dev, T.chains, 0, [...d]), chainMessage = (m, dev, n, d) => message(m, dev, T.chain, n, [...d]);
/** Program 127 = no program. The PCM 81 gives it bank 127, the PCM 80 bank 0. */
const steps = (l) => Uint8Array.from(l, (v, i) => (i % 2 === 0 && l[i + 1] === NONE ? 0 : v));
export const mapEntry = (m, dev, n, pc, bank, prog) => message(m, dev, T.mapEntry, n, pc, bank, prog), chainStep = (m, dev, n, s, bank, prog) => message(m, dev, T.chainStep, n, s, bank, prog), loadMessage = (m, dev, bank, n) => message(m, dev, T.load, bank, n);
/** A setup: name (9) and the settings as words. */
export const SETUP = 9 + 2 * SETTINGS.length;
export const setupMessage = (m, dev, d, n = NONE) => message(m, dev, T.setup, n, [...d.slice(0, 9)], nibbles(d.slice(9)));

const HARM = { 0x0c: 'presses a button of the front panel', 0x14: 'turns a knob of the front panel', 0x0d: 'starts the service monitor', 0x0e: 'types into the service monitor', 0x0f: 'stops the service monitor' };
/** Why the unit must never get this message ('' = it may). */
export function harmful(raw) {
  if (raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] !== 6 && raw[3] !== 4) return 'It belongs to a sample dump.';
  if (raw?.[0] !== 0xf0 || raw[1] !== 6 || (raw[2] !== 7 && raw[2] !== 0x10)) return '';
  if (HARM[raw[4]]) return `It ${HARM[raw[4]]}.`;
  if (raw[4] === T.value && raw[5] === 0 && raw[6] === 11 && !(raw[8] | raw[9] | raw[10] | raw[11])) return 'It switches SysEx off in the unit.';
  return '';
}
/** One message, or null for another maker or model. ok: length and sum are right. */
export function parse(raw, m) {
  if (!raw || raw[0] !== 0xf0 || raw[1] !== 6 || (m ? raw[2] !== m.product : raw[2] !== 7 && raw[2] !== 0x10) || raw.at(-1) !== 0xf7 || raw.length < 6) return null;
  const type = raw[4], kind = KIND[type] ?? 'other', x = { product: raw[2], dev: raw[3], type, kind, ok: true }, b = Array.from(raw.slice(5, -1)), un = (l) => Uint8Array.from({ length: l.length >> 1 }, (_, i) => l[2 * i] | l[2 * i + 1] << 4), num = (l) => l[0] | l[1] << 4 | l[2] << 8 | l[3] << 12;
  if (kind === 'program' && raw.length === 882) return { ...x, kind: 'old', bank: b[0], n: b[1], name: '' };
  if (kind === 'names') { const s = String.fromCharCode(...b.slice(2)); return { ...x, bank: b[0], n: b[1], algorithm: s.slice(0, 12).trim(), name: s.slice(12, 24).trim(), knob: s.slice(24).trim() }; }
  if (LENGTH[kind] && raw.length !== LENGTH[kind]) return { ...x, ok: false };
  if (kind === 'program') return { ...x, bank: b[0], n: b[1], data: un(b.slice(2, -1)), ok: sum(b.slice(2, -1)) === b.at(-1) };
  if (kind === 'config') { if (raw.length < 233) return { ...x, ok: false }; const at0 = b.findIndex((v, i) => i > 25 && v === 50 && b[i + 1] === 1), pairs = b.slice(at0); return { ...x, version: `${b[0]}.${String(b[1]).padStart(2, '0')}`, banks: range(Math.min(57, pairs.length >> 1)).map((i) => pairs[2 * i]) }; }
  if (kind === 'map') return { ...x, n: b[0], data: Uint8Array.from(b.slice(1)) };
  if (kind === 'chains' || kind === 'chain') return { ...x, n: b[0], data: steps(b.slice(1)) };
  if (kind === 'mapEntry' || kind === 'chainStep') return { ...x, n: b[0], at: b[1], data: kind === 'chainStep' ? steps(b.slice(2, 4)) : Uint8Array.from(b.slice(2, 4)) };
  if (kind === 'setup') { const o = new Uint8Array(SETUP); o.set(b.slice(1, 10)); o.set(un(b.slice(10)), 9); return { ...x, n: b[0], data: o }; }
  if (kind === 'value') { const v = num(b.slice(3)); return { ...x, cls: b[0], i: b[1], beat: b[2] === 1, value: b[2] === 1 ? ratio(v & 255, v >> 8) : v }; }
  if (kind === 'soft') return { ...x, n: b[0], value: b[1] === 15 && b[2] === 15 ? NONE : b[1] << 4 | b[2] };
  if (kind === 'patch') return { ...x, n: b[0], src: b[1] | b[2] << 4, i: b[3] === NONE ? -1 : b[3], points: range(Math.min(8, b[4])).map((k) => { const q = b.slice(5 + 7 * k, 12 + 7 * k); return { x: q[0], v: num(q.slice(1)), ratio: ratio(q[6], q[5]) }; }) };
  if (kind === 'load') return { ...x, bank: b[0], n: b[1] }; if (kind === 'adjust') return { ...x, value: b[0] }; if (kind === 'request') return { ...x, ask: b[0], a: b[1], b: b[2] };
  return x;
}
/** A patch message put into program d. */
export function patchInto(d, x) {
  const t = algo(d)?.params[x.i]; return putPatch(d, x.n, { src: x.src, i: t ? x.i : -1, points: t ? x.points.map((q) => [q.x, isBeat(d, x.i) ? q.ratio : Math.round(q.v * t.max / 65535)]) : [] });
}
export { range, clamp, clean };
