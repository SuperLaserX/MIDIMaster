// Korg wavestate: the Performance and Program data the editor keeps: the shared model (korg-cp-model.js) with the
// wavestate's voice and a starting sound of the editor's own (no DOM).
//
// The starting sound is not one of the unit's: it is the modwave's Init Performance (the same messages, defaults and
// effects) put into the shape every wavestate sound has (the 36 performances and 57 programs in OS 3.2.1): four layers
// of one Program each, a voice of one oscillator that plays a wave sequence, 10 voice modulators in a fixed order (2
// Key Tracks, 2 ADSRs, 4 LFOs, 2 Mod Processors), 32 program and 12 performance macros, a reverb and an EQ on the main
// output.

import * as PB from './korg-modwave-pb.js';
import './korg-wavestate-schema.js';
import { createModel } from './korg-cp-model.js';
import { FX, MEMBER, INIT_PERFORMANCE, INIT_INFO, STEPS } from './korg-modwave-init.js';
import { CODES } from './korg-modwave-keys.js';

export const VOICE = 'Wavest8Model';
export const LAYERS = ['A', 'B', 'C', 'D'];
export const PRODUCT = 'x18100'; // its code in an ObjectInfo and on the link
const VOICE_UUID = '4b6f726700000000000700000b000000'; // a patch of this voice
const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const unhex = (s) => Uint8Array.from(s.match(/../g), (x) => parseInt(x, 16));

// the voice modulators in their order: [name, the modwave's modulator it starts from]
export const MODULATORS = [
  ['Filter Key Track', 0], ['Amp Key Track', 1], ['Filter ADSR', 2], ['Pitch ADSR', 3], ['Filter LFO', 5], ['Amp LFO', 6],
  ['Pitch LFO', 9], ['Pan LFO', 7], ['Mod Processor 1', 10], ['Mod Processor 2', 11],
];
// the program's macros: 1-8 the panel's Mod Knobs of a layer, 17-25 the layer's effects; the others have no name of
// their own on the unit. The performance's: the reverb's three, then the Mod Knobs.
const KNOBS = ['Master Lane', 'Timing Lane', 'Sample Lane', 'Pitch Lane', 'Shape Lane', 'Gate Lane', 'Step Seq Lane', 'Speed'];
const FX_EDITS = ['Pre FX', 'Mod FX', 'Delay'].flatMap((n) => [1, 2, 3].map((i) => `${n} Edit ${i}`));
export const PROG_MACROS = Array.from({ length: 32 }, (_, i) => KNOBS[i] ?? FX_EDITS[i - 16] ?? `Assignable ${i + 1}`);
export const PERF_MACROS = [...[1, 2, 3].map((i) => `Reverb Edit ${i}`), ...KNOBS, 'Performance Assignable 12'];

/** The voice of a modwave patch as a wavestate one. */
function voiceOf(dwx) {
  const common = PB.clone(dwx.common);
  const map = new Map(MODULATORS.map(([, from], i) => [20000 + from, 20000 + i]));
  common.voice_modulator = MODULATORS.map(([name, from]) => {
    const m = PB.clone(dwx.common.voice_modulator[from]);
    m.name = name;
    if (m.modulation_processor?.process) m.modulation_processor.process.length = 1;
    return m;
  });
  const set = PB.clone(dwx.oscillator1.pcm_osc.multi_sample_set);
  set.velocity_zone.length = 1; // its multisample, of the Core Library in both units
  const osc = PB.clone(dwx.oscillator1.pcm_osc);
  osc.multi_sample_set = set;
  const voice = PB.create(VOICE, { common, amp_eg: PB.clone(dwx.amp_eg), osc, filter: PB.clone(dwx.filter), amp: PB.clone(dwx.amp), pitch: PB.clone(dwx.pitch) });
  // the routings' sources: the modulators' new numbers
  const walk = (m) => {
    if (m.$t === 'ModulationSource' && map.has(Number(m.type))) m.type = map.get(Number(m.type));
    for (const f of PB.table(m.$t).fields) {
      const v = m[f.name];
      if (v == null || f.type !== 'msg') continue;
      if (f.rep) v.forEach(walk); else walk(v);
    }
  };
  walk(voice);
  return voice;
}
const macros = (list, names) => names.map((name, i) => { const m = PB.clone(list[Math.min(i, list.length - 1)]); m.name = name; return m; });

function init() {
  const perf = PB.decode(b64(INIT_PERFORMANCE), 'Performance');
  const reverb = perf.track[2].aux_track.effect_rack;
  const layer = perf.track[0];
  const it = layer.instrument_track;
  delete it.common.send;
  const prog = it.Program;
  const patch = prog.patch[0];
  const voice = voiceOf(PB.decode(patch.data, 'DwxModel'));
  patch.name = 'Patch';
  patch.type_uuid = unhex(VOICE_UUID);
  patch.data = PB.encode(voice);
  prog.name = 'Init Program';
  prog.macro_modifiers.assignable = macros(prog.macro_modifiers.assignable, PROG_MACROS);
  perf.track = LAYERS.map((L, i) => {
    const t = PB.clone(layer);
    t.name = `Layer ${L}`;
    if (i) delete t.instrument_track.common.enable_track.value; // layer A plays, the others wait
    return t;
  });
  perf.name = 'Init Performance';
  perf.assignable_macro_modifier = macros(perf.assignable_macro_modifier, PERF_MACROS);
  const out = perf.audio_output_channel[0].pre_fader_effect_rack;
  out.effect = [PB.clone(reverb.effect[0]), PB.clone(out.effect[0])];
  delete perf.panel_state;
  delete perf.product_specific_params;
  const info = (name) => {
    const o = PB.decode(b64(INIT_INFO), 'ObjectInfo');
    return PB.encode(PB.create('ObjectInfo', { name, instrument_main_category: o.instrument_main_category?.slice() ?? ['User', 'None'], product: PRODUCT }));
  };
  return { perf: PB.encode(perf), info: info(perf.name), prog: PB.encode(prog), progInfo: info(prog.name) };
}

// the short codes: the modwave's, and the wavestate's own places
export const KEY_CODES = [
  'XC=track.2.instrument_track.Program XD=track.3.instrument_track.Program W8=patch.0.data<Wavest8Model>',
  'WZ=osc.multi_sample_set.velocity_zone.0.wave_sequencer.rhythmic_step_generator Osc=osc',
];

export const M = createModel({
  // the largest sounds in OS 3.2.1 hold 28,071 (performance) and 7,289 bytes (program) with their ObjectInfo; one that
  // needs more gets more (pack)
  kinds: Object.freeze({
    perf: { magic: [0x57, 0x53, 0x50, 0x46], type: 'Performance', label: 'Performance', size: 65536 }, // "WSPF"
    prog: { magic: [0x57, 0x53, 0x50, 0x47], type: 'Program', label: 'Program', size: 32768 },          // "WSPG"
  }),
  voice: VOICE,
  codes: [...KEY_CODES, CODES].join(' '),
  fx: FX,
  members: MEMBER,
  steps: STEPS,
  init,
});
