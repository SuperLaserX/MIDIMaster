// Boss RC-505: its USB drive (boss-rc-drive.js) with its own files.
import { rcDrive } from './boss-rc-drive.js';
import * as F from './boss-rc505-files.js';
import * as P from './boss-rc505-params.js';

const track = (d, t, tag) => F.get(d, `TRACK${t + 1}.${tag}`), NUMBER = 'SETUP.MemNum';
export const DEMO = ['Demo loops', 'Demo effects', 'Demo empty'];
export function demoMemory(k) {
  const d = F.makeMemory(DEMO[k] ?? 'INIT MEMORY');
  if (k === 0) for (const t of [0, 1, 2]) F.setFacts(d, t, F.loopFacts(176400, 16, 2));
  if (k === 1) for (const [key, v] of [['INPUT_FX.Mod', 0], ['INPUT_FX.MltSw', 7], ['INPUT_FX.MltTyp1', 1], ['INPUT_FX.MltTyp2', 11], ['INPUT_FX.MltTyp3', 17], ['ASSIGN1.Sw', 1]]) F.put(d, key, v);
  return d;
}
export const drive = rcDrive(F, P, {
  unit: 'RC-505', id: 'rc505', shortest: '0.06 seconds', ours: F.isRc505,
  inUse: (s) => F.get(s, NUMBER, F.SYS), keep: (s, old) => F.put(s, NUMBER, F.get(old, NUMBER, F.SYS), F.SYS), // its copy of the memory in use belongs to this number
  tempo: (d) => F.get(d, 'MASTER.Tmp'), setTempo: (d, v) => F.put(d, 'MASTER.Tmp', v), beat: (d) => F.sixteenths(F.get(d, 'RHYTHM.Bt')),
  length: (d, t) => track(d, t, 'WavLen'), known: (d, t) => track(d, t, 'WavStat') === 1, loopTempo: (d, t) => track(d, t, 'RecTmp'), factsTempo: (f) => f.RecTmp,
  measures: (d, t) => { const m = P.measureOf(d, t + 1); return m > 0 ? String(m) : m > -6 ? 'Part of one' : ''; },
  newTempo: ({ before, after, t, facts, measures }) => (measures && !F.syncedLoop(before, t) && F.syncedLoop(after) ? facts.RecTmp : null), // the first loop with a tempo sets that of the memory
  demo: () => { const list = Array.from({ length: F.MEMORIES }, (_, k) => demoMemory(k)); return { [F.MEMORY_FILE]: F.encode(F.memoryText(list)), [F.SYSTEM_FILE]: F.encode(F.systemText(F.make(F.SYS), list[0])) }; },
});
export const { driveOf, setDrive, USE, KEEP_LIMIT, openFolder, chooseDrive, openMemory, openSystem, STALE, loops, saveMemory, saveSystem, putBack, loopBytes, prepare, likelyMeasures, setLoop, removeLoop, drivePage, loopsPage, demoFiles, demoDrive } = drive;
export const simulate = () => drive.simulate([0x72, 2, 0, 0, 0, 0, 0, 0]);
