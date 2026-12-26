// Boss RC-300: its USB drive (boss-rc-drive.js) with its own files.
import { rcDrive } from './boss-rc-drive.js';
import * as F from './boss-rc300-files.js';
import * as P from './boss-rc300-params.js';

const { ID, get, put } = F, OWN = [0, 1, 2, ID.IN_USE]; // what the unit keeps for itself: the ends of its pedal, whether it has to look through its files, the memory in use
export function demoMemory(k) {
  const d = F.makeMemory(['Demo loops', 'Demo effects', 'Demo empty'][k]);
  if (k === 0) for (const t of [0, 1, 2]) F.setFacts(d, t, F.loopFacts(176400, 8, 2));
  if (k === 1) { put(d, ID.FX_ON, 1); put(d, ID.FX_TARGET, 0); P.setEffect(d, 13); }
  return d;
}
export const drive = rcDrive(F, P, {
  unit: 'RC-300', id: 'rc300', shortest: '1.5 seconds', ours: F.isRc300,
  inUse: (s) => get(s, ID.IN_USE), keep: (s, old) => OWN.forEach((p) => put(s, p, get(old, p))),
  tempo: (d) => get(d, ID.TEMPO), setTempo: (d, v) => put(d, ID.TEMPO, v), beat: (d) => F.eighths(get(d, ID.BEAT)),
  length: (d, t) => (F.hasLoop(d, t) ? get(d, ID.LENGTH, t) : 0), known: F.hasLoop, loopTempo: (d, t) => get(d, ID.LOOP_TEMPO, t), factsTempo: (f) => f[ID.LOOP_TEMPO],
  measures: (d, t) => String(get(d, ID.MEASURES, t) || ''),
  newTempo: ({ after }) => { const t = F.leader(after); return t < 0 ? null : get(after, ID.LOOP_TEMPO, t); }, // the unit does the same after USB
  demo: () => ({ [F.MEMORY_FILE]: F.memoryFile(Array.from({ length: F.MEMORIES }, (_, k) => demoMemory(k))), [F.SYSTEM_FILE]: F.systemFile(F.makeSystem()) }),
});
export const simulate = () => drive.simulate([0x5c, 2, 0, 0, 0, 0, 0, 0]);
