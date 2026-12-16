// Korg USB link: live editing of the edit buffer (row 68e), product-neutral. Node only; used by korg.mjs.
// Reference: docs/devices/korg-opsix-link.md, section 17 (the opsix's findings and this tier's API).
//
// A page opens its session with {live: true} (alone, or with {writes: true}). The bridge then reads the edit buffer
// (WriteToBuffer of the profile's live root, liveOf in korg-profiles.mjs) and keeps it as the session's backup, and
// reads the object tree below the root (GetDeepDigest: id, path and value descriptor of every object). After that:
//   /link/korg/live {op: 'set', values: [{path, value} | {path, stored}]}
//       SetValue on objects strictly below the root, as the panel's own knobs (the profile's change type). Values
//       wait in one queue per unit, the latest per path: while a set is on the unit, newer values replace older ones
//       for the same object, and the next round sends what is there (no build-up: the unit takes about 400 a
//       second). `stored` is a value in the stored (file) form: the unit converts it (ConvertValueFromStorage) by the
//       object's descriptor. Each set is read back (GetMultipleDigests): {path, sent, value, text, taken} (taken:
//       the unit holds what was sent; otherwise value is what it holds: a clamp, or a value it ignored, as it does
//       with the wrong kind of value), superseded (a newer value of the same object went instead), rebuilt (the
//       value is a type selector: the parent's path, whose subtree the page reads again), refused {reason, why}.
//   {op: 'edit', buffer}   a whole edit buffer (ReadFromBuffer on the root), tried again until it reads back alike
//   {op: 'restore'}        the backup read when the session opened, put back the same way
//   {op: 'backup'}         that backup's bytes
//   {op: 'read'}           the edit buffer now (WriteToBuffer of the root), after the sets queued before it
// The events stream of a live session names objects by path, marks the notifications of its own sets (echo: the
// value it sent; own: other notifications within OWN_MS of a set or an edit), and leaves out the profile's quiet
// objects (meters, LEDs, the running step) unless meters=1. Objects outside the map are named with GetFullPath once.
// What is refused: anything not strictly below the root, the profile's refused patterns and LIVE_REFUSED (the
// type of a track or a patch), the denied objects; the never-list stays what it is (only SetValue, ReadFromBuffer
// and reads are sent from here).
import { liveOf, liveRefusal, matchPath } from './korg-profiles.mjs';
import { WriteBad, WriteFailed, sameValue, topFields, valueArg, valueJson } from './korg-writes.mjs';

export const LIVE_OPS = Object.freeze(['set', 'edit', 'restore', 'backup', 'read']);
export const MOST_VALUES = 512;      // values in one set request
const ECHO_MS = 2000;                // a value notification this long after a set of the same value is its echo
const OWN_MS = 300;                  // other notifications this long after a set or an edit are its own
const REFRESH_MS = 200;              // the object map is read again this long after the tree changed
const READ_MOST = 256;               // paths in one GetMultipleDigests
// notifications that change the tree: the map is read again
const STRUCTURE = new Set(['object_deleted', 'object_renamed', 'object_value_descriptor_reassigned', 'object_recall_completed',
  'object_child_changed', 'object_child_added', 'object_child_deleted', 'object_child_rearranged']);
const resultOk = (r) => !r?.result || r.result === 'RESULT_OK';
const kindOf = (line) => Object.keys(line).find((k) => k !== 'object_id' && k !== '_unknown' && k !== 'path' && k !== 'echo' && k !== 'own') || '';
/** Two Values as JSON alike (a float as the unit's 32 bits). */
function sameJson(a, b) {
  const [k] = Object.keys(b || {});
  if (!k || a?.[k] === undefined) return false;
  return k === 'float_value' ? Math.fround(a[k]) === Math.fround(b[k]) : String(a[k]) === String(b[k]);
}

/**
 * The live state of one unit: its object map, the queue of values, the echoes. io (from korg.mjs, inside the unit's
 * queue): read(service, method, wire, ms) a read, write(service, method, wire, ms) SetValue / ReadFromBuffer,
 * run(fn) the unit's queue, open() whether the link is up.
 */
export class LiveState {
  constructor(profile, timing, io) {
    Object.assign(this, { profile, timing, io, spec: liveOf(profile),
      byId: new Map(), byPath: new Map(), other: new Map(), quietIds: new Set(), echo: new Map(),
      pending: new Map(), scheduled: false, stale: true, refreshTimer: null, lastOwn: 0, editing: false, rootId: null });
  }

