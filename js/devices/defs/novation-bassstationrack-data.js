// Novation Bass Station Rack (1995, program V1.5): the 34 bytes of a program, the settings of the unit and the messages. Everything comes from the
// program and was checked by running it (tools/bassstation/check.mjs). docs/devices/novation-bassstationrack.md.
export const PROGRAM = 34, KEYBOARD = 32, USER = 60, FIRST = 40, COUNT = 100, MEMORY = 0x7fe, SETTINGS = 0x7f8, CURRENT = 0x7fd;
export const upTo = (n) => Array.from({ length: n }, (_, i) => i), two = (n) => String(n).padStart(2, '0');
/** The factory programs, as the manual lists them. The unit holds no names. */
export const FACTORY = ['Moog Bass', 'Wow Bass', 'Jacko Bass', 'Soft Bass', 'Electric Bass', 'Birdland Bass', 'Percussive Bass', 'Eow Bass', 'Power Bass', 'Freakpower Bass', 'TB303 Autoglide Bass', 'Spitsine Bass', 'TB303 Eow Bass', 'TB303 Square Bass', 'Thud Bass', 'Ambient TB303', 'Trance 1', 'Trance 2', 'Spit', 'Rainman', 'Yazoo Lead', 'Organ Bass', 'Clavy Lead', 'Pluck Lead', 'LFO Filter Fade Bass', 'Square Bass', 'Wow Bass', 'Woweow Bass', 'Hard Sync Lead', 'Square Porta Lead', 'Sync 0 Lead', 'Sync 1 Lead', 'PT Power Lead', "Love Don't Lead", 'Duck Lead', 'Olave Lead', 'Whistle Lead', 'Yaz2 Lead', 'Sync3 Lead', 'Resonant Lead'];
// How the unit bends its knobs with a centre (rest around 128): the step from each position to the next.
const STEPS = '001112111111211111211111121111112111112111111211111121111121111112111111211111211111121111112111111211111211111010010010000000000000000001001001011111121111121111211111211111211112111112111112111121111121111121111211111211111211112111112111112111121110000';
const CURVE = [0]; for (const c of STEPS) CURVE.push(CURVE.at(-1) + Number(c));
/** What a knob with a centre does: -128 to 127, 0 in the middle. */
export const bend = (v) => CURVE[v] - 128;
/** The knob position nearest to that amount. */
export const unbend = (x) => { const w = Math.max(0, Math.min(255, Math.round(x) + 128)); if (w === 128) return 128; let best = 0; for (let i = 0; i < 256; i++) if (Math.abs(CURVE[i] - w) < Math.abs(CURVE[best] - w)) best = i; return best; };
const plus = (n) => `${n > 0 ? '+' : ''}${n}`;
/** Cents between the oscillators: a semitone is 32 steps. */
export const detuneCents = (v) => bend(v) * 3.125;

// ------------------------------------------------------------------ fields
const bits = (offset, shift, width) => { const m = (1 << width) - 1; return { offset, size: 1, get: (d) => (d[offset] >> shift) & m, set: (d, v) => { d[offset] = (d[offset] & ~(m << shift)) | ((v & m) << shift); } }; };
const knob = (group, key, label, offset, more = {}) => ({ group, key, label, offset, size: 1, min: 0, max: 255, ...more });
const centre = (group, key, label, offset, more = {}) => knob(group, key, label, offset, { format: (v) => plus(bend(v)), centre: 128, ...more });
const pick = (group, key, label, offset, shift, names, more = {}) => ({ group, key, label, ...bits(offset, shift, names.length > 2 ? 2 : 1), min: 0, options: names.map((n, i) => (Array.isArray(n) ? n : [i, n])), ...more });
const four = (group, key, label, offset, shift, more = {}) => ({ group, key, label, ...bits(offset, shift, 4), min: 0, max: 15, format: (v) => (v ? String(v) : 'Off'), ...more });
const signed = (group, key, label, offset, shift, more = {}) => ({ group, key, label, offset, size: 1, min: -7, max: 7, centre: 0, format: plus, get: (d) => { const v = (d[offset] >> shift) & 15; return v > 7 ? v - 16 : v; }, set: (d, v) => { d[offset] = (d[offset] & ~(15 << shift)) | ((v & 15) << shift); }, ...more });

