// Roland XP-10: 61-key GS synthesizer (28 voices, 16 parts, H8/510), OS 1.02. Its own memory goes over model 7Bh: the
// performance playing and 64 stored ones, 256 user tones, 20 user drum sets, the system settings. Its GS side (model 42h) is that
// of the 28-voice Sound Canvas (roland-gs.js). Addresses, sizes, limits and texts were read from its ROM and checked by running its
// own OS (tools/roland/xp10/machine.mjs, tests/roland-xp10-emu.test.js). Notes: docs/devices/roland-xp10.md.
//
// Model 7Bh, 3-byte addresses, each byte as two nibbles (high first), packets of up to 128 data bytes:
//   10 00 00   system, 22 bytes, one byte at a time or all
//   20 00 00   user performances, 64 x 272 bytes
//   28 00 00   the performance playing, 272 bytes; it is taken when its last byte arrives, so it always goes whole
//   30 00 00   user tones, 256 x 10 bytes: tone (CC 0, program), eight offsets
//   38 00 00   user drum sets, 20 x 514 bytes: -, program, then level, pitch, pan, reverb (128 each)
// The OS also takes 50, 58, 60 and 68 00 00 (another model's memory, written over the drum sets): never sent from here.
//
// Performance bytes: 0-31 common; 32 on, per block (block 0 is part 10): the tone in use (2 bytes each), then columns of 16.

import { dt1, rq1, parseDt1, readBlock, addrToInt, intToAddr } from '../../core/midi/roland.js';
import { writeParam } from '../../core/model/memmap.js';
import { fromBase64 } from '../../core/mainlib/format.js';
import * as D from './roland-xp10-data.js';
import { gsModule, hexBytes, noteText, partPanText, partOfBlock, BLOCK_OF_PART, GS_MODEL, PART_SIZE, SYS_SIZE, MAP_SIZE, drumByte } from './roland-gs.js';
import { tuneText } from './roland-sc-common.js';
import { xp10Translators } from './roland-xp10-translate.js';

export const MODEL = [0x7b];
export const PERF_SIZE = 272, TONE_SIZE = 10, SET_SIZE = 514, SYSTEM_SIZE = 22;
export const PERFS = 64, TONES_COUNT = 256, SETS = 20;
const NAME = 'XP-10';
const dev = (ctx) => ctx?.deviceId ?? 0x10;
const OFFON = [[0, 'Off'], [1, 'On']];
const named = (list) => list.map((l, i) => [i, l]);
const offset64 = (v) => `${v > 64 ? '+' : ''}${v - 64}`;
const two = (v) => String(v).padStart(2, '0');
const three = (v) => String(v).padStart(3, '0');

// ------------------------------------------------------------------ the GS side
const kits = D.KITS.map(([pc, name, notes]) => ({ pc, name, notes: D.NOTES[notes] }));
const KIT_VALUES = D.KITS.map((k) => fromBase64(k[3]));
export const GS = gsModule({
  id: 'roland-xp10', name: NAME, tones: D.TONES, kits, kitValues: (i) => KIT_VALUES[i],
  reverbs: D.REVERBS, choruses: D.CHORUSES, reverbPresets: D.REVERB_PRESETS, chorusPresets: D.CHORUS_PRESETS,
  system: hexBytes(D.GS_SYSTEM), drumPart: hexBytes(D.GS_DRUM_PART), part: hexBytes(D.GS_PART), tune: tuneText,
  voiceLimit: true, chain: true, receiveBank: true, fallback: false, kitRound: 0,
  partsNote: 'Every GS setting of the 16 parts. A performance keeps only those on its own page; the rest last until the XP-10 is switched off.',
  multiNote: 'Choosing a drum part\'s kit loads the kit\'s own values into its drum map.',
});
const { toneName } = GS;
const kitIndex = (pc) => kits.findIndex((k) => k.pc === pc);

// ------------------------------------------------------------------ the performance
const PAIR = 32, NO = 64, LEVEL = 80, PAN = 96, REVERB = 112, CHORUS = 128, CHANNEL = 144, PORTA = 160, BEND = 176, SHIFT = 192, SENSE = 208, RESERVE = 224, ASSIGN = 240, FLAGS = 256;
const PRESET = 0x10, VARIATION = 0x80, SCALE = 0x40, VOICES = 28;
/** Values of the Tone list: a preset tone as bank * 256 + program, then the other groups. */
const USER_TONE = 0x10000, PRESET_SET = 0x20000, USER_SET = 0x30000;
const isRhythm = (d, b) => !!(d[ASSIGN + b] & 0x10);
const drumOf = (d, b) => (isRhythm(d, b) ? (d[ASSIGN + b] & 0x20 ? 1 : 2) : 0);
/** What part (block) b plays, as a value of the Tone list. */
export function toneOf(d, b) {
  const f = d[FLAGS + b], no = d[NO + b], bank = d[PAIR + 2 * b], pc = d[PAIR + 2 * b + 1];
  if (isRhythm(d, b)) return f & PRESET ? PRESET_SET + (kitIndex(pc) >= 0 ? kitIndex(pc) : no) : USER_SET + no;
  return f & PRESET ? bank * 256 + pc : USER_TONE + (no & 127) + (f & 1) * 128;
}
export const userToneNo = (i) => `User${(i >> 7) + 1}:${three((i & 127) + 1)}`;
const nameAt = (ctx, key, bank, i) => ctx?.names?.[key]?.get?.(`${bank}:${i}`) ?? null;
const NAME_PAIR = new Map();
D.TONES.forEach((list, pc) => list.forEach(([bank, n]) => { if (!NAME_PAIR.has(n) || NAME_PAIR.get(n)[0] > bank) NAME_PAIR.set(n, [bank, pc]); }));
function setTone(d, b, v) {
  const keep = d[FLAGS + b] & SCALE, pair = (bank, pc) => { d[PAIR + 2 * b] = bank; d[PAIR + 2 * b + 1] = pc; };
  if (v >= USER_SET) { d[NO + b] = v - USER_SET; d[FLAGS + b] = keep; pair(0, kits[v - USER_SET]?.pc ?? 0); }
  else if (v >= PRESET_SET) { d[NO + b] = v - PRESET_SET; d[FLAGS + b] = keep | PRESET; pair(0, kits[v - PRESET_SET]?.pc ?? 0); }
  else if (v >= USER_TONE) { d[NO + b] = (v - USER_TONE) & 127; d[FLAGS + b] = keep | (((v - USER_TONE) >> 7) & 1); }
  else { d[NO + b] = v & 127; d[FLAGS + b] = keep | PRESET | (v >> 8 ? VARIATION : 0); pair(v >> 8, v & 127); }
}
/** The tone behind a user tone or drum set, by the names read: the XP-10 works a user tone's out itself, a drum set's it takes from here. */
function pairFromNames(d, b, v, ctx) {
  if (v >= USER_SET) { const k = kits.find((x) => x.name === nameAt(ctx, 'drumSet', 0, v - USER_SET)); if (k) d[PAIR + 2 * b + 1] = k.pc; }
  else if (v >= USER_TONE && v < PRESET_SET) { const i = v - USER_TONE, p = NAME_PAIR.get(nameAt(ctx, 'tone', i >> 7, i & 127)); if (p) [d[PAIR + 2 * b], d[PAIR + 2 * b + 1]] = p; }
}
const PRESET_TONES = GS.TONE_OPTIONS;
const SET_OPTIONS = kits.map((k, i) => [PRESET_SET + i, `Preset ${two(i + 1)} ${k.name}`]);
const toneList = (ctx) => [...PRESET_TONES, ...Array.from({ length: TONES_COUNT }, (_, i) => [USER_TONE + i, `${userToneNo(i)} ${nameAt(ctx, 'tone', i >> 7, i & 127) ?? ''}`.trimEnd()])];
const setList = (ctx) => [...SET_OPTIONS, ...Array.from({ length: SETS }, (_, i) => [USER_SET + i, `User ${two(i + 1)} ${nameAt(ctx, 'drumSet', 0, i) ?? ''}`.trimEnd()])];
const withNow = (list, v) => (list.some(([x]) => x === v) ? list : [...list, [v, `No tone (${v >> 8}, ${(v & 255) + 1})`]]);
const partToneName = (d, b) => (isRhythm(d, b) ? kits[kitIndex(d[PAIR + 2 * b + 1])]?.name : toneName(d[PAIR + 2 * b], d[PAIR + 2 * b + 1])) ?? '';

