// Korg KARMA: the parameters of the KARMA functions in a program, an EXB-MOSS program, a combination and a song (PROG 6.x,
// COMBI 6.x, SEQ 6.x): the generated effects (GE) of its modules, the realtime controls with their two scenes, the RT
// parameters, dynamic MIDI and the chord triggers. Offsets, ranges and the 41 addresses are the OS 2.0's
// (docs/devices/korg-karma.md); the names of the GEs' parameters are in korg-karma-ge.js.

import { COMMON, MODULE, KARMA_AT, GE } from './korg-karma-codec.js';
import { GE_NAMES, GE_CATEGORIES, KNOB_NAMES, presetGeParams } from './korg-karma-ge.js';
import { noteName } from './korg-microx-params.js';
import { h } from '../../core/ui/dom.js';

const pad = (n, w = 3) => String(n).padStart(w, '0');
const list = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const s8 = (v) => (v << 24) >> 24;
const s16 = (d, at) => ((d[at] << 24) >> 16) | d[at + 1];
const put16 = (d, at, v) => { d[at] = (v >> 8) & 255; d[at + 1] = v & 255; };
const signed4 = (v) => `${v < 0 ? '-' : '+'}${pad(Math.abs(v), 4)}`;
const options = (texts, from = 0) => texts.map((t, i) => [from + i, t]);
export const LETTER = 'ABCD';

// ------------------------------------------------------------------ the unit's texts
const OFF_ON = ['Off', 'On'];
const FORCE_RANGE = ['Off', 'Lowest', 'Highest', 'C3-B3 [1]', 'C3-B3 [2]'];
const NOTE_TRIGGER = ['Any', 'AKR', '1st', 'Dyn'];
const ENV_LATCH = ['Off', 'Sus1', 'Rel1', 'Sus2', 'Rel2'];
const CLOCK_MODE = ['Auto', 'Dyn', 'Auto+Dyn1', 'Auto+Dyn2'];
const CLOCK_SIZE = ['1/64T', '1/32T', '1/32', '1/16T', '1/16', '1/16.', '1/8T', '1/8', '1/8.', '1/4T', '1/4', 'Event'];
const CHORD_MODE = ['Off', '1st', 'Chrd1', 'Chrd2', 'Chrd3'];
const OFF_MODULE = ['Off', 'A', 'B', 'C', 'D'];
const DELAY_START = ['Off', 'Fixed', ...['1/64', '1/32', '1/16', '1/8', '1/4', '1/2', '1/1'].flatMap((n) => [`${n}T`, n, `${n}.`]), '2x 1/1', '3x 1/1', '4x 1/1'];
const TIME_SIGNATURE = ['GE/TS', ...[4, 8, 16].flatMap((d) => list(16, (n) => `${n + 1}/${d}`))];
const CONTROLS = ['---', ...list(8, (i) => `Knob ${i + 1}`), ...list(8, (i) => `Knob ${i + 1} SW`), 'Switch 1', 'Switch 2', 'Dyn 1', 'Dyn 2', 'Dyn 3', 'Dyn 4'];
const DYN_SOURCES = ['Off', 'JS+Y #01', 'JS-Y #02', 'Pedal #04', 'Damper #64', 'Prta.SW #65', 'FootSW #82', 'MIDI CC #83', 'Ribbon #16', ...list(8, (i) => `K.Knob ${i + 1}`), 'K.SW 1', 'K.SW 2', 'KARMA On/Off', 'After Touch', 'JS X', 'Short Note', 'Note', 'Note In Zone', 'Note Out Zone', 'White Note', 'Black Note', 'Velocity', 'Velocity In Zone', 'Velocity Out Zone'];
const DYN_DESTINATIONS = ['Off', 'RT Parm Control', 'Tempo', 'Latch', 'Auto Transpose SW', 'Auto Transpose Range', 'Module Stop', 'Module Pause', 'Repeat Stop', 'Chord Scan', 'Smart Scan', 'Clock Advance', 'Trigger Notes & Env', 'Trigger Notes', 'Trigger Env1', 'Trigger Env2', 'Trigger Env3', 'Direct Index', 'Direct Index & Module Stop', 'Buffer Latch'];
const DYN_POLARITY = ['+', '-', '+/-', '-/+'];
const DYN_ACTION = ['M (Momentary)', 'T (Toggle)', 'C (Continuous)'];
const RT_GROUPS = ['Off', 'Mix', 'Ctrl', 'Trig', 'Zone', 'Rand', 'PE'];
/** The parameters an RT Parm can move, group by group: [name, lowest, highest, the parameter's 41 index in the module (the
 *  common block's in PE)]. */
