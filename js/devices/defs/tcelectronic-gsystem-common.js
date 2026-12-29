// TC Electronic G-System (OS 4.5): messages, memory, linked values and the simulator. Proven with the OS in an emulator; see docs/devices/tcelectronic-gsystem.md.
//
// A preset is 516 bytes: 20 characters, a zero, then 165 words of 24 bits, the low byte first. A few words are packed, then come the effects (the number of
// values, then the values), then the modifiers. The unit limits a value when it uses it, and so do val() and the controls; tidyPreset() does it before a store.
import { BLOCKS, LIMITS, TARGETS, TEXTS } from './tcelectronic-gsystem-data.js';

export const range = (n) => Array.from({ length: n }, (_, i) => i), clampTo = (v, a, b) => Math.max(a, Math.min(b, Math.round(v)));
export const equal = (a, b) => a?.length === b?.length && Array.prototype.every.call(a, (v, i) => v === b[i]);
export const NAME = 20, SIZE = 516, WORDS = 165, FACTORY = 100, USERS = 200, PLACES = FACTORY + USERS, SETTINGS_WORDS = 480, SETTINGS_SIZE = 3 * SETTINGS_WORDS, MODEL = 0x55, KEYS = Object.keys(BLOCKS);
export const NAMES = Object.fromEntries(KEYS.map((k) => [k, BLOCKS[k].names]));
const signed = (v, bits = 24) => (v << (32 - bits)) >> (32 - bits), signed24 = (v) => signed(v);

// ------------------------------------------------------------------ the words of a preset
export const word = (d, i) => { const o = NAME + 1 + 3 * i; return signed24(d[o] | d[o + 1] << 8 | d[o + 2] << 16); }, setWord = (d, i, v) => { const o = NAME + 1 + 3 * i; d[o] = v & 255; d[o + 1] = v >> 8 & 255; d[o + 2] = v >> 16 & 255; };
const charOf = (c) => (c < 32 || c > 126 ? 32 : c), textBytes = (t) => { const s = String(t ?? '').slice(0, NAME).trimEnd(); return range(NAME).map((i) => (i < s.length ? charOf(s.charCodeAt(i)) : 0)); };
/** The name as the unit shows it: a zero ends it, what follows is left over from an older name. */
export const nameOf = (d) => { const c = Array.from(d.slice(0, NAME)), end = c.indexOf(0); return String.fromCharCode(...(end < 0 ? c : c.slice(0, end)).map(charOf)).trim(); }, setName = (d, t) => { d.set(textBytes(t), 0); d[NAME] = 0; return d; };
/** Place n (0-99 factory, 100-299 user) as the display writes it. */
export const placeName = (n) => { const bank = Math.floor((n < FACTORY ? n : n - FACTORY) / 5); return `${n < FACTORY ? `${bank < 10 ? 'A' : 'B'}${bank % 10}` : String(bank).padStart(2, '0')}-${n % 5 + 1}`; };

/** Single bits and small numbers in words 0-2: [word, shift, bits, signed], the value of object 1 that they are. */
export const GLOBAL = { routing: [0, 0, 2], boost: [0, 2, 1], boostLevel: [0, 4, 4], relay: [0, 8, 1], loop1: [0, 9, 1], loop2: [0, 10, 1], loop3: [0, 11, 1], loop4: [0, 12, 1], insert: [0, 13, 1], jackB: [0, 16, 4], jackA: [0, 20, 4], left: [2, 0, 12, true], right: [2, 12, 12, true] };
const LIVE = { routing: 0, boost: 10, boostLevel: 11, relay: 16, jackB: 17, jackA: 18, loop1: 19, loop2: 20, loop3: 21, loop4: 22, insert: 23, left: 26, right: 27 };
const bits = (d, k) => { const [w, at, n, neg] = GLOBAL[k], v = word(d, w) >> at & ((1 << n) - 1); return neg ? signed(v, n) : v; };
export const MODIFIERS = { at: 125, count: 38, first: 20, fresh: 0xc8c800 }, BOOST_MOST = 10;
/** A value of the whole preset, by its key in GLOBAL. */
export const whole = (d, k) => (k === 'left' || k === 'right' ? clampTo(bits(d, k), -100, 0) : k === 'boostLevel' ? Math.min(bits(d, k), BOOST_MOST) : bits(d, k));
export const setWhole = (d, k, v) => { const [w, at, n] = GLOBAL[k], mask = (1 << n) - 1; setWord(d, w, (word(d, w) & ~(mask << at)) | (v & mask) << at); };
/** The state of the MIDI CC of switch n (0-17). */
export const ccOn = (d, n) => word(d, 1) >> n & 1, setCcOn = (d, n, v) => setWord(d, 1, (word(d, 1) & ~(1 << n)) | (v ? 1 << n : 0));

