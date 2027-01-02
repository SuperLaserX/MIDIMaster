// Dreadbox Typhon (firmware 4.2.1): monophonic analog synthesizer (two VCOs, a 24 dB low-pass, two envelopes) with
// three modulators, three Sinevibes effects, a 32-step note sequencer and 256 presets (banks A-D, 64 each).
//
// Everything here comes from the 4.2.1 updater (z:/firmwares/Dreadbox/Typhon/Typhon-Updater-4.2.1-windows.zip:
// Dreadbox's preset manager source and preset.proto; typhon1.syx / typhon2.syx, the firmware for the two hardware
// revisions, images linked at 0x08020200; re/typhon, headless Ghidra) and the user's manual (firmware 3);
// docs/devices/dreadbox-typhon.md.
//
// - Presets travel as SysEx (dreadbox-typhon-preset.js): F0 00 21 35 00 04, 08 asks for slot 0-255, the unit answers
//   0A with the preset (its protobuf body as nibbles); 0B sends one, written to the slot in its id field (0C / 0D
//   answer). The firmware's own nanopb decoder and encoder, run in an emulator, take the editor's presets and give
//   back the same bytes (tools/dreadbox/typhon_check.py).
// - Live edits go out as the CCs of the 4.2.1 CC list (MENU 7, CC LIST; the numbers changed from the firmware 3
//   manual). The unit takes them with CC IN enabled (global settings). Values without a CC (custom targets, sync,
//   step levels, the sequencer's notes, the mod source amounts, pitch wheel) go with the whole preset: Store.
// - The panel: eight knobs on the left (seven stored), a screen with five sliders under it (pages M1-M3, FX1-FX3,
//   SET, SQNCR, the envelopes): the editor shows knobs and faders laid out the same way (the user, 2026-12-07).

import * as T from './dreadbox-typhon-preset.js';
import { typhonTranslator } from './dreadbox-typhon-translate.js';
import { personTests } from './dreadbox-tests.js';

export const { FACTORY_NAMES, slotName } = T;
const BANKS = ['A', 'B', 'C', 'D'];

// ------------------------------------------------------------------ value texts
// Every slider and knob is a float 0.0-1.0 in the preset; a CC sets value/127. The editor shows 0-127 (a CC step
// each) unless the unit's screen shows the value otherwise (below).
const r = (v, k = 1) => Math.round(v * k);
const F = {
  raw: { min: 0, max: 127, get: (v) => r(v, 127), set: (n) => n / 127, format: (n) => String(n) },
};
const OFF_ON = [[0, 'Off'], [1, 'On']];

// ------------------------------------------------------------------ parameters
const f = (key, label, group, section, help, extra = {}) => {
  const fm = F[extra.fmt || 'raw'];
  return {
    key, label, group, section, help, offset: T.FIELDS.get(key).offset, size: 4, min: fm.min, max: fm.max,
    control: extra.control || 'fader',
    get: (d) => Math.max(fm.min, Math.min(fm.max, fm.get(T.get(d, key)))),
    set: (d, v) => T.set(d, key, Math.fround(fm.set(v))),
    format: fm.format,
    ...extra,
  };
};
const int = (key, label, group, section, extra = {}) => ({
  key, label, group, section, offset: T.FIELDS.get(key).offset, size: 4,
  get: (d) => T.get(d, key), set: (d, v) => T.set(d, key, v), ...extra,
});

// the left side: [field, panel text, CC, help]
const KNOBS = [
  ['vcos.input_waveform', 'WAVE', 70, 'The waveform, level and routing of both oscillators: one knob that fades through the combinations.'],
  ['vcos.input_offset', 'TUNE 2', 77, 'Tuning of the second oscillator (OSC2 OFFSET).'],
  ['vcf.input_cutoff', 'CUT OFF', 74, 'Low-pass filter cutoff (24 dB, analog).'],
  ['vcos.input_resonance', 'RESON', 71, 'Filter resonance.'],
  ['vcf.input_envelope_level', 'EG LEVEL', 6, 'How much the filter envelope moves the cutoff.'],
  ['vcf_eg.input_time', 'FILTER TIME', 12, 'Scales the filter envelope: from 10 times slower to 6 times faster.'],
  ['vca_eg.input_time', 'AMP TIME', 78, 'Scales the amp envelope: from 10 times slower to 6 times faster.'],
];
const PANEL = KNOBS.map(([key, text, cc, help]) => f(key, text, 'Analog', 'panel', help, { cc, control: 'knob' }));
const ENVS = [['vcf_eg', 'Filter EG', [8, 9, 10, 11]], ['vca_eg', 'Amp EG', [73, 80, 79, 72]]];
for (const [m, name, ccs] of ENVS) {
  ['attack', 'decay', 'sustain', 'release'].forEach((st, k) => PANEL.push(f(`${m}.input_${st}`, 'ADSR'[k], 'Envelopes', 'panel',
    `${name} ${st} (the FILTER EG / AMP EG button: the sliders edit the envelope).`, { cc: ccs[k] })));
}
const SET = [
  ['settings.input_glide', 'GLIDE', 5, 'Portamento rate (VCO GLIDE).'],
  ['settings.input_vco_levels', 'VCO LVL', 76, 'Level of VCO 1 and VCO 2.'],
  ['settings.input_filter_key_track', 'VCF TRACK', 75, 'Filter cutoff key tracking.'],
  ['settings.input_ffm', 'VCF FFM', 4, 'Filter frequency modulation (VCO 2 triangle into the cutoff).'],
  ['settings.input_vca_level', 'VCA LVL', 7, 'The preset\'s level.'],
];
PANEL.push(...SET.map(([key, text, cc, help]) => f(key, text, 'SET', 'panel', help, { cc })));
PANEL.push(int('legato', 'LEGATO', 'SET', 'panel', { options: OFF_ON, cc: 68, ccValue: (v) => (v ? 127 : 0), help: 'Legato: glide and envelope retrigger only between separate notes when off.' }));
PANEL.push(int('glide_mode', 'Glide Mode', 'SET', 'panel', { options: [[0, 'ON'], [1, 'AUTO']], cc: 67, ccValue: (v) => (v ? 127 : 0), help: 'ON: glide on every note; AUTO: only between joined notes.' }));

