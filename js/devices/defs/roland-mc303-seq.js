// Roland MC-303: the sequencer section (queue row 56). The six tables the unit sends on request (owner's manual
// p.106 / 112 gives only the requests) and the user patterns, as found on the unit, in the OS (prog103.bin: the
// power-on checks of each RAM table give the ranges) and in the manual's chapters. docs/devices/roland-mc303.md,
// "Stage 2 session 4", names every byte and says which ones still wait for the user's check at the unit.
//
// The unit takes these tables only while it waits for a bulk dump (SHIFT + FUNC + pad 16, then SELECT ▶; manual
// p.79). It stores each record as it arrives and keeps everything it is not sent (the manual says receiving erases
// the user patterns and songs: on the unit it does not, row 56j), so the editor sends only the changed records, paced
// (sendGap), guided (roland-mc303.js sendSequencer). Reading is free, but reading a pattern setup or a variation loads
// that pattern's part settings into the sound module (def.groove.afterRead puts them back).
//
// A pattern reference (5 bytes): kind (0 preset pattern A-C, 1 RPS phrase E-I, 3 variation L-Q, 4 user pattern U;
// the OS's check F96522 allows only these), then the number in four nibbles (0-based within the kind).

import { dt1, parseDt1, checksum, addrToInt, intToAddr } from '../../core/midi/roland.js';
import { PRESETS, presetLabel, RHYTHM_SETS } from './roland-mc303-lists.js';
import { TONES, toneLabel } from './roland-mc303-lists.js';

export const MODEL = [0x00, 0x03];
const pad2 = (n) => String(n).padStart(2, '0');
const nib = (v, n) => Array.from({ length: n }, (_, i) => (v >> (4 * (n - 1 - i))) & 15);
const fromNib = (a) => a.reduce((v, x) => (v << 4) | (x & 15), 0);
const named = (list, from = 0) => list.map((l, i) => [i + from, l]);

// ------------------------------------------------------------------ pattern references
export const KIND = { PRESET: 0, PHRASE: 1, VARIATION: 3, USER: 4 };
const PRESET_PATTERNS = PRESETS.filter((p) => p.kind === 'pattern');
const PHRASES = PRESETS.filter((p) => p.kind === 'rps');
export const KIND_COUNT = { 0: PRESET_PATTERNS.length, 1: PHRASES.length, 3: 300, 4: 50 };

/** The display text of a reference, as the MC-303 shows its bank and number (A-01, E-01, L-01, U-01) plus a name. */
export function refLabel(kind, n) {
  if (kind === KIND.PRESET) return PRESET_PATTERNS[n] ? presetLabel(PRESET_PATTERNS[n]) : `Preset ${n + 1}`;
  if (kind === KIND.PHRASE) return PHRASES[n] ? presetLabel(PHRASES[n]) : `Phrase ${n + 1}`;
  if (kind === KIND.VARIATION) return `${'LMNOPQ'[Math.floor(n / 50)] ?? '?'}-${pad2((n % 50) + 1)} Variation`;
  if (kind === KIND.USER) return `U-${pad2(n + 1)} User pattern`;
  return `Kind ${kind} / ${n}`;
}
/** One number for a reference (for lists): kind * 1000 + number. */
export const refValue = (kind, n) => kind * 1000 + n;
export const refOf = (v) => ({ kind: Math.floor(v / 1000), n: v % 1000 });
/** Every reference a song or a pattern set may hold: [[value, label]]. */
export function refChoices(kinds = [0, 1, 3, 4]) {
  return kinds.flatMap((k) => Array.from({ length: KIND_COUNT[k] }, (_, n) => [refValue(k, n), refLabel(k, n)]));
}
const readRef = (d, o) => ({ kind: d[o], n: fromNib(d.subarray ? d.subarray(o + 1, o + 5) : d.slice(o + 1, o + 5)) });
const writeRef = (d, o, { kind, n }) => { d[o] = kind & 0x7f; d.set(nib(n, 4), o + 1); };

// A reference as one list parameter over its 5 bytes (kind byte, four nibbles of the number).
function refParam(key, label, offset, extra = {}) {
  return {
    key, label, offset, size: 5, control: 'list', ...extra,
    get: (d) => { const r = readRef(d, offset); return refValue(r.kind, r.n); },
    set: (d, v) => writeRef(d, offset, refOf(v)),
    dynamic: (d) => { const r = readRef(d, offset); const v = refValue(r.kind, r.n); const list = REF_CHOICES; return { options: list.some(([x]) => x === v) ? list : [...list, [v, refLabel(r.kind, r.n)]] }; },
  };
}
const REF_CHOICES = refChoices();

// ------------------------------------------------------------------ the tables: sizes and addresses
// Each object keeps the data bytes as the unit sends them (one byte per address), record after record.
export const VAR = { aa: 0x10, count: 300, size: 13 };
export const RPS = { aa: 0x11, sets: 30, pads: 16, size: 6 };
export const PSET = { aa: 0x12, sets: 30, pads: 16, size: 11 };
export const SSET = { aa: 0x13, count: 10, size: 10 };
export const PSU = { aa: 0x14, count: 50, header: 21, part: 20, size: 21 + 8 * 20 };
export const SONG = { aa: 0x15, count: 10, step: 8, maxSteps: 999 };
export const USER = { aa: 0x40, count: 50 };

