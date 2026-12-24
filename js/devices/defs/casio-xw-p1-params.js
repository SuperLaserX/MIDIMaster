// Casio XW-P1, OS 1.11: the parameters of performances, tones, effects and settings. Places and ranges come from LAYOUT
// (casio-xw-p1-data.js); names, order and texts are those of the unit's own pages. docs/devices/casio-xw-p1.md

import { byteName } from '../generic/namefield.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { noteName } from '../../core/ui/stepgrid.js';
import { CAT, SIZE } from './casio-xw-p1-codec.js';
import * as D from './casio-xw-p1-data.js';

const two = (v) => String(v).padStart(2, '0');
const three = (v) => String(v).padStart(3, '0');
const plus = (v) => `${v > 0 ? '+' : ''}${v}`;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const list = (...names) => names.map((l, i) => [i, l]);
const ONOFF = list('Off', 'On');
export const KEYS = range(128, (v) => [v, noteName(v)]);
export const WAVES_LFO = list('Sine', 'Triangle', 'Saw up', 'Saw down', 'Pulse 1:3', 'Pulse 2:2', 'Pulse 3:1');
const CLOCK = list('Off', '1/4', '1/3', '1/2', '2/3', '1', '3/2', '2', '3', '4', '1/4 up', '1/3 up', '1/2 up', '2/3 up', '1 up', '3/2 up', '2 up', '3 up', '4 up');

// ---------------------------------------------------------------- places
const LAY = Object.fromEntries(Object.entries(D.LAYOUT).map(([c, l]) => [c, new Map(l.map((x) => [x[0], x]))]));
/** Where parameter `param` of a category is: a memmap place, with the address its own message has (at). */
export function field(cat, param, { block = 0, index = 0, base = 0 } = {}) {
  const [, start, width, min, max, , istride = 0, , bstride = 0] = LAY[cat].get(param);
  const bit = start + index * istride + block * bstride;
  return { offset: base + (bit >> 3), size: Math.ceil(((bit & 7) + width) / 8), littleEndian: true, shift: bit & 7, bits: width, min, max, at: { cat, param, blocks: block ? [block] : [], index } };
}
/** The number stored at a field, as its message carries it. */
export const stored = (d, f) => readParam(d, { offset: f.offset, size: f.size, littleEndian: true, shift: f.shift, bits: f.bits });
export const put = (d, f, v) => writeParam(d, { offset: f.offset, size: f.size, littleEndian: true, shift: f.shift, bits: f.bits, min: 0, max: 2 ** f.bits - 1 }, v);

/** A parameter. x: block, index, base, section, centre (the stored value shown as 0), options, step helpers... */
export function P(cat, param, label, group, x = {}) {
  const { block, index, base, centre, ...rest } = x;
  const f = field(cat, param, { block, index, base });
  const p = { key: `${cat.toString(16).padStart(2, '0')}${param.toString(16).padStart(2, '0')}_${block ?? 0}_${index ?? 0}`, label, group, ...f, fields: [f], ...rest };
  if (centre !== undefined) { p.bias = centre; p.min = f.min - centre; p.max = f.max - centre; p.format ??= plus; }
  if (p.options) { delete p.min; delete p.max; }
  return p;
}
const onOff = (cat, param, label, group, x) => P(cat, param, label, group, { options: ONOFF, ...x });
const key = (cat, param, label, group, x) => P(cat, param, label, group, { options: KEYS, control: 'list', ...x });
/** The two ends of a range. The unit keeps the lower one below the higher: a value past the other end stops beside it. */
const ends = (low, high) => {
  const l = low.fields[0], h = high.fields[0], list = low.options ? { relayout: true } : {};
  return [{ ...low, ...list, get: (d) => stored(d, l), set: (d, v) => { put(d, l, Math.max(0, Math.min(v, stored(d, h) - 1))); } },
    { ...high, ...list, get: (d) => stored(d, h), set: (d, v) => { put(d, h, Math.min(127, Math.max(v, stored(d, l) + 1))); } }];
};
export const textField = (offset, length) => ({ ...byteName({ at: offset, length, pad: 32 }), help: `${length} characters: letters, digits and signs` });

// ---------------------------------------------------------------- effects
const TYPE = new Map([...D.DSP_TYPES, ...D.SOLO_DSP_TYPES].map((t) => [t[0], t]));
export const effectType = (n) => TYPE.get(n) ?? null;
const nearest = (l, v) => l.reduce((a, b) => (Math.abs(b[0] - v) < Math.abs(a[0] - v) ? b : a))[0];
/** The type and the eight values of an effect; cat / typeParam / valueParam: where they are. */
function effect(cat, typeParam, valueParam, base, group, types, x = {}) {
  const type = field(cat, typeParam, { base });
  const values = range(8, (i) => field(cat, valueParam, { index: i, base }));
  const setType = (d, v) => {
    if (stored(d, type) === v) return;
    put(d, type, v);
    (D.DSP_START[v] ?? []).forEach((n, i) => put(d, values[i], n)); // the unit puts these in when a type is chosen
  };
  return [
    P(cat, typeParam, 'Type', group, { base, options: types.map(([n, l]) => [n, l.replace(':', ' ')]), get: (d) => stored(d, type), set: setType, relayout: true, ...x }),
    ...values.map((f, i) => {
      const how = (d) => (TYPE.get(stored(d, type))?.[2] ?? []).find((v) => v[0] === i);
      return P(cat, valueParam, `Value ${i + 1}`, group, {
        base, index: i, ...x,
        get: (d) => { const v = stored(d, f), h = how(d); return Array.isArray(h?.[2]) ? nearest(h[2], v) : v; },
        set: (d, v) => { put(d, f, v); },
        dynamic: (d) => {
          const h = how(d);
          if (!h) return { hidden: true };
          return { label: h[1].replace('LFOWaveform', 'LFO waveform'), hidden: false, ...(Array.isArray(h[2]) ? { options: h[2] } : h[2] ? { options: undefined, format: (v) => plus(v + h[2]), parse: (t) => { const n = Number.parseInt(t, 10); return Number.isFinite(n) ? n - h[2] : null; } } : {}) };
        },
      });
    }),
  ];
}

