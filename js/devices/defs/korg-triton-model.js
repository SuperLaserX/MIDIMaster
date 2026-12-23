// The classic Korg TRITON design (family 50): its models, and for each its banks, numbers and names as the unit's pages
// show them, with the lists the parameters choose from. The TRITON-Rack (OS 1.5.2) and the TRITON (61, pro, proX; OS
// 2.5.3): 5 insert effects, EXB-PCM multisample banks, the EXB-MOSS board's programs in bank F. The TRITON STUDIO (61, 76, 88; OS
// 2.0.2e): seven EXB banks, longer songs (audio tracks, Tone Adjust), its own Piano sample bank. The TRITON Extreme (61, 76, 88;
// OS 1.0.6): the STUDIO's memory with the further banks called H-N, the Valve Force tube, eight sample banks in ROM. (The
// TRITON Le is family 63 and lives on the microX's build.) The KARMA (OS 2.0; family 5D): the TRITON's sounds and sequencer
// with the KARMA function in the place of the arpeggiators and a sixth combination bank; its records are kept in the
// TRITON's layout (korg-karma-codec.js). Read from each OS image and Korg's Voice Name Lists; docs/devices/
// korg-triton-rack.md, korg-triton.md, korg-triton-studio.md, korg-triton-extreme.md, korg-karma.md.
//
// Three bank numberings, all the OS's: the SysEx program banks (0-4 A-E, 5 F, on the Rack 6-13 EXB A-H; the slot lists use
// them, with G 14, g(1)-g(9) 15-23 and g(d) 24 after them), the combination banks (0-4 A-E, 5-12 EXB A-H; the TRITON 0-3
// A-D) and the bank a timbre or track stores (A-E 0-4, F 5, G 6, g(1)-g(9) 7-15, g(d) 16, on the Rack EXB A-H 17-24).
//
// Each module of the family builds its part once per model: banksFor(model), midiFor(model), objectsFor(model)...; what a
// module exports beside that is the TRITON-Rack's part.

import * as RACK_DATA from './korg-triton-data.js';
import * as TRITON_DATA from './korg-triton-classic-data.js';
import * as STUDIO_DATA from './korg-triton-studio-data.js';
import * as EXTREME_DATA from './korg-triton-extreme-data.js';
import * as KARMA_DATA from './korg-karma-data.js';
import * as KARMA_CODEC from './korg-karma-codec.js';
import { noteName, sampleBankName } from './korg-microx-params.js';
import { MICROX_LABELS } from './korg-microx-data.js';

/** make(model), built once for each model. */
export function perModel(make) {
  const built = new Map();
  return (model) => { if (!built.has(model)) built.set(model, make(model)); return built.get(model); };
}
export const SIZE = Object.freeze({ program: 540, mossprogram: 604, combination: 448, multi: 3992, global: 850, drumkit: 4112, arppattern: 320 });