// ------------------------------------------------------------------ the modulators
// the preset's Mode enum (envelope 0, lfo 1, random 2, step 3) in the unit's order; the mode CC takes 0-3 in this order
// (the CC handler FUN_08051150: 0 -> lfo, 1 -> envelope, 2 random, 3 step; other values are ignored)
const MODES = [[1, 'LFO'], [0, 'ENV'], [2, 'RANDOM'], [3, 'STEP']];
const MODE_CC = { 1: 0, 0: 1, 2: 2, 3: 3 };
const SYNC = [[0, 'FREE'], [1, 'KEY'], [2, 'BPM'], [3, 'BPM KEY']];
// the mode's three sliders: [mode, field, screen text, help]
const MOD_SLIDERS = [
  [0, 'input_envelope_attack', 'A', 'Attack.'], [0, 'input_envelope_decay_release', 'D/R', 'Decay and release.'], [0, 'input_envelope_sustain', 'S', 'Sustain level.'],
  [1, 'input_lfo_rate', 'RATE', 'LFO rate (BPM divisions when synced: MENU 2).'], [1, 'input_lfo_wave', 'WAVE', 'LFO wave: triangle, square, 25% pulse, trapezoid, chaos saw.'],
  [1, 'input_lfo_fade', 'FADE', 'Fade in (positive) or out (negative). Screen: -100 to +100 (-100 is one shot, 0 no fade).'],
  [2, 'input_random_rate', 'RATE', 'How often a new value comes.'], [2, 'input_random_lag', 'LAG', 'Slide between values.'], [2, 'input_random_prob', 'PROB', 'Chance that a new value comes.'],
  [3, 'input_step_sequencer_step_count', '#', 'Active steps (1-32 on the screen).'], [3, 'input_step_sequencer_step', 'STEP', 'The step the next slider edits.'],
  [3, 'input_step_sequencer_level', '->LVL', 'The level of that step.'],
];
// the destinations: [field, screen text, CC offset from the modulator's CV LEVEL CC]
const DESTS = [['vco_pitch', 'CV', 0], ['vco1_pitch', 'CV1', 1], ['vco2_pitch', 'CV2', 2], ['vco_wave', 'WAVE', 3], ['vcf_lp_cut', 'CUT', 4],
  ['vca_lvl', 'VCA', 5], ['fx1_mix', 'FX1', 6], ['vcf_ffm_lvl', 'FFM', 7], ['fx2_mix', 'FX2', 8], ['fx3_mix', 'FX3', 9],
  ['custom1', 'CUSTOM 1', 10], ['custom2', 'CUSTOM 2', 11], ['custom3', 'CUSTOM 3', 12]];
// CCs (4.2.1): parameters 1-3, mode, then the 13 levels
const MOD_CC = [
  { params: [13, 14, 15], mode: 16, levels: [17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29] },
  { params: [30, 31, 33], mode: 34, levels: [35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47] },
  { params: [48, 49, 50], mode: 51, levels: [52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 65] },
];
/** The custom targets (preset enum ModulatorDestination 1-32) as the unit lists them: "VCO PITCH - CV". */
const customTargets = (m) => {
  const next = (m % 3) + 1; // a modulator's "next" targets are the next modulator's (M1 -> M2, M2 -> M3, M3 -> M1)
  return [[1, 'VCO PITCH - CV'], [2, 'VCO1 PITCH - CV1'], [3, 'VCO2 PITCH - CV2'], [4, 'VCO WAVE - WAV'], [14, 'VCO LEVEL - VCO'],
    [5, 'VCF LP CUT - CUT'], [15, 'VCF HP CUT - HPF'], [6, 'VCF LP RES - RES'], [7, 'VCF EG LVL - EGL'], [16, 'VCF EG TIME - VFT'],
    [10, 'VCF FFM LVL - FFM'], [8, 'VCA LVL - VCA'], [17, 'VCA EG TIME - AET'],
    [18, `M${next} CUST1 LVL - M${next}1`], [19, `M${next} CUST2 LVL - M${next}2`], [20, `M${next} CUST3 LVL - M${next}3`], [21, `M${next} RATE - M${next}R`],
    [22, 'FX1 PAR1 - F11'], [23, 'FX1 PAR2 - F12'], [9, 'FX1 MIX - FX1'], [24, 'FX2 PAR1 - F21'], [25, 'FX2 PAR2 - F22'], [26, 'FX2 PAR3 - F23'],
    [27, 'FX2 PAR4 - F24'], [11, 'FX2 MIX - FX2'], [12, 'FX3 PAR1 - F31'], [28, 'FX3 PAR2 - F32'], [29, 'FX3 PAR3 - F33'], [30, 'FX3 PAR4 - F34'],
    [13, 'FX3 MIX - FX3'], [31, 'SEQ DI - SDV'], [32, 'TEMPO - TEM']];
};
const modeOf = (d, m) => T.get(d, `modulator${m}.mode`);
const MODS = [];
for (let m = 1; m <= 3; m++) {
  const s = `m${m}`, M = `modulator${m}`, cc = MOD_CC[m - 1];
  MODS.push(int(`${M}.mode`, 'MODE', 'Mode', s, { options: MODES, cc: cc.mode, ccValue: (v) => MODE_CC[v] ?? 0, help: 'The modulator\'s source (the MODE / SHIFT button).' }));
  MODS.push(int(`${M}.sync_type`, 'Sync', 'Mode', s, { options: SYNC, help: 'MENU 2, SYNC OPTIONS: free running, restart on each note, BPM divisions, or both (LFO and random only).' }));
  MOD_SLIDERS.forEach(([mode, field, text, help], k) => MODS.push(f(`${M}.${field}`, text, ['Envelope', 'LFO', 'Random', 'Step'][mode], s, help,
    { cc: cc.params[k % 3], follows: `${M}.mode`, dynamic: (d) => ({ hidden: modeOf(d, m) !== mode }) })));
  DESTS.forEach(([field, text], k) => MODS.push(f(`${M}.destination_inputs.${field}`, text, 'Destinations', s,
    `How much M${m} moves ${text === 'CV' ? 'the pitch of both VCOs' : text === 'CV1' ? 'the pitch of VCO 1' : text === 'CV2' ? 'the pitch of VCO 2' : text.startsWith('CUSTOM') ? `its custom target ${text.slice(-1)}` : text}. ${/^CV/.test(text) ? 'Screen: semitones, 0 to 0.9 then 1 to 24, up or down.' : 'Screen: -100 to +100 (the middle is 0).'}`, { cc: cc.levels[k] })));
  [1, 2, 3].forEach((c) => MODS.push(int(`${M}.custom${c}_destination`, `CUSTOM ${c}`, 'Custom targets', s,
    { options: customTargets(m), help: 'MENU 1, CUSTOM TARGETS (or hold SHIFT on the custom destination): what the custom level moves.' })));
  for (let k = 0; k < T.STEPS; k++) {
    MODS.push(f(`${M}.step_sequencer_levels[${k}]`, `Step ${k + 1}`, `M${m} step levels`, s, 'A step of the step sequencer (STEP mode).', { stepOf: m, stepIndex: k }));
  }
}

