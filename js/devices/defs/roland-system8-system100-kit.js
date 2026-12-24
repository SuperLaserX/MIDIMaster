// SYSTEM-100 PLUG-OUT: the modules of the instrument, their jacks, and what a patch keeps of the cords.
//
// A patch keeps one value for each of the 15 inputs (0: no cord, 1-14: the output plugged in; the ROUTING values of the
// Patch page) and one colour for each cord in CABLE COLOR A and B: 15 nibbles, nibble k (0: the lowest of A, 8-14 in B)
// for the cord in input k of INPUTS, which is the order of the plugin's patch field, not that of the patch values
// (docs/devices/roland-system8.md, "The Modules page"). The 16th nibble is spare. The unit keeps the colours and
// shows none.
import { readParam } from '../../core/model/memmap.js';

/** The inputs in the order of the colour nibbles: [jack id, the patch value's key]. */
export const INPUTS = [
  ['lfo1.cv', 'lfo_1_ext_cv_in'], ['lfo2.cv', 'lfo_2_ext_cv_in'], ['sh.ext', 's_h_ext_in'], ['glide.in', 'glide_in'],
  ['vco1.cv', 'vco_1_ext_cv_in'], ['vco2.sync', 'vco_2_sync_in'], ['ring.in', 'ring_mod_in'], ['mix.ext', 'audio_mixer_ext_in'],
  ['fenv.gate', 'vcf_adsr_gate_in'], ['vcf.lfo', 'vcf_lfo_in'], ['vcf.adsr', 'vcf_adsr_in'], ['aenv.gate', 'vca_adsr_gate_in'],
  ['vca.adsr', 'vca_adsr_in'], ['fx.lfo', 'phaser_lfo_in'], ['fx.manual', 'phaser_manual_in'],
].map(([id, key], n) => ({ id, key, n }));
/** The outputs by the value an input keeps (1-14; 0 is no cord). */
export const OUTPUTS = [null, 'porta.out', 'lfo1.out', 'lfo2.out', 'sh.out', 'sh.clk', 'vco1.out', 'vco1.syncout', 'vco2.out', 'vco2.syncout', 'ring.out', 'noise.out', 'mix.out', 'fenv.out', 'aenv.out'];
/** What an input gets while no cord is in it: the output connected inside the instrument (by its value), or a few words. */
export const INSIDE = {
  'vco1.cv': 8, 'vco2.sync': 7, 'ring.in': 6, 'mix.ext': 10, 'vcf.lfo': 2, 'vcf.adsr': 13, 'vca.adsr': 14,
  'glide.in': 'its own envelope', 'fenv.gate': 'the choice of ADSR Trig', 'aenv.gate': 'the choice of ADSR Trig', 'fx.lfo': 'the phaser\'s own LFO',
};
export const COLORS = ['Steel blue', 'Blue', 'Green', 'Purple', 'Red', 'Lavender', 'Yellow', 'Grey', 'Teal', 'Indigo', 'Dark green', 'Pink', 'Orange', 'Cyan', 'Violet'];
export const COLOR_KEYS = ['cable_color_a', 'cable_color_b'];

