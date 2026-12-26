// Korg multi/poly: the editor's Performance and Program objects: the shared engine (korg-cp-sound.js) with the
// multi/poly's own structure: four layers (tracks 0-3, each a Program with one patch: the MpxModel voice of four
// oscillators, noise and ring modulator, two filters and 15 voice modulators), the Reverb Bus (aux track 4), the Motion
// Sequence, the Vector EG and Kaoss Physics of the modwave; its pages, cards, effect slots and texts.
//
// The objects, labels and value descriptors come from its program (OS 1.1.2), whose own constructors were run in the
// emulator (docs/devices/korg-multipoly.md); what it shares with the modwave is taken from the modwave's templates
// (korg-modwave-types.js). Compared node by node in tests/korg-multipoly.test.js.

import { M, VOICE, LAYERS, PRODUCT } from './korg-multipoly-model.js';
import * as F from './korg-multipoly-files.js';
import { MP_DESC, MP_INT } from './korg-multipoly-params.js';
import { FX_TYPES } from './korg-multipoly-model.js';
import { P } from './korg-modwave-params.js';
import { TYPES } from './korg-modwave-types.js';
import { WAVETABLES as MW_WAVETABLES } from './korg-modwave-init.js';
import { categoryNames } from './korg-multipoly-categories.js';
import { createSound, NAME_LENGTH } from './korg-cp-sound.js';

export { NAME_LENGTH };
export const FAMILY = 'korg-multipoly';

// ------------------------------------------------------------------ the object tree
const range = (n) => Array.from({ length: n }, (_, i) => String(i));
const rowsOf = (type, counts, drop = []) => TYPES[type].filter((r) => !drop.includes(r[0])).map((r) => (counts[r[0]] ? [r[0], r[1], r[2], range(counts[r[0]])] : r));
/** Rows after the one with a label. */
const after = (rows, label, more) => rows.flatMap((r) => (r[0] === label ? [r, ...more] : [r]));
const recode = (rows, codes) => rows.map((r) => (codes[r[0]] ? [r[0], r[1], codes[r[0]], ...r.slice(3)] : r));

const mix = (extra = []) => [
  ['Enable', 'mpx_osc_common.enablement.value', 47], ...extra, ['Level', 'mpx_osc_common.level_percent.value', 66],
  ['Pan', 'mpx_osc_common.pan_percent.value', 61], ['A/B Balance', 'mpx_osc_common.a_b_balance_percent.value', 66],
];
const INVERT = ['Invert', 'mpx_osc_common.invert.value', 45];
const ROTOR = [
  ['Slow Speed', 'slow_speed_hz.value', 5133], ['Fast Speed', 'fast_speed_hz.value', 5133], ['Acceleration', 'acceleration.value', 5135],
  ['Deceleration', 'deceleration.value', 5135], ['Start Acceleration', 'start_acceleration.value', 5135], ['Stop Deceleration', 'stop_deceleration.value', 5135],
  ['Stop At Stop Phase', 'stop_at_stop_phase_enable.value', 45], ['Stop Phase', 'stop_phase_degrees.value', 135],
  ['Mic Distance', 'mic_distance.value', 5137], ['Mic Spread', 'mic_spread_degrees.value', 5139],
];
const EFFECT_COMMON = [['Enable', 'common.enable.value', 47], ['Wet/Dry', 'common.wet_dry_signed_percent.value', 325]];
const FILTER_COMMON = TYPES.MultiModeFilter.filter((r) => /^common\./.test(r[1]));
const VARIATION = [['Master', 'master'], ['Pitch', 'pitch'], ['Oscillator', 'oscillator'], ['Filter', 'filter'], ['Amp', 'amp'], ['Envelope', 'envelope'],
  ['LFO', 'lfo'], ['Portamento', 'portamento'], ['Key Tracking', 'key_tracking']];

