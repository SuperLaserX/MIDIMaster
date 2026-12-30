// Hammond SK1 and SK2 (one program for both): organ with drawbars, one extra voice of sampled sounds, vibrato and chorus, Leslie
// simulation, overdrive and effects for organ and extra voice; 100 user and 100 preset patches, 8 user cabinets, 15 sets of custom
// tone wheels. From its own program 1.625 (SH-2A), run in an emulator (tools/hammond/sh7205_board.mjs); docs/devices/hammond-sk.md.
import { skOrgan } from './hammond-sk-common.js';
import { SK as M } from './hammond-sk-memory.js';
import { SK as P } from './hammond-sk-params.js';
import { SK as T } from './hammond-sk-translate.js';

export default skOrgan({
  M, P, T, model: 0x1f, name: 'SK1 / SK2',
  coverage: 'Edits everything in an SK1 or SK2: patches with the extra voice, its effects and the external zones, Leslie cabinets, custom tone wheels, pipes and settings. Stores patches, cabinets and wheel sets into their places. Checked with its own OS 1.625 in an emulator, not on hardware. Names of the extra voice sounds: from the manual.',
  pipesNote: 'A change stays in the unit and is heard after it was switched off and on.', dumpNeed: 'storing, tone wheels, most settings, and sending a whole patch.',
  wholeLine: 'What plays now and the settings are replaced too.', lastLine: '', lastWord: '',
});
