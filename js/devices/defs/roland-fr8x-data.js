// What the Roland V-Accordion FR-8x holds, as its own OS 2.53 has it (no DOM, no MIDI traffic): the areas, their parameters with ranges,
// defaults and texts, and the packed form of its files. All compared with the running OS (tests/roland-fr8x-emu.test.js, docs/devices/roland-fr-8x.md).
//
// Model ID 00 00 00 39, RQ1 / DT1 with 4-byte addresses. The addresses here are the four 7-bit digits as one number (addrToInt).
//   200000h * (s + 1)   set s (0-100): the blocks of SET_BLOCKS. Everything of it can be read and written at any time, also of a set that is not selected
//   8xxxxh, Cxxxxh      what belongs to the whole instrument: the blocks of SYSTEM_BLOCKS
// A byte of a message holds one value; values over 7 bits are split into nibbles, high first. Bytes without a parameter here have no text on
// the unit's display: they are kept as they are.
import { readText } from '../../core/model/memmap.js';
import { dt1, intToAddr, addrToInt, parseDt1 } from '../../core/midi/roland.js';
import { noteName } from './roland-vsynthxt.js';
import { FIELDS, PARAMS, REEDS, TONES, FUNCTIONS, LISTS } from './roland-fr8x-fw.js';
import { MFX } from './roland-fr8x-mfx.js';
import { DRUM_SETS, DRUM_NAMES } from './roland-fr8x-drums.js';

export { REEDS, TONES, FUNCTIONS, MFX, DRUM_SETS, DRUM_NAMES };
export const MODEL = [0, 0, 0, 0x39], SETS = 101;
export const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));

// ------------------------------------------------------------------ the fields of each block
const WIDE = { '8n': [8, 2], '16n': [16, 4] };
/** block -> [{ at, n (bytes of a message), bits (of a file), bias, def }] */
export const LAYOUT = Object.fromEntries(Object.entries(FIELDS).map(([k, text]) => { const out = []; let at = 0; for (const t of text.split(' ')) { const [x, count = 1] = t.split('*'), [b, bias, def] = x.split('/'), [bits, n] = WIDE[b] ?? [Number(b), 1]; for (let i = 0; i < count; i++, at += n) out.push({ at, n, bits, bias: Number(bias), def: Number(def) }); } return [k, out]; }));
export const SIZE = Object.fromEntries(Object.entries(LAYOUT).map(([k, l]) => [k, l.at(-1).at + l.at(-1).n]));
export const PACKED = Object.fromEntries(Object.entries(LAYOUT).map(([k, l]) => [k, l.reduce((s, f) => s + f.bits, 0) / 8]));
// a byte of a message: the value as it is held, or, with a centre that is not 64, moved to 64
const toWire = (f, raw) => (f.n > 1 ? range(f.n, (i) => (raw >> (4 * (f.n - 1 - i))) & 15) : [(f.bias && f.bias !== 64 ? raw - f.bias + 64 : raw) & 127]);
const toRaw = (f, d, at) => { if (f.n > 1) { let v = 0; for (let i = 0; i < f.n; i++) v = v * 16 + (d[at + i] & 15); return v; } return f.bias && f.bias !== 64 ? d[at] + f.bias - 64 : d[at]; };
export const initBlock = (k) => Uint8Array.from(LAYOUT[k].flatMap((f) => toWire(f, f.def)));
/** The bytes of a block as the unit's files hold them: the fields one after the other, no gaps, the highest bit first. */
export function unpackBlock(k, bytes, pos = 0) {
  const out = new Uint8Array(SIZE[k]); let bit = pos * 8;
  for (const f of LAYOUT[k]) { let v = 0; for (let i = 0; i < f.bits; i++, bit++) v = v * 2 + ((bytes[bit >> 3] >> (7 - (bit & 7))) & 1); out.set(toWire(f, v), f.at); } return out;
}
/** Writes a block into a file. A field of more bits than its byte in a message carries keeps what the file has. */
export function packBlock(k, d, bytes, pos = 0) {
  let bit = pos * 8;
  for (const f of LAYOUT[k]) { if (f.n === 1 && f.bits > 7) { bit += f.bits; continue; } const v = Math.max(0, toRaw(f, d, f.at)); for (let i = f.bits - 1; i >= 0; i--, bit++) { const m = 0x80 >> (bit & 7); if ((v >> i) & 1) bytes[bit >> 3] |= m; else bytes[bit >> 3] &= ~m; } } return bytes;
}

