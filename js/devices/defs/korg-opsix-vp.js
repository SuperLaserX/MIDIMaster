// Korg opsix virtual patches (V.PATCH 1-12, manual p.71 and the lists pp.85, 88-90), edited in program files.
//
// A virtual patch is two things: a slot of Performance.panel_state (Operator6.PerformancePanelState.virtual_patch:
// source scope / source, destination scope / destination, intensity modulation source, and the paths of the
// objects it modulates), and one Modulation entry in each of those objects' modulation lists (source = the patch's
// source as a ModulationSource type, intensity = INT, intensity_mod_source = CTRL). A path ends with the entry's
// index in that list ("...|OPE1|Output Level|1": the second entry; the first ones are the page's built-in
// modulations). EG and LFO destinations have two paths: the common copy (Performance.modulator) and the voice copy.
// Switching a patch off keeps its entry with no source (as the unit does: 3000+ factory entries are such), so the
// indices of the other patches stay as they are.
//
// Object names: the OS's own (Operator6 3.1.2: FUN_005ab770 turns a path back into scope / destination, the path
// strings at 0xd3d8c0-0xd3dfa0, the effects' knob objects in its effect table at 0x5a0700); each was checked on
// the paths of every factory, user and unit program (tests/korg-opsix.test.js). Source and CTRL types: every
// factory patch's entry has the type listed here; PEDAL (source 3, entry type 64) [unit, buttons, 2026-12-16].

import * as PB from './korg-opsix-pb.js';
import { FX_BY_TYPE, fxType, fxMessage, storeFx, panelState, storePanelState } from './korg-opsix-fx.js';

const CP = '|Current Performance|Object|';
const PR = `${CP}Tracks|0|Object|Program|`;
const VO = `${PR}Patches|0|Object|Voice|`;

// ------------------------------------------------------------------ sources (manual p.88): value = scope * 1000 + source
const CC = (scope, label) => Array.from({ length: 119 }, (_, i) => [scope * 1000 + i + 1, `${label} ${i + 1}`]);
export const VP_SOURCES = [
  [0, 'Off'],
  [1001, 'MOD WHEEL'], [1002, 'PITCH WHEEL'], [1004, 'PITCH WHL+'], [1005, 'PITCH WHL-'], [1003, 'PEDAL'],
  [11001, 'NOTE'], [11002, 'VEL'], [11003, 'EXP VEL'], [11004, 'REL VEL'],
  [21011, 'EG1'], [21012, 'EG2'], [21013, 'EG3'], [21001, 'LFO1'], [21002, 'LFO2'], [21003, 'LFO3'],
  ...CC(31, 'CC+'), ...CC(41, 'CC+/-'),
  [61001, 'AFTER TOUCH'], [61002, 'POLY AFTER'],
];
const SRC_TYPE = {
  1: { 1: 1, 2: 258, 3: 64, 4: 271, 5: 272 }, // ControllerSource -> CC1, pitch bend, CC64, bend +, bend -
  11: { 1: 266, 2: 267, 3: 268, 4: 269 }, // note number, velocity, exp. velocity, release velocity
  21: { 1: 20007, 2: 20008, 3: 20009, 11: 20000, 12: 20001, 13: 20002 }, // the voice LFOs / EGs
  61: { 1: 259, 2: 260 }, // aftertouch, poly aftertouch
};
// EG / LFO sources on an object of the whole program (the common EG / LFO copies, Program, the track, the effects,
// the algorithm) are the common modulators (PERFORMANCE_MODULATOR_FIRST 1000 + Performance.modulator index: EG1-3
// 1000-1002, LFO1-3 1003-1005); on a voice object the voice's (EG1-3 20000-20002, LFO1-3 20007-20009: the LFO
// selectors). As every factory, user and unit program stores them.
const COMMON = (t) => (t >= 20007 ? t - 20007 + 1003 : t >= 20000 ? t - 20000 + 1000 : t);
const isCommon = (tg) => !!tg && (tg.root !== 'v' || tg.obj.endsWith('|Oscillator|Algorithm'));
/** ModulationSource type of a patch's source (0: off) on target tg ({root, obj}). */
export function sourceType(scope, src, tg) {
  if (!scope || !src) return 0;
  if (scope === 31) return src; // UNIPOLAR_CC1..119
  if (scope === 41) return 127 + src; // BIPOLAR_CC1 = 128
  if (scope === 51) return 14999 + src; // PROGRAM_STEP_SEQ_LANE_FIRST = 15000
  const t = SRC_TYPE[scope]?.[src] ?? 0;
  return isCommon(tg) ? COMMON(t) : t;
}
/** ModulationSource type of CTRL value c on target tg. */
export const ctrlType = (c, tg) => (c ? (isCommon(tg) ? COMMON(CTRL_TYPE[c] ?? 0) : CTRL_TYPE[c] ?? 0) : 0);

