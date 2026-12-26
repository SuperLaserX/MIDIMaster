// Yamaha RY30: the editor's copy of its memory (what was read, what is changed and not sent), the pages made of parts of it, and the
// patterns and songs as the groove pages show them. No DOM. yamaha-ry30-format.js has the bytes.
import * as F from './yamaha-ry30-format.js';
import { VOICE_NAMES, PRESET_PATTERNS, DEMO_SONGS } from './yamaha-ry30-data.js';
import { firmwarePresets, findBytes } from './firmware-presets.js';

const each = (n, f) => Array.from({ length: n }, (_, i) => f(i)), at = (a) => a - F.BASE;
export const same = (a, b) => (a?.length ?? 0) === (b?.length ?? 0) && (!a || a.every((x, i) => x === b[i]));
export const PADS = each(12, (i) => `Pad ${'ABCDEFGHIJKL'[i]}`);

// ------------------------------------------------------------------ the pages made of the memory's head
const SETUP_AT = [0x1482, 0x16db, 0x1849, 0x184a, 0x184b, 0x184c, 0x184d, 0x184e, 0x184f, 0x1850, 0x1851, 0x1852, 0x1853, 0x1854, 0x18e6, 0x1af7, 0x1bf9];
export const SETUP = Object.fromEntries(['tempo', 'bank', 'pitchVoice', 'pitchLow', 'sync', 'curve', 'fixed', 'sens', 'rPitch', 'rDecay', 'rPan', 'rFilter', 'rBalance', 'channelMsg', 'table', 'ptnType', 'option'].map((k, i) => [k, i]));
const slice = (a, n) => ({ size: n, from: (h) => h.slice(at(a), at(a) + n), into: (h, d) => h.set(d.subarray(0, n), at(a)) });
const two = (x, y) => ({ size: x.size + y.size, from: (h) => Uint8Array.from([...x.from(h), ...y.from(h)]), into: (h, d) => { x.into(h, d); y.into(h, d.subarray(x.size)); } });
export const PAGES = {
  setup: {
    label: 'Setup', size: SETUP_AT.length,
    from: (h) => { const d = Uint8Array.from(SETUP_AT, (a) => h[at(a)]); if (h[at(0x1848)]) d[SETUP.bank] = 16; return d; },
    into: (h, d) => {
      SETUP_AT.forEach((a, i) => { h[at(a)] = d[i]; });
      const bank = 0x16e8 + 12 * Math.min(15, d[SETUP.bank]); // the unit keeps the bank's address too
      h[at(0x16dc)] = bank >> 8; h[at(0x16dd)] = bank & 255; h[at(0x1848)] = d[SETUP.bank] > 15 ? 1 : 0;
    },
  },
  channels: { label: 'MIDI channels', ...two(slice(0x1855, 16), slice(0x1ae7, 16)) }, // what each channel plays, its voice when it plays pitch
  pads: { label: 'Pad banks', ...slice(0x16e8, 352) }, // 16 x 12 voices, 16 x 10 letters
  notes: { label: 'Voice notes', ...two(slice(0x18e7, 512), slice(0x1865, 128)) }, // four tables of 128 notes, 128 transmit channels
  select: { label: 'Pattern select', ...two(slice(0x1af8, 128), slice(0x1b78, 128)) }, // by note, by program change
  macros: { label: 'Key macros', ...two(slice(0x1483, 100), slice(0x14e7, 500)) }, // 10 names of 10 letters, 10 x 50 keys
};
/** A head of our own: plain voices, no presets. */
export function plainHead() {
  const h = new Uint8Array(F.HEAD_SIZE), put = (a, list) => h.set(list, at(a));
  h[at(0x1480)] = 63; h[at(0x1482)] = 120;
  put(0x1483, Array(100).fill(32)); put(0x14e7, Array(500).fill(255)); put(0x16de, F.nameOut('Pitch Bank', 10));
  put(0x1af8, each(128, (i) => i)); put(0x1b78, each(128, (i) => i));
  const pads = Uint8Array.from([...each(192, (i) => i % 96), ...each(16, (b) => F.nameOut(`Bank ${F.pad2(b)}`, 10)).flat()]);
  PAGES.pads.into(h, pads);
  PAGES.notes.into(h, Uint8Array.from([...each(512, (i) => i & 127), ...Array(128).fill(0)]));
  PAGES.setup.into(h, Uint8Array.from([120, 0, 89, 60, 0, 0, 127, 0, 2, 2, 2, 2, 2, 1, 0, 1, 1]));
  PAGES.channels.into(h, Uint8Array.from([1, 2, 3, ...Array(13).fill(0), ...Array(16).fill(89)]));
  for (let n = 0; n < F.VOICES; n++) F.putVoice(h, n, plainVoice(n));
  for (let n = F.VOICES; n < F.ALL_VOICES; n++) { const v = plainVoice(0); v[F.WAVE[0]] = 174 + n - F.VOICES; v.set(F.nameOut('', 8), 5); const a = at(0x2d3a) + F.CARD_SIZE * (n - F.VOICES); h.set(v.subarray(0, 13), a); h.set(v.subarray(16), a + 13); }
  return h;
}
const KIND = [['Kik', 0], ['Snr', 14], ['Tom', 44], ['Hat Cls', 32], ['Hat Hlf', 38], ['Hat Qtr', 38], ['Hat Opn', 35], ['Hat Ped', 37], ['China', 39], ['Crash', 40], ['Edge', 41], ['Ride', 42], ['Agogo', 52], ['Clap', 53], ['Bongo', 55], ['Cabasa', 56], ['Clave', 57], ['Conga', 58], ['Cga', 60], ['Cow', 63], ['Guiro', 64], ['Shaker', 65], ['Tamb', 66], ['Timbl', 67], ['Tri', 69], ['Whis', 70]];
/** A plain voice under the name voice n has on the unit: one wave of that kind, in the middle. */
export function plainVoice(n = 0) {
  const name = VOICE_NAMES[n] ?? 'Init', d = new Uint8Array(F.VOICE_SIZE), w = KIND.find(([k]) => name.startsWith(k))?.[1] ?? 77;
  d.set([63, 72, 0, 0x80, 63, ...F.nameOut(name, 8), 255, 255, 255]);
  for (const a of F.WAVE) d.set([a === F.WAVE[0] ? w : 255, 63, 16, 36, 0, 45, 0, 127, 0, 63, 0, 7, 0, 0, 0], a);
  return d;
}
export const emptyMemory = () => ({ head: plainHead(), songs: each(F.SONGS, F.emptySong), patterns: each(F.PATTERNS, F.emptyPattern), tail: new Uint8Array(2) });

