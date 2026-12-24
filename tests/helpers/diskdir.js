// The browser's folder handles over a real folder on disk (js/core/sample/folder.js), for tests.
import fs from 'node:fs';
import path from 'node:path';

const file = (p) => ({
  kind: 'file', name: path.basename(p),
  async getFile() { const b = await fs.promises.readFile(p); return new File([b], path.basename(p), { lastModified: Math.round(fs.statSync(p).mtimeMs) }); },
  async createWritable() { const parts = []; return { async write(x) { parts.push(Buffer.from(x)); }, async close() { fs.writeFileSync(p, Buffer.concat(parts)); }, async abort() {} }; },
});
export const diskDir = (p) => ({
  kind: 'directory', name: path.basename(p),
  async* entries() { for (const e of fs.readdirSync(p, { withFileTypes: true })) yield [e.name, e.isDirectory() ? diskDir(path.join(p, e.name)) : file(path.join(p, e.name))]; },
  async getDirectoryHandle(n, { create = false } = {}) { const q = path.join(p, n); if (create) fs.mkdirSync(q, { recursive: true }); if (!fs.statSync(q).isDirectory()) throw new Error(n); return diskDir(q); },
  async getFileHandle(n, { create = false } = {}) { const q = path.join(p, n); if (create && !fs.existsSync(q)) fs.writeFileSync(q, ''); if (!fs.statSync(q).isFile()) throw new Error(n); return file(q); },
  async removeEntry(n) { const q = path.join(p, n); if (fs.statSync(q).isDirectory()) fs.rmdirSync(q); else fs.unlinkSync(q); },
});
