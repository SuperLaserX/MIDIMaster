// Kawai K1 (1988) family: K1, K1m, K1r and K1rII: one sound memory and one SysEx protocol in three builds of one OS.
// Everything here is read from the units' own code (K1 1.04, K1m 1.5, K1r 1.4, K1rII 1.0) and checked by running that code
// in an emulator (tools/kawai/upd78k3.mjs, k1_machine.mjs, check_k1.mjs). See docs/devices/kawai-k1.md.
//
// SysEx: F0 40 <channel> <function> 00 03 ... F7; the channel must be the unit's RCV CH (there is no "all").
//   00 s1 s2  request one sound        20 s1 s2 data  one sound, to the memory
//   01 s1 s2  request a block of 32    21 s1 s2 data  a block of 32, to the memory
//   10 number (source << 1 | value bit 7) (value & 7F)   one parameter of the single being played (SINGLE mode only)
//   40 done, 41 error, 42 protected, 43 no card: the unit's answers to 20 and 21       60 / 61 machine ID request / answer
//   s1 0 INT / 1 EXT; s2 00-3F singles, 40-5F multis; blocks at 00 and 20 (singles) and 40 (multis).
// The checksum of a sound is (A5h + its bytes) & 7Fh.
//
// A sound is only ever dumped from and to the memory: nothing reads the sound being edited, and no dump goes there. So a
// single is auditioned with parameter messages, and a multi (which has none) is heard once it is stored and chosen again.
// Two things parameter messages do not do (found running the OS):
//   - the source mutes (byte 16) have no parameter: they are heard after Store
//   - AM changed to or from REV swaps two sources in the unit, and a message always swaps 3 and 4 unless the AM S1.S2 page
//     is on its display. Worse, when the DUMP page is up (it stays after any request, until a program change) the swap
//     leaves the unit ignoring program changes until a key is pressed. REV sounds as 2>1 (4>3), so REV is only ever
//     stored: live it is sent as 2>1, and a stored sound with REV is set right as soon as it is chosen (settle below)
// A multi whose Poly numbers add up to more than 8 is stored, but the unit plays its INIT multi in its place.
// Kawai's MIDI data format sheet is wrong in two places; the OS decides here: a set mute bit silences its source, and a
// multi holds each parameter for the eight sections in a row, not section by section.

import { toast } from '../../core/ui/dom.js';
import { charRange } from '../generic/namefield.js';
import { programList } from '../generic/program-list.js';
import { WAVES, INIT_SINGLE, INIT_MULTI } from './kawai-k1-data.js';
import { k1Translator } from './kawai-k1-translate.js';

const SIZES = { single: 87, multi: 75 };
const COUNTS = { single: 64, multi: 32 };
const BLOCK = 32;
const AM = 0x0b, MUTE = 0x16, COARSE = 0x1b, WAVE = 0x1f, FLAGS = 0x23;

const hex = (s) => Uint8Array.from(s.match(/../g), (x) => parseInt(x, 16));
export const checksum = (b) => Array.from(b).reduce((a, x) => a + x, 0xa5) & 0x7f;
const dev = (ctx) => (ctx?.deviceId ?? 0) & 15;
export const initSingle = () => hex(INIT_SINGLE);
export const initMulti = () => hex(INIT_MULTI);

// ------------------------------------------------------------------ messages
const head = (ctx, fn) => [0xf0, 0x40, dev(ctx), fn, 0x00, 0x03];
const body = (d) => { const b = Array.from(d, (x) => x & 0x7f); return [...b, checksum(b)]; };
const place = (object, slot) => (object === 'multi' ? 0x40 | (slot & 31) : slot & 63);
export const requestSound = (object, card, i, ctx) => [...head(ctx, 0x00), card ? 1 : 0, place(object, i), 0xf7];
export const requestBlock = (object, card, from, ctx) => [...head(ctx, 0x01), card ? 1 : 0, place(object, from), 0xf7];
export const sound = (object, d, { card = 0, slot = 0 } = {}, ctx) => [...head(ctx, 0x20), card ? 1 : 0, place(object, slot), ...body(d), 0xf7];
export const param = (n, v, source, ctx) => [...head(ctx, 0x10), n, (source << 1) | ((v >> 7) & 1), v & 0x7f, 0xf7];
export const machineId = (ctx) => [...head(ctx, 0x60), 0xf7];
export const select = (object, i, ctx) => [0xc0 | dev(ctx), (object === 'multi' ? 64 : 0) + i];

const isK1 = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x40 && raw[4] === 0x00 && raw[5] === 0x03 && raw[raw.length - 1] === 0xf7;
export const statusOf = (raw) => (isK1(raw) && raw.length === 7 && raw[3] >= 0x40 && raw[3] <= 0x43 ? raw[3] : null);
const STATUS_TEXT = {
  0x41: 'refused the data.',
  0x42: 'did not store it: its memory is protected (SYSTEM: INT PROTECT or CARD PROTECT).',
  0x43: 'has no card in its slot.',
};