export const PERF = [];
const C = (offset, label, group, extra = {}) => PERF.push({ key: `c${two(offset)}`, offset, label, group, section: extra.section ?? 'common', ...(extra.options ? {} : { min: 0, max: 127 }), ...extra });
const PART_LIST = BLOCK_OF_PART.map((b, i) => [b, `Part ${i + 1}`]);
C(2, 'Level', 'Performance', { gs: (d) => [[0x40, 0, 4], [d[2]]] });
C(3, 'Keyboard mode', 'Keyboard', { options: [[0, 'Single'], [4, 'Dual'], [0x14, 'X-Dual'], [8, 'Split']], help: 'X-Dual: a pedal, the modulation or a slider fades between the two parts and sets their levels.' });
C(12, 'Upper part', 'Keyboard', { options: PART_LIST, help: 'The part the keyboard plays; in Split the keys above the split point.' });
C(11, 'Lower part', 'Keyboard', { options: PART_LIST, help: 'The second part in Dual, X-Dual and Split.' });
C(5, 'Split point', 'Keyboard', { min: 36, max: 97, format: noteText, control: 'list' });
C(6, 'Transpose', 'Keyboard', { shift: 0, bits: 7, min: 40, max: 88, format: offset64, help: 'Semitones, for the keyboard.' });
PERF.push({ key: 'transposeOn', offset: 6, label: 'Transpose on', group: 'Keyboard', section: 'common', options: OFFON, control: 'switch', get: (d) => (d[6] & 0x80 ? 0 : 1), set: (d, v) => { d[6] = (d[6] & 0x7f) | (v ? 0 : 0x80); } });
C(13, 'X-Dual control', 'Keyboard', { options: [[0, 'Pedal'], [1, 'Modulation'], [2, 'Slider']], help: 'What fades between the two parts in X-Dual.' });
C(8, 'Reverb', 'Effects', { options: named(D.REVERBS), help: 'Sets all the reverb\'s values.' });
C(7, 'Reverb level', 'Effects');
C(10, 'Chorus', 'Effects', { options: named(D.CHORUSES), help: 'Sets all the chorus\'s values.' });
C(9, 'Chorus level', 'Effects');
C(14, 'Modulation assign', 'Controls', { options: named(D.MODS), help: 'What the modulation lever changes.' });
C(15, 'Modulation depth', 'Controls', { format: offset64 });
C(16, 'Pedal assign', 'Controls', { options: named(D.PEDALS) });
C(17, 'Pedal depth', 'Controls', { format: offset64, help: 'Not used by HOLD and EXPRESSION.' });
C(18, 'Slider assign', 'Controls', { options: named(D.SLIDERS), help: 'Slider 1 | slider 2.' });
C(4, 'Transmit channel', 'MIDI', { options: [[0, 'Part'], ...Array.from({ length: 16 }, (_, i) => [i + 1, String(i + 1)])], help: 'Part: the keyboard sends on the channel of the part it plays.' });
PERF.push({ key: 'rxTone', offset: 31, label: 'Receive tone change', group: 'MIDI', section: 'common', options: OFFON, control: 'switch', get: (d) => (d[31] ? 0 : 1), set: (d, v) => { d[31] = v ? 0 : 1; } });
const A = (offset, label, extra) => C(offset, label, 'Arpeggio', { section: 'arp', ...extra });
A(30, 'Arpeggio', { shift: 0, bits: 1, options: OFFON, control: 'switch', key: 'arpOn', help: 'ARP SW.' });
A(30, 'Palette', { shift: 1, bits: 1, options: OFFON, control: 'switch', key: 'palette', help: 'The sliders work the arpeggio.' });
A(25, 'Style', { options: named(D.STYLES), after: (d) => { D.STYLE_BYTES.forEach((at, i) => { d[at] = D.STYLE_PRESETS[d[25]]?.[i] ?? d[at]; }); }, help: 'Also sets motif, beat pattern, shuffle and groove.' });
A(19, 'Motif', { options: named(D.MOTIFS), help: 'The order the notes play in.' });
A(23, 'Beat pattern', { options: named(D.BEATS) });
A(21, 'Tempo', { min: 20, max: 250 });
A(20, 'Octave range', { signed: true, min: -3, max: 3, format: (v) => `${v > 0 ? '+' : ''}${v}` });
A(24, 'Key velocity', { format: (v) => (v ? String(v) : 'REAL'), help: 'REAL: as played.' });
A(26, 'Shuffle rate', { min: 50, max: 90 });
A(27, 'Groove rate', { min: 0, max: 100 });
A(28, 'Slider 1', { options: named(D.ARP_SLIDERS), help: 'What slider 1 changes with the palette on.' });
A(29, 'Slider 2', { options: named(D.ARP_SLIDERS), help: 'What slider 2 changes with the palette on.' });
A(22, 'Sync source', { options: [[0, 'INT'], [1, 'MIDI']] });

