// Peavey DPM-SP and SP+: the controls. Ranges and texts as the units' own pages show them (docs/devices/peavey-dpmsp.md).
import { programList } from '../generic/program-list.js';
import * as D from './peavey-dpmsp-data.js';
import { rateFromPeriod } from '../../core/midi/sds.js';

const words = (t) => t.split('/'), list = (names, from = 0) => names.map((n, i) => [i + from, n]), many = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const plus = (v) => (v > 0 ? `+${v}` : String(v)), NOTES = words('C/C#/D/D#/E/F/F#/G/G#/A/A#/B'), key = (v) => `${NOTES[v % 12]}${Math.floor(v / 12) - 1}`, KEYS = many(128, (i) => [i, key(i)]);
const num = (t) => { const n = parseFloat(String(t).replace(',', '.').replace('−', '-')); return Number.isFinite(n) ? n : null; }, clip = (v, a, b) => Math.max(a, Math.min(b, Math.round(v)));
const byte = (k, label, offset, more = {}) => ({ key: k, label, offset, min: 0, max: 99, control: 'knob', ...more });
const both = (k, label, offset, more = {}) => byte(k, label, offset, { signed: true, min: -99, center: 0, format: plus, ...more });
const pick = (k, label, offset, names, more = {}) => byte(k, label, offset, { max: names.length - 1, options: list(names), control: 'list', ...more });
const note = (k, label, offset, more = {}) => byte(k, label, offset, { max: 127, options: KEYS, control: 'list', ...more });
const choice = (object, k, label, offset, more = {}) => ({ ...byte(k, label, offset, { max: D.COUNT[object] - 1, control: 'list', ...more }), ...programList({ object, count: D.COUNT[object], label: String }) });
const scaled = (f, back, lo, hi) => ({ format: f, parse: (t) => { const x = num(t); return x === null ? null : clip(back(x), lo, hi); } });
export const ENVELOPES = ['none', 'env1', 'env2'], LFOS = ['triangle wave', 'square wave', 'sawtooth (ramp)', 'sine wave', 'clipped sine wave', 'sample/hold', 'random square', 'grunge'];
export const SOURCES = words('none/modwheel/chanpres/polypres/auxctl1/auxctl2/auxctl3'), KEY_SOURCES = words('keybdpos/velocity/random/modwheel/chanpres/polypres/auxctl1/auxctl2/auxctl3');
const PRIORITY = words('low/med/high/abso'), OS2 = 'SP+ (OS 2) only. With OS 1 it must be 0.';

