// opsix: the USB link in the editor (plan stages 2e reads, 68d writes; the page is korg-opsix-link-ui.js).
//
// The opsix's USB network function is reached through the app's local link bridge (row 68c: server/link, the desktop
// app or `node serve.js`) with the page client js/core/link/korg-link.js. This module keeps one link per editor
// (g.opsixLink): whether there is a bridge and a unit, and why not; the 500 program names and categories; stored
// programs and the edit buffer as the program editor's data; the favourites; the global settings as the unit's own
// texts; and the Sound Librarian's files built from what was read (.op6all, .op6lib, .op6global, .op6favs), laid out
// as Korg's librarian writes them. Writes (programs into slots, the edit buffer, favourites, global settings) go
// through a writes session of their own, which first reads a full backup that is kept in the Branch Library as an
// .op6all; the bridge runs the librarian's sequences and reads each write back (writeJob, slotContainer, fileParts).
// Reference: docs/devices/korg-opsix-link.md (8.5 the librarian's calls, 12 the files, 15 the bridge).

import { createKorgLink, opsixReads, opsixWrites, opsixUuidSlot, opsixSlotUuid, LinkError, OPSIX_PROGRAMS } from '../../core/link/korg-link.js';
import { Emitter } from '../../core/emitter.js';
import * as PB from './korg-opsix-pb.js';
import { pack, unpack, programsOf, opsixCategoryId } from './korg-opsix-program.js';

export const BANKS = [[0, '001-100'], [1, '101-200'], [2, '201-300'], [3, '301-400'], [4, '401-500']];
export const slotLabel = (slot) => String(slot).padStart(3, '0');
export const bankOf = (slot) => Math.floor((slot - 1) / 100);
/** The slots (1-500) of banks (0-4). */
export const bankSlots = (banks) => banks.flatMap((b) => Array.from({ length: 100 }, (_, i) => b * 100 + i + 1));

// what the page says for each state (short; details in the doc)
export const STATE_TEXT = {
  idle: 'Not checked yet.',
  checking: 'Looking for the opsix...',
  'no-bridge': 'Not available here: the USB link needs the desktop app or "node serve.js".',
  'no-adapter': 'No USB link: connect the opsix by USB (its network function comes with USB MIDI).',
  'no-unit': 'No opsix answers on the USB link.',
  'not-opsix': 'A Korg unit answers on the USB link, but it is not an opsix.',
  failed: 'The USB link failed.',
  open: 'Connected over the USB link.',
};

/** The Head Library category of an opsix category (null: none, the name decides). */
export const categoryId = opsixCategoryId;

// whether a link bridge answered in this app (the bridge is the app's, not an editor's): pages offer the link's
// functions (the Program page's Get edit buffer) only then
let bridgeSeen = false;
export const bridgeKnown = () => bridgeSeen;

// ------------------------------------------------------------------ the link of one editor
class OpsixLink extends Emitter {
  constructor(g, { korg = null } = {}) {
    super();
    this.g = g;
    this.korg = korg || createKorgLink();
    this.state = 'idle';
    this.why = '';
    this.unit = null;      // {name, address, adapter, os, product, unitId, checked}
    this.session = null;
    this.reads = null;
    this.list = null;      // [{slot, rowId, name, category, subCategory, author, writeProtected}]
    this.current = null;   // {slot, name, rowId}
    this.bridge = null;    // true / false once asked
    this.queue = Promise.resolve();
    this.checking = null;
    this.watch = null;     // the events reader while the page shows the link
    this.w = null;         // the writes session: {session, writes, backup, kept, jobs}
    this.offDestroy = g?.on?.('destroyed', () => this.close());
  }

  set(patch) { Object.assign(this, patch); this.emit('change', this); }
  get open() { return this.state === 'open' && !!this.session; }
  get available() { return this.bridge !== false; }

  /** Only whether there is a bridge (no unit is asked): quick, never throws. */
  async probe() {
    if (this.bridge !== null) return this.bridge;
    const st = await this.korg.status();
    this.bridge = !!st.bridge;
    if (this.bridge) bridgeSeen = true;
    if (!this.bridge && this.state === 'idle') this.set({ state: 'no-bridge', why: STATE_TEXT['no-bridge'] });
    else this.emit('change', this);
    return this.bridge;
  }

