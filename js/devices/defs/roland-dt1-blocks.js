// Roland units whose memory is a set of blocks read with RQ1 and written with DT1 (JV-880 and its relatives): lays
// blocks out one after the other as an object's data and makes its parameters, reads, writes, receive and .syx hooks.
//
//   const R = dt1Blocks({ model: [0x46], blocks: FW });   FW: {block: [[default, min, max] | null, ...]} per byte offset
//                                                         (null: the second byte of a two-nibble value)
//   R.build([{key, block, spec, address, section}], rebase)
//     spec: [[offset, label, group, extra], ...]          address: a 7-bit-packed number (addrToInt)
//     rebase(address): the copy being edited (e.g. a performance part's patch instead of the patch-mode patch); null: that
//     copy has no such block (it is not read or sent, and keeps its defaults)
//   Options for units that differ: alen (address bytes, default 4), nameLength (default 12), wide: 7 (a two-byte value
//   holds 7 bits in each byte instead of 4), join (neighbouring blocks in one message of up to 256 bytes: the JD-800; the JV
//   units take 128 data bytes at most, so theirs stay apart). Where a function takes `base`, it may also be a function like rebase.

import { readText } from '../../core/model/memmap.js';
import { dt1, dt1Chunks, parseDt1, readBlock, intToAddr, addrToInt } from '../../core/midi/roland.js';
import { byteName, charRange, paramChanges } from '../generic/namefield.js';

/** 'aa bb cc dd' (hex) as a number. */
export const A = (s) => addrToInt(s.split(' ').map((x) => parseInt(x, 16)));

export function dt1Blocks({ model, blocks: FW, alen = 4, nameLength = 12, wide = 4, join = false }) {
  const addr = (n) => intToAddr(n, alen);
  const low = 2 ** wide - 1;
  function build(list, rebase = (a) => a) {
    const params = [];
    const parts = [];
    let offset = 0;
    for (const b of list) {
      const fw = FW[b.block];
      parts.push({ address: b.address, offset, size: fw.length, block: b.block });
      for (const [at, label, group, extra = {}] of b.spec) {
        const [def, min, max] = fw[at];
        const two = fw[at + 1] === null;
        const start = offset;
        const p = {
          key: `${b.key}_${at}`, label, group, section: b.section, offset: offset + at, min, max, default: def,
          ...(two ? (wide === 4 ? { nibbles: 2 } : { size: 2, get: (d) => (d[start + at] << wide) | d[start + at + 1], set: (d, v) => { d[start + at] = v >> wide; d[start + at + 1] = v & low; } }) : {}), address: b.address + at, blockOffset: offset, ...extra,
        };
        if (extra.dynamic) p.dynamic = (data, ctx) => extra.dynamic(data, ctx, p);
        p.send = (_v, ctx, data) => {
          const a = rebase(p.address);
          return a === null ? [] : dt1(model, ctx.deviceId, addr(a), Array.from(data.slice(p.offset, p.offset + (two ? 2 : 1))));
        };
        params.push(p);
      }
      offset += fw.length;
    }
    return { size: offset, params, parts, rebase, blocks: list };
  }

  function defaults(built) {
    const d = new Uint8Array(built.size);
    built.parts.forEach((b) => FW[b.block].forEach((x, i) => {
      if (!x) return;
      const at = b.offset + i;
      if (FW[b.block][i + 1] === null) { d[at] = x[0] >> wide; d[at + 1] = x[0] & low; } else d[at] = x[0];
    }));
    return d;
  }

  const first = (built) => built.parts[0].address;
  const addrOf = (built, part, base) => (base === undefined ? built.rebase(part.address) : typeof base === 'function' ? base(part.address) : base + (part.address - first(built)));

  /** What one read or write covers: every block by itself, or with `join` stretches of memory without a gap: [{address, offset, size}]. */
  function runs(built, base) {
    const out = [];
    for (const part of built.parts) {
      const address = addrOf(built, part, base);
      const last = out.at(-1);
      if (address === null) continue;
      if (join && last && last.address + last.size === address && last.offset + last.size === part.offset) last.size += part.size;
      else out.push({ address, offset: part.offset, size: part.size });
    }
    return out;
  }
  /** Read every block; `base` moves it (default: the copy being edited). */
  async function fetchParts(api, built, base) {
    const out = defaults(built);
    for (const run of runs(built, base)) out.set(await readBlock(api.g.client, model, api.ctx.deviceId, addr(run.address), run.size), run.offset);
    return out;
  }
  /** One DT1 per block (with `join`: per 256 bytes of a stretch). */
  const writeParts = (built, data, dev, base) => runs(built, base).flatMap((run) => dt1Chunks(model, dev, addr(run.address), data.slice(run.offset, run.offset + run.size), 256));

  const put = (built, base, p, d) => {
    let hit = false;
    const a = addrToInt(p.addr);
    for (const part of built.parts) {
      const pa = addrOf(built, part, base);
      if (pa === null) continue;
      for (let i = 0; i < p.data.length; i++) { const k = a + i - pa; if (k >= 0 && k < part.size) { d[part.offset + k] = p.data[i]; hit = true; } }
    }
    return hit;
  };
  /** A DT1 the unit sent on its own, applied to the object being edited. */
  const receiver = (built) => (raw, data) => {
    const p = parseDt1(raw, model, alen);
    if (!p?.ok) return null;
    const d = Uint8Array.from(data);
    return put(built, undefined, p, d) ? d : null;
  };
  /** Every DT1 of a .syx; baseOf(address) -> the object's own base in that memory, or null. */
  const fromSyx = (built, baseOf) => (msgs) => {
    const d = defaults(built);
    let hit = false;
    for (const m of msgs) {
      const p = parseDt1(m, model, alen);
      const base = p?.ok ? baseOf(addrToInt(p.addr)) : null;
      if (base !== null && put(built, base, p, d)) hit = true;
    }
    return hit ? d : null;
  };

  const nameOf = (data) => readText(data, 0, nameLength);
  /** The name (12 characters, or nameLength) as one text box; each changed character goes as a DT1 of its own. */
  const nameField = (built) => {
    const keys = built.params.filter((p) => p.group === 'Name').map((p) => p.key);
    return { ...byteName({ at: 0, length: nameLength }), chars: charRange(32, 125), group: 'Name', help: 'Letters, digits, space and ASCII punctuation except ~', send: (d, ctx, before) => paramChanges(built, keys, d, ctx, before) };
  };
  return { build, defaults, fetchParts, writeParts, receiver, fromSyx, nameOf, nameField };
}
