// The data of the Oxford OSCar with MIDI (software M1A and M2), read from its two programs and checked by running them (tools/oscar/check.mjs).
// docs/devices/oxford-oscar.md has the messages, the memory and what is not known.
const upTo = (n) => Array.from({ length: n }, (_, i) => i), two = (v) => String(v).padStart(2, '0');
export { upTo, two };

// ------------------------------------------------------------------ messages: F0 2B kind <halves, low first> F7
export const KIND = { waves: 1, voices: 2, sequences: 3 };
export const VOICE = 32, VOICES = 36, WAVE = 24, WAVES = 5, SEQS = 22, MOST = 255;
/** Bytes of a whole dump. The sequence memory is what tells the two programs apart. */
export const SIZES = { [KIND.waves]: [WAVE * WAVES], [KIND.voices]: [VOICE * VOICES], [KIND.sequences]: [1728, 1788] };
export const SEQ_SIZE = { m2: 1728, m1a: 1788 };
/** MIDI note = base - the byte of an event; the range the keys and MIDI reach. */
export const NOTES = { m2: { base: 89, low: 31, high: 89, rest: 0x3f }, m1a: { base: 84, low: 48, high: 84, rest: 0x25 } };
export const message = (kind, bytes) => { const o = new Uint8Array(4 + 2 * bytes.length); o.set([0xf0, 0x2b, kind]); bytes.forEach((b, i) => { o[3 + 2 * i] = b & 15; o[4 + 2 * i] = b >> 4; }); o[o.length - 1] = 0xf7; return o; };
/** Goes after every dump: M1A can miss the end byte and restarts then; a message right after it prevents that (all notes off). */
export const AFTER = [0xb0, 123, 0];
/** {kind, bytes, whole} of a message of the OSCar, or null. A shorter one is taken too: the unit writes from the start of that memory. */
export function parse(raw) {
  if (!raw || raw[0] !== 0xf0 || raw[1] !== 0x2b || raw[2] < 1 || raw[2] > 3 || raw[raw.length - 1] !== 0xf7 || raw.length % 2) return null;
  const bytes = new Uint8Array((raw.length - 4) / 2);
  for (let i = 0; i < bytes.length; i++) { const a = raw[3 + 2 * i], b = raw[4 + 2 * i]; if ((a | b) > 15) return null; bytes[i] = a | (b << 4); }
  return { kind: raw[2], bytes, whole: SIZES[raw[2]].includes(bytes.length) };
}

// ------------------------------------------------------------------ numbers of the voices, waveforms and sequences
/** Program change n selects key -1 ... -12, then 1 ... 24. */
export const voiceLabel = (i) => (i < 12 ? `-${i + 1}` : String(i - 11));
export const waveLabel = (i) => `-${i + 8}`;
export const seqLabel = (i) => String(i < 12 ? i + 1 : i + 3);
export const isChain = (i) => i >= 12;

