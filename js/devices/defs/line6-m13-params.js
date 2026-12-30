// Line 6 M13: the memory of a scene and of the setup, and their settings. From the unit's own program (2.04); see docs/devices/line6-m13.md.
import { KINDS, MODELS, FREE, BASE } from './line6-m13-data.js';

export const SIZE = 0x800, SETUP_SIZE = 0x200, BODY = 0x100, NAME = 20;
export const range = (n) => Array.from({ length: n }, (_, i) => i), clampTo = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v))), num = (t) => { const m = /-?\d+(?:[.,]\d+)?/.exec(String(t).replace(/^\s*\+/, '')); return m ? Number(m[0].replace(',', '.')) : null; };
const AT = { name: 0x100, form: 0x120, loop: 0x128, bypass: 0x129, tempo: 0x130, gate: 0x134, decay: 0x138 };
export const unitAt = (u) => 0x144 + u * 0x140, slotAt = (u, s) => unitAt(u) + 8 + s * 0x68;

// ------------------------------------------------------------------ words of the memory: little endian, 32 bits
const view = (d) => new DataView(d.buffer, d.byteOffset, d.byteLength);
export const word = (d, a) => view(d).getUint32(a, true), putWord = (d, a, v) => view(d).setUint32(a, v, true), int = (d, a) => view(d).getInt32(a, true), putInt = (d, a, v) => view(d).setInt32(a, v, true), real = (d, a) => view(d).getFloat32(a, true), putReal = (d, a, v) => view(d).setFloat32(a, v, true);
const FAMILY = 0x02000000, MIX = 0x3f010001;
const idOf = (n) => (n === 100 ? MIX : n >= 200 ? 0x3f001800 + n - 200 : 0x3f100000 + n);

// ------------------------------------------------------------------ the parts of a scene
/** The model in a place: its entry of the table, or undefined. */
export const modelOf = (d, u, s) => { const w = word(d, slotAt(u, s)); return (w & 0xff000000) === FAMILY ? MODELS.get(w & 0xffffff) : undefined; };
/** Where the setting with number n lies in a place, or 0. The unit finds a setting by its number, so the order is free. */
function where(d, u, s, n) { const a = slotAt(u, s), id = idOf(n); for (let i = 0; i < Math.min(6, d[a + 4]); i++) if (word(d, a + 8 + 16 * i) === id) return a + 8 + 16 * i; return 0; }
const whole = (set) => set.n >= 200, pedalOf = (d, u) => d[unitAt(u) + 2];
/** down: the value with the pedal down. */
export function valueOf(d, u, s, set, down = false) { const a = where(d, u, s, set.n); return !a ? (down ? set.down : set.up) : whole(set) ? int(d, a + (down ? 12 : 8)) : real(d, a + (down ? 12 : 8)); }
/** As on the unit: without a pedal a knob sets all three values, with one the value that plays and the one for the pedal up. */
export function putValue(d, u, s, set, v, down = false) {
  const a = where(d, u, s, set.n); if (!a) return; const put = whole(set) ? putInt : putReal;
  if (down) { put(d, a + 12, v); return; } put(d, a + 4, v); put(d, a + 8, v); if (!pedalOf(d, u)) put(d, a + 12, v);
}

