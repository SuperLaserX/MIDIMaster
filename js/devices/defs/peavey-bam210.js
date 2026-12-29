// Peavey BAM 210: modelling bass amp. Built from the MIDI chapter of the operation manual, not checked on an amp.
// Messages, reading, storing and files: peavey-amps-common.js. See docs/devices/peavey-bam210.md.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { ON_OFF, SIZE, MADE, G_SIZE, bitsOf, clampTo, field, globalParams, knob, makeAmp, opts, putBits } from './peavey-amps-common.js';

const UNIT = 'BAM 210', FAMILY = 'peavey-bam210', num = (v) => typeof v === 'number' && Number.isFinite(v), NONE = 255;
/** The manual prints numbers 0, 1 and 7; the others follow its table, which is the knob clockwise. */
export const MODELS = ['Red', '360', 'TVS', 'Fliptop', 'B-Man', 'Peavey Max', 'West Coast', 'Freddie K'];
const CABINETS = ['2x10 (Red)', '1x18 (360)', '8x10 (TVS)', '1x15 (Fliptop)', '2x12 (B-Man)', 'BAM 2x10, no modelling', '4x10 (West Coast)', 'Alloy 4x10 (Freddie K)'], EFFECTS = ['Chorus', 'Flanger', 'Phaser', 'Octave', 'Synth', 'Fretless', 'Funk wah', 'Distortion'];
/** For each effect: the two knobs, then the two values that hide behind the USER button (null: it has none). */
const KNOBS = [['Speed', 'Depth', null, 'Crossover'], ['Speed', 'Depth', 'Delay time', 'Crossover'], ['Speed', 'Depth', null, null], ['Dry level', 'Octave level', 'Tone', null], ['Sensitivity', 'Mix', 'Frequency', 'Resonance'], ['Sensitivity', 'Mix', 'Frequency', 'Resonance'], ['Sensitivity', 'Mix', 'Frequency', 'Resonance'], ['Pre gain', 'Post gain', 'Low rolloff', 'Dry level']];
const G = { model: 'Amp model', on: 'Switched on', amp: 'Gain and tone', fx: 'Effect' }, two = [['1', 'off', 0], ['2', 'on', 1]], SCALE = '17 is 5 on the knob';
export const model = (d) => d[0] & 15, cabinet = (d) => d[0] >> 4, effect = (d) => d[0x15], isOn = (d, i) => d[0x1e] >> i & 1;
const nameOf = (d) => { const m = MODELS[model(d)] ?? `Model ${model(d)}`; return cabinet(d) === model(d) ? m : `${m}, ${(CABINETS[cabinet(d)] ?? 'other').replace(/ \(.*|,.*/, '')} cabinet`; };
const pair = (key, label, group, at, help, more, sw) => two.map(([n, t, i]) => knob(`${key}${n}`, label, group, at + i, `${help}. Plays while ${sw} is ${t}`, more)), named = (i) => ({ dynamic: (d) => ({ label: KNOBS[effect(d)]?.[i] ?? ['Speed / Adj', 'Depth'][i] }) });
const zeroOff = { min: 0, format: (v) => (v ? String(v) : 'Off'), parse: (t) => (/off/i.test(t) ? 0 : Number.parseInt(t, 10)) };
/** 255 stands for "no such value"; with it the control is hidden. */
const tweak = (key, i) => knob(key, `Tweak ${i + 1}`, G.fx, 0x16 + i, 'On the amp: hold USER and turn a knob of the effect', { max: 25, dynamic: (d) => { const label = KNOBS[effect(d)]?.[2 + i]; return label && d[0x16 + i] !== NONE ? { label } : { hidden: true }; } });
const chooseEffect = (d, v) => { if (v === effect(d)) return; d[0x15] = v; for (const i of [0, 1]) d[0x16 + i] = KNOBS[v]?.[2 + i] ? 13 : NONE; };
export const params = [
  field('amp', 'Amp', G.model, 0, [0, 4], opts(MODELS), 'The amp sets its own cabinet and overdrive with it', { control: 'list', set: (d, v) => { if (v !== model(d)) d[MADE] = 1; putBits(d, 0, 0, 4, v); putBits(d, 0, 4, 4, v); } }), field('cab', 'Cabinet', G.model, 0, [4, 4], opts(CABINETS), 'The amp switches the tweeter with it', { control: 'list' }),
  field('comp', 'Compressor', G.on, 1, [4, 1], ON_OFF, 'Its squeeze and level are knobs of the amp only', { control: 'switch' }), field('drive', 'Analog overdrive', G.on, 1, [5, 1], ON_OFF, 'Off: Pre gain does nothing', { control: 'switch' }), field('tweeter', 'Tweeter', G.on, 1, [6, 1], ON_OFF, 'The horn for the highest sounds', { control: 'switch' }),
  field('boost', 'Boost', G.on, 0x1e, [0, 1], ON_OFF, 'On: the second gain and tone settings play', { control: 'switch' }), field('fxOn', 'Effect', G.on, 0x1e, [2, 1], ON_OFF, 'Switches the effect', { control: 'switch' }), field('fxAlt', 'Effect alternate', G.on, 0x1e, [3, 1], ON_OFF, 'On: the second effect settings play', { control: 'switch' }),
  ...pair('pre', 'Pre gain', G.amp, 3, `Input level: how much the amp distorts. Works with Analog overdrive. ${SCALE}`, {}, 'Boost'), ...pair('low', 'Low', G.amp, 5, `Tone control. ${SCALE}`, {}, 'Boost'), ...pair('mid', 'Mid', G.amp, 7, `Tone control. ${SCALE}`, {}, 'Boost'), ...pair('shift', 'Mid shift', G.amp, 9, `Moves the frequency of Mid. ${SCALE}`, {}, 'Boost'), ...pair('high', 'High', G.amp, 0x0b, `Tone control. ${SCALE}`, {}, 'Boost'), ...pair('post', 'Post gain', G.amp, 0x0d, `Volume of the preset. ${SCALE}`, { min: 0 }, 'Boost'),
  { key: 'fx', label: 'Type', group: G.fx, offset: 0x15, options: opts(EFFECTS), control: 'list', get: effect, set: chooseEffect, help: 'The amp sets the two hidden values with it' }, tweak('tweak1', 0), tweak('tweak2', 1),
  ...pair('speed', 'Speed / Adj', G.fx, 0x11, 'First knob of the effect', { max: 25, ...named(0) }, 'Effect alternate'), ...pair('depth', 'Depth', G.fx, 0x13, 'Second knob of the effect', { max: 25, ...zeroOff, ...named(1) }, 'Effect alternate'),
];
const by = new Map(params.map((p) => [p.key, p]));
const layout = [{ group: G.model }, { group: G.on, wide: true }, { group: G.amp, wide: true, rows: two.map(([n, t]) => ({ label: `Boost ${t}`, keys: ['pre', 'low', 'mid', 'shift', 'high', 'post'].map((k) => k + n) })) }, { group: G.fx, wide: true, rows: [{ label: 'Effect', keys: ['fx', 'tweak1', 'tweak2'] }, ...two.map(([n, t]) => ({ label: `Alternate ${t}`, keys: [`speed${n}`, `depth${n}`] }))] }];

