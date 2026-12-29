// Yamaha DTX502: its objects (the kit, the trigger setup, the click set, the system settings, the effects and what is selected) as bytes and as
// parameters (docs/devices/yamaha-dtx502.md). What the bytes are called: yamaha-dtx502-labels.js.
import { motifFormat, readValue, writeValue } from './yamaha-motif-format.js';
import { noteText } from './yamaha-motif-show.js';
import * as MAP from './yamaha-dtx502-map.js';
import { LABELS, FORMATS, HIDDEN, SOURCES, INPUTS, CLICK_SOUNDS, TRIGGER_LIST, WAVES, SONG_COUNT, USER_SONGS, sourcesOf, upTo, n2 } from './yamaha-dtx502-labels.js';

export const NAME = 12, CLICK_NAME = 6;
export const F = motifFormat({
  model: [0x7f, 0x18], map: { blocks: MAP.BLOCKS, formats: FORMATS, UNUSED: {} }, labels: LABELS, nameLen: NAME, sumCount: false,
  objects: {
    kit: { blocks: ['100000', '110000', [16, ['130000']], [13, ['150000']], [29, ['160000']], [58, ['170000']]] },
    trigger: { blocks: ['200000', [12, ['210000']]] }, click: { blocks: ['280000', [5, ['290000']]] },
    system: { blocks: ['000000', '010000', [29, ['020000']], '080000'] }, effects: { blocks: ['030000', '040000', '050000'] }, now: { blocks: ['7e0000', '780000'] }, songs: { blocks: [[101, ['090000']]] },
  },
});
const at = (base, i = 0) => F.blockAt('kit', base, i).at;
export const inputAt = (i) => at('150000', i), sourceAt = (s) => at('160000', s), layerAt = (s, l) => at('170000', 2 * s + l);

// ---------------------------------------------------------------- names of voices, waves and songs
const NAMES = new WeakMap(); // ctx.data -> { waves, songs }: what the unit answered
export const userNames = (ctx) => { const k = ctx?.data; if (!k || typeof k !== 'object') return { waves: [], songs: [] }; if (!NAMES.has(k)) NAMES.set(k, { waves: [], songs: [] }); return NAMES.get(k); };
const named = (n, t) => (t ? `${n} ${t}` : n);
export const songText = (v, ctx) => named(n2(v + 1), MAP.SONGS[v] ?? (userNames(ctx).songs[v] || `User ${v - USER_SONGS[0] + 1}`));
export const waveText = (v, ctx) => named(n2(v), userNames(ctx).waves[v - 1] || 'wave');
const fixed = MAP.VOICES.map((l) => l.map((t, i) => [i, `${n2(i)} ${t}`]));
/** The voices of a category: [[number, text]]. 7: the waves of the user, 8: songs. */
export const voiceList = (cat, ctx) => (cat === 8 ? upTo(SONG_COUNT, (i) => [i + 1, songText(i, ctx)]) : cat === 7 ? [[0, '00 No Assign'], ...upTo(WAVES, (i) => [i + 1, waveText(i + 1, ctx)])] : fixed[cat] ?? []);
export const voiceName = (cat, no, ctx) => (cat === 8 ? `Song ${songText(no - 1, ctx)}` : cat === 7 ? `Wave ${waveText(no, ctx)}` : MAP.VOICES[cat]?.[no] ?? '');
const sets = MAP.VOICE_SETS.map((l) => l.map((t, i) => [i, `${n2(i)} ${t}`]));
export const setList = (cat, ctx) => (cat === 7 ? voiceList(7, ctx) : sets[cat] ?? []);
const withNow = (list, v) => (list.some(([x]) => x === v) ? list : [...list, [v, `(${v})`]]);

