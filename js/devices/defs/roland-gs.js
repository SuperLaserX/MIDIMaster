// Roland GS sound modules (model 42h: the Boss DS-330; laid out for the Sound Canvas family): system, effects, the 16
// parts and the two drum maps. One engine, a table per device. Addresses, ranges, block writes and the 48 / 49 bulk
// layout were taken from the DS-330's own message handler and checked by running it (docs/devices/boss-ds330.md).
//
// Object data: the module's own memory as the 48 bulk carries it (one byte per two nibbles) -
//   gsSystem: 72 bytes (48 00 00)       tune (word), volume, -, -, key shift, pan, -, name (16), voice reserve (16), -, -,
//                                       reverb (7), -, chorus (8), 14 unused
//   gsParts:  16 x 112 (48 01 10)       block b: part 10, 1-9, 11-16
//   gsDrums:  2 x 908 (49 m0 ...)       level, pitch, group, pan, reverb, chorus, switches (128 each), name (12)
//
//   const GS = gsModule({ name, family, tones, kits, kitValues, reverbs, choruses, reverbPresets, chorusPresets, system,
//                         drumPart, part, tune });
//   Options, each off unless given (the DS-330's values): voices (28), cutoffMax (72h), bendMin (28h), portamentoCC (40 00 7E),
//   receiveBank (40 1x 23), receiveBankLsb (40 1x 24, FP-30), voiceLimit (40 01 20 does something), chain (the Sound Canvas message handler: a write longer
//   than its setting goes on into the next ones, only 40 00 7F 00 resets), fallback: false (a bank without the program is
//   silent), trimReserve, kitRound (programs below it without a kit take the last kit before them, 0: none), strictKits (a drum part keeps
//   its kit when a program has none)
//   GS.objects                          the three objects of a definition (system, parts, drum maps)
//   GS.memory()                         a module's memory: write(addr, data), read(addr, size) as the module does it
//                                       (the simulator, .syx files)
//   GS.carries, GS.libraryItems         .syx files. GS messages do not say which unit sent them: every GS editor takes the
//                                       same ones (def.recognise) with the same object keys, and the importer goes by the
//                                       device the file came from (its hint) between them

import { dt1, rq1, parseDt1, readBlock, addrToInt, intToAddr } from '../../core/midi/roland.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { charRange } from '../generic/namefield.js';
import { gsTranslators } from './roland-gs-translate.js';

export const GS_MODEL = [0x42];
export const SYS_SIZE = 72, PART_SIZE = 112, PARTS_SIZE = 16 * PART_SIZE, MAP_SIZE = 908, DRUMS_SIZE = 2 * MAP_SIZE;
export const hexBytes = (s) => Uint8Array.from(s.match(/../g) ?? [], (x) => parseInt(x, 16));

// ------------------------------------------------------------------ blocks, texts
/** Parts 1-16 in order: the block (the x of 40 1x) of each. */
export const BLOCK_OF_PART = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0, 10, 11, 12, 13, 14, 15];
export const partOfBlock = (b) => (b === 0 ? 10 : b <= 9 ? b : b + 1);
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteText = (v) => `${NOTE_NAMES[v % 12]}${Math.floor(v / 12) - 1}`;
const signed = (centre, unit = '') => (v) => `${v > centre ? '+' : ''}${v - centre}${unit}`;
export const panText = (v) => (v === 64 ? '0' : v < 64 ? `L${64 - v}` : `R${v - 64}`);
export const partPanText = (v) => (v === 0 ? 'Rnd' : panText(v));
const OFFON = [[0, 'Off'], [1, 'On']];
const named = (list) => list.map((l, i) => [i, l]);

// ------------------------------------------------------------------ the part's settings
const RX = [[0x03, 'Pitch bend', 14], [0x04, 'Channel aftertouch', 13], [0x05, 'Program change', 12], [0x06, 'Control change', 11], [0x07, 'Poly aftertouch', 10],
  [0x08, 'Notes', 9], [0x09, 'RPN', 0], [0x0a, 'NRPN', 15], [0x0b, 'Modulation', 1], [0x0c, 'Volume', 2], [0x0d, 'Pan', 3], [0x0e, 'Expression', 4],
  [0x0f, 'Hold 1', 5], [0x10, 'Portamento', 6], [0x11, 'Sostenuto', 7], [0x12, 'Soft', 8]]; // [address, label, bit of the word at +2]
const TONE_MODIFY = ['Vibrato rate', 'Vibrato depth', 'Cutoff freq.', 'Resonance', 'Attack time', 'Decay time', 'Release time', 'Vibrato delay'];
const CONTROLLERS = ['Modulation', 'Pitch bend', 'Channel aftertouch', 'Poly aftertouch', 'CC1', 'CC2'];
const CTL_AT = [0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11]; // where 40 2x n0-nA lie in the controller's 12 bytes (3 is unused)
const cents = (full) => (v) => `${Math.round((v * full) / 127)} cent`;
const CTL = [
  ['Pitch', { min: 0x28, max: 0x58, format: signed(64, ' semitones') }],
  ['Cutoff', { format: (v) => `${v > 64 ? '+' : ''}${Math.round(((v - 64) * 9600) / 64)} cent` }],
  ['Amplitude', { format: (v) => `${v > 64 ? '+' : ''}${(((v - 64) * 100) / 64).toFixed(1)}%` }],
  ...[1, 2].flatMap((n) => [
    [`LFO${n} rate`, { format: (v) => `${v > 64 ? '+' : ''}${(((v - 64) * 10) / 64).toFixed(1)} Hz` }],
    [`LFO${n} pitch depth`, { format: cents(600) }],
    [`LFO${n} filter depth`, { format: cents(2400) }],
    [`LFO${n} amplitude depth`, { format: (v) => `${((v * 100) / 127).toFixed(1)}%` }],
  ]),
];

