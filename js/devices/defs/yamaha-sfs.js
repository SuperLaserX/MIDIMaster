// The file system of the hard disks and CD-ROMs of Yamaha's A3000, A4000, A5000 and SU700 ("SFS"). Sector 0 (a copy in 1) lists up to 8 partitions of
// at most 1 GB. A partition: its head (a copy one cluster later), a map of the used clusters twice, the table of nodes, then the clusters. A node is a file or a
// folder: the clusters it has, in up to 4 pieces; with more, a chain of clusters lists them. The first folder holds a folder for each volume. All numbers have the
// high byte first. The way the units' own OS writes it, proved with disks of the OS and disks made here (docs/devices/yamaha-a4000.md).
import { BlobSource, SectorSource } from '../../core/disk/source.js';
import { detectRawSectors } from '../../core/disk/image.js';

const HEAD = 512, NODE = 72, ENTRY = 32, CLUSTER = 1024, NODES = 5000, GB = 0x40000000, MAX = 8, ROOT = 1, FILE = 0x9e, STREAM = 0xbe, FOLDER = 0x94, PIECES = 4;
const u16 = (b, o) => b[o] << 8 | b[o + 1], u32 = (b, o) => (b[o] * 0x1000000 + (b[o + 1] << 16 | b[o + 2] << 8 | b[o + 3])) >>> 0;
const p16 = (b, o, v) => { b[o] = v >> 8; b[o + 1] = v; }, p32 = (b, o, v) => { b[o] = v >>> 24; b[o + 1] = v >>> 16; b[o + 2] = v >>> 8; b[o + 3] = v; };
const text = (b, o, n) => { let s = ''; for (let i = o; i < o + n && b[i]; i++) s += String.fromCharCode(b[i]); return s; }, put = (b, o, s) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i) & 255; };
const pad = (s, n = 16) => String(s).slice(0, n).padEnd(n), isHead = (b) => b.length >= HEAD && text(b, 0, 6) === 'YAMAHA' && [512, 1024, 2048].includes(u32(b, 0x9c));

/** An image with changes over it: the image itself is never written, and large ones stay on the disk of the computer. */
export class Overlay {
  constructor(source, blob = null) { this.source = source; this.blob = blob; this.size = source.size; this.name = source.name; this.over = new Map(); }
  async read(at, n) {
    const b = await this.source.read(at, n), end = at + b.length; if (!this.over.size) return b; const out = b.slice(); for (let s = Math.floor(at / HEAD); s * HEAD < end; s++) { const p = this.over.get(s); if (!p) continue; const from = Math.max(at, s * HEAD), to = Math.min(end, (s + 1) * HEAD); out.set(p.subarray(from - s * HEAD, to - s * HEAD), from - at); } return out;
  }
  /** Whole sectors of 512 bytes. */
  write(at, b) { if (at % HEAD || b.length % HEAD) throw new Error('Whole sectors only.'); if (at + b.length > this.size) throw new Error('The place is outside the image.'); for (let i = 0; i < b.length; i += HEAD) this.over.set((at + i) / HEAD, b.slice(i, i + HEAD)); }
  /** The changed image. */
  toBlob() {
    const parts = [], l = [...this.over.keys()].sort((a, b) => a - b); let at = 0; for (let i = 0; i < l.length;) { let k = i; while (l[k + 1] === l[k] + 1) k++; if (l[i] * HEAD > at) parts.push(this.blob.slice(at, l[i] * HEAD)); const run = new Uint8Array((k - i + 1) * HEAD); for (let j = i; j <= k; j++) run.set(this.over.get(l[j]), (j - i) * HEAD); parts.push(run); at = (l[k] + 1) * HEAD; i = k + 1; }
    if (at < this.size) parts.push(this.blob.slice(at, this.size)); return new Blob(parts, { type: 'application/octet-stream' });
  }
}