const reserveSum = (d) => d.subarray(RESERVE, RESERVE + 16).reduce((a, b) => a + b, 0);
for (let b = 0; b < 16; b++) {
  const P = (at, label, group, extra = {}) => PERF.push({ key: `p${b.toString(16)}_${extra.id ?? at}`, offset: at + b, label, group, section: `b${b.toString(16)}`, block: b, ...(extra.options ? {} : { min: 0, max: 127 }), ...extra });
  const gs = (a, at) => (d) => [[0x40, 0x10 | b, a], [d[at + b]]];
  P(0, 'Tone', 'Part', {
    id: 'tone', offset: NO + b, options: [...toneList(), ...setList()], get: (d) => toneOf(d, b), set: (d, v) => setTone(d, b, v), after: (d, v, ctx) => pairFromNames(d, b, v, ctx),
    dynamic: (d, ctx) => ({ options: withNow(isRhythm(d, b) ? setList(ctx) : toneList(ctx), toneOf(d, b)) }), help: 'A preset tone (program, variation) or a user tone; a drum part plays a drum set.',
  });
  P(0, 'Tone type', 'Part', {
    id: 'type', offset: ASSIGN + b, options: [[0, 'Tone'], [1, 'Drum 1'], [2, 'Drum 2']], relayout: true, get: (d) => drumOf(d, b), set: (d, v) => { d[ASSIGN + b] = (d[ASSIGN + b] & 0x8f) | (v ? 0x10 | (v << 5) : 0); },
    help: 'Parts on the same drum map play the same set.',
    // the part takes the set already on that map, else the first; back to a tone it takes Piano 1
    after: (d, v) => { const o = v ? BLOCK_OF_PART.find((x) => x !== b && drumOf(d, x) === v) : undefined; setTone(d, b, !v ? 0 : o === undefined ? PRESET_SET : toneOf(d, o)); },
  });
  P(CHANNEL, 'Channel', 'Part', { options: [...Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]), [16, 'Off']], gs: gs(0x02, CHANNEL), help: 'Rx Channel.' });
  P(LEVEL, 'Level', 'Level', { gs: gs(0x19, LEVEL) });
  P(PAN, 'Pan', 'Level', { format: partPanText, gs: gs(0x1c, PAN) });
  P(REVERB, 'Reverb', 'Level', { gs: gs(0x22, REVERB), help: 'Reverb Depth.' });
  P(CHORUS, 'Chorus', 'Level', { gs: gs(0x21, CHORUS), help: 'Chorus Depth.' });
  P(SHIFT, 'Key shift', 'Pitch', { min: 40, max: 88, format: offset64, gs: gs(0x16, SHIFT), help: 'Semitones.' });
  P(BEND, 'Bend range', 'Pitch', { min: 64, max: 88, format: offset64, gs: (d) => [[0x40, 0x20 | b, 0x10], [d[BEND + b]]] });
  P(FLAGS, 'Scale tune', 'Pitch', { shift: 6, bits: 1, options: OFFON, control: 'switch', help: 'The part follows the scale tuning of the System page.' });
  P(SENSE, 'Velocity sense', 'Keys');
  PERF.push({ key: `p${b.toString(16)}_solo`, offset: ASSIGN + b, label: 'Solo', group: 'Keys', section: `b${b.toString(16)}`, block: b, options: OFFON, control: 'switch', get: (d) => (d[ASSIGN + b] & 0x80 ? 0 : 1), set: (d, v) => { d[ASSIGN + b] = (d[ASSIGN + b] & 0x7f) | (v ? 0 : 0x80); }, help: 'One note at a time.' });
  P(PORTA, 'Portamento time', 'Keys', { format: (v) => (v ? String(v) : 'OFF') });
  P(ASSIGN, 'Repeated notes', 'Keys', { id: 'assign', shift: 0, bits: 2, options: [[0, 'Single'], [1, 'Limited multi'], [2, 'Full multi']], help: 'A key struck again stops its last note (Single), keeps some, or keeps every one. No page of the unit shows it.' });
  P(RESERVE, 'Voice reserve', 'Keys', { max: VOICES, dynamic: (d) => ({ max: Math.max(d[RESERVE + b], d[RESERVE + b] + VOICES - reserveSum(d)) }), help: `Voices kept for the part, ${VOICES} in all.` });
}
for (const at of [0, 1]) PERF.push({ key: `spare${at}`, label: `Byte ${at}`, offset: at, section: 'common', group: 'Not used', readOnly: true, hidden: true });

export const perfDefault = () => hexBytes(D.RESET_PERFORMANCE);
/** A performance has no name: the tones the keyboard plays. */
export function perfName(d) {
  const upper = partToneName(d, d[12] & 15), lower = d[3] & 12 ? partToneName(d, d[11] & 15) : '';
  return [upper, lower].filter(Boolean).join(' + ');
}
/** Values the unit's own pages cannot make (it stores what comes): held at their ends. */
function heldPerf(d) {
  for (const p of PERF) {
    if (p.readOnly || p.get || p.bits) continue;
    const v = d[p.offset];
    if (p.options) { if (!p.options.some(([x]) => x === v)) d[p.offset] = perfDefault()[p.offset]; } else if (p.signed) { const s = v > 127 ? v - 256 : v; d[p.offset] = Math.max(p.min, Math.min(p.max, s)) & 255; } else d[p.offset] = Math.max(p.min, Math.min(p.max, v));
  }
  d[6] = (d[6] & 0x80) | Math.max(40, Math.min(88, d[6] & 127));
  for (let b = 0; b < 16; b++) {
    if ((d[ASSIGN + b] & 3) === 3) d[ASSIGN + b] &= 0xfe;
    d[FLAGS + b] &= 0xd1; // bit 5: edited since it was chosen
    if (isRhythm(d, b) && !(d[FLAGS + b] & PRESET)) d[NO + b] = Math.min(SETS - 1, d[NO + b]);
  }
  if (reserveSum(d) > VOICES) d.set(perfDefault().subarray(RESERVE, RESERVE + 16), RESERVE);
  return d;
}

// ------------------------------------------------------------------ a user tone
const OFFSETS = [['Rate', 'Vibrato'], ['Depth', 'Vibrato'], ['Cutoff', 'Filter'], ['Resonance', 'Filter'], ['Attack', 'Envelope'], ['Decay', 'Envelope'], ['Release', 'Envelope'], ['Delay', 'Vibrato']];
export const TONE = [
  { key: 'tone', label: 'Tone', offset: 0, size: 2, options: PRESET_TONES, dynamic: (d) => ({ options: withNow(PRESET_TONES, d[0] * 256 + d[1]) }), group: 'Tone', help: 'The preset tone (program, variation) this user tone starts from.' },
  ...[0, 1, 7, 2, 3, 4, 5, 6].map((i) => ({ key: `m${i}`, label: OFFSETS[i][0], group: OFFSETS[i][1], offset: 2 + i, min: 14, max: i === 2 ? 80 : 114, format: offset64, help: 'Added to the tone\'s own value.' })),
];
export const toneDefault = () => Uint8Array.from([0, 0, 64, 64, 64, 64, 64, 64, 64, 64]);
const toneText = (d) => toneName(d[0], d[1]) ?? '';
const heldTone = (d) => { for (const p of TONE.slice(1)) d[p.offset] = Math.max(p.min, Math.min(p.max, d[p.offset])); return d; };

