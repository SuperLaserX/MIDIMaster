// Head Library alias table: one canonical id per feature (an oscillator wave, a filter type, an LFO
// wave, an effect kind) with each maker's name for it, so the same feature is called by its own
// device's name: a JP-8080's "SUPER SAW" is a Virus's "HyperSaw". Canonical ids are the shared synth
// model's names (core/mainlib/common.js: 'saw', 'supersaw', 'lpf', 'sample-hold'...). The names are
// the devices' own screen texts (their definitions' option labels).
//
// The user's own groups (the Head Library's "Equivalents" page, saved as aliases.json in the library
// folder) are merged in with setUserEquivalents(): {kind, id?, names: [...], note?}. With `id`, the
// names are more names of that built-in feature ("Union Saw" = supersaw). Without `id`, the names are
// the same as each other: features the user treats as one (also what "Always use this" in an open
// translation choice adds, e.g. FEEDBACK OSC = SAW).
//
// API (translators, the translation report in devices/patches.js, the Equivalents page):
//   KINDS                                 [[kind, label]]: 'osc-wave', 'filter-type', 'lfo-wave', 'effect-kind',
//                                         'section' (patch sections: VCO = DCO = OSC = Oscillator)
//   sectionWords(label)                   a label in the shared section names ("VCO-1 WAVE" -> "Oscillator-1 WAVE"), or null
//   FEATURES[kind]                        [{id, label, about, names: {<naming>: [names]}, near?: [ids]}]
//   feature(kind, id)                     one entry, or null
//   namingOf(deviceId)                    the naming keys a device's names are under, most specific first
//                                         (a catalog id prefix: 'roland-jp' covers the JP-8000 and JP-8080)
//   ownName(kind, id, deviceId)           the device's own name for a feature ('HyperSaw'), or null
//   nameFor(kind, id, deviceId)           the device's name for a feature ('HyperSaw'), else its label ('Super saw')
//   namesFor(kind, id)                    every known name (built in and the user's)
//   canonicalOf(kind, name, deviceId?)    the feature id of any maker's or the user's name ('Union Saw' -> 'supersaw'),
//                                         a canonical id itself, or null
//   same(kind, a, b)                      two ids or names are the same feature (built in, or the user's equivalents)
//   isNear(kind, a, b)                    close but not the same (double saw and super saw)
//   sameLine(what, kind, a, b, from, to)  "Osc 1 wave: SUPER SAW -> HyperSaw (the same feature)"
//   setUserEquivalents(groups) / userEquivalents()
//   resolveChoice(choice, deviceId?)      the option the user's equivalents pick for an open choice
//                                         ({value, label, group}) or null; choice: {kind, id, wanted, options}
//
// A translator can look a name up instead of keeping a private table:
//   const id = canonicalOf('osc-wave', 'SUPER SAW')          // 'supersaw'
//   const shown = nameFor('osc-wave', 'supersaw', 'access-virus-ti2')  // 'HyperSaw'

export const KINDS = [
  ['osc-wave', 'Oscillator wave'],
  ['filter-type', 'Filter type'],
  ['lfo-wave', 'LFO wave'],
  ['effect-kind', 'Effect'],
  ['section', 'Patch section'],
];
export const KIND_LABEL = Object.fromEntries(KINDS);

// Naming keys (catalog id prefixes)
const JP = 'roland-jp';
const VS = 'roland-vsynth-xt';
const VC1 = 'roland-vsynth-xt-vc1';
const S8 = 'roland-system8';
const JV = 'roland-jv2080';
const M1 = 'korg-m1';
const VIRUS = 'access-virus';
const NOVA = 'novation';
const MATRIX = 'oberheim-matrix';
const K2 = 'kurzweil-k2000';
const TG = 'yamaha-tg33';
const K1 = 'kawai-k1';
const K3 = 'kawai-k3';
const K4 = 'kawai-k4';
// names every maker uses alike (no device id starts with it)
const ANY = 'any';

/** Who uses a naming key's names (the Equivalents page's built-in table). */
export const NAMING_LABEL = {
  [JP]: 'JP-8000 / JP-8080', [VS]: 'V-Synth XT', [VC1]: 'VC-1 (D-50)', [S8]: 'SYSTEM-8', [`${S8}-jupiter8`]: 'Jupiter-8 plug-out',
  [`${S8}-jupiter4`]: 'Jupiter-4 plug-out', [JV]: 'JV-2080', [M1]: 'M1', [VIRUS]: 'Virus', [NOVA]: 'Nova family', [MATRIX]: 'Matrix-1000', [K2]: 'K2000', [TG]: 'TG33', [K1]: 'K1 family', [K3]: 'K3 / K3m', [K4]: 'K4 / K4r',
  [ANY]: 'Any instrument',
};

