// Import files into a Head Library folder from the command line, through the app's own code: importFiles
// (js/core/mainlib/importers.js: the same reading of .syx / .mid / .zip ... as the Head Library page) and MainLibrary
// (js/core/mainlib/store.js: createSub, addPatches), with the folder on disk in place of the browser's folder handle.
// The files written are the ones the page writes; the app picks the new sub-library up from mainlibrary.json the next
// time it opens the library (reload an open app page first, so it does not keep an older list in memory).
//
//   node tools/mainlib_import.mjs <Head Library folder> --sub "<name>" [--device <id>] <file> [<file> ...]
//     a new sub-library <name> (a number is added when the name is taken) with every patch the files hold;
//     --device: the device the files are for (else the only device the patches came from)

import fs from 'node:fs';
import path from 'node:path';
import { MainLibrary, KvStore } from '../js/core/mainlib/store.js';
import { importFiles } from '../js/core/mainlib/importers.js';
import { deviceRef } from '../js/core/mainlib/format.js';
import { getDevice } from '../js/devices/registry.js';

/** A folder on disk with the backend interface the store uses (MemoryFolder / DirFolder). */
export class DiskFolder {
  constructor(root) { this.root = path.resolve(root); this.name = path.basename(this.root); }
  at(p) { const full = path.resolve(this.root, p); if (!full.startsWith(this.root)) throw new Error(`outside the library: ${p}`); return full; }
  async readText(p) { try { return fs.readFileSync(this.at(p), 'utf8'); } catch { return null; } }
  async readBytes(p) { try { return new Uint8Array(fs.readFileSync(this.at(p))); } catch { return null; } }
  async writeText(p, s) { fs.mkdirSync(path.dirname(this.at(p)), { recursive: true }); fs.writeFileSync(this.at(p), String(s)); }
  async writeBytes(p, b) { fs.mkdirSync(path.dirname(this.at(p)), { recursive: true }); fs.writeFileSync(this.at(p), Buffer.from(b)); }
  async remove(p) { fs.rmSync(this.at(p), { force: true }); }
  async removeDir(p) { fs.rmSync(this.at(p), { recursive: true, force: true }); }
  async list(dir) { try { return fs.readdirSync(this.at(dir || '.')); } catch { return []; } }
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (k) => { const i = args.indexOf(k); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v; };
  const subName = opt('--sub');
  const deviceId = opt('--device');
  const [folder, ...files] = args;
  if (!folder || !subName || !files.length) throw new Error('usage: node tools/mainlib_import.mjs <Head Library folder> --sub "<name>" [--device <id>] <file> ...');
  if (!fs.existsSync(path.join(folder, 'mainlibrary.json'))) throw new Error(`${folder} holds no mainlibrary.json`);
  const disk = new DiskFolder(folder);
  const kv = new KvStore(null);
  await kv.set('h:root', disk);
  const lib = await new MainLibrary(kv, { wrap: (h) => h }).load();
  if (lib.state !== 'connected') throw new Error('the library folder did not open');
  const r = await importFiles(files.map((f) => ({ name: path.basename(f), bytes: new Uint8Array(fs.readFileSync(f)) })), { hint: deviceId, device: deviceId });
  for (const row of r.report) if (row.error || row.note) console.log(`${row.file}: ${row.error || row.note}`);
  if (!r.patches.length) throw new Error('the files held no patches');
  const found = [...new Set(r.patches.map((p) => p.device.id).filter((id) => getDevice(id)))];
  const device = deviceRef(getDevice(deviceId || (found.length === 1 ? found[0] : '')));
  const subId = await lib.createSub(subName, { device });
  await lib.addPatches(subId, r.patches, r.samples);
  const sub = lib.subs().find((s) => s.id === subId);
  const where = lib.manifest.sublibraries.find((s) => s.id === subId)?.path;
  console.log(`${r.patches.length} patch(es) into the sub-library "${sub?.name}" (${path.join(disk.root, where || '')})${device ? `, device ${device.model}` : ''}`);
}

main().catch((err) => { console.error(err.message || err); process.exitCode = 1; });