  /** Find the opsix and open a session (address: a typed 169.254.x.y instead of discovery). Never throws. */
  check({ address = '' } = {}) {
    if (this.checking) return this.checking;
    this.checking = (async () => {
      this.dropSession();
      this.set({ state: 'checking', why: STATE_TEXT.checking });
      const st = await this.korg.status({ fresh: true });
      this.bridge = !!st.bridge;
      if (this.bridge) bridgeSeen = true;
      if (!st.bridge) return this.set({ state: 'no-bridge', why: STATE_TEXT['no-bridge'] });
      let found;
      try { found = await this.korg.find(address ? { address } : {}); } catch (e) { return this.fail(e); }
      const units = found.units || [];
      const unit = units.find((u) => u.profile === 'opsix');
      if (!unit) {
        const state = units.length ? 'not-opsix' : found.why === 'no-adapter' ? 'no-adapter' : 'no-unit';
        const seen = units.map((u) => u.identity?.product_name || u.name).filter(Boolean);
        return this.set({ state, why: STATE_TEXT[state] + (seen.length ? ` (${seen.join(', ')})` : ''), adapters: found.adapters || [] });
      }
      let session;
      try { session = await this.korg.open(unit.address, { adapter: unit.adapter?.address }); } catch (e) { return this.fail(e); }
      const id = session.identity || unit.identity || {};
      this.session = session;
      this.reads = opsixReads(session);
      this.set({
        state: 'open', why: STATE_TEXT.open,
        unit: { name: unit.name || id.product_name || 'opsix', address: unit.address, adapter: unit.adapter?.name || '', adapterAddress: unit.adapter?.address || '', os: id.product_version || '',
          product: id.product_name || 'opsix', unitId: session.unitId, checked: session.checked ?? unit.checked ?? false },
      });
      return undefined;
    })().finally(() => { this.checking = null; });
    return this.checking;
  }

  fail(e) {
    const code = e?.code;
    if (code === 'no-bridge') { this.bridge = false; return this.set({ state: 'no-bridge', why: STATE_TEXT['no-bridge'] }); }
    if (code === 'no-adapter') return this.set({ state: 'no-adapter', why: STATE_TEXT['no-adapter'] });
    if (code === 'wrong-product' || code === 'not-korg') return this.set({ state: 'not-opsix', why: STATE_TEXT['not-opsix'] });
    return this.set({ state: 'failed', why: `${STATE_TEXT.failed} ${e?.message || ''}`.trim() });
  }

  dropSession() {
    this.dropWriter();
    this.watch?.stop();
    this.watch = null;
    const s = this.session;
    this.session = null;
    this.reads = null;
    s?.close().catch(() => {});
  }

  /** Close the session (the editor closes). */
  close() {
    this.dropSession();
    this.offDestroy?.();
    if (this.state === 'open') this.set({ state: 'idle', why: STATE_TEXT.idle });
  }

  /** The open session, or a LinkError saying why there is none. */
  async ensure() {
    if (this.open) return;
    await this.check();
    if (!this.open) throw new LinkError(this.state === 'no-bridge' ? 'no-bridge' : 'no-unit', this.why || STATE_TEXT[this.state]);
  }

  /**
   * fn(reads, session) on the open session, one at a time. The bridge closes a session that was idle for a minute:
   * a 'link-lost' answer opens a new one and tries once more.
   */
  run(fn) {
    const go = async () => {
      await this.ensure();
      try { return await fn(this.reads, this.session); } catch (e) {
        if (e?.code !== 'link-lost') throw e;
        this.dropSession();
        this.set({ state: 'idle' });
        await this.ensure();
        return fn(this.reads, this.session);
      }
    };
    const p = this.queue.then(go, go);
    this.queue = p.catch(() => {});
    return p;
  }

