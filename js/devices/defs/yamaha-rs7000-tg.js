// Yamaha RS7000: the tone generator over MIDI. Its own parameter changes: F0 43 10 6A hi mid lo data.. F7 (hi 10, 11, 13 a part, mid the part;
// 01 effects and master; 14 A/D input; 00 system). It takes them and sends none back by itself: no requests, no dumps. With Utility, MIDI Setup,
// TG PARAM OUT on it sends the same messages for what is changed on its panel. Found by sending every address to its operating system 1.22 in
// the project's SH-3 emulator and reading its memory (tests/yamaha-rs7000-emu.test.js). docs/devices/yamaha-rs7000.md.
//
// Data: as the unit keeps them in a song or style. parts 16 x 82 bytes, effects 88 bytes (both also in the disk files, yamaha-rs7000-setup.js);
// system: our own 27 bytes; master effect: the type shown and the 16 values of each of the 8 types.

import * as D from './yamaha-rs7000-data.js';
import { emptyStyleSetup } from './yamaha-rs7000-empty.js';

export const YAMAHA = 0x43, MODEL = 0x6a;
export const PARTS = 16, PART_SIZE = 82, EFFECTS_SIZE = 88, SYSTEM_SIZE = 27, MASTER_SIZE = 1 + 8 * 32;
const list = (texts, from = 0) => texts.map((t, i) => [i + from, t]);
const signed = (v) => (v > 0 ? `+${v}` : String(v));
const around = (zero) => (v) => signed(v - zero);
const seven = (v) => [(v >> 7) & 127, v & 127];
export const partLabel = (p) => `Part ${p + 1}`;

// ------------------------------------------------------------------ voices
const VOICES = D.VOICE_NAMES.map((t) => t.split('|'));
export const KITS = D.KITS.split('|').map((name, pgm) => ({ msb: 126, lsb: 0, pgm, name }));
export const BANK_OPTIONS = [[0, 'GM'], ...D.BANK_NAMES.map((n, l) => [63 * 128 + l, n]), [126 * 128, 'DrumKit'], [64 * 128, 'Samples of the song or style'], [64 * 128 + 1, 'Common samples']];
export const isKitBank = (msb) => msb === 126;
export const isSampleBank = (msb) => msb === 64;
const n3 = (v) => String(v).padStart(3, '0');
const voicesOf = (msb, lsb) => (msb === 0 && lsb === 0 ? VOICES[0] : msb === 63 ? VOICES[lsb + 1] : msb === 126 ? KITS.map((k) => k.name) : null);
/** The voices of a bank: [[program, "001 Name"]]. samples(lsb, program) -> the name of a sample voice, where it is known. */
export function voiceOptions(msb, lsb, samples = null) {
  const names = voicesOf(msb, lsb);
  if (names) return names.map((n, p) => [p, `${n3(p + 1)} ${n}`]).filter(([p]) => names[p]);
  if (isSampleBank(msb)) return Array.from({ length: 128 }, (_, p) => [p, `${n3(p + 1)} ${samples?.(lsb, p) || 'Sample voice'}`]);
  return Array.from({ length: 128 }, (_, p) => [p, n3(p + 1)]);
}
export const voiceName = (msb, lsb, pgm) => voicesOf(msb, lsb)?.[pgm] || (isSampleBank(msb) ? `Sample voice ${n3(pgm + 1)}` : `Voice ${msb}/${lsb}/${n3(pgm + 1)}`);
/** Every kit plays one map: [[note, name]]. */
export const kitNotes = () => KIT_NOTES;
export const KIT_NOTES = D.DRUM_NOTES.split("|").map((t) => { const i = t.indexOf(":"); return [Number(t.slice(0, i)), t.slice(i + 1)]; });

/** What the unit sets by itself when a voice is chosen: [place in the part, value]. */
const SET_AT = [0x14, 0x15, 0x17, 0x1b, 0x1c, 0x30, 0x31, 0x32, 0x33, 0x34, 0x4c], SETS = D.VOICE_SETS.split(' ');
const SET_OF = D.VOICE_SET_OF.map((t) => t.split(' ').flatMap((x) => { const [v, n = 1] = x.split('*').map(Number); return Array(n).fill(v); }));
function voiceSets(msb, lsb, pgm) {
  const bank = msb === 0 && lsb === 0 ? 0 : msb === 63 && lsb < 10 ? lsb + 1 : msb === 126 ? 11 : -1, hex = SETS[SET_OF[bank]?.[pgm] ?? 0];
  return [...SET_AT.map((at, i) => [at, parseInt(hex.slice(i * 2, i * 2 + 2), 16)]), [0x4b, 0], ...EQ_START[0]];
}
/** The EQ values the unit loads with each EQ type, where it does. */
const EQ_START = [[[8, 0], [9, 0], [0x0a, 0], [0x0b, 0x36], [0x0c, 64], [0x0d, 64], [0x0e, 0], [0x0f, 0xe7]]];

