// The Ensoniq ESQ-1 family (1986-88): the ESQ-1 and SQ-80 keyboards and the ESQ-M and SQ-80M racks. One OS family
// (6809), one program of 102 bytes, one set of MIDI messages. Everything here was read from the units' own OS, run in
// an emulator (tools/ensoniq/esq/board.mjs: ESQ-1 3.5, SQ-80 1.8, ESQ-M 1.2, SQ-80M 1.3), and the editor's own messages
// were checked through it (check_editor.mjs). See docs/devices/ensoniq-esq1.md. No unit was connected.
//
// SysEx F0 0F 02 <base channel> <command> <data as nybbles, low first> F7, no checksum:
//   01 one program (to the edit buffer; the unit then offers to store it)   02 all 40 programs (written at once)
//   09 / 0A ask for them     0E keys... (keyboards) / 0F keys... (racks): front panel buttons, a release = press + 33h / 10h
//   sequencer (keyboards): 0B (SQ-80: 22) / 0C ask for all / the current sequence; the unit sends the size (03, 21 / 07),
//   then the data (06, 20 / 08). To send them: the size, the unit answers 04 (or 05: no room), then the data.
// - 01 and 02 are taken on the program page only, with the sequencer stopped: a button message goes ahead of them.
// - One parameter: CC 98 / 99 select it (its number in PARAMS), CC 6 sets it, while the unit shows a parameter page.
// - Nothing stores a program but its panel, so Store presses its buttons over MIDI.
import { charRange } from '../generic/namefield.js';
import { programList } from '../generic/program-list.js';
import { esqTranslator } from './ensoniq-esq-translate.js';
import { ESQ_WAVES, SQ80_WAVES, ESQ_SOURCES, SQ80_SOURCES, ESQ_HIDDEN, SQ80_HIDDEN } from './ensoniq-esq-fw.js';
import { LAYOUTS, emptyMemory, split, join, buildSequence, encodeSong } from './ensoniq-esq-sequences.js';

export const PROGRAM_SIZE = 102;
export const COUNT = 40;
export const MODELS = {
  esq1: { id: 'ensoniq-esq1', name: 'ESQ-1', keys: true, member: 1, version: [50, 3], ask: 0x0b, size: 0x03, data: 0x06, layout: LAYOUTS.esq1 },
  sq80: { id: 'ensoniq-sq80', name: 'SQ-80', keys: true, sq: true, member: 3, version: [80, 1], ask: 0x22, size: 0x21, data: 0x20, layout: LAYOUTS.sq80 },
  esqm: { id: 'ensoniq-esqm', name: 'ESQ-M', member: 2, version: [20, 1] },
  sq80m: { id: 'ensoniq-sq80m', name: 'SQ-80M', sq: true, member: 2, version: [30, 1] },
};

// ------------------------------------------------------------------ messages
export const nybbles = (bytes) => Array.from(bytes).flatMap((b) => [b & 15, b >> 4]);
export function unnybble(raw, from = 5) {
  const out = new Uint8Array(Math.max(0, (raw.length - 1 - from) >> 1));
  for (let i = 0; i < out.length; i++) out[i] = (raw[from + 2 * i] & 15) | ((raw[from + 2 * i + 1] & 15) << 4);
  return out;
}
export const frame = (ch, cmd, ...data) => [0xf0, 0x0f, 0x02, ch & 15, cmd, ...data, 0xf7];
export const isEsq = (raw, cmd = null) => raw?.[0] === 0xf0 && raw[1] === 0x0f && raw[2] === 0x02 && raw.length > 5 && raw[raw.length - 1] === 0xf7 && (cmd === null || raw[4] === cmd);
export const isProgram = (raw) => isEsq(raw, 0x01) && raw.length === 6 + 2 * PROGRAM_SIZE;
export const isBank = (raw) => isEsq(raw, 0x02) && raw.length === 6 + 2 * PROGRAM_SIZE * COUNT;
/** Panel buttons pressed and let go one after another. */
export const press = (M, ch, ...buttons) => frame(ch, M.keys ? 0x0e : 0x0f, ...buttons.flatMap((b) => [b, b + (M.keys ? 0x33 : 0x10)]));
const PROGRAM_PAGE = { keys: 0x26, rack: 0x0d }; // INT; the program button
const programPage = (M, ch) => press(M, ch, M.keys ? PROGRAM_PAGE.keys : PROGRAM_PAGE.rack);
// Where CC 98 / 99 are taken: any parameter page of the keyboards (FILTER here); on the racks the program page, and never
// their EDIT button: pressed twice it switches Compare on, and the next change would go to the stored sound.
const parameterPage = (M, ch) => (M.keys ? press(M, ch, 0x0f) : programPage(M, ch));
/** The whole program to the edit buffer: program page, the program, then out of the write page it opens. */
export const editFrames = (M, ch, d) => [programPage(M, ch), frame(ch, 0x01, ...nybbles(d.subarray(0, PROGRAM_SIZE))), M.keys ? press(M, ch, 0x2f) : programPage(M, ch)];
/** ... and written into program n by the unit's own write buttons. */
export function storeFrames(M, ch, n, d) {
  const send = [programPage(M, ch), frame(ch, 0x01, ...nybbles(d.subarray(0, PROGRAM_SIZE)))];
  if (M.keys) {
    const bank = 0x22 + Math.floor(n / 10), soft = 0x2a + (n % 10);
    return [...send, frame(ch, 0x0e, bank, soft, soft + 0x33, bank + 0x33)]; // the bank button held, then the program's
  }
  return [...send, press(M, ch, ...String(n + 1).padStart(3, '0').split('').map(Number)), press(M, ch, 0x0f)]; // its number, then WRITE
}
export const bankFrames = (M, ch, bank) => [programPage(M, ch), Uint8Array.from(frame(ch, 0x02, ...nybbles(bank)))];

