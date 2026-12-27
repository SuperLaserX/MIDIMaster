// Korg Grandstage X: the favorite and program data the editor keeps (the engine: korg-cp-model.js) and its starting sounds.
// Every patch is one of eight sound engines, told by its type's identifier: its data is that engine's message.
import { createModel } from './korg-cp-model.js';
import './korg-grandstagex-schema.js';
import * as PB from './korg-modwave-pb.js';
import { GX_DESC, GX_INT, EFFECTS, FX_INIT, VOICE_INIT } from './korg-grandstagex-params.js';

const voiceUuid = (n) => `4b6f72670000000000070000${n}000000`;
/** The sound engines: [key, the unit's name, type identifier, message]. */
export const ENGINES = [
  ['SGX1', 'SGX-2 Premium Piano', voiceUuid('05'), 'SGX1Model.Gx'], ['EP1', 'EP-1 MDS Electric Piano', voiceUuid('04'), 'EP1Model.Gx'],
  ['CX3', 'CX-3 Tonewheel Organ', voiceUuid('03'), 'CX3Model.Gx'], ['Vox', 'Vox Continental Organ', voiceUuid('08'), 'VoxContinentalModel.Gx'],
  ['Compact', 'FC-1 Combo Organ', voiceUuid('09'), 'ComboCompactModel.Gx'], ['AL1', 'AL-2 Analog Synthesizer', voiceUuid('02'), 'AL1Model.Gx'],
  ['HD1', 'HD-2 PCM Synthesizer', voiceUuid('01'), 'HD1Model.Gx'], ['DrumKit', 'HD-D PCM Drum Kit', voiceUuid('10'), 'DrumKitModel.Gx'],
];
const ENGINE_BY_UUID = new Map(ENGINES.map((e) => [e[2], e]));
export const TRACKS = ['Main', 'Layer', 'Split', 'Bass', 'Drums'];
export const PARAMS_ID = 'x20120'; // the unit's product number in a favorite's own settings