// ------------------------------------------------------------------ where the blocks are
const STEP = 0x800, SETSTEP = 0x200000;
/** [block, address in the set, how many] in the order in which the unit sends a set */
export const SET_BLOCKS = [
  ['com', 0, 1], ['tre', 0x20000, 16], ['bas', 0x40000, 16], ['bch', 0x60000, 16], ['ob', 0x80000, 7], ['oc', 0xa0000, 7], ['of', 0xc0000, 7],
  ['tb', 0xe0000, 7], ['dp', 0xe0400, 7], ['vc', 0xe0420, 7], ['vr', 0xe0440, 7], ['tc', 0x100000, 7], ['dl', 0x100400, 7], ['vc', 0x100420, 7], ['vr', 0x100440, 7],
  ['tf', 0x120000, 7], ['dl', 0x120400, 7], ['vc', 0x120420, 7], ['vr', 0x120440, 7], ['o1', 0x140000, 28], ['vu', 0x140400, 28], ['vc', 0x140420, 28], ['vr', 0x140440, 28], ['o2', 0x160000, 28], ['sc2', 0x180000, 1],
];
export const SYSTEM_BLOCKS = [['scale', 0xc0000], ['user', 0xc4000], ['user', 0xc4080], ['user', 0xc4100], ['glob', 0xc8000], ['midi', 0xcc000], ['tune', 0xd0000]];
export const setBase = (s) => SETSTEP * (s + 1);

/** The objects of the editor: head bytes (the set, the register), then these blocks. `extra`: one byte of another block of the same register. */
export const OBJECTS = {
  set: { head: 1, count: 1, blocks: [['com', 0], ['sc2', 0x180000]] },
  treble: { head: 2, count: 14, blocks: [['tre', 0x20000]] },
  bass: { head: 2, count: 7, blocks: [['bas', 0x40000], ['bch', 0x60000]] },
  fbass: { head: 2, count: 7, first: 8, blocks: [['bas', 0x40000], ['bch', 0x60000]] },
  orch1: { head: 2, count: 28, blocks: [['o1', 0x140000]] },
  organ: { head: 2, count: 28, blocks: [['vu', 0x140400], ['vc', 0x140420], ['vr', 0x140440]], extra: 0x1400dd },
  orch2: { head: 2, count: 28, blocks: [['o2', 0x160000]] },
  obass: { head: 2, count: 7, blocks: [['ob', 0x80000], ['tb', 0xe0000], ['dp', 0xe0400], ['vc', 0xe0420], ['vr', 0xe0440]] },
  ochord: { head: 2, count: 7, blocks: [['oc', 0xa0000], ['tc', 0x100000], ['dl', 0x100400], ['vc', 0x100420], ['vr', 0x100440]] },
  ofbass: { head: 2, count: 7, blocks: [['of', 0xc0000], ['tf', 0x120000], ['dl', 0x120400], ['vc', 0x120420], ['vr', 0x120440]] },
  system: { head: 0, count: 1, blocks: SYSTEM_BLOCKS.filter(([k]) => k !== 'midi') },
  midi: { head: 0, count: 1, blocks: [['midi', 0xcc000]] },
};
for (const o of Object.values(OBJECTS)) { let at = o.head; o.blocks = o.blocks.map(([k, a]) => { const b = { k, a, at, n: SIZE[k] }; at += b.n; return b; }); if (o.extra) o.blocks.push({ k: null, a: o.extra, at: at++, n: 1 }); o.size = at; }
/** Where a block of object `key` is in the unit. */
export const addressOf = (key, b, s = 0, n = 0) => (OBJECTS[key].head ? setBase(s) + b.a + STEP * (OBJECTS[key].count > 1 ? (OBJECTS[key].first ?? 0) + n : 0) : b.a);
export const setOf = (d) => d[0], regOf = (d) => d[1];
export const HEADER = 'FR-7FR7X0001    ';
export function initData(key, s = 0, n = 0) {
  const o = OBJECTS[key], d = new Uint8Array(o.size); if (o.head) d[0] = s; if (o.head > 1) d[1] = n; for (const b of o.blocks) if (b.k) d.set(initBlock(b.k), b.at); else d[b.at] = 64; if (key === 'set') { putText(d, 1, 16, HEADER); for (const [m, v] of [[MACROS.reverb, 4], [MACROS.chorus, 2], [MACROS.delay, 0]]) macro(m).set(d, v); }
  if (TONEAT[key]) d.set(FIRST[key], TONEAT[key]); if (MFXAT[key]) setMfx(d, MFXAT[key], 0); return d;
}
export function putText(d, at, len, text) { const t = String(text ?? '').padEnd(len).slice(0, len); for (let i = 0; i < len; i++) { const c = t.charCodeAt(i); d[at + i] = c >= 32 && c < 127 ? c : 32; } return d; }
/** Marks of a block that the unit changes when the byte before them gets another value: they go once more after the block. */
const MARKS = { tre: [0x44, 0x69] };
/** Auto Off (place 0Bh of the general settings) = Disabled opens a question on the unit's display, and the unit takes no message before it is
 *  answered there. The setting's own control sends it; a whole page leaves it out. */
