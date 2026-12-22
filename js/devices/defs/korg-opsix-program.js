// Korg opsix program editor: whole programs from the files Korg's apps save (.op6program; one program of an .op6all /
// .op6lib), edited as opsix native and the unit's pages show them. Over MIDI the opsix neither sends nor receives
// programs (they travel over its USB network link), so this object works on files and the Head Library only.
//
// The data: "OP6P", u32 LE Performance length, u32 LE ObjectInfo length, u32 stamp, the Performance message, the
// ObjectInfo message, then zeros (room for edits that make the messages longer). Both messages are Korg's own
// protobuf bytes (korg-opsix-pb.js), so an untouched program saves byte for byte as it was read. The voice (an
// Operator6Model) is the bytes of Performance.track[0].instrument_track.Program.patch[0].data. Decoded models are
// cached by stamp; every edit writes the bytes again with a new stamp.
//
// Values, ranges and texts: the stored units (seconds, percent, semitones, Hz) are the files' own; ranges and
// display texts from the opsix Owner's Manual (E6) "List of parameters" (pp. 35-41) and its Waveform / LFO Wave
// lists; the order and meaning of list values from the OS's protobuf enums (korg-opsix-schema.js) and opsix
// native's own UI tables (waveforms: UI order -> enum at file offset 0x2061788, LFO waves at 0x205cbe4, waveshaper
// names at 0xeb9420 of opsix_native.exe 3.1.2, read statically). Inferred mappings say so in their help.
// Master effects: korg-opsix-fx.js; virtual patches: korg-opsix-vp.js; sequencer: korg-opsix-seq.js. Not here: the
// track EQ (off and flat in every factory and user program; no page on the unit), motion lane destinations (set
// on the unit), Active Sequencer (intdocs/OPSIX_PLAN.md).

import * as PB from './korg-opsix-pb.js';
import { INIT_PERFORMANCE, INIT_INFO } from './korg-opsix-init.js';
import { ALGORITHMS } from './korg-opsix-data.js';
import { graphOf, presetSpec, algorithmSvg, ALG_TITLE } from './korg-opsix-draw.js';
import { FX_TYPES, FX_BY_TYPE, NOTE_LENGTHS, fxType, fxMessage, storeFx, setFxType, knobScale } from './korg-opsix-fx.js';
import { vpParams, releaseFx } from './korg-opsix-vp.js';
import { seqParams, seqPattern } from './korg-opsix-seq.js';
import { blockChain } from './fx-blocks.js';
import { h, toast, pickFiles, downloadBlob, safeFileName } from '../../core/ui/dom.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';

export const FAMILY = 'korg-opsix-program';
const MAGIC = [0x4f, 0x50, 0x36, 0x50]; // "OP6P"
const HEAD = 16;
const SLACK = 4096;
export const PROGRAM_SIZE = 32768; // the usual size (a program is about 15 KB); larger programs get a larger array

// ------------------------------------------------------------------ data <-> messages
const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const newStamp = () => (Math.floor(Math.random() * 0xfffffffe) + 1) >>> 0;
const u32 = (d, i) => (d[i] | (d[i + 1] << 8) | (d[i + 2] << 16) | (d[i + 3] << 24)) >>> 0;
const put32 = (d, i, v) => { d[i] = v & 255; d[i + 1] = (v >>> 8) & 255; d[i + 2] = (v >>> 16) & 255; d[i + 3] = (v >>> 24) & 255; };
export const isProgramData = (d) => !!d && d.length >= HEAD && MAGIC.every((x, i) => d[i] === x);

/** Program data from Performance and ObjectInfo bytes. */
export function pack(perf, info, size = 0) {
  const need = HEAD + perf.length + info.length;
  const d = new Uint8Array(Math.max(size, PROGRAM_SIZE, Math.ceil((need + SLACK) / 1024) * 1024));
  d.set(MAGIC, 0);
  write(d, perf, info);
  return d;
}
function write(d, perf, info) {
  const need = HEAD + perf.length + info.length;
  if (need > d.length) throw new Error(`This change makes the program ${need} bytes, more than the editor's ${d.length}: save it and open the file again.`);
  put32(d, 4, perf.length);
  put32(d, 8, info.length);
  put32(d, 12, newStamp());
  d.set(perf, HEAD);
  d.set(info, HEAD + perf.length);
  d.fill(0, need);
}
/** {perf, info} bytes of program data. */
export function unpack(d) {
  if (!isProgramData(d)) return null;
  const pl = u32(d, 4);
  const il = u32(d, 8);
  if (HEAD + pl + il > d.length) return null;
  return { perf: d.subarray(HEAD, HEAD + pl), info: d.subarray(HEAD + pl, HEAD + pl + il) };
}

let initBytes = null;
export function initProgram() {
  initBytes ??= pack(b64(INIT_PERFORMANCE), b64(INIT_INFO));
  return pack(b64(INIT_PERFORMANCE), b64(INIT_INFO)); // a fresh stamp each time
}

// decoded programs by stamp + lengths (the few last ones: the editor reads one program at a time)
const cache = new Map();
const keyOf = (d) => `${u32(d, 12)}:${u32(d, 4)}:${u32(d, 8)}`;
/** The decoded program: {perf, info, prog, track, voice} (voice: the Operator6Model, or null). */
export function model(d) {
  if (deferred?.d === d) return deferred.m;
  if (!isProgramData(d)) d = initBytes ?? initProgram();
  const key = keyOf(d);
  let m = cache.get(key);
  if (m) { cache.delete(key); cache.set(key, m); return m; }
  const u = unpack(d);
  const perf = PB.decode(u.perf, 'Performance');
  const info = PB.decode(u.info, 'ObjectInfo');
  const track = PB.getPath(perf, 'track.0.instrument_track');
  const prog = track?.Program ?? null;
  const raw = prog?.patch?.[0]?.data;
  m = { perf, info, track, prog, voice: raw?.length ? PB.decode(raw, 'Operator6Model') : null };
  cache.set(key, m);
  while (cache.size > 8) cache.delete(cache.keys().next().value);
  return m;
}
/** Write an edited model back into d (in place, new stamp); inside batch(d) only once, at its end. */
function commit(d, m, voiceChanged = true) {
  if (deferred?.d === d) { deferred.m = m; deferred.voice ||= voiceChanged; deferred.dirty = true; return; }
  const old = keyOf(d);
  if (voiceChanged && m.voice && m.prog?.patch?.[0]) m.prog.patch[0].data = PB.encode(m.voice);
  write(d, PB.encode(m.perf), PB.encode(m.info));
  cache.delete(old);
  cache.set(keyOf(d), m);
}

// many edits of one program's data, written back once (the Generator's children set 1,497 settings: one encode
// instead of one each). d gets a stamp of its own first, so a copy of other data never shares that data's model.
let deferred = null;
/** fn() with every edit of d kept in its model and written into d once, at the end. Returns fn's result. */
export function batch(d, fn) {
  if (deferred || !isProgramData(d)) return fn();
  put32(d, 12, newStamp());
  deferred = { d, m: model(d), voice: false, dirty: false };
  try { return fn(); } finally {
    const x = deferred;
    deferred = null;
    if (x.dirty) commit(d, x.m, x.voice);
  }
}

// ------------------------------------------------------------------ files
const PROGRAM_FILE_INFO = () => PB.create('FileInfo', {
  korg_file_version: 1,
  payload_info: [PB.create('PayloadInfo', { type: '.op6program', version: 2, num_items: 1 }), PB.create('PayloadInfo', { type: 'ObjectInfo', num_items: 1 })],
});

/** An .op6program file of program data, as Korg's apps write it. */
export function programFile(d) {
  const u = unpack(d) ?? unpack(initProgram());
  return PB.writeContainer(PROGRAM_FILE_INFO(), [u.perf, u.info]);
}

/** Programs in a Korg file: [{data, name, label}] (an .op6program: one; an .op6all / .op6lib: each in its list). */
export function programsOf(bytes) {
  const c = PB.readContainer(bytes);
  if (!c?.payloads.length) return [];
  const p0 = c.payloads[0];
  if (p0.type === '.op6program' || p0.type === 'Performance') { // 'Performance': the unit's own program files
    const infoP = c.payloads.find((p) => p.type === 'ObjectInfo');
    const info = infoP?.bytes ?? PB.encode(PB.create('ObjectInfo'));
    const perf = PB.decode(p0.bytes, 'Performance');
    const name = (PB.decode(info, 'ObjectInfo').name || perf.name || '').trim();
    return [{ data: pack(p0.bytes, info), name, label: name }];
  }
  if (p0.type === '.op6all' || p0.type === '.op6lib') {
    // the factory .op6All and an .op6lib: one SoundListBundle; the Sound Librarian's .op6all: favourites, global
    // settings, then the SoundListBundle (the last chunk)
    const bundle = PB.decode(p0.type === '.op6all' && c.more.length ? c.more[c.more.length - 1] : p0.bytes, 'SoundListBundle');
    const out = [];
    (bundle.item || []).forEach((it, i) => {
      if (!it.performance) return;
      const info = it.info ?? PB.create('ObjectInfo');
      const name = (info.name || it.performance.name || '').trim();
      out.push({ data: pack(PB.encode(it.performance), PB.encode(info)), name, label: `${String(i + 1).padStart(3, '0')} ${name}` });
    });
    return out;
  }
  return [];
}

// The opsix's own categories (ObjectInfo.instrument_main_category; "Template" and none: the name decides) as Head
// Library categories.
const CATEGORY_IDS = {
  Keyboard: 'keyboards', 'Bell/Decay': 'bell', FastSynth: 'other-synth', SlowSynth: 'other-synth', 'Pad/Strings': 'soft-pad',
  Bass: 'synth-bass', 'SFX/Perc': 'synth-fx', 'Arp/Seq': 'pulsating', Lead: 'hard-lead', Motion: 'pulsating',
};
/** The Head Library category of an opsix category, or null. */
export const opsixCategoryId = (c) => CATEGORY_IDS[String(c || '').trim()] ?? null;
/** The opsix category of program data ('' for none). */
export const categoryOf = (d) => { try { return model(d).info?.instrument_main_category?.[0] ?? ''; } catch { return ''; } };

/** Head Library: the programs of an opsix file (def.readFile). */
export function readFile(name, bytes) {
  if (!/\.op6(program|all|lib)$/i.test(String(name?.name ?? name ?? '')) && !PB.isKorgFile(bytes)) return null;
  let list = [];
  try { list = programsOf(bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes)); } catch { return null; }
  if (!list.length) return null;
  return list.map((p) => ({ object: 'program', data: p.data, label: p.label, name: p.name }));
}

