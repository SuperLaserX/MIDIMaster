// One folder of sample files on a card or a disk, through the browser's folder handles. Everything stays inside that
// folder: the handles above it are not kept, and a path cannot lead out of it. Only sample files (WAV, AIFF) are ever written,
// moved or deleted; every file written is read back and compared.
//
//   findFolder(picked, ['ROLAND', 'MV', 'SAMPLE'])  the wanted folder from the card itself or any folder on the way to it; null
//   new SampleFolder(handle, { readOnly, medium: 'card' })          .list() .file(path) .write() .move() .remove() .makeFolder() .removeFolder()
//   memoryDir(name, { 'a/b.wav': bytes | Blob })    the same handles over data in memory (demo, tests, a folder only read)
// Paths: 'Drums/Kick.wav', from the folder, with /.

import { AUDIO_FILE } from './file.js';

const low = (s) => s.toLowerCase();
const HIDDEN = (n) => n.startsWith('.') || n === 'System Volume Information' || /\.crswap$/i.test(n);
const missing = (n) => new Error(`${n} is no longer there. Read the folder again.`);
export const dirOf = (p) => p.slice(0, Math.max(0, p.lastIndexOf('/')));
export const nameOf = (p) => p.slice(p.lastIndexOf('/') + 1);
export const joinPath = (d, n) => (d && n ? `${d}/${n}` : d || n);
/** What the FAT format of a card allows in a name. */
export const safeName = (n) => !!n && n.length <= 200 && n !== '.' && n !== '..' && !/[\x00-\x1f"*/:<>?\\|]/.test(n) && !/[. ]$/.test(n) && !/^ /.test(n) && !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(n);

async function entry(dir, name, kind) { for await (const [n, x] of dir.entries()) if (x.kind === kind && low(n) === low(name)) return x; return null; }

export async function findFolder(picked, path) {
  for (let i = 0; i <= path.length; i++) {
    if (i && low(picked.name) !== low(path[i - 1])) continue;
    let d = picked;
    for (const n of path.slice(i)) { d = await entry(d, n, 'directory'); if (!d) break; }
    if (d) return d;
  }
  return null;
}

export class SampleFolder {
  #root;
  constructor(root, { readOnly = false, medium = 'card' } = {}) { this.#root = root; this.readOnly = readOnly; this.medium = medium; }

  /** { files: [{ path, name, dir, size, modified }], folders: [path] }, in the order of their names. */
  async list() {
    const files = []; const folders = [];
    const walk = async (d, at) => {
      for await (const [n, x] of d.entries()) {
        if (HIDDEN(n)) continue;
        const path = joinPath(at, n);
        if (x.kind === 'directory') { folders.push(path); await walk(x, path); } else { const f = await x.getFile(); files.push({ path, name: n, dir: at, size: f.size, modified: f.lastModified ?? 0 }); }
      }
    };
    await walk(this.#root, '');
    const by = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
    return { files: files.sort((a, b) => by(a.dir, b.dir) || by(a.name, b.name)), folders: folders.sort(by) };
  }

  async #dir(path, create = false) {
    let d = this.#root;
    for (const n of path ? path.split('/') : []) {
      if (!safeName(n)) throw new Error(`"${n}" cannot be a folder's name on the ${this.medium}.`);
      const next = await entry(d, n, 'directory');
      if (!next && !create) throw missing(path);
      d = next ?? await d.getDirectoryHandle(n, { create: true });
    }
    return d;
  }
  #change(...paths) {
    if (this.readOnly) throw new Error('This folder was opened for reading only.');
    for (const p of paths) { if (!AUDIO_FILE.test(p)) throw new Error(`${nameOf(p)} is not a sample file: it is left alone.`); if (!safeName(nameOf(p))) throw new Error(`"${nameOf(p)}" cannot be a file's name on the ${this.medium}.`); }
  }
  async exists(path) { try { return !!await entry(await this.#dir(dirOf(path)), nameOf(path), 'file'); } catch { return false; } }
  async file(path) { const f = await entry(await this.#dir(dirOf(path)), nameOf(path), 'file'); if (!f) throw missing(nameOf(path)); return f.getFile(); }
  async read(path) { return new Uint8Array(await (await this.file(path)).arrayBuffer()); }

  /** Write a file and read it back. An existing one is only replaced with replace: true. */
  async write(path, bytes, { replace = false } = {}) {
    this.#change(path);
    const dir = await this.#dir(dirOf(path), true); const old = await entry(dir, nameOf(path), 'file');
    if (old && !replace) throw new Error(`${nameOf(path)} is already there.`);
    const f = old ?? await dir.getFileHandle(nameOf(path), { create: true });
    try {
      const w = await f.createWritable();
      try { await w.write(bytes); await w.close(); } catch (err) { await w.abort?.().catch(() => {}); throw err; }
      const back = new Uint8Array(await (await f.getFile()).arrayBuffer());
      if (back.length !== bytes.length || back.some((b, i) => b !== bytes[i])) throw new Error(`${nameOf(path)} was not copied right. Check the ${this.medium}.`);
    } catch (err) { if (!old) await dir.removeEntry(nameOf(path)).catch(() => {}); throw err; }
  }
  async remove(path) { this.#change(path); const dir = await this.#dir(dirOf(path)); const f = await entry(dir, nameOf(path), 'file'); if (!f) throw missing(nameOf(path)); await dir.removeEntry(f.name); }

  /** Rename or move: a copy, compared, then the old file goes. */
  async move(from, to) {
    this.#change(from, to);
    if (from === to) return;
    const bytes = await this.read(from);
    if (low(from) === low(to)) { // the card holds both names for one file
      const ext = nameOf(to).slice(nameOf(to).lastIndexOf('.')); let tmp; let i = 0;
      do { tmp = joinPath(dirOf(from), `mm-tmp-${i++}${ext}`); } while (await this.exists(tmp));
      await this.write(tmp, bytes); await this.remove(from); await this.write(to, bytes); await this.remove(tmp);
      return;
    }
    await this.write(to, bytes);
    await this.remove(from);
  }

  async makeFolder(path) {
    if (this.readOnly) throw new Error('This folder was opened for reading only.');
    const dir = await this.#dir(dirOf(path)); const n = nameOf(path);
    if (!safeName(n)) throw new Error(`"${n}" cannot be a folder's name on the ${this.medium}.`);
    if (await entry(dir, n, 'directory') || await entry(dir, n, 'file')) throw new Error(`${n} is already there.`);
    await dir.getDirectoryHandle(n, { create: true });
  }
  /** Delete an empty folder. Anything still in it (also a hidden file) keeps it. */
  async removeFolder(path) {
    if (this.readOnly || !path) throw new Error('This folder is kept.');
    const d = await this.#dir(path);
    for await (const [n] of d.entries()) throw new Error(`${nameOf(path)} is not empty (${n}): it is kept.`);
    await (await this.#dir(dirOf(path))).removeEntry(d.name);
  }
}

// ------------------------------------------------------------ handles over data in memory
export function memoryDir(name, files = {}, folders = []) {
  const dir = (dirName) => {
    const map = new Map();
    const d = {
      kind: 'directory', name: dirName,
      async* entries() { yield* [...map.entries()]; },
      async getDirectoryHandle(n, { create = false } = {}) { let x = map.get(n); if (!x && create) map.set(n, x = dir(n)); if (x?.kind !== 'directory') throw new Error(`No folder ${n}`); return x; },
      async getFileHandle(n, { create = false } = {}) { let x = map.get(n); if (!x && create) map.set(n, x = file(n, new Uint8Array(0))); if (x?.kind !== 'file') throw new Error(`No file ${n}`); return x; },
      async removeEntry(n) { if (!map.delete(n)) throw new Error(`No ${n}`); },
      sub(n) { if (!map.has(n)) map.set(n, dir(n)); return map.get(n); },
      put(n, data) { map.set(n, file(n, data)); },
    };
    return d;
  };
  const file = (n, data) => ({
    kind: 'file', name: n,
    async getFile() { return data instanceof Blob ? data : new File([data], n); },
    async createWritable() { const parts = []; return { async write(x) { parts.push(Uint8Array.from(x)); }, async close() { data = new Uint8Array(await new Blob(parts).arrayBuffer()); }, async abort() {} }; },
  });
  const root = dir(name);
  const at = (parts) => parts.reduce((d, n) => d.sub(n), root);
  for (const f of folders) at(f.split('/'));
  for (const [p, data] of Object.entries(files)) { const parts = p.split('/'); at(parts.slice(0, -1)).put(parts.at(-1), data); }
  return root;
}