const f = (id, label, about, names, near) => ({ id, label, about, names, ...(near ? { near } : {}) });

export const FEATURES = {
  'osc-wave': [
    f('saw', 'Saw', 'Sawtooth wave.', { [JP]: ['SAW'], [VS]: ['SAW'], [VC1]: ['SAW'], [S8]: ['SAW', 'Saw'], [JV]: ['JP-8 Saw A', 'Synth Saw 1'], [M1]: ['Saw Wave'], [VIRUS]: ['Saw'], [NOVA]: ['Saw'], [MATRIX]: ['Wave (Waveshape 0)'], [K2]: ['Sawtooth', 'SAW', 'SAW+'], [TG]: ['OSC:Saw 1', 'OSC 1:Saw 1'], [K1]: ['SAW 19'], [K3]: ['Sawtooth'], [K4]: ['SAW 1'] }, ['ramp', 'juno', 'hq-saw', 'la-saw']),
    f('supersaw', 'Super saw', 'Several detuned saws in one oscillator.', { [JP]: ['SUPER SAW'], [VS]: ['SUPER-SAW'], [S8]: ['Super Saw', 'SAW2'], [VIRUS]: ['HyperSaw'] }, ['double-saw']),
    f('double-saw', 'Double saw', 'Two detuned saws in one oscillator.', { [NOVA]: ['Double saw'] }, ['supersaw']),
    f('square', 'Square', 'Square wave (pulse width 50%).', { [JP]: ['SQUARE'], [VS]: ['SQUARE'], [VC1]: ['SQU'], [S8]: ['SQR', 'Square', 'Super Square', 'SQR2'], [JV]: ['JP-8 SquareA', 'Synth Square'], [M1]: ['SquareWave'], [VIRUS]: ['Pulse'], [NOVA]: ['Square'], [MATRIX]: ['Pulse'], [K2]: ['Square Wave', 'SQUARE'], [TG]: ['OSC:Square 1', 'OSC 1:Square'], [K1]: ['SQUARE 5'], [K3]: ['Square'], [K4]: ['SQUARE'] }, ['pulse', 'hq-square', 'la-square']),
    f('pulse', 'Pulse', 'A narrower or modulated pulse (PWM).', { [JV]: ['Synth Pulse1'], [M1]: ['25% Pulse', '10% Pulse'], [`${S8}-jupiter8`]: ['PWM'], [`${S8}-jupiter4`]: ['PWM'], [TG]: ['OSC:Pulse 1'], [K4]: ['PULSE'] }, ['square']),
    f('triangle', 'Triangle', 'Triangle wave.', { [JP]: ['TRIANGLE'], [VS]: ['TRIANGLE'], [S8]: ['TRI', 'Triangle', 'Super Triangle', 'TRI2'], [JV]: ['Triangle'], [M1]: ['DWGS TRI'], [VIRUS]: ['Triangle', 'Tri'], [MATRIX]: ['Wave (Waveshape 63)'], [K2]: ['Triangle Wave'], [TG]: ['OSC:Tri'], [K1]: ['TRIANGLE'], [K4]: ['TRIANGLE'] }, ['triangle-mod']),
    f('sine', 'Sine', 'Sine wave.', { [VS]: ['SINE'], [S8]: ['SIN', 'Sine'], [JV]: ['Sine'], [M1]: ['DWGS Sine'], [VIRUS]: ['Sine', 'Sin'], [K2]: ['Sine Wave', 'SINE', 'SINE+'], [TG]: ["OSC:Sin8'", "OSC 1:Sin 8'"], [K1]: ['SIN 1st'], [K3]: ['Sine'], [K4]: ['SIN 1ST'] }),
    f('noise', 'Noise', 'White noise.', { [JP]: ['NOISE'], [VS]: ['NOISE'], [S8]: ['NOISE'], [JV]: ['White Noise'], [MATRIX]: ['Noise'], [K2]: ['NOISE+'], [TG]: ['Synth:Noise 1', 'OSC 1:Noise 1'], [K1]: ['WHITE NOISE LOOP'], [K3]: ['White noise'], [K4]: ['NOISE'] }),
    f('triangle-mod', 'Triangle mod', 'JP-8000 triangle with its own modulation.', { [JP]: ['TRIANGLE MOD'] }, ['triangle']),
    f('feedback', 'Feedback oscillator', 'An oscillator fed back into itself.', { [JP]: ['FEEDBACK OSC'], [VS]: ['FBACK-OSC'] }),
    f('xmod', 'Cross-mod oscillator', 'Two oscillators modulating each other.', { [VS]: ['X-MOD-OSC'] }),
    f('ramp', 'Ramp', 'The V-Synth\'s ramp wave.', { [VS]: ['RAMP'] }, ['saw']),
    f('juno', 'Juno wave', 'The V-Synth\'s Juno-style wave.', { [VS]: ['JUNO'] }, ['saw']),
    f('hq-saw', 'HQ saw', 'The V-Synth\'s high-quality saw.', { [VS]: ['HQ-SAW'] }, ['saw']),
    f('hq-square', 'HQ square', 'The V-Synth\'s high-quality square.', { [VS]: ['HQ-SQUARE'] }, ['square']),
    f('la-saw', 'LA saw', 'The V-Synth\'s D-50 style saw.', { [VS]: ['LA-SAW'] }, ['saw']),
    f('la-square', 'LA square', 'The V-Synth\'s D-50 style square.', { [VS]: ['LA-SQUARE'] }, ['square']),
  ],
  'filter-type': [
    f('lpf', 'Low pass', 'Lets the lows through.', { [JP]: ['LPF'], [JV]: ['LPF'], [VS]: ['LP24', 'LP12'], [VC1]: ['TVF'], [S8]: ['LPF -24dB', 'LPF -18dB', 'LPF -12dB'], [VIRUS]: ['Low Pass', 'Analog 4 Pole', 'Analog 3 Pole', 'Analog 2 Pole', 'Analog 1 Pole', 'LP'], [NOVA]: ['LPF', 'Res LPF'], [M1]: ['VDF'], [MATRIX]: ['VCF'], [K2]: ['4POLE LOPASS W/SEP', '2POLE LOWPASS', 'LOPASS', 'LOPAS2', 'LP2RES', 'LPCLIP', 'LPGATE'] }),
    f('hpf', 'High pass', 'Lets the highs through.', { [JP]: ['HPF'], [JV]: ['HPF'], [VS]: ['HP24', 'HP12'], [S8]: ['HPF -24dB', 'HPF -18dB', 'HPF -12dB'], [VIRUS]: ['High Pass', 'HP'], [NOVA]: ['HPF', 'Res HPF'], [K2]: ['4POLE HIPASS W/SEP', 'HIPASS', 'HIPAS2'] }),
    f('bpf', 'Band pass', 'Lets a band around the cutoff through.', { [JP]: ['BPF'], [JV]: ['BPF'], [VS]: ['BP24', 'BP12'], [VIRUS]: ['Band Pass', 'BP'], [NOVA]: ['BPF', 'Res BPF'], [K2]: ['BANDPASS FILT', 'BAND2', 'TWIN PEAKS BANDPASS'] }, ['peak']),
    f('notch', 'Notch', 'Cuts a band around the cutoff (band stop).', { [VS]: ['NOTCH24', 'NOTCH12'], [VIRUS]: ['Band Stop', 'BS'], [NOVA]: ['Notch'], [K2]: ['NOTCH FILTER', 'NOTCH2', 'DOUBLE NOTCH W/SEP'] }),
    f('peak', 'Peak', 'Boosts a band around the cutoff.', { [JV]: ['PKG'], [VS]: ['PEAK24', 'PEAK12'] }, ['bpf']),
  ],
  'lfo-wave': [
    f('triangle', 'Triangle', '', { [JP]: ['TRI'], [JV]: ['TRI'], [VS]: ['TRI'], [VC1]: ['TRI'], [S8]: ['TRI', 'Triangle'], [VIRUS]: ['Triangle'], [NOVA]: ['Triangle'], [M1]: ['TRIANGLE'], [MATRIX]: ['Triangle'], [K2]: ['Triangle', '+Triangle'], [TG]: ['Triangle'] }),
    f('sine', 'Sine', '', { [JV]: ['SIN'], [VS]: ['SIN'], [S8]: ['SIN', 'Sine'], [VIRUS]: ['Sine'], [K2]: ['Sine', '+Sine'] }, ['triangle']),
    f('saw', 'Saw up', '', { [JP]: ['SAW'], [JV]: ['SAW'], [VS]: ['SAW'], [VC1]: ['SAW'], [S8]: ['SAW', 'Saw'], [VIRUS]: ['Sawtooth'], [NOVA]: ['Saw'], [M1]: ['SAW UP'], [MATRIX]: ['Up saw'], [K2]: ['Rise Saw', '+Rise Saw'], [TG]: ['Saw up'] }, ['saw-down']),
    f('saw-down', 'Saw down', '', { [M1]: ['SAW DOWN'], [MATRIX]: ['Down saw'], [S8]: ['SAW(INV)'], [K2]: ['Fall Saw', '+Fall Saw'], [TG]: ['Saw down'] }, ['saw']),
    f('square', 'Square', '', { [JP]: ['SQR'], [JV]: ['SQR'], [VS]: ['SQR'], [VC1]: ['SQU'], [S8]: ['SQR', 'Square'], [VIRUS]: ['Square'], [NOVA]: ['Square'], [M1]: ['SQUARE'], [MATRIX]: ['Square'], [K2]: ['Square', '+Square'], [TG]: ['Square'] }),
    f('sample-hold', 'Sample and hold', 'A random step on each cycle.', { [JP]: ['S/H'], [JV]: ['S&H'], [VS]: ['S&H'], [S8]: ['S&H', 'RND S&H', 'Sample & Hold'], [VIRUS]: ['S&H'], [NOVA]: ['S/H'], [MATRIX]: ['Random'], [TG]: ['S/H'] }, ['random', 'sample-glide']),
    f('sample-glide', 'Sample and glide', 'Random steps with glides between them.', { [VIRUS]: ['S&G'] }, ['sample-hold']),
    f('random', 'Random', 'A smooth random wave.', { [JV]: ['RND'], [VS]: ['RND'], [VC1]: ['RND'], [S8]: ['RND', 'Random'] }, ['sample-hold']),
    f('trapezoid', 'Trapezoid', '', { [JV]: ['TRP'], [VS]: ['TRP'] }, ['triangle']),
    f('chaos', 'Chaos', '', { [JV]: ['CHS'], [VS]: ['CHS'] }, ['random']),
  ],
  'effect-kind': [
    f('reverb', 'Reverb', 'Halls, rooms, plates.', {}),
    f('delay', 'Delay', 'Echoes.', {}),
    f('chorus', 'Chorus', 'Chorus and ensemble.', {}, ['flanger']),
    f('flanger', 'Flanger', '', {}, ['chorus', 'phaser']),
    f('phaser', 'Phaser', '', {}, ['flanger']),
    f('tremolo', 'Tremolo / auto pan', '', {}),
    f('rotary', 'Rotary speaker', '', {}, ['chorus']),
    f('distortion', 'Distortion', 'Overdrive, distortion, fuzz, amp.', {}),
    f('eq', 'EQ / filter', 'EQ, enhancer, wah, filter.', {}),
  ],
  // the sections of a patch (the cards of an editor page): one part of the sound by any maker's word for it.
  // The user (2026-11-30): "a VCO should map to a DCO should map to an Oscillator -- all mean the same thing"
  section: [
    f('oscillator', 'Oscillator', 'A sound source, voltage controlled (VCO), digitally controlled (DCO) or digital.', { [ANY]: ['VCO', 'DCO', 'OSC', 'Osc', 'Oscillator'] }),
  ],
};

