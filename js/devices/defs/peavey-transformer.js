// Peavey Transformer 112 / 212: modelling guitar amps. Built from the MIDI chapter of the owner's manual, not checked on an amp.
// Messages, reading, storing and files: peavey-amps-common.js. See docs/devices/peavey-transformer.md.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { ON_OFF, SIZE, MADE, G_SIZE, bitsOf, clampTo, field, globalParams, knob, makeAmp, opts, putBits, range } from './peavey-amps-common.js';

const UNIT = 'Transformer', FAMILY = 'peavey-transformer', num = (v) => typeof v === 'number' && Number.isFinite(v);
/** The manual prints numbers 0, 1 and 11; the others follow the AMP MODEL knob clockwise. A cabinet has the number of the model that it belongs to. */
export const MODELS = ['Classic Clean', 'Classic Crunch', 'Peavey Hi Gain', 'Peavey Ultra', 'American Clean', 'American Hi Gain', 'American Tweed', 'American Modern', 'British Crunch', 'British Vintage', 'British Hi Gain', 'British Clean'];
const SPEAKERS = ['1x12', '1x12', '4x12', '4x12', '2x12', '1x12', '4x10', '1x12', '4x12', '2x12', '4x12', '2x12'], TYPES = ['Chorus', 'Flanger', 'Phaser', 'Tremolo', 'Rotary speaker'], ACTIVE = [3, 7], FLANGER = 1;
const G = { model: 'Amp model', on: 'Switched on', amp: 'Gain and tone', rev: 'Reverb', mod: 'Modulation', delay: 'Delay' }, BITS = ['Boost', 'Modulation', 'Delay', 'Reverb'];
export const model = (d) => d[0] & 15, cabinet = (d) => d[0] >> 4, type = (d) => d[2] & 15, isOn = (d, i) => d[0x1e] >> i & 1;
const nameOf = (d) => { const m = MODELS[model(d)] ?? `Model ${model(d)}`; return cabinet(d) === model(d) ? m : `${m}, ${SPEAKERS[cabinet(d)] ?? 'other'} cabinet`; };
const TAP = range(16).map((v) => (v === 0 ? 'Tap tempo' : v === 1 ? 'Switches as in the preset' : [2, 4, 8].includes(v) ? `Reserved (${v})` : `Toggle ${BITS.filter((_, i) => v >> i & 1).join(' + ').toLowerCase()}`)), tapShown = opts(TAP).filter(([v]) => ![2, 4, 8].includes(v));
const zeroOff = { min: 0, max: 25, format: (v) => (v ? String(v) : 'Off'), parse: (t) => (/off/i.test(t) ? 0 : Number.parseInt(t, 10)) }, k25 = { max: 25 }, near = (list) => (t) => { const v = Number.parseFloat(t); return Number.isFinite(v) ? list.reduce((a, [n, x]) => (Math.abs(x - v) < Math.abs(a[1] - v) ? [n, x] : a))[0] : null; };
const ms = range(25, 1).map((v) => [v, v / 5]), pct = range(25, 1).map((v) => [v, 4 * v - 4]), scale = range(25, 1).map((v) => [v, (v - 13) / 12 * 50]), hz = range(33, 1).map((v) => [v, 280 + 20 * v]);
const onlyFlanger = { dynamic: (d) => ({ hidden: type(d) !== FLANGER }) }, two = [['1', 'off', 0], ['2', 'on', 1]];
/** Both settings of a knob: the first plays while its switch is off, the second while it is on. */
const pair = (key, label, group, at, help, more, sw) => two.map(([n, t, i]) => knob(`${key}${n}`, label, group, at + i, `${help}. Plays while ${sw} is ${t}`, more)), SCALE = '17 is 5 on the knob';
export const params = [
  field('amp', 'Amp', G.model, 0, [0, 4], opts(MODELS), 'The amp sets its own cabinet and mid frequency with it', { control: 'list', set: (d, v) => { if (v !== model(d)) d[MADE] = 1; putBits(d, 0, 0, 4, v); putBits(d, 0, 4, 4, v); } }), field('cab', 'Cabinet', G.model, 0, [4, 4], MODELS.map((m, i) => [i, `${SPEAKERS[i]} (${m})`]), 'The speaker cabinet of any of the models', { control: 'list' }),
  knob('midShift', 'Mid frequency', G.model, 0x0f, 'Where the mid control works', { dynamic: (d) => (ACTIVE.includes(model(d)) ? { format: (v) => `${280 + 20 * v} Hz`, parse: near(hz) } : { help: 'Where the mid control works. The manual gives numbers in Hz only for Peavey Ultra and American Modern' }) }),
  ...BITS.map((t, i) => field(`on${i}`, t, G.on, 0x1e, [i, 1], ON_OFF, `The ${t.toLowerCase()} switch of the footswitch when the preset loads. On: the second settings play`, { control: 'switch' })), field('tap', 'Tap switch', G.on, 0x1e, [4, 4], tapShown, 'What the tap switch of the footswitch does in EFX mode', { control: 'list', dynamic: (d) => { const v = d[0x1e] >> 4; return [2, 4, 8].includes(v) ? { options: [...tapShown, [v, TAP[v]]] } : {}; } }),
  ...pair('pre', 'Pre gain', G.amp, 3, `Input level: how much the amp distorts. ${SCALE}`, {}, 'Boost'), ...pair('low', 'Low', G.amp, 5, `Tone control. ${SCALE}`, {}, 'Boost'), ...pair('mid', 'Mid', G.amp, 7, `Tone control. ${SCALE}`, {}, 'Boost'), ...pair('high', 'High', G.amp, 9, `Tone control. ${SCALE}`, {}, 'Boost'), ...pair('post', 'Post gain', G.amp, 0x0b, `Volume of the preset. ${SCALE}`, {}, 'Boost'),
  ...pair('reverb', 'Level', G.rev, 0x0d, 'Level of the reverb', { ...zeroOff, max: 33 }, 'Reverb'),
  field('mod', 'Type', G.mod, 2, [0, 4], opts(TYPES), 'The flanger starts with the delay and feedback of the amp', { control: 'list' }), ...pair('rate', 'Rate', G.mod, 0x11, 'Speed. 1 stops a flanger or phaser where it is', k25, 'Modulation'), ...pair('depth', 'Depth', G.mod, 0x13, 'How strong it is', zeroOff, 'Modulation'),
  knob('flFb', 'Flanger feedback', G.mod, 0x15, 'Higher: a sharper sound', { max: 25, format: (v) => `${4 * v - 4}%`, parse: near(pct), ...onlyFlanger }), knob('flTime', 'Flanger delay', G.mod, 0x16, 'The delay that the flanger moves', { max: 25, format: (v) => `${(v / 5).toFixed(1)} ms`, parse: near(ms), ...onlyFlanger }),
  knob('time', 'Time', G.delay, 0x17, 'Higher: longer. The manual gives no unit. A tap replaces it', { max: 255 }), knob('scale', 'Time scale', G.delay, 0x1c, 'Makes the time shorter or longer. A tap sets it to 0%', { max: 25, format: (v) => `${v > 13 ? '+' : ''}${Math.round((v - 13) / 12 * 50)}%`, parse: near(scale) }),
  { key: 'spread', label: 'Stereo separation', group: G.delay, offset: 0x1d, bits: [0, 7], min: 1, max: 25, get: (d) => d[0x1d] & 127, set: (d, v) => { putBits(d, 0x1d, 0, 7, v); }, help: 'How much later the right side comes: 0 to 100 ms, 4 ms a step' }, field('dark', 'Darker repeats', G.delay, 0x1d, [7, 1], ON_OFF, 'Less treble in the repeats, as from a tape', { control: 'switch' }),
  ...pair('fb', 'Feedback', G.delay, 0x18, 'How many repeats', k25, 'Delay'), ...pair('dlev', 'Level', G.delay, 0x1a, 'Level of the repeats', zeroOff, 'Delay'),
];
const by = new Map(params.map((p) => [p.key, p]));
const layout = [{ group: G.model }, { group: G.on }, { group: G.amp, wide: true, rows: two.map(([n, t]) => ({ label: `Boost ${t}`, keys: ['pre', 'low', 'mid', 'high', 'post'].map((k) => k + n) })) }, { group: G.rev, rows: two.map(([n, t]) => ({ label: `Reverb ${t}`, keys: [`reverb${n}`] })) },
  { group: G.mod, wide: true, rows: [{ label: 'Effect', keys: ['mod', 'flFb', 'flTime'] }, ...two.map(([n, t]) => ({ label: `Modulation ${t}`, keys: [`rate${n}`, `depth${n}`] }))] }, { group: G.delay, wide: true, rows: [{ label: 'Time', keys: ['time', 'scale', 'spread', 'dark'] }, ...two.map(([n, t]) => ({ label: `Delay ${t}`, keys: [`fb${n}`, `dlev${n}`] }))] }];