// ------------------------------------------------------------------ a user drum set
const COLUMNS = [{ label: 'Level', gs: 0, map: 1, a: 2, help: 'The instrument\'s level.' }, { label: 'Pitch', gs: 1, map: 0, a: 1, help: 'Semitones from the preset set\'s own pitch.' }, { label: 'Pan', gs: 3, map: 3, a: 4, help: 'Left to right; Rnd: random.' }, { label: 'Reverb', gs: 4, map: 4, a: 5, help: 'Reverb Depth.' }];
const kitOfSet = (d) => Math.max(0, kitIndex(d[1]));
const kitCell = (kit, k, note) => KIT_VALUES[kit][drumByte(0, COLUMNS[k].map, note)];
export const setDefault = (kit = 0) => { const d = new Uint8Array(SET_SIZE); d[1] = kits[kit].pc; for (let k = 0; k < 4; k++) for (let n = 0; n < 128; n++) d[2 + 128 * k + n] = kitCell(kit, k, n); return d; };
export const DRUMSET = [
  { key: 'set', label: 'Drum set', offset: 1, options: kits.map((k, i) => [k.pc, `${two(i + 1)} ${k.name}`]), group: 'Drum set', relayout: true, after: (d) => { d.set(setDefault(kitOfSet(d)).subarray(2), 2); }, help: 'The preset set this one starts from; its own values are loaded.' },
  ...COLUMNS.flatMap((c, k) => Array.from({ length: 128 }, (_, n) => ({
    key: `s${k}_${n}`, label: `${c.label}, ${noteText(n)}`, offset: 2 + 128 * k + n, k, note: n, min: 0, max: 127, group: 'Instruments', help: c.help,
    ...(k === 1 ? { dynamic: (d) => { const own = kitCell(kitOfSet(d), 1, n); return { min: Math.max(0, own - 24), max: Math.min(127, own + 24), format: (v) => `${v > own ? '+' : ''}${v - own}` }; } } : k === 2 ? { format: partPanText } : {}),
  }))),
  { key: 'spare0', label: 'Byte 0', offset: 0, group: 'Not used', readOnly: true, hidden: true },
];
const setParam = new Map(DRUMSET.map((p) => [p.key, p]));
const setName = (d) => kits[kitIndex(d[1])]?.name ?? '';
const heldSet = (d) => { d[0] = 0; if (kitIndex(d[1]) < 0) return setDefault(0); for (let i = 2; i < SET_SIZE; i++) d[i] = Math.min(127, d[i]); return d; };

// ------------------------------------------------------------------ the system
export const SYSTEM = [];
const Y = (offset, label, group, extra = {}) => SYSTEM.push({ key: `y${two(offset)}`, offset, label, group, ...(extra.options ? {} : { min: 0, max: 127 }), ...extra });
Y(1, 'Master tune', 'Tuning', { size: 2, min: 0x18, max: 0x7e8, format: tuneText });
Y(15, 'Master key shift', 'Tuning', { min: 40, max: 88, format: offset64, help: 'Semitones, for every part but the drums.' });
['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'].forEach((n, i) => Y(3 + i, n, 'Scale tuning', { format: (v) => `${offset64(v)} cent`, help: 'For the parts with Scale tune on.' }));
const inverted = (offset, bit) => ({ options: OFFON, control: 'switch', get: (d) => ((d[offset] >> bit) & 1 ? 0 : 1), set: (d, v) => { d[offset] = (d[offset] & ~(1 << bit)) | (v ? 0 : 1 << bit); } });
Y(19, 'Local control', 'MIDI', { ...inverted(19, 0), help: 'Off: the keyboard plays over MIDI only.' });
Y(21, 'Receive GS reset', 'MIDI', inverted(21, 1));
Y(20, 'Send performance', 'MIDI', { key: 'txPerf', shift: 0, bits: 1, options: OFFON, control: 'switch', help: 'PerformDump: choosing a performance on the panel sends all of it.' });
Y(20, 'Send user banks', 'MIDI', { key: 'txUser', shift: 1, bits: 1, options: OFFON, control: 'switch', help: 'UserBankSel: choosing a user tone sends its bank (CC 0, 64 or 65).' });
const CCS = [...Array.from({ length: 31 }, (_, i) => i + 1), ...Array.from({ length: 32 }, (_, i) => i + 64)].map((c) => [c, `CC ${c}`]);
Y(16, 'Slider 1 controller', 'Controls', { options: CCS });
Y(17, 'Slider 2 controller', 'Controls', { options: CCS });
Y(18, 'Pedal controller', 'Controls', { options: CCS });
Y(0, 'LCD contrast', 'Controls', { options: [0, 1, 2, 3].map((v) => [v, String(v + 1)]) });
export const systemDefault = () => Uint8Array.from([1, 4, 0, ...Array(12).fill(64), 64, 16, 17, 4, 0, 2, 0]);

// ------------------------------------------------------------------ messages
const nibbles = (bytes) => Array.from(bytes).flatMap((b) => [b >> 4, b & 15]);
const bytesOf = (nib) => Uint8Array.from({ length: nib.length >> 1 }, (_, i) => ((nib[2 * i] & 15) << 4) | (nib[2 * i + 1] & 15));
const AREAS = { system: [[0x10, 0, 0], SYSTEM_SIZE, 1], user: [[0x20, 0, 0], PERF_SIZE, PERFS], perf: [[0x28, 0, 0], PERF_SIZE, 1], tone: [[0x30, 0, 0], TONE_SIZE, TONES_COUNT], set: [[0x38, 0, 0], SET_SIZE, SETS] };
const at = (area, i = 0, byte = 0) => addrToInt(AREAS[area][0]) + 2 * (i * AREAS[area][1] + byte);
const write = (from, bytes, ctx) => { const nib = nibbles(bytes), out = []; for (let i = 0; i < nib.length; i += 128) out.push(dt1(MODEL, dev(ctx), intToAddr(from + i, 3), nib.slice(i, i + 128))); return out; };
const gsSet = (addr, data, ctx) => dt1(GS_MODEL, dev(ctx), addr, data);
const perfMessages = (d, ctx) => write(at('perf'), heldPerf(Uint8Array.from(d)), ctx);
const storePerf = (_b, i, ctx, d) => write(at('user', i), heldPerf(Uint8Array.from(d)), ctx);
const storeTone = (b, i, ctx, d) => write(at('tone', b * 128 + i), d, ctx);
const storeSet = (_b, i, ctx, d) => write(at('set', i), d, ctx);
const systemMessages = (d, ctx) => write(at('system'), d, ctx);
/** One change of the performance playing: the GS message for it where the unit's performance follows that, else all of it. */
function sendPerf(p, v, data, ctx) {
  const d = Uint8Array.from(data);
  writeParam(d, p, v);
  p.after?.(d, v, ctx);
  return p.gs ? gsSet(...p.gs(d), ctx) : perfMessages(d, ctx);
}
const sendSystem = (p, v, data, ctx) => { const d = Uint8Array.from(data); writeParam(d, p, v); return write(at('system', 0, p.offset), d.subarray(p.offset, p.offset + (p.size ?? 1)), ctx)[0]; };

