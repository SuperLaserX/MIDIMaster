// ASM Hydrasynth: the parameters of a patch, with the display's texts (OS 2.2.0) and their NRPNs. docs/devices/asm-hydrasynth.md.

import { named, writeShown } from '../../core/model/memmap.js';
import { ccName } from '../../core/music.js';
import { L, T, NRPN, NRPN_SYNC, FX, SOURCES, SOURCE_CC, SOURCE_CODES, MODULES } from './asm-hydrasynth-data.js';
import { at, get, set, word, setWord, MATRIX, MACRO, FLAGS_AT, VIBRATO_AT, CATEGORY_AT, COLOUR_AT, TEMPO_AT } from './asm-hydrasynth-codec.js';

// ------------------------------------------------------------------ texts
const fixed = (n, dec) => { const s = String(Math.abs(n)).padStart(dec + 1, '0'); return `${n < 0 ? '-' : ''}${dec ? `${s.slice(0, -dec)}.${s.slice(-dec)}` : s}`; };
const even = (a, b) => { const q = Math.floor(a / b); const r = 2 * (a - q * b); return r > b || (r === b && q % 2) ? q + 1 : q; };
const up = (a, b) => Math.floor((2 * a + b) / (2 * b));
/** lo..hi (whole numbers of the last decimal) over 0..n, rounded as the OS does. */
const scale = (lo, hi, n, dec, unit = '', round = even) => (v) => `${fixed(round(lo * n + (hi - lo) * v, n), dec)}${unit}`;
const trunc = (a, b) => Math.trunc(a / b);
const floor = (a, b) => Math.floor(a / b);
const signed = (n) => (n > 0 ? `+${n}` : String(n));

/** The values of a packed table of times or rates. */
function unpack(parts) {
  const out = [];
  for (const [unit, dec, first, step, chars] of parts) {
    if (dec === undefined) { out.push(unit); continue; }
    let v = first;
    out.push(fixed(v, dec) + unit);
    for (const c of chars) { v += step * STEPS.indexOf(c); out.push(fixed(v, dec) + unit); }
  }
  return out;
}
const STEPS = Array.from({ length: 92 }, (_, i) => String.fromCharCode(35 + i)).filter((c) => !'\\\'`'.includes(c)).join('');
const tables = new Map();
const table = (key, shift = 0) => (v) => { if (!tables.has(key)) tables.set(key, unpack(T[key])); return tables.get(key)[v >> shift] ?? String(v); };

const F = {
  whole: (v) => String(v),
  n128: scale(0, 1280, 1024, 1),
  n64: scale(-640, 640, 1024, 1),
  pct100: scale(0, 1000, 1024, 1, '%'),
  pct: scale(0, 100, 1024, 0, '%', trunc),
  pct150: scale(0, 150, 1024, 0, '%', trunc),
  pct200: scale(-200, 200, 1024, 0, '%', floor),
  scan: scale(10, 80, 1024, 1),
  split: (v) => { const b = Math.trunc((100 * v) / 1024); return `${100 - b}:${b}`; },
  predelay: scale(5, 2500, 1024, 1, ' ms'),
  ratio: table('RATIO'),
  curveUp: (v) => (v === 64 ? 'Lin(0)' : v < 64 ? `Exp(${v - 64})` : `Log(${v - 64})`),
  curveDown: (v) => (v === 64 ? 'Lin(0)' : v < 64 ? `Log(${v - 64})` : `Exp(${v - 64})`),
  degrees: (v) => `${v}°`,
  loop: (v) => (v === 0 ? 'Off' : v === 50 ? 'Inf' : String(v + 1)),
  signed128: (v) => signed(v - 128),
  offset32: (v) => signed(v - 32),
  percent: (v) => `${v}%`,
  length: (v) => (v ? String(v) : 'Default'),
  depth: (v) => { const x = (v - 512) / 4; return `${x > 0 ? '+' : ''}${x.toFixed(1)}`; },
  semi: (v) => { const x = Math.max(-12, Math.min(12, Math.trunc((v - 512) / 40))); return `${x === 0 ? '0' : signed(x)} semi${(v - 512) % 40 || Math.abs(v - 512) > 480 ? '*' : ''}`; },
  tempo: (v) => fixed(v, 1),
  tenth: (v) => fixed(v, 1),
};
export const balance = F.n64;
/** Texts of the effects' parameters, by the key in FX. */
const FXF = {
  whole: F.whole, n128: F.n128, n64: F.n64, rate: table('FX_RATE', 3), cutoff: table('FX_CUTOFF', 3), deg180: (v) => `${v - 180}°`, n63: (v) => String(v - 64), n63d: (v) => scale(-630, 630, 1008, 1)(v - 8),
  mono: ['Mono', 'Stereo'], reso: scale(10, 120, 1023, 1, '', up), filter: L.FX_FILTER, dB6: (v) => `${v - 64} dB`, sampling: L.FX_RATE_HZ, shape: L.LFO_SHAPE,
  gain4: scale(-360, 240, 1020, 1, ' dB', up), gain: (v) => `${fixed(v - 360, 1)} dB`, hz2: (v) => `${2 * v} Hz`, hz16: (v) => `${16 * v} Hz`, ratio: (v) => `${fixed(up(10 * v, 51), 1)}:1`, thr: scale(-640, 0, 1024, 1, ' dB'), ms1: (v) => `${v} ms`,
};
export const formats = { F, FXF };