/** The pause the unit needs after a message (ms): measured in the emulator (its clock taken as 1 MHz), with room to spare. */
export function pauseAfter(M, b) {
  if ((b[0] & 0xf0) === 0xb0) return b[1] === 99 ? 150 : b[1] === 6 ? 10 : 0;
  if ((b[0] & 0xf0) === 0xc0) return 200;
  if (!isEsq(b)) return 0;
  switch (b[4]) {
    case 0x0e: return b.length === 10 && b[5] >= 0x22 && b[5] <= 0x25 ? 7500 : 200; // writing a program
    case 0x0f: return b.length === 8 && b[5] === 0x0f ? 7500 : 200;
    case 0x01: return 600;
    case 0x02: return 3400;
    case 0x09: return M.keys ? 1100 : 250; // the keyboards hear no request for a while after a dump
    case 0x0a: return M.keys ? 3700 : 3000;
    case 0x03: case 0x07: case 0x21: return 400;
    case 0x06: case 0x08: case 0x20: return Math.ceil(b.length * 0.32) + 1500;
    default: return 0;
  }
}

// ------------------------------------------------------------------ parameters
const OFF_ON = [[0, 'Off'], [1, 'On']];
const LFO_WAVES = [[0, 'TRI'], [1, 'SAW'], [2, 'SQR'], [3, 'NOI']];
const half = (v) => `${v >> 1}${v & 1 ? '½' : ''}`;
const signed = (v) => (v > 0 ? `+${v}` : String(v));
const list = (names) => names.map((n, i) => [i, n]);

/**
 * A program's parameters. Each has num (what CC 98 / 99 select) and cc(d) (the CC 6 value that sets it as in d, or
 * null when no value does and the whole program is sent).
 */
