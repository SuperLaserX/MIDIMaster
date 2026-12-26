// DigiTech Studio Vocalist (OS 1.02): its numbers for the shared program memory of the Vocalists, digitech-vocalist-core.js.
// The unit answers no request: it sends its memory when Store is pressed on its dump pages. See docs/devices/digitech-studiovocalist.md.
import { makeVocalist } from './digitech-vocalist-core.js';

const X = makeVocalist({
  name: 'Studio Vocalist', product: 0x24, places: 99, settings: 74,
  // id: the type's number in messages; size; factory / user: how many there are. User records follow the factory ones in the numbering.
  types: {
    name: { id: 0x01, size: 20, factory: 99, user: 99 }, program: { id: 0x02, size: 22, factory: 99, user: 99 }, mix: { id: 0x11, size: 13, factory: 99, user: 99 },
    detune: { id: 0x0a, size: 20, factory: 7, user: 10, label: 'detune styles' }, vibrato: { id: 0x0e, size: 31, factory: 11, user: 10, label: 'vibrato styles' },
    timing: { id: 0x0f, size: 21, factory: 9, user: 10, label: 'timing styles' }, scoop: { id: 0x10, size: 21, factory: 8, user: 10, label: 'scoop styles' },
    gender: { id: 0x13, size: 17, factory: 31, user: 20, label: 'gender styles' }, harmony: { id: 0x0c, size: 31, factory: 332, user: 50, label: 'harmonies' },
    custom: { id: 0x12, size: 36, factory: 5, user: 25, label: 'custom harmonies' },
  },
  /** Values the OS has no text for would run it off its lists. Such settings are not sent. */
  limits: { 15: 2, 16: 1, 20: 17, 21: 17, 22: 17, 23: 17, 24: 4, 27: 2, 28: 3, 29: 1, 34: 3, 38: 3, 41: 3, 42: 1, 49: 1, 52: 1, 53: 8, 54: 8, 55: 8 },
});
export const { UNIT, PRODUCT, N, SONGS, SECTION_RECORDS, chOf, textBytes, textOf, pack, unpack, msg, isOurs, OP, TYPES, STYLES, STYLE_AT, NONE, AT,
  SIZE, wellFormed, shared, blank, NAME, nameOf, setName, harmonyName, programMessage, parse, PAUSE, gapAfter, SETTINGS, SET, tablesMessage,
  settingsMessage, LIMITS, badSettings, STEPS, sectionAt, songName, initSong, sectionBytes, fullSections, songOf, songMessage, unit, same, NEEDED,
  known, seen, watch, compose, clean, CUSTOM, programName, isBlankProgram, storeMessages, undoMessages, refused, freeProgram, songSelectFor, changeFor,
  backupMessages, songStoreMessages, canReplaceSong, WHERE, STEPS_FOR, waitFor, needPrograms, readSongs, readSettings, simulate, composeFrom,
  initSettings, HARMONIES, VOICES, CONTROLLERS, MAP, SECTIONS, END, SONG, stepAt } = X;
