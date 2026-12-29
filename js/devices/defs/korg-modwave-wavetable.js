// Korg modwave (and mkII / module) wavetables <-> the shared wavetable tools (core/wavetable, row 72).
//
// What the modwave keeps (its owner's manual 3, "Wavetable Osc": "Each waveform in a Wavetable is stored as a single
// 32-bit floating-point table with 2048 samples"; Position: "Wavetables contain up to 64 waveforms"; higher-pitch
// copies are made by the unit when it loads a table, so none are stored):
//   a WaveTable item  = a Korg container: "Korg", u32 LE header length, FileInfo {korg_file_version 1, payload_info
//                       [{type "WaveTable", num_items 1}, {type "ObjectInfo", num_items 1}]}, then u32 LE length +
//                       the frames (2048 float32 LE each, nothing else: 8192 bytes a frame), then u32 LE length +
//                       ObjectInfo (protobuf: 1 uuid, 2 name, 5 / 6 categories, 7 author, 10-12 times, 16 collection,
//                       18 pcm_memory_size = the frames' bytes, 27 write_protected ...).
//                       This is the unit's database record (Internal/Database/Data/xx/<uuid>) and what the Korg USB
//                       link's ExportToBuffer returns for a WaveTable row (DataType 19, docs/devices/korg-link-products.md).
//   .mwwavetable       = a Korg container {ExtendedFileInfo, Item x1}: ExtendedFileInfo {1 "SingleItem", 2 "modwave",
//                       3 version, 4 fixed64 time, ...}, then the item above.
//   .mwbundle / .mwbackup hold items the same way (bundle: "Items" x n; backup: "Wavetables" x n among the rest):
//                       wavetableItems() finds every WaveTable item in any of them.
// The protobuf messages are in the modwave's own descriptors (re/korg/modwave/work/modwave_all.proto.txt: FileInfo,
// ObjectInfo; ExtendedFileInfo is not among them and is kept as it came). Checked byte for byte on the user's 279
// database records, the two .mwwavetable files and the wavetables in the bundles (tests/korg-modwave-wavetable.test.js).
//
// A table read here keeps what it came with (table.device: the ObjectInfo fields and the file's ExtendedFileInfo), so
// writing it back gives the same bytes; an edit keeps the uuid, categories and author and updates the name, the size
// (field 18, when the frame count changes) and, when present, the modified time.
//
// Row 71 (the modwave editor) wires the page: def.wavetables = modwaveWavetables({read, send, slots}) — read / send
// are its own link calls (the unit, the bridge and every transfer are row 71's).

const MAGIC = [0x4b, 0x6f, 0x72, 0x67]; // "Korg"
export const FRAME_LENGTH = 2048;
export const MAX_FRAMES = 64;
export const FRAME_BYTES = FRAME_LENGTH * 4;
/** Room for a typed or new name: the unit's name entry takes 24 characters (owner's manual: "Names can be up to 24
 *  characters long"; Editor/Librarian manual p.10; row 71). The database keeps longer ones (descriptor max_text_length
 *  256; the user's library has names of up to 35 characters, from file names): a table keeps the name it came with,
 *  unchanged on a round trip, until it is renamed. */
export const NAME_LENGTH = 24;
/** True while a table still has the name its record holds (the hook then keeps it, however long). */
export const keepsName = (t) => t?.device?.kind === 'modwave' && t.name === t.device.fields?.name;

const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: false });
const dv = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const isKorg = (b) => b?.length >= 8 && MAGIC.every((x, i) => b[i] === x);

