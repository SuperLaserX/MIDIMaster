// Twisted Electrons TWISTfm: the controls of its sound and its settings, with the texts of its display. The bytes:
// -twistfm-data.js; docs/devices/twisted-electrons-twistfm.md.

import * as M from './twisted-electrons-twistfm-data.js';

const { AT } = M;
const list = (names, from = 0) => names.map((n, i) => [i + from, n]);
const OFF_ON = list(['Off', 'On']);
const numbers = (a, b, f = String) => Array.from({ length: b - a + 1 }, (_, i) => [a + i, f(a + i)]);
/** A byte shown as 0 to `max`, as the display does it; a typed number gives the lowest byte that shows it. */
const shown = (max) => ({ format: (v) => String(Math.floor((v * max) / 255)), parse: (t) => { const n = Number(t); return Number.isFinite(n) ? Math.max(0, Math.min(255, Math.ceil((Math.max(0, Math.min(max, Math.round(n))) * 255) / max))) : null; } });

const plain = (key, label, p, more = {}) => { const [min, max] = M.limits(p); return { key, label, offset: p, min, max, param: p, ...(max === 1 && min === 0 && !more.options ? { options: OFF_ON, control: 'switch' } : {}), ...more }; };
/** A fader byte the display and the chip read in 2^shift steps: the bits below stay until it is moved. */
const fader = (key, label, p, shift, more = {}) => ({ key, label, offset: p, min: 0, max: 255 >> shift, param: p, control: 'fader', get: (d) => d[p] >> shift, set: (d, v) => { d[p] = v << shift; }, ...more });
const knob = (key, label, p, max = 99, more = {}) => plain(key, label, p, { control: 'knob', ...shown(max), ...more });
/** One bit of a byte. */
const bit = (key, label, p, n, more = {}) => ({ key, label, offset: p, min: 0, max: 1, param: p, options: OFF_ON, control: 'switch', get: (d) => (d[p] >> n) & 1, set: (d, v) => { d[p] = (d[p] & ~(1 << n)) | (v << n); }, ...more });

/** The clock divisions, longest first, as the display names them ("/15" is a whole note over 1.5). */
export const DIVISIONS = ['4 bars', '2 bars', '1 bar', '1/1.5 (/15)', '1/2', '1/3', '1/4', '1/6', '1/8', '1/12', '1/16', '1/32'];
const division = (v, max) => Math.floor((v * 11) / max);
const CLOCKED = 'A note length: Sync is on.';
/** A rate: a number, or a note length while its Sync is on. */
const rate = (key, label, p, sync, more = {}) => { const max = M.limits(p)[1]; return plain(key, label, p, { control: 'knob', ...(max === 255 ? shown(99) : {}), ...more, dynamic: (d) => (d[sync] ? { format: (v) => DIVISIONS[division(v, max)], parse: undefined, help: CLOCKED } : {}) }); };
/** An envelope time: as a note length the longest is at the top. */
const time = (key, label, p, sync, more = {}) => fader(key, label, p, 0, { ...more, format: (v) => String(v >> 4), parse: (t) => { const n = Number(t); return Number.isFinite(n) ? Math.max(0, Math.min(15, Math.round(n))) << 4 : null; },
  dynamic: (d) => (d[sync] ? { format: (v) => DIVISIONS[11 - division(v, 255)], parse: undefined, help: CLOCKED } : {}) });