// ------------------------------------------------------------------ notes of the tempo
/** Quarters over the length of the note, as the unit counts them: 1-20. */
const MULT = [0.25, 1 / 3, 0.5, 0.75, 2 / 3, 1, 1.5, 4 / 3, 2, 3, 8 / 3, 4, 6, 16 / 3, 8, 12, 32 / 3, 16, 24, 1].map(Math.fround);
export const NOTES = ['Off', 'Whole', 'Dotted half', 'Half', 'Half triplet', 'Dotted quarter', 'Quarter', 'Quarter triplet', 'Dotted eighth', 'Eighth', 'Eighth triplet', 'Dotted 16th', '16th', '16th triplet', 'Dotted 32nd', '32nd', '32nd triplet', 'Dotted 64th', '64th', '64th triplet', 'Quarter, tapped'];
export const beatsOf = (n) => 1 / MULT[n - 1];
const beatOf = (d) => Math.trunc(60000 / tempoOf(d)), tempoOf = (d) => { const t = real(d, AT.tempo); return t >= 30 && t <= 240 ? t : 120; };
/** A time and a speed for a note, by the unit's own rules: it halves or doubles until the value is in the range of the knob. */
export function noteTime(beat, n) { let x = Math.trunc(Math.fround(beat / MULT[n - 1])); while (x >= 2001) x >>= 1; while (x < 20) x *= 2; return Math.fround(Math.fround(x - 20) / 1980); }
export function noteSpeed(beat, n) { let x = Math.fround(1000 * MULT[n - 1] / beat); while (x > 15) x = Math.fround(x * 0.5); while (x < 0.1) x = Math.fround(x * 2); return Math.fround((x - 0.1) / 14.9); }
const TIME = 11, RIGHT = 74, SPEED = [14, 102], takesNote = (set) => set.note === TIME || set.note === RIGHT || SPEED.includes(set.note), noteAt = (set) => (set.note === RIGHT ? 6 : 5);
/** Work out the times and speeds that follow a note. */
export function follow(d, u, s) {
  const m = modelOf(d, u, s), a = slotAt(u, s); if (!m) return;
  for (const set of m.sets) if (takesNote(set)) { const n = d[a + noteAt(set)], p = where(d, u, s, set.n); if (n && n < 21 && p) { const v = SPEED.includes(set.note) ? noteSpeed(beatOf(d), n) : noteTime(beatOf(d), n); for (const k of [4, 8, 12]) putReal(d, p + k, v); } }
}
const followAll = (d) => { for (const u of range(4)) for (const s of range(3)) follow(d, u, s); };

/** Another model in a place: the unit's start values for it. Notes stay where the new model has a use for them. */
export function putModel(d, u, s, id) {
  const m = MODELS.get(id), a = slotAt(u, s); if (!m) return; const notes = [5, 6].map((k) => (m.sets.some((x) => takesNote(x) && noteAt(x) === k) && d[a + k] < 21 ? d[a + k] : 0));
  d.fill(0, a, a + 0x68); putWord(d, a, FAMILY | id); d[a + 4] = m.sets.length; d[a + 5] = notes[0]; d[a + 6] = notes[1];
  m.sets.forEach((x, i) => { const p = a + 8 + 16 * i, put = whole(x) ? putInt : putReal; putWord(d, p, idOf(x.n)); put(d, p + 4, x.up); put(d, p + 8, x.up); put(d, p + 12, x.down); }); follow(d, u, s);
}

