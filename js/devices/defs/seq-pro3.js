// Sequential Pro 3 (2020): a mono / paraphonic hybrid synth: two analog VCOs and a digital wavetable oscillator (32
// factory and 32 user wavetables), three switchable analog filters (a 4-pole OTA low-pass, a ladder, a state variable),
// feedback, distortion, four envelopes, three LFOs, a 32-slot mod matrix, two digital effects, an arpeggiator and a
// 16-track step sequencer (four 16-step sequences A-D, chained up to 64 steps); 512 user and 512 factory programs
// (banks U1-U4, F1-F4 of 128), 64 alternative tunings. Everything here comes from its own Main OS 1.2.1.0 (an ADSP-SC57x:
// the ARM Cortex-A5 program is readable; re/sequential/pro3) through the generated seq-pro3-data.js
// (tools/sequential/pro3_extract.mjs): each parameter's NRPN (= its number), range, default and the texts the Pro 3 shows;
// labels from the OS and the User's Guide 1.2. docs/devices/seq-pro3.md.
//
// SysEx (F0 01 31 ...): 05 bank program request (bank 0-7: 0-3 user, 4-7 factory; program 0-127), 06 edit buffer
// request, 0E globals request, 4E bank program (writes the edit buffer there and selects it); 02 bank program <4688
// packed> a program (written to the flash as it comes), 03 <4688> the edit buffer, 0F the globals (53 bytes packed,
// sent only); 5D the play lists request, 5C <320> the play lists (taken whole only from a second 5C: below), 6A
// wavetables (taken, never sent); F0 7E <id> 08 01 a MIDI Tuning Standard bulk dump into alternative tuning 1-64 (taken,
// never sent; taken whole only from a second identical dump: below).
// Parameter changes: NRPN, program 0-4091 (NRPN = parameter; 444 is the OS's "no parameter" and is ignored), globals
// 4096-4140; the value is taken at CC 38 with the MSB of the last CC 6 (send CC 6 first: the usual order).
//
// What the OS does with a program (run in unicorn: tools/sequential/pro3_emu.py, check_pro3.mjs): the dump bytes go into
// the edit buffer's words one each (4093 parameters; the last three of the 4096 bytes are dropped), the 16-bit values
// are put together (3-5 + 6-8 << 8, 52 + 53 << 8, 200-231 + 232-263 << 8, and, when the format byte 320 is not 0, the
// steps of the tracks 4-16 whose destination takes a 16-bit value + the byte 512 above: 0x8840BFC0), the format is
// upgraded (0x8840C7D4: 320 = 0-4 -> 5), then every value over its maximum becomes its default, a BPM under 30 too, a
// track length of 0 too, an FX 1 type over 8 too (0x884257C4). Dumps split the 16-bit values again (0x8840BB1C).
// The editor does the same with what it reads.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { DSI, packMS, unpackMS, nrpn, isIdentityRequest } from './dsi-common.js';
import { programList } from '../generic/program-list.js';
import { noteName, parseNote } from '../../core/ui/stepgrid.js';
import { LISTS, PROGRAM, TRACKS, TRACK_DEST, GLOBALS as GLOBAL_ROWS, TUNING_NAMES, NAME_DEFAULT, SOUND_DEFAULTS, SOUND_MAX, SEQ_DEFAULTS, SEQ_MAX } from './seq-pro3-data.js';
import { TUNING_SIZE, TUNING_PARAMS as OB6_TUNING_PARAMS, TUNING_LAYOUT, TUNING_PRESETS, tuningInit, isTuning, decodeTuning, tuningName, setTuningName,
  tuningMessages, takeTuning, tuningItem, tuningToCommon as ob6TuningToCommon, tuningFromCommon as ob6TuningFromCommon } from './oberheim-ob6-tuning.js';
import { pro3Wavetables } from './seq-pro3-wavetable.js';
import { dsiSysex, dsiCable, dsiParam, dsiControl } from './unit-setup-common.js';

export const ID = 0x31;
/** The parameters a program holds (the edit buffer's 4093 words; the flash and the dumps carry them one byte each). */
export const PROGRAM_SIZE = 4093;
const DUMP_BYTES = 4102; // 4096 bytes in 586 packed groups (the last one padded)
const PACKED = 4688;
const NAME_AT = 321;
const NAME_LENGTH = 20;
const FORMAT = 320;
const BPM = 298;
const FX1_TYPE = 71;
const SEQ_AT = 445;
const SEQ_SIZE = 912;
const SEQS = 4;
const TRACK_COUNT = 16;
const STEPS = 16;
export const SEQ_NAMES = ['A', 'B', 'C', 'D'];
const DEFAULT = [...SOUND_DEFAULTS, ...SEQ_DEFAULTS];
const MAX = [...SOUND_MAX, ...SEQ_MAX];
const BANKS = Array.from({ length: 8 }, (_, b) => [b, `${b < 4 ? 'U' : 'F'}${(b % 4) + 1}`]);
export const progLabel = (b, i) => `${b < 4 ? 'U' : 'F'}${(b % 4) + 1} P${i + 1}`;
const ch = (ctx) => ctx?.channel ?? 0;

// ------------------------------------------------------------------ the sequences: where each block sits (0x88426DCC ...)
/** A sequence's parameter at an offset: seq 0-3 (A-D). */
const seqP = (s, o) => SEQ_AT + SEQ_SIZE * s + o;
export const lengthAt = (s, t) => seqP(s, t); // steps the track plays in this sequence, 1-16
export const restAt = (s, t, st) => seqP(s, (st < 8 ? 16 : 32) + t); // bit st & 7: a rest
export const tieAt = (s, t, st) => seqP(s, (st < 8 ? 48 : 64) + t); // bit st & 7: held into the next step (0x88428BE8 / 0x88428CE0)
// read by no part of the Main OS: no accessor computes their address, the track / sequence copies (0x88427D4C /
// 0x88427A48) and the track clear (0x88428AA0) leave them out, the player reads none (check_pro3.mjs part 8), the
// sequence bytes (445 on) never go to the SHARC+ (0x8842602C: under 444 only)
export const spareBitsAt = (s, t, st) => seqP(s, (st < 8 ? 80 : 96) + t);
export const ratchetAt = (s, t, st) => seqP(s, (t < 2 ? 112 : 128) + st); // tracks 1-4: a 3-bit count, low / high nibble
export const valueAt = (s, t, st) => seqP(s, 144 + 16 * t + st); // the note (+ 127) or the value (low byte)
export const velocityAt = (s, t, st) => seqP(s, 400 + 16 * t + st); // note tracks: velocity + 127; program tracks: the program
export const durationAt = (s, t, st) => seqP(s, 656 + 16 * t + st); // note tracks: duration; 16-bit tracks: the high byte
const bit = (st) => 1 << (st & 7);
// the track kinds by destination (358 + track; 0x88428E42 ...)
const dest = (w, t) => w[358 + t];
const isTrigDest = (d) => d >= 104 && d < 108;
const isMidiNoteDest = (d) => (d >= 108 && d < 140) || (d >= 172 && d < 188);
const isCcDest = (d) => (d >= 140 && d < 172) || (d >= 188 && d < 204);
/** Tracks 2-3 are note tracks when Para Seq (428) and Paraphonic (64) are on; track 1 always (0x88428E42). */
export const isNoteTrack = (w, t) => t === 0 || (t < 3 && w[428] && w[64]) || isMidiNoteDest(dest(w, t));
/** Tracks 4-16 whose steps hold 16-bit values (0x88425880): Off, a sound parameter or a CV out. */
export const isWideTrack = (w, t) => t > 2 && !isTrigDest(dest(w, t)) && !isMidiNoteDest(dest(w, t)) && !isCcDest(dest(w, t));

// ------------------------------------------------------------------ what the sequencer plays (its player 0x884292F4)
/** Clock ticks a step lasts for each Clock Divide (351; 0x88447B1C: 96 ticks a quarter note). */
export const STEP_TICKS = [192, 96, 48, 32, 24, 16, 12, 6];
const restOf = (d, s, t, st) => !!(d[restAt(s, t, st)] & bit(st));
const tieOf = (d, s, t, st) => !!(d[tieAt(s, t, st)] & bit(st)); // the step is held into the next one
/** A step's ratchet count as the player reads it (0x88427354): tracks 1-4 their own nibble, the tracks after them
 *  track 4's (the high nibble of +128); 8-15 read as 0. */
export function ratchetOf(d, s, t, st) {
  const v = (d[ratchetAt(s, Math.min(t, 3), st)] >> ((t & ~2) === 0 ? 0 : 4)) & 15;
  return v > 7 ? 0 : v;
}
/** The sequence the Single seq mode plays: the last lit of the buttons A-D (0x88428188), else A. */
export const playedSequence = (d) => [3, 2, 1].find((s) => d[431 + s]) ?? 0;
/**
 * What the player schedules, step by step, for `count` steps of every track in the Single seq mode, forward, without
 * swing (as 0x884292F4 does once a clock tick, from the start 0x88417AE0): a step held on from the one before
 * schedules nothing; otherwise every track gets a value event {kind 'value', track, a, b, start, end, length} (a: the
 * step's value; b: the next step's; length: the ticks of the step and the steps tied to it; a rest or a muted track
 * 511 for both, a trigger track nothing), and a note track's step a note {kind 'note', track, note, next, velocity,
 * start, end, length} for each ratchet (the note's length: the held ticks x duration / 255, or a ratchet's share
 * halved; at least 2). Notes need Note Trig/Step on (or a MIDI note destination); a rest or a mute plays none.
 */
export function sequencerSteps(d, count) {
  const s = playedSequence(d);
  const tps = STEP_TICKS[d[351]] ?? 24;
  const val = (t, st) => (isWideTrack(d, t) ? d[valueAt(s, t, st)] | (d[durationAt(s, t, st)] << 8) : d[valueAt(s, t, st)]);
  const note = (t, st) => { const v = d[valueAt(s, t, st)]; return v > 126 ? v - 127 : 0; };
  const out = [];
  for (let t = 0; t < TRACK_COUNT; t++) {
    const len = d[lengthAt(s, t)] || 1;
    const start = (st) => { while (st > 0 && tieOf(d, s, t, st - 1)) st--; return st; }; // 0x88428BE8
    const end = (st) => { while (st < len - 1 && tieOf(d, s, t, st)) st++; return st; }; // 0x88428CE0
    const muted = !!(d[374 + t] & 2);
    const noteTrack = isNoteTrack(d, t) && !(t === 2 && d[29]);
    for (let n = 0; n < count; n++) {
      const st = n % len, tick = n * tps, next = (st + 1) % len;
      if (start(st) !== st || (isNoteTrack(d, t) && restOf(d, s, t, st))) continue;
      const held = tps * (end(st) - st + 1);
      const r = ratchetOf(d, s, t, st);
      const length = Math.floor(r ? held / ((r + 1) * 2) : (held * d[durationAt(s, t, st)]) / 255) || 2;
      const ev = (a, b) => out.push({ kind: 'value', track: t, a, b, start: tick, end: tick + held, length: held });
      if (!noteTrack) {
        if (isTrigDest(dest(d, t))) { if (!muted && !restOf(d, s, t, st)) ev(val(t, st), val(t, st)); }
        else if (!muted && !restOf(d, s, t, st)) ev(val(t, start(st)), val(t, start(next)));
        else ev(511, 511);
        continue;
      }
      if (muted || !(isMidiNoteDest(dest(d, t)) || (d[358] && d[426]))) continue;
      const a = note(t, st), b = note(t, start(next));
      ev(a, b);
      const vk = d[velocityAt(s, t, st)], vel = vk > 127 ? vk - 127 : 1;
      const share = Math.floor(held / (r + 1));
      for (let k = 0; k <= r; k++) out.push({ kind: 'note', track: t, note: a, next: b, velocity: vel, start: tick + k * share, end: (tick + k * share + length) % 0x1800, length });
    }
  }
  return out;
}

