// ASM Leviasynth: the parameters of a sound and of a Multi, with the controller of each where the manual has one (p. 169).
// Scales come from the manual's ranges and ASM's own sample sounds; what they do not prove is shown as the plain number.
// docs/devices/asm-leviasynth.md

import { named } from '../../core/model/memmap.js';
import { noteName } from '../../core/ui/stepgrid.js';
import * as D from './asm-leviasynth-data.js';
import { AT, MULTI_AT, ALGORITHMS } from './asm-leviasynth-data.js';
import { rd16 } from './asm-leviasynth-codec.js';

export const get = (d, name) => { const v = rd16(d, AT[name]); return v > 32767 ? v - 65536 : v; };
export const set = (d, name, v) => { const o = AT[name]; d[o] = v & 255; d[o + 1] = (v >> 8) & 255; };

// ------------------------------------------------------------------ texts
const sign = (x, dec = 0) => `${x > 0 ? '+' : ''}${x.toFixed(dec)}`;
const F = {
  n128: (v) => (v / 8).toFixed(1), n64: (v) => sign((v - 512) / 8, 1), deep: (v) => sign((v - 512) / 4, 1), keytrack: (v) => `${Math.round((v - 512) / 2.56)}%`, pct: (v) => `${(v / 10.24).toFixed(1)}%`,
  curveUp: (v) => (v === 64 ? 'Linear' : v < 64 ? `Exp ${64 - v}` : `Log ${v - 64}`), curveDown: (v) => (v === 64 ? 'Linear' : v < 64 ? `Log ${64 - v}` : `Exp ${v - 64}`),
  loop: (v) => (v === 0 ? 'Off' : v === 50 ? 'Infinite' : String(v + 1)), length: (v) => (v ? String(v) : 'Default'), phrase: (v) => (v > 64 ? `User ${v - 64}` : `Preset ${v}`),
  entropy: (v) => (v === 0 ? 'Off' : v <= 80 ? `V${1 + Math.floor((v - 1) / 20)}.${String(1 + ((v - 1) % 20)).padStart(2, '0')}` : `V${5 + Math.floor((v - 81) / 5)}.${String(1 + ((v - 81) % 5)).padStart(2, '0')}`),
  degrees: (v) => `${v}°`, offset: (v) => `${sign(v - 180)}°`, n63: (v) => sign(v - 64), dB: (v) => `${((v - 360) / 10).toFixed(1)} dB`,
  semi: (v) => { const x = (v - 512) / 40; return `${Number.isInteger(x) ? sign(x) : sign(x, 1)} semi`; },
};

export const PARAMS = [];
export const SECTIONS = [['voice', 'Voice'], ['algo', 'Routing'], ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => [`o${n}`, `OSC ${n}`]), ['filter', 'Filters'], ['fx', 'Effects'], ['env', 'Envelopes'], ['lfo', 'LFOs'], ['steps', 'LFO steps'], ['matrix', 'Mod matrix'], ['macros', 'Macros'], ['arp', 'Arp and pads'], ['kept', 'Not published']].map(([key, label]) => ({ key, label }));
let sec = null; let grp = null; let pre = ''; let tag = '';
const card = (s, g, prefix = '', short = '') => { sec = s; grp = g; pre = prefix; tag = short; };
const add = (x) => { const p = { section: sec, group: grp, ...x }; PARAMS.push(p); return p; };
/** The field `name` of the structure; its key is the name (with o1, e1, l1 before it for the lists). */
const P = (name, label, x = {}) => add({ key: `${tag}${name.replace(/[[\]]/g, '')}`, label, field: pre + name, offset: AT[pre + name], size: 2, littleEndian: true, signed: true, min: 0, ...x });
const list = (names, first = 0) => ({ options: named(names, first), control: 'list' });
const sw = { options: [[0, 'Off'], [1, 'On']], control: 'switch' };
const amt = (format, max = 1024) => ({ max, format });
const when = (f) => (d) => (f(d) ? {} : { hidden: true });
const n127 = { max: 127 };
const position = (max = 1024) => ({ max, help: `Position 0-${max}. The unit shows the time or rate; ASM has not published the table` });
const step = (max) => ({ max, input: 'number', help: `The number of a note value, 0-${max}. ASM has not published the list` });
const ro = (help) => ({ min: -32768, max: 32767, input: 'number', readOnly: true, help });
const cc = (n) => ({ cc: n });

