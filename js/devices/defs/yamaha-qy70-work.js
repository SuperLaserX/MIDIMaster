// Yamaha QY70: what the Song, Pattern and Phrases pages do with songs and styles (yamaha-qy70-format.js). No screens and no MIDI
// here. What the QY700's tracks need just the same comes from its modules. docs/devices/yamaha-qy70.md.

import * as F from './yamaha-qy700-files.js';
import * as MF from './yamaha-qy700-smf.js';
import * as W7 from './yamaha-qy700-work.js';
import * as U from './yamaha-item-undo.js';
import * as Q from './yamaha-qy70-format.js';
import * as X from './yamaha-qy70-xg.js';
import { EDIT_NOTES, PANEL_BANKS, PRESET_STYLES } from './yamaha-qy70-data.js';
import { CATEGORIES, phraseCount, phraseInfo } from './yamaha-qy70-phrases.js';
import { sortEvents } from '../generic/groove/model.js';

const { SONG_FIELDS: SF, STYLE_FIELDS: YF, getField: get, setField: set } = Q;
const { toGroove, fromGroove, meterAt, placeOf, tickOf, midiTracks } = W7;
export { meterAt, placeOf, tickOf, midiTracks, fromGroove };
const n2 = (v) => String(v).padStart(2, '0'), n3 = (v) => String(v).padStart(3, '0');

// ---- Names ----------------------------------------------------------------------------------------------------------
export const itemLabel = (x) => `${x.tracks ? '' : 'U'}${n2(x.no + 1)} ${Q.nameOf(x) || '(no name)'}`;
/** A style as a song's pattern track names it: 0-63 user, 128-255 preset, 126 off, 127 end. */
export const styleText = (v) => (v === 126 ? 'Off' : v === 127 ? 'End' : v > 127 ? `${n3(v - 127)} ${PRESET_STYLES[v - 128]}` : `U${n2(v + 1)}`);
const PANEL = new Map(PANEL_BANKS[73].split('|').map((x) => { const i = x.indexOf(':'); return [Number(x.slice(0, i)), x.slice(i + 1)]; }));
/** The banks and voices of songs and styles: the live ones and the one the panel alone reaches. */
export const BANKS = [...X.BANK_OPTIONS.slice(0, X.BANK_OPTIONS.findIndex(([v]) => v > 73)), [73, 'Normal 073'], ...X.BANK_OPTIONS.filter(([v]) => v > 73)];
export const voiceOptions = (msb, lsb) => X.voiceOptions(msb, lsb).map(([p, l]) => (!msb && lsb === 73 && PANEL.has(p) ? [p, `${n3(p + 1)} ${PANEL.get(p)}`] : [p, l]));
export const voiceName = (msb, lsb, pgm) => (voiceOptions(msb, lsb).find(([p]) => p === pgm)?.[1] ?? n3(pgm + 1)).slice(4);
const kitKey = (msb, pgm) => `${msb}/${pgm}`;
/** A kit's instruments for the note editors. */
export function kitMap(key) {
  const [msb, pgm] = String(key).split('/').map(Number), kit = X.KITS.find((k) => k.msb === msb && k.pgm === pgm) ?? X.KITS[0];
  return { key, label: kit.name, map: X.kitNotes(kit.msb, kit.pgm).filter(([, n]) => n).map(([note, name]) => ({ note, sound: name, label: name })) };
}

// ---- Songs ----------------------------------------------------------------------------------------------------------
const trackOf = (list) => list.map(fromGroove).sort((a, b) => a.tick - b.tick || (a.note !== undefined) - (b.note !== undefined));
const endOf = (events) => events.reduce((m, e) => Math.max(m, e.tick + (e.gate ?? 0)), 0);
const upTo = (n, bar) => Math.max(1, Math.ceil(n / bar)) * bar;
const sig = (meter) => { const m = F.meterOf(meter); return [m.num, m.den]; };
const NONE = () => new Uint8Array(0);

export const readMeterTrack = (s) => F.readMeters(s.tracks[Q.METER_TRACK]);
export const readChordTrack = (s) => F.readChords(s.tracks[Q.CHORD_TRACK]);
export const readPatternTrack = (s) => Q.readPatterns(s.tracks[Q.PATTERN_TRACK]);
const readTempoTrack = (s) => F.readTrack(s.tracks[Q.TEMPO_TRACK]);
const firstMeter = (s) => readMeterTrack(s).items.find((e) => e.measure === 0)?.meter ?? 0x1c;

