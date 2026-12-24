// "Load from firmware": the presets a unit never sends over MIDI, read from a copy of its firmware the user opens. Shared by
// the devices with such presets; each gives a small description. (The MC-303 has its own: roland-mc303-rom.js.)
//
//   const fw = firmwarePresets({
//     id: 'alesis-sr16',                    // of the device: marks what is kept
//     unit: 'SR-16', what: 'preset kits and patterns', // (unsent: the part of these it never sends, when that is less)
//     why: 'The SR-16 ...',                 // (a sentence in place of "does not send its ... over MIDI")
//     file: "the SR-16's program EPROM (64 KB)",
//     size: 12345,                          // bytes find returns
//     find: (image) => Uint8Array | null,   // ALL preset data of the unit, byte for byte, found by signature; null: not this file
//     complete: (whole) => boolean,        // (where the size differs between versions: instead of size)
//     needed: (whole) => Uint8Array,        // (the part the editor works with, in the form of `shipped`, when that is less)
//     join: (files) => Uint8Array | null,   // (an update in several files: the image all of them make)
//     shipped: () => Uint8Array | null,     // the needed part as the editor holds it (null: it holds none)
//   });
//   fw.tables()                             // the needed part to use now: from the user's firmware, else the shipped one
//   fw.whole()                              // everything from the user's firmware (more banks than the editor ships), else null
//   withFirmware(def, fw, ['set'])          // the button on these object pages, the Branch Library entry, opening it again
//
// A file is taken as it is, or in a .zip. Two chips of a 16-bit unit (one byte in turn from each) are put together, and an
// image with its bytes swapped is turned. All preset data is kept, as one Branch Library entry, never the firmware; it opens
// with the device, and another file replaces it.
import { pickFiles, confirmDialog } from '../../core/ui/dom.js';
import { BytesSource } from '../../core/disk/source.js';
import { isZip, readZip } from '../../core/disk/zip.js';
import { fromBase64, toBase64 } from '../../core/mainlib/format.js';

const LARGEST = 64 << 20; // a file in an archive above this is no unit's firmware
const MAGIC = 'MMFW';

// ------------------------------------------------------------------ records as differences
/** Records of one size as what differs from `base` (one record, or n => one): skip, count, bytes ...; FFh ends a record. */
export function packDiffs(records, base) {
  const out = [];
  records.forEach((r, n) => {
    const b = typeof base === 'function' ? base(n) : base;
    let last = 0;
    for (let i = 0; i < r.length; i++) {
      if (r[i] === b[i]) continue;
      let end = i + 1; // (one equal byte inside a run costs less than a new run)
      while (end < r.length && end - i < 254 && (r[end] !== b[end] || (end + 1 < r.length && r[end + 1] !== b[end + 1]))) end++;
      let skip = i - last;
      while (skip > 253) { out.push(253, 0); skip -= 253; }
      out.push(skip, end - i, ...r.subarray(i, end));
      last = end; i = end - 1;
    }
    out.push(255);
  });
  return toBase64(Uint8Array.from(out));
}
/** The records again, one after another. */
export function unpackDiffs(text, count, base) {
  const p = fromBase64(text), first = typeof base === 'function' ? base(0) : base, size = first.length, out = new Uint8Array(size * count);
  let i = 0;
  for (let n = 0; n < count; n++) {
    out.set(typeof base === 'function' ? base(n) : base, size * n);
    let at = size * n;
    while (p[i] !== 255) { if (!(i + 1 < p.length)) throw new Error('Damaged preset table.'); at += p[i]; const k = p[i + 1]; out.set(p.subarray(i + 2, i + 2 + k), at); at += k; i += 2 + k; }
    i++;
  }
  return out;
}

// ------------------------------------------------------------------ finding things in an image
/** Where the bytes (or a text) lie in an image, from `from` on; -1: nowhere. */
export function findBytes(image, what, from = 0) {
  const w = typeof what === 'string' ? Uint8Array.from(what, (c) => c.charCodeAt(0)) : what;
  for (let i = image.indexOf(w[0], from); i >= 0 && i + w.length <= image.length; i = image.indexOf(w[0], i + 1)) {
    let k = 1;
    while (k < w.length && image[i + k] === w[k]) k++;
    if (k === w.length) return i;
  }
  return -1;
}
/** Where a table of records begins: its names (texts or bytes, null: any) lie `at` bytes into records of `size` bytes. -1: not here. */
export function findRecords(image, names, size, at = 0) {
  const w = names.map((t) => (typeof t === 'string' ? Uint8Array.from(t, (c) => c.charCodeAt(0)) : t)), lead = w.findIndex((x) => x?.length);
  for (let i = findBytes(image, w[lead]); i >= 0; i = findBytes(image, w[lead], i + 1)) {
    const start = i - at - lead * size;
    if (start < 0 || start + size * w.length > image.length) continue;
    if (w.every((x, n) => !x || x.every((v, k) => image[start + n * size + at + k] === v))) return start;
  }
  return -1;
}