export const AUTOOFF = 0x0b;
export const blockMessages = (k, a, bytes, dev) => [...(k === 'glob' && !bytes[AUTOOFF] ? [[0, AUTOOFF], [AUTOOFF + 1, bytes.length - AUTOOFF - 1]] : [[0, bytes.length]]), ...(MARKS[k] ?? []).map((at) => [at, 1])].map(([at, n]) => dt1(MODEL, dev, intToAddr(a + at), Array.from(bytes.slice(at, at + n))));
/** The messages that write object `key` into set s, register n. */
export const writeMessages = (key, d, dev, s = setOf(d), n = regOf(d)) => OBJECTS[key].blocks.flatMap((b) => blockMessages(b.k, addressOf(key, b, s, n), d.slice(b.at, b.at + b.n), dev));
/** One changed place of object `key`. */
export function changeMessage(key, d, at, n, dev) { const b = OBJECTS[key].blocks.find((x) => at >= x.at && at < x.at + x.n); return dt1(MODEL, dev, intToAddr(addressOf(key, b, d[0], d[1]) + at - b.at), Array.from(d.slice(at, at + n))); }

const PLACES = Object.entries(OBJECTS).flatMap(([key, o]) => o.blocks.map((b) => ({ key, b, o })));
/** Which places of which objects a message of the unit covers: [{ key, s, n, at, data }]; null when it is no block of this editor. */
export function places(raw) {
  const p = raw?.[0] === 0xf0 ? parseDt1(raw, MODEL) : null; if (!p?.ok) return null; const a = addrToInt(p.addr), out = [], end = a + p.data.length, s = Math.floor(a / SETSTEP) - 1; if (s >= SETS) return null;
  for (const { key, b, o } of PLACES) {
    if (!!o.head !== a >= SETSTEP) continue; const base = o.head ? a % SETSTEP : a; let n = 0; if (o.count > 1) { n = Math.floor((base - b.a) / STEP) - (o.first ?? 0); if (n < 0 || n >= o.count) continue; }
    const from = addressOf(key, b, s, n), lo = Math.max(a, from), hi = Math.min(end, from + b.n); if (lo < hi) out.push({ key, s, n, at: b.at + lo - from, data: p.data.slice(lo - a, hi - a) });
  } return out.length ? out : null;
}