export function programParams(M) {
  const P = [];
  const add = (num, group, label, o) => P.push({ key: o.key || `p${num}`, num, group, label, ...o });
  const up = (offset) => ({ offset, shift: 1, bits: 7, signed: true, min: -63, max: 63, format: signed }); // -64 shows but cannot be set
  const low = (offset) => ({ offset, bits: 7, signed: true, min: -63, max: 63, format: signed });
  const b6 = (offset, shift = 0) => ({ offset, shift, bits: 6, min: 0, max: 63 });
  const flag = (offset) => ({ offset, shift: 7, bits: 1, options: OFF_ON });
  // CC 6 values by kind
  const S = (p) => ({ ...p, code: (v) => v + 64 }), D = (p) => ({ ...p, code: (v) => v * 2 }), F = (p) => ({ ...p, code: (v) => v * 127 });
  const sources = list(M.sq ? SQ80_SOURCES : ESQ_SOURCES), waves = list(M.sq ? SQ80_WAVES : ESQ_WAVES);
  const src = (offset, shift, help) => ({ offset, shift, bits: 4, options: sources, code: (v) => v * 8, help });

  const rackPitch = M.name === 'ESQ-M', top = rackPitch ? 6 : 8;
  for (let n = 0; n < 3; n++) {
    const g = `OSC ${n + 1}`, o = 0x3a + 10 * n, c = 64 + 8 * n;
    const note = (d) => d[o] & 0x7f, put = (d, v) => { d[o] = (d[o] & 0x80) | Math.max(0, Math.min(127, v)); };
    add(c + 3, g, 'Wave', { offset: o + 5, options: waves, code: (v) => v * (M.sq ? 1 : 4) });
    add(c, g, 'Octave', { offset: o, options: list(['-3', '-2', '-1', '+0', '+1', '+2', '+3', '+4', '+5']), help: M.keys ? '' : `The ${M.name}'s own panel goes up to +3.`,
      get: (d) => Math.floor(note(d) / 12), set: (d, v) => put(d, v * 12 + (note(d) % 12)),
      // the unit sets the semitone to 0 with a new octave, so it goes again; its top octave has no semitones
      cc: (d) => { const v = Math.floor(note(d) / 12); return note(d) > top * 12 ? null : v * (rackPitch ? 16 : 15); }, also: `p${c + 1}` });
    add(c + 1, g, 'Semitone', { offset: o, min: 0, max: 11, get: (d) => note(d) % 12, set: (d, v) => put(d, Math.floor(note(d) / 12) * 12 + v), cc: (d) => (note(d) >= top * 12 ? null : (note(d) % 12) * (rackPitch ? 8 : 11)) });
    add(c + 2, g, 'Fine', { ...b6(o + 1, 2), format: half, parse: (t) => (/½|\.5/.test(t) ? 1 : 0) + 2 * parseInt(t, 10), code: (v) => v * 2, help: 'In 1/32 semitone; the half steps between them sound too, the unit shows only the whole ones.' });
    add(c + 4, g, 'Mod 1', src(o + 2, 0, 'Moves the pitch.'));
    add(c + 5, g, 'Mod 1 depth', S(up(o + 3)));
    add(c + 6, g, 'Mod 2', src(o + 2, 4, 'Moves the pitch.'));
    add(c + 7, g, 'Mod 2 depth', S(up(o + 4)));
  }
  for (let n = 0; n < 3; n++) {
    const g = `DCA ${n + 1}`, o = 0x40 + 10 * n, c = 88 + 6 * n;
    add(c, g, 'Level', D(b6(o, 1)));
    add(c + 1, g, 'Output', { ...F(flag(o)), help: `Whether oscillator ${n + 1} is heard.` });
    add(c + 2, g, 'Mod 1', src(o + 1, 0, 'Moves the level.'));
    add(c + 3, g, 'Mod 1 depth', S(up(o + 2)));
    add(c + 4, g, 'Mod 2', src(o + 1, 4, 'Moves the level.'));
    add(c + 5, g, 'Mod 2 depth', S(up(o + 3)));
  }
  add(110, 'Filter', 'Frequency', { offset: 0x59, bits: 7, min: 0, max: 127, code: (v) => v });
  add(111, 'Filter', 'Resonance', { offset: 0x5a, bits: 5, min: 0, max: 31, code: (v) => v * 4 });
  add(112, 'Filter', 'Keyboard tracking', D(b6(0x5e, 1)));
  add(113, 'Filter', 'Mod 1', src(0x5b, 0));
  add(114, 'Filter', 'Mod 1 depth', S(low(0x5c)));
  add(115, 'Filter', 'Mod 2', src(0x5b, 4));
  add(116, 'Filter', 'Mod 2 depth', S(low(0x5d)));
  add(106, 'DCA 4 (output)', 'ENV 4 depth', { ...D(b6(0x58, 1)), help: 'The final volume, shaped by envelope 4.' });
  add(107, 'DCA 4 (output)', 'Pan', { offset: 0x64, shift: 4, bits: 4, min: 0, max: 15, code: (v) => v * 8 });
  add(108, 'DCA 4 (output)', 'Pan mod', src(0x64, 0));
  add(109, 'DCA 4 (output)', 'Pan mod depth', S(low(0x65)));
  for (let n = 0; n < 4; n++) {
    const g = `ENV ${n + 1}`, o = 6 + 10 * n, c = 10 * n;
    for (let k = 0; k < 3; k++) add(c + k, g, `Level ${k + 1}`, S(up(o + k)));
    for (let k = 0; k < 4; k++) {
      if (k === 3 && M.sq) add(c + 8, g, 'Time 4', { ...b6(o + 6), wipe: 0x40, cc: (d) => (d[o + 6] & 0x3f) | (d[o + 6] & 0x80 ? 64 : 0) });
      else add(c + 5 + k, g, `Time ${k + 1}`, D(b6(o + 3 + k)));
    }
    if (M.sq) add(c + 8, g, 'Second release', { key: `p${c + 8}r`, ...flag(o + 6), cc: (d) => (d[o + 6] & 0x3f) | (d[o + 6] & 0x80 ? 64 : 0), help: 'Shown as "R" after T4.' });
    add(c + 3, g, 'Velocity to level', { ...b6(o + 7, 2), help: 'LV', ...(M.sq ? { wipe: 2 } : {}), cc: M.sq ? (d) => (d[o + 7] >> 2) | (d[o + 7] & 1 ? 64 : 0) : (d) => d[o + 7] >> 1 });
    if (M.sq) add(c + 3, g, 'Velocity curve', { key: `p${c + 3}x`, wipe: 2, offset: o + 7, bits: 1, options: [[0, 'Linear (L)'], [1, 'Exponential (X)']], cc: (d) => (d[o + 7] >> 2) | (d[o + 7] & 1 ? 64 : 0) });
    add(c + 4, g, 'Velocity to time 1', { ...D(b6(o + 8)), help: 'T1V' });
    add(c + 9, g, 'Keyboard scaling', { ...D(b6(o + 9)), help: 'TK: higher keys run the envelope faster.' });
  }
  for (let n = 0; n < 3; n++) {
    const g = `LFO ${n + 1}`, o = 0x2e + 4 * n, c = 40 + 8 * n;
    add(c + 3, g, 'Wave', { offset: o, shift: 6, bits: 2, options: LFO_WAVES, code: (v) => v * 32 });
    add(c, g, 'Frequency', D(b6(o)));
    add(c + 1, g, 'Reset', { ...F(flag(o + 3)), help: 'The wave starts again with each key.' });
    add(c + 2, g, 'Human', { ...F({ offset: o + 3, shift: 6, bits: 1, options: OFF_ON }), help: 'Small random changes of speed.' });
    add(c + 4, g, 'Level 1', D(b6(o + 1)));
    add(c + 5, g, 'Delay', { ...D(b6(o + 3)), help: 'From level 1 to level 2.' });
    add(c + 6, g, 'Level 2', D(b6(o + 2)));
    add(c + 7, g, 'Level mod', { offset: o + 1, options: sources, code: (v) => v * 8,
      get: (d) => ((d[o + 1] >> 6) << 2) | (d[o + 2] >> 6), set: (d, v) => { d[o + 1] = (d[o + 1] & 0x3f) | ((v >> 2) << 6); d[o + 2] = (d[o + 2] & 0x3f) | ((v & 3) << 6); } });
  }
  for (const [num, label, offset, help] of [[120, 'Sync', 0x59, 'Oscillator 2 follows oscillator 1.'], [117, 'AM', 0x58, 'Oscillator 1 modulates the level of oscillator 2.'], [119, 'Mono', 0x5d, ''],
    [121, 'Voice restart', 0x5c, 'A repeated key takes the same voice again (VC).'], [122, 'Envelope restart', 0x5e, 'Envelopes start from zero (ENV).'], [123, 'Oscillator restart', 0x5f, 'Waves start from their beginning (OSC).'],
    [124, 'Envelope cycle', 0x65, 'Envelopes run to their end without waiting for the key (CYC).']]) add(num, 'Modes', label, { ...F(flag(offset)), help });
  add(118, 'Modes', 'Glide', D(b6(0x5f)));
  const program = (offset) => {
    const base = programList({ object: 'program', count: COUNT, label: (v) => slotLabel(M, v), slot: (v) => slotOf(M, v) });
    // 40 and up: a program of a cartridge (the unit shows *CART* without one)
    return { offset, bits: 7, ...base, code: (v) => (v < COUNT ? v : null),
      dynamic: (d, ctx) => { const o = base.dynamic(d, ctx), v = d[offset] & 0x7f; if (v >= COUNT) o.options = [...o.options, [v, `Cartridge (${v})`]]; return o; } };
  };
  add(125, 'Split / Layer', 'Split / layer', { ...F(flag(0x63)), help: 'A second program layered on the other half of a split.' });
  add(126, 'Split / Layer', 'Split / layer program', program(0x63));
  add(127, 'Split / Layer', 'Layer', F(flag(0x61)));
  add(128, 'Split / Layer', 'Layer program', program(0x61));
  add(129, 'Split / Layer', 'Split', { offset: 0x62, options: [[0, 'OFF'], [1, 'LOWER'], [2, 'UPPER'], [3, 'OFF (kept at UPPER)']], help: 'Where the split program plays; this program plays the other half.',
    get: (d) => (d[0x62] & 0x80 ? (d[0x60] & 0x80 ? 2 : 1) : d[0x60] & 0x80 ? 3 : 0),
    set: (d, v) => { d[0x62] = (d[0x62] & 0x7f) | (v === 1 || v === 2 ? 0x80 : 0); d[0x60] = (d[0x60] & 0x7f) | (v >= 2 ? 0x80 : 0); }, code: (v) => [0, 64, 96, 32][v] });
  add(130, 'Split / Layer', 'Split program', program(0x62));
  add(131, 'Split / Layer', 'Split key', { offset: 0x60, bits: 7, min: 21, max: 108, input: 'number', format: noteName, code: (v) => v, help: 'MIDI note 21-108.' });

  // what the unit changes with a value: Sync and AM switch each other off, and some values clear a bit it never shows
  const field = (p) => p.set || ((d, v) => setRaw(d, p, v));
  for (const p of P) {
    const wipe = p.wipe ?? (WIPES.has(p.offset) && p.shift === 1 ? 1 : 0);
    const other = { p120: 0x58, p117: 0x59 }[p.key];
    if (!wipe && !other) continue;
    const put = field({ ...p });
    p.get ||= getter(p);
    p.set = (d, v) => { put(d, v); if (wipe) d[p.offset] &= ~wipe; if (other && v) d[other] &= 0x7f; };
  }
  for (const p of P) if (!p.cc) { const code = p.code, get = getter(p); p.cc = (d) => code(get(d)); }
  P.push(...hiddenParams(M, P));
  // ESQ-1 software 2.x counts these three differently (117 Sync, 118 AM, 120 Glide): the whole program goes instead
  if (M.name === 'ESQ-1') for (const p of P) if ([117, 118, 120].includes(p.num)) p.cc = () => null;
  for (const p of P) { delete p.code; delete p.wipe; }
  return P;
}

