// Korg opsix sequencer (SEQ pages, manual pp.64-68), edited in program files: Program.sequencer.sequencer_standard
// (Op6Sequencer). 16 steps; each step plays up to six notes (lanes 1-6: note, velocity, gate, start offset, on) and
// six motion lanes (one value and curve per step, the destination in Performance.panel_state's
// motion_sequencer_connections, set on the unit). Tempo is the Performance's.
//
// Stored as the factory programs store them: gate 0-100 %, 101 = Tie; a lane note "---" is param_note_on off (its
// note and velocity are kept); a motion value is kept four ways (percent, CC 0-127, pitch wheel 0-16383, channel
// pressure), written together; curve = MotionSequencer.InterpolationType (Step, Exp, Lin, Log).
//
// Active Sequencer (SEQ > ACTIVE): two flags, note_seq_active / motion_seq_active. The OS's knob (Operator6 3.1.2
// FUN_00555940) writes BOTH = both on, NOTE = note only, MTN = motion only; a new sequencer starts with both on
// (FUN_0077d690), and programs saved before the setting existed have neither flag (read as BOTH). A program with
// both off (127 of the unit's) is BOTH too: SEQ > ACTIVE shows BOTH and the program in use has Note Seq Active and
// Motion Seq Active on [unit, buttons and link, 2026-12-16].
//
// Motion lane destinations (MOTION > DEST): the OS's Motion Destination List (the scope table at 0x11feb98, each
// scope's destinations at 0x11fda80: numbers, order and names as the unit shows them). A lane's destination is kept
// twice: in Performance.panel_state's motion_sequencer_connections (a VirtualPatch record with no source: scope,
// destination and the first object's path, without the modulation entry index a V.PATCH path has) and in the lane's
// own param_path (8 entries: every object it drives, then empty ones). Objects: the V.PATCH ones where the numbers
// agree (2016 of the 2076 connections in the factory, user and unit programs match them), the others from the
// unit's object tree (read over the USB link) and the OS's path-to-destination function FUN_005ab770. MIDI lanes
// name the message ("Control Change 2", "Pitch Wheel", "Channel Pressure") and set the step value type (CC 1,
// pitch wheel 2; channel pressure lanes also store 2, as every factory program does).
// Not here: the SEQ UTIL functions (the unit's own tools).

import * as PB from './korg-opsix-pb.js';
import { panelState, storePanelState } from './korg-opsix-fx.js';
import { targetsOf, destOptions } from './korg-opsix-vp.js';
import { noteName } from '../../core/ui/stepgrid.js';

const SEQ = 'sequencer.sequencer_standard';
const STEP = (s) => `${SEQ}.pattern_params.step_params.${s}`;
const MOTION = (l) => `${SEQ}.motion_sequencer_params.${l}`;
export const TIE = 101;

// Op6Sequencer.Resolution (manual p.64: 1/64-4/1)
const RESOLUTIONS = ['1/64', '1/32', '1/24', '1/16', '1/12', '1/8', '1/6', '3/16', '1/4', '1/2', '1/1', '2/1', '4/1'].map((t, i) => [i, t]);
const MODES = ['Forward', 'Backward', 'Bounce', 'Center', 'Even/Odd', 'Random'].map((t, i) => [i, t]);
const KEY_SYNC = [[0, 'Trigger'], [1, 'Legato'], [2, 'Free']]; // KeySync TRIGGER, FIRST, FREE
const CURVES = ['Step', 'Exp', 'Lin', 'Log'];
const ACTIVE = [[0, 'BOTH'], [1, 'NOTE'], [2, 'MTN']];

