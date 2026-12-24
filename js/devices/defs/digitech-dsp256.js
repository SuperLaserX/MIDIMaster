// DigiTech DSP-256: the editor from its v1.05 EPROM (64 KB); see docs/devices/digitech-dsp256.md. The editor itself is
// shared with the other model of the family (digitech-dsp256-common.js); this file names the model and its tables.

import * as FW from './digitech-dsp256-fw.js';
import { makeDsp256 } from './digitech-dsp256-common.js';

// ringBug: its 101-slot receive ring overlaps the program number of the 42h buffer (digitech-dsp256-common.js).
// versions: v1.04 (the same tables, dump and messages, checked with tools/digitech/dsp256_fw.py on its image) has no
// Repeat Hold foot switch function (its list at 2A3Fh ends ByPass, Patch Select; the value page stops at 12)
const M = makeDsp256(FW, {
  id: 'digitech-dsp256', name: 'DSP-256', ringBug: true,
  versions: [['1.05', null], ['1.04', FW.UTILITY.functions.filter((n) => n !== 'Repeat Hold')]],
});

export const {
  FIRMWARE, CONFIGS, TABLES, UTILITY, firmware, presetWith, firstPowerUp, LAYOUT, PROG, TITLE_LEN, SIZE, DUMP_SIZE, AT, isDsp256, pairs, unpairs,
  requestAll, programMessage, allMessage, cutMessage, programChange, parse, isRequest, configOf, configInfo, isTitleChar, titleOf, setTitle,
  PRESET_NAMES, factory, programFromDump, programIntoDump, memoryOf, pageOf, textOf, tableOf, groupOf, programParams, paramOf,
  findPage, writeAndLoad, settingsParams, blocksOf, _test,
} = M;
export default M.def;