const getter = (p) => p.get || ((d) => { const v = (d[p.offset] >> (p.shift || 0)) & ((1 << (p.bits || 8)) - 1); return p.signed && v & (1 << (p.bits - 1)) ? v - (1 << p.bits) : v; });
const WIPES = new Set([0x40, 0x4a, 0x54, 0x58, 0x5e]);

/** The program bits no page of the unit shows (ensoniq-esq-fw.js), as plain numbers: kept, and some change the sound. */
function hiddenParams(M, P) {
  // the half steps of Fine and the side of a split that is off are parameters here
  const spare = (M.sq ? SQ80_HIDDEN : ESQ_HIDDEN).filter(([o]) => o !== 0x60).map(([o, m]) => [o, m === 7 ? 3 : m]);
  return spare.map(([offset, mask]) => {
    let shift = 0;
    while (!((mask >> shift) & 1)) shift++;
    const max = mask >> shift, owner = P.find((p) => p.offset === offset);
    return { key: `h${offset}`, num: null, group: 'Hidden bits', section: 'hidden', offset, shift, bits: max.toString(2).length, min: 0, max, input: 'number', cc: () => null,
      label: `${owner ? `${owner.group} ${owner.label}` : `Byte ${offset}`}: ${max > 1 ? `bits ${shift + max.toString(2).length - 1}-${shift}` : `bit ${shift}`}` };
  });
}

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (n) => `${NAMES[n % 12]}${Math.floor(n / 12) - 1}`;
/** Program n as the unit counts it: bank and button on the keyboards, 1-40 on the racks. */
export const slotLabel = (M, n) => (M.keys ? `${Math.floor(n / 10) + 1}-${(n % 10) + 1}` : String(n + 1).padStart(2, '0'));
const slotOf = (M, n) => (M.keys ? [Math.floor(n / 10), n % 10] : [0, n]);
const slotIndex = (M, bank, i) => (M.keys ? bank * 10 + i : i);

