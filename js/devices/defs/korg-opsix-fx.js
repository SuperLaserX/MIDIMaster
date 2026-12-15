// Korg opsix master effects (FX1-3, manual p.61 and the Effect Parameter List pp.91-94), edited in program files.
//
// Where they live: Program.effect_rack.effect[slot] is an Effect {name "Effect n", type_uuid "Korg" 00000000
// 00080000 <class> 000000, data}; data is the bytes of one of the Effects/*.proto messages (the class byte says
// which). The class does not tell the opsix's own type (Delay and Delay (BPM) share one, so do Exciter and
// Enhancer): the type the unit shows is Performance.panel_state (Operator6.PerformancePanelState).effect_type[slot].
//
// The four knobs of each type: the OS's own effect table (Operator6 3.1.2, the function at 0x5a0700: type, class,
// knob names, the object each knob edits) and the manual's list (texts, ranges). The table's object names were
// tied to protobuf fields by name and by the values the factory programs store (tools/korg/opsix_fx_init.mjs
// prints them). A knob that edits no field of its own (Chorus PHASE, Phaser RESO, Rotary SPEED, Enhancer DELAY /
// SPREAD, Tape Echo DAMP) is a program macro: its value is macro_modifiers.assignable[4 * slot + knob], and the
// effect's fields carry a modulation from that macro (source 600 + 4 * slot + knob).
// The UI order of the 30 types: an int array of the OS (file offset 0xd3d190) and of opsix native (0xe6b6e0).

import * as PB from './korg-opsix-pb.js';
import { FX_INIT } from './korg-opsix-fx-init.js';

// LFO speed fields of the effects' own LFOs
const L_ST = 'effect_stereo_lfo.lfo_mono_params.lfo_base_params.lfo_speed_params';
const L_STEP = 'effect_own_step_lfo.lfo_stereo_params.lfo_mono_params.lfo_base_params.lfo_speed_params';
const L_OWN = 'effect_own_lfo.lfo_mono_params.lfo_base_params.lfo_speed_params';

// NoteLength (Storage/NoteLength.proto) in the order the unit steps through them (by length; opsix native's list)
export const NOTE_LENGTHS = [[19, '1/48'], [25, '3/128'], [9, '1/32'], [8, '1/24'], [21, '3/64'], [7, '1/16'], [6, '1/12'], [10, '3/32'],
  [5, '1/8'], [4, '1/6'], [11, '3/16'], [3, '1/4'], [2, '1/3'], [13, '3/8'], [1, '1/2'], [15, '2/3'], [14, '3/4'], [0, '1/1'], [23, '4/3'],
  [16, '3/2'], [17, '2/1'], [24, '8/3'], [22, '3/1'], [18, '4/1']];

// knob: [display, full name, kind, path in the effect's message | macro range, options]
const MIX = ['MIX', 'Dry:Wet Mix', 'mix', 'common.wet_dry_signed_percent'];
const LEVEL = (full) => ['LEVEL', full, 'mix', 'common.wet_dry_signed_percent'];
const DEPTH = ['DEPTH', 'Depth', 'pct', 'depth_percent'];
const SPEED = (lfo) => ['SPEED', 'Speed', 'hz', `${lfo}.lfo_speed_hz`];
const SPEED_BPM = (lfo) => ['SPEED', 'Speed', 'note', `${lfo}.lfo_base_note`];
// Auto Pan TYPE -> the effects' LFO waveform (Effects LFO Waveform enum: TRI 0, SIN 1, SQUARE 5, VINTAGE 6, UP 7, DOWN 8)
const PAN_WAVES = [[0, 'Triangle'], [1, 'Sine'], [6, 'Vintage'], [7, 'Up'], [8, 'Down'], [5, 'Square']];
const SPEAKERS = ['Natural', 'Natural + Direct', 'Resonant', 'Resonant + Direct', 'Bright', 'Bright + Direct', 'Original CX-3'].map((t, i) => [i, t]);
const AMPS = ['VOX AC15', 'VOX AC15TB', 'VOX AC30', 'VOX AC30TB', 'UK Blues', 'UK 70\'S', 'UK 80\'S', 'UK 90\'S', 'UK Modern', 'US Modern', 'US HiGain',
  'Boutique OD', 'Boutique CL', 'Black 2x12', 'Tweed 1x12', 'Tweed 4x10'].map((t, i) => [i, t]);
