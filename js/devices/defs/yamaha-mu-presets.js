// The preset performances of Yamaha's MU50, MU80, MU90, MU100R, MU128 and MU1000: the editors hold their names only. The unit sends the
// performance it plays, one address a request (40 s and more), so a preset is recalled, read once and kept in the Branch Library.
// The MU50, MU80, MU90 and MU100R have them as plain records in their program ROM: "Load from firmware" takes all of them from a copy.

import { unitPresets, withUnitPresets, needsUnit } from './unit-presets.js';
import { firmwarePresets, withFirmware, findRecords } from './firmware-presets.js';
import { startTransfer } from '../generic/dumpjob.js';

const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });

// ------------------------------------------------------------------ a performance of our own: Init, the base of files, the demo
/** By the parameters' labels; what is not here starts at 0. */
const START = {
  'Pfm Vol': 100, 'Pfm Pan': 64, 'AC1 CC No.': 16, 'Reverb Return': 64, 'Reverb Pan': 64, 'Chorus Return': 64, 'Chorus Pan': 64, 'Variation Return': 64, 'Variation Pan': 64, VarConnect: 1,
  'Mono/Poly': 1, Volume: 100, Pan: 64, 'Dry Level': 127, 'Reverb Send': 40, 'Note Shift': 64, 'Note Limit High': 127, 'Velocity Limit Low': 1, 'Velocity Limit High': 127,
  'Velocity Depth': 64, 'Velocity Offset': 64, 'Filter Cutoff': 64, 'Filter Resonance': 64, 'HPF Cutoff': 64, 'EG Attack Time': 64, 'EG Decay Time': 64, 'EG Release Time': 64,
  'EQ Low Freq': 12, 'EQ High Freq': 54, 'EQ Low Gain': 64, 'EQ High Gain': 64, 'Vibrato Rate': 64, 'Vibrato Depth': 64, 'Vibrato Delay': 64,
  'Pitch EG Initial Level': 64, 'Pitch EG Attack Time': 64, 'Pitch EG Release Level': 64, 'Pitch EG Release Time': 64, 'MW LFO PMod': 10, 'Pitch Bend Control': 66, 'AC1 Filter Control': 64, 'AC1 Amplitude Control': 64,
};
const DETUNE = 0x12;
const EFFECT = { reverb: /^HALL/, chorus: /^CHORUS/, variation: /^DELAY/, insertion: /^THRU|DIST/ };
/** PERF: the parameters; types: [{ list: the types of an effect, kind, at: where its two type bytes lie, load: (type, d) puts its start values in }]. */
export function plainPerformance({ size, PERF, types, partAt, name = 'Init' }) {
  const d = new Uint8Array(size);
  for (const { kind, list, at, load } of types) { const t = list.find((x) => EFFECT[kind].test(x[2])) ?? list[0]; d.set([t[0], t[1]], at); load(t, d); }
  for (const p of PERF) { const v = /^EQ band/.test(p.label) ? 64 : /^(?!AD )\S+ Part$/.test(p.label) ? 127 : START[p.label]; if (v !== undefined) d[p.offset] = v; }
  for (let p = 0; p < 4; p++) { d[partAt(p, DETUNE)] = 8; d[partAt(p, 9)] = p ? 0 : 1; }
  return named(d, name);
}
const named = (d, name) => { d.set(Uint8Array.from(name.padEnd(12).slice(0, 12), (c) => c.charCodeAt(0))); return d; };
/** Preset n of the demo unit: the name of the real one, one or two voices of our choice. */
export function demoPerformance(init, partAt, name, n) {
  const d = named(Uint8Array.from(init), name);
  d[partAt(0)] = (n * 5) % 128; d[partAt(0, 6)] = 20 + ((n * 13) % 60);
  if (n % 2) { d[partAt(1, 9)] = 1; d[partAt(1)] = (48 + n * 11) % 128; d[partAt(1, 2)] = 80; }
  return d;
}

// ------------------------------------------------------------------ the unit's presets
/**
 * id, unit: the device; names: of its presets, as in the ROM; P: its performances (PERF_SIZE, EDIT_ORDER, perfInit, perfName, fromRecord); pfm: the mode's name;
 * seconds: one preset takes; readSystem(api): its settings, the mode at [7]; recall(n, ctx): the messages that play preset n; ask(ctx, addr): the
 * request for an address, answer(addr): what matches it, values(raw): its bytes; restOf(g): ms after each answer; rom: { file, record } or null.
 */
