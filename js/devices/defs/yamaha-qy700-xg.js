// Yamaha QY700: the tone generator over MIDI (XG, model 4C): system, effects, the 32 parts and the two drum setups. Address
// map, ranges and couplings from the v1.10 operating system run in the project's SH-1 interpreter (every value of every
// address sent and read back) and checked on the unit (2026-12-22). Names as the OS writes them on its XG list and
// voice edit pages. docs/devices/yamaha-qy700.md.
// The tables and messages are those of the shared XG core (yamaha-xg-core.js); here is what the QY700 has of its own.
//
// Not kept as parameters, because the OS answers a fixed value there and drops what is sent (sweep of all values): system
// 05 (attenuator 7Fh), part 30-40 (receive switches 1), 41-4C (scale tuning 40h), 53-66 (poly aftertouch, AC1, AC2)
// and 6D-6E.

import { xgCore, noteText } from './yamaha-xg-core.js';
import * as data from './yamaha-qy700-data.js';

/** Port and channel as the editor writes them: A01-A16, B01-B16. */
const channelName = (c) => (c > 31 ? 'Off' : `${c < 16 ? 'A' : 'B'}${String((c % 16) + 1).padStart(2, '0')}`);

const CORE = xgCore({
  data, parts: 32,
  channelText: channelName, channels: [...Array.from({ length: 32 }, (_, c) => [c, channelName(c)]), [127, 'Off']],
  channelHelp: 'The MIDI channel the part receives: A01-A16 at MIDI IN-A, B01-B16 at MIDI IN-B.',
  noteText,
  keyAssign: { options: [[0, 'SNGL'], [1, 'MULT'], [2, 'INST']], help: 'What a repeated note does: SNGL stops the one before, MULT lets it sound on, INST is for drum parts.' },
  partModes: [[0, 'NORMAL'], [1, 'DRUM'], [2, 'DRUMS1'], [3, 'DRUMS2']],
  systemInit: [0, 4, 0, 0, 127, 127, 64], velocityLimits: [0, 127],
  tailUnread: true,
});

export { readParam, writeParam } from '../../core/model/memmap.js';
export {
  YAMAHA, XG, checksum, xgSet, xgRequest, xgBulk, isXg, parseXg, isTestStart, signed, panText, noteText, SYSTEM_SIZE, EFFECTS_SIZE, FX_BLOCKS, VAR_TAIL, isKitBank, PART_SIZE, PART_BLOCKS, partLabel, NOTE_LOW, DRUM_SIZE, drumAt, DRUM_LIST, NOTE_HIGH, NOTES,
} from './yamaha-xg-core.js';
export const {
  BANK_OPTIONS, BLOCKS, CHANNELS, EFFECT_TYPES, INIT, KITS, PARAMS, PARTS, PART_MODES, SYSTEM, applyMessages, channelText, drumsInit, effectsInit, fxParam, kitNotes, loadKit, loadType, objectMessages, partsInit, placeOf, sendParam, systemInit, typeOf, voiceName, voiceOptions,
} = CORE;