// ------------------------------------------------------------------ a part
const OFF_ON = list(['OFF', 'ON']);
export const LFO_WAVES = ['TRI', 'SAW UP', 'SAW DOWN', 'SQU', 'S&H', 'PGM', 'USER'];
const PGM = 5;
/** Part byte 1E: how many steps one turn of the user wave has. The unit takes only the steps in use. */
const LFO_LENGTHS = ['2', '3', '4', '6', '8', '12', '16'], ALL_STEPS = 6;
export const FILTERS = ['BYPASS', 'LPF24D', 'LPF18', 'LPF12', 'HPF24D', 'BPF12D', 'BEF12', 'LPF24A', 'LPF18s', 'LPF6', 'HPF12', 'BPFw', 'BPF6', 'BEF6', 'DualLPF', 'DualHPF', 'DualBPF', 'DualBEF', 'LPF+BPF'];
const EQ_TYPES = ['LOW&HIGH', 'P.EQ', 'BOOST6', 'BOOST12', 'BOOST18', 'THRU'], EQ_HZ = D.EQ_FREQ.split('|');
const OUTPUTS = ['L&R', 'AS1', 'AS2', 'AS3', 'AS4', 'AS5', 'AS6', 'AS1&2', 'AS3&4', 'AS5&6'];
const SYNC = ['16th', '8th/3', '16th.', '8th', '4th/3', '8th.', '4th', '2nd/3', '4th.', '2nd', 'Whole/3', '2nd.', ...Array.from({ length: 5 }, (_, i) => `4th x${i + 4}`)];
const pan = (v) => (v === 64 ? 'C' : v < 64 ? `L${64 - v}` : `R${v - 64}`);
const S64 = { min: 0, max: 127, format: around(64) };
/** [label, place, [hi, lo], more]: two bytes with size 2. */
const PART = [
  ['Voice', [['Volume', 3, [0x10, 0x0d]], ['Pan', 4, [0x10, 0x0e], { min: 1, format: pan }], ['Random Pan', 5, [0x11, 0x33]], ['Dry Level', 0x13, [0x10, 0x15]], ['Reverb Send', 0x12, [0x10, 0x12]], ['Delay Send', 0x11, [0x10, 0x13]], ['Variation Send', 0x10, [0x10, 0x14]],
    ['Output', 6, [0x10, 0x1e], { options: list(OUTPUTS), help: 'L&R: with the effects. AS1-AS6: the individual outputs of the AIEB2 board, without them.' }], ['Mono/Poly', 0x31, [0x10, 4], { options: list(['MONO', 'POLY']) }]]],
  ['Filter', [['Filter Type', 0x4b, [0x13, 0x41], { size: 2, max: 18, options: list(FILTERS), one: true, get: (d, o) => d[o + 1], set: (d, o, v) => { d[o] = 1; d[o + 1] = v; } }], ['Cutoff', 0x49, [0x10, 0x17], S64], ['Resonance', 0x4a, [0x10, 0x18], S64], ['FEG Depth', 0x4d, [0x11, 0x37], S64],
    ['DST', 0x4f, [0x10, 0x19], { min: 32, max: 95, format: around(64), help: 'How far the cutoffs of the two filters lie apart.', dual: true }]]],
  ['Filter EG', [['FEG Attack', 0x3f, [0x10, 0x35], S64], ['FEG Decay', 0x40, [0x10, 0x36], S64], ['FEG Sustain', 0x41, [0x10, 0x3c], S64], ['FEG Release', 0x42, [0x10, 0x38], S64]]],
  ['Amplitude EG', [['AEG Attack', 0x3b, [0x10, 0x21], S64], ['AEG Decay', 0x3c, [0x10, 0x22], S64], ['AEG Sustain', 0x3d, [0x10, 0x28], S64], ['AEG Release', 0x3e, [0x10, 0x24], S64]]],
  ['Pitch', [['Coarse', 0x35, [0x10, 0x0f], { min: 40, max: 88, format: (v) => `${signed(v - 64)} semitones` }], ['Detune', 0x36, [0x10, 0x10], { size: 2, max: 255, format: (v) => signed(Number(((v - 128) / 10).toFixed(1))), bytes: (v) => [v >> 4, v & 15] }],
    ['Bend Range', 0x3a, [0x10, 9], { min: 40, max: 88, format: (v) => `${signed(v - 64)} semitones` }], ['Pitch Bend', 0x38, null, { size: 2, max: 0x3fff, format: around(0x2000), bend: true }]]],
  ['Pitch EG', [['PEG Initial Level', 0x43, [0x10, 0x2f], S64], ['PEG Attack', 0x44, [0x10, 0x2b], S64], ['PEG Decay', 0x45, [0x10, 0x2c], S64], ['PEG Sustain Level', 0x46, [0x10, 0x32], S64], ['PEG Release', 0x47, [0x10, 0x2e], S64], ['PEG Release Level', 0x48, [0x10, 0x33], S64]]],
  ['Portamento', [['Portamento', 0x32, [0x10, 0x1c], { options: list(['OFF', 'FINGERED', 'FULL TIME']), get: (d, o) => (d[o] ? 1 + d[o + 1] : 0), set: (d, o, v) => { d[o] = Number(v > 0); if (v) d[o + 1] = v - 1; } }], ['Portamento Time', 0x34, [0x10, 0x1b]]]],
  ['LFO', [['LFO Wave', 0x1b, [0x13, 0], { options: list(LFO_WAVES).filter(([v]) => v !== PGM), pgm: true, help: 'PGM is a wave of the voice: it comes with the voice only. USER: the steps below.' }], ['Key On Reset', 0x14, [0x10, 0x45], { options: list(['OFF', 'EACH-ON', '1ST-ON']) }], ['BPM Sync', 0x15, [0x13, 3], { options: OFF_ON, relayout: true }],
    ['LFO Speed', 0x16, [0x10, 0x40], { ...S64, unless: 0x15 }], ['LFO Speed (synced)', 0x17, [0x13, 2], { min: 5, max: 21, options: list(SYNC, 5), only: 0x15 }], ['LFO Phase', 0x30, [0x13, 1], { options: list(['0', '90', '120', '180', '240', '270'].map((t) => `${t}°`)) }],
    ['Pitch Depth', 0x19, [0x11, 0x31], S64], ['Filter Depth', 0x18, [0x11, 0x32], S64], ['Amp Depth', 0x1a, [0x11, 0x30], S64]]],
  ['LFO user wave', [['Slope', 0x1c, [0x13, 5], { options: list(['OFF', 'UP', 'DOWN', 'UP&DOWN']) }], ['Step Count', 0x1e, [0x13, 4], { options: list(LFO_LENGTHS), help: 'The steps in one turn of the LFO.' }], ...Array.from({ length: 16 }, (_, i) => [`Step ${i + 1}`, 0x1f + i, [0x13, 6 + i], { control: 'number' }])]],
  ['EQ', [['EQ Type', 8, [0x13, 0x43], { options: list(EQ_TYPES), relayout: true }], ['EQ Low Freq', 0x0a, [0x13, 0x45], { size: 2, min: 46, max: 182, hz: true, eq: [0] }], ['EQ Low Gain', 0x0c, [0x13, 0x47], { min: 32, max: 96, format: around(64), eq: [0] }],
    ['EQ High Freq', 0x0e, [0x13, 0x48], { size: 2, min: 131, max: 241, hz: true, eq: [0] }], ['EQ High Gain', 0x0d, [0x13, 0x4a], { min: 32, max: 96, format: around(64), eq: [0] }],
    ['EQ Freq', 0x0a, [0x13, 0x45], { size: 2, min: 83, max: 251, hz: true, eq: [1] }], ['EQ Gain', 0x0c, [0x13, 0x47], { min: 32, max: 96, format: around(64), eq: [1] }], ['EQ Q', 9, [0x13, 0x44], { max: 31, eq: [1] }]]],
];
const u16 = (d, o) => (d[o] << 8) | d[o + 1];
const isEq = (d, base, eq) => eq.includes(d[base + 8]);
const slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, '');
export const BANK_AT = 0, PROGRAM_AT = 2;
export const partParams = Array.from({ length: PARTS }, (_, p) => {
  const o = p * PART_SIZE, base = { section: `p${p}`, part: p };
  const known = (d) => { const v = d[o] * 128 + d[o + 1]; return BANK_OPTIONS.some(([x]) => x === v) ? {} : { options: [...BANK_OPTIONS, [v, `Bank ${v >> 7}/${v & 127}`]] }; };
  const choose = (d) => { for (const [at, v] of voiceSets(d[o], d[o + 1], d[o + 2])) d[o + at] = v; };
  return [
    { ...base, key: `p${p}_bank`, label: 'Bank', group: 'Voice', offset: o, size: 2, min: 0, max: 0x3fff, options: BANK_OPTIONS, control: 'list', relayout: true, voice: true, get: (d) => d[o] * 128 + d[o + 1],
      set: (d, v) => { d[o] = v >> 7; d[o + 1] = v & 127; const l = voiceOptions(d[o], d[o + 1]); if (!l.some(([x]) => x === d[o + 2])) d[o + 2] = l[0][0]; choose(d); }, dynamic: known, help: 'Goes out together with the voice.' },
    { ...base, key: `p${p}_voice`, label: 'Voice', group: 'Voice', offset: o + 2, min: 0, max: 127, options: voiceOptions(0, 0), control: 'list', relayout: true, voice: true, get: (d) => d[o + 2], set: (d, v) => { d[o + 2] = v; choose(d); },
      dynamic: (d) => ({ options: voiceOptions(d[o], d[o + 1]) }), help: 'A voice brings its own filter type, LFO, portamento and mono/poly settings, and sets the EQ back.' },
    ...PART.flatMap(([group, rows]) => rows.map(([label, at, id, m = {}]) => {
      const { get, set, unless, only, eq, hz, dual, pgm, ...more } = m;
      return { min: 0, max: 127, ...base, key: `p${p}_${slug(label)}`, label, group, offset: o + at, id, ...more,
        ...(hz ? { format: (v) => `${EQ_HZ[v] ?? v} Hz`, control: 'knob' } : {}), ...(more.options ? { min: more.options[0][0], max: more.options.at(-1)[0] } : {}),
        ...(get ? { get: (d) => get(d, o + at), set: (d, v) => set(d, o + at, v), relayout: true } : {}),
        ...(label === 'EQ Type' ? { get: (d) => d[o + 8], set: (d, v) => { d[o + 8] = v; const s = v === 0 ? [[0x0b, 0x36], [0x0c, 64], [0x0d, 64], [0x0f, 0xe7]] : v === 1 ? [[0x0b, 0x9d], [0x0c, 64], [0x0d, 0], [0x0f, 0]] : [[0x0b, 0], [0x0c, 0], [0x0d, 0], [0x0f, 0]]; d[o + 0x0a] = d[o + 0x0e] = 0; for (const [a, x] of s) d[o + a] = x; } } : {}),
        ...(eq ? { dynamic: (d) => ({ hidden: !isEq(d, o, eq) }) } : pgm ? { max: 6, pgm, dynamic: (d) => (d[o + at] === PGM ? { options: list(LFO_WAVES) } : {}) } : dual ? { always: true, dynamic: (d) => ({ hidden: d[o + 0x4c] < 14 }) } : unless !== undefined ? { always: true, dynamic: (d) => ({ hidden: !!d[o + unless] }) } : only !== undefined ? { always: true, dynamic: (d) => ({ hidden: !d[o + only] }) } : {}) };
    })),
  ];
}).flat();