// ------------------------------------------------------------------ how the display shows a value
const LISTS = {
  60: ['Slow', 'Fast'], 88: ['1-2 off', 'Head 1 on', '1-2 on', 'Head 2 on'], 89: ['3-4 off', 'Head 3 on', '3-4 on', 'Head 4 on'], 109: ['Low', 'High'], 110: ['Low pass', 'Band pass', 'High pass'], 111: ['Up', 'Down'], 112: ['Up', 'Up and down'], 113: ['Ramp up', 'Ramp down', 'Triangle', 'Square'],
  114: range(8).map((i) => `${i + 2} steps`), 115: range(8).map((i) => `Wave ${i + 1}`), 116: range(4).map((i) => `Auto ${i + 1}`), 117: ['Square', 'PWM', 'Ramp'], 118: ['A', 'E', 'I', 'O', 'U'], 119: ['A', 'E', 'I', 'O', 'U'], 121: ['4', '8', '12', '16'], 122: ['Sine', 'Square'], 123: ['Triangle', 'Sine', 'Square'], 124: ['Chorus', 'Vibrato'],
  125: ['Off', 'On'], 126: ['Off', 'On'], 127: ['Off', 'On'], 128: ['Off', 'On'], 130: ['Left', 'Center', 'Right'], 145: ['Stable', 'Critical', 'Hazard'], 146: ['Up', 'Down', 'Stereo'], 148: ['Mute', ...range(16).map((i) => String(i + 1)), 'Full', 'Skip'], 149: ['Even', 'Odd'],
  150: ['75 Hz', '150 Hz', '180 Hz', '240 Hz', '500 Hz', '700 Hz', '1000 Hz', '1400 Hz'], 152: ['200 Hz', '300 Hz', '400 Hz', '800 Hz', '1500 Hz', '3000 Hz', '5000 Hz', '8000 Hz'],
};
const WHOLE = { 136: ['A', 'A#', 'B', 'C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#'].map((t, i) => [i, t]), 137: range(17).map((i) => [i - 8, i === 8 ? 'None' : `${i < 8 ? '-' : '+'}${['', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th'][Math.abs(i - 8)]}`]), 144: ['Major', 'Minor', 'Major pentatonic', 'Minor pentatonic', 'Harmonic minor', 'Melodic minor', 'Whole tone', 'Whole diminished'].map((t, i) => [i, t]) };
/** Lists of eight end at 7/8 of the range: above it the unit has no text. The others end at the top. */
const steps = (show) => (LISTS[show].length === 8 ? 8 : LISTS[show].length - 1);
/** Lowest values of the entries where they are not as far apart as the entries: found with the unit's own display. */
const STARTS = { 2: [0, 0.5], 3: [0, 0.33, 0.67], 4: [0, 0.333, 0.666, 0.9] };
export function entryOf(show, v) { const l = LISTS[show], t = show === 60 ? [0, 0.39602] : show === 145 ? [0, 0.5, 1] : STARTS[l.length]; if (t) return t.reduce((k, x, i) => (v >= x ? i : k), 0); return clampTo(Math.floor(v * steps(show) + 1e-4), 0, l.length - 1); }
const entryValue = (show, i) => Math.fround(i / steps(show)), topOf = (show) => (LISTS[show]?.length === 8 ? 0.875 : 1);
const DB = { 138: [24, 'semitones'], 151: [11, 'dB'], 153: [11, 'dB'], 154: [18, 'dB'] }; for (const n of [139, 140, 141, 142, 143, 155, 156, 157, 158]) DB[n] = [12, 'dB'];
const signed = (v, digits) => `${v > 0 ? '+' : ''}${v.toFixed(digits)}`;
const linear = (lo, hi, per, text, { bias = 0.02, cut = Math.trunc, ...more } = {}) => ({ min: Math.round(lo * per), max: Math.round(hi * per), get: (v) => clampTo(cut(Math.fround(cut === Math.round ? lo + (hi - lo) * v : lo + Math.fround((hi - lo) * v)) * per), lo * per, hi * per), put: (x) => Math.fround(Math.max(0, Math.min(1, ((x + (x < hi * per && x > lo * per ? bias * (x < 0 ? -1 : 1) : 0)) / per - lo) / (hi - lo)))), format: text, parse: (t) => { const v = num(t); return v === null ? null : clampTo(v * per, lo * per, hi * per); }, ...more });
export const percent = { min: 0, max: 1000, get: (v) => clampTo(v * 1000, 0, 1000), put: (x) => Math.fround(x / 1000), format: (x) => `${(x / 10).toFixed(1)}%`, parse: (t) => { const v = num(t); return v === null ? null : clampTo(v * 10, 0, 1000); } };
const ms = linear(20, 2000, 1, (x) => `${x} ms`); ms.parse = (t) => { const v = num(t); return v === null ? null : clampTo(/\ds|\d\s+s/i.test(t) ? v * 1000 : v, 20, 2000); };
/** The scale of one setting: list entries, or whole numbers with their text. */
export function scaleOf(show) {
  if (WHOLE[show]) return { options: WHOLE[show], get: (v) => clampTo(v, WHOLE[show][0][0], WHOLE[show].at(-1)[0]), put: (x) => x };
  if (LISTS[show]) return { options: LISTS[show].map((t, i) => [i, t]), get: (v) => entryOf(show, v), put: (i) => entryValue(show, i) };
  if (show === 11 || show === 90 || show === 91) return ms; if (show === 13) return linear(0.1, 15, 100, (x) => `${(x / 100).toFixed(2)} Hz`, { bias: 0, cut: Math.round }); if (show === 120) return linear(0, 200, 1, (x) => `${x} ms`); if (show === 147) return linear(0, 3520, 1, (x) => `${x} Hz`);
  if (DB[show]) { const [r, name] = DB[show]; return linear(-r, r, 10, (x) => `${signed(x / 10, 1)} ${name}`, { bipolar: true, center: 0 }); } return percent;
}
const SCALES = new Map([...new Set([...MODELS.values()].flatMap((m) => m.sets.map((x) => x.show)))].map((s) => [s, scaleOf(s)]));

