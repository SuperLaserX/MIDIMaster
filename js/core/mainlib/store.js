// Head Library storage. The library's home is a folder the user picks (File System Access API);
// a key-value cache (IndexedDB) mirrors its JSON so it opens before folder access is confirmed,
// and holds every write made while the folder is not reachable ("pending"), which is written to
// the folder once access is back. Before a folder is chosen everything lives in the cache.
//
// Layout (see format.js): mainlibrary.json at the root; one folder per sub-library holding
// sublibrary.json, patches/<id>.json and samples/<id>.wav + .json. A sub-library registered from
// another folder keeps its own folder handle ("external").

import { MAIN_FORMAT, VERSION, makeSub, indexRow, fileName, isPatch } from './format.js';
import { CATEGORY_LABEL, storedCategory } from './categories.js';
import { setUserEquivalents, cleanGroups, aliasesDoc } from './aliases.js';
import { setSavedMappings, cleanPairs, mappingsDoc, pairKey } from './mappings.js';

// The user's equivalents (aliases.js) live in aliases.json at the library folder's root; the cache
// keeps a copy under 'aliases' ({doc, pending}), the only copy before a folder is chosen.
const ALIASES = 'aliases.json';
// The saved maps of translations (mappings.js) the same way: mappings.json, cache key 'mappings'.
const MAPPINGS = 'mappings.json';
const groupKey = (g) => `${g.kind}|${g.id || ''}|${g.names.map((n) => n.toLowerCase()).sort().join('|')}`;
/** Groups of a and b without repeats (a first). */
export function mergeGroups(a, b) {
  const seen = new Set();
  return cleanGroups([...(a || []), ...(b || [])]).filter((g) => { const k = groupKey(g); if (seen.has(k)) return false; seen.add(k); return true; });
}

// ------------------------------------------------------------------ folder backends
// A backend is a folder: readText/writeText/readBytes/writeBytes/remove/list(dir).

/** A folder in memory (tests). */
export class MemoryFolder {
  constructor() { this.files = new Map(); }
  async readText(p) { const v = this.files.get(p); return v === undefined ? null : typeof v === 'string' ? v : new TextDecoder().decode(v); }
  async writeText(p, s) { this.files.set(p, String(s)); }
  async readBytes(p) { const v = this.files.get(p); return v === undefined ? null : typeof v === 'string' ? new TextEncoder().encode(v) : v; }
  async writeBytes(p, b) { this.files.set(p, Uint8Array.from(b)); }
  async remove(p) { this.files.delete(p); }
  async removeDir(dir) { for (const k of [...this.files.keys()]) if (k.startsWith(`${dir}/`)) this.files.delete(k); }
  async list(dir) {
    const pre = dir ? `${dir}/` : '';
    return [...new Set([...this.files.keys()].filter((k) => k.startsWith(pre)).map((k) => k.slice(pre.length).split('/')[0]))];
  }
}

/** A real folder (FileSystemDirectoryHandle). */
export class DirFolder {
  constructor(handle) { this.handle = handle; }
  async dir(parts, create) {
    let d = this.handle;
    for (const part of parts) d = await d.getDirectoryHandle(part, { create });
    return d;
  }
  async file(path, create) {
    const parts = path.split('/');
    const name = parts.pop();
    const d = await this.dir(parts, create);
    return d.getFileHandle(name, { create });
  }
  async readText(p) { try { return await (await (await this.file(p, false)).getFile()).text(); } catch { return null; } }
  async readBytes(p) { try { return new Uint8Array(await (await (await this.file(p, false)).getFile()).arrayBuffer()); } catch { return null; } }
  async write(p, data) { const w = await (await this.file(p, true)).createWritable(); await w.write(data); await w.close(); }
  async writeText(p, s) { await this.write(p, s); }
  async writeBytes(p, b) { await this.write(p, b); }
  async remove(p) {
    const parts = p.split('/');
    const name = parts.pop();
    try { await (await this.dir(parts, false)).removeEntry(name); } catch { /* already gone */ }
  }
  async removeDir(path) {
    const parts = path.split('/');
    const name = parts.pop();
    try { await (await this.dir(parts, false)).removeEntry(name, { recursive: true }); } catch { /* already gone */ }
  }
  async list(dirPath) {
    const out = [];
    try { for await (const [name] of (await this.dir(dirPath ? dirPath.split('/') : [], false)).entries()) out.push(name); } catch { /* no folder */ }
    return out;
  }
  async permission(request = false) {
    const opts = { mode: 'readwrite' };
    if (!this.handle.queryPermission) return 'granted';
    let state = await this.handle.queryPermission(opts);
    if (state === 'prompt' && request) state = await this.handle.requestPermission(opts);
    return state;
  }
}

