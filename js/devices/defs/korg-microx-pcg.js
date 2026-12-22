// Korg PCG files (TRITON family, TRITON Le/TR, KARMA) imported into and exported from microX / X50 data, the way
// Korg's microX / X50 Editor v1.0.5 does it (FUN_10080b10 export, FUN_10081710 import, FUN_10081920 detection).
//
// PCG: "KORG", product ('P' TRITON family, ']' KARMA, 'c' TRITON Le/TR), 0, 0, 1 for 'P' else 0, then bytes 8..11 =
// 1 (LE) for a TRITON Extreme export, 0 (4), "PCG1", BE size of the rest. Then top-level chunks (ID, BE size):
// PRG1 / CMB1 / DKT1 / ARP1 hold sub-chunks PBK1 / CBK1 / DBK1 / ABK1 (ID, BE size = count x item size + 12, BE
// count, BE item size, BE bank id, the items); GLB1 holds the global. Detection: 'P' with byte 8 = 1 is a TRITON
// Extreme; else DIV1 and INI1 chunks = Studio, DIV1 only = Rack, INI1 only = refused, neither = TRITON.
// Import: programs (P 0x21C, KARMA 0x324, Le/TR 0x1BC bytes), combis (0x1C0 / 0x3E4 / 0x160), drum kits (0x1010),
// arpeggio patterns (0x140, not from a KARMA) and the global (0x358 / 0x360) are copied into the microX / X50 layout
// and fixed up (multisample and drum sample numbers through Korg's tables, buses, IFX routing, arpeggio pattern
// numbers, timbre banks, drum kit numbers). An item of the wrong size makes Korg's import fail: readPcg returns null.
// Export: header, PRG1 (banks A..D on the X50, A..E on the microX, A..D for a TRITON Le/TR), CMB1 (A..C), ARP1 (not
// for a KARMA), DKT1, GLB1, with the reverse conversions. Tables: korg-microx-pcg-tables.js (lazy, generated from
// the DLL by re/korg/microx/tools/gen_microx_pcg_tables.py). Notes: re/korg/microx/work/dll/pcg.md.
// Two Korg bugs are fixed unless `korgBugs: true` asks for Korg's exact output:
//   - import: a combi whose 0x7A value is out of range clears 0x7B instead of 0x7A;
//   - export: every combi timbre that keeps its bank gets program number 0.
// tests/korg-microx-files.test.js.

import { ITEM_SIZES, ITEM_COUNTS, MODEL_PROGRAMS, blankItem, itemName } from './korg-microx-files.js';

export const PCG_KINDS = { 2: 'TRITON', 3: 'TRITON Rack', 4: 'TRITON Studio', 5: 'TRITON Extreme', 6: 'TRITON Le/TR', 7: 'KARMA' };
const KIND_ALIASES = { 'TRITON Le': 6, TR: 6, 'TRITON LE/TR': 6 };
const P = 0x50; // 'P' TRITON family
const K = 0x5d; // ']' KARMA
const C = 0x63; // 'c' TRITON Le/TR
const PRODUCT_OF_KIND = { 2: P, 3: P, 4: P, 5: P, 6: C, 7: K };
const SRC_SIZE = {
  program: { [P]: 0x21c, [K]: 0x324, [C]: 0x1bc },
  combination: { [P]: 0x1c0, [K]: 0x3e4, [C]: 0x160 },
  global: { [P]: 0x358, [K]: 0x360, [C]: 0x358 },
};
const KIT = 0x1010;
const ARP = 0x140;

const ascii = (b, o, n) => String.fromCharCode(...b.subarray(o, o + n));
const be32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const putBe32 = (b, o, v) => { b[o] = (v >>> 24) & 255; b[o + 1] = (v >>> 16) & 255; b[o + 2] = (v >>> 8) & 255; b[o + 3] = v & 255; };
const putId = (b, o, s) => { for (let i = 0; i < 4; i++) b[o + i] = s.charCodeAt(i); };
const i32 = (v) => v | 0;
const asBytes = (b) => (b instanceof Uint8Array ? b : b instanceof ArrayBuffer ? new Uint8Array(b) : new Uint8Array(b || []));

