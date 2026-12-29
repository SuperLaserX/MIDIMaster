// Novation Super Bass Station (1997, program V1.9): the 54 bytes of a program, the settings of the unit and the messages. Everything comes from the
// program and was checked by running it (tools/bassstation/check-super.mjs). docs/devices/novation-superbassstation.md.
import { upTo, two, mixLevels, fromKeyboard as rackFromKeyboard } from './novation-bassstationrack-data.js';

export { upTo, two, mixLevels };
export const PROGRAM = 54, RACK = 34, KEYBOARD = 32, USER = 150, FIRST = 50, COUNT = 200, MEMORY = 0x2000, SETTINGS = 0x1ff7, CURRENT = 0x1ffd;
// Knobs with a centre: the unit makes 0 to 255 to each side, in steps of 3, then 2, then 1, with a rest around the middle.
const side = (ones, twos) => (n) => Math.min(n, ones) + 2 * Math.max(0, Math.min(n - ones, twos)) + 3 * Math.max(0, n - ones - twos), below = side(24, 48), above = side(24, 45);
/** What a knob with a centre does: -255 to 255, 0 in the middle. */
export const bend = (v) => (v < 117 ? -below(117 - v) : v > 139 ? above(v - 139) : 0);
/** The knob position nearest to that amount. */
export const unbend = (x) => { if (Math.abs(x) < 0.5) return 128; let best = 128; for (let i = 0; i < 256; i++) if (Math.abs(bend(i) - x) < Math.abs(bend(best) - x)) best = i; return best; };
const plus = (n, unit = '') => `${n > 0 ? '+' : ''}${n}${unit}`, percent = (v) => Math.round((100 * v) / 255);
/** Cents between the oscillators: 16 steps of 1/32 semitone to each side. */
export const detuneCents = (v) => { const x = bend(v); return Math.sign(x) * ((Math.abs(x) * 17) >> 8) * 3.125; };

// ------------------------------------------------------------------ fields
const bits = (offset, shift, width) => { const m = (1 << width) - 1; return { offset, size: 1, get: (d) => (d[offset] >> shift) & m, set: (d, v) => { d[offset] = (d[offset] & ~(m << shift)) | ((v & m) << shift); } }; };
const knob = (group, key, label, offset, more = {}) => ({ group, key, label, offset, size: 1, min: 0, max: 255, ...more });
const centre = (group, key, label, offset, more = {}) => knob(group, key, label, offset, { format: (v) => plus(percent(bend(v)), ' %'), centre: 128, ...more });
const number = (group, key, label, offset, max, more = {}) => ({ group, key, label, offset, size: 1, min: 0, max, ...more });
const pick = (group, key, label, offset, shift, names, more = {}) => ({ group, key, label, ...bits(offset, shift, names.length > 4 ? 3 : names.length > 2 ? 2 : 1), min: 0, options: names.map((n, i) => (Array.isArray(n) ? n : [i, n])), ...more });
const four = (group, key, label, offset, shift, more = {}) => ({ group, key, label, ...bits(offset, shift, 4), min: 0, max: 15, format: (v) => (v ? String(v) : 'Off'), ...more });
const semis = (group, key, label, shift) => ({ group, key, label, ...bits(45, shift, 4), min: 0, max: 12, format: (v) => `${v} st` });
const signed = (group, key, label, offset, shift, more = {}) => ({ group, key, label, offset, size: 1, min: -7, max: 7, centre: 0, format: (v) => plus(v), get: (d) => { const v = (d[offset] >> shift) & 15; return v > 7 ? v - 16 : v; }, set: (d, v) => { d[offset] = (d[offset] & ~(15 << shift)) | ((v & 15) << shift); }, ...more });

