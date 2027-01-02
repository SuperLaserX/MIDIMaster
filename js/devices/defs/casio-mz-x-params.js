// Casio MZ-X500 and MZ-X300: the settings of the user memory, from Casio's MIDI Implementation (chapters 13 to 26); docs/devices/casio-mz-x500.md.
// The document gives no memory layout: a page's data is an image of our own with one place for each parameter (casio-image.js).
import { readParam, writeParam } from '../../core/model/memmap.js';
import { noteName } from '../../core/ui/stepgrid.js';
import { casioCodec } from './casio-codec.js';
import { imageKit, placeOf, stored, put } from './casio-image.js';
import { DSP as PX_DSP } from './casio-px-5s-params.js';

export { stored, put };
export const X = casioCodec([0x17, 0x02]); // the bytes of the PX-5S
export const USER = 1; // the only memory area of the document
export const CAT = { tone: 0x03, melody: 0x05, drums: 0x06, hex: 0x09, split: 0x0c, wave: 0x0e };

const range = (n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(i));
const list = (...names) => names.map((l, i) => [i, l]), plus = (v) => `${v > 0 ? '+' : ''}${v}`;
const ONOFF = list('Off', 'On'), KEYS = range(128, (v) => [v, noteName(v)]);

// A block number has two parts here (layer or key, then step): the image keeps them as one number.
const HIGH = 14, joined = (a, b = 0) => a | (b << HIGH), parts = (v) => [v & 0x3fff, v >> HIGH];
const M = {
  askParam: (p, count) => X.askParam({ ...p, blocks: parts(p.blocks[0]) }, count), setParam: (p, v, bits) => X.setParam({ ...p, blocks: parts(p.blocks[0]) }, v, bits),
  readParam: (raw) => { const m = X.readParam(raw); return m && { ...m, blocks: [joined(m.blocks[0], m.blocks[1]), 0, m.blocks[2], m.blocks[3]] }; },
};
/** One message has 48 bytes at most, 25 of them around the values. */
const kit = imageKit(M, (bits) => Math.min(16, Math.floor(23 / Math.ceil(bits / 7)))), { Image } = kit;
export const ask = (im, number) => kit.askAll(im, USER, number);
export const write = (im, d, number) => ask(im, number).map(({ r, index, count }) => M.setParam({ cat: r.cat, mem: USER, number, blocks: [r.block], param: r.param, index }, range(count, (i) => stored(d, r, index + i)), r.bits));
export const take = (im, d, raw, number) => kit.take(im, d, raw, USER, number);
/** The place a message asks for (X.readParam), or undefined. */
export const placeIn = (im, m) => im.byPlace.get(placeOf(m.cat, m.param, joined(m.blocks[0], m.blocks[1])));
export const reader = kit.reader;

// ------------------------------------------------------------------ the DSP effect of a tone
const WAH = list('LPF', 'C-Wah', 'V-Wah', 'Fat Wah', 'Light Wah', 'Heavy Wah');
const AMPS = list('Bypass', 'PR Combo', 'RV Combo', 'JC Combo', 'TW Combo', 'DX Combo', 'AC Combo', 'MT Combo', 'BG Combo', 'MS Stack', 'TR Stack', 'SL Stack', 'RF Stack', 'EV Stack', 'Bass Combo1', 'Bass Combo2', 'Bass Stack');
/** As on the PX-5S; the Distortion has a wah type and other amps, the Delay a shorter list of note lengths. */
export const DSP = PX_DSP.map((t) => (t[0] === 'Distortion' ? [t[0], 'Gain', 'Level', 'Low', 'High', ['Wah type', WAH], ['Wah depth', 'signed'], 'Wah manual', ['Routing', list('Distortion', 'Wah', 'Wah to distortion', 'Distortion to wah')], ['Amp', AMPS], 'Wet level', 'Dry level']
  : t[0] === 'Delay' ? t.map((x) => (x[0] === 'Tempo sync' ? [x[0], x[1].slice(0, 7)] : x)) : t));
