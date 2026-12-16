// Korg modwave files and stored sounds, as the unit and its Editor/Librarian write them (byte for byte).
//
// A stored sound (the unit's database record, what the USB link's ExportToBuffer returns and ImportFromBuffer takes):
//   "Korg", u32 LE header length, FileInfo {korg_file_version 1, payload_info [{type, version, num_items 1},
//   {type "ObjectInfo", num_items 1}]}, then u32 LE length + the sound's message (Performance v2, Program v2,
//   KaossPhysics, MultiLaneStepSequencer, RhythmicStepGeneratorMasterControl, TimingLane, RhythmicStepGeneratorLane,
//   WaveTable (raw frames), Effect, Scale, SoundList), then u32 LE length + its ObjectInfo.
// A file (the Editor/Librarian 1.4.5's, manual p.14 "File Types"):
//   "Korg", u32 LE header length, FileInfo {payload_info [{type "ExtendedFileInfo"}, {type <section>, num_items n} ...]},
//   then u32 LE length + the ExtendedFileInfo block {1 kind "SingleItem" | "Bundle" | "Backup" ..., 2 "modwave",
//   3 the librarian's version, 4 fixed64 unix time, 5 the backup's note}, then each section's n blocks in order.
//   Single sounds (.mwperf .mwprog .mwwavetable .mwkphysics .mwmotionseq .mwmasterln .mwtimingln .mwpitchln .mwshapeln
//   .mwstepseqln .mweffect .korgscale): one section "Item" x1 holding the stored sound. Bundles (.mwbundle): "Items"
//   x n. A set list (.mwsetlist): the set list and the performances it names. A backup (.mwbackup): "Performances",
//   "Programs", "Kaoss Physics Presets", "Motion Sequence Presets", "Motion Sequence Lane Presets", "Wavetables",
//   "Effect Presets", "Scales", "Set Lists" (stored sounds), then "SystemPreferences", "Product" (the |modwave settings
//   block: Dwx.Product), "Calibration" (Dwx.FrontPanelCalibration) as bare blocks, and "UserSampleBank" (no blocks
//   unless the backup includes the user sample bank).
// A section without num_items has no blocks, except ExtendedFileInfo, which always has one (the user's backup1.mwbackup:
// "UserSampleBank" without num_items and no block).
// Sources: the user's files under D:\midi\modwave (backup1.mwbackup, bundles, single files), the factory files in the
// 2.2.1 rootfs, the link's ExportToBuffer [unit]. tests/korg-modwave-files.test.js reads and writes them back.

import * as PB from './korg-modwave-pb.js';

const MAGIC = [0x4b, 0x6f, 0x72, 0x67]; // "Korg"
const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: false });
const dv = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
export const isKorg = (b) => !!b && b.length >= 8 && MAGIC.every((x, i) => b[i] === x);

/** The library's data types (SoundDatabase.DataType), their stored message, the unit's name and the librarian's file. */
export const SOUND_TYPES = [
  { type: 5, payload: 'Performance', label: 'Performance', ext: '.mwperf', section: 'Performances', version: 2 },
  { type: 4, payload: 'Program', label: 'Program', ext: '.mwprog', section: 'Programs', version: 2 },
  { type: 18, payload: 'KaossPhysics', label: 'Kaoss Physics', ext: '.mwkphysics', section: 'Kaoss Physics Presets' },
  { type: 17, payload: 'MultiLaneStepSequencer', label: 'Motion Sequence', ext: '.mwmotionseq', section: 'Motion Sequence Presets' },
  { type: 13, payload: 'RhythmicStepGeneratorMasterControl', label: 'Master Lane', ext: '.mwmasterln', section: 'Motion Sequence Lane Presets' },
  { type: 14, payload: 'TimingLane', label: 'Timing Lane', ext: '.mwtimingln', section: 'Motion Sequence Lane Presets' },
  { type: 15, payload: 'RhythmicStepGeneratorLane', label: 'Value Lane', ext: '.mwstepseqln', section: 'Motion Sequence Lane Presets' },
  { type: 19, payload: 'WaveTable', label: 'WaveTable', ext: '.mwwavetable', section: 'Wavetables' },
  { type: 12, payload: 'Effect', label: 'Effect', ext: '.mweffect', section: 'Effect Presets' },
  { type: 8, payload: 'Scale', label: 'Scale', ext: '.korgscale', section: 'Scales' },
  { type: 16, payload: 'SoundList', label: 'Set List', ext: '.mwsetlist', section: 'Set Lists' },
];
export const TYPE_BY_PAYLOAD = new Map(SOUND_TYPES.map((t) => [t.payload, t]));
/** Every extension the librarian writes (lanes: pitch / shape / step sequence lanes are all RhythmicStepGeneratorLane). */
export const FILE_EXTS = ['.mwperf', '.mwprog', '.mwwavetable', '.mwkphysics', '.mwmotionseq', '.mwmasterln', '.mwtimingln', '.mwpitchln',
  '.mwshapeln', '.mwstepseqln', '.mweffect', '.korgscale', '.mwsetlist', '.mwbundle', '.mwbackup'];
