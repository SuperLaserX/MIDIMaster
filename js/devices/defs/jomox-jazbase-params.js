// Jomox JazBase: its form of the shared model (jomox-base-params.js), with its own samples and their start.
import { baseModel } from './jomox-base-params.js';

export const {
  RECORD, KITS, three, slotText, PARTS, partOf, MEMORY, kitFrom, soundFrom, soundIn, putSound, soundMessages, START_AREA, initKit, nameOf, setName, MAKER, isOurs, ask, write, dumpOf, parse, isDump, select, kitMessages, memoryMessages, PARAMS, KEYS, SECTIONS, LAYOUT, GROUP_INFO, controllers, SNAPSHOT, snapshotOf, fromSnapshot, applyController, SIZE, NUMBERS, USER_BANKS, ROM, ROM_COUNT, KIT_AREA, SYSTEM, SYSTEM_SIZE, UNIT, ASK, DUMP, LOW, HIGH,
} = baseModel({ samples: ['SP0', 'SP1', 'SP2', 'SP3'], starts: true });