// ------------------------------------------------------------------ the files the user picks
/** The bytes an Intel HEX file describes, or null when it is not one. */
export function intelHex(bytes) {
  if (bytes[0] !== 0x3a || bytes.length < 11) return null;
  let base = 0, top = 0; const parts = [];
  for (const line of new TextDecoder('latin1').decode(bytes).split(/\r?\n/)) {
    if (!/^:([0-9a-f]{2})+\s*$/i.test(line)) { if (line.trim() && line.charCodeAt(0) !== 26) return null; continue; }
    const b = line.trim().slice(1).match(/../g).map((x) => parseInt(x, 16)), n = b[0], at = b[1] << 8 | b[2];
    if (b.length !== n + 5 || b.reduce((s, v) => s + v, 0) & 255) return null;
    if (b[3] === 0) { parts.push([base + at, b.slice(4, 4 + n)]); top = Math.max(top, base + at + n); }
    if (b[3] === 2) base = (b[4] << 8 | b[5]) * 16;
    if (b[3] === 4) base = (b[4] << 8 | b[5]) * 65536;
    if (b[3] === 1) break;
  }
  if (!top || top > LARGEST) return null;
  const out = new Uint8Array(top).fill(255);
  for (const [at, b] of parts) out.set(b, at);
  return out;
}
/** [{ name, bytes }] of picked files, archives opened (an archive inside one too), Intel HEX files as the bytes they describe. */
export async function firmwareFiles(files, depth = 0) {
  const out = [];
  for (const f of files) {
    const bytes = f.bytes ?? new Uint8Array(await f.arrayBuffer());
    if (!isZip(bytes)) { out.push({ name: f.name, bytes: intelHex(bytes) ?? bytes }); continue; }
    if (depth > 1) continue;
    const zip = await readZip(new BytesSource(bytes, f.name)); let failed = null, opened = 0;
    for (const e of zip.entries) {
      if (e.dir || !e.size || e.size > LARGEST) continue;
      try { out.push(...await firmwareFiles([{ name: e.name, bytes: await zip.read(e) }], depth + 1)); opened++; } catch (err) { failed = err; } // the others may do
    }
    if (failed && !opened) throw failed;
  }
  return out;
}
const turned = (b) => { const o = new Uint8Array(b.length & ~1); for (let i = 0; i < o.length; i += 2) { o[i] = b[i + 1]; o[i + 1] = b[i]; } return o; };
const joined = (a, b) => { const o = new Uint8Array(2 * a.length); for (let i = 0; i < a.length; i++) { o[2 * i] = a[i]; o[2 * i + 1] = b[i]; } return o; };
const half = (b, k) => { const o = new Uint8Array(b.length >> 1); for (let i = 0; i < o.length; i++) o[i] = b[2 * i + k]; return o; };
/** Every image the files can make: each as it is, two of one size as the two halves of 16-bit words, each turned, every other byte of each. */
export function* images(files) {
  for (const f of files) yield f.bytes;
  for (const a of files) for (const b of files) if (a !== b && a.bytes.length === b.bytes.length && a.bytes.length <= 1 << 21) yield joined(a.bytes, b.bytes);
  for (const f of files) yield turned(f.bytes);
  for (const f of files) if (f.bytes.length <= 1 << 21) { yield half(f.bytes, 0); yield half(f.bytes, 1); }
}

/** The parts of a Roland or Boss update in MIDI files, in order: [address, bytes]. head: a message from 41h to its 12h; then 4 address bytes, 8 bytes for 7 (the high bits first), sum. */
export function updateParts(files, head) {
  const parts = [];
  for (const { bytes: b } of files) {
    if (b[0] !== 0x4d || b[1] !== 0x54) continue; // MThd
    for (let i = 0; i < b.length - 16; i++) {
      if (b[i] !== head[0] || !head.every((v, k) => b[i + k] === v)) continue;
      const n = i + head.length, end = b.indexOf(0xf7, i), at = b.slice(n, n + 4).reduce((a, v) => a * 128 + v, 0), data = b.subarray(n + 4, end - 1);
      if (end < 0) break;
      const out = [];
      for (let g = 0; g < data.length; g += 8) for (let k = 1; k < 8 && g + k < data.length; k++) out.push(data[g + k] | (((data[g] >> (k - 1)) & 1) << 7));
      parts.push([at, out]); i = end;
    }
  }
  return parts.sort((x, y) => x[0] - y[0]);
}

