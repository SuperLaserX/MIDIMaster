// Yamaha RS7000: the songs, styles, chains and samples open in the editor (from .R2A, .R2S, .R2P with their .R3A, .R3S, .R3P, and MIDI
// files) and what its pages do with them. The most of it is the RM1x's too: yamaha-remix-work.js.
//
// ws = { name, settings, songs, styles, chains, samples: [{ no, name, elements | null }], common (256 bytes), waiting, changed }
// A sample voice is a place in a table (program -> sample number): 128 of the song or style itself, 128 common ones. A song or style repeats the
// common ones it plays in the second half of its own table.
// waiting: the samples whose data is in a second file that is not open yet: Map(file name without ending -> Map(row there -> sample))

import * as F from './yamaha-rs7000-files.js';
import * as S from './yamaha-rs7000-setup.js';
import * as X from './yamaha-rs7000-tg.js';
import * as WAVES from './yamaha-rs7000-samples.js';
import { emptySongSetup, emptyStyleSetup } from './yamaha-rs7000-empty.js';
import { PHRASE_KINDS as KINDS } from './yamaha-rm1x-data.js';
import { remixWork } from './yamaha-remix-work.js';
import * as WORK_MAP from './yamaha-remix-work.js';

export { fromGroove, meterAt, placeOf, tickOf, midiTracks, LETTERS } from './yamaha-remix-work.js';
const { SONG_FIELDS: SF, STYLE_FIELDS: YF, getField: get, setField: set } = S;

const noScenes = () => Array.from({ length: F.SCENES }, () => null), none = () => new Uint8Array(0), noTable = (n) => new Uint8Array(n * 2).fill(255);
export function empty(kind, no) {
  if (kind === 'songs') return { no, tracks: Array.from({ length: F.SONG_TRACKS }, none), setup: emptySongSetup(), scenes: noScenes() };
  if (kind === 'styles') return { no, phrases: Array.from({ length: F.USER_PHRASES }, none), setup: emptyStyleSetup(), scenes: noScenes() };
  return { no, name: '', tempo: 120, tracks: Array.from({ length: 4 }, none) };
}
// ---- Preset phrases: 24 kinds of 8 categories. Their names and notes are in a memory chip of the unit that no file holds.
export const PHRASE_KINDS = [...KINDS, ...['AA', 'BB', 'CC', 'DD', 'EE', 'FF', 'GG', 'HH'].map((k) => [k, `Group ${k}`])];
export const PHRASE_CATEGORIES = Array.from({ length: PHRASE_KINDS.length * 8 }, (_, i) => i);
const PHRASES = Array.from({ length: 256 }, () => ({ name: '', measures: 0 }));
export const presetPhrases = () => PHRASES;

// ---- Voices -------------------------------------------------------------------------------------------------------
export const isStyle = (x) => !!x.phrases;
export const fieldsOf = (x) => (isStyle(x) ? YF : SF);
export const parts = (x) => S.partsOf(x.setup, isStyle(x));
export const effects = (x) => S.effectsOf(x.setup, isStyle(x));
export const volume = (x) => x.setup[S.volumeAt(isStyle(x))];
export const setVolume = (x, v) => { x.setup[S.volumeAt(isStyle(x))] = v; };
export const partVoice = (x, p) => { const b = parts(x), o = p * X.PART_SIZE; return { msb: b[o], lsb: b[o + 1], pgm: b[o + 2] }; };
/** Another voice for a track, with what the unit sets by it; a style then plays the track with it and not with the phrase's voice. */
export function setPartVoice(x, p, msb, lsb, pgm) {
  const b = parts(x), at = (k) => X.PARAMS.parts.find((q) => q.key === `p${p}_${k}`);
  at('bank').set(b, msb * 128 + lsb);
  if (X.voiceOptions(msb, lsb).some(([v]) => v === pgm)) at('voice').set(b, pgm);
  if (isStyle(x)) set(x.setup, YF.ownVoice, p, 1);
  WORK.forget(x);
}

const WORK = remixWork({ name: 'RS7000', F, S, X, empty, partVoice, ownVoice: (style, t) => get(style.setup, YF.ownVoice, t), PHRASE_KINDS, presetPhrases, phrasePlace: 0 });
export const { find, freeNo, put, remove, nameOf, itemLabel, setName, renumber, diskName, kitMap, forget, snapshot, putBack, readMeterTrack, readTempoTrack, songPattern, keepSongPattern, songMeasures, usedTracks, tempoList, setTempos, readChain, setChain, kindCode, cellAt, setCell, cellText, sectionLength, copySection, sectionUsed, phraseUses, phraseTrack, userPhrase, setPhrase, newPhrase, phraseVoice, phrasePattern, phraseFromPattern, songToMidi, songFromMidi, phraseToMidi, phraseFromMidi, MAX } = WORK;
export const newWork = () => ({ ...WORK.newWork(), samples: [], common: noTable(F.COMMON), waiting: new Map() });