// Grain Shifter RETRIG -> a modulation source type (ModulationSource.Type). Note On, Velocity, LFO 1 and LFO 2 are
// the values the factory programs store; Mod Whl (CC1), Damper (CC64) and LFO 3 follow the same numbering (inferred)
const RETRIG = [[0, 'Off'], [1, 'Mod Whl'], [64, 'Damper'], [263, 'Note On'], [267, 'Velocity'], [1003, 'LFO 1'], [1004, 'LFO 2'], [1005, 'LFO 3']];
// Reverb TYPE: the OS's list (file offset 0xd4eb30) -> Op6IverbSparkEffect.IverbType
const REVERBS = [[0, 'Hall'], [6, 'Large Hall'], [8, 'Smooth Hall'], [5, 'Chamber'], [7, 'Plate'], [1, 'Room'], [10, 'Wet Room'], [9, 'Space']];

/** The 30 types in the unit's order: t = Operator6.EffectType, id = the class byte of type_uuid, msg = data's message. */
export const FX_TYPES = [
  { t: 1, name: 'Chorus', short: 'CHO', id: 0x0d, msg: 'ChorusEffect',
    knobs: [MIX, DEPTH, SPEED(L_ST), ['PHASE', 'LFO Phase', 'macro', [0, 100], null, 'Shifts the right LFO up to 180 degrees.']] },
  { t: 34, name: 'Unison Ensemble', short: 'U.ENS', id: 0x5a, msg: 'UnisonEnsembleEffect',
    knobs: [MIX, DEPTH, ['RATE', 'Rate', 'unknown'], ['VOICE', 'Voices', 'int', 'num_voices', { min: 2, max: 8 }]] },
  { t: 2, name: 'Phaser', short: 'PHA', id: 0x37, msg: 'PhaserEffect', sync: `${L_STEP}.lfo_sync`,
    knobs: [MIX, DEPTH, SPEED(L_STEP), ['RESO', 'Resonance', 'macro', [0, 100]]] },
  { t: 45, name: 'Phaser (BPM)', short: 'PHA', id: 0x37, msg: 'PhaserEffect', bpm: `${L_STEP}.lfo_sync`,
    knobs: [MIX, DEPTH, SPEED_BPM(L_STEP), ['RESO', 'Resonance', 'macro', [0, 100]]] },
  { t: 3, name: 'Auto Pan', short: 'PAN', id: 0x4d, msg: 'TremoloEffect', sync: `${L_OWN}.lfo_sync`,
    knobs: [DEPTH, ['TYPE', 'Waveform Type', 'list', 'effect_own_lfo.lfo_mono_params.lfo_waveform', PAN_WAVES], SPEED(L_OWN), ['PHASE', 'LFO Phase', 'macro', [0, 100]]] },
  { t: 46, name: 'Auto Pan (BPM)', short: 'PAN', id: 0x4d, msg: 'TremoloEffect', bpm: `${L_OWN}.lfo_sync`,
    knobs: [DEPTH, ['TYPE', 'Waveform Type', 'list', 'effect_own_lfo.lfo_mono_params.lfo_waveform', PAN_WAVES], SPEED_BPM(L_OWN), ['PHASE', 'LFO Phase', 'macro', [0, 100]]] },
  { t: 6, name: 'Flanger', short: 'FLNG', id: 0x1d, msg: 'FlangerEffect', sync: `${L_STEP}.lfo_sync`,
    knobs: [MIX, DEPTH, SPEED(L_STEP), ['FDBK', 'Feedback', 'bip', 'feedback_percent']] },
  { t: 48, name: 'Flanger (BPM)', short: 'FLNG', id: 0x1d, msg: 'FlangerEffect', bpm: `${L_STEP}.lfo_sync`,
    knobs: [MIX, DEPTH, SPEED_BPM(L_STEP), ['FDBK', 'Feedback', 'bip', 'feedback_percent']] },
  { t: 9, name: 'Rotary Speaker', short: 'RTRY', id: 0x42, msg: 'RotarySpeakerEffect',
    knobs: [['BAL', 'Horn/Rotor Balance', 'bal', 'rotary.horn_rotor_balance_percent'], ['SPD SW', 'Speed Switch', 'list', 'rotary.speed_switch', [[0, 'Slow'], [1, 'Fast']]],
      ['SPEED', 'Speed', 'macro', [-100, 100], null, 'Raises or lowers the horn and rotor speeds.'], ['SPKR', 'Speaker Type', 'list', 'rotary.speaker_simulation_type', SPEAKERS]] },
  { t: 7, name: 'Auto Wah', short: 'A.WAH', id: 0x56, msg: 'WahAutoWahEffect',
    knobs: [MIX, ['SENS', 'Envelope Sens', 'pct1', 'envelope_sens_percent'], ['SHAPE', 'Envelope Shape', 'bip', 'envelope_shape_percent'], ['RESO', 'Resonance', 'pct', 'resonance_percent']] },
  { t: 10, name: 'Exciter', short: 'EXC', id: 0x1b, msg: 'ExciterEnhancerEffect',
    knobs: [MIX, ['FREQ', 'Emphasis Frequency', 'freq', 'emphasis_frequency_hz', { min: 3000, max: 24000 }], ['BLEND', 'Blend', 'bip', 'blend_percent']] },
  { t: 11, name: 'Enhancer', short: 'ENH', id: 0x1b, msg: 'ExciterEnhancerEffect',
    knobs: [MIX, DEPTH, ['DELAY', 'Delay', 'macro', [0, 100]], ['SPREAD', 'Spread', 'macro', [0, 100]]] },
  { t: 12, name: 'LFO Filter', short: 'FLTR', id: 0x2f, msg: 'MultiModeFilterEffect',
    knobs: [['CUTOFF', 'Cutoff Frequency', 'pct', 'cutoff'], ['RESO', 'Resonance', 'pct', 'resonance_percent'], ['DEPTH', 'LFO Depth', 'pct', 'lfo_depth_percent'], ['SPEED', 'LFO Speed', 'hz', `${L_STEP}.lfo_speed_hz`]] },
  { t: 16, name: '3-Band EQ', short: '3EQ', id: 0x36, msg: 'ParametricEQEffect',
    knobs: [['1 LOW', 'Band1 Low Gain', 'db', 'band.0.gain_db', { min: -18, max: 18 }], ['3 HIGH', 'Band3 High Gain', 'db', 'band.3.gain_db', { min: -18, max: 18 }],
      ['2 GAIN', 'Band2 Mid Gain', 'db', 'band.1.gain_db', { min: -18, max: 18 }], ['2 FREQ', 'Band2 Mid Frequency', 'freq', 'band.1.frequency_hz', { min: 20, max: 20000 }]] },
  { t: 35, name: 'Distortion', short: 'DIST', id: 0x58, msg: 'DistortionEffect',
    knobs: [['DRIVE', 'Drive', 'pct', 'drive_percent'], ['LEVEL', 'Level', 'db', 'level_db', { min: -84.9, max: 0, inf: true }],
      ['EQFREQ', 'PEQ Frequency', 'freq', 'peaking_freq_hz', { min: 20, max: 20000 }], ['EQGAIN', 'PEQ Gain', 'db', 'peaking_gain_db', { min: -18, max: 18 }]] },
  { t: 37, name: 'Guitar Amp', short: 'G.AMP', id: 0x22, msg: 'GuitarAmpEffect',
    knobs: [['DRIVE', 'Drive', 'pct1', 'drive_percent'], ['TYPE', 'Amp Type', 'list', 'amp_type', AMPS], ['HEQ', 'High EQ', 'pct', 'tone_treble_percent'],
      ['VOLUME', 'Volume', 'db', 'volume_db', { min: -84.9, max: 12, inf: true }]] },
  { t: 17, name: 'Decimator', short: 'DEC', id: 0x10, msg: 'DecimatorEffect',
    knobs: [MIX, ['FREQ', 'Sampling Frequency', 'freq', 'sampling_frequency_hz', { min: 1000, max: 48000 }], ['BIT', 'Bit Resolution', 'num1', 'bit', { min: 4, max: 24 }],
      ['DAMP', 'High Damping', 'pct', 'high_damp_percent']] },
  { t: 18, name: 'Grain Shifter', short: 'GRAIN', id: 0x20, msg: 'GrainShifterEffect',
    knobs: [MIX, ['TIME', 'Time Frame', 'pct', 'duration'], ['SPEED', 'LFO Speed', 'note', 'effect_own_lfo.lfo_speed_params.lfo_base_note'],
      ['RETRIG', 'Retrigger', 'list', 'reset_trigger_source.type', RETRIG, 'Mod Whl, Damper and LFO 3 inferred from the factory programs\' values.']] },
  { t: 19, name: 'Master Limiter', short: 'LIMIT', id: 0x29, msg: 'MasteringLimiterEffect',
    knobs: [['THRE', 'Threshold', 'db', 'threshold_db', { min: -30, max: 0 }], ['CEIL', 'Out Ceiling', 'db', 'out_ceiling_db', { min: -30, max: 0 }],
      ['REL', 'Release', 'ms', 'release_msec', { min: 0.65, max: 1000 }]] },
  { t: 20, name: 'Compressor', short: 'COMP', id: 0x3d, msg: 'RedCompressorEffect',
    knobs: [MIX, ['SENS', 'Sensitivity', 'mix', 'sensitivity'], ['ATTACK', 'Attack', 'mix', 'attack'], ['LEVEL', 'Output Level', 'db', 'output_level_db', { min: -84.9, max: 0, inf: true }]] },
  { t: 23, name: 'Delay', short: 'DLY', id: 0x48, msg: 'StereoCrossDelayEffect', sync: 'sync',
    knobs: [LEVEL('Delay Level'), ['FDBK', 'Feedback', 'pct', 'left_params.feedback_percent', { also: ['right_params.feedback_percent'] }],
      ['DLY L', 'Delay Time L', 'secs', 'left_params.delay_time_sec', { min: 0, max: 2.73 }], ['DLY R', 'Delay Time R', 'secs', 'right_params.delay_time_sec', { min: 0, max: 2.73 }]] },
  { t: 24, name: 'Delay (BPM)', short: 'DLY', id: 0x48, msg: 'StereoCrossDelayEffect', bpm: 'sync',
    knobs: [LEVEL('Delay Level'), ['FDBK', 'Feedback', 'pct', 'left_params.feedback_percent', { also: ['right_params.feedback_percent'] }],
      ['DLY L', 'Delay Time L', 'note', 'left_params.base_note'], ['DLY R', 'Delay Time R', 'note', 'right_params.base_note']] },
  { t: 27, name: 'Autopan Dly', short: 'PDLY', id: 0x06, msg: 'AutoPanDelayEffect', sync: 'sync',
    knobs: [LEVEL('Delay Level'), ['DEPTH', 'Auto Pan Depth', 'pct', 'depth_percent'], ['DLY', 'Delay Time', 'secs', 'left_params.delay_time_sec', { min: 0, max: 1.36 }], SPEED(L_ST)] },
  { t: 28, name: 'Autopan Dly (BPM)', short: 'PDLY', id: 0x06, msg: 'AutoPanDelayEffect', bpm: 'sync',
    knobs: [LEVEL('Delay Level'), ['DEPTH', 'Auto Pan Depth', 'pct', 'depth_percent'], ['DLY', 'Delay Time', 'note', 'left_params.base_note'], SPEED_BPM(L_ST)] },
  { t: 29, name: 'Tape Echo', short: 'TDLY', id: 0x4c, msg: 'TapeEchoEffect', sync: 'tap_1_delay.sync',
    knobs: [LEVEL('Delay Level'), ['FDBK', 'Feedback', 'pct', 'feedback_percent'], ['DLY', 'Delay Time', 'secs', 'tap_1_delay.delay_time_sec', { min: 0, max: 2.7 }],
      ['DAMP', 'Damping', 'macro', [-100, 100], null, 'High and low damping together.']] },
  { t: 49, name: 'Tape Echo (BPM)', short: 'TDLY', id: 0x4c, msg: 'TapeEchoEffect', bpm: 'tap_1_delay.sync',
    knobs: [LEVEL('Delay Level'), ['FDBK', 'Feedback', 'pct', 'feedback_percent'], ['DLY', 'Delay Time', 'note', 'tap_1_delay.base_note'],
      ['DAMP', 'Damping', 'macro', [-100, 100], null, 'High and low damping together.']] },
  { t: 30, name: 'Early Reflection', short: 'REF', id: 0x17, msg: 'EarlyReflectionsEffect',
    knobs: [LEVEL('Reverb Level'), ['TYPE', 'Type', 'list', 'er_type', [[0, 'Sharp'], [1, 'Loose'], [2, 'Modulated'], [3, 'Reverse']]],
      ['TIME', 'Reverb Time', 'secs', 'er_time_seconds', { min: 0.01, max: 1.6 }], ['HEQ', 'High EQ Gain', 'db', 'pre_heq_gain_db', { min: -15, max: 15 }]] },
  { t: 32, name: 'Reverb', short: 'REVERB', id: 0x5f, msg: 'Op6IverbSparkEffect',
    knobs: [LEVEL('Reverb Level'), ['TYPE', 'Type', 'list', 'iverb_type', REVERBS], ['TIME', 'Reverb Time', 'secs', 'late_reverberation.reverb_time_sec', { min: 0.2, max: 10 }],
      ['TONE', 'Tone', 'freq', 'late_reverberation.filters.lpf_cutoff_hz', { min: 500, max: 20000 }]] },
  { t: 33, name: 'Shimmer Reverb', short: 'SHVERB', id: 0x59, msg: 'FeedbackReverbEffect',
    knobs: [LEVEL('Reverb Level'), ['TYPE', 'Type', 'list', 'type', [[0, 'Clear'], [1, 'Riser'], [2, 'Submarine'], [3, 'Horror']]],
      ['TIME', 'Reverb Time', 'pct', 'time'], ['TONE', 'Tone', 'pct', 'tone']] },
  { t: 39, name: 'Spring Reverb', short: 'SPRING', id: 0x5c, msg: 'SpringReverbSparkEffect',
    knobs: [LEVEL('Reverb Level'), ['LENGTH', 'Spring Length', 'pct', 'spring_length_percent'], ['TIME', 'Reverb Time', 'secs', 'reverb_time_sec', { min: 0.049, max: 4 }],
      ['CHIRP', 'Chirp', 'pct', 'feedback_percent']] },
];
export const FX_BY_TYPE = new Map(FX_TYPES.map((x) => [x.t, x]));
export const FX_MESSAGES = Object.fromEntries(FX_TYPES.map((x) => [x.id, x.msg]));