const SECTION = { OSC: 'osc', DCA: 'osc', Filter: 'filter', ENV: 'env', LFO: 'lfo', Modes: 'modes', 'Split / Layer': 'modes', 'Hidden bits': 'hidden' };
const sectionOf = (group) => (group.startsWith('DCA 4') ? 'filter' : SECTION[group] || SECTION[group.split(' ')[0]]);

export const programName = (d) => String.fromCharCode(...d.subarray(0, 6)).replace(/[^\x20-\x5f]/g, ' ').trimEnd();
export function setProgramName(d, text) { const s = String(text ?? '').toUpperCase(); for (let i = 0; i < 6; i++) { const c = s.charCodeAt(i) || 32; d[i] = c >= 32 && c < 96 ? c : 32; } return d; }

/** A plain sound: oscillator 1 (saw) through the open filter, envelope 4 on the output. */
export function initProgram(name = 'INIT') {
  const d = new Uint8Array(PROGRAM_SIZE);
  setProgramName(d, name);
  for (let n = 0; n < 4; n++) { const o = 6 + 10 * n; d[o] = d[o + 1] = d[o + 2] = 63 << 1; d[o + 6] = 16; }
  for (let n = 0; n < 3; n++) { d[0x2e + 4 * n] = 20; d[0x2f + 4 * n] = 0xc0; d[0x30 + 4 * n] = 0xc0; }
  for (let n = 0; n < 3; n++) { d[0x3a + 10 * n] = 36; d[0x3c + 10 * n] = 0xff; d[0x41 + 10 * n] = 0xff; }
  d[0x40] = 0x80 | (63 << 1);
  d[0x58] = 63 << 1; d[0x59] = 127; d[0x5b] = 0xff; d[0x60] = 60; d[0x64] = 0x8f;
  return d;
}

// ------------------------------------------------------------------ the unit's own settings (by CC only: it does not send them)
const TOUCH = ['HARD', 'MED', 'SOFT'];
const TOUCH80 = ['SOFT1', 'SOFT2', 'SOFT3', 'SOFT4', 'MED 1', 'MED 2', 'MED 3', 'MED 4', 'FIRM1', 'FIRM2', 'FIRM3', 'FIRM4', 'HARD1', 'HARD2', 'HARD3', 'HARD4'];
export function masterParams(M) {
  const touch16 = M.name === 'SQ-80';
  return [
    { key: 'tune', num: 132, label: 'Tune', offset: 0, signed: true, bits: 8, min: -31, max: 31, format: signed, cc: (d) => 64 + 2 * ((d[0] << 24) >> 24) },
    { key: 'touch', num: 133, label: M.keys ? 'Touch' : 'Velocity sensitivity', offset: 1, options: list(touch16 ? TOUCH80 : TOUCH), cc: (d) => d[1] * (touch16 ? 8 : 32) },
    { key: 'pedal', num: 134, label: 'Pedal', offset: 2, options: [[0, 'MOD'], [1, 'VOL']], cc: (d) => d[2] * 64 },
    { key: 'bend', num: 135, label: 'Bend range', offset: 3, min: 0, max: 12, cc: (d) => d[3] * 8 },
    { key: 'bendMode', num: 136, label: 'Bend mode', offset: 4, options: [[0, 'ALL'], [1, 'HELD']], cc: (d) => d[4] * 64, help: 'HELD: only the keys held down bend.' },
  ].map((p) => ({ group: 'Master', ...p }));
}