// CTRL (Mod Ctrl Src, Control Source List p.85) -> IntensityModulationSource, and the entry's ModulationSource type
export const VP_CTRLS = [[0, 'Off'], [1, 'MOD WHEEL'], [2, 'PITCH WHEEL'], [8, 'PITCH WHL+'], [9, 'PITCH WHL-'], [3, 'PEDAL'], [4, 'NOTE'],
  [5, 'VEL'], [6, 'EXP VEL'], [7, 'REL VEL'], [10, 'AFTER TOUCH'], [301, 'EG1'], [302, 'EG2'], [303, 'EG3'], [200, 'LFO1'], [201, 'LFO2'], [202, 'LFO3']];
export const CTRL_TYPE = { 1: 1, 2: 258, 3: 64, 4: 266, 5: 267, 6: 268, 7: 269, 8: 271, 9: 272, 10: 259, 200: 20007, 201: 20008, 202: 20009, 301: 20000, 302: 20001, 303: 20002 };

// ------------------------------------------------------------------ destinations (manual pp.89-90): value = scope * 1000 + destination
// each: [destination, display, object name(s), root, field(s)]; root v = the voice, p = Program, t = the track, f = Performance
const PROG = [
  [1, 'PITCH', `${VO}Pitch|Tune`, 'v', 'pitch.tune_cents'],
  [2, 'OCT', `${VO}Pitch|Octave`, 'v', 'pitch.transpose_octaves'],
  [3, 'TRANS', `${VO}Pitch|Transpose`, 'v', 'pitch.transpose_semitones'],
  [11, 'LEVEL', `${VO}Amp|Level`, 'v', 'amp.level_percent'],
  [21, 'PAN', `${VO}Output|Pan`, 'v', 'common.pan_output.pan.pan_signed_percent'],
  [31, 'ATK TIME', `${PR}Macro Modifiers|Attack`, 'p', 'macro_modifiers.eg_attack_time_signed_percent'],
  [32, 'DECAY TIME', `${PR}Macro Modifiers|Decay`, 'p', 'macro_modifiers.eg_decay_time_signed_percent'],
  [33, 'REL TIME', `${PR}Macro Modifiers|Release`, 'p', 'macro_modifiers.eg_release_time_signed_percent'],
  [34, 'SUS LEVEL', `${PR}Macro Modifiers|Sustain`, 'p', 'macro_modifiers.eg_sustain_level_signed_percent'],
  [101, 'TEMPO', `${CP}Tempo`, 'f', 'tempo'],
  [201, 'ALGO', `${VO}Oscillator|Algorithm`, 'v', 'osc.algorithm_selector'],
  [202, 'ALGO FB', `${VO}Oscillator|Algorithm FB`, 'v', 'osc.feedback_level_percent'],
  [42, 'GLIDE TIME', `${VO}Pitch|Portamento Time`, 'v', 'pitch.portamento.time_secs'],
  [43, 'UNISON VOICES', `${PR}Voice Assign|Unison Voices`, 'p', 'voice_assignment_settings.num_unison_voices'],
  [44, 'UNISON DETUNE', `${PR}Voice Assign|Unison Detune`, 'p', 'voice_assignment_settings.unison_detune_cents'],
  [45, 'UNISON SPREAD', `${PR}Voice Assign|Unison Stereo Spread`, 'p', 'voice_assignment_settings.unison_stereo_spread_unsigned_percent'],
];
const OPS = [
  [1, 'PITCH', 'pitch|Pitch|Tune', 'ope6pitch.pitch.tune_cents'], [2, 'COARSE RATIO', 'pitch|Coarse Ratio', 'ope6pitch.coarse_ratio'],
  [3, 'OCT', 'pitch|Pitch|Octave', 'ope6pitch.pitch.transpose_octaves'], [4, 'TRANS', 'pitch|Pitch|Transpose', 'ope6pitch.pitch.transpose_semitones'],
  [11, 'LEVEL', 'Output Level', 'output_level_percent'],
  [21, 'ATK TIME', 'ADSR|Attack Time', 'adsr.attack_time_secs'], [22, 'DECAY TIME', 'ADSR|Decay Time', 'adsr.decay_time_secs'],
  [23, 'REL TIME', 'ADSR|Release Time', 'adsr.release_time_secs'], [24, 'SUS LEVEL', 'ADSR|Sustain Level', 'adsr.sustain_level_percent'],
  [31, 'FM FB', 'FM|Feedback', 'fmoperator.feedback_percent'], [32, 'FM WIDTH', 'FM|Wave Width', 'fmoperator.pwm_duty_percent'],
  [41, 'RING DEPTH', 'RING MODULATOR|Ring Depth', 'ringmodulator.mix_percent'], [42, 'RING SHAPE', 'RING MODULATOR|Shape', 'ringmodulator.shape_percent'],
  [51, 'FOLDER GAIN', 'Wave Folder|Gain', 'wavefolder.gain_percent'], [53, 'FOLDER BIAS', 'Wave Folder|Bias', 'wavefolder.bias_percent'],
  [54, 'FOLDER OSC MIX', 'Wave Folder|OSC Mix Level', 'wavefolder.osc_mix'],
  [61, 'FILTER CUTOFF', 'Filter Operator|Cutoff', 'filteroperator.noteoffset_percent'], [62, 'FILTER RESO', 'Filter Operator|Resonance', 'filteroperator.resonance_percent'],
  [63, 'FILTER OSC MIX', 'Filter Operator|OSC Mix Level', 'filteroperator.osclevel_percent'],
  [81, 'EFFECT OSCMIX', 'Effect Operator|OSC Mix Level', 'effect_operator.osc_mix'],
  [91, 'P.EQ FREQ', 'Effect Operator|Peaking EQ|Frequency', 'effect_operator.peakingEQ.freq'], [92, 'P.EQ GAIN', 'Effect Operator|Peaking EQ|Gain', 'effect_operator.peakingEQ.gain'],
  [101, 'S.EQ LOW', 'Effect Operator|Shelving EQ|Low Gain', 'effect_operator.shelvingEQ.lowgain'], [102, 'S.EQ HIGH', 'Effect Operator|Shelving EQ|High Gain', 'effect_operator.shelvingEQ.highgain'],
  [111, 'PHASER FREQ', 'Effect Operator|Phaser|Frequency', 'effect_operator.phaser.noteoffset_percent'], [112, 'PHASER FB', 'Effect Operator|Phaser|Feedback', 'effect_operator.phaser.feedback'],
  [121, 'S.DLY TIME', 'Effect Operator|Short Delay|Time', 'effect_operator.shortDelay.time'], [122, 'S.DLY FB', 'Effect Operator|Short Delay|Feedback', 'effect_operator.shortDelay.feedback'],
  [131, 'COMB FREQ', 'Effect Operator|Comb Filter|Frequency', 'effect_operator.combFilter.noteoffset_percent'], [132, 'COMB FB', 'Effect Operator|Comb Filter|Feedback', 'effect_operator.combFilter.feedback'],
  [141, 'DIST AMT', 'Effect Operator|Distortion|Distortion', 'effect_operator.distortion.distortion'], [142, 'DIST LOW', 'Effect Operator|Distortion|Low Gain', 'effect_operator.distortion.lowgain'],
  [151, 'DRIVE AMT', 'Effect Operator|Drive|Drive', 'effect_operator.drive.drive'], [152, 'DRIVE LOW', 'Effect Operator|Drive|Low Gain', 'effect_operator.drive.lowgain'],
  [161, 'DEC FREQ', 'Effect Operator|Decimator|Frequency', 'effect_operator.decimator.freq'], [162, 'DEC BIT', 'Effect Operator|Decimator|Bit', 'effect_operator.decimator.mix'],
  [172, 'WS DAMP', 'Effect Operator|Waveshaper|High Damp', 'effect_operator.waveshaper.highdamp'],
  [181, 'PUNCH AMT', 'Effect Operator|Punch|Punch', 'effect_operator.punch.punch'], [182, 'PUNCH HIGH', 'Effect Operator|Punch|High Gain', 'effect_operator.punch.highgain'],
];
const EGS = [[1, 'ATK TIME', 'Attack Time', 'attack_time_secs'], [2, 'DECAY TIME', 'Decay Time', 'decay_time_secs'], [3, 'REL TIME', 'Release Time', 'release_time_secs'],
  [5, 'SUS LEVEL', 'Sustain Level', 'sustain_level_percent']];
