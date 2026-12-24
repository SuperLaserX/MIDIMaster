// What the Dynacord ADD-two, ADS and ADS-K (software 2.00) share: the messages, the mix of channels with sounds stored by name, how
// values are shown, sample settings, the chain and the translator. The settings themselves are in dynacord-addtwo-data.js and
// dynacord-ads-data.js. Ranges and texts are what the units' own operating systems draw (docs/devices/dynacord-addtwo.md, -ads.md).
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { noteName } from '../../core/music.js';
import { clamp, hashBytes, tidy } from './translate-helpers.js';
import { programList } from '../generic/program-list.js';
import { LCD_A00, byteName, charRange } from '../generic/namefield.js';

export const NAME = 10, MIXES = 50, STEPS = 128, SAMPLES = 999;
export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const two = (n) => String(n).padStart(2, '0');
export const pair = (v) => [v >> 7, v & 127];
const split = (d) => [...d].flatMap((v) => [(v >> 7) & 1, v & 127]);
const joined = (m, at, n) => Uint8Array.from({ length: n }, (_, i) => (m[at + 2 * i] << 7) | m[at + 1 + 2 * i]);
/** Commands of all three (07, 08, 11 and 14-18 erase, trim, delete or use a disk: never sent). */
export const CMD = {
  write: 0x00, apply: 0x01, askMix: 0x02, askCount: 0x03, count: 0x04, askFree: 0x05, free: 0x06, askSample: 0x09, sample: 0x0a, askSetup: 0x0b, setup: 0x0c,
  askName: 0x0d, name: 0x0e, askDrums: 0x0f, drums: 0x10, storeDrum: 0x12, storeMix: 0x13, askChain: 0x19, chain: 0x1a,
};

// ------------------------------------------------------------------ texts
export const signed2 = (v) => `${v < 0 ? '-' : '+'}${two(Math.abs(v))}`;
export const list = (names, more) => ({ options: names.map((n, i) => (Array.isArray(n) ? n : [i, n])), control: 'list', ...more });
export const OFF_ON = { options: [[0, 'OFF'], [1, 'ON']], control: 'switch' };
export const plain = (max, more) => ({ min: 0, max, ...more });
export const around = (bias, max, more) => ({ bias, min: -bias, max: max - bias, format: signed2, ...more });
export const db = (more) => plain(52, { format: (v) => (v ? `${signed2(v - 40)} dB` : '-INFINITY'), ...more });
export const amount = (more) => ({ signed: true, min: -99, max: 99, format: signed2, ...more });
/** (the unit calls note 60 C 3) */
export const noteText = (v) => `${v} (${noteName(v - 12)})`;
export const note = (more) => plain(127, { control: 'number', format: noteText, ...more });
export const TARGETS = ['PITCH', 'PANNING', 'VOLUME', 'SEND 1 VOLUME', 'SEND 2 VOLUME', 'SAMPLE SELECT', 'SAMPLE START', ...[1, 2, 3].flatMap((n) => ['ATTACK', 'DECAY', 'SUST DECAY', 'RELEASE', 'AMPLITUDE'].map((s) => `ENV ${n} ${s}`)), 'LFO 1 SPEED', 'LFO 1 AMPLITUDE', 'LFO 2 SPEED', 'LFO 2 AMPLITUDE'];
export const WAVES = ['SINE WAVE', 'TRIANGLE', 'UP SAWTOOTH', 'DOWN SAWTOOTH', 'SQUARE', 'RANDOM', 'NOISE'];
export const TRIGGERS = ['FREE RUN', 'SYNCHRONIZED', 'KEY RETRIGGER', 'SYNC & RETRIGGER'];
export const THRESHOLD = list([...upTo(15).map((n) => two(n + 1)), 'OFF']);
export const MIDI_IN = list(['OMNI', ...upTo(16).map((n) => two(n + 1))]);