const cache = new WeakMap(); // song -> its pattern as the editors last had it
export const forget = (song) => { cache.delete(song); };
/** What the pages change of a song or a style, for their undo (yamaha-item-undo.js). notes: the note editors are open: their
 *  pattern too (it can be longer than its notes). */
export const snapshot = (x, notes = false) => U.snapshot(x, notes ? cache.get(x) ?? null : null);
export function putBack(x, s) { U.putBack(x, s); if (s.notes) cache.set(x, s.notes); else cache.delete(x); }
/** The voice a track plays with: its part's; a voice in the track counts first. */
export function trackVoice(song, t, events = []) {
  const v = { msb: get(song.setup, SF.bankMsb, t), lsb: get(song.setup, SF.bankLsb, t), pgm: get(song.setup, SF.program, t) }, e = events.find((x) => x.program !== undefined);
  return e ? { ...v, pgm: e.program, ...(e.flag ? { msb: e.bank[0], lsb: e.bank[1] } : {}) } : v;
}
/** The 16 tracks as one pattern of the note editors (generic/groove/model.js). */
export function songPattern(song) {
  if (cache.has(song)) return cache.get(song);
  const meter = firstMeter(song), bar = F.meterTicks(meter), mutes = get(song.setup, SF.mutes), tracks = song.tracks.slice(0, Q.TRACKS).map((t) => F.readTrack(t));
  const p = sortEvents({
    name: Q.nameOf(song), ppq: F.PPQ, timeSig: sig(meter), tempo: get(song.setup, SF.tempo) / 10, swing: 0.5,
    length: upTo(Math.max(...tracks.map((t) => Math.max(t.length, endOf(t.events))), 8 * bar), bar),
    parts: tracks.map((t, i) => {
      const v = trackVoice(song, i, t.events), kit = X.isKitBank(v.msb);
      return { key: `t${i}`, label: `Track ${i + 1}`, kind: kit ? 'drum' : 'melodic', channel: i, part: i, mute: !!((mutes >> i) & 1), ...(kit ? { kit: kitKey(v.msb, v.pgm) } : {}), sound: { label: voiceName(v.msb, v.lsb, v.pgm) } };
    }),
    events: tracks.flatMap((t, i) => t.events.map((e) => toGroove(e, `t${i}`))),
  });
  cache.set(song, p);
  return p;
}
/** Put an edited pattern back: only the tracks that changed are written again. */
export function keepSongPattern(song, p) {
  const old = songPattern(song), longer = p.length !== old.length;
  for (let i = 0; i < Q.TRACKS; i++) {
    const key = `t${i}`, now = p.events.filter((e) => e.part === key), was = old.events.filter((e) => e.part === key);
    if (!longer && now.length === was.length && now.every((e, k) => e === was[k])) continue;
    if (!now.length) { song.tracks[i] = NONE(); continue; }
    const events = trackOf(now), length = longer ? p.length : song.tracks[i].length ? Math.min(p.length, F.readTrack(song.tracks[i]).length) : 0;
    song.tracks[i] = F.writeTrack({ events, length: Math.max(events.at(-1).tick, length) });
  }
  if (p.tempo !== old.tempo) setTempos(song, p.tempo, tempoList(song));
  set(song.setup, SF.mutes, 0, p.parts.reduce((m, x, i) => (x.mute ? m | (1 << i) : m), 0));
  cache.set(song, p);
}
/** A song's measures: its longest track, by its meters. */
export function songMeasures(song) {
  const m = readMeterTrack(song), n = Math.max(0, ...song.tracks.slice(0, Q.TRACKS).map((t) => F.readTrack(t).length));
  let k = 0;
  while (k < 999 && MF.measureTicks(m.items, k) < n) k++;
  return Math.max(k, readPatternTrack(song).measures);
}
/** The tempo changes after the start: [{ tick, tempo }]. */
export const tempoList = (song) => readTempoTrack(song).events.filter((e) => e.tempo !== undefined && e.tick > 0).map(({ tick, tempo }) => ({ tick, tempo }));
export function setTempos(song, tempo, list) {
  set(song.setup, SF.tempo, 0, Math.round(tempo * 10));
  const t = readTempoTrack(song), at = new Map(list.filter((e) => e.tick > 0).map((e) => [e.tick, e.tempo]));
  const events = [...t.events.filter((e) => e.tempo === undefined), ...(at.size ? [[0, tempo], ...at] : []).map(([tick, bpm]) => ({ tick, tempo: bpm }))].sort((a, b) => a.tick - b.tick);
  song.tracks[Q.TEMPO_TRACK] = events.length ? F.writeTrack({ events, length: Math.max(t.length, events.at(-1).tick) }) : NONE();
}
/** The meters: [{ measure, meter }]. Chords and tempo changes stay in their measure and beat. */
export function setMeters(song, items) {
  const old = readMeterTrack(song), chords = readChordTrack(song), tempos = tempoList(song), list = [...new Map(items.map((e) => [e.measure, e])).values()].sort((a, b) => a.measure - b.measure);
  const placed = chords.items.map((c) => [c, MF.chordPlace(old.items, c.beat)]);
  song.tracks[Q.METER_TRACK] = list.length ? F.writeMeters({ items: list, measures: Math.max(old.measures, list.at(-1).measure + 1) }) : NONE();
  if (placed.length) setChords(song, placed.map(([c, at]) => ({ ...c, beat: MF.chordIndex(list, at.measure, Math.min(at.beat, MF.chordBeats(meterAt(list, at.measure)) - 1)) })));
  if (tempos.length) setTempos(song, get(song.setup, SF.tempo) / 10, tempos.map((e) => ({ tempo: e.tempo, tick: tickOf(list, placeOf(old.items, e.tick)) })));
  forget(song);
}
/** The chords. The QY700's pushes of a triplet (3, 4) become plain ones: the QY70 has none. A chord template still plays
 *  instead of them while the song's chord source is one. */