// ------------------------------------------------------------------ effects
const KEEP = new Set(['LFO', 'EQ', 'HPF', 'LPF', 'ER/REV', 'L', 'R', 'C', 'LCH', 'RCH', 'L/R', 'F/R', 'AEG', 'BPM', 'AM', 'PM', 'FM', 'DRY/WET', 'ON/OFF', 'SW', 'L>R', 'R>L', 'L1', 'L2', 'R1', 'R2', 'EG', 'AMP/VCF']);
/** The unit's capitals as a label. */
export const nice = (t) => t.split(' ').map((w, i) => (KEEP.has(w) || /\d/.test(w) ? w : i ? w.toLowerCase() : w[0] + w.slice(1).toLowerCase())).join(' ');
/** The values of a setting: [first, last, texts] of the data file as fields of a parameter. */
const shown = new Map();
function valueView(row) {
  if (shown.has(row)) return shown.get(row);
  const [min, max, t] = row;
  let v;
  if (t[0] === '=') {
    const [a, step, dec, plus, ...unit] = t.slice(1).split(','), u = unit.join(',');
    v = { min, max, options: undefined, format: (x) => { const n = (Number(a) + Number(step) * (x - min)) / 10 ** Number(dec); return `${n > 0 && plus === '1' ? '+' : ''}${n.toFixed(Number(dec))}${u}`; } };
  } else { const l = list(t.split('|'), min); v = l.length <= 24 && l.some(([, x]) => !/^[+-]?[\d.]/.test(x)) ? { min, max, options: l, control: 'list' } : { min, max, options: undefined, format: (x) => l[x - min]?.[1] ?? String(x) }; }
  shown.set(row, v);
  return v;
}
const hexWords = (h, n) => Array.from({ length: n }, (_, i) => parseInt(h.slice(i * 4, i * 4 + 4), 16));
/** The three effects: where they lie, how many settings, their tables, and what follows the settings: [label, place, lo]. */
export const FX = {
  reverb: { label: 'Reverb', mid: 0, at: 0, slots: 10, types: D.REVERB_TYPES, kinds: D.REVERB_KINDS, values: D.REVERB_VALUES, tail: [['Reverb Return', 0x16, 0x16], ['Reverb Pan', 0x17, 0x17]] },
  delay: { label: 'Delay / Chorus', mid: 1, at: 0x18, slots: 10, types: D.DELAY_TYPES, kinds: D.DELAY_KINDS, values: D.DELAY_VALUES, tail: [['Delay Return', 0x2e, 0x16], ['Delay Pan', 0x2f, 0x17], ['Delay To Reverb', 0x30, 0x18]] },
  variation: { label: 'Variation', mid: 2, at: 0x32, slots: 16, types: D.VARIATION_TYPES, kinds: D.VARIATION_KINDS, values: D.VARIATION_VALUES, tail: [['Variation Return', 0x54, 0x22], ['Variation Pan', 0x55, 0x23], ['Variation To Reverb', 0x56, 0x24], ['Variation To Delay', 0x57, 0x25]] },
};
export const typeOf = (kind, d) => FX[kind].types.find((t) => t[1] === u16(d, FX[kind].at)) ?? null;
/** A type with its own start values, as the unit loads them. Return, pan and sends stay. */
export function loadType(kind, code, d) {
  const x = FX[kind], t = x.types.find((e) => e[1] === code);
  d[x.at] = code >> 8; d[x.at + 1] = code & 255;
  if (t) hexWords(t[3], x.slots).forEach((v, i) => { if (x.kinds[t[2]].some((r) => r[0] === i)) { d[x.at + 2 + i * 2] = v >> 8; d[x.at + 3 + i * 2] = v & 255; } });
}
export const slotRow = (kind, d, i) => { const t = typeOf(kind, d); return t ? FX[kind].kinds[t[2]].find((r) => r[0] === i) ?? null : null; };
const effectParams = Object.entries(FX).flatMap(([kind, x]) => [
  { key: `${kind}Type`, section: kind, group: x.label, label: 'Type', offset: x.at, size: 2, min: 0, max: 0x7f7f, options: x.types.map((t) => [t[1], t[0]]), control: 'list', relayout: true, fx: kind, get: (d) => u16(d, x.at), set: (d, v) => loadType(kind, v, d), help: 'A new type brings its own settings.' },
  ...Array.from({ length: x.slots }, (_, i) => ({ key: `${kind}P${i + 1}`, section: kind, group: `${x.label} settings`, label: `Setting ${i + 1}`, offset: x.at + 2 + i * 2, size: 2, min: 0, max: 0x3fff, fx: kind, slot: i,
    dynamic: (d) => { const r = slotRow(kind, d, i); return r ? { label: nice(r[2]), ...valueView(x.values[r[1]]) } : { hidden: true }; } })),
  ...x.tail.map(([label, offset, lo]) => ({ key: slug(label), section: kind, group: x.label, label, offset, min: /Pan/.test(label) ? 1 : 0, max: 127, fx: kind, lo, ...(/Pan/.test(label) ? { format: pan } : {}) })),
]);