const VALUES = 32, USED = 12, nearest = (l, v) => l.reduce((a, b) => (Math.abs(b[0] - v) < Math.abs(a[0] - v) ? b : a))[0];
/** A starting point of a type: levels up, the rest in the middle. The document has no values of the unit's own. */
const dspStart = (type) => range(VALUES, (i) => { const x = DSP[type]?.[i + 1], label = Array.isArray(x) ? x[0] : x ?? '', o = Array.isArray(x) && Array.isArray(x[1]) ? x[1] : null; return o ? (/gain|Pitch|Fine/.test(label) ? 64 : o[0][0]) : /Wet|Input/.test(label) ? 127 : 64; });
function dsp(im, section) {
  const type = im.run(CAT.tone, 0x4e, 14), values = im.run(CAT.tone, 0x4f, 7, 0, VALUES), how = (d, i) => DSP[stored(d, type)]?.[i + 1];
  im.dsp = { type, values };
  im.add(CAT.tone, 0x4e, 14, 'Type', 'DSP effect', { at: type, section, options: DSP.map((x, i) => [i, i ? `${String(i).padStart(2, '0')} ${x[0]}` : 'Off']), relayout: true, get: (d) => stored(d, type), set: (d, v) => { if (stored(d, type) === v) return; put(d, type, 0, v); dspStart(v).forEach((x, i) => put(d, values, i, x)); } });
  for (let i = 0; i < USED; i++) im.add(CAT.tone, 0x4f, 7, `Value ${i + 1}`, 'DSP effect', { at: values, index: i, section, start: 64, plain: true,
    get: (d) => { const v = stored(d, values, i), h = how(d, i); return Array.isArray(h?.[1]) ? nearest(h[1], v) : v; }, set: (d, v) => { put(d, values, i, v); },
    dynamic: (d) => { const h = how(d, i); if (!h) return { hidden: true }; const [label, x] = Array.isArray(h) ? h : [h]; return { hidden: false, label, ...(Array.isArray(x) ? { options: x } : x === 'signed' ? { format: (v) => plus(v - 64), parse: (t) => { const n = Number.parseInt(t, 10); return Number.isFinite(n) ? n + 64 : null; } } : {}) }; } });
}

// ------------------------------------------------------------------ tone
const WAVES = [...list('Sine', 'Triangle', 'Saw up', 'Saw down', 'Pulse 1:3', 'Pulse 2:2', 'Pulse 3:1'), [15, 'Of the tone']];
const cents = { format: (v) => `${plus(Math.round((v * 1000) / 512) / 10)} cents`, parse: (t) => { const n = Number.parseFloat(t); return Number.isFinite(n) ? Math.round((n * 512) / 100) : null; } };
function toneImage() {
  const im = new Image(), T = CAT.tone, c = { centre: 64 }, main = { section: 'tone' }, s = { section: 'sound' }, l = { section: 'lfo' };
  im.nameField = im.name(T, 0x00);
  im.add(T, 0x29, 7, 'Level', 'Tone', { ...main, start: 100 }); im.add(T, 0x27, 3, 'Octave', 'Tone', { ...main, centre: 4, min: -2, max: 2 });
  im.add(T, 0x49, 4, 'Stretch tuning', 'Tone', { ...main, options: list('Off', 'Piano 1', 'Piano 2', 'Piano 3', 'Piano 4', 'Piano 5', 'E. Piano 1', 'E. Piano 2') });
  im.add(T, 0x26, 2, 'Release by velocity of', 'Tone', { ...main, options: list('Key off', 'Key on', 'Both') });
  im.add(T, 0x4b, 1, 'Dynamic panning', 'Tone', { ...main, options: ONOFF }); im.add(T, 0x4c, 1, 'Pan position', 'Tone', { ...main, options: list('Before the DSP effect', 'After the DSP effect'), start: 1 });
  im.add(T, 0x5e, 2, 'Portamento', 'Portamento', { ...main, options: list('Off', 'On', 'Legato') }); im.add(T, 0x5d, 7, 'Time', 'Portamento', main); im.add(T, 0x5f, 1, 'Legato', 'Portamento', { ...main, options: ONOFF });
  im.add(T, 0x31, 7, 'Chorus send', 'Sends', main); im.add(T, 0x33, 7, 'Delay send', 'Sends', main); im.add(T, 0x32, 7, 'Reverb send', 'Sends', { ...main, start: 40 });
  im.add(T, 0x0c, 8, 'Cutoff', 'Filter', { ...s, centre: 128 }); im.add(T, 0x0d, 8, 'Resonance', 'Filter', { ...s, centre: 128 }); im.add(T, 0x04, 7, 'Velocity sense', 'Filter', { ...s, ...c, start: 63 }); im.add(T, 0x0e, 7, 'Envelope depth', 'Filter', { ...s, start: 127 });
  im.add(T, 0x05, 7, 'Velocity sense', 'Amp', { ...s, ...c, start: 63 });
  const lfo = (g, at, x = {}) => ['Delay', 'Rise', 'Depth', 'Modulation depth'].forEach((n, i) => im.add(T, at + i, 7, n, g, { ...l, ...c, ...(i === 3 ? x : {}) }));
  im.add(T, 0x34, 4, 'Waveform', 'Pitch LFO', { ...l, options: WAVES, start: 15 }); im.add(T, 0x35, 7, 'Rate', 'Pitch LFO', { ...l, ...c }); lfo('Pitch LFO', 0x36, { start: 8 });
  im.add(T, 0x3b, 4, 'Waveform', 'Filter and amp LFO', { ...l, options: WAVES, start: 15 }); im.add(T, 0x3c, 7, 'Rate', 'Filter and amp LFO', { ...l, ...c }); lfo('Filter LFO', 0x3d); lfo('Amp LFO', 0x42);
  dsp(im, 'effect');
  return im;
}

