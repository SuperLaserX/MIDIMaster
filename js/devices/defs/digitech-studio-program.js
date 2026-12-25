// DigiTech Studio Quad and Studio 400: the program as the unit keeps it, as the editor's fixed-size object, and what each
// value means. See docs/devices/digitech-studioquad.md.
//
// A program message (42h) holds, after its version, bank, number, size and the ids of its modules, this record:
//   structure, module count, a choice for each module (effects: the algorithm; input, output, mixer: the mode), name 0,
//   value count, values, DSP lists (13 on the Quad, 26 on the Studio 400: a count, then the entries), two link masks (links
//   with 8-bit and with 16-bit limits), the links, a mask of the modulation sources and those in use.
// Values: an effect gives its preset's number, or FF and all its parameters after the preset; output and mixer the mode and the
// level, the input (and the Studio 400's digital output) the mode. The unit makes the DSP lists again from the choices and values each time it loads a program, so
// the editor sends them empty.
import { TYPES, MODULES, ALGORITHMS, STRUCTURES, MIXER_MODES } from './digitech-studio-fw.js';

export const NAME = 24, MODS = 12, VALUES = 40, LINKS = 8, CUSTOM = 255, NO_LINK = 255;
export const OFF = 128, ONLY = 128; // bit 7: of the algorithm: the effect is off when the program loads; of the preset: no dry signal (effect level 50 % on the Quad, 100 % on the Studio 400)
export const MOD = 3 + VALUES; // a module of the object: choice, preset, values known, values
export const AT = { structure: 0, name: 1, mods: 1 + NAME };
AT.links = AT.mods + MOD * MODS; AT.sources = AT.links + 7 * LINKS;
export const SIZE = AT.sources + 7;
export const SOURCE = { pressure: 128, lfo1: 129, lfo2: 130, dyn: 131 };
const EFFECT = 0, INPUT = 1, OUTPUT = 2, MIXER = 3, OTHER = 4, DIGITAL = 5; // digital: which pair the Studio 400's digital output carries
// 16-bit times: the type of the low byte -> the longest time in ms (its high byte is the parameter before it)
const TIMES = { ef: 370, f1: 700, f3: 1400, e7: 300, e9: 350, eb: 700, ed: 1400 };
const HIGHS = new Set(['f0', 'f2', 'f4', 'e8', 'ea', 'ec', 'ee']), QUIET = new Set(['b3', 'c1', 'c0', 'bf', 'd2', ...HIGHS]);
// reverb decay in ms: by type (first, last of 0-100); by size (1-5) and reflections (1-10): the values at 0, 24 and 50
const DECAY = [[800, 1000], [700, 1000], [500, 1500], [1500, 2500], [600, 2600], [700, 2700], [1700, 3700], [1900, 5900], [2000, 12000], [3000, 23000]];
const DECAY2 = [
  [[260, 350, 400], [280, 400, 500], [320, 500, 600], [390, 650, 750], [480, 800, 900], [530, 900, 1100], [560, 1000, 1400], [590, 1200, 1700], [650, 1600, 3200], [690, 2100, 4500]],
  [[400, 500, 600], [460, 600, 800], [570, 850, 1000], [690, 1100, 1400], [740, 1300, 1800], [790, 1500, 2100], [870, 1700, 2600], [980, 1900, 3000], [1050, 2400, 4500], [1200, 3300, 6000]],
  [[460, 600, 700], [520, 700, 900], [600, 900, 1100], [740, 1300, 1600], [800, 1600, 1900], [870, 1800, 2400], [920, 2000, 2900], [1050, 2300, 3500], [1150, 2600, 5500], [1250, 3800, 7500]],
  [[520, 700, 800], [600, 900, 1000], [700, 1100, 1300], [800, 1400, 1800], [880, 1700, 2500], [970, 2000, 3000], [1100, 2300, 3600], [1200, 2700, 4300], [1300, 3400, 6000], [1500, 4100, 9000]],
  [[570, 750, 900], [670, 950, 1100], [770, 1200, 1500], [870, 1500, 2000], [950, 1900, 2600], [1000, 2400, 3200], [1150, 2700, 3900], [1300, 3100, 4800], [1400, 4400, 7000], [1600, 5000, 11000]],
];
const msText = (v) => (v < 1000 ? `${v} ms` : v < 10000 ? `${(Math.floor(v / 10) / 100).toFixed(2)} s` : `${(Math.floor(v / 100) / 10).toFixed(1)} s`);
export const decay = (type, v) => msText(DECAY[type][0] + Math.floor(((DECAY[type][1] - DECAY[type][0]) * v) / 100));
export const decay2 = (size, refl, v) => { const [a, b, c] = DECAY2[size][refl]; return msText(v <= 24 ? a + Math.floor(((b - a) * v) / 24) : b + Math.floor(((c - b) * (v - 25)) / 25)); };