// ------------------------------------------------------------------ the 16-bit values
/** The fixed 16-bit values: the low byte's parameter -> its high byte's. */
export const HIGH = { 3: 6, 4: 7, 5: 8, 52: 53, ...Object.fromEntries(Array.from({ length: 32 }, (_, k) => [200 + k, 232 + k])) };
/** The wide tracks' steps: value parameter -> high byte parameter, for the program's current destinations. */
function wideSteps(w) {
  const out = [];
  for (let t = 3; t < TRACK_COUNT; t++) if (isWideTrack(w, t)) for (let s = 0; s < SEQS; s++) for (let st = 0; st < STEPS; st++) out.push([valueAt(s, t, st), durationAt(s, t, st)]);
  return out;
}

// ------------------------------------------------------------------ what the OS does to a program it takes
/** The words from a dump's bytes: one each, the 16-bit values put together (0x8840BFC0; the tracks only for format > 0). */
export function toWords(d) {
  const w = Array.from({ length: PROGRAM_SIZE }, (_, p) => d[p] ?? 0);
  for (const [lo, hi] of Object.entries(HIGH)) w[lo] |= w[hi] << 8;
  if (w[FORMAT]) for (const [lo, hi] of wideSteps(w)) w[lo] |= w[hi] << 8;
  return w;
}
/** The format upgrade 0x8840C7D4 (format 320: 0-4 -> 5). */
export function upgradeWords(w) {
  const v = w[FORMAT];
  if (v === 0) for (let s = 0; s < SEQS; s++) for (let p = seqP(s, 192); p < seqP(s, 399); p++) w[p] += 0x180; // tracks 4-16's values (the last step left out, as the OS does)
  if (v <= 1) for (let s = 0; s < SEQS; s++) for (let p = seqP(s, 400); p < seqP(s, 448); p++) if (w[p]) w[p] -= 1; // tracks 1-3's velocities
  if (v <= 2) { w[435] = 0; w[436] = 1; w[437] = 2; w[438] = 3; w[439] = 15; }
  if (v <= 4) for (let p = 304; p <= 307; p++) w[p] = 0;
  w[358] = 204; w[359] = 205; w[360] = 206; w[FORMAT] = 5;
  return w;
}
// the track lengths (390-405, each sequence's first 16): looked up in a set (clampWords asks for all 4093 parameters)
const MIN_ONE = new Set([...Array.from({ length: 16 }, (_, i) => 390 + i), ...Array.from({ length: SEQS * 16 }, (_, i) => seqP(i >> 4, i & 15))]);
const minOne = (p) => MIN_ONE.has(p);
/** The setter's clamp 0x8842576C: over the maximum -> the maximum (FX 1 type 9 -> 8), a BPM under 30 -> 30, a length 0 -> 1. */
export function clampValue(p, v) {
  if (v < MAX[p]) { if (p === BPM) return Math.max(30, v); }
  else { if (p !== FX1_TYPE) return MAX[p]; if (v > 8) return 8; }
  return minOne(p) && v === 0 ? 1 : v;
}
/** The load's check 0x884257C4: a value the clamp would change becomes its default. */
export function clampWords(w) {
  for (let p = 0; p < PROGRAM_SIZE; p++) if (clampValue(p, w[p]) !== w[p]) w[p] = DEFAULT[p];
  return w;
}
/** Bytes as a dump carries them: the 16-bit values split again (0x8840BB1C), the low bytes. */
export function toBytes(w) {
  const d = new Uint8Array(PROGRAM_SIZE);
  for (let p = 0; p < PROGRAM_SIZE; p++) d[p] = w[p] & 0xff;
  for (const [lo, hi] of Object.entries(HIGH)) d[hi] = (w[lo] >> 8) & 0xff;
  for (const [lo, hi] of wideSteps(w)) d[hi] = (w[lo] >> 8) & 0xff;
  return d;
}
/** What the OS sets once a program is in: the morph amount (the morph controller's live position) back to 0 (0x8840C51A
 *  and the 03 path), and in the Single seq mode one sequence button A-D at most: the first one lit, the others cleared. */
export function settleWords(w) {
  w[308] = 0;
  if (w[430] === 0) { let lit = false; for (let p = 431; p <= 434; p++) { if (w[p] && !lit) lit = true; else w[p] = 0; } }
  return w;
}
/** A received program (03, or a stored one loaded): put together, upgraded, clamped, settled, split as the OS sends it. */
export const loadProgram = (d) => toBytes(settleWords(clampWords(upgradeWords(toWords(d)))));
export const wordOf = (d, p) => (HIGH[p] != null ? d[p] | (d[HIGH[p]] << 8) : d[p]);
export function setWord(d, p, v) { d[p] = v & 0xff; if (HIGH[p] != null) d[HIGH[p]] = (v >> 8) & 0xff; return d; }

// ------------------------------------------------------------------ what the OS's setter changes besides the value
// (0x884260F4 and 0x88425D38, run against the editor by check_pro3.mjs)
/** A sequence button A-D (431-434): the last lit one stays lit; in the Single seq mode lighting one clears the others. */
export function setSequenceButton(d, p, v) {
  const others = [431, 432, 433, 434].filter((q) => q !== p);
  if (!v && !others.some((q) => d[q])) return d;
  d[p] = v ? 1 : 0;
  if (v && d[430] === 0) for (const q of others) d[q] = 0;
  return d;
}

// ------------------------------------------------------------------ parameters
const HELP = {
  'Osc 1/Octave': 'In octaves.', 'Osc 1/Fine': 'Up to 7 semitones down or up, in cents.', 'Osc 3/Shape': 'Off, the four waves, or one of the 64 wavetables (1-32 factory, 33-64 your own). The Pro 3 shows each wavetable\'s name.',
  'Osc 3/Shape Mod': 'With a wavetable: which of its 16 waves; with Super Saw: the detune.', 'Osc 3/Low Freq': 'Osc 3 runs as an LFO.',
  'Filter/Type': 'Which of the three analog filters the voice goes through.', 'Paraphonic/Paraphonic': 'Plays up to three notes, one per oscillator.',
  'Misc/Scale': 'An alternative tuning for this program, or the global one.', 'Morph/Source': 'The controller that morphs this program into the morph target.',
  'FX 1/Type': 'FX 1 cannot use Super Plate (the Pro 3 changes it to the default).',
  'Sequencer/Sequences On': 'Which of the sequences A-D play in the chain.',
};
const sectionOf = (g) => (/^(Osc|Mixer|Glide|Pitch|Paraphonic|Ext In)/.test(g) ? 'osc' : /^(Filter|Feedback|Distortion|VCA|Aux Env)/.test(g) ? 'filter'
  : /^(LFO|Mod)/.test(g) ? 'mod' : /^(FX|Misc|Morph)/.test(g) ? 'fx' : /^(Track|Sequencer)/.test(g) ? 'seq' : 'perf');
const signed = (k) => (v) => (v > k ? `+${v - k}` : String(v - k));
const parseSigned = (k, max) => (t) => { const m = /^\s*([+-]?\d+)/.exec(String(t)); return m ? Math.max(0, Math.min(max, k + Number(m[1]))) : null; };
const groupOf = (g) => (/^Mod \d+$/.test(g) ? 'Mod Matrix' : g);
const labelOf = (g, l) => (/^Mod \d+$/.test(g) ? `${g.slice(4)} ${l}` : l);
export const MAIN_PARAMS = PROGRAM.filter((r) => r[6] !== 'k').map((row) => {
  const [byte, n, label, group, , max, kind, extra] = row;
  const p = { key: `p${byte}`, label: labelOf(group, label), group: groupOf(group), offset: byte, size: 1, number: byte, nrpn: n, section: sectionOf(group) };
  const help = HELP[`${group}/${label}`] || (/^Osc \d$/.test(group) && HELP[`Osc 1/${label}`]);
  if (help) p.help = help;
  const send = (v, ctx) => nrpn(ch(ctx), n, v);
  if (HIGH[byte] != null) {
    return { ...p, min: 0, max, control: 'knob', format: kind === 'o' ? signed(extra) : String, ...(kind === 'o' ? { parse: parseSigned(extra, max) } : {}),
      get: (d) => wordOf(d, byte), set: (d, v) => { setWord(d, byte, v); }, send };
  }
  if (kind === 'f') return { ...p, label: 'Sound Version', group: 'Format', readOnly: true, min: 0, max, control: 'knob', help: 'The program format; the Pro 3 upgrades older programs to 5 when it loads them.', get: (d) => d[byte], set: (d, v) => { d[byte] = v; } };
  if (kind === 'b') {
    // the setter makes 0 (none) all four (0x884260F4), so 1-15
    return { ...p, options: Array.from({ length: 15 }, (_, i) => [i + 1, SEQ_NAMES.filter((_, s) => (i + 1) & (1 << s)).join(' ')]), get: (d) => d[byte] & 15, set: (d, v) => { d[byte] = v || 15; } };
  }
  if (kind === 'L') {
    const texts = LISTS[extra];
    p.options = texts.map((t, v) => [v, t]).slice(0, max + 1);
    if (byte === FX1_TYPE) p.options = p.options.slice(0, 9);
    if (texts.length === 2 && texts[0] === 'Off') p.control = 'switch'; // the panel's lit buttons
  } else if (kind === 'o') Object.assign(p, { min: 0, max, control: 'knob', format: signed(extra), parse: parseSigned(extra, max) });
  else Object.assign(p, { min: byte === BPM ? 30 : 0, max, control: 'knob' });
  if (byte >= 431 && byte <= 434) {
    // the sequence buttons A-D: the setter refuses to clear the last lit one (0x884260F4); in the Single seq mode
    // (430 = 0) lighting one clears the others (0x88425D38 -> 0x88427ECC: the setter called for each with 0)
    p.help = 'Selects sequence ' + 'ABCD'[byte - 431] + '. The Pro 3 keeps at least one lit; in the Single seq mode just one.';
    return { ...p, relayout: true, get: (d) => d[byte], set: (d, v) => setSequenceButton(d, byte, v) };
  }
  if (byte >= 435 && byte <= 438) {
    // the chain: an NRPN to one of 435-438 makes the OS set the chain back to A B C D (0x88425D38: its check for a
    // repeated sequence compares the changed entry with itself), so a change is sent as the whole edit buffer (03),
    // which the OS takes as it is (loadProgram)
    p.help = 'The sequence played at this place in the chain. Sent to the Pro 3 with the whole program (it resets the chain when one place is sent alone).';
    return { ...p, relayout: true, get: (d) => d[byte], set: (d, v) => { d[byte] = v; d.set(loadProgram(d)); }, send: (v, ctx, d) => [editFrame(d)] };
  }
  if (byte >= 304 && byte <= 307) {
    // the morph source / bank / program / mode: the setter also sets the morph amount (308) to 0 (0x884260F4)
    return { ...p, relayout: true, get: (d) => d[byte], set: (d, v) => { d[byte] = v; d[308] = 0; } };
  }
  // Para Seq and Paraphonic make tracks 2-3 note tracks: the sequences' cards follow
  if (byte === 428 || byte === 64) p.relayout = true;
  return { ...p, get: (d) => d[byte], set: (d, v) => { d[byte] = v; } };
});
// the bytes the Main OS never shows: read only, kept as they are (the OS passes those under 444 to the voice processor)
export const KEPT_PARAMS = PROGRAM.filter((r) => r[6] === 'k').map(([byte, n, label, group, , max]) => ({
  key: `k${byte}`, label: `${group} ${label}`, group: 'Kept as read', offset: byte, size: 1, number: byte, nrpn: n, section: 'perf', min: 0, max,
  control: 'knob', readOnly: true, help: 'Not shown on the Pro 3: kept as read.', get: (d) => d[byte], set: (d, v) => { d[byte] = v; },
}));
// the 16 tracks' settings: destination (tracks 1-3 are fixed), flags (Mute, Key Transpose), length in the extended mode
const destOptions = TRACK_DEST.map((t, v) => [v, t]);
export const TRACK_PARAMS = TRACKS.flatMap(([d, f, l, , dmax], t) => [
  { key: `td${t + 1}`, label: `${t + 1} Destination`, group: 'Tracks', offset: d, size: 1, number: d, nrpn: d, section: 'seq', options: destOptions.slice(0, dmax + 1),
    // tracks 4-16: the OS keeps a 16-bit value and a duration word for every step and its dumps carry the value's high
    // byte in the duration byte only while the destination takes a 16-bit value (0x88425880); a destination change
    // is sent as the whole edit buffer (03), which the OS puts together from the bytes for the new destination
    // (0x8840BFC0), and the editor's bytes become what the OS then holds (loadProgram)
    ...(t < 3 ? { readOnly: true, help: 'Tracks 1-3 are the note tracks (the Pro 3 sets them when it loads a program).' }
      : { relayout: true, help: 'Sent to the Pro 3 with the whole program, so the steps of this track read the same on both sides.', send: (v, ctx, x) => [editFrame(x)] }),
    get: (x) => x[d], set: (x, v) => { x[d] = v; if (t >= 3) x.set(loadProgram(x)); } },
  { key: `tm${t + 1}`, label: `${t + 1} Mute`, group: 'Tracks', offset: f, size: 1, number: f, nrpn: f, section: 'seq', options: [[0, 'Off'], [1, 'On']], control: 'switch',
    get: (x) => (x[f] >> 1) & 1, set: (x, v) => { x[f] = (x[f] & ~2) | (v ? 2 : 0); }, send: (v, ctx, x) => nrpn(ch(ctx), f, x[f]) },
  { key: `tk${t + 1}`, label: `${t + 1} Key Transpose`, group: 'Tracks', offset: f, size: 1, number: f, nrpn: f, section: 'seq', options: [[0, 'Off'], [1, 'On']], control: 'switch',
    get: (x) => (x[f] >> 2) & 1, set: (x, v) => { x[f] = (x[f] & ~4) | (v ? 4 : 0); }, send: (v, ctx, x) => nrpn(ch(ctx), f, x[f]) },
  { key: `tl${t + 1}`, label: `${t + 1} Seq Length`, group: 'Tracks', offset: l, size: 1, number: l, nrpn: l, section: 'seq', min: 1, max: 64, control: 'knob',
    // the OS's name and texts (range table, display 0x8841415C: "1 Step", "2 Steps")
    format: (v) => `${v} Step${v === 1 ? '' : 's'}`, help: 'How many steps the track plays when the sequences are chained (Seq Mode Extended), up to 64. In the Single mode each sequence\'s own Seq Length counts.', get: (x) => x[l], set: (x, v) => { x[l] = v; } },
]);

