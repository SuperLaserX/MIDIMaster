// TC Electronic M-One (and M-One XL): two effect engines. Built from TC's "M-One MIDI specification" (2.00 of 2002) and the owner's manual;
// not checked on a unit. Messages, storing and files: tcelectronic-rack-common.js. See docs/devices/tcelectronic-mone.md.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { KIND, NAME, NOTES, RATIOS, TIMES, clampTo, decay, equal, freq80, fromCc, nameOf, nearest, num, opts, rack, range, setName, setWord, speed, timeText, word } from './tcelectronic-rack-common.js';

const UNIT = 'M-One', SYSTEM = 2, LINKED = 4;
export const ROUTINGS = ['Dual send/return', 'Parallel', 'Parallel/serial', 'Serial', 'Stereo linked', 'Dual mono'];
export const TYPES = ['Hall reverb', 'Room reverb', 'Plate 1 reverb', 'Plate 2 reverb', 'Spring reverb', 'Live reverb', 'Ambient reverb', 'One-tap delay', 'Two-tap delay', 'Classic chorus', '4-voice chorus', 'Classic flanger', '4-voice flanger', 'Detune', 'Pitch shifter', 'Parametric EQ', 'Compressor', 'Limiter', 'Gate', 'De-esser', 'Triangle tremolo', 'Square tremolo', 'Vintage phaser', 'Smooth phaser'];

// ------------------------------------------------------------------ the algorithms, as the specification lists them: [number, label, kind, lowest, highest, start value]
const LISTS = { size: ['Small', 'Medium', 'Large', 'XL (M-One XL)'], hallmod: ['Off', 'Smooth', 'Vintage'], onoff: ['Off', 'On'], slope: ['3 dB/oct', '6 dB/oct', '9 dB/oct', '12 dB/oct'], width: ['0.1 oct', '0.125 oct', '0.16 oct', '0.2 oct', '0.25 oct', '0.32 oct', '0.4 oct', '0.5 oct', '0.63 oct', '0.8 oct', '1 oct', '1.25 oct', '1.6 oct', '2 oct', '2.5 oct', '3.2 oct', '4 oct'], ratio: RATIOS, knee: ['Soft', 'Hard'], lowmid: ['Low', 'Mid'], lowhigh: ['Low', 'High'], time: TIMES.map((_, i) => timeText(i)) };
const FX = (n) => [n, 'Effect level', 'pct', 0, 100, 100], SPEED = [0, 'Speed', 'speed', 0, 208, 104], DEPTH = [1, 'Depth', 'pct', 0, 100, 50];
const reverb = (most, mod, small = false) => [[0, 'Decay', 'sec', 1, most, 50], [1, 'Pre delay', 'ms', 0, 100, 10], ...(small ? [] : [[2, 'Size', 'size', 0, 3, 1]]), [3, 'High cut', 'hz80', 112, 240, 200], [4, 'High color', 'plus', -50, 50, 0], [5, 'Low color', 'plus', -50, 50, 0], ...(small ? [] : [[6, 'Reflection level', 'db', -100, 0, -6], [7, 'Reverb level', 'db', -100, 0, 0], ...(mod ? [[8, 'Modulation', mod, 0, LISTS[mod].length - 1, 0]] : []), [9, 'Modulation speed', 'plus', -25, 25, 0], [10, 'Modulation depth', 'plus', -25, 25, 0]]), FX(11)];
const pitch = (most) => [1, 2].flatMap((n) => [[n - 1, `Pitch ${n}`, 'cent', -most, most, 0], [n + 1, `Level ${n}`, 'db', -100, 0, 0], [n + 3, `Pan ${n}`, 'pan', -50, 50, n === 1 ? -50 : 50], [n + 5, `Delay ${n}`, 'ms', 0, 100, 0]]).concat([FX(8)]), DELAY = 'steps', phaser = (list) => [SPEED, DEPTH, [2, 'Range', list, 0, 1, 0], [3, 'Feedback', 'pct', -100, 100, 0], FX(4)];
const threshold = (low) => [0, 'Threshold', 'db', low, 0, -20], RATIO = [1, 'Ratio', 'ratio', 0, 15, 9], GAIN = [4, 'Gain', 'gain', -100, 30, 0];
export const ROWS = [
  reverb(240, 'hallmod'), reverb(65, 'onoff'), reverb(240), reverb(240, 'onoff'), reverb(240, null, true), reverb(240), reverb(65),
  [[0, 'Delay', 'ms', 0, 4000, 400], [2, 'Offset', 'ms', 0, 200, 0], [3, 'Feedback', 'pct', 0, 100, 25], [7, 'Pan', 'pan', -50, 50, 0], [9, 'High cut', 'hz80', 56, 240, 240], [10, 'Low cut', 'hz80', 0, 216, 0], FX(11)],
  [[0, 'Delay 1', 'ms', 0, 4000, 400], [3, 'Feedback 1', 'pct', 0, 100, 25], [5, 'Level 1', 'db', -100, 0, 0], [7, 'Pan 1', 'pan', -50, 50, -50], [1, 'Delay 2', 'ms', 0, 4000, 600], [4, 'Feedback 2', 'pct', 0, 100, 25], [6, 'Level 2', 'db', -100, 0, 0], [8, 'Pan 2', 'pan', -50, 50, 50], [2, 'Offset', 'ms', 0, 200, 0], [9, 'High cut', 'hz80', 56, 240, 240], [10, 'Low cut', 'hz80', 0, 216, 0], FX(11)],
  [SPEED, DEPTH, [2, 'Delay', DELAY, 0, 250, 100], FX(3)], [SPEED, DEPTH, FX(3)], [SPEED, DEPTH, [2, 'Feedback', 'pct', -100, 100, 30], [3, 'Delay', DELAY, 0, 250, 50], FX(4)], [SPEED, DEPTH, [2, 'Feedback', 'pct', -100, 100, 30], FX(4)], pitch(50), pitch(1200),
  [[0, 'Low shelf frequency', 'hz80', 0, 192, 80], [1, 'Low shelf slope', 'slope', 0, 3, 1], [2, 'Low shelf gain', 'db10', -120, 120, 0], ...[1, 2, 3].flatMap((n) => [[3 * n, `Band ${n} frequency`, 'hz80', 0, 240, 80 + 40 * n], [3 * n + 1, `Band ${n} width`, 'width', 0, 16, 10], [3 * n + 2, `Band ${n} gain`, 'db10', -120, 120, 0]]), [12, 'High shelf frequency', 'hz80', 112, 240, 200], [13, 'High shelf slope', 'slope', 0, 3, 1], [14, 'High shelf gain', 'db10', -120, 120, 0], FX(15)],
  [threshold(-90), RATIO, [2, 'Knee', 'knee', 0, 1, 0], [3, 'Release', 'dbs', 10, 100, 50], GAIN, FX(5)], [threshold(-90), [1, 'Ratio', 'ratio', 0, 15, 15], [2, 'Attack', 'time', 0, 15, 3], [3, 'Release', 'time', 11, 26, 16], GAIN, FX(5)], [threshold(-90), RATIO, [2, 'Attack', 'time', 1, 15, 3], [3, 'Release', 'time', 11, 26, 16], FX(5)], [threshold(-60), RATIO, [2, 'Frequency', 'hz80', 136, 240, 200], [3, 'Attack', 'time', 1, 13, 3], [4, 'Release', 'time', 13, 26, 16], FX(5)],
  [SPEED, DEPTH, FX(2)], [SPEED, DEPTH, FX(2)], phaser('lowmid'), phaser('lowhigh'),
];
const FXKIND = { steps: { format: (v) => `${v}` } };