// ------------------------------------------------------------------ system: tune, outputs, A/D input, master EQ
const LEVELS = list(['+0 dB', '+6 dB', '+12 dB', '+18 dB']), V = D.VARIATION_VALUES;
const freqs = (lo, hi, id) => { const [first, , t] = V[id], l = t.split('|'); return { min: lo, max: hi, format: (v) => l[v - first] ?? String(v), control: 'knob' }; };
const BANDS = [['Low', 0, freqs(10, 40, 21)], ['Mid 1', 8, freqs(14, 54, 33)], ['Mid 2', 0x0c, freqs(14, 54, 33)], ['High', 0x10, freqs(28, 58, 23)]];
const AD = [['Volume', 0x0d], ['Pan', 0x0e], ['Reverb Send', 0x12], ['Delay Send', 0x13], ['Variation Send', 0x14]];
const systemParams = [
  { key: 'tune', group: 'System', label: 'Master Tune', offset: 0, size: 2, min: 0, max: 2047, format: (v) => `${signed(Number(((v - 1024) / 10).toFixed(1)))} cents`, control: 'knob', id: [0, 0, 2], bytes: (v) => [v >> 12, (v >> 8) & 15, (v >> 4) & 15, v & 15] },
  { key: 'volume', group: 'System', label: 'Master Volume', offset: 2, min: 0, max: 127, master: true, help: 'Kept in the song or style shown.' },
  { key: 'stereoOut', group: 'System', label: 'Stereo Out Level', offset: 3, min: 0, max: 3, options: LEVELS, id: [0, 0, 7] }, { key: 'asOut', group: 'System', label: 'AS Out Level', offset: 4, min: 0, max: 3, options: LEVELS, id: [0, 0, 8] },
  ...[0, 1].flatMap((n) => AD.map(([label, lo], i) => ({ key: `ad${n + 1}_${slug(label)}`, group: `A/D input ${n + 1}`, label, offset: 5 + n * 5 + i, min: lo === 0x0e ? 1 : 0, max: 127, id: [0x14, n, lo], ...(lo === 0x0e ? { format: pan } : {}) }))),
  ...BANDS.flatMap(([name, lo, f], i) => [
    { key: `eq${i}_gain`, group: 'Master EQ', label: `${name} Gain`, offset: 15 + i, min: 0x28, max: 0x58, format: (v) => `${signed(v - 64)} dB`, id: [1, 0x40, lo] }, { key: `eq${i}_freq`, group: 'Master EQ', label: `${name} Frequency`, offset: 19 + i, ...f, id: [1, 0x40, lo + 1] },
    { key: `eq${i}_q`, group: 'Master EQ', label: `${name} Q`, offset: 23 + i, min: 1, max: 120, format: (v) => (v / 10).toFixed(1), id: [1, 0x40, lo + 2] }]),
];
export const systemInit = () => Uint8Array.from([4, 0, 127, 0, 0, 90, 64, 0, 0, 0, 90, 64, 0, 0, 0, 64, 64, 64, 64, 14, 26, 45, 52, 10, 10, 10, 10]);