export function setChords(song, items) {
  const old = readChordTrack(song), list = [...new Map(items.map((e) => [e.beat, e.push > 2 ? { ...e, push: e.push - 2 } : e])).values()].sort((a, b) => a.beat - b.beat);
  song.tracks[Q.CHORD_TRACK] = list.length ? Q.writeChords({ items: list, beats: Math.max(old.beats, list.at(-1).beat + 1) }) : NONE();
}
export function setPatterns(song, items) {
  const old = readPatternTrack(song), list = [...new Map(items.map((e) => [e.measure, e])).values()].sort((a, b) => a.measure - b.measure);
  song.tracks[Q.PATTERN_TRACK] = list.length ? Q.writePatterns({ items: list, measures: Math.max(old.measures, list.at(-1).measure + 1) }) : NONE();
}

// ---- A song's sounds and the live pages ------------------------------------------------------------------------------
const setups = (at, s) => at + s * EDIT_NOTES.length;
function readVariation(b, effects, at, params) { params.forEach((k, i) => { const v = (b[at + i * 2] << 8) | b[at + i * 2 + 1]; effects[0x42 + k * 2] = (v >> 7) & 127; effects[0x43 + k * 2] = v & 127; }); }
function writeVariation(b, effects, at, params) { params.forEach((k, i) => { const v = effects[0x42 + k * 2] * 128 + effects[0x43 + k * 2]; b[at + i * 2] = v >> 8; b[at + i * 2 + 1] = v & 255; }); }
/** A song's effects as the live page's data; what a song does not hold gets the values the unit sets with the types. */
export function songEffects(song) {
  const b = song.setup, d = X.effectsInit();
  for (const [kind, a] of [['reverb', 0], ['chorus', 0x20], ['variation', 0x40]]) {
    d[a] = b[Q.EFFECT_AT[a]]; d[a + 1] = b[Q.EFFECT_AT[a + 1]];
    const t = X.typeOf(kind, d);
    if (t) X.loadType(kind, t, d);
  }
  for (const [a, at] of Object.entries(Q.EFFECT_AT)) d[a] = b[at];
  readVariation(b, d, Q.VARIATION_AT, Q.VARIATION_PARAMS);
  return d;
}
/** A song's tone generator settings as the live pages' data. Channels and what a song does not hold stay as in `base`. */
export function songSounds(song, base = {}) {
  const b = song.setup, parts = Uint8Array.from(base.parts ?? X.partsInit()), drums = Uint8Array.from(base.drums ?? X.drumsInit());
  for (let p = 0; p < X.PARTS; p++) for (const [a, at] of Object.entries(Q.PART_AT)) parts[p * X.PART_SIZE + Number(a)] = b[at + p] & 127;
  for (let s = 0; s < 2; s++) {
    X.loadKit(drums, s, get(b, SF.drumKitBank, s), get(b, SF.drumKit, s));
    EDIT_NOTES.forEach((note, n) => { for (const [k, at] of Object.entries(Q.DRUM_AT)) drums[X.drumAt(s, note, Number(k))] = b[setups(at, s) + n]; });
  }
  return { parts, effects: songEffects(song), drums };
}
/** The live pages' data into a song: { lost: [what a song has no room for] }. */
export function setSongSounds(song, { parts, effects, drums }) {
  const b = song.setup, lost = [];
  for (let p = 0; p < X.PARTS; p++) {
    const o = p * X.PART_SIZE, mode = parts[o + 7];
    for (const [a, at] of Object.entries(Q.PART_AT)) b[at + p] = parts[o + Number(a)];
    if (mode > 1) { set(b, SF.drumKitBank, mode - 2, parts[o + 1]); set(b, SF.drumKit, mode - 2, parts[o + 3]); }
  }
  for (let s = 0; s < 2; s++) EDIT_NOTES.forEach((note, n) => { for (const [k, at] of Object.entries(Q.DRUM_AT)) b[setups(at, s) + n] = drums[X.drumAt(s, note, Number(k))]; });
  for (const [a, at] of Object.entries(Q.EFFECT_AT)) b[at] = effects[a];
  writeVariation(b, effects, Q.VARIATION_AT, Q.VARIATION_PARAMS);
  const again = songSounds(song, { parts });
  if (again.parts.some((v, i) => v !== parts[i])) lost.push('some part settings');
  if (songEffects(song).some((v, i) => v !== effects[i])) lost.push('some effect settings');
  if (again.drums.some((v, i) => v !== drums[i])) lost.push('drum settings other than those of the 16 instruments on the QY70\'s drum edit page');
  forget(song);
  return { lost };
}
/** A kit's own settings for the 16 instruments, as the unit loads them into a drum setup. */
function loadKitInto(b, at, msb, pgm) {
  const d = X.drumsInit();
  X.loadKit(d, 0, msb, pgm);
  for (const [k, o] of Object.entries(at)) EDIT_NOTES.forEach((note, n) => { b[o + n] = d[X.drumAt(0, note, Number(k))]; });
}
const songDrums = (s) => Object.fromEntries(Object.entries(Q.DRUM_AT).map(([k, at]) => [k, setups(at, s)]));
/** Another voice for part p; a kit bank turns a normal part into a drum part, as on the unit. */
export function setPartVoice(song, p, msb, lsb, pgm) {
  putVoice(song.setup, SF, p, msb, lsb, pgm);
  const b = song.setup, s = get(b, SF.partMode, p) - 2;
  // a drum setup has one kit: its parts all get it, and the kit's own settings go into the setup
  if (s >= 0) {
    const kit = get(b, SF.program, p);
    set(b, SF.drumKitBank, s, msb); set(b, SF.drumKit, s, kit);
    for (let q = 0; q < X.PARTS; q++) if (get(b, SF.partMode, q) === s + 2) { set(b, SF.bankMsb, q, msb); set(b, SF.bankLsb, q, lsb); set(b, SF.program, q, kit); }
    loadKitInto(b, songDrums(s), msb, kit);
  }
  forget(song);
}
/** Another mode for part p: a drum setup brings its kit, the mode Drum a kit, the mode Normal a voice. */
export function setPartMode(song, p, mode) {
  const b = song.setup, put = (m, l, v) => { set(b, SF.bankMsb, p, m); set(b, SF.bankLsb, p, l); set(b, SF.program, p, v); };
  set(b, SF.partMode, p, mode);
  if (mode > 1) put(get(b, SF.drumKitBank, mode - 2), 0, get(b, SF.drumKit, mode - 2));
  else if (X.isKitBank(get(b, SF.bankMsb, p)) !== mode > 0) put(mode ? 127 : 0, 0, 0);
  forget(song);
}
function putVoice(b, D, i, msb, lsb, pgm) {
  const list = voiceOptions(msb, lsb), v = list.some(([x]) => x === pgm) ? pgm : list[0][0], kit = X.isKitBank(msb), mode = get(b, D.partMode, i);
  set(b, D.bankMsb, i, msb); set(b, D.bankLsb, i, lsb); set(b, D.program, i, v);
  if (kit !== mode > 0) set(b, D.partMode, i, kit ? 1 : 0);
}

