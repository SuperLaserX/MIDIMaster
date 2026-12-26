// Yamaha QY700: the songs and styles open in the editor (from .Q7A, .Q7S, .Q7P and MIDI files) and what its pages do with them.
// No screens here (yamaha-qy700-ui.js), so all of it is tested by itself. The editor never changes an opened file: every save
// is a new one. docs/devices/yamaha-qy700.md.
//
// ws = { name, settings (112 bytes) | null, songs: [song], styles: [style], changed }   song, style: yamaha-qy700-files.js

import * as F from './yamaha-qy700-files.js';
import * as S from './yamaha-qy700-setup.js';
import * as X from './yamaha-qy700-xg.js';
import * as MF from './yamaha-qy700-smf.js';
import { emptySongSetup, emptyStyleSetup, deliveredSettings } from './yamaha-qy700-empty.js';
import { phraseInfo } from './yamaha-qy700-phrases.js';
import { sortEvents } from '../generic/groove/model.js';
import * as U from './yamaha-item-undo.js';

const { SONG_FIELDS: SF, STYLE_FIELDS: YF, getField: get, setField: set } = S;
const n2 = (v) => String(v).padStart(2, '0'), n3 = (v) => String(v).padStart(3, '0');
export const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

// ---- The workspace ------------------------------------------------------------------------------------------------
export const newWork = () => ({ name: '', settings: null, songs: [], styles: [], changed: false });
export const MAX = { songs: F.SONGS, styles: F.STYLES };
export const find = (ws, kind, no) => ws[kind].find((x) => x.no === no) ?? null;
/** The first free number of a list, or -1. */
export const freeNo = (ws, kind) => Array.from({ length: MAX[kind] }, (_, i) => i).findIndex((no) => !find(ws, kind, no));
export function put(ws, kind, item) {
  ws[kind] = [...ws[kind].filter((x) => x.no !== item.no), item].sort((a, b) => a.no - b.no);
  ws.changed = true;
}
export function remove(ws, kind, no) { ws[kind] = ws[kind].filter((x) => x.no !== no); ws.changed = true; }

export const emptySong = (no) => ({ no, tracks: Array.from({ length: 36 }, () => new Uint8Array(0)), setup: emptySongSetup() });
export const empty = (kind, no) => (kind === 'songs' ? emptySong(no) : emptyStyle(no));
export const emptyStyle = (no) => ({ no, sections: Array.from({ length: F.SECTIONS }, () => new Uint8Array(0)), phrases: Array.from({ length: F.USER_PHRASES }, () => new Uint8Array(0)), setup: emptyStyleSetup() });
/** The Utility settings a new .Q7A gets: as delivered, but with XG Parameter OUT on, which the editor needs. */
export function newSettings() { const b = deliveredSettings(); b[10] = 3; return b; }

export const nameOf = (kind, x) => get(x.setup, kind === 'songs' ? SF.name : YF.name);
export const itemLabel = (kind, x) => `${n2(x.no + 1)} ${nameOf(kind, x) || (kind === 'songs' ? '(no name)' : '********')}`;

/** Give a song or style another number; one already there takes the old number. The songs' pattern tracks follow a style;
 *  those songs are the answer. */
export function renumber(ws, kind, from, to) {
  const moved = [];
  if (from === to) return moved;
  for (const x of ws[kind]) x.no = x.no === from ? to : x.no === to ? from : x.no;
  ws[kind].sort((a, b) => a.no - b.no);
  if (kind === 'styles') for (const s of ws.songs) {
    const t = readPatternTrack(s);
    if (!t.items.some((e) => e.style === from || e.style === to)) continue;
    s.tracks[F.PATTERN_TRACK] = F.writePatterns({ ...t, items: t.items.map((e) => ({ ...e, style: e.style === from ? to : e.style === to ? from : e.style })) });
    moved.push(s);
  }
  ws.changed = true;
  return moved;
}

/** The whole workspace as a .Q7A file. */
export const readFile = F.readFile;
export const saveAll = (ws, opts) => F.writeFile({ kind: 'all', settings: ws.settings ?? newSettings(), songs: ws.songs, styles: ws.styles }, opts);
export const saveOne = (kind, x, opts) => F.writeFile(kind === 'songs' ? { kind: 'song', songs: [x], styles: [] } : { kind: 'style', songs: [], styles: [x] }, opts);
/** Memory the workspace takes: { blocks, of, percent }. */
export function memoryUse(ws) { const blocks = F.blocksUsed(ws); return { blocks, of: F.MEMORY_BLOCKS, percent: Math.round((blocks * 1000) / F.MEMORY_BLOCKS) / 10 }; }