// The pattern parts in the order the pattern setup keeps them (the data ROM's PTIF records and the OS's check
// F95FF8: parts 1-7, then R; part R's tone must be one of the rhythm sets).
export const SETUP_PARTS = ['1', '2', '3', '4', '5', '6', '7', 'R'];

// ------------------------------------------------------------------ texts from the manual's screens
// Arpeggio styles (manual p.38-39; the OS's display texts 1-4 1-6 1-8 1.12 1.16 1.32 Pot GL5 5-A 5-b 5-C ECo b5.1-b5.4
// rG.1-rG.5 3FG 5tr Pno CLA 3b.1 3b.2 rEG PEr HrP 5Hn b.. rdN LtL).
export const ARP_STYLES = ['1/4', '1/6', '1/8', '1/12', '1/16', '1/32', 'PORTAMENTO', 'GLISSANDO', 'SEQUENCE A', 'SEQUENCE B',
  'SEQUENCE C', 'ECHO', 'SYN BASS', 'HEAVY SLAP', 'LIGHT SLAP', 'WALK BASS', 'RHYTHM GTR 1', 'RHYTHM GTR 2', 'RHYTHM GTR 3',
  'RHYTHM GTR 4', 'RHYTHM GTR 5', '3 FINGER', 'STRUMMING GTR', 'PIANO BACKING', 'CLAVI CHORD', 'WALTZ', 'SWING WALTZ',
  'REGGAE', 'PERCUSSION', 'HARP', 'SHAMISEN', 'BOUND BALL', 'RANDOM', 'LIMITLESS'];
// Motif 1-34 and beat pattern 1-73 (manual p.40-41)
const MOTIFS = ['SINGLE UP', 'SINGLE DOWN', 'SINGLE UP&DN', 'SINGLE RANDOM', 'DUAL UP', 'DUAL DOWN', 'DUAL UP&DN', 'DUAL RANDOM',
  'NOTE ORDER', 'GLISSANDO', 'CHORD', ...[1, 2, 3, 4, 5].map((i) => `BASS+CHORD ${i}`), ...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => `BASS+UP ${i}`),
  ...[1, 2, 3].map((i) => `BASS+RND ${i}`), ...[1, 2, 3, 4, 5, 6].map((i) => `TOP+UP ${i}`), 'BASS+UP+TOP'];
const BEATS = ['1/4', '1/6', '1/8', '1/12', ...[1, 2, 3].map((i) => `1/16 ${i}`), ...[1, 2, 3].map((i) => `1/32 ${i}`),
  ...Array.from({ length: 11 }, (_, i) => `PORTA ${i + 1}`), ...Array.from({ length: 7 }, (_, i) => `SEQ-A ${i + 1}`),
  ...Array.from({ length: 4 }, (_, i) => `SEQ-B ${i + 1}`), 'SEQ-C 1', 'SEQ-C 2', 'ECHO 1', 'ECHO 2', 'ECHO 3',
  ...Array.from({ length: 16 }, (_, i) => `MUTE ${i + 1}`), ...Array.from({ length: 8 }, (_, i) => `STRUM ${i + 1}`),
  'REGGAE 1', 'REGGAE 2', 'REF 1', 'REF 2', 'PERC 1', 'PERC 2', 'PERC 3', 'PERC 4', 'WALKBS', 'HARP', 'BOUND', 'RANDOM'];
// The effect types a song stores (the sound module's reverb / chorus macros, 40 01 30 / 38)
const REVERB_TYPES = ['Room 1', 'Room 2', 'Room 3', 'Hall 1', 'Hall 2', 'Plate', 'Delay', 'Panning Delay'];
const CHORUS_TYPES = ['Chorus 1', 'Chorus 2', 'Chorus 3', 'Chorus 4', 'Feedback Chorus', 'Flanger', 'Short Delay', 'Short Delay (FB)'];
// The PART buttons in rhythm mute mode (manual p.16): R BD, 1 SD, 2 HH, 3 CLP, 4 CYM, 5 TOM/PERC, 6 HIT, 7 OTHERS
export const RHYTHM_GROUPS = ['BD', 'SD', 'HH', 'CLP', 'CYM', 'TOM/PERC', 'HIT', 'OTHERS'];
const RPS_PARTS = [[1, 'P-R'], [2, 'P-1'], [3, 'P-2'], [4, 'P-3'], [5, 'P-4'], [6, 'P-5'], [7, 'P-6'], [8, 'P-7']];
const OFFON = named(['OFF', 'ON']);
const signed = (c) => (v) => `${v - c > 0 ? '+' : ''}${v - c}`;
// PANPOT 00 is RND (random pan: the RANDOM PAN button, manual p.22; GS 40 1x 1C = 00)
const PAN = (v) => (v === 0 ? 'RND' : v === 64 ? '0 (center)' : v < 64 ? `L${64 - v}` : `R${v - 64}`);
const tempoText = (v) => `${(v / 100).toFixed(2)} BPM`;