// ------------------------------------------------------------------ the display's short words, written out
const SCALE_NAMES = {
  Chromat: 'Chromatic', BebopMaj: 'Bebop major', Mixolydn: 'Mixolydian', HarmMaj: 'Harmonic major', LydnAug: 'Lydian augmented', PentaMaj: 'Pentatonic major', LocrMaj: 'Locrian major', Promeths: 'Prometheus',
  WholeTn: 'Whole tone', MeloMin: 'Melodic minor', HalfDim: 'Half diminished', HarmMin: 'Harmonic minor', Hungar: 'Hungarian', Ukrain: 'Ukrainian', DimWhole: 'Diminished whole tone', NeapMaj: 'Neapolitan major',
  NeapMin: 'Neapolitan minor', PhryDom: 'Phrygian dominant', Enigmat: 'Enigmatic', Augment: 'Augmented', PentaMin: 'Pentatonic minor', Hirajosh: 'Hirajoshi',
};
const FILTERS = {
  'LP Ldr12': 'LP Ladder 12', 'LP Ldr24': 'LP Ladder 24', 'LP Fat12': 'LP Fat 12', 'LP Fat24': 'LP Fat 24', 'LP 3-Ler': 'LP 3-Ler', 'LP Stn12': 'LP Steiner 12', 'BP Stn12': 'BP Steiner 12', 'HP Stn12': 'HP Steiner 12', 'LP 1pole': 'LP 1-pole', 'LP 8pole': 'LP 8-pole',
};
const FXNAMES = {
  'Mono/St': 'Mono / stereo', 'Lo-Speed': 'Low speed', 'Hi-Speed': 'High speed', 'Lo-Depth': 'Low depth', 'Hi-Depth': 'High depth', 'Low/High': 'Low / high', FilterTp: 'Filter type', LFOshape: 'LFO shape', PitchMod: 'Pitch mod',
  LowGain: 'Low gain', HighGain: 'High gain', MidGain: 'Mid gain', 'Xover Lo': 'Crossover low', 'Xover Hi': 'Crossover high', Thrshold: 'Threshold', Asym: 'Asymmetry',
};
const TRIGGERS = ['Off', 'Note on', 'LFO 1', 'LFO 2', 'LFO 3', 'LFO 4', 'LFO 5', 'Ribbon on', 'Ribbon release', 'Sustain pedal on', 'Mod in 1', 'Mod in 2'];
const SOURCE_NAMES = {
  MonoAftT: 'Aftertouch', PolyAftT: 'Poly aftertouch', 'Velo On': 'Velocity', 'Velo Off': 'Release velocity', PitchWhl: 'Pitch wheel', ModWhl: 'Mod wheel', RbnAbs: 'Ribbon absolute', 'RbnAbs+': 'Ribbon absolute +', RbnRel: 'Ribbon relative',
  ExpPedal: 'Expression pedal', SusPedal: 'Sustain pedal', 'MPE-Yabs': 'MPE-Y absolute', 'MPE-Yrel': 'MPE-Y relative', VoiceMod: 'Voice modulation', 'VoiceMd+': 'Voice modulation +',
};
const TARGET_NAMES = {
  OctMode: 'Octave mode', FeedTone: 'Feedback tone', 'Wet Tone': 'Wet tone', HiDamp: 'High damp', LoDamp: 'Low damp', ENV1amt: 'ENV 1 amount', LFO1amt: 'LFO 1 amount', LFO2amt: 'LFO 2 amount', AnalogFL: 'Analog feel', PitchBnd: 'Pitch bend',
  'Vib Amt': 'Vibrato amount', 'Vib Rate': 'Vibrato rate', GlidTime: 'Glide time', 'ModOut 1': '1', 'ModOut 2': '2', Param1: 'Parameter 1', Param2: 'Parameter 2',
};
const ccLabel = (n) => `CC ${n}${ccName(n) && !/^CC/.test(ccName(n)) ? ` ${ccName(n)}` : ''}`;

// ------------------------------------------------------------------ parameters
export const PARAMS = [];
export const SECTIONS = [['voice', 'Voice'], ['osc', 'Oscillators'], ['mut', 'Mutants'], ['mix', 'Mixer'], ['filter', 'Filters'], ['fx', 'Effects'], ['env', 'Envelopes'], ['lfo', 'LFOs'], ['steps', 'LFO steps'], ['matrix', 'Mod matrix'], ['macros', 'Macros'], ['arp', 'Arpeggiator']].map(([key, label]) => ({ key, label }));
let sec = null; let grp = null;
const card = (s, g) => { sec = s; grp = g; };
const add = (x) => { const p = { section: sec, group: grp, ...x }; PARAMS.push(p); return p; };
/** A parameter by the OS's number i. */
const P = (i, label, x) => add({ key: `p${i}`, index: i, label, offset: at(i), size: 2, littleEndian: true, signed: true, min: 0, ...x });
const list = (names, first = 0) => ({ options: named(names, first), control: 'list' });
const sw = { options: [[0, 'Off'], [1, 'On']], control: 'switch' };
const amt = (format, max = 1024) => ({ max, format });
const when = (f) => (d) => (f(d) ? {} : { hidden: true });
/** A time or rate that becomes a note value while `sync` is on. */
const synced = (sync, names, free) => ({ ...free, dynamic: (d) => (get(d, sync) ? { options: named(names), control: 'list', format: undefined, min: 0, max: names.length - 1 } : {}) });

/**
 * Switches that decide what other parameters mean, or whether they count at all. The unit keeps a value of each for every
 * meaning, and one of its own for a meaning the opened sound did not use: the switch's index -> [index, meaning(value,
 * patch) (null: not used now), first value by meaning]. The page does the same for as long as the sound is open.
 */
