// The editor's copy of a DSR-1000's memory: 40 user voices, 16 user patterns, the sequencer. The unit sends them from its panel only,
// so they are read once and then kept up to date with what is stored. And patterns as the groove pages show them. No DOM.
import * as M from './yamaha-dsr1000-format.js';
import { sortEvents, isNote } from '../generic/groove/model.js';

// ------------------------------------------------------------------ the copy, a state per open device
const states = new WeakMap();
const fresh = () => ({ voice: new Map(), pattern: new Map(), sequence: null, panel: null, at: 0, waiting: null, hear: false, into: null, open: { voice: null, pattern: null } });
export function stateOf(x) {
  const key = x?.loadedKeys ?? x?.loaded ?? x;
  if (!states.has(key)) states.set(key, fresh());
  return states.get(key);
}
/** What a dump holds goes into the copy: how many of each kind. */
export function take(st, blocks) {
  const n = { voice: 0, pattern: 0, sequence: 0 };
  for (const b of blocks) { n[b.kind]++; if (b.kind === 'sequence') st.sequence = b.data; else st[b.kind].set(b.i, b.data); }
  st.at = Date.now(); st.old = false;
  return n;
}

// ------------------------------------------------------------------ patterns as the groove pages show them
export const PPQ = 24, CHORD0 = 48, BASS0 = 0x24;
export const CHORD_CODES = ['Soft', 'Normal', 'Accent', '1st note', '2nd note', '3rd note', '4th note', 'Notes 1 and 2', 'Notes 2 and 3', 'Strong', 'Without the 1st note', 'One note 2 up', 'One note 2 up, accent', 'A semitone lower', 'Only at a chord change'];
export const HIT_VEL = [0, 50, 90, 120];
const levelOf = (v) => (v < 70 ? 1 : v < 106 ? 2 : 3);
const VEL = 94, ACCENT = 118;
export const PARTS = [
  { key: 'r', label: 'Rhythm', kind: 'drum', kit: 'r', channel: 14 },
  { key: 'c', label: 'Chord', kind: 'drum', kit: 'c', channel: null },
  { key: 'b', label: 'Bass', kind: 'melodic', channel: null, range: [BASS0, BASS0 + 30] },
];
/** The ticks of a step: 1/32, or 1/16 triplets (6 a beat). */
const wide = (d) => (M.isTriplet(d) ? 4 : 3);
/** Which of the steps that play is nearest to a tick, or -1 after the end. */
function stepAt(d, steps, tick) { const k = Math.round(tick / wide(d)); return k < steps.length ? k : -1; }
export function readBass(d, steps = M.stepsOf(d)) {
  const out = [];
  let on = null;
  const close = (k) => { if (on) { on.gate = k - on.at; on = null; } };
  steps.forEach((s, k) => {
    const v = M.bassAt(d, s), n = v & 31;
    if (!(v & 0x20)) return;
    close(k);
    if (n < 31) out.push(on = { at: k, note: n, accent: !!(v & 0x80), tie: !!(v & 0x40), gate: 1 });
  });
  close(steps.length);
  return out;
}
/** A pattern's bytes as a groove pattern. */
export function toGroove(bytes) {
  const d = M.tidyPattern(bytes), steps = M.stepsOf(d), w = wide(d), events = [];
  steps.forEach((s, k) => {
    for (let i = 0; i < M.SLOTS; i++) { const v = M.hitAt(d, s, i), snd = M.SOUNDS[d[1 + i]]; if (v && snd) events.push({ part: 'r', tick: k * w, note: snd[1], vel: HIT_VEL[v], gate: w }); }
    const c = M.chordAt(d, s);
    if (c) events.push({ part: 'c', tick: k * w, note: CHORD0 + c - 1, vel: 100, gate: w });
  });
  for (const n of readBass(d, steps)) events.push({ part: 'b', tick: n.at * w, note: BASS0 + n.note, vel: n.accent ? ACCENT : VEL, gate: n.gate * w, ...(n.tie ? { tie: 1 } : {}) });
  return sortEvents({ name: '', ppq: PPQ, timeSig: [M.beatsOf(d), 4], tempo: 120, swing: 0.5, length: M.barsOf(d) * M.beatsOf(d) * PPQ, parts: PARTS.map((x) => ({ ...x })), events, dsr: Array.from(d) });
}
const print = (p, part) => JSON.stringify(p.events.filter((e) => e.part === part && isNote(e)).map((e) => [e.tick, e.note, e.vel, part === 'b' ? e.gate : 0, e.tie ?? 0]).sort((a, b) => a[0] - b[0] || a[1] - b[1]));
/**
 * A groove pattern as the unit's bytes, over the pattern it was made from (its settings stay). A part without changes keeps its bytes.
 * -> { bytes, lines }: lines: what had to be changed.
 */