// ------------------------------------------------------------------ the effects
// FX1: the distortion type (preset enum: s_curve 0, single_foldback 1, hard_clip 2, triangle_clip 3, binary_shred 4) or
// the decimator (5 here: type = decimator), in the unit's order; CC 86 takes 0-5 in this order (FUN_08051150)
const FX1_TYPES = [[2, 'HARD CLIP'], [1, 'FOLDBACK'], [0, 'S-CURVE'], [3, 'TRIANGLE CLIP'], [4, 'SHRED'], [5, 'BIT CRUSHER']];
const FX1_CC = { 2: 0, 1: 1, 0: 2, 3: 3, 4: 4, 5: 5 };
const fx1Algo = (d) => (T.get(d, 'fx1.type') === 1 ? 5 : T.get(d, 'fx1.distortion_type'));
const FX = [];
FX.push({
  key: 'fx1.algorithm', label: 'TYPE', group: 'FX1', section: 'fx', offset: T.FIELDS.get('fx1.type').offset, size: 4, options: FX1_TYPES, cc: 86, ccValue: (v) => FX1_CC[v] ?? 0,
  get: fx1Algo,
  set: (d, v) => { if (v === 5) T.set(d, 'fx1.type', 1); else { T.set(d, 'fx1.type', 0); T.set(d, 'fx1.distortion_type', v); } },
  help: 'FX1: one of five distortions or the bit crusher.',
});
FX.push(f('fx1.input_cut', 'HP CUT', 'FX1', 'fx', 'The digital 2-pole high-pass before the effects (20 Hz-20 kHz; 0 bypasses it).', { cc: 81 }));
FX.push(f('fx1.input_res', 'HP RES', 'FX1', 'fx', 'High-pass resonance.', { cc: 82 }));
FX.push(f('fx1.input_distortions_gain', 'GAIN', 'FX1', 'fx', 'Distortion pre-gain.', { cc: 83, follows: 'fx1.algorithm', dynamic: (d) => ({ hidden: fx1Algo(d) === 5 }) }));
FX.push(f('fx1.input_distortions_level', 'LVL', 'FX1', 'fx', 'Distortion level (0 = silence).', { cc: 84, follows: 'fx1.algorithm', dynamic: (d) => ({ hidden: fx1Algo(d) === 5 }) }));
FX.push(f('fx1.input_decimator_rate', 'RATE', 'FX1', 'fx', 'Bit crusher sample rate.', { cc: 83, follows: 'fx1.algorithm', dynamic: (d) => ({ hidden: fx1Algo(d) !== 5 }) }));
FX.push(f('fx1.input_decimator_bit', 'BIT', 'FX1', 'fx', 'Bit crusher bit depth.', { cc: 84, follows: 'fx1.algorithm', dynamic: (d) => ({ hidden: fx1Algo(d) !== 5 }) }));
FX.push(f('fx1.input_mix', 'MIX', 'FX1', 'fx', 'Dry / wet.', { cc: 85 }));
const FX2_TYPES = [[0, 'CHORUS'], [1, 'ENSEMBLE'], [2, 'FLANGER'], [3, 'PHASER'], [4, 'PITCH SHIFTER']];
FX.push(int('fx2.type', 'TYPE', 'FX2', 'fx', { options: FX2_TYPES, cc: 92, ccValue: (v) => v, help: 'FX2: chorus, ensemble (a polyphonic chorus), flanger, barber-pole phaser, granular pitch shifter.' }));
// [type, field, text, CC, help]
const FX2_SLIDERS = [];
for (const [t, pre] of [[0, 'chorus'], [1, 'ensm'], [2, 'flanger']]) {
  FX2_SLIDERS.push([t, `input_${pre}_depth`, 'DEPTH', 87, 'Modulation depth.'], [t, `input_${pre}_speed`, 'SPD', 88, 'Modulation speed.'],
    [t, `input_${pre}_width`, 'WIDTH', 89, 'Stereo width. Screen: 0 (mono) to 100 (left and right inverted).'], [t, `input_${pre}_feedback`, 'FEED', 90, 'Feedback.']);
}
FX2_SLIDERS.push([3, 'input_phaser_speed', 'SPD', 88, 'Sweep speed (upwards with negative values, downwards with positive).'], [3, 'input_phaser_width', 'WIDTH', 89, 'Stereo spread.'],
  [3, 'input_phaser_feedback', 'FEED', 90, 'Phaser feedback.'],
  [4, 'input_pitch_shifter_left_semitones', 'SEMI L', 87, 'Pitch of the left channel, in semitones.'], [4, 'input_pitch_shifter_right_semitones', 'SEMI R', 88, 'Pitch of the right channel, in semitones.'],
  [4, 'input_pitch_shifter_damp', 'DAMP', 89, 'Filter on the effect: high-pass above the middle, low-pass below. Screen: -100 to +100.'], [4, 'input_pitch_shifter_feedback', 'FEED', 90, 'Feedback (the shift repeats).']);
for (const [t, field, text, cc, help] of FX2_SLIDERS) FX.push(f(`fx2.${field}`, text, 'FX2', 'fx', help, { cc, follows: 'fx2.type', dynamic: (d) => ({ hidden: T.get(d, 'fx2.type') !== t }) }));
FX.push(f('fx2.input_mix', 'MIX', 'FX2', 'fx', 'Dry / wet (one for every type).', { cc: 91 }));
const FX3_TYPES = [[0, 'DELAY'], [1, 'PING PONG'], [2, 'LARGE REVERB'], [3, 'SOFT REVERB'], [4, 'CLOUD REVERB']];
FX.push(int('fx3.type', 'TYPE', 'FX3', 'fx', { options: FX3_TYPES, cc: 98, ccValue: (v) => v, help: 'FX3: stereo delay, ping pong, large reverb, soft reverb, cloud (granular) reverb.' }));
FX.push(int('fx3.sync_type', 'Sync', 'FX3', 'fx', { options: [[0, 'FREE'], [1, 'BPM']], help: 'MENU 2, SYNC OPTIONS, FX3: delay times as BPM divisions (delay and ping pong; at most 1 s).' }));
const FX3_SLIDERS = [
  [0, 'input_delay_left_time', 'L', 93, 'Left delay time.'], [0, 'input_delay_right_time', 'R', 94, 'Right delay time.'], [0, 'input_delay_feed', 'FEED', 95, 'Repeats.'],
  [0, 'input_delay_damp', 'DAMP', 96, 'Filter in the feedback: low-pass below the middle, high-pass above. Screen: -100 to +100.'],
  [1, 'input_ping_pong_time', 'TIME', 93, 'Delay time.'], [1, 'input_ping_pong_feed', 'FEED', 95, 'Repeats.'], [1, 'input_ping_pong_damp', 'DAMP', 96, 'Filter in the feedback.'],
  [2, 'input_heavy_reverb_pre', 'PRE', 93, 'Pre-delay.'], [2, 'input_heavy_reverb_size', 'SIZE', 94, 'Room size.'], [2, 'input_heavy_reverb_feed', 'FEED', 95, 'Decay time.'],
  [2, 'input_heavy_reverb_damp', 'DAMP', 96, 'Filter in the feedback.'],
  [3, 'input_light_reverb_pre', 'PRE', 93, 'Pre-delay.'], [3, 'input_light_reverb_size', 'SIZE', 94, 'Room size.'], [3, 'input_light_reverb_feed', 'FEED', 95, 'Decay time.'],
  [3, 'input_light_reverb_damp', 'DAMP', 96, 'Filter in the feedback.'],
  [4, 'input_cloud_reverb_tune', 'TUNE', 93, 'Detuning of each grain.'], [4, 'input_cloud_reverb_size', 'SIZE', 94, 'Grain length.'], [4, 'input_cloud_reverb_feed', 'FEED', 95, 'Feedback.'],
  [4, 'input_cloud_reverb_grains', 'GRAIN', 96, 'Active grains. Screen: -12 to +12 (negative: played backwards).'],
];
for (const [t, field, text, cc, help] of FX3_SLIDERS) FX.push(f(`fx3.${field}`, text, 'FX3', 'fx', help, { cc, follows: 'fx3.type', dynamic: (d) => ({ hidden: T.get(d, 'fx3.type') !== t }) }));
FX.push(f('fx3.input_mix', 'MIX', 'FX3', 'fx', 'Dry / wet (one for every type).', { cc: 97 }));

