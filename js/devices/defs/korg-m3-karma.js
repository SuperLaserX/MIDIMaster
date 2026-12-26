// Korg M3: the KARMA settings of a program (one module, A), a combination and a song (four modules): the common block with its eight
// scenes, the performance real-time parameters, dynamic MIDI and the note map; in each module the generated effect (GE) and its 32
// real-time parameters on two layers (Master, and the module's own), and the module's own eight scenes. Offsets, ranges and the change
// messages' groups are the OS 2.0.5's; the GEs' names and parameters are in korg-m3-ge.js. docs/devices/korg-m3.md.
import { fromRows, noteName, list, pad, text } from './korg-m50-params.js';
import { cprintf } from './korg-microx-params.js';
import { categories } from './korg-m50-params.js';
import { withLimits } from './korg-m50-limits.js';
import { GE_NAMES, GE_CATEGORY, presetGeParams, CONTROL_NAMES, NOTE_MAPS } from './korg-m3-ge.js';

export const LETTERS = 'ABCD';
const COMMON = 0x6c0, SCENES = 0x8a8, SCENE = 12, NOTE_MAP = 0x908, MODULES = 0x988, MODULE = 0x318, MATRIX = 0x314;
/** In a module: the two layers' real-time parameters, the names of its own switches and sliders, its own scenes. */
const RTP = 0x20, RTP2 = 0x1b4, NAMES = 0x130, OWN_SCENES = 0x150;
/** The bytes that a new GE changes in the unit. */
export const KARMA_BYTES = [COMMON, MODULES + 4 * MODULE];
const GROUP = { program: 0x59, combi: 0, song: 0xbd }; // added to the combination's groups 0D (common), 0E, 0F, 10 + 4 m
const signed = (v) => cprintf('%+05d', v), named = (names, from = 0) => names.map((n, i) => [from + i, n]), ON = named(['Off', 'On']);
const s8 = (v) => (v > 127 ? v - 256 : v), u16 = (d, at) => (d[at] << 8) | d[at + 1], s16 = (d, at) => ((d[at] << 24) >> 16) | d[at + 1], put16 = (d, at, v) => { d[at] = (v >> 8) & 255; d[at + 1] = v & 255; };

// ------------------------------------------------------------------ the unit's texts
const SOURCES = ['Off', 'JS+Y (CC#01)', 'JS-Y (CC#02)', 'Foot Pedal (CC#04)', 'Damper (CC#64)', 'Porta. SW (CC#65)', 'Foot Switch (CC#82)', 'MIDI CC#83', 'Ribbon (CC#16)', 'XY Mode X (CC#118)', 'XY Mode Y (CC#119)', 'XY +X Mod. (CC#85)', 'XY -X Mod. (CC#86)', 'XY +Y Mod. (CC#87)', 'XY -Y Mod. (CC#88)', 'KARMA On/Off', 'KARMA Latch',
  ...['Slider', 'Switch', 'Scene'].flatMap((w) => list(8, (i) => `KARMA ${w} ${i + 1}`)), 'KARMA Scene - Any', ...list(8, (i) => `Pad ${i + 1}`), 'Pad - Any', 'After Touch', 'JS X', 'Short Note', 'Note', 'Note Inside Zone', 'Note Outside Zone', 'White Note', 'Black Note', 'Velocity', 'Velocity Inside Zone', 'Velocity Outside Zone'];