/** What a file is: 'all' | 'song' | 'style' | 'midi' | 'eseq' | null. */
export function kindOf(bytes) {
  const k = F.fileKind(bytes);
  if (k) return k;
  const t = String.fromCharCode(...bytes.subarray(0, 16));
  return t.startsWith('MThd') ? 'midi' : t.slice(7) === 'COM-ESEQW' ? 'eseq' : null;
}

// ---- Voices -------------------------------------------------------------------------------------------------------
export const voiceLabel = (msb, lsb, pgm) => `${n3(pgm + 1)} ${X.voiceName(msb, lsb, pgm)}`.trim();
const kitKey = (msb, pgm) => `${msb}/${pgm}`;
/** A kit's notes for the groove editors. */
export function kitMap(key) {
  const [msb, pgm] = String(key).split('/').map(Number);
  const kit = X.KITS.find((k) => k.msb === msb && k.pgm === pgm) ?? X.KITS[0];
  return { key, label: kit.name, map: X.kitNotes(kit.msb, kit.pgm).filter(([, name]) => !/^-+$/.test(name)).map(([note, name]) => ({ note, sound: name, label: name })) };
}
const partAt = (setup, a, p) => setup[S.PART_AT[a] + p];
export const partVoice = (song, p) => ({ msb: partAt(song.setup, 1, p), lsb: partAt(song.setup, 2, p), pgm: partAt(song.setup, 3, p) });
/** What a song's track plays: { part (0-31, null: not to the tone generator), msb, lsb, pgm }; a voice in the track counts first. */
export function trackVoice(song, t, events = null) {
  const to = get(song.setup, SF.toTg, t), part = to < 32 ? to : null;
  const v = part === null ? { msb: 0, lsb: 0, pgm: 0 } : partVoice(song, part);
  const e = (events ?? []).find((x) => x.program !== undefined);
  return { part, ...v, ...(e ? { pgm: e.program, ...(e.flag ? { msb: e.bank[0], lsb: e.bank[1] } : {}) } : {}) };
}

// ---- Tracks as a groove pattern (generic/groove/model.js) ---------------------------------------------------------
/** Events that are no plain controller keep the track's own event in `ev`; `value` is what the editors change. */
export function toGroove(e, part) {
  const b = { part, tick: e.tick };
  if (e.note !== undefined) return { ...b, note: e.note, vel: e.vel, gate: e.gate };
  if (e.ctl !== undefined) return { ...b, ctl: e.ctl, value: e.value };
  if (e.bend !== undefined) return { ...b, ctl: 'bend', value: e.bend + 8192 };
  if (e.touch !== undefined) return { ...b, ctl: 'press', value: e.touch };
  if (e.program !== undefined) return { ...b, ctl: 'prog', value: e.program, ev: e };
  if (e.polyTouch !== undefined) return { ...b, ctl: 'poly', value: e.value, ev: e };
  if (e.param) return { ...b, ctl: 'param', value: e.dataMsb, ev: e };
  return { ...b, ctl: e.sysex ? 'sysex' : 'code', value: 0, ev: e };
}
const seven = (v) => Math.max(0, Math.min(127, Math.round(v)));
export function fromGroove(e) {
  const { tick } = e;
  if (e.ctl === undefined) return { tick, note: e.note, vel: Math.max(1, seven(e.vel ?? 100)), gate: Math.max(0, Math.round(e.gate ?? 0)) };
  if (typeof e.ctl === 'number') return { tick, ctl: e.ctl, value: seven(e.value) };
  switch (e.ctl) {
    case 'bend': return { tick, bend: Math.max(0, Math.min(16383, Math.round(e.value))) - 8192 };
    case 'press': return { tick, touch: seven(e.value) };
    case 'prog': return { flag: 0, bank: [0, 0], ...e.ev, tick, program: seven(e.value) };
    case 'poly': return { polyTouch: 60, ...e.ev, tick, value: seven(e.value) };
    case 'param': return { ...e.ev, tick, dataMsb: seven(e.value) };
    default: return { ...e.ev, tick };
  }
}
/** Groove events of one part as track events: at one tick what is no note comes first (a voice before its notes). */
const trackOf = (list) => list.map(fromGroove).sort((a, b) => a.tick - b.tick || (a.note !== undefined) - (b.note !== undefined));
const endOf = (events) => events.reduce((m, e) => Math.max(m, e.tick + (e.gate ?? 0)), 0);
const upTo = (n, bar) => Math.max(1, Math.ceil(n / bar)) * bar;
const sig = (meter) => { const m = F.meterOf(meter); return [m.num, m.den]; };