// A user tone and a user drum set have no edit buffer: they are heard on a part (GS messages) and stored in a slot.
let part = 1; // block
const toneMessages = (d, ctx) => [gsSet([0x40, 0x10 | part, 0], [d[0], d[1]], ctx), gsSet([0x40, 0x10 | part, 0x30], Array.from(d.subarray(2, 10)), ctx)];
const sendTone = (p, v, data, ctx) => { const d = Uint8Array.from(data); writeParam(d, p, v); return p.key === 'tone' ? toneMessages(d, ctx) : gsSet([0x40, 0x10 | part, 0x30 + p.offset - 2], [d[p.offset]], ctx); };
const setMessages = (d, ctx) => {
  const kit = kitOfSet(d), map = new Uint8Array(2 * MAP_SIZE);
  map.set(KIT_VALUES[kit]);
  COLUMNS.forEach((c, k) => { for (let n = 0; n < 128; n++) map[drumByte(0, c.map, n)] = d[2 + 128 * k + n]; });
  return [gsSet([0x40, 0x10, 0], [0, kits[kit].pc], ctx), ...GS.drumsMessages(map, ctx, [0])];
};
const sendSet = (p, v, data, ctx) => { const d = Uint8Array.from(data); writeParam(d, p, v); if (p.key === 'set') return gsSet([0x40, 0x10, 0], [0, d[1]], ctx); return gsSet([0x41, COLUMNS[p.k].a, p.note], [d[p.offset]], ctx); };

// ------------------------------------------------------------------ reads
const READ = { timeout: 2500, quiet: 900 };
// After its last packet the unit goes on waiting and drops what comes: up to 200 ms after performances, 160 after drum sets, 80 after the rest.
const PAUSE = { user: 200, set: 160, perf: 60, system: 60, tone: 60 };
// A request ignores its first address byte (21, 22 and 39 count as 20 and 38: the unit's OS, 148376h), so nothing past the first
// 4000h can be asked for by itself: performances 32-64 and drum sets 17-20 are read from below that line up to their end.
const REACH = 0x4000;
async function readRaw(api, area, from, size) {
  // the pause is set as the last packet comes, before the queue sends what waits in it (lastSend: the next message goes minGap later)
  const { client: c } = api.g, hush = (o) => ({ ...o, complete: (x) => { const done = o.complete(x); if (done) c.lastSend = Math.max(c.lastSend || 0, performance.now() + PAUSE[area]); return done; } });
  const client = { request: (raw, o) => c.request(raw, hush(o)) }, past = from - addrToInt(AREAS[area][0]) - REACH, lead = past < 0 ? 0 : 128 * (Math.floor(past / 128) + 1);
  for (let tries = 1; ; tries--) { // the whole again when a part is missing: its rest could not be asked for
    try {
      return bytesOf(await readBlock(client, MODEL, dev(api.ctx), intToAddr(from - lead, 3), lead + size, { ...READ, retries: lead ? 0 : 1 })).subarray(lead / 2);
    } catch (err) { if (!lead || !tries || err.cancelled) throw err; }
  }
}
const read = (api, area, i, n = 1) => readRaw(api, area, at(area, i), 2 * n * AREAS[area][1]);
const readGs = async (api, addr, size) => bytesOf(await readBlock(api.g.client, GS_MODEL, dev(api.ctx), addr, size, READ));
async function playingTone(api) {
  const p = await readGs(api, intToAddr(addrToInt([0x48, 0, 0]) + 2 * (SYS_SIZE + part * PART_SIZE), 3), 2 * PART_SIZE);
  if (p[5] & 0x10) throw new Error(`Part ${partOfBlock(part)} plays a drum set: choose another part.`);
  return Uint8Array.from([p[0], p[1], ...p.subarray(0x10, 0x18)]);
}
async function playingSet(api) {
  const p = await readGs(api, intToAddr(addrToInt([0x48, 0, 0]) + 2 * SYS_SIZE, 3), 12), map = await GS.readDrums(api, [0]);
  const d = setDefault(Math.max(0, kitIndex(p[1])));
  COLUMNS.forEach((c, k) => { for (let n = 0; n < 128; n++) d[2 + 128 * k + n] = map[drumByte(0, c.map, n)]; });
  return d;
}
/** Read a slot and put it where it is heard. */
const playFrom = (fetch, build) => async (api, bank, i) => { const d = await fetch(api, bank, i); for (const m of build(d, api.ctx)) api.send(m); return d; };
const fetchPerf = async (api, _b, i) => heldPerf(await read(api, 'user', i));
const fetchTone = async (api, b, i) => heldTone(await read(api, 'tone', b * 128 + i));
const fetchSet = async (api, _b, i) => heldSet(await read(api, 'set', i));