const FAMILY_MODEL = {
  family: 0x50, variant: '9', labels: MICROX_LABELS, size: SIZE, gmKits: 9, multis: 200, port: /triton/i,
  // a multisample or drumsample bank's byte is the board's own id (OS 0x00528CF4): korg-microx-model.js TRITON_LE
  bankIds: [[0, 'ROM'], [1, 'RAM']], board: 'EXB-PCM', boardFor: ['ms', 'ds'],
  // exbBanks: how many EXB program and combination banks; userPlace: the first kit and pattern of the "User" place after the
  // EXB banks' (the STUDIO's); songExtra: a song's bytes that travel behind the sequencer memory (6E, 48, 6F)
  exbBanks: 0, userPlace: null, songExtra: 0,
  // how the unit names its banks: the internal ones I-A (the TRITON, without EXB banks: A), the further ones E-A, or H;
  // extLong: in lists, extGroup: together
  ownMark: 'I-', extMark: 'E-', extLong: 'EXB-', extLetters: 'ABCDEFGH', extGroup: 'EXB', fileMode: 'Disk', audioTracks: false,
  // valve: the Extreme's tube (Valve Force) in every sound; ramDrums: the last RAM drumsample's number
  valve: false, usb: false, ramDrums: 999,
  // karma: the KARMA's way of putting its records and messages (korg-karma-codec.js)
  karma: null,
};
export const TRITON_RACK = Object.freeze({
  ...FAMILY_MODEL, key: 'TritonRack', id: 'korg-triton-rack', name: 'TRITON-Rack', short: 'TRITON-Rack', data: RACK_DATA, os: '1.5.2',
  // version: the identity reply's bytes 10-13, from the OS's own reply (0x00495A30): 0, the second and the first number
  // of the version; the third is not sent. Identity members: 1C the Rack; 00 its System 1.0.0-1.1.0 (MIDI Implementation, Universal SysEx)
  member: 0x1c, members: [0x1c, 0x00], version: [0, 5, 0, 1],
  exb: true, exbBanks: 8, combiBanks: 5, kits: 144, arpUsers: 328,
  // its parser refuses a received all data dump (function 50) with 24 40h; it only sends one
  takesAll: false,
  // the event memory's RAM address and its end (the multi edit buffer)
  eventStart: 0x0120a690, eventEnd: 0x012d8b5c, movesSpare: false,
  // it has no sequencer: its "multis" are the TRITON's songs without the events
  cues: false, words: { one: 'multi', One: 'Multi', many: 'multis', Many: 'Multis', memory: 'multi memory', mode: 'Multi mode', page: 'MULTI', slot: '' },
  times: { all: 'about 15 minutes plus the multis', internal: 9, exb: 15 },
});
export const TRITON = Object.freeze({
  ...FAMILY_MODEL, key: 'Triton', id: 'korg-triton', name: 'TRITON', short: 'TRITON', data: TRITON_DATA, os: '2.5.3',
  // identity members: 05 the 61-key TRITON, 0E the TRITON pro, 17 the TRITON proX
  member: 0x05, members: [0x05, 0x0e, 0x17], version: [0, 5, 0, 2],
  exb: false, combiBanks: 4, kits: 64, arpUsers: 232, takesAll: true,
  eventStart: 0x011c9494, eventEnd: 0x012ef3ac, movesSpare: true,
  cues: true, words: { one: 'song', One: 'Song', many: 'songs', Many: 'Songs', memory: 'sequencer memory', mode: 'Sequencer mode', page: 'SEQ', slot: 'S' },
  times: { all: 'about 6 minutes plus the songs', internal: 6 },
});
export const TRITON_STUDIO = Object.freeze({
  ...FAMILY_MODEL, key: 'TritonStudio', id: 'korg-triton-studio', name: 'TRITON STUDIO', short: 'TRITON STUDIO', data: STUDIO_DATA, os: '2.0.2',
  // identity members: 25 the 61-key STUDIO, 2E the 76, 37 the 88 (MIDI Implementation 1.10)
  member: 0x25, members: [0x25, 0x2e, 0x37], version: [0, 0, 0, 2],
  exb: true, exbBanks: 7, combiBanks: 5, kits: 144, arpUsers: 507, userPlace: { kit: 128, pattern: 312 }, takesAll: true,
  size: Object.freeze({ ...SIZE, multi: 4476, global: 870 }), songExtra: 484, audioTracks: true,
  // the global settings the TRITON's dump (850 bytes) leaves out, as Korg's own STUDIO preload file has them
  globalMore: [0x7f, 0, 0, 0, 12, 0x7f, 0x7f, 0, 0, 12, 0x7f, 0, 0, 0, 12, 0x7f, 0x7f, 0, 0, 12],
  bankIds: [[0, 'ROM'], [1, 'RAM'], [9, 'Piano']], sampleBanks: { 9: { ms: STUDIO_DATA.PIANO } },
  eventStart: 0x0cb62054, eventEnd: 0x0cc88150, movesSpare: false,
  cues: true, words: { one: 'song', One: 'Song', many: 'songs', Many: 'Songs', memory: 'sequencer memory', mode: 'Sequencer mode', page: 'SEQ', slot: 'S' },
  times: { all: 'about 15 minutes plus the songs', internal: 9, exb: 15 },
});
export const TRITON_EXTREME = Object.freeze({
  ...TRITON_STUDIO, key: 'TritonExtreme', id: 'korg-triton-extreme', name: 'TRITON Extreme', short: 'TRITON Extreme', data: EXTREME_DATA, os: '1.0.6',
  // identity members: 3D the 61-key Extreme, 46 the 76, 4F the 88 (MIDI Implementation; the reply is the OS's own)
  member: 0x3d, members: [0x3d, 0x46, 0x4f], version: [0, 0, 0, 1],
  ownMark: '', extMark: '', extLong: '', extLetters: 'HIJKLMN', extGroup: 'H-N', fileMode: 'Media', audioTracks: false,
  valve: true, usb: true, ramDrums: 3999,
  // its sample banks in the order its pages list them: all in ROM (it takes no EXB-PCM boards)
  bankIds: [[0, 'ROM'], [1, 'RAM'], [9, 'Piano'], [13, 'New1'], [12, 'New2'], [11, 'Best'], [7, 'OrchS'], [8, 'OrchB'], [6, 'Vint'], [10, 'Synth']],
  boardFor: [], sampleBanks: EXTREME_DATA.SAMPLE_BANKS,
  eventStart: 0x0cb73c08, eventEnd: 0x0cc99d04,
});
export const KORG_KARMA = Object.freeze({
  ...FAMILY_MODEL, key: 'Karma', id: 'korg-karma', name: 'KARMA', short: 'KARMA', data: KARMA_DATA, os: '2.0', port: /karma/i,
  family: 0x5d, karma: KARMA_CODEC, size: Object.freeze({ ...SIZE, ...KARMA_CODEC.SIZE, global: 858, userge: KARMA_CODEC.GE.size }),
  // identity members: 05 (the OS has 0E and 17 for two further boards of its design, the TRITON's keyboards)
  member: 0x05, members: [0x05, 0x0e, 0x17], version: [0, 0, 2, 0],
  exb: false, combiBanks: 6, kits: 64, arpUsers: 0, takesAll: true, userGEs: 320,
  // the global settings the TRITON's dump leaves out (its KARMA controllers), as Korg's preload file has them: Off
  globalMore: [...Array(17).fill(0xff), 0],
  eventStart: 0x0c4c07ec, eventEnd: 0x0c5e6ac4, movesSpare: false,
  cues: true, words: { one: 'song', One: 'Song', many: 'songs', Many: 'Songs', memory: 'sequencer memory', mode: 'Sequencer mode', page: 'SEQ', slot: 'S' },
  times: { all: 'about 10 minutes plus the songs', internal: 10 },
});
const MODELS = [TRITON_RACK, TRITON, TRITON_STUDIO, TRITON_EXTREME, KORG_KARMA];