/** One partition. */
export class Partition {
  constructor(source, start, size, sector) { Object.assign(this, { source, start, size, sector }); }
  async open() {
    let h = await this.source.read(this.start, HEAD); if (text(h, 0, 6) !== 'YAMAHA') { for (const k of [1024, 4096]) { h = await this.source.read(this.start + k, HEAD); if (text(h, 0, 6) === 'YAMAHA') break; } if (text(h, 0, 6) !== 'YAMAHA') throw new Error('This partition has no head.'); }
    this.name = text(h, 0x40, 64).trimEnd(); this.group = u32(h, 0x84); this.cluster = u32(h, 0x80) * this.sector; this.clusters = u32(h, 0x90); [this.map1, this.map2, this.nodes, this.table] = [0x98, 0x9c, 0xa0, 0xa4].map((o) => u32(h, o)); this.first = this.table + u32(h, 0xa8); this.per = Math.floor(this.cluster / NODE);
    if (!this.cluster || this.cluster > 0x10000 || this.per < 1 || this.first > this.clusters || this.clusters * this.cluster > this.size || (this.first - this.table) * this.per < this.nodes) throw new Error('The head of this partition is damaged.');
    this.map = await this.at(this.map1, Math.ceil(this.clusters / 8)); this.nodeBytes = await this.at(this.table, (this.first - this.table) * this.cluster); this.touched = new Set(); this.low = this.first; return this;
  }
  at(cluster, n) { return this.source.read(this.start + cluster * this.cluster, n); }
  place(i) { if (!(i >= 0 && i < this.nodes)) throw new Error('A folder points outside the disk.'); return Math.floor(i / this.per) * this.cluster + i % this.per * NODE; }
  node(i) { const b = this.nodeBytes, o = this.place(i); return { i, count: u16(b, o), clusters: u32(b, o + 2), size: u32(b, o + 6), list: u32(b, o + 10), used: !!(b[o + 0x42] & 0x80), folder: text(b, o + 0x43, 3) === 'dir', links: u16(b, o + 0x46), pieces: [0, 1, 2, 3].map((k) => [0, 4, 8].map((x) => u32(b, o + 10 + 12 * k + x))) }; }
  /** The pieces of a node as [first cluster, clusters, bytes]; chain: the clusters of its list. */
  async pieces(n, chain = []) {
    if (n.count <= PIECES) return n.pieces.slice(0, n.count); const out = [], seen = new Set(); for (let c = n.list; c && out.length < n.count;) { if (seen.has(c) || c >= this.clusters) break; seen.add(c); chain.push(c); const b = await this.at(c, this.cluster), k = Math.min(u32(b, 0), Math.floor((this.cluster - 12) / 12)); for (let i = 0; i < k; i++) out.push([0, 4, 8].map((x) => u32(b, 12 + 12 * i + x))); c = u32(b, 8); }
    if (out.length < n.count) throw new Error('The list of its pieces is damaged.'); return out.slice(0, n.count);
  }
  async bytes(i) {
    const n = this.node(i), out = new Uint8Array(Math.min(n.size, this.size)); let at = 0; for (const [c, k, bytes] of await this.pieces(n)) { const len = Math.min(bytes, k * this.cluster, n.size - at); if (c + k > this.clusters) throw new Error('It points outside the disk.'); out.set(await this.at(c, len), at); at += len; }
    if (at < n.size) throw new Error('A part of it is missing.'); return out;
  }
  /** What a folder holds: [{ name, node }]. */
  async list(i) { const b = await this.bytes(i), out = []; for (let o = 0; o + 8 <= b.length;) { const len = u16(b, o); if (len < 8) break; const name = text(b, o + 8, Math.max(0, u16(b, o + 2) - 1)), node = u32(b, o + 4); if (name && name !== '.' && name !== '..') out.push({ name, node }); o += len; } return out; }
  /** The volumes: [{ name, node }]. */
  async volumes() { return (await this.list(ROOT)).filter((e) => { const n = this.node(e.node); return n.used && n.folder && e.name !== 'PRF3'; }).map((e) => ({ name: e.name.trimEnd(), node: e.node })); }
  /** The files of the folders in a folder: [{ folder, name, bytes }], and the ones that cannot be read. loose: also the files beside those folders (folder ''). */
  async files(node, loose = false) {
    const files = [], bad = [], take = async (folder, e) => { try { files.push({ folder, name: e.name, bytes: await this.bytes(e.node) }); } catch (err) { bad.push([e.name.trimEnd(), err.message]); } };
    for (const f of await this.list(node)) if (this.node(f.node).folder) for (const e of await this.list(f.node)) await take(f.name, e); else if (loose) await take('', f); return { files, bad };
  }
  /** Its settings files (folder PRF3 beside the volumes). */
  async settings() { const e = (await this.list(ROOT)).find((x) => x.name === 'PRF3'); if (!e) return []; const out = []; for (const f of await this.list(e.node)) out.push({ folder: 'PRF3', name: f.name, bytes: await this.bytes(f.node) }); return out; }
  taken(c) { return this.map[c >> 3] >> (7 - (c & 7)) & 1; }
  mark(c, n, on) { for (let i = c; i < c + n; i++) { const m = 0x80 >> (i & 7); if (on) this.map[i >> 3] |= m; else { this.map[i >> 3] &= ~m; if (i < this.low) this.low = i; } } }
  get free() { let n = 0; for (let c = this.first; c < this.clusters; c++) if (!this.taken(c)) n++; return n * this.cluster; }