// ------------------------------------------------------------------ drum maps
// address 41 m(k) rr, and where the table lies in the map's data (the 49 bulk's table 2t of the map holds TABLES[t])
const DRUM = [
  { a: 1, label: 'Pitch', at: 0x080, extra: { min: 0, max: 127, format: noteText }, help: 'The note the instrument sounds at; each kit has its own.' },
  { a: 2, label: 'Level', at: 0x000, extra: { min: 0, max: 127 }, help: 'The instrument\'s level.' },
  { a: 3, label: 'Group', at: 0x100, extra: { min: 0, max: 127, input: 'number', format: (v) => (v ? String(v) : 'Off') }, help: 'Instruments of one group cut each other off (open and closed hi-hat).' },
  { a: 4, label: 'Pan', at: 0x180, extra: { min: 0, max: 127, format: partPanText }, help: 'Left to right; Rnd: random.' },
  { a: 5, label: 'Reverb', at: 0x200, extra: { min: 0, max: 127 }, help: 'Reverb send; the part\'s own reverb send scales it.' },
  { a: 6, label: 'Chorus', at: 0x280, extra: { min: 0, max: 127 }, help: 'Chorus send; the part\'s own chorus send scales it.' },
  { a: 7, label: 'Note off', at: 0x300, bit: 0, extra: { options: OFFON, control: 'switch' }, help: 'On: the sound stops when the key is released.' },
  { a: 8, label: 'Note on', at: 0x300, bit: 4, extra: { options: OFFON, control: 'switch' }, help: 'Off: the instrument does not play.' },
];
const TABLES = [0x080, 0x000, 0x100, 0x180, 0x200, 0x280, 0x300]; // 49 m0, m2, m4 ... mC; the name at mE
const NAME_AT = 0x380;
export const drumByte = (m, k, note) => m * MAP_SIZE + DRUM[k].at + note;
export const mapName = (d, m) => String.fromCharCode(...d.subarray(m * MAP_SIZE + NAME_AT, m * MAP_SIZE + NAME_AT + 12)).trimEnd();

const toNibbles = (bytes) => Array.from(bytes).flatMap((b) => [b >> 4, b & 15]);
const fromNibbles = (nib) => Uint8Array.from({ length: nib.length >> 1 }, (_, i) => ((nib[2 * i] & 15) << 4) | (nib[2 * i + 1] & 15));

