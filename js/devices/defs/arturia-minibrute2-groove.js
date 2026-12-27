// Arturia MiniBrute 2 and 2S: a sequence as the groove page shows it (js/devices/generic/groove/model.js) and the editor's copy of what
// was read. A step is two ticks, so that every time division is a whole number of ticks. The page has the notes; the two other tracks
// are on the sequence page.
import { STEPS, SEQUENCE, COUNT, TIED, TYPE, rangeOf, trackAt, stepAt, initSequence, same } from './arturia-minibrute2-codec.js';
import { PER_QUARTER, lengthOf, tempoOf } from './arturia-minibrute2-params.js';

export const PART = 'seq', TICKS = 2;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));

const states = new WeakMap();
/** x: the device module, or its ctx. Entries: { read: the bytes the unit has (null: not read), data: as edited }. */
export function stateOf(x) {
  const key = x.loadedKeys ?? x.loaded ?? x;
  if (!states.has(key)) states.set(key, { sequences: new Map(), place: null, shown: 0, at: 0 });
  return states.get(key);
}
export const placeKey = (bank, i) => bank * COUNT + i;
export const took = (st, key, data) => { st.sequences.set(key, { read: Uint8Array.from(data), data: Uint8Array.from(data) }); st.at = Date.now(); };
export const keep = (st, key, data) => { st.sequences.set(key, { read: st.sequences.get(key)?.read ?? null, data: Uint8Array.from(data) }); };
export const edited = (e) => !!e && !same(e.read, e.data);

export const partOf = (m) => ({ key: PART, label: m.name, kind: 'melodic', channel: 0, range: [24, 96] });
export function sequenceModel(m, d) {
  const events = [], length = lengthOf(d);
  for (let i = 0; i < length; i++) if (d[stepAt('on0', i)]) {
    const gate = d[stepAt('gate', i)];
    events.push({ part: PART, tick: i * TICKS, note: d[stepAt('note', i)], vel: d[stepAt('value1', i)], gate: TICKS, ...(m.s ? { length: gate } : { tie: +(gate === TIED) }), slide: d[stepAt('slide', i)], repeat: d[stepAt('repeat', i)] });
  }
  return { name: '', ppq: (m.s ? PER_QUARTER[d[trackAt('division', 0)]] ?? 4 : 4) * TICKS, timeSig: [4, 4], tempo: tempoOf(d), swing: 0.5, length: length * TICKS, parts: [partOf(m)], events };
}
/** The notes put into the bytes `base`: steps after the last one, and a velocity track of another type, stay as they are. One note a step: the last one counts. */
export function sequenceBytes(m, p, base) {
  const d = Uint8Array.from(base?.length === SEQUENCE ? base : initSequence()), was = lengthOf(d), length = clamp((p.length ?? was * TICKS) / TICKS, 1, STEPS);
  if (length !== was) for (let t = 0; t < 3; t++) if (!t || lengthOf(d, t) === was) d[trackAt('length', t)] = length;
  if (m.s && p.tempo) { const v = clamp(p.tempo * 100, 3000, 24000); d[0] = v >> 8; d[1] = v & 255; }
  const notes = new Map(), velocity = d[trackAt('type', 1)] === TYPE.velocity, range = rangeOf(d, 1)[0];
  for (const e of p.events) { const i = Math.floor(e.tick / TICKS); if (e.ctl === undefined && i >= 0 && i < length) notes.set(i, e); }
  for (let i = 0; i < length; i++) {
    const e = notes.get(i), put = (plane, v) => { d[stepAt(plane, i)] = v; }, had = d[stepAt('on0', i)];
    if (e) {
      const old = d[stepAt('gate', i)];
      put('on0', 1); put('note', clamp(e.note, 24, 96)); put('slide', clamp(e.slide ?? 0, 0, 100)); put('repeat', clamp(e.repeat ?? 1, 1, 4));
      put('gate', m.s ? clamp(e.length ?? 50, 1, TIED) : e.tie ? TIED : old === TIED ? 50 : old);
      if (velocity) { put('value1', clamp(e.vel ?? 100, 1, 127)); if (!had) put('on1', 1); } else if (e.vel !== undefined) put('value1', clamp(e.vel, ...range));
    } else if (i < was && had) { put('on0', 0); put('slide', 0); put('repeat', 1); put('gate', 50); if (velocity) put('on1', 0); }
  }
  return d;
}
export const noteFields = (m) => [
  m.s ? { key: 'length', label: 'Gate %', min: 1, max: TIED, default: 50, help: 'How long it sounds, in % of the step. 100 ties it to the next step' } : { key: 'tie', label: 'Tie', options: [[0, 'off'], [1, 'on']], default: 0, help: 'Tied to the next step' },
  { key: 'slide', label: 'Slide', min: 0, max: 100, default: 0, help: 'How long the pitch takes to arrive' },
  { key: 'repeat', label: 'Repeat', options: [[1, '1'], [2, '2'], [3, '3'], [4, '4']], default: 1, help: 'Times it plays within the step' },
];
export const seqLengths = Array.from({ length: STEPS }, (_x, i) => [(i + 1) * TICKS, `${i + 1} step${i ? 's' : ''}`]);