// ------------------------------------------------------------------ a little protobuf (only what these messages need)
function varint(b, i) {
  let v = 0, s = 1;
  for (;;) { const c = b[i++]; v += (c & 0x7f) * s; s *= 128; if (!(c & 0x80)) return [v, i]; }
}
function putVarint(out, v) { do { let c = v % 128; v = Math.floor(v / 128); if (v) c |= 0x80; out.push(c); } while (v); }
/** [{no, wire, value (number | Uint8Array), raw (the field's own bytes)}] in order; null when it does not parse. */
export function pbFields(b) {
  const out = [];
  let i = 0;
  try {
    while (i < b.length) {
      const from = i;
      let key; [key, i] = varint(b, i);
      const no = Math.floor(key / 8), wire = key & 7;
      let value;
      if (wire === 0) [value, i] = varint(b, i);
      else if (wire === 1) { value = b.subarray(i, i + 8); i += 8; }
      else if (wire === 2) { let n; [n, i] = varint(b, i); value = b.subarray(i, i + n); i += n; }
      else if (wire === 5) { value = b.subarray(i, i + 4); i += 4; }
      else return null;
      if (i > b.length || !no) return null;
      out.push({ no, wire, value, raw: b.subarray(from, i) });
    }
  } catch { return null; }
  return out;
}
function pbField(no, wire, value) {
  const out = [];
  putVarint(out, no * 8 + wire);
  if (wire === 0) putVarint(out, value);
  else if (wire === 2) { putVarint(out, value.length); out.push(...value); }
  else out.push(...value);
  return out;
}
const str = (no, s) => pbField(no, 2, enc.encode(s));

// ------------------------------------------------------------------ the Korg container
/** {header: Uint8Array, payloads: [{type, items}], blocks: [Uint8Array]} or null. blocks are the length-prefixed
 *  chunks after the header, in order. */
export function readContainer(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (!isKorg(b)) return null;
  const v = dv(b);
  const hl = v.getUint32(4, true);
  if (8 + hl > b.length) return null;
  const header = b.subarray(8, 8 + hl);
  const payloads = [];
  for (const f of pbFields(header) || []) {
    if (f.no !== 2 || f.wire !== 2) continue;
    const pi = pbFields(f.value) || [];
    payloads.push({ type: dec.decode(pi.find((x) => x.no === 1)?.value || new Uint8Array()), items: pi.find((x) => x.no === 3)?.value ?? 1 });
  }
  const blocks = [];
  let at = 8 + hl;
  while (at + 4 <= b.length) {
    const n = v.getUint32(at, true);
    if (at + 4 + n > b.length) return null;
    blocks.push(b.subarray(at + 4, at + 4 + n));
    at += 4 + n;
  }
  return at === b.length ? { header, payloads, blocks } : null;
}

/** FileInfo {1: 1, payload_info: [{1 type, 3 num_items}]} as the modwave writes it (num_items left out where noItems). */
function fileInfo(payloads) {
  const out = pbField(1, 0, 1);
  for (const p of payloads) {
    const pi = [...str(1, p.type), ...(p.noItems ? [] : pbField(3, 0, p.items ?? 1))];
    out.push(...pbField(2, 2, pi));
  }
  return Uint8Array.from(out);
}

/** A container from its header bytes and blocks. */
export function writeContainer(header, blocks) {
  const size = 8 + header.length + blocks.reduce((a, x) => a + 4 + x.length, 0);
  const out = new Uint8Array(size);
  const v = dv(out);
  out.set(MAGIC, 0);
  v.setUint32(4, header.length, true);
  out.set(header, 8);
  let at = 8 + header.length;
  for (const x of blocks) { v.setUint32(at, x.length, true); out.set(x, at + 4); at += 4 + x.length; }
  return out;
}

// ------------------------------------------------------------------ ObjectInfo
const INFO_TEXT = { 2: 'name', 3: 'originalFilePath', 5: 'category', 6: 'subCategory', 7: 'author', 16: 'collection', 21: 'note', 25: 'product' };
/** The ObjectInfo fields the page shows: {uuid (hex), name, category: [], subCategory: [], author, collection, size,
 *  created, modified (unix seconds), writeProtected}. */