/** Korg's bit field (FUN_10081ca0): `width` bits, least significant bit at bit `bit` of byte `off`, big-endian into lower offsets. */
function rd(d, off, bit, width, signed = false) {
  const n = Math.min(4, Math.ceil((bit + width) / 8));
  let v = 0;
  for (let i = 0; i < n; i++) v += d[off - i] * 2 ** (8 * i);
  v = Math.floor(v / 2 ** bit) % 2 ** width;
  if (signed && width > 1 && v >= 2 ** (width - 1)) v -= 2 ** width;
  return v;
}
/** FUN_10081d00: write a bit field. */
function wr(d, off, bit, width, value) {
  const n = Math.min(4, Math.ceil((bit + width) / 8));
  let v = 0;
  for (let i = 0; i < n; i++) v += d[off - i] * 2 ** (8 * i);
  const mask = 2 ** width;
  const cur = Math.floor(v / 2 ** bit) % mask;
  const val = ((value % mask) + mask) % mask;
  v += (val - cur) * 2 ** bit;
  for (let i = 0; i < n; i++) d[off - i] = Math.floor(v / 2 ** (8 * i)) & 255;
}

/** The PCG kind name for a kind number, name or alias; null when unknown. */
function kindNum(target) {
  if (typeof target === 'number') return PCG_KINDS[target] ? target : null;
  const hit = Object.entries(PCG_KINDS).find(([, v]) => v === target);
  if (hit) return Number(hit[0]);
  return KIND_ALIASES[target] ?? null;
}

// ---------------------------------------------------------------- tables (lazy)

let tablesP = null;
const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
function remapTable(t, banks) {
  const dst = b64(t.dst);
  const map = new Map();
  let i = 0;
  for (const [sb, first, count] of t.runs) {
    for (let j = 0; j < count; j++, i++) {
      const code = dst[2 * i] | (dst[2 * i + 1] << 8);
      map.set(sb * 65536 + first + j, [banks[code >> 10], code & 0x3ff]);
    }
  }
  return map;
}
async function tables() {
  if (!tablesP) {
    tablesP = import('./korg-microx-pcg-tables.js').then((T) => {
      const R = {};
      for (const [group, byKey] of Object.entries(T.REMAP)) {
        R[group] = {};
        for (const [k1, byK2] of Object.entries(byKey)) {
          R[group][k1] = {};
          for (const [k2, t] of Object.entries(byK2)) R[group][k1][k2] = remapTable(t, T.BANKS);
        }
      }
      return { ...T, R, karmaProgram: b64(T.KARMA_PROGRAM_TEMPLATE), karmaCombi: b64(T.KARMA_COMBI_TEMPLATE) };
    });
  }
  return tablesP;
}

// ---------------------------------------------------------------- detection

/** The PCG kind of a file as Korg's editor detects it, or null. */
export function identifyPcg(bytes) {
  const b = asBytes(bytes);
  if (b.length < 0x18 || ascii(b, 0, 4) !== 'KORG' || ascii(b, 0x10, 4) !== 'PCG1') return null;
  const prod = b[4];
  if (prod !== P && prod !== K && prod !== C) return null;
  if (b[5] !== 0 || b[6] !== 0 || (b[7] !== 0) !== (prod === P)) return null;
  if (prod === P && b[8] === 1) return PCG_KINDS[5];
  let rem = i32(be32(b, 0x14));
  let p = 0x18;
  let div = false;
  let ini = false;
  for (;;) {
    if (p + 8 > b.length) return null;
    const id = ascii(b, p, 4);
    const size = be32(b, p + 4);
    if (id === 'INI1') ini = true;
    else if (id === 'DIV1') div = true;
    rem = i32(rem - 8 - size);
    if (rem < 1) break;
    p += 8 + size;
  }
  if (prod === K) return PCG_KINDS[7];
  if (prod === C) return PCG_KINDS[6];
  if (div) return PCG_KINDS[ini ? 4 : 3];
  return ini ? null : PCG_KINDS[2];
}

// ---------------------------------------------------------------- import conversions

const OSC = [[0x88, 0x87], [0x8c, 0x8b], [0x122, 0x121], [0x126, 0x125]]; // program: [bank byte, 12-bit number] OSC1 hi/lo, OSC2 hi/lo

/** FUN_10083360 / FUN_1007f800: an import remap of (bank, number); the bank always ends up 0. */
function importRemap(d, map, bOff, nOff, nWidth) {
  const b = rd(d, bOff, 0, 8);
  const n = rd(d, nOff, 0, nWidth);
  let db = b;
  let dn = n;
  const hit = map.get(b * 65536 + n);
  if (hit) [db, dn] = hit;
  if (db !== 0) dn = 0;
  if (b !== 0) wr(d, bOff, 0, 8, 0);
  if (n !== dn) wr(d, nOff, 0, nWidth, dn);
}

/** FUN_10083780 / FUN_1007fa30: an export remap; numbers not in the table stay as they are. */
function exportRemap(d, map, bOff, nOff, nWidth) {
  const b = rd(d, bOff, 0, 8);
  const n = rd(d, nOff, 0, nWidth);
  const hit = map.get(b * 65536 + n);
  if (!hit) return;
  if (b !== hit[0]) wr(d, bOff, 0, 8, hit[0]);
  if (n !== hit[1]) wr(d, nOff, 0, nWidth, hit[1]);
}

