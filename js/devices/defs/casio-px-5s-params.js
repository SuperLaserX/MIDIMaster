// Casio PX-5S: the settings of a stage setup, the three kinds of tone and the system, from its MIDI Implementation
// (parameter lists, chapters 21 to 33); names and order follow the tutorial's tables. The memory layout of the unit is not
// in the document: a page's data here is an image of our own, one place for each documented parameter (casio-px-5s.md).

import { byteName } from '../generic/namefield.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { noteName } from '../../core/ui/stepgrid.js';
import { casioCodec } from './casio-codec.js';
import * as D from './casio-px-5s-data.js';

/** A message to the unit has 48 bytes at most (document, chapter 19): 24 bytes of a set in one packet, 16 short values in one message. */
export const X = casioCodec([0x17, 0x02], { packetSize: 24 });
export const MEM = { user: 1, now: 3 };
export const CAT = { system: 0x00, stage: 0x02, tone: 0x03, drums: 0x06, hex: 0x09, arpeggio: 0x22, phrase: 0x23, song: 0x24, setup: 0x2a };

const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const list = (...names) => names.map((l, i) => [i, l]);
const plus = (v) => `${v > 0 ? '+' : ''}${v}`;
const three = (v) => String(v).padStart(3, '0');
const ONOFF = list('Off', 'On');
export const KEYS = range(128, (v) => [v, noteName(v)]);
const WAVES = list('Sine', 'Triangle', 'Saw up', 'Saw down', 'Pulse 1:3', 'Pulse 2:2', 'Pulse 3:1');
const hertz = (l) => l.map(([v, f]) => [v, f >= 1000 ? `${(f / 1000).toFixed(1)} kHz` : `${f} Hz`]).sort((a, b) => l.find((x) => x[0] === a[0])[1] - l.find((x) => x[0] === b[0])[1]);
const MID = [1000, 1300, 1600, 2000, 2500, 3200, 4000, 5000, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 6300, 8000];
const mid = hertz(MID.map((f, i) => [i, f])), low = hertz([200, 400, 800, 50, 63, 80, 100, 125, 160, 250, 315, 500, 630].map((f, i) => [i, f])), high = hertz([6000, 8000, 10000, 2000, 2500, 3200, 4000, 5000, 13000, 16000].map((f, i) => [i, f]));

// ---------------------------------------------------------------- an image: places for parameters
/** A page's data: one place for each value of the documented parameters it holds, in the order they are made. */
class Image {
  constructor(first = 0) { this.size = first; this.runs = []; this.params = []; this.info = {}; this.byPlace = new Map(); }

  /** The places of one parameter: `count` values of `bits` bits. */
  run(cat, param, bits, blocks = [], count = 1) {
    const size = Math.ceil(bits / 8), r = { cat, param, blocks, bits, count, size, offset: this.size };
    this.size += size * count; this.runs.push(r); this.byPlace.set(placeOf(cat, param, blocks), r);
    return r;
  }

  /**
   * A setting. centre: the stored value shown as 0; start: the value (as shown) of an empty page; at: a run made before.
   * Other fields go into the parameter as they are.
   */
  add(cat, param, bits, label, group, { blocks, centre, start = 0, at, index = 0, ...rest } = {}) {
    const r = at ?? this.run(cat, param, bits, blocks), offset = r.offset + index * r.size;
    const p = { key: `${cat.toString(16)}_${param.toString(16)}_${r.blocks.join('_') || 0}${index ? `_i${index}` : ''}`, label, group, offset, size: r.size, littleEndian: true, min: 0, max: 2 ** r.bits - 1, run: r, index, start, ...rest };
    if (centre !== undefined) { p.bias = centre; p.min = rest.min ?? -centre; p.max = rest.max ?? 2 ** r.bits - 1 - centre; p.format ??= plus; }
    if (p.options) { delete p.min; delete p.max; }
    this.params.push(p);
    return p;
  }

  /** The name: 16 characters. number: the zone it is sent to (set by the definition). */
  name(cat, param) {
    const r = this.run(cat, param, 7, [], 16); this.nameAt = r.offset;
    return { ...byteName({ at: r.offset, length: 16, pad: 32 }), help: '16 characters: letters, digits and signs', send: (d) => X.setParam({ cat, mem: MEM.now, number: this.number?.() ?? 0, param }, Array.from(d.slice(r.offset, r.offset + 16)), 7) };
  }

  init() {
    const d = new Uint8Array(this.size);
    if (this.nameAt !== undefined) d.fill(32, this.nameAt, this.nameAt + 16);
    for (const p of this.params) (p.set && !p.plain ? p.set(d, p.start) : writeParam(d, p, p.start));
    return d;
  }
}
const placeOf = (cat, param, blocks) => `${cat}:${param}:${blocks[0] ?? 0}:${blocks[1] ?? 0}`;
const valueAt = (r, i) => ({ offset: r.offset + i * r.size, size: r.size, littleEndian: true });
export const stored = (d, r, i = 0) => readParam(d, valueAt(r, i));
export const put = (d, r, i, v) => writeParam(d, { ...valueAt(r, i), min: 0, max: 2 ** (8 * r.size) - 1 }, v);

/** Values one message carries: 48 bytes with 26 around them. */
const most = (bits) => Math.min(16, Math.floor(22 / Math.ceil(bits / 7)));
const pieces = (r) => range(Math.ceil(r.count / most(r.bits)), (i) => ({ r, index: i * most(r.bits), count: Math.min(most(r.bits), r.count - i * most(r.bits)) }));
const addressOf = (r, number, index) => ({ cat: r.cat, mem: MEM.now, number, blocks: r.blocks, param: r.param, index });
/** The messages that write an image (number: the zone of a tone), those that ask for it, and one place of it. */
export const writeAll = (image, d, number = 0) => image.runs.flatMap(pieces).map(({ r, index, count }) => X.setParam(addressOf(r, number, index), range(count, (i) => stored(d, r, index + i)), r.bits));
export const askAll = (image, number = 0) => image.runs.flatMap(pieces).map(({ r, index, count }) => ({ r, index, count, bytes: X.askParam(addressOf(r, number, index), count) }));
export const writeOne = (p, d, number = 0) => X.setParam(addressOf(p.run, number, p.index), stored(d, p.run, p.index), p.run.bits);
/** Put one message with a single parameter into an image: true when it belongs there. */
export function take(image, d, raw, number = null) {
  const m = X.readParam(raw); if (!m || m.cmd !== 1 || m.mem !== MEM.now || (number !== null && m.number !== number)) return false;
  const r = image.byPlace.get(placeOf(m.cat, m.param, m.blocks)); if (!r || m.blocks[2] || m.blocks[3]) return false;
  const v = m.values(r.bits); if (!v.length || m.index + v.length > r.count) return false;
  v.forEach((x, i) => put(d, r, m.index + i, x));
  return true;
}

