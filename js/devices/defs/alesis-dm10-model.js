// The Alesis DM10's editor state: the copy of its stored memory, the changes not sent yet, what the unit plays, and the
// groove pages' models of its sequences. No DOM. alesis-dm10.js builds the definition, alesis-dm10-memory.js the bytes.
import * as M from './alesis-dm10-memory.js';
import * as P from './alesis-dm10-params.js';
import { KIT_NAMES, SEQUENCE_NAMES, PADS, PAD_NOTES } from './alesis-dm10-data.js';

const { pp2, pp3 } = P;
export const same = (a, b) => (a?.length ?? 0) === (b?.length ?? 0) && (!a || a.every((x, i) => x === b[i]));

// ---------------------------------------------------------------- the state per open device
const states = new WeakMap();
/** copy: the memory as read; kits, sequences: changes not sent; rom: the factory content opened from the user's file; live: the kit the unit plays, as far as known. */
export function stateOf(x) {
  const key = x.loadedKeys ?? x.loaded ?? x;
  if (!states.has(key)) states.set(key, { copy: null, at: 0, before: null, kits: new Map(), sequences: new Map(), rom: null, live: null, playing: false, tempo: null });
  return states.get(key);
}
export const kitSlotName = (i) => KIT_NAMES[i] ?? 'Default';
export const sequenceSlotName = (i) => SEQUENCE_NAMES[i] ?? `USER ${pp2(i)}`;
/** Kit i's file: changed here, stored on the unit, or from the factory content; null when it is only known by name. */
export const storedKit = (st, i) => (st.kits.has(i) ? st.kits.get(i) : st.copy?.kits[i] ?? null);
export const storedSequence = (st, i) => (st.sequences.has(i) ? st.sequences.get(i) : st.copy?.sequences[i] ?? null);
export const kitAt = (st, i) => storedKit(st, i) ?? st.rom?.kit(i) ?? null;
export const sequenceAt = (st, i) => storedSequence(st, i) ?? st.rom?.sequence(i) ?? null;
export const kitNames = (st) => Array.from({ length: M.KITS }, (_, i) => { const d = storedKit(st, i); return d ? M.getName(d) : kitSlotName(i); });
/** Keep an edit (null: the unit's own comes back); one equal to what the unit has is none. */
export function keep(st, what, i, bytes) {
  const own = st.copy?.[what][i] ?? null, base = own ?? (what === 'kits' ? st.rom?.kit(i) : st.rom?.sequence(i)) ?? null;
  if (bytes ? !!base && same(base, bytes) : !own) st[what].delete(i); else st[what].set(i, bytes);
}
const setupEdited = (st, setup) => !!st.copy?.setup && setup?.length === M.SETUP_SIZE && !same(setup, st.copy.setup);
/** The memory with every change on top. */
export function merged(st, setup, base) {
  const m = { ...base, kits: [...base.kits], sequences: [...base.sequences] };
  for (const [i, b] of st.kits) m.kits[i] = b;
  for (const [i, b] of st.sequences) m.sequences[i] = b;
  if (setupEdited(st, setup)) {
    // only the bytes changed here: what was changed on the panel since the copy was read stays
    const now = Uint8Array.from(base.setup ?? st.copy.setup);
    setup.forEach((v, i) => { if (v !== st.copy.setup[i]) now[i] = v; });
    m.setup = now;
  }
  return m;
}
export function pendingItems(st, setup, undoSetup) {
  const items = [];
  for (const [i, b] of [...st.kits].sort((a, c) => a[0] - c[0])) items.push({ key: `kit:${i}`, label: `Kit ${pp3(i)}`, detail: b ? M.getName(b) : 'back to the factory one', undo: () => st.kits.delete(i) });
  for (const [i, b] of [...st.sequences].sort((a, c) => a[0] - c[0])) items.push({ key: `seq:${i}`, label: `Sequence ${pp2(i)}`, detail: b ? M.getName(b) : 'back to the factory one', undo: () => st.sequences.delete(i) });
  if (setupEdited(st, setup)) items.push({ key: 'setup', label: 'Setup', detail: `${setup.reduce((a, v, i) => a + (v !== st.copy.setup[i] ? 1 : 0), 0)} settings`, undo: undoSetup });
  return items;
}
export const clearEdits = (st) => { st.kits.clear(); st.sequences.clear(); };
export function differences(a, b) {
  const out = [];
  a.kits.forEach((d, i) => { if (!same(d, b.kits[i])) out.push(`kit ${pp3(i)}`); });
  a.sequences.forEach((d, i) => { if (!same(d, b.sequences[i])) out.push(`sequence ${pp2(i)}`); });
  if (a.setup && !same(a.setup, b.setup)) out.push('setup');
  return out;
}
export const counts = (m) => ({ kits: m.kits.filter(Boolean).length, sequences: m.sequences.filter(Boolean).length });
export const memoryWord = (m) => { const c = counts(m); return `${c.kits} kit${c.kits === 1 ? '' : 's'}, ${c.sequences} sequence${c.sequences === 1 ? '' : 's'}`; };