// ------------------------------------------------------------------ motion destinations: value = scope * 1000 + destination
const CP = '|Current Performance|Object|';
const PR = `${CP}Tracks|0|Object|Program|`;
const VO = `${PR}Patches|0|Object|Voice|`;
const ARP = `${CP}Tracks|0|Object|Arpeggiator|Object|`;
// [destination, display, objects when not the V.PATCH ones]
const M_PROG = [[1, 'PITCH'], [2, 'OCT'], [3, 'TRANS'], [12, 'LEVEL', [`${PR}Volume`]], [21, 'PAN'], [31, 'ATK TIME'], [32, 'DECAY TIME'],
  [33, 'REL TIME'], [34, 'SUS LEVEL'], [35, 'DECAY/REL', [`${PR}Macro Modifiers|Assignable|12|Value`]], [41, 'GLIDE MODE', [`${VO}Pitch|Portamento`]],
  [42, 'GLIDE TIME'], [43, 'UNISON VOICES'], [44, 'UNISON DETUNE'], [45, 'UNISON SPREAD'], [101, 'TEMPO'], [201, 'ALGO'], [202, 'ALGO FB']];
const M_OPS = [[1, 'PITCH'], [2, 'COARSE RATIO'], [6, 'FINE RATIO', 'pitch|Fine Ratio'], [7, 'DETUNE', 'pitch|Detune'], [4, 'TRANS'],
  [5, 'FIXED FREQ', 'pitch|Fixed Frequency'], [11, 'LEVEL'], [21, 'ATK TIME'], [22, 'DECAY TIME'], [23, 'REL TIME'], [24, 'SUS LEVEL'],
  [31, 'FM FB'], [32, 'FM WIDTH'], [41, 'RING DEPTH'], [42, 'RING SHAPE'], [61, 'FILTER CUTOFF'], [62, 'FILTER RESO'], [63, 'FILTER OSCMIX'],
  [51, 'FOLDER GAIN'], [53, 'FOLDER BIAS'], [54, 'FOLDER OSCMIX'], [81, 'EFFECT OSCMIX'], [91, 'P.EQ FREQ'], [92, 'P.EQ GAIN'],
  [101, 'S.EQ LOW'], [102, 'S.EQ HIGH'], [111, 'PHASER FREQ'], [112, 'PHASER FB'], [121, 'S.DLY TIME'], [122, 'S.DLY FB'],
  [131, 'COMB FREQ'], [132, 'COMB FB'], [141, 'DIST AMT'], [142, 'DIST LOW'], [151, 'DRIVE AMT'], [152, 'DRIVE LOW'], [161, 'DEC FREQ'],
  [162, 'DEC BIT'], [172, 'WS DAMP'], [181, 'PUNCH AMT'], [182, 'PUNCH HIGH'], [71, 'KTRK LOW', 'Key Track|Low Slope'],
  [72, 'KTRK HIGH', 'Key Track|High Slope'], [73, 'LMOD VEL', 'Velocity Sens']];
const M_EGS = [[1, 'ATK TIME'], [2, 'DECAY TIME'], [3, 'REL TIME'], [5, 'SUS LEVEL']];
// SPEED / SYNC SPEED drive the LFO's frequency / its MIDI-sync note length. The lane lists both copies: SPEED the
// voice copy first (factory program 108), SYNC SPEED the common copy first (set on the unit's MOTION page and saved,
// 2026-12-16 [unit, buttons]); the connection record names the voice copy either way.
const M_LFOS = [[5, 'WAVE'], [3, 'SPEED', 'Frequency'], [4, 'SYNC SPEED', 'MIDI Sync|Note Length', 'common first'], [7, 'FADE']];
const M_ARPS = [[4, 'RUN', [`${ARP}Enable`]], [5, 'PTRN', [`${ARP}Mode`]], [1, 'RESO'], [2, 'GATE'], [3, 'OCT']];
const M_MIDI = [[120, 'PITCH WHEEL', 'Pitch Wheel'], [1, 'MOD WHEEL', 'Control Change 1'], [121, 'AFTER TOUCH', 'Channel Pressure'],
  ...Array.from({ length: 118 }, (_, i) => [i + 2, `CC ${i + 2}`, `Control Change ${i + 2}`])];