// ------------------------------------------------------------------ reading and writing
const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const MACRO0 = 600; // ModulationSource PROGRAM_MACRO_ASSIGNABLE_FIRST
export const typeUuid = (id) => Uint8Array.from([0x4b, 0x6f, 0x72, 0x67, 0, 0, 0, 0, 0, 0x08, 0, 0, id, 0, 0, 0]);

/** The decoded PerformancePanelState of a model (cached on it), or null. */
export function panelState(m) {
  if (m.ps !== undefined) return m.ps;
  const raw = m.perf?.panel_state?.state_data;
  m.ps = raw?.length ? PB.decode(raw, 'Operator6.PerformancePanelState') : null;
  return m.ps;
}
/** Write the panel state back into the Performance. */
export function storePanelState(m) {
  if (m.ps && m.perf.panel_state) m.perf.panel_state.state_data = PB.encode(m.ps);
}

const effectOf = (m, k) => m.prog?.effect_rack?.effect?.[k] ?? null;
/** The decoded data of FX k (cached on the model), or null. */
export function fxMessage(m, k) {
  m.fx ||= [];
  if (m.fx[k] !== undefined) return m.fx[k];
  const e = effectOf(m, k);
  const msg = e && FX_MESSAGES[e.type_uuid?.[12]];
  m.fx[k] = msg && e.data ? PB.decode(e.data, msg) : null;
  return m.fx[k];
}
/** Write FX k's decoded data back into its Effect. */
export function storeFx(m, k) {
  const e = effectOf(m, k);
  if (e && m.fx?.[k]) e.data = PB.encode(m.fx[k]);
}