export const WAVES = ['Sine (SINE)', 'Half sine (HSIN)', 'Absolute sine (+SIN)', 'Pulse sine (SAW)', 'Even sine (ASIN)', 'Even absolute sine (CAML)', 'Square (SQR1)', 'Derived square (SQR2)'];
export const VOICE_MODES = ['Poly 8 (POL8)', 'Unison (UNIS)', '4 voices in stereo pairs (4x2)', '2 voices of four (2x4)', 'Mono (MONO)', 'Wide 8 (WID8)', 'Round robin (ROBI)'];
export const FILTERS = ['Low pass 4 (LP4)', 'Low pass 3 (LP3)', 'Low pass 2 (LP2)', 'Low pass 1 (LP1)', 'Band pass 4 (BP4)', 'Band pass 2 (BP2)', 'Notch', 'Phase', 'High pass 1 (HP1)', 'High pass 2 (HP2)', 'High pass 3 (HP3)', 'High pass 2 + low pass (H2+L)', 'High pass 3 + low pass (H3+L)', 'Notch + low pass (NO+L)', 'Phase + low pass (PH+L)'];
const FILTER_FROM = [0, 27, 43, 59, 75, 92, 108, 123, 139, 155, 172, 188, 204, 220, 235];
export const LFO_WAVES = ['Triangle (TRI)', 'Saw (SAW)', 'Ramp (RAMP)', 'Rectangle (RECT)', 'Noise (NOIZ)', 'User 1 (USR1)', 'User 2 (USR2)', 'User 3 (USR3)', 'Velocity (VEL)', 'Mod wheel (MOD)', 'CC74 / MPE Y (CC74, MPEY)'];
const LFO_WAVE_FROM = LFO_WAVES.map((_, i) => Math.ceil((i * 255) / 10));
const ALGO1_FROM = [0, 59, 117, 175, 233], ALGO2_FROM = [0, 128];
export const SCALES = ['Off', 'Major (MAJR)', 'Minor (MINR)', 'Dorian (DORI)', 'Lydian (LYDI)', 'Mixolydian (MIXO)', 'Blues (BLUE)', 'Melodic minor (MELm)', 'Harmonic minor (HARm)', 'Gypsy (GYPS)', 'Whole tone (DEBU)', 'Major pentatonic (PNTM)', 'Minor pentatonic (PNTm)', 'Phrygian (PHRY)', 'Locrian (LOCR)', 'Diminished (DIMI)', 'Hungarian minor (HUNG)', 'Neapolitan minor (NEAP)', 'Double harmonic (DBLH)', 'Altered (ALTR)', 'Persian (PERS)', 'Enigmatic (ENIG)'];
export const CHORDS = ['Off', 'Minor triad (minT)', 'Minor 7th (min7)', 'Minor 9th (min9)', 'Major triad (majT)', 'Major 7th (maj7)', 'Major 9th (maj9)', 'Suspended 7th (7sus)', 'House (Hous)', 'Power chord (POWr)', 'Debussy (Debu)', 'Noir'];
const NOTES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
export const ARP_MODES = ['Up', 'Down', 'Up and down (UP/D)', 'Random (RAND)', 'Walk', 'Converge (CONV)', 'Diverge (DIVE)', 'As played (PLAY)', 'Stutter (STUT)', 'All together (ALL)', 'Fugue (FUGE)'];
const LAYERS = list(['Both', 'Layer 1 (1-4)', 'Layer 2 (5-6)']);
const POLARITY = list(['Positive (POS)', 'Negative (NEG)']);

/** A byte read in unequal steps: `from` holds the first byte of each, the step's middle is what a choice sends. */
const stepped = (key, label, p, from, names, more = {}) => ({ key, label, offset: p, min: 0, max: from.length - 1, param: p, options: list(names), control: 'list',
  get: (d) => { let i = from.length - 1; while (i && d[p] < from[i]) i--; return i; }, set: (d, v) => { d[p] = v === from.length - 1 && from[v] === 255 ? 255 : Math.floor((from[v] + (from[v + 1] ?? 256) - 1) / 2); }, ...more });

// ------------------------------------------------------------------ the operators
/** The operators in panel order: level, feedback, wave, multiple, envelope. */
export const OPS = [
  { level: 2, feedback: 3, wave: 4, mult: 5, env: [6, 7, 8, 9] }, { level: 10, wave: 11, mult: 12, env: [13, 14, 15, 16] }, { level: 17, wave: 18, mult: 19, env: [20, 21, 22, 23] },
  { level: 24, wave: 25, mult: 26, env: [27, 28, 29, 30] }, { level: 32, feedback: 33, wave: 34, mult: 36, env: [37, 38, 39, 40] }, { level: 41, wave: 42, mult: 43, env: [44, 45, 46, 47] },
];
export const LOOPS = ['Off', 'Free (FREE)', 'Synced (SYNC)'];
const opParams = (o, i) => {
  const n = i + 1, s = { section: `op${n}` }, k = (x) => `op${n}${x}`, g = (x) => ({ ...s, group: `OP${n} ${x}` });
  return [
    fader(k('level'), 'Level', o.level, 2, g('Sound')),
    ...(o.feedback ? [fader(k('feedback'), 'Feedback', o.feedback, 5, g('Sound'))] : []),
    fader(k('wave'), 'Waveform', o.wave, 5, { ...g('Sound'), control: 'list', options: list(WAVES) }),
    { key: k('mult'), label: 'Multiple', offset: o.mult, min: 0, max: 12, param: o.mult, ...g('Sound'), control: 'list', options: list(M.MULTIPLES.map((m) => (m === 0.5 ? '1/2' : String(m)))), get: (d) => M.multiple(d, o.mult, n), set: (d, v) => M.setMultiple(d, o.mult, n, v) },
    ...['Attack', 'Decay', 'Sustain', 'Release'].map((l, j) => fader(k(l.toLowerCase()), l, o.env[j], 4, { ...g('Envelope'), help: j === 2 ? 'Higher is louder.' : 'Higher is slower.' })),
    { key: k('loop'), label: 'Loop', offset: 140, min: 0, max: 2, param: 140, ...g('Envelope'), options: list(LOOPS), control: 'list', get: (d) => ((d[140] >> i) & 1 ? 1 + ((d[0] >> i) & 1) : 0),
      set: (d, v) => { const b = 1 << i; d[140] = v ? d[140] | b : d[140] & ~b; d[0] = v === 2 ? d[0] | b : d[0] & ~b; } },
    bit(k('ddec'), 'Double decay (DDEC)', 199, i, { ...g('Envelope'), help: 'The level falls on after the decay in place of holding at the sustain level.' }),
    plain(k('ksl'), 'Level scaling (KSL)', 178 + i, { ...g('Keyboard'), control: 'list', options: list(['0', '1 (3 dB per octave)', '2 (1.5 dB per octave)', '3 (6 dB per octave)']), help: 'Higher keys are softer.' }),
    bit(k('ksr'), 'Rate scaling (KSR)', 177, i, { ...g('Keyboard'), help: 'Higher keys play faster envelopes.' }),
    plain(k('kvs'), 'Velocity (KVS)', 185 + i, { ...g('Keyboard'), control: 'knob', format: (v) => `${v * 10}%`, parse: (t) => { const x = parseFloat(t); return Number.isFinite(x) ? Math.max(0, Math.min(10, Math.round(x / 10))) : null; } }),
  ];
};

