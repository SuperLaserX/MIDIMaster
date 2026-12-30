// Roland SC-88, SC-88VL, SC-88Pro, SK-88Pro and SC-8850 Sound Canvas: 32 parts, two tone maps (Pro: three), reverb, chorus, delay and EQ, four drum maps, 256 user
// instruments and 2 user drum sets. Addresses, ranges, texts and the bulk layout come from the units' own OS, run whole in
// tools/roland/gs88 (tests/roland-sc88-emu.test.js); notes: docs/devices/roland-sc88.md.
//
// The unit holds two modules, A and B, each with the memory of a 16-part GS module. An address starts with 40 / 41 / 48 / 49
// for the module of the MIDI input used and 50 / 51 / 58 / 59 for the other one; this editor is on MIDI IN A, so A and B.
//   Mode 1, Single Module (as shipped): one 32-part unit. The system and effect settings of A count for all parts, B's do nothing.
//   Mode 2, Double Module: two units of 16 parts, each with its own system, reverb and chorus; no delay, no EQ.
//
// Object data is the unit's own memory (offsets into 8000-C05F of its RAM, one byte per two nibbles of the bulk dumps):
//   gsParts     A: 16 x 112, 16 x 32; B the same; 32 bytes: the MIDI input of each part
//   gsDrums     maps A1, A2, B1, B2: pitch, level, group, pan, reverb, chorus, switches (128 each), name (12), delay (128)
//   gsSystem    A: 72 (as on the SC-55), 64 (EQ); B the same; system mode, volume of the whole unit
//   gsUserTone  one user instrument: tone map, bank, program, 8 tone settings
//   gsUserKits  user drum sets 1 and 2: 13 tables of 128 each, name (12), 4 spare
// The SC-88Pro keeps the same map (at 5000 in its RAM) and adds an insertion effect inside A's EQ block, an output and an
// effect switch per part, 64 user effects and 16 user patches after the user drum sets (roland-sc88pro-efx.js).
//
// The SC-8850 (groups: 4) has four groups A-D of 16 parts laid out like a module each, one system for all, a fourth tone map,
// no double module mode, no user effects and no patches; it sends its memory in whole dumps only (0C 00 00).
// The SC-8820 (groups: 2, whole: true) is the same with groups A and B.
//
//   const SC = soundCanvas88({ id, name, data, tables, kits, identity, deviceIds, unitSetup, pro })   SC.def, SC.memory()
//     tables: the module of tones and starting values; pro: { EFFECTS, EFX_TEXTS, PATCHES, USER_EFFECTS, USER_PATCHES } (SC-88Pro, SK-88Pro);
//     plain: { absent(ad), eq, note } an instrument with the same engine and no user memories (G-800, G-1000): only the addresses of its manual, one
//     read of everything (0C 00 00, size 0). mapText: the names of the tone maps. A kit whose values are not known has null for them.
//     pro.inputKeepsKit: a drum part whose MIDI input changes keeps its kit number (SK-88Pro)

import { dt1, rq1, parseDt1, readBlock, addrToInt, intToAddr } from '../../core/midi/roland.js';
import { fromBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam, writeShown, paramRange } from '../../core/model/memmap.js';
import { charRange } from '../generic/namefield.js';
import { GS_MODEL, BLOCK_OF_PART, partOfBlock, hexBytes, noteText, panText, partPanText } from './roland-gs.js';
import { LCD_MODEL, TEXT_SIZE, REVERBS, CHORUSES, tuneText } from './roland-sc-common.js';
import { insertionEffects, imageAt, patchOfSystem, patchOfEq, patchPartAddr, FX, PATCH, PATCH_FX, PATCH_PART, PATCH_PART_SIZE } from './roland-sc88pro-efx.js';
import { sc88Translators } from './roland-sc88-translate.js';
import { pictureAction, PICTURE_AT } from './roland-sc-picture.js';

// ------------------------------------------------------------------ memory
export const RAM_SIZE = 0x4060, PRO_RAM_SIZE = 0x6060, RAM_SIZE_4 = 0x8aa0, PART = 112, MORE = 32, MAP = 908, KIT = 0x590, TONE = 11;
/** Per module: system and effects, EQ, parts, more of each part, the two drum maps. */
const SYS = [0x0040, 0x1540, 0x6060, 0x7560], EQ = SYS.map((a) => a + 0x748), PARTS_AT = SYS.map((a) => a + 0x48), MORE_AT = SYS.map((a) => a + 0x788);
const MAPS_AT = SYS.flatMap((a) => [a + 0x988, a + 0xf44]); // A1, A2, B1, B2 (C1 ...); 3 x 128 of instruments, then the tables
const TABLES_AT = 0x180, DELAY_AT = 0x50c, KIT_NOW = 0x590; // KIT_NOW: tone map, number, program of the kit loaded
const COMMON_2 = 0x8a60, portAt = (i) => (i < 32 ? PORTS + i : COMMON_2 + i); // MIDI inputs of the parts; those of C and D in a second block
const PORTS = 0x20, USER_TONE_AT = 0x2a40, USER_KIT_AT = 0x3540, TONE_BANK = 0x580, USER_FX_AT = 0x4060, USER_PATCH_AT = 0x4860;
/** Where an object's bytes lie in that memory: [offset, size]. */
export const AREAS_88 = {
  gsParts: [...[0, 1].flatMap((m) => [[PARTS_AT[m], 16 * PART], [MORE_AT[m], 16 * MORE]]), [PORTS, 32]],
  gsDrums: MAPS_AT.slice(0, 4).flatMap((a) => [[a + TABLES_AT, MAP], [a + DELAY_AT, 128]]),
  gsSystem: [...[0, 1].flatMap((m) => [[SYS[m], 72], [EQ[m], 64]]), [0, 2]],
  gsUserKits: [[USER_KIT_AT, 2 * KIT]],
};
const AREAS_PRO = { ...AREAS_88, gsSystem: [...AREAS_88.gsSystem.slice(0, -1), [0, 8]] };
/** SC-8850 (four groups of parts), SC-8820 (two): the groups share one system; no user effects, no patches. */
const areasOf = (G) => ({
  gsParts: [...SYS.slice(0, G).flatMap((_, m) => [[PARTS_AT[m], 16 * PART], [MORE_AT[m], 16 * MORE]]), [PORTS, 32], ...(G > 2 ? [[COMMON_2 + PORTS, 32]] : [])],
  gsDrums: MAPS_AT.slice(0, 2 * G).flatMap((a) => [[a + TABLES_AT, MAP], [a + DELAY_AT, 128]]),
  gsSystem: [[SYS[0], 72], [EQ[0], 64], [0, 8]],
  gsUserKits: AREAS_88.gsUserKits,
});
const layoutOf = (AREAS) => {
  const sizeOf = (key) => AREAS[key].reduce((n, [, s]) => n + s, 0);
  /** The object's bytes out of the memory, and back in. */
  const gather = (ram, key) => { const d = new Uint8Array(sizeOf(key)); let at = 0; for (const [o, s] of AREAS[key]) { d.set(ram.subarray(o, o + s), at); at += s; } return d; };
  /** Offset in the object of a byte of the memory. */
  const within = (key, a) => { let at = 0; for (const [o, s] of AREAS[key]) { if (a >= o && a < o + s) return at + a - o; at += s; } throw new Error(`${key}: ${a.toString(16)}`); };
  return { AREAS, sizeOf, gather, within };
};
const LAYOUT = layoutOf(AREAS_88), LAYOUT_PRO = layoutOf(AREAS_PRO), LAYOUT_4 = layoutOf(areasOf(4)), LAYOUT_2 = layoutOf(areasOf(2));
export const { gather } = LAYOUT;

const MODES = [[0, 'Single: one unit of 32 parts'], [1, 'Double: two units of 16 parts']];
const OFFON = [[0, 'Off'], [1, 'On']];
const signed = (centre, unit = '') => (v) => `${v > centre ? '+' : ''}${v - centre}${unit}`;
const named = (list) => list.map((l, i) => [i, l]);
const pad = (n) => String(n).padStart(3, '0');
export const partName = (m, b) => `${'ABCD'[m]}${String(partOfBlock(b)).padStart(2, '0')}`;
export const DELAYS = ['Delay1', 'Delay2', 'Delay3', 'Delay4', 'PanDelay1', 'PanDelay2', 'PanDelay3', 'PanDelay4', 'Dly ToRev', 'PanRepeat'];
const steps = (from, to, by) => Array.from({ length: Math.round((to - from) / by) + 1 }, (_, i) => from + i * by);
/** Delay time 1-115 as the display shows it. */
export const DELAY_MS = [...steps(0.1, 2, 0.1), ...steps(2.2, 5, 0.2), ...steps(5.5, 10, 0.5), ...steps(11, 20, 1), ...steps(22, 50, 2), ...steps(55, 100, 5), ...steps(110, 200, 10), ...steps(220, 500, 20), ...steps(550, 1000, 50)];
const delayTime = (v) => { const t = DELAY_MS[v - 1]; return t === 1000 ? '1 s' : `${t < 10 ? t.toFixed(1) : t} ms`; };
const ratioText = (v) => `${Math.round((v * 100) / 24)}%`;
const fineText = (v) => `${v > 8192 ? '+' : ''}${(Math.min(999, Math.round(((v - 8192) * 1000) / 8192)) / 10).toFixed(1)} cent`;
const KEY_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** Note delay: about how long a tone without a delay of its own waits. */
const WAITS = [[65, 7], [66, 8], [68, 26], [72, 64], [80, 150], [88, 280], [96, 450], [104, 680], [112, 990]];
const waitText = (v) => { if (v <= 64) return v === 64 ? '0' : String(v - 64); const i = WAITS.findIndex(([x]) => x >= v); if (i < 0) return `+${v - 64} (over 1 s)`; const [x1, t1] = WAITS[i], [x0, t0] = WAITS[i - 1] ?? [64, 0]; return `+${v - 64} (${Math.round(t0 + ((t1 - t0) * (v - x0)) / (x1 - x0))} ms)`; };

const MODIFY = ['Vib. Rate', 'Vib. Depth', 'Cutoff Freq', 'Resonance', 'Attack Time', 'Decay Time', 'ReleaseTime', 'Vib. Delay'];
const RX = [[0x03, 'Pitch bend', 14], [0x04, 'Channel aftertouch', 13], [0x05, 'Program change', 12], [0x06, 'Control change', 11], [0x07, 'Poly aftertouch', 10],
  [0x08, 'Notes', 9], [0x09, 'RPN', 0], [0x0a, 'NRPN', 15], [0x0b, 'Modulation', 1], [0x0c, 'Volume', 2], [0x0d, 'Pan', 3], [0x0e, 'Expression', 4],
  [0x0f, 'Hold 1', 5], [0x10, 'Portamento', 6], [0x11, 'Sostenuto', 7], [0x12, 'Soft', 8]]; // [address, label, bit of the word at 2]
const CONTROLLERS = ['Modulation', 'Pitch bend', 'Channel aftertouch', 'Poly aftertouch', 'CC1', 'CC2'];
const CTL_AT = [0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11];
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

/** The settings of a drum note: address 41 (map * 10 + a) note, its table in the map; `u`: the table of a user drum set. */
const TO_DELAY = 8; // in the switches of a drum note: it goes to the delay, not to the chorus
const DRUM = [
  { a: 1, u: 1, at: 0x180, label: 'Pitch', extra: { min: 0, max: 127, format: noteText }, help: 'The note the instrument sounds at; each kit has its own.' },
  { a: 2, u: 2, at: 0x200, label: 'Level', extra: { min: 0, max: 127 }, help: 'The instrument\'s level.' },
  { a: 3, u: 3, at: 0x280, label: 'Group', extra: { min: 0, max: 127, input: 'number', format: (v) => (v ? String(v) : 'Off') }, help: 'Instruments of one group cut each other off (open and closed hi-hat).' },
  { a: 4, u: 4, at: 0x300, label: 'Pan', extra: { min: 0, max: 127, format: partPanText }, help: 'Left to right; Rnd: random.' },
  { a: 5, u: 5, at: 0x380, label: 'Reverb', extra: { min: 0, max: 127 }, help: 'Reverb send; the part\'s own reverb send scales it.' },
  { a: 6, u: 6, at: 0x400, label: 'Chorus', extra: { min: 0, max: 127 }, help: 'Chorus send, scaled by the part\'s own. A note goes to the chorus or to the delay: the one you set last.' },
  { a: 9, u: 9, at: DELAY_AT, label: 'Delay', extra: { min: 0, max: 127 }, help: 'Delay send, scaled by the part\'s own. A note goes to the chorus or to the delay: the one you set last.' },
  { a: 7, u: 7, at: 0x480, bit: 0, label: 'Note off', extra: { options: OFFON, control: 'switch' }, help: 'On: the sound stops when the key is released.' },
  { a: 8, u: 8, at: 0x480, bit: 4, label: 'Note on', extra: { options: OFFON, control: 'switch' }, help: 'Off: the instrument does not play.' },
];
/** The tables of a user drum set in its memory: by address 21 tt. */
const USER_TABLE = [0x580, 0x000, 0x080, 0x100, 0x180, 0x200, 0x280, 0x300, 0x300, 0x380, 0x400, 0x480, 0x500];

const toNibbles = (bytes) => Array.from(bytes).flatMap((b) => [b >> 4, b & 15]);
const fromNibbles = (nib) => Uint8Array.from({ length: nib.length >> 1 }, (_, i) => ((nib[2 * i] & 15) << 4) | (nib[2 * i + 1] & 15));
const ascii = (d) => String.fromCharCode(...d).replace(/[^\x20-\x7e]/g, ' ').trimEnd();

// The buttons as the owner's manuals of both units name them.
const SYSTEM_PAGES = 'SC-55 MAP and EQ (▲ ▼) together; ▲ or ▼ for the page', ALL_PAGES = 'ALL, then PART ◄ and ► together; ▲ or ▼ for the page';
const SETUP = [
  { name: 'COMPUTER switch', value: 'MIDI', where: 'On the back', need: 'using the MIDI sockets.', required: true, more: 'Switch the unit off before you move it.' },
  { name: 'MIDI cable', value: 'MIDI IN A', where: 'On the back', need: 'reaching the parts by the names shown here.', required: true, more: 'All 32 parts are edited over this one input; on MIDI IN B parts A and B change places.' },
  { name: 'Device ID', value: '17', where: 'ALL, then MIDI CH ◄ ►', need: 'everything.', required: true, more: 'Another number works too: set the same device ID on the Connect page, counted from 0 (17 is 16).' },
  { name: 'OUT/THRU', value: 'OUT', where: SYSTEM_PAGES, need: 'reading from the unit.', required: true, more: 'Counts after the unit is switched off and on.' },
  { name: 'InMode', value: 'Standard', where: SYSTEM_PAGES, need: 'reaching the parts by the names shown here.', more: 'Counts after the unit is switched off and on.' },
  { name: 'Rx Sys.Mode', value: 'On', where: SYSTEM_PAGES, need: 'the System mode button.' },
  { name: 'Rx GS Reset', value: 'On', where: ALL_PAGES, need: 'the GS reset button.' },
  { name: 'Backup', value: 'On', where: SYSTEM_PAGES, need: 'keeping your settings when it is switched off.' },
];

