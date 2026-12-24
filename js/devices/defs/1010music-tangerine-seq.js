// 1010music nanobox Tangerine: what its Sequences and Live pages have of their own (1010music-box-seq.js). A sequence holds the notes of all
// pads: some at the pad's own pitch (Pads), some at a pitch (Pad 1 to 8). docs/devices/1010music-nanobox.md.
import { h } from '../../core/ui/dom.js';
import { FORMAT as F } from './1010music-tangerine-files.js';
import { PARAMS as P, TRANSLATE } from './1010music-tangerine-params.js';
import { QUARTERS, boxSeq } from './1010music-box-seq.js';

const T = F.TICKS, quarter = (d, q) => QUARTERS[F.get(d, 'seq', q, 'notesteplen')] ?? 3840;
/** Step Mode: the unit plays whole steps of 960 ticks. Without it a quarter note is 960 ticks. */
const wholeSteps = (d, q) => F.get(d, 'seq', q, 'seqstepmode') !== 0;
const stepTicks = (d, q) => (wholeSteps(d, q) ? T : T * T / quarter(d, q));
const plays = (e) => !e.raw && (e.chan & 0xff) < F.PADS;
const others = (d, q) => F.events(d, q).filter((e) => !plays(e)).length;
const padChannel = (d, p) => { const v = F.get(d, 'pad', p, 'midimode'); return v ? v - 1 : null; };

export function toPattern(d, q, name = '', channel = 0) {
  return {
    name, ppq: wholeSteps(d, q) ? quarter(d, q) : T, length: F.get(d, 'seq', q, 'notestepcount') * stepTicks(d, q), timeSig: [4, 4], tempo: F.get(d, 'song', 0, 'globtempo'), swing: 0.5,
    parts: [{ key: 'x', label: 'Pads', kind: 'drum', channel, kit: 'pads' }, ...Array.from({ length: F.PADS }, (_, p) => ({ key: `p${p}`, label: `Pad ${p + 1}`, kind: 'melodic', channel: padChannel(d, p) }))],
    events: F.events(d, q).filter(plays).map((e) => ({ part: e.note ? `p${e.chan & 0xff}` : 'x', tick: e.at, note: e.note || 36 + (e.chan & 0xff), vel: e.vel || 100, gate: e.len, cond: e.cond > 99 ? 0 : e.cond ?? 0 })),
  };
}
/** The sequence with the notes of a pattern; automation stays. With Step Mode, notes that were not there go to whole steps, as they play. */
export function fromPattern(d, q, p) {
  const was = F.events(d, q), keep = was.filter((e) => !plays(e)), step = stepTicks(d, q), whole = wholeSteps(d, q), key = (e) => `${e.at}/${e.note}/${e.len}/${e.chan}`, had = new Set(was.filter(plays).map(key));
  const notes = p.events.filter((e) => e.note !== undefined && e.ctl === undefined && (e.part !== 'x' || (e.note >= 36 && e.note < 36 + F.PADS))).map((e) => {
    const drum = e.part === 'x', n = { at: Math.max(0, Math.round(e.tick)), note: drum ? 0 : Math.max(1, Math.min(127, e.note)), len: Math.max(1, Math.round(e.gate ?? step)), vel: Math.max(1, Math.min(127, e.vel ?? 100)), chan: 0x100 | (drum ? e.note - 36 : Number(e.part.slice(1))), cond: e.cond ?? 0 };
    if (whole && !had.has(key(n))) { n.at = Math.round(n.at / T) * T; n.len = Math.max(1, Math.round(n.len / T)) * T; }
    return n;
  });
  const all = [...keep, ...notes];
  if (all.length > F.EVENTS) throw new Error(`A sequence holds ${F.EVENTS} notes: the Tangerine drops the rest.`);
  if (F.eventCount(d) - was.length + all.length > F.ALL_EVENTS) throw new Error(`A preset holds ${F.ALL_EVENTS} notes: the Tangerine drops the rest.`);
  const n = F.withEvents(d, q, all); F.put(n, 'seq', q, 'notestepcount', Math.max(1, Math.min(256, Math.ceil(p.length / step)))); return n;
}

/** Settings of a sequence the unit keeps in the file and shows on no page. */
export const SEQ_HIDDEN = ['seqstepmode', 'seqplayenable', 'rootnote'];
export const SEQ_SETTINGS = ['notesteplen', 'notestepcount'];