/** The objects a motion destination drives, in the lane's order ([] for none), or null when unknown. */
export function motionTargets(m, scope, dest) {
  const row = (list) => list.find((r) => r[0] === dest);
  const vp = () => (targetsOf(m, scope, dest) || null)?.map((t) => t.obj) ?? null;
  if (!scope) return [];
  if (scope === 201) { const r = row(M_MIDI); return r ? [r[2]] : null; }
  if (scope === 101) { const r = row(M_PROG); return !r ? null : r[2] ? r[2] : vp(); }
  if (scope >= 1 && scope <= 6) { const r = row(M_OPS); return !r ? null : r[2] ? [`${VO}Oscillator|OPE${scope}|${r[2]}`] : vp(); }
  if (scope >= 21 && scope <= 23) return row(M_EGS) ? vp() : null;
  if (scope >= 11 && scope <= 13) {
    const r = row(M_LFOS); const i = scope - 8;
    if (!r) return null;
    if (!r[2]) return vp();
    const both = [`${VO}Modulators|${i}|Object|${r[2]}`, `${CP}Modulators|${i}|Object|${r[2]}`];
    return r[3] ? both.reverse() : both;
  }
  if (scope === 51) { const r = row(M_ARPS); return !r ? null : r[2] ? r[2] : vp(); }
  if (scope >= 71 && scope <= 76) return dest >= 1 && dest <= 6 ? [`${VO}Oscillator|User Algorithm|Operator${scope - 70}|Operator${dest}`] : null;
  return vp(); // FILTER, FX1-3 (the knobs of the effect type), SEQ SWING
}

/** The Motion Destination List for this program's effect types: [[value, text]] (without m: FX knobs by number). */
export function motionDestOptions(m) {
  const out = [[0, '---']];
  for (const r of M_PROG) out.push([101000 + r[0], `PROG ${r[1]}`]);
  for (let n = 1; n <= 6; n++) for (const r of M_OPS) out.push([n * 1000 + r[0], `OP${n} ${r[1]}`]);
  for (let i = 0; i < 3; i++) for (const r of M_EGS) out.push([(21 + i) * 1000 + r[0], `EG${i + 1} ${r[1]}`]);
  for (let i = 0; i < 3; i++) for (const r of M_LFOS) out.push([(11 + i) * 1000 + r[0], `LFO${i + 1} ${r[1]}`]);
  out.push([31001, 'FILTER CUTOFF'], [31002, 'FILTER RESO']);
  for (const [v, t] of destOptions(m)) if (v >= 41000 && v < 44000) out.push([v, t]);
  for (const r of M_ARPS) out.push([51000 + r[0], `ARP ${r[1]}`]);
  out.push([80001, 'SEQ SWING']);
  for (let r = 1; r <= 6; r++) for (let d = 1; d <= 6; d++) out.push([(70 + r) * 1000 + d, `ALG R${r} ${d === r ? 'SELF' : `${d}->${r}`}`]);
  for (const r of M_MIDI) out.push([201000 + r[0], `MIDI ${r[1]}`]);
  return out;
}
const ALL_MOTION = motionDestOptions(null);

const laneOf = (m, l) => m.prog?.sequencer?.sequencer_standard?.motion_sequencer_params?.[l] ?? null;