// ------------------------------------------------------------------ one device's presets
export function firmwarePresets(o) {
  const kind = `${o.id}-firmware-presets`, label = `${o.unit} ${o.what}`, head = Uint8Array.from(`${MAGIC}${o.id}\0`, (c) => c.charCodeAt(0));
  const unsent = o.unsent ?? o.what, why = o.why ?? `The ${o.unit} does not send its ${unsent} over MIDI.`;
  const note = `The ${o.what}, read from a copy of the ${o.unit}'s firmware. ${why} Kept here so the file is opened only once.${o.shipped ? ' Delete this entry to use the values that come with the editor again.' : ''}`;
  const needed = (whole) => (o.needed ? o.needed(whole) : whole);
  let loaded = null, part = null, from = null, shipped;
  const valid = (t) => (t?.length && (!o.size || t.length === o.size) && (o.complete?.(t) ?? true) ? t : null);
  /** All preset data in some images, or null. */
  function search(list, files) {
    try { const image = files && o.join?.(files), t = image && valid(o.find(image)); if (t) return Uint8Array.from(t); } catch { /* not this unit's update */ }
    for (const image of list) { let t = null; try { t = valid(o.find(image)); } catch { /* not this one */ } if (t) return Uint8Array.from(t); }
    return null;
  }
  /** What was kept (or a plain image): all preset data, or null (an entry of another form too). */
  function open(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes);
    return head.every((v, i) => b[i] === v) ? valid(b.slice(head.length)) : search(images([{ bytes: b }]));
  }
  const pack = (t) => { const b = new Uint8Array(head.length + t.length); b.set(head); b.set(t, head.length); return b; };
  const use = (t) => { part = needed(t); loaded = t; o.changed?.(t); };
  const clear = () => { loaded = part = from = null; o.changed?.(null); };
  const kept = async (g) => (g.host?.library && g.entry?.id ? (await g.host.library.list(g.entry.id)).filter((e) => e.kind === kind).sort((a, b) => (b.created ?? 0) - (a.created ?? 0)) : []);

  /** All preset data from files (File objects or { name, bytes }); throws in plain words when they are not in there. */
  async function read(files) {
    let list;
    try { list = await firmwareFiles(files); } catch (err) { throw new Error(`This file could not be opened: ${err.message}`); }
    const t = search(images(list), list);
    if (t) return t;
    const names = files.map((f) => f.name).filter(Boolean).join(', ');
    throw new Error(`${names || 'This file'}: no ${label} in it. Choose ${o.file}, as it is or in a .zip${/\.(rar|7z)$/i.test(names) ? ' (unpack this archive first)' : ''}.`);
  }
  async function load(api) {
    const g = api.g, own = o.shipped ? ' The editor comes with the values it needs; with your firmware it uses those of your version.' : '';
    if (!(await (api.confirm ?? confirmDialog)('Load from firmware', `${why} Choose ${o.file}, as it is or in a .zip.${own} Nothing is sent to the ${o.unit}, and only the presets are kept, in the Branch Library.`, 'Choose file'))) return false;
    const files = await (api.pickFiles ?? pickFiles)(o.accept ?? '', true);
    if (!files?.length) return false;
    const t = await read([...files]);
    use(t);
    if (!g?.demo && g?.host?.library && g.entry?.id) {
      const before = await kept(g);
      await g.host.library.put({ device: g.entry.id, name: label, bytes: pack(t), kind, notes: note });
      for (const e of before) await g.host.library.remove?.(e.id);
      from = g.entry.id;
      g.emit?.('library');
    }
    api.toast?.(`${label} loaded from your firmware.`, 'good');
    api.refresh?.();
    return true;
  }
  /** Open what was kept, with the device; when its entry was deleted, the shipped values are back. */
  async function restore(g) {
    for (const e of await kept(g)) { try { const t = open(Uint8Array.from(e.bytes)); if (t) { use(t); from = g.entry.id; return; } } catch { /* not readable: the next, else the shipped values */ } }
    if (from && from === g.entry?.id) clear();
  }

  return {
    kind, label, note, size: o.size, read, load, restore, open, pack, use, clear, needed,
    /** The user's own tables are in use. */
    get own() { return !!loaded; },
    /** All preset data of the user's own firmware, or null. */
    whole: () => loaded,
    /** The part the editor works with, or null: none shipped and none loaded. */
    tables: () => part ?? (shipped ??= o.shipped?.() ?? null),
    action: {
      get label() { return loaded ? 'Presets of your firmware in use…' : 'Load from firmware…'; },
      get title() { return loaded ? `In use: the ${o.what} of your own firmware, kept in the Branch Library and opened with the device. Another file replaces them.` : `Read the ${o.what} from a copy of the ${o.unit}'s firmware (${o.file}). ${why}`; },
      run: load,
    },
    file: {
      kind, label, accept: o.accept ?? '.bin,.rom', ext: '.bin',
      identify: (bytes) => (open(bytes) ? { name: label, notes: note } : null),
      actions: [{ label: 'Use', title: `Use these ${o.what} in the editor`, run: (api, e) => { const t = open(Uint8Array.from(e.bytes)); if (!t) throw new Error(`No ${label} in this entry.`); use(t); api.toast?.(`${label} in use.`, 'good'); } }],
    },
  };
}

/** Puts the button on the object pages named by key, and the Branch Library entry and its reopening on the definition. */
export function withFirmware(def, fw, keys) {
  for (const obj of def.objects) if (keys.includes(obj.key)) obj.actions = [...(obj.actions ?? []), fw.action];
  const before = def.restore;
  def.files = [...(def.files ?? []), fw.file];
  def.firmware = fw;
  def.restore = async (g) => { await before?.(g); await fw.restore(g); };
  return def;
}