// ------------------------------------------------------------------ value lists
const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], STEPS = ['Octave', '7th', '6th', '5th', '4th', '3rd', '2nd'];
const made = new Map([
  ['8f', KEYS.map((s, v) => [v, s])],
  ['91', [...STEPS.map((s, i) => [i + 1, `${s} down`]), ...STEPS.slice().reverse().map((s, i) => [i + 8, `${s} up`])]], // 0 and 15 can't be set on the unit
]);
/** The texts of a parameter type: [[value, text]], or null for a time. */
export function listOf(t) {
  if (made.has(t)) return made.get(t);
  let spec = TYPES[t]; if (spec === undefined) return null;
  if (spec[0] === '=') spec = TYPES[spec.slice(1)];
  const out = [];
  for (const part of spec.split('|')) {
    const m = /^(-?\d+):(\d+):(\d+):(\d):(.*)$/.exec(part);
    if (!m) out.push(part); else for (let i = 0; i < +m[2]; i++) out.push(`${((+m[1] + i * m[3]) / 10 ** m[4]).toFixed(+m[4])}${m[5] === '%' ? '%' : m[5] ? ` ${m[5]}` : ''}`);
  }
  const list = out.map((s, v) => [v, s]); made.set(t, list); return list;
}
made.set('d7', Array.from({ length: 101 }, (_, v) => [v, decay(0, v)])); made.set('de', Array.from({ length: 51 }, (_, v) => [v, decay2(0, 0, v)]));
for (const [t, spec] of [['00', 'Off|On'], ['02', '1:10:1:0:'], ['0a', '1:10:1:0:'], ['0c', '1:5:1:0:']]) if (!TYPES[t]) TYPES[t] = spec;