// Tone list for a pattern part (CC#0 * 256 + PC, as the sound module part's Tone) and the rhythm sets for part R
const TONE_OPTIONS = TONES.map((t) => [t.cc0 * 256 + t.pc - 1, toneLabel(t)]);
const SET_OPTIONS = RHYTHM_SETS.map((s) => [0x40 * 256 + s.pc - 1, `${pad2(s.n)} ${s.name} (${s.text})`]);

// ------------------------------------------------------------------ parameters of each table
// The mutes of a variation and of a pattern setup (bytes 05-12, two words in four nibbles each, high first), as a
// pattern made at the unit showed (U-50 with parts 2 and 3 and the rhythm group SD muted, Pattern Setup Write and
// Variation Write: 0006 and 00FD in both): word A the part mute, one bit a part by its code in the pattern data (bit 0-6
// parts 1-7, bit 9 part R; set = muted); word B's low byte the rhythm mute (the PART buttons in rhythm mute: bit 0 BD
// ... 7 OTHERS; set = plays). The other bits are kept as read (word A's bits 7, 8 and 10-15, word B's high byte: FF in
// the factory variations and empty patterns, 00 after the writes at the unit).
const MUTE_PARTS = [['R', 9], ...[1, 2, 3, 4, 5, 6, 7].map((p) => [String(p), p - 1])];
function muteParams(k, o, section) {
  const out = MUTE_PARTS.map(([p, bit]) => ({ key: `${k}_pm${p}`, label: `Part ${p}`, offset: o + 5, nibbles: 4, shift: bit, bits: 1, options: named(['Plays', 'Muted']), control: 'switch', section, group: 'Part mute', help: `Muted: part ${p} stays silent when this plays (the PART MUTE buttons).` }));
  out.push({ key: `${k}_pmx`, label: 'Other part mute bits', offset: o + 5, nibbles: 4, input: 'number', min: 0, max: 0xffff, readOnly: true, format: (x) => (x & 0xfd80).toString(16).toUpperCase().padStart(4, '0'), section, group: 'Part mute', help: 'Bits of no part (7, 8, 10-15), kept as read.' });
  RHYTHM_GROUPS.forEach((g, b) => out.push({ key: `${k}_rm${b}`, label: `Rhythm ${g}`, offset: o + 9, nibbles: 4, shift: b, bits: 1, options: named(['Muted', 'Plays']), control: 'switch', section, group: 'Rhythm mute', help: 'The rhythm instruments of this PART button (Rhythm Set List) play or are muted.' }));
  out.push({ key: `${k}_rmx`, label: 'Rhythm mute high byte', offset: o + 9, nibbles: 2, input: 'number', min: 0, max: 255, readOnly: true, format: (x) => x.toString(16).toUpperCase().padStart(2, '0'), section, group: 'Rhythm mute', help: 'FF in the factory variations and empty patterns, 00 after a write at the MC-303; kept as read.' });
  return out;
}
/** Variation patterns L-01..Q-50 (10 vv vv 00, 13 bytes; RAM A1:A226, 8 bytes each). */
export function variationParams() {
  const out = [];
  for (let v = 0; v < VAR.count; v++) {
    const o = v * VAR.size, section = `v${v}`;
    out.push(refParam(`v${v}_ref`, 'Original pattern', o, { section, group: 'Variation', help: 'The pattern this variation plays (its notes and setup); a variation keeps only the mutes.' }));
    out.push(...muteParams(`v${v}`, o, section));
  }
  return out;
}

/** RPS sets 1-30 (11 ss pp 00, 6 bytes a pad): the pattern and the part a pad plays. */
export function rpsParams() {
  const out = [];
  for (let s = 0; s < RPS.sets; s++) for (let p = 0; p < RPS.pads; p++) {
    const o = (s * RPS.pads + p) * RPS.size, section = `s${s}`;
    out.push(refParam(`r${s}_${p}_ref`, `Pad ${p + 1} pattern`, o, { section, group: `Pad ${p + 1}`, pad: p, help: 'What this pad plays while a pattern plays (RPS SET on): a preset RPS phrase E-01..I-11, or one part of a pattern (the part below).' }));
    out.push({ key: `r${s}_${p}_part`, label: `Pad ${p + 1} part`, offset: o + 5, options: RPS_PARTS, section, group: `Pad ${p + 1}`, pad: p, help: 'The part of the pattern whose phrase the pad plays (P-R the rhythm part).' });
  }
  return out;
}

/** Pattern sets 1-30 (12 ss pp 00, 11 bytes a pad): the pattern of each pad; the set's arpeggio settings (sent with
 * every pad, the same on each). */