// ------------------------------------------------------------------ the four sequences: 16 tracks of 16 steps
// What the step screen 0x88410748 shows of a step (run in the emulator: check_pro3.mjs part 11): a note track (track 1;
// 2-3 with Para Seq and Paraphonic on; a MIDI note destination) "Note:" the note (value - 127; under 127 note 0), named
// C0-G10 by the value display 0x8841415C (C0 = note 0, so middle C, 60, is C5), "+" when the step before holds into it
// (its tie bit), "*" on a rest; "Vel:" the velocity (v - 127; under 128 one; 128 reads "Rest"), "Dur:" the duration in
// hundredths of a percent, floor((v + 1) x 10000 / 256) (the OS's text keeps a "%%"), "Rcht:" the ratchet + 1 (its page
// on tracks 1-3 only), "*" on a rest and "+" (velocity) after a tie. Other tracks: "Val:" the value - 511 (Off, a sound
// parameter, tracks 2-3 off the note tracks), "CV:" the same (a CV out), "Val:" max(value - 127, 0) (a MIDI CC), nothing
// (a gate / trigger: the value display has value - 127 for it). The editor shows the same texts.
// the track kinds read bytes 64, 358-373 and 428 only: the same in the dump bytes and the words
const words = (d) => d;
export const noteText = (n) => noteName(n & 127, { octave: 0 }); // the display wraps at 128 (raw 255 reads "C0")
export const noteOf = (v) => (v > 126 ? v - 127 : 0);
/** A track's kind for the step screen: 'note', 'wide' (16-bit: Off, a sound parameter, a CV out), 'cc', 'gate', or
 *  'low' (tracks 2-3 off the note tracks: 8-bit, shown as value - 511). */
export function trackKind(w, t) {
  if (isNoteTrack(w, t)) return 'note';
  if (t < 3) return 'low';
  const d = dest(w, t);
  return isTrigDest(d) ? 'gate' : isCcDest(d) ? 'cc' : 'wide';
}
/** A step value as the step screen shows it: the note number, or the value's number. */
export const valueShown = (kind, v) => (kind === 'note' ? noteOf(v) : kind === 'cc' ? Math.max(v - 127, 0) : kind === 'gate' ? v - 127 : v - 511);
const clampTo = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
/** The stored value for a shown number (the inverse of valueShown, within the kind's range). */
export const valueStored = (kind, n) => (kind === 'note' || kind === 'cc' ? clampTo(n + 127, 127, 255) : kind === 'gate' ? clampTo(n + 127, 0, 255) : clampTo(n + 511, 0, kind === 'wide' ? 1022 : 255));
export const velocityText = (v) => (v === 255 ? 'Rest' : String(v > 127 ? v - 127 : 1));
export function durationText(v) { const x = Math.floor(((v + 1) * 10000) / 256); return `${Math.floor(x / 100)}.${String(x % 100).padStart(2, '0')}%`; }
/** A duration typed in percent (as shown: 0.39-100) -> the stored value whose text it is. */
export function durationStored(text) {
  const m = /^\s*(\d+(?:\.\d+)?)\s*%?\s*$/.exec(String(text));
  return m ? clampTo(Math.ceil((Math.round(Number(m[1]) * 100) * 256) / 10000) - 1, 0, 255) : null;
}
const stepsText = (v) => `${v} Steps`; // the OS's text for a sequence's track length (445 ...; "1 Steps" too)

// the tracker's note column: rest, tie and ratchet as values below 0 (the user's request, queue row 52a); the note a
// rest or tie keeps, and the ratchet, are written with it ("62 -1": note 62, a rest)
export const REST_CODE = -1;
export const TIE_CODE = -2;
const ratchetCode = (r) => -(r + 2); // Rcht 2-8 (stored 1-7) -> -3 .. -9
/** A step cell's value (stepCell): the stored value (11 bits), the rest bit, the tie bit of the step before, the ratchet. */
export const cellCode = (v, rest, tie, r) => (v & 2047) | (rest ? 1 << 11 : 0) | (tie ? 1 << 12 : 0) | ((r & 7) << 13);
export const cellParts = (code) => ({ v: code & 2047, rest: (code >> 11) & 1, tie: (code >> 12) & 1, r: (code >> 13) & 7 });
/** What the tracker's note / value cell shows: a note track's note number (60), or -2 (held from the step before), -1
 *  (rest), and the ratchet's code; another track's value as the step screen shows it, or "+" / "*" (its values go below 0). */