// ---------------------------------------------------------------- effects of a tone (DSP)
const SIGNED = 'signed', gain = range(25, (i) => [0x34 + i, plus(i - 12)]), dspFreq = MID.map((f, i) => [i, f >= 1000 ? `${(f / 1000).toFixed(1)} kHz` : `${f} Hz`]);
const byHertz = (l) => { const o = new Map(MID.map((f, i) => [i, f])); return [...l].sort((a, b) => o.get(a[0]) - o.get(b[0])); };
const FREQ = byHertz(dspFreq), LFO1 = list('Sine', 'Triangle', 'Random'), LFO2 = list('Sine', 'Triangle'), LFO3 = list('Sine', 'Triangle', 'Trapezoid'), SPEED = list('Slow', 'Fast'), BRAKE = list('Rotate', 'Stop'), VIBRATO = list('Off', 'V1', 'C1', 'V2', 'C2', 'V3', 'C3');
export const DSP = [
  ['Off'],
  ['Equalizer', ...[1, 2, 3].flatMap((n) => [[`Band ${n} frequency`, FREQ], [`Band ${n} gain`, gain]]), 'Input level', 'Wet level', 'Dry level'],
  ['Compressor', 'Attack', 'Release', 'Depth', 'Wet level', 'Dry level'],
  ['Limiter', 'Limit', 'Attack', 'Release', 'Wet level', 'Dry level'],
  ['Enhancer', 'Low frequency', 'Low gain', 'High frequency', 'High gain', 'Input level', 'Wet level', 'Dry level'],
  ['Early Reflection', 'Wet level', 'Feedback', 'Tone', 'Input level', 'Dry level'],
  ['Phaser', 'Resonance', ['Manual', SIGNED], 'LFO rate', 'LFO depth', ['LFO waveform', LFO1], 'Input level', 'Wet level', 'Dry level'],
  ['Chorus', 'LFO rate', 'LFO depth', ['LFO waveform', LFO2], ['Feedback', SIGNED], 'Wet level', ['Polarity', list('-', '+')], 'Input level', 'Dry level'],
  ['Flanger', 'LFO rate', 'LFO depth', ['LFO waveform', LFO1], ['Feedback', SIGNED], 'Wet level', 'Input level', 'Dry level'],
  ['Tremolo', 'LFO rate', 'LFO depth', ['LFO waveform', LFO3], 'Wet level', 'Dry level'],
  ['Auto Pan', 'LFO rate', 'LFO depth', ['LFO waveform', LFO3], ['Manual', SIGNED], 'Wet level', 'Dry level'],
  ['Rotary', ['Speed', SPEED], ['Brake', BRAKE], 'Fall acceleration', 'Rise acceleration', 'Slow rate', 'Fast rate', ['Vibrato / chorus', VIBRATO], 'Wet level', 'Dry level'],
  ['Drive Rotary', 'Overdrive gain', 'Overdrive level', ['Speed', SPEED], ['Brake', BRAKE], 'Fall acceleration', 'Rise acceleration', 'Slow rate', 'Fast rate', ['Vibrato / chorus', VIBRATO], 'Wet level', 'Dry level'],
  ['LFO Wah', 'Input level', 'Resonance', 'Manual', 'LFO rate', 'LFO depth', ['LFO waveform', LFO1], 'Wet level', 'Dry level'],
  ['Auto Wah', 'Input level', 'Resonance', 'Manual', ['Depth', SIGNED], 'Wet level', 'Dry level'],
  ['Distortion', 'Gain', 'Level', 'Low', 'High', ['Wah depth', SIGNED], 'Wah manual', ['Routing', list('Distortion', 'Wah', 'Wah to distortion', 'Distortion to wah')], ['Amp', list('Bypass', 'TCombo', 'FCombo', 'ACombo', 'BCombo', 'JCombo', 'MStack', 'RStack', 'BassC', 'BassS')], 'Wet level', 'Dry level'],
  ['Pitch Shifter', ['Pitch (quarter tones)', range(49, (i) => [0x28 + i, plus(i - 24)])], 'High damp', 'Feedback', 'Input level', 'Wet level', 'Dry level', ['Fine (1/50 quarter tone)', range(101, (i) => [0x0e + i, plus(i - 50)])]],
  ['Multi Chorus', 'LFO rate', 'LFO depth', 'Wet level', 'Dry level'],
  ['Ring Modulator', 'Oscillator frequency', 'LFO rate', 'LFO depth', 'Tone', 'Wet level', 'Dry level'],
  ['Delay', 'Time', 'Ratio left', 'Ratio right', 'Level left', 'Level right', ['Feedback type', list('Stereo', 'Cross')], 'Feedback', 'High damp', ['Tempo sync', list('Off', '1/4', '1/3', '3/8', '1/2', '2/3', '3/4', '1')], 'Input level', 'Dry level', 'Wet level'],
  ['Piano Effect', ['Lid', list('Closed', 'Half open', 'Open')], 'Reflection level', 'Input level', 'Wet level', 'Dry level'],
];
export const DSP_VALUES = 12; // the most values a type has
const nearest = (l, v) => l.reduce((a, b) => (Math.abs(b[0] - v) < Math.abs(a[0] - v) ? b : a))[0];
/** A sensible starting point of a type: levels up, the rest in the middle. The unit's own values are read back after a choice. */
export function dspStart(type) { return range(32, (i) => { const x = DSP[type]?.[i + 1], label = Array.isArray(x) ? x[0] : x ?? '', o = Array.isArray(x) && Array.isArray(x[1]) ? x[1] : null; return o ? (/gain|Pitch|Fine/.test(label) ? 64 : o[0][0]) : /Wet|Input/.test(label) ? 127 : 64; }); }
function dsp(im, section) {
  const type = im.run(CAT.tone, 0x4e, 14), values = im.run(CAT.tone, 0x4f, 7, [], 32), how = (d, i) => DSP[stored(d, type)]?.[i + 1];
  im.dsp = { type, values };
  im.add(CAT.tone, 0x4e, 14, 'Type', 'DSP effect', { at: type, section, options: DSP.map((x, i) => [i, i ? `${String(i).padStart(2, '0')} ${x[0]}` : 'Off']), relayout: true, get: (d) => stored(d, type), set: (d, v) => { if (stored(d, type) === v) return; put(d, type, 0, v); dspStart(v).forEach((x, i) => put(d, values, i, x)); }, isType: true });
  for (let i = 0; i < 32; i++) {
    im.add(CAT.tone, 0x4f, 7, `Value ${i + 1}`, 'DSP effect', { at: values, index: i, section, start: 64, plain: true, ...(i >= DSP_VALUES ? { generator: false } : {}),
      get: (d) => { const v = stored(d, values, i), h = how(d, i); return Array.isArray(h?.[1]) ? nearest(h[1], v) : v; }, set: (d, v) => { put(d, values, i, v); },
      dynamic: (d) => { const h = how(d, i); if (!h) return { hidden: true }; const [label, x] = Array.isArray(h) ? h : [h]; return { hidden: false, label, ...(Array.isArray(x) ? { options: x } : x === SIGNED ? { format: (v) => plus(v - 64), parse: (t) => { const n = Number.parseInt(t, 10); return Number.isFinite(n) ? n + 64 : null; } } : {}) }; } });
  }
}

