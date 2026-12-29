// A simulated S03 (the demo and the tests): its own messages as the Motif line's simulator takes them, and its XG messages, which the unit answers in
// Multi mode only. Both see the same Multi. docs/devices/yamaha-s03.md.
import { motifSimulator } from './yamaha-motif-sim.js';
import { xgSimulator } from './yamaha-xg-sim.js';
import { startEffect } from './yamaha-s03-params.js';
import { xgPlace } from './yamaha-s03-map.js';
import * as X from './yamaha-s03-xg.js';

const xg = xgSimulator({ X, name: 'S03', nameSize: 14, identity: [0x77, 4, 0, 0, 0, 1], firstKit: [127, 0, 0], firstDrumMode: 2, reserve: 64 });
export function s03Simulator({ F, spec, demo }) {
  const sim = motifSimulator({ F, spec, effects: {}, startEffect: () => {}, slotOf: () => undefined, demo, follow: (_key, d, block, off) => { if (block.base === '400010' && off === 0) startEffect('variation', d, block); } }), tone = xg(), own = sim.handle.bind(sim);
  const shared = F.KIND.performance.blocks.flatMap((b) => b.rows.flatMap(([off, type]) => { const to = xgPlace(b, off), at = to && X.placeOf(to); return at ? [{ from: b.at + off, n: type ? 2 : 1, key: at.key, at: at.at }] : []; }));
  const toXg = () => { for (const s of shared) tone.mem[s.key].set(sim.mem.edit.performance.subarray(s.from, s.from + s.n), s.at); }, back = () => { for (const s of shared) sim.mem.edit.performance.set(tone.mem[s.key].subarray(s.at, s.at + s.n), s.from); };
  sim.multi = false; sim.tone = tone.mem;
  sim.handle = (raw) => {
    if (raw[0] === 0xf0 && raw[1] === X.YAMAHA && raw[3] === X.XG) {
      if (!sim.multi) return [];
      toXg(); const out = tone.handle(raw); back();
      return out;
    }
    const m = F.parseChange(Array.from(raw));
    if (m?.addr[0] === 0x0a) { if (m.addr[2] < 2) sim.multi = m.addr[2] === 0; return []; }
    if (m && ((m.addr[0] >= 0x40 && sim.multi) || (m.addr[0] >= 0x30 && m.addr[0] < 0x40 && (!sim.multi || m.addr[0] === 0x31 || m.addr[1])))) return []; // changes of the other mode, and those it takes as bulk data only
    return own(raw);
  };
  return sim;
}