// ------------------------------------------------------------------ program
export const G = { sound: 'Sound', osc: 'Oscillators', mod1: 'Oscillator 1 modulation', mod2: 'Oscillator 2 modulation', mixer: 'Mixer', filter: 'Filter', env1: 'Envelope 1 (loudness)', env2: 'Envelope 2', lfo1: 'LFO 1', lfo2: 'LFO 2', play: 'Portamento and triggering', arp: 'Arpeggiator', chorus: 'Chorus', drive: 'Distortion', pan: 'Panning', wheel: 'Modulation wheel and pitch bend', touch: 'Aftertouch', breath: 'Breath controller' };
export const CATEGORIES = ['Bass', 'Hard Bass', 'Arpeggio', 'Soft Lead', 'Hard Lead', 'Porta Lead', 'Bell', 'Keyboard', 'Sound Effects', ...upTo(7).map((i) => `Spare ${i + 10}`)];
const mixText = (v) => { const [a, b] = mixLevels(v), n = (x) => `${Math.round(100 * x)} %`; return v < 3 ? 'Off' : v < 83 ? `1 at ${n(a)}` : v < 88 ? 'Only 1' : v < 168 ? `1, and 2 at ${n(b / a)}` : v < 173 ? '1 and 2' : v < 253 ? `2, and 1 at ${n(a / b)}` : 'Only 2'; };
const PWM = [[2, 'Envelope 2'], [1, 'Manual'], [0, 'LFO 2']], WAVES = ['Random', 'Triangle', 'Sawtooth', 'Square'];
export const SLOPE = { offset: 47, bit: 4 }, twelve = (d) => (d[SLOPE.offset] & SLOPE.bit) === 0;
const LOW12 = 64, TOP12 = 67; // with 12 dB the knob of the unit gives 64 to 131
// one cycle in MIDI clocks, 24 to a quarter note
const CLOCKS = ['1/32 triplet', '1/32', '1/16 triplet', '1/16', '1/8 triplet', '1/16 dotted', '1/8', '1/4 triplet', '1/8 dotted', '1/4', '1/2 triplet', '1/4 dotted', '1/2', '1/2 dotted', '1 bar', '2 bars', '3 bars', '4 bars'];
/** One cycle against a cycle of LFO 1, as the table of V1.9 has it (the manual names other values for the last three). */
const RATIO = ['1/4', '1/3', '3/8', '1/2', '2/3', '3/4', '1', '4/3', '3/2', '2', '3', '4', '7.9'];
const SYNC = [[0, 'Off'], ...RATIO.map((t, i) => [i + 1, `LFO 1 x ${t}`]), ...CLOCKS.map((t, i) => [i + 14, `Clock ${t}`])];
const SYNC_HELP = 'The length of one cycle: against a cycle of LFO 1, or in notes of the MIDI clock. The longest against LFO 1 is a fault of V1.9: the manual says 4.';
const ORDERS = ['Up', 'Down', 'Up and down', 'Up and down, ends twice', 'Random'];
const mod = (group, n, at) => [
  centre(group, `env${n}`, 'Envelope 2 to pitch', at[0]), centre(group, `lfo${n}`, 'LFO 1 to pitch', at[1]),
  knob(group, `width${n}`, 'Pulse width', at[2], { centre: 128, format: (v) => (v === 128 ? '0 (square)' : plus(v - 128)), help: 'For the pulse waveform. With Envelope 2 or LFO 2 it is the depth.' }),
  pick(group, `widthBy${n}`, 'Pulse width source', 48, n === 1 ? 2 : 0, PWM),
];
const envelope = (group, n, at) => ['Attack', 'Decay', 'Sustain', 'Release', 'Velocity'].map((l, i) => knob(group, l.toLowerCase() + n, l, at + i, { cc: (n === 1 ? 108 : 114) + i, ...(i === 4 ? { format: (v) => String((v * 100) >> 8) } : {}) }));
const lfo = (group, n, speed, delay, wave, clock) => [
  pick(group, `wave${n}l`, 'Waveform', wave, 0, WAVES),
  knob(group, `speed${n}`, 'Speed', speed, { cc: n === 1 ? 16 : 18, format: (v, d) => (d?.[clock] ? 'Synchronised' : v ? String(v) : 'Stopped') }), knob(group, `delay${n}`, 'Delay', delay, { cc: n === 1 ? 17 : 19 }),
];
const panText = (v, d) => (d?.[51] ? `Depth ${Math.min(99, v)}` : v === 64 ? 'Centre' : v < 64 ? `Left ${64 - v}` : `Right ${v - 64}`);
export const PARAMS = [
  { group: G.sound, key: 'category', label: 'Category', offset: 0, size: 1, min: 1, options: CATEGORIES.map((n, i) => [i + 1, n]), help: 'The demo of the unit and its Finder use it.' },
  pick(G.osc, 'wave1', 'Oscillator 1 waveform', 47, 7, ['Pulse', 'Sawtooth']), pick(G.osc, 'wave2', 'Oscillator 2 waveform', 47, 4, ['Pulse', 'Sawtooth']),
  pick(G.osc, 'range2', 'Oscillator 2 range', 47, 5, ["16'", "8'", "4'", "2'"], { help: "Oscillator 1 is at 8'." }),
  { group: G.osc, key: 'semitone', label: 'Semitone', offset: 17, size: 1, min: 0, max: 12, cc: 24, format: (v) => `${plus(v)} st`, help: 'Oscillator 2 above oscillator 1.', get: (d) => Math.floor(d[17] / 21), set: (d, v) => { if (Math.floor(d[17] / 21) !== v) d[17] = Math.min(255, v * 21 + 10); } },
  knob(G.osc, 'detune', 'Detune', 16, { cc: 23, centre: 128, format: (v) => `${plus(Math.round(detuneCents(v)))} ct`, help: 'Oscillator 2 against oscillator 1.' }),
  pick(G.osc, 'sync', 'Oscillator 1-2 sync', 48, 7, ['Off', 'On'], { control: 'switch', help: 'Oscillator 2 starts again with each cycle of oscillator 1.' }),
  ...mod(G.mod1, 1, [19, 20, 21]), ...mod(G.mod2, 2, [37, 38, 39]),
  knob(G.mixer, 'mix', 'Oscillators 1 and 2', 18, { cc: 28, format: mixText, help: 'From nothing to oscillator 1, then over both to oscillator 2.' }),
  knob(G.mixer, 'sub', 'Sub oscillator', 10, { cc: 29 }), knob(G.mixer, 'noise', 'Noise', 9, { cc: 30 }), knob(G.mixer, 'ring', 'Ring modulator', 8, { cc: 31 }), knob(G.mixer, 'external', 'External input', 7, { cc: 33 }),
  pick(G.mixer, 'levelSets', 'Level knob sets', 49, 2, ['Noise', 'Ring modulator', 'External input'], { help: 'Which of the three the LEVEL knob of the unit changes. All three always sound.' }),
  knob(G.filter, 'cutoff', 'Frequency', 24, { cc: 105, format: (v, d) => (d && twelve(d) ? `${Math.max(0, v - LOW12)} (12 dB)` : String(v)), help: `With 12 dB the knob of the unit goes from 0 to ${TOP12}.` }),
  knob(G.filter, 'resonance', 'Resonance', 25, { cc: 106 }), pick(G.filter, 'slope', 'Cut-off', 47, 2, ['12 dB', '24 dB']),
  centre(G.filter, 'filterLfo', 'LFO 2 depth', 26), centre(G.filter, 'filterEnv', 'Envelope 2 depth', 40, { format: (v, d) => (d && twelve(d) ? `${percent(v)} %` : plus(percent(bend(v)), ' %')), help: 'With 12 dB it goes from 0 to 100 %, only upwards.' }),
  knob(G.filter, 'track', 'Keyboard tracking', 13, { cc: 34, format: (v) => `${percent(v)} %` }),
  ...envelope(G.env1, 1, 27), ...envelope(G.env2, 2, 32),
  ...lfo(G.lfo1, 1, 22, 23, 47, 46), { group: G.lfo1, key: 'clock1', label: 'MIDI clock', offset: 46, size: 1, min: 0, options: [[0, 'Off'], ...CLOCKS.map((t, i) => [i + 1, t])], help: 'The length of one cycle in notes. The unit then needs MIDI clock.' },
  ...lfo(G.lfo2, 2, 14, 6, 49, 2), { group: G.lfo2, key: 'clock2', label: 'Synchronise to', offset: 2, size: 1, min: 0, options: SYNC, help: SYNC_HELP },
  pick(G.lfo1, 'lfoTrigger', 'Start with each note', 49, 4, ['Off', 'LFO 1', 'LFO 2', 'Both'], { help: 'For both LFOs. The others run freely.' }),
  knob(G.play, 'portamento', 'Portamento', 15, { cc: 5, format: (v) => (v ? String(v) : 'Off') }), pick(G.play, 'trigger', 'Triggering', 48, 4, ['Multi', 'Single', 'Autoglide', 'Preglide 1 (from 2 st below)', 'Preglide 2 (from 5 st below)', 'Preglide 3 (from 2 st above)', 'Preglide 4 (from 7 st above)', 'External audio'], { help: 'Multi: every note starts the envelopes. Single: tied notes do not start envelope 2 again. Autoglide: tied notes start neither, but glide. Preglide: each note glides in from another pitch. External audio: the external input starts the envelopes.' }),
  number(G.arp, 'arpRate', 'Rate', 5, 99, { format: (v, d) => (!v ? 'Off' : d?.[1] ? 'Synchronised' : String(v)), help: 'Off stops the arpeggiator.' }), { group: G.arp, key: 'arpSync', label: 'Synchronise to', offset: 1, size: 1, min: 0, options: SYNC, help: SYNC_HELP },
  { group: G.arp, key: 'arpOctaves', label: 'Octaves', ...bits(4, 0, 3), min: 1, max: 4 }, { group: G.arp, key: 'arpPattern', label: 'Pattern', offset: 3, size: 1, min: 0, options: [...ORDERS.map((t, i) => [i, t]), ...upTo(100).map((i) => [i + 5, `Pattern ${two(i)}`])] },
  pick(G.arp, 'arpLatch', 'Latch', 4, 3, ['Off', 'On'], { control: 'switch', help: 'Also CC 64, so a sustain pedal switches it.' }), pick(G.arp, 'arpKeysync', 'Start with each note', 4, 4, ['Off', 'On'], { control: 'switch' }),
  number(G.chorus, 'chorusType', 'Type', 50, 7, { options: ['Off', 'Preset 1', 'Preset 2', 'Preset 3', 'Preset 4', 'Preset 5', 'From LFO 1', 'From LFO 2'].map((t, i) => [i, t]) }), number(G.chorus, 'chorusDepth', 'Depth', 12, 99, { help: 'The unit uses 93 for the presets.' }),
  number(G.drive, 'drive', 'Drive', 11, 99, { format: (v) => (v ? String(v) : 'Off') }),
  { group: G.pan, key: 'panBy', label: 'Source', offset: 51, size: 1, min: 0, options: [[0, 'Manual'], [1, 'LFO 1'], [2, 'LFO 2'], [3, 'Envelope 2']] },
  number(G.pan, 'pan', 'Position or depth', 52, 127, { centre: 64, format: panText, help: 'Position with the source Manual, else the depth of 0 to 99.' }),
  four(G.wheel, 'wheelPitch', 'Wheel to pitch', 41, 0), four(G.wheel, 'wheelFilter', 'Wheel to filter', 41, 4), semis(G.wheel, 'bend1', 'Pitch bend, oscillator 1', 0), semis(G.wheel, 'bend2', 'Pitch bend, oscillator 2', 4),
  signed(G.touch, 'touchPitch', 'To pitch', 42, 4), signed(G.touch, 'touchFilter', 'To filter', 43, 4), four(G.touch, 'touchLevel', 'To loudness', 44, 4, { help: 'The sound is softer without pressure.' }),
  signed(G.breath, 'breathPitch', 'To pitch', 42, 0), signed(G.breath, 'breathFilter', 'To filter', 43, 0), four(G.breath, 'breathLevel', 'To loudness', 44, 0, { help: 'The sound is softer without breath.' }),
];
const byKey = new Map(PARAMS.map((p) => [p.key, p]));
export const setIn = (d, key, v) => { const p = byKey.get(key); if (p.set) p.set(d, v); else d[p.offset] = v; };
for (const [key, cc] of Object.entries({ env1: 20, lfo1: 21, width1: 22, env2: 25, lfo2: 26, width2: 27, filterLfo: 35, filterEnv: 107, pan: 10, chorusType: 93, chorusDepth: 94, drive: 91, arpLatch: 64 })) byKey.get(key).cc = cc;
/** The start sound, ours: both oscillators as sawtooth, a little apart, envelope 2 opens the filter. */
export function initProgram() {
  const d = new Uint8Array(PROGRAM);
  for (const k of ['env1', 'lfo1', 'width1', 'env2', 'lfo2', 'width2', 'filterLfo']) d[byKey.get(k).offset] = 128;
  for (const [k, v] of Object.entries({ category: 1, wave1: 1, wave2: 1, range2: 1, semitone: 0, detune: 175, mix: 170, widthBy1: 1, widthBy2: 1, cutoff: 90, resonance: 60, slope: 1, filterEnv: 190, track: 255, attack1: 0, decay1: 150, sustain1: 180, release1: 40, velocity1: 60, attack2: 0, decay2: 120, sustain2: 40, release2: 60, velocity2: 60, wave1l: 1, wave2l: 1, speed1: 140, speed2: 120, arpOctaves: 1, arpKeysync: 1, chorusDepth: 93, pan: 64, wheelPitch: 4, bend1: 2, bend2: 2 })) setIn(d, k, v);
  d[53] = 0x80; return d;
}
/** The form the unit can use: with 12 dB a frequency below 64 would wrap round, and so would a panning depth above 99. */
export function usable(d) { const o = Uint8Array.from(d).subarray(0, PROGRAM); if (twelve(o)) o[24] = Math.max(LOW12, o[24]); if (o[51]) o[52] = Math.min(99, o[52]); return o; }

