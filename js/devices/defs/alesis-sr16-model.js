// The Alesis SR-16's values and texts (OS v1.04) and the editor's copy of its memory: the settings, the drum sets, the
// changes not sent yet, the pattern and song models of the groove pages. No DOM. alesis-sr16.js is the definition,
// alesis-sr16-memory.js the memory's bytes.
import { fromBase64, toBase64 } from '../../core/mainlib/format.js';
import * as M from './alesis-sr16-memory.js';
import { findBytes, firmwarePresets, unpackDiffs } from './firmware-presets.js';
import { SOUNDS, PRESET_KITS, PRESET_PATTERNS, RESET_HEAD } from './alesis-sr16-data.js';

export const HDR = [0xf0, 0x00, 0x00, 0x0e, 0x05];
export const SET_SIZE = 36;
export const SETS = 50;
export const PADS = [['Kick', 36], ['Snare', 38], ['Closed Hat', 42], ['Open Hat', 46], ['Claps', 39], ['Perc 2', 67], ['Tom 1', 48], ['Tom 2', 45], ['Tom 3', 41], ['Ride', 51], ['Crash', 49], ['Perc 1', 65]];
export const DEFAULT_NOTES = PADS.map(([, n]) => n);
export const pp2 = (n) => String(n).padStart(2, '0');
export const pp3 = (n) => String(n).padStart(3, '0');
export const soundText = (n) => `${pp3(n + 1)} ${SOUNDS[n] ?? '?'}`;
/** Panning, from left (6) to right (0): the display moves an arrow through six places. */
export const PAN = [[6, '<<<'], [5, '<<'], [4, '<'], [3, '<>'], [2, '>'], [1, '>>'], [0, '>>>']];
export const ASSIGN = ['MULTI', 'SINGLE', 'GROUP1', 'GROUP2'];
export const OUTPUTS = ['MAIN', 'AUX'];
/** A pattern's (or the panel's) drum set: 0-49 user, bit 6: preset. */
export const setText = (k) => `${k & 0x40 ? 'Preset' : 'User'} ${pp2(k & 0x3f)}`;
export const setValues = () => [...Array.from({ length: SETS }, (_, i) => i), ...Array.from({ length: SETS }, (_, i) => 0x40 | i)];
export const patternLabel = (i) => `${pp2(i >> 1)}${i & 1 ? 'B' : 'A'}`;

// ---------------------------------------------------------------- messages
export const msg = {
  memory: () => [...HDR, 0x07, 0xf7],
  currentSet: () => [...HDR, 0x0a, 0xf7],
  set: (d) => [...HDR, 0x08, ...Array.from(cleanSet(d), (v) => [v & 0x7f, v >> 7]).flat(), 0xf7],
};
export const isSet = (r) => M.isUnit(r) && r[5] === 0x08 && r.length === 79;
export const setOf = (r) => cleanSet(Uint8Array.from({ length: SET_SIZE }, (_, i) => r[6 + 2 * i] | ((r[7 + 2 * i] & 1) << 7)));
/** A drum set whose values the unit has texts for. */
export function cleanSet(d) {
  const x = Uint8Array.from(d);
  for (let p = 0; p < 12; p++) {
    if (x[3 * p] >= SOUNDS.length) x[3 * p] = 0;
    x[3 * p + 1] = (x[3 * p + 1] & 0x80) | Math.min(99, x[3 * p + 1] & 0x7f);
    if (x[3 * p + 2] >> 5 > 6) x[3 * p + 2] = (x[3 * p + 2] & 0x1f) | 0xc0;
  }
  return x;
}