// ------------------------------------------------------------------ value conversions
const fix = (x, n) => (Math.round(x * 10 ** n) / 10 ** n).toFixed(n);
const sign = (s) => (s.startsWith('-') || s === '0' || /^0\.0*$/.test(s) ? s : `+${s}`);
// times (0 ms - 90 s) and LFO speeds (0.01-100 Hz) as steps on a grid that gets coarser by decade, so the texts
// the unit shows (and round values) are exact and a knob turns about as far for each decade
const seg = (grid, x) => grid.reduce((c, g) => (x >= g[0] ? g : c), grid[0]);
const TGRID = [[0, 0, 0.0001], [1000, 0.1, 0.001], [1900, 1, 0.01], [2800, 10, 0.1]]; // [first step, seconds, seconds per step]
const timeS = (v) => { const g = seg(TGRID, v); return Number((g[1] + (v - g[0]) * g[2]).toFixed(4)); };
const timeV = (sec) => { const g = TGRID.reduce((c, x) => (sec >= x[1] - 1e-9 ? x : c), TGRID[0]); return g[0] + Math.round((Math.max(0, sec) - g[1]) / g[2]); };
const timeText = (s) => (s < 0.1 ? `${fix(s * 1000, 1)} ms` : s < 1 ? `${fix(s * 1000, 0)} ms` : `${fix(s, s < 10 ? 2 : 1)} s`);
const HGRID = [[0, 0.01, 0.01], [999, 10, 0.1]];
const hzF = (v) => { const g = seg(HGRID, v); return Number((g[1] + (v - g[0]) * g[2]).toFixed(2)); };
const hzV = (f) => { const g = HGRID.reduce((c, x) => (f >= x[1] - 1e-9 ? x : c), HGRID[0]); return Math.max(0, g[0] + Math.round((f - g[1]) / g[2])); };
const T0 = 0.001; // the translator's 0..1 time scale: logarithmic from 1 ms to 90 s
const noteName = (n) => `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][n % 12]}${Math.floor(n / 12) - 1}`;
const hzText = (f) => (f >= 1000 ? `${fix(f / 1000, 2)} kHz` : `${fix(f, f < 100 ? 2 : 1)} Hz`);

// ------------------------------------------------------------------ parameters
// root: where the path starts: v = the voice (Operator6Model), p = Program, t = the instrument track, f = Performance
const ROOT = { v: (m) => m.voice, p: (m) => m.prog, t: (m) => m.track, f: (m) => m.perf };
function readAt(m, root, path) {
  const r = ROOT[root](m);
  return r ? PB.getPath(r, path) : undefined;
}
function writeAt(m, root, path, value) {
  const r = ROOT[root](m);
  if (!r) throw new Error('This program has no opsix voice to edit.');
  PB.setPath(r, path, value);
}

/**
 * A parameter on a wrapper (FloatParameter / IntParameter / BoolParameter) at `path` (".value" added).
 * o: {kind: 'pct' | 'num' | 'int' | 'bool' | 'list' | 'time' | 'hz', step (stored units per value step), min, max
 *     (in values), def (the stored value the unit uses when the file has no wrapper at all; a wrapper without a
 *     value is 0, as the unit writes zeros), whole (a message: def holds only while the program lacks it; in it a
 *     missing wrapper is 0), fill (m: run before a write, e.g. to give a missing message the unit's values), unit,
 *     options, format, writes: [more paths written with the same value], help, readOnly}
 */
function W(key, label, group, section, root, path, o = {}) {
  const kind = o.kind || 'num';
  const step = o.step ?? 1;
  const def = o.def ?? (kind === 'bool' ? false : 0);
  const toV = {
    bool: (x) => (x ? 1 : 0), list: (x) => x, int: (x) => x,
    time: timeV, hz: hzV,
  }[kind] || ((x) => Math.round(x / step));
  const toS = {
    bool: (v) => !!v, list: (v) => v, int: (v) => v,
    time: timeS, hz: hzF,
  }[kind] || ((v) => Number((v * step).toPrecision(7)));
  const unitTxt = o.unit ? (o.unit === '%' ? '%' : ` ${o.unit}`) : '';
  const decimals = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  const format = o.format || (kind === 'time' ? (v) => timeText(timeS(v))
    : kind === 'hz' ? (v) => `${fix(hzF(v), 2)} Hz`
      : kind === 'bool' || o.options ? undefined
        : (v) => `${o.signed ? sign(fix(v * step, decimals)) : fix(v * step, decimals)}${unitTxt}`);
  const p = {
    key, label, group, section,
    min: o.min ?? (kind === 'bool' ? 0 : 0), max: o.max ?? (kind === 'bool' ? 1 : 100),
    help: o.help,
    // a wrapper without a value is 0 (the opsix leaves zeros out); a missing wrapper is the unit's default, def
    // [unit, link: LFO note lengths, effect operators, arp mode, 2026-12-16]
    get: (d) => {
      const m = model(d);
      const w = readAt(m, root, path);
      const zero = kind === 'bool' ? false : 0;
      if (w !== undefined) return toV(w.value ?? zero);
      return toV(o.whole && readAt(m, root, o.whole) !== undefined ? zero : def);
    },
    set: (d, v) => {
      const m = model(d);
      const s = toS(v);
      o.fill?.(m);
      writeAt(m, root, `${path}.value`, s);
      for (const w of o.writes || []) writeAt(m, root, `${w}.value`, s);
      for (const w of o.writesF || []) if (PB.getPath(m.perf ?? {}, w.split('.').slice(0, 2).join('.'))) writeAt(m, 'f', `${w}.value`, s);
      commit(d, m, root === 'v');
    },
  };
  if (kind === 'bool') p.options = o.options || [[0, 'Off'], [1, 'On']];
  else if (o.options) p.options = o.options;
  if (format) p.format = format;
  if (o.readOnly) p.readOnly = true;
  if (o.dynamic) p.dynamic = o.dynamic;
  // where the value is kept and how a value becomes the stored one (the text check against the unit: tools/korg)
  Object.defineProperty(p, 'pb', { value: { root, path, toS, toV }, enumerable: false });
  return p;
}

// ------------------------------------------------------------------ lists (the unit's texts)
// Operator mode (Operator.OperatorMode), in the unit's order (manual p.43)
export const OP_MODES = [[0, 'FM'], [1, 'Ring Mod.'], [3, 'Filter'], [4, 'Filter FM'], [2, 'Wave Folder'], [5, 'Effect'], [-2, 'Bypass'], [-1, 'Mute']];
// Waveform List (manual p.84) in the unit's order -> OPE6Oscillator.OscillatorType (opsix native's table)
export const WAVES = [[7, 'SIN'], [1, 'SIN 12BIT'], [0, 'SIN 8BIT'], [9, 'TRI'], [8, 'SAW'], [4, 'SAW HD'], [10, 'SQR'], [5, 'SQR HD'],
  [17, 'ADTV SAW3'], [18, 'ADTV SQR3'], [19, 'ADTV TRI3'], [20, 'ADTV 12345'], [21, 'ADTV 1+2'], [22, 'ADTV 1+3'], [23, 'ADTV 1+4'], [24, 'ADTV 1+5'],
  [25, 'ADTV 1+6'], [26, 'ADTV 1+7'], [27, 'ADTV 1+8'], [6, 'NOISE S/H'], [11, 'NOISE WHITE'], [96, 'NOISE PINK'], [97, 'NOISE BLUE']];
// operator filter types (FilterOperator.FilterOperatorType 0-11; manual p.44)
const OP_FILTERS = ['LPF', 'HPF', 'BPF', 'BRF', 'MG LPF12', 'MG LPF24', 'MG HPF12', 'MG HPF24', 'MG BPF6', 'MG BPF12', 'MS-20 LPF', 'MS-20 HPF'].map((t, i) => [i, t]);
// effect operator types (EffectOperator.EffectOperatorType 1-10; manual p.46)
const OP_FX = ['PEAK EQ', 'SHELV EQ', 'PHASER', 'SHORT DELAY', 'COMB', 'DIST', 'DRIVE', 'DEC', 'WAVESHAPER', 'PUNCH'].map((t, i) => [i + 1, t]);
// Waveshaper.WaveshaperType 0-59 (opsix native's names)
const SHAPES = ('Sine|2 Cycle|Frequency 3|Frequency 7|10 Cycle|Cocoon|Double Sine|Phase|20 Cycle|Attack Up|Symmetry|Frequency 8|Resonant 1|'
  + 'Resonant 2|Zinger|Geo Graphic|Reptile|Sync Ster|Profile|Star|Take1|Vital Signs|Forest|Zigzag|High Pass|Line Sine 1|Ws Bass|Soft Curve|'
  + 'Smoothy|Log Sine 1|Take 2|Take 3|Take 4|Take 5|Experiment|Real Steep|Pulse 5|Boww Bass|Pulse Octave|Inverter 1|Integers|Super Square|'
  + 'Line Sine 2|Comb|Snake|Rezzo|Super Resonant|Accordion|Triangles|Inverter 2|7th Resonant|Waves|Take 6|Exciter|Booster|Claver|Soft Road|'
  + 'Rubber|Parabola|Wurly').split('|').map((t, i) => [i, t]);
// LFO Wave List (manual p.55) in the unit's order -> LFO.Waveform (opsix native's table)
export const LFO_WAVES = [[0, 'TRI'], [1, 'SAW DOWN'], [2, 'SAW UP'], [3, 'SQR'], [4, 'SIN'], [13, 'S/H'], [5, 'GTR'], [6, 'X.TRI'], [7, 'X.SAW DOWN'],
  [8, 'X.SAW UP'], [9, 'TRI4'], [10, 'TRI6'], [11, 'SAW4 DOWN'], [12, 'SAW6 DOWN'], [15, 'S.RND TIME'], [14, 'S.RND LVTIME'], [16, 'RND LEVEL'],
  [18, 'RND TIME'], [17, 'RND LVTIME'], [19, 'TRI+'], [20, 'SAW DOWN+'], [21, 'SAW UP+'], [22, 'SQR+']];
