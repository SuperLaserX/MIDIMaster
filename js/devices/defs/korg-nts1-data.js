// The settings of the Korg NTS-1 as MIDI reaches them (1.20): one control change each. From its own program, run in an emulator
// (docs/devices/korg-nts1.md, tests/korg-nts1-emu.test.js).
//   A knob's 0-127 becomes 8 x the value inside, 127 the top (1023).
//   Its table has 102-107 for the six settings of a user oscillator, but it takes none of them: those are turned on the unit only.
//   A list has 128 / n places for each of its n entries, and n counts the user units that are loaded: so the editor reads the slots first.
// The sound here has one byte a setting: the knob's 0-127, or the place in the list, user units by their slot.
import { unitsOf, KINDS } from './korg-prologue-units.js';

export const NAME = 'NTS-1', PRODUCT = 0x57;
export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const list = (...l) => l.map((x, i) => [i, x]), one = (v) => v.toFixed(1), top = (v) => (v >= 127 ? 1023 : v * 8);
export const OSCS = ['Saw', 'Triangle', 'Square', 'VPM'], MODS = ['Off', 'Chorus', 'Ensemble', 'Phaser', 'Flanger'], DELAYS = ['Off', 'Stereo', 'Mono', 'Ping Pong', 'High Pass', 'Tape'], REVERBS = ['Off', 'Hall', 'Plate', 'Space', 'Riser', 'Submarine'];
export const FILTERS = ['LP 2-pole', 'LP 4-pole', 'BP 2-pole', 'BP 4-pole', 'HP 2-pole', 'HP 4-pole', 'Off'], EGS = ['ADSR', 'AHR', 'AR', 'AR Loop', 'Open'];

// ---------------------------------------------------------------- what its display shows for a knob
/** Below the middle to one side, above it to the other; the middle is 500-524. */
const sides = (low, high, none = 'Off') => (v) => { const x = top(v); return x < 500 ? `${low} ${Math.floor((500 - x) / 5 + 0.5)}%` : x > 524 ? `${high} ${Math.floor((x - 524) / 4.99 + 0.5)}%` : none; };
/** Two straight lines: slow to the middle, fast above it. */
const rate = (mid, most) => (v) => { const t = top(v) / 1023; return `${one(t < 0.5 ? 2 * t * mid : mid + (2 * t - 1) * (most - mid))} Hz`; };
const percent = (v) => `${Math.floor(top(v) / 10.23 + 0.5)}%`;
export const shown = { lfoRate: rate(250540 / 96000, 30), tremRate: rate(894785 / 96000, 60), lfoDepth: sides('Pitch', 'Shape'), sweepDepth: sides('Up', 'Down'), mix: sides('Dry', 'Wet', 'Even'), percent };