export function gsModule(M) {
  const dev = (ctx) => ctx?.deviceId ?? 0x10;
  const KIT_BYTES = M.kitValues, VOICES = M.voices ?? 28;

  // ---------------------------------------------------------------- tones and kits
  const toneName = (bank, pc) => {
    const t = M.tones[pc] ?? [];
    // a bank without the program plays bank & 38h's, else bank 0's (not from bank 64 on, nor for the effect sounds 121-128)
    const find = (b) => t.find(([x]) => x === b)?.[1];
    return find(bank) ?? (M.fallback !== false && bank < 64 && pc < 0x78 ? find(bank & 0x78) ?? find(0) : null) ?? null;
  };
  const TONE_OPTIONS = M.tones.flatMap((list, pc) => list.map(([bank, name]) => [bank * 256 + pc, `${String(pc + 1).padStart(3, '0')}${bank ? `-${bank}` : ''} ${name}`]));
  const kitOf = (pc) => M.kits.find((k) => k.pc === pc) ?? (pc < (M.kitRound ?? 0x30) ? M.kits.find((k) => k.pc === (pc & 0x78)) ?? M.kits[0] : null);
  const kitValues = (pc) => { const k = kitOf(pc); return k ? KIT_BYTES(M.kits.indexOf(k)) : null; };
  const KIT_OPTIONS = M.kits.map((k) => [k.pc, `${String(k.pc + 1).padStart(3, '0')} ${k.name}`]);
  const withNow = (list, v) => (list.some(([x]) => x === v) ? list : [...list, [v, `${String((v & 255) + 1).padStart(3, '0')}${v >> 8 ? `-${v >> 8}` : ''}`]]);
  const isRhythm = (d, b) => !!(d[b * PART_SIZE + 5] & 0x10);
  const rhythmMap = (d, b) => (isRhythm(d, b) ? (d[b * PART_SIZE + 5] & 0x20 ? 1 : 2) : 0);

  /** The program of the kit on map 1 / 2 as far as the editor knows: another part on it, else the name in the map read. */
  const kitOnMap = (d, except, map, ctx) => {
    for (let x = 0; x < 16; x++) if (x !== except && rhythmMap(d, x) === map && !d[x * PART_SIZE]) return d[x * PART_SIZE + 1];
    const drums = ctx?.loaded?.has?.('gsDrums') ? ctx.data?.gsDrums : null;
    return drums ? M.kits.find((k) => k.name === mapName(drums, map - 1))?.pc ?? null : null;
  };

  // ---------------------------------------------------------------- parameters
  // wire: { addr, len, get(d) -> the bytes sent, put(d, bytes) }: the message that carries the parameter
  const byteWire = (addr, at) => ({ addr, len: 1, get: (d) => [d[at]], put: (d, v) => { d[at] = v[0]; } });
  const blockWire = (addr, at, len, ok = () => true) => ({ addr, len, get: (d) => Array.from(d.subarray(at, at + len)), put: (d, v) => { if (ok(v)) d.set(v, at); } });

  const SYSTEM = [];
  const sys = (key, label, a, at, extra, wire = byteWire([0x40, 0, a], at)) => SYSTEM.push({ key, label, offset: at, wire, ...extra });
  sys('tune', 'Tune', 0, 0, { size: 2, min: 0x18, max: 0x7e8, format: M.tune, group: 'Master', help: 'The pitch of A4 in Hz.' },
    { addr: [0x40, 0, 0], len: 4, get: (d) => [d[0] >> 4, d[0] & 15, d[1] >> 4, d[1] & 15], put: (d, v) => { let x = (v[0] << 12) | (v[1] << 8) | (v[2] << 4) | v[3]; if (M.chain) x = Math.max(0x18, Math.min(0x7e8, x)); if (x >= 0x18 && x <= 0x7e8) { d[0] = x >> 8; d[1] = x & 255; } } });
  sys('volume', 'Level', 4, 2, { min: 0, max: 127, group: 'Master' });
  sys('keyShift', 'Key shift', 5, 5, { min: 0x28, max: 0x58, format: signed(64), group: 'Master', help: 'Semitones, for every part but the drums.' });
  sys('pan', 'Pan', 6, 6, { min: 1, max: 127, format: panText, group: 'Master' });
  if (M.portamentoCC) sys('portaCC', 'Portamento controller', 0x7e, 3, { control: 'cc', min: 0, max: 127, group: 'Master', help: 'The controller number that names the note a portamento starts from.' });
  const preset = (at, rows) => (d, v) => { rows[v]?.forEach((x, i) => { d[at + i] = x; }); };
  const fx = (key, label, a, at, extra) => sys(key, label, 0, at, extra, byteWire([0x40, 1, a], at));
  fx('revMacro', 'Reverb', 0x30, 0x2a, { options: named(M.reverbs), group: 'Reverb', after: preset(0x2b, M.reverbPresets), help: 'Chooses a reverb and sets all its values.' });
  fx('revChar', 'Character', 0x31, 0x2b, { options: named(M.reverbs), group: 'Reverb', help: 'The reverb type alone; the other values stay.' });
  fx('revLpf', 'Pre-LPF', 0x32, 0x2c, { min: 0, max: 7, group: 'Reverb', help: 'Cuts the highs going into the reverb.' });
  fx('revLevel', 'Level', 0x33, 0x2d, { min: 0, max: 127, group: 'Reverb' });
  fx('revTime', 'Time', 0x34, 0x2e, { min: 0, max: 127, group: 'Reverb' });
  fx('revFb', 'Delay feedback', 0x35, 0x2f, { min: 0, max: 127, group: 'Reverb', help: `For ${M.reverbs.slice(6).join(' and ')}.` });
  fx('revToCho', 'Send to chorus', 0x36, 0x30, { min: 0, max: 127, group: 'Reverb' });
  fx('choMacro', 'Chorus', 0x38, 0x32, { options: named(M.choruses), group: 'Chorus', after: preset(0x33, M.chorusPresets), help: 'Chooses a chorus and sets all its values.' });
  fx('choLpf', 'Pre-LPF', 0x39, 0x33, { min: 0, max: 7, group: 'Chorus', help: 'Cuts the highs going into the chorus.' });
  fx('choLevel', 'Level', 0x3a, 0x34, { min: 0, max: 127, group: 'Chorus' });
  fx('choFb', 'Feedback', 0x3b, 0x35, { min: 0, max: 127, group: 'Chorus' });
  fx('choDelay', 'Delay', 0x3c, 0x36, { min: 0, max: 127, group: 'Chorus' });
  fx('choRate', 'Rate', 0x3d, 0x37, { min: 0, max: 127, group: 'Chorus' });
  fx('choDepth', 'Depth', 0x3e, 0x38, { min: 0, max: 127, group: 'Chorus' });
  fx('choToRev', 'Send to reverb', 0x3f, 0x39, { min: 0, max: 127, group: 'Chorus' });
  // the 16 reserves go together; the module drops them when they add up to more than its voices
  const RESERVE = 0x18;
  const sum = (d) => d.subarray(RESERVE, RESERVE + 16).reduce((a, b) => a + b, 0);
  const reserveWire = blockWire([0x40, 1, 0x10], RESERVE, 16, (v) => v.reduce((a, b) => a + b, 0) <= VOICES);
  // trimReserve: too many are not refused; blocks F-0 get theirs in that order until none is left
  if (M.trimReserve) reserveWire.put = (d, v) => { let left = VOICES; for (let b = 15; b >= 0; b--) { d[RESERVE + b] = Math.min(v[b], left); left -= d[RESERVE + b]; } };
  BLOCK_OF_PART.forEach((b, i) => SYSTEM.push({
    key: `reserve${b}`, label: `Part ${i + 1}`, offset: RESERVE + b, min: 0, max: VOICES, group: 'Voice reserve', wire: reserveWire, first: i === 0,
    dynamic: (d) => ({ max: Math.max(d[RESERVE + b], d[RESERVE + b] + VOICES - sum(d)) }),
  }));
  const nameWire = blockWire([0x40, 1, 0], 8, 16);
  // 40 01 20: a note of blocks 0-n looks for a voice to take only among blocks n-0 (0: every part). The DS-330's own reader of
  // it is not known: there it is kept and answered only.
  sys('sys20', M.voiceLimit ? 'Shared voices' : '40 01 20', 0, 0x28, M.voiceLimit
    ? { options: Array.from({ length: 16 }, (_, n) => [n, n === 0 ? 'All parts' : n === 1 ? 'Parts 10 and 1' : n < 9 ? `Parts 10 and 1-${n}` : `Parts 1-${n < 10 ? 10 : n + 1}`]), group: 'Voice reserve', help: 'New notes of these parts take voices only from each other. No page of the unit shows it.' }
    : { min: 0, max: 15, readOnly: true, hidden: true, group: 'Not used' }, byteWire([0x40, 1, 0x20], 0x28));
  for (const at of [...(M.portamentoCC ? [] : [3]), 4, 7, 0x29, 0x31, ...Array.from({ length: 14 }, (_, i) => 0x3a + i)]) SYSTEM.push({ key: `spare${at}`, label: `Byte ${at}`, offset: at, readOnly: true, hidden: true, group: 'Not used' });

  const PARTS = [];
  for (let b = 0; b < 16; b++) {
    const o = b * PART_SIZE, id = b.toString(16);
    const p = (a, label, at, extra, wire = null, mid = 0x10) => PARTS.push({ key: `b${id}_${mid === 0x20 ? 'c' : ''}${a.toString(16).padStart(2, '0')}`, label, offset: o + at, section: `b${id}`, block: b, a, mid, wire: wire ?? byteWire([0x40, mid | b, a], o + at), min: extra.options ? undefined : 0, max: extra.options ? undefined : 127, ...extra });
    p(0x00, 'Tone', 0, {
      size: 2, options: TONE_OPTIONS, group: 'Part', help: 'Number, variation and name. A drum part plays a drum kit.',
      dynamic: (d) => { const v = d[o] * 256 + d[o + 1]; return { options: withNow(isRhythm(d, b) ? KIT_OPTIONS : TONE_OPTIONS, v) }; },
      // a drum part's kit is loaded into its map: every part on that map plays it
      after: (d) => { if (isRhythm(d, b) && !d[o] && kitOf(d[o + 1])) for (let x = 0; x < 16; x++) if (rhythmMap(d, x) === rhythmMap(d, b)) d[x * PART_SIZE + 1] = d[o + 1]; },
    }, blockWire([0x40, 0x10 | b, 0], o, 2));
    p(0x02, 'Channel', 4, { options: [...Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]), [16, 'Off']], group: 'Part', help: 'The MIDI channel the part receives.' });
    const bits = (a, label, mask, extra) => {
      const shift = Math.log2(mask & -mask);
      p(a, label, 5, { shift, bits: mask >> shift === 1 ? 1 : 2, ...extra }, { addr: [0x40, 0x10 | b, a], len: 1, get: (d) => [(d[o + 5] & mask) >> shift], put: (d, v) => { d[o + 5] = (d[o + 5] & ~mask) | ((v[0] << shift) & mask); } });
    };
    bits(0x13, 'Mono / poly', 0x80, { options: [[0, 'Mono'], [1, 'Poly']], group: 'Part', control: 'switch' });
    bits(0x14, 'Repeated notes', 0x03, { options: [[0, 'Single'], [1, 'Limited multi'], [2, 'Full multi']], group: 'Part', help: 'Assign mode: a key struck again stops its last note (Single), keeps some, or keeps every one ringing.' });
    const setRhythm = (d, v) => { d[o + 5] = (d[o + 5] & 0x8f) | (v ? 0x10 | (v << 5) : 0); };
    p(0x15, 'Drum part', 5, { options: [[0, 'Off'], [1, 'Map 1'], [2, 'Map 2']], get: (d) => rhythmMap(d, b), set: setRhythm, group: 'Part', relayout: true, help: 'The drum map the part plays. The part then takes the map\'s kit; Off puts it on tone 1.', after: (d, v, ctx) => { d[o] = 0; d[o + 1] = v ? kitOnMap(d, b, v, ctx) ?? 0 : 0; } },
      { addr: [0x40, 0x10 | b, 0x15], len: 1, get: (d) => [rhythmMap(d, b)], put: (d, v) => setRhythm(d, v[0]) });
    p(0x16, 'Key shift', 6, { min: 0x28, max: 0x58, format: signed(64), group: 'Pitch', help: 'Semitones.' });
    p(0x17, 'Fine offset', 7, { min: 8, max: 0xf8, format: (v) => `${v > 128 ? '+' : ''}${((v - 128) / 10).toFixed(1)} Hz`, group: 'Pitch', help: 'Moves every note by the same number of Hz.' },
      { addr: [0x40, 0x10 | b, 0x17], len: 2, get: (d) => [d[o + 7] >> 4, d[o + 7] & 15], put: (d, v) => { let x = ((v[0] & 15) << 4) | (v[1] & 15); if (M.chain) x = Math.max(8, Math.min(0xf8, x)); if (x >= 8 && x <= 0xf8) d[o + 7] = x; } });
    p(0x19, 'Level', 8, { group: 'Level' });
    p(0x1c, 'Pan', 9, { format: partPanText, group: 'Level', help: 'Rnd: a random place for each note.' });
    p(0x22, 'Reverb', 15, { group: 'Level', help: 'Reverb send.' });
    p(0x21, 'Chorus', 14, { group: 'Level', help: 'Chorus send.' });
    p(0x1a, 'Velocity depth', 10, { group: 'Keys and velocity' });
    p(0x1b, 'Velocity offset', 11, { group: 'Keys and velocity' });
    p(0x1d, 'Lowest key', 12, { format: noteText, group: 'Keys and velocity', control: 'list' });
    p(0x1e, 'Highest key', 13, { format: noteText, group: 'Keys and velocity', control: 'list' });
    if (M.receiveBank) p(0x23, 'Receive bank select', 0x18, { options: OFFON, control: 'switch', get: (d) => (d[o + 0x18] ? 0 : 1), set: (d, v) => { d[o + 0x18] = v ? 0 : 1; }, group: 'Receive', help: 'CC 0 selects a variation of the tone.' },
      { addr: [0x40, 0x10 | b, 0x23], len: 1, get: (d) => [d[o + 0x18] ? 0 : 1], put: (d, v) => { d[o + 0x18] = v[0] ? 0 : 1; } });
    if (M.receiveBankLsb) p(0x24, 'Receive bank LSB', 0x19, { options: OFFON, control: 'switch', get: (d) => (d[o + 0x19] ? 0 : 1), set: (d, v) => { d[o + 0x19] = v ? 0 : 1; }, group: 'Receive', help: 'CC 32 selects another list of tones.' },
      { addr: [0x40, 0x10 | b, 0x24], len: 1, get: (d) => [d[o + 0x19] ? 0 : 1], put: (d, v) => { d[o + 0x19] = v[0] ? 0 : 1; } });
    TONE_MODIFY.forEach((label, i) => p(0x30 + i, label, 0x10 + i, { min: 0x0e, max: i === 2 ? M.cutoffMax ?? 0x72 : 0x72, format: signed(64), group: 'Tone', help: 'Added to the tone\'s own value.' }));
    const scale = blockWire([0x40, 0x10 | b, 0x40], o + 0x1a, 12);
    NOTE_NAMES.forEach((n, i) => p(0x40 + i, `Tuning ${n}`, 0x1a + i, { format: signed(64, ' cent'), group: 'Scale tuning' }, scale));
    for (const [a, label, bit] of RX) {
      p(a, `Receive ${label.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())}`, 2, { size: 2, shift: bit, bits: 1, options: OFFON, control: 'switch', group: 'Receive' },
        { addr: [0x40, 0x10 | b, a], len: 1, get: (d) => [(((d[o + 2] << 8) | d[o + 3]) >> bit) & 1], put: (d, v) => { const x = (((d[o + 2] << 8) | d[o + 3]) & ~(1 << bit)) | ((v[0] & 1) << bit); d[o + 2] = x >> 8; d[o + 3] = x & 255; } });
    }
    p(0x1f, 'CC1 controller', 0x26, { control: 'cc', group: 'Receive', help: 'The controller number the CC1 page answers to.' });
    p(0x20, 'CC2 controller', 0x27, { control: 'cc', group: 'Receive', help: 'The controller number the CC2 page answers to.' });
    CONTROLLERS.forEach((c, i) => CTL.forEach(([label, extra], k) => p(i * 16 + k, `${c}: ${label}`, 0x28 + i * 12 + CTL_AT[k], { ...extra, ...(!k && M.bendMin && i === 1 ? { min: M.bendMin } : {}), group: c, ctl: i }, null, 0x20)));
    for (const at of [...(M.receiveBank ? [] : [0x18]), ...(M.receiveBankLsb ? [] : [0x19]), ...CONTROLLERS.map((_, i) => 0x2b + i * 12)]) PARTS.push({ key: `b${id}_x${at.toString(16)}`, label: `Byte ${at}`, offset: o + at, section: `b${id}`, block: b, readOnly: true, hidden: true, group: 'Not used' });
  }

  const DRUMS = [];
  for (let m = 0; m < 2; m++) {
    DRUM.forEach((x, k) => {
      for (let n = 0; n < 128; n++) {
        const at = drumByte(m, k, n), addr = [0x41, (m << 4) | x.a, n];
        DRUMS.push({
          key: `m${m}_${k}_${n}`, label: `${x.label}, ${noteText(n)}`, offset: at, map: m, k, note: n, group: `Map ${m + 1}`, ...x.extra,
          ...(x.bit === undefined ? { wire: byteWire(addr, at) } : { shift: x.bit, bits: 1, wire: { addr, len: 1, get: (d) => [(d[at] >> x.bit) & 1], put: (d, v) => { d[at] = (d[at] & ~(1 << x.bit)) | ((v[0] & 1) << x.bit); } } }),
        });
      }
    });
  }
  const drumParam = new Map(DRUMS.map((p) => [p.key, p]));
  const mapNameWire = [0, 1].map((m) => blockWire([0x41, m << 4, 0], m * MAP_SIZE + NAME_AT, 12));

  // ---------------------------------------------------------------- defaults
  const systemDefaults = () => Uint8Array.from(M.system);
  const partsDefaults = () => {
    const d = new Uint8Array(PARTS_SIZE);
    for (let b = 0; b < 16; b++) { d.set(b ? M.part : M.drumPart, b * PART_SIZE); d[b * PART_SIZE + 4] = partOfBlock(b) - 1; }
    return d;
  };
  const drumsDefaults = () => { const d = new Uint8Array(DRUMS_SIZE); for (const m of [0, 1]) d.set(KIT_BYTES(0), m * MAP_SIZE); return d; };

  // ---------------------------------------------------------------- messages
  const set = (addr, data, ctx) => dt1(GS_MODEL, dev(ctx), addr, data);
  const sendParam = (p, v, data, ctx) => {
    const d = Uint8Array.from(data);
    writeParam(d, p, v);
    const msg = set(p.wire.addr, p.wire.get(d), ctx);
    // a part joining a map takes the kit last chosen for it; when the editor cannot know which, it chooses the first
    return p.a === 0x15 && v && kitOnMap(d, p.block, v, ctx) === null ? [msg, set([0x40, 0x10 | p.block, 0], [0, 0], ctx)] : msg;
  };
  const wiresOf = (list) => [...new Map(list.filter((p) => p.wire && !p.hidden).map((p) => [addrToInt(p.wire.addr), p.wire])).values()];
  const SYS_WIRES = [nameWire, ...wiresOf(SYSTEM)];
  /** The system and effects, one setting a message (the 48 bulk would make the module load its drum kits again). */
  const systemMessages = (d, ctx) => SYS_WIRES.map((w) => set(w.addr, w.get(d), ctx));
  const bulk = (hh, from, bytes, ctx) => {
    const nib = toNibbles(bytes), at = addrToInt([hh, 0, 0]) + from, out = [];
    for (let i = 0; i < nib.length; i += 128) out.push(set(intToAddr(at + i, 3), nib.slice(i, i + 128), ctx));
    return out;
  };
  const PARTS_AT = 2 * SYS_SIZE;
  const partsMessages = (d, ctx) => bulk(0x48, PARTS_AT, d, ctx);
  const systemBulk = (d, ctx) => bulk(0x48, 0, d, ctx);
  const drumsMessages = (d, ctx, maps = [0, 1]) => maps.flatMap((m) => {
    const o = m * MAP_SIZE;
    return [...TABLES.flatMap((at, t) => bulk(0x49, (m * 16 + t * 2) * 128, d.subarray(o + at, o + at + 128), ctx)), ...bulk(0x49, (m * 16 + 14) * 128, d.subarray(o + NAME_AT, o + NAME_AT + 12), ctx)];
  });

  // ---------------------------------------------------------------- reads (the 48 and 49 bulks)
  const READ = { timeout: 3000, quiet: 900 };
  const read = async (api, addr, size) => fromNibbles(await readBlock(api.g.client, GS_MODEL, dev(api.ctx), addr, size, READ));
  const readSystem = (api) => read(api, [0x48, 0, 0], 2 * SYS_SIZE);
  const readParts = (api) => read(api, [0x48, 1, 0x10], 2 * PARTS_SIZE);
  /** The module answers one table (or the name) of a map per request. */
  async function readDrums(api, maps = [0, 1]) {
    const d = Uint8Array.from(api.g.objectData?.gsDrums ?? drumsDefaults());
    for (const m of maps) {
      for (const [t, at] of [...TABLES.entries()]) d.set(await read(api, [0x49, m * 16 + t * 2, 0], 256), m * MAP_SIZE + at);
      d.set(await read(api, [0x49, m * 16 + 14, 0], 24), m * MAP_SIZE + NAME_AT);
    }
    return d;
  }
  const REQUESTS = [
    { label: 'GS system and parts', addr: [0x48, 0, 0], size: 2 * (SYS_SIZE + PARTS_SIZE), expect: 30, seconds: 3 },
    ...[0, 1].flatMap((m) => [...TABLES.keys(), 7].map((t) => ({ label: `Drum map ${m + 1}, ${['pitch', 'level', 'group', 'pan', 'reverb', 'chorus', 'switches', 'name'][t]}`, addr: [0x49, m * 16 + t * 2, 0], size: t === 7 ? 24 : 256, expect: t === 7 ? 1 : 2, group: 'Drum maps', entry: 'Drum maps' }))),
  ].map(({ addr, size, ...r }) => ({ ...r, bytes: (ctx) => rq1(GS_MODEL, dev(ctx), addr, size), accept: (raw) => { const p = parseDt1(raw, GS_MODEL, 3); return !!p && p.addr[0] === addr[0] && (addr[0] !== 0x49 || (p.addr[1] & 0x7e) === addr[1]); } }));

  // ---------------------------------------------------------------- a module's memory
  const WIRES = new Map();
  for (const [area, list] of [['system', SYSTEM], ['parts', PARTS], ['drums', DRUMS]]) for (const p of list) if (p.wire) { const a = addrToInt(p.wire.addr); if (!WIRES.has(a)) WIRES.set(a, { area, wire: p.wire, p }); }
  WIRES.set(addrToInt(nameWire.addr), { area: 'system', wire: nameWire, p: null });
  mapNameWire.forEach((w) => WIRES.set(addrToInt(w.addr), { area: 'drums', wire: w, p: null }));
  // chain: the settings in the order the module's tables have them; 0 where its walk ends
  const nextOf = (addr) => { const a = addrToInt(addr); for (let i = 1; i < 0x40; i++) { const hit = WIRES.get(a + i); if (hit) return ((a + i) >> 7) === (a >> 7) ? hit : null; } return null; };
  /** The module's memory; write and read work as its message handler does (tests/boss-ds330-emu.test.js). */
  function memory() {
    const mem = { system: systemDefaults(), parts: partsDefaults(), drums: drumsDefaults(), touched: new Set(), mapPc: [0, 0] };
    const loadKit = (b) => { const m = rhythmMap(mem.parts, b), o = b * PART_SIZE; if (m && !mem.parts[o]) { mem.mapPc[m - 1] = mem.parts[o + 1]; const v = kitValues(mem.parts[o + 1]); if (v) mem.drums.set(v, (m - 1) * MAP_SIZE); } };
    const at48 = (i) => (i < SYS_SIZE ? ['system', i] : i < SYS_SIZE + PARTS_SIZE ? ['parts', i - SYS_SIZE] : null);
    const at49 = (hi, lo, i) => { const m = (hi >> 4) & 1, t = (hi & 15) >> 1, n = ((hi & 1) * 128 + lo) / 2 + i; return t === 7 ? (n < 12 ? m * MAP_SIZE + NAME_AT + n : null) : n < 128 ? m * MAP_SIZE + TABLES[t] + n : null; };
    mem.reset = () => { mem.system = systemDefaults(); mem.parts = partsDefaults(); mem.drums = drumsDefaults(); mem.mapPc = [0, 0]; };
    mem.write = (addr, data) => {
      const [hh, mm, ll] = addr;
      if (hh === 0x40 && mm === 0 && ll === 0x7f) { if (M.chain && data[0]) { mem.system[4] = data[0]; return true; } if (data[0] !== 0x7f) mem.reset(); return true; }
      if (hh === 0x48) {
        fromNibbles(data).forEach((v, i) => { const x = at48((mm * 128 + ll) / 2 + i); if (x) { mem[x[0]][x[1]] = v; mem.touched.add(x[0]); } });
        if (M.chain) { for (let b = 15; b >= 0; b--) { if (M.strictKits && isRhythm(mem.parts, b)) mem.parts[b * PART_SIZE] = 0; loadKit(b); PARTS.find((x) => x.block === b && !x.a && x.mid === 0x10).after(mem.parts); } } // from the last part back: the others on the map follow
        else for (let b = 0; b < 16; b++) loadKit(b);
        return true;
      }
      if (hh === 0x49 && M.chain && (ll || mm & 0x60)) return false; // a table is written from its start or its middle
      if (hh === 0x49) { fromNibbles(data).forEach((v, i) => { const x = at49(mm, ll, i); if (x !== null) mem.drums[x] = v; }); mem.touched.add('drums'); return true; }
      const hit = WIRES.get(addrToInt(addr));
      if (!hit || data.length < hit.wire.len) return false;
      if (M.chain && data.length > hit.wire.len) {
        if (hit.wire.len > 1) return false; // the settings of several bytes take exactly their size
        if (hit.area === 'drums') { const cells = mem.drums, k = hit.p; data.forEach((v, i) => { const at = k.offset + i; if (at < (k.map + 1) * MAP_SIZE) cells[at] = k.bits ? (cells[at] & ~(1 << k.shift)) | ((v & 1) << k.shift) : v; }); mem.touched.add('drums'); return true; }
        for (let i = 0, h = hit; i < data.length && h && h.wire.len === 1; i++) { mem.write(h.wire.addr, [data[i]]); h = nextOf(h.wire.addr); }
        return true;
      }
      const { area, wire, p } = hit;
      let v = Array.from(data.slice(0, wire.len));
      if (M.strictKits && area === 'parts' && p.mid === 0x10 && p.a === 0 && isRhythm(mem.parts, p.block)) { if (!kitOf(v[1])) return true; v[0] = 0; }
      if (p && wire.len === 1) { // out of range: held at the end of the range; a switch takes its bits
        const lo = p.options ? p.options[0][0] : p.min, hi = p.options ? p.options.at(-1)[0] : p.max;
        v = [Math.max(lo, Math.min(hi, v[0]))];
      }
      wire.put(mem[area], v);
      mem.touched.add(area);
      if (p?.after) p.after(mem[area], readParam(mem[area], p));
      if (area === 'parts' && p.mid === 0x10) {
        if (p.a === 0) loadKit(p.block);
        if (p.a === 0x15) mem.parts[p.block * PART_SIZE + 1] = v[0] ? mem.mapPc[v[0] - 1] : 0;
      }
      return true;
    };
    /** [[addr, data], ...]: what the module answers, or null. */
    mem.read = (addr, size) => {
      const [hh, mm, ll] = addr;
      if (hh === 0x48 || hh === 0x49) {
        const out = [];
        const start = addrToInt(addr);
        if (hh === 0x49 && (mm & 0x61 || size > ((mm & 15) === 14 ? 24 : 256))) return null;
        for (let i = 0; i < size; i += 128) {
          const n = Math.min(128, size - i), a = intToAddr(start + i, 3), bytes = [];
          for (let k = 0; k < n / 2; k++) { const x = hh === 0x48 ? at48((a[1] * 128 + a[2]) / 2 + k) : ['drums', at49(a[1], a[2], k)]; bytes.push(x && x[1] !== null ? mem[x[0]][x[1]] : 0); }
          out.push([a, toNibbles(bytes)]);
        }
        return out;
      }
      const hit = WIRES.get(addrToInt(addr));
      return hit && size === hit.wire.len ? [[addr, hit.wire.get(mem[hit.area])]] : null;
    };
    return mem;
  }
  /** The data of an object from .syx messages (null: none of it in them). */
  const fromSyx = (area) => (msgs) => {
    const mem = memory();
    for (const m of msgs) { const p = parseDt1(m, GS_MODEL, 3); if (p?.ok) mem.write(p.addr, p.data); }
    return mem.touched.has(area) ? mem[area] : null;
  };
  let scratch = null;
  /** Does the message set something the editor keeps? Only then does it give a library item (a GS reset does not). */
  const carries = (raw) => {
    const p = parseDt1(raw, GS_MODEL, 3);
    if (!p?.ok) return false;
    scratch ??= memory();
    scratch.touched.clear();
    scratch.write(p.addr, p.data);
    return scratch.touched.size > 0 && !!areaOf(raw);
  };
  /** Which objects a message belongs to. */
  const areaOf = (raw) => {
    const p = parseDt1(raw, GS_MODEL, 3);
    if (!p) return null;
    const [hh, mm, ll] = p.addr;
    if (hh === 0x48) return (mm * 128 + ll) / 2 < SYS_SIZE ? (mm * 128 + ll + p.data.length > 2 * SYS_SIZE ? 'both' : 'system') : 'parts';
    if (hh === 0x49 || hh === 0x41) return 'drums';
    return hh === 0x40 ? (mm < 2 ? 'system' : mm < 0x30 ? 'parts' : null) : null;
  };

  // ---------------------------------------------------------------- the drum map page (views/kit.js)
  /** The part whose kit map m plays (the first drum part on it), or null. */
  const mapUser = (parts, m) => BLOCK_OF_PART.find((b) => rhythmMap(parts, b) === m + 1) ?? null;
  const kitMaps = (d, ctx, g) => [0, 1].map((m) => {
    const parts = g?.objectData?.gsParts ?? partsDefaults();
    const b = mapUser(parts, m);
    const kit = b === null ? null : kitOf(parts[b * PART_SIZE + 1]);
    const name = mapName(d, m);
    const other = kit && name !== kit.name && M.kits.some((k) => k.name === name);
    return {
      key: m, label: `Map ${m + 1}${b === null ? '' : ` · Part ${partOfBlock(b)}`}`, title: b === null ? 'No part plays this map (Drum part, Parts page)' : `Played by part ${partOfBlock(b)}`,
      kit: kit ? { label: kit.name, title: `Program ${kit.pc + 1}`, notes: kit.notes.map(([note, label]) => ({ note, label })) } : null,
      warning: other ? `The values shown are the ${name} kit's; part ${partOfBlock(b)} plays ${kit.name}. Get from device reads them again.` : b === null ? 'No part plays this map.' : null,
    };
  });
  const DRUM_KIT = {
    label: 'Drum map', maps: kitMaps,
    columns: DRUM.map((x, k) => ({ key: k, label: x.label, help: x.help, dims: k === 7 })),
    param: (m, k, note) => drumParam.get(`m${m}_${k}_${note}`),
    channel: (m, g) => { const parts = g?.objectData?.gsParts ?? partsDefaults(); const b = mapUser(parts, m); const ch = b === null ? 16 : parts[b * PART_SIZE + 4]; return ch < 16 ? ch : null; },
    playTitle: 'A click on a name plays it.',
    actions: [{
      label: 'Kit\'s own values', title: 'Put this kit\'s own values back into the map',
      run: async (api, m) => {
        const parts = api.g.objectData?.gsParts ?? partsDefaults();
        const b = mapUser(parts, m), values = b === null ? null : kitValues(parts[b * PART_SIZE + 1]);
        if (!values) throw new Error(b === null ? 'No part plays this map.' : 'The editor does not know this kit\'s own values: Get from device reads them.');
        const d = Uint8Array.from(api.g.objectData?.gsDrums ?? drumsDefaults());
        d.set(values, m * MAP_SIZE);
        api.setData(d);
        // the part's own kit chosen again: the module loads the kit's values itself
        api.send(set([0x40, 0x10 | b, 0], [parts[b * PART_SIZE], parts[b * PART_SIZE + 1]], api.ctx));
      },
    }],
  };

  // ---------------------------------------------------------------- the objects
  const TR = gsTranslators({ ...M, toneName, kitOf, SYSTEM, PARTS, isRhythm, drumByte, partsDefaults });
  const box = (label, at, length, wire) => ({
    ...(label ? { label } : {}), length, chars: charRange(32, 126), help: `Up to ${length} characters: letters, digits and signs`,
    get: (d) => String.fromCharCode(...d.subarray(at, at + length)).replace(/[^\x20-\x7e]/g, ' ').trimEnd(),
    set: (d, t) => { const s = String(t ?? '').padEnd(length).slice(0, length); for (let i = 0; i < length; i++) d[at + i] = s.charCodeAt(i); return d; },
    send: (d, ctx) => set(wire.addr, wire.get(d), ctx),
  });
  const sysName = box('', 8, 16, nameWire);
  const flat = (f) => (d, ctx) => f(d, ctx).flat();
  const objects = [
    {
      key: 'gsParts', page: 'Parts', icon: '▦', label: 'Parts', size: PARTS_SIZE, init: partsDefaults, params: PARTS, fetch: readParts, sendParam, cols: 3, autoLoad: true,
      sections: BLOCK_OF_PART.map((b, i) => ({ key: `b${b.toString(16)}`, label: `Part ${i + 1}` })), sectionLabel: 'Part', groupInfo: { Tone: { envelope: false } }, // offsets, not an envelope
      multi: {
        page: 'MIDI channels', label: 'Parts', count: 16, section: (i) => `b${BLOCK_OF_PART[i].toString(16)}`, partLabel: (i) => `Part ${i + 1}`,
        columns: [
          { label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Tone', params: ['Tone'], role: 'patch' }, { label: 'Level', params: ['Level'], role: 'level' },
          { label: 'Pan', params: ['Pan'], role: 'pan' }, { label: 'Reverb', params: ['Reverb'], role: 'send' }, { label: 'Chorus', params: ['Chorus'], role: 'send' },
          { label: 'Key shift', params: ['Key shift'], role: 'keyShift' }, { label: 'Drum part', params: ['Drum part'] },
        ],
        drumPart: (i, d) => isRhythm(d, BLOCK_OF_PART[i]),
        note: M.multiNote,
      },
      note: M.partsNote,
      sendAll: { label: `Send to ${M.name}`, title: 'Send all 16 parts. The drum kits go back to their own values.', build: partsMessages },
      toSyx: flat(partsMessages), fromSyx: fromSyx('parts'),
      toCommon: TR.partsToCommon, fromCommon: TR.partsFromCommon,
    },
    {
      key: 'gsDrums', page: 'Drum maps', icon: '▤', label: 'Drum maps', size: DRUMS_SIZE, init: drumsDefaults, params: DRUMS, fetch: readDrums, sendParam, cols: 4,
      kit: DRUM_KIT, namesFrom: ['gsParts'],
      nameField: [0, 1].map((m) => box(`Map ${m + 1}`, m * MAP_SIZE + NAME_AT, 12, mapNameWire[m])),
      setName: (d, name) => box('', NAME_AT, 12, mapNameWire[0]).set(d, name),
      name: (d) => mapName(d, 0),
      note: 'Selecting a kit for a drum part loads that kit\'s own values into its map.',
      sendAll: { label: `Send to ${M.name}`, title: 'Send both drum maps', build: drumsMessages },
      toSyx: flat(drumsMessages), fromSyx: fromSyx('drums'),
      toCommon: TR.drumsToCommon, fromCommon: TR.drumsFromCommon,
    },
    {
      key: 'gsSystem', page: 'Effects and master', icon: '≋', label: 'Effects and master', size: SYS_SIZE, init: systemDefaults, params: SYSTEM, fetch: readSystem, sendParam, cols: 3, autoLoad: true,
      nameField: sysName, name: (d) => sysName.get(d), setName: (d, name) => sysName.set(d, name),
      groupInfo: { 'Voice reserve': { note: `Voices kept for each part, ${VOICES} in all.` } },
      sendAll: { label: `Send to ${M.name}`, build: systemMessages },
      toSyx: flat(systemMessages), fromSyx: fromSyx('system'),
      toCommon: TR.effectsToCommon, fromCommon: TR.effectsFromCommon,
    },
  ];

  /** Branch Library: the messages of a dump, by object. */
  function libraryItems(msgs) {
    const by = { system: [], parts: [], drums: [] };
    for (const m of msgs) { const a = areaOf(m); if (a === 'both') { by.system.push(m); by.parts.push(m); } else if (a) by[a].push(m); }
    const item = (area, object, label) => {
      if (!by[area].length) return null;
      const data = fromSyx(area)(by[area]);
      return data && { key: object, label, name: area === 'system' ? sysName.get(data) : area === 'drums' ? mapName(data, 0) : '', object, data, msgs: by[area] };
    };
    return [item('parts', 'gsParts', 'GS parts'), item('drums', 'gsDrums', 'GS drum maps'), item('system', 'gsSystem', 'GS effects and master')].filter(Boolean);
  }
  const describe = (raw) => {
    const p = parseDt1(raw, GS_MODEL, 3);
    if (!p) return null;
    const [hh, mm] = p.addr;
    if (hh === 0x40 && mm === 0 && p.addr[2] === 0x7f) return p.data[0] === 0x7f ? 'GS mode off' : 'GS reset';
    const what = { system: 'effects and master', parts: 'parts', drums: 'drum maps', both: 'system and parts' }[areaOf(raw)];
    return what ? `GS ${what}` : null;
  };
  const reset = (ctx) => set([0x40, 0, 0x7f], [0], ctx);
  return { objects, carries, SYSTEM, PARTS, DRUMS, SYS_WIRES, TONE_OPTIONS, KIT_OPTIONS, toneName, kitOf, kitValues, memory, libraryItems, describe, areaOf, REQUESTS, systemMessages, systemBulk, partsMessages, drumsMessages, readSystem, readParts, readDrums, sendParam, reset, nameWire, mapNameWire, partsDefaults, systemDefaults, drumsDefaults, kitMaps };
}
