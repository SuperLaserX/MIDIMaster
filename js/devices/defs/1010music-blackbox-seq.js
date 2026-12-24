// 1010music blackbox: what its Sequences and Live pages have of their own (1010music-box-seq.js): 16 sequences of four layers in three modes;
// starting sequences and sections by notes. docs/devices/1010music-blackbox.md.
import { h } from '../../core/ui/dom.js';
import * as F from './1010music-blackbox-files.js';
import * as P from './1010music-blackbox-params.js';
import * as X from './1010music-blackbox-translate.js';
import { QUARTERS, boxSeq } from './1010music-box-seq.js';
export { QUARTERS };

const T = F.TICKS, layerA = (q) => q - (q % F.LAYERS), PADS = 0, KEYS = 1, MIDI = 2;
export const modeOf = (d, s) => F.get(d, 'seq', s * F.LAYERS, 'dispmode'); // the unit reads it from layer A
/** Step Mode (the unit reads it from layer A): it plays whole steps, 960 ticks each whatever their length. Without it a quarter note is 960
 *  ticks and notes can start anywhere (its player 0805D1D8). */
const wholeSteps = (d, q) => F.get(d, 'seq', layerA(q), 'seqstepmode') !== 0;
const quarter = (d, q) => QUARTERS[F.get(d, 'seq', q, 'notesteplen')] ?? 3840, free = (d, q) => T * T / quarter(d, q);
export const stepTicks = (d, q) => (wholeSteps(d, q) ? T : free(d, q));
/** Step Mode on or off for the four layers of a sequence: the notes move as on the unit (its routine 08098728), so that they sound alike. */
export function setStepMode(d, s, on) {
  if (wholeSteps(d, s * F.LAYERS) === !!on) return d;
  for (let q = s * F.LAYERS; q < (s + 1) * F.LAYERS; q++) {
    const step = free(d, q), near = (v) => Math.floor((v + step / 2) / step) * T, there = (v) => Math.floor(v / T) * step;
    d = F.withEvents(d, q, F.events(d, q).map((e) => (e.raw ? e : on ? { ...e, at: near(e.at), len: Math.max(T, near(e.len)) } : { ...e, at: there(e.at), len: there(e.len) })));
  }
  F.put(d, 'seq', s * F.LAYERS, 'seqstepmode', on ? 1 : 0); return d;
}
/** The notes a mode plays: PADS the pads (no pitch), KEYS and MIDI the pitches. The others stay in the file. */
const plays = (mode, e) => !e.raw && (mode === PADS ? e.note === 0 && (e.chan & 0x100) !== 0 && (e.chan & 0xff) < F.PADS : e.note > 0);
const others = (d, q) => { const m = modeOf(d, Math.floor(q / F.LAYERS)); return F.events(d, q).filter((e) => !plays(m, e)).length; };
const padChannel = (d, p) => { const v = F.get(d, 'pad', p, 'midimode'); return v ? v - 1 : null; };

/** A layer as the shared pattern model. */
function toPattern(d, q, name = '', channel = 0) {
  const s = Math.floor(q / F.LAYERS), mode = modeOf(d, s), dest = F.get(d, 'seq', s * F.LAYERS, 'seqpadmapdest'), list = F.events(d, q);
  return {
    name, ppq: wholeSteps(d, q) ? quarter(d, q) : T, length: F.get(d, 'seq', q, 'notestepcount') * stepTicks(d, q), timeSig: [4, 4], tempo: F.get(d, 'song', 0, 'globtempo'), swing: 0.5,
    parts: [mode === PADS ? { key: 'x', label: 'Pads', kind: 'drum', channel, kit: 'pads' } : { key: 'x', label: mode === KEYS ? `Pad ${dest + 1}` : 'MIDI', kind: 'melodic', channel: mode === KEYS ? padChannel(d, dest) : null }],
    events: list.filter((e) => plays(mode, e)).map((e) => ({ part: 'x', tick: e.at, note: mode === PADS ? 36 + (e.chan & 15) : e.note, vel: e.vel || 100, gate: e.len, cond: e.cond > 99 ? 0 : e.cond ?? 0, chan: e.chan })),
  };
}
/** The layer with the notes of a pattern; events its mode does not play stay. With Step Mode, notes that were not there go to whole steps, as
 *  they play. Throws when the preset has no room. */