// ---------------------------------------------------------------- the settings
const pick = (key, label, group, cc, names, more = {}) => ({ key, label, group, cc, options: list(...names), ...more });
const knob = (key, label, group, cc, format, more = {}) => ({ key, label, group, cc, min: 0, max: 127, control: 'knob', ...(format ? { format } : {}), ...more });
/** A list with the user units of a kind behind its own entries: only those that are loaded, the chosen one too when it is not there. */
const withUnits = (key, label, group, cc, names, kind) => pick(key, label, group, cc, names, {
  kind, own: names.length, relayout: true, max: names.length + KINDS[kind].slots - 1,
  dynamic: (d, ctx) => ({ options: [...list(...names), ...upTo(KINDS[kind].slots).filter((s) => unitsOf(ctx)?.[kind]?.[s] || d[AT[key]] === names.length + s).map((s) => [names.length + s, `User ${s + 1}: ${unitsOf(ctx)?.[kind]?.[s]?.name ?? 'not loaded'}`])] }),
});
const s8 = (v) => (v << 24) >> 24, name = (b) => { const l = [...b], end = l.indexOf(0); return String.fromCharCode(...(end < 0 ? l : l.slice(0, end)).filter((c) => c > 31 && c < 127)).trim(); };
/** The settings of a user oscillator as the unit takes them: percent, percent both ways, a number (shown from 1 when it starts at 0). */
export const paramsOf = (d) => upTo(Math.min(6, d[32])).map((i) => {
  const b = d.slice(36 + 16 * i, 52 + 16 * i), kind = Math.min(2, b[2]), max = Math.min(100, Math.max(0, s8(b[1]))), low = Math.min(max, Math.max(-100, s8(b[0])));
  return { name: name(b.slice(3)), min: kind ? low : Math.max(0, low), max, kind };
});
const has = (key) => ({ dynamic: (d) => ({ readOnly: !d[AT[key]], ...(d[AT[key]] ? {} : { help: 'The unit takes it only while an effect is on.' }) }) });
export const PARAMS = [
  withUnits('osc', 'Type', 'Oscillator', 53, OSCS, 'osc'), knob('shape', 'Shape', 'Oscillator', 54, percent), knob('alt', 'Alt', 'Oscillator', 55, percent, { help: 'On the unit: OSC and knob B.' }),
  knob('lfoRate', 'LFO Rate', 'Oscillator', 24, shown.lfoRate), knob('lfoDepth', 'LFO Depth', 'Oscillator', 26, shown.lfoDepth, { help: 'Below the middle the LFO moves the pitch, above it the shape.' }),
  pick('filter', 'Type', 'Filter', 42, FILTERS), knob('cutoff', 'Cutoff', 'Filter', 43, percent), knob('peak', 'Resonance', 'Filter', 44, percent),
  knob('sweepDepth', 'Sweep Depth', 'Filter', 45, shown.sweepDepth, { help: 'How far the LFO moves the cutoff: up below the middle, down above it.' }), knob('sweepRate', 'Sweep Rate', 'Filter', 46, shown.lfoRate),
  pick('eg', 'Type', 'EG', 14, EGS), knob('attack', 'Attack', 'EG', 16, percent), knob('release', 'Release', 'EG', 19, percent),
  knob('tremRate', 'Tremolo Rate', 'EG', 20, shown.tremRate), knob('tremDepth', 'Tremolo Depth', 'EG', 21, percent),
  withUnits('mod', 'Type', 'Mod Effect', 88, MODS, 'mod'), knob('modTime', 'Time', 'Mod Effect', 28, percent, has('mod')), knob('modDepth', 'Depth', 'Mod Effect', 29, percent, has('mod')),
  withUnits('delay', 'Type', 'Delay', 89, DELAYS, 'delay'), knob('delayTime', 'Time', 'Delay', 30, percent, has('delay')), knob('delayDepth', 'Depth', 'Delay', 31, percent, has('delay')), knob('delayMix', 'Mix', 'Delay', 33, shown.mix, has('delay')),
  withUnits('reverb', 'Type', 'Reverb', 90, REVERBS, 'reverb'), knob('reverbTime', 'Time', 'Reverb', 34, percent, has('reverb')), knob('reverbDepth', 'Depth', 'Reverb', 35, percent, has('reverb')), knob('reverbMix', 'Mix', 'Reverb', 36, shown.mix, has('reverb')),
  pick('arp', 'Pattern', 'Arpeggiator', 117, ['Up', 'Down', 'Up-Down', 'Down-Up', 'Converge', 'Diverge', 'Converge-Diverge', 'Diverge-Converge', 'Random', 'Stochastic']),
  pick('chord', 'Intervals', 'Arpeggiator', 118, ['Octave', 'Major', 'Suspended', 'Augmented', 'Minor', 'Diminished']),
  knob('steps', 'Length', 'Arpeggiator', 119, (v) => String(stepsOf(v)), { parse: (t) => { const n = Number.parseInt(t, 10); return n > 0 && n < 25 ? upTo(128).find((v) => stepsOf(v) === n) : null; } }),
].map((p, offset) => ({ ...p, offset, size: 1 }));
export function stepsOf(v) { return (((top(v) >> 2) * 24) >> 8) + 1; }
export const SIZE = PARAMS.length, AT = Object.fromEntries(PARAMS.map((p) => [p.key, p.offset])), BY_CC = new Map(PARAMS.map((p) => [p.cc, p]));
export const initSound = () => { const d = new Uint8Array(SIZE), put = (o) => { for (const [k, v] of Object.entries(o)) d[AT[k]] = v; }; put({ lfoDepth: 64, cutoff: 127, sweepDepth: 64, release: 30, modTime: 64, modDepth: 64, delayTime: 64, delayDepth: 64, delayMix: 64, reverbTime: 64, reverbDepth: 64, reverbMix: 64, steps: 127 }); return d; };
export const isSound = (d) => d?.length === SIZE && PARAMS.every((p) => d[p.offset] <= (p.options && !p.kind ? p.options.length - 1 : p.max));

// ---------------------------------------------------------------- the values it takes
const loaded = (kind, ctx) => upTo(KINDS[kind].slots).filter((s) => unitsOf(ctx)?.[kind]?.[s]);
const places = (n) => Math.floor(128 / n);
/** The value of a control change for a setting; null for a user unit that is not loaded. */
export function toCC(p, v, ctx) {
  if (!p.options) return v & 127;
  const units = p.kind ? loaded(p.kind, ctx) : [], own = p.kind ? p.own : p.options.length, at = v < own ? v : own + units.indexOf(v - own); if (at < Math.min(v, own)) return null;
  return at * places(own + units.length) + (places(own + units.length) >> 1);
}
/** The setting for the value of a control change, as the unit takes it. */
export function fromCC(p, v, ctx) {
  if (!p.options) return v;
  const units = p.kind ? loaded(p.kind, ctx) : [], own = p.kind ? p.own : p.options.length, n = own + units.length, at = Math.min(n - 1, Math.floor(v / places(n))); return at < own ? at : own + units[at - own];
}