// ---------------------------------------------------------------- the presets: the unit never sends its preset patterns
const KIT_BYTES = SETS * SET_SIZE;
const shipped = () => Uint8Array.from([...unpackDiffs(PRESET_KITS.diffs, SETS, fromBase64(PRESET_KITS.base)), ...fromBase64(PRESET_PATTERNS)]);
/** The preset sets, then the preset patterns 00 A ... 49 B, out of the program EPROM: found by the first two sets, and the table of the patterns' addresses. */
function presetsIn(image) {
  const kits = findBytes(image, shipped().subarray(0, 2 * SET_SIZE)), first = shipped().subarray(KIT_BYTES, KIT_BYTES + 14), p0 = findBytes(image, first);
  if (kits < 0 || p0 < 0) return null;
  const p1 = p0 + first[0] + (first[1] << 8), table = findBytes(image, Uint8Array.from([(p0 >> 8) & 255, p0 & 255, (p1 >> 8) & 255, p1 & 255]));
  if (table < 0) return null;
  const out = [...image.subarray(kits, kits + KIT_BYTES)];
  for (let i = 0; i < 100; i++) {
    const p = (p0 & ~0xffff) + (image[table + 2 * i] << 8) + image[table + 2 * i + 1], n = image[p] + (image[p + 1] << 8);
    if (!(n >= 16) || p + n > image.length || image[p + n - 1] !== 0xff) return null;
    for (let k = 0; k < n; k++) out.push(image[p + k]);
  }
  return Uint8Array.from(out);
}
/** All 100 patterns are there, each with its end. */
function complete(t) { let p = KIT_BYTES, n = 0; while (p + 16 <= t.length && n < 100) { const size = t[p] | (t[p + 1] << 8); if (size < 16 || t[p + size - 1] !== 0xff) return false; p += size; n++; } return n === 100 && p === t.length; }
export const firmware = firmwarePresets({
  id: 'alesis-sr16', unit: 'SR-16', what: 'preset drum sets and patterns', file: 'its program EPROM (v1.04, 64 KB)', shipped, find: presetsIn, complete,
});
export const presetSet = (i) => firmware.tables().slice(i * SET_SIZE, (i + 1) * SET_SIZE);
let patternsOf = null, patternList = [];
export function presetPattern(i) {
  const t = firmware.tables();
  if (t !== patternsOf) {
    patternsOf = t; patternList = [];
    for (let p = KIT_BYTES; p < t.length;) { const n = t[p] | (t[p + 1] << 8); patternList.push(t.slice(p, p + n)); p += n; }
  }
  return patternList[i].slice();
}
// each pad's kind of sound: first, last, the usual one
export const KIND = [[0, 48, 12], [49, 107, 55], [108, 126, 109], [108, 126, 120], [191, 232, 221], [191, 232, 202], [139, 190, 149], [139, 190, 150], [139, 190, 151], [127, 132, 127], [133, 138, 133], [191, 232, 199]];
/** A drum set of our own: a usual sound on each pad (n: the n-th next one of its kind), in the middle, the hi-hats one group. */
export const plainSet = (n = 0) => Uint8Array.from(KIND.flatMap(([lo, hi, usual], p) => [lo + (usual - lo + n) % (hi - lo + 1), 90, 3 << 5 | (p === 2 || p === 3 ? 2 : 0) << 3 | 4]));

