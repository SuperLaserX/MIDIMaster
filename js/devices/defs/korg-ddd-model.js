// Korg DDD-1 and DDD-5: their texts, the parameters of the instrument settings, and their patterns and songs in the shared
// groove model (def.groove). Texts as on their displays; docs/devices/korg-ddd1.md, korg-ddd5.md. No DOM.
// korg-ddd-memory.js has the bytes.
import * as M from './korg-ddd-memory.js';
import { padLabel } from './drum-pads.js';

const { clamp } = M;
export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const pp = (n, w = 2) => String(n).padStart(w, '0');
const many = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

// ------------------------------------------------------------------ the unit's tables
/**
 * A model's own table.
 *   keys: the instrument keys in the unit's own order of them (' ' is no key): an entry's place in a setting and its
 *         number in a pattern's events
 *   notes: INST NOTE after a reset, in the same order (the note each key answers to and sends)
 *   internal: the names of its built-in instruments, as the display writes them
 *   first: the number the display gives the first built-in instrument (I00 or I01)
 *   cards: ROM card slots; samples: sampling board sounds
 *   fields: where an entry keeps its assign mode and its touch sense
 */
export const TABLES = {
  ddd1: {
    L: M.MODELS.ddd1,
    keys: 'KEMG CIADLFN JBH',
    notes: [44, 49, 56, 54, 0, 43, 38, 48, 51, 46, 39, 58, 0, 37, 45, 36],
    internal: ['CLICK', 'TOM 1', 'TOM 2', 'TOM 3', 'RIDE', 'CRASH', 'CLAPS', 'TAMBRNE', 'BASS 1', 'BASS 2', 'SNARE 1', 'SNARE 2', 'RIMSHOT', 'CL HH 1', 'CL HH 2', 'OP HH 1', 'OP HH 2', 'COWBELL', 'CABASA'],
    first: 0, cards: 4, samples: 2,
    fields: { mode: { offset: 4 }, touch: { offset: 5 } },
    instHelp: 'INST ASSIGN: the instrument this key plays. A ROM card sound needs its card, S-1 and S-2 the sampling board',
    // OUTPUT ASSIGN in the order the unit steps through it
    outputs: [[13, '1'], [12, '2'], [11, '3'], [10, '4'], [9, '5'], [8, '6'], [6, 'L3'], [5, 'L2'], [4, 'L1'], [3, 'C'], [2, 'R1'], [1, 'R2'], [0, 'R3']],
    outputLabel: 'OUTPUT ASSIGN', outputHelp: 'OUTPUT ASSIGN: its place in the stereo outputs (L3 to R3), or one of the six single outputs',
  },
  ddd5: {
    L: M.MODELS.ddd5,
    keys: 'ABCD EFGHIJK LMN',
    notes: [36, 38, 42, 46, 0, 56, 39, 37, 48, 45, 41, 49, 0, 51, 57, 69],
    internal: ['BASS 1', 'BASS 2', 'BASS 3', 'SNARE 1', 'SNARE 2', 'SNARE 3', 'RIMSHOT', 'CL HIHAT', 'OP HIHAT', 'RIDE', 'CRASH', 'STICK', 'HI TOM', 'MID TOM', 'LO TOM', 'HI CONGA', 'LO CONGA', 'MU CONGA', 'TIMBALES', 'CLAPS', 'HI BONGO', 'LO BONGO', 'COWBELL', 'CLAVES', 'TAMBRNE', 'CABASA', 'AGOGO', 'THM BASS', 'PUL BASS'],
    first: 1, cards: 2, samples: 0,
    fields: { mode: { offset: 4, shift: 4, bits: 4 }, touch: { offset: 4, shift: 0, bits: 4 } },
    instHelp: 'INST ASSIGN: the instrument this key plays. A ROM card sound needs its card',
    outputs: [[6, 'L3'], [5, 'L2'], [4, 'L1'], [3, 'C'], [2, 'R1'], [1, 'R2'], [0, 'R3']],
    outputLabel: 'STEREO PAN', outputHelp: 'STEREO PAN: its place in the stereo outputs, L3 to R3',
  },
};
export const LETTERS = 'ABCDEFGHIJKLMN';
/** The key letters with their place in the unit's order. */
export const keysOf = (T) => [...LETTERS].map((c) => ({ letter: c, index: T.keys.indexOf(c), note: T.notes[T.keys.indexOf(c)] }));
/** The instruments of INST ASSIGN: [value, text]. */
export function instruments(T) {
  const list = T.internal.map((n, i) => [i, `I${pp(i + T.first)} ${n}`]);
  for (let c = 0; c < T.cards; c++) for (let k = 0; k < 8; k++) list.push([T.internal.length + 8 * c + k, `C${c + 1}${k + 1} ROM card ${c + 1}, sound ${k + 1}`]);
  for (let s = 0; s < T.samples; s++) list.push([T.internal.length + 8 * T.cards + s, `S-${s + 1} SAMPLE${s + 1}`]);
  return list;
}
/** What INST ASSIGN shows for a value: the name alone. */
export function instName(T, v) {
  if (v < T.internal.length) return T.internal[v];
  const c = v - T.internal.length;
  return c < 8 * T.cards ? `C${(c >> 3) + 1}${(c & 7) + 1}` : c - 8 * T.cards < T.samples ? `SAMPLE${c - 8 * T.cards + 1}` : '?';
}