// ---------------------------------------------------------------- MIDI CC In: nine fixed controllers for each pad (its table at 24058748)
export const CC_BASE = [11, 21, 31, 41, 51, 71, 81, 91], CC_SETS = ['gaindb', 'panpos', 'pitch', 'dualfilcutoff', 'res', 'fx1send', 'fx2send', 'actslice', 'slicestepmode'];
/** How far a controller's value moves a setting, 0 to 1: 64 is the middle (its table at 24058548). */
const curve = (v) => (v < 64 ? v / 127 : 0.5 + (v - 64) / 126);
function range(d, pad, name) {
  const s = P.shape('sample', name); if (s.options) return [0, s.options.length - 1, (v) => s.options[v][1]];
  return [s.min, name === 'actslice' ? Math.max(1, F.slices(d, pad).length) : s.max, s.format ?? String];
}
/** What a controller sets a pad's setting to, and the controller nearest to a value. */
export const ccValue = (d, pad, name, cc) => { const [lo, hi] = range(d, pad, name); return Math.round(lo + curve(cc) * (hi - lo)); };
export function nearestCc(d, pad, name) { const now = F.get(d, 'pad', pad, name); let best = 0, off = Infinity; for (let v = 0; v < 128; v++) { const x = Math.abs(ccValue(d, pad, name, v) - now); if (x < off) { off = x; best = v; } } return best; }
function mixer({ d, g, send, values, render }) {
  const set = g.objectData.settings, on = set ? F.getSetting(set, 'midiccin') : 0, ch = on >= 1 && on <= 16 ? on - 1 : g.channel ?? 0, pad = (g.boxMixPad ??= 0);
  return h('div.card.wide', h('h3', 'Mixer'), h('div.small.muted', 'Needs MIDI CC In on the Tangerine. Changes are heard at once and are not in the preset open here.'),
    h('div.row', h('label.small', 'Pad ', h('select', { 'aria-label': 'Pad', onchange: (e) => { g.boxMixPad = Number(e.target.value); render(); } }, ...Array.from({ length: F.PADS }, (_, p) => h('option', { value: String(p), selected: p === pad }, `${p + 1} ${TRANSLATE.waveName(F.fileOf(d, p))}`))))),
    h('table.list', h('tbody', CC_SETS.map((name, i) => {
      const cc = CC_BASE[pad] + i, k = `mix${cc}`, v = values[k] ?? nearestCc(d, pad, name), text = (x) => range(d, pad, name)[2](ccValue(d, pad, name, x)), out = h('span.mono', text(v)), label = P.destLabel(name);
      return h('tr', h('td', { title: `CC ${cc}` }, label), h('td', h('input', { type: 'range', min: 0, max: 127, value: v, 'aria-label': label, oninput: (e) => { values[k] = Number(e.target.value); out.textContent = text(values[k]); send([0xb0 | ch, cc, values[k]]); } }), ' ', out));
    }))));
}

export const PAGE = boxSeq(F, P, TRANSLATE, {
  toPattern, fromPattern, others, stepTicks, wholeSteps, whole: ['notesteplen'], layer: [], names: { notesteplen: 'Step Len' }, help: { notesteplen: 'The length of one step' }, shows: () => true,
  about: (d, q) => (wholeSteps(d, q) ? '' : 'This sequence has Step Mode off: its notes can start anywhere, not only on steps.'),
  clockNote: 'The Tangerine follows it when MIDI ClkRcv is on.',
  warning: (d, q) => { const l = [...new Set(F.events(d, q).filter((e) => plays(e) && e.note && padChannel(d, e.chan & 0xff) == null).map((e) => (e.chan & 0xff) + 1))].sort(); return l.length ? `The pitched notes of pad ${l.join(', ')} are silent here: no MIDI In channel of its own.` : null; },
  live: (o) => [
    h('div.card.wide', h('h3', 'Sequences'), h('div.row', h('button.btn.small', { title: 'MIDI Start', onclick: () => o.send([0xfa]) }, 'Play'), h('button.btn.small', { title: 'MIDI Stop', onclick: () => o.send([0xfc]) }, 'Stop'))),
    mixer(o),
  ],
});
