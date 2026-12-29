// Korg volca modular: its knobs, patterns and messages, from its own program (1.08; docs/devices/korg-volca-modular.md).
import { pack, unpack } from './korg-volca-nubass-pattern.js';
import { firmwarePresets } from './firmware-presets.js';
import { fskImage } from './korg-volca-fsk.js';
import { unpackLh5 } from './lh5.js';

export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const PATTERN = 0x300, STEPS = 16, PATTERNS = 16, QUARTERS = 4, NAME = 'volca modular';
const u16 = (d, o) => d[o] | d[o + 1] << 8, put16 = (d, o, v) => { d[o] = v & 255; d[o + 1] = v >> 8 & 255; };
const bit = (d, o, i) => u16(d, o) >> i & 1, setBit = (d, o, i, on) => put16(d, o, on ? u16(d, o) | 1 << i : u16(d, o) & ~(1 << i));
const OFF_ON = [[0, 'Off'], [1, 'On']], signed = (v) => (v > 0 ? `+${v}` : String(v)), NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], noteText = (n) => `${NOTE[(n % 12 + 12) % 12]}${Math.floor(n / 12) - 1}`;

// ------------------------------------------------------------------ knobs
// key, label, group, control change, place in the unit (motion goes in that order)
export const KNOBS = [['ratio', 'Ratio', 'Source', 40, 0], ['mod', 'Mod', 'Source', 41, 2], ['fold', 'Fold', 'Source', 42, 1], ['attack', 'Attack', 'Envelope', 43, 3], ['release', 'Release', 'Envelope', 44, 4], ['shape', 'Shape', 'Rise and Fall', 45, 5], ['time', 'Time', 'Rise and Fall', 46, 6], ['cutoff1', 'Cutoff 1', 'Low Pass Gates', 47, 7], ['cutoff2', 'Cutoff 2', 'Low Pass Gates', 48, 8], ['space', 'Space Out Amount', 'Space Out', 49, 9]];
const HELP = { ratio: 'The pitch of the modulator against the carrier.', mod: 'How much the modulator bends the carrier.', fold: 'Folds the wave: more overtones.', space: 'How much reverb.' };
export const initKnobs = () => Uint8Array.from([0, 0, 0, 0, 64, 64, 64, 127, 127, 0]);
export const knobParams = () => KNOBS.map(([key, label, group, cc], i) => ({ key, label, group, section: 'knobs', offset: i, size: 1, min: 0, max: 127, cc, help: HELP[key] }));