// ------------------------------------------------------------------ Valve Force (the TRITON Extreme)
// The tube's settings lie in bytes the other models leave alone (each sound: 34, 58, 59, 82, 83, 106, 107, 130, 131; a
// combination's or song's control channel 35), with bit 7 of the knobs' state for their third row.
const EXTREME_ROWS = { program: 'PROGRAM', mossprogram: 'MOSS', combination: 'COMBI', multi: 'MULTI' };
const valveRows = (object) => (EXTREME_ROWS[object] ? EXTREME_DATA[EXTREME_ROWS[object]].filter((r) => /Valve Force/.test(r[2])) : []);
const maskOf = (r) => (r[6] ? ((1 << r[6]) - 1) << r[5] : 255);
const VALVE_INIT = EXTREME_DATA.INIT_MULTI;
/** A sound's tube settings at the values the Extreme's OS gives a sound that came without them: off, Final, Trim 127, Gain 64,
 *  Level 127, Pan C064. ctrl: the control channel (16 = the global one). A copy. */
export function withValveDefaults(object, d, ctrl = 16) {
  const out = Uint8Array.from(d);
  for (const r of valveRows(object)) out[r[3]] = (out[r[3]] & ~maskOf(r)) | ((r[0] === 'Ctrl Ch' ? ctrl : VALVE_INIT[r[3]]) & maskOf(r));
  return out;
}
/** The sound as the models without a tube keep it: those bits 0. A copy. */
export function withoutValve(object, d) {
  const out = Uint8Array.from(d);
  for (const r of EXTREME_ROWS[object] ? EXTREME_DATA[EXTREME_ROWS[object]].filter((x) => /Valve Force/.test(x[2]) || x[0] === 'Realtime Controls C') : []) out[r[3]] &= ~maskOf(r);
  return out;
}

export const pad = (n, w = 3) => String(n).padStart(w, '0');
const INT = 'ABCDEF';
const seq = (n, first = 0) => Array.from({ length: n }, (_, i) => first + i);

