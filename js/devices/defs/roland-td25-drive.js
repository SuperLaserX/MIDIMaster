// Roland TD-25: its USB memory (roland-td-drive.js), and the kit names the lists of the other pages show: those of the backup last shown or opened.
import { tdDrive } from './roland-td-drive.js';
import * as F from './roland-td25-files.js';
import * as P from './roland-td25-params.js';

const C = tdDrive(F);
export const { driveOf, setDrive, openFolder, chooseDrive, placeText, readKit, openKit, openSetup, openPart, savePart, places, saveKit, saveSetup, putBack, drivePage, selectMsgs, goodBackups } = C;
/** The memory of the backup in use, null when there is none. */
export function memoryOf(x) { const dr = driveOf(x); if (!dr) return null; return dr.backups.get(dr.use) ?? dr.backups.get(goodBackups(dr)[0]) ?? null; }
const read = new WeakMap(); // memory -> its names
P.namesFrom((x) => {
  const memory = x && memoryOf(x); if (!memory) return null;
  if (!read.has(memory)) read.set(memory, { kits: F.upTo(F.M.kits).map((i) => F.nameOf(F.kitIn(memory, i))) }); return read.get(memory);
});