const songCache = new WeakMap(); // song -> its pattern as the editors last had it
export const forget = (x) => { songCache.delete(x); };
/** What the pages change of a song, a style or the settings, for their undo (yamaha-item-undo.js); notes: the note editors' pattern too. */
export const snapshot = (x, notes = false) => U.snapshot(x, notes ? songCache.get(x) ?? null : null);
export function putBack(x, s) { U.putBack(x, s); if (s.notes) songCache.set(x, s.notes); else songCache.delete(x); }

export const readMeterTrack = (song) => F.readMeters(song.tracks[F.METER_TRACK]);
export const readPatternTrack = (song) => F.readPatterns(song.tracks[F.PATTERN_TRACK]);
export const readChordTrack = (song) => F.readChords(song.tracks[F.CHORD_TRACK]);
export const readTempoTrack = (song) => F.readTrack(song.tracks[F.TEMPO_TRACK]);
const firstMeter = (song) => { const m = readMeterTrack(song).items.find((e) => e.measure === 0); return m?.meter ?? 0x1c; };

/** A song's 32 tracks as one pattern. */
export function songPattern(song) {
  const old = songCache.get(song);
  if (old) return old;
  const meter = firstMeter(song), bar = F.meterTicks(meter), mutes = get(song.setup, SF.mutes);
  const tracks = song.tracks.slice(0, F.TRACKS).map((t) => F.readTrack(t));
  const p = sortEvents({
    name: nameOf('songs', song), ppq: F.PPQ, timeSig: sig(meter), tempo: get(song.setup, SF.tempo) / 10, swing: 0.5,
    length: upTo(Math.max(...tracks.map((t) => Math.max(t.length, endOf(t.events))), 8 * bar), bar),
    parts: tracks.map((t, i) => {
      const v = trackVoice(song, i, t.events), kit = X.isKitBank(v.msb);
      return { key: `t${i}`, label: trackLabel(song, i), kind: kit ? 'drum' : 'melodic', channel: i % 16, part: v.part, mute: !!((mutes >>> i) & 1),
        ...(kit ? { kit: kitKey(v.msb, v.pgm) } : {}), sound: { label: v.part === null ? 'MIDI out only' : X.voiceName(v.msb, v.lsb, v.pgm) } };
    }),
    events: tracks.flatMap((t, i) => t.events.map((e) => toGroove(e, `t${i}`))),
  });
  songCache.set(song, p);
  return p;
}
/** A track's number and name; the unit's own "track 5" isn't said twice. */
export const trackLabel = (song, i) => { const n = get(song.setup, SF.trackNames, i).trim(); return !n || n.toLowerCase().replace(/ +/, ' ') === `track ${i + 1}` ? `Track ${i + 1}` : `${i + 1} ${n}`; };
/** Put an edited pattern back into the song: only the tracks that changed are written again. */
export function keepSongPattern(song, p) {
  const old = songPattern(song);
  const longer = p.length !== old.length;
  for (let i = 0; i < F.TRACKS; i++) {
    const key = `t${i}`, now = p.events.filter((e) => e.part === key), was = old.events.filter((e) => e.part === key);
    if (!longer && now.length === was.length && now.every((e, k) => e === was[k])) continue;
    if (!now.length) { song.tracks[i] = new Uint8Array(0); continue; }
    const events = trackOf(now), last = events.at(-1).tick;
    const length = longer ? p.length : song.tracks[i].length ? Math.min(p.length, F.readTrack(song.tracks[i]).length) : 0;
    song.tracks[i] = F.writeTrack({ events, length: Math.max(last, length) });
  }
  if (p.tempo !== old.tempo) setTempos(song, p.tempo, tempoList(song));
  set(song.setup, SF.mutes, 0, p.parts.reduce((m, x, i) => (x.mute ? m + 2 ** i : m), 0));
  songCache.set(song, p);
}
/** The measures of a song: its longest track, by its meters. */
export function songMeasures(song) {
  const m = readMeterTrack(song), n = songPattern(song).length;
  let k = 0;
  while (k < 999 && MF.measureTicks(m.items, k) < n) k++;
  return Math.max(k, readPatternTrack(song).measures);
}