  /** While a page shows the link: follow its state (cable out, unit off). Returns stop(). */
  follow() {
    if (!this.open || this.watch) return () => {};
    const session = this.session;
    this.watch = session.events(null, {
      onState: (s, why) => {
        if (this.session !== session) return;
        if (s === 'lost') this.set({ state: 'failed', why: `The USB link is lost${why ? ` (${why})` : ''}. Find the opsix again once it is back.` });
        else if (s === 'open' && this.state === 'failed') this.set({ state: 'open', why: STATE_TEXT.open });
        else if (s === 'closed' && this.state === 'open') { this.watch = null; }
      },
    });
    return () => { if (this.session === session) { this.watch?.stop(); this.watch = null; } };
  }

  // ---------------------------------------------------------------- reads
  /** The 500 programs (names, categories, authors) and which one is in use. Also names the Panel page's program lists. */
  async programList({ fresh = false } = {}) {
    const r = await this.run(async (reads) => {
      const list = await reads.programList({ fresh });
      let current = null;
      try { current = await reads.current(); } catch { /* not needed for the list */ }
      return { list, current };
    });
    this.set({ list: r.list, current: r.current });
    for (const p of r.list) this.g?.setSlotName?.('panel', bankOf(p.slot), (p.slot - 1) % 100, p.name);
    return r.list;
  }

  /** One stored program as the program editor's data: {slot, name, category, data}. */
  async program(slot, opt = {}) {
    const r = await this.run((reads) => reads.readProgram(slot, opt));
    return { slot, ...programOf(r.data) };
  }

  /** The edit buffer (with the edits made on the panel) as the program editor's data: {slot, name, data}. */
  async editBuffer() {
    const e = await this.run((reads) => reads.readEditBuffer());
    return { slot: e.slot, rowId: e.rowId, ...editBufferData(e) };
  }

  /** The 64 favourites: {bytes (the unit's 1,280-byte block), slots: [1-500 or 0 for an empty place]}. */
  async favourites() {
    const bytes = await this.run((reads) => reads.readFavourites());
    return { bytes, slots: favouriteSlots(bytes) };
  }

  /** The global settings: {systemPreferences, operator6 (the two blocks), rows: [{group, label, text}] (the unit's texts)}. */
  async global() {
    return this.run(async (reads, session) => {
      const blocks = await reads.readGlobal();
      return { ...blocks, rows: await globalRows(session) };
    });
  }

  // ---------------------------------------------------------------- writes
  /**
   * The writes session, opened on first use beside the reads session (the librarian's connect: the opsix lists this
   * app as a client until it closes). It first reads a full backup (500 programs, favourites, both settings blocks):
   * the bridge takes no write before that. The backup is kept in the Branch Library as an .op6all (not again when it
   * equals the last one kept). The session stays for the next write while the bridge keeps it (it closes one idle for
   * a minute). onProgress(done, total) while the backup is read.
   */
  async writer({ onProgress, signal } = {}) {
    if (this.w) {
      let ok = false;
      try { const s = await this.w.session.writeState({ signal }); ok = s.state === 'open' && s.writes && !s.stopped && !!s.backup?.complete; } catch { ok = false; }
      if (ok) return this.w;
      this.dropWriter();
    }
    await this.ensure();
    const u = this.unit;
    const session = await this.korg.open(u.address, { adapter: u.adapterAddress || undefined, writes: true, signal });
    try {
      const writes = opsixWrites(session);
      const backup = await writes.backup({ onProgress, signal });
      const kept = await this.keepBackup(backup);
      this.w = { session, writes, backup, kept, jobs: 0 };
      return this.w;
    } catch (e) { session.close(); throw e; }
  }

  dropWriter() {
    const w = this.w;
    this.w = null;
    w?.session.close();
  }

  /**
   * work(w) on the writes session, one at a time with the reads: w.writes (opsixWrites), w.backup (read as the
   * session opened), w.kept (its Branch Library entry), w.fresh (this job opened the session). Nothing is retried: a
   * write that failed or a lost link stops, the error says where (e.stopped), and the next job starts afresh with a
   * new session and a new backup.
   */
  writeJob(work, opt = {}) {
    const go = async () => {
      const w = await this.writer(opt);
      const fresh = w.jobs++ === 0;
      try { return await work({ ...w, fresh }); } catch (e) {
        if (e?.stopped || ['link-lost', 'timeout', 'no-bridge', 'aborted'].includes(e?.code) || this.w !== w) this.dropWriter();
        throw e;
      }
    };
    const p = this.queue.then(go, go);
    this.queue = p.catch(() => {});
    return p;
  }

