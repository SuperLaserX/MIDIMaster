// The Alesis HR-16's and HR-16:B's values and texts and the editor's copy of the memory: the settings, the changes not
// sent yet, the pattern and song models of the groove pages. No DOM. alesis-hr16-common.js builds the definitions,
// alesis-hr16-memory.js the memory's bytes.
import { fromBase64, toBase64 } from '../../core/mainlib/format.js';
import * as M from './alesis-hr16-memory.js';
import { VOICES, NEW_SET, RESET_HEAD } from './alesis-hr16-data.js';

/** The two models: k.key is 'hr16' or 'hr16b'. */
const kind = (key, id, name) => ({ key, id, name, b: key === 'hr16b', voices: VOICES[key], newSet: fromBase64(NEW_SET[key]), head: fromBase64(RESET_HEAD[key]) });
export const KINDS = { hr16: kind('hr16', 'alesis-hr16', 'HR-16'), hr16b: kind('hr16b', 'alesis-hr16b', 'HR-16:B') };

export const pp2 = (n) => String(n).padStart(2, '0');
export const pp3 = (n) => String(n).padStart(3, '0');
/** The pads as the display names them, with their notes after a reset. */
export const PADS = [['Kick', 35], ['Snare', 38], ['Cls Hat', 42], ['Mid Hat', 44], ['Opn Hat', 46], ['Claps', 39], ['Perc 3', 67], ['Perc 4', 68],
  ['Tom 1', 48], ['Tom 2', 45], ['Tom 3', 41], ['Tom 4', 63], ['Ride', 51], ['Crash', 49], ['Perc 1', 65], ['Perc 2', 62]];
export const DEFAULT_NOTES = PADS.map(([, n]) => n);
export const VOICE_COUNT = 49;
export const voiceText = (k, n) => `${pp2(n + 1)} ${k.voices[n] ?? '?'}`;
/** Panning, from left (6) to right (0), as the display writes it. */
export const PAN = [[6, '<3'], [5, '<2'], [4, '<1'], [3, '<>'], [2, '1>'], [1, '2>'], [0, '3>']];
export const PITCH = Array.from({ length: 32 }, (_, i) => [i, i > 16 ? `+${i - 16}` : String(i - 16)]);
export const OUTPUTS = [[0, '1'], [1, '2']];

/** A drum set (16 x voice, output + volume, panning + pitch) with only values the unit has texts for. */
export function cleanSet(d) {
  const x = Uint8Array.from(d);
  for (let i = 0; i + 2 < x.length; i += 3) {
    if (x[i] >= VOICE_COUNT) x[i] = 0;
    x[i + 1] = (x[i + 1] & 0x80) | Math.min(99, x[i + 1] & 0x7f);
    if (x[i + 2] >> 5 > 6) x[i + 2] = (x[i + 2] & 0x1f) | 0xc0;
  }
  return x;
}
export const setTitle = (k, d) => `${k.voices[d[0]] ?? '?'} / ${k.voices[d[3]] ?? '?'}`;

// ---------------------------------------------------------------- messages (the HR-16 v1.x takes only the memory)
export const msg = {
  memory: () => [...M.HDR, 0x07, 0xf7],
  hello: () => [...M.HDR, 0x09, 0x00, 0xf7],
  select: (n) => [...M.HDR, 0x01, 0x00, n & 0x7f, 0xf7],
  set: (d) => [...M.HDR, 0x08, ...M.pack(cleanSet(d)), 0xf7],
};
export const isSet = (r) => M.isUnit(r) && r[5] === 0x08 && r.length === 62;
export const setOf = (r) => cleanSet(M.unpack(r.slice(6, -1)).slice(0, M.SET_SIZE));
export const isHello = (r) => M.isUnit(r) && r[5] === 0x09 && r[6] === 0x01;
/** The number of the pattern somebody chose on the unit's panel (it tells while SYSTEM EXCL is on), else null. */
export const chosenOf = (r) => (M.isUnit(r) && r[5] === 0x01 && r[6] === 0x00 && r.length === 9 ? r[7] : null);