// ---- The song's measure tracks -------------------------------------------------------------------------------------
const track = (song, t, bytes) => { song.tracks[t] = bytes; };
/** The tempo changes after the start: [{ tick, tempo }]. */
export const tempoList = (song) => readTempoTrack(song).events.filter((e) => e.tempo !== undefined && e.tick > 0).map(({ tick, tempo }) => ({ tick, tempo }));
/** The song's tempo and its changes. The unit keeps the first tempo in the track too when there are changes. */
export function setTempos(song, tempo, list) {
  set(song.setup, SF.tempo, 0, Math.round(tempo * 10));
  const t = readTempoTrack(song), at = new Map(list.filter((e) => e.tick > 0).map((e) => [e.tick, e.tempo]));
  const events = [...t.events.filter((e) => e.tempo === undefined), ...(at.size ? [[0, tempo], ...at] : []).map(([tick, bpm]) => ({ tick, tempo: bpm }))].sort((a, b) => a.tick - b.tick);
  track(song, F.TEMPO_TRACK, events.length ? F.writeTrack({ events, length: Math.max(t.length, events.at(-1).tick) }) : new Uint8Array(0));
}
/** The meters: [{ measure, meter }]. Chords and tempo changes stay in their measure and beat. */
export function setMeters(song, items) {
  const old = readMeterTrack(song), chords = readChordTrack(song), tempos = tempoList(song);
  const list = [...new Map(items.map((e) => [e.measure, e])).values()].sort((a, b) => a.measure - b.measure);
  const placed = chords.items.map((c) => [c, MF.chordPlace(old.items, c.beat)]);
  track(song, F.METER_TRACK, list.length ? F.writeMeters({ items: list, measures: Math.max(old.measures, list.at(-1).measure + 1) }) : new Uint8Array(0));
  if (chords.items.length) setChords(song, placed.map(([c, at]) => ({ ...c, beat: MF.chordIndex(list, at.measure, Math.min(at.beat, MF.chordBeats(meterAt(list, at.measure)) - 1)) })));
  if (tempos.length) setTempos(song, get(song.setup, SF.tempo) / 10, tempos.map((e) => ({ tempo: e.tempo, tick: tickOf(list, placeOf(old.items, e.tick)) })));
  songCache.delete(song);
}
export const meterAt = (items, measure) => items.filter((e) => e.measure <= measure).at(-1)?.meter ?? 0x1c;
/** A tick as { measure, beat, clock } (beats of the meter, all from 0), and back. */
export function placeOf(items, tick) {
  let measure = 0;
  while (MF.measureTicks(items, measure + 1) <= tick) measure++;
  const left = tick - MF.measureTicks(items, measure), step = (F.PPQ * 4) / F.meterOf(meterAt(items, measure)).den;
  return { measure, beat: Math.floor(left / step), clock: left % step };
}
export function tickOf(items, { measure, beat, clock = 0 }) {
  const m = F.meterOf(meterAt(items, measure)), step = (F.PPQ * 4) / m.den;
  return MF.measureTicks(items, measure) + Math.min(beat, m.num - 1) * step + Math.min(clock, step - 1);
}
export function setChords(song, items) {
  const old = readChordTrack(song), list = [...new Map(items.map((e) => [e.beat, e])).values()].sort((a, b) => a.beat - b.beat);
  track(song, F.CHORD_TRACK, list.length ? F.writeChords({ items: list, beats: Math.max(old.beats, list.at(-1).beat + 1) }) : new Uint8Array(0));
}
export function setPatterns(song, items) {
  const old = readPatternTrack(song), list = [...new Map(items.map((e) => [e.measure, e])).values()].sort((a, b) => a.measure - b.measure);
  track(song, F.PATTERN_TRACK, list.length ? F.writePatterns({ items: list, measures: Math.max(old.measures, list.at(-1).measure + 1) }) : new Uint8Array(0));
}

