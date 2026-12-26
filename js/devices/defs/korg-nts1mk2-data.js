// The program and the global settings of the Korg NTS-1 mkII (docs/devices/korg-nts1mk2.md). From Korg's MIDI implementation 1.00 and owner's manual;
// where a real program from a unit says something else, the program wins:
//   numbers have their low byte first; what stands behind the reverb settings lies one or two bytes lower than in the table; the transpose is signed.
//   The last type of each of Korg's lists (Waves, Fuzz, Doubling, Horror) is a user unit that comes with the unit: it is in a slot, and can be another one.
//   A type is 12 bytes: who made it, its number, its version. The types of the unit itself have FF for the first and the last, and their place in the list as the number.
import { crc32 } from './korg-logue-units.js';
import { headOf2, shown2, PLATFORMS, TYPE } from './korg-logue-units2.js';
import { unitsOf } from './korg-prologue-units.js';

export const NAME = 'NTS-1 mkII', PRODUCT = 0x73, SIZE = 504, GLOBAL_SIZE = 32, STEPS = 8, TOP = 1023;
export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const list = (l) => l.map((x, i) => [i, x]);
export const TYPES = {
  osc: ['Off', 'Saw', 'Triangle', 'Square', 'VPM', 'Noise'],
  mod: ['Off', 'Chorus', 'Ensemble', 'Phaser', 'Flanger', 'Soft Clip', 'Hard Clip', 'Sine Fold'],
  delay: ['Off', 'Stereo', 'Mono', 'Ping Pong', 'High Pass', 'Tape', 'One', 'Stereo BPM', 'Mono BPM', 'Ping Pong BPM', 'High Pass BPM', 'Tape BPM'],
  reverb: ['Off', 'Hall', 'Smooth', 'Arena', 'Plate', 'Room', 'Early', 'Space', 'Riser', 'Submarine'],
};
/** The names as the unit writes them into a program. */
const WRITTEN = { osc: ['OFF', 'SAW', 'TRI', 'SQR', 'VPM', 'NOISE'], delay: ['OFF', 'STEREO', 'MONO', 'PING PONG', 'HIGHPASS', 'TAPE', 'ONE', 'STEREO BPM', 'MONO BPM', 'PING PONG BPM', 'HIGH BPM', 'TAPE BPM'] };
export const FILTERS = ['LP 2-pole', 'LP 4-pole', 'BP 2-pole', 'BP 4-pole', 'HP 2-pole', 'HP 4-pole', 'Off'], EGS = ['ADSR', 'AHR', 'AR', 'AR Loop', 'Open'];
const MODES = ['Forward', 'Reverse', 'Bounce', 'Stochastic', 'Random'], ARPS = ['Up', 'Down', 'Up-Down', 'Down-Up', 'Converge', 'Diverge', 'Converge-Diverge', 'Diverge-Converge', 'Random', 'Stochastic'], CHORDS = ['Octave', 'Major', 'Suspended', 'Augmented', 'Minor', 'Diminished'];

// ---------------------------------------------------------------- types: the unit's own, or a user unit
const TYPE_AT = { osc: 28, mod: 112, delay: 168, reverb: 224 }, KNOBS = { osc: 2, mod: 2, delay: 3, reverb: 3 }, USER = 1000;
const u32 = (d, o) => (d[o] | d[o + 1] << 8 | d[o + 2] << 16 | d[o + 3] << 24) >>> 0;
const text = (d, o, n) => { const l = [...d.subarray(o, o + n)], end = l.indexOf(0); return String.fromCharCode(...(end < 0 ? l : l.slice(0, end)).filter((c) => c > 31 && c < 127)).trim(); };
const putText = (d, o, n, t) => { d.fill(0, o, o + n); [...String(t)].slice(0, n - 1).forEach((c, i) => { d[o + i] = c.charCodeAt(0) & 127; }); };
/** The value of a user unit in a list: from who made it, its number and its version, so it stays the same in another slot. Two units with the same three are one entry: a program cannot tell them apart. */
export const userValue = (id) => USER + crc32(Uint8Array.from(id).subarray(0, 12)) % 1000000;
export const typeOf = (d, kind) => { const o = TYPE_AT[kind]; return u32(d, o) === 0xffffffff ? Math.min(TYPES[kind].length - 1, u32(d, o + 4)) : userValue(d.subarray(o, o + 12)); };
export const typeName = (d, kind) => text(d, TYPE_AT[kind] + 12, 20);
export const loaded = (ctx, kind) => Object.entries(unitsOf(ctx)?.[kind] ?? {}).filter(([, u]) => u.id).map(([slot, u]) => ({ ...u, slot: Number(slot), value: userValue(u.id) }));
export function setType(d, kind, v, ctx) {
  const o = TYPE_AT[kind], own = TYPES[kind];
  if (v < own.length) { d.fill(255, o, o + 12); d.set([v, 0, 0, 0], o + 4); putText(d, o + 12, 20, (WRITTEN[kind] ?? own)[v].toUpperCase()); return; }
  const u = loaded(ctx, kind).find((x) => x.value === v); if (u) { d.set(u.id, o); putText(d, o + 12, 20, u.name); }
}
/** What the settings of the chosen user unit are called: first those of its knobs, then those of its edit menu. null: a type of the unit itself, or not read. */
const settingsOf = (d, kind, ctx) => { const v = typeOf(d, kind); return v < USER ? null : loaded(ctx, kind).find((u) => u.value === v)?.params ?? null; };

