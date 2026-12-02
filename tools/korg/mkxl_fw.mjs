// The Korg microKORG XL OS 1.04 (microKORGXL_SYS_0104.VSB) on the SH-3 core (tools/korg/sh3.mjs): the image, its
// memory map and a caller for single OS functions (the display formatters and parameter tables), plus the
// parameter tables read from the image. Image layout (docs/devices/korg-microkorg-xl.md): the VSB file is a
// 0x100-byte header ("KORG SYSTEM FILE", "microKORG XL", "SYSTEM", version 01 04) and a 640 KB flash image; flash
// 0x0000-0x0FFF is the boot block (runs at A0000000), flash 0x1000 on is the program linked at 0C000000 (SDRAM,
// area 3), with its own "KORG" 01 04 7E header at 0C003000.
//
//   node tools/korg/mkxl_fw.mjs records            the program parameter records (JSON)
//   node tools/korg/mkxl_fw.mjs fmt P V            the display text of record P at value V
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SH3, ShError } from './sh3.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const VSB = path.join(ROOT, 're/microkorg-xl/fw/zip/microKORGXL_SYS_0104.VSB');
export const BASE = 0x0c000000;   // program link address (SDRAM)
export const DATA_END = 0x0c071000; // end of the initialised image (flash 0x72000 on is erased)
export const EDIT_PTR = 0x0c071360; // pointer to the program edit buffer (FUN_0c050c58)
export const GLOBAL_PTR = 0x0c071358; // pointer to the global data (the global getters read through it)
export const LINE = 0x0c0bb7ac;   // the 8-character value line the formatters write
const SET_DOTS = 0x0c04b120;      // sets the dot mask of a display field (r4 = mask)
export const SDRAM = 0x02000000;  // modelled size of area 3
const MAGIC = 0x0bad0000;         // return address of called functions

export function loadImage(file = VSB) {
  const vsb = fs.readFileSync(file);
  if (vsb.toString('latin1', 0, 16) !== 'KORG SYSTEM FILE' || vsb.toString('latin1', 16, 28) !== 'microKORG XL')
    throw new Error('not a microKORG XL system file');
  return { version: `${vsb[0x2a]}.${vsb[0x2b].toString(16).padStart(2, '0')}`, flash: vsb.subarray(0x100) };
}