// ------------------------------------------------------------------ cache (key-value)
/** Key-value store over IndexedDB 'mainlib' (or a Map for tests). */
export class KvStore {
  constructor(db = null) { this.db = db; this.map = new Map(); }
  async op(mode, fn) {
    if (!this.db) return fn(null);
    return new Promise((resolve, reject) => {
      const t = this.db.transaction('mainlib', mode);
      const s = t.objectStore('mainlib');
      let out;
      Promise.resolve(fn(s)).then((r) => { out = r; });
      t.oncomplete = () => resolve(out);
      t.onerror = () => reject(t.error);
    });
  }
  async get(k) { return this.op('readonly', (s) => (s ? new Promise((r) => { const q = s.get(k); q.onsuccess = () => r(q.result); q.onerror = () => r(undefined); }) : this.map.get(k))); }
  async set(k, v) { return this.op('readwrite', (s) => { if (s) s.put(v, k); else this.map.set(k, v); }); }
  async delete(k) { return this.op('readwrite', (s) => { if (s) s.delete(k); else this.map.delete(k); }); }
  async keys(prefix = '') {
    return this.op('readonly', (s) => (s
      ? new Promise((r) => { const q = s.getAllKeys(); q.onsuccess = () => r(q.result.filter((k) => String(k).startsWith(prefix))); q.onerror = () => r([]); })
      : [...this.map.keys()].filter((k) => String(k).startsWith(prefix))));
  }
}

/**
 * A sub-library's folder seen through the cache. Writes go to the cache and, when the folder is
 * reachable, to the folder; otherwise they are kept as pending. Sample audio is only cached
 * while pending, so the browser does not keep a second copy of every WAV.
 */
class CachedFolder {
  constructor(kv, key, folder) { this.kv = kv; this.key = key; this.folder = folder; }
  ck(p) { return `f:${this.key}/${p}`; }
  async readText(p) {
    if (this.folder) { const v = await this.folder.readText(p); if (v !== null) return v; }
    const c = await this.kv.get(this.ck(p));
    return c ? (typeof c.data === 'string' ? c.data : new TextDecoder().decode(c.data)) : null;
  }
  async readBytes(p) {
    if (this.folder) { const v = await this.folder.readBytes(p); if (v !== null) return v; }
    const c = await this.kv.get(this.ck(p));
    return c ? (typeof c.data === 'string' ? new TextEncoder().encode(c.data) : c.data) : null;
  }
  async put(p, data, big) {
    let ok = false;
    if (this.folder) { try { await (typeof data === 'string' ? this.folder.writeText(p, data) : this.folder.writeBytes(p, data)); ok = true; } catch { ok = false; } }
    if (!ok || !big) await this.kv.set(this.ck(p), { data, pending: !ok });
    else await this.kv.delete(this.ck(p));
  }
  writeText(p, s) { return this.put(p, String(s), false); }
  writeBytes(p, b) { return this.put(p, Uint8Array.from(b), true); }
  async remove(p) { await this.kv.delete(this.ck(p)); if (this.folder) await this.folder.remove(p); }
  /** Write every pending file to the folder. Returns the number written. */
  async flush() {
    if (!this.folder) return 0;
    let n = 0;
    for (const k of await this.kv.keys(`f:${this.key}/`)) {
      const c = await this.kv.get(k);
      if (!c?.pending) continue;
      const p = k.slice(`f:${this.key}/`.length);
      await (typeof c.data === 'string' ? this.folder.writeText(p, c.data) : this.folder.writeBytes(p, c.data));
      if (typeof c.data === 'string') await this.kv.set(k, { data: c.data, pending: false }); else await this.kv.delete(k);
      n++;
    }
    return n;
  }
  async pendingCount() {
    let n = 0;
    for (const k of await this.kv.keys(`f:${this.key}/`)) if ((await this.kv.get(k))?.pending) n++;
    return n;
  }
}

// ------------------------------------------------------------------ the library
const ROOT = 'root';

