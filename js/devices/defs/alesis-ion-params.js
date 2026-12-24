// The programs of the Alesis Ion, the Alesis Micron and the Akai Miniak: where each setting is (data without the container's
// header), its text on each unit and the number that changes it live (NRPN). One table serves all three, as the units have the
// same 291 bytes; the Ion adds its arpeggiator, the Micron and the Miniak a second effect, a category and the knobs x, y, z.
// Checked by running each unit's OS (tools/alesis/emu/check_ion.mjs, docs/devices/alesis-ion.md, alesis-micron.md).
//
// The Ion takes a setting's value as it is stored. The Micron counts in its own lists: the value it takes is the place in the
// list its display shows, so a row's Micron options stand in that order.
import * as D from './alesis-ion-data.js';

export const PROGRAM_SIZE = 315;
const range = (a, b, f = (i) => i) => Array.from({ length: b - a + 1 }, (_, i) => f(a + i));
const texts = (joined) => joined.split('|');
const sign = (v) => (v > 0 ? '+' : '');

// ---------------------------------------------------------------- where a value is
const u8 = (at) => ({ at, get: (d) => d[at], set: (d, v) => { d[at] = v; } });
const s8 = (at) => ({ at, get: (d) => (d[at] << 24) >> 24, set: (d, v) => { d[at] = v & 255; } });
const u16 = (at) => ({ at, get: (d) => (d[at] << 8) | d[at + 1], set: (d, v) => { d[at] = (v >> 8) & 255; d[at + 1] = v & 255; } });
const s16 = (at) => ({ at, get: (d) => ((d[at] << 24) >> 16) | d[at + 1], set: (d, v) => { d[at] = (v >> 8) & 255; d[at + 1] = v & 255; } });
/** Some bits of a byte: `bias` is what the byte holds for 0. */
const bits = (at, shift, width, bias = 0) => { const m = (1 << width) - 1; return { at, get: (d) => ((d[at] >> shift) & m) - bias, set: (d, v) => { d[at] = (d[at] & ~(m << shift)) | (((v + bias) & m) << shift); } }; };
export const codec = { u8, s8, u16, s16, bits };

// ---------------------------------------------------------------- how a value is shown, on the Ion and on the others
const pct = { min: 0, max: 100, format: (v) => `${v} %` };
const spct = { min: -100, max: 100, format: (v) => `${sign(v)}${v} %` };
const num = (min, max, format) => ({ min, max, ...(format ? { format } : {}) });
const listed = (joined, unit = '') => { const t = texts(joined); return { min: 0, max: t.length - 1, format: (v) => `${t[v] ?? v}${unit}` }; };
const hold = (joined, unit = '') => { const t = texts(joined); return { min: 0, max: 256, format: (v) => (v === 256 ? 'hold' : `${t[v] ?? v}${unit}`) }; };
const by = (ion, mic) => ({ ion, mic });
/** Options in the unit's order: Ion lists count from 0, Micron ones may give [stored value, text]. */
const opts = (list, from = 0) => ({ options: list.map((x, i) => (Array.isArray(x) ? x : [i + from, x])) });
const I = D.ION_LIST, IT = D.ION_TEXT, M = D.MICRON_LIST, MT = D.MICRON_TEXT;
/** A Micron list whose texts stand for other stored values: `order` holds the stored value of each. */
const ordered = (list, order) => ({ options: list.map((t, i) => [order[i], t]) });
const cents = (n, zero = '0.0') => ({ min: -n, max: n, format: (v) => `${v ? sign(v) + (v / 10).toFixed(1) : zero} c`, step: 10 });
const K = {
  pct, spct,
  // the Ion writes 0 without a decimal, the Micron 100
  level10: by(num(-1000, 1000, (v) => `${v ? sign(v) + (v / 10).toFixed(1) : 0} %`), num(-1000, 1000, (v) => `${sign(v)}${(v / 10).toFixed(Math.abs(v) === 1000 ? 0 : 1)} %`)),
  half: { min: -50, max: 50, format: (v) => `${50 - v}% - ${50 + v}%`, help: 'Share of filter 1 - share of filter 2' },
  ext: { min: -100, max: 100, format: (v) => (v ? `${Math.abs(v)}% f${v < 0 ? 1 : 2}` : 'center'), help: 'Center: left to filter 1, right to filter 2. 100% f1 or f2: both to that filter' },
  pan: { min: -100, max: 100, format: (v) => (v ? `${Math.abs(v)}% ${v < 0 ? 'L' : 'R'}` : 'center') },
  fine: by(cents(995, '0'), cents(999)), // the Ion takes no more than 99.5 cents by number
  env: by(listed(IT.env, ' ms'), listed(MT.env)), sus: by(hold(IT.env, ' ms'), hold(MT.env)), rel: by(hold(IT.rel, ' ms'), hold(MT.rel)),
  cut: by(listed(IT.cut, ' Hz'), listed(MT.cut)), lfo: by(listed(IT.lfo, ' Hz'), listed(MT.lfo)), fxrate: by(listed(IT.fx, ' Hz'), listed(MT.fx)),
  porta: by(listed(IT.porta, ' ms'), listed(MT.porta)),
  sync: by(opts(I.sync), { options: M.sync.map((t, i) => [24 - i, t]) }),
};
const list = (name, mic = name) => by(I[name] ? opts(I[name]) : null, M[mic] ? opts(M[mic]) : null);

