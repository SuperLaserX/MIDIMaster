// Korg opsix sequencer (SEQ pages, manual pp.64-68), edited in program files: Program.sequencer.sequencer_standard
// (Op6Sequencer). 16 steps; each step plays up to six notes (lanes 1-6: note, velocity, gate, start offset, on) and
// six motion lanes (one value and curve per step, the destination in Performance.panel_state's
// motion_sequencer_connections, set on the unit). Tempo is the Performance's.
//
// Stored as the factory programs store them: gate 0-100 %, 101 = Tie; a lane note "---" is param_note_on off (its
// note and velocity are kept); a motion value is kept four ways (percent, CC 0-127, pitch wheel 0-16383, channel
// pressure), written together; curve = MotionSequencer.InterpolationType (Step, Exp, Lin, Log).
// Not here: Active Sequencer (BOTH / NOTE / MTN: note_seq_active / motion_seq_active, never set in a factory or
// user program; which way round needs a program saved on the unit), the SEQ UTIL functions (the unit's own tools).

import * as PB from './korg-opsix-pb.js';
import { panelState } from './korg-opsix-fx.js';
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
  ];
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
        get: (d) => Math.round(get(d, 'p', `${sv}.param_percentage_value.value`) * 100),
        set: (d, v) => {
          const m = model(d);
          if (!m.prog?.sequencer) throw new Error('This program has no sequencer data.');
          const pct = v / 100;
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

// motion lane destinations as the unit names them (Motion Destination List, manual pp.86-87): the VP list's names,
// and MIDI (scope 201): CC 1-119, pitch wheel, channel pressure
function motionDest(destText, v) {
  if (!v?.destination_scope) return '---';
  if (v.destination_scope === 201) { const x = v.destination ?? 0; return x === 120 ? 'MIDI PITCH WHEEL' : x === 121 ? 'MIDI CH PRESSURE' : `MIDI CC ${x}`; }
  return destText(v.destination_scope * 1000 + (v.destination ?? 0)) ?? `${v.destination_scope}/${v.destination ?? 0}`;
}

/**
 * The step grid of the Steps card (core/ui/stepgrid.js): the step switches, the six note lanes (cell, note, gate,
 * start), the six motion lanes (value, curve) with their destinations; lanes without notes or a destination start
 * folded. destText(value) -> the name of a VP-list destination.
 */
export function seqPattern({ data, params, model, destText }) {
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
    groups.push({ key: `m${l}`, label: `Motion ${l}`, title: motionDest(destText, v), folded: !v?.destination_scope });
    lanes.push(
      { label: 'Value', kind: 'bar', group: `m${l}`, steps: steps((s) => `sq${s}m${l}`), min: 0, max: 10000, zero: 0 },
      { label: 'Curve', kind: 'bar', group: `m${l}`, steps: steps((s) => `sq${s}m${l}curve`), min: 0, max: 3, zero: 0, height: 24, names: CURVES },
    );
  }
  for (const x of lanes) x.end = len;
  return { length: 16, end: len(), groups, lanes };
}