/** The sounds a dump holds: [{object, card, slot, data}], or null when it is no (whole) K1 dump. */
export function decode(raw) {
  if (!isK1(raw) || (raw[3] !== 0x20 && raw[3] !== 0x21) || raw[6] > 1 || raw[7] > 0x5f) return null;
  const object = raw[7] & 0x40 ? 'multi' : 'single';
  const n = SIZES[object];
  const b = Uint8Array.from(raw).subarray(8, -1);
  const count = raw[3] === 0x20 ? 1 : BLOCK;
  if (b.length !== count * (n + 1) || (count > 1 && raw[7] & 0x1f)) return null;
  const out = [];
  for (let i = 0; i < count; i++) {
    const x = b.subarray(i * (n + 1), (i + 1) * (n + 1));
    if (checksum(x.subarray(0, n)) !== x[n]) return null;
    out.push({ object, card: raw[6], slot: (raw[7] & 0x3f) + i, data: Uint8Array.from(x.subarray(0, n)) });
  }
  return out;
}

/** The parameter messages of the sources' data: key track first, so that the pitch byte is taken as it is. */
const SOURCE_NUMS = [0x1f, 0x1d, 0x1e, 0x20, 0x21, 0x22, 0x23, 0x29, 0x2a, 0x2b, 0x2c, 0x2d, 0x2e, 0x2f, 0x30, 0x31, 0x32, 0x33, 0x34];
function sourceMessages(d, ctx) {
  const v = (n, s) => {
    const f = d[FLAGS + s];
    switch (n) {
      case 0x1d: return d[COARSE + s];
      case 0x1e: return d[0x17 + s];
      case 0x1f: return f >> 1 & 1;
      case 0x20: return f >> 2 & 1;
      case 0x21: return f >> 3 & 1;
      case 0x22: return d[0x53 + s];
      case 0x23: return (f & 1) << 7 | d[WAVE + s];
      case 0x2f: return f >> 4 & 7;
      default: return d[(n < 0x2f ? 0x27 + 4 * (n - 0x29) : 0x3f + 4 * (n - 0x30)) + s];
    }
  };
  return SOURCE_NUMS.flatMap((n) => [0, 1, 2, 3].map((s) => param(n, v(n, s), s, ctx)));
}
const amLive = (v) => (v === 2 ? 1 : v); // REV sounds the same and is never sent live (see the header)
const amMessages = (d, ctx) => [param(0x24, amLive(d[AM] >> 3 & 3), 0, ctx), param(0x25, amLive(d[AM] >> 5 & 3), 0, ctx)];
/** What follows the program change that chose a stored single, so that no REV stays in the sound being played. */
export const settle = (d, ctx) => ((d[AM] >> 3 & 3) === 2 || (d[AM] >> 5 & 3) === 2 ? [...amMessages(d, ctx), ...sourceMessages(d, ctx)] : []);
/** A whole single as parameter messages, everything but the source mutes: AM first, as it can swap sources in the unit. */
export function loadSingle(d, ctx) {
  const c = (n, v) => param(n, v, 0, ctx);
  return [
    ...amMessages(d, ctx), c(0x0e, d[AM] >> 2 & 1), c(0x1b, d[AM] & 3), c(0x03, d[0x0a]),
    ...Array.from({ length: 10 }, (_, i) => c(4 + i, d[i])),
    c(0x0f, d[0x0d]), c(0x10, d[0x10]), c(0x11, d[0x11] & 3), c(0x12, d[0x0e]), c(0x13, d[0x11] >> 5 & 1),
    c(0x14, d[0x12]), c(0x15, d[0x13]), c(0x16, d[0x14]), c(0x17, d[0x15]), c(0x18, d[0x0c]), c(0x19, d[0x0f] & 15), c(0x1a, d[0x11] >> 2 & 7),
    ...sourceMessages(d, ctx),
  ];
}

// ------------------------------------------------------------------ texts, as the display writes them
const signed = (v) => String(v - 50); // the display writes no plus sign
const list = (texts) => texts.map((t, i) => [i, t]);
const numbers = (n, first = 1) => Array.from({ length: n }, (_, i) => [i, String(i + first)]);
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const keys = (octave) => Array.from({ length: 128 }, (_, n) => [n, `${NOTES[n % 12]}${Math.floor(n / 12) + octave}`]);
const FIXED_KEYS = keys(-4), ZONE_KEYS = keys(-2);
const SHAPES = list(['TRI', 'SAW', 'SQR', 'RND']);
const ON_OFF = list(['OFF', 'ON']);
const WAVE_OPTIONS = WAVES.map((n, i) => [i, `${i + 1} ${n}`]);
/** A slot as the display names it: singles IA-1 to ID-8, then iA-1 to iD-8 (E / e on a card); multis IA-1 to ID-8. */
export const slotText = (card, i) => `${(i < 32 ? 'IE' : 'ie')[card ? 1 : 0]}${'ABCD'[i >> 3 & 3]}-${(i & 7) + 1}`;
const nameOf = (d) => String.fromCharCode(...d.subarray(0, 10)).replace(/[^\x20-\x7e]/g, ' ').trimEnd();
const amount = { min: 0, max: 100, bits: 7 };
const plusMinus = { ...amount, format: signed };
const volume = { min: 0, max: 99, bits: 7, format: (v) => String(v + 1) };
const semitones = (v) => String(v - 24);

