// Korg multi/poly files and stored sounds: "Korg" containers, as the modwave's (korg-modwave-files.js describes them;
// korg-cp-files.js reads and writes both).
//
// The program has the modwave's containers, library and librarian link. The file endings are from Korg's Editor/Librarian
// manual (page 15). What is inferred: the product's name in a file and the librarian's version (no multi/poly file was
// seen). A file is told by what it holds, not by its ending.

import { createFiles, isKorg } from './korg-cp-files.js';

export { isKorg };

/** The library's data types (SoundDatabase.DataType), their stored message, the unit's name and the librarian's file. */
export const SOUND_TYPES = [
  { type: 5, payload: 'Performance', label: 'Performance', ext: '.mpperf', section: 'Performances', version: 2 },
  { type: 4, payload: 'Program', label: 'Program', ext: '.mpprog', section: 'Programs', version: 2 },
  { type: 18, payload: 'KaossPhysics', label: 'Kaoss Physics', ext: '.mpkphysics', section: 'Kaoss Physics Presets' },
  { type: 17, payload: 'MultiLaneStepSequencer', label: 'Motion Sequence', ext: '.mpmotionseq', section: 'Motion Sequence Presets' },
  { type: 13, payload: 'RhythmicStepGeneratorMasterControl', label: 'Master Lane', ext: '.mpmasterln', section: 'Motion Sequence Lane Presets' },
  { type: 14, payload: 'TimingLane', label: 'Timing Lane', ext: '.mptimingln', section: 'Motion Sequence Lane Presets' },
  { type: 15, payload: 'RhythmicStepGeneratorLane', label: 'Value Lane', ext: '.mpstepseqln', section: 'Motion Sequence Lane Presets' },
  { type: 19, payload: 'WaveTable', label: 'WaveTable', ext: '.korgwavetable', section: 'Wavetables' },
  { type: 12, payload: 'Effect', label: 'Effect', ext: '.mpeffect', section: 'Effect Presets' },
  { type: 8, payload: 'Scale', label: 'Scale', ext: '.korgscale', section: 'Scales' },
  { type: 16, payload: 'SoundList', label: 'Set List', ext: '.mpsetlist', section: 'Set Lists' },
];
/** A backup's sections: the librarian's for the modwave, with this library's kinds. */
export const BACKUP_SECTIONS = [...new Set(SOUND_TYPES.map((t) => t.section)), 'SystemPreferences', 'Product'];
export const FILE_EXTS = [...SOUND_TYPES.map((t) => t.ext), '.mppitchln', '.mpshapeln', '.mpbundle', '.mpbackup'];

export const {
  TYPE_BY_PAYLOAD, readBlocks, writeBlocks, readItem, isItem, writeItem, infoOf, readFile, writeFile, newFile, itemsOf,
  singleFile, bundleFile, backupSettings, extOf,
} = createFiles({ product: 'multipoly', version: '1.1.2', types: SOUND_TYPES, bundleExt: '.mpbundle' });