// ---------------------------------------------------------------- the settings, at their addresses
const HEAD0 = fromBase64(RESET_HEAD);
const at = (a) => a - M.BASE;
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteText = (n) => `${NOTE_NAMES[n % 12]}${Math.floor(n / 12) - 2}`;
export const QUANTIZE = [['1/4', 96], ['1/4T', 64], ['1/8', 48], ['1/8T', 32], ['1/16', 24], ['1/16T', 16], ['1/32', 12], ['1/32T', 8], ['OFF', 1]];
const SWING_TICKS = [[0, 8, 16, 24], [0, 5, 10, 15], [0, 4, 8, 12], [0, 3, 5, 8], [0, 2, 4, 6], [0, 2, 3, 4], [0, 1, 2, 3], [0, 0, 1, 2], [0, 0, 0, 0]];
const CLICK = [['OFF', 1], ['1/4', 96], ['1/4T', 64], ['1/8', 48], ['1/8T', 32], ['1/16', 24], ['1/16T', 16]];
const texts = (list) => list.map((t, i) => [i, Array.isArray(t) ? t[0] : t]);
const onOff = texts(['OFF', 'ON']);
/** [address, key, label, group, options | [min, max], help] in the order of the unit's pages. */
export const SETTINGS = [
  [0x82c8, 'channel', 'MIDI CH', 'MIDI', [[0, 'OMNI'], ...Array.from({ length: 16 }, (_, i) => [i + 1, pp2(i + 1)])], 'OMNI: it takes every channel'],
  [0x82c9, 'drumIn', 'DRUM IN', 'MIDI', texts(['OFF', 'ON V1', 'ON V2']), 'Incoming notes play the pads. V1: the velocity as it comes; V2: through a softer curve'],
  [0x82ca, 'drumOut', 'DRUM OUT', 'MIDI', onOff, 'Send a note for each pad and pattern hit'],
  [0x82de, 'clockIn', 'CLOCK IN', 'MIDI', onOff, 'Follow incoming MIDI clock, Start, Stop and Continue'],
  [0x82df, 'clockOut', 'CLOCKOUT', 'MIDI', onOff, 'Send MIDI clock, Start, Stop and Continue'],
  [0x82dc, 'thru', 'MIDITHRU', 'MIDI', onOff, 'Pass what comes in on to MIDI Out'],
  [0x82dd, 'pchg', 'PRG CHNG', 'MIDI', onOff, 'Program changes select a drum set: 0-49 user, 50-99 preset'],
  [0x82e7, 'noteMap', 'NOTE MAP', 'MIDI', texts(['NORMAL', 'D00-09', 'D10-19', 'D20-29', 'D30-39', 'D40-49']), 'NORMAL: the pad notes below play the current drum set. D00-09 ...: notes 0-119 play ten user sets, twelve notes each'],
  ...PADS.map(([name], i) => [0x82cb + i, `note${i}`, name, 'Pad notes', Array.from({ length: 128 }, (_, n) => [n, `${noteText(n)} (${n})`]), `The MIDI note of the ${name} pad, in and out`]),
  [0x84da, 'quantize', 'QUANTIZE', 'Recording', texts(QUANTIZE), 'Recorded hits move to this grid'],
  [0x84e8, 'swing', 'SWING', 'Recording', texts(['50%', '54%', '58%', '62%']), 'How late every second grid step comes'],
  [0x82e1, 'click', 'CLICK', 'Recording', texts(CLICK), 'The metronome while recording'],
  [0x8325, 'clickVol', 'CLICK VOL', 'Recording', [0, 99], '00-99'],
  [0x82e4, 'velocity', 'VELOCITY', 'Playing', texts(['SOFT', 'MEDIUM', 'LOUD', ...Array.from({ length: 8 }, (_, i) => `FIXED${i + 1}`)]), 'How the pads answer to your touch, or one of eight fixed loudnesses'],
  [0x82e3, 'setMode', 'SET MODE', 'Playing', texts(['PATT', 'MANUAL']), 'PATT: each pattern brings its own drum set. MANUAL: the set selected on the panel stays'],
  [0x84d8, 'tempo', 'TEMPO', 'Playing', [20, 255], 'The tempo in pattern mode; a song has its own'],
];
export const SETUP_SIZE = SETTINGS.length;
const ADDR = SETTINGS.map(([a]) => a);
const SET_AT = Object.fromEntries(SETTINGS.map(([, key], i) => [key, i]));
export const settingIndex = (key) => SET_AT[key];
export const setupOf = (head) => Uint8Array.from(ADDR, (a) => head[at(a)]);
export const initSetup = () => setupOf(HEAD0);
/** The settings put into a head (the unit's own derived ticks with them). */
export function setupInto(head, s) {
  ADDR.forEach((a, i) => { const c = SETTINGS[i][4]; const [lo, hi] = Array.isArray(c[0]) ? [0, c.length - 1] : c; head[at(a)] = Math.max(lo, Math.min(hi, s[i])); });
  const q = head[at(0x84da)];
  head[at(0x84d9)] = QUANTIZE[q][1];
  head[at(0x84d5)] = SWING_TICKS[q][head[at(0x84e8)]];
  head[at(0x84d6)] = CLICK[head[at(0x82e1)]][1];
  return head;
}
const SETS_AT = at(0x86f8);
export const userSet = (head, i) => head.slice(SETS_AT + SET_SIZE * i, SETS_AT + SET_SIZE * (i + 1));