export const RT_PARAMS = [
  [],
  [['Run', 0, 1, 2], ['Transpose', -36, 36, 19], ['Transpose Octave', -36, 36, 19], ['Transpose Octave/5th', -36, 36, 19]],
  [['Quantize Trigger', 0, 1, 25], ['Force Range', 0, 4, 20], ['Root Position', 0, 1, 28], ['Clock Advance Mode', 0, 3, 45], ['Clock Advance Size', 0, 11, 46], ['Clock Advance Velocity', 1, 127, 48], ['Clock Advance Chord', 0, 4, 47]],
  [['Delay Start', 0, 25, 22], ['Delay Start ms', 0, 5000, 21], ['Trigger by Module', 0, 4, 49], ['Module %', 0, 100, 50], ['Note Trigger', 0, 3, 37], ['Note Latch', 0, 1, 41], ...list(3, (i) => [[`Env${i + 1} Trigger`, 0, 3, 38 + i], [`Env${i + 1} Latch`, 0, 4, 42 + i]]).flat()],
  [['Thru In Zone', 0, 1, 23], ['Thru Out Zone', 0, 1, 24], ['Key Zone Bottom', 0, 127, 6], ['Key Zone Top', 0, 127, 5], ['Transpose In Zone', -36, 36, 55], ['Transpose Out Zone', -36, 36, 56], ['Transp. Octave In Zone', -36, 36, 55], ['Transp. Octave Out Zone', -36, 36, 56], ['Transp. Oct/5th In Zone', -36, 36, 55], ['Transp. Oct/5th Out Zone', -36, 36, 56]],
  [['Start Seed', -8192, 8191, 112], ['Loop Length', 0, 32, 116], ['Retrigger Each Time', 0, 1, 117]],
  [['Time Signature', 0, 48, 162]],
];
const PE = 6;

// ------------------------------------------------------------------ generated effects
/** What the editor knows of the user GEs: number (1190-1509) -> { name, params }: from the unit's answer to a name request
 *  (3A -> 71), or the name alone from a GE itself. */
export const userGes = new Map();
export const isUserGe = (n) => n >= GE.first && n < GE.first + GE.bank * GE.banks;
/** A GE's number as GE Select shows it: 0123(PRE), 1190(U-A). */
export const geNumber = (n) => (isUserGe(n) ? `${pad(n, 4)}(U-${'ABCDEFGHIJ'[Math.floor((n - GE.first) / GE.bank)]})` : `${pad(n, 4)}(PRE)`);
const CATEGORY_STARTS = GE_CATEGORIES.reduce((a, [name, n]) => { a.push([a.length ? a.at(-1)[1] : 0, (a.length ? a.at(-1)[1] : 0) + n, name]); return a; }, []);
export const geCategory = (n) => CATEGORY_STARTS.find(([a, b]) => n >= a && n < b)?.[2] ?? 'User';
export const geName = (n) => GE_NAMES[n] ?? userGes.get(n)?.name ?? '';
export const geLabel = (n) => `${geNumber(n)} ${geName(n)}`.trimEnd();
/** A GE's 16 parameters [{ name, min, max, init } or null], or null: a user GE the unit was not asked for yet. */
export const geParams = (n) => presetGeParams(n) ?? userGes.get(n)?.params ?? null;
const PRESET_OPTIONS = GE_NAMES.map((_, n) => [n, `${geLabel(n)} · ${geCategory(n)}`]);
/** Every GE as a choice; the user ones with the names read from the unit (ctx.names) or known here. */
export const geOptions = (ctx) => [...PRESET_OPTIONS, ...list(GE.bank * GE.banks, (i) => {
  const n = GE.first + i;
  const name = geName(n) || String(ctx?.names?.userge?.get?.(`${Math.floor(i / GE.bank)}:${i % GE.bank}`) ?? '').trim();
  return [n, `${geNumber(n)} ${name}`.trimEnd() + ' · User'];
})];

