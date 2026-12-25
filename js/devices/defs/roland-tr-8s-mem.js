// Roland TR-8S: the unit's memory areas as the editor holds them (docs/devices/roland-tr-8s.md "The parameter map").
// Every area (system, sequencer state, a kit, a pattern) is kept as its 7-bit SysEx bytes in one Uint8Array: a
// parameter of n nibbles takes n bytes, as RQ1 / DT1 carry it. An area is made of segments (the blocks the unit
// answers one DT1 for); `offset` is where a segment starts in the array. The same data converts to and from the
// unit's binary blocks (commands 31 / 41 / 51 read, 30 / 40 / 50 write: little-endian C structures,
// roland-tr-8s-map.js LAYOUTS), which read and write a whole kit or pattern in one transfer.

import { STRUCTS, LAYOUTS, PRESET_TONES } from './roland-tr-8s-map.js';
import { dt1, rq1, parse, n7, DEV, CMD, readBlock, writeBlock, command } from './roland-tr-8s-samples.js';
import { SLOTS, TR8S, modelOf } from './roland-tr-models.js';

export const a2i = (bytes) => bytes.reduce((v, b) => v * 128 + b, 0);
export const i2a = (v, n = 3) => n7(v, n);
const SIZE7 = { b: 1, n2: 2, n4: 4, n8: 8 };
const BIN = { b: 1, n2: 1, n4: 2, n8: 4 };
export const size7 = (form) => (form[0] === 's' ? Number(form.slice(1)) : SIZE7[form]);

export const INSTRUMENTS = SLOTS;
export const VARIATIONS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'FILL 1', 'FILL 2'];

/**
 * An area: the segments a read of `base` answers with. segments: [{ addr (7-bit number of the 3 address bytes after
 * the area's first byte), size, offset, struct, binOff }]; structs: [{ struct, offset, binOff }] (where each struct
 * instance sits). address(n, a) -> the 4 address bytes of 7-bit address a (a number) in item n (the kit number...).
 */
function makeArea({ key, segments, structs, bin, size, address, total }) {
  const segs = segments.slice().sort((a, b) => a.addr - b.addr);
  return {
    key, segments: segs, structs, bin, size, address, total,
    /** The array offset of a 7-bit address (3 bytes after the area's first byte), or -1. */
    offsetOf(addr) {
      for (const s of segs) if (addr >= s.addr && addr < s.addr + s.size) return s.offset + addr - s.addr;
      return -1;
    },
    /** The 7-bit address (3 bytes) of an array offset. */
    addrOf(offset) {
      for (const s of segs) if (offset >= s.offset && offset < s.offset + s.size) return i2a(s.addr + offset - s.offset);
      return null;
    },
  };
}

// ------------------------------------------------------------------ the areas
const KIT_SEGMENTS = (() => {
  // one DT1 per kit block 00 bb 00 (common 00, reverb 01 ... ref 08, instruments 10-1A, their effects 20-2A)
  const blocks = new Map();
  for (const [st, addr] of LAYOUTS.kit.structs) {
    const block = Math.floor(addr / 128);
    const end = addr + STRUCTS[st].size;
    const b = blocks.get(block) ?? { addr: block * 128, size: 0 };
    b.size = Math.max(b.size, end - block * 128);
    blocks.set(block, b);
  }
  return [...blocks.values()].map((b) => ({ ...b, offset: b.addr }));
})();
export const KIT = makeArea({
  key: 'kit', segments: KIT_SEGMENTS, size: 0x2b * 128, bin: LAYOUTS.kit.bin, total: 128,
  structs: LAYOUTS.kit.structs.map(([struct, addr, binOff]) => ({ struct, offset: addr, binOff })),
  // kit k: 10 kk bb oo
  address: (k, a) => [0x10, k & 127, ...i2a(a, 2)],
});

// the system: 00 00 00 00 General, 00 01 00 00 category names, 00 02 00 00 Sound, 00 03 00 00 MIDI (512 bytes apart here)
export const SYS = makeArea({
  key: 'sys', size: 2048, bin: LAYOUTS.sys.bin, total: 1,
  segments: LAYOUTS.sys.structs.map(([st, addr]) => ({ addr, size: STRUCTS[st].size, offset: (addr >> 14) * 512 })),
  structs: LAYOUTS.sys.structs.map(([struct, addr, binOff]) => ({ struct, offset: (addr >> 14) * 512, binOff })),
  // 00 0s xx yy
  address: (_n, a) => [0x00, ...i2a(a, 3)],
});

// the sequencer state (01 00 00 00): one segment
export const STP = makeArea({
  key: 'stp', size: STRUCTS.stpGeneral.size, bin: 0, total: 1,
  segments: [{ addr: 0, size: STRUCTS.stpGeneral.size, offset: 0 }],
  structs: [{ struct: 'stpGeneral', offset: 0, binOff: 0 }],
  address: (_n, a) => [0x01, ...i2a(a, 3)],
});