// ---------------------------------------------------------------- the editor's copy of the memory, a state per open device
const same = (a, b) => (a?.length ?? 0) === (b?.length ?? 0) && (!a || a.every((x, i) => x === b[i]));
export const emptyMemory = () => ({ head: Uint8Array.from(HEAD0), patterns: Array(100).fill(null), songs: Array(100).fill(null) });
const states = new WeakMap();
/** The state of an open device: g, or its ctx. */
export function stateOf(x) {
  const key = x.loadedKeys ?? x.loaded ?? x;
  if (!states.has(key)) states.set(key, { copy: null, at: 0, before: null, patterns: new Map(), songs: new Map(), sets: new Map(), playing: false, previewing: false });
  return states.get(key);
}
const setupEdited = (st, setup) => !!st.copy && setup?.length === SETUP_SIZE && !same(setup, setupOf(st.copy.head));
/** The memory with every change on top (setup: the Setup page's data). */
export function merged(st, setup = null, base = st.copy ?? emptyMemory()) {
  const head = Uint8Array.from(base.head), patterns = [...base.patterns], songs = [...base.songs];
  for (const [i, b] of st.patterns) patterns[i] = b;
  for (const [i, b] of st.songs) songs[i] = b;
  for (const [i, b] of st.sets) head.set(b, SETS_AT + SET_SIZE * i);
  if (setupEdited(st, setup)) {
    // only the settings changed here: one changed on the panel since the copy was read stays
    const was = setupOf(st.copy.head), now = setupOf(head);
    setup.forEach((v, i) => { if (v !== was[i]) now[i] = v; });
    setupInto(head, now);
  }
  return { head, patterns, songs };
}
export const patternAt = (st, i) => (st.patterns.has(i) ? st.patterns.get(i) : st.copy?.patterns[i] ?? null);
export const songAt = (st, i) => (st.songs.has(i) ? st.songs.get(i) : st.copy?.songs[i] ?? null);
export const setAt = (st, k) => (k & 0x40 ? presetSet(k & 0x3f) : st.sets.get(k) ?? userSet((st.copy ?? emptyMemory()).head, k));
/** Keep an edit (null: cleared); one equal to the copy is no edit. */
export function keep(st, kind, i, bytes) {
  const base = kind === 'sets' ? userSet((st.copy ?? emptyMemory()).head, i) : st.copy?.[kind][i] ?? null;
  if (base ? same(base, bytes) && !!bytes : !bytes) st[kind].delete(i); else st[kind].set(i, bytes);
}
export function pendingItems(st, setup, undoSetup) {
  const word = (b) => (b ? '' : 'cleared');
  const items = [];
  for (const [i, b] of [...st.patterns].sort((a, c) => a[0] - c[0])) items.push({ key: `pat:${i}`, label: `Pattern ${patternLabel(i)}`, detail: word(b) || M.decodePattern(b).name.trim(), undo: () => st.patterns.delete(i) });
  for (const [i, b] of [...st.songs].sort((a, c) => a[0] - c[0])) items.push({ key: `song:${i}`, label: `Song ${pp2(i)}`, detail: word(b) || M.decodeSong(b).name.trim(), undo: () => st.songs.delete(i) });
  for (const [i] of [...st.sets].sort((a, c) => a[0] - c[0])) items.push({ key: `set:${i}`, label: `User drum set ${pp2(i)}`, detail: '', undo: () => st.sets.delete(i) });
  if (setupEdited(st, setup)) { const was = setupOf(st.copy.head); items.push({ key: 'setup', label: 'Setup', detail: SETTINGS.filter((_, i) => setup[i] !== was[i]).map((x) => x[2]).slice(0, 4).join(', '), undo: undoSetup }); }
  return items;
}
export const clearEdits = (st) => { st.patterns.clear(); st.songs.clear(); st.sets.clear(); };
/** What two memories differ in, as texts (patterns, songs, user sets, settings). */
export function differences(a, b) {
  const out = [];
  for (let i = 0; i < 100; i++) if (!same(a.patterns[i], b.patterns[i])) out.push(`pattern ${patternLabel(i)}`);
  for (let i = 0; i < 100; i++) if (!same(a.songs[i], b.songs[i])) out.push(`song ${pp2(i)}`);
  for (let i = 0; i < SETS; i++) if (!same(userSet(a.head, i), userSet(b.head, i))) out.push(`user drum set ${pp2(i)}`);
  const x = setupOf(a.head), y = setupOf(b.head);
  SETTINGS.forEach((s, i) => { if (x[i] !== y[i]) out.push(s[2]); });
  return out;
}

// ---------------------------------------------------------------- the groove pages' models
/** The notes the pads answer to: the unit's own; two pads on one note: the second by its default or the next free one. */
export function padNotes(st) {
  const own = st.copy ? Array.from(st.copy.head.slice(at(0x82cb), at(0x82d7))) : DEFAULT_NOTES;
  const used = new Set();
  return own.map((n, i) => {
    let v = n;
    if (used.has(v)) v = !used.has(DEFAULT_NOTES[i]) && !own.includes(DEFAULT_NOTES[i]) ? DEFAULT_NOTES[i] : Array.from({ length: 128 }, (_, k) => k).find((k) => !used.has(k) && !own.includes(k));
    used.add(v);
    return v;
  });
}
export const channelOf = (st) => Math.max(0, (st.copy ? st.copy.head[at(0x82c8)] : 0) - 1);
const VEL = (v) => v * 16 + 15; // as the unit plays its eight loudnesses
const tempoOf = (st) => st.tempo ?? st.copy?.head[at(0x84d8)] ?? 120;
const EMPTY_PATTERN = { name: 'NO NAME', beats: 8, kit: 0x40, main: [], fill: [] };