const mapped = (map, v, fallback) => (v >= 0 && v < map.length ? map[v] : fallback);

/** Clear an arpeggio pattern number (9 bits: bit 5 of hiOff, loOff) past the limit, and its on/off bit. */
function arpCheck(d, hiOff, loOff, swOff, swBit, tooBig) {
  const v = (rd(d, hiOff, 5, 1) << 8) | rd(d, loOff, 0, 8);
  const nv = tooBig(v) ? 0 : v;
  if (nv !== v && rd(d, swOff, swBit, 1) === 1) wr(d, swOff, swBit, 1, 0);
  if (nv !== v) {
    wr(d, loOff, 0, 8, nv & 255);
    wr(d, hiOff, 5, 1, (nv >> 8) & 1);
  }
}

/** FUN_100834a0: fix-ups after copying a PCG program into the microX layout. */
function fixProgramImport(d, prod, model, T) {
  for (const off of [0x72, 0x73]) if (rd(d, off, 0, 6) > 5) wr(d, off, 0, 6, 0);
  arpCheck(d, 0x63, 0x62, 0x61, 0, (v) => v - 5 > 0xfa);
  const bus = rd(d, 0x6d, 0, 7);
  const nbus = bus > 12 ? 12 : T.MAPS.programBus[bus];
  if (nbus !== bus) wr(d, 0x6d, 0, 7, nbus);
  const ifx = rd(d, 0x25, 0, 8);
  const nifx = ifx > 7 ? 7 : T.MAPS.ifxRouting[ifx];
  if (nifx !== ifx) wr(d, 0x25, 0, 8, nifx);
  const map = T.R.programImport[prod === C ? 'c' : 'P'][model];
  if (rd(d, 0x6c, 0, 2) !== 2) {
    importRemap(d, map, OSC[0][0], OSC[0][1], 12);
    importRemap(d, map, OSC[1][0], OSC[1][1], 12);
  } else {
    const kit = rd(d, 0x87, 0, 12);
    let nk;
    if (prod === C) nk = kit >= 0x18 && kit <= 0x20 ? kit + 0x10 : kit > 0x27 ? 0 : kit;
    else nk = kit >= 0x40 && kit <= 0x48 ? kit - 0x18 : kit > 0x27 ? 0 : kit;
    if (nk !== kit) wr(d, 0x87, 0, 12, nk);
  }
  importRemap(d, map, OSC[2][0], OSC[2][1], 12);
  importRemap(d, map, OSC[3][0], OSC[3][1], 12);
  if (rd(d, 0x3b, 0, 16) > 0x17f) wr(d, 0x3b, 0, 16, 0);
}

/** A PCG program (TRITON family, KARMA or TRITON Le/TR) in the microX / X50 layout (FUN_10083a50 / 10083ae0 / 10083bf0). */
function importProgram(src, prod, model, T) {
  let d;
  if (prod === C) d = Uint8Array.from(src);
  else {
    d = blankItem('program');
    d.set(src.subarray(0, 0x28), 0);
    if (prod === P) d.set(src.subarray(0x88, 0x88 + 0x192), 0x28);
    else {
      d.set(src.subarray(0x88, 0x88 + 0x38), 0x28);
      d.set(src.subarray(0x1d4, 0x1d4 + 0x14e), 0x6c);
      d.set(T.TEMPO_DEFAULT, 0x60);
      d.set(T.ARP_DEFAULT, 0x62);
      d[0x5e] = 0;
      d[0x5f] = 0;
      wr(d, 0x4f, 0, 8, 0);
      wr(d, 0x52, 4, 4, 0);
      wr(d, 0x60, 0, 8, rd(src, 0xc0, 0, 8));
    }
  }
  fixProgramImport(d, prod, model, T);
  return d;
}

/** FUN_10082e90: a new microX combi before the copy. */
function combiDefaults(T) {
  const d = new Uint8Array(ITEM_SIZES.combination);
  d.set(T.TEMPO_DEFAULT, 0x60);
  d.set(T.ARP_DEFAULT, 0x62);
  d.set(T.ARP_DEFAULT, 0x6c);
  for (let t = 0; t < 8; t++) for (let s = 0; s < 6; s++) d[0x160 + t * 24 + s * 4] = T.MAPS.toneAdjust[s];
  return d;
}