// ------------------------------------------------------------------ Hex Layer
export const LAYERS = 6;
const FILTERS = [[3, 'LPF1'], [4, 'LPF2'], [0, 'LPF3'], [2, 'BPF'], [1, 'HPF']], STAGES = ['Initial', 'Attack', 'Decay 1', 'Decay 2', 'Decay 3', 'Release 1', 'Release 2'], FOUR = ['Initial', 'Attack', 'Decay', 'Release'];
const NUMBERED = 'Stage names as on the PX-5S: the document only numbers them.';
function hexImage() {
  const im = new Image(), H = CAT.hex, all = { section: 'all' };
  im.add(H, 0x2d, 7, 'Volume of all layers', 'Layers together', { ...all, start: 100 }); im.add(H, 0x2e, 5, 'Detune', 'Layers together', all); im.add(H, 0x30, 2, 'Mode', 'Layers together', { ...all, options: list('Normal', 'Mono', 'Bass synth') });
  const lock = im.run(H, 0x2f, 1, 0, 3); for (let i = 0; i < 3; i++) im.add(H, 0x2f, 1, `Pitch lock ${i + 1}`, 'Layers together', { ...all, at: lock, index: i, options: ONOFF, help: `Layers ${2 * i + 1} and ${2 * i + 2}, as on the PX-5S: the document only numbers the three locks` });
  for (let b = 0; b < LAYERS; b++) {
    const x = { section: `l${b}`, block: b }, g = (t) => `Layer ${b + 1}: ${t}`, key = { options: KEYS, control: 'list' }, add = (param, bits, label, group, y) => im.add(H, param, bits, label, g(group), { ...x, ...y });
    add(0x00, 1, 'On', 'Layer', { options: ONOFF, start: b ? 0 : 1 }); add(0x03, 1, 'Starts at', 'Layer', { options: list('Key on', 'Key off') });
    add(0x04, 7, 'Lowest key', 'Layer', key); add(0x05, 7, 'Highest key', 'Layer', { ...key, start: 127 }); add(0x06, 7, 'Lowest velocity', 'Layer', { input: 'number' }); add(0x07, 7, 'Highest velocity', 'Layer', { input: 'number', start: 127 });
    add(0x11, 3, 'Octave', 'Pitch', { centre: 4, min: -2, max: 2 }); add(0x0f, 7, 'Coarse tune', 'Pitch', { centre: 64 }); add(0x10, 16, 'Fine tune', 'Pitch', { signed: true, min: -256, max: 255, ...cents });
    add(0x12, 8, 'Key follow', 'Pitch', { centre: 128, start: 64 }); add(0x13, 7, 'Key follow base', 'Pitch', { ...key, start: 60 }); add(0x16, 5, 'Split shift', 'Pitch', { centre: 12, min: -12, max: 12 });
    add(0x17, 3, 'Type', 'Filter', { options: FILTERS }); add(0x18, 7, 'Cutoff', 'Filter', { start: 127 }); add(0x19, 7, 'Resonance', 'Filter', {}); add(0x1a, 7, 'Velocity sense', 'Filter', { start: 127 }); add(0x1d, 7, 'Envelope depth', 'Filter', { start: 127 }); add(0x0d, 8, 'LFO depth', 'Filter', { start: 128 }); add(0x2b, 7, 'Decay time key follow', 'Filter', { centre: 64 });
    add(0x20, 7, 'Volume', 'Amp', { start: 100 }); add(0x21, 7, 'Pan', 'Amp', { centre: 64 }); add(0x22, 7, 'Velocity sense', 'Amp', { start: 127 }); add(0x0e, 8, 'LFO depth', 'Amp', { start: 128 }); add(0x2c, 7, 'Decay time key follow', 'Amp', { centre: 64 });
    for (const [t, low, high] of [['Filter', 0x1b, 0x27], ['Amp', 0x23, 0x29]]) { add(low, 8, 'Low key follow', t, { centre: 128, lineStart: true, keepNext: true }); add(low + 1, 7, 'Below key', t, { ...key, start: 60 }); add(high, 8, 'High key follow', t, { centre: 128, lineStart: true, keepNext: true }); add(high + 1, 7, 'Above key', t, { ...key, start: 60 }); }
    add(0x08, 1, 'DSP', 'Sends', { options: ONOFF, start: 1 }); add(0x0a, 7, 'Chorus send', 'Sends', { start: 127 }); add(0x0b, 7, 'Delay send', 'Sends', { start: 127 }); add(0x09, 7, 'Reverb send', 'Sends', { start: 127 });
    for (const [t, at, names] of [['Pitch', 0x14, FOUR], ['Filter', 0x1e, STAGES], ['Amp', 0x25, STAGES]]) {
      const lines = names.map((n, i) => { const y = { block: joined(b, i) }; return [add(at + 1, 7, `${n} time`, `${t} envelope`, { ...y, lineStart: true, keepNext: true }), add(at, t === 'Pitch' ? 15 : 7, `${n} level`, `${t} envelope`, { ...y, ...(t === 'Pitch' ? { centre: 256, min: -256, max: 255 } : { start: i && i < 5 ? 127 : 0 }) })]; });
      im.info[g(`${t} envelope`)] = { note: NUMBERED, envelope: { times: lines.slice(1).map((q) => q[0].key), levels: lines.slice(1).map((q) => q[1].key), start: lines[0][1].key, sustain: t === 'Pitch' ? 1 : 3, ...(t === 'Pitch' ? { bipolar: true, level: (v) => (v + 256) / 511 } : {}) } };
    }
  }
  return im;
}