const OWN_TYPES = {
  Performance: rowsOf('Performance', { Tracks: 5 }),
  VoiceAssignmentSettings: recode(TYPES.VoiceAssignmentSettings, { 'Max # of Notes': 5295 }), // up to 64; the modwave 32
  // a patch is always this voice: its type is not shown
  VoiceModelPatch: rowsOf('VoiceModelPatch', {}, ['Type']),
  [VOICE]: [
    ...after(TYPES.DwxModel.filter((r) => !['Voice', 'Modulators'].includes(r[0])), 'Damper Control', [['Enable Half-Damper', 'common.enable_half_damper.value', 47]]),
    ['Voice Variation', 'common.voice_variation_settings', '>VoiceVariationSettings'],
    ['Voice', '', `=${VOICE}/Voice`],
    ['Oversampling', 'oversampling', 5033],
  ],
  VoiceVariationSettings: VARIATION.map(([label, f]) => [label, `${f}_percent.value`, f === 'master' ? 5006 : 66]),
  [`${VOICE}/Voice`]: [
    ['Modulators', 'common.voice_modulator', '*Modulator', range(15)],
    ['Pitch', 'pitch', '>Pitch/Mpx'],
    ['Oscillator', 'osc', '>Mpx.MpxOsc'],
    ['Filter Mod', 'filter_mod', '>Mpx.MpxFilterMod'],
    ['Filter Matrix', 'filter', '>FilterMatrix'],
    ['Drive', 'drive', '>Mpx.MpxDrive'],
    ['Amp', 'amp', '>VoiceAmp/Mpx'],
    ['Amp EG', 'amp_eg', '>ADSR/Mpx'],
    ['Output', 'common.pan_output', '>PanOutput'],
    ['Multi-Lane Step Sequencer', 'multi_lane_step_sequencer', '>MultiLaneStepSequencer'],
  ],
  'Pitch/Mpx': [...recode(TYPES.Pitch, { 'Portamento Type': 5217 }), ['Portamento Key Gated', 'portamento.key_gated.value', 45]],
  'Mpx.MpxOsc': [
    ['Sync', 'sync', '>Mpx.MpxOsc.Sync'],
    ['X-Mod', 'xmod', '>Mpx.MpxOsc.XMod'],
    ...range(4).map((i) => [`Osc ${+i + 1}`, `oscillator.${i}`, '>Mpx.MpxOscillator']),
    ['Noise', 'noise', '>Mpx.MpxOsc.Noise'],
    ['Ring Mod', 'ring_mod', '>Mpx.MpxOsc.RingMod'],
    ['Detune', 'detune_cents.value', 5011],
    ['Drift Range', 'drift_range_cents.value', 5013],
    ['Stereo', 'is_stereo.value', 47],
  ],
  'Mpx.MpxOsc.Sync': [['Enable', 'enable.value', 45], ['Routing', 'routing_mode.value', 5008], ['1->2', 'sync_on_1_2.value', 45], ['3->4', 'sync_on_3_4.value', 45]],
  'Mpx.MpxOsc.XMod': [
    ['Enable', 'enable.value', 45], ['Routing', 'routing_mode.value', 5008],
    ['Osc/Noise Balance 1', 'osc_noise_balance_percent_1.value', 5028], ['Amount 1', 'amount_cents_1.value', 5015],
    ['Osc/Noise Balance 2', 'osc_noise_balance_percent_2.value', 5028], ['Amount 2', 'amount_cents_2.value', 5015],
  ],
  'Mpx.MpxOsc.Noise': [...mix(), ['Source', 'source.value', 5009], ['Cutoff', 'lpf_cutoff_hz.value', 5017], ['Saturation', 'saturation_percent.value', 66]],
  'Mpx.MpxOsc.RingMod': [
    ...mix([INVERT]), ['Carrier Osc', 'carrier_osc.value', 5010], ['Mod Osc', 'mod_osc.value', 5010],
    ['Mod Osc/Noise Balance', 'mod_osc_noise_balance_percent.value', 5028],
  ],
  'Mpx.MpxOscillator': [
    ...mix([INVERT]), ['Osc Type', 'osc_type.value', 5019], ['Pitch', 'pitch', '>Pitch/Osc'], ['Classic', 'va_osc', '>Mpx.VAOsc'],
    ['Digital', 'digital_osc', '>Mpx.DigitalOsc'], ['Wave Shaper', 'wave_shaper', '>Mpx.MpxWaveShaper'],
  ],
  'Pitch/Osc': TYPES.Pitch.filter((r) => ['Octave', 'Transpose', 'Tune'].includes(r[0])),
  'Mpx.VAOsc': [
    ['Waveform', 'waveform.value', 5020], ['Morph', 'morph_percent.value', 5031], ['Waveform Blend', 'waveform_blend_percent.value', 72],
    ['Detune', 'detune_cents.value', 5022], ['Second Saw Level', 'second_saw_level_percent.value', 72],
  ],
  'Mpx.DigitalOsc': [
    ['Wave Table', 'wave_table_osc_common.wave_table_a_uuid', 331], ['Wave Table Load Mode', 'wave_table_osc_common.wave_table_a_load_mode', 336],
    ['Position', 'wave_table_osc_common.position_percent.value', 72], ['Position Interpolation Width', 'wave_table_osc_common.position_interpolation_width_percent.value', 66],
    ['Morph Type', 'morph_type.value', 5030], ['Morph Amount', 'morph_amount_percent.value', 5031],
  ],
  'Mpx.MpxWaveShaper': [
    ['Input Osc Type', 'oscillator_type.value', 5024], ['PWM', 'pwm.value', 5031], ['Shape', 'shape.value', 5025], ['AntiDerivative', 'anti_derivative_sw.value', 47],
    ['Gain', 'gain.value', 72], ['Offset', 'offset.value', 70], ['Pre LPF', 'lpf.value', 5026],
  ],
  'Mpx.MpxFilterMod': range(2).map((i) => [i, `filter_mod.${i}`, '>Mpx.MpxFilterMod.FilterMod']),
  'Mpx.MpxFilterMod.FilterMod': [['Source Osc', 'source_osc.value', 5036], ['Osc/Noise Balance', 'osc_noise_balance_percent.value', 5028], ['Amount', 'amount_cents.value', 5037]],
  FilterMatrix: [['Routing', 'routing', 5148], ['Filters', 'filter', '*Filter', range(2)]],
  TPTSVF: [...FILTER_COMMON, ['Crossfade', 'mode_crossfade_percent.value', 72], ['BP', 'mode_bp_switch.value', 45]],
  'Mpx.MpxDrive': [['Drive', 'drive_amount_percent.value', 5034]],
  'VoiceAmp/Mpx': [...TYPES.VoiceAmp, ['Gain Curve', 'gain_curve.value', 5245]],
  // the Amp EG: an analog one with a trigger that has no At Note-On, and no release level
  'ADSR/Mpx': recode(TYPES.ADSR.filter((r) => r[0] !== 'Release Level'), {
    'Attack Time': 101, 'Decay Time': 101, 'Release Time': 101, 'Attack Curve': 109, 'Decay Curve': 109, 'Release Curve': 109, 'Sustain Level': 111,
  }),
  Effect: TYPES.Effect.map((r) => (r[2] === 'S300' ? [r[0], r[1], r[2], [...r[3],
    [r[3].length, 'Vintage Distortion', '4b6f7267000000000008000063000000'], [r[3].length + 1, 'CX-3 Rotary Speaker', '4b6f7267000000000008000042000000']]] : r)),
  VintageDistortionEffect: [
    ...EFFECT_COMMON, ['Input Trim', 'input_trim_percent.value', 66], ['Type', 'type.value', 5004], ['Drive', 'drive.value', 5002], ['Tone', 'tone.value', 5002],
    ['Output Level', 'output_level.value', 5002],
  ],
  RotarySpeakerEffect: [...EFFECT_COMMON, ['Amp', 'amp', '>CX3Amp'], ['Rotary', 'rotary', '>CX3Rotary']],
  CX3Amp: [
    ['Expression Minimum', 'expression_minimum_percent.value', 66], ['Expression', 'expression.value', 511],
    ['Expression Modulation Mode', 'expression_modulation_mode.value', 513], ['Type', 'type.value', 5119], ['Gain', 'gain.value', 5120],
    ['Tone Bass', 'tone_bass_db.value', 5122], ['Tone Middle', 'tone_middle_db.value', 5122], ['Tone Treble', 'tone_treble_db.value', 5122],
    ['Output Level', 'output_level_percent.value', 66],
  ],
  CX3Rotary: [
    ['Horn', 'horn', '>CX3Rotary.Element'], ['Rotor', 'rotor', '>CX3Rotary.Element'],
    ['On/Off', 'enable.value', 45], ['On/Off Modulation Mode', 'enable.switch_modulation_mode', 5314], ['Off Output', 'off_output.value', 5124],
    ['Wet/Dry', 'wet_dry_percent.value', 325], ['Mode Switch', 'mode_switch.value', 5126], ['Mode Modulation Mode', 'mode_switch.switch_modulation_mode', 5314],
    ['Speed Switch', 'speed_switch.value', 5128], ['Speed Modulation Mode', 'speed_switch.switch_modulation_mode', 5314],
    ['Fast Overrides Stop', 'fast_overrides_stop.value', 45], ['Horn/Rotor Balance', 'horn_rotor_balance_percent.value', 5131],
    ['Speaker Simulation On/Off', 'speaker_simulation_enable.value', 47], ['Speaker Simulation Type', 'speaker_simulation_type.value', 5130],
  ],
  'CX3Rotary.Element': ROTOR,
};
// the templates whose own descriptors go before the modwave's rows of the same place
const OWN_ROWS = new Set(['Pitch/Mpx', 'VoiceAmp/Mpx', 'ADSR/Mpx', VOICE]);
// where a value and a place of the multi/poly are in the modwave's rows
const probePath = (path) => path.replace(/^track\.4\.aux_track/, 'track.2.aux_track')
  .replace(/data<MpxModel>\.osc\.oscillator\.\d+\.pitch\./, 'data<DwxModel>.oscillator1.pitch.')
  .replace(/data<MpxModel>\.filter\.filter\.\d+\./, 'data<DwxModel>.filter.')
  .replace('data<MpxModel>', 'data<DwxModel>');