// ---- Styles ---------------------------------------------------------------------------------------------------------
export const cellAt = (s, t) => s * Q.STYLE_TRACKS + t;
const DRUMS = ['Da', 'Db', 'Fa', 'Fb'], MELODIC = ['Ga', 'Gb', 'GR', 'KC', 'KR', 'PD', 'BR', 'SE'];
/** The preset categories a track takes. */
export const categoriesOf = (t) => { const names = t < 2 ? DRUMS : t === 2 ? ['PC'] : t === 3 ? ['Ba', 'Bb'] : MELODIC; return CATEGORIES.filter(([, n]) => names.includes(n)); };
/** The phrase of a section's track: null, { user } or { code, no } (code: category and beat). */
export function readCell(style, s, t) {
  const i = cellAt(s, t), code = get(style.setup, YF.category, i), no = get(style.setup, YF.phrase, i);
  return code === Q.NO_PHRASE ? null : (code & 0xf8) === Q.USER ? { user: no } : { code, no };
}
export function setCell(style, s, t, phrase) {
  const i = cellAt(s, t), to = phrase === null ? [Q.NO_PHRASE, 0] : phrase.user !== undefined ? [Q.USER, phrase.user] : [phrase.code, phrase.no];
  set(style.setup, YF.category, i, to[0]); set(style.setup, YF.phrase, i, to[1]);
}
const BEAT = ['', '16', '8', '3/4'];
export const BEATS = [[1, '16 beat'], [2, '8 beat'], [3, '3/4, 6/8']];
export function phraseText(phrase, style) {
  if (!phrase) return { code: '', name: '', measures: 0 };
  if (phrase.user !== undefined) { const u = userPhrase(style, phrase.user); return { code: `US ${n3(phrase.user + 1)}`, name: u ? 'User' : '(empty)', measures: u?.measures ?? 0 }; }
  const i = phraseInfo(phrase.code, phrase.no), c = CATEGORIES.find(([v]) => v === (phrase.code & 0xf8));
  return { code: `${c?.[1] ?? '?'} ${BEAT[phrase.code & 7] ?? ''} ${n3(phrase.no + 1)}`, name: i?.name ?? '', measures: i?.measures ?? 0 };
}
export const presetList = (code) => Array.from({ length: phraseCount(code) }, (_, no) => ({ no, ...phraseInfo(code, no) }));
export const copySection = (style, from, to) => {
  for (let t = 0; t < Q.STYLE_TRACKS; t++) setCell(style, to, t, readCell(style, from, t));
  for (const d of [YF.measures, YF.root, YF.type, YF.bass]) set(style.setup, d, to, get(style.setup, d, from));
};
/** A voice of its own for track t (without one it plays the voices of its phrases). */
export function setTrackVoice(style, t, msb, lsb, pgm) {
  const b = style.setup;
  putVoice(b, YF, t, msb, lsb, pgm);
  set(b, YF.ownVoice, 0, get(b, YF.ownVoice) | (1 << t));
  if (get(b, YF.partMode, t) !== 4) return;
  const kit = get(b, YF.program, t);
  set(b, YF.drumKitBank, 0, msb); set(b, YF.drumKit, 0, kit);
  loadKitInto(b, Q.STYLE_DRUM_AT, msb, kit);
}
export function setTrackMode(style, t, mode) {
  const b = style.setup, put = (m, l, v) => { set(b, YF.bankMsb, t, m); set(b, YF.bankLsb, t, l); set(b, YF.program, t, v); };
  set(b, YF.partMode, t, mode);
  if (mode === 4) put(get(b, YF.drumKitBank), 0, get(b, YF.drumKit));
  else if (X.isKitBank(get(b, YF.bankMsb, t)) !== mode > 0) put(mode ? 127 : 0, 0, 0);
}
/** The style's drum setup as the live page's drum setup 1 over `base`, and back. */
export function styleDrums(style, base = X.drumsInit()) {
  const d = Uint8Array.from(base), b = style.setup;
  X.loadKit(d, 0, get(b, YF.drumKitBank), get(b, YF.drumKit));
  for (const [k, at] of Object.entries(Q.STYLE_DRUM_AT)) EDIT_NOTES.forEach((note, n) => { d[X.drumAt(0, note, Number(k))] = b[at + n]; });
  return d;
}
export function setStyleDrums(style, d) {
  for (const [k, at] of Object.entries(Q.STYLE_DRUM_AT)) EDIT_NOTES.forEach((note, n) => { style.setup[at + n] = d[X.drumAt(0, note, Number(k))]; });
  const again = styleDrums(style, d), n = X.drumAt(1, 13, 0);
  return { lost: again.subarray(0, n).some((v, i) => v !== d[i]) ? ['drum settings other than those of the 16 instruments on the QY70\'s drum edit page'] : [] };
}
/** The variation effect a style brings, as the live page's data over `base`, and back. */
export function styleVariation(style, base = X.effectsInit()) {
  const d = Uint8Array.from(base), b = style.setup;
  d[0x40] = b[Q.STYLE_EFFECT_AT[0x40]]; d[0x41] = b[Q.STYLE_EFFECT_AT[0x41]];
  const t = X.typeOf('variation', d);
  if (t) X.loadType('variation', t, d);
  for (const [a, at] of Object.entries(Q.STYLE_EFFECT_AT)) d[a] = b[at];
  readVariation(b, d, Q.STYLE_VARIATION_AT, Q.STYLE_VARIATION_PARAMS);
  return d;
}
export function setStyleVariation(style, d) {
  for (const [a, at] of Object.entries(Q.STYLE_EFFECT_AT)) style.setup[at] = d[a];
  writeVariation(style.setup, d, Q.STYLE_VARIATION_AT, Q.STYLE_VARIATION_PARAMS);
  return { lost: styleVariation(style, d).some((v, i) => i > 0x3f && i < 0x56 && v !== d[i]) ? ['variation parameters after the fifth'] : [] };
}