// ---------------------------------------------------------------- the program
const word = { size: 2, littleEndian: true }, percent = (v) => `${(v / 10.23).toFixed(1)}%`;
const typed = (t) => { const v = Number.parseFloat(String(t)); return Number.isFinite(v) ? Math.max(0, Math.min(TOP, Math.round(v * 10.23))) : null; };
// what the display shows, with the curves of the first NTS-1: two straight lines for a rate, percent to both sides of the middle
const hz = (mid, most) => { const f = (v) => { const t = v / TOP; return t < 0.5 ? 2 * t * mid : mid + (2 * t - 1) * (most - mid); }; return { format: (v) => `${f(v).toFixed(1)} Hz`, parse: (t) => { const n = Number.parseFloat(String(t)); return Number.isFinite(n) ? upTo(TOP + 1).find((v) => f(v) >= n - 0.001) ?? TOP : null; } }; };
const sides = (low, high, more, none = 'Off') => ({ format: (v) => (v < 500 ? `${low} ${Math.floor((500 - v) / 5 + 0.5)}%` : v > 524 ? `${high} ${Math.floor((v - 524) / 4.99 + 0.5)}%` : none), parse: null, ...more });
const knob = (key, label, group, offset, cc, more = {}) => ({ key, label, group, section: 'sound', offset, ...word, min: 0, max: TOP, control: 'knob', format: percent, parse: typed, ...(cc ? { cc } : {}), ...more });
const pick = (key, label, group, offset, cc, names, more = {}) => ({ key, label, group, section: 'sound', offset, cc: [cc], options: list(names), ...more });
const type = (kind, group, cc) => pick(kind, 'Type', group, TYPE_AT[kind], cc, TYPES[kind], {
  kind, relayout: true, get: (d) => typeOf(d, kind), set: (d, v) => { if (v < TYPES[kind].length) setType(d, kind, v); },
  dynamic: (d, ctx) => {
    const own = list(TYPES[kind]), mine = loaded(ctx, kind), now = typeOf(d, kind), options = [...own, ...mine.map((u) => [u.value, `User ${u.slot + 1}: ${u.name}`])];
    if (now >= USER && !mine.some((u) => u.value === now)) options.push([now, `User: ${typeName(d, kind) || 'not loaded'}`]);
    return { options: options.filter(([v], i) => options.findIndex(([w]) => w === v) === i), set: (x, v) => setType(x, kind, v, ctx) };
  },
});
/** What the knobs A and B do for the unit's own types; null: the same for all. */
const AB = { osc: (v) => (v === 4 ? ['Mod', 'Ratio'] : v === 5 ? ['Width', 'Peak'] : ['Shape', 'Sub']), mod: (v) => (v > 4 ? ['Tone', 'Depth'] : ['Time', 'Depth']), delay: () => ['Time', 'Depth'], reverb: () => ['Time', 'Depth'] };
/** A knob of a part takes the name of the user unit's setting. */
const named = (kind, i) => ({ dynamic: (d, ctx) => { const l = settingsOf(d, kind, ctx), v = typeOf(d, kind), t = l ? l[i]?.name : v < USER ? AB[kind](v)[i] : null; return t ? { label: t } : {}; } });
// the edit menu: values as they are, in the scale of the setting
const IN = 'The audio input as a modulation source for the oscillator.', RAW = 'As the program holds it: what the display shows for it is not known.';
const inMode = { label: 'In Mode', options: list(['Off', 'FM', 'AM', 'Ring']), help: IN }, inLevel = { label: 'In Level', min: 0, max: TOP, help: RAW }, inGain = { label: 'In Gain', help: `The level into the effect. ${RAW}` };
const MENU = { osc: (v) => (v > 0 && v < 4 ? [inMode, inLevel] : v === 4 ? [inMode, { label: 'In Target', options: list(['Carrier', 'Modulator']) }, inLevel] : []), mod: (v) => (v > 4 ? [inGain] : []), delay: () => [], reverb: () => [] };
const ofUnit = (p) => (p.type === TYPE.onOff ? { label: p.name, options: list(['Off', 'On']) } : { label: p.name, min: p.min, max: p.max, format: (v) => shown2(p, v) });
const edits = (kind, group, offset) => upTo(8).map((i) => ({
  key: `${kind}P${i + 1}`, label: `Setting ${i + 1}`, group, section: 'edit', offset: offset + 2 * i, ...word, signed: true, min: -TOP, max: TOP, control: 'number', generator: false,
  dynamic: (d, ctx) => { const v = typeOf(d, kind), l = settingsOf(d, kind, ctx), p = l ? l[KNOBS[kind] + i] : null; if (v >= USER && !l) return {}; const x = v >= USER ? p?.name && ofUnit(p) : MENU[kind](v)[i]; return x || { hidden: true }; },
}));
const SEQ = 288, STATES = ['Off', 'Gate', 'Rest'], STEP = [['state', 'State', { options: list(STATES) }], ['note', 'Note', { min: 0, max: 127, control: 'number' }], ['vel', 'Velocity', { min: 0, max: 127 }], ['len', 'Length', { min: 0, max: 100 }]];
const whole = (key, label, group, offset, more) => ({ key, label, group, section: 'seq', offset, ...word, ...more });
export const stepsOf = (v) => (((v >> 2) * 24) >> 8) + 1;
export const PROGRAM = [
  type('osc', 'Oscillator', 53), knob('shape', 'A', 'Oscillator', 60, [54, 102], named('osc', 0)), knob('alt', 'B', 'Oscillator', 62, [55, 103], named('osc', 1)),
  knob('lfoRate', 'LFO Rate', 'Oscillator', 64, [24, 56], hz(2.61, 30)), knob('lfoDepth', 'LFO Depth', 'Oscillator', 66, [26, 58], sides('Pitch', 'Shape', { help: 'Below the middle the LFO moves the pitch, above it the shape.' })),
  pick('filter', 'Type', 'Filter', 100, 42, FILTERS), knob('cutoff', 'Cutoff', 'Filter', 102, [43, 107]), knob('peak', 'Resonance', 'Filter', 104, [44, 108]), knob('sweepRate', 'Sweep Rate', 'Filter', 106, [46, 110], hz(2.61, 30)), knob('sweepDepth', 'Sweep Depth', 'Filter', 108, [45, 109], sides('Up', 'Down', { help: 'How far the LFO moves the cutoff: up below the middle, down above it.' })),
  pick('eg', 'Type', 'EG', 88, 14, EGS), knob('attack', 'Attack', 'EG', 90, [16, 48]), knob('release', 'Release', 'EG', 92, [19, 49]), knob('tremRate', 'Tremolo Rate', 'EG', 94, [21, 51], hz(9.32, 60)), knob('tremDepth', 'Tremolo Depth', 'EG', 96, [20, 50]),
  type('mod', 'Mod Effect', 88), knob('modTime', 'A', 'Mod Effect', 144, [28, 60], named('mod', 0)), knob('modDepth', 'B', 'Mod Effect', 146, [29, 61], named('mod', 1)),
  type('delay', 'Delay', 89), knob('delayTime', 'A', 'Delay', 200, [30, 62], named('delay', 0)), knob('delayDepth', 'B', 'Delay', 202, [31, 63], named('delay', 1)), knob('delayMix', 'Mix', 'Delay', 204, [33, 113], sides('Dry', 'Wet', {}, 'Even')),
  type('reverb', 'Reverb', 90), knob('reverbTime', 'A', 'Reverb', 256, [34, 114], named('reverb', 0)), knob('reverbDepth', 'B', 'Reverb', 258, [35, 115], named('reverb', 1)), knob('reverbMix', 'Mix', 'Reverb', 260, [36, 116], sides('Dry', 'Wet', {}, 'Even')),
  ...edits('osc', 'Oscillator Settings', 72), ...edits('mod', 'Mod Effect Settings', 152), ...edits('delay', 'Delay Settings', 208), ...edits('reverb', 'Reverb Settings', 264),
  { ...pick('arp', 'Pattern', 'Arpeggiator', 320, 117, ARPS), section: 'seq', ...word }, { ...pick('chord', 'Intervals', 'Arpeggiator', 322, 118, CHORDS), section: 'seq', ...word },
  { ...knob('steps', 'Length', 'Arpeggiator', 324, [119]), section: 'seq', format: (v) => String(stepsOf(v)), parse: (t) => { const n = Number.parseInt(t, 10); return n > 0 && n < 25 ? upTo(TOP + 1).find((v) => stepsOf(v) === n) : null; } },
  whole('seqmode', 'Play Mode', 'Sequencer', 280, { options: list(MODES) }), whole('transpose', 'Transpose', 'Sequencer', 282, { signed: true, min: -8, max: 9, control: 'number', unit: ' semitones' }), whole('gate', 'Gate Scale', 'Sequencer', 284, { min: 1, max: 100, control: 'knob', unit: '%' }),
  ...upTo(STEPS).flatMap((s) => STEP.map(([key, label, more], i) => ({ key: `s${s}${key}`, label: `Step ${s + 1} ${label}`, group: 'Steps', section: 'seq', offset: SEQ + 4 * s + i, size: 1, generator: false, ...more }))),
];
export const BY_KEY = new Map(PROGRAM.map((p) => [p.key, p])), TYPE_KEYS = Object.keys(TYPES);
export function stepsGrid({ params }) {
  const by = new Map(params.map((p) => [p.key, p])), row = (label, key, more) => ({ label, kind: 'bar', zero: 0, steps: upTo(STEPS).map((s) => by.get(`s${s}${key}`)), ...more });
  return { length: STEPS, lanes: [row('State', 'state', { min: 0, max: 2, height: 30, names: STATES }), row('Note', 'note', { min: 0, max: 127, input: 'note' }), row('Velocity', 'vel', { min: 0, max: 127 }), row('Length', 'len', { min: 0, max: 100 })] };
}
const is = (d, o, t) => [...t].every((c, i) => d[o + i] === c.charCodeAt(0));
export const isProgram = (d) => d?.length === SIZE && is(d, 0, 'PROG') && is(d, SIZE - 4, 'PRED');
export const isGlobal = (d) => d?.length === GLOBAL_SIZE && is(d, 0, 'GLOB') && is(d, GLOBAL_SIZE - 4, 'GLED');
export const nameAt = (d) => text(d, 12, 16), setName = (d, t) => { putText(d, 12, 16, String(t).replace(/[^ \-0-9A-Z_a-z]/g, '')); return d; };
const NAME_OK = /^[ \-0-9A-Z_a-z]$/;
export const nameField = { length: 15, allow: (c) => NAME_OK.test(typeof c === 'number' ? String.fromCharCode(c) : c), get: nameAt, set: setName, help: 'Up to 15 characters: letters, digits, space, - and _.' };
export const put = (d, key, v) => { const p = BY_KEY.get(key); if (p.set) p.set(d, v); else if (p.size === 2) { d[p.offset] = v & 255; d[p.offset + 1] = v >> 8 & 255; } else d[p.offset] = v; return d; };
export const get = (d, key) => { const p = BY_KEY.get(key); if (p.get) return p.get(d); if (p.size !== 2) return d[p.offset]; const v = d[p.offset] | d[p.offset + 1] << 8; return p.signed ? (v << 16) >> 16 : v; };
export function initProgram(name = 'Init') {
  const d = new Uint8Array(SIZE); d.set([80, 82, 79, 71, 0, 0, 1, 0]); d.set([80, 82, 69, 68], SIZE - 4); d.fill(255, 328, SIZE - 4); d[287] = d[327] = 128; setName(d, name);
  for (const [k, v] of Object.entries({ osc: 1, mod: 0, delay: 0, reverb: 0, lfoDepth: 512, cutoff: TOP, sweepDepth: 512, release: 240, modTime: 512, modDepth: 512, delayTime: 512, delayDepth: 512, delayMix: 512, reverbTime: 512, reverbDepth: 512, reverbMix: 512, steps: TOP, gate: 100 })) put(d, k, v);
  upTo(STEPS).forEach((s) => { put(d, `s${s}state`, 0); put(d, `s${s}note`, 60); put(d, `s${s}vel`, 100); put(d, `s${s}len`, 50); }); return d;
}

