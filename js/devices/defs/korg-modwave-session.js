// Korg modwave: the USB link as the editor's objects use it (one link per editor: g.modwaveLink).
//
// Built on korg-modwave-link.js (the reads and writes) and the page client js/core/link/korg-link.js; a USB link page
// (finding the unit, the library) can share this link through linkOf(g). What the editor's objects and hooks use:
//   linkOf(g)                    {probe, check, run(fn), writeJob(fn), state, why, unit}
//   backupAll(g)                 the complete dump: every stored sound and the settings into the Branch Library as an
//                                .mwbackup (a background job; reads only)
//   editBuffer(g) / sendEditBuffer(g, data) / storeSound(g, data)   the Performance page's link actions
//   wavetableSlots(g) / readWavetable(g, slot) / sendWavetable(g, item, slot, table)   def.wavetables' read / send
// Writes go through a writes session that first reads a complete backup (the bridge takes no write before that),
// kept in the Branch Library as an .mwbackup (not again when it equals the last one kept).

import { createKorgLink, LinkError, b64ToBytes } from '../../core/link/korg-link.js';
import { Emitter } from '../../core/emitter.js';
import { toast } from '../../core/ui/dom.js';
import { startTransfer } from '../generic/dumpjob.js';
import { modwaveReads, modwaveWrites, BACKUP_TYPES, editWhole } from './korg-modwave-link.js';
import * as F from './korg-modwave-files.js';
import * as PB from './korg-modwave-pb.js';
import * as M from './korg-modwave-model.js';
import { setWavetableNames, setScaleNames, setMultisampleNames } from './korg-modwave-perf.js';
import { setCategoryNames } from './korg-modwave-categories.js';

const TAG = 'modwave-link';
export const STATE_TEXT = {
  idle: 'Not checked yet.',
  checking: 'Looking for the modwave...',
  'no-bridge': 'Not available here: the USB link needs the desktop app or "node serve.js".',
  'no-adapter': 'No USB link: connect the modwave by USB (its network function comes with USB MIDI).',
  'no-unit': 'No modwave answers on the USB link.',
  'not-modwave': 'A Korg unit answers on the USB link, but it is not a modwave.',
  failed: 'The USB link failed.',
  open: 'Connected over the USB link.',
};
let bridgeSeen = false;
/** Whether a link bridge answered in this app (pages offer the link's actions only then). */
export const bridgeKnown = () => bridgeSeen;
const sameBytes = (a, b) => !!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]);

/** A read whose failure only leaves a part out (a lost link still throws). */
const soft = (p) => p.catch((e) => { if (e?.code === 'link-lost') throw e; return null; });

class ModwaveLink extends Emitter {
  constructor(g, { korg = null } = {}) {
    super();
    // lists: sound type -> [{rowId, uuid, name, ...}] as read last; current: the performance in use {rowId, name};
    // setListNow: the set list in use (readSetList); watch: the events reader while the USB link page shows
    Object.assign(this, { g, korg: korg || createKorgLink(), state: 'idle', why: '', unit: null, session: null, reads: null, bridge: null,
      queue: Promise.resolve(), checking: null, w: null, wavetables: null, lists: new Map(), current: null, setListNow: null, watch: null });
    this.offDestroy = g?.on?.('destroyed', () => this.close());
  }
  set(patch) { Object.assign(this, patch); this.emit('change', this); }
  get open() { return this.state === 'open' && !!this.session; }

  /** Only whether there is a bridge (no unit is asked): quick, never throws. Without one the link says so. */
  async probe() {
    if (this.bridge !== null) return this.bridge;
    const st = await this.korg.status();
    this.bridge = !!st.bridge;
    if (this.bridge) bridgeSeen = true;
    if (!this.bridge && this.state === 'idle') this.set({ state: 'no-bridge', why: STATE_TEXT['no-bridge'] });
    else this.emit('change', this);
    return this.bridge;
  }

