// Red Sound Darkstar XP2: see red-sound-darkstar-common.js.
import { darkstar } from './red-sound-darkstar-common.js';

export default darkstar({ id: 'red-sound-darkstar-xp2', label: 'Darkstar XP2', channelMenu: 'UTILITY 8', source: 'Built from the maker\'s manual and the MIDI chart of the first Darkstar: the chart of the XP2 is missing in the copy of its manual, so its numbers are assumed to be the same.',
  utility: { protect: 'UTILITY 3', dump: 'UTILITY 6 for programs 1-32, UTILITY 7 for 33-64: press VALUE + or VALUE -. Set Protect to ON before' } });
