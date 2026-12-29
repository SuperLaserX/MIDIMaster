// The Pattern page of the LXR: the pattern set of the Pattern set page (a file of the card), one drum grid of seven tracks.
// Nothing of a pattern goes over MIDI: the set comes from a file and goes into one.
import * as F from './sonic-potions-lxr-files.js';
import { TRACKS as NAMES, PLAIN_NOTES, noteOf, noteText, targetLabel } from './sonic-potions-lxr-data.js';

const states = new WeakMap(), KEY = 'set', GATE = 4;
/** The set as it was opened or saved, the notes of the grid's rows, the number of the next file. */
export function stateOf(g) { if (!states.has(g)) states.set(g, { saved: F.initSet(), number: 0, notes: PLAIN_NOTES, shared: [], opened: '' }); return states.get(g); }
export const image = (g) => { if (g.objectData?.[KEY]?.length !== F.SET_SIZE) g.setObjectData(KEY, F.initSet()); return g.objectData[KEY]; };

/** The rows' notes: those of the kit where each voice has its own, so that Editor plays reaches the right voice. */
function notesOf(g) {
  const kit = g.objectData?.kit, own = kit ? NAMES.map((_x, t) => noteOf(kit, t)) : PLAIN_NOTES, used = new Set(own.filter((n) => n)), out = [], shared = [], taken = new Set();
  for (const [t, n] of own.entries()) {
    if (n && !taken.has(n)) { taken.add(n); out.push(n); continue; }
    shared.push(t); let f = PLAIN_NOTES[t]; while (used.has(f) || taken.has(f)) f = (f + 1) & 127; taken.add(f); out.push(f);
  }
  const st = stateOf(g); st.notes = out; st.shared = shared;
  return out;
}
export function toModel(d, p, { notes = PLAIN_NOTES, channel = 0, tempo = 120 } = {}) {
  return {
    name: '', ppq: F.STEPS / 4, length: F.STEPS, timeSig: [4, 4], tempo, swing: 0.5,
    parts: [{ key: 'D', label: 'Drums', kind: 'drum', channel, kit: 'tracks' }],
    events: F.hits(d, p).map(({ track, step, ...x }) => ({ part: 'D', tick: step, note: notes[track], gate: GATE, ...x })).sort((a, b) => a.tick - b.tick),
  };
}
const byte = (v, dflt, max = 127) => (Number.isFinite(v) ? Math.max(0, Math.min(max, Math.round(v))) : dflt);
export function fromModel(d, p, m, notes = PLAIN_NOTES) {
  const list = m.events.filter((e) => e.note !== undefined && e.ctl === undefined).map((e) => ({
    track: notes.indexOf(e.note), step: Math.round(e.tick), vel: byte(e.vel, 100), prob: byte(e.prob, 127), pitch: byte(e.pitch, F.PLAIN.pitch),
    nr1: byte(e.nr1, F.NONE, 255), val1: byte(e.val1, 0, 255), nr2: byte(e.nr2, F.NONE, 255), val2: byte(e.val2, 0, 255),
  })).filter((h) => h.track >= 0 && h.step >= 0 && h.step < F.STEPS);
  return F.withHits(d, p, list);
}

const SETTINGS = [[F.NONE, 'Off'], ...F.STEP_TARGETS.map(([place, P]) => [F.numberOf(P), targetLabel(place)])];
const noteFields = [
  { key: 'pitch', label: 'Pitch', options: Array.from({ length: 128 }, (_x, n) => [n, `${n} ${noteText(n)}`]), default: F.PLAIN.pitch, help: 'D#5 (63) plays the sound at its own pitch' },
  { key: 'prob', label: 'Probability', min: 0, max: 127, default: 127, help: '127: always. One throw of the dice counts for the 8 substeps of a step' },
  { key: 'nr1', label: 'Automation 1', options: SETTINGS, default: F.NONE, help: 'The kit setting this step changes' }, { key: 'val1', label: 'Value 1', min: 0, max: 127, default: 0 },
  { key: 'nr2', label: 'Automation 2', options: SETTINGS, default: F.NONE, help: 'The kit setting this step changes' }, { key: 'val2', label: 'Value 2', min: 0, max: 127, default: 0 },
];

let shown = null; // slotLabel gets no api: one device is open at a time
const count = (d, p) => F.hits(d, p).length;
const label = (p) => { const n = shown ? count(image(shown), p) : 0; return n ? `${p + 1}: ${n} steps` : String(p + 1); };
const settingsOf = (d) => d.subarray(F.nextAt(0));
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