// ------------------------------------------------------------------ program
export const G = { osc: 'Oscillators', mod1: 'Oscillator 1 modulation', mod2: 'Oscillator 2 modulation', filter: 'Filter', env1: 'Envelope 1 (loudness)', env2: 'Envelope 2', lfo: 'LFO', play: 'Portamento and triggering', wheel: 'Modulation wheel and pitch bend', touch: 'Aftertouch', breath: 'Breath controller' };
/** Oscillators 1 and 2 at a position of MIX: from the external input (0) to oscillator 1 (85), then over both (170) to oscillator 2 (255). */
export const mixLevels = (v) => { const a = (Math.PI / 2) * (v < 85 ? v / 85 : (v - 85) / 170); return v < 85 ? [Math.sin(a), 0] : [Math.cos(a), Math.sin(a)]; };
const mixText = (v) => { const [a, b] = mixLevels(v), n = (x) => `${Math.round(100 * x)} %`; return v < 3 ? 'External' : v < 83 ? `External, 1 at ${n(a)}` : v < 88 ? 'Only 1' : v < 168 ? `1, and 2 at ${n(b / a)}` : v < 173 ? '1 and 2' : v < 253 ? `2, and 1 at ${n(a / b)}` : 'Only 2'; };
const PWM = [[1, 'Manual'], [2, 'Envelope 2'], [0, 'Second LFO']], PWM_HELP = 'Second LFO: a slow LFO of its own with a fixed speed, not the LFO of the panel.';
export const SLOPE = { offset: 0x20, bit: 4 }, twelve = (d) => (d[SLOPE.offset] & SLOPE.bit) !== 0;
const LOW12 = 64, HIGH12 = 199, in12 = (v) => Math.max(LOW12, Math.min(HIGH12, v));
/** LFO speed in MIDI clocks, 24 to a quarter note. */
const CLOCKS = [[0, 'Off'], [2, '1/32 triplet'], [3, '1/32'], [4, '1/16 triplet'], [6, '1/16'], [8, '1/8 triplet'], [9, '1/16 dotted'], [12, '1/8'], [16, '1/4 triplet'], [18, '1/8 dotted'], [24, '1/4'], [32, '1/2 triplet'], [36, '1/4 dotted'], [48, '1/2'], [72, '1/2 dotted'], [96, '1/1']];
const mod = (group, n, at) => [
  centre(group, `env${n}`, 'Envelope 2 to pitch', at[0]), centre(group, `lfo${n}`, 'LFO to pitch', at[1]),
  knob(group, `width${n}`, 'Pulse width', at[2], { centre: 128, format: (v) => (v === 128 ? '0 (square)' : plus(v - 128)), help: 'For the pulse waveform. With Envelope 2 or Second LFO it is the depth.' }),
  pick(group, `widthBy${n}`, 'Pulse width source', 0x21, n === 1 ? 2 : 0, PWM, { help: PWM_HELP }),
];
const envelope = (group, n, at) => ['Attack', 'Decay', 'Sustain', 'Release', 'Velocity'].map((l, i) => knob(group, l.toLowerCase() + n, l, at + i, { cc: (n === 1 ? 108 : 114) + i }));
export const PARAMS = [
  pick(G.osc, 'wave1', 'Oscillator 1 waveform', 0x20, 7, ['Pulse', 'Sawtooth']), pick(G.osc, 'wave2', 'Oscillator 2 waveform', 0x20, 4, ['Pulse', 'Sawtooth']),
  pick(G.osc, 'range2', 'Oscillator 2 range', 0x20, 5, ["16'", "8'", "4'", "2'"], { help: "Oscillator 1 is at 8'." }),
  { group: G.osc, key: 'semitone', label: 'Semitone', offset: 2, size: 1, min: 0, max: 12, format: (v) => `${plus(v)} st`, help: 'Oscillator 2 above oscillator 1.', get: (d) => Math.floor(d[2] / 21), set: (d, v) => { if (Math.floor(d[2] / 21) !== v) d[2] = Math.min(255, v * 21 + 10); } },
  knob(G.osc, 'detune', 'Detune', 1, { centre: 128, format: (v) => `${plus(Math.round(detuneCents(v)))} ct`, help: 'Oscillator 2 against oscillator 1.' }),
  knob(G.osc, 'mix', 'Mix', 3, { format: mixText, help: 'From the external input to oscillator 1, then over both to oscillator 2.' }),
  pick(G.osc, 'sync', 'Oscillator 1-2 sync', 0x21, 6, ['Off', 'On'], { control: 'switch', help: 'Oscillator 2 starts again with each cycle of oscillator 1.' }),
  ...mod(G.mod1, 1, [4, 5, 6]), ...mod(G.mod2, 2, [0x16, 0x17, 0x18]),
  knob(G.filter, 'cutoff', 'Frequency', 9, { cc: 105, format: (v, d) => (d && twelve(d) ? `${in12(v) - LOW12} of ${HIGH12 - LOW12}` : String(v)), help: 'With 12 dB the unit uses only 64 to 199 of the range.' }),
  knob(G.filter, 'resonance', 'Resonance', 10, { cc: 106 }), pick(G.filter, 'slope', 'Cut-off', 0x20, 2, ['24 dB', '12 dB']),
  centre(G.filter, 'filterLfo', 'LFO depth', 11), centre(G.filter, 'filterEnv', 'Envelope 2 depth', 0x19, { format: (v, d) => (d && twelve(d) ? String(v) : plus(bend(v))), help: 'With 12 dB it goes from 0 to 255, only upwards.' }),
  pick(G.filter, 'source', 'Mod Depth knob sets', 0x20, 3, ['LFO depth', 'Envelope 2 depth'], { help: 'Which of the two the knob of the unit and CC 107 change. Both depths always work.' }),
  ...envelope(G.env1, 1, 12), ...envelope(G.env2, 2, 17),
  pick(G.lfo, 'lfoWave', 'Waveform', 0x20, 0, ['Random', 'Triangle', 'Sawtooth']), knob(G.lfo, 'speed', 'Speed', 7, { format: (v, d) => (d?.[0x1f] ? 'MIDI clock' : v < 4 ? 'Stopped' : String(v)) }), knob(G.lfo, 'delay', 'Delay', 8),
  { group: G.lfo, key: 'clock', label: 'MIDI clock', offset: 0x1f, size: 1, min: 0, options: CLOCKS, help: 'The length of one LFO cycle in notes. The unit then needs MIDI clock.' },
  knob(G.play, 'portamento', 'Portamento', 0, { format: (v) => (v < 4 ? 'Off' : String(v - 3)) }), pick(G.play, 'trigger', 'Triggering', 0x21, 4, ['Multi', 'Single', 'Autoglide'], { help: 'Multi: every note starts the envelopes. Single: only the first of tied notes. Autoglide: tied notes also glide.' }),
  four(G.wheel, 'wheelPitch', 'Wheel to pitch', 0x1a, 0), four(G.wheel, 'wheelFilter', 'Wheel to filter', 0x1a, 4), { group: G.wheel, key: 'bendRange', label: 'Pitch bend range', offset: 0x1e, size: 1, min: 0, max: 12, format: (v) => `${v} st` },
  signed(G.touch, 'touchPitch', 'To pitch', 0x1b, 4), signed(G.touch, 'touchFilter', 'To filter', 0x1c, 4), four(G.touch, 'touchLevel', 'To loudness', 0x1d, 4, { help: 'EG BIAS on the unit: the sound is softer without pressure.' }),
  signed(G.breath, 'breathPitch', 'To pitch', 0x1b, 0), signed(G.breath, 'breathFilter', 'To filter', 0x1c, 0), four(G.breath, 'breathLevel', 'To loudness', 0x1d, 0, { help: 'EG BIAS on the unit: the sound is softer without breath.' }),
];
const byKey = new Map(PARAMS.map((p) => [p.key, p]));
export const setIn = (d, key, v) => { const p = byKey.get(key); if (p.set) p.set(d, v); else d[p.offset] = v; };
/** The start sound, ours: both oscillators as sawtooth, a little apart, envelope 2 opens the filter. */
export function initProgram() {
  const d = new Uint8Array(PROGRAM);
  for (const k of ['env1', 'lfo1', 'width1', 'env2', 'lfo2', 'width2', 'filterLfo']) d[byKey.get(k).offset] = 128;
  for (const [k, v] of Object.entries({ wave1: 1, wave2: 1, range2: 1, semitone: 0, detune: 134, mix: 170, widthBy1: 1, widthBy2: 1, cutoff: 90, resonance: 60, filterEnv: 190, source: 1, attack1: 0, decay1: 150, sustain1: 180, release1: 40, velocity1: 60, attack2: 0, decay2: 120, sustain2: 40, release2: 60, velocity2: 60, lfoWave: 1, speed: 140, delay: 0, trigger: 0, wheelPitch: 4, bendRange: 2 })) setIn(d, k, v);
  return d;
}
/** The form the unit can use: with 12 dB a frequency below 64 would wrap round. */
export function usable(d) { const o = Uint8Array.from(d).subarray(0, PROGRAM); if (twelve(o)) o[9] = in12(o[9]); return o; }

