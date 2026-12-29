// The notes of an ELZ_1 pattern in the shared pattern views: a step is 24 ticks, a note tied over several steps is one long note.
// The gate is one value for the whole pattern, so a note is as long as its steps minus what the gate leaves out.
import { view as grooveView } from '../generic/views/groove-pattern.js';
import { STEP_TICKS, STEP_PPQ, SYNC } from './sonicware-elz1-data.js';
import { STEPS, VOICES, NONE, field, setField, noteAt, putNote, nameOf } from './sonicware-elz1-file.js';

const KEY = 'pattern', upTo = (n) => Array.from({ length: n }, (_, i) => i);
/** The long notes of a pattern: [{ step, steps, voice, note, vels }]. */
export function notesOf(d) {
  const out = [], length = field(d, 'length');
  for (const voice of upTo(VOICES)) for (let s = 0; s < length; s++) {
    const n = noteAt(d, s, voice); if (n.note === NONE) continue; const x = { step: s, steps: 1, voice, note: n.note, vels: [n.vel] };
    while (noteAt(d, s, voice).tie && s + 1 < length && noteAt(d, s + 1, voice).note === n.note) { s++; x.steps++; x.vels.push(noteAt(d, s, voice).vel); } x.tail = noteAt(d, s, voice).tie; out.push(x); // tail: tied to a step without this note, or past the end
  }
  return out.sort((a, b) => a.step - b.step || a.note - b.note);
}
const gateTicks = (d) => Math.max(1, Math.round(STEP_TICKS * Math.min(100, field(d, 'gate')) / 100));
export function toPattern(d, channel = null) {
  const last = gateTicks(d);
  return { name: nameOf(d), ppq: STEP_PPQ[field(d, 'step')] ?? 96, length: field(d, 'length') * STEP_TICKS, timeSig: [4, 4], tempo: 120, swing: 0.5, parts: [{ key: 'x', label: 'Notes', kind: 'melodic', channel }],
    events: notesOf(d).map((n) => ({ part: 'x', tick: n.step * STEP_TICKS, note: n.note, vel: Math.max(1, Math.min(127, n.vels[0])), gate: (n.steps - 1) * STEP_TICKS + last, voice: n.voice, vels: n.vels, tail: n.tail })) };
}
/** A place for every note: the one it had when it is free, else the first free one. */
function seat(list, length, own) {
  const used = upTo(length).map(() => Array(VOICES).fill(false));
  for (const x of own ? [...list].sort((a, b) => (a.voice === undefined) - (b.voice === undefined)) : list) {
    const free = (v) => upTo(x.steps).every((k) => !used[x.step + k][v]), v = own && x.voice !== undefined && free(x.voice) ? x.voice : upTo(VOICES).find(free); if (v === undefined) return false;
    x.seat = v; for (const k of upTo(x.steps)) used[x.step + k][v] = true;
  }
  return true;
}
/** The pattern with other notes and another length. Steps after its end stay as they are. */
export function fromPattern(old, p) {
  const d = Uint8Array.from(old), length = Math.max(1, Math.min(STEPS, Math.round(p.length / STEP_TICKS))), by = new Map();
  for (const e of p.events) {
    if (e.note === undefined || e.ctl !== undefined) continue; const step = Math.max(0, Math.round(e.tick / STEP_TICKS)); if (step >= length) continue;
    const x = { step, steps: Math.max(1, Math.min(length - step, Math.ceil(((e.gate ?? STEP_TICKS) - 1e-6) / STEP_TICKS))), note: e.note, vel: Math.max(1, Math.min(127, Math.round(e.vel ?? 100))), voice: e.voice, vels: e.vels, tail: e.tail }, k = `${step}:${e.note}`; if ((by.get(k)?.steps ?? 0) < x.steps) by.set(k, x);
  }
  const list = [...by.values()].sort((a, b) => a.step - b.step || a.note - b.note);
  if (!seat(list, length, true) && !seat(list, length, false)) throw new Error('A step of the ELZ_1 holds six notes at most.');
  setField(d, 'length', length); for (const s of upTo(length)) for (const v of upTo(VOICES)) putNote(d, s, v, null);
  for (const x of list) for (const k of upTo(x.steps)) putNote(d, x.step + k, x.seat, { note: x.note, vel: x.vels && x.vels[0] === x.vel ? x.vels[k] ?? x.vel : x.vel, tie: k < x.steps - 1 || (!!x.tail && x.steps === x.vels?.length) });
  return d;
}
/** def.groove of the open pattern. */
export function grooveOf(g) {
  const now = () => g.objectData[KEY];
  return { groove: {
    ppq: STEP_PPQ[field(now(), 'step')] ?? 96, noteOctave: -1,
    patterns: { label: 'Notes', banks: [['x', 'Pattern']], count: 1, slotLabel: () => '', embedded: true, open: () => toPattern(now(), g.channel ?? 0), writable: () => true,
      keep: (_api, _b, _i, p) => { try { g.setObjectData(KEY, fromPattern(now(), p), { edit: true, key: 'notes' }); } catch (err) { g.error?.(err, 'Notes'); } },
      lengthTicks: true, lengths: upTo(STEPS).map((i) => [(i + 1) * STEP_TICKS, `${i + 1} step${i ? 's' : ''}`]), grids: [[STEP_TICKS, `Step (${SYNC[field(now(), 'step')] ?? ''})`]], limits: { length: STEPS * STEP_TICKS, maxEvents: STEPS * VOICES, maxGate: STEPS * STEP_TICKS, grid: STEP_TICKS } },
    transport: { tempo: { min: 30, max: 300 }, unit: false },
    preview: { label: 'Editor plays', note: 'Plays these notes with the memory chosen on the ELZ_1. The pattern itself gets there as a file.', channel: (part) => part.channel ?? null, warning: () => null },
    record: { live: true, tracker: true },
  } };
}
export function notesView(root, g) {
  const before = g.grooveState; let view = null, mine = false, gone = false, seen = g.objectData[KEY];
  const mount = () => { view?.destroy?.(); root.replaceChildren(); const gr = grooveOf(g), keep = gr.groove.patterns.keep; gr.groove.patterns.keep = (...a) => { mine = true; try { keep(...a); } finally { mine = false; } seen = g.objectData[KEY]; }; g.grooveState = {}; view = grooveView(root, g, gr); };
  const off = g.on('object', (key) => { if (!gone && key === KEY && !mine && g.objectData[KEY] !== seen) { seen = g.objectData[KEY]; mount(); } });
  mount(); return { destroy() { gone = true; off?.(); view?.destroy?.(); g.grooveState = before; } };
}