// ------------------------------------------------------------------ samples as a drum names them: 0 none, 1 the built-in sine
export const sampleText = (v, names) => { const n = v > 1 ? names?.get?.(`0:${v - 2}`) : null; return v === 0 ? 'no sample' : v === 1 ? '1 SINE WAVE' : `${v}${n ? ` ${String(n).trim()}` : ''}`; };
const ALL_SAMPLES = upTo(SAMPLES + 2).map((v) => [v, sampleText(v)]);
/** The samples whose names were read, and the one chosen; every number while no name is known. */
export const samples = (at) => ({
  size: 2, options: ALL_SAMPLES, control: 'list', get: (d) => ((d[at] & 3) << 8) | d[at + 1], set: (d, v) => { d[at] = (d[at] & 0xfc) | (v >> 8); d[at + 1] = v & 255; },
  dynamic: (d, ctx) => {
    const names = ctx?.names?.sample;
    if (!names?.size) return { options: ALL_SAMPLES };
    const now = ((d[at] & 3) << 8) | d[at + 1], some = new Set([0, 1, now, ...[...names.keys()].map((k) => Number(k.split(':')[1]) + 2)]);
    return { options: [...some].sort((a, b) => a - b).map((v) => [v, sampleText(v, names)]) };
  },
});

// ------------------------------------------------------------------ settings: [offset in the channel, key, card, label, the unit's words, the rest]
/** One sample: number and volume, start and direction, reference. pre: goes before the keys. */
export const layer = (g, word, at, pre = '') => [
  [at, `${pre}${word}Sample`, g, 'Sample', `${word.toUpperCase()} SAMPLE`, null],
  [at, `${pre}${word}Volume`, g, 'Volume', 'VOLUME', plain(50, { shift: 2, bits: 6 })],
  [at + 2, `${pre}${word}Start`, g, 'Start', 'START', plain(127, { bits: 7, help: 'How far into the sample it begins' })],
  [at + 2, `${pre}${word}Back`, g, 'Direction', 'DIRECTION', { shift: 7, bits: 1, ...list(['FORW', 'BACK']) }],
  [at + 3, `${pre}${word}Ref`, g, 'MIDI reference', 'MIDI REF', note({ bits: 7, help: 'The note that plays the sample at its own pitch, with Pitch by note number on' })],
];
/** Envelope n: its six bytes, its gate time; faulty: gate times stored in six bits. */
export const envelope = (n, g, at, gate, faulty) => { const k = (s) => `e${n}${s}`; return [
  [at, k('Attack'), g, 'Attack', 'ATTACK', plain(99)], [at + 1, k('Decay'), g, 'Decay', 'DECAY', plain(99)], [at + 2, k('Sustain'), g, 'Sustain level', 'SUSTAIN LEVEL', plain(99)],
  [at + 3, k('Slope'), g, 'Sustain decay', 'SUSTAIN DECAY', plain(99)], [at + 4, k('Release'), g, 'Release', 'RELEASE', plain(99)],
  [at + 5, k('Level'), g, 'Amplitude', 'AMPLITUDE', plain(99, { bits: 7 })], [gate, k('Gate'), g, 'Gate time', 'GATE TIME', plain(99, !faulty ? {} : { help: 'Above 63 it is stored 64 lower: a fault of the unit' })], [at + 5, k('Track'), g, 'Time track', 'TIME TRACK', { shift: 7, bits: 1, ...OFF_ON }],
]; };
/** LFO n: its wave and trigger, its speed (the amplitude after it). */
export const lfo = (n, g, wave, speed) => { const k = (s) => `l${n}${s}`; return [
  [wave, k('Wave'), g, 'Wave', 'WAVE', { bits: 3, ...list(WAVES) }], [speed, k('Speed'), g, 'Speed', 'SPEED', plain(50, { bits: 6 })], [speed + 1, k('Level'), g, 'Amplitude', 'AMPLITUDE', plain(50, { bits: 6 })],
  [wave, k('Trig'), g, 'Trigger', 'TRIGGER', { shift: 6, bits: 2, ...list(TRIGGERS) }],
]; };
/** The level, pitch and key settings of a channel (0A-15), the same on all. */
export const levelSettings = (g) => [
  [0x0a, 'volume', g, 'Volume', 'VOLUME', db({ bits: 6 })], [0x0a, 'mute', g, 'Mute', 'MUTE', { shift: 7, bits: 1, options: [[0, 'UNMUTED'], [1, 'MUTED']], control: 'switch' }],
  [0x0b, 'pan', g, 'Pan', 'PAN', around(20, 40, { bits: 6, format: (v) => (v < 0 ? signed2(v) : two(v)) })],
  ...[1, 2].flatMap((n) => [[0x0b + n, `send${n}`, g, `Send ${n} volume`, `SEND ${n}|VOLUME`, db({ bits: 6 })], [0x0b + n, `post${n}`, g, `Send ${n} fader`, `SEND ${n}|FADER`, { shift: 7, bits: 1, ...list(['PRE', 'POST']) }], [0x0d + n, `aux${n}`, g, `Send ${n} goes to`, `SEND ${n}|GOES TO`, { bits: 3, ...list(upTo(6).map((i) => `AUX ${i + 1}`)) }]]),
];
export const pitchSettings = (g) => [
  [0x10, 'octave', g, 'Octave', 'OCTAVE', around(4, 7, { shift: 5, bits: 3, format: (v) => (v < 0 ? String(v) : `+${v}`) })], [0x10, 'semitone', g, 'Semitone', 'SEMITONE', around(12, 24, { bits: 5 })],
  [0x14, 'detune', g, 'Detune', 'DETUNE', around(63, 127, { bits: 7, help: '64 is half a semitone' })], [0x14, 'equal', g, 'Equal detune', 'EQUAL|DETUNE', { shift: 7, bits: 1, ...OFF_ON }],
];
export const keySettings = (g) => [
  [0x15, 'midi', g, 'MIDI channel', 'MIDI CHAN', { bits: 6, ...MIDI_IN }], [0x12, 'low', g, 'Low key', 'LOWER|LIMIT', note({ bits: 7, help: 'Lower notes do not play it' })], [0x13, 'high', g, 'High key', 'UPPER|LIMIT', note({ bits: 7, help: 'Higher notes do not play it' })],
  [0x15, 'assign', g, 'Assign', 'ASSIGN', { shift: 6, bits: 2, ...list(['POLYPHONIC', 'MONO LAST NOTE']) }],
  [0x11, 'overlap', g, 'Retrigger overlap', 'RETRIG|OVERLAP', plain(63, { bits: 6 })], [0x11, 'crossfade', g, 'Crossfade', 'CROSSFADE', { shift: 7, bits: 1, ...OFF_ON }],
];
/** The tracking generator, pitch by key and wheel, and the eight modulations, from their first bytes. */
export const tracking = (g, at, sources) => [[at, 'trackIn', g, 'Input', 'TRACKING INPUT', { bits: 6, ...list(sources.filter((s) => s !== 'TRACK GENERATOR')) }], ...upTo(5).map((i) => [at + 1 + i, `track${i + 1}`, g, `Point ${i + 1}`, 'TRACK POINTS', plain(60, { bits: 6 })])];
export const keyBy = (g, at) => [[at, 'keyPitch', g, 'Pitch by note number', 'PITCH BY|NOTE NUMBER', { shift: 7, bits: 1, ...OFF_ON }], [at, 'wheel', g, 'Pitch by pitch wheel', 'PITCH BY|PITCH WHEEL', around(12, 24, { bits: 5, help: 'Semitones' })]];
export const modulation = (g, at, sources) => upTo(8).flatMap((i) => [
    [at + 3 * i, `m${i + 1}Source`, g, 'Source', 'MOD|SOURCE', { bits: 5, ...list(sources) }], [at + 1 + 3 * i, `m${i + 1}Dest`, g, 'Destination', 'MOD|DEST', { bits: 5, ...list(TARGETS) }],
    [at + 2 + 3 * i, `m${i + 1}Amount`, g, 'Amount', 'MOD|AMPLITUDE', amount()], [at + 3 * i, `m${i + 1}Gate`, g, 'Gate', 'MOD|GATE', { shift: 7, bits: 1, ...OFF_ON }],
  ]);