export class XlMachine {
  constructor(img = loadImage()) {
    this.img = img;
    this.flash = new Uint8Array(0x200000); this.flash.fill(0xff); this.flash.set(img.flash);
    this.ram = new Uint8Array(SDRAM);
    this.ram.set(img.flash.subarray(0x1000, 0x1000 + DATA_END - BASE), 0); // the rest is BSS (zero)
    this.io = new Map();
    this.ioLog = [];
    const self = this;
    const phys = (a) => (a >= 0xe0000000 ? a : a & 0x1fffffff) >>> 0;
    const where = (a) => {
      const p = phys(a);
      if (p >= 0x0c000000 && p < 0x0c000000 + SDRAM) return [self.ram, p - 0x0c000000];
      if (p < 0x00200000) return [self.flash, p];
      return null;
    };
    this.bus = {
      r8(a) { const w = where(a); if (w) return w[0][w[1]]; return self.ioRead(a, 1); },
      r16(a) { const w = where(a); if (w) { const [b, o] = w; return (b[o] << 8) | b[o + 1]; } return self.ioRead(a, 2); },
      r32(a) { const w = where(a); if (w) { const [b, o] = w; return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) | 0; } return self.ioRead(a, 4); },
      w8(a, v) { const w = where(a); if (w && w[0] === self.ram) { w[0][w[1]] = v; return; } self.ioWrite(a, v, 1); },
      w16(a, v) { const w = where(a); if (w && w[0] === self.ram) { const [b, o] = w; b[o] = v >> 8; b[o + 1] = v; return; } self.ioWrite(a, v, 2); },
      w32(a, v) { const w = where(a); if (w && w[0] === self.ram) { const [b, o] = w; b[o] = v >>> 24; b[o + 1] = v >>> 16; b[o + 2] = v >>> 8; b[o + 3] = v; return; } self.ioWrite(a, v, 4); },
    };
    this.cpu = new SH3(this.bus);
    this.heap = BASE + SDRAM - 0x100000; // scratch for called functions
    // functions that return at once in single calls: 0C01C1C0 waits for a flag an interrupt sets (reached from
    // parameter setters that update the sound engine after storing the value); no interrupts run in a call
    this.stubs = new Set([0x0c01c1c0]);
    // the two task message queues (descriptors 0C032C6C / 0C032C80): read / write index and count at 0C0BAED8-E9;
    // setters post engine updates there and wait when a queue is full, so each call starts with them empty
    this.queues = [0x0c0baed8, 0x0c0baef0];
  }
  /** Saves / restores the OS work RAM (0C071000-0C0E0000: BSS, queues, caches), so calls start from one state. */
  save() { this.saved = this.ram.slice(DATA_END - BASE, 0xe0000); }
  restore() { this.ram.set(this.saved, DATA_END - BASE); }

  ioRead(a, size) { const v = this.io.get(a >>> 0) ?? 0; this.ioLog.push(['r', a >>> 0, size, v]); return v; }
  ioWrite(a, v, size) { this.io.set(a >>> 0, v); this.ioLog.push(['w', a >>> 0, size, v]); }

  u8(a) { return this.bus.r8(a); }
  u16(a) { return this.bus.r16(a); }
  s16(a) { return (this.bus.r16(a) << 16) >> 16; }
  u32(a) { return this.bus.r32(a) >>> 0; }
  cstr(a) { let s = ''; for (let c; (c = this.u8(a)) !== 0; a++) s += String.fromCharCode(c); return s; }
  /** A display entry { char *text; u32 dots }: the text with a '.' after each character whose bit is set (bit 7 = first). */
  entry(p) { return dotted(this.cstr(this.u32(p)), this.u32(p + 4)); }

  /** The display text of program record p at display value v (stored value - bias), read from the OS formatter. */
  format(p, v, prog) {
    const r = this.recs ??= records(this);
    const rec = r[p];
    if (prog !== undefined) this.bus.w32(EDIT_PTR, prog);
    for (let k = 0; k < 8; k++) this.bus.w8(LINE + k, 0x20);
    let dots = 0;
    const cpu = this.cpu;
    this.hook = (pc) => { if (pc === SET_DOTS) dots = cpu.r[4] & 0xff; };
    const [id, sub] = idOf(p);
    try { this.call(rec.fmt, [0, id, sub, v], [0]); } finally { this.hook = null; }
    let s = ''; for (let k = 0; k < 8; k++) s += String.fromCharCode(this.u8(LINE + k));
    return dotted(s, dots).trimEnd();
  }

  /** The display text of global record g at display value v: the value is stored into a test global (pointer at
   *  GLOBAL_PTR) through the record's byte / bit field, since the global formatters read the global itself. */
  formatGlobal(g, v) {
    const rec = (this.grecs ??= records(this, true))[g];
    const gb = this.gbuf ??= (() => { const a = this.heap + 0x20000; for (let k = 0; k < 256; k++) this.bus.w8(a + k, 0); return a; })();
    this.bus.w32(GLOBAL_PTR, gb);
    const stored = (v + rec.bias) & 0xff;
    if (rec.mask) this.bus.w8(gb + rec.off, (this.u8(gb + rec.off) & ~rec.mask) | ((stored << rec.shift) & rec.mask));
    else this.bus.w8(gb + rec.off, stored);
    for (let k = 0; k < 8; k++) this.bus.w8(LINE + k, 0x20);
    let dots = 0;
    const cpu = this.cpu;
    this.hook = (pc) => { if (pc === SET_DOTS) dots = cpu.r[4] & 0xff; };
    const midiSrc = g >= 12 && g <= 14; // MIDI1-3.SRC read the global themselves (r5 = index in the MIDI group); the others take r6
    try { this.call(rec.fmt, [0, midiSrc ? g - 8 : 0, v, 0], [0]); } finally { this.hook = null; } // r7 = 0 (non-zero blanks the field)
    let s = ''; for (let k = 0; k < 8; k++) s += String.fromCharCode(this.u8(LINE + k));
    return dotted(s, dots).trimEnd();
  }

  /** Calls the OS function at addr with r4-r7 and stack arguments; returns r0. */
  call(addr, regs = [], stack = [], limit = 2000000) {
    const cpu = this.cpu;
    let sp = BASE + SDRAM - 0x200;
    for (let i = stack.length - 1; i >= 0; i--) { sp -= 4; this.bus.w32(sp, stack[i]); }
    cpu.r[15] = sp;
    for (let i = 0; i < 4; i++) cpu.r[4 + i] = regs[i] ?? 0;
    for (let a = this.queues[0]; a < this.queues[1]; a++) this.bus.w8(a, 0);
    cpu.pr = MAGIC; cpu.pc = addr >>> 0;
    let n = 0;
    while (cpu.pc !== MAGIC) {
      if (this.hook) this.hook(cpu.pc >>> 0);
      if (this.stubs.has(cpu.pc >>> 0)) { cpu.pc = cpu.pr >>> 0; continue; }
      cpu.step();
      if (++n > limit) throw new ShError('call did not return', cpu);
    }
    return cpu.r[0];
  }
}