// ---------------------------------------------------------------- tones
/** The kinds of tone. preset / user: [first tone number, first place on the panel, how many]; content: the first user content number. */
export const KINDS = [
  { key: 'solo', type: 5, cat: CAT.solo, label: 'Solo Synth', short: 'SOL', preset: [[0, 'SOL', 0, 100]], user: [[0, 'SOL', 0, 100]], contents: 101 },
  { key: 'hex', type: 4, cat: CAT.hex, label: 'Hex Layer', short: 'HEX', preset: [[100, 'HEX', 0, 50]], user: [[100, 'HEX', 0, 50]], contents: 51 },
  { key: 'organ', type: 3, cat: CAT.organ, label: 'Drawbar Organ', short: 'DRW', preset: [[150, 'DRW', 0, 50]], user: [[150, 'DRW', 0, 50]], contents: 52 },
  { key: 'pcm', type: 0, cat: CAT.pcm, label: 'PCM Melody', short: 'PCM', preset: [[200, 'PNO', 0, 80], [280, 'STR', 0, 100], [380, 'GTR', 0, 60], [440, 'SYN', 0, 100], [560, 'VAR', 20, 60]], user: [[200, 'PNO', 0, 20], [220, 'STR', 0, 20], [240, 'GTR', 0, 20], [260, 'SYN', 0, 20], [290, 'VAR', 10, 20]], contents: 451 },
  { key: 'drums', type: 2, cat: CAT.drums, label: 'Drum kit', short: 'VAR', preset: [[540, 'VAR', 0, 20]], user: [[280, 'VAR', 0, 10]], contents: 22 },
];
export const USER_TONES = 310, USER_FIRST = 629, PRESET_TONES = 620; // tone numbers: presets from 0, user tones from 629
const place = (runs, letter, n) => { const r = runs.find((x) => n >= x[0] && n < x[0] + x[3]); return r ? `${r[1]}:${letter}${two(r[2] + n - r[0])}` : null; };
export const kindOfUser = (n) => KINDS.find((k) => k.user.some((r) => n >= r[0] && n < r[0] + r[3]));
/** The content number a user tone has to point at. */
export function contentOf(n) {
  const k = kindOfUser(n); let before = 0;
  for (const r of k.user) { if (n < r[0] + r[3]) return k.contents + before + n - r[0]; before += r[3]; }
  return null;
}
export const userLabel = (n) => place(kindOfUser(n).user, 'U', n);
export const presetLabel = (n) => place(KINDS.flatMap((k) => k.preset), 'P', n);
export const toneLabel = (n) => (n < PRESET_TONES ? presetLabel(n) : n >= USER_FIRST && n < USER_FIRST + USER_TONES ? userLabel(n - USER_FIRST) : null);
/** Every tone a part can have, with the names read from the unit (ctx.names of the tone pages; bank: a run of `user`).
 * others: what every part but the first takes, PCM tones and drum kits. */
export function toneChoices(ctx, others = false) {
  const kinds = KINDS.filter((k) => !others || k.type === 0 || k.type === 2), out = [];
  for (let n = others ? 200 : 0; n < PRESET_TONES; n++) out.push([n, `${presetLabel(n)} ${D.TONE_NAMES[n]}`]);
  for (const k of kinds) k.user.forEach((r, b) => { for (let i = 0; i < r[3]; i++) { const name = ctx?.names?.[k.key]?.get?.(`${b}:${i}`); out.push([USER_FIRST + r[0] + i, `${userLabel(r[0] + i)}${name ? ` ${String(name).trim()}` : ''}`]); } });
  return out;
}

export const WRAP = SIZE[CAT.tone];
export const TONE_NAME = textField(5, 16);
export const EFFECT_NAME = textField(22, 16);
const T = CAT.tone;
export const WRAPPER = { type: field(T, 6), content: field(T, 2), effect: field(T, 0x0b) };
const SEND = field(T, 1);
const common = (group, solo, x = {}) => [
  P(T, 0x08, 'Volume', group, x), { ...P(T, 0x01, 'Reverb send', group, x), get: (d) => stored(d, SEND), set: (d, v) => { put(d, SEND, v); d[38] = v; } }, // the unit keeps it with the effect too
  P(T, 0x00, 'Chorus send', group, x), onOff(T, 0x04, 'DSP', group, x),
  ...effect(T, 0x0b, 0x0c, 0, 'Effect', solo ? D.SOLO_DSP_TYPES : D.DSP_TYPES, solo ? { section: 'effect' } : x),
];

const firsts = D.WAVE_RUNS.flatMap(([a, n]) => range(n, (i) => a + i));
const waves = (from, to) => range(to - from + 1, (i) => [from + i, `${three(i)} ${D.WAVE_NAMES[from + i - 1]}`]);
const SYNTH = waves(1, 311), NOISE = waves(312, 325), PCM = waves(326, 2483), HEXWAVES = waves(326, 1114);
/** A wave is stored three times over: its first number, its own number and which of a group it is. The unit fills in the others. */
function wave(cat, first, id, kindParam, label, group, options, x) {
  const a = field(cat, first, x), b = field(cat, id, x), k = kindParam === null ? null : field(cat, kindParam, x);
  return P(cat, id, label, group, { ...x, options, get: (d) => stored(d, b), set: (d, v) => { put(d, b, v); put(d, a, firsts[v - 1]); if (k) put(d, k, Number(D.WAVE_KIND[v - 1])); } });
}