// the main filter (manual p.58): the type is which member of the Filter oneof is present
export const FILTERS = [
  ['two_pole_resonant_low_pass_filter', 'LPF 12'], ['four_pole_resonant_low_pass_filter', 'LPF 24'], ['ms20_low_pass_filter', 'LPF MS-20'],
  ['polysix_filter', 'LPF POLY6'], ['two_pole_resonant_high_pass_filter', 'HPF 12'], ['four_pole_resonant_high_pass_filter', 'HPF 24'],
  ['ms20_high_pass_filter', 'HPF MS-20'], ['two_pole_resonant_band_pass_filter', 'BPF 6'], ['four_pole_resonant_band_pass_filter', 'BPF 12'],
  ['two_pole_resonant_band_reject_filter', 'BRF 6'], ['four_pole_resonant_band_reject_filter', 'BRF 12'],
];
const CURVE_TEXT = (v) => (v === 0 ? '0 (LIN)' : v === 10 ? '10 (EXP)' : String(v));

// ------------------------------------------------------------------ the voice page
const algOf = (m) => (m.voice && PB.getPath(m.voice, 'osc.use_user_algorithm.value') ? 40 : (PB.getPath(m.voice ?? {}, 'osc.algorithm_selector.value') ?? 0));
const VOICE = [
  {
    key: 'algorithm', label: 'Algorithm', group: 'Algorithm', section: 'voice', min: 0, max: 40,
    options: [...Array.from({ length: 40 }, (_, i) => [i, String(i + 1)]), [40, 'User']],
    help: 'Algorithm 1-40 or the program\'s own (User; its matrix is on the User Algorithm tab).',
    get: (d) => algOf(model(d)),
    set: (d, v) => {
      const m = model(d);
      writeAt(m, 'v', 'osc.use_user_algorithm.value', v >= 40);
      writeAt(m, 'v', 'osc.algorithm_selector.value', Math.min(v, 40));
      commit(d, m);
    },
  },
  W('algFb', 'ALG FB', 'Algorithm', 'voice', 'v', 'osc.feedback_level_percent', { kind: 'pct', unit: '%', help: 'The algorithm\'s feedback (ALG FB, 0-100 %).' }),
  W('phase', 'OSC Phase', 'Algorithm', 'voice', 'v', 'osc.phase_init_mode', { kind: 'list', max: 2, options: [[0, 'Sync'], [1, 'Free'], [2, 'Random']], help: 'Oscillator phase at note-on (Operator6Osc.PhaseInitMode KeyTrack / Free / Random).' }),
  W('lofi', 'Lo-Fi', 'Algorithm', 'voice', 'v', 'osc.lofi_mode', { kind: 'bool' }),
  W('level', 'Program Level', 'Program', 'voice', 'p', 'volume_db', { step: 0.1, min: -600, max: 60, unit: 'dB', signed: true, help: 'Program level (-Inf...+6 dB; the editor stops at -60 dB).' }),
  W('transpose', 'Transpose', 'Program', 'voice', 'v', 'pitch.transpose_semitones', { kind: 'int', min: -12, max: 12, signed: true, format: (v) => `${v > 0 ? '+' : ''}${v}` }),
  W('octave', 'Octave', 'Program', 'voice', 'v', 'pitch.transpose_octaves', { kind: 'int', min: -2, max: 2, format: (v) => `${v > 0 ? '+' : ''}${v}` }),
  // the unit's own text: semitones with two decimals, one step a cent (descriptor "OP6 Pitch Mod Tune" [unit, link])
  W('tune', 'Tune', 'Program', 'voice', 'v', 'pitch.tune_cents', { min: -1200, max: 1200, format: (v) => `${sign(fix(v / 100, 2))} semi`, help: 'Program tune, -12.00 to +12.00 semitones in cents.' }),
  W('bendUp', 'Bend Up', 'Program', 'voice', 'v', 'pitch.pitch_bend_range_up', { kind: 'int', min: -60, max: 60, format: (v) => `${v > 0 ? '+' : ''}${v} semi` }),
  W('bendDown', 'Bend Down', 'Program', 'voice', 'v', 'pitch.pitch_bend_range_down', { kind: 'int', min: -60, max: 60, format: (v) => `${v > 0 ? '+' : ''}${v} semi`, help: 'Bend range below the wheel\'s centre: negative for a normal bend down (-60...+60 semitones).' }),
  W('voiceMode', 'Voice Mode', 'Voice', 'voice', 'p', 'voice_assignment_settings.mode', { kind: 'list', max: 1, options: [[0, 'Poly'], [1, 'Mono']] }),
  W('legato', 'Mono Legato', 'Voice', 'voice', 'p', 'voice_assignment_settings.mono_legato', { kind: 'bool' }),
  W('unison', 'Unison', 'Voice', 'voice', 'p', 'voice_assignment_settings.num_unison_voices', { kind: 'int', min: 1, max: 8, def: 1, format: (v) => (v <= 1 ? 'Off' : String(v)) }),
  W('unisonDetune', 'Unison Detune', 'Voice', 'voice', 'p', 'voice_assignment_settings.unison_detune_cents', { min: 0, max: 200, unit: 'cents' }),
  W('unisonSpread', 'Unison Spread', 'Voice', 'voice', 'p', 'voice_assignment_settings.unison_stereo_spread_unsigned_percent', { unit: '%' }),
  W('glide', 'Glide', 'Voice', 'voice', 'v', 'pitch.portamento.enable', { kind: 'list', max: 2, options: [[0, 'Off'], [1, 'On'], [2, 'Legato']], help: 'Glide Off / On / Legato (1 and 2 as the factory programs store them).' }),
  W('glideTime', 'Glide Time', 'Voice', 'voice', 'v', 'pitch.portamento.time_secs', { kind: 'time', max: timeV(50) }),
];

// ------------------------------------------------------------------ the user algorithm (ALG R1-R6)
const ua = (r, what) => `osc.user_algorithm_proto.oneoperatorproto.${r}.${what}`;
const USER = [];
for (let r = 0; r < 6; r++) {
  USER.push(W(`u${r + 1}out`, `OP${r + 1} Out`, 'Matrix', 'user', 'v', ua(r, 'directout_sw'), { kind: 'bool', help: `OP${r + 1} goes to the output (a carrier).` }));
  for (let s = 0; s < 6; s++) {
    USER.push(W(`u${r + 1}from${s + 1}`, s === r ? `OP${r + 1} FB` : `from OP${s + 1}`, 'Matrix', 'user', 'v', ua(r, `op${s + 1}intensity_percent`),
      { kind: 'pct', unit: '%', help: s === r ? `OP${r + 1} feeds back into itself.` : `How much OP${s + 1} modulates OP${r + 1} (ALG R${r + 1}).` }));
  }
}
/** The connections as korg-opsix-draw takes them, from a model. */
export function userSpec(m) {
  return Array.from({ length: 6 }, (_, r) => ({
    out: !!readAt(m, 'v', `${ua(r, 'directout_sw')}.value`),
    in: Array.from({ length: 6 }, (_, s) => [s + 1, readAt(m, 'v', `${ua(r, `op${s + 1}intensity_percent`)}.value`) ?? 0]).filter(([, a]) => a > 0),
  }));
}
const specOf = (m) => { const a = algOf(m); return a >= 40 ? userSpec(m) : presetSpec(ALGORITHMS[a]); };

// ------------------------------------------------------------------ operators
const op = (n, path) => `osc.operatorProto.${n}.${path}`;
const modeIs = (n, modes) => (data) => ({ hidden: !modes.includes(readAt(model(data), 'v', `${op(n, 'operatormode')}.value`) ?? 0) });
const fxIs = (n, types) => (data) => {
  const m = model(data);
  const mode = readAt(m, 'v', `${op(n, 'operatormode')}.value`) ?? 0;
  const t = readAt(m, 'v', op(n, 'effect_operator')) === undefined ? 1 : readAt(m, 'v', `${op(n, 'effect_operator.type')}.value`) ?? 0;
  return { hidden: mode !== 5 || !types.includes(t) };
};
// An operator without an effect operator (INIT) has the unit's defaults; once the message exists every missing field
// is 0 (OP1 with only a type written: mix 0, phaser feedback 0, delay 1 ms, Bit 2.00) [unit, link, 2026-12-16]. So
// the first write gives the message the defaults, as the unit's own save does [unit, buttons].
const EO_DEFAULTS = [['type', 1], ['osc_mix', 50], ['phaser.feedback', 50], ['shortDelay.time', 0.15], ['shortDelay.feedback', 50],
  ['combFilter.feedback', 50], ['distortion.distortion', 50], ['decimator.freq', 8], ['decimator.mix', 24]];
function fillEffectOperator(m, n) {
  if (readAt(m, 'v', op(n, 'effect_operator')) !== undefined) return;
  for (const [x, v] of EO_DEFAULTS) writeAt(m, 'v', `${op(n, `effect_operator.${x}`)}.value`, v);
}
const ratioMode = (n, want) => (data) => ({ hidden: !!readAt(model(data), 'v', `${op(n, 'ope6pitch.key_sync')}.value`) !== want });
const coarseText = (v) => (v <= 0 ? `1/${2 ** (1 - v)}` : String(v));