const LFOS = [[5, 'WAVE', 'Waveform', 'waveform'], [2, 'SPEED', 'Speed Adjust', 'speed_adjust_percent'], [6, 'PHASE', 'Start Phase', 'start_phase_degrees'], [7, 'FADE', 'Fade', 'fade_secs']];
const FILTERS = [[1, 'CUTOFF', 'Frequency', 'frequency_semitones'], [2, 'RESO', 'Resonance', 'resonance_percent']];
const ARPS = [[1, 'RESO', 'Resolution', 'tempo_resolution'], [2, 'GATE', 'Gate', 'gate_percent'], [3, 'OCT', 'Octave', 'octave']];
// the effects' knob objects (the OS's effect table): the object each knob edits, a list for knobs that edit two
// (Delay FDBK: both channels, as the factory programs' paths show); null = a link knob (its program macro)
const FX_OBJ = {
  1: ['Wet/Dry', 'Depth', 'LFO|Frequency', null], 34: ['Wet/Dry', 'Depth', 'Rate', 'Voices'],
  2: ['Wet/Dry', 'Depth', 'LFO|Frequency', null], 45: ['Wet/Dry', 'Depth', 'LFO|Base Note', null],
  3: ['Tremolo Depth', 'LFO|Waveform', 'LFO|Frequency', null], 46: ['Tremolo Depth', 'LFO|Waveform', 'LFO|Base Note', null],
  6: ['Wet/Dry', 'Depth', 'LFO|Frequency', 'Feedback'], 48: ['Wet/Dry', 'Depth', 'LFO|Base Note', 'Feedback'],
  9: ['Rotary|Horn/Rotor Balance', 'Rotary|Speed Switch', null, 'Rotary|Speaker Simulation Type'],
  7: ['Wet/Dry', 'Envelope Sens', 'Envelope Shape', 'Resonance'], 10: ['Wet/Dry', 'Emphasis Frequency', 'Blend'],
  11: ['Wet/Dry', 'Depth', null, null], 12: ['Filter Frequency', 'Filter Resonance', 'LFO Depth', 'LFO|Frequency'],
  16: ['Band 1|Gain', 'Band 4|Gain', 'Band 2|Gain', 'Band 2|Frequency'],
  35: ['Drive', 'Level', 'Peaking Freq', 'Peaking Gain'], 37: ['Drive', 'Amp Type', 'Tone Treble', 'Volume'],
  17: ['Wet/Dry', 'Sampling Freq', 'Resolution', 'High Damping'], 18: ['Wet/Dry', 'Duration', 'Sample Cycle LFO|Base Note', 'Reset Trigger Source'],
  19: ['Threshold', 'Out Ceiling', 'Release'], 20: ['Wet/Dry', 'Sensitivity', 'Attack', 'Output Level'],
  23: ['Wet/Dry', ['Left Channel|Feedback', 'Right Channel|Feedback'], 'Left Channel|Delay Time', 'Right Channel|Delay Time'],
  24: ['Wet/Dry', ['Left Channel|Feedback', 'Right Channel|Feedback'], 'Left Channel|Base Note', 'Right Channel|Base Note'],
  27: ['Wet/Dry', 'Auto Pan Depth', 'Delay Time L', 'LFO|Frequency'], 28: ['Wet/Dry', 'Auto Pan Depth', 'Base Note L', 'LFO|Base Note'],
  29: ['Wet/Dry', 'Feedback', 'Tap1 Delay Time', null], 49: ['Wet/Dry', 'Feedback', 'Tap1 Base Note', null],
  30: ['Wet/Dry', 'Type', 'ER Time', 'High EQ Gain'], 32: ['Wet/Dry', 'Type', 'Late Reverberation|Reverb Time', 'Late Reverberation|Filter Params|Post LPF Cutoff'],
  33: ['Wet/Dry', 'Type', 'Time', 'Tone'], 39: ['Wet/Dry', 'Spring Delay Time', 'Reverb Time', 'Spring Decay'],
};