// ------------------------------------------------------------------ the preset: words 0-1 the algorithms, 2 routing, 3 feed to engine 2, 4-10 reserved, then 16 values for each engine
const WORDS = 43, SLOT = (e, i) => 11 + 16 * e + i;
const algo = (d, e) => clampTo(word(d, e), 0, 127), linked = (d) => word(d, 2) === LINKED, rowsOf = (d, e) => ROWS[algo(d, e)] ?? [];
/** With Stereo linked both engines have the same algorithm and the same values. */
function mirror(d) { if (linked(d)) { setWord(d, 1, word(d, 0)); for (const i of range(16)) setWord(d, SLOT(1, i), word(d, SLOT(0, i))); } return d; }
function setAlgo(d, e, v) { setWord(d, e, v); for (const i of range(16)) setWord(d, SLOT(e, i), 0); for (const r of ROWS[v] ?? []) setWord(d, SLOT(e, r[0]), r[5]); return mirror(d); }
const setValueOf = (d, e, i, v) => mirror(setWord(d, SLOT(e, i), v));

const SET = [
  [0, 'input', 0, 2, 0], [1, 'outRange', 0, 3, 3], [2, 'clock', 0, 2, 0], [3, 'inRange', 0, 1, 0], [4, 'dither', 0, 3, 0], [5, 'outLevel', -100, 0, 0, 70], [6, 'digitalGain', -100, 6, 0, 71], [7, 'inLevel', -5, 7, -5], [8, 'mix', 0, 100, 100, 73], [9, 'balance', 0, 100, 50, 74], [10, 'sync', 0, 1, 0], [11, 'bypass1', 0, 1, 0], [12, 'bypass2', 0, 1, 0], [13, 'bank', 0, 2, 1], [14, 'channel', 0, 17, 17], [15, 'cc', 0, 1, 1], [17, 'tapTime', 0, 4000, 500], [18, 'tapEngine', 0, 2, 2], [19, 'tapNote', 0, 15, 0], [21, 'bypassMode', 0, 2, 0], [22, 'pedal', 0, 3, 0], [23, 'tapUnit', 0, 1, 0], [26, 'routingLock', 0, 1, 0], [16, 'id', 0, 127, 0],
].map(([id, key, min, max, first, cc]) => ({ id, key, min, max, first, ...(cc ? { cc } : {}) }));
const CONTROLLERS = [[70, 'outLevel'], [71, 'digitalGain'], [72, 'inLevel'], [73, 'mix'], [74, 'balance'], [75, 'bypass1'], [76, 'bypass2'], [77, 'tapNote']], FEED_CC = 78;
const R = rack({
  UNIT, MODEL: 0x44, FACTORY: 100, USERS: 100, MORE: 100, WORDS, SYSTEM, SET, CONTROLLERS, ITEMS: 15, ZERO: true, labelOf: (page, i) => `engine ${page + 1}, value ${i}`, USER_LABEL: 'User 1-100 (M-One XL: factory 101-200)', MORE_LABEL: 'User 1-100 of the M-One XL', MENU: 'UTILITY menu', CHANNEL_NEED: 'the levels in the settings and the page to follow the unit.',
});
export const { SIZE, parse, presetMessage, askPreset, askValue, setValue, initSettings } = R;
export function initPreset(name = 'Init', { type1 = 0, type2 = 7, routing = 1, feed = 0, set = {} } = {}) { const d = setName(new Uint8Array(SIZE), name); setWord(d, 2, routing); setWord(d, 3, feed); setAlgo(d, 0, type1); if (routing !== LINKED) setAlgo(d, 1, type2); for (const [k, v] of Object.entries(set)) { const [e, i] = k.split('.').map(Number); setValueOf(d, e, i, v); } return d; }