// ------------------------------------------------------------------ the settings of a scene
export const LETTERS = ['A', 'B', 'C'], fxGroup = (u) => `FX unit ${u + 1}`, slotGroup = (u, s) => `Effect ${u + 1}${LETTERS[s]}`;
const MODEL_LIST = [...MODELS.values()].filter((m) => !BASE.has(m.id)).map((m) => [m.id, `${KINDS[m.kind]}: ${m.name}`]);
const PEDALS = [[0, 'Off'], [1, 'Pedal 1'], [2, 'Pedal 2']];
const setAt = (d, u, s, k) => modelOf(d, u, s)?.sets.find((x) => x.knob === k);
function knob(u, s, k, down) {
  return {
    key: `f${u + 1}${LETTERS[s].toLowerCase()}${down ? 'down' : 'knob'}${k}`, label: `Knob ${k}${down ? ', pedal down' : ''}`, group: slotGroup(u, s), section: `fx${u + 1}`, min: 0, max: 1000, help: down ? 'The value with the pedal down. The unit moves between the two values' : 'A setting of this model',
    get: (d) => { const x = setAt(d, u, s, k); return x ? SCALES.get(x.show).get(valueOf(d, u, s, x, down)) : 0; },
    set: (d, v) => { const x = setAt(d, u, s, k); if (!x) return; putValue(d, u, s, x, SCALES.get(x.show).put(v), down); if (takesNote(x)) d[slotAt(u, s) + noteAt(x)] = 0; },
    dynamic: (d) => { const x = setAt(d, u, s, k); if (!x || (down && !pedalOf(d, u))) return { hidden: true }; const { get: _g, put: _p, ...scale } = SCALES.get(x.show); return { ...scale, label: `${x.label}${down ? ', pedal down' : ''}`, ...(scale.options ? { control: 'list' } : {}) }; },
  };
}
const noted = (d, u, s, right) => modelOf(d, u, s)?.sets.some((x) => takesNote(x) && (x.note === RIGHT) === right);
const note = (u, s, right) => ({
  key: `f${u + 1}${LETTERS[s].toLowerCase()}note${right ? 2 : 1}`, label: right ? 'Right time note' : 'Tempo note', group: slotGroup(u, s), section: `fx${u + 1}`, options: NOTES.map((t, i) => [i, t]), control: 'list', help: 'The time or the speed follows the tempo of the scene',
  get: (d) => { const v = d[slotAt(u, s) + (right ? 6 : 5)]; return v < 21 ? v : 0; }, set: (d, v) => { d[slotAt(u, s) + (right ? 6 : 5)] = v; follow(d, u, s); },
  dynamic: (d) => ({ hidden: !noted(d, u, s, right), ...(right ? {} : { label: modelOf(d, u, s)?.sets.some((x) => x.note === RIGHT) ? 'Left time note' : 'Tempo note' }) }),
});
const effect = (u, s) => [
  { key: `f${u + 1}${LETTERS[s].toLowerCase()}model`, label: 'Model', group: slotGroup(u, s), section: `fx${u + 1}`, options: MODEL_LIST, control: 'list', relayout: true, help: 'Another model starts with its own values', get: (d) => { const id = modelOf(d, u, s)?.id; return BASE.get(id) ?? id ?? 0x0000e; }, set: (d, v) => putModel(d, u, s, v) },
  ...[1, 2, 3, 4, 5].map((k) => knob(u, s, k, false)),
  {
    key: `f${u + 1}${LETTERS[s].toLowerCase()}speed`, label: 'Speed as', group: slotGroup(u, s), section: `fx${u + 1}`, options: [[0, 'Hz or a note'], [1, 'Knob only']], control: 'list', help: 'The unit has both: a speed in Hz that can follow the tempo, and a plain knob',
    get: (d) => +BASE.has(modelOf(d, u, s)?.id), set: (d, v) => { const m = modelOf(d, u, s), id = v ? FREE.get(m?.id) : BASE.get(m?.id); if (id === undefined) return; putWord(d, slotAt(u, s), FAMILY | id); if (v) d[slotAt(u, s) + 5] = 0; }, dynamic: (d) => { const id = modelOf(d, u, s)?.id; return { hidden: !FREE.has(id) && !BASE.has(id) }; },
  },
  note(u, s, false), note(u, s, true), ...[1, 2, 3, 4, 5].map((k) => knob(u, s, k, true)),
];
const byte = (key, label, offset, options, group, section, help, more = {}) => ({ key, label, group, section, offset, options: options.map((o, i) => (Array.isArray(o) ? o : [i, o])), control: 'list', help, ...more });
export const G = { scene: 'Scene', gate: 'Noise gate', path: 'Signal path' };
const decibel = { min: -96, max: 0, format: (v) => (v <= -96 ? 'Off' : `${v} dB`), parse: (t) => { const v = num(t); return /off/i.test(t) ? -96 : v === null ? null : clampTo(-Math.abs(v), -96, 0); } };
export const PARAMS = [
  { key: 'tempo', label: 'Tempo', group: G.scene, section: 'scene', min: 300, max: 2400, get: (d) => clampTo(tempoOf(d) * 10, 300, 2400), set: (d, v) => { putReal(d, AT.tempo, v / 10); followAll(d); }, format: (v) => `${(v / 10).toFixed(1)} BPM`, parse: (t) => { const v = num(t); return v === null ? null : clampTo(v * 10, 300, 2400); }, help: 'Times and speeds with a note follow it' },
  { key: 'gate', label: 'Threshold', group: G.gate, section: 'scene', ...decibel, get: (d) => clampTo(real(d, AT.gate), -96, 0), set: (d, v) => putReal(d, AT.gate, v), help: 'Below this level the gate closes' },
  { key: 'decay', label: 'Decay', group: G.gate, section: 'scene', min: 0, max: 1000, format: percent.format, parse: percent.parse, get: (d) => percent.get(real(d, AT.decay)), set: (d, v) => putReal(d, AT.decay, percent.put(v)), help: 'How long the gate takes to close' },
  byte('loop', 'FX loop', AT.loop, ['Before all units', 'After the first unit', 'After the second unit', 'After the third unit', 'After all units', 'Off'], G.path, 'scene', 'Where the FX loop is in the path'), byte('bypass', 'Bypass', AT.bypass, ['Through the unit', 'True bypass'], G.path, 'scene', 'What happens when all effects are off'),
  ...range(4).flatMap((u) => [
    byte(`f${u + 1}on`, 'Effect', unitAt(u), ['Off', 'On'], fxGroup(u), `fx${u + 1}`, 'Switches the effect of this unit', { control: 'switch' }), byte(`f${u + 1}play`, 'Plays', unitAt(u) + 1, LETTERS.map((l) => `${u + 1}${l}`), fxGroup(u), `fx${u + 1}`, 'One of the three effects plays'),
    byte(`f${u + 1}pedal`, 'Expression pedal', unitAt(u) + 2, PEDALS, fxGroup(u), `fx${u + 1}`, 'The pedal moves every setting between two values', { relayout: true }), ...range(3).flatMap((s) => effect(u, s)),
  ]),
];

