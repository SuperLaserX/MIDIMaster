// Korg multi/poly: the Performance and Program data the editor keeps: the shared model (korg-cp-model.js) with the
// multi/poly's voice, its two own effects and a starting sound of the editor's own (no DOM).
//
// The starting sound is not one of the unit's: it is the modwave's Init Performance (the same messages, defaults and
// effects) in the shape the multi/poly's program gives a sound: four layers of one Program each and the Reverb Bus; a
// voice of four oscillators, noise and ring modulator, two filters, 15 voice modulators in a fixed order. The new values
// are the defaults its program's constructors set (run in the emulator, docs/devices/korg-multipoly.md).

import * as PB from './korg-modwave-pb.js';
import './korg-multipoly-schema.js';
import { createModel } from './korg-cp-model.js';
import { FX, MEMBER, INIT_PERFORMANCE, INIT_INFO, STEPS } from './korg-modwave-init.js';
import { CODES } from './korg-modwave-keys.js';
import { MP_DESC, MP_INT } from './korg-multipoly-params.js';

export const VOICE = 'MpxModel';
export const LAYERS = ['A', 'B', 'C', 'D'];
export const PRODUCT = 'Mpx'; // its code in the program's product table [inferred for a file's ObjectInfo]
const VOICE_UUID = '4b6f726700000000000700000f000000'; // a patch of this voice
const FACTORY_WAVE = 'bf82209aa51211ea91cc3c15c2eb0a14'; // the wavetable a new Digital oscillator has
const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const toB64 = (b) => btoa(String.fromCharCode(...b));
const unhex = (s) => Uint8Array.from(s.match(/../g), (x) => parseInt(x, 16));

// the voice modulators in their order: [name, the modwave's modulator it starts from]
export const MODULATORS = [
  ['Filter A Key Track', 0], ['Filter B Key Track', 0], ['Amp Key Track', 1], ['Filter A Envelope', 2], ['Filter B Envelope', 2],
  ['Pitch Envelope', 3], ['Filter A LFO', 5], ['Filter B LFO', 5], ['Amp LFO', 6], ['Pitch LFO', 9], ['PW/Morph LFO', 7],
  ['Mod Processor 1', 10], ['Mod Processor 2', 11], ['Mod Processor 3', 10], ['Mod Processor 4', 11],
];

// ------------------------------------------------------------------ messages from plain values
/** A value as a parameter message holds it (0 and off are left out). */
const val = (type, v) => PB.create(type, { ...(v ? { value: v } : {}), modulation_list: PB.create('ModulationList') });
/** A message from {field: a number (its parameter), a nested object, or bytes}. */
function build(type, fields) {
  const m = PB.create(type);
  const t = PB.table(type).byName;
  for (const [name, v] of Object.entries(fields)) {
    const f = t.get(name);
    if (!f) throw new Error(`${type} has no ${name}`);
    const one = (x) => {
      if (f.type !== 'msg') return x;
      if (x && x.$t) return x;
      if (x && typeof x === 'object') return build(f.ref, x);
      return val(f.ref, f.ref === 'BoolParameter' ? !!x : x);
    };
    m[name] = f.rep ? v.map(one) : one(v);
  }
  return m;
}

// ------------------------------------------------------------------ its own effects
export const FX_TYPES = {
  '4b6f7267000000000008000063000000': 'VintageDistortionEffect',
  '4b6f7267000000000008000042000000': 'RotarySpeakerEffect',
};
const ON = { enable: 1, wet_dry_signed_percent: 100 };
// the values its program's constructors give; the rotors' speeds and times are 0 there, so those here are the editor's
// own (slow and fast speeds of a common rotary cabinet)
const ROTOR = (slow, fast) => ({
  slow_speed_hz: slow, fast_speed_hz: fast, acceleration: 50, deceleration: 50, start_acceleration: 50, stop_deceleration: 50,
  stop_at_stop_phase_enable: 0, stop_phase_degrees: 0, mic_distance: 50, mic_spread_degrees: 90,
});
const FX_DATA = {
  VintageDistortionEffect: { common: ON, input_trim_percent: 100, type: 0, drive: 5, tone: 5, output_level: 5 },
  RotarySpeakerEffect: {
    common: ON,
    amp: { expression_minimum_percent: 57, expression: 65, type: 0, gain: 35, tone_bass_db: 2, tone_middle_db: 0, tone_treble_db: 3, output_level_percent: 24, expression_modulation_mode: 2 },
    rotary: { enable: 1, off_output: 1, wet_dry_percent: 100, mode_switch: 0, speed_switch: 0, fast_overrides_stop: 1, horn_rotor_balance_percent: 50,
      speaker_simulation_enable: 1, speaker_simulation_type: 0, horn: ROTOR(0.8, 6.8), rotor: ROTOR(0.7, 5.9) },
  },
};
const fxInit = { ...FX };
for (const [uuid, type] of Object.entries(FX_TYPES)) {
  fxInit[uuid] = toB64(PB.encode(PB.create('Effect', { type_uuid: unhex(uuid), data: PB.encode(build(type, FX_DATA[type])) })));
}