// ------------------------------------------------------------------ parameters
const sg = (v) => (v > 0 ? `+${v}` : String(v)), offAt = (v) => (v < 0 ? 'Off' : String(v)), std = (v, f) => (v === -2 ? 'STD' : v < 0 ? 'Off' : f(v));
const side = (neg, pos) => (v) => (v ? `${Math.abs(v)} ${v < 0 ? neg : pos}` : '0');
const RULES = { s: sg, lv: (v) => (v === -41 ? 'Off' : sg(v)), std: (v) => (v === -41 ? 'Off' : v ? sg(v) : 'STD'), off: offAt, off0: (v) => (v ? String(v) : 'Off'), cc: (v) => std(v, String), pc: (v) => std(v, (x) => String(x + 1)), vel: (v) => (v ? String(v) : 'On'), n1: (v) => String(v + 1), hund: (v) => sg(v - 100), c64: (v) => sg(v - 64),
  panT: side('Treble', 'Bass'), panB: side('Bass', 'Treble'), pct: (v) => `${Math.round((v * 100) / 24)}%`, dB15: (v) => `${sg(v - 15)} dB`, key: (v) => noteName(v) };
const named = (l, first = 0) => l.map((t, i) => [first + i, t]), CHANNELS = [...range(16, (i) => [i, String(i + 1)]), [16, 'Off']], ONOFF = [[0, 'Off'], [1, 'On']], TRANSPOSE = ['F# = -6', 'G = -5', 'Ab = -4', 'A = -3', 'Bb = -2', 'B = -1', 'C = 0', 'C# = +1', 'D = +2', 'Eb = +3', 'E = +4', 'F = +5'];
/** Short words of the display in full. */
const WORDS = { DlyFback: 'Delay Feedback', 'Pre-DlyT': 'Pre-delay Time', 'Chr->Rev': 'To Reverb', 'Chr->Dly': 'To Delay', 'Dly->Rev': 'To Reverb', 'START-UP Set': 'Start-up Set', 'Acc SUB-BALANCE': 'Accordion Sub-balance', 'User Prg Select': 'Up / Down Buttons' };
/** Hz of the master tune as the display shows it: 1024 is 440.0 Hz, a step is a tenth of a cent. */
const TUNE = []; const hzOf = (raw) => { if (!TUNE.length) for (let f = 4100; f <= 4700; f++) TUNE.push([Math.round(12000 * Math.log2(f / 4400)), f]); return TUNE.find(([c]) => c >= raw - 1024)?.[1] ?? 4662; };
export const tuneText = (raw) => `${(hzOf(raw) / 10).toFixed(1)} Hz`;
function ui(rule, min, max) {
  if (typeof rule === 'number') { const l = LISTS[rule], onoff = l.length === 2 && l[0] === 'Off' && l[1] === 'On'; return { options: named(l, min), ...(onoff ? { control: 'switch' } : {}) }; }
  if (rule === 'on') return { options: ONOFF, control: 'switch' }; if (rule === 'reed') return { options: REEDS }; if (rule === 'trans') return { options: named(TRANSPOSE) }; if (rule === 'chan') return { options: CHANNELS }; if (rule === 'tune') return { min, max, format: tuneText };
  if (rule === 'drum') return { options: [[-1, 'Off'], ...range(128, (i) => [i, noteName(i)])] }; if (rule === 'cc') return { options: range(max - min + 1, (i) => [min + i, RULES.cc(min + i)]) }; if (rule === 'pc' && min < 0) return { options: range(max - min + 1, (i) => [min + i, RULES.pc(min + i)]) };
  return { min, max, ...(RULES[rule] ? { format: RULES[rule] } : {}) };
}
const place = (n, bias) => (n > 1 ? { nibbles: n, ...(bias ? { bias } : {}) } : bias ? { bias: 64 } : {});
/** The parameters of a block of an object: rows of PARAMS with `change` to give a row another card, name or tab, or to leave it out (null). */
function rows(key, b, change = (r) => r) {
  return PARAMS[b.k].map((r) => ({ r, c: change({ at: r[0], label: WORDS[r[3]] ?? r[3], group: r[4], section: r[5] }) })).filter((x) => x.c).map(({ r: [at, n, bias, , , , rule, min, max], c }) => ({ key: `${b.k}${b.i ?? ''}_${at.toString(16)}`, section: c.section, group: c.group, label: c.label, offset: b.at + at, len: n, rule, ...place(n, bias), ...ui(rule, min, max), ...(c.more ?? {}), send: (_v, ctx, d) => changeMessage(key, d, b.at + at, n, ctx.deviceId) }));
}
const TW = 110, toneIndex = new Map(TONES.map((t, i) => [t.slice(1).join(), i]));
/** The list of tones, stored as four bytes; upper (orchestras), lower (chord, free bass) and pedal (bass) are the tone wheel organ. */
function tone(key, at, own) {
  const get = (d) => toneIndex.get(Array.from(d.slice(at, at + 4)).join()) ?? -1, options = TONES.map((t, i) => [i, t[0]]).filter(([i]) => i > 2 || own.includes(i));
  return { key: 'tone', section: 'tone', group: 'Tone', label: 'Tone', offset: at, len: 4, options, dynamic: (d) => (get(d) < 0 ? { options: [[-1, 'Another tone'], ...options] } : {}), get, set: (d, v) => { if (TONES[v]) d.set(TONES[v].slice(1), at); }, relayout: true, send: (_v, ctx, d) => changeMessage(key, d, at, 4, ctx.deviceId) };
}
const FIRST = { orch1: [0, 1, 0, 1], orch2: [0, 1, 0, 1], obass: [0, 1, 90, 1], ochord: [0, 1, 52, 2], ofbass: [0, 1, 90, 1] };
export const toneAt = (key) => TONEAT[key], toneName = (d, at) => TONES[toneIndex.get(Array.from(d.slice(at, at + 4)).join())]?.[0] ?? 'Another tone', isWheel = (d, at) => d[at] === TW;
// the multi effects: type, switch, (a copy of the type), (four values without a text), sources and depths, targets, 32 values
const SOURCES = [[0, 'Off'], [1, 'EFX Pot'], [2, 'Aftertouch']], MFXVALUES = 0x13;
export function setMfx(d, at, type) {
  const m = MFX[type]; if (!m) return; d[at] = d[at + 2] = type; m[2].forEach((v, i) => { d[at + 7 + i] = i & 1 ? v + 64 : v; }); m[3].forEach((v, i) => { d[at + 15 + i] = v; });
  for (let i = 0; i < 32; i++) { const raw = 32768 + (m[5][i]?.[3] ?? 0); for (let k = 0; k < 4; k++) d[at + MFXVALUES + 4 * i + k] = (raw >> (12 - 4 * k)) & 15; }
}
function mfx(key, at) {
  const one = (k, o, n, label, group, more) => ({ key: k, section: 'mfx', group, label, offset: at + o, len: n, send: (_v, ctx, d) => changeMessage(key, d, at + o, n, ctx.deviceId), ...more }), type = (d) => MFX[d[at]] ?? MFX[0];
  return [
    one('mfxType', 0, 1, 'Type', 'Multi effect', { options: MFX.map((m, i) => [i, m[1]]), relayout: true, get: (d) => d[at], set: (d, v) => { if (v !== d[at]) setMfx(d, at, v); }, help: 'A new type starts with its usual settings', send: (_v, ctx, d) => [[0, 1], [2, 1], [7, MFXVALUES - 7 + 128]].map(([o, n]) => changeMessage(key, d, at + o, n, ctx.deviceId)) }),
    one('mfxOn', 1, 1, 'Switch', 'Multi effect', { options: ONOFF, control: 'switch' }),
    ...range(32, (i) => one(`mfx${i}`, MFXVALUES + 4 * i, 4, `Value ${i + 1}`, 'Multi effect', { nibbles: 4, bias: 32768, min: -32768, max: 32767, dynamic: (d) => { const p = type(d)[5][i]; if (!p || p[0] === 'None') return { hidden: true, label: `Value ${i + 1}` }; const [label, min, max, , rule] = p; return { label, min, max, ...ui(rule, min, max) }; } })),
    ...range(4, (i) => [
      one(`mfxSrc${i}`, 7 + 2 * i, 1, `Control ${i + 1} Source`, 'Control', { options: SOURCES, lineStart: true }), one(`mfxSens${i}`, 8 + 2 * i, 1, `Control ${i + 1} Sens`, 'Control', { bias: 64, min: -63, max: 63, format: sg }),
      one(`mfxTo${i}`, 15 + i, 1, `Control ${i + 1} Assign`, 'Control', { options: [[0, 'Off'], [1, '1'], [2, '2'], [3, '3'], [4, '4']], dynamic: (d) => ({ options: [[0, 'Off'], ...named(type(d)[4], 1)] }) }),
    ]).flat(),
  ];
}
const blocksOf = (key) => { const seen = {}; return OBJECTS[key].blocks.map((b) => ({ ...b, i: seen[b.k] ? seen[b.k]++ + 1 : ((seen[b.k] = 1), '') })); };
const block = (key, k, nth = 0) => blocksOf(key).filter((b) => b.k === k)[nth];
const FEET9 = ["16'", "5-1/3'", "8'", "4'", "2-2/3'", "2'", "1-3/5'", "1-1/3'", "1'"];
const bars = (key, k, feet) => { const b = block(key, k); return feet.map((label, i) => ({ key: `bar${i}`, section: 'organ', group: 'Drawbars', label, offset: b.at + i, len: 1, min: 0, max: 8, control: 'drawbar', send: (_v, ctx, d) => changeMessage(key, d, b.at + i, 1, ctx.deviceId) })); };
export const MFXAT = { treble: block('treble', 'tre').at + 0x102, orch1: block('orch1', 'o1').at + 0x41, orch2: block('orch2', 'o2').at + 0x41, ochord: block('ochord', 'oc').at + 0x41, ofbass: block('ofbass', 'of').at + 0x33 };
const TONEAT = { orch1: block('orch1', 'o1').at + 12, orch2: block('orch2', 'o2').at + 12, obass: block('obass', 'tb').at + 12, ochord: block('ochord', 'tc').at + 12, ofbass: block('ofbass', 'tf').at + 12 };