// ------------------------------------------------------------------ names of the parameters
const WORDS = { FdBck: 'Feedback', WvFrm: 'Waveform', Shft: 'Shift', Dtn: 'Detune', Dly: 'Delay', Reflctn: 'Reflections', Diffusn: 'Diffusion', Dispersn: 'Dispersion', Attn: 'Attenuation', Releas: 'Release', PhaseInv: 'Phase invert', Doplr: 'Doppler', XOver: 'Crossover', ThrshO: 'Threshold open', ThrshC: 'Threshold close', LowPass: 'Low pass', LPass: 'Low pass', Thresh: 'Threshold', 'Fx:Lvl': 'Effect level', 'FX:Lvl': 'Effect level', 'Dry:Lvl': 'Dry level', 'X-Over:Type': 'Crossover type', 'X-Over': 'Crossover', 'Filtr:Type': 'Filter type', Freq: 'Frequency', 'LPF:': 'Low pass', 'Fdbk:Dly': 'Feedback delay', 'LoShlv Freq': 'Low shelf frequency', 'HiShlv Freq': 'High shelf frequency', 'Key:': 'Key', 'Scale:': 'Scale', 'Interval:': 'Interval', 'Type:': 'Type', 'Shape:': 'Shape', 'Route:': 'Route' };
const PARTS = { Prim: 'Primary', Secd: 'Secondary', Horn: 'Horn', Rotr: 'Rotor', Wander: 'Wander', Accel: 'Acceleration', C: 'Chorus', F: 'Flanger', D: 'Delay', H: 'Horn', R: 'Rotor' };
/** The label of a parameter in full words; its group within the module when the unit names one. */
function label(s, speed) {
  if (WORDS[s]) return WORDS[s];
  let m = /^(Prim|Secd|Horn|Rotr|Wander|Accel) (.*)$/.exec(s); if (m) return `${PARTS[m[1]]} ${speed}${(WORDS[m[2]] || m[2] || '').toLowerCase()}`;
  m = /^([CFDHR]):(Dly|Lvl|Pan)$/.exec(s); if (m) return `${PARTS[m[1]]} ${{ Dly: 'delay', Lvl: 'level', Pan: 'pan' }[m[2]]}`;
  m = /^(Dly|Out|Pan|Dtn|Detn|Shft|Bal)([LR]?)([A-H]?)$/.exec(s);
  if (m && (m[2] || m[3])) { const w = { Dly: 'Delay', Out: 'Level', Pan: 'Pan', Dtn: 'Detune', Detn: 'Detune', Shft: 'Shift', Bal: 'Balance' }[m[1]]; return `${w} ${m[2]}${m[2] && m[3] ? ' ' : ''}${m[3]}`; }
  m = /^Phase([LR])$/.exec(s); if (m) return `Phase ${m[1]}`;
  m = /^Band(\d) Freq$/.exec(s); if (m) return `Band ${m[1]} frequency`;
  m = /^([\d.]+)k(Hz)?$/.exec(s); if (m) return `${m[1]} kHz`; m = /^([\d.]+)Hz$/.exec(s); if (m) return `${m[1]} Hz`;
  return s;
}
const LONG = { Pedl: 'Pedal', Cho: 'Chorus', Fla: 'Flanger', Pha: 'Phaser', Dtn: 'Detune', Dly: 'Delay', Pch: 'Pitch', Rvrb: 'Reverb', Rvb: 'Reverb', St: 'Stereo', StDual: 'Stereo Dual', StQuad: 'Stereo Quad', StAlog: 'Stereo Analog', GatRvrb: 'Gated Reverb', DualReverb: 'Dual Reverb', RotarySpkr: 'Rotary Speaker', PreDelay: 'Pre-Delay', 'Cho/Dly': '' };
const long = (s) => s.split(' ').map((w) => LONG[w] ?? w.replace('/Dly', '/Delay')).join(' ').replace(/ Module$/, '');
/** Parameter types with a list of texts that another unit of this family adds: {type: spec}. */
export function addTypes(types) { for (const [t, spec] of Object.entries(types)) if (TYPES[t] === undefined) TYPES[t] = spec; }
/** Modules in full words: {name, short, id, presets, params: [{t, name, label, p, i, hidden, time}]}; p: the parameter's number.
 *  times: 16-bit times by the type of their low byte, highs: the types of their high bytes. */