  /** Find the modwave and open a reads session (address: a typed 169.254.x.y). Never throws. */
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
      const unit = units.find((u) => u.profile === 'modwave');
      if (!unit) {
        const state = units.length ? 'not-modwave' : found.why === 'no-adapter' ? 'no-adapter' : 'no-unit';
        return this.set({ state, why: STATE_TEXT[state] });
      }
      let session;
      try { session = await this.korg.open(unit.address, { adapter: unit.adapter?.address }); } catch (e) { return this.fail(e); }
      const id = session.identity || unit.identity || {};
      this.session = session;
      this.reads = modwaveReads(session);
      if (this.unit && this.unit.unitId !== session.unitId) this.lists.clear(); // another unit: its own library
      this.set({ state: 'open', why: STATE_TEXT.open, unit: { name: unit.name || id.product_name || 'modwave', address: unit.address,
        adapter: unit.adapter?.name || '', adapterAddress: unit.adapter?.address || '', os: id.product_version || '', unitId: session.unitId,
        product: id.product_name || 'modwave', model: id.product_model_name || '', checked: session.checked ?? unit.checked ?? false } });
      return undefined;
    })().finally(() => { this.checking = null; });
    return this.checking;
  }
  fail(e) {
    const code = e?.code;
    if (code === 'no-bridge') { this.bridge = false; return this.set({ state: 'no-bridge', why: STATE_TEXT['no-bridge'] }); }
    if (code === 'no-adapter') return this.set({ state: 'no-adapter', why: STATE_TEXT['no-adapter'] });
    if (code === 'wrong-product' || code === 'not-korg') return this.set({ state: 'not-modwave', why: STATE_TEXT['not-modwave'] });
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
  close() {
    this.dropSession();
    this.offDestroy?.();
    if (this.state === 'open') this.set({ state: 'idle', why: STATE_TEXT.idle });
  }
  async ensure() {
    if (this.open) return;
    await this.check();
    if (!this.open) throw new LinkError(this.state === 'no-bridge' ? 'no-bridge' : 'no-unit', this.why || STATE_TEXT[this.state]);
  }
  /** fn(reads, session) on the reads session, one at a time; a session the bridge closed is opened again once. */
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
        if (s === 'lost') this.set({ state: 'failed', why: `The USB link is lost${why ? ` (${why})` : ''}. Find the modwave again once it is back.` });
        else if (s === 'open' && this.state === 'failed') this.set({ state: 'open', why: STATE_TEXT.open });
        else if (s === 'closed' && this.state === 'open') this.watch = null;
      },
    });
    return () => { if (this.session === session) { this.watch?.stop(); this.watch = null; } };
  }

  /**
   * The sounds of one type (a SOUND_TYPES number) as read last, or read now (fresh): [{rowId, uuid, name, category,
   * subCategory, author, collection, index, writeProtected}]. Wavetables also name the oscillators' lists.
   */
  async soundList(type, { fresh = false } = {}) {
    if (this.lists.has(type) && !fresh) return this.lists.get(type);
    const list = await this.run((reads) => reads.list(type));
    // the type's category names as the unit gives them (OS 2.2 and later; an older OS has no such call: the 2.2.1
    // names stay)
    if (!this.categoriesRead?.has(type)) {
      (this.categoriesRead ??= new Set()).add(type);
      await this.run((reads) => reads.categories(type)).then((names) => setCategoryNames(type, names), () => {});
    }
    return this.keepList(type, list);
  }
  /** A list of one type read elsewhere (a write job reads it back on its writes session), kept as the type's. */
  keepList(type, list) {
    this.lists.set(type, list);
    if (type === 19) {
      this.wavetables = list;
      setWavetableNames(list.map((x) => [x.uuid, x.name])); // the oscillators' wavetable lists name the user's tables
      this.g?.emit?.('refresh');
    }
    // the Scale List's and the velocity layers' lists name the user's scales and multisamples
    if (type === 8) setScaleNames(list.map((x) => [x.uuid, x.name]));
    if (type === 2) setMultisampleNames(list.map((x) => [x.uuid, x.name]));
    this.emit('change', this);
    return list;
  }
  /** What the unit uses now: the performance ({rowId, name}) and the set list (readSetList); either null if not read. */
  async inUse() {
    const r = await this.run(async (reads) => ({ current: await soft(reads.current()), setListNow: await soft(reads.readSetList()) }));
    this.set(r);
    return r;
  }

  /** The writes session (its backup read first and kept in the Branch Library). */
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
      const writes = modwaveWrites(session);
      const backup = await writes.backup({ onProgress, signal });
      const kept = await this.keepBackup(backup.bytes);
      this.w = { session, writes, backup, kept, jobs: 0 };
      return this.w;
    } catch (e) { session.close(); throw e; }
  }
  dropWriter() { const w = this.w; this.w = null; w?.session.close(); }
  /** work(w) on the writes session, one at a time with the reads; nothing is retried after a failed write. */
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
  /** A backup read before writing, as an .mwbackup entry of the Branch Library ({id, name, again} or null). */
  async keepBackup(bytes) {
    const lib = this.g?.host?.library;
    if (!lib || !this.g.entry) return null;
    const unitId = this.unit?.unitId || '';
    const kept = (await lib.list(this.g.entry.id)).filter((e) => e.kind === 'mwbackup' && e.linkBackup && (e.unitId || '') === unitId)
      .sort((x, y) => (y.created || 0) - (x.created || 0))[0];
    if (kept && sameBytes(kept.bytes, bytes)) return { id: kept.id, name: kept.name, again: true };
    const name = `${this.g.entry.model} before writing, ${new Date().toLocaleString()}`;
    const id = await lib.put({ device: this.g.entry.id, name, bytes, kind: 'mwbackup', linkBackup: true, unitId,
      notes: `Read over the USB link before writing to the modwave${this.unit?.os ? ` (OS ${this.unit.os})` : ''}.` });
    this.g.emit?.('library', name);
    return { id, name, again: false };
  }

  /** The unit's wavetables: [{rowId, uuid, name, writeProtected}] (kept for the Wavetables page's slot list). */
  async wavetableList({ fresh = false } = {}) {
    if (this.wavetables && !fresh) return this.wavetables;
    return this.soundList(19, { fresh: true });
  }
}