// ------------------------------------------------------------------ where things are
/** The first 41 group of each object's KARMA block: common, then a module's (each next module one more). */
export const KARMA_SG = Object.freeze({ program: 0x1c, mossprogram: 0x4b, combination: 0x09, multi: 0x5c });
export const modulesOf = (object) => (object === 'combination' || object === 'multi' ? 4 : 1);
export const isSolo = (object) => modulesOf(object) === 1;
/** Module m's first byte in the editor's record. */
export const moduleAt = (object, m = 0) => KARMA_AT[object] + COMMON + MODULE * m;
export const geOf = (object, d, m = 0) => { const at = moduleAt(object, m); return (d[at] << 8) | d[at + 1]; };
/** Knob or switch names of an object: SW1, SW2, Knob 1-8. */
export const controlName = (object, d, i) => { const at = KARMA_AT[object] + 2 + 2 * i; const n = (d[at] << 8) | d[at + 1]; return n ? KNOB_NAMES[n] ?? '' : ''; };

const GE_VALUES = 57;
const GE_ASSIGNS = 73;
const GE_POLARITIES = 89;
/** Module m's GE n with its first values, as GE Select sets them on the unit: assigns, polarities and the rest stay. */
export function loadGe(object, d, m, n) {
  const at = moduleAt(object, m);
  put16(d, at, n);
  const params = geParams(n);
  if (params) params.forEach((p, i) => put16(d, at + 28 + 4 * i, p ? p.init : 0));
  return !!params;
}

/** The cards of a GE's 16 parameters: each says which parameter of the GE chosen now it is, with its range. */
export const geCards = Object.fromEntries(list(16, (i) => [`GE Parameter ${i + 1}`, {
  draw: ({ data, params }) => {
    const at = params.find((x) => x.geAt !== undefined)?.geAt;
    const p = at === undefined ? null : geParams((data[at] << 8) | data[at + 1])?.[i];
    return h('div.row', h('strong', p?.name ?? 'Not read yet'), p ? h('span.muted', `${Math.min(p.min, p.max)} to ${Math.max(p.min, p.max)}`) : null);
  },
}]));

