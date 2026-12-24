// The Alesis QS line: QS6 (1996), QS7 and QS8 (1996), QSR (1997), QS6.1 (1997) and QS6.2: one engine, one OS family, one
// SysEx protocol. alesis-qs6.js ... alesis-qsr.js give each model's differences; alesis-qs-params.js holds every
// parameter's place and texts, alesis-qs-data.js the sounds and factory names, alesis-qs-translate.js the Head Library
// translator. Everything is taken from the units' OS and checked by running it (docs/devices/alesis-qs.md).
//
// SysEx F0 00 00 0E 0E <op> ... F7, no checksum, data packed 7 bytes into 8 (the lowest bit first):
//   01 n / 00 n  request / dump of user program n (350 bytes)     03 e / 02 e  program edit buffer: 0 program mode, 1-16 mix channel
//   07 n / 06 n  user effect n (65 bytes), the effect of program n 09 e / 08 e  effect edit buffer: 0 program mode, 1 mix mode
//   0F n / 0E n  user mix n (138 bytes); 100 the mix edit buffer   0B / 0A 00   global settings (20 bytes)
//   0C           request of everything                             0D m         program (0) or mix (1) mode
//   04 m         a mix of the older QuadraSynth format             10           one parameter: 0mmfffff 0ssppppp 0ccccddv 0vvvvvvv
// The unit answers nothing to a dump it takes, and does not send what is changed on its panel.
import { charRange } from '../generic/namefield.js';
import { fromBase64, toBase64 } from '../../core/mainlib/format.js';
import { blockChain } from './fx-blocks.js';
import * as P from './alesis-qs-params.js';
import * as DATA from './alesis-qs-data.js';
import { qsTranslator } from './alesis-qs-translate.js';
import { DEMO_PATCHES, demoKit } from './demo-sounds.js';

const { getBits, setBits, FX_AT, SOUND_AT, SOUND_BITS, DRUM_BITS, PROGRAM_SIZE, EFFECT_SIZE, DATA_SIZE, MIX_SIZE } = P;
export const GLOBAL_SIZE = 20;
const HDR = [0xf0, 0x00, 0x00, 0x0e, 0x0e];
const SOUNDS_N = 4, DRUMS_N = 10, USER = 0, MIX_EDIT = 100;
const pp2 = (v) => String(v).padStart(2, '0'), pp3 = (v) => String(v).padStart(3, '0');
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

// ---------------------------------------------------------------- the 7-into-8 packing
export function pack(d) {
  const out = [];
  for (let i = 0; i < d.length; i += 7) {
    const g = Array.from(d.slice(i, i + 7));
    let acc = 0, bits = 0;
    for (const b of g) { acc |= b << bits; bits += 8; while (bits >= 7) { out.push(acc & 0x7f); acc >>= 7; bits -= 7; } }
    if (bits) out.push(acc & 0x7f);
  }
  return out;
}
export function unpack(m) {
  const out = [];
  for (let i = 0; i < m.length; i += 8) for (let j = 0; j < 7 && i + j + 1 < m.length; j++) out.push(((m[i + j] >> j) | (m[i + j + 1] << (7 - j))) & 0xff);
  return Uint8Array.from(out);
}

// ---------------------------------------------------------------- messages
const isUnit = (raw) => raw?.[0] === 0xf0 && raw[1] === 0 && raw[2] === 0 && raw[3] === 0x0e && raw[4] === 0x0e && raw.length >= 7 && raw[raw.length - 1] === 0xf7;
const SIZES = { 0x00: 408, 0x02: 408, 0x06: 83, 0x08: 83, 0x0e: 166, 0x0a: 31, 0x04: 149 };
const body = (raw) => unpack(raw.slice(7, -1));
export const msg = {
  request: (op, n = null) => [...HDR, op, ...(n === null ? [] : [n]), 0xf7],
  dump: (op, n, d) => [...HDR, op, n, ...pack(d), 0xf7],
  mode: (m) => [...HDR, 0x0d, m, 0xf7],
  /** One parameter: mode 0 global, 1 mix, 2 program, 3 effect; value -99..127 as the display counts it. */
  edit: (mode, [f, p, pot], v, sound = 0, channel = 0) => [...HDR, 0x10, (mode << 5) | f, (sound << 5) | p, (channel << 3) | (pot << 1) | ((v >> 7) & 1), v & 0x7f, 0xf7],
};
const programOf = (d) => d.subarray(0, PROGRAM_SIZE);
const effectOf = (d) => d.subarray(PROGRAM_SIZE, DATA_SIZE);
const join = (p, e) => { const d = new Uint8Array(DATA_SIZE); d.set(p.subarray(0, PROGRAM_SIZE)); d.set(e.subarray(0, EFFECT_SIZE), PROGRAM_SIZE); return d; };

// ---------------------------------------------------------------- names: ten characters of seven bits, counted from the space
export const getName = (d, at) => { let t = ''; for (let i = 0; i < 10; i++) t += String.fromCharCode(32 + getBits(d, at + 7 * i, 7)); return t; };
export const setName = (d, at, text) => { const t = String(text).padEnd(10); for (let i = 0; i < 10; i++) { const c = t.charCodeAt(i) - 32; setBits(d, at + 7 * i, 7, c >= 0 && c < 96 ? c : 0); } return d; };

// ---------------------------------------------------------------- a new sound, drum, program, mix (the OS's own defaults)
const SOUND_INIT = { vol: 99, pan: 3, bend: 2, 'p.lfo': 99, keymode: 1, 'f.track': 1, 'f.env': 99, hi: 127, overlap: 20, 'plfo.speed': 47, 'flfo.speed': 47, 'alfo.speed': 47, 'plfo.wheel': 20 };
for (const e of ['penv', 'fenv', 'aenv']) Object.assign(SOUND_INIT, { [`${e}.decay`]: 50, [`${e}.sustain`]: 99, [`${e}.release`]: 10, [`${e}.susdecay`]: 99, [`${e}.pedal`]: 1, [`${e}.level`]: 99 });
for (let i = 0; i < 11; i++) SOUND_INIT[`tg.p${i}`] = 10 * i;
const DRUM_INIT = { vol: 31, pan: 3, note: 60, decay: 80 };
const MIX_INIT = { on: 1, vol: 99, pan: 7, out: 3, fxlevel: 100, fxbus: 4, hi: 127, midiin: 1, group: 1, wheels: 1, touch: 1, pedal: 1, ctrl: 1 };
const store = (d, at, bits, spec, shown) => setBits(d, at, bits, (shown + (spec.zero || 0)) & (2 ** bits - 1));
const soundAt = (s) => SOUND_AT + SOUND_BITS * s;
const drumAt = (s, k) => soundAt(s) + 8 + DRUM_BITS * k; // after the byte with the type
const TYPE = 0, ENABLE_KEY = P.at(94, 3) - SOUND_AT, ENABLE_DRUM = P.at(91, 0) - SOUND_AT;
export const isDrums = (d, s) => getBits(d, soundAt(s) + TYPE, 1) === 1;
export const isOn = (d, s) => getBits(d, soundAt(s) + (isDrums(d, s) ? ENABLE_DRUM : ENABLE_KEY), 1) === 1;
export function initSound(d, s, drums, on) {
  const a = soundAt(s);
  d.fill(0, a >> 3, (a >> 3) + 85);
  setBits(d, a + TYPE, 1, drums ? 1 : 0);
  if (drums) for (let k = 0; k < DRUMS_N; k++) for (const [key, , at, bits, spec] of P.DRUM_ROWS) store(d, drumAt(s, k) + at, bits, spec, DRUM_INIT[key] ?? 0);
  else for (const [key, , , at, bits, spec] of P.SOUND_ROWS) store(d, a + at, bits, spec, SOUND_INIT[key] ?? 0);
  setBits(d, a + (drums ? ENABLE_DRUM : ENABLE_KEY), 1, on ? 1 : 0);
  return d;
}
const hexBytes = (t) => Uint8Array.from(t.match(/../g), (x) => parseInt(x, 16));
/** Which sound list a program counts in: 0 the QuadraSynth's, 1 the QS6's, 2 the other models'. A unit that takes a program of another list changes its sounds. */
const LIST = { at: P.at(9, 6), bits: 2 }, LIST_OF = { QS6: 1, QS8: 2 };
export function initProgram(list = LIST_OF.QS8) {
  const d = new Uint8Array(DATA_SIZE);
  setBits(d, LIST.at, LIST.bits, list);
  setName(d, P.PROG_NAME_AT, 'Init');
  for (let s = 0; s < SOUNDS_N; s++) initSound(d, s, false, s === 0);
  setBits(d, soundAt(0) + SOUND_NO.at, SOUND_NO.bits, 1);
  d.set(hexBytes(DATA.FX_DEFAULTS[0]), PROGRAM_SIZE);
  return d;
}
export function initMix(L = P) {
  const d = new Uint8Array(L.MIX_SIZE);
  setBits(d, L.LINK_AT ?? 0, 1, 1); // Effect program change on, from channel 1
  setName(d, L.MIX_NAME_AT, 'Init Mix');
  for (let c = 0; c < 16; c++) {
    const a = L.MIX_CH_AT + L.MIX_CH_BITS * c;
    setBits(d, a + PROG_AT, 7, c); setBits(d, a + BANK_AT, L.BANK_BITS ?? 4, 1);
    for (const [key, , , at, bits, spec] of L.MIX_ROWS) store(d, a + at, bits, spec, MIX_INIT[key] ?? 0);
  }
  return d;
}
const PROG_AT = 0, BANK_AT = 7;
const GROUP = { at: 1, bits: 6 }, SOUND_NO = { at: 7, bits: 7 }; // of a keyboard sound, from the sound's first bit
const DRUM_GROUP = { at: 0, bits: 4 }, DRUM_NO = { at: 4, bits: 7 };