// ------------------------------------------------------------------ the single
// num: the parameter's number in a parameter message, sel its source
const four = (d) => d[AM] >> 2 & 1;
const NEEDS_FOUR = (d) => (four(d) ? {} : { hidden: true });
const MUTE_HELP = 'A source switched off is silent. MIDI cannot switch it in the sound being played, so it is heard after Store';

function singleParams() {
  const C = (num, offset, label, group, extra) => ({ key: `c${num.toString(16).padStart(2, '0')}`, section: 'common', group, label, offset, num, sel: 0, ...extra });
  const common = [
    C(0x03, 0x0a, 'Volume', 'Common', volume),
    C(0x0e, AM, 'Sources', 'Common', { shift: 2, bits: 1, options: [[0, '2'], [1, '4']], relayout: true, help: '2: sources 1 and 2, 16 notes. 4: all four sources, 8 notes' }),
    C(0x1b, AM, 'Poly mode', 'Common', { bits: 2, options: list(['PL1', 'PL2', 'SOLO']), help: 'PL1: a repeated note cuts off the one before. PL2: it overlaps it. SOLO: one note at a time' }),
    C(0x24, AM, 'AM S1.S2', 'Common', { shift: 3, bits: 2, am: true, options: list(['OFF', '2>1', 'REV']), help: 'Source 2 modulates source 1 (ring modulation); the level of source 2 sets how much. REV sounds as 2>1: selecting it on the unit also swaps the two sources' }),
    C(0x25, AM, 'AM S3.S4', 'Common', { shift: 5, bits: 2, am: true, options: list(['OFF', '4>3', 'REV']), dynamic: NEEDS_FOUR, help: 'Source 4 modulates source 3. REV sounds as 4>3: selecting it on the unit also swaps the two sources' }),
    C(0x1a, 0x11, 'KS curve', 'Common', { shift: 2, bits: 3, options: numbers(5), help: 'The key scaling every KS setting uses. 1 even, 2 mostly high keys, 3 mostly low keys, 4 rises in the middle, 5 a split in the middle' }),
    C(0x19, 0x0f, 'Pitch bend', 'Common', { bits: 4, min: 0, max: 12, help: 'Range in semitones' }),
    C(0x18, 0x0c, 'Prs > freq', 'Common', { ...plusMinus, help: 'Pitch by key pressure, for the sources with Prs > freq on' }),
    ...[0, 1, 2, 3].map((s) => ({ key: `mute${s}`, section: 'common', group: 'Sources on (heard after Store)', label: `S${s + 1}`, offset: MUTE, shift: s, bits: 1, stored: true, options: [[1, 'OFF'], [0, 'ON']], control: 'switch', ...(s > 1 ? { dynamic: NEEDS_FOUR } : {}), help: MUTE_HELP })),
    C(0x0f, 0x0d, 'Depth', 'Vibrato', { ...plusMinus, help: 'For the sources with Vib / a.bend on' }),
    C(0x10, 0x10, 'Speed', 'Vibrato', amount),
    C(0x11, 0x11, 'Shape', 'Vibrato', { bits: 2, options: SHAPES }),
    C(0x12, 0x0e, 'Prs > depth', 'Vibrato', plusMinus),
    C(0x13, 0x11, 'Wheel', 'Vibrato', { shift: 5, bits: 1, options: list(['DEP', 'SPD']), help: 'What the modulation wheel moves: the depth or the speed' }),
    C(0x14, 0x12, 'Depth', 'Auto bend', { ...plusMinus, help: 'Where the pitch starts: above (+) or below (-) the note' }),
    C(0x15, 0x13, 'Time', 'Auto bend', { ...amount, help: 'How long the bend takes; also the delay before the vibrato' }),
    C(0x16, 0x14, 'Vel > depth', 'Auto bend', plusMinus),
    C(0x17, 0x15, 'KS > time', 'Auto bend', plusMinus),
  ];
  const source = (s) => {
    const tracks = (d) => d[FLAGS + s] & 2;
    const S = (num, offset, label, group, extra) => {
      const own = extra.dynamic;
      return { key: `s${s + 1}_${num.toString(16)}`, section: `s${s + 1}`, group, label, offset: offset + s, num, sel: s, ...extra,
        ...(s > 1 || own ? { dynamic: (d, ctx) => (s > 1 && !four(d) ? { hidden: true } : own?.(d, ctx) || {}) } : {}) };
    };
    return [
      S(0x23, WAVE, 'Wave', 'Wave', { options: WAVE_OPTIONS, help: 'The K1 shows the number; the names are Kawai\'s wave list. 205 up are sampled sounds',
        get: (d) => ((d[FLAGS + s] & 1) << 7) | (d[WAVE + s] & 0x7f), set: (d, v) => { d[FLAGS + s] = (d[FLAGS + s] & 0x7e) | (v >> 7); d[WAVE + s] = v & 0x7f; } }),
      S(0x1c, COARSE, 'Coarse', 'Frequency', { min: 60, max: 108, format: (v) => semitones(v - 60), dynamic: (d) => (tracks(d) ? {} : { hidden: true }), help: 'Semitones',
        get: (d) => Math.max(60, Math.min(108, d[COARSE + s])), set: (d, v) => { d[COARSE + s] = v; } }),
      S(0x1d, COARSE, 'Fixed key', 'Frequency', { bits: 7, options: FIXED_KEYS, generator: false, dynamic: (d) => (tracks(d) ? { hidden: true } : {}), help: 'The pitch of every key while Key track is off' }),
      S(0x1e, 0x17, 'Fine', 'Frequency', plusMinus),
      S(0x1f, FLAGS, 'Key track', 'Frequency', { shift: 1, bits: 1, options: ON_OFF, relayout: true, generator: false, help: 'Off: every key plays the Fixed key',
        after: (d, v) => { if (v) d[COARSE + s] = Math.max(60, Math.min(108, d[COARSE + s])); } }),
      S(0x20, FLAGS, 'Vib / a.bend', 'Frequency mod', { shift: 2, bits: 1, options: ON_OFF, help: 'The vibrato and the auto bend reach this source' }),
      S(0x21, FLAGS, 'Prs > freq', 'Frequency mod', { shift: 3, bits: 1, options: ON_OFF, help: 'Key pressure bends this source (Prs > freq, Common)' }),
      S(0x22, 0x53, 'KS > freq', 'Frequency mod', { ...plusMinus, help: 'Pitch by the KS curve (Common)' }),
      S(0x29, 0x27, 'Level', 'Envelope', amount),
      S(0x2a, 0x2b, 'Delay', 'Envelope', { ...amount, help: 'Time before the source sounds' }),
      S(0x2b, 0x2f, 'Attack', 'Envelope', amount),
      S(0x2c, 0x33, 'Decay', 'Envelope', amount),
      S(0x2d, 0x37, 'Sustain', 'Envelope', amount),
      S(0x2e, 0x3b, 'Release', 'Envelope', amount),
      S(0x2f, FLAGS, 'Vel curve', 'Velocity', { shift: 4, bits: 3, options: numbers(8), help: 'How velocity is read by the two Vel settings below' }),
      S(0x30, 0x3f, 'Vel', 'Level mod', plusMinus),
      S(0x31, 0x43, 'Prs', 'Level mod', { ...plusMinus, help: 'Key pressure' }),
      S(0x32, 0x47, 'KS', 'Level mod', plusMinus),
      S(0x33, 0x4b, 'Vel', 'Time mod', { ...plusMinus, help: 'Attack time by velocity' }),
      S(0x34, 0x4f, 'KS', 'Time mod', { ...plusMinus, help: 'Attack and decay time by the key' }),
    ];
  };
  return [...common, ...[0, 1, 2, 3].flatMap(source)];
}