export const LINKS = new Map();
const other = new WeakMap(); // patch -> Map('index:meaning' -> value)
/** The whole sound goes to the unit: it starts over with the other values. */
export const forget = (d) => other.delete(d);
/** Runs change() on d, and gives the linked parameters of switch i the values of their new meaning. */
function relink(d, i, change) {
  const l = LINKS.get(i);
  const was = l.map(([, meaning]) => meaning(get(d, i), d));
  change();
  if (!other.has(d)) other.set(d, new Map());
  const memo = other.get(d);
  l.forEach(([k, meaning, first], n) => {
    const now = meaning(get(d, i), d);
    if (was[n] === now) return;
    if (was[n] !== null) memo.set(`${k}:${was[n]}`, get(d, k));
    if (now !== null) set(d, k, memo.get(`${k}:${now}`) ?? first[now]);
  });
}
function links(i, ...l) {
  LINKS.set(i, l);
  const p = PARAMS.find((x) => x.index === i);
  p.get ??= (d) => get(d, i);
  p.set = (d, v) => relink(d, i, () => set(d, i, v));
}
const asIs = (v) => v;
/** A BPM sync switch: [index, first value while off, first value while on]. */
const syncs = (i, ...l) => links(i, ...l.map(([k, off, on]) => [k, asIs, [off, on]]));
const only = (is) => (v, d) => (is(v, d) ? 0 : null);

card('voice', 'Voice');
const mono = (d) => get(d, 3) !== 0;
// whole: with its NRPN the unit goes on refusing the envelopes' Legato until their page is opened
P(3, 'Polyphony', { ...list(['Poly', 'Mono', 'Mono Lo', 'Mono Hi', 'Unison', 'Unison Lo', 'Unison Hi']), whole: true });
P(4, 'Density', { min: 1, max: 8 });
P(5, 'Detune', { max: 127 });
P(6, 'Analog feel', { max: 127 });
P(7, 'Random phase', sw);
P(8, 'Stereo mode', list(['Rotate', 'Alternate', 'Random']));
P(9, 'Stereo width', { max: 127 });
const flag = (bit, label, nrpn) => add({ key: `flag${bit}`, label, offset: FLAGS_AT, size: 1, ...sw, nrpn, get: (d) => (d[FLAGS_AT] >> bit) & 1, set: (d, v) => { d[FLAGS_AT] = (d[FLAGS_AT] & ~(1 << bit)) | (v << bit); } });
flag(0, 'Warm mode', [63, 79]);
add({ key: 'colour', label: 'Patch colour', offset: COLOUR_AT, size: 2, littleEndian: true, min: 1, max: 32, ...list(Array.from({ length: 32 }, (_, i) => `Colour ${i + 1}`), 1), noNrpn: true });
add({ key: 'category', label: 'Category', offset: CATEGORY_AT, ...list(L.CATEGORIES), noNrpn: true });

card('voice', 'Pitch and vibrato');
P(10, 'Pitch bend', { max: 24, format: (v) => `${v} semi` });
P(11, 'Vibrato amount', { max: 120, format: F.tenth, get: (d) => 10 * get(d, 11) + word(d, VIBRATO_AT), set: (d, v) => { set(d, 11, Math.floor(v / 10)); setWord(d, VIBRATO_AT, v % 10); } });
P(13, 'Vibrato BPM sync', sw); syncs(13, [12, 102, 2]);
P(12, 'Vibrato rate', synced(13, L.VIB_SYNC, amt(table('VIB_RATE'), 127)));
P(1143, 'Sustain pedal', list(['Sustain', 'Sostenuto', 'Mod only']));

card('voice', 'Glide');
const glide = when((d) => get(d, 14) !== 0);
P(14, 'Glide', list(['Off', 'Glide', 'Glissando']));
P(15, 'Glide time', { max: 127, dynamic: glide });
P(16, 'Glide curve', { ...amt(F.curveUp, 128), dynamic: glide });
P(17, 'Glide legato', { ...sw, dynamic: glide });

card('voice', 'Key and scale');
P(18, 'Key lock', { min: 1, max: 12, ...list(L.KEYS, 1), noNrpn: true });
P(19, 'Scale', { max: 70, ...list(L.SCALES.map((s) => SCALE_NAMES[s] ?? s.replace('Micro#', 'User scale '))), noNrpn: true });
flag(1, 'Snap', [63, 53]);
for (let i = 0; i < 7; i++) {
  P(21 + i, `Note ${i + 2}`, { max: 12, control: 'list', noNrpn: true, options: named(['-', ...L.KEYS]),
    dynamic: (d) => (get(d, 19) ? { hidden: true } : { options: named(['-', ...L.KEYS.map((_, k) => L.KEYS[(k + get(d, 18) - 1) % 12])]) }) });
}

// the Keyboard and Deluxe have a ribbon; the others carry its settings along (def: ribbon)
card('voice', 'Ribbon');
const rib = (i, label, x, modes = [1]) => P(i, label, { ribbon: true, ...x, dynamic: when((d) => modes.includes(get(d, 206))) });
P(206, 'Mode', { ribbon: true, ...list(['Pitch bend', 'Theremin', 'Mod only']) });
rib(207, 'Key span', list(['2 oct', '4 oct', '6 oct'])); rib(208, 'Octave shift', { max: 8, format: (v) => signed(v - 4), control: 'knob' });
rib(209, 'Hold', { ...sw, noNrpn: true }, [1, 2]); rib(210, 'Quantize', sw); rib(211, 'Glide', { max: 127 }); rib(212, 'Wheel volume', sw);
rib(213, 'Key', { min: 1, max: 12, ...list(L.KEYS, 1), noNrpn: true });
rib(214, 'Scale', { max: 70, ...list(L.SCALES.map((s) => SCALE_NAMES[s] ?? s.replace('Micro#', 'User scale '))), noNrpn: true });
{
  const theremin = only((v) => v === 1);
  links(206, [207, theremin, [1]], [208, theremin, [4]], [209, only((v) => v > 0), [0]], [210, theremin, [0]], [211, theremin, [0]], [212, theremin, [1]]);
}
for (let i = 0; i < 7; i++) {
  P(215 + i, `Note ${i + 2}`, { ribbon: true, max: 12, control: 'list', noNrpn: true, options: named(['-', ...L.KEYS]),
    dynamic: (d) => (get(d, 214) || get(d, 206) !== 1 ? { hidden: true } : { options: named(['-', ...L.KEYS.map((_, k) => L.KEYS[(k + get(d, 213) - 1) % 12])]) }) });
}

