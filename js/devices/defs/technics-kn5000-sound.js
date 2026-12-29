// Technics SX-KN5000: the 40 user sounds and the user drum kit (block 38 of the unit), every setting with the texts of the display.
//   sound 470 bytes: common 0-101, tones 102 + 81 t, waveforms 426 + 11 t. Kit: head 39 bytes, 128 keys of two bytes, 128 drum
//   sounds of 80 bytes. How each byte was found: docs/devices/technics-kn5000.md.
import * as D from './technics-kn5000-data.js';
import { noteName, panText } from './technics-kn5000-params.js';

export const SOUND_SIZE = 470, SOUNDS = 40, KIT_SIZE = 39 + 256, DRUM_SIZE = 80, BANK_SIZE = 29354, DRUM_NAME = 13;
const KIT_AT = 0x4980, DRUMS_AT = KIT_AT + KIT_SIZE, CHECK_AT = 0x72a8;
export const soundAt = (n) => 16 + SOUND_SIZE * n, drumAt = (n) => DRUMS_AT + DRUM_SIZE * n, kitAt = () => KIT_AT;
/** The place of a user sound on the unit: MEMORY A 1 to 20, MEMORY B 1 to 20. */
export const soundPlace = (n) => `${n < 20 ? 'A' : 'B'} ${(n % 20) + 1}`;
const HEAD = [...'KN5000 SOUND RAM'].map((c) => c.charCodeAt(0));
/** The bank as the unit keeps it: its head and the check word behind the drum sounds (the sum of the 40 sounds, turned over). */
export function sealBank(b) { b.set(HEAD); let s = 0; for (let i = 16; i < KIT_AT; i += 2) s += b[i] | (b[i + 1] << 8); s = ~s & 0xffff; b[CHECK_AT] = s & 255; b[CHECK_AT + 1] = s >> 8; return b; }
export const isBank = (b) => b?.length === BANK_SIZE && HEAD.every((c, i) => b[i] === c);

const list = (names, from = 0) => names.map((n, i) => [i + from, n]), sign = (v) => (v > 0 ? `+${v}` : `${v}`), OFF_ON = [[0, 'Off'], [1, 'On']];
const NO_PAGE = 'The display of the unit has no page for this value.';
const num = (key, label, offset, max, more = {}) => ({ key, label, offset, min: 0, max, ...more });
const pm = (key, label, offset, by = 50, more = {}) => ({ key, label, offset, signed: true, min: -by, max: by, format: sign, ...more });
const pick = (key, label, offset, options, more = {}) => ({ key, label, offset, options, ...more });
const flag = (key, label, offset, shift, more = {}) => pick(key, label, offset, OFF_ON, { shift, bits: 1, control: 'switch', ...more });
const note = (key, label, offset, more = {}) => num(key, label, offset, 127, { format: noteName, control: 'list', ...more });
const raw = (offset, more) => num(`raw${offset}`, `Byte ${offset}`, offset, 255, { input: 'number', help: NO_PAGE, group: 'Not on the display', ...more });
/** A list that also shows a value outside it. */
const open = (p) => ({ ...p, dynamic: (d, ctx) => { const o = p.dynamic?.(d, ctx) ?? {}, opts = o.options ?? p.options, v = (d[p.offset] >> (p.shift ?? 0)) & ((2 ** (p.bits ?? 8)) - 1); return o.hidden || opts.some(([x]) => x === v) ? o : { ...o, options: [...opts, [v, `Value ${v}`]] }; } });

