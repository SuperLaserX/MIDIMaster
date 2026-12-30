// Novation Bass Station, the keyboard of 1993: the 32 bytes of a program and its messages. Its own program is not available here. The form is the one
// the Bass Station Rack takes and sends ("Sb" on its panel), read from the Rack's program V1.5. docs/devices/novation-bassstation.md.
import * as R from './novation-bassstationrack-data.js';

export const PROGRAM = R.KEYBOARD, COUNT = 7;
const { G } = R;
/** One bit of several is on for each choice; what else is in the byte stays. */
const one = (group, key, label, offset, choices, more = {}) => {
  const mask = choices.reduce((m, [bit]) => m | (1 << bit), 0);
  return { group, key, label, offset, size: 1, min: 0, options: choices.map(([, name], i) => [i, name]), get: (d) => Math.max(0, choices.findIndex(([bit]) => (d[offset] >> bit) & 1)), set: (d, v) => { d[offset] = (d[offset] & ~mask & 255) | (1 << choices[v][0]); }, ...more };
};
const flag = (group, key, label, offset, bit, names, more = {}) => ({ group, key, label, offset, size: 1, min: 0, options: names.map((n, i) => [i, n]), get: (d) => (d[offset] >> bit) & 1, set: (d, v) => { d[offset] = (d[offset] & ~(1 << bit) & 255) | (v << bit); }, ...more });
const own = (key, more = {}) => { const p = { ...R.PARAMS.find((x) => x.key === key), ...more }; delete p.cc; return p; };
export const twelve = (d) => ((d[0x1a] >> 3) & 1) === 1;
const rackMix = (v) => 0x55 + ((v * 0xab) >> 8); // the Rack's knob also has the external input, below 55h
const share = (x) => `${Math.round(100 * x)} %`;
const mixText = (v) => (v < 3 ? 'Only 1' : v < 126 ? `1, and 2 at ${share(R.mixLevels(rackMix(v))[1] / R.mixLevels(rackMix(v))[0])}` : v < 131 ? '1 and 2' : v < 253 ? `2, and 1 at ${share(R.mixLevels(rackMix(v))[0] / R.mixLevels(rackMix(v))[1])}` : 'Only 2');
const width = (group, n, at) => one(group, `widthBy${n}`, 'Pulse width source', 0x1c, at, { help: 'Second LFO: a slow LFO of its own, not the LFO of the panel.' });
const envelope = (n) => ['attack', 'decay', 'sustain', 'release', 'velocity'].map((k) => own(k + n));
export const PARAMS = [
  flag(G.osc, 'wave1', 'Oscillator 1 waveform', 0x1b, 4, ['Pulse', 'Sawtooth']), flag(G.osc, 'wave2', 'Oscillator 2 waveform', 0x1b, 0, ['Pulse', 'Sawtooth']),
  one(G.osc, 'range2', 'Oscillator 2 range', 0x1b, [[1, "16'"], [2, "8'"], [3, "4'"], [5, "2'"]], { help: "Oscillator 1 is at 8'." }), own('semitone'), own('detune'),
  own('mix', { centre: 128, format: mixText, help: 'From oscillator 1 over both to oscillator 2.' }),
  own('env1'), own('lfo1'), own('width1'), width(G.mod1, 1, [[7, 'Second LFO'], [5, 'Manual'], [6, 'Envelope 2']]),
  own('env2'), own('lfo2'), own('width2'), width(G.mod2, 2, [[3, 'Second LFO'], [1, 'Manual'], [2, 'Envelope 2']]),
  own('cutoff', { format: String, help: undefined }), own('resonance'), flag(G.filter, 'slope', 'Cut-off', 0x1a, 3, ['24 dB', '12 dB']),
  own('filterLfo'), own('filterEnv', { format: (v, d) => (d && twelve(d) ? String(v) : `${R.bend(v) > 0 ? '+' : ''}${R.bend(v)}`) }),
  flag(G.filter, 'source', 'Mod Depth knob sets', 0x1a, 4, ['LFO depth', 'Envelope 2 depth'], { help: 'Which of the two the knob changes. Both depths always work.' }),
  ...envelope(1), ...envelope(2),
  one(G.lfo, 'lfoWave', 'Waveform', 0x1a, [[2, 'Random'], [0, 'Triangle'], [1, 'Sawtooth']]), own('speed', { format: (v) => (v < 4 ? 'Stopped' : String(v)) }), own('delay'),
  own('portamento'), one(G.play, 'trigger', 'Triggering', 0x1f, [[5, 'Multi'], [6, 'Single'], [7, 'Autoglide']], { help: 'Multi: every note starts the envelopes. Single: only the first of tied notes. Autoglide: tied notes also glide.' }),
  own('wheelPitch', { ...nibble(0x1e, 0) }), own('wheelFilter', { ...nibble(0x1e, 4) }), own('bendRange', { offset: 0x1d }),
];
function nibble(offset, shift) { return { offset, get: (d) => (d[offset] >> shift) & 15, set: (d, v) => { d[offset] = (d[offset] & ~(15 << shift) & 255) | (v << shift); } }; }

/** A program of the Rack in the keyboard's form, as the Rack's own "Sb" makes it (but that loses 12 dB and the use of the Mod Depth knob,
 * which the Rack does take: two copies the wrong way round at 76E1). Sync, aftertouch, breath, MIDI clock and the external input are lost. */
export function fromRack(d) {
  const o = Uint8Array.from(d).subarray(0, PROGRAM).slice(), a = d[0x20], w = d[0x21];
  o[0x1d] = d[0x1e]; o[0x1e] = d[0x1a];
  o[0x1a] = ([4, 1, 2][a & 3] ?? 0) | ((a & 4) << 1) | ((a & 8) << 1);
  o[0x1b] = ((a >> 4) & 1) | ((a >> 7) << 4) | [2, 4, 8, 0x20][(a >> 5) & 3];
  o[0x1c] = ([8, 2, 4][w & 3] ?? 0) | ([0x80, 0x20, 0x40][(w >> 2) & 3] ?? 0);
  o[0x1f] = 3 | ([0x20, 0x40, 0x80][(w >> 4) & 3] ?? 0);
  const m = d[3] - 0x55; o[3] = m < 0 ? 0 : m + (m >> 1); return o;
}
export const toRack = (b) => R.fromKeyboard(b);
export const initProgram = () => fromRack(R.initProgram());

// ------------------------------------------------------------------ messages
const message = (type, bytes) => Uint8Array.from([0xf0, 0, 0x20, 0x29, 1, 2, type, ...[...bytes].flatMap((x) => [x >> 4, x & 15]), 0xf7]);
export const single = (d) => message(0x22, d);
export const bank = (list) => message(0x11, list.flatMap((d) => [...d]));
/** {kind: 'program' | 'bank', programs, whole}; null for everything else, also for the Rack's own form. */
export function parse(raw) {
  const m = R.parse(raw); if (!m || !m.kind.startsWith('keyboard')) return null; const own = m.kind === 'keyboard', type = raw[6] === 0x22 || raw[6] === 0x11;
  const whole = m.whole && type; return { kind: own ? 'program' : 'bank', whole, programs: whole ? R.upTo(own ? 1 : COUNT).map((i) => m.bytes.slice(i * PROGRAM, (i + 1) * PROGRAM)) : [] };
}