// ------------------------------------------------------------------ the effects
export const ON = Object.fromEntries(KEYS.map((k) => [k, { gate: 0, eq: 9 }[k] ?? 1]));
const rawVal = (d, k, i) => word(d, BLOCKS[k].at + 1 + i);
export const typeOf = (d, k) => (NAMES[k].length ? clampTo(rawVal(d, k, 0), 0, NAMES[k].length - 1) : 0), limitsOf = (k, type) => LIMITS[k].tables[LIMITS[k].of[type]];
/** A value of an effect as the unit uses it. */
export const val = (d, k, i) => { const l = limitsOf(k, typeOf(d, k))[i]; return l ? clampTo(rawVal(d, k, i), l[0], l[1]) : 0; }, setVal = (d, k, i, v) => setWord(d, BLOCKS[k].at + 1 + i, v);
export const isOn = (d, k) => val(d, k, ON[k]) === 1, setOn = (d, k, v) => setVal(d, k, ON[k], v ? 1 : 0), rowsOf = (d, k) => { const t = typeOf(d, k); return BLOCKS[k].rows.filter((r) => r[5].includes(t)); };

/** Beats of a note length: 1/4 is one beat, D a dotted note, T a triplet; 0 for "Ignore". */
export const beats = (t) => { const m = /^(\d+)(?:\/(\d+))?([DT])?$/.exec(t); return m ? (4 * Number(m[1]) / Number(m[2] || 1)) * ({ D: 1.5, T: 2 / 3 }[m[3]] ?? 1) : 0; };
/** What the unit makes of a note length: a time in ms, and a place in its list of speeds (80 for each factor of 10, 104 is 1 Hz). */
export const noteTime = (tap, b, min, max) => clampTo(tap * b, min, max), noteSpeed = (tap, b) => clampTo(104 + Math.trunc(80 * Math.log10(1000 / (tap * b)) + 0.5), 0, 208);
/** Note lengths: tempo at place `tempo` sets `value`. `also`: a second place that the unit keeps the same. */
export const NOTED = [
  { k: 'mod', types: range(9), tempo: 3, value: 4, speed: true }, { k: 'mod', types: [9, 10], tempo: 3, value: 6, speed: true }, { k: 'mod', types: [9, 10], tempo: 4, value: 7, speed: true },
  { k: 'flt', types: [0, 1, 2], tempo: 3, value: 10, speed: true }, { k: 'flt', types: [3, 4, 5], tempo: 3, value: 6, speed: true }, { k: 'flt', types: [6, 7, 8], tempo: 3, value: 12, speed: true },
  { k: 'dly', types: [0, 1, 3, 4, 5], tempo: 5, value: 2 }, { k: 'dly', types: [2], tempo: 5, value: 26 }, { k: 'dly', types: [6], tempo: 6, value: 3 }, { k: 'dly', types: [6], tempo: 7, value: 4 },
];
/** Places of the delay that are one value: the single delays use the first, the dual delay the second. The unit loads a preset with the first in both, also a dual delay. */
const TWINS = [[2, 3], [5, 6], [9, 10], [12, 13]], DUAL = 6;
/** Makes them equal after a change. */
export function pair(d, k) { if (k === 'dly') { const dual = typeOf(d, k) === DUAL; for (const [a, b] of TWINS) if (dual && a !== 12) setVal(d, k, a, val(d, k, b)); else setVal(d, k, b, val(d, k, a)); } return d; }
const notesOf = (n) => TEXTS[n.k === 'dly' ? 'dtempo' : 'tempo'][1];
/** Sets the speed or the time from the note length, as the unit does when you choose one, or when the tempo changes. tempo: the tap tempo of the unit. */
export function follow(d, tempo, only = null) { for (const n of NOTED) { const t = typeOf(d, n.k); if ((only && n !== only) || !n.types.includes(t)) continue; const b = beats(notesOf(n)[val(d, n.k, n.tempo)]); if (!b) continue; const [min, max] = limitsOf(n.k, t)[n.value]; setVal(d, n.k, n.value, n.speed ? clampTo(noteSpeed(tempo, b), min, max) : noteTime(tempo, b, min, max)); pair(d, n.k); } return d; }
const FIRST = { cmp: { 2: -20, 3: 6, 4: 7, 5: 16, 7: 8, 8: 5 }, flt: { Order: 0, 'High cut': 45, Resonance: 40, Sensitivity: 5, 'Highest frequency': 45, Speed: 104, Sweep: 50, 'Middle vowel': 3, 'High vowel': 6, Brightness: 50 }, mod: { Speed: 104, 'Speed 1': 90, 'Speed 2': 160, Depth: 40, 'High cut': 60, Mix: 50, Width: 50, 'Chorus delay': 100, 'Feedback high cut': 60, Attack: 1000, Release: 1000 }, pit: { Mix: 50, 'Voice left': 10, 'Voice right': -10, 'Pan 1': -50, 'Pan 2': 50, Pitch: 8, Delay: 20 }, rev: { 2: 20, 3: 20, 5: 4, 6: 3, 8: 2, 13: 25 }, gate: { 2: -60, 3: 40, 4: 100 }, dly: { 2: 400, 3: 400, 4: 400, 8: 500, 9: 30, 10: 30, 11: 30, 15: 60, 17: -50, 18: 50, 19: 30, 21: 100, 23: -25, 24: 10, 25: 200, 26: 400 }, eq: { 1: 28, 2: 9, 4: 36, 5: 9, 7: 48, 8: 9 } };
/** A plain value for each place of a type. */
function fresh(d, k, keep = {}) { const t = typeOf(d, k), rows = rowsOf(d, k); limitsOf(k, t).forEach(([min, max], i) => { if ((i === 0 && NAMES[k].length) || i === ON[k]) return; const label = rows.find((r) => r[0] === i)?.[1], v = keep[label] ?? FIRST[k][label] ?? FIRST[k][i] ?? 0; setVal(d, k, i, clampTo(i === 2 && (k === 'mod' || k === 'flt') && !label ? 500 : v, min, max)); }); const n = limitsOf(k, t).length; setWord(d, BLOCKS[k].at, n); for (let i = n; i < BLOCKS[k].size; i++) setVal(d, k, i, -1); return pair(d, k); }
/** How many modifiers an effect has. */
const slotsOf = (k) => (TARGETS[k] ? { flt: 4, cmp: 3, mod: 5, pit: 8, dly: 10, rev: 4 }[k] : 0);
/** Another type: its modifiers are free then. Where its places have another meaning, values with the same name go along, the others become plain. */
export function setType(d, k, type) { if (type !== typeOf(d, k)) range(slotsOf(k)).forEach((i) => setWord(d, MODIFIERS.at + TARGETS[k].first + i, MODIFIERS.fresh)); const old = typeOf(d, k), keep = Object.fromEntries(rowsOf(d, k).map((r) => [r[1], val(d, k, r[0])])), same = LIMITS[k].of[old] === LIMITS[k].of[type]; setVal(d, k, 0, type); if (!same) fresh(d, k, keep); return pair(d, k); }
const countOf = (d, k) => limitsOf(k, typeOf(d, k)).length;