const S = CAT.solo;
export const BLOCKS = ['Synth 1', 'Synth 2', 'PCM 1', 'PCM 2', 'External', 'Noise'];
const STAGES = ['Initial level', 'Attack time', 'Attack level', 'Decay time', 'Sustain level', 'Release time 1', 'Release level 1', 'Release time 2', 'Release level 2'];
const envelopeOf = (keys) => ({ start: keys[0], times: [keys[1], keys[3], keys[5], keys[7]], levels: [keys[2], keys[4], keys[6], keys[8]], sustain: 1 });
function soloParams() {
  const out = [], info = {}, base = WRAP;
  const stages = (from, group, x, centre) => {
    const l = STAGES.map((n, i) => P(S, from + i, n, group, { ...x, ...(centre && i % 2 === 0 ? { centre: 64 } : {}) }));
    info[group] = { envelope: envelopeOf(l.map((p) => p.key)) };
    out.push(...l);
  };
  BLOCKS.forEach((name, b) => {
    const x = { base, block: b, section: `b${b}` }, g = (t) => `${name}: ${t}`;
    out.push(onOff(S, 0x00, 'On', g('Oscillator'), x));
    if (b < 4 || b === 5) out.push(wave(S, 2, 3, 7, 'Wave', g('Oscillator'), b < 2 ? SYNTH : b < 4 ? PCM : NOISE, x));
    out.push(onOff(S, 0x06, 'Legato', g('Oscillator'), x));
    if (b < 5) {
      out.push(onOff(S, 0x04, 'Portamento', g('Oscillator'), x), P(S, 0x05, 'Portamento time', g('Oscillator'), x),
        P(S, 0x09, 'Pitch', g('Oscillator'), { ...x, ...pitch(S, 9, x), help: '128 steps are an octave' }),
        P(S, 0x0a, 'Detune', g('Oscillator'), { ...x, ...pairs(S, 0x0a, x, 512) }),
        P(S, 0x17, 'Key follow', g('Oscillator'), { ...x, centre: 128 }), key(S, 0x18, 'Key follow base', g('Oscillator'), x),
        ...[0, 1].map((i) => P(S, 0x08, `LFO ${i + 1} depth`, g('Oscillator'), { ...x, index: i, centre: 64 })));
      if (b < 2) {
        const w = field(S, 3, x), shown = { dynamic: (d) => ({ hidden: !(stored(d, w) >= 16 && stored(d, w) <= 18) }) }, y = { base, block: b, section: x.section };
        out.push(P(S, 0x3a, 'Pulse width', g('Oscillator'), { ...y, ...shown, help: 'For the PWM waves' }), ...[0, 1].map((i) => P(S, 0x3c, `PWM LFO ${i + 1} depth`, g('Oscillator'), { ...y, index: i, centre: 64, ...shown })));
      }
      if (b === 1) out.push(onOff(S, 0x3d, 'Sync to Synth 1', g('Oscillator'), { base, section: x.section }));
      if (b === 4) {
        const y = { base, section: x.section };
        out.push(P(S, 0x43, 'Mic / Inst level', g('Input'), y), key(S, 0x3e, 'Original key', g('Input'), y), P(S, 0x46, 'Pitch shift', g('Input'), { ...y, options: list('Off', '1', '2', '3') }), P(S, 0x47, 'Pitch shift mix', g('Input'), y),
          P(S, 0x44, 'Trigger threshold', g('Input'), y), P(S, 0x45, 'Trigger release', g('Input'), y),
          onOff(S, 0x3f, 'Triggers pitch envelope', g('Input'), y), onOff(S, 0x40, 'Triggers filter envelope', g('Input'), y), onOff(S, 0x41, 'Triggers amp envelope', g('Input'), y), onOff(S, 0x42, 'Triggers total filter envelope', g('Input'), y));
      }
      out.push(P(S, 0x15, 'Envelope depth', g('Pitch envelope'), { ...x, centre: 64 }), P(S, 0x14, 'Clock trigger', g('Pitch envelope'), { ...x, options: CLOCK }));
      stages(0x0b, g('Pitch envelope'), x, true);
    }
    out.push(P(S, 0x19, 'Cutoff', g('Filter'), x), P(S, 0x1a, 'Gain', g('Filter'), { ...x, options: list('Flat', '-3 dB', '-6 dB', '-12 dB', '-18 dB') }), P(S, 0x1b, 'Touch sense', g('Filter'), { ...x, centre: 64 }),
      P(S, 0x1c, 'Key follow', g('Filter'), { ...x, centre: 128 }), key(S, 0x1d, 'Key follow base', g('Filter'), x), ...[0, 1].map((i) => P(S, 0x1e, `LFO ${i + 1} depth`, g('Filter'), { ...x, index: i, centre: 64 })),
      P(S, 0x29, 'Envelope depth', g('Filter envelope'), { ...x, centre: 64 }), P(S, 0x28, 'Clock trigger', g('Filter envelope'), { ...x, options: CLOCK }));
    stages(0x1f, g('Filter envelope'), x);
    out.push(P(S, 0x2a, 'Volume', g('Amp'), x), P(S, 0x2c, 'Touch sense', g('Amp'), { ...x, centre: 64 }), P(S, 0x2d, 'Key follow', g('Amp'), { ...x, centre: 128 }), key(S, 0x2e, 'Key follow base', g('Amp'), x),
      ...[0, 1].map((i) => P(S, 0x2f, `LFO ${i + 1} depth`, g('Amp'), { ...x, index: i, centre: 64 })), P(S, 0x39, 'Clock trigger', g('Amp envelope'), { ...x, options: CLOCK }));
    stages(0x30, g('Amp envelope'), x);
  });
  const x = { base, section: 'total' };
  out.push(P(S, 0x48, 'Filter type', 'Total filter', { ...x, options: list('Low pass', 'Band pass', 'High pass') }), P(S, 0x49, 'Cutoff', 'Total filter', x), P(S, 0x4a, 'Resonance', 'Total filter', x), P(S, 0x4b, 'Touch sense', 'Total filter', { ...x, centre: 64 }),
    P(S, 0x4c, 'Key follow', 'Total filter', { ...x, centre: 128 }), key(S, 0x4d, 'Key follow base', 'Total filter', x), ...[0, 1].map((i) => P(S, 0x4e, `LFO ${i + 1} depth`, 'Total filter', { ...x, index: i, centre: 64 })),
    P(S, 0x59, 'Envelope depth', 'Total filter envelope', { ...x, centre: 64 }), onOff(S, 0x5a, 'Envelope retrigger', 'Total filter envelope', x), P(S, 0x58, 'Clock trigger', 'Total filter envelope', { ...x, options: CLOCK }));
  stages(0x4f, 'Total filter envelope', x);
  for (const b of [0, 1]) {
    const l = { base, block: b, section: 'lfo' }, g = `LFO ${b + 1}`;
    out.push(P(S, 0x5b, 'Waveform', g, { ...l, options: [...WAVES_LFO, [7, 'Random']] }), P(S, 0x5c, 'Sync', g, { ...l, options: [[0, 'Off'], [1, 'On'], [2, 'Tempo']] }), P(S, 0x5d, 'Rate', g, l), P(S, 0x5e, 'Depth', g, l), P(S, 0x5f, 'Delay', g, l), P(S, 0x60, 'Rise', g, l), P(S, 0x62, 'Modulation depth', g, l));
  }
  for (let b = 0; b < 8; b++) {
    const v = { base, block: b, section: 'ctl' }, g = `Controller ${b + 1}`, item = field(S, 0x64, v), where = field(S, 0x65, v);
    out.push(P(S, 0x63, 'Source', g, { ...v, options: D.SOURCES.map((t, i) => [i, sourceText(t)]) }),
      { ...P(S, 0x64, 'Destination', g, v), min: undefined, max: undefined, options: destinations(), control: 'list', fields: [where, item], get: (d) => 8 * stored(d, item) + stored(d, where), set: (d, n) => { put(d, item, n >> 3); put(d, where, n & 7); }, dynamic: (d) => ({ options: destinations(effectType(stored(d, WRAPPER.effect))) }) },
      P(S, 0x66, 'Depth', g, { ...v, centre: 128 }));
  }
  return { params: [...common('Tone', true, { section: 'tone' }), ...out], info };
}
const sourceText = (t) => { const m = /^CC(\d+):(.*)$/.exec(t); return m ? `CC ${Number(m[1])}${m[2] ? ` ${m[2]}` : ''}` : t; };
/** Every destination of a virtual controller: [8 x item + block, text]. */
const destCache = new Map();
function destinations(type) {
  const k = type?.[0] ?? 0;
  if (destCache.has(k)) return destCache.get(k);
  const out = [];
  for (let b = 0; b < 6; b++) D.DESTINATIONS.forEach(([group, name], i) => {
    if (i > 54 || (i <= 16 && b > 4) || (i >= 17 && i <= 19 && b > 1) || (i >= 20 && i <= 23 && b)) return;
    if (i >= 20 && i <= 23) return void (b === 0 && out.push([8 * i, `External: ${name}`]));
    out.push([8 * i + b, `${BLOCKS[b]}: ${i ? `${group} ${name}` : 'Portamento time'}`]);
  });
  D.ALL_ENVELOPE.forEach((n, i) => out.push([8 * (85 + i) + 6, `Synth 1 to PCM 2: ${n}`]));
  for (let i = 55; i <= 71; i++) out.push([8 * i, `Total filter: ${D.DESTINATIONS[i][1]}`]);
  for (const b of [0, 1]) for (let i = 72; i <= 76; i++) out.push([8 * i + b, `LFO ${b + 1}: ${D.DESTINATIONS[i][1]}`]);
  for (let i = 0; i < 8; i++) { const v = type?.[2].find((x) => x[0] === i); out.push([8 * (77 + i), v ? `Effect: ${v[1]}` : `Effect: value ${i + 1}`]); }
  destCache.set(k, out);
  return out;
}
// pitch: a signed word, 48 for each step the unit shows (-256 to +255); 128 steps are an octave
function pitch(cat, param, x) {
  const f = field(cat, param, x);
  return { min: -256, max: 255, format: plus, get: (d) => { const v = stored(d, f); return Math.max(-256, Math.min(255, Math.round((v > 32767 ? v - 65536 : v) / 48))); }, set: (d, v) => { put(d, f, (v >= 255 ? 12288 : v * 48) & 0xffff); } };
}
// two stored values for each step shown, from `zero`; signed: a 16-bit word around 0
function pairs(cat, param, x, zero) {
  const f = field(cat, param, x), wide = f.bits === 16;
  const at = (d) => { const v = stored(d, f); return Math.trunc(((wide && v > 32767 ? v - 65536 : v) - zero) / 2); };
  return { min: -256, max: 255, format: plus, get: (d) => Math.max(-256, Math.min(255, at(d))), set: (d, v) => { put(d, f, wide ? (v * 2) & 0xffff : zero + 2 * v); } };
}