/** A preset with the editor's own values. set: {key: value}. */
export function init(set = {}) { const d = new Uint8Array(SIZE); d[MADE] = 1; d[1] = 0x40; for (let a = 3; a < 0x0f; a++) d[a] = 17; d.set([9, 9, 10, 10, 0, NONE, 13], 0x11); for (const [k, v] of Object.entries(set)) by.get(k).set(d, v); return d; }

// ------------------------------------------------------------------ translator. The amp tells no hertz: rates are positions of the knob
const pos = (v, max, min = 1) => Math.max(0, Math.min(1, (v - min) / (max - min))), KEY = ['modulation', 'modulation', 'modulation', 'pitch', 'filter', 'filter', 'wah', 'overdrive'];
export function toCommon(d0) {
  const d = Uint8Array.from(d0), b = isOn(d, 0), a = isOn(d, 3), e = {}, data = Array.from(d), k = KEY[effect(d)], first = pos(d[0x11 + a], 25), second = d[0x13 + a] / 25; e.distortion = { type: MODELS[model(d)] ?? 'Amp', drive: bitsOf(d, 1, 5, 1) ? pos(d[3 + b], 33) : 0, level: d[0x0d + b] / 33 };
  if (bitsOf(d, 1, 4, 1)) e.compressor = { type: 'Compressor', level: 1 };
  if (isOn(d, 2) && k && second) e[k] = { type: EFFECTS[effect(d)], ...(k === 'modulation' ? { rate: first, depth: second, level: 1 } : k === 'pitch' ? { semitones: -12, cents: -1200, level: second } : k === 'overdrive' ? { drive: first, level: second } : { sensitivity: first, level: second }) };
  return { model: COMMON_MODEL, kind: 'effect', name: nameOf(d), tone: { bass: 2 * pos(d[5 + b], 33) - 1, treble: 2 * pos(d[0x0b + b], 33) - 1 }, effects: e, extra: { family: FAMILY, model: UNIT, data, match: hashBytes(data) } };
}
const plain = (t) => String(t ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
export function fromCommon(c) {
  const r = emptyReport(), x = c?.extra; if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === SIZE) { r.mapped.push('Preset (exact)'); return { data: Uint8Array.from(x.data), report: tidy(r) }; }
  const d = init(), fx = c?.effects ?? {}, live = (e) => e && (e.level ?? 1) > 0, both = (key, v) => { if (num(v)) for (const n of '12') { const p = by.get(key + n); p.set(d, clampTo(p.min + v * (p.max - p.min), p.min, p.max)); } }, amp = live(fx.distortion) ? fx.distortion : null;
  if (amp) { const t = String(amp.type ?? ''), same = MODELS.findIndex((m) => plain(m) === plain(t)), drive = amp.drive ?? 0.5, m = same >= 0 ? same : drive > 0.3 ? 2 : 5; by.get('amp').set(d, m); by.get('drive').set(d, +(drive > 0)); if (drive > 0) both('pre', drive); both('post', amp.level); (same >= 0 ? r.mapped : r.approximated).push(same >= 0 ? 'Amp' : `Amp: ${MODELS[m]}`); } else { by.get('amp').set(d, 5); r.approximated.push('Amp: Peavey Max, the amp is always on'); }
  if (num(c?.tone?.bass)) both('low', (c.tone.bass + 1) / 2); if (num(c?.tone?.treble)) both('high', (c.tone.treble + 1) / 2); if (live(fx.compressor)) { by.get('comp').set(d, 1); r.approximated.push('Compressor: set its knobs on the amp'); }
  const want = [], down = (e) => (e.cents ?? 100 * (e.semitones ?? 0)) <= -1100; for (const [k, e] of Object.entries(fx)) { if (!live(e) || k === 'distortion' || k === 'compressor') continue; const t = String(e.type ?? ''), i = k === 'modulation' || k === 'chorus' ? (/flang/i.test(t) ? 1 : /phas|vibe/i.test(t) ? 2 : /trem|rot|lesl|pan/i.test(t) ? -1 : 0) : k === 'pitch' ? (/octav/i.test(t) || down(e) ? 3 : -1) : k === 'filter' ? (/fretless/i.test(t) ? 5 : /synth/i.test(t) ? 4 : /auto|env|wah|touch/i.test(t) ? 6 : -1) : k === 'wah' ? 6 : k === 'overdrive' ? 7 : -1; if (i < 0) r.dropped.push(`Effect ${t || k}`); else want.push([i, e, t]); }
  want.slice(1).forEach(([i, , t]) => r.dropped.push(`${t || EFFECTS[i]}: the amp has one effect`)); if (want.length) { const [i, e] = want[0]; by.get('fx').set(d, i); by.get('fxOn').set(d, 1); both('speed', e.rate ?? e.sensitivity ?? (i === 7 ? e.drive : undefined)); both('depth', i < 3 ? e.depth ?? 0.4 : e.level ?? 0.5); r.approximated.push(`Effect: ${EFFECTS[i]}`); } return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ definition
const demo = (i) => init({ amp: i & 7, comp: i & 1, drive: +(i % 3 === 0), pre1: 6 + i, post2: 28, fx: (i * 3) & 7, fxOn: i >> 1 & 1, depth1: i, boost: i >> 2 & 1 });
/** What a model brings with it, for the simulator: its cabinet, the tweeter and the overdrive. */
const bring = (d, keep) => { const x = Uint8Array.from(d), m = model(d); if (!keep) { putBits(x, 0, 4, 4, m); putBits(x, 1, 5, 1, +[2, 3, 4].includes(m)); putBits(x, 1, 6, 1, +[0, 6].includes(m)); } return x; };
const kit = makeAmp({
  UNIT, PRODUCT: 0x11, footIsOld: true, params, nameOf, init: () => init(), toCommon, fromCommon, layout, demo, model: bring, spare: { 1: 0x8f, 2: 0xff, 0x0f: 0xff, 0x10: 0xff, 0x18: 0xff, 0x19: 0xff, 0x1a: 0xff, 0x1b: 0xff, 0x1c: 0xff, 0x1d: 0xff, 0x1e: 0xf2 }, reread: (p) => ['amp', 'cab', 'fx'].includes(p.key),
  afterModel: (d) => [[0, 0, 4], [0, 4, 4], [1, 4, 3], [0x15], ...[0x16, 0x17].filter((a) => d[a] !== NONE).map((a) => [a])], follow: (d, a, was) => { if (a === 0x15 && was !== d[0x15]) { const v = d[0x15]; d[0x15] = was; chooseEffect(d, v); } },
  globals: globalParams({ foot: 'PFC 4B', stereo: false, tuner: 'bass', gateHelp: 'Turn the bass up, damp the strings, then raise this until the noise stops' }), initGlobals: () => { const g = new Uint8Array(G_SIZE); g.set([0, 0, 1, 0, 0, 0, 5]); return g; },
  globalLayout: ['Presets', 'MIDI', 'Noise gate', 'Tuner'].map((group) => ({ group })),
  coverage: 'Edits every value of a preset, the settings, and stores the 16 user presets with a copy of what they replace. Built from the operation manual, not checked on an amp. The numbers of the models 2 to 6 follow the table of the manual, which prints only 0, 1 and 7. Factory presets are read while they play. Input trim, compressor knobs and volume have no messages.',
});
export const def = kit.def, simulate = kit.simulator;
export default def;
export const _test = { ...kit, by, params, MODELS, bitsOf, NONE };