function operatorParams(n) {
  const s = `op${n + 1}`;
  const k = (x) => `${s}${x}`;
  const M = (key, label, path, o) => W(k(key), label, 'Mode', s, 'v', op(n, path),
    /^effect_operator\./.test(path) ? { ...o, whole: op(n, 'effect_operator'), fill: (m) => fillEffectOperator(m, n) } : o);
  return [
    W(k('mode'), 'Mode', 'Mode', s, 'v', op(n, 'operatormode'), { kind: 'list', min: -2, max: 5, options: OP_MODES }),
    W(k('wave'), 'Wave', 'Mode', s, 'v', op(n, 'ope6oscillator.oscillatortype'), { kind: 'list', max: 97, options: WAVES, dynamic: modeIs(n, [0, 1, 2, 4]) }),
    M('fb', 'Feedback', 'fmoperator.feedback_percent', { unit: '%', dynamic: modeIs(n, [0]) }),
    // the unit's text counts down: stored 1 is 99%, 99 is 1%, 0 is OFF (descriptor "PWM" [unit, link])
    M('width', 'Wave Width', 'fmoperator.pwm_duty_percent', { kind: 'int', max: 99, format: (v) => (v === 0 ? 'OFF' : `${100 - v}%`), dynamic: modeIs(n, [0]) }),
    M('ringDepth', 'Ring Depth', 'ringmodulator.mix_percent', { unit: '%', dynamic: modeIs(n, [1]) }),
    M('ringShape', 'Shape', 'ringmodulator.shape_percent', { unit: '%', dynamic: modeIs(n, [1]) }),
    M('fType', 'Filter Type', 'filteroperator.filtertype', { kind: 'list', max: 11, options: OP_FILTERS, dynamic: modeIs(n, [3, 4]) }),
    M('fCutoff', 'Cutoff', 'filteroperator.noteoffset_percent', { step: 0.1, min: -500, max: 500, unit: 'semi', signed: true, dynamic: modeIs(n, [3, 4]) }),
    M('fReso', 'Resonance', 'filteroperator.resonance_percent', { unit: '%', dynamic: modeIs(n, [3, 4]) }),
    M('fMix', 'OSC Mix', 'filteroperator.osclevel_percent', { unit: '%', dynamic: modeIs(n, [3]) }),
    M('wfGain', 'Gain', 'wavefolder.gain_percent', { unit: '%', dynamic: modeIs(n, [2]) }),
    M('wfMix', 'OSC Mix', 'wavefolder.osc_mix', { unit: '%', dynamic: modeIs(n, [2]) }),
    M('wfBias', 'Bias', 'wavefolder.bias_percent', { min: -100, max: 100, unit: '%', signed: true, dynamic: modeIs(n, [2]) }),
    // without an effect operator (INIT): the unit's defaults (EO_DEFAULTS), which a first write fills in
    M('fx', 'Effect Type', 'effect_operator.type', { kind: 'list', min: 1, max: 10, def: 1, options: OP_FX, dynamic: modeIs(n, [5]) }),
    M('fxMix', 'OSC Mix', 'effect_operator.osc_mix', { def: 50, unit: '%', dynamic: modeIs(n, [5]) }),
    M('eqFreq', 'Frequency', 'effect_operator.peakingEQ.freq', { step: 0.1, min: -500, max: 500, unit: 'semi', signed: true, dynamic: fxIs(n, [1]) }),
    M('eqGain', 'Gain', 'effect_operator.peakingEQ.gain', { step: 0.1, min: -180, max: 180, unit: 'dB', signed: true, dynamic: fxIs(n, [1]) }),
    M('shLow', 'Low Gain', 'effect_operator.shelvingEQ.lowgain', { step: 0.1, min: -180, max: 180, unit: 'dB', signed: true, dynamic: fxIs(n, [2]) }),
    M('shHigh', 'High Gain', 'effect_operator.shelvingEQ.highgain', { step: 0.1, min: -180, max: 180, unit: 'dB', signed: true, dynamic: fxIs(n, [2]) }),
    M('phFreq', 'Frequency', 'effect_operator.phaser.noteoffset_percent', { step: 0.1, min: -500, max: 500, unit: 'semi', signed: true, dynamic: fxIs(n, [3]) }),
    M('phFb', 'Feedback', 'effect_operator.phaser.feedback', { def: 50, min: -100, max: 100, unit: '%', signed: true, dynamic: fxIs(n, [3]) }),
    M('dlTime', 'Time', 'effect_operator.shortDelay.time', { def: 0.15, step: 0.001, min: 1, max: 300, format: (v) => `${v} ms`, dynamic: fxIs(n, [4]) }),
    M('dlFb', 'Feedback', 'effect_operator.shortDelay.feedback', { def: 50, unit: '%', dynamic: fxIs(n, [4]) }),
    M('cbFreq', 'Frequency', 'effect_operator.combFilter.noteoffset_percent', { step: 0.1, min: -500, max: 500, unit: 'semi', signed: true, dynamic: fxIs(n, [5]) }),
    M('cbFb', 'Feedback', 'effect_operator.combFilter.feedback', { def: 50, min: -100, max: 100, unit: '%', signed: true, dynamic: fxIs(n, [5]) }),
    M('dist', 'Distortion', 'effect_operator.distortion.distortion', { def: 50, unit: '%', dynamic: fxIs(n, [6]) }),
    M('distLow', 'Low Gain', 'effect_operator.distortion.lowgain', { step: 0.1, min: -180, max: 180, unit: 'dB', signed: true, dynamic: fxIs(n, [6]) }),
    M('drive', 'Drive', 'effect_operator.drive.drive', { unit: '%', dynamic: fxIs(n, [7]) }),
    M('driveLow', 'Low Gain', 'effect_operator.drive.lowgain', { step: 0.1, min: -180, max: 180, unit: 'dB', signed: true, dynamic: fxIs(n, [7]) }),
    M('decFreq', 'Frequency', 'effect_operator.decimator.freq', { def: 8, step: 0.01, min: 200, max: 25600, dynamic: fxIs(n, [8]) }),
    // stored as "mix", the unit's object Decimator|Bit (2.00-24.00; a stored value above 24 shows as 24.00) [unit, link]
    M('decMix', 'Bit', 'effect_operator.decimator.mix', { def: 24, step: 0.01, min: 200, max: 2400, format: (v) => fix(Math.min(2400, Math.max(200, v)) / 100, 2), help: 'DEC Bit, 2.00-24.00. About 100 factory programs store 100.00 here: the opsix shows those as 24.00.', dynamic: fxIs(n, [8]) }),
    M('wsType', 'Type', 'effect_operator.waveshaper.type', { kind: 'list', max: 59, options: SHAPES, dynamic: fxIs(n, [9]) }),
    M('wsDamp', 'High Damp', 'effect_operator.waveshaper.highdamp', { unit: '%', dynamic: fxIs(n, [9]) }),
    M('punch', 'Punch', 'effect_operator.punch.punch', { unit: '%', dynamic: fxIs(n, [10]) }),
    M('punchHigh', 'High Gain', 'effect_operator.punch.highgain', { step: 0.1, min: -180, max: 180, unit: 'dB', signed: true, dynamic: fxIs(n, [10]) }),
    // PITCH (manual p.50-51)
    // FIXED is key sync off, RATIO on [unit, buttons: FIXED set and saved, 2026-12-16]
    W(k('freqMode'), 'Frequency Mode', 'Pitch', s, 'v', op(n, 'ope6pitch.key_sync'), { kind: 'bool', options: [[0, 'FIXED'], [1, 'RATIO']], help: 'RATIO follows the keyboard (stored as key sync on); FIXED keeps one frequency.' }),
    W(k('trans'), 'Transpose', 'Pitch', s, 'v', op(n, 'ope6pitch.pitch.transpose_semitones'), { kind: 'int', min: -12, max: 12, format: (v) => `${v > 0 ? '+' : ''}${v}`, dynamic: ratioMode(n, true) }),
    W(k('coarse'), 'Coarse Ratio', 'Pitch', s, 'v', op(n, 'ope6pitch.coarse_ratio'), { kind: 'int', min: -6, max: 32, format: coarseText, dynamic: ratioMode(n, true) }),
    W(k('fine'), 'Fine Ratio', 'Pitch', s, 'v', op(n, 'ope6pitch.fine_ratio'), { step: 0.01, min: 50, max: 200, def: 1, dynamic: ratioMode(n, true) }),
    W(k('detune'), 'Detune', 'Pitch', s, 'v', op(n, 'ope6pitch.detune_cent'), { step: 0.1, min: -500, max: 500, unit: 'cents', signed: true }),
    W(k('fixed'), 'Fixed Frequency', 'Pitch', s, 'v', op(n, 'ope6pitch.fixed_frequency'), { step: 0.01, min: 1, max: 999999, unit: 'Hz', dynamic: ratioMode(n, false) }),
    W(k('pVel'), 'Velocity Sens', 'Pitch', s, 'v', op(n, 'ope6pitch.velocity_intensity_percent'), { unit: '%' }),
    // LEVEL/EG (manual p.52)
    W(k('level'), 'OP Level', 'EG', s, 'v', op(n, 'output_level_percent'), { unit: '%' }),
    W(k('attack'), 'Attack', 'EG', s, 'v', op(n, 'adsr.attack_time_secs'), { kind: 'time', max: timeV(90) }),
    W(k('decay'), 'Decay', 'EG', s, 'v', op(n, 'adsr.decay_time_secs'), { kind: 'time', max: timeV(90) }),
    W(k('sustain'), 'Sustain', 'EG', s, 'v', op(n, 'adsr.sustain_level_percent'), {}),
    W(k('release'), 'Release', 'EG', s, 'v', op(n, 'adsr.release_time_secs'), { kind: 'time', max: timeV(90) }),
    W(k('curve'), 'Curve', 'EG', s, 'v', op(n, 'adsr.decay_curve'), { max: 10, format: CURVE_TEXT, writes: [op(n, 'adsr.release_curve')], help: 'Decay and release curve, 0 (linear) to 10 (exponential).' }),
    W(k('lVel'), 'Velocity Sens', 'EG', s, 'v', op(n, 'output_level_velocity_intensity_percent'), { unit: '%', help: 'Level velocity sensitivity (LMOD page).' }),
    // KTRK (manual p.53)
    W(k('ktLow'), 'Low Slope', 'Key Track', s, 'v', op(n, 'operator_keytrack.low_slope'), { min: -100, max: 100, unit: '%', signed: true }),
    W(k('ktCenter'), 'Center Key', 'Key Track', s, 'v', op(n, 'operator_keytrack.mid_key'), { kind: 'int', min: 21, max: 108, def: 60, format: noteName }),
    W(k('ktHigh'), 'High Slope', 'Key Track', s, 'v', op(n, 'operator_keytrack.high_slope'), { min: -100, max: 100, unit: '%', signed: true }),
    W(k('ktLowCurve'), 'Low Curve', 'Key Track', s, 'v', op(n, 'operator_keytrack.low_curve'), { kind: 'list', max: 1, options: [[0, 'LIN'], [1, 'EXP']] }),
    W(k('ktHighCurve'), 'High Curve', 'Key Track', s, 'v', op(n, 'operator_keytrack.high_curve'), { kind: 'list', max: 1, options: [[0, 'LIN'], [1, 'EXP']] }),
  ];
}