// a module's controls: stack (a column of lists), f (faders: [key, label?]), under (lists under the faders), line (lists
// side by side); a label is given where the unit's own is too long for a fader ("SampleTime") or repeats the module
const J = (id, name, full) => ({ id, name, ...(full ? { full } : {}) });
const ADSR = (k) => [[`${k}_attack`, 'A'], [`${k}_decay`, 'D'], [`${k}_sustain`, 'S'], [`${k}_release`, 'R']];
export const ROWS = [
  { jacks: 'bottom', modules: [
    { id: 'sh', title: 'S&H', f: [['s_h_sample_time', 'Sample Time'], ['s_h_lag']], under: [['s_h_mode']], ins: [J('sh.ext', 'EXT IN')], outs: [J('sh.out', 'OUT'), J('sh.clk', 'CLK OUT')] },
    { id: 'lfo1', title: 'LFO-1', f: [['lfo_1_frequency'], ['lfo_1_frequency_offset'], ['lfo_1_ext_cv_gain', 'Ext CV Gain']], under: [['lfo_1_waveform']], ins: [J('lfo1.cv', 'EXT CV IN')], outs: [J('lfo1.out', 'OUT')] },
    { id: 'vco1', title: 'VCO-1', stack: [['vco_1_range'], ['vco_1_waveform'], ['vco_1_pw_source']], f: [['vco_1_pulse_width'], ['vco_1_ext_cv']], ins: [J('vco1.cv', 'EXT CV IN')], outs: [J('vco1.out', 'OUT'), J('vco1.syncout', 'SYNC OUT')] },
    { id: 'mix', title: 'AUDIO MIXER', f: [['audio_mixer_vco_1'], ['audio_mixer_vco_2'], ['audio_mixer_ring_mod'], ['audio_mixer_noise']], ins: [J('mix.ext', 'EXT IN')], outs: [J('mix.out', 'OUT')] },
    { id: 'vcf', title: 'VCF', f: [['hpf_cutoff_frequency'], ['vcf_cutoff_frequency'], ['vcf_resonance'], ['vcf_lfo', 'LFO'], ['vcf_adsr'], ['vcf_kybd_cv']], ins: [J('vcf.lfo', 'LFO IN'), J('vcf.adsr', 'ADSR IN')], outs: [] },
    { id: 'vca', title: 'VCA', f: [['vca_initial_gain'], ['vca_adsr'], ['vca_lfo', 'LFO'], ['vca_tone', 'Tone']], ins: [J('vca.adsr', 'ADSR IN')], outs: [] },
    { id: 'fx', title: 'EFFECT', f: [['phaser'], ['efx_reverb_level', 'Reverb'], ['efx_delay_level', 'Delay'], ['efx_delay_time', 'Delay Time']], ins: [J('fx.lfo', 'LFO IN', 'PHASER LFO IN'), J('fx.manual', 'MANUAL IN', 'PHASER MANUAL IN')], outs: [] },
  ] },
  { jacks: 'top', modules: [
    { id: 'porta', title: 'PORTAMENTO', f: [['portamento']], ins: [], outs: [J('porta.out', 'KYBD CV OUT', 'KYBD CV OUT')] },
    { id: 'lfo2', title: 'LFO-2', f: [['lfo_2_frequency'], ['lfo_2_frequency_offset', 'Freq Ofst'], ['lfo_2_ext_cv_gain', 'Ext CV Gain']], under: [['lfo_2_waveform']], ins: [J('lfo2.cv', 'EXT CV IN')], outs: [J('lfo2.out', 'OUT')] },
    { id: 'glide', title: 'GLIDE / LFO', f: [['glide'], ['vco_lfo']], under: [['vco_destination_glide_lfo']], ins: [J('glide.in', 'GLIDE IN', 'GLIDE IN')], outs: [] },
    { id: 'vco2', title: 'VCO-2', stack: [['vco_2_range'], ['vco_2_waveform'], ['vco_2_pw_source'], ['vco_2_sync_type']], f: [['vco_2_coarse_tuning'], ['vco_2_fine_tuning'], ['vco_2_pulse_width']], under: [['vco_2_sync']], ins: [J('vco2.sync', 'SYNC IN')], outs: [J('vco2.out', 'OUT'), J('vco2.syncout', 'SYNC OUT')] },
    { id: 'ring', title: 'RING MOD', ins: [J('ring.in', 'IN')], outs: [J('ring.out', 'OUT')] },
    { id: 'noise', title: 'NOISE', stack: [['noise_generator']], ins: [], outs: [J('noise.out', 'OUT')] },
    { id: 'fenv', title: 'VCF ADSR', f: ADSR('vcf_adsr'), ins: [J('fenv.gate', 'GATE IN')], outs: [J('fenv.out', 'OUT')] },
    { id: 'trig', title: 'ADSR', stack: [['adsr_trig', 'Trig']], ins: [], outs: [] },
    { id: 'aenv', title: 'VCA ADSR', f: ADSR('vca_adsr'), ins: [J('aenv.gate', 'GATE IN')], outs: [J('aenv.out', 'OUT')] },
  ] },
  { jacks: null, modules: [
    { id: 'control', title: 'CONTROL', line: [['patch_level', 'Patch Level'], ['key_asgn'], ['bend_range', 'Bend Range'], ['octave', 'Octave'], ['key_hold', 'Key Hold'], ['tempo_sync', 'Tempo Sync']] },
    { id: 'arp', title: 'ARPEGGIO', line: [['arpeggio', 'Arpeggio'], ['arp_type', 'Type'], ['arp_step', 'Step'], ['scatter_type', 'Scatter Type'], ['scatter_depth', 'Scatter Depth']] },
  ] },
];
export const KIT = { label: 'SYSTEM-100 modules', rows: ROWS };
/** The keys of the values the page shows as controls. */
export const CONTROL_KEYS = ROWS.flatMap((r) => r.modules.flatMap((m) => ['f', 'under', 'stack', 'line'].flatMap((k) => (m[k] || []).map(([key]) => key))));

const IN = new Map(INPUTS.map((x) => [x.id, x]));
export const inputOf = (id) => IN.get(id) || null;
export const valueOf = (outId) => OUTPUTS.indexOf(outId);

/** The cords of a patch: [{ from, to, color }]. P: Map of the editor's parameters by key. */
export function cordsOf(data, P) {
  return INPUTS.flatMap(({ id, key, n }) => { const v = readParam(data, P.get(key)); return OUTPUTS[v] ? [{ from: OUTPUTS[v], to: id, color: colorOf(data, P, n) }] : []; });
}
/** The connections inside the instrument: [{ from, to }]. */
export const normals = () => Object.entries(INSIDE).filter(([, v]) => typeof v === 'number').map(([to, v]) => ({ from: OUTPUTS[v], to }));

const word = (data, P, i) => readParam(data, P.get(COLOR_KEYS[i])) >>> 0;
/** The colour (0-14) of the cord in input n. A patch may hold 15 in a nibble (other software's leftovers): shown as 0. */
export function colorOf(data, P, n) { const c = (word(data, P, n >> 3) >>> ((n & 7) * 4)) & 15; return c > 14 ? 0 : c; }
/** The change that gives the cord in input n colour c: { key, value } of CABLE COLOR A or B (the value as the editor's parameter takes it). */
export function colorEdit(data, P, n, c) {
  const i = n >> 3, sh = (n & 7) * 4, w = ((word(data, P, i) & ~(15 << sh)) | ((c & 15) << sh)) >>> 0;
  return { key: COLOR_KEYS[i], value: P.get(COLOR_KEYS[i]).signed ? w | 0 : w };
}