// ------------------------------------------------------------------ drum kit: a table of 128 keys
const BI = { centre: 128 };
export const DRUM_COLUMNS = [
  ['vol', 'Volume', 0x09, 7, { start: 127 }], ['pan', 'Pan', 0x0a, 7, { centre: 64 }], ['coarse', 'Coarse tune'], ['fine', 'Fine tune'],
  ['group', 'Group', 0x00, 7, { options: [[0, 'Off'], ...range(15, (i) => [i + 1, String(i + 1)])] }, 'One key of a group sounds at a time'], ['off', 'Note off', 0x02, 1, { options: ONOFF }],
  ['cut', 'Cutoff', 0x06, 8, BI], ['res', 'Resonance', 0x07, 8, BI], ['dsp', 'DSP', 0x0e, 1, { options: ONOFF, start: 1 }], ['cho', 'Chorus', 0x0b, 7, {}], ['del', 'Delay', 0x0d, 7, {}], ['rev', 'Reverb', 0x0c, 7, { start: 40 }],
  ...[['Amp', 'a', 0x17], ['Filter', 'f', 0x12]].flatMap(([t, k, at]) => ['initial level', 'attack time', 'attack level', 'decay time', 'decay level'].map((n, i) => [`${k}${i}`, `${t} ${n}`, at + i, 8, BI])),
  ['fd', 'Filter envelope depth', 0x08, 7, { start: 127 }],
].map(([key, label, param, bits, x, help]) => ({ key, label, param, bits, x, help }));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/** A pitch of the document: 512 steps to a semitone, two's complement. */
const pitch = (at) => { const x = (d) => { const v = stored(d, at); return v > 32767 ? v - 65536 : v; }, semi = (d) => clamp(Math.round(x(d) / 512), -64, 63), rest = (d) => clamp(x(d) - 512 * semi(d), -256, 255), set = (d, s, f) => put(d, at, 0, (512 * s + f + 65536) % 65536); return { coarse: { min: -64, max: 63, format: plus, get: semi, set: (d, v) => set(d, v, rest(d)) }, fine: { min: -256, max: 255, ...cents, get: rest, set: (d, v) => set(d, semi(d), v) } }; };
function drumImage() {
  const im = new Image(); im.keys = range(128, () => ({}));
  for (let n = 0; n < 128; n++) for (const c of DRUM_COLUMNS) {
    const label = `${noteName(n)} ${c.label}`, x = { section: 'keys', block: n };
    if (c.key === 'fine') continue;
    if (c.key === 'coarse') { const at = im.run(CAT.drums, 0x03, 16, n), t = pitch(at); for (const [k, l] of [['coarse', 'Coarse tune'], ['fine', 'Fine tune']]) { const p = im.add(CAT.drums, 0x03, 16, `${noteName(n)} ${l}`, 'Keys', { ...x, at, ...t[k] }); p.key = `n${n}${k}`; im.keys[n][k] = p; } continue; }
    const p = im.add(CAT.drums, c.param, c.bits, label, 'Keys', { ...x, ...c.x }); p.key = `n${n}${c.key}`; im.keys[n][c.key] = p;
  }
  return im;
}