/**
 * A parameter or section label with its section words in the shared names ("VCO-1 WAVE" -> "Oscillator-1 WAVE",
 * "OSC3 EXT IN" -> "Oscillator 3 EXT IN"), so labels of different makers can be searched and compared alike; null
 * when it holds no section word. A word is a section word when the alias table (or the user's Equivalents) makes it
 * one, digits after it kept as the section's number.
 */
export function sectionWords(label) {
  let changed = false;
  const out = String(label ?? '').split(/([^A-Za-z0-9]+)/).map((tok) => {
    const m = tok.match(/^([A-Za-z]+)(\d*)$/);
    const id = m && canonicalOf('section', m[1]);
    if (!id) return tok;
    changed = true;
    return `${feature('section', id).label}${m[2] ? ` ${m[2]}` : ''}`;
  }).join('');
  return changed ? out : null;
}

// effect type names of any maker -> kind, the first rule that matches (as translate-helpers.js effectKind)
const EFFECT_RULES = [
  // early reflections ("E.R.", "ER 1"), not the "er" ending a word ("HYPER CHORUS")
  ['reverb', /HALL|ROOM|REVERB|PLATE|STAGE|\bE\.?\s?R(EF)?\b|EARLY|AMBIEN|GATE|CHAMBER/],
  ['delay', /DELAY|ECHO|DLY/],
  ['flanger', /FLANG/],
  ['phaser', /PHAS/],
  ['tremolo', /TREM|PAN/],
  ['rotary', /ROTAR|LESLIE/],
  ['distortion', /DIST|OVER|DRIVE|FUZZ|AMP\b|CRUSH/],
  ['eq', /EQ|ENHAN|EXCIT|FILTER|WAH/],
  ['chorus', /CHORUS|ENSEMBLE|SYMPH|DIMENS|SPACE|CE-1/],
];