export function patternSetParams() {
  const out = [];
  for (let s = 0; s < PSET.sets; s++) {
    const section = `s${s}`, o0 = s * PSET.pads * PSET.size;
    for (let p = 0; p < PSET.pads; p++) out.push(refParam(`p${s}_${p}`, `Pad ${p + 1}`, o0 + p * PSET.size, { section, group: 'Pads', pad: p, help: 'The pattern this pad selects (PTN SET on): it plays next, so patterns are switched live by pad.' }));
    const arp = [
      ['style', 'Arpeggio style', 5, { options: named(ARP_STYLES), help: 'Selecting a style on the unit sets the motif, beat pattern, accent rate and shuffle rate to suit it.' }],
      ['motif', 'Motif', 6, { options: named(MOTIFS, 0).map(([v, l]) => [v, `${v + 1} ${l}`]), help: 'The order the notes of the held chord are played in.' }],
      ['beat', 'Beat pattern', 7, { options: named(BEATS, 0).map(([v, l]) => [v, `${v + 1} ${l}`]), help: 'The rhythm the arpeggio plays (note lengths and accents).' }],
      ['shuffle', 'Shuffle rate', 8, { min: 50, max: 90, format: (v) => `${v}%`, help: 'Backbeat timing: how late every second note comes (50% = straight).' }],
      ['accent', 'Accent rate', 9, { min: 0, max: 100, help: 'Expression: how strongly the beat pattern\'s accents sound.' }],
      ['octave', 'Octave range', 10, { min: 0x3d, max: 0x43, format: signed(64), help: 'The pitch range of the arpeggio: how many octaves up (+) or down (-) it climbs.' }],
    ];
    for (const [k, label, off, extra] of arp) {
      out.push({ key: `p${s}_${k}`, label, offset: o0 + off, ...extra, section, group: 'Arpeggio', arp: off,
        // the unit sends the set's settings with every pad: a change writes all 16
        set: (d, v) => { for (let p = 0; p < PSET.pads; p++) d[o0 + p * PSET.size + off] = v; } });
    }
  }
  return out;
}

/** Song setups 1-10 (13 nn 00 00, 10 bytes; RAM A1:CF76, the OS's check F96401: types 0-7, tempo 20.00-240.00). */
export function songSetupParams() {
  const out = [];
  for (let n = 0; n < SSET.count; n++) {
    const o = n * SSET.size, section = `s${n}`;
    out.push({ key: `s${n}_rt`, label: 'Delay/reverb type', offset: o, options: named(REVERB_TYPES), section, group: 'Delay/reverb' });
    out.push({ key: `s${n}_rl`, label: 'Reverb level', offset: o + 1, min: 0, max: 127, section, group: 'Delay/reverb' });
    out.push({ key: `s${n}_rti`, label: 'Reverb time', offset: o + 2, min: 0, max: 127, section, group: 'Delay/reverb' });
    out.push({ key: `s${n}_ct`, label: 'Flanger/chorus type', offset: o + 3, options: named(CHORUS_TYPES), section, group: 'Flanger/chorus' });
    out.push({ key: `s${n}_cl`, label: 'Chorus level', offset: o + 4, min: 0, max: 127, section, group: 'Flanger/chorus' });
    out.push({ key: `s${n}_cr`, label: 'Chorus rate', offset: o + 5, min: 0, max: 127, section, group: 'Flanger/chorus' });
    out.push({ key: `s${n}_tempo`, label: 'Tempo', offset: o + 6, nibbles: 4, min: 2000, max: 24000, format: tempoText, parse: (t) => Math.round(parseFloat(t) * 100), section, group: 'Song', help: 'The song plays at this tempo; the patterns\' own tempos are ignored.' });
  }
  return out;
}

// The LFO WAVE menu (SHIFT + pad 9; the screen's 5in rd1 rd2 5qU 5A tri): part byte 03 is the menu's position counted
// from 1 (on the unit, row 56j: SINE and TRIANGLE set and written read 1 and 6); the sound module part takes it as
// 40 1x 39 = byte 03 - 1. A value outside 1-6 (none seen) is shown and sent as read.
export const LFO_WAVE_OPTIONS = ['SINE', 'RANDOM1', 'RANDOM2', 'SQUARE', 'SAW', 'TRIANGLE'].map((l, i) => [i + 1, l]);
const hex4 = (x) => x.toString(16).toUpperCase().padStart(4, '0');
const parseHex = (t) => parseInt(String(t).trim(), 16);

/**
 * Pattern setups U-01..U-50 (14 nn 00 00 header, 14 nn 40-47 00 the parts; RAM A1:AB86, 184 bytes a pattern). The
 * header as the OS's receiver splits it (FA87CC: types 16h-1Bh, the parameters 5D, 60, 62-65 of FB72D0): byte 0 one
 * value 0-2, then four words of four nibbles: the tempo (07D0-5DC0), the part mute (A), the rhythm mute (B), words C
 * (bytes 13-16) and D (bytes 17-20).
 */