export function fromGroove(p) {
  const d = M.tidyPattern(p.dsr ?? M.initPattern()), lines = [], beats = (p.timeSig?.[0] ?? 4) * 4 / (p.timeSig?.[1] ?? 4);
  if (beats !== 3 && beats !== 4) throw new Error(`The DSR-1000 has patterns of 3 and 4 beats, not ${p.timeSig.join('/')}.`);
  const bars = M.clamp(p.length / (beats * PPQ * (p.ppq / PPQ)), 1, 2), same = beats === M.beatsOf(d) && bars === M.barsOf(d) && p.ppq === PPQ, was = same ? toGroove(d) : null;
  d[0] = d[0] & 0x4f | (beats === 3 ? 0x80 : 0) | (bars === 2 ? 0x10 : 0);
  const steps = M.stepsOf(d), k = PPQ / p.ppq;
  const ev = (part) => p.events.filter((e) => e.part === part && isNote(e)).map((e) => ({ ...e, at: stepAt(d, steps, e.tick * k), gate: Math.max(1, Math.round((e.gate * k) / wide(d))) })).filter((e) => e.at >= 0);
  if (!was || print(p, 'r') !== print(was, 'r')) {
    const hits = ev('r').map((e) => ({ ...e, id: M.SOUNDS.findIndex(([, n]) => n === e.note) })).filter((e) => e.id >= 0), used = [...new Set(hits.map((e) => e.id))];
    if (used.length > M.SLOTS) throw new Error(`A pattern plays ${M.SLOTS} percussion sounds; this one has ${used.length}: ${used.map((i) => M.SOUNDS[i][0]).join(', ')}. Take some out.`);
    const slots = M.seq(M.SLOTS, (i) => (used.includes(d[1 + i]) && d.indexOf(d[1 + i], 1) === 1 + i ? d[1 + i] : 0xff));
    for (const id of used) if (!slots.includes(id)) slots[slots.indexOf(0xff)] = id;
    // a place that is left keeps the sound it had
    for (let i = 0; i < M.SLOTS; i++) if (slots[i] === 0xff && d[1 + i] !== 0xff && !slots.includes(d[1 + i])) slots[i] = d[1 + i];
    d.set(slots, 1); d.fill(0, 9, 9 + 2 * M.STEPS);
    for (const e of hits) { const i = slots.indexOf(e.id); M.setHit(d, steps[e.at], i, Math.max(levelOf(e.vel), M.hitAt(d, steps[e.at], i))); }
  }
  if (!was || print(p, 'c') !== print(was, 'c')) {
    d.fill(0, M.CHORD_AT + 2, M.BASS_AT);
    const seen = new Set(), had = was ? M.tidyPattern(p.dsr) : null;
    let two = 0;
    for (const e of ev('c')) {
      const code = e.note - CHORD0 + 1;
      if (code < 1 || code > 15) continue;
      const s = steps[e.at];
      // two rows at one step: the one that is new there
      if (seen.has(s)) { two++; if (had && M.chordAt(had, s) === code) continue; }
      seen.add(s); M.setChord(d, s, code);
    }
    if (two) lines.push(`Chord: a step holds one row; the newer one was kept at ${two} step${two > 1 ? 's' : ''}.`);
  }
  if (!was || print(p, 'b') !== print(was, 'b')) {
    d.fill(0x1f, M.BASS_AT + 2);
    const notes = ev('b').map((e) => ({ ...e, n: e.note - BASS0 })).filter((e) => e.n >= 0 && e.n < 31).sort((a, b) => a.at - b.at || b.n - a.n);
    let out = 0;
    notes.forEach((e, i) => {
      const next = notes[i + 1];
      if (next && next.at === e.at) { out++; return; } // (one note at a time: the lowest)
      const end = Math.min(steps.length, e.at + e.gate, next?.at ?? 99);
      M.setBass(d, steps[e.at], e.n | 0x20 | (e.tie ? 0x40 : 0) | (e.vel >= 106 ? 0x80 : 0));
      for (let q = e.at + 1; q < end; q++) M.setBass(d, steps[q], e.n);
      if (end < steps.length && next?.at !== end) M.setBass(d, steps[end], 0x3f);
    });
    // a last note that sounds to the end: off at the first step, when nothing starts there
    const last = notes.at(-1);
    if (last && last.at + last.gate >= steps.length && M.bassAt(d, steps[0]) === 0x1f) M.setBass(d, steps[0], 0x3f);
    if (out) lines.push(`Bass plays one note at a time: ${out} note${out > 1 ? 's' : ''} left out.`);
    if (ev('b').length > notes.length) lines.push('Bass notes outside C1 to F#3 were left out.');
  }
  return { bytes: d, lines };
}