// ------------------------------------------------------------------ the controls
const GROUPS = ['Engine 1', 'Engine 2'], TIME_HELP = 'A tapped tempo with a note length (Settings, Tap note) sets the time instead', HELP = {
  Decay: 'Time until the reverb is gone. The seconds come from the ranges in the manual', 'Pre delay': 'Time between the first reflections and the reverb', Size: 'Pattern of the first reflections. Only the M-One XL has XL', 'High color': 'Decay of the high frequencies', 'Low color': 'Decay of the low frequencies', 'Modulation speed': 'Difference from the best speed for this reverb', 'Modulation depth': 'Difference from the best depth for this reverb', Offset: 'Moves the delay of the right channel', Speed: 'Speed of the modulation', Ratio: 'How strong the effect is above (gate: below) the threshold', Release: 'Time until the effect stops', Attack: 'Time until the effect works', Range: 'The frequencies where the phaser works', 'Effect level': 'Level of this engine',
};
export const presetParams = [
  { key: 'routing', label: 'Routing', group: 'Preset', idx: 2, offset: NAME + 5, options: opts(ROUTINGS), get: (d) => clampTo(word(d, 2), 0, 5), set: (d, v) => { setWord(d, 2, clampTo(v, 0, 5)); mirror(d); }, help: 'How the two engines are connected. Stereo linked: engine 2 does the same as engine 1' },
  { key: 'feed', label: 'Engine 2 feed', group: 'Preset', idx: 3, offset: NAME + 7, min: 0, max: 100, format: KIND.pct.format, get: (d) => clampTo(word(d, 3), 0, 100), set: (d, v) => setWord(d, 3, clampTo(v, 0, 100)), help: 'How much of engine 1 goes into engine 2', dynamic: (d) => (word(d, 2) === 2 ? {} : { help: 'Works only with the routing Parallel/serial' }) },
];
/** Effects with controls of their own; the others share the controls that are the same. It keeps the order of the document on the page. */
const APART = { 1: 'room', 6: 'room', 8: 'two', 18: 'gate', 19: 'ess' };
const slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, '');
for (const e of [0, 1]) {
  const follows = (d) => e === 1 && linked(d), FOLLOW = { readOnly: true, help: 'Stereo linked: follows engine 1' }, rows = new Map();
  ROWS.forEach((list, a) => list.forEach((r) => { const k = [r[1] === 'Effect level' ? '' : APART[a] ?? '', ...r.slice(0, 5)].join('|'); if (!rows.has(k)) rows.set(k, { r, types: [] }); rows.get(k).types.push(a); }));
  presetParams.push({ key: `e${e + 1}.type`, label: 'Type', group: GROUPS[e], idx: e, offset: NAME + 2 * e + 1, options: opts(TYPES), get: (d) => algo(d, e), set: (d, v) => setAlgo(d, e, v), help: 'The effect of this engine. A new type starts with values of the editor', dynamic: (d) => ({ ...(algo(d, e) >= TYPES.length ? { options: [...opts(TYPES), [algo(d, e), `Type ${algo(d, e)} (M-One XL)`]] } : {}), ...(follows(d) ? FOLLOW : {}) }) });
  for (const { r, types } of [...rows.values()].sort((a, b) => (a.r[1] === 'Effect level') - (b.r[1] === 'Effect level'))) {
    const [i, label, kind, min, max] = r, list = LISTS[kind], base = `e${e + 1}.${slug(label)}`, key = presetParams.some((p) => p.key === base) ? `${base}.${types[0]}` : base;
    const help = kind === DELAY ? 'In steps of the unit: the manual gives 0-100 ms, the document 0-250' : /^Delay/.test(label) && max === 4000 ? TIME_HELP : HELP[label];
    presetParams.push({ key, label, group: GROUPS[e], engine: e, slot: i, types, idx: SLOT(e, i), offset: NAME + 2 * SLOT(e, i) + 1, get: (d) => clampTo(word(d, SLOT(e, i)), min, max), set: (d, v) => setValueOf(d, e, i, clampTo(v, min, max)), ...(list ? { options: range(max - min + 1).map((n) => [min + n, list[min + n]]) } : { min, max, ...(min < 0 ? { signed: true } : {}), ...(KIND[kind] ?? FXKIND[kind]) }), ...(help ? { help } : {}), dynamic: (d) => (types.includes(algo(d, e)) ? (follows(d) ? FOLLOW : {}) : { hidden: true }) });
  }
  // algorithms that only the M-One XL has: the document does not number them
  for (const i of range(16)) presetParams.push({ key: `e${e + 1}.x${i}`, label: `Value ${i + 1}`, group: GROUPS[e], engine: e, slot: i, types: [], idx: SLOT(e, i), offset: NAME + 2 * SLOT(e, i) + 1, min: -8192, max: 8191, generator: false, get: (d) => word(d, SLOT(e, i)), set: (d, v) => setValueOf(d, e, i, clampTo(v, -8192, 8191)), help: 'An effect that only the M-One XL has: no document names its values', dynamic: (d) => (algo(d, e) >= TYPES.length ? (follows(d) ? FOLLOW : {}) : { hidden: true }) });
}
const byKey = new Map(presetParams.map((p) => [p.key, p]));

