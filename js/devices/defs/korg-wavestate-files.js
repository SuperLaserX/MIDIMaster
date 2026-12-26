// Korg wavestate files and stored sounds: "Korg" containers, as the modwave's (korg-modwave-files.js describes them;
// korg-cp-files.js reads and writes both).
//
// The stored sounds are the firmware's own (OS 3.2.1 keeps its factory performances, programs, wave sequences, lanes,
// effects and scales as such containers; tests/korg-wavestate.test.js reads and writes them back). The librarian's
// files around them are taken from the modwave's, whose library, containers and librarian the wavestate shares: the
// product's name in them, and the extensions but .wsperf, .wsbundle and .wssetlist, are inferred. A file is told by
// what it holds, not by its extension. The OS asks for Editor/Librarian 1.3.0 or later: the version written here.

import { createFiles, isKorg } from './korg-cp-files.js';

export { isKorg };

/** The library's data types (SoundDatabase.DataType), their stored message, the unit's name and the librarian's file. */
export const SOUND_TYPES = [
  { type: 5, payload: 'Performance', label: 'Performance', ext: '.wsperf', section: 'Performances', version: 2 },
  { type: 4, payload: 'Program', label: 'Program', ext: '.wsprog', section: 'Programs', version: 2 },
  { type: 9, payload: 'WaveSequencer', label: 'Wave Sequence', ext: '.wswaveseq', section: 'Wave Sequences' },
  { type: 13, payload: 'RhythmicStepGeneratorMasterControl', label: 'Master Lane', ext: '.wsmasterln', section: 'Wave Sequence Lane Presets' },
  { type: 14, payload: 'TimingLane', label: 'Timing Lane', ext: '.wstimingln', section: 'Wave Sequence Lane Presets' },
  { type: 15, payload: 'RhythmicStepGeneratorLane', label: 'Value Lane', ext: '.wsvalueln', section: 'Wave Sequence Lane Presets' },
  { type: 12, payload: 'Effect', label: 'Effect', ext: '.wseffect', section: 'Effect Presets' },
  { type: 8, payload: 'Scale', label: 'Scale', ext: '.korgscale', section: 'Scales' },
  { type: 16, payload: 'SoundList', label: 'Set List', ext: '.wssetlist', section: 'Set Lists' },
];
/** A backup's sections: the librarian's for the modwave, with this library's kinds. */
export const BACKUP_SECTIONS = [...new Set(SOUND_TYPES.map((t) => t.section)), 'SystemPreferences', 'Product'];
export const FILE_EXTS = [...SOUND_TYPES.map((t) => t.ext), '.wsbundle', '.wsbackup'];

export const {
  TYPE_BY_PAYLOAD, readBlocks, writeBlocks, readItem, isItem, writeItem, infoOf, readFile, writeFile, newFile, itemsOf,
  singleFile, bundleFile, backupSettings, extOf,
} = createFiles({ product: 'wavestate', version: '1.3.0', types: SOUND_TYPES, bundleExt: '.wsbundle' });