const filterMember = (m) => Object.keys(m.voice?.filter ?? {}).find((k) => k[0] !== '$' && k !== 'enable' && typeof m.voice.filter[k] === 'object' && m.voice.filter[k]?.common !== undefined) ?? null;

/** The objects a destination modulates: [{obj, root, path}] (root x0-x2: FX1-3's data), or null when unknown. */
export function targetsOf(m, scope, dest) {
  const row = (list) => list.find((r) => r[0] === dest);
  if (scope === 101) { const r = row(PROG); return r ? [{ obj: r[2], root: r[3], path: r[4] }] : null; }
  if (scope >= 1 && scope <= 6) { const r = row(OPS); return r ? [{ obj: `${VO}Oscillator|OPE${scope}|${r[2]}`, root: 'v', path: `osc.operatorProto.${scope - 1}.${r[3]}` }] : null; }
  if (scope >= 21 && scope <= 23) {
    const r = row(EGS); const i = scope - 21;
    return r ? [{ obj: `${CP}Modulators|${i}|Object|${r[2]}`, root: 'f', path: `modulator.${i}.adsr_unipolar.${r[3]}` },
      { obj: `${VO}Modulators|${i}|Object|${r[2]}`, root: 'v', path: `common.voice_modulator.${i}.adsr_unipolar.${r[3]}` }] : null;
  }
  if (scope >= 11 && scope <= 13) {
    const r = row(LFOS); const i = scope - 8;
    return r ? [{ obj: `${CP}Modulators|${i}|Object|${r[2]}`, root: 'f', path: `modulator.${i}.lfo.${r[3]}` },
      { obj: `${VO}Modulators|${i}|Object|${r[2]}`, root: 'v', path: `common.voice_modulator.${i}.lfo.${r[3]}` }] : null;
  }
  if (scope === 31) {
    const r = row(FILTERS); const f = filterMember(m);
    return r && f ? [{ obj: `${VO}Filter|Object|${r[2]}`, root: 'v', path: `filter.${f}.common.${r[3]}` }] : null;
  }
  if (scope >= 41 && scope <= 43) {
    const k = scope - 41;
    const spec = FX_BY_TYPE.get(fxType(m, k));
    const kn = spec?.knobs[dest];
    const names = FX_OBJ[spec?.t]?.[dest];
    if (!kn) return null;
    if (kn[2] === 'macro') return [{ obj: `${PR}Macro Modifiers|Assignable|${4 * k + dest}|Value`, root: 'p', path: `macro_modifiers.assignable.${4 * k + dest}.value_signed_percent` }];
    if (!names || typeof kn[3] !== 'string') return null;
    const paths = [kn[3], ...(kn[4]?.also || [])];
    return [names].flat().map((n, i) => ({ obj: `${PR}Effect Rack|Insert Effects|${k}|Object|${n}`, root: `x${k}`, path: paths[i] ?? paths[0] }));
  }
  if (scope === 51) { const r = row(ARPS); return r ? [{ obj: `${CP}Tracks|0|Object|Arpeggiator|Object|${r[2]}`, root: 't', path: `arpeggiator.arpeggiator_standard.${r[3]}` }] : null; }
  if (scope === 80 && dest === 1) return [{ obj: `${PR}Sequencer|Object|Swing`, root: 'p', path: 'sequencer.sequencer_standard.swing' }];
  return null;
}