export const CHARS = charRange(0x20, 0x7f, LCD_A00); // names: 20h-7Fh, as the display's character set
export const names = (from) => byteName({ at: from, length: NAME, map: LCD_A00 });
// [words, a usual key], for a drum that plays on many keys, and to match drums by their kind
export const KINDS = [[/kick|kik|bass ?dr|\bbd/i, 36], [/snare|snr|\bsn|\bsd|rim|stick|clap/i, 38], [/cym|crash|ride|china|splash/i, 49], [/hat|\bhh/i, 42], [/tom/i, 45], [/./, 56]];
export const kindOf = (t) => KINDS.findIndex(([w]) => w.test(t));

// ------------------------------------------------------------------ a sample's settings: number, name, tuning, loops, points
export const SAMPLE = 42;
export const sampleNumber = (d) => (d[0] << 7) | d[1];
export const sampleName = byteName({ at: 2, length: NAME, map: LCD_A00 });
const addr = (d, o) => ((d[o] << 21) | (d[o + 1] << 14) | (d[o + 2] << 7) | d[o + 3]) >>> 0;
const setAddr = (d, o, v) => { for (let i = 3; i >= 0; i--) { d[o + i] = v & 127; v = Math.floor(v / 128); } };
const LENGTH = 18, FAR = 2 ** 24 - 1;
export const sampleLength = (d) => addr(d, LENGTH);
/** The kHz the unit shows for each of its 64 rates. */
export const RATES = [3, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 6, 6, 6, 7, 7, 7, 8, 8, 9, 9, 10, 10, 11, 12, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 25, 26, 28, 29, 31, 33, 35, 37, 39, 42, 44, 47, 50, 52, 56, 59, 62, 66, 70, 74, 79, 83, 88, 93, 99, 99];
const tune = (more) => around(63, 126, more);
const point = (k, o, group, label, unit) => ({ key: k, offset: o, size: 4, min: 0, max: FAR, group, label, unitName: unit, control: 'number', get: (d) => addr(d, o), set: (d, v) => setAddr(d, o, v), dynamic: (d) => ({ max: Math.max(0, addr(d, LENGTH) - 1) }) });
const loopMode = (n, shift) => { const p = { key: `loop${n}`, offset: 14, shift, bits: 2, group: `Loop ${n}`, label: 'Mode', unitName: `LOOP ${n} MODE`, ...list([[0, 'OFF'], [2, 'FORWARD LOOP'], [3, 'BACK & FORTH']]) }; return { ...p, dynamic: (d) => (((d[14] >> shift) & 3) === 1 ? { options: [...p.options, [1, 'BAD LOOP MODE']] } : {}) }; };
const read4 = (k, o, label, unit, more) => ({ key: k, offset: o, group: 'Sample', label, unitName: unit, readOnly: true, control: 'number', ...more });
export const SAMPLE_PARAMS = [
  read4('number', 0, 'Number', '', { size: 2, min: 2, max: SAMPLES + 1, get: (d) => sampleNumber(d) + 2, set: (d, v) => { d[0] = (v - 2) >> 7; d[1] = (v - 2) & 127; }, format: String, help: 'As the drums of a mix choose it' }),
  read4('length', LENGTH, 'Length', 'SIZE', { size: 4, min: 0, max: FAR, get: (d) => addr(d, LENGTH), set: (d, v) => setAddr(d, LENGTH, v), format: (v) => `${v} words` }), read4('rate', 16, 'Sample rate', 'SIZE', { ...plain(63), format: (v) => `${RATES[v]} kHz` }),
  { key: 'tune', offset: 15, group: 'Sample', label: 'Fine tune', unitName: 'SAMPLE FINE TUNE', ...tune() }, point('start', 22, 'Sample', 'Start point', 'SET START POINT'),
  loopMode(1, 4), { key: 'tune1', offset: 12, group: 'Loop 1', label: 'Fine tune', unitName: 'LOOP 1 FINE TUNE', ...tune() }, point('point1', 30, 'Loop 1', 'Loop point', 'SET LOOP POINT 1'), point('end1', 26, 'Loop 1', 'End point', 'SET END POINT 1'),
  loopMode(2, 0), { key: 'tune2', offset: 13, group: 'Loop 2', label: 'Fine tune', unitName: 'LOOP 2 FINE TUNE', ...tune() }, point('point2', 38, 'Loop 2', 'Loop point', 'SET LOOP POINT 2'), point('end2', 34, 'Loop 2', 'End point', 'SET END POINT 2'),
];
export function initSample(n = 0, name = 'NONE', length = 0) {
  const d = new Uint8Array(SAMPLE);
  d[0] = n >> 7; d[1] = n & 127; sampleName.set(d, name); d[12] = d[13] = d[15] = 63; d[16] = 48; d[17] = 62;
  setAddr(d, LENGTH, length); setAddr(d, 26, Math.max(0, length - 1)); setAddr(d, 34, Math.max(0, length - 1));
  return d;
}