// ------------------------------------------------------------------ the note sequencer
const SEQ = [
  // CC 99 moves the LENG slider (a float the unit turns into a length); the preset keeps the length itself
  int('sequencer.step_count', 'LENG', 'Sequencer', 'seq', { min: 1, max: 32, help: 'Sequence length, 1-32 (SHIFT on the SQNCR page). Sent with the whole preset (CC 99 moves the slider, not a length).' }),
  f('sequencer.input_divisions', 'DVS', 'Sequencer', 'seq', 'BPM divisions (SHIFT on the SQNCR page).', { cc: 100 }),
  f('sequencer.input_probability', 'PROB', 'Sequencer', 'seq', 'Chance that a step plays (otherwise a rest). Screen: 0-100.', { cc: 101 }),
  f('sequencer.input_swing', 'SWI', 'Sequencer', 'seq', 'Swing (50 on the screen is none).', { cc: 102 }),
  int('sequencer.bpm', 'BPM', 'Sequencer', 'seq', { min: 1, max: 1000, input: 'number', help: 'Tempo (the encoder on the SQNCR page).' }),
];
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
for (let k = 0; k < T.STEPS; k++) {
  const n = `sequencer.note_settings[${k}]`;
  SEQ.push(int(`${n}.octave_index`, `Step ${k + 1} OCV`, 'Steps', 'seq', { min: 0, max: 5, seqLane: 'octave', seqStep: k }));
  SEQ.push(int(`${n}.semitone_index`, `Step ${k + 1} NOTE`, 'Steps', 'seq', { min: 0, max: 11, options: NOTE_NAMES.map((x, i) => [i, x]), seqLane: 'note', seqStep: k }));
  SEQ.push(f(`${n}.gate`, `Step ${k + 1} GATE`, 'Steps', 'seq', 'Gate length. Screen: 0-100; 0 is a rest (REST), 100 ties to the next step (TIE).', { seqLane: 'gate', seqStep: k }));
  SEQ.push(f(`${n}.velocity`, `Step ${k + 1} VEL`, 'Steps', 'seq', 'Velocity, 0-100 on the screen (it moves what MENU 4, VELOCITY sets).', { seqLane: 'velocity', seqStep: k }));
}

// ------------------------------------------------------------------ the modulation sources (MENU)
const TARGETS = [ // the unit's list order: [GenericDestinationLevels field, text]
  ['vco_pitch', 'VCO PITCH - CV'], ['vco1_pitch', 'VCO1 PITCH - CV1'], ['vco2_pitch', 'VCO2 PITCH - CV2'], ['vco_wave', 'VCO WAVE - WAV'],
  ['vco_lvl', 'VCO LEVEL - VCO'], ['vcf_lp_cut', 'VCF LP CUT - CUT'], ['vcf_hp_cut', 'VCF HP CUT - HPF'], ['vcf_lp_res', 'VCF LP RES - RES'],
  ['vcf_eg_lvl', 'VCF EG LVL - EGL'], ['vcf_eg_time', 'VCF EG TIME - VFT'], ['vcf_ffm_lvl', 'VCF FFM LVL - FFM'], ['vca_lvl', 'VCA LVL - VCA'],
  ['vca_eg_time', 'VCA EG TIME - AET'], ['m1_cust1_lvl', 'M1 CUST1 LVL - M11'], ['m1_cust2_lvl', 'M1 CUST2 LVL - M12'], ['m1_cust3_lvl', 'M1 CUST3 LVL - M13'],
  ['m1_rate', 'M1 RATE - M1R'], ['m2_cust1_lvl', 'M2 CUST1 LVL - M21'], ['m2_cust2_lvl', 'M2 CUST2 LVL - M22'], ['m2_cust3_lvl', 'M2 CUST3 LVL - M23'],
  ['m2_rate', 'M2 RATE - M2R'], ['m3_cust1_lvl', 'M3 CUST1 LVL - M31'], ['m3_cust2_lvl', 'M3 CUST2 LVL - M32'], ['m3_cust3_lvl', 'M3 CUST3 LVL - M33'],
  ['m3_rate', 'M3 RATE - M3R'], ['fx1_par1', 'FX1 PAR1 - F11'], ['fx1_par2', 'FX1 PAR2 - F12'], ['fx1_mix', 'FX1 MIX - FX1'], ['fx2_par1', 'FX2 PAR1 - F21'],
  ['fx2_par2', 'FX2 PAR2 - F22'], ['fx2_par3', 'FX2 PAR3 - F23'], ['fx2_par4', 'FX2 PAR4 - F24'], ['fx2_mix', 'FX2 MIX - FX2'], ['fx3_par1', 'FX3 PAR1 - F31'],
  ['fx3_par2', 'FX3 PAR2 - F32'], ['fx3_par3', 'FX3 PAR3 - F33'], ['fx3_par4', 'FX3 PAR4 - F34'], ['fx3_mix', 'FX3 MIX - FX3'], ['seq_div', 'SEQ DI - SDV'],
  ['tempo', 'TEMPO - TEM'],
];
const SOURCES = [['mod_wheel', 'Mod wheel', 'MENU 3, MOD WHEEL'], ['velocity', 'Velocity', 'MENU 4, VELOCITY'], ['aftertouch', 'Aftertouch', 'MENU 5, AFTERTOUCH'],
  ['key_track', 'Key track', 'MENU 6, KEY TRACK'], ['cc2', 'CC2', 'MENU 7, MIDI CC, CC2 TARGET']];
