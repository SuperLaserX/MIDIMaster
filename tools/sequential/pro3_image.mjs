// The Pro 3 Main OS 1.2.1.0's ARM application as the boot ROM loads it (no side effects; used by pro3_extract.mjs and
// the tests): the update SysEx's plain 7-bit packing undone (F0 01 31 <packed> F7), the Analog Devices loader stream's
// second executable's blocks written (fills expanded) into 0x88400000-0x88458000 (its code and initialised data; the
// .bss above stays zero); the tables the editor's data comes from read from it.
export const BASE = 0x88400000;
export const SIZE = 0x58000;

export function loadApp(syx) {
  if (syx[0] !== 0xf0 || syx[1] !== 0x01 || syx[2] !== 0x31) throw new Error('not a Pro 3 OS update');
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
    if (firsts === 2 && !first && addr >= BASE && addr < BASE + SIZE) {
      const o = addr - BASE, n = Math.min(count, mem.length - o);
      if (fill) for (let i = 0; i < n; i++) mem[o + i] = (arg >>> (8 * (i & 3))) & 0xff;
      else u.copy(mem, o, pos + 16, pos + 16 + n);
    }
    pos += 16 + (fill || first ? 0 : count);
  }
  return mem;
}

/** Readers over the image: 8 / 16 / 32-bit words and C strings at an address. */
export function readers(mem) {
  const at = (a) => { const o = a - BASE; if (o < 0 || o >= mem.length) throw new Error(`address ${a.toString(16)} outside the image`); return o; };
  const cstr = (a) => { if (a < BASE || a >= BASE + mem.length) return null; let s = ''; for (let i = a - BASE; mem[i]; i++) s += String.fromCharCode(mem[i]); return s; };
  return { b: (a) => mem[at(a)], w16: (a) => mem.readUInt16LE(at(a)), w32: (a) => mem.readUInt32LE(at(a)), cstr };
}

// the program range table 0x884394E4: {u16 max, u16 default, char *name, char *short name} per parameter (0-4092);
// the globals' 0x8843923C (53, the same form); the NRPN -> parameter table 0x884455C0 (4094 entries, 444 = none), the
// global NRPN -> global table 0x88456470 (45: NRPN 4096 + i)
export const RANGES = 0x884394e4, GLOBAL_RANGES = 0x8843923c, NRPNS = 0x884455c0, GLOBAL_NRPNS = 0x88456470;
export const PARAM_COUNT = 4093, GLOBAL_COUNT = 53, NONE = 444;
export const range = (mem) => { const r = readers(mem); return (p) => ({ max: r.w16(RANGES + 12 * p), def: r.w16(RANGES + 12 * p + 2), name: r.cstr(r.w32(RANGES + 12 * p + 4)), short: r.cstr(r.w32(RANGES + 12 * p + 8)) }); };
export const grange = (mem) => { const r = readers(mem); return (g) => ({ max: r.w16(GLOBAL_RANGES + 12 * g), def: r.w16(GLOBAL_RANGES + 12 * g + 2), name: r.cstr(r.w32(GLOBAL_RANGES + 12 * g + 4)) }); };