export function muPresets(o) {
  const { P } = o, names = o.names.map((t) => t.trim()), count = names.length, PERFORM = o.perform;
  async function system(api) {
    needsUnit(api, o.unit, 'its preset performances');
    const sys = await o.readSystem(api);
    if (sys[7] !== PERFORM) throw new Error(`The ${o.unit} sends its presets only in the sound module mode ${o.pfm}: change it on the System page.`);
    return sys;
  }
  /** state.io, state.sys: inside the background job. */
  async function read(api, n, state = {}) {
    const sys = state.sys ?? await system(api), ctx = { ...api.ctx, data: { ...api.ctx?.data, system: sys } }, { io } = state, g = api.g, demo = !!g.demo;
    const ask = async (msg, match) => {
      if (!io) return api.request(msg, match, (raw) => Array.from(raw));
      for (let k = 0; k < 3; k++) { const got = io.waitFor(match, 1500); io.send(msg); const r = await got; if (r) { io.tally(r.length); return Array.from(r); } }
      throw new Error(`The ${o.unit} stopped answering at preset ${n + 1}.`);
    };
    for (const m of o.recall(n, ctx)) await (io ? io.send(m) : g.client.send(Uint8Array.from(m)));
    if (!demo) await (io ? io.wait(400) : pause(400));
    const d = P.perfInit(), order = P.EDIT_ORDER;
    for (const [i, [addr, at, len]] of order.entries()) {
      if (!io) g.setBusy?.(1, `Reading preset ${n + 1} (${i + 1}/${order.length})`);
      d.set(o.values(await ask(o.ask(ctx, addr), o.answer(addr))).slice(0, len), at);
      if (!demo) await (io ? io.wait(o.restOf(g)) : pause(o.restOf(g)));
      if (i === 11 && P.perfName(d).trim() !== names[n]) throw new Error(`The ${o.unit} plays "${P.perfName(d)}", not preset ${n + 1}: is its Program Change switched on, and its performance channel right (System page)?`);
    }
    return d;
  }
  const kept = unitPresets({ id: o.id, unit: o.unit, what: 'preset performances', count, size: P.PERF_SIZE, read });
  const { rom } = o;
  const fw = rom ? firmwarePresets({
    id: o.id, unit: o.unit, what: 'preset performances', file: rom.file, accept: '.bin,.rom,.zip', size: count * rom.record,
    why: `The ${o.unit} takes about ${o.seconds} s to send one preset performance over MIDI.`,
    find: (image) => { const at = findRecords(image, o.names, rom.record); return at < 0 ? null : image.slice(at, at + count * rom.record); },
  }) : null;
  const fromFile = (n) => { const w = fw?.whole(); return w ? P.fromRecord(w.subarray(n * rom.record, (n + 1) * rom.record)) : null; };
  const minutes = Math.ceil((count * o.seconds) / 60);
  const all = {
    label: 'Read all presets…', title: `Read the ${count} preset performances from the ${o.unit} in the background (about ${minutes} minutes) and keep them in the Branch Library`,
    run: async (api) => {
      if (api.g.demo) { api.toast('The demo unit has made-up presets: none is kept.'); return; }
      if (fw?.whole() || kept.complete) { api.toast(`All ${count} presets are there already.`, 'good'); return; }
      const sys = await system(api), left = count - kept.size;
      if (!(await api.confirm('Read all presets', `The ${o.unit} plays each of its presets and sends it: about ${Math.ceil((left * o.seconds) / 60)} minutes for ${left}. Store the performance you work on first. They are kept in the Branch Library, also what was read when you stop.`, 'Read them'))) return;
      startTransfer(api.g, { title: 'Reading the presets', direction: 'read', stopped: `The presets read so far are kept in the Branch Library.`,
        run: (io) => kept.all(api, (n, total) => io.progress(n, total, names[n - 1]), { io, sys }) });
    },
  };
  return {
    kept, fw, names, read, action: all,
    /** The preset: from the user's firmware, kept, or from the unit. */
    fetch: async (api, slot) => { const n = slot % count; return kept.get(n) ?? fromFile(n) ?? kept.fetch(api, n); },
    note: `Presets: the ${o.unit} has to be connected, in the mode ${o.pfm}. It plays the preset and sends it once (about ${o.seconds} s): store your changes first.`,
    /** Puts the actions, the Branch Library entries and their reopening on the definition. */
    onto: (def) => {
      for (const obj of def.objects) if (obj.key === 'performance') obj.actions = [...(obj.actions ?? []), all];
      withUnitPresets(def, kept); return fw ? withFirmware(def, fw, ['performance']) : def;
    },
  };
}