/** The destination list the unit offers, for this program's effect types: [[value, text]] (without m: FX knobs by number). */
export function destOptions(m) {
  const out = [[0, 'Off']];
  for (const r of PROG) out.push([101000 + r[0], `PROG ${r[1]}`]);
  for (let n = 1; n <= 6; n++) for (const r of OPS) out.push([n * 1000 + r[0], `OP${n} ${r[1]}`]);
  for (let i = 0; i < 3; i++) for (const r of EGS) out.push([(21 + i) * 1000 + r[0], `EG${i + 1} ${r[1]}`]);
  for (let i = 0; i < 3; i++) for (const r of LFOS) out.push([(11 + i) * 1000 + r[0], `LFO${i + 1} ${r[1]}`]);
  for (const r of FILTERS) out.push([31000 + r[0], `FILTER ${r[1]}`]);
  for (let k = 0; k < 3; k++) {
    if (!m) { for (let j = 0; j < 4; j++) out.push([(41 + k) * 1000 + j, `FX${k + 1} ${j + 1}`]); continue; }
    const spec = FX_BY_TYPE.get(fxType(m, k));
    (spec?.knobs || []).forEach((kn, j) => { if (targetsOf(m, 41 + k, j)) out.push([(41 + k) * 1000 + j, `FX${k + 1} ${kn[0]}`]); });
  }
  for (const r of ARPS) out.push([51000 + r[0], `ARP ${r[1]}`]);
  out.push([80001, 'SEQ SWING']);
  return out;
}