/** Modifier m (0-37): source and three points in percent. A word that the unit does not take is a modifier without a source. */
export function modifier(d, m) { const x = word(d, MODIFIERS.at + m) & 0xffffff, w = x === 0xffffff || (x & 7) > 5 || x === 0xc8ffff || x === 0xc800c8 ? MODIFIERS.fresh : x; return [w & 7, ...[3, 10, 17].map((s) => Math.min(100, w >> s & 127))]; }
export const setModifier = (d, m, [source, min, mid, max]) => setWord(d, MODIFIERS.at + m, source | min << 3 | mid << 10 | max << 17);

export function initPreset(name = 'Init') {
  const d = setName(new Uint8Array(SIZE), name); setWord(d, 0, 8); setWord(d, 163, 0xc8ffff); setWord(d, 164, 0xc800c8); range(MODIFIERS.count).forEach((m) => setModifier(d, m, [0, 0, 50, 100])); for (const k of KEYS) fresh(d, k); return tidyPreset(d);
}
/** The preset as the unit can keep it: the right numbers of values, every value in its limits. The unit does not check what it stores. */
export function tidyPreset(from) {
  const d = Uint8Array.from(from); d[NAME] = 0; setWord(d, 0, (word(d, 0) & 0xff3fff) | 8); setWord(d, 1, word(d, 1) & 0x3ffff); for (const k of ['boostLevel', 'left', 'right']) setWhole(d, k, whole(d, k));
  for (const k of KEYS) { const n = countOf(d, k), had = rawCount(d, k); range(BLOCKS[k].size).forEach((i) => setVal(d, k, i, i >= n ? -1 : i >= had ? clampTo(0, ...limitsOf(k, typeOf(d, k))[i]) : val(d, k, i))); setWord(d, BLOCKS[k].at, n); }
  for (const [a, b] of TWINS) setVal(d, 'dly', b, val(d, 'dly', a)); range(MODIFIERS.count).forEach((m) => setModifier(d, m, modifier(d, m))); return d;
}
const rawCount = (d, k) => word(d, BLOCKS[k].at);
/** Is this a preset of this unit? The numbers of values say it. */
export const sound = (d) => d?.length === SIZE && !!(d[21] & 8) && KEYS.every((k) => { const n = rawCount(d, k); return n >= 5 && n <= BLOCKS[k].size; });

