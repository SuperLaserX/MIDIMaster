// Korg modwave: the editor's Performance and Program objects: their parameters (built from the unit's object trees),
// pages, modulation routings, files and Head Library translators.
//
// Parameters: one for each value of the unit's objects, from the templates of korg-modwave-types.js, for the structure
// every modwave sound has: two layers (tracks 0 and 1, each a Program with one patch: the DwxModel voice), the Reverb
// Bus (aux track 2), 12 voice modulators, three insert effects a rack, a Motion Sequence of a timing lane and six value
// lanes of 64 steps, the Vector EG and Kaoss Physics. key: the value's place in the protobuf message
// (korg-modwave-model.js; "#type" after a message whose type is chosen); value: the unit's integer (D[id]); text: as
// the unit shows it. What a sound does not hold (another filter type, an effect of another type, an element missing)
// is hidden. Modulation: "Mod n" rows list the modulations of a layer (destination, source, intensity, intensity
// modulation source); Add / Delete modulation make and remove them.

import * as PB from './korg-modwave-pb.js';
import * as M from './korg-modwave-model.js';
import * as F from './korg-modwave-files.js';
import { P } from './korg-modwave-params.js';
import { DX as D } from './korg-modwave-desc.js';
import { TYPES, FX as FX_TYPE, INT, PLACES, LIFTED } from './korg-modwave-types.js';
import { WAVETABLES } from './korg-modwave-init.js';
import { SCALES, MULTISAMPLES as MS_ROWS } from './korg-modwave-lists.js';
import { categoryNames } from './korg-modwave-categories.js';
import { textOf, optionsOf, clampU, parseText, toStored, fromStored } from './korg-modwave-values.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { h, clear, toast, pickFiles, downloadBlob, formDialog, safeFileName } from '../../core/ui/dom.js';
import { envelopeGraph, findEnvelopes } from '../../core/ui/envgraph.js';

export const FAMILY = 'korg-modwave';
export const NAME_LENGTH = 24;
// Lists the unit stores as u itself, whatever its conversion service said (ConvertValueToStorage gave Gate 3, Value *
// Random + 3 and Value + S & H Mod 2): set on the unit 2026-12-16, the edit buffer held 2, 2 and 3. The editor's copy of
// the descriptors only (the probe's own, korg-modwave-params.js, stay as the service gave them).
for (const id of [187, 288]) if (D[id]?.s?.list) D[id] = { ...D[id], s: { identity: true } };
const PROG_PREFIX = 'track.0.instrument_track.Program.';
// the unit's object a Program's values are edited at, live: layer A's Program of the edit buffer
const PROG_UNIT = '|Tracks|0|Object|Program';
const LAYERS = ['A', 'B'];

