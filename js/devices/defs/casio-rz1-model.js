// The Casio RZ-1's texts and settings and the editor's copy of its memory: the changes not sent yet, the pattern and
// song models of the groove pages. No DOM. casio-rz1.js is the definition, casio-rz1-memory.js the bytes.
import * as M from './casio-rz1-memory.js';

export const pp2 = (n) => String(n).padStart(2, '0');
/** The 16 sounds in the unit's order: two and two share a voice. [name on the panel, the note it sends, the notes it takes] */
export const SOUNDS = [
  ['TOM 1', 41, [41, 43]], ['TOM 2', 45, [45, 47]], ['TOM 3', 48, [48, 50]], ['BD', 36, [35, 36]], ['RIM', 37, [37]], ['SD', 38, [38, 40]],
  ['OPEN HH', 46, [46]], ['CLOSED HH', 42, [42, 44]], ['CLAPS', 39, [39]], ['RIDE', 51, [51]], ['COWBELL', 56, [56]], ['CRASH', 49, [49]],
  ['SAMPLE 1', 52, [52, 53]], ['SAMPLE 2', 55, [55, 57]], ['SAMPLE 3', 59, [59, 60]], ['SAMPLE 4', 62, [62, 64]],
];
export const soundName = (s) => SOUNDS[s]?.[0] ?? '?';
export const noteOf = (s) => SOUNDS[s][1];
const BY_NOTE = new Map(SOUNDS.flatMap(([, , list], s) => list.map((n) => [n, s])));
export const soundOf = (note) => BY_NOTE.get(note) ?? -1;
/** The rows of the drum grid, in the panel's groups. */
export const ROWS = [3, 5, 4, 7, 6, 0, 1, 2, 8, 9, 10, 11, 12, 13, 14, 15];
const VEL = [0, 64, 48, 112]; // what the unit sends for normal, MUTE, ACCENT
export const levelOf = (vel) => (vel > 96 ? 3 : vel > 48 ? 1 : 2);
export const STEP_NAMES = M.DEN.map((n) => `1/${n}`);

// ---------------------------------------------------------------- settings: RAM 2000-2003
const F = (key, label, offset, shift, bits, help, more) => ({ key, label, group: more.group ?? 'MIDI', offset, shift, bits, help, ...more });
export const SETUP_PARAMS = [
  F('channel', 'Channel', 0, 0, 4, 'MIDI CH: the channel it sends and receives on', { options: Array.from({ length: 16 }, (_, i) => [i, `CH ${pp2(i + 1)}`]), control: 'list' }),
  F('notes', 'Notes', 0, 7, 1, 'MIDI CH, NOTE: DIS neither sends nor takes notes, so the editor cannot play its sounds', { options: [[0, 'ENA'], [1, 'DIS']] }),
  F('mode', 'Mode', 0, 6, 1, 'What START/STOP plays: the PATTERN or the SONG key', { group: 'Play', options: [[1, 'PLAY PTN'], [0, 'PLAY SONG']] }),
  { key: 'pattern', label: 'Pattern', group: 'Play', offset: 2, help: 'The pattern selected', options: Array.from({ length: M.PATTERNS }, (_, i) => [i, `PTN ${pp2(i)}`]), control: 'list' },
  { key: 'song', label: 'Song', group: 'Play', offset: 1, help: 'The song selected', options: Array.from({ length: M.SONGS }, (_, i) => [i, `SONG ${pp2(i + 1)}`]), control: 'list' },
  { key: 'tempo', label: 'Tempo', group: 'Play', offset: 3, min: 40, max: 250, control: 'number', help: 'TEMPO: one for all patterns and songs' },
];
const FIELDS = [[0, 0x0f], [0, 0x80], [0, 0x40], [2, 0xff], [1, 0xff], [3, 0xff]]; // as SETUP_PARAMS