export function cellShow(kind, code) {
  const { v, rest, tie, r } = cellParts(code);
  const out = [];
  if (!rest && !tie) out.push(String(valueShown(kind, v)));
  if (kind === 'note') { if (tie) out.push(String(TIE_CODE)); if (rest) out.push(String(REST_CODE)); if (r) out.push(String(ratchetCode(r))); }
  else { if (tie) out.push('+'); if (rest) out.push('*'); }
  return out.join(' ');
}
/** The text beside it: the note's name as the Pro 3 shows it ("C5", "C5 x3"), with "Tie" / "Rest" and the note they keep. */
export function cellSide(kind, code, shared = 0) {
  const { v, rest, tie, r } = cellParts(code);
  const main = kind === 'note' ? `${noteText(noteOf(v))}${r ? ` ×${r + 1}` : shared ? ` ×${shared + 1} (track 4's)` : ''}` : String(valueShown(kind, v));
  return [tie && 'Tie', rest && 'Rest', main].filter(Boolean).join(' · ');
}
/**
 * A typed note / value cell -> its value, or null (the cell goes back): words in any order; a note track's note as a
 * number (60), in hex (3C, 0x3C) or a name (C5: the Pro 3's names), -1 / * / rest a rest, -2 / + / tie held from the
 * step before (not on step 1), -3 .. -9 or x2 .. x8 a ratchet (tracks 1-4: `ratchets`); another track's value as
 * shown, * and +. What is not typed goes back to plain, but the value, which every step has, is kept.
 */
export function cellParse(kind, text, code, { first = false, ratchets = false } = {}) {
  const toks = String(text).trim().split(/[\s,]+/).filter(Boolean);
  if (!toks.length) return null;
  let { v, r } = cellParts(code);
  let rest = 0, tie = 0, value = false;
  if (kind === 'note') r = 0;
  for (const w of toks) {
    const lw = w.toLowerCase();
    if (w === '*' || lw === 'rest') { rest = 1; continue; }
    if (w === '+' || lw === 'tie') { tie = 1; continue; }
    if (kind === 'note') {
      let m = /^[x×](\d)$/i.exec(w);
      if (m) { const n = Number(m[1]); if (n < 1 || n > 8) return null; r = n - 1; continue; }
      if ((m = /^-(\d+)$/.exec(w))) {
        const n = Number(m[1]);
        if (n === 1) rest = 1; else if (n === 2) tie = 1; else if (n >= 3 && n <= 9) r = n - 2; else return null;
        continue;
      }
      const n = parseNote(w, { octave: 0, max: 128 });
      if (n == null || value) return null;
      v = n + 127; value = true;
    } else {
      if (!/^[+-]?\d+$/.test(w) || value) return null;
      v = valueStored(kind, Number(w)); value = true;
    }
  }
  if ((tie && first) || (kind === 'note' && r && !ratchets)) return null;
  return cellCode(v, rest, tie, r);
}

/**
 * What the step screen 0x88410748 shows of a step on its page (0 Velocity, 1 Duration, 2 Ratchet, as soft buttons 1-3
 * leave it): its value line and its page line (check_pro3.mjs part 11 draws the screen in the OS and compares; the OS's
 * duration text keeps a "%%", read here as "%").
 */
export function stepScreen(d, s, t, st, page = 0) {
  const k = trackKind(d, t), v = d[valueAt(s, t, st)];
  const rest = restOf(d, s, t, st), held = st > 0 && tieOf(d, s, t, st - 1);
  if (k === 'note') {
    // the Ratchet page on tracks 1-3 only (0x88416290: page 2 elsewhere reads as page 1)
    const pg = page === 2 && t < 3 ? 2 : page ? 1 : 0;
    return [`Note: ${held ? '+' : rest ? '*' : noteText(noteOf(v))}`,
      pg === 0 ? `Vel: ${held ? '+' : rest ? '*' : velocityText(d[velocityAt(s, t, st)])}`
        : pg === 1 ? `Dur: ${rest ? '*' : durationText(d[durationAt(s, t, st)])}` : `Rcht: ${rest ? '*' : ratchetOf(d, s, t, st) + 1}`];
  }
  if (k === 'gate') return ['', ''];
  const word = k === 'wide' ? v | (d[durationAt(s, t, st)] << 8) : v;
  return [`${k === 'wide' && dest(d, t) >= 100 ? 'CV' : 'Val'}: ${valueShown(k, word)}`, ''];
}

export const STEP_PARAMS = [];
const stepParam =(o) => STEP_PARAMS.push({ size: 1, section: 'seq', ...o, number: o.offset, nrpn: o.offset < 4092 ? o.offset : null });
const NOT_PLAYED = 'Not used while this track plays no notes (kept for a note destination).';
for (let s = 0; s < SEQS; s++) {
  const S = SEQ_NAMES[s];
  for (let t = 0; t < TRACK_COUNT; t++) {
    const lp = lengthAt(s, t);
    stepParam({ key: `s${S}l${t + 1}`, label: `Track ${t + 1} Seq Length`, group: `Seq ${S}`, offset: lp, min: 1, max: 16, control: 'knob', format: stepsText,
      help: `How many steps track ${t + 1} plays in sequence ${S} before it starts again. In the Extended seq mode the Tracks card's Seq Length counts instead.`,
      get: (d) => d[lp], set: (d, v) => { d[lp] = v; } });
    for (let st = 0; st < STEPS; st++) {
      const vp = valueAt(s, t, st), kp = velocityAt(s, t, st), dp = durationAt(s, t, st), rp = restAt(s, t, st), tp = tieAt(s, t, st);
      const lbl = (k) => `Track ${t + 1} Step ${st + 1} ${k}`;
      stepParam({ key: `s${S}v${t + 1}_${st + 1}`, label: lbl('Value'), group: `Seq ${S}`, offset: vp, min: 0, max: MAX[vp], control: 'knob',
        dynamic: (d) => {
          const k = trackKind(d, t);
          return { format: k === 'note' ? (v) => noteText(noteOf(v)) : (v) => String(valueShown(k, v)), max: k === 'wide' ? 1022 : 255,
            ...(k === 'gate' ? { help: 'The Pro 3 does not show a gate / trigger track\'s value.' } : {}) };
        },
        get: (d) => (isWideTrack(words(d), t) ? d[vp] | (d[dp] << 8) : d[vp]),
        set: (d, v) => { d[vp] = v & 0xff; if (isWideTrack(words(d), t)) d[dp] = (v >> 8) & 0xff; } });
      // velocities: note tracks the velocity + 127 (the setter makes a value under 128 one: 0x884260F4; the player
      // plays v - 127, at least 1: 0x88426FD8); other tracks: never read by the player (0x884292F4) or shown
      stepParam({ key: `s${S}k${t + 1}_${st + 1}`, label: lbl('Velocity'), group: `Seq ${S}`, offset: kp, min: 0, max: 255, control: 'knob',
        dynamic: (d) => (isNoteTrack(words(d), t) ? { format: velocityText } : { help: NOT_PLAYED }),
        get: (d) => d[kp], set: (d, v) => { d[kp] = isNoteTrack(words(d), t) && v < 128 ? 1 : v; } });
      stepParam({ key: `s${S}d${t + 1}_${st + 1}`, label: lbl('Duration'), group: `Seq ${S}`, offset: dp, min: 0, max: 255, control: 'knob', format: durationText,
        help: 'How long the note sounds within its step (and the steps tied to it): low values are short, 100% holds it to the next step.',
        dynamic: (d) => (isWideTrack(words(d), t) ? { readOnly: true, format: String, help: 'The high byte of this step\'s value (set with the value).' }
          : isNoteTrack(words(d), t) ? {} : { help: NOT_PLAYED }), get: (d) => d[dp], set: (d, v) => { d[dp] = v; } });
      stepParam({ key: `s${S}r${t + 1}_${st + 1}`, label: lbl('Rest'), group: `Seq ${S}`, offset: rp, options: [[0, '-'], [1, 'Rest']],
        get: (d) => (d[rp] & bit(st) ? 1 : 0), set: (d, v) => { d[rp] = v ? d[rp] | bit(st) : d[rp] & ~bit(st); }, send: (v, ctx, d) => nrpn(ch(ctx), rp, d[rp]) });
      stepParam({ key: `s${S}t${t + 1}_${st + 1}`, label: lbl('Tie'), group: `Seq ${S}`, offset: tp, options: [[0, '-'], [1, 'Tie']],
        get: (d) => (d[tp] & bit(st) ? 1 : 0), set: (d, v) => { d[tp] = v ? d[tp] | bit(st) : d[tp] & ~bit(st); }, send: (v, ctx, d) => nrpn(ch(ctx), tp, d[tp]) });
      if (t < 4) {
        const ap = ratchetAt(s, t, st), shift = t & 1 ? 4 : 0;
        stepParam({ key: `s${S}a${t + 1}_${st + 1}`, label: lbl('Ratchet'), group: `Seq ${S}`, offset: ap, min: 0, max: 7, control: 'knob', format: (v) => String(v + 1),
          help: t === 3 ? 'Plays the note 1-8 times within its step. Tracks 5-16 with a MIDI note destination play track 4\'s.' : 'Plays the note 1-8 times within its step.',
          get: (d) => { const v = (d[ap] >> shift) & 15; return v > 7 ? 0 : v; }, set: (d, v) => { d[ap] = (d[ap] & ~(15 << shift)) | ((v & 7) << shift); }, send: (v, ctx, d) => nrpn(ch(ctx), ap, d[ap]) });
      }
    }
    // the spare bit bytes (+80 / +96: a bit a step, never used): kept as read, a byte each
    for (const half of [0, 1]) {
      const xp = seqP(s, (half ? 96 : 80) + t);
      stepParam({ key: `s${S}x${t + 1}${half ? 'b' : 'a'}`, label: `Seq ${S} Track ${t + 1} Steps ${half ? '9-16' : '1-8'}`, group: 'Kept as read', offset: xp, min: 0, max: 255,
        control: 'knob', readOnly: true, format: (v) => Array.from({ length: 8 }, (_, k) => (v >> k) & 1).join(''),
        help: 'A spare bit for each of these steps (the first step first). The Pro 3 never uses them: kept as read.', get: (d) => d[xp], set: (d, v) => { d[xp] = v; } });
    }
  }
}
const STEP_BY_KEY = new Map(STEP_PARAMS.map((p) => [p.key, p]));
const stepOf = (S, k, t, st) => STEP_BY_KEY.get(`s${S}${k}${t + 1}_${st + 1}`);

const CELLS = new Map();
/**
 * The tracker's note / value cell of a step: one parameter (not in PARAMS) over the step's value, its rest bit, the
 * tie bit of the step before (the Pro 3 shows a step held from the one before as "+") and, on tracks 1-4, its ratchet
 * (cellCode). Sent as the NRPNs of the bytes it covers.
 */
export function stepCell(s, t, st) {
  const S = SEQ_NAMES[s], key = `s${S}n${t + 1}_${st + 1}`;
  if (CELLS.has(key)) return CELLS.get(key);
  const val = stepOf(S, 'v', t, st), rp = restAt(s, t, st), tp = st > 0 ? tieAt(s, t, st - 1) : null, ra = t < 4 ? stepOf(S, 'a', t, st) : null;
  const p = {
    key, label: `Track ${t + 1} Step ${st + 1}`, group: `Seq ${S}`, section: 'seq', offset: val.offset, size: 1, number: val.offset, nrpn: val.nrpn, min: 0, max: 65535,
    dynamic: (d) => { const k = trackKind(d, t); return { format: (code) => cellSide(k, code, k === 'note' && t > 3 ? ratchetOf(d, s, t, st) : 0) }; },
    get: (d) => cellCode(val.get(d), restOf(d, s, t, st), st > 0 && tieOf(d, s, t, st - 1), ra ? ra.get(d) : 0),
    set: (d, code) => {
      const c = cellParts(code);
      val.set(d, Math.min(c.v, isWideTrack(d, t) ? 1022 : 255));
      d[rp] = c.rest ? d[rp] | bit(st) : d[rp] & ~bit(st);
      if (tp != null) d[tp] = c.tie ? d[tp] | bit(st - 1) : d[tp] & ~bit(st - 1);
      if (ra) ra.set(d, c.r);
    },
    send: (code, ctx, d) => [nrpn(ch(ctx), val.offset, val.get(d)), nrpn(ch(ctx), rp, d[rp]), ...(tp != null ? [nrpn(ch(ctx), tp, d[tp])] : []),
      ...(ra && isNoteTrack(d, t) ? [nrpn(ch(ctx), ra.offset, d[ra.offset])] : [])].flat(),
  };
  CELLS.set(key, p);
  return p;
}

export const PARAMS = [...MAIN_PARAMS, ...TRACK_PARAMS, ...STEP_PARAMS, ...KEPT_PARAMS];

const SECTIONS = [{ key: 'osc', label: 'Oscillators & Mixer' }, { key: 'filter', label: 'Filters & Envelopes' }, { key: 'mod', label: 'LFOs & Mod Matrix' },
  { key: 'fx', label: 'Effects, Misc & Morph' }, { key: 'perf', label: 'Arpeggiator' }, { key: 'seq', label: 'Sequencer' }];
// the Sequencer page: its settings, the tracks, one card per sequence, then the bytes kept as read (also last, and wide,
// on the Arpeggiator page, where the sound's kept bytes are)
const LAYOUT = ['Osc 1', 'Osc 2', 'Osc 3', 'Mixer', 'Glide', 'Pitch Bend', 'Paraphonic', 'Ext In', 'Filter', 'Feedback', 'Distortion', 'Filter Env', 'VCA Env',
  'Aux Env 1', 'Aux Env 2', 'LFO 1', 'LFO 2', 'LFO 3', 'Mod Matrix', 'FX 1', 'FX 2', 'Misc', 'Morph', 'Arpeggiator', 'Sequencer', 'Tracks', 'Format']
  .map((group) => ({ group })).concat(SEQ_NAMES.map((S) => ({ group: `Seq ${S}`, wide: true })), [{ group: 'Kept as read', wide: true }]);
const KEY = (group, label) => MAIN_PARAMS.find((p) => p.group === group && p.label === label)?.key;
const envelope = (group) => ({ envelope: { keys: { attack: KEY(group, 'Attack'), decay: KEY(group, 'Decay'), sustain: KEY(group, 'Sustain'), release: KEY(group, 'Release') } } });

// the tracker's column tooltips (what to type)
const HINT = {
  note: 'The note: a MIDI note number (60 is middle C, which the Pro 3 calls C5), in hex (3C, 0x3C) or by name (C5, C#5). ' +
    'Below 0: -1 a rest, -2 a tie (the step holds the note before), -3 to -9 a ratchet (the note 2 to 8 times in its step), with the note: "62 -4". ' +
    'A rest or tie keeps its note (beside it).',
  noteNoRatchet: 'The note: a MIDI note number (60 is middle C, which the Pro 3 calls C5), in hex (3C, 0x3C) or by name (C5, C#5). ' +
    'Below 0: -1 a rest, -2 a tie (the step holds the note before). A rest or tie keeps its note (beside it).',
  vel: 'Velocity, 1-127.',
  dur: 'Duration: how long the note sounds within its step (and the steps tied to it), 0.39-100%. Low values are short, 100% holds it to the next step.',
  wide: 'The value as the Pro 3 shows it, -511 to 511 (0 is the middle). * a rest, + a tie (the step holds the value before).',
  low: 'The value as the Pro 3 shows it (-511 to -256: this track is not a note track now). * a rest, + a tie.',
  cc: 'The controller value, 0-128. * a rest, + a tie (the step holds the value before).',
  gate: 'The Pro 3 does not show a gate / trigger track\'s value (-127 to 128 here). * a rest, + a tie.',
};
/**
 * A sequence's card (queue row 52a): its 16 tracks as groups, each with its Seq Length in the header. The step grid has
 * a lane per stored field (the value, velocity, duration, rest, tie into the next step, ratchet); the tracker a note /
 * value column (stepCell: the value with the rest, the tie from the step before and the ratchet), and on note tracks
 * velocity and duration columns, all as the Pro 3's step screen shows them.
 */
const seqPattern = (s) => ({ data }) => {
  const S = SEQ_NAMES[s];
  const d = data || initProgram();
  const groups = [], lanes = [];
  for (let t = 0; t < TRACK_COUNT; t++) {
    const kind = trackKind(d, t), note = kind === 'note', group = `t${t + 1}`;
    const len = STEP_BY_KEY.get(`s${S}l${t + 1}`);
    const end = () => d[lengthAt(s, t)] || 1;
    const steps = (k) => Array.from({ length: STEPS }, (_, st) => stepOf(S, k, t, st));
    const muted = !!(d[374 + t] & 2);
    groups.push({ key: group, label: `Track ${t + 1}`, title: `${TRACK_DEST[dest(d, t)] ?? ''}${muted ? ' · Mute' : ''}`, header: [len], folded: kind === 'low' || (t > 2 && dest(d, t) === 0) });
    // the step grid: the stored fields
    const value = note ? { min: 127, max: 255, zero: 127, names: Object.fromEntries(Array.from({ length: 256 }, (_, v) => [v, noteText(noteOf(v))])) }
      : kind === 'wide' ? { min: 0, max: 1022, zero: 511 } : kind === 'cc' ? { min: 127, max: 255, zero: 127 } : kind === 'gate' ? { min: 0, max: 255, zero: 127 } : { min: 0, max: 255, zero: 0 };
    lanes.push({ group, view: 'grid', label: note ? 'Note' : kind === 'wide' && dest(d, t) >= 100 ? 'CV' : 'Value', kind: 'bar', steps: steps('v'), end, ...value });
    lanes.push({ group, view: 'grid', label: 'Velocity', kind: 'bar', steps: steps('k'), end, min: note ? 127 : 0, max: 255, zero: note ? 127 : 0, height: note ? 48 : 24, muted: !note });
    if (kind !== 'wide') lanes.push({ group, view: 'grid', label: 'Duration', kind: 'bar', steps: steps('d'), end, min: 0, max: 255, zero: 0, height: note ? 48 : 24, muted: !note });
    lanes.push({ group, view: 'grid', label: 'Rest', kind: 'bar', steps: steps('r'), end, min: 0, max: 1, zero: 0, names: { 1: 'Rest' }, height: 24 });
    lanes.push({ group, view: 'grid', label: 'Tie to next', kind: 'bar', steps: steps('t'), end, min: 0, max: 1, zero: 0, names: { 1: 'Tie' }, height: 24 });
    if (t < 4) lanes.push({ group, view: 'grid', label: 'Ratchet', kind: 'bar', steps: steps('a'), end, min: 0, max: 7, zero: 0, names: ['1', '2', '3', '4', '5', '6', '7', '8'], height: 32, muted: !note });
    // the tracker: the step screen's columns
    const cells = Array.from({ length: STEPS }, (_, st) => stepCell(s, t, st));
    const ratchets = note && t < 4;
    lanes.push({ group, view: 'tracker', label: note ? 'Note' : kind === 'wide' && dest(d, t) >= 100 ? 'CV' : 'Val', kind: 'bar', steps: cells, end, min: 0, max: 65535,
      hint: note ? (ratchets ? HINT.note : HINT.noteNoRatchet) : HINT[kind], width: note ? 8 : 6,
      show: (code) => cellShow(kind, code), parse: (text, code, st) => cellParse(kind, text, code, { first: st === 0, ratchets }) });
    if (note) {
      lanes.push({ group, view: 'tracker', label: 'Vel', kind: 'bar', steps: steps('k'), end, min: 0, max: 255, hint: HINT.vel, width: 3,
        show: (v) => String(v > 127 ? v - 127 : 1), parse: (text) => (/^\s*\d+\s*$/.test(text) ? clampTo(Number(text), 1, 128) + 127 : null) });
      lanes.push({ group, view: 'tracker', label: 'Dur', kind: 'bar', steps: steps('d'), end, min: 0, max: 255, hint: HINT.dur, width: 7, show: durationText, parse: durationStored });
    }
  }
  return { length: STEPS, end: STEPS, stepLabel: (i) => String(i + 1), groups, lanes };
};
// the Generator page (generic/generator.js): parts as the Program page's cards (the bytes kept as read in none); the
// morph amount (the morph controller's position, 0 after every load) is left alone; a note track's step values are
// notes 0-127 (stored + 127) and its velocities 1-127 (stored + 127; 255 reads "Rest"), so generated steps stay notes;
// a chain or track destination change goes as the whole program, as on the Program page. A program has 5973
// parameters: the page makes a brood child by child, showing how far it is (progress).
const GEN_STEP = /^s[A-D]([vk])(\d+)_/;
export const GENERATOR = {
  parts: [
    ['osc', 'Oscillators', ['Osc 1', 'Osc 2', 'Osc 3', 'Paraphonic']], ['mixer', 'Mixer & Ext In', ['Mixer', 'Ext In']], ['glide', 'Glide & Bend', ['Glide', 'Pitch Bend']],
    ['filter', 'Filter', ['Filter', 'Feedback', 'Distortion']], ['filterEnv', 'Filter Envelope', ['Filter Env']], ['ampEnv', 'Amp Envelope', ['VCA Env']],
    ['auxEnv', 'Aux Envelopes', ['Aux Env 1', 'Aux Env 2']], ['lfo', 'LFOs', ['LFO 1', 'LFO 2', 'LFO 3']], ['mod', 'Mod Matrix', ['Mod Matrix']],
    ['fx', 'Effects', ['FX 1', 'FX 2']], ['misc', 'Misc & Morph', ['Misc', 'Morph']], ['arp', 'Arpeggiator', ['Arpeggiator']],
    ['seq', 'Sequencer', ['Sequencer', 'Tracks', ...SEQ_NAMES.map((S) => `Seq ${S}`)]],
  ].map(([key, label, groups]) => ({ key, label, groups })),
  exclude: ['p308'],
  range: (p, d) => {
    const m = GEN_STEP.exec(p.key);
    if (!m || !isNoteTrack(d, Number(m[2]) - 1)) return null;
    return m[1] === 'v' ? { min: 127, max: 254 } : { min: 128, max: 254 };
  },
  progress: true,
  shorter: true,
};
const GROUP_INFO = {
  'Filter Env': envelope('Filter Env'), 'VCA Env': envelope('VCA Env'), 'Aux Env 1': envelope('Aux Env 1'), 'Aux Env 2': envelope('Aux Env 2'),
  'Kept as read': { note: 'Bytes the Pro 3 keeps but never shows: kept as they are.' },
  Tracks: { note: 'Track 1 plays notes; tracks 2 and 3 too with Para Seq and Paraphonic on; tracks 4-16 drive their destinations.' },
  ...Object.fromEntries(SEQ_NAMES.map((S, s) => [`Seq ${S}`, { wide: true, pattern: seqPattern(s),
    note: `Sequence ${S}'s 16 tracks, each with its Seq Length. Click a track's name to fold it; in the tracker, point at a column title for what to type.` }])),
};

// ------------------------------------------------------------------ globals: the dump's 53
export const GLOBALS = GLOBAL_ROWS.map(([g, n, label, tabName, , max, texts]) => {
  const p = { key: `g${g}`, label, group: tabName, offset: g, size: 1, number: g, nrpn: n };
  if (texts) p.options = texts.map((t, v) => [v, t]);
  else Object.assign(p, { min: 0, max: Math.min(max, 255), control: 'knob', ...(g >= 29 && g <= 44 ? { format: (v) => String(v - 127) } : {}) });
  if (n == null) { p.readOnly = true; p.help = 'Set on the Pro 3 by its wheel calibration; no NRPN changes it.'; }
  if (g === 7) p.help = 'NRPN lets the editor change sounds live.';
  return { ...p, get: (d) => d[g], set: (d, v) => { d[g] = v; } };
});
export const GLOBAL_COUNT = GLOBAL_ROWS.length;
const initGlobals = () => Uint8Array.from(GLOBAL_ROWS.map((r) => r[4] & 0xff));

// ------------------------------------------------------------------ messages
export const requestProgram = (bank, prog) => [0xf0, DSI, ID, 0x05, bank & 7, prog & 127, 0xf7];
export const requestEdit = () => [0xf0, DSI, ID, 0x06, 0xf7];
export const requestGlobals = () => [0xf0, DSI, ID, 0x0e, 0xf7];
export const saveEdit = (bank, prog) => [0xf0, DSI, ID, 0x4e, bank & 7, prog & 127, 0xf7];
const sendable = (d) => { const b = new Uint8Array(DUMP_BYTES); b.set(d.subarray ? d.subarray(0, PROGRAM_SIZE) : d.slice(0, PROGRAM_SIZE)); return b; };
export const programFrame = (d, bank, prog) => [0xf0, DSI, ID, 0x02, bank & 7, prog & 127, ...packMS(sendable(d)), 0xf7];
export const editFrame = (d) => [0xf0, DSI, ID, 0x03, ...packMS(sendable(d)), 0xf7];
const ours = (raw) => raw?.[0] === 0xf0 && raw[1] === DSI && raw[2] === ID && raw[raw.length - 1] === 0xf7;
export const isProgram = (raw) => ours(raw) && raw[3] === 0x02 && raw.length === 6 + PACKED + 1;
export const isEdit = (raw) => ours(raw) && raw[3] === 0x03 && raw.length === 4 + PACKED + 1;
export const isGlobals = (raw) => ours(raw) && raw[3] === 0x0f && raw.length === 4 + 64 + 1;
/** A program or edit buffer message as the Pro 3 takes it: put together, upgraded and clamped. */
export function decodeProgram(raw) {
  if (isProgram(raw)) return { bank: raw[4], prog: raw[5], data: loadProgram(unpackMS(raw.slice(6, -1), PROGRAM_SIZE)) };
  if (isEdit(raw)) return { data: loadProgram(unpackMS(raw.slice(4, -1), PROGRAM_SIZE)) };
  throw new Error('Not a Pro 3 program message.');
}
/** The globals reply as the OS sends it (0x88408A44): globals 0-52 (low bytes) and three zeros, in 8 packed groups. */
export const globalsFrame = (g) => [0xf0, DSI, ID, 0x0f, ...packMS(Uint8Array.from([...Array.from(g).slice(0, GLOBAL_COUNT), 0, 0, 0])), 0xf7];
export const decodeGlobals = (raw) => unpackMS(raw.slice(4, -1), GLOBAL_COUNT);
export const nameOf = (d) => String.fromCharCode(...Array.from(d.subarray(NAME_AT, NAME_AT + NAME_LENGTH), (c) => (c >= 32 && c < 127 ? c : 32))).trimEnd();
export function setName(d, text) {
  const t = String(text).padEnd(NAME_LENGTH).slice(0, NAME_LENGTH);
  for (let i = 0; i < NAME_LENGTH; i++) { const c = t.charCodeAt(i); d[NAME_AT + i] = c >= 32 && c < 127 ? c : 32; }
  return d;
}
/** The OS's Basic Program: every parameter's default from its range table, settled (sequence A only), as a dump carries it. */
export const initProgram = () => toBytes(settleWords(DEFAULT.slice()));

// ------------------------------------------------------------------ identity: F0 7E ch 06 02 01 31 01 00 00 <major> <minor> <patch> F7 (0x88409168)
const isIdentity = (raw) => raw?.[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === DSI && raw[6] === ID;
const identityReply = (c) => [0xf0, 0x7e, c & 0x7f, 0x06, 0x02, DSI, ID, 0x01, 0x00, 0x00, 1, 2, 1, 0xf7];

// ------------------------------------------------------------------ translator (family "sequential-pro3")
const FAMILY = 'sequential-pro3';
const u = (v, max) => Math.round((v / max) * 1000) / 1000;
const OSCS = [{ oct: 0, fine: 3, shape: 9, level: 43 }, { oct: 1, fine: 4, shape: 10, level: 44 }, { oct: 2, fine: 5, shape: 11, level: 45 }];
const shapeWave = (v) => (v < 64 ? 'triangle' : v < 191 ? 'saw' : 'pulse'); // Osc 1 / 2: triangle -> saw -> pulse
const OSC3_WAVES = { 1: 'saw', 2: 'supersaw', 3: 'pulse', 4: 'triangle', 5: 'sine' };
function toCommon(d) {
  const env = (a, dc, s, r) => ({ attack: u(d[a], 127), decay: u(d[dc], 127), sustain: u(d[s], 127), release: u(d[r], 127) });
  const osc = OSCS.map((o, i) => {
    const wave = i < 2 ? shapeWave(d[o.shape]) : OSC3_WAVES[d[o.shape]] || (d[o.shape] >= 6 ? 'wavetable' : 'off');
    if (!d[o.level] || wave === 'off') return { wave: wave === 'off' ? 'saw' : wave, on: false, level: 0 };
    const fine = wordOf(d, o.fine) - 700;
    return { wave, level: u(d[o.level], 127), coarse: (d[o.oct] - 2) * 12 + Math.trunc(fine / 100), fine: fine % 100,
      ...(i < 2 && wave === 'pulse' ? { pulseWidth: u(254 - d[o.shape], 63) } : {}), ...(i < 2 && d[27 + i] ? { sync: true } : {}) };
  });
  if (d[46]) osc.push({ wave: 'noise', level: u(d[46], 127) });
  return {
    model: COMMON_MODEL, kind: 'patch', name: nameOf(d),
    voice: { mode: d[64] ? 'poly' : 'mono', portamento: { on: !!d[40], time: u(d[18], 127) }, bendUp: d[41], bendDown: d[42] }, osc,
    filter: { type: 'lpf', slope: d[57] === 2 ? 12 : 24, cutoff: u(wordOf(d, 52), 1023), resonance: u(d[54], 255), keyTrack: u(d[56], 127), envDepth: (d[126] - 127) / 127, env: env(138, 142, 146, 150) },
    amp: { level: u(d[63], 127), env: env(139, 143, 147, 151) },
    lfo: [0, 1, 2].map((i) => ({ wave: ['triangle', 'saw', 'saw-down', 'square', 'sample-hold'][d[96 + i]], rate: u(d[90 + i], 255), depth: Math.abs(d[93 + i] - 127) / 127 })),
    extra: { family: FAMILY, model: FAMILY, program: toBase64(d.subarray(0, PROGRAM_SIZE)), match: hashBytes(d.subarray(0, PROGRAM_SIZE)) },
  };
}
function fromCommon(c, base) {
  const d = Uint8Array.from(base);
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.program) { d.set(fromBase64(c.extra.program).subarray(0, PROGRAM_SIZE)); r.mapped.push('the whole program (same family)'); return { data: d, report: r }; }
  const set = (p, x, what) => { if (!Number.isFinite(x)) return; setWord(d, p, clampValue(p, Math.max(0, Math.round(x)))); if (what) r.mapped.push(what); };
  if (c.name) setName(d, c.name);
  const list = (c.osc || []).filter((o) => o && o.wave !== 'noise' && !o.sub);
  const oscs = list.slice(0, 3);
  OSCS.forEach((o, i) => {
    const s = oscs[i];
    if (!s || s.on === false) { set(o.level, 0); return; }
    const w = s.wave;
    if (i < 2) {
      const shape = w === 'triangle' || w === 'sine' ? 0 : w === 'square' ? 254 : w === 'pulse' ? 254 - Math.round((s.pulseWidth ?? 0.5) * 63) : 127;
      if (!['triangle', 'saw', 'square', 'pulse'].includes(w)) r.approximated.push(`Osc ${i + 1}: ${w} -> ${w === 'sine' ? 'triangle' : 'sawtooth'}`);
      set(o.shape, shape, `Osc ${i + 1}`);
    } else {
      const shape = { saw: 1, supersaw: 2, pulse: 3, square: 3, triangle: 4, sine: 5 }[w] ?? 1;
      if (shape === 1 && w !== 'saw') r.approximated.push(`Osc 3: ${w} -> sawtooth`);
      set(o.shape, shape, 'Osc 3');
    }
    set(o.level, (s.level ?? 1) * 127);
    const semis = Number.isFinite(s.coarse) ? s.coarse : Number.isFinite(s.semitone) ? s.semitone : 0;
    const fineC = Number.isFinite(s.fine) ? s.fine : Number.isFinite(s.cents) ? s.cents : 0;
    const oct = Math.max(-2, Math.min(2, Math.round(semis / 12)));
    set(o.oct, oct + 2);
    setWord(d, o.fine, Math.max(0, Math.min(1400, 700 + Math.round((semis - oct * 12) * 100 + fineC))));
    if (i < 2 && s.sync) set(27 + i, 1, 'sync');
  });
  const noise = (c.osc || []).find((o) => o?.wave === 'noise');
  set(46, noise ? (noise.level ?? 0.5) * 127 : 0, noise ? 'noise' : null);
  const f = c.filter || {};
  set(52, (f.cutoff ?? 1) * 1023, 'cutoff'); set(54, (f.resonance ?? 0) * 255, 'resonance');
  if (f.type && f.type !== 'lpf') r.approximated.push(`filter ${f.type} -> low-pass`);
  if (f.keyTrack != null) set(56, f.keyTrack * 127, 'key tracking');
  if (f.envDepth != null) set(126, 127 + f.envDepth * 127, 'filter envelope depth');
  for (const [keys, e, w] of [[[138, 142, 146, 150], f.env, 'filter'], [[139, 143, 147, 151], c.amp?.env, 'amp']]) {
    if (e) ['attack', 'decay', 'sustain', 'release'].forEach((s, i) => { if (e[s] != null) set(keys[i], e[s] * 127, `${w} ${s}`); });
  }
  if (c.amp?.level != null) set(63, c.amp.level * 127, 'level');
  if (c.voice?.mode === 'poly') { set(64, 1, 'paraphonic'); r.approximated.push('poly -> paraphonic (three notes, one per oscillator)'); }
  const glide = c.voice?.portamento ?? (c.voice?.glide ? { on: true, time: c.voice.glide } : null);
  if (glide?.on) { set(40, 1); for (const p of [18, 19, 20]) set(p, (glide.time ?? 0.5) * 127); r.mapped.push('glide'); }
  if (Number.isFinite(c.voice?.bendUp)) set(41, c.voice.bendUp, 'bend range');
  if (Number.isFinite(c.voice?.bendDown)) set(42, c.voice.bendDown);
  const lfos = Array.isArray(c.lfo) ? c.lfo : c.lfo ? [c.lfo] : [];
  lfos.slice(0, 3).forEach((lfo, i) => {
    if (lfo.rate != null) set(90 + i, lfo.rate * 255, `LFO ${i + 1} rate`);
    if (lfo.depth != null) set(93 + i, 127 + lfo.depth * 127, `LFO ${i + 1} depth`);
    const shape = { triangle: 0, sine: 0, saw: 1, 'saw-down': 2, square: 3, 'sample-hold': 4, random: 4 }[lfo.wave];
    if (shape != null) set(96 + i, shape, `LFO ${i + 1} shape`);
  });
  return { data: d, report: tidy(r) };
}

// tunings: 64 alternative tunings written by MIDI Tuning Standard bulk dumps (0x88409168 'g': tuning tt 1-64 stored at
// flash (tt - 1 + 0x1790) * 0x200 (0x8840D110), global Scale set to tt; 0 ignored). The parser runs the receiver when the
// countdown 0x88648314, set to 400 after the sub-ID (0x884090A4), runs out, and the receiver reads 401 bytes from the
// input ring (0x884090B6 on): key 127's last byte is what the ring held at the dump's byte 404 from its 7E (0 after
// start-up). The rest of the dump still lands in the ring and the next message only resets its indices, so a second
// identical dump is stored whole: the editor sends each tuning twice (oberheim-ob6-tuning.js tuningMessages; checked in
// the emulator, check_pro3.mjs part 7).
const TWICE = { twice: true };
const TFAMILY = 'sequential-pro3-tuning';
const tuningToCommon = (dd) => { const c = ob6TuningToCommon(dd); return { ...c, extra: { ...c.extra, family: TFAMILY, model: TFAMILY } }; };
const tuningFromCommon = (c, base) => {
  const res = ob6TuningFromCommon(c?.extra?.family === TFAMILY ? { ...c, extra: { ...c.extra, family: 'oberheim-ob6' } } : c, base);
  if (c?.extra?.family === TFAMILY && c.extra.tuning) { const src = fromBase64(c.extra.tuning); if (src[0] >= 1 && src[0] <= 64) res.data[0] = src[0]; }
  return res;
};
const TUNING_PARAMS = OB6_TUNING_PARAMS.map((p) => (p.key === 'slot'
  ? { ...p, options: Array.from({ length: 64 }, (_, i) => [i + 1, `Tuning ${i + 2} (${TUNING_NAMES[i]})`]), help: 'The alternative tuning this one replaces on the Pro 3 (its Scale list shows it one higher: 1 is Equal Temperament). Sending it also selects it as the global Scale.' }
  : p));

// ------------------------------------------------------------------ wavetables (6A, taken only: 0x884067E8)
// F0 01 31 6A 6C <count> then per table 6B <slot 0-63> <9 name bytes (the OS keeps 8: the 9th set to 0)> <the 96 KB
// of samples, 16-bit big-endian as Sequential's Wavetable Generator writes them, 7-bit packed (a last group of 3)>
// <checksum: the 16-bit little-endian words of the samples as sent summed, & 0x7F7F: low byte, high byte> F7. The OS
// stores the samples byte-swapped in the flash at 0x800000 + slot * 0x18000 and the name at 0x2FB000 + slot * 9
// (0x8840D0AC); it sends no wavetable back. Data here: slot, 8 name bytes, the samples as sent.
export const WT_SAMPLES = 0x18000;
export const WT_SIZE = 9 + WT_SAMPLES;
const WT_NAME = 8;
export const wavetableName = (d) => String.fromCharCode(...Array.from(d.subarray(1, 1 + WT_NAME), (c) => (c >= 32 && c < 127 ? c : 32))).trimEnd();
export function setWavetableName(d, text) {
  const t = String(text).padEnd(WT_NAME).slice(0, WT_NAME);
  for (let i = 0; i < WT_NAME; i++) { const c = t.charCodeAt(i); d[1 + i] = c >= 32 && c < 127 ? c : 32; }
  return d;
}
const wtChecksum = (s) => { let sum = 0; for (let i = 0; i + 1 < s.length; i += 2) sum = (sum + s[i] + (s[i + 1] << 8)) & 0xffff; return sum & 0x7f7f; };
export const wavetableInit = () => { const d = new Uint8Array(WT_SIZE); d[0] = 32; setWavetableName(d, 'User'); return d; };
/** A one-table 6A message, as the OS's receiver takes it. */
export function wavetableFrame(d) {
  const s = d.subarray(9, 9 + WT_SAMPLES), sum = wtChecksum(s);
  return [0xf0, DSI, ID, 0x6a, 0x6c, 1, 0x6b, d[0] & 0x3f, ...Array.from(d.subarray(1, 1 + WT_NAME), (c) => c & 0x7f), 0, ...packMS(s), sum & 0x7f, (sum >> 8) & 0x7f, 0xf7];
}
const WT_PACKED = Math.ceil(WT_SAMPLES / 7) + WT_SAMPLES;
/** The tables of a 6A message (one or more, as the Wavetable Generator writes them); null when it is not one or a
 *  checksum is wrong (the OS refuses those). */
export function decodeWavetables(raw) {
  if (!(raw?.[0] === 0xf0 && raw[1] === DSI && raw[2] === ID && raw[3] === 0x6a && raw[4] === 0x6c)) return null;
  const out = [];
  let i = 6;
  for (let k = 0; k < raw[5]; k++) {
    if (raw[i] !== 0x6b || i + 11 + WT_PACKED + 2 > raw.length) return null;
    const d = new Uint8Array(WT_SIZE);
    d[0] = raw[i + 1];
    d.set(raw.slice(i + 2, i + 2 + WT_NAME), 1);
    const s = unpackMS(raw.slice(i + 11, i + 11 + WT_PACKED), WT_SAMPLES);
    const sum = wtChecksum(s);
    if ((raw[i + 11 + WT_PACKED] | (raw[i + 12 + WT_PACKED] << 8)) !== sum) return null;
    d.set(s, 9);
    out.push(d);
    i += 11 + WT_PACKED + 2;
  }
  return out.length ? out : null;
}
export const isWavetable = (raw) => raw?.[3] === 0x6a && !!decodeWavetables(raw);
const WFAMILY = 'sequential-pro3-wavetable';
const wavetableToCommon = (d) => ({ model: COMMON_MODEL, kind: 'wavetable', name: wavetableName(d), extra: { family: WFAMILY, model: WFAMILY, wavetable: toBase64(d.subarray(0, WT_SIZE)), match: hashBytes(d.subarray(9, WT_SIZE)) } });
function wavetableFromCommon(c, base) {
  const r = emptyReport();
  const d = Uint8Array.from(base || wavetableInit());
  if (c?.extra?.family === WFAMILY && c.extra.wavetable) { const slot = d[0]; d.set(fromBase64(c.extra.wavetable).subarray(0, WT_SIZE)); if (base) d[0] = slot; r.mapped.push('the whole wavetable (same family)'); return { data: d, report: r }; }
  if (c?.name) setWavetableName(d, c.name);
  r.dropped.push('no Pro 3 wavetable in the source: the samples are left as they were');
  return { data: d, report: tidy(r) };
}
const WAVETABLE_PARAMS = [{ key: 'slot', label: 'Wavetable', group: 'Wavetable', offset: 0, size: 1, options: Array.from({ length: 32 }, (_, i) => [32 + i, `${33 + i}`]),
  help: 'Where the Pro 3 keeps it: Osc 3 Shape lists it under this number (33-64; 1-32 are the factory tables).', get: (d) => d[0], set: (d, v) => { d[0] = v; } }];

// ------------------------------------------------------------------ play lists (5D request, 5C reply and message)
// 320 bytes: for List 1-4, Set 1-10, place 1-4 a bank (0-7) and a program (0-127), at 2 (place + 4 (set + 10 list)) (RAM
// 0x8867738A; the play list screen 0x8841786C loads each place's program and its drawing 0x8840F7F8 prints "U1".."U4",
// "F5".."F8" (the letter, then bank + 1), "P ", the program number, "List n", "Set n"; the flash 0x2FA000 holds them as
// 32-bit words: stored by 0x8840CEBC, read at start-up by 0x8840CF48). The OS answers 5D with them (0x88406380; also
// Global > Dump Playlists). Its SysEx input collects every data byte into a 32 KB ring (0x88408D04 into 0x88658CA0; the
// header parse sets the ring's indices to 0, so a message's data start at its byte 0) and parses a 5C after only 128 of
// them (0x88408DB0: 0x80), while the receiver 0x884063CA reads 320 from the ring (a bank over 7 -> 0, a program with bit
// 7 -> 0) and stores them at once: one 5C sets bytes 0-127 and takes 128-319 from what the ring held there. The bytes
// after still go into the ring up to the F7, and the next message only resets the indices (0x88408E34), so a second 5C
// finds the first one's 128-319 there: the editor sends the 5C twice, and the complete dump asks for the play lists
// twice, so sending it back does too. Checked in the emulator (check_pro3.mjs part 9).
export const PL_SIZE = 320;
export const requestPlaylists = () => [0xf0, DSI, ID, 0x5d, 0xf7];
export const playlistsFrame = (d) => [0xf0, DSI, ID, 0x5c, ...Array.from(d.subarray(0, PL_SIZE), (x) => x & 0x7f), 0xf7];
export const isPlaylists = (raw) => ours(raw) && raw[3] === 0x5c && raw.length === 4 + PL_SIZE + 1;
export const playlistAt = (list, set, pos) => 2 * (pos + 4 * (set + 10 * list));
/** The OS's own play lists before any is edited (the 5D reply of an empty unit, 0x88426660): list L holds bank L,
 *  programs 1-40. */
export const playlistsInit = () => { const d = new Uint8Array(PL_SIZE); for (let l = 0; l < 4; l++) for (let k = 0; k < 40; k++) { d[2 * (40 * l + k)] = l; d[2 * (40 * l + k) + 1] = k; } return d; };
/** What one 5C leaves (0x884063CA): its data bytes 0-127, then bytes 128-319 of the input ring (`held`: what the ring
 *  holds there: the 5C before, the tail of a longer message, or 0 after start-up); a bank over 7 and a program with bit 7
 *  become 0. */
export function takePlaylists(sent, held = new Uint8Array(PL_SIZE - 128)) {
  const d = new Uint8Array(PL_SIZE);
  for (let i = 0; i < PL_SIZE; i++) { const x = i < 128 ? sent[i] : held[i - 128] ?? 0; d[i] = i & 1 ? (x & 0x80 ? 0 : x) : x > 7 ? 0 : x; }
  return d;
}
/** The messages that set every play list: the 5C twice (the second takes bytes 128-319 from the first). */
export const playlistsMessages = (d) => [playlistsFrame(d), playlistsFrame(d)];
/** The play list screen's bank texts (0x8840F7F8: "U" or "F", then the bank's number + 1). */
const PL_BANKS = Array.from({ length: 8 }, (_, b) => [b, `${b < 4 ? 'U' : 'F'}${b + 1}`]);
const PLAYLIST_PARAMS = Array.from({ length: 10 }, (_, set) => Array.from({ length: 4 }, (__, list) => Array.from({ length: 4 }, (___, pos) => {
  const at = playlistAt(list, set, pos), g = `Set ${set + 1}`, k = `${set + 1}_${list + 1}_${pos + 1}`;
  return [
    { key: `plb${k}`, label: `List ${list + 1} Bank ${pos + 1}`, group: g, offset: at, size: 1, options: PL_BANKS,
      help: `The bank of program ${pos + 1} in List ${list + 1} of Set ${set + 1}, as the Pro 3's play list screen names it (it calls the factory banks F5-F8).`,
      get: (d) => d[at], set: (d, v) => { d[at] = v; } },
    { key: `plp${k}`, label: `List ${list + 1} Program ${pos + 1}`, group: g, offset: at + 1, size: 1,
      ...programList({ object: 'program', count: 128, label: (v) => `P${v + 1}`, bankOf: (d) => d[at] }), get: (d) => d[at + 1] & 127, set: (d, v) => { d[at + 1] = v & 127; } },
  ];
}))).flat(3);
const PFAMILY = 'sequential-pro3-playlists';
const playlistsToCommon = (d) => ({ model: COMMON_MODEL, kind: 'playlist', name: 'Play lists', extra: { family: PFAMILY, model: PFAMILY, playlists: toBase64(d.subarray(0, PL_SIZE)), match: hashBytes(d.subarray(0, PL_SIZE)) } });
function playlistsFromCommon(c, base) {
  const r = emptyReport();
  const d = Uint8Array.from(base || playlistsInit());
  if (c?.extra?.family === PFAMILY && c.extra.playlists) {
    const s = fromBase64(c.extra.playlists).subarray(0, PL_SIZE);
    d.set(takePlaylists(s, s.subarray(128))); // as the Pro 3 keeps them (banks 0-7, programs 0-127)
    r.mapped.push('every play list (same family)');
    return { data: d, report: r };
  }
  r.dropped.push('no Pro 3 play lists in the source');
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ demo mode
const MTS_LAST = 4 + TUNING_SIZE - 1; // a tuning dump's last data byte from its 7E (7E <id> 08 01, then the 401 bytes)
function simulate() {
  // ring: the first 406 bytes of the OS's SysEx input ring 0x88658CA0 (what a 5C takes its bytes 128-319 from, and a
  // tuning dump its last byte, ring[404]): a Pro 3 message's data land from ring[0] on (wrapping at 32 KB), an identity
  // request's or tuning dump's bytes from its 7E on (the OS rejects other universal messages after 3 bytes)
  const st ={ edit: initProgram(), slots: new Map(), globals: initGlobals(), tunings: Array.from({ length: 64 }, () => tuningInit()), playlists: playlistsInit(), wavetables: new Map(), ring: new Uint8Array(MTS_LAST + 2) };
  const slot = (b, p) => st.slots.get(`${b}:${p}`) || (() => { const d = initProgram(); setName(d, `Basic P${p + 1}`); return d; })();
  const collect = (data) => { for (let i = 0; i < data.length; i++) if ((i & 0x7fff) < st.ring.length) st.ring[i & 0x7fff] = data[i]; };
  return {
    state: st,
    handle(b) {
      const held = st.ring[MTS_LAST]; // a tuning dump's last byte, read before it arrives
      if (b?.[0] === 0xf0 && (b[1] === 0x7e || b[1] === 0x7f)) collect(b.slice(1, b[3] === 0x06 || b[3] === 0x08 ? -1 : 4));
      if (isIdentityRequest(b)) return [identityReply(0x7f)];
      if (isTuning(b)) { const { slot: t, data } = decodeTuning(b); if (t >= 1 && t <= 64) { st.tunings[t - 1] = takeTuning(data, held); st.globals[23] = t; } return null; }
      if (!ours(b)) return null;
      if (isPlaylists(b)) { st.playlists = takePlaylists(b.slice(4, -1), st.ring.subarray(128)); collect(b.slice(4, -1)); return null; }
      if ([0x02, 0x03, 0x6a].includes(b[3])) collect(b.slice(4, -1));
      if (b[3] === 0x05) return [programFrame(slot(b[4], b[5]), b[4], b[5])];
      if (b[3] === 0x06) return [editFrame(st.edit)];
      if (b[3] === 0x0e) return [globalsFrame(st.globals)];
      if (b[3] === 0x5d) return [playlistsFrame(st.playlists)];
      if (b[3] === 0x6a) { for (const t of decodeWavetables(b) || []) st.wavetables.set(t[0], t); return null; }
      if (b[3] === 0x4e) st.slots.set(`${b[4]}:${b[5]}`, Uint8Array.from(st.edit));
      if (isProgram(b)) st.slots.set(`${b[4]}:${b[5]}`, decodeProgram(b).data);
      if (isEdit(b)) st.edit = decodeProgram(b).data;
      return null;
    },
  };
}

const describe = (raw) => {
  if (isTuning(raw)) { const { slot, data } = decodeTuning(raw); return `Pro 3 alternative tuning ${slot} ${tuningName(data)}`; }
  if (!ours(raw)) return null;
  if (isProgram(raw)) return `Pro 3 program ${progLabel(raw[4], raw[5])} ${nameOf(decodeProgram(raw).data)}`;
  if (isEdit(raw)) return `Pro 3 edit buffer ${nameOf(decodeProgram(raw).data)}`;
  if (raw[3] === 0x6a) { const t = decodeWavetables(raw); if (t) return `Pro 3 wavetable ${t[0][0] + 1} ${wavetableName(t[0])}${t.length > 1 ? ` (+${t.length - 1})` : ''}`; }
  return { 0x05: 'Pro 3 program request', 0x06: 'Pro 3 edit buffer request', 0x0e: 'Pro 3 globals request', 0x0f: 'Pro 3 globals', 0x4e: 'Pro 3 write edit buffer',
    0x5c: 'Pro 3 play lists', 0x5d: 'Pro 3 play lists request', 0x6a: 'Pro 3 wavetable', 0x7c: 'Pro 3 OS update' }[raw[3]] ?? null;
};

export default {
  simulate,
  unitSetup: [dsiSysex('GLOBAL, item 10', 'MIDI Sysex Enable'), dsiCable('MIDI Sysex Cable', 'MIDI Port or USB, the port in use', 'GLOBAL, item 11'),
    dsiParam('MIDI Param Receive', 'NRPN', 'GLOBAL, item 8'), dsiControl('MIDI Control Enable', 'GLOBAL, item 9')],
  coverage: 'Edits the Pro 3 programs: the sound\'s parameters with the ranges, defaults and screen texts of its own OS 1.2.1.0 (three oscillators with octave, fine tune, shape, shape mod, slop, glide, key follow, wave reset and sync, Osc 3\'s 64 wavetables and LFO mode, the mixer and external input, the three filters with drive and key amount, feedback, distortion and grunge, paraphonic mode, four envelopes with delay, velocity and loop, three LFOs, the 32-slot mod matrix, two effects with their types and sync, panning, volume, BPM, key mode, swing, scale, patch morphing, the arpeggiator), the sequencer (16 tracks with destinations, mute, key transpose and length; four 16-step sequences with values, velocities, durations, rests, ties and ratchets, one card each as a step grid and a tracker with the step screen\'s texts, notes typed as numbers, hex or names; play mode, direction, chain) and the 20-character name, live by NRPN (chain places and track destinations as the whole edit buffer); reads and stores the 1024 programs (writes to the user banks); the 53 globals; writes the 64 alternative tunings (MIDI Tuning Standard) and user wavetables 33-64 (from Wavetable Generator files); reads and writes the play lists (10 sets of 4 lists); keeps them in the Branch Library; the Generator page (genetics: mix, morph, mutate, random; the morpher with a pad; the patch maker).',
  sysex: { manufacturer: [DSI], deviceIdDefault: 0 },
  identity: isIdentity,
  describeIdentity: (raw) => (isIdentity(raw) ? `Pro 3 (main OS ${raw[10]}.${raw[11]}.${raw[12]})` : null),
  minGap: 15,
  sendItems: true, // the Branch Library sends each tuning item twice even when a whole entry is selected (librarian.js)
  recognise: (raw) => isProgram(raw) || isEdit(raw) || isTuning(raw) || isPlaylists(raw) || isWavetable(raw),
  isOwn: (raw) => (raw?.[0] === 0xf0 && raw[1] === DSI && raw[2] === ID) || isTuning(raw),
  isRequest: (raw) => ours(raw) && [0x05, 0x06, 0x0e, 0x5d].includes(raw[3]),
  // the shared wavetable tools (core/wavetable/hook.js) on the user wavetables 33-64 (send only)
  wavetables: pro3Wavetables({ wavetableFrame, decodeWavetables }),
  describe,
  libraryItems: (msgs) => msgs.flatMap((m, i) => {
    if (isProgram(m) || isEdit(m)) { const r = decodeProgram(m); return [{ key: String(i), label: r.bank != null ? `Program ${progLabel(r.bank, r.prog)}` : 'Edit buffer', name: nameOf(r.data), object: 'program', data: r.data, msgs: [m] }]; }
    // a tuning goes twice to be taken whole (the editor's .syx holds it twice: one item)
    if (isTuning(m)) { const it = tuningItem(msgs, i, TWICE); return it ? [it] : []; }
    // play lists: the 5C goes twice to be taken whole (a complete dump holds the reply twice: one item)
    if (isPlaylists(m)) {
      if (i > 0 && isPlaylists(msgs[i - 1]) && msgs[i - 1].join() === m.join()) return [];
      const d = Uint8Array.from(m.slice(4, -1));
      return [{ key: String(i), label: 'Play lists', name: 'Play lists', object: 'playlist', data: takePlaylists(d, d.subarray(128)), msgs: [m, m] }];
    }
    if (m?.[3] === 0x6a) return (decodeWavetables(m) || []).map((t, k) => ({ key: `${i}.${k}`, label: `Wavetable ${t[0] + 1}`, name: wavetableName(t), object: 'wavetable', data: t, msgs: [wavetableFrame(t)] }));
    return [];
  }),
  objects: [
    {
      key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PROGRAM_SIZE, init: initProgram, params: PARAMS, cols: 3, layout: LAYOUT, sections: SECTIONS, groupInfo: GROUP_INFO,
      name: nameOf,
      nameField: { length: NAME_LENGTH, help: '20 characters, ASCII 32-126', get: nameOf, set: (d, t) => setName(Uint8Array.from(d), t),
        send: (d, ctx) => Array.from({ length: NAME_LENGTH }, (_, i) => nrpn(ch(ctx), NAME_AT + i, d[NAME_AT + i])).flat() },
      request: () => requestEdit(), match: isEdit, decode: (raw) => decodeProgram(raw).data,
      sendParam: (p, v, data, ctx) => (p.nrpn == null || p.readOnly || p.dynamic?.(data)?.readOnly ? null : p.send ? p.send(v, ctx, data) : nrpn(ch(ctx), p.nrpn, p.get ? p.get(data) : data[p.offset])),
      sendAll: { label: 'Send to the edit buffer', build: (data) => editFrame(data) },
      warning: () => 'Live changes need MIDI Param Receive set to NRPN on the Pro 3 and MIDI Control Enable on.',
      toSyx: (data) => editFrame(data),
      fromSyx: (msgs) => { for (const m of msgs) if (isProgram(m) || isEdit(m)) return decodeProgram(m).data; return null; },
      slots: {
        label: 'Programs', banks: BANKS, count: 128, slotLabel: progLabel, needs: 'reply',
        fetch: (api, b, i) => api.request(requestProgram(b, i), (raw) => isProgram(raw) && raw[4] === b && raw[5] === i, (raw) => decodeProgram(raw).data),
        fetchName: (api, b, i) => api.request(requestProgram(b, i), (raw) => isProgram(raw) && raw[4] === b && raw[5] === i, (raw) => nameOf(decodeProgram(raw).data)),
        store: (b, i, ctx, data) => programFrame(data, b, i),
        recall: (b, i, ctx) => [[0xb0 | (ch(ctx) & 15), 0x20, b], [0xc0 | (ch(ctx) & 15), i]], // CC 32 = bank 0-7 (the guide's 1-8 is one high)
        writable: (b) => b < 4,
        note: () => 'Edit reads a program; Store writes the editor\'s program into a user bank; Play selects it (bank select CC 32, then the program change). The factory banks are read only.',
      },
      toCommon, fromCommon,
      generator: GENERATOR,
    },
    {
      key: 'tuning', page: 'Alt Tunings', icon: '♯', label: 'Alternative tuning', size: TUNING_SIZE, init: tuningInit, params: TUNING_PARAMS, cols: 4, layout: TUNING_LAYOUT,
      name: tuningName,
      nameField: { length: 16, help: '16 characters, ASCII 32-126 (the Pro 3 shows it in the Scale lists)', get: tuningName, set: (d, t) => setTuningName(Uint8Array.from(d), t) },
      notLive: true,
      warning: () => 'The Pro 3 cannot send its alternative tunings back. Send writes this tuning into the chosen slot and selects it as the global Scale.',
      groupInfo: {
        Slot: { note: 'Sent twice: the Pro 3 reads the end of a tuning from the first copy.' },
        'Alt Tuning': { note: 'Each key\'s pitch as a note and cents above it (MIDI Tuning Standard: 1/16384 of a semitone). Middle C is note 60.' },
      },
      sendAll: { label: 'Send to the slot', title: 'Writes this tuning into its slot on the Pro 3 and selects it. The tuning goes out twice: from the first copy the Pro 3 keeps all but the very end (a tiny part of the top key\'s pitch), and the second copy completes it. The Pro 3 then shows "Received 2 sysex messages".',
        build: (data) => tuningMessages(data, TWICE) },
      actions: TUNING_PRESETS.map(([label, title, make]) => ({ label, title: `${title} (not sent until you press Send to the slot)`, run: (api) => api.setData(make(api.data)) })),
      toSyx: (data) => tuningMessages(data, TWICE).flat(),
      fromSyx: (msgs) => { for (const m of msgs) if (isTuning(m)) return decodeTuning(m).data; return null; },
      patchKinds: ['tuning', 'microtuning', 'microtune-oct', 'microtune-full', 'temperament'],
      toCommon: tuningToCommon, fromCommon: tuningFromCommon,
    },
    {
      key: 'wavetable', page: 'Wavetables', icon: '∿', label: 'Wavetable', size: WT_SIZE, init: wavetableInit, params: WAVETABLE_PARAMS, cols: 2,
      name: wavetableName,
      nameField: { length: WT_NAME, help: '8 characters, ASCII 32-126 (the Pro 3 shows it in Osc 3 Shape)', get: wavetableName, set: (d, t) => setWavetableName(Uint8Array.from(d), t) },
      notLive: true,
      warning: () => 'Open a wavetable file (a .syx from Sequential\'s Wavetable Generator or its add-on wavetables), pick the slot and the name, and send it. The Pro 3 cannot send its wavetables back.',
      groupInfo: { Wavetable: { note: '16 waves, 96 KB of samples, kept as the file holds them.' } },
      sendAll: { label: 'Send to the slot', title: 'Writes this wavetable into its slot on the Pro 3', build: (data) => wavetableFrame(data) },
      toSyx: (data) => wavetableFrame(data),
      fromSyx: (msgs) => { for (const m of msgs) { const t = m?.[3] === 0x6a && decodeWavetables(m); if (t) return t[0]; } return null; },
      patchKinds: ['wavetable'],
      toCommon: wavetableToCommon, fromCommon: wavetableFromCommon,
    },
    {
      key: 'playlist', page: 'Play Lists', icon: '☰', label: 'Play lists', size: PL_SIZE, init: playlistsInit, params: PLAYLIST_PARAMS, cols: 4, namesFrom: ['program'],
      layout: Array.from({ length: 10 }, (_, k) => ({ group: `Set ${k + 1}` })),
      name: () => 'Play lists',
      notLive: true,
      request: () => requestPlaylists(), match: isPlaylists, decode: (raw) => Uint8Array.from(raw.slice(4, -1)),
      // the Pro 3 sends them on its own too (Global > Dump Playlists)
      receive: (raw) => (isPlaylists(raw) ? Uint8Array.from(raw.slice(4, -1)) : null),
      warning: () => 'Each set holds four lists of four programs (the Pro 3\'s Play List button). Changes go to the Pro 3 when you press Send.',
      sendAll: { label: 'Send to the Pro 3', title: 'Writes all play lists into the Pro 3. The message goes out twice: from the first one the Pro 3 keeps only List 1 and the start of List 2, and the second one completes them. The Pro 3 then shows "Received 2 sysex messages".', build: (data) => playlistsMessages(data) },
      toSyx: (data) => playlistsMessages(data).flat(),
      fromSyx: (msgs) => { for (const m of msgs) if (isPlaylists(m)) { const d = Uint8Array.from(m.slice(4, -1)); return takePlaylists(d, d.subarray(128)); } return null; },
      patchKinds: ['playlist'],
      toCommon: playlistsToCommon, fromCommon: playlistsFromCommon,
    },
    {
      key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: GLOBAL_COUNT, init: initGlobals, params: GLOBALS, cols: 2,
      layout: ['General', 'MIDI', 'CV', 'Calibration'].map((group) => ({ group })),
      name: () => '',
      request: () => requestGlobals(), match: isGlobals, decode: decodeGlobals,
      sendParam: (p, v, data, ctx) => (p.nrpn != null && !p.readOnly ? nrpn(ch(ctx), p.nrpn, v) : null),
      warning: () => 'The Pro 3 sends its globals on request and takes them as NRPN changes: each change here is sent as one.',
    },
  ],
  requests: [
    { label: 'Edit buffer', bytes: () => requestEdit(), needs: 'reply' },
    { label: 'Globals', bytes: () => requestGlobals(), needs: 'reply' },
    { label: 'Play lists', bytes: () => requestPlaylists(), needs: 'reply' },
  ],
  fullDump: [
    ...BANKS.flatMap(([b, label]) => Array.from({ length: 128 }, (_, i) => ({ label: `Program ${progLabel(b, i)}`, bytes: () => requestProgram(b, i), expect: 1, timeout: 3000, seconds: 0.3,
      accept: (raw) => isProgram(raw) && raw[4] === b && raw[5] === i, entry: label }))),
    { label: 'Globals', bytes: () => requestGlobals(), expect: 1, timeout: 3000, seconds: 0.1, accept: isGlobals },
    // asked twice: sending the dump back then sends the 5C twice, which the Pro 3 takes whole
    { label: 'Play lists', bytes: () => [requestPlaylists(), requestPlaylists()], expect: 2, timeout: 3000, seconds: 0.3, accept: isPlaylists },
  ],
};

export const _test = { DEFAULT, MAX, simulate, toCommon, fromCommon, identityReply, tuningToCommon, tuningFromCommon, wideSteps, wavetableToCommon, wavetableFromCommon, playlistsToCommon, playlistsFromCommon, wtChecksum };