// ------------------------------------------------------------------ the voice
/** An oscillator as its program makes one: Classic, a Saw. */
function oscillator(pitch, on) {
  return build('Mpx.MpxOscillator', {
    osc_type: 1,
    pitch: PB.clone(pitch),
    va_osc: { waveform: 0, morph_percent: 50, waveform_blend_percent: 50, detune_cents: 12.5, second_saw_level_percent: 100 },
    digital_osc: {
      wave_table_osc_common: { wave_table_a_uuid: unhex(FACTORY_WAVE), position_percent: 0, position_interpolation_width_percent: 100 },
      morph_type: 0, morph_amount_percent: 0,
    },
    wave_shaper: { shape: 0, gain: 50, offset: 0, lpf: 23999, anti_derivative_sw: 0, oscillator_type: 0, pwm: 50 },
    mpx_osc_common: { enablement: on, level_percent: 100, invert: 0, pan_percent: 0, a_b_balance_percent: 0 },
  });
}
const mixer = { enablement: 0, level_percent: 100, invert: 0, pan_percent: 0, a_b_balance_percent: 0 };

/** The voice of a modwave patch as a multi/poly one. */
function voiceOf(dwx) {
  const number = (name) => 20000 + MODULATORS.findIndex((m) => m[0] === name);
  /** A built-in route's source: the modulator of that name. */
  const route = (mod, name) => { mod.modulation.source.type = number(name); };
  const common = PB.clone(dwx.common);
  common.enable_half_damper = val('BoolParameter', false);
  common.voice_variation_settings = build(PB.table('VoiceModelPatchCommon').byName.get('voice_variation_settings').ref, {
    master_percent: 0, pitch_percent: 100, oscillator_percent: 100, filter_percent: 100, amp_percent: 100, envelope_percent: 100, lfo_percent: 100,
    portamento_percent: 100, key_tracking_percent: 100,
  });
  common.voice_modulator = MODULATORS.map(([name, from]) => {
    const m = PB.clone(dwx.common.voice_modulator[from]);
    m.name = name;
    if (m.adsr) { // the multi/poly's envelopes are of the analog type (times from 1 ms, curves to a tenth)
      const eg = m.adsr;
      delete m.adsr;
      for (const k of ['attack_time_secs', 'decay_time_secs', 'release_time_secs']) if (!(eg[k].value >= 0.001)) eg[k].value = 0.001;
      m.analog_adsr = eg;
      m.$o = [];
    }
    return m;
  });
  const filter = (id) => {
    const f = PB.create('Filter', { enable: val('BoolParameter', true), mpoly_low_pass_filter: PB.create('FourPoleLadder', { common: PB.clone(dwx.filter.polysix_filter.common) }) });
    const c = f.mpoly_low_pass_filter.common;
    route(c.frequency_key_track_modulation, `Filter ${id} Key Track`);
    route(c.frequency_eg_modulation, `Filter ${id} Envelope`);
    route(c.frequency_lfo_modulation, `Filter ${id} LFO`);
    return f;
  };
  const pitch = PB.clone(dwx.pitch);
  route(pitch.tune_lfo_modulation, 'Pitch LFO');
  route(pitch.tune_eg_modulation, 'Pitch Envelope');
  pitch.portamento.key_gated = val('BoolParameter', false);
  pitch.portamento.type = val('IntParameter', 2);
  pitch.portamento.time_secs = val('FloatParameter', 0.5);
  const amp = PB.clone(dwx.amp);
  route(amp.level_key_track_modulation, 'Amp Key Track');
  route(amp.level_lfo_modulation, 'Amp LFO');
  const eg = PB.clone(dwx.amp_eg);
  if (!(eg.attack_time_secs.value >= 0.001)) eg.attack_time_secs = val('FloatParameter', 0.001);
  const oscPitch = dwx.oscillator1.pitch;
  return PB.create(VOICE, {
    common, oversampling: 4, pitch, amp, amp_eg: eg,
    osc: build('Mpx.MpxOsc', {
      oscillator: [0, 1, 2, 3].map((i) => oscillator(oscPitch, i === 0)),
      noise: { mpx_osc_common: { ...mixer }, saturation_percent: 0, lpf_cutoff_hz: 23999, source: 0 },
      ring_mod: { mpx_osc_common: { ...mixer }, carrier_osc: 1, mod_osc: 0, mod_osc_noise_balance_percent: 0 },
      sync: { enable: 0, routing_mode: 0, sync_on_1_2: 1, sync_on_3_4: 1 },
      xmod: { enable: 0, routing_mode: 0, osc_noise_balance_percent_1: 0, amount_cents_1: 0, osc_noise_balance_percent_2: 0, amount_cents_2: 0 },
      is_stereo: 0, detune_cents: 0, drift_range_cents: 3.5,
    }),
    filter: PB.create('FilterMatrix', { routing: 0, filter: [filter('A'), filter('B')] }),
    filter_mod: build('Mpx.MpxFilterMod', { filter_mod: [0, 1].map(() => ({ source_osc: 0, osc_noise_balance_percent: 0, amount_cents: 0 })) }),
    drive: build('Mpx.MpxDrive', { drive_amount_percent: 0 }),
    multi_lane_step_sequencer: PB.clone(dwx.multi_lane_step_sequencer),
  });
}

