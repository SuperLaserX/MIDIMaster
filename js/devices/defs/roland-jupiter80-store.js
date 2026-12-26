// Storing into the user memories of the Jupiter-80 and the JUPITER-50 over MIDI. No manual names it: found in the OS of each (docs/devices/roland-jupiter80.md, "Storing").
//   - DT1 0F 00 10 10 = 0 opens the unit's "LIBRARIAN Mode" (its own screen, for a librarian program) and switches User Memory Protect off;
//   - only then a DT1 to a stored live set, tone or registration counts: it goes into the RAM copy at once and a request reads it back;
//   - = 1 saves: about 0.3 s later the OS erases and writes its user memory in place, only the flash sectors (128 KB, 27 in all; JUPITER-50 64 KB, 54) that changed, and leaves the mode;
//   - = 2 closes without saving: the RAM keeps the changed sounds until the unit is switched off, the flash is as it was;
//   - it answers no request while it writes.
//   - power off while it writes: the sounds of the sector it works on are empty after the restart; in the last sector, or in the first save of all, every
//     stored sound is lost and the unit starts with its factory sounds;
// So everything is read back before the save. What did not arrive never reaches the flash.

import { dt1 } from '../../core/midi/roland.js';
import { userStore } from './roland-user-store.js';

export const MODE_AT = [0x0f, 0x00, 0x10, 0x10];
export const [OPEN, SAVE, CLOSE] = [0, 1, 2];
// The longest time after the save: the notice stays for it, and the editor waits for it unless the unit was silent and answers again. The OS takes flash parts with AMD commands and writes word by word. The
// longest time found (S29GL128N): 27 sectors x 3.5 s, about 27 s to clear them first, 1,769,472 words x 1.024 ms = 1933 s
const WRITE_S = 2040;
// One changed sound is one sector: seconds, perhaps between two requests of the editor. The rewrite starts 0.3 s after the save and no request is answered in it, so half a minute of answers is enough
const CALM_S = 30;

export function jupiterStore(io, times) {
  const { N, MODEL, os, writeS = WRITE_S } = io, say = (v) => (ctx) => dt1(MODEL, ctx.deviceId, MODE_AT, [v]);
  return userStore({
    ...io, writeS, calmS: CALM_S, startMs: 1000,
    more: `The manual does not name this function. It was read from the unit's own OS ${os} and checked in an emulator, not on a real ${N}. The time was not measured on a unit: it is the longest one from the data sheets of such flash memories, and the unit is probably much faster. The editor can read only the working memory of the unit. So only a restart after that time proves that the store is kept. The screen of the unit shows "LIBRARIAN Mode" while the editor writes: do not press EXIT there.`,
    risk: `The ${N} then writes the changed parts of its user memory again. This can take up to ${writeS / 60} minutes. If the power fails in that time, all stored live sets, tones and registrations can be lost.`,
    safe: `The safe way: send the sound to what plays now, then store it on the ${N}.`,
    backup: '"Back up all" reads all stored registrations, live sets and tones into the Branch Library first: more than an hour over a MIDI cable.',
    isBackup: (s) => /^Stored /.test(s.entry),
    note: (all) => (all.some((w) => w.object === 'liveset') && !all.some((w) => w.object === 'tone') ? 'Only the live set itself is stored. Store an edited SN synth tone of a layer in its own place, and choose it there first.'
      : all.some((w) => w.object === 'registration') && !all.some((w) => w.object !== 'registration') ? 'Only the registration itself is stored. Edited live sets and tones need their own places.' : ''),
    mode: { open: say(OPEN), save: say(SAVE), close: say(CLOSE) },
  }, times);
}