// ------------------------------------------------------------------ demo mode and tests
function demoMemory(L) {
  const p = split(L, emptyMemory(L)), notes = [];
  for (let i = 0; i < 32; i++) notes.push({ start: i * 12, end: i * 12 + 8, note: 36 + [0, 12, 7, 12, 3, 12, 10, 7][i % 8] + (i >= 16 ? 5 : 0), velocity: i % 4 ? 70 : 110, track: 0 });
  for (let b = 0; b < 4; b++) for (const n of [60, 63, 67]) notes.push({ start: b * 96, end: b * 96 + 90, note: n + (b >= 2 ? 5 : 0), velocity: 80, track: 1 });
  p.sequences[0] = buildSequence({ number: 0, notes, tempo: 112, tracks: [{ program: 8 }, { program: 5 }] });
  p.sequences[1] = buildSequence({ number: 1, notes: notes.filter((n) => n.track === 0 && n.start < 192), tempo: 112, tracks: [{ program: 8 }] });
  p.songs[0] = encodeSong(L, 0, [{ sequence: 1, repeats: 2, transpose: 0 }, { sequence: 0, repeats: 4, transpose: 0 }]);
  return join(L, p);
}
function simulate(M, params, master) {
  const named = (i) => { const d = initProgram(`DEMO${String(i + 1).padStart(2, '0')}`); d[0x3f] = (i * 5) % (M.sq ? 75 : 32); d[0x59] = 127 - ((i * 7) % 80); return d; };
  const st = { programs: Array.from({ length: COUNT }, (_, i) => named(i)), edit: named(0), page: 'program', number: 0, master: [0, 1, 0, 2, 0], typed: '', memory: M.layout ? demoMemory(M.layout) : null, current: null };
  const size = (cmd, n) => frame(0, cmd, ...nybbles([n & 255, n >> 8]));
  const buttons = (keys) => {
    const p = keys.filter((k) => (M.keys ? k < 0x33 : k < 0x10));
    if (M.keys) {
      if (st.page === 'write' && p.length === 2 && p[0] >= 0x22 && p[0] <= 0x25) { const n = (p[0] - 0x22) * 10 + (p[1] - 0x2a); st.programs[n] = Uint8Array.from(st.edit); st.page = 'program'; return; }
      for (const k of p) st.page = k >= 1 && k <= 0x14 ? 'parameter' : 'program';
      return;
    }
    for (const k of p) {
      if (st.page === 'write' && k < 10) st.typed = (st.typed + k).slice(-3);
      else if (st.page === 'write' && k === 0x0f) { const n = Number(st.typed) - 1; if (n >= 0 && n < COUNT) st.programs[n] = Uint8Array.from(st.edit); st.page = 'program'; } else st.page = k === 0x0e ? 'parameter' : 'program';
    }
  };
  return {
    state: st,
    handle(raw) {
      const d = Uint8Array.from(raw);
      if (d[0] === 0xf0 && d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return [[0xf0, 0x7e, 0, 0x06, 0x02, 0x0f, 0x02, 0x00, M.member, 0, 0, 0, ...M.version, 0xf7]];
      if ((d[0] & 0xf0) === 0xc0) { if (st.programs[d[1]]) st.edit = Uint8Array.from(st.programs[d[1]]); return []; }
      if ((d[0] & 0xf0) === 0xb0) {
        if (d[1] === 98) st.number = (st.number & 0x80) | d[2];
        else if (d[1] === 99) st.number = (st.number & 0x7f) | (d[2] << 7);
        else if (d[1] === 6 && st.page === (M.keys ? 'parameter' : 'program')) setByCc(params, master, st, d[2]);
        return [];
      }
      if (!isEsq(d)) return null;
      const cmd = d[4], body = unnybble(d);
      if (cmd === 0x09) return [frame(0, 0x01, ...nybbles(st.edit))];
      if (cmd === 0x0a) return [frame(0, 0x02, ...nybbles(st.programs.flatMap((p) => Array.from(p))))];
      if (cmd === (M.keys ? 0x0e : 0x0f)) { buttons(Array.from(d.subarray(5, -1))); return []; }
      if (cmd === 0x01 && st.page === 'program') { st.edit = body; st.page = 'write'; st.typed = ''; return []; }
      if (cmd === 0x02 && st.page === 'program') { st.programs = st.programs.map((_, i) => body.slice(i * PROGRAM_SIZE, (i + 1) * PROGRAM_SIZE)); st.edit = Uint8Array.from(st.programs[0]); return []; }
      if (!M.keys) return [];
      if (cmd === M.ask) return [size(M.size, st.memory.length - M.layout.header), frame(0, M.data, ...nybbles(st.memory))];
      if (cmd === M.size || cmd === 0x07) return [frame(0, 0x04)];
      if (cmd === M.data) { st.memory = body; return []; }
      if (cmd === 0x08) { st.current = body; return []; }
      return [];
    },
  };
}
/** CC 6 on the selected parameter: the value whose own code is nearest at or below it (as the unit steps). */
function setByCc(params, master, st, v) {
  const p = params.find((x) => x.num === st.number);
  if (p) {
    let best = null;
    const all = params.filter((x) => x.num === st.number);
    const values = (x) => (x.options ? x.options.map(([o]) => o) : Array.from({ length: x.max - x.min + 1 }, (_, i) => x.min + i));
    const tryAll = (d, k) => {
      if (k === all.length) { const c = p.cc(d); if (c !== null && c <= v && (!best || c >= best.c)) best = { c, d: Uint8Array.from(d) }; return; }
      for (const x of values(all[k])) { const e = Uint8Array.from(d); setRaw(e, all[k], x); tryAll(e, k + 1); }
    };
    tryAll(st.edit, 0);
    if (best) st.edit = best.d;
    return;
  }
  const m = master.findIndex((x) => x.num === st.number);
  if (m >= 0) st.master[m] = v;
}
function setRaw(d, p, v) {
  if (p.set) { p.set(d, v); return; }
  const mask = ((1 << (p.bits || 8)) - 1) << (p.shift || 0);
  d[p.offset] = (d[p.offset] & ~mask) | ((v << (p.shift || 0)) & mask);
}

// ------------------------------------------------------------------ the definition of one model
const CMD = { 0x01: 'program', 0x02: 'all programs', 0x03: 'size of all sequences', 0x04: 'OK', 0x05: 'no room', 0x06: 'all sequences', 0x07: 'size of the current sequence', 0x08: 'current sequence', 0x09: 'request: program',
  0x0a: 'request: all programs', 0x0b: 'request: all sequences', 0x0c: 'request: current sequence', 0x0d: 'refused', 0x0e: 'panel buttons', 0x0f: 'panel buttons', 0x10: 'panel step', 0x11: 'data slider',
  0x20: 'all sequences', 0x21: 'size of all sequences', 0x22: 'request: all sequences' };

export function esqDevice(model) {
  const M = MODELS[model];
  const params = programParams(M).map((p) => ({ section: sectionOf(p.group), ...p, sendKey: p.num === null ? 'whole' : `n${p.num}` }));
  const master = masterParams(M);
  const TR = esqTranslator(M, params);
  const chOf = (ctx) => (ctx?.deviceId ?? 0) & 15;

  // One parameter: a page button, its number, its value. While the same one is being turned only the value goes; the
  // state follows what was really sent (gapAfter sees every message of the queue).
  const live = { num: null, at: 0, waiting: false };
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const other = (out) => { live.num = null; live.waiting = true; return out; };
  const choose = (st, num, value) => [[st, 98, num & 0x7f], [st, 99, num >> 7], [st, 6, value]];
  function parameter(num, value, ctx) {
    const st = 0xb0 | chOf(ctx);
    if (live.num === num && !live.waiting && now() - live.at < 1500) { live.at = now(); return [st, 6, value]; }
    live.num = num; live.waiting = true;
    return [parameterPage(M, chOf(ctx)), ...choose(st, num, value)];
  }
  const sendParam = (p, _v, data, ctx) => {
    const c = p.cc(data);
    if (c === null) return other(editFrames(M, chOf(ctx), data));
    if (!p.also) return parameter(p.num, c, ctx);
    const st = 0xb0 | chOf(ctx), q = params.find((x) => x.key === p.also), too = q.cc(data); // (null: the top octave has no semitones)
    return other([parameterPage(M, chOf(ctx)), ...choose(st, p.num, c), ...(too === null ? [] : choose(st, q.num, too))]);
  };
  const gapAfter = (b) => {
    if ((b[0] & 0xf0) === 0xb0 && b[1] === 6) { live.waiting = false; live.at = now(); }
    return pauseAfter(M, b);
  };

  async function readBank(api) {
    const r = await api.g.client.request(Uint8Array.from(frame(chOf(api.ctx), 0x0a)), { match: (_m, raw) => isBank(raw), timeout: 9000 });
    return unnybble(r.raw ?? r);
  }
  const cut = (bank, i) => bank.slice(i * PROGRAM_SIZE, (i + 1) * PROGRAM_SIZE);
  const count = M.keys ? 10 : COUNT;
  const layout = ['OSC 1', 'OSC 2', 'OSC 3', 'DCA 1', 'DCA 2', 'DCA 3', 'Filter', 'DCA 4 (output)', 'ENV 1', 'ENV 2', 'ENV 3', 'ENV 4', 'LFO 1', 'LFO 2', 'LFO 3', 'Modes', 'Split / Layer', 'Hidden bits'].map((group) => ({ group, ...(group === 'Hidden bits' ? { wide: true } : {}) }));
  const envelopes = Object.fromEntries([0, 1, 2, 3].map((n) => [`ENV ${n + 1}`, { envelope: { times: [5, 6, 7, 8].map((k) => `p${10 * n + k}`), levels: [0, 1, 2].map((k) => `p${10 * n + k}`).concat(0), start: 0, sustain: 2, bipolar: true } }]));
  const enable = M.keys
    ? { name: 'MIDI page, ENABLE', value: 'KEYS+CT+PC+SS+SX', where: 'MIDI button', need: 'everything: the unit takes no SysEx otherwise.' }
    : { name: 'MIDI ENBL', value: 'KCPSYS', where: 'MIDI parameters', need: 'everything: the unit takes no SysEx otherwise.' };

  return {
    simulate: () => simulate(M, params, master),
    coverage: `Edits every parameter of the ${M.name}'s programs (also the bits its panel does not show) and its master settings${M.keys ? '; reads, edits and sends its sequences and songs, with MIDI files' : ''}. Reads, names and stores the 40 programs. Checked with its own OS ${M.version[1]}.${String(M.version[0]).padStart(2, '0').replace(/0$/, '')} in an emulator, not on hardware.`,
    unitSetup: [
      { ...enable, required: true, more: 'The longest choice, the one with "SX" or "SYS". It cannot be set over MIDI, and may be off when the unit is reset.' },
      ...(M.keys ? [{ name: 'Sequencer', value: 'stopped', need: 'sending and storing programs, and sending sequences.', required: true }] : []),
    ],
    sysex: { manufacturer: [0x0f], deviceIdDefault: 0 },
    minGap: 20,
    gapAfter,
    deviceIds: [M.id],
    recognise: (raw) => isEsq(raw),
    describe(raw) {
      if (!isEsq(raw) && !(raw?.[1] === 0x0f && raw[2] === 0x02)) return null;
      const name = isProgram(raw) ? ` "${programName(unnybble(raw))}"` : '';
      return `Ensoniq ${M.name} ${CMD[raw[4]] || `command ${raw[4]}`}${name}`;
    },
    objects: [
      {
        key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PROGRAM_SIZE, autoLoad: true, init: () => initProgram(),
        request: (ctx) => frame(chOf(ctx), 0x09), match: isProgram, decode: (raw) => unnybble(raw),
        params, sendParam, cols: 3, layout, namesFrom: ['program'],
        sections: [{ key: 'osc', label: 'Oscillators' }, { key: 'filter', label: 'Filter and output' }, { key: 'env', label: 'Envelopes' }, { key: 'lfo', label: 'LFOs' }, { key: 'modes', label: 'Modes and split' }, { key: 'hidden', label: 'Hidden bits' }],
        groupInfo: {
          ...envelopes,
          'Hidden bits': { table: true, note: 'Bits the unit never shows. Leave them alone unless you are experimenting: some change the sound.' },
        },
        name: programName, setName: setProgramName,
        nameField: { length: 6, get: programName, set: setProgramName, upper: true, chars: charRange(32, 95), send: (d, ctx) => other(editFrames(M, chOf(ctx), d)), help: 'Up to 6 capitals, digits and signs' },
        note: `${M.name === 'ESQ-1' ? 'Needs ESQ-1 software 2.2 or later (shown when it is switched on). ' : ''}Changes are heard at once and are not stored: use Store. Sending a program or storing one needs ${M.keys ? 'the sequencer stopped' : 'a moment on the unit'}. While you turn a control the unit shows its parameter page.${M.keys ? '' : ' Leave Compare first (EDIT pressed again switches it): changes would go to the stored sound\'s copy.'}`,
        sendAll: { label: 'Send to edit buffer', title: 'Send the whole program (heard at once, not stored)', build: (d, ctx) => other(editFrames(M, chOf(ctx), d)) },
        toSyx: (d, ctx) => frame(chOf(ctx), 0x01, ...nybbles(d)),
        fromSyx: (msgs) => { const m = msgs.find(isProgram) || msgs.find(isBank); return m ? unnybble(m).slice(0, PROGRAM_SIZE) : null; },
        actions: [{ label: 'Init', title: 'Start from a plain sound (sent when you change something or press Send)', run: (api) => api.setData(initProgram()) }],
        slots: {
          label: 'Programs', banks: M.keys ? [0, 1, 2, 3].map((b) => [b, `Bank ${b + 1}`]) : [[0, 'Programs']], count,
          slotLabel: (b, i) => slotLabel(M, slotIndex(M, b, i)), name: programName,
          fetch: async (api, b, i) => cut(await readBank(api), slotIndex(M, b, i)),
          scanBank: async (api, b, onName) => {
            const bank = await readBank(api);
            if (M.keys) for (let n = 0; n < COUNT; n++) { const [k, i] = slotOf(M, n); if (k !== b) api.g.setSlotName?.('program', k, i, programName(cut(bank, n))); }
            for (let i = 0; i < count; i++) onName(i, programName(cut(bank, slotIndex(M, b, i))));
          },
          recall: (b, i, ctx) => other([0xc0 | chOf(ctx), slotIndex(M, b, i)]),
          store: (b, i, ctx, d) => other(storeFrames(M, chOf(ctx), slotIndex(M, b, i), d)),
          writable: () => true,
          note: 'Store takes about 8 seconds: the unit writes slowly. Wait before playing it.',
        },
        generator: true,
        toCommon: TR.toCommon, fromCommon: TR.fromCommon,
      },
      {
        key: 'master', page: 'Master', icon: '⚙', label: 'Master settings', size: 5, init: () => Uint8Array.from([0, 1, 0, 2, 0]), params: master, layout: [{ group: 'Master' }],
        sendParam,
        note: 'The unit does not send these settings, so this page cannot show how they are now. Each one is set when you change it.',
        sendAll: { label: 'Send all', build: (d, ctx) => { const st = 0xb0 | chOf(ctx); return other([parameterPage(M, chOf(ctx)), ...master.flatMap((p) => choose(st, p.num, p.cc(d)))]); } },
      },
    ],
    ...(M.keys ? { pages: [{
      key: 'sequences', label: 'Sequences', icon: '♫',
      view: (root, g) => {
        let v = null;
        import('./ensoniq-esq-sequences-view.js').then((m) => { v = m.sequencesView(root, g, M); }).catch((err) => g.error(err, 'Sequences page'));
        return { destroy: () => v?.destroy?.() };
      },
    }] } : {}),
    libraryItems: (msgs) => msgs.flatMap((m, k) => {
      if (isProgram(m)) { const d = unnybble(m); return [{ key: `p${k}`, label: 'Program', name: programName(d), object: 'program', data: d, msgs: editFrames(M, m[3], d) }]; }
      if (isBank(m)) {
        const bank = unnybble(m);
        return [{ key: `b${k}`, label: 'All 40 programs (replaces them)', name: '', msgs: bankFrames(M, m[3], bank) },
          ...Array.from({ length: COUNT }, (_, n) => { const d = cut(bank, n); return { key: `b${k}.${n}`, label: `Program ${slotLabel(M, n)}`, name: programName(d), object: 'program', data: d, msgs: storeFrames(M, m[3], n, d) }; })];
      }
      if (M.keys && isEsq(m, M.data)) { const n = unnybble(m).length - M.layout.header; return [{ key: `s${k}`, label: 'All sequences and songs (replaces them)', name: '', msgs: [frame(m[3], M.size, ...nybbles([n & 255, n >> 8])), m] }]; }
      if (M.keys && isEsq(m, 0x08)) { const n = unnybble(m).length; return [{ key: `s${k}`, label: 'One sequence (into a free one)', name: '', msgs: [frame(m[3], 0x07, ...nybbles([n & 255, n >> 8])), m] }]; }
      return [];
    }),
    fullDump: [
      { label: 'Programs', bytes: (ctx) => frame(chOf(ctx), 0x0a), expect: 1, timeout: 9000, seconds: 4, accept: isBank },
      // the unit says the size first and sends the data by itself a second later
      ...(M.keys ? [{ label: 'Sequences and songs', bytes: (ctx) => frame(chOf(ctx), M.ask), expect: (got) => got.some((r) => isEsq(r, M.data)), timeout: 60000, seconds: 5, accept: (raw) => isEsq(raw, M.size) || isEsq(raw, M.data) }] : []),
    ],
    requests: [
      { label: 'Current program', bytes: (ctx) => frame(chOf(ctx), 0x09) },
      { label: 'All 40 programs', bytes: (ctx) => frame(chOf(ctx), 0x0a) },
      ...(M.keys ? [{ label: 'Current sequence', bytes: (ctx) => frame(chOf(ctx), 0x0c) }, { label: 'All sequences and songs', bytes: (ctx) => frame(chOf(ctx), M.ask) }] : []),
    ],
    midiNotes: [
      'The SysEx device ID is the base channel less one: set both to the unit\'s base channel.',
      'CC 98 / 99 select a parameter of the page shown, CC 6 sets it.',
    ],
    _model: M,
  };
}
