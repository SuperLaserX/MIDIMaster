// Roland JV-880: patches, performances, the rhythm set and the system settings by SysEx (Roland DT1 / RQ1, model 46H).
// The editor itself is roland-jv80-family.js, shared with the JV-80, JV-90 and JV-1000.
//
// Addresses, ranges, defaults and value texts come from the unit's OS v1.0.1, run in an emulator (tools/roland/jv880/):
// ranges are the values its receiver keeps, texts what its LCD shows. docs/devices/roland-jv880.md has the details.

import { JV880_BLOCKS, JV880_WAVES, JV880_PATCHES, JV880_PERFORMANCES } from './roland-jv880-fw.js';
import { JV80_BANKS } from './roland-jv80-docs.js';
import { jv80Family } from './roland-jv80-family.js';

const { def, _test } = jv80Family({
  name: 'JV-880', modelId: 'roland-jv880', blocks: JV880_BLOCKS, waves: JV880_WAVES, banks: JV80_BANKS,
  demo: { patches: JV880_PATCHES.I, performances: JV880_PERFORMANCES.I },
  unitSetup: [
    { name: 'Exclusive', value: 'ON', where: 'SYSTEM, {turn} turn VALUE to Exclusive', need: 'everything this editor reads and sends.', required: true, more: 'ON from the factory.' },
    { name: 'Unit number', value: '17', where: 'SYSTEM', need: 'every SysEx message: it must match the device ID on this page.', required: true, more: 'Unit number 17 is device ID 10 (hex). For another number set the device ID on this page to it.' },
  ],
  coverage: 'Edits the JV-880\'s patches, performances, rhythm set and system settings (OS v1.0.1). Reads and writes the internal memory and a data card; the presets load into the editor. Wave names of an SR-JV80 board show after you select the board. Checked with its own OS in an emulator, not on hardware.',
  systemNote: 'Unit number, Rx Exclusive, LCD contrast, Power up and Preview are only on the unit (SYSTEM).',
});

export default def;
export { _test };