function init() {
  const perf = PB.decode(b64(INIT_PERFORMANCE), 'Performance');
  const aux = perf.track[2];
  const layer = perf.track[0];
  const it = layer.instrument_track;
  for (const s of it.common.send || []) if (s.target_signal) s.target_signal.index = LAYERS.length; // the Reverb Bus is the track after the layers
  const prog = it.Program;
  const patch = prog.patch[0];
  const voice = voiceOf(PB.decode(patch.data, 'DwxModel'));
  patch.name = 'Patch';
  patch.type_uuid = unhex(VOICE_UUID);
  patch.data = PB.encode(voice);
  prog.name = 'Init Program';
  perf.track = [...LAYERS.map((L, i) => {
    const t = PB.clone(layer);
    t.name = `Layer ${L}`;
    if (i) delete t.instrument_track.common.enable_track.value; // layer A plays, the others wait
    return t;
  }), aux];
  perf.name = 'Init Performance';
  delete perf.panel_state;
  delete perf.product_specific_params;
  const info = (name) => {
    const o = PB.decode(b64(INIT_INFO), 'ObjectInfo');
    return PB.encode(PB.create('ObjectInfo', { name, instrument_main_category: o.instrument_main_category?.slice() ?? ['User', 'None'], product: PRODUCT }));
  };
  return { perf: PB.encode(perf), info: info(perf.name), prog: PB.encode(prog), progInfo: info(prog.name) };
}

// the short codes: the modwave's, and the multi/poly's own places
export const KEY_CODES = [
  'XC=track.2.instrument_track.Program XD=track.3.instrument_track.Program MX=patch.0.data<MpxModel> Osl=osc.oscillator',
  'MOC=mpx_osc_common VAO=va_osc DGO=digital_osc.wave_table_osc_common DGS=digital_osc WSH=wave_shaper VVS=voice_variation_settings',
];

export const M = createModel({
  // four layers of one patch, each with a Motion Sequence of 64 steps: about twice the modwave's two layers
  kinds: Object.freeze({
    perf: { magic: [0x4d, 0x50, 0x50, 0x46], type: 'Performance', label: 'Performance', size: 131072 }, // "MPPF"
    prog: { magic: [0x4d, 0x50, 0x50, 0x47], type: 'Program', label: 'Program', size: 49152 },          // "MPPG"
  }),
  voice: VOICE,
  codes: [...KEY_CODES, CODES].join(' '),
  desc: MP_DESC,
  fxTypes: FX_TYPES,
  int: MP_INT,
  fx: fxInit,
  members: MEMBER,
  steps: STEPS,
  init,
});
