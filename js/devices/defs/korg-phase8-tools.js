// Korg phase8: what the Program page does to a whole program at once (random and even hits, motion in every one of its 768
// values, copies, clearing) and the .phase8 file: the 4B92h bytes of a program as they are (docs/devices/korg-phase8.md).
import * as D from './korg-phase8-data.js';
import { downloadBlob, pickFiles, toast } from '../../core/ui/dom.js';

const { upTo, VOICES, STEPS, TICKS, LENGTH, AT, LANES } = D, copyOf = (d) => Uint8Array.from(d);
export const EXT = '.phase8';
const activeSteps = (d, v) => upTo(STEPS).filter((s) => d[AT.ACTIVE + STEPS * v + s]);
/** The cells of a voice that play: `cell` ticks each, in the steps that are not skipped. */
const cellsOf = (d, v, cell) => activeSteps(d, v).flatMap((s) => upTo(TICKS / cell).map((c) => s * TICKS + c * cell));
const hitsAt = (cells, cell) => cells.map((tick) => ({ tick, gate: cell - 1 }));

/** Random hits in one variation: each cell of each voice with this chance (0-100). */
export function randomHits(d0, bank, cell, chance, random = Math.random) {
  const d = copyOf(d0); for (const v of upTo(VOICES)) D.putHits(d, bank, v, hitsAt(cellsOf(d, v, cell).filter(() => random() * 100 < chance), cell)); return d;
}
/** `hits` hits of one voice, spread as evenly as the cells allow, moved on by `shift` cells. */
export function evenHits(d0, bank, v, cell, hits, shift = 0) {
  const d = copyOf(d0), cells = cellsOf(d, v, cell), n = cells.length, k = Math.max(0, Math.min(n, hits)), mod = (x) => (x % n + n) % n;
  D.putHits(d, bank, v, hitsAt(cells.filter((_, i) => mod(i - shift) * k % n < k), cell)); return d;
}
/** A variation with its Quantize over the other, as the unit does it (SAVE and the A-B switch). */
export function copyVariation(d0, from) {
  const d = copyOf(d0), size = (AT.ACTIVE - AT.NOTES) / 2, to = 1 - from;
  d.copyWithin(AT.NOTES + size * to, AT.NOTES + size * from, AT.NOTES + size * (from + 1)); d.copyWithin(AT.QUANTIZE + VOICES * to, AT.QUANTIZE + VOICES * from, AT.QUANTIZE + VOICES * (from + 1)); return d;
}
/** One voice's knobs, motion and Shift for all voices. */
export function sameVoices(d0, v, what) {
  const d = copyOf(d0);
  for (const name of what === 'Both' ? ['Envelope', 'Velocity'] : [what]) { const l = LANES.filter((x) => x.label === name), a = l[v].at, src = d.slice(a, a + AT.LANE); for (const x of l) d.set(src, x.at); }
  return d;
}
export const CLEAR = [['a', 'Hits of variation A'], ['b', 'Hits of variation B'], ['all', 'All hits, no steps skipped'], ['skip', 'Skip: all steps active'], ['mute', 'Mute: all voices play'], ['quantize', 'Quantize: off'], ['motion', 'Motion: off']];
export function clearPart(d0, what) {
  const d = copyOf(d0), size = (AT.ACTIVE - AT.NOTES) / 2, hits = (b) => { d.fill(0, AT.NOTES + size * b, AT.NOTES + size * (b + 1)); };
  if (what === 'a' || what === 'all') hits(0); if (what === 'b' || what === 'all') hits(1);
  if (what === 'skip' || what === 'all') d.fill(1, AT.ACTIVE, AT.QUANTIZE); if (what === 'mute') d.fill(0, AT.MUTE, AT.MUTE + VOICES); if (what === 'quantize') d.fill(0, AT.QUANTIZE, AT.MUTE);
  if (what === 'motion') for (const l of LANES) d[l.at + 1] = 0; return d;
}
export const SHAPES = [['line', 'Line'], ['triangle', 'There and back'], ['sine', 'Sine'], ['steps', 'Random steps']];
/** A movement in all 768 values of some lanes, Motion on. times: how often it runs in the eight steps. */
export function drawMotion(d0, lanes, shape, from, to, times = 1, random = Math.random) {
  const d = copyOf(d0), wide = upTo(STEPS * 2).map(() => random());
  for (const i of upTo(LENGTH)) {
    const at = i / LENGTH * times % 1, x = shape === 'steps' ? wide[Math.floor(i / (TICKS / 2))] : shape === 'triangle' ? 1 - Math.abs(1 - 2 * at) : shape === 'sine' ? (1 - Math.cos(2 * Math.PI * at)) / 2 : at * LENGTH / Math.max(1, LENGTH - times);
    const v = Math.max(0, Math.min(127, Math.round(from + (to - from) * Math.min(1, x))));
    for (const l of lanes) d[l.at + 2 + i] = l.key === 'mod' ? D.modKept(v) : D.kept(v);
  }
  for (const l of lanes) d[l.at + 1] = 1; return d;
}
const LANE_CHOICES = [...['depth', 'rate', 'mod', 'air', 'shift'].map((k) => [k, LANES.find((l) => l.key === k).label]), ['Envelope', 'Envelope, all voices'], ...upTo(VOICES).map((v) => [`v${v}env`, `Envelope ${v + 1}`]), ['Velocity', 'Velocity, all voices'], ...upTo(VOICES).map((v) => [`v${v}vel`, `Velocity ${v + 1}`])];
export const lanesOf = (key) => LANES.filter((l) => l.key === key || l.voice !== undefined && l.label === key);