// a pattern: the common block (00 00 00) and 10 variations (0v 00 00, v = 1-10) of 25 tracks (accent, 11 instruments and
// TRIGGER, 11 instrument motion lanes and two more) and a reserved run
export const PTN_COMMON = 256;
export const VAR_SIZE = LAYOUTS.ptn.variationSize; // 4872
export const PTN = makeArea({
  key: 'ptn', size: PTN_COMMON + 10 * VAR_SIZE, bin: LAYOUTS.ptn.bin, total: 128,
  segments: [{ addr: 0, size: STRUCTS.ptnCmn.size, offset: 0 },
    ...Array.from({ length: 10 }, (_, v) => ({ addr: (v + 1) * 16384, size: VAR_SIZE, offset: PTN_COMMON + v * VAR_SIZE }))],
  structs: [{ struct: 'ptnCmn', offset: 0, binOff: 0 },
    ...Array.from({ length: 10 }, (_, v) => LAYOUTS.ptn.variation.map(([struct, off, binOff]) => ({
      struct, offset: PTN_COMMON + v * VAR_SIZE + off, binOff: STRUCTS.ptnCmn.bin + v * LAYOUTS.ptn.variationBin + binOff,
    }))).flat()],
  // pattern n: 2p q0 (p = 0x20 + n / 8, q = n % 8)
  address: (n, a) => [0x20 + (n >> 3), ((n & 7) << 4) | (a >> 14), ...i2a(a & 0x3fff, 2)],
});

/** Where struct `name` sits in an area (the first, or the n-th instance). */
export function structAt(area, name, n = 0) {
  const all = area.structs.filter((s) => s.struct === name);
  return all[n] ?? null;
}

// ------------------------------------------------------------------ values in the 7-bit data
/** A field's value (nibbles joined; n8 signed 32-bit; text as a string). */
export function getField(data, offset, form) {
  if (form[0] === 's') return String.fromCharCode(...data.subarray(offset, offset + Number(form.slice(1))));
  if (form === 'b') return data[offset];
  let v = 0;
  const n = SIZE7[form];
  for (let i = 0; i < n; i++) v = v * 16 + (data[offset + i] & 15);
  return form === 'n8' ? v | 0 : v;
}
export function setField(data, offset, form, v) {
  if (form[0] === 's') {
    const n = Number(form.slice(1));
    const s = String(v ?? '');
    for (let i = 0; i < n; i++) data[offset + i] = i < s.length ? s.charCodeAt(i) & 127 : 32;
    return;
  }
  if (form === 'b') { data[offset] = v & 127; return; }
  const n = SIZE7[form];
  let x = form === 'n8' ? v >>> 0 : v;
  for (let i = n - 1; i >= 0; i--) { data[offset + i] = x % 16; x = Math.floor(x / 16); }
}

/** An area filled with the script's defaults (names as the script's dashes). */
export function areaDefaults(area) {
  const d = new Uint8Array(area.size);
  for (const s of area.structs) for (const [, off, form, , , def] of STRUCTS[s.struct].fields) setField(d, s.offset + off, form, form[0] === 's' ? def : def);
  return d;
}

// ------------------------------------------------------------------ SysEx
/** DT1 messages for `length` bytes of the data from `offset` (split at segment ends and at 128 bytes). */
export function dt1For(area, n, data, offset = 0, length = area.size, dev = DEV, max = 128) {
  const out = [];
  const end = offset + length;
  for (const s of area.segments) {
    const from = Math.max(offset, s.offset);
    const to = Math.min(end, s.offset + s.size);
    for (let p = from; p < to; p += max) {
      const q = Math.min(to, p + max);
      out.push(dt1(area.address(n, s.addr + p - s.offset), Array.from(data.subarray(p, q)), dev));
    }
  }
  return out;
}
/** The whole area as DT1s (the unit's own split: one DT1 per segment, longer ones at 240 bytes). */
export const areaDt1s = (area, n, data, dev = DEV) => dt1For(area, n, data, 0, area.size, dev, 240);

/** An RQ1 for the whole of area item n. */
export function areaRequest(area, n, dev = DEV) {
  if (area === KIT) return rq1([0x10, n & 127, 0, 0], 0x4000, dev); // 00 01 00 00
  if (area === PTN) return rq1(area.address(n, 0), 0x2c000, dev); // 00 0B 00 00
  if (area === SYS) return rq1([0, 0, 0, 0], 0x10000, dev); // 00 04 00 00: the four blocks
  return rq1([0x01, 0, 0, 0], STRUCTS.stpGeneral.size, dev);
}