// ------------------------------------------------------------------ master effect
export const MASTER = D.MASTER_TYPES;
const masterAt = (d, slot) => 1 + d[0] * 32 + slot * 2;
export const masterInit = () => { const d = new Uint8Array(MASTER_SIZE); MASTER.forEach((t, i) => hexWords(t[3], 16).forEach((v, k) => { d[1 + i * 32 + k * 2] = v >> 8; d[2 + i * 32 + k * 2] = v & 255; })); return d; };
const masterRow = (d, i) => MASTER[d[0]]?.[4][i] ?? null;
const masterParams = [
  { key: 'type', group: 'Master effect', label: 'Effect', offset: 0, min: 0, max: 7, options: MASTER.map((t, i) => [i, t[0]]), control: 'list', relayout: true, silent: true, help: 'Choose the same one on the RS7000: no MIDI message changes it.' },
  ...Array.from({ length: 16 }, (_, i) => ({ key: `m${i + 1}`, group: 'Settings', label: `Setting ${i + 1}`, offset: 1 + i * 2, size: 2, min: 0, max: 0x3fff, master16: i, get: (d) => { const r = masterRow(d, i); return r ? u16(d, masterAt(d, r[0])) : 0; },
    set: (d, v) => { const r = masterRow(d, i); if (r) { const o = masterAt(d, r[0]); d[o] = v >> 8; d[o + 1] = v & 255; } },
    dynamic: (d) => { const r = masterRow(d, i), k = MASTER[d[0]][2].match(/../g).findIndex((x) => parseInt(x, 16) === i); return r ? { label: nice(r[2]), ...valueView(V[r[1]]), help: k < 0 ? '' : `Knob ${k + 1} of the Master Effect page.` } : { hidden: true }; } })),
];

