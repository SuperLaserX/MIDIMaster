// The Alesis QuadraSynth (1993, 76 keys), S4 (1994) and S4 Plus (1995): the units before the QS line, with the same engine,
// SysEx header and program format (alesis-qs-common.js). None of them was checked with its own OS: the ROM inside their CPU is
// in no image. The QuadraSynth and S4 are built from the maker's SysEx document and from their EPROM's parameter tables, dump
// sizes and factory data; the S4 Plus from its EPROM, whose tables and dump code are the QS6's. docs/devices/alesis-quadrasynth.md.
import { getName, qsDefinition } from './alesis-qs-common.js';
import * as P from './alesis-qs-params.js';
import * as QS from './alesis-qs-data.js';
import * as DATA from './alesis-quadra-data.js';
import { firmwarePresets, unpackDiffs, withFirmware } from './firmware-presets.js';
import { fromBase64 } from '../../core/mainlib/format.js';

// ---------------------------------------------------------------- QuadraSynth and S4: where they differ from the QS line
const amt = { min: 0, max: 99 }, cut = (spec, n) => ({ ...spec, options: spec.options.slice(0, n) });
const later = ([f, ...x]) => [f >= 8 ? f + 1 : f, ...x]; // their edit functions have a page more: the effect's number
const SOUND_ROWS = P.SOUND_ROWS.map(([key, label, group, at, bits, spec, op]) => {
  let s = spec, l = label;
  if (key === 'keymode') s = cut(spec, 3);
  else if (key === 'f.wheel') l = 'Pitch wheel';
  else if (/^m\d\.src$/.test(key)) s = cut(spec, 24);
  else if (/^m[4-6]\.gate$/.test(key)) [l, s] = ['Gated', P.SOUND_ROWS.find(([k]) => k === 'm1.gate')[5]];
  else if (/lfo\.shape$/.test(key)) s = cut(spec, 7);
  else if (/env\.(delay|release)$/.test(key)) s = amt;
  return [key, l, group, at, bits, s, later(op)];
});
const DRUM_ROWS = P.DRUM_ROWS.filter(([key]) => key !== 'range').map(([key, label, at, bits, spec, op]) => [key, label, at, bits, key === 'decay' ? amt : spec, later(op)]);
// a mix channel is a byte shorter: one bit chooses User or Preset, and the wheels, aftertouch, pedal and controllers are always on
const MIX_ROWS = P.MIX_ROWS.slice(0, P.MIX_ROWS.findIndex(([k]) => k === 'group') + 1).map(([key, label, group, at, bits, spec, op]) => [key, label, group, at - 3, bits, spec, op]);
const MODS = P.FX_ROWS[0].filter((r) => /^mod\d/.test(r.key));
const FX_ROWS = P.FX_ROWS.slice(0, 4).map((rows, c) => (c !== 1 ? rows : rows.map((r) => { const m = MODS.find((x) => x.key === r.key); return m ? { ...r, bit: m.bit, bits: m.bits } : r; })));
// a new effect of the second configuration, with its modulation in these units' place: no depth
const FX_DEFAULTS = QS.FX_DEFAULTS.slice(0, 4).map((t, c) => {
  if (c !== 1) return t;
  const d = Uint8Array.from(t.match(/../g), (x) => parseInt(x, 16));
  for (const r of P.FX_ROWS[1].filter((x) => /^mod/.test(x.key))) P.setBits(d, r.bit, r.bits, 0);
  for (const r of MODS) P.setBits(d, r.bit, r.bits, /level/.test(r.key) ? 99 : 0);
  return Array.from(d, (x) => x.toString(16).padStart(2, '0')).join('');
});
const layout = (configs) => ({ SOUND_ROWS, DRUM_ROWS, MIX_ROWS, FX_ROWS: FX_ROWS.slice(0, configs), CONFIGS: P.CONFIGS.slice(0, configs), MIX_SIZE: 123, MIX_NAME_AT: 13, MIX_CH_AT: 88, MIX_CH_BITS: 56, BANK_BITS: 1, LINK_AT: 8, FXCH_AT: 9 });