const probePlace = (pl) => pl.replace('Object<MpxModel>', 'Object<DwxModel>').replace('|Voice|Filter Matrix|Filters|#|', '|Voice|Filter|');
// an oscillator's settings of its type only (stored 1 Classic, 2 Digital, 3 Waveshaper)
const OSC_PART = /^(.*\.osc\.oscillator\.\d+)\.(va_osc|digital_osc|wave_shaper)\./;
const conds = (path) => {
  const m = OSC_PART.exec(path);
  return m ? [`v|${m[1]}.osc_type.value|${{ va_osc: 1, digital_osc: 2, wave_shaper: 3 }[m[2]]}`] : [];
};

// ------------------------------------------------------------------ pages and cards
const V = 'patch\\.0\\.data<MpxModel>';
const re = (s) => new RegExp(`^${s.replace(/V\//g, `${V}\\.`)}`);
const AB = ['A', 'B'];
const PROGRAM_RULES = [
  [re('V/osc\\.oscillator\\.(\\d+)'), 'osc', (m) => `Osc ${+m[1] + 1}`],
  [re('V/osc\\.noise'), 'osc', 'Noise'],
  [re('V/osc\\.ring_mod'), 'osc', 'Ring Mod'],
  [re('V/osc\\.sync'), 'osc', 'Sync'],
  [re('V/osc\\.xmod'), 'osc', 'X-Mod'],
  [re('V/osc'), 'osc', 'Osc Common'],
  [re('V/pitch'), 'osc', 'Pitch'],
  [re('V/filter_mod\\.filter_mod\\.(\\d+)'), 'snd', (m) => `Filter ${AB[m[1]]} Osc Mod`],
  [re('V/filter\\.filter\\.(\\d+)'), 'snd', (m) => `Filter ${AB[m[1]]}`],
  [re('V/filter'), 'snd', 'Filter Routing'],
  [re('V/drive'), 'snd', 'Drive'],
  [re('V/amp_eg'), 'snd', 'Amp EG'],
  [re('V/amp'), 'snd', 'Amp'],
  [re('V/common\\.pan_output'), 'snd', 'Output'],
  [re('V/common\\.key_zone'), 'snd', 'Key Zone'],
  [re('V/common\\.velocity_zone'), 'snd', 'Velocity Zone'],
  [re('V/common\\.voice_variation_settings'), 'snd', 'Voice Variation'],
  [re('V/common\\.voice_modulator\\.(\\d+)'), 'src', (m) => `Mod Source ${+m[1] + 1}`],
  [re('V/multi_lane_step_sequencer\\.rhythmic_step_generator\\.timing_lane'), 'seq', 'Timing Lane'],
  [re('V/multi_lane_step_sequencer\\.rhythmic_step_generator\\.value_lanes\\.(\\d+)'), 'seq', (m) => `Lane ${+m[1] + 1}`],
  [re('V/multi_lane_step_sequencer\\.rhythmic_step_generator\\.master_control'), 'seq', 'Seq Master'],
  [re('V/multi_lane_step_sequencer\\.rhythmic_step_generator\\.trigger'), 'seq', 'Seq Trigger'],
  [re('V/multi_lane_step_sequencer'), 'seq', 'Motion Seq'],
  [re(V), 'snd', 'Patch'],
  [/^voice_assignment_settings/, 'snd', 'Voice'],
  [/^macro_modifiers/, 'src', 'Macros'],
  [/^effect_rack\.effect\.(\d+)/, 'fx', (m, L) => `${L ? `${L} ` : ''}${['Pre FX', 'Mod FX', 'Delay'][m[1]] ?? `FX ${+m[1] + 1}`}`],
  [/^effect_rack\.eq/, 'fx', (m, L) => `${L ? `${L} ` : ''}EQ`],
  [/^/, 'snd', 'Program'],
];
const TRACK_RULES = [
  [/^arpeggiator/, 'seq', 'Arpeggiator'],
  [/^common\.key_zone/, 'perf', (m, L) => `Layer ${L} Key Zone`],
  [/^common\.velocity_zone/, 'perf', (m, L) => `Layer ${L} Velocity Zone`],
  [/^/, 'perf', (m, L) => `Layer ${L}`],
];
const AUX_RULES = [
  [/^effect_rack\.effect\.0/, 'fx', 'Reverb'],
  [/^effect_rack\.effect\.(\d+)/, 'fx', (m) => `Reverb Bus FX ${+m[1] + 1}`],
  [/^effect_rack\.eq/, 'fx', 'Reverb EQ'],
  [/^/, 'fx', 'Reverb Bus'],
];
const PERF_RULES = [
  [/^audio_output_channel\.0\.pre_fader_effect_rack\.effect\.0/, 'fx', 'Master EQ'],
  [/^audio_output_channel\.0\.pre_fader_effect_rack\.effect\.(\d+)/, 'fx', (m) => `Master FX ${+m[1] + 1}`],
  [/^audio_output_channel\.0\.pre_fader_effect_rack\.eq/, 'fx', 'Main EQ'],
  [/^audio_output_channel/, 'fx', 'Main Out'],
  [/^common_fx_lfo\.(\d+)/, 'fx', (m) => `FX LFO ${+m[1] + 1}`],
  [/^vector_eg\.rhythmic_step_generator\.timing_lane/, 'vk', 'Vector EG Timing'],
  [/^vector_eg\.rhythmic_step_generator\.value_lanes/, 'vk', 'Vector EG Lane'],
  [/^vector_eg\.rhythmic_step_generator\.master_control/, 'vk', 'Vector EG Master'],
  [/^vector_eg\.rhythmic_step_generator\.trigger/, 'vk', 'Vector EG Trigger'],
  [/^vector_eg/, 'vk', 'Vector EG'],
  [/^kaoss_physics\.trigger/, 'vk', 'Kaoss Trigger'],
  [/^kaoss_physics/, 'vk', 'Kaoss Physics'],
  [/^arpeggiator/, 'perf', 'Perf Arpeggiator'],
  [/^chord_processor/, 'perf', 'Chord'],
  [/^layer_rotate\.reset_trigger/, 'perf', 'Layer Rotate Reset'],
  [/^layer_rotate/, 'perf', 'Layer Rotate'],
  [/^assignable_macro_modifier/, 'perf', 'Mod Knobs'],
  [/^(scale_and_key|use_scale_selector|scale_selection)/, 'perf', 'Scale'],
  [/^/, 'perf', 'Performance'],
];

