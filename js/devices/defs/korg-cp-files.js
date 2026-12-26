// Korg CommonProduct instruments: stored sounds and Editor/Librarian files ("Korg" containers), byte for byte.
// createFiles(C), C: product (the name in a file), version (the librarian's), types (its library's types:
// [{type, payload, label, ext, section, version}]), bundleExt. The layout: korg-modwave-files.js.

import * as PB from './korg-modwave-pb.js';

const MAGIC = [0x4b, 0x6f, 0x72, 0x67]; // "Korg"
const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: false });
const dv = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
export const isKorg = (b) => !!b && b.length >= 8 && MAGIC.every((x, i) => b[i] === x);

/** The file functions of one instrument (C: above). */
export function createFiles(C) {
  const TYPE_BY_PAYLOAD = new Map(C.types.map((t) => [t.payload, t]));
  // ------------------------------------------------------------------ containers
  /** {header (FileInfo bytes), info (decoded FileInfo), blocks: [Uint8Array]} or null: the length-prefixed blocks after
   *  the header must fill the container exactly. */
  function readBlocks(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (!isKorg(b)) return null;
    const v = dv(b);
    const hl = v.getUint32(4, true);
    if (8 + hl > b.length) return null;
    const header = b.subarray(8, 8 + hl);
    let info;
    try { info = PB.decode(header, 'FileInfo'); } catch { return null; }
    const blocks = [];
    let at = 8 + hl;
    while (at + 4 <= b.length) {
      const n = v.getUint32(at, true);
      if (at + 4 + n > b.length) return null;
      blocks.push(b.subarray(at + 4, at + 4 + n));
      at += 4 + n;
    }
    return at === b.length ? { header, info, blocks } : null;
  }
  /** A container from its header bytes and blocks. */
  function writeBlocks(header, blocks) {
    const out = new Uint8Array(8 + header.length + blocks.reduce((a, x) => a + 4 + x.length, 0));
    const v = dv(out);
    out.set(MAGIC, 0);
    v.setUint32(4, header.length, true);
    out.set(header, 8);
    let at = 8 + header.length;
    for (const x of blocks) { v.setUint32(at, x.length, true); out.set(x, at + 4); at += 4 + x.length; }
    return out;
  }
  const fileInfo = (payloads) => PB.encode(PB.create('FileInfo', {
    korg_file_version: 1,
    payload_info: payloads.map((p) => PB.create('PayloadInfo', { type: p.type, ...(p.version ? { version: p.version } : {}), ...(p.items !== undefined ? { num_items: p.items } : {}) })),
  }));

  // ------------------------------------------------------------------ stored sounds
  /** A stored sound: {type (its payload name), version, data (the message's bytes), info (ObjectInfo bytes), sound (the
   *  SOUND_TYPES entry or null)} or null. */
  function readItem(bytes) {
    const c = readBlocks(bytes);
    if (!c) return null;
    const p = c.info.payload_info || [];
    if (p.length !== 2 || p[1].type !== 'ObjectInfo' || c.blocks.length !== 2) return null;
    return { type: p[0].type, version: p[0].version ?? 0, data: c.blocks[0], info: c.blocks[1], sound: TYPE_BY_PAYLOAD.get(p[0].type) || null };
  }
  const isItem = (bytes) => !!readItem(bytes);
  /** A stored sound's bytes, as the unit writes it. */
  function writeItem({ type, version = TYPE_BY_PAYLOAD.get(type)?.version ?? 0, data, info }) {
    return writeBlocks(fileInfo([{ type, version, items: 1 }, { type: 'ObjectInfo', items: 1 }]), [data, info]);
  }
  /** The decoded ObjectInfo of a stored sound (or of ObjectInfo bytes). */
  const infoOf = (x) => PB.decode(x?.info ?? x, 'ObjectInfo');

  // ------------------------------------------------------------------ files
  const blocksOf = (p) => (p.type === 'ExtendedFileInfo' ? 1 : p.num_items ?? 0);
  /** {kind, ext: {kind, product, version, time, note, raw}, header, sections: [{type, items: [Uint8Array], counted}]} or
   *  null (not such a file). counted: whether the header gives num_items (kept as it was). */
  function readFile(bytes) {
    const c = readBlocks(bytes);
    if (!c) return null;
    const p = c.info.payload_info || [];
    if (p[0]?.type !== 'ExtendedFileInfo') return null;
    const need = p.reduce((a, x) => a + blocksOf(x), 0);
    if (need !== c.blocks.length) return null;
    let at = 0;
    const sections = p.map((x) => { const n = blocksOf(x); const items = c.blocks.slice(at, at + n); at += n; return { type: x.type, items, counted: x.num_items !== undefined }; });
    const ext = readExt(sections[0].items[0]);
    return { kind: ext.kind, ext, header: c.header, sections: sections.slice(1) };
  }
  /** A file back as bytes: the header it came with while its sections are unchanged in kind and count. */
  function writeFile(f) {
    const want = [{ type: 'ExtendedFileInfo' }, ...f.sections.map((s) => ({ type: s.type, ...(s.counted === false && !s.items.length ? {} : { items: s.items.length }) }))];
    const header = f.header && sameHeader(f.header, want) ? f.header : fileInfo(want);
    return writeBlocks(header, [f.ext?.raw ?? extBytes(f.ext ?? { kind: f.kind }), ...f.sections.flatMap((s) => s.items)]);
  }
  function sameHeader(header, want) {
    try {
      const p = PB.decode(header, 'FileInfo').payload_info || [];
      return p.length === want.length && p.every((x, i) => x.type === want[i].type && (x.num_items ?? null) === (want[i].items ?? null));
    } catch { return false; }
  }
  /** A new file of sections ([{type, items}]): kind 'SingleItem' (one "Item"), 'Bundle' ("Items"), 'Backup' (BACKUP_SECTIONS). */
  const newFile = (kind, sections, { note = '', now = Date.now() / 1000 } = {}) => ({
    kind, ext: { kind, product: C.product, version: C.version, time: now, note }, header: null,
    sections: sections.map((s) => ({ type: s.type, items: s.items, counted: s.counted ?? (s.items.length > 0 || s.type !== 'UserSampleBank') })),
  });

  // ExtendedFileInfo (not among the unit's descriptors): 1 kind, 2 product, 3 version, 4 fixed64 unix time, 5 note
  function readExt(b) {
    const out = { kind: '', product: '', version: '', time: 0, note: '', raw: b };
    let i = 0;
    const varint = () => { let v = 0, s = 1, c; do { c = b[i++]; v += (c & 0x7f) * s; s *= 128; } while (c & 0x80); return v; };
    try {
      while (i < b.length) {
        const key = varint();
        const no = Math.floor(key / 8), wt = key & 7;
        if (wt === 2) { const n = varint(); const s = dec.decode(b.subarray(i, i + n)); i += n; if (no === 1) out.kind = s; else if (no === 2) out.product = s; else if (no === 3) out.version = s; else if (no === 5) out.note = s; }
        else if (wt === 1) { if (no === 4) out.time = Number(dv(b).getBigUint64(i, true)); i += 8; }
        else if (wt === 0) varint();
        else if (wt === 5) i += 4;
        else break;
      }
    } catch { /* what was read */ }
    return out;
  }
  function extBytes({ kind = 'SingleItem', product = C.product, version = C.version, time = Date.now() / 1000, note = '' }) {
    const out = [];
    const str = (no, s) => { const x = enc.encode(s); out.push(no * 8 + 2); let n = x.length; do { let c = n & 127; n >>>= 7; if (n) c |= 128; out.push(c); } while (n); out.push(...x); };
    str(1, kind); str(2, product); str(3, version);
    out.push(4 * 8 + 1);
    const t = new Uint8Array(8);
    dv(t).setBigUint64(0, BigInt(Math.floor(time)), true);
    out.push(...t);
    if (note) str(5, note);
    return Uint8Array.from(out);
  }

  // ------------------------------------------------------------------ what a file holds
  /** Every stored sound in a file (or a stored sound itself): [{item (bytes), ...readItem}], in file order. */
  function itemsOf(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const one = readItem(b);
    if (one) return [{ item: b, ...one }];
    const f = readFile(b);
    if (!f) return [];
    const out = [];
    for (const s of f.sections) for (const it of s.items) { const r = isKorg(it) ? readItem(it) : null; if (r) out.push({ item: it, ...r }); }
    return out;
  }
  /** A single sound's file (.mwperf, .mwprog ...): the stored sound wrapped as the librarian exports one. */
  const singleFile = (item, opts) => writeFile(newFile('SingleItem', [{ type: 'Item', items: [item] }], opts));
  /** A bundle of stored sounds. */
  const bundleFile = (items, opts) => writeFile(newFile('Bundle', [{ type: 'Items', items }], opts));
  /** A backup's settings blocks: {systemPreferences, product, calibration} (bytes or null). */
  function backupSettings(f) {
    const one = (t) => f?.sections.find((s) => s.type === t)?.items[0] ?? null;
    return { systemPreferences: one('SystemPreferences'), product: one('Product'), calibration: one('Calibration') };
  }
  /** The extension a stored sound is exported with. Lanes: RhythmicStepGeneratorLane is a pitch, shape or step
   *  sequence lane; the caller may know which (the librarian's .mwpitchln / .mwshapeln / .mwstepseqln). */
  const extOf = (type) => TYPE_BY_PAYLOAD.get(type)?.ext ?? C.bundleExt;

  return Object.freeze({
    TYPE_BY_PAYLOAD, readBlocks, writeBlocks, readItem, isItem, writeItem, infoOf, readFile, writeFile, newFile,
    itemsOf, singleFile, bundleFile, backupSettings, extOf,
  });
}