// ------------------------------------------------------------------ controllers
export const CC = new Map(PARAMS.filter((p) => p.cc).map((p) => [p.cc, p]));
/** What the unit makes of a controller value: twice as much, and 1 more in the upper half. */
export const fromCC = (v) => 2 * v + (v > 63 ? 1 : 0);
/** A program after a controller of the unit's own list; null when it sets nothing. */
export function control(d, cc, v) {
  const o = Uint8Array.from(d);
  if (cc === 64) { o[4] = (o[4] & ~8) | (v > 63 ? 8 : 0); return o; }
  if (cc === 92) { if (!o[51]) return null; o[52] = Math.min(99, v); return o; }
  if (cc === 10 && o[51]) return null;
  const p = CC.get(cc); if (!p) return null;
  o[p.offset] = cc === 10 ? v : cc === 35 || cc === 107 ? 2 * v : cc === 93 ? Math.min(7, v) : cc === 91 || cc === 94 ? Math.min(99, v) : cc === 105 && twelve(d) ? ((fromCC(v) * 0x44) >> 8) + LOW12 : fromCC(v); return o;
}

/** The controller [cc, value] that brings setting `p` of the unit to its value in `d` or one step from it; null when none does. */
export function toCC(p, d) {
  const cc = p.key === 'pan' && d[51] ? 92 : p.cc; if (!cc) return null;
  const want = usable(d)[p.offset]; let best = null;
  for (let v = 0; v < 128; v++) { const o = control(d, cc, v), off = o ? Math.abs(o[p.offset] - want) : 256; if (!best || off < best[2]) best = [cc, v, off]; }
  return best[2] <= 1 || (p.key === 'semitone' && p.get(control(d, cc, best[1])) === p.get(d)) ? best.slice(0, 2) : null;
}

