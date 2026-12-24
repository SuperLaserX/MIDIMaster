// Yamaha SW1000XG: its tables. The card has no display and its operating system holds no texts for its effects, so the names and value
// texts are the MU100R's. Voice names are in the card's own voice data and were found equal, bank by bank; the effect types, their
// start values and ranges, the kits and their settings were compared one by one in the project's interpreter
// (docs/devices/yamaha-sw1000xg.md). Below: only what differs.

import * as M from './yamaha-mu100-data.js';
export * from './yamaha-mu100-data.js';

// two kits keep the velocity settings of notes 13 and 14 the others have
const own = (kit) => ['0', '1', ...M.KIT_SETUPS[kit].split(' ').slice(2)].join(' ');
export const KIT_SETUPS = { ...M.KIT_SETUPS, '127/41': own('127/41'), '127/64': own('127/64') };
// the A/D parts start with Line, A/D part 1 on the left, A/D part 2 on the right
export const START = { ...M.START, XG: { ...M.START.XG, parts: `${M.START.XG.parts} 1000:01 100e:01 1080:01 108e:7f` } };
