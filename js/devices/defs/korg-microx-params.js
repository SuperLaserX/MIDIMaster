// Korg microX: the parameters of every object, built from the tables generated from the OS 1.05 image
// (korg-microx-data.js), with the value texts the firmware draws (DLL-style specs, rendered exactly as the unit shows
// them) and the 0x41 address of each. See docs/devices/korg-microx.md.

import * as X from './korg-microx-data.js';
import { MICROX, labelOf, tablesOf, kitCount, gmKitCount, kitLabel } from './korg-microx-model.js';
import { readParam } from '../../core/model/memmap.js';

export const SIZE = { program: 444, combination: 544, multi: 1220, global: 850, drumkit: 4112, arppattern: 320, extcontrol: 40 };
/** A model's object sizes (a later model of the family may carry its own: model.size). */
export const sizeOf = (model) => model?.size || SIZE;
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** Note names as the microX shows them (C-1 .. G9, 60 = C4). */
export const noteName = (v) => `${NOTE_NAMES[((v % 12) + 12) % 12]}${Math.floor(v / 12) - 1}`;
const NOTE_OPTIONS = Array.from({ length: 128 }, (_, i) => [i, noteName(i)]);

// ------------------------------------------------------------------ value texts (the firmware's, as specs)
// A spec is lines "a~b<TAB>c~d<TAB>printf,v" (a..b mapped linearly to c..d, then printf), "a~b<TAB>printf,v",
// "n<TAB>text", or plain lines (one per value from the parameter's minimum); "1\f<X50>\f9\f<microX>" holds the two
// models' variants (the model's own is used). printf is C's, as the firmware's: round half to even, sign and zero padding.
const FMT = /%([-+ 0#]*)(\d*)(?:\.(\d+))?([dfs%])/g;
function roundEven(x) {
  const f = Math.floor(x);
  const r = x - f;
  return r > 0.5 ? f + 1 : r < 0.5 ? f : (f % 2 === 0 ? f : f + 1);
}
function fixedEven(a, p) {
  const s = 10 ** p;
  const m = a * s;
  if (m - Math.floor(m) === 0.5 && m / s === a) return (roundEven(m) / s).toFixed(p);
  return a.toFixed(p);
}
function conv(flags, width, prec, c, x) {
  if (c === 's') return String(x);
  let neg;
  let body;
  if (c === 'd') {
    const n = roundEven(x);
    neg = n < 0;
    body = String(Math.abs(n));
  } else {
    neg = x < 0 || Object.is(x, -0);
    body = fixedEven(Math.abs(x), prec ?? 6);
  }
  const sign = neg ? '-' : flags.includes('+') ? '+' : flags.includes(' ') ? ' ' : '';
  const len = sign.length + body.length;
  if (len >= width) return sign + body;
  if (flags.includes('-')) return sign + body + ' '.repeat(width - len);
  if (flags.includes('0')) return sign + '0'.repeat(width - len) + body;
  return ' '.repeat(width - len) + sign + body;
}
/** C printf with one number (the firmware's formats). */
export function cprintf(fmt, x) {
  return fmt.replace(FMT, (_m, fl, w, p, c) => (c === '%' ? '%' : conv(fl, w ? Number(w) : 0, p === undefined ? null : Number(p), c, x)));
}
const apply = (field, x) => cprintf(field.split(',')[0], x);
const hasPrintf = (t) => t.includes('%') && t.includes(',');

// The display's note symbols (its characters 81h-85h) in words: the base notes and the arpeggiator's resolutions.
const NOTES = { 81: '1/1', 82: '1/2', 84: '1/8', 85: '1/16' };
const noteWords = (spec) => spec
  .replace(/\\x(8[1245])(3?)/g, (_, c, t) => `${NOTES[c]} note${t && ' triplet'}`)
  .replace(/\u2669(3?)/g, (_, t) => `1/4 note${t && ' triplet'}`);
function pickVariant(spec, variant = MICROX.variant) {
  if (!spec.includes('\f')) return spec;
  const parts = spec.split('\f');
  const m = new Map();
  for (let i = 0; i + 1 < parts.length; i += 2) m.set(parts[i].trim(), parts[i + 1]);
  return m.get(variant) ?? m.get(MICROX.variant) ?? parts[1];
}
const compiled = new Map();
/** A spec as {text(v, min) -> string | null, literal: every value a fixed text}, in a model's variant. */
function compile(spec, variant = MICROX.variant) {
  const key = spec.includes('\f') ? `${variant}\f${spec}` : spec;
  let c = compiled.get(key);
  if (c) return c;
  const lines = noteWords(pickVariant(spec, variant)).split('\n');
  if (lines.at(-1) === '') lines.pop();
  if (!lines.some((l) => l.includes('\t'))) {
    if (lines.length === 1 && hasPrintf(lines[0])) c = { text: (v) => apply(lines[0], v), literal: false };
    else c = { text: (v, min) => lines[v - min] ?? null, literal: true };
  } else {
    const rules = [];
    for (const l of lines) {
      const f = l.split('\t');
      if (f.length < 2) continue;
      const r = f[0].match(/^(-?[\d.]+)(?:~(-?[\d.]+))?$/);
      if (!r) continue;
      const a = Number(r[1]);
      const b = r[2] === undefined ? a : Number(r[2]);
      if (f.length === 2) rules.push({ a, b, text: f[1], printf: hasPrintf(f[1]) });
      else {
        const [cc, dd] = f[1].split('~').map(Number);
        rules.push({ a, b, c: cc, d: dd ?? cc, fmt: f[2], printf: true, map: true });
      }
    }
    c = {
      literal: rules.every((r) => !r.printf),
      text: (v) => {
        for (const r of rules) {
          if (v < r.a || v > r.b) continue;
          if (!r.map) return r.printf ? apply(r.text, v) : r.text;
          const x = r.a === r.b ? r.c : r.c + ((v - r.a) * (r.d - r.c)) / (r.b - r.a);
          return apply(r.fmt, x);
        }
        return null;
      },
    };
  }
  compiled.set(key, c);
  return c;
}
/** The text the unit shows for value v of a parameter with spec index i (or spec text). */
export function specText(i, v, min = 0, model = MICROX) {
  const spec = typeof i === 'number' ? tablesOf(model).SPECS[i] : i;
  if (spec == null) return String(v);
  return compile(spec, model.variant).text(v, min) ?? String(v);
}
/** Options [[v, text]] when every value is a fixed text (or a short range of mixed texts), else null. */
export function specOptions(i, min, max, model = MICROX) {
  const spec = typeof i === 'number' ? tablesOf(model).SPECS[i] : i;
  if (spec == null) return null;
  const c = compile(spec, model.variant);
  const n = max - min + 1;
  if (!c.literal && (n > 32 || !/(^|\n)-?\d+\t[^%\n]*$/m.test(pickVariant(spec, model.variant)))) return null;
  if (n > 1100) return null;
  return Array.from({ length: n }, (_, k) => [min + k, c.text(min + k, min) ?? String(min + k)]);
}

/** A value whose texts are mostly words is a choice, not an amount: its texts as a list (AMS sources, knob and switch
 *  assigns), or null for an amount. */
const CHOICES = new Map();
export function choicesOf(fmt, min, max, model = MICROX) {
  if (typeof fmt !== 'number' || fmt < 0 || max - min > 200) return null;
  const k = `${model.key}:${fmt}:${min}:${max}`;
  if (!CHOICES.has(k)) {
    const list = Array.from({ length: max - min + 1 }, (_, i) => [min + i, specText(fmt, min + i, min, model)]);
    const words = list.filter(([, t]) => /[A-Za-z]{2}|[A-Za-z]#|^(Off|On|[A-G]#?-?\d)$/.test(String(t).replace(/^[-+\d.\s]+(ms|sec|s|Hz|kHz|dB|%|cent|oct|bpm)?/i, ''))).length;
    CHOICES.set(k, words * 2 > list.length && words > 2 ? list : null);
  }
  return CHOICES.get(k);
}
/** Numbers that name a thing (a channel, a track, a meter): a list too. */
const PICKED = /^(MIDI Channel|Control Track|Meter)$/;
/** Bank numbers sent to another unit: typed, not turned. */
const TYPED = /^Bank\(EX2\) [ML]SB$/;

// ------------------------------------------------------------------ names read from the unit's data
/** Category names (global 0x148: 16 program categories, then 16 combination categories). */
export function categoryNames(ctx, combi = false, model = MICROX) {
  const g = ctx?.data?.global;
  return Array.from({ length: 16 }, (_, i) => {
    const at = 0x148 + (combi ? 256 : 0) + i * 16;
    const own = g && g.length >= at + 16 ? String.fromCharCode(...g.subarray(at, at + 16)).replace(/[^\x20-\x7e]/g, ' ').trim() : '';
    return own || tablesOf(model).DEFAULT_CATEGORIES[(combi ? 16 : 0) + i];
  });
}
const named = (ctx, object, bank, i) => String(ctx?.names?.[object]?.get?.(`${bank}:${i}`) ?? '').trim();

/** Program select (timbres, tracks): bank << 7 | number; A..E the user banks (the X50: A..D), G the GM bank, g(d)
 *  the GM drums (the same numbers on both models; model.gmBank: the bank number of G, g(d) the next). */
export const PROGRAM_BANKS = ['A', 'B', 'C', 'D', 'E', 'G', 'g'];
const bankLetter = (bank, model) => (bank < model.gmBank ? PROGRAM_BANKS[bank] : bank === model.gmBank ? 'G' : 'g');
export function programLabel(v, multi = false, model = MICROX) {
  const bank = v >> 7;
  const n = v & 127;
  if (bank < model.gmBank) return `${bankLetter(bank, model)}${String(n).padStart(3, '0')}`;
  return `${bankLetter(bank, model)}${String(n + 1).padStart(3, '0')}${bank === model.gmBank + 1 && multi ? ':d' : ''}`;
}
/** The kit (GM_DRUM_KITS index) each g(d) number plays: nine drum programs, the numbers between play the one before,
 *  064-127 the STANDARD Kit (all 128 read on a microX, 2026-12-22: re/korg/microx/tools/gdrums.py). */
export const gmDrumKit = (n) => (n < 24 ? n >> 3 : n === 24 ? 3 : n < 32 ? 4 : n < 64 ? (n >> 3) + 1 : 0);
function programName(ctx, v, model = MICROX) {
  const bank = v >> 7;
  const n = v & 127;
  const T = tablesOf(model);
  if (bank < model.gmBank) return named(ctx, 'program', bank, n);
  if (bank === model.gmBank) return T.GM_PROGRAMS[n] || '';
  return T.GM_DRUM_KITS[gmDrumKit(n)];
}
export function programOptions(ctx, multi = false, model = MICROX) {
  const out = [];
  for (let v = 0; v < (model.gmBank + 2) * 128; v++) {
    const bank = v >> 7;
    if (bank < model.gmBank && bank >= model.programBanks) continue;
    const name = programName(ctx, v, model);
    out.push([v, name ? `${programLabel(v, multi, model)} ${name}` : programLabel(v, multi, model)]);
  }
  return out;
}
/** A pattern's number as the model's pages show it: P0 / U000 (the microX, X50); P000 / U000(INT) / U200(User) (the
 *  TRITON Le: "P%03d", "U%03d(%s"). */
export function arpLabel(v, model = MICROX) {
  if (model.arpFormat === 'le') return v < 5 ? `P${String(v).padStart(3, '0')}` : `U${String(v - 5).padStart(3, '0')}(${v - 5 >= model.arpIntUsers ? 'User' : 'INT'})`;
  return v < 5 ? `P${v}` : `U${String(v - 5).padStart(3, '0')}`;
}
/** Arpeggio pattern select: 0-4 the presets, 5.. the user patterns U000..U250 (model.arpUsers; the TRITON Le U000-U215). */
export function arpOptions(ctx, model = MICROX) {
  return Array.from({ length: 5 + model.arpUsers }, (_, v) => {
    if (v < 5) return [v, `${arpLabel(v, model)}${model.arpFormat === 'le' ? ':' : ''} ${tablesOf(model).ARP_PRESETS[v]}`];
    const name = named(ctx, 'arppattern', 0, v - 5);
    return [v, `${arpLabel(v, model)}${name ? ` ${name}` : ''}`];
  });
}
/** Drum kits 0-31 INT, 32-39 User (the X50: 0-15 INT, 16-39 User), 40-47 GM (FUN_0c03c018); the TRITON Le 00-15 INT,
 *  16-23 User, 24-32 GM. Names from the kit data. */
export function kitOptions(ctx, model = MICROX) {
  const user = kitCount(model);
  return Array.from({ length: user + gmKitCount(model) }, (_, v) => {
    const name = v < user ? named(ctx, 'drumkit', 0, v) : '';
    return [v, `${kitLabel(model, v)}${name ? ` ${name}` : ''}`];
  });
}
/** The names of a sample bank ('ms' multisamples, 'ds' drumsamples): bank 0 the model's ROM list, a later one its own
 *  list when the OS holds it (model.sampleBanks: the TR's EX), else null (RAM samples: no message reads their names). */
export const sampleNames = (model, which, bank = 0) => (bank ? model.sampleBanks?.[bank]?.[which] || null : which === 'ms' ? model.multisamples : model.drumsamples);
/** The banks' names, for the models that have more than the ROM (else undefined). */
export const sampleBankName = (model, bank) => model.bankIds?.find(([id]) => id === bank)?.[1] ?? `${model.board || 'Bank'} (id ${bank})`;
/** A sample bank's parameter: its byte is the bank's id (korg-microx-model.js bankIds); an id the model does not list is
 *  shown and kept. */
function bankChoice(p, model) {
  const which = /MS Bank$/.test(p.label) ? 'ms' : 'ds';
  const known = model.bankIds;
  const options = model.boardFor?.includes(which) ? [...known, ...Array.from({ length: 254 }, (_, i) => [i + 2, sampleBankName(model, i + 2)]).filter(([id]) => !known.some(([k]) => k === id))] : known;
  return {
    ...p, min: 0, max: 255, format: undefined, options, relayout: true, // the sample beside it shows the bank's list
    ...(options !== known ? { help: `${model.board}: the number is the board's own id. Choose the board once on the unit and read the sound to see it` } : {}),
    dynamic: (d) => { const v = d[p.offset]; return options.some(([id]) => id === v) ? {} : { options: [...options, [v, `${sampleBankName(model, v)}: not on the ${model.name}`]] }; },
  };
}
const listOptions = new Map();
/** [[i, name]] of a model's sample bank, with the number when `numbered`. */
export function sampleOptions(model, which, numbered = false, bank = 0) {
  const key = `${model.key}:${which}:${numbered}:${bank}`;
  if (!listOptions.has(key)) {
    const list = sampleNames(model, which, bank);
    listOptions.set(key, list.map((n, i) => [i, numbered ? `${String(i).padStart(3, '0')}: ${n}` : n]));
  }
  return listOptions.get(key);
}
/** What a sample number `v` shows as in `bank` (a parameter's dynamic part): the bank's list, or the number for a RAM
 *  bank and a sample board. */
export function sampleView(model, which, bank, v, numbered = false) {
  const names = sampleNames(model, which, bank);
  if (names) {
    const options = sampleOptions(model, which, numbered, bank);
    if (v < names.length) return { options, format: null, min: 0, max: names.length - 1 };
    return { options: [...options, [v, `[${v}] (none)`]], format: null, min: 0, max: v };
  }
  const name = sampleBankName(model, bank);
  const ms = which === 'ms';
  const max = bank === 1 ? (ms ? 999 : 3999) : 4095;
  const help = bank === 1 ? `A RAM ${ms ? 'multisample' : 'sample'} (Sampling mode or a loaded sample): the ${model.name} names it; no message reads the names` : `${name}: its names are on the board, not in the OS`;
  return { options: null, format: (x) => `${name} ${String(x).padStart(ms ? 3 : 4, '0')}`, min: 0, max, help };
}
const FX_OPTIONS = X.EFFECT_TYPES.map((n, i) => [i, n]);

// ------------------------------------------------------------------ values whose byte is a code
const readField = (d, p) => (d[p.offset] >> (p.shift || 0)) & (p.bits ? (1 << p.bits) - 1 : 255);
/** A parameter whose byte is not its value: codes[value] is the byte, as the OS's setters write it (run in an
 *  interpreter: re/korg/triton/tools/le_set41.py, rack_set41.py; re/korg/microx/tools/mx_set41.py). A byte that stands
 *  for none reads as the nearest below, as the OS's getter does. */
export function coded(p, codes) {
  return {
    ...p, codes,
    get: (d) => { const b = readField(d, p); let v = 0; codes.forEach((c, i) => { if (c <= b) v = i; }); return v; },
    set: (d, v) => writeField(d, p, codes[Math.max(0, Math.min(codes.length - 1, v))]),
  };
}
/** The byte of a combination timbre's Status INT, Off, EXT, EX2: a multi track's codes, where 2 is BTH (the same in the
 *  microX / X50, TRITON Le and TRITON-Rack OS). */
export const COMBI_STATUS = [0, 1, 3, 4];

// ------------------------------------------------------------------ building parameters from rows
const helpNoWidget = (model) => `The ${model.name} keeps this but shows no control for it; Korg's editor names it`;

/** A memmap field reader/writer for effect rows (offset from a block). */
function field(at, r) {
  const [, , off, size, shift, bits, signed] = r;
  return { offset: at + off, size, ...(bits ? { shift, bits } : {}), ...(signed ? { signed: true } : {}) };
}
function writeField(d, f, v) {
  const size = f.size || 1;
  let raw = 0;
  for (let i = 0; i < size; i++) raw = raw * 256 + d[f.offset + i];
  const bits = f.bits || size * 8;
  const mask = 2 ** bits - 1;
  const shift = f.shift || 0;
  const val = ((v % 2 ** bits) + 2 ** bits) % 2 ** bits;
  raw = raw - (Math.floor(raw / 2 ** shift) % 2 ** bits) * 2 ** shift + (val & mask) * 2 ** shift;
  for (let i = size - 1; i >= 0; i--) { d[f.offset + i] = raw % 256; raw = Math.floor(raw / 256); }
}
export { writeField };

/** Formatting and options of a row's fmt. */
function formatting(fmt, min, max, model = MICROX) {
  if (typeof fmt === 'number' && fmt >= 0) {
    const options = specOptions(fmt, min, max, model);
    return options ? { options } : { format: (v) => specText(fmt, v, min, model) };
  }
  if (fmt === 'note') return { options: NOTE_OPTIONS.slice(min, max + 1) };
  if (fmt === 'fx') return { options: FX_OPTIONS.slice(min, max + 1), relayout: true };
  return {};
}

/**
 * Parameters from rows. o: {prefix, base (added to offsets), sgAdd (added to the sysex group), section, card
 * (a prefix for the cards), mode (the 0x41 mode byte), model (MICROX or X50: labels, value texts, lists)}.
 */
export function fromRows(rows, o = {}) {
  const model = o.model || MICROX;
  return rows.map((r, i) => {
    const [label0, sec, card, off, size, shift, bits, signed, min, max, fmt, sg, si, flags] = r;
    const label = labelOf(model, label0);
    const p = {
      key: `${o.prefix}${i}`, label, section: o.section ?? sec, group: `${o.card ?? ''}${card}`,
      offset: (o.base ?? 0) + off, size, min, max, sg: sg >= 0 ? sg + (o.sgAdd ?? 0) : -1, si, mode: o.mode,
      ...(bits ? { shift, bits } : {}), ...(signed ? { signed: true } : {}),
      ...formatting(fmt, min, max, model),
    };
    if (fmt === 'cat') {
      const combi = o.object === 'combination';
      p.options = Array.from({ length: 16 }, (_, k) => [k, tablesOf(model).DEFAULT_CATEGORIES[(combi ? 16 : 0) + k]]);
      p.dynamic = (_d, ctx) => ({ options: categoryNames(ctx, combi, model).map((n, k) => [k, `${String(k).padStart(2, '0')}: ${n}`]) });
    }
    if (fmt === 'prog' || fmt === 'progm') {
      // the number byte first, then the bank (as the TRITON PCG timbres): value bank * 128 + number, as in the 41
      const multi = fmt === 'progm';
      const at = p.offset;
      p.get = (d) => ((d[at + 1] & 127) << 7) | (d[at] & 127);
      p.set = (d, v) => { d[at] = v & 127; d[at + 1] = (v >> 7) & 127; };
      p.options = programOptions(null, multi, model);
      p.dynamic = (_d, ctx) => ({ options: programOptions(ctx, multi, model) });
    }
    if (fmt === 'arp') {
      p.options = arpOptions(null, model);
      p.dynamic = (_d, ctx) => ({ options: arpOptions(ctx, model) });
    }
    if (fmt === 'ds') {
      p.max = model.drumsamples.length - 1;
      p.options = sampleOptions(model, 'ds');
      // the key's Drumsample Bank, two bytes before (the TRITON Le: ROM / RAM; the TR: and EX)
      if (model.bankIds) p.dynamic = (d) => sampleView(model, 'ds', d[p.offset - 2], ((d[p.offset] << 8) | d[p.offset + 1]) & 0xfff);
    }
    if (!p.options && !(flags & 4) && fmt !== 'ds') {
      const list = PICKED.test(label) ? Array.from({ length: max - min + 1 }, (_, k) => [min + k, p.format ? p.format(min + k) : String(min + k)]) : choicesOf(fmt, min, max, model);
      if (list) { p.options = list; delete p.format; }
    }
    if (TYPED.test(label)) p.input = 'number';
    if (flags & 1) p.help = helpNoWidget(model);
    if (flags & 2) p.hidden = true;
    if (flags & 4) p.readOnly = true;
    p.fmt = fmt;
    if (label !== label0) p.fwLabel = label0; // the row's (X50) label: the translator's key on every model
    if (model.bankIds && /^(High|Low) (MS|Drumsample) Bank$/.test(label)) return bankChoice(p, model);
    return p;
  });
}

// ------------------------------------------------------------------ effects
export const EFFECT_BLOCKS = [
  { key: 'IFX', label: 'IFX', type: 0x20, at: 0x10, slots: 24, section: 'InsertFX' },
  { key: 'MFX1', label: 'MFX1', type: 0x38, at: 0x28, slots: 24, section: 'MasterFX' },
  { key: 'MFX2', label: 'MFX2', type: 0x4c, at: 0x3c, slots: 24, section: 'MasterFX' },
  { key: 'MEQ', label: 'Master EQ', type: null, at: 0x54, slots: 9, section: 'MasterFX' },
];
/** The 0x41 sysex group of each block's parameters (program mode 3, combination mode 1, multi mode 4). */
export const EFFECT_SG = {
  program: { IFX: 0x1f, MFX1: 0x21, MFX2: 0x22, MEQ: 0x23 },
  combination: { IFX: 0x0d, MFX1: 0x0f, MFX2: 0x10, MEQ: 0x11 },
  multi: { IFX: 0x26, MFX1: 0x28, MFX2: 0x29, MEQ: 0x2a },
};
export const MEQ_TYPE = 90;
const typeOf = (d, b) => (b.type == null ? MEQ_TYPE : d[b.type]);
const rowOf = (type, k) => X.EFFECTS[type]?.[1].find((r) => r[1] === k) || null;

/** The effect type's defaults into the block (what the microX loads when a type is chosen). */
export function loadEffectDefaults(d, b, type) {
  for (const r of X.EFFECTS[type]?.[1] || []) writeField(d, field(b.at, r), r[10]);
}

const BEATS = [1 / 4, 1 / 3, 1 / 2, 2 / 3, 1, 4 / 3, 2, 4];
/** BPM delay "TimeOver?" (types 49 / 50): OVER! when a tap is longer than the delay memory (special.bpm_delay_timeover). */
function timeOver(d, b, type, k) {
  const val = (i) => { const r = rowOf(type, i); return r ? readParam(d, field(b.at, r)) : 0; };
  const bpm = val(0);
  if (bpm < 40) return '----';
  const ms = (base, times, adj = 0) => (60000 / bpm) * BEATS[val(base)] * (val(times) + 1) * (1 + val(adj) / 10000);
  if (type === 49) return [ms(2, 3), ms(5, 6), ms(8, 9)].some((t) => t > 1366) ? 'OVER!' : '----';
  const t = k === 5 ? (60000 / bpm) * BEATS[val(2)] * (val(3) + 1) * (1 + val(4) / 10000) : (60000 / bpm) * BEATS[val(6)] * (val(7) + 1) * (1 + val(8) / 10000);
  return t > 683.5 ? 'OVER!' : '----';
}

/** The parameters of an effect block: slot k is the selected type's parameter k (label, range and texts follow it). */
export function effectParams(object, b, { prefix, mode, model = MICROX }) {
  const sg = (tablesOf(model).EFFECT_SG || EFFECT_SG)[object][b.key];
  return Array.from({ length: b.slots }, (_, k) => ({
    key: `${prefix}${b.key}${k}`, label: `${b.label} parameter ${k + 1}`, section: b.section, group: `${b.label}`,
    offset: b.at, size: 16, min: -32768, max: 32767, sg, si: k, mode, fx: b.key,
    get: (d) => { const r = rowOf(typeOf(d, b), k); return r ? readParam(d, field(b.at, r)) : 0; },
    set: (d, v) => { const r = rowOf(typeOf(d, b), k); if (r) writeField(d, field(b.at, r), v); },
    dynamic: (d) => {
      const type = typeOf(d, b);
      const r = rowOf(type, k);
      if (!r || (r[11] & 2)) return { hidden: true };
      const [label0, , , , , , , min, max, fmt] = r;
      let label = label0;
      if (type === 8 && k >= 2 && k <= 8) label = X.GEQ_BANDS[readParam(d, field(b.at, rowOf(8, 0)))]?.[k - 2] || label;
      const out = { label, min, max, group: b.type == null ? b.label : `${b.label}: ${X.EFFECT_TYPES[type]}` };
      if (r[11] & 4) return { ...out, readOnly: true, options: null, format: () => timeOver(d, b, type, k) };
      if (type === 42 && k === 8) {
        const spec = X.REVERSE_TIME[readParam(d, field(b.at, rowOf(42, 0)))] ?? X.REVERSE_TIME[0];
        return { ...out, options: null, format: (v) => specText(spec, v, min, model) };
      }
      const f = formatting(fmt, min, max, model);
      return { ...out, options: f.options || null, format: f.format || String };
    },
  }));
}

/** The effect type parameter: a new type loads its defaults (as the unit does). */
export function effectTypeParam(p, b) {
  return {
    ...p, relayout: true,
    get: (d) => d[b.type],
    set: (d, v) => { if (d[b.type] === v) return; d[b.type] = v; loadEffectDefaults(d, b, v); },
  };
}

export const _test = { compile, roundEven, fixedEven, timeOver };