// ------------------------------------------------------------------ the instrument settings (one object, sets x 96 bytes)
export const MODES = [[2, 'P POLY'], [1, 'M MONO'], [0, 'E EXCLUSIVE']];
export const COLUMNS = [
  ['inst', 'INST ASSIGN', null],
  ['mode', 'Mode', 'INST ASSIGN, the letter after the instrument. POLY: hits sound over each other. MONO: a new hit ends the one before. EXCLUSIVE: a hit also ends every other EXCLUSIVE key'],
  ['tune', 'TOTAL TUNE', 'TOTAL TUNE, 0-127: its pitch, over one octave. 64 is the middle, a step is about 9.45 cents'],
  ['decay', 'TOTAL DECAY', 'TOTAL DECAY, 0-15: how long it sounds'],
  ['level', 'OUTPUT LEVEL', 'OUTPUT LEVEL, 0-15'],
  ['out', null, null],
  ['touch', 'TOUCH SENSE', 'TOUCH SENSE, 0-9: how much the force of a hit changes its level'],
];
export const columnHelp = (T, col) => (col === 'inst' ? T.instHelp : COLUMNS.find((c) => c[0] === col)[2] ?? T.outputHelp);
export const setLabel = (s) => `I=${s}`;
export function settingParams(T) {
  const inst = instruments(T), out = [];
  for (let s = 0; s < T.L.sets; s++) {
    for (const k of keysOf(T)) {
      const o = T.L.setSize * s + T.L.entry * k.index, F = T.fields, base = { group: `${setLabel(s)} key ${k.letter}`, section: 'keys', setting: s, letter: k.letter }; // (not "set": the core takes p.set for a writer)
      const p = (col, more) => ({ ...base, key: `s${s}.${k.letter}.${col}`, label: COLUMNS.find((c) => c[0] === col)[1] ?? T.outputLabel, help: columnHelp(T, col), ...more });
      out.push(p('inst', { offset: o, options: inst, control: 'list' }), p('mode', { ...F.mode, offset: o + F.mode.offset, options: MODES }),
        p('tune', { offset: o + 1, min: 0, max: 127, control: 'number' }), p('decay', { offset: o + 2, min: 0, max: 15, control: 'number' }),
        p('level', { offset: o + 3, shift: 4, bits: 4, min: 0, max: 15, control: 'number' }), p('out', { offset: o + 3, shift: 0, bits: 4, options: T.outputs, control: 'list' }),
        p('touch', { ...F.touch, offset: o + F.touch.offset, min: 0, max: 9, control: 'number' }));
    }
  }
  return out;
}
/** A key's label as the unit shows it: the letter and its instrument ("A TOM 1"). */
export const keyLabel = (T, sets, s, k) => padLabel(k.letter, instName(T, sets?.[T.L.setSize * s + T.L.entry * k.index] ?? 0)).label;
/** What two settings differ in. */
export function setFacts(T, a, b) {
  const out = [];
  const n = T.L.setSize;
  for (let s = 0; s < T.L.sets; s++) if (!M.same(a.subarray(n * s, n * (s + 1)), b.subarray(n * s, n * (s + 1)))) out.push(setLabel(s));
  return out;
}