// ---------------------------------------------------------------- tones
/** Groups of tones: panel name, bank select MSB, built-in tones, user tones (first program, how many), place of the first user tone in the memory. */
export const GROUPS = [
  { label: 'Piano', short: 'PNO', msb: 64, user: [20, 20], first: 0x00, kind: 'melody' },
  { label: 'E. Piano', short: 'EPN', msb: 65, user: [60, 50], first: 0x14, kind: 'melody' },
  { label: 'Organ', short: 'ORG', msb: 66, user: [30, 20], first: 0x46, kind: 'melody' },
  { label: 'Strings / Brass', short: 'STR', msb: 67, user: [70, 20], first: 0x5a, kind: 'melody' },
  { label: 'Guitar / Bass', short: 'GTR', msb: 68, user: [40, 20], first: 0x6e, kind: 'melody' },
  { label: 'Synth / Various', short: 'VAR', msb: 69, user: [80, 50], first: 0x82, kind: 'melody' },
  { label: 'Drums', short: 'DRM', msb: 125, user: [20, 20], first: 0xb4, kind: 'drums' },
  { label: 'Hex Layer', short: 'HEX', msb: 97, user: [50, 150], first: 0xc8, kind: 'hex' },
];
export const placeName = (g, n) => `${g.short} ${n < g.user[0] ? 'P' : 'U'}${g.user[0] + g.user[1] > 100 ? three(n) : String(n).padStart(2, '0')}`;
/** The messages that select tone n of a group on a part (the bank select goes on after program 127). */
export const selectTone = (g, n, part) => [[0xb0 | part, 0, g.msb + (n > 127 ? 1 : 0)], [0xb0 | part, 32, 0], [0xc0 | part, n & 127]];
/** The place of a user tone, by its number in the memory: {group, n} or null. */
export function toneAt(number) { const g = GROUPS.find((x) => number >= x.first && number < x.first + x.user[1]); return g ? { group: g, n: g.user[0] + number - g.first } : null; }

/** Image byte 0-1 of a tone: the tone it starts from, 0 = the one the zone has now. Not a setting of the unit: it is selected by bank and program. */
export const BASE = { offset: 0, size: 2, littleEndian: true };
export const baseOf = (d) => { const v = readParam(d, BASE); return v ? { group: GROUPS[(v - 1) >> 8], n: (v - 1) & 255 } : null; };
export const setBase = (d, group, n) => { writeParam(d, { ...BASE, min: 0, max: 65535 }, group ? 1 + (GROUPS.indexOf(group) << 8) + n : 0); return d; };
export function baseChoices(kind, ctx) {
  const out = [[0, 'The tone the zone has now']];
  for (const g of GROUPS) {
    if (g.kind !== kind) continue;
    const i = GROUPS.indexOf(g), v = (n) => 1 + (i << 8) + n;
    D.TONES[g.msb].forEach((name, n) => out.push([v(n), `${placeName(g, n)} ${name}`]));
    for (let n = g.user[0]; n < g.user[0] + g.user[1]; n++) { const name = ctx?.names?.[kind]?.get?.(`${100 + i}:${n - g.user[0]}`); out.push([v(n), `${placeName(g, n)}${name ? ` ${String(name).trim()}` : ''}`]); }
  }
  return out;
}