/** Which area item a DT1 belongs to: { area, n, offset } or null. */
export function locate(raw) {
  const p = parse(raw);
  if (!p || p.cmd !== 0x12) return null;
  const [a0, a1, a2, a3] = p.addr;
  if (a0 === 0x10) return { area: KIT, n: a1, offset: KIT.offsetOf(a2 * 128 + a3), data: p.data };
  if (a0 >= 0x20 && a0 < 0x30) return { area: PTN, n: (a0 - 0x20) * 8 + (a1 >> 4), offset: PTN.offsetOf((a1 & 15) * 16384 + a2 * 128 + a3), data: p.data };
  if (a0 === 0x00) return { area: SYS, n: 0, offset: SYS.offsetOf(a1 * 16384 + a2 * 128 + a3), data: p.data };
  if (a0 === 0x01) return { area: STP, n: 0, offset: STP.offsetOf(a1 * 16384 + a2 * 128 + a3), data: p.data };
  return null;
}

/** Put a DT1 into the data of its area item (data: Uint8Array of the area); returns the bytes written. */
export function applyDt1(data, area, raw) {
  const l = locate(raw);
  if (!l || l.area !== area || l.offset < 0) return 0;
  let off = l.offset;
  let n = 0;
  // a DT1 may run over a segment's end into the next address: place byte by byte
  const p = parse(raw);
  const start = area === KIT ? p.addr[2] * 128 + p.addr[3] : area === PTN ? (p.addr[1] & 15) * 16384 + p.addr[2] * 128 + p.addr[3] : p.addr[1] * 16384 + p.addr[2] * 128 + p.addr[3];
  for (let i = 0; i < l.data.length; i++) {
    off = area.offsetOf(start + i);
    if (off < 0) continue;
    data[off] = l.data[i];
    n++;
  }
  return n;
}

// One transfer at a time: the block commands answer with chunks that carry no command of their own, and RQ1 replies
// are told apart only by address, so two reads at once (the System page reading while the Kit page reads all kits)
// would mix their data. Every read and write of this module, and the Samples page's jobs, go through this queue.
let chain = Promise.resolve();
/** Run fn() after every transfer queued before it; resolves with its result. */
export function serial(fn) {
  const run = chain.then(fn, fn);
  chain = run.catch(() => {});
  return run;
}

/** The bytes an area read answers with (the segments' sizes added up). */
export const areaBytes = (area) => area.segments.reduce((t, s) => t + s.size, 0);

/**
 * Read area item n with RQ1 (the unit answers with a DT1 per segment). io: { send(bytes), on(fn) -> off }. Resolves
 * with the data once every segment's bytes are in, rejects after `timeout` ms of silence.
 */
export function readArea(io, area, n, opts = {}) {
  return opts.inQueue ? readAreaNow(io, area, n, opts) : serial(() => readAreaNow(io, area, n, opts));
}
function readAreaNow(io, area, n, { dev = DEV, timeout = 1500, into = null } = {}) {
  const data = into ?? areaDefaults(area);
  const want = areaBytes(area);
  return new Promise((resolve, reject) => {
    let got = 0;
    let timer = null;
    const arm = () => { clearTimeout(timer); timer = setTimeout(() => { off?.(); reject(new Error(`the ${modelOf(io).name} sent ${got} of ${want} bytes (check that input and output are ${modelOf(io).name} CTRL)`)); }, timeout); };
    const off = io.on((raw) => {
      const l = locate(raw);
      if (!l || l.area !== area || l.n !== n) return;
      got += applyDt1(data, area, raw);
      if (got >= want) { clearTimeout(timer); off?.(); resolve(data); } else arm();
    });
    arm();
    io.send(areaRequest(area, n, dev));
  });
}

// ------------------------------------------------------------------ the binary blocks
const u = (b, o, n) => { let v = 0; for (let i = n - 1; i >= 0; i--) v = v * 256 + b[o + i]; return v; };
const putU = (b, o, n, v) => { let x = v; for (let i = 0; i < n; i++) { b[o + i] = x & 255; x = Math.floor(x / 256); } };

// A value outside its range in the unit's own memory (kits and patterns made before the OS added the parameter hold 0
// there) is answered by RQ1 as the unit's default: the script's default, except where the unit answers another
// (checked against the unit's backups: binary 0 read as 224 / 101).
const UNIT_DEFAULT = { 'PITCH COARSE': 224 };