// ---- User groove template ------------------------------------------------------------------------------------------
// 340 bytes, as the 100 presets: name (10), then 65 clock shifts (words), 65 gate times (words, 256 = 100%), 65 velocity
// offsets, the quantize value and 4 bytes. The entry after the last line of 8 beats repeats the first.
/** Lines in 8 beats by quantize value (1-9), and their distance in clocks (for the mixed ones: the smallest). */
export const GROOVE_LINES = [0, 64, 48, 32, 24, 16, 12, 8, 48, 32], GROOVE_STEP = [0, 60, 80, 120, 160, 240, 320, 480, 40, 80];
const word = (b, o) => (b[o] << 24 >> 16) | b[o + 1];
export function readTemplate(b) {
  return { name: String.fromCharCode(...b.subarray(0, 10)).trimEnd(), quantize: b[335],
    lines: Array.from({ length: 65 }, (_, i) => ({ clock: word(b, 10 + i * 2), gate: Math.round((word(b, 140 + i * 2) * 100) / 256), velocity: b[270 + i] << 24 >> 24 })) };
}
/** Change one line (key: clock, gate, velocity) or the quantize value in a copy of the template. */
export function editTemplate(bytes, i, key, v) {
  const b = Uint8Array.from(bytes), put16 = (o, x) => { b[o] = (x >> 8) & 255; b[o + 1] = x & 255; };
  if (key === 'quantize') { b[335] = v; return b; }
  const one = (k) => { if (key === 'clock') put16(10 + k * 2, v); else if (key === 'gate') put16(140 + k * 2, Math.round((v * 256) / 100)); else b[270 + k] = v & 255; };
  one(i);
  if (i === 0) one(GROOVE_LINES[b[335]] || 64);
  return b;
}

const phraseCache = new WeakMap(); // phrase bytes -> phrase
/** User phrase i (0-98) of a style, or null. */
export function userPhrase(style, i) {
  const b = style.phrases[i];
  if (!b?.length) return null;
  if (!phraseCache.has(b)) phraseCache.set(b, F.readPhrase(b));
  return phraseCache.get(b);
}
export function setPhrase(style, i, p) { style.phrases[i] = p ? F.writePhrase(p) : new Uint8Array(0); }
export const newPhrase = (style, { name = 'New phrase', measures = 1 } = {}) => {
  const meter = get(style.setup, YF.meter);
  return { name, measures, meter, bank: [0, 0], program: 0, high: 127, low: 0, highKey: 7, retrigger: 1, type: 0x11, root: 0, chord: 1, tempo: get(style.setup, YF.tempo) / 10, spare: [0, 0], events: [], length: measures * F.meterTicks(meter) };
};
/** A user phrase as a pattern of one part, and back. */
export function phrasePattern(ph) {
  const kit = X.isKitBank(ph.bank[0]);
  return sortEvents({ name: ph.name, ppq: F.PPQ, timeSig: sig(ph.meter), tempo: ph.tempo, swing: 0.5, length: ph.measures * F.meterTicks(ph.meter),
    parts: [{ key: 'p', label: ph.name || 'Phrase', kind: kit ? 'drum' : 'melodic', channel: 0, ...(kit ? { kit: kitKey(ph.bank[0], ph.program) } : {}), sound: { label: X.voiceName(...ph.bank, ph.program) } }],
    events: ph.events.map((e) => toGroove(e, 'p')) });
}
export function phraseFromPattern(ph, p) {
  const bar = F.meterTicks(ph.meter), measures = Math.max(1, Math.min(256, Math.round(p.length / bar)));
  return { ...ph, measures, length: measures * bar, tempo: Math.max(25, Math.min(300, p.tempo)), events: trackOf(p.events.filter((e) => e.tick < measures * bar)) };
}

// ---- Sections (patterns) ------------------------------------------------------------------------------------------
export const sectionLength = (style, s) => get(style.setup, YF.measures, s) + 1;
const blankSection = () => ({ tracks: Array.from({ length: 16 }, () => ({ items: [], measures: 0 })) });
export const readSection = (style, s) => F.readSection(style.sections[s]) ?? blankSection();
function writeSection(style, s, sec) {
  const measures = sectionLength(style, s);
  style.sections[s] = F.writeSection({ tracks: sec.tracks.map((t) => { const items = t.items.filter((e) => e.measure < measures); return { items, measures: items.length ? measures : 0 }; }) });
}
/** Put a phrase (a preset index, { user }, 'rest', or null: nothing) at a track and measure. */
export function setCell(style, s, t, measure, phrase) {
  const sec = readSection(style, s), items = sec.tracks[t].items.filter((e) => e.measure !== measure);
  if (phrase !== null) items.push({ measure, phrase });
  sec.tracks[t] = { ...sec.tracks[t], items: items.sort((a, b) => a.measure - b.measure) };
  writeSection(style, s, sec);
}
export function setSectionLength(style, s, measures) {
  const sec = readSection(style, s);
  set(style.setup, YF.measures, s, measures - 1);
  writeSection(style, s, sec);
}
/** Copy a section over another one of the same style. */
export function copySection(style, from, to) {
  style.sections[to] = Uint8Array.from(style.sections[from]);
  set(style.setup, YF.measures, to, get(style.setup, YF.measures, from));
}
export function phraseText(phrase, style) {
  if (phrase === 'rest') return { code: 'Rest', name: '', measures: 0 };
  if (typeof phrase === 'number') { const i = phraseInfo(phrase); return { code: i.code, name: i.name, measures: i.measures }; }
  const u = userPhrase(style, phrase.user);
  return { code: `US ${n3(phrase.user + 1)}`, name: u?.name ?? '(empty)', measures: u?.measures ?? 0 };
}
/** The sections (letters) of a style that use user phrase i. */
export const phraseUses = (style, i) => LETTERS.filter((_, s) => F.readSection(style.sections[s])?.tracks.some((t) => t.items.some((e) => e.phrase?.user === i)));