  // ---- writing: whole folders and files, then flush()
  async writeAt(cluster, b) { const n = Math.ceil(b.length / this.sector) * this.sector, x = new Uint8Array(n); x.set(b); this.source.write(this.start + cluster * this.cluster, x); }
  /** Free places for so many clusters: one piece where there is one, else the longest first. group: only whole groups of so many clusters. */
  room(n, group = 1) {
    if (group > 1) return this.groups(Math.ceil(n / group) * group, group);
    const runs = []; while (this.low < this.clusters && this.taken(this.low)) this.low++; for (let c = this.low; c < this.clusters;) { if (this.taken(c)) { c++; continue; } let e = c; while (e < this.clusters && !this.taken(e) && e - c < n) e++; if (e - c >= n) { this.mark(c, n, true); return [[c, n]]; } runs.push([c, e - c]); c = e; }
    const out = []; let left = n; for (const [c, k] of runs.sort((a, b) => b[1] - a[1])) { const take = Math.min(k, left); out.push([c, take]); left -= take; if (!left) break; } if (left) throw new Error('This partition is full.'); for (const [c, k] of out) this.mark(c, k, true); return out;
  }
  groups(n, group) {
    const free = (c) => { for (let i = c; i < c + group; i++) if (i >= this.clusters || this.taken(i)) return false; return true; }, runs = []; for (let c = Math.ceil(this.first / group) * group; c < this.clusters;) { if (!free(c)) { c += group; continue; } let e = c + group; while (e - c < n && free(e)) e += group; if (e - c >= n) { this.mark(c, n, true); return [[c, n]]; } runs.push([c, e - c]); c = e; }
    const out = []; let left = n; for (const [c, k] of runs.sort((a, b) => b[1] - a[1])) { const take = Math.min(k, left); out.push([c, take]); left -= take; if (!left) break; } if (left) throw new Error('This partition is full.'); for (const [c, k] of out) this.mark(c, k, true); return out;
  }
  newNode() { for (let i = 3; i < this.nodes; i++) if (!(this.nodeBytes[this.place(i) + 0x42] & 0x80)) { this.setNode(i, []); return i; } throw new Error('This partition holds no more files.'); }
  setNode(i, pieces, { size = 0, folder = false, links = 1, list = 0, stream = false } = {}) {
    const b = this.nodeBytes, o = this.place(i); b.fill(0, o, o + NODE); p16(b, o, pieces.length); p32(b, o + 2, pieces.reduce((a, x) => a + x[1], 0)); p32(b, o + 6, size); if (list) p32(b, o + 10, list); else pieces.forEach((x, k) => x.forEach((v, j) => p32(b, o + 10 + 12 * k + 4 * j, v)));
    b.fill(255, o + 0x3a, o + 0x42); b[o + 0x42] = folder ? FOLDER : stream ? STREAM : FILE; if (folder) put(b, o + 0x43, 'dir'); p16(b, o + 0x46, links); this.touched.add(Math.floor(i / this.per));
  }
  /** Writes what a node holds; what it had before must be free already. */
  async fill(i, bytes, o = {}) {
    const runs = this.room(Math.max(2, Math.ceil(bytes.length / this.cluster)), o.stream ? this.group : 1), pieces = []; let at = 0; for (const [c, k] of runs) { const n = Math.min(bytes.length - at, k * this.cluster); if (n) await this.writeAt(c, bytes.subarray(at, at + n)); pieces.push([c, k, n]); at += n; }
    let list = 0; if (pieces.length > PIECES) { const per = Math.floor((this.cluster - 24) / 12) + 1, l = []; for (let k = 0; k < pieces.length; k += per) l.push(pieces.slice(k, k + per)); const at2 = l.map(() => this.room(1)[0][0]); list = at2[0]; for (const [k, x] of l.entries()) { const b = new Uint8Array(this.cluster); p32(b, 0, x.length); p32(b, 4, at2[k - 1] ?? 0); p32(b, 8, at2[k + 1] ?? 0); x.forEach((y, j) => y.forEach((v, q) => p32(b, 12 + 12 * j + 4 * q, v))); await this.writeAt(at2[k], b); } }
    this.setNode(i, pieces, { ...o, size: bytes.length, list });
  }
  async release(i) { const n = this.node(i), chain = []; for (const [c, k] of await this.pieces(n, chain)) this.mark(c, k, false); for (const c of chain) this.mark(c, 1, false); }
  /** Takes a node away with all it holds. */
  async remove(i) { if (this.node(i).folder) for (const e of await this.list(i)) await this.remove(e.node); await this.release(i); const o = this.place(i); this.nodeBytes.fill(0, o, o + NODE); this.touched.add(Math.floor(i / this.per)); }
  /** Writes a folder's list. entries: [{ name, node }]. */
  async writeFolder(i, up, entries, fresh = false) {
    const l = [{ name: '.', node: i }, { name: '..', node: up }, ...entries], b = new Uint8Array(l.length * ENTRY); l.forEach((e, k) => { const o = k * ENTRY; p16(b, o, ENTRY); p16(b, o + 2, e.name.length + 1); p32(b, o + 4, e.node); put(b, o + 8, e.name.slice(0, 23)); });
    if (!fresh) await this.release(i); await this.fill(i, b, { folder: true, links: 2 + entries.filter((e) => this.node(e.node).folder).length });
  }
  async addFiles(up, files) { const out = []; for (const f of files) { const node = this.newNode(); await this.fill(node, f.bytes, { stream: f.stream }); out.push({ name: f.folder === '' ? f.name : pad(f.name), node }); } return out; }
  /** The first folder with `make()`'s entry in place of the one of that name (or new at the end). */
  async replace(name, make) { let l = await this.list(ROOT); const old = l.find((e) => e.name.trimEnd() === name.trimEnd()); if (old) { await this.remove(old.node); l = l.filter((e) => e !== old); } const node = this.newNode(); this.setNode(node, [], { folder: true }); await make(node); l.push({ name, node }); await this.writeFolder(ROOT, ROOT, l); }
  /** Puts a volume on the partition; one of the same name is replaced. files: [{ folder ('': beside the folders), name, bytes, stream (sound the SU700 plays from the disk) }]. */
  async putVolume(name, files, folders = [...new Set(files.map((f) => f.folder).filter(Boolean))]) {
    await this.replace(pad(name), async (node) => { const l = []; for (const f of folders) { const k = this.newNode(); this.setNode(k, [], { folder: true }); l.push({ name: f, node: k }); } for (const e of l) await this.writeFolder(e.node, node, await this.addFiles(e.node, files.filter((f) => f.folder === e.name)), true); await this.writeFolder(node, ROOT, [...l, ...await this.addFiles(node, files.filter((f) => !f.folder))], true); });
  }
  async putSettings(file) { const keep = (await this.settings()).filter((f) => f.name.trimEnd() !== file.name.trimEnd()); await this.replace('PRF3', async (node) => this.writeFolder(node, ROOT, await this.addFiles(node, [...keep, file]), true)); }
  /** The map and the nodes go to the image. */
  async flush() {
    const m = new Uint8Array(Math.ceil(this.map.length / this.cluster) * this.cluster); m.set(this.map); for (const at of [this.map1, this.map2]) await this.writeAt(at, m); for (const k of this.touched) await this.writeAt(this.table + k, this.nodeBytes.subarray(k * this.cluster, (k + 1) * this.cluster)); this.touched.clear();
  }
}