/** The link of an editor (made once per editor; opts.korg: a page client, for tests). */
export function linkOf(g, opts = {}) {
  if (!g.modwaveLink) g.modwaveLink = new ModwaveLink(g, opts);
  return g.modwaveLink;
}

// ------------------------------------------------------------------ the complete dump (reads only)
/** Every stored sound (BACKUP_TYPES), both settings blocks and the calibration as an .mwbackup: {bytes, count}. */
export async function readBackup(reads, session, { onProgress, signal } = {}) {
  const rows = new Map();
  for (const type of BACKUP_TYPES) rows.set(type, await reads.rows(type, { signal }));
  const total = [...rows.values()].reduce((a, l) => a + l.length, 0) + 1;
  let done = 0;
  const bySection = new Map(F.BACKUP_SECTIONS.map((s) => [s, []]));
  for (const type of BACKUP_TYPES) {
    const t = F.SOUND_TYPES.find((x) => x.type === type);
    for (const row of rows.get(type)) {
      if (signal?.aborted) throw new LinkError('aborted', 'Stopped.');
      const data = await session.exportRow(row, { signal });
      if (!data.length) throw new LinkError('bad-reply', `The unit gave no data for row ${row} (${t.label}).`);
      bySection.get(t.section).push(data);
      done++;
      onProgress?.(done, total, t.label);
    }
  }
  const { systemPreferences, product, calibration } = await reads.readSettings({ signal });
  onProgress?.(total, total, 'Settings');
  bySection.get('SystemPreferences').push(systemPreferences);
  bySection.get('Product').push(product);
  bySection.get('Calibration').push(calibration);
  const file = F.newFile('Backup', F.BACKUP_SECTIONS.map((type) => ({ type, items: bySection.get(type) })));
  return { bytes: F.writeFile(file), count: done };
}

const NEEDS = 'The modwave\'s USB link needs the desktop app or "node serve.js".';
/** Complete dump: the whole unit into the Branch Library as an .mwbackup (a background job). */
export async function backupAll(g) {
  const L = linkOf(g);
  if (!(await L.probe())) { toast(`The modwave's complete dump is its USB link backup. ${NEEDS}`, 'warn', 8000); return; }
  if (g.job) { toast(`A ${g.job.title.toLowerCase()} is running; wait for it or stop it first.`, 'warn'); return; }
  startTransfer(g, {
    title: 'Backing up the modwave', text: 'Every performance, program, wavetable, preset, scale and set list, and the settings, over the USB link (an .mwbackup, as the Editor/Librarian saves it).',
    exclusive: false, hold: false, tag: TAG, direction: 'read',
    leave: 'The modwave is being backed up over the USB link. Leave and stop?',
    run: async (io) => {
      const r = await L.run((reads, session) => readBackup(reads, session, { signal: io.signal, onProgress: (n, of, what) => { io.tally(0); io.progress(n, of, what); } }));
      await g.host.library.put({ device: g.entry.id, name: `${g.entry.model} backup ${new Date().toLocaleString()}`, bytes: r.bytes, kind: 'mwbackup',
        notes: `${r.count} stored sounds and the settings, read over the USB link${L.unit?.os ? ` (OS ${L.unit.os})` : ''}` });
      io.tally(r.bytes.length);
      return r.bytes.length;
    },
    done: (t) => `${g.entry.model} backed up (${t}): an .mwbackup entry in the Branch Library (Export there gives the file).`,
  });
}

