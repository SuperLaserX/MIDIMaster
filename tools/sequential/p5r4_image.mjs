// The Prophet-5 / Prophet-10 Rev4 Main OS's ARM application as the boot ROM loads it (no side effects; used by
// p5r4_extract.mjs and the tests): the update SysEx's plain 7-bit packing undone (F0 01 32 <packed> F7), the Analog
// Devices loader stream's first executable's blocks written (fills expanded) into 0x20010000-0x20051000 (its code and
// initialised data; the .bss from 0x200505A4 stays zero); the tables the editor's data comes from read from it.
export const BASE = 0x20010000;
export const SIZE = 0x41000;

export function loadApp(syx) {
  if (syx[0] !== 0xf0 || syx[1] !== 0x01 || syx[2] !== 0x32) throw new Error('not a Prophet-5 Rev4 OS update');
  const b = syx.subarray(3, syx.length - 1);
  const u = Buffer.alloc(Math.floor(b.length / 8) * 7);
  for (let g = 0, o = 0; g + 8 <= b.length; g += 8) for (let k = 0; k < 7; k++) u[o++] = b[g + 1 + k] | (((b[g] >> k) & 1) << 7);
  const mem = Buffer.alloc(SIZE);
  let pos = 7, firsts = 0;
  while (pos + 16 <= u.length) {
    const code = u.readUInt32LE(pos), addr = u.readUInt32LE(pos + 4), count = u.readUInt32LE(pos + 8), arg = u.readUInt32LE(pos + 12);
    if (![0xad, 0xac, 0xab, 0xaa].includes(code >>> 24)) break;
    const flags = code & 0xffff, fill = flags & 0x100, first = flags & 0x4000;
    if (first) firsts++;
    if (firsts === 1 && !first && addr >= BASE && addr < BASE + SIZE) {
      const o = addr - BASE, n = Math.min(count, mem.length - o);
      if (fill) for (let i = 0; i < n; i++) mem[o + i] = (arg >>> (8 * (i & 3))) & 0xff;
      else u.copy(mem, o, pos + 16, pos + 16 + n);
    }
    pos += 16 + (fill || first ? 0 : count);
  }
  return mem;
}

/** Readers over the image: 8 / 16 / 32-bit words at an address. */
export function readers(mem) {
  const at = (a) => { const o = a - BASE; if (o < 0 || o >= mem.length) throw new Error(`address ${a.toString(16)} outside the image`); return o; };
  return { b: (a) => mem[at(a)], w16: (a) => mem.readUInt16LE(at(a)), w32: (a) => mem.readUInt32LE(at(a)) };
}

// the program range table 0x2004C478: {u16 max, u16 default, char *, char *} per parameter (the strings are empty)
export const RANGES = 0x2004c478;
export const PARAM_COUNT = 99;
export const range = (mem) => { const r = readers(mem); return (p) => ({ max: r.w16(RANGES + 12 * p), def: r.w16(RANGES + 12 * p + 2) }); };