export class MainLibrary {
  /**
   * kv: KvStore. opts.pickFolder(mode) -> FileSystemDirectoryHandle (the browser picker);
   * opts.wrap(handle) -> folder backend (DirFolder by default; tests pass MemoryFolder-like objects).
   */
  constructor(kv, { pickFolder = null, wrap = (h) => (h instanceof MemoryFolder ? h : new DirFolder(h)) } = {}) {
    this.kv = kv;
    this.pickFolder = pickFolder;
    this.wrap = wrap;
    this.root = null; // folder backend of the Head Library folder
    this.state = 'none'; // 'none' (no folder yet) | 'connected' | 'disconnected' (permission needed)
    this.manifest = { format: MAIN_FORMAT, version: VERSION, sublibraries: [] };
    this.externals = new Map(); // sub id -> folder backend
    this.listeners = new Set();
    this.aliasGroups = []; // the user's equivalents (aliases.json)
    this.mapPairs = {}; // the saved maps of translations (mappings.json)
  }

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit() { for (const fn of this.listeners) fn(this); }

  /** Open the library: the folder chosen earlier (if access is still granted) and the cached manifest. */
  async load() {
    const cached = await this.kv.get('manifest');
    if (cached) this.manifest = cached;
    const handle = await this.kv.get(`h:${ROOT}`);
    if (handle) {
      const f = this.wrap(handle);
      this.root = f;
      this.state = (await f.permission?.(false)) === 'granted' || !f.permission ? 'connected' : 'disconnected';
      if (this.state === 'connected') await this.refreshFromFolder();
    }
    await this.loadExternals();
    await this.loadAliases();
    await this.loadMappings();
    this.emit();
    return this;
  }

  // -------------------------------------------------------------- the user's equivalents (aliases.json)
  /** The user's equivalence groups ([{kind, id?, names, note?}], see aliases.js). */
  aliases() { return this.aliasGroups.map((g) => ({ ...g, names: [...g.names] })); }

  /** Read aliases.json (the folder's when it is reachable, else the cache) and apply it to every lookup. */
  async loadAliases() {
    const cached = await this.kv.get('aliases');
    let groups = cached?.doc?.groups || [];
    if (this.state === 'connected') {
      const text = await this.root.readText(ALIASES);
      let doc = null;
      try { doc = text ? JSON.parse(text) : null; } catch { doc = null; }
      // changes made while the folder was not reachable are added to the folder's
      if (cached?.pending) { groups = mergeGroups(doc?.groups, groups); await this.writeAliases(groups); } else if (doc) {
        groups = doc.groups || [];
        await this.kv.set('aliases', { doc: aliasesDoc(groups), pending: false });
      }
    }
    this.aliasGroups = cleanGroups(groups);
    setUserEquivalents(this.aliasGroups);
    return this.aliases();
  }

  async writeAliases(groups) {
    const doc = aliasesDoc(groups);
    let written = false;
    if (this.state === 'connected') { try { await this.root.writeText(ALIASES, JSON.stringify(doc, null, 1)); written = true; } catch { written = false; } }
    // without a folder the cache is the library's home: nothing is pending
    await this.kv.set('aliases', { doc, pending: !written && !!this.root });
  }

  /** Replace the user's equivalence groups (the Equivalents page). */
  async setAliases(groups) {
    this.aliasGroups = cleanGroups(groups);
    setUserEquivalents(this.aliasGroups);
    await this.writeAliases(this.aliasGroups);
    this.emit();
    return this.aliases();
  }

  /** Add groups ("Always use this" in a translation choice); groups already there are not repeated. */
  async addEquivalents(groups) { return this.setAliases(mergeGroups(this.aliasGroups, groups)); }

  // -------------------------------------------------------------- saved maps of translations (mappings.json)
  /** Every saved map: {"from>to/object": [{path, to}]}. */
  mappings() { return structuredClone(this.mapPairs); }

  /** Read mappings.json (the folder's when reachable, else the cache) and apply it to every translation. */
  async loadMappings() {
    const cached = await this.kv.get('mappings');
    let pairs = cached?.doc?.pairs || {};
    if (this.state === 'connected') {
      let doc = null;
      try { const text = await this.root.readText(MAPPINGS); doc = text ? JSON.parse(text) : null; } catch { doc = null; }
      // maps saved while the folder was not reachable win over the folder's for the same pair
      if (cached?.pending) { pairs = { ...(doc?.pairs || {}), ...pairs }; await this.writeMappings(pairs); } else if (doc) {
        pairs = doc.pairs || {};
        await this.kv.set('mappings', { doc: mappingsDoc(pairs), pending: false });
      }
    }
    this.mapPairs = cleanPairs(pairs);
    setSavedMappings(this.mapPairs);
    return this.mappings();
  }

  async writeMappings(pairs) {
    const doc = mappingsDoc(pairs);
    let written = false;
    if (this.state === 'connected') { try { await this.root.writeText(MAPPINGS, JSON.stringify(doc, null, 1)); written = true; } catch { written = false; } }
    await this.kv.set('mappings', { doc, pending: !written && !!this.root });
  }

