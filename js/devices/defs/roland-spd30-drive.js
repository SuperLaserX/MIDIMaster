// Roland SPD-30: its USB memory with the phrases (roland-td-ptns.js), and the names the lists of the other pages show: those of the backup last shown or opened.
import { patternDrive } from './roland-td-ptns.js';
import * as F from './roland-spd30-files.js';
import * as P from './roland-spd30-params.js';

const { upTo } = F;
export const {
  driveOf, setDrive, openFolder, chooseDrive, chooseSet, placeText, readKit, openKit, openSetup, openPart, savePart, places, saveKit, saveSetup, putBack, drivePage, selectMsgs, goodBackups, backupOf, memoryOf, pendingIn, slotOf, isOpen,
  placeOf, showPattern, keepPattern, keepSettings, pendingPatterns, savePatterns, readAgain, fromFile, openPatternFile, savePatternFile, editsOf,
} = patternDrive(F);

const read = new WeakMap(); // backup -> its names
P.namesFrom((x) => {
  const memory = x && memoryOf(x); if (!memory) return null;
  if (!read.has(memory)) read.set(memory, { kits: upTo(F.M.kits).map((i) => F.nameOf(F.kitIn(memory, i))), phrases: memory.phrases.map((_, i) => (memory.phrases[i] ? F.nameOf(F.partIn(memory, 'pattern', i)) : '')), banks: upTo(3).map((i) => F.nameOf(F.partIn(memory, 'trig', i))), chains: upTo(8).map((i) => F.nameOf(F.partIn(memory, 'chain', i))) });
  const n = read.get(memory), edits = editsOf(x); return edits.size ? { ...n, phrases: n.phrases.map((t, i) => (edits.has(i) ? F.nameOf(edits.get(i).head) : t)) } : n;
});