// ------------------------------------------------------------------ slots
const ROOTS = { v: (m) => m.voice, p: (m) => m.prog, t: (m) => m.track, f: (m) => m.perf };
const rootOf = (m, r) => (r[0] === 'x' ? fxMessage(m, +r[1]) : ROOTS[r](m));

/** Virtual patch n (0-11) of the program, or null. */
export const vpOf = (m, n) => panelState(m)?.virtual_patch?.[n] ?? null;
export const vpSource = (v) => (v?.source_scope && v.source ? v.source_scope * 1000 + v.source : 0);
export const vpDest = (v) => (v?.destination_scope ? v.destination_scope * 1000 + (v.destination ?? 0) : 0);

/** The Modulation entries a patch owns: [{e, root}] (empty when its paths cannot be followed). */
export function entriesOf(m, v) {
  if (!v?.destination_scope) return [];
  const t = targetsOf(m, v.destination_scope, v.destination ?? 0) || [];
  const out = [];
  for (const p of v.modulation_object_path || []) {
    const mm = /^(.*)\|(\d+)$/.exec(p);
    const tg = mm && t.find((x) => x.obj === mm[1]);
    if (!tg) continue;
    const r = rootOf(m, tg.root);
    const e = r && PB.getPath(r, tg.path)?.modulation_list?.modulation?.[+mm[2]];
    if (e) out.push({ e, root: tg.root, tg });
  }
  return out;
}

/** Store what changed: the effects' data and the panel state (the caller commits the program). */
function store(m, roots) {
  for (const r of roots) if (r[0] === 'x') storeFx(m, +r[1]);
  storePanelState(m);
}

/** Set a patch's source (value from VP_SOURCES). Returns the roots changed. */
export function setSource(m, v, value) {
  const scope = Math.floor(value / 1000); const src = value % 1000;
  if (value) { v.source_scope = scope; v.source = src; } else { delete v.source_scope; delete v.source; }
  const ents = entriesOf(m, v);
  for (const { e, tg } of ents) { const type = sourceType(scope, src, tg); e.source = PB.create('ModulationSource', type ? { type } : {}); }
  const roots = ents.map((x) => x.root);
  store(m, roots);
  return roots;
}

/** Set CTRL (an IntensityModulationSource). */
export function setCtrl(m, v, value) {
  if (value) v.intensity_modulation_source = value; else delete v.intensity_modulation_source;
  const ents = entriesOf(m, v);
  for (const { e, tg } of ents) e.intensity_mod_source = PB.create('ModulationSource', value ? { type: ctrlType(value, tg) } : {});
  const roots = ents.map((x) => x.root);
  store(m, roots);
  return roots;
}

/** Set INT (stored units of the destination) on every entry of the patch. */
export function setIntensity(m, v, x) {
  const ents = entriesOf(m, v);
  if (!ents.length) throw new Error('Select a destination first.');
  for (const { e } of ents) e.intensity = PB.create('Value', { float_value: x });
  const roots = ents.map((y) => y.root);
  store(m, roots);
  return roots;
}

/**
 * Point a patch at another destination: its old entries lose their source (kept, so other patches' indices stay),
 * a new entry is added to each object of the new destination with the patch's source, CTRL and intensity 0.
 */