// ------------------------------------------------------------------ chain: a mode and 128 steps
const chainMixes = programList({ object: 'mix', count: MIXES + 1, slot: (v) => (v ? [0, v - 1] : null) });
export const CHAIN = 1 + STEPS;
export const CHAIN_PARAMS = [
  { key: 'mode', offset: 0, group: 'Chain', label: 'Chain mode', unitName: 'CHAIN MODE', ...OFF_ON, help: 'ON: program changes choose a step, not a mix' },
  ...upTo(STEPS).map((i) => ({ key: `s${i}`, offset: 1 + i, section: `q${i >> 5}`, group: `Steps ${two((i >> 5) * 32)}-${(i >> 5) * 32 + 31}`, label: String(i).padStart(3, '0'), unitName: 'SET CHAIN', control: 'list', ...chainMixes })),
];
export const CHAIN_SECTIONS = upTo(4).map((q) => ({ key: `q${q}`, label: `Steps ${two(q * 32)}-${q * 32 + 31}` }));
export const initChain = () => Uint8Array.from([0, ...upTo(STEPS).map((i) => 1 + (i % MIXES))]);

// ------------------------------------------------------------------ one unit
/**
 * The bytes of its SysEx header after F0 30, and the shape of its mix: channels of `size` bytes. at: how a message says an offset.
 * safe(v, offset in the channel): the value to send and to keep in place of one the unit cannot stand.
 */
