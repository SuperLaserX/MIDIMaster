// Yamaha RM1x: the songs, styles and chains open in the editor (from .R1A, .R1S, .R1P and MIDI files) and what its pages do with them.
// The most of it is the RS7000's too: yamaha-remix-work.js.
//
// ws = { name, settings (112 bytes) | null, songs, styles, chains, changed }   the items: yamaha-rm1x-files.js

import * as F from './yamaha-rm1x-files.js';
import * as S from './yamaha-rm1x-setup.js';
import * as X from './yamaha-rm1x-xg.js';
import { emptySongSetup, emptyStyleSetup } from './yamaha-rm1x-empty.js';
import { PHRASE_KINDS, STYLES as PRESETS, presetPhrases } from './yamaha-rm1x-data.js';
import { remixWork } from './yamaha-remix-work.js';

export { fromGroove, meterAt, placeOf, tickOf, midiTracks, LETTERS } from './yamaha-remix-work.js';
const { SONG_FIELDS: SF, STYLE_FIELDS: YF, getField: get, setField: set } = S;

const none = () => new Uint8Array(0);
function empty(kind, no) {
  if (kind === 'songs') return { no, tracks: Array.from({ length: F.TRACKS + 2 }, none), setup: emptySongSetup() };
  if (kind === 'styles') return { no, phrases: Array.from({ length: F.USER_PHRASES }, none), setup: emptyStyleSetup() };
  return { no, name: '', tracks: [none(), none()] };
}
// ---- Voices -------------------------------------------------------------------------------------------------------
export const isStyle = (x) => !!x.phrases;
/** The fields of a song or a style. */
export const fieldsOf = (x) => (isStyle(x) ? YF : SF);
const partAt = (x, a, p) => S.PART_AT[a] + (isStyle(x) ? S.styleShift(S.PART_AT[a]) : 0) + p;
export const partValue = (x, a, p) => x.setup[partAt(x, a, p)];
export const setPartValue = (x, a, p, v) => { x.setup[partAt(x, a, p)] = v; };
export const partVoice = (x, p) => ({ msb: partValue(x, 1, p), lsb: partValue(x, 2, p), pgm: partValue(x, 3, p) });
/** Another voice for a track; a kit bank makes it a drum track, as on the unit. */
export function setPartVoice(x, p, msb, lsb, pgm) {
  const list = X.voiceOptions(msb, lsb), voice = list.some(([v]) => v === pgm) ? pgm : list[0][0];
  [[1, msb], [2, lsb], [3, voice], [7, X.isKitBank(msb) ? 1 : 0]].forEach(([a, v]) => setPartValue(x, a, p, v));
  if (isStyle(x)) set(x.setup, YF.ownVoice, 0, get(x.setup, YF.ownVoice) | (1 << p));
  forget(x);
}

const WORK = remixWork({ name: 'RM1x', F, S, X, empty, partVoice, ownVoice: (style, t) => get(style.setup, YF.ownVoice) & (1 << t), PHRASE_KINDS, presetPhrases, PRESETS, stylePrefix: 'U', noStyleName: '********', phrasePlace: F.PHRASE_HEAD });
export const { newWork, MAX, find, freeNo, put, remove, nameOf, itemLabel, setName, renumber, diskName, kitMap, forget, snapshot, putBack, readMeterTrack, readTempoTrack, songPattern, keepSongPattern, songMeasures, usedTracks, tempoList, setTempos, setMeters, readChain, chainMeters, setChain, setChainMeters, presetStyleLabel, kindCode, cellAt, setCell, cellText, sectionLength, copySection, sectionUsed, phraseUses, phraseTrack, userPhrase, setPhrase, newPhrase, phraseVoice, phrasePattern, phraseFromPattern, songToMidi, songFromMidi, phraseToMidi, phraseFromMidi } = WORK;
export { empty };

// ---- Files --------------------------------------------------------------------------------------------------------
export const readFile = F.readFile;
export const saveAll = (ws, opts) => F.writeFile({ ...ws, kind: 'all', settings: ws.settings ?? S.newSettings() }, opts);
const FILE_KIND = { songs: 'song', styles: 'style' };
export const saveOne = (kind, x, opts) => F.writeFile({ kind: FILE_KIND[kind], [kind]: [x] }, opts);
/** How much the unit holds is not known. */
export const memoryUse = () => null;
/** What a file is: 'all' | 'song' | 'style' | 'midi' | null. */
export const kindOf = (bytes) => F.fileKind(bytes) ?? (String.fromCharCode(...bytes.subarray(0, 4)) === 'MThd' ? 'midi' : null);