// ------------------------------------------------------------------ lookups
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const byKind = (kind) => FEATURES[kind] || [];

/** The entry of a feature, or null. */
export const feature = (kind, id) => byKind(kind).find((x) => x.id === id) || null;

// naming keys that name only that device, not the ids starting with it (the V-Synth XT's VC-1 and
// VC-2 are other instruments)
const EXACT = new Set([VS]);
// devices that use another device's names (the V-Synth keyboard and the GT have the XT's V-Synth engine)
const SAME_NAMES = { 'roland-vsynth': VS, 'roland-vsynth-gt': VS, 'roland-varios-8': VS };

/** The naming keys whose names apply to device `deviceId`, most specific first. */
export function namingOf(deviceId) {
  if (!deviceId) return [];
  deviceId = SAME_NAMES[deviceId] || deviceId;
  const keys = new Set();
  for (const list of Object.values(FEATURES)) for (const x of list) for (const k of Object.keys(x.names)) keys.add(k);
  return [...keys].filter((k) => deviceId === k || (!EXACT.has(k) && deviceId.startsWith(k))).sort((a, b) => b.length - a.length);
}

/** The device's own name for a feature, or null when the table has none for that device. */
export function ownName(kind, id, deviceId) {
  const x = feature(kind, id);
  if (!x) return null;
  for (const k of namingOf(deviceId)) if (x.names[k]?.length) return x.names[k][0];
  return null;
}