// ------------------------------------------------------------------ the copy
const states = new WeakMap();
/** The state of an open device: g, or its ctx. */
export function stateOf(x) {
  const key = x?.loadedKeys ?? x?.loaded ?? x ?? states;
  if (!states.has(key)) states.set(key, { copy: null, at: 0, before: null, patterns: new Map(), songs: new Map(), previewing: false, playing: false });
  return states.get(key);
}
const sameItem = (a, b) => a.name.trimEnd() === b.name.trimEnd() && a.meter === b.meter && a.flags === b.flags && (a.own ? 1 : 0) === (b.own ? 1 : 0) && a.tempo === b.tempo && same(a.data, b.data);
const BLANK = { patterns: F.emptyPattern, songs: F.emptySong };
export const itemAt = (st, kind, i) => st[kind].get(i) ?? st.copy?.[kind][i] ?? BLANK[kind]();
/** Keep an edit; one equal to the copy is no edit. */
export function keep(st, kind, i, item) { if (sameItem(st.copy?.[kind][i] ?? BLANK[kind](), item)) st[kind].delete(i); else st[kind].set(i, item); }
const pageEdited = (st, key, d) => !!st.copy && d?.length === PAGES[key].size && !same(d, PAGES[key].from(st.copy.head));
/** The memory `base` with every change on top. pages(key): the page's data, or null when it was not read. */
export function merged(st, pages, base = st.copy ?? emptyMemory()) {
  const head = Uint8Array.from(base.head), patterns = [...base.patterns], songs = [...base.songs];
  for (const [i, x] of st.patterns) patterns[i] = x;
  for (const [i, x] of st.songs) songs[i] = x;
  for (const [key, p] of Object.entries(PAGES)) {
    const d = pages(key);
    if (!pageEdited(st, key, d)) continue;
    const was = p.from(st.copy.head), now = p.from(head); // only what was changed here: a value changed at the unit since then stays
    d.forEach((v, i) => { if (v !== was[i]) now[i] = v; });
    p.into(head, now);
  }
  return { ...base, head, patterns, songs };
}
export function pendingItems(st, pages, undoPage) {
  const items = [];
  for (const [kind, word, fmt] of [['patterns', 'Pattern', F.pad3], ['songs', 'Song', F.pad2]]) for (const [i, x] of [...st[kind]].sort((a, b) => a[0] - b[0])) items.push({ key: `${kind}:${i}`, label: `${word} ${fmt(i)}`, detail: x.data ? x.name.trim() : 'empty', undo: () => st[kind].delete(i) });
  for (const [key, p] of Object.entries(PAGES)) if (pageEdited(st, key, pages(key))) items.push({ key, label: p.label, detail: '', undo: () => undoPage(key, p.from(st.copy.head)) });
  return items;
}
export const clearEdits = (st) => { st.patterns.clear(); st.songs.clear(); };
/** What two memories differ in, as texts. */
export function differences(a, b) {
  const out = [];
  a.patterns.forEach((x, i) => { if (!sameItem(x, b.patterns[i])) out.push(`pattern ${F.pad3(i)}`); });
  a.songs.forEach((x, i) => { if (!sameItem(x, b.songs[i])) out.push(`song ${F.pad2(i)}`); });
  for (let n = 0; n < F.ALL_VOICES; n++) if (!same(F.voiceIn(a.head, n), F.voiceIn(b.head, n))) out.push(`voice ${F.placeName(n)}`);
  const head = Uint8Array.from(a.head), tempo = b.head[at(0x1482)];
  if (b.songs.some((x) => x.own && x.tempo === tempo)) head[at(0x1482)] = tempo; // the unit takes the tempo of the song it is on, when that has its own
  for (const p of Object.values(PAGES)) if (!same(p.from(head), p.from(b.head))) out.push(p.label);
  return out;
}