// ---------------------------------------------------------------- live messages: [controller, value] pairs
const places = (n) => Math.floor(128 / n);
/** A knob: the controller for the low bits first, then that for the upper ones, as with its NRPNs. Fourteen bits for the ten inside. null: only in the whole program
 *  (the settings of the types have NRPNs, but the unit takes none until its global setting for them is on). */
export function messagesFor(p, v) {
  if (!p.cc || p.kind) return null; if (p.options) return [[p.cc[0], v * places(p.options.length) + (places(p.options.length) >> 1)]];
  return [...(p.cc[1] ? [[p.cc[1], (v & 7) << 4]] : []), [p.cc[0], v >> 3]];
}
const BY_CC = new Map(PROGRAM.flatMap((p) => (p.cc ?? []).map((c, i) => [c, { p, low: i === 1 }])));
export const ofCC = (c) => BY_CC.get(c);
/** Reads the controllers the unit sends: next(controller, value, data) -> { p, v } or null. The list of a type has the loaded units behind its own entries. */
export function decoder() {
  const lows = new Map();
  return (c, v, d, ctx) => {
    const hit = BY_CC.get(c); if (!hit) return null; const { p, low } = hit;
    if (p.kind) { if (!unitsOf(ctx)) return null; const values = [...upTo(TYPES[p.kind].length), ...loaded(ctx, p.kind).map((u) => u.value)]; return { p, v: values[Math.min(values.length - 1, Math.floor(v / places(values.length)))] }; }
    if (p.options) return { p, v: Math.min(p.options.length - 1, Math.floor(v / places(p.options.length))) };
    if (low) { lows.set(p.key, v); return { p, v: (get(d, p.key) & ~7) | v >> 4 }; }
    const at = lows.get(p.key) ?? 0; return { p, v: v << 3 | at >> 4 };
  };
}