export function soundCanvas88(cfg) {
  const { name, data: D, tables: T, pro, plain } = cfg;
  const { TONES, NOTES, VALUES, REVERB_PRESETS, CHORUS_PRESETS, DELAY_PRESETS } = T;
  // four: the SC-8850. 64 parts in groups A-D, always one unit: one system, drum maps that go with the group. Messages reach
  // the groups of the input they come in on (A or B); C and D, whose inputs exist on USB only, take the bulk messages 68 / 69 / 78 / 79.
  // The SC-8820 (whole) works the same way with groups A and B alone.
  const G = cfg.groups ?? 2, four = G > 2 || !!cfg.whole, GROUPS = Array.from({ length: G }, (_, m) => m), COUNT = 16 * G, MAPS = Array.from({ length: 2 * G }, (_, i) => i);
  const { AREAS, sizeOf, gather, within } = four ? (G > 2 ? LAYOUT_4 : LAYOUT_2) : pro ? LAYOUT_PRO : LAYOUT, SIZE = four ? (G > 2 ? RAM_SIZE_4 : RAM_SIZE) : pro ? PRO_RAM_SIZE : RAM_SIZE;
  const TOP = TONES.length; // the unit's own tone map, the one it starts with
  const fxs = pro ? insertionEffects(pro) : null, userMem = !!pro && !four; // user effects and user patches
  const dev = (ctx) => ctx?.deviceId ?? 0x10;
  const set = (addr, data, ctx) => dt1(GS_MODEL, dev(ctx), addr, data);

  // ---------------------------------------------------------------- tones and kits; map 1: SC-55, 2: SC-88, 3: SC-88Pro
  const MAP_TEXT = cfg.mapText ?? ['', 'SC-55', 'SC-88', 'SC-88Pro', cfg.ownMap ?? 'SC-8850'];
  const MAP_BUTTON = cfg.mapButton ?? `the MAP button${TOP > 2 ? 's' : ''}`; // false: the unit has none
  const hasUser = (map) => !plain && map > 1; // user instruments and drum sets
  const toneName = (map, bank, pc) => TONES[map - 1]?.[pc]?.find(([b]) => b === bank)?.[1] ?? null;
  const number = (bank, pc) => `${pad(pc + 1)}${bank ? `-${bank}` : ''}`;
  const TONE_OPTIONS = TONES.map((t) => t.flatMap((list, pc) => list.map(([bank, n]) => [bank * 256 + pc, `${number(bank, pc)} ${n}`])));
  const USER_OPTIONS = [64, 65].flatMap((bank) => Array.from({ length: 128 }, (_, pc) => [bank * 256 + pc, `${number(bank, pc)} User instrument`]));
  const MAPS_DOWN = Array.from({ length: TOP }, (_, i) => TOP - i);
  const inMapText = (map) => (map === TOP ? '' : ` (${MAP_TEXT[map]} map)`);
  const ALL_TONES = MAPS_DOWN.flatMap((map) => TONE_OPTIONS[map - 1].map(([v, l]) => [map * 65536 + v, `${l}${inMapText(map)}`]));
  const KITS = cfg.kits.map((list, i) => list.map(([pc, kit, notes, values]) => ({ map: i + 1, pc, name: kit, notes: NOTES[notes], values })));
  const ALL_KITS = MAPS_DOWN.flatMap((map) => KITS[map - 1]);
  const kitValues = (k) => (k.values === null ? null : fromBase64(VALUES[k.values])); // tables and name
  const kitOf = (map, pc) => KITS[map - 1]?.find((k) => k.pc === pc) ?? null;
  const kitNote = (map, pc, note) => kitOf(map, pc)?.notes.find(([n]) => n === note)?.[1] ?? null;
  const userKitName = (ctx, i) => { const d = ctx?.loaded?.has?.('gsUserKits') ? ctx.data?.gsUserKits : null; return d ? ascii(d.subarray(i * KIT + 0x580, i * KIT + 0x58c)) : ''; };
  const KIT_OPTIONS = (map, ctx) => [...KITS[map - 1].map((k) => [k.pc, `${pad(k.pc + 1)} ${k.name}`]), ...(hasUser(map) ? [0, 1] : []).map((i) => [64 + i, `${pad(65 + i)} User ${i + 1}${userKitName(ctx, i) ? `: ${userKitName(ctx, i)}` : ''}`])];
  const withNow = (list, v) => (list.some(([x]) => x === v) ? list : [...list, [v, `${number(v >> 8, v & 255)} (no sound)`]]);

  // ---------------------------------------------------------------- parts of the parts object
  const P = (m, b) => m * 16 * (PART + MORE) + b * PART, X = (m, b) => m * 16 * (PART + MORE) + 16 * PART + b * MORE, PORT = COUNT * (PART + MORE);
  const mapOf = (d, m, b) => { const x = X(m, b), v = d[x] || d[x + 1]; return v >= 1 && v <= TOP ? v : TOP; };
  const noteMode = (map) => (map === 1 ? 0 : 1); // repeated notes of a kit: Single, or Limited multi
  /** Part mode in byte 5 of a part. The SC-8850 leaves the number of the drum map there when a part goes back to Normal, and any
   *  choice puts Assign mode (its low bits) back. */
  const modeBits = (was, v) => (four ? (v ? (was & 0x8c) | 0x10 | (v << 5) : was & ~0x13) | 1 : (was & 0x8f) | (v ? 0x10 | (v << 5) : 0));
  const isRhythm = (d, m, b) => !!(d[P(m, b) + 5] & 0x10);
  /** 0, 1 or 2: the drum map of its module a part plays. */
  const rhythmMap = (d, m, b) => (isRhythm(d, m, b) ? (d[P(m, b) + 5] & 0x20 ? 1 : 2) : 0);
  const portOf = (d, m, b) => (four ? m : d[PORT + m * 16 + b] ? 1 : 0);
  /** The drum map a part plays, 0-3 (A1, A2, B1, B2), or -1. A or B follows the part's MIDI input, not its name; on the SC-8850 its name (0-7). */
  const drumMap = (d, m, b) => (isRhythm(d, m, b) ? portOf(d, m, b) * 2 + rhythmMap(d, m, b) - 1 : -1);
  /** The other parts on a part's drum map, as the unit looks for them. */
  const sameMap = (d, m, b) => { const map = drumMap(d, m, b), out = []; if (map >= 0) for (let i = COUNT - 1; i >= 0; i--) if (i !== m * 16 + b && drumMap(d, i >> 4, i & 15) === map) out.push([i >> 4, i & 15]); return out; };

  // ---------------------------------------------------------------- parameters
  // Each has `ad`, the address of the message that carries it, and `sendAt(d) -> [[address, data], ...]` when that is not
  // simply its byte.
  const byteAt = (d, at) => [d[at]];
  const SYSTEM = [], PARTS = [], DRUMS = [], USER = [], TONEP = [];
  const base = (m) => (m ? 0x50 : 0x40);
  const MODE_AT = within('gsSystem', 0);
  const single = (d) => d[MODE_AT] !== 1; // Mode 1
  /** Not shown: module B in Mode 1; what Mode 2 has not got (delay, EQ, reverb predelay, chorus to delay). */
  const hide = (m, one) => (m || one ? { dynamic: (d) => ({ hidden: single(d) ? !!m : one }) } : {});
  for (const m of four ? [0] : [0, 1]) {
    const M = 'AB'[m], S = within('gsSystem', SYS[m]), E = within('gsSystem', EQ[m]);
    const sys = (key, label, mid, a, at, group, extra) => SYSTEM.push({ key: `${M}_${key}`, label, offset: at, section: M, group, ad: [base(m), mid, a], min: extra.options ? undefined : 0, max: extra.options ? undefined : 127, ...hide(m, group === 'Delay' || group === 'EQ' || a === 0x37 || a === 0x40), ...extra });
    sys('tune', 'M. Tune', 0, 0, S, 'Master', { size: 2, min: 0x18, max: 0x7e8, format: tuneText, help: 'The pitch of A4 in Hz.', sendAt: (d) => [[[base(m), 0, 0], toNibbles(d.subarray(S, S + 2))]] });
    sys('volume', 'Level', 0, 4, S + 2, 'Master', {});
    sys('keyShift', 'Key shift', 0, 5, S + 5, 'Master', { min: 0x28, max: 0x58, format: signed(64), help: 'Semitones, for every part but the drums.' });
    sys('pan', 'Pan', 0, 6, S + 6, 'Master', { min: 1, max: 127, format: panText });
    const macro = (at, rows) => ({ after: (d, v) => { rows[v]?.forEach((x, i) => { d[at + i] = x; }); } });
    const fx = (key, label, a, at, group, extra = {}) => sys(key, label, 1, a, S + at, group, extra);
    fx('revMacro', 'Reverb', 0x30, 0x2a, 'Reverb', { options: named(REVERBS), ...macro(S + 0x2b, REVERB_PRESETS), help: 'Chooses a reverb and sets all its values.' });
    fx('revChar', 'Character', 0x31, 0x2b, 'Reverb', { options: named(REVERBS), help: 'The reverb type alone; the other values stay.' });
    fx('revLpf', 'Pre-LPF', 0x32, 0x2c, 'Reverb', { max: 7, help: 'Cuts the highs going into the reverb.' });
    fx('revLevel', 'Level', 0x33, 0x2d, 'Reverb');
    fx('revTime', 'Time', 0x34, 0x2e, 'Reverb');
    fx('revFb', 'Delay feedback', 0x35, 0x2f, 'Reverb', { help: 'For the characters Delay and PanDelay.' });
    fx('revToCho', 'Send to chorus', 0x36, 0x30, 'Reverb', { help: 'No page of the unit shows it.' });
    fx('revPre', 'Predelay', 0x37, 0x31, 'Reverb', { format: (v) => `${v} ms`, help: 'The time before the reverb starts.' });
    fx('choMacro', 'Chorus', 0x38, 0x32, 'Chorus', { options: named(CHORUSES), ...macro(S + 0x33, CHORUS_PRESETS), help: 'Chooses a chorus and sets all its values.' });
    fx('choLpf', 'Pre-LPF', 0x39, 0x33, 'Chorus', { max: 7, help: 'Cuts the highs going into the chorus.' });
    fx('choLevel', 'Level', 0x3a, 0x34, 'Chorus');
    fx('choFb', 'Feedback', 0x3b, 0x35, 'Chorus');
    fx('choDelay', 'Delay', 0x3c, 0x36, 'Chorus');
    fx('choRate', 'Rate', 0x3d, 0x37, 'Chorus');
    fx('choDepth', 'Depth', 0x3e, 0x38, 'Chorus');
    fx('choToRev', 'Send to reverb', 0x3f, 0x39, 'Chorus');
    fx('choToDly', 'Send to delay', 0x40, 0x3a, 'Chorus');
    fx('dlyMacro', 'Delay', 0x50, 0x3b, 'Delay', { options: named(DELAYS), ...macro(S + 0x3c, DELAY_PRESETS), help: 'Chooses a delay and sets all its values.' });
    fx('dlyLpf', 'Pre-LPF', 0x51, 0x3c, 'Delay', { max: 7, help: 'Cuts the highs going into the delay.' });
    fx('dlyTime', 'Time center', 0x52, 0x3d, 'Delay', { min: 1, max: 0x73, format: delayTime });
    fx('dlyLeft', 'Time left', 0x53, 0x3e, 'Delay', { min: 1, max: 0x78, format: ratioText, help: 'A part of the center time.' });
    fx('dlyRight', 'Time right', 0x54, 0x3f, 'Delay', { min: 1, max: 0x78, format: ratioText, help: 'A part of the center time.' });
    fx('dlyLevC', 'Level center', 0x55, 0x40, 'Delay');
    fx('dlyLevL', 'Level left', 0x56, 0x41, 'Delay');
    fx('dlyLevR', 'Level right', 0x57, 0x42, 'Delay');
    fx('dlyLevel', 'Level', 0x58, 0x43, 'Delay', { help: 'The level of all three.' });
    fx('dlyFb', 'Feedback', 0x59, 0x44, 'Delay', { format: signed(64) });
    fx('dlyToRev', 'Send to reverb', 0x5a, 0x45, 'Delay');
    [['eqLowF', 'EQ low frequency', { options: named(plain?.eq[0] ?? ['200 Hz', '400 Hz']) }], ['eqLowG', 'EQ low gain', { min: 0x34, max: 0x4c, format: signed(64) }],
      ['eqHighF', 'EQ high frequency', { options: named(plain?.eq[1] ?? ['3 kHz', '6 kHz']) }], ['eqHighG', 'EQ high gain', { min: 0x34, max: 0x4c, format: signed(64) }]].forEach(([key, label, extra], i) => sys(key, label, 2, i, E + i, 'EQ', extra));
    const used = new Set(SYSTEM.filter((p) => p.section === M).flatMap((p) => [p.offset, ...(p.size === 2 ? [p.offset + 1] : [])]));
    for (let i = 0; i < 136; i++) if (!used.has(S + i) && !(i >= 8 && i < 24) && !(fxs && !m && i >= 72 + 4 && i < 72 + 4 + FX)) SYSTEM.push({ key: `${M}_x${i}`, label: `Byte ${i}`, offset: S + i, section: M, readOnly: true, hidden: true, group: 'Not used' });
  }
  SYSTEM.push({ key: 'mode', label: 'System mode', offset: MODE_AT, section: 'A', group: 'Whole unit', options: MODES, readOnly: true, hidden: four || !!plain, help: 'Changed with the System mode button above: it resets the unit.' });
  SYSTEM.push({ key: 'unitVolume', label: 'Volume', offset: MODE_AT + 1, section: 'A', group: 'Whole unit', ...(four ? { readOnly: true, hidden: true } : { ad: [0, 0, 4] }), min: 0, max: 127, help: 'Over the levels of A and B. No page of the unit shows it.' });
  const FX_AT = fxs ? within('gsSystem', EQ[0]) + 4 : -1; // the insertion effect, of module A
  if (fxs) {
    SYSTEM.push(...fxs.params({ at: FX_AT, key: (k) => `fx${k}`, section: 'E', users: userMem, extra: (k, n) => (k === 2 || k === 0x1a ? {} : { ad: [0x40, 3, k], ...(n > 1 ? { sendAt: (d) => [[[0x40, 3, 0], [d[FX_AT], d[FX_AT + 1]]]] } : {}) }) }));
    const unit = (i, key, label, a, extra) => SYSTEM.push({ key, label, offset: MODE_AT + i, section: 'A', group: 'Whole unit', ad: a === null ? undefined : [0, 0, a], ...extra });
    if (four) [2, 3, 4, 5, 6, 7].forEach((i) => unit(i, `common${i}`, `Byte ${i}`, null, { readOnly: true, hidden: true, group: 'Not used' })); else {
    unit(2, 'outMode', 'Output mode', 5, { options: [[0, 'Sel: each part to its Output'], [1, 'Fix: all to OUTPUT 1']], help: 'Sys.OUTMode. Fix in double module mode: A to OUTPUT 1, B to OUTPUT 2.' });
    unit(6, 'patchPort', 'Patch MIDI input', 2, { options: [[0, 'A'], [1, 'B']], help: 'The input whose program changes select patches.' });
    unit(7, 'patchChannel', 'Patch channel', 3, { options: [...Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]), [16, 'Off']], help: 'A program change on this channel loads a patch instead of a tone.' });
    [3, 4, 5].forEach((i) => unit(i, `patch${i}`, `Byte ${i}`, null, { readOnly: true, hidden: true, group: 'Not used' }));
    }
  }

  const MAP_CHOICES = Array.from({ length: TOP }, (_, i) => [i + 1, MAP_TEXT[i + 1]]);
  // the SC-8850 takes these, but neither its dumps nor its manual know them: they would be lost with every read
  const NOT_DUMPED = { ad: undefined, sendAt: undefined, readOnly: true, hidden: true, group: 'Not used' };
  for (const m of GROUPS) for (let b = 0; b < 16; b++) {
    const o = P(m, b), x = X(m, b), sec = `${'abcd'[m]}${b.toString(16)}`, hh = base(m);
    const p = (mid, a, label, at, extra) => PARTS.push({ key: `${sec}_${mid.toString(16)[0]}${a.toString(16).padStart(2, '0')}`, label, offset: at, section: sec, module: m, block: b, mid, a, ad: [hh, mid | b, a], min: extra.options ? undefined : 0, max: extra.options ? undefined : 127, ...extra, ...(m > 1 && mid ? { ad: undefined, sendAt: undefined } : {}), ...(four && ((mid === 0x40 && a !== 0x20 && a > 1 && (a < 0x21 || a > 0x22)) || (mid === 0x10 && (a === 0x38 || a >= 0x60))) ? NOT_DUMPED : {}) });
    // the same number in the other tone map; where there is none, the main tone (or the first kit)
    const inMap = (d) => {
      const map = mapOf(d, m, b), [bank, pc] = [d[o], d[o + 1]];
      if (isRhythm(d, m, b)) { if (!kitOf(map, pc) && !(hasUser(map) && (pc === 64 || pc === 65))) d[o + 1] = 0; } else if (!(hasUser(map) && (bank === 64 || bank === 65)) && !toneName(map, bank, pc)) d[o] = 0;
    };
    const toneMessages = (d) => [[[hh, 0x40 | b, 0], [d[x], d[x + 1]]], [[hh, 0x10 | b, 0], [d[o], d[o + 1]]]];
    const mapMessages = (d) => { const n = Uint8Array.from(d); inMap(n); return toneMessages(n); };
    const mapChanged = (d) => { inMap(d); follow(d); if (!four && !isRhythm(d, m, b) && (d[o] & 0xfe) !== 64) d.fill(64, x + 6, x + 14); };
    /** A drum part comes to a map: it takes the kit of the map's other parts, or the first kit. */
    const joinMap = (d) => {
      const like = sameMap(d, m, b)[0];
      if (like) { d.copyWithin(o, P(...like), P(...like) + 2); d.copyWithin(x, X(...like), X(...like) + 2); if (fxs) d[o + 5] = (d[o + 5] & 0xfc) | (d[P(...like) + 5] & 3); } else { if (fxs) d[x] = 0; d[o] = 0; d[o + 1] = 0; d[o + 5] = (d[o + 5] & 0xfc) | noteMode(mapOf(d, m, b)); }
    };
    // a drum part's kit is loaded into its map: every part on that map plays it
    const follow = (d) => { for (const [n, y] of sameMap(d, m, b)) { d.copyWithin(P(n, y), o, o + 2); d.copyWithin(X(n, y), x, x + 2); d[P(n, y) + 5] = (d[P(n, y) + 5] & 0xfc) | noteMode(mapOf(d, m, b)); } if (isRhythm(d, m, b)) d[o + 5] = (d[o + 5] & 0xfc) | noteMode(mapOf(d, m, b)); };
    p(0x10, 0x00, 'Tone', o, {
      size: 2, options: TONE_OPTIONS[TOP - 1], group: 'Part', sendAt: toneMessages, help: 'Number, variation and name. A drum part plays a drum kit.',
      dynamic: (d, ctx) => { const v = d[o] * 256 + d[o + 1], map = mapOf(d, m, b); return { options: withNow(isRhythm(d, m, b) ? KIT_OPTIONS(map, ctx) : hasUser(map) ? [...TONE_OPTIONS[map - 1], ...USER_OPTIONS] : TONE_OPTIONS[map - 1], v) }; },
      after: (d, v, ctx) => {
        follow(d);
        if (four || isRhythm(d, m, b)) return;
        d.fill(64, x + 6, x + 14);
        const mine = v >> 8 === 64 + (cur.tone >> 7) && (v & 255) === (cur.tone & 127) && ctx?.loaded?.has?.('gsUserTone') ? ctx.data?.gsUserTone : null;
        if (mine) d.set(mine.subarray(3, 11), x + 6);
      },
    });
    p(0x40, 0x00, 'Tone map', x, { options: [[0, 'Default'], ...MAP_CHOICES], ...(four ? { dynamic: (d) => (d[x] === 0x7a ? { options: [[0, 'Default'], ...MAP_CHOICES, [0x7a, 'GM2 (names may differ)']] } : {}) } : {}), group: 'Part', relayout: true, sendAt: mapMessages, after: mapChanged, help: `Whose tones the numbers mean. Default: the part's Default map (${MAP_BUTTON}).` });
    p(0x40, 0x01, 'Default map', x + 1, { options: MAP_CHOICES, group: 'Part', relayout: true, sendAt: mapMessages, after: mapChanged, help: MAP_BUTTON ? `${MAP_BUTTON[0].toUpperCase()}${MAP_BUTTON.slice(1)}: what counts while Tone map is Default.` : 'What counts while Tone map is Default.' });
    p(0x10, 0x02, 'Channel', o + 4, { options: [...Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]), [16, 'Off']], group: 'Part', help: 'The MIDI channel the part receives.' });
    p(0x00, 0x01, 'MIDI input', PORT + m * 16 + b, { options: named([...'ABCD'].slice(0, G)), group: 'Part', ad: [0, 1, m * 16 + b], help: cfg.inputHelp ?? (four ? 'A is MIDI IN 1, B is MIDI IN 2. C and D exist only over USB.' : 'MIDI IN A or MIDI IN B.'), ...(four ? { after: (d) => { if (d[o + 4] === 16) d[o + 4] = 0; } } : pro && !pro.inputKeepsKit ? { after: (d) => { if (isRhythm(d, m, b)) joinMap(d); } } : {}) }); // the SC-88Pro gives a drum part the kit of its new map, the SK-88Pro does not
    const bits = (a, label, mask, extra) => { const shift = Math.log2(mask & -mask); p(0x10, a, label, o + 5, { shift, bits: mask >> shift === 1 ? 1 : 2, ...extra, sendAt: (d) => [[[hh, 0x10 | b, a], [(d[o + 5] & mask) >> shift]]] }); };
    bits(0x13, 'Mono / poly', 0x80, { options: [[0, 'Mono'], [1, 'Poly']], group: 'Part', control: 'switch' });
    bits(0x14, 'Repeated notes', 0x03, { options: [[0, 'Single'], [1, 'Limited multi'], [2, 'Full multi']], group: 'Part', ...(m > 1 && b ? { dynamic: (d) => ({ hidden: isRhythm(d, m, b) }) } : {}), help: 'Assign mode: a key struck again stops its last note (Single), keeps some, or keeps every one ringing.' });
    p(0x10, 0x15, 'Part mode', o + 5, {
      options: [[0, 'Normal'], [1, 'Drum 1'], [2, 'Drum 2']], get: (d) => rhythmMap(d, m, b), set: (d, v) => { d[o + 5] = modeBits(d[o + 5], v); }, group: 'Part', relayout: true,
      sendAt: (d) => [[[hh, 0x40 | b, 0], [d[x], d[x + 1]]], [[hh, 0x10 | b, 0x15], [rhythmMap(d, m, b)]], ...(fxs && !isRhythm(d, m, b) ? [[[hh, 0x10 | b, 0], [0, 0]]] : [])], help: four ? 'Each group of 16 parts has two drum maps. A new drum part takes the kit of the map\'s other parts, or the first kit.' : 'The drum maps are those of the part\'s MIDI input. A new drum part takes the kit of the map\'s other parts, or the first kit.',
      after: (d, v) => {
        const like = v ? sameMap(d, m, b)[0] : undefined;
        if (like) { d.copyWithin(o, P(...like), P(...like) + 2); d.copyWithin(x, X(...like), X(...like) + 2); if (four) d[o + 5] = (d[o + 5] & 0xfc) | noteMode(mapOf(d, m, b)); return; }
        d[o] = 0; d[o + 1] = 0;
        if (v) d[o + 5] = (d[o + 5] & 0xfc) | noteMode(mapOf(d, m, b)); else if (!four) d.fill(64, x + 6, x + 14);
      },
    });
    p(0x10, 0x16, 'Key shift', o + 6, { min: 0x28, max: 0x58, format: signed(64), group: 'Pitch', help: 'Semitones.' });
    p(0x10, 0x2a, 'Fine tune', o + 0x2b, { max: 16383, format: fineText, group: 'Pitch', get: (d) => (((d[o + 0x2b] + 64) & 127) << 7) | (d[o + 0x37] & 127), set: (d, v) => { d[o + 0x2b] = ((v >> 7) - 64) & 255; d[o + 0x37] = v & 127; }, sendAt: (d) => [[[hh, 0x10 | b, 0x2a], [(d[o + 0x2b] + 64) & 127, d[o + 0x37] & 127]]] });
    p(0x10, 0x17, 'Fine offset', o + 7, { min: 8, max: 0xf8, format: (v) => `${v > 128 ? '+' : ''}${((v - 128) / 10).toFixed(1)} Hz`, group: 'Pitch', help: 'Moves every note by the same number of Hz.', sendAt: (d) => [[[hh, 0x10 | b, 0x17], toNibbles([d[o + 7]])]] });
    p(0x10, 0x19, 'Level', o + 8, { group: 'Level' });
    p(0x10, 0x1c, 'Pan', o + 9, { format: partPanText, group: 'Level', help: 'Rnd: a random place for each note.' });
    p(0x10, 0x22, 'Reverb', o + 15, { group: 'Level', help: 'Reverb send.' });
    p(0x10, 0x21, 'Chorus', o + 14, { group: 'Level', help: 'Chorus send.' });
    p(0x10, 0x2c, 'Delay', o + 0x19, { group: 'Level', help: 'Delay send. Not in double module mode.' });
    p(0x40, 0x20, 'EQ', x + 3, { shift: 0, bits: 1, options: OFFON, control: 'switch', group: 'Level', help: 'Does the part go through the EQ? Not in double module mode.', sendAt: (d) => [[[hh, 0x40 | b, 0x20], [d[x + 3] & 1]]] });
    if (fxs) {
      p(0x40, 0x22, 'Insertion effect', x + 0x10, { options: OFFON, control: 'switch', group: 'Level', help: 'Does the part go through the insertion effect? Its own sends then count for nothing: the effect has its own.' });
      p(0x40, 0x21, 'Output', x + 0x0f, { options: [[0, 'OUTPUT 1'], [1, 'OUTPUT 2'], [2, 'OUTPUT 2 L'], [3, 'OUTPUT 2 R']].slice(0, cfg.oneOutput ? 1 : 4), ...(cfg.oneOutput ? { readOnly: true, hidden: true } : {}), group: 'Level', help: 'OUT Asgn. OUTPUT 2 carries no effects.' });
    }
    p(0x10, 0x1a, 'Velocity depth', o + 10, { group: 'Keys and velocity' });
    p(0x10, 0x1b, 'Velocity offset', o + 11, { group: 'Keys and velocity' });
    p(0x10, 0x1d, 'Lowest key', o + 12, { format: noteText, group: 'Keys and velocity', control: 'list' });
    p(0x10, 0x1e, 'Highest key', o + 13, { format: noteText, group: 'Keys and velocity', control: 'list' });
    MODIFY.forEach((label, i) => p(0x10, 0x30 + i, label, o + 0x10 + i, { format: signed(64), group: 'Tone', help: 'Added to the tone\'s own value.' }));
    p(0x10, 0x38, 'Note delay', x + 5, { format: waitText, group: 'Tone', help: 'Every note starts later. No page of the unit shows it.' });
    MODIFY.forEach((label, i) => p(0x40, 0x30 + i, `User ${label}`, x + 6 + i, { format: signed(64), group: 'From the user instrument', help: 'Set by the user instrument the part plays; selecting a tone sets it back.' }));
    p(0x40, 0x38, 'User Note delay', x + 14, { format: waitText, group: 'From the user instrument', help: 'Added to Note delay.' });
    p(0x40, 0x19, 'Second level', x + 4, { group: 'From the user instrument', help: 'Works with the part\'s Level. No page of the unit shows it.' });
    KEY_NAMES.forEach((n, i) => p(0x10, 0x40 + i, `Tuning ${n}`, o + 0x1a + i, { shift: 0, bits: 7, format: signed(64), group: 'Scale tuning', sendAt: (d) => [[[hh, 0x10 | b, 0x40 + i], [d[o + 0x1a + i] & 127]]] }));
    KEY_NAMES.forEach((n, i) => p(0x10, 0x60 + i, `Fine ${n}`, o + 0x1a + i, { shift: 7, bits: 1, options: OFFON, control: 'switch', group: 'Scale tuning', sendAt: (d) => [[[hh, 0x10 | b, 0x60 + i], [d[o + 0x1a + i] >> 7]]], help: 'On: the tuning goes in steps of about 0.3 cent instead of 1. No page of the unit shows it.' }));
    for (const [a, label, bit] of RX) p(0x10, a, `Receive ${label.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())}`, o + 2, { size: 2, shift: bit, bits: 1, options: OFFON, control: 'switch', group: 'Receive', sendAt: (d) => [[[hh, 0x10 | b, a], [(((d[o + 2] << 8) | d[o + 3]) >> bit) & 1]]] });
    const flag = (a, label, bit, off, extra) => p(0x10, a, label, o + 0x18, { options: OFFON, control: 'switch', group: 'Receive', get: (d) => ((d[o + 0x18] >> bit) & 1) ^ off, set: (d, v) => { d[o + 0x18] = (d[o + 0x18] & ~(1 << bit)) | ((v ^ off) << bit); }, sendAt: (d) => [[[hh, 0x10 | b, a], [((d[o + 0x18] >> bit) & 1) ^ off]]], ...extra });
    flag(0x23, 'Receive bank select', 0, 1, { help: 'CC 0 selects a variation of the tone.' });
    flag(0x24, 'Receive bank select LSB', 1, 1, { help: plain ? `CC 32 selects the tone map: ${MAP_CHOICES.map(([v, l]) => `${v} is ${l}`).join(', ')}.` : 'CC 32 selects the tone map: 1 is SC-55, 2 is SC-88'.concat(TOP > 3 ? `, 3 is SC-88Pro, 4 is ${MAP_TEXT[4]}.` : TOP > 2 ? ', 3 is SC-88Pro.' : '.') });
    flag(0x25, 'Tone that is missing', 2, 0, { options: [[0, 'Silent'], [1, 'Keep the last']], control: 'list', help: 'What a program change to a variation without a tone does.' });
    flag(0x26, '40 1x 26', 7, 0, { readOnly: true, hidden: true, group: 'Not used' });
    p(0x10, 0x1f, 'CC1 controller', o + 0x26, { control: 'cc', max: 0x5f, group: 'Receive', help: 'The controller number the CC1 page answers to.' });
    p(0x10, 0x20, 'CC2 controller', o + 0x27, { control: 'cc', max: 0x5f, group: 'Receive', help: 'The controller number the CC2 page answers to.' });
    CONTROLLERS.forEach((c, i) => CTL.forEach(([label, extra], k) => p(0x20, i * 16 + k, `${c}: ${label}`, o + 0x28 + i * 12 + CTL_AT[k], { ...extra, ...(!k && i === 1 ? { min: 0x40 } : {}), group: c, ctl: i })));
    for (const at of [...CONTROLLERS.map((_, i) => o + 0x2b + i * 12).filter((_a, i) => i > 1), x + 2, ...Array.from({ length: fxs ? 15 : 17 }, (_, i) => x + (fxs ? 17 : 15) + i)]) PARTS.push({ key: `${sec}_x${(at - (at >= x ? x : o)).toString(16)}${at >= x ? 'm' : ''}`, label: `Byte ${at}`, offset: at, section: sec, module: m, block: b, readOnly: true, hidden: true, group: 'Not used' });
  }

  const drumByte = (map, k, note) => within('gsDrums', MAPS_AT[map] + DRUM[k].at) + note;
  const NAME_AT = MAPS.map((i) => within('gsDrums', MAPS_AT[i] + 0x500));
  const mapName = (d, map) => ascii(d.subarray(NAME_AT[map], NAME_AT[map] + 12));
  const MAP_LABEL = MAPS.map((i) => `${'ABCD'[i >> 1]} Drum ${(i & 1) + 1}`);
  for (const map of MAPS) DRUM.forEach((c, k) => {
    for (let n = 0; n < 128; n++) {
      const at = drumByte(map, k, n), ad = [map > 1 ? 0x51 : 0x41, (map & 1) * 16 + c.a, n];
      DRUMS.push({ key: `m${map}_${k}_${n}`, label: `${c.label}, ${noteText(n)}`, offset: at, map, k, note: n, group: MAP_LABEL[map], ad, ...c.extra, ...(c.bit === undefined ? {} : { shift: c.bit, bits: 1, sendAt: (d) => [[ad, [(d[at] >> c.bit) & 1]]] }), ...(map > 3 ? { ad: undefined, sendAt: undefined } : {}), ...(k === 5 || k === 6 ? { after: (d, v) => { const s = drumByte(map, 7, n); d[s] = (v > 0) === (k === 6) ? d[s] | TO_DELAY : d[s] & ~TO_DELAY; } } : {}) });
    }
  });

  // ---------------------------------------------------------------- user drum sets
  const KIT_CHOICES = ALL_KITS.map((k) => [k.map * 256 + k.pc, `${pad(k.pc + 1)} ${k.name}${inMapText(k.map)}`]);
  const kitColumns = [
    { label: 'From kit', help: 'The kit the sound comes from.' }, { label: 'From key', help: 'The key of that kit whose sound plays here.' },
    ...DRUM.map((c, k) => ({ label: c.label, help: c.help, dims: k === 8 })),
  ];
  for (const s of [0, 1]) for (let n = 0; n < 128; n++) {
    const o = s * KIT, src = o + 0x400 + n, kit = o + 0x480 + n, key = o + 0x500 + n;
    const u = (k, label, at, extra) => USER.push({ key: `u${s}_${k}_${n}`, label: `${label}, ${noteText(n)}`, offset: at, set_: s, k, note: n, group: `User drum set ${s + 1}`, ...extra });
    const adOf = (t) => [0x21, s * 16 + t, n];
    u(0, 'From kit', src, {
      options: KIT_CHOICES, relayout: true, get: (d) => d[src] * 256 + d[kit], set: (d, v) => { d[src] = v >> 8; d[kit] = v & 255; }, sendAt: (d) => [[adOf(10), [d[src]]], [adOf(11), [d[kit]]]], help: 'The kit the sound comes from.',
    });
    u(1, 'From key', key, { ad: adOf(12), relayout: true, options: Array.from({ length: 128 }, (_, i) => [i, noteText(i)]), dynamic: (d) => { const list = kitOf(d[src], d[kit])?.notes ?? [], opts = list.map(([i, l]) => [i, `${noteText(i)} ${l}`]); return { options: opts.some(([v]) => v === d[key]) ? opts : [...opts, [d[key], `${noteText(d[key])} (no sound)`]] }; }, help: 'The key of that kit whose sound plays here.' });
    u(1, 'x', kit, { key: `u${s}_x_${n}`, readOnly: true, hidden: true, group: 'Not used' });
    DRUM.forEach((c, k) => { const at = o + USER_TABLE[c.u] + n; u(k + 2, c.label, at, { ad: adOf(c.u), ...c.extra, help: c.help, ...(c.bit === undefined ? {} : { shift: c.bit, bits: 1, sendAt: (d) => [[adOf(c.u), [(d[at] >> c.bit) & 1]]] }), ...(fxs && (k === 5 || k === 6) ? { after: (d, v) => { const w = o + USER_TABLE[7] + n; d[w] = (v > 0) === (k === 6) ? d[w] | TO_DELAY : d[w] & ~TO_DELAY; } } : {}) }); });
  }
  for (const s of [0, 1]) for (let i = 12; i < 16; i++) USER.push({ key: `u${s}_n${i}`, label: `Byte ${i}`, offset: s * KIT + 0x580 + i, readOnly: true, hidden: true, group: 'Not used' });

  // ---------------------------------------------------------------- user instruments (one at a time)
  const cur = { tone: 0, effect: 0, patch: 0 }; // tone 0-127: bank 64, 128-255: bank 65
  const toneAddr = (t, slot = cur.tone) => [0x20, (slot >> 7) * 16 + t, slot & 127];
  TONEP.push({ key: 'source', label: 'Tone', offset: 0, group: 'Tone', options: ALL_TONES, get: (d) => (d[0] << 16) | (d[1] << 8) | d[2], set: (d, v) => { d[0] = v >> 16; d[1] = (v >> 8) & 255; d[2] = v & 255; }, sendAt: (d) => [0, 1, 2].map((t) => [toneAddr(t), [d[t]]]), dynamic: (d) => { const v = (d[0] << 16) | (d[1] << 8) | d[2]; return { options: ALL_TONES.some(([x]) => x === v) ? ALL_TONES : [...ALL_TONES, [v, `${number(d[1], d[2])} (no sound)`]] }; }, help: 'The tone this user instrument is made from.' });
  for (const i of [1, 2]) TONEP.push({ key: `x${i}`, label: `Byte ${i}`, offset: i, readOnly: true, hidden: true, group: 'Not used' });
  MODIFY.forEach((label, i) => TONEP.push({ key: `t${i}`, label, offset: 3 + i, min: 0, max: 127, format: signed(64), group: 'Changes to the tone', sendAt: (d) => [[toneAddr(3 + i), [d[3 + i]]]], help: 'Added to the tone\'s own value.' }));
  const toneSlotName = (d) => toneName(d[0], d[1], d[2]) ?? '(no sound)';

  // ---------------------------------------------------------------- SC-88Pro: user effects and user patches (one at a time)
  const patchBulkAddr = (p, at) => intToAddr(addrToInt([0x2b, 0, 0]) + 2 * (p * PATCH + at), 3);
  const FXP = userMem ? fxs.params({ at: 0, key: (k) => `fx${k}`, group: 'User effect', extra: (k) => (k > 0x16 ? { hidden: true, readOnly: true, group: 'Not used' } : {}) }) : []; // sends and controllers are kept, but not taken when the effect is chosen
  const PATCHP = userMem ? patchParams() : [];
  /** A patch's settings are those of module A and of parts A01 and A02: the same parameters, over a copy of its bytes. */
  function patchParams() {
    const sys = new Uint8Array(sizeOf('gsSystem')), parts = new Uint8Array(sizeOf('gsParts')), E = within('gsSystem', EQ[0]), o = P(0, 1), x = X(0, 1), out = [];
    const sysPairs = [...Array.from({ length: 72 }, (_, i) => [i, patchOfSystem(i)]), ...Array.from({ length: 64 }, (_, i) => [E + i, patchOfEq(i)])].filter(([, at]) => at >= 0), toPatch = new Map(sysPairs);
    const partAt = (q) => PATCH_PART + q * PATCH_PART_SIZE;
    const wrap = (p, buf, pull, push, extra) => ({
      ...p, ad: undefined, sendAt: undefined, get: (d) => { pull(d); return readParam(buf, p); }, set: (d, v) => { pull(d); writeParam(buf, p, v); push(d); },
      ...(p.after ? { after: (d, v, ctx) => { pull(d); p.after(buf, v, ctx); push(d); } } : {}), ...(p.dynamic ? { dynamic: (d, ctx) => { pull(d); return p.dynamic(buf, ctx); } } : {}), ...extra,
    });
    const pullSys = (d) => { for (const [i, at] of sysPairs) sys[i] = d[at]; }, pushSys = (d) => { for (const [i, at] of sysPairs) d[at] = sys[i]; };
    for (const p of SYSTEM) if (p.section === 'A' && toPatch.has(p.offset)) out.push(wrap(p, sys, pullSys, pushSys, { key: p.key.replace(/^A_/, ''), section: 'common', offset: toPatch.get(p.offset), dynamic: undefined, ...(p.readOnly ? { key: `x${toPatch.get(p.offset)}` } : {}) }));
    out.push(...fxs.params({ at: PATCH_FX, key: (k) => `fx${k}`, section: 'effect' }).map((p) => (/^Controller \d$/.test(p.label) ? { ...p, help: `${p.help} CC 72 is not taken from a user patch.` } : p)));
    for (const q of [0, 1]) {
      const at = partAt(q), pull = (d) => { parts.set(PARTS_START); parts.set(d.subarray(at, at + PART), o); parts.set(d.subarray(at + PART, at + PATCH_PART_SIZE), x); }, push = (d) => { d.set(parts.subarray(o, o + PART), at); d.set(parts.subarray(x, x + MORE), at + PART); };
      for (const p of PARTS) if (p.module === 0 && p.block === 1 && p.label !== 'MIDI input') {
        const unused = p.group === 'From the user instrument'; // stored, but not taken when the patch is loaded
        out.push(wrap(p, parts, pull, push, { key: `p${q + 1}${p.key.slice(2)}`, section: `part${q + 1}`, offset: p.offset >= x && p.offset < x + MORE ? at + PART + p.offset - x : at + p.offset - o, ...(p.label === 'Channel' ? { help: 'The MIDI channel the part receives once the patch is loaded.' } : {}), ...(unused ? { hidden: true, readOnly: true, group: 'Not used' } : {}) }));
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- starting values
  const init = (() => {
    const r = new Uint8Array(SIZE), partOf = [hexBytes(D.drumPart), hexBytes(D.part)], moreOf = [hexBytes(D.drumMore), hexBytes(D.more)];
    r.set(hexBytes(T.COMMON).slice(0, 64), 0);
    if (G > 2) r.set(hexBytes(T.COMMON).slice(64), COMMON_2);
    r.set(hexBytes(T.USER_TONES), USER_TONE_AT);
    r.set(fromBase64(T.USER_KITS), USER_KIT_AT);
    if (userMem) { r.set(pro.USER_EFFECTS, USER_FX_AT); r.set(pro.USER_PATCHES, USER_PATCH_AT); }
    for (const m of GROUPS) {
      r.set(hexBytes(D.system), SYS[m]); r.set(hexBytes(D.eq), EQ[m]);
      for (let b = 0; b < 16; b++) { r.set(partOf[b ? 1 : 0], PARTS_AT[m] + b * PART); r[PARTS_AT[m] + b * PART + 4] = partOfBlock(b) - 1; r.set(moreOf[b ? 1 : 0], MORE_AT[m] + b * MORE); }
    }
    for (const [i, a] of MAPS_AT.slice(0, 2 * G).entries()) { r.set(i & 1 && T.DRUM_2 !== undefined ? fromBase64(VALUES[T.DRUM_2]) : kitValues(KITS[TOP - 1][0]), a + TABLES_AT); r.set([TOP, 0, 0], a + KIT_NOW); } // DRUM_2: units whose second maps start with other values than their first kit
    return r;
  })();
  const PARTS_START = gather(init, 'gsParts');
  const defaults = (key) => () => gather(init, key);
  const toneDefaults = (slot = cur.tone) => Uint8Array.from({ length: TONE }, (_, t) => init[USER_TONE_AT + (slot >> 7) * TONE_BANK + t * 128 + (slot & 127)]);

  // ---------------------------------------------------------------- messages
  const carry = (p, d) => (p.sendAt ? p.sendAt(d) : [[p.ad, byteAt(d, p.offset)]]);
  // writeShown: the user instruments are only in the list that the part shows now; by the fixed list the last preset tone went out for them
  const sendParam = (p, v, data, ctx) => { if (p.module > 1 && p.mid) return groupPart(p, v, data, ctx); if (p.map > 3) return groupDrum(p, v, data, ctx); const d = Uint8Array.from(data); writeShown(d, p, v, ctx); const out = carry(p, d).map(([a, x]) => set(a, x, ctx)); return out.length === 1 ? out[0] : out; };
  /** Bytes of the memory as a bulk write (two nibbles a byte), 128 a message. */
  const bulk = (hh, from, bytes, ctx) => { const nib = toNibbles(bytes), at = addrToInt([hh, 0, 0]) + 2 * from, out = []; for (let i = 0; i < nib.length; i += 128) out.push(set(intToAddr(at + i, 3), nib.slice(i, i + 128), ctx)); return out; };
  const raw = (hh, from, bytes, ctx) => { const at = addrToInt([hh, 0, 0]) + from, out = []; for (let i = 0; i < bytes.length; i += 128) out.push(set(intToAddr(at + i, 3), Array.from(bytes.subarray(i, i + 128)), ctx)); return out; };
  /** The user values of the parts that have some; on the SC-88Pro the bytes after them come with the tone and stay alone. */
  const userValues = (m, more, ctx) => Array.from({ length: 16 }, (_, b) => more.subarray(b * MORE + 6, b * MORE + 15)).flatMap((v, b) => (v.some((x) => x !== 64) ? bulk(m ? 0x58 : 0x48, 0x788 + b * MORE + 6, v, ctx) : []));
  // SC-8850, groups C and D: bulk messages. The unit takes one that starts where a part or a packet of its own dumps starts, up to any byte
  const groupAt = (m) => 0x48 + 0x10 * m;
  /** Bytes `from` to `to` (0x48-0x747: the parts, 0x788-0x987: more of them) of a group, with what comes before them in their packet. */
  function groupBytes(d, m, from, to, ctx) {
    // Part 10 is the group's first and shares its packet with the last eight bytes of the common settings. A message that starts at the
    // part goes into the unit's memory as it is: channel with the MIDI input (off: the number of parts), two receive switches the other way round, and the delay send
    // and the fine tune (three bytes) are not taken. For those the message starts at the packet, with the common bytes as last read.
    const common = to > 0x48 + 0x19 && from < 0x80 && ctx?.loaded?.has?.('gsSystem') ? ctx.data?.gsSystem?.subarray(within('gsSystem', SYS[0] + 0x40), within('gsSystem', SYS[0] + 0x40) + 8) : null;
    const first = (i, v) => (common || i > 0x7f ? v : i === 0x4c ? (v > 15 ? COUNT : v | d[PORT + 16 * m] << 4) : i === 0x60 ? v ^ 3 : v);
    const at = (i) => (i < 0x48 ? common[i - 0x40] : i < 0x748 ? first(i, d[P(m, 0) + i - 0x48]) : d[X(m, 0) + i - 0x788]), n = 2 * from, out = [];
    const start = from < 0x748 ? Math.max(n & ~127, common ? 0x80 : 0x90 + 224 * Math.floor((from - 0x48) / PART)) : 0xe90 + ((n - 0xe90) & ~127), step = from < 0x748 ? 0 : 16;
    for (let i = start; i < 2 * to;) { const end = Math.min(2 * to, ((i - step) & ~127) + 128 + step), part = []; for (let k = i; k < end; k += 2) part.push(at(k / 2)); out.push(set(intToAddr(addrToInt([groupAt(m), 0, 0]) + i, 3), toNibbles(part), ctx)); i = end; }
    return out;
  }
  const partByte = (b, k) => 0x48 + b * PART + k, moreByte = (b, k) => 0x788 + b * MORE + k;
  /** The part's tone or kit, tone map and part mode. */
  const groupTone = (d, m, b, ctx) => [...groupBytes(d, m, moreByte(b, 0), moreByte(b, 2), ctx), ...groupBytes(d, m, partByte(b, 0), partByte(b, 6), ctx)];
  /** The same, and for a drum part what the unit does itself in A and B only: the kit on every part of the drum map, its values in the map. */
  function groupKit(d, m, b, ctx, keep) {
    const map = drumMap(d, m, b), out = groupTone(d, m, b, ctx);
    if (map < 0) return out;
    for (const [n, y] of sameMap(d, m, b)) out.push(...groupTone(d, n, y, ctx));
    return [...out, ...(keep ? [] : groupMap(d, m, b, ctx)), ...assign10(d, m, b, ctx)];
  }
  /** The values of a drum part's kit, as pages of its drum map. */
  function groupMap(d, m, b, ctx) {
    const values = kitTables(mapOf(d, m, b), d[P(m, b) + 1], ctx), mid = (drumMap(d, m, b) & 1) * 16, out = [];
    if (values) for (const [page, bytes] of [[0, toNibbles(values)], [15, Array(128).fill(0)]]) for (let i = 0; i < bytes.length; i += 128) out.push(set([groupAt(m) + 1, mid + page + i / 128, 0], bytes.slice(i, i + 128), ctx));
    return out;
  }
  /** What a kit puts into a drum map; of a user drum set only when it has been read. */
  function kitTables(map, pc, ctx) {
    if (!(hasUser(map) && (pc === 64 || pc === 65))) { const k = kitOf(map, pc); return k && kitValues(k); }
    const all = ctx?.loaded?.has?.('gsUserKits') ? ctx.data?.gsUserKits : null;
    return all && userTables(all.subarray((pc - 64) * KIT, (pc - 63) * KIT));
  }
  /** The tables and the name of a user drum set as a drum map has them. */
  const userTables = (u) => { const t = new Uint8Array(MAP); for (const c of DRUM) if (c.bit === undefined && c.at < DELAY_AT) t.set(u.subarray(USER_TABLE[c.u], USER_TABLE[c.u] + 128), c.at - TABLES_AT); t.set(u.subarray(0x300, 0x380), 0x480 - TABLES_AT); t.set(u.subarray(0x580, 0x58c), 0x500 - TABLES_AT); return t; };
  /** Groups C and D: any message with the Assign mode of a drum part puts the kit's own on all parts of the map. Part 10 gets its own back: a message from its start leaves it. */
  const assign10 = (d, m, b, ctx) => (isRhythm(d, m, b) && drumMap(d, m, 0) === drumMap(d, m, b) && (d[P(m, 0) + 5] & 3) !== noteMode(mapOf(d, m, 0)) ? groupBytes(d, m, partByte(0, 0), partByte(0, 6), ctx) : []);
  /** The bytes that hold p, side by side or not. The page has written the value into its data before it is sent, so a comparison with that does not show them. */
  function ownBytes(p, d) {
    const own = new Set(p.set ? [] : Array.from({ length: p.size ?? 1 }, (_, i) => p.offset + i)), { min, max } = paramRange(p);
    if (p.set) for (const x of [min, max]) { const e = Uint8Array.from(d); writeParam(e, p, x); e.forEach((b, i) => { if (b !== d[i]) own.add(i); }); }
    return own.size ? own : new Set([p.offset]);
  }
  function groupPart(p, v, data, ctx) {
    const d = Uint8Array.from(data), { module: m, block: b } = p, more = p.offset >= X(m, b) && p.offset < X(m, b) + MORE;
    writeShown(d, p, v, ctx);
    if (p.relayout || p.label === 'Tone') { p.after?.(d, v, ctx); return groupKit(d, m, b, ctx, p.label === 'Part mode' && sameMap(d, m, b).length > 0); }
    const own = ownBytes(p, d), changed = [...d.keys()].filter((i) => d[i] !== data[i] || own.has(i)), at = [changed[0], changed.at(-1) + 1];
    const out = [];
    for (const [a, z] of at[1] - at[0] > 4 ? changed.map((i) => [i, i + 1]) : [at]) { const [k, e] = more ? [moreByte(b, a - X(m, b)), moreByte(b, z - X(m, b))] : [partByte(b, a - P(m, b)), partByte(b, z - P(m, b))]; out.push(...groupBytes(d, m, k, e, ctx)); }
    out.push(...assign10(d, m, b, ctx));
    return out.length === 1 ? out[0] : out;
  }
  /** One byte of a drum map, with those before it in its table: the unit goes on writing after its last byte unless a message starts a table (an even page). The delay sends are not in nibbles. */
  function drumPages(d, map, off, ctx) {
    const hh = groupAt(map >> 1) + 1, mid = (map & 1) * 16, o = within('gsDrums', MAPS_AT[map] + TABLES_AT), page = off >> 6, out = [];
    if (off >= MAP) return [set([hh, mid + 15, 0], Array.from(d.subarray(o + MAP, o + off + 1)), ctx)];
    for (let k = page & ~1; k <= page; k++) out.push(set([hh, mid + k, 0], toNibbles(d.subarray(o + k * 64, o + Math.min(off + 1, k * 64 + 64))), ctx));
    return out;
  }
  function groupDrum(p, v, data, ctx) {
    const d = Uint8Array.from(data), o = within('gsDrums', MAPS_AT[p.map] + TABLES_AT);
    writeShown(d, p, v, ctx); p.after?.(d, v, ctx);
    const own = ownBytes(p, d), out = [...d.keys()].filter((i) => d[i] !== data[i] || own.has(i)).flatMap((i) => drumPages(d, p.map, i - o, ctx));
    return out.length === 1 ? out[0] : out;
  }
  /** Puts a part's tone or kit on it again. */
  const chooseAgain = (parts, m, b, ctx) => (m > 1 ? groupKit(parts, m, b, ctx) : [set([base(m), 0x40 | b, 0], [parts[X(m, b)], parts[X(m, b) + 1]], ctx), set([base(m), 0x10 | b, 0], [isRhythm(parts, m, b) ? 0 : parts[P(m, b)], parts[P(m, b) + 1]], ctx)]);
  const partsMessages = (d, ctx) => (four ? [
    ...Array.from({ length: COUNT }, (_, i) => set([0, 1, i], [d[PORT + i]], ctx)),
    ...GROUPS.flatMap((m) => { const extra = groupBytes(d, m, 0x788, 0x988, ctx); return [...extra, ...groupBytes(d, m, 0x48, 0x748, ctx), ...extra]; }),
    ...GROUPS.flatMap((m) => BLOCK_OF_PART.filter((b) => isRhythm(d, m, b)).filter((b, i, l) => !l.slice(0, i).some((y) => drumMap(d, m, y) === drumMap(d, m, b))).flatMap((b) => (m > 1 ? groupMap(d, m, b, ctx) : [set([base(m), 0x10 | b, 0], [0, d[P(m, b) + 1]], ctx)]))), // the kits: bulk messages load none
    ...[0, 1].flatMap((m) => BLOCK_OF_PART.filter((b) => isRhythm(d, m, b)).map((b) => set([base(m), 0x10 | b, 0x14], [d[P(m, b) + 5] & 3], ctx))),
    ...GROUPS.slice(2).flatMap((m) => assign10(d, m, 0, ctx)),
    // part 10: what a message from the start of the part leaves out
    ...[0, 1].flatMap((m) => [set([base(m), 0x10, 0x2a], [(d[P(m, 0) + 0x2b] + 64) & 127, d[P(m, 0) + 0x37]], ctx), set([base(m), 0x10, 0x2c], [d[P(m, 0) + 0x19]], ctx)]),
  ] : [
    // one by one on the SC-88Pro: it loses its place in a longer message where a drum part changes its input
    ...(fxs ? Array.from({ length: 32 }, (_, i) => set([0, 1, i], [d[PORT + i]], ctx)) : [set([0, 1, 0], Array.from(d.subarray(PORT, PORT + 32)), ctx)]),
    ...[0, 1].flatMap((m) => {
      const more = d.subarray(X(m, 0), X(m, 0) + 16 * MORE), extra = bulk(m ? 0x58 : 0x48, 0x788, more, ctx);
      return [...extra, ...bulk(m ? 0x58 : 0x48, 0x48, d.subarray(P(m, 0), P(m, 0) + 16 * PART), ctx), ...(!more.some((v, i) => i % MORE > 5 && i % MORE < 15 && v !== 64) ? [] : fxs ? userValues(m, more, ctx) : extra)]; // a tone sets its part's user values back
    }),
    // a kit the way repeated notes sound: last, for a part of B can play a map of A
    ...[0, 1].flatMap((m) => BLOCK_OF_PART.filter((b) => isRhythm(d, m, b)).map((b) => set([base(m), 0x10 | b, 0x14], [d[P(m, b) + 5] & 3], ctx))),
  ]);
  const drumsMessages = (d, ctx, maps = MAPS) => maps.flatMap((i) => {
    const hh = 0x49 + 0x10 * (i >> 1), o = within('gsDrums', MAPS_AT[i] + TABLES_AT), mid = (i & 1) * 16;
    return [...bulk(hh, mid * 64, d.subarray(o, o + MAP), ctx), set([hh, mid + 15, 0], Array.from(d.subarray(o + MAP, o + MAP + 128)), ctx)];
  });
  const systemMessages = (d, ctx) => {
    const seen = new Set(), out = [];
    for (const m of four ? [0] : [0, 1]) {
      if (m && single(d)) continue;
      const S = within('gsSystem', SYS[m]);
      out.push(set([base(m), 1, 0], Array.from(d.subarray(S + 8, S + 24)), ctx));
      for (const p of SYSTEM) if ((p.section === 'AB'[m] || (!m && p.section === 'E')) && p.ad && !p.readOnly) for (const [a, x] of carry(p, d)) if (!seen.has(addrToInt(a))) { seen.add(addrToInt(a)); out.push(set(a, x, ctx)); }
    }
    return out;
  };
  const userKitMessages = (d, ctx) => [0, 1].flatMap((s) => raw(0x29, s * 2048, d.subarray(s * KIT, (s + 1) * KIT), ctx));
  const toneMessages = (d, ctx, slot = cur.tone) => Array.from({ length: TONE }, (_, t) => set(toneAddr(t, slot), [d[t]], ctx));

  // user effects: single messages; user patches: the bytes that change, as a short bulk write
  const effectBytes = (s, d, ks) => ks.filter((k) => k !== 1 && k !== 2 && k !== 0x1a).map((k) => [[0x22, k, s], k ? [d[k]] : [d[0], d[1]]]);
  const keepEffect = (s, d) => { if (fxs) fxs.known.effects.set(d, s * FX); };
  const effectMessages = (d, ctx, s = cur.effect) => { keepEffect(s, d); return effectBytes(s, d, Array.from({ length: FX }, (_, k) => k)).map(([a, x]) => set(a, x, ctx)); };
  const patchMessages = (d, ctx, p = cur.patch) => { const at = addrToInt(patchBulkAddr(p, 0)), nib = toNibbles(d), out = []; for (let i = 0; i < nib.length; i += 128) out.push(set(intToAddr(at + i, 3), nib.slice(i, i + 128), ctx)); return out; };
  /** An edit with all that follows from it: a type brings its starting values. */
  const edited = (p, v, data, ctx) => { const d = Uint8Array.from(data); writeShown(d, p, v, ctx); p.after?.(d, v, ctx); return d; };
  const sendEffectParam = (p, v, data, ctx) => {
    const d = edited(p, v, data, ctx), ks = p.size === 2 ? Array.from({ length: 0x1a }, (_, k) => k) : [p.offset];
    keepEffect(cur.effect, d);
    const out = effectBytes(cur.effect, d, ks).map(([a, x]) => set(a, x, ctx));
    return out.length === 1 ? out[0] : out;
  };
  const sendPatchParam = (p, v, data, ctx) => {
    const d = edited(p, v, data, ctx), out = [], own = ownBytes(p, d), moved = (i) => d[i] !== data[i] || own.has(i);
    for (let i = 0; i < PATCH; i++) {
      if (!moved(i)) continue;
      let n = i + 1;
      while (n < PATCH && n - i < 64 && moved(n)) n++;
      out.push(set(patchBulkAddr(cur.patch, i), toNibbles(d.subarray(i, n)), ctx));
      i = n - 1;
    }
    return out.length === 1 ? out[0] : out;
  };
  const loadPatch = (user, n, ctx) => set([0, 0, 0], [user ? 0x40 : 1, n], ctx); // bank 1: the preset patches
  const storePatch = (n, ctx) => set([0x0c, 0x20, 0x22], [0, n], ctx);
  const storeEffect = (n, ctx) => set([0x0c, 0x20, 0x21], [n], ctx);

  // ---------------------------------------------------------------- reads. Sizes count nibbles, as the SC-88VL does; the SC-88
  // counts bytes of its memory, but ends at the end of the block
  const READ = { timeout: 3000, quiet: 900 };
  const ask = (api, addr, size) => readBlock(api.g.client, GS_MODEL, dev(api.ctx), addr, size, READ);
  /** `size` bytes of the memory to the end of their block, two nibbles each. */
  async function readNibbles(api, addr, size) {
    const { client } = api.g, start = addrToInt(addr), nib = new Uint8Array(size * 2), have = new Uint8Array(size * 2);
    const take = (raw) => {
      const x = parseDt1(raw, GS_MODEL, 3), at = x?.ok ? addrToInt(x.addr) - start : -1;
      if (at < 0 || at >= nib.length) return false;
      const part = x.data.slice(0, nib.length - at);
      nib.set(part, at);
      have.fill(1, at, at + part.length);
      return true;
    };
    for (let tries = 0; tries < 3 && !have.every(Boolean); tries++) {
      try {
        await client.request(rq1(GS_MODEL, dev(api.ctx), addr, size * 2), { timeout: READ.timeout, quiet: READ.quiet, resolveOnQuiet: true, collect: (m, r) => take(r ?? m.raw), complete: () => have.every(Boolean) });
      } catch (err) { if (tries === 2) throw err; }
    }
    if (!have.every(Boolean)) throw new Error('Part of the answer is missing');
    return fromNibbles(nib);
  }
  const readModule = (api, m) => readNibbles(api, [m ? 0x58 : 0x48, 0, 0], 0x988);
  const readCommon = (api) => readNibbles(api, [8, 0, 0], 64);
  const imageOf = async (api) => { const r = Uint8Array.from(init); r.set(await readCommon(api), 0); for (const m of [0, 1]) r.set(await readModule(api, m), SYS[m]); return r; };
  /** All 64 user effects; `within` ms of the last read they are taken from there. */
  async function readEffects(api, fresh = 0) {
    if (Date.now() - (fxs.known.read || -Infinity) >= fresh) { fxs.fromImage(await ask(api, [0x2a, 0, 0], 64 * FX)); fxs.known.read = Date.now(); }
    return fxs.known.effects;
  }
  const readEffect = async (api, s = cur.effect, fresh = 0) => { await readEffects(api, fresh); return fxs.userEffect(s).slice(); };
  const readPatch = (api, p = cur.patch) => readNibbles(api, patchBulkAddr(p, 0), PATCH);
  /** SC-8850: the bytes of a packet of its dumps, into the memory; how many packets each dump has. */
  const groupOf = (hh) => (hh >> 4) - 4, isGroup = (hh) => hh >= 0x48 && hh < 0x80 && (hh & 15) === 8, isGroupDrum = (hh) => hh >= 0x49 && hh < 0x80 && (hh & 15) === 9;
  function packetInto(r, [hh, mm, ll], data, whole) {
    if (!whole && hh > 0x48 && isGroup(hh) && mm === 0x1d && !ll && data.length > 16) return; // the common part of 48 once more
    const i = mm * 128 + ll, put = (at, bytes) => r.set(Uint8Array.from(bytes), at);
    if (hh === 8) put((mm ? COMMON_2 - 64 : 0) + i / 2, fromNibbles(data));
    else if (hh === 0x28 || hh === 0x29) put((hh === 0x28 ? USER_TONE_AT : USER_KIT_AT) + (mm >> 4) * (hh === 0x28 ? TONE_BANK : KIT) + (mm & 15) * 128 + ll, data);
    else if (isGroup(hh)) put(SYS[groupOf(hh)] + i / 2, fromNibbles(data));
    else if (isGroupDrum(hh)) { const a = MAPS_AT[groupOf(hh) * 2 + (mm >> 4)]; if ((mm & 15) === 15) put(a + DELAY_AT + ll, data); else put(a + TABLES_AT + ((mm & 15) * 128 + ll) / 2, fromNibbles(data)); }
  }
  const DUMPS = { 1: 71 * G + G / 2, 2: 39 * G + G / 2, 0x11: 39 + G / 2, 0x100: 24 }; // everything but the user memories; without the drum maps; group A alone without them; user drum sets
  async function readDump(api, code) {
    const r = Uint8Array.from(init), seen = new Set(), done = () => seen.size >= DUMPS[code];
    const take = (raw) => { const x = parseDt1(raw, GS_MODEL, 3); if (!x?.ok || !(x.addr[0] === 8 || x.addr[0] === 0x29 || isGroup(x.addr[0]) || isGroupDrum(x.addr[0]))) return false; packetInto(r, x.addr, x.data); seen.add(`${addrToInt(x.addr)} ${x.data.length}`); return true; }; // one address comes twice, see mem.dump
    for (let tries = 0; tries < 2 && !done(); tries++) {
      try { await api.g.client.request(rq1(GS_MODEL, dev(api.ctx), [0x0c, 0, 0], code), { timeout: READ.timeout, quiet: READ.quiet, resolveOnQuiet: true, collect: (m, raw) => take(raw ?? m.raw), complete: done }); } catch (err) { if (tries) throw err; }
    }
    if (!done()) throw new Error('Part of the answer is missing');
    return r;
  }
  /** G-800: everything in one answer. The manual does not print its packets: those of the Sound Canvas, or single settings by their address. */
  const all = { at: -Infinity, r: null };
  async function readAll(api) {
    if (all.r && Date.now() - all.at < 5000) return all.r;
    const mem = memory(), blocks = new Set();
    const take = (raw) => {
      const x = parseDt1(raw, GS_MODEL, 3);
      if (!x?.ok) return false;
      if (x.addr[0] === 8 || isGroup(x.addr[0]) || isGroupDrum(x.addr[0])) packetInto(mem.ram, x.addr, x.data, true); else mem.write(x.addr, x.data);
      blocks.add(x.addr[0]);
      return true;
    };
    await api.g.client.request(rq1(GS_MODEL, dev(api.ctx), [0x0c, 0, 0], 0), { timeout: READ.timeout, quiet: READ.quiet, resolveOnQuiet: true, collect: (m, raw) => take(raw ?? m.raw) });
    for (const pair of [[0x48, 0x40], [0x58, 0x50], [0x49, 0x41], [0x59, 0x51]]) if (!pair.some((b) => blocks.has(b))) throw new Error('Part of the answer is missing');
    all.r = mem.ram.slice(); all.at = Date.now();
    return all.r;
  }
  const readParts = async (api) => gather(plain ? await readAll(api) : four ? await readDump(api, 2) : await imageOf(api), 'gsParts');
  async function readSystem(api) {
    if (plain) return gather(await readAll(api), 'gsSystem');
    if (four) return gather(await readDump(api, 0x11), 'gsSystem');
    const r = Uint8Array.from(init);
    r.set(await readCommon(api), 0);
    for (const m of r[0] === 1 ? [0, 1] : [0]) r.set(await readModule(api, m), SYS[m]);
    if (fxs && (!fxs.known.read || r[EQ[0] + 4] === 0x40)) await readEffects(api); // what the user effects are made from
    return gather(r, 'gsSystem');
  }
  async function readDrums(api) {
    if (plain) return gather(await readAll(api), 'gsDrums');
    if (four) return gather(await readDump(api, 1), 'gsDrums');
    const d = defaults('gsDrums')();
    for (let i = 0; i < 4; i++) { const hh = i > 1 ? 0x59 : 0x49, mid = (i & 1) * 16, o = within('gsDrums', MAPS_AT[i] + TABLES_AT); d.set(await readNibbles(api, [hh, mid, 0], MAP), o); d.set(await ask(api, [hh, mid + 15, 0], 128), o + MAP); }
    return d;
  }
  const readUserKits = async (api) => { if (four) return gather(await readDump(api, 0x100), 'gsUserKits'); const d = new Uint8Array(2 * KIT); for (const s of [0, 1]) d.set(await ask(api, [0x29, s * 16, 0], KIT), s * KIT); return d; };
  const readTone = async (api, slot = cur.tone) => { const d = new Uint8Array(TONE); for (let t = 0; t < TONE; t++) d[t] = (await ask(api, toneAddr(t, slot), 1))[0]; return d; };
  const nibbled = ([hh, mm]) => hh === 8 || hh === 0x2b || hh === 0x48 || hh === 0x58 || ((hh === 0x49 || hh === 0x59) && (mm & 15) < 15);
  const accept4 = (test) => (b) => { const p = parseDt1(b, GS_MODEL, 3); return !!p && test(p.addr[0]); };
  const REQUESTS = plain ? [
    { label: 'Parts, effects and drum maps', seconds: 15, accept: (b) => { const p = parseDt1(b, GS_MODEL, 3); return !!p && p.addr[0] !== 0x0c; }, bytes: (ctx) => rq1(GS_MODEL, dev(ctx), [0x0c, 0, 0], 0) },
  ] : four ? [
    { label: 'Parts, effects and drum maps', code: 1, expect: DUMPS[1], seconds: Math.round(7.5 * G), accept: accept4((x) => x === 8 || isGroup(x) || isGroupDrum(x)) },
    ...[0, 1].map((s) => ({ label: `User instruments, bank ${64 + s}`, code: 0xc0 + s, expect: 11, seconds: 2, group: 'User instruments', entry: 'User instruments', accept: accept4((x) => x === 0x28) })),
    ...[0, 1].map((s) => ({ label: `User drum set ${s + 1}`, code: 0x140 + s, expect: 12, seconds: 2, group: 'User drum sets', entry: 'User drum sets', accept: accept4((x) => x === 0x29) })),
  ].map(({ code, ...x }) => ({ ...x, bytes: (ctx) => rq1(GS_MODEL, dev(ctx), [0x0c, 0, 0], code) })) : [
    { label: 'MIDI inputs of the parts, system mode', addr: [8, 0, 0], size: 64, expect: 1 },
    ...[0, 1].map((m) => ({ label: `Module ${'AB'[m]}: parts, effects, master`, addr: [m ? 0x58 : 0x48, 0, 0], size: 0x988, expect: 39, seconds: 4 })),
    ...[0, 1, 2, 3].flatMap((i) => [{ label: `${MAP_LABEL[i]}: drum map`, addr: [i > 1 ? 0x59 : 0x49, (i & 1) * 16, 0], size: MAP, expect: 15 }, { label: `${MAP_LABEL[i]}: delay sends`, addr: [i > 1 ? 0x59 : 0x49, (i & 1) * 16 + 15, 0], size: 128, expect: 1 }].map((r) => ({ ...r, group: 'Drum maps', entry: 'Drum maps' }))),
    ...[0, 1].map((s) => ({ label: `User instruments, bank ${64 + s}`, addr: [0x28, s * 16, 0], size: TONE_BANK, expect: 11, group: 'User instruments', entry: 'User instruments' })),
    ...[0, 1].map((s) => ({ label: `User drum set ${s + 1}`, addr: [0x29, s * 16, 0], size: KIT, expect: 12, group: 'User drum sets', entry: 'User drum sets' })),
    ...(userMem ? [{ label: 'User effects', addr: [0x2a, 0, 0], size: 64 * FX, expect: 16, entry: 'User effects', seconds: 2 }, ...Array.from({ length: 16 }, (_, i) => ({ label: `User patch ${i + 1}`, addr: patchBulkAddr(i, 0), size: PATCH, expect: 6, group: 'User patches', entry: 'User patches' }))] : []),
  ].map(({ addr, size, ...r }) => ({ ...r, bytes: (ctx) => rq1(GS_MODEL, dev(ctx), addr, nibbled(addr) ? size * 2 : size), accept: (b) => { const p = parseDt1(b, GS_MODEL, 3); return !!p && p.addr[0] === addr[0] && (addr[0] === 8 || addr[0] === 0x48 || addr[0] === 0x58 || addr[0] === 0x2a || (addr[0] === 0x2b && Math.floor((addrToInt(p.addr) - addrToInt(addr)) / (2 * PATCH)) === 0) || (p.addr[1] & 0x70) === (addr[1] & 0x70)); } }));

  // ---------------------------------------------------------------- the unit's memory, written and read as its OS does it
  const CELLS = new Map(); // address -> { at: offset in the memory, len, put(ram, bytes), get(ram), lo, hi, after }
  const cell = (ad, at, c) => CELLS.set(addrToInt(ad), { at, len: 1, ...c });
  const areaAt = (key, off) => { let at = 0; for (const [o, s] of AREAS[key]) { if (off < at + s) return o + off - at; at += s; } return -1; };
  const limits = (p) => (p.options ? [p.options[0][0], p.options.at(-1)[0]] : [p.min ?? 0, p.max ?? 127]);
  for (const [key, list] of [['gsSystem', SYSTEM], ['gsParts', PARTS], ['gsDrums', DRUMS], ['gsUserKits', USER]]) for (const p of list) {
    if (!p.ad) continue;
    plainCell(p, p.ad, areaAt(key, p.offset));
  }
  function plainCell(p, ad, at) {
    const [lo, hi] = limits(p);
    if (p.bits) { const wide = p.size === 2, shift = p.shift & 7, a = wide ? at + (p.shift > 7 ? 0 : 1) : at, mask = ((1 << p.bits) - 1) << shift; cell(ad, a, { get: (r) => [(r[a] & mask) >> shift], put: (r, v) => { r[a] = (r[a] & ~mask) | ((Math.max(lo, Math.min(hi, v[0])) << shift) & mask); } }); } else cell(ad, at, { get: (r) => [r[at]], put: (r, v) => { r[at] = Math.max(lo, Math.min(hi, v[0])); } });
  }
  for (let i = 0; i < 4; i++) for (const a of [6, 9]) for (let n = 0; n < 128; n++) {
    const c = CELLS.get(addrToInt([i > 1 ? 0x51 : 0x41, (i & 1) * 16 + a, n])), s = MAPS_AT[i] + 0x480 + n;
    c.after = (r) => { r[s] = (r[c.at] > 0) === (a === 9) ? r[s] | TO_DELAY : r[s] & ~TO_DELAY; };
  }
  // the SC-88Pro does the same in its user drum sets
  if (fxs) for (const u of [0, 1]) for (const a of [6, 9]) for (let n = 0; n < 128; n++) { const c = CELLS.get(addrToInt([0x21, u * 16 + a, n])), w = USER_KIT_AT + u * KIT + USER_TABLE[7] + n; c.after = (r) => { r[w] = (r[c.at] > 0) === (a === 9) ? r[w] | TO_DELAY : r[w] & ~TO_DELAY; }; }
  /** Settings of a part at `o` whose value is not simply their byte: fine offset, fine tune, switches. */
  function oddCells(ad, o) {
    cell(ad(0x17), o + 7, { len: 2, get: (r) => toNibbles([r[o + 7]]), put: (r, v) => { r[o + 7] = Math.max(8, Math.min(0xf8, ((v[0] & 15) << 4) | (v[1] & 15))); } });
    cell(ad(0x2a), o + 0x2b, { len: 2, get: (r) => [(r[o + 0x2b] + 64) & 127, r[o + 0x37]], put: (r, v) => { r[o + 0x2b] = (v[0] - 64) & 255; r[o + 0x37] = v[1]; } });
    [[0x23, 0, 1], [0x24, 1, 1], [0x25, 2, 0], [0x26, 7, 0]].forEach(([a, bit, off]) => cell(ad(a), o + 0x18, { get: (r) => [((r[o + 0x18] >> bit) & 1) ^ off], put: (r, v) => { r[o + 0x18] = (r[o + 0x18] & ~(1 << bit)) | (((v[0] ? 1 : 0) ^ off) << bit); } }));
  }
  /** The part a cell belongs to, for what only parts do. */
  const ramPart = (r, m, b) => ({ o: PARTS_AT[m] + b * PART, x: MORE_AT[m] + b * MORE });
  const ramDrum = (r, m, b) => (ramRhythm(r, m, b) ? (four ? 2 * m : r[PORTS + m * 16 + b] ? 2 : 0) + ramRhythm(r, m, b) - 1 : -1);
  const ramRhythm = (r, m, b) => { const f = r[PARTS_AT[m] + b * PART + 5]; return f & 0x10 ? (f & 0x20 ? 1 : 2) : 0; };
  if (four) for (let i = 0; i < COUNT; i++) CELLS.get(addrToInt([0, 1, i])).after = (r, mem, was) => { const { o } = ramPart(null, i >> 4, i & 15); if (r[portAt(i)] !== was && r[o + 4] === 16) r[o + 4] = 0; }; // a part that was off comes back on channel 1
  for (const m of [0, 1]) {
    const hh = base(m), S = SYS[four ? 0 : m];
    cell([hh, 0, 0], S, { len: 4, get: (r) => toNibbles(r.subarray(S, S + 2)), put: (r, v) => { const x = Math.max(0x18, Math.min(0x7e8, (v[0] << 12) | (v[1] << 8) | (v[2] << 4) | v[3])); r[S] = x >> 8; r[S + 1] = x & 255; } });
    for (let i = 0; i < 16; i++) cell([hh, 1, i], S + 8 + i, { get: (r) => [r[S + 8 + i]], put: (r, v) => { r[S + 8 + i] = v[0] >= 32 || v[0] < 16 ? v[0] : 32; } });
    for (const [a, at, rows] of [[0x30, 0x2a, REVERB_PRESETS], [0x38, 0x32, CHORUS_PRESETS], [0x50, 0x3b, DELAY_PRESETS]]) if (!four || !m) CELLS.get(addrToInt([hh, 1, a])).after = (r) => rows[r[S + at]].forEach((v, i) => { r[S + at + 1 + i] = v; });
    for (let b = 0; b < 16; b++) {
      const { o, x } = ramPart(null, m, b), num = m * 16 + b, ad = (mid, a) => [hh, mid | b, a];
      cell(ad(0x10, 0), o, { len: 2, get: (r) => [r[o], r[o + 1]], put: (r, v, mem) => mem.choose(m, b, v[0], v[1]) });
      if (pro && !pro.inputKeepsKit) CELLS.get(addrToInt([0, 1, num])).after = (r, mem, was) => { if (r[PORTS + num] !== was && ramRhythm(r, m, b)) mem.join(m, b, 1); };
      cell(ad(0x40, 0), x, { get: (r) => [r[x]], put: (r, v, mem) => { mem.pending[num][0] = v[0]; if (four) r[x] = v[0]; } });
      cell(ad(0x40, 1), x + 1, { get: (r) => [r[x + 1]], put: (r, v, mem) => { mem.pending[num][1] = Math.max(1, Math.min(TOP, v[0])); if (four) r[x + 1] = mem.pending[num][1]; } });
      cell(ad(0x10, 0x15), o + 5, { get: (r) => [ramRhythm(r, m, b)], put: (r, v, mem) => {
        const k = Math.min(2, v[0]);
        r[o + 5] = modeBits(r[o + 5], k);
        mem.join(m, b, k);
      } });
      oddCells((a) => ad(0x10, a), o);
    }
  }
  for (let i = 0; i < 4; i++) for (let n = 0; n < 12; n++) { const at = MAPS_AT[i] + 0x500 + n; cell([i > 1 ? 0x51 : 0x41, (i & 1) * 16, n], at, { get: (r) => [r[at]], put: (r, v) => { r[at] = Math.max(32, v[0]); } }); }
  for (const s of [0, 1]) {
    for (let t = 0; t < TONE; t++) for (let n = 0; n < 128; n++) { const at = USER_TONE_AT + s * TONE_BANK + t * 128 + n; cell([0x20, s * 16 + t, n], at, { get: (r) => [r[at]], put: (r, v) => { r[at] = t ? v[0] : Math.max(1, Math.min(TOP, v[0])); } }); }
    for (let n = 0; n < 12; n++) { const at = USER_KIT_AT + s * KIT + 0x580 + n; cell([0x21, s * 16, n], at, { get: (r) => [r[at]], put: (r, v) => { r[at] = Math.max(32, v[0]); } }); }
    for (const t of [10, 11]) for (let n = 0; n < 128; n++) { const at = USER_KIT_AT + s * KIT + USER_TABLE[t] + n; cell([0x21, s * 16 + t, n], at, { get: (r) => [r[at]], put: (r, v) => { r[at] = t === 10 ? Math.max(1, Math.min(TOP, v[0])) : v[0]; } }); }
  }
  
  if (fxs) {
    // the insertion effect: a type brings its values, a value counts only where the type has a parameter
    const F = EQ[0] + 4, source = (r, v) => (v >> 8 === 0x40 ? r[USER_FX_AT + 2 * (v & 63)] * 256 + r[USER_FX_AT + 2 * (v & 63) + 1] : v), known = (v) => fxs.byType.has(v) || (userMem && v >> 8 === 0x40 && (v & 255) < 64);
    cell([0x40, 3, 0], F, { len: 2, get: (r) => [r[F], r[F + 1]], put: (r, [a, b]) => {
      const v = known(a * 256 + b) ? a * 256 + b : 0;
      r[F] = v >> 8; r[F + 1] = v & 255;
      if (v >> 8 === 0x40) for (let k = 3; k < 0x17; k++) r[F + k] = r[USER_FX_AT + imageAt(k, v & 63)]; else fxs.typeChosen(r, F, v);
      r[F + 0x17] = 40; r[F + 0x18] = 0; r[F + 0x19] = 0; r[F + 0x1f] = 1;
    } });
    for (let n = 1; n <= 20; n++) { const at = F + 2 + n; cell([0x40, 3, 2 + n], at, { get: (r) => [r[at]], put: (r, [v]) => { const l = fxs.limitsOf(fxs.byType.get(source(r, r[F] * 256 + r[F + 1])), n); if (four || (l && v >= l[0] && v <= l[1])) r[at] = v; } }); } // the SC-8850 keeps any value
    const plain = (ad, at, lo = 0, hi = 127) => cell(ad, at, { get: (r) => [r[at]], put: (r, v) => { r[at] = Math.max(lo, Math.min(hi, v[0])); } });
    const typeCell = (ad, at) => cell(ad, at, { len: 2, get: (r) => [r[at], r[at + 1]], put: (r, [a, b]) => { const ok = fxs.byType.has(a * 256 + b); r[at] = ok ? a : 0; r[at + 1] = ok ? b : 0; } });
    if (userMem) for (let u = 0; u < 64; u++) { typeCell([0x22, 0, u], USER_FX_AT + 2 * u); for (let k = 3; k < FX; k++) plain([0x22, k, u], USER_FX_AT + imageAt(k, u)); }
    if (userMem) for (let n = 0; n < 16; n++) {
      const u = USER_PATCH_AT + n * PATCH, ad = (at) => [0x23, n, at < PATCH_FX ? at : at + 6];
      cell([0x23, n, 0], u, { len: 4, get: (r) => toNibbles(r.subarray(u, u + 2)), put: (r, v) => { const y = Math.max(0x18, Math.min(0x7e8, (v[0] << 12) | (v[1] << 8) | (v[2] << 4) | v[3])); r[u] = y >> 8; r[u + 1] = y & 255; } });
      for (let i = 0; i < 16; i++) plain([0x23, n, 8 + i], u + 8 + i, 32);
      for (const p of PATCHP) if (p.section === 'common' && !p.readOnly && p.offset) plain(ad(p.offset), u + p.offset, ...limits(p));
      typeCell(ad(PATCH_FX), u + PATCH_FX);
      for (let k = 3; k < FX; k++) if (k !== 0x1a) plain(ad(PATCH_FX + k), u + PATCH_FX + k);
      for (const q of [0, 1]) {
        const o = u + PATCH_PART + q * PATCH_PART_SIZE, on = (mid, a) => patchPartAddr(q, n, mid, a);
        for (const p of PARTS) if (p.module === 0 && p.block === 1 && p.ad && p.mid && !(p.mid === 0x10 && p.a > 0x4c)) plainCell(p, on(p.mid, p.a), p.offset >= X(0, 1) ? o + PART + p.offset - X(0, 1) : o + p.offset - P(0, 1));
        cell(on(0x10, 0), o, { len: 2, get: (r) => [r[o], r[o + 1]], put: (r, v) => { r[o] = v[0]; r[o + 1] = v[1]; } });
        cell(on(0x10, 0x15), o + 5, { get: (r) => [r[o + 5] & 0x10 ? (r[o + 5] & 0x20 ? 1 : 2) : 0], put: (r, v) => { const k = Math.min(2, v[0]); r[o + 5] = (r[o + 5] & 0x8f) | (k ? 0x10 | (k << 5) : 0); } });
        oddCells((a) => on(0x10, a), o);
      }
    }
  }

  if (four) for (const [a, c] of [...CELLS]) { const [hh, mm, ll] = intToAddr(a, 3); if (hh === 0x40 && mm < 4) CELLS.set(addrToInt([0x50, mm, ll]), c); } // one system, whatever the input

  function memory() {
    const mem = { ram: Uint8Array.from(init), touched: new Set(), pending: [], drum: [], bank: [] }; // pending: the tone maps a part takes with its next tone; drum: its drum map
    const latch = () => { for (let i = 0; i < COUNT; i++) { const { x } = ramPart(null, i >> 4, i & 15); mem.pending[i] = [mem.ram[x], mem.ram[x + 1]]; mem.drum[i] = ramDrum(mem.ram, i >> 4, i & 15); mem.bank[i] = 0; } };
    latch();
    const areaOf = (at) => (at < 0x40 || at >= COMMON_2 ? 'common' : at >= SYS[2] ? sub((at - SYS[2]) % 0x1500) : at >= USER_PATCH_AT ? 'gsUserPatch' : at >= USER_FX_AT ? 'gsUserEffect' : at >= USER_KIT_AT ? 'gsUserKits' : at >= USER_TONE_AT ? 'gsUserTone' : at < 0x1540 ? sub(at - 0x40, at) : sub(at - 0x1540, at));
    const sub = (i) => (i < 72 || (i >= 0x748 && i < 0x788) ? 'gsSystem' : i < 0x988 ? 'gsParts' : 'gsDrums');
    const touch = (at) => { const a = areaOf(at); if (a === 'common') { if (at < (pro ? 8 : 2)) mem.touched.add('gsSystem'); else if (at >= PORTS && at < 0x40 || at >= COMMON_2 + PORTS) mem.touched.add('gsParts'); } else mem.touched.add(a); };
    mem.mode = () => (mem.ram[0] === 1 ? 2 : 1);
    /** A tone (or a drum part's kit) chosen, as a message or a program change does it. */
    mem.choose = (m, b, bank, pc, joining) => {
      if (!joining) mem.bank[m * 16 + b] = bank;
      const r = mem.ram, { o, x } = ramPart(r, m, b), [m0, m1] = mem.pending[m * 16 + b], map = (m0 || m1) >= 1 && (m0 || m1) <= TOP ? m0 || m1 : 0, rh = ramRhythm(r, m, b);
      if (rh) {
        const own = mem.drum[m * 16 + b], a = MAPS_AT[own], us = !bank && hasUser(map) && (pc === 64 || pc === 65), k = us ? null : !bank && map ? kitOf(map, pc) : null;
        if (!us && !k) return;
        if (us) userKitInto(r, pc - 64, a);
        else { const own = kitValues(k); if (own) r.set(own, a + TABLES_AT); if (cfg.kitClearsDelay) r.fill(0, a + DELAY_AT, a + DELAY_AT + 128); } // on the SC-88 the delay sends stay
        r.set([map, us ? pc : ALL_KITS.indexOf(k), pc], a + KIT_NOW);
        for (let i = 0; i < COUNT; i++) if (mem.drum[i] === own && ramRhythm(r, i >> 4, i & 15)) { const q = ramPart(r, i >> 4, i & 15); r.set([0, pc], q.o); r.set([m0, m1], q.x); mem.pending[i] = [m0, m1]; r[q.o + 5] = (r[q.o + 5] & 0xfc) | noteMode(map); }
        return;
      }
      if (r[o + 0x18] & 4 && !(hasUser(map) && (bank === 64 || bank === 65)) && !toneName(map, bank, pc)) return; // 40 1x 25: keeps the last tone
      r[o] = bank; r[o + 1] = pc; r[x] = m0; r[x + 1] = m1;
      if (four) return;
      if (hasUser(map) && (bank === 64 || bank === 65)) for (let i = 0; i < 8; i++) r[x + 6 + i] = r[USER_TONE_AT + (bank - 64) * TONE_BANK + (3 + i) * 128 + pc];
      else r.fill(64, x + 6, x + 14);
      r[x + 14] = 64;
    };
    const userKitInto = (r, s, a) => { // the tables of the set; its name
      const u = USER_KIT_AT + s * KIT;
      for (const c of DRUM) if (c.bit === undefined) r.set(r.subarray(u + USER_TABLE[c.u], u + USER_TABLE[c.u] + 128), a + c.at);
      r.set(r.subarray(u + 0x300, u + 0x380), a + 0x480);
      r.set(r.subarray(u + 0x580, u + 0x58c), a + 0x500);
    };
    /** A part comes to a drum map (or to none): the kit of another part on that map; the first one puts the first kit on, as Normal does the first tone. */
    mem.join = (m, b, rhythm) => {
      const r = mem.ram, num = m * 16 + b, { o, x } = ramPart(r, m, b);
      mem.drum[num] = ramDrum(r, m, b);
      let like = rhythm ? COUNT - 1 : -1;
      while (like >= 0 && (like === num || mem.drum[like] !== mem.drum[num] || !ramRhythm(r, like >> 4, like & 15))) like--;
      // Normal on the SC-88Pro: the bank last sent stays
      if (like < 0) { r[x] = 0; mem.choose(m, b, rhythm || !fxs ? 0 : mem.bank[num], 0, true); } else { const q = ramPart(r, like >> 4, like & 15); r.copyWithin(o, q.o, q.o + 2); r.copyWithin(x, q.x, q.x + 2); if (four) r[o + 5] = (r[o + 5] & 0xfc) | noteMode(r[x] || r[x + 1]); }
    };
    /** Everything (or one module) back to its starting value, but what the MAP buttons say and the second levels. */
    mem.reset = (only = null) => {
      const r = mem.ram, was = r.slice();
      for (const m of GROUPS) {
        if (only !== null && only !== m) continue;
        const from = SYS[m];
        r.set(init.subarray(from, from + 0x1500), from);
        r.set(init.subarray(portAt(m * 16), portAt(m * 16) + 16), portAt(m * 16));
        for (let b = 0; b < 16; b++) { const { x } = ramPart(r, m, b); r[x + 1] = was[x + 1]; if (!four) r[x + 4] = was[x + 4]; }
        if (only !== null) for (let b = 0; b < 16; b++) if (r[PORTS + (1 - m) * 16 + b] === m) r[ramPart(r, 1 - m, b).o + 4] = 16; // mode 2: the other module's parts on this MIDI input are switched off
      }
      if (four) { r.set(init.subarray(USER_TONE_AT, USER_KIT_AT + 2 * KIT), USER_TONE_AT); touch(USER_TONE_AT); touch(USER_KIT_AT); } // the SC-8850 clears its user instruments and drum sets too
      latch();
      // SC-88Pro: a drum part whose channel or MIDI input had been changed lands on A Drum 1, until its next Part mode or input
      if (userMem) for (let i = 0; i < 32; i++) { const c = ramPart(r, i >> 4, i & 15).o + 4; if ((only === null || only === i >> 4) && mem.drum[i] >= 0 && (was[PORTS + i] !== r[PORTS + i] || was[c] !== r[c])) mem.drum[i] = 0; }
      const other = only === null ? [] : Array.from({ length: 16 }, (_, b) => { const { o, x } = ramPart(r, 1 - only, b); return [[o, r.slice(o, o + 6)], [x, r.slice(x, x + 1)]]; }).flat();
      for (const m of GROUPS) if (only === null || only === m) for (let b = 0; b < 16; b++) mem.choose(m, b, 0, 0);
      for (const [at, x] of other) r.set(x, at); // the other module's drum parts keep the name of their kit
    };
    mem.setMode = (v) => { mem.ram.set(init.subarray(0, USER_TONE_AT)); mem.ram[0] = v; latch(); };
    const nibbleAt = (hh, i) => SYS[groupOf(hh)] + i;
    mem.write = (addr, data) => {
      const [hh, mm, ll] = addr, r = mem.ram;
      if (four && !mm && ll === 0x7f && hh !== 8) { if (data.length === 1 && data[0] === 0) mem.reset(); return true; }
      if (hh === 0 && !mm && ll === 0x7f) { if (data.length === 1 && data[0] < 2) mem.setMode(data[0]); return true; }
      if ((hh === 0x40 || hh === 0x50) && !mm && ll === 0x7f) { if (data.length === 1 && (data[0] === 0 || data[0] === 0x7f)) { if (fxs) r.set([0, 0, 0, 16], 4); if (mem.mode() === 2) mem.reset(hh === 0x50 ? 1 : 0); else if (hh === 0x40) mem.reset(); } return true; }
      if (hh === 0x50 && mm < 3 && mem.mode() === 1 && !four) return true; // Mode 1: the effects and master of B are not taken
      const i = mm * 128 + ll;
      if (four && hh === 8) { if (data.length === 128 && !ll && mm < 2) { packetInto(r, addr, data); latch(); touch(PORTS); } return true; }
      if (four && isGroup(hh)) { mem.groupWrite(groupOf(hh), i, data); return true; }
      if (hh === 8 || hh === 0x48 || hh === 0x58) {
        const size = hh === 8 ? 64 : 0x988;
        if (hh === 8) { if (data.length === 128) { mem.setMode(data[1] & 1); r.set(fromNibbles(data), 0); latch(); touch(0); touch(PORTS); } return true; }
        if (i & 1 || data.length & 1 || i / 2 >= size) return true;
        const at = nibbleAt(hh, 0);
        fromNibbles(data).forEach((v, k) => { const a = at + i / 2 + k; if (i / 2 + k < size) { mem.bulkByte(a, v); touch(a); } });
        return true;
      }
      if (hh === 0x49 || hh === 0x59 || (four && isGroupDrum(hh))) {
        const map = groupOf(hh) * 2 + (mm >> 4), t = mm & 15;
        if (mm > 0x1f || ll & 63) return true;
        if (t === 15) { data.forEach((v, k) => { if (ll + k < 128) { r[MAPS_AT[map] + DELAY_AT + ll + k] = v; } }); touch(MAPS_AT[map] + DELAY_AT); return true; }
        const from = four && t & 1 ? mem.drumAt ?? t * 64 : (t * 128 + ll) / 2; // the SC-8850 goes on where the last message ended
        if (four) mem.drumAt = from + (data.length >> 1);
        fromNibbles(data).forEach((v, k) => { if (from + k < MAP) r[MAPS_AT[map] + TABLES_AT + from + k] = v; });
        touch(MAPS_AT[map] + TABLES_AT);
        return true;
      }
      if (hh === 0x28 || hh === 0x29) {
        const size = hh === 0x28 ? TONE_BANK : KIT, s = mm >> 4, from = (mm & 15) * 128 + ll, at = (hh === 0x28 ? USER_TONE_AT : USER_KIT_AT) + s * size;
        if (s > 1) return true;
        data.forEach((v, k) => { if (from + k < size) r[at + from + k] = v; });
        if (from < size) touch(at);
        return true;
      }
      if (userMem && hh === 0x2a) { data.forEach((v, k) => { if (i + k < 64 * FX) r[USER_FX_AT + i + k] = v; }); touch(USER_FX_AT); return true; } // as it is, not in nibbles
      if (userMem && hh === 0x2b) {
        if (i & 1 || data.length & 1 || i / 2 >= 16 * PATCH) return true;
        fromNibbles(data).forEach((v, k) => { if (i / 2 + k < 16 * PATCH) r[USER_PATCH_AT + i / 2 + k] = v; });
        touch(USER_PATCH_AT);
        return true;
      }
      if (userMem && !hh && !mm && !ll) { if (data.length === 2) mem.loadPatch(data[0], data[1]); return true; }
      // the settings: a message goes on into the next ones
      let a = addrToInt(addr), k = 0;
      const first = CELLS.get(a);
      if (!first) return false;
      const page = a >> 7;
      while (k < data.length) {
        const c = CELLS.get(a);
        if (!c || a >> 7 !== page || k + c.len > data.length) break;
        const was = r[c.at];
        c.put(r, data.slice(k, k + c.len), mem);
        if (!four && c.at >= PORTS && c.at < PORTS + 32 && (!fxs || r[c.at] !== was)) { const n = c.at - PORTS; mem.drum[n] = ramDrum(r, n >> 4, n & 15); }
        c.after?.(r, mem, was);
        touch(c.at);
        k += c.len; a += c.len;
      }
      return true;
    };
    /** 0C 20 14 / 16: a drum map copied into a user drum set, with the kit and key each sound comes from. */
    mem.copyMap = (map, s) => {
      const r = mem.ram, a = MAPS_AT[map], u = USER_KIT_AT + s * KIT, [src, , pc] = r.subarray(a + KIT_NOW, a + KIT_NOW + 3);
      const was = pc === 64 || pc === 65 ? r.slice(USER_KIT_AT + (pc - 64) * KIT, USER_KIT_AT + (pc - 63) * KIT) : null;
      for (const c of DRUM) if (c.bit === undefined) r.copyWithin(u + USER_TABLE[c.u], a + c.at, a + c.at + 128);
      r.copyWithin(u + 0x300, a + 0x480, a + 0x500);
      if (was) r.set(was.subarray(0x400, 0x580), u + 0x400);
      else for (let n = 0; n < 128; n++) { r[u + 0x400 + n] = src; r[u + 0x480 + n] = pc; r[u + 0x500 + n] = n; }
      r.copyWithin(u + 0x580, a + 0x500, a + 0x50c);
    };
    /** A patch loaded: everything as after a GS reset, then the user patch over it (what a preset holds is not known here). */
    mem.loadPatch = (bank, n) => {
      const r = mem.ram, u = USER_PATCH_AT + n * PATCH;
      if ((bank !== 1 && bank !== 0x40) || n >= (bank === 1 ? 128 : 16)) return;
      const b2 = r.slice(MAPS_AT[3], MAPS_AT[3] + 0x5bc), SRC = [0x1b, 0x1d].map((k) => EQ[0] + 4 + k), src = SRC.map((at) => r[at]); // B Drum 2 keeps its settings
      mem.reset(mem.mode() === 2 ? 0 : null);
      r.set(b2, MAPS_AT[3]);
      r[4] = bank; r[5] = n;
      if (bank === 1) return;
      for (let i = 0; i < 72; i++) if (patchOfSystem(i) >= 0) r[SYS[0] + i] = r[u + patchOfSystem(i)];
      for (let i = 0; i < 64; i++) if (patchOfEq(i) >= 0) r[EQ[0] + i] = r[u + patchOfEq(i)];
      SRC.forEach((at, k) => { if (r[at] === 72 || r[at] > 0x71) r[at] = src[k]; }); // the OS looks these up in the wrong table and keeps the controller it had
      for (const q of [0, 1]) {
        const { o, x } = ramPart(r, 0, q + 1), a = u + PATCH_PART + q * PATCH_PART_SIZE, e = a + PART;
        r.copyWithin(o, a, a + PART);
        for (const k of [0, 1, 3, 5, 0x0f, 0x10]) r[x + k] = r[e + k];
        mem.pending[q + 1] = [r[e], r[e + 1]];
        mem.drum[q + 1] = ramDrum(r, 0, q + 1);
        const others = Array.from({ length: 32 }, (_, i) => i).filter((i) => i !== q + 1).map((i) => { const p = ramPart(r, i >> 4, i & 15); return [[p.o, r.slice(p.o, p.o + 6)], [p.x, r.slice(p.x, p.x + 2)]]; }).flat();
        const waits = mem.pending.slice();
        mem.choose(0, q + 1, r[a], r[a + 1]);
        waits.forEach((w, i) => { if (i !== q + 1) mem.pending[i] = w; });
        for (const [at, x2] of others) r.set(x2, at); // the other parts on its drum map keep their kit's name and tone map
      }
      for (const q of [0, 1]) { const { o } = ramPart(r, 0, q + 1); r[o + 5] = (r[o + 5] & 0xfc) | (r[u + PATCH_PART + q * PATCH_PART_SIZE + 5] & 3); } // Repeated notes: the patch's, not the kit's
    };
    /** What is stored of the insertion effect: a user effect in use goes with its own type, not its number. */
    const stored = (k) => { const r = mem.ram, at = EQ[0] + 4; return k < 2 && r[at] === 0x40 ? r[USER_FX_AT + imageAt(k, r[at + 1] & 63)] : r[at + k]; };
    /** 0C 20 22: the common settings and parts A01, A02 into a user patch; 0C 20 21: the insertion effect into a user effect. */
    mem.storePatch = (n) => {
      const r = mem.ram, u = USER_PATCH_AT + n * PATCH;
      for (let i = 0; i < 72; i++) if (patchOfSystem(i) >= 0) r[u + patchOfSystem(i)] = r[SYS[0] + i];
      for (let i = 0; i < 64; i++) if (patchOfEq(i) >= 0) r[u + patchOfEq(i)] = i === 4 || i === 5 ? stored(i - 4) : r[EQ[0] + i];
      for (const q of [0, 1]) { const { o, x } = ramPart(r, 0, q + 1), a = u + PATCH_PART + q * PATCH_PART_SIZE; r.copyWithin(a, o, o + PART); r.copyWithin(a + PART, x, x + MORE); r[a + PART + 4] = 127; } // the second level is not stored
    };
    mem.storeEffect = (n) => { const d = Array.from({ length: FX }, (_, k) => stored(k)); d.forEach((v, k) => { mem.ram[USER_FX_AT + imageAt(k, n)] = v; }); };
    /** A byte of 48 / 58: a program chooses the tone, the part mode the drum map and its kit. */
    mem.bulkByte = (a, v) => {
      const r = mem.ram;
      r[a] = v;
      for (const m of GROUPS) {
        const p = a - PARTS_AT[m], e = a - MORE_AT[m];
        if (p >= 0 && p < 16 * PART) {
          const b = Math.floor(p / PART), k = p % PART, { o } = ramPart(r, m, b), num = m * 16 + b;
          if (four) { if (k === 5) mem.drum[num] = ramDrum(r, m, b); return; } // it keeps the bytes as they come and loads no kit into a drum map
          if (k === 1) mem.choose(m, b, r[o], v);
          if (k === 5 && v & 0x10) { mem.drum[num] = ramDrum(r, m, b); mem.choose(m, b, r[o], r[o + 1]); }
        } else if (e >= 0 && e < 16 * MORE && e % MORE < 2) mem.pending[m * 16 + Math.floor(e / MORE)][e % MORE] = v;
      }
    };
    /** SC-8850: 48 / 58 / 68 / 78, from the start of a part or a packet. The system is the same for all four. */
    mem.groupWrite = (m, i, data) => {
      const r = mem.ram, starts = i < 0xe90 ? !(i & 127) || (i >= 0x90 && (i - 0x90) % 224 === 0) : (i - 0xe90) % 128 === 0;
      const room = 128 - ((i < 0xe90 ? i : i - 0xe90) & 127); // what goes on past the end of a packet lands elsewhere: never sent
      if (!starts || data.length & 1 || data.length > room) return;
      const straight = i === 0x90; // part 10 without the common bytes before it: into the memory as it is
      fromNibbles(data).forEach((v, k) => { const at = i / 2 + k; if (at >= 0x988) return; if (straight) { if ([0x61, 0x73, 0x7f].includes(at)) return; if (at === 0x4c) v = v & COUNT ? 16 : v & 15; if (at === 0x60) v ^= 3; } const own = (at >= 72 && at < 0x748) || at >= 0x788; const a = SYS[own ? m : 0] + at, e = at >= 0x788 ? (at - 0x788) % MORE : -1; if (e === 3) r[a] = v === 0xfe ? 0xfe : 0xff; else if (e > 3 && e < 15) return; else if (own) mem.bulkByte(a, v); else r[a] = v; touch(a); });
      // a drum part: its kit and tone map go on every part of the drum map, and they all get its Assign mode
      if (!straight && i < 0xe90) for (let b = 0; b < 16; b++) {
        const at = 0x4d + b * PART, own = mem.drum[m * 16 + b], q = ramPart(r, m, b);
        if (at < i / 2 || at >= (i + data.length) / 2 || !ramRhythm(r, m, b)) continue;
        for (let n = 0; n < COUNT; n++) if (mem.drum[n] === own && ramRhythm(r, n >> 4, n & 15)) { const z = ramPart(r, n >> 4, n & 15); r.set([0, r[q.o + 1]], z.o); r.copyWithin(z.x, q.x, q.x + 2); r[z.o + 5] = (r[z.o + 5] & 0xfc) | noteMode(r[q.x] || r[q.x + 1]); mem.pending[n] = [r[z.x], r[z.x + 1]]; }
      }
    };
    /** SC-8850: the packets of dump `code`, as the unit sends them. */
    mem.dump = (code) => {
      const r = mem.ram, out = [], add = (hh, from, bytes) => { for (let i = 0; i < bytes.length; i += 128) out.push([intToAddr(addrToInt([hh, 0, 0]) + from + i, 3), Array.from(bytes.slice(i, i + 128))]); };
      const groups = { 0: G, 1: G, 2: G, 0x10: 1, 0x11: 1 }[code] ?? 0;
      if (groups) add(8, 0, toNibbles([...r.subarray(0, 64), ...r.subarray(COMMON_2, COMMON_2 + 64)]));
      for (const [s, codes] of [[0, [0, 0x80, 0xc0]], [1, [0, 0x80, 0xc1]]]) if (codes.includes(code)) add(0x28, s * 2048, r.subarray(USER_TONE_AT + s * TONE_BANK, USER_TONE_AT + (s + 1) * TONE_BANK));
      for (const [s, codes] of [[0, [0, 0x100, 0x140]], [1, [0, 0x100, 0x141]]]) if (codes.includes(code)) add(0x29, s * 2048, r.subarray(USER_KIT_AT + s * KIT, USER_KIT_AT + (s + 1) * KIT));
      for (let m = 0; m < groups; m++) {
        add(groupAt(m), 0xe90, toNibbles([...r.subarray(EQ[0], EQ[0] + 64), ...r.subarray(MORE_AT[m], MORE_AT[m] + 16 * MORE)]));
        if (m && code === 2) out.at(-9)[0][2] = 0; // the unit's own slip: without the drum maps, for B, C and D this packet says 1D 00 where it means 1D 10
        add(groupAt(m), 0, toNibbles([...r.subarray(SYS[0], SYS[0] + 72), ...r.subarray(PARTS_AT[m], PARTS_AT[m] + 16 * PART)]));
        if (code !== 2 && code !== 0x11) for (const i of [0, 1]) { const a = MAPS_AT[2 * m + i]; add(groupAt(m) + 1, i * 2048, toNibbles(r.subarray(a + TABLES_AT, a + TABLES_AT + MAP))); add(groupAt(m) + 1, i * 2048 + 1920, r.subarray(a + DELAY_AT, a + DELAY_AT + 128)); }
      }
      return out.length ? out : null;
    };
    /** G-800: 0C 00 00, everything, as the packets of the Sound Canvas. */
    mem.dumpAll = () => {
      const r = mem.ram, out = [], add = (hh, from, bytes) => { for (let i = 0; i < bytes.length; i += 128) out.push([intToAddr(addrToInt([hh, 0, 0]) + from + i, 3), Array.from(bytes.slice(i, i + 128))]); };
      add(8, 0, toNibbles(r.subarray(0, 64)));
      for (const m of [0, 1]) add(groupAt(m), 0, toNibbles(r.subarray(SYS[m], SYS[m] + 0x988)));
      for (const i of MAPS) { const a = MAPS_AT[i]; add(groupAt(i >> 1) + 1, (i & 1) * 2048, toNibbles(r.subarray(a + TABLES_AT, a + TABLES_AT + MAP))); add(groupAt(i >> 1) + 1, (i & 1) * 2048 + 1920, r.subarray(a + DELAY_AT, a + DELAY_AT + 128)); }
      return out;
    };
    /** [[addr, data], ...]: what the unit answers, or null. */
    mem.read = (addr, size) => {
      const [hh, mm, ll] = addr, start = addrToInt(addr), r = mem.ram;
      const packets = (bytes, nib) => { const all = nib ? toNibbles(bytes) : Array.from(bytes), out = []; for (let i = 0; i < all.length; i += 128) out.push([intToAddr(start + i, 3), all.slice(i, i + 128)]); return out; };
      const i = mm * 128 + ll;
      if (four && (hh === 8 || hh === 0x28 || hh === 0x29 || isGroup(hh) || isGroupDrum(hh))) return null;
      if (hh === 8 || hh === 0x48 || hh === 0x58) { const total = hh === 8 ? 64 : 0x988, at = (hh === 8 ? 0 : nibbleAt(hh, 0)) + i / 2; if (i & 1 || i / 2 >= total) return null;
        // system and parts end inside a packet; EQ and what the SC-88 has more start a new one
        const n = Math.min(size / 2, total - i / 2), first = hh !== 8 && i / 2 < 0x748 ? Math.min(n, 0x748 - i / 2) : n, out = packets(r.subarray(at, at + first), true);
        for (let k = first * 2; k < n * 2; k += 128) out.push([intToAddr(start + k, 3), toNibbles(r.subarray(at + k / 2, at + Math.min(n, k / 2 + 64)))]);
        return out; }
      if (hh === 0x49 || hh === 0x59) {
        const a = MAPS_AT[(hh === 0x59 ? 2 : 0) + (mm >> 4)], t = mm & 15;
        if (mm > 0x1f) return null;
        if (t === 15) return packets(r.subarray(a + DELAY_AT + ll, a + DELAY_AT + Math.min(128, ll + size)), false);
        const from = (t * 128 + ll) / 2;
        return packets(r.subarray(a + TABLES_AT + from, a + TABLES_AT + Math.min(MAP, from + size / 2)), true);
      }
      if (hh === 0x28 || hh === 0x29) { const n = hh === 0x28 ? TONE_BANK : KIT, s = mm >> 4, from = (mm & 15) * 128 + ll, at = (hh === 0x28 ? USER_TONE_AT : USER_KIT_AT) + s * n; return s > 1 || from >= n ? null : packets(r.subarray(at + from, at + Math.min(n, from + size)), false); }
      if (userMem && hh === 0x2a) return i >= 64 * FX ? null : packets(r.subarray(USER_FX_AT + i, USER_FX_AT + Math.min(64 * FX, i + size)), false);
      if (userMem && hh === 0x2b) return i & 1 || i / 2 >= 16 * PATCH ? null : packets(r.subarray(USER_PATCH_AT + i / 2, USER_PATCH_AT + Math.min(16 * PATCH, (i + size) / 2)), true);
      if (!CELLS.has(start) || (hh === 0 && !four)) return null;
      const out = [];
      for (let a = start; out.length < size;) { const c = CELLS.get(a); if (!c || a >> 7 !== start >> 7 || out.length + c.len > size) break; out.push(...c.get(r)); a += c.len; }
      return out.length ? packets(out, false) : null;
    };
    return mem;
  }

  // ---------------------------------------------------------------- .syx files and dumps
  const isGs = (b) => b?.[0] === 0xf0 && b[1] === 0x41 && b[3] === GS_MODEL[0] && b[4] === 0x12;
  const command = (a) => (a[2] === 0x7f && !a[1] && a[0] !== 8) || (!a[0] && !a[1] && !a[2]); // resets, modes, loading a patch
  const fill = (msgs) => { const mem = memory(); for (const x of msgs) { const p = parseDt1(x, GS_MODEL, 3); if (p?.ok && !command(p.addr)) mem.write(p.addr, p.data); } return mem; };
  const fromSyx = (key) => (msgs) => { const mem = fill(msgs); return mem.touched.has(key) ? gather(mem.ram, key) : null; };
  let scratch = null;
  const touchedBy = (b) => { const p = isGs(b) ? parseDt1(b, GS_MODEL, 3) : null; if (!p?.ok || command(p.addr)) return new Set(); scratch ??= memory(); scratch.touched.clear(); scratch.write(p.addr, p.data); return new Set(scratch.touched); };
  const carries = (b) => touchedBy(b).size > 0;
  const toneOfRam = (r, slot) => Uint8Array.from({ length: TONE }, (_, t) => r[USER_TONE_AT + (slot >> 7) * TONE_BANK + t * 128 + (slot & 127)]);
  const slotLabel = (slot) => number(64 + (slot >> 7), slot & 127);
  /** Branch Library: the messages of a dump, by object. User instruments: only those that were changed. */
  function libraryItems(msgs) {
    const list = msgs.map((b) => [b, touchedBy(b)]), items = [];
    for (const [key, label] of [['gsParts', `GS parts (${COUNT})`], ['gsDrums', `GS drum maps (${2 * G})`], ['gsSystem', 'GS effects and master'], ['gsUserKits', 'User drum sets']]) {
      const mine = list.filter(([, t]) => t.has(key)).map(([b]) => b);
      if (!mine.length) continue;
      const data = fromSyx(key)(mine), box = [byKey[key].nameField ?? []].flat()[0];
      items.push({ key, label, name: box ? box.get(data) : '', object: key, data, msgs: mine });
    }
    const tones = list.filter(([, t]) => t.has('gsUserTone')).map(([b]) => b);
    if (tones.length) {
      const r = fill(tones).ram;
      for (let slot = 0; slot < 256; slot++) { const d = toneOfRam(r, slot), was = toneDefaults(slot); if (d.some((v, i) => v !== was[i])) items.push({ key: `gsUserTone${slot}`, label: `User instrument ${slotLabel(slot)}`, name: toneSlotName(d), object: 'gsUserTone', data: d, msgs: toneMessages(d, null, slot).map((x) => Uint8Array.from(x)) }); }
    }
    if (userMem) for (const [key, label, count, take, name, msgsOf] of [['gsUserEffect', 'User effect', 64, effectOfRam, effectName, effectMessages], ['gsUserPatch', 'User patch', 16, patchOfRam, patchName, patchMessages]]) {
      const mine = list.filter(([, t]) => t.has(key)).map(([b]) => b);
      if (!mine.length) continue;
      const r = fill(mine).ram;
      for (let i = 0; i < count; i++) { const d = take(r, i), was = take(init, i); if (d.some((v, k) => v !== was[k])) items.push({ key: `${key}${i}`, label: `${label} ${i + 1}`, name: name(d), object: key, data: d, msgs: (key === 'gsUserEffect' ? effectBytes(i, d, Array.from({ length: FX }, (_, k) => k)).map(([a, x]) => set(a, x, null)) : msgsOf(d, null, i)).map((x) => Uint8Array.from(x)) }); }
    }
    return items;
  }
  const effectOfRam = (r, s) => Uint8Array.from({ length: FX }, (_, k) => r[USER_FX_AT + imageAt(k, s)]);
  const patchOfRam = (r, p) => r.slice(USER_PATCH_AT + p * PATCH, USER_PATCH_AT + (p + 1) * PATCH);
  const effectName = (d) => fxs.effectOf(fxs.typeAt(d, 0)).name;
  const patchName = (d) => ascii(d.subarray(8, 24));
  /** The first item of a file that differs from the starting one, or the one edited now. */
  const oneOf = (key, count, take, now) => (msgs) => { const mem = fill(msgs); if (!mem.touched.has(key)) return null; for (let i = 0; i < count; i++) { const d = take(mem.ram, i), was = take(init, i); if (d.some((v, k) => v !== was[k])) return d; } return take(mem.ram, now()); };
  const isLcd = (b) => b?.[0] === 0xf0 && b[1] === 0x41 && b[3] === LCD_MODEL[0];
  const describe = (b) => {
    if (isLcd(b)) return 'Sound Canvas display';
    const p = isGs(b) ? parseDt1(b, GS_MODEL, 3) : null;
    if (!p) return null;
    const [hh, mm, ll] = p.addr;
    if (!mm && ll === 0x7f && (hh === 0x40 || hh === 0x50)) return p.data[0] === 0x7f ? 'GS mode off' : 'GS reset';
    if (!hh && !mm && ll === 0x7f) return `System mode ${p.data[0] + 1}`;
    if (userMem && !hh && !mm && !ll) return `Load ${p.data[0] ? 'user' : 'preset'} patch ${p.data[1] + 1}`;
    const t = touchedBy(b), words = [['gsParts', 'parts'], ['gsSystem', 'effects and master'], ['gsDrums', 'drum maps'], ['gsUserTone', 'user instruments'], ['gsUserKits', 'user drum sets'], ['gsUserEffect', 'user effects'], ['gsUserPatch', 'user patches']].filter(([k]) => t.has(k)).map(([, w]) => w);
    return words.length ? `GS ${words.join(', ')}` : null;
  };

  // ---------------------------------------------------------------- the drum tables (views/kit.js)
  const partsNow = (g) => g?.objectData?.gsParts ?? defaults('gsParts')();
  /** The part whose kit a map plays: { m, b }, or null. */
  const mapUser = (parts, map) => { for (const m of four ? [map >> 1] : [map >> 1, 1 - (map >> 1)]) { const b = BLOCK_OF_PART.find((x) => drumMap(parts, m, x) === map); if (b !== undefined) return { m, b }; } return null; };
  const channelOf = (parts, u) => { if (!u) return null; const c = parts[P(u.m, u.b) + 4]; return c < 16 && !parts[PORT + u.m * 16 + u.b] ? c : null; };
  const userNotes = (d, s) => Array.from({ length: 128 }, (_, n) => [n, kitNote(d[s * KIT + 0x400 + n], d[s * KIT + 0x480 + n], d[s * KIT + 0x500 + n])]).filter(([, l]) => l).map(([note, label]) => ({ note, label }));
  const kitMaps = (d, ctx, g) => MAPS.map((i) => {
    const parts = partsNow(g), u = mapUser(parts, i), who = u ? partName(u.m, u.b) : null, pc = u ? parts[P(u.m, u.b) + 1] : 0, us = u && (pc === 64 || pc === 65);
    const kit = u && !us ? kitOf(mapOf(parts, u.m, u.b), pc) : null, shown = mapName(d, i), other = kit && shown !== kit.name && ALL_KITS.some((k) => k.name === shown);
    const users = us && g?.objectData?.gsUserKits;
    return {
      key: i, label: `${MAP_LABEL[i]}${who ? ` · Part ${who}` : ''}`, title: who ? `Played by part ${who}` : 'No part plays this map (Part mode, Parts page)',
      kit: kit ? { label: kit.name, title: `Program ${pc + 1}, ${MAP_TEXT[kit.map]} map`, notes: kit.notes.map(([note, label]) => ({ note, label })) } : us ? { label: `User ${pc - 63}`, title: `Program ${pc + 1}`, notes: users ? userNotes(users, pc - 64) : [] } : null,
      warning: other ? `The values shown are the ${shown} kit's; part ${who} plays ${kit.name}. Get from device reads them again.` : u ? null : 'No part plays this map.',
    };
  });
  const drumParam = new Map([...DRUMS, ...USER].map((p) => [p.key, p]));
  const DRUM_KIT = {
    label: 'Drum map', maps: kitMaps, columns: DRUM.map((c, k) => ({ key: k, label: c.label, help: c.help, dims: k === 8 })),
    param: (map, k, note) => drumParam.get(`m${map}_${k}_${note}`),
    channel: (map, g) => { const parts = partsNow(g); return channelOf(parts, mapUser(parts, map)); },
    playTitle: 'A click on a name plays it (a part on MIDI input A).',
    actions: [{
      label: 'Kit\'s own values', title: `Put this kit's own values back into the map${cfg.kitClearsDelay ? '' : '; the delay sends stay'}`,
      run: async (api, map) => {
        const parts = partsNow(api.g), u = mapUser(parts, map);
        if (!u) throw new Error('No part plays this map.');
        const kit = kitOf(mapOf(parts, u.m, u.b), parts[P(u.m, u.b) + 1]);
        api.send(chooseAgain(parts, u.m, u.b, api.ctx));
        if (!kit) return;
        if (!kitValues(kit)) { api.toast?.('Get from device shows the values.'); return; }
        const d = Uint8Array.from(api.g.objectData?.gsDrums ?? defaults('gsDrums')()), o = within('gsDrums', MAPS_AT[map] + TABLES_AT);
        d.set(kitValues(kit), o);
        if (cfg.kitClearsDelay) d.fill(0, o + MAP, o + MAP + 128);
        api.setData(d);
      },
    }, ...(plain ? [] : [{
      label: 'Store as user drum set', title: 'The unit copies this map into one of its two user drum sets',
      run: async (api, map) => {
        const r = await api.form('Store as user drum set', [{ key: 'to', label: 'User drum set', type: 'select', value: 0, options: [[0, '1 (program 65)'], [1, '2 (program 66)']] }], 'Store', `The set is overwritten in the ${name}'s memory.`);
        if (!r) return;
        if (four) api.send(raw(0x29, Number(r.to) * 2048, await kitFromMap(api, map), api.ctx)); else api.send(copyMap(map, Number(r.to), api.ctx));
        api.g.loadedKeys?.delete?.('gsUserKits');
        api.toast?.(`${MAP_LABEL[map]} stored as user drum set ${Number(r.to) + 1}.`);
      },
    }])],
  };
  /** SC-8850: a drum map as a user drum set, made here: its OS takes the copy command and does nothing. */
  async function kitFromMap(api, map) {
    const parts = partsNow(api.g), drums = api.g.objectData?.gsDrums ?? defaults('gsDrums')(), who = mapUser(parts, map), d = new Uint8Array(KIT);
    if (!who) throw new Error('No part plays this map.');
    const pc = parts[P(who.m, who.b) + 1], src = mapOf(parts, who.m, who.b);
    for (let n = 0; n < 128; n++) { for (const [k, c] of DRUM.entries()) if (c.bit === undefined) d[USER_TABLE[c.u] + n] = drums[drumByte(map, k, n)]; d[0x300 + n] = drums[drumByte(map, 7, n)]; }
    if (pc === 64 || pc === 65) { const user = api.g.objectData?.gsUserKits ?? await readUserKits(api); d.set(user.subarray((pc - 64) * KIT + 0x400, (pc - 64) * KIT + 0x580), 0x400); } else { d.fill(src, 0x400, 0x480); d.fill(pc, 0x480, 0x500); for (let n = 0; n < 128; n++) d[0x500 + n] = n; }
    d.set(drums.subarray(NAME_AT[map], NAME_AT[map] + 12), 0x580);
    return d;
  }
  /** 0C 20 14 / 16: the unit copies a drum map into user drum set 1 / 2. */
  const copyMap = (map, to, ctx) => set([0x0c, 0x20, 0x14 + 2 * to], [(map >> 1) + 1, map & 1], ctx);
  const USER_KIT = {
    label: 'User drum set',
    maps: (d) => [0, 1].map((s) => ({ key: s, label: `User ${s + 1}`, title: `Program ${65 + s} of a drum part`, kit: { label: ascii(d.subarray(s * KIT + 0x580, s * KIT + 0x58c)), notes: userNotes(d, s) } })),
    columns: kitColumns.map((c, k) => ({ key: k, ...c })),
    param: (s, k, note) => drumParam.get(`u${s}_${k}_${note}`),
    channel: (s, g) => { const parts = partsNow(g); for (const i of MAPS) { const u = mapUser(parts, i); if (u && parts[P(u.m, u.b) + 1] === 64 + s) return channelOf(parts, u); } return null; },
    playTitle: 'A click on a name plays it on the drum part that plays this set.',
    note: 'A drum part plays set 1 as program 65 and set 2 as program 66.',
    actions: [{ label: 'Hear the changes', title: 'Select the set again on the drum parts that play it: a part keeps the set as it was when it was selected', run: async (api, s) => { const parts = partsNow(api.g); let n = 0; for (const m of GROUPS) for (let b = 0; b < 16; b++) if (isRhythm(parts, m, b) && parts[P(m, b) + 1] === 64 + s) { api.send(m > 1 ? groupTone(parts, m, b, api.ctx) : set([base(m), 0x10 | b, 0], [0, 64 + s], api.ctx)); n++; } if (!n) throw new Error(`No drum part plays user drum set ${s + 1} (program ${65 + s}).`); } }],
  };

  // ---------------------------------------------------------------- the objects
  // an address its manual does not have: not shown, not sent
  if (plain) for (const p of [...SYSTEM, ...PARTS]) {
    if (p.ad && (p.section === 'B' || plain.absent(p.ad))) Object.assign(p, { ad: undefined, sendAt: undefined, dynamic: undefined, control: undefined, readOnly: true, hidden: true, group: 'Not used' });
    if (p.help) p.help = p.help.replace(/ ?(Not in double module mode|No page of the unit shows it)\.?/g, '');
  }
  const TR = sc88Translators({ id: cfg.id, name, P, PORT, PARTS, SYSTEM, DRUM, toneName, kitOf, KITS, ALL_KITS, mapOf, isRhythm, drumByte, USER_TABLE, kitNote, defaults, REVERBS, CHORUSES, REVERB_PRESETS, CHORUS_PRESETS, DELAYS, DELAY_PRESETS, DELAY_MS, TONES, TOP, X, fxs, FX_AT, FXP, PATCHP, GROUPS });
  const box = (label, at, length, ad) => ({
    ...(label ? { label } : {}), length, chars: charRange(32, 126), help: `Up to ${length} characters: letters, digits and signs`,
    get: (d) => ascii(d.subarray(at, at + length)),
    set: (d, t) => { const s = String(t ?? '').padEnd(length).slice(0, length); for (let i = 0; i < length; i++) d[at + i] = s.charCodeAt(i); return d; },
    send: (d, ctx) => set(ad, Array.from(d.subarray(at, at + length)), ctx),
  });
  const sysName = (four || plain ? [0] : [0, 1]).map((m) => box(m ? 'Name of B' : '', within('gsSystem', SYS[m]) + 8, 16, [base(m), 1, 0]));
  const flat = (f) => (d, ctx) => f(d, ctx).flat();
  const textMessage = (text, ctx) => dt1(LCD_MODEL, dev(ctx), [0x10, 0, 0], [...String(text ?? '').replace(/[^\x20-\x7e]/g, ' ').slice(0, TEXT_SIZE)].map((c) => c.charCodeAt(0)));
  const reset = (ctx) => set([0x40, 0, 0x7f], [0], ctx);
  const modeMessage = (v, ctx) => set([0, 0, 0x7f], [v], ctx);
  const again = (api) => { all.at = -Infinity; for (const k of ['gsParts', 'gsDrums', 'gsSystem', ...(four ? ['gsUserTone', 'gsUserKits'] : [])]) api.g.loadedKeys?.delete?.(k); };
  const actions = [
    { label: 'GS reset', title: four ? 'Every part, drum map and effect back to its starting value. Clears the user instruments and drum sets too' : `Every part, drum map and effect back to its starting value${plain ? '' : '; the user memories stay'}`, run: async (api) => { if (await api.confirm('GS reset', `Every part, drum map and effect of the ${name} goes back to its starting value.${four ? ' The unit clears its user instruments and user drum sets too: save them first.' : plain ? ` ${plain.reset}` : ' In double module mode only module A does.'}`, 'Reset')) { api.send(reset(api.ctx)); again(api); } } },
    ...(plain ? [{ label: 'Arranger mode', title: 'Leave the GM/GS mode (the message "Exit GS Mode")', run: async (api) => { if (await api.confirm('Arranger mode', `The ${name} leaves the GM/GS mode and sets its parts back.`, 'Switch')) { api.send(set([0x40, 0, 0x7f], [0x7f], api.ctx)); again(api); } } }] : []),
    ...(four || plain ? [] : [{ label: 'System mode', title: 'One unit of 32 parts, or two of 16 with their own reverb and chorus', run: async (api) => {
      const r = await api.form('System mode', [{ key: 'mode', label: 'Mode', type: 'select', value: 0, options: MODES }], 'Change', 'Every part, drum map and effect goes back to its starting value.');
      if (r) { api.send(modeMessage(Number(r.mode), api.ctx)); again(api); }
    } }]),
    ...(cfg.noDisplay ? [] : [{ label: 'Show a text', title: `Show up to ${TEXT_SIZE} characters on the ${name}'s display`, run: async (api) => { const r = await api.form('Show a text', [{ key: 'text', label: 'Text', type: 'text', value: '' }], 'Send', `Up to ${TEXT_SIZE} characters; more than 16 scroll. It goes away by itself.`); if (r?.text) api.send(textMessage(r.text, api.ctx)); } },
      pictureAction(name, (bytes, ctx) => dt1(LCD_MODEL, dev(ctx), PICTURE_AT, bytes))]),
  ];
  const patchNames = Array.from({ length: 16 }, () => null);
  const patchLabel = (i) => `${String(i + 1).padStart(2, '0')}${patchNames[i] ? ` ${patchNames[i]}` : ''}`;
  if (userMem) actions.push(
    { label: 'Load a patch', title: 'A patch sets parts A01 and A02 and the effects; everything else goes back to its starting value', run: async (api) => {
      const r = await api.form('Load a patch', [{ key: 'n', label: 'Patch', type: 'select', value: 0, options: [...pro.PATCHES.map((n, i) => [i, n]), ...patchNames.map((_, i) => [1000 + i, `User ${patchLabel(i)}`])] }], 'Load', 'Everything the parts and effects are set to now is lost.');
      if (!r) return;
      const n = Number(r.n);
      api.send(loadPatch(n >= 1000, n % 1000, api.ctx));
      again(api);
      api.toast?.('Get from device shows what the patch holds.');
    } },
    { label: 'Store as user patch', title: 'The unit stores the effects and parts A01 and A02 as they are now', run: async (api) => {
      const r = await api.form('Store as user patch', [{ key: 'n', label: 'User patch', type: 'select', value: 0, options: patchNames.map((_, i) => [i, patchLabel(i)]) }], 'Store', `Parts A01 and A02, reverb, chorus, delay, EQ and the insertion effect. The patch is overwritten in the ${name}'s memory; its name is the name of module A.`);
      if (!r) return;
      api.send(storePatch(Number(r.n), api.ctx));
      api.g.loadedKeys?.delete?.('gsUserPatch');
      api.toast?.(`Stored as user patch ${Number(r.n) + 1}.`);
    } },
    { label: 'Store as user effect', title: 'The unit stores the insertion effect with its settings', run: async (api) => {
      const r = await api.form('Store as user effect', [{ key: 'n', label: 'User effect', type: 'select', value: 0, options: Array.from({ length: 64 }, (_, i) => [i, effectLabel(i)]) }], 'Store', `The effect is overwritten in the ${name}'s memory.`);
      if (!r) return;
      api.send(storeEffect(Number(r.n), api.ctx));
      api.g.loadedKeys?.delete?.('gsUserEffect');
      fxs.known.read = false;
      api.toast?.(`Stored as user effect ${Number(r.n) + 1}.`);
    } });
  const effectLabel = (i) => `${String(i + 1).padStart(2, '0')} ${effectName(fxs.userEffect(i))}`;
  const PART_LIST = GROUPS.flatMap((m) => BLOCK_OF_PART.map((b) => ({ m, b, key: `${'abcd'[m]}${b.toString(16)}` })));
  const objects = [
    {
      key: 'gsParts', page: 'Parts', icon: '▦', label: 'Parts', size: sizeOf('gsParts'), init: defaults('gsParts'), params: PARTS, fetch: readParts, sendParam, cols: 3, autoLoad: !cfg.noAuto,
      sections: PART_LIST.map((x) => ({ key: x.key, label: `Part ${partName(x.m, x.b)}` })), sectionLabel: 'Part',
      groupInfo: { Tone: { envelope: false }, 'From the user instrument': { envelope: false, note: 'What the user instrument sets when the part takes it. Get from device shows the values.' }, 'Scale tuning': { note: four ? 'Each key of the scale up or down, in cents.' : 'Each key of the scale up or down, in cents. Fine: smaller steps for that key, about 0.3 cent.' } },
      multi: {
        page: 'MIDI channels', label: 'Parts', count: COUNT, section: (i) => PART_LIST[i].key, partLabel: (i) => `Part ${partName(PART_LIST[i].m, PART_LIST[i].b)}`,
        columns: [
          { label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'MIDI input', params: ['MIDI input'] }, { label: 'Tone', params: ['Tone'], role: 'patch' }, { label: 'Tone map', params: ['Tone map'] }, { label: 'Level', params: ['Level'], role: 'level' },
          { label: 'Pan', params: ['Pan'], role: 'pan' }, { label: 'Reverb', params: ['Reverb'], role: 'send' }, { label: 'Chorus', params: ['Chorus'], role: 'send' }, { label: 'Delay', params: ['Delay'], role: 'send' },
          { label: 'Key shift', params: ['Key shift'], role: 'keyShift' }, { label: 'Part mode', params: ['Part mode'] },
        ],
        drumPart: (i, d) => isRhythm(d, PART_LIST[i].m, PART_LIST[i].b),
        note: cfg.partsNote ?? (four ? 'Parts A01-A16 play what comes in at MIDI IN 1, B01-B16 what comes in at MIDI IN 2. C and D have inputs of their own over USB only; with MIDI input A or B they play from the MIDI sockets too.' : 'Parts A01-A16 play what comes in at MIDI IN A, B01-B16 what comes in at MIDI IN B, unless MIDI input says otherwise. Selecting a drum part\'s kit loads the kit\'s own values into its drum map.'),
      },
      sendAll: { label: `Send to ${name}`, title: `Send all ${COUNT} parts. The drum kits go back to their own values.`, build: partsMessages, ...(plain ? { memory: false } : {}) },
      toSyx: flat(partsMessages), fromSyx: fromSyx('gsParts'), toCommon: TR.partsToCommon, fromCommon: TR.partsFromCommon, actions,
    },
    {
      key: 'gsDrums', page: 'Drum maps', icon: '▤', label: 'Drum maps', size: sizeOf('gsDrums'), init: defaults('gsDrums'), params: DRUMS, fetch: readDrums, sendParam, cols: 4, kit: DRUM_KIT, namesFrom: ['gsParts'],
      nameField: MAP_LABEL.map((l, i) => ({ ...box(l, NAME_AT[i], 12, [i > 1 ? 0x51 : 0x41, (i & 1) * 16, 0]), ...(i > 3 ? { send: (d, ctx) => drumPages(d, i, MAP - 1, ctx)[0] } : {}) })),
      setName: (d, t) => box('', NAME_AT[0], 12, [0x41, 0, 0]).set(d, t), name: (d) => mapName(d, 0),
      note: 'Selecting a kit for a drum part loads that kit\'s own values into its map.',
      sendAll: { label: `Send to ${name}`, title: `Send all ${G > 2 ? 'eight' : 'four'} drum maps`, build: drumsMessages, ...(plain ? { memory: false } : {}) },
      toSyx: flat(drumsMessages), fromSyx: fromSyx('gsDrums'), toCommon: TR.drumsToCommon, fromCommon: TR.drumsFromCommon, actions,
    },
    {
      key: 'gsSystem', page: 'Effects and master', icon: '≋', label: 'Effects and master', size: sizeOf('gsSystem'), init: defaults('gsSystem'), params: SYSTEM, fetch: readSystem, sendParam, cols: 3, autoLoad: !cfg.noAuto,
      sections: [{ key: 'A', label: four || plain ? 'Reverb, chorus, delay, EQ' : 'Module A' }, ...(fxs ? [{ key: 'E', label: 'Insertion effect' }] : []), ...(four || plain ? [] : [{ key: 'B', label: 'Module B' }])], sectionLabel: four || plain ? 'Page' : 'Module',
      nameField: sysName, name: (d) => sysName[0].get(d), setName: (d, t) => sysName[0].set(d, t),
      note: four || plain ? `These settings count for all ${COUNT} parts.` : (ctx, g) => (single(g?.objectData?.gsSystem ?? defaults('gsSystem')()) ? 'Single module mode: these settings count for all 32 parts.' : 'Double module mode: modules A and B have their own settings, without delay and EQ.'),
      groupInfo: { EQ: { note: 'For the parts whose EQ switch is on.', eq: { bands: [{ type: 'lowshelf', freq: 'A_eqLowF', gain: 'A_eqLowG', label: 'Low' }, { type: 'highshelf', freq: 'A_eqHighF', gain: 'A_eqHighG', label: 'High' }], range: 12 } }, ...(fxs ? { 'Insertion effect': { draw: fxs.picture(FX_AT) }, 'Sends and controllers': { note: 'A part that goes through the effect takes these sends in place of its own.' } } : {}) },
      sendAll: { label: `Send to ${name}`, build: systemMessages, ...(plain ? { memory: false } : {}) },
      toSyx: flat(systemMessages), fromSyx: fromSyx('gsSystem'), toCommon: TR.effectsToCommon, fromCommon: TR.effectsFromCommon, actions,
    },
    {
      key: 'gsUserTone', page: 'User instruments', icon: '♪', label: 'User instrument', size: TONE, init: () => toneDefaults(), params: TONEP, fetch: readTone, sendParam, cols: 3, name: toneSlotName,
      target: { label: 'User instrument', title: 'The one of the 256 user instruments edited here', options: () => Array.from({ length: 256 }, (_, i) => [i, slotLabel(i)]), value: () => cur.tone, set: (v) => { cur.tone = Math.max(0, Math.min(255, Number(v) || 0)); } },
      note: `Changes go straight into the unit's memory.${cfg.forgets ? ' It forgets them when switched off, or with a GS reset.' : ''} A part plays it with bank 64 or 65 (Tone, Parts page); select the tone again to hear a change.`,
      sendAll: { label: `Send to ${name}`, title: 'Write this user instrument into the unit\'s memory', build: (d, ctx) => toneMessages(d, ctx), question: () => `Overwrite user instrument ${slotLabel(cur.tone)}?` },
      toSyx: flat((d, ctx) => toneMessages(d, ctx)), fromSyx: (msgs) => { const mem = fill(msgs); if (!mem.touched.has('gsUserTone')) return null; for (let s = 0; s < 256; s++) { const d = toneOfRam(mem.ram, s); if (d.some((v, i) => v !== toneDefaults(s)[i])) return d; } return toneOfRam(mem.ram, cur.tone); },
      slots: {
        label: 'User instruments', banks: [[0, 'Bank 64'], [1, 'Bank 65']], count: 128, slotLabel: (bank, i) => number(64 + Number(bank), i),
        fetch: (api, bank, i) => readTone(api, Number(bank) * 128 + i), recall: (bank, i, ctx) => [set([0x40, 0x41, 0], [2], ctx), set([0x40, 0x11, 0], [64 + Number(bank), i], ctx)],
        store: (bank, i, ctx, d) => toneMessages(d, ctx, Number(bank) * 128 + i), writable: () => true, name: toneSlotName,
        scanBank: async (api, bank, onName) => { const t = []; for (let k = 0; k < 3; k++) t.push(await ask(api, [0x20, Number(bank) * 16 + k, 0], 128)); for (let i = 0; i < 128; i++) onName(i, toneSlotName([t[0][i], t[1][i], t[2][i]])); },
      },
      toCommon: TR.toneToCommon, fromCommon: TR.toneFromCommon,
    },
    {
      key: 'gsUserKits', page: 'User drum sets', icon: '◍', label: 'User drum sets', size: 2 * KIT, init: defaults('gsUserKits'), params: USER, fetch: readUserKits, sendParam, cols: 4, kit: USER_KIT, namesFrom: ['gsParts'],
      nameField: [0, 1].map((s) => box(`User ${s + 1}`, s * KIT + 0x580, 12, [0x21, s * 16, 0])),
      setName: (d, t) => box('', 0x580, 12, [0x21, 0, 0]).set(d, t), name: (d) => ascii(d.subarray(0x580, 0x58c)),
      note: `Changes go straight into the unit's memory.${cfg.forgets ? ' It forgets them when switched off, or with a GS reset.' : ''}`,
      sendAll: { label: `Send to ${name}`, title: 'Write both user drum sets into the unit\'s memory', build: userKitMessages, question: () => 'Overwrite both user drum sets?' },
      toSyx: flat(userKitMessages), fromSyx: fromSyx('gsUserKits'), toCommon: TR.kitsToCommon, fromCommon: TR.kitsFromCommon,
    },
    ...(userMem ? [{
      key: 'gsUserEffect', page: 'User effects', icon: '∿', label: 'User effect', size: FX, init: () => effectOfRam(init, cur.effect), params: FXP, fetch: (api) => readEffect(api), sendParam: sendEffectParam, cols: 3, name: effectName,
      target: { label: 'User effect', title: 'The one of the 64 user effects edited here', options: () => Array.from({ length: 64 }, (_, i) => [i, effectLabel(i)]), value: () => cur.effect, set: (v) => { cur.effect = Math.max(0, Math.min(63, Number(v) || 0)); } },
      note: 'Changes go straight into the unit\'s memory. Select the user effect again as the insertion effect to hear them.',
      groupInfo: { 'User effect': { draw: fxs.picture(0) } },
      sendAll: { label: `Send to ${name}`, title: 'Write this user effect into the unit\'s memory', build: (d, ctx) => effectMessages(d, ctx), question: () => `Overwrite user effect ${cur.effect + 1}?` },
      toSyx: flat((d, ctx) => effectBytes(cur.effect, d, Array.from({ length: FX }, (_, k) => k)).map(([a, x]) => set(a, x, ctx))), fromSyx: oneOf('gsUserEffect', 64, effectOfRam, () => cur.effect),
      slots: {
        label: 'User effects', banks: [[0, 'User effects']], count: 64, slotLabel: (_bank, i) => String(i + 1).padStart(2, '0'),
        fetch: (api, _bank, i) => readEffect(api, i, 5000), recall: (_bank, i, ctx) => set([0x40, 3, 0], [0x40, i], ctx),
        store: (_bank, i, ctx, d) => effectMessages(d, ctx, i), writable: () => true, name: effectName,
        scanBank: async (api, _bank, onName) => { await readEffects(api); for (let i = 0; i < 64; i++) onName(i, effectName(fxs.userEffect(i))); },
      },
      toCommon: TR.effectToCommon, fromCommon: TR.effectFromCommon, actions: actions.slice(-1),
    }, {
      key: 'gsUserPatch', page: 'User patches', icon: '▣', label: 'User patch', size: PATCH, init: () => patchOfRam(init, cur.patch), params: PATCHP, fetch: (api) => readPatch(api), sendParam: sendPatchParam, cols: 3, name: patchName,
      nameField: { length: 16, chars: charRange(32, 126), help: 'Up to 16 characters: letters, digits and signs', get: patchName, set: (d, t) => { const s = String(t ?? '').padEnd(16).slice(0, 16); for (let i = 0; i < 16; i++) d[8 + i] = s.charCodeAt(i); return d; }, send: (d, ctx) => set(patchBulkAddr(cur.patch, 8), toNibbles(d.subarray(8, 24)), ctx) },
      sections: [{ key: 'common', label: 'Common' }, { key: 'effect', label: 'Insertion effect' }, { key: 'part1', label: 'Part 1' }, { key: 'part2', label: 'Part 2' }], sectionLabel: 'Page',
      target: { label: 'User patch', title: 'The one of the 16 user patches edited here', options: () => patchNames.map((_, i) => [i, patchLabel(i)]), value: () => cur.patch, set: (v) => { cur.patch = Math.max(0, Math.min(15, Number(v) || 0)); } },
      note: 'Changes go straight into the unit\'s memory. Recall the patch again to hear them.',
      groupInfo: { 'Insertion effect': { draw: fxs.picture(PATCH_FX) }, Tone: { envelope: false }, EQ: { eq: { bands: [{ type: 'lowshelf', freq: 'eqLowF', gain: 'eqLowG', label: 'Low' }, { type: 'highshelf', freq: 'eqHighF', gain: 'eqHighG', label: 'High' }], range: 12 } } },
      sendAll: { label: `Send to ${name}`, title: 'Write this user patch into the unit\'s memory', build: (d, ctx) => patchMessages(d, ctx), question: () => `Overwrite user patch ${cur.patch + 1}?` },
      toSyx: flat((d, ctx) => patchMessages(d, ctx)), fromSyx: oneOf('gsUserPatch', 16, patchOfRam, () => cur.patch),
      slots: {
        label: 'User patches', banks: [[0, 'User patches']], count: 16, slotLabel: (_bank, i) => String(i + 1).padStart(2, '0'),
        fetch: async (api, _bank, i) => { const d = await readPatch(api, i); patchNames[i] = patchName(d); return d; }, recall: (_bank, i, ctx) => loadPatch(true, i, ctx),
        store: (_bank, i, ctx, d) => { patchNames[i] = patchName(d); return patchMessages(d, ctx, i); }, writable: () => true, name: patchName,
        scanBank: async (api, _bank, onName) => { for (let i = 0; i < 16; i++) { patchNames[i] = ascii(await readNibbles(api, patchBulkAddr(i, 8), 16)); onName(i, patchNames[i]); } },
      },
      toCommon: TR.patchToCommon, fromCommon: TR.patchFromCommon, actions: actions.slice(-3, -1),
    }] : []),
  ].filter((o) => !plain || !/^gsUser/.test(o.key));
  if (four) for (const p of [...SYSTEM, ...PARTS]) if (p.help) p.help = p.help.replace(/ ?Not in double module mode\.?/, '');
  const byKey = Object.fromEntries(objects.map((o) => [o.key, o]));

  // ---------------------------------------------------------------- demo mode: the unit in memory
  function simulate() {
    const st = { device: 0x10, gs: memory(), text: '' };
    return {
      state: st,
      handle(b) {
        if (cfg.identity && b[0] === 0xf0 && b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [Uint8Array.from([0xf0, 0x7e, st.device, 6, 2, ...cfg.identity, 0xf7])];
        if (b[0] !== 0xf0 || b[1] !== 0x41 || b[2] !== st.device || (b[4] !== 0x11 && b[4] !== 0x12)) return null;
        const addr = Array.from(b.slice(5, 8)), data = Array.from(b.slice(8, -2));
        if (b[3] === LCD_MODEL[0]) { if (b[4] === 0x12 && addr[0] === 0x10 && !addr[1]) st.text = String.fromCharCode(...data); return null; }
        if (b[3] !== GS_MODEL[0]) return null;
        if (b[4] === 0x12) {
          if (addr[0] === 0x0c && addr[1] === 0x20 && (addr[2] === 0x14 || addr[2] === 0x16)) st.gs.copyMap((data[0] - 1) * 2 + data[1], (addr[2] - 0x14) / 2);
          else if (userMem && addr[0] === 0x0c && addr[1] === 0x20 && addr[2] === 0x21) st.gs.storeEffect(data[0]);
          else if (userMem && addr[0] === 0x0c && addr[1] === 0x20 && addr[2] === 0x22) st.gs.storePatch(data[1]);
          else st.gs.write(addr, data);
          return null;
        }
        const size = data[0] * 16384 + data[1] * 128 + data[2];
        if (plain && addr[0] === 0x0c && !addr[1] && !addr[2]) return size ? null : st.gs.dumpAll().map(([a, x]) => dt1(GS_MODEL, st.device, a, x));
        if (four && addr[0] === 0x0c && !addr[1] && !addr[2]) return st.gs.dump(size)?.map(([a, x]) => dt1(GS_MODEL, st.device, a, x)) ?? null;
        if (!four && !plain && addr[0] === 0x40 && addr[1] >= 0x30 && addr[1] < 0x40 && !addr[2]) return [dt1(GS_MODEL, st.device, addr, [...[...D.ident.padEnd(32)].map((c) => c.charCodeAt(0)), 0])];
        return st.gs.read(addr, size)?.map(([a, x]) => dt1(GS_MODEL, st.device, a, x)) ?? null;
      },
    };
  }

  const def = {
    deviceIds: cfg.deviceIds ?? [cfg.id],
    simulate,
    coverage: cfg.coverage ?? `Edits every setting the ${name} keeps: the ${COUNT} parts, the ${G > 2 ? 'eight' : 'four'} drum maps, reverb, chorus, delay, EQ, master settings${fxs ? ', the insertion effect' : ''}, the 256 user instruments and both user drum sets${userMem ? ', the 64 user effects and 16 user patches' : ''}. Tones and drum kits by name. Checked with its own OS in an emulator, not on hardware.`,
    sysex: { manufacturer: [0x41], model: GS_MODEL, deviceIdDefault: 0x10 },
    // the SC-88Pro and the SK-88Pro differ in the first revision byte only (00, 03)
    identity: !cfg.identity ? false : pro ? (raw) => raw?.[3] === 6 && raw[4] === 2 && cfg.identity.slice(0, 6).every((b, i) => raw[5 + i] === b) : { family: cfg.identity.slice(1, 3), model: cfg.identity.slice(3, 5) },
    minGap: 40,
    unitSetup: cfg.unitSetup ?? SETUP,
    probe: four || plain ? undefined : { bytes: (ctx) => rq1(GS_MODEL, dev(ctx), [0x40, 0x30, 0], 32), match: (b) => { const p = parseDt1(b, GS_MODEL, 3); return !!p?.ok && ascii(p.data) === D.ident; } },
    recognise: carries, isOwn: carries,
    isRequest: (b) => b?.[0] === 0xf0 && b[1] === 0x41 && b[3] === GS_MODEL[0] && b[4] === 0x11,
    describe, libraryItems, objects,
    fullDump: REQUESTS.map((r) => ({ gap: 50, retry: 1, timeout: 2500, ...r })),
    requests: REQUESTS.map(({ label, bytes }) => ({ label, bytes })),
  };
  return { def, memory, simulate, gather, MAPS, COUNT, SIZE, TOP, FX_AT, FXP, PATCHP, fxs, loadPatch, storePatch, storeEffect, effectOfRam, patchOfRam, textMessage, reset, modeMessage, copyMap, SYSTEM, PARTS, DRUMS, USER, TONEP, P, X, PORT, cur, toneAddr, toneDefaults, toneName, kitOf, KITS, partsMessages, drumsMessages, systemMessages, userKitMessages, toneMessages, readParam };
}