const DESTINATIONS = ['Off', 'RT Params Control', 'Tempo', 'Note/Env Latch', 'Auto Transp On/Off', 'Auto Transp Range', 'Module Stop', 'Melodic Repeat Stop', 'Module & Repeat Stop', 'Module Pause', 'Chord Scan', 'Smart Scan', 'Clock Advance', 'Trigger Notes & Envs', 'Trigger Notes', 'Trigger Env 1', 'Trigger Env 2', 'Trigger Env 3', 'Direct Index', 'D.Index & Module Stop', 'Direct Index 1 Way', 'D.Idx 1 Way & Mdl Stop', 'Buffer Latch'];
const ASSIGN = [[-1, '---'], ...named([...list(8, (i) => `SL${i + 1}`), ...list(8, (i) => `SL${i + 1}s`), ...list(8, (i) => `SW${i + 1}`), ...list(8, (i) => `Dyn${i + 1}`)])];
const GROUPS = ['Off', 'PE', 'Mix', 'Control', 'Trigger', 'Key Zones', 'Random Seeds'], PE = 1;
/** What a performance parameter can move, group by group: [name, lowest, highest, its index in the module (of PE: in the common block)]. */
export const PERFORMANCE = [
  [],
  [['Time Signature', 0, 48, 1]],
  [['Run', 0, 1, 2], ['Transpose', -36, 36, 24], ['Transpose Octave', -36, 36, 24], ['Transpose Octave/5th', -36, 36, 24]],
  [['Force Range', 0, 4, 25], ['Force Range Wrap', 0, 11, 26], ['Root Position', 0, 1, 35], ['Clock Advance Mode', 0, 3, 57], ['Clock Advance Size', 0, 11, 58], ['CA Vel. Sensitivity', 1, 127, 60], ['CA Chord Trigger Mode', 0, 4, 59], ['Note Map Mode', 0, 3, 44], ['Note Map Table', 0, 64, 45], ['Note Map Transpose', -12, 12, 46], ['Note Map Chord Track', 0, 1, 47], ['Note Map Kbd Track', 0, 1, 48]],
  [['Quantize Triggers', 0, 1, 31], ['Quantize Window', 0, 5, 110], ['Delay Start', 0, 25, 28], ['Delay Start ms', 0, 5000, 27], ['Note Trigger', 0, 3, 49], ['Note Latch', 0, 1, 53], ['Update On Release', 0, 1, 32], ...list(3, (i) => [[`Env${i + 1} Trigger`, 0, 3, 50 + i], [`Env${i + 1} Latch`, 0, 4, 54 + i]]).flat(), ['Trigger By Module', 0, 4, 61], ['GE Phrase Length', 0, 100, 62]],
  [['Thru Inside Zone', 0, 1, 29], ['Thru Outside Zone', 0, 1, 30], ['Key Zone Bottom', 0, 127, 8], ['Key Zone Top', 0, 127, 7], ['Transpose In Thru', -36, 36, 67], ['Transpose Out Thru', -36, 36, 68], ['Transpose Oct In Thru', -36, 36, 67], ['Transpose Oct Out Thru', -36, 36, 68], ['Transp Oct/5th In Thru', -36, 36, 67], ['Transp Oct/5th Out Thru', -36, 36, 68]],
  [['Start Seed', -8192, 8191, 77], ['Freeze Loop Length', 0, 32, 81], ['FreezeLoopLength + Reset', 0, 32, 81], ['Retrigger Each Time', 0, 1, 82]],
];

// ------------------------------------------------------------------ generated effects
export const PRESET_GES = GE_NAMES.length, GE_BANK = 128, GE_BANKS = 8;
/** What the page knows of the user GEs, from the unit's answers: number (2176-3199) -> { name, category, params }. */
export const userGes = new Map();
export const geNumber = (n) => (n < PRESET_GES ? pad(n, 4) : `U-${'ABCDEFGH'[(n - PRESET_GES) >> 7]}${pad((n - PRESET_GES) & 127)}`);
export const geName = (n) => GE_NAMES[n] ?? userGes.get(n)?.name ?? '';
/** A GE's 32 parameters [{ name, min, max }], or null for a user GE that was not read yet. */
export const geParams = (n) => presetGeParams(n) ?? userGes.get(n)?.params ?? null;
const geLabel = (n) => `${geNumber(n)} ${geName(n)}`.trimEnd();
function geOptions(T, ctx) {
  const cats = categories(T, ctx, 'ge'), sig = `${cats.join('|')}:${userGes.size}:${userGes.stamp ?? 0}`, was = T.geList;
  if (was?.sig === sig) return was.options;
  const options = list(PRESET_GES + GE_BANK * GE_BANKS, (n) => { const c = GE_CATEGORY[n] ?? userGes.get(n)?.category, cat = c === undefined ? '' : cats[c]?.trim(); return [n, `${geLabel(n)}${cat ? ` · ${cat}` : ''}`]; });
  T.geList = { sig, options };
  return options;
}
export const geOf = (d, m) => u16(d, MODULES + MODULE * m);

