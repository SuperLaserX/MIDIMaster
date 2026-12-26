// The controls of a VHM-5 program: four variations and the song, with the texts of the unit's own pages (OS 1.09).
import * as X from './digitech-vhm5-common.js';

const { AT, V, TYPE, VARIATIONS, VOICES, STEPS, partAt, typeOf, isCustom, isFactory, hasNotes, notesKnown, tableOf, unit } = X;
const range = (n) => Array.from({ length: n }, (_, i) => i), opts = (a) => a.map((t, i) => [i, t]), signed = (v) => (v > 0 ? `+${v}` : String(v));
export const KEYS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
export const NOTE_LIST = range(128).map((v) => [v, `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][v % 12]}${Math.floor(v / 12)}`]); // the unit calls note 60 C5
const KINDS = [[0, 'Chromatic'], [1, 'Major scale'], [2, 'Minor scale'], [3, 'Blues scale'], [4, 'Whole tone scale'], [5, 'Diminished scale'], [14, 'Factory scale'], [7, 'Custom scale'], [6, 'Chord'], [15, 'Factory chord'], [13, 'Custom chord'], [8, 'Vocoder, 1 voice'], [9, 'Vocoder, 2 voices'], [10, 'Vocoder, 4 voices'], [12, 'Pitch correction']];
export const kindName = (t) => KINDS.find(([v]) => v === t)?.[1] || '';
const CHORDS = ['Major', 'Major 7', 'Minor', 'Minor 7', 'Dominant 7', 'Minor 7(b5)', 'Diminished 7', 'Augmented 7'];
const SPREAD = [['1 above', '1 below', '1 above, open', '1 below, open'], ['2 above', '1 above, 1 below', '2 below', '1 above, 1 below, open'], ['3 above', '2 above, 1 below', '1 above, 2 below', '3 below'], ['3 above, 1 below', '2 above, 2 below', '3 below, 1 above']];
const DEGREE = ['Key note', 'b2', '2', 'b3', '3', '4', 'b5', '5', 'b6', '6', 'b7', '7'], DETUNE = [-25, -20, -15, -10, -6, -4, -2, 0, 2, 4, 6, 10, 15, 20, 25];
export const RANDOM = opts(['Off', 'Low', 'Medium', 'High']), GLIDE = opts(['Slow', 'Medium', 'Fast', 'Off']), offOr = (v) => (v ? String(v) : 'Off');
const NOTE_VALUES = [...range(62).map((i) => [i - 32, i === 32 ? 'Unison' : `${signed(i - 32)} st`]), [30, 'Slur'], [31, 'None']];

const START = { scale: [2, 4, 7, -7], half: [4, 7, 12, -12] };
/** A variation becomes another kind of harmony: the values the new kind reads start at useful ones. */
export function setType(d, v, t) {
  const o = partAt(v), was = d[o + V.type]; if (was === t) return; const notes = notesKnown(d, v) ? d.slice(o + V.notes, o + X.PART) : null; d[o + V.type] = t; const c = X.clean(d); d.set(c.slice(o, o + X.PART), o); if (was < 6 && t < 6) return;
 
  if (t < 6) range(4).forEach((i) => { d[o + i] = 64 + (t ? START.scale : START.half)[i]; }); else if (t === TYPE.chord) d.set([1, 0, 0], o + V.count); else if (!hasNotes(t)) { d[o + V.bend] = 2; if (d[o + V.transpose] < 61) d[o + V.transpose] = 64; d[o + V.split + 1] = 127; if (t === TYPE.pitch) d.set([2, 3], o + V.attack); }
  if (isCustom(t)) { if (notes) d.set(notes, o + V.notes); else d.fill(64, o + V.notes, o + X.PART); } if (isFactory(t)) setTable(d, v, 0);
}
/** A factory table by its number; its notes show when a program with it was read before. */
export function setTable(d, v, n) { const o = partAt(v); d[o + V.table] = n >> 7; d[o + V.table + 1] = n & 127; const t = unit.tables.get(n); if (t) d.set(t, o + V.notes); else d.fill(0, o + V.notes, o + X.PART); }