// ------------------------------------------------------------------ tone
const env = (n, o) => {
  const a = { section: 'env', group: `Envelope ${n}` }, id = `env${n}`;
  return [both(`${id}Attack`, 'Attack', o, { ...a, help: 'The time. Above 0: a linear rise. Below 0: an exponential rise.' }), byte(`${id}Sustain`, 'Sustain', o + 1, { ...a, format: (v) => (v ? String(v) : 'gt'), parse: (t) => (/^\s*g/i.test(t) ? 0 : num(t) === null ? null : clip(num(t), 0, 99)), help: 'gt (gate): the envelope follows the key. 1 to 99 (trigger): it plays through, and this is how long it stays at the top.' }),
    byte(`${id}Decay`, 'Decay', o + 2, { ...a, format: (v) => (v === 99 ? '∞' : String(v)), parse: (t) => (/[∞i]/i.test(t) ? 99 : num(t) === null ? null : clip(num(t), 0, 99)), help: 'Used in gate mode only. ∞: the level stays while the key is held.' }), byte(`${id}Release`, 'Release', o + 3, a)];
};
export const envelopeOf = (id) => ({ envelope: (_ps, d) => { const at = id === 'env1' ? 0x12 : 0x16, gate = !d[at]; return { keys: { attack: `${id}Attack`, ...(gate ? { decay: `${id}Decay` } : { hold: `${id}Sustain` }), release: `${id}Release` }, time: (v) => (Math.abs(v) / 99) ** 2 * 4 }; } });
const bit = (k, label, offset, shift, names, at) => byte(k, label, offset, { ...at, max: 1, bits: 1, shift, options: list(names), control: 'list' });
const SUM = ['summed', 'scaled'], POLE = ['bipolar', 'unipolar'], PHASE = ['normal', 'invert'];
/** DCO and pan: five modulations, their modes in one byte. */
function modulated(id, o, modes, at) {
  return [pick(`${id}Env`, 'Envelope', o, ENVELOPES, { ...at, keepNext: true }), both(`${id}EnvAmt`, 'Env amount', o + 1, at), bit(`${id}EnvMode`, 'Env mode', modes, 0, SUM, at), both(`${id}Vel`, 'Velocity', o + 2, at), bit(`${id}VelMode`, 'Vel mode', modes, 1, SUM, at),
    both(`${id}Lfo`, 'LFO', o + 3, at), bit(`${id}LfoPhase`, 'LFO phase', modes, 5, PHASE, at), bit(`${id}LfoMode`, 'LFO mode', modes, 3, SUM, at), bit(`${id}LfoPole`, 'LFO range', modes, 4, POLE, at),
    pick(`${id}Aux`, 'Aux source', o + 4, SOURCES, { ...at, keepNext: true }), both(`${id}AuxAmt`, 'Aux amount', o + 5, at), bit(`${id}AuxMode`, 'Aux mode', modes, 2, SUM, at), bit(`${id}AuxPole`, 'Aux range', modes, 6, ['unipolar', 'bipolar'], at)];
}
const T = (section, group) => ({ section, group });
export const tone = [
  choice('wave', 'wave', 'Wave', 0x0f, T('wave', 'Wave')),
  byte('oneSide', 'Stereo wave', 0x10, { ...T('wave', 'Wave'), max: 1, bits: 1, shift: 7, options: [[0, 'two voices'], [1, 'one voice']], control: 'list', help: 'A stereo wave uses two voices. With one voice only one side sounds. The unit has no page for this.' }),
  pick('startSource', 'Source', 0x34, KEY_SOURCES, { ...T('wave', 'Wave start modulation'), keepNext: true }), both('startAmt', 'Amount', 0x33, { ...T('wave', 'Wave start modulation'), format: (v) => (v ? plus(v) : 'qnt'), parse: (t) => (/q/i.test(t) ? 0 : num(t) === null ? null : clip(num(t), -99, 99)), help: 'qnt: the start moves in the steps of Quantize.' }),
  byte('quantize', 'Quantize', 0x3d, { ...T('wave', 'Wave start modulation'), max: 127, options: many(128, (i) => [i, i ? `${i} steps` : 'none']), control: 'list', help: 'Used when the amount is qnt. With keybdpos as source any number of steps means: as many as the zone has keys.' }),
  ...modulated('dco', 0x25, 0x32, T('wave', 'DCO (pitch)')),
  byte('cutoff', 'Cutoff', 0x1e, T('filter', 'DCF (filter)')), byte('res', 'Resonance', 0x3e, { ...T('filter', 'DCF (filter)'), help: OS2 }), pick('dcfEnv', 'Envelope', 0x1f, ENVELOPES, { ...T('filter', 'DCF (filter)'), keepNext: true }), both('dcfEnvAmt', 'Env amount', 0x20, T('filter', 'DCF (filter)')), both('dcfVel', 'Velocity', 0x21, T('filter', 'DCF (filter)')),
  both('dcfLfo', 'LFO', 0x22, T('filter', 'DCF (filter)')), bit('dcfLfoPhase', 'LFO phase', 0x3c, 1, PHASE, T('filter', 'DCF (filter)')), pick('dcfAux', 'Aux source', 0x23, SOURCES, { ...T('filter', 'DCF (filter)'), keepNext: true }), both('dcfAuxAmt', 'Aux amount', 0x24, T('filter', 'DCF (filter)')),
  pick('dcaEnv', 'Envelope', 0x19, ENVELOPES, T('filter', 'DCA (level)')), both('dcaVel', 'Velocity', 0x1a, T('filter', 'DCA (level)')), both('dcaLfo', 'LFO', 0x1b, T('filter', 'DCA (level)')), bit('dcaLfoPhase', 'LFO phase', 0x3c, 0, PHASE, T('filter', 'DCA (level)')),
  pick('dcaAux', 'Aux source', 0x1c, SOURCES, { ...T('filter', 'DCA (level)'), keepNext: true }), both('dcaAuxAmt', 'Aux amount', 0x1d, T('filter', 'DCA (level)')),
  ...modulated('pan', 0x35, 0x3b, T('filter', 'Pan')),
  ...env(1, 0x11), ...env(2, 0x15),
  pick('lfoShape', 'Waveshape', 0x2c, LFOS, T('env', 'LFO')), byte('lfoSpeed', 'Speed', 0x2b, T('env', 'LFO')), byte('lfoAmt', 'Amount', 0x2d, T('env', 'LFO')), pick('lfoSpeedSource', 'Speed source', 0x2e, SOURCES, { ...T('env', 'LFO'), keepNext: true }), byte('lfoSpeedAmt', 'Speed amount', 0x2f, T('env', 'LFO')),
  pick('lfoAmtSource', 'Amount source', 0x30, SOURCES, { ...T('env', 'LFO'), keepNext: true }), byte('lfoAmtAmt', 'Source amount', 0x31, T('env', 'LFO')),
];
export const toneSections = [{ key: 'wave', label: 'Wave, pitch' }, { key: 'filter', label: 'Filter, level, pan' }, { key: 'env', label: 'Envelopes, LFO' }];