  /** Save (map) or forget (null / []) the default map of translations from device `from` into `to`'s object. */
  async setMapping(from, to, objKey, map) {
    const pairs = { ...this.mapPairs };
    const k = pairKey(from, to, objKey);
    if (map?.length) pairs[k] = map; else delete pairs[k];
    this.mapPairs = cleanPairs(pairs);
    setSavedMappings(this.mapPairs);
    await this.writeMappings(this.mapPairs);
    this.emit();
    return this.mappings();
  }

  get folderName() { return this.root?.handle?.name || (this.root ? 'folder' : ''); }

  /**
   * Choose the Head Library folder.
   *   'merge' (the first choice): everything made before is written into it, next to any library
   *           already there.
   *   'copy'  (change the location): every sub-library in the current folder is copied to the new
   *           one, which becomes the library's home. The old folder is left as it is.
   *   'open'  (change the location): use the library already in that folder instead. Sub-libraries
   *           of the old folder are no longer listed (their files stay).
   */
  async chooseFolder(mode = 'merge') {
    const handle = await this.pickFolder('readwrite');
    if (!handle) return false;
    const f = this.wrap(handle);
    if (f.permission && (await f.permission(true)) !== 'granted') return false;
    const text = await f.readText('mainlibrary.json');
    const existing = text ? JSON.parse(text) : null;
    const old = this.state === 'connected' ? this.root : null;
    if (mode === 'copy' && !old && this.root) throw new Error('Reconnect the current folder first, so its files can be copied.');
    if (mode === 'open' && (await this.pendingCount())) throw new Error('Some changes are not in the current folder yet. Reconnect it first, so they are not lost.');
    if (mode === 'copy' && old) {
      const used = new Set((existing?.sublibraries || []).map((s) => s.path).filter(Boolean));
      for (const s of this.manifest.sublibraries.filter((x) => !x.external)) {
        let path = s.path;
        for (let i = 2; used.has(path); i++) path = `${s.path} (${i})`;
        used.add(path);
        await copySub(prefixed(old, s.path), prefixed(f, path));
        s.path = path;
      }
    }
    await this.kv.set(`h:${ROOT}`, handle);
    this.root = f;
    this.state = 'connected';
    if (mode === 'open') {
      const keep = new Set((existing?.sublibraries || []).map((s) => s.id));
      for (const s of this.manifest.sublibraries) if (!keep.has(s.id)) for (const k of await this.kv.keys(`f:${s.id}/`)) await this.kv.delete(k);
      this.manifest = existing || { format: MAIN_FORMAT, version: VERSION, sublibraries: [] };
      await this.loadExternals();
    } else if (existing) {
      const known = new Set(existing.sublibraries.map((s) => s.id));
      for (const s of this.manifest.sublibraries) if (!known.has(s.id)) existing.sublibraries.push(s); // keep what was made before
      this.manifest = existing;
    }
    await this.flush();
    await this.saveManifest();
    if (mode === 'open') {
      // the library in that folder brings its own equivalents
      await this.kv.set('aliases', { doc: aliasesDoc([]), pending: false });
      await this.loadAliases();
      await this.kv.set('mappings', { doc: mappingsDoc({}), pending: false });
      await this.loadMappings();
    } else {
      // the equivalents made before are added to the folder's
      let doc = null;
      try { doc = JSON.parse((await f.readText(ALIASES)) || 'null'); } catch { doc = null; }
      await this.setAliases(mergeGroups(doc?.groups, this.aliasGroups));
      let mdoc = null;
      try { mdoc = JSON.parse((await f.readText(MAPPINGS)) || 'null'); } catch { mdoc = null; }
      this.mapPairs = cleanPairs({ ...(mdoc?.pairs || {}), ...this.mapPairs });
      setSavedMappings(this.mapPairs);
      await this.writeMappings(this.mapPairs);
    }
    this.emit();
    return true;
  }

  async loadExternals() {
    this.externals.clear();
    for (const s of this.manifest.sublibraries.filter((x) => x.external)) {
      const h = await this.kv.get(`h:${s.id}`);
      if (h) this.externals.set(s.id, this.wrap(h));
    }
  }

  /** Ask for folder access again (needs a click) and write everything pending. */
  async reconnect() {
    for (const f of this.externals.values()) { try { await f.permission?.(true); } catch { /* asked again later */ } }
    if (!this.root) { await this.flush(); this.emit(); return true; }
    if (this.root.permission && (await this.root.permission(true)) !== 'granted') return false;
    this.state = 'connected';
    await this.flush();
    await this.refreshFromFolder();
    await this.loadAliases();
    await this.loadMappings();
    this.emit();
    return true;
  }