/** The device's own name for a feature, else the feature's label (or the id itself when unknown). */
export function nameFor(kind, id, deviceId) {
  const x = feature(kind, id);
  if (!x) return String(id ?? '');
  return ownName(kind, id, deviceId) ?? x.label;
}

/** Every known name of a feature: the label, each maker's names and the user's. */
export function namesFor(kind, id) {
  const x = feature(kind, id);
  const out = x ? [x.label, ...Object.values(x.names).flat()] : [];
  for (const g of userGroups) if (g.kind === kind && g.id === id) out.push(...g.names);
  return [...new Set(out)];
}

// built-in name index per kind: normalized name -> id (the first feature naming it)
let index = null;
function builtIn() {
  if (index) return index;
  index = {};
  for (const [kind, list] of Object.entries(FEATURES)) {
    const m = (index[kind] = new Map());
    for (const x of list) {
      for (const n of [x.id, x.label]) if (!m.has(norm(n))) m.set(norm(n), x.id);
    }
    for (const x of list) for (const names of Object.values(x.names)) for (const n of names) if (!m.has(norm(n))) m.set(norm(n), x.id);
  }
  return index;
}

/**
 * The feature id of a name (any maker's, the user's, or an id), or null. With `deviceId` that
 * device's own names win (the Virus's "Pulse" is its square; the M1's "25% Pulse" a pulse).
 */
export function canonicalOf(kind, name, deviceId = null) {
  if (name === null || name === undefined || name === '') return null;
  const n = norm(name);
  if (deviceId) {
    for (const k of namingOf(deviceId)) for (const x of byKind(kind)) if ((x.names[k] || []).some((y) => norm(y) === n)) return x.id;
  }
  const hit = builtIn()[kind]?.get(n);
  if (hit) return hit;
  for (const g of userGroups) {
    if (g.kind !== kind || !g.names.some((y) => norm(y) === n)) continue;
    if (g.id) return g.id;
    for (const y of g.names) { const id = builtIn()[kind]?.get(norm(y)); if (id) return id; }
  }
  if (kind === 'effect-kind') {
    const u = String(name).toUpperCase();
    for (const [id, re] of EFFECT_RULES) if (re.test(u)) return id;
  }
  return null;
}