// ---------------------------------------------------------------- global settings
const OFF_ON = ['Off', 'On'], g = (offset, key, label, group, names, more = {}) => ({ key, label, group, offset, size: 1, options: list(names), ...more });
export const GLOBAL = [
  g(4, 'inroute', 'Input Route', 'Audio input', ['Oscillator mod', 'Before filter', 'Before EG', 'Before mod effect', 'Before delay', 'Before reverb', 'Before master', 'After master'], { help: 'Where the audio input joins the sound.' }),
  g(5, 'incut', 'Input Route Cut', 'Audio input', OFF_ON, { help: 'On: Input Route is off while the oscillator uses the audio input.' }), g(6, 'ingain', 'Input Gain', 'Audio input', [-85, -36, -24, -18, -12, -9, -6, -3, -2, -1, 0, 1, 2, 3, 6, 9].map((x) => `${x > 0 ? '+' : ''}${x} dB`)), g(7, 'mono', 'Output', 'Audio input', ['Stereo', 'Mono']),
  g(15, 'channel', 'MIDI Channel', 'MIDI', upTo(16).map((i) => String(i + 1))), g(14, 'route', 'MIDI Route', 'MIDI', ['USB + MIDI', 'USB', 'MIDI only'], { help: 'MIDI only switches the USB MIDI off. The editor then loses its USB connection until you change it on the unit.' }), g(12, 'short', 'Short Messages', 'MIDI', OFF_ON, { help: 'Notes and control changes. The live edits need it.' }), g(13, 'nrpn', 'NRPN Messages', 'MIDI', OFF_ON, { help: 'The unit sends and takes the settings of the types as NRPN. This editor does not need it.' }),
  g(11, 'clock', 'Clock Source', 'Clock and sync', ['Internal', 'Auto', 'USB']), g(10, 'tempo', 'Tempo Range', 'Clock and sync', ['Narrow', 'Wide']), g(8, 'syncout', 'Sync Out Polarity', 'Clock and sync', ['Rise', 'Fall']), g(9, 'syncin', 'Sync In Polarity', 'Clock and sync', ['Rise', 'Fall']), g(16, 'syncunit', 'Sync Unit', 'Clock and sync', ['2 steps', 'Every step']),
  g(17, 'legato', 'EG Legato', 'Other', OFF_ON, { help: 'On: the EG does not start again while a key is held.' }), g(18, 'power', 'Auto Power Off', 'Other', OFF_ON),
];
export const MIDI_ONLY = 2, ROUTE = 14;
export const initGlobal = () => { const d = new Uint8Array(GLOBAL_SIZE); d.set([71, 76, 79, 66]); d.fill(255, 19, 28); d.set([71, 76, 69, 68], 28); d[4] = 3; d[6] = 6; d[5] = d[11] = d[12] = d[17] = d[18] = 1; return d; };

/** What the editor keeps of a unit in a slot, from the head the unit sends; the shorter form of Korg's table too. */
export function slotOf(h) {
  const P = PLATFORMS.nts1mkii, x = h.length >= P.params && u32(h, 0) === P.head ? headOf2(h, P) : null;
  if (x) return { name: x.name, version: x.version, id: [...h.subarray(12, 24)], params: x.params };
  return { name: text(h, 18, 14) || '(no name)', version: `${h[16]}.${h[15]}.${h[14]}`, id: [...h.subarray(6, 18)] };
}
