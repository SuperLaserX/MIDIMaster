// Korg wavestate: the editor's Performance and Program objects: the shared engine (korg-cp-sound.js) with the
// wavestate's own structure: four layers (tracks 0-3, each a Program with one patch: the Wavest8Model voice, one
// oscillator that plays a multisample or a wave sequence), 10 voice modulators, a wave sequence of a timing lane and six
// value lanes, the Vector EG, the master reverb and EQ; its pages, cards, effect slots and texts.
//
// The objects, their settings and values are the modwave's (korg-modwave-types.js, read from a unit): the wavestate's
// program holds the same parameter descriptors (all 515 of its table compared with the modwave's by running both
// programs' own code, tools/korg/linkunit: the same names, ranges, stored values and texts) and the same messages.

import { M, VOICE, LAYERS, PRODUCT } from './korg-wavestate-model.js';
import * as F from './korg-wavestate-files.js';
import { P } from './korg-modwave-params.js';
import { TYPES } from './korg-modwave-types.js';
import { MULTISAMPLES } from './korg-modwave-lists.js';
import { categoryNames } from './korg-wavestate-categories.js';
import { createSound, NAME_LENGTH } from './korg-cp-sound.js';

export { NAME_LENGTH };
export const FAMILY = 'korg-wavestate';

// ------------------------------------------------------------------ the object tree
const range = (n) => Array.from({ length: n }, (_, i) => String(i));
/** A template's rows with some repeated for other counts ({label: count}) and some left out. */
const rowsOf = (type, counts, drop = []) => TYPES[type].filter((r) => !drop.includes(r[0])).map((r) => (counts[r[0]] ? [r[0], r[1], r[2], range(counts[r[0]])] : r));
const OWN_TYPES = {
  Performance: rowsOf('Performance', { Tracks: 4, 'Macro Modifiers': 12 }),
  ProgramMacroModifiers: rowsOf('ProgramMacroModifiers', { Assignable: 32 }),
  // a patch is always this voice: its type is not shown
  VoiceModelPatch: rowsOf('VoiceModelPatch', {}, ['Type']),
  [VOICE]: TYPES.DwxModel.map((r) => (r[0] === 'Voice' ? ['Voice', '', `=${VOICE}/Voice`] : r)),
  [`${VOICE}/Voice`]: [
    ['Modulators', 'common.voice_modulator', '*Modulator', range(10)],
    ['Pitch', 'pitch', '>Pitch'],
    ['Oscillator', 'osc', '>PcmOsc'],
    ['Filter', 'filter', '>Filter'],
    ['Amp', 'amp', '>VoiceAmp'],
    ['Amp EG', 'amp_eg', '>ADSR'],
    ['Output', 'common.pan_output', '>PanOutput'],
  ],
};
// where a value and a place of the wavestate are in the modwave's rows: its oscillator is the modwave's oscillator 1 as a
// Sample one, its master reverb the modwave's Reverb Bus effect
const REVERBS = /data<(OverbEffect|EarlyReflectionsEffect)>/;
const probePath = (path) => {
  let p = path.replace(`data<${VOICE}>.osc.`, 'data<DwxModel>.oscillator1.pcm_osc.').replace(`data<${VOICE}>`, 'data<DwxModel>');
  if (REVERBS.test(p)) p = p.replace(/^audio_output_channel\.0\.pre_fader_effect_rack\./, 'track.2.aux_track.effect_rack.');
  return p;
};
const probePlace = (pl) => {
  const p = pl.replace(`Object<${VOICE}>`, 'Object<DwxModel>').replace('|Voice|Oscillator|', '|Voice|Oscillator 1|PCM|');
  return /Object<(OverbEffect|EarlyReflectionsEffect)>/.test(p) ? p.replace(/^\|Audio Outputs\|Main\|Pre-Fader Effects?( Rack)?\|/, '|Tracks|#|Object<aux_track>|Effect Rack|') : p;
};