// ------------------------------------------------------------------ what the program makes of a knob
const TABLE = [133, 139, 145, 152, 158, 165, 173, 180, 188, 197, 205, 214, 224, 234, 244, 255]; // a sixteenth of an octave each, for speeds
const HOW = { detune: 0x23, lfoFilter: 0x22, envFilter: 0x22, lfoPitch: 0x23, gate: 0x85, attack1: 0xa9, release1: 0x91, decay1: 0xb1, attack2: 0xb1, release2: 0x91, decay2: 0xb1, glide: 0x89, rate: 0xf8, intro: 0xc5 };
/** The working value of knob `key` at v, step by step as the program works it out (02A3h, 0217h). */
export function working(key, v) {
  const f = HOW[key]; let a = v;
  if (f & 1) a ^= 255;
  if (f & 2) a = a >= 0x90 ? a - 32 : a >= 0x70 ? 0x70 : a;
  let c = a >> 1;
  if (f & 4) a = (a - c + 0x40) & 255;
  c >>= 1; if (f & 8) a -= c;
  c >>= 1; if (f & 16) a -= c;
  if (f & 32) a += 16; if (f & 64) a += 32;
  a &= 255; if (!(f & 128)) return a;
  a = (a + 16) & 255; const n = (a >> 4) - 7;
  return n >= 0 ? TABLE[a & 15] << n : TABLE[a & 15] >> -n;
}
export const TICK = 8e6 / 4096 / 8; // the envelopes, LFO and glide run this many times a second
/** With a filter sustain of 0 to 3, Release is this many ticks of delay before the attack (1236h). */
export const delayTicks = (v) => { const h1 = working('release2', v) >> 8, x = ((h1 << 1) | 1) & 255, step = x & 128 ? 255 : x << 1; return Math.ceil(240 / step); };
const secs = (t) => (t < 0.0995 ? `${Math.max(1, Math.round(t * 1000))} ms` : t < 9.95 ? `${t.toFixed(1)} s` : `${Math.round(t)} s`);
const linear = (key) => (v) => secs(65536 / working(key, v) / TICK);
/** The volume attack slows down on its way up. */
export function attackTicks(rate) {
  let level = 0, n = 0;
  for (; n < 1e6; n++) { let a = (~level >> 12) & 15 || 1, add = rate, sum = level; for (let b = 4; b > 0 && a; b--, a >>= 1, add *= 2) if (a & 1) sum += add; if (sum > 65535) break; level = sum; }
  return n + 1;
}
const ATTACK = new Map();
const attackText = (v) => { if (!ATTACK.has(v)) ATTACK.set(v, secs(attackTicks(working('attack1', v)) / TICK)); return ATTACK.get(v); };
const signed = (key, dir = 1) => (v) => { const x = dir * (working(key, v) - 128); return x === 0 ? '0' : `${x > 0 ? '+' : ''}${Math.round((100 * x) / 112)} %`; };
const cents = (v) => { const x = Math.round(((128 - working('detune', v)) * 200) / 256); return x === 0 ? '0' : `${x > 0 ? '+' : ''}${x} ct`; };
const percent = (v) => `${Math.round((100 * v) / 255)} %`;
/** Both sides are full in the middle; each half takes one of them away. */
const balance = (a, b) => (v) => { const part = v < 128 ? v / 127 : (255 - v) / 127; return part >= 0.995 ? 'both' : v < 128 ? (v === 0 ? `${a} only` : `${b} ${Math.round(100 * part)} %`) : v === 255 ? `${b} only` : `${a} ${Math.round(100 * part)} %`; };
export function glideText(v, type = 0) {
  const r = working('glide', v); if (type < 4) return `${secs((12 * 256) / r / TICK)}/oct`;
  let s = 0; while (s < 5 && !((r << s) & 0x8000)) s++;
  return secs(256 / (Math.max(1, ((r << s) & 0xffff) >> 8) * 2 ** (5 - s)) / TICK);
}
const rateText = (v, wave) => { const hz = (working('rate', v) / 65536) * TICK / (wave === 5 ? 1 : 2); return `${hz < 0.995 ? hz.toFixed(2) : hz < 9.95 ? hz.toFixed(1) : Math.round(hz)} Hz`; };

