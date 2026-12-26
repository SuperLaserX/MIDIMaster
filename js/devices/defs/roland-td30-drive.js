// Roland TD-30: its USB memory with the user patterns (roland-td-ptns.js), and the names the lists of the other pages show.
import { patternDrive } from './roland-td-ptns.js';
import * as F from './roland-td30-files.js';
import * as P from './roland-td30-params.js';

const { upTo } = F;
export const {
  driveOf, setDrive, openFolder, chooseDrive, placeText, readKit, openKit, openSetup, openPart, savePart, places, saveKit, saveSetup, putBack, drivePage, selectMsgs, goodBackups, backupOf, memoryOf, pendingIn, slotOf, isOpen,
  placeOf, showPattern, keepPattern, keepSettings, pendingPatterns, savePatterns, readAgain, fromFile, openPatternFile, savePatternFile, editsOf,
} = patternDrive(F);

const read = new WeakMap(); // memory -> its names
P.namesFrom((x) => {
  const memory = x && memoryOf(x); if (!memory) return null;
  if (!read.has(memory)) read.set(memory, { kits: upTo(100).map((i) => F.nameOf(F.kitIn(memory, i))), patterns: upTo(100).map((i) => F.nameOf(F.partIn(memory, 'pattern', i))) });
  const n = read.get(memory), edits = editsOf(x); return edits.size ? { kits: n.kits, patterns: n.patterns.map((t, i) => (edits.has(i) ? F.nameOf(edits.get(i).head) : t)) } : n;
});