  /** The backup as an .op6all entry in the Branch Library: {id, name, again (the same as the last kept)} or null. */
  async keepBackup(b) {
    const lib = this.g?.host?.library;
    if (!lib || !this.g.entry) return null;
    const bytes = op6allFile({ favourites: b.favourites, global: b.global, programs: b.programs.map((p) => ({ container: p.data })) });
    const unitId = this.unit?.unitId || '';
    const kept = (await lib.list(this.g.entry.id)).filter((e) => e.kind === 'op6all' && e.linkBackup && (e.unitId || '') === unitId)
      .sort((x, y) => (y.created || 0) - (x.created || 0))[0];
    if (kept && sameBytes(kept.bytes, bytes)) return { id: kept.id, name: kept.name, again: true };
    const name = `${this.g.entry.model} before writing, ${new Date().toLocaleString()}`;
    const id = await lib.put({ device: this.g.entry.id, name, bytes, kind: 'op6all', linkBackup: true, unitId,
      notes: `Read over the USB link before writing to the opsix${this.unit?.os ? ` (OS ${this.unit.os})` : ''}: 500 programs, favourites and global settings.` });
    this.g.emit?.('library', name);
    return { id, name, again: false };
  }
}

const sameBytes = (a, b) => !!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]);

/** The link of an editor (made once per editor; opts.korg: a page client, for tests). */
export function linkOf(g, opts = {}) {
  if (!g.opsixLink) g.opsixLink = new OpsixLink(g, opts);
  return g.opsixLink;
}

// ------------------------------------------------------------------ data
/** Program data (the editor's) from a stored program (the unit's "Korg" container): {name, category, data}. */
export function programOf(container) {
  const p = programsOf(container)[0];
  if (!p) throw new LinkError('bad-reply', 'The unit sent no opsix program.');
  let category = '';
  try { category = PB.decode(unpack(p.data).info, 'ObjectInfo').instrument_main_category?.[0] ?? ''; } catch { /* none */ }
  return { name: p.name, category, data: p.data };
}

/**
 * Program data from the edit buffer read (readEditBuffer): the edited Performance with the stored program's
 * ObjectInfo (its name, author, category), named as the unit names the buffer now.
 */
export function editBufferData(e) {
  let info = null;
  if (e.infoBytes?.length) { try { info = PB.decode(e.infoBytes, 'ObjectInfo'); } catch { info = null; } }
  info ??= PB.create('ObjectInfo', {});
  const j = e.info || {};
  if (typeof j.name === 'string' && j.name.trim()) info.name = j.name;
  if (!info.author && typeof j.author === 'string' && j.author) info.author = j.author;
  if (!info.instrument_main_category?.length && Array.isArray(j.instrument_main_category) && j.instrument_main_category.length) info.instrument_main_category = j.instrument_main_category.map(String);
  const data = pack(e.perf, PB.encode(info));
  let name = String(info.name || '').trim();
  if (!name) { try { name = String(PB.decode(e.perf, 'Performance').name || '').trim(); } catch { /* none */ } }
  return { name, category: info.instrument_main_category?.[0] ?? '', data };
}

/**
 * A stored program for a slot, as the unit keeps one (and the librarian sends one): "Korg", FileInfo {Performance v2,
 * ObjectInfo}, the program data's Performance and ObjectInfo. The ObjectInfo's uuid is the slot's (the unit stores
 * by uuid: section 8.5), index_in_collection slot - 1 (absent for slot 1, as the unit has it), the product code when
 * missing; everything else as the data has it.
 */