// ---------------------------------------------------------------- the settings
const ROWS = [];
/** ion: NRPN number (null: it has none, the whole program goes to the edit buffer); mic: the Micron's number; undefined: not on that unit. */
const add = (key, section, group, label, where, kind, ion, mic, more = {}) => { const row = { key, section, group, label, ...where, kind, ion, mic, ...more }; ROWS.push(row); return row; };

add('v.poly', 'voice', 'Voices', 'Polyphony', bits(0x0f, 0, 1), by(opts(M.voice), opts(M.voice)), 0x000, 0x00);
add('v.unison', 'voice', 'Voices', 'Unison', bits(0x0f, 1, 1), by({ options: [[1, 'off'], [0, 'on']] }), 0x001);
add('v.voices', 'voice', 'Voices', 'Unison voices', bits(0x0f, 2, 4), list('voices', '-'), 0x002, undefined, { hidden: (d) => (d[0x0f] >> 1) & 1 });
add('v.unison', 'voice', 'Voices', 'Unison', { at: 0x0f, get: (d) => ((d[0x0f] >> 1) & 1 ? 0 : Math.min(2, (d[0x0f] >> 2) & 15) + 1), set: (d, v) => { d[0x0f] = (d[0x0f] & 0xc1) | (v ? (v - 1) << 2 : 2 | (d[0x0f] & 0x3c)); } }, by(null, opts(M.unison)), undefined, 0x01);
add('v.detune', 'voice', 'Voices', 'Unison detune', bits(0x10, 0, 7), num(0, 100, (v) => `${v} c`), 0x003, 0x02);
add('v.drift', 'voice', 'Voices', 'Analog drift', u8(0x14), K.pct, 0x007, 0x07);
add('v.wheel', 'voice', 'Voices', 'Pitch wheel bends', u8(0x12), by(opts(I.wheel), ordered(M.wheel, [1, 0])), 0x005, 0x06);
add('p.on', 'voice', 'Portamento', 'Portamento', bits(0x10, 7, 1), by({ options: [[1, 'off'], [0, 'on']] }), null);
add('p.trig', 'voice', 'Portamento', 'Trigger', bits(0x13, 0, 1), list('portaTrig', '-'), 0x006);
add('p.on', 'voice', 'Portamento', 'Portamento', { at: 0x10, get: (d) => (d[0x10] & 0x80 ? 0 : d[0x13] & 1 ? 1 : 2), set: (d, v) => { d[0x10] = (d[0x10] & 0x7f) | (v ? 0 : 0x80); if (v) d[0x13] = (d[0x13] & 0xfe) | (v === 1 ? 1 : 0); } }, by(null, opts(M.porta)), undefined, 0x03);
add('p.type', 'voice', 'Portamento', 'Type', bits(0x0f, 6, 2), list('portaType'), 0x004, 0x04, { relayout: true });
add('p.time', 'voice', 'Portamento', 'Time', bits(0x11, 0, 7), K.porta, null, 0x05, { view: (d, unit) => ({ format: (v) => `${K.porta[unit].format(v)}${(d[0x0f] >> 6) & 1 ? ' an octave' : ''}` }) });