const T = CAT.tone, H = CAT.hex, N = CAT.drums;
const STAGES = ['Initial', 'Attack', 'Decay 1', 'Decay 2', 'Decay 3', 'Release 1', 'Release 2'], FOUR = ['Initial', 'Attack', 'Decay', 'Release'];
/** The stages of an envelope: levels, and the time or rate to each of them. Returns the parameters. */
function envelope(im, cat, levelAt, timeAt, names, group, x, { time, bitsL, bitsT, centreL, centreT, startL = () => 0, startT = 0, blocks = [] }) {
  const lines = names.map((n, i) => {
    const b = blocks.length ? [blocks[0], i] : [i];
    // the time to the first stage has a place in the unit too, but no meaning in the tutorial
    const t = im.add(cat, timeAt, bitsT, `${n} ${time}`, group, { ...x, blocks: b, centre: centreT, start: startT, lineStart: true, keepNext: true });
    const l = im.add(cat, levelAt, bitsL, `${n} level`, group, { ...x, blocks: b, centre: centreL, start: startL(i), ...(bitsL === 15 ? { min: -256, max: 255 } : {}) });
    return [t, l];
  });
  im.info[group] = { envelope: false };
  return lines;
}
const absolute = (lines, sustain, x = {}) => ({ envelope: { times: lines.slice(1).map((l) => l[0].key), levels: lines.slice(1).map((l) => l[1].key), start: lines[0][1].key, sustain, ...x } });
/** What every kind of tone has: its name, level, sends and effect. */
function common(im, kind, section) {
  im.add(0, 0, 14, 'Starts from', 'Tone', { at: { cat: T, blocks: [], offset: 0, size: 2, bits: 16 }, section, options: baseChoices(kind), relayout: true, isBase: true, dynamic: (_d, ctx) => ({ options: baseChoices(kind, ctx) }), help: 'A choice selects that tone on the zone and gives it the settings of this page' });
  im.params.at(-1).key = 'base';
  im.nameField = im.name(T, 0x00);
  im.add(T, 0x29, 7, 'Level', 'Tone', { section, start: 100 });
  if (kind === 'melody') im.add(T, 0x27, 3, 'Octave', 'Tone', { section, centre: 4, min: -2, max: 2 });
  if (kind !== 'drums') {
    im.add(T, 0x49, 4, 'Stretch tuning', 'Tone', { section, options: list('Off', 'Piano 1', 'Piano 2', 'Piano 3', 'Piano 4', 'Piano 5', 'E. Piano 1', 'E. Piano 2') });
    im.add(T, 0x26, 2, 'Release by velocity of', 'Tone', { section, options: list('Key off', 'Key on', 'Both') });
    im.add(T, 0x5e, 1, 'Portamento', 'Tone', { section, options: ONOFF }); im.add(T, 0x5d, 7, 'Portamento time', 'Tone', { section });
  }
  im.add(T, 0x4b, 1, 'Dynamic panning', 'Tone', { section, options: ONOFF, help: 'On: a new pan position moves the notes that sound already' });
  im.add(T, 0x4c, 1, 'Pan position', 'Tone', { section, options: list('Before the DSP effect', 'After the DSP effect'), start: 1 });
  im.add(T, 0x31, 7, 'Chorus send', 'Sends', { section }); im.add(T, 0x33, 7, 'Delay send', 'Sends', { section }); im.add(T, 0x32, 7, 'Reverb send', 'Sends', { section, start: 40 });
  dsp(im, section === undefined ? undefined : 'effect');
}
/** LFO settings: pitch, then filter and amp. rel: a melody tone's are changes of the tone's own (64 = none). */
function lfo(im, cat, at, rel, section) {
  const c = rel ? { centre: 64 } : {}, m = { centre: 64 }, depth = rel ? [7, { centre: 64 }] : [8, { centre: 128 }], waves = rel ? [...WAVES, [15, 'Of the tone']] : WAVES;
  const add = (o, bits, label, group, x) => im.add(cat, at + o, bits, label, group, { section, ...x });
  add(0, 4, 'Waveform', 'Pitch LFO', { options: waves, start: rel ? 15 : 0 }); add(1, 7, 'Rate', 'Pitch LFO', { ...c, start: rel ? 0 : 64 }); add(4, depth[0], 'Depth', 'Pitch LFO', depth[1]); add(2, 7, 'Delay', 'Pitch LFO', c); add(3, 7, 'Rise', 'Pitch LFO', c); add(5, 7, 'Modulation depth', 'Pitch LFO', { ...m, start: 8 }); add(6, 7, 'Pressure depth', 'Pitch LFO', { ...m, start: 8 });
  add(7, 4, 'Waveform', 'Filter and amp LFO', { options: waves, start: rel ? 15 : 0 }); add(8, 7, 'Rate', 'Filter and amp LFO', { ...c, start: rel ? 0 : 64 });
  for (const [o, g] of [[9, 'Filter LFO'], [14, 'Amp LFO']]) { add(o + 2, depth[0], 'Depth', g, depth[1]); add(o, 7, 'Delay', g, c); add(o + 1, 7, 'Rise', g, c); add(o + 3, 7, 'Modulation depth', g, m); add(o + 4, 7, 'Pressure depth', g, m); }
}

function melodyImage() {
  const im = new Image(2);
  common(im, 'melody', 'tone');
  const x = { section: 'sound' }, rel = { time: 'rate', bitsL: 8, bitsT: 10, centreL: 128, centreT: 512 };
  im.add(T, 0x0c, 8, 'Cutoff', 'Filter', { ...x, centre: 128 }); im.add(T, 0x0d, 8, 'Resonance', 'Filter', { ...x, centre: 128 }); im.add(T, 0x04, 7, 'Velocity sense', 'Filter', { ...x, centre: 64, start: 63 }); im.add(T, 0x0e, 7, 'Envelope depth', 'Filter', { ...x, start: 127 });
  im.add(T, 0x05, 7, 'Velocity sense', 'Amp', { ...x, centre: 64, start: 63 });
  envelope(im, T, 0x06, 0x07, FOUR, 'Pitch envelope', x, rel); envelope(im, T, 0x0f, 0x10, STAGES, 'Filter envelope', x, rel); envelope(im, T, 0x11, 0x12, STAGES, 'Amp envelope', x, rel);
  lfo(im, T, 0x34, true, 'lfo');
  return im;
}