// ------------------------------------------------------------------ filter (manual p.58)
const filterKind = (m) => FILTERS.findIndex(([f]) => m.voice?.filter?.[f]);
const fc = (m) => { const i = filterKind(m); return i >= 0 ? m.voice.filter[FILTERS[i][0]].common : null; };
function filterValue(key, label, field, o) {
  return {
    key, label, group: 'Filter', section: 'filter', ...o,
    get: (d) => { const c = fc(model(d)); return o.toV(c?.[field]?.value ?? 0); },
    set: (d, v) => {
      const m = model(d);
      const i = filterKind(m);
      if (i < 0) throw new Error('Choose a filter type first.');
      PB.setPath(m.voice.filter[FILTERS[i][0]], `common.${field}.value`, o.toS(v));
      commit(d, m);
    },
  };
}
const FILTER = [
  W('fEnable', 'Enable', 'Filter', 'filter', 'v', 'filter.enable', { kind: 'bool' }),
  {
    key: 'fType', label: 'Type', group: 'Filter', section: 'filter', min: -1, max: FILTERS.length - 1,
    options: [[-1, '---'], ...FILTERS.map(([, t], i) => [i, t])],
    help: 'The filter type; changing it keeps cutoff and resonance.',
    get: (d) => filterKind(model(d)),
    set: (d, v) => {
      const m = model(d);
      if (v < 0 || !m.voice) return;
      const f = (m.voice.filter ||= PB.create('Filter'));
      const was = filterKind(m);
      if (was === v) return;
      const common = was >= 0 ? f[FILTERS[was][0]].common : null;
      if (was >= 0) delete f[FILTERS[was][0]];
      const [name] = FILTERS[v];
      const ref = PB.fieldOf(f, name).ref;
      const member = PB.create(ref);
      if (PB.fieldOf(member, 'common')) member.common = common ? PB.clone(common) : PB.create('FilterCommon');
      if (PB.fieldOf(member, 'internal_gain')) member.internal_gain = 1; // unity, as in every factory MS-20 / Polysix program
      f[name] = member;
      commit(d, m);
    },
  },
  filterValue('fCutoff', 'Cutoff', 'frequency_semitones', {
    min: -400, max: 13800, toV: (x) => Math.round(x * 100), toS: (v) => v / 100,
    format: (v) => hzText(440 * 2 ** ((v / 100 - 69) / 12)),
    help: 'Cutoff, stored as a note number (69 = 440 Hz): 6.489 Hz-23.68 kHz; MS-20 and Polysix 12.98 Hz-21.10 kHz.',
  }),
  filterValue('fReso', 'Resonance', 'resonance_percent', { min: 0, max: 10000, toV: (x) => Math.round(x * 100), toS: (v) => v / 100, format: (v) => `${fix(v / 100, 2)}%` }),
];

// ------------------------------------------------------------------ voice EGs and LFOs (manual p.55-57)
// Each EG and LFO is stored twice: the voice copy (Operator6Model.common.voice_modulator 0-5) and the common copy
// (Performance.modulator 0-5, "Common EG1".."Common LFO3"); the factory programs keep both alike, so edits write both.
const vm = (i, path) => `common.voice_modulator.${i}.${path}`;
const cm = (i, path) => `modulator.${i}.${path}`;
const MOD = [];
['EG1 (Pitch)', 'EG2 (Filter)', 'EG3'].forEach((g, i) => {
  const s = `eg${i + 1}`;
  const E = (x) => ({ path: vm(i, `adsr_unipolar.${x}`), writesF: [cm(i, `adsr_unipolar.${x}`)] });
  const w = (key, label, x, o) => { const e = E(x); return W(`${s}${key}`, label, g, 'mod', 'v', e.path, { ...o, writesF: [...e.writesF, ...(o.writesF || [])] }); };
  MOD.push(
    w('a', 'Attack', 'attack_time_secs', { kind: 'time', max: timeV(90) }),
    w('d', 'Decay', 'decay_time_secs', { kind: 'time', max: timeV(90) }),
    w('s', 'Sustain', 'sustain_level_percent', {}),
    w('r', 'Release', 'release_time_secs', { kind: 'time', max: timeV(90) }),
    w('c', 'Curve', 'decay_curve', { max: 10, format: CURVE_TEXT, writes: [vm(i, 'adsr_unipolar.release_curve')], writesF: [cm(i, 'adsr_unipolar.release_curve')] }),
  );
});
// LFO key sync (manual p.56), as the OS sets it (Operator6 3.1.2, the LFO page at 0x527120: three values written
// per choice) and as every factory and user program stores it:
//   Off    the voice's "LFO n Selector" passes the common LFO (gate threshold -100); the common LFO restarts only at
//          the sequencer's start (trigger source 700)
//   Common the selector passes the voice LFO (+100), the voice LFO's sync_notes on, common trigger 262 (gate + damper)
//   Voice  the selector passes the voice LFO (+100), sync_notes off, common trigger 263 (note-on)
const KSYNC = [[0, 'Off'], [1, 'Common'], [2, 'Voice']];
const selThr = (i) => vm(7 + i, 'modulation_processor.process.0.gate.control_threshold_signed_percent');
function ksyncOf(m, i) {
  if ((readAt(m, 'v', selThr(i)) ?? 0) <= 0) return 0;
  return readAt(m, 'v', vm(3 + i, 'lfo.sync_notes.value')) ? 1 : 2;
}
['LFO1 (OP)', 'LFO2 (Filter)', 'LFO3'].forEach((g, i) => {
  const s = `lfo${i + 1}`;
  const L = (x) => vm(i + 3, `lfo.${x}`);
  const C = (x) => cm(i + 3, `lfo.${x}`);
  const w = (key, label, x, o) => W(`${s}${key}`, label, g, 'mod', 'v', L(x), { ...o, writesF: [C(x)] });
  const tempo = (on) => (data) => ({ hidden: !!readAt(model(data), 'v', `${L('midi_sync.midi_sync_on')}.value`) !== on });
  MOD.push(
    w('w', 'Wave', 'waveform', { kind: 'list', max: 22, options: LFO_WAVES }),
    w('f', 'Speed', 'frequency_hz', { kind: 'hz', max: hzV(100), def: 1, help: 'Speed 0.01-100 Hz (Tempo Sync Off).', dynamic: tempo(false) }),
    w('note', 'Speed', 'midi_sync.duration', { kind: 'list', max: 25, def: 3, options: NOTE_LENGTHS, help: 'Speed as a note length, 1/48-4/1 (Tempo Sync On).', dynamic: tempo(true) }),
    {
      key: `${s}ksync`, label: 'Key Sync', group: g, section: 'mod', min: 0, max: 2, options: KSYNC,
      help: 'Off: the LFO runs freely (restarts with the program or the sequencer). Common: restarts with the first note. Voice: each voice restarts its own.',
      get: (d) => ksyncOf(model(d), i),
      set: (d, v) => {
        const m = model(d);
        if (!m.voice) return;
        PB.setPath(m.voice, selThr(i), v === 0 ? -100 : 100);
        PB.setPath(m.voice, `${L('sync_notes')}.value`, v === 1);
        PB.setPath(m.perf, `${C('trigger.source.type')}`, [700, 262, 263][v]);
        commit(d, m);
      },
    },
    w('rnd', 'Random Phase', 'start_phase_random', { kind: 'bool' }),
    w('ph', 'Phase', 'start_phase_degrees', { kind: 'int', min: -180, max: 180, format: (v) => `${v > 0 ? '+' : ''}${v}` }),
    w('sync', 'Tempo Sync', 'midi_sync.midi_sync_on', { kind: 'bool' }),
    w('fade', 'Fade', 'fade_secs', { kind: 'time', max: timeV(9.9) }),
  );
});

// ------------------------------------------------------------------ modulation intensities (P MOD, LMOD, FLTR MOD,
// PROG PITCH: manual pp.51-60, 72). Each is an entry of a parameter's modulation list, told by its source (the
// factory programs keep them first, in this order): intensity in the parameter's own units, CTRL = the entry's
// intensity source.
// Control Source List (manual p.85) -> ModulationSource.Type. Off (none) is what most programs store; PEDAL is 64
// (CC64) [unit, buttons: P MOD CTRL set to PEDAL and saved, 2026-12-16].
export const CTRL_SOURCES = [[0, 'Off'], [1, 'MOD WHEEL'], [258, 'PITCH WHEEL'], [271, 'PITCH WHL+'], [272, 'PITCH WHL-'], [64, 'PEDAL'], [266, 'NOTE'],
  [267, 'VEL'], [268, 'EXP VEL'], [269, 'REL VEL'], [259, 'AFTER TOUCH'], [20000, 'EG1'], [20001, 'EG2'], [20002, 'EG3'], [20007, 'LFO1'], [20008, 'LFO2'], [20009, 'LFO3']];