// ---- The live objects and a song's sounds -------------------------------------------------------------------------
/** The effects in a song's setup; a style's lie S.STYLE_EFFECTS lower. */
function readEffects(b, down = 0) {
  const effects = X.effectsInit();
  for (const [kind, a] of [['reverb', 0x00], ['chorus', 0x20], ['variation', 0x40]]) {
    effects[a] = b[S.EFFECT_AT[a] - down]; effects[a + 1] = b[S.EFFECT_AT[a + 1] - down];
    const t = X.typeOf(kind, effects);
    if (t) X.loadType(kind, t, effects);
  }
  for (const [a, at] of Object.entries(S.EFFECT_AT)) effects[a] = b[at - down];
  S.VARIATION_PARAMS.forEach((k, i) => { const at = S.VARIATION_AT + i * 2 - down, v = (b[at] << 8) | b[at + 1]; effects[0x42 + k * 2] = (v >> 7) & 127; effects[0x43 + k * 2] = v & 127; });
  return effects;
}
/** Write effects into a setup; false when some values have no place there (they have no screen on the unit). */
function writeEffects(b, effects, down = 0) {
  for (const [a, at] of Object.entries(S.EFFECT_AT)) b[at - down] = effects[a];
  S.VARIATION_PARAMS.forEach((k, i) => { const at = S.VARIATION_AT + i * 2 - down, v = effects[0x42 + k * 2] * 128 + effects[0x43 + k * 2]; b[at] = v >> 8; b[at + 1] = v & 255; });
  return readEffects(b, down).every((v, i) => v === effects[i]);
}
const NO_ROOM = 'effect parameters the QY700 has no screen for';
export const styleEffects = (style) => readEffects(style.setup, S.STYLE_EFFECTS);
export const setStyleEffects = (style, effects) => ({ lost: writeEffects(style.setup, effects, S.STYLE_EFFECTS) ? [] : [NO_ROOM] });
/** A style's own drum setup as drum setup 1 or 2 of the live page's data, and back. */
export function styleDrums(style, base, s = 0) {
  const d = Uint8Array.from(base ?? X.drumsInit());
  for (let n = 0; n < S.DRUM_NOTES; n++) for (const [k, at] of Object.entries(S.STYLE_DRUM_AT)) d[X.drumAt(s, S.DRUM_LOW + n, Number(k))] = style.setup[at + n];
  return d;
}
export function setStyleDrums(style, drums, s = 0) {
  for (let n = 0; n < S.DRUM_NOTES; n++) for (const [k, at] of Object.entries(S.STYLE_DRUM_AT)) style.setup[at + n] = drums[X.drumAt(s, S.DRUM_LOW + n, Number(k))];
}

/** A song's tone generator settings as the live pages' data: { parts, effects, drums }. Receive channels and what a song
 *  does not hold stay as in `base`. */