const SRC = [];
for (const [m, name, menu] of SOURCES) {
  for (const [field, text] of TARGETS) {
    SRC.push(f(`${m}.destination_levels.${field}`, text.split(' - ')[1], name, 'sources', `${menu}: how much ${name.toLowerCase()} moves ${text.split(' - ')[0]} (0-100 on the screen).`, { control: 'knob', target: field }));
  }
}
SRC.push(int('pitch_wheel.semitones', 'Range', 'Pitch wheel', 'sources', { min: 1, max: 12, format: (v) => `${v} semitone${v === 1 ? '' : 's'}`, help: 'MENU 8, PITCH WHEEL: the bend range up and down.' }));

// ------------------------------------------------------------------ every other stored value
// The positions the unit's pages keep for their sliders (DEST / LVL of a modulator, the sequencer page's step
// sliders), the slot number, and the fields of older firmware the 4.2.1 descriptors still read (an old preset's
// rates and times come in through them): named, kept as read, shown on their own page.
const MSG_LABEL = { vca_eg: 'Amp EG', vcf_eg: 'Filter EG', modulator1: 'M1', modulator2: 'M2', modulator3: 'M3', fx1: 'FX1', fx2: 'FX2', fx3: 'FX3',
  sequencer: 'Sequencer', key_track: 'Key track' };
const OLD = {
  'input_lfo_rate_old': 'LFO rate of older firmware (4.2.1 uses the newer field).', 'input_random_rate_old': 'Random rate of older firmware.',
  input_destination: 'The DEST slider\'s position (the destination the page shows).', input_level: 'The LVL slider\'s position (the shown destination\'s level).',
  input_param1: 'FX1 parameter of older firmware.', input_param2: 'FX1 parameter of older firmware.', input_ffm: 'FFM of older firmware (now on the SET page).',
  input_damp: 'Damp of older firmware (each FX3 type has its own now).', input_delay_left_time_old: 'Delay time of older firmware.',
  input_delay_right_time_old: 'Delay time of older firmware.', input_ping_pong_time_old: 'Ping pong time of older firmware.',
  input_step_count: 'Length slider of older firmware (the length is kept as a number now).', input_divisions_old: 'Divisions of older firmware.',
  input_step: 'The STEP slider\'s position of older firmware.', step: 'The selected step of older firmware.',
  input_octave: 'The OCV slider\'s position.', input_semitone: 'The NOTE slider\'s position.', input_gate: 'The GATE slider\'s position.',
  input_velocity: 'The VEL slider\'s position.',
};
const covered = new Set();
const OTHER = [int('id', 'Slot', 'Stored', 'other', { min: 0, max: 255, format: (v) => (v <= 255 ? slotName(v) : String(v)), readOnly: true, help: 'The slot the preset came from; Store writes the slot it is stored into.' })];
function addOther(list) {
  for (const p of list) covered.add(p.key);
  covered.add('fx1.type').add('fx1.distortion_type'); // the TYPE list (fx1.algorithm) sets both
  for (const [key, fd] of T.FIELDS) {
    if (covered.has(key) || key === 'name' || key === 'id' || /\[\d+\]/.test(key)) continue;
    const parts = key.split('.');
    const field = parts[parts.length - 1];
    const group = parts[0] === 'key_track' ? 'Key track (older firmware)' : `${MSG_LABEL[parts[0]] || parts[0]} (stored)`;
    const label = field === 'step' ? 'SELECTED STEP' : field.replace(/^input_/, '').replace(/_/g, ' ').toUpperCase();
    const help = OLD[field] || (parts[1] === 'old_destination_levels' ? 'Key track amount of older firmware (4.2.1 uses the 40 targets).' : 'Kept as read.');
    OTHER.push(fd.type === 'f' ? f(key, label, group, 'other', help, { control: 'knob' }) : int(key, label, group, 'other', { help }));
  }
}

export const PARAMS = [...PANEL, ...MODS, ...FX, ...SEQ, ...SRC];
addOther(PARAMS);
PARAMS.push(...OTHER);
const BY_KEY = new Map(PARAMS.map((p) => [p.key, p]));