export const LAYERS = 6;
const FILTERS = [[3, 'LPF1 (6 dB)'], [4, 'LPF2 (12 dB)'], [0, 'LPF3 (12 dB, resonance)'], [2, 'BPF (6 dB)'], [1, 'HPF (12 dB)']];
/** Hex Layer waves: 0-418 have names in the tutorial, the MIDI document goes to 439. */
const WAVE_LIST = range(440, (i) => [i, `${three(i)}${D.WAVES[i] ? ` ${D.WAVES[i]}` : ''}`]);
const fine = { format: (v) => `${plus(Math.round((v * 1000) / 512) / 10)} cents`, parse: (t) => { const n = Number.parseFloat(t); return Number.isFinite(n) ? Math.round((n * 512) / 100) : null; } };
function hexImage() {
  const im = new Image(2);
  common(im, 'hex', 'tone');
  im.add(H, 0x2b, 7, 'Volume of all layers', 'Layers together', { section: 'tone', start: 100 }); im.add(H, 0x2c, 5, 'Detune', 'Layers together', { section: 'tone', help: '31: a semitone between layer 1 and layer 6' });
  const lock = im.run(H, 0x2d, 1, [], 3); for (let i = 0; i < 3; i++) im.add(H, 0x2d, 1, `Same pitch, layers ${2 * i + 1} and ${2 * i + 2}`, 'Layers together', { at: lock, index: i, section: 'tone', options: ONOFF });
  for (let b = 0; b < LAYERS; b++) {
    const x = { section: `l${b}`, blocks: [b] }, g = (t) => `Layer ${b + 1}: ${t}`, note = { options: KEYS, control: 'list' };
    im.add(H, 0x00, 1, 'On', g('Wave'), { ...x, options: ONOFF, start: b ? 0 : 1 }); im.add(H, 0x02, 16, 'Wave', g('Wave'), { ...x, options: WAVE_LIST });
    im.add(H, 0x03, 1, 'Starts at', g('Wave'), { ...x, options: list('Key on', 'Key off') });
    im.add(H, 0x04, 7, 'Lowest key', g('Wave'), { ...x, ...note }); im.add(H, 0x05, 7, 'Highest key', g('Wave'), { ...x, ...note, start: 127 }); im.add(H, 0x06, 7, 'Lowest velocity', g('Wave'), { ...x, input: 'number' }); im.add(H, 0x07, 7, 'Highest velocity', g('Wave'), { ...x, input: 'number', start: 127 });
    im.add(H, 0x11, 3, 'Octave', g('Pitch'), { ...x, centre: 4, min: -2, max: 2 }); im.add(H, 0x0f, 7, 'Coarse tune', g('Pitch'), { ...x, centre: 64 }); im.add(H, 0x10, 16, 'Fine tune', g('Pitch'), { ...x, signed: true, min: -256, max: 255, ...fine });
    im.add(H, 0x12, 8, 'Key follow', g('Pitch'), { ...x, centre: 128, start: 64 }); im.add(H, 0x13, 7, 'Key follow base', g('Pitch'), { ...x, ...note, start: 60 }); im.add(H, 0x16, 5, 'Split shift', g('Pitch'), { ...x, centre: 12, min: -12, max: 12, help: 'Plays the wave of the key this many semitones away, at the pitch of the key played' });
    im.add(H, 0x17, 3, 'Type', g('Filter'), { ...x, options: FILTERS }); im.add(H, 0x18, 7, 'Cutoff', g('Filter'), { ...x, start: 127 }); im.add(H, 0x19, 7, 'Resonance', g('Filter'), x); im.add(H, 0x1a, 7, 'Velocity sense', g('Filter'), { ...x, centre: 64, start: 0 }); im.add(H, 0x1d, 7, 'Envelope depth', g('Filter'), { ...x, start: 0 });
    im.add(H, 0x20, 7, 'Volume', g('Amp'), { ...x, start: 100 }); im.add(H, 0x21, 7, 'Pan', g('Amp'), { ...x, centre: 64 }); im.add(H, 0x22, 7, 'Velocity sense', g('Amp'), { ...x, centre: 64, start: 63 });
    for (const [t, l, h] of [['Filter', 0x1b, 0x27], ['Amp', 0x23, 0x29]]) { im.add(H, l, 8, 'Low key follow', g(t), { ...x, centre: 128, lineStart: true, keepNext: true }); im.add(H, l + 1, 7, 'Below key', g(t), { ...x, ...note, start: 60 }); im.add(H, h, 8, 'High key follow', g(t), { ...x, centre: 128, lineStart: true, keepNext: true }); im.add(H, h + 1, 7, 'Above key', g(t), { ...x, ...note, start: 60 }); }
    im.add(H, 0x08, 1, 'DSP', g('Sends'), { ...x, options: ONOFF, start: 1 }); im.add(H, 0x0a, 7, 'Chorus send', g('Sends'), { ...x, start: 127 }); im.add(H, 0x0b, 7, 'Delay send', g('Sends'), { ...x, start: 127 }); im.add(H, 0x09, 7, 'Reverb send', g('Sends'), { ...x, start: 127 });
    im.info[g('Sends')] = { note: 'The tone\'s own sends multiply these.' };
    const full = (i) => (i && i < 5 ? 127 : 0), abs = { time: 'time', bitsL: 7, bitsT: 7, blocks: [b] }, sx = { section: x.section };
    const p = envelope(im, H, 0x14, 0x15, FOUR, g('Pitch envelope'), sx, { ...abs, bitsL: 15, centreL: 256 }); im.info[g('Pitch envelope')] = absolute(p, 1, { bipolar: true, level: (v) => (v + 256) / 511 });
    for (const [t, l] of [['Filter', 0x1e], ['Amp', 0x25]]) im.info[g(`${t} envelope`)] = absolute(envelope(im, H, l, l + 1, STAGES, g(`${t} envelope`), sx, { ...abs, startL: full, startT: 0 }), 3);
  }
  lfo(im, H, 0x2e, false, 'lfo');
  return im;
}

