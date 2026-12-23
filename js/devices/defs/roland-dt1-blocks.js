// Roland units whose memory is a set of blocks read with RQ1 and written with DT1 (JV-880 and its relatives): lays
// blocks out one after the other as an object's data and makes its parameters, reads, writes, receive and .syx hooks.
//
//   const R = dt1Blocks({ model: [0x46], blocks: FW });   FW: {block: [[default, min, max] | null, ...]} per byte offset
//                                                         (null: the second byte of a two-nibble value)
//   R.build([{key, block, spec, address, section}], rebase)
//     spec: [[offset, label, group, extra], ...]          address: a 7-bit-packed number (addrToInt)
//     rebase(address): the copy being edited (e.g. a performance part's patch instead of the patch-mode patch)

import { readText } from '../../core/model/memmap.js';
import { dt1, dt1Chunks, parseDt1, readBlock, intToAddr, addrToInt } from '../../core/midi/roland.js';
import { byteName, charRange, paramChanges } from '../generic/namefield.js';

/** 'aa bb cc dd' (hex) as a number. */
export const A = (s) => addrToInt(s.split(' ').map((x) => parseInt(x, 16)));

export function dt1Blocks({ model, blocks: FW }) {
  function build(list, rebase = (a) => a) {
    const params = [];
    const parts = [];
    let offset = 0;
    for (const b of list) {
      const fw = FW[b.block];
      parts.push({ address: b.address, offset, size: fw.length });
      for (const [at, label, group, extra = {}] of b.spec) {
        const [def, min, max] = fw[at];
        const two = fw[at + 1] === null;
        const p = {
          key: `${b.key}_${at}`, label, group, section: b.section, offset: offset + at, min, max, default: def,
          ...(two ? { nibbles: 2 } : {}), address: b.address + at, blockOffset: offset, ...extra,
        };
        if (extra.dynamic) p.dynamic = (data, ctx) => extra.dynamic(data, ctx, p);
        p.send = (_v, ctx, data) => dt1(model, ctx.deviceId, intToAddr(rebase(p.address)), Array.from(data.slice(p.offset, p.offset + (two ? 2 : 1))));
        params.push(p);
      }
      offset += fw.length;
    }
    return { size: offset, params, parts, rebase, blocks: list };
  }

  function defaults(built) {
    const d = new Uint8Array(built.size);
    built.blocks.forEach((b, k) => FW[b.block].forEach((x, i) => {
      if (!x) return;
      const at = built.parts[k].offset + i;
      if (FW[b.block][i + 1] === null) { d[at] = x[0] >> 4; d[at + 1] = x[0] & 15; } else d[at] = x[0];
    }));
    return d;
  }

  const first = (built) => built.parts[0].address;
  const addrOf = (built, part, base) => (base === undefined ? built.rebase(part.address) : base + (part.address - first(built)));

  /** Read every block; `base` moves it (default: the copy being edited). */
  async function fetchParts(api, built, base) {
    const out = new Uint8Array(built.size);
    for (const part of built.parts) out.set(await readBlock(api.g.client, model, api.ctx.deviceId, intToAddr(addrOf(built, part, base)), part.size), part.offset);
    return out;
  }
  /** One DT1 per block. */
  const writeParts = (built, data, dev, base) => built.parts.flatMap((part) => dt1Chunks(model, dev, intToAddr(addrOf(built, part, base)), data.slice(part.offset, part.offset + part.size), 256));

  const put = (built, base, p, d) => {
    let hit = false;
    const a = addrToInt(p.addr);
    for (const part of built.parts) {
      const pa = addrOf(built, part, base);
      for (let i = 0; i < p.data.length; i++) { const k = a + i - pa; if (k >= 0 && k < part.size) { d[part.offset + k] = p.data[i]; hit = true; } }
    }
    return hit;
  };
  /** A DT1 the unit sent on its own, applied to the object being edited. */
  const receiver = (built) => (raw, data) => {
    const p = parseDt1(raw, model);
    if (!p?.ok) return null;
    const d = Uint8Array.from(data);
    return put(built, undefined, p, d) ? d : null;
  };
  /** Every DT1 of a .syx; baseOf(address) -> the object's own base in that memory, or null. */
  const fromSyx = (built, baseOf) => (msgs) => {
    const d = defaults(built);
    let hit = false;
    for (const m of msgs) {
      const p = parseDt1(m, model);
      const base = p?.ok ? baseOf(addrToInt(p.addr)) : null;
      if (base !== null && put(built, base, p, d)) hit = true;
    }
    return hit ? d : null;
  };

  const nameOf = (data) => readText(data, 0, 12);
  /** The 12-character name as one text box; each changed character goes as a DT1 of its own. */
  const nameField = (built) => {
    const keys = built.params.filter((p) => p.group === 'Name').map((p) => p.key);
    return { ...byteName({ at: 0, length: 12 }), chars: charRange(32, 125), group: 'Name', help: 'Letters, digits, space and ASCII punctuation except ~', send: (d, ctx, before) => paramChanges(built, keys, d, ctx, before) };
  };
  return { build, defaults, fetchParts, writeParts, receiver, fromSyx, nameOf, nameField };
}