// ------------------------------------------------------------------ map
const inUse = (i) => (d) => ({ hidden: i >= D.zonesOf(d) });
export const zoneAt = (i) => D.FIRST_ZONE + i * D.ZONE;
export const map = [
  byte('zones', 'Zones', 0x10, { section: 'zones', group: 'Map', min: 1, max: D.ZONES, control: 'number', relayout: true, get: D.zonesOf, set: (d, v) => { const was = D.zonesOf(d); d[0x10] = v - 1; if (v < was) d.fill(0, zoneAt(v)); for (let i = was; i < v; i++) { d.copyWithin(zoneAt(i), zoneAt(i - 1), zoneAt(i)); const next = Math.min(127, d[zoneAt(i - 1) + 3] + 1); d[zoneAt(i) + 2] = next; d[zoneAt(i) + 3] = 127; } }, help: 'A new zone begins above the last one. Zones go up the keyboard and do not overlap.' }),
  ...many(D.ZONES, (i) => {
    const o = zoneAt(i), a = { section: 'zones', group: `Zone ${i + 1}` }, id = `z${i + 1}`, hide = inUse(i), tone_ = choice('tone', `${id}Tone`, 'Tone', o + 1, a);
    return [{ ...tone_, dynamic: (d, c) => ({ ...tone_.dynamic(d, c), ...hide(d) }) }, ...[note(`${id}Low`, 'Low key', o + 2, a), note(`${id}High`, 'High key', o + 3, a), both(`${id}Transpose`, 'Transpose', o + 4, { ...a, min: -127, max: 127, control: 'number' }), byte(`${id}Volume`, 'Volume', o + 5, { ...a, control: 'number' }),
      both(`${id}Pan`, 'Pan', o + 6, { ...a, control: 'number', format: panText, parse: panBack }), pick(`${id}Out`, 'Output', o + 7, ['main', 'sub'], a), byte(`${id}Tune`, 'Tuning', o + 8, { ...a, max: 1, bits: 1, shift: 7, options: [[0, 'by note'], [1, 'fixed']], control: 'list' }),
      byte(`${id}Group`, 'Group', o + 9, { ...a, max: 7, bits: 4, options: many(8, (g) => [g, String(g)]), control: 'list' }), byte(`${id}Alloc`, 'Allocation', o + 9, { ...a, max: 1, bits: 4, shift: 4, options: [[0, 'normal'], [1, 'exclus']], control: 'list' })].map((p) => ({ ...p, dynamic: hide }))];
  }).flat(),
];
export const mapSections = [{ key: 'zones', label: 'Zones', rows: { match: /^Zone \d+$/, title: 'Zones', head: 'Zone' } }];
/** The zones in the order that the unit wants, or a text for the user. */
export function sortedZones(data) {
  const d = Uint8Array.from(data), n = D.zonesOf(d), z = many(n, (i) => d.slice(zoneAt(i), zoneAt(i + 1))).sort((a, b) => a[2] - b[2]);
  z.forEach((x, i) => { if (x[2] > x[3]) throw new Error(`A zone goes from ${key(x[2])} to ${key(x[3])}: the low key is above the high key.`); if (i && x[2] <= z[i - 1][3]) throw new Error(`Two zones overlap at ${key(x[2])}. A key can be in one zone only.`); d.set(x, zoneAt(i)); });
  return d;
}