// ------------------------------------------------------------------ waveforms: number, and bank in the upper bits of a second byte
// Their names are in a chip of the unit that is not in its updates. Every reference that a sound of the unit has is a good one:
// the lists offer those of the bank in the editor.
const refs = { waves: new Map(), tones: new Map(), drumTones: new Map() };
const key2 = (a, b) => a | (b << 8), refText = (v) => `Waveform ${((v >> 8) & 15) * 128 + (v & 127)}, bank ${(v >> 14) + 1}`, toneText = (v) => `Tone ${((v >> 8) & 15) * 128 + (v & 127)}, bank ${(v >> 14) + 1}`;
export function learnBank(bank) {
  for (const m of Object.values(refs)) m.clear(); if (!bank) return;
  const wave = (d, o, by) => { for (let i = 0; i < 4; i++) { const v = key2(d[o + 3 + 2 * i], d[o + 4 + 2 * i]); if (!refs.waves.has(v)) refs.waves.set(v, by); } };
  const name = (b, o, n) => String.fromCharCode(...b.subarray(o, o + n)).replace(/_/g, ' ').trim();
  for (let n = 0; n < SOUNDS; n++) { const s = bank.subarray(soundAt(n), soundAt(n + 1)), by = name(s, 0, 16); for (let t = 0; t < 4; t++) { if (!((s[17] >> (2 * t)) & 1)) continue; wave(s, 426 + 11 * t, by); const v = key2(s[104 + 81 * t], s[105 + 81 * t]); if (!refs.tones.has(v)) refs.tones.set(v, { by, block: s.slice(426 + 11 * t, 437 + 11 * t) }); } }
  for (let n = 0; n < 128; n++) { const s = bank.subarray(drumAt(n), drumAt(n + 1)), by = name(s, 0, DRUM_NAME); for (let t = 0; t < 2; t++) { if (!((s[13] >> (2 * t)) & 1)) continue; wave(s, 58 + 11 * t, by); const v = key2(s[17 + 21 * t], s[18 + 21 * t]); if (!refs.drumTones.has(v)) refs.drumTones.set(v, { by, block: s.slice(58 + 11 * t, 69 + 11 * t) }); } }
}
const FROM = 'The list has what the sounds of your unit use: read its user sounds first. The unit keeps the names in a chip whose data is not in its updates.';
/** A waveform: the options are those of the bank, and the one in the data. */
const wave = (key, label, o, more) => ({ key, label, offset: o, size: 2, littleEndian: true, options: [], wide: true, help: FROM, ...more, dynamic: (d) => { const v = key2(d[o], d[o + 1]), out = [...refs.waves].map(([x, by]) => [x, `${refText(x)} (${by})`]); return { options: refs.waves.has(v) ? out : [[v, refText(v)], ...out] }; } });
/** The tone, with its waveforms: the unit fills them in too when you select a tone. */
const toneRef = (key, o, block, which, more) => ({ key, label: 'Tone', offset: o, size: 2, littleEndian: true, options: [], wide: true, reads: [block, 11], help: `A new tone brings its waveforms. ${FROM}`, ...more,
  get: (d) => key2(d[o], d[o + 1]), set: (d, v) => { d[o] = v & 255; d[o + 1] = v >> 8; const x = refs[which].get(v); if (x) d.set(x.block, block); },
  dynamic: (d) => { const v = key2(d[o], d[o + 1]), out = [...refs[which]].map(([x, { by }]) => [x, `${toneText(x)} (${by})`]); return { options: refs[which].has(v) ? out : [[v, toneText(v)], ...out] }; } });
const waves = (k, o, more) => [0, 1, 2, 3].flatMap((i) => [wave(`${k}Wave${i + 1}`, `Waveform ${i + 1}`, o + 3 + 2 * i, { lineStart: true, ...more }), ...(i < 3 ? [num(`${k}Vel${i + 1}`, 'Up to velocity', o + i, 127, more)] : [])]);

// ------------------------------------------------------------------ a sound
const FUNCTIONS = ['None', 'Pitch bend', 'Amp envelope sustain', 'Filter cutoff', ...['depth', 'speed'].flatMap((x) => ['Pitch', 'Amp', 'Filter'].flatMap((k) => [1, 2, 3, 4].map((n) => `${k} LFO ${n} ${x}`)))].map((n, i) => [i, n]);
const SCALES = [[0, 'Off'], [1, 'Pure major'], [2, 'Pure minor'], [3, 'Pythagorean'], [4, 'Werckmeister'], [5, 'Kirnberger'], [16, 'Arabic 1'], [17, 'Arabic 2'], [18, 'Arabic 3'], [19, 'Arabic 4'], [20, 'Arabic 5'], [21, 'Slendro'], [22, 'Pelog']];
/** One line of a controller: what it moves, how far, and for which tones. */
const line = (key, label, at, tones, more) => [open(pick(`${key}Fn`, label, at + 1, FUNCTIONS, { shift: 0, bits: 6, lineStart: true, ...more })), num(`${key}Depth`, `${label} depth`, at + 2, 127, more),
  ...Array.from({ length: tones }, (_, t) => open(pick(`${key}Tone${t + 1}`, `${label} tone ${t + 1}`, at, [[0, 'Off'], [1, 'On'], [3, 'Inverted']], { shift: 2 * t, bits: 2, ...more })))];