// ------------------------------------------------------------------ banks
export const BANK_F = 5;
export const BANK_G = 14;
export const BANK_GD = 24;
// ------------------------------------------------------------------ a model's banks and lists
export const banksFor = perModel((MODEL) => {
  const T = MODEL.data;
  const OWN = MODEL.exb ? MODEL.ownMark : ''; // the Rack writes its own banks I-A, the EXB ones E-A; the Extreme A and H
  const EXT = MODEL.extMark;
  const EXB = MODEL.extLetters;
  /** The program banks the memory holds as 540-byte programs (SysEx numbers): A-E, EXB A-H. */
  const PROGRAM_BANKS = [...seq(5), ...seq(MODEL.exbBanks, 6)];
  const COMBI_BANKS = seq(MODEL.combiBanks + MODEL.exbBanks);
  /** Every stored program bank in the OS's order: A-E, F, the EXB banks. */
  const ALL_BANKS = [...seq(5), BANK_F, ...PROGRAM_BANKS.slice(5)];
  /** Every bank a slot list and a timbre can name: the stored ones, G, g(1)-g(9), g(d). */
  const PLAY_BANKS = [...PROGRAM_BANKS, ...seq(11, BANK_G)];
  /** A slot bank's short name: A, F, EXB-A (the Extreme: H), G, g(1), g(d). */
  function programBankName(b) {
    if (b < 5) return INT[b];
    if (b === BANK_F) return 'F';
    if (b < BANK_G) return `${MODEL.extLong}${EXB[b - 6]}`;
    return b === BANK_G ? 'G' : b === BANK_GD ? 'g(d)' : `g(${b - BANK_G})`;
  }
  /** The combination banks before the EXB ones: A-E, on the KARMA A-F. */
  const INNER = Math.max(5, MODEL.combiBanks);
  const combiBankName = (b) => (b < INNER ? INT[b] : `${MODEL.extLong}${EXB[b - 5]}`);
  /** A program's number as the unit writes it: I-A000, E-A000 (the TRITON: A000), G001, g(1)001, g(d)001. */
  function programLabel(b, n) {
    if (b <= BANK_F) return `${OWN}${programBankName(b)}${pad(n)}`;
    if (b < BANK_G) return `${EXT}${EXB[b - 6]}${pad(n)}`;
    return `${programBankName(b)}${pad(n + 1)}`;
  }
  const combiLabel = (b, n) => (b < INNER ? `${OWN}${INT[b]}${pad(n)}` : `${EXT}${EXB[b - 5]}${pad(n)}`);
  /** The bank a timbre or track stores <-> the slot bank. */
  const fieldOfBank = (b) => (b <= BANK_F ? b : b < BANK_G ? b + 11 : b - 8);
  const bankOfField = (f) => (f <= 5 ? f : f < 17 ? f + 8 : f - 11);
  /** Bank select for a slot bank (MSB, LSB) with GLOBAL's Bank Map at KORG, as the unit leaves the factory (GM(2) puts the
   *  user banks behind MSB 3F; no message reports the setting: def.unitSetup asks for KORG). */
  function bankSelect(b) {
    if (b === BANK_G) return [0x79, 0];
    if (b === BANK_GD) return [0x78, 0];
    if (b > BANK_G) return [0x79, b - BANK_G];
    return [0, b <= BANK_F ? b : b + 2];
  }
  const combiBankSelect = (b) => [0, b < INNER ? b : b + 3];

  // ------------------------------------------------------------------ names
  const named = (ctx, object, bank, i) => String(ctx?.names?.[object]?.get?.(`${bank}:${i}`) ?? '').trim();
  /** The kit (GM_DRUM_KITS) each g(d) number plays: the drum program's name (Voice Name List: 001, 009, 017, 025, 026,
   *  033, 041, 049, 057). */
  const GD_AT = [0, 8, 16, 24, 25, 32, 40, 48, 56];
  const gmDrumKit = (n) => (n >= 64 ? 0 : GD_AT.reduce((a, x, i) => (x <= n ? i : a), 0));
  /** A GM bank program's name: G the GM set; g(1)-g(9) the variations, a number without one plays the G program. */
  function gmProgramName(b, n) {
    if (b === BANK_G) return T.GM_PROGRAMS[n] || '';
    if (b === BANK_GD) return T.GM_DRUM_KITS[gmDrumKit(n)];
    return T.GM_VARIATIONS[b - BANK_G - 1]?.[n] || T.GM_PROGRAMS[n] || '';
  }
  function programName(ctx, b, n) {
    if (b >= BANK_G) return gmProgramName(b, n);
    return named(ctx, b === BANK_F ? 'mossprogram' : 'program', b, n);
  }
  const withName = (label, name) => (name ? `${label} ${name}` : label);
  /** Every program a timbre or track can play: [[bank field << 7 | number, "I-A000 Name"]], in the unit's bank order. */
  function programOptions(ctx) {
    const out = [];
    for (const b of [...seq(BANK_G), ...seq(11, BANK_G)].filter((x) => x <= BANK_F || x >= BANK_G || x < 6 + MODEL.exbBanks)) for (let n = 0; n < 128; n++) out.push([(fieldOfBank(b) << 7) | n, withName(programLabel(b, n), programName(ctx, b, n))]);
    return out;
  }
  /** A drum kit's number as GLOBAL shows it: 00(I-A/B) ... 16(E-A) ... 144(GM); the TRITON 00(A/B), 16(C), 32(D), 48(User),
   *  64(GM); the STUDIO 000(I-A/B), 016(E-A) ... 128(User), 144(GM). */
  const PLACE = MODEL.userPlace;
  const KIT_PLACE = MODEL.exb ? (i) => (i < 16 ? `${OWN}A/B` : PLACE && i >= PLACE.kit ? 'User' : `${EXT}${EXB[(i - 16) >> 4]}`) : (i) => ['A/B', 'C', 'D', 'User'][i >> 4];
  const kitLabel = (i) => `${pad(i, PLACE ? 3 : 2)}(${i < MODEL.kits ? KIT_PLACE(i) : 'GM'})`;
  const kitOptions = (ctx, count = MODEL.kits + MODEL.gmKits) => Array.from({ length: count }, (_, i) => [i, withName(kitLabel(i), i < MODEL.kits ? named(ctx, 'drumkit', 0, i) : T.GM_DRUM_KITS[i - MODEL.kits])]);
  /** An arpeggio pattern: 0-4 the presets P000-P004, then U000-U327 (the TRITON: U000-U231, the STUDIO U000-U506; `v`:
   *  the number a program stores). */
  const ARP_PLACE = MODEL.exb ? (u) => (u < 200 ? `${OWN}A/B` : PLACE && u >= PLACE.pattern ? 'User' : `${EXT}${EXB[(u - 200) >> 4]}`) : (u) => (u < 200 ? 'A/B' : u < 216 ? 'C' : 'D');
  function arpLabel(v) {
    if (v < 5) return `P${pad(v)}`;
    return `U${pad(v - 5)}(${ARP_PLACE(v - 5)})`;
  }
  const arpOptions = (ctx) => Array.from({ length: 5 + MODEL.arpUsers }, (_, v) => [v, withName(arpLabel(v), v < 5 ? T.ARP_PRESETS[v] : named(ctx, 'arppattern', 0, v - 5))]);
  /** Audition riffs (the Rack's): 000 Off, 001-382 (names from Korg's Voice Name List; the OS reads them from its riff data). */
  const RIFF_OPTIONS = (T.RIFFS || []).map((n, i) => [i, `${pad(i)}: ${n}`]);
  const MS_OPTIONS = T.MULTISAMPLES.map((n, i) => [i, `${pad(i)}: ${n}`]);
  const DS_OPTIONS = T.DRUMSAMPLES.map((n, i) => [i, `${pad(i)}: ${n}`]);
  /** A sample bank's name from its stored byte: the unit lists EXB 1-8, the byte is the board's own id (bankIds below). */
  const bankName = (b) => sampleBankName(MODEL, b);
  /** The drum kit a Drums program's High Multisample word names: kits 0-63 0-3Fh, the GM kits after
   *  the user ones 40h-48h, the Rack's kits 64-143 49h-98h (the OS's order: the EXB kits were added after the GM ones). */
  const kitOfWord = (w) => (w < 0x40 ? w : w < 0x49 ? w - 0x40 + MODEL.kits : w - 0x49 + 64);
  const wordOfKit = (k) => (k < 64 ? k : k >= MODEL.kits ? k - MODEL.kits + 0x40 : k - 64 + 0x49);

  /** Category names (global 0x148: 16 for programs, 16 for combinations). */
  function categoryNames(ctx, combi = false) {
    const g = ctx?.data?.global;
    return Array.from({ length: 16 }, (_, i) => {
      const at = 0x148 + (combi ? 256 : 0) + i * 16;
      const own = g && g.length >= at + 16 ? String.fromCharCode(...g.subarray(at, at + 16)).replace(/[^\x20-\x7e]/g, ' ').trim() : '';
      return own || T.DEFAULT_CATEGORIES[(combi ? 16 : 0) + i];
    });
  }
  /** The highest High Multisample word that names a kit. */
  const MAX_KIT_WORD = MODEL.exb ? 0x98 : 0x48;
  /** The highest bank field a timbre or track can hold: EXB-A is 17. */
  const MAX_FIELD = 16 + MODEL.exbBanks;
  /** A STUDIO's or Extreme's song: its Tone Adjusts, before the audio tracks. */
  const ADJUSTS = 384;
  /** What a KARMA's record and another model's do not share: the KARMA part (with the song's Tone Adjusts before it) and the
   *  arpeggiators' bytes, with each timbre's or track's link to them (Arp Assign; the KARMA: KARMA OSC On/Off). */
  const ARPS = { program: [190, 204], mossprogram: [190, 204], combination: [190, 214], multi: [190, 214] };
  const INIT_OF = { program: 'INIT_PROGRAM', mossprogram: 'INIT_MOSS', combination: 'INIT_COMBI', multi: 'INIT_MULTI' };
  const LINK_AT = 0xe0 + 0x13;
  function crossKarma(object, d, source) {
    const lost = [];
    const init = T[INIT_OF[object]];
    const [a, b] = ARPS[object];
    const out = Uint8Array.from(d);
    out.set(init.slice(a, b), a);
    for (let t = 0; t < ({ combination: 8, multi: 16 }[object] || 0); t++) out[LINK_AT + 0x1c * t] &= ~0x30;
    if (source.karma) { if (d[source.size[object] - source.karma.KARMA_PART[object] + 1] & 0x80 || d[193] & 1) lost.push('its generated effects (the KARMA function)'); } else if (d[193] & 1) lost.push('its arpeggiator');
    return { data: out, lost };
  }
  const INIT_CTRL = { combination: 16, multi: 0 };
  const MS_AT = { 0xe8: 'High', 0xec: 'Low', 0x182: 'High', 0x186: 'Low' };
  /** A record of another model of the family as this one can play it: what it has no place for (an EXB bank, a kit or a
   *  pattern it has not) goes to the first of its kind, a song gets this model's length. { data, lost: [text] }. */
  function fitRecord(object, data, from) {
    const lost = [];
    if (from === MODEL.id) return { data, lost };
    const source = MODELS.find((m) => m.id === from);
    const extra = object === 'multi' ? MODEL.songExtra : 0;
    if (!!source?.karma !== !!MODEL.karma && ARPS[object]) {
      const crossed = crossKarma(object, data, source || {});
      lost.push(...crossed.lost);
      data = crossed.data; // eslint-disable-line no-param-reassign
    }
    let d = new Uint8Array(Math.min(data.length, SIZE[object] ?? data.length) + extra);
    d.set(data.subarray(0, d.length));
    const adjusts = (m) => !!(m?.songExtra || m?.karma);
    if (MODEL.karma && ARPS[object]) {
      const whole = Uint8Array.from(T[INIT_OF[object]]);
      whole.set(d);
      if (object === 'multi' && source?.songExtra && data.length >= SIZE.multi + ADJUSTS) whole.set(data.subarray(SIZE.multi, SIZE.multi + ADJUSTS), SIZE.multi);
      if (object === 'multi' && source?.audioTracks && data.subarray(SIZE.multi + ADJUSTS).some((x, i) => x !== source.data.INIT_MULTI[SIZE.multi + ADJUSTS + i])) lost.push(`the audio tracks of a ${source.name} song`);
      d = whole;
    } else if (extra) {
      // the Tone Adjusts go along; the audio tracks are the STUDIO's
      const init = T.INIT_MULTI.slice(SIZE.multi);
      const kept = adjusts(source) && data.length >= SIZE.multi + ADJUSTS ? ADJUSTS : 0;
      d.set(init.slice(kept), SIZE.multi + kept);
      if (kept && source.audioTracks && data.subarray(SIZE.multi + kept, SIZE.multi + extra).some((x, i) => x !== init[kept + i])) lost.push(`the audio tracks of a ${source.name} song`);
    } else if (object === 'multi' && adjusts(source)) lost.push(`the Tone Adjusts${source.audioTracks ? ' and audio tracks' : ''} of a ${source.name} song`);
    if (MODEL.valve && !source?.valve) d = withValveDefaults(object, d, INIT_CTRL[object]);
    if (!MODEL.valve && source?.valve && EXTREME_ROWS[object]) {
      if (d[34] & 1) lost.push('Valve Force (the tube)');
      d = withoutValve(object, d);
    }
    const foreignBank = (bank, kind) => (source?.sampleBanks?.[bank]?.[kind] && !MODEL.sampleBanks?.[bank]?.[kind] ? `${source.name}'s ${sampleBankName(source, bank)} bank` : null);
    if (object === 'program' && (d[0xcc] & 3) !== 2) {
      for (const at of Object.keys(MS_AT).map(Number)) { const b = foreignBank(d[at], 'ms'); if (b && (at < 0x180 || (d[0xcc] & 3) === 1)) lost.push(`a multisample of the ${b} (OSC${at < 0x180 ? 1 : 2} ${MS_AT[at]})`); }
    }
    if (object === 'drumkit') {
      const keys = new Map(); // a key is 32 bytes from 0x10: its High sample's bank at 0, the Low one's at 12
      for (let at = 0x10; at + 32 <= d.length; at += 32) for (const b of new Set([d[at], d[at + 12]].map((x) => foreignBank(x, 'ds')))) if (b) keys.set(b, (keys.get(b) || 0) + 1);
      for (const [b, n] of keys) lost.push(`drumsamples of the ${b} (${n} key${n === 1 ? '' : 's'})`);
    }
    const arpAt = { program: [T.PROGRAM], mossprogram: [T.MOSS], combination: [T.COMBI], multi: [T.MULTI] }[object]?.flatMap((rows) => rows.filter((r) => r[10] === 'arp').map((r) => r[3])) || [];
    for (const at of arpAt) {
      const v = d[at] | ((d[at + 1] & 0x20) << 3);
      d[at + 1] &= ~0x20;
      if (v >= 5 + MODEL.arpUsers) { d[at] = 0; lost.push(`arpeggio pattern U${pad(v - 5)} (now ${arpLabel(0)})`); }
    }
    if (object === 'program' && (d[0xcc] & 3) === 2) {
      const w = ((d[0xe6] << 8) | d[0xe7]) & 0xfff;
      if (w > MAX_KIT_WORD) { d[0xe6] &= 0xf0; d[0xe7] = 0; lost.push(`drum kit ${w - 0x49 + 64} (now ${kitLabel(0)})`); }
    }
    const parts = { combination: 8, multi: 16 }[object] || 0;
    for (let t = 0; t < parts; t++) {
      const at = 0xe0 + 0x1c * t;
      if ((d[at + 1] & 127) > MAX_FIELD) { lost.push(`the EXB bank program of ${object === 'multi' ? 'track' : 'timbre'} ${t + 1} (now bank ${OWN}A)`); d[at + 1] &= 0x80; }
    }
    return { data: d, lost };
  }
  return {
    PROGRAM_BANKS, COMBI_BANKS, ALL_BANKS, PLAY_BANKS, programBankName, combiBankName, programLabel, combiLabel, fieldOfBank, bankOfField, bankSelect, combiBankSelect, gmDrumKit, gmProgramName, programName, programOptions, kitLabel, kitOptions, arpLabel, arpOptions, RIFF_OPTIONS, MS_OPTIONS, DS_OPTIONS, bankName, kitOfWord, wordOfKit, categoryNames, MAX_KIT_WORD, MAX_FIELD, fitRecord,
  };
});
export const {
  PROGRAM_BANKS, COMBI_BANKS, ALL_BANKS, PLAY_BANKS, programBankName, combiBankName, programLabel, combiLabel, fieldOfBank, bankOfField, bankSelect, combiBankSelect, gmDrumKit, gmProgramName, programName, programOptions, kitLabel, kitOptions, arpLabel, arpOptions, RIFF_OPTIONS, MS_OPTIONS, DS_OPTIONS, bankName, kitOfWord, wordOfKit, categoryNames, MAX_KIT_WORD, fitRecord,
} = banksFor(TRITON_RACK);
export { noteName };