// ------------------------------------------------------------------ preset
function panText(v) { return v ? `${v < 0 ? 'L' : 'R'} ${Math.abs(v)}` : 'center'; }
function panBack(t) { const x = num(String(t).replace(/^[^\d-]*/, '')); return x === null ? (/^\s*c/i.test(t) ? 0 : null) : clip(/^\s*l/i.test(t) ? -Math.abs(x) : x, -99, 99); }
const CC_OFF = [[255, 'off'], ...many(121, (i) => [i, `CC ${i}`])];
function layer(o, L, section) {
  const id = L.toLowerCase(), a = { section, group: `Layer ${L} maps` }, s = { section, group: `Layer ${L} sound` };
  return [
    pick(`${id}Source`, 'Map switch', o + 1, KEY_SOURCES, { ...a, help: 'The four maps change at the switch points of this source.' }), ...[1, 2, 3, 4].map((n) => choice('map', `${id}Map${n}`, `Map level ${n}`, o + 1 + n, a)),
    ...[1, 2, 3].map((n) => byte(`${id}Point${n}`, `Switch point ${n}`, o + 5 + n, { ...a, max: 128, control: 'number', format: (v) => (v === 128 ? 'off' : String(v)), parse: (t) => (/^\s*o/i.test(t) ? 128 : num(t) === null ? null : clip(num(t), 0, 128)), help: 'Above this value the next map plays. Each point is as high as the one before it, or higher.' })),
    both(`${id}Transpose`, 'Transpose', o + 9, s), both(`${id}Bend`, 'Pitch bend', o + 10, { ...s, min: -24, max: 24 }), pick(`${id}Out`, 'Output', o + 11, ['(map)', 'main', 'sub'], s), both(`${id}Pan`, 'Pan', o + 12, { ...s, format: (v) => (v ? panText(v) : '(map)'), parse: (t) => (/map/i.test(t) ? 0 : panBack(t)) }), both(`${id}PanKey`, 'Pan by key', o + 20, s),
    note(`${id}Center`, 'Key center', o + 19, s), both(`${id}Volume`, 'Volume offset', o + 13, s), both(`${id}Cutoff`, 'Cutoff offset', o + 14, s), both(`${id}CutoffKey`, 'Cutoff by key', o + 21, s), both(`${id}Res`, 'Res offset', o + 22, { ...s, help: OS2 }), both(`${id}DcaVel`, 'DCA vel-sens', o + 15, s), both(`${id}DcfVel`, 'DCF vel-sens', o + 16, s), both(`${id}DcfEnv`, 'DCF env amt', o + 17, s),
    byte(`${id}DcoRange`, 'DCO mod range', o + 18, { ...s, format: (v) => `${v} semitones`, parse: (t) => (num(t) === null ? null : clip(num(t), 0, 99)) }),
  ];
}
const groups = (poly, prio, over) => many(8, (g) => { const a = { section: 'voices', group: `Group ${g}` }; return [byte(`poly${g}`, 'Max polyphony', poly + g, { ...a, max: 32, control: 'number', help: 'OS 1: 16 at most. OS 2: 32.' }), pick(`prio${g}`, 'Priority', prio + g, PRIORITY, a), byte(`over${g}`, 'Overflow', over, { ...a, max: 1, bits: 1, shift: g, options: [[0, 'off'], [1, 'on']], control: 'switch', help: 'The notes that this SP cannot play go to its MIDI OUT.' })]; }).flat();
const voices = { key: 'voices', label: 'Voices', rows: { match: /^Group \d$/, title: 'Note groups', head: 'Group' } };
const fxAt = (group) => ({ section: 'fx', group, readOnly: true, dynamic: (d) => ({ hidden: !D.hasFx(d) }) });
const fxByte = (k, label, o, group, more = {}) => byte(k, label, o, { ...fxAt(group), ...more }), fxPick = (k, label, o, names, group) => pick(k, label, o, names, fxAt(group)), fxBoth = (k, label, o, group, more = {}) => both(k, label, o, { ...fxAt(group), ...more });
const effects = [
  fxPick('fxOff', 'Effects', 0x8d, ['active', 'bypassed'], 'Effects'), ...words('EQ/DDL/Chorus/Reverb').flatMap((t, i) => [fxByte(`fx${t}Dry`, `${t} dry`, 0xf2 + 2 * i, 'Effects'), fxByte(`fx${t}Wet`, `${t} wet`, 0xf3 + 2 * i, 'Effects')]),
  ...words('100 Hz/330 Hz/1 kHz/3.3 kHz/10 kHz').map((t, i) => fxBoth(`fxEq${i}`, t, 0x93 + i, 'EQ', { format: (v) => `${plus(v)} dB` })),
  ...words('L/C/R/Fb').flatMap((t, i) => [fxByte(`fxTime${t}`, `Time ${t}`, 0x98 + 2 * i, 'DDL', { size: 2, max: 65535, format: (v) => `${v} ms`, control: 'number' }), fxByte(`fxLevel${t}`, `Level ${t}`, 0xfa + i, 'DDL')]),
  fxByte('fxDepth', 'Depth', 0xf1, 'Chorus'), fxBoth('fxFdbk', 'Feedback', 0xf0, 'Chorus'), fxByte('fxSpeed', 'Speed base', 0x8e, 'Chorus'), fxByte('fxSpeedSpread', 'Speed spread', 0xea, 'Chorus'), fxByte('fxDelay', 'Delay base', 0xee, 'Chorus', { size: 2, max: 999, format: (v) => `${(v / 10).toFixed(1)} ms`, control: 'number' }), fxByte('fxDelaySpread', 'Delay spread', 0xed, 'Chorus'), fxBoth('fxTap1', 'Tap 1', 0xec, 'Chorus'), fxBoth('fxTap234', 'Taps 2, 3, 4', 0xeb, 'Chorus'),
  fxPick('fxType', 'Type', 0x8f, ['Plate', 'Room', 'Hall'], 'Reverb'), fxPick('fxSize', 'Size', 0x90, words('Small/Med/Large/Huge/Enorm'), 'Reverb'), fxByte('fxReverbTime', 'Time', 0x91, 'Reverb', { format: (v) => (v / 10).toFixed(1) }), fxPick('fxDamp', 'Damp', 0x92, words('250Hz/500Hz/1kHz/2kHz/4kHz/8kHz/OFF'), 'Reverb'),
];
const P = (group) => ({ section: 'main', group });
export const preset = [
  pick('mode', 'Mode', 0x0f, ['play layer a only', 'play layer b only', 'play both layers', 'layer a/b switch', 'layer a/b crossfade'], P('Preset mode')),
  pick('switchSource', 'Control source', 0x26, KEY_SOURCES, { ...P('Layer switch / crossfade'), help: 'With the modes layer a/b switch and layer a/b crossfade.' }), byte('pivot', 'Pivot point', 0x27, { ...P('Layer switch / crossfade'), max: 127, control: 'number', format: (v) => `${v} (${key(v)})`, parse: (t) => (num(t) === null ? null : clip(num(t), 0, 127)), help: 'A key when the source is keybdpos, else a value.' }), byte('width', 'Region width', 0x28, { ...P('Layer switch / crossfade'), max: 127, control: 'number' }),
  both('detune', 'Layer detune', 0x23, { ...P('Detune'), format: (v) => `${plus(v)} cents`, parse: (t) => (num(t) === null ? null : clip(num(t), -99, 99)), help: 'Layer a goes down and layer b goes up.' }), pick('detuneSource', 'Source', 0x24, KEY_SOURCES, { ...P('Detune'), keepNext: true }), both('detuneAmt', 'Amount', 0x25, P('Detune')),
  ...[1, 2, 3].map((n) => byte(`aux${n}`, `Aux ctrl ${n}`, 0x1f + n, { ...P('Aux controllers'), max: 255, options: CC_OFF, control: 'list' })),
  ...layer(D.LAYERS[0], 'A', 'a'), ...layer(D.LAYERS[1], 'B', 'b'), ...groups(0x10, 0x18, 0x29), ...effects,
];
export const presetSections = [{ key: 'main', label: 'Preset' }, { key: 'a', label: 'Layer A' }, { key: 'b', label: 'Layer B' }, voices, { key: 'fx', label: 'Effects (SP+)' }];
/** A preset as the unit takes it. */
export const steady = (data) => { const d = Uint8Array.from(data); for (const o of D.LAYERS) for (const i of [7, 8]) d[o + i] = Math.max(d[o + i], d[o + i - 1]); return d; };