// ------------------------------------------------------------------ settings of the unit (the last bytes of the memory)
const channel = (key, label, offset, help) => ({ group: 'MIDI', key, label, offset, size: 1, min: 1, options: upTo(16).map((i) => [i + 1, String(i + 1)]), help });
const TYPES = ['Roland, ARP, Sequential', 'Yamaha, Korg', 'Moog'];
export const SETTING_PARAMS = [
  channel('rx', 'Receive channel', 5, 'After a change here, select the same channel on the Connect page.'), channel('tx', 'Transmit channel', 4),
  { group: 'CV and gate', key: 'cvType', label: 'Type', offset: 2, size: 1, min: 0, options: [...TYPES.map((t, i) => [i, t]), ...TYPES.map((t, i) => [i + 3, `${t}, one octave lower`])] },
  { group: 'CV and gate', key: 'cvChannel', label: 'Channel', offset: 3, size: 1, min: 0, options: [[0, 'Off'], ...upTo(16).map((i) => [i + 1, String(i + 1)])], help: 'Notes on this channel go to the CV and gate outputs only.' },
  { group: 'Trigger', key: 'triggerFrom', label: 'Trigger output from', offset: 1, size: 1, min: 0, options: [[0, 'Off'], [1, 'LFO 1'], [2, 'LFO 2'], [4, 'Arpeggiator']], get: (d) => { const v = d[1] & 7; return v & 1 ? 1 : v & 2 ? 2 : v; }, set: (d, v) => { d[1] = (d[1] & ~7) | (v & 7); } },
  { group: 'Trigger', key: 'triggerType', label: 'Trigger pulse', ...bits(1, 3, 1), min: 0, options: [[0, 'Negative'], [1, 'Positive']] },
  { group: 'Trigger', key: 'audioLevel', label: 'External audio trigger level', offset: 0, size: 1, min: 1, max: 99, help: 'How loud the external input must be to start the envelopes, with Triggering on External audio.' },
];
export const SETTINGS_SIZE = 6, initSettings = () => Uint8Array.from([50, 0, 0, 2, 1, 1]);