/** FUN_10082960: fix-ups after copying a PCG combi into the microX layout. */
function fixCombiImport(d, prod, model, T, korgBugs) {
  if (rd(d, 0x7a, 0, 6) > 5) wr(d, korgBugs ? 0x7b : 0x7a, 0, 6, 0);
  if (rd(d, 0x7b, 0, 6) > 5) wr(d, 0x7b, 0, 6, 0);
  arpCheck(d, 0x63, 0x62, 0x61, 1, (v) => v - 5 > 0xfa);
  arpCheck(d, 0x6d, 0x6c, 0x61, 2, (v) => v - 5 > 0xfa);
  const ifx = rd(d, 0x25, 0, 8);
  const nifx = ifx > 7 ? 7 : T.MAPS.ifxRouting[ifx];
  if (nifx !== ifx) wr(d, 0x25, 0, 8, nifx);
  for (let k = 0; k < 8; k++) {
    const t = 0x80 + 0x1c * k;
    d[t + 0x1b] = 0;
    const bus = d[t + 0x10];
    const nbus = mapped(T.MAPS.timbreBus, bus, 13);
    if (nbus !== bus) d[t + 0x10] = nbus;
    for (let bit = 0; bit <= 12; bit += 3) {
      const v = rd(d, t + 0x0f, bit, 3);
      const nv = mapped(T.MAPS.timbreSub, v, 5);
      if (nv !== v) wr(d, t + 0x0f, bit, 3, nv);
    }
    const bank = d[t + 1];
    const prog = d[t];
    let nb = bank;
    let np = prog;
    if (prod === C) {
      if (bank > 5) [nb, np] = [0, 0];
      else nb = T.MAPS.timbreBankTR[bank];
    } else if (bank === 5 || bank > 16) [nb, np] = [0, 0];
    else if (bank >= 6 && bank <= 15) nb = 5;
    else if (bank === 16) nb = 6;
    else if (model === 'X50' && bank === 4) [nb, np] = [0, 0];
    d[t + 1] = nb;
    d[t] = np;
  }
  wr(d, 0x4f, 0, 8, 0);
  wr(d, 0x52, 4, 4, 0);
}

/** A PCG combination in the microX / X50 layout (FUN_10082f20 / 10082f90 / 100830a0). */
function importCombi(src, prod, model, T, korgBugs) {
  const d = combiDefaults(T);
  if (prod === C) d.set(src.subarray(0, 0x160), 0);
  else {
    d.set(src.subarray(0, 0x28), 0);
    if (prod === P) d.set(src.subarray(0x88, 0x88 + 0x138), 0x28);
    else {
      d.set(src.subarray(0x88, 0x88 + 0x38), 0x28);
      d.set(src.subarray(0x2fa, 0x2fa + 0xea), 0x76);
      d.set(T.TEMPO_DEFAULT, 0x60);
      d.set(T.ARP_DEFAULT, 0x62);
      d.set(T.ARP_DEFAULT, 0x6c);
      d[0x5e] = 0;
      d[0x5f] = 0;
      wr(d, 0x4f, 0, 8, 0);
      wr(d, 0x52, 4, 4, 0);
      wr(d, 0x60, 0, 8, rd(src, 0xc0, 0, 8));
    }
  }
  fixCombiImport(d, prod, model, T, korgBugs);
  return d;
}

/** FUN_1007f960: a PCG drum kit for the microX / X50 (bus and sample numbers). */
function importKit(src, prod, model, T) {
  const d = Uint8Array.from(src);
  const map = T.R.drumImport[prod === C ? 'c' : 'P'][model];
  for (let k = 0; k < 128; k++) {
    const key = 0x10 + 0x20 * k;
    const bus = d[key + 0x19];
    const nbus = bus > 12 ? 12 : T.MAPS.programBus[bus];
    if (nbus !== bus) d[key + 0x19] = nbus;
    importRemap(d, map, key, key + 3, 16);
    importRemap(d, map, key + 0x0c, key + 0x0f, 16);
  }
  return d;
}

/** FUN_10083130 and the editor's global setter: a PCG global for the microX / X50. */
function importGlobal(src, T) {
  const d = new Uint8Array(ITEM_SIZES.global);
  d.set(src.subarray(0, 0x348), 0);
  if (d[5] > 10) d[5] = 0;
  if (d[6] > 11) d[6] = 0;
  d.set(T.GLOBAL_TAIL, 0x348);
  return d;
}

// ---------------------------------------------------------------- import

class PcgError extends Error {}
const fail = (why) => { throw new PcgError(why); };