// ------------------------------------------------------------------ parameters
/** The KARMA parameters of an object, in the order of their pages. key: the keys' prefix. */
export function karmaParams(object, key) {
  const base = KARMA_AT[object];
  const solo = isSolo(object);
  const modules = modulesOf(object);
  const commonSg = KARMA_SG[object];
  const song = object === 'multi';
  const GLOBAL_CHANNEL = song ? 'Tch' : 'Gch';
  // what only combinations and songs show: a program holds it too, but no page of it does
  const COMBI_ONLY = new Set();
  const combi = (p) => { if (solo) COMBI_ONLY.add(p); return p; };
  const out = [];
  const byIndex = list(modules, () => new Map()); // module m: 41 index -> parameter
  let section = 'KARMA';
  /** A common parameter: 41 index, offset in the block, name, card. */
  const common = (si, off, label, group, more) => { const p = { key: `${key}k${si}`, label, section, group, offset: base + off, size: 1, min: 0, max: 127, sg: commonSg, si, ...more }; out.push(p); return p; };
  const bit = (shift) => ({ shift, bits: 1, max: 1, options: options(OFF_ON) });
  const pick = (texts, from = 0) => ({ min: from, max: from + texts.length - 1, options: options(texts, from), ...(from < 0 ? { signed: true } : {}) });

  // ---------------------------------------------------------------- PROG 6.1 / COMBI 6.1, the panel
  common(7, 1, 'KARMA On/Off', 'KARMA', bit(7));
  common(6, 1, 'Latch', 'KARMA', bit(6));
  common(5, 1, 'Scene', 'KARMA', { shift: 5, bits: 1, max: 1, options: options(['1', '2']), help: 'Which of the two sets of knob and switch positions is used' });
  common(0, 0, 'Tempo', 'KARMA', { min: 40, max: 240 });
  common(162, 178, 'Time Signature', 'KARMA', { ...pick(TIME_SIGNATURE), help: 'GE/TS: each GE keeps its own' });
  for (const scene of [0, 1]) {
    const group = `Scene ${scene + 1}`;
    list(8, (k) => common(18 + 8 * scene + k, 22 + 8 * scene + k, `Knob ${k + 1}`, group, { dynamic: (d) => { const name = controlName(object, d, 2 + k); return name ? { label: `${k + 1} ${name}` } : {}; } }));
    list(2, (k) => common(1 + 2 * scene + k, 1, `SW ${k + 1}`, group, { ...bit(2 * scene + k), dynamic: (d) => { const name = controlName(object, d, k); return name ? { label: `SW${k + 1} ${name}` } : {}; } }));
  }

  // ---------------------------------------------------------------- the modules
  /** A parameter an RT Parm moves is set there alone, as on the unit. */
  const movedBy = (d, m, si) => {
    for (let k = 0; k < 8; k++) {
      const at = base + 62 + 10 * k;
      if (RT_PARAMS[d[at]]?.[d[at + 1]]?.[3] === si && (d[at] === PE ? m < 0 : m >= 0 && (d[at + 2] >> m) & 1)) return k + 1;
    }
    return 0;
  };
  const guarded = (p, m) => {
    const own = p.dynamic;
    return Object.assign(p, { dynamic: (d, ctx) => { const more = own?.(d, ctx) || {}; const k = movedBy(d, m, p.si); return k ? { ...more, readOnly: true, help: `RT Parm ${k} moves this: set it there` } : more; } });
  };
  guarded(out.find((p) => p.si === 162), -1);
  for (let m = 0; m < modules; m++) {
    const at = moduleAt(object, m);
    const sg = commonSg + 1 + m;
    section = solo ? 'Module' : `Module ${LETTER[m]}`;
    const mod = (si, off, label, group, more) => { const p = { key: `${key}m${m}_${si}`, label, section, group, offset: at + off, size: 1, min: 0, max: 127, sg, si, ...more }; if (si < GE_VALUES || si > 111) guarded(p, m); byIndex[m].set(si, p); out.push(p); return p; };
    const ge = (d) => (d[at] << 8) | d[at + 1];
    mod(0, 0, 'GE Select', 'GE', {
      size: 2, max: GE.first + GE.bank * GE.banks - 1, options: geOptions(), relayout: true, geSelect: m, owns: [at + 26, 66], set: (d, v) => { if (ge(d) !== v) loadGe(object, d, m, v); }, get: ge,
      dynamic: (_d, ctx) => ({ options: geOptions(ctx), ...(solo || object === 'combination' ? { whole: true } : {}) }),
      changes: (d) => [[sg, 0, ge(d)], ...list(16, (i) => [sg, GE_VALUES + i, s16(d, at + 28 + 4 * i)])],
      help: 'A new GE sets its 16 parameters to its own first values',
    });
    combi(mod(2, 19, 'Run', 'GE', bit(7)));
    // the GE's 16 parameters, a card each
    for (let i = 0; i < 16; i++) {
      const card = `GE Parameter ${i + 1}`;
      const of = (d) => geParams(ge(d))?.[i];
      const shown = (d, more) => { const p = of(d); return p === null ? { hidden: true } : { group: `${i + 1} ${p?.name ?? 'GE Parameter'}`, ...more?.(d, p) }; };
      mod(GE_VALUES + i, 28 + 4 * i, 'Value', card, {
        geAt: at,
        size: 2, signed: true, min: -5000, max: 5000, format: signed4,
        dynamic: (d) => shown(d, (_d, p) => { if (!p) return null; const v = s16(d, at + 28 + 4 * i); return { min: Math.min(p.min, p.max, v), max: Math.max(p.min, p.max, v) }; }),
      });
      mod(GE_ASSIGNS + i, 26 + 4 * i, 'Assign', card, { ...pick(CONTROLS, -1), dynamic: (d) => shown(d), help: 'The control that moves this parameter; the value is where a knob at its center puts it' });
      mod(GE_POLARITIES + i, 27 + 4 * i, 'Polarity', card, { ...pick(['+', '-']), dynamic: (d) => shown(d) });
    }
    {
      const channel = { max: 16, options: [...list(16, (c) => [c, pad(c + 1, 2)]), [16, GLOBAL_CHANNEL]] };
      combi(mod(3, 2, 'Input Channel', 'MIDI I/O', channel));
      combi(mod(4, 3, 'Output Channel', 'MIDI I/O', channel));
      combi(mod(26, 19, song ? 'Track Thru' : 'Timbre Thru', 'MIDI I/O', bit(5)));
      combi(mod(27, 19, song ? 'Track Zone Bypass' : 'Timbre Zone Bypass', 'MIDI I/O', bit(4)));
    }
    const note = { options: list(128, (n) => [n, noteName(n)]) };
    const semitones = { signed: true, min: -36, max: 36, format: (v) => `${v < 0 ? '-' : '+'}${pad(Math.abs(v), 2)}` };
    mod(6, 6, 'Key Zone Bottom', 'Key Zone', note);
    mod(5, 5, 'Key Zone Top', 'Key Zone', note);
    mod(23, 19, 'Thru In Zone', 'Key Zone', bit(6));
    mod(24, 20, 'Thru Out Zone', 'Key Zone', bit(6));
    mod(55, 23, 'Transpose In Zone', 'Key Zone', semitones);
    mod(56, 24, 'Transpose Out Zone', 'Key Zone', semitones);
    mod(19, 4, 'Transpose', 'Module Control', semitones);
    mod(20, 7, 'Force Range', 'Module Control', { shift: 3, bits: 3, ...pick(FORCE_RANGE) });
    mod(28, 7, 'Root Position', 'Module Control', bit(0));
    mod(25, 19, 'Quantize Trigger', 'Module Control', bit(3));
    mod(22, 12, 'Delay Start', 'Module Control', pick(DELAY_START));
    mod(21, 10, 'Delay Start ms', 'Module Control', { size: 2, max: 5000, format: (v) => `${pad(v, 4)}ms`, help: 'Used when Delay Start is Fixed' });
    mod(45, 7, 'Mode', 'Clock Advance', { shift: 6, bits: 2, ...pick(CLOCK_MODE) });
    mod(46, 8, 'Size', 'Clock Advance', { shift: 4, bits: 4, ...pick(CLOCK_SIZE) });
    mod(47, 8, 'Chord Mode', 'Clock Advance', { shift: 0, bits: 3, ...pick(CHORD_MODE) });
    mod(48, 9, 'Velocity Sens. Bottom', 'Clock Advance', { min: 1 });
    mod(37, 15, 'Note Trigger', 'Trigger & Latch', { shift: 0, bits: 4, ...pick(NOTE_TRIGGER) });
    mod(41, 15, 'Note Latch', 'Trigger & Latch', bit(4));
    for (const e of [0, 1, 2]) {
      mod(38 + e, 16 + e, `Env${e + 1} Trigger`, 'Trigger & Latch', { shift: 0, bits: 4, ...pick(NOTE_TRIGGER) });
      mod(42 + e, 16 + e, `Env${e + 1} Latch`, 'Trigger & Latch', { shift: 4, bits: 4, ...pick(ENV_LATCH) });
    }
    combi(mod(49, 13, 'Trigger by Module', 'Trigger by Module', { shift: 0, bits: 4, ...pick(OFF_MODULE) }));
    combi(mod(50, 14, 'Module %', 'Trigger by Module', { max: 100 }));
    list(4, (k) => combi(mod(51 + k, 13, `Cut Off ${LETTER[k]}`, 'Trigger by Module', bit(4 + k))));
    // the seed is one 32-bit number in four 41s
    mod(112, 100, 'Start Seed', 'Random', {
      size: 4, min: -2147483648, max: 2147483647, control: 'number', generator: false, format: (v) => (v ? `${v < 0 ? '-' : '+'}${pad(Math.abs(v), 10)}` : '0: Random'),
      get: (d) => (d[at + 100] << 24) | (d[at + 101] << 16) | (d[at + 102] << 8) | d[at + 103],
      set: (d, v) => { for (let i = 0; i < 4; i++) d[at + 100 + i] = (v >>> (24 - 8 * i)) & 255; },
      changes: (d) => list(4, (i) => [sg, 112 + i, d[at + 100 + i]]),
      help: '0: the phrase differs each time; any other number always gives the same phrase',
    });
    mod(116, 98, 'Freeze Loop Length', 'Random', { shift: 0, bits: 6, ...pick(['Off', ...list(32, (i) => pad(i + 1, 2))]), help: 'Measures that repeat' });
    mod(117, 98, 'Retrigger Each Time', 'Random', bit(7));
    {
      const share = (si, off, shift, label) => combi(mod(si, off, label, 'Random Seed', { shift, bits: 2, max: 3, options: options(['1', '2', '3', '4']), help: 'Modules with the same number make the same random choices' }));
      share(105, 21, 0, 'Rhythm'); share(106, 21, 2, 'Duration'); share(107, 21, 4, 'Index'); share(108, 21, 6, 'Cluster');
      share(109, 22, 0, 'Velocity'); share(110, 22, 2, 'CC-A / CC-B'); share(111, 22, 4, 'Drum');
    }
    list(6, (k) => mod(7 + k, 20, ['Pitch Bend', 'After Touch', 'Damper', 'JS +Y', 'JS -Y', 'Other CC'][k], 'Receive Filter', bit(k)));
    mod(118, 15, 'Notes', 'Transmit Filter', bit(5));
    mod(13, 19, 'Pitch Bend', 'Transmit Filter', bit(0));
    mod(14, 19, 'CC-A', 'Transmit Filter', bit(1));
    mod(15, 19, 'CC-B', 'Transmit Filter', bit(2));
    mod(16, 20, 'Env1', 'Transmit Filter', bit(7));
    mod(17, 22, 'Env2', 'Transmit Filter', bit(6));
    mod(18, 22, 'Env3', 'Transmit Filter', bit(7));
    for (let i = 0; i < 4; i++) {
      mod(29 + i, 90 + 2 * i, `CC ${i + 1} Number`, 'Transmit CC', { ...pick(['Off', ...list(96, (n) => `CC#${pad(n, 2)}`)], -1) });
      mod(33 + i, 91 + 2 * i, `CC ${i + 1} Value`, 'Transmit CC', { format: (v) => pad(v), help: 'Sent when the KARMA function is switched on' });
    }
  }

  // ---------------------------------------------------------------- PROG 6.4 / COMBI 6.4: RT Parm, Dynamic MIDI, names
  section = 'KARMA RTC';
  for (let k = 0; k < 8; k++) {
    const at = base + 62 + 10 * k;
    const si = 82 + 10 * k;
    const group = `RT Parm ${k + 1}`;
    const row = (d) => RT_PARAMS[d[at]]?.[d[at + 1]];
    const wide = (off, v) => (d) => put16(d, at + off, v(d));
    /** The value the target has now: the first checked module's (RT Parm on: the unit starts there). */
    const current = (d) => {
      const r = row(d);
      if (!r) return 0;
      const m = Math.max(0, [0, 1, 2, 3].slice(0, modules).findIndex((x) => (d[at + 2] >> x) & 1));
      const p = d[at] === PE ? out.find((x) => x.sg === commonSg && x.si === r[3]) : byIndex[m].get(r[3]);
      if (!p) return 0;
      const v = p.get ? p.get(d) : p.size === 2 ? (d[p.offset] << 8) | d[p.offset + 1] : p.bits ? (d[p.offset] >> p.shift) & ((1 << p.bits) - 1) : p.signed ? s8(d[p.offset]) : d[p.offset];
      return Math.max(r[1], Math.min(r[2], v));
    };
    const fresh = (d) => { const r = row(d); wide(4, () => (r ? r[1] : 0))(d); wide(6, () => (r ? r[2] : 0))(d); wide(8, () => current(d))(d); };
    const all = (d) => [[commonSg, si, d[at]], ...(d[at] ? [[commonSg, si + 1, d[at + 1]], ...list(4, (m) => [commonSg, si + 2 + m, (d[at + 2] >> m) & 1])] : []), [commonSg, si + 6, s8(d[at + 3])], [commonSg, si + 8, s16(d, at + 6)], [commonSg, si + 7, s16(d, at + 4)], [commonSg, si + 9, s16(d, at + 8)]];
    const range = (d) => { const r = row(d); return r ? { min: r[1], max: r[2] } : { hidden: true }; };
    const allowed = (g, i) => !(solo && ((g === 1 && i === 0) || (g === 3 && (i === 2 || i === 3))));
    const othersPe = (d) => list(8, (x) => x).some((x) => x !== k && d[base + 62 + 10 * x] === PE);
    const slot = [at, 10];
    common(si, 62 + 10 * k, 'Group', group, {
      max: 6, options: options(RT_GROUPS), relayout: true, owns: slot, get: (d) => d[at],
      set: (d, v) => { if (d[at] === v) return; d[at] = v; d[at + 1] = solo && v === 1 ? 1 : 0; if (!v) d[at + 3] = 255; if (solo && v && v !== PE && !(d[at + 2] & 15)) d[at + 2] |= 1; fresh(d); },
      changes: all, dynamic: (d) => ({ options: options(RT_GROUPS).filter(([v]) => v !== PE || !othersPe(d)) }),
    });
    common(si + 1, 63 + 10 * k, 'Parameter', group, {
      max: 11, relayout: true, owns: slot, get: (d) => d[at + 1], set: (d, v) => { if (d[at + 1] === v) return; d[at + 1] = v; fresh(d); }, changes: all,
      options: options(list(12, (i) => `Parameter ${i + 1}`)),
      dynamic: (d) => (d[at] ? { min: 0, max: RT_PARAMS[d[at]]?.length - 1 || 0, options: (RT_PARAMS[d[at]] || []).map((r, i) => [i, r[0]]).filter(([i]) => allowed(d[at], i)) } : { hidden: true }),
    });
    list(4, (m) => { const p = common(si + 2 + m, 64 + 10 * k, solo ? 'Module On' : `Module ${LETTER[m]}`, group, { ...bit(m), relayout: true, dynamic: (d) => (d[at] && d[at] !== PE ? {} : { hidden: true }) }); if (m) combi(p); });
    common(si + 6, 65 + 10 * k, 'Assign', group, { ...pick(CONTROLS, -1), dynamic: (d) => (d[at] ? {} : { hidden: true }) });
    const inside = (d) => { const [a, b, v] = [4, 6, 8].map((o) => s16(d, at + o)); put16(d, at + 8, Math.max(Math.min(a, b), Math.min(Math.max(a, b), v))); };
    const limit = (i, off, label) => common(si + i, 62 + off + 10 * k, label, group, {
      size: 2, signed: true, min: -8192, max: 8191, format: signed4, dynamic: range, owns: [at + 8, 2], get: (d) => s16(d, at + off), set: (d, v) => { put16(d, at + off, v); inside(d); },
      changes: (d) => [[commonSg, si + i, s16(d, at + off)], [commonSg, si + 9, s16(d, at + 8)]],
    });
    limit(7, 4, 'Min');
    limit(8, 6, 'Max');
    common(si + 9, 70 + 10 * k, 'Value', group, {
      size: 2, signed: true, min: -8192, max: 8191, format: signed4,
      dynamic: (d) => { const r = range(d); if (r.hidden) return r; const [a, b, v] = [4, 6, 8].map((o) => s16(d, at + o)); return { min: Math.min(a, b, v), max: Math.max(a, b, v) }; },
    });
  }
  for (let k = 0; k < 4; k++) {
    const si = 34 + 12 * k;
    const off = 38 + 6 * k;
    const group = `Dynamic MIDI ${k + 1}`;
    common(si + 2, off + 1, 'Source', group, pick(DYN_SOURCES));
    common(si + 3, off + 2, 'Destination', group, pick(DYN_DESTINATIONS));
    combi(common(si, off, 'Input Module', group, { shift: 0, bits: 3, max: 3, options: options(['A', 'B', 'C', 'D']) }));
    list(4, (m) => { const p = common(si + 4 + m, off + 3, solo ? 'Module On' : `Module ${LETTER[m]}`, group, bit(m)); if (m) combi(p); });
    combi(common(si + 8, off + 3, 'Last Triggered', group, bit(4)));
    common(si + 9, off + 3, 'Action', group, { shift: 5, bits: 2, ...pick(DYN_ACTION) });
    common(si + 1, off, 'Polarity', group, { shift: 3, bits: 2, ...pick(DYN_POLARITY) });
    common(si + 11, off + 5, 'Bottom', group, { format: (v) => pad(v) });
    common(si + 10, off + 4, 'Top', group, { format: (v) => pad(v) });
  }
  const names = KNOB_NAMES.map((n, i) => [i, n]);
  list(10, (i) => common(8 + i, 2 + 2 * i, i < 2 ? `SW ${i + 1}` : `Knob ${i - 1}`, 'Names', { size: 2, max: KNOB_NAMES.length - 1, options: names, relayout: true }));
  // the chords the CHORD TRIGGER keys play: no 41 reaches them, so the object goes whole
  for (let k = 0; k < 4; k++) {
    const group = `Chord Trigger ${k + 1}`;
    list(8, (i) => out.push({ key: `${key}c${k}_${i}`, label: `Note ${i + 1}`, section, group, offset: base + 142 + 8 * k + i, size: 1, min: 0, max: 255, sg: -1, generator: false, options: [[255, 'Off'], ...note128()], dynamic: (d) => { const v = d[base + 142 + 8 * k + i]; return v > 127 && v < 255 ? { options: [[255, 'Off'], ...note128(), [v, `[${v}]`]] } : {}; } }));
    out.push({ key: `${key}v${k}`, label: 'Velocity', section, group, offset: base + 174 + k, size: 1, min: 1, max: 127, sg: -1, generator: false, format: (v) => pad(v) });
  }
  for (const p of COMBI_ONLY) Object.assign(p, { hidden: true, generator: false, dynamic: () => ({ hidden: true }) });
  return out;
}
let notes;
const note128 = () => (notes ??= list(128, (n) => [n, noteName(n)]));