// ------------------------------------------------------------------ messages
const HEAD = [0xf0, 0x00, 0x20, 0x1f]; export const idOf = (ctx) => (ctx?.deviceId ?? 0) & 0x7f;
const sum = (a) => a.reduce((x, v) => x + v, 0) & 127, split = (d) => Array.from(d).flatMap((v) => [v >> 4, v & 15]), nibbles = (v) => [20, 16, 12, 8, 4, 0].map((s) => (v & 0xffffff) >> s & 15), hi = (n) => [n >> 7, n & 127];
const msg = (id, ...a) => Uint8Array.from([...HEAD, id, MODEL, ...a, 0xf7]);
/** A preset for a user place, or as the unit sends it. */
export const presetMessage = (id, n, d) => { const x = split(d); return msg(id, 0x20, 1, ...hi(n), ...x, sum(x)); };
export const settingsMessage = (id, d) => { const x = split(d); return msg(id, 0x20, 2, 0, 0, ...x, sum(x)); };
export const request = (id, n) => msg(id, 0x45, 1, ...hi(n)), settingsRequest = (id) => msg(id, 0x45, 2, 0, 0);
/** Values of an object, from place `at`: works at once. */
export const write = (id, obj, at, values) => msg(id, 0x22, obj, ...hi(at), ...values.flatMap(nibbles));
/** In Editor Mode the unit takes over a stored preset; without it, the place is damaged. In it the unit ignores program changes, so it goes off again. */
export const EDITOR = 29, editorMode = (id, on) => write(id, 1, EDITOR, [on ? 1 : 0]);
/** The unit stores the preset in use in place n, with this name. */
export const keepMessage = (id, n, name) => msg(id, 0x30, ...hi(n), ...textBytes(name));
export const deleteMessage = (id, n) => msg(id, 0x28, ...hi(n), 1);
/** The answer for an empty place. It looks like a delete message: never send it back. */
export const emptyMessage = (id, n) => msg(id, 0x28, ...hi(n), 0, 1), isEmpty = (b, n) => { const m = parse(b); return m?.what === 'empty' && m.n === n; };
export const isOurs = (b) => b?.length > 7 && HEAD.every((v, i) => b[i] === v) && b[5] === MODEL && b[b.length - 1] === 0xf7 && Array.prototype.every.call(b.slice(1, -1), (v) => v < 128);
/** {what: preset, empty, settings, ask, askSettings, write, read, keep, delete, broken, other; id, n, data}. A preset message without the marks of a preset is broken. */
export function parse(raw) {
  if (!isOurs(raw)) return null; const op = raw[6], a = Array.from(raw.slice(7, -1)), id = raw[4], broken = { what: 'broken', id }, n = a[1] << 7 | a[2];
  if (op === 0x45) return a.length !== 3 ? broken : a[0] === 2 ? { what: 'askSettings', id } : { what: 'ask', id, n, all: a[0] === 0 };
  if (op === 0x28) return a.length === 3 ? { what: 'delete', id, n: a[0] << 7 | a[1], count: a[2] } : a.length === 4 ? { what: 'empty', id, n: a[0] << 7 | a[1] } : broken; if (op === 0x30) return a.length === 2 + NAME ? { what: 'keep', id, n: a[0] << 7 | a[1], name: nameOf(a.slice(2)) } : broken;
  if (op === 0x47) return a.length === 5 ? { what: 'read', id, obj: a[0], at: n, count: a[3] << 7 | a[4] } : broken;
  if (op === 0x22) { const v = a.slice(3); if (!v.length || v.length % 6 || v.some((x) => x > 15)) return broken; return { what: 'write', id, obj: a[0], at: n, values: range(v.length / 6).map((i) => signed24(v.slice(6 * i, 6 * i + 6).reduce((x, y) => x << 4 | y, 0))) }; }
  if (op !== 0x20) return { what: 'other', id, op }; const x = a.slice(3, -1), size = { 1: SIZE, 2: SETTINGS_SIZE }[a[0]]; if (x.length !== 2 * size || x.some((v) => v > 15) || sum(x) !== a[a.length - 1]) return broken;
  const data = Uint8Array.from(range(size), (i) => x[2 * i] << 4 | x[2 * i + 1]); if (a[0] === 2) return settingWord(data, 0) === signed24(0xa5a000) && settingWord(data, 1) === 267 ? { what: 'settings', id, data } : broken; return n < PLACES && sound(data) ? { what: 'preset', id, n, data } : broken;
}