// ---------------------------------------------------------------- the settings, at their addresses
const at = (a) => a - M.BASE;
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteText = (n) => `${NOTE_NAMES[n % 12]}${Math.floor(n / 12) - 2}`;
/** The grids of QUANTIZE RECORD and CLICK VALUE: text, ticks. */
export const QUANTIZE = [['1/4', 96], ['1/6', 64], ['1/8', 48], ['1/12', 32], ['1/16', 24], ['1/24', 16], ['1/32', 12], ['1/48', 8], ['1/64', 6], ['OFF', 1]];
const SWING_MAX = [0, 24, 16, 12, 8, 6, 4, 2, 1, 0];
/** SWING IN RECORD as the display writes it: ticks = percent. */
export function swingText(q, ticks) {
  const n = QUANTIZE[q][1], x = (n + ticks) * 1000 + n;
  // (the unit halves what does not fit 16 bits, and loses a bit)
  const ten = !SWING_MAX[q] ? 500 : x > 0xffff ? 2 * Math.floor((x >> 1) / (2 * n)) : Math.floor(x / (2 * n));
  return `${pp2(SWING_MAX[q] ? ticks : 0)}=${Math.floor(ten / 10)}.${ten % 10}%`;
}
const texts = (list) => list.map((t, i) => [i, Array.isArray(t) ? t[0] : t]);
const onOff = texts(['OFF', 'ON']);
const notes = Array.from({ length: 128 }, (_, n) => [n, `${pp3(n)} ${noteText(n)}`]);
const util = (n, t) => `${t} (MIDI/UTIL ${n})`;
/** [address, key, label, group, options | [min, max], help, [shift, bits]] in the order of the unit's MIDI/UTIL pages. */
export const SETTINGS = [
  [0x82c8, 'channel', 'Channel', 'MIDI', [[0, 'OMNI'], ...Array.from({ length: 16 }, (_, i) => [i + 1, pp2(i + 1)])], util(1, 'OMNI: it takes every channel')],
  [0x82c9, 'drumIn', 'Receive drum notes', 'MIDI', onOff, util(2, 'Incoming notes play the pads')],
  [0x82ca, 'drumOut', 'Transmit drum notes', 'MIDI', onOff, util(3, 'Send a note for each pad and pattern hit')],
  [0x82dc, 'echo', 'Echo MIDI in to out', 'MIDI', onOff, util(5, 'Pass what comes in on to MIDI Out')],
  [0x82dd, 'pchg', 'Program patt select', 'MIDI', onOff, util(6, 'Program changes 0-99 select a pattern (in song mode a song)')],
  [0x82de, 'clock', 'Clock source', 'MIDI', texts(['MIDI & INTERNAL', 'INTERNAL ONLY', 'TAPE SYNC IN']), util(7, 'What runs the sequencer. MIDI Start, Stop and clock from the editor need MIDI & INTERNAL')],
  [0x82df, 'clockOut', 'Clock out', 'MIDI', onOff, util(8, 'Send MIDI clock, Start, Stop and Continue')],
  [0x82e6, 'sysex', 'System excl', 'MIDI', onOff, util(15, 'With it off the editor can no longer read or send')],
  [0x82e0, 'autoStart', 'Auto start', 'Playing', onOff, util(9, 'Start by the clock source: tape sync, or MIDI Start with INTERNAL ONLY')],
  [0x82e3, 'manual', 'Manual voice/tune/mix', 'Playing', onOff, util(12, 'OFF: each pattern brings its own drum set. ON: the drum set stays when the pattern changes')],
  [0x82e4, 'dynamics', 'Pad dynamics', 'Playing', texts(['SOFT RESPONSE', 'MEDIUM RESPONSE', 'LOUD RESPONSE', ...Array.from({ length: 8 }, (_, i) => `FIXED VOLUME ${i + 1}`)]), util(13, 'How the pads answer to your touch, or one of eight fixed loudnesses')],
  [0x82e5, 'songLoop', 'Song loop', 'Playing', onOff, util(14, 'A song starts again at its end')],
  [0x84d8, 'tempo', 'Tempo', 'Playing', [20, 255], 'The tempo of the patterns, BPM (TEMPO)'],
  [0x85d5, 'songTempo', 'Song tempo %', 'Playing', [50, 200], 'The tempo changes of a song, in percent (TEMPO in song mode)'],
  [0x84da, 'quantize', 'Quantize', 'Recording', texts(QUANTIZE), 'Recorded hits move to this grid (QUANTIZE)'],
  [0x84d5, 'swing', 'Swing', 'Recording', [0, 24], 'How late every second grid step comes: ticks = percent (SWING). How far it goes depends on Quantize; none with 1/4 and OFF'],
  [0x82e1, 'click', 'Click value', 'Recording', texts(QUANTIZE), util(10, 'The metronome while recording')],
  [0x82e2, 'clickPlay', 'Click in play', 'Recording', onOff, util(11, 'The metronome while playing too')],
  [0x82cb, 'clickNote', 'Click note', 'Click', notes, util(4, 'The click\'s note, out')],
  [0x8300, 'clickVoice', 'Click voice', 'Click', null, 'VOICE'],
  [0x8301, 'clickVol', 'Click volume', 'Click', [0, 99], '00-99 (MIX)', [0, 7]],
  [0x8302, 'clickPan', 'Click pan', 'Click', PAN, 'MIX', [5, 3]],
  [0x8302, 'clickPitch', 'Click pitch', 'Click', PITCH, 'Semitones (TUNE)', [0, 5]],
  [0x8301, 'clickOut', 'Click output', 'Click', OUTPUTS, 'Outputs 1 or 2 (MIX)', [7, 1]],
  ...PADS.map(([name], i) => [0x82cc + i, `note${i}`, name, 'Pad notes', notes, util(4, `The MIDI note of the ${name.toUpperCase()} pad, in and out`)]),
];
export const SETUP_SIZE = SETTINGS.length;
const SET_AT = Object.fromEntries(SETTINGS.map(([, key], i) => [key, i]));
export const settingIndex = (key) => SET_AT[key];
export const optionsOf = (k, i) => (SETTINGS[i][1] === 'clickVoice' ? k.voices.map((_, n) => [n, voiceText(k, n)]) : SETTINGS[i][4]);
export const setupOf = (head) => Uint8Array.from(SETTINGS, ([a, , , , , , f]) => { const v = head[at(a)]; return f ? (v >> f[0]) & ((1 << f[1]) - 1) : v; });
/** The settings put into a head (the ticks the unit works out from them too). */
export function setupInto(head, s) {
  SETTINGS.forEach(([a, , , , c, , f], i) => {
    const vals = !c ? [0, VOICE_COUNT - 1] : Array.isArray(c[0]) ? [Math.min(...c.map((x) => x[0])), Math.max(...c.map((x) => x[0]))] : c;
    const v = Math.max(vals[0], Math.min(vals[1], s[i]));
    if (!f) head[at(a)] = v;
    else { const m = ((1 << f[1]) - 1) << f[0]; head[at(a)] = (head[at(a)] & ~m) | (v << f[0]); }
  });
  const q = head[at(0x84da)];
  head[at(0x84d9)] = QUANTIZE[q][1];
  head[at(0x84d5)] = Math.min(SWING_MAX[q], head[at(0x84d5)]);
  head[at(0x84d6)] = QUANTIZE[head[at(0x82e1)]][1];
  return head;
}
export const swingOptions = (q) => Array.from({ length: SWING_MAX[q] + 1 }, (_, t) => [t, swingText(q, t)]);