// ------------------------------------------------------------------ voice
const mono = (d) => { const v = get(d, 'Polymode'); return v >= 2 && v <= 4; };
const unison = (d) => get(d, 'Polymode') >= 5;
card('voice', 'Voices');
P('Polymode', 'Polyphony', list(D.POLY_MODES));
P('VoiceLimit', 'Voice limit', { min: 1, max: 16, dynamic: when((d) => get(d, 'Polymode') < 2 || get(d, 'Polymode') === 8) });
P('Density', 'Density', { min: 1, max: 16, dynamic: when(unison) });
P('Detune', 'Unison detune', { ...n127, ...cc(95), dynamic: when(unison) });
P('AnalogFeel', 'Analog feel', n127); P('RandomPhase', 'Random phase', sw);
P('StMode', 'Panner', list(D.PANNERS)); P('StWidth', 'Panner width', n127); P('PannerMode', 'Panner mode', list(['Sequential', 'Reset']));
card('voice', 'Pitch and vibrato');
P('Pitchbend', 'Pitch bend', { max: 24, format: (v) => `${v} semi` });
P('VibAmt', 'Vibrato amount', { max: 120, format: (v) => (v / 10).toFixed(1) }); P('VibBpm', 'Vibrato BPM sync', sw);
P('VibRate', 'Vibrato rate', { ...position(127), dynamic: when((d) => !get(d, 'VibBpm')) }); P('VibRate_B', 'Vibrato note value', { ...step(3), dynamic: when((d) => get(d, 'VibBpm')) });
P('VibWave', 'Vibrato wave', list(D.VIBRATO_WAVES)); P('SusPedal', 'Sustain pedal', list(['Sustain', 'Sostenuto', 'Mod only']));
P('Octave', 'Octave', { min: -4, max: 4, format: (v) => sign(v), control: 'knob' });
card('voice', 'Glide');
const glide = when((d) => get(d, 'Glide') !== 0);
P('Glide', 'Glide', list(['Off', 'Glide', 'Glissando'])); P('GlideTime', 'Glide time', { ...n127, ...cc(5), dynamic: glide }); P('GlideCurv', 'Glide curve', { ...amt(F.curveUp, 128), dynamic: glide }); P('GlideLegato', 'Glide legato', { ...sw, dynamic: glide });
card('voice', 'Sound');
P('VintageMode', 'Vintage digital', sw); P('Snap', 'Snap', sw); P('OscStereo', 'OSC stereo', sw);
P('OscStereoType', 'OSC pan', { ...list(['Carriers only', 'Modulators only', 'Both']), dynamic: when((d) => get(d, 'OscStereo')) }); P('LRDetune', 'Carrier detune', { min: 44, max: 84, format: (v) => `${sign(v - 64)} ct`, dynamic: when((d) => get(d, 'OscStereo')) });
card('voice', 'Voice modulation');
for (let i = 0; i < 16; i++) P(`VoiceMod[${i}]`, `Voice ${i + 1}`, amt((v) => sign(v - 128), 256));

// ------------------------------------------------------------------ algorithm
/** The connection "OSC m modulates OSC c" (1-8) of the custom algorithm. */
export const wire = (m, c) => `AlgoUserData[${(8 - m) * 8 + c - 1}]`;
/** The current connections as an algorithm for the drawing. */
export function algorithmOf(d) {
  const all = [1, 2, 3, 4, 5, 6, 7, 8];
  if (get(d, 'AlgoMode') !== 2) return ALGORITHMS[get(d, 'AlgoSelect') - 1] ?? ALGORITHMS[0];
  return { ops: 8, fb: null, carriers: all.filter((n) => n === 1 || get(d, `Op[${n - 1}].DirectOut`)), mods: all.flatMap((m) => all.filter((c) => c !== m && get(d, wire(m, c))).map((c) => [m, c])) };
}
/** Writes preset algorithm n (1-144) into the custom grid and the direct outputs, as the unit's own sounds have it. */
export function spread(d, n) {
  const a = ALGORITHMS[n - 1]; if (!a) return;
  for (let i = 0; i < 64; i++) set(d, `AlgoUserData[${i}]`, 0);
  for (const [m, c] of a.mods) set(d, wire(m, c), 1);
  for (let o = 1; o <= 8; o++) set(d, `Op[${o - 1}].DirectOut`, a.carriers.includes(o) ? 1 : 0);
}
card('algo', 'Algorithm');
P('AlgoMode', 'Mode', { ...list(['Single', 'Morph', 'Custom']), relayout: true });
P('AlgoSelect', 'Algorithm', { min: 1, max: 144, ...list(ALGORITHMS.map((a, i) => `${String(i + 1).padStart(3, '0')} · ${a.carriers.length} carrier${a.carriers.length === 1 ? '' : 's'}`), 1), get: (d) => get(d, 'AlgoSelect'), set: (d, v) => { set(d, 'AlgoSelect', v); if (get(d, 'AlgoMode') !== 2) spread(d, v); } });
const morph = when((d) => get(d, 'AlgoMode') === 1);
P('AlgoMorph', 'Morph', { max: 700, help: 'Position 0-700 between the algorithms of the list', dynamic: morph });
card('algo', 'Morph list');
for (let i = 1; i <= 8; i++) P(`AlgoListAlgo${i}`, `Place ${i}`, { ...list(['Off', 'Silence', ...ALGORITHMS.map((_, n) => `Algorithm ${n + 1}`)]), dynamic: morph });
card('algo', 'Custom algorithm');
export const WIRES = [];
for (let m = 1; m <= 8; m++) for (let c = 1; c <= 8; c++) if (m !== c) WIRES.push(P(wire(m, c), `OSC ${m} to OSC ${c}`, { ...sw, dynamic: when((d) => get(d, 'AlgoMode') === 2) }).key);