const controllers = (tones, more) => [['mod1', 'Function 1', 23, 'Modulation'], ['mod2', 'Function 2', 26, 'Modulation'], ['at1', 'Function 1', 35, 'After touch'], ['at2', 'Function 2', 38, 'After touch']].flatMap(([k, l, o, group]) => line(k, l, o, tones, { group, ...more }));
const CUTOFF = '65.4 69.3 73.4 77.8 82.4 87.3 92.5 98.0 103.8 110.0 116.5 123.5 130.8 138.6 146.8 155.6 164.8 174.6 185.0 196.0 207.6 220.0 233.1 246.9 261.6 277.2 293.6 311.1 329.6 349.2 370.0 392.0 415.3 440.0 466.1 493.8 523.2 554.3 587.3 622.2 659.2 698.4 739.9 783.9 830.5 879.9 932.2 987.7 1.05K 1.11K 1.17K 1.24K 1.32K 1.40K 1.48K 1.57K 1.66K 1.76K 1.86K 1.98K 2.09K 2.22K 2.35K 2.49K 2.64K 2.79K 2.96K 3.14K 3.32K 3.52K 3.73K 3.95K 4.19K 4.43K 4.70K 4.98K 5.27K 5.59K 5.92K 6.27K 6.64K 7.04K 7.46K 7.90K 8.37K 8.87K 9.40K 9.96K 10.5K 11.2K 11.8K 12.5K 13.3K 14.1K 14.9K 15.8K 16.7K 17.7K 18.8K 19.9K 21.1K 22K 23K 24K 25K 26K 27K 28K 29K 30K 31K 32K 33K 34K 35K 36K 37K 38K 39K 40K 41K 42K 43K 44K 45K 46K 47K 48K'.split(' ').map((t, i) => [i, `${t.replace('K', ' k')}${/K/.test(t) ? '' : ' '}Hz`]);
const DB = (x) => list(x.map((v) => `${sign(v)} dB`)), RESO = { low: DB([-6, -3, 0, 3, 6, 9]), high: DB([-12, -6, 0, 6, 12, 18]) }, CURVES = [-3, -2, -1, 0, 1, 2, 3].map((v, i) => [i, sign(v)]);
const MODES = ['Through', 'LPF + EQ', 'HPF + EQ', 'LPF 24 dB', 'HPF 24 dB', 'Band pass'];
/** The filter of a tone: the byte of the mode, of the touch, and the four from the cutoff on. */
function filter(k, mode_, touch, cut, more) {
  const m = { group: 'Filter', ...more }, mode = (d) => d[mode_] & 31, eq = (d) => [1, 2].includes(mode(d)), bp = (d) => mode(d) === 5, thru = (d) => !mode(d), knob = { options: CUTOFF, control: 'knob' };
  return [
    open(pick(`${k}FMode`, 'Mode', mode_, list(MODES), { shift: 0, bits: 5, ...m })),
    { key: `${k}Cutoff`, label: 'Cutoff', offset: cut, ...knob, ...m, dynamic: (d) => ({ hidden: thru(d), ...(bp(d) ? { label: 'Low cutoff', options: CUTOFF.slice(0, d[cut] > 95 ? 128 : 96) } : {}) }) },
    { ...pick(`${k}Reso`, 'Resonance', cut + 1, RESO.low, m), dynamic: (d) => ({ hidden: thru(d), label: bp(d) ? 'Low resonance' : 'Resonance', options: [3, 4].includes(mode(d)) ? RESO.high : RESO.low }) },
    { key: `${k}EqF`, label: 'EQ frequency', offset: cut + 2, ...knob, ...m, dynamic: (d) => ({ hidden: !eq(d) && !bp(d), label: bp(d) ? 'High cutoff' : 'EQ frequency' }) },
    { ...pick(`${k}EqG`, 'EQ gain', cut + 3, list(['Off', ...Array.from({ length: 13 }, (_, i) => `${sign(i - 6)} dB`)]), { shift: 0, bits: 7, control: 'knob', ...m }), dynamic: (d) => (bp(d) ? { label: 'High resonance', shift: 0, bits: 8, options: RESO.low, control: undefined } : { hidden: !eq(d) }) },
    { ...pick(`${k}EqR`, 'EQ range', cut + 3, [[0, 'Low'], [1, 'High']], { shift: 7, bits: 1, ...m }), dynamic: (d) => ({ hidden: !eq(d) }) },
    { ...num(`${k}FTouch`, 'Touch', touch, 50, m), dynamic: (d) => ({ hidden: thru(d) }) }, { ...pick(`${k}FCurve`, 'Touch curve', mode_, CURVES, { shift: 5, bits: 3, ...m }), dynamic: (d) => ({ hidden: thru(d) }) },
  ].map((p) => ({ ...p, reads: undefined }));
}
const LFO_LINK = [0, 2, 3, 6, 7, 10, 11, 14, 15].map((v) => [v, v ? `LFO ${(v >> 2) + 1}${v & 1 ? ', inverted' : ''}` : 'Off']);
function tone(t) {
  const o = 102 + 81 * t, k = `t${t + 1}`, section = `tone${t + 1}`, g = (group, more = {}) => ({ group, section, ...more });
  const env = (q, names, m) => names.map(([key, label, off, signed]) => (signed ? pm(`${k}${q}${key}`, label, o + off, 50, m) : num(`${k}${q}${key}`, label, o + off, 100, m)));
  const slope = (q, at, m) => [note(`${k}${q}ZoneCenter`, 'Key center', o + at, m), note(`${k}${q}ZoneLow`, 'Key low', o + at + 1, { max: 65, keyRange: false, ...m }), note(`${k}${q}ZoneHigh`, 'Key high', o + at + 2, { min: 67, keyRange: false, ...m }), pm(`${k}${q}Slope`, 'Key slope', o + at + 3, 50, m)];
  const follow = (q, at, m) => [note(`${k}${q}KeyCenter`, 'Key center', o + at, m), pm(`${k}${q}KeyAttack`, 'Key to attack', o + at + 1, 50, m), pm(`${k}${q}KeyDecay`, 'Key to decay', o + at + 2, 50, m), pm(`${k}${q}KeyRelease`, 'Key to release', o + at + 3, 50, m)];
  const LEVELS = (at) => [['A', 'Attack', at], ['AL', 'Peak level', at + 1, 1], ['D1', 'Decay 1', at + 2], ['S1', 'Sustain 1', at + 3, 1], ['D2', 'Decay 2', at + 4], ['S2', 'Sustain 2', at + 5, 1], ['R', 'Release', at + 6]];
  const amp = g('Amplitude'), aenv = g('Amplitude envelope'), penv = g('Pitch envelope'), fenv = g('Filter envelope'), link = (q, at, group) => open(pick(`${k}${q}Lfo`, 'LFO', o + at, LFO_LINK, { shift: 4, bits: 4, ...g(group) }));
  return [
    toneRef(`${k}Tone`, o + 2, 426 + 11 * t, 'tones', g('Tone')), num(`${k}Delay`, 'Delay', o, 50, { shift: 0, bits: 7, ...g('Tone') }), num(`${k}Pan`, 'Panning', o + 1, 127, { format: panText, ...g('Tone') }),
    ...waves(k, 426 + 11 * t, g('Waveforms')),
    note(`${k}KeyLow`, 'Key low', o + 30, g('Layer')), note(`${k}KeyHigh`, 'Key high', o + 32, g('Layer')), note(`${k}KeyLowFade`, 'Low fade to', o + 31, g('Layer', { keyRange: false })), note(`${k}KeyHighFade`, 'High fade from', o + 33, g('Layer', { keyRange: false })),
    num(`${k}VelLow`, 'Velocity low', o + 34, 127, g('Layer')), num(`${k}VelHigh`, 'Velocity high', o + 36, 127, g('Layer')), num(`${k}VelLowFade`, 'Velocity low fade to', o + 35, 127, g('Layer', { keyRange: false })), num(`${k}VelHighFade`, 'Velocity high fade from', o + 37, 127, g('Layer', { keyRange: false })),
    pm(`${k}Shift`, 'Key shift', o + 4, 24, g('Pitch')), pm(`${k}Detune`, 'Detune', o + 5, 50, g('Pitch')), open(pick(`${k}Scale`, 'Tone scale', o + 6, list(['Normal', '1/2', '1/4', '1/8', '1/16', '1/32', '1/64', 'Fixed']), { shift: 0, bits: 4, ...g('Pitch') })), link('Pitch', 6, 'Pitch'),
    pm(`${k}PTotal`, 'Total depth', o + 7, 50, penv), ...env('P', [['Start', 'Start pitch', 8, 1], ...LEVELS(9), ['Stop', 'Stop pitch', 16, 1]], penv), pm(`${k}PTimeTouch`, 'Touch to time', o + 17, 50, penv), pm(`${k}PDepthTouch`, 'Touch to depth', o + 18, 50, penv), ...follow('P', 19, penv),
    num(`${k}Level`, 'Level', o + 23, 127, amp), pm(`${k}Touch`, 'Touch', o + 24, 50, amp), open(pick(`${k}Curve`, 'Touch curve', o + 25, CURVES, { shift: 5, bits: 3, ...amp })), ...slope('A', 26, amp), link('Amp', 38, 'Amplitude'),
    ...env('A', LEVELS(39).map(([a, b, c]) => [a, b, c]), aenv), pm(`${k}AAttackTouch`, 'Touch to attack', o + 46, 50, aenv), pm(`${k}ADecayTouch`, 'Touch to decay', o + 47, 50, aenv),
    note(`${k}AKeyCenter`, 'Key center', o + 48, aenv), note(`${k}AKeyLow`, 'Key low', o + 49, { max: 65, keyRange: false, ...aenv }), note(`${k}AKeyHigh`, 'Key high', o + 50, { min: 67, keyRange: false, ...aenv }), pm(`${k}AKeyAttack`, 'Key to attack', o + 51, 50, aenv), pm(`${k}AKeyDecay`, 'Key to decay', o + 52, 50, aenv), pm(`${k}AKeyRelease`, 'Key to release', o + 53, 50, aenv),
    ...filter(k, o + 54, o + 55, o + 77, { section }), link('Filter', 56, 'Filter'), ...slope('F', 57, g('Filter')),
    pm(`${k}FTotal`, 'Cutoff adjust', o + 61, 50, fenv), ...env('F', [['Start', 'Start point', 62, 1], ...LEVELS(63), ['Stop', 'Stop point', 70, 1]], fenv), pm(`${k}FTimeTouch`, 'Touch to time', o + 71, 50, fenv), pm(`${k}FDepthTouch`, 'Touch to depth', o + 72, 50, fenv), ...follow('F', 73, fenv),
  ];
}
const COMMON = [
  ...[0, 1, 2, 3].flatMap((t) => [flag(`tone${t + 1}On`, `Tone ${t + 1}`, 17, 2 * t, { group: 'Tones' }),
    { key: `tone${t + 1}Trig`, label: `Tone ${t + 1} starts at`, offset: 18, group: 'Tones', options: [[0, 'Key on'], [1, 'Key off'], [2, 'Chord']], get: (d) => (d[102 + 81 * t] & 128 ? 2 : (d[18] >> (2 * t)) & 1), set: (d, v) => { const o = 102 + 81 * t; d[o] = (d[o] & 127) | (v === 2 ? 128 : 0); d[18] = (d[18] & ~(3 << (2 * t))) | ((v === 1 ? 1 : 0) << (2 * t)); }, reads: [102 + 81 * t, 1] }]),
  num('octave', 'Octave shift', 41, 10, { min: 6, format: (v) => sign(v - 8), group: 'Pitch and pedals' }), open(pick('scaling', 'Key scaling', 19, SCALES, { group: 'Pitch and pedals' })),
  pick('sustainPedal', 'Sustain pedal', 16, [[0, 'Long'], [1, 'Hold']], { shift: 4, bits: 1, group: 'Pitch and pedals' }), flag('glide', 'Glide', 16, 5, { group: 'Pitch and pedals' }), num('reverb', 'Reverb depth', 92, 127, { group: 'Pitch and pedals' }),
  ...[20, 21, 22, 29, 30, 31, 32, 33, 34, 42].map((o) => raw(o, {})),
].map((p) => ({ section: 'common', ...p }));
const LFOS = [['pitch', 'Pitch', 43], ['amp', 'Amp', 59], ['filter', 'Filter', 75]].flatMap(([k, name, at]) => [0, 1, 2, 3].flatMap((i) => {
  const o = at + 4 * i, m = { group: `${name} LFO ${i + 1}`, section: `lfo${k}` }, key = `${k}Lfo${i + 1}`;
  return [pick(`${key}Wave`, 'Waveform', o + 3, list(['Sine', 'Triangle', 'Square', 'Saw']), { shift: 6, bits: 2, ...m }), num(`${key}Depth`, 'Depth', o, 127, m), num(`${key}Speed`, 'Speed', o + 1, 127, m), num(`${key}Delay`, 'Delay', o + 3, 30, { shift: 0, bits: 6, ...m }), num(`${key}Touch`, 'Touch', o + 2, 50, { shift: 0, bits: 7, ...m }), flag(`${key}Sync`, 'Key sync', o + 2, 7, m)];
}));
const n50 = { min: 0, max: 50 }, n30 = { min: 0, max: 30 }, s50 = { signed: true, min: -50, max: 50, format: sign }, BALANCE = { min: 0, max: 100 };
const CEL = [['Depth', n50], ['Speed', n50], ['Detune', s50], ['Delay', n50], ['Balance', BALANCE]], ENS = [['Depth 1', n50], ['Speed 1', n50], ['Depth 2', n50], ['Speed 2', n50], ['Detune', s50], ['Delay', n50]], SOLO = [['Distortion', { options: OFF_ON }], ['Touch depth', n50], ['Depth', n50]];
export const DIGITAL = ['Celeste 1', 'Celeste 2', 'Chorus 1', 'Chorus 2', 'Ensemble 1', 'Ensemble 2', 'Tremolo', 'Organ tremolo', 'Single delay', 'Repeat delay', 'Solo effect 1', 'Solo effect 2'];
const DIG = [CEL, CEL, CEL, CEL, ENS, ENS, [['Depth', n50], ['Speed', n50], ['Waveform', { options: list(['Sine', 'Triangle', 'Square', 'Saw']) }], ['Balance', BALANCE]], ENS.slice(0, 4), [['Delay', n50], ['Detune', s50], ['Key shift', { ...s50, min: -24, max: 24 }], ['Balance', BALANCE]], [['Speed', n30], ['Decay', n30], ['Sustain', n30], ['Release', n30]], SOLO, SOLO];
const START = [[15, 25, 10, 0, 100], [12, 37, 17, 1, 100], [12, 37, 10, 0, 100], [10, 20, 10, 1, 100], [25, 32, 25, 33, 10, 4], [20, 20, 15, 22, 2, 0], [40, 24, 0, 80], [28, 40, 34, 25], [10, 0, 0, 80], [27, 20, 22, 0], [1, 50, 20], [1, 50, 20]], EXTRA = { 10: [0, 30], 11: [5, 30] }; // what the display shows after the type is selected
const EFFECT = [
  flag('digOn', 'Digital effect', 93, 7), open(pick('digType', 'Type', 93, list(DIGITAL), { shift: 0, bits: 6, reads: [94, 8], help: 'A new type brings its start values, as on the unit.', get: (d) => d[93] & 63,
    set: (d, v) => { if ((d[93] & 63) === v) return; d[93] = (d[93] & 0xc0) | v; if (START[v]) { d.set(START[v], 94); d.set(EXTRA[v] ?? [0, 0], 100); } } })), pick('digStereo', 'Output', 93, [[0, 'Mono'], [1, 'Stereo']], { shift: 6, bits: 1 }),
  ...[0, 1, 2, 3, 4, 5].map((i) => ({ key: `digP${i + 1}`, label: `Setting ${i + 1}`, offset: 94 + i, min: 0, max: 255, slot: true, dynamic: (d) => { const s = DIG[d[93] & 63]?.[i]; return s ? { label: s[0], ...s[1] } : { hidden: true }; } })),
  pm('digIntensity', 'Intensity', 100), pm('digReverb', 'Reverb depth', 101),
].map((p) => ({ ...p, group: 'Digital effect', section: 'effect' }));
const strip = ({ dynamic, reads, ...p }) => ({ ...p, ...(dynamic ? { dynamic } : {}), ...(reads ? { reads } : {}) });
export const SOUND = [...COMMON, ...[0, 1, 2, 3].flatMap(tone), ...LFOS, ...controllers(4, { section: 'control' }), ...EFFECT].map(strip);
export const SOUND_SECTIONS = [['common', 'Sound'], ...[1, 2, 3, 4].map((n) => [`tone${n}`, `Tone ${n}`]), ['lfopitch', 'Pitch LFOs'], ['lfoamp', 'Amp LFOs'], ['lfofilter', 'Filter LFOs'], ['control', 'Controllers'], ['effect', 'Digital effect']].map(([key, label]) => ({ key, label }));