function lfoCards(cat, at, name, x) {
  return [P(cat, at, 'Waveform', name, { ...x, options: WAVES_LFO }), P(cat, at + 1, 'Rate', name, x), P(cat, at + 2, 'Delay', name, x), P(cat, at + 3, 'Rise', name, x), P(cat, at + 4, 'Depth', name, { ...x, centre: 128 }), P(cat, at + 5, 'Modulation depth', name, x), P(cat, at + 6, 'Aftertouch depth', name, x)];
}
function hexParams() {
  const H = CAT.hex, base = WRAP, out = [];
  for (let b = 0; b < 6; b++) {
    const x = { base, block: b, section: `l${b}` }, g = `Layer ${b + 1}`, c = { ...x, centre: 128 };
    out.push(onOff(H, 0, 'On', g, x), wave(H, 1, 2, null, 'PCM wave', g, HEXWAVES, x), P(H, 0x0a, 'Volume', g, c), P(H, 0x03, 'Pan', g, { ...x, centre: 64 }),
      P(H, 0x04, 'Coarse tune', g, { ...x, centre: 64 }), P(H, 0x05, 'Fine tune', g, { ...x, ...pairs(H, 5, x, 0) }));
    if (b % 2) out.push(onOff(H, 0x14, `Pitch lock to layer ${b}`, g, { base, index: b >> 1, section: x.section }));
    out.push(P(H, 0x0b, 'Cutoff', g, c), P(H, 0x0c, 'Touch sense', g, c), P(H, 0x0d, 'Reverb send', g, c), P(H, 0x0e, 'Chorus send', g, c),
      P(H, 0x06, 'Attack time', `${g} envelope`, c), P(H, 0x07, 'Decay time', `${g} envelope`, c), P(H, 0x08, 'Sustain level', `${g} envelope`, c), P(H, 0x09, 'Release time', `${g} envelope`, c),
      ...ends(key(H, 0x0f, 'Lowest key', `${g} range`, x), key(H, 0x10, 'Highest key', `${g} range`, x)), ...ends(P(H, 0x11, 'Lowest velocity', `${g} range`, x), P(H, 0x12, 'Highest velocity', `${g} range`, x)));
  }
  const x = { base, section: 'lfo' };
  return { params: [...common('Tone', false, { section: 'tone' }), P(H, 0x13, 'Detune', 'Tone', { base, section: 'tone', help: 'Spreads the layers' }), ...out, ...lfoCards(H, 0x15, 'Pitch LFO', x), ...lfoCards(H, 0x1c, 'Amp LFO', x)], info: {} };
}
export const DRAWBARS = ["16'", "8'", "4'", "2'", "1'", "5 1/3'", "2 2/3'", "1 3/5'", "1 1/3'"];
function organParams() {
  const O = CAT.organ, x = { base: WRAP }, perc = field(O, 1, x);
  // the unit's panel order: 16', 5 1/3', 8', 4', 2 2/3', 2', 1 3/5', 1 1/3', 1'
  const bars = [0, 5, 1, 2, 6, 3, 7, 8, 4].map((b) => P(O, 0, DRAWBARS[b], 'Drawbars', { ...x, block: b, control: 'fader' }));
  // a chosen wave brings its own drawbars and vibrato (the unit does so, even for the wave it has)
  const waveAt = field(O, 5, x);
  const organWave = P(O, 5, 'Wave', 'Click and vibrato', { ...x, options: list('Sine', 'Vintage'), relayout: true, help: 'Selecting one also sets the drawbars to 888 000 000 and the vibrato to its start', get: (d) => stored(d, waveAt),
    set: (d, v) => { put(d, waveAt, v); for (let b = 0; b < 9; b++) put(d, field(O, 0, { ...x, block: b }), [0, 1, 5].includes(b) ? 8 : 0); put(d, field(O, 6, x), 64); put(d, field(O, 7, x), 0); } });
  const percussion = (bit, label) => ({ ...P(O, 1, label, 'Percussion', { ...x, options: ONOFF }), key: `perc${bit + 2}`, get: (d) => (stored(d, perc) >> bit) & 1, set: (d, v) => { put(d, perc, (stored(d, perc) & ~(1 << bit)) | (v << bit)); } });
  return { params: [...bars, percussion(0, 'Second'), percussion(1, 'Third'), P(O, 2, 'Decay', 'Percussion', x), onOff(O, 3, 'Key on click', 'Click and vibrato', x), onOff(O, 4, 'Key off click', 'Click and vibrato', x), organWave,
    P(O, 6, 'Vibrato rate', 'Click and vibrato', x), P(O, 7, 'Vibrato depth', 'Click and vibrato', x), ...common('Tone', false)], info: {} };
}
function pcmParams() {
  const M = CAT.pcm, x = { base: WRAP }, c = { ...x, centre: 64 };
  return { params: [...common('Tone', false), P(M, 0x1e, 'Octave shift', 'Tone', c), P(M, 0x20, 'Touch sense', 'Tone', c), P(M, 0x17, 'Attack time', 'Sound', c), P(M, 0x18, 'Release time', 'Sound', c), P(M, 0x19, 'Cutoff', 'Sound', c),
    P(M, 0x1a, 'Type', 'Vibrato', { ...x, options: list('Sine', 'Triangle', 'Saw', 'Square') }), P(M, 0x1b, 'Depth', 'Vibrato', c), P(M, 0x1c, 'Rate', 'Vibrato', c), P(M, 0x1d, 'Delay', 'Vibrato', c)], info: { Sound: { note: 'Changes from the wave\'s own settings.', envelope: false } } };
}
const DRUM_IDS = D.DRUM_RUNS.flatMap(([a, n]) => range(n, (i) => a + i));
export const DRUM_CHOICES = DRUM_IDS.map((id, i) => [id, `${three(i)} ${D.DRUM_NAMES[i]}`]);
const drumName = new Map(DRUM_IDS.map((id, i) => [id, D.DRUM_NAMES[i]]));
export const DRUM_COLUMNS = [
  ...range(4, (i) => [{ key: `i${i}`, label: `Instrument ${i + 1}`, param: 8, split: i, options: DRUM_CHOICES, control: 'list' }, { key: `v${i}`, label: `To velocity ${i + 1}`, param: 7, split: i }]).flat(),
  { key: 'vol', label: 'Volume', param: 3, centre: 128 }, { key: 'pan', label: 'Pan', param: 4, centre: 64 }, { key: 'rev', label: 'Reverb send', param: 6 },
  { key: 'grp', label: 'Assign group', param: 0, options: range(16, (i) => [i, i ? String(i) : 'Off']) }, { key: 'off', label: 'Note off', param: 2, options: ONOFF },
];
function drumsParams() {
  const K = CAT.drums, out = [];
  for (let k = 0; k < 128; k++) for (const c of DRUM_COLUMNS) {
    const { key: name, label, param, split, ...rest } = c;
    const p = P(K, param, label, 'Keys', { base: WRAP, block: k, section: 'keys', ...rest });
    if (split !== undefined) { // four instruments inside a key, by velocity; the message names key and split
      p.offset += 4 * split; const f = { ...p.fields[0], offset: p.offset, at: { ...p.at, blocks: [k, split] } };
      p.at = f.at; p.fields = [f];
      if (param === 7) { // each instrument ends above the one before: the unit moves the later ones up
        const at = (s) => ({ ...f, offset: f.offset + 4 * (s - split) });
        p.relayout = true; p.get = (d) => stored(d, f);
        p.set = (d, v) => { let low = split ? stored(d, at(split - 1)) + 1 : 0; for (let s = split; s < 4; s++) { const n = Math.min(127, Math.max(s === split ? v : stored(d, at(s)), low)); put(d, at(s), n); low = n + 1; } };
      }
    }
    out.push({ ...p, key: `k${k}${name}`, label: `${noteName(k)} ${label}` });
  }
  const x = { base: WRAP, section: 'lfo' };
  return { params: [...common('Tone', false, { section: 'tone' }), ...out, ...lfoCards(K, 0x09, 'Pitch LFO', x), ...lfoCards(K, 0x10, 'Amp LFO', x)], info: {} };
}
export const drumOf = (d, k) => drumName.get(stored(d, field(CAT.drums, 8, { block: k, base: WRAP }))) ?? null;
export const TONES = { solo: soloParams(), hex: hexParams(), organ: organParams(), pcm: pcmParams(), drums: drumsParams() };