/**
 * Import a PCG file the way Korg's microX / X50 editor does. Returns { kind, model, items, dropped } or null when
 * Korg's import would refuse the file or stop with an error (Korg keeps what it imported before the error; this
 * returns nothing). items: { object, data (microX / X50 layout), bank, index, name, sourceBank, sourceIndex } in
 * editor order (programs, combinations, drum kits, arpeggio patterns, global); a later bank landing on the same
 * place replaces the earlier one, as in the editor. dropped: { object, sourceBank, from, count, reason } for items
 * the import skips, and { chunk, reason } for chunks it ignores.
 */
export async function readPcg(bytes, { model = 'microX', korgBugs = false } = {}) {
  if (model !== 'microX' && model !== 'X50') throw new Error(`unknown model ${model}`);
  const b = asBytes(bytes);
  const kind = identifyPcg(b);
  if (!kind) return null;
  const T = await tables();
  const prod = b[4];
  const limits = { program: MODEL_PROGRAMS[model], combination: ITEM_COUNTS.combination, drumkit: ITEM_COUNTS.drumkit, arppattern: ITEM_COUNTS.arppattern };
  const slots = { program: [], combination: [], drumkit: [], arppattern: [] };
  let global = null;
  const dropped = [];
  const drop = (object, sourceBank, from, count, reason) => { if (count > 0) dropped.push({ object, sourceBank, from, count, reason }); };

  const bankItems = (object, count, isize, bank, off, start) => {
    if (start === null) return drop(object, bank, 0, count, 'bank not imported');
    for (let i = 0; i < count; i++) {
      const pos = start + i;
      if (pos < 0 || pos >= limits[object]) return drop(object, bank, i, count - i, 'past the last ' + object);
      const want = object === 'drumkit' ? KIT : object === 'arppattern' ? ARP : SRC_SIZE[object][prod];
      if (isize !== want) fail(`${object} size ${isize}`);
      const src = b.subarray(off + i * isize, off + (i + 1) * isize);
      let data;
      if (object === 'program') data = importProgram(src, prod, model, T);
      else if (object === 'combination') data = importCombi(src, prod, model, T, korgBugs);
      else if (object === 'drumkit') data = importKit(src, prod, model, T);
      else data = Uint8Array.from(src);
      slots[object][pos] = { data, sourceBank: bank, sourceIndex: i };
    }
  };
  const progStart = (bank) => (bank <= 4 ? bank * 128 : i32(bank) >= 0x20000 ? (bank - 0x1fffb) * 128 : null);
  const kitStart = (bank) => (bank <= 3 ? bank * 16 : bank >= 0x20000 && bank <= 0x20007 ? (bank - 0x1ffff) * 16 : null);
  const arpStart = (bank) => (bank <= 2 ? T.ARP_IMPORT_START[bank] : bank >= 0x20000 && bank <= 0x20007 ? (bank - 0x20000) * 16 + 200 : null);
  const SUB = { PRG1: ['PBK1', 'program'], CMB1: ['CBK1', 'combination'], DKT1: ['DBK1', 'drumkit'], ARP1: ['ABK1', 'arppattern'] };

  const container = (id, at, size) => {
    let rem = size;
    let q = at;
    for (;;) {
      if (rem < 8) fail('short chunk');
      const sid = ascii(b, q, 4);
      const ssize = be32(b, q + 4);
      const r6 = rem - 8;
      if (r6 < ssize || r6 < 0x0c) fail('bad sub-chunk size');
      const count = be32(b, q + 8);
      const isize = be32(b, q + 0x0c);
      const bank = be32(b, q + 0x10);
      if (rem - 0x14 < count * isize) fail('bad item count');
      const [want, object] = SUB[id];
      if (sid !== want) dropped.push({ chunk: `${id}/${sid}`, reason: 'not imported' });
      else if (object === 'program' || object === 'combination') bankItems(object, count, isize, bank, q + 0x14, progStart(bank));
      else if (object === 'drumkit') bankItems(object, count, isize, bank, q + 0x14, kitStart(bank));
      else if (prod === K) drop(object, bank, 0, count, 'not imported from a KARMA');
      else bankItems(object, count, isize, bank, q + 0x14, arpStart(bank));
      rem = r6 - ssize;
      if (rem < 1) return;
      q += 8 + ssize;
    }
  };

  try {
    const total = be32(b, 0x14);
    if (b.length - 0x18 < total || total > 0x7fffffff) fail('size');
    let rem = total;
    let p = 0x18;
    for (;;) {
      if (rem < 8) fail('short file');
      const id = ascii(b, p, 4);
      const size = be32(b, p + 4);
      if (rem - 8 < size || size > 0x7fffffff) fail('bad chunk size');
      if (SUB[id]) container(id, p + 8, size);
      else if (id === 'GLB1') {
        if (size !== SRC_SIZE.global[prod]) fail('global size');
        global = importGlobal(b.subarray(p + 8, p + 8 + size), T);
      } else dropped.push({ chunk: id, reason: 'not imported' });
      rem = rem - 8 - size;
      if (rem < 1) break;
      p += 8 + size;
    }
  } catch (e) {
    if (e instanceof PcgError) return null;
    throw e;
  }

  const items = [];
  for (const object of ['program', 'combination', 'drumkit', 'arppattern']) {
    slots[object].forEach((s, pos) => {
      if (!s) return;
      const banked = object === 'program' || object === 'combination';
      items.push({ object, data: s.data, bank: banked ? pos >> 7 : 0, index: banked ? pos & 127 : pos,
        name: itemName(s.data), sourceBank: s.sourceBank, sourceIndex: s.sourceIndex });
    });
  }
  if (global) items.push({ object: 'global', data: global, bank: 0, index: 0, name: null, sourceBank: null, sourceIndex: 0 });
  return { kind, model, items, dropped };
}