/** Opens the image of a disk of this kind: { source, partitions, blob }; null when it is something else. */
export async function openDisk(blob, name = blob.name) {
  let src = new BlobSource(blob, name), raw = await detectRawSectors(src); if (raw) src = new SectorSource(src, raw, name); let h = null; for (const at of [0, 512, 2048]) { const b = await src.read(at, HEAD); if (isHead(b)) { h = b; break; } } if (!h) return null;
  const sector = u32(h, 0x9c), source = new Overlay(src, raw ? null : blob), partitions = [], bad = []; for (let i = 0; i < MAX; i++) { const a = u32(h, 0xa8 + 8 * i), n = u32(h, 0xac + 8 * i); if (!a || !n) break; const p = new Partition(source, a * sector, n * sector, sector); try { await p.open(); partitions.push(p); } catch (e) { bad.push([`Partition ${i + 1}`, e.message]); } }
  return { source, partitions, bad, name, writable: !raw };
}

/** An empty disk of so many bytes, as the unit formats it. cluster: 1024 on the A series, 4096 on the SU700. -> Blob. */
export function newDisk(size, names = ['New Partition'], { stamp = Math.floor(Date.now() / 1000), cluster = CLUSTER } = {}) {
  const sec = cluster / HEAD;
  const sectors = Math.floor(size / HEAD), n = names.length, each = Math.min(Math.floor((sectors - 2) / n), GB / HEAD - 1); if (n > MAX || each < 4096) throw new Error('This size does not work for a disk of the unit.');
  const b = new Uint8Array(HEAD); put(b, 0, 'YAMAHA_dev3'); [[0x80, 0x10000], [0x84, 0x320000], [0x88, 0x155], [0x8c, 0x1d840000], [0x94, 0x10000], [0x98, 0x1d0000], [0x9c, HEAD], [0xa0, sectors]].forEach(([o, v]) => p32(b, o, v)); const chunks = [], add = (at, x) => chunks.push([at, x]);
  names.forEach((name, i) => {
    const start = 3 + i * each, len = each - 1; p32(b, 0xa8 + 8 * i, start); p32(b, 0xac + 8 * i, len); const id = new Uint8Array(HEAD); put(id, 0, ((stamp & 0xffffff) * 256 + i).toString(16).padStart(8, '0')); add(start - 1, id);
    const clusters = Math.floor(len * HEAD / cluster), maps = Math.ceil(clusters / (8 * cluster)), per = Math.floor(cluster / NODE), table = Math.ceil(NODES / per), at = 2 + 2 * maps, first = at + table, log = 4096 / cluster, h = new Uint8Array(HEAD); put(h, 0, 'YAMAHA_dev3'); put(h, 0x40, pad(name));
    [[0x80, sec], [0x84, cluster > CLUSTER ? 16384 / cluster : 200], [0x88, 0xffffffff], [0x8c, 0xffffffff], [0x90, clusters], [0x94, 2], [0x98, 2], [0x9c, 2 + maps], [0xa0, table * per], [0xa4, at], [0xa8, table]].forEach(([o, v]) => p32(h, o, v)); add(start, h); add(start + sec, h);
    const map = new Uint8Array(maps * cluster), use = (c, k) => { for (let x = c; x < c + k; x++) map[x >> 3] |= 0x80 >> (x & 7); }; use(first, log + 2); add(start + 2 * sec, map); add(start + (2 + maps) * sec, map);
    const t = new Uint8Array(cluster), node = (k, pieces, clus, size, flag, links) => { const o = k * NODE; if (pieces) { p16(t, o, 1); p32(t, o + 2, clus); p32(t, o + 6, size); [pieces, clus, size].forEach((v, j) => p32(t, o + 10 + 4 * j, v)); } t.fill(255, o + 0x3a, o + 0x42); t[o + 0x42] = 0x94; if (flag) put(t, o + 0x43, 'dir'); p16(t, o + 0x46, links); };
    node(0, first, log, 4096, false, 1); node(1, first + log, 2, 4 * ENTRY, true, 2); node(2, 0, 0, 0, false, 1); add(start + sec * at, t);
    const root = new Uint8Array(HEAD); [['.', 1], ['..', 1], ['sfserrlog', 2], ['sfserram', 0]].forEach(([s, k], j) => { const o = j * ENTRY; p16(root, o, ENTRY); p16(root, o + 2, s.length + 1); p32(root, o + 4, k); put(root, o + 8, s); }); add(start + sec * (first + log), root);
  });
  add(0, b); add(1, b); const parts = []; let at = 0; const gap = (k) => { for (; k > 0; k -= 32768) parts.push(ZERO.subarray(0, Math.min(k, 32768) * HEAD)); }; for (const [s, x] of chunks.sort((a, c) => a[0] - c[0])) { gap(s - at); parts.push(x); at = s + x.length / HEAD; } gap(sectors - at); return new Blob(parts, { type: 'application/octet-stream' });
}
const ZERO = new Uint8Array(32768 * HEAD);