const seq = (n, f) => Array.from({ length: n }, (_, i) => f(i + 1));
const CARDS = { groups: seq(8, (i) => `CART ${i}`), drums: seq(6, (i) => `CRT D${i}`) };
const WORDS = { normal: 'NORMAL', solo: 'CH SOLO', out: 'OUT ' };
const PRG_SEL = [{ name: 'MIDI PRG SEL', value: 'ON', need: 'selecting presets.' }];
const unchecked = 'Built from Alesis\' documents and the unit\'s program memory, not checked with a unit.';
const OLD = { old: true, early: true, wholeFx: true, aux: true, cards: CARDS, global: WORDS, clock: false, reset: false, banks: [[0, 'User'], [1, 'Preset']], moreGroups: [], moreDrums: [], unitSetup: PRG_SEL };

/** The 128 preset effects of the QuadraSynth and S4: their user programs may name one, and no message asks for it by its number. */
const EFFECT = 65, PROGRAM = 350;
const presetEffects = (id, unit, set) => firmwarePresets({
  id, unit, what: 'preset effects', file: `the ${unit}'s program EPROM (256 KB)`, size: 128 * EFFECT,
  // known by the names of the 128 preset programs before them
  find: (b) => { for (let at = 0; at + 0xdf0c + 128 * EFFECT <= b.length; at += 0x8000) if (DATA[`PROGRAMS_${set}`][0].every((t, n) => getName(b.subarray(at + PROGRAM * n, at + PROGRAM * n + PROGRAM), P.PROG_NAME_AT).trimEnd() === t)) return b.slice(at + 0xdf0c, at + 0xdf0c + 128 * EFFECT); return null; },
  shipped: () => unpackDiffs(DATA[`EFFECTS_${set}`], 128, fromBase64(DATA[`FX_BASE_${set}`])),
});
const old = (o) => { const effects = presetEffects(o.id, o.name, o.set); return withFirmware(qsDefinition({ ...OLD, ...o, effects }), effects, ['program']); };

export const quadraSynth = () => old({
  id: 'alesis-quadrasynth', name: 'QuadraSynth', keyboard: true, set: 'QUADRA', layout: layout(3), data: { ...DATA, FX_DEFAULTS },
  globalInit: [55, 0, 0, 30, 0, 0, 0, 8, 9, 10, 11, 2, 4, 1, 0, 0, 1],
  coverage: `Edits the QuadraSynth's programs (four sounds or drums each, with one of three effect configurations), its mixes of 16 channels and its global settings. ${unchecked}`,
});
export const s4 = () => old({
  id: 'alesis-s4', name: 'S4', keyboard: false, set: 'S4', layout: layout(4), data: { ...DATA, FX_DEFAULTS },
  globalInit: [55, 0, 0, 50, 1, 0, 0, 8, 9, 10, 11, 2, 4, 1, 0, 0, 1],
  coverage: `Edits the S4's programs (four sounds or drums each, with one of four effect configurations), its mixes of 16 channels and its global settings. ${unchecked}`,
});
export const s4plus = () => qsDefinition({
  early: true, wholeFx: true, aux: true, long: true, cards: CARDS, global: WORDS, clock: false, reset: true, data: DATA, unitSetup: PRG_SEL,
  id: 'alesis-s4plus', name: 'S4 Plus', keyboard: false, set: 'S4P',
  moreGroups: [[24, 'Rhythm'], [25, 'QSPlus'], [26, 'S4Plus']], moreDrums: [[13, 'Wave'], [14, 'Rhythm'], [15, 'S4Plus']],
  globalInit: [25, 0, 0, 50, 1, 0, 0, 11, 12, 91, 93, 7, 4, 1, 0, 0, 1, 0, 1, 2],
  coverage: `Edits the S4 Plus's programs (four sounds or drums each, with one of five effect configurations), its mixes of 16 channels and its global settings. ${unchecked}`,
});