// ---------------------------------------------------------------- the editor's copy of the memory, a state per open device
const same = (a, b) => (a?.length ?? 0) === (b?.length ?? 0) && (!a || a.every((x, i) => x === b[i]));
const states = new WeakMap();
export function stateOf(x) {
  const key = x.loadedKeys ?? x.loaded ?? x;
  if (!states.has(key)) states.set(key, { copy: null, at: 0, before: null, samplesBefore: null, patterns: new Map(), songs: new Map(), tempo: null, ch: null, setupNow: null });
  return states.get(key);
}
export const patternAt = (st, i) => (st.patterns.has(i) ? st.patterns.get(i) : st.copy?.patterns[i] ?? null);
export const songAt = (st, i) => (st.songs.has(i) ? st.songs.get(i) : st.copy?.songs[i] ?? null);
export const setupNow = (st) => st.setupNow?.() ?? st.copy?.head ?? null;
export const tempoOf = (st) => st.tempo ?? setupNow(st)?.[3] ?? 120;
const setupEdited = (st, d) => !!st.copy && !!d && !same(d, st.copy.head.slice(0, 4));
/** The memory with every change on top; of the settings only those changed here. */
export function merged(st, setup, base) {
  const patterns = [...base.patterns], songs = [...base.songs], head = Uint8Array.from(base.head);
  for (const [i, b] of st.patterns) patterns[i] = b;
  for (const [i, b] of st.songs) songs[i] = b;
  if (setupEdited(st, setup)) for (const [o, mask] of FIELDS) if ((setup[o] & mask) !== (st.copy.head[o] & mask)) head[o] = (head[o] & ~mask) | (setup[o] & mask);
  return { head, patterns, songs };
}
const meaning = (what, b) => JSON.stringify(what === 'patterns' ? M.decodePattern(b) : M.decodeSong(b));
/** Keep an edit (null: deleted); one that says the same as the copy is no edit. */
export function keep(st, what, i, bytes) {
  const base = st.copy?.[what][i] ?? null;
  if (base ? !!bytes && (same(base, bytes) || meaning(what, base) === meaning(what, bytes)) : !bytes) st[what].delete(i); else st[what].set(i, bytes);
}
const some = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
export const patternWord = (b) => { if (!b) return '--'; const p = M.decodePattern(b); return `${some(p.bars, 'bar')} ${p.beats}/${M.DEN[p.unit]}, ${p.hits.length ? some(p.hits.length, 'hit') : 'silent'}`; };
export const songWord = (b) => { if (!b) return '--'; const s = M.decodeSong(b); return `${some(s.steps.length, 'step')}${s.chain >= 0 ? `, then song ${pp2(s.chain + 1)}` : ''}`; };
const settingText = (p, d) => { const v = p.bits ? (d[p.offset] >> p.shift) & ((1 << p.bits) - 1) : d[p.offset]; return p.options ? p.options.find(([x]) => x === v)?.[1] ?? '?' : String(v); };
const setupFacts = (a, b) => SETUP_PARAMS.filter((p) => settingText(p, a) !== settingText(p, b)).map((p) => `${p.label} ${settingText(p, a)}`);
export function pendingItems(st, setup, undoSetup) {
  const items = [], order = (m) => [...m].sort((a, c) => a[0] - c[0]);
  for (const [i, b] of order(st.patterns)) items.push({ key: `pat:${i}`, label: `Pattern ${pp2(i)}`, detail: b ? patternWord(b) : 'deleted', undo: () => st.patterns.delete(i) });
  for (const [i, b] of order(st.songs)) items.push({ key: `song:${i}`, label: `Song ${pp2(i + 1)}`, detail: b ? songWord(b) : 'deleted', undo: () => st.songs.delete(i) });
  if (setupEdited(st, setup)) items.push({ key: 'setup', label: 'Setup', detail: setupFacts(setup, st.copy.head).join(', '), undo: undoSetup });
  return items;
}
export const clearEdits = (st) => { st.patterns.clear(); st.songs.clear(); };
/** What two memories differ in, as texts. */
export function differences(a, b) {
  const out = [];
  a.patterns.forEach((x, i) => { if (!same(x, b.patterns[i])) out.push(`pattern ${pp2(i)}`); });
  a.songs.forEach((x, i) => { if (!same(x, b.songs[i])) out.push(`song ${pp2(i + 1)}`); });
  return [...out, ...setupFacts(b.head, a.head).map((t) => `setup: ${t}`)];
}

// ---------------------------------------------------------------- the pattern page's model: 24 ticks a quarter note
export const TICKS = 24;
const barTicks = (beats, unit) => (beats * M.WHOLE) / M.DEN[unit];
/** The unit's nearest time signature (a MIDI file may bring another): [beats, unit index]. */
export function sigFor([n, d] = [4, 4]) {
  const unit = M.BEAT_UNITS.find((u) => M.DEN[u] === d);
  return [Math.max(1, Math.min(99, n)), unit ?? 1];
}
export function patternModel(b, st) {
  const p = b ? M.decodePattern(b) : { comp: 5, swing: 0, unit: 1, beats: 4, bars: 1, hits: [] };
  return { name: '', ppq: TICKS, length: p.bars * barTicks(p.beats, p.unit), timeSig: [p.beats, M.DEN[p.unit]], tempo: tempoOf(st), swing: 0.5,
    parts: [{ key: 'M', label: 'Sounds', kind: 'drum', channel: 0, kit: 'M', vel: 64, mute: false }],
    events: p.hits.map((h) => ({ part: 'M', tick: M.stepTick(p.comp, p.swing, h.step), note: noteOf(h.sound), vel: VEL[h.level], gate: 3 })),
    // kept for the way back: the step, the swing, and whether the unit holds it as a silent pattern
    comp: p.comp, swingAt: p.swing, silent: !!b && !p.hits.length };
}
/**
 * Hits by tick in the unit's form. The pattern's own step stays while every hit sits on it, else the coarsest one they
 * all fit. -> { bytes, moved: hits put on the nearest step, dropped: hits whose partner of the pair stays, swingLost }
 */