export function patternSetupParams() {
  const out = [];
  for (let n = 0; n < PSU.count; n++) {
    const o = n * PSU.size, section = `u${n}`;
    out.push({ key: `u${n}_h0`, label: 'Header byte 0', offset: o, input: 'number', min: 0, max: 2, section, group: 'Pattern', help: 'The MC-303 takes 0-2 here; 00 in every pattern, also after the writes at its panel (meaning not known). Kept as read.' });
    out.push({ key: `u${n}_tempo`, label: 'Tempo', offset: o + 1, nibbles: 4, min: 2000, max: 24000, format: tempoText, parse: (t) => Math.round(parseFloat(t) * 100), section, group: 'Pattern', help: 'The pattern\'s own tempo (20-240 BPM, 0.01 steps).' });
    out.push(...muteParams(`u${n}`, o, section));
    out.push({ key: `u${n}_wc`, label: 'Word C (bytes 13-16)', offset: o + 13, nibbles: 4, input: 'number', min: 0, max: 0xffff, format: hex4, parse: parseHex, section, group: 'Pattern', help: 'Hex. 0000 in every pattern read so far (meaning not known). Kept as read.' });
    out.push({ key: `u${n}_wd`, label: 'Word D (bytes 17-20)', offset: o + 17, nibbles: 4, input: 'number', min: 0, max: 0xffff, format: hex4, parse: parseHex, section, group: 'Pattern', help: 'Hex. 0001 in U-50 as made at the MC-303 on 2026-12-10, 0000 elsewhere; no panel action tried since sets it (meaning not known). Kept as read.' });
    SETUP_PARTS.forEach((pk, p) => {
      const po = o + PSU.header + p * PSU.part, group = `Part ${pk}`;
      const P = (k, label, off, extra) => out.push({ key: `u${n}_${pk}_${k}`, label, offset: po + off, section, group, part: pk, ...extra });
      P('tone', pk === 'R' ? 'Rhythm set' : 'Tone', 18, { size: 2, options: pk === 'R' ? SET_OPTIONS : TONE_OPTIONS, help: 'Bank select (CC#0) and program change of the part.' });
      P('level', 'Level', 11, { min: 0, max: 127 });
      P('pan', 'Panpot', 12, { min: 0, max: 127, format: PAN, help: '0 is RND (random pan, the RANDOM PAN button).' });
      P('rev', 'Delay/reverb part level', 15, { min: 0, max: 127 });
      P('cho', 'Flanger/chorus part level', 16, { min: 0, max: 127 });
      // the knobs (-50..+50); a stored value outside 0E-72 (some presets) is taken as the nearest end (L-12's decay 7Dh
      // loaded as 72h on the unit, row 56a)
      const KH = 'The MC-303 takes -50..+50; a stored value beyond acts as the nearest end.';
      P('cut', 'Cutoff', 4, { min: 0x0e, max: 0x72, format: signed(64), knob: 3, help: KH });
      P('res', 'Resonance', 5, { min: 0x0e, max: 0x72, format: signed(64), knob: 4, help: KH });
      P('atk', 'Envelope attack', 6, { min: 0x0e, max: 0x72, format: signed(64), knob: 5, help: KH });
      P('dcy', 'Envelope decay', 7, { min: 0x0e, max: 0x72, format: signed(64), knob: 6, help: KH });
      P('rel', 'Envelope release', 8, { min: 0x0e, max: 0x72, format: signed(64), knob: 7, help: KH });
      P('lrate', 'LFO rate', 9, { min: 0x0e, max: 0x72, format: signed(64), knob: 0, help: `The LFO knob with its LFO button on RATE. ${KH}` });
      P('lmod', 'LFO mod', 17, { min: 0, max: 127, help: 'How much the LFO moves the part (sent as CC 16, the part\'s CC1 controller).' });
      P('lpitch', 'LFO pitch', 0, { min: 0, max: 127, knob: 13, help: 'How much the LFO moves the pitch (the sound module part\'s CC1 LFO1 pitch depth, 40 2x 44).' });
      P('lfilter', 'LFO filter', 1, { min: 0, max: 127, knob: 14, help: 'How much the LFO moves the filter (CC1 LFO1 TVF depth, 40 2x 45).' });
      P('lamp', 'LFO amp', 2, { min: 0, max: 127, knob: 15, help: 'How much the LFO moves the level (CC1 LFO1 TVA depth, 40 2x 46).' });
      P('lwave', 'LFO wave', 3, { options: LFO_WAVE_OPTIONS, knob: 16, help: 'The LFO WAVE menu (SHIFT + pad 9).',
        dynamic: (d) => { const v = d[po + 3]; return { options: LFO_WAVE_OPTIONS.some(([x]) => x === v) ? LFO_WAVE_OPTIONS : [...LFO_WAVE_OPTIONS, [v, `${v} (as read)`]] }; } });
      P('bend', 'Bend range', 10, { min: 0, max: 24, format: (v) => `${v} semitones` });
      P('ptime', 'Portamento time', 13, { min: 0, max: 127 });
      P('porta', 'Portamento', 14, { min: 0, max: 127, format: (v) => (v >= 64 ? `ON (${v})` : `OFF (${v})`), help: 'Sent as CC 65: 64 and over is on.' });
    });
  }
  return out;
}