// Step values. A version 1 lane (INIT) keeps them as percentages in param_step_value_deprecated; the unit's save
// turns it into version 2: param_step_value (percent, CC, pitch bend and pressure), the old list gone
// [unit, buttons: INIT-based programs saved on the unit, 2026-12-16].
const stepPct = (m, l, s) => {
  const lane = laneOf(m, l);
  const v = lane?.param_step_value?.[s];
  return v ? v.param_percentage_value?.value ?? 0 : lane?.param_step_value_deprecated?.[s]?.value ?? 0;
};
function putStep(lane, s, pct) {
  const F = (x) => PB.create('FloatParameter', { value: x, modulation_list: PB.create('ModulationList') });
  lane.param_step_value ||= [];
  lane.param_step_value[s] = PB.create('MotionStepValue', {
    param_percentage_value: F(pct), param_cc_value: F(Math.round(pct * 1.27)),
    param_pitchwheel_value: F(Math.round(pct * 163.83)), param_channelpressure_value: F(Math.round(pct * 1.27)),
  });
}
/** Turn lane l into the unit's current form (version 2) before a step value is written, as the unit's save does. */
function currentSteps(m, l) {
  const lane = laneOf(m, l);
  if (!lane || (lane.version ?? 0) >= 2) return lane;
  for (let s = 0; s < 16; s++) if (!lane.param_step_value?.[s]) putStep(lane, s, lane.param_step_value_deprecated?.[s]?.value ?? 0);
  delete lane.param_step_value_deprecated;
  lane.version = 2;
  return lane;
}
const connOf = (m, l) => panelState(m)?.motion_sequencer_connections?.[l] ?? null;
/** Lane l's destination (scope * 1000 + destination; 0 = none). */
export const motionDest = (m, l) => { const c = connOf(m, l); return c?.destination_scope ? c.destination_scope * 1000 + (c.destination ?? 0) : 0; };
/** The unit's text for lane l's destination. */
export function motionDestText(m, l) {
  const c = connOf(m, l);
  if (!c?.destination_scope) return '---';
  const v = motionDest(m, l);
  return motionDestOptions(m).find(([x]) => x === v)?.[1] ?? `${scopeText(c.destination_scope)} #${c.destination ?? 0}`;
}
// the scope names of the OS's table, for a destination the list does not have (recorded from a knob, an old OS)
const scopeText = (s) => (s === 101 ? 'PROG' : s <= 6 ? `OP${s}` : s >= 11 && s <= 13 ? `LFO${s - 10}` : s >= 21 && s <= 23 ? `EG${s - 20}`
  : s === 31 ? 'FILTER' : s >= 41 && s <= 43 ? `FX${s - 40}` : s === 51 ? 'ARP' : s === 80 ? 'SEQ' : s >= 71 && s <= 76 ? `ALG R${s - 70}` : s === 201 ? 'MIDI' : String(s));

/**
 * Point motion lane l (0-5) at a destination (0 = none, as the unit's CLEAR leaves it): the connection record and
 * the lane's paths and value type, as the unit stores them. The step values and curves are kept.
 */
export function setMotionDest(m, l, value) {
  const lane = laneOf(m, l);
  const c = connOf(m, l);
  if (!lane || !c) throw new Error('This program has no motion lane data.');
  const scope = Math.floor(value / 1000); const dest = value % 1000;
  const objs = value ? motionTargets(m, scope, dest) : [];
  if (!objs) throw new Error('This destination cannot be set here.');
  if (value) { c.destination_scope = scope; if (dest) c.destination = dest; else delete c.destination; } else { delete c.destination_scope; delete c.destination; }
  // the record names one object: the first, except SYNC SPEED's voice copy (listed second on the lane)
  const rec = scope >= 11 && scope <= 13 && M_LFOS.find((r) => r[0] === dest)?.[3] ? objs[1] : objs[0];
  if (objs.length) c.modulation_object_path = [rec]; else delete c.modulation_object_path;
  lane.param_path = Array.from({ length: Math.max(8, objs.length) }, (_, i) => PB.create('StringParameter', objs[i] ? { value: objs[i] } : {}));
  const type = scope !== 201 ? 0 : dest === 120 || dest === 121 ? 2 : 1;
  lane.param_step_value_type ||= PB.create('IntParameter', { modulation_list: PB.create('ModulationList') });
  if (type) lane.param_step_value_type.value = type; else delete lane.param_step_value_type.value;
  storePanelState(m);
}

/**
 * The sequencer's parameters: settings (group 'Sequencer') and the step cells (group 'Steps', drawn as a step grid).
 * deps: {model(d), commit(d, m, voiceChanged)}.
 */