// ------------------------------------------------------------------ translator
const FAMILY = 'mone', KEYS = [...Array(7).fill('reverb'), 'delay', 'delay', ...Array(4).fill('modulation'), 'pitch', 'pitch', 'eq', ...Array(4).fill('dynamics'), ...Array(4).fill('modulation')];
const rowAt = (d, e, label) => rowsOf(d, e).find((r) => r[1] === label), read = (d, e, label) => { const r = rowAt(d, e, label); return r ? clampTo(word(d, SLOT(e, r[0])), r[3], r[4]) : undefined; }, ratioOf = (i) => (i === 0 ? 1 : i === 15 ? 100 : Number.parseFloat(RATIOS[i])), OCT = LISTS.width.map((t) => Number.parseFloat(t)), qOf = (oct) => Math.round(100 / (2 * Math.sinh((Math.LN2 / 2) * oct))) / 100;
function effectOf(d, e) {
  const a = algo(d, e), key = KEYS[a], type = TYPES[a]; if (!key) return null; const v = (l) => read(d, e, l), level = v('Effect level') / 100;
  if (key === 'reverb') { const seconds = decay.to(v('Decay')); return [key, { type, seconds, time: Math.min(1, seconds / 10), preDelayMs: v('Pre delay'), preDelay: v('Pre delay') / 500, level }]; }
  if (key === 'delay') { const n = a === 8 ? ' 1' : '', ms = v(`Delay${n}`); return [key, { type, ms, time: ms / 1000, feedback: v(`Feedback${n}`) / 100, level }]; }
  if (key === 'modulation') return [key, { type, rate: v('Speed') / 208, hz: speed.to(v('Speed')), depth: v('Depth') / 100, ...(v('Feedback') === undefined ? {} : { feedback: v('Feedback') / 100 }), level }];
  if (key === 'pitch') return [key, { type, cents: v('Pitch 1'), cents2: v('Pitch 2'), level }];
  if (key === 'eq') return [key, { type: 'EQ', level, bands: [{ name: 'Low', kind: 'low shelf', hz: freq80.to(v('Low shelf frequency')), gain: v('Low shelf gain') / 10 }, ...[1, 2, 3].map((n) => ({ name: `Band ${n}`, kind: 'peak', hz: freq80.to(v(`Band ${n} frequency`)), gain: v(`Band ${n} gain`) / 10, q: qOf(OCT[v(`Band ${n} width`)]) })), { name: 'High', kind: 'high shelf', hz: freq80.to(v('High shelf frequency')), gain: v('High shelf gain') / 10 }] }];
  const s = { type: type.toLowerCase(), threshold: v('Threshold'), ratio: ratioOf(v('Ratio')), ...(v('Attack') === undefined ? {} : { attackMs: TIMES[v('Attack')] }), ...(a === 16 ? { releaseDbs: v('Release') } : { releaseMs: TIMES[v('Release')] }), ...(v('Gain') === undefined ? {} : { gain: v('Gain') }), ...(v('Frequency') === undefined ? {} : { hz: freq80.to(v('Frequency')) }) }; return [key, { type: s.type, level, stages: [s] }];
}
export const summary = (d) => [0, 1].map((e) => TYPES[algo(d, e)] ?? `Type ${algo(d, e)}`).join(linked(d) ? ' = ' : ' + ');
export function toCommon(d0) {
  const d = Uint8Array.from(d0), effects = {}; for (const e of linked(d) ? [0] : [0, 1]) { const x = effectOf(d, e); if (!x) continue; if (x[0] === 'dynamics' && effects.dynamics) effects.dynamics.stages.push(...x[1].stages); else effects[effects[x[0]] ? `${x[0]}2` : x[0]] = x[1]; }
  const data = Array.from(d); return { model: COMMON_MODEL, kind: 'effect', name: nameOf(d), effects, extra: { family: FAMILY, model: UNIT, type: summary(d), data, match: hashBytes(data) } };
}
/** One effect of another unit in engine e; false: the M-One has nothing for it. */
function put(d, e, key, x, r) {
  const t = String(x.type ?? ''), same = TYPES.findIndex((n) => n.toLowerCase() === t.toLowerCase()), w = (label, v) => { const row = rowAt(d, e, label); if (row && num(v)) setWord(d, SLOT(e, row[0]), clampTo(v, row[3], row[4])); }, take = (a) => setAlgo(d, e, same >= 0 ? same : a), level = () => w('Effect level', num(x.level) ? 100 * x.level : NaN), hz = (label, v) => { if (v > 0) w(label, freq80.from(v)); };
  if (key === 'reverb') { take(/spring/i.test(t) ? 4 : /plate/i.test(t) ? 2 : /ambien|early/i.test(t) ? 6 : /live|club/i.test(t) ? 5 : /room|studio|chamber/i.test(t) ? 1 : 0); const s = x.seconds ?? (num(x.time) ? 10 * x.time : NaN), most = decay.to(rowAt(d, e, 'Decay')[4]); if (s > most) r.approximated.push(`Decay ${s} s -> ${most} s`); if (s > 0) w('Decay', decay.from(s)); w('Pre delay', x.preDelayMs ?? (num(x.preDelay) ? 500 * x.preDelay : NaN)); level(); }
  else if (key === 'delay') { take(7); const n = algo(d, e) === 8 ? ' 1' : '', ms = x.ms ?? (num(x.time) ? 1000 * x.time : NaN); if (ms > 4000) r.approximated.push(`Delay ${Math.round(ms)} ms -> 4000 ms`); w(`Delay${n}`, ms); if (num(x.feedback)) w(`Feedback${n}`, 100 * Math.abs(x.feedback)); level(); }
  else if (key === 'modulation') { const a = /flang/i.test(t) ? 11 : /phas|vibe/i.test(t) ? 23 : /trem/i.test(t) ? (/square|hard/i.test(t) ? 21 : 20) : /chorus|ensemble/i.test(t) ? (/4|quad|ensemble/i.test(t) ? 10 : 9) : 9; if (same < 0 && !/flang|phas|trem|chorus/i.test(t)) r.approximated.push(`${t || 'Modulation'} as ${TYPES[a]}`); take(a); if (x.hz > 0) w('Speed', speed.from(x.hz)); else if (num(x.rate)) { w('Speed', 208 * x.rate); r.approximated.push('Modulation speed'); } if (num(x.depth)) w('Depth', 100 * x.depth); if (num(x.feedback)) w('Feedback', 100 * x.feedback); level(); }
  else if (key === 'pitch') { const c = num(x.cents) ? x.cents : num(x.semitones) ? 100 * x.semitones : 0, c2 = num(x.cents2) ? x.cents2 : null, a = Math.max(Math.abs(c), Math.abs(c2 ?? 0)) <= 50 ? 13 : 14; take(a); w('Pitch 1', c); w('Pitch 2', c2 ?? (a === 13 ? -c : c)); if (c2 === null && a === 14) w('Level 2', -100); if (Math.abs(c) > 1200) r.approximated.push('Pitch: one octave at most'); level(); }
  else if (key === 'eq') { setAlgo(d, e, 15); let n = 0; const low = x.bands.find((b) => /low/.test(b.kind ?? '')), high = x.bands.findLast((b) => /high/.test(b.kind ?? '')); for (const [b, l] of [[low, 'Low'], [high, 'High']]) if (b) { hz(`${l} shelf frequency`, b.hz); w(`${l} shelf gain`, 10 * b.gain); } for (const b of x.bands) { if (b === low || b === high) continue; if (++n > 3) { r.dropped.push(`EQ ${b.name || 'band'}`); continue; } hz(`Band ${n} frequency`, b.hz); w(`Band ${n} gain`, 10 * b.gain); if (b.q > 0) w(`Band ${n} width`, nearest(OCT, (2 / Math.LN2) * Math.asinh(1 / (2 * b.q)))); } }
  else { const a = /gate|expand|suppress/i.test(t) ? 18 : /de-?ess/i.test(t) ? 19 : /limit/i.test(t) ? 17 : 16; setAlgo(d, e, a); w('Threshold', x.threshold); if (num(x.ratio)) w('Ratio', x.ratio > 90 ? 15 : x.ratio <= 1 ? 0 : 1 + nearest(RATIOS.slice(1, 15).map(Number.parseFloat), x.ratio)); if (x.attackMs > 0) w('Attack', nearest(TIMES, x.attackMs)); if (a === 16) w('Release', x.releaseDbs); else if (x.releaseMs > 0) w('Release', nearest(TIMES, x.releaseMs)); w('Gain', x.gain); if (x.hz > 0) hz('Frequency', x.hz); }
}
export function fromCommon(c) {
  const r = emptyReport(), x = c?.extra; if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === SIZE) { r.mapped.push('Preset (exact)'); const d = Uint8Array.from(x.data); if (c.name && c.name !== nameOf(d)) setName(d, c.name); return { data: d, report: tidy(r) }; }
  const fx = c?.effects ?? {}, live = (e) => (e && (e.level ?? 1) > 0 ? e : null), want = [], used = new Set(), add = (k, as, e) => { used.add(k); if (e) want.push([as, e]); };
  const dyn = fx.dynamics ? 'dynamics' : fx.compressor ? 'compressor' : null, stages = dyn && live(fx[dyn]) ? (Array.isArray(fx[dyn].stages) ? fx[dyn].stages : [{ ...fx[dyn], type: fx[dyn].type || 'compressor' }]) : []; if (dyn) used.add(dyn);
  for (const k of ['reverb', 'delay', 'modulation', 'chorus', 'pitch', 'eq', 'modulation2', 'delay2', 'reverb2', 'pitch2']) { if (!fx[k]) continue; const as = k === 'chorus' ? 'modulation' : k.replace('2', ''), e = live(fx[k]); if (as === 'eq') { const bands = (Array.isArray(e?.bands) ? e.bands : []).filter((b) => num(b?.gain) && b.gain && num(b.hz)); if (bands.length) add(k, 'eq', { ...e, bands }); continue; } add(k, as, e ? { ...(k === 'chorus' ? { type: 'chorus' } : {}), ...e } : null); }
  for (const s of stages) { if (/comp|limit|dyna|gate|expand|suppress|de-?ess/i.test(s?.type ?? '')) want.push(['dynamics', s]); else r.dropped.push(`Effect ${s?.type || 'dynamics'}`); }
  const order = { dynamics: 0, eq: 1, pitch: 2, modulation: 3, delay: 4, reverb: 5 }, fit = want.slice(0, 2).sort((a, b) => order[a[0]] - order[b[0]]); for (const [k, e] of want.slice(2)) r.dropped.push(`${e.type || k}: both engines are in use`);
  const d = initPreset(c?.name || 'Init', { type1: 0, type2: 0, routing: fit.length === 2 && order[fit[0][0]] > 2 ? 1 : 3 }); for (const e of [0, 1]) { if (fit[e]) { put(d, e, fit[e][0], fit[e][1], r); r.mapped.push(TYPES[algo(d, e)]); } else setValueOf(d, e, rowAt(d, e, 'Effect level')[0], 0); }
  for (const k of Object.keys(fx)) if (fx[k] && !used.has(k)) r.dropped.push(`Effect ${k}`); if (!fit.length) r.dropped.push('Nothing the unit has: both engines are silent'); return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ the pages
