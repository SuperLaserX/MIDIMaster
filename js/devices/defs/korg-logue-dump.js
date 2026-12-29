// The user units in a complete dump of a logue instrument, and in its messages: the steps that ask for every slot, and the items that
// the libraries get from the answers. The messages: korg-logue-units.js (one 4A holds a unit), korg-logue-load2.js (packets).
// Only 1A is sent here: it reads. Nothing of a dump goes back by itself: skipOnSend of each instrument holds 4A back.
import { ANSWER, ASK } from './korg-prologue-units.js';
import { unpack } from './korg-ms2000.js';
import { slotLabel as firstLabel } from './korg-logue-units.js';

export const ENTRY = 'User units';
const ch = (ctx) => (ctx?.channel ?? 0) & 15, u32 = (d, o) => (d[o] | d[o + 1] << 8 | d[o + 2] << 16 | d[o + 3] << 24) >>> 0;
const packed = (n) => n + Math.ceil(n / 7);

// The check sum in an answer of the first generation says nothing (korg-logue-units.js), so each of its slots is read until two readings
// are the same (`twice`, fulldump.js): a damaged unit would later run as code. A cut answer ends its reading at once and counts as damaged.
/** T: { U (logueUnits or logueUnits2), product, crc (a check of the sum that the answer carries: second generation) } */
export function unitDump({ U, product, crc = null }) {
  const packets = !!U.clearUnit, at = packets ? 11 : 10, labelOf = U.slotLabel ?? firstLabel;
  const mine = (b) => b?.[0] === 0xf0 && b[1] === 0x42 && b[3] === 0 && b[4] === 1 && b[5] === product && b[6] === ANSWER.unit && b[b.length - 1] === 0xf7 && Object.values(U.KINDS).some((k) => k.module === b[7] && b[8] < k.slots);
  const empty = (b) => b.length <= at + 1;
  /** All of an answer: as long as it says, for the first generation; every packet, for the second. */
  const whole = (list) => {
    if (empty(list[0])) return true;
    if (packets) return new Set(list.map((b) => b[9])).size === list[0][10] + 1;
    const n = u32(unpack(list[0].slice(at, at + 8)), 0); return list[0].length === at + packed(n + 8) + 1;
  };
  /** The unit in the messages of one slot; null: it is empty; undefined: it is not whole. */
  function unitIn(list) {
    if (empty(list[0])) return null; if (!whole(list)) return undefined;
    const parts = packets ? [...new Map(list.map((b) => [b[9], b])).values()].sort((a, b) => a[9] - b[9]) : list, d = Uint8Array.from(parts.flatMap((b) => [...unpack(b.slice(at, -1))]));
    const n = u32(d, 0), u = d.slice(8, 8 + n); if (!n) return null; if (u.length !== n || (crc && u32(d, 4) && crc(u) !== u32(d, 4))) return undefined; return u;
  }
  const steps = Object.values(U.KINDS).flatMap((k) => Array.from({ length: k.slots }, (_, slot) => ({
    entry: ENTRY, label: labelOf(k.module, slot), group: ENTRY, separate: true, bytes: (ctx) => U.message(ch(ctx), ASK.unit, k.module, slot),
    accept: (b) => mine(b) && b[7] === k.module && b[8] === slot, expect: (got) => got.length > 0 && (!packets || whole(got)), retry: 1, timeout: 25000, twice: crc ? null : whole, seconds: crc ? 0.4 : 0.8,
  })));
  /** The items of messages: a unit for each slot, and what rest(others) makes of the other messages. */
  function items(msgs, rest) {
    const groups = [], others = [];
    for (const m of msgs) {
      if (!mine(m)) { others.push(m); continue; }
      const last = groups.at(-1); // the next packet of the same slot goes with the one before
      if (packets && last && last[0][7] === m[7] && last[0][8] === m[8] && m[9] === last.length && !empty(m)) last.push(m); else groups.push([m]);
    }
    return [...(others.length ? rest(others) : []), ...groups.map((list, i) => {
      const u = unitIn(list), place = labelOf(list[0][7], list[0][8]), item = { key: `unit${i}`, label: place, name: u ? U.headOf(u).name : u === null ? 'empty' : 'not whole', msgs: list };
      // what is not whole stays as the messages it came in
      return u === undefined ? { ...item, name: '', label: `${place} (not whole)` } : { ...item, toPatch: async (source) => (u ? (await import('../../core/mainlib/logue-units.js')).unitPatch(U.platform, u, { source }) : null) };
    })];
  }
  return { steps, items, unitIn, mine };
}