export function fitPattern({ comp = 5, swing = 0, unit, beats, bars, hits }) {
  const swung = comp === M.SWING_COMP && swing > 0, back = (t) => (swung && t % 24 === 12 + swing ? t - swing : t);
  const list = hits.map((h) => ({ ...h, tick: back(h.tick) })), step = (c) => M.WHOLE / M.DEN[c];
  const good = M.DEN.map((_, c) => c).filter((c) => M.compFits(c, beats, unit)), fits = (c) => good.includes(c) && list.every((h) => h.tick % step(c) === 0);
  const finer = list.length ? good : [...good].sort((a, c) => (a < 5) - (c < 5) || Math.abs(a - 5) - Math.abs(c - 5)); // no hits: near 1/16
  const use = fits(comp) ? comp : finer.find(fits) ?? good.at(-1), n = M.barSteps(use, beats, unit) * bars, at = new Map();
  let moved = 0, dropped = 0;
  for (const h of list) {
    const s = Math.min(n - 1, Math.round(h.tick / step(use))), key = `${s}.${h.sound >> 1}`;
    if (s * step(use) !== h.tick) moved++;
    if (at.has(key) && at.get(key).sound !== h.sound) dropped++;
    at.set(key, { step: s, sound: h.sound, level: h.level });
  }
  return { bytes: M.encodePattern({ comp: use, swing, unit, beats, bars, hits: [...at.values()] }), moved, dropped, swingLost: swung && use !== comp };
}
/** The page's pattern -> as fitPattern, plus foreign (notes no sound takes); bytes null when it holds nothing. */
export function patternBytes(p) {
  const [beats, unit] = sigFor(p.timeSig), notes = p.events.filter((e) => e.note !== undefined && e.tick < p.length);
  const hits = notes.map((e) => ({ tick: Math.round(e.tick), sound: soundOf(e.note), level: levelOf(e.vel ?? 64) })).filter((h) => h.sound >= 0);
  const bars = Math.max(1, Math.min(99, Math.ceil(p.length / barTicks(beats, unit)))), foreign = notes.length - hits.length;
  if (!hits.length && !p.silent) return { bytes: null, moved: 0, dropped: 0, foreign };
  return { ...fitPattern({ comp: p.comp, swing: p.swingAt, unit, beats, bars, hits }), foreign };
}
/** A stored pattern with another time signature, bar count, step or swing; the hits stay at their time. -> as fitPattern, plus lost */
export function reshape(b, change) {
  const p = M.decodePattern(b), q = { ...p, ...change }, hits = p.hits.map((h) => ({ tick: M.stepTick(p.comp, 0, h.step), sound: h.sound, level: h.level }));
  const old = p.bars * barTicks(p.beats, p.unit), bar = barTicks(q.beats, q.unit);
  if (change.bars === undefined) q.bars = Math.max(1, Math.min(99, Math.ceil(old / bar)));
  const inside = hits.filter((h) => h.tick < q.bars * bar);
  return { ...fitPattern({ ...q, hits: inside }), lost: hits.length - inside.length };
}
/** The steps (COMP) a stored pattern can have without moving a hit. */
export function stepChoices(b) {
  const p = M.decodePattern(b), ticks = p.hits.map((h) => M.stepTick(p.comp, 0, h.step));
  return M.DEN.map((n, c) => [c, `1/${n}`]).filter(([c]) => M.compFits(c, p.beats, p.unit) && ticks.every((t) => t % (M.WHOLE / M.DEN[c]) === 0));
}
export const lengthsOf = (p) => {
  const [beats, unit] = sigFor(p.timeSig), bar = barTicks(beats, unit), at = Math.max(1, Math.ceil(p.length / bar));
  return [...new Set([1, 2, 3, 4, 5, 6, 7, 8, 12, 16, 24, 32, at])].filter((n) => n <= 99).sort((a, b) => a - b).map((n) => [n * bar, some(n, 'bar')]);
};

// ---------------------------------------------------------------- the song page's model; loop: 0 stops, else the chained song's number
export const CHAIN = [[0, 'no CHAIN'], ...Array.from({ length: M.SONGS }, (_, i) => [i + 1, `CHAIN to song ${pp2(i + 1)}`])];
export const songModel = (b) => { const s = b ? M.decodeSong(b) : { chain: -1, steps: [] }; return { name: '', loop: s.chain + 1, steps: s.steps.map((pattern) => ({ pattern })) }; };
export const songBytes = (song) => (song.steps.length ? M.encodeSong({ chain: (song.loop ?? 0) - 1, steps: song.steps.map((s) => s.pattern ?? 0) }) : null);
/** The first step the unit would stop at, as a text; null when it plays through. */
export function songFault(steps, at) {
  const i = steps.findIndex((p) => !at(p));
  return i < 0 ? null : `stops at step ${pp2(i + 1)}: pattern ${pp2(steps[i])} is empty`;
}

// ---------------------------------------------------------------- samples
export const LINKS = [[0, 'four samples'], [0x80, '1+2, 3, 4'], [0x40, '1, 2, 3+4'], [0xc0, '1+2, 3+4'], [0x20, '1+2+3+4']];
export const sampleBytes = (d, i) => d.slice(i * M.SAMPLE_BYTES, (i + 1) * M.SAMPLE_BYTES - (i === 3 ? 4 : 0));
export const peakOf = (b) => b.reduce((m, v) => Math.max(m, Math.abs(v > 127 ? v - 256 : v)), 0);