// ------------------------------------------------------------------ the multi: each parameter eight times in a row
const POLY = [[0, 'VR'], ...Array.from({ length: 9 }, (_, i) => [i + 1, String(i)])];
/** The notes the sections keep for themselves. Above 8 the unit stores the multi but plays its INIT multi instead. */
const fixedNotes = (d) => { let n = 0; for (let i = 0; i < 8; i++) n += Math.max(0, (d[0x23 + i] & 15) - 1); return n; };
const playable = (d) => fixedNotes(d) <= 8 && Array.from({ length: 8 }, (_, i) => d[0x23 + i] & 15).every((v) => v < 10);
function multiParams(outputs, rack, state) {
  const singles = programList({ object: 'single', count: 64, label: (v) => slotText(state.multiCard, v), bankOf: () => state.multiCard });
  const out = [{ key: 'vol', section: 'common', group: 'Multi', label: 'Volume', offset: 0x0a, ...volume }];
  for (let n = 0; n < 8; n++) {
    const M = (key, offset, label, extra) => ({ key: `p${n + 1}${key}`, section: `p${n + 1}`, group: `Section ${n + 1}`, label, offset: offset + n, ...extra });
    out.push(
      M('single', 0x0b, 'Single', { bits: 6, ...singles, help: 'A single of the multi\'s own memory: internal for an internal multi, the card\'s for a card multi' }),
      M('ch', 0x2b, 'RCV CH', { bits: 4, options: numbers(16) }),
      M('poly', 0x23, 'Poly', { bits: 4, options: POLY, generator: false, dynamic: (d) => { const own = d[0x23 + n] & 15, room = 8 - fixedNotes(d) + Math.max(0, own - 1); return { options: POLY.filter(([v]) => v <= 1 + Math.max(0, room) || v === own) }; }, help: 'Notes kept for the section. 0: silent. VR: it shares what the others leave. The numbers of all sections add up to 8 at most, so the list holds what is left' }),
      M('lo', 0x13, 'Zone lo', { bits: 7, options: ZONE_KEYS }),
      M('hi', 0x1b, 'Zone hi', { bits: 7, options: ZONE_KEYS }),
      M('vel', 0x2b, 'Vel sw', { shift: 4, bits: 2, options: list(['ALL', 'SOFT', 'LOUD']), help: 'SOFT plays at velocity 1 to 63, LOUD from 64' }),
      ...(rack ? [] : [M('mode', 0x23, 'Mode', { options: list(['KYBD', 'MIDI', 'MIX']), bits: 2, help: 'What plays the section: the K1\'s keyboard, MIDI, or both. The K1m and K1r have no keyboard and ignore it',
        get: (d) => (d[0x2b + n] >> 5 & 2) | (d[0x23 + n] >> 6 & 1), set: (d, v) => { d[0x23 + n] = (d[0x23 + n] & 0x3f) | (v & 1) << 6; d[0x2b + n] = (d[0x2b + n] & 0x3f) | (v >> 1) << 6; } })]),
      M('level', 0x43, 'Level', amount),
      M('trans', 0x33, 'Trans', { bits: 6, options: Array.from({ length: 49 }, (_, v) => [v, semitones(v)]), help: 'Semitones' }),
      M('tune', 0x3b, 'Tune', plusMinus),
      M('out', 0x23, 'Output', { shift: 4, bits: 2, options: list(outputs) }),
    );
  }
  return out;
}