// ------------------------------------------------------------------ names of what the links and the learned faders move
const OWN_NAMES = { 1: 'Layer 1 algorithm', 31: 'Layer 2 algorithm', 35: 'Layer 2 tune', 48: 'Filter cutoff', 49: 'Filter resonance', 50: 'Filter type', 51: 'Filter envelope depth', 52: 'Filter attack', 53: 'Filter decay', 54: 'Filter sustain', 55: 'Filter release', 56: 'Glide', 57: 'Rise', 58: 'Fall', 59: 'Vibrato depth', 60: 'Vibrato rate',
  61: 'LFO 1 rate', 67: 'LFO 1 depth', 64: 'LFO 1 waveform', 62: 'LFO 2 rate', 68: 'LFO 2 depth', 65: 'LFO 2 waveform', 63: 'LFO 3 rate', 69: 'LFO 3 depth', 66: 'LFO 3 waveform', 70: 'Pressure attack', 71: 'Pressure depth', 72: 'Pressure release', 73: 'Envelope depth', 74: 'Envelope attack', 75: 'Envelope decay', 76: 'Envelope sustain', 77: 'Envelope release',
  78: 'Fat', 80: 'LFO 1 mode', 81: 'LFO 2 mode', 82: 'LFO 3 mode', 124: 'Heat', 159: 'Tremolo rate', 160: 'Tremolo depth' };
const NAMES = new Map(Object.entries(OWN_NAMES).map(([p, n]) => [Number(p), n]));
OPS.forEach((o, i) => { for (const [k, l] of [['level', 'level'], ['feedback', 'feedback'], ['wave', 'waveform'], ['mult', 'multiple']]) if (o[k]) NAMES.set(o[k], `OP${i + 1} ${l}`); o.env.forEach((p, j) => NAMES.set(p, `OP${i + 1} ${['attack', 'decay', 'sustain', 'release'][j]}`)); });
export const faderName = (p) => NAMES.get(p) ?? `fader ${p}`;
const LEARNED = [[0, 'None'], ...M.FADERS.map((p, i) => [i + 1, p < 0 ? `Fader ${i + 1} (not used)` : faderName(p)])];

// ------------------------------------------------------------------ the links
export const SOURCE_NAMES = ['LFO 1', 'LFO 2', 'LFO 3', 'Pressure', 'Envelope'];
/** One control for a link: 0 off, 1 to 255 its depth, 256 on without a depth of its own (plays as +20). */
export const depthText = (v) => { if (!v) return 'Off'; if (v === 256) return '+20 (not set)'; const n = Math.floor((v * 40) / 255) - 20; return n > 0 ? `+${n}` : String(n); };
const parseDepth = (t) => { if (/off/i.test(t)) return 0; const n = Number(String(t).replace('+', '')); return Number.isFinite(n) ? Math.max(1, Math.min(255, Math.ceil(((Math.max(-20, Math.min(20, Math.round(n))) + 20) * 255) / 40))) : null; };
export const LINK_GROUPS = [
  ...OPS.map((o, i) => [`OP${i + 1}`, [o.level, o.feedback, o.wave, o.mult, ...o.env].filter(Boolean)]),
  ['Layers and pitch', [1, 31, 35, 78, 56, 57, 58, 59, 60]], ['Filter', [48, 49, 50, 124, 51, 52, 53, 54, 55]], ['LFOs', [61, 67, 64, 62, 68, 65, 63, 69, 66]], ['Pressure, envelope, tremolo', [70, 71, 72, 73, 74, 75, 76, 77, 159, 160]],
];
const linkTitle = (g) => `${g} links`;
const linkParams = LINK_GROUPS.flatMap(([g, ps]) => ps.flatMap((p) => SOURCE_NAMES.flatMap((label, s) => (M.isOwnTarget(s, p) ? [] : [{
  key: `link${s}_${p}`, label, section: 'links', group: linkTitle(g), offset: AT.links + M.TARGETS.indexOf(p) * (1 + M.SOURCES) + 1 + s, min: 0, max: 256, default: 0, center: 0, linkOf: p, control: 'knob', format: depthText, parse: parseDepth,
  get: (d) => { const l = M.link(d, p, s); return l.on ? l.depth || 256 : 0; }, set: (d, v) => M.setLink(d, p, s, v ? 1 : 0, v & 255),
}]))));

