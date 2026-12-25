// A simulated RS7000 (the demo and the tests): it takes what its operating system takes (docs/devices/yamaha-rs7000.md), keeps it as the
// settings of the style shown, and answers only the identity request.

import * as X from './yamaha-rs7000-tg.js';

const CC = { 5: 0x34, 7: 3, 10: 4, 18: 0x3d, 19: 0x4d, 71: 0x4a, 72: 0x3e, 73: 0x3b, 74: 0x49, 75: 0x3c, 80: 0x3f, 81: 0x40, 82: 0x41, 83: 0x42, 91: 0x12, 93: 0x11, 94: 0x10 };
export function rs7000Simulator() {
  const mem = Object.fromEntries(Object.entries(X.INIT).map(([k, f]) => [k, f()])), bank = Array.from({ length: X.PARTS }, () => []), state = { mem, section: 0 };
  return {
    state,
    handle(raw) {
      const [s, a, v] = raw, kind = s & 0xf0, ch = s & 15;
      if (s === 0xf0) {
        if (a === 0x7e && raw[3] === 6 && raw[4] === 1) return [[0xf0, 0x7e, 0x7f, 6, 2, 0x43, 0, 0x41, 0x14, 4, 0, 0, 0, 1, 0xf7]];
        if (a === 0x43 && raw[2] === 0x7e && raw[6] === 0xf7 && raw[4] < 16) { state.section = raw[4]; return []; }
        const m = X.parse(raw), key = X.placeOf(raw);
        // a bank number waits for the program number
        if (m?.hi === 0x10 && m.lo < 2) bank[m.mid][m.lo] = raw;
        else if (key) { const list = m?.hi === 0x10 && m.lo === 2 ? [...bank[m.mid].filter(Boolean), raw] : [raw]; mem[key] = X.applyMessages(key, list, mem[key]).data; }
      } else if (kind === 0xb0 && (a === 0 || a === 32)) bank[ch][a ? 1 : 0] = X.change(0x10, ch, a ? 1 : 0, v);
      else if (kind === 0xc0) mem.parts = X.applyMessages('parts', [...bank[ch].filter(Boolean), X.change(0x10, ch, 2, a)], mem.parts).data;
      else if (kind === 0xb0 && CC[a] !== undefined) mem.parts[ch * X.PART_SIZE + CC[a]] = v;
      return [];
    },
  };
}
