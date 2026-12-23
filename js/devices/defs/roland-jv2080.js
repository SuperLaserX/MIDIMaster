// Roland JV-2080: address map, ranges and defaults from the v1.02 firmware (flash image rebuilt from the official updater; see
// docs/devices/roland-jv2080.md), checked against a JV-2080 over MIDI. The editor is roland-jv-gen2.js; here is what is its own.

import { jvGen2 } from './roland-jv-gen2.js';
import { JV2080_BLOCKS } from './roland-jv2080-fw.js';
import { PRESET_PERFORMANCES } from './roland-jv2080-presets.js';

// Settings of the JV-1080 and XP-80 that the data format keeps. Roland's address map in the
// JV-2080 owner's manual names them and puts their values in angle brackets: "for the JV-1080 or
// XP-80, and will be ignored if received by the JV-2080". No JV-2080 screen shows them (the screen
// table 0x0E078ECC has no field for them).
const XP_NOTE = 'Settings for the JV-1080 and XP-80 (so named in the JV-2080 owner\'s manual) that the JV-2080 does not use; it has no screen for them.';

const { def, _test } = jvGen2({
  name: 'JV-2080', blocks: JV2080_BLOCKS, slots: 8, performances: PRESET_PERFORMANCES,
  translator: { id: 'roland-jv2080', name: 'JV-2080' },
  identity: [0x6a, 0x00, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00],
  xpTexts: {
    group: 'JV-1080 / XP-80 settings',
    system: `${XP_NOTE} The JV-2080 stores them (they read back as written), so a backup restores them; Transmit program change and Transmit bank select also switch whether its MIDI output sends those messages.`,
    part: `${XP_NOTE} The JV-2080 does not keep them: it ignores what is sent and always reports the defaults shown (octave shift 0, local and transmit OFF, PATCH, transmit volume OFF).`,
  },
  // Demo mode: World and House (names from their ROMs) and an Experience III, whose patches are not on the board
  simBoards: [5, 19, 97, 0, 0, 0, 0, 0],
  unitSetup: [
    { name: 'Rx Sys.Excl', value: 'ON', where: 'SYSTEM, F3 (MIDI): MIDI Param 1 page', need: 'everything this editor reads and sends.', required: true },
    { name: 'User Memory Protect, System Exclusive Message', value: 'OFF', where: 'UTILITY, F5 (Protect)', need: 'Store.' },
  ],
  coverage: 'Edits the JV-2080\'s patches, performances, rhythm sets and system settings, read from and written to the unit. Every parameter has the JV-2080\'s own ranges, defaults, names and option lists (EFX parameters named for each EFX type); the JV-1080 / XP-80 settings carry the names of Roland\'s owner\'s manual. Patch, performance and rhythm memories, the preset names, rhythm sets on part 10 (presets and expansion boards), expansion boards and bank select. Checked on a JV-2080.',
});

export default def;
export { _test };