card('voice', 'Voice modulation');
for (let i = 0; i < 16; i++) P(1114 + i, `Voice ${i + 1}`, { ...amt(F.signed128, 256), ...(i > 7 ? { deluxe: true } : {}) });

for (let o = 0; o < 3; o++) {
  const b = [28, 42, 54][o]; // oscillator 3 has no mode: its wave is parameter 56
  card('osc', `Oscillator ${o + 1}`);
  const one = when((d) => get(d, b) === 0); const scan = when((d) => get(d, b) === 1);
  if (o < 2) P(b, 'Mode', list(['Single', 'WaveScan']));
  P(b + (o < 2 ? 1 : 2), 'Wave', { ...list(L.WAVES), ...(o < 2 ? { dynamic: one } : {}) });
  if (o < 2) {
    P(b + 5, 'WaveScan', { ...amt(F.scan), dynamic: scan });
    links(b, [b + 1, only((v) => v === 0), [3]], [b + 5, only((v) => v === 1), [o ? 0 : 1]]);
  }
  const c = o < 2 ? b + 2 : 57;
  P(c, 'Semi', { min: -36, max: 36, format: signed });
  P(c + 1, 'Cent', { min: -50, max: 50, format: signed });
  P(c + 2, 'Keytrack', amt(F.percent, 200));
  P(1140 + o, 'Bit reduction', list(L.REDUX.map((t, i) => (i ? `${t} bit` : 'Off'))));
  if (o < 2) {
    card('osc', `WaveScan list ${o + 1}`);
    for (let i = 0; i < 8; i++) P(b + 6 + i, `Wave ${i + 1}`, { ...list(i ? ['Off', 'Silence', ...L.WAVES] : L.WAVES), dynamic: scan });
  }
}

for (let m = 0; m < 4; m++) {
  const [b, w] = [[60, 74], [67, 82], [90, 104], [97, 112]][m];
  const mode = (d) => get(d, b);
  card('mut', `Mutant ${m + 1}`);
  P(b, 'Mode', { ...list(['FM-Linear', 'WavStack', 'OSC Sync', 'PW-Original', 'PW-Squeeze', 'PW-ASM', 'Harmonic', 'PhazDiff']) });
  P(b + 1, 'Source', { ...list(L.FM_SOURCE), dynamic: (d) => (mode(d) === 0 ? {} : mode(d) === 2 ? { options: named(L.SYNC_SOURCE), max: 2 } : { hidden: true }) });
  const ratio = (v, d) => [2, 3, 4, 5, 6].includes(mode(d)) || (mode(d) === 0 && get(d, b + 1) < 2);
  P(b + 2, 'Ratio', { ...amt(F.ratio), dynamic: when((d) => ratio(0, d)) });
  P(b + 3, 'Depth', amt(F.n128));
  P(b + 4, 'Window', { ...amt(F.n128), dynamic: when((d) => mode(d) === 2) });
  P(b + 5, 'Feedback', { ...amt(F.pct150), dynamic: when((d) => mode(d) !== 1) });
  P(b + 6, 'Dry/Wet', amt(F.pct));
  links(b, [b + 1, (v) => (v === 0 || v === 2 ? v : null), [2, null, m < 2 ? 0 : 1]], [b + 2, only(ratio), [512]], [b + 4, only((v) => v === 2), [0]], [b + 5, only((v) => v !== 1), [0]]);
  links(b + 1, [b + 2, only(ratio), [512]]);
  for (let i = 0; i < 8; i++) P(w + i, `Warp ${i + 1}`, { ...amt(F.n128), dynamic: when((d) => mode(d) === 5) });
}

card('mix', 'Mixer');
for (let i = 0; i < 5; i++) P(125 + i, ['OSC 1', 'OSC 2', 'OSC 3', 'Ring mod', 'Noise'][i], { ...amt(F.n128), ...(i === 3 ? { get: (d) => get(d, 128), set: (d, v) => { set(d, 128, v); set(d, 123, v); } } : {}) }); // the ring mod's level is stored twice
card('mix', 'Pan');
[131, 132, 133, 137, 138].forEach((n, i) => P(n, ['OSC 1 pan', 'OSC 2 pan', 'OSC 3 pan', 'Ring mod pan', 'Noise pan'][i], amt(F.n64)));
card('mix', 'Filter 1 : Filter 2');
P(139, 'Filter routing', list(L.ROUTING));
[134, 135, 136, 140, 141].forEach((n, i) => P(n, ['OSC 1 split', 'OSC 2 split', 'OSC 3 split', 'Ring mod split', 'Noise split'][i], amt(F.split)));
card('mix', 'Ring mod and noise');
P(120, 'Source 1', list(L.RING_SOURCE)); P(121, 'Source 2', list(L.RING_SOURCE));
P(122, 'Ring mod depth', amt(F.n128)); P(124, 'Noise type', list(L.NOISE));