/** The channels notes come in on (the setup's; OMNI: the first). */
export const drumChannel = (setup) => Math.max(0, (setup?.[4] ?? 10) - 1);
export const accompChannel = (setup) => Math.max(0, (setup?.[8] ?? 1) - 1);

// ---------------------------------------------------------------- the groove pages: a sequence as a pattern
/** The drum notes of a sequence: each pad's fixed note, and three that only sequences and MIDI play. */
export const SEQUENCE_PADS = [
  ...PADS.slice(0, 10).map((pad, p) => ({ note: PAD_NOTES[p], pad, p })),
  { note: 42, pad: 'HiHat closed', p: 10 }, { note: 44, pad: 'HiHat pedal', p: 10 }, { note: 46, pad: 'HiHat', p: 10 },
  { note: 49, pad: 'Crash', p: 11 }, { note: 51, pad: 'Ride', p: 12 }, { note: 53, pad: 'RideBell', p: 12 },
  ...PADS.slice(13, P.ACCOMP).map((pad, k) => ({ note: PAD_NOTES[13 + k], pad, p: 13 + k })),
];
export const GATE = M.PPQ / 96; // a gate counts 96 a quarter note
export const DRUM_PART = 'D', ACCOMP_PART = 'A';
export const newSequence = (i) => M.encodeSequence({ name: i >= 75 ? `USER ${pp2(i)}` : 'New', beats: 4, unit: 4, bars: 2, loop: 1, tempo: 120, drums: [], accomp: [] });
export const PARTS = [{ key: DRUM_PART, label: 'Drums', kind: 'drum' }, { key: ACCOMP_PART, label: 'Accomp', kind: 'melodic' }];

export function patternModel(bytes, { setup, tempo } = {}, i = 0) {
  const s = M.decodeSequence(bytes ?? newSequence(i));
  const note = (part) => (e) => (e.bend !== undefined ? { part, tick: e.tick, ctl: 'bend', value: e.bend } : { part, tick: e.tick, note: e.note, vel: e.vel, gate: Math.max(1, e.gate * GATE), ...(e.pedal ? { pedal: e.pedal } : {}) });
  return {
    name: s.name, ppq: M.PPQ, timeSig: [s.beats, s.unit], length: M.barTicks(s) * s.bars, tempo: tempo ?? s.tempo, swing: 0.5, loop: s.loop, slot: i,
    parts: [{ ...PARTS[0], channel: drumChannel(setup), kit: 'pads', mute: false }, { ...PARTS[1], channel: accompChannel(setup), mute: false }],
    events: [...s.drums.map(note(DRUM_PART)), ...s.accomp.map(note(ACCOMP_PART))].sort((a, b) => a.tick - b.tick),
  };
}
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export function patternBytes(p) {
  const [beats, unit] = p.timeSig ?? [4, 4], bar = (beats * M.PPQ * 4) / unit, bars = clamp(Math.ceil(p.length / bar), 1, 99), end = bar * bars;
  const track = (part) => p.events.filter((e) => e.part === part && e.tick < end).flatMap((e) => (e.ctl === 'bend' ? [{ tick: Math.round(e.tick), bend: clamp(Math.round(e.value), 0, 16383) }]
    : e.note === undefined ? [] : [{ tick: Math.round(e.tick), note: e.note, vel: clamp(e.vel, 1, 127), pedal: e.pedal ?? 0, gate: clamp(Math.round(e.gate / GATE), 1, 65535) }]));
  return M.encodeSequence({ name: p.name ?? '', beats, unit, bars, loop: p.loop ?? 1, tempo: clamp(Math.round(p.tempo || 120), 30, 300), drums: track(DRUM_PART), accomp: track(ACCOMP_PART) });
}