// ------------------------------------------------------------------ defaults (an initialised unit)
export function variationsInit() {
  const d = new Uint8Array(VAR.count * VAR.size);
  for (let v = 0; v < VAR.count; v++) d.set([0, 0, 0, 0, 0, 15, 15, 15, 15, 0, 0, 15, 15], v * VAR.size);
  return d;
}
export function rpsInit() {
  const d = new Uint8Array(RPS.sets * RPS.pads * RPS.size);
  for (let i = 0; i < RPS.sets * RPS.pads; i++) d.set([KIND.PHRASE, 0, 0, 0, 0, 1], i * RPS.size);
  return d;
}
export function patternSetsInit() {
  const d = new Uint8Array(PSET.sets * PSET.pads * PSET.size);
  for (let i = 0; i < PSET.sets * PSET.pads; i++) d.set([0, 0, 0, 0, i % 16, 0x21, 0, 0x0a, 0x3c, 0x46, 0x40], i * PSET.size);
  return d;
}
export function songSetupsInit() {
  const d = new Uint8Array(SSET.count * SSET.size);
  for (let n = 0; n < SSET.count; n++) d.set([0, 0x40, 0x50, 0, 0x40, 3, 2, 14, 14, 0], n * SSET.size);
  return d;
}
// byte 03 = 1: LFO wave SINE
const DEFAULT_PART = [0x40, 0, 0, 1, 0x40, 0x40, 0x40, 0x40, 0x40, 0x40, 2, 100, 0x40, 5, 0, 20, 0, 0, 0x40, 0];
export function patternSetupsInit() {
  const d = new Uint8Array(PSU.count * PSU.size);
  for (let n = 0; n < PSU.count; n++) {
    d.set([0, 2, 14, 14, 0, 0, 0, 0, 0, 15, 15, 15, 15, 0, 0, 0, 0, 0, 0, 0, 0], n * PSU.size);
    for (let p = 0; p < 8; p++) d.set(DEFAULT_PART, n * PSU.size + PSU.header + p * PSU.part);
  }
  return d;
}

// ------------------------------------------------------------------ messages <-> object data
const isMine = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === MODEL[0] && raw[4] === MODEL[1];
/** The DT1s of a table as { addr, data } (good checksums only), in arrival order. */
export function dt1s(msgs, aa) {
  const out = [];
  for (const m of msgs) {
    if (!isMine(m)) continue;
    const p = parseDt1(m, MODEL);
    if (p?.ok && (aa == null || p.addr[0] === aa || (aa === USER.aa && p.addr[0] >= 0x40 && p.addr[0] <= 0x71))) out.push({ addr: Array.from(p.addr), data: Uint8Array.from(p.data) });
  }
  return out;
}
/** Where each table's record lies in its object's data, from a message's address (or -1). */
const place = {
  [VAR.aa]: ([, b, c, d]) => (d === 0 && b * 128 + c < VAR.count ? (b * 128 + c) * VAR.size : -1),
  [RPS.aa]: ([, s, p, d]) => (d === 0 && s < RPS.sets && p < RPS.pads ? (s * RPS.pads + p) * RPS.size : -1),
  [PSET.aa]: ([, s, p, d]) => (d === 0 && s < PSET.sets && p < PSET.pads ? (s * PSET.pads + p) * PSET.size : -1),
  [SSET.aa]: ([, n, b, c]) => (b === 0 && c === 0 && n < SSET.count ? n * SSET.size : -1),
  [PSU.aa]: ([, n, b, c]) => (c !== 0 || n >= PSU.count ? -1 : b === 0 ? n * PSU.size : b >= 0x40 && b <= 0x47 ? n * PSU.size + PSU.header + (b - 0x40) * PSU.part : -1),
};
/** An object's data from the table's messages (records not in the messages keep `base`). */
export function tableFromMsgs(aa, msgs, base) {
  const d = Uint8Array.from(base);
  for (const { addr, data } of dt1s(msgs, aa)) { const o = place[aa](addr); if (o >= 0) d.set(data.subarray(0, Math.max(0, Math.min(data.length, d.length - o))), o); }
  return d;
}
/** The table's messages (one DT1 a record, as the unit sends them) from an object's data. */
export function tableToMsgs(aa, d, dev = 0x10) {
  const count = { [VAR.aa]: VAR.count, [RPS.aa]: RPS.sets, [PSET.aa]: PSET.sets, [SSET.aa]: SSET.count, [PSU.aa]: PSU.count }[aa] ?? 0;
  return Array.from({ length: count }, (_, n) => recordMsgs(aa, d, n, dev)).flat();
}

/** The messages of one item of a table, as tableToMsgs sends them: variation n, RPS / pattern set n (its 16 pads),
 *  song setup n, pattern setup n (header and 8 parts). */
export function recordMsgs(aa, d, n, dev = 0x10) {
  const out = [];
  const one = (addr, off, len) => out.push(dt1(MODEL, dev, addr, Array.from(d.subarray(off, off + len))));
  if (aa === VAR.aa) one([aa, n >> 7, n & 127, 0], n * VAR.size, VAR.size);
  if (aa === RPS.aa) for (let p = 0; p < RPS.pads; p++) one([aa, n, p, 0], (n * RPS.pads + p) * RPS.size, RPS.size);
  if (aa === PSET.aa) for (let p = 0; p < PSET.pads; p++) one([aa, n, p, 0], (n * PSET.pads + p) * PSET.size, PSET.size);
  if (aa === SSET.aa) one([aa, n, 0, 0], n * SSET.size, SSET.size);
  if (aa === PSU.aa) {
    one([aa, n, 0, 0], n * PSU.size, PSU.header);
    for (let p = 0; p < 8; p++) one([aa, n, 0x40 + p, 0], n * PSU.size + PSU.header + p * PSU.part, PSU.part);
  }
  return out;
}