// ------------------------------------------------------------------ the 32 bytes of a voice: 26 knobs, then 12 switches of half a byte
export const G = { osc: 'Oscillators', osc2: 'Oscillator 2', glide: 'Glide', mix: 'Mix', lfo: 'LFO', wheel: 'Wheels', filter: 'Filter', env1: 'Volume Envelope', env2: 'Filter Envelope', trig: 'Triggering', arp: 'Function' };
const PRESETS = ['Preset -3', 'Preset -4', 'Preset -5', 'Preset -6', 'Preset -7 (random)'];
const waveOptions = (fifth) => [...['Triangle', 'Sawtooth', 'Square', 'Pulse', 'PWM', fifth, ...PRESETS].map((l, v) => [v, l]), ...upTo(WAVES).map((i) => [11 + i, `User ${waveLabel(i)}`])];
const semis = upTo(15).map((v) => [v, v === 7 ? '0' : `${v < 7 ? '+' : ''}${7 - v}`]).reverse();
const knob = (offset, key, group, label, text, help) => ({ key, group, label, offset, size: 1, min: 0, max: 255, format: typeof text === 'function' ? (v, d) => text(v, d) : undefined, dead: undefined, help });
const nibble = (n, key, group, label, options, help) => {
  const offset = 26 + (n >> 1), shift = n & 1 ? 4 : 0;
  return { key, group, label, offset, size: 1, min: 0, options, get: (d) => (d[offset] >> shift) & 15, set: (d, v) => { d[offset] = (d[offset] & (0xf0 >> shift)) | ((v & 15) << shift); }, help };
};
const byName = (list) => list.map((l, v) => [v, l]);
const HOLDS = (list) => [...list.map((l, v) => [v, l]), ...list.map((l, v) => [4 + v, l.replace(/^Norm$/, 'Hold') + (l === 'Norm' ? '' : ' + Hold')])];
export const switchAt = (d, n) => (d[26 + (n >> 1)] >> (n & 1 ? 4 : 0)) & 15;
export const PARAMS = [
  nibble(11, 'octave', G.osc, 'Octave', [[2, "32'"], [3, "16'"], [4, "8'"], [5, "4'"], [6, "2'"]], 'The Octave display.'),
  nibble(8, 'transpose', G.osc, 'Tune / Transpose', semis, 'Both oscillators, in semitones.'),
  nibble(0, 'wave1', G.osc, 'Osc 1 Waveform', waveOptions('Off'), 'User -8 to -12 are the five on the Waveforms page.'),
  nibble(3, 'wave2', G.osc, 'Osc 2 Waveform', waveOptions('As Osc 1'), 'User -8 to -12 are the five on the Waveforms page.'),
  knob(9, 'pw', G.osc, 'PW', percent, 'Pulse: how narrow it is (0: a square). PWM: how much it moves.'),
  nibble(2, 'shift', G.osc2, 'Octave Shift', [[0, '-2'], [1, '-1'], [2, '0'], [3, '+1'], [4, '+2'], [5, '+3']], 'Against oscillator 1. 2\' is the highest octave.'),
  nibble(9, 'interval', G.osc2, 'Interval', semis, 'Oscillator 2 only, in semitones.'),
  knob(12, 'detune', G.osc2, 'De-Tune', cents, 'The middle of the knob is 0.'),
  nibble(1, 'glideType', G.glide, 'Type', [[0, 'Norm'], [1, 'Auto'], [2, 'Gliss'], [4, 'Fix Norm'], [5, 'Fix Auto'], [6, 'Fix Gliss']], 'Auto: only while the last key is still down. Gliss: in semitones. Fix: the same time for every distance.'),
  { ...knob(23, 'glide', G.glide, 'Time', null), format: (v, d) => glideText(v, d ? switchAt(d, 1) : 0) },
  knob(1, 'oscBalance', G.mix, 'Osc Balance', balance('Osc 1', 'Osc 2'), 'Both are full in the middle.'),
  knob(2, 'noiseBalance', G.mix, 'Noise Balance', balance('Osc', 'Noise'), 'Oscillators and noise. Both are full in the middle.'),
  knob(0, 'drive', G.mix, 'Filter Drive', percent, 'The level into the filter. On the unit: hold STORE and turn VOLUME.'),
  nibble(5, 'lfoWave', G.lfo, 'Waveform', byName(['Triangle', 'Sawtooth', 'Square', 'Env (filter envelope)', 'Kbd (key)', 'Random'])),
  { ...knob(24, 'lfoRate', G.lfo, 'Rate', null), format: (v, d) => rateText(v, d ? switchAt(d, 5) : 0) },
  knob(25, 'intro', G.lfo, 'Intro', linear('intro'), 'The delay after a new key; then the LFO comes in within a second. Not for the wheel.'),
  knob(15, 'lfoPitch', G.lfo, 'Pitch Mod', signed('lfoPitch', -1), 'Up to 7 semitones. The middle of the knob is 0.'),
  knob(13, 'lfoFilter', G.lfo, 'Filter Amount', signed('lfoFilter'), 'The middle of the knob is 0.'),
  knob(6, 'bend', G.wheel, 'Bend Amount', percent, 'Up to about 14 semitones.'),
  knob(7, 'wheelPitch', G.wheel, 'Mod Pitch Amount', percent, 'How much LFO the modulation wheel brings to the pitch.'),
  knob(8, 'wheelFilter', G.wheel, 'Mod Filter Amount', percent, 'How much LFO the modulation wheel brings to the filter.'),
  nibble(6, 'filterType', G.filter, 'Type', [[0, 'LP'], [1, 'BP'], [2, 'HP'], [4, 'LP No Track'], [5, 'BP No Track'], [6, 'HP No Track']], 'No Track: the cut-off does not follow the key.'),
  knob(3, 'cutoff', G.filter, 'Frequency', percent),
  knob(10, 'q', G.filter, 'Q', percent, 'Near the end the filters sound by themselves.'),
  knob(4, 'separation', G.filter, 'Separation', (v) => ((v >> 3) ? `${((4 * (v >> 3)) / 31).toFixed(1)} oct` : '0'), 'Moves the two filters apart, up to about 4 octaves.'),
  knob(14, 'envFilter', G.filter, 'Env Amount', signed('envFilter'), 'The middle of the knob is 0.'),
  knob(17, 'attack1', G.env1, 'Attack', attackText), knob(19, 'decay1', G.env1, 'Decay', linear('decay1')), knob(5, 'sustain1', G.env1, 'Sustain', percent), knob(18, 'release1', G.env1, 'Release', linear('release1')),
  knob(20, 'attack2', G.env2, 'Attack', linear('attack2')), knob(22, 'decay2', G.env2, 'Decay', linear('decay2')), knob(11, 'sustain2', G.env2, 'Sustain', (v) => (v < 4 ? '0: delay' : percent(v)), '0: Release is then a delay before the attack.'),
  { ...knob(21, 'release2', G.env2, 'Release', null), format: (v, d) => secs((d && d[11] < 4 ? delayTicks(v) : 65536 / working('release2', v)) / TICK) },
  nibble(7, 'trigger', G.trig, 'Triggering', byName(['Single', 'Multiple', 'Repeat 1', 'Repeat 2', 'Repeat 1 + 2', 'External']), 'Repeat: TEMPO starts the volume envelope (1), the filter envelope (2) or both. Counts only while the switch on the unit is at SGL or MULT.'),
  knob(16, 'gate', G.trig, 'Gate Time', linear('gate'), 'How long a note of a sequence or a repeat is held.'),
  nibble(4, 'function', G.arp, 'Function', HOLDS(['Norm', 'Arp', 'Duo']), 'Counts only while the switch on the unit is at NORM.'),
  nibble(10, 'arp', G.arp, 'Arpeggiator', [[7, 'Up/Down, hands-on'], [6, 'Up, hands-on'], [5, 'Down, hands-on'], [3, 'Up/Down, memory'], [2, 'Up, memory'], [1, 'Down, memory']], 'Memory: the notes stay after the keys are released.'),
].map((p) => { const o = { ...p }; for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k]; return o; });