const CC1 = 16, CC2 = 48;
/** A controller 16-31 or 48-63 as [engine, value number]. */
const slotOfCc = (c) => (c >= CC1 && c < CC1 + 16 ? [0, c - CC1] : c >= CC2 && c < CC2 + 16 ? [1, c - CC2] : null);
function changeValue(d, e, i, v) { const r = rowsOf(d, e).find((q) => q[0] === i); if (r || algo(d, e) >= TYPES.length) setValueOf(d, e, i, r ? clampTo(v, r[3], r[4]) : v); return d; }
function byController(d, c, v) { const s = slotOfCc(c); if (c === FEED_CC) return setWord(d, 3, fromCc(v, 0, 100)); if (!s) return null; const r = rowsOf(d, s[0]).find((q) => q[0] === s[1]); return r ? changeValue(d, s[0], s[1], fromCc(v, r[3], r[4])) : null; }
const presetObject = {
  ...R.presetPart, key: 'preset', page: 'Preset', icon: '◆', label: 'Preset', size: SIZE, init: () => initPreset(), params: presetParams, cols: 4, category: () => 'none', patchKinds: ['effect'], toCommon, fromCommon, layout: [{ group: 'Preset' }, { group: GROUPS[0], wide: true }, { group: GROUPS[1], wide: true }],
  note: 'Changes play at once and are not stored. Store keeps them.',
  sendParam: (p, _v, d, ctx) => {
    const id = R.idOf(ctx); if (p.key === 'routing' || p.key.endsWith('.type')) return Object.assign([presetMessage(id, 0, d)], { sendKey: 'preset:all' }); if (p.key === 'feed') return Object.assign([setValue(id, SYSTEM, 30, p.get(d))], { sendKey: 'preset:feed' });
    return Object.assign((linked(d) ? [0, 1] : [p.engine]).map((e) => setValue(id, e, p.slot, word(d, SLOT(e, p.slot)))), { sendKey: `preset:${p.engine}:${p.slot}` });
  },
  receive: (raw, d, ctx) => {
    const m = parse(raw), out = Uint8Array.from(d); if (m?.what === 'preset') return m.n || !m.sum ? null : m.data;
    if (m?.what === 'value') { if (m.page < SYSTEM) changeValue(out, m.page, m.at, m.v); else if (m.at === 30 && m.v >= 0 && m.v <= 100) setWord(out, 3, m.v); else return null; } else if (raw?.length === 3 && raw[0] === (0xb0 | R.chOf(ctx))) { if (!byController(out, raw[1], raw[2])) return null; const s = slotOfCc(raw[1]); R.askExactly(s ? s[0] : SYSTEM, s ? s[1] : 30); } else return null;
    return equal(out, d) ? null : out;
  },
};
const { setting } = R, onOff = { options: opts(['Off', 'On']) }, LEVEL_HELP = 'Goes out as a controller: MIDI CC must be On';
const settingParams = [
  setting('input', 'Input', 'Input', 'The input that the unit uses', { options: opts(['Analog', 'Digital', 'Analog, left only (M-One XL)']) }), R.inputLevel, setting('digitalGain', 'Digital input gain', 'Input', LEVEL_HELP, { format: KIND.gain.format }), setting('clock', 'Clock', 'Input', 'Digital: the unit follows the digital input. Without a signal there is no sound', { options: opts(['44.1 kHz', '48 kHz', 'Digital']) }),
  setting('outRange', 'Output range', 'Output', 'The highest level of the analog output', { options: opts(['2 dBu', '8 dBu', '14 dBu', '20 dBu']) }), setting('outLevel', 'Output level', 'Output', LEVEL_HELP, { format: KIND.db.format }), setting('mix', 'Mix', 'Output', `Dry sound and effect. ${LEVEL_HELP}`, { format: KIND.pct.format }), setting('balance', 'Effect balance', 'Output', `Engine 1 and engine 2. ${LEVEL_HELP}`, { format: (v) => `${100 - v}:${v}`, parse: (t) => { const q = /:\s*(\d+)/.exec(t); return Number(q ? q[1] : Number.parseFloat(t)); } }), setting('dither', 'Dither', 'Output', 'For a digital recorder with fewer bits', { options: opts(['Off', '20 bits', '16 bits', '8 bits']) }),
  setting('bypass1', 'Bypass engine 1', 'Bypass and pedal', 'On: engine 1 does nothing', onOff), setting('bypass2', 'Bypass engine 2', 'Bypass and pedal', 'On: engine 2 does nothing', onOff), setting('bypassMode', 'Bypass mode', 'Bypass and pedal', '0% mix: only the dry sound. Effect input: the effect can ring out. Effect output: the effect stops at once', { options: opts(['0% mix', 'Effect input', 'Effect output']) }), setting('pedal', 'Pedal', 'Bypass and pedal', 'What the pedal on the back does. The document has no Tap', { options: opts(['Bypass 1', 'Bypass 2', 'Bypass 1 and 2', 'Tap']) }), setting('routingLock', 'Routing lock', 'Bypass and pedal', 'On: presets do not change the routing', onOff),
  setting('tapTime', 'Tap time', 'Tempo', 'The time of one beat. You can type BPM', { format: (v) => (v ? `${v} ms (${Math.round(60000 / v)} BPM)` : '0 ms'), parse: (t) => { const v = Number.parseFloat(String(t).replace(',', '.')); return /bpm/i.test(t) && !/ms/i.test(t) ? Math.round(60000 / v) : v; } }), setting('tapNote', 'Tap note', 'Tempo', 'The note length that the effects take from the tempo. Ignored: the tempo does nothing', { options: opts(['Ignored', ...NOTES.slice(0, 15)]) }), setting('tapEngine', 'Tap for', 'Tempo', 'The engines that follow the tempo', { options: opts(['Engine 1', 'Engine 2', 'Both engines']) }), setting('tapUnit', 'Tempo display', 'Tempo', 'What the display of the unit shows', { options: opts(['ms', 'BPM']) }), setting('sync', 'MIDI clock', 'Tempo', 'On: the tempo follows the MIDI clock', onOff),
  setting('channel', 'MIDI channel', 'MIDI', 'For program changes and controllers', { options: R.channelOptions }), setting('cc', 'Controllers', 'MIDI', 'On: the unit follows controllers', onOff), setting('bank', 'Program changes', 'MIDI', 'The presets that program changes load. Bank select: controller 0 or 32', R.BANK), setting('id', 'SysEx ID', 'MIDI', 'The device ID here follows', { options: range(128).map((n) => [n, String(n)]) }),
];
const settingsObject = { ...R.settingsPart, params: settingParams, layout: [{ group: 'Input' }, { group: 'Output', wide: true }, { group: 'Bypass and pedal', wide: true }, { group: 'Tempo', wide: true }, { group: 'MIDI' }],
  note: 'Changes work at once. If the unit does not tell its levels, mix and balance, start values are shown. They go out only when you change them.' };