export function setDest(m, v, value) {
  const roots = [];
  for (const { e, root } of entriesOf(m, v)) { e.source = PB.create('ModulationSource'); roots.push(root); }
  v.modulation_object_path = [];
  if (!value) {
    delete v.destination_scope; delete v.destination;
    store(m, roots);
    return roots;
  }
  const scope = Math.floor(value / 1000); const dest = value % 1000;
  const t = targetsOf(m, scope, dest);
  if (!t) throw new Error('This destination cannot be set here.');
  v.destination_scope = scope;
  if (dest) v.destination = dest; else delete v.destination;
  const ctrl = v.intensity_modulation_source ?? 0;
  for (const tg of t) {
    const type = sourceType(v.source_scope ?? 0, v.source ?? 0, tg);
    const r = rootOf(m, tg.root);
    if (!r) throw new Error('This program has nothing to modulate there.');
    let p = PB.getPath(r, tg.path);
    if (!p) { PB.setPath(r, `${tg.path}.value`, 0); p = PB.getPath(r, tg.path); }
    p.modulation_list ||= PB.create('ModulationList');
    p.modulation_list.modulation ||= [];
    p.modulation_list.modulation.push(PB.create('Modulation', {
      source: PB.create('ModulationSource', type ? { type } : {}),
      intensity: PB.create('Value', { float_value: 0 }),
      intensity_mod_source: PB.create('ModulationSource', ctrl ? { type: ctrlType(ctrl, tg) } : {}),
    }));
    v.modulation_object_path.push(`${tg.obj}|${p.modulation_list.modulation.length - 1}`);
    roots.push(tg.root);
  }
  store(m, roots);
  return roots;
}

/** Before FX k changes type: patches to it lose their entries' sources (setFxType then clears the slots). */
export function releaseFx(m, k) {
  const ps = panelState(m);
  for (const v of ps?.virtual_patch || []) {
    if (v.destination_scope !== 41 + k) continue;
    for (const { e, root } of entriesOf(m, v)) { e.source = PB.create('ModulationSource'); if (root[0] === 'x') storeFx(m, +root[1]); }
  }
}

// ------------------------------------------------------------------ INT: stored in the destination's own units
// (cents, %, seconds, Hz, steps); an integer destination (octave, ratio, algorithm, list) keeps it as an int_value
function fieldType(m, tg) {
  let type = { v: 'Operator6Model', p: 'Program', t: 'InstrumentTrack', f: 'Performance' }[tg.root] ?? fxMessage(m, +tg.root[1])?.$t;
  if (tg.root === 't') type = m.track?.$t ?? type;
  let f = null;
  for (const seg of tg.path.split('.')) {
    if (/^\d+$/.test(seg)) continue;
    try { f = PB.table(type).byName.get(seg); } catch { return null; }
    if (!f) return null;
    type = f.ref;
  }
  return f?.ref ?? null;
}
/** How INT is shown and stored for a patch's destination: {int, step, min, max, format}. */
export function intScale(m, v) {
  const t = v?.destination_scope ? targetsOf(m, v.destination_scope, v.destination ?? 0) : null;
  const tg = t?.[0];
  if (!tg) return { int: false, step: 1, min: 0, max: 0, format: () => '---' };
  const sgn = (x, s) => (x > 0 ? `+${s}` : s);
  if (fieldType(m, tg) === 'IntParameter') return { int: true, step: 1, min: -1000, max: 1000, format: (x) => sgn(x, String(x)) };
  if (/cents$/.test(tg.path) && /tune/.test(tg.path)) return { int: false, step: 1, min: -14400, max: 14400, format: (x) => `${sgn(x, (x / 100).toFixed(2))} semi` };
  if (/(secs|sec|time)$/.test(tg.path)) return { int: false, step: 0.0001, min: -200000000, max: 200000000, format: (x) => sgn(x, Number((x * 0.0001).toPrecision(5)).toString()) };
  return { int: false, step: 0.01, min: -10000000, max: 10000000, format: (x) => sgn(x, Number((x * 0.01).toFixed(2)).toString()) };
}
export function intensityOf(m, v) {
  const e = entriesOf(m, v)[0]?.e;
  return e ? (e.intensity?.int_value ?? e.intensity?.float_value ?? 0) : 0;
}