// ------------------------------------------------------------------ pages and cards
const V = `patch\\.0\\.data<${VOICE}>`;
const re = (s) => new RegExp(`^${s.replace(/V\//g, `${V}\\.`)}`);
const VZ = 'V/osc\\.multi_sample_set\\.velocity_zone\\.(\\d+)';
const layerOf = (m) => (+m[1] ? ` Layer ${+m[1] + 1}` : '');
const PROGRAM_RULES = [
  [re(`${VZ}\\.wave_sequencer\\.rhythmic_step_generator\\.(timing_lane\\.(sequence_control|steps)|value_lanes)(\\.|$)`), 'seq', (m) => `Osc${layerOf(m)} Wave Seq Steps`],
  [re(`${VZ}\\.wave_sequencer\\.`), 'seq', (m) => `Osc${layerOf(m)} Wave Seq`],
  [re('V/osc\\.multi_sample_set\\.velocity_zone\\.0(\\.|$)'), 'snd', 'Osc Sample'],
  [re(`${VZ}(\\.|$)`), 'snd', (m) => `Osc Layer ${+m[1] + 1}`],
  [re('V/osc'), 'snd', 'Osc Sample'],
  [re('V/pitch'), 'snd', 'Pitch'],
  [re('V/filter'), 'snd', 'Filter'],
  [re('V/amp_eg'), 'snd', 'Amp EG'],
  [re('V/amp'), 'snd', 'Amp'],
  [re('V/common\\.pan_output'), 'snd', 'Output'],
  [re('V/common\\.key_zone'), 'snd', 'Key Zone'],
  [re('V/common\\.velocity_zone'), 'snd', 'Velocity Zone'],
  [re('V/common\\.voice_modulator\\.(\\d+)'), 'src', (m) => `Mod Source ${+m[1] + 1}`],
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
const PERF_RULES = [
  [/^audio_output_channel\.0\.pre_fader_effect_rack\.effect\.0/, 'fx', 'Reverb'],
  [/^audio_output_channel\.0\.pre_fader_effect_rack\.effect\.1/, 'fx', 'Master EQ'],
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
    { key: 'perf', label: 'Performance' }, { key: 'vk', label: 'Vector' }, { key: 'fx', label: 'Master Effects' },
    ...LAYERS.flatMap((L) => [
      { key: `${L}seq`, label: `${L} Wave Seq & Arp` }, { key: `${L}snd`, label: `${L} Sound` }, { key: `${L}src`, label: `${L} Mod Sources` },
      { key: `${L}fx`, label: `${L} Effects` }, { key: `${L}mod`, label: `${L} Modulation` },
    ]),
  ],
  prog: [
    { key: 'seq', label: 'Wave Sequence' }, { key: 'snd', label: 'Sound' }, { key: 'src', label: 'Mod Sources' }, { key: 'fx', label: 'Effects' }, { key: 'mod', label: 'Modulation' },
  ],
};
const L0 = '^([A-D] )?';
const CARD_ORDER = [
  /^Performance$/, /^Layer [A-D]$/, /^Layer [A-D] Key Zone$/, /^Layer [A-D] Velocity Zone$/, /^Scale$/, /^Mod Knobs$/, /^Chord$/, /^Layer Rotate/,
  /^Vector EG$/, /^Vector EG Trigger$/, /^Vector EG Master$/, /^Vector EG Timing$/, /^Vector EG Lane$/, /^Vector EG Steps$/, /^Kaoss Physics$/, /^Kaoss Trigger$/,
  /^Perf Arpeggiator$/, /^Perf Mod/,
  ...['Osc Wave Seq$', 'Osc Wave Seq Steps$', 'Osc Layer \\d+ Wave Seq', 'Osc Sample$', 'Osc Layer \\d+$', 'Pitch$', 'Filter$', 'Amp$', 'Amp EG$', 'Output$', 'Voice$',
    'Program$', 'Patch$', 'Key Zone$', 'Velocity Zone$', 'Macros$', 'Mod Source', 'Arpeggiator$', 'Pre FX$', 'Mod FX$', 'Delay$', 'EQ$'].map((x) => new RegExp(L0 + x)),
  /^Reverb$/, /^Master EQ$/, /^Main EQ$/, /^Main Out$/, /^FX LFO/, /^Mod \d/,
];
// a Performance's layer cards with names in them: titled with the layer
const LAYER_CARDS = /^(Mod Source \d+|Osc (Sample|Layer \d+|(Layer \d+ )?Wave Seq( Steps)?)|Macros|Program)$/;