// ------------------------------------------------------------------ controllers
export const CC = new Map(PARAMS.filter((p) => p.cc).map((p) => [p.cc, p]));
/** What the unit makes of a controller value: twice as much, and 1 more in the upper half. */
export const fromCC = (v) => 2 * v + (v > 63 ? 1 : 0);
/** A program after a controller of the unit's own list; null when it sets nothing. */
export function control(d, cc, v) {
  const o = Uint8Array.from(d);
  if (cc === 107) { o[d[0x20] & 8 ? 0x19 : 11] = 2 * v; return o; }
  const p = CC.get(cc); if (!p) return null;
  o[p.offset] = cc === 105 && twelve(d) ? ((fromCC(v) * 0x88) >> 8) + 0x40 : fromCC(v); return o;
}

// ------------------------------------------------------------------ settings of the unit (the last bytes of the memory)
const channel = (key, label, offset, help) => ({ group: 'MIDI', key, label, offset, size: 1, min: 1, options: upTo(16).map((i) => [i + 1, String(i + 1)]), help });
const TYPES = ['Roland, ARP, Sequential', 'Yamaha, Korg', 'Moog'];
export const SETTING_PARAMS = [
  channel('rx', 'Receive channel', 4, 'After a change here, select the same channel on the Connect page.'), channel('tx', 'Transmit channel', 3),
  { group: 'MIDI', key: 'poly', label: 'Poly Mode', ...bits(0, 0, 1), min: 0, options: [[0, 'Off'], [1, 'On']], help: 'For chains of units: this one plays a note and passes the others on. It also makes the unit answer this editor.' },
  { group: 'CV and gate', key: 'cvType', label: 'Type', offset: 1, size: 1, min: 0, options: [...TYPES.map((t, i) => [i, t]), ...TYPES.map((t, i) => [i + 3, `${t}, one octave lower`])] }, { ...channel('cvChannel', 'Channel', 2, 'Notes on this channel go to the CV and gate outputs only.'), group: 'CV and gate' },
];
export const SETTINGS_SIZE = 5, initSettings = () => Uint8Array.from([1, 0, 2, 1, 1]);