// ---------------------------------------------------------------- export conversions

/** FUN_10083950: drum kit number or multisample numbers of a microX / X50 program before export (in place). */
function preExportProgram(d, kind, model, T) {
  const map = T.R.programExport[model][kind === 6 ? 'tr' : 'triton'];
  if (rd(d, 0x6c, 0, 2) === 2) {
    const kit = rd(d, 0x87, 0, 12);
    let nk = kit;
    if (kit >= 0x28 && kit <= 0x30) nk = kind === 6 ? kit - 0x10 : kit + 0x18;
    else if (kind === 6 && kit > 0x17) nk = 0;
    if (nk !== kit) wr(d, 0x87, 0, 12, nk);
  } else {
    exportRemap(d, map, OSC[0][0], OSC[0][1], 12);
    exportRemap(d, map, OSC[1][0], OSC[1][1], 12);
  }
  exportRemap(d, map, OSC[2][0], OSC[2][1], 12);
  exportRemap(d, map, OSC[3][0], OSC[3][1], 12);
}

const ARP_LIMIT = { 2: 0xe8, 3: 0x143, 4: 0x1fb, 5: 0x1fb };

/** A microX / X50 program in the target's layout (FUN_10084470 / 10082340 / 10084960). */
function exportProgram(src, kind, model, T) {
  const d = Uint8Array.from(src);
  preExportProgram(d, kind, model, T);
  if (kind === 6) {
    arpCheck(d, 0x63, 0x62, 0x61, 0, (v) => v - 5 > 0xd6);
    wr(d, 0x4f, 0, 8, 0);
    wr(d, 0x52, 4, 4, 0);
    return d;
  }
  if (kind === 7) {
    const o = new Uint8Array(0x324);
    o.fill(0x20, 0, 16);
    o.set(T.karmaProgram, 0xc0);
    o.set(d.subarray(0, 0x28), 0);
    o.set(d.subarray(0x28, 0x60), 0x88);
    o.set(d.subarray(0x6c, 0x1ba), 0x1d4);
    wr(o, 0xc0, 0, 8, rd(d, 0x60, 0, 8));
    wr(o, 0xaf, 0, 8, 0);
    wr(o, 0xb2, 4, 4, 0);
    return o;
  }
  const o = new Uint8Array(0x21c);
  o.fill(0x20, 0, 16);
  o.set(d.subarray(0, 0x28), 0);
  o.set(d.subarray(0x28, 0x1ba), 0x88);
  arpCheck(o, 0xc3, 0xc2, 0xc1, 0, (v) => v - 5 >= ARP_LIMIT[kind]);
  wr(o, 0xaf, 0, 8, 0);
  wr(o, 0xb2, 4, 4, 0);
  wr(o, 0x22, 0, 1, 0);
  wr(o, 0x22, 1, 1, 1);
  o[0x3a] = 0x7f;
  o[0x3b] = 0;
  o[0x52] = 0x40;
  o[0x53] = 0x7f;
  o[0x6a] = 0x40;
  o[0x6b] = 0;
  o[0x82] = 0x7f;
  o[0x83] = 0x7f;
  const w = rd(o, 0x9b, 0, 16);
  const nw = w === 0x17f ? 0x175 : w > 0x17e ? 0 : w;
  if (nw !== w) wr(o, 0x9b, 0, 16, nw);
  return o;
}