export function describeModules(modules, times = TIMES, highs = HIGHS) {
  const all = modules.map(([short, id, presets, params], index) => {
    let speed = '', band = '';
    const list = params.split('|').filter(Boolean).map((x, i) => {
      let t = x.slice(0, 2), s = x.slice(2); if (t === '01' || s[0] === '~') { t = x.slice(0, 3); s = x.slice(3); } // 01 and ~: a list of this module's own
      if (t === 'c0') speed = 'slow '; else if (t === 'bf') speed = 'fast ';
      let name = label(s, /^(Horn|Rotr) (Speed|Depth|Doplr)/.test(s) ? speed : '');
      const b = /^(Band \d|Low shelf|High shelf) frequency$/.exec(name); if (b) band = b[1]; else if (band && /^(Width|Level)$/.test(name)) name = `${band} ${name.toLowerCase()}`;
      if (times[t]) name = /^(Reverse|Start|End|Warp) Time$/.test(s) ? s.replace('T', 't') : 'Delay time';
      return { t, name: s, label: name, p: i + 3, i, hidden: QUIET.has(t) || highs.has(t), time: times[t] || 0, high: highs.has(t) };
    });
    return { index, name: long(short), short, id, presets: presets ? presets.split('|') : [], params: list };
  });
  all.forEach((m) => { for (const p of m.params) { const n = m.params.filter((q) => q.label === p.label && !q.hidden); if (n.length > 1 && !p.hidden) n.forEach((q, i) => { q.label = `${q.label} ${i + 1}`; }); } });
  return all;
}
/** Every module both units know. */
export const MODS_ALL = describeModules(MODULES);

/** The number of values a parameter takes (a time: its longest). */
export const maxOf = (p) => (p.time ? p.time : p.high ? 14 : p.t === 'b3' || p.t === 'c1' || p.t === 'c0' || p.t === 'bf' ? 1 : listOf(p.t).at(-1)[0]);
export const minOf = (p) => (p.time ? 0 : listOf(p.t)?.[0][0] ?? 0);
/** The list a value reads now: reverb decay follows the type, or the size and the reflections. at(n): the value of parameter n. */
export function choicesOf(p, at) {
  if (p.t === 'd7') return listOf('d7').map(([v]) => [v, decay(Math.min(9, at(p.p - 1)), v)]);
  if (p.t === 'de') return listOf('de').map(([v]) => [v, decay2(Math.min(4, at(p.p + 1)), Math.min(9, at(p.p + 2)), v)]);
  return listOf(p.t);
}
/** Our own neutral start value of a parameter. */
export function neutral(p, m) {
  const { t, name: n } = p, L = maxOf(p);
  if (p.high) return 1; if (p.time) return 44; // 300 ms
  if (t === 'bf') return 1; if (/^(b3|c1|c0|d2|00|c6|c7|e3|b1|18|01)/.test(t)) return t === '00' ? 1 : t === 'c6' || t === 'c7' ? 1 : 0;
  if (/^(c4|c8|cf|e0|94|95|96)$/.test(t)) return L >> 1; if (t === '97') return /[ACEG]$/.test(n) ? 44 : 56;
  if (/^(84|8d|d5)$/.test(t)) return /Bal/.test(n) ? L >> 1 : /Pan$/.test(n) ? L >> 1 : /[ACEG]$/.test(n) ? 0 : L;
  if (/^(9f|d6)$/.test(t)) return 99 + (t === 'd6' ? 30 : 20); if (t === 'e1' || t === 'e2') return 20;
  if (/^(a7|a9|cb|aa)$/.test(t)) return n.includes('LoShlv') ? 6 : n === 'LPass' || n === 'Freq' ? L - 1 : n.includes('Band2') ? 16 : 10; if (t === 'd0') return n.includes('Band4') ? 9 : 5; if (t === 'c9') return 11; if (t === 'da') return L; if (/^(a8|d1)$/.test(t)) return 6;
  if (t === 'd3') return { A: 100, B: 75, C: 50, D: 25 }[n.slice(-1)] ?? 100;
  if (/^(9c|bc)$/.test(t)) return 44; if (/^(9d|bd)$/.test(t)) return 25; if (t === '9b') return 100; if (t === '9a') return 100;
  if (t === 'b6') return 10; if (t === 'b5') return 5; if (t === 'b4') return 100; if (/^b[789]$/.test(t)) return 5; if (t === 'ab') return 145; if (t === 'ac') return 70; if (t === 'ad' || t === 'ae' || t === 'af' || t === 'b0') return 20; if (t === 'b2') return 20; if (t === 'dc') return 5; if (t === 'dd') return 6; if (t === 'db') return 50;
  if (t === 'c2' || t === 'c3') return 30; if (t === '91') return 10; if (t === '90' || t === '8f') return 0;
  if (/Lvl$/.test(n)) return n === 'Dry:Lvl' ? 100 : /Dly|Chorus|Flange|Delay/.test(m?.short || '') ? 50 : 70;
  if (listOf(t).length === 101) return /Out|Level|Blend/.test(n) ? (/Blend/.test(n) ? 0 : 100) : 50;
  return L >> 1;
}