/** The live pages start from an empty style: kit on parts 1-8, a synth voice on 9-16. */
const mixer = () => emptyStyleSetup().subarray(0xd00);
export const INIT = { system: systemInit, master: masterInit, effects: () => mixer().slice(0x84, 0x84 + EFFECTS_SIZE), parts: () => mixer().slice(0xdc, 0xdc + PARTS * PART_SIZE) };
export const PARAMS = { system: systemParams, master: masterParams, effects: effectParams, parts: partParams };

// ------------------------------------------------------------------ messages
/** One parameter change. */
export const change = (hi, mid, lo, ...data) => [0xf0, YAMAHA, 0x10, MODEL, hi, mid, lo, ...data, 0xf7];
export const isRs = (raw) => raw?.[0] === 0xf0 && raw[1] === YAMAHA && (raw[2] & 0xf0) === 0x10 && raw[3] === MODEL;
const read = (p, d) => (p.get ? p.get(d) : p.size === 2 ? u16(d, p.offset) : d[p.offset]);
/** The message(s) of one setting, its value already in d. A voice goes with its bank: the unit changes it at the program number. */
export function sendParam(p, _v, d) {
  if (p.silent) return [];
  if (p.part !== undefined) {
    const o = p.part * PART_SIZE;
    if (p.voice) return [change(0x10, p.part, 0, d[o]), change(0x10, p.part, 1, d[o + 1]), change(0x10, p.part, 2, d[o + 2])];
    if (p.bend) { const v = u16(d, p.offset); return [[0xe0 | p.part, v & 127, v >> 7]]; }
    const v = read(p, d);
    if (p.pgm && v === PGM) return [];
    return [change(p.id[0], p.part, p.id[1], ...(p.bytes ? p.bytes(v) : p.size === 2 && !p.one ? seven(v) : [v]))];
  }
  if (p.fx) {
    const x = FX[p.fx], v = read(p, d);
    if (p.slot !== undefined) return slotRow(p.fx, d, p.slot) ? [change(1, x.mid, 2 + p.slot * 2, ...seven(v))] : [];
    return [p.lo === undefined ? change(1, x.mid, 0, v >> 8, v & 127) : change(1, x.mid, p.lo, v)];
  }
  if (p.master16 !== undefined) { const r = masterRow(d, p.master16); return r ? [change(1, 0x41, 2 + r[0] * 2, ...seven(read(p, d)))] : []; }
  if (p.master) return [[0xf0, 0x7f, 0x7f, 4, 1, 0, d[p.offset], 0xf7]];
  return [change(...p.id, ...(p.bytes ? p.bytes(read(p, d)) : [read(p, d)]))];
}
const isCount = (p) => p.id?.[0] === 0x13 && p.id[1] === 4, isLastStep = (p) => p.id?.[0] === 0x13 && p.id[1] === 0x15;
/** Every setting of an object (of one part: `part`), a voice or an effect type before what it changes. The voice's own filter type (its first byte 0) is not sent: it comes with the voice. */
export function objectMessages(key, d, part = null) {
  const out = [], list = part === null ? PARAMS[key] : PARAMS[key].filter((p) => p.part === part);
  for (const p of list) if (!p.key.endsWith('_bank') && (p.always || !p.dynamic?.(d)?.hidden) && !(p.one && !d[p.offset])) {
    if (isCount(p)) out.push(change(0x13, p.part, 4, ALL_STEPS)); // else the steps after the last one in use would not arrive
    else out.push(...sendParam(p, null, d));
    if (isLastStep(p)) out.push(change(0x13, p.part, 4, d[p.part * PART_SIZE + 0x1e]));
  }
  return out;
}
/** Of a message: { hi, mid, lo, data } or null. */
export const parse = (raw) => (isRs(raw) && raw.length > 8 ? { hi: raw[4], mid: raw[5], lo: raw[6], data: Array.from(raw.slice(7, -1)) } : null);
const PART_IDS = new Map(), SYSTEM_IDS = new Map(systemParams.filter((p) => p.id).map((p) => [p.id.join(), p]));
for (const p of partParams) if (p.part === 0 && p.id) { const k = p.id.join(); PART_IDS.set(k, [...(PART_IDS.get(k) ?? []), p]); }
/** The object a message is for: 'parts' | 'effects' | 'master' | 'system' | null. */
export function placeOf(raw) {
  if (raw?.[0] === 0xf0 && raw[1] === 0x7f && raw[3] === 4 && raw[4] === 1 && raw.length === 8) return 'system';
  const m = parse(raw);
  if (!m) return null;
  if (m.hi === 0x10 || m.hi === 0x11 || m.hi === 0x13) return m.mid < PARTS && (PART_IDS.has(`${m.hi},${m.lo}`) || (m.hi === 0x10 && m.lo < 3) || (m.hi === 0x13 && m.lo === 4)) ? 'parts' : null;
  if (m.hi === 1 && m.mid < 3) return 'effects';
  if (m.hi === 1 && m.mid === 0x41) return 'master';
  return SYSTEM_IDS.has([m.hi, m.mid, m.lo].join()) ? 'system' : null;
}
const word = (b) => (b.length > 1 ? b[0] * 128 + b[1] : b[0]);
const put = (p, d, v) => { if (p.set) p.set(d, v); else if (p.size === 2) { d[p.offset] = v >> 8; d[p.offset + 1] = v & 255; } else d[p.offset] = v; };
/** Put messages into an object's data: { data, count }. Also what the unit itself sends (bank select, program change, pitch bend). */
export function applyMessages(key, msgs, base) {
  const d = Uint8Array.from(base), bank = {};
  let count = 0;
  for (const raw of msgs) {
    const s = raw?.[0], ch = s & 15;
    if (key === 'parts' && s >= 0x80 && s < 0xf0) {
      const o = ch * PART_SIZE;
      if ((s & 0xf0) === 0xb0 && (raw[1] === 0 || raw[1] === 32)) { (bank[ch] ??= [d[o], d[o + 1]])[raw[1] ? 1 : 0] = raw[2]; } else if ((s & 0xf0) === 0xc0) voice(ch, bank[ch], raw[1]); else if ((s & 0xf0) === 0xe0) { d[o + 0x38] = raw[2] >> 1; d[o + 0x39] = ((raw[2] & 1) << 7) | raw[1]; count++; }
      continue;
    }
    if (placeOf(raw) !== key) continue;
    count++;
    if (raw[1] === 0x7f) { d[2] = raw[6]; continue; }
    const m = parse(raw), v = word(m.data);
    if (key === 'parts') {
      const o = m.mid * PART_SIZE;
      if (m.hi === 0x10 && m.lo < 2) { (bank[m.mid] ??= [d[o], d[o + 1]])[m.lo] = v; continue; }
      if (m.hi === 0x10 && m.lo === 2) { voice(m.mid, bank[m.mid], v); count--; continue; }
      const p = PART_IDS.get(`${m.hi},${m.lo}`)[0], at = PARAMS_BY.get(`p${m.mid}${p.key.slice(2)}`);
      put(at, d, p.id[1] === 0x10 && m.hi === 0x10 ? m.data[0] * 16 + (m.data[1] ?? 0) : v);
    } else if (key === 'effects') {
      const [kind, x] = Object.entries(FX)[m.mid];
      if (m.lo === 0) loadType(kind, m.data[0] * 256 + (m.data[1] ?? 0), d);
      else if (m.lo >= 2 && m.lo < 2 + x.slots * 2 && !(m.lo & 1)) { d[x.at + m.lo] = v >> 8; d[x.at + m.lo + 1] = v & 255; } else { const t = x.tail.find((e) => e[2] === m.lo); if (t) d[t[1]] = v; else count--; }
    } else if (key === 'master') { const i = (m.lo - 2) / 2; if (Number.isInteger(i) && i >= 0 && i < 16) { const o = masterAt(d, i); d[o] = v >> 8; d[o + 1] = v & 255; } else count--; }
    else { const p = SYSTEM_IDS.get([m.hi, m.mid, m.lo].join()); put(p, d, p.key === 'tune' ? m.data.reduce((a, b) => a * 16 + b, 0) : v); }
  }
  function voice(part, b, pgm) { const o = part * PART_SIZE; if (b) { d[o] = b[0]; d[o + 1] = b[1]; } d[o + 2] = pgm; for (const [at, x] of voiceSets(d[o], d[o + 1], pgm)) d[o + at] = x; count++; }
  return { data: d, count };
}
const PARAMS_BY = new Map(partParams.map((p) => [p.key, p]));
/** Section A-P of the style (0-15) at its next change. */
export const sectionMessage = (n) => [0xf0, YAMAHA, 0x7e, 0, n & 15, 0x7f, 0xf7];