  async refreshFromFolder() {
    const t = await this.root.readText('mainlibrary.json');
    if (t) { this.manifest = JSON.parse(t); await this.kv.set('manifest', this.manifest); }
  }

  async saveManifest() {
    await this.kv.set('manifest', this.manifest);
    if (this.state === 'connected') await this.root.writeText('mainlibrary.json', JSON.stringify(this.manifest, null, 1));
  }

  /** The folder (seen through the cache) of sub-library `id`. */
  folderOf(id) {
    const s = this.manifest.sublibraries.find((x) => x.id === id);
    if (!s) throw new Error('No such sub-library.');
    if (s.external) return new CachedFolder(this.kv, id, this.externals.get(id) || null);
    const reachable = this.state === 'connected' ? this.root : null;
    return new CachedFolder(this.kv, id, reachable ? prefixed(reachable, s.path) : null);
  }

  /** Sub-library ids still registered (a loop over them may outlive an unregister). */
  has(id) { return this.manifest.sublibraries.some((s) => s.id === id); }

  async flush() {
    let n = 0;
    for (const s of this.subs()) if (this.has(s.id)) n += await this.folderOf(s.id).flush();
    return n;
  }

  async pendingCount() {
    let n = (await this.kv.get('aliases'))?.pending ? 1 : 0;
    if ((await this.kv.get('mappings'))?.pending) n += 1;
    for (const s of this.subs()) if (this.has(s.id)) n += await this.folderOf(s.id).pendingCount();
    return n;
  }

  // -------------------------------------------------------------- sub-libraries
  subs() { return this.manifest.sublibraries.slice(); }

  /** A new sub-library. device: {id, maker, model} when it holds one device's sounds. */
  async createSub(name, { notes = '', device = null } = {}) {
    const sub = makeSub(name || 'Sub-library', { notes, device });
    const used = new Set(this.manifest.sublibraries.map((s) => s.path));
    let path = fileName(sub.name);
    for (let i = 2; used.has(path); i++) path = `${fileName(sub.name)} (${i})`;
    this.manifest.sublibraries.push({ id: sub.id, name: sub.name, path, device });
    await this.folderOf(sub.id).writeText('sublibrary.json', JSON.stringify(sub, null, 1));
    await this.saveManifest();
    this.emit();
    return sub.id;
  }

  /** Register a sub-library that lives in another folder (picked by the user). */
  async registerFolder(handle = null) {
    const h = handle || (await this.pickFolder('readwrite'));
    if (!h) return null;
    const f = this.wrap(h);
    if (f.permission && (await f.permission(true)) !== 'granted') return null;
    const text = await f.readText('sublibrary.json');
    if (!text) throw new Error('That folder holds no sublibrary.json.');
    const sub = JSON.parse(text);
    if (this.manifest.sublibraries.some((s) => s.id === sub.id)) throw new Error(`"${sub.name}" is already registered.`);
    await this.kv.set(`h:${sub.id}`, h);
    this.externals.set(sub.id, f);
    this.manifest.sublibraries.push({ id: sub.id, name: sub.name, external: true, folder: h.name || '' });
    await this.saveManifest();
    this.emit();
    return sub.id;
  }

  /** Remove a sub-library from the Head Library. Its files stay where they are. */
  async unregister(id) {
    this.manifest.sublibraries = this.manifest.sublibraries.filter((s) => s.id !== id);
    for (const k of await this.kv.keys(`f:${id}/`)) await this.kv.delete(k);
    await this.kv.delete(`h:${id}`);
    this.externals.delete(id);
    await this.saveManifest();
    this.emit();
  }

  /** Remove several sub-libraries at once (one write of the list, one change event). Their files stay where they are. */
  async unregisterMany(ids) {
    const gone = new Set(ids);
    this.manifest.sublibraries = this.manifest.sublibraries.filter((s) => !gone.has(s.id));
    for (const id of gone) {
      for (const k of await this.kv.keys(`f:${id}/`)) await this.kv.delete(k);
      await this.kv.delete(`h:${id}`);
      this.externals.delete(id);
    }
    await this.saveManifest();
    this.emit();
  }