/** The program of one unit: kind 'quad' or 's400'. */
export function makeProgram(kind) {
  const quad = kind === 'quad', lists = quad ? 13 : 26, first = quad ? 12 : 11, version = quad ? [1, 1] : [0, 2] /* low byte first */;
  const PLACE = ['Quarter', 'Half', 'Full'];
  /** Modules an effect place of a size can hold, in the OS's order. */
  const ALG = ALGORITHMS[kind].map((l) => l.map((i) => MODS_ALL[i]));
  const roleOf = (c) => (c >= first && c < first + 3 ? EFFECT : c === 1 ? OTHER : c === 14 ? DIGITAL : c === (quad ? 7 : 6) ? MIXER : c < (quad ? 7 : 6) ? OUTPUT : INPUT);
  const STRUCT = STRUCTURES[kind].map(([classes, effects, to, inputs, outputs, inIds, outIds], v) => {
    const mods = classes.map((c, i) => ({ i, role: roleOf(c), size: c - first, from: effects[i]?.[1] || [], letter: '' }));
    let n = 0; for (const m of mods) if (m.role === EFFECT) m.letter = String(++n);
    const s = { v, mods, to, inputs, outputs, inIds, outIds, effects: mods.filter((m) => m.role === EFFECT) };
    const who = (x) => (typeof x === 'string' ? x : mods[x].role === MIXER ? 'Mix' : mods[x].letter);
    s.who = who; s.name = describe(s);
    return s;
  });
  /** "1 > 2 > (3 + 4)": the effects in signal order, sizes when they differ. */
  function describe(s) {
    const size = (m) => (s.effects.every((x) => x.size === m.size) ? '' : ['q', 'h', 'f'][m.size]);
    const next = (i) => s.mods.filter((m) => m.from.includes(i));
    const chain = (i) => { const m = s.mods[i], me = m.role === MIXER ? 'Mix' : m.letter + size(m), n = next(i); return !n.length ? me : n.length > 1 ? `${me} > (${n.map((x) => chain(x.i)).join(' + ')})` : `${me} > ${chain(n[0].i)}`; };
    const mix = s.mods.find((m) => m.role === MIXER);
    const text = mix ? `(${mix.from.map((i) => s.mods[i].letter + size(s.mods[i])).join(' + ')}) > ${chain(mix.i)}` : s.mods.filter((m) => m.role === EFFECT && typeof m.from[0] === 'string').map((m) => chain(m.i)).join(', ');
    const sizes = [...new Set(s.effects.map((m) => m.size))];
    return `${text}${sizes.length === 1 ? ` (${s.effects.length > 1 ? `${s.effects.length} ` : ''}${PLACE[sizes[0]].toLowerCase()})` : ''}`;
  }
  const structure = (d) => STRUCT[d[AT.structure]] || STRUCT[0];
  const at = (i) => AT.mods + MOD * i;
  const moduleOf = (d, i) => { const m = structure(d).mods[i]; return m?.role === EFFECT ? ALG[m.size][d[at(i)] & 127] || null : null; };
  const isOn = (d, i) => !(d[at(i)] & OFF), setOn = (d, i, on) => { d[at(i)] = (d[at(i)] & 127) | (on ? 0 : OFF); };
  /** A module without presets gives its values always. */
  const custom = (d, i) => d[at(i) + 1] === CUSTOM || !moduleOf(d, i)?.presets.length;
  const value = (d, i, p) => d[at(i) + p]; // p: the parameter's number, 3 up
  const setValue = (d, i, p, v) => { d[at(i) + p] = v; };
  const known = (d, i) => custom(d, i) || d[at(i) + 2] === 1;

  // ------------------------------------------------------------------ names, neutral values
  const nameOf = (d) => String.fromCharCode(...Array.from(d.slice(AT.name, AT.name + NAME)).map((c) => (c >= 0x20 && c < 0x7f ? c : 0x20))).trimEnd();
  const setName = (d, s) => { for (let i = 0; i < NAME; i++) { const c = String(s).charCodeAt(i); d[AT.name + i] = c >= 0x20 && c < 0x7f ? c : 0x20; } };
  /** Give the effect at place i the algorithm v, with neutral values (its own ones: Custom). */
  function setAlgorithm(d, i, v) {
    const a = at(i); d.fill(0, a, a + MOD); d[a] = v; d[a + 1] = CUSTOM; d[a + 2] = 1; const m = moduleOf(d, i);
    if (m) for (const p of m.params) d[a + p.p] = neutral(p, m);
    for (let l = 0; l < LINKS; l++) if (d[AT.links + 7 * l] === i) clearLink(d, l);
  }
  const clearLink = (d, l) => { d.fill(0, AT.links + 7 * l, AT.links + 7 * l + 7); d[AT.links + 7 * l] = NO_LINK; };
  /** Switch d to another structure: effects keep their algorithm where a place of their size is left, in order. */
  function setStructure(d, v) {
    const old = structure(d), rest = old.effects.map((m) => ({ size: m.size, bytes: d.slice(at(m.i), at(m.i) + MOD) })), modes = old.mods.map((m) => [m.role, d[at(m.i)], d[at(m.i) + 3]]);
    const s = STRUCT[v]; if (!s) return; const was = old.mods.length;
    d[AT.structure] = v; d.fill(0, AT.mods, AT.links); for (let l = 0; l < LINKS; l++) clearLink(d, l);
    for (const m of s.mods) {
      const a = at(m.i);
      if (m.role === EFFECT) { const k = rest.findIndex((x) => x.size === m.size); if (k >= 0) d.set(rest.splice(k, 1)[0].bytes, a); else setAlgorithm(d, m.i, thru(m.size)); } else {
        const o = was && modes.find(([r]) => r === m.role && r !== OTHER); if (m.role === INPUT) d[a] = s.inputs.findIndex((x) => /Stereo/.test(x));
        if (m.role === OUTPUT) { const x = s.outputs.findIndex((y) => /Stereo|St\./.test(y)); d[a] = x < 0 ? 0 : x; } if (m.role === OUTPUT || m.role === MIXER) d[a + 3] = o ? o[2] : 100;
      }
    }
  }
  const thru = (size) => ALG[size].findIndex((m) => m.short === 'Thru Module');
  function make(v, name) {
    const d = new Uint8Array(SIZE); setName(d, name); for (let l = 0; l < LINKS; l++) d[AT.links + 7 * l] = NO_LINK;
    d[AT.structure] = 255; const s = STRUCT[v]; d.fill(0, AT.mods, AT.links); d[AT.structure] = v;
    for (const m of s.mods) { const a = at(m.i); if (m.role === EFFECT) setAlgorithm(d, m.i, thru(m.size)); if (m.role === INPUT) d[a] = Math.max(0, s.inputs.findIndex((x) => /Stereo/.test(x))); if (m.role === OUTPUT) d[a] = Math.max(0, s.outputs.findIndex((x) => /Stereo|St\./.test(x))); if (m.role === OUTPUT || m.role === MIXER) d[a + 3] = 100; }
    d.set([0, 44, 0, 44, 20, 80, 1], AT.sources);
    return d;
  }

  // ------------------------------------------------------------------ links
  const linksOf = (d) => Array.from({ length: LINKS }, (_, l) => { const o = AT.links + 7 * l; return { l, module: d[o], param: d[o + 1], source: d[o + 2], min: d[o + 3] << 8 | d[o + 4], max: d[o + 5] << 8 | d[o + 6] }; });
  const setLink = (d, l, x) => { d.set([x.module, x.param, x.source, x.min >> 8, x.min & 255, x.max >> 8, x.max & 255], AT.links + 7 * l); };
  /** The 64 values of the program's modulation module: eight links, then the LFOs and the input level. */
  const modifiers = (d) => [...Array.from({ length: LINKS }, (_, l) => { const o = AT.links + 7 * l; return d[o] === NO_LINK ? [255, 255, 0, 255, 255, 255, 255] : Array.from(d.slice(o, o + 7)); }).flat(), 0, ...d.slice(AT.sources, AT.sources + 7)];
  /** What a link can move: [{i, p, max, label, param}]: every shown value of the effects, the levels of the output and the mixer. */
  function targets(d) {
    const s = structure(d), out = [];
    for (const m of s.mods) {
      const e = moduleOf(d, m.i), who = m.role === EFFECT ? `${m.letter} ${e?.name}` : m.role === MIXER ? 'Mixer' : 'Output';
      if (e) for (const p of e.params) if (!p.hidden) out.push({ i: m.i, p: p.p, param: p, max: maxOf(p), label: `${who}: ${p.label}` });
      if (m.role === OUTPUT || m.role === MIXER) out.push({ i: m.i, p: 1, param: null, max: 100, label: `${who}: Level` });
    }
    return out;
  }
  const targetOf = (d, x) => targets(d).find((t) => t.i === x.module && t.p === x.param) || null;

  // ------------------------------------------------------------------ the record
  const ids = (d) => structure(d).mods.map((m) => idOf(d, m));
  /** The number the OS gives a module: an effect's own; the input, output and mixer modes from their tables. */
  function idOf(d, m) { const s = structure(d), v = d[at(m.i)]; return m.role === EFFECT ? moduleOf(d, m.i)?.id ?? 126 : m.role === INPUT ? s.inIds[v] ?? s.inIds[0] : m.role === OUTPUT ? s.outIds[v] ?? s.outIds[0] : m.role === MIXER ? MIXER_MODES[kind][1][0] : m.role === DIGITAL ? 2 + (v & 1) : 1; }
  function encode(d) {
    const s = structure(d), n = s.mods.length, out = [d[AT.structure], n, ...s.mods.map((m) => (m.role === DIGITAL ? d[at(m.i)] & 1 : d[at(m.i)]))];
    out.push(...Array.from(nameOf(d), (c) => c.charCodeAt(0)), 0);
    const v = [];
    for (const m of s.mods) {
      const a = at(m.i);
      if (m.role === EFFECT) { const e = moduleOf(d, m.i); v.push(d[a + 1]); if (custom(d, m.i)) v.push(...e.params.map((p) => d[a + p.p])); } else if (m.role === INPUT || m.role === DIGITAL) v.push(d[a]); else if (m.role !== OTHER) v.push(d[a], d[a + 3]);
    }
    out.push(v.length, ...v, ...new Array(lists).fill(0));
    let narrow = 0, wide = 0, g = 0; const L = [];
    for (const x of linksOf(d)) {
      if (x.module === NO_LINK) continue; const t = targetOf(d, x), big = !!t?.param?.time;
      if (big) wide |= 1 << x.l; else narrow |= 1 << x.l;
      L.push(x.module, x.param, x.source, ...(big ? [x.min >> 8, x.min & 255, x.max >> 8, x.max & 255] : [x.min & 255, x.max & 255]));
      if (x.source === SOURCE.lfo1) g |= 1; if (x.source === SOURCE.lfo2) g |= 2; if (x.source === SOURCE.dyn) g |= 4;
    }
    const q = AT.sources; out.push(narrow, wide, ...L, g, ...(g & 1 ? d.slice(q, q + 2) : []), ...(g & 2 ? d.slice(q + 2, q + 4) : []), ...(g & 4 ? d.slice(q + 4, q + 7) : []));
    return out;
  }
  const WIDTHS = quad ? [4, 1, 4, 2, 2, 3, 2, 1, 4, 1, 1, 1, 1] : [4, 4, 1, 4, 1, 4, 2, 2, 3, 2, 1, 4, 1, 1, 1, 1, 2, 2, 3, 2, 1, 4, 1, 1, 1, 1];
  /** The object of a record, or null when it is none. */
  function decode(b) {
    const s = STRUCT[b[0]], n = b[1]; if (!s || n !== s.mods.length) return null;
    const d = new Uint8Array(SIZE); d[0] = b[0]; for (let i = 0; i < n; i++) d[at(i)] = b[2 + i];
    const e = Array.prototype.indexOf.call(b, 0, 2 + n); if (e < 0 || e > 2 + n + NAME + 8) return null;
    setName(d, String.fromCharCode(...b.slice(2 + n, e)));
    let o = e + 1; const end = o + 1 + b[o]; o++;
    for (const m of s.mods) {
      const a = at(m.i);
      if (m.role === EFFECT) {
        const x = moduleOf(d, m.i); if (!x) return null; d[a + 1] = b[o++];
        if (custom(d, m.i)) { d[a + 2] = 1; for (const p of x.params) d[a + p.p] = b[o++]; }
      } else if (m.role === INPUT || m.role === DIGITAL) d[a] = b[o++]; else if (m.role !== OTHER) { d[a] = b[o++]; d[a + 3] = b[o++]; }
    }
    if (o !== end) return null;
    for (const w of WIDTHS) { if (o >= b.length) return null; o += 1 + b[o] * w; }
    const narrow = b[o++], wide = b[o++]; for (let l = 0; l < LINKS; l++) clearLink(d, l);
    for (let l = 0; l < LINKS; l++) {
      if (narrow >> l & 1) { setLink(d, l, { module: b[o], param: b[o + 1], source: b[o + 2], min: b[o + 3], max: b[o + 4] }); o += 5; } else if (wide >> l & 1) { setLink(d, l, { module: b[o], param: b[o + 1], source: b[o + 2], min: b[o + 3] << 8 | b[o + 4], max: b[o + 5] << 8 | b[o + 6] }); o += 7; }
    }
    d.set([0, 44, 0, 44, 20, 80, 1], AT.sources); const g = b[o++], q = AT.sources;
    if (g & 1) d.set([b[o++], b[o++]], q); if (g & 2) d.set([b[o++], b[o++]], q + 2); if (g & 4) d.set([b[o++], b[o++], b[o++]], q + 4);
    return o === b.length ? d : null;
  }
  /** Body of a 42h message (after the command): version, bank, number, size, module ids, record. */
  function body(d, n) { const r = encode(d), id = ids(d); return [...version, 0, n, r.length & 255, r.length >> 8, id.length, ...id, ...r]; }
  function fromBody(b) { const n = b[6]; if (n === undefined || b.length < 9 + n) return null; const d = decode(b.slice(7 + n)); return d ? { d, bank: b[2], n: b[3] } : null; }

  const choices = (d, i, p) => choicesOf(p, (n) => value(d, i, n));
  return { kind, quad, version, ALG, STRUCT, PLACE, structure, moduleOf, at, value, setValue, known, nameOf, setName, maxOf, minOf, isOn, setOn, custom, neutral, setAlgorithm, setStructure, thru, make, linksOf, setLink, clearLink, modifiers, targets, targetOf, encode, decode, body, fromBody, choices, EFFECT, INPUT, OUTPUT, MIXER, DIGITAL };
}
