// Hammond SKX: two manual organ with drawbars, two extra voices of sampled sounds, vibrato and chorus, Leslie simulation, overdrive
// and effects for organ and extra voices; 100 user and 100 preset patches, 8 user cabinets, 15 sets of custom tone wheels. From its
// own program 1.037 (SH-2A), run in an emulator (tools/hammond/sh7205_board.mjs); docs/devices/hammond-sk.md.
//
// This program puts a dump of the sound that plays (07) 32 bytes too far into its memory, so none is ever sent to it: a patch goes
// value by value. Its whole memory holds what plays itself behind the stored sounds; that part is left out as well.
import { skOrgan } from './hammond-sk-common.js';
import { SKX as M } from './hammond-sk-memory.js';
import { SKX as P } from './hammond-sk-params.js';
import { SKX as T } from './hammond-sk-translate.js';

export default skOrgan({
  M, P, T, model: 0x23, name: 'SKX',
  coverage: 'Edits everything in an SKX: patches with both extra voices, their effects and the external zones, Leslie cabinets, custom tone wheels, pipes and settings. Stores patches, cabinets and wheel sets into their places. Checked with its own OS 1.037 in an emulator, not on hardware. Names of the extra voice sounds: from the manual.',
  dumpNeed: 'storing, tone wheels and most settings.',
  pipesNote: 'A change is heard at once.', lastLine: 'What plays now and the settings, behind the stored sounds, are left out: the SKX would take over the settings of the unit the file came from.', lastWord: 'part of the whole memory with what plays and the settings of one unit',
});