// ------------------------------------------------------------------ oscillators
const curves = { up: amt(F.curveUp, 128), down: amt(F.curveDown, 128) };
for (let o = 1; o <= 8; o++) {
  const s = `o${o}`; const pf = `Op[${o - 1}].`; const v = (n) => (d) => get(d, pf + n);
  const pitch = (n) => when((d) => v('Pitch')(d) === n); const bpm = when(v('EnvBpm')); const free = when((d) => !v('EnvBpm')(d));
  card(s, `Oscillator ${o}`, pf, s);
  P('Mode', 'Mode', list(D.OSC_MODES)); P('Waveform', 'Wave', list(D.WAVES)); P('WaveformInvert', 'Invert', sw);
  P('Pitch', 'Pitch mode', list(D.PITCH_MODES));
  P('Semi', 'Semi', { min: -36, max: 36, format: (x) => sign(x), dynamic: pitch(0) }); P('Cent', 'Cent', { min: -50, max: 50, format: (x) => sign(x), dynamic: pitch(0) });
  P('Ratio', 'Ratio position', { min: 1, max: 479, input: 'number', help: '16 is ratio 1.00. ASM has not published the other steps', dynamic: pitch(1) });
  P('Freq', 'Frequency', { max: 10000, input: 'number', format: (x) => `${x} Hz`, dynamic: pitch(2) }); P('FreqFine', 'Frequency fine', { max: 99, format: (x) => `.${String(x).padStart(2, '0')} Hz`, dynamic: pitch(2) });
  P('Keytrack', 'Keytrack', { max: 400, format: (x) => `${x - 200}%`, dynamic: when((d) => v('Pitch')(d) !== 2) });
  P('Feedback', 'Feedback position', { max: 1024, ...cc(41 + o), help: '512 is the value of ASM\'s sounds without feedback. The scale is not published' });
  P('Phase', 'Phase', amt(F.degrees, 360)); P('Pan', 'Pan', amt(F.n64));
  P('DirectOut', 'Direct out', { ...sw, dynamic: when((d) => o > 1 && get(d, 'AlgoMode') === 2) }); P('Mute', 'Mute', sw); P('Solo', 'Solo', sw);
  card(s, `Level ${o}`, pf, s);
  P('initLvl', 'Initial level', { ...amt(F.n128), ...cc(23 + o) }); P('Level', 'Envelope level', amt(F.deep)); P('EnvSrc', 'Envelope', list(['Own', 'ENV 1', 'ENV 2', 'ENV 3']));
  P('VeloAmt', 'Velocity', amt(F.n64)); P('PolyAtAmt', 'Poly aftertouch', amt(F.n64));
  card(s, `Key scaling ${o}`, pf, s);
  P('Breakpoint', 'Breakpoint', { max: 127, options: Array.from({ length: 128 }, (_, k) => [k, noteName(k)]), control: 'list' });
  P('LowerScale', 'Lower depth', amt(F.pct)); P('LowerCurve', 'Lower curve', curves.up); P('UpperCurve', 'Upper curve', curves.up); P('UpperScale', 'Upper depth', amt(F.pct));
  card(s, `Envelope ${o}`, pf, s);
  P('EnvBpm', 'BPM sync', sw); P('EnvSpdMode', 'Speed', list(['Fast', 'Slow']));
  for (const [n, label] of [['Delay', 'Delay'], ['Attack', 'Attack'], ['Hold', 'Hold'], ['Decay', 'Decay']]) { P(`Env${n}`, label, { ...position(), dynamic: free }); P(`Env${n}_B`, `${label} note value`, { ...step(24), dynamic: bpm }); }
  P('EnvSustain', 'Sustain', amt(F.n128)); P('EnvRelease', 'Release', { ...position(), dynamic: free }); P('EnvRelease_B', 'Release note value', { ...step(24), dynamic: bpm });
  P('EnvAtCrv', 'Attack curve', curves.up); P('EnvDcCrv', 'Decay curve', curves.down); P('EnvRlCrv', 'Release curve', curves.down); P('VeloCurve', 'Velocity curve', curves.up);
  P('EnvLoop', 'Loop', { max: 50, format: F.loop, control: 'knob' }); P('StageLoop', 'Loop range', list(D.STAGE_LOOPS, 1));
  P('Legato', 'Legato', sw); P('Reset', 'Reset', { ...sw, dynamic: when((d) => !v('Legato')(d)) }); P('Freerun', 'Free run', sw);
  for (let t = 1; t <= 4; t++) P(`Trigger${t}`, `Trigger ${t}`, list(D.TRIGGERS));
}