const phrases = new WeakMap(); // phrase bytes -> phrase
/** User phrase i (0-47) of a style, or null. */
export function userPhrase(style, i) {
  const b = style.phrases[i];
  if (!b?.length) return null;
  if (!phrases.has(b)) phrases.set(b, F.readPhrase(b));
  return phrases.get(b);
}
export function setPhrase(style, i, p) { style.phrases[i] = p ? F.writePhrase(p) : NONE(); }
/** The phrase types the QY70's own phrases use. */
export const PHRASE_TYPES = [0x10, 0x20, 0x12, 0x14, 0x03].map((t) => F.PHRASE_TYPES.find(([v]) => v === t));
/** An empty phrase for track t: how the QY70's own phrases of such a track are set. */
export const newPhrase = (style, t = 4) => ({ name: 'User', measures: 1, meter: get(style.setup, YF.meter), bank: t < 3 ? [127, 0] : [0, 0], program: t === 3 ? 33 : 0, high: 127, low: 0, highKey: 7,
  retrigger: t < 3 ? 0 : 1, type: t < 3 ? 0x03 : t === 3 ? 0x12 : 0x14, root: 0, chord: 0, tempo: get(style.setup, YF.tempo) / 10, spare: [0, 0], events: [], length: F.meterTicks(get(style.setup, YF.meter)) });