// ---------------------------------------------------------------- the editor's copy of the memory, a state per open device
const same = (a, b) => (a?.length ?? 0) === (b?.length ?? 0) && (!a || a.every((x, i) => x === b[i]));
export const emptyMemory = (k) => ({ head: Uint8Array.from(k.head), patterns: Array(100).fill(null), songs: Array(100).fill(null) });
const states = new WeakMap();
/** The state of an open device: g, or its ctx. shows: the pattern whose drum set the Drum set page shows. */
export function stateOf(x) {
  const key = x.loadedKeys ?? x.loaded ?? x;
  if (!states.has(key)) states.set(key, { copy: null, at: 0, before: null, patterns: new Map(), songs: new Map(), playing: false, previewing: false, shows: null, live: null, remote: false });
  return states.get(key);
}
const setupEdited = (st, setup) => !!st.copy && setup?.length === SETUP_SIZE && !same(setup, setupOf(st.copy.head));
/** The memory with every change on top (setup: the Setup page's data). */
export function merged(st, setup, base) {
  const head = Uint8Array.from(base.head), patterns = [...base.patterns], songs = [...base.songs];
  for (const [i, b] of st.patterns) patterns[i] = b;
  for (const [i, b] of st.songs) songs[i] = b;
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
/** Pattern i's drum set (an empty pattern: the one a new pattern gets). */
export const setAt = (k, st, i) => { const b = patternAt(st, i); return b ? b.slice(4, 52) : Uint8Array.from(k.newSet); };
/** Keep an edit (null: cleared); one equal to the copy is no edit. */
export function keep(st, what, i, bytes) {
  const base = st.copy?.[what][i] ?? null;
  if (base ? !!bytes && same(base, bytes) : !bytes) st[what].delete(i); else st[what].set(i, bytes);
}
const patternFacts = (b) => { const p = M.decodePattern(b); return `${p.beats} beat${p.beats === 1 ? '' : 's'}, ${p.hits.length} hit${p.hits.length === 1 ? '' : 's'}`; };
const songFacts = (b) => { const n = M.decodeSong(b).steps.length; return `${n} step${n === 1 ? '' : 's'}`; };
export const patternWord = (b) => (b ? patternFacts(b) : 'empty');
export const songWord = (b) => (b ? songFacts(b) : 'empty');
export function pendingItems(st, setup, undoSetup) {
  const items = [];
  for (const [i, b] of [...st.patterns].sort((a, c) => a[0] - c[0])) items.push({ key: `pat:${i}`, label: `Pattern ${pp2(i)}`, detail: b ? patternFacts(b) : 'cleared', undo: () => st.patterns.delete(i) });
  for (const [i, b] of [...st.songs].sort((a, c) => a[0] - c[0])) items.push({ key: `song:${i}`, label: `Song ${pp2(i)}`, detail: b ? songFacts(b) : 'cleared', undo: () => st.songs.delete(i) });
  if (setupEdited(st, setup)) { const was = setupOf(st.copy.head); items.push({ key: 'setup', label: 'Setup', detail: SETTINGS.filter((_, i) => setup[i] !== was[i]).map((x) => x[2]).slice(0, 4).join(', '), undo: undoSetup }); }
  return items;
}
export const clearEdits = (st) => { st.patterns.clear(); st.songs.clear(); };
/** What two memories differ in, as texts (patterns, songs, settings). */
export function differences(a, b) {
  const out = [];
  for (let i = 0; i < 100; i++) if (!same(a.patterns[i], b.patterns[i])) out.push(`pattern ${pp2(i)}`);
  for (let i = 0; i < 100; i++) if (!same(a.songs[i], b.songs[i])) out.push(`song ${pp2(i)}`);
  const x = setupOf(a.head), y = setupOf(b.head);
  SETTINGS.forEach((s, i) => { if (x[i] !== y[i]) out.push(s[2]); });
  return out;
}

// ---------------------------------------------------------------- the groove pages' models
/** The notes the pads answer to: the unit's own; two pads on one note: the second by its default or the next free one. */
export function padNotes(st) {
  const own = st.copy ? Array.from(st.copy.head.slice(at(0x82cc), at(0x82dc))) : DEFAULT_NOTES;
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
const headByte = (st, a, other) => st.copy?.head[at(a)] ?? other;
export const tempoOf = (st) => st.tempo ?? headByte(st, 0x84d8, 120);
const NEW_BEATS = 8;

export function patternModel(k, bytes, st) {
  const p = bytes ? M.decodePattern(bytes) : { beats: NEW_BEATS, set: Uint8Array.from(k.newSet), hits: [] };
  const own = padNotes(st), channel = channelOf(st), set = toBase64(p.set);
  return { name: '', ppq: M.TICKS, length: p.beats * M.TICKS, timeSig: [4, 4], tempo: tempoOf(st), swing: 0.5, setBytes: set,
    parts: [{ key: 'M', label: 'Pads', kind: 'drum', channel, kit: set, mute: false }],
    events: p.hits.map((h) => ({ part: 'M', tick: h.tick, note: own[h.pad], vel: VEL(h.vel), gate: 12 })) };
}
/** -> bytes, or null for an empty pattern nobody has touched. */
export function patternBytes(k, p, st) {
  const own = padNotes(st);
  const hits = p.events.filter((e) => e.note !== undefined && own.includes(e.note)).map((e) => ({ tick: e.tick, pad: own.indexOf(e.note), vel: Math.max(0, Math.min(7, e.vel >> 4)) }));
  const set = p.setBytes ? fromBase64(p.setBytes) : k.newSet;
  const beats = Math.max(1, Math.min(M.MAX_BEATS, Math.ceil(p.length / M.TICKS)));
  return !hits.length && beats === NEW_BEATS && same(set, k.newSet) ? null : M.encodePattern({ beats, set, hits });
}
export function songModel(bytes) {
  const s = bytes ? M.decodeSong(bytes) : { steps: [], tail: 0 };
  return { name: '', loop: 0, tail: s.tail, steps: s.steps };
}
export const songBytes = (s) => (s.steps.length || s.tail ? M.encodeSong({ steps: s.steps.map((x) => ({ pattern: x.pattern, bpm: x.bpm ?? 0 })), tail: s.tail ?? 0 }) : null);
/** A tempo change of a song as the unit plays it: in percent of SONG TEMPO, 255 at most. (Before the first change it plays TEMPO as it is.) */
export const playedTempo = (st, bpm) => Math.min(255, Math.floor((bpm * headByte(st, 0x85d5, 100)) / 100));