// ------------------------------------------------------------------ filters, amplifier
const vowel = (d) => get(d, 'Flt1Type') === 17;
card('filter', 'Digital filter');
P('Flt1Type', 'Type', list(D.FILTERS));
P('Flt1Cutoff', 'Cutoff', { ...amt(F.n128), ...cc(55) }); P('Flt1Res', 'Resonance', { ...amt(F.n128), ...cc(56) });
P('Flt1Morph', 'Morph', { ...amt(F.n128), ...cc(50), dynamic: when((d) => get(d, 'Flt1Type') < 2 || vowel(d)) }); P('Flt1Drive', 'Drive', { ...amt(F.n128), dynamic: when((d) => get(d, 'Flt1Type') > 1 && !vowel(d)) });
P('Flt1DrivePos', 'Drive position', list(['Before the filter', 'After the filter'])); P('Flt1VowelOrder', 'Vowel order', { ...list(D.VOWELS), dynamic: when(vowel) });
P('Flt1Env1Amt', 'ENV 1 amount', { ...amt(F.n64), ...cc(54) }); P('Flt1LFO1Amt', 'LFO 1 amount', { ...amt(F.n64), ...cc(52) }); P('Flt1Velocity', 'Velocity to envelope', { ...amt(F.n64), ...cc(53) }); P('Flt1PolyAt', 'Poly aftertouch', amt(F.n64));
P('Flt1KeyTrk', 'Keytrack', { ...amt(F.keytrack), ...cc(51) }); P('Flt1OutputLvl', 'Level', amt(F.n128));
card('filter', 'Analog filter');
P('Flt2Drive', 'Pre-drive', { ...amt(F.n128), ...cc(57) }); P('Flt2Cutoff', 'Cutoff', { ...amt(F.n128), ...cc(74) }); P('Flt2Res', 'Resonance', { ...amt(F.n128), ...cc(71) });
P('Flt2Env2Amt', 'ENV 2 amount', { ...amt(F.n64), ...cc(61) }); P('Flt2LFO2Amt', 'LFO 2 amount', { ...amt(F.n64), ...cc(59) }); P('Flt2Velocity', 'Velocity to envelope', { ...amt(F.n64), ...cc(60) }); P('Flt2PolyAt', 'Poly aftertouch', amt(F.n64)); P('Flt2KeyTrk', 'Keytrack', { ...amt(F.keytrack), ...cc(58) });
card('filter', 'Amplifier');
P('VCA_OscLevel', 'OSCs level', amt(F.n128)); P('VCA_Level', 'VCA level', { ...amt(F.n128), ...cc(2) }); P('VCA_PatchLevel', 'Patch level', amt(F.n128)); P('VCA_InitLevel', 'Initial level', amt(F.n128));
P('VCA_Lfo3Amt', 'LFO 3 amount', { ...amt(F.n64), ...cc(3) }); P('VCA_Velocity', 'Velocity to envelope', amt(F.n64)); P('VCA_PolyAt', 'Poly aftertouch', amt(F.n64));