// ---------------------------------------------------------------- parameters
const view = {
  kit: ({ base, i }) => {
    if (base === '130000') return { key: `c${i}_`, section: () => 'channels', group: () => `Channel ${i + 1}` };
    if (base === '150000') return { key: `i${i}_`, section: () => 'inputs', group: () => INPUTS[i] };
    if (base === '160000') return { key: `s${i}_`, section: () => 'sources', group: () => SOURCES[i] };
    if (base === '170000') return { key: `v${i}_`, section: () => `layer${i % 2 + 1}`, group: () => SOURCES[i >> 1] };
    return { section: () => 'common' };
  },
  trigger: ({ base, i }) => (base === '210000' ? { key: `t${i}_`, section: (g) => (g === HIDDEN ? 'hidden' : 'pads'), group: () => INPUTS[i] } : { section: () => 'pads' }),
  click: ({ base, i }) => (base === '290000' ? { key: `x${i}_`, section: () => 'click', group: () => CLICK_SOUNDS[i] } : { section: () => 'click' }),
  system: ({ base, i }) => (base === '020000' ? { key: `f${i}_`, section: () => 'pads', group: () => SOURCES[i] } : { section: (g) => (g === 'Master EQ' ? 'eq' : g === HIDDEN ? 'hidden' : g === 'Training' ? 'training' : 'common') }),
  songs: ({ i }) => ({ key: `n${i}_`, section: () => 'songs', group: () => (i < SONG_COUNT ? `Song ${n2(i + 1)}` : 'Song 101 (not on the display)') }),
  effects: () => ({ section: () => 'effects' }), now: () => ({ section: (g) => (g === HIDDEN ? 'hidden' : 'now') }),
};
/** The bytes of an input that its pad type brings: 01 to 0D and the balance. */
export const PAD_SETS = [...upTo(13, (i) => i + 1), 0x16];
export const padValues = (type) => { const x = MAP.PADS[type]; return x ? x.slice(1) : null; };
/** Types with two cables, on kick and toms: the type that the second input gets, and which input that is. */
const SECOND = { 37: 38, 40: 47, 41: 48, 42: 49 }, SECOND_INPUT = { 1: 9, 2: 10, 3: 11, 6: 7 }, BEFORE = 0x17;
export function setPad(d, input, type) {
  const a = F.blockAt('trigger', '210000', input).at, had = SECOND[d[a]]; d[a] = type; padValues(type).forEach((v, k) => { d[a + PAD_SETS[k]] = v; });
  const two = SECOND_INPUT[input]; if (!two || !(SECOND[type] || had)) return;
  const b = F.blockAt('trigger', '210000', two).at; if (!had) d[b + BEFORE] = d[b]; // the unit remembers what the other input had, and puts it back
  setPad(d, two, SECOND[type] ?? d[b + BEFORE]);
}
const seen = {}, PAD_TYPES = MAP.PADS.map(([t], i) => { seen[t] = (seen[t] ?? 0) + 1; return [i, seen[t] > 1 ? `${t} (${seen[t]})` : t]; });

export function dtxParams(key) {
  return F.params(key, view[key]).map((q) => {
    const { block: b, off, extra } = q, group = q.group || q.label, own = (o) => b.at + o, p = { ...q, group, section: q.section(LABELS[b.base][off.toString(16)][1]) };
    if (b.base === '150000') {
      if (off === 0) return { ...p, get: (d) => d[p.offset], set: (d, v) => { if (d[p.offset] === v) return; d[p.offset] = v; d[own(1)] = 1; }, loads: ['kit'] };
      if (extra.set) return { ...p, options: sets[0], loads: ['kit'], dynamic: (d, ctx) => ({ options: withNow(setList(d[own(0)], ctx), d[p.offset]) }), help: 'The unit puts its voices on the zones of this pad.' };
      if (extra.cats) return { ...p, dynamic: (d) => ({ hidden: !extra.cats.includes(d[own(0)]) }) };
    }
    if (extra.loop && b.i < SONG_COUNT) return { ...p, dynamic: (d, ctx) => ({ label: `Loop: ${songText(b.i, ctx).slice(3)}` }) };
    if (extra.f === 'kind') return { ...p, get: (d) => d[p.offset], set: (d, v) => { if (d[p.offset] === v) return; d[p.offset] = v; d[p.offset + 1] = 1; } };
    if (extra.voice !== undefined) return { ...p, options: fixed[0], dynamic: (d, ctx) => ({ options: withNow(voiceList(d[own(extra.voice)], ctx), d[p.offset]) }) };
    if (extra.song) return { ...p, dynamic: (d) => ({ hidden: d[own(0)] !== 8 }) };
    if (extra.padBefore) return { ...p, options: PAD_TYPES, help: 'The unit puts this type back when the pad with two cables is gone.' };
    if (extra.padType) return { ...p, options: PAD_TYPES, get: (d) => d[p.offset], set: (d, v) => { const x = padValues(v); if (!x || d[p.offset] === v) return; setPad(d, b.i, v); }, help: 'Loads the values that the unit has for the pad. A pad with two cables (50S, 2Piezo) also sets the input of its second cable.' };
    if (b.base === '100000' && off === 0x10) return { ...p, loads: ['kit'], help: 'Shortens the snare: the unit changes the Decay of its voices.' };
    if (b.base === '100000' && off === 0x15) return { ...p, loads: ['trigger', 'now'], help: 'Loads this trigger setup with the kit.' };
    if (b.base === '280000' && off === 9) return { ...p, loads: ['click'], help: 'Loads its voices into the five sounds.' };
    if (b.base === '780000' && group !== HIDDEN) return { ...p, help: 'The unit takes this but does not tell it: after a read it shows off.' };
    if (extra.link) return { ...p, options: LINKS, dynamic: (d) => ({ options: withNow(LINKS, d[p.offset]) }), get: (d) => d[p.offset], set: (d, v) => { d[p.offset] = v; if (v) { d[own(3)] = v - 1; d[own(0x17)] = v - 1; } }, loads: ['trigger'], help: 'Selects a trigger setup as the link of a kit does.' };
    if (b.base === '7e0000' && NOW_LOADS[off]) return { ...p, loads: NOW_LOADS[off], ...(off === 1 ? { get: (d) => d[p.offset], set: (d, v) => { d[p.offset] = v; d[own(2)] = v; } } : {}) }; // (02: the kit that the display shows)
    return p;
  });
}
const LINKS = TRIGGER_LIST.map(([v, t]) => [v + 1, t]);
const NOW_LOADS = { 1: ['kit', 'trigger', 'now'], 3: ['trigger'], 6: ['click', 'now'] };
export const sendParam = (p, v, d, ctx) => F.sendParam(p, v, d, ctx);