// ---- set. A note of a drum link carries the name of the sound that the chosen drum set has there
export const DRUMSET = OBJECTS.set.head + 0x56;
const drumList = DRUM_NAMES.map((l) => [[-1, 'Off'], ...l.map((t, i) => [i, `${noteName(i)} ${t}`])]);
// a macro is a whole effect: the unit does not fill in the other settings when a message changes it, so the editor sends them
const CHORUS = [[0, 64, 0, 112, 3, 5, 0, 0], [0, 64, 5, 80, 9, 19, 0, 0], [0, 64, 8, 80, 3, 19, 0, 0], [0, 64, 16, 64, 9, 16, 0, 0], [0, 64, 64, 127, 2, 24, 0, 0], [0, 64, 112, 127, 1, 5, 0, 0], [0, 43, 0, 127, 0, 127, 0, 0], [0, 64, 80, 127, 0, 127, 0, 0]];
const DELAY = [[0, 97, 1, 1, 127, 0, 0, 18, 80, 0], [0, 106, 1, 1, 127, 0, 0, 64, 80, 0], [0, 115, 1, 1, 127, 0, 0, 64, 72, 0], [0, 83, 1, 1, 127, 0, 0, 64, 72, 0], [0, 105, 12, 24, 0, 125, 60, 64, 74, 0], [0, 109, 12, 24, 0, 125, 60, 64, 71, 0], [0, 115, 12, 24, 0, 120, 64, 64, 73, 0], [0, 93, 12, 24, 0, 120, 64, 64, 72, 0], [0, 109, 12, 24, 0, 114, 60, 64, 61, 36], [0, 110, 21, 32, 97, 127, 67, 64, 40, 0]];
const REVERB = [[0, 3, 64, 80, 0, 0], [1, 4, 64, 56, 0, 0], [2, 0, 64, 64, 0, 0], [3, 4, 64, 72, 0, 0], [4, 0, 64, 64, 0, 0], [5, 1, 43, 80, 0, 0], [6, 0, 64, 32, 40, 0], [7, 0, 64, 64, 32, 0]];
export const MACROS = { reverb: { at: 0x1e, order: [0x18, 0x19, 0x1d, 0x1a, 0x1b, 0x1c], rows: REVERB }, chorus: { at: 0x27, order: [0x1f, 0x26, 0x20, 0x21, 0x22, 0x23, 0x24, 0x25], rows: CHORUS }, delay: { at: 0x32, order: [0x28, 0x29, 0x2a, 0x2b, 0x2c, 0x2d, 0x2e, 0x31, 0x2f, 0x30], rows: DELAY } };
const macro = (m) => ({ relayout: true, get: (d) => d[1 + m.at], set: (d, v) => { d[1 + m.at] = v; m.rows[v]?.forEach((x, i) => { d[1 + m.order[i]] = x; }); }, send: (_v, ctx, d) => [m.at, ...m.order].map((a) => changeMessage('set', d, 1 + a, 1, ctx.deviceId)), help: 'Sets the other values of this effect' });
const setParams = [...rows('set', block('set', 'com'), (r) => { for (const m of Object.values(MACROS)) if (r.at === m.at) return { ...r, more: macro(m) }; if (r.at === 0x56) return { ...r, more: { relayout: true } }; return r; }), ...rows('set', block('set', 'sc2'))].map((p) => (p.rule === 'drum' ? { ...p, dynamic: (d) => ({ options: drumList[d[DRUMSET]] ?? drumList[0] }) } : p));
// `send` of a macro replaces the single one of rows()
for (const p of setParams) { const m = Object.values(MACROS).find((x) => p.offset === 1 + x.at); if (m) p.send = macro(m).send; }