const SECTIONS = {
  perf: [
    { key: 'perf', label: 'Performance' }, { key: 'vk', label: 'Vector & Kaoss' }, { key: 'fx', label: 'Master Effects' },
    ...LAYERS.flatMap((L) => [
      { key: `${L}osc`, label: `${L} Oscillators` }, { key: `${L}snd`, label: `${L} Sound` }, { key: `${L}src`, label: `${L} Mod Sources` },
      { key: `${L}seq`, label: `${L} Seq & Arp` }, { key: `${L}fx`, label: `${L} Effects` }, { key: `${L}mod`, label: `${L} Modulation` },
    ]),
  ],
  prog: [
    { key: 'osc', label: 'Oscillators' }, { key: 'snd', label: 'Sound' }, { key: 'src', label: 'Mod Sources' }, { key: 'seq', label: 'Motion Seq' },
    { key: 'fx', label: 'Effects' }, { key: 'mod', label: 'Modulation' },
  ],
};
const L0 = '^([A-D] )?';
const CARD_ORDER = [
  /^Performance$/, /^Layer [A-D]$/, /^Layer [A-D] Key Zone$/, /^Layer [A-D] Velocity Zone$/, /^Scale$/, /^Mod Knobs$/, /^Chord$/, /^Layer Rotate/,
  /^Vector EG$/, /^Vector EG Trigger$/, /^Vector EG Master$/, /^Vector EG Timing$/, /^Vector EG Lane$/, /^Vector EG Steps$/, /^Kaoss Physics$/, /^Kaoss Trigger$/,
  /^Perf Arpeggiator$/, /^Perf Mod/,
  ...['Osc 1$', 'Osc 2$', 'Osc 3$', 'Osc 4$', 'Noise$', 'Ring Mod$', 'Osc Common$', 'Sync$', 'X-Mod$', 'Pitch$', 'Filter Routing$', 'Filter A$', 'Filter A Osc Mod$',
    'Filter B$', 'Filter B Osc Mod$', 'Drive$', 'Amp$', 'Amp EG$', 'Output$', 'Voice$', 'Voice Variation$', 'Program$', 'Patch$', 'Key Zone$', 'Velocity Zone$',
    'Macros$', 'Mod Source', 'Motion Seq$', 'Seq Trigger$', 'Seq Master$', 'Timing Lane$', 'Lane \\d', 'Steps', 'Arpeggiator$',
    'Pre FX$', 'Mod FX$', 'Delay$', 'EQ$'].map((x) => new RegExp(L0 + x)),
  /^Reverb$/, /^Reverb EQ$/, /^Reverb Bus/, /^Master EQ$/, /^Main EQ$/, /^Main Out$/, /^FX LFO/, /^Mod \d/,
];
// a Performance's layer cards with names in them (Mod Source 1: the modulator's name): titled with the layer
const LAYER_CARDS = /^(Mod Source \d+|Macros|Lane \d+|Timing Lane|Seq Master|Seq Trigger|Motion Seq|Program)$/;

