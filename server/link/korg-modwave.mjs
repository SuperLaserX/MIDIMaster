// Korg USB link: the modwave profile (the modwave, modwave mkII and modwave module).
//
// The three models share one firmware family (2.2.1: the original on the cm3 board, mkII and module on the cm4) and
// carry byte-identical .proto descriptors, so they share one table (korg-modwave-api.mjs) and one profile; the
// model is IdentifyServer's product_model_name. Checked on the user's modwave (original): reads on 2.1.8, reads and
// the write steps on 2.2.1.
// Reference: docs/devices/korg-link-products.md, section 2 (2.2: the writes and the Editor/Librarian's sequences).
import * as MODWAVE_API from './korg-modwave-api.mjs';
import { commonProductProfile } from './korg-common-product.mjs';

const SET_LIST_ITEMS = 64;   // |modwave|Set List|Items|0 .. 63 [unit]; the librarian's loop of 0x40 items [librarian]

/**
 * The write steps' spec (korg-writes.mjs, mode 'rows'). Every path and call here is the Editor/Librarian's own
 * (docs/devices/korg-link-products.md, section 2.2) except `param` (live editing), which the librarian does not do.
 * Each step was checked on the user's modwave (2.2.1, row 71): a full backup, every write read back, the unit put
 * back and compared whole.
 */
const WRITES = Object.freeze({
  mode: 'rows',
  // the backup: every row of these types (the librarian's backup sections), both settings blocks and the calibration
  rows: Object.freeze([5, 4, 18, 17, 13, 14, 15, 19, 12, 8, 16]),
  backup: Object.freeze(['|System Preferences', '|modwave']),
  backupCalls: Object.freeze([Object.freeze(['FileSystemService', 'GetCalibrationData'])]),
  // the product's own librarian writes, on top of the platform's (ImportFromBuffer, ReadFromBuffer, SetValue ...)
  calls: Object.freeze({ SoundLibraryService: ['UpdateMetadata', 'DeleteSound'] }),
  // the largest stored sound: a wavetable of 64 frames, 524,482 bytes in the user's backup (under the bridge's 1 MB body)
  sound: Object.freeze({ maxBytes: 600000 }),
  edit: Object.freeze({ maxBytes: 262144 }),
  paths: Object.freeze({
    select: '|Current Performance|Select',
    object: '|Current Performance|Object',
    liveEdit: '|Current Performance|Object',
    setList: '|modwave|Set List',
    setListSelect: '|modwave|Set List Select',
    setListSlot: '|modwave|Set List Slot',
    gadget: '|System Preferences|USB Gadget Mode',
  }),
  // "Select On Synth": a performance goes to |Current Performance|Select after the set list's slot is let go; a set
  // list to |modwave|Set List Select. The row as an int64, change type 2 (OBJECT_CHANGED_INTERNALLY) [librarian]
  select: Object.freeze([
    Object.freeze({ type: 5, path: '|Current Performance|Select', letGo: '|modwave|Set List Slot' }),
    Object.freeze({ type: 16, path: '|modwave|Set List Select' }),
  ]),
  change: 'OBJECT_CHANGED_INTERNALLY',
  // the set list in use, child by child (the librarian's writing of a set list to the unit)
  setList: Object.freeze({ items: SET_LIST_ITEMS, name: '|modwave|Set List|Name', item: (i) => `|modwave|Set List|Items|${i}`, types: Object.freeze([4, 5]), nameChars: 256 }),
  // a live parameter edit, as a turn of a knob on the panel
  param: Object.freeze({ change: 'OBJECT_CHANGED_BY_USER_ACTION' }),
  // the ObjectInfo fields UpdateMetadata sets (SoundDatabase.Column); lengths from the unit's descriptors
  metadata: Object.freeze({
    name: Object.freeze({ column: 'COLUMN_NAME', chars: 256 }),
    author: Object.freeze({ column: 'COLUMN_AUTHOR', chars: 256 }),
    note: Object.freeze({ column: 'COLUMN_NOTE', chars: 1024 }),
    instrument_main_category: Object.freeze({ column: 'COLUMN_INSTRUMENT_MAIN_CATEGORY', list: true, chars: 64, most: 8 }),
    instrument_sub_category: Object.freeze({ column: 'COLUMN_INSTRUMENT_SUB_CATEGORY', list: true, chars: 64, most: 8 }),
  }),
  // SystemPreferences: not 1 debug settings, 4 last selected performance, 5 server name, 20 preload collection,
  // 21 ad-hoc SSID, 22 network node, 24 USB gadget mode, 28 CMT id (the opsix's rule). Dwx.Product holds
  // CommonProduct.Product in field 1: not 1.1 the set list in use and 1.2 its slot (the select step's), and 1.13
  // Memory Protect is the unit's own: a page block with it On is refused.
  global: Object.freeze([
    Object.freeze({ path: '|System Preferences', set: Object.freeze([2, 3, 6, 7, 8, 9, 10, 13, 14, 15, 16, 17, 18, 19, 23, 25, 26, 27, 101, 102, 103, 104, 105, 106, 107]) }),
    Object.freeze({ path: '|modwave', set: Object.freeze([[1, 11], [1, 12], [1, 14], [1, 15], [1, 16], [1, 21]]),
      locked: Object.freeze([Object.freeze({ at: [1, 13], name: 'Memory Protect', reason: 'memory-protect' })]) }),
  ]),
});