// ------------------------------------------------------------------ names
export const voiceName = (st, n) => (st?.copy ? F.nameIn(F.voiceIn(st.copy.head, n)) : VOICE_NAMES[n] ?? '');
export const voiceText = (st, n) => `${F.placeName(n)} ${voiceName(st, n)}`.trimEnd();
export const voiceChoices = (st) => each(F.ALL_VOICES, (n) => [n, voiceText(st, n)]);
export const patternName = (st, i) => (i >= 100 ? PRESET_PATTERNS[i - 100].name : ((p) => (p.data ? p.name.trim() || '(no name)' : 'empty'))(itemAt(st, 'patterns', i)));
export const songName = (st, i) => ((s) => (s.data ? s.name.trim() || '(no name)' : 'empty'))(itemAt(st, 'songs', i));
export const patternChoices = (st) => each(200, (i) => [i, `${F.pad3(i)} ${patternName(st, i)}`]);
export { DEMO_SONGS };

// ------------------------------------------------------------------ the preset patterns, from the user's own program ROM
const PRESET_DIR = 0x14000, PRESET_BASE = 0x190;
function presetsIn(image) {
  const names = findBytes(image, Uint8Array.from('Funk1VFunk1FFunk1C', (c) => c.charCodeAt(0)));
  const base = names - (0x1bcab - PRESET_DIR);
  if (names < 0 || base < 0) return null;
  let end = PRESET_BASE;
  try { for (let i = 0; i < 100; i++) end = Math.max(end, presetWalk(image.subarray(base, base + 0x4000), i).end); } catch { return null; }
  return image.slice(base, base + end);
}
function presetWalk(t, i) {
  const e = 4 * i, p = { meter: t[e + 2], flags: t[e + 3] & 0x1f };
  if (!(t[e] & 0x80) || p.meter >= F.METERS.length) throw new Error('no preset patterns');
  const start = PRESET_BASE + (((t[e] & 0x7f) << 8) | t[e + 1]), r = F.readPattern(t, start, F.patternTicks(p));
  return { ...p, start, end: r.end };
}
export const firmware = firmwarePresets({
  id: 'yamaha-ry30', unit: 'RY30', what: 'preset patterns 100-199', file: 'its program ROM (128 KB)', shipped: () => null, find: presetsIn,
  complete: (t) => { try { return Math.max(...each(100, (i) => presetWalk(t, i).end)) === t.length; } catch { return false; } },
});
/** Preset pattern 100-199 as a pattern item, or null while no program ROM was opened. */
export function presetPattern(i) {
  const t = firmware.tables();
  if (!t) return null;
  const p = presetWalk(t, i - 100);
  return { name: PRESET_PATTERNS[i - 100].name, meter: p.meter, flags: p.flags, data: t.slice(p.start, p.end) };
}
const presetInfo = (i) => { const x = PRESET_PATTERNS[i - 100], meter = F.METERS.findIndex(([n, u]) => n === x.beats && u === x.unit); return { meter, flags: (x.bars - 1) | 4 }; };
/** Pattern 0-199 as an item (a preset without its ROM: null). */
export const patternItem = (st, i) => (i >= 100 ? presetPattern(i) : itemAt(st, 'patterns', i));
export const barsOf = (st, i) => (i >= 100 ? PRESET_PATTERNS[i - 100].bars : (itemAt(st, 'patterns', i).flags & 3) + 1);

