// The classic Korg TRITON design: the units' own PCG files read and written, as each OS's loader and saver lay them out
// (Rack 0x00433E54 .., 0x00434292 ..: re/korg/triton/work/rack_notes.txt; TRITON: docs/devices/korg-triton.md). "KORG",
// product 50h, 0, 0, 1, 8 zeros, "PCG1", the size; then
//   DIV1  the Rack's and the STUDIO's: what the file holds (a 40-byte selection: banks as bits)
//   INI1  the STUDIO's only: the file's contents by name, as its Disk page lists them
//   PRG1  PBK1: a bank of 540-byte programs; MBK1: bank F, 604-byte EXB-MOSS programs
//   CMB1  CBK1: a bank of 448-byte combinations       DKT1  DBK1: 16 drum kits
//   ARP1  ABK1: U000-U199, then 16 a bank             GLB1  the global settings' memory (0x358 bytes; the STUDIO 0x36C)
//   CSM1  the TRITON's only: 22 checksums, one a bank (its bytes as 16-bit words added up)
// Bank ids: 0-4 the internal banks A-E, 8000h bank F, 20000h + n the Rack's EXB bank n; a TRITON's further banks are ids
// 1-3 (kits 16-63) and 1-2 (patterns 200-231), which land where the Rack puts them. The STUDIO's 20007h holds its User
// kits 128-143 and patterns U312-U506.
// The dump leaves out six bytes of the global memory (0x348-0x34D: MIDI channel, filters, protect, contrast): written as
// Korg's microX Editor writes them for the Rack, and as Korg's own preload file has them for the TRITON.
// The TRITON Extreme's (its writer: 0x0C02C088): the STUDIO's with byte 8 = 1, which says that the sounds have Valve Force
// settings; a file without it gets the OS's defaults for them.
// The KARMA's own (product 5Dh) are korg-karma-files.js's; a TRITON's sounds go into its layout (as its OS loads them).

import { banksFor, perModel, SIZE as BASE, TRITON_RACK } from './korg-triton-model.js';
import { isKarmaPcg, readKarmaPcg, writeKarmaPcg } from './korg-karma-files.js';

const GLB = 0x358;
const RAM_ONLY = { 'korg-triton-rack': [0, 0, 0xd1, 0x1f, 0, 0], 'korg-triton': [0, 0, 0x51, 0x1f, 0, 0], 'korg-triton-studio': [0, 0, 0xd1, 0x1f, 0, 0], 'korg-triton-extreme': [0, 0, 0xd1, 0x1f, 0, 0] };
const EXB = 0x20000;
const ascii = (b, o, n = 4) => String.fromCharCode(...b.subarray(o, o + n));
const be32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const put32 = (b, o, v) => { b[o] = (v >>> 24) & 255; b[o + 1] = (v >>> 16) & 255; b[o + 2] = (v >>> 8) & 255; b[o + 3] = v & 255; };
const putId = (b, o, s) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i); };
const nameOf = (d) => ascii(d, 0, 16).replace(/[^\x20-\x7e]/g, ' ').trimEnd();
const exb = (id) => (id >= EXB && id < EXB + 8 ? id - EXB : null);

/** The global dump (850 bytes, a STUDIO's 870) from the file's bytes (six more), and back. */
export const globalFromPcg = (g) => { const d = new Uint8Array(g.length - 6); d.set(g.subarray(0, 0x348)); d.set(g.subarray(0x34e), 0x348); return d; };
export function globalToPcg(d, model = TRITON_RACK) {
  const g = new Uint8Array(d.length + 6);
  g.set(d.subarray(0, 0x348));
  g.set(RAM_ONLY[model.id], 0x348);
  g.set(d.subarray(0x348), 0x34e);
  return g;
}

/** Whether the bytes are a PCG of the TRITON-Rack or the STUDIO (product 50h with the DIV1 chunk; the TRITON's own have
 *  none). */