const vowel = when((d) => get(d, 142) === 16);
card('filter', 'Filter 1');
P(142, 'Type', { max: 16, ...list([]), options: [...L.FILTER1.keys()].filter((i) => i !== 10).map((i) => [i, FILTERS[L.FILTER1[i]] ?? L.FILTER1[i]]) });
P(145, 'Control', { ...amt(F.n128), dynamic: vowel });
P(153, 'Vowel order', { ...list(L.VOWELS), dynamic: vowel, whole: true }); // the OS sends an NRPN for it and takes none
links(142, [145, only((v) => v === 16), [0]], [153, only((v) => v === 16), [0]]);
P(143, 'Cutoff', amt(F.n128)); P(144, 'Resonance', amt(F.n128)); P(151, 'Drive', amt(F.n128)); P(152, 'Drive routing', list(['Pre', 'Post']));
P(146, 'ENV 1 amount', amt(F.n64)); P(147, 'LFO 1 amount', amt(F.n64)); P(148, 'Velocity to envelope', amt(F.n64)); P(149, 'Keytrack', amt(F.pct200));
card('filter', 'Filter 2');
P(224, 'Type', list(['LP-BP-HP', 'LP-Notch-HP']));
P(154, 'Morph', amt(F.n128)); P(155, 'Cutoff', amt(F.n128)); P(156, 'Resonance', amt(F.n128));
P(157, 'ENV 1 amount', amt(F.n64)); P(158, 'LFO 1 amount', amt(F.n64)); P(159, 'Velocity to envelope', amt(F.n64)); P(160, 'Keytrack', amt(F.pct200));
card('filter', 'Amplifier');
P(163, 'Level', amt(F.n128)); P(161, 'LFO 2 amount', amt(F.n64)); P(162, 'Velocity to envelope', amt(F.n64));

/** What the unit does when an effect's type or preset is chosen: the preset's values (Bypass: all 0). */
export function effectStart(d, base, type, preset) {
  const start = type ? FX[type - 1].start[preset] : [0, 0, 0, 0, 0];
  set(d, base, type); set(d, base + 1, preset);
  start.forEach((v, i) => set(d, base + 2 + i, v));
}
for (const [name, b] of [['Pre-FX', 164], ['Post-FX', 188]]) {
  const fx = (d) => FX[get(d, b) - 1];
  card('fx', name);
  P(b, 'Type', { ...list(['Bypass', 'Chorus', 'Flanger', 'Rotary', 'Phaser', 'Lo-Fi', 'Tremolo', 'EQ', 'Compressor', 'Distortion']), relayout: true, get: (d) => get(d, b), set: (d, v) => { if (v !== get(d, b)) effectStart(d, b, v, 0); } });
  P(b + 1, 'Preset', { max: 6, ...list(['1', '2', '3', '4', '5', '6', '7']), get: (d) => get(d, b + 1), set: (d, v) => { if (get(d, b) === 8) set(d, b + 1, v); else if (v !== get(d, b + 1)) effectStart(d, b, get(d, b), v); },
    dynamic: (d) => (fx(d) ? { label: get(d, b) === 8 ? 'Sidechain' : 'Preset', options: named(fx(d).presets), max: fx(d).presets.length - 1 } : { hidden: true }) });
  for (let i = 0; i < 5; i++) {
    P(b + 2 + i, `Parameter ${i + 1}`, { max: 1024, dynamic: (d) => {
      const x = fx(d)?.params[i];
      if (!x) return { hidden: true };
      const [label, min, max, key] = x; const f = FXF[key];
      return { label: FXNAMES[label] ?? label, min, max, ...(Array.isArray(f) ? { options: named(f, min), control: 'list' } : { format: f }) };
    } });
  }
  P(b + 7, 'Dry/Wet', amt(F.pct100));
}
card('fx', 'Delay');
P(172, 'Type', list(['Basic mono', 'Basic stereo', 'Pan delay', 'LRC delay', 'Reverse']));
P(173, 'BPM sync', sw); syncs(173, [174, 424, 12]);
P(174, 'Time', synced(173, L.DELAY_SYNC, amt(table('DELAY_TIME'))));
P(175, 'Feedback', amt(F.n128)); P(176, 'Feedback tone', amt(F.n128)); P(177, 'Wet tone', amt(F.n64)); P(179, 'Dry/Wet', amt(F.pct100));
card('fx', 'Reverb');
P(180, 'Type', list(L.REVERB_TYPE));
P(182, 'Time', amt(table('REVERB_TIME', 3))); P(186, 'Pre-delay', amt(F.predelay)); P(183, 'Tone', amt(F.n64)); P(184, 'High damp', amt(F.n128)); P(185, 'Low damp', amt(F.n128)); P(187, 'Dry/Wet', amt(F.pct100));

const LEN = L.LENGTHS;
for (let e = 0; e < 5; e++) {
  const b = 227 + 14 * e;
  card('env', `Envelope ${e + 1}`);
  const time = (key, shift, max = 1024) => synced(b + 4, LEN, amt(table(key, shift), max));
  P(b + 4, 'BPM sync', sw); syncs(b + 4, [b, 0, 0], [b + 1, 0, 0], [b + 3, 0, 0], [b + 5, 0, 0], [b + 6, 0, 0]);
  P(b + 5, 'Delay', time('TIME', 0, 127)); P(b, 'Attack', time('ATTACK', 3)); P(b + 6, 'Hold', time('HOLD', 3)); P(b + 1, 'Decay', time('DECAY', 3)); P(b + 2, 'Sustain', amt(F.n128)); P(b + 3, 'Release', time('DECAY', 3));
  P(b + 7, 'Attack curve', amt(F.curveUp, 128)); P(b + 8, 'Decay curve', amt(F.curveDown, 128)); P(b + 9, 'Release curve', amt(F.curveDown, 128));
  P(1130 + e, 'Quantize', list(L.QUANTIZE.map((t, i) => (i ? `${t} steps` : 'Off'))));
  P(b + 13, 'Loop', { max: 50, format: F.loop, control: 'knob' });
  P(b + 10, 'Legato', { ...sw, dynamic: when(mono) }); P(b + 11, 'Reset', { ...sw, dynamic: when((d) => !(mono(d) && get(d, b + 10))) }); P(b + 12, 'Free run', sw);
  for (let t = 0; t < 4; t++) if (e !== 1 || t) P(1084 + 5 * e + t, `Trigger ${t + 1}`, list(TRIGGERS)); // envelope 2's first trigger is always the note
}