// ------------------------------------------------------------------ the unit's probe rows (P), by path
// P's paths keep a number where the unit's path names the object ("Main", "Band 1") and # where it counts them; a
// concrete path is looked up with every index as #, then matched number by number.
const allHash = (s) => s.replace(/(^|\.)(\d+|#)(?=\.|$)/g, '$1#');
const P_BY = new Map();
for (const r of P) {
  if (!r[1] || r[2] === '' || r[2] == null) continue;
  const k = allHash(r[1]);
  if (!P_BY.has(k)) P_BY.set(k, []);
  P_BY.get(k).push({ parts: r[1].split('.'), row: r });
}
/** The probe's row of a concrete Performance path (string), or null. */
export function pRow(path) {
  const list = P_BY.get(allHash(path));
  if (!list) return null;
  if (list.length === 1) return list[0].row;
  const parts = path.split('.');
  return (list.find((x) => x.parts.every((s, i) => s === '#' || s === parts[i])) || list[0]).row;
}

// ------------------------------------------------------------------ templates
// The unit's own (TYPES) and, for message types the probe never met, a template of the type they wrap or share their
// controls with [inferred: ranges as the wrapped type's; shown with a note]
const prefixRows = (rows, pre) => rows.map(([l, c, code, x]) => [l, c ? `${pre}.${c}` : pre, code, typeof code === 'number' && Array.isArray(x) ? x.map((a) => `${pre}.${a}`) : x]);
const commonOnly = (rows) => rows.filter((r) => /^common\./.test(r[1]));
const INFERRED = {
  TPTMultiModeFilter: [...prefixRows(TYPES.MultiModeFilter.filter((r) => r[1] !== 'resonance_bass'), 'multi_mode_filter_common'), ['Resonance Bass', 'resonance_bass', 92]],
  TPTFourPoleResonantFilter: [...prefixRows(TYPES.FourPoleResonantFilter.filter((r) => r[1] !== 'resonance_bass'), 'four_pole_filter_common'), ['Resonance Bass', 'resonance_bass', 92]],
  TPTTwoPoleMultiFilter: [...prefixRows(TYPES.TwoPoleMultiFilter.filter((r) => r[1] !== 'resonance_bass'), 'two_pole_filter_common'), ['Resonance Bass', 'resonance_bass', 92]],
  FourPoleLadder: commonOnly(TYPES.MultiModeFilter), KORG35: commonOnly(TYPES.MultiModeFilter), OdysseyFilter: commonOnly(TYPES.MultiModeFilter),
  TPTSVF: commonOnly(TYPES.MultiModeFilter), TwoPoleLowPassFilter: commonOnly(TYPES.MultiModeFilter), FourPoleLowPassFilter: commonOnly(TYPES.MultiModeFilter),
};
const TPL = { ...TYPES, ...INFERRED };

// Filter types the probe set no buffer for: the member by the unit's name for it (its list in OS 2.x order follows the
// protobuf's fields) [inferred]
const FILTER_MEMBERS = {
  0: 'bypass_filter', 1: 'two_pole_low_pass_filter', 2: 'four_pole_low_pass_filter', 7: 'odyssey_rev_3_filter', 16: 'tpt_svf',
  17: 'korg35_low_pass_filter', 18: 'korg35_high_pass_filter', 19: 'mpoly_low_pass_filter', 20: 'mini_low_pass_filter',
  21: 'four_pole_ladder_high_pass_filter', 22: 'four_pole_ladder_band_pass_filter', 23: 'tpt_two_pole_resonant_low_pass_filter',
  24: 'tpt_four_pole_resonant_low_pass_filter', 25: 'tpt_two_pole_resonant_high_pass_filter', 26: 'tpt_four_pole_resonant_high_pass_filter',
  27: 'tpt_two_pole_resonant_band_pass_filter', 28: 'tpt_four_pole_resonant_band_pass_filter', 29: 'tpt_two_pole_resonant_band_reject_filter',
  30: 'tpt_four_pole_resonant_band_reject_filter', 31: 'tpt_two_pole_multi_filter', 32: 'pro_low_pass_filter', 33: 'tpt_two_pole_multi_filter_nonlinear',
};
// members the editor can make with nothing in them (empty messages: nothing of the unit's defaults to miss)
const EMPTY_OK = new Set(['bypass_filter']);
// the voice modulator types whose settings the editor shows. A modwave sound's 12 modulators are 2 Key Tracks, 3 ADSRs,
// 5 LFOs and 2 Mod Processors, always: a sound loaded with other types comes back with these (live 2026-12-21: types
// set one by one and the buffer loaded again, and two slots swapped, came back so; every factory sound has them), so
// the type is shown, not chosen (FIXED_TYPES), and Note Table, Step Sequencer and Vector EG modulators never occur.
const VOICE_MOD_TYPES = new Set(['lfo', 'eg', 'adsr', 'analog_adsr', 'key_track', 'number_generator', 'modulation_processor']);
// the Motion Sequence's value lanes: every modwave sound has these six
const MLSS_LANES = ['fixed_mod_pitch', 'shape', 'fixed_mod_step_seq', 'fixed_mod_step_seq', 'fixed_mod_step_seq', 'fixed_mod_step_seq'];
// a wave sequence's value lanes (a Sample oscillator's velocity layer of type Wave Sequence): these six, as the unit
// makes them
const WS_LANES = ['hd2', 'pitch', 'shape', 'pulse_width', 'step_seq', 'volume'];
// their names: the unit's Lane Types (733) by FIXED_TYPES (Sample, Pitch, Shape, Gate, Step Sequencer, Volume)
const wsLaneName = (member) => D[733]?.list?.[FIXED_TYPES.RhythmicStepGeneratorLane.u[member]] ?? member;
// a wave sequence lane's steps: up to 64 (the unit kept 64 of 70 sent, live 2026-12-21)
const WS_MAX_STEPS = 64;
// a Sample oscillator's velocity layers: the editor's limit. The unit has none of its own: it kept 9, 16 and 32 sent
// whole (live 2026-12-21), its panel shows one multisample per oscillator, and every stored sound of the unit (8540
// oscillators, the backup of 2026-12-21) has one layer
const MAX_VEL_LAYERS = 8;
const SING = { 'Step List': 'Step', 'Common Effect LFO': 'FX LFO', 'Macro Modifiers': 'Macro', Assignable: 'Macro', 'Scale List': 'Scale', 'Insert Effects': 'Effect', Processors: 'Processor' };
const sing = (label) => SING[label] ?? String(label).replace(/(ch|sh|x)es$/, '$1').replace(/([^s])s$/, '$1');
const DROP = new Set(['Sequence Control', 'Common']);

// What the unit shows of a template at a place (PLACES: the unit's names from the Performance down, # for counted
// elements, Object<type or member>): the labels it does not show there and the descriptors it uses there instead of
// the template's (an oscillator's Pitch has Octave, Transpose and Tune only; each filter type its own intensities). A
// place the unit's trees never showed keeps the whole template.
const placeCache = new Map();
function placeInfo(tkey, pl) {
  const v = PLACES[tkey]?.[pl];
  if (!v) return null;
  const k = `${tkey}\t${pl}`;
  let x = placeCache.get(k);
  if (!x) { x = { hide: new Set(v[0] || []), desc: v[1] || {} }; placeCache.set(k, x); }
  return x;
}
// A value whose descriptor follows another value (the unit's trees): a macro's Value is bipolar (descriptor 70,
// -100.0..+100.0) for the types Continuous (-/+) and Switch (-/+), unipolar (72, 0..100.0) for Continuous (+) and
// Switch (0/+). [template, label] -> {field: the other value below the same message, sel: its descriptor, map: its u
// -> descriptor}
const DESC_BY = { 'AssignableMacroModifier\tValue': { field: ['type', 'value'], sel: 230, map: { 0: 70, 1: 72, 2: 70, 3: 72 } } };
// Types the structure fixes (shown, not chosen): a track's, a patch's, a lane's, with the unit's integer for each
// member (its trees: a Fixed Mod Pitch lane is Lane Type 10, ...); the lanes' list is the unit's Lane Types (733)
const FIXED_TYPES = {
  Track: { desc: 224, u: { instrument_track: 1, audio_track: 2, aux_track: 3 } },
  VoiceModelPatch: { desc: 309, u: { data: 1 } },
  RhythmicStepGeneratorLane: { desc: 733, u: { hd2: 3, pitch: 4, step_seq: 5, vector_eg: 6, volume: 7, pulse_width: 8, shape: 9, fixed_mod_pitch: 10, fixed_mod_step_seq: 11 } },
  Modulator: {
    desc: 99, u: { lfo: 1, eg: 2, adsr: 3, analog_adsr: 4, key_track: 5, note_table: 6, step_sequencer: 7, number_generator: 8, modulation_processor: 9, classic_vector_eg: 10 },
    help: 'The modwave keeps each modulator\'s type (2 Key Tracks, 3 ADSRs, 5 LFOs, 2 Mod Processors): a sound loaded with another type comes back with this one.',
  },
};

/** {segs, field (the last one), type (its message type)} of a field chain below a message type, or null. A repeated
 *  message field not followed by a number gets element 0 (the unit's paths leave it out). */
function resolve(type, chain) {
  if (!chain) return { segs: [], field: null, type };
  const parts = chain.split('.');
  const segs = [];
  let t = type;
  let f = null;
  for (let i = 0; i < parts.length; i++) {
    const s = parts[i];
    if (/^\d+$/.test(s)) { segs.push(Number(s)); continue; }
    if (!t || !PB.hasType(t)) return null;
    f = PB.table(t).byName.get(s);
    if (!f) return null;
    segs.push(s);
    if (f.rep && f.type === 'msg' && i < parts.length - 1 && !/^\d+$/.test(parts[i + 1])) segs.push(0);
    t = f.type === 'msg' ? f.ref : null;
  }
  return { segs, field: f, type: t };
}

// ------------------------------------------------------------------ the parameters an object has
/**
 * Every value of an object kind ('perf' | 'prog'): [{kind ('val' | 'src' | 'bus' | 'wt' | 'sel' | 'fx'), key, segs,
 * desc, label, labs ([{t, at}]: the labels above it and the path length each starts at), conds, base / rel (its
 * template's message and the path below it), tkey, also, step, approx}].
 */
function instantiate(kind) {
  const out = [];
  const keys = new Set();
  const walk = (tkey, segs, labs, conds, ctx) => {
    const rows = TPL[tkey];
    if (!rows) return;
    if (INFERRED[tkey]) ctx = { ...ctx, inferred: true };
    const mtype = tkey.split('/')[0];
    const pi = placeInfo(tkey, ctx.pl);
    const lifted = new Set(LIFTED[tkey] || []);
    const leafRow = (label, chain, code, extra, upath) => {
      const r = resolve(mtype, chain);
      if (!r || !r.field) return;
      let rel = r.segs;
      let f = r.field;
      if (f.type === 'msg') {
        const vf = PB.table(f.ref).byName.get('value');
        if (!vf || vf.type === 'msg') return;
        rel = [...rel, 'value'];
        f = vf;
      }
      if (f.rep) return;
      const full = [...segs, ...rel];
      const key = full.join('.');
      if (keys.has(key)) return;
      if (f.type === 'str') {
        // a name the unit shows (a modulator's, an effect's, a lane's, a macro's, a track's): a text box on its card;
        // the sound's own name is the page's (nameField)
        if (f.name !== 'name' || label !== 'Name' || !segs.length) return;
        keys.add(key);
        out.push({ kind: 'name', key, segs: full, desc: 54, label, labs, conds, base: segs, rel, tkey, ftype: f.type, upath, also: [], step: null, approx: false });
        return;
      }
      let prow = pRow(kind === 'prog' ? PROG_PREFIX + key : key);
      // the probe's row is another row's of this place (Preset, which sets Mode 1 and Mode 2): this row's own descriptor
      if (prow && Number(prow[2]) !== Number(code) && rows.some((x) => (x[1] === chain || (Array.isArray(x[3]) && x[3].includes(chain))) && x[0] !== label && Number(x[2]) === Number(prow[2]))) prow = null;
      const over = pi?.desc[label];
      let desc = over ?? (prow ? Number(prow[2]) : Number(code));
      if (!Number.isFinite(desc)) desc = Number(code);
      // a multisample's start offsets: the unit's descriptor is the multisample's own (each its own list)
      if (START_OFFSET_DESCS.has(desc) || START_OFFSET_DESCS.has(Number(code))) desc = START_OFFSET_ID;
      let k = 'val';
      // uuids chosen from the unit's lists: a wavetable, a scale (a Scale List entry's), a multisample (a velocity
      // layer's, a wave sequence Sample step's)
      if (f.type === 'bytes') {
        if (/^wave_table_[ab]_uuid$/.test(f.name)) k = 'wt';
        else if (f.name === 'scale_uuid') k = 'scale';
        else if (f.name === 'uuid' && (mtype === 'SampleReference' || /(^|\.)multisample\.uuid$/.test(chain))) k = 'ms';
        else return;
      }
      else if (M.isSourceDesc(desc) && f.name === 'type') k = 'src';
      // an output bus; a compressor's Envelope Source (Effect Input: no signal, as the unit's buffers; Main Out: the
      // OUTPUT signal "Main", as an output bus's [inferred])
      else if ((M.BUS_DESCS.has(desc) || (desc === 857 && tkey === 'CompressorEffect')) && f.name === 'type') k = 'bus';
      else if (!D[desc] || desc === 857) return; // no descriptor; the Input Signal Selector (an audio input's)
      keys.add(key);
      const by = DESC_BY[`${tkey}\t${label}`];
      out.push({
        kind: k, key, segs: full, desc, label, labs, conds, base: segs, rel, tkey, ftype: f.type, upath,
        also: typeof code === 'number' && Array.isArray(extra) ? extra : [], step: ctx.step || null, approx: !!(ctx.inferred || D[desc]?.approx),
        ...(by ? { descBy: { segs: [...segs, ...by.field], sel: by.sel, map: by.map } } : {}),
      });
    };
    for (const row of rows) {
      const [label, chain, code, extra] = row;
      // a row that sets other fields too, beside a row of the same place without (Preset / Mode 1, Reverb Time
      // Seconds / Size): the plain one is the value
      if (typeof code === 'number' && Array.isArray(extra) && extra.length
        && rows.some((r) => r !== row && r[1] === chain && typeof r[2] === 'number' && !(Array.isArray(r[3]) && r[3].length))) continue;
      const sc = String(code);
      if (pi?.hide.has(label)) continue; // not shown by the unit here
      // the unit shows a wrapper's value inside its member's Object (a value lane's Sequence Control)
      const down = { ...ctx, up: lifted.has(label) ? `${ctx.up}|Object|${label}` : `${ctx.up}|${label}`, pl: `${ctx.pl}|${label}` };
      if (sc === 'P') { walk('DwxModel', [...segs, 'data<DwxModel>'], labs, conds, { ...down, pl: `${ctx.pl}|Object<DwxModel>` }); continue; }
      if (sc === 'F') {
        const at = segs.join('.');
        // one walk per effect type: types sharing a message (Orange Phase, Black Phase) show the same values
        const byT = new Map();
        for (const [uuid, T] of Object.entries(FX_TYPE)) if (TPL[T]) { if (!byT.has(T)) byT.set(T, []); byT.get(T).push(uuid); }
        for (const [T, uuids] of byT) walk(T, [...segs, `data<${T}>`], labs, [...conds, `f|${at}|${uuids.join(',')}`], { ...down, pl: `${ctx.pl}|Object<${T}>` });
        continue;
      }
      if (sc === 'O') {
        const at = segs.join('.');
        let members = M.oneofs(mtype).filter((f) => TPL[f.ref]);
        const fixed = mtype === 'Track' ? ctx.trackMember : mtype === 'RhythmicStepGeneratorLane' ? ctx.laneMember : null;
        if (fixed) members = M.oneofs(mtype).filter((f) => f.name === fixed);
        if (mtype === 'Modulator') members = members.filter((f) => VOICE_MOD_TYPES.has(f.name));
        for (const f of members) walk(f.ref, [...segs, f.name], labs, [...conds, `m|${at}|${f.name}`], { ...down, pl: `${ctx.pl}|Object<${f.name}>` });
        continue;
      }
      if (sc[0] === 'S') {
        const id = pi?.desc[label] ?? Number(sc.slice(1));
        if (chain) { leafRow(label, chain, id, null, down.up); continue; }
        const key = `${segs.join('.')}#type`;
        if (keys.has(key)) continue;
        keys.add(key);
        const fixed = FIXED_TYPES[mtype];
        if (fixed) { out.push({ kind: 'fixed', key, segs, desc: fixed.desc, label, labs, conds, base: segs, rel: [], tkey, wrapper: mtype, fixed, also: [], step: null, approx: false, upath: down.up }); continue; }
        out.push({ kind: mtype === 'Effect' ? 'fx' : 'sel', key, segs, desc: id, label, labs, conds, base: segs, rel: [], tkey, wrapper: mtype, opts: extra || [], also: [], step: null, approx: false, upath: down.up });
        continue;
      }
      if (sc[0] === '>') {
        const r = resolve(mtype, chain);
        if (!r) continue;
        const sub = [...segs, ...r.segs];
        // a wrapper's value the unit shows inside its member's Object: only while a member is set (a lane set to Off
        // shows its steps as None)
        walk(sc.slice(1), sub, [...labs, { t: label, at: sub.length }], lifted.has(label) ? [...conds, `o|${segs.join('.')}`] : conds, down);
        continue;
      }
      if (sc[0] === '=') { walk(sc.slice(1), segs, [...labs, { t: label, at: segs.length }], conds, down); continue; }
      if (sc[0] === '*') {
        let els = (extra || []).map(Number);
        const T = sc.slice(1);
        // a Sample oscillator's velocity layers: as many as a sound may hold, and their count
        if (T === 'MultiSampleSet.VelocityZone') els = Array.from({ length: MAX_VEL_LAYERS }, (_, i) => i);
        if (!els.length) continue;
        const r = resolve(mtype, chain);
        if (!r) continue;
        const arr = [...segs, ...r.segs];
        const at = arr.join('.');
        const vector = /^vector_eg\./.test(at);
        const inWs = at.includes('wave_sequencer');
        const inSeq = at.includes('multi_lane_step_sequencer') || vector;
        if (els.length > 16 && !inSeq && !inWs && T !== 'AssignableMacroModifier') continue; // note tables (128 rows) and the like
        if (T === 'Track' && kind !== 'perf') continue;
        const countLeaf = (lab, max) => {
          const key = `${at}#count`;
          if (keys.has(key)) return;
          keys.add(key);
          out.push({ kind: 'count', key, segs: arr, desc: null, label: lab, labs, conds, base: segs, rel: r.segs, tkey, also: [], step: null, approx: false, upath: null, max, elem: T });
        };
        if (T === 'MultiSampleSet.VelocityZone') countLeaf('Velocity Layers', MAX_VEL_LAYERS);
        // a wave sequence lane's steps: as many as the lane holds (up to 64), each made when it is shown (a family of
        // element 0's values); their count
        if (/Step$/.test(T) && inWs) {
          countLeaf('Steps', WS_MAX_STEPS);
          const es = [...arr, 0];
          const c2 = { ...ctx, up: `${down.up}|0`, pl: `${ctx.pl}|${label}|#`, step: { lane: arr, i: 0, family: true, up: down.up } };
          walk(T, es, [...labs, { t: `${sing(label)} 1`, at: es.length }], [...conds, `e|${es.join('.')}`], c2);
          continue;
        }
        for (const e of els) {
          if (T === 'Track' && e > 2) continue;
          const es = [...arr, e];
          const c2 = { ...ctx, up: `${down.up}|${e}`, pl: `${ctx.pl}|${label}|#` };
          if (T === 'Track') c2.trackMember = e < 2 ? 'instrument_track' : 'aux_track';
          if (T === 'RhythmicStepGeneratorLane') c2.laneMember = vector ? 'vector_eg' : inWs ? WS_LANES[e] : MLSS_LANES[e];
          if (/Step$/.test(T)) c2.step = { lane: arr, i: e };
          walk(T, es, [...labs, { t: `${sing(label)} ${e + 1}`, at: es.length }], [...conds, `e|${es.join('.')}`], c2);
        }
        continue;
      }
      if (typeof code === 'number') leafRow(label, chain, code, extra, down.up);
    }
  };
  walk(M.KINDS[kind].type, [], [], [], { up: '', pl: kind === 'prog' ? '|Tracks|#|Object<instrument_track>|Program' : '' });
  return out;
}

// ------------------------------------------------------------------ pages: sections and cards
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
const countSegs = (s) => (s ? s.split('.').length : 0);
function ruleOf(rules, rest, L) {
  for (const [rx, sec, card] of rules) {
    const m = rx.exec(rest);
    if (m) return { sec, group: typeof card === 'function' ? card(m, L) : card, used: countSegs(m[0].replace(/\.$/, '')) };
  }
  return null;
}
/** {sec, group, from (path segments the card's name stands for), layer} of a value, or null (not shown). */
function placeOf(kind, path) {
  if (kind === 'prog') {
    const r = ruleOf(PROGRAM_RULES, path, '');
    return r && { sec: r.sec, group: r.group, from: r.used, layer: '' };
  }
  let m = /^track\.([01])\.instrument_track\.Program\.(.*)$/.exec(path);
  if (m) {
    const L = LAYERS[m[1]];
    const r = ruleOf(PROGRAM_RULES, m[2], L);
    return r && { sec: r.sec === 'fx' ? 'fx' : `${L}${r.sec}`, group: r.group, from: 4 + r.used, layer: L };
  }
  m = /^track\.([01])\.instrument_track(?:\.(.*))?$/.exec(path);
  if (m) {
    const L = LAYERS[m[1]];
    const r = ruleOf(TRACK_RULES, m[2] || '', L);
    return r && { sec: r.sec === 'seq' ? `${L}seq` : r.sec, group: r.group, from: 3 + r.used, layer: L };
  }
  m = /^track\.2\.aux_track(?:\.(.*))?$/.exec(path);
  if (m) {
    const r = ruleOf(AUX_RULES, m[1] || '', '');
    return r && { sec: r.sec, group: r.group, from: 3 + r.used, layer: '' };
  }
  // the Performance's own arpeggiator (beside the layers'): a sound keeps it (live 2026-12-21)
  const r = ruleOf(PERF_RULES, path, '');
  return r && { sec: r.sec, group: r.group, from: r.used, layer: '' };
}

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

// ------------------------------------------------------------------ conditions (what a sound holds)
const memo = (m, key, fn) => { let v = m.memo.get(key); if (v === undefined) { v = fn(); m.memo.set(key, v); } return v; };
const segsOfKey = (s) => M.segsOf(s);
function condOk(m, c) {
  let v = m.conds.get(c);
  if (v !== undefined) return v;
  const [t, at, want] = c.split('|');
  const segs = at ? segsOfKey(at) : [];
  if (t === 'e') v = !!M.messageAt(m, segs);
  else if (t === 'm') v = M.memberOf(M.messageAt(m, segs)) === want;
  else if (t === 'o') v = !!M.memberOf(M.messageAt(m, segs));
  else if (t === 'f') v = want.split(',').includes(M.hex(M.messageAt(m, segs)?.type_uuid));
  else if (t === 'r') v = !/^Reserved/i.test(String(M.messageAt(m, segs)?.name ?? ''));
  else if (t === 'v') v = want.split(',').includes(String(M.num(M.rawAt(m, segs)))); // a stored value among these
  else v = true;
  m.conds.set(c, v);
  return v;
}
const shown = (m, conds) => conds.every((c) => condOk(m, c));

// ------------------------------------------------------------------ sources of modulation: their lists
// The unit's lists (D) were read with the probe's sound: its macro and modulator names are in them. Here the names
// come from the sound edited: "Macro <name>" (Program macros named "Reserved..." are not offered, as on the unit),
// the voice modulators by their names.
const MACRO_PERF = [259, 7];   // first u, count: the Performance's macros (Mod Knobs, Reverb Edit ...)
const MACRO_PROG = [280, 25];  // the Program's
const VOICE_MODS = [714, 12];
// A built-in route's source list by its kind (the probe read only one filter type's; on the unit 2026-12-16 every
// built-in route took only its own list: key tracks 684, EGs 682, LFOs 683).
function builtinSourceDesc(key) {
  const m = /(key_track|eg|lfo)_modulation\.modulation\.source\.type$/.exec(key);
  return m ? { key_track: 684, eg: 682, lfo: 683 }[m[1]] : null;
}
function sourceOptions(m, desc, progSegs, current) {
  const d = D[desc];
  const key = `src:${desc}:${progSegs ? progSegs.join('.') : '-'}`;
  const base = memo(m, key, () => {
    const all = optionsOf(d) || [];
    const has = (lo, hi) => all.some(([u]) => u >= lo && u < hi);
    const out = all.filter(([u]) => !(u >= MACRO_PERF[0] && u < MACRO_PERF[0] + MACRO_PERF[1]) && !(u >= MACRO_PROG[0] && u < MACRO_PROG[0] + MACRO_PROG[1])
      && !(u >= VOICE_MODS[0] && u < VOICE_MODS[0] + VOICE_MODS[1] * 4));
    if (has(MACRO_PERF[0], MACRO_PERF[0] + MACRO_PERF[1])) {
      const pm = m.kind === 'perf' ? m.root.assignable_macro_modifier || [] : null;
      for (let k = 0; k < MACRO_PERF[1]; k++) {
        const u = MACRO_PERF[0] + k;
        const base0 = all.find((o) => o[0] === u);
        out.push([u, pm ? `Macro ${String(pm[k]?.name ?? k + 1).trim()}` : base0?.[1] ?? `Perf Macro ${k + 1}`]);
      }
    }
    const prog = progSegs ? M.messageAt(m, progSegs) : null;
    if (has(MACRO_PROG[0], MACRO_PROG[0] + MACRO_PROG[1]) && prog) {
      (prog.macro_modifiers?.assignable || []).forEach((a, k) => {
        if (k < MACRO_PROG[1] && !/^Reserved/i.test(String(a.name ?? ''))) out.push([MACRO_PROG[0] + k, `Macro ${String(a.name ?? k + 1).trim()}`]);
      });
    }
    if (has(VOICE_MODS[0], VOICE_MODS[0] + VOICE_MODS[1] * 4) && prog) {
      const dm = memo(m, `dm:${progSegs.join('.')}`, () => M.messageAt(m, [...progSegs, 'patch', 0, 'data<DwxModel>']));
      // the modulators the list holds (a built-in route's: its LFOs, EGs or key tracks only; the unit refuses others)
      (dm?.common?.voice_modulator || []).forEach((vm, i) => {
        const u = VOICE_MODS[0] + 4 * i;
        if (i < VOICE_MODS[1] && M.memberOf(vm) && all.some((o) => o[0] === u)) out.push([u, String(vm.name || `Modulator ${i + 1}`).trim()]);
      });
    }
    return out.sort((a, b) => a[0] - b[0]);
  });
  if (current === undefined || base.some((o) => o[0] === current)) return base;
  const t = current < 0 ? `Source type ${-1 - current}` : (optionsOf(d) || []).find((o) => o[0] === current)?.[1] ?? srcText(m, current, progSegs);
  return [...base, [current, t]].sort((a, b) => a[0] - b[0]);
}
function srcText(m, u, progSegs) {
  const { type, oi } = M.sourceOf(u);
  if (u >= 714 && u < 842 && progSegs) {
    const vm = M.messageAt(m, [...progSegs, 'patch', 0, 'data<DwxModel>', 'common', 'voice_modulator', Math.floor((u - 714) / 4)]);
    return `${String(vm?.name || `Modulator ${Math.floor((u - 714) / 4) + 1}`).trim()}${oi ? ` (output ${oi + 1})` : ''}`;
  }
  return `Source ${type}${oi ? ` (output ${oi + 1})` : ''}`;
}
/** The Program a path is in: its segments, or null (a Performance's own). */
function progOf(kind, segs) {
  if (kind === 'prog') return [];
  return segs[0] === 'track' && (segs[1] === 0 || segs[1] === 1) && segs[2] === 'instrument_track' && segs[3] === 'Program' ? segs.slice(0, 4) : null;
}

// ------------------------------------------------------------------ wavetables
// A wavetable is chosen by its uuid: the factory ones by their number in the unit's list and name (the OS's library
// files); others (user wavetables) as they are met, named when the link tells their names (setWavetableNames).
const WT_INDEX = new Map(WAVETABLES.map(([x], i) => [x, i + 1]));
const userTables = new Map(); // uuid hex -> {u, name}
let userVersion = 0;
const pad3 = (n) => String(n).padStart(3, '0');
const WT_BASE = [[0, 'None'], ...WAVETABLES.map(([, n], i) => [i + 1, `${pad3(i + 1)} ${n}`])];
let wtCache = { v: -1, opts: WT_BASE };
function wtOptions() {
  if (wtCache.v === userVersion) return wtCache.opts;
  const extra = [...userTables.values()].sort((a, b) => a.u - b.u).map((t) => [t.u, `U${pad3(t.u - 999)} ${t.name}`]);
  wtCache = { v: userVersion, opts: [...WT_BASE, ...extra] };
  return wtCache.opts;
}
function wtU(bytes) {
  const x = M.hex(bytes);
  if (!x) return 0;
  const i = WT_INDEX.get(x);
  if (i) return i;
  let t = userTables.get(x);
  if (!t) { t = { u: 1000 + userTables.size, name: `User ${x.slice(-8)}` }; userTables.set(x, t); userVersion++; }
  return t.u;
}
function wtBytes(u) {
  if (!u) return new Uint8Array(0);
  if (u <= WAVETABLES.length) return M.unhex(WAVETABLES[u - 1][0]);
  for (const [x, t] of userTables) if (t.u === u) return M.unhex(x);
  return null;
}
/** Names of the unit's user wavetables (from the USB link): [[uuid hex | Uint8Array, name]]. */
export function setWavetableNames(list) {
  for (const [id, name] of list || []) {
    const x = typeof id === 'string' ? id : M.hex(id);
    if (WT_INDEX.has(x)) continue;
    const t = userTables.get(x);
    if (t) t.name = name; else userTables.set(x, { u: 1000 + userTables.size, name });
  }
  userVersion++;
}

// ------------------------------------------------------------------ scales and multisamples
// A Scale List entry's scale and a velocity layer's (or a wave sequence Sample step's) multisample are uuids of the
// unit's lists (korg-modwave-lists.js: the unit's own, read over the USB link): u = the number in the list, 0 = none
// (the uuid left out; a step's 16 zero bytes show "(Missing multisample)" on the unit); others (the user's
// multisamples) as they are met from `first` on, named when the link lists them (setMultisampleNames / setScaleNames).
function uuidList(rows, first, label, pad) {
  const index = new Map(rows.map(([x], i) => [x, i + 1]));
  const users = new Map(); // uuid hex -> {u, name}
  let version = 0;
  let cache = { v: -1, opts: null };
  const base = [[0, 'None'], ...rows.map(([, n], i) => [i + 1, `${String(i + 1).padStart(pad, '0')} ${n}`])];
  const self = {
    base,
    /** The list's number of a uuid (hex), or null (none of the unit's). */
    known: (x) => index.get(x) ?? null,
    options() {
      if (cache.v === version) return cache.opts;
      const extra = [...users.values()].sort((a, b) => a.u - b.u).map((t) => [t.u, `U${String(t.u - first + 1).padStart(3, '0')} ${t.name}`]);
      cache = { v: version, opts: [...base, ...extra] };
      return cache.opts;
    },
    uOf(bytes) {
      const x = M.hex(bytes);
      if (!x || /^0+$/.test(x)) return 0;
      const i = index.get(x);
      if (i) return i;
      let t = users.get(x);
      if (!t) { t = { u: first + users.size, name: `${label} ${x.slice(-8)}` }; users.set(x, t); version++; }
      return t.u;
    },
    bytesOf(u, zero) {
      if (!u) return zero ? new Uint8Array(16) : new Uint8Array(0);
      if (u <= rows.length) return M.unhex(rows[u - 1][0]);
      for (const [x, t] of users) if (t.u === u) return M.unhex(x);
      return null;
    },
    setNames(list) {
      for (const [id, name] of list || []) {
        const x = typeof id === 'string' ? id : M.hex(id);
        if (index.has(x)) continue;
        const t = users.get(x);
        if (t) t.name = name; else users.set(x, { u: first + users.size, name });
      }
      version++;
    },
  };
  return self;
}
const SCALE_LIST = uuidList(SCALES, 1000, 'User scale', 2);
const MS_UUID = (row) => {
  const [c, i] = row.split('|')[0].split('.').map(Number);
  return `4b6f7267000000000002${c.toString(16).padStart(2, '0')}10${(i & 0xff).toString(16).padStart(2, '0')}${(i >> 8).toString(16).padStart(2, '0')}0000`;
};
const MS_SPLIT = MS_ROWS.split('\n').map((r) => r.split('|'));
const MS_LIST = uuidList(MS_SPLIT.map((r) => [MS_UUID(r[0]), r[1]]), 10000, 'User multisample', 4);
/** Names of the unit's scales and multisamples (from the USB link): [[uuid hex | Uint8Array, name]]. */
export const setScaleNames = (list) => SCALE_LIST.setNames(list);
export const setMultisampleNames = (list) => MS_LIST.setNames(list);
const UUID_LISTS = { scale: SCALE_LIST, ms: MS_LIST };

// A Start Offset (a velocity layer's, its Alternate one, a wave sequence Sample step's): the multisample's own. The
// unit's descriptor numbers 0..8: 0 Off (stored 0), 1..6 stored 10..15, 7 and 8 stored 1 and 2 (live 2026-12-21);
// a multisample takes 0 and its own of them (its descriptor's valid_value: every one swept, korg-modwave-lists.js),
// named in order "1st", "2nd"... (Gong: 7 and 8 shown 1st and 2nd); "Off" alone without any (the OM's "n/a"). A
// multisample changed sets an offset it lacks to Off (live 2026-12-21). The user's multisamples: none of the 373 on
// the unit has an offset; one not known is taken to have none.
const START_OFFSET = { n: 'Start Offset', t: 'STRING_LIST', min: 0, max: 8, list: ['Off', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'], vals: [0, 1, 2, 3, 4, 5, 6, 7, 8], s: { list: [[0, 0], [1, 10], [2, 11], [3, 12], [4, 13], [5, 14], [6, 15], [7, 1], [8, 2]] } };
const START_OFFSET_ID = 100853;
D[START_OFFSET_ID] = START_OFFSET;
const START_OFFSET_DESCS = new Set([853, 2501]);
const MS_OFFSETS = [[0], ...MS_SPLIT.map((r) => [0, ...[...(r[2] || '')].map(Number)])];
/** The Start Offset values a multisample (its MS_LIST number) takes. */
const offsetsOf = (msU) => MS_OFFSETS[msU] ?? [0];
/** The Start Offset choices as the unit shows them for a multisample; a value it lacks (a sound's) kept, marked. */
function startOffsetOptions(msU, cur) {
  const valid = offsetsOf(msU);
  const opts = valid.map((v, k) => [v, START_OFFSET.list[k]]);
  if (!valid.includes(cur)) opts.push([cur, `${START_OFFSET.list[cur] ?? cur} (n/a)`]);
  return opts;
}
/** Where the Start Offsets of a multisample's place are: a velocity layer's two, a wave sequence step's one. */
const offsetSegs = (msSegs) => (msSegs.at(-2) === 'multisample_reference'
  ? [[...msSegs.slice(0, -2), 'sample_start_offset'], [...msSegs.slice(0, -2), 'alternate_sample_start_offset']]
  : [[...msSegs.slice(0, -2), 'start_offset', 'value']]);
/** A multisample set: its offsets it lacks to Off, as the unit sets them. */
function offsetsFollow(m, msSegs, msU) {
  const valid = offsetsOf(msU);
  let any = false;
  for (const segs of offsetSegs(msSegs)) if (!valid.includes(M.readU(m, segs, START_OFFSET))) any = M.writeU(m, segs, START_OFFSET, 0) || any;
  return any;
}

// ------------------------------------------------------------------ values that set others (the unit's own)
const readInt = (m, segs) => M.num(M.rawAt(m, segs));
const putInt = (m, segs, v) => (readInt(m, segs) === v ? false : !!M.putAt(m, segs, v));
function coupled(m, leaf) {
  const rel = leaf.rel.join('.');
  const base = leaf.base;
  let any = false;
  if (/^SlopedDiscreteRange/.test(leaf.tkey)) {
    // the fade starts follow the zone (probe of 2026-12-16: Bottom Key moves both, Top Key / Top Fade Range the top
    // one, Bottom Fade Range the bottom one)
    const g = (s) => readInt(m, [...base, ...s.split('.')]);
    const lo = () => Math.max(0, Math.min(127, g('range.min.value') + g('min_slope.value')));
    const hi = () => Math.max(0, Math.min(127, g('range.max.value') - g('max_slope.value')));
    if (rel === 'range.min.value') { any = putInt(m, [...base, 'min_slope_start', 'value'], lo()) || any; any = putInt(m, [...base, 'max_slope_start', 'value'], hi()) || any; }
    if (rel === 'min_slope.value') any = putInt(m, [...base, 'min_slope_start', 'value'], lo()) || any;
    if (rel === 'range.max.value' || rel === 'max_slope.value') any = putInt(m, [...base, 'max_slope_start', 'value'], hi()) || any;
    return any;
  }
  if (leaf.tkey === 'SequenceControlParams' && /^loop_(start|end)_step\.value$/.test(rel)) {
    // the loop end follows a later loop start; in the Motion Sequence the start and end steps are the loop's
    const f = (n) => [...base, n, 'value'];
    let ls = readInt(m, f('loop_start_step'));
    let le = readInt(m, f('loop_end_step'));
    if (rel === 'loop_start_step.value' && le < ls) { le = ls; any = putInt(m, f('loop_end_step'), le) || any; }
    if (leaf.key.includes('multi_lane_step_sequencer')) {
      if (rel === 'loop_end_step.value' && ls > le) { ls = le; any = putInt(m, f('loop_start_step'), ls) || any; }
      any = putInt(m, f('start_step'), ls) || any;
      any = putInt(m, f('end_step'), le) || any;
    }
    return any;
  }
  if (leaf.key === 'vector_eg.loop_type.value') {
    // the Vector EG's Loop Type sets its lanes' loops (on the unit 2026-12-16): "1->3" / "2->3" loop forward from step
    // 1 / 2, "0<->3" / "1<->3" back and forth (the lanes' Loop Type 1) from step 0 / 1
    const u = readInt(m, ['vector_eg', 'loop_type', 'value']);
    const start = [0, 1, 2, 0, 1][u] ?? 0;
    for (const lane of [['timing_lane'], ['value_lanes', 0]]) {
      const sc = ['vector_eg', 'rhythmic_step_generator', ...lane, 'sequence_control'];
      any = putInt(m, [...sc, 'loop_start_step', 'value'], start) || any;
      any = putInt(m, [...sc, 'loop_type', 'value'], u >= 3 ? 1 : 0) || any;
    }
    return any;
  }
  // a value the unit copies to other places of the same name (the Vector EG's Mode and Loop Repeat Count into its lanes)
  const tail = leaf.rel.slice(-2).join('.');
  for (const chain of leaf.also) {
    if (chain.split('.').slice(-2).join('.') !== tail) continue;
    const r = resolve(leaf.tkey.split('/')[0], chain);
    if (!r) continue;
    const segs = [...base, ...r.segs];
    any = M.writeU(m, segs, D[leaf.desc], M.readU(m, leaf.segs, D[leaf.desc])) || any;
  }
  return any;
}

// ------------------------------------------------------------------ wave sequences: their lanes' steps
const WS_STEP_FIELDS = ['start_step', 'loop_start_step', 'loop_end_step', 'end_step'];
/** The steps of a wave sequence lane (its path: [..., 'timing_lane'] or [..., 'value_lanes', k]): their list's path. */
function wsStepsAt(m, lane) {
  if (lane[lane.length - 1] === 'timing_lane') return [...lane, 'steps'];
  const member = M.memberOf(M.messageAt(m, lane));
  return member ? [...lane, member, 'steps'] : null;
}
const wsLaneSteps = (m, lane) => { const at = wsStepsAt(m, lane); return at ? M.listAt(m, at).length : 0; };
/** The most steps a lane of a wave sequence (its rhythmic_step_generator's path) holds. */
function wsMaxSteps(m, rsg) {
  let n = wsLaneSteps(m, [...rsg, 'timing_lane']);
  for (let k = 0; k < WS_LANES.length; k++) n = Math.max(n, wsLaneSteps(m, [...rsg, 'value_lanes', k]));
  return n;
}
/** A lane's steps went from `was` to n (its step list's path): its Start, End and Loop steps stay within them, as the
 *  unit keeps them (a lane without steps has them all -1, "None"; its first step makes them 0), and the master's within
 *  the longest lane [inferred]. */
function wsSteps(m, steps, was, n) {
  const lane = steps[steps.length - 4] === 'value_lanes' ? steps.slice(0, -2) : steps.slice(0, -1);
  const fix = (sc, max) => {
    for (const f of WS_STEP_FIELDS) {
      const at = [...sc, f, 'value'];
      const v = readInt(m, at);
      putInt(m, at, max < 0 ? -1 : Math.max(0, Math.min(max, v)));
    }
  };
  fix([...lane, 'sequence_control'], n - 1);
  const rsg = steps.slice(0, steps.indexOf('rhythmic_step_generator') + 1);
  const most = wsMaxSteps(m, rsg);
  if (most) fix([...rsg, 'master_control', 'master_sequence_control'], most - 1);
  return was !== n;
}

/** A Key Track modulator's Low Key is C4 or below, its High Key C4 or above: the unit takes no other and shows C4 for
 *  one (on the unit 2026-12-16: Low Key C#4 or more and High Key B3 or less, set or sent, became C4). Some stored
 *  sounds hold a High Key below C4: shown as the unit shows it, their bytes kept until the value is changed. */
function keyRange(leaf) {
  const rel = leaf.rel?.join('.');
  if (!/^KeyTrack/.test(leaf.tkey || '') || !/^(low|high)_key\.value$/.test(rel || '')) return null;
  return rel.startsWith('low') ? [0, 60] : [60, 127];
}
function keyOrder(leaf, u) {
  const r = keyRange(leaf);
  return r ? Math.max(r[0], Math.min(r[1], u)) : u;
}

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

// ------------------------------------------------------------------ parameters
const humanize = (s) => String(s).replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
// a Performance's layer cards with names in them (Mod Source 1: the modulator's name): titled with the layer
const LAYER_CARDS = /^(Mod Source \d+|Osc \d (Sample|Layer \d+|(Layer \d+ )?Wave Seq( Steps)?)|Macros|Lane \d+|Timing Lane|Seq Master|Seq Trigger|Motion Seq|Program)$/;
function selOptions(leaf) {
  // [[u, text, member | uuid hex]]: members the unit gave its defaults for, the first of each; Filter types by name
  const out = [];
  const used = new Set();
  const members = new Set(M.oneofs(leaf.wrapper).map((f) => f.name));
  for (const [u, text, x0] of leaf.opts) {
    // no Bypass filter: the unit refuses it set alone, and a sound sent with one comes back with a Polysix filter
    // (on the unit 2026-12-16)
    if (leaf.wrapper === 'Filter' && u === 0) continue;
    let x = x0;
    if (leaf.wrapper === 'Filter' && !x0) x = FILTER_MEMBERS[u] ?? null;
    if (leaf.wrapper === 'ModulationProcess' && u === 0) x = 'off';
    if (leaf.kind === 'sel' && x && !members.has(x)) continue;
    const key = x ?? '';
    if (used.has(key)) continue;
    used.add(key);
    out.push([u, text, x]);
  }
  return out;
}
function makeParams(kind) {
  const leaves = instantiate(kind);
  const params = [];
  const byKey = new Map();
  // by its key and by its path (the translator and the routings look values up by path)
  const add = (p) => { params.push(p); byKey.set(p.key, p); byKey.set(p.meta.leaf.key, p); return p; };
  const modelOf = (d) => M.model(d);
  const families = new Map(); // a wave sequence lane's steps: element 0's leaves, by the lane's path
  for (const leaf of leaves) {
    if (leaf.step?.family) {
      const k = leaf.step.lane.join('.');
      if (!families.has(k)) families.set(k, []);
      families.get(k).push(leaf);
      continue;
    }
    const p = build(leaf);
    if (p) add(p);
  }
  // a wave sequence step's parameter, made when it is first shown
  const stepCache = new Map();
  const stepParam = (leaf0, i) => {
    const leaf = leafAt(leaf0, i);
    let p = stepCache.get(leaf.key);
    if (p === undefined) { p = build(leaf); stepCache.set(leaf.key, p); }
    return p;
  };
  return { params, byKey, leaves, families, stepParam };

  /** Element 0's leaf of a wave sequence lane's steps, for step i. */
  function leafAt(leaf0, i) {
    if (!i) return leaf0;
    const { lane, up } = leaf0.step;
    const at = lane.length;
    const from = [...lane, 0].join('.');
    const to = [...lane, i].join('.');
    const swap = (s) => s.split('|').map((x) => (x === from || x.startsWith(`${from}.`) ? to + x.slice(from.length) : x)).join('|');
    const re = (segs) => (segs.length > at ? [...segs.slice(0, at), i, ...segs.slice(at + 1)] : segs);
    return {
      ...leaf0,
      key: to + leaf0.key.slice(from.length),
      segs: re(leaf0.segs),
      base: re(leaf0.base),
      conds: leaf0.conds.map(swap),
      upath: leaf0.upath && `${up}|${i}${leaf0.upath.slice(`${up}|0`.length)}`,
      labs: leaf0.labs.map((x) => (x.at === at + 1 && x.t === 'Step 1' ? { ...x, t: `Step ${i + 1}` } : x)),
      step: { ...leaf0.step, i },
      ...(leaf0.descBy ? { descBy: { ...leaf0.descBy, segs: re(leaf0.descBy.segs) } } : {}),
    };
  }

  /** The parameter of a leaf (null: not shown). */
  function build(leaf) {
    const path = leaf.segs.join('.');
    const place = placeOf(kind, path);
    if (!place) return null;
    const L = place.layer;
    let group = place.group;
    let label;
    const progSegs = progOf(kind, leaf.segs);
    const ws = /\.wave_sequencer\.rhythmic_step_generator\./.test(path) && / Wave Seq Steps$/.test(group);
    if (ws) {
      // a wave sequence lane's settings and steps: "Timing ..." / "Lane 2 ..." (the grid's lane groups)
      if (kind === 'perf' && L) group = `${L} ${group}`;
      const li = leaf.labs.findIndex((x) => /^(Timing Lane|Value Lane \d+)$/.test(x.t));
      const lane = li < 0 ? '' : leaf.labs[li].t === 'Timing Lane' ? 'Timing' : leaf.labs[li].t.replace(/^Value /, '');
      const rest = leaf.labs.slice(li + 1).map((x) => x.t).filter((t) => !DROP.has(t));
      label = [lane, ...rest, leaf.label].filter(Boolean).join(' ');
    } else if (leaf.step) {
      group = /^vector_eg\./.test(path) ? 'Vector EG Steps' : `Steps${kind === 'perf' ? ` ${L}` : ''}`;
      // the lane's name (the unit's: "Timing Lane", "Value Lane 2") stays: every lane has the same settings
      label = `${leaf.labs.filter((x) => x.at > place.from).map((x) => x.t).filter((t) => !DROP.has(t)).join(' ')} ${leaf.label}`.trim();
      if (!/^(Timing|Value) Lane/.test(label)) {
        const lane = [...leaf.labs].reverse().find((x) => /^(Timing Lane|Value Lane \d+)$/.test(x.t));
        if (lane) label = `${lane.t} ${label}`;
      }
    } else {
      // a layer's cards that hold names: the layer in the title (a card's text boxes are drawn per title)
      if (kind === 'perf' && L && LAYER_CARDS.test(group)) group = `${L} ${group}`;
      const parts = [...leaf.labs.filter((x) => x.at > place.from && !DROP.has(x.t)).map((x) => x.t), leaf.label];
      // "Trigger" + "Trigger Source": the name once
      label = parts.filter((t, i) => !(parts[i + 1] && (parts[i + 1] === t || parts[i + 1].startsWith(`${t} `)))).join(' ').trim();
      if (leaf.tkey === 'MultiSampleSet.VelocityZone' && label === 'Type') label = 'Layer Type';
      if (leaf.kind === 'count') label = leaf.label;
    }
    // an oscillator's wavetable settings for types A and A/B, its sample settings for Sample (Oscillator Type 0 / 1 / 2)
    const osc = /^(.*oscillator[12])\.(pcm_osc|wave_table_osc)\./.exec(path);
    let conds = osc ? [...leaf.conds, `v|${osc[1]}.oscillator_type.value|${osc[2] === 'pcm_osc' ? '2' : '0,1'}`] : leaf.conds;
    // a velocity layer's settings: a Multisample layer's only. A Wave Sequence layer keeps none of them: the unit drops
    // them when a layer becomes one and when a sound is loaded with them, and shows its fixed ones (Level 100, Detune
    // 0, velocities 1..127: live 2026-12-21, partscheck V3 / J)
    const vzOwn = /^(.*\.multi_sample_set\.velocity_zone\.\d+)\.(sample_start_offset|alternate_sample_start_offset|reverse_one_shot|level_percent|detune_cents|velocity_zone\..+)$/.exec(leaf.segs.join('.'));
    if (vzOwn) conds = [...conds, `m|${vzOwn[1]}|multisample_reference`];
    const hid = conds.length ? (d) => !shown(modelOf(d), conds) : null;
    const p = { key: M.shortKey(leaf.key), label, section: place.sec, group };
    p.meta = { leaf, layer: L, progSegs };
    // the unit's object of the value, below |Current Performance|Object (a Program's: layer A's), and what it takes
    p.unitPath = kind === 'prog' && leaf.upath ? `${PROG_UNIT}${leaf.upath}` : leaf.upath ?? null;
    p.unitValue = leaf.kind === 'name' ? 'string' : leaf.kind === 'wt' || leaf.kind === 'scale' || leaf.kind === 'ms' ? 'uuid' : leaf.kind === 'count' ? null : 'int';
    const d = D[leaf.desc];
    if (leaf.kind === 'val' && leaf.descBy) {
      // the descriptor follows another value (a macro's Value: bipolar or unipolar by its Type)
      const by = leaf.descBy;
      const dOf = (data) => D[by.map[M.readU(modelOf(data), by.segs, D[by.sel])]] || d;
      p.meta.descOf = (data) => { const x = by.map[M.readU(modelOf(data), by.segs, D[by.sel])]; return D[x] ? x : leaf.desc; };
      const all = Object.values(by.map).map((x) => D[x]).filter(Boolean);
      p.min = Math.min(...all.map((x) => x.min)); p.max = Math.max(...all.map((x) => x.max));
      p.format = (u) => textOf(d, u); p.parse = (t) => parseText(d, t);
      p.get = (data) => M.readU(modelOf(data), leaf.segs, dOf(data));
      p.set = (data, u) => {
        const m = modelOf(data);
        if (M.writeU(m, leaf.segs, dOf(data), u)) { coupled(m, leaf); M.commit(data, m); }
        return data;
      };
      p.dynamic = (data) => {
        if (hid && hid(data)) return { hidden: true };
        const dd = dOf(data);
        return { min: dd.min, max: dd.max, format: (u) => textOf(dd, u), parse: (t) => parseText(dd, t) };
      };
    } else if (leaf.kind === 'val') {
      const opts = optionsOf(d);
      if (opts) p.options = opts; else { p.min = d.min; p.max = d.max; p.format = (u) => textOf(d, u); p.parse = (t) => parseText(d, t); }
      const kr = keyRange(leaf);
      if (kr && !opts) [p.min, p.max] = kr;
      p.get = kr ? (data) => keyOrder(leaf, M.readU(modelOf(data), leaf.segs, d)) : (data) => M.readU(modelOf(data), leaf.segs, d);
      p.set = (data, u) => {
        const m = modelOf(data);
        const want = keyOrder(leaf, u);
        if (kr && want === keyOrder(leaf, M.readU(m, leaf.segs, d))) return data; // shown so already: bytes kept
        if (M.writeU(m, leaf.segs, d, want)) { coupled(m, leaf); M.commit(data, m); }
        return data;
      };
      if (hid) p.dynamic = (data) => ({ hidden: hid(data) });
      if (/loop_(start|end)_step\.value$|oscillator_type\.value$/.test(leaf.key)) p.relayout = true;
      if (/master_control\.master_mode\.value$/.test(leaf.key)) {
        // the unit shows another Master Mode when one is set, but its sound keeps Master Duration (every stored sound;
        // set on the unit 2026-12-16, the edit buffer stayed the same)
        p.readOnly = true;
        p.help = 'The modwave keeps its Motion Sequences on Master Duration.';
      }
      if (/^vector_eg\.rhythmic_step_generator\.master_control\.master_sequence_control\.(start|loop_start|loop_end)_step\.value$/.test(leaf.key)) {
        // the Vector EG master's steps go no further than its End Step: the unit refused Start Step 1 and Loop Start
        // Step 1 with End Step 0 and took Loop Start Step 1 after End Step 1 (probe 2026-12-16, linkcheck 2026-12-17;
        // Loop End Step assumed the same). Every stored sound has them all 0.
        const endAt = [...leaf.segs.slice(0, -2), 'end_step', 'value'];
        const end = (data) => M.readU(modelOf(data), endAt, D[588] || d);
        const set0 = p.set;
        p.set = (data, u) => set0(data, Math.min(u, end(data)));
        p.dynamic = (data) => ({ ...(hid ? { hidden: hid(data) } : {}), max: end(data) });
      }
      if (/^vector_eg\.rhythmic_step_generator\.master_control\.master_sequence_control\.end_step\.value$/.test(leaf.key)) {
        // End Step lowered under the other steps takes them down with it, as the unit does (live 2026-12-21: Start 2,
        // Loop Start 3, Loop End 5, End 8 -> End 3 gave 2 / 3 / 3 / 3; the unit also held Start, Loop Start and Loop End
        // at End Step 8 when sent 9, 10 and 12 raw)
        const at = (n) => [...leaf.segs.slice(0, -2), n, 'value'];
        const set0 = p.set;
        p.set = (data, u) => {
          set0(data, u);
          const m = modelOf(data);
          const e = M.readU(m, leaf.segs, d);
          let any = false;
          for (const n of ['start_step', 'loop_start_step', 'loop_end_step']) {
            const dn = D[{ start_step: 587, loop_start_step: 589, loop_end_step: 590 }[n]] || d;
            if (M.readU(m, at(n), dn) > e) any = M.writeU(m, at(n), dn, e) || any;
          }
          if (any) M.commit(data, m);
          return data;
        };
      }
      const wsc = /\.wave_sequencer\.rhythmic_step_generator\.(timing_lane|value_lanes\.\d+|master_control)\.(master_)?sequence_control\.(start|end|loop_start|loop_end)_step\.value$/.exec(leaf.key);
      if (wsc) {
        // a wave sequence lane's Start, End and Loop steps: within its steps ("None" without any, as the unit shows
        // them); the master's within the longest lane's [inferred]
        const rsg = leaf.segs.slice(0, leaf.segs.indexOf('rhythmic_step_generator') + 1);
        const lane = wsc[1] === 'master_control' ? null : leaf.segs.slice(0, rsg.length + (wsc[1] === 'timing_lane' ? 1 : 2));
        const count = (m) => (lane ? wsLaneSteps(m, lane) : wsMaxSteps(m, rsg));
        const set0 = p.set;
        const get0 = p.get;
        p.get = (data) => { const m = modelOf(data); return !count(m) || readInt(m, leaf.segs) < 0 ? -1 : get0(data); };
        p.set = (data, u) => { const n = count(modelOf(data)); return n ? set0(data, Math.max(0, Math.min(u, n - 1))) : data; };
        p.format = (u) => (u < 0 ? 'None' : textOf(d, u));
        p.dynamic = (data) => {
          if (hid && hid(data)) return { hidden: true };
          const n = count(modelOf(data));
          return n ? { min: 0, max: n - 1 } : { min: -1, max: -1, readOnly: true };
        };
        p.relayout = true;
      }
      if (leaf.desc === START_OFFSET_ID) {
        // the multisample's own Start Offsets (a velocity layer's multisample, a wave sequence step's)
        const msSegs = leaf.tkey === 'MultiSampleSet.VelocityZone' ? [...leaf.base, 'multisample_reference', 'uuid'] : [...leaf.segs.slice(0, -2), 'multisample', 'uuid'];
        p.meta.msSegs = msSegs;
        p.dynamic = (data) => {
          if (hid && hid(data)) return { hidden: true };
          const m = modelOf(data);
          return { options: startOffsetOptions(MS_LIST.uOf(M.rawAt(m, msSegs)), M.readU(m, leaf.segs, d)) };
        };
      }
    } else if (leaf.kind === 'name') {
      // the name: a text box on the card (groupInfo.draw, nameBoxes below), not a control of its own. The box hands
      // its text over in PENDING and sets a new token (so the editor sees a change); get() is the text itself.
      p.hidden = true;
      p.min = 0; p.max = 2 ** 30;
      p.get = (data) => String(M.messageAt(modelOf(data), leaf.base)?.name ?? '');
      p.set = (data, v) => {
        const text = typeof v === 'string' ? v : PENDING.get(p.key);
        PENDING.delete(p.key);
        if (typeof text !== 'string' || !M.messageAt(modelOf(data), leaf.base)) return data;
        const m = modelOf(data);
        if (M.putString(m, leaf.segs, cleanText(text))) M.commit(data, m);
        return data;
      };
      p.meta.text = p.get;
      p.meta.shown = (data) => (!hid || !hid(data)) && !!M.messageAt(modelOf(data), leaf.base);
    } else if (leaf.kind === 'fixed') {
      // a type the structure fixes: shown as the unit shows it, not chosen
      const fx = leaf.fixed;
      const fd = D[fx.desc];
      p.readOnly = true;
      // the descriptor's list by the unit's integer (its 'vals' are the types offered for a new object: not these)
      p.options = [...new Set([0, ...Object.values(fx.u)])].map((u) => [u, fd?.list?.[u] ?? String(u)]);
      p.get = (data) => {
        const w = M.messageAt(modelOf(data), leaf.segs);
        if (!w) return 0;
        const mem = leaf.wrapper === 'VoiceModelPatch' ? (w.data?.length ? 'data' : null) : M.memberOf(w);
        return fx.u[mem] ?? 0;
      };
      p.set = (data) => data;
      if (fx.help) p.help = fx.help;
      if (hid) p.dynamic = (data) => ({ hidden: hid(data) });
    } else if (leaf.kind === 'scale' || leaf.kind === 'ms') {
      // a scale or a multisample of the unit's lists (a wave sequence step without one holds 16 zero bytes, and so does
      // a velocity layer made a Multisample one: "(Missing multisample)" on the unit)
      const list = UUID_LISTS[leaf.kind];
      const zero = leaf.kind === 'ms';
      const MISSING = [0, '(Missing multisample)'];
      p.options = list.base.slice(1);
      p.get = (data) => list.uOf(M.rawAt(modelOf(data), leaf.segs));
      p.set = (data, u) => {
        const b = list.bytesOf(u, zero);
        if (!b) return data;
        const m = modelOf(data);
        const put = M.putBytes(m, leaf.segs, b);
        if (put && leaf.kind === 'ms') offsetsFollow(m, leaf.segs, u);
        if (put) M.commit(data, m);
        return data;
      };
      p.dynamic = (data) => {
        if (hid && hid(data)) return { hidden: true };
        const o = list.options();
        // offered: a step's "(Missing multisample)" (the unit's new step), a layer's only where it has none; a scale's
        // "None" only where a sound has none
        if (zero) return { options: leaf.step || !p.get(data) ? [MISSING, ...o.slice(1)] : o.slice(1) };
        return { options: p.get(data) ? o.slice(1) : o };
      };
    } else if (leaf.kind === 'count') {
      // how many velocity layers a Sample oscillator has, or steps a wave sequence lane: elements added copy the last
      // layer, or are the unit's new step (as the unit filled it); a lane's steps in use follow
      const vel = leaf.elem === 'MultiSampleSet.VelocityZone';
      p.min = vel ? 1 : 0;
      p.max = leaf.max;
      p.get = (data) => M.listAt(modelOf(data), leaf.segs).length;
      p.set = (data, n) => {
        const m = modelOf(data);
        const was = M.listAt(m, leaf.segs).length;
        n = Math.max(p.min, Math.min(p.max, Math.round(n)));
        if (vel && !was) return data;
        const make = vel ? (i, list) => PB.clone(list[list.length - 1]) : () => M.newStep(leaf.elem);
        if (!M.resizeList(m, leaf.segs, n, make)) return data;
        if (!vel) wsSteps(m, leaf.segs, was, n);
        M.commit(data, m);
        return data;
      };
      p.relayout = true;
      p.help = vel
        ? `Up to ${leaf.max} velocity layers; a layer added is a copy of the last one.`
        : `Up to ${leaf.max} steps; Start, End and Loop steps stay within them.`;
      if (hid) p.dynamic = (data) => ({ hidden: hid(data) });
    } else if (leaf.kind === 'src') {
      const segs = leaf.segs.slice(0, -1);
      const sd = builtinSourceDesc(leaf.key) ?? leaf.desc;
      p.options = sourceOptions(M.initModel(kind), sd, progSegs);
      p.get = (data) => M.readSource(M.messageAt(modelOf(data), segs));
      p.set = (data, u) => { const m = modelOf(data); if (M.writeSource(m, segs, u)) M.commit(data, m); return data; };
      p.dynamic = (data) => {
        const m = modelOf(data);
        if (hid && hid(data)) return { hidden: true };
        return { options: sourceOptions(m, sd, progSegs, M.readSource(M.messageAt(m, segs))) };
      };
    } else if (leaf.kind === 'bus') {
      const segs = leaf.segs.slice(0, -1);
      p.options = optionsOf(d);
      p.get = (data) => M.readBus(M.messageAt(modelOf(data), segs));
      p.set = (data, u) => { const m = modelOf(data); if (M.writeBus(m, segs, u)) M.commit(data, m); return data; };
      if (hid) p.dynamic = (data) => ({ hidden: hid(data) });
    } else if (leaf.kind === 'wt') {
      p.options = WT_BASE.slice(1);
      p.get = (data) => wtU(M.rawAt(modelOf(data), leaf.segs));
      p.set = (data, u) => {
        const b = wtBytes(u);
        if (!b) return data;
        const m = modelOf(data);
        if (M.putBytes(m, leaf.segs, b)) M.commit(data, m);
        return data;
      };
      p.dynamic = (data) => {
        if (hid && hid(data)) return { hidden: true };
        const o = wtOptions();
        return { options: p.get(data) ? o.slice(1) : o }; // "None" only where a sound has none
      };
    } else if (leaf.kind === 'sel') {
      const opts = selOptions(leaf);
      const makeable = opts.filter(([, , x]) => !x || EMPTY_OK.has(x) || M.hasDefault(leaf.wrapper, x));
      const uOf = new Map(opts.map(([u, , x]) => [x ?? '', u]));
      const memberOfU = new Map(opts.map(([u, , x]) => [u, x]));
      const other = M.oneofs(leaf.wrapper).filter((f) => !uOf.has(f.name)).map((f, i) => [1000 + i, humanize(f.name), f.name]);
      for (const [u, , x] of other) { uOf.set(x, u); memberOfU.set(u, x); }
      const base = makeable.map(([u, t]) => [u, t]);
      p.options = base;
      p.get = (data) => {
        const w = M.messageAt(modelOf(data), leaf.segs);
        const mem = M.memberOf(w);
        return uOf.get(mem ?? '') ?? (mem ? 0 : base[0]?.[0] ?? 0);
      };
      p.set = (data, u) => {
        if (!memberOfU.has(u)) return data;
        const m = modelOf(data);
        if (M.setMember(m, leaf.segs, memberOfU.get(u))) M.commit(data, m);
        return data;
      };
      p.dynamic = (data) => {
        if (hid && hid(data)) return { hidden: true };
        const u = p.get(data);
        if (base.some((o) => o[0] === u)) return {};
        const o = [...opts, ...other].find((x) => x[0] === u);
        return { options: [...base, [u, o ? o[1] : String(u)]].sort((a, b) => a[0] - b[0]) };
      };
      p.relayout = true;
    } else if (leaf.kind === 'fx') {
      const opts = selOptions(leaf);
      const uOf = new Map(opts.map(([u, , x]) => [x, u]));
      const uuidOfU = new Map(opts.map(([u, , x]) => [u, x]));
      const slotTypes = FX_SLOTS.find((s) => s[0].test(leaf.key))?.[1];
      const all = opts.map(([u, t]) => [u, t]);
      const base = slotTypes ? all.filter(([, t]) => slotTypes.includes(t)) : all;
      p.options = base;
      p.get = (data) => {
        const x = M.hex(M.messageAt(modelOf(data), leaf.segs)?.type_uuid);
        return uOf.get(x) ?? (x ? 1000 : 0);
      };
      p.set = (data, u) => {
        const x = uuidOfU.get(u);
        if (!x || !base.some((o) => o[0] === u)) return data;
        const m = modelOf(data);
        if (M.setEffectType(m, leaf.segs, x)) M.commit(data, m);
        return data;
      };
      p.dynamic = (data) => {
        if (hid && hid(data)) return { hidden: true };
        const u = p.get(data);
        if (base.some((o) => o[0] === u)) return {};
        return { options: [...base, [u, all.find((o) => o[0] === u)?.[1] ?? 'Unknown effect']].sort((a, b) => a[0] - b[0]) };
      };
      p.relayout = true;
    }
    if (leaf.approx) p.help = 'Not checked on the modwave yet: the range and text are those of a similar setting.';
    p.gene = leaf.kind === 'name' || leaf.kind === 'fixed' || leaf.kind === 'count' ? false : isGene(kind, leaf, p);
    if (!p.gene) p.generator = false;
    return p;
  }
}

// the Generator's settings: what shapes a layer's sound (not MIDI, zones, routings, names, steps, tempo, scales,
// outputs, the Performance page, the effects' own settings, the modulators' types: the routings name them)
const NOT_GENE = /midi|mixer_midi_control|use_global|enable_track|\.mute\.|\.solo\.|enable_midi|key_zone|velocity_zone|hold_range|tempo|scale|common\.send|common\.output|audio_output_channel|common_fx_lfo|chord_processor|layer_rotate|\.trigger\.|track\.2\.|kaoss_physics|vector_eg\.|pcm_osc|load_mode|damper|random_pitch|octave_shift|\.tune_cents|transpose|voice_assignment_settings\.(hold|chord|mono_priority|stealing)|macro_modifiers|assignable_macro|data<\w+Effect>|arpeggiator|voice_modulator\.\d+(\.modulation_processor\.process\.\d+)?#type|multi_lane_step_sequencer/;
function isGene(kind, leaf, p) {
  if (leaf.step || leaf.kind === 'src' || leaf.kind === 'bus' || leaf.approx || p.section === 'perf' || p.section === 'vk') return false;
  return !NOT_GENE.test(leaf.key);
}

// ------------------------------------------------------------------ modulation routings
const ROUTES = { prog: [{ scope: '', root: [], rows: 64 }], perf: [
  { scope: 'A', root: ['track', 0, 'instrument_track', 'Program'], rows: 64 },
  { scope: 'B', root: ['track', 1, 'instrument_track', 'Program'], rows: 64 },
  { scope: 'P', root: [], rows: 32, skip: (at) => at.length === 4 && at[0] === 'track' && at[2] === 'instrument_track' && at[3] === 'Program' },
] };
const routesOf = (m, sc) => memo(m, `routes:${sc.scope}`, () => M.modulationsUnder(m, sc.root, sc.skip || null));
const intDescCache = new Map();
/** The descriptors of a route: {src, imod, amt} (by the probe's rows for its destination, else its kind). */
function routeDescs(kind, byKey, route) {
  const hk = `${kind}:${route.holder.join('.')}:${route.list}`;
  let x = intDescCache.get(hk);
  if (x) return x;
  const hp = (kind === 'prog' ? PROG_PREFIX : '') + route.holder.join('.');
  const at = (tail) => { const r = pRow(`${hp}.${route.list}.modulation.0.${tail}`); return r ? Number(r[2]) : null; };
  const dest = destOf(kind, byKey, route);
  const destDesc = dest?.meta?.leaf?.desc;
  let amt = at('intensity.float_value') ?? at('intensity.int_value') ?? (destDesc != null ? INT[destDesc] : null);
  let approx = false;
  if (amt == null && destDesc != null) {
    // the intensity "<destination> Modulation Intensity" of a destination described the same way (the unit's: its id
    // + 1; one inferred from its destination: approx 'inferred'), else of another of that name, else the next id's
    const de = D[destDesc];
    const name = `${de?.n} Modulation Intensity`;
    const same = (k) => { const x = D[Number(k) - 1]; return !!x && !!de && x.n === de.n && x.min === de.min && x.max === de.max; };
    const inferred = (k) => /^inferred/.test(D[k].approx || '');
    let id = Object.keys(D).find((k) => D[k].n === name && same(k));
    if (id != null) approx = inferred(id) ? 'inferred' : false;
    else {
      id = Object.keys(D).find((k) => D[k].n === name && !inferred(k));
      if (id == null && D[destDesc + 1] && /Intensity$/.test(D[destDesc + 1].n)) id = destDesc + 1;
      approx = true;
    }
    amt = id != null ? Number(id) : null;
  }
  if (amt == null || !D[amt]) { amt = 71; approx = 'unknown'; }
  const voice = route.holder.some((s) => s === 'data<DwxModel>');
  const scopeDesc = kind === 'perf' && !progOf(kind, route.holder) ? 577 : voice ? 679 : 625;
  x = { src: at('source.type') ?? scopeDesc, imod: at('intensity_mod_source.type') ?? scopeDesc, amt, approx };
  intDescCache.set(hk, x);
  return x;
}
const INT_HELP = {
  unknown: 'The intensity\'s range is not known for this destination yet: shown as a percentage.',
  inferred: 'Not read from the modwave yet: the range and text follow the destination\'s.',
  similar: 'Not checked on the modwave yet: the range and text are those of a similar setting\'s intensity.',
};
/** The intensity descriptor of a route now: its destination's descriptor may follow another value (a macro's Value:
 *  bipolar or unipolar by its Type), and the intensity with it (70 -> 71, 72 -> 73). */
function routeAmt(kind, byKey, route, data) {
  const ds = routeDescs(kind, byKey, route);
  const dd = destOf(kind, byKey, route)?.meta?.descOf;
  if (!dd) return ds.amt;
  const x = dd(data);
  const id = INT[x] ?? Number(Object.keys(D).find((k) => D[k].n === `${D[x]?.n} Modulation Intensity`));
  return D[id] ? id : ds.amt;
}
/** The parameter a route modulates (or null). */
function destOf(kind, byKey, route) {
  const hk = route.holder.join('.');
  return byKey.get(`${hk}.value`) || byKey.get(`${hk}.modulation.intensity.float_value`) || null;
}
function destText(kind, byKey, route) {
  const p = destOf(kind, byKey, route);
  if (p) return `${p.group}: ${p.label}`;
  const segs = route.holder.filter((s) => typeof s === 'string' && !/^data</.test(s));
  return humanize(segs.slice(-2).join(' '));
}

function routeParams(kind, byKey) {
  const out = [];
  for (const sc of ROUTES[kind]) {
    const sec = kind === 'prog' ? 'mod' : sc.scope === 'P' ? 'vk' : `${sc.scope}mod`;
    const progSegs = sc.scope === 'P' ? null : sc.root;
    for (let i = 0; i < sc.rows; i++) {
      const group = sc.scope === 'P' ? `Perf Mod ${i + 1}` : `Mod ${i + 1}`;
      const k = `mod.${sc.scope || 'L'}.${i}`;
      const routeAt = (data) => { const m = M.model(data); return { m, r: routesOf(m, sc)[i] || null }; };
      const msgOf = (m, r) => M.modulationOf(m, r);
      // the unit's object of a routing's value: <destination>|<its i-th modulation>|Source (a built-in modulation's
      // list: <...>|Intensity Modulations|i|...); the row's routing is the sound's i-th, so the path is the data's
      const pathOf = (field) => (data) => {
        const { r } = routeAt(data);
        const du = r && destOf(kind, byKey, r)?.unitPath;
        if (!du) return null;
        return `${r.list === 'intensity_modulation' ? du.replace(/\|Intensity$/, '|Intensity Modulations') : du}|${r.i}|${field}`;
      };
      const base = { section: sec, group, generator: false, gene: false, meta: { route: true, scope: sc.scope, i }, unitPath: null, unitValue: 'int' };
      out.push({
        ...base, unitValue: null, key: `${k}.dest`, label: 'Destination', readOnly: true, options: [[0, '']], get: () => 0, set: (d) => d,
        dynamic: (data) => { const { r } = routeAt(data); return r ? { options: [[0, destText(kind, byKey, r)]] } : { hidden: true }; },
      });
      const srcParam = (field, label) => ({
        ...base, key: `${k}.${field === 'source' ? 'src' : 'imod'}`, label, unitPathOf: pathOf(field === 'source' ? 'Source' : 'Intensity Mod Source'), options: sourceOptions(M.initModel(kind), sc.scope === 'P' ? 577 : 625, progSegs),
        get: (data) => { const { m, r } = routeAt(data); return r ? M.readSource(msgOf(m, r)?.[field]) : 0; },
        set: (data, u) => {
          const { m, r } = routeAt(data);
          if (r && M.writeSource(m, [...r.holder, r.list, 'modulation', r.i, field], u)) M.commit(data, m);
          return data;
        },
        dynamic: (data) => {
          const { m, r } = routeAt(data);
          if (!r) return { hidden: true };
          const ds = routeDescs(kind, byKey, r);
          return { options: sourceOptions(m, field === 'source' ? ds.src : ds.imod, progOf(kind, r.holder), M.readSource(msgOf(m, r)?.[field])) };
        },
      });
      out.push(srcParam('source', 'Source'));
      out.push({
        ...base, key: `${k}.amt`, label: 'Intensity', unitPathOf: pathOf('Intensity'), min: D[71].min, max: D[71].max, format: (u) => textOf(D[71], u),
        get: (data) => { const { m, r } = routeAt(data); if (!r) return 0; return fromStored(D[routeAmt(kind, byKey, r, data)], M.valueOf(msgOf(m, r)?.intensity)); },
        set: (data, u) => {
          const { m, r } = routeAt(data);
          if (!r) return data;
          const dd = D[routeAmt(kind, byKey, r, data)];
          const want = clampU(dd, u);
          if (fromStored(dd, M.valueOf(msgOf(m, r)?.intensity)) === want) return data;
          if (M.writeIntensity(m, r, toStored(dd, want))) M.commit(data, m);
          return data;
        },
        dynamic: (data) => {
          const { r } = routeAt(data);
          if (!r) return { hidden: true };
          const ds = routeDescs(kind, byKey, r);
          const dd = D[routeAmt(kind, byKey, r, data)];
          return { min: dd.min, max: dd.max, format: (u) => textOf(dd, u), parse: (t) => parseText(dd, t), ...(ds.approx ? { help: INT_HELP[ds.approx] || INT_HELP.similar } : {}) };
        },
      });
      out.push(srcParam('intensity_mod_source', 'Intensity Mod'));
    }
  }
  return out;
}

// ------------------------------------------------------------------ the Motion Sequence and Vector EG steps
/** The step grid of a card: lanes by lane and setting, 64 steps (5 for the Vector EG), the steps in use bright. */
function stepPattern(params, group) {
  const steps = params.filter((p) => p.group === group && p.meta?.leaf?.step);
  const lanes = new Map(); // lane path -> {label, fields: Map(field -> {label, desc, steps: []})}
  for (const p of steps) {
    const { leaf } = p.meta;
    const lk = leaf.step.lane.join('.');
    if (!lanes.has(lk)) lanes.set(lk, { key: lk, segs: leaf.step.lane, fields: new Map(), conds: leaf.conds.filter((c) => !c.startsWith(`e|${lk}.`)) });
    const field = leaf.segs.slice(leaf.step.lane.length + 1).join('.');
    const lane = lanes.get(lk);
    if (!lane.fields.has(field)) lane.fields.set(field, { label: leaf.label, desc: leaf.desc, kind: leaf.kind, steps: [] });
    lane.fields.get(field).steps[leaf.step.i] = p;
  }
  const laneName = (segs) => {
    const s = segs.join('.');
    const v = /value_lanes\.(\d+)/.exec(s);
    return /timing_lane/.test(s) ? 'Timing' : v ? (/^vector_eg/.test(s) ? 'Vector' : `Lane ${+v[1] + 1}`) : 'Steps';
  };
  return ({ data }) => {
    const m = M.model(data);
    const groups = [];
    const out = [];
    let length = 1;
    for (const lane of lanes.values()) {
      if (!shown(m, lane.conds)) continue;
      const ctl = [...lane.segs.slice(0, -1), 'sequence_control'];
      const end = Math.max(1, readInt(m, [...ctl, 'end_step', 'value']) + 1);
      const label = laneName(lane.segs);
      const member = lane.segs[lane.segs.length - 2];
      groups.push({ key: lane.key, label: typeof member === 'string' && member !== 'timing_lane' && label !== 'Vector' ? `${label}: ${humanize(member.replace(/^fixed_mod_/, ''))}` : label });
      for (const f of lane.fields.values()) {
        const d = D[f.desc];
        const names = d.t === 'TOGGLE' ? ['Off', 'On'] : d.list && d.t === 'STRING_LIST' ? d.list : undefined;
        const st = f.steps.filter(Boolean);
        length = Math.max(length, st.length);
        out.push({ label: f.label, kind: 'bar', steps: st, min: d.min, max: d.max, zero: d.min < 0 && d.max > 0 ? 0 : d.min, end, group: lane.key, ...(names ? { names } : {}) });
      }
    }
    return { length, end: length, groups, lanes: out };
  };
}

/**
 * A wave sequence's step grid (a "Wave Seq Steps" card): the timing lane and the six value lanes, each a group with its
 * settings in the header (Steps, Start / End / Loop steps, ...), its steps as many as the lane holds (made when shown:
 * stepParam); the grid as long as the longest lane, steps a lane lacks drawn faint and inert.
 */
function wsPattern(params, group, families, stepParam) {
  const own = params.filter((p) => p.group === group);
  const counts = own.filter((p) => p.meta?.leaf?.kind === 'count');
  const lanes = counts.map((c) => {
    const steps = c.meta.leaf.segs;
    const value = steps[steps.length - 4] === 'value_lanes';
    const base = (value ? steps.slice(0, -2) : steps.slice(0, -1)).join('.');
    const member = value ? steps[steps.length - 2] : null;
    const k = value ? steps[steps.length - 3] : -1;
    return {
      key: base, steps, count: c, family: families.get(steps.join('.')) || [],
      label: value ? `Lane ${k + 1}` : 'Timing', title: value ? wsLaneName(member) : 'Timing',
      header: [],
    };
  });
  for (const p of own) {
    if (p.hidden) continue;
    const k = p.meta.leaf.key;
    const lane = lanes.find((l) => k === `${l.key}#type` || k.startsWith(`${l.key}.`)) || lanes[0];
    if (lane) lane.header.push(p);
  }
  for (const l of lanes) l.header.sort((a, b) => (a === l.count ? -1 : b === l.count ? 1 : 0));
  const namesOf = (p) => (p.options ? Object.fromEntries(p.options) : null);
  return ({ data }) => {
    const m = M.model(data);
    const groups = [];
    const out = [];
    let length = 1;
    const shownLanes = [];
    for (const l of lanes) {
      if (l.count.dynamic?.(data)?.hidden) continue;
      const n = M.listAt(m, l.steps).length;
      length = Math.max(length, n);
      shownLanes.push([l, n]);
    }
    for (const [l, n] of shownLanes) {
      groups.push({ key: l.key, label: l.label, title: l.title, header: l.header });
      const sc = [...M.segsOf(l.key), 'sequence_control', 'end_step', 'value'];
      const end = n ? Math.max(0, Math.min(n, readInt(m, sc) + 1)) : 0;
      for (const leaf0 of l.family) {
        const p0 = stepParam(leaf0, 0);
        if (!p0) continue;
        const v0 = p0.dynamic ? { ...p0, ...p0.dynamic(data) } : p0;
        const names = namesOf(v0);
        const min = names ? Math.min(...Object.keys(names).map(Number)) : v0.min;
        const max = names ? Math.max(...Object.keys(names).map(Number).filter((u) => u < 10000)) : v0.max;
        const steps = [];
        for (let i = 0; i < n; i++) steps.push(stepParam(leaf0, i));
        for (let i = n; i < length; i++) {
          steps.push({ key: `${p0.key}~${i}`, label: p0.label, min, max, readOnly: true, get: () => min, set: (d) => d, format: () => '' });
        }
        out.push({
          label: leaf0.label, kind: 'bar', steps, min, max, zero: min < 0 && max > 0 ? 0 : min, end, group: l.key,
          ...(names ? { names } : {}),
        });
      }
    }
    return { length, end: length, groups, lanes: out };
  };
}

// ------------------------------------------------------------------ envelopes on the cards
const ENV = (ps) => {
  const k = (rx) => ps.find((p) => rx.test(p.label))?.key;
  const keys = { delay: k(/(^| )Delay Time$/), attack: k(/(^| )Attack Time$/), hold: k(/(^| )Hold Time$/), decay: k(/(^| )Decay Time$/), sustain: k(/(^| )Sustain Level$/), release: k(/(^| )Release Time$/) };
  if (!keys.attack || !keys.release) return false;
  for (const x of Object.keys(keys)) if (!keys[x]) delete keys[x];
  const descOf = (key) => D[ps.find((p) => p.key === key)?.meta?.leaf?.desc];
  return { keys, time: (v, key) => toStored(descOf(key), v), level: (v, key) => Math.max(0, Math.min(1, toStored(descOf(key), v) / 100)) };
};

// ------------------------------------------------------------------ names
// The names of a sound's objects (a modulator's, an effect's, a lane's, a macro's, a track's): a text box each on the
// object's card (groupInfo.draw). A box hands its text to its parameter through PENDING and sets a new token, so the
// editor sees a change and writes it (p.set takes the waiting text; a string set directly is taken as it is).
const PENDING = new Map();
let pendingToken = 0;
const cleanText = (t) => String(t).replace(/[\u0000-\u001f\u007f]/g, '');
function nameBoxes(group, names, byKey, envelope) {
  // the card's envelopes as the editor would draw them (a draw takes their place): groupInfo.envelope's, or those
  // findEnvelopes sees in the card's knobs (an effect's attack / release); the values of the card's knobs
  const valueOf = (data) => (key) => {
    const p0 = byKey.get(key);
    if (!p0) return null;
    const p = p0.dynamic ? { ...p0, ...p0.dynamic(data) } : p0;
    const v = p.get(data);
    const fmt = (x) => (p.options ? p.options.find((o) => o[0] === x)?.[1] ?? String(x) : p.format ? p.format(x) : String(x));
    return { v, min: p.min, max: p.max, text: fmt(v), label: p.label, format: fmt, readOnly: !!p.readOnly };
  };
  let card = null; // the card's parameters (this layer's: the names' place), found at the first draw
  const specsOf = (data) => {
    card ??= [...new Set(byKey.values())].filter((q) => q.group === group && q.meta?.layer === names[0].meta.layer && !q.hidden);
    const ps = card.filter((q) => !(q.dynamic && q.dynamic(data).hidden));
    if (envelope) { const s = ENV(ps); return s ? [].concat(s) : []; }
    return findEnvelopes(group, ps.map((q) => {
      const v = q.dynamic ? { ...q, ...q.dynamic(data) } : q;
      return { key: q.key, label: q.label, knob: !v.readOnly && !v.options };
    }));
  };
  return ({ data, set, prev }) => {
    let box = prev?.mwNames ? prev : null;
    if (!box) {
      box = h('div.mw-names', { style: { display: 'flex', flexWrap: 'wrap', gap: '6px 16px', margin: '4px 0' } });
      box.mwNames = { rows: new Map(), set: null, envs: [], envHolder: h('div') };
      for (const p of names) {
        const inp = h('input.name-input', {
          type: 'text', maxLength: NAME_LENGTH, spellcheck: 'false', autocomplete: 'off', 'aria-label': `${group} ${p.label}`,
          title: `Up to ${NAME_LENGTH} characters. Enter or leaving the box sets the name.`, style: { width: `${NAME_LENGTH + 2}ch` },
        });
        inp.addEventListener?.('keydown', (ev) => { if (ev.key === 'Enter') inp.blur?.(); });
        inp.addEventListener?.('change', () => { PENDING.set(p.key, cleanText(inp.value)); box.mwNames.set?.(p.key, ++pendingToken); });
        const row = h('label.name-field', h('span.muted', p.label), inp);
        box.mwNames.rows.set(p.key, { row, inp });
        box.append(row);
      }
      box.append(box.mwNames.envHolder);
      if (box.mwNames.envHolder.style) box.mwNames.envHolder.style.flexBasis = '100%';
    }
    box.mwNames.set = set;
    for (const p of names) {
      const { row, inp } = box.mwNames.rows.get(p.key);
      if (row.style) row.style.display = p.meta.shown(data) ? '' : 'none';
      if (inp.ownerDocument?.activeElement !== inp) inp.value = p.get(data);
    }
    const get = valueOf(data);
    const setOk = (key, v) => { const x = get(key); if (x && !x.readOnly) set(key, v); };
    const was = box.mwNames.envs;
    const els = specsOf(data).map((spec, i) => envelopeGraph({ spec, get, set: setOk, prev: was[i] }));
    if (els.length !== was.length || els.some((e, i) => e !== was[i])) { clear(box.mwNames.envHolder); box.mwNames.envHolder.append(...els); }
    box.mwNames.envs = els;
    return box;
  };
}
const nameOf = (d) => { const m = M.model(d); return String(m.root.name ?? m.info.name ?? '').replace(/\s+$/, ''); };
function setName(d, text) {
  const m = M.model(d);
  const name = String(text).slice(0, NAME_LENGTH);
  if ((m.root.name ?? '') === name && (m.info.name ?? '') === name) return d;
  m.root.name = name;
  PB.edited(m.root);
  m.info.name = name;
  M.commit(d, m);
  return d;
}

// ------------------------------------------------------------------ files
/** The editor's data of a stored sound (or null): its kind from the stored type. */
export function dataOfItem(x) {
  const kind = x.type === 'Performance' ? 'perf' : x.type === 'Program' ? 'prog' : null;
  return kind ? M.pack(kind, x.data, x.info) : null;
}
/** The sounds of a file the editor opens: [{object, name, data, category}]. */
export function soundsOf(bytes) {
  let list = [];
  try { list = F.itemsOf(bytes); } catch { list = []; }
  const out = [];
  for (const x of list) {
    const data = dataOfItem(x);
    if (!data) continue;
    let info = null;
    try { info = F.infoOf(x.info); } catch { info = null; }
    out.push({ object: x.type === 'Performance' ? 'perf' : 'prog', name: String(info?.name ?? '').trim() || x.type, data, category: info?.instrument_main_category?.[0] || '' });
  }
  return out;
}
/** A stored sound ("Korg" container: the sound and its ObjectInfo) of editor data. */
export function itemOf(d) {
  const u = M.unpack(d);
  if (!u) { if (M.isCut(d)) M.model(d); return null; } // a sound cut short: its CutShort error
  return F.writeItem({ type: M.KINDS[u.kind].type, data: u.msg, info: u.info });
}
/** The file the modwave Editor/Librarian saves for one sound (.mwperf / .mwprog). */
export const fileOf = (d) => F.singleFile(itemOf(d));

// ------------------------------------------------------------------ translators (Head Library)
const val = (P0, d, key) => { const p = P0.get(key); return p ? p.get(d) : undefined; };
const sec = (P0, d, key) => { const p = P0.get(key); return p ? toStored(D[p.meta.leaf.desc], p.get(d)) : undefined; };
const setSec = (P0, d, key, x) => { const p = P0.get(key); if (p && typeof x === 'number') p.set(d, fromStored(D[p.meta.leaf.desc], x)); };
const T0 = 0.05;
const time01 = (s) => Math.max(0, Math.min(1, Math.log(1 + (s ?? 0) / T0) / Math.log(1 + 60 / T0)));
const time01s = (u) => T0 * (Math.exp((u ?? 0) * Math.log(1 + 60 / T0)) - 1);
function translator(kind, byKey) {
  const pre = kind === 'perf' ? 'track.0.instrument_track.Program.' : '';
  const v = `${pre}patch.0.data<DwxModel>.`;
  const filterKey = (m, d, field) => {
    const f = M.messageAt(m, M.segsOf(`${v}filter`));
    const mem = M.memberOf(f);
    return mem ? `${v}filter.${mem}.common.${field}.value` : null;
  };
  const amp = (k) => `${v}amp_eg.${k}.value`;
  return {
    toCommon(d) {
      const m = M.model(d);
      const u = M.unpack(d);
      const unison = val(byKey, d, `${pre}voice_assignment_settings.num_unison_voices.value`) ?? 1;
      const mode = val(byKey, d, `${pre}voice_assignment_settings.mode.value`) ?? 0;
      const fk = filterKey(m, d, 'frequency_semitones');
      const fmem = M.memberOf(M.messageAt(m, M.segsOf(`${v}filter`))) || '';
      const wt = (n) => { const x = val(byKey, d, `${v}oscillator${n}.wave_table_osc.wave_table_a_uuid`); return x ? (wtOptions().find((o) => o[0] === x)?.[1] ?? '').replace(/^\S+\s/, '') : ''; };
      return {
        model: COMMON_MODEL, kind: 'patch',
        voice: {
          mode: unison > 1 ? 'unison' : mode ? 'mono' : 'poly',
          portamento: { on: !!val(byKey, d, `${v}pitch.portamento.enable.value`), time: time01(sec(byKey, d, `${v}pitch.portamento.time_secs.value`)) },
          bendUp: val(byKey, d, `${v}pitch.pitch_bend_range_up.value`) ?? 2,
          bendDown: -(val(byKey, d, `${v}pitch.pitch_bend_range_down.value`) ?? 2),
          octave: val(byKey, d, `${v}pitch.transpose_octaves.value`) ?? 0,
        },
        osc: [1, 2].map((n) => ({ wave: `rom:${wt(n) || 'wavetable'}`, level: (sec(byKey, d, `${v}oscillator${n}.level_percent.value`) ?? 100) / 100 })),
        filter: fk ? {
          type: /high_pass/.test(fmem) ? 'hpf' : /band_pass/.test(fmem) ? 'bpf' : 'lpf',
          slope: /four_pole|polysix/.test(fmem) ? 24 : 12,
          cutoff: (() => { const p = byKey.get(fk); return p ? (p.get(d) - D[p.meta.leaf.desc].min) / Math.max(1, D[p.meta.leaf.desc].max - D[p.meta.leaf.desc].min) : 0.5; })(),
          resonance: (sec(byKey, d, filterKey(m, d, 'resonance_percent')) ?? 0) / 100,
        } : { type: 'off' },
        amp: {
          level: (sec(byKey, d, `${v}amp.level_percent.value`) ?? 100) / 100,
          env: { attack: time01(sec(byKey, d, amp('attack_time_secs'))), decay: time01(sec(byKey, d, amp('decay_time_secs'))), sustain: (sec(byKey, d, amp('sustain_level_percent')) ?? 100) / 100, release: time01(sec(byKey, d, amp('release_time_secs'))) },
        },
        // the whole sound (base64), for the other kind of this editor (a performance's layer A as a program)
        extra: { family: FAMILY, kind, name: nameOf(d), msg: u ? toBase64(u.msg) : null, info: u ? toBase64(u.info) : null },
      };
    },
    fromCommon(c, base) {
      const report = emptyReport();
      const ex = c?.extra;
      // its bytes: base64 (byte lists before)
      const bytesOf = (x) => (typeof x === 'string' ? fromBase64(x) : Uint8Array.from(x || []));
      if (ex?.family === FAMILY && (typeof ex.msg === 'string' || Array.isArray(ex.msg))) {
        if (ex.kind === kind) { report.mapped.push(`the whole ${kind === 'perf' ? 'performance' : 'program'}`); return { data: M.pack(kind, bytesOf(ex.msg), bytesOf(ex.info)), report }; }
        if (ex.kind === 'perf' && kind === 'prog') {
          const perf = PB.decode(bytesOf(ex.msg), 'Performance');
          const p = perf.track?.[0]?.instrument_track?.Program;
          if (p) {
            const info = PB.encode(PB.create('ObjectInfo', { name: String(p.name || perf.name || 'Program'), instrument_main_category: ['User', 'None'], product: 'x19110' }));
            report.mapped.push('the performance\'s layer A program');
            report.dropped.push('layer B and the performance\'s settings');
            return { data: M.pack('prog', PB.encode(p), info), report };
          }
        }
        if (ex.kind === 'prog' && kind === 'perf') {
          const d = base && M.kindOf(base) === 'perf' ? Uint8Array.from(base) : M.initPerformance();
          const m = M.model(d);
          const t = m.root.track?.[0]?.instrument_track;
          if (t) {
            t.Program = PB.decode(bytesOf(ex.msg), 'Program');
            PB.edited(m.root, m.root.track[0], t);
            m.subs.clear();
            M.commit(d, m);
            report.mapped.push('the program, as layer A');
            return { data: d, report };
          }
        }
      }
      const d = base && M.kindOf(base) === kind ? Uint8Array.from(base) : M.initData(kind);
      const v0 = c?.voice;
      if (v0) {
        if (v0.portamento) {
          byKey.get(`${v}pitch.portamento.enable.value`)?.set(d, v0.portamento.on ? 1 : 0);
          if (v0.portamento.time !== undefined) setSec(byKey, d, `${v}pitch.portamento.time_secs.value`, time01s(v0.portamento.time));
        }
        if (typeof v0.bendUp === 'number') byKey.get(`${v}pitch.pitch_bend_range_up.value`)?.set(d, Math.round(v0.bendUp));
        if (typeof v0.bendDown === 'number') byKey.get(`${v}pitch.pitch_bend_range_down.value`)?.set(d, Math.round(-v0.bendDown));
        if (typeof v0.octave === 'number') byKey.get(`${v}pitch.transpose_octaves.value`)?.set(d, Math.round(v0.octave));
        report.mapped.push('Glide, bend range, octave');
      }
      (c?.osc || []).slice(0, 2).forEach((o, i) => { if (typeof o.level === 'number') setSec(byKey, d, `${v}oscillator${i + 1}.level_percent.value`, o.level * 100); });
      if (c?.osc?.length) report.approximated.push('Oscillator levels (the waves stay the modwave\'s wavetables)');
      const env = c?.amp?.env;
      if (env) {
        if (env.attack !== undefined) setSec(byKey, d, amp('attack_time_secs'), time01s(env.attack));
        if (env.decay !== undefined) setSec(byKey, d, amp('decay_time_secs'), time01s(env.decay));
        if (env.sustain !== undefined) setSec(byKey, d, amp('sustain_level_percent'), env.sustain * 100);
        if (env.release !== undefined) setSec(byKey, d, amp('release_time_secs'), time01s(env.release));
        report.mapped.push('Amp EG');
      }
      const f = c?.filter;
      if (f && f.type && f.type !== 'off') {
        const fk = filterKey(M.model(d), d, 'frequency_semitones');
        const p = fk && byKey.get(fk);
        if (p && typeof f.cutoff === 'number') { const dd = D[p.meta.leaf.desc]; p.set(d, Math.round(dd.min + f.cutoff * (dd.max - dd.min))); }
        if (typeof f.resonance === 'number') setSec(byKey, d, filterKey(M.model(d), d, 'resonance_percent'), f.resonance * 100);
        report.approximated.push('Filter cutoff and resonance (the filter type stays)');
      }
      const name = c?.name || ex?.name;
      if (name) setName(d, name);
      report.dropped.push('LFOs, modulation, effects and the Motion Sequence');
      return { data: d, report };
    },
  };
}

// ------------------------------------------------------------------ actions
const EXT = { perf: '.mwperf', prog: '.mwprog' };
async function pickSound(list, title) {
  if (list.length === 1) return list[0];
  const r = await formDialog(title, [{ key: 'i', label: 'Sound', type: 'select', value: '0', options: list.map((x, i) => ({ value: String(i), label: `${pad3(i + 1)} ${x.name}` })) }], 'Open');
  return r ? list[Number(r.i)] : null;
}
/** Open a sound of a file (or a Branch Library entry's bytes) into its page. */
export async function openSound(g, kind, bytes, from) {
  const list = soundsOf(bytes).filter((x) => x.object === kind);
  if (!list.length) { toast(`No modwave ${kind === 'perf' ? 'performance' : 'program'} in ${from}.`, 'warn'); return; }
  const x = await pickSound(list, `Open a ${kind === 'perf' ? 'performance' : 'program'} of ${from}`);
  if (!x) return;
  g.setObjectData(kind, x.data, { unsent: true });
  toast(`${x.name} (${from}) is in the ${kind === 'perf' ? 'Performance' : 'Program'} page. Nothing was written to the modwave.`, 'good', 4000);
  g.nav?.(kind);
}
function actions(kind, byKey, params) {
  const label = kind === 'perf' ? 'performance' : 'program';
  // the parameters a modulation can go to: modulatable values the sound holds
  const destChoices = (data) => params.filter((p) => p.meta?.leaf && p.meta.leaf.kind === 'val' && !p.meta.leaf.step && D[p.meta.leaf.desc]?.mod && !(p.dynamic && p.dynamic(data).hidden))
    .map((p) => ({ value: p.key, label: `${SECTION_LABEL[kind].get(p.section) ?? ''}: ${p.group}: ${p.label}` }));
  return [
    {
      label: 'Open file...', title: `A ${label} from an ${EXT[kind]} file, a bundle or a backup the modwave Editor/Librarian saved`,
      run: async (api) => {
        const files = await pickFiles(`${EXT[kind]},.mwbundle,.mwbackup`, false);
        if (!files?.length) return;
        await openSound(api.g, kind, new Uint8Array(await files[0].arrayBuffer()), files[0].name);
      },
    },
    {
      label: `Save ${EXT[kind]}`, title: `This ${label} as an ${EXT[kind]} file, as the modwave Editor/Librarian saves one`,
      run: (api) => downloadBlob(fileOf(api.data), `${safeFileName(nameOf(api.data).trim() || label)}${EXT[kind]}`),
    },
    {
      label: 'Add modulation...', title: 'A modulation routing: a destination, its source and intensity',
      run: async (api) => {
        const d = api.data;
        const dests = destChoices(d);
        if (!dests.length) { toast('No modulatable setting is shown.', 'warn'); return; }
        const r = await formDialog('Add modulation', [{ key: 'dest', label: 'Destination', type: 'select', value: dests[0].value, options: dests }], 'Next');
        const p = r && byKey.get(r.dest);
        if (!p) return;
        const holder = p.meta.leaf.segs.slice(0, -1);
        const m = M.model(d);
        const ds = routeDescs(kind, byKey, { holder, list: 'modulation_list' });
        const s = await formDialog(`Modulation of ${p.group}: ${p.label}`, [{ key: 'src', label: 'Source', type: 'select', value: '0',
          options: sourceOptions(m, ds.src, progOf(kind, holder)).map(([u, t]) => ({ value: String(u), label: t })) }], 'Add', 'The intensity starts at 0: set it in the Modulation page.');
        if (!s) return;
        const route = M.addModulation(m, holder, { source: Number(s.src), intensity: 0, float: p.meta.leaf.ftype === 'f32' });
        if (!route) { toast('That setting takes no modulation here.', 'warn'); return; }
        M.commit(d, m);
        api.setData(d);
        toast(`Modulation added to ${p.group}: ${p.label}.`, 'good');
      },
    },
    {
      label: 'Delete modulation...', title: 'A modulation routing removed',
      run: async (api) => {
        const d = api.data;
        const m = M.model(d);
        const rows = [];
        for (const sc of ROUTES[kind]) routesOf(m, sc).forEach((r, i) => rows.push({ sc, r, i, label: `${sc.scope ? `${sc.scope === 'P' ? 'Perf' : sc.scope} ` : ''}Mod ${i + 1}: ${destText(kind, byKey, r)}` }));
        if (!rows.length) { toast('This sound has no modulation routing.', 'info'); return; }
        const r = await formDialog('Delete modulation', [{ key: 'x', label: 'Routing', type: 'select', value: '0', options: rows.map((x, i) => ({ value: String(i), label: x.label })) }], 'Delete');
        if (!r) return;
        const x = rows[Number(r.x)];
        if (M.removeModulation(m, x.r)) { M.commit(d, m); api.setData(d); }
      },
    },
  ];
}
const SECTION_LABEL = { perf: new Map(SECTIONS.perf.map((s) => [s.key, s.label])), prog: new Map(SECTIONS.prog.map((s) => [s.key, s.label])) };

// ------------------------------------------------------------------ the objects
function layoutOf(params) {
  const order = [];
  for (const p of params) if (!order.includes(p.group)) order.push(p.group);
  const rank = (g) => { const i = CARD_ORDER.findIndex((rx) => rx.test(g)); return i < 0 ? CARD_ORDER.length : i; };
  return order.map((g, i) => ({ g, i, r: rank(g) })).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => ({ group: x.g, ...(/^Steps|Vector EG Steps| Wave Seq Steps$/.test(x.g) ? { wide: true } : {}) }));
}

/** Live editing: the unit's object of a parameter (below |Current Performance|Object) and the value to set there, as
 *  the data holds it after p.set(d, u): {path, kind: 'int' | 'uuid' | 'string', value}, or null (no object of its own:
 *  a routing row without a routing, its destination's text; a type the unit's list lacks). */
export function unitTarget(p, d) {
  const path = p.unitPathOf ? p.unitPathOf(d) : p.unitPath;
  if (!path || !p.unitValue) return null;
  const u = p.get(d);
  if (p.unitValue === 'uuid') {
    const k = p.meta?.leaf?.kind;
    const b = k === 'scale' || k === 'ms' ? UUID_LISTS[k].bytesOf(u, k === 'ms') : wtBytes(u);
    return b ? { path, kind: 'uuid', value: b } : null;
  }
  if (p.unitValue === 'string') return { path, kind: 'string', value: String(u) };
  if ((p.meta?.leaf?.kind === 'sel' || p.meta?.leaf?.kind === 'fx') && u >= 1000) return null;
  return { path, kind: 'int', value: u };
}

/** The sound's category (its ObjectInfo's first category: the unit's list of a performance, 5, or a program, 4, in its
 *  order); one not in the list stays, shown as it is. Live: the edit buffer has no object of it and its message no
 *  category (unitPath null: nothing is sent; Store / Write over keep it). */
function categoryParam(kind) {
  const type = kind === 'perf' ? 5 : 4;
  const OTHER = 1000;
  const nameAt = (d) => { const c = M.model(d).info.instrument_main_category; return c?.length ? String(c[0] ?? '') : ''; };
  const get = (d) => { const i = categoryNames(type).indexOf(nameAt(d)); return i >= 0 ? i : OTHER; };
  return {
    key: 'category', label: 'Category', section: kind === 'perf' ? 'perf' : 'snd', group: kind === 'perf' ? 'Performance' : 'Program',
    get,
    set: (d, u) => {
      const name = categoryNames(type)[u];
      if (name === undefined || name === nameAt(d)) return d;
      const m = M.model(d);
      m.info.instrument_main_category = [name, ...(m.info.instrument_main_category?.slice(1) ?? [])];
      M.commit(d, m);
      return d;
    },
    options: categoryNames(type).map((n, i) => [i, n]),
    dynamic: (d) => {
      const opts = categoryNames(type).map((n, i) => [i, n]);
      return { options: get(d) === OTHER ? [...opts, [OTHER, nameAt(d) || '(none)']] : opts };
    },
    help: `The ${kind === 'perf' ? 'performance' : 'program'}'s category, from the modwave's list.`,
    generator: false, gene: false, unitPath: null, unitValue: null, meta: { category: true },
  };
}

/** The Performance ('perf') or Program ('prog') object of the editor. */
export function soundObject(kind) {
  const { params: values, byKey, families, stepParam } = makeParams(kind);
  const params = [categoryParam(kind), ...values, ...routeParams(kind, byKey)];
  for (const p of params) byKey.set(p.key, p);
  const groupInfo = {};
  for (const g of new Set(params.map((p) => p.group))) {
    if (/^Steps|^Vector EG Steps$/.test(g)) groupInfo[g] = { pattern: stepPattern(params, g), wide: true };
    else if (/ Wave Seq Steps$/.test(g)) groupInfo[g] = { pattern: wsPattern(params, g, families, stepParam), wide: true };
    else if (g === 'Amp EG' || /^([AB] )?Mod Source \d+$/.test(g)) groupInfo[g] = { envelope: (ps) => ENV(ps) };
  }
  // the names of the objects on a card: text boxes (with the card's envelope, which a draw replaces)
  const named = new Map();
  for (const p of params) if (p.meta?.leaf?.kind === 'name') { if (!named.has(p.group)) named.set(p.group, []); named.get(p.group).push(p); }
  for (const [g, ps] of named) groupInfo[g] = { ...(groupInfo[g] || {}), draw: nameBoxes(g, ps, byKey, !!groupInfo[g]?.envelope) };
  const label = kind === 'perf' ? 'Performance' : 'Program';
  const tr = translator(kind, byKey);
  return {
    key: kind, page: label, label, icon: kind === 'perf' ? '◈' : '◇',
    notLive: true,
    init: () => M.initData(kind),
    params,
    sections: SECTIONS[kind],
    sectionLabel: 'Pages',
    layout: layoutOf(params),
    groupInfo,
    cols: 3,
    nameField: {
      length: NAME_LENGTH, get: nameOf, set: setName,
      unitPath: kind === 'prog' ? `${PROG_UNIT}|Name` : '|Name', unitValue: 'string', // live: the name's object
      help: `The ${label.toLowerCase()}'s name: up to ${NAME_LENGTH} characters, as the modwave keeps it.`,
    },
    name: nameOf,
    category: (d) => String(M.model(d).info.instrument_main_category?.[0] ?? ''),
    emptySection: () => 'Nothing here applies to this sound.',
    note: kind === 'perf'
      ? 'Edits a performance from a file or the USB link; Save writes an .mwperf. Changes are not sent to the modwave as you make them.'
      : 'Edits one layer\'s program from an .mwprog; Save writes the file. Changes are not sent to the modwave as you make them.',
    actions: actions(kind, byKey, params),
    generator: {
      batch: M.batch, progress: true, exclude: (p) => !p.gene,
      note: 'Results stay in the editor: Keep opens one in the page; save it as a file or send it over the USB link.',
    },
    toCommon: tr.toCommon,
    fromCommon: tr.fromCommon,
    unitTarget,
    // the wave sequence steps a sound holds (not in params: made as they are shown)
    stepParams: (d) => stepsOf(families, stepParam, d),
  };
}

/** Every wave sequence step's parameter of a sound (the steps its lanes hold): made as the editor shows them. */
export function stepParams(kind, d) {
  const { families, stepParam } = paramsOf(kind);
  return stepsOf(families, stepParam, d);
}
function stepsOf(families, stepParam, d) {
  const m = M.model(d);
  const out = [];
  for (const leaves of families.values()) {
    const steps = leaves[0].step.lane;
    const n = M.messageAt(m, steps.slice(0, -1)) ? M.listAt(m, steps).length : 0;
    for (let i = 0; i < n; i++) for (const leaf0 of leaves) { const p = stepParam(leaf0, i); if (p && !(p.dynamic && p.dynamic(d).hidden)) out.push(p); }
  }
  return out;
}
const PARAMS_OF = new Map();
const paramsOf = (kind) => { let x = PARAMS_OF.get(kind); if (!x) { x = makeParams(kind); PARAMS_OF.set(kind, x); } return x; };

export const _test = { instantiate, placeOf, pRow, resolve, selOptions, sourceOptions, routeDescs, destOf, wtU, wtBytes, coupled, routesOf, ROUTES, stepPattern, wsPattern, wsSteps, SCALE_LIST, MS_LIST };
