// Korg modwave files and stored sounds, as the unit and its Editor/Librarian write them (byte for byte).
//
// A stored sound (the unit's database record, what the USB link's ExportToBuffer returns and ImportFromBuffer takes):
//   "Korg", u32 LE header length, FileInfo {korg_file_version 1, payload_info [{type, version, num_items 1},
//   {type "ObjectInfo", num_items 1}]}, then u32 LE length + the sound's message (Performance v2, Program v2,
//   KaossPhysics, MultiLaneStepSequencer, RhythmicStepGeneratorMasterControl, TimingLane, RhythmicStepGeneratorLane,
//   WaveTable (raw frames), Effect, Scale, SoundList), then u32 LE length + its ObjectInfo.
// A file (the Editor/Librarian 1.4.5's, manual p.14 "File Types"):
//   "Korg", u32 LE header length, FileInfo {payload_info [{type "ExtendedFileInfo"}, {type <section>, num_items n} ...]},
//   then u32 LE length + the ExtendedFileInfo block {1 kind "SingleItem" | "Bundle" | "Backup" ..., 2 "modwave",
//   3 the librarian's version, 4 fixed64 unix time, 5 the backup's note}, then each section's n blocks in order.
//   Single sounds (.mwperf .mwprog .mwwavetable .mwkphysics .mwmotionseq .mwmasterln .mwtimingln .mwpitchln .mwshapeln
//   .mwstepseqln .mweffect .korgscale): one section "Item" x1 holding the stored sound. Bundles (.mwbundle): "Items"
//   x n. A set list (.mwsetlist): the set list and the performances it names. A backup (.mwbackup): "Performances",
//   "Programs", "Kaoss Physics Presets", "Motion Sequence Presets", "Motion Sequence Lane Presets", "Wavetables",
//   "Effect Presets", "Scales", "Set Lists" (stored sounds), then "SystemPreferences", "Product" (the |modwave settings
//   block: Dwx.Product), "Calibration" (Dwx.FrontPanelCalibration) as bare blocks, and "UserSampleBank" (no blocks
//   unless the backup includes the user sample bank).
// A section without num_items has no blocks, except ExtendedFileInfo, which always has one (the user's backup1.mwbackup:
// "UserSampleBank" without num_items and no block).
// Sources: the user's files under D:\midi\modwave (backup1.mwbackup, bundles, single files), the factory files in the
// 2.2.1 rootfs, the link's ExportToBuffer [unit]. tests/korg-modwave-files.test.js reads and writes them back.

import { createFiles, isKorg } from './korg-cp-files.js';

export { isKorg };

/** The library's data types (SoundDatabase.DataType), their stored message, the unit's name and the librarian's file. */
export const SOUND_TYPES = [
  { type: 5, payload: 'Performance', label: 'Performance', ext: '.mwperf', section: 'Performances', version: 2 },
  { type: 4, payload: 'Program', label: 'Program', ext: '.mwprog', section: 'Programs', version: 2 },
  { type: 18, payload: 'KaossPhysics', label: 'Kaoss Physics', ext: '.mwkphysics', section: 'Kaoss Physics Presets' },
  { type: 17, payload: 'MultiLaneStepSequencer', label: 'Motion Sequence', ext: '.mwmotionseq', section: 'Motion Sequence Presets' },
  { type: 13, payload: 'RhythmicStepGeneratorMasterControl', label: 'Master Lane', ext: '.mwmasterln', section: 'Motion Sequence Lane Presets' },
  { type: 14, payload: 'TimingLane', label: 'Timing Lane', ext: '.mwtimingln', section: 'Motion Sequence Lane Presets' },
  { type: 15, payload: 'RhythmicStepGeneratorLane', label: 'Value Lane', ext: '.mwstepseqln', section: 'Motion Sequence Lane Presets' },
  { type: 19, payload: 'WaveTable', label: 'WaveTable', ext: '.mwwavetable', section: 'Wavetables' },
  { type: 12, payload: 'Effect', label: 'Effect', ext: '.mweffect', section: 'Effect Presets' },
  { type: 8, payload: 'Scale', label: 'Scale', ext: '.korgscale', section: 'Scales' },
  { type: 16, payload: 'SoundList', label: 'Set List', ext: '.mwsetlist', section: 'Set Lists' },
];
/** Every extension the librarian writes (lanes: pitch / shape / step sequence lanes are all RhythmicStepGeneratorLane). */
export const FILE_EXTS = ['.mwperf', '.mwprog', '.mwwavetable', '.mwkphysics', '.mwmotionseq', '.mwmasterln', '.mwtimingln', '.mwpitchln',
  '.mwshapeln', '.mwstepseqln', '.mweffect', '.korgscale', '.mwsetlist', '.mwbundle', '.mwbackup',
  '.korgwavetable']; // (the ending the multi/poly's manual gives for wavetables of both units)
/** A backup's sections in the librarian's order (the user's backup1.mwbackup). */
export const BACKUP_SECTIONS = ['Performances', 'Programs', 'Kaoss Physics Presets', 'Motion Sequence Presets', 'Motion Sequence Lane Presets',
  'Wavetables', 'Effect Presets', 'Scales', 'Set Lists', 'SystemPreferences', 'Product', 'Calibration', 'UserSampleBank'];
/** The Editor/Librarian version the files this editor makes name (the user's library was written by 1.1.x-1.4.5). */
export const LIBRARIAN_VERSION = '1.4.5';

export const {
  TYPE_BY_PAYLOAD, readBlocks, writeBlocks, readItem, isItem, writeItem, infoOf, readFile, writeFile, newFile,
  itemsOf, singleFile, bundleFile, backupSettings, extOf,
} = createFiles({ product: 'modwave', version: LIBRARIAN_VERSION, types: SOUND_TYPES, bundleExt: '.mwbundle' });