// ---- registers of the reeds
const trebleParams = [...rows('treble', block('treble', 'tre')), ...mfx('treble', MFXAT.treble)];
const bassRow = (r) => (r.section === 'fb' ? null : r), FB = { bas: { 0x3f: ['Status', "16'"], 0x21: ['Reed Type', "16'"], 0x35: ['Level', "16'"], 0x40: ['Status', "8'"] }, bch: { 0x21: ['Reed Type', "8'"], 0x35: ['Level', "8'"] } };
const freeRow = (k) => (r) => { const f = FB[k][r.at]; if (f) return { ...r, label: f[0], group: f[1], section: 'reeds' }; if (r.section === 'reeds') return null; if (r.section === 'midi') return k === 'bch' ? null : { ...r, group: 'MIDI' }; return r; };
const bassParams = ['bas', 'bch'].flatMap((k) => rows('bass', block('bass', k), bassRow));
const fbassParams = ['bas', 'bch'].flatMap((k) => rows('fbass', block('fbass', k), freeRow(k)));
fbassParams.sort((a, b) => ["16'", "8'"].indexOf(a.group) - ["16'", "8'"].indexOf(b.group));

// ---- registers of the orchestras and of the organ
const wheel = (key) => ['vc', 'vr'].flatMap((k) => rows(key, block(key, k), (r) => ({ ...r, section: 'organ' })));
const onlyWheel = (key, list) => list.map((p) => ({ ...p, dynamic: (d) => ({ hidden: !isWheel(d, TONEAT[key]) }) }));
const orch = (key, k, own, feet) => [tone(key, TONEAT[key], own), ...rows(key, block(key, k)), ...(MFXAT[key] ? mfx(key, MFXAT[key]) : []), ...(feet ? onlyWheel(key, [...bars(key, feet.length === 2 ? 'dp' : 'dl', feet), ...wheel(key)]) : [])];
const VOL = OBJECTS.organ.blocks.at(-1).at;
const organParams = [...bars('organ', 'vu', FEET9), { key: 'volume', section: 'organ', group: 'Tone', label: 'Volume', offset: VOL, len: 1, bias: 64, ...ui(10, -41, 40), send: (_v, ctx, d) => changeMessage('organ', d, VOL, 1, ctx.deviceId) }, ...rows('organ', block('organ', 'vu')), ...wheel('organ')];