export function slotContainer(data, slot) {
  if (!Number.isInteger(slot) || slot < 1 || slot > OPSIX_PROGRAMS) throw new LinkError('bad-request', 'Programs are 1 to 500.');
  const u = unpack(data);
  if (!u?.perf?.length) throw new LinkError('bad-request', 'Not opsix program data.');
  const info = u.info?.length ? PB.decode(u.info, 'ObjectInfo') : PB.create('ObjectInfo', {});
  info.uuid = opsixSlotUuid(slot);
  if (slot > 1) info.index_in_collection = slot - 1;
  else { delete info.index_in_collection; info.$o = (info.$o || []).filter((n) => n !== 17); }
  if (!info.product) info.product = 'x18101';
  if (!String(info.name || '').trim()) { try { info.name = String(PB.decode(u.perf, 'Performance').name || '').trim(); } catch { /* none */ } }
  return PB.writeContainer(STORED_INFO(), [u.perf, PB.encode(info)]);
}
const STORED_INFO = () => PB.create('FileInfo', { korg_file_version: 1, payload_info: [PB.create('PayloadInfo', { type: 'Performance', version: 2, num_items: 1 }), PB.create('PayloadInfo', { type: 'ObjectInfo', num_items: 1 })] });

/** The slot (1-500) a program's data names in its ObjectInfo uuid, or 0. */
export function slotOfData(data) {
  try { return opsixUuidSlot(PB.decode(unpack(data).info, 'ObjectInfo').uuid); } catch { return 0; }
}

/**
 * What a Sound Librarian file (or the unit's own program file) holds for sending: {type, programs: [{slot, name, data}],
 * favourites (the 1,280-byte block) | null, global {systemPreferences, operator6} | null}. A program's slot is the one
 * its uuid names; when the uuids do not name distinct slots, the file's order (1, 2, ...). Null: not such a file.
 */
export function fileParts(bytes) {
  const c = PB.readContainer(bytes);
  const type = c?.payloads[0]?.type;
  if (!type) return null;
  let favourites = null;
  let global = null;
  if (type === '.op6all') ({ favourites, global } = readOp6all(bytes) || {});
  else if (type === '.op6lib') {
    try { const s = PB.decode(c.payloads[0].bytes, 'SoundListBundle').sound_list; favourites = s ? PB.encode(s) : null; } catch { favourites = null; }
  } else if (type === '.op6global') {
    try { const g = PB.decode(c.payloads[0].bytes, 'Operator6.Operator6GlobalSettings'); global = { operator6: g.storage ? PB.encode(g.storage) : null, systemPreferences: g.preferences ? PB.encode(g.preferences) : null }; } catch { global = null; }
  } else if (type === '.op6favs') favourites = c.payloads[0].bytes;
  else if (!['.op6program', 'Performance'].includes(type)) return null;
  const list = programsOf(bytes);
  const slots = list.map((p) => slotOfData(p.data));
  const own = slots.every((s) => s > 0) && new Set(slots).size === slots.length;
  const programs = list.map((p, i) => ({ slot: own ? slots[i] : i + 1, name: p.name, data: p.data })).filter((p) => p.slot <= OPSIX_PROGRAMS);
  if (global && !global.operator6 && !global.systemPreferences) global = null;
  return { type, programs, favourites: favourites?.length ? favourites : null, global };
}

/** The slots of the favourites block (64 program uuids): 1-500, 0 for an empty place or another uuid. */
export function favouriteSlots(bytes) {
  const m = PB.decode(bytes, 'SoundList');
  return (m.item || []).map((it) => opsixUuidSlot(it.uuid));
}

// The global settings as the unit shows them: |Operator6| (one deep read) and |System Preferences|, whose children
// are read one by one (the bridge refuses a deep read there: the system updater's objects are below it). Containers,
// the favourites (shown on their own) and anything the bridge refuses are left out.
async function globalRows(session) {
  const rows = [];
  const take = (list, group, prefix) => {
    for (const d of list) {
      const path = String(d.full_path || '');
      if (!path.startsWith(prefix) || /\|Set List(\||$)/.test(path)) continue;
      const text = d.value_as_text;
      if (text === undefined || text === null || (text === '' && !d.value)) continue;
      rows.push({ group, label: path.slice(prefix.length).replace(/^\|/, '').split('|').join(' / '), text: String(text), path });
    }
  };
  try { take(await session.deepDigest('|Operator6'), 'opsix', '|Operator6'); } catch (e) { if (e?.code === 'link-lost') throw e; }
  let top = null;
  try { top = await session.digest('|System Preferences'); } catch (e) { if (e?.code === 'link-lost') throw e; }
  for (const id of top?.child_id || []) {
    try { take(await session.deepDigest(String(id)), 'System', '|System Preferences'); } catch (e) { if (e?.code === 'link-lost') throw e; /* refused: the updater's */ }
  }
  return rows;
}