const OSC = [
  { wave: bits(0x22, 0, 2), shape: 0x1e, tune: 0x21, fine: 0x18, bend: bits(0x22, 2, 4), mic: 0x0b },
  { wave: bits(0x23, 4, 2), shape: 0x1f, tune: 0x25, fine: 0x1a, bend: bits(0x27, 0, 4), mic: 0x11 },
  { wave: bits(0x23, 6, 2), shape: 0x20, tune: 0x26, fine: 0x1c, bend: bits(0x27, 4, 4), mic: 0x17 },
];
OSC.forEach((o, i) => {
  const g = `Oscillator ${i + 1}`, k = `o${i + 1}`;
  add(`${k}.wave`, 'osc', g, 'Waveform', o.wave, list('wave'), 0x30c + i, o.mic);
  add(`${k}.shape`, 'osc', g, 'Shape', s8(o.shape), num(-100, 100, (v) => `${sign(v)}${v} %`), 0x306 + i, o.mic + 1);
  add(`${k}.oct`, 'osc', g, 'Octave', bits(o.tune, 0, 4, 3), num(-3, 3, (v) => `${sign(v)}${v}`), 0x309 + i, o.mic + 2);
  add(`${k}.semi`, 'osc', g, 'Semitone', bits(o.tune, 4, 4, 7), num(-7, 7, (v) => `${sign(v)}${v}`), 0x300 + i, o.mic + 3);
  add(`${k}.fine`, 'osc', g, 'Fine', s16(o.fine), K.fine, 0x303 + i, o.mic + 4);
  add(`${k}.bend`, 'osc', g, 'Pitch wheel range', o.bend, num(0, 12, (v) => `${v} semi`), null, o.mic + 5);
});
add('y.on', 'osc', 'Sync', 'Sync', bits(0x22, 6, 1), by({ options: [[1, 'off'], [0, 'on']] }), 0x312);
add('y.type', 'osc', 'Sync', 'Type', bits(0x23, 0, 2), list('syncType', '-'), 0x314);
add('y.osc', 'osc', 'Sync', 'Synced', bits(0x22, 7, 1), list('syncOsc', '-'), 0x313);
add('y.on', 'osc', 'Sync', 'Sync', { at: 0x22, get: (d) => (d[0x22] & 0x40 ? 0 : 1 + (d[0x22] >> 7) + (d[0x23] & 3 ? 0 : 2)), set: (d, v) => { d[0x22] = (d[0x22] & 0xbf) | (v ? 0 : 0x40); if (v) { d[0x22] = (d[0x22] & 0x7f) | (((v - 1) & 1) << 7); d[0x23] = (d[0x23] & 0xfc) | (v < 3 ? 1 : 0); } } }, by(null, opts(M.oscSync)), undefined, 0x08);
add('f.config', 'osc', 'FM', 'Route', bits(0x23, 2, 2), list('fmConfig', '-'), 0x315);
add('f.type', 'osc', 'FM', 'Type', bits(0x24, 7, 1), list('fmType', '-'), 0x317);
add('f.type', 'osc', 'FM', 'Type', { at: 0x23, get: (d) => [2, 1, 0, 0][(d[0x23] >> 2) & 3] + 3 * (d[0x24] >> 7), set: (d, v) => { d[0x23] = (d[0x23] & 0xf3) | ((2 - (v % 3)) << 2); d[0x24] = (d[0x24] & 0x7f) | (v > 2 ? 0x80 : 0); } }, by(null, opts(M.fmType)), undefined, 0x0a);
add('f.level', 'osc', 'FM', 'Amount', u16(0x28), num(0, 1000, (v) => `${(v / 10).toFixed(1)} %`), 0x316, 0x09, { step: 10 });

[['o1', 'Oscillator 1', 0x2d, 0x400, 0x1d], ['o2', 'Oscillator 2', 0x2e, 0x401, 0x1e], ['o3', 'Oscillator 3', 0x2f, 0x402, 0x1f], ['ring', 'Ring modulator', 0x30, 0x403, 0x20], ['noise', 'Noise', 0x39, 0x405, 0x21], ['ext', 'External input', 0x31, 0x404, 0x22]].forEach(([k, label, at, ion, mic]) => add(`x.${k}`, 'mix', 'Levels', label, k === 'noise' ? bits(at, 0, 7) : u8(at), K.pct, ion, mic));
[['o1', 'Oscillator 1', 0x32, 0x406, 0x23], ['o2', 'Oscillator 2', 0x33, 0x407, 0x24], ['o3', 'Oscillator 3', 0x34, 0x408, 0x25], ['ring', 'Ring modulator', 0x35, 0x409, 0x26], ['noise', 'Noise', 0x37, 0x40b, 0x27], ['ext', 'External input', 0x36, 0x40a, 0x28]].forEach(([k, label, at, ion, mic]) => add(`b.${k}`, 'mix', 'Balance of the filters', label, s8(at), k === 'ext' ? K.ext : K.half, ion, mic));
add('x.series', 'mix', 'Routing', 'Filter 1 to filter 2', u8(0x38), K.pct, 0x40d, 0x29);
add('x.color', 'mix', 'Routing', 'Noise type', bits(0x39, 7, 1), list('noise'), 0x40c, 0x2a);