const steps = (t) => { const [a, b] = X.REACH[t]; return range(b - a + 1).map((i) => [i + a + 64, i === -a ? 'Unison' : `${signed(i + a)} ${t ? `step${Math.abs(i + a) > 1 ? 's' : ''}` : 'st'}`]); };
/** Card titles: one card for each variation, because its rows name that variation's controls. */
export const voicesOf = (v) => `Voices of variation ${v + 1}`, notesTitle = (v) => `Notes of variation ${v + 1}`;
const P = [], notesOf = (o, q, k) => o + V.notes + 12 * q + k;
range(VARIATIONS).forEach((v) => {
  const o = partAt(v), section = `v${v}`, voices = voicesOf(v), notes = notesTitle(v), type = (d) => typeOf(d, v), only = (f) => (d) => (f(type(d)) ? { hidden: false } : { hidden: true }), later = (t) => t > 7 && t < 13;
  const add = (group, key, label, offset, more) => P.push({ key: `v${v}_${key}`, label, section, group, offset: o + offset, ...more });
  add('Harmony', 'type', 'Type', V.type, { control: 'list', options: KINDS, relayout: true, get: type, set: (d, t) => setType(d, v, t) });
  add('Harmony', 'key', 'Key', V.key, { options: opts(KEYS), help: 'The root of the scale or chord' });
  P.push({ key: `v${v}_start`, label: 'Starts in this key', section, group: 'Harmony', options: [[0, 'Off'], [1, 'On']], get: (d) => (d[o + V.voices] & 16 ? 0 : 1), set: (d, x) => { d[o + V.voices] = (d[o + V.voices] & 15) | (x ? 0 : 16); }, help: 'On: the unit goes to this key when it loads the variation (Startup Key)' });
  add('Harmony', 'chord', 'Chord', V.chord, { options: opts(CHORDS), dynamic: only((t) => t === TYPE.chord) });
  add('Harmony', 'count', 'Number of harmonies', V.count, { options: opts(['1', '2', '3', '4']), relayout: true, dynamic: only((t) => t === TYPE.chord), get: (d) => d[o + V.count] & 3, set: (d, x) => { d[o + V.count] = x; if (x === 3 && d[o + V.spread] === 3) d[o + V.spread] = 2; } });
  add('Harmony', 'spread', 'Voicing', V.spread, { options: opts(SPREAD[0]), dynamic: (d) => (type(d) === TYPE.chord ? { hidden: false, options: opts(SPREAD[d[o + V.count] & 3]) } : { hidden: true }), get: (d) => Math.min(d[o + V.spread], SPREAD[d[o + V.count] & 3].length - 1) });
  P.push({ key: `v${v}_table`, label: 'Table', section, group: 'Harmony', control: 'list', relayout: true, options: range(X.TABLES).map((n) => [n, `Table ${n + 1}`]), get: (d) => (isFactory(type(d)) ? tableOf(d, v) : 0), set: (d, n) => { if (isFactory(type(d))) setTable(d, v, n); }, dynamic: (d) => (!isFactory(type(d)) ? { hidden: true } : { hidden: false, help: notesKnown(d, v) ? 'A note table in the unit. Change a note below and it becomes a custom one' : 'The notes of this table show after Store, when the program is read again' }) });
  add('Harmony', 'bend', 'Pitch bend', V.bend, { min: 0, max: 7, format: (x) => (x ? `${x} st` : 'Off'), dynamic: only(later), get: (d) => d[o + V.bend] & 7, help: 'The unit has up to 12 on its page but keeps only values up to 7' });
  add('Harmony', 'transpose', 'Transpose', V.transpose, { options: range(8).map((i) => [i + 61, i === 7 ? 'Auto' : `${signed(i - 3)} oct`]), dynamic: only(later) });
  add('Harmony', 'split', 'Ignore notes', V.split, { options: [[0, 'Above'], [1, 'Below']], dynamic: only(later), help: 'Which side of the split note the vocoder or the pitch correction leaves out' });
  add('Harmony', 'splitnote', 'Split note', V.split + 1, { options: NOTE_LIST, dynamic: only(later) });
  add('Harmony', 'attack', 'Glide, attack', V.attack, { min: 0, max: 10, dynamic: only((t) => t === TYPE.pitch) }); add('Harmony', 'release', 'Glide, release', V.release, { min: 0, max: 10, dynamic: only((t) => t === TYPE.pitch) });
  range(VOICES).forEach((q) => {
    add(voices, `voicing${q + 1}`, 'Interval', V.voicing + q, { control: 'list', min: 40, max: 76, options: steps(0), help: 'From the sung note: semitones (st) for Chromatic, steps of the scale for the others', dynamic: (d) => (type(d) > 5 ? { hidden: true } : { hidden: false, options: steps(type(d)) }) });
    P.push({ key: `v${v}_on${q + 1}`, label: 'On', section, group: voices, options: [[0, 'Off'], [1, 'On']], get: (d) => (d[o + V.voices] >> q) & 1, set: (d, x) => { d[o + V.voices] = (d[o + V.voices] & ~(1 << q)) | x << q; } });
    add(voices, `detune${q + 1}`, 'Detune', V.detune + q, { options: DETUNE.map((x) => [x + 64, `${signed(x)} cents`]), control: 'knob' });
    add(voices, `glide${q + 1}`, 'Portamento', V.portamento + q, { options: GLIDE });
    range(12).forEach((k) => add(notes, `n${q}_${k}`, DEGREE[k], V.notes + 12 * q + k, { control: 'list', options: NOTE_VALUES, get: (d) => (d[notesOf(o, q, k)] & 127) - 64, dynamic: (d) => ({ hidden: !notesKnown(d, v) }), set: (d, x) => { d[notesOf(o, q, k)] = x + 64; const t = type(d); if (isFactory(t)) d[o + V.type] = t === TYPE.factory ? TYPE.custom : TYPE.customChord; } }));
  });
  add('Vibrato', 'delay', 'Delay', V.delay, { min: 0, max: 10, format: offOr });
  ['left', 'right'].forEach((t, i) => add('Vibrato', `speed${i}`, `Speed, ${t}`, V.speed + i, { min: 1, max: 10 })); ['left', 'right'].forEach((t, i) => add('Vibrato', `depth${i}`, `Depth, ${t}`, V.depth + i, { min: 0, max: 10, format: offOr }));
  add('Output', 'volume0', 'Volume 1 and 2 (left)', V.volume, { min: 1, max: 20 }); add('Output', 'volume1', 'Volume 3 and 4 (right)', V.volume + 1, { min: 1, max: 20 });
  add('Output', 'random', 'Pitch randomize', V.random, { options: RANDOM });
});
range(STEPS).forEach((i) => {
  const at = AT.song + i, base = { section: 'song', group: 'Steps' };
  P.push({ ...base, key: `s${i}_key`, label: `Step ${i + 1} Key`, options: [...opts(KEYS), [X.BYPASS, 'Bypass'], [13, 'End']], get: (d) => Math.min(13, d[at] & 15), set: (d, x) => { d[at] = (d[at] & 0x30) | (x > 12 ? X.END : x); } });
  P.push({ ...base, key: `s${i}_var`, label: `Step ${i + 1} Variation`, options: opts(['1', '2', '3', '4']), get: (d) => (d[at] >> 4) & 3, set: (d, x) => { d[at] = (d[at] & 15) | x << 4; } });
});
export const programParams = P;
export const programLayout = [
  { group: 'Harmony' }, { group: 'Vibrato' }, { group: 'Output' },
  ...range(VARIATIONS).map((v) => ({ group: voicesOf(v), wide: true, rows: range(VOICES).map((q) => ({ label: `Voice ${q + 1}`, keys: ['on', 'voicing', 'detune', 'glide'].map((k) => `v${v}_${k}${q + 1}`) })) })),
  ...range(VARIATIONS).map((v) => ({ group: notesTitle(v), wide: true, rows: range(VOICES).map((q) => ({ label: `Voice ${q + 1}`, keys: range(12).map((k) => `v${v}_n${q}_${k}`) })) })), { group: 'Steps', wide: true },
];
export function initProgram(name = 'New program') {
  const d = new Uint8Array(X.SIZE); X.setName(d, name); d.fill(X.END, AT.song, AT.variation);
  range(VARIATIONS).forEach((v) => { const o = partAt(v); d.set(X.textBytes(['maj', 'min', 'Maj', 'Pich'][v], 4), AT.titles + 4 * v); d.fill(64, o, o + V.voices); d[o + V.voices] = 15; d.set([3, 5, 5, 2, 2, 15, 15, 0, 2, 2, 2, 2], o + V.delay); d[o + V.type] = 11; setType(d, v, [6, 6, 1, 12][v]); if (v === 1) d[o + V.chord] = 2; });
  return X.clean(d);
}