/** The bytes of the KARMA block that hold bits no page of the object shows, for the spare bytes' texts. */
export const karmaSections = (object) => (isSolo(object) ? ['KARMA', 'Module', 'KARMA RTC'] : ['KARMA', ...[...LETTER].map((l) => `Module ${l}`), 'KARMA RTC']);

// ------------------------------------------------------------------ UTILITY: modules and scenes
/** "KARMA RT & Panel Setting": the common block without its tempo and time signature. */
const PANEL = [1, 177];
/** Bytes 2 and 3 of a module, its input and output channels, stay in a copy and an initialize. */
const withoutChannels = (d, at, from) => { d.set(from.slice(0, 2), at); d.set(from.slice(4, MODULE), at + 4); };
/** The module bits (A-D) of the RT parameters and dynamic MIDI: `turn` maps each set. */
function mapModules(d, base, turn) {
  for (let k = 0; k < 8; k++) { const o = base + 64 + 10 * k; d[o] = (d[o] & 0xf0) | turn(d[o] & 15); }
  for (let k = 0; k < 4; k++) { const o = base + 41 + 6 * k; d[o] = (d[o] & 0xf0) | turn(d[o] & 15); }
}
/** Copy KARMA Module: src's module `from` into dst's module `to`; panel: its RT parameters, controls and chords too (between
 *  a program, which has module A alone, and a combination or song they then work on the copied module). */