// ------------------------------------------------------------------ effects: [label, min, max, format | names, where it starts here]
const near = (label, start = 512) => [label, 0, 1024, F.n128, start];
const rate = (label) => [label, 0, 1024, null, 300];
const shift = ['Offset', 0, 360, F.offset, 180]; const back = ['Feedback', 1, 127, F.n63, 64]; const p127 = (label, start = 64) => [label, 0, 127, null, start];
const gain = (v) => `${((v * 60) / 1020 - 36).toFixed(1)} dB`; const out = (label) => [label, 0, 600, F.dB, 360];
const wide = [rate('Rate'), near('Depth'), shift, back, ['Mono / stereo', 0, 1, ['Mono', 'Stereo'], 1]];
export const FX = [
  [], wide, wide,
  [rate('Woofer rate'), rate('Horn rate'), p127('Low depth'), p127('High depth'), ['Low / high', 1, 127, F.n63, 64]],
  [rate('Rate'), ['Feedback', 0, 1024, F.n64, 512], p127('Depth'), p127('Phase', 0), shift],
  [['Cutoff', 0, 1024, null, 1024], ['Resonance', 0, 1024, null, 0], ['Filter type', 0, 5, ['Thru', 'PW bass', 'Radio', 'Tele', 'Clean', 'Low'], 0], ['Output', 58, 100, (v) => `${sign(v - 64)} dB`, 64], ['Sampling', 1, 16, (v) => `${Math.round(44100 / v)} Hz`, 1]],
  [rate('Rate'), near('Depth'), ['LFO shape', 0, 1, ['Sine', 'Square'], 0], ['Phase', 0, 360, F.offset, 180], p127('Pitch mod', 0)],
  [['Low gain', 0, 1020, gain, 612], ['High gain', 0, 1020, gain, 612], out('Mid gain'), ['Crossover low', 32, 2000, (v) => `${v} Hz`, 250], ['Crossover high', 32, 1000, (v) => `${16 * v} Hz`, 250]],
  [['Ratio', 0, 1024, null, 200], ['Threshold', 0, 1024, (v) => `${(v / 16 - 64).toFixed(1)} dB`, 768], ['Attack', 1, 400, (v) => `${v} ms`, 20], ['Release', 5, 560, (v) => `${v} ms`, 100], ['Output', 0, 512, null, 0]],
  [near('Drive', 256), ['Tone', 0, 1024, F.n64, 512], ['Asymmetry', 0, 128, null, 0], ['Curve', 0, 128, null, 0], out('Output')],
];
/** Another effect: its five values start in the middle; the unit's own presets are not published. */
function effect(d, x, type) { set(d, x.type, type); (FX[type] ?? []).forEach((p, i) => set(d, `${x.param}${i + 1}`, p[4])); }
export const EFFECTS = [['Pre-FX', { type: 'PrFx1Typ', preset: 'PrFx1PrFx', param: 'PrFx1Param', side: 'PrFxSideChain', wet: 'PrFx1DW' }, [12, 13, 93]], ['Post-FX', { type: 'PostFxTyp', preset: 'PostFxPostFx', param: 'PostFxParam', side: 'PostFxSideChain', wet: 'PostFxDw' }, [68, 69, 94]]];
for (const [name, x, ccs] of EFFECTS) {
  card('fx', name);
  P(x.type, 'Type', { ...list(D.FX_TYPES), relayout: true, get: (d) => get(d, x.type), set: (d, v) => { if (v !== get(d, x.type)) effect(d, x, v); } });
  P(x.preset, 'Preset', { max: 6, readOnly: true, format: (v) => String(v + 1), help: 'The unit\'s preset that the effect started from. Select it on the unit', dynamic: when((d) => get(d, x.type) && get(d, x.type) !== 8) });
  P(x.side, 'Sidechain', { ...list(D.SIDECHAINS), dynamic: when((d) => get(d, x.type) === 8) });
  for (let i = 0; i < 5; i++) P(`${x.param}${i + 1}`, `Parameter ${i + 1}`, { max: 1024, ...(i < 2 ? cc(ccs[i]) : {}), dynamic: (d) => {
    const p = FX[get(d, x.type)]?.[i]; if (!p) return { hidden: true };
    const [label, min, max, f] = p; return { label, min, max, ...(Array.isArray(f) ? { options: named(f, min), control: 'list' } : f ? { format: f } : { help: `Position ${min}-${max}` }) };
  } });
  P(x.wet, 'Dry/Wet', { ...amt(F.pct), ...cc(ccs[2]) });
}
card('fx', 'Delay');
P('DlyType', 'Type', list(D.DELAYS)); P('DlyBPMSync', 'BPM sync', sw); P('DlyTime', 'Time', { ...position(), ...cc(15), dynamic: when((d) => !get(d, 'DlyBPMSync')) }); P('DlyTime_B', 'Time note value', { ...step(20), dynamic: when((d) => get(d, 'DlyBPMSync')) });
P('DlyFeedBack', 'Feedback', { ...amt(F.n128), ...cc(14) }); P('DlyHiDmp', 'Feedback tone', { ...amt(F.n128), ...cc(62) }); P('DlyLoDmp', 'Wet tone', { ...amt(F.n64), ...cc(63) }); P('DlyDW', 'Dry/Wet', { ...amt(F.pct), ...cc(92) });
card('fx', 'Reverb');
P('RvbType', 'Type', list(D.REVERBS)); P('RvbPreDly', 'Pre-delay', position()); P('RvbTime', 'Time', { ...position(), ...cc(66) }); P('RvbTone', 'Tone', { ...amt(F.n64), ...cc(67) });
P('RvbHiDmp', 'High damp', amt(F.n128)); P('RvbLoDmp', 'Low damp', amt(F.n128)); P('RvbDW', 'Dry/Wet', { ...amt(F.pct), ...cc(91) });