// ------------------------------------------------------------------ the file
/** A program in a file: its bytes as they are, or in a message. */
export function readProgramFile(b) {
  const d = Uint8Array.from(b); if (D.isProgram(d)) return d; const end = d[0] === 0xf0 ? d.indexOf(0xf7) : -1, x = end > 0 ? D.dump(d.slice(0, end + 1)) : null; return D.isProgram(x) ? x : null;
}
const patches = (bytes) => { const d = readProgramFile(bytes); return d ? [{ object: 'program', name: `phase8 program, ${D.programWord(d)}`, data: d }] : []; };

// ------------------------------------------------------------------ the buttons
const num = (l) => l.map(([value, text]) => ({ value: String(value), label: text })), VARIATIONS = num([[0, 'A'], [1, 'B']]), VOICE = num(upTo(VOICES).map((v) => [v, String(v + 1)])), GRID = num([[TICKS, '1/8 (step)'], [TICKS / 2, '1/16'], [TICKS / 4, '1/32']]);
const field = (key, label, options, value) => ({ key, label, type: 'select', options, value: String(value) }), number = (key, label, value, min, max) => ({ key, label, type: 'number', value, min, max });
const within = (f, v) => Math.max(f.min, Math.min(f.max, Math.round(Number(v) || 0)));
/** put(api, data): the changed program into the page and to the unit. */
export function toolsOf(put) {
  const ask = async (api, title, fields, ok, note, run) => {
    const r = await api.form(title, fields, ok, note); if (!r) return; for (const f of fields) if (f.type === 'number') r[f.key] = within(f, r[f.key]);
    const d = run(api.data, r); if (d) put(api, d);
  };
  const actions = [
    { label: 'Random hits...', title: 'New hits for all voices, in the steps that are not skipped', run: (api) => ask(api, 'Random hits', [field('bank', 'Variation', VARIATIONS, 0), field('cell', 'Grid', GRID, TICKS / 2), number('chance', 'Chance of a hit (%)', 25, 0, 100)], 'Make', 'Replaces the hits of this variation.', (d, r) => randomHits(d, +r.bank, +r.cell, r.chance)) },
    { label: 'Even hits...', title: 'Hits of one voice at equal distances (a Euclidean rhythm)', run: (api) => ask(api, 'Even hits', [field('voice', 'Voice', VOICE, 0), field('bank', 'Variation', VARIATIONS, 0), field('cell', 'Grid', GRID, TICKS / 2), number('hits', 'Hits', 5, 0, 32), number('shift', 'Move by', 0, 0, 31)], 'Make', 'Replaces the hits of this voice. Skipped steps are left out of the count.', (d, r) => evenHits(d, +r.bank, +r.voice, +r.cell, r.hits, r.shift)) },
    { label: 'Draw motion...', title: 'A smooth movement of one knob, in its finest steps', run: (api) => ask(api, 'Draw motion', [field('lane', 'Knob', num(LANE_CHOICES), 'depth'), field('shape', 'Shape', num(SHAPES), 'line'), number('from', 'From', 0, 0, 127), number('to', 'To', 127, 0, 127), number('times', 'Times in 8 steps', 1, 1, 32)], 'Draw', 'Replaces the motion of this knob and switches it on.', (d, r) => drawMotion(d, lanesOf(r.lane), r.shape, r.from, r.to, r.times)) },
    { label: 'Copy...', title: 'A variation over the other, or one voice\'s knobs for all voices', run: (api) => ask(api, 'Copy', [field('what', 'What', num([['0', 'Variation A to B'], ['1', 'Variation B to A'], ['Both', 'Envelope and Velocity of a voice to all'], ['Envelope', 'Envelope of a voice to all'], ['Velocity', 'Velocity of a voice to all']]), 0), field('voice', 'Voice', VOICE, 0)], 'Copy', 'A variation goes with its Quantize, a knob with its motion.', (d, r) => (/^\d$/.test(r.what) ? copyVariation(d, +r.what) : sameVoices(d, +r.voice, r.what))) },
    { label: 'Clear...', title: 'Hits, skipped steps, Mute, Quantize or motion', run: (api) => ask(api, 'Clear', [field('what', 'What', num(CLEAR), 'a')], 'Clear', null, (d, r) => clearPart(d, r.what)) },
    { label: 'Open file...', title: 'A .phase8 file into this page and to the unit (not stored)', run: async (api) => { const [f] = await pickFiles(`${EXT},.syx`); if (!f) return; const d = readProgramFile(new Uint8Array(await f.arrayBuffer())); if (!d) { toast(`${f.name} holds no phase8 program.`, 'warn', 6000); return; } put(api, d); } },
    { label: 'Save file', title: 'This program as a .phase8 file', run: (api) => { downloadBlob(api.data, `phase8 program${EXT}`); } },
  ];
  const files = [{
    kind: 'korg-phase8-file', label: 'phase8 program', accept: EXT, ext: EXT, patches, identify: (bytes, name = '') => { const d = readProgramFile(bytes); return d ? { name: name.replace(/\.phase8$/i, ''), notes: D.programWord(d) } : null; },
    actions: [{ label: 'Open', title: 'On the Program page and to the unit (not stored)', run: (api, e) => { const d = readProgramFile(e.bytes); if (d) { put(api, d); toast(`${e.name} is on the Program page.`, 'good', 2500); } } }],
  }];
  return { actions, files };
}