export function songSounds(song, base = {}) {
  const b = song.setup, parts = Uint8Array.from(base.parts ?? X.partsInit()), drums = Uint8Array.from(base.drums ?? X.drumsInit());
  for (let p = 0; p < X.PARTS; p++) for (const [a, at] of Object.entries(S.PART_AT)) {
    const o = p * X.PART_SIZE + Number(a);
    if (Number(a) === 9) { parts[o] = b[at + p] >> 4; parts[o + 1] = b[at + p] & 15; } else parts[o] = b[at + p] & 127;
  }
  for (let s = 0; s < 2; s++) for (let n = 0; n < S.DRUM_NOTES; n++) for (const [k, at] of Object.entries(S.DRUM_AT)) drums[X.drumAt(s, S.DRUM_LOW + n, Number(k))] = b[at + s * S.DRUM_NOTES + n];
  return { parts, effects: readEffects(b), drums };
}
/** The live pages' data into a song. What a song has no room for: { lost: [text] }. */
export function setSongSounds(song, { parts, effects, drums }) {
  const b = song.setup;
  for (let p = 0; p < X.PARTS; p++) {
    const o = p * X.PART_SIZE;
    for (const [a, at] of Object.entries(S.PART_AT)) b[at + p] = Number(a) === 9 ? (parts[o + 9] << 4) | parts[o + 10] : parts[o + Number(a)];
    const mode = parts[o + 7];
    if (mode > 1) { set(b, SF.drumKitBank, mode - 2, parts[o + 1]); set(b, SF.drumKit, mode - 2, parts[o + 3]); }
  }
  for (let s = 0; s < 2; s++) for (let n = 0; n < S.DRUM_NOTES; n++) for (const [k, at] of Object.entries(S.DRUM_AT)) b[at + s * S.DRUM_NOTES + n] = drums[X.drumAt(s, S.DRUM_LOW + n, Number(k))];
  const effectsFit = writeEffects(b, effects);
  const again = songSounds(song, { parts, drums }), lost = [];
  if (again.parts.some((v, i) => v !== parts[i])) lost.push('some part settings');
  if (!effectsFit) lost.push(NO_ROOM);
  if (again.drums.some((v, i) => v !== drums[i])) lost.push('some drum settings');
  songCache.delete(song);
  return { lost };
}
/** Another voice for a song's part; a kit bank turns a normal part into a drum part, as on the unit. */
export function setPartVoice(song, p, msb, lsb, pgm) {
  const b = song.setup, at = (a, v) => { b[S.PART_AT[a] + p] = v; };
  const list = X.voiceOptions(msb, lsb), voice = list.some(([v]) => v === pgm) ? pgm : list[0][0], kit = X.isKitBank(msb), mode = partAt(b, 7, p);
  at(1, msb); at(2, lsb); at(3, voice);
  if (kit !== mode > 0) at(7, kit ? 1 : 0);
  songCache.delete(song);
}

// ---- MIDI files ---------------------------------------------------------------------------------------------------
/** A song as a MIDI file; the play effects are settings, not notes, so the file has the notes as recorded. */
export function songToMidi(song) {
  const tempo = readTempoTrack(song).events.filter((e) => e.tempo !== undefined), report = [];
  const tracks = song.tracks.slice(0, F.TRACKS).map((b, i) => ({ i, ...F.readTrack(b) })).filter((t) => t.events.length)
    .map((t) => ({ name: get(song.setup, SF.trackNames, t.i), channel: t.i % 16, events: t.events, length: t.length }));
  const patterns = readPatternTrack(song).items.length;
  if (patterns) report.push('The pattern track is not in the file: its patterns play only on the QY700 (there, "Expand Backing" writes them to tracks 17-32).');
  const chords = readChordTrack(song).items.filter((c) => c.root < 12 && c.type < 28);
  return { report, bytes: MF.writeMidi({ name: nameOf('songs', song), tempo: get(song.setup, SF.tempo) / 10, tempos: tempo, meters: readMeterTrack(song).items, chords, tracks }) };
}
const songOf = (no, m, name) => {
  const song = emptySong(no), b = song.setup;
  set(b, SF.name, 0, (m.name || name || 'MIDI song').slice(0, 12));
  set(b, SF.tempo, 0, Math.round(m.tempo * 10));
  for (const t of m.tracks) {
    song.tracks[t.to] = F.writeTrack({ events: t.events, length: t.length });
    if (t.name) set(b, SF.trackNames, t.to, t.name.slice(0, 8));
    // the track plays the part and the MIDI channel of its file channel, as when the unit loads the file
    if (t.channel !== null && t.channel !== undefined) { set(b, SF.outA, t.to, t.channel); set(b, SF.toTg, t.to, t.channel); }
  }
  const last = Math.max(0, ...m.tracks.map((t) => t.length));
  // with tempo changes the unit keeps the first tempo in the track too
  if (m.tempos.length) song.tracks[F.TEMPO_TRACK] = F.writeTrack({ events: [{ tick: 0, tempo: m.tempo }, ...m.tempos], length: Math.max(last, m.tempos.at(-1).tick) });
  if (m.meters.length && !(m.meters.length === 1 && m.meters[0].measure === 0 && m.meters[0].meter === 0x1c)) song.tracks[F.METER_TRACK] = F.writeMeters({ items: m.meters, measures: m.meters.at(-1).measure + 1 });
  if (m.chords.length) song.tracks[F.CHORD_TRACK] = F.writeChords({ items: m.chords, beats: m.chords.at(-1).beat + 1 });
  return song;
};
/** A MIDI file (or a Yamaha ESEQ song) as a new song: { song, report }. */
export function songFromMidi(bytes, no, name = '') {
  const m = kindOf(bytes) === 'eseq' ? fromEseq(bytes) : MF.readMidi(bytes);
  if (!m.tracks.length) throw new Error('The file has no notes or controllers.');
  return { song: songOf(no, m, name), report: m.report };
}
function fromEseq(bytes) {
  const e = F.readEseq(bytes), ticks = (n) => (n.num * F.PPQ * 4) / n.den, meters = [];
  let at = 0, measure = 0, cur = { num: 4, den: 4 };
  for (const x of e.meters) {
    const meter = F.meterByte(x);
    if (![4, 8, 16].includes(x.den) || !(x.num >= 1 && x.num <= (x.den === 4 ? 8 : 16))) continue;
    measure += Math.round((x.tick - at) / ticks(cur)); at = x.tick; cur = x;
    meters.push({ measure, meter });
  }
  return { name: '', tempo: Math.max(25, Math.min(300, e.tempo)), tempos: e.tempos.filter((x) => x.tick > 0), meters, chords: [], report: [],
    tracks: e.tracks.map((events, to) => ({ to, name: '', channel: to < 16 ? to : null, events, length: events.at(-1)?.tick ?? 0 })).filter((t) => t.events.length) };
}
export const phraseToMidi = (ph) => MF.writeMidi({ name: ph.name, tempo: ph.tempo, meters: [{ measure: 0, meter: ph.meter }], tracks: [{ name: ph.name, channel: X.isKitBank(ph.bank[0]) ? 9 : 0,
  events: [{ tick: 0, program: ph.program, flag: 1, bank: ph.bank }, ...ph.events], length: ph.length }] });
