// The sounds of a simulated MOX (the demo and the tests): plain ones of our own; how it answers is yamaha-motif-sim.js.
import { writeValue } from './yamaha-motif-format.js';

const WAVES = { voice: [1, 60, 210, 420, 640, 950, 960, 980], drum: [1762, 1800, 1850, 1900, 1950] };
export const demoSounds = ({ F, effects, startEffect, fresh, waves = WAVES }) => (key, n, label) => {
  const d = F.setName(key)(fresh(key), label), at = (base, off, i = 0) => F.blockAt(key, base, i).at + off, effect = (base, slot, k) => { const list = effects[slot].options.filter(([v]) => v), o = at(base, 0); writeValue(d, o, 6, list[k % list.length][0]); startEffect(effects, slot, d, o); };
  if (key === 'voice') {
    d[0x18] = n % (F.BLOCK['400100'] ? 16 : 12);
    for (let e = 0; e < 1 + n % 4; e++) { d[at('410000', 0, e)] = 1; writeValue(d, at('410000', 2, e), 1, waves.voice[(n + e) % 8]); d[at('410000', 5, e)] = 64 + (e % 2 ? 1 : -1) * 12 * e; d[at('410000', 0x1a, e)] = 110; }
    d[at('420000', 0)] = F.BLOCK['400100'] ? n % 6 : [0, 2, 4, 5][n % 4]; writeValue(d, at('420000', 2), 1, 150 + 7 * (n % 12)); d[at('410000', 0x1e)] = 6 * (n % 9); d[at('410000', 0x22)] = 40 + n % 40;
    if (F.BLOCK['400100']) { effect('400200', 'cho', 3 + n); effect('400100', 'rev', n); } else effect('400300', 'ins', n);
  } else if (key === 'drum') {
    d[0x18] = 12;
    for (let k = 0; k < 73; k++) { writeValue(d, at('470000', 2, k), 1, waves.drum[(k + n) % 5] + k); d[at('470000', 0xe, k)] = 90 + (k * 7) % 38; d[at('470000', 7, k)] = 64 + ((k * 13) % 41) - 20; }
  } else if (key === 'performance' || key === 'mixing') {
    const sixteen = !!F.blockAt(key, '370000');
    for (let p = 0; p < (sixteen ? 16 : 4); p++) { const b = at(sixteen ? '370000' : '310000', 0, p); d[b + 1] = 63; d[b + 2] = p === 9 ? 40 : 8; d[b + 3] = p; if (!sixteen) d[b] = 1; }
  }
  return d;
};