/** Lists of the KARMA rows in the tables ('*ge', '*notemap', '*ccx'). */
export const KARMA_LISTS = {
  ge: (T, p) => ({ options: geOptions(T, null), relayout: true, dynamic: (_d, ctx) => ({ options: geOptions(T, ctx) }), reread: KARMA_BYTES, geAt: p.offset, help: 'The unit then sets the GE\'s parameters itself; this page reads them again.' }),
  notemap: () => ({ options: NOTE_MAPS.map((n, i) => [i, `${pad(i, 2)} ${n}`]) }),
  ccx: () => ({ options: [[-1, 'Off'], ...list(96, (n) => [n, `CC#${pad(n, 2)}`])] }),
};

// ------------------------------------------------------------------ parameters
const NOT_IN_PROGRAM = new Set([1, 2, 4, 5, 6, 33, 34, 61, 62, 63, 64, 65, 66, 69, 70, 71, 72, 73, 74, 75, 76, 99, 108, 109]);
const NAME_OPTIONS = CONTROL_NAMES.map((n, i) => [i, n || '(none)']);
const controlName = (d, at) => CONTROL_NAMES[u16(d, at)] ?? '';

/** The KARMA parameters of an object, for korg-m50-params.js's lists. */
export function karmaParams(T, object) {
  const solo = object === 'program', modules = solo ? 1 : 4, add = GROUP[object], key = `${object[0]}k`, out = [];
  const g = { common: 0x0d + add, map: 0x0e + add, scenes: 0x0f + add }, moduleGroup = (m, layer = 0) => 0x10 + 4 * m + layer + add;
  const put = (p) => { out.push(p); return p; };
  /** Which performance parameter moves index i of module m (-1: of the common block): it is set there alone, as on the unit. */
  const movedBy = (d, m, i) => { for (let k = 0; k < 8; k++) { const at = COMMON + 0x64 + 12 * k, r = PERFORMANCE[d[at]]?.[d[at + 1]]; if (r?.[3] === i && (d[at] === PE ? m < 0 : m >= 0 && (d[at + 2] >> m) & 1)) return k + 1; } return 0; };
  const guarded = (p, m) => { const own = p.dynamic; return { ...p, dynamic: (d, ctx) => { const more = own?.(d, ctx) ?? {}, k = movedBy(d, m, p.i); return k ? { ...more, readOnly: true, help: `Perf RTP ${k} moves this: set it there.` } : more; } }; };

  // the common block
  for (const p of fromRows(T.KARMA, { T, prefix: `${key}_`, object, group: add, section: () => 'KARMA' })) if (!(solo && p.i === 5)) put(p.i === 1 ? guarded(p, -1) : p); // (5: whose controls show, a program has one module)
  /** The switches (8) and sliders (8) of a scene: at its first byte. */
  const scene = (section, group, at, gg, s, names, id) => {
    const word = (k) => (d) => { const n = controlName(d, names + 2 * k), w = `${k < 8 ? 'SW' : 'SL'}${(k & 7) + 1}`; return { label: n ? `${w} ${n}` : w }; };
    list(8, (k) => put({ key: `${id}${s}w${k}`, label: `SW${k + 1}`, section, group, offset: at, shift: k, bits: 1, min: 0, max: 1, options: ON, g: gg, i: 8 * s + k, dynamic: word(k) }));
    list(8, (k) => put({ key: `${id}${s}s${k}`, label: `SL${k + 1}`, section, group, offset: at + 1 + k, min: 0, max: 127, format: (v) => pad(v), g: gg, i: 64 + 8 * s + k, dynamic: word(8 + k) }));
  };
  const nameParams = (section, at, gg, first, id) => list(16, (k) => put({ key: `${id}n${k}`, label: `${k < 8 ? 'SW' : 'SL'}${(k & 7) + 1}`, section, group: 'Names', offset: at + 2 * k, size: 2, min: 0, max: CONTROL_NAMES.length - 1, options: NAME_OPTIONS, relayout: true, g: gg, i: first + k }));
  const layer = solo ? '' : 'Master ';
  list(8, (s) => scene('KARMA', `${layer}Scene ${s + 1}`, SCENES + SCENE * s, g.scenes, s, COMMON + 4, `${key}c`));
  list(8, (s) => put({ key: `${key}dt${s}`, label: `Scene ${s + 1}`, section: 'KARMA', group: 'Drum Track Run', offset: 0x8a4, shift: s, bits: 1, min: 0, max: 1, options: ON, g: g.common, i: 206 + s }));
  nameParams('KARMA', COMMON + 4, g.common, 6, `${key}c`);

  // the modules
  const byIndex = [];
  for (let m = 0; m < modules; m++) {
    const L = LETTERS[m], at = MODULES + MODULE * m, section = solo ? 'KARMA Module' : `Module ${L}`, gg = moduleGroup(m), map = byIndex[m] = new Map(), rows = fromRows(T.MODULE, { T, prefix: `${key}${m}_`, object, base: at, group: add + 4 * m, section: () => section });
    for (const p of rows) { map.set(p.i, p); if (!(solo && NOT_IN_PROGRAM.has(p.i))) put(guarded(p, m)); }
    const seed = put(guarded({
      key: `${key}${m}_seed`, label: 'Start Seed', section, group: 'Random Seeds', offset: at + 0x1c, size: 4, min: -2147483648, max: 2147483647, input: 'number', control: 'number', generator: false, whole: true, i: 77, format: (v) => (v ? String(v) : 'Random'),
      get: (d) => ((d[at + 0x1c] << 24) | (d[at + 0x1d] << 16) | (d[at + 0x1e] << 8) | d[at + 0x1f]) | 0, set: (d, v) => { for (let k = 0; k < 4; k++) d[at + 0x1c + k] = (v >>> (24 - 8 * k)) & 255; }, help: '0: a different phrase each time. Any other number gives the same phrase each time.',
    }, m));
    map.set(77, seed);
    // the GE's 32 parameters: the first layer follows the master's controls, the second the module's own
    for (const [base, gl, tab, id] of solo ? [[RTP, 1, 'GE RTP', 'a']] : [[RTP, 1, `GE RTP M-${L}`, 'a'], [RTP2, 2, `GE RTP ${L}`, 'b']]) for (let i = 0; i < 32; i++) {
      const a = at + base + 8 * i, info = (d) => geParams(geOf(d, m))?.[i], common = { section: tab, group: `${tab} ${i + 1}`, g: moduleGroup(m, gl) }, k = `${key}${m}${id}${i}`, ge = { geModule: m };
      const shown = (d, more = {}) => ({ group: `${i + 1} ${info(d)?.name || 'GE Parameter'}`, ...more });
      const range = (d) => { const p = info(d); return p ? { min: Math.min(p.min, p.max), max: Math.max(p.min, p.max) } : { min: -5000, max: 5000 }; };
      const number = { size: 2, signed: true, min: -5000, max: 5000, format: signed };
      const wide = (o) => (d) => { const r = range(d), v = s16(d, a + o); return shown(d, { min: Math.min(r.min, v), max: Math.max(r.max, v) }); };
      put({ ...common, ...ge, ...number, key: `${k}v`, label: 'Value', offset: a + 6, i, dynamic: (d) => { const lo = s16(d, a + 2), hi = s16(d, a + 4), v = s16(d, a + 6); return shown(d, { min: Math.min(lo, hi, v), max: Math.max(lo, hi, v) }); } });
      put({ ...common, ...ge, ...number, key: `${k}l`, label: 'Min', offset: a + 2, i: 32 + i, relayout: true, dynamic: wide(2) });
      put({ ...common, ...ge, ...number, key: `${k}h`, label: 'Max', offset: a + 4, i: 64 + i, relayout: true, dynamic: wide(4) });
      put({ ...common, ...ge, key: `${k}c`, label: 'Assign', offset: a, signed: true, min: -1, max: 31, options: ASSIGN, i: 96 + i, dynamic: (d) => shown(d) });
      put({ ...common, ...ge, key: `${k}p`, label: 'Polarity', offset: a + 1, min: 0, max: 1, options: named(['+', '-']), i: 128 + i, dynamic: (d) => shown(d) });
    }
    if (solo) continue;
    list(8, (s) => put({ key: `${key}${m}x${s}`, label: `Master Scene ${s + 1}`, section, group: 'Scene of the module', offset: at + MATRIX + (s >> 1), shift: s & 1 ? 4 : 0, bits: 3, min: 0, max: 7, options: named(list(8, (n) => `Scene ${n + 1}`)), g: gg, i: 100 + s, help: 'The module\'s scene while this master scene is on, with Link Scenes on.' }));
    list(8, (s) => scene(`GE RTP ${L}`, `${L} Scene ${s + 1}`, at + OWN_SCENES + SCENE * s, moduleGroup(m, 3), s, at + NAMES, `${key}${m}m`));
    nameParams(`GE RTP ${L}`, at + NAMES, gg, 83, `${key}${m}`);
    for (const p of out.slice(-16)) p.group = `${L} Names`;
  }

  // the performance parameters: a new group or parameter starts with its whole range
  const RT = 'KARMA RTC';
  list(8, (k) => {
    const at = COMMON + 0x64 + 12 * k, group = `Perf RTP ${k + 1}`, base = { section: RT, group, g: g.common }, row = (d) => PERFORMANCE[d[at]]?.[d[at + 1]];
    const now = (d) => { const r = row(d); if (!r) return 0; const m = Math.max(0, [0, 1, 2, 3].slice(0, modules).findIndex((x) => (d[at + 2] >> x) & 1)), p = d[at] === PE ? out.find((x) => x.g === g.common && x.i === r[3]) : byIndex[m].get(r[3]); const v = p ? readValue(d, p) : 0; return Math.max(r[1], Math.min(r[2], v)); };
    const fresh = (d) => { const r = row(d); put16(d, at + 4, r ? r[1] : 0); put16(d, at + 6, r ? r[2] : 0); put16(d, at + 8, now(d)); };
    const hide = (d) => (d[at] ? {} : { hidden: true }), limits = (d, o) => { const r = row(d), v = s16(d, at + o); return r ? { min: Math.min(r[1], v), max: Math.max(r[2], v) } : { hidden: true }; };
    const allowed = (d, i) => !(solo && ((d[at] === 2 && i === 0) || (d[at] === 4 && i >= 13)));
    put({ ...base, key: `${key}r${k}g`, label: 'Group', offset: at, min: 0, max: 6, options: named(GROUPS), relayout: true, whole: true, get: (d) => d[at], set: (d, v) => { if (d[at] === v) return; d[at] = v; d[at + 1] = solo && v === 2 ? 1 : 0; fresh(d); }, i: 118 + k });
    put({ ...base, key: `${key}r${k}p`, label: 'Parameter', offset: at + 1, min: 0, max: 14, options: named(list(15, (i) => `Parameter ${i + 1}`)), relayout: true, whole: true, get: (d) => d[at + 1], set: (d, v) => { if (d[at + 1] === v) return; d[at + 1] = v; fresh(d); }, i: 126 + k,
      dynamic: (d) => { const rows = PERFORMANCE[d[at]] ?? []; return rows.length ? { max: rows.length - 1, options: rows.map((r, i) => [i, r[0]]).filter(([i]) => i === d[at + 1] || allowed(d, i)) } : { hidden: true }; } });
    list(modules, (m) => put({ ...base, key: `${key}r${k}m${m}`, label: `Module ${LETTERS[m]}`, offset: at + 2, shift: m, bits: 1, min: 0, max: 1, options: ON, relayout: true, i: 134 + 8 * m + k, dynamic: (d) => (d[at] && d[at] !== PE ? {} : { hidden: true }) }));
    put({ ...base, key: `${key}r${k}a`, label: 'Assign', offset: at + 3, signed: true, min: -1, max: 31, options: ASSIGN, i: 166 + k, dynamic: hide });
    put({ ...base, key: `${key}r${k}y`, label: 'Polarity', offset: at + 2, shift: 4, bits: 3, min: 0, max: 1, options: named(['+', '-']), i: 198 + k, dynamic: hide });
    for (const [label, o, i, id] of [['Min', 4, 174, 'l'], ['Max', 6, 182, 'h'], ['Value', 8, 190, 'v']]) put({ ...base, key: `${key}r${k}${id}`, label, offset: at + o, size: 2, signed: true, min: -8192, max: 8191, format: signed, i: i + k, dynamic: (d) => limits(d, o) });
  });
  list(8, (k) => {
    const at = COMMON + 0x24 + 8 * k, base = { section: RT, group: `Dynamic MIDI ${k + 1}`, g: g.common };
    put({ ...base, key: `${key}d${k}s`, label: 'Source', offset: at + 1, min: 0, max: SOURCES.length - 1, options: named(SOURCES), i: 38 + k });
    put({ ...base, key: `${key}d${k}d`, label: 'Destination', offset: at + 2, min: 0, max: DESTINATIONS.length - 1, options: named(DESTINATIONS), i: 46 + k });
    if (!solo) put({ ...base, key: `${key}d${k}i`, label: 'Input', offset: at, shift: 0, bits: 3, min: 0, max: 3, options: named([...LETTERS]), i: 22 + k, help: 'The module whose input settings are used.' });
    list(modules, (m) => put({ ...base, key: `${key}d${k}m${m}`, label: `Module ${LETTERS[m]}`, offset: at + 3, shift: m, bits: 1, min: 0, max: 1, options: ON, i: 54 + 8 * m + k }));
    if (!solo) put({ ...base, key: `${key}d${k}l`, label: 'Last Triggered', offset: at + 3, shift: 4, bits: 1, min: 0, max: 1, options: ON, i: 86 + k });
    put({ ...base, key: `${key}d${k}a`, label: 'Action', offset: at + 3, shift: 5, bits: 2, min: 0, max: 2, options: named(['Momentary', 'Toggle', 'Continuous']), i: 94 + k });
    put({ ...base, key: `${key}d${k}y`, label: 'Polarity', offset: at, shift: 3, bits: 2, min: 0, max: 3, options: named(['+', '-', '+/-', '-/+']), i: 30 + k });
    put({ ...base, key: `${key}d${k}b`, label: 'Bottom', offset: at + 5, min: 0, max: 127, format: (v) => pad(v), i: 110 + k });
    put({ ...base, key: `${key}d${k}t`, label: 'Top', offset: at + 4, min: 0, max: 127, format: (v) => pad(v), i: 102 + k });
  });
  // the sound's own note map: table 0, "Custom"
  list(128, (n) => put({ key: `${key}n${n}`, label: `Note ${noteName(n)}`, section: 'Note Map', group: 'Custom Note Map', offset: NOTE_MAP + n, signed: true, min: -1, max: 127, options: MAPPED, g: g.map, i: n, mapNote: n }));
  return withLimits(out);
}
const MAPPED = [[-1, 'Remove'], ...list(128, (n) => [n, noteName(n)])];
function readValue(d, p) { if (p.get) return p.get(d); const v = p.size === 2 ? u16(d, p.offset) : d[p.offset]; if (p.bits) return (v >> (p.shift ?? 0)) & ((1 << p.bits) - 1); return p.signed ? (p.size === 2 ? s16(d, p.offset) : s8(v)) : v; }