  // ---- the object map ----
  /** Inside the queue: read the tree below the root (ids, paths, descriptors, quiet objects). */
  async loadMap() {
    const r = await this.io.read('ObjectService', 'GetDeepDigest', { object_path: { path: this.spec.root } }, this.timing.deepMs);
    if (!resultOk(r)) throw new WriteFailed(`the unit has no ${this.spec.root} (${r.result})`, 'result', { result: r.result });
    this.byId.clear(); this.byPath.clear(); this.quietIds.clear();
    for (const [i, d] of (r.digest || []).entries()) {
      const id = String(d.object_id);
      const path = d.full_path || (i === 0 ? this.spec.root : null);
      if (!path) continue;
      if (i === 0) this.rootId = id;
      const o = { id, path, d: d.value_descriptor_id ? String(d.value_descriptor_id) : null };
      this.byId.set(id, o); this.byPath.set(path.toLowerCase(), o);
      if (this.spec.quiet.some((p) => matchPath(p, path))) this.quietIds.add(id);
    }
    this.stale = false;
    return this.byId.size;
  }
  /** The tree changed: read the map again soon (once). */
  refresh() {
    this.stale = true;
    if (this.refreshTimer) return;
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = null;
      this.io.run(async () => { if (this.stale && this.io.open()) await this.loadMap(); }).catch(() => {});
    }, REFRESH_MS);
    this.refreshTimer.unref?.();
  }
  close() { clearTimeout(this.refreshTimer); this.refreshTimer = null; for (const p of this.pending.values()) for (const w of p.waiters) w.reject(new Error('the live session ended')); this.pending.clear(); }

  // ---- notifications ----
  /**
   * A notification line (JSON) with its path, echo and own marks: {line, quiet}, or null when the object is not
   * known yet (name() first).
   */
  mark(line) {
    if (line.object_id === undefined) return { line, quiet: false };
    const id = String(line.object_id);
    const kind = kindOf(line);
    if (STRUCTURE.has(kind)) this.refresh();
    const path = this.byId.get(id)?.path ?? this.other.get(id);
    if (path === undefined) return null;
    const out = { ...line };
    if (path) out.path = path;
    const now = Date.now();
    if (kind === 'object_value_changed' && path) {
      const e = this.echo.get(path.toLowerCase());
      if (e && now - e.t < ECHO_MS && sameJson(line.object_value_changed?.value, e.v)) out.echo = true;
    } else if (this.editing || now - this.lastOwn < OWN_MS) out.own = true;
    if (this.editing && kind === 'object_value_changed') out.own = true;
    const quiet = this.quietIds.has(id) || (!!path && !this.byId.has(id) && this.spec.quiet.some((p) => matchPath(p, path)));
    return { line: out, quiet };
  }
  /** Name an object the map does not hold (GetFullPath, once; null when the unit names none: an undo manager). */
  name(id) {
    id = String(id);
    if (this.other.has(id) || this.byId.has(id)) return Promise.resolve();
    this.other.set(id, null);                                         // asked once
    return this.io.run(async () => {
      if (!this.io.open()) return;
      const r = await this.io.read('ObjectService', 'GetFullPath', { object_path: { id: BigInt(id) } }, this.timing.callMs);
      const path = resultOk(r) && typeof r.full_path === 'string' ? r.full_path : null;
      this.other.set(id, path);
      if (path && path.toLowerCase().startsWith(this.spec.root.toLowerCase() + '|')) this.refresh();   // a new object below the root
    }).catch(() => {});
  }

  // ---- setting values ----
  /** Values from a page: [{path, value} | {path, stored}] -> results in the same order. */
  async set(values) {
    if (!Array.isArray(values) || !values.length || values.length > MOST_VALUES) throw new WriteBad(`values: a list of 1 to ${MOST_VALUES} {path, value} or {path, stored}`);
    const plan = values.map((it, i) => {
      if (!it || typeof it !== 'object' || Array.isArray(it)) throw new WriteBad(`values[${i}]: {path, value} or {path, stored}`);
      if (('value' in it) === ('stored' in it)) throw new WriteBad(`values[${i}]: one of value (the unit's) or stored (the file's form)`);
      const no = liveRefusal(this.profile, it.path);
      if (no) return { refused: { path: it.path, refused: no.why, reason: no.reason } };
      let v;
      try { v = valueArg(it.value ?? it.stored); } catch (e) { throw new WriteBad(`values[${i}].${'value' in it ? 'value' : 'stored'}: ${e.message.replace(/^value[.:]? ?/, '')}`); }
      return { path: it.path, stored: 'stored' in it, v };
    });
    const out = new Array(values.length);
    const waits = [];
    plan.forEach((x, i) => {
      if (x.refused) { out[i] = x.refused; return; }
      const key = x.path.toLowerCase();
      let p = this.pending.get(key);
      if (p) for (const w of p.waiters) w.superseded = true;
      else { p = { path: x.path, waiters: [] }; this.pending.set(key, p); }
      Object.assign(p, { stored: x.stored, v: x.v });
      waits.push(new Promise((resolve, reject) => {
        const w = { superseded: false, resolve: (r) => { out[i] = w.superseded ? { ...r, superseded: true } : r; resolve(); }, reject };
        p.waiters.push(w);
      }));
    });
    if (waits.length && !this.scheduled) {
      this.scheduled = true;
      this.io.run(() => this.drain()).catch(() => {});               // the waiters hear of a failure
    }
    await Promise.all(waits);
    return out;
  }
  /** Inside the queue: send what is waiting, the latest value per object, and read it back. */
  async drain() {
    this.scheduled = false;
    const batch = [...this.pending.values()];
    this.pending.clear();
    try {
      if (!this.io.open()) throw new Error('the link is not open');
      if (this.stale) await this.loadMap();
      for (const p of batch) {
        let value = p.v;
        if (p.stored) {
          const d = await this.descriptorOf(p.path);
          const c = d ? await this.io.read('ParameterDescriptorService', 'ConvertValueFromStorage', { value_descriptor_id: BigInt(d), value: p.v }, this.timing.callMs) : null;
          if (!d || !resultOk(c) || !c.value || !Object.keys(c.value).length) { p.problem = d ? `the unit does not convert this stored value (${c?.result || 'no value'})` : 'the object has no value descriptor'; continue; }
          value = c.value;
        }
        // the unit's notification of a set comes before its answer (section 17): the echo is known before it goes
        this.lastOwn = Date.now();
        this.echo.set(p.path.toLowerCase(), { v: valueJson(value), t: this.lastOwn });
        const r = await this.io.write('ObjectService', 'SetValue', { object_path: { path: p.path }, value, change_type: this.spec.change }, this.timing.callMs);
        p.sent = value;
        p.result = r.result || 'RESULT_OK';
        this.lastOwn = Date.now();
        if (this.spec.rebuild.some((x) => matchPath(x, p.path))) { p.rebuilt = p.path.slice(0, p.path.lastIndexOf('|')); this.stale = true; }
      }
      const sent = batch.filter((p) => p.sent);
      const back = new Map();
      for (let i = 0; i < sent.length; i += READ_MOST) {
        const part = sent.slice(i, i + READ_MOST);
        const r = await this.io.read('ObjectService', 'GetMultipleDigests', { object_path: part.map((p) => ({ path: p.path })) }, this.timing.callMs);
        part.forEach((p, k) => back.set(p, r.digest?.[k] || {}));
      }
      for (const p of batch) {
        const d = back.get(p);
        const r = p.problem ? { path: p.path, taken: false, problem: p.problem }
          : { path: p.path, sent: valueJson(p.sent), result: p.result, value: valueJson(d?.value), text: d?.value_as_text ?? '',
            taken: p.result === 'RESULT_OK' && resultOk(d) && sameValue(d?.value, p.sent), ...(p.rebuilt ? { rebuilt: p.rebuilt } : {}) };
        for (const w of p.waiters) w.resolve(r);
      }
      if (this.stale) this.refresh();
    } catch (e) {
      for (const p of batch) for (const w of p.waiters) w.reject(e);
      throw e;
    }
  }
  async descriptorOf(path) {
    const o = this.byPath.get(path.toLowerCase());
    if (o?.d) return o.d;
    const d = await this.io.read('ObjectService', 'GetDigest', { object_path: { path } }, this.timing.callMs);
    if (!resultOk(d) || !d.value_descriptor_id) return null;
    const id = String(d.value_descriptor_id);
    const x = { id: String(d.object_id), path, d: id };
    this.byPath.set(path.toLowerCase(), x); this.byId.set(x.id, x);
    return id;
  }

  // ---- whole buffers ----
  /** Inside the queue: the edit buffer now. */
  async read() {
    const r = await this.io.read('ObjectService', 'WriteToBuffer', { object_path: { path: this.spec.root } }, this.timing.deepMs);
    if (!resultOk(r)) throw new WriteFailed(`WriteToBuffer ${this.spec.root}: ${r.result}`, 'result', { result: r.result });
    return Buffer.from(r.buffer || []);
  }
  /**
   * Inside the queue: a whole edit buffer, tried again (spec.edit.tries) while the unit leaves its buffer as it was.
   * A buffer that reads back changed but not as sent is not tried again: the unit took it and filled values of its
   * own (the opsix keeps an object's own default for a value the buffer leaves out, section 17).
   */
  async edit(block) {
    const most = this.spec.edit.maxBytes;
    if (!Buffer.isBuffer(block) || !block.length || block.length > most) throw new WriteBad(`buffer: 1 to ${most} bytes`);
    topFields(block);
    this.editing = true;
    try {
      const before = await this.read();
      let back = null, tries = 0;
      while (tries < this.spec.edit.tries) {
        tries++;
        const r = await this.io.write('ObjectService', 'ReadFromBuffer', { object_path: { path: this.spec.root }, buffer: block, should_be_undoable: false }, this.timing.deepMs);
        if (!resultOk(r)) throw new WriteFailed(`ReadFromBuffer ${this.spec.root}: ${r.result}`, 'result', { result: r.result });
        back = await this.read();
        if (back.equals(block) || !back.equals(before)) break;
      }
      return { bytes: block.length, tries, equal: back.equals(block), buffer: back.toString('base64') };
    } finally {
      this.lastOwn = Date.now();
      this.editing = false;
      this.refresh();
    }
  }
}