// ------------------------------------------------------------------ a whole scene
export const nameOf = (d) => { let t = ''; for (let i = 0; i < NAME; i++) { const v = d[AT.name + i]; if (!v) break; t += v < 32 || v > 126 ? ' ' : String.fromCharCode(v); } return t.trimEnd(); };
export const setName = (d, t) => { const s = String(t ?? '').padEnd(NAME).slice(0, NAME); for (let i = 0; i < NAME; i++) { const v = s.charCodeAt(i); d[AT.name + i] = v < 32 || v > 126 ? 32 : v; } return d; };
/** Choices that the unit has, numbers in their range: all else stays as it is. */
export function clean(d0) {
  const d = new Uint8Array(SIZE); d.set(Uint8Array.from(d0).subarray(0, SIZE)); if (d[AT.loop] > 5) d[AT.loop] = 5; if (d[AT.bypass] > 1) d[AT.bypass] = 0;
  if (!d[AT.form]) { d[AT.form] = 1; putReal(d, AT.decay, 0); } // (an older form of a scene: the unit makes the same change when it loads one)
  if (!(real(d, AT.tempo) >= 30 && real(d, AT.tempo) <= 240)) putReal(d, AT.tempo, 120); if (!(real(d, AT.gate) >= -96 && real(d, AT.gate) <= 0)) putReal(d, AT.gate, -96); if (!(real(d, AT.decay) >= 0 && real(d, AT.decay) <= 1)) putReal(d, AT.decay, 0.5);
  for (const u of range(4)) {
    const b = unitAt(u); if (d[b] > 1) d[b] = 1; if (d[b + 1] > 2) d[b + 1] = 0; if (d[b + 2] > 2) d[b + 2] = 0;
    for (const s of range(3)) {
      const a = slotAt(u, s), m = modelOf(d, u, s); if (!m) { putModel(d, u, s, 0x0000e); continue; } for (const k of [5, 6]) if (d[a + k] > 20) d[a + k] = 0;
      if (d[a + 4] !== m.sets.length || m.sets.some((x) => !where(d, u, s, x.n))) { putModel(d, u, s, m.id); continue; }
      for (const x of m.sets) { const p = where(d, u, s, x.n); for (const k of [4, 8, 12]) if (whole(x)) { const l = WHOLE[x.show], v = int(d, p + k); if (v < l[0][0] || v > l.at(-1)[0]) putInt(d, p + k, clampTo(v, l[0][0], l.at(-1)[0])); } else { const v = real(d, p + k), top = topOf(x.show); if (!(v >= 0 && v <= top)) putReal(d, p + k, v > top ? top : 0); } }
    }
  }
  return d;
}
/** Tube Comp to Hall: the models with the unit's start values, all switched off. A scene of the editor. */
const START = [[0x0000e, 0x5000e, 0x5000d], [0x30022, 0x3002a, 0x30020], [0x20014, 0x20011, 0x20018], [0x4001f, 0x40021, 0x4001e]];
export function initScene(name = 'Init') {
  const d = new Uint8Array(SIZE); setName(d, name); d[AT.form] = 1; d[AT.loop] = 5; putReal(d, AT.tempo, 120); putReal(d, AT.gate, -96); putReal(d, AT.decay, 0.5); START.forEach((list, u) => list.forEach((id, s) => putModel(d, u, s, id))); return d;
}