// ------------------------------------------------------------------ layout
const keysOf = (pred) => PARAMS.filter(pred).map((p) => p.key);
const LAYOUT = [
  { group: 'Analog' },
  { group: 'Envelopes', rows: [{ label: 'FILTER EG', keys: ['vcf_eg.input_attack', 'vcf_eg.input_decay', 'vcf_eg.input_sustain', 'vcf_eg.input_release'] },
    { label: 'AMP EG', keys: ['vca_eg.input_attack', 'vca_eg.input_decay', 'vca_eg.input_sustain', 'vca_eg.input_release'] }] },
  { group: 'SET', rows: [{ label: '', keys: SET.map(([key]) => key) }, { label: '', keys: ['legato', 'glide_mode'] }] },
  { group: 'Mode' }, { group: 'Envelope' }, { group: 'LFO' }, { group: 'Random' }, { group: 'Step' },
  { group: 'Destinations', rows: [{ label: '', keys: keysOf((p) => p.group === 'Destinations' && !/custom\d$/.test(p.key)) }, { label: 'CUSTOM', keys: keysOf((p) => p.group === 'Destinations' && /custom\d$/.test(p.key)) }] },
  { group: 'Custom targets' }, { group: 'M1 step levels' }, { group: 'M2 step levels' }, { group: 'M3 step levels' },
  // each FX as its page: the five sliders of the selected type in a row, the type (and sync) under them
  { group: 'FX1', rows: [{ label: '', keys: keysOf((p) => p.group === 'FX1' && p.control === 'fader') }, { label: '', keys: ['fx1.algorithm'] }] },
  { group: 'FX2', rows: [{ label: '', keys: keysOf((p) => p.group === 'FX2' && p.control === 'fader') }, { label: '', keys: ['fx2.type'] }] },
  { group: 'FX3', rows: [{ label: '', keys: keysOf((p) => p.group === 'FX3' && p.control === 'fader') }, { label: '', keys: ['fx3.type', 'fx3.sync_type'] }] },
  { group: 'Sequencer' }, { group: 'Steps' },
  ...SOURCES.map(([, name]) => ({ group: name })), { group: 'Pitch wheel' },
  { group: 'Stored' }, ...['M1 (stored)', 'M2 (stored)', 'M3 (stored)', 'FX1 (stored)', 'FX3 (stored)', 'Sequencer (stored)', 'Key track (older firmware)'].map((group) => ({ group })),
];
const SECTIONS = [
  { key: 'panel', label: 'Panel' }, { key: 'm1', label: 'M1' }, { key: 'm2', label: 'M2' }, { key: 'm3', label: 'M3' },
  { key: 'fx', label: 'FX' }, { key: 'seq', label: 'Sequencer' }, { key: 'sources', label: 'Mod sources' }, { key: 'other', label: 'Other' },
];
// a card per modulator (a pattern gets every parameter of the object, not the card's)
const stepPattern = (m) => () => ({
  length: T.STEPS, // the # slider sets how many play
  lanes: [{ label: 'Level', kind: 'bar', steps: PARAMS.filter((p) => p.stepOf === m), min: 0, max: 127, zero: 0 }],
});
const seqPattern = ({ data }) => ({
  length: T.STEPS, end: Math.max(1, Math.min(T.STEPS, T.get(data, 'sequencer.step_count') || 1)),
  lanes: [
    { label: 'Note', kind: 'bar', steps: PARAMS.filter((p) => p.seqLane === 'note'), min: 0, max: 11, zero: 0, names: NOTE_NAMES },
    { label: 'Octave', kind: 'bar', steps: PARAMS.filter((p) => p.seqLane === 'octave'), min: 0, max: 5, zero: 0 },
    { label: 'Gate', kind: 'bar', steps: PARAMS.filter((p) => p.seqLane === 'gate'), min: 0, max: 127, zero: 0 },
    { label: 'Velocity', kind: 'bar', steps: PARAMS.filter((p) => p.seqLane === 'velocity'), min: 0, max: 127, zero: 0 },
  ],
});
const GROUP_INFO = {
  Stored: { note: 'Page positions and fields of older firmware, kept as read (the editor does not change them).' },
  Analog: { note: 'The knobs on the left of the panel (VOLUME is global and not part of a preset).' },
  Envelopes: { note: 'The FILTER EG / AMP EG button: the sliders edit an envelope (SHIFT picks which); FILTER TIME and AMP TIME scale them.' },
  SET: { note: 'The SET page and the LEGATO button.' },
  Destinations: { wide: true, note:'DEST and LVL on the modulator page: each destination keeps its own level, whatever the mode.' },
  ...Object.fromEntries([1, 2, 3].map((m) => [`M${m} step levels`, { wide: true, note: 'The step sequencer\'s 32 levels (STEP mode: # steps play, STEP picks one, ->LVL sets it). Sent with the whole preset.', pattern: stepPattern(m) }])),
  Steps: { wide: true, note: 'The note sequencer: note, octave, gate (0 rest, top tie) and velocity of each step. Sent with the whole preset.', pattern: seqPattern },
  'Custom targets': { note: 'Sent with the whole preset (Store).' },
  'Pitch wheel': { note: 'Sent with the whole preset (Store).' },
};
for (const [, name, menu] of SOURCES) GROUP_INFO[name] = { note: `${menu}. Sent with the whole preset (Store).` };

// ------------------------------------------------------------------ messages
/** The live message for a change: its CC, or nothing (values without a CC go with the whole preset). */
export function liveMessages(p, v, data, ctx) {
  const ch = (ctx?.channel ?? 0) & 15;
  if (p.cc == null) return null;
  const val = Math.max(0, Math.min(127, p.ccValue ? p.ccValue(v) : v));
  return [0xb0 | ch, p.cc, val];
}

// the sliders whose CC the unit routes by a mode or type (FUN_0805114c: a modulator's mode, FX1's algorithm, FX2 / FX3 type)
const FOLLOWERS = new Map();
for (const p of PARAMS) if (p.follows) FOLLOWERS.set(p.follows, [...(FOLLOWERS.get(p.follows) || []), p]);
/** A change the Generator page sends after the sound sent before (`from`): a slider the unit's mode or type does not
 *  show sends nothing (its CC would move the shown one); a mode or type change sends its CC, then every slider of the
 *  new mode or type (the unit may hold older values there). */
function changeFrom(p, v, to, ctx, from) {
  if (p.follows) {
    const sw = BY_KEY.get(p.follows);
    if (p.dynamic(to).hidden || sw.get(to) !== sw.get(from)) return [];
  }
  const own = liveMessages(p, v, to, ctx);
  const next = FOLLOWERS.get(p.key);
  if (!own || !next) return own;
  return [own, ...next.filter((q) => !q.dynamic(to).hidden).map((q) => liveMessages(q, q.get(to), to, ctx))];
}

// ------------------------------------------------------------------ the Generator page (queue row 61)
// Parts as the editor's cards: the knobs, envelopes and SET page, each modulator, each effect, the note sequencer,
// each mod source, the pitch wheel; the name is bred. Left alone: the Other tab (the slot, the page positions and the
// fields of older firmware, kept as read) and BPM (typed). The Typhon takes a whole preset only into a memory slot
// (Store), so results go out as the changes, each as its CC (changeFrom); values without a CC are in the result (Edit,
// Store, Save) but not heard until it is stored and loaded on the unit. After a mode or type CC the page waits 20 ms
// before the next CC (the unit routes the sliders' CCs by it; it sets it through a callback whose timing is not known).
const SWITCH_CC = new Set([...MOD_CC.map((c) => c.mode), 86, 92, 98]);
export const GENERATOR = {
  parts: [
    ...['Analog', 'Envelopes', 'SET'].map((g) => ({ key: g.toLowerCase(), label: g, groups: [g] })),
    ...[1, 2, 3].map((m) => ({ key: `m${m}`, label: `M${m}`, sections: [`m${m}`] })),
    ...['FX1', 'FX2', 'FX3'].map((g) => ({ key: g.toLowerCase(), label: g, groups: [g] })),
    { key: 'seq', label: 'Sequencer', sections: ['seq'] },
    ...SOURCES.map(([k, name]) => ({ key: k, label: name, groups: [name] })),
    { key: 'pitch', label: 'Pitch wheel', groups: ['Pitch wheel'] },
  ],
  exclude: (p) => p.section === 'other',
  send: 'params',
  pause: (m) => (m?.length === 3 && (m[0] & 0xf0) === 0xb0 && SWITCH_CC.has(m[1]) ? 20 : 0),
  note: 'Play sends what has a CC. The rest is heard once the preset is stored and loaded on the Typhon: step levels, the sequencer\'s notes and length, mod source amounts, custom targets, sync and the pitch wheel range.',
};

/** A neutral preset the unit takes (every field present, 32 steps and notes): both VCOs through an open filter, the
 *  amp envelope sustained, the modulators in LFO mode with no destination, the effects dry, 16 sequencer steps. */
