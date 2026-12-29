// Jomox MBase 11, M.Brane 11, Mod.Brane 11: one analogue drum each. They take controllers and send none; a preset dump starts on the panel
// only, and the order of its bytes is not published, so the units cannot be read here. See docs/devices/jomox-mbase-11.md.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { openTable, fx } from './cc-unknown.js';
import { names, steps } from './cc-live.js';

/** The display counts to 255; a controller moves it in steps of two. */
const TWICE = { format: (v) => String(2 * v), parse: (t) => { const m = /(\d+)/.exec(t); return m ? Math.min(127, Math.round(Number(m[1]) / 2)) : null; } };
const SIGNED = { format: (v) => (v > 64 ? `+${2 * v - 128}` : String(2 * v - 128)), parse: (t) => { const m = /([+-]?\d+)/.exec(t); return m ? Math.max(0, Math.min(127, 64 + Math.round(Number(m[1]) / 2))) : null; } };
/** A pair of controllers of 1 and 7 bits: 0-255 (cc-live.js cc2). */
const pair = (key, group, label, hi, lo, more) => ({ key, section: 'all', group, label, cc2: [hi, lo], max: 255, ...more });
const SIGN8 = { format: (v) => (v > 128 ? `+${v - 128}` : String(v - 128)), parse: (t) => { const m = /([+-]?\d+)/.exec(t); return m ? Math.max(0, Math.min(255, Number(m[1]) + 128)) : null; } };
const k = (key, group, label, cc, def, more) => fx(key, 'all', group, label, cc, { def, ...TWICE, ...more });
const WAVES = names('Saw up', 'Saw down', 'Sine up', 'Sine down', 'Triangle up', 'Triangle down', 'Square 1', 'Square 2'), WAVE_HELP = 'The display shows SuP, Sdo, Sin, Si-, tri, tr-, rCt, rC-. The wave starts again with each hit';
const PULSES = [60, 70, 80, 88, 40, 30, 20, 12].map((n, i) => [8 + i, `Pulse ${n} %`]);
const TRIGS = 'AbCd', GATE = { format: (v) => `${TRIGS[v >> 5]}${String((2 * v) & 63).padStart(2, '0')}`, parse: (t) => { const m = /^\s*([abcd])\s*(\d+)\s*$/i.exec(t); return m ? 32 * 'abcd'.indexOf(m[1].toLowerCase()) + Math.min(31, Number(m[2]) >> 1) : null; }, help: 'A00-A63 gives one trigger pulse, b two, C three, d four' };
const ONE = steps([0, 'Off'], [64, 'On']);
const V = { generator: false, help: 'Best results at the top' };