export function readInfo(bytes) {
  const out = { uuid: null, name: '', category: [], subCategory: [], author: '', collection: '', size: null, created: null, modified: null, writeProtected: false };
  for (const f of pbFields(bytes) || []) {
    if (f.no === 1 && f.wire === 2) out.uuid = Array.from(f.value, (x) => x.toString(16).padStart(2, '0')).join('');
    else if (INFO_TEXT[f.no] && f.wire === 2) {
      const k = INFO_TEXT[f.no], t = dec.decode(f.value);
      if (Array.isArray(out[k])) out[k].push(t); else out[k] = t;
    } else if ((f.no === 10 || f.no === 11) && f.wire === 1) out[f.no === 10 ? 'created' : 'modified'] = Number(dv(f.value).getBigUint64(0, true));
    else if (f.no === 18 && f.wire === 0) out.size = f.value;
    else if (f.no === 27 && f.wire === 0) out.writeProtected = !!f.value;
  }
  return out;
}

const fixed64 = (n) => { const b = new Uint8Array(8); dv(b).setBigUint64(0, BigInt(Math.max(0, Math.floor(n))), true); return b; };

/** A uuid as the modwave makes them (time-based, version 1), with a random node. */
export function newUuid(now = Date.now(), random = Math.random) {
  const t = BigInt(now) * 10000n + 0x01b21dd213814000n; // 100 ns since 1582-10-15
  const b = new Uint8Array(16);
  const lo = Number(t & 0xffffffffn), mid = Number((t >> 32n) & 0xffffn), hi = Number((t >> 48n) & 0x0fffn) | 0x1000;
  dv(b).setUint32(0, lo); dv(b).setUint16(4, mid); dv(b).setUint16(6, hi);
  const seq = Math.floor(random() * 0x3fff);
  b[8] = 0x80 | (seq >> 8); b[9] = seq & 0xff;
  for (let i = 10; i < 16; i++) b[i] = Math.floor(random() * 256);
  b[10] |= 0x01; // a random node, marked as not a hardware address
  return b;
}

/**
 * ObjectInfo for a table: the one it came with, its name and size (field 18) put right, the modified time (field 11)
 * set when it had one and something changed; a new one (uuid, name, created time, size) for a table from elsewhere.
 */
export function writeInfo(table, { now = Date.now() / 1000, uuid = null } = {}) {
  const name = String(table.name ?? '');
  const raw = table.device?.kind === 'modwave' ? table.device.info : null;
  // field 18: what the frames take (the librarian writes that); Korg's own tables carry other values, kept while the
  // frame count stays
  const same = raw && table.device.frameCount === table.frames.length;
  const size = same && readInfo(raw).size != null ? readInfo(raw).size : table.frames.length * FRAME_BYTES;
  if (raw) {
    const fields = pbFields(raw);
    const old = readInfo(raw);
    if (old.name === name && same) return Uint8Array.from(raw);
    const out = [];
    let named = false, sized = false;
    for (const f of fields) {
      if (f.no === 2) { if (!named) out.push(...str(2, name)); named = true; continue; }
      if (f.no === 18) { out.push(...pbField(18, 0, size)); sized = true; continue; }
      if (f.no === 11 && f.wire === 1) { out.push(...pbField(11, 1, fixed64(now))); continue; }
      // a field after where the name belongs, and no name yet: the name goes here (fields stay in number order)
      if (!named && f.no > 2) { out.push(...str(2, name)); named = true; }
      if (!sized && f.no > 18) { out.push(...pbField(18, 0, size)); sized = true; }
      out.push(...f.raw);
    }
    if (!named) out.push(...str(2, name));
    if (!sized) out.push(...pbField(18, 0, size));
    return Uint8Array.from(out);
  }
  return Uint8Array.from([...pbField(1, 2, uuid || newUuid(now * 1000)), ...str(2, name), ...pbField(10, 1, fixed64(now)), ...pbField(18, 0, size)]);
}