// an envelope with Legato has no Reset; Legato counts while the voices are not polyphonic
const resets = Array.from({ length: 5 }, (_, e) => 238 + 14 * e).map((i) => [i, (_v, d) => (mono(d) && get(d, i - 1) ? null : 0), [0]]);
resets.forEach((l) => links(l[0] - 1, l));

/** Parameter number of step s (0-63) of LFO n. */
export const stepIndex = (n, s) => (s < 8 ? 308 + 19 * n + s : 799 + 56 * n + s - 8);
for (let n = 0; n < 5; n++) {
  const b = 297 + 19 * n;
  const steps = when((d) => get(d, b) === 10);
  card('lfo', `LFO ${n + 1}`);
  P(b, 'Wave', { ...list(['Sine', 'Triangle', 'Saw up', 'Saw down', 'Square', 'Pulse 27%', 'Pulse 13%', 'S&H', 'Noise', 'Random', 'Step']) });
  P(b + 2, 'BPM sync', sw); syncs(b + 2, [b + 1, 449, 13], [b + 4, 0, 0], [b + 5, 0, 0]);
  P(b + 1, 'Rate', synced(b + 2, L.LFO_SYNC, amt(table('LFO_RATE'))));
  P(b + 7, 'Level', amt(F.n128));
  P(b + 3, 'Trigger sync', list(['Poly', 'Single', 'Off']));
  P(b + 4, 'Delay', synced(b + 2, LEN, amt(table('TIME'), 127)));
  P(b + 5, 'Fade in', synced(b + 2, LEN, amt(table('FADE'), 127)));
  P(b + 6, 'Phase', amt(F.degrees, 360));
  P(b + 9, 'Smooth', { max: 127 });
  P(1135 + n, 'Quantize', list(L.QUANTIZE.map((t, i) => (i ? `${t} steps` : 'Off'))));
  P(b + 10, 'One-shot', { max: 2, ...list(['Off', 'On', 'Step']), dynamic: (d) => (get(d, b) === 10 || get(d, b + 10) === 2 ? {} : { options: named(['Off', 'On']), max: 1 }) });
  card('steps', `LFO ${n + 1} steps`);
  P(b + 8, 'Steps', { min: 2, max: 64, control: 'knob', dynamic: steps });
  P(1079 + n, 'Semitone lock', { ...sw, noNrpn: true, dynamic: steps });
  links(b, [b + 8, only((v) => v === 10), [8]], [1079 + n, only((v) => v === 10), [0]]);
  for (let s = 0; s < 64; s++) P(stepIndex(n, s), `Step ${s + 1}`, { ...amt(F.n64), dynamic: (d) => (get(d, b) !== 10 ? { hidden: true } : get(d, 1079 + n) ? { format: F.semi } : {}) });
}

// ------------------------------------------------------------------ routes of the matrix and the macros
const MODULE_NAMES = { Mutant1: 'Mutant 1', Mutant2: 'Mutant 2', Mutant3: 'Mutant 3', Mutant4: 'Mutant 4', ModMtrx: 'Matrix', CV: 'Mod out' };
export const TARGETS = [[0, 'Off']];
const MODULE_OF = [0]; const CODE_OF = [0];
for (const [module, name, first, names, codes] of MODULES) {
  const l = Array.isArray(names) ? names.map((n) => TARGET_NAMES[n] ?? n.replace(/^(OSC\d|Ring|Noise)(Vol|Pan)$/, (_, a, b2) => `${a.replace(/(\d)/, ' $1')} ${b2 === 'Vol' ? 'volume' : 'pan'}`).replace(/^(OSC\d|Ring|Nois)F1\/2$/, (_, a) => `${{ Ring: 'Ring', Nois: 'Noise' }[a] ?? a.replace(/(\d)/, ' $1')} split`).replace(/(\D)(\d)$/, '$1 $2').replace('  ', ' ')) : Array.from({ length: names }, (_, c) => ccLabel(c));
  l.forEach((n, i) => { TARGETS[first + i] = [first + i, `${MODULE_NAMES[name] ?? name}: ${n}`]; MODULE_OF[first + i] = module; CODE_OF[first + i] = codes[i] ?? codes[0] + i; });
}
export const SOURCE_LIST = [[0, 'Off'], ...SOURCES.slice(1).map((s, i) => [i + 1, SOURCE_NAMES[s] ?? s]), ...Array.from({ length: 128 }, (_, c) => [SOURCE_CC + c, ccLabel(c)])];
export const moduleOf = (t) => MODULE_OF[t] ?? 0;

