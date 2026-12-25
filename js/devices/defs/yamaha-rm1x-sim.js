// A simulated RM1x (the demo and the tests): it takes what its operating system takes (docs/devices/yamaha-rm1x.md), keeps it as the
// settings of the pattern shown, and answers only the identity request.

import * as X from './yamaha-rm1x-xg.js';

const CC = { 7: 0x0b, 10: 0x0e, 91: 0x13, 93: 0x12, 94: 0x14, 74: 0x18, 71: 0x19, 73: 0x1a, 75: 0x1b, 72: 0x1c, 65: 0x67, 5: 0x68 };
export function rm1xSimulator() {
  const mem = Object.fromEntries(Object.entries(X.INIT).map(([k, f]) => [k, f()])), state = { mem, section: 0 };
  return {
    state,
    handle(raw) {
      const [s, a, v] = raw, kind = s & 0xf0, o = (s & 15) * X.PART_SIZE;
      if (s === 0xf0) {
        if (a === 0x7e && raw[3] === 6 && raw[4] === 1) return [[0xf0, 0x7e, 0x7f, 6, 2, 0x43, 0, 0x41, 0x1d, 3, 0, 0, 0, 1, 0xf7]];
        if (a === 0x7f && raw[3] === 4 && raw[4] === 1) mem.system[4] = raw[6];
        else if (a === 0x43 && raw[2] === 0x7e && raw[6] === 0xf7 && raw[4] < 16) state.section = raw[4];
        else { const at = X.placeOf(X.parseXg(raw)?.addr); if (at) mem[at.key] = X.applyMessages(at.key, [raw], mem[at.key]).data; }
      } else if (kind === 0xb0 && (a === 0 || a === 32)) mem.parts[o + (a ? 2 : 1)] = v;
      else if (kind === 0xb0 && CC[a] !== undefined) mem.parts[o + CC[a]] = a === 65 ? Number(v > 63) : v;
      else if (kind === 0xc0) { mem.parts[o + 3] = a; mem.parts[o + 7] = X.isKitBank(mem.parts[o + 1]) ? 1 : 0; }
      return [];
    },
  };
}