/** files: { open(api), save(api) } of the Pattern set page. */
export function groove(files) {
  const keep = (g, d, key) => g.setObjectData(KEY, d, { edit: true, key });
  const model = (api, i) => { const g = shown = api.g, st = stateOf(g), d = image(g); return toModel(d, i, { notes: notesOf(g), channel: g.channel ?? 0, tempo: st.tempo }); };
  return {
    pages: ['pattern'], ppq: F.STEPS / 4, noteOctave: 0, kitsLocal: true, parts: [{ key: 'D', label: 'Drums', kind: 'drum' }],
    kits: (_k, api) => { const notes = api?.g ? stateOf(api.g).notes : PLAIN_NOTES; return { key: 'tracks', label: 'Tracks', map: NAMES.map((name, t) => ({ note: notes[t], pad: name, label: name, sound: '' })) }; },
    patterns: {
      label: 'Pattern', banks: [['set', 'Pattern set']], count: F.PATTERNS, slotLabel: (_b, i) => label(i), writable: () => true, offline: () => true,
      empty: () => toModel(F.initSet(), 0, { notes: shown ? stateOf(shown).notes : PLAIN_NOTES, channel: shown?.channel ?? 0, tempo: shown ? stateOf(shown).tempo : 120 }),
      open: (api, _b, i) => model(api, i),
      read: async (api, _b, i) => { const g = api.g; keep(g, F.putPattern(image(g), i, stateOf(g).saved, i), `back${i}`); g.emit?.('groove-batch'); return model(api, i); },
      keep: (api, _b, i, p) => { const g = api.g, st = stateOf(g), d = image(g); if (p.tempo) st.tempo = p.tempo; const n = fromModel(d, i, p, st.notes); if (!same(n, d)) keep(g, n, `p${i}`); },
      itemKey: (_b, i) => `p${i}`,
      write: async (api) => (await files.save(api)) ?? [],
      grids: [[8, 'Steps (1/16)'], [4, '1/32'], [2, '1/64'], [1, 'Substeps (1/128)']], lengthTicks: true, lengths: [[F.STEPS, '1 bar']], limits: { grid: 1, length: F.STEPS, velocity: [0, 127], maxGate: GATE }, noteFields,
      getTitle: () => 'Take back the changes of this pattern',
      note: 'A step has 8 substeps: choose Grid. Pitch, probability and automation of each step are in the Event list. Track lengths, Next and Repeat are on the Pattern set page.',
    },
    batch: {
      local: true, refreshLabel: 'Open file', refreshTitle: 'Open a pattern set, a performance or an All file from the card', sendLabel: 'Save file', note: 'Save the pattern set as a file for the card',
      refresh: (api) => files.open(api), send: (api) => files.save(api),
      pending: (api) => {
        const g = api.g, d = image(g), st = stateOf(g), out = [];
        for (let p = 0; p < F.PATTERNS; p++) if (!F.samePattern(d, st.saved, p)) out.push({ key: `p${p}`, label: `Pattern ${p + 1}`, detail: `${count(d, p)} steps`, undo: () => keep(g, F.putPattern(image(g), p, stateOf(g).saved, p), `back${p}`) });
        if (!out.length && !same(settingsOf(d), settingsOf(st.saved))) out.push({ key: 'settings', label: 'Shuffle', detail: '', undo: () => { const o = Uint8Array.from(image(g)); o[F.SHUFFLE] = stateOf(g).saved[F.SHUFFLE]; keep(g, o, 'back'); } });
        return out;
      },
      age: (api) => { const st = stateOf(api.g); return st.opened ? { text: st.opened, title: 'The file this set came from or went to' } : null; },
      empty: (api) => (stateOf(api.g).opened ? null : 'No file open: draw patterns here, or open one.'),
    },
    transport: {
      tempo: { min: 30, max: 255, step: 1 }, start: () => [0xfa], stop: () => [0xfc], cont: () => [0xfb], clock: 'always',
      unitNote: 'The LXR plays its own patterns, not the changes here. It takes Start, Stop and the clock only with bpm at 0 in its global settings.',
    },
    preview: {
      label: 'Editor plays', unitLabel: 'LXR plays', channel: (part) => part.channel ?? 0,
      note: 'Plays the voices of the LXR over MIDI, by the notes of the kit here. Pitch, probability, automation and track lengths of the pattern are not heard.',
      prepare: async (api) => { const { shared } = stateOf(api.g); if (shared.length) api.toast(`Not heard as here: ${shared.map((t) => NAMES[t]).join(', ')}. Give each voice a MIDI note of its own on the Kit page.`, 'warn', 6000); return false; },
    },
    record: { live: true, trRec: true },
  };
}
export const _test = { notesOf, SETTINGS };