export const MBASE = [
  k('tune', 'Sound', 'Tune', 100, 40), k('pitch', 'Sound', 'Pitch', 101, 40), k('decay', 'Sound', 'Decay', 102, 60), k('harmonics', 'Sound', 'Harmonics', 103, 0),
  k('pulse', 'Attack', 'Pulse', 104, 30), k('noise', 'Attack', 'Noise', 105, 0), k('metal', 'Attack', 'Metal noise', 115, 0, { help: '0 is plain noise' }), k('attack', 'Attack', 'Attack', 106, 40), k('gate', 'Attack', 'Gate time', 114, 40),
  k('eq', 'Output', 'EQ', 107, 64), k('comp', 'Output', 'Compression', 113, 0), k('volume', 'Output', 'Volume', 117, 127, V),
  k('lfo.rate', 'LFO', 'Rate', 122, 0), k('lfo.depth', 'LFO', 'Intensity', 121, 0), fx('lfo.sync', 'all', 'LFO', 'Sync', 120, { ...ONE, def: 0, help: 'On: starts again with each hit' }), fx('lfo.one', 'all', 'LFO', 'One shot', 123, { ...ONE, def: 0, help: 'On: runs once for each hit' }),
];
export const MBRANE = [
  pair('m1.pitch', 'Membrane 1', 'Pitch', 90, 91, { def: 90 }), pair('m1.damp', 'Membrane 1', 'Dampen', 92, 93, { def: 128, ...SIGN8 }), pair('m1.to', 'Membrane 1', 'Coupling to 2', 100, 101, { def: 128, ...SIGN8 }),
  pair('m2.pitch', 'Membrane 2', 'Pitch', 94, 95, { def: 70 }), pair('m2.damp', 'Membrane 2', 'Dampen', 96, 97, { def: 128, ...SIGN8 }), pair('m2.to', 'Membrane 2', 'Coupling to 1', 102, 103, { def: 128, ...SIGN8 }),
  k('noise', 'Noise', 'Noise', 109, 30), k('noise.filter', 'Noise', 'Noise filter', 112, 0), pair('metal.a', 'Noise', 'Metal noise A', 106, 107, { def: 0, help: '0 is plain noise' }), pair('metal.b', 'Noise', 'Metal noise B', 115, 116, { def: 0, help: '0 is plain noise' }),
  k('decay', 'Output', 'Decay', 110, 60), k('gate', 'Output', 'Gate', 114, 16, GATE), k('volume', 'Output', 'Volume', 117, 127, V),
  fx('lfo.wave', 'all', 'LFO', 'Wave', 119, { options: WAVES, def: 1, help: WAVE_HELP }), k('lfo.rate', 'LFO', 'Speed', 122, 0, { help: 'The display shows off, then 40 to 290 BPM' }), k('lfo.depth', 'LFO', 'Intensity', 121, 0), fx('lfo.to', 'all', 'LFO', 'Goes to', 120, { ...steps([0, 'Off'], [32, 'Membrane 1'], [64, 'Membrane 2'], [96, 'Both']), def: 0 }), fx('lfo.one', 'all', 'LFO', 'One shot', 123, { ...ONE, def: 0, help: 'On: runs once for each hit' }),
];
const RAW = { format: undefined, parse: undefined }, BITS = { ...RAW, help: '0-127 covers off, plain noise and 498 patterns of the unit' };
export const MODBRANE = [
  k('m1.pitch', 'Membrane 1', 'Pitch', 108, 45), k('m1.damp', 'Membrane 1', 'Dampen', 93, 64), k('m1.to', 'Membrane 1', 'Coupling to 2', 101, 0),
  k('m2.pitch', 'Membrane 2', 'Pitch', 111, 35), k('m2.damp', 'Membrane 2', 'Dampen', 97, 64), k('m2.to', 'Membrane 2', 'Coupling to 1', 103, 64, SIGNED),
  k('noise', 'Noise', 'Noise', 109, 30), k('noise.filter', 'Noise', 'Noise filter', 112, 127, { help: '0 is silent, the top is open' }), k('metal.a', 'Noise', 'Metal noise 1', 107, 1, BITS), k('metal.b', 'Noise', 'Metal noise 2', 116, 0, BITS), fx('metal.mask', 'all', 'Noise', 'Bit mask 2', 115, { options: Array.from({ length: 16 }, (_, i) => [i, `M${String(i + 1).padStart(2, '0')}`]), def: 0 }),
  k('decay', 'Output', 'Decay', 110, 60), k('gate', 'Output', 'Gate time', 114, 40), k('volume', 'Output', 'Volume', 117, 127, V),
  ...[[1, 119, 121], [2, 123, 124]].flatMap(([n, w, i]) => [fx(`lfo${n}.wave`, 'all', `LFO ${n}`, 'Wave', w, { options: [...WAVES, ...PULSES], def: 1, help: WAVE_HELP }), k(`lfo${n}.rate`, `LFO ${n}`, 'Speed', i + 1, 0, RAW), k(`lfo${n}.depth`, `LFO ${n}`, 'Intensity', i, 0, RAW)]),
];