// ---- system and MIDI
const systemParams = [...rows('system', block('system', 'tune')), ...rows('system', block('system', 'glob'), (r) => (r.at === 0x47 ? null : r.at === AUTOOFF ? { ...r, more: { help: 'Disabled: the unit asks on its display. Answer it there first, the unit waits' } } : r.at === 0x57 ? { ...r, group: 'User programs' } : r.at === 0x71 ? { ...r, more: { help: 'A change can end the USB connection. Connect again after it' } } : r)), ...rows('system', block('system', 'scale')), ...range(3, (i) => rows('system', block('system', 'user', i), (r) => ({ ...r, group: `User ${i + 1}` }))).flat()];
/** The parts with a MIDI channel of their own: [name, channel, Expression to MIDI] (places in the MIDI block) */
export const PARTS = [['Accordion', 0x0c, 0x15], ['Orchestra 1/Organ', 0x10, 0x17], ['Orchestra 2', 0x3f, 0x40], ['Bass/Free Bass', 0x0d, 0x16], ['Chord', 0x0e, null], ['Orchestra Bass', 0x0f, 0x18], ['Orchestra Chord', 0x12, 0x22], ['Orchestra Free Bass', 0x13, 0x23], ['Drum', 0x3e, 0x2c]];
const midiParams = rows('midi', block('midi', 'midi'), (r) => { const i = PARTS.findIndex((p) => p[1] === r.at || (p[2] !== null && p[2] === r.at)); if (i < 0) return { ...r, section: 'messages', ...(r.at < 3 ? { more: { help: 'On: the unit does not select a set from here' } } : {}) }; const chan = PARTS[i][1] === r.at; return { ...r, section: `part${i}`, group: PARTS[i][0], label: chan ? 'Channel' : 'Expression to MIDI', ...(PARTS[i][2] === 0x16 && !chan ? { label: 'Expression to MIDI' } : {}) }; });

