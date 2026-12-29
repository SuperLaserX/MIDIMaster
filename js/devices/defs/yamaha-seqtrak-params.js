// Yamaha SEQTRAK (2.00.2): the settings of its blocks in words, with the ranges and texts of its own OS
// (yamaha-seqtrak-data.js). docs/devices/yamaha-seqtrak.md.

import { TEXTS, BLOCKS, FX } from './yamaha-seqtrak-data.js';
import { TRACKS } from './yamaha-seqtrak-common.js';

export const textsOf = (t) => (t < 0 ? null : TEXTS[t].split('|'));
const signed = (v) => (v > 0 ? `+${v}` : String(v));
const NAMES = { ON: 'On', OFF: 'Off' };
/** The unit's text for reading: units after a space, notes without the padding of its display. */
const tidy = (t) => (NAMES[t] ?? t).replace(/^([A-G]#?) *(-?\d)$/, '$1$2').replace(/(\d)(Hz|kHz|dB|ms|s)$/, '$1 $2').replace(/^([+-]0)(\.0+)? dB$/, '0$2 dB').replace(/Tri\.$/, 'triplet').replace(/Dot\.$/, 'dotted');
const AMOUNT = /^[<>=A-Z]{0,4}[+-]?\d+(\.\d+)?( ?(Hz|kHz|dB|ms|s|%))?$/;
const cache = new Map();
function shown(t, min, values) {
  const key = `${t}:${min}:${values ?? ''}`;
  if (!cache.has(key)) cache.set(key, textsOf(t).map((s, i) => [values ? values[i] : min + i, tidy(s)]));
  return cache.get(key);
}
/** The parameter fields of a range with its texts: a knob for amounts, a list for names. */
export function valueFields(min, max, t, values) {
  if (t < 0) return { min, max };
  const options = shown(t, min, values);
  if (options.length > 12 && !values && options.filter(([, s]) => AMOUNT.test(s)).length > options.length * 0.8) {
    const texts = options.map(([, s]) => s);
    const parse = (typed) => {
      const s = String(typed).trim().toLowerCase(), hit = texts.findIndex((x) => x.toLowerCase() === s || x.toLowerCase().replace(/\s/g, '') === s.replace(/\s/g, ''));
      if (hit >= 0) return min + hit;
      const number = (x) => { const m = /(-?\+?\d+(\.\d+)?)\s*(k)?/.exec(x); return m ? parseFloat(m[1].replace('+', '')) * (m[3] ? 1000 : 1) * (/^l\d/i.test(x) ? -1 : 1) : NaN; };
      const n = number(s);
      if (!Number.isFinite(n)) return undefined;
      let best = 0;
      texts.forEach((x, i) => { if (Math.abs(number(x) - n) < Math.abs(number(texts[best]) - n)) best = i; });
      return min + best;
    };
    return { min, max, format: (v) => texts[v - min] ?? String(v), parse };
  }
  return { min, max, options };
}

/** Bytes of a stored value: most significant first, seven bits each (the master tune: four bits each). */
const reader = (at, n, bits) => ({ get: (d) => { let v = 0; for (let i = 0; i < n; i++) v = v * (1 << bits) + (d[at + i] & ((1 << bits) - 1)); return v; }, set: (d, v) => { for (let i = n - 1; i >= 0; i--) { d[at + i] = v & ((1 << bits) - 1); v = Math.floor(v / (1 << bits)); } } });

// (a _ before a place keeps the order written here)
const T = (group, rows) => Object.entries(rows).map(([lo, x]) => { const [label, more] = Array.isArray(x) ? x : [x]; return [Number(lo.replace('_', '')), { group, label, ...more }]; });
const centred = { format: (v) => signed(v - 64) }, off128 = { format: (v) => signed(v - 128) };
const LINE = { lineStart: true };
// one bit each: control changes 64, bank select 32, program changes 16 (Yamaha's data list)
const SWITCHES = { options: [[0, 'None'], [16, 'Program'], [32, 'Bank'], [48, 'Bank, program'], [64, 'Control'], [80, 'Control, program'], [96, 'Control, bank'], [112, 'All']] };
const LAYOUTS = ['Empty', 'Drum', 'Synth', 'Drum kit', 'DX', 'Sampler'].map((l, i) => [i, l]);

export const WORDS = {
  system: new Map([
    ...T('Sound', { _0: 'Speaker volume', _1: 'Headphone volume', _2: ['Master tune', { bits: 4, format: (v) => `${(440 * 2 ** ((v - 1024) / 12000)).toFixed(1)} Hz`, parse: (t) => { const f = parseFloat(t); return f > 300 && f < 600 ? Math.max(0, Math.min(2047, Math.round(1024 + 12000 * Math.log2(f / 440)))) : undefined; } }], _24: 'Main output gain', _21: 'USB output gain', _32: ['Pad velocity', { help: 'How hard the keys and the drum pads play.' }] }),
    ...T('MIDI', { _6: 'Local control', _7: 'Bank select', _8: 'Program change', _42: ['MIDI sync', { help: 'MIDI (Auto): the unit follows the clock that arrives, else its own.' }], _45: 'Send clock', _43: 'Send start and stop' }),
    ...T('MIDI jack', { _9: 'In / out', _10: 'Send channel messages', _11: ['Send control, bank, program changes', SWITCHES], _12: 'Send SysEx', _34: 'Thru' }),
    ...T('USB MIDI', { _13: 'In / out', _14: 'Send channel messages', _15: ['Send control, bank, program changes', SWITCHES], _16: 'Send SysEx', _35: 'Thru', _23: 'USB role' }),
    ...T('Bluetooth MIDI', { _17: 'In / out', _18: 'Send channel messages', _19: ['Send control, bank, program changes', SWITCHES], _20: 'Send SysEx', _36: 'Thru' }),
    ...T('Recording', { _31: ['Quantize', { help: 'Clock steps; 480 make a quarter note.' }], _37: 'Click', _38: ['Click sound', { options: Array.from({ length: 10 }, (_, i) => [i, `Type ${i + 1}`]) }], _39: 'Click volume' }),
    ...T('Sampling', { _25: 'Source', _27: 'Count in', _28: 'Normalize' }),
    ...T('Resume', { _29: ['Resume', { help: 'A track that was muted goes on where the pattern is.' }], _30: 'Automatic trigger', _26: 'Quantize', _40: 'Quantize 1', _41: 'Quantize 2' }),
    ...T('Unit', { _33: ['Sound design page', { help: 'Advanced: the unit gives more settings to its knobs.' }], _47: 'Pattern button response', _22: 'Wireless LAN', _46: ['Sink current', { readOnly: true, help: 'The unit keeps this value. Nothing in its OS 2.00.2 uses it.' }] }),
  ]),
  project: new Map([
    ...T('Project', { _118: 'Tempo', _124: 'Swing', _102: 'Volume', _101: 'Pan', _104: ['Solo track', { help: 'The track that sounds alone.' }], _99: ['Muted sampler pads', { help: 'One bit for each pad: 1, 2, 4, 8, 16, 32, 64.' }] }),
    ...T('Key and scale', { _127: 'Key', _126: ['Scale', { format: (v) => String(v + 1) }] }),
    ...T('Pattern change', { _121: 'Pattern change', _117: 'Quantize', _122: ['Master length', { help: 'Steps' }] }),
  ]),
  eq: new Map([...T('Master EQ', { _20: 'Master EQ' }), ...[['Low', 0], ['Low mid', 4], ['Mid', 8], ['High mid', 12], ['High', 16]].flatMap(([n, b]) => T('Master EQ', { [`_${b}`]: [`${n} gain`, LINE], [`_${b + 1}`]: `${n} frequency`, [`_${b + 2}`]: `${n} Q`, ...(b === 0 || b === 16 ? { [`_${b + 3}`]: `${n} shape` } : {}) }))]),
  ad: new Map([...T('Audio input', { _0: 'Input', _1: 'Volume', _2: 'Pan', _7: 'Dry level', _3: 'Reverb send', _4: 'Delay send', _21: 'Output level', _22: 'Output' }), ...T('Input EQ', { _11: 'EQ 1 type', _12: 'EQ 1 frequency', _14: 'EQ 1 gain', _15: 'EQ 1 Q', _16: ['EQ 2 type', LINE], _17: 'EQ 2 frequency', _19: 'EQ 2 gain', _20: 'EQ 2 Q' })]),
  digital: new Map(T('USB audio input', { _0: 'Input', _1: 'Volume', _2: 'Pan', _7: 'Dry level', _3: 'Reverb send', _4: 'Delay send', _22: 'Output' })),
  part: new Map([
    ...T('Track', { _0: 'Volume', _1: 'Pan', _41: ['Mute', { options: [[0, 'Off'], [125, 'On']] }], _12: 'Octave', _8: 'Group' }),
    ...T('Key and velocity range', { _4: 'Lowest key', _5: 'Highest key', _2: 'Lowest velocity', _3: 'Highest velocity' }),
    ...T('Patterns', { _15: ['Pattern', { max: 5, format: (v) => String(v + 1) }], ...Object.fromEntries([0, 1, 2, 3, 4, 5].map((i) => [`_${22 + 2 * i}`, [`Length of pattern ${i + 1}`, { help: 'Steps' }]])) }),
  ]),
  head: new Map(T('Sound', { _102: 'Category', _103: 'Sub category', _101: ['Element layout', { options: LAYOUTS }] })),
  common: new Map([
    ...T('Sound', { _20: ['Volume', { plain: true }], _21: 'Pan', _27: 'Dry level', _25: 'Reverb send', _26: 'Delay send', _79: 'Output level', _43: 'Element pan', _18: 'Velocity depth', _19: 'Velocity offset', _13: 'Key off' }),
    ...T('Pitch', { _28: ['Transpose', centred], _23: ['Detune', { bits: 4 }], _16: 'Bend up', _17: 'Bend down', _36: 'Tuning', _38: 'Tuning root' }),
    ...T('Play', { _35: 'Poly / mono', _34: ['Same key again', { help: 'Single: the same key takes the voice it played before.' }], _30: ['Portamento', LINE], _31: 'Portamento time', _32: 'Portamento mode', _33: 'Portamento by', _39: 'Legato slope' }),
    ...T('Filter', { _54: 'Cutoff', _55: 'Resonance', _52: 'EG depth' }),
    ...T('Filter EG', { _48: 'Attack', _49: 'Decay', _50: 'Sustain', _51: 'Release' }),
    ...T('Level EG', { _44: 'Attack', _45: 'Decay', _46: 'Sustain', _47: 'Release', _0: ['Decay and release', centred] }),
    ...T('EQ before the effects', { _56: 'x', _59: 'Low gain', _57: 'Low frequency', _63: ['Mid gain', LINE], _61: 'Mid frequency', _64: 'Mid Q', _67: ['High gain', LINE], _65: 'High frequency' }),
    ...T('EQ after the effects', { _69: 'EQ 1 type', _72: 'EQ 1 gain', _70: 'EQ 1 frequency', _73: 'EQ 1 Q', _74: ['EQ 2 type', LINE], _77: 'EQ 2 gain', _75: 'EQ 2 frequency', _78: 'EQ 2 Q' }),
  ]),
  dxCommon: new Map(T('Knob offsets', { _3: ['Modulation amount', centred], _4: ['Modulator frequency', centred], _5: ['Feedback', centred], _1: ['Carrier attack', centred], _2: ['Carrier decay', centred] })),
  lfo: new Map([
    ...T('Sound LFO', { _1: 'Wave', _2: 'Speed', _4: 'Tempo sync', _3: 'Note length', _0: ['Phase', { options: ['0°', '90°', '120°', '180°', '240°', '270°'].map((l, i) => [i, l]) }], _9: 'Start with the key', _10: 'Loop', _5: ['Delay', LINE], _6: 'Fade in', _7: 'Hold', _8: 'Fade out', _38: 'Random speed' }),
    ...T('Sound LFO moves', { _11: ['Destination 1', { keepNext: true }], _12: 'Depth 1', _14: ['Destination 2', { keepNext: true, ...LINE }], _15: 'Depth 2', _17: ['Destination 3', { keepNext: true, ...LINE }], _18: 'Depth 3' }),
    ...T('User wave', { _20: 'Length', _21: 'Slope', ...Object.fromEntries(Array.from({ length: 16 }, (_, i) => [`_${22 + i}`, `Step ${i + 1}`])) }),
  ]),
  arp: new Map([
    ...T('Arpeggiator', { _0: 'Type', _1: 'Arpeggiator', _7: 'Hold', _6: 'Loop', _13: 'Key mode', _28: 'Octave range', _30: ['Key assign', { options: Array.from({ length: 9 }, (_, i) => [i, String(i)]) }] }),
    ...T('Arpeggio timing', { _8: 'Speed', _20: ['Gate time', { format: (v) => `${v} %` }], _22: 'Swing', _17: 'Quantize strength', _14: 'Velocity', _18: 'Velocity rate' }),
    ...T('Arpeggio range', { _9: 'Lowest key', _10: 'Highest key', _11: 'Lowest velocity', _12: 'Highest velocity' }),
  ]),
  element: new Map([
    ...T('Wave', { _0: 'Element', _1: 'Waves', _3: ['Wave', { control: 'number', max: 2047 }], _2: ['Element group', { options: Array.from({ length: 8 }, (_, i) => [i, String(i + 1)]) }], _24: 'Insertion effects', _25: 'Output', _11: ['Pan', LINE], _12: 'Random pan', _13: 'Alternate pan', _14: 'Pan by key' }),
    ...T('Play', { _15: ['Plays', { help: 'Expanded articulation: when the element sounds.' }], _9: 'Same key again', _10: 'Alternate group', _8: 'Key off', _44: 'Half damper' }),
    ...T('Key delay', { _21: 'Delay', _22: 'Tempo sync', _43: 'Note length' }),
    ...T('Key and velocity range', { _16: 'Lowest key', _17: 'Highest key', _18: 'Lowest velocity', _19: 'Highest velocity', _20: 'Velocity cross fade' }),
    ...T('Pitch', { _79: 'Coarse', _80: 'Fine', _83: 'Random', _81: 'By velocity', _84: 'By key', _85: 'Centre key', _86: 'Fine by key' }),
    ...T('Pitch EG', { _102: 'Depth', _87: ['Hold time', LINE], _88: 'Attack time', _89: 'Decay 1 time', _90: 'Decay 2 time', _91: 'Release time', _92: ['Hold level', LINE], _94: 'Attack level', _96: 'Decay 1 level', _98: 'Decay 2 level', _100: 'Release level' }),
    ...T('Pitch EG control', { _105: 'Depth by velocity', _106: ['Velocity curve', { format: (v) => String(v + 1) }], _104: 'Time by velocity', _103: 'Times moved', _107: 'Time by key', _108: 'Centre key' }),
    ...T('Level', { _46: 'Level', _47: 'By velocity', _48: 'Velocity offset', _49: ['Velocity curve', { format: (v) => String(v + 1) }], _77: 'By key' }),
    ...T('Level EG', { _51: 'Attack time', _52: 'Decay 1 time', _53: 'Decay 2 time', _55: 'Release time', _54: 'Half damper time', _56: ['Initial level', LINE], _57: 'Attack level', _58: 'Decay 1 level', _59: 'Decay 2 level' }),
    ...T('Level EG control', { _62: 'Time by velocity', _61: 'Times moved', _63: 'Time by key', _64: 'Centre key', _78: ['Release by key', centred] }),
    ...T('Level by key', Object.fromEntries([1, 2, 3, 4].flatMap((i) => [[`_${64 + i}`, [`Break point ${i}`, { keepNext: true, ...LINE }]], [`_${67 + 2 * i}`, `Level offset ${i}`]]))),
    ...T('Element LFO', { _38: 'Speed range', _39: 'Extended speed' }),
    ...T('Sound LFO', { _42: 'Moved by the sound LFO' }),
  ]),
  filter: new Map([
    ...T('Filter', { _0: 'Type', _1: 'Cutoff', _5: 'Resonance / width', _12: 'Gain', _7: 'High-pass cutoff', _10: ['Distance', { help: 'Between the two filters of the dual types.' }], _3: ['Cutoff by velocity', LINE], _6: 'Resonance by velocity', _48: 'Cutoff by key', _49: 'High-pass cutoff by key' }),
    ...T('Filter EG', { _29: 'Depth', _14: ['Hold time', LINE], _15: 'Attack time', _16: 'Decay 1 time', _17: 'Decay 2 time', _18: 'Release time', _19: ['Hold level', LINE], _21: 'Attack level', _23: 'Decay 1 level', _25: 'Decay 2 level', _27: 'Release level' }),
    ...T('Filter EG control', { _32: 'Depth by velocity', _33: ['Velocity curve', { format: (v) => String(v + 1) }], _31: 'Time by velocity', _30: 'Times moved', _34: 'Time by key', _35: 'Centre key' }),
    ...T('Cutoff by key', Object.fromEntries([1, 2, 3, 4].flatMap((i) => [[`_${35 + i}`, [`Break point ${i}`, { keepNext: true, ...LINE }]], [`_${38 + 2 * i}`, `Cutoff offset ${i}`]]))),
    ...T('Element EQ', { _50: 'EQ type', _51: 'Q', _54: ['Low gain', LINE], _52: 'Low frequency', _57: ['High gain', LINE], _55: 'High frequency' }),
    ...T('Element LFO', { _58: 'Wave', _61: 'Speed', _59: 'Start with the key', _60: 'Delay', _65: 'Fade in', _62: ['Level depth', LINE], _63: 'Pitch depth', _64: 'Filter depth' }),
    ...T('Sound LFO', { _68: 'Level amount', _69: 'Pitch amount', _70: 'Filter amount', _67: ['Phase', { help: 'Where this element starts in the wave of the sound LFO.', options: ['0°', '90°', '120°', '180°', '240°', '270°'].map((l, i) => [i, l]) }] }),
  ]),
  wave: new Map(T('Sample', { _95: 'Loop', _102: ['Start', { readOnly: true }], _96: ['Loop start', { readOnly: true }], _106: ['End', { readOnly: true }] })),
  reverbTail: new Map(T('x', { _70: 'Reverb', _68: 'Return level', _69: 'Return pan' })),
  delayTail: new Map(T('x', { _71: 'Delay', _68: 'Return level', _69: 'Return pan', _70: 'To the reverb' })),
  masterTail: new Map(T('x', { _71: 'Effect', _67: ['Side chain', { help: 'The track that drives the effect, for types that follow another sound.' }] })),
  insertTail: new Map(T('x', { _67: ['Side chain', { help: 'The track that drives the effect, for types that follow another sound.' }] })),
};

/** The parameters of a block at place `at` of the data; key: a start for their keys; more: { group(name), section, only(lo) }. */
export function blockParams(name, at, key, { group = (g) => g, section, only = null, block = name } = {}) {
  const words = WORDS[name];
  return [...words].filter(([lo, w]) => w.label !== 'x' && (!only || only(lo))).map(([lo, w]) => {
    const row = BLOCKS[block].find((r) => r[0] === lo);
    if (!row) throw new Error(`${name} ${lo}: not a setting of the SEQTRAK`);
    const [, n, min, max, , t, values] = row, { group: g, bits = 7, plain, ...more } = w;
    return { offset: at + lo, key: `${key}${lo}`, group: group(g), ...(section ? { section } : {}), lo, bytes: n, ...valueFields(min, max, plain ? -1 : t, values), ...(n > 1 ? reader(at + lo, n, bits) : {}), ...more };
  });
}
export { reader, signed };

// ------------------------------------------------------------------ effects
export const FX_AT = 3, FX_PLACES = 24;
export const typesOf = (kind) => FX[kind];
const byCode = Object.fromEntries(Object.entries(FX).map(([k, l]) => [k, new Map(l.map((x) => [x[0], x]))]));
export const typeAt = (kind, d, at) => byCode[kind].get(d[at] * 128 + d[at + 1]) ?? null;
const RING = 1536; // Ring Modulator: on a track and on the input the unit keeps its side chain off
/** The start values of a type, as the unit sets them; the unit itself is asked for them after a change of the type. */
export function startEffect(kind, d, at, code, side = false) {
  if (side && code === RING) d[at + 67] = 127;
  const x = byCode[kind].get(code);
  if (!x) return;
  d[at] = code >> 7; d[at + 1] = code & 127; d[at + 2] = 0;
  for (let i = 0; i < FX_PLACES; i++) { d[at + FX_AT + 2 * i] = 0; d[at + FX_AT + 2 * i + 1] = 0; }
  for (const [i, , , , def] of x[3]) { d[at + FX_AT + 2 * i] = def >> 7; d[at + FX_AT + 2 * i + 1] = def & 127; }
}
/** The type, the preset and the settings of an effect whose names and ranges follow its type. */
export function effectParams(kind, at, key, group, section, { fixed = false, side = false } = {}) {
  const list = FX[kind], base = { group, ...(section ? { section } : {}) }, now = (d) => typeAt(kind, d, at);
  const type = { ...base, offset: at, key: `${key}type`, label: 'Type', lo: 0, bytes: 2, min: 0, max: 16383, options: list.map(([c, n]) => [c, n]), get: (d) => d[at] * 128 + d[at + 1], set: (d, v) => { if (v !== d[at] * 128 + d[at + 1]) startEffect(kind, d, at, v, side); }, effect: 'type', relayout: true };
  const preset = { ...base, offset: at + 2, key: `${key}preset`, label: 'Preset', lo: 2, bytes: 1, min: 0, max: 127, effect: 'preset', dynamic: (d) => { const x = now(d); return x && x[2] >= 0 ? { options: shown(x[2], 0) } : { hidden: true }; }, help: 'The unit sets all settings of the effect.' };
  const places = Array.from({ length: FX_PLACES }, (_, i) => i).filter((i) => list.some((x) => x[3].some((p) => p[0] === i)));
  const settings = places.map((i) => {
    const views = new Map(list.map((x) => { const p = x[3].find((y) => y[0] === i); return [x[0], p ? { label: p[1], ...valueFields(p[2], p[3], p[5]) } : { hidden: true }]; }));
    const none = { hidden: true };
    return { ...base, offset: at + FX_AT + 2 * i, key: `${key}p${i + 1}`, label: `Setting ${i + 1}`, lo: FX_AT + 2 * i, bytes: 2, min: 0, max: 16383, ...reader(at + FX_AT + 2 * i, 2, 7), dynamic: (d) => views.get(d[at] * 128 + d[at + 1]) ?? none };
  });
  return [...(fixed ? [] : [type, preset]), ...settings];
}

// ------------------------------------------------------------------ the DX sound: four operators, as in the reface DX
WORDS.dx = new Map([
  ...T('Algorithm', { _0: ['Algorithm', { options: Array.from({ length: 12 }, (_, i) => [i, String(i + 1)]) }] }),
  ...T('LFO', { _4: 'Wave', _5: 'Speed', _6: 'Delay', _7: ['Pitch depth', { help: 'How far the LFO moves the pitch of the operators with LFO pitch on.' }] }),
  ...T('Pitch EG', { ...Object.fromEntries([1, 2, 3, 4].map((i) => [`_${9 + i}`, `Rate ${i}`])), ...Object.fromEntries([1, 2, 3, 4].map((i) => [`_${13 + i}`, `Level ${i}`])) }),
  ...T('Pitch bend', { _2: ['Bend range', centred] }),
]);
WORDS.op = new Map([
  ...T('Oscillator', { _0: 'Operator', _25: 'Frequency', _26: 'Coarse', _27: 'Fine', _28: 'Detune', _20: ['Feedback', { help: 'The operator moves itself: it turns the sine into the wave of Feedback type.' }], _21: 'Feedback type' }),
  ...T('EG', { ...Object.fromEntries([1, 2, 3, 4].map((i) => [`_${1 + i}`, `Rate ${i}`])), ...Object.fromEntries([1, 2, 3, 4].map((i) => [`_${5 + i}`, `Level ${i}`])) }),
  ...T('Output', { _19: 'Level', _18: 'Velocity sensitivity', _17: 'LFO level depth', _23: 'LFO pitch', _24: 'Pitch EG' }),
  ...T('Keyboard scaling', { _10: ['EG rate', { help: 'Higher keys play the EG faster.' }], _12: 'Left depth', _14: 'Left curve', _13: 'Right depth', _15: 'Right curve' }),
]);
/** The side chain of an insertion or master effect (place 67 of its block). */
export function sideChain(at, key, group, section, side = false) {
  const [, , min, max, , t, values] = BLOCKS.insertTail.find((r) => r[0] === 67);
  const { options } = valueFields(min, max, t, values);
  return [{ offset: at + 67, key: `${key}side`, group, section, lo: 67, bytes: 1, label: 'Side chain', options: options.map(([v, l]) => [v, sideName(v, l)]), help: 'The track that drives the effect, for types that follow another sound.', ...(side ? { dynamic: (d) => (d[at] * 128 + d[at + 1] === RING ? { hidden: true } : {}) } : {}) }];
}
const sideName = (v, l) => (/^Part \d+$/.test(l) ? TRACKS[v] : l === 'A/D' ? 'Audio input' : l);
export const rowOf = (block, lo) => BLOCKS[block].find((r) => r[0] === lo);
/** One setting of a block with other words and place; for the return levels and switches of the project's effects. */
export function single(block, lo, at, key, group, section, label, more = {}) {
  const row = BLOCKS[block].find((r) => r[0] === lo);
  const [, n, min, max, , t, values] = row;
  return { offset: at + lo, key: `${key}${lo}`, group, section, lo, bytes: n, label, ...valueFields(min, max, t, values), ...more };
}