  /**
   * Files no sub-library uses (the user, 2026-12-02: "scan all entries in all sub-libraries and find any detached
   * files ... and delete them"): in the library folder, the folders of sub-libraries no longer registered (Unregister
   * keeps the files); in every registered sub-library, patch files its index does not list and samples none of its
   * patches uses; in the browser's copy, files of sub-libraries no longer registered. Only what the library writes is
   * looked at (a folder holding a sublibrary.json, patches/*.json, samples/*.wav and *.json): anything else in the
   * folder stays. Returns [{kind: 'folder' | 'patch' | 'sample' | 'cache', path, sub?, name}]; nothing is deleted.
   */
  async findDetached({ onProgress = () => {} } = {}) {
    const out = [];
    const subs = this.subs();
    if (this.state === 'connected' && this.root?.list) {
      const registered = new Set(subs.filter((s) => !s.external).map((s) => s.path));
      for (const name of await this.root.list('')) {
        if (registered.has(name) || /\.json$/i.test(name)) continue;
        const text = await this.root.readText(`${name}/sublibrary.json`);
        if (!text) continue; // not a sub-library folder: not the library's to delete
        let sub = null;
        try { sub = JSON.parse(text); } catch { /* damaged, still a sub-library folder */ }
        out.push({ kind: 'folder', path: name, name: sub?.name || name, patches: Array.isArray(sub?.patches) ? sub.patches.length : null });
      }
    }
    for (const [i, s] of subs.entries()) {
      onProgress(i, subs.length, s.name);
      let sub;
      try { sub = await this.getSub(s.id); } catch { continue; } // not reachable now: looked at another time
      const f = this.folderOf(s.id);
      const indexed = new Set(sub.patches.map((r) => r.id));
      const usedSamples = new Set();
      for (const r of sub.patches) if (r.samples) for (const x of (await this.getPatch(s.id, r.id))?.samples || []) usedSamples.add(x.id);
      const files = new Set();
      if (f.folder?.list) for (const dir of ['patches', 'samples']) for (const n of await f.folder.list(dir)) files.add(`${dir}/${n}`);
      for (const k of await this.kv.keys(`f:${s.id}/`)) files.add(k.slice(`f:${s.id}/`.length));
      for (const path of files) {
        let m = /^patches\/(.+)\.json$/.exec(path);
        if (m && !indexed.has(m[1])) { out.push({ kind: 'patch', path, sub: s.id, name: s.name }); continue; }
        m = /^samples\/(.+)\.(wav|json)$/.exec(path);
        if (m && !usedSamples.has(m[1])) out.push({ kind: 'sample', path, sub: s.id, name: s.name });
      }
    }
    const ids = new Set(subs.map((s) => s.id));
    for (const k of await this.kv.keys('f:')) {
      const id = k.slice(2, k.indexOf('/'));
      if (!ids.has(id)) out.push({ kind: 'cache', path: k, name: id });
    }
    return out;
  }