/** The effect's signal path, for the gallery (the block diagrams of the owner's manual). */
const FX_CHAINS = [
  [{ label: 'PITCH', sub: 'sends 1-3' }, { label: 'DELAY', sub: 'sends 1-4' }, { label: 'REVERB', sub: 'all sends' }],
  [{ label: 'DELAY', sub: 'send 1' }, { label: 'CHORUS', sub: 'send 1' }, { label: 'REVERB 1', sub: 'sends 1, 2' }, { label: 'CHORUS', sub: 'send 3' }, { label: 'REVERB 2', sub: 'sends 3, 4' }],
  [{ label: 'LEZLIE', sub: 'send 1' }, { label: 'PITCH', sub: 'send 2' }, { label: 'RESONATOR', sub: 'send 3' }, { label: 'DELAY', sub: 'sends 1-4' }, { label: 'REVERB', sub: 'all sends' }],
  [{ label: 'PITCH', sub: 'sends 1, 2' }, { label: 'DELAY', sub: 'sends 1, 2' }, { label: 'REVERB', sub: 'sends 1, 2' }, { label: 'EQ', sub: 'main outputs' }],
  [{ label: 'OVERDRIVE', sub: 'send 1' }, { label: 'PITCH' }, { label: 'DELAY' }, { label: 'REVERB' }, { label: 'LEZLIE' }, { label: 'EQ', sub: 'main outputs' }],
];

const QS_BANKS = [[0, 'User'], [1, 'Preset 1'], [2, 'Preset 2'], [3, 'Preset 3'], [4, 'GenMIDI']];
const NAME_HELP = 'Ten characters: letters, digits, spaces and signs';
const NAME_CHARS = charRange(32, 126);

/**
 * o: { id, name, keyboard (bool), io (the display's list, none: no serial port), set ('QS8' | 'QS6': the sound list), names ({programs, mixes} differences), clock,
 *      reset, aux (false: no aux outputs), long (the display's longer words), later (the later table for a QS6's sounds), cards: { groups, drums } (texts of the card's sound groups), coverage, unitSetup, version }
 */