/** A user phrase as a pattern of one part, and back. */
export function phrasePattern(ph) {
  const p = W7.phrasePattern(ph);
  p.parts[0].sound = { label: voiceName(...ph.bank, ph.program) };
  return p;
}
export function phraseFromPattern(ph, p) {
  const bar = F.meterTicks(ph.meter), x = W7.phraseFromPattern(ph, p);
  return x.measures > Q.MAX_MEASURES ? { ...x, measures: Q.MAX_MEASURES, length: Q.MAX_MEASURES * bar, events: x.events.filter((e) => e.tick < Q.MAX_MEASURES * bar) } : x;
}
export const phraseToMidi = W7.phraseToMidi;
export function phraseFromMidi(m, track, ph) {
  const r = W7.phraseFromMidi(m, track, ph), bar = F.meterTicks(r.phrase.meter), report = unit(r.report);
  if (r.phrase.measures <= Q.MAX_MEASURES) return { ...r, report };
  report.push(`The track has ${r.phrase.measures} measures; a phrase holds ${Q.MAX_MEASURES}. The rest is left out.`);
  return { report, phrase: { ...r.phrase, measures: Q.MAX_MEASURES, length: Q.MAX_MEASURES * bar, events: r.phrase.events.filter((e) => e.tick < Q.MAX_MEASURES * bar) } };
}
/** The sections that use user phrase i. */
export const phraseUses = (style, i) => Q.SECTION_NAMES.filter((_, s) => Array.from({ length: Q.STYLE_TRACKS }, (_x, t) => readCell(style, s, t)).some((c) => c?.user === i));
/** The track that uses user phrase i first, or -1. */
export function trackOfPhrase(style, i) {
  for (let s = 0; s < Q.SECTIONS; s++) for (let t = 0; t < Q.STYLE_TRACKS; t++) if (readCell(style, s, t)?.user === i) return t;
  return -1;
}