// ------------------------------------------------------------------ the groove pages' models
/** A note for every voice, no two the same: the note table in use, and free notes for the voices it leaves off. */
export function voiceNotes(st) {
  const h = st?.copy?.head;
  if (!h) return each(128, (i) => i);
  if (st.notesOf === h) return st.notes;
  const t = h[at(0x18e6)] & 3, own = h.slice(at(0x18e7) + 128 * t, at(0x18e7) + 128 * (t + 1)), used = new Set(), out = Array(128).fill(-1);
  own.forEach((n, v) => { if (n < 128 && !used.has(n)) { used.add(n); out[v] = n; } });
  const free = each(128, (n) => n).filter((n) => !used.has(n));
  out.forEach((n, v) => { if (n < 0) out[v] = free.shift(); });
  st.notesOf = h; st.notes = out;
  return out;
}
/** Voices a pattern plays that the unit's note table cannot play over MIDI. */
export function silentVoices(st, voices) {
  const h = st?.copy?.head; if (!h) return [];
  const t = h[at(0x18e6)] & 3, notes = voiceNotes(st);
  return [...new Set(voices)].filter((v) => h[at(0x18e7) + 128 * t + v] !== notes[v]);
}
/** The first channel that plays voices, or null. */
export const voiceChannel = (st) => { const h = st?.copy?.head; if (!h) return 0; const i = h.slice(at(0x1855), at(0x1865)).indexOf(1); return i < 0 ? null : i; };
export const NOTE_FIELDS = F.EXTRAS.map(([key, , min, max]) => ({ key, label: key[0].toUpperCase() + key.slice(1), min, max, default: 0 }));
/** A hit's own settings as messages: the unit uses them for the next note on the channel and then forgets them (OPTION PARAMETER on). */
export function hitMessages(e, ch) {
  const cc = (n, v) => [0xb0 | ch, n, Math.max(0, Math.min(127, v))], out = [];
  if (e.pitch) out.push([0xe0 | ch, 0, 64 + e.pitch]);
  if (e.decay) out.push(cc(17, 63 + e.decay));
  if (e.pan) out.push(cc(10, 2 * (32 + e.pan)));
  if (e.filter) out.push(cc(16, 63 + e.filter));
  if (e.balance) out.push(cc(8, 63 + e.balance));
  return out;
}
const EXTRA = NOTE_FIELDS.map((f) => f.key);
const velOut = (v) => Math.min(127, v * 2 - 1), velIn = (v) => Math.max(1, Math.min(64, Math.round((v + 1) / 2)));
export function patternModel(item, st, i = 0) {
  const p = item ?? F.emptyPattern(), total = F.patternTicks(p), notes = voiceNotes(st), [n, u] = F.METERS[p.meter] ?? [4, 4];
  const hits = p.data ? F.readPattern(p.data, 0, total).hits : [];
  return {
    name: p.name.trimEnd(), ppq: F.PPQ, length: total, timeSig: [n, u], tempo: i >= 100 ? PRESET_PATTERNS[i - 100].tempo : st?.tempo ?? st?.copy?.head[at(0x1482)] ?? 120, swing: 0.5, meter: p.meter, quantize: (p.flags >> 2) & 7,
    parts: [{ key: 'D', label: 'Drums', kind: 'drum', channel: voiceChannel(st) ?? 0, kit: 'voices' }],
    events: hits.map((h) => ({ part: 'D', tick: h.tick, note: notes[h.voice], vel: velOut(h.vel), gate: 3, ...Object.fromEntries(EXTRA.filter((k) => h[k]).map((k) => [k, h[k]])) })),
  };
}
export function patternOf(p, st, was = F.emptyPattern()) {
  const notes = voiceNotes(st), meter = p.meter ?? was.meter, bars = Math.max(1, Math.min(4, Math.ceil(p.length / F.barTicks(meter)))), item = { name: F.nameText(p.name, 6), meter, flags: (was.flags & 0xe0) | ((p.quantize ?? 1) << 2) | (bars - 1), data: null };
  item.data = F.writePattern(p.events.filter((e) => e.note !== undefined && e.ctl === undefined).map((e) => ({ tick: Math.round(e.tick), voice: notes.indexOf(e.note), vel: velIn(e.vel), ...Object.fromEntries(EXTRA.map((k) => [k, e[k] ?? 0])) })), F.patternTicks(item));
  return item;
}