/** The panel voice of the unit: 8', no transpose, filter drive at two thirds. A plain sawtooth of ours. */
export function initVoice() {
  const d = new Uint8Array(VOICE);
  Object.entries({ drive: 176, oscBalance: 0, noiseBalance: 0, cutoff: 200, sustain1: 255, sustain2: 255, detune: 128, lfoFilter: 128, envFilter: 128, lfoPitch: 128, gate: 60, release1: 60, decay1: 120, decay2: 120, release2: 60, lfoRate: 170, attack1: 4, attack2: 4, bend: 40, wheelPitch: 60, octave: 4, transpose: 7, interval: 7, shift: 2, wave1: 1, wave2: 1, arp: 7 })
    .forEach(([k, v]) => { const p = PARAMS.find((x) => x.key === k); if (p.set) p.set(d, v); else d[p.offset] = v; });
  return d;
}

// ------------------------------------------------------------------ waveforms: 24 levels each
const SINE = upTo(64).map((i) => Math.round(255 * Math.sin(((i + 0.5) * Math.PI) / 128)) - ([7, 22, 32].includes(i) ? 1 : 0)); // (the program's own table)
/** 128 samples (0-255) as the program adds them up; the tops are cut off. */
export function waveSamples(levels) {
  return upTo(128).map((c) => {
    let sum = 128;
    for (let n = 1; n <= WAVE; n++) {
      if (!levels[n - 1]) continue;
      const a = (n * c) & 255, x = a & 64 ? (~a & 63) : a & 63, part = (SINE[x] * levels[n - 1]) >> 8;
      sum += a & 128 ? -part : part;
    }
    return Math.max(0, Math.min(255, sum));
  });
}
export const waveParams = upTo(WAVE).map((i) => ({ key: `h${i + 1}`, group: 'Harmonics', label: String(i + 1), offset: i, size: 1, min: 0, max: 255, control: 'fader', full: `Harmonic ${i + 1}` }));
/** Our own first waveform: a soft organ. */
export const initWave = () => { const d = new Uint8Array(WAVE); d.set([80, 40, 26, 16]); return d; };