/** Filters that reach over 20 kHz on the Ion; the frequency of the others ends at 20 kHz (920). */
const OPEN = new Set([0, 1, 2, 3, 4, 18]);
export const topFreq = (type) => (OPEN.has(type) ? 1023 : 920);
const FILT = [{ type: 0x4c, freq: 0x3f, res: 0x43, key: 0x47, env: 0x45, mic: [0x2b, 0x2c, 0x2d, 0x2e, 0x2f] }, { type: 0x4d, freq: 0x41, res: 0x44, key: 0x49, env: 0x46, mic: [0x31, 0x32, 0x33, 0x34, 0x35] }];
FILT.forEach((f, i) => {
  const g = `Filter ${i + 1}`, k = `f${i + 1}`;
  add(`${k}.type`, 'filt', g, 'Type', u8(f.type), list('filter'), 0x70c + i, f.mic[0]);
  if (i) add('f2.mode', 'filt', g, 'Frequency is', u8(0x4b), by(opts(M.offset.map((t) => t.replace('fltr', 'filter'))), opts(M.offset)), 'mode', 0x30);
  add(`${k}.freq`, 'filt', g, 'Frequency', u16(f.freq), K.cut, i ? 0x701 : 0x700, f.mic[1], { step: 8, hidden: i ? (d) => d[0x4b] : undefined, view: (d) => ({ max: topFreq(d[f.type]) }) });
  if (i) add('f2.off', 'filt', g, 'Frequency offset', s16(0x4e), num(-400, 400, (v) => `${sign(v)}${(v / 100).toFixed(2)} oct`), 0x702, 0x9e, { step: 5, hidden: (d) => !d[0x4b] });
  add(`${k}.res`, 'filt', g, 'Resonance', u8(f.res), K.pct, 0x706 + i, f.mic[2]);
  add(`${k}.key`, 'filt', g, 'Keytrack', s16(f.key), num(-100, 200, (v) => `${sign(v)}${v} %`), 0x70a + i, f.mic[3]);
  add(`${k}.env`, 'filt', g, 'Envelope 2 amount', s8(f.env), K.spct, 0x708 + i, f.mic[4]);
});

add('l.f1', 'out', 'Levels', 'Filter 1', u8(0x53), K.pct, 0x800, 0x36);
add('l.f2', 'out', 'Levels', 'Filter 2', u8(0x54), K.pct, 0x801, 0x37);
add('l.pre', 'out', 'Levels', 'Pre-filter', u8(0x55), K.pct, 0x802, 0x38);
add('n.f1', 'out', 'Pan', 'Filter 1', s8(0x58), K.pan, 0x805, 0x39);
add('n.f2', 'out', 'Pan', 'Filter 2', s8(0x59), K.pan, 0x806, 0x3a);
add('n.pre', 'out', 'Pan', 'Pre-filter', s8(0x5a), K.pan, 0x807, 0x3b);
add('l.src', 'out', 'Levels', 'Pre-filter signal', u8(0x56), list('signal'), 0x803, 0x3c);
add('l.sign', 'out', 'Levels', 'Filter 1 polarity', u8(0x57), list('polarity'), 0x804, 0x3d);
add('d.type', 'out', 'Drive, level', 'Drive', u8(0x61), list('drive'), 0x902, 0x3e);
add('d.level', 'out', 'Drive, level', 'Drive level', u8(0x60), K.pct, 0x900, 0x3f);
add('d.pgm', 'out', 'Drive, level', 'Program level', u8(0x62), K.pct, 0x901, 0x40);