// The types an effect slot offers: the modwave's for the same slots (a sound sent to it whole with another type came
// back with the slot's own). Every factory sound's types are among them; not checked on a wavestate.
const FX_PRE = ['Decimator', 'Graphic EQ', 'Guitar Amp', 'Modern Compressor', 'Parametric EQ', 'Red Compressor', 'Ring Modulator', 'Tremolo', 'Wave Shaper'];
const FX_MOD = ['Black Chorus/Flanger', 'Black Phase', 'CX-3 Vibrato/Chorus', 'EP Chorus', 'Harmonic Chorus', 'Modern Chorus', 'Modern Phaser', 'Orange Phase',
  'Orange Phase V2', 'Polysix Ensemble', 'Small Phase', 'Talking Modulator', 'Vintage Chorus', 'Vintage/Custom Wah', 'Vintage Flanger', 'VOX Wah'];
const FX_DELAY = ['L/C/R Delay', 'Multiband Mod. Delay', 'Reverse Delay', 'Stereo/Cross Delay', 'Tape Echo'];
const FX_SLOTS = [
  [/(^|\.)pre_fader_effect_rack\.effect\.0#type$/, ['Early Reflections', 'Overb']],
  [/(^|\.)pre_fader_effect_rack\.effect\.1#type$/, ['Parametric EQ']],
  ...[FX_PRE, FX_MOD, FX_DELAY].map((types, i) => [new RegExp(`^(track\\.\\d+\\.instrument_track\\.Program\\.)?effect_rack\\.effect\\.${i}#type$`), types]),
];

const SOUND = createSound({
  unit: 'wavestate',
  family: FAMILY,
  product: PRODUCT,
  model: M,
  files: F,
  layers: LAYERS,
  voice: VOICE,
  auxTrack: false,
  types: OWN_TYPES,
  probeRows: P,
  probePath,
  probePlace,
  rules: { program: PROGRAM_RULES, track: TRACK_RULES, perf: PERF_RULES },
  sections: SECTIONS,
  cardOrder: CARD_ORDER,
  layerCards: LAYER_CARDS,
  layerFx: true,
  perfModSection: 'vk',
  perfMacros: 12,
  progMacros: 32,
  voiceMods: 10,
  velLayers: 4,
  wsMasterSteps: 64, // most factory wave sequences have End Step 63 there, whatever their lanes hold
  modulatorHelp: 'Every wavestate sound has the same modulators: 2 Key Tracks, 2 ADSRs, 4 LFOs, 2 Mod Processors.',
  routeRows: 64,
  wavetables: [],
  // the collections Core Library, Wavestation and Plugin Guru: the same multisamples (uuid and name) in both units
  multisamples: MULTISAMPLES.split('\n').filter((r) => /^[012]\./.test(r)).join('\n'),
  fxSlots: FX_SLOTS,
  categoryNames,
  ext: { perf: '.wsperf', prog: '.wsprog', more: ['.wsbundle', '.wsbackup'] },
  notes: {
    perf: 'Edits a performance from a file or the USB link; Save writes a .wsperf.',
    prog: 'Edits one layer\'s program; Save writes a .wsprog.',
    generator: 'Results stay in the editor: Keep opens one in the page, to save as a file.',
  },
  common: {
    osc: ({ m, v, val, multisample }) => {
      const z = `${v}osc.multi_sample_set.velocity_zone.0.`;
      const name = multisample(val(`${z}multisample_reference.uuid`));
      return [{ wave: M.memberOf(M.messageAt(m, M.segsOf(z.slice(0, -1)))) === 'multisample_reference' && name ? `rom:${name}` : 'rom:wave sequence', level: 1 }];
    },
    oscNote: 'The oscillators: the wave sequence stays',
    dropped: 'LFOs, modulation and effects',
    otherLayers: 'layers B to D and the performance\'s settings',
  },
});

export const {
  pRow, setScaleNames, setMultisampleNames, dataOfItem, soundsOf, itemOf, fileOf, openSound, unitTarget, soundObject,
  stepParams, _test,
} = SOUND;