/** A drum <-> the shared model. How far the knobs reach in semitones or seconds is not printed: positions are carried. tones: the pitch keys. */
function drumTranslator({ id, label, table, tones, note, wide }) {
  const top = (key) => (table.rows.find((r) => r.key === key).cc2 ? 255 : 127), u = (d, key) => { const v = table.value(d, key); return v === null ? undefined : v / top(key); }, num = (v) => typeof v === 'number' && Number.isFinite(v), part = (v) => Math.max(0, Math.min(1, v));
  const BASE = 24; // where the knob's left end is put (a guess), `wide` semitones over the knob
  return {
    category: () => 'drums',
    toCommon: (d) => JSON.parse(JSON.stringify({ model: COMMON_MODEL, kind: 'patch', name: `${label} drum`, voice: { mode: 'mono' },
      osc: [...tones.map((t) => ({ on: true, wave: 'sine', coarse: num(u(d, t)) ? Math.round(BASE + wide * u(d, t)) - note : undefined, level: 1 })), ...(u(d, 'noise') ? [{ on: true, wave: 'noise', level: u(d, 'noise') }] : [])],
      amp: { level: u(d, 'volume') ?? 1, env: { attack: 0, decay: u(d, 'decay'), sustain: 0, release: 0 }, pan: 'off' }, extra: { family: id, model: id, program: toBase64(d), match: hashBytes(d) } })),
    fromCommon: (c, base) => {
      const r = emptyReport(); if (c.extra?.model === id && c.extra.program) { const d = Uint8Array.from(base); d.set(fromBase64(c.extra.program).subarray(0, d.length)); r.mapped.push('every setting (the same instrument)'); return { data: d, report: r }; }
      const d = table.plain(), S = (key, x, what) => { if (num(x)) { table.set(d, key, part(x) * top(key)); r.mapped.push(what); } }, live = (c.osc || []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0), tone = live.filter((o) => o.wave !== 'noise'), noise = live.find((o) => o.wave === 'noise');
      if (c.name) r.dropped.push('Name (the unit has no names)');
      tones.forEach((t, i) => { const o = tone[i] ?? tone[0]; if (num(o?.coarse)) { S(t, (o.coarse + note - BASE) / wide, 'Pitch'); r.approximated.push('Pitch: tune it by ear'); } });
      if (tone.some((o) => o.wave && o.wave !== 'sine')) r.approximated.push('Wave → the drum\'s own tone'); if (c.osc) S('noise', noise ? noise.level ?? 1 : 0, 'Noise');
      const e = c.amp?.env; if (num(e?.decay)) S('decay', (e.sustain ?? 0) > 0.5 ? 1 : e.decay, 'Decay'); if (e?.attack > 0.05) r.dropped.push('Attack'); S('volume', c.amp?.level, 'Volume');
      if (c.filter && (c.filter.cutoff ?? 1) < 1) r.dropped.push('Filter'); if (c.pitch?.envDepth) r.dropped.push('Pitch envelope');
      for (const [key, y] of Object.entries(c.effects || {})) if (y && (y.level ?? 0) > 0) r.dropped.push(`Effect ${y.type || key}`);
      return { data: d, report: tidy(r) };
    },
  };
}

export function braneDef({ id, label, rows, tones, note, wide, channel, dump, quiet = 1500, coverage, store, notes, setup = [] }) {
  const table = openTable(rows);
  return {
    coverage: `${coverage} The unit cannot be read and sends no controllers: a setting is unknown ("?") until it is set here. Not checked with the unit's own program or on hardware.`,
    fromDocs: true, deviceId: false, identity: false,
    unitSetup: [{ name: 'Midi Ch', value: 'the channel on this page', where: channel, need: 'everything.', required: true }, ...setup],
    recognise: () => false, isOwn: () => false, requests: [], panelDump: { text: dump, quiet, expect: 1 }, simulate: () => table.simulate(),
    objects: [table.page({ key: 'drum', page: 'Drum', icon: '◆', label: 'Drum', unit: label, follows: false, note: 'Store the sound on the unit, or save it in the Head Library.', ...(store ? { actions: [store] } : {}), ...drumTranslator({ id, label, table, tones, note, wide }) })],
    midiNotes: notes, _test: { table },
  };
}
/** M.Brane 11, controller 62: the preset that is selected on the unit. */
export const STORE = { label: 'Store on the unit...', title: 'Stores the sound that plays in the preset that is selected on the unit', run: async (api) => {
  if (!(await api.confirm('Store on the unit', 'This replaces the preset that is selected on the unit. The editor cannot read the old one, so it is lost. Settings that show "?" are stored as the unit has them. Go on?'))) return;
  api.send([0xb0 | ((api.ctx?.channel ?? 0) & 15), 62, 64]);
} };