// ---- Chains: their tempo and its changes --------------------------------------------------------------------------
const TEMPO = 2; // its four tracks: styles and sections, not used, tempo, scenes
const BAR = F.PPQ * 4;
/** The tempo changes of a chain after its start: [{ measure, tempo }]. */
export const chainTempos = (c) => F.readTrack(c.tracks[TEMPO]).events.filter((e) => e.tempo !== undefined && e.tick > 0).map((e) => ({ measure: Math.floor(e.tick / BAR), tempo: e.tempo }));
export function setChainTempos(c, tempo, list) {
  c.tempo = tempo;
  const at = new Map(list.filter((e) => e.measure > 0).map((e) => [e.measure * BAR, e.tempo])), events = [...(at.size ? [[0, tempo], ...at] : [])].map(([tick, bpm]) => ({ tick, tempo: bpm })).sort((a, b) => a.tick - b.tick);
  c.tracks[TEMPO] = events.length ? F.writeTrack({ events, length: events.at(-1).tick }) : none();
}

// ---- Scenes: what a song or chain calls up while it plays ----------------------------------------------------------
const sceneTrack = (x) => (x.setup ? F.SCENE_TRACK : 3);
/** [{ tick, kind, value }], as readSceneTrack gives them. */
export const sceneEvents = (x) => F.readSceneTrack(x.tracks[sceneTrack(x)]).events;
export function setSceneEvents(x, events) { const old = F.readSceneTrack(x.tracks[sceneTrack(x)]); x.tracks[sceneTrack(x)] = F.writeSceneTrack({ events, length: Math.max(old.length, 0, ...events.map((e) => e.tick)) }); }
/** Other time signatures: the scenes stay in their measure and beat, as the tempo changes do. */
export function setMeters(song, items) {
  const events = sceneEvents(song), old = readMeterTrack(song).items;
  WORK.setMeters(song, items);
  if (events.length) { const now = readMeterTrack(song).items; setSceneEvents(song, events.map((e) => ({ ...e, tick: WORK_MAP.tickOf(now, WORK_MAP.placeOf(old, e.tick)) }))); }
}

// ---- Samples ------------------------------------------------------------------------------------------------------
const word = (t, i) => (t[i * 2] << 8) | t[i * 2 + 1], putWord = (t, i, v) => { t[i * 2] = v >> 8; t[i * 2 + 1] = v & 255; };
export const NO_SAMPLE = 0xffff;
/** The table of sample voices of a song or style, or the common one (x null). */
export const tableOf = (ws, x) => (x ? F.voiceTable(x.setup).subarray(0, F.COMMON * 2) : ws.common);
export const sampleAt = (table, pgm) => word(table, pgm);
export const setSampleAt = putWord;
export const sample = (ws, no) => ws.samples.find((s) => s.no === no) ?? null;
export const freeSample = (ws) => Array.from({ length: F.SAMPLES }, (_, i) => i).findIndex((no) => !sample(ws, no));
export function putSample(ws, s) { ws.samples = [...ws.samples.filter((x) => x.no !== s.no), s].sort((a, b) => a.no - b.no); ws.changed = true; }
/** Where a sample is a voice: ["Song 01 ... 003", "Common 012"]. */
export function sampleUses(ws, no) {
  const at = (t, label) => Array.from({ length: t.length / 2 }, (_, i) => i).filter((i) => word(t, i) === no).map((i) => `${label} ${String(i + 1).padStart(3, '0')}`);
  return [...ws.songs.flatMap((x) => at(tableOf(ws, x), `Song ${itemLabel('songs', x)}, voice`)), ...ws.styles.flatMap((x) => at(tableOf(ws, x), `Style ${itemLabel('styles', x)}, voice`)), ...at(ws.common, 'Common sample voice')];
}
/** Take a sample out: its voices become empty. */
export function removeSample(ws, no) {
  for (const t of [...ws.songs, ...ws.styles].map((x) => tableOf(ws, x)).concat([ws.common])) for (let i = 0; i < t.length / 2; i++) if (word(t, i) === no) putWord(t, i, NO_SAMPLE);
  ws.samples = ws.samples.filter((s) => s.no !== no); ws.changed = true;
}
/** The name of a sample voice: lsb 0 of the song or style x, 1 a common one. */
export const sampleVoiceName = (ws, x, lsb, pgm) => sample(ws, word(tableOf(ws, lsb ? null : x), pgm))?.name || '';
export const newSample = (no, name, elements) => ({ no, name: name.slice(0, 8), elements });