const nameBox = (object) => ({
  length: 10, get: (d) => nameOf(d),
  set: (d, t) => { const s = String(t).padEnd(10).slice(0, 10); for (let i = 0; i < 10; i++) d[i] = s.charCodeAt(i) & 0x7f; return d; },
  chars: charRange(32, 126), help: 'Ten characters: letters, digits, space and signs',
  ...(object === 'single' ? { send: (d, ctx, before) => Array.from({ length: 10 }, (_, i) => i).filter((i) => !before || before[i] !== d[i]).map((i) => param(4 + i, d[i], 0, ctx)) } : {}),
});

// ------------------------------------------------------------------ demo mode: a unit in memory, answering as its OS does
export function simulator() {
  const params = singleParams();
  const LIMITS = new Map(params.filter((p) => p.num).map((p) => [`${p.num}/${p.sel}`, p]));
  const demo = [['Voice Ahh ', [232, 237, 13, 13], 1], ['Digi Bell ', [122, 65, 3, 9], 1], ['Slap Bass ', [107, 218, 0, 0], 0], ['Pan Flute ', [230, 236, 0, 0], 0], ['Synth Brss', [20, 21, 80, 81], 1], ['Pipe Organ', [138, 139, 182, 0], 1]];
  const single = (i) => {
    const d = initSingle();
    const x = demo[i];
    if (x) { for (let k = 0; k < 10; k++) d[k] = x[0].charCodeAt(k); x[1].forEach((w, s) => { d[FLAGS + s] = (d[FLAGS + s] & 0x7e) | (w >> 7); d[WAVE + s] = w & 127; }); d[AM] = x[2] << 2; d[MUTE] = x[2] ? 0 : 12; d[0x0a] = 98; }
    return d;
  };
  const st = { mem: { single: Array.from({ length: 64 }, (_, i) => single(i)), multi: Array.from({ length: 32 }, () => initMulti()) }, channel: 0, multi: false, slot: 0, protect: false, edit: { single: single(0), multi: initMulti() } };
  const reply = (fn, ...b) => [[0xf0, 0x40, st.channel, fn, 0x00, 0x03, ...b, 0xf7]];
  return {
    state: st,
    handle(raw) {
      const b = Array.from(raw);
      if ((b[0] & 0xf0) === 0xc0 && (b[0] & 15) === st.channel) {
        st.multi = b[1] > 63; st.slot = b[1] & (st.multi ? 31 : 63);
        const o = st.multi ? 'multi' : 'single';
        st.edit[o] = st.multi && !playable(st.mem.multi[st.slot]) ? initMulti() : Uint8Array.from(st.mem[o][st.slot]);
        return [];
      }
      if (!isK1(b) || b[2] !== st.channel) return null;
      const [fn, s1, s2] = [b[3], b[6], b[7]];
      if (fn === 0x60) return reply(0x61);
      if (fn === 0x00 || fn === 0x01) {
        if (s1 || s2 > 0x5f || (fn === 1 && s2 & 0x1f)) return []; // no card in the demo: the display says so, nothing is sent
        const o = s2 & 0x40 ? 'multi' : 'single', at = s2 & 0x3f;
        return reply(0x20 + fn, s1, s2, ...st.mem[o].slice(at, at + (fn ? BLOCK : 1)).flatMap(body));
      }
      if (fn === 0x20 || fn === 0x21) {
        const got = decode(b);
        if (s1 === 1) return reply(0x43);
        if (st.protect) return reply(0x42);
        if (!got) return reply(0x41);
        for (const x of got) st.mem[x.object][x.slot] = Uint8Array.from(x.data);
        return reply(0x40);
      }
      if (fn === 0x10 && !st.multi && s2 < 8) {
        const d = st.edit.single, v = (s2 & 1) << 7 | b[8];
        if (s1 >= 4 && s1 < 14) { d[s1 - 4] = Math.max(32, Math.min(127, v)); return []; }
        const p = LIMITS.get(`${s1}/${s1 >= 0x1c && s1 !== 0x24 && s1 !== 0x25 ? s2 >> 1 : 0}`);
        if (!p) return [];
        const all = p.options?.map(([x]) => x), top = all ? Math.max(...all) : p.max, low = all ? 0 : p.min;
        const to = Math.max(low, Math.min(top, v)), shift = p.shift || 0, mask = p.bits ? (1 << p.bits) - 1 : 127;
        if (p.set) p.set(d, to);
        else {
          const was = d[p.offset] >> shift & mask;
          d[p.offset] = (d[p.offset] & ~(mask << shift)) | to << shift;
          if (p.am && was !== to && (was === 2 || to === 2)) for (let i = 0x19; i < 0x57; i += 4) [d[i], d[i + 1]] = [d[i + 1], d[i]];
        }
        return [];
      }
      return [];
    },
  };
}