export function initPreset(id = 0) {
  const d = T.complete(T.emptyModel(id));
  T.setName(d, 'INITIAL');
  const set = (key, v) => T.set(d, key, Math.fround(v));
  for (const [k, v] of Object.entries({ 'vcf.input_cutoff': 1, 'settings.input_vco_levels': 1, 'settings.input_vca_level': 1, 'vca_eg.input_sustain': 1,
    'vcf_eg.input_sustain': 1, 'vca_eg.input_time': 0.5, 'vcf_eg.input_time': 0.5, 'vcf_eg.input_decay': 0.5, 'vca_eg.input_release': 0.2,
    'vcf_eg.input_release': 0.2, 'fx1.input_distortions_level': 1, 'fx2.input_chorus_depth': 0.5, 'fx2.input_chorus_speed': 0.5, 'fx3.input_delay_left_time': 0.5,
    'fx3.input_delay_right_time': 0.5, 'fx3.input_ping_pong_time': 0.5, 'sequencer.input_swing': 0.5, 'sequencer.input_probability': 1, 'sequencer.input_divisions': 0.5 })) set(k, v);
  for (let m = 1; m <= 3; m++) {
    T.set(d, `modulator${m}.mode`, 1);
    set(`modulator${m}.input_lfo_rate`, 0.5);
    for (const [field] of DESTS) set(`modulator${m}.destination_inputs.${field}`, 0.5); // the middle: no modulation (LVL 0)
  }
  T.set(d, 'sequencer.bpm', 120);
  T.set(d, 'sequencer.step_count', 16);
  for (let k = 0; k < T.STEPS; k++) { set(`sequencer.note_settings[${k}].gate`, 0.5); set(`sequencer.note_settings[${k}].velocity`, 1); T.set(d, `sequencer.note_settings[${k}].octave_index`, 2); }
  T.set(d, 'pitch_wheel.semitones', 2);
  return d;
}
/** What Store sends: the preset as it is when the unit takes it, else made complete (T.complete). */
const importable = (data) => (T.importIssues(data).length ? T.complete(data) : Uint8Array.from(data));

// ------------------------------------------------------------------ the presets of the unit
/** Select a preset on the unit: CC 0 = bank 0-3, then program 0-63 (0x0805A9F8, 0x0805AA24; both only with PC IN on). */
const recall = (bank, i, ctx) => { const ch = (ctx?.channel ?? 0) & 15; return [[0xb0 | ch, 0, bank], [0xc0 | ch, i]]; };
const readSlot = (api, slot) => api.request(T.requestFrame(slot), (raw) => raw?.[6] === T.CMD.export && T.frameSlot(raw) === slot, (raw) => T.decodeFrame(raw).data);
const PRESET_SLOTS = {
  label: 'Presets',
  banks: BANKS.map((b, i) => [i, `Bank ${b}`]),
  count: 64,
  slotLabel: (bank, i) => `${BANKS[bank]}${i + 1}`,
  needs: 'reply',
  fetch: async (api, bank, i) => { const d = await readSlot(api, bank * 64 + i); await api.send(recall(bank, i, api.ctx)); return d; },
  fetchName: async (api, bank, i) => T.getName(await readSlot(api, bank * 64 + i)),
  recall,
  name: (d) => T.getName(d),
  store: (bank, i, ctx, data) => {
    const d = importable(data);
    T.set(d, 'id', bank * 64 + i);
    return T.encodeFrame(d, T.CMD.import);
  },
  writable: () => true,
  note: () => 'Read names reads the bank (64 requests). Edit reads a preset and selects it on the Typhon (PC IN must be ENABLED there). Store writes the editor\'s preset to the slot (the Typhon answers when it is saved). Play it to hear it.',
};

// ------------------------------------------------------------------ demo mode: a Typhon in memory
function simulate() {
  const st = { slots: Array.from({ length: 256 }, (_, i) => { const d = initPreset(i); T.setName(d, FACTORY_NAMES[i]); T.set(d, 'vcf.input_cutoff', ((i * 37) % 128) / 127); return d; }), current: initPreset(0), selected: null };
  let bankNo = 0; // CC 0: 0-3 (4 is taken as 3), kept until the next one
  const ccMap = new Map();
  for (const p of PARAMS) if (p.cc != null && !p.dynamic && !ccMap.has(p.cc)) ccMap.set(p.cc, p);
  return {
    state: st,
    handle(b) {
      if ((b[0] & 0xf0) === 0xc0) {
        if (b[1] < 64) { st.selected = bankNo * 64 + b[1]; st.current = Uint8Array.from(st.slots[st.selected]); }
        return null;
      }
      if ((b[0] & 0xf0) === 0xb0) {
        if (b[1] === 0) { if (b[2] < 5) bankNo = Math.min(3, b[2]); return null; }
        const p = ccMap.get(b[1]);
        if (p && p.control) p.set(st.current, Math.round(b[2]));
        return null;
      }
      if (b[0] !== 0xf0 || !T.HEADER.every((x, i) => b[i] === x)) return null;
      if (b[6] === T.CMD.request && b.length === 12) {
        const slot = b[7] | (b[8] << 4) | (b[9] << 8) | (b[10] << 12);
        if (slot > 255) return [[...T.HEADER, T.CMD.nack, 0xf7]];
        const d = Uint8Array.from(st.slots[slot]);
        T.set(d, 'id', slot);
        return [T.encodeFrame(d, T.CMD.export)];
      }
      if (T.isFrame(b) && b[6] === T.CMD.import) {
        try {
          const { data } = T.decodeFrame(b);
          const slot = T.get(data, 'id');
          if (slot > 255 || T.importIssues(data).length) return [[...T.HEADER, T.CMD.importFailed, 0xf7]];
          st.slots[slot] = data;
          return [[...T.HEADER, T.CMD.imported, 0xf7]];
        } catch { return [[...T.HEADER, T.CMD.importFailed, 0xf7]]; }
      }
      return null;
    },
  };
}

// ------------------------------------------------------------------ connection
// USB (firmware 4.x: a USB MIDI port named Typhon) and the DIN sockets both carry everything.
function link({ output = '', input = '' } = {}) {
  if (/typhon/i.test(output) || /typhon/i.test(input)) return { key: 'usb', label: 'USB (Typhon)', short: 'USB', can: ['sysex', 'cc', 'pc', 'notes', 'reply'], note: 'USB: every message, both ways.' };
  return { key: 'din', label: `MIDI ("${output}")`, short: 'DIN', can: ['sysex', 'cc', 'pc', 'notes', 'reply'], note: 'MIDI IN and OUT: every message, both ways (presets are larger over DIN: about 2-3 s each).' };
}

const TR = typhonTranslator();
const frameLabel = (data) => { const s = T.get(data, 'id'); return s <= 255 ? slotName(s) : `Slot ${s}`; };