// ------------------------------------------------------------------ simulator and definition
const DEMO = [['Hall and Echo', { type1: 0, type2: 7 }], ['Plate and Chorus', { type1: 9, type2: 2, routing: 3 }], ['Two Rooms', { type1: 1, type2: 6, routing: 0 }], ['Spring Tremolo', { type1: 20, type2: 4, routing: 3 }], ['Linked Squeeze', { type1: 16, routing: 4 }], ['Wide Detune', { type1: 13, type2: 8 }], ['Clean Voice', { type1: 19, type2: 3, routing: 3 }], ['Tone and Gate', { type1: 15, type2: 18, routing: 5 }], ['Slow Phaser', { type1: 23, type2: 5, routing: 2, feed: 40 }], ['Octaves', { type1: 14, type2: 12, set: { '0.0': -1200, '0.1': 1200 } }]];
export const demoPreset = (n) => initPreset(`${DEMO[n % 10][0]}${n > 9 ? ` ${1 + Math.floor(n / 10)}` : ''}`, DEMO[n % 10][1]);
/** how: {xl, zero, sum, levels}: other ways in which a unit could answer. */
export const simulate = (how) => R.simulator({ demo: demoPreset, change: (d, page, i, v) => changeValue(d, page, i, v), read: (d, page, i) => word(d, SLOT(page, i)), controller: (st, c, v) => byController(st.edit, c, v) }, how);