// The types an effect slot offers: the modwave's for the same slots, and the two of the multi/poly's own (its program's
// lists hold each beside the others of that slot). Not checked on a unit.
const FX_PRE = ['Decimator', 'Graphic EQ', 'Guitar Amp', 'Modern Compressor', 'Parametric EQ', 'Red Compressor', 'Ring Modulator', 'Tremolo', 'Vintage Distortion', 'Wave Shaper'];
const FX_MOD = ['Black Chorus/Flanger', 'Black Phase', 'CX-3 Rotary Speaker', 'CX-3 Vibrato/Chorus', 'EP Chorus', 'Harmonic Chorus', 'Modern Chorus', 'Modern Phaser', 'Orange Phase',
  'Orange Phase V2', 'Polysix Ensemble', 'Small Phase', 'Talking Modulator', 'Vintage Chorus', 'Vintage/Custom Wah', 'Vintage Flanger', 'VOX Wah'];
const FX_DELAY = ['L/C/R Delay', 'Multiband Mod. Delay', 'Reverse Delay', 'Stereo/Cross Delay', 'Tape Echo'];
const FX_SLOTS = [
  [/(^|\.)aux_track\.effect_rack\.effect\.0#type$/, ['Early Reflections', 'Overb']],
  [/(^|\.)pre_fader_effect_rack\.effect\.0#type$/, ['Parametric EQ']],
  [/^(track\.\d+\.instrument_track\.Program\.)?effect_rack\.effect\.0#type$/, FX_PRE],
  [/^(track\.\d+\.instrument_track\.Program\.)?effect_rack\.effect\.1#type$/, FX_MOD],
  [/^(track\.\d+\.instrument_track\.Program\.)?effect_rack\.effect\.2#type$/, FX_DELAY],
];


// ------------------------------------------------------------------ wavetables
// The factory wavetables known to be on it: the 119 of the modwave's 238 that the oscillators of its own Randomize
// material use (by uuid; it uses no other), with the modwave's names. The USB link names the rest.
const KNOWN_WAVES = `
  0 1 2 3 4 5 7 8 9 10 11 14 15 16 17 18 19 24 26 27 28 30 31 36 38 39 43 44 46 50 51 52 54 57 58 59 60 61 62
  63 66 68 69 71 72 73 74 75 76 77 78 79 81 82 83 84 85 86 88 96 97 98 99 104 106 107 108 113 114 115 117 120
  121 122 128 129 131 133 135 141 147 148 151 153 157 158 160 161 163 167 168 169 171 174 179 180 181 186 187
  188 192 194 195 197 200 201 202 204 205 207 209 211 216 221 222 226 228 229 232`.trim().split(/\s+/);
export const WAVETABLES = KNOWN_WAVES.map((i) => MW_WAVETABLES[i]).sort((a, b) => a[1].localeCompare(b[1]));
// the Classic waveforms in the unit's order, as the Head Library names waves
const CLASSIC_WAVES = ['saw', 'square', 'triangle', 'saw', 'saw', 'square', 'triangle', 'supersaw', 'supersaw', 'supersaw', 'saw'];

const SOUND = createSound({
  unit: 'multi/poly',
  family: FAMILY,
  product: PRODUCT,
  model: M,
  files: F,
  desc: MP_DESC,
  fxTypes: FX_TYPES,
  int: MP_INT,
  layers: LAYERS,
  voice: VOICE,
  auxTrack: true,
  types: OWN_TYPES,
  ownRows: OWN_ROWS,
  conds,
  probeRows: P,
  probePath,
  probePlace,
  rules: { program: PROGRAM_RULES, track: TRACK_RULES, aux: AUX_RULES, perf: PERF_RULES },
  sections: SECTIONS,
  cardOrder: CARD_ORDER,
  layerCards: LAYER_CARDS,
  layerFx: true,
  perfModSection: 'vk',
  perfMacros: 7,
  progMacros: 25,
  voiceMods: 15,
  modulatorHelp: 'Every multi/poly sound has the same modulators: 3 Key Tracks, 3 envelopes, 5 LFOs, 4 Mod Processors.',
  routeRows: 64,
  wavetables: WAVETABLES,
  wavetableNumbers: false, // its own order is not known
  multisamples: '',
  fxSlots: FX_SLOTS,
  categoryNames,
  ext: { perf: '.mpperf', prog: '.mpprog', more: ['.mpbundle', '.mpbackup'] },
  notes: {
    perf: 'Edits a performance from a file or the USB link; Save writes a .mpperf.',
    prog: 'Edits one layer\'s program; Save writes a .mpprog.',
    generator: 'Results stay in the editor: Keep opens one in the page, to save as a file.',
  },
  common: {
    osc: ({ v, val, sec }) => [0, 1, 2, 3].map((i) => {
      const o = `${v}osc.oscillator.${i}.`;
      const type = val(`${o}osc_type.value`);
      const wave = type === 0 ? CLASSIC_WAVES[val(`${o}va_osc.waveform.value`)] ?? 'saw' : type === 1 ? 'rom:wavetable' : 'rom:wave shaper';
      return { wave, level: val(`${o}mpx_osc_common.enablement.value`) ? (sec(`${o}mpx_osc_common.level_percent.value`) ?? 100) / 100 : 0 };
    }),
    filterAt: 'filter.filter.0',
    oscLevels: [0, 1, 2, 3].map((i) => `osc.oscillator.${i}.mpx_osc_common.level_percent.value`),
    oscNote: 'Oscillator levels (the oscillators keep their types and waves)',
    dropped: 'LFOs, modulation, effects and the Motion Sequence',
    otherLayers: 'layers B to D and the performance\'s settings',
  },
});

export const {
  pRow, setWavetableNames, setScaleNames, setMultisampleNames, dataOfItem, soundsOf, itemOf, fileOf, openSound, unitTarget, soundObject,
  stepParams, _test,
} = SOUND;
