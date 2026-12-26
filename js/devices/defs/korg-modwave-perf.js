// Korg modwave: the editor's Performance and Program objects: the shared engine (korg-cp-sound.js) with the modwave's own
// structure: two layers (tracks 0 and 1, each a Program with one patch: the DwxModel voice), the Reverb Bus (aux track
// 2), 12 voice modulators, a Motion Sequence of a timing lane and six value lanes of 64 steps, the Vector EG and Kaoss
// Physics; its pages, cards, effect slots, wavetables and texts.

import * as M from './korg-modwave-model.js';
import * as F from './korg-modwave-files.js';
import { P } from './korg-modwave-params.js';
import { WAVETABLES } from './korg-modwave-init.js';
import { MULTISAMPLES } from './korg-modwave-lists.js';
import { categoryNames } from './korg-modwave-categories.js';
import { createSound, NAME_LENGTH } from './korg-cp-sound.js';

export { NAME_LENGTH };
export const FAMILY = 'korg-modwave';
const LAYERS = ['A', 'B'];

// rules on a path below a Program (rp), an instrument track (tp), the aux track (xp) or the Performance (pp):
// [pattern, section, card (text or (match, layer) -> text), prefix of labels]
const V = 'patch\\.0\\.data<DwxModel>';
const re = (s) => new RegExp(`^${s.replace(/V\//g, `${V}\\.`)}`);
// a velocity layer's wave sequence: its settings, and its lanes' settings with their steps (a grid)
const wsCard = (m, more) => `Osc ${m[1]}${+m[2] ? ` Layer ${+m[2] + 1}` : ''} Wave Seq${more}`;
const VZ = 'V/oscillator([12])\\.pcm_osc\\.multi_sample_set\\.velocity_zone\\.(\\d+)';
const PROGRAM_RULES = [
  [re('V/oscillator([12])\\.pitch'), 'snd', (m) => `Osc ${m[1]} Pitch`],
  [re(`${VZ}\\.wave_sequencer\\.rhythmic_step_generator\\.(timing_lane\\.(sequence_control|steps)|value_lanes)(\\.|$)`), 'snd', (m) => wsCard(m, ' Steps')],
  [re(`${VZ}\\.wave_sequencer\\.`), 'snd', (m) => wsCard(m, '')],
  [re('V/oscillator([12])\\.pcm_osc\\.multi_sample_set\\.velocity_zone\\.0(\\.|$)'), 'snd', (m) => `Osc ${m[1]} Sample`],
  [re(`${VZ}(\\.|$)`), 'snd', (m) => `Osc ${m[1]} Layer ${+m[2] + 1}`],
  [re('V/oscillator([12])\\.pcm_osc'), 'snd', (m) => `Osc ${m[1]} Sample`],
  [re('V/oscillator([12])\\.wave_table_osc'), 'snd', (m) => `Osc ${m[1]}`],
  [re('V/oscillator([12])'), 'snd', (m) => `Osc ${m[1]}`],
  [re('V/sub_oscillator'), 'snd', 'Sub Osc'],
  [re('V/pitch'), 'snd', 'Pitch'],
  [re('V/filter'), 'snd', 'Filter'],
  [re('V/amp_eg'), 'snd', 'Amp EG'],
  [re('V/amp'), 'snd', 'Amp'],
  [re('V/common\\.pan_output'), 'snd', 'Output'],
  [re('V/common\\.key_zone'), 'snd', 'Key Zone'],
  [re('V/common\\.velocity_zone'), 'snd', 'Velocity Zone'],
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

export const SECTIONS = {
  perf: [
    { key: 'perf', label: 'Performance' }, { key: 'vk', label: 'Vector & Kaoss' }, { key: 'fx', label: 'Effects' },
    ...LAYERS.flatMap((L) => [
      { key: `${L}snd`, label: `${L} Sound` }, { key: `${L}src`, label: `${L} Mod Sources` }, { key: `${L}seq`, label: `${L} Seq & Arp` }, { key: `${L}mod`, label: `${L} Modulation` },
    ]),
  ],
  prog: [
    { key: 'snd', label: 'Sound' }, { key: 'src', label: 'Mod Sources' }, { key: 'seq', label: 'Motion Seq' }, { key: 'fx', label: 'Effects' }, { key: 'mod', label: 'Modulation' },
  ],
};
// the cards in the unit's order of the panel: what is not named keeps the order of the unit's object tree
const CARD_ORDER = [
  /^Performance$/, /^Layer [AB]$/, /^Layer [AB] Key Zone$/, /^Layer [AB] Velocity Zone$/, /^Scale$/, /^Mod Knobs$/, /^Chord$/, /^Layer Rotate/,
  /^Vector EG$/, /^Vector EG Trigger$/, /^Vector EG Master$/, /^Vector EG Timing$/, /^Vector EG Lane$/, /^Vector EG Steps$/, /^Kaoss Physics$/, /^Kaoss Trigger$/,
  /^Perf Arpeggiator$/, /^Perf Mod/,
  /^Osc 1$/, /^Osc 1 Pitch$/, /^([AB] )?Osc 1 Sample$/, /^([AB] )?Osc 1 Wave Seq$/, /^([AB] )?Osc 1 Wave Seq Steps$/, /^([AB] )?Osc 1 Layer \d+/,
  /^Osc 2$/, /^Osc 2 Pitch$/, /^([AB] )?Osc 2 Sample$/, /^([AB] )?Osc 2 Wave Seq$/, /^([AB] )?Osc 2 Wave Seq Steps$/, /^([AB] )?Osc 2 Layer \d+/,
  /^Sub Osc$/, /^Pitch$/, /^Filter$/, /^Amp$/, /^Amp EG$/, /^Output$/,
  /^Voice$/, /^([AB] )?Program$/, /^Patch$/, /^Key Zone$/, /^Velocity Zone$/,
  /^([AB] )?Macros$/, /^([AB] )?Mod Source/,
  /^([AB] )?Motion Seq$/, /^([AB] )?Seq Trigger$/, /^([AB] )?Seq Master$/, /^([AB] )?Timing Lane$/, /^([AB] )?Lane \d/, /^Steps/, /^Arpeggiator$/,
  /^(A )?Pre FX$/, /^(A )?Mod FX$/, /^(A )?Delay$/, /^(A )?EQ$/, /^B Pre FX$/, /^B Mod FX$/, /^B Delay$/, /^B EQ$/,
  /^Reverb$/, /^Reverb EQ$/, /^Reverb Bus/, /^Master EQ$/, /^Main EQ$/, /^Main Out$/, /^FX LFO/,
  /^Mod \d/,
];

// The types an effect slot keeps: a sound sent whole with another type (Off included) in a slot comes back with the
// slot's own default there (Pre FX: a Modern Compressor, Mod FX: Vintage Chorus, Delay: Tape Echo, Reverb: Overb,
// Master EQ: Parametric EQ). Every type in every slot sent whole on the unit 2026-12-16; the unit takes any type set
// alone, but its sound will not load so.
const FX_PRE = ['Decimator', 'Graphic EQ', 'Guitar Amp', 'Modern Compressor', 'Parametric EQ', 'Red Compressor', 'Ring Modulator', 'Tremolo', 'Wave Shaper'];
const FX_MOD = ['Black Chorus/Flanger', 'Black Phase', 'CX-3 Vibrato/Chorus', 'EP Chorus', 'Harmonic Chorus', 'Modern Chorus', 'Modern Phaser', 'Orange Phase',
  'Orange Phase V2', 'Polysix Ensemble', 'Small Phase', 'Talking Modulator', 'Vintage Chorus', 'Vintage/Custom Wah', 'Vintage Flanger', 'VOX Wah'];
const FX_DELAY = ['L/C/R Delay', 'Multiband Mod. Delay', 'Reverse Delay', 'Stereo/Cross Delay', 'Tape Echo'];
const FX_SLOTS = [
  [/(^|\.)aux_track\.effect_rack\.effect\.0#type$/, ['Early Reflections', 'Overb']],
  [/(^|\.)pre_fader_effect_rack\.effect\.0#type$/, ['Parametric EQ']],
  [/^(track\.\d+\.instrument_track\.Program\.)?effect_rack\.effect\.0#type$/, FX_PRE],
  [/^(track\.\d+\.instrument_track\.Program\.)?effect_rack\.effect\.1#type$/, FX_MOD],
  [/^(track\.\d+\.instrument_track\.Program\.)?effect_rack\.effect\.2#type$/, FX_DELAY],
];

// a Performance's layer cards with names in them (Mod Source 1: the modulator's name): titled with the layer
const LAYER_CARDS = /^(Mod Source \d+|Osc \d (Sample|Layer \d+|(Layer \d+ )?Wave Seq( Steps)?)|Macros|Lane \d+|Timing Lane|Seq Master|Seq Trigger|Motion Seq|Program)$/;

const SOUND = createSound({
  unit: 'modwave',
  family: FAMILY,
  product: 'x19110',
  model: M,
  files: F,
  layers: LAYERS,
  voice: 'DwxModel',
  auxTrack: true,
  types: {},
  probeRows: P,
  probePath: (path) => path,
  probePlace: (place) => place,
  rules: { program: PROGRAM_RULES, track: TRACK_RULES, aux: AUX_RULES, perf: PERF_RULES },
  sections: SECTIONS,
  cardOrder: CARD_ORDER,
  layerCards: LAYER_CARDS,
  perfModSection: 'vk',
  perfMacros: 7,   // the Performance's macros (Mod Knobs, Reverb Edit ...)
  progMacros: 25,
  voiceMods: 12,
  modulatorHelp: 'The modwave keeps each modulator\'s type (2 Key Tracks, 3 ADSRs, 5 LFOs, 2 Mod Processors): a sound loaded with another type comes back with this one.',
  routeRows: 64,
  wavetables: WAVETABLES,
  multisamples: MULTISAMPLES,
  fxSlots: FX_SLOTS,
  categoryNames,
  ext: { perf: '.mwperf', prog: '.mwprog', more: ['.mwbundle', '.mwbackup'] },
  notes: {
    perf: 'Edits a performance from a file or the USB link; Save writes an .mwperf. Changes are not sent to the modwave as you make them.',
    prog: 'Edits one layer\'s program from an .mwprog; Save writes the file. Changes are not sent to the modwave as you make them.',
  },
  common: {
    osc: ({ v, val, sec, wavetable }) => [1, 2].map((n) => ({
      wave: `rom:${wavetable(val(`${v}oscillator${n}.wave_table_osc.wave_table_a_uuid`)) || 'wavetable'}`,
      level: (sec(`${v}oscillator${n}.level_percent.value`) ?? 100) / 100,
    })),
    oscLevels: ['oscillator1.level_percent.value', 'oscillator2.level_percent.value'],
    oscNote: 'Oscillator levels (the waves stay the modwave\'s wavetables)',
    dropped: 'LFOs, modulation, effects and the Motion Sequence',
    otherLayers: 'layer B and the performance\'s settings',
  },
});

export const {
  pRow, setWavetableNames, setScaleNames, setMultisampleNames, dataOfItem, soundsOf, itemOf, fileOf, openSound,
  unitTarget, soundObject, stepParams, _test,
} = SOUND;