// ------------------------------------------------------------------ the preset in use, as live values
const LIVE_ORDER = ['cmp', 'flt', 'mod', 'pit', 'rev', 'gate', 'dly', 'eq'], TEMPO_PLACE = { flt: 2, dly: 8 };
const blockValues = (d, k, tempo) => { const l = range(countOf(d, k)).map((i) => val(d, k, i)); if (k in TEMPO_PLACE) l[TEMPO_PLACE[k]] = tempo; return l; };
/** Is this message the type of an effect? */
export const isType = (m) => m?.what === 'write' && m.at === 0 && m.values.length === 1 && KEYS.some((k) => BLOCKS[k].obj === m.obj && NAMES[k].length);
/** Times and speeds that have a note length, once more: the unit counts them itself when the note length arrives. */
const again = (id, d, k) => { const t = typeOf(d, k); return NOTED.filter((n) => n.k === k && n.types.includes(t) && val(d, k, n.tempo)).map((n) => write(id, BLOCKS[k].obj, n.value, [val(d, k, n.value)])); };
/** The messages that set one effect. With another type: the type first, then all values, then its modifiers, which the unit frees when a type arrives. */
export const blockMessages = (id, d, k, tempo, type = true) => { const l = blockValues(d, k, tempo), obj = BLOCKS[k].obj, m = TARGETS[k]; if (!NAMES[k].length) return [write(id, obj, 0, l)]; return type ? [write(id, obj, 0, [l[0]]), write(id, obj, 0, l), ...again(id, d, k), ...(m ? [write(id, 13, MODIFIERS.first + m.first, range(slotsOf(k)).map((i) => word(d, MODIFIERS.at + m.first + i)))] : [])] : [write(id, obj, 1, l.slice(1)), ...again(id, d, k)]; };
export const valueMessages = (id, d, k, i) => { const twin = k === 'dly' && typeOf(d, k) === DUAL ? TWINS.find(([a, b]) => b === i && a !== 12)?.[0] : undefined; return [i, ...(twin === undefined ? [] : [twin])].map((at) => write(id, BLOCKS[k].obj, at, [val(d, k, at)])); }, wholeMessage = (id, d, k) => write(id, 1, LIVE[k], [whole(d, k)]), ccMessage = (id, d) => write(id, 1, 15, [word(d, 1) & 0x3ffff]);
export const modifierMessage = (id, d, m) => write(id, 13, MODIFIERS.first + m, [word(d, MODIFIERS.at + m)]), nameMessage = (id, d) => write(id, 5, S.name, textBytes(nameOf(d)));
/** Everything of a preset, heard at once and not stored. */
export function liveMessages(id, from, tempo) {
  const d = tidyPreset(from), w = (k) => whole(d, k); return [
    write(id, 1, 0, [w('routing')]), write(id, 1, 10, [w('boost'), w('boostLevel')]), ccMessage(id, d), write(id, 1, 16, ['relay', 'jackB', 'jackA', 'loop1', 'loop2', 'loop3', 'loop4', 'insert'].map(w)), write(id, 1, 26, [w('left'), w('right')]),
    ...LIVE_ORDER.flatMap((k) => blockMessages(id, d, k, tempo)), write(id, 13, MODIFIERS.first, range(MODIFIERS.count).map((m) => word(d, MODIFIERS.at + m))), nameMessage(id, d)];
}