// ------------------------------------------------------------------ the user drum kit
const OWN = 0x2000, keyRef = (n) => ({ key: `key${n}`, label: noteName(n), offset: 39 + 2 * n, size: 2, littleEndian: true, options: [[OWN, 'Its own drum sound']], keyRange: false, group: `${noteName(n - (n % 12))} to ${noteName(Math.min(127, n - (n % 12) + 11))}`, section: `keys${(n / 48) | 0}`,
  get: (d) => (d[40 + 2 * n] & 0x30 ? d[40 + 2 * n] & 0x30 : d[40 + 2 * n]) * 256 + (d[40 + 2 * n] & 0x30 ? 0 : d[39 + 2 * n]), set: (d, v) => { if (v !== OWN) return; d[40 + 2 * n] = (d[40 + 2 * n] & 0xcf) | 0x20; },
  dynamic: (d) => { const v = d[39 + 2 * n] | (d[40 + 2 * n] << 8); return (v >> 8) & 0x30 ? {} : { options: [[OWN, 'Its own drum sound'], [v, `Drum sound ${v & 127}, bank ${(v >> 8) & 31} of the unit`]] }; } });
const KE = { section: 'control' }, KIT_FUNCTIONS = FUNCTIONS.slice(0, 4);
export const KIT = [...Array.from({ length: 128 }, (_, n) => keyRef(n)),
  ...[['mod1', 'Function 1', 21, 'Modulation'], ['mod2', 'Function 2', 24, 'Modulation'], ['at1', 'Function 1', 33, 'After touch'], ['at2', 'Function 2', 36, 'After touch']].flatMap(([k, l, o, group]) => line(k, l, o, 2, { group, ...KE }).map((p) => (/Fn$/.test(p.key) ? open({ ...p, options: KIT_FUNCTIONS, dynamic: undefined }) : p))),
  ...[16, 17, 18, 19, 20, 27, 28, 29, 30, 31, 32].map((o) => raw(o, KE))].map(strip);