// ------------------------------------------------------------------ .syx files, Branch Library
const parse = (raw) => { const p = parseDt1(raw, MODEL, 3); return p?.ok && p.data.length ? p : null; };
const TOP = Object.fromEntries(Object.entries(AREAS).map(([k, [a, size, n]]) => [k, [addrToInt(a), addrToInt(a) + 2 * size * n]]));
const areaOf = (raw) => { const p = parse(raw); if (!p) return null; const a = addrToInt(p.addr); return Object.keys(TOP).find((k) => a >= TOP[k][0] && a < TOP[k][1]) ?? null; };
/** The whole items of an area in messages: [[index, bytes, msgs], ...]. */
function collect(msgs, area) {
  const [from] = TOP[area], [, size, count] = AREAS[area], out = new Map();
  for (const m of msgs) {
    if (areaOf(m) !== area) continue;
    const p = parse(m), a = addrToInt(p.addr) - from;
    p.data.forEach((v, k) => {
      const i = Math.floor((a + k) / (2 * size));
      if (i >= count) return;
      if (!out.has(i)) out.set(i, { nib: new Uint8Array(2 * size), have: new Uint8Array(2 * size), msgs: new Set() });
      const o = out.get(i), x = a + k - i * 2 * size;
      o.nib[x] = v; o.have[x] = 1; o.msgs.add(m);
    });
  }
  return [...out].filter(([, o]) => o.have.every(Boolean)).map(([i, o]) => [i, bytesOf(o.nib), [...o.msgs]]).sort((a, b) => a[0] - b[0]);
}
const fromSyx = (areas, held) => (msgs) => { for (const a of areas) { const [x] = collect(msgs, a); if (x) return held(x[1]); } return null; };
const same = (x) => x;
function libraryItems(msgs) {
  const out = [];
  const add = (area, object, held, key, label, name, build) => { for (const [i, bytes] of collect(msgs, area)) { const data = held(bytes); out.push({ key: key(i), label: label(i), name: name(data), object, data, msgs: build(data, i) }); } };
  add('perf', 'performance', heldPerf, () => 'performance', () => 'Performance playing', perfName, (d) => perfMessages(d));
  add('user', 'performance', heldPerf, (i) => `perf${i}`, (i) => `Performance User:${two(i + 1)}`, perfName, (d, i) => storePerf(0, i, undefined, d));
  add('tone', 'tone', heldTone, (i) => `tone${i}`, (i) => `Tone ${userToneNo(i)}`, toneText, (d, i) => storeTone(i >> 7, i & 127, undefined, d));
  add('set', 'drumSet', heldSet, (i) => `set${i}`, (i) => `Drum set User ${two(i + 1)}`, setName, (d, i) => storeSet(0, i, undefined, d));
  add('system', 'system', same, () => 'system', () => 'System', () => '', (d) => systemMessages(d));
  return [...out, ...GS.libraryItems(msgs)];
}