/** The 7-bit area data of one binary block (bin: Uint8Array of area.bin bytes), as RQ1 would answer it. */
export function fromBinary(area, bin, into = null) {
  const d = into ?? areaDefaults(area);
  for (const s of area.structs) {
    for (const [name, off, form, min, max, def, boff] of STRUCTS[s.struct].fields) {
      const at = s.binOff + boff;
      if (form[0] === 's') { const n = Number(form.slice(1)); for (let i = 0; i < n; i++) d[s.offset + off + i] = bin[at + i] & 127; continue; }
      let v = u(bin, at, BIN[form]);
      if (form === 'n8') v |= 0;
      else if (v < min || v > max) v = UNIT_DEFAULT[name] ?? def;
      setField(d, s.offset + off, form, v);
    }
  }
  return d;
}
/** The binary block of 7-bit area data (padding bytes zero, or as in `like`). */
export function toBinary(area, data, like = null) {
  const b = like ? Uint8Array.from(like) : new Uint8Array(area.bin);
  for (const s of area.structs) {
    for (const [, off, form, , , , boff] of STRUCTS[s.struct].fields) {
      const at = s.binOff + boff;
      if (form[0] === 's') { const n = Number(form.slice(1)); for (let i = 0; i < n; i++) b[at + i] = data[s.offset + off + i]; continue; }
      const v = getField(data, s.offset + off, form);
      putU(b, at, BIN[form], form === 'n8' ? v >>> 0 : v);
    }
  }
  return b;
}

const BLOCK_CMD = { kit: [CMD.readKits, CMD.writeKits], ptn: [CMD.readPatterns, CMD.writePatterns], sys: [CMD.readSystem, CMD.writeSystem] };

/** Read `count` items from `first` with one block command: [7-bit data, ...] (opts.inQueue: the caller runs in serial()). */
export function readItems(io, area, first, count, opts = {}) {
  return opts.inQueue ? readItemsNow(io, area, first, count, opts) : serial(() => readItemsNow(io, area, first, count, opts));
}
async function readItemsNow(io, area, first, count, opts) {
  const [rd] = BLOCK_CMD[area.key];
  const args = area === SYS ? [0] : [...n7(first), ...n7(count)];
  const bin = await readBlock(io, rd, args, area.bin * count, { timeout: 5000, ...opts });
  return Array.from({ length: count }, (_, i) => fromBinary(area, bin.subarray(i * area.bin, (i + 1) * area.bin)));
}
/** Write items (7-bit data) from `first` with one block command (working memory: WRITE saves a kit or pattern). */
export function writeItems(io, area, first, items, opts = {}) {
  return opts.inQueue ? writeItemsNow(io, area, first, items, opts) : serial(() => writeItemsNow(io, area, first, items, opts));
}
async function writeItemsNow(io, area, first, items, opts) {
  const [, wr] = BLOCK_CMD[area.key];
  const bin = new Uint8Array(area.bin * items.length);
  items.forEach((d, i) => bin.set(toBinary(area, d), i * area.bin));
  const args = area === SYS ? [0] : [...n7(first), ...n7(items.length)];
  return writeBlock(io, wr, args, bin, { timeout: 5000, ...opts });
}
/** WRITE: save kit / pattern n (commands 02 / 01; the unit does not answer). */
export const writeCommand = (area, n, dev = DEV) => command(area === KIT ? CMD.writeKit : CMD.writePattern, n7(n, 2), dev);

// ------------------------------------------------------------------ tones
export const CATEGORY_NAMES = ['IMPORT', 'BD', 'SD', 'TOM', 'RS', 'HC', 'CH/OH', 'CC/RC', 'PERC1', 'PERC2', 'PERC3', 'PERC4', 'PERC5', 'FX/HIT', 'VOICE', 'SYNTH1', 'SYNTH2', 'BASS', 'SCALED', 'CHORD', 'OTHERS'];
export const TONE_TYPES = { 0: 'empty', 1: 'ACB', 2: 'SAMPLE', 3: 'FM', 4: 'FM MODEL', 5: 'ACB MODEL' };
export const USER_FIRST = 624;
/** The user samples' names and categories as the editor read them (Map tone -> { name, category }); null until read. */
export const tones = TR8S.tones;
/** The tone shown as the unit numbers it (1-1024). */
export const toneNumber = (t) => String(t + 1).padStart(4, '0');

/**
 * A tone's name, category and type: presets from the unit's list (roland-tr-8s-map.js), user samples from what the
 * editor read (user: Map tone -> { name, category }), else "User sample".
 */
export function toneInfo(t, user = null) {
  if (t < USER_FIRST) {
    const [name, category, type] = PRESET_TONES[t] ?? ['', 0, 0];
    return { tone: t, name, category, type, user: false };
  }
  const u2 = user?.get?.(t);
  return { tone: t, name: u2?.name ?? '', category: u2?.category ?? 0, type: 2, user: true, known: !!u2 };
}
export const toneLabel = (t, user = null) => {
  const i = toneInfo(t, user);
  return `${toneNumber(t)} ${i.name || (i.user ? (user ? '(empty slot)' : 'User sample') : '(empty)')}`;
};

export { DEV };