// ------------------------------------------------------------------ envelopes, LFOs
const ENV_CC = [[81, 82, 83, 84], [85, 86, 87, 88], [89, 90, 96, 97], [102, 103, 104, 105], [106, 107, 108, 109]];
for (let e = 1; e <= 5; e++) {
  const pf = `Env[${e - 1}].`; const v = (n) => (d) => get(d, pf + n); const bpm = when(v('EnvBpmSync')); const free = when((d) => !v('EnvBpmSync')(d)); const c = ENV_CC[e - 1];
  card('env', `ENV ${e}`, pf, `e${e}`);
  P('EnvBpmSync', 'BPM sync', sw); P('EnvSpdmode', 'Speed', list(['Fast', 'Slow']));
  for (const [n, label, k] of [['Delay', 'Delay'], ['Attack', 'Attack', c[0]], ['Hold', 'Hold'], ['Decay', 'Decay', c[1]]]) { P(`Env${n}`, label, { ...position(), ...(k ? cc(k) : {}), dynamic: free }); P(`Env${n}_B`, `${label} note value`, { ...step(24), dynamic: bpm }); }
  P('EnvSustain', 'Sustain', { ...amt(F.n128), ...cc(c[2]) }); P('EnvRelease', 'Release', { ...position(), ...cc(c[3]), dynamic: free }); P('EnvRelease_B', 'Release note value', { ...step(24), dynamic: bpm });
  P('EnvLevel', 'Level', amt(F.n128)); P('EnvVeloAmt', 'Velocity', amt(F.n64)); P('EnvVeloCurve', 'Velocity curve', curves.up);
  P('EnvAttCrv', 'Attack curve', curves.up); P('EnvDecayCrv', 'Decay curve', curves.down); P('EnvRlsCrv', 'Release curve', curves.down);
  P('EnvRepeat', 'Loop', { max: 50, format: F.loop, control: 'knob' }); P('EnvStageloop', 'Loop range', list(D.STAGE_LOOPS, 1));
  P('EnvLegato', 'Legato', sw); P('EnvReset', 'Reset', { ...sw, dynamic: when((d) => !v('EnvLegato')(d)) }); P('EnvFreeRun', 'Free run', sw);
  for (let t = 1; t <= 4; t++) P(`EnvTrigSrc${t}`, `Trigger ${t}`, list(D.TRIGGERS));
}
const LFO_CC = [[72, 70], [73, 4], [76, 75], [78, 77], [80, 79]];
for (let n = 1; n <= 5; n++) {
  const pf = `Lfo[${n - 1}].`; const v = (x) => (d) => get(d, pf + x); const bpm = when(v('LfoBPMSync')); const free = when((d) => !v('LfoBPMSync')(d)); const stepped = (d) => v('LfoWave')(d) === 10;
  card('lfo', `LFO ${n}`, pf, `l${n}`);
  P('LfoWave', 'Wave', { ...list(D.LFO_WAVES), relayout: true }); P('LfoLevel', 'Level', { ...amt(F.n128), ...cc(LFO_CC[n - 1][1]) });
  P('LfoBPMSync', 'BPM sync', sw); P('LfoSpdmode', 'Speed', list(['Slow', 'Fast']));
  P('LfoRate', 'Rate', { ...position(), ...cc(LFO_CC[n - 1][0]), dynamic: free }); P('LfoRate_B', 'Rate note value', { ...step(26), dynamic: bpm });
  P('LfoTrigSync', 'Trigger sync', list(['Poly', 'Single', 'Off']));
  P('LfoDelay', 'Delay', { ...position(127), dynamic: free }); P('LfoDelay_B', 'Delay note value', { ...step(20), dynamic: bpm }); P('LfoFadeIn', 'Fade in', { ...position(127), dynamic: free }); P('LfoFadeIn_B', 'Fade in note value', { ...step(20), dynamic: bpm });
  P('LfoPhase', 'Phase', amt(F.degrees, 360)); P('LfoPhaseStagger', 'Phase stagger', { ...amt(F.degrees, 360), dynamic: when((d) => v('LfoTrigSync')(d) === 0) }); P('LfoSmooth', 'Smooth', n127);
  P('LfoOneShot', 'One-shot', list(['Off', 'On', 'Step']));
  card('steps', `LFO ${n} steps`, pf, `l${n}`);
  P('LfoSteps', 'Steps', { min: 2, max: 64, control: 'knob', dynamic: when((d) => stepped(d) || v('LfoOneShot')(d) === 2) }); P('LfoSemiLock', 'Semitone lock', { ...sw, dynamic: when(stepped) });
  for (let s = 0; s < 64; s++) P(`LfoStep[${s}]`, `Step ${s + 1}`, { ...amt(F.n64), dynamic: (d) => (!stepped(d) ? { hidden: true } : v('LfoSemiLock')(d) ? { format: F.semi } : {}) });
}