const PROG_MODS = [];
const SRC = { EG1: 20000, EG2: 20001, LFO1: 20007, LFO2: 20008 };
/** The modulation of `path` (a FloatParameter under root) whose source is src; made when `make`. */
function modOf(m, root, path, src, make) {
  const r = ROOT[root](m);
  const at = typeof path === 'function' ? path(m) : path;
  if (!r || !at) { if (make) throw new Error('Choose a filter type first.'); return null; }
  let p = PB.getPath(r, at);
  if (!p) { if (!make) return null; PB.setPath(r, `${at}.value`, 0); p = PB.getPath(r, at); }
  let e = (p.modulation_list?.modulation || []).find((x) => (x.source?.type ?? 0) === src);
  if (!e && make) {
    p.modulation_list ||= PB.create('ModulationList');
    p.modulation_list.modulation ||= [];
    e = PB.create('Modulation', { source: PB.create('ModulationSource', { type: src }), intensity: PB.create('Value', { float_value: 0 }), intensity_mod_source: PB.create('ModulationSource') });
    p.modulation_list.modulation.push(e);
  }
  return e;
}
function modInt(key, label, group, section, root, path, src, o) {
  const step = o.step ?? 1;
  return {
    key, label, group, section, min: o.min, max: o.max, help: o.help, dynamic: o.dynamic,
    get: (d) => Math.max(o.min, Math.min(o.max, Math.round((modOf(model(d), root, path, src)?.intensity?.float_value ?? 0) / step))),
    set: (d, v) => { const m = model(d); modOf(m, root, path, src, true).intensity = PB.create('Value', { float_value: Number((v * step).toPrecision(7)) }); commit(d, m, root === 'v'); },
    format: o.format || ((v) => `${sign(fix(v * step, Math.max(0, -Math.floor(Math.log10(step) + 1e-9))))}${o.unit || ''}`),
  };
}
function modCtrl(key, label, group, section, root, path, src, o = {}) {
  return {
    key, label, group, section, min: 0, max: 20009, options: CTRL_SOURCES, dynamic: o.dynamic,
    help: o.help || 'Scales the intensity (Control Source List).',
    get: (d) => modOf(model(d), root, path, src)?.intensity_mod_source?.type ?? 0,
    set: (d, v) => { const m = model(d); const e = modOf(m, root, path, src, true); e.intensity_mod_source = PB.create('ModulationSource', v ? { type: v } : {}); commit(d, m, root === 'v'); },
  };
}
const SEMI = { step: 1, min: -14400, max: 14400, format: (v) => `${sign(fix(v / 100, 2))} semi` }; // stored in cents
for (let n = 0; n < 6; n++) {
  const s = `op${n + 1}`;
  const tune = op(n, 'ope6pitch.pitch.tune_cents');
  const lvl = op(n, 'output_level_percent');
  PROG_MODS.push(
    modInt(`${s}eg1`, 'EG1 Int', 'P MOD', s, 'v', tune, SRC.EG1, { ...SEMI, help: 'How far EG1 bends the pitch (+-144 semitones).' }),
    modCtrl(`${s}eg1c`, 'EG1 Ctrl', 'P MOD', s, 'v', tune, SRC.EG1),
    modInt(`${s}lfo1`, 'LFO1 Int', 'P MOD', s, 'v', tune, SRC.LFO1, { ...SEMI, help: 'How far LFO1 bends the pitch (+-144 semitones).' }),
    modCtrl(`${s}lfo1c`, 'LFO1 Ctrl', 'P MOD', s, 'v', tune, SRC.LFO1),
    W(`${s}vdest`, 'Velocity Dest', 'P MOD', s, 'v', op(n, 'ope6pitch.velocity_quantize'), { kind: 'bool', options: [[0, 'Fine'], [1, 'Coarse']], help: 'What velocity changes (Velocity Mod. Dest.): Fine, or Coarse in whole ratio steps.' }),
    modInt(`${s}llfo`, 'LFO1 Int', 'LMOD', s, 'v', lvl, SRC.LFO1, { min: -100, max: 100, unit: '%', help: 'How much LFO1 changes the level.' }),
    modCtrl(`${s}llfoc`, 'LFO1 Ctrl', 'LMOD', s, 'v', lvl, SRC.LFO1),
  );
}
const fpath = (field) => (m) => { const i = filterKind(m); return i >= 0 ? `filter.${FILTERS[i][0]}.common.${field}` : null; };
const KT = (x) => vm(6, `key_track.${x}`);
// the ends of a key track slope (stored -12.01 / +12.01) are the unit's -Inf / +Inf (descriptor "KeyTrack Slope" [unit, link])
const KT_SLOPE = (v) => (v <= -1201 ? '-Inf' : v >= 1201 ? '+Inf' : sign(fix(v / 100, 2)));
const FLT = { step: 0.01, min: -14200, max: 14200 };
PROG_MODS.push(
  modInt('fEg2', 'EG2 Int', 'Filter Mod', 'filter', 'v', fpath('frequency_semitones'), SRC.EG2, { ...FLT, help: 'How far EG2 moves the cutoff (+-142 semitones).' }),
  modCtrl('fEg2c', 'EG2 Ctrl', 'Filter Mod', 'filter', 'v', fpath('frequency_semitones'), SRC.EG2),
  modInt('fLfo2', 'LFO2 Int', 'Filter Mod', 'filter', 'v', fpath('frequency_semitones'), SRC.LFO2, { ...FLT, help: 'How far LFO2 moves the cutoff (+-142 semitones).' }),
  modCtrl('fLfo2c', 'LFO2 Ctrl', 'Filter Mod', 'filter', 'v', fpath('frequency_semitones'), SRC.LFO2),
  W('fKtLow', 'KeyTrk Low', 'Filter Mod', 'filter', 'v', KT('low_mid_slope'), { step: 0.01, min: -1201, max: 1201, format: KT_SLOPE, help: 'Key tracking below the center key: -Inf, -12.00 to +12.00, +Inf.' }),
  W('fKtCenter', 'KeyTrk Center', 'Filter Mod', 'filter', 'v', KT('mid_key'), { kind: 'int', min: 0, max: 127, def: 60, format: noteName }),
  W('fKtHigh', 'KeyTrk High', 'Filter Mod', 'filter', 'v', KT('mid_high_slope'), { step: 0.01, min: -1201, max: 1201, format: KT_SLOPE, help: 'Key tracking above the center key: -Inf, -12.00 to +12.00, +Inf.' }),
  modInt('pLfo1', 'LFO1 Int', 'Program Pitch', 'voice', 'v', 'pitch.tune_cents', SRC.LFO1, { ...SEMI, help: 'How far LFO1 bends the whole program\'s pitch (PROG PITCH, +-144 semitones).' }),
  modCtrl('pLfo1c', 'LFO1 Ctrl', 'Program Pitch', 'voice', 'v', 'pitch.tune_cents', SRC.LFO1),
  // HOME page macros (manual p.42): ATK, and DECAY = the "EG Time" macro (assignable 13) that moves the operators'
  // decay and release (the program's EG macro intensities, which the unit does not show)
  W('homeAtk', 'Attack', 'Home', 'voice', 'p', 'macro_modifiers.eg_attack_time_signed_percent', { step: 0.1, min: -1000, max: 1000, unit: '%', signed: true, help: 'HOME ATK: the attack of every operator, relative.' }),
  W('homeDecay', 'Decay/Release', 'Home', 'voice', 'p', 'macro_modifiers.assignable.12.value_signed_percent', { step: 0.1, min: -1000, max: 1000, unit: '%', signed: true, help: 'HOME DECAY: decay and release of every operator, relative.' }),
);

// ------------------------------------------------------------------ arpeggiator (manual p.62-63)
const arp = (x) => `arpeggiator.arpeggiator_standard.${x}`;
/**
 * Pattern: the opsix shows Manual whenever SORT is off, otherwise the mode (Up ... Trigger). Its own saves keep Manual
 * as mode 7 with sort off and the other patterns with sort on; INIT (mode 0, sort off) shows Manual
 * [unit, link: the 500 programs and the unit's texts, 2026-12-16].
 */
function arpPattern(p) {
  return Object.assign(p, {
    get: (d) => { const m = model(d); return readAt(m, 't', `${arp('sort')}.value`) ? (readAt(m, 't', `${arp('mode')}.value`) ?? 0) : 7; },
    set: (d, v) => {
      const m = model(d);
      writeAt(m, 't', `${arp('mode')}.value`, v);
      writeAt(m, 't', `${arp('sort')}.value`, v === 7 ? 0 : 1);
      commit(d, m, false);
    },
  });
}
const ARP = [
  W('arpRun', 'Run', 'Arpeggiator', 'arp', 't', arp('on_off'), { kind: 'list', max: 2, options: [[0, 'Off'], [1, 'On'], [2, 'Latch']], help: 'Arpeggiator Off, On or Latch (the unit\'s texts).' }),
  W('arpLatch', 'Latch', 'Arpeggiator', 'arp', 't', arp('latch'), { kind: 'list', max: 1, options: [[0, 'Off'], [1, 'On']] }),
  arpPattern(W('arpMode', 'Pattern', 'Arpeggiator', 'arp', 't', arp('mode'), { kind: 'list', max: 7, options: [[7, 'Manual'], [0, 'Up'], [1, 'Down'], [2, 'Alt1'], [3, 'Alt2'], [4, 'Random'], [5, 'Trigger']] })),
  // stored 0 is 1/4, 1 1/8, 2 1/8T, 3 1/16, 4 1/16T, 5 1/32, 6 1/32T, 7 1/4T (the unit's texts of each [unit, link]), in the unit's list order
  W('arpRes', 'Resolution', 'Arpeggiator', 'arp', 't', arp('tempo_resolution'), { kind: 'list', max: 7, options: [[6, '1/32T'], [5, '1/32'], [4, '1/16T'], [3, '1/16'], [2, '1/8T'], [1, '1/8'], [7, '1/4T'], [0, '1/4']] }),
  W('arpGate', 'Gate Time', 'Arpeggiator', 'arp', 't', arp('gate_percent'), { unit: '%' }),
  W('arpOct', 'Octave', 'Arpeggiator', 'arp', 't', arp('octave'), { kind: 'list', max: 3, options: [[0, '1'], [1, '2'], [2, '3'], [3, '4']] }),
];

// ------------------------------------------------------------------ master effects FX1-3 (manual p.61, pp.91-94)
// the table, the type in the panel state and type changes: korg-opsix-fx.js
// effect LFO speeds 0.020-20.000 Hz: 0.001 Hz steps to 1 Hz, 0.01 Hz to 10 Hz, 0.1 Hz to 20 Hz
const FXHZ = [[0, 0.02, 0.001], [980, 1, 0.01], [1880, 10, 0.1]];
const fxHzF = (v) => { const g = seg(FXHZ, v); return Number((g[1] + (v - g[0]) * g[2]).toFixed(3)); };
const fxHzV = (f) => { const g = FXHZ.reduce((c, x) => (f >= x[1] - 1e-9 ? x : c), FXHZ[0]); return Math.max(0, Math.min(1980, g[0] + Math.round((f - g[1]) / g[2]))); };
const RAW_FIELDS = new Set(['reset_trigger_source.type']); // plain int32 fields (no .value wrapper)
const INF_DB = -1000; // what the OS stores for -Inf dB (the factory Tape Echo's unused taps)
const fxTypeIs = (k, t) => (data) => ({ hidden: fxType(model(data), k) !== t });

