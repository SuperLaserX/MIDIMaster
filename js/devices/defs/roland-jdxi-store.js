// Storing into the JD-Xi's user memories over MIDI. No manual names it: found in the unit's own OS 1.52 (docs/devices/roland-jdxi.md, "Storing").
// What the OS does with a DT1 to 30 (programs), 50 (drum kits), 60 (digital tones), 70 (analog tones):
//   - the bytes go into its RAM copy at once, also from a cut message or one with a wrong checksum;
//   - 98 ms after the end of the last such message it erases and writes its whole user area (34 flash sectors of 128 KB). The time is not
//     measured on a unit: WRITE_S is worked out from the longest data sheet times. Power off in that time: all 256 user programs can be lost;
//   - it answers no request until the rewrite is over (two flash speeds in the emulator); active sensing goes on all the time;
//   - messages less than that apart are gathered into one rewrite;
//   - a message that comes during the rewrite changes the RAM, and the flash only if its sector is still to come. No second rewrite follows
//     and a request shows the RAM, so reading back cannot tell: everything must be out before the rewrite starts.
// So: one stream in short pieces with fixed times, the port for nothing else until the rewrite is over, one more rewrite if the stream paused.

import { userStore, PIECE } from './roland-user-store.js';

export { PIECE };
// The longest time after the last message: the notice stays for it, and the editor waits for it unless the unit was silent and answers again. The flash is not known: the OS takes each 16 MB part with AMD commands and
// 128 KB sectors. The slowest one found (S29GL128N): 34 sectors x 3.5 s, about 33 s to clear them first, 139,264 buffers of 16 words x 4.1 ms = 722 s
const WRITE_S = 780;
const UP_TO = `${WRITE_S / 60} minutes`;

export function jdxiStore(io, times) {
  const { N } = io;
  const more = `The manual does not name this function. It was read from the unit's own OS 1.52 and checked in an emulator, not on a real ${N}. The time was not measured on a unit: it is the longest one from the data sheets of such flash memories, and the unit is probably faster. The editor can read only the working memory of the unit. So only a restart after that time proves that the store is kept. The WRITE button of the unit changes one program only.`;
  const risk = `The ${N} then writes its whole user memory again. This can take up to ${UP_TO}. If the power fails in that time, all 256 user programs can be lost.`;
  const safe = `The safe way: send the sound to what plays now, then press WRITE on the ${N}.`;
  return userStore({
    ...io, writeS: WRITE_S, startMs: 1000, more, risk, safe, isBackup: (s) => /^User programs/.test(s.entry),
    backup: '"Back up all" reads all 256 user programs into the Branch Library first: about 40 minutes over a MIDI cable.',
    note: (all) => (all.every((w) => w.object === 'program') ? 'Only the program itself is stored. A part that plays its own sound then plays the sound that this place holds.' : ''),
  }, times);
}