// ------------------------------------------------------------------ the setup
const SG = { play: 'Scenes and effects', midi: 'MIDI', tuner: 'Tuner', looper: 'Looper', display: 'Display' }, S = 'setup';
export const LOOPER = [['play', 'Play level', 0x180], ['over', 'Overdub level', 0x190], ['low', 'Low cut', 0x1a0], ['high', 'High cut', 0x1b0]], LOOPER_PEDAL = 0x10b;
const looper = ([key, label, at], down) => ({
  key: `loop_${key}${down ? '_down' : ''}`, label: `${label}${down ? ', pedal down' : ''}`, group: SG.looper, section: S, min: 0, max: 1000, format: percent.format, parse: percent.parse, get: (d) => percent.get(real(d, at + (down ? 12 : 8))),
  set: (d, v) => { const x = percent.put(v); if (down) { putReal(d, at + 12, x); return; } putReal(d, at + 4, x); putReal(d, at + 8, x); if (!d[LOOPER_PEDAL]) putReal(d, at + 12, x); }, help: 'Of the looper', ...(down ? { dynamic: (d) => ({ hidden: !d[LOOPER_PEDAL] }) } : {}),
});
export const SETUP_PARAMS = [
  byte('save', 'Saving', 0x103, ['Manual Save', 'Auto Save'], SG.play, S, 'Auto Save: the unit stores a changed scene when you go to another one'), byte('order', 'Order of the units', 0x120, ['1 > 2 > 3 > 4', '4 > 3 > 2 > 1'], SG.play, S, 'The way of the signal'), byte('switch', 'Scene switch', 0x121, ['Momentary', 'Latch'], SG.play, S, 'What the Scenes switch does'),
  byte('pots', 'Knobs', 0x108, ['Relative', 'Absolute'], SG.play, S, 'Absolute: a value jumps to the place of the knob'),
  byte('channel', 'Channel', 0x105, [...range(16).map((i) => String(i + 1)), 'All (Omni)'], SG.midi, S, 'For program changes and controllers'),
  byte('tuner', 'Sound while tuning', 0x109, ['On', 'Muted'], SG.tuner, S, 'What you hear while the tuner is on'), { key: 'reference', label: 'Reference', group: SG.tuner, section: S, min: 425, max: 455, get: (d) => clampTo(int(d, 0x124), 425, 455), set: (d, v) => putInt(d, 0x124, v), format: (v) => `${v} Hz`, help: 'The pitch of A' },
  byte('looperPedal', 'Expression pedal', LOOPER_PEDAL, PEDALS, SG.looper, S, 'The pedal moves the levels between two values', { relayout: true }), ...LOOPER.map((x) => looper(x, false)), ...LOOPER.map((x) => looper(x, true)),
  { key: 'contrast', label: 'Contrast', group: SG.display, section: S, offset: 0x10a, min: 2, max: 24, help: 'Of the four displays' }, byte('dim', 'Dim', 0x123, ['On', 'Off'], SG.display, S, 'The DIM setting of the unit'),
];
export const SETUP_GROUPS = Object.values(SG);
export function cleanSetup(d0) {
  const d = new Uint8Array(SETUP_SIZE); d.set(Uint8Array.from(d0).subarray(0, SETUP_SIZE)); for (const [a, top] of [[0x100, 3], [0x101, 11], [0x103, 1], [0x105, 16], [0x108, 1], [0x109, 1], [0x10b, 2], [0x120, 1], [0x121, 1], [0x123, 1]]) if (d[a] > top) d[a] = 0;
  d[0x10a] = clampTo(d[0x10a], 2, 24); if (int(d, 0x124) < 425 || int(d, 0x124) > 455) putInt(d, 0x124, 440); for (const [, , at] of LOOPER) for (const k of [4, 8, 12]) if (!(real(d, at + k) >= 0 && real(d, at + k) <= 1)) putReal(d, at + k, 1); return d;
}
export function initSetup() { const d = new Uint8Array(SETUP_SIZE); d[0x103] = 1; d[0x10a] = 12; putInt(d, 0x124, 440); LOOPER.forEach(([key, , at]) => [4, 8, 12].forEach((k) => putReal(d, at + k, key === 'low' ? 0 : 1))); return d; }
export const isAutoSave = (d) => d?.[0x103] === 1;
export { AT, whole as isWhole, where as placeOf };