// ---------------------------------------------------------------- effects of their own
export const DSP_NAME = textField(0, 16);
export const DSP = effect(CAT.dsp, 2, 3, 0, 'Effect', [...D.DSP_TYPES, ...D.SOLO_DSP_TYPES].map(([n, l]) => [n, n > 127 ? `Solo Synth ${l}` : l]));

// ---------------------------------------------------------------- performances
const F = CAT.performance;
export const PARTS = ['Zone 1', 'Zone 2', 'Zone 3', 'Zone 4', 'Part 5', 'Part 6', 'Part 7', 'Drum 1', 'Drum 2', 'Drum 3', 'Drum 4', 'Drum 5', 'Bass', 'Solo 1', 'Solo 2', 'Chord'];
export const PERFORMANCE_NAME = textField(232, 16);
const KNOB_TEXT = D.KNOBS.map((t, i) => [i, sourceText(t)]);
const tenth = (v) => `${Math.floor(v / 10)}-${v % 10}`;
/** 100 presets and 100 user places, with names: a list of a performance (step sequences, arpeggios, phrases, effects). */
export const presetsAndUser = (names, object, from = 0) => {
  const make = (ctx) => range(200, (v) => { const name = v < 100 ? names[v] : ctx?.names?.[object]?.get?.(`0:${v - 100}`); return [v + from, `${v < 100 ? 'P' : 'U'}:${tenth(v % 100)}${name ? ` ${String(name).trim()}` : ''}`]; });
  return { options: make(null), dynamic: (_d, ctx) => ({ options: make(ctx) }) };
};
const hz = (...l) => list(...l.map((v) => `${v}Hz`.replace('kHz', ' kHz').replace(/(\d)Hz/, '$1 Hz')));
const toneCache = { key: null };
const tones = (ctx, others) => {
  const id = KINDS.map((k) => { const m = ctx?.names?.[k.key]; return m?.size ? [...m.values()].join('\n') : ''; }).join('\f');
  if (toneCache.key !== id) Object.assign(toneCache, { key: id, first: toneChoices(ctx), rest: toneChoices(ctx, true) });
  return others ? toneCache.rest : toneCache.first;
};
/** The bend range of a zone, down and up; the unit keeps the larger of the two as the part's. */
function bends(z, x, g) {
  const down = field(F, 0xbb, x), up = field(F, 0xbc, x), part = field(F, 0x71, x);
  return [[0xbb, 'Bend range down', down], [0xbc, 'Bend range up', up]].map(([p, l, f]) => P(F, p, l, g, { ...x, get: (d) => stored(d, f), set: (d, v) => { put(d, f, v); put(d, part, Math.max(stored(d, down), stored(d, up))); } }));
}
function performanceParams() {
  const out = [], sec = (i) => `p${i}`;
  PARTS.forEach((_n, i) => {
    const x = { block: i, section: sec(i) }, g = 'Part', fine = field(F, 0x6a, x), m = 'MIDI and USB';
    out.push(onOff(F, 0x68, 'Part on', g, x), { ...P(F, 0x69, 'Tone', g, { ...x, options: tones(null, i > 0), control: 'list' }), dynamic: (_d, ctx) => ({ options: tones(ctx, i > 0) }), tone: true },
      P(F, 0x6c, 'Volume', g, x), P(F, 0x6e, 'Pan', g, { ...x, centre: 64 }), P(F, 0x6b, 'Coarse tune', g, { ...x, centre: 64 }),
      P(F, 0x6a, 'Fine tune', g, { ...x, min: -99, max: 99, format: plus, get: (d) => Math.max(-99, Math.min(99, Math.ceil((stored(d, fine) - 512) / 5.12))), set: (d, v) => { put(d, fine, Math.floor(512 + v * 5.12)); } }),
      ...(i < 4 ? [] : [P(F, 0x71, 'Bend range', g, x)]), P(F, 0x6f, 'Chorus send', g, x), P(F, 0x70, 'Reverb send', g, x), onOff(F, 0x72, 'DSP line', g, x),
      P(F, 0xc9, 'Receive channel', m, { ...x, options: [[0, 'Off'], ...range(16, (c) => [c + 1, String(c + 1)])] }), P(F, 0xc8, 'Send channel', m, { ...x, options: range(16, (c) => [c, String(c + 1)]) }),
      onOff(F, 0xca, 'Own sound', m, { ...x, help: 'Gen Out: the unit plays this part itself' }), onOff(F, 0xcb, 'MIDI Out', m, x), onOff(F, 0xcc, 'USB Out', m, x));
  });
  for (let z = 0; z < 4; z++) {
    const x = { block: z, section: sec(z) }, g = 'Keyboard zone', c = 'Controllers of this zone', o = 'Sent to other instruments';
    const bits = field(F, 0xb4, x);
    out.push(onOff(F, 0xb8, 'Zone on', g, x), ...ends(key(F, 0xb9, 'Lowest key', g, x), key(F, 0xba, 'Highest key', g, x)), P(F, 0xbd, 'Octave shift', g, { ...x, centre: 64 }), P(F, 0xbe, 'Transpose', g, { ...x, centre: 64 }),
      ...bends(z, x, g),
      ...range(4, (k) => onOff(F, 0xbf + k, `Knob ${k + 1}`, c, x)), ...[['Bender', 0xc3], ['Wheel', 0xc4], ['Pedal', 0xc5], ['Arpeggiator', 0xc6], ['Phrase', 0xc7]].map(([l, p]) => onOff(F, p, l, c, x)),
      { ...P(F, 0xb4, 'Program and bank', o, { ...x, options: list('Off', 'Program', 'Bank and program') }), key: `out${z}`, get: (d) => Math.min(2, stored(d, bits) & 3), set: (d, v) => { put(d, bits, (stored(d, bits) & 12) | v); } },
      { ...P(F, 0xb4, 'Mixer', o, { ...x, options: ONOFF }), key: `mix${z}`, get: (d) => (stored(d, bits) >> 2) & 1, set: (d, v) => { put(d, bits, (stored(d, bits) & 11) | (v << 2)); } },
      P(F, 0xb6, 'Bank MSB', o, x), P(F, 0xb5, 'Bank LSB', o, x), P(F, 0xb7, 'Program number', o, { ...x, control: 'list', format: (v) => String(v + 1), parse: (t) => Number.parseInt(t, 10) - 1, max: 127 }));
    const what = field(F, 0x98, { block: z }), k = `Knob ${z + 1}`, y = { block: z, section: 'ctl' };
    const shown = { dynamic: (d) => ({ hidden: ![98, 99].includes(stored(d, what)) }) };
    out.push(P(F, 0x98, 'Sends', k, { ...y, options: KNOB_TEXT }), P(F, 0x9a, 'Parameter MSB', k, { ...y, ...shown }), P(F, 0x9b, 'Parameter LSB', k, { ...y, ...shown }), P(F, 0x9c, 'Value goes to', k, { ...y, options: list('Data MSB', 'Data LSB'), ...shown }));
  }
  const c = { section: 'ctl' }, e = { section: 'fx' }, s = { section: 'seq' }, gain = (p, l) => P(F, p, l, 'Master EQ', { ...e, centre: 12 });
  out.push(P(F, 0x9d, 'Pedal', 'Pedal and touch', { ...c, options: [[0, 'Hold'], [1, 'Sostenuto'], [2, 'Soft'], [3, 'Step sequencer start / stop'], [4, 'Phrase play / stop'], [5, 'Phrase record'], [8, 'Rotary slow / fast']] }), P(F, 0x9e, 'Touch', 'Pedal and touch', { ...c, options: list('Off', 'Normal', 'Light') }), P(F, 0x9f, 'Velocity with touch off', 'Pedal and touch', c));
  const user = presetsAndUser(D.DSP_NAMES, 'dsp', 1), withTone = (o) => [[0, 'Of the tone'], ...o];
  out.push(P(F, 0x04, 'Second effect', 'Effects', { ...e, options: list('Chorus', 'DSP') }), P(F, 0x83, 'DSP', 'Effects', { ...e, options: withTone(user.options), dynamic: (d, ctx) => ({ options: withTone(user.dynamic(d, ctx).options) }) }),
    P(F, 0x86, 'Type', 'Reverb', { ...e, options: list('Type 1', 'Type 2') }), P(F, 0x87, 'Level', 'Reverb', e), P(F, 0x88, 'Time', 'Reverb', e),
    P(F, 0x8a, 'Level', 'Chorus', e), P(F, 0x8b, 'Rate', 'Chorus', e), P(F, 0x8c, 'To reverb', 'Chorus', e),
    onOff(F, 0x95, 'EQ', 'Master EQ', e), gain(0x8d, 'Low gain'), P(F, 0x8e, 'Low frequency', 'Master EQ', { ...e, options: hz('200', '400', '800') }), gain(0x8f, 'Mid 1 gain'), P(F, 0x90, 'Mid 1 frequency', 'Master EQ', { ...e, options: hz('1.0k', '1.3k', '1.6k', '2.0k', '2.5k', '3.2k', '4.0k', '5.0k') }),
    gain(0x91, 'Mid 2 gain'), P(F, 0x92, 'Mid 2 frequency', 'Master EQ', { ...e, options: hz('1.0k', '1.3k', '1.6k', '2.0k', '2.5k', '3.2k', '4.0k', '5.0k') }), gain(0x93, 'High gain'), P(F, 0x94, 'High frequency', 'Master EQ', { ...e, options: hz('6.0k', '8.0k', '10k') }));
  out.push(P(F, 0xa0, 'Tempo', 'Tempo', { ...s, unit: 'BPM' }),
    P(F, 0xa1, 'Sequence', 'Step sequencer', { ...s, ...presetsAndUser(D.SEQUENCE_NAMES, 'sequence') }), P(F, 0xa5, 'Pattern', 'Step sequencer', { ...s, options: range(8, (i) => [i, String(i + 1)]) }), P(F, 0xa3, 'Pattern change', 'Step sequencer', { ...s, options: list('Wait', 'Real time') }), onOff(F, 0xa4, 'Key shift', 'Step sequencer', s), P(F, 0xa2, 'Solo 1 channel', 'Step sequencer', { ...s, options: list('1', '14') }),
    onOff(F, 0xa6, 'Arpeggiator', 'Arpeggio', s), P(F, 0xa9, 'Arpeggio', 'Arpeggio', { ...s, ...presetsAndUser(D.ARPEGGIO_NAMES, 'arpeggio') }), onOff(F, 0xaa, 'Hold', 'Arpeggio', s), P(F, 0xab, 'Synchro', 'Arpeggio', { ...s, options: list('Off', 'On', 'Start / stop') }), ...ends(key(F, 0xa7, 'Lowest key', 'Arpeggio', s), key(F, 0xa8, 'Highest key', 'Arpeggio', s)),
    P(F, 0xad, 'Phrase', 'Phrase', { ...s, ...presetsAndUser(D.PHRASE_NAMES, 'phrase') }), onOff(F, 0xac, 'Key play', 'Phrase', s), ...ends(key(F, 0xae, 'Lowest key', 'Phrase', s), key(F, 0xaf, 'Highest key', 'Phrase', s)));
  return out;
}
export const PERFORMANCE = performanceParams();
/** Set after a new tone: the unit puts the tone's own sends into the part. */
export const partSends = (i) => [0x6f, 0x70, 0x72].map((p) => field(F, p, { block: i }));