// ------------------------------------------------------------------ the steps
/** A step's note: 0 none, else the MIDI note + 1, named as the display does (C3 = 60). */
export const noteText = (v) => (v ? `${NOTES[(v - 1) % 12]}${Math.floor((v - 1) / 12) - 2}` : 'None');
const parseNote = (t) => { const x = /^\s*([a-g])\s*([#b]?)\s*(-?\d)\s*$/i.exec(t); if (!x) return /none|^\s*-*\s*$/i.test(t) ? 0 : null; const n = 'C D EF G A B'.indexOf(x[1].toUpperCase()) + (x[2] === '#' ? 1 : x[2] ? -1 : 0) + (Number(x[3]) + 2) * 12; return n >= 0 && n < 128 ? n + 1 : null; };
const stepGroup = (n) => `Steps ${16 * n + 1} to ${16 * n + 16}`;
export const GATES = ['Key down', 'Tie', 'Key up'];
const stepParams = Array.from({ length: M.STEPS }, (_, i) => {
  const at = AT.steps + 2 * i, g = { section: 'seq', group: stepGroup(i >> 4), step: i };
  return [
    { key: `note${i + 1}`, label: `Step ${i + 1} note`, offset: at, min: 0, max: 128, control: 'number', format: noteText, parse: parseNote, ...g },
    { key: `gate${i + 1}`, label: `Step ${i + 1} gate`, offset: at + 1, min: 0, max: 2, options: list(GATES), ...g },
  ];
}).flat();

const SHARED = 'The unit keeps this and the LFO 3 Global switch in one place: they change together.';
const ribbonRange = list(['CS-80 (CS80)', 'By the notes played (PLAY)', ...Array.from({ length: 49 }, (_, i) => `${i + 1} semitone${i ? 's' : ''}`)]);
const sec = (section, group) => ({ section, group });
const envelope = (name, group, section, [a, d, s, r], [mode, loop, sync, lega]) => [
  time(`${name}Attack`, 'Attack', a, sync, sec(section, group)), time(`${name}Decay`, 'Decay', d, sync, sec(section, group)), fader(`${name}Sustain`, 'Sustain', s, 4, sec(section, group)), time(`${name}Release`, 'Release', r, sync, sec(section, group)),
  plain(`${name}Mode`, 'Direction', mode, { ...sec(section, group), options: POLARITY }), plain(`${name}Loop`, 'Loop', loop, sec(section, group)), plain(`${name}Sync`, 'Sync', sync, { ...sec(section, group), help: 'The times become note lengths.' }), plain(`${name}Legato`, 'Legato (LEGA)', lega, sec(section, group)),
];

export const SOUND = [
  // ---- voice
  stepped('algo1', 'Algorithm', 1, ALGO1_FROM, ['1', '2', '3', '4', '5'], sec('voice', 'Layer 1')),
  stepped('algo2', 'Algorithm', 31, ALGO2_FROM, ['1: OP5 changes OP6', '2: OP5 and OP6 side by side'], sec('voice', 'Layer 2')),
  knob('tune2', 'Tune', 35, 99, { ...sec('voice', 'Layer 2'), format: String, parse: undefined, help: 'Up to an octave above layer 1.' }),
  plain('transpose2', 'Transpose', 156, { ...sec('voice', 'Layer 2'), control: 'list', options: numbers(1, 49, (v) => (v > 25 ? `+${v - 25}` : String(v - 25))), help: 'In semitones, or in steps of the scale while a scale is on.' }),
  plain('voiceMode', 'Voice mode', 79, { ...sec('voice', 'Voices'), options: list(VOICE_MODES), set: (d, v) => { d[79] = v; if (v === 1) { d[125] = 0; if (d[103] === 7) d[103] = 0; } }, help: 'Unison switches chords off.' }),
  { key: 'tempo', label: 'Tempo', offset: AT.tempo, min: 1, max: 500, ...sec('voice', 'Voices'), control: 'number', unit: 'BPM', get: M.tempo, set: M.setTempo, param: 208 },
  knob('volume', 'Volume', 150, 30, sec('voice', 'Voices')),
  plain('tune', 'Tune', 92, { ...sec('voice', 'Pitch'), control: 'knob', format: (v) => `${50 + Math.floor((v * 150) / 255)}%`, parse: (t) => { const n = parseFloat(t); return Number.isFinite(n) ? Math.max(0, Math.min(255, Math.ceil(((n - 50) * 255) / 150))) : null; }, help: '100% is concert pitch.' }),
  plain('octaveSteps', 'Steps per octave (ETSD)', 157, { ...sec('voice', 'Pitch'), options: list(['12 (12ED)', '6 (6ED)', '24 (24ED)']) }),
  knob('fat', 'Fat', 78, 99, { ...sec('voice', 'Pitch'), help: 'Moves the voices apart in pitch.' }),
  plain('fatRange', 'Fat range', 144, { ...sec('voice', 'Pitch'), control: 'knob' }),
  knob('glide', 'Glide', 56, 99, sec('voice', 'Pitch')),
  plain('glideMode', 'Glide on', 148, { ...sec('voice', 'Pitch'), control: 'list', options: list(['Every note (ALL)', 'Notes played legato (LEGA)']) }),
  knob('rise', 'Rise', 57, 99, { ...sec('voice', 'Pitch'), help: 'Each note starts lower and rises.' }),
  knob('fall', 'Fall', 58, 99, { ...sec('voice', 'Pitch'), help: 'The pitch falls after the key is let go.' }),
  plain('bendDown', 'Bend down', 131, { ...sec('voice', 'Pitch'), control: 'list', options: numbers(1, 48) }), plain('bendUp', 'Bend up', 132, { ...sec('voice', 'Pitch'), control: 'list', options: numbers(1, 48) }),
  // ---- operators
  ...OPS.flatMap(opParams),
  // ---- filter
  knob('cutoff', 'Cutoff', 48, 99, sec('filter', 'Filter')), knob('resonance', 'Resonance', 49, 99, sec('filter', 'Filter')),
  stepped('filterType', 'Type', 50, FILTER_FROM, FILTERS, sec('filter', 'Filter')), knob('filterEnv', 'Envelope depth', 51, 99, sec('filter', 'Filter')),
  knob('heat', 'Heat', 124, 30, { ...sec('filter', 'Drive and tracking'), help: 'The drive into the filter.' }), plain('flavour', 'Flavour', 93, { ...sec('filter', 'Drive and tracking'), control: 'list', options: list(['MS20', 'Liquid (LIQD)']) }),
  plain('wobble', 'Wobble', 94, sec('filter', 'Drive and tracking')), plain('filterSlew', 'Slew', 151, { ...sec('filter', 'Drive and tracking'), control: 'knob', help: 'Smooths the moves of the cutoff.' }),
  plain('keyTrack', 'Key tracking', 143, { ...sec('filter', 'Drive and tracking'), control: 'knob' }), plain('inputLevel', 'Audio input', 164, { ...sec('filter', 'Drive and tracking'), options: list(['Off', 'Normal (NORM)', 'Warm (WARM)', 'Hot (HOT)', '11']) }),
  plain('filterOpen', 'Filter held open', 184, { ...sec('filter', 'Drive and tracking'), options: OFF_ON, control: 'switch', min: 0, max: 1, get: (d) => (d[184] ? 1 : 0), set: (d, v) => { d[184] = v; }, help: 'On: the cutoff stays at its top. On the unit: press the menu button more than ten times in five seconds.' }),
  ...envelope('fenv', 'Filter envelope', 'filter', [52, 53, 54, 55], [99, 101, 169, 198]),
  // ---- LFOs
  ...[0, 1, 2].flatMap((i) => {
    const g = sec('lfo', `LFO ${i + 1}`), n = `lfo${i + 1}`;
    return [
      rate(`${n}Rate`, 'Rate', 61 + i, 86 + i, g), knob(`${n}Depth`, 'Depth', 67 + i, 99, g), stepped(`${n}Wave`, 'Waveform', 64 + i, LFO_WAVE_FROM, LFO_WAVES, g),
      plain(`${n}Mode`, 'Mode', 80 + i, { ...g, options: list(['Bipolar (BIPO)', 'Up (UNI+)', 'Down (UNI-)', 'Up, folded (REC+)', 'Down, folded (REC-)']) }),
      plain(`${n}Sync`, 'Sync', 86 + i, { ...g, help: 'The rate becomes a note length.' }), plain(`${n}Loop`, 'Loop', 83 + i, { ...g, help: 'Off: one cycle for each note.' }), plain(`${n}Retrig`, 'Retrigger', 89 + i, g),
      plain(`${n}Global`, 'Global', 145 + i, { ...g, help: `One LFO for all voices.${i === 2 ? ' The unit keeps this and the vibrato Sync in one place: they change together.' : ''}` }),
      plain(`${n}Srr`, 'Sample rate cut (SRR)', 95 + i, { ...g, control: 'knob' }), plain(`${n}Track`, 'Key tracking', 126 + i, { ...g, control: 'knob' }), plain(`${n}Warp`, 'Warp', 137 + i, { ...g, control: 'knob', help: 'Adds noise to the waveform.' }),
      ...Array.from({ length: 8 }, (_, b) => bit(`${n}Skip${b + 1}`, `Cycle ${b + 1}`, 191 + i, b, { section: 'lfo', group: `LFO ${i + 1} cycles`, help: 'Holds its value for this cycle.' })),
      ...Array.from({ length: 8 }, (_, b) => bit(`${n}Flip${b + 1}`, `Cycle ${b + 1}`, 194 + i, b, { section: 'lfo', group: `LFO ${i + 1} cycles`, help: 'Plays this cycle upside down.' })),
    ];
  }),
  // ---- envelope, pressure, mod wheel
  knob('envDepth', 'Depth', 73, 100, sec('mod', 'Envelope')), ...envelope('env', 'Envelope', 'mod', [74, 75, 76, 77], [98, 100, 167, 197]),
  knob('pressAttack', 'Attack', 70, 99, sec('mod', 'Pressure')), knob('pressDepth', 'Depth', 71, 100, sec('mod', 'Pressure')), knob('pressRelease', 'Release', 72, 99, sec('mod', 'Pressure')),
  plain('pressMode', 'Direction', 102, { ...sec('mod', 'Pressure'), options: POLARITY }),
  { key: 'pressTime', label: 'Time range', offset: AT.time, min: 0, max: 2, controlId: M.CONTROL.time, ...sec('mod', 'Pressure'), options: list(['Normal (NORM)', '4 seconds (4S)', '10 seconds (10S)']) },
  plain('wheelFader', 'Mod wheel moves', 153, { ...sec('mod', 'Mod wheel'), control: 'list', options: LEARNED }), plain('wheelAt', 'Mod wheel position', 165, { ...sec('mod', 'Mod wheel'), control: 'knob' }),
  // ---- vibrato, tremolo, ribbon
  rate('vibRate', 'Rate', 60, 147, sec('perf', 'Vibrato')), knob('vibDepth', 'Depth', 59, 99, sec('perf', 'Vibrato')),
  plain('vibMode', 'Mode', 166, { ...sec('perf', 'Vibrato'), options: list(['Bipolar (BIPO)', 'Up', 'Down', 'Manual (MANU)']), help: 'Manual: the depth sets the bend.' }), plain('vibWave', 'Waveform', 171, { ...sec('perf', 'Vibrato'), options: list(['Sine', 'Rectangle (RECT)', 'Saw', 'Ramp', 'Noise (NOIZ)']) }),
  plain('vibSrr', 'Sample rate cut (SRR)', 168, { ...sec('perf', 'Vibrato'), control: 'knob' }), plain('vibLayers', 'Layers', 149, { ...sec('perf', 'Vibrato'), options: LAYERS }), plain('vibSync', 'Sync', 147, { ...sec('perf', 'Vibrato'), help: SHARED }),
  rate('tremRate', 'Rate', 159, 163, sec('perf', 'Tremolo')), knob('tremDepth', 'Depth', 160, 99, sec('perf', 'Tremolo')), plain('tremWave', 'Waveform', 162, { ...sec('perf', 'Tremolo'), options: list(['Sine', 'Rectangle (RECT)', 'Saw', 'Ramp', 'Noise (NOIZ)']) }),
  plain('tremPhase', 'Phase', 161, { ...sec('perf', 'Tremolo'), control: 'knob', help: 'Between left and right.' }), plain('tremSync', 'Sync', 163, sec('perf', 'Tremolo')),
  plain('ribMode', 'Mode', 103, { ...sec('perf', 'Ribbon'), options: list(['Bend all notes (BEND)', 'Bend the last note (LAST)', 'Move a fader (LERN)', 'Morph (MORF)', 'Bend the first note (1ST)', 'Bend the highest note (HIGH)', 'Bend the lowest note (LOW)', 'Chords (CORD)', 'Sequencer steps (SEQ)']) }),
  plain('ribFader', 'Fader it moves', 158, { ...sec('perf', 'Ribbon'), control: 'list', options: LEARNED, help: 'In the mode Move a fader.' }), plain('ribUp', 'Up', 105, { ...sec('perf', 'Ribbon'), control: 'list', options: ribbonRange }), plain('ribDown', 'Down', 106, { ...sec('perf', 'Ribbon'), control: 'list', options: ribbonRange }),
  plain('ribSlew', 'Slew', 129, { ...sec('perf', 'Ribbon'), control: 'knob' }), plain('ribPlay', 'Plays notes', 135, { ...sec('perf', 'Ribbon'), options: list(['Off', 'Over 12 semitones', 'Over 24 semitones', 'Over 36 semitones', 'Over 48 semitones']) }),
  plain('ribLayers', 'Layers', 172, { ...sec('perf', 'Ribbon'), options: LAYERS }), plain('ribHold', 'Hold', 115, sec('perf', 'Ribbon')), plain('ribAt', 'Position', 133, { ...sec('perf', 'Ribbon'), control: 'knob', set: (d, v) => { d[133] = v; d[134] = v; }, help: 'Where the ribbon was left. Changes with Hold and Morph.' }),
  // ---- arpeggiator, scale, chord
  plain('arpOn', 'Runs', 130, { ...sec('arp', 'Arpeggiator'), set: (d, v) => { d[130] = v; if (v) d[113] = 0; }, help: 'It stops the sequencer.' }), plain('arpMode', 'Mode', 116, { ...sec('arp', 'Arpeggiator'), options: list(ARP_MODES, 1), help: 'The unit loads the modes after Walk as Walk from a stored preset (firmware 3.3).' }),
  rate('arpRate', 'Rate', 118, 119, sec('arp', 'Arpeggiator')), plain('arpSync', 'Sync', 119, sec('arp', 'Arpeggiator')), plain('arpRange', 'Range', 117, { ...sec('arp', 'Arpeggiator'), options: numbers(0, 5, (v) => `${v + 1} octave${v ? 's' : ''}`) }),
  plain('arpLayers', 'Layers', 152, { ...sec('arp', 'Arpeggiator'), options: LAYERS }), plain('arpLength', 'Steps', 141, { ...sec('arp', 'Arpeggiator'), control: 'list', options: numbers(1, 8) }),
  ...Array.from({ length: 8 }, (_, b) => bit(`arpSkip${b + 1}`, `Step ${b + 1}`, 173, b, sec('arp', 'Arpeggiator steps'))), ...Array.from({ length: 8 }, (_, b) => bit(`arpTie${b + 1}`, `Step ${b + 1}`, 111, b, { ...sec('arp', 'Arpeggiator steps'), controlId: 83 })),
  plain('scale', 'Scale', 121, { ...sec('arp', 'Scale and chord'), options: list(SCALES) }), plain('root', 'Root', 120, { ...sec('arp', 'Scale and chord'), options: list(NOTES) }), plain('scaleSplit', 'Root from the lower keys', 122, { ...sec('arp', 'Scale and chord'), help: 'Below the split key (Settings).' }),
  plain('chord', 'Chord', 125, { ...sec('arp', 'Scale and chord'), options: list(CHORDS) }), plain('chordLeft', 'Ribbon left', 174, { ...sec('arp', 'Scale and chord'), options: list(CHORDS.slice(1), 1) }), plain('chordRight', 'Ribbon right', 175, { ...sec('arp', 'Scale and chord'), options: list(CHORDS.slice(1), 1) }),
  plain('chordSplit', 'Chord from the lower keys', 176, sec('arp', 'Scale and chord')),
  // ---- sequencer
  plain('seqOn', 'Runs', 113, { ...sec('seq', 'Sequencer'), set: (d, v) => { d[113] = v; if (v) d[130] = 0; }, help: 'It stops the arpeggiator.' }), plain('seqLength', 'Steps', 107, { ...sec('seq', 'Sequencer'), control: 'number' }),
  plain('seqNotes', 'Notes', 112, { ...sec('seq', 'Sequencer'), options: list(['Off', 'As written (ABS)', 'From the key played (RELA)']), help: 'From the key played: each note counts from the note of step 1.' }),
  rate('seqRate', 'Rate', 110, 109, sec('seq', 'Sequencer')), plain('seqSync', 'Sync', 109, sec('seq', 'Sequencer')), plain('seqDirection', 'Direction', 136, { ...sec('seq', 'Sequencer'), options: list(['Forward (FOR)', 'Backward (REV)', 'Ping-pong (PING)', 'Random (RAND)', 'By key pressure (PRES)']) }),
  { key: 'seqGate', label: 'Gate', offset: AT.gate, min: 1, max: 100, unit: '%', controlId: M.CONTROL.gate, ...sec('seq', 'Sequencer'), control: 'knob' },
  plain('seqLoop', 'Loop', 108, sec('seq', 'Sequencer')), plain('seqLatch', 'Latch (LATC)', 114, { ...sec('seq', 'Sequencer'), help: 'Goes on after the keys are let go.' }), plain('seqFaders', 'Fader moves (FADR)', 123, { ...sec('seq', 'Sequencer'), help: 'Plays the fader positions recorded in the steps on the unit. MIDI does not reach them.' }),
  plain('seqLayers', 'Layers', 154, { ...sec('seq', 'Sequencer'), options: LAYERS }),
  ...stepParams,
  ...linkParams,
];
export const PARAM_AT = new Map(); for (const p of SOUND) if (p.param !== undefined && !PARAM_AT.has(p.param)) PARAM_AT.set(p.param, p);

export const SECTIONS = [['voice', 'Voice'], ...[1, 2, 3, 4, 5, 6].map((n) => [`op${n}`, `OP${n}`]), ['filter', 'Filter'], ['lfo', 'LFOs'], ['mod', 'Envelope, pressure'], ['perf', 'Vibrato, tremolo, ribbon'], ['arp', 'Arp, scale, chord'], ['seq', 'Sequencer'], ['links', 'Links']].map(([key, label]) => ({ key, label }));
const cells = (n, what) => ({ label: what, keys: Array.from({ length: 8 }, (_, i) => `${n}${what}${i + 1}`) });
export const LAYOUT = [
  { group: 'Layer 1', wide: true }, { group: 'Layer 2' }, { group: 'Voices' }, { group: 'Pitch', wide: true },
  ...OPS.flatMap((_, i) => ['Sound', 'Envelope', 'Keyboard'].map((x) => ({ group: `OP${i + 1} ${x}` }))),
  { group: 'Filter' }, { group: 'Drive and tracking' }, { group: 'Filter envelope' },
  ...[1, 2, 3].flatMap((n) => [{ group: `LFO ${n}`, wide: true }, { group: `LFO ${n} cycles`, wide: true, rows: [cells(`lfo${n}`, 'Skip'), cells(`lfo${n}`, 'Flip')] }]),
  { group: 'Envelope' }, { group: 'Pressure' }, { group: 'Mod wheel' }, { group: 'Vibrato' }, { group: 'Tremolo' }, { group: 'Ribbon' },
  { group: 'Arpeggiator' }, { group: 'Arpeggiator steps', rows: [cells('arp', 'Skip'), cells('arp', 'Tie')] }, { group: 'Scale and chord' },
  { group: 'Sequencer', wide: true }, ...[0, 1, 2, 3, 4, 5, 6, 7].map((n) => ({ group: stepGroup(n), wide: true })),
  ...LINK_GROUPS.map(([g, ps]) => ({ group: linkTitle(g), wide: true, rows: ps.map((p) => ({ label: faderName(p), keys: SOURCE_NAMES.map((_, s) => (M.isOwnTarget(s, p) ? null : `link${s}_${p}`)).filter(Boolean) })) })),
];
export const STEP_GROUPS = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => [stepGroup(n), 16 * n]);
export const LINK_TITLES = LINK_GROUPS.map(([g]) => linkTitle(g));

// ------------------------------------------------------------------ settings
const balance = (v) => { if (v === 25) return 'Centre (CNTR)'; const n = Math.max(1, Math.min(20, Math.abs(v - 25) - 1)); return `${v < 25 ? 'L' : 'R'}${n}`; };
const setting = (key, label, group, n, more = {}) => { const [min, max] = M.SETTING_LIMITS[n]; return { key, label, group, offset: n, min, max, setting: n, ...(max === 1 && min === 0 && !more.options ? { options: OFF_ON, control: 'switch' } : {}), ...more }; };
export const SETTINGS = [
  setting('channel', 'MIDI channel', 'MIDI', 2, { control: 'list', options: [...numbers(1, 16), [17, 'MPE']] }), setting('clock', 'Clock', 'MIDI', 9, { control: 'list', options: list(['Internal (INT)', 'External (EXT)']) }),
  setting('priority', 'Note priority', 'MIDI', 23, { options: list(['Last', 'Lowest (LOW)', 'Highest (HIGH)']), help: 'In the voice modes that play one note.' }), setting('noPressure', 'Velocity as pressure (NoAT)', 'MIDI', 13, { help: 'For a keyboard without aftertouch.' }),
  setting('mpeDown', 'MPE bend down', 'MPE', 25, { control: 'list', options: numbers(1, 48) }), setting('mpeUp', 'MPE bend up', 'MPE', 24, { control: 'list', options: numbers(1, 48) }), setting('pressPick', 'Pressure pick-up (ATPU)', 'MPE', 22, { help: 'In MPE only.' }),
  setting('split', 'Split key', 'Playing', 10, { control: 'number', format: noteText, parse: (t) => parseNote(t) || null, help: 'The keys below it change the scale root and the chord, where a preset uses that.' }), setting('balance', 'Balance of the two chips', 'Playing', 28, { control: 'knob', format: balance }),
  setting('safe', 'Warn about unsaved changes (SAFE)', 'Panel', 12), setting('display', 'Preset name comes back after', 'Panel', 14, { control: 'list', options: numbers(0, 6, (v) => `${v + 4} seconds`) }), setting('lfoShow', 'LFO picture', 'Panel', 8, { options: list(['Off', 'Star', 'Tape']) }),
  setting('leds', 'Lamp brightness', 'Panel', 7, { control: 'knob', format: (v) => String(v + 1), parse: (t) => { const n = Number(t); return Number.isFinite(n) ? Math.max(0, Math.min(15, Math.round(n) - 1)) : null; } }), setting('encoder', 'Encoder', 'Panel', 27, { control: 'list', options: list(['Normal (NORM)', 'Fast']) }),
  setting('pickup', 'Faders pick up', 'Panel', 30, { help: 'A fader works from the point where it meets the stored value.' }), setting('accel', 'Encoder acceleration', 'Panel', 31, { options: list(['Off', 'Medium (MED)', 'High', 'Turbo (TURB)']) }),
];
export const SETTINGS_LAYOUT = ['MIDI', 'MPE', 'Playing', 'Panel'].map((group) => ({ group }));