// ---- MIDI files -----------------------------------------------------------------------------------------------------
const unit = (list) => list.filter((s) => !/ has 32\./.test(s)).map((s) => s.replaceAll('QY700', 'QY70'));
/** A song as a MIDI file: the 16 tracks as recorded, tempo, meters and chords. */
export function songToMidi(song) {
  const report = [], tempos = readTempoTrack(song).events.filter((e) => e.tempo !== undefined);
  const tracks = song.tracks.slice(0, Q.TRACKS).map((b, i) => ({ i, ...F.readTrack(b) })).filter((t) => t.events.length).map((t) => {
    const v = trackVoice(song, t.i, t.events), own = t.events.some((e) => e.program !== undefined && e.tick === 0);
    return { name: `Track ${t.i + 1}`, channel: t.i, length: t.length, events: own ? t.events : [{ tick: 0, program: v.pgm, flag: 1, bank: [v.msb, v.lsb] }, ...t.events] };
  });
  if (readPatternTrack(song).items.length) report.push('The pattern track is not in the file: its patterns play only on the QY70 (there, the job "Expand Backing" writes them to tracks).');
  const chords = readChordTrack(song).items.filter((c) => c.root < 12 && c.type < 28);
  return { report, bytes: MF.writeMidi({ name: Q.nameOf(song), tempo: get(song.setup, SF.tempo) / 10, tempos, meters: readMeterTrack(song).items, chords, tracks }) };
}
/** A MIDI file as a song: file tracks go to the song tracks of their channel numbers; more than 16 are left out. */
export function songFromMidi(bytes, no, name = '') {
  const m = MF.readMidi(bytes), song = Q.emptySong(no), report = unit(m.report), used = new Set(), left = [];
  set(song.setup, SF.name, 0, (m.name || name).replace(/[^\x20-\x7e]/g, ' ').slice(0, 8));
  for (const t of m.tracks) {
    // a track plays the part of its number, so a track goes where its channel says as long as that is free
    let to = t.channel ?? t.to;
    if (used.has(to)) to = Array.from({ length: Q.TRACKS }, (_, i) => i).find((i) => !used.has(i) && !m.tracks.some((x) => x.channel === i)) ?? -1;
    if (to < 0) { left.push(t); continue; }
    used.add(to);
    const lead = t.events.find((e) => e.program !== undefined), note = t.events.find((e) => e.note !== undefined), drum = t.channel === 9 && !lead?.flag;
    const voice = lead && (!note || lead.tick <= note.tick) ? lead : null;
    if (voice || drum || to === 9) setPartVoice(song, to, ...(voice?.flag ? voice.bank : drum ? [127, 0] : [0, 0]), voice?.program ?? 0);
    const events = t.events.filter((e) => e !== voice);
    if (events.length) song.tracks[to] = F.writeTrack({ events, length: Math.max(t.length, events.at(-1).tick) });
  }
  if (left.length) report.push(`${left.length} track${left.length > 1 ? 's' : ''} left out: the QY70 has ${Q.TRACKS}.`);
  setTempos(song, m.tempo, m.tempos);
  if (m.meters.length) song.tracks[Q.METER_TRACK] = F.writeMeters({ items: m.meters, measures: m.meters.at(-1).measure + 1 });
  if (m.chords.length) setChords(song, m.chords);
  return { song, report };
}