/** A target and the module the unit files it under, as one list. */
const target = (key, label, o, m, x) => add({ key, label, offset: o, size: 2, littleEndian: true, options: TARGETS, control: 'list', get: (d) => word(d, o), set: (d, v) => { setWord(d, o, v); setWord(d, m, moduleOf(v)); }, ...x });
card('matrix', 'Mod matrix');
export const ROUTES = 32;
for (let n = 0; n < ROUTES; n++) {
  add({ key: `src${n + 1}`, label: 'Source', offset: MATRIX.source + 2 * n, size: 2, littleEndian: true, options: SOURCE_LIST, control: 'list', route: n, part: 'source' });
  target(`dst${n + 1}`, 'Target', MATRIX.target + 2 * n, MATRIX.module + 2 * n, { route: n, part: 'target' });
  add({ key: `dep${n + 1}`, label: 'Depth', offset: MATRIX.depth + 2 * n, size: 2, littleEndian: true, ...amt(F.depth), route: n, part: 'depth' });
}
/** Name of macro m as the unit shows it. */
export const ownName = (d, m) => d[MACRO.list + 2 * m + 1] !== 0;
for (let m = 0; m < 8; m++) {
  card('macros', `Macro ${m + 1}`);
  add({ key: `mname${m + 1}`, label: 'Name', offset: MACRO.list + 2 * m, options: [[-1, 'Own name'], ...named(L.MACRO_NAMES)], control: 'list', noNrpn: true,
    get: (d) => (ownName(d, m) ? -1 : d[MACRO.list + 2 * m]), set: (d, v) => { d[MACRO.list + 2 * m + 1] = v < 0 ? 1 : 0; if (v < 0) return; d[MACRO.list + 2 * m] = v; for (let k = 0; k < 17; k++) d[MACRO.name + 17 * m + k] = L.MACRO_NAMES[v].charCodeAt(k) || 0; } });
  P(791 + m, 'Value', { ...amt(F.n128), dynamic: when((d) => Array.from({ length: 8 }, (_, a) => word(d, MACRO.target + 2 * (8 * m + a))).some(Boolean)) }); // without a target the unit opens it at 0
  for (let a = 0; a < 8; a++) {
    const o = 2 * (8 * m + a);
    target(`m${m + 1}t${a + 1}`, `Target ${a + 1}`, MACRO.target + o, MACRO.module + o, { macro: m, assign: a, part: 'target' });
    add({ key: `m${m + 1}d${a + 1}`, label: 'Knob', offset: MACRO.depth + o, size: 2, littleEndian: true, ...amt(F.depth), macro: m, assign: a, part: 'depth' });
    add({ key: `m${m + 1}b${a + 1}`, label: 'Button', offset: MACRO.button + o, size: 2, littleEndian: true, ...amt(F.depth), macro: m, assign: a, part: 'button' });
  }
}

card('arp', 'Arpeggiator');
P(392, 'Tempo', { min: 300, max: 2400, format: F.tempo, noNrpn: true, get: (d) => get(d, 392), set: (d, v) => { set(d, 392, v); setWord(d, TEMPO_AT, v); } });
P(222, 'Clock lock', { ...sw, noNrpn: true });
P(398, 'Mode', list(['Up', 'Down', 'Up/Down', 'Up & Down', 'Order', 'Random', 'Chord', 'Phrase']));
P(401, 'Phrase', { min: 1, max: 64, ...list(Array.from({ length: 64 }, (_, i) => `Phrase ${i + 1}`), 1), dynamic: when((d) => get(d, 398) === 7) });
P(393, 'Division', list(L.DIVISION)); P(394, 'Swing', { ...amt(F.percent, 75), min: 50 }); P(395, 'Gate', { ...amt(F.percent, 100), min: 5 });
P(397, 'Octaves', { min: 1, max: 6 }); P(396, 'Octave mode', list(['Up', 'Down', 'Up/Down', 'Alternate', 'Alternate 2']));
P(399, 'Length', { max: 32, format: F.length, control: 'knob' }); P(1144, 'Step offset', { ...amt(F.offset32, 64), noNrpn: true });
P(402, 'Ratchet', { max: 127 }); P(403, 'Chance', amt(F.percent, 100)); P(400, 'Tap trigger', sw);

// ------------------------------------------------------------------ card order
const uniq = (l) => [...new Set(l)];
const ROWS = {
  'Mod matrix': Array.from({ length: ROUTES }, (_, n) => ({ label: `${n + 1}`, keys: [`src${n + 1}`, `dst${n + 1}`, `dep${n + 1}`] })),
  ...Object.fromEntries(Array.from({ length: 8 }, (_, m) => [`Macro ${m + 1}`, [{ label: 'Macro', keys: [`mname${m + 1}`, `p${791 + m}`] }, ...Array.from({ length: 8 }, (_v, a) => ({ label: `${a + 1}`, keys: [`m${m + 1}t${a + 1}`, `m${m + 1}d${a + 1}`, `m${m + 1}b${a + 1}`] }))]])),
};
export const LAYOUT = uniq(PARAMS.map((p) => p.group)).map((group) => ({ group, ...(ROWS[group] ? { rows: ROWS[group], wide: true } : /steps$/.test(group) ? { wide: true } : {}) }));

// ------------------------------------------------------------------ live changes
const EXPAND = (runs) => { const m = new Map(); for (const [i, n, a, b, c] of runs) for (let k = 0; k < n; k++) m.set(i + k, [a, b + k, c]); return m; };
const RIBBON = [[206, 1, 63, 59, 0], [207, 1, 63, 59, 1], [208, 1, 63, 59, 2], [210, 1, 63, 59, 3], [211, 1, 63, 59, 17], [212, 1, 63, 59, 16]];
const VOICES_9_16 = [[1122, 8, 113, 9, 255]];
const PLAIN = EXPAND([...NRPN, ...RIBBON, ...VOICES_9_16]); const SYNCED = EXPAND(NRPN_SYNC);
const TIMES8 = new Set([64, 65, 67, 58, 59, 60, 74, 75, 76, 113]);
const cc = (ch, a, b, hi, lo) => [[0xb0 | ch, 99, a], [0xb0 | ch, 98, b], [0xb0 | ch, 6, hi & 127], [0xb0 | ch, 38, lo & 127]];
const wide = (ch, a, b, v) => { const x = v < 0 ? v + 0x4000 : v; return cc(ch, a, b, x >> 7, x); };