// ------------------------------------------------------------------ the settings: words of 24 bits, the high byte first, with the preset in use behind them
export const settingWord = (d, i) => signed24(d[3 * i] << 16 | d[3 * i + 1] << 8 | d[3 * i + 2]), setSettingWord = (d, i, v) => { d[3 * i] = v >> 16 & 255; d[3 * i + 1] = v >> 8 & 255; d[3 * i + 2] = v & 255; };
/** First word of each object in the settings message. Object 1 has places 0-28 there. */
export const PART = { 5: [2, 267], 1: [269, 29], 13: [299, 59] }, STATE = { cmp: 358, flt: 368, mod: 384, pit: 399, rev: 419, gate: 435, dly: 441, eq: 469 };
export const setting = (d, obj, i) => settingWord(d, PART[obj][0] + i), setSetting = (d, obj, i, v) => setSettingWord(d, PART[obj][0] + i, v);
/** Places of object 5 (settings) and object 1 (levels and locks). */
export const S = { dialA: 0, tapMaster: 3, tempo: 4, tunerOut: 5, tunerMode: 6, tunerRef: 7, angle: 8, pedals: 9, volMaster: 13, expMaster: 14, channel: 15, pcIn: 16, pcOut: 17, bank: 18, id: 19, clock: 20, encoders: 21, tapCC: 24, killDry: 25, map: 26, switches: 226, edited: 244, preset: 245, name: 246, end: 266 };
export const L = { routingLock: 1, input: 2, inputGain: 3, loopLevel: 4, headroom: 5, volume: 6, volumePos: 7, output: 8, tuner: 9, boostMost: 12, boostLock: 13, eqLock: 14, insertLock: 24, relayLock: 25, factoryLock: 28 };
export const tempoOf = (d) => clampTo(setting(d, 5, S.tempo), 200, 2000);
/** The preset in use, out of the settings message. */
export function presetInUse(s) {
  const d = initPreset(); range(NAME).forEach((i) => { d[i] = setting(s, 5, S.name + i) & 127; }); const cut = d.indexOf(0); if (cut >= 0) d.fill(0, cut, NAME + 1);
  for (const [k, at] of Object.entries(LIVE)) setWhole(d, k, setting(s, 1, at)); setWord(d, 1, setting(s, 1, 15) & 0x3ffff);
  for (const k of KEYS) range(BLOCKS[k].size).forEach((i) => setVal(d, k, i, settingWord(s, STATE[k] + 1 + i))); for (const k of KEYS) setWord(d, BLOCKS[k].at, countOf(d, k)); range(MODIFIERS.count).forEach((m) => setWord(d, MODIFIERS.at + m, setting(s, 13, MODIFIERS.first + m))); return tidyPreset(d);
}
/** Puts a preset into the settings message, as the unit does. */
export function placeInUse(s, from) {
  const d = tidyPreset(from); textBytes(nameOf(d)).forEach((c, i) => setSetting(s, 5, S.name + i, c)); for (const [k, at] of Object.entries(LIVE)) setSetting(s, 1, at, whole(d, k)); setSetting(s, 1, 15, word(d, 1));
  for (const k of KEYS) { setSettingWord(s, STATE[k], countOf(d, k)); blockValues(d, k, tempoOf(s)).forEach((v, i) => setSettingWord(s, STATE[k] + 1 + i, v)); } range(MODIFIERS.count).forEach((m) => setSetting(s, 13, MODIFIERS.first + m, word(d, MODIFIERS.at + m))); return s;
}
export const switchWord = (kind, style, number = 0) => kind | style << 8 | number << 16;
export function initSettings() {
  const s = new Uint8Array(SETTINGS_SIZE); setSettingWord(s, 0, 0xa5a000); setSettingWord(s, 1, 267); setSettingWord(s, 298, 59);
  for (const [k, v] of Object.entries({ tempo: 500, tunerRef: 440, angle: 50, channel: 17, pcIn: 1, encoders: 16, tapCC: 19 })) setSetting(s, 5, S[k], v); [1, 2].forEach((i) => setSetting(s, 5, S.encoders + i, 16 + i)); range(USERS).forEach((i) => setSetting(s, 5, S.map + i, i < 128 ? i : -1));
  [[16, 0, 0], [16, 0, 1], [16, 0, 2], [16, 0, 3], [16, 0, 4], [20], [21], [2], [1], [11], [12], [17], [22], [13], [14], [10], [15], [18]].forEach(([kind, style = 0, n = 0], i) => setSetting(s, 5, S.switches + i, switchWord(kind, style, n)));
  for (const [k, v] of Object.entries({ loopLevel: 10, headroom: 2, boostMost: 6 })) setSetting(s, 1, L[k], v); range(20).forEach((i) => setSetting(s, 13, i, [0, 200, 400, 0][i % 4])); return placeInUse(s, initPreset());
}