/** The device test: preset A1 read twice, the same bytes, every value inside its range. */
async function readTwice(t) {
  const { outOfRange } = await import('../generic/selftest.js');
  const t0 = performance.now(), a = await readSlot(t.api, 0), ms = Math.round(performance.now() - t0), b = await readSlot(t.api, 0);
  if (a.length !== b.length || a.some((x, i) => x !== b[i])) return { status: 'fail', detail: 'the two reads differ' };
  const bad = outOfRange({ params: PARAMS }, a, t.ctx);
  const text = `"${T.getName(a)}" read twice, the same, ${ms} ms`;
  return bad.length ? { status: 'warn', detail: `${text}. ${bad.length} values out of range`, data: bad.slice(0, 20) } : { status: 'pass', detail: `${text}, all values in range` };
}

export default {
  simulate,
  unitSetup: [
    { name: 'CC IN', value: 'ENABLED', where: 'Push the encoder (menu), GLOBAL SETTINGS, MIDI CC', need: 'live changes.', required: true, more: 'On firmware 3: menu, MIDI CC, CC ENABLED (it covers the program changes too).' },
    { name: 'PC IN', value: 'ENABLED', where: 'Push the encoder (menu), GLOBAL SETTINGS, MIDI PC', need: 'selecting presets.', required: true, more: 'Play, and a double-click in the list, send the bank and a program change. The Typhon ignores them when PC IN is off.' },
    { name: 'MIDI CHANNELS INPUT', value: 'The channel selected here, or ALL', where: 'Push the encoder (menu), GLOBAL SETTINGS, MIDI CHANNELS', need: 'live changes, selecting presets.', required: true },
  ],
  selfTests: [
    { key: 'read', label: 'Read preset A1 twice and compare', writes: false, run: readTwice },
    ...personTests({
      unit: 'Typhon', cutoff: BY_KEY.get('vcf.input_cutoff').cc, recall: (i, ctx) => recall(0, i, ctx), shows: 'Does the screen of the Typhon show preset A2 now?',
      channel: 'menu, GLOBAL SETTINGS, MIDI CHANNELS, INPUT.', ccIn: 'menu, GLOBAL SETTINGS, MIDI CC, CC IN ENABLED.', ccOut: 'menu, GLOBAL SETTINGS, MIDI CC, CC OUT ENABLED.', pcIn: 'menu, GLOBAL SETTINGS, MIDI PC, PC IN ENABLED.',
    }),
  ],
  coverage: 'Edits the Typhon presets: analog knobs, both envelopes, the SET page, three modulators, three effects, the note sequencer and the modulation amounts on all 40 targets. Reads, selects and stores the 256 presets. Checked with its own firmware in an emulator, not on hardware.',
  sysex: { manufacturer: [0x00, 0x21, 0x35], deviceIdDefault: 0 },
  minGap: 20,
  // Measure speed (generic/speedtest.js): requests only (its edit buffer cannot be read, and its preset writes go to
  // flash): preset A1 asked for in bursts, its answer timed
  speedTest: { read: { needs: 'reply', probe: { label: 'preset A1 request', bytes: () => T.requestFrame(0), match: (raw) => raw?.[6] === T.CMD.export && T.frameSlot(raw) === 0 } } },
  link,
  recognise: T.isFrame,
  isOwn: (raw) => raw?.[0] === 0xf0 && T.HEADER.every((x, i) => raw[i] === x),
  isRequest: (raw) => raw?.length === 12 && T.HEADER.every((x, i) => raw[i] === x) && raw[6] === T.CMD.request,
  deviceIds: ['dreadbox-typhon'],
  describe: (raw) => {
    if (!raw || raw[0] !== 0xf0 || !T.HEADER.every((x, i) => raw[i] === x)) return null;
    if (raw[6] === T.CMD.request && raw.length === 12) return `Typhon preset request ${slotName(raw[7] | (raw[8] << 4))}`;
    const rep = T.replyOf(raw);
    if (rep != null) return { [T.CMD.nack]: 'Typhon: no such preset', [T.CMD.imported]: 'Typhon: preset saved', [T.CMD.importFailed]: 'Typhon: preset not saved', 1: 'Typhon connected (codec 1)', 14: 'Typhon connected (codec 2)' }[rep] ?? `Typhon reply ${rep}`;
    if (!T.isFrame(raw)) return 'Typhon message';
    try {
      const { data } = T.decodeFrame(raw);
      return `Typhon preset ${frameLabel(data)} "${T.getName(data)}" (${raw[6] === T.CMD.export ? 'from the unit' : 'to store'})`;
    } catch { return 'Typhon preset (unreadable)'; }
  },
  libraryItems: (msgs) => msgs.flatMap((m, i) => {
    if (!T.isFrame(m)) return [];
    try {
      const { data } = T.decodeFrame(m);
      return [{ key: String(i), label: frameLabel(data), name: T.getName(data), object: 'preset', data, msgs: [m] }];
    } catch { return [{ key: String(i), label: `Message ${i + 1}`, name: '', msgs: [m] }]; }
  }),
  objects: [
    {
      key: 'preset', page: 'Preset', icon: '◆', label: 'Preset', size: T.MODEL_SIZE,
      init: () => initPreset(0), params: PARAMS, cols: 4, layout: LAYOUT, sections: SECTIONS, groupInfo: GROUP_INFO,
      name: (d) => T.getName(d),
      nameField: {
        length: 7, chars: T.NAME_CHARS + '0', upper: true,
        get: (d) => T.getName(d),
        set: (d, s) => { const x = Uint8Array.from(d); T.setName(x, s); return x; },
        help: 'Capitals, digits and / - + % * . ? _ (the unit\'s SAVE page takes 7); stored with the preset',
      },
      sendParam: (p, v, data, ctx, from) => (from ? changeFrom : liveMessages)(BY_KEY.get(p.key) || p, v, data, ctx, from),
      toSyx: (data) => T.encodeFrame(importable(data), T.CMD.import),
      fromSyx: (msgs) => { for (const m of msgs) { if (T.isFrame(m)) { try { return T.decodeFrame(m).data; } catch { /* next */ } } } return null; },
      slots: PRESET_SLOTS,
      generator: GENERATOR,
      toCommon: (d) => TR.toCommon(d),
      fromCommon: (c, base) => TR.fromCommon(c, base),
    },
  ],
  requests: [
    { label: 'Preset A1', bytes: () => T.requestFrame(0), needs: 'reply' },
  ],
  // Branch Library "Complete dump": the 256 presets, one request each (as Dreadbox's preset manager backs them up)
  fullDump: Array.from({ length: 256 }, (_, i) => ({
    label: `Preset ${slotName(i)}`, bytes: () => T.requestFrame(i), expect: 1, timeout: 10000, seconds: 0.5,
    accept: (raw) => raw?.[6] === T.CMD.export && T.frameSlot(raw) === i,
    entry: `Bank ${BANKS[i >> 6]}`,
  })),
};

export const _test = { KNOBS, MOD_CC, DESTS, TARGETS, LAYOUT, BY_KEY, link, simulate, customTargets, stepPattern, FOLLOWERS, changeFrom, SWITCH_CC };