export function patternModel(bytes, st) {
  const p = bytes ? M.decodePattern(bytes) : EMPTY_PATTERN;
  const notes = padNotes(st), channel = channelOf(st);
  const events = [['M', p.main], ['F', p.fill]].flatMap(([part, hits]) => hits.filter((h) => h.pad < 12).map((h) => ({ part, tick: h.tick, note: notes[h.pad], vel: VEL(h.vel), gate: 12 })));
  const part = (key, label, mute) => ({ key, label, kind: 'drum', channel, kit: String(p.kit), mute });
  return { name: p.name.trimEnd(), ppq: M.TICKS, length: p.beats * M.TICKS, timeSig: [4, 4], tempo: tempoOf(st), swing: 0.5, drumSet: p.kit, setBytes: toBase64(setAt(st, p.kit)), parts: [part('M', 'Main', false), part('F', 'Fill', true)], events: events.sort((a, b) => a.tick - b.tick) };
}
/** -> bytes, or null for an empty pattern nobody has touched. */
export function patternBytes(p, st) {
  const notes = padNotes(st);
  const hits = (part) => p.events.filter((e) => e.part === part && e.note !== undefined && notes.includes(e.note)).map((e) => ({ tick: e.tick, pad: notes.indexOf(e.note), vel: Math.max(0, Math.min(7, e.vel >> 4)) }));
  const d = { name: p.name ?? '', beats: Math.max(1, Math.min(M.MAX_BEATS, Math.ceil(p.length / M.TICKS))), kit: p.drumSet ?? 0x40, main: hits('M'), fill: hits('F') };
  if (!d.main.length && !d.fill.length && d.name.trim() === EMPTY_PATTERN.name && d.beats === EMPTY_PATTERN.beats && d.kit === EMPTY_PATTERN.kit) return null;
  return M.encodePattern(d);
}

// a step's pattern as one number: 0-99 user, 100-199 preset (00A, 00B, 01A ...)
const refOf = (x) => (x.preset ? 100 : 0) + 2 * x.number + (x.b ? 1 : 0);
/** The first tick a step's fill plays (the memory holds the tick before it, so it is 1 at least), or null. */
const fillStart = (x) => (x.fill > 0 ? Math.max(1, (x.fill - 1) * M.TICKS + (x.tick ?? 0)) : null);
export function songModel(bytes, i = 0) {
  const s = bytes ? M.decodeSong(bytes) : { name: 'NO NAME', tempo: 120, steps: [] };
  return { name: s.name.trimEnd(), loop: 0, tempo: s.tempo, index: i,
    steps: s.steps.map((x) => ({ pattern: refOf(x), fill: x.fill == null ? 0 : Math.floor((x.fill + 1) / M.TICKS) + 1, tick: x.fill == null ? 0 : (x.fill + 1) % M.TICKS })) };
}
export function songBytes(s) {
  const steps = s.steps.map((x) => { const n = x.pattern % 100; return { preset: x.pattern >= 100 ? 1 : 0, number: n >> 1, b: n & 1, fill: fillStart(x) == null ? null : fillStart(x) - 1 }; });
  if (!steps.length && s.name.trim() === 'NO NAME') return null;
  return M.encodeSong({ name: s.name, tempo: Math.max(20, s.tempo ?? 120), steps });
}
export const refBytes = (st, v) => (v >= 100 ? presetPattern(v - 100) : patternAt(st, v));
/**
 * The pattern as a song step plays it: the main part, from the step's fill start its fill. After a fill (prev: the step
 * before, { step, pattern }) the first tick comes from that fill's first tick: the crash of the presets' fills.
 */
export function stepPattern(step, p, prev = null) {
  if (!p) return p;
  const from = fillStart(step) ?? Infinity;
  const after = prev?.pattern && fillStart(prev.step) != null ? prev.pattern.events.filter((e) => e.part === 'F' && e.tick === 0) : null;
  const events = p.events.filter((e) => (after && e.tick === 0 ? false : e.part === 'F' ? e.tick >= from : e.tick < from));
  return { ...p, events: [...(after ?? []), ...events].map((e) => ({ ...e, part: 'M' })), parts: p.parts.map((x) => ({ ...x, mute: x.key === 'F' })) };
}
export const patternName = (b) => (b ? M.decodePattern(b).name.trim() || '(no name)' : 'empty');
export const songName = (b) => (b ? M.decodeSong(b).name.trim() || '(no name)' : 'empty');