export const KIT_SECTIONS = [['keys0', 'Keys C-2 to B1'], ['keys1', 'Keys C2 to B5'], ['keys2', 'Keys C6 to G8'], ['control', 'Controllers']].map(([key, label]) => ({ key, label }));
/** One drum sound: two tones of 21 bytes from byte 16, their waveforms from byte 58. */
function drumTone(t) {
  const o = 16 + 21 * t, k = `t${t + 1}`, section = `tone${t + 1}`, g = (group) => ({ group, section }), e = g('Envelope');
  return [
    flag(`${k}On`, 'Switch', 13, 2 * t, g('Tone')), toneRef(`${k}Tone`, o + 1, 58 + 11 * t, 'drumTones', g('Tone')), num(`${k}Pan`, 'Panning', o, 127, { format: panText, ...g('Tone') }), pm(`${k}Shift`, 'Key', o + 3, 50, g('Tone')), pm(`${k}Tune`, 'Tune', o + 4, 50, g('Tone')),
    ...waves(k, 58 + 11 * t, g('Waveforms')),
    num(`${k}Level`, 'Level', o + 5, 127, g('Amplitude')), pm(`${k}Touch`, 'Touch', o + 6, 50, g('Amplitude')), open(pick(`${k}Curve`, 'Touch curve', o + 7, CURVES, { shift: 5, bits: 3, ...g('Amplitude') })),
    ...[['A', 'Attack', 8], ['D1', 'Decay 1', 9], ['S1', 'Sustain 1', 10], ['D2', 'Decay 2', 11], ['S2', 'Sustain 2', 12], ['R', 'Release', 13]].map(([q, label, off]) => ({ ...num(`${k}${q}`, label, o + off, 100, e), ...(['S2', 'R'].includes(q) ? { dynamic: (d) => ({ hidden: !(d[13] & 32) }) } : {}) })), pm(`${k}AttackTouch`, 'Touch to attack', o + 14, 50, e),
    ...filter(k, o + 15, o + 16, o + 17, { section }),
  ];
}
export const DRUM = [...drumTone(0), ...drumTone(1), ...[num('reverb', 'Reverb depth', 15, 127), flag('keyOff', 'Key off mode', 13, 5, { help: 'On: the release starts when you let the key go. Sustain 2 and Release work only then.' })].map((p) => ({ ...p, group: 'Drum sound', section: 'tone1' })), raw(14, { section: 'tone1' })].map(strip);
export const DRUM_SECTIONS = [['tone1', 'Tone 1'], ['tone2', 'Tone 2']].map(([key, label]) => ({ key, label }));