// ------------------------------------------------------------------ songs (15 nn pp 00: 16 steps of 8 bytes a packet)
/** A song's steps from its messages: [{ kind, n, rest: [3 bytes] }]. */
export function songFromMsgs(msgs, n) {
  const bytes = [];
  for (const { addr, data } of dt1s(msgs, SONG.aa)) {
    if (addr[1] !== n) continue;
    const off = (addr[2] * 128 + addr[3]);
    for (let i = 0; i < data.length; i++) bytes[off + i] = data[i];
  }
  const steps = [];
  for (let o = 0; o + SONG.step <= bytes.length; o += SONG.step) {
    const s = Uint8Array.from(bytes.slice(o, o + SONG.step), (x) => x ?? 0);
    steps.push({ ...readRef(s, 0), rest: Array.from(s.subarray(5, 8)) });
  }
  return steps;
}
/**
 * The six demo songs the MC-303 holds from the factory (row 56f): steps of the factory variations P-32..Q-50 (231-299, the
 * OS's FVPT table, session 4), song k from variation 231 + first to 231 + last. The OS keeps the ranges as words in its
 * initialised data: the first steps at prog103.bin 0223C3h (0, 14, 25, 33, 41, 61), the last at 0223CFh (13, 24, 32, 40,
 * 60, 68); found by searching, the code that reads them not followed. On the unit songs 1-6 hold exactly these
 * (2026-12-14). They are songs in the user memory like any other: not in the data ROM (its directory has no song block),
 * and a Send (or a bulk receive) replaces them; all ten songs are writable.
 */
export const FACTORY_SONGS = [[0, 13], [14, 24], [25, 32], [33, 40], [41, 60], [61, 68]]
  .map(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => ({ kind: KIND.VARIATION, n: 231 + a + i, rest: [0, 0, 0] })));

/** A song's messages (packets of 16 steps). */
export function songToMsgs(steps, n, dev = 0x10) {
  const bytes = steps.flatMap((s) => { const b = new Uint8Array(SONG.step); writeRef(b, 0, s); b.set((s.rest ?? [0, 0, 0]).slice(0, 3), 5); return Array.from(b); });
  const out = [];
  for (let i = 0; i < bytes.length; i += 128) out.push(dt1(MODEL, dev, [SONG.aa, n, i >> 7, 0], bytes.slice(i, i + 128)));
  return out;
}

// ------------------------------------------------------------------ user patterns (40-71)
// As the unit sends them (U-50 recorded at the unit, 2026-12-10): from (40 + n) 00 00 00, packets of 128 bytes, the
// pattern's 8-byte events (roland-mc303-pattern.js) as one stream of bits, 7 to a MIDI byte, the highest first (64 MIDI
// bytes carry 7 events); the last MIDI byte filled with 0 bits.
/** The 8-bit bytes of a 7-bit stream (each MIDI byte's 7 bits, highest first). */
export function unpack7(data) {
  const out = [];
  let acc = 0, n = 0;
  for (const b of data) { acc = (acc << 7) | (b & 0x7f); n += 7; if (n >= 8) { n -= 8; out.push((acc >> n) & 0xff); acc &= (1 << n) - 1; } }
  return Uint8Array.from(out);
}
/** The 7-bit stream of 8-bit bytes (the last MIDI byte padded with 0 bits). */
export function pack7(bytes) {
  const out = [];
  let acc = 0, n = 0;
  for (const b of bytes) { acc = (acc << 8) | b; n += 8; while (n >= 7) { n -= 7; out.push((acc >> n) & 0x7f); acc &= (1 << n) - 1; } }
  if (n) out.push((acc << (7 - n)) & 0x7f);
  return out;
}
export function userPatternBytes(msgs, n) {
  const data = [];
  for (const { addr, data: d } of dt1s(msgs, USER.aa)) {
    if (addr[0] !== USER.aa + n) continue;
    const off = addr[1] * 16384 + addr[2] * 128 + addr[3];
    for (let i = 0; i < d.length; i++) data[off + i] = d[i];
  }
  return unpack7(Array.from(data, (x) => x ?? 0));
}
export function userPatternMsgs(bytes, n, dev = 0x10) {
  const data = pack7(bytes);
  const out = [];
  for (let i = 0; i < data.length; i += 128) out.push(dt1(MODEL, dev, intToAddr(addrToInt([USER.aa + n, 0, 0, 0]) + i), data.slice(i, i + 128)));
  return out;
}

// ------------------------------------------------------------------ requests
const A4 = (s) => s.split(' ').map((x) => parseInt(x, 16));
/** An RQ1 with the unit's own size bytes (the sequencer's size is the last address, offset from the first: the manual's
 * sizes, except the pattern sets', whose 06 cut the last pad to 7 bytes; 0A gives all 11, checked on the unit). */
