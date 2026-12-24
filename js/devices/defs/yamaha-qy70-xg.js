// Yamaha QY70: the tone generator over MIDI (XG, model 4C): system, effects, the 16 parts and the two drum setups. Address map,
// ranges and couplings from the v1.10 operating system in the project's H8/300H emulator (every address sent and read back).
// The tables and messages are those of the shared XG core (yamaha-xg-core.js); here is what the QY70 has of its own.
// docs/devices/yamaha-qy70.md.

import { PART_SIZE, xgCore, noteText } from './yamaha-xg-core.js';
import * as data from './yamaha-qy70-data.js';

const channelName = (c) => (c > 15 ? 'Off' : String(c + 1).padStart(2, '0'));

export const XG_UNIT = {
  data, parts: 16,
  channelText: channelName, channels: [...Array.from({ length: 16 }, (_, c) => [c, channelName(c)]), [127, 'Off']],
  channelHelp: 'The MIDI channel the part receives.',
  noteText,
  keyAssign: { options: [[0, 'SNGL'], [1, 'MULT'], [2, 'INST']], help: 'What a repeated note does: SNGL stops the one before, MULT lets it sound on, INST is for drum parts.' },
  partModes: [[0, 'Normal'], [1, 'Drum'], [2, 'DrumSet1'], [3, 'DrumSet2']],
  systemInit: [0, 4, 0, 0, 127, 127, 64], velocityLimits: [0, 127],
  tailUnread: true,
};
const CORE = xgCore(XG_UNIT);

export { readParam, writeParam } from '../../core/model/memmap.js';
export {
  YAMAHA, XG, checksum, xgSet, xgRequest, xgBulk, isXg, parseXg, isTestStart, signed, panText, noteText, SYSTEM_SIZE, EFFECTS_SIZE, FX_BLOCKS, VAR_TAIL, isKitBank, PART_SIZE, PART_BLOCKS, partLabel, NOTE_LOW, DRUM_SIZE, drumAt, DRUM_LIST, NOTE_HIGH, NOTES,
} from './yamaha-xg-core.js';
export const {
  BANK_OPTIONS, BLOCKS, CHANNELS, EFFECT_TYPES, INIT, KITS, PARAMS, PARTS, PART_MODES, SYSTEM, applyMessages, channelText, drumsInit, effectsInit, fxParam, kitNotes, loadKit, loadType, objectMessages, partsInit, placeOf, sendParam, systemInit, typeOf, voiceName, voiceOptions,
} = CORE;
/** A drum setup has one kit: the parts in the mode of part p (DrumSet1, DrumSet2) all get its kit. */
export function shareKit(d, p) {
  const o = p * PART_SIZE;
  if (p >= CORE.PARTS || d[o + 7] < 2) return;
  for (let q = 0; q < CORE.PARTS; q++) if (d[q * PART_SIZE + 7] === d[o + 7]) d.set(d.slice(o + 1, o + 4), q * PART_SIZE + 1);
}