export const PARAMS_OF = { set: setParams, treble: trebleParams, bass: bassParams, fbass: fbassParams, orch1: orch('orch1', 'o1', [0]), organ: organParams, orch2: orch('orch2', 'o2', [0]), obass: orch('obass', 'ob', [2], ["16'", "8'"]), ochord: orch('ochord', 'oc', [1], FEET9), ofbass: orch('ofbass', 'of', [1], FEET9), system: systemParams, midi: midiParams };

// ------------------------------------------------------------------ names
export const NAMES = { set: [1 + 16, 8], treble: [2, 8], bass: [2, 13], fbass: [2, 13], organ: [block('organ', 'vc').at, 8] };
export const nameOf = (key, d) => (NAMES[key] ? readText(d, ...NAMES[key]).trimEnd() : TONEAT[key] ? toneName(d, TONEAT[key]) : '');
/** Where the unit keeps the name (or the tone) of register n: [address, bytes]. */
export function nameAddress(key, s, n) { const [at, len] = NAMES[key] ?? [TONEAT[key], 4], b = OBJECTS[key].blocks.find((x) => at >= x.at && at < x.at + x.n); return [addressOf(key, b, s, n) + at - b.at, len]; }
export const setName = (s) => (s < 100 ? String(s + 1) : 'Working set');