function fxKnob(k, spec, j) {
  const [label, full, kind, path, o, tip] = spec.knobs[j];
  const key = `fx${k + 1}t${spec.t}k${j + 1}`;
  const sc = knobScale(spec.knobs[j]);
  const p = { key, label, group: 'Parameters', section: `fx${k + 1}`, min: sc.min, max: sc.max, dynamic: fxTypeIs(k, spec.t), help: [full, tip].filter(Boolean).join('. ') };
  // Unison Ensemble RATE: turned on the unit and saved, the program's record stays byte for byte the same (the unit
  // keeps the value elsewhere) [unit, buttons and link, 2026-12-16]
  if (kind === 'unknown') {
    return { ...p, min: 0, max: 0, readOnly: true, get: () => 0, format: () => '---', help: `${full}: not in the program's data (the opsix keeps it outside the program, so files and the USB link do not carry it); set it on the unit.` };
  }
  if (kind === 'macro') {
    const mp = `macro_modifiers.assignable.${4 * k + j}.value_signed_percent.value`;
    return {
      ...p,
      // a macro left over from another type can hold a value outside this knob's range (the unit keeps them)
      get: (d) => Math.max(sc.min, Math.min(sc.max, Math.round((readAt(model(d), 'p', mp) ?? 0) * 10))),
      set: (d, v) => { const m = model(d); writeAt(m, 'p', mp, v / 10); commit(d, m, false); },
      format: (v) => `${sc.min < 0 ? sign(fix(v / 10, 1)) : fix(v / 10, 1)}%`,
    };
  }
  const raw = RAW_FIELDS.has(path);
  const at = raw ? path : `${path}.value`;
  let toV; let toS; let format;
  switch (kind) {
    case 'hz': toV = fxHzV; toS = fxHzF; format = (v) => `${fix(fxHzF(v), 3)} Hz`; p.min = 0; p.max = 1980; break;
    case 'secs': {
      toV = (x) => Math.max(timeV(o.min), Math.min(timeV(o.max), timeV(x))); toS = timeS; format = (v) => timeText(timeS(v));
      p.min = timeV(o.min); p.max = timeV(o.max); break;
    }
    case 'note': case 'list': {
      toV = (x) => x; toS = (v) => v; p.options = kind === 'note' ? NOTE_LENGTHS : o;
      p.min = Math.min(...p.options.map(([x]) => x)); p.max = Math.max(...p.options.map(([x]) => x)); break;
    }
    case 'db': {
      toV = (x) => (o.inf && x <= -85 ? sc.min : Math.round(x * 10));
      toS = (v) => (o.inf && v <= sc.min ? INF_DB : v / 10);
      format = (v) => (o.inf && v <= sc.min ? '-Inf dB' : `${sign(fix(v / 10, 1))} dB`);
      break;
    }
    case 'bal': toV = (x) => Math.round(x); toS = (v) => v; format = (v) => `R${100 - v}:H${v}`; break;
    case 'freq': toV = (x) => Math.round(x); toS = (v) => v; format = (v) => `${v} Hz`; break;
    case 'ms': toV = (x) => Math.round(x * 100); toS = (v) => v / 100; format = (v) => `${fix(v / 100, 2)} ms`; break;
    default: {
      toV = (x) => Math.round(x / sc.step); toS = (v) => Number((v * sc.step).toFixed(3));
      const unit = kind === 'pct' || kind === 'pct1' || kind === 'bip' ? '%' : '';
      const dec = sc.step < 1 ? 1 : 0;
      format = (v) => `${sc.min < 0 ? sign(fix(v * sc.step, dec)) : fix(v * sc.step, dec)}${unit}`;
    }
  }
  return {
    ...p,
    ...(format ? { format } : {}),
    get: (d) => { const v = toV(PB.getPath(fxMessage(model(d), k) ?? {}, at) ?? 0); return p.options ? v : Math.max(p.min, Math.min(p.max, v)); },
    set: (d, v) => {
      const m = model(d);
      const msg = fxMessage(m, k);
      if (!msg) throw new Error(`FX${k + 1} has no effect: choose a type first.`);
      PB.setPath(msg, at, toS(v));
      for (const w of o?.also || []) PB.setPath(msg, `${w}.value`, toS(v));
      storeFx(m, k);
      commit(d, m, false);
    },
  };
}

const FX = [];
for (let k = 0; k < 3; k++) {
  const s = `fx${k + 1}`;
  FX.push({
    key: `${s}type`, label: 'Type', group: 'Effect', section: s, min: 0, max: 49,
    options: [[0, '---'], ...FX_TYPES.map((x) => [x.t, x.name])],
    help: 'The effect type. A new type starts from its settings in the first factory program that uses it; virtual patches and motion lanes to this effect are switched off.',
    get: (d) => fxType(model(d), k),
    set: (d, v) => {
      if (!v) return;
      const m = model(d);
      if (fxType(m, k) === v) return;
      releaseFx(m, k);
      const cleared = setFxType(m, k, v);
      commit(d, m, false);
      if (cleared) toast(`FX${k + 1}: ${cleared} virtual patch / motion lane${cleared > 1 ? 's' : ''} to the old effect switched off.`, 'warn');
    },
  });
  FX.push({
    key: `${s}on`, label: 'Enable', group: 'Effect', section: s, min: 0, max: 1, options: [[0, 'Off'], [1, 'On']],
    get: (d) => (PB.getPath(fxMessage(model(d), k) ?? {}, 'common.enable.value') ? 1 : 0),
    set: (d, v) => {
      const m = model(d);
      const msg = fxMessage(m, k);
      if (!msg) throw new Error(`FX${k + 1} has no effect: choose a type first.`);
      PB.setPath(msg, 'common.enable.value', !!v);
      storeFx(m, k);
      commit(d, m, false);
    },
  });
  for (const spec of FX_TYPES) spec.knobs.forEach((_, j) => FX.push(fxKnob(k, spec, j)));
}

/** FX1 -> FX2 -> FX3 as blocks (fx-blocks.js), each with its type and whether it is on. */
function fxChain({ data }) {
  const m = model(data);
  return h('div.fx-chain', blockChain([0, 1, 2].map((k) => {
    const spec = FX_BY_TYPE.get(fxType(m, k));
    const on = !!PB.getPath(fxMessage(m, k) ?? {}, 'common.enable.value');
    return { label: `FX${k + 1}`, sub: spec ? `${spec.short}${on ? '' : ' off'}` : '---' };
  }), { perRow: 3, w: 52 }));
}

// V.PATCH 1-12 (korg-opsix-vp.js)
const VP = vpParams({ model, commit });
// SEQ (korg-opsix-seq.js)
const SEQP = seqParams({ model, commit });

export const PROGRAM_PARAMS = [...VOICE, ...USER, ...Array.from({ length: 6 }, (_, n) => operatorParams(n)).flat(), ...FILTER, ...MOD, ...PROG_MODS, ...VP, ...FX, ...ARP, ...SEQP];

// ------------------------------------------------------------------ name, translator
export const nameOf = (d) => { const m = model(d); return String(m.info?.name || m.perf?.name || '').trim(); };
// The unit's name entry takes 24 characters (Operator6 3.1.2 FUN_005d4d80: the cursor stops at 23, insert stops at
// 24); a longer name sent over the link is kept as it is, also through WRITE on the unit (30 kept) [unit, buttons,
// 2026-12-16]. The editor keeps to the unit's 24. Printable ASCII.
const NAME_LENGTH = 24;
const nameField = {
  length: NAME_LENGTH,
  help: 'Up to 24 characters, as the opsix\'s own name entry. Saved in the program and its file information.',
  get: nameOf,
  set: (d, text) => {
    const m = model(d);
    m.perf.name = text;
    m.info.name = text;
    commit(d, m, false);
    return d;
  },
};