/** The opsix effect type of FX k: the panel state's, else told from the class (and the sync / depth values). */
export function fxType(m, k) {
  const t = panelState(m)?.effect_type?.[k];
  if (t && FX_BY_TYPE.has(t)) return t;
  const e = effectOf(m, k);
  const id = e?.type_uuid?.[12];
  const all = FX_TYPES.filter((x) => x.id === id);
  if (all.length < 2) return all[0]?.t ?? 0;
  const msg = fxMessage(m, k);
  const bpm = all.find((x) => x.bpm);
  if (bpm) return PB.getPath(msg, `${bpm.bpm}.value`) ? bpm.t : all.find((x) => !x.bpm).t;
  return (PB.getPath(msg, 'depth_percent.value') ?? 0) > 0 ? 11 : 10; // Enhancer sets Depth 50, Exciter Depth 0
}

function remapMacros(x, from, to) {
  if (!x || typeof x !== 'object' || x instanceof Uint8Array) return;
  if (Array.isArray(x)) { x.forEach((y) => remapMacros(y, from, to)); return; }
  if (x.$t === 'Modulation' && x.source?.type >= from && x.source.type < from + 4) x.source.type += to - from;
  for (const [key, v] of Object.entries(x)) if (key[0] !== '$') remapMacros(v, from, to);
}