const INST = D.INSTRUMENTS.map((l, i) => [i, `${three(i)} ${l}`]);
/** The columns of the key table, with the parameter each one shows. */
export const DRUM_COLUMNS = [
  ['inst', 'Instrument', 0x0d, 14, { options: INST }], ['group', 'Group', 0x00, 7, { options: [[0, 'Off'], ...range(15, (i) => [i + 1, String(i + 1)])] }, 'One key of a group sounds at a time'], ['off', 'Note off', 0x02, 1, { options: ONOFF }, 'On: the sound ends when the key is released'],
  ['vol', 'Volume', 0x07, 8, { start: 128 }], ['pan', 'Pan', 0x08, 7, { centre: 64 }], ['coarse', 'Coarse tune', null], ['fine', 'Fine tune', null],
  ['cut', 'Cutoff', 0x04, 8, { centre: 128 }], ['res', 'Resonance', 0x05, 8, { centre: 128 }], ['dsp', 'DSP', 0x0c, 1, { options: ONOFF, start: 1 }], ['cho', 'Chorus', 0x09, 7, {}], ['del', 'Delay', 0x0b, 7, {}], ['rev', 'Reverb', 0x0a, 7, { start: 40 }],
  ...[['Amp', 'a', 0x15], ['Filter', 'f', 0x10]].flatMap(([t, k, at]) => ['initial level', 'attack time', 'attack level', 'decay time', 'decay level'].map((n, i) => [`${k}${i}`, `${t} ${n}`, at + i, 8, { centre: 128 }])),
  ['fd', 'Filter envelope depth', 0x06, 7, { start: 127 }],
  ...FOUR.flatMap((n, i) => [[`pt${i}`, `Pitch ${n.toLowerCase()} rate`, 0x0f, 10, { centre: 512, step: i }], [`pl${i}`, `Pitch ${n.toLowerCase()} level`, 0x0e, 8, { centre: 128, step: i }]]),
].map(([key, label, param, bits, x, help]) => ({ key, label, param, bits, x, help }));
// our own starting kit: the usual General MIDI places
const KIT = { 35: 2, 36: 1, 37: 81, 38: 39, 39: 89, 40: 40, 41: 101, 42: 132, 43: 100, 44: 133, 45: 99, 46: 134, 47: 98, 48: 97, 49: 156, 50: 96, 51: 168, 53: 170, 54: 189, 55: 160, 56: 196, 57: 157, 59: 169, 60: 199, 61: 200, 62: 203, 63: 204, 64: 205, 65: 209, 66: 210, 69: 213, 70: 215, 75: 222 };
function drumImage() {
  const im = new Image(2);
  common(im, 'drums', 'tone');
  im.keys = range(128, () => ({}));
  for (let n = 0; n < 128; n++) {
    const group = 'Keys', on = (key, label) => ({ section: 'keys', label: `${noteName(n)} ${label}` });
    for (const c of DRUM_COLUMNS) {
      let p;
      if (c.key === 'coarse') {
        const at = im.run(N, 0x03, 16, [n]), x = (d) => { const v = stored(d, at); return v > 32767 ? v - 65536 : v; }, semi = (d) => clamp(Math.round(x(d) / 512), -24, 24), rest = (d) => clamp(x(d) - 512 * semi(d), -256, 255), write = (d, s, f) => { put(d, at, 0, (512 * s + f + 65536) % 65536); };
        p = im.add(N, 0x03, 16, on('', c.label).label, group, { at, section: 'keys', min: -24, max: 24, format: plus, get: semi, set: (d, v) => write(d, v, rest(d)) });
        const q = im.add(N, 0x03, 16, `${noteName(n)} Fine tune`, group, { at, section: 'keys', min: -256, max: 255, ...fine, get: rest, set: (d, v) => write(d, semi(d), v) }); q.key = `n${n}fine`; im.keys[n].fine = q;
      } else if (c.key === 'fine') continue;
      else { const { step, ...x } = c.x; p = im.add(N, c.param, c.bits, on('', c.label).label, group, { ...x, blocks: step === undefined ? [n] : [n, step], section: 'keys', ...(c.key === 'inst' ? { start: KIT[n] ?? 0 } : {}) }); }
      p.key = `n${n}${c.key}`; im.keys[n][c.key] = p;
    }
  }
  return im;
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const TONES = { melody: melodyImage(), hex: hexImage(), drums: drumImage() };
export const drumOf = (d, n) => D.INSTRUMENTS[readParam(d, TONES.drums.keys[n].inst)] ?? '';

// ---------------------------------------------------------------- stage setups
const S = CAT.stage;
export const PARTS = range(16, (i) => (i < 4 ? `Zone ${i + 1}` : `Part ${i + 1}`));
const TARGET = { min: 0, max: 185, input: 'number', help: 'The number of the target. The document has no list of them: set it on the unit and read it here' };
function stageImage() {
  const im = new Image();
  im.nameField = im.name(S, 0xf2);
  for (let i = 0; i < 16; i++) {
    const x = { section: `p${i}`, blocks: [i] }, zone = i < 4, add = (param, bits, label, group, y) => im.add(S, param, bits, label, group, { ...x, ...y });
    add(0xe1, 14, 'Tone number', 'Sound', { input: 'number', help: 'The unit\'s own number of the tone. Its numbering is not in the document: select tones on the tone pages', isTone: true });
    add(0xe0, 1, 'Part on', 'Sound', { options: ONOFF, start: 1 }); add(0xe7, 7, 'Volume', 'Sound', { start: 100 }); add(0xe9, 7, 'Pan', 'Sound', { centre: 64 });
    add(0xe3, 7, 'Coarse tune', 'Sound', { centre: 64, min: -24, max: 24 }); add(0xe2, 10, 'Fine tune', 'Sound', { centre: 512, ...fine }); add(0xed, 7, 'Bend range', 'Sound', { min: 0, max: 24, start: 2 });
    add(0xea, 7, 'Chorus send', 'Sends', {}); add(0xec, 7, 'Delay send', 'Sends', {}); add(0xeb, 7, 'Reverb send', 'Sends', { start: 40 });
    if (zone) { add(0xe5, 1, 'Resonance', 'Sends', { options: ONOFF, start: 1 }); add(0xe6, 7, 'Resonance return', 'Sends', { start: 64 }); add(0xee, 1, 'DSP bypass', 'Sends', { options: ONOFF }); }
    if (zone) {
      const k = 'Keyboard zone', key = { options: KEYS, control: 'list' };
      add(0x112, 1, 'Zone on', k, { options: ONOFF, start: i ? 0 : 1 }); add(0x113, 7, 'Lowest key', k, key); add(0x114, 7, 'Highest key', k, { ...key, start: 127 }); add(0x115, 7, 'Lowest velocity', k, { input: 'number' }); add(0x116, 7, 'Highest velocity', k, { input: 'number', start: 127 });
      add(0x119, 7, 'Octave', k, { centre: 64, min: -2, max: 2 }); add(0x11a, 7, 'Transpose', k, { centre: 64, min: -12, max: 12 }); add(0x118, 7, 'Bend up', k, { min: 0, max: 24, start: 2 }); add(0x117, 7, 'Bend down', k, { min: 0, max: 24, start: 2 }); add(0x258, 4, 'Damper noise volume', k, { start: 8 });
      ['Knob 1', 'Knob 2', 'Knob 3', 'Knob 4', 'Slider 1', 'Slider 2', 'Slider 3', 'Slider 4', 'Slider 5', 'Slider 6', 'Pedal 1', 'Pedal 2', 'Bender', 'Wheel'].forEach((l, n) => add(0x11b + n, 1, l, 'Controllers of this zone', { options: ONOFF, start: 1 }));
      const a = 'Arpeggio'; add(0x129, 1, 'Arpeggio', a, { options: ONOFF, start: 1 }); add(0x12a, 1, 'Phrase', a, { options: ONOFF, start: 1 }); add(0x12f, 1, 'Plays', a, { options: list('Arpeggio', 'Phrase') });
      add(0x131, 8, 'Arpeggio type', a, { options: range(200, (n) => [n, n < 100 ? `P${three(n)} ${D.ARPEGGIOS[n]}` : `U${n}`]) }); add(0x132, 10, 'Phrase number', a, { min: 0, max: 999, input: 'number', format: (v) => `U${three(v)}` }); add(0x130, 8, 'Original key', a, { options: [...KEYS, [128, 'Fixed']], start: 60, help: 'The key that plays the phrase as recorded. Fixed: every key does' }); add(0x139, 32, 'Hold', a, { options: list('Off', 'On', 'Hold') });
    }
    const m = 'Sent to other instruments';
    add(0x13c, 7, 'Send channel', m, { options: range(16, (c) => [c, String(c + 1)]), start: i }); add(0x13e, 1, 'Own sound', m, { options: ONOFF, start: 1 }); add(0x13f, 1, 'MIDI Out', m, { options: ONOFF, start: 1 }); add(0x140, 1, 'USB Out', m, { options: ONOFF, start: 1 });
    if (zone) { add(0x12b, 2, 'Sends', m, { options: list('Nothing', 'Program', 'Program and bank') }); add(0x12e, 7, 'Program', m, { options: range(128, (v) => [v, String(v + 1)]) }); add(0x12c, 7, 'Bank MSB', m, { input: 'number' }); add(0x12d, 7, 'Bank LSB', m, { input: 'number' }); }
  }
  const ctl = (group, from, blocks, off = [0, 2, 3, 4, 5, 6]) => {
    for (let t = 0; t < 2; t++) {
      const x = { section: 'ctl', blocks: blocks === null ? [t] : [blocks, t] }, n = ` ${t + 1}`, a = (i, bits, label, y) => im.add(S, from + off[i], bits, `${label}${n}`, group, { ...x, ...y });
      a(0, 8, 'Target', { ...TARGET, lineStart: true }); a(1, 7, 'Lowest value', { input: 'number' }); a(2, 7, 'Highest value', { input: 'number', start: 127 }); a(3, 7, 'RPN / NRPN MSB', { input: 'number', lineStart: true }); a(4, 7, 'RPN / NRPN LSB', { input: 'number' }); a(5, 1, 'Data byte', { options: list('MSB', 'LSB') });
    }
  };
  for (let i = 0; i < 4; i++) ctl(`Knob ${i + 1}`, 0xf4, i);
  for (let i = 0; i < 6; i++) ctl(`Slider ${i + 1}`, 0xfd, i);
  ctl('Modulation wheel', 0x106, null);
  for (let i = 0; i < 2; i++) { ctl(`Pedal ${i + 1}`, 0x145, i); const x = { section: 'ctl', blocks: [i], start: 127 }, g = `Pedal ${i + 1}`; im.add(S, 0x142, 7, 'On rate', g, { ...x, lineStart: true }); im.add(S, 0x144, 7, 'Off rate', g, x); for (let t = 0; t < 2; t++) im.add(S, 0x14c, 1, `Pedal mode ${t + 1}`, g, { section: 'ctl', blocks: [i, t], options: list('Momentary', 'Toggle') }); }
  const fx = (param, bits, label, group, y) => im.add(S, param, bits, label, group, { section: 'fx', ...y });
  [[0x50, 'Type', { options: list('Light chorus', 'Chorus', 'FB chorus', 'Flanger'), start: 1 }], [0x51, 'Rate', { start: 3 }], [0x52, 'Depth', { start: 19 }], [0x53, 'Feedback', { start: 8 }], [0x54, 'Tone', { start: 79 }], [0x56, 'Delay time', { start: 117 }], [0x06, 'To delay', {}], [0x07, 'To reverb', {}], [0x05, 'Return', { start: 64 }]].forEach(([p, l, y]) => fx(p, 7, l, 'Chorus', y));
  [[0x60, 'Time', { start: 58 }], [0x69, 'Tempo sync', { options: list('Off', '1/4', '1/3', '3/8', '1/2', '2/3', '3/4', '1', '4/3', '3/2', '2') }], [0x67, 'Feedback', { start: 32 }], [0x68, 'High damp', { start: 127 }], [0x62, 'Ratio left', { start: 5 }], [0x61, 'Ratio centre', { start: 127 }], [0x63, 'Ratio right', { start: 5 }], [0x65, 'Level left', {}], [0x64, 'Level centre', { start: 127 }], [0x66, 'Level right', {}], [0x09, 'To reverb', {}], [0x0a, 'Return', { start: 64 }]].forEach(([p, l, y]) => fx(p, 7, l, 'Delay', y));
  [[0x80, 'Type', { options: list('Room', 'Hall 1', 'Hall 2', 'Plate'), start: 2 }], [0x81, 'Time', { start: 64 }], [0x82, 'Early reflection', { start: 64 }], [0x83, 'High damp', { start: 103 }], [0x84, 'Tone', { start: 101 }], [0x08, 'Return', { start: 64 }]].forEach(([p, l, y]) => fx(p, 7, l, 'Reverb', y));
  fx(0xc5, 4, 'String resonance', 'Resonance', { start: 15 }); fx(0xc6, 4, 'Damper resonance', 'Resonance', { start: 15 }); fx(0xc7, 1, 'Damper noise', 'Resonance', { options: ONOFF, start: 1 });
  [[0xc0, 'Threshold', 4], [0xc1, 'Ratio', 0], [0xc2, 'Level', 53], [0xc3, 'Attack', 0], [0xc4, 'Release', 127]].forEach(([p, l, v]) => fx(p, 7, l, 'Master compressor', { start: v })); fx(0x0b, 1, 'Place', 'Master compressor', { options: list('Before the equalizer', 'After the equalizer'), start: 1 });
  const db = { centre: 12, min: -12, max: 12 };
  const eq = [['Low', low, 0, 'lowshelf'], ['Mid 1', mid, 0, 'peak'], ['Mid 2', mid, 4, 'peak'], ['High', high, 2, 'highshelf']].map(([l, options, start, type], i) => ({ type, freq: fx(0xa0 + 2 * i, 7, `${l} frequency`, 'Master equalizer', { options, start, lineStart: true }).key, gain: fx(0xa1 + 2 * i, 7, `${l} gain`, 'Master equalizer', db).key, label: l }));
  im.info['Master equalizer'] = { eq: { bands: eq, range: 12 }, note: 'The gain steps are close to dB, not exact.' };
  fx(0xa8, 7, 'Input level', 'Master equalizer', { start: 74, lineStart: true }); fx(0xa9, 7, 'Output level', 'Master equalizer', { start: 127 });
  const c = (param, bits, label, group, y) => im.add(S, param, bits, label, group, { section: 'common', ...y });
  c(0x03, 7, 'Volume', 'Master', { start: 127 }); c(0x04, 7, 'Pan', 'Master', { centre: 64 }); c(0x02, 7, 'Coarse tune', 'Master', { centre: 64, min: -24, max: 24 }); c(0x01, 10, 'Fine tune', 'Master', { centre: 512, ...fine });
  c(0x10f, 8, 'Tempo', 'Performance', { min: 20, max: 255, start: 120 }); c(0x110, 32, 'Phrase', 'Performance', { min: 0, max: 999, input: 'number', format: (v) => `U${three(v)}` }); c(0x111, 4, 'Hammer response', 'Performance', { options: range(8, (v) => [v, v === 0 ? '0 (fast)' : v === 7 ? '7 (slow)' : String(v)]), start: 2 });
  return im;
}
export const STAGE = stageImage();

// ---------------------------------------------------------------- system settings
const TEMPER = list('Equal', 'Pure major', 'Pure minor', 'Pythagorean', 'Kirnberger 3', 'Werckmeister', 'Mean-tone', 'Rast', 'Bayati', 'Hijaz', 'Saba', 'Dashti', 'Chahargah', 'Segah', 'Gurjari Todi', 'Chandrakauns', 'Charukeshi');
function setupImage() {
  const im = new Image(), U = CAT.setup, add = (param, bits, label, group, y) => im.add(U, param, bits, label, group, y);
  const bits = (param, size, names, group, start, y) => { const at = im.run(U, param, size); names.forEach((l, i) => { const p = add(param, size, l, group, { at, options: ONOFF, get: (d) => (stored(d, at) >> i) & 1, set: (d, v) => { put(d, at, 0, (stored(d, at) & ~(1 << i)) | (v << i)); }, start: (start >> i) & 1, ...y }); p.key += `_b${i}`; }); };
  add(0x03, 10, 'Tuning', 'Tuning', { centre: 512, min: -245, max: 259, format: (v) => `${(440 + v / 10).toFixed(1)} Hz`, parse: (t) => { const f = Number.parseFloat(t); return f > 0 ? Math.round((f - 440) * 10) : null; } });
  add(0x04, 7, 'Coarse tune', 'Tuning', { centre: 64, min: -24, max: 24 }); add(0x09, 7, 'Transpose', 'Tuning', { centre: 64, min: -12, max: 12 }); add(0x0a, 7, 'Octave', 'Tuning', { centre: 64, min: -3, max: 3 });
  add(0x43, 5, 'Temperament', 'Tuning', { options: TEMPER }); add(0x44, 4, 'Base note', 'Tuning', { options: list('C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B') });
  add(0x40, 2, 'Touch', 'Keyboard', { options: list('Off', 'Light', 'Normal', 'Heavy'), start: 2 }); add(0x41, 7, 'Velocity with touch off', 'Keyboard', { min: 1, max: 127, start: 100 });
  add(0x0b, 7, 'External input', 'Volume', { start: 100 }); add(0x49, 7, 'Audio player', 'Volume', { start: 127 });
  add(0x4a, 1, 'System effects bypass', 'Effects', { options: ONOFF }); add(0x4b, 1, 'Master effects bypass', 'Effects', { options: ONOFF });
  add(0x35, 7, 'Basic channel', 'MIDI', { options: range(16, (c) => [c, String(c + 1)]) }); add(0x34, 7, 'Device ID', 'MIDI', { options: [[127, 'All'], ...range(16, (c) => [c, String(c + 1)])], start: 127 });
  add(0x0d, 1, 'Local control', 'MIDI', { options: ONOFF, start: 1 }); add(0x2b, 4, 'MIDI Out sends', 'MIDI', { options: list('Keyboard', 'MIDI In (Thru)', 'USB') }); add(0x2c, 4, 'USB Out sends', 'MIDI', { options: list('Keyboard', 'MIDI In (Thru)') });
  add(0x2d, 1, 'MIDI In', 'MIDI', { options: ONOFF, start: 1, help: 'Off: the unit no longer hears this editor on its MIDI sockets' }); add(0x2e, 1, 'USB In', 'MIDI', { options: ONOFF, start: 1, help: 'Off: the unit no longer hears this editor over USB' });
  add(0x2f, 4, 'Clock', 'MIDI', { options: list('Off', 'Master', 'Slave') }); add(0x30, 1, 'Stage setups change by', 'MIDI', { options: list('Bank and program', 'NRPN') }); add(0x42, 1, 'High resolution velocity', 'MIDI', { options: ONOFF, start: 1 });
  bits(0x48, 8, ['Control changes', 'Program changes', 'Channel pressure', 'Pitch bend'], 'Received', 0); im.info.Received = { note: 'Flags of the MIDI document. The unit has no page for them.' };
  bits(0x01, 16, ['Tempo', 'Arpeggio', 'Reverb', 'Chorus', 'Delay', 'Compressor', 'Equalizer', 'Pedal 1', 'Pedal 2', 'Phrase', 'Hammer response'], 'Stage setup filter', 0x20); im.info['Stage setup filter'] = { note: 'On: a stage setup leaves this as it is.' };
  add(0x3a, 1, 'New wave sets the layer', 'Editing', { options: ONOFF, start: 1, help: 'The unit\'s "Init By Wave": a new wave of a Hex Layer brings its own envelopes' }); add(0x45, 1, 'Phrase guide', 'Editing', { options: ONOFF, start: 1 }); add(0x46, 2, 'Phrase count-in', 'Editing', { options: list('Off', '1 measure', '2 measures') }); add(0x47, 1, 'High resolution recording', 'Editing', { options: ONOFF });
  add(0x10, 7, 'Contrast', 'Unit', { min: 1, max: 17, start: 9 }); add(0x12, 1, 'Auto power off', 'Unit', { options: ONOFF, start: 1 });
  return im;
}
export const SETUP = setupImage();
export { put as putAt };