const ENVS = ['Envelope 1 (amp)', 'Envelope 2 (filter)', 'Envelope 3 (pitch, mod)'], MIC_ENV = [0x42, 0x4f, 0x5c];
ENVS.forEach((g, i) => {
  const k = `e${i + 1}`, m = MIC_ENV[i], put = (key, label, where, kind, ion, mic, more) => add(`${k}.${key}`, 'env', g, label, where, kind, ion, m + mic, more);
  put('a', 'Attack', u8(0x69 + i), K.env, 0x600 + i, 0);
  put('d', 'Decay', u8(0x6c + i), K.env, 0x603 + i, 2);
  put('s', 'Sustain level', s8(0x6f + i), i ? K.spct : K.pct, 0x606 + i, 5);
  put('st', 'Sustain time', u16(0x72 + 2 * i), K.sus, 0x609 + i, 4);
  put('r', 'Release', u16(0x78 + 2 * i), K.rel, 0x60c + i, 6);
  put('as', 'Attack slope', bits(0x84 + i, 0, 4), list('slope'), 0x61e + i, 1);
  put('ds', 'Decay slope', bits(0x84 + i, 4, 2), list('slope'), 0x621 + i, 3);
  put('rs', 'Release slope', bits(0x84 + i, 6, 2), list('slope'), 0x624 + i, 7);
  put('v', 'Velocity', u8(0x7e + i), K.pct, 0x60f + i, 8);
  put('reset', 'Reset', bits(0x81 + i, 4, 2), list('envReset'), 0x618 + i, 9);
  put('free', 'Freerun', bits(0x81 + i, 6, 2), list('freerun'), 0x61b + i, 10);
  put('loop', 'Loop', bits(0x81 + i, 0, 3), by(opts(I.loop), ordered(M.loop, [3, 0, 1, 2])), 0x612 + i, 11);
  put('pedal', 'Sustain pedal', bits(0x81 + i, 3, 1), list('pedal'), 0x615 + i, 12);
});

const SYNC = by(opts(I.onOff), ordered(M.tempoSync, [1, 0]));
[['l1', 'LFO 1', bits(0x96, 0, 1), 0x8c, 0x98, bits(0x9b, 0, 4), [0x10d, 0x101, 0x100, 0x10a], [0x69, 0x6a, 0x9f, 0x6b]],
  ['l2', 'LFO 2', bits(0x97, 2, 2), 0x8e, 0x99, bits(0x9b, 4, 4), [0x10e, 0x103, 0x102, 0x10c], [0x6d, 0x6e, 0xa0, 0x6f]],
  ['sh', 'Sample and hold', bits(0x97, 6, 2), 0x93, 0x9a, u8(0x95), [0x10f, 0x105, 0x104, 0x10b], [0x71, 0x72, 0xa1, 0x73]]].forEach(([k, g, on, rate, synced, reset, ion, mic], i) => {
  add(`${k}.sync`, 'lfo', g, 'Tempo sync', on, SYNC, ion[0], mic[0]);
  add(`${k}.rate`, 'lfo', g, 'Rate', u16(rate), K.lfo, ion[1], mic[1], { step: 8, hidden: (d) => !on.get(d) });
  add(`${k}.beat`, 'lfo', g, 'Rate', u8(synced), K.sync, ion[2], mic[2], { hidden: (d) => !!on.get(d) });
  add(`${k}.reset`, 'lfo', g, 'Reset', reset, list('reset'), ion[3], mic[3]);
  if (i < 2) add(`${k}.m1`, 'lfo', g, 'M1 wheel to depth', u8(0x90 + i), K.pct, 0x106 + i, [0x6c, 0x70][i]);
  else { add('sh.in', 'lfo', g, 'Input', u8(0x92), list('sh'), 0x108, 0x74); add('sh.smooth', 'lfo', g, 'Smoothing', bits(0x96, 1, 7), { ...K.pct, min: 1 }, 0x109, 0x75); }
});

export const SLOTS = 12;
for (let i = 0; i < SLOTS; i++) {
  const put = (key, label, where, kind, ion, field, more) => add(`m${i + 1}.${key}`, 'mod', 'Modulation', label, where, kind, ion + i, null, { slot: i, field, ...more });
  put('src', 'Source', u8(0xa7 + i), list('source'), 0x500, 0);
  put('dst', 'Destination', u8(0xb3 + i), list('dest'), 0x50c, 1);
  put('lvl', 'Level', s16(0xbf + 2 * i), K.level10, 0x518, 2, { step: 10 });
  put('off', 'Offset', s16(0xd7 + 2 * i), K.level10, 0x524, 3, { step: 10 });
}
/** The Micron's number for a field of a slot: it counts the slots its program has. */
export const slotNumber = (rank, field) => 0xb4 + 4 * rank + field;

