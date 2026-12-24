// The disk format of Ensoniq's samplers: EPS and EPS-16 PLUS (800 KB floppies), ASR-10 (those and 1.6 MB ones), and larger images of the
// same kind. Blocks of 512 bytes, numbers with the high byte first (docs/devices/samples-as-wav.md):
//   0         nothing (6D B6 ...)
//   1         sizes: sectors at 5, sides 7, tracks 9, blocks 14 (4 bytes); a name at 31, "ID" at 38
//   2         free blocks (4 bytes), version of the OS at 4; "OS" at 28
//   3, 4      the first folder: 39 places of 26 bytes: 0, kind, name (12), blocks (2), blocks in one piece (2), first block (4), 0
//   5 ...     the table: 3 bytes a block, 170 in each: the next block of the file, 1 for its last, 0 for a free one
// Images come as they are (.img) or packed for a PC: .ede (EPS) and .eda (ASR-10) leave out empty blocks, .efe / .efa is one file.

export const BLOCK = 512;
const FAT = 5, PER = 170, PLACES = 39, ENTRY = 26, LAST = 1, HEAD = [0x0d, 0x0a, 0x45, 0x50, 0x53], HEAD_ASR = [0x0d, 0x0a, 0x41, 0x53, 0x52];
export const KIND = { FOLDER: 2, INSTRUMENT: 3, PARENT: 8 };
const KINDS = {
  1: 'EPS OS', 2: 'Folder', 3: 'Instrument', 4: 'EPS bank', 5: 'EPS sequence', 6: 'EPS song', 7: 'SysEx', 8: 'Folder above', 9: 'EPS macro',
  23: 'EPS-16 PLUS bank', 24: 'EPS-16 PLUS effect', 25: 'EPS-16 PLUS sequence', 26: 'EPS-16 PLUS song', 27: 'EPS-16 PLUS OS',
  28: 'ASR-10 sequence', 29: 'ASR-10 song', 30: 'ASR-10 bank', 31: 'ASR-10 audio track', 32: 'ASR-10 OS', 33: 'ASR-10 effect', 34: 'ASR-10 macro',
};
export const kindText = (k) => KINDS[k] ?? `Kind ${k}`;
const u16 = (b, o) => (b[o] << 8) | b[o + 1], u32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const p16 = (b, o, v) => { b[o] = v >> 8; b[o + 1] = v; }, p32 = (b, o, v) => { p16(b, o, v >>> 16); p16(b, o + 2, v & 0xffff); };
const starts = (b, l) => l.every((x, i) => b[i] === x), text = (b, o, n) => String.fromCharCode(...b.subarray(o, o + n));

/** A file as it lies on this computer: { image, packed } for a disk, { file: { kind, name, bytes } } for one packed file. Throws a text for the user. */
export function unpack(b) {
  if (b.length > 1024 && (starts(b, HEAD) || starts(b, HEAD_ASR)) && b.subarray(0, 0xa0).includes(0x1a)) {
    if (/ File:/.test(text(b, 0, 24))) {
      const blocks = u16(b, 0x34); if (!blocks || b.length < BLOCK * (blocks + 1)) throw new Error('The file is not complete.');
      return { file: { kind: b[0x32], name: text(b, 0x12, 12).trimEnd(), bytes: b.slice(BLOCK, BLOCK * (blocks + 1)) } };
    }
    const asr = starts(b, HEAD_ASR), count = asr ? 3200 : 1600, at = asr ? 0x60 : 0xa0, image = new Uint8Array(count * BLOCK); let p = BLOCK;
    for (let i = 0; i < image.length; i += 2) { image[i] = 0x6d; image[i + 1] = 0xb6; }
    for (let i = 0; i < count; i++) if (!((b[at + (i >> 3)] >> (7 - (i & 7))) & 1)) { if (p + BLOCK > b.length) throw new Error('The disk file is not complete.'); image.set(b.subarray(p, p += BLOCK), i * BLOCK); }
    return { image, packed: true };
  }
  if (!isDisk(b)) throw new Error('This is not a disk image of an EPS, EPS-16 PLUS or ASR-10.');
  return { image: b, packed: false };
}
/** Enough of an image to know it: its first six blocks. */
export const isDisk = (b) => b.length >= 6 * BLOCK && text(b, BLOCK + 38, 2) === 'ID' && text(b, 2 * BLOCK + 28, 2) === 'OS' && u32(b, BLOCK + 14) > 16 && u32(b, BLOCK + 14) * BLOCK <= b.length + 64 * BLOCK;

/** An empty disk of 800 KB (1600 blocks) or 1.6 MB (3200), without an OS. */
export function emptyDisk(blocks = 1600, label = 'DISK000') {
  const b = new Uint8Array(blocks * BLOCK), sectors = blocks === 3200 ? 20 : 10, tables = Math.ceil(blocks / PER), used = FAT + tables, put = (o, t) => { for (let i = 0; i < t.length; i++) b[o + i] = t.charCodeAt(i); };
  for (let i = 0; i < b.length; i += 2) { b[i] = 0x6d; b[i + 1] = 0xb6; }
  b.fill(0, BLOCK, used * BLOCK); b.set([0, 0x80, 1, 0, 0, sectors, 0, 2, 0, 80, 0, 0, 2, 0], BLOCK); p32(b, BLOCK + 14, blocks); b.set([0x1e, 2], BLOCK + 18); b[BLOCK + 30] = 0xff; put(BLOCK + 31, `${label.slice(0, 7).padEnd(7)}ID`);
  p32(b, 2 * BLOCK, blocks - used); put(2 * BLOCK + 28, 'OS'); put(5 * BLOCK - 2, 'DR'); for (let i = FAT; i < used; i++) put((i + 1) * BLOCK - 2, 'FB');
  const d = new EnsoniqDisk(b); for (let i = 0; i < used; i++) d.link(i, LAST); return d;
}