/** What a write's toast says of the backup its writes session read first ('' after the first write). */
export const keptText = (w) => (!w?.fresh || !w.kept ? '' : w.kept.again
  ? ' The modwave was backed up first (the same as the last backup in the Branch Library).'
  : ` The modwave was backed up first: "${w.kept.name}" in the Branch Library.`);

/**
 * A write as a background job (status line, Stop): the writes session reads its backup first when it opens (kept in
 * the Branch Library), then work(w, io) runs. done(result, w) -> the toast (the backup's words are added). Resolves
 * with work's result; undefined when it was stopped or failed (the job says why; what was written stays written).
 */
export function writeTransfer(g, { title, text, work, done }) {
  if (g.job) { toast(`A ${g.job.title.toLowerCase()} is running; wait for it or stop it first.`, 'warn'); return Promise.resolve(undefined); }
  const L = linkOf(g);
  let said = null;
  return startTransfer(g, {
    title, text, exclusive: false, hold: false, tag: TAG, direction: 'send',
    leave: 'The modwave is being written over the USB link. Leave and stop? What was written already stays written.',
    stopped: 'Stopped. What was written already stays written; the backup is in the Branch Library.',
    run: (io) => L.writeJob(async (w) => {
      const r = await work(w, io);
      said = done?.(r, w) ?? null;
      if (said) said = `${said.replace(/\.?$/, '.')}${keptText(w)}`;
      return r;
    }, { signal: io.signal, onProgress: (n, of) => io.progress(n, of, 'Backing up the modwave first') }),
    done: (t) => (said ? `${said} (${t})` : null),
  }).then((r) => (r === null ? undefined : r));
}

/** A new random uuid (16 bytes, version 4) for a sound that is new to the unit. */
export function newUuid() {
  const b = new Uint8Array(16);
  globalThis.crypto.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  return b;
}

/**
 * A sound's ObjectInfo as a user's sound: write protection taken off (a copy of a factory sound is the user's);
 * fields: what else to set (uuid for an overwrite, name ...). Bytes in, bytes out.
 */
export function userInfo(infoBytes, fields = {}) {
  let info;
  try { info = PB.decode(infoBytes, 'ObjectInfo'); } catch { info = PB.create('ObjectInfo', {}); }
  delete info.write_protected;
  Object.assign(info, fields);
  return PB.encode(info);
}

// ------------------------------------------------------------------ the Performance and Program pages
/** The edit buffer (the performance in use with its unsaved edits) as editor data: {data, name}. */
export async function editBuffer(g) {
  const e = await linkOf(g).run((reads) => reads.readEditBuffer());
  // the digest's ObjectInfo (JSON: bytes as base64): what a file keeps of it
  const x = e.info || {};
  const fields = { name: e.name || x.name || 'Performance' };
  if (typeof x.uuid === 'string' && x.uuid) fields.uuid = b64ToBytes(x.uuid);
  for (const k of ['author', 'instrument_main_category', 'instrument_sub_category']) if (x[k] !== undefined) fields[k] = x[k];
  let info;
  try { info = PB.encode(PB.create('ObjectInfo', fields)); } catch { info = PB.encode(PB.create('ObjectInfo', { name: fields.name })); }
  return { data: M.pack('perf', e.perf, info), name: fields.name, rowId: e.rowId };
}
/** A performance into the edit buffer (heard at once; nothing stored). */
export async function sendEditBuffer(g, data) {
  const u = M.unpack(data);
  if (u?.kind !== 'perf') throw new Error('Only a performance goes into the edit buffer.');
  const msg = Uint8Array.from(u.msg);
  return writeTransfer(g, { title: 'Sending to the edit buffer', text: 'The performance into the modwave\'s edit buffer over the USB link; nothing is stored.',
    work: (w) => editWhole(w.writes, msg),
    done: (r) => (r?.equal === false ? 'Sent to the edit buffer; the modwave read it back with differences (it sets some values itself)' : 'Sent to the edit buffer and read back the same; nothing stored') });
}
/**
 * A performance or program stored on the modwave as a new sound, its name kept (a new uuid, 'new'; checked on the unit
 * 2026-12-16: 'unique' renamed the record "Airy Plucks_2" and left the sound's own name). A copy of a factory sound is
 * stored as the user's (not write-protected). The list is read again.
 */