/** Combi timbres on export: banks F (GM) and GM drums renumbered, banks the target lacks cleared (FUN_10083c90 / 10084550 / 10081e40). */
function exportTimbres(o, base, kind, model, korgBugs) {
  for (let k = 0; k < 8; k++) {
    const t = base + 0x1c * k;
    o[t + 0x1b] = 0;
    const bank = o[t + 1];
    const prog = o[t];
    let nb = bank;
    let np = prog;
    if (kind === 6) {
      if (bank === 5) nb = 4;
      else if (bank === 6) nb = 5;
      else if (bank > 3) [nb, np] = [0, 0];
      else if (korgBugs) np = 0;
    } else if (bank === 5) nb = 6;
    else if (bank === 6) nb = 16;
    else if (bank >= (model === 'X50' ? 4 : 5)) [nb, np] = [0, 0];
    else if (korgBugs) np = 0;
    o[t + 1] = nb;
    o[t] = np;
  }
}

/** A microX / X50 combi in the target's layout (FUN_10084020 / 10082130 / 10084700). */
function exportCombi(src, kind, model, T, korgBugs) {
  if (kind === 6) {
    const o = Uint8Array.from(src.subarray(0, 0x160));
    arpCheck(o, 0x63, 0x62, 0x61, 1, (v) => v - 5 > 0xd6);
    arpCheck(o, 0x6d, 0x6c, 0x61, 2, (v) => v - 5 > 0xd6);
    exportTimbres(o, 0x80, kind, model, korgBugs);
    wr(o, 0x4f, 0, 8, 0);
    wr(o, 0x52, 4, 4, 0);
    return o;
  }
  if (kind === 7) {
    const o = new Uint8Array(0x3e4);
    o.fill(0x20, 0, 16);
    o.set(T.karmaCombi, 0xc0);
    o.set(src.subarray(0, 0x28), 0);
    o.set(src.subarray(0x28, 0x60), 0x88);
    o.set(src.subarray(0x76, 0x160), 0x2fa);
    wr(o, 0xc0, 0, 8, rd(src, 0x60, 0, 8));
    exportTimbres(o, 0x304, kind, model, korgBugs);
    wr(o, 0xaf, 0, 8, 0);
    wr(o, 0xb2, 4, 4, 0);
    return o;
  }
  const o = new Uint8Array(0x1c0);
  o.fill(0x20, 0, 16);
  o.set(src.subarray(0, 0x28), 0);
  o.set(src.subarray(0x28, 0x160), 0x88);
  arpCheck(o, 0xc3, 0xc2, 0xc1, 1, (v) => v - 5 >= ARP_LIMIT[kind]);
  arpCheck(o, 0xcd, 0xcc, 0xc1, 2, (v) => v - 5 >= ARP_LIMIT[kind]);
  exportTimbres(o, 0xe0, kind, model, korgBugs);
  wr(o, 0xaf, 0, 8, 0);
  wr(o, 0xb2, 4, 4, 0);
  return o;
}

/** FUN_1007fbb0: drum sample numbers of a microX / X50 kit for the target. */
function exportKit(src, kind, model, T) {
  const d = Uint8Array.from(src);
  const map = T.R.drumExport[model][kind === 6 ? 'tr' : 'triton'];
  for (let k = 0; k < 128; k++) {
    const key = 0x10 + 0x20 * k;
    exportRemap(d, map, key, key + 3, 16);
    exportRemap(d, map, key + 0x0c, key + 0x0f, 16);
  }
  return d;
}

/** FUN_10084110 / 10082170 / 10084850: the global for the target. */
function exportGlobal(src, kind, T) {
  const o = new Uint8Array(kind === 7 ? 0x360 : 0x358);
  o.set(src.subarray(0, 0x348), 0);
  o.set([0, 0, 0xd1, 0x1f, 0, kind === 2 || kind === 3 || kind === 4 || kind === 5 ? 0 : 0x14], 0x348);
  o.set(kind === 7 ? T.KARMA_GLOBAL_TAIL : T.GLOBAL_TAIL, 0x34e);
  return o;
}

// ---------------------------------------------------------------- export

/**
 * Export microX / X50 data as a PCG for `target` (a PCG_KINDS name or number; 'TRITON Le' / 'TR' also work), as
 * Korg's editor does. items: { object, data, bank, index } in the editor's layout (programs and combis by bank and
 * number, the others by index; one 'global'). include: the objects to export; by default every object present in
 * items. Korg always writes whole banks: a missing item is exported from blankItem() (zeros, 16-space name), a
 * missing global from 850 zeros. Arpeggio patterns are never written for a KARMA (as Korg's export).
 */
