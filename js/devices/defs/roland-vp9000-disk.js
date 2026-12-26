// The disks of a VP-9000: images of DOS disks (FAT12 / 16 / 32, with or without a partition table; long names), read and changed without
// loading them whole. A change goes into a copy that is made when it is saved: the picked file stays as it was. No DOM.
import { BlobSource, u16le, u32le } from '../../core/disk/source.js';
import { openVolume } from '../../core/disk/image.js';

/** The bytes of a file with changes over them. */
class Patched {
  constructor(src, blob) { this.src = src; this.blob = blob; this.size = src.size; this.pieces = []; } // [{ at, bytes }], sorted, not overlapping
  async read(at, n) {
    const end = Math.min(this.size, at + n); if (end <= at) return new Uint8Array(0); const out = Uint8Array.from(await this.src.read(at, end - at));
    for (const p of this.pieces) { const a = Math.max(at, p.at), b = Math.min(end, p.at + p.bytes.length); if (b > a) out.set(p.bytes.subarray(a - p.at, b - p.at), a - at); } return out;
  }
  write(at, bytes) {
    const end = at + bytes.length, l = []; if (end > this.size) throw new Error('The disk image is not complete.');
    for (const p of this.pieces) { const stop = p.at + p.bytes.length; if (stop <= at || p.at >= end) { l.push(p); continue; } if (p.at < at) l.push({ at: p.at, bytes: p.bytes.subarray(0, at - p.at) }); if (stop > end) l.push({ at: end, bytes: p.bytes.subarray(end - p.at) }); }
    l.push({ at, bytes: Uint8Array.from(bytes) }); this.pieces = l.sort((a, b) => a.at - b.at);
  }
  toBlob() { const l = []; let at = 0; for (const p of this.pieces) { if (p.at > at) l.push(this.blob.slice(at, p.at)); l.push(p.bytes); at = p.at + p.bytes.length; } if (at < this.size) l.push(this.blob.slice(at)); return new Blob(l); }
}
const base = (p) => p.slice(p.lastIndexOf('/') + 1), folder = (p) => p.slice(0, Math.max(0, p.lastIndexOf('/')));
const sum = (s) => { let v = 0; for (const c of s) v = (((v & 1) << 7) | (v >> 1)) + c & 255; return v; };
const w16 = (v) => [v & 255, (v >> 8) & 255], text = (s, n) => Array.from({ length: n }, (_, i) => (s.charCodeAt(i) || 32) & 255);