function fromPattern(d, q, p) {
  const mode = modeOf(d, Math.floor(q / F.LAYERS)), was = F.events(d, q), keep = was.filter((e) => !plays(mode, e)), step = stepTicks(d, q), whole = wholeSteps(d, q), key = (e) => `${e.at}/${e.note}/${e.len}/${e.chan}`, had = new Set(was.filter((e) => plays(mode, e)).map(key));
  const notes = p.events.filter((e) => e.note !== undefined && e.ctl === undefined && (mode !== PADS || (e.note >= 36 && e.note < 52))).map((e) => {
    const n = { at: Math.max(0, Math.round(e.tick)), note: mode === PADS ? 0 : e.note, len: Math.max(1, Math.round(e.gate ?? step)), vel: Math.max(1, Math.min(127, e.vel ?? 100)), chan: mode === PADS ? 0x100 | (e.note - 36) : e.chan ?? 0x100, cond: e.cond ?? 0 };
    if (whole && !had.has(key(n))) { n.at = Math.round(n.at / T) * T; n.len = Math.max(1, Math.round(n.len / T)) * T; }
    return n;
  });
  const list = [...keep, ...notes];
  if (list.length > F.EVENTS) throw new Error(`A layer holds ${F.EVENTS} notes: the Blackbox drops the rest.`);
  if (F.eventCount(d) - was.length + list.length > F.ALL_EVENTS) throw new Error(`A preset holds ${F.ALL_EVENTS} notes: the Blackbox drops the rest.`);
  const n = F.withEvents(d, q, list); F.put(n, 'seq', q, 'notestepcount', Math.max(1, Math.min(256, Math.ceil(p.length / step)))); return n;
}

// ---------------------------------------------------------------- settings of a sequence
const WHOLE = ['dispmode', 'seqpadmapdest', 'midioutchan', 'midiseqcellchan', 'quantsizeseq', 'dutycyc', 'seqstepmode', 'seqplayenable'], LAYER = ['notesteplen'];
const NAMES = { dispmode: 'Mode', seqpadmapdest: 'Play Pad', midioutchan: 'MIDI Out', midiseqcellchan: 'MIDI Out', quantsizeseq: 'Quant Size', dutycyc: 'Duty Cycle', seqstepmode: 'Step Mode', seqplayenable: 'Play Mode', notesteplen: 'Step Len' };
const HELP = { dispmode: 'PADS: plays the pads. KEYS: plays one pad at the pitches of the notes. MIDI: plays a unit on a MIDI output', quantsizeseq: 'Starting the sequence waits for this beat', notesteplen: 'The length of one step', seqstepmode: 'On: notes play on whole steps. Off: they can start anywhere. Switching it moves the notes as the Blackbox does', midioutchan: 'The channel the notes are also sent on' };
export const shows = (mode, n) => (n === 'seqpadmapdest' ? mode === KEYS : n === 'midiseqcellchan' ? mode === MIDI : n === 'midioutchan' ? mode !== MIDI : true);
export const SEQ_SETTINGS = [...WHOLE, ...LAYER, 'notestepcount', 'activeseqlayer'];

const live = ({ d, hit, send, grid }) => [
    h('div.card.wide', h('h3', 'Sequences'), grid(Array.from({ length: 16 }, (_, i) => [`Seq ${i + 1}`, 52 + i, `Note ${52 + i}`]))),
  h('div.card.wide', h('h3', 'Sections'), h('div.row', h('button.btn.small', { title: 'Note 34', onclick: () => hit(34) }, 'Previous'), h('button.btn.small', { title: 'Note 35', onclick: () => hit(35) }, 'Next'), h('button.btn.small', { title: 'MIDI Start', onclick: () => send([0xfa]) }, 'Play'), h('button.btn.small', { title: 'MIDI Stop', onclick: () => send([0xfc]) }, 'Stop')),
    grid(Array.from({ length: Math.max(1, Math.min(F.SECTIONS, F.get(d, 'song', 0, 'sectcount'))) }, (_, i) => [`${i + 1} ${F.sectionName(d, i)}`, 2 + i, `Note ${2 + i}`]))),
];
export const PAGE = boxSeq(F.FORMAT, P.PARAMS, X, {
  toPattern, fromPattern, others, stepTicks, wholeSteps, switched: (d, s, name, v) => (name === 'seqstepmode' ? setStepMode(d, s, v) : null), whole: WHOLE, layer: LAYER, names: NAMES, help: HELP, shows: (d, s, n) => shows(modeOf(d, s), n), live,
  about: (d, q) => (wholeSteps(d, q) ? '' : 'Step Mode is off: notes can start anywhere, not only on steps.'),
  clockNote: 'The Blackbox follows it when Receive (settings, Clock) allows this connection.',
  warning: (d, s) => (modeOf(d, s) === MIDI ? 'This sequence plays another unit: it is silent here.' : modeOf(d, s) === KEYS && padChannel(d, F.get(d, 'seq', s * F.LAYERS, 'seqpadmapdest')) == null ? 'Silent here: the pad has no MIDI In channel of its own.' : null),
});
export { toPattern, fromPattern, others };
export const { grooveOf, sequencesView, assigned, liveView } = PAGE;