// ------------------------------------------------------------------ plain data to start from, made here (not from the unit's own sounds)
const put = (d, o, l) => { for (const [k, v] of Object.entries(l)) d[o + Number(k)] = v & 255; }, named = (d, t, n = 16) => D.putName(d, t, 0, n);
export function initSound() {
  const d = new Uint8Array(SOUND_SIZE); named(d, 'Init'); put(d, 0, { 16: 16, 17: 1, 20: 0x55, 21: 0x81, 22: 64, 23: 0x55, 24: 4, 25: 40, 35: 0x55, 38: 0x55, 41: 8, 92: 40, 93: 0x43 }); d.set(START[3], 94);
  for (let k = 0; k < 12; k++) put(d, 43 + 4 * k, { 1: 70 });
  for (let t = 0; t < 4; t++) put(d, 102 + 81 * t, { 1: 64, 9: 30, 11: 30, 13: 30, 15: 30, 19: 60, 23: 100, 24: 20, 25: 96, 26: 60, 27: 24, 28: 102, 32: 127, 33: 127, 36: 127, 37: 127, 40: 100, 41: 60, 42: 100, 43: 80, 44: 100, 45: 20, 48: 60, 49: 24, 50: 127, 54: 0x61, 55: 0, 57: 60, 58: 24, 59: 127, 63: 30, 65: 30, 67: 30, 69: 30, 73: 60, 77: 127, 78: 2, 79: 64, 80: 7 });
  for (let t = 0; t < 4; t++) d.set([127, 127, 127], 426 + 11 * t); return d;
}
export function initDrum() { const d = new Uint8Array(DRUM_SIZE); named(d, 'Init', DRUM_NAME); put(d, 0, { 13: 1, 15: 40 }); for (const o of [16, 37]) put(d, o, { 0: 64, 2: 16, 5: 100, 6: 20, 7: 96, 9: 50, 10: 100, 11: 50, 12: 100, 13: 20, 15: 0x61, 17: 127, 18: 2, 19: 64, 20: 7 }); for (const o of [58, 69]) d.set([127, 127, 127], o); return d; }
export function initKit() { const d = new Uint8Array(KIT_SIZE); named(d, 'User Kit'); d[17] = 1; for (let n = 0; n < 128; n++) d[40 + 2 * n] = 0x20; return d; }
export function initBank() { const b = new Uint8Array(BANK_SIZE); for (let n = 0; n < SOUNDS; n++) b.set(initSound(), soundAt(n)); b.set(initKit(), KIT_AT); for (let n = 0; n < 128; n++) b.set(initDrum(), drumAt(n)); return sealBank(b); }