// ------------------------------------------------------------------ the definition
/** Time the unit needs after a message before the next one (measured in the emulator, check_k1.mjs). */
export function gapAfter(b) {
  if ((b[0] & 0xf0) === 0xc0) return 100;
  if (!isK1(b)) return 0;
  if (b[3] === 0x10) return 30; // a second change of the same source before the first is done replaces it: up to 28 ms
  return b[3] === 0x21 ? 100 : b[3] === 0x20 ? 40 : 0; // a program change within 10 ms of a dump plays the old sound
}

/** model: 'K1' (also K1m and K1r) or 'K1rII'; outputs: a multi section's; drums: the K1rII's own drum section. */
export function kawaiK1({ id, model, outputs, drums = false }) {
  const state = { multiCard: 0, slot: 0, known: false }; // slot: the single last chosen from here; known: no REV is live in it
  const P = { single: singleParams(), multi: multiParams(outputs, drums, state) };
  const TR = k1Translator({ id, P, init: { single: initSingle, multi: initMulti }, slotText });
  const INIT = { single: initSingle, multi: initMulti };

  const receive = (raw) => { // the answer to a Store that went wrong
    const s = statusOf(raw);
    if (s && s !== 0x40) toast(`The ${model} ${STATUS_TEXT[s]}`, 'warn', 7000);
    return null;
  };
  /** Ask for a dump; without a reply for the card, say what the unit shows. */
  async function ask(api, bytes, take, card) {
    try {
      return await api.request(bytes, (raw) => { const d = decode(raw); return !!d && take(d); }, (raw) => decode(raw));
    } catch (err) {
      if (card && !err.cancelled) throw new Error(`No reply for the card: look at the ${model}'s display (NO CARD, ID ERROR).`);
      throw err;
    }
  }
  // the program change puts the unit in SINGLE mode and closes its DUMP page
  const sendSingle = (d, ctx) => { state.known = true; return [select('single', state.slot, ctx), ...loadSingle(d, ctx)]; };
  const chosen = (d, i, ctx) => { state.slot = i; state.known = true; return [select('single', i, ctx), ...settle(d, ctx)]; };
  const slots = (object, label) => ({
    label, banks: [[0, 'Internal'], [1, 'Card']], count: COUNTS[object], slotLabel: slotText, autoNames: [0], name: nameOf,
    scanBank: async (api, card, onName) => {
      for (let from = 0; from < COUNTS[object]; from += BLOCK) {
        const all = await ask(api, requestBlock(object, card, from, api.ctx), (d) => d.length === BLOCK && d[0].object === object && d[0].slot === from, card);
        for (const x of all) onName(x.slot, nameOf(x.data));
      }
    },
    fetch: async (api, card, i) => {
      const d = (await ask(api, requestSound(object, card, i, api.ctx), (x) => x.length === 1 && x[0].object === object && x[0].slot === i, card))[0].data;
      if (object === 'multi') state.multiCard = card ? 1 : 0;
      // a program change picks from the side the unit is on, so a card's single is played with parameter messages
      if (object === 'single') api.send(card ? sendSingle(d, api.ctx) : chosen(d, i, api.ctx));
      else if (!card) api.send([select(object, i, api.ctx)]);
      return d;
    },
    recall: (_card, i, ctx) => { if (object === 'single') { state.slot = i; state.known = false; } return select(object, i, ctx); },
    // the program change loads the stored sound again, so that all of it is heard
    store: (card, i, ctx, d) => [sound(object, d, { card, slot: i }, ctx), ...(card ? [] : object === 'single' ? chosen(d, i, ctx) : [select(object, i, ctx)])],
    ...(object === 'multi' ? { storeQuestion: (card, i, _ctx, d) => (playable(d) ? null : `The Poly numbers add up to ${fixedNotes(d)}, and the ${model} plays at most 8: it would store this multi but play INIT instead. Store it into ${slotText(card, i)} all the same?`) } : {}),
    note: object === 'single'
      ? `Edit reads the single and selects it on the ${model} (RCV PGM on NORM). What is being edited there is lost unless stored.`
      : `Edit reads the multi and selects it on the ${model} (RCV PGM on NORM).`,
  });
  const common = (object, file) => ({
    size: SIZES[object], params: P[object], init: INIT[object], name: nameOf, cols: 3, receive,
    match: (raw) => { const d = decode(raw); return d?.length === 1 && d[0].object === object; },
    decode: (raw) => decode(raw)[0].data,
    toSyx: (d, ctx) => sound(object, d, { slot: file }, ctx), // a file always names a slot of the memory: the last one
    fromSyx: (msgs) => { for (const m of msgs) { const x = decode(m)?.find((y) => y.object === object); if (x) return x.data; } return null; },
    nameField: nameBox(object),
    setName: (d, name) => nameBox(object).set(d, String(name ?? '')),
  });
  const itemLabel = (x) => `${x.object === 'single' ? 'Single' : 'Multi'} ${slotText(x.card, x.slot)}`;
  const step = (label, object, card, from, extra) => ({
    label, bytes: (ctx) => requestBlock(object, card, from, ctx),
    accept: (raw) => { const d = decode(raw); return d?.length === BLOCK && d[0].object === object && d[0].card === card && d[0].slot === from; },
    expect: 1, gap: 100, timeout: 4000, seconds: 1.2, ...extra,
  });
  const steps = (card, extra) => { const c = card ? ' of the card' : ''; const [I, i] = card ? ['E', 'e'] : ['I', 'i']; return [
    step(`Singles ${I}A-1 to ${I}D-8${c}`, 'single', card, 0, extra), step(`Singles ${i}A-1 to ${i}D-8${c}`, 'single', card, 32, extra), step(`32 multis${c}`, 'multi', card, 0, extra)]; };

  return {
    coverage: `Edits the ${model}'s singles and multis, internal and card memory. Changes to a single are heard at once, a multi after Store.${drums ? ' Not covered: the drum section (no MIDI messages; set it on the unit).' : ' For the K1, K1m and K1r.'} Checked with its own OS in an emulator, not on hardware.`,
    sysex: { manufacturer: [0x40], deviceIdDefault: 0 },
    unitSetup: [
      { name: 'RCV EXCL', value: 'ON', where: 'SYSTEM, select RCV with +YES / -NO, then SYSTEM until RCV EXCL', need: 'everything this editor reads and sends.', required: true },
      { name: 'RCV CH', value: 'the device ID set here, plus 1', where: 'SYSTEM, select RCV with +YES / -NO, then SYSTEM until RCV CH', need: 'everything this editor reads and sends.', required: true, more: `The ${model} takes SysEx only on its receive channel. Device ID 0 is channel 1.` },
      { name: 'RCV PGM', value: 'NORM', where: 'SYSTEM, select RCV with +YES / -NO, then SYSTEM until RCV PGM', need: 'selecting singles and multis from here.' },
      { name: 'INT PROTECT', value: 'OFF', where: 'SYSTEM until INT PROTECT, then -NO', need: 'Store, and sending banks to the memory.' },
      { name: 'Memory side', value: 'internal', where: 'The display shows I or i before the sound\'s number, not E or e', need: 'selecting internal sounds from here.', more: `A program change picks a sound of the side the ${model} is on, internal or card.` },
    ],
    // DIN MIDI only
    minGap: 5,
    gapAfter,
    // nothing reads the sound being edited (a dump is always the memory's), so no page has Get from device and the speed
    // test only reads
    speedTest: { read: { probe: { label: 'single request', bytes: (ctx) => requestSound('single', 0, 0, ctx), match: (raw) => decode(raw)?.[0].object === 'single' } } },
    deviceIds: ['kawai-k1', 'kawai-k1r2'],
    recognise: (raw) => decode(raw) !== null,
    isOwn: isK1,
    isRequest: (raw) => isK1(raw) && (raw[3] <= 0x01 || raw[3] === 0x60),
    simulate: () => simulator(),
    describe: (raw) => {
      if (!isK1(raw)) return null;
      const d = decode(raw);
      if (d) return d.length === 1 ? `${model} ${itemLabel(d[0]).toLowerCase().replace(/ \S+$/, '')} ${slotText(d[0].card, d[0].slot)} "${nameOf(d[0].data)}"` : `${model} 32 ${d[0].object}s from ${slotText(d[0].card, d[0].slot)}`;
      const s = statusOf(raw);
      if (s) return `${model}: ${{ 0x40: 'done', 0x41: 'error', 0x42: 'memory protected', 0x43: 'no card' }[s]}`;
      return { 0x00: `${model} sound request`, 0x01: `${model} block request`, 0x10: `${model} parameter ${raw[6]}`, 0x60: `${model} ID request`, 0x61: `${model} ID` }[raw[3]] || `${model} message ${raw[3].toString(16)}`;
    },
    libraryItems: (msgs, ctx) => msgs.flatMap((m, i) => {
      const d = decode(m);
      if (!d) return [{ key: String(i), label: `Message ${i + 1}`, name: '', msgs: [m] }];
      return d.map((x, k) => ({ key: `${i}:${k}`, label: itemLabel(x), name: nameOf(x.data), object: x.object, data: x.data, msgs: [sound(x.object, x.data, x, ctx)] }));
    }),
    sendQuestion: (msgs) => { // every dump goes to the memory
      const hit = new Set();
      for (const m of msgs) { const d = decode(m); if (d) hit.add(d.length === 1 ? itemLabel(d[0]).replace(/^./, (c) => c.toLowerCase()) : `${d[0].object}s ${slotText(d[0].card, d[0].slot)} to ${slotText(d[0].card, d[0].slot + 31)}`); }
      const all = [...hit];
      return all.length ? { title: `Overwrite the ${model}'s memory`, text: `This replaces ${all.length > 6 ? `${all.slice(0, 5).join(', ')} and ${all.length - 5} more` : all.join(', ')} in the ${model}.`, ok: 'Replace' } : null;
    },
    fullDump: [...steps(0), ...steps(1, { group: 'Card', optional: true, silentOk: true })],
    requests: [
      { label: 'Singles IA-1 to ID-8', bytes: (ctx) => requestBlock('single', 0, 0, ctx) },
      { label: 'Singles iA-1 to iD-8', bytes: (ctx) => requestBlock('single', 0, 32, ctx) },
      { label: '32 multis', bytes: (ctx) => requestBlock('multi', 0, 0, ctx) },
      { label: 'Machine ID', bytes: machineId },
    ],
    objects: [
      {
        key: 'single', page: 'Single', icon: '◆', label: 'Single', ...common('single', 63),
        sections: [{ key: 'common', label: 'Common' }, ...[1, 2, 3, 4].map((s) => ({ key: `s${s}`, label: `Source ${s}` }))],
        sendParam: (p, v, d, ctx) => {
          if (p.stored) return [];
          if (p.am && !state.known) return sendSingle(d, ctx); // it may hold a REV
          const out = [param(p.num, p.am ? amLive(v) : v, p.sel, ctx)];
          if (p.num === 0x1f) out.push(param(0x1d, v ? Math.max(60, Math.min(108, d[COARSE + p.sel])) : d[COARSE + p.sel], p.sel, ctx)); // (as the page shows it: Key track's after)
          return out;
        },
        sendAll: { label: `Send to ${model}`, title: `Play it on the ${model}, all but the source switches (about 3 seconds); nothing is stored`, build: sendSingle },
        note: `Select a single below to edit it: the ${model} cannot send the sound being edited. Changes are heard at once while it is in SINGLE mode; Store keeps them.`,
        actions: [{ label: 'Init', title: `The ${model}'s own INIT single, into the editor and the sound being played`, run: async (api) => { const d = initSingle(); api.setData(d); api.send(sendSingle(d, api.ctx)); } }],
        slots: slots('single', 'Singles'),
        toCommon: TR.singleToCommon, fromCommon: TR.singleFromCommon,
      },
      {
        key: 'multi', page: 'Multi', icon: '▤', label: 'Multi', ...common('multi', 31), notLive: true, namesFrom: ['single'],
        sections: [{ key: 'common', label: 'Common' }, ...Array.from({ length: 8 }, (_, n) => ({ key: `p${n + 1}`, label: `Section ${n + 1}` }))],
        multi: {
          page: 'MIDI channels', label: 'Sections', count: 8, section: (n) => `p${n + 1}`, partLabel: (n) => `Section ${n + 1}`,
          on: (n, d) => (d[0x23 + n] & 15) !== 1,
          columns: [
            { label: 'Single', params: ['Single'], role: 'patch' },
            { label: 'RCV CH', params: ['RCV CH'], role: 'channel' },
            { label: 'Poly', params: ['Poly'] },
            ...(drums ? [] : [{ label: 'Mode', params: ['Mode'] }]),
            { label: 'Level', params: ['Level'] },
            { label: 'Zone', params: ['Zone lo', 'Zone hi'] },
            { label: 'Vel sw', params: ['Vel sw'] },
            { label: 'Trans', params: ['Trans'] },
            { label: 'Tune', params: ['Tune'] },
            { label: 'Output', params: ['Output'] },
          ],
          note: `Each section plays its single on its own channel; a section with Poly 0 is silent. Changes are heard after Store on the Multi page.${drums ? ' The drum section has its own channel, set on the unit.' : ''}`,
        },
        note: `Changes are heard after Store: the ${model} takes a multi only into its memory. Store also selects it.`,
        actions: [{ label: 'Init', title: `The ${model}'s own INIT multi, into the editor`, run: async (api) => { api.setData(initMulti()); } }],
        slots: slots('multi', 'Multis'),
        toCommon: TR.multiToCommon, fromCommon: TR.multiFromCommon,
      },
    ],
  };
}