export function protocol({ type, last, channels: CHANNELS, size: CHANNEL, at = (o) => [o], safe = (v) => v }) {
  const ANY = 0x7f, MIX = NAME + CHANNELS * CHANNEL, WHOLE = [...at(0), ...pair(CHANNEL)], HEAD = 6 + WHOLE.length;
  // (channel 7F: whatever is set on the unit; its answers carry its own)
  const message = (cmd, data = []) => [0xf0, 0x30, type, ANY, cmd, ...data, 0xf7];
  const isOwn = (m) => m?.length >= 6 && m[0] === 0xf0 && m[1] === 0x30 && m[2] === type && (m[3] < 16 || m[3] === ANY) && m[4] <= last && m.at(-1) === 0xf7;
  const is = (m, cmd, n) => isOwn(m) && m[4] === cmd && m.length === 6 + n && Array.from(m.slice(5, -1)).every((v) => v < 128);
  /** Bytes of channel `part` (from 1) of the mix being played, from `offset`; heard after applyMsg. */
  const writeMsg = (part, offset, bytes) => message(CMD.write, [part, ...at(offset), ...pair(bytes.length), ...split(Array.from(bytes, (v, i) => safe(v, offset + i)))]);
  const applyMsg = (part = 0) => message(CMD.apply, [part]);
  const askMixMsg = () => message(CMD.askMix, [0, ...WHOLE]);
  const nameMsg = (d) => message(CMD.name, [...d.subarray(0, NAME)]);
  const storeDrumMsg = (c) => message(CMD.storeDrum, [c]);
  /** Mix 1-50 only: the unit does not check, and a higher number writes over its table of samples. */
  const storeMixMsg = (n) => { if (!(n >= 1 && n <= MIXES)) throw new Error('mixes are 1 to 50'); return message(CMD.storeMix, [n]); };
  const channelBytes = (d, c) => d.subarray(NAME + CHANNEL * c, NAME + CHANNEL * (c + 1));
  /** (a channel without a drum starts with 7F FF) */
  const inUse = (d, c) => !(d[NAME + CHANNEL * c] === 0x7f && d[NAME + 1 + CHANNEL * c] === 0xff);
  /** The mix being played as messages: its name, its channels, and the word to use them. */
  const mixMsgs = (d) => [nameMsg(d), ...upTo(CHANNELS).map((c) => writeMsg(c + 1, 0, channelBytes(d, c))), applyMsg()];
  /** Stored as mix n: each drum by itself first, then the mix. The unit's own store keeps no drums of channels 9-16; and while one of
   *  channels 1-8 counts as changed (all do after a write, until stored by themselves, empty ones too) it stores 8 to 1 over the rest. */
  const storeMsgs = (d, n) => [...mixMsgs(d), ...upTo(CHANNELS).filter((c) => c < 8 || inUse(d, c)).map(storeDrumMsg), storeMixMsg(n)];
  /** What a message holds of a mix: {name}, {part, data} (a whole channel), {all} (the answer with all channels) or {stored}. */
  const mixPart = (m) => {
    if (is(m, CMD.name, NAME)) return { name: Uint8Array.from(m.slice(5, -1)) };
    if (is(m, CMD.storeMix, 1) && m[5] >= 1 && m[5] <= MIXES) return { stored: m[5] };
    if (!isOwn(m) || m[4] !== CMD.write || WHOLE.some((v, i) => m[6 + i] !== v) || !Array.from(m.slice(HEAD, -1)).every((v, i) => (i & 1 ? v < 128 : v < 2))) return null;
    const kept = (n) => joined(m, HEAD, n).map((v, i) => safe(v, i % CHANNEL));
    if (m[5] === 0 && m.length === HEAD + 1 + 2 * CHANNELS * CHANNEL) return { all: kept(CHANNELS * CHANNEL) };
    return m[5] >= 1 && m[5] <= CHANNELS && m.length === HEAD + 1 + 2 * CHANNEL ? { part: m[5] - 1, data: kept(CHANNEL) } : null;
  };
  /** The whole mixes in a list of messages: [{data, stored (its number, or null), msgs}]. */
  const mixesIn = (msgs) => {
    const out = [];
    let cur = null;
    const close = () => { if (cur && cur.name && cur.got.size === CHANNELS) out.push({ data: cur.data, stored: cur.stored, msgs: cur.msgs }); cur = null; };
    const start = () => { close(); cur = { data: new Uint8Array(MIX), name: false, got: new Set(), stored: null, msgs: [] }; };
    for (const m of msgs) {
      const x = mixPart(m);
      if (!x) { if (cur && isOwn(m) && [CMD.apply, CMD.storeDrum].includes(m[4])) cur.msgs.push(m); else if (cur) close(); continue; }
      if (!cur || (x.name && cur.name) || ((x.all || x.data) && cur.got.has(x.part ?? 0))) start();
      cur.msgs.push(m);
      if (x.name) { cur.data.set(x.name, 0); cur.name = true; }
      if (x.all) { cur.data.set(x.all, NAME); upTo(CHANNELS).forEach((c) => cur.got.add(c)); }
      if (x.data) { cur.data.set(x.data, NAME + CHANNEL * x.part); cur.got.add(x.part); }
      if (x.stored) { cur.stored = x.stored; close(); }
    }
    close();
    return out;
  };
  /** A write (whole or of some bytes) as it can be sent: the message itself where nothing is wrong with it. */
  const safeWrite = (m) => {
    if (!isOwn(m) || m[4] !== CMD.write) return m;
    const from = at(0).length === 2 ? (m[6] << 7) | m[7] : m[6], out = Uint8Array.from(m);
    let same = true;
    for (let i = HEAD, k = from; i + 1 < m.length - 1; i += 2, k++) { const v = (m[i] << 7) | m[i + 1], w = safe(v, k % CHANNEL); if (w !== v) { same = false; out[i] = w >> 7; out[i + 1] = w & 127; } }
    return same ? m : out;
  };
  const block = (cmd, n) => (m) => (is(m, cmd, n) ? Uint8Array.from(m.slice(5, -1)) : null);
  return {
    CHANNELS, CHANNEL, MIX, message, isOwn, block, writeMsg, applyMsg, askMixMsg, nameMsg, storeDrumMsg, storeMixMsg, channelBytes, inUse, mixMsgs, storeMsgs, mixPart, mixesIn, safeWrite,
    chainMsg: (d) => message(CMD.chain, d), chainOf: block(CMD.chain, CHAIN), askSampleMsg: (n) => message(CMD.askSample, pair(n)), sampleMsg: (d) => message(CMD.sample, d), sampleOf: block(CMD.sample, SAMPLE),
    /** The number of samples (04), and the names of the drums (10). */
    countOf: (m) => (is(m, CMD.count, 2) ? (m[5] << 7) | m[6] : null),
    drumsOf: (m) => (isOwn(m) && m[4] === CMD.drums && (m.length - 6) % NAME === 0 ? upTo((m.length - 6) / NAME).map((i) => names(5 + NAME * i).get(Uint8Array.from(m))) : null),
  };
}