const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const unhex = (s) => Uint8Array.from(s.match(/../g).map((x) => parseInt(x, 16)));
const val = (type, value) => PB.create(type, { value });
const F = (v) => val('FloatParameter', v);
const I = (v) => val('IntParameter', v);
const B = (v) => val('BoolParameter', v);
/** A new effect of a type (its identifier): the program's own new object. */
export function newEffect(uuid) {
  const e = PB.create('Effect', { type_uuid: unhex(uuid) });
  const d = EFFECTS[uuid] && FX_INIT[EFFECTS[uuid][1]];
  if (d) e.data = b64(d);
  return e;
}
/** A new patch of an engine (its key), as the program makes it. */
export function newPatch(key) {
  const e = ENGINES.find((x) => x[0] === key);
  let data = b64(VOICE_INIT[key]);
  if (key === 'SGX1') { // the program's own new object has no piano set
    const v = PB.decode(data, e[3]);
    v.piano_type_uuid = unhex('4b6f7267000000000009ffff91000000');
    PB.edited(v);
    data = PB.encode(v);
  }
  return PB.create('VoiceModelPatch', { type_uuid: unhex(e[2]), data });
}
const newProgram = (name, key, fx = []) => {
  const p = PB.decode(b64(VOICE_INIT.Program), 'Program.Gx');
  p.name = name; p.patch = [newPatch(key)];
  p.effect_rack ??= PB.create('TrackEffectRack', {}); p.effect_rack.effect = fx.map(newEffect);
  PB.edited(p, p.effect_rack);
  return p;
};
const fx = (n) => `4b6f72670000000000080000${n}000000`;
const range = (lo, hi) => PB.create('SlopedDiscreteRange', { range: PB.create('DiscreteRange', { min: I(lo), max: I(hi) }) });
const bus = (type, index) => PB.create('MixerSignalIdentifier', { type, ...(index ? { index } : { name: 'Main' }) });
const common = (on, db, send, global, ch) => PB.create('TrackCommon', {
  mute: B(false), solo: B(false), output: PB.create('TrackCommon.OutputPath', { volume_db: F(db), pan: F(0), target_signal: bus(5) }),
  ...(send === null ? {} : { send: [PB.create('TrackCommon.OutputPath', { volume_db: F(send), pan: F(0), target_signal: bus(2, 7), routing: I(0) })] }),
  use_global_midi_channel: B(global), midi_input_channel: I(ch), enable_track: B(on), enable_midi_damper: B(true), enable_midi_other_controllers: B(true),
  key_zone: range(0, 127), velocity_zone: range(1, 127),
});
/** The starting favorite: a piano, the other parts off (made here from the program's own new objects; no factory sound). */
function init() {
  const inst = (name, on, key, global = true, ch = -1) => PB.create('Track.Gx', { name, instrument_track: PB.create('InstrumentTrack.Gx', { common: common(on, 0, -12, global, ch), Program: newProgram(`Init ${name}`, key), octave_shift: I(0), tune_cents: F(0) }) });
  const rack = (list) => PB.create('TrackEffectRack', { effect: list.map(newEffect) });
  const gx = PB.create('Gsx.GsxPerformanceParams', {
    timbre_status: I(0), split_point_note_number: I(60), swap_split: B(false), sw1: B(false), sw2: B(false), scan_zone: I(0), scan_zone_bottom_note_number: I(0), scan_zone_top_note_number: I(127),
    chord_lock_mode: I(0), chord_progression_type: PB.create('Gsx.GsxPerformanceParams.ChordProgressionType', { preset: 0 }), chord_progression_key: I(0), chord_progression_enable: B(false),
    dynamics_enable: B(false), dynamics_depth: I(0), reverb_type: I(0), reverb_time_second: F(2), reverb_depth_percent: F(20), compressor_enable: B(false), compressor_depth: I(0), unison_enable: B(false), unison_depth: I(0),
    audio_in_ifx_type: I(0), audio_in_ifx_isolator_preset: I(0), audio_in_ifx_multi_mode_filter_preset: I(0), track_params: Array.from({ length: 8 }, () => PB.create('Gsx.GsxTrackParams', { enable_sw1_2: B(true) })), layer_type: I(0),
  });
  const at = (n, vol, pan) => PB.create('ArrangePlayer.ArrangerTrack', { common_parameters: PB.create('ArrangePlayer.ArrangerTrackBase', { is_drum: B(n === 0), input_midi_ch: I(n ? 9 : 10), mixer_volume: I(vol), pan: PB.create('Pan', { pan_signed_percent: F(pan) }), mute_on: B(false), send_mfx_1: I(127) }) });
  const perf = PB.create('Performance.Gx', {
    name: 'Init Favorite',
    track: [inst('Main', true, 'SGX1'), inst('Layer', false, 'HD1'), inst('Split', false, 'HD1'), inst('Bass', false, 'HD1', false, 8), inst('Drums', false, 'DrumKit', false, 9),
      PB.create('Track.Gx', { name: 'AudioIn', audio_track: PB.create('AudioTrack.Gx', { common: common(false, 0, -12, true, -1), effect_rack: rack([]) }) }),
      PB.create('Track.Gx', { name: 'Unison', aux_track: PB.create('AuxTrack.Gx', { common: common(true, 0, null, true, -1), effect_rack: rack([fx('5a')]) }) }),
      PB.create('Track.Gx', { name: 'Reverb/Delay', aux_track: PB.create('AuxTrack.Gx', { common: common(true, 0, null, true, -1), effect_rack: rack([fx('34')]) }) })],
    audio_output_channel: [PB.create('AudioOutputChannel', { target_port_name: 'Main', volume_db: F(0), post_fader_effect_rack: rack([fx('03'), fx('36'), fx('29')]) })],
    tempo: F(120), octave_shift: I(0), transpose: I(0),
    arrange_player: PB.create('ArrangePlayer', { start_stop: B(false), style_performance_number: I(0), style_element_number: I(0), style_tempo_bpm: I(120), bass_inversion: B(false), arranger_track: [at(0, 100, 0), at(1, 100, 0)], clock_mode: I(0), keyboard_synchro_mode: I(0) }),
    panel_state: PB.create('Performance.PanelState', { product_id: PARAMS_ID }),
    product_specific_params: PB.create('Performance.ProductSpecificParams', { product_id: PARAMS_ID, data: PB.encode(gx) }),
  });
  const info = (name) => PB.encode(PB.create('ObjectInfo', { name, collection_name: 'GSX Favorites' }));
  return { perf: PB.encode(perf), info: info('Init Favorite'), prog: PB.encode(newProgram('Init Program', 'SGX1')), progInfo: info('Init Program') };
}

export const PARAMS_AT = 'product_specific_params.data<Gsx.GsxPerformanceParams>';
/** The segments of a path; a data<Message> part may hold dots, which the engine's own segsOf splits at. */
export const segs = (path) => (path.match(/data<[^>]+>|[^.]+/g) || []).map((x) => (/^\d+$/.test(x) ? Number(x) : x));
// every sound's data is at least this long: the largest of the unit's 100 favorites is 114,908 bytes, its largest program 85,743
export const M = createModel({
  kinds: {
    perf: { magic: [0x47, 0x58, 0x46, 0x56], type: 'Performance.Gx', label: 'Favorite', size: 147456 }, // "GXFV"
    prog: { magic: [0x47, 0x58, 0x50, 0x47], type: 'Program.Gx', label: 'Program', size: 106496 }, // "GXPG"
  },
  init, codes: 'Va=value Co=common', voice: null, fx: {}, members: {}, steps: {},
  desc: GX_DESC, int: GX_INT, fxTypes: Object.fromEntries(Object.entries(EFFECTS).map(([u, e]) => [u, PB.hasType(`${e[1]}.Gx`) ? `${e[1]}.Gx` : e[1]])),
  held: (h, hex) => (h.$t === 'VoiceModelPatch' ? ENGINE_BY_UUID.get(hex(h.type_uuid))?.[3] ?? 'none' : h.$t === 'Performance.ProductSpecificParams' ? 'Gsx.GsxPerformanceParams' : null),
});
export const effectMessage = (uuid) => { const m = EFFECTS[uuid]?.[1]; return m && PB.hasType(`${m}.Gx`) ? `${m}.Gx` : m ?? null; };
/** The engine of a patch message: its ENGINES row, or null. */
export const engineOf = (patch) => (patch ? ENGINE_BY_UUID.get(M.hex(patch.type_uuid)) ?? null : null);