/**
 * Give FX k another type: its data starts from the type's template (korg-opsix-fx-init.js: the first factory
 * program that uses the type), keeps the slot's on/off, sets the type's macro knobs; virtual patches and motion
 * lanes that went to the old effect are switched off (their targets are gone). Returns how many were switched off.
 */
export function setFxType(m, k, t) {
  const spec = FX_BY_TYPE.get(t);
  const tpl = FX_INIT[t];
  if (!spec || !tpl) throw new Error('Unknown effect type.');
  const rack = (m.prog.effect_rack ||= PB.create('TrackEffectRack'));
  rack.effect ||= [];
  while (rack.effect.length <= k) rack.effect.push(PB.create('Effect', { name: `Effect ${rack.effect.length + 1}` }));
  const e = rack.effect[k];
  const on = PB.getPath(fxMessage(m, k) ?? {}, 'common.enable.value');
  const msg = PB.decode(b64(tpl.data), spec.msg);
  remapMacros(msg, MACRO0, MACRO0 + 4 * k);
  PB.setPath(msg, 'common.enable.value', on ?? true);
  e.type_uuid = typeUuid(spec.id);
  m.fx ||= [];
  m.fx[k] = msg;
  storeFx(m, k);
  // the macro knobs: type (0-100 or -100..+100) and the template's value
  spec.knobs.forEach((kn, j) => {
    if (kn[2] !== 'macro') return;
    const [type, value] = tpl.macros[j];
    PB.setPath(m.prog, `macro_modifiers.assignable.${4 * k + j}.type.value`, type);
    PB.setPath(m.prog, `macro_modifiers.assignable.${4 * k + j}.value_signed_percent.value`, value);
  });
  let cleared = 0;
  const ps = panelState(m);
  if (ps) {
    ps.effect_type ||= [];
    while (ps.effect_type.length <= k) ps.effect_type.push(0);
    ps.effect_type[k] = t;
    for (const v of [...(ps.virtual_patch || []), ...(ps.motion_sequencer_connections || [])]) {
      if (v.destination_scope !== 41 + k) continue;
      for (const f of ['source_scope', 'source', 'destination_scope', 'destination']) delete v[f];
      v.modulation_object_path = [];
      v.$o = (v.$o || []).filter((n) => ![1, 2, 3, 4, 11].includes(n));
      cleared++;
    }
    storePanelState(m);
  }
  return cleared;
}

/** The knob's value on the editor's integer scale and back (stored units in the message / macro). */
export function knobScale(kn) {
  const [, , kind, path, o] = kn;
  const r = Array.isArray(path) ? path : null;
  switch (kind) {
    case 'mix': case 'pct': case 'bip': case 'int': return { step: 1, min: kind === 'bip' ? -100 : o?.min ?? 0, max: o?.max ?? 100 };
    case 'pct1': return { step: 0.1, min: 0, max: 1000 };
    case 'bal': return { step: 1, min: 0, max: 100 };
    case 'macro': return { step: 0.1, min: r[0] * 10, max: r[1] * 10 };
    case 'num1': return { step: 0.1, min: o.min * 10, max: o.max * 10 };
    case 'db': return { step: 0.1, min: Math.round(o.min * 10) - (o.inf ? 1 : 0), max: Math.round(o.max * 10) };
    case 'freq': return { step: 1, min: o.min, max: o.max };
    case 'ms': return { step: 0.01, min: Math.round(o.min * 100), max: Math.round(o.max * 100) };
    default: return { step: 1, min: 0, max: 100 };
  }
}