// ------------------------------------------------------------------ patterns
const GATE = 3;
export const velOf = (dyn) => dyn * 8 + 7; // 16 dynamics on the unit
export const dynOf = (vel) => clamp((vel ?? 100) >> 3, 0, 15);
export const part = () => ({ key: 'R', label: 'Keys', kind: 'drum', channel: 0, kit: 'R', mute: false });
export const patternWord = (rec) => { const p = M.decodePattern(rec); return `${p.name}${M.isEmptyPattern(rec) ? '' : ` ${many(p.bars, 'bar')} ${p.num}/${p.den}, ${many(p.hits.length, 'hit')}`}`; };
export function patternModel(T, rec, tempo = 120) {
  const p = M.decodePattern(rec), bar = M.sigOf(rec[1]).bar;
  return { name: p.name, ppq: M.TICKS, length: p.bars * bar, timeSig: [p.num, p.den], tempo, swing: 0.5, swingValue: p.swing, flamValue: p.flam, parts: [part()],
    events: p.hits.filter((h) => T.notes[h.key]).map((h) => ({ part: 'R', tick: h.tick, note: T.notes[h.key], vel: velOf(h.dyn), gate: GATE, tune: h.tune, decay: h.decay, flam: h.flam ? 1 : 0 })) };
}
/** -> { data, foreign }: foreign counts the notes no key has. */
export function patternBytes(T, p, i) {
  const [num, den] = M.sigFor(p.timeSig), bar = M.sigOf(M.sigByte(num, den)).bar, hits = [];
  let foreign = 0;
  for (const e of p.events) {
    if (e.note === undefined || e.ctl !== undefined) continue;
    const key = T.notes.indexOf(e.note);
    if (key < 0 || !e.note) { foreign++; continue; }
    hits.push({ tick: Math.round(e.tick), key, dyn: dynOf(e.vel), tune: clamp(e.tune ?? 0, -12, 12), decay: clamp(e.decay ?? 15, 0, 15), flam: !!e.flam });
  }
  return { data: M.encodePattern({ bars: clamp(p.length / bar, 1, 99), num, den, swing: p.swingValue ?? 0, flam: p.flamValue ?? 3, name: p.name || M.patternName(i), hits }), foreign };
}
export const lengthsOf = () => upTo(99).map((i) => [i + 1, `BAR${pp(i + 1)}`]);
export const GRIDS = [[6, '1/16'], [12, '1/8'], [8, '1/8T'], [4, '1/16T'], [3, '1/32'], [2, '1/32T'], [1, 'HIGH'], [24, '1/4']];
export const NOTE_FIELDS = [
  { key: 'tune', label: 'SEQ TUNE', min: -12, max: 12, default: 0, help: 'SEQ TUNE: the pitch of this hit, -12 to +12, added to the key\'s TOTAL TUNE, in semitones' },
  { key: 'decay', label: 'SEQ DECAY', min: 0, max: 15, default: 15, help: 'SEQ DECAY: how long this hit sounds, 0-15. 15 leaves the key\'s TOTAL DECAY as it is' },
  { key: 'flam', label: 'FLAM', min: 0, max: 1, default: 0, options: [[0, '-'], [1, 'FLAM']], help: 'A flam: two hits close together. The pattern\'s FLAM value sets how close' },
];