// ------------------------------------------------------------------ a WaveTable item
const ITEM_HEADER = fileInfo([{ type: 'WaveTable', items: 1 }, { type: 'ObjectInfo', items: 1 }]);

/** True for a WaveTable item (a container listing WaveTable and ObjectInfo). */
export function isWavetableItem(bytes) {
  const c = readContainer(bytes);
  return !!c && c.payloads.some((p) => p.type === 'WaveTable');
}

/** A WaveTable item (the unit's record, a link row, an item of a file) as a table. */
export function readItem(bytes) {
  const c = readContainer(bytes);
  if (!c) throw new Error('Not a modwave wavetable: no Korg container.');
  const wi = c.payloads.findIndex((p) => p.type === 'WaveTable');
  const ii = c.payloads.findIndex((p) => p.type === 'ObjectInfo');
  if (wi < 0) throw new Error('The container holds no WaveTable.');
  const data = c.blocks[wi];
  if (!data || data.length % FRAME_BYTES) throw new Error(`A modwave wavetable holds whole frames of ${FRAME_BYTES} bytes (this one ${data?.length ?? 0}).`);
  const info = ii >= 0 ? c.blocks[ii] : new Uint8Array();
  const v = dv(data);
  const frames = Array.from({ length: data.length / FRAME_BYTES }, (_, k) => {
    const f = new Float32Array(FRAME_LENGTH);
    for (let i = 0; i < FRAME_LENGTH; i++) f[i] = v.getFloat32(k * FRAME_BYTES + 4 * i, true);
    return f;
  });
  const fields = readInfo(info);
  return {
    name: fields.name, frameLength: FRAME_LENGTH, frames,
    device: { kind: 'modwave', header: Uint8Array.from(c.header), info: Uint8Array.from(info), fields, frameCount: frames.length, order: c.payloads.map((p) => p.type) },
  };
}

/** A table as a WaveTable item (frames must be 2048 samples; at most 64: fitTable first). */
export function writeItem(table, opts = {}) {
  if (table.frameLength !== FRAME_LENGTH || table.frames.some((f) => f.length !== FRAME_LENGTH)) throw new Error(`modwave frames are ${FRAME_LENGTH} samples: fit the table first.`);
  if (table.frames.length > MAX_FRAMES || !table.frames.length) throw new Error(`A modwave wavetable holds 1 to ${MAX_FRAMES} frames.`);
  const data = new Uint8Array(table.frames.length * FRAME_BYTES);
  const v = dv(data);
  table.frames.forEach((f, k) => { for (let i = 0; i < FRAME_LENGTH; i++) v.setFloat32(k * FRAME_BYTES + 4 * i, f[i], true); });
  const info = writeInfo(table, opts);
  const header = table.device?.kind === 'modwave' && table.device.header ? table.device.header : ITEM_HEADER;
  const order = table.device?.order || ['WaveTable', 'ObjectInfo'];
  return writeContainer(header, order.map((t) => (t === 'WaveTable' ? data : t === 'ObjectInfo' ? info : new Uint8Array())));
}

// ------------------------------------------------------------------ files
/** Every WaveTable item in a .mwwavetable, .mwbundle, .mwbackup or a bare item. [Uint8Array] */
export function wavetableItems(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (isWavetableItem(b)) return [b];
  const c = readContainer(b);
  if (!c) return [];
  return c.blocks.flatMap((x) => (isKorg(x) ? (isWavetableItem(x) ? [x] : wavetableItems(x)) : []));
}

/** The tables of any modwave file (each keeps its file's ExtendedFileInfo when the file held one table). */
export function readFile(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const items = wavetableItems(b);
  const c = isWavetableItem(b) ? null : readContainer(b);
  const single = c && items.length === 1 && c.payloads.length === 2 && c.payloads[1].type === 'Item';
  return items.map((it) => {
    const t = readItem(it);
    if (single) t.device.file = { header: Uint8Array.from(c.header), ext: Uint8Array.from(c.blocks[0]) };
    return t;
  });
}