const level01 = (m, n) => (readAt(m, 'v', `${op(n, 'output_level_percent')}.value`) ?? 0) / 100;
const time01 = (s) => Math.min(1, Math.log(1 + (s ?? 0) / T0) / Math.log(1 + 90 / T0));
const time01s = (u) => T0 * (Math.exp((u ?? 0) * Math.log(1 + 90 / T0)) - 1);
export const programTranslator = {
  toCommon(d) {
    const m = model(d);
    const spec = specOf(m);
    const carriers = spec.map((s, k) => (s.out ? k : -1)).filter((k) => k >= 0);
    const ratio = (n) => {
      const c = readAt(m, 'v', `${op(n, 'ope6pitch.coarse_ratio')}.value`) ?? 0;
      const f = readAt(m, 'v', `${op(n, 'ope6pitch.fine_ratio')}.value`) ?? 1;
      return (c <= 0 ? 1 / 2 ** (1 - c) : c) * (f || 1);
    };
    const eg = (n) => ({
      attack: time01(readAt(m, 'v', `${op(n, 'adsr.attack_time_secs')}.value`)),
      decay: time01(readAt(m, 'v', `${op(n, 'adsr.decay_time_secs')}.value`)),
      sustain: (readAt(m, 'v', `${op(n, 'adsr.sustain_level_percent')}.value`) ?? 0) / 100,
      release: time01(readAt(m, 'v', `${op(n, 'adsr.release_time_secs')}.value`)),
    });
    const fk = filterKind(m);
    const c = fc(m);
    const unisonN = readAt(m, 'p', 'voice_assignment_settings.num_unison_voices.value') ?? 1;
    const mono = (readAt(m, 'p', 'voice_assignment_settings.mode.value') ?? 0) === 1;
    const glide = readAt(m, 'v', 'pitch.portamento.enable.value') ?? 0;
    const u = unpack(d);
    return {
      model: COMMON_MODEL, kind: 'patch',
      voice: {
        mode: unisonN > 1 ? 'unison' : mono ? (glide === 2 ? 'legato' : 'mono') : 'poly',
        portamento: { on: glide !== 0, time: time01(readAt(m, 'v', 'pitch.portamento.time_secs.value')) },
        bendUp: readAt(m, 'v', 'pitch.pitch_bend_range_up.value') ?? 0,
        bendDown: -(readAt(m, 'v', 'pitch.pitch_bend_range_down.value') ?? 0),
        octave: readAt(m, 'v', 'pitch.transpose_octaves.value') ?? 0,
      },
      osc: carriers.map((k) => ({
        wave: spec[k].in.some(([src]) => src !== k + 1) ? 'fm' : 'sine',
        coarse: Math.round(12 * Math.log2(ratio(k))),
        fine: readAt(m, 'v', `${op(k, 'ope6pitch.detune_cent')}.value`) ?? 0,
        level: level01(m, k),
      })),
      filter: fk >= 0 && readAt(m, 'v', 'filter.enable.value') ? {
        type: /high_pass|HPF/.test(FILTERS[fk][0]) ? 'hpf' : /band_pass/.test(FILTERS[fk][0]) ? 'bpf' : 'lpf',
        slope: /four_pole/.test(FILTERS[fk][0]) ? 24 : 12,
        cutoff: Math.max(0, Math.min(1, ((c?.frequency_semitones?.value ?? 138) + 4) / 142)),
        resonance: (c?.resonance_percent?.value ?? 0) / 100,
      } : { type: 'off' },
      amp: { env: carriers.length ? eg(carriers[0]) : eg(0) },
      lfo: [3, 4, 5].map((i) => ({ rate: Math.log((readAt(m, 'v', `${vm(i, 'lfo.frequency_hz')}.value`) ?? 1) / 0.01) / Math.log(10000) })),
      extra: { family: FAMILY, name: nameOf(d), perf: u ? Array.from(u.perf) : null, info: u ? Array.from(u.info) : null, algorithm: algOf(m) },
    };
  },
  fromCommon(c, base) {
    const report = emptyReport();
    if (c?.extra?.family === FAMILY && Array.isArray(c.extra.perf)) {
      report.mapped.push('the whole program');
      return { data: pack(Uint8Array.from(c.extra.perf), Uint8Array.from(c.extra.info || [])), report };
    }
    const d = base && isProgramData(base) ? Uint8Array.from(base) : initProgram();
    const m = model(d);
    if (!m.voice) return { data: d, report };
    // carriers of the algorithm in use get the common oscillators' levels and pitches
    const spec = specOf(m);
    const carriers = spec.map((s, k) => (s.out ? k : -1)).filter((k) => k >= 0);
    (c?.osc || []).forEach((o, i) => {
      const k = carriers[i];
      if (k === undefined) { report.dropped.push(`Oscillator ${i + 1} (the algorithm has ${carriers.length} carriers)`); return; }
      if (o.level !== undefined) PB.setPath(m.voice, `${op(k, 'output_level_percent')}.value`, Math.round(o.level * 100));
      if (typeof o.coarse === 'number') {
        const r = 2 ** (o.coarse / 12);
        const coarse = r >= 1 ? Math.max(1, Math.min(32, Math.floor(r))) : Math.max(-6, Math.min(0, 1 - Math.round(Math.log2(1 / r))));
        const base = coarse <= 0 ? 1 / 2 ** (1 - coarse) : coarse;
        PB.setPath(m.voice, `${op(k, 'ope6pitch.coarse_ratio')}.value`, coarse);
        PB.setPath(m.voice, `${op(k, 'ope6pitch.fine_ratio')}.value`, Math.max(0.5, Math.min(2, Number((r / base).toFixed(2)))));
      }
      if (typeof o.fine === 'number') PB.setPath(m.voice, `${op(k, 'ope6pitch.detune_cent')}.value`, Math.max(-50, Math.min(50, o.fine)));
      report.approximated.push(`Oscillator ${i + 1} -> OP${k + 1} (${o.wave || 'wave'} as the operator's sine)`);
    });
    const env = c?.amp?.env;
    if (env) {
      for (const k of carriers) {
        if (env.attack !== undefined) PB.setPath(m.voice, `${op(k, 'adsr.attack_time_secs')}.value`, time01s(env.attack));
        if (env.decay !== undefined) PB.setPath(m.voice, `${op(k, 'adsr.decay_time_secs')}.value`, time01s(env.decay));
        if (env.sustain !== undefined) PB.setPath(m.voice, `${op(k, 'adsr.sustain_level_percent')}.value`, Math.round(env.sustain * 100));
        if (env.release !== undefined) PB.setPath(m.voice, `${op(k, 'adsr.release_time_secs')}.value`, time01s(env.release));
      }
      report.approximated.push('Amp envelope -> the carriers\' EGs');
    }
    const f = c?.filter;
    if (f && f.type && f.type !== 'off') {
      const i = f.type === 'hpf' ? (f.slope === 24 ? 5 : 4) : f.type === 'bpf' ? (f.slope === 24 ? 8 : 7) : (f.slope === 24 ? 1 : 0);
      const flt = (m.voice.filter ||= PB.create('Filter'));
      FILTERS.forEach(([name]) => { if (name !== FILTERS[i][0]) delete flt[name]; });
      const member = (flt[FILTERS[i][0]] ||= PB.create(PB.fieldOf(flt, FILTERS[i][0]).ref));
      member.common ||= PB.create('FilterCommon');
      if (f.cutoff !== undefined) PB.setPath(member.common, 'frequency_semitones.value', -4 + f.cutoff * 142);
      if (f.resonance !== undefined) PB.setPath(member.common, 'resonance_percent.value', f.resonance * 100);
      PB.setPath(flt, 'enable.value', true);
      report.mapped.push(`Filter (${FILTERS[i][1]})`);
    }
    const v = c?.voice;
    if (v) {
      if (v.portamento) {
        PB.setPath(m.voice, 'pitch.portamento.enable.value', v.portamento.on ? (v.mode === 'legato' ? 2 : 1) : 0);
        if (v.portamento.time !== undefined) PB.setPath(m.voice, 'pitch.portamento.time_secs.value', time01s(v.portamento.time) * 50 / 90);
      }
      if (typeof v.bendUp === 'number') PB.setPath(m.voice, 'pitch.pitch_bend_range_up.value', Math.max(-60, Math.min(60, Math.round(v.bendUp))));
      if (typeof v.bendDown === 'number') PB.setPath(m.voice, 'pitch.pitch_bend_range_down.value', -Math.max(-60, Math.min(60, Math.round(v.bendDown))));
      if (v.mode) PB.setPath(m.prog, 'voice_assignment_settings.mode.value', ['mono', 'legato'].includes(v.mode) ? 1 : 0);
      report.mapped.push('Voice mode, glide, bend range');
    }
    if (c?.name || c?.extra?.name) { m.perf.name = c.name || c.extra.name; m.info.name = m.perf.name; }
    report.dropped.push('LFOs, modulation and effects');
    commit(d, m);
    return { data: d, report };
  },
};

// ------------------------------------------------------------------ pages
function algorithmCard({ data }) {
  const m = model(data);
  const a = algOf(m);
  return h('div.dx-alg', algorithmSvg(graphOf(specOf(m)), { number: a >= 40 ? 'user' : a + 1, level: (k) => level01(m, k - 1), title: ALG_TITLE }));
}

async function openFile(api) {
  const files = await pickFiles('.op6program,.op6all,.op6lib', false);
  if (!files?.length) return;
  const bytes = new Uint8Array(await files[0].arrayBuffer());
  let list = [];
  try { list = programsOf(bytes); } catch { list = []; }
  if (!list.length) { toast(`${files[0].name}: no opsix program in it.`, 'warn'); return; }
  let pick = list[0];
  if (list.length > 1) {
    const r = await api.form('Open a program', [{ key: 'n', label: `Program (1-${list.length})`, type: 'number', value: 1, min: 1, max: list.length }], 'Open',
      `${files[0].name} holds ${list.length} programs (the Head Library imports them all).`);
    if (!r) return;
    pick = list[Math.max(1, Math.min(list.length, Number(r.n) || 1)) - 1];
  }
  api.setData(pick.data);
  toast(`${pick.name || 'Program'} opened`, 'good', 1500);
}

function saveFile(api) {
  const d = api.data;
  downloadBlob(programFile(d), `${safeFileName(nameOf(d) || 'opsix program')}.op6program`, 'application/octet-stream');
}

// the envelope graph of a card with Attack / Decay / Sustain / Release knobs (times on the editor's log steps)
function egSpec(ps) {
  const by = (l) => ps.find((p) => p.label === l)?.key;
  const keys = { attack: by('Attack'), decay: by('Decay'), sustain: by('Sustain'), release: by('Release') };
  return keys.attack && keys.decay ? { keys, time: (v) => timeS(v), level: (v) => v / 100 } : false;
}

const SECTIONS = [
  { key: 'voice', label: 'Voice' }, { key: 'user', label: 'User Algorithm' },
  ...Array.from({ length: 6 }, (_, n) => ({ key: `op${n + 1}`, label: `OP${n + 1}` })),
  { key: 'filter', label: 'Filter' }, { key: 'mod', label: 'EG / LFO' }, { key: 'vpatch', label: 'Virtual Patch' },
  ...[1, 2, 3].map((n) => ({ key: `fx${n}`, label: `FX${n}` })), { key: 'arp', label: 'Arpeggiator' }, { key: 'seq', label: 'Sequencer' },
];

// The page's cards. A layout lists the only groups the page draws (views/editor.js render()), so it holds every group
// of the parameters, in their order (each section's cards in the order its parameters come). Row 74: the layout named
// only the Voice, User Algorithm and operator cards, and Filter, EG / LFO, Virtual Patch, FX1-3, Arpeggiator and
// Sequencer (and P MOD, LMOD, Program Pitch, Home) drew nothing ("Nothing in this section applies").
const LAYOUT_OF = {
  Matrix: { wide: true, rows: Array.from({ length: 6 }, (_, r) => ({ label: `ALG R${r + 1}`, keys: [`u${r + 1}out`, ...Array.from({ length: 6 }, (__, s) => `u${r + 1}from${s + 1}`)] })) },
};
/** Every group of the parameters as a layout entry, in the parameters' order. */
export function pageLayout(params = PROGRAM_PARAMS) {
  const seen = new Set();
  return params.filter((p) => !seen.has(p.group) && seen.add(p.group)).map((p) => ({ group: p.group, ...LAYOUT_OF[p.group] }));
}

/** The program object of the opsix definition. */
export function programObject() {
  return {
    key: 'program', page: 'Program', icon: '▤', label: 'Program', size: PROGRAM_SIZE,
    init: initProgram, params: PROGRAM_PARAMS, cols: 3, notLive: true,
    sections: SECTIONS,
    layout: pageLayout(),
    groupInfo: {
      Algorithm: { draw: algorithmCard },
      Matrix: { draw: algorithmCard, note: 'Each row is one operator: what modulates it (its own FB on the diagonal) and whether it goes to the output.' },
      Mode: { note: 'The controls follow the operator\'s mode (and the effect type in Effect mode).' },
      EG: { envelope: egSpec },
      Effect: { draw: fxChain, note: 'FX1, FX2 and FX3 run in series. The knobs follow the type (B, C, E, F on the unit).' },
      Steps: {
        wide: true,
        note: 'Each step plays up to six notes (lanes 1-6). Click a lane cell for a note, Shift+click for a tie, drag for the velocity; the note, gate and start lanes are under it. Motion lanes: choose their destinations in Motion.',
        pattern: ({ data, params }) => seqPattern({ data, params, model }),
      },
      'EG1 (Pitch)': { envelope: egSpec }, 'EG2 (Filter)': { envelope: egSpec }, EG3: { envelope: egSpec },
    },
    galleries: [{
      key: 'algorithm', page: 'Algorithm', icon: '⋔', param: 'algorithm', after: 'voice',
      note: 'The 40 preset algorithms and this program\'s own (User).',
      label: (v) => (v >= 40 ? 'User' : `Algorithm ${v + 1}`),
      draw: ({ value, data }) => algorithmSvg(graphOf(value >= 40 ? userSpec(model(data)) : presetSpec(ALGORITHMS[value])), { small: true, scale: 1.2, title: ALG_TITLE }),
    }],
    nameField,
    name: nameOf,
    category: (d) => opsixCategoryId(categoryOf(d)),
    note:'A whole program, from the files Korg\'s apps save (.op6program, or one program of an .op6all / .op6lib). Save writes an .op6program for opsix native or the Sound Librarian; over MIDI the opsix does not take programs.',
    actions: [
      { label: 'Open file...', title: 'Open an .op6program, or one program of an .op6all / .op6lib', run: openFile },
      { label: 'Save .op6program', title: 'Save this program as an .op6program file', run: saveFile },
    ],
    toCommon: (d) => programTranslator.toCommon(d),
    fromCommon: (c, base) => programTranslator.fromCommon(c, base),
  };
}