const COMMON_BANK = [64, 1];
/** The places in a song or style that name a voice: [{ bank, pgm, set(pgm) }] of the 16 parts and the user phrases. */
function voicePlaces(x) {
  const b = parts(x), out = Array.from({ length: X.PARTS }, (_, p) => { const o = p * X.PART_SIZE; return { bank: [b[o], b[o + 1]], pgm: b[o + 2], set: (v) => { b[o + 2] = v; } }; });
  (x.phrases ?? []).forEach((t, i) => { if (t.length) { const ph = userPhrase(x, i); out.push({ bank: ph.bank, pgm: ph.program, set: (v) => setPhrase(x, i, { ...ph, program: v }) }); } });
  return out;
}
const isCommon = (v) => v.bank[0] === COMMON_BANK[0] && v.bank[1] === COMMON_BANK[1];
function moveCommon(x, moved) { for (const v of voicePlaces(x)) if (isCommon(v) && moved.has(v.pgm)) v.set(moved.get(v.pgm)); }
/** A copy of a song or style for a file: with the common voices it plays in its table. */
function withCommon(ws, x) {
  const setup = Uint8Array.from(x.setup), t = F.voiceTable(setup), used = new Set(voicePlaces(x).filter(isCommon).map((v) => v.pgm));
  for (let p = 0; p < F.COMMON; p++) putWord(t, F.COMMON + p, used.has(p) ? word(ws.common, p) : NO_SAMPLE);
  return { ...x, setup };
}
/** What an opened file brings: its samples get free numbers here and its song or style follows them. For a file with everything they keep theirs. Returns what was changed. */
export function takeSamples(ws, file, item, stem) {
  const report = [], moved = new Map(), map = new Map(), rows = new Map(); // old number -> sample, row in the second file -> sample
  if (!item) file.samples.forEach((s) => map.set(s.no, s));
  else {
    if (file.samples.length > F.SAMPLES - ws.samples.length) throw new Error(`The file has ${file.samples.length} samples; ${F.SAMPLES - ws.samples.length} of the ${F.SAMPLES} places are free.`);
    const t = F.voiceTable(item.setup), was = Uint8Array.from(t);
    for (const s of file.samples) { const mine = { ...s, no: freeSample(ws) }; map.set(s.no, mine); putSample(ws, mine); }
    for (let i = 0; i < t.length / 2; i++) { const s = map.get(word(was, i)); if (s) putWord(t, i, s.no); }
    for (let p = 0; p < F.COMMON; p++) { // its common voices: at their own place where that is free
      const no = word(t, F.COMMON + p);
      if (no >= F.SAMPLES) continue;
      const to = word(ws.common, p) === NO_SAMPLE ? p : Array.from({ length: F.COMMON }, (_, i) => i).find((i) => word(ws.common, i) === NO_SAMPLE);
      if (to === undefined) { report.push(`Common sample voice ${p + 1}: no place is free, left out.`); continue; }
      putWord(ws.common, to, no);
      if (to !== p) { moved.set(p, to); report.push(`Common sample voice ${p + 1} is now number ${to + 1}: another sample has its place.`); }
    }
    if (moved.size) moveCommon(item, moved);
  }
  for (const s of map.values()) rows.set(s.row, s);
  if (rows.size) ws.waiting.set(stem.toUpperCase(), rows);
  return report;
}
/** A second file (.R3A, .R3S, .R3P): its samples go to the file of the same name; with no such file open they come in as new ones. Returns how many. */
export function takeWaves(ws, bytes, stem) {
  const waves = WAVES.readWaves(bytes), map = ws.waiting.get(stem.toUpperCase());
  let n = 0;
  if (!map && waves.size > F.SAMPLES - ws.samples.length) throw new Error('There is no room for so many samples.');
  for (const [no, elements] of waves) {
    const s = map ? map.get(no) : newSample(freeSample(ws), `WAVE${String(no + 1).padStart(3, '0')}`, null);
    if (!s) continue;
    s.elements = elements; n++;
    if (!map) putSample(ws, s);
  }
  ws.waiting.delete(stem.toUpperCase());
  return { count: n, known: !!map };
}
export const missing = (ws, samples = ws.samples) => samples.filter((s) => !s.elements);

// ---- Files --------------------------------------------------------------------------------------------------------
export const readFile = F.readFile;
const FILE = { songs: ['song', 'S'], styles: ['style', 'P'], all: ['all', 'A'] };
/** A save, as the unit makes it: two files, the second with the samples. kind 'all' | 'songs' | 'styles' -> [[extension, bytes]] */
export function filesOf(kind, x, ws) {
  const [name, letter] = FILE[kind], all = kind === 'all', item = all ? null : withCommon(ws, x), used = all ? null : F.usedSamples(F.voiceTable(item.setup)), samples = all ? ws.samples : ws.samples.filter((s) => used.includes(s.no));
  if (missing(ws, samples).length) throw new Error(`The sound of ${missing(ws, samples).length} samples is missing. First open the .R3${letter} file of the same name.`);
  return [[`R2${letter}`, F.writeFile(all ? { ...ws, kind: name, settings: ws.settings ?? S.newSettings(), songs: ws.songs.map((s) => withCommon(ws, s)), styles: ws.styles.map((s) => withCommon(ws, s)) } : { kind: name, [kind]: [item], samples })], [`R3${letter}`, WAVES.writeWaves(samples)]];
}
export const saveAll = (ws) => filesOf('all', null, ws)[0][1];
export const saveOne = (kind, x, ws) => filesOf(kind, x, ws)[0][1];
export const memoryUse = () => null;
/** What a file is: 'all' | 'song' | 'style' | 'waves' | 'midi' | null. */
export const kindOf = (bytes) => F.fileKind(bytes) ?? (String.fromCharCode(...bytes.subarray(0, 4)) === 'MThd' ? 'midi' : null);