  /** Delete what findDetached found (anything a sub-library has taken back since is left). Returns the number deleted. */
  async deleteDetached(items, { onProgress = () => {} } = {}) {
    let n = 0;
    for (const [i, it] of items.entries()) {
      onProgress(i, items.length);
      if (it.kind === 'folder') {
        if (this.state !== 'connected' || this.subs().some((s) => !s.external && s.path === it.path)) continue;
        await this.root.removeDir(it.path);
      } else if (it.kind === 'cache') {
        if (this.has(it.path.slice(2, it.path.indexOf('/')))) continue;
        await this.kv.delete(it.path);
      } else {
        if (!this.has(it.sub)) continue;
        const id = it.path.replace(/^(patches|samples)\//, '').replace(/\.(json|wav)$/, '');
        const sub = await this.getSub(it.sub);
        if (it.kind === 'patch' && sub.patches.some((r) => r.id === id)) continue;
        await this.folderOf(it.sub).remove(it.path);
      }
      n++;
    }
    this.emit();
    return n;
  }

  async renameSub(id, name) { return this.editSub(id, { name }); }

  /** Change a sub-library's name and/or device ({id, maker, model} or null). */
  async editSub(id, changes) {
    const sub = await this.getSub(id);
    const entry = this.manifest.sublibraries.find((s) => s.id === id);
    for (const k of ['name', 'device', 'notes']) {
      if (!(k in changes)) continue;
      sub[k] = changes[k];
      if (k !== 'notes') entry[k] = changes[k];
    }
    await this.folderOf(id).writeText('sublibrary.json', JSON.stringify(sub, null, 1));
    await this.saveManifest();
    this.emit();
  }

  /**
   * Move every patch (with its samples) of sub-libraries `ids` into `targetId`, then remove them:
   * an internal sub-library's folder is deleted, an external one is unregistered.
   */
  async mergeSubs(ids, targetId, { onProgress } = {}) {
    let moved = 0;
    for (const id of ids) {
      if (id === targetId) continue;
      const src = this.folderOf(id);
      const sub = await this.getSub(id);
      const patches = [];
      const samples = new Map();
      for (const r of sub.patches) {
        const p = await this.getPatch(id, r.id);
        if (!p) continue;
        patches.push(p);
        for (const s of p.samples || []) {
          if (samples.has(s.id)) continue;
          const bytes = await src.readBytes(`samples/${s.id}.wav`);
          if (bytes) samples.set(s.id, { id: s.id, bytes, info: JSON.parse((await src.readText(`samples/${s.id}.json`)) || '{}') });
        }
      }
      await this.addPatches(targetId, patches, [...samples.values()], { onProgress });
      moved += patches.length;
      await this.removeSub(id);
    }
    return moved;
  }

  /** Delete a sub-library: its files (internal; external folders are only unregistered) and its entry. */
  async removeSub(id) {
    const s = this.manifest.sublibraries.find((x) => x.id === id);
    if (s && !s.external && this.state === 'connected') await this.root.removeDir?.(s.path);
    await this.unregister(id);
  }

  async getSub(id) {
    const t = await this.folderOf(id).readText('sublibrary.json');
    if (!t) throw new Error('This sub-library\'s files are not reachable. Reconnect its folder.');
    return JSON.parse(t);
  }

  async saveSub(sub) { await this.folderOf(sub.id).writeText('sublibrary.json', JSON.stringify(sub, null, 1)); }

  // -------------------------------------------------------------- patches and samples
  /**
   * Add patches (and their samples: [{id, bytes (WAV), info}]) to a sub-library.
   * opts.onProgress(done, total) is called as files are written. A user unit that the library has already is
   * left out (sortUnits). Returns how many patches were written.
   */
  async addPatches(subId, patches, samples = [], { onProgress } = {}) {
    const all = patches.length;
    if (patches.some((p) => p?.unit?.key)) patches = (await this.sortUnits(patches)).keep;
    if (!patches.length && all && !samples.length) return 0;
    const f = this.folderOf(subId);
    const sub = await this.getSub(subId);
    const total = patches.length + samples.length;
    let done = 0;
    await this.addSamples(subId, samples, { onProgress: () => onProgress?.(++done, total) });
    const rows = new Map(sub.patches.map((r) => [r.id, r]));
    for (const p of patches) {
      if (!isPatch(p)) throw new Error(`Not a Head Library patch: ${p?.name ?? p}`);
      await f.writeText(`patches/${p.id}.json`, JSON.stringify(p, null, 1));
      rows.set(p.id, indexRow(p));
      onProgress?.(++done, total);
    }
    sub.patches = [...rows.values()];
    sub.devices = [...new Set(sub.patches.map((r) => r.device))];
    await this.saveSub(sub);
    this.emit();
    return patches.length;
  }

  /**
   * One copy of each user unit (logue-units.js: the same patch.unit.key is the same unit) in the whole library, whichever way it
   * comes: {keep: the patches that are new, or an entry that is written again, and all that are no units; known: [{patch, same}]}. A
   * known one that came from another instrument adds that instrument to the entry which is there.
   */
  async sortUnits(patches) {
    if (!patches.some((p) => p?.unit?.key)) return { keep: patches, known: [] };
    const have = new Map(), keep = [], known = [];
    for (const r of await this.allRows()) if (r.unit?.key && !have.has(r.unit.key)) have.set(r.unit.key, r);
    for (const p of patches) {
      const key = p?.unit?.key, was = key ? have.get(key) : null;
      // (an entry whose file is gone does not count)
      const same = !was || was.id === p.id ? null : was.sub ? await this.getPatch(was.sub, was.id) : was;
      if (!same) { keep.push(p); if (key) have.set(key, p); continue; }
      known.push({ patch: p, same: { id: same.id, name: same.name } });
      const more = (p.unit.platforms || []).filter((x) => !same.unit.platforms.includes(x));
      if (!more.length) continue;
      same.unit.platforms.push(...more);
      if (was.sub) await this.addPatches(was.sub, [same]);
    }
    return { keep, known };
  }

  /** Write samples ({id, bytes (WAV), info}) into a sub-library's folder; the patches that use them are added
   *  later (addPatches). Importers hand big imports' samples over one by one (importers.js opts.onSample). */
  async addSamples(subId, samples, { onProgress } = {}) {
    const f = this.folderOf(subId);
    for (const s of samples) {
      await f.writeBytes(`samples/${s.id}.wav`, s.bytes);
      await f.writeText(`samples/${s.id}.json`, JSON.stringify(s.info || {}, null, 1));
      onProgress?.();
    }
    return samples.length;
  }

  async getPatch(subId, id) {
    const t = await this.folderOf(subId).readText(`patches/${id}.json`);
    const p = t ? JSON.parse(t) : null;
    if (p?.category && !p.unit) { const id = storedCategory(p.category.id, p.name); if (id !== p.category.id) p.category = { ...p.category, id, label: CATEGORY_LABEL[id] }; }
    return p;
  }

  async updatePatch(subId, patch) { return this.addPatches(subId, [patch]); }

  async deletePatch(subId, id) { return this.deletePatches(subId, [id]); }

  /** Delete patches, and the samples no remaining patch of the sub-library uses. */
  async deletePatches(subId, ids) {
    const f = this.folderOf(subId);
    const sub = await this.getSub(subId);
    const gone = new Set(ids);
    const removed = [];
    for (const id of gone) {
      const p = await this.getPatch(subId, id);
      if (p) removed.push(p);
      await f.remove(`patches/${id}.json`);
    }
    sub.patches = sub.patches.filter((r) => !gone.has(r.id));
    if (removed.some((p) => p.samples?.length)) {
      const used = new Set();
      for (const r of sub.patches) if (r.samples) for (const s of (await this.getPatch(subId, r.id))?.samples || []) used.add(s.id);
      for (const p of removed) {
        for (const s of p.samples || []) {
          if (used.has(s.id)) continue;
          used.add(s.id);
          await f.remove(`samples/${s.id}.wav`);
          await f.remove(`samples/${s.id}.json`);
        }
      }
    }
    sub.devices = [...new Set(sub.patches.map((r) => r.device))];
    await this.saveSub(sub);
    this.emit();
  }

  async movePatch(fromId, toId, id) { return this.movePatches(fromId, toId, [id]); }

  /** Move patches (with their samples) to another sub-library. */
  async movePatches(fromId, toId, ids, { onProgress } = {}) {
    if (fromId === toId) return;
    const src = this.folderOf(fromId);
    const patches = [];
    const samples = new Map();
    for (const id of ids) {
      const p = await this.getPatch(fromId, id);
      if (!p) continue;
      patches.push(p);
      for (const s of p.samples || []) {
        if (samples.has(s.id)) continue;
        const bytes = await src.readBytes(`samples/${s.id}.wav`);
        if (bytes) samples.set(s.id, { id: s.id, bytes, info: JSON.parse((await src.readText(`samples/${s.id}.json`)) || '{}') });
      }
    }
    await this.addPatches(toId, patches, [...samples.values()], { onProgress });
    await this.deletePatches(fromId, patches.map((p) => p.id));
  }

  async getSample(subId, sampleId) {
    const f = this.folderOf(subId);
    const bytes = await f.readBytes(`samples/${sampleId}.wav`);
    if (!bytes) return null;
    return { bytes, info: JSON.parse((await f.readText(`samples/${sampleId}.json`)) || '{}') };
  }

  /** A sample's WAV file as an ArrayBuffer of its own (for parseWav), or null. */
  async getSampleWav(subId, sampleId) {
    const b = (await this.getSample(subId, sampleId))?.bytes;
    return b ? b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) : null;
  }