/**
 * Live editing of the edit buffer (korg-live.mjs; the pages' side: js/devices/defs/korg-modwave-live.js). On the user's
 * modwave (2.2.1, row 71's link check, 2026-12-16) values set below the root as the editor names them were taken (299
 * at random, the type selectors included); the unit sets some others itself (zone fade starts, a filter type's carried
 * values, the sources of a modulator whose type changed, the Vector EG's lanes), which the page reads back.
 *   refused  read-only values the unit moves by itself (meters, LEDs, delay memory, loading progress): no page sets them
 *   quiet    the same, left out of a live session's events (several a second while the unit plays)
 *   rebuild  the type selectors whose object below (|Object, the oscillator's) the unit builds anew: the page reads again
 */
const R = '|Current Performance|Object';
const MOVING = Object.freeze([`${R}|**|I/O Meters|*`, `${R}|**|Gain Reduction Meter|*`, `${R}|**|Gate Led`, `${R}|**|Delay Line Usage`,
  `${R}|**|Tap1 Usage`, `${R}|Loading Performance Data`, `${R}|Tracks|*|Object|Loading Track Data`]);
const LIVE = Object.freeze({
  root: R,
  change: 'OBJECT_CHANGED_BY_USER_ACTION',
  refused: MOVING,
  quiet: MOVING,
  rebuild: Object.freeze([`${R}|**|Voice|Filter|Type`, `${R}|**|Insert Effects|*|Type`, `${R}|**|Insert Effects|*|Object|*|Type`,
    `${R}|**|Voice|Modulators|*|Type`, `${R}|**|Modulators|*|Object|Processors|*|Type`, `${R}|**|Value Lanes|*|Type`,
    `${R}|**|Oscillator Type`, `${R}|**|Velocity Layers|*|Type`, `${R}|**|Arpeggiator|Type`]),
  edit: Object.freeze({ maxBytes: 262144, tries: 3 }),
});

export const MODWAVE = Object.freeze({ ...commonProductProfile({
  id: 'modwave',
  device: 'korg-modwave',
  name: 'modwave',
  codes: ['x19110'],                       // IdentifyServer on the unit; the firmware's product table; the Editor/Librarian
  models: ['original', 'mkII', 'module'],
  checked: ['2.1.8', '2.2.1'],             // the user's unit: reads on 2.1.8 (no GetCategoryNames there), reads (GetCategoryNames included) and writes on 2.2.1
  schema: MODWAVE_API,
  samples: true,                           // its sample oscillator plays the multisample collections
  product: '|modwave',                     // its CommonProduct.Product object (storage type "Product" on the unit)
  servers: ['Korg modwave', 'modwave mkII', 'modwave module'],
  // the librarian's backup reads the front panel calibration (Dwx.FrontPanelCalibration); writing it is never sent
  reads: { FileSystemService: ['GetCalibrationData'] },
  writes: WRITES,
  // the sound types the library keeps, in the order of the Editor/Librarian's backup, with the unit's own names
  sounds: [
    [5, 'Performance', 'Performance'],
    [4, 'Program', 'Program'],
    [18, 'KaossPhysics', 'Kaoss Physics'],
    [17, 'MultiLaneStepSequencer', 'Motion Sequence'],
    [13, 'RhythmicStepGeneratorMasterControl', 'Master Lane'],
    [14, 'TimingLane', 'Timing Lane'],
    [15, 'RhythmicStepGeneratorLane', 'Value Lane'],
    [19, 'WaveTable', 'WaveTable', { raw: true }],
    [12, 'Effect', 'Effect'],
    [8, 'Scale', 'Scale'],
    [16, 'SoundList', 'Set List'],
    [2, null, 'Multisample'],              // the sample collections' multisamples: listed, no stored file
  ],
}), live: LIVE });
