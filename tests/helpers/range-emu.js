// The ends of every range (key, velocity, beam) of a unit of the Fantom generation, moved past each other in the editor and sent: what its own OS
// then holds must be what the editor shows.
import assert from 'node:assert/strict';
import { parseDt1, intToAddr } from '../../js/core/midi/roland.js';

/** u: the unit in the emulator; built: an object's parameters. How many ranges were tried. */
export function rangesAsOnUnit(u, T, built, ctx) {
  const bad = [];
  let n = 0;
  const give = (p, v, d) => {
    p.after?.(d, v, ctx);
    const m = p.send(v, ctx, d), q = parseDt1(Uint8Array.from(m[0]?.length ? m[0] : m), T.MODEL);
    u.write(q.addr, Array.from(q.data));
  };
  for (const low of built.params) {
    const high = /range lower$/i.test(low.label) && built.params.find((p) => p.offset === low.offset + 1 && /range upper$/i.test(p.label));
    if (!high) continue;
    for (const [p, v] of [[low, 90], [high, 10]]) {
      const d = T.defaults(built);
      for (const [q, x] of [[low, 1], [high, 60], [low, 30]]) { d[q.offset] = x; give(q, x, d); }
      d[p.offset] = v; give(p, v, d);
      const [a, b] = [low, high].map((q) => u.read(intToAddr(built.rebase(q.address)), 1)[0].data[0]);
      if (a !== d[low.offset] || b !== d[high.offset]) bad.push(`${low.section} ${low.label} ${v}: unit ${a}-${b}, editor ${d[low.offset]}-${d[high.offset]}`);
    }
    n++;
  }
  assert.deepEqual(bad, []);
  return n;
}