// ------------------------------------------------------------------ splits and waves
const key = { options: KEYS, control: 'list' };
function melodyImage() {
  const im = new Image();
  for (let i = 0; i < 8; i++) { const g = `Split ${i + 1}`, x = { block: i }; im.add(CAT.melody, 0x07, 7, 'Lowest key', g, { ...x, ...key }); im.add(CAT.melody, 0x08, 7, 'Highest key', g, { ...x, ...key, start: 127 }); im.add(CAT.melody, 0x05, 7, 'Lowest velocity', g, { ...x, input: 'number' }); im.add(CAT.melody, 0x06, 7, 'Highest velocity', g, { ...x, input: 'number', start: 127 }); }
  return im;
}
function splitImage() {
  const im = new Image();
  for (let i = 0; i < 16; i++) { const g = `Split ${i + 1}`, x = { block: i }; im.add(CAT.split, 0x1d, 7, 'Lowest key', g, { ...x, ...key }); im.add(CAT.split, 0x1e, 7, 'Highest key', g, { ...x, ...key, start: 127 }); im.add(CAT.split, 0x22, 8, 'Level', g, { ...x, start: 128, format: (v) => `x ${(v / 128).toFixed(2)}`, parse: (t) => { const n = Number.parseFloat(String(t).replace(/^x\s*/i, '')); return Number.isFinite(n) ? Math.round(n * 128) : null; } }); }
  return im;
}
function waveImage() {
  const im = new Image(), at = im.run(CAT.wave, 0x01, 16), t = pitch(at);
  im.add(CAT.wave, 0x06, 7, 'Original key', 'Wave', { ...key, start: 60 });
  im.add(CAT.wave, 0x01, 16, 'Coarse tune', 'Wave', { at, ...t.coarse }).key = 'coarse'; im.add(CAT.wave, 0x01, 16, 'Fine tune', 'Wave', { at, ...t.fine }).key = 'fine';
  return im;
}
export const IMAGES = { tone: toneImage(), hex: hexImage(), drums: drumImage(), melody: melodyImage(), split: splitImage(), wave: waveImage() };
export const keyOfCat = (cat) => Object.keys(CAT).find((k) => CAT[k] === cat) ?? null;
export { readParam, writeParam };
