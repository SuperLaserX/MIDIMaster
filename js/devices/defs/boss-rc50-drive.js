// Boss RC-50: its USB drive (boss-rc-drive.js) with its own files.
import { rcDrive } from './boss-rc-drive.js';
import * as F from './boss-rc50-files.js';
import * as P from './boss-rc50-params.js';

const { ID, get, put } = F, KEPT = [ID.IN_USE, ...P.UNUSED];
export function demoMemory(k) {
  const d = F.makeMemory(['Demo loops', 'Demo single', 'Demo empty'][k]);
  if (k === 0) { put(d, 0x57, 30, 1); put(d, 0x57, 70, 2); }
  if (k === 1) { put(d, 0x34, 0); put(d, ID.TEMPO, 960); put(d, ID.BEAT, 1); }
  return d;
}
export const drive = rcDrive(F, P, {
  unit: 'RC-50', id: 'rc50', shortest: '1.5 seconds', words: { memory: 'patch', track: 'phrase' }, setTempoOfLoops: true, ours: F.isRc50,
  usb: 'To see the drive, stop playing on the RC-50, connect it by USB, press SYSTEM/USB until "USB: Connect PC ?" is on the display, then WRITE. The drive BOSS_RC-50 appears with the folder ROLAND. After you eject it, press EXIT on the RC-50.', loadTitle: 'MIDI sockets',
  inUse: (s) => get(s, ID.IN_USE), keep: (s, old) => KEPT.forEach((p) => put(s, p, get(old, p))),
  tempo: (d) => get(d, ID.TEMPO), setTempo: (d, v) => put(d, ID.TEMPO, v), beat: (d) => F.eighths(get(d, ID.BEAT)),
  known: () => true, loopTempo: (d, t) => get(d, ID.LOOP_TEMPO, t), factsTempo: (f) => f[ID.LOOP_TEMPO], measures: F.measuresOf,
  newTempo: ({ facts, others }) => (others ? null : facts[ID.LOOP_TEMPO]), // the first loop
  demo: () => ({ [F.MEMORY_FILE]: F.memoryFile(Array.from({ length: F.MEMORIES }, (_, k) => demoMemory(k))), [F.SYSTEM_FILE]: F.makeSystem() }),
});
export const simulate = () => drive.simulate(null);