/** The note map as a grid: a column a note. */
export const noteMapGrid = (params) => ({
  wide: true, note: 'What each note becomes with Note Map Table 00 Custom. Remove: the note does not sound.',
  pattern: () => ({ length: 128, column: 'note', stepLabel: (n) => noteName(n).replace(/-?\d+$/, ' $&'), lanes: [{ label: 'Plays', kind: 'bar', min: -1, max: 127, zero: -1, steps: params.filter((p) => p.mapNote !== undefined), names: Object.fromEntries(MAPPED), hint: 'A note number, -1 to 127. -1: the note is removed.' }] }),
});
/** The tabs of the KARMA pages. */
export const karmaSections = (object) => (object === 'program' ? ['KARMA', 'KARMA Module', 'GE RTP', 'KARMA RTC', 'Note Map'] : ['KARMA', 'KARMA RTC', 'Note Map', ...[...LETTERS].flatMap((l) => [`Module ${l}`, `GE RTP M-${l}`, `GE RTP ${l}`])]).map((k) => ({ key: k, label: k }));

/** Which user GEs the object plays (their names and parameters come from the unit). */
export const usedGes = (object, d) => [...new Set(list(object === 'program' ? 1 : 4, (m) => geOf(d, m)))].filter((n) => n >= PRESET_GES && n < PRESET_GES + GE_BANK * GE_BANKS);
/** The unit's answer to 72 16 (name, category, 32 parameters) -> { name, category, params }. */
export function geInfo(b) {
  return { name: text(b, 0, 32), category: b[0x20] & 0x3f, params: list(32, (i) => { const a = 0x24 + 0x28 * i; return { name: text(b, a, 36), min: s16(b, a + 0x24), max: s16(b, a + 0x26) }; }) };
}