export function dotted(text, dots) {
  let s = '';
  for (let i = 0; i < text.length; i++) { s += text[i]; if (dots & (0x80 >> i)) s += '.'; }
  return s;
}

// ---- program parameter records (the 41 ID:SubID map, dump place, range, formatter) ----
export const REC = 0x0c06daa0;   // 16-byte records: type, 0, 0, 0, name entry, width, shift, mask, 0, dump offset (u16), 0, 0
export const VT = 0x0c069938;    // per record: 6 functions (step, get, set, format, ...), 24 bytes each
export const RANGE = 0x0c070548; // per type: min, max (s16), bias << 8
export const NREC = 430;
/** 41 parameter ID -> first record (sub ID 0). Timbre IDs carry the timbre in the high nibble (11h / 12h / 19h for
 *  timbre 1, 21h / 22h / 29h for timbre 2: FUN_0c04d9de); the records hold timbre relative offsets (+16 / +112). */
export const ID_BASE = { 0x00: 0, 0x11: 31, 0x12: 198, 0x19: 221, 0x40: 225, 0x41: 238, 0x42: 270, 0x43: 291, 0x50: 307, 0x60: 403, 0x61: 406 };
/** Record p -> [41 ID, sub ID] (timbre 1 for the timbre records). */
export function idOf(p) {
  let best = null;
  for (const [id, b] of Object.entries(ID_BASE)) if (b <= p && (!best || b > best[1])) best = [+id, b];
  return [best[0], p - best[1]];
}

export const GREC = 0x0c06c410;  // the 96 global records (groups at 0C06CA10: 0, 8 MIDI, 18 knob CC map, 84 user scale)
export const GVT = 0x0c06cfe8;   // their vtables (the getter slot changes with each group)
export const NGREC = 96;
export function records(mx, global = false) {
  const out = [];
  const [base, vtb, n] = global ? [GREC, GVT, NGREC] : [REC, VT, NREC];
  for (let i = 0; i < n; i++) {
    const r = base + 16 * i;
    const type = mx.u8(r), nameP = mx.u32(r + 4);
    const width = mx.u8(r + 8), shift = mx.u8(r + 9), mask = mx.u8(r + 10), off = mx.u16(r + 12);
    const min = mx.s16(RANGE + 6 * type), max = mx.s16(RANGE + 6 * type + 2), bias = mx.u16(RANGE + 6 * type + 4) >> 8;
    const vt = vtb + 24 * i;
    out.push({ i, type, name: nameP === 0x0c063134 ? null : mx.entry(nameP), off, width, shift, mask, min, max, bias,
      fmt: mx.u32(vt + 12), step: mx.u32(vt), get: mx.u32(vt + 4), set: mx.u32(vt + 8) });
  }
  return out;
}

/** The 18 effect types: name, parameters (name, default, range class with its min / max / bias). */
export const FX_DESC = 0x0c062c58;
export function fxTypes(mx) {
  const out = [];
  for (let t = 0; t < 18; t++) {
    const d = mx.u32(FX_DESC + 4 * t);
    const n = mx.u8(d + 0xe), list = mx.u32(d + 0x24);
    const params = [];
    for (let k = 0; k < n; k++) {
      const q = list + 16 * k, cls = mx.u8(q + 9);
      params.push({ k, name: mx.entry(q), def: mx.u8(q + 8), cls, flags: mx.u8(q + 10),
        min: mx.s16(RANGE + 6 * cls), max: mx.s16(RANGE + 6 * cls + 2), bias: mx.u16(RANGE + 6 * cls + 4) >> 8 });
    }
    out.push({ t, name: mx.entry(d), params });
  }
  return out;
}

export const FX1 = 286, FX_SIZE = 24, FX_PARAM_REC = [323, 371]; // FX data in the program; records of FX1 / FX2 param 1

/**
 * The OSC1 control classes: the category table 0C054A64 (wave x 4 + OSC MOD -> 0-7: SAW...SINE take the OSC MOD as
 * the class, FORMANT 4, NOISE 5, PCM/DWGS 6, AUDIO IN 7; OSC MOD is 0 for waves 4-7) and what the setters and getter
 * do in each: Control 1 is bipolar (range type 16, stored + 64) with AUDIO IN and has no effect with PCM/DWGS ("---");
 * Control 2 is bipolar with FORMANT and NOISE, 0-31 stored x 4 with VPM, kept 0 with AUDIO IN, and not used with
 * PCM/DWGS (the wave select is byte 19). [min, max, bias, factor] or null.
 */