export function qsDefinition(o) {
  const L = { ...P, ...o.layout }, DD = { ...DATA, ...o.data }; // the older units have their own mix, ranges and names
  const old = !!o.old, MIX_DUMP = old ? 0x04 : 0x0e, MIX_REQ = old ? 0x05 : 0x0f, MIX_BYTES = L.MIX_SIZE;
  const sizes = old ? { ...SIZES, 0x0a: 28, 0x0e: 0 } : SIZES;
  const isDump = (raw, op, n = null) => isUnit(raw) && raw[5] === op && raw.length === sizes[op] && (n === null || raw[6] === n);
  const isAnyDump = (raw) => isUnit(raw) && sizes[raw[5]] === raw.length;
  const newMix = () => initMix(L), fxDefault = (c) => hexBytes(DD.FX_DEFAULTS[c]);
  const DRUM_PICK = old ? [1, 0, 3] : [0, 0, 3]; // which drum the next edits are for
  const BANK_BITS = L.BANK_BITS ?? 4, LINK_AT = L.LINK_AT ?? 0, FXCH_AT = L.FXCH_AT ?? 1;
  const { groups, drumGroups, sounds, drums } = DD[`SOUNDS_${o.set}`];
  const BANKS = o.banks ?? QS_BANKS, LIST_NO = LIST_OF[o.set] ?? 0, PRG_SELECT = [0, old ? 4 : 5, 0];
  const withDiffs = (list, diffs) => { const out = list.map((l) => l.slice()); for (const [b, n, t] of diffs || []) out[b][n] = t; return out; };
  const PROGRAM_NAMES = withDiffs(DD[`PROGRAMS_${o.set}`], o.names?.programs);
  const MIX_NAMES = withDiffs(DD[`MIXES_${o.set}`], o.names?.mixes);

  // ---------------------------------------------------------------- the lists of sounds
  const split = (l) => Object.fromEntries(Object.entries(l).map(([g, t]) => [g, t.split(',')]));
  const KEY_SOUNDS = split(sounds), DRUM_SOUNDS = split(drums);
  const GROUPS = [...groups.map((t, i) => [i, t]), ...o.cards.groups.map((t, i) => [16 + i, t]), ...(o.moreGroups ?? [[24, 'Rhythm']])];
  const DRUM_GROUPS = [...drumGroups.map((t, i) => [i, t]), ...o.cards.drums.map((t, i) => [7 + i, t]), ...(o.moreDrums ?? [[13, 'Rhythm']])];
  const numbered = Array.from({ length: 128 }, (_, i) => [i, i ? `Sound ${i}` : 'Off']); // a card's sounds: their names are on the card
  const memo = new Map();
  const soundList = (g, drum) => {
    const k = `${drum ? 'd' : 'k'}${g}`;
    if (!memo.has(k)) { const l = (drum ? DRUM_SOUNDS : KEY_SOUNDS)[g]; memo.set(k, l ? l.map((t, i) => [i, t]) : numbered); }
    return memo.get(k);
  };

  // ---------------------------------------------------------------- where an edit goes: program mode or a mix channel
  const unit = { part: 0 }; // 0 program mode, 1-16 the program of that mix channel
  // The unit takes program and effect edits for the mode it is in. The mode goes first when it is not known to be right:
  // after two seconds without an edit it may have been changed on the panel. It is sent again for a short while, as a
  // queued edit may be replaced by a newer one.
  const last = { mode: null, at: -Infinity, since: -Infinity };
  function inMode(mode, messages) {
    const now = Date.now();
    if (last.mode !== mode || now - last.at > 2000) last.since = now;
    last.mode = mode; last.at = now;
    return now - last.since < 400 ? [msg.mode(mode), ...messages] : messages.length === 1 ? messages[0] : messages;
  }
  const partMode = () => (unit.part ? 1 : 0);
  const edit = (mode, op, v, s = 0) => msg.edit(mode, op, v, s, mode === 2 && unit.part ? unit.part - 1 : 0);
  const sendProgram = (d) => msg.dump(0x02, unit.part, programOf(d));
  const sendEffect = (d) => msg.dump(0x08, partMode(), effectOf(d));
  const wholeProgram = (d) => inMode(partMode(), [sendProgram(d)]);
  const wholeEffect = (d) => inMode(partMode(), [sendEffect(d)]);

  /** A parameter of the given bits; the value is the one the display shows (or its number in a list). */
  const bitParam = (at, bits, spec) => {
    const { zero = 0, signed, options, ...rest } = spec;
    return {
      ...rest, ...(options ? { options } : {}), offset: at >> 3,
      get: (d) => { const v = getBits(d, at, bits); return signed && v >= 2 ** (bits - 1) ? v - 2 ** bits : v - zero; },
      set: (d, v) => setBits(d, at, bits, (v + zero) & (2 ** bits - 1)),
    };
  };
  // values a program may hold though the lists end before them
  const listed = (options) => (v) => (options.some(([x]) => x === v) ? options : [...options, [v, `${v}`]]);

  // the units with the QuadraSynth's list change nothing themselves: the later units' tables, read backwards
  const back = {};
  function reversed(list) {
    const later = DD[`SOUNDS_${list === 1 ? 'QS6' : 'QS8'}`], table = DD.CONVERT[list === 1 ? 'QS6' : 'QS8'][0];
    if (!back[list]) back[list] = Object.fromEntries([['key', later.sounds, KEY_SOUNDS], ['drum', later.drums, DRUM_SOUNDS]].map(([kind, theirs, ours]) => {
      const from = new Map(), group = {}, known = (g, n) => n && ours[g]?.[n];
      for (const [g, t] of Object.entries(table[kind])) { const l = fromBase64(t); for (let n = 1; 2 * n < l.length; n++) if (known(g, n)) { const k = l[2 * n] * 128 + l[2 * n + 1]; if (!from.has(k)) from.set(k, [Number(g), n]); group[l[2 * n]] ??= [Number(g), n]; } }
      const named = new Map(Object.entries(ours).flatMap(([g, l]) => l.map((t, n) => [t.toLowerCase(), [Number(g), n]])));
      return [kind, Object.fromEntries(Object.entries(theirs).map(([g, t]) => [g, toBase64(Uint8Array.from(t.split(',').flatMap((x, n) => (n ? named.get(x.toLowerCase()) ?? from.get(g * 128 + n) ?? group[g] ?? [0, 1] : [0, 0]))))]))];
    }));
    return back[list];
  }
  const convertOf = (list) => { const t = DD.CONVERT[o.set]?.[list] ?? (LIST_NO === 0 && list ? reversed(list) : undefined); return t && o.later && list === 1 ? { ...t, key: { ...t.key, ...DD.CONVERT_LATER } } : t; };
  /** The program with its sounds in this model's list, changed as the unit changes them when it takes the program. */
  function ownList(d) {
    const table = convertOf(getBits(d, LIST.at, LIST.bits));
    if (!table) return d;
    const r = Uint8Array.from(d), move = (a, g, n, lists) => { const l = fromBase64(lists[getBits(r, a + g.at, g.bits)] || ''), i = 2 * getBits(r, a + n.at, n.bits); if (i < l.length) { setBits(r, a + g.at, g.bits, l[i]); setBits(r, a + n.at, n.bits, l[i + 1]); } };
    for (let s = 0; s < SOUNDS_N; s++) if (isDrums(r, s)) for (let k = 0; k < DRUMS_N; k++) move(drumAt(s, k), DRUM_GROUP, DRUM_NO, table.drum); else move(soundAt(s), GROUP, SOUND_NO, table.key);
    setBits(r, LIST.at, LIST.bits, LIST_NO);
    return r;
  }
  const newProgram = () => initProgram(LIST_NO);

  /** The model's own words for a value: outputs without aux sockets, effect destinations in the shorter display. */
  const worded = (k, spec) => (k === 'out' && o.aux === false && spec.options ? { ...spec, options: [...L.OUTPUTS_ON, ...spec.options.slice(L.OUTPUTS.length)] }
    : /^mod\d\.dst$/.test(k) && o.long ? { ...spec, options: L.longWords(spec.options) } : spec);

  // ---------------------------------------------------------------- a program's four sounds
  const soundParams = (s) => {
    const a = soundAt(s), section = `s${s + 1}`, base = { section }, key = (k) => `${section}.${k}`;
    const keyOnly = (d) => ({ hidden: isDrums(d, s) }), drumOnly = (d) => ({ hidden: !isDrums(d, s) });
    const name = (g) => (/Modulation/.test(g) ? `Sound ${s + 1} modulation` : g);
    const out = [
      { ...base, key: key('on'), label: 'On', group: 'Sound', offset: a >> 3, options: L.OFF_ON, control: 'switch',
        get: (d) => (isOn(d, s) ? 1 : 0), set: (d, v) => setBits(d, a + (isDrums(d, s) ? ENABLE_DRUM : ENABLE_KEY), 1, v), send: (_v, _c, d) => wholeProgram(d), sendKey: 'program' },
      { ...base, key: key('type'), label: 'Type', group: 'Sound', offset: a >> 3, options: [[0, 'KYBD'], [1, 'DRUM']], relayout: true,
        help: 'KYBD: one sound over the keys. DRUM: ten drums, each on its own notes. A change starts the sound anew',
        get: (d) => getBits(d, a, 1), set: (d, v) => { if (v !== getBits(d, a, 1)) initSound(d, s, v === 1, isOn(d, s)); }, send: (_v, _c, d) => wholeProgram(d), sendKey: 'program' },
      { ...base, key: key('group'), label: 'Group', group: 'Sound', offset: a >> 3, options: GROUPS, relayout: true, dynamic: keyOnly,
        get: (d) => getBits(d, a + GROUP.at, GROUP.bits), set: (d, v) => { const old = getBits(d, a + GROUP.at, GROUP.bits); setBits(d, a + GROUP.at, GROUP.bits, v); if (old !== v) setBits(d, a + SOUND_NO.at, SOUND_NO.bits, KEY_SOUNDS[v] ? 1 : 0); },
        // the unit changes the sound with the group: the sound follows
        send: (v, _c, d) => inMode(partMode(), [edit(2, [0, 0, 0], v, s), edit(2, [0, 0, 2], getBits(d, a + SOUND_NO.at, SOUND_NO.bits), s)]), sendKey: key('sound') },
      { ...base, key: key('sound'), label: 'Sound', group: 'Sound', offset: a >> 3, options: numbered,
        dynamic: (d) => ({ hidden: isDrums(d, s), options: listed(soundList(getBits(d, a + GROUP.at, GROUP.bits), false))(getBits(d, a + SOUND_NO.at, SOUND_NO.bits)) }),
        ...bitParam(a + SOUND_NO.at, SOUND_NO.bits, {}), send: (v) => inMode(partMode(), [edit(2, [0, 0, 2], v, s)]) },
    ];
    for (const [k, label, group, at, bits, spec, op] of L.SOUND_ROWS) out.push({ ...base, key: key(k), label, group: name(group), dynamic: keyOnly, ...bitParam(a + at, bits, worded(k, spec)), send: (v) => inMode(partMode(), [edit(2, op, v, s)]) });
    for (let n = 0; n < DRUMS_N; n++) {
      const da = drumAt(s, n), dk = (k) => key(`d${n + 1}.${k}`);
      // a drum is chosen first, then edited; the program holds which one was chosen last
      const drumEdit = (d, ...e) => { d[(a >> 3) + 82] = n; return inMode(partMode(), [edit(2, DRUM_PICK, n, s), ...e.map(([op, v]) => edit(2, op, v, s))]); };
      const dbase = { ...base, group: `Sound ${s + 1} drums`, dynamic: drumOnly };
      out.push(
        { ...dbase, key: dk('group'), label: 'Group', offset: da >> 3, options: DRUM_GROUPS, relayout: true,
          get: (d) => getBits(d, da + DRUM_GROUP.at, DRUM_GROUP.bits), set: (d, v) => { const old = getBits(d, da + DRUM_GROUP.at, DRUM_GROUP.bits); setBits(d, da + DRUM_GROUP.at, DRUM_GROUP.bits, v); if (old !== v) setBits(d, da + DRUM_NO.at, DRUM_NO.bits, DRUM_SOUNDS[v] ? 1 : 0); },
          send: (v, _c, d) => drumEdit(d, [[0, 0, 0], v], [[0, 0, 2], getBits(d, da + DRUM_NO.at, DRUM_NO.bits)]), sendKey: dk('sound') },
        { ...dbase, key: dk('sound'), label: 'Sound', offset: da >> 3, options: numbered,
          dynamic: (d) => ({ hidden: !isDrums(d, s), options: listed(soundList(getBits(d, da + DRUM_GROUP.at, DRUM_GROUP.bits), true))(getBits(d, da + DRUM_NO.at, DRUM_NO.bits)) }),
          ...bitParam(da + DRUM_NO.at, DRUM_NO.bits, {}), send: (v, _c, d) => drumEdit(d, [[0, 0, 2], v]) },
        ...L.DRUM_ROWS.map(([k, label, at, bits, spec, op]) => ({ ...dbase, group: DRUM_CARD_2.includes(k) ? `Sound ${s + 1} drums: effect and velocity` : dbase.group, key: dk(k), label, ...bitParam(da + at, bits, worded(k, spec)), send: (v, _c, d) => drumEdit(d, [op, v]) })),
      );
    }
    return out;
  };

  // ---------------------------------------------------------------- the effect
  const configOf = (d) => getBits(d, FX_AT + L.CONFIG_AT, 3);
  const fxParams = [
    { key: 'fx.config', label: 'Configuration', section: 'fx', group: 'Configuration', offset: PROGRAM_SIZE + 8, options: L.CONFIGS, relayout: true,
      help: 'Which effects the four sends have. A change starts the effect anew, as on the unit',
      get: configOf, set: (d, v) => { if (v !== configOf(d) && DD.FX_DEFAULTS[v]) d.set(fxDefault(v), PROGRAM_SIZE); }, send: (_v, _c, d) => wholeEffect(d), sendKey: 'effect' },
    ...L.FX_ROWS.flatMap((rows, c) => rows.map((r) => ({
      key: `c${c}.${r.key}`, label: r.label, section: 'fx', group: r.group, ...bitParam(FX_AT + r.bit, r.bits, worded(r.key, r.spec)),
      dynamic: (d) => ({ hidden: configOf(d) !== c || (r.when ? !r.when(d) : false) }),
      ...(r.type ? { relayout: true } : {}),
      // a type changes other values with it on the unit, and some values have no page there: the whole effect goes
      ...(r.op && !r.type && !o.wholeFx ? { send: (v) => inMode(partMode(), [msg.edit(3, r.op.slice(1), v, r.op[0])]) } : { send: (_v, _ctx, d) => wholeEffect(d), sendKey: 'effect' }),
    }))),
  ];
  const PROGRAM_PARAMS = [0, 1, 2, 3].flatMap(soundParams).concat(fxParams);
  const SOUND_GROUPS = ['Sound', 'Level', 'Pitch', 'Filter', 'Amp and range'];
  const TAIL_GROUPS = ['Pitch LFO', 'Filter LFO', 'Amp LFO', 'Pitch envelope', 'Filter envelope', 'Amp envelope', 'Track generator'];
  const MOD_KEYS = ['src', 'dst', 'level', 'gate'];
  const DRUM_CARD_1 = ['group', 'sound', ...L.DRUM_ROWS.map(([k]) => k).filter((k) => !DRUM_CARD_2.includes(k))];
  const drumRows = (s, keys) => Array.from({ length: DRUMS_N }, (_, n) => ({ label: `Drum ${n + 1}`, keys: keys.map((k) => `s${s}.d${n + 1}.${k}`) }));
  const fxGroups = [...new Set(['Overdrive', 'Pitch effect', 'Delay', ...fxParams.map((p) => p.group)])].filter((g) => !SOUND_GROUPS.includes(g) && !TAIL_GROUPS.includes(g) && g !== 'Configuration');
  const PROGRAM_LAYOUT = [
    { group: 'Configuration' },
    ...SOUND_GROUPS.map((group) => ({ group })),
    ...[1, 2, 3, 4].flatMap((s) => [
      { group: `Sound ${s} modulation`, wide: true, rows: Array.from({ length: 6 }, (_, i) => ({ label: `Mod ${i + 1}`, keys: MOD_KEYS.map((k) => `s${s}.m${i + 1}.${k}`) })) },
      { group: `Sound ${s} drums`, wide: true, rows: drumRows(s, DRUM_CARD_1) },
      { group: `Sound ${s} drums: effect and velocity`, wide: true, rows: drumRows(s, DRUM_CARD_2) },
    ]),
    ...TAIL_GROUPS.map((group) => ({ group })), ...fxGroups.map((group) => ({ group })),
  ];

  // ---------------------------------------------------------------- the mix
  const programText = (ctx, bank, n) => (bank === USER ? ctx?.names?.program?.get?.(`0:${n}`) : PROGRAM_NAMES[bank - 1]?.[n]) || '';
  const bankText = (b) => BANKS.find(([v]) => v === b)?.[1] ?? `Card bank ${b - 4}`;
  const PROGRAM_CHOICES = BANKS.flatMap(([b, t]) => Array.from({ length: 128 }, (_, n) => [b * 128 + n, `${t} ${pp3(n)}${b ? ` ${PROGRAM_NAMES[b - 1][n]}` : ''}`]));
  const programChoices = (ctx, now) => {
    const l = PROGRAM_CHOICES.map(([v, t]) => (v < 128 ? [v, `${t} ${programText(ctx, 0, v)}`.trimEnd()] : [v, t]));
    if (now >= BANKS.length * 128) l.push([now, `${bankText(now >> 7)} ${pp3(now & 127)}`]);
    return l;
  };
  const mixEdit = (op, v, c = 0) => inMode(1, [msg.edit(1, op, v, 0, c)]);
  // the same switch: a keyboard's own keys, or the group channel of a rack unit
  const MIX_ROWS = L.MIX_ROWS.map((x) => (x[0] === 'group' && o.keyboard ? [x[0], 'Keyboard', ...x.slice(2, 5), { ...x[5], help: 'The unit\'s own keys play it' }, x[6]] : x));
  const chParams = (c) => {
    const a = L.MIX_CH_AT + L.MIX_CH_BITS * c, section = `ch${c + 1}`;
    const get = (d) => getBits(d, a + BANK_AT, BANK_BITS) * 128 + getBits(d, a + PROG_AT, 7);
    return [
      { key: `${section}.program`, label: 'Program', section, group: 'Program', offset: a >> 3, options: PROGRAM_CHOICES, dynamic: (d, ctx) => ({ options: programChoices(ctx, get(d)) }),
        get, set: (d, v) => { setBits(d, a + BANK_AT, BANK_BITS, v >> 7); setBits(d, a + PROG_AT, 7, v & 127); },
        send: (v) => inMode(1, old ? [msg.edit(1, [0, 0, 2], v >> 7, 0, c), msg.edit(1, [0, 0, 0], v & 127, 0, c)] : [msg.edit(1, [0, 0, 0], v >> 7, 0, c), msg.edit(1, [0, 0, 1], v & 127, 0, c)]) },
      ...MIX_ROWS.map(([k, label, group, at, bits, spec, op]) => ({ key: `${section}.${k}`, label, section, group, ...bitParam(a + at, bits, worded(k, spec)), ...(k === 'on' ? { control: 'switch' } : {}), send: (v) => mixEdit(op, v, c) })),
    ];
  };
  const MIX_PARAMS = [
    ...(old ? [
      { key: 'fxno', label: 'Effect', section: 'common', group: 'Effect', ...bitParam(0, 8, { options: [0, 1].flatMap((b) => Array.from({ length: 128 }, (_, n) => [b * 128 + n, `${b ? 'Preset' : 'User'} ${pp3(n)}`])), help: 'Used while Program link is OFF' }), send: (v) => inMode(1, [msg.edit(1, [5, 0, 1], v >> 7), msg.edit(1, [5, 0, 0], v & 127)]) },
      { key: 'fxpc', label: 'Program link', section: 'common', group: 'Effect', ...bitParam(8, 1, { options: L.OFF_ON, help: 'The mix uses the effect of the program on the effect channel' }), send: (v) => mixEdit([5, 0, 2], v) },
    ] : [{ key: 'fxpc', label: 'Program change', section: 'common', group: 'Effect', ...bitParam(0, 1, { options: L.OFF_ON, help: 'A program change on the effect channel also brings its effect' }), send: (v) => mixEdit([5, 0, 1], v) }]),
    { key: 'fxch', label: 'Channel', section: 'common', group: 'Effect', ...bitParam(FXCH_AT, 4, { options: Array.from({ length: 16 }, (_, i) => [i, pp2(i + 1)]), help: 'The mix uses the effect of the program on this channel' }), send: (v) => mixEdit([5, 0, 3], v) },
    ...Array.from({ length: 16 }, (_, c) => chParams(c)).flat(),
  ];

  // ---------------------------------------------------------------- global settings
  const gl = o.global; // the display's own words
  const PEDAL = (pot) => [0, old ? 3 : 4, pot], MIX_GROUP = o.early ? [0, 1, 2] : [0, 6, 0]; // early: the units before the QS line
  const cc = (key, label, group, at, op) => ({ key, label, group, offset: at, options: Array.from({ length: 121 }, (_, v) => [v, pp3(v)]), control: 'cc', min: 0, max: 120, send: (v) => msg.edit(0, op, v) });
  const s8 = (offset, min, max) => ({ offset, signed: true, min, max });
  const globalSend = (_v, ctx, d) => (ctx?.loaded && !ctx.loaded.has?.('global') ? null : msg.dump(0x0a, 0, d));
  const needsRead = (_d, _v, ctx) => (ctx?.loaded && !ctx.loaded.has?.('global') ? 'Not sent: use Get from device first. This setting goes with all the others.' : null);
  const GLOBAL_PARAMS = [
    { key: 'pitch', label: 'Master pitch', group: 'Tuning', ...s8(1, -12, 12), send: (v) => msg.edit(0, [0, 0, 2], v) },
    { key: 'tune', label: 'Master tune', group: 'Tuning', ...s8(2, -99, 99), send: (v) => msg.edit(0, [0, 0, 3], v) },
    ...(o.keyboard ? [
      { key: 'scaling', label: 'Scaling', group: 'Keyboard', offset: 3, min: 0, max: 99, help: 'How strongly the keys\' velocity works', send: (v) => msg.edit(0, [0, 1, 0], v) },
      { key: 'curve', label: 'Curve', group: 'Keyboard', offset: 4, options: [[0, 'WEIGHT'], [1, 'PLASTC'], [2, 'MAXMUM']], send: (v) => msg.edit(0, [0, 1, 1], v) },
      { key: 'transpose', label: 'Transpose', group: 'Keyboard', ...s8(5, -12, 12), send: (v) => msg.edit(0, [0, 1, 2], v) },
      { key: 'mode', label: 'Mode', group: 'Keyboard', offset: 6, options: [gl.normal, gl.solo, ...Array.from({ length: 16 }, (_, i) => `${gl.out}${pp2(i + 1)}`)].map((t, i) => [i, t]),
        help: `${gl.normal}: the keys play the program or the whole mix. ${gl.solo}: the selected mix channel only. ${gl.out}: they only send, on that channel`, send: (v) => msg.edit(0, [0, 1, 3], v) },
    ] : []),
    cc('ctrlA', 'Controller A', 'Controllers', 7, [0, 2, 0]), cc('ctrlB', 'Controller B', 'Controllers', 8, [0, 2, 1]),
    cc('ctrlC', 'Controller C', 'Controllers', 9, [0, 2, 2]), cc('ctrlD', 'Controller D', 'Controllers', 10, [0, 2, 3]),
    cc('ped1', 'Pedal 1', 'Controllers', 11, PEDAL(0)), cc('ped2', 'Pedal 2', 'Controllers', 12, PEDAL(2)),
    ...(o.reset ? [{ key: 'reset', label: 'Reset A-D', group: 'Controllers', offset: 18, options: L.OFF_ON, help: 'A new program puts the controllers back to zero', send: (v) => msg.edit(0, [0, 3, 1], v) }] : []),
    ...(o.keyboard && !old ? [{ key: 'admode', label: 'A-D mode', group: 'Controllers', offset: 19, options: [[0, 'LOCAL'], [1, 'MIDI'], [2, 'BOTH']], help: 'Where the unit\'s own controllers go: its sounds, MIDI Out or both', send: (v) => msg.edit(0, [0, 3, 3], v) }] : []),
    ...(old ? [] : [{ key: 'gm', label: 'General MIDI', group: 'MIDI', offset: 17, options: L.OFF_ON, help: 'ON puts the unit in its General MIDI mix', send: (v) => msg.edit(0, [0, 0, 1], v) }]),
    { key: 'prgsel', label: 'Program select', group: 'MIDI', offset: 13, options: [[0, 'OFF'], [1, 'ON'], ...Array.from({ length: 16 }, (_, i) => [i + 2, `CH ${pp2(i + 1)}`])],
      help: 'ON: program changes select programs. CH: on that channel they select mixes', send: (v) => msg.edit(0, PRG_SELECT, v) },
    ...(o.keyboard ? [] : [{ key: 'mixgroup', label: 'Mix group channel', group: 'MIDI', offset: 16, options: [[0, 'OFF'], ...Array.from({ length: 16 }, (_, i) => [i + 1, pp2(i + 1)])], help: 'Notes on this channel play every mix channel whose Group is ON', send: (v) => msg.edit(0, MIX_GROUP, v) }]),
    ...(o.early ? [
      { key: 'knobs', label: 'Edit mode', group: 'MIDI', offset: 14, options: [[0, 'IMMEDIATE'], [1, 'PASS-THRU']], help: 'How the unit\'s knobs take over a value: at once, or after passing it', send: (v) => msg.edit(0, [0, old ? 4 : 5, 2], v) },
      { key: 'clock', label: '48 kHz In', group: 'Connections', offset: 15, options: L.OFF_ON, help: 'ON: the clock comes from the 48 kHz In socket. Without a clock there the unit is out of tune or silent', send: (v) => msg.edit(0, [0, old ? 5 : 6, 0], v) },
    ] : []),
    ...(o.early ? [] : [{ key: 'midiout', label: 'MIDI Out', group: 'Connections', offset: o.keyboard ? 16 : 19, options: [[0, 'OUT'], [1, 'THRU']], readOnly: true, help: 'Set on the unit. With THRU it does not answer the editor' }]),
    ...(o.io ? [{ key: 'io', label: 'I/O', group: 'Connections', offset: 0, options: o.io.map((t, i) => [i, t]), readOnly: true, help: 'Set on the unit: the MIDI sockets or the computer (serial) port' }] : []),
    ...(o.clock ? [{ key: 'clock', label: 'Clock', group: 'Connections', offset: 15, options: [[0, 'Int48kHz'], [1, 'Int44.1k'], [2, 'Ext48kHz'], [3, 'Ext44.1k']], help: 'Ext: from the 48 kHz In socket. Without a clock there the unit is out of tune or silent', send: globalSend, after: needsRead, sendKey: 'global' }] : []),
  ];
  const initGlobal = () => Uint8Array.from(o.globalInit ?? [0, 0, 0, 65, 0, 0, 0, 12, 13, 91, 93, 7, 4, 1, 0, 0, o.keyboard ? 0 : 1, 0, 1, o.keyboard ? 2 : 0]);

  // ---------------------------------------------------------------- reading and choosing
  const read = (api, op, n, answer) => api.request(msg.request(op, n), (raw) => isDump(raw, answer, n), body);
  // the older units: a program names its effect (byte 0: number, preset or user); the later ones keep both under one number
  const effectNo = (p) => p[0] & 127, presetFx = (p) => (old && p[0] >> 7 ? o.effects.tables().slice(effectNo(p) * EFFECT_SIZE, (effectNo(p) + 1) * EFFECT_SIZE) : null);
  const readUser = async (api, n) => { const p = await read(api, 0x01, n, 0x00); return join(p, presetFx(p) ?? await read(api, 0x07, old ? effectNo(p) : n, 0x06)); };
  const storeProgram = (n, d) => { const p = Uint8Array.from(programOf(d)); if (old) p[0] = n; return [msg.dump(0x00, n, p), msg.dump(0x06, n, effectOf(d))]; };
  const readProgram = async (api, e) => join(await read(api, 0x03, e, 0x02), await read(api, 0x09, e ? 1 : 0, 0x08));
  const readGlobal = (api) => api.request(msg.request(0x0b), (raw) => isDump(raw, 0x0a), body);
  /** Bank and number, as program changes. */
  const choose = (channel, bank, n) => [[0xb0 | channel, 0, bank], [0xc0 | channel, n]];
  async function selectProgram(api, bank, n) {
    unit.part = 0; last.mode = 0; last.at = Date.now();
    api.send([msg.mode(0), ...choose(api.ctx?.channel ?? 0, bank, n)]);
    await wait(500); // the unit loads it in 200 to 300 ms
  }
  const selected = async (api, bank, n) => {
    const d = await selectProgram(api, bank, n).then(() => readProgram(api, 0));
    const want = PROGRAM_NAMES[bank - 1]?.[n];
    if (want && getName(d, L.PROG_NAME_AT).trimEnd() !== want) throw new Error(`The ${o.name} did not load ${bankText(bank)} ${pp3(n)}: check that its MIDI Program Select is not OFF and that the editor's channel is the unit's`);
    return d;
  };
  /** A preset mix comes by program change on the channel that Program select names: set for the moment, then put back. */
  async function selectMix(api, bank, n) {
    const was = await readGlobal(api);
    last.mode = 1; last.at = Date.now();
    api.send([msg.edit(0, PRG_SELECT, 2), msg.mode(1), ...choose(0, bank, n)]);
    try { await wait(1200); return await read(api, MIX_REQ, MIX_EDIT, MIX_DUMP); } finally { api.send(msg.edit(0, PRG_SELECT, was[13])); }
  }
  const selectedMix = async (api, bank, n) => {
    const d = await selectMix(api, bank, n), want = MIX_NAMES[bank - 1]?.[n];
    if (want && getName(d, L.MIX_NAME_AT).trimEnd() !== want) throw new Error(`The ${o.name} did not load mix ${bankText(bank)} ${pp2(n)}`);
    return d;
  };

  /** Programs and mixes of our own for the demo unit: every effect configuration is among them, and a drum kit. */
  let madeUp = null;
  function made() {
    if (madeUp) return madeUp;
    const DRUM_NAMES = Object.values(DRUM_SOUNDS).flatMap((l) => l.slice(1));
    const list = DEMO_PATCHES.slice(0, 8).map((p) => T.programFromCommon(structuredClone(p), newProgram()).data);
    list.push(T.programFromCommon({ model: 1, kind: 'rhythm', name: 'Demo Kit', notes: demoKit(1, DRUM_NAMES).filter((x) => x.kind !== 'whistle').slice(0, 40).map((x) => ({ note: x.note, name: DRUM_NAMES[x.sound], level: x.level, pan: x.pan })) }, newProgram()).data);
    list.forEach((d, i) => d.set(fxDefault(i % DD.FX_DEFAULTS.length), PROGRAM_SIZE));
    const mixes = ['Demo Layer', 'Demo Band', 'Demo Wide', 'Demo Mix'].map((name, i) => {
      const d = setName(newMix(), L.MIX_NAME_AT, name);
      for (let c = 0; c < 16; c++) setBits(d, L.MIX_CH_AT + L.MIX_CH_BITS * c + PROG_AT, 7, (c * (i + 1) + i) % 128);
      return d;
    });
    return madeUp = { programs: list, mixes };
  }
  // ---------------------------------------------------------------- demo mode: a unit answering as its OS does
  function simulate() {
    const { programs: dp, mixes: dm } = made();
    const preset = (b, n) => { const d = Uint8Array.from(dp[(b * 128 + n) % dp.length]); if (b) setName(d, L.PROG_NAME_AT, PROGRAM_NAMES[b - 1][n]); return d; };
    const presetMix = (b, n) => { const d = Uint8Array.from(dm[(b * 100 + n) % dm.length]); if (b) setName(d, L.MIX_NAME_AT, MIX_NAMES[b - 1][n]); return d; };
    const st = {
      mode: 0, bank: Array(16).fill(1), global: initGlobal(), mix: presetMix(1, 0),
      programs: Array.from({ length: 128 }, (_, n) => { const p = Uint8Array.from(programOf(preset(0, n))); if (old) p[0] = n; return p; }), effects: Array.from({ length: 128 }, (_, n) => Uint8Array.from(effectOf(preset(0, n)))),
      mixes: Array.from({ length: 100 }, (_, n) => presetMix(0, n)),
      edit: Array.from({ length: 17 }, (_, e) => Uint8Array.from(programOf(preset(1, e ? e - 1 : 0)))), fx: [Uint8Array.from(effectOf(preset(1, 0))), Uint8Array.from(effectOf(preset(1, 0)))],
    };
    const loadProgram = (e, b, n) => {
      const d = b ? (b < BANKS.length ? preset(b, n) : null) : join(st.programs[n], presetFx(st.programs[n]) ?? st.effects[old ? effectNo(st.programs[n]) : n]);
      if (!d) return;
      st.edit[e] = Uint8Array.from(programOf(d));
      if (!e) st.fx[0] = Uint8Array.from(effectOf(d));
      else if (getBits(st.mix, LINK_AT, 1) && getBits(st.mix, FXCH_AT, 4) === e - 1) st.fx[1] = Uint8Array.from(effectOf(d));
    };
    const loadMix = (m) => { st.mix = Uint8Array.from(m); for (let c = 0; c < 16; c++) { const a = L.MIX_CH_AT + L.MIX_CH_BITS * c; loadProgram(c + 1, getBits(m, a + BANK_AT, BANK_BITS), getBits(m, a + PROG_AT, 7)); } };
    /** A unit's own edit of one parameter: rows are found by their address, not through the editor's parameters. */
    function editOne(mode, f, s, p, pot, c, v) {
      const put = (d, at, bits, spec) => { const max = spec.options ? Math.max(...spec.options.map(([x]) => x)) : spec.max, min = spec.options ? 0 : spec.min; store(d, at, bits, spec, Math.max(min, Math.min(max, v))); };
      const same = (op) => op && op[0] === f && op[1] === p && op[2] === pot;
      if (mode === 1) {
        const a = L.MIX_CH_AT + L.MIX_CH_BITS * c;
        if (f === 5) { const w = (old ? [[0, 7], [7, 1], [8, 1], [9, 4]] : [null, [0, 1], null, [1, 4]])[pot]; if (w) setBits(st.mix, w[0], w[1], v); return; }
        const number = old ? pot === 0 : pot === 1;
        if (f === 0 && !p && (number || pot === (old ? 2 : 0))) { setBits(st.mix, a + (number ? PROG_AT : BANK_AT), number ? 7 : BANK_BITS, v); loadProgram(c + 1, getBits(st.mix, a + BANK_AT, BANK_BITS), getBits(st.mix, a + PROG_AT, 7)); return; }
        const r = L.MIX_ROWS.find((x) => same(x[6]));
        if (r) put(st.mix, a + r[3], r[4], r[5]);
      } else if (mode === 2) {
        const e = st.mode ? c + 1 : 0, d = st.edit[e], a = soundAt(s), drum = isDrums(d, s);
        if (f === DRUM_PICK[0] && !p && drum && pot === 3) { d[(a >> 3) + 82] = v; return; }
        const da = drumAt(s, d[(a >> 3) + 82]);
        if (f === 0 && !p) { const w = drum ? [da, pot ? DRUM_NO : DRUM_GROUP] : [a, pot ? SOUND_NO : GROUP]; setBits(d, w[0] + w[1].at, w[1].bits, v); return; }
        const r = (drum ? L.DRUM_ROWS : L.SOUND_ROWS).find((x) => same(x.at(-1)));
        if (r) put(d, (drum ? da : a) + r.at(-4), r.at(-3), r.at(-2));
      } else if (mode === 3) {
        const e = st.fx[st.mode], full = join(new Uint8Array(PROGRAM_SIZE), e), cfg = getBits(e, L.CONFIG_AT, 3);
        const r = L.FX_ROWS[cfg]?.find((x) => x.op && x.op[0] === s && x.op[1] === f && x.op[2] === p && x.op[3] === pot && (!x.when || x.when(full)));
        if (r) { if (r.spec.signed) setBits(e, r.bit, r.bits, v & (2 ** r.bits - 1)); else put(e, r.bit, r.bits, r.spec); }
      } else {
        const g = GLOBAL_OPS.find(([, op]) => op[0] === f && op[1] === p && op[2] === pot);
        if (g) st.global[g[0]] = v & 0xff;
      }
    }
    return {
      state: st,
      handle(b) {
        if ((b[0] & 0xf0) === 0xb0) { if (b[1] === 0) st.bank[b[0] & 15] = b[2]; return []; }
        if ((b[0] & 0xf0) === 0xc0) {
          const c = b[0] & 15, sel = st.global[13], bank = st.bank[c];
          if (!sel) return [];
          if (!st.mode) loadProgram(0, bank, b[1]);
          else if (sel >= 2 && sel - 2 === c) { if (b[1] < 100 && bank < BANKS.length) loadMix(bank ? presetMix(bank, b[1]) : st.mixes[b[1]]); } else { const a = L.MIX_CH_AT + L.MIX_CH_BITS * c; setBits(st.mix, a + BANK_AT, BANK_BITS, bank); setBits(st.mix, a + PROG_AT, 7, b[1]); loadProgram(c + 1, bank, b[1]); }
          return [];
        }
        if (!isUnit(b)) return null;
        const op = b[5], n = b[6], d = isAnyDump(b) ? body(b) : null;
        if (d) {
          if (op === 0x00 && n < 128) st.programs[n] = ownList(d);
          else if (op === 0x02 && n <= 16) st.edit[n] = ownList(d);
          else if (op === 0x06 && n < 128) st.effects[n] = d;
          else if (op === 0x08 && n < 2) st.fx[n] = d;
          else if (op === MIX_DUMP && n < 100) st.mixes[n] = d;
          else if (op === MIX_DUMP && n === MIX_EDIT) loadMix(d);
          else if (op === 0x0a) { d[1] = st.global[1]; d[2] = st.global[2]; st.global = d; } // its pitch and tune stay
          return [];
        }
        if (!o.early && st.global[o.keyboard ? 16 : 19] && op !== 0x0d && op !== 0x10) return []; // MIDI Out on THRU: no answers
        if (op === 0x01 && n < 128) return [msg.dump(0x00, n, st.programs[n])];
        if (op === 0x03 && n <= 16) return [msg.dump(0x02, n, st.edit[n])];
        if (op === 0x07 && n < 128) return [msg.dump(0x06, n, st.effects[n])];
        if (op === 0x09 && n < 2) return [msg.dump(0x08, n, st.fx[n])];
        if (op === MIX_REQ && n <= MIX_EDIT) return [msg.dump(MIX_DUMP, n, n === MIX_EDIT ? st.mix : st.mixes[n])];
        if (op === 0x0b) return [msg.dump(0x0a, 0, st.global)];
        if (op === 0x0c) return [...st.programs.map((x, i) => msg.dump(0x00, i, x)), ...st.effects.map((x, i) => msg.dump(0x06, i, x)), ...st.mixes.map((x, i) => msg.dump(MIX_DUMP, i, x)), msg.dump(0x0a, 0, st.global)];
        if (op === 0x0d) { st.mode = n ? 1 : 0; return []; }
        if (op === 0x10 && b.length === 11) { const v = ((b[8] & 1) << 7) | b[9]; editOne(b[6] >> 5, b[6] & 31, b[7] >> 5, b[7] & 31, (b[8] >> 1) & 3, b[8] >> 3, v > 127 ? v - 256 : v); return []; }
        return [];
      },
    };
  }

  // ---------------------------------------------------------------- monitor text, library
  const programName = (d) => getName(d, L.PROG_NAME_AT).trim(), mixName = (d) => getName(d, L.MIX_NAME_AT).trim();
  function describe(raw) {
    if (!isUnit(raw)) return null;
    const op = raw[5], n = raw[6], who = `${o.name} `;
    if (isAnyDump(raw)) {
      if (op === 0x00) return `${who}program ${pp3(n)} "${programName(body(raw))}"`;
      if (op === 0x02) return `${who}program "${programName(body(raw))}" (edit buffer${n ? `, mix channel ${n}` : ''})`;
      if (op === 0x06) return `${who}effect ${pp3(n)}`;
      if (op === 0x08) return `${who}effect (edit buffer${n ? ', mix' : ''})`;
      if (op === MIX_DUMP) return `${who}mix ${n === MIX_EDIT ? 'in the edit buffer' : pp2(n)} "${mixName(body(raw))}"`;
      if (op === 0x0a) return `${who}global settings`;
      return `${who}mix ${pp2(n)} (${old ? 'another' : 'QuadraSynth'} format)`;
    }
    const REQ = { 0x01: `program ${pp3(n)}`, 0x03: `program in the edit buffer${n ? ` of mix channel ${n}` : ''}`, 0x05: `old mix ${n}`, 0x07: `effect ${pp3(n)}`, 0x09: 'effect in the edit buffer', 0x0b: 'global settings', 0x0c: 'everything', 0x0f: n === MIX_EDIT ? 'mix in the edit buffer' : `mix ${pp2(n)}` };
    if (REQ[op]) return `${who}request: ${REQ[op]}`;
    if (op === 0x0d) return `${who}${n ? 'mix' : 'program'} mode`;
    if (op === 0x10) return `${who}${['global', 'mix', 'program', 'effect'][(n >> 5) & 3]} parameter ${n & 31}.${raw[7] & 31}.${(raw[8] >> 1) & 3} = ${(((raw[8] & 1) << 7) | raw[9]) << 24 >> 24}`;
    return `${who}message ${op.toString(16)}`;
  }
  function libraryItems(msgs) {
    const out = [], fx = new Map(), used = new Set();
    msgs.forEach((raw, i) => { if (isDump(raw, 0x06)) fx.set(`u${raw[6]}`, i); if (isDump(raw, 0x08)) fx.set(raw[6] ? 'e1' : 'e0', i); });
    msgs.forEach((raw, i) => {
      if (isDump(raw, 0x00) || isDump(raw, 0x02)) {
        const n = raw[6], user = raw[5] === 0, own = user ? presetFx(body(raw)) : null, f = own ? undefined : fx.get(user ? `u${old ? effectNo(body(raw)) : n}` : n ? 'e1' : 'e0');
        const e = own ?? (f === undefined ? fxDefault(0) : body(msgs[f]));
        if (f !== undefined) used.add(f);
        const data = join(ownList(body(raw)), e);
        out.push({ key: user ? `p${n}` : `e${i}`, label: user ? `Program ${pp3(n)}` : `Program (edit buffer${n ? `, channel ${n}` : ''})`, name: programName(data), object: 'program', data, msgs: f === undefined ? [raw] : [raw, msgs[f]] });
      } else if (isDump(raw, MIX_DUMP)) { const data = body(raw); out.push({ key: raw[6] === MIX_EDIT ? `x${i}` : `m${raw[6]}`, label: raw[6] === MIX_EDIT ? 'Mix (edit buffer)' : `Mix ${pp2(raw[6])}`, name: mixName(data), object: 'mix', data, msgs: [raw] }); }
      else if (isDump(raw, 0x0a)) out.push({ key: `g${i}`, label: 'Global settings', name: '', object: 'global', data: body(raw), msgs: [raw] });
      else if (!isDump(raw, 0x06) && !isDump(raw, 0x08)) out.push({ key: `o${i}`, label: describe(raw) || 'Other message', name: '', object: null, msgs: [raw] });
    });
    msgs.forEach((raw, i) => { if ((isDump(raw, 0x06) || isDump(raw, 0x08)) && !used.has(i)) out.push({ key: `f${i}`, label: describe(raw), name: '', object: null, msgs: [raw] }); });
    return out;
  }

  const T = qsTranslator({ id: o.id, set: o.set, old, fxDefault, convertOf, L, LIST_NO, KEY_SOUNDS, DRUM_SOUNDS, GROUPS, DRUM_GROUPS, initProgram: newProgram, initMix: newMix, initSound, isDrums, isOn, soundAt, drumAt, GROUP, SOUND_NO, DRUM_GROUP, DRUM_NO, getName, setName, programText: (b, n) => PROGRAM_NAMES[b - 1]?.[n] || '', name: o.name, PROGRAM_NAMES });

  const step = (label, op, n, answer, entry, seconds) => ({ label, bytes: () => msg.request(op, n), accept: (raw) => isDump(raw, answer, n), expect: 1, timeout: 3000, retry: 1, entry, group: entry, seconds });
  const def = {
    coverage: o.coverage,
    sysex: { manufacturer: [0x00, 0x00, 0x0e], model: 0x0e },
    minGap: 20,
    describe,
    recognise: isAnyDump,
    isOwn: isUnit,
    isRequest: (raw) => isUnit(raw) && [0x01, 0x03, 0x05, 0x07, 0x09, 0x0b, 0x0c, 0x0f].includes(raw[5]) && raw.length <= 8,
    simulate,
    libraryItems,
    unitSetup: o.unitSetup,
    objects: [
      {
        key: 'program', page: 'Program', icon: '◆', label: 'Program', size: DATA_SIZE, autoLoad: true, namesFrom: ['program', 'mix'],
        init: newProgram,
        fetch: (api) => readProgram(api, unit.part),
        params: PROGRAM_PARAMS, cols: 3, layout: PROGRAM_LAYOUT,
        sections: [...[1, 2, 3, 4].map((s) => ({ key: `s${s}`, label: `Sound ${s}` })), { key: 'fx', label: 'Effect' }],
        galleries: [{ key: 'fxconfigs', page: 'Effect configurations', param: 'fx.config', after: 'fx', label: (v, l) => l, note: 'The four sends share these effects. Pictures show the order of the blocks.', draw: ({ value }) => blockChain(FX_CHAINS[value]) }],
        target: {
          label: 'Edit', title: 'Which program on the unit is edited: the one of program mode, or that of a mix channel. The effect is then the mix\'s',
          options: (ctx) => [[0, 'Program mode'], ...Array.from({ length: 16 }, (_, c) => {
            const m = ctx?.loaded?.has?.('mix') ? ctx.data?.mix : null, a = L.MIX_CH_AT + L.MIX_CH_BITS * c;
            return [c + 1, `Mix channel ${c + 1}${m ? ` ${programText(ctx, getBits(m, a + BANK_AT, BANK_BITS), getBits(m, a + PROG_AT, 7))}`.trimEnd() : ''}`];
          })],
          value: () => unit.part, set: (v) => { unit.part = Number(v) || 0; },
        },
        name: programName, setName: (d, n) => { setName(d, L.PROG_NAME_AT, n); },
        nameField: { length: 10, chars: NAME_CHARS, help: NAME_HELP, get: (d) => getName(d, L.PROG_NAME_AT).trimEnd(), set: (d, t) => setName(d, L.PROG_NAME_AT, t), send: (d) => wholeProgram(d) },
        category: T.category,
        patchKinds: ['program', 'rhythm'],
        toCommon: T.programToCommon, fromCommon: T.programFromCommon,
        note: 'Changes go to the edit buffer. Store keeps the program with its effect in the User bank. The unit does not send changes made on its panel: read again after them.',
        sendAll: { label: 'Send to edit buffer', title: `Sends the program and its effect to the ${o.name}; it is not stored`, build: (d) => [msg.mode(partMode()), sendProgram(d), sendEffect(d)] },
        toSyx: (d) => [...msg.dump(0x02, 0, programOf(d)), ...msg.dump(0x08, 0, effectOf(d))],
        fromSyx: (msgs) => libraryItems(msgs).find((x) => x.object === 'program')?.data ?? null,
        slots: {
          label: 'Programs', banks: BANKS, count: 128, slotLabel: (_b, i) => pp3(i),
          names: (b) => (b ? PROGRAM_NAMES[b - 1] : null),
          note: 'Play and Edit of a preset select it on the unit: changes there that are not stored are lost.',
          writable: (b) => b === USER,
          name: programName,
          fetchName: async (api, _b, i) => programName(await read(api, 0x01, i, 0x00)),
          namesOnOpen: true,
          fetch: async (api, b, i) => (b === USER ? readUser(api, i) : selected(api, b, i)),
          store: (_b, i, _ctx, d) => storeProgram(i, d),
          play: async (api, b, i) => {
            if (b === USER) { // over its edit buffer: works whatever the unit's Program Select says
              const d = await readUser(api, i);
              unit.part = 0; last.mode = 0; last.at = Date.now();
              api.send([msg.mode(0), sendProgram(d), sendEffect(d)]);
              api.g?.setObjectData?.('program', d);
            } else api.g?.setObjectData?.('program', await selected(api, b, i));
          },
        },
      },
      {
        key: 'mix', page: 'Mix', icon: '▤', label: 'Mix', size: MIX_BYTES, autoLoad: true, namesFrom: ['program'],
        init: newMix,
        request: () => msg.request(MIX_REQ, MIX_EDIT), match: (raw) => isDump(raw, MIX_DUMP, MIX_EDIT), decode: body,
        params: MIX_PARAMS, cols: 3,
        sections: [{ key: 'channels', label: 'Channels' }, { key: 'common', label: 'Effect' }, ...Array.from({ length: 16 }, (_, c) => ({ key: `ch${c + 1}`, label: `Channel ${c + 1}` }))],
        layout: ['Effect', 'Program', 'Level', 'Pitch', 'Range', 'MIDI'].map((group) => ({ group })),
        multi: {
          page: 'MIDI channels', label: 'Channels', tab: 'channels', count: 16,
          section: (i) => `ch${i + 1}`, partLabel: (i) => `Channel ${i + 1}`,
          note: 'A mix has one program on each MIDI channel. To edit a channel\'s program, select the channel on the Program page.',
          columns: [{ label: 'On', params: ['On'], role: 'on' }, { label: 'Program', params: ['Program'], role: 'patch' }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Output', params: ['Output'] },
            { label: 'Effect level', params: ['Effect level'] }, { label: 'MIDI in', params: ['MIDI in'] }, { label: 'MIDI out', params: ['MIDI out'] }, o.keyboard ? { label: 'Keyboard', params: ['Keyboard'] } : { label: 'Group', params: ['Group'] }],
        },
        name: mixName, setName: (d, n) => { setName(d, L.MIX_NAME_AT, n); },
        nameField: { length: 10, chars: NAME_CHARS, help: NAME_HELP, get: (d) => getName(d, L.MIX_NAME_AT).trimEnd(), set: (d, t) => setName(d, L.MIX_NAME_AT, t), send: (d) => inMode(1, Array.from({ length: 10 }, (_, i) => msg.edit(1, [6, i, 0], getBits(d, L.MIX_NAME_AT + 7 * i, 7)))) },
        category: () => 'none',
        patchKinds: ['performance'],
        toCommon: T.mixToCommon, fromCommon: T.mixFromCommon,
        note: 'Changes go to the mix edit buffer and put the unit in mix mode. A mix holds the numbers of its programs, not the programs.',
        sendAll: { label: 'Send to edit buffer', title: `Sends the mix to the ${o.name}; it is not stored`, build: (d) => inMode(1, [msg.dump(MIX_DUMP, MIX_EDIT, d)]) },
        toSyx: (d) => msg.dump(MIX_DUMP, MIX_EDIT, d),
        fromSyx: (msgs) => { const m = msgs.find((x) => isDump(x, MIX_DUMP)); return m ? body(m) : null; },
        slots: {
          label: 'Mixes', banks: BANKS, count: 100, slotLabel: (_b, i) => pp2(i),
          names: (b) => (b ? MIX_NAMES[b - 1] : null),
          note: 'Play and Edit of a preset select it on the unit: changes there that are not stored are lost.',
          writable: (b) => b === USER,
          name: mixName,
          namesOnOpen: true,
          fetchName: async (api, _b, i) => mixName(await read(api, MIX_REQ, i, MIX_DUMP)),
          fetch: (api, b, i) => (b === USER ? read(api, MIX_REQ, i, MIX_DUMP) : selectedMix(api, b, i)),
          store: (_b, i, _ctx, d) => msg.dump(MIX_DUMP, i, d),
          play: async (api, b, i) => {
            let d;
            if (b === USER) { d = await read(api, MIX_REQ, i, MIX_DUMP); last.mode = 1; last.at = Date.now(); api.send([msg.mode(1), msg.dump(MIX_DUMP, MIX_EDIT, d)]); } else d = await selectedMix(api, b, i);
            api.g?.setObjectData?.('mix', d);
          },
        },
      },
      {
        key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: old ? 17 : GLOBAL_SIZE, autoLoad: true, mainlib: false,
        init: initGlobal,
        request: () => msg.request(0x0b), match: (raw) => isDump(raw, 0x0a), decode: body,
        params: GLOBAL_PARAMS, cols: 3,
        toSyx: (d) => msg.dump(0x0a, 0, d),
        fromSyx: (msgs) => { const m = msgs.find((x) => isDump(x, 0x0a)); return m ? body(m) : null; },
        actions: [{
          label: 'Send all to the unit', title: 'Replaces every global setting on the unit except the ones under Connections, which stay as they are there',
          run: async (api) => {
            const now = await readGlobal(api), d = Uint8Array.from(api.data); // read first: nothing is sent when this fails
            for (const i of o.early ? [0, 15] : [0, 14, 15, o.keyboard ? 16 : 19]) d[i] = now[i];
            // the unit does not take the pitch and the tune from this dump: they go by themselves
            api.send([msg.dump(0x0a, 0, d), msg.edit(0, [0, 0, 2], d[1]), msg.edit(0, [0, 0, 3], d[2])]);
            api.setData(d);
          },
        }],
      },
    ],
    requests: [
      { label: 'Program (edit buffer)', bytes: () => msg.request(0x03, 0) }, { label: 'Effect (edit buffer)', bytes: () => msg.request(0x09, 0) },
      { label: 'Mix (edit buffer)', bytes: () => msg.request(MIX_REQ, MIX_EDIT) }, { label: 'Global settings', bytes: () => msg.request(0x0b) },
      { label: 'Everything', bytes: () => msg.request(0x0c) },
    ],
    fullDump: [
      ...Array.from({ length: 128 }, (_, n) => [step(`Program ${pp3(n)}`, 0x01, n, 0x00, 'User programs', 0.16), step(`Effect ${pp3(n)}`, 0x07, n, 0x06, 'User programs', 0.06)]).flat(),
      ...Array.from({ length: 100 }, (_, n) => step(`Mix ${pp2(n)}`, MIX_REQ, n, MIX_DUMP, 'User mixes', 0.09)),
      { label: 'Global settings', bytes: () => msg.request(0x0b), accept: (raw) => isDump(raw, 0x0a), expect: 1, timeout: 3000, retry: 1, entry: 'Global settings', seconds: 0.05 },
    ],
    midiNotes: [
      'Program mode: notes on the unit\'s channel. Mix mode: 16 programs, one on each channel.',
      `Bank select CC 0: ${old ? '0 User, 1 Preset' : '0 User, 1-3 Preset 1-3, 4 General MIDI'}; then program change 0-127.`,
      'Mixes: program change 0-99 on the channel that Program Select on the Global page names.',
      'CC 1, 7, 10, 64, pitch wheel and aftertouch; controllers A-D and the pedals by the numbers on the Global page.',
    ],
  };
  // the unit's own addresses of the global settings, for the simulated unit
  const GLOBAL_OPS = [[17, [0, 0, 1]], [1, [0, 0, 2]], [2, [0, 0, 3]], ...(o.keyboard ? [[3, [0, 1, 0]], [4, [0, 1, 1]], [5, [0, 1, 2]], [6, [0, 1, 3]], ...(old ? [] : [[19, [0, 3, 3]]])] : [[16, MIX_GROUP]]), ...(o.early ? [[14, [0, old ? 4 : 5, 2]], [15, [0, old ? 5 : 6, 0]]] : []),
    [7, [0, 2, 0]], [8, [0, 2, 1]], [9, [0, 2, 2]], [10, [0, 2, 3]], ...(o.reset ? [[18, [0, 3, 1]]] : []), [11, PEDAL(0)], [12, PEDAL(2)], [13, PRG_SELECT]];
  def._test = { PROGRAM_PARAMS, MIX_PARAMS, GLOBAL_PARAMS, simulate, initProgram: newProgram, ownList, initMix: newMix, initGlobal, libraryItems, translator: T, unit, last, body, KEY_SOUNDS, DRUM_SOUNDS, GROUPS, DRUM_GROUPS, PROGRAM_NAMES, MIX_NAMES, join, isDump, demo: made };
  return def;
}
const DRUM_CARD_2 = ['fxlevel', 'fxbus', 'velpitch', 'velfilt', 'velcurve', 'decay', 'mute'];
