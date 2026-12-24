// A simulated DB50XG, DB60XG or MU10 (the demo and the tests): the shared XG simulator with these units' sound module modes. It
// takes everything and answers nothing, as their operating systems do; what it holds: `mem`.

import * as MU from './yamaha-mu50-xg.js';
import { TG_KITS } from './yamaha-mu50-data.js';
import { xgSimulator } from './yamaha-xg-sim.js';

const { MODE, PART_SIZE, PARTS } = MU;
const KITS = new Set(Object.keys(TG_KITS).map(Number));

/** X: the unit's tables; startOf(key, mode), loadKit(mode, d, setup, msb, pgm): yamaha-xg-boards.js;
 *  identity: of a unit that answers (the MU15), its reply from the model bytes on; pushLimits: false where the note limits do not take each other along. */
export function boardSimulator({ X, name, startOf, loadKit, docMode = true, identity = null, pushLimits = true }) {
  const own = { mode: MODE.XG, voice: [], kit: [[0, 0, 0], [0, 0, 0]] };
  const load = (mem, p) => { const o = p * PART_SIZE, m = mem.parts[o + 7]; if (m > 1) loadKit(own.mode, mem.drums, m - 2, mem.parts[o + 1], mem.parts[o + 3]); };
  function start(mem, mode) {
    own.mode = mode;
    mem.system.set(X.INIT.system());
    for (const k of ['effects', 'parts', 'drums']) mem[k] = startOf(k, mode);
    own.voice = Array.from({ length: PARTS }, () => [0, 0, 0]);
    own.kit = [[0, 0, 0], [0, 0, 0]];
  }
  /** TG300B: a voice changes no part mode, the mode "drum" is drumS1, a kit the unit does not have is not taken. */
  function tgPart(mem, p, a, v) {
    const d = mem.parts, o = p * PART_SIZE, m = d[o + 7];
    if (a === 7) {
      if (m > 1) own.kit[m - 2] = [...d.slice(o + 1, o + 4)]; else own.voice[p] = [...d.slice(o + 1, o + 4)];
      d[o + 7] = v === 1 ? 2 : Math.min(3, v);
      d.set(d[o + 7] ? own.kit[d[o + 7] - 2] : own.voice[p], o + 1);
      return;
    }
    if (m && a !== 3) return;
    if (m && !KITS.has(v)) return;
    d[o + a] = v;
    if (m) { own.kit[m - 2] = [0, 0, v]; MU.shareKit(d, p); load(mem, p); }
  }
  function more(d, mem) {
    if (MU.isModuleChange(d)) {
      const mode = d[1] === 0x41 ? MODE.TG300B : d[3] === 0x01 ? MODE.DOC : MODE.XG;
      if (mode !== MODE.DOC || docMode) start(mem, mode);
      return [];
    }
    const m = MU.isXg(d) ? MU.parseXg(d) : null;
    if (!m) return null;
    if (!m.bulk) {
      if (own.mode === MODE.DOC) return [];
      if (own.mode !== MODE.TG300B || m.addr[0] !== 8 || ![1, 2, 3, 7].includes(m.addr[2]) || m.addr[1] >= PARTS) return null;
      tgPart(mem, m.addr[1], m.addr[2], m.data[0]);
      return [];
    }
    // a part's first block loads the kit of its drum setup
    if (m.addr[0] === 8 && m.addr[1] < PARTS && !m.addr[2]) {
      const o = m.addr[1] * PART_SIZE, sum = Array.from({ length: PARTS }, (_, p) => (p === m.addr[1] ? 0 : mem.parts[p * PART_SIZE])).reduce((a, b) => a + b, 0);
      const reserve = m.data[0] > 32 - sum ? mem.parts[o] : m.data[0]; // over the sum: not taken
      mem.parts.set([reserve, ...m.data.slice(1, 41)], o);
      MU.shareKit(mem.parts, m.addr[1]);
      load(mem, m.addr[1]);
      return [];
    }
    return null;
  }
  const sim = xgSimulator({ X, name, identity: identity ?? [0, 0, 0, 0, 0, 0], more, refuse: true, firstKit: [127, 0, 0], firstDrumMode: 3, sharedKits: true, pushLimits })();
  start(sim.mem, MODE.XG);
  const { handle } = sim;
  sim.own = own;
  if (!identity) sim.handle = (raw) => { handle(raw); return null; };
  return sim;
}