// ------------------------------------------------------------------ demo mode: the unit in memory
const PART_LINKS = [[LEVEL, 8], [PAN, 9], [REVERB, 15], [CHORUS, 14], [CHANNEL, 4], [BEND, 0x28 + 12], [SHIFT, 6]]; // performance column, byte of the GS part
export function simulate() {
  const st = { device: 0x10, gs: GS.memory(), system: systemDefault(), perf: perfDefault(), buffer: new Uint8Array(2 * PERF_SIZE), users: new Uint8Array(PERFS * PERF_SIZE), tones: new Uint8Array(TONES_COUNT * TONE_SIZE), sets: new Uint8Array(SETS * SET_SIZE) };
  for (let i = 0; i < PERFS; i++) { const d = perfDefault(); setTone(d, 1, i); st.users.set(d, i * PERF_SIZE); }
  for (let i = 0; i < TONES_COUNT; i++) { const d = toneDefault(); d[1] = i & 127; st.tones.set(d, i * TONE_SIZE); }
  for (let i = 0; i < SETS; i++) st.sets.set(setDefault(i % kits.length), i * SET_SIZE);
  /** The performance as GS messages have left it. */
  const current = () => {
    const d = Uint8Array.from(st.perf), { system, parts } = st.gs;
    d[2] = system[2]; d[8] = system[0x2a]; d[10] = system[0x32];
    for (let b = 0; b < 16; b++) {
      const p = b * PART_SIZE;
      for (const [col, x] of PART_LINKS) d[col + b] = parts[p + x];
      d[ASSIGN + b] = parts[p + 5]; d[RESERVE + b] = system[0x18 + b];
      if (parts[p] !== d[PAIR + 2 * b] || parts[p + 1] !== d[PAIR + 2 * b + 1]) { const k = kitIndex(parts[p + 1]); setTone(d, b, isRhythm(d, b) ? PRESET_SET + Math.max(0, k) : parts[p] * 256 + parts[p + 1]); }
    }
    return d;
  };
  const load = (d) => {
    st.perf = Uint8Array.from(d);
    const { system, parts } = st.gs;
    system[2] = d[2];
    st.gs.write([0x40, 1, 0x30], [d[8]]); system[0x2d] = d[7]; st.gs.write([0x40, 1, 0x38], [d[10]]); system[0x34] = d[9];
    system.set(d.subarray(RESERVE, RESERVE + 16), 0x18);
    for (let b = 0; b < 16; b++) {
      const p = b * PART_SIZE, v = toneOf(d, b);
      for (const [col, x] of PART_LINKS) parts[p + x] = d[col + b];
      parts[p + 5] = d[ASSIGN + b];
      parts[p + 10] = d[SENSE + b]; parts[p + 11] = 128 - d[SENSE + b]; parts[p + 45] = 2 * Math.abs(d[15] - 64); // velocity sense; modulation depth
      const t = v >= USER_TONE && v < PRESET_SET ? st.tones.subarray((v - USER_TONE) * TONE_SIZE, (v - USER_TONE + 1) * TONE_SIZE) : null;
      if (t) { st.perf[PAIR + 2 * b] = t[0]; st.perf[PAIR + 2 * b + 1] = t[1]; }
      parts[p] = st.perf[PAIR + 2 * b]; parts[p + 1] = st.perf[PAIR + 2 * b + 1];
      parts.set(t ? t.subarray(2) : Array(8).fill(64), p + 0x10);
      const map = drumOf(d, b);
      if (map) {
        const kit = Math.max(0, kitIndex(parts[p + 1])), o = (map - 1) * MAP_SIZE;
        st.gs.drums.set(KIT_VALUES[kit], o);
        if (v >= USER_SET) COLUMNS.forEach((c, k) => { for (let n = 0; n < 128; n++) st.gs.drums[drumByte(map - 1, c.map, n)] = st.sets[(v - USER_SET) * SET_SIZE + 2 + 128 * k + n]; });
      }
    }
  };
  const store = { user: 'users', tone: 'tones', set: 'sets', system: 'system' };
  const poke = (bytes, i, v) => { const x = i >> 1; if (x < bytes.length) bytes[x] = i & 1 ? (bytes[x] & 0xf0) | (v & 15) : (bytes[x] & 15) | ((v & 15) << 4); };
  load(st.perf);
  return {
    state: st, current,
    handle(b) {
      if (b[0] === 0xf0 && b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [Uint8Array.from([0xf0, 0x7e, st.device, 6, 2, 0x41, 0x42, 0, 2, 1, 9, 1, 0, 1, 0xf7])];
      if (b[0] !== 0xf0 || b[1] !== 0x41 || b[2] !== st.device || (b[4] !== 0x11 && b[4] !== 0x12)) return null;
      const addr = Array.from(b.slice(5, 8)), data = Array.from(b.slice(8, -2)), wr = b[4] === 0x12, size = wr ? 0 : data[0] * 16384 + data[1] * 128 + data[2];
      if (b[3] === GS_MODEL[0]) {
        if (wr) { if (addr[0] === 0x40 && !addr[1] && addr[2] === 0x7f && !data[0]) { if (!(st.system[21] & 2)) { const was = st.perf; st.gs.reset(); load(perfDefault()); for (let i = 13; i <= 30; i++) st.perf[i] = was[i]; } } else st.gs.write(addr, data); return null; }
        if (addr[0] === 0x40 && addr[1] >= 0x30 && addr[1] < 0x40 && !addr[2]) return size === 32 ? [dt1(GS_MODEL, st.device, addr, [...D.IDENT.padEnd(32)].map((c) => c.charCodeAt(0)))] : null;
        return st.gs.read(addr, size)?.map(([a, x]) => dt1(GS_MODEL, st.device, a, x)) ?? null;
      }
      if (b[3] !== MODEL[0]) return null;
      const from = addrToInt(addr), area = Object.keys(TOP).find((k) => from >= TOP[k][0] && from < TOP[k][1]);
      if (!area) return null;
      const off = from - TOP[area][0];
      if (wr) {
        if (area === 'perf') { data.forEach((v, i) => { if (off + i < 2 * PERF_SIZE) st.buffer[off + i] = v; }); if (off + data.length >= 2 * PERF_SIZE) load(bytesOf(st.buffer)); return null; }
        data.forEach((v, i) => poke(st[store[area]], off + i, v));
        return null;
      }
      const start = from & (REACH - 1), all = nibbles(area === 'perf' ? current() : st[store[area]]), out = [];
      if (area === 'perf') st.buffer.set(all);
      for (let i = start; i < Math.min(start + size, all.length); i += 128) out.push(dt1(MODEL, st.device, intToAddr(TOP[area][0] + i, 3), all.slice(i, Math.min(i + 128, start + size, all.length))));
      return out;
    },
  };
}

// ------------------------------------------------------------------ the definition
const flat = (f) => (d, ctx) => f(d, ctx).flat();
const TR = xp10Translators({ name: NAME, tones: D.TONES, kits, toneName, toneOf, setTone, isRhythm, partToneName, perfName, setName, kitIndex, setDefault, kitCell, COLUMNS: { LEVEL, PAN, REVERB, CHORUS, CHANNEL, PORTA, BEND, SHIFT, SENSE, ASSIGN }, REVERBS: D.REVERBS, PRESET_SET, BLOCK_OF_PART });
const RESET = { label: 'GS reset', title: 'Every part, drum map and effect back to its starting value', run: async (api) => { if (await api.confirm('GS reset', `Every part, drum map and effect of the ${NAME} goes back to its starting value. The performance playing is lost if it is not stored.`, 'Reset')) api.send(GS.reset(api.ctx)); } };
const step = (label, area, seconds, more) => { const n = 2 * AREAS[area][1] * AREAS[area][2]; return { label, bytes: (ctx) => rq1(MODEL, dev(ctx), AREAS[area][0], n), accept: (raw) => areaOf(raw) === area, expect: Math.ceil(n / 128), gap: 250, retry: 1, timeout: 3000, seconds, ...more }; };
const DUMP = [step('System', 'system', 1), step('Performance playing', 'perf', 1), step('64 user performances', 'user', 70, { group: 'User memory', entry: 'User performances' }), step('256 user tones', 'tone', 5, { group: 'User memory', entry: 'User tones' }), step('20 user drum sets', 'set', 34, { group: 'User memory', entry: 'User drum sets' })];
const [gsParts, gsDrums, gsSystem] = GS.objects;
// In a whole send the unit puts a part's tone settings (40 1x 30-37) back to 64 after it has taken the tone: they follow once more.
const partsSend = { ...gsParts.sendAll, build: (d, ctx) => [...gsParts.sendAll.build(d, ctx), ...Array.from({ length: 16 }, (_, b) => gsSet([0x40, 0x10 | b, 0x30], Array.from(d.subarray(b * PART_SIZE + 16, b * PART_SIZE + 24)), ctx))] };
const toneScan = async (api, bank, onName) => { const all = await read(api, 'tone', bank * 128, 128); for (let i = 0; i < 128; i++) onName(i, toneText(all.subarray(i * TONE_SIZE, (i + 1) * TONE_SIZE))); };
// Names: one item at a time as far as a request reaches, the rest in one go.
const scan = (area, count, first, size, name) => async (api, _bank, onName, stop) => {
  for (let i = 0; i < first; i++) { if (stop?.()) return; onName(i, name(await readRaw(api, area, at(area, i), 2 * size))); }
  if (stop?.()) return;
  const step = AREAS[area][1], all = await readRaw(api, area, at(area, first), 2 * ((count - first - 1) * step + size));
  for (let i = first; i < count; i++) onName(i, name(all.subarray((i - first) * step, (i - first) * step + size)));
};
const setHead = async (api, _b, i) => { const [, pc] = await readRaw(api, 'set', at('set', i), 4); return setName([0, pc]); };

export default {
  deviceIds: ['roland-xp10'],
  simulate,
  coverage: 'Every setting the XP-10 keeps, named and shown as its display shows it: the performance playing and the 64 stored ones with their arpeggio and 16 parts, the 256 user tones, the 20 user drum sets and the system, and every GS setting of its parts, drum maps and effects.',
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 },
  identity: { family: [0x42, 0], model: [2, 1] },
  minGap: 40, // the unit leaves this between its own packets
  unitSetup: [
    { name: 'System Excl', value: 'ON', where: 'EDIT, System Setup, key 7: MIDI Rx page', need: 'everything.', required: true },
    { name: 'Device ID#', value: '17', where: 'EDIT, System Setup, key 7: MIDI page', need: 'everything.', required: true, more: 'Another number works too: set the same device ID on the Connect page, counted from 0 (17 is 16).' },
    { name: 'GS Reset', value: 'ON', where: 'EDIT, System Setup, key 7: MIDI Rx page', need: 'the GS reset button.' },
    { name: 'COMPUTER switch', value: 'MIDI', where: 'Rear panel', need: 'the MIDI sockets.', required: true },
  ],
  probe: { bytes: (ctx) => rq1(MODEL, dev(ctx), AREAS.system[0], 2 * SYSTEM_SIZE), match: (raw) => areaOf(raw) === 'system' },
  // only what gives a library item: the rest (a GS reset) stays stored SysEx
  recognise: (raw) => !!areaOf(raw) || GS.carries(raw),
  isOwn: (raw) => (raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === MODEL[0]) || GS.carries(raw),
  isRequest: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && (raw[3] === MODEL[0] || raw[3] === GS_MODEL[0]) && raw[4] === 0x11,
  describe: (raw) => ({ system: 'XP-10 system', user: 'XP-10 user performances', perf: 'XP-10 performance playing', tone: 'XP-10 user tones', set: 'XP-10 user drum sets' })[areaOf(raw)] ?? GS.describe(raw),
  libraryItems,
  objects: [
    {
      key: 'performance', page: 'Performance', icon: '◆', label: 'Performance', size: PERF_SIZE, init: perfDefault, params: PERF, cols: 3, autoLoad: true, namesFrom: ['tone', 'drumSet'],
      sections: [{ key: 'common', label: 'Common' }, { key: 'arp', label: 'Arpeggio' }, ...BLOCK_OF_PART.map((b, i) => ({ key: `b${b.toString(16)}`, label: `Part ${i + 1}` }))],
      multi: {
        page: 'MIDI channels', label: 'Parts', count: 16, section: (i) => `b${BLOCK_OF_PART[i].toString(16)}`, partLabel: (i) => `Part ${i + 1}`,
        columns: [
          { label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Tone', params: ['Tone'], role: 'patch' }, { label: 'Level', params: ['Level'], role: 'level' }, { label: 'Pan', params: ['Pan'], role: 'pan' },
          { label: 'Reverb', params: ['Reverb'], role: 'send' }, { label: 'Chorus', params: ['Chorus'], role: 'send' }, { label: 'Key shift', params: ['Key shift'], role: 'keyShift' }, { label: 'Tone type', params: ['Tone type'] },
        ],
        drumPart: (i, d) => isRhythm(d, BLOCK_OF_PART[i]),
      },
      name: perfName, fetch: async (api) => heldPerf(await read(api, 'perf', 0)), sendParam: sendPerf,
      note: 'Performances have no names: the list shows the tones the keyboard plays.',
      sendAll: { label: `Send to ${NAME}`, title: 'Play this performance; nothing is stored', build: perfMessages },
      slots: { label: 'Performances', banks: [[0, 'User']], count: PERFS, slotLabel: (_b, i) => two(i + 1), name: perfName, fetch: fetchPerf, play: playFrom(fetchPerf, perfMessages), writable: () => true, store: storePerf, scanBank: scan('user', PERFS, 31, PERF_SIZE, (d) => perfName(heldPerf(d))), namesOnOpen: false, note: () => 'The later the performance in 32-64, the longer its read takes: up to 40 s for 64.' },
      toSyx: flat(perfMessages), fromSyx: fromSyx(['perf', 'user'], heldPerf), toCommon: TR.perfToCommon, fromCommon: TR.perfFromCommon, actions: [RESET],
    },
    {
      key: 'tone', page: 'User tones', icon: '♪', label: 'User tone', size: TONE_SIZE, init: toneDefault, params: TONE, cols: 3, name: toneText,
      fetch: playingTone, sendParam: sendTone, groupInfo: { Envelope: { envelope: false } }, // offsets, not an envelope
      target: { label: 'Heard on', options: () => PART_LIST, value: () => part, set: (v) => { part = Number(v); } },
      note: 'Changes play on the chosen part; Store keeps them as a user tone.',
      sendAll: { label: `Send to ${NAME}`, title: 'Play this tone on the chosen part; nothing is stored', build: toneMessages },
      slots: { label: 'User tones', banks: [[0, 'User 1'], [1, 'User 2']], count: 128, slotLabel: (_b, i) => three(i + 1), name: toneText, fetch: fetchTone, scanBank: toneScan, play: playFrom(fetchTone, toneMessages), writable: () => true, store: storeTone, note: () => 'A part already playing a stored tone takes the change when the tone is chosen again.' },
      toSyx: (d, ctx) => storeTone(0, 0, ctx, d).flat(), fromSyx: fromSyx(['tone'], heldTone), toCommon: TR.toneToCommon, fromCommon: TR.toneFromCommon,
    },
    {
      key: 'drumSet', page: 'User drum sets', icon: '◎', label: 'User drum set', size: SET_SIZE, init: () => setDefault(0), params: DRUMSET, cols: 3, name: setName,
      fetch: playingSet, sendParam: sendSet,
      sections: [{ key: 'kit', label: 'Instruments' }, { key: 'set', label: 'Drum set' }],
      kit: {
        section: 'kit', label: 'Drum set', maps: (d) => [{ key: 0, label: 'Set', kit: { label: setName(d), notes: kits[kitOfSet(d)].notes.map(([note, label]) => ({ note, label })) } }],
        columns: COLUMNS.map((c, k) => ({ key: k, label: c.label, help: c.help })), param: (_m, k, note) => setParam.get(`s${k}_${note}`), channel: () => 9, playTitle: 'A click on a name plays it on channel 10.',
      },
      note: 'Changes play on part 10 (Drum 1); Store keeps them as a user drum set.',
      sendAll: { label: `Send to ${NAME}`, title: 'Play this set on part 10; nothing is stored', build: setMessages },
      slots: { label: 'User drum sets', banks: [[0, 'User']], count: SETS, slotLabel: (_b, i) => two(i + 1), name: setName, fetch: fetchSet, fetchName: setHead, scanBank: scan('set', SETS, 16, 2, ([, pc]) => setName([0, pc])), play: playFrom(fetchSet, setMessages), writable: () => true, store: storeSet, note: () => 'A part already playing a stored set takes the change when the set is chosen again.' },
      toSyx: (d, ctx) => storeSet(0, 0, ctx, d).flat(), fromSyx: fromSyx(['set'], heldSet), toCommon: TR.setToCommon, fromCommon: TR.setFromCommon,
    },
    { ...gsParts, sendAll: partsSend, page: 'GS parts', label: 'GS parts', autoLoad: false, multi: undefined, actions: [RESET] },
    { ...gsDrums, page: 'GS drum maps', label: 'GS drum maps', actions: [RESET] },
    { ...gsSystem, page: 'GS effects', label: 'GS effects and master', autoLoad: false, actions: [RESET] },
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System', size: SYSTEM_SIZE, init: systemDefault, params: SYSTEM, cols: 4, fetch: (api) => read(api, 'system', 0), sendParam: sendSystem,
      note: 'Rx System Excl, Device ID# and CTS/RTS are set on the XP-10 only: it does not send them.',
      sendAll: { label: `Send to ${NAME}`, build: systemMessages }, toSyx: flat(systemMessages), fromSyx: fromSyx(['system'], same),
    },
  ].map((o) => { if (o.multi === undefined) delete o.multi; return o; }),
  fullDump: [...DUMP, ...GS.REQUESTS.map((r) => ({ gap: 250, retry: 1, timeout: 2000, ...r }))],
  requests: [...DUMP, ...GS.REQUESTS].map(({ label, bytes }) => ({ label, bytes })),
};
export const _test = { AREAS, at, write, perfMessages, storePerf, storeTone, storeSet, systemMessages, sendPerf, sendTone, sendSet, sendSystem, toneMessages, setMessages, heldPerf, kits, kitCell, collect, libraryItems, TR, USER_TONE, PRESET_SET, USER_SET, nibbles, bytesOf };