/** The ids the user's groups make one with `id` (itself included). */
function linkedIds(kind, id) {
  const out = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const g of userGroups) {
      if (g.kind !== kind) continue;
      const ids = new Set([g.id, ...g.names.map((y) => builtIn()[kind]?.get(norm(y)) || `name:${norm(y)}`)].filter(Boolean));
      if (![...ids].some((x) => out.has(x))) continue;
      for (const x of ids) if (!out.has(x)) { out.add(x); grew = true; }
    }
  }
  return out;
}

const idOf = (kind, v) => (feature(kind, v) ? v : canonicalOf(kind, v) || `name:${norm(v)}`);

/** True when a and b (ids or names) are the same feature, built in or by the user's equivalents. */
export function same(kind, a, b) {
  if (a === undefined || b === undefined || a === null || b === null) return false;
  const x = idOf(kind, a);
  const y = idOf(kind, b);
  return x === y || linkedIds(kind, x).has(y);
}

/** True when a and b are close (the table's `near`) without being the same. */
export function isNear(kind, a, b) {
  const x = feature(kind, idOf(kind, a));
  return !!x?.near?.includes(idOf(kind, b));
}

/**
 * A report line for a value that arrived as the same feature under another name:
 * "Osc 1 wave: SUPER SAW -> HyperSaw (the same feature)". a / b: the source's and the target's
 * feature ids (or shown names), from / to: their device ids. Null when both names are the same.
 */
export function sameLine(what, kind, a, b, from, to) {
  const builtin = idOf(kind, a) === idOf(kind, b);
  // the same built-in feature: only worth a line when both devices have their own (different) names for it
  if (builtin && (!ownName(kind, a, from) || !ownName(kind, b, to))) return null;
  const shownA = feature(kind, a) ? nameFor(kind, a, from) : String(a);
  const shownB = feature(kind, b) ? nameFor(kind, b, to) : String(b);
  if (builtin && norm(shownA) === norm(shownB)) return null;
  return `${what}: ${shownA} -> ${shownB} (${builtin ? 'the same feature' : 'the same in your equivalents'})`;
}

// ------------------------------------------------------------------ the user's equivalents
let userGroups = [];

/** Clean groups: [{kind, id?, names: [non-empty unique], note?}] with a known kind and 1+ names (2+ without id). */
export function cleanGroups(groups) {
  const out = [];
  for (const g of Array.isArray(groups) ? groups : []) {
    if (!g || (!FEATURES[g.kind] && g.kind !== 'other')) continue;
    const names = [...new Set((g.names || []).map((s) => String(s).trim()).filter(Boolean))];
    const id = g.id && feature(g.kind, g.id) ? g.id : null;
    if (!names.length || (!id && names.length < 2)) continue;
    out.push({ kind: g.kind, ...(id ? { id } : {}), names, ...(g.note ? { note: String(g.note) } : {}) });
  }
  return out;
}

/** Set the user's groups (aliases.json `groups`); every lookup uses them at once. */
export function setUserEquivalents(groups) { userGroups = cleanGroups(groups); }
export const userEquivalents = () => userGroups.map((g) => ({ ...g, names: [...g.names] }));

/** The aliases.json document for a list of groups. */
export const aliasesDoc = (groups) => ({ format: 'midimaster-aliases', version: 1, groups: cleanGroups(groups) });

/**
 * The option the user's equivalents choose for an open translation choice, or null.
 * choice: {kind, id?, wanted, options: [[value, label]]}. A group that holds the wanted name (or the
 * wanted feature) and one of the options' names (or features) decides it.
 */
export function resolveChoice(choice, deviceId = null) {
  const kind = choice?.kind || 'other';
  const wanted = [choice?.wanted, choice?.id].filter((x) => x !== undefined && x !== null && x !== '');
  if (!wanted.length || !choice.options?.length) return null;
  for (const g of userGroups) {
    if (g.kind !== kind) continue;
    const names = new Set(g.names.map(norm));
    // the features the group's names are (a group of plain names has none)
    const ids = new Set([g.id, ...g.names.map((y) => canonicalOf(kind, y))].filter(Boolean));
    const has = (v, dev) => names.has(norm(v)) || ids.has(feature(kind, v) ? v : canonicalOf(kind, v, dev));
    if (!wanted.some((w) => has(w, null))) continue;
    for (const [value, label] of choice.options) if (has(label, deviceId)) return { value, label, group: g };
  }
  return null;
}

/** The kind of an effect type name (any maker's naming): 'reverb', 'delay', 'chorus'... or 'other'. */
export const effectKind = (name) => canonicalOf('effect-kind', name) || 'other';