/** A backup's sections in the librarian's order (the user's backup1.mwbackup). */
export const BACKUP_SECTIONS = ['Performances', 'Programs', 'Kaoss Physics Presets', 'Motion Sequence Presets', 'Motion Sequence Lane Presets',
  'Wavetables', 'Effect Presets', 'Scales', 'Set Lists', 'SystemPreferences', 'Product', 'Calibration', 'UserSampleBank'];

// ------------------------------------------------------------------ containers
/** {header (FileInfo bytes), info (decoded FileInfo), blocks: [Uint8Array]} or null: the length-prefixed blocks after
 *  the header must fill the container exactly. */
export function readBlocks(bytes) {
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
export function writeBlocks(header, blocks) {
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
export function readItem(bytes) {
  const c = readBlocks(bytes);
  if (!c) return null;
  const p = c.info.payload_info || [];
  if (p.length !== 2 || p[1].type !== 'ObjectInfo' || c.blocks.length !== 2) return null;
  return { type: p[0].type, version: p[0].version ?? 0, data: c.blocks[0], info: c.blocks[1], sound: TYPE_BY_PAYLOAD.get(p[0].type) || null };
}
export const isItem = (bytes) => !!readItem(bytes);
/** A stored sound's bytes, as the unit writes it. */
export function writeItem({ type, version = TYPE_BY_PAYLOAD.get(type)?.version ?? 0, data, info }) {
  return writeBlocks(fileInfo([{ type, version, items: 1 }, { type: 'ObjectInfo', items: 1 }]), [data, info]);
}
/** The decoded ObjectInfo of a stored sound (or of ObjectInfo bytes). */
export const infoOf = (x) => PB.decode(x?.info ?? x, 'ObjectInfo');

// ------------------------------------------------------------------ files
const blocksOf = (p) => (p.type === 'ExtendedFileInfo' ? 1 : p.num_items ?? 0);
/** {kind, ext: {kind, product, version, time, note, raw}, header, sections: [{type, items: [Uint8Array], counted}]} or
 *  null (not a modwave file). counted: whether the header gives num_items (kept as it was). */
export function readFile(bytes) {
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
export function writeFile(f) {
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
export const newFile = (kind, sections, { note = '', now = Date.now() / 1000 } = {}) => ({
  kind, ext: { kind, product: 'modwave', version: LIBRARIAN_VERSION, time: now, note }, header: null,
  sections: sections.map((s) => ({ type: s.type, items: s.items, counted: s.counted ?? (s.items.length > 0 || s.type !== 'UserSampleBank') })),
});
/** The Editor/Librarian version the files this editor makes name (the user's library was written by 1.1.x-1.4.5). */
export const LIBRARIAN_VERSION = '1.4.5';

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
function extBytes({ kind = 'SingleItem', product = 'modwave', version = LIBRARIAN_VERSION, time = Date.now() / 1000, note = '' }) {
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
export function itemsOf(bytes) {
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
export const singleFile = (item, opts) => writeFile(newFile('SingleItem', [{ type: 'Item', items: [item] }], opts));
/** A bundle of stored sounds. */
export const bundleFile = (items, opts) => writeFile(newFile('Bundle', [{ type: 'Items', items }], opts));
/** A backup's settings blocks: {systemPreferences, product, calibration} (bytes or null). */
export function backupSettings(f) {
  const one = (t) => f?.sections.find((s) => s.type === t)?.items[0] ?? null;
  return { systemPreferences: one('SystemPreferences'), product: one('Product'), calibration: one('Calibration') };
}
/** The extension a stored sound is exported with. Lanes: RhythmicStepGeneratorLane is a pitch, shape or step
 *  sequence lane; the caller may know which (the librarian's .mwpitchln / .mwshapeln / .mwstepseqln). */
export const extOf = (type) => TYPE_BY_PAYLOAD.get(type)?.ext ?? '.mwbundle';