// ------------------------------------------------------------------ messages
const HEAD = [0xf0, 0, 0x20, 0x29, 1], halves = (b) => [...b].flatMap((x) => [x >> 4, x & 15]);
const message = (type, bytes) => Uint8Array.from([...HEAD, 4, type, ...halves(bytes), 0xf7]);
export const single = (d) => message(0x22, usable(d));
/** The memory from its start: programs 50, 51, ... or all of it. */
export const memory = (bytes) => message(0x11, bytes);
const SIZE = { program: PROGRAM, memory: MEMORY, rack: RACK, keyboard: KEYBOARD };
/** {kind: 'program' | 'memory' | 'rack' | 'keyboard', bytes, odd, whole}; null for everything else. */
export function parse(raw) {
  if (!raw || raw.length < 8 || raw.at(-1) !== 0xf7 || HEAD.some((x, i) => raw[i] !== x)) return null;
  const one = raw[6] === 0x22, kind = raw[5] === 4 ? (one ? 'program' : 'memory') : one && raw[5] === 3 ? 'rack' : one && raw[5] === 2 ? 'keyboard' : null; if (!kind) return null;
  const n = raw.length - 8, bytes = Uint8Array.from({ length: n >> 1 }, (_, i) => ((raw[7 + 2 * i] & 15) << 4) | (raw[8 + 2 * i] & 15));
  return { kind, bytes, odd: n % 2 === 1, whole: n === 2 * SIZE[kind] };
}
/**
 * A program of the Rack in our form. The unit takes Rack programs too, but with faults: it starts the arpeggiator, pans to the left and swaps
 * 12 and 24 dB (the two units use that bit the other way round). Here the arpeggiator is off, the panning in the middle and the filter the same.
 */
export function fromRack(b) {
  const d = initProgram(); d.set(b.subarray(0, RACK), 15); d[47] ^= SLOPE.bit; d[48] = (d[48] & 0x3f) | (d[48] & 0x40 ? 0x80 : 0);
  d.set([1, 0, 0, 0, 0x11, 0, d[23], 0, 0, 0, 0, 0, 0, twelve(d) ? 0 : 255, d[22]]); d.set([(d[47] & 3) | 0x30, 0, 0, 64, 0x80], 49); return usable(d);
}
/** A program of the Bass Station keyboard. The unit reads these one byte out of place; the Rack reads them right. */
export const fromKeyboard = (b) => fromRack(rackFromKeyboard(b));
/** The program in a message, or null. */
export function programOf(m) { return !m?.whole ? null : m.kind === 'program' ? m.bytes : m.kind === 'rack' ? fromRack(m.bytes) : m.kind === 'keyboard' ? fromKeyboard(m.bytes) : null; }
/** The user programs in a memory, from 50 on. */
export const programsOf = (bytes) => upTo(Math.min(USER, Math.floor(bytes.length / PROGRAM))).map((i) => ({ slot: FIRST + i, bytes: bytes.slice(i * PROGRAM, (i + 1) * PROGRAM) }));