// ------------------------------------------------------------------ matrix and macros
const listed = (names, max, more) => [...names.map((n, i) => [i, n]).filter(([, n]) => n), ...Array.from({ length: Math.max(0, max - names.length + 1) }, (_, i) => [names.length + i, more(names.length + i)])];
const SOURCE_OPTIONS = listed(D.SOURCES, -1); const TARGET_OPTIONS = listed(D.TARGETS, -1);
/** A value that the lists do not name stays, and is shown by its number. */
const choice = (key, options, what) => ({ options, max: 32767, control: 'list', dynamic: (d) => { const v = get(d, key); return options.some(([x]) => x === v) ? {} : { options: [...options, [v, `${what} ${v} (not named)`]] }; } });
card('matrix', 'Mod matrix');
export const ROUTES = 32;
for (let i = 0; i < ROUTES; i++) {
  P(`Mod_Source_Num[${i}]`, 'Source', choice(`Mod_Source_Num[${i}]`, SOURCE_OPTIONS, 'Source')); P(`Mod_Target_Num[${i}]`, 'Target', choice(`Mod_Target_Num[${i}]`, TARGET_OPTIONS, 'Target')); P(`Mod_Depth[${i}]`, 'Depth', amt(F.deep));
}
for (let m = 0; m < 8; m++) {
  card('macros', `Macro ${m + 1}`);
  P(`HomeValue[${m}]`, 'Value', { ...amt(F.n128), ...cc(16 + m) }); P(`MacroBtnState[${m}]`, 'Button on', sw);
  for (let a = 0; a < 8; a++) {
    const i = 8 * m + a;
    P(`Macro_Target_Num[${i}]`, `Target ${a + 1}`, choice(`Macro_Target_Num[${i}]`, TARGET_OPTIONS, 'Target')); P(`Macro_Depth[${i}]`, 'Knob', amt(F.deep)); P(`Macro_Direct_Value[${i}]`, 'Button', amt(F.deep));
  }
}

// ------------------------------------------------------------------ arpeggiator, pads
card('arp', 'Arpeggiator');
P('ArpToggle', 'Arpeggiator', sw); P('ArpLatchToggle', 'Latch', sw); P('ArpTempo', 'Tempo', { min: 300, max: 2400, format: (v) => (v / 10).toFixed(1) }); P('ArpClkLock', 'Clock lock', sw);
P('ArpMode', 'Mode', list(D.ARP_MODES)); P('ArpPhrase', 'Phrase', { min: 1, max: 128, options: Array.from({ length: 128 }, (_, i) => [i + 1, F.phrase(i + 1)]), control: 'list', dynamic: when((d) => get(d, 'ArpMode') === 8) });
P('ArpRate', 'Division', list(D.DIVISIONS)); P('ArpSwing', 'Swing', { min: 25, max: 75, format: (v) => `${v}%` }); P('ArpGate', 'Gate', { min: 5, max: 150, format: (v) => `${v}%` });
P('ArpRange', 'Octaves', { min: 1, max: 6 }); P('ArpOctMode', 'Octave mode', list(D.ARP_OCTAVES)); P('ArpLength', 'Length', { max: 32, format: F.length, control: 'knob' }); P('ArpStpOffst', 'Step offset', { min: -64, max: 64, format: (v) => sign(v) });
P('ArpEntropy', 'Entropy shuffle', { max: 100, format: F.entropy, control: 'knob' }); P('ArpRatchet', 'Ratchet', n127); P('ArpChance', 'Chance', { max: 100, format: (v) => `${v}%` }); P('ArpTapTrig', 'Tap rhythm', sw);
card('arp', 'Pads');
P('PadPlayMode', 'Play mode', list(D.PAD_MODES)); P('PadKey', 'Key', list(D.KEYS)); P('PadOffset', 'Offset', { min: -11, max: 11, format: (v) => sign(v) });

// ------------------------------------------------------------------ about the sound; fields without a published meaning
card('voice', 'Favourite and colour');
add({ key: 'isFavor', label: 'Favourite', offset: AT.isFavor, ...sw }); add({ key: 'Color', label: 'Colour', offset: AT.Color, min: 1, max: 32, ...list(Array.from({ length: 32 }, (_, i) => `Colour ${i + 1}`), 1) });
const UNKNOWN = 'As read from the unit. Set it there';
card('kept', 'Voice');
P('BitDepth', 'Bit depth number', ro(UNKNOWN)); P('ScaleLock', 'Key lock number', ro(UNKNOWN)); P('Scale', 'Scale number', ro(UNKNOWN)); P('ScaleKey', 'Scale key number', ro(UNKNOWN)); P('PadScale', 'Pad scale number', ro(UNKNOWN));
card('kept', 'Quantize');
for (let o = 1; o <= 8; o++) { pre = `Op[${o - 1}].`; tag = `o${o}`; P('EnvQuan', `OSC ${o} envelope`, ro(UNKNOWN)); }
for (let e = 1; e <= 5; e++) { pre = `Env[${e - 1}].`; tag = `e${e}`; P('EnvQuantize', `ENV ${e}`, ro(UNKNOWN)); }
for (let n = 1; n <= 5; n++) { pre = `Lfo[${n - 1}].`; tag = `l${n}`; P('LfoQuan', `LFO ${n}`, ro(UNKNOWN)); }
card('kept', 'Ratio fine');
for (let o = 1; o <= 8; o++) { pre = `Op[${o - 1}].`; tag = `o${o}`; P('Fine', `OSC ${o}`, ro(UNKNOWN)); }
card('kept', 'Bias');
for (const [n, label] of [['BiasEnvLevel', 'Envelope level'], ['BiasAttack', 'Attack'], ['BiasDecay', 'Decay'], ['BiasRelease', 'Release']]) P(n, label, { ...ro(UNKNOWN), min: 0, max: 1024, format: F.deep });
card('kept', 'Chord');
P('ChordToggle', 'Chord on', ro(UNKNOWN)); P('ChordDataCnt', 'Chord notes', ro(UNKNOWN)); P('ChordRandomVelo', 'Random velocity', ro(UNKNOWN)); P('ChordFlam', 'Flam', ro(UNKNOWN));
card('kept', 'Ribbon');
for (const [n, label] of [['Mode', 'Mode'], ['Keyscan', 'Key span'], ['Octave', 'Octave'], ['Hold', 'Hold'], ['Quantize', 'Quantize'], ['Glide', 'Glide'], ['WheelVol', 'Wheel volume'], ['Keylock', 'Key lock'], ['Scale', 'Scale']]) P(`Ribbon_${n}`, label, ro(UNKNOWN));