export function copyKarmaModule(dst, object, to, src, srcObject, from, panel) {
  const d = Uint8Array.from(dst);
  const at = moduleAt(srcObject, from);
  withoutChannels(d, moduleAt(object, to), src.slice(at, at + MODULE));
  if (panel) {
    const [a, n] = PANEL;
    d.set(src.slice(KARMA_AT[srcObject] + a, KARMA_AT[srcObject] + a + n), KARMA_AT[object] + a);
    if (isSolo(object) !== isSolo(srcObject)) mapModules(d, KARMA_AT[object], (bits) => (bits & (1 << from) ? 1 << to : 0));
  }
  return d;
}
/** Init KARMA Module: module m as in the initial record, its GE kept with the GE's first values. */
export function initKarmaModule(data, object, m, initial, panel) {
  const d = Uint8Array.from(data);
  const at = moduleAt(object, m);
  const init = Uint8Array.from(initial);
  const n = geOf(object, d, m);
  withoutChannels(d, at, init.slice(at, at + MODULE));
  if (!loadGe(object, d, m, n)) for (let i = 0; i < 16; i++) d.set(data.slice(at + 28 + 4 * i, at + 30 + 4 * i), at + 28 + 4 * i);
  if (panel) d.set(init.slice(KARMA_AT[object] + PANEL[0], KARMA_AT[object] + PANEL[0] + PANEL[1]), KARMA_AT[object] + PANEL[0]);
  return d;
}
const sceneOf = (d, base, s) => [...d.slice(base + 22 + 8 * s, base + 30 + 8 * s), (d[base + 1] >> (2 * s)) & 3];
function putScene(d, base, s, v) { d.set(v.slice(0, 8), base + 22 + 8 * s); d[base + 1] = (d[base + 1] & ~(3 << (2 * s))) | (v[8] << (2 * s)); }
export function copyScene(data, object, from) { const d = Uint8Array.from(data); const b = KARMA_AT[object]; putScene(d, b, 1 - from, sceneOf(d, b, from)); return d; }
export function swapScenes(data, object) { const d = Uint8Array.from(data); const b = KARMA_AT[object]; const [x, y] = [sceneOf(d, b, 0), sceneOf(d, b, 1)]; putScene(d, b, 0, y); putScene(d, b, 1, x); return d; }
