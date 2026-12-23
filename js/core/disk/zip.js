// ZIP archives (sound sets are often shipped zipped): the central directory, and each file read on
// demand from a byte source (source.js), stored or deflated (the browser's DecompressionStream).
// ZIP64 records are read too (archives over 4 GB, and those some tools write for any size). Not handled: encrypted entries.

import { BlobSource, SliceSource } from './source.js';

const u16 = (b, p) => b[p] | (b[p + 1] << 8);
const u32 = (b, p) => (b[p] | (b[p + 1] << 8) | (b[p + 2] << 16) | (b[p + 3] << 24)) >>> 0;
const u64 = (b, p) => u32(b, p) + u32(b, p + 4) * 2 ** 32;

export const isZip = (bytes) => bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 3 || bytes[2] === 5) && (bytes[3] === 4 || bytes[3] === 6);

/** {entries: [{name, size, method, encrypted, dir}], read(entry) -> Promise<Uint8Array>, source(entry) -> Promise<a byte source over it>} */
export async function readZip(src) {
  const tailLen = Math.min(src.size, 65557);
  const tail = await src.read(src.size - tailLen, tailLen);
  let e = -1;
  for (let i = tail.length - 22; i >= 0; i--) if (u32(tail, i) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error(`${src.name || 'File'} is not a ZIP archive (no end of central directory).`);
  let count = u16(tail, e + 10);
  let cdSize = u32(tail, e + 12);
  let cdOffset = u32(tail, e + 16);
  if (cdOffset === 0xffffffff || cdSize === 0xffffffff || count === 0xffff) {
    // ZIP64: a locator just before the end record points at the full-size one
    const loc = e >= 20 && u32(tail, e - 20) === 0x07064b50 ? await src.read(u64(tail, e - 12), 56) : null;
    if (loc && u32(loc, 0) === 0x06064b50) { count = u64(loc, 32); cdSize = u64(loc, 40); cdOffset = u64(loc, 48); } else if (cdOffset === 0xffffffff) throw new Error('The ZIP archive is damaged (no ZIP64 end record).');
  }
  const cd = await src.read(cdOffset, cdSize);
  const entries = [];
  for (let p = 0, n = 0; n < count && p + 46 <= cd.length && u32(cd, p) === 0x02014b50; n++) {
    const flags = u16(cd, p + 8);
    const nameLen = u16(cd, p + 28);
    const raw = cd.subarray(p + 46, p + 46 + nameLen);
    const name = flags & 0x800 ? new TextDecoder().decode(raw) : String.fromCharCode(...raw);
    const entry = {
      name, method: u16(cd, p + 10), compSize: u32(cd, p + 20), size: u32(cd, p + 24), local: u32(cd, p + 42),
      encrypted: !!(flags & 1), dir: name.endsWith('/'),
    };
    // ZIP64 extra field (id 1): the values that did not fit, in this order
    for (let x = p + 46 + nameLen, end = x + u16(cd, p + 30); x + 4 <= end; x += 4 + u16(cd, x + 2)) {
      if (u16(cd, x) !== 1) continue;
      let at = x + 4;
      for (const k of ['size', 'compSize', 'local']) if (entry[k] === 0xffffffff && at + 8 <= x + 4 + u16(cd, x + 2)) { entry[k] = u64(cd, at); at += 8; }
    }
    entries.push(entry);
    p += 46 + nameLen + u16(cd, p + 30) + u16(cd, p + 32);
  }
  /** Where an entry's data lies in the archive (checked against its local header). */
  async function place(entry) {
    if (entry.encrypted) throw new Error(`${entry.name} is encrypted.`);
    const lh = await src.read(entry.local, 30);
    if (u32(lh, 0) !== 0x04034b50) throw new Error(`${entry.name}: damaged local header.`);
    if (entry.method !== 0 && entry.method !== 8) throw new Error(`${entry.name}: compression method ${entry.method} is not supported.`);
    return entry.local + 30 + u16(lh, 26) + u16(lh, 28);
  }
  async function read(entry) {
    const data = await src.read(await place(entry), entry.compSize);
    if (entry.method === 0) return data;
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  /** A byte source over an entry (an archive in the archive): stored ones are read in place, deflated ones go through a Blob. */
  async function source(entry) {
    const part = new SliceSource(src, await place(entry), entry.compSize, entry.name);
    if (entry.method === 0) return part;
    let at = 0;
    const pieces = new ReadableStream({
      async pull(c) {
        const b = await part.read(at, 1 << 22);
        at += b.length;
        if (b.length) c.enqueue(b); else c.close();
      },
    });
    return new BlobSource(await new Response(pieces.pipeThrough(new DecompressionStream('deflate-raw'))).blob(), entry.name);
  }
  return { entries, read, source };
}
