// Roland JV-1010: address map, ranges, defaults and preset names from the v1.02 firmware (flash image rebuilt from Roland's
// updater; tools/roland/jv1010, docs/devices/roland-jv1010.md). Its parameter tables are the JV-2080's for tones, rhythm notes
// and patches, so the editor is roland-jv-gen2.js. The unit has a three-digit display: the texts are the JV-2080's screen texts.

import { jvGen2 } from './roland-jv-gen2.js';
import { JV1010_BLOCKS, JV1010_PERFORMANCES, SESSION_PATCHES } from './roland-jv1010-fw.js';
import { SRJV80_BOARDS } from './roland-srjv80.js';

const NAME = 'JV-1010';
const SESSION = 9; // the built-in board answers with the number of the SR-JV80-09 (factory patches in the flash point there)
const XP_NOTE = `Settings of Roland's keyboards (XP-30, XP-60, XP-80) that share this data format. The ${NAME} has no keyboard and does not use them; it stores them, so a backup keeps them.`;

/** The object and block start an address belongs to (Head Library import: which JV a file comes from). */
function place(a) {
  const [aa, bb] = [a >> 21, a >> 14 & 127];
  const base = a & ~0x3fff;
  if (aa === 0 && bb === 0) return { object: 'system', base: 0 };
  if (aa === 1 && bb === 0) return { object: 'performance', base };
  if (aa === 2 && bb === 9) return { object: 'rhythm', base };
  if (aa === 2 && bb < 16) return { object: 'patch', base };
  if (aa === 3 && bb === 0) return { object: 'patch', base };
  if (aa === 0x10 && bb < 32) return { object: 'performance', base };
  if (aa === 0x10 && (bb === 0x40 || bb === 0x41)) return { object: 'rhythm', base };
  if (aa === 0x11) return { object: 'patch', base };
  return null;
}

const { def, _test } = jvGen2({
  name: NAME, blocks: JV1010_BLOCKS, slots: 2, card: false, direct: false, builtIn: [SESSION],
  performances: JV1010_PERFORMANCES,
  identity: [0x6a, 0x00, 0x05, 0x00, 0x00, 0x00, 0x00, 0x00], // 0xD05F30
  boards: { [SESSION]: { ...SRJV80_BOARDS[SESSION], patches: SESSION_PATCHES, patchSource: 'list' } },
  boardNames: { [SESSION]: 'Session' },
  boardRhythm: { [SESSION]: [...[1, 2, 3, 4, 5, 6, 7].map((n) => `SessionSet ${n}`), 'Demo Drum'] },
  partXpStored: true,
  xpTexts: { group: 'XP keyboard settings', system: XP_NOTE, part: XP_NOTE },
  systemExtra: ({ xp, C_ASSIGN, OUT_MODE }) => [
    xp('C3 assign', { options: C_ASSIGN }), xp('C3 output mode', { options: OUT_MODE }),
    xp('C4 assign', { options: C_ASSIGN }), xp('C4 output mode', { options: OUT_MODE }),
  ],
  unused: ['Rx control change', 'Rx modulation', 'Rx volume', 'Rx hold-1', 'Rx pitch bend', 'Rx aftertouch'],
  simBoards: [SESSION, 5],
  translator: { id: 'roland-jv1010', name: NAME },
  // patches and rhythm sets are laid out as the JV-2080's: only the system and performances tell the two apart
  prefer: { place, own: ['system', 'performance'] },
  unitSetup: [
    { name: 'COMPUTER switch', value: 'MIDI', where: `rear panel; switch the ${NAME} off first`, need: 'the MIDI connectors: everything this editor reads and sends.', required: true },
  ],
  coverage: `Edits the ${NAME}'s patches, performances, rhythm sets and system settings, read from and written to the unit. Every parameter has the ranges, defaults and preset names of the ${NAME}'s own firmware; names and option texts are those of the JV-2080, whose parameters it shares (the ${NAME} shows numbers only). Patch, performance and rhythm memories, the built-in Session sounds, the expansion board and bank select. Checked with the unit's own SysEx routines, not on hardware.`,
});

export default def;
export { _test, place };