/** A disk image in memory. Reading changes nothing; write() changes the bytes given. */
export class EnsoniqDisk {
  constructor(image) { this.b = image; this.blocks = Math.min(u32(image, BLOCK + 14), Math.floor(image.length / BLOCK)); this.label = text(image, BLOCK + 31, 7).replace(/[^ -~]/g, '').trim(); }
  next(n) { return (this.b[(FAT + Math.floor(n / PER)) * BLOCK + (n % PER) * 3] << 16) | u16(this.b, (FAT + Math.floor(n / PER)) * BLOCK + (n % PER) * 3 + 1); }
  link(n, v) { const o = (FAT + Math.floor(n / PER)) * BLOCK + (n % PER) * 3; this.b[o] = v >> 16; p16(this.b, o + 1, v & 0xffff); }
  get free() { return u32(this.b, 2 * BLOCK); }
  /** The files of a folder (its first block): [{ at, kind, name, blocks, first }]. at: where the entry stands in the image. */
  list(folder = 3) {
    const out = [];
    for (let i = 0; i < PLACES; i++) {
      const at = folder * BLOCK + i * ENTRY, b = this.b; if (!b[at + 1] || at + ENTRY > b.length) continue;
      out.push({ at, place: i, kind: b[at + 1], name: text(b, at + 2, 12).replace(/[^ -~]/g, ' ').trimEnd(), blocks: u16(b, at + 14), first: u32(b, at + 18) });
    }
    return out;
  }
  /** Every file with the folders it is in: [{ ...entry, folders: [names] }]. */
  walk(folder = 3, folders = [], seen = new Set([3])) {
    return this.list(folder).flatMap((e) => (e.kind === KIND.FOLDER && !seen.has(e.first) && e.first < this.blocks ? [{ ...e, folders }, ...this.walk(e.first, [...folders, e.name], seen.add(e.first))] : [{ ...e, folders }]));
  }
  /** The blocks of a file, or null where its chain is broken. */
  chain(e) {
    const out = [], seen = new Set(); let n = e.first;
    for (let i = 0; i < e.blocks; i++) { if (n < FAT || n >= this.blocks || seen.has(n)) return null; seen.add(n); out.push(n); n = this.next(n); }
    return out;
  }
  read(e) { const c = this.chain(e); if (!c) return null; const o = new Uint8Array(c.length * BLOCK); c.forEach((n, i) => o.set(this.b.subarray(n * BLOCK, n * BLOCK + BLOCK), i * BLOCK)); return o; }
  /** A new file in a folder. */
  add(kind, name, bytes, folder = 3) {
    const b = this.b, at = Array.from({ length: PLACES }, (_, i) => folder * BLOCK + ENTRY * i).find((o) => !b[o + 1]); if (at === undefined) throw new Error('The folder is full.');
    let first = FAT + Math.ceil(this.blocks / PER); while (first < this.blocks && this.next(first)) first++; if (first >= this.blocks) throw new Error('The disk is full.');
    this.link(first, LAST); b.fill(0, at, at + ENTRY); b[at + 1] = kind; for (let i = 0; i < 12; i++) b[at + 2 + i] = name.charCodeAt(i) || 32; p16(b, at + 14, 1); p16(b, at + 16, 1); p32(b, at + 18, first); p32(b, 2 * BLOCK, Math.max(0, this.free - 1));
    const full = new Uint8Array(Math.ceil(bytes.length / BLOCK) * BLOCK); full.set(bytes); return this.write(this.list(folder).find((e) => e.at === at), full);
  }
  /** Put other bytes (whole blocks) in the place of a file; it can get longer or shorter. Throws when the disk has no room. */
  write(e, bytes) {
    const c = this.chain(e), want = bytes.length / BLOCK; if (!c || !Number.isInteger(want) || want < 1 || want > 0xffff) throw new Error(`"${e.name}" cannot be written.`);
    if (want > c.length) {
      const top = FAT + Math.ceil(this.blocks / PER), found = []; for (let n = top; n < this.blocks && found.length < want - c.length; n++) if (!this.next(n)) found.push(n);
      if (found.length < want - c.length) throw new Error(`The disk is full: "${e.name}" needs ${want - c.length - found.length} blocks more (${Math.ceil((want - c.length - found.length) / 2)} KB).`);
      c.push(...found);
    }
    const gone = c.splice(want); if (want !== e.blocks) {
      c.forEach((n, i) => this.link(n, c[i + 1] ?? LAST)); gone.forEach((n) => this.link(n, 0)); let run = 1; while (run < c.length && c[run] === c[run - 1] + 1) run++;
      p32(this.b, 2 * BLOCK, Math.max(0, this.free + e.blocks - want)); p16(this.b, e.at + 14, want); p16(this.b, e.at + 16, run); e.blocks = want;
    }
    c.forEach((n, i) => this.b.set(bytes.subarray(i * BLOCK, (i + 1) * BLOCK), n * BLOCK)); return e;
  }
}