// ------------------------------------------------------------------ the Sound Librarian's files
// Laid out as the librarian writes them (checked against the user's files: re/korg/opsix/link2e/peek_all.mjs):
// "Korg", FileInfo {korg_file_version 1, payload_info [{type, num_items 1}]}, then length-prefixed blocks.
//   .op6all     favourites (SoundList, 1,280 bytes), global (Operator6GlobalSettings), programs (SoundListBundle)
//   .op6lib     one SoundListBundle: the favourites first (sound_list), then the 500 programs
//   .op6global  one Operator6GlobalSettings: storage = the |Operator6| block, preferences = the |System Preferences| block
//   .op6favs    one block of 1,280 bytes (the favourites); its FileInfo is inferred from the others
// A bundle item is {info (ObjectInfo, field 1), performance (field 10)}: the two blocks of a stored program. The
// librarian writes a performance's fields in number order, the unit keeps its own order: the same message.
const fileInfo = (type) => PB.create('FileInfo', { korg_file_version: 1, payload_info: [PB.create('PayloadInfo', { type, num_items: 1 })] });
function varint(n) { const out = []; do { let b = n & 0x7f; n = Math.floor(n / 128); if (n) b |= 0x80; out.push(b); } while (n); return out; }
/** A length-delimited protobuf field: tag (field no, wire type 2), length, bytes. */
function lenField(no, bytes) {
  const head = [...varint((no << 3) | 2), ...varint(bytes.length)];
  const out = new Uint8Array(head.length + bytes.length);
  out.set(head, 0);
  out.set(bytes, head.length);
  return out;
}
const join = (parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };

/** The bundle of programs: each {data} (the editor's program data) or {container} (a stored program the unit sent). */
export function bundleBytes(programs, favourites = null) {
  const items = programs.map((p) => {
    const u = p.data ? unpack(p.data) : unpack(programOf(p.container).data);
    return lenField(3, join([lenField(1, u.info), lenField(10, u.perf)]));
  });
  return join([...(favourites ? [lenField(2, favourites)] : []), ...items]);
}
/** Operator6GlobalSettings from the two blocks the unit sends. */
export const globalBytes = ({ operator6, systemPreferences }) => join([lenField(1, operator6), lenField(2, systemPreferences)]);

export const op6allFile = ({ favourites, global, programs }) => PB.writeContainer(fileInfo('.op6all'), [favourites, globalBytes(global), bundleBytes(programs)]);
export const op6libFile = ({ favourites, programs }) => PB.writeContainer(fileInfo('.op6lib'), [bundleBytes(programs, favourites)]);
export const op6globalFile = (global) => PB.writeContainer(fileInfo('.op6global'), [globalBytes(global)]);
export const op6favsFile = (favourites) => PB.writeContainer(fileInfo('.op6favs'), [favourites]);

/** What an .op6all holds: {favourites, global: {operator6, systemPreferences}, programs: [{data, name, label}]} or null. */
export function readOp6all(bytes) {
  const c = PB.readContainer(bytes);
  if (!c || c.payloads[0]?.type !== '.op6all') return null;
  const blocks = [...c.payloads.map((p) => p.bytes), ...c.more];
  let global = null;
  if (blocks.length >= 3) {
    try {
      const g = PB.decode(blocks[1], 'Operator6.Operator6GlobalSettings');
      global = { operator6: g.storage ? PB.encode(g.storage) : null, systemPreferences: g.preferences ? PB.encode(g.preferences) : null };
    } catch { global = null; }
  }
  return { favourites: blocks.length >= 3 ? blocks[0] : null, global, programs: programsOf(bytes) };
}

export const _test = { lenField, fileInfo, OPSIX_PROGRAMS, OpsixLink, sameBytes };