// ------------------------------------------------------------------ sequences: here [count, kind, value, kind, value ...] with MIDI notes
export const EV = { note: 0, legato: 1, rest: 2, repeat: 3, sequence: 4, voice: 5, other: 6 }, SEQ_LEN = 1 + 2 * MOST;
const PANEL = [[36, 'Panel, set up again'], [37, 'Panel']];
export function eventOf(b, sw) {
  const { base } = NOTES[sw], low = b & 63, five = b & 31;
  if (!(b & 128)) { if (b === NOTES[sw].rest) return [EV.rest, 0]; const n = base - low; return n >= NOTES[sw].low ? [b & 64 ? EV.legato : EV.note, n] : [EV.other, b]; }
  if (!(b & 64)) { if (!(b & 32)) return five >= 1 && five <= 24 ? [EV.repeat, five] : [EV.other, b]; return (b & 31) >= 1 && (b & 31) <= 12 ? [EV.sequence, b & 31] : [EV.other, b]; }
  if (b === 0xc0) return [EV.voice, 36]; if (b === 0xdf) return [EV.voice, 37];
  if (b & 32) return five >= 1 && five <= 12 ? [EV.voice, five - 1] : [EV.other, b];
  return five <= 24 ? [EV.voice, five + 11] : [EV.other, b];
}
export function byteOf(kind, value, sw) {
  const { base, low, high } = NOTES[sw];
  if (kind === EV.rest) return NOTES[sw].rest; if (kind === EV.repeat) return 0x80 | value; if (kind === EV.sequence) return 0xa0 | value; if (kind === EV.other) return value;
  if (kind === EV.voice) return value === 36 ? 0xc0 : value === 37 ? 0xdf : value < 12 ? 0xe1 + value : 0xc0 | (value - 11);
  let n = value; while (n > high) n -= 12; while (n < low) n += 12; // (as the unit takes a note of MIDI)
  return (base - n) | (kind === EV.legato ? 64 : 0);
}
export const seqOf = (events) => { const d = new Uint8Array(SEQ_LEN); d[0] = Math.min(MOST, events.length); events.slice(0, MOST).forEach(([k, v], i) => { d[1 + 2 * i] = k; d[2 + 2 * i] = v; }); return d; };
export const eventsOf = (d) => upTo(d[0]).map((i) => [d[1 + 2 * i], d[2 + 2 * i]]);
/** All 22 of a dump. */
export function sequencesOf(bytes, sw) { let at = SEQS; return upTo(SEQS).map((i) => { const from = at; at += bytes[i]; return seqOf([...bytes.subarray(from, Math.min(at, bytes.length))].map((b) => eventOf(b, sw))); }); }
export const used = (list) => list.reduce((n, d) => n + d[0], 0);
export const room = (sw) => SEQ_SIZE[sw] - SEQS;
/** The bytes up to the last event: enough, as the unit writes from the start. */
export function sequenceBytes(list, sw) {
  if (used(list) > room(sw)) throw new Error(`The sequences are ${used(list)} events together: the OSCar holds ${room(sw)}.`);
  return Uint8Array.from([...list.map((d) => d[0]), ...list.flatMap((d) => eventsOf(d).map(([k, v]) => byteOf(k, v, sw)))]);
}
export const initSeq = () => seqOf([]);
/** Our own start for a new one. */
export const startSeq = () => seqOf([60, 60, 72, 60, 63, 60, 67, 65].map((n) => [EV.note, n]));
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], noteName = (n) => `${NOTE[n % 12]}${Math.floor(n / 12) - 1}`;
const VALUES = {
  [EV.note]: upTo(59).map((i) => [89 - i, noteName(89 - i)]), [EV.repeat]: upTo(24).map((i) => [i + 1, `${i + 1} times`]),
  [EV.sequence]: upTo(12).map((i) => [i + 1, String(i + 1)]), [EV.voice]: [...upTo(VOICES).map((i) => [i, voiceLabel(i)]), ...PANEL], [EV.rest]: [[0, '-']], [EV.other]: upTo(256).map((v) => [v, `${v.toString(16).toUpperCase().padStart(2, '0')}h`]),
};
VALUES[EV.legato] = VALUES[EV.note];
export const FIRST = { [EV.note]: 60, [EV.legato]: 60, [EV.rest]: 0, [EV.repeat]: 2, [EV.sequence]: 1, [EV.voice]: 12, [EV.other]: 0x7f };
const KINDS = ['Note', 'Legato / tie', 'Rest', 'Play so often', 'Sequence', 'Voice'].map((l, v) => [v, l]);
export const eventText = ([k, v]) => (k === EV.rest ? 'rest' : `${k === EV.legato ? '~' : k === EV.repeat ? 'x' : k === EV.sequence ? 'seq ' : k === EV.voice ? 'voice ' : ''}${(VALUES[k] || []).find(([x]) => x === v)?.[1] ?? v}`);
export const PAGE = 64;
export const seqParams = [
  { key: 'length', section: 'p0', group: 'Sequence', label: 'Events', offset: 0, size: 1, min: 0, max: MOST, control: 'number', relayout: true, help: 'Notes, rests, repeats and changes together.' },
  ...upTo(MOST).flatMap((i) => {
    const at = 1 + 2 * i, group = `Event ${i + 1}`, section = `p${Math.floor(i / PAGE)}`, off = (d) => i >= d[0];
    return [
      { key: `k${i + 1}`, section, group, label: 'Event', offset: at, size: 1, min: 0, options: [...KINDS, [EV.other, 'Other']], relayout: true, set: (d, v) => { if (d[at] === v) return; const notes = d[at] < 2 && v < 2; d[at] = v; if (!notes) d[at + 1] = FIRST[v] ?? 0; }, get: (d) => d[at], dynamic: (d) => ({ hidden: off(d), options: d[at] === EV.other ? [...KINDS, [EV.other, 'Other']] : KINDS }) },
      { key: `v${i + 1}`, section, group, label: 'Value', offset: at + 1, size: 1, min: 0, max: 255, options: VALUES[EV.note], dynamic: (d) => ({ hidden: off(d), options: VALUES[d[at]] ?? VALUES[EV.other], readOnly: d[at] === EV.rest }) },
    ];
  }),
];