// ------------------------------------------------------------------ songs. A step's pattern: 0-99 patterns, 100 + n song n
export const SONG_PART = 100;
export const songWord = (rec, L = M.MODELS.ddd1) => { const s = M.decodeSong(rec, L); return `${s.name}${s.parts.length ? ` ${many(s.parts.length, 'part')}` : ''}`; };
/** A combination in one line, as its displays write the steps: "Ra=S00R Fa=S00F". */
export const combiWord = (rec) => M.decodeCombi(rec).steps.flatMap((x, k) => (x.song === null ? [] : [`${M.STEPS[k][0]}=S${pp(x.song)}${M.SECTIONS[x.section][0]}`])).join(' ');
export function songModel(rec, L = M.MODELS.ddd1) {
  const s = M.decodeSong(rec, L);
  return { name: s.name, loop: 0, tempo: s.tempo, set: s.set,
    steps: s.parts.map((x) => ({ pattern: x.song !== undefined ? SONG_PART + x.song : x.pattern, repFrom: x.repeat?.from ?? 0, times: x.repeat?.times ?? 1, tempoBy: x.tempoBy, ...(x.more ? { more: x.more } : {}) })) };
}
export const unitParts = (steps) => steps.map((x, k) => ({ ...(x.pattern >= SONG_PART ? { song: x.pattern - SONG_PART } : { pattern: x.pattern ?? 0 }), repeat: x.repFrom > 0 && x.repFrom <= k + 1 ? { from: x.repFrom, times: clamp(x.times ?? 1, 1, 99) } : null, tempoBy: clamp(x.tempoBy ?? 0, -99, 99), more: x.more }));
export const songBytes = (T, song, base) => M.encodeSong({ name: song.name || M.nameIn(base.subarray(1, 9)), tempo: song.tempo ?? base[9], set: song.set ?? base[10], marks: [...base.subarray(11, T.L.songHead)], parts: unitParts(song.steps) }, T.L);
/** The steps that fit: a part takes a byte, a repeat and a tempo change two more each. */
export const partsThatFit = (steps, L = M.MODELS.ddd1) => { let n = 0, k = 0; for (const x of unitParts(steps)) { n += M.partBytes(x); if (n > L.maxParts) break; k++; } return k; };
/**
 * The parts in the order they play (from 0), each with the tempo change summed up to it; at most `max`. A repeat goes back
 * to its first part `times` more times, and a repeat inside another starts again with each pass of the outer one. A part's
 * tempo change comes when the part is left: after the last pass of its own repeat, and again with each pass of a repeat
 * around it. (All checked with the unit's program: tests/korg-ddd1-emu.test.js. `by` is the plain sum: the unit stops at
 * 40 and 250.)
 */
export function playOrder(parts, max = 2000) {
  const out = [], count = parts.map(() => 0);
  let by = 0;
  for (let k = 0; k < parts.length && out.length < max;) {
    out.push({ k, by });
    const x = parts[k];
    // the repeat stands before the tempo change: the change comes after the last pass
    if (x.repeat && count[k] < x.repeat.times) { count[k]++; for (let j = x.repeat.from - 1; j < k; j++) count[j] = 0; k = x.repeat.from - 1; continue; }
    by += x.tempoBy ?? 0; k++;
  }
  return out;
}

// ------------------------------------------------------------------ what waits to be sent
export function pendingItems(T, st, sets, undoSets) {
  const items = [], order = (m) => [...m].sort((a, c) => a[0] - c[0]);
  for (const [i, rec] of order(st.patterns)) items.push({ key: `patterns:${i}`, label: M.placeName('patterns', i, T.L), detail: patternWord(rec), undo: () => st.patterns.delete(i) });
  for (const [i, rec] of order(st.songs)) items.push({ key: `songs:${i}`, label: M.placeName('songs', i, T.L), detail: songWord(rec, T.L), undo: () => st.songs.delete(i) });
  for (const [i, rec] of order(st.combis)) items.push({ key: `combis:${i}`, label: M.placeName('combis', i, T.L), detail: combiWord(rec) || 'no songs', undo: () => st.combis.delete(i) });
  if (sets && st.copy && !M.same(sets, M.flat(st.copy.sets))) items.push({ key: 'sets', label: 'Instrument settings', detail: setFacts(T, sets, M.flat(st.copy.sets)).join(', '), undo: undoSets });
  return items;
}