// ------------------------------------------------------------------ simulator
const DEMO = [['Morning Reverb', { rev: 1 }], ['Dotted Lead', { cmp: 0, dly: 1, rev: 3 }], ['Slow Univibe', { mod: 9 }], ['Two Steps Up', { pit: 0, dly: 0 }], ['Quack Quack', { flt: 4, cmp: 2 }], ['Left And Right', { dly: 4, mod: 1 }], ['Harbour Tremolo', { mod: 7, rev: 0 }], ['Backwards Room', { dly: 2, rev: 2 }], ['Third Above', { pit: 4, rev: 1 }], ['Talking Box', { flt: 7, mod: 5 }], ['Octave Below', { pit: 1, cmp: 1 }], ['Ducking Echo', { dly: 5, eq: 0, gate: 0 }]];
export function demoPreset(n) { const [name, fx] = DEMO[n % DEMO.length], d = initPreset(`${name}${n >= DEMO.length ? ` ${1 + Math.floor(n / DEMO.length)}` : ''}`); for (const [k, t] of Object.entries(fx)) { if (NAMES[k].length) setType(d, k, t); setOn(d, k, true); } if ('eq' in fx) { setVal(d, 'eq', 0, -3); setVal(d, 'eq', 6, 4); } return tidyPreset(d); }
/** A unit for demo mode and the tests, by the rules that the OS follows. The first twelve user places are full. */
export function simulate() {
  const st = { id: 0, places: range(PLACES).map((n) => (n < FACTORY ? demoPreset(n) : n < FACTORY + 12 ? setName(demoPreset(n + 5), `My Preset ${n - 99}`) : null)), settings: initSettings(), editor: 0, damaged: 0 }; placeInUse(st.settings, st.places[0]);
  const mine = (id) => id === 0 || id === 0x7f || id === st.id, reply = (m) => { const r = Uint8Array.from(m); r[4] = 0x7f; return r; };
  function set(obj, at, values) {
    const s = st.settings; if (obj === 1 && at === EDITOR) { st.editor = values[0] ? 1 : 0; return; } const key = KEYS.find((k) => BLOCKS[k].obj === obj);
    if (!key) { if (!PART[obj]) return; values.forEach((v, i) => { if (at + i < PART[obj][1]) setSetting(s, obj, at + i, v); }); if (obj === 5 && at <= S.tempo && at + values.length > S.tempo) placeInUse(s, follow(presetInUse(s), tempoOf(s))); return; }
    let d = presetInUse(s); if (NAMES[key].length && at === 0) { setType(d, key, clampTo(values[0], 0, NAMES[key].length - 1)); range(slotsOf(key)).forEach((i) => setWord(d, MODIFIERS.at + TARGETS[key].first + i, MODIFIERS.fresh)); } const n = countOf(d, key); values.forEach((v, i) => { if (at + i < n && (at + i || !NAMES[key].length)) setVal(d, key, at + i, v); }); if (values.length === 1) { pair(d, key); for (const x of NOTED) if (x.k === key && (x.tempo === at)) follow(d, tempoOf(s), x); } placeInUse(s, tidyPreset(d));
  }
  return {
    state: st,
    handle(b) {
      if (b[0] === 0xf0 && b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 2, 0, 0x20, 0x1f, MODEL, 0, 0, 0, 0, 0, 4, 5, 0xf7])];
      const m = b[0] === 0xf0 ? parse(b) : null; if (!m || !mine(m.id)) return []; const empty = (n) => reply(emptyMessage(st.id, n));
      if (m.what === 'ask') return m.n >= PLACES ? [] : [st.places[m.n] ? reply(presetMessage(st.id, m.n, st.places[m.n])) : empty(m.n)]; if (m.what === 'askSettings') return [reply(settingsMessage(st.id, st.settings))];
      if (m.what === 'write') set(m.obj, m.at, m.values); if (m.what === 'preset' && m.n >= FACTORY) { if (st.editor) st.places[m.n] = tidyPreset(m.data); else { st.damaged++; st.places[m.n] = m.data; } }
      if (m.what === 'keep' && m.n >= FACTORY && m.n < PLACES) st.places[m.n] = setName(presetInUse(st.settings), m.name); if (m.what === 'delete' && m.n >= FACTORY) { if (m.n >= PLACES) st.places.fill(null, FACTORY); else st.places.fill(null, m.n, Math.min(PLACES, m.n + m.count)); } return [];
    },
  };
}
export { BLOCKS, LIMITS, TARGETS, TEXTS };