export const def = {
  ...R.defPart, simulate: () => simulate(), objects: [presetObject, settingsObject],
  coverage: 'Edits both engines with all 24 effects, the routing and the settings, reads the presets and stores the user presets with a copy of what they replace. Built from TC\'s MIDI specification and the manual, not checked on a unit. For the M-One XL its additional presets are read by their most likely numbers, and its additional effects show plain values.',
  midiNotes: [
    'SysEx F0 00 20 1F <SysEx ID> 44 <type> <data> F7. Numbers have 14 bits, the high seven first; negative numbers are 16384 less.',
    '45 <number> asks for a preset: 0 = what plays, 1-100 factory, 101-200 user. The answer is type 20.',
    '20 00 <number> <64 words> <check>: a preset. Number 0 is heard at once, 101-200 are stored.',
    '22 <0 engine 1, 1 engine 2, 2 system> <item> <value> sets one value, 47 <page> <item> asks for it.',
    'Controllers 16-31 are the values of engine 1, 48-63 of engine 2, 70-78: output level, digital input gain, input level, mix, balance, bypass 1, bypass 2, tap note, feed to engine 2.',
    'Not from the document, but likely: the numbers 201-300 for the user presets of the M-One XL, and the names of some choices.',
  ],
};
export default def;
export const _test = { ...R, SET, SLOT, params: presetParams, byKey, settingParams, algo, linked, word, setWord, presetObject, settingsObject, rowsOf, byController };