add('t.in', 'track', 'Tracking generator', 'Input', u8(0xef), list('track'), 0x531, 0x76);
add('t.points', 'track', 'Tracking generator', 'Points', u8(0xf0), by(opts(I.points), opts(M.points)), 0x530, 0x78, { relayout: true });
export const PRESET_AT = 0x112, POINTS_AT = 0xf1;
add('t.preset', 'track', 'Tracking generator', 'Preset', u8(PRESET_AT), by(null, opts(M.preset)), undefined, 0x77);
range(-16, 16).forEach((p) => add(`t.${p + 16}`, 'track', 'Points', p ? `${sign(p)}${p}` : 'Center', s8(POINTS_AT + 16 + p), K.spct, 0x532 + 16 + p, 0x79 + 16 + p, { point: p, hidden: (d) => !d[0xf0] && Math.abs(p) > 12 }));
/** Puts the points of a preset into a program: nothing for 0, the points as they are. */
export function applyPreset(d) { const p = d[PRESET_AT]; if (p > 0 && p < 10) D.TRACK_PRESETS[d[0xf0] ? 1 : 0][p - 1].forEach((v, i) => { d[POINTS_AT + i] = v & 255; }); }

// ---------------------------------------------------------------- effects
// The first effect: type, mix and seven bytes whose meaning goes by the type. Bit 0 of "tempo sync" is 0 for on.
export const FXK = {
  p: K.pct, s: K.spct, rate: K.fxrate, shape: by(opts(I.fxShape), opts(M.fxShape)), stages: by(opts(I.fxStages), opts(M.fxStages.map((t) => t.replace(' phaser', '')))),
  sync: by(opts(I.fxSync), ordered(M.tempoSync, [1, 0])), synth: by(opts(I.fxSynth), opts(M.fxSynth)), analysis: by(opts(I.fxAnalysis), opts(M.fxAnalysis)),
  ms: num(1, 80, (v) => `${v} ms`),
};
const sweep = (second, feedback = 's') => [['Feedback', feedback], [second, 'p'], ['LFO rate', 'rate'], ['LFO depth', 'p'], ['LFO shape', 'shape']];
export const FX1 = [
  [],
  [...sweep('Notch frequency'), ['Stages', 'stages'], ['Tempo sync', 'sync']],
  [...sweep('Notch frequency', 'p'), ['Tempo sync', 'sync']],
  [...sweep('Manual delay'), ['Tempo sync', 'sync']],
  [...sweep('Manual delay'), ['Tempo sync', 'sync']],
  [...sweep('Manual delay', 'p'), ['Tempo sync', 'sync']],
  [['Analysis gain', 's'], ['Sibilance boost', 'p'], ['Decay', 'p'], ['Band shift', 's'], ['Synth signal', 'synth'], ['Analysis signal', 'analysis'], ['Analysis mix', 'p']],
  [['Delay time', 'ms'], ['Regeneration', 'p']], // the Ion only
];
const FX = 0x117, ARGS = 0x119, FX_BEAT = 0x120;
const syncAt = (d) => FX1[d[FX]]?.findIndex(([, k]) => k === 'sync') ?? -1;
/** True while the effect's LFO runs at its own rate. */
const ownRate = (d) => { const i = syncAt(d); return i < 0 || !!d[ARGS + i]; };
const limits = (type, i) => { const k = FXK[FX1[type]?.[i]?.[1]]; if (!k) return null; const x = k.ion ?? k; return x.options ? [0, x.options.length - 1] : [x.min, x.max]; };
/** The byte that stands for the place in the Micron's list turned round. */
const turned = (type, i) => FX1[type]?.[i]?.[1] === 'sync';
/** Another first effect: its bytes stay as far as the new type allows, as on the units. */
export function setFx1(d, type, unit) {
  if (type === d[FX]) return;
  const old = d[FX], keep = Array.from({ length: 7 }, (_, i) => { const v = (d[ARGS + i] << 24) >> 24; return unit !== 'ion' && turned(old, i) ? (v ? 0 : 1) : v; }); // the Micron keeps the places in its lists
  d[FX] = type;
  keep.forEach((v, i) => {
    const r = limits(type, i), kind = FX1[type]?.[i]?.[1];
    if (!r) { if (unit !== 'ion') d[ARGS + i] = v & 255; return; }
    const x = Math.max(r[0], Math.min(r[1], v));
    d[ARGS + i] = (unit !== 'ion' && kind === 'sync' ? (x ? 0 : 1) : x) & 255;
  });
  if (d[FX_BEAT] > 24) d[FX_BEAT] = 0;
}
const fxView = (d, i, unit) => { const [label, kind] = FX1[d[FX]]?.[i] ?? []; return !kind || (kind === 'rate' && !ownRate(d)) ? { hidden: true } : { label, ...(FXK[kind][unit] ?? FXK[kind]) }; };
add('fx.type', 'fx', 'Effect 1', 'Type', { at: FX, get: (d) => d[FX], set: null }, by(opts(I.fxType), opts(M.fx1)), 0xa01, 0xe7, { relayout: true, fx: 1 });
add('fx.mix', 'fx', 'Effect 1', 'Mix', s8(0x118), { min: -100, max: 100, format: (v) => (v ? `${Math.abs(v)}% ${v < 0 ? 'dry' : 'wet'}` : '50-50%') }, 0xa02);
add('fx.mix', 'out', 'Drive, level', 'Effect mix', { at: 0x118, get: (d) => Math.trunc(((d[0x118] << 24) >> 24) / 2), set: (d, v) => { d[0x118] = (2 * v) & 255; } }, by(null, num(-50, 50, (v) => `${50 - v}% dry, ${50 + v}% wet`)), undefined, 0x41);
for (let i = 0; i < 7; i++) add(`fx.${i + 1}`, 'fx', 'Effect 1', `Parameter ${i + 1}`, s8(ARGS + i), num(-100, 127), 0xa03 + i, 0xe8 + i, { arg: i, view: (d, unit) => fxView(d, i, unit) });
add('fx.beat', 'fx', 'Effect 1', 'LFO rate', u8(FX_BEAT), K.sync, null, 0xef, { hidden: ownRate });

