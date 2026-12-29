// Yamaha QY100: the tone generator over MIDI (XG, model 4C): system, effects, the 16 parts and the two drum setups. From its Data
// List (2646875.pdf, tables 1-1 to 1-8); the same addresses, ranges and start values as the QY70. docs/devices/yamaha-qy100.md.

import { XG_UNIT as QY70 } from './yamaha-qy70-xg.js';
import * as data from './yamaha-qy100-data.js';
import { xgCore } from './yamaha-xg-core.js';

export const XG_UNIT = { ...QY70, data };
const CORE = xgCore(XG_UNIT);

export {
  YAMAHA, XG, checksum, xgSet, xgRequest, xgBulk, isXg, parseXg, isTestStart, signed, panText, noteText, SYSTEM_SIZE, EFFECTS_SIZE, FX_BLOCKS, VAR_TAIL, isKitBank, PART_SIZE, PART_BLOCKS, partLabel, NOTE_LOW, DRUM_SIZE, drumAt, DRUM_LIST, NOTE_HIGH, NOTES,
} from './yamaha-xg-core.js';
export const {
  BANK_OPTIONS, BLOCKS, CHANNELS, EFFECT_TYPES, INIT, KITS, PARAMS, PARTS, PART_MODES, SYSTEM, applyMessages, channelText, drumsInit, effectsInit, fxParam, kitNotes, loadKit, loadType, objectMessages, partsInit, placeOf, sendParam, systemInit, typeOf, voiceName, voiceOptions,
} = CORE;
export { shareKit } from './yamaha-qy70-xg.js';