// ------------------------------------------------------------------ multi, wave, settings
export const multi = [
  ...many(16, (c) => { const a = { section: 'channels', group: `Channel ${c + 1}` }; return [byte(`on${c}`, 'On', 0x10, { ...a, size: 2, max: 1, bits: 1, shift: c, options: [[0, 'on'], [1, 'off']], control: 'list' }), choice('preset', `preset${c}`, 'Preset', 0x22 + c, a), byte(`volume${c}`, 'Volume', 0x32 + c, { ...a, max: 127 })]; }).flat(),
  byte('fxChannel', 'FX of channel', 0x0f, { section: 'voices', group: 'Effects (SP+)', max: 15, options: many(16, (c) => [c, String(c + 1)]), control: 'list', help: 'SP+ (OS 2): the effects are those of the preset on this channel.' }), ...groups(0x12, 0x1a, 0x42),
];
export const multiSections = [{ key: 'channels', label: 'Channels', rows: { match: /^Channel \d+$/, title: 'Channels', head: 'Channel' } }, voices];
const place = (k, label, offset, more) => byte(k, label, offset, { section: 'wave', size: 4, max: 2097151, control: 'number', ...more });
export const wave = [
  byte('loop', 'Loop', 0x0e, { section: 'wave', group: 'Loop', max: 1, bits: 1, shift: 7, options: [[0, 'off'], [1, 'on']], control: 'switch' }), byte('loopWay', 'Direction', 0x0e, { section: 'wave', group: 'Loop', max: 1, bits: 1, shift: 6, options: [[0, 'forward'], [1, 'bidirect']], control: 'list', readOnly: true, help: 'It comes with the sample.' }),
  place('loopStart', 'Loop start', 0x24, { group: 'Loop' }), place('loopEnd', 'Loop end', 0x28, { group: 'Loop' }), byte('loopFrac', 'Length fraction', 0x2d, { section: 'wave', group: 'Loop', max: 999, control: 'number', get: (d) => Math.min(999, Math.round((((d[0x2d] << 16) | (d[0x2e] << 8) | d[0x2f]) * 1000) / 2 ** 24)), set: (d, v) => { const x = Math.round((v * 2 ** 24) / 1000); d.set([x >> 16, (x >> 8) & 255, x & 255], 0x2d); }, format: (v) => (v / 1000).toFixed(3), parse: (t) => (num(t) === null ? null : clip(num(t) * 1000, 0, 999)), help: 'A part of one sample, for the pitch of short loops.' }),
  place('start', 'Wave start', 0x18, { group: 'Start and end' }), place('end', 'Wave end', 0x1c, { group: 'Start and end' }),
  byte('pitch', 'Original pitch', 0x36, { section: 'wave', group: 'Pitch', size: 2, max: 12799, control: 'number', format: (v) => `${(v / 100).toFixed(2)} (${key(Math.min(127, Math.round(v / 100)))})`, parse: (t) => { const m = /^\s*([a-g])(#|b)?(-?\d)\s*$/i.exec(t); if (m) return clip((NOTES.indexOf(m[1].toUpperCase()) + (m[2] === '#' ? 1 : m[2] ? -1 : 0) + 12 * (Number(m[3]) + 1)) * 100, 0, 12799); return num(t) === null ? null : clip(num(t) * 100, 0, 12799); }, help: 'The key that plays the wave as it was sampled: a note (C4) or its number (60.50).' }),
  both('fine', 'Finetune', 0x0f, { section: 'wave', group: 'Pitch', format: (v) => `${plus(v)} cents`, parse: (t) => (num(t) === null ? null : clip(num(t), -99, 99)) }),
  byte('stereo', 'Type', 0x0e, { section: 'wave', group: 'The sample', max: 1, bits: 1, shift: 5, options: [[0, 'mono'], [1, 'stereo']], control: 'list', readOnly: true }), place('length', 'Length', 0x20, { group: 'The sample', readOnly: true, format: (v) => `${v.toLocaleString('en')} words` }),
  place('period', 'Rate', 0x30, { group: 'The sample', readOnly: true, format: (v) => (v ? `${rateFromPeriod(v).toLocaleString('en')} Hz` : '-') }),
];
const S = (group) => ({ group });
export const settings = [
  pick('play', 'MIDI notes play', 0, ['per midi rcv mode', "what's on display", 'current edit preset', 'current edit map', 'current edit tone', 'current edit wave'], S('MIDI')), pick('mode', 'MIDI receive mode', 1, ['omni', 'poly', 'multi'], S('MIDI')), byte('channel', 'Omni / poly channel', 2, { ...S('MIDI'), max: 15, options: many(16, (c) => [c, String(c + 1)]), control: 'list' }), pick('program', 'Program change', 4, ['enabled', 'disabled'], S('MIDI')),
  byte('volume', 'Main volume', 3, { ...S('Sound'), max: 127 }), byte('tune', 'Master tune', 8, { ...S('Sound'), size: 2, signed: true, min: -12000, max: 12000, control: 'number', ...scaled((v) => `${v > 0 ? '+' : ''}${(v / 100).toFixed(2)}`, (x) => x * 100, -12000, 12000), help: 'In semitones.' }),
  pick('direct', 'Direct-sample mode', 5, ['one-shot stop at end', 'endless, manual stop'], S('Sampling with a DPM SX')), pick('loopDefault', 'Loop default', 6, ['off', 'on'], S('Sampling with a DPM SX')), pick('limitOn', 'Sampling limit', 7, ['off', 'on'], S('Sampling with a DPM SX')), byte('limit', 'Limit', 10, { ...S('Sampling with a DPM SX'), size: 2, min: 8, max: 16384, control: 'number', format: (v) => `${v} kwords`, parse: (t) => (num(t) === null ? null : clip(num(t), 8, 16384)), help: 'Not more than the free sample memory.' }),
];
export const layoutOf = (params) => [...new Set(params.map((p) => p.group))].map((group) => ({ group }));