// ------------------------------------------------------------------ the pattern
export const O = { note: 0x18, active: 0x30, held: 0x32, tieIn: 0x34, tieOut: 0x36, flags: 0x38, tuned: 0x3b, scale: 0x3c, key: 0x3d, motion: 0x40, cents: 0x54, values: 0x60 };
const HEAD = [0x50, 0x54, 0x48, 0x44], END = [0x50, 0x54, 0x46, 0x54];
/** The notes of each scale (the table at 0801AC5E); the last one runs down. */
export const SCALES = [['Chromatic', [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]], ['Major', [0, 2, 4, 5, 7, 9, 11]], ['Minor', [0, 2, 3, 5, 7, 8, 10]], ['Harmonic Minor', [0, 2, 3, 5, 7, 8, 11]], ['Melodic Minor', [0, 2, 3, 5, 7, 9, 11]], ['Dorian', [0, 2, 3, 5, 7, 9, 10]], ['Phrygian', [0, 1, 3, 5, 7, 8, 10]], ['Lydian', [0, 2, 4, 6, 7, 9, 11]], ['Exotic 1', [0, 1, 3, 6, 7, 8, 11]], ['Exotic 2', [0, 2, 4, 6, 8, 10]], ['Japanese', [0, 1, 5, 7, 8]], ['Minor Pentatonic', [0, 3, 5, 7, 10]], ['Major Pentatonic', [0, 2, 4, 7, 9]], ['Chromatic Reverse', [0, -1, -2, -3, -4, -5, -6, -7, -8, -9, -10, -11]]];
export const isPattern = (d) => d?.length === PATTERN && HEAD.every((x, i) => d[i] === x) && END.every((x, i) => d[PATTERN - 4 + i] === x);
export function initPattern() { const d = new Uint8Array(PATTERN); d.set(HEAD); d.set(END, PATTERN - 4); put16(d, O.active, 0xffff); put16(d, O.flags, 0x1000); d[O.tuned] = 255; return d; }
/** The MIDI note a key 0-15 of the unit gives in the pattern's scale and key (080127f0): key 4 is the root. */
export function noteOf(d, octave, key) {
  const [, scale] = SCALES[d[O.scale]] ?? SCALES[0], n = scale.length; let i = key - 3, oct = octave; if (i < 0) { i += n; oct--; } oct += Math.floor(i / n); return 60 + scale[i % n] + (d[O.key] % 12) + 12 * (d[O.scale] === 13 ? -oct : oct);
}
export const stepNote = (d, s) => { const v = d[O.note + s]; return v & 128 ? noteOf(d, (v >> 4 & 7) - 4, v & 15) : null; };
export const NONE = 256, motionKey = (k, h) => `m${k}h${h}`;
const moveAt = (k, h) => O.values + 64 * k + h, moveMask = (k) => O.motion + 2 * k;
/** Motion is on or off for a whole step; a first value fills its four quarters. */
function putMotion(d, k, h, v) { const s = h >> 2, m = moveMask(k); if (v === NONE) { setBit(d, m, s, 0); return; } if (!bit(d, m, s)) d.fill(v, moveAt(k, 4 * s), moveAt(k, 4 * s + 4)); setBit(d, m, s, 1); d[moveAt(k, h)] = v; }
export function patternParams() {
  const ps = [], add = (key, label, group, offset, o) => ps.push({ key, label, group, section: 'pattern', offset, size: 1, ...o }), flag = (b) => ({ options: OFF_ON, control: 'switch', size: 2, get: (d) => bit(d, O.flags, b), set: (d, v) => setBit(d, O.flags, b, v) });
  add('scale', 'Scale', 'Pattern', O.scale, { options: SCALES.map(([t], i) => [i, t]), relayout: true, help: 'The keys of the unit play the notes of the scale.' });
  add('key', 'Key', 'Pattern', O.key, { options: NOTE.map((t, i) => [i, t]), relayout: true, help: 'The root of the scale.' });
  // the two directions exclude each other on the unit
  add('direction', 'Direction', 'Pattern', O.flags, { size: 2, options: [[0, 'Forward'], [1, 'Bounce'], [2, 'Stochastic']], get: (d) => (bit(d, O.flags, 11) ? 2 : bit(d, O.flags, 10)), set: (d, v) => { setBit(d, O.flags, 10, v === 1); setBit(d, O.flags, 11, v === 2); }, help: 'Bounce: back again after the last step. Stochastic: each time it draws one step on, two on, one back or the same step.' });
  add('long', 'Long Gate', 'Pattern', O.flags, { ...flag(9), help: 'Notes sound until the next one.' });
  add('motion', 'Motion', 'Pattern', O.flags, { ...flag(12), help: 'Plays the motion steps.' });
  add('tuning', 'Micro Tuning', 'Micro Tuning', O.tuned, { options: [[255, 'Off'], ...SCALES.map(([t], i) => [i, `For ${t}`])], help: 'The scale the tuning is for. It is heard only while the pattern has that scale.' });
  for (const i of upTo(12)) add(`cent${i}`, `Degree ${i + 1}`, 'Micro Tuning', O.cents + i, { signed: true, min: -100, max: 100, format: (v) => `${signed(v)} ct`, dynamic: (d) => (i < (SCALES[d[O.scale]] ?? SCALES[0])[1].length ? {} : { hidden: true }) });
  for (const s of upTo(STEPS)) {
    const S = `Step ${s + 1}`, o = O.note + s, sw = (key, label, at, help) => add(`s${s}${key}`, label, 'Steps', at, { options: OFF_ON, control: 'switch', size: 2, get: (d) => bit(d, at, s), set: (d, v) => setBit(d, at, s, v), help });
    add(`s${s}key`, `${S} Note`, 'Steps', o, { min: 0, max: 16, help: 'One of the 16 keys of the unit. Key 4 is the root.', get: (d) => (d[o] & 128 ? (d[o] & 15) + 1 : 0), set: (d, v) => { d[o] = v ? 128 | (d[o] & 128 || d[o] >> 4 ? d[o] & 112 : 64) | v - 1 : 0; }, format: (v) => (v ? `Key ${v}` : 'None'), dynamic: (d) => ({ format: (v) => (v ? `${noteText(noteOf(d, d[o] & 128 ? (d[o] >> 4 & 7) - 4 : 0, v - 1))} (key ${v})` : 'None') }) });
    add(`s${s}oct`, `${S} Octave`, 'Steps', o, { min: -4, max: 3, get: (d) => (d[o] >> 4 & 7) - 4, set: (d, v) => { d[o] = d[o] & 143 | v + 4 << 4; }, format: signed });
    sw('in', `${S} Tied`, O.tieIn, 'Goes on from the step before, without a new attack.'); sw('out', `${S} Tie to Next`, O.tieOut, 'Sounds on until the next step.'); sw('act', `${S} Active`, O.active, 'Off: the pattern jumps over this step.');
    sw('held', `${S} Recorded Long`, O.held, 'Long Gate was on when the unit recorded the step. It changes nothing in what you hear.');
  }
  for (const [, label, , , k] of KNOBS) for (const h of upTo(STEPS * QUARTERS)) add(motionKey(k, h), `${label} ${(h >> 2) + 1}.${(h & 3) + 1}`, 'Motion', moveAt(k, h), { min: 0, max: NONE, get: (d) => (bit(d, moveMask(k), h >> 2) ? d[moveAt(k, h)] : NONE), set: (d, v) => putMotion(d, k, h, v), format: (v) => (v === NONE ? 'None' : String(v)) });
  return ps;
}
const lane = (by, keys, label, o) => ({ label, kind: 'bar', zero: 0, steps: keys.map((k) => by.get(k)), ...o });
export const stepsGrid = ({ params }) => {
  const by = new Map(params.map((p) => [p.key, p])), l = (sub, label, o = {}) => lane(by, upTo(STEPS).map((s) => `s${s}${sub}`), label, { min: 0, max: 1, height: 24, names: ['Off', 'On'], ...o });
  return { length: STEPS, lanes: [l('key', 'Note', { max: 16, height: 70, names: undefined }), l('oct', 'Octave', { min: -4, max: 3, height: 40, names: undefined }), l('in', 'Tied'), l('out', 'Tie to Next'), l('act', 'Active', { names: ['Skip', 'Play'] }), l('held', 'Recorded Long')] };
};
export const motionGrid = ({ params, data }) => {
  const by = new Map(params.map((p) => [p.key, p]));
  return { length: STEPS * QUARTERS, stepLabel: (h) => (h & 3 ? '·' : String((h >> 2) + 1)), groups: KNOBS.map(([key, label, , , k]) => ({ key, label, title: label, folded: !data || !u16(data, moveMask(k)) })), lanes: KNOBS.map(([key, label, , , k]) => lane(by, upTo(STEPS * QUARTERS).map((h) => motionKey(k, h)), label, { min: 0, max: NONE, height: 60, group: key, names: { [NONE]: 'None' } })) };
};

