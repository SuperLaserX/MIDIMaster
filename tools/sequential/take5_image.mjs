// The Take 5 Main OS's ARM application as the boot ROM loads it (no side effects; used by take5_extract.mjs and the
// tests): the update SysEx's plain 7-bit packing undone, the Analog Devices loader stream's second executable's blocks
// written (fills expanded) into 0x89400000-0x89440000; the range table 0x89430A60 read from it.
export function loadApp(syx) {
  const b = syx.subarray(3, syx.length - 1);
  const u = Buffer.alloc(Math.floor(b.length / 8) * 7);
  for (let g = 0, o = 0; g + 8 <= b.length; g += 8) for (let k = 0; k < 7; k++) u[o++] = b[g + 1 + k] | (((b[g] >> k) & 1) << 7);
  const mem = Buffer.alloc(0x40000);
  let pos = 7, firsts = 0;
  while (pos + 16 <= u.length) {
    const code = u.readUInt32LE(pos), addr = u.readUInt32LE(pos + 4), count = u.readUInt32LE(pos + 8), arg = u.readUInt32LE(pos + 12);
    if (![0xad, 0xac, 0xab, 0xaa].includes(code >>> 24)) break;
    const flags = code & 0xffff, fill = flags & 0x100, first = flags & 0x4000;
    if (first) firsts++;
    if (firsts === 2 && !first && addr >= 0x89400000 && addr < 0x89440000) {
      const o = addr - 0x89400000, n = Math.min(count, mem.length - o);
      if (fill) for (let i = 0; i + 4 <= n; i += 4) mem.writeUInt32LE(arg, o + i);
      else u.copy(mem, o, pos + 16, pos + 16 + n);
    }
    pos += 16 + (fill || first ? 0 : count);
  }
  return mem;
}

export function ranges(mem) {
  const B = 0x89400000;
  return (p) => ({ max: mem.readUInt16LE(0x89430a60 - B + 12 * p), def: mem.readUInt16LE(0x89430a60 - B + 12 * p + 2) });
}