export async function writePcg(items, { target, model = 'microX', include, korgBugs = false } = {}) {
  if (model !== 'microX' && model !== 'X50') throw new Error(`unknown model ${model}`);
  const kind = kindNum(target);
  if (!kind) throw new Error(`unknown PCG target ${target}`);
  const T = await tables();
  const prod = PRODUCT_OF_KIND[kind];
  const list = (items || []).filter(Boolean);
  const inc = new Set(include || ['program', 'combination', 'arppattern', 'drumkit', 'global'].filter((o) => list.some((it) => it.object === o)));
  if (kind === 7) inc.delete('arppattern');

  const flat = {};
  for (const object of ['program', 'combination', 'drumkit', 'arppattern']) {
    flat[object] = new Array(ITEM_COUNTS[object]).fill(null);
    for (const it of list.filter((x) => x.object === object)) {
      if (!it.data || it.data.length !== ITEM_SIZES[object]) throw new Error(`${object} data must be ${ITEM_SIZES[object]} bytes`);
      const banked = object === 'program' || object === 'combination';
      const pos = banked ? (it.bank ?? 0) * 128 + (it.index ?? 0) : (it.index ?? 0);
      if (pos >= 0 && pos < flat[object].length) flat[object][pos] = it.data;
    }
  }
  const globalItem = list.find((it) => it.object === 'global');
  if (globalItem && globalItem.data.length !== ITEM_SIZES.global) throw new Error('global data must be 850 bytes');
  const item = (object, pos) => flat[object][pos] || blankItem(object);

  const chunks = []; // [id, Uint8Array body]
  const container = (id, subs) => {
    const size = subs.reduce((n, s) => n + s.length, 0);
    const out = new Uint8Array(size);
    let p = 0;
    for (const s of subs) { out.set(s, p); p += s.length; }
    chunks.push([id, out]);
  };
  const sub = (id, bank, datas, isize) => {
    const out = new Uint8Array(0x14 + datas.length * isize);
    putId(out, 0, id);
    putBe32(out, 4, datas.length * isize + 0x0c);
    putBe32(out, 8, datas.length);
    putBe32(out, 0x0c, isize);
    putBe32(out, 0x10, bank);
    datas.forEach((d, i) => out.set(d, 0x14 + i * isize));
    return out;
  };

  if (inc.has('program')) {
    let banks = model === 'microX' ? 5 : 4;
    if (prod === C) banks = Math.min(banks, 4);
    const subs = [];
    for (let bk = 0; bk < banks; bk++) {
      const datas = [];
      for (let i = 0; i < 128; i++) datas.push(exportProgram(item('program', bk * 128 + i), kind, model, T));
      subs.push(sub('PBK1', bk, datas, SRC_SIZE.program[prod]));
    }
    container('PRG1', subs);
  }
  if (inc.has('combination')) {
    const subs = [];
    for (let bk = 0; bk < 3; bk++) {
      const datas = [];
      for (let i = 0; i < 128; i++) datas.push(exportCombi(item('combination', bk * 128 + i), kind, model, T, korgBugs));
      subs.push(sub('CBK1', bk, datas, SRC_SIZE.combination[prod]));
    }
    container('CMB1', subs);
  }
  if (inc.has('arppattern')) {
    const banks = kind === 2 ? 3 : kind === 6 ? 2 : 5;
    const subs = [];
    let idx = 0;
    for (let bk = 0; bk < banks; bk++) {
      const datas = [];
      for (let i = 0; i < T.ARP_EXPORT_COUNTS[bk]; i++) datas.push(item('arppattern', idx++));
      subs.push(sub('ABK1', kind >= 3 && kind <= 5 ? T.ARP_EXPORT_BANKS_RACK[bk] : bk, datas, ARP));
    }
    container('ARP1', subs);
  }
  if (inc.has('drumkit')) {
    const counts = kind === 6 ? T.KIT_EXPORT_COUNTS_TR : T.KIT_EXPORT_COUNTS;
    const subs = [];
    let idx = 0;
    counts.forEach((n, bk) => {
      const datas = [];
      for (let i = 0; i < n; i++) datas.push(exportKit(item('drumkit', idx++), kind, model, T));
      subs.push(sub('DBK1', bk, datas, KIT));
    });
    container('DKT1', subs);
  }
  if (inc.has('global')) chunks.push(['GLB1', exportGlobal(globalItem ? globalItem.data : new Uint8Array(ITEM_SIZES.global), kind, T)]);

  const total = 0x18 + chunks.reduce((n, [, d]) => n + 8 + d.length, 0);
  const out = new Uint8Array(total);
  putId(out, 0, 'KORG');
  out[4] = prod;
  out[7] = prod === P ? 1 : 0;
  out[8] = kind === 5 ? 1 : 0;
  putId(out, 0x10, 'PCG1');
  putBe32(out, 0x14, total - 0x18);
  let p = 0x18;
  for (const [id, d] of chunks) {
    putId(out, p, id);
    putBe32(out, p + 4, d.length);
    out.set(d, p + 8);
    p += 8 + d.length;
  }
  return out;
}
