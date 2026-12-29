// DigiTech RP500: its preset, from the parts of the RP family (digitech-rp-preset.js, digitech-rp-models.js). See docs/devices/digitech-rp500.md.
import { makePreset } from './digitech-rp-preset.js';
import { RP500 } from './digitech-rp-models.js';

export const { RANGES, FAMILY, NAME, BLOCKS, CAB, CHANNEL, EXP, GROUPS, HEEL, LIST, SIZE, TOE, blockOf, by, clear, fromCommon, inUse, init, isOn, kindName, labelOf, nameOf, others, params, presetFrom, putAny, rowOf, session, setName, setType, setValue, settingsOf, toCommon, two, valueOf } = makePreset(RP500);