// ------------------------------------------------------------------ messages (Korg ID 42, model 00 01 4E)
const PACKED = pack(new Uint8Array(PATTERN)).length;
export const msg = {
  /** The pattern being played (40), or into a memory 0-15 (4C). */
  pattern: (d, channel = 0) => Uint8Array.from([0xf0, 0x42, 0x30 | channel, 0, 1, 0x4e, 0x40, ...pack(d), 0xf7]),
  store: (n, d, channel = 0) => Uint8Array.from([0xf0, 0x42, 0x30 | channel, 0, 1, 0x4e, 0x4c, n & 15, ...pack(d), 0xf7]),
  knob: (i, v, channel = 0) => [0xb0 | channel, KNOBS[i][3], v & 127],
};
export const isOwn = (r) => r?.[0] === 0xf0 && r[1] === 0x42 && (r[2] & 0xf0) === 0x30 && !r[3] && r[4] === 1 && r[5] === 0x4e;
/** { data, n } of a pattern (n: null for the one being played). */
export function parse(r) {
  if (!isOwn(r) || r.at(-1) !== 0xf7) return null; const from = r[6] === 0x40 ? 7 : r[6] === 0x4c ? 8 : 0; if (!from || r.length !== from + PACKED + 1 || from === 8 && r[7] >= PATTERNS) return null;
  const data = unpack(r.slice(from, -1)); return isPattern(data) ? { data, n: from === 8 ? r[7] : null } : null;
}

// ------------------------------------------------------------------ the factory's 16 patterns, packed in the user's copy of the update
const PACK = [0x53, 0x51, 0x45, 0x5a], PIECE = 0x2000;
export const firmware = firmwarePresets({
  id: 'korg-volca-modular', unit: NAME, what: 'factory patterns', file: 'its system update (the .wav, or the .zip Korg offers)', size: PATTERNS * PATTERN, accept: '.wav,.zip', shipped: () => null,
  complete: (t) => upTo(PATTERNS).every((n) => isPattern(t.subarray(n * PATTERN, (n + 1) * PATTERN))),
  find: (b) => {
    const image = fskImage(b) ?? b;
    for (let i = image.indexOf(PACK[0]); i >= 0; i = image.indexOf(PACK[0], i + 1)) {
      if (!PACK.every((x, k) => image[i + k] === x) || u16(image, i + 8) !== 2 * PIECE) continue; const d = unpackLh5(image.subarray(i + 14), 2 * PIECE); if (!d) continue;
      const out = new Uint8Array(PATTERNS * PATTERN); for (const n of upTo(PATTERNS)) { const at = (n >> 3) * PIECE + (n & 7) * PATTERN; out.set(d.subarray(at, at + PATTERN), n * PATTERN); } return out;
    }
    return null;
  },
});
export const factoryPattern = (n) => firmware.tables()?.slice(n * PATTERN, (n + 1) * PATTERN) ?? null;