export const seqRq1 = (dev, addr, size) => [0xf0, 0x41, dev, ...MODEL, 0x11, ...addr, ...size, checksum([...addr, ...size]), 0xf7];
export const ALL = {
  [VAR.aa]: ['10 00 00 00', '00 02 2B 1C'],
  [RPS.aa]: ['11 00 00 00', '00 1D 0F 05'],
  [PSET.aa]: ['12 00 00 00', '00 1D 0F 0A'],
  [SSET.aa]: ['13 00 00 00', '00 09 00 28'],
  [PSU.aa]: ['14 00 00 00', '00 31 47 14'],
  [SONG.aa]: ['15 00 00 00', '00 09 3E 07'],
  [USER.aa]: ['40 00 00 00', '31 7F 7F 7F'],
};
/** The number of messages a whole table's request brings (the read ends as soon as they are in). */
export const EXPECT = { [VAR.aa]: VAR.count, [RPS.aa]: RPS.sets * RPS.pads, [PSET.aa]: PSET.sets * PSET.pads, [SSET.aa]: SSET.count, [PSU.aa]: PSU.count * 9 };
/**
 * Send one RQ1 and collect every DT1 until the unit is quiet (an empty song or pattern sends nothing: []); expect: the
 * number of messages that completes the read at once (a page in the background has its timers slowed: a whole table
 * read then does not wait for the quiet time).
 */
export async function readAll(client, dev, aa, { addr, size, quiet = 600, timeout = 2500, expect = null } = {}) {
  const [a, s] = ALL[aa];
  const got = [];
  try {
    await client.request(Uint8Array.from(seqRq1(dev, addr ?? A4(a), size ?? A4(s))), {
      collect: (m, r) => { const raw = r ?? m?.raw; if (isMine(raw) && raw[5] === 0x12) { got.push(Uint8Array.from(raw)); return true; } return false; },
      ...(expect ? { complete: (list) => list.length >= expect } : {}),
      quiet, resolveOnQuiet: true, timeout,
    });
  } catch (err) { if (got.length) return got; if (!/timeout|no reply/i.test(String(err?.message ?? err))) throw err; }
  return got;
}

// ------------------------------------------------------------------ the whole sequencer memory (guided send)
// The order the unit sends its own bulk dump in (manual p.112, the requests of all): variation setup, RPS sets,
// pattern sets, song setup, pattern setup, songs, user patterns.
export const SEND_ORDER = [VAR.aa, RPS.aa, PSET.aa, SSET.aa, PSU.aa, SONG.aa, USER.aa];
/**
 * The pause after each message of a bulk send (ms). The MC-303 stores every parameter of a record while the message
 * is still coming in, each through its panel task (OS 1.03: FA9019 -> FA8CC4 -> FFEC2B, one round trip a parameter;
 * songs and user patterns step by step and event by event, FA8AF3 / FA8BCF), and its MIDI input queue holds about
 * 1.5 KB (D:51F6, 512 entries): a long stream sent faster than it stores can fill the queue, and a lost byte ends
 * as rEC Err (row 56j: the likeliest reading of the whole send that ended so). So the pause grows with the message:
 * 45 ms (the manual's 40 ms and the editor's queue) plus 4 ms a data
 * byte: a variation 97 ms, a pattern setup part 125 ms, a 128-byte song or pattern packet 557 ms; the whole memory
 * about 3 minutes (60 ms flat: 105 s, which ended in rEC Err on the unit).
 */
export const sendGap = (m) => 45 + 4 * Math.max(0, m.length - 12);
/** How long sending these messages takes (s). */
export const sendSeconds = (msgs) => Math.round(msgs.reduce((a, m) => a + sendGap(m), 0) / 1000);
/**
 * Every message of a sequencer memory: { tables: { [aa]: object data }, songs: [steps x 10], patterns: [bytes x 50] }.
 * Empty songs and empty user patterns send nothing (as the unit). On receive a song or a user pattern is rebuilt from
 * its first step / event (OS 1.03: the first clears it, FFED8B / FFEE74; the next ones are taken only in order,
 * D:47EB / D:47FB), so each goes whole; an empty one cannot be sent (the unit keeps what it holds).
 */
export function memoryMsgs(mem, dev = 0x10) {
  const out = [];
  for (const aa of SEND_ORDER) {
    if (aa === SONG.aa) mem.songs.forEach((steps, n) => { if (steps?.length) out.push(...songToMsgs(steps, n, dev)); });
    else if (aa === USER.aa) mem.patterns.forEach((b, n) => { if (b?.length) out.push(...userPatternMsgs(b, n, dev)); });
    else out.push(...tableToMsgs(aa, mem.tables[aa], dev));
  }
  return out;
}
/** A sequencer memory from messages (a .syx file or the unit's replies). */
export function memoryFromMsgs(msgs, base = null) {
  const inits = { [VAR.aa]: variationsInit, [RPS.aa]: rpsInit, [PSET.aa]: patternSetsInit, [SSET.aa]: songSetupsInit, [PSU.aa]: patternSetupsInit };
  const tables = {};
  for (const aa of [VAR.aa, RPS.aa, PSET.aa, SSET.aa, PSU.aa]) tables[aa] = tableFromMsgs(aa, msgs, base?.tables?.[aa] ?? inits[aa]());
  const songs = Array.from({ length: SONG.count }, (_, n) => songFromMsgs(msgs, n));
  const patterns = Array.from({ length: USER.count }, (_, n) => userPatternBytes(msgs, n));
  return { tables, songs, patterns };
}

export const _test = { readRef, writeRef, MOTIFS, BEATS, DEFAULT_PART };
