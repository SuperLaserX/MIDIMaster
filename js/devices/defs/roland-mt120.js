// Roland MT-120 sequencer and sound module: the GS settings of its sound part, send only (roland-sc-players.js, roland-gs-oneway.js).
// Its main program (1.01) runs in an emulator (tools/roland/players/board.mjs, tests/roland-players-emu.test.js): it passes GS messages to the
// sound part and drops data requests. Notes: docs/devices/roland-mt120.md.
import { player } from './roland-sc-players.js';
import { oneWay } from './roland-gs-oneway.js';

const NAME = 'MT-120', MIDI = 'Hold Stop, press Disk/Tune. Select with Value -/+, press right cursor, change it, Enter.';
export const { SC, system } = player({
  id: 'roland-mt120', name: NAME,
  unitSetup: [
    { name: 'MIDI Out', value: '1CH', where: MIDI, need: 'everything this editor sends.', required: true, more: 'With 1-16CH the messages go to MIDI OUT and not to the sounds.' },
    { name: 'Rx CH Conv', value: 'Off', where: MIDI, need: 'playing each part on its own MIDI channel.', more: 'On: every channel you play goes to the part on the display.' },
    { name: 'Piano switch', value: 'Int', where: 'On the back.', need: 'hearing part 1.' },
    { name: 'Song', value: 'Stopped', where: 'Press Stop.', need: 'keeping what you send.', more: 'A song can start with a GS reset. Then the sounds go back to their starting values.' },
  ],
  coverage: 'Edits the 16 GS parts, both drum maps, effects and master settings of the sound source. Not covered: songs. The unit cannot send its settings. Made from Roland\'s documents: the program of its sound source is not available. Not checked on hardware.',
});
export const { GS } = SC;
const ONE = oneWay(SC, { name: NAME, build: { gsSystem: system }, unnamed: ['gsSystem'] });
export default ONE.def;
export const _test = { everything: ONE.everything, follow: ONE.follow };