/** Index -> the switch that decides which of its two NRPNs counts now. */
const MUTANT_SOURCE = new Set([61, 68, 91, 98]); // OSC Sync has its own source list
const SWITCH = new Map();
for (const [i, l] of LINKS) for (const [k, meaning] of l) if (meaning === asIs) SWITCH.set(k, i);
function second(d, i) {
  if (i === 165 || i === 189) return get(d, i - 1) === 8;
  if (MUTANT_SOURCE.has(i)) return get(d, i - 1) === 2;
  const s = SWITCH.get(i);
  return s !== undefined && get(d, s) === 1;
}

/** The NRPN messages of parameter p for its value in d, or null: the unit takes it only with the whole patch. */
export function nrpnOf(p, d, ch = 0) {
  if (p.noNrpn || p.whole) return null;
  if (p.nrpn) return wide(ch, ...p.nrpn, p.get(d));
  if (p.route !== undefined) {
    const n = p.route;
    if (p.part === 'depth') return wide(ch, 65, 64 + n, 8 * word(d, p.offset));
    const v = word(d, p.offset);
    if (p.part === 'target') return cc(ch, 62, n, ...targetCode(v));
    const c = sourceCode(v);
    return c === null ? null : cc(ch, 62, n, c < 128 ? 1 : 3, c & 127);
  }
  if (p.macro !== undefined) {
    const n = 48 + 8 * p.macro + p.assign; const v = word(d, p.offset);
    if (p.part === 'target') return cc(ch, 62, n, ...targetCode(v));
    return wide(ch, p.part === 'depth' ? 54 : 61, n, 8 * v);
  }
  const i = p.index;
  const k = (second(d, i) && SYNCED.get(i)) || PLAIN.get(i);
  if (!k) return null;
  const v = p.get ? p.get(d) : get(d, i);
  if (k[2] !== 255) return cc(ch, k[0], k[1], k[2], v < 0 ? v + 128 : v);
  if (k[0] === 65 && k[1] < 5 && v < 0) return cc(ch, k[0], k[1], (0x2000 + v) >> 7, v); // cents count from 0x2000
  return wide(ch, k[0], k[1], TIMES8.has(k[0]) && !(k[0] === 65 && k[1] < 5) ? 8 * v : v);
}
/** Its number in NRPNs: another order than the patch's. CC 64 has none, as the sustain pedal is a source of its own. */
const sourceCode = (v) => (v < SOURCE_CC ? SOURCE_CODES[v] : v === SOURCE_CC + 64 ? null : 40 + v - SOURCE_CC);
const targetCode = (t) => { const c = CODE_OF[t]; return [[2, 4, 5][c >> 7], c & 127]; };

export const BY_KEY = new Map(PARAMS.map((p) => [p.key, p]));

/** Parameter p's change as messages: its NRPN, with the values that came with it; null: only the whole patch carries it. */
export function changeOf(p, d, ch = 0) {
  const own = nrpnOf(p, d, ch);
  const along = LINKS.get(p.index);
  if (!own || !along) return own;
  return [...own, ...along.flatMap(([i]) => { const q = BY_KEY.get(`p${i}`); return q.dynamic?.(d).hidden ? [] : nrpnOf(q, d, ch) ?? []; })];
}

// ------------------------------------------------------------------ NRPNs from the unit (its knobs, with Param TX on NRPN)
const FROM = new Map(); // 'msb:lsb[:data msb]' -> [parameter, second list]
for (const p of PARAMS) {
  if (p.noNrpn || p.route !== undefined || p.macro !== undefined) continue;
  if (p.nrpn) { FROM.set(p.nrpn.join(':'), p); continue; }
  for (const m of [PLAIN, SYNCED]) { const k = m.get(p.index); if (k) FROM.set((k[2] === 255 ? k.slice(0, 2) : k).join(':'), p); }
}
const TARGET_OF = new Map(CODE_OF.map((c, t) => [c, t]));
const SOURCE_OF = new Map(SOURCE_LIST.map(([v]) => [sourceCode(v), v]));
/** Writes a received NRPN into d; the parameter's key, or null when it is none of a patch's. */
export function applyNrpn(d, a, b, hi, lo) {
  const v14 = (hi << 7) | lo;
  const v8 = v14 >> 3;
  const put = (key, v) => { const p = BY_KEY.get(key); if (!p) return null; writeShown(d, p, v); return key; };
  if (a === 62 && (hi === 2 || hi === 4 || hi === 5)) { const t = TARGET_OF.get(lo + { 2: 0, 4: 128, 5: 256 }[hi]); return t === undefined ? null : b < 32 ? put(`dst${b + 1}`, t) : b >= 48 && b < 112 ? put(`m${((b - 48) >> 3) + 1}t${((b - 48) & 7) + 1}`, t) : null; }
  if (a === 62 && b < 32 && (hi === 1 || hi === 3)) { const s = SOURCE_OF.get(lo + (hi === 1 ? 0 : 128)); return s === undefined ? null : put(`src${b + 1}`, s); }
  if (a === 65 && b >= 64 && b < 96) return put(`dep${b - 63}`, v8);
  if ((a === 54 || a === 61) && b >= 48 && b < 112) return put(`m${((b - 48) >> 3) + 1}${a === 54 ? 'd' : 'b'}${((b - 48) & 7) + 1}`, v8);
  const one = FROM.get(`${a}:${b}:${hi}`);
  const p = one ?? FROM.get(`${a}:${b}`);
  if (!p) return null;
  let v = one ? lo : TIMES8.has(a) && !(a === 65 && b < 5) ? v8 : v14;
  if (p.min < 0) v -= one ? (v > 63 ? 128 : 0) : v14 > 0x3000 ? 0x4000 : v14 > 0x1000 ? 0x2000 : 0;
  if (p.key === 'p4' && v > p.max && v <= 16) { set(d, 4, v); return p.key; } // the Deluxe's voices
  return put(p.key, v);
}