export class DiskImage {
  static async open(blob, name = blob.name) {
    const src = new BlobSource(blob, name), v = await openVolume(src); if (!v.fat) throw new Error('This is not an image of a DOS disk.');
    const d = new DiskImage(); d.name = name; d.v = v; d.io = v.src = new Patched(src, blob); d.boot = await src.read(v.offset, 512); d.copies = d.boot[16]; return d;
  }
  get changed() { return this.io.pieces.length > 0; }
  blob() { return this.io.toBlob(); }
  /** Every file: [{ path, size }]. */
  async files() { const l = []; for await (const f of this.v.walk()) { l.push({ path: f.path, size: f.entry.size }); if (l.length > 20000) break; } return l; }
  async #at(path, dir = null) { const parts = path.split('/').filter(Boolean); let e = dir; for (const p of parts) { e = (await this.v.list(e)).find((x) => x.name.toLowerCase() === p.toLowerCase()); if (!e) return null; } return e; }
  async read(path) { const e = await this.#at(path); if (!e || e.isDir) throw new Error(`${base(path)} is not on the disk.`); const s = this.v.fileSource(e); return s.read(0, e.size); }
  /** Room for new files, in bytes. */
  get free() { let n = 0; for (let c = 2; c < this.v.clusterCount + 2; c++) if (!this.#get(c)) n++; return n * this.v.clusterSize; }

  #get(c) { const { fat, bits } = this.v; if (bits === 12) { const o = c + (c >> 1), x = fat[o] | (fat[o + 1] << 8); return c & 1 ? x >> 4 : x & 0xfff; } return bits === 16 ? u16le(fat, 2 * c) : u32le(fat, 4 * c) & 0x0fffffff; }
  #set(c, x) {
    const { fat, bits } = this.v; let o, n; if (bits === 12) { o = c + (c >> 1); n = 2; const old = fat[o] | (fat[o + 1] << 8), v = c & 1 ? (old & 15) | (x << 4) : (old & 0xf000) | (x & 0xfff); fat.set(w16(v), o); } else if (bits === 16) { o = 2 * c; n = 2; fat.set(w16(x), o); } else { o = 4 * c; n = 4; const v = ((u32le(fat, o) & 0xf0000000) | (x & 0x0fffffff)) >>> 0; fat.set([...w16(v), ...w16(v >>> 16)], o); }
    this.dirty = this.dirty ? [Math.min(this.dirty[0], o), Math.max(this.dirty[1], o + n)] : [o, o + n];
  }
  #flush() {
    if (!this.dirty) return; const [a, b] = this.dirty; this.dirty = null; for (let k = 0; k < this.copies; k++) this.io.write(this.v.fatOffset + k * this.v.fatBytes + a, this.v.fat.slice(a, b));
    if (this.v.bits === 32) { const s = u16le(this.boot, 48); if (s && s < 0xffff) this.io.write(this.v.offset + s * this.v.bytesPerSector + 488, new Uint8Array(8).fill(255)); } // free clusters: count them again
  }
  #alloc(n) { const l = []; for (let c = 2; c < this.v.clusterCount + 2 && l.length < n; c++) if (!this.#get(c)) l.push(c); if (l.length < n) throw new Error('There is not enough room on the disk.'); l.forEach((c, i) => this.#set(c, l[i + 1] ?? 0x0fffffff)); return l; }
  /** A directory: its bytes and where each 32-byte entry is. */
  async #dir(e) {
    const { v } = this, runs = !e && v.bits !== 32 ? [[v.rootOffset, v.rootBytes]] : v.chain(e ? e.cluster : v.rootCluster).map((c) => [v.clusterOffset(c), v.clusterSize]), raw = []; const spots = [];
    for (const [at, n] of runs) { raw.push(await this.io.read(at, n)); for (let k = 0; k < n; k += 32) spots.push(at + k); }
    const b = new Uint8Array(32 * spots.length); let o = 0; for (const r of raw) { b.set(r, o); o += r.length; } return { b, spots };
  }
  /** The first slot and the number of slots of a file's entry, its long name included. */
  async #slots(dir, name) {
    const { b, spots } = await this.#dir(dir), list = await this.v.list(dir), e = list.find((x) => x.name.toLowerCase() === name.toLowerCase() && !x.isDir); if (!e) return null;
    for (let i = 0; i < spots.length && b[32 * i]; i++) { const a = 32 * i; if (b[a] === 0xe5 || b[a + 11] === 15 || b[a + 11] & 8) continue; const c = u16le(b, a + 26) + (this.v.bits === 32 ? u16le(b, a + 20) * 65536 : 0), short = `${String.fromCharCode(...b.subarray(a, a + 8)).trimEnd()}.${String.fromCharCode(...b.subarray(a + 8, a + 11)).trimEnd()}`.replace(/\.$/, ''); if (c !== e.cluster || short !== e.shortName) continue; let from = i; while (from && b[32 * (from - 1) + 11] === 15 && b[32 * (from - 1)] !== 0xe5) from--; return { e, at: spots.slice(from, i + 1) }; }
    return null;
  }
  async remove(path) {
    const dir = folder(path) ? await this.#at(folder(path)) : null, s = await this.#slots(dir, base(path)); if (!s) return false;
    for (const a of s.at) this.io.write(a, Uint8Array.of(0xe5)); for (const c of s.e.size || s.e.cluster ? this.v.chain(s.e.cluster) : []) this.#set(c, 0); this.#flush(); return true;
  }
  /** Writes a file into a folder that is there ('' = the root); one of the same name is replaced. */
  async put(path, bytes, date = new Date()) {
    const { v } = this, name = base(path), dir = folder(path) ? await this.#at(folder(path)) : null; if (folder(path) && !dir?.isDir) throw new Error(`The folder ${folder(path)} is not on the disk.`);
    const old = await this.#slots(dir, name), room = this.free + (old ? Math.ceil(old.e.size / v.clusterSize) * v.clusterSize : 0); if (bytes.length + v.clusterSize > room) throw new Error('There is not enough room on the disk.'); if (old) await this.remove(path);
    const short = await this.#short(dir, name), ln = short.long ? Math.ceil((name.length + 1) / 13) : 0, need = ln + 1; let d = await this.#dir(dir), at = this.#gap(d, need);
    while (at < 0) { if (!dir && v.bits !== 32) throw new Error('The root folder of the disk is full.'); const last = v.chain(dir ? dir.cluster : v.rootCluster).at(-1), [c] = this.#alloc(1); this.#set(last, c); this.io.write(v.clusterOffset(c), new Uint8Array(v.clusterSize)); d = await this.#dir(dir); at = this.#gap(d, need); }
    const chain = bytes.length ? this.#alloc(Math.ceil(bytes.length / v.clusterSize)) : []; for (let i = 0; i < chain.length;) { let j = i + 1; while (j < chain.length && chain[j] === chain[j - 1] + 1) j++; const full = new Uint8Array((j - i) * v.clusterSize); full.set(bytes.subarray(i * v.clusterSize, j * v.clusterSize)); this.io.write(v.clusterOffset(chain[i]), full); i = j; }
    const c = chain[0] ?? 0, day = ((Math.max(1980, date.getFullYear()) - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(), time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1), n = bytes.length, check = sum(short.bytes), rows = [];
    for (let k = ln; k >= 1; k--) { const u = Array.from({ length: 13 }, (_, i) => { const x = 13 * (k - 1) + i; return x < name.length ? name.charCodeAt(x) : x === name.length ? 0 : 0xffff; }).map(w16); rows.push([k | (k === ln ? 0x40 : 0), ...u.slice(0, 5).flat(), 15, 0, check, ...u.slice(5, 11).flat(), 0, 0, ...u.slice(11).flat()]); }
    rows.push([...short.bytes, 0x20, 0, 0, ...w16(time), ...w16(day), ...w16(day), ...w16(v.bits === 32 ? c >>> 16 : 0), ...w16(time), ...w16(day), ...w16(c), ...w16(n), ...w16(n >>> 16)]);
    rows.forEach((r, i) => this.io.write(d.spots[at + i], Uint8Array.from(r))); this.#flush();
  }
  #gap({ b, spots }, need) { let run = 0, end = false; for (let i = 0; i < spots.length; i++) { if (!b[32 * i]) end = true; run = end || b[32 * i] === 0xe5 ? run + 1 : 0; if (run === need) return i - need + 1; } return -1; }
  /** The 8.3 name beside a long one. */
  async #short(dir, name) {
    const dot = name.lastIndexOf('.'), stem = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot + 1) : '', ok = (s) => /^[A-Z0-9!#$%&'()@^_`{}~-]*$/.test(s); if (stem && stem.length < 9 && ext.length < 4 && ok(stem) && ok(ext)) return { long: false, bytes: [...text(stem, 8), ...text(ext, 3)] };
    const tidy = (s) => s.toUpperCase().replace(/[ .]/g, '').replace(/[^A-Z0-9!#$%&'()@^_`{}~-]/g, '_'), taken = new Set((await this.v.list(dir)).map((e) => e.shortName)), e = tidy(ext).slice(0, 3);
    for (let i = 1; ; i++) { const s = `${tidy(stem).slice(0, 7 - String(i).length)}~${i}`; if (!taken.has(e ? `${s}.${e}` : s)) return { long: true, bytes: [...text(s, 8), ...text(e, 3)] }; }
  }
}