export const BY_KEY = new Map(PARAMS.map((p) => [p.key, p]));

// ------------------------------------------------------------------ live changes: controllers, 128 steps over the range
const BY_CC = new Map(PARAMS.filter((p) => p.cc !== undefined).map((p) => [p.cc, p]));
/** The controller of a change, or null: the unit gets it with Store. */
export function ccOf(p, d, ch = 0) {
  if (p.cc === undefined) return null;
  const v = { ...p, ...p.dynamic?.(d) }; if (v.hidden) return null;
  const x = Math.round((127 * (get(d, p.field) - v.min)) / (v.max - v.min));
  return [0xb0 | (ch & 15), p.cc, Math.max(0, Math.min(127, x))];
}
/** A controller of the unit into d; the parameter's key or null. A value that already gives this step stays exact. */
export function applyCc(d, n, value) {
  const p = BY_CC.get(n); if (!p) return null;
  const v = { ...p, ...p.dynamic?.(d) }; if (v.hidden) return null;
  if (ccOf(p, d)[2] === value) return null;
  set(d, p.field, Math.round(v.min + (value * (v.max - v.min)) / 127)); return p.key;
}

// ------------------------------------------------------------------ card order
const uniq = (l) => [...new Set(l)];
const key = (n) => n.replace(/[[\]]/g, '');
const ROWS = {
  'Mod matrix': Array.from({ length: ROUTES }, (_, i) => ({ label: String(i + 1), keys: [`Mod_Source_Num${i}`, `Mod_Target_Num${i}`, `Mod_Depth${i}`] })),
  'Custom algorithm': [8, 7, 6, 5, 4, 3, 2, 1].map((m) => ({ label: `OSC ${m} to`, keys: [1, 2, 3, 4, 5, 6, 7, 8].filter((c) => c !== m).map((c) => key(wire(m, c))) })),
  ...Object.fromEntries(Array.from({ length: 8 }, (_, m) => [`Macro ${m + 1}`, [{ label: 'Macro', keys: [`HomeValue${m}`, `MacroBtnState${m}`] }, ...Array.from({ length: 8 }, (_v, a) => ({ label: String(a + 1), keys: [`Macro_Target_Num${8 * m + a}`, `Macro_Depth${8 * m + a}`, `Macro_Direct_Value${8 * m + a}`] }))]])),
};
export const LAYOUT = uniq(PARAMS.map((p) => p.group)).map((group) => ({ group, ...(ROWS[group] ? { rows: ROWS[group], wide: true } : /steps$/.test(group) ? { wide: true } : {}) }));

// ------------------------------------------------------------------ a Multi
const field = (name) => ({ field: name, offset: MULTI_AT[name], size: 2, littleEndian: true, signed: true });
export const MULTI_PARAMS = [
  { key: 'Color', label: 'Colour', section: 'multi', group: 'Multi', offset: MULTI_AT.Color, min: 1, max: 32, ...list(Array.from({ length: 32 }, (_, i) => `Colour ${i + 1}`), 1) },
  { key: 'isFavor', label: 'Favourite', section: 'multi', group: 'Multi', offset: MULTI_AT.isFavor, ...sw },
  // the three lists of settings (MultiEdit1-3) have no published names: they stay as they are, and the page says so
  ...Array.from({ length: 8 }, (_, i) => ({ key: `MultiMacro${i}`, label: `Macro ${i + 1}`, section: 'multi', group: 'Macros', ...field(`MultiMacro[${i}]`), ...ro('As read from the unit') })),
];