/** A preset with the editor's own values. set: {key: value}. */
export function init(set = {}) { const d = new Uint8Array(SIZE); d[MADE] = 1; for (let a = 3; a < 0x0d; a++) d[a] = 17; d.set([8, 8, 17, 0, 9, 9, 0, 13, 19, 10, 100, 8, 8, 0, 10, 13, 6, 0], 0x0d); for (const [k, v] of Object.entries(set)) by.get(k).set(d, v); return d; }

// ------------------------------------------------------------------ translator. The amp tells no seconds and no hertz: rates and times are positions of the knob
const pos = (v, max, min = 1) => Math.max(0, Math.min(1, (v - min) / (max - min))), DRIVES = [0.1, 0.45, 0.85, 0.95, 0.1, 0.8, 0.35, 0.9, 0.6, 0.4, 0.8, 0.1];
export function toCommon(d0) {
  const d = Uint8Array.from(d0), at = (a, sw) => d[a + isOn(d, sw)], e = {}, data = Array.from(d); e.distortion = { type: MODELS[model(d)] ?? 'Amp', drive: pos(at(3, 0), 33), level: pos(at(0x0b, 0), 33) };
  if (at(0x0d, 3)) e.reverb = { type: 'Amp reverb', level: at(0x0d, 3) / 33 }; if (at(0x13, 1)) e.modulation = { type: TYPES[type(d)] ?? 'Chorus', rate: pos(at(0x11, 1), 25), depth: at(0x13, 1) / 25, ...(type(d) === FLANGER ? { feedback: (4 * d[0x15] - 4) / 100 } : {}), level: 1 }; if (at(0x1a, 2)) e.delay = { type: 'Delay', time: d[0x17] / 255, feedback: pos(at(0x18, 2), 25), level: at(0x1a, 2) / 25 };
  return { model: COMMON_MODEL, kind: 'effect', name: nameOf(d), tone: { bass: 2 * pos(at(5, 0), 33) - 1, treble: 2 * pos(at(9, 0), 33) - 1 }, effects: e, extra: { family: FAMILY, model: UNIT, data, match: hashBytes(data) } };
}
const plain = (t) => String(t ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
export function fromCommon(c) {
  const r = emptyReport(), x = c?.extra; if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === SIZE) { r.mapped.push('Preset (exact)'); return { data: Uint8Array.from(x.data), report: tidy(r) }; }
  const d = init({ reverb1: 0, reverb2: 0 }), fx = c?.effects ?? {}, live = (e) => e && (e.level ?? 1) > 0, both = (key, v, max) => { if (num(v)) { const p = by.get(`${key}1`); for (const n of '12') by.get(key + n).set(d, clampTo(p.min + v * (max - p.min), p.min, max)); } };
  const amp = live(fx.distortion) ? fx.distortion : null, mod = [fx.modulation, fx.chorus].find(live);
  if (amp) { const t = String(amp.type ?? ''), same = MODELS.findIndex((m) => plain(m) === plain(t)), drive = amp.drive ?? 0.5, m = same >= 0 ? same : /brit|marsh|ac-?\d|vox|class a/i.test(t) ? (drive > 0.6 ? 10 : drive > 0.3 ? 9 : 11) : /tweed/i.test(t) ? 6 : /clean|jazz/i.test(t) ? 4 : drive > 0.75 ? 3 : drive > 0.4 ? 1 : 0; by.get('amp').set(d, m); both('pre', amp.drive, 33); both('post', amp.level, 33); (same >= 0 ? r.mapped : r.approximated).push(same >= 0 ? 'Amp' : `Amp: ${MODELS[m]}`); } else { by.get('pre1').set(d, 8); r.approximated.push('Amp: Classic Clean, the amp is always on'); }
  if (num(c?.tone?.bass)) both('low', (c.tone.bass + 1) / 2, 33); if (num(c?.tone?.treble)) both('high', (c.tone.treble + 1) / 2, 33);
  if (mod) { const t = String(mod.type ?? ''), i = /flang/i.test(t) ? 1 : /phas|vibe/i.test(t) ? 2 : /trem|pan/i.test(t) ? 3 : /rot|lesl/i.test(t) ? 4 : 0; by.get('mod').set(d, i); both('rate', mod.rate, 25); both('depth', mod.depth ?? 0.4, 25); if (i === 1 && num(mod.feedback)) by.get('flFb').set(d, clampTo(1 + 25 * Math.abs(mod.feedback), 1, 25)); r.approximated.push(`Modulation: ${TYPES[i]}`); }
  if (live(fx.delay)) { if (num(fx.delay.time)) by.get('time').set(d, clampTo(255 * fx.delay.time, 1, 255)); both('fb', fx.delay.feedback, 25); both('dlev', fx.delay.level ?? 0.3, 25); r.approximated.push('Delay: tap the time on the amp'); }
  if (live(fx.reverb)) { both('reverb', fx.reverb.level ?? 0.3, 33); r.approximated.push('Reverb: only its level'); }
  for (const k of Object.keys(fx)) if (fx[k] && !['distortion', 'modulation', 'chorus', 'delay', 'reverb'].includes(k)) r.dropped.push(`Effect ${fx[k].type || k}`); return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ definition
const demo = (i) => init({ amp: (i * 5) % 12, pre1: 6 + i, pre2: 30, reverb1: i, mod: i % 5, depth1: 1.5 * i | 0, time: 40 + 12 * i, dlev2: 14, on0: i & 1, on1: i >> 1 & 1, on2: i >> 2 & 1 });
/** What a model brings with it, for the simulator: its cabinet, its mid frequency and the bytes that the manual calls reserved. */
const bring = (d, keep) => { const x = Uint8Array.from(d), m = model(d); x[1] = 16 + m; x[2] = m << 4 | x[2] & 15; x[0x10] = 7; if (!keep) { putBits(x, 0, 4, 4, m); x[0x0f] = 17; } return x; };
const kit = makeAmp({
  UNIT, PRODUCT: 0x10, params, nameOf, init: () => init(), toCommon, fromCommon, layout, demo, model: bring, spare: { 1: 0xff, 2: 0xf0, 0x10: 0xff }, reread: (p, d) => p.key === 'amp' || (p.key === 'mod' && type(d) === FLANGER),
  afterModel: (d) => [[0, 0, 4], [0, 4, 4], [0x0f], [2, 0, 4], ...(type(d) === FLANGER ? [[0x15], [0x16]] : [])], follow: (d, a, was) => { if (a === 2 && (was & 15) !== FLANGER && type(d) === FLANGER) d.set([19, 10], 0x15); },
  globals: globalParams({ foot: 'PFC 4', stereo: true, tuner: 'guitar', gateHelp: 'Turn the guitar up, damp the strings, then raise this until the noise stops' }), initGlobals: () => { const g = new Uint8Array(G_SIZE); g.set([0, 0, 1, 0, 0, 5, 5, 0, 0, 0, 13]); return g; },
  globalLayout: ['Presets', 'MIDI', 'Output', 'Noise gate', 'Tuner'].map((group) => ({ group })),
  coverage: 'Edits every value of a preset, the settings, and stores the 16 user presets with a copy of what they replace. Built from the owner\'s manual, not checked on an amp. The numbers of the models 2 to 10 follow the order of the knob: the manual prints only 0, 1 and 11. Factory presets are read while they play. Master level and Power Dynamics have no messages.',
});
export const def = kit.def, simulate = kit.simulator;
export default def;
export const _test = { ...kit, by, params, MODELS, bitsOf };