const DEST_SCOPES = { 101: 'PROG', 31: 'FILTER', 51: 'ARP', 53: 'VOICE', 80: 'SEQ', 201: 'CC' };
const scopeText = (s) => DEST_SCOPES[s] ?? (s <= 6 ? `OP${s}` : s <= 13 ? `LFO${s - 10}` : s <= 23 ? `EG${s - 20}` : s <= 43 ? `FX${s - 40}` : s <= 76 ? `ALG R${s - 70}` : String(s));
const withCurrent = (opts, cur, text) => (opts.some(([x]) => x === cur) ? opts : [...opts, [cur, text]]);

const ALL_DESTS = destOptions(null);

/**
 * The V.PATCH page: 12 slots of Source, INT, CTRL, Destination. deps: {model(d), commit(d, m, voiceChanged)}.
 */
export function vpParams({ model, commit }) {
  const out = [];
  const slot = (d, n) => {
    const m = model(d);
    const v = vpOf(m, n);
    if (!v) throw new Error('This program has no virtual patch data.');
    return { m, v };
  };
  const done = (d, m, roots) => commit(d, m, roots.includes('v'));
  for (let n = 0; n < 12; n++) {
    const g = `V.PATCH ${n + 1}`;
    const base = { group: g, section: 'vpatch' };
    out.push({
      ...base, key: `vp${n + 1}src`, label: 'Source', min: 0, max: 61002, options: VP_SOURCES,
      help: 'The modulation source (Virtual Patch Source List).',
      dynamic: (d) => { const s = vpSource(vpOf(model(d), n)); return { options: withCurrent(VP_SOURCES, s, `SEQ LANE ${s % 1000}`) }; },
      get: (d) => vpSource(vpOf(model(d), n)),
      set: (d, x) => { const { m, v } = slot(d, n); done(d, m, setSource(m, v, x)); },
    });
    out.push({
      ...base, key: `vp${n + 1}int`, label: 'INT', min: -200000000, max: 200000000,
      help: 'Mod Int, in the destination\'s own units (semitones for pitch, % for levels, seconds for times, steps for lists).',
      dynamic: (d) => { const m = model(d); const v = vpOf(m, n); const s = intScale(m, v); return { min: s.min, max: s.max, format: s.format, readOnly: !entriesOf(m, v).length }; },
      get: (d) => { const m = model(d); const v = vpOf(m, n); const s = intScale(m, v); return Math.round(intensityOf(m, v) / s.step); },
      format: (x) => String(x),
      set: (d, x) => {
        const { m, v } = slot(d, n);
        const s = intScale(m, v);
        const ents = entriesOf(m, v);
        if (!ents.length) throw new Error('Select a destination first.');
        for (const { e } of ents) e.intensity = PB.create('Value', s.int ? { int_value: Math.round(x) } : { float_value: Number((x * s.step).toPrecision(7)) });
        const roots = ents.map((y) => y.root);
        store(m, roots);
        done(d, m, roots);
      },
    });
    out.push({
      ...base, key: `vp${n + 1}ctrl`, label: 'CTRL', min: 0, max: 303, options: VP_CTRLS,
      help: 'Scales INT (Control Source List).',
      get: (d) => vpOf(model(d), n)?.intensity_modulation_source ?? 0,
      set: (d, x) => { const { m, v } = slot(d, n); done(d, m, setCtrl(m, v, x)); },
    });
    out.push({
      ...base, key: `vp${n + 1}dest`, label: 'Destination', min: 0, max: 201999, options: ALL_DESTS,
      help: 'What the patch changes (Virtual Patch Destination List). A new destination starts at INT 0.',
      dynamic: (d) => {
        const m = model(d); const v = vpOf(m, n); const cur = vpDest(v);
        return { options: withCurrent(destOptions(m), cur, `${scopeText(v?.destination_scope)} ${v?.destination ?? 0}`) };
      },
      get: (d) => vpDest(vpOf(model(d), n)),
      set: (d, x) => { const { m, v } = slot(d, n); if (vpDest(v) === x) return; done(d, m, setDest(m, v, x)); },
    });
  }
  return out;
}