export function seqParams({ model, commit }) {
  const get = (d, root, path, def = 0) => { const m = model(d); const r = root === 'f' ? m.perf : m.prog; return r ? PB.getPath(r, path) ?? def : def; };
  const put = (d, root, path, v) => {
    const m = model(d);
    const r = root === 'f' ? m.perf : m.prog;
    if (!r?.sequencer && root === 'p') throw new Error('This program has no sequencer data.');
    PB.setPath(r, path, v);
    commit(d, m, false);
  };
  const P = (key, label, root, path, o) => ({
    key, label, group: o.group ?? 'Sequencer', section: 'seq', min: o.min, max: o.max, options: o.options, help: o.help, format: o.format,
    get: (d) => (o.toV ?? ((x) => x))(get(d, root, `${path}.value`, o.def ?? 0)),
    set: (d, v) => put(d, root, `${path}.value`, (o.toS ?? ((x) => x))(v)),
  });
  const out = [
    P('seqTempo', 'Tempo', 'f', 'tempo', { min: 4000, max: 30000, def: 120, toV: (x) => Math.round(x * 100), toS: (v) => v / 100, format: (v) => `${(v / 100).toFixed(2)} bpm`, help: 'The program\'s tempo (sequencer, arpeggiator, LFOs and effects that follow it).' }),
    P('seqRes', 'Step Resolution', 'p', `${SEQ}.step_resolution`, { min: 0, max: 12, options: RESOLUTIONS }),
    P('seqSwing', 'Swing', 'p', `${SEQ}.swing`, { min: -100, max: 100, toV: Math.round, format: (v) => `${v > 0 ? '+' : ''}${v}%` }),
    P('seqMode', 'Step Mode', 'p', `${SEQ}.step_mode`, { min: 0, max: 5, options: MODES }),
    P('seqLength', 'Length', 'p', `${SEQ}.length`, { min: 1, max: 16, def: 16 }),
    P('seqMks', 'Motion Key Sync', 'p', `${SEQ}.motion_key_sync`, { min: 0, max: 2, options: KEY_SYNC }),
    P('seqKeyTrig', 'Key Trigger', 'p', `${SEQ}.key_trigger`, { min: 0, max: 1, options: [[0, 'Off'], [1, 'On']], help: 'Each key restarts the sequence and transposes it (SHIFT + PLAY on the unit).' }),
    P('seqLatch', 'Key Trig Latch', 'p', `${SEQ}.key_trigger_latch`, { min: 0, max: 1, options: [[0, 'Off'], [1, 'On']], help: 'Key trigger keeps playing after the keys are released.' }),
    {
      key: 'seqActive', label: 'Active Sequencer', group: 'Sequencer', section: 'seq', min: 0, max: 2, options: ACTIVE,
      help: 'Which sequencers play: BOTH, NOTE or MTN (motion).',
      get: (d) => activeOf(model(d)),
      set: (d, v) => {
        const m = model(d);
        if (activeOf(m) === v) return;
        const s = m.prog?.sequencer?.sequencer_standard;
        if (!s) throw new Error('This program has no sequencer data.');
        const flag = (f, on) => { s[f] ||= PB.create('BoolParameter', { modulation_list: PB.create('ModulationList') }); if (on) s[f].value = true; else delete s[f].value; };
        flag('note_seq_active', v === 0 || v === 1);
        flag('motion_seq_active', v === 0 || v === 2);
        commit(d, m, false);
      },
    },
  ];
  for (let l = 0; l < 6; l++) {
    out.push({
      key: `seqM${l + 1}dest`, label: `Motion ${l + 1} Destination`, group: 'Motion', section: 'seq', min: 0, max: 201121, options: ALL_MOTION,
      help: 'What the lane changes (DEST, Motion Destination List). The step values are kept.',
      dynamic: (d) => {
        const m = model(d); const cur = motionDest(m, l); const opts = motionDestOptions(m);
        return { options: opts.some(([x]) => x === cur) ? opts : [...opts, [cur, motionDestText(m, l)]] };
      },
      get: (d) => motionDest(model(d), l),
      set: (d, v) => { const m = model(d); if (motionDest(m, l) === v) return; setMotionDest(m, l, v); commit(d, m, false); },
    });
  }
  for (let s = 0; s < 16; s++) {
    const G = { group: 'Steps' };
    out.push(P(`sq${s + 1}on`, `Step ${s + 1} Active`, 'p', `${STEP(s)}.param_step_enabled`, { ...G, min: 0, max: 1, toV: (x) => (x ? 1 : 0), toS: (v) => !!v }));
    for (let n = 0; n < 6; n++) {
      const at = (f) => `${STEP(s)}.${f}.${n}.value`;
      const k = `sq${s + 1}l${n + 1}`;
      // the lane cell: --- (note off), the velocity of a note, or a tie (gate 101)
      out.push({
        key: k, label: `Step ${s + 1} Lane ${n + 1}`, group: 'Steps', section: 'seq', min: 0, max: 128,
        get: (d) => (!get(d, 'p', at('param_note_on'), false) ? 0 : get(d, 'p', at('param_note_gate')) >= TIE ? 128 : get(d, 'p', at('param_note_velocity'), 100)),
        set: (d, v) => {
          const m = model(d);
          if (!m.prog?.sequencer) throw new Error('This program has no sequencer data.');
          PB.setPath(m.prog, at('param_note_on'), v > 0);
          if (v === 128) PB.setPath(m.prog, at('param_note_gate'), TIE);
          else if (v > 0) {
            PB.setPath(m.prog, at('param_note_velocity'), v);
            if ((PB.getPath(m.prog, at('param_note_gate')) ?? 0) >= TIE) PB.setPath(m.prog, at('param_note_gate'), 75);
          }
          commit(d, m, false);
        },
        format: (v) => (v === 0 ? '---' : v === 128 ? 'Tie' : `Vel ${v}`),
      });
      out.push(P(`${k}note`, `Step ${s + 1} Lane ${n + 1} Note`, 'p', `${STEP(s)}.param_note_number.${n}`, { ...G, min: 0, max: 127, def: 60, format: (v) => noteName(v) }));
      out.push(P(`${k}gate`, `Step ${s + 1} Lane ${n + 1} Gate`, 'p', `${STEP(s)}.param_note_gate.${n}`, { ...G, min: 0, max: TIE, toV: Math.round, format: (v) => (v >= TIE ? 'Tie' : `${v}%`) }));
      out.push(P(`${k}start`, `Step ${s + 1} Lane ${n + 1} Start`, 'p', `${STEP(s)}.param_note_offset.${n}`, { ...G, min: 0, max: 100, toV: Math.round, format: (v) => `${v}%` }));
    }
    for (let l = 0; l < 6; l++) {
      const sv = `${MOTION(l)}.param_step_value.${s}`;
      const typeOf = (d) => get(d, 'p', `${MOTION(l)}.param_step_value_type.value`);
      out.push({
        key: `sq${s + 1}m${l + 1}`, label: `Step ${s + 1} Motion ${l + 1}`, group: 'Steps', section: 'seq', min: 0, max: 10000,
        get: (d) => Math.round(stepPct(model(d), l, s) * 100),
        set: (d, v) => {
          const m = model(d);
          if (!m.prog?.sequencer) throw new Error('This program has no sequencer data.');
          const lane = currentSteps(m, l);
          if (!lane) throw new Error('This program has no motion lane data.');
          const pct = v / 100;
          if (!lane.param_step_value?.[s]) putStep(lane, s, pct);
          PB.setPath(m.prog, `${sv}.param_percentage_value.value`, pct);
          PB.setPath(m.prog, `${sv}.param_cc_value.value`, Math.round(pct * 1.27));
          PB.setPath(m.prog, `${sv}.param_pitchwheel_value.value`, Math.round(pct * 163.83));
          PB.setPath(m.prog, `${sv}.param_channelpressure_value.value`, Math.round(pct * 1.27));
          commit(d, m, false);
        },
        dynamic: (d) => (typeOf(d) === 1 ? { format: (v) => `CC ${Math.round(v / 100 * 1.27)}` } : typeOf(d) === 2 ? { format: (v) => `PB ${Math.round(v / 100 * 163.83)}` } : {}),
        format: (v) => `${(v / 100).toFixed(2)}%`,
      });
      out.push(P(`sq${s + 1}m${l + 1}curve`, `Step ${s + 1} Motion ${l + 1} Curve`, 'p', `${MOTION(l)}.param_interpolation_curve.${s}`, { ...G, min: 0, max: 3, options: CURVES.map((t, i) => [i, t]) }));
    }
  }
  return out;
}