export function identifyRackPcg(b) {
  return b.length > 0x20 && ascii(b, 0) === 'KORG' && b[4] === 0x50 && b[5] === 0 && ascii(b, 0x10) === 'PCG1' && ascii(b, 0x18) === 'DIV1';
}
const blank = (size) => { const d = new Uint8Array(size); d.fill(32, 0, 16); return d; };
// DIV1's selection: for each kind its banks as bits, how many the OS counts (8 EXB banks on the STUDIO too) and the last
// one's number + 1, 16 bits each and two zeros; then the global settings (32 bits), FFFFFFFF
const DIV_AT = { PRG1: 0, CMB1: 8, DKT1: 0x10, ARP1: 0x18 };
const DIV_BANKS = { PRG1: 14, CMB1: 13, DKT1: 9, ARP1: 9 };
const DIV_GLOBAL = 0x20;
const chunk = (id, body) => { const out = new Uint8Array(8 + body.length); putId(out, 0, id); put32(out, 4, body.length); out.set(body, 8); return out; };
const join = (list) => { const out = new Uint8Array(list.reduce((a, x) => a + x.length, 0)); let at = 0; for (const x of list) { out.set(x, at); at += x.length; } return out; };

/** A model's PCG files. */
export const pcgFor = perModel((MODEL) => {
  const SIZE = MODEL.size;
  const { fitRecord } = banksFor(MODEL);
  const STUDIO = !!MODEL.songExtra;
  /** A sub-chunk's item kind and where its first item goes ({object, bank, index}; the bank in the editor's numbers), or
   *  null for one the model has no place for. */
  function placeOf(sub, id) {
    const e = MODEL.exb ? exb(id) : null;
    if (sub === 'PBK1') return id < 5 ? { object: 'program', bank: id, index: 0 } : e == null || e >= MODEL.exbBanks ? null : { object: 'program', bank: 6 + e, index: 0 };
    if (sub === 'MBK1') return id === 0x8000 ? { object: 'mossprogram', bank: 5, index: 0 } : null;
    if (sub === 'CBK1') return id < MODEL.combiBanks ? { object: 'combination', bank: id, index: 0 } : e == null || e >= MODEL.exbBanks ? null : { object: 'combination', bank: 5 + e, index: 0 };
    if (sub === 'DBK1') return id < 4 ? { object: 'drumkit', bank: 0, index: 16 * id } : e == null ? null : { object: 'drumkit', bank: 0, index: 16 + 16 * e };
    if (sub === 'ABK1') return id === 0 ? { object: 'arppattern', bank: 0, index: 0 } : id < 3 ? { object: 'arppattern', bank: 0, index: 184 + 16 * id } : e == null ? null : { object: 'arppattern', bank: 0, index: 200 + 16 * e };
    return null;
  }

  /** A PCG of the family (the Rack's, the TRITON's, the STUDIO's, the Extreme's: the same item sizes): { rack: it has a DIV1, from: whose,
   *  items: [{ object, bank, index, data, name }], dropped: [text] }, or null when it is not one or is damaged. */
  function readPcg(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
    if (MODEL.karma && isKarmaPcg(b)) return readKarmaPcg(b);
    if (b.length < 0x20 || ascii(b, 0) !== 'KORG' || b[4] !== 0x50 || b[5] !== 0 || b[8] > 1 || ascii(b, 0x10) !== 'PCG1') return null;
    const end = 0x18 + be32(b, 0x14);
    if (end > b.length) return null;
    const rack = identifyRackPcg(b);
    const [from, fromId] = b[8] === 1 ? ['TRITON Extreme', 'korg-triton-extreme'] : !rack ? ['TRITON', 'korg-triton'] : ascii(b, 0x20 + be32(b, 0x1c)) === 'INI1' ? ['TRITON STUDIO', 'korg-triton-studio'] : ['TRITON-Rack', 'korg-triton-rack'];
    const items = [];
    const dropped = [];
    for (let p = 0x18; p + 8 <= end;) {
      const id = ascii(b, p);
      const size = be32(b, p + 4);
      const stop = p + 8 + size;
      if (stop > end) return null;
      if (['PRG1', 'CMB1', 'DKT1', 'ARP1'].includes(id)) {
        for (let q = p + 8; q + 0x14 <= stop;) {
          const sub = ascii(b, q);
          const [ssize, count, isize, bank] = [4, 8, 12, 16].map((o) => be32(b, q + o));
          if (q + 8 + ssize > stop || 0x0c + count * isize > ssize) return null;
          const at = placeOf(sub, bank);
          if (!at) dropped.push(`${id} ${sub} bank ${bank.toString(16)}`);
          else if (isize !== BASE[at.object]) dropped.push(`${id} ${sub}: items of ${isize} bytes`);
          else for (let i = 0; i < count; i++) {
            if (at.index + i >= (at.object === 'drumkit' ? MODEL.kits : at.object === 'arppattern' ? MODEL.arpUsers : 128)) { dropped.push(`${id} ${sub} bank ${bank.toString(16)} from item ${i}`); break; }
            const data = b.slice(q + 0x14 + i * isize, q + 0x14 + (i + 1) * isize);
            const fit = fitRecord(at.object, data, fromId);
            dropped.push(...fit.lost);
            items.push({ object: at.object, bank: at.bank, index: at.index + i, data: fit.data, name: nameOf(data) });
          }
          q += 8 + ssize;
        }
      } else if (id === 'GLB1' && !MODEL.karma && (size === GLB || size === GLB + 20)) {
        const data = new Uint8Array(SIZE.global);
        data.set(MODEL.globalMore || [], 850);
        data.set(globalFromPcg(b.subarray(p + 8, stop)).subarray(0, SIZE.global));
        items.push({ object: 'global', bank: 0, index: 0, data, name: '' });
      }
      else if (!['DIV1', 'CSM1', 'INI1'].includes(id)) dropped.push(id);
      p = stop;
    }
    return items.length ? { rack, from, items, dropped } : null;
  }

  /** [sub-chunk, bank id, first index, count, the DIV1 selection's bit, its checksum] of every bank of a kind, in the file's
   *  order. */
  const count = (n, f) => Array.from({ length: n }, (_, k) => f(k));
  const EXTRA = MODEL.exbBanks;
  const last = (k, n) => (STUDIO && k === 7 ? n : 16);
  const LAYOUT = {
    PRG1: [...count(5, (k) => ['PBK1', k, k, 128, k, k]), ['MBK1', 0x8000, 5, 128, 5, 5], ...count(EXTRA, (k) => ['PBK1', EXB + k, 6 + k, 128, 6 + k])],
    CMB1: [...count(MODEL.combiBanks, (k) => ['CBK1', k, k, 128, k, 9 + k]), ...count(EXTRA, (k) => ['CBK1', EXB + k, 5 + k, 128, 5 + k])],
    DKT1: MODEL.exb ? [['DBK1', 0, 0, 16, 0], ...count(8, (k) => ['DBK1', EXB + k, 16 + 16 * k, 16, 1 + k])] : count(4, (k) => ['DBK1', k, 16 * k, 16, k, 13 + k]),
    ARP1: MODEL.exb ? [['ABK1', 0, 0, 200, 0], ...count(8, (k) => ['ABK1', EXB + k, 200 + 16 * k, last(k, 195), 1 + k])] : [['ABK1', 0, 0, 200, 0, 18], ['ABK1', 1, 200, 16, 1, 19], ['ABK1', 2, 216, 16, 2, 20]],
  };

  /** The names the STUDIO's INI1 gives a bank (its table at 0x0C276150), and the list itself: a count, then 28 bytes each. */
  const KIND_TITLE = { PRG1: 'Programs', CMB1: 'Combinations', DKT1: 'Drum Kits', ARP1: 'Arpeggio Patterns', GLB1: 'Global Setting' };
  function bankTitle(sub, id, first, count) {
    const place = id >= EXB ? `${MODEL.extMark}${MODEL.extLetters[id - EXB]}` : `${MODEL.ownMark}${'ABCDEF'[id === 0x8000 ? 5 : id]}`;
    if (sub !== 'DBK1' && sub !== 'ABK1') return `Bank ${place}`;
    const no = (n) => String(n).padStart(3, '0');
    return `${no(first)}-${no(first + count - 1)}(${id === 0 ? `${MODEL.ownMark}A/B` : id === EXB + 7 ? 'User' : place})`;
  }
  function listOf(entries) {
    const d = new Uint8Array(4 + 28 * entries.length);
    put32(d, 0, entries.length);
    entries.forEach(([id, bank, title], k) => { putId(d, 4 + 28 * k, id); put32(d, 8 + 28 * k, bank); putId(d, 12 + 28 * k, title); });
    return d;
  }

  /** The model's PCG of `items` ({ object, bank, index, data } in the editor's numbers): every bank that holds one, whole
   *  (a missing item blank). */
  function writePcg(items) {
    const at = new Map();
    for (const it of items) {
      if (it.data?.length !== SIZE[it.object]) throw new Error(`${it.object} data must be ${SIZE[it.object]} bytes`);
      at.set(`${it.object}:${it.bank ?? 0}:${it.index ?? 0}`, it.data);
    }
    const sums = new Uint8Array(44);
    const note = (k, body) => { let v = 0; for (let i = 0; i < body.length; i += 2) v += (body[i] << 8) | body[i + 1]; sums[2 * k] = (v >> 8) & 255; sums[2 * k + 1] = v & 255; };
    const div = new Uint8Array(0x2c);
    const sel = 4; // the selection follows two words: divided or not, the file's number
    const word = (o, v) => { div[sel + o] = v >> 8; div[sel + o + 1] = v & 255; };
    const contents = []; // the STUDIO's INI1: [id, bank id, name]
    const chunks = [];
    for (const [id, banks] of Object.entries(LAYOUT)) {
      const subs = [];
      let mask = 0;
      for (const [sub, bankId, first, count, bit, sum] of banks) {
        const object = { PBK1: 'program', MBK1: 'mossprogram', CBK1: 'combination', DBK1: 'drumkit', ABK1: 'arppattern' }[sub];
        const banked = id === 'PRG1' || id === 'CMB1';
        const data = Array.from({ length: count }, (_, i) => at.get(banked ? `${object}:${first}:${i}` : `${object}:0:${first + i}`));
        if (!data.some(Boolean)) continue;
        mask |= 1 << bit;
        const size = SIZE[object];
        const head = new Uint8Array(12);
        put32(head, 0, count); put32(head, 4, size); put32(head, 8, bankId);
        const body = join(data.map((d) => d || blank(size)));
        if (sum !== undefined) note(sum, body);
        subs.push([sub, bankId, bankTitle(sub, bankId, first, count), chunk(sub, join([head, body]))]);
      }
      word(DIV_AT[id] + 2, DIV_BANKS[id]);
      if (!subs.length) continue;
      word(DIV_AT[id], mask);
      word(DIV_AT[id] + 4, 32 - Math.clz32(mask));
      contents.push([id, 0, KIND_TITLE[id]], ...subs.map((s) => s.slice(0, 3)));
      chunks.push(chunk(id, join(subs.map((s) => s[3]))));
    }
    const g = at.get('global:0:0');
    if (g) { div[sel + DIV_GLOBAL + 3] = 1; const body = globalToPcg(g, MODEL); note(21, body); contents.push(['GLB1', 0, KIND_TITLE.GLB1]); chunks.push(chunk('GLB1', body)); }
    div.fill(255, sel + 0x24);
    const body = MODEL.exb ? join([chunk('DIV1', div), ...(STUDIO ? [chunk('INI1', listOf(contents))] : []), ...chunks]) : join([...chunks, chunk('CSM1', sums)]);
    const out = new Uint8Array(0x18 + body.length);
    putId(out, 0, 'KORG');
    out[4] = 0x50;
    out[7] = 1;
    if (MODEL.valve) out[8] = 1;
    putId(out, 0x10, 'PCG1');
    put32(out, 0x14, body.length);
    out.set(body, 0x18);
    return out;
  }
  if (MODEL.karma) return { readPcg, writePcg: (items) => writeKarmaPcg(items, (object) => blank(SIZE[object])) };
  return { readPcg, writePcg };
});
export const { readPcg: readRackPcg, writePcg: writeRackPcg } = pcgFor(TRITON_RACK);