  /** Index rows of every reachable sub-library, each with its sub id: [{sub, ...row}]. */
  async allRows() {
    const out = [];
    for (const s of this.subs()) {
      try { for (const r of (await this.getSub(s.id)).patches) out.push({ sub: s.id, subName: s.name, ...r, ...(r.unit ? {} : { category: storedCategory(r.category, r.name) }) }); } catch { /* not reachable */ }
    }
    return out;
  }
}

/** Copy one sub-library's files (sublibrary.json, patches/, samples/) between folders. */
async function copySub(from, to) {
  const t = await from.readText('sublibrary.json');
  if (t === null) return;
  await to.writeText('sublibrary.json', t);
  for (const dir of ['patches', 'samples']) {
    for (const name of await from.list(dir)) {
      const b = await from.readBytes(`${dir}/${name}`);
      if (b) await to.writeBytes(`${dir}/${name}`, b);
    }
  }
}

/** A sub-folder of a folder backend. */
function prefixed(folder, prefix) {
  const p = (x) => (x ? `${prefix}/${x}` : prefix);
  return {
    readText: (x) => folder.readText(p(x)), writeText: (x, s) => folder.writeText(p(x), s),
    readBytes: (x) => folder.readBytes(p(x)), writeBytes: (x, b) => folder.writeBytes(p(x), b),
    remove: (x) => folder.remove(p(x)), list: (x) => folder.list(p(x)),
  };
}
