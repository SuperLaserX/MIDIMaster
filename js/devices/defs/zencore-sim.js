// A simulated ZEN-Core unit for the editors' demo mode and tests: a memory of blocks answering RQ1 and taking DT1.
//
//   const S = zencoreSim(Z, { identity: [...bytes of the identity reply...] });
//   S.add(address, bytes)          a block at an address (number)
//   S.addObject(layout, base, data)  all blocks of a tone or kit
//   S.handle(message) -> [replies]   S.state.mem: Map(address -> Uint8Array)
// RQ1 answers one DT1 per block, unsplit, from the address on. options.sizeIs 'data' (as measured on the MV-1): the size
// counts down by the data bytes sent, and the answer ends when the next block starts further away than what is left;
// 'span': it ends with the address span. Addresses that do not exist are silent.

import { addrToInt, intToAddr, checksum, dt1, dt1Chunks, parseDt1 } from '../../core/midi/roland.js';

export function zencoreSim(Z, { identity = null, deviceId = 0x10 } = {}) {
  const mem = new Map();
  let sorted = null;
  const state = { mem, writes: 0 };
  const order = () => (sorted ??= [...mem.keys()].sort((a, b) => a - b));
  const add = (addr, bytes) => { mem.set(addr, Uint8Array.from(bytes)); sorted = null; };
  const addObject = (L, base, data) => { for (const b of L.blocks) add(base + b.addr, data.subarray(b.off, b.off + b.size)); };
  const head = [0xf0, 0x41];
  const M = Z.model;
  const mine = (m) => head.every((x, i) => m[i] === x) && (m[2] === deviceId || m[2] === 0x7f) && M.every((x, i) => m[3 + i] === x);
  function handle(m) {
    if (m[0] !== 0xf0) return [];
    if (m[1] === 0x7e && m[3] === 0x06 && m[4] === 0x01) return identity ? [Uint8Array.from(identity)] : [];
    if (!mine(m)) return [];
    const at = 3 + M.length;
    const body = Array.from(m.slice(at + 1, -2));
    if (checksum(body) !== m[m.length - 2]) return [];
    if (m[at] === 0x11) {
      const a = addrToInt(body.slice(0, 4));
      let left = addrToInt(body.slice(4, 8));
      const out = [];
      let end = a;
      for (const s of order()) {
        const b = mem.get(s);
        if (s + b.length <= a) continue;
        const from = Math.max(0, a - s);
        if (Z.options.sizeIs === 'span' ? s >= a + left : left <= 0 || (out.length && s - end >= left)) break;
        const n = Math.min(b.length - from, Z.options.sizeIs === 'span' ? a + left - s - from : left);
        // nothing at the address asked for: silent
        if (!out.length && s > a) break;
        out.push(...dt1Chunks(M, deviceId, intToAddr(s + from), b.subarray(from, from + n), 256));
        end = s + from + n;
        if (Z.options.sizeIs !== 'span') left -= n;
      }
      return out;
    }
    const p = m[at] === 0x12 ? parseDt1(m, M) : null;
    if (p?.ok) {
      const a = addrToInt(p.addr);
      for (const s of order()) { const b = mem.get(s); if (a >= s && a + p.data.length <= s + b.length) { b.set(p.data, a - s); state.writes++; break; } }
    }
    return [];
  }
  return { state, handle, add, addObject, dt1: (addr, data) => dt1(M, deviceId, intToAddr(addr), data) };
}