export async function storeSound(g, data) {
  const u = M.unpack(data);
  if (!u) throw new Error('No sound to store.');
  const type = M.KINDS[u.kind].type;
  // a new uuid, stored as new: the name stays (the unit's Make Unique adds "_2" to the record's name only, so the
  // record and the sound's own name would differ); the bridge reads it back byte for byte
  const item = F.writeItem({ type, data: Uint8Array.from(u.msg), info: userInfo(u.info, { uuid: newUuid() }) });
  const r = await writeTransfer(g, { title: `Storing the ${M.KINDS[u.kind].label.toLowerCase()}`, text: 'A new sound on the modwave over the USB link.',
    work: (w) => w.writes.sound(item, 'new'),
    done: (res) => `Stored on the modwave${res?.name ? ` as "${res.name}"` : ''}${res?.row ? ` (row ${res.row})` : ''}, read back ${res?.equal === false ? 'with differences' : 'the same'}` });
  const t = F.TYPE_BY_PAYLOAD.get(type)?.type;
  if (r && t) linkOf(g).soundList(t, { fresh: true }).catch(() => {});
  return r;
}

// ------------------------------------------------------------------ the Wavetables page (def.wavetables)
/** Slots: "New" and the unit's wavetables once listed (read in the background when a bridge is there). */
export function wavetableSlots(g) {
  const L = linkOf(g);
  if (!L.wavetables && bridgeSeen && !L.listing) {
    L.listing = L.wavetableList().catch(() => null).finally(() => { L.listing = null; });
  }
  return [{ id: 'new', label: 'New wavetable' },
    ...(L.wavetables || []).map((x, i) => ({ id: x.rowId, label: String(i + 1).padStart(3, '0'), name: x.name, readOnly: x.writeProtected }))];
}
/** The WaveTable item of a row (its stored bytes). */
export async function readWavetable(g, slot) {
  if (slot === 'new' || !Number(slot)) throw new Error('Select one of the modwave\'s wavetables to read.');
  const r = await linkOf(g).run((reads) => reads.read(Number(slot)));
  return r.data;
}
/**
 * A WaveTable item onto the unit: 'new' stores it as a new wavetable (mode 'new', its name kept): with its own uuid
 * when the unit has no sound with it, so performances that use it find it (a bundle's or backup's table), otherwise
 * with a fresh one (a copy). A row of a user wavetable is replaced in place ('overwrite': the item takes that row's
 * uuid). The frames go as they are (the bridge's raw WaveTable kind) and are read back byte for byte. The list is
 * read again afterwards.
 */
export async function sendWavetable(g, item, slot) {
  const L = linkOf(g);
  // never a factory mark on what is sent (a factory wavetable's bytes would make a write-protected user row, which
  // the link can neither replace nor delete)
  const x = F.readItem(item);
  if (!x || x.type !== 'WaveTable') throw new Error('That is not a modwave wavetable.');
  let bytes, mode = 'new';
  if (slot === 'new') {
    let uuid = null;
    try { uuid = PB.decode(x.info, 'ObjectInfo').uuid; } catch { /* no ObjectInfo fields: a fresh uuid */ }
    const taken = uuid?.length === 16 ? Number((await L.run((reads, session) => session.rowIds([Uint8Array.from(uuid)])))[0] || 0) > 0 : true;
    bytes = F.writeItem({ type: x.type, version: x.version, data: x.data, info: userInfo(x.info, taken ? { uuid: newUuid() } : {}) });
  } else {
    const row = (L.wavetables || []).find((y) => y.rowId === Number(slot));
    if (!row) throw new Error('That wavetable is not in the list read from the modwave: read the list again.');
    if (row.writeProtected) throw new Error(`${row.name} is a factory wavetable: it cannot be replaced.`);
    bytes = F.writeItem({ type: x.type, version: x.version, data: x.data, info: userInfo(x.info, { uuid: Uint8Array.from(row.uuid) }) });
    mode = 'overwrite';
  }
  const r = await writeTransfer(g, { title: 'Sending the wavetable', text: 'A wavetable onto the modwave over the USB link.', work: (w) => w.writes.sound(bytes, mode) });
  if (r === undefined) throw new Error('The wavetable was not sent: the job says why.');
  L.wavetableList({ fresh: true }).catch(() => {});
  return r;
}