export const MARKS = [[0xf0, 'Repeat from here'], [0xf1, 'Repeat to here'], [0xf2, 'Tempo up'], [0xf3, 'Tempo down'], [0xf4, 'Velocity up'], [0xf5, 'Velocity down']];
export const PLAIN_END = 0xff;
export function songModel(item, i = 0) {
  const parts = item?.data ? F.readSong(item.data, 0).parts : [];
  return { name: (item?.name ?? '').trimEnd(), index: i, loop: 0, own: item?.own ? 1 : 0, tempo: item?.tempo || 120, steps: parts.map((x) => (x.type === undefined ? { pattern: x.pattern, a: 0, b: 0, end: PLAIN_END } : x.type === 0xf1 ? { pattern: x.type, a: x.a, b: 0, end: x.b } : { pattern: x.type, a: x.a ?? 0, b: x.b ?? 0, end: PLAIN_END })) };
}
const lim = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));
export function songOf(s) {
  const parts = s.steps.map((x) => (x.pattern < 200 ? { pattern: x.pattern } : { type: x.pattern, a: lim(x.a, x.pattern === 0xf1 ? 1 : 0, x.pattern >= 0xf4 ? 63 : 99), b: x.pattern === 0xf1 ? x.end ?? PLAIN_END : lim(x.b, 0, 99) }));
  return { name: F.nameText(s.name, 6), own: s.own ? 1 : 0, tempo: lim(s.tempo ?? 120, 40, 250), data: F.writeSong(parts) };
}
/** The order a song plays its rows in, as the unit does: repeats inside repeats, up to `most` patterns. */
export function playOrder(steps, most = 999) {
  const out = [], stack = [];
  for (let i = 0; i < steps.length && out.length < most; i++) {
    const x = steps[i];
    if (x.pattern < 200) out.push(i);
    else if (x.pattern === 0xf0) { if (stack.length < 10) stack.push([i, -1]); }
    else if (x.pattern === 0xf1 && stack.length) { const top = stack.at(-1); if (top[1] < 0) top[1] = x.a; if (--top[1] >= 0) i = top[0]; else stack.pop(); }
  }
  return out;
}
export { presetInfo };