// ---------------------------------------------------------------- settings
const U = CAT.setup;
export const SETUP = [
  { ...P(U, 0x04, 'Tuning', 'Tuning', { format: (v) => `${((v + 3888) / 10).toFixed(1)} Hz`, parse: (t) => { const n = Number.parseFloat(t); return Number.isFinite(n) ? Math.round(n * 10) - 3888 : null; } }) }, P(U, 0x05, 'Coarse tune', 'Tuning', { centre: 64 }),
  P(U, 0x02, 'Starts in', 'Unit', { options: list('Performance', 'Tone', 'Step sequencer') }), P(U, 0x12, 'Contrast', 'Unit'), onOff(U, 0x13, 'Auto power off', 'Unit'),
  P(U, 0x45, 'Basic channel', 'MIDI', { options: range(16, (c) => [c, String(c + 1)]) }), P(U, 0x44, 'Device ID', 'MIDI', { options: [...range(16, (c) => [c, String(c + 1)]), [127, 'All']] }), onOff(U, 0x0f, 'Local control', 'MIDI'),
  P(U, 0x3b, 'MIDI Out sends', 'MIDI', { options: list('Keyboard', 'MIDI In', 'USB') }), P(U, 0x3c, 'USB sends', 'MIDI', { options: list('Keyboard', 'MIDI In') }), onOff(U, 0x3d, 'MIDI In', 'MIDI'), onOff(U, 0x3e, 'USB In', 'MIDI'), P(U, 0x3f, 'Clock', 'MIDI', { options: list('Off', 'Master', 'Slave') }),
  onOff(U, 0x40, 'Performance NRPN', 'Sends NRPN for'), onOff(U, 0x41, 'Step sequencer NRPN', 'Sends NRPN for'), onOff(U, 0x42, 'Phrase NRPN', 'Sends NRPN for'), onOff(U, 0x43, 'Arpeggio NRPN', 'Sends NRPN for'),
];