/** The pads of a new trigger setup: XP120 / 100, PCY135, KP125W, RHH135. */
const START_PADS = [4, 10, 10, 10, 18, 18, 1, 0, 24, 0, 0, 0];
/** An object at the unit's own start values. */
export function init(key) {
  const d = F.init(key);
  if (key === 'kit') for (let s = 0; s < SOURCES.length; s++) for (const l of [0, 1]) writeValue(d, layerAt(s, l) + 9, 0, START_NOTES[s]);
  if (key === 'trigger') START_PADS.forEach((type, i) => setPad(d, i, type));
  if (key === 'click') { setName('click')(d, 'User'); for (let i = 0; i < CLICK_SOUNDS.length; i++) d.set([6, METRONOME + i], F.blockAt('click', '290000', i).at + 1); }
  return keep(key, d);
}
const METRONOME = 108; // the first voice of the sound Metronome1, category 6
const START_NOTES = [38, 40, 37, 31, 34, 27, 48, 47, 43, 51, 52, 53, 49, 55, 57, 36, 50, 46, 78, 85, 42, 79, 86, 44, 21, 60, 61, 62, 35];
/** An object as the unit keeps it: every value inside its range. */
export const keep = (key, d) => F.inRange(key, d);
/** Names: 12 characters, those of the click sets 6. */
export const lengthOf = (key) => (key === 'click' ? CLICK_NAME : NAME);
export const nameOf = (key) => (d) => String.fromCharCode(...Array.from(d.subarray(0, lengthOf(key)), (c) => (c > 31 && c < 127 ? c : 32))).trimEnd();
export const setName = (key) => (d, name) => { const n = lengthOf(key), t = String(name).padEnd(n).slice(0, n); for (let i = 0; i < n; i++) { const c = t.charCodeAt(i); d[i] = c > 31 && c < 127 ? c : 32; } return d; };
export const nameChanges = (key) => (d, ctx, before) => { const a = F.KIND[key].blocks[0].addr, out = []; for (let i = 0; i < lengthOf(key); i++) if (!before || before[i] !== d[i]) out.push(F.change(ctx, [a[0], a[1], i], [d[i]])); return out; };
/** The notes that the pads of a kit play, in the order of the zones: Map note -> { texts, first: [source, layer] }. */
export function playsOf(d) {
  const out = new Map();
  for (let s = 0; s < SOURCES.length; s++) { if (!d[sourceAt(s)]) continue; const n = d[layerAt(s, 0) + 9], x = out.get(n) ?? { texts: [], first: [s, 0] }; x.texts.push(SOURCES[s]); out.set(n, x); }
  return out;
}
export { readValue, writeValue, noteText, sourcesOf };