/** ExtendedFileInfo for a new file: {1 kind, 2 product, 3 version, 4 time}. */
function extInfo(kind, { now = Date.now() / 1000, version = '1.1.0', product = 'modwave' } = {}) {
  return Uint8Array.from([...str(1, kind), ...str(2, product), ...str(3, version), ...pbField(4, 1, fixed64(now))]);
}

/** A table as a .mwwavetable file (the one it came from, byte for byte, when nothing changed). */
export function writeFile(table, opts = {}) {
  const item = writeItem(table, opts);
  const f = table.device?.kind === 'modwave' ? table.device.file : null;
  const header = f?.header || fileInfo([{ type: 'ExtendedFileInfo', noItems: true }, { type: 'Item', items: 1 }]);
  return writeContainer(header, [f?.ext || extInfo('SingleItem', opts), item]);
}

/** Several tables as a .mwbundle ("Items" x n). */
export function writeBundle(tables, opts = {}) {
  const header = fileInfo([{ type: 'ExtendedFileInfo', noItems: true }, { type: 'Items', items: tables.length }]);
  return writeContainer(header, [extInfo('Bundle', opts), ...tables.map((t) => writeItem(t, opts))]);
}

// ------------------------------------------------------------------ the hook for the shared Wavetables page
/**
 * def.wavetables for a modwave editor (core/wavetable/hook.js has the contract). Row 71 passes its link calls:
 *   read(g, slot) -> the WaveTable item bytes of that row (ExportToBuffer), or a table
 *   send(g, itemBytes, slot, table) -> stores it on the unit
 *   slots: [{id, label}] | (g) => [...]   (the unit's wavetable rows, e.g. from its library list)
 * The multi/poly keeps the same tables: unit (its name), file {product, version} (in its files) and exts {one, bundle,
 * backup} are its own.
 */
export function modwaveWavetables({ read = null, send = null, slots = null, page = 'Wavetables', unit = 'modwave', file = {},
  exts = { one: '.mwwavetable', bundle: '.mwbundle', backup: '.mwbackup' } } = {}) {
  return {
    page,
    frameLength: FRAME_LENGTH,
    frames: { min: 1, max: MAX_FRAMES },
    depth: 32, float: true, rate: null,
    names: { length: NAME_LENGTH, keep: keepsName },
    note: `Up to 64 waveforms of 2048 samples, 32-bit float; the ${unit} makes the higher-pitch copies itself.`,
    help: `Position sweeps through the waveforms: 0 is the first, 100 the last. Tables are stored as the ${unit}'s WaveTable items: ${exts.one} files hold one, bundles and backups many (every one is read).`,
    slots,
    toDevice: (table, opts = {}) => writeItem(table, opts),
    fromDevice: (bytes) => readItem(bytes),
    read: read ? async (g, slot) => { const r = await read(g, slot); return r instanceof Uint8Array || r instanceof ArrayBuffer ? readItem(new Uint8Array(r)) : r; } : null,
    send: send ? async (g, table, slot) => send(g, writeItem(table), slot, table) : null,
    files: [
      { ext: exts.one, label: `${unit} wavetable`, read: (buf) => readFile(new Uint8Array(buf)), write: (t) => writeFile(t, file) },
      ...(exts.one === '.korgwavetable' ? [] : [{ ext: '.korgwavetable', label: 'Korg wavetable', read: (buf) => readFile(new Uint8Array(buf)), readOnly: true }]),
      { ext: exts.bundle, label: `${unit} bundle (its wavetables)`, read: (buf) => readFile(new Uint8Array(buf)), write: (t) => writeBundle([t], file), readOnly: false },
      { ext: exts.backup, label: `${unit} backup (its wavetables)`, read: (buf) => readFile(new Uint8Array(buf)), readOnly: true },
    ],
  };
}