export function osc1Classes(mx) {
  const bip = [mx.s16(RANGE + 6 * 16), mx.s16(RANGE + 6 * 16 + 2), 64, 1];
  const out = [];
  for (let wave = 0; wave < 8; wave++) {
    for (let mod = 0; mod < (wave < 4 ? 4 : 1); mod++) {
      out.push({
        key: wave * 4 + mod, wave, mod, cat: mx.u8(0x0c054a64 + wave * 4 + mod),
        c1: wave === 6 ? null : wave === 7 ? bip : [0, 127, 0, 1],
        c2: wave === 6 || wave === 7 ? null : wave === 4 || wave === 5 ? bip : mod === 3 ? [0, 31, 0, 4] : [0, 127, 0, 1],
      });
    }
  }
  return out;
}

/** Every program value text from the OS formatters: { records: {p: [texts]}, fx: {t: [[texts of param k]]} }. */
export function sweep(mx) {
  const recs = records(mx);
  const prog = mx.heap + 0x10000;
  for (let k = 0; k < 512; k++) mx.bus.w8(prog + k, 0);
  const out = { records: {}, fx: {}, knob: {} };
  for (const r of recs) {
    if (r.fmt === 0x0c04e098 || r.fmt === 0x0c04c30c) continue; // no display text
    if ((r.i >= 323 && r.i < 343) || (r.i >= 371 && r.i < 391) || [309, 310, 357, 358].includes(r.i)) continue;
    const t = [];
    for (let v = r.min; v <= r.max; v++) t.push(mx.format(r.i, v, prog));
    out.records[r.i] = t;
  }
  // OSC1 Control 1 / 2 (records 56 / 57): their range, storing and text follow the wave and OSC MOD of the timbre
  // (setters 0C04DCE2 / 0C04DD56, getter 0C04DA0E, formatters 0C04C758 / 0C04C830); swept for every class
  out.osc1 = {};
  for (const c of osc1Classes(mx)) {
    mx.bus.w8(prog + 16 + 16, c.wave | (c.mod << 4));
    const t = (r) => (r ? Array.from({ length: r[1] - r[0] + 1 }, (_, k) => mx.format(r.rec, r[0] + k, prog)) : null);
    out.osc1[c.key] = { c1: c.c1 && t(Object.assign([...c.c1], { rec: 56 })), c2: c.c2 && t(Object.assign([...c.c2], { rec: 57 })) };
  }
  mx.bus.w8(prog + 16 + 16, 0);
  for (const fx of fxTypes(mx)) {
    for (const [slot, rec0] of FX_PARAM_REC.entries()) {
      mx.bus.w8(prog + FX1 + slot * FX_SIZE, fx.t);
      const ps = fx.params.map((q) => { const t = []; for (let v = q.min; v <= q.max; v++) t.push(mx.format(rec0 + q.k, v, prog)); return t; });
      if (slot === 0) out.fx[fx.t] = ps;
      else if (JSON.stringify(ps) !== JSON.stringify(out.fx[fx.t])) out.fx[fx.t + '/fx2'] = ps;
    }
  }
  out.global = {};
  for (const r of records(mx, true)) {
    if (r.fmt === 0x0c04e098 || r.fmt === 0x0c04c30c) continue;
    const t = [];
    for (let v = r.min; v <= r.max; v++) {
      try { t.push(mx.formatGlobal(r.i, v)); } catch (e) { t.push('ERR'); if (!out.errors) out.errors = []; out.errors.push(`global ${r.i} ${v}: ${e.message}`); }
    }
    out.global[r.i] = t;
  }
  return out;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const mx = new XlMachine();
  const [cmd, ...a] = process.argv.slice(2);
  if (cmd === 'records') console.log(JSON.stringify(records(mx), null, 1));
  if (cmd === 'sweep') { const o = sweep(mx); fs.writeFileSync(a[0], JSON.stringify(o)); console.log(Object.keys(o.records).length, 'records,', Object.keys(o.fx).length, 'effect types'); }
  if (cmd === 'fx') console.log(JSON.stringify(fxTypes(mx), null, 1));
  if (cmd === 'fmt') console.log(JSON.stringify(mx.format(+a[0], +a[1], mx.heap)));
}