// ------------------------------------------------------------------ messages
const HEAD = [0xf0, 0, 0x20, 0x29, 1], halves = (b) => [...b].flatMap((x) => [x >> 4, x & 15]);
const message = (format, type, bytes) => Uint8Array.from([...HEAD, format, type, ...halves(bytes), 0xf7]);
export const single = (d) => message(3, 0x22, usable(d));
/** The memory from its start: programs 40, 41, ... or all of it. */
export const memory = (bytes) => message(3, 0x11, bytes);
/** An empty program or memory: with Poly Mode on, the unit sends its own back. */
export const ASK_PROGRAM = message(3, 0x22, []), ASK_MEMORY = message(3, 0x11, []);
/** {kind: 'program' | 'memory' | 'keyboard' | 'keyboard bank', bytes, whole}; null for everything else. */
export function parse(raw) {
  if (!raw || raw.length < 8 || raw.at(-1) !== 0xf7 || HEAD.some((x, i) => raw[i] !== x) || (raw[5] !== 2 && raw[5] !== 3)) return null;
  const n = raw.length - 8, bytes = Uint8Array.from({ length: n >> 1 }, (_, i) => ((raw[7 + 2 * i] & 15) << 4) | (raw[8 + 2 * i] & 15)), one = raw[6] === 0x22, own = raw[5] === 3;
  const kind = own ? (one ? 'program' : 'memory') : one ? 'keyboard' : 'keyboard bank', size = { program: PROGRAM, memory: MEMORY, keyboard: KEYBOARD, 'keyboard bank': 7 * KEYBOARD }[kind];
  return { kind, bytes, odd: n % 2 === 1, whole: n === 2 * size };
}
/** A program of the Bass Station keyboard as the Rack takes it over (its own conversion). */
export function fromKeyboard(b) {
  const d = new Uint8Array(PROGRAM); d.set(b.subarray(0, KEYBOARD)); const [a, w, s, f] = [d[0x1a], d[0x1b], d[0x1c], d[0x1f]], has = (x, bit) => (x >> bit) & 1;
  let e = has(a, 1) ? 2 : has(a, 0) ? 1 : 0; e |= (has(a, 3) << 2) | (has(a, 4) << 3) | (has(w, 0) << 4) | (has(w, 2) ? 0x20 : 0) | (has(w, 3) ? 0x40 : 0) | (has(w, 5) ? 0x60 : 0); d[0x20] = (e & 0x7f) | (has(w, 4) << 7);
  d[0x21] = (has(s, 2) ? 2 : has(s, 1)) | (has(s, 5) ? 4 : 0) | (has(s, 6) ? 8 : 0) | (has(f, 6) ? 0x10 : 0) | (has(f, 7) ? 0x20 : 0);
  d[0x1a] = d[0x1e]; d[0x1e] = d[0x1d]; d[0x1b] = d[0x1c] = d[0x1d] = d[0x1f] = 0; d[3] = 0x55 + ((d[3] * 0xab) >> 8); if (d[0x11] < 0x10) d[0x11] = 0x10; return d;
}
/** The programs in a message, each with its number in the unit when it has one. */
export function programsOf(m) {
  if (!m || m.odd) return [];
  if (m.kind === 'program') return m.whole ? [{ slot: null, bytes: m.bytes }] : [];
  if (m.kind === 'keyboard') return m.whole ? [{ slot: null, bytes: fromKeyboard(m.bytes) }] : [];
  if (m.kind === 'keyboard bank') return m.whole ? upTo(7).map((i) => ({ slot: FIRST + i, bytes: fromKeyboard(m.bytes.slice(i * KEYBOARD, (i + 1) * KEYBOARD)) })) : [];
  return upTo(Math.min(USER, Math.floor(m.bytes.length / PROGRAM))).map((i) => ({ slot: FIRST + i, bytes: m.bytes.slice(i * PROGRAM, (i + 1) * PROGRAM) }));
}