// The Micron's second effect
const FX2 = 0x122, PLACE2 = [s16(0x5b), s16(0x5d), s16(0x87), s16(0x89), u8(0x8b)];
const ms = (max) => num(1, max, (v) => `${v} ms`), SYNC2 = opts(M.fx2Sync), REVERB = [['Diffusion', K.pct], ['Decay', K.pct], ['Brightness', K.pct], ['Color', K.pct]];
const BEAT2 = { options: M.fx2Time.map((t, i) => [12 + i, t]) };
export const FX2_LIST = [[], [['Delay time', ms(680)], ['Regeneration', K.pct], ['Brightness', K.pct], ['Tempo sync', SYNC2], ['Delay time', BEAT2]], [['Delay time', ms(340)], ['Regeneration', K.pct], ['Brightness', K.pct], ['Tempo sync', SYNC2], ['Delay time', BEAT2]], [['Delay left', ms(340)], ['Regeneration', K.pct], ['Brightness', K.pct], ['Delay right', ms(340)]], REVERB, REVERB, REVERB];
export function setFx2(d, type) {
  if (type === d[FX2]) return;
  d[FX2] = type;
  (FX2_LIST[type] ?? []).forEach(([, k], i) => { const v = PLACE2[i].get(d), lo = k.options ? k.options[0][0] : k.min, hi = k.options ? k.options.at(-1)[0] : k.max; PLACE2[i].set(d, Math.max(lo, Math.min(hi, v))); });
}
add('fx.bal', 'fx', 'Both effects', 'Balance', s8(0x121), by(null, num(-50, 50, (v) => `${50 - v}% fx1, ${50 + v}% fx2`)), undefined, 0xe6);
add('fz.type', 'fx', 'Effect 2', 'Type', { at: FX2, get: (d) => d[FX2], set: null }, by(null, opts(M.fx2)), undefined, 0xf5, { relayout: true, fx: 2 });
PLACE2.forEach((where, i) => add(`fz.${i + 1}`, 'fx', 'Effect 2', `Parameter ${i + 1}`, where, by(null, num(0, 1000)), undefined, 0xf6 + i, { plain: true, view: (d) => { const [label, k] = FX2_LIST[d[FX2]]?.[i] ?? [], tempo = label === 'Delay time' && d[0x89 + 1] === 1; return !k || (label === 'Delay time' && (i === 4) !== tempo) ? { hidden: true } : { label, ...k }; } }));