/**
 * The mix's settings and what is done with them. X: its protocol; settings: [offset, key, card, ...] of a channel; section(key):
 * the page part it is on; view: last changes to a parameter; from, to: the bytes stored with the drum (the mix keeps those before); mixToo: { offset: the bits the mix
 * keeps of a byte after those }; shortGates: the gate times of envelopes 1 and 3, for which a
 * stored drum has six bits, though they go to 99.
 */
export function mixModel(X, { settings: SETTINGS, section, view = (p) => p, from: DRUM_FROM, to: KEPT, mixToo = {}, shortGates = [] }) {
  const { CHANNELS, CHANNEL, MIX, channelBytes, inUse } = X;
  const PARAMS = upTo(CHANNELS).flatMap((c) => SETTINGS.map(([at, k, card, label, unit, rest]) => view({
    key: `c${c + 1}.${k}`, offset: NAME + CHANNEL * c + at, at, part: c, section: `${section(k)}${c + 1}`, group: `${c + 1} ${card}`, label, unitName: unit, ...(rest ?? samples(NAME + CHANNEL * c + at)),
  })));
  const index = new Map(SETTINGS.map((s, i) => [s[1], i])), at = (c, k) => PARAMS[c * SETTINGS.length + index.get(k)];
  const raw = (d, p) => (p.get ? p.get(d) : ((d[p.offset] >> (p.shift || 0)) & ((1 << (p.bits || 8)) - 1)));
  /** One setting of a channel as its number is shown (signed), and back. */
  const read = (d, c, k) => { const p = at(c, k), v = raw(d, p); return p.signed && v > 127 ? v - 256 : v - (p.bias || 0); };
  const write = (d, c, k, v) => {
    const p = at(c, k), sh = p.shift || 0, mask = ((1 << (p.bits || 8)) - 1) << sh;
    if (p.set) p.set(d, v); else d[p.offset] = (d[p.offset] & ~mask) | (((v + (p.bias || 0)) << sh) & mask);
    return d;
  };
  const mixName = names(0), chName = upTo(CHANNELS).map((c) => names(NAME + CHANNEL * c));
  const drumName = (d, c) => (inUse(d, c) ? chName[c].get(d) : '');
  /** An empty name takes the drum off the channel, as the unit marks it. */
  const setDrumName = (d, c, text) => { if (String(text).trim()) chName[c].set(d, text); else d.fill(0xff, NAME + CHANNEL * c, 2 * NAME + CHANNEL * c)[NAME + CHANNEL * c] = 0x7f; return d; };
  /** Channel `from` onto channel `to`; keep: the settings of `to` that stay. */
  const copyWith = (d, from, to, keep = []) => {
    const out = Uint8Array.from(d), was = keep.map((k) => [k, read(d, to, k)]);
    out.set(channelBytes(d, from), NAME + CHANNEL * to);
    for (const [k, v] of was) write(out, to, k, v);
    return out;
  };
  const drumBytes = (d, c) => channelBytes(d, c).subarray(DRUM_FROM, KEPT), same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  /** A drum's bytes as they are stored. */
  const storedDrum = (d, c) => { const x = drumBytes(d, c).slice(); for (const o of shortGates) x[o - DRUM_FROM] &= 63; return x; };
  /** The drums whose gate time will be lower once stored. */
  const cutGates = (d) => upTo(CHANNELS).filter((c) => inUse(d, c) && shortGates.some((o) => channelBytes(d, c)[o] > 63)).map((c) => drumName(d, c));
  /** Drums are kept once a name: [names of drums that two channels hold with different settings]. */
  const clashes = (d) => [...new Set(upTo(CHANNELS).filter((c) => inUse(d, c) && upTo(c).some((e) => inUse(d, e) && drumName(d, e) === drumName(d, c) && !same(drumBytes(d, e), drumBytes(d, c)))).map((c) => drumName(d, c)))];
  /** What the unit holds after a store: of channels with one drum name, the settings of the last. */
  const settled = (d) => {
    const out = Uint8Array.from(d);
    for (let c = 0; c < CHANNELS; c++) if (inUse(d, c)) { const last = upTo(CHANNELS).filter((e) => inUse(d, e) && drumName(d, e) === drumName(d, c)).at(-1); out.set(storedDrum(d, last), NAME + CHANNEL * c + DRUM_FROM); }
    return out;
  };
  /** Is `got`, read back, what was stored? (An empty channel keeps no drum settings; the bytes after a drum's are not stored.) */
  const heldAs = (d, got) => {
    const a = settled(d);
    return same(a.subarray(0, NAME), got.subarray(0, NAME)) && upTo(CHANNELS).every((c) => { const x = channelBytes(a, c), y = channelBytes(got, c); return inUse(a, c) === inUse(got, c) && same(x.subarray(NAME, DRUM_FROM), y.subarray(NAME, DRUM_FROM)) && Object.entries(mixToo).every(([o, m]) => (x[o] & m) === (y[o] & m)) && (!inUse(a, c) || (same(x.subarray(0, NAME), y.subarray(0, NAME)) && same(x.subarray(DRUM_FROM, KEPT), y.subarray(DRUM_FROM, KEPT)))); });
  };
  /** A new name of the text, not one of `used`. */
  const freeName = (text, used, none) => { let name = cleanName(text) || none; for (let j = 2; used.has(name); j++) name = `${cleanName(text).slice(0, NAME - String(j).length)}${j}`; used.add(name); return name; };
  return { SETTINGS, PARAMS, MIX, read, write, mixName, drumName, setDrumName, copyWith, clashes, storedDrum, cutGates, settled, heldAs, freeName };
}
export const cleanName = (t) => [...String(t)].filter((ch) => CHARS.includes(ch)).join('').trim().slice(0, NAME);
/** What a common sound says of level, pan and tuning, as settings of a channel. */
export const levels = (n) => { const pitch = Math.round(n.coarse || 0), oct = clamp(Math.trunc(pitch / 12), -4, 3); return { volume: clamp((n.level ?? 0.8) * 52, 0, 52), pan: clamp((typeof n.pan === 'number' ? n.pan : 0) * 20, -20, 20), octave: oct, semitone: clamp(pitch - 12 * oct, -12, 12), detune: clamp(((n.fine || 0) * 128) / 100, -63, 64) }; };
/** The drums of a common kit with a name, and their kind; then as many as there is room for: one of every kind first, in key order. */
export const kitNotes = (c) => (c?.notes || []).filter((n) => n?.note >= 0 && n.note <= 127 && (n.name || n.sound || n.label || n.wave)).map((n) => { const text = String(n.name || n.sound || n.label || n.wave); return { ...n, text, kind: kindOf(`${text} ${n.sound || ''}`) }; });
export const pickNotes = (all, room) => [...KINDS.map((_, k) => all.find((n) => n.kind === k)), ...all].filter((n, i, l) => n && l.indexOf(n) === i).slice(0, room).sort((a, b) => a.note - b.note);
/** The whole mix kept in a common sound of ours. */
export const kept = (family, d) => ({ family, model: family, mix: toBase64(d), match: hashBytes(d) });
export const keptMix = (c, families, size) => { const x = families.includes(c?.extra?.family) && c.extra.mix ? fromBase64(c.extra.mix) : null; return x?.length === size ? Uint8Array.from(x) : null; };
export { COMMON_MODEL, emptyReport, tidy };