/** Active Sequencer: 0 BOTH, 1 NOTE, 2 MTN (a flag the program does not have counts as on; both off is BOTH). */
function activeOf(m) {
  const s = m.prog?.sequencer?.sequencer_standard;
  const on = (f) => (s?.[f] === undefined ? true : !!s[f].value);
  const n = on('note_seq_active'); const mo = on('motion_seq_active');
  return n === mo ? 0 : n ? 1 : 2;
}

/**
 * The step grid of the Steps card (core/ui/stepgrid.js): the step switches, the six note lanes (cell, note, gate,
 * start), the six motion lanes (value, curve) with their destinations; lanes without notes or a destination start
 * folded.
 */
export function seqPattern({ data, params, model }) {
  const by = new Map(params.filter((p) => p.group === 'Steps').map((p) => [p.key, p]));
  const steps = (f) => Array.from({ length: 16 }, (_, s) => by.get(f(s + 1)));
  const m = model(data);
  const conns = panelState(m)?.motion_sequencer_connections || [];
  const len = () => PB.getPath(model(data).prog ?? {}, `${SEQ}.length.value`) || 16;
  const used = (n) => steps((s) => `sq${s}l${n}`).some((p) => p.get(data) > 0);
  const groups = [{ key: 'step', label: 'Steps' }];
  const lanes = [{ label: 'Active', kind: 'bar', group: 'step', steps: steps((s) => `sq${s}on`), min: 0, max: 1, zero: 0, height: 24, names: ['Off', 'On'] }];
  for (let n = 1; n <= 6; n++) {
    groups.push({ key: `l${n}`, label: `Lane ${n}`, folded: n > 1 && !used(n) });
    lanes.push(
      { label: `Lane ${n}`, kind: 'note', group: `l${n}`, steps: steps((s) => `sq${s}l${n}`), min: 1, max: 127, rest: 0, tie: 128, on: 100 },
      { label: 'Note', kind: 'bar', group: `l${n}`, steps: steps((s) => `sq${s}l${n}note`), min: 0, max: 127, zero: 0, input: 'note' },
      { label: 'Gate', kind: 'bar', group: `l${n}`, steps: steps((s) => `sq${s}l${n}gate`), min: 0, max: TIE, zero: 0, names: { [TIE]: 'Tie' } },
      { label: 'Start', kind: 'bar', group: `l${n}`, steps: steps((s) => `sq${s}l${n}start`), min: 0, max: 100, zero: 0 },
    );
  }
  for (let l = 1; l <= 6; l++) {
    const v = conns[l - 1];
    groups.push({ key: `m${l}`, label: `Motion ${l}`, title: motionDestText(m, l - 1), folded: !v?.destination_scope });
    lanes.push(
      { label: 'Value', kind: 'bar', group: `m${l}`, steps: steps((s) => `sq${s}m${l}`), min: 0, max: 10000, zero: 0 },
      { label: 'Curve', kind: 'bar', group: `m${l}`, steps: steps((s) => `sq${s}m${l}curve`), min: 0, max: 3, zero: 0, height: 24, names: CURVES },
    );
  }
  for (const x of lanes) x.end = len;
  return { length: 16, end: len(), groups, lanes };
}