/** The tracks of a MIDI file with notes: [{ i, label }] (to choose what becomes a phrase). */
export const midiTracks = (m) => m.tracks.filter((t) => t.events.some((e) => e.note !== undefined)).map((t) => ({ t, label: `${t.to + 1} ${t.name}`.trim() + ` (${t.events.filter((e) => e.note !== undefined).length} notes)` }));
/** A MIDI file's track as a phrase, on the base of phrase `ph` (its settings). */
export function phraseFromMidi(m, track, ph) {
  const meter = m.meters.find((e) => e.measure === 0)?.meter ?? 0x1c, bar = F.meterTicks(meter), report = [...m.report];
  const need = Math.max(1, Math.ceil(Math.max(...track.events.map((e) => e.tick + Math.min(1, e.gate ?? 0))) / bar)), measures = Math.min(256, need);
  if (need > measures) report.push(`The track has ${need} measures; a phrase holds 256. The rest is left out.`);
  // a voice at the start becomes the phrase's voice
  const first = track.events.find((e) => e.program !== undefined && e.tick < bar), note = track.events.find((e) => e.note !== undefined);
  const lead = first && first.tick <= note.tick ? first : null;
  const voice = lead ? { program: lead.program, bank: lead.flag ? lead.bank : track.channel === 9 ? [127, 0] : [0, 0] } : track.channel === 9 ? { program: 0, bank: [127, 0] } : { program: ph.program, bank: ph.bank };
  if (X.isKitBank(voice.bank[0]) && !X.voiceOptions(...voice.bank).some(([p]) => p === voice.program)) voice.program = 0;
  const kit = X.isKitBank(voice.bank[0]);
  return { report, phrase: { ...ph, ...voice, ...(kit ? { type: 0x03 } : ph.type === 0x03 ? { type: 0x11 } : {}), meter, measures, tempo: m.tempo, length: measures * bar, events: track.events.filter((e) => e !== lead && e.tick < measures * bar) } };
}

// ---- Disk names ---------------------------------------------------------------------------------------------------
/** A name for a disk file: 8 letters and numbers, free among `taken`. */
export function diskName(name, ext, taken = []) {
  const base = name.toUpperCase().replace(/[^A-Z0-9_-]+/g, '').slice(0, 8) || 'QY700';
  for (let i = 0; ; i++) { const s = i ? `${base.slice(0, 8 - String(i).length)}${i}` : base; if (!taken.includes(`${s}.${ext}`)) return `${s}.${ext}`; }
}