// ---------------------------------------------------------------- the Ion's arpeggiator
add('a.on', 'arp', 'Arpeggiator', 'Arpeggiator', bits(0x9f, 6, 2), by({ options: [[1, 'off'], [0, 'on'], [2, 'latch']] }), 0x206);
add('a.pat', 'arp', 'Arpeggiator', 'Pattern', bits(0x9d, 0, 5), by(opts(I.arp)), 0x200);
add('a.len', 'arp', 'Arpeggiator', 'Length', bits(0x9e, 0, 4, -2), by(num(2, 16)), 0x202);
add('a.range', 'arp', 'Arpeggiator', 'Octave range', bits(0x9e, 4, 4), by(num(0, 4)), 0x203);
add('a.span', 'arp', 'Arpeggiator', 'Octave span', bits(0x9f, 0, 3), by(opts(I.arpSpan)), 0x204);
add('a.order', 'arp', 'Arpeggiator', 'Note order', bits(0x9f, 3, 3), by(opts(I.arpOrder)), 0x205);
add('a.mult', 'arp', 'Tempo', 'Tempo multiplier', bits(0x9d, 5, 3), by(opts(I.arpTempo)), 0x201);
add('a.tempo', 'arp', 'Tempo', 'Program tempo', u16(0xa0), by(num(500, 2500, (v) => `${(v / 10).toFixed(1)} bpm`)), 0x207, undefined, { step: 10 });

// ---------------------------------------------------------------- the Micron's category and knobs
export const CATEGORY_AT = 0x17, ID_AT = 0x124, NAME2_AT = 0x128; // a Micron program ends with its number and its name once more
add('g.cat', 'voice', 'Program', 'Category', u8(CATEGORY_AT), by(null, opts(M.category, 2)), undefined, 0x9a, { plain: true });
const SKIP_KNOBS = new Set([0x9a, 0x9b, 0x9c, 0x9d]);
['x', 'y', 'z'].forEach((k, i) => add(`g.${k}`, 'voice', 'Program', `Knob ${k}`, u8(0x63 + i), by(null, { knobs: true }), undefined, 0x9b + i, { plain: true }));

/** Every number a knob can stand for: the settings, then the slots' fields and the effects as the unit counts them. */
export function knobChoices(names) {
  const out = names.map((t, i) => [i, t.replace(/ +/g, ' ')]).filter(([i]) => !SKIP_KNOBS.has(i));
  for (let s = 0; s < SLOTS; s++) ['source', 'destination', 'level', 'offset'].forEach((f, k) => out.push([slotNumber(s, k), `Mod ${s + 1}: ${f}`]));
  out.push([0xe6, 'FX: balance'], [0xe7, 'FX1: type'], ...range(0, 7, (i) => [0xe8 + i, `FX1: parameter ${i + 1}`]), [0xf5, 'FX2: type'], ...range(0, 4, (i) => [0xf6 + i, `FX2: parameter ${i + 1}`]));
  return out.filter(([v]) => v < 256);
}

export const BEATS = K.sync.mic.options.map(([, t], i) => [i, t]), LFO_RATE = K.fxrate.mic, NOTES = [...'C Db D Eb E F Gb G Ab A Bb B'.split(' ')];

const LISTS = { sh: 'sh.in', track: 't.in', source: /^m\d+\.src$/, knobs: /^g\.[xyz]$/ };
/** The settings of a unit: 'ion', 'micron' or 'miniak', each with its text and the number that changes it. */
export function rowsFor(unit) {
  const ion = unit === 'ion', own = unit === 'miniak' ? D.MINIAK_LIST : {}, knobs = ion ? null : knobChoices(own.knobs ?? M.knobs);
  return ROWS.filter((r) => (ion ? r.ion !== undefined : r.mic !== undefined)).map((r) => {
    const { kind, view, ion: a, mic: b, ...rest } = r;
    let spec = ('ion' in kind || 'mic' in kind) ? (ion ? kind.ion : kind.mic) : kind;
    if (spec.knobs) spec = { options: knobs };
    for (const [name, want] of Object.entries(LISTS)) if (own[name] && name !== 'knobs' && (want instanceof RegExp ? want.test(r.key) : want === r.key)) spec = opts(own[name]);
    const side = ion ? 'ion' : 'mic';
    const row = { ...rest, ...spec, nrpn: ion ? a : b, view: view ? (d) => view(d, side) : undefined };
    if (r.fx) row.set = r.fx === 1 ? (d, v) => setFx1(d, v, unit) : setFx2;
    return row;
  });
}
/** The value a Micron takes: the place in its list, or the number itself (a row with `plain` takes the number of a list too). */
export const placeOf = (options, v) => { const i = options.findIndex(([x]) => x === v); return i < 0 ? null : i; };
