// Korg USB link: the write stage (the Sound Librarian's sending sequences). Node only; used by korg.mjs.
// Reference: docs/devices/korg-opsix-link.md, sections 8.5 (the librarian's sequences) and 15.4 (the write tier).
//
// Nothing here is reached through the raw call of a page: /link/korg/call stays read-only. A page asks for one
// step of a sequence ({step: 'program', ...}); the bridge runs the whole step on the unit's queue, by exact object
// path, in the librarian's order, and reads back what it wrote. The rules:
//   - a step runs only in a session opened with {writes: true} (ClientService.Add / SetDateTime on open, Remove on
//     close, as the librarian does), and only after that session read a full backup (every program slot, the
//     favourites and both settings blocks: the librarian's "Receive All Data"), observed by the bridge itself;
//   - the never-list and the update objects stay refused (write guard below, on top of the read guard);
//   - after a lost link, a timeout or a read-back that differs, the session's writes stop where they were and do not
//     resume: a new writes session (and a new backup) is needed.
// What is product-specific (slot uuids, paths, the settings that may be sent) comes from the profile's `writes`.
//
// Two kinds of library (the profile's writes.mode):
//   'slots' (the opsix): a fixed number of program slots, each a fixed uuid. The backup is every slot.
//   'rows'  (the modwave): a database of sounds of several types, by uuid and row id, without slots. The backup is
//           every row of every stored type (listed with GetIdsMatchingDataTypes, one type a call, then exported),
//           the settings blocks and the product's other backup reads (the calibration). Reference:
//           docs/devices/korg-link-products.md, section 2.2.
import { deniedOf, liveOf, liveRefusal, neverOf, readsOf, writesOf } from './korg-profiles.mjs';

/** Every step name; a product has those of its kind (stepNames). */
export const STEPS = Object.freeze(['program', 'reload', 'select', 'favourites', 'global', 'edit', 'sound', 'setlist', 'param', 'metadata', 'delete']);
const SLOT_STEPS = Object.freeze(['program', 'reload', 'select', 'favourites', 'global', 'edit']);
const ROW_STEPS = Object.freeze(['sound', 'reload', 'select', 'setlist', 'global', 'edit', 'param', 'metadata', 'delete']);
/** The steps of a product's writes ([] for a product without writes). */
export const stepNames = (spec) => (!spec ? [] : spec.mode === 'rows' ? ROW_STEPS : SLOT_STEPS);

export class WriteRefused extends Error { constructor(why, reason) { super(why); this.reason = reason; } }   // 403, nothing sent
export class WriteBad extends Error {}                                                                     // 400, nothing sent
export class WriteFailed extends Error { constructor(why, error, detail = {}) { super(why); this.error = error; this.detail = detail; } }   // sent; the unit said no or reads back otherwise

// ---------------------------------------------------------------------------------------------------------------
// protobuf at the top level, without tables: [{no, wt, start, end}] (start: the tag; end: after the value)
// ---------------------------------------------------------------------------------------------------------------
function varint(buf, pos) {
  let v = 0n, shift = 0n;
  for (;;) {
    if (pos >= buf.length) throw new WriteBad('not a protobuf block (truncated)');
    const b = buf[pos++];
    v |= BigInt(b & 0x7f) << shift;
    if (!(b & 0x80)) return [v, pos];
    shift += 7n;
    if (shift > 63n) throw new WriteBad('not a protobuf block (varint)');
  }
}
/** The top-level fields of a protobuf block. Throws WriteBad if it is not one. */
export function topFields(buf) {
  const out = [];
  let pos = 0;
  while (pos < buf.length) {
    const start = pos;
    let tag; [tag, pos] = varint(buf, pos);
    const no = Number(tag >> 3n), wt = Number(tag & 7n);
    if (no < 1 || no > 536870911) throw new WriteBad('not a protobuf block (field number)');
    if (wt === 0) [, pos] = varint(buf, pos);
    else if (wt === 1) pos += 8;
    else if (wt === 5) pos += 4;
    else if (wt === 2) { let n; [n, pos] = varint(buf, pos); pos += Number(n); }
    else throw new WriteBad('not a protobuf block (wire type)');
    if (pos > buf.length) throw new WriteBad('not a protobuf block (truncated)');
    out.push({ no, wt, start, end: pos });
  }
  return out;
}
/** The value bytes of a length-delimited field. */
function valueOf(buf, f) { const [, p] = varint(buf, f.start); const [, q] = varint(buf, p); return buf.subarray(q, f.end); }

/**
 * A settings block for the unit: the unit's present block with the fields numbered in `set` taken from the page's
 * block, every other field the unit's own. A settings field the page's block leaves out is left out too: a stored
 * message omits a value at its default (0, off), and the librarian likewise puts every setting it shows. Fields in
 * number order, as the unit writes them, so the unit's own block comes out byte for byte.
 */
export function mergeBlock(unitBlock, pageBlock, set) {
  const mine = topFields(unitBlock), theirs = topFields(pageBlock);
  const nos = [...new Set([...mine.filter((f) => !set.includes(f.no)).map((f) => f.no), ...theirs.filter((f) => set.includes(f.no)).map((f) => f.no)])].sort((a, b) => a - b);
  const parts = [];
  for (const no of nos) {
    const [src, list] = set.includes(no) ? [pageBlock, theirs] : [unitBlock, mine];
    for (const f of list) if (f.no === no) parts.push(src.subarray(f.start, f.end));
  }
  return Buffer.concat(parts.map((p) => Buffer.from(p)));
}
/** Field numbers whose bytes differ between two blocks (among `only` if given). */
export function differingFields(a, b, only = null) {
  const by = (buf) => { const m = new Map(); for (const f of topFields(buf)) m.set(f.no, Buffer.concat([m.get(f.no) || Buffer.alloc(0), buf.subarray(f.start, f.end)])); return m; };
  const x = by(a), y = by(b);
  return [...new Set([...x.keys(), ...y.keys()])].filter((no) => (!only || only.includes(no)) && !(x.get(no) || Buffer.alloc(0)).equals(y.get(no) || Buffer.alloc(0))).sort((p, q) => p - q);
}

// Settings inside a message field: a `set` entry is a field number (the whole field) or a path of field numbers
// ([1, 11]: field 11 of the message in field 1; the modwave's Dwx.Product holds all its settings in field 1).
const isNested = (set) => set.some((s) => Array.isArray(s));
const EMPTY = Buffer.alloc(0);
function varintBytes(n) { const out = []; let v = BigInt(n); do { let b = Number(v & 0x7fn); v >>= 7n; if (v) b |= 0x80; out.push(b); } while (v); return Buffer.from(out); }
const lenField = (no, bytes) => Buffer.concat([varintBytes((no << 3) | 2), varintBytes(bytes.length), bytes]);
/** The one message field `no` of a block (its value bytes), null if absent; refused if it is not a single message. */
function innerOf(buf, no) {
  const list = topFields(buf).filter((f) => f.no === no);
  if (!list.length) return null;
  if (list.length > 1 || list[0].wt !== 2) throw new WriteRefused(`field ${no} of a settings block is not one message`, 'bad-block');
  const v = valueOf(buf, list[0]);
  topFields(v);
  return Buffer.from(v);
}
const groupSet = (set) => {
  const by = new Map();
  for (const s of set) { const [head, ...rest] = Array.isArray(s) ? s : [s]; if (!by.has(head)) by.set(head, []); by.get(head).push(rest); }
  return by;
};
/** mergeBlock for nested settings paths: the unit's block with the page's values at the paths in `set`. */
export function mergeNested(unitBlock, pageBlock, set) {
  const by = groupSet(set);
  const mine = topFields(unitBlock), theirs = topFields(pageBlock);
  const whole = (no) => by.get(no)?.some((r) => !r.length);
  const nos = [...new Set([...mine.map((f) => f.no), ...[...by.keys()].filter((no) => theirs.some((f) => f.no === no) || mine.some((f) => f.no === no))])].sort((a, b) => a - b);
  const parts = [];
  for (const no of nos) {
    if (!by.has(no)) { for (const f of mine) if (f.no === no) parts.push(unitBlock.subarray(f.start, f.end)); continue; }
    if (whole(no)) { for (const f of theirs) if (f.no === no) parts.push(pageBlock.subarray(f.start, f.end)); continue; }
    const u = innerOf(unitBlock, no), p = innerOf(pageBlock, no);
    const inner = mergeNested(u ?? EMPTY, p ?? EMPTY, by.get(no));
    if (u === null && !inner.length) continue;
    if (u !== null && inner.equals(u)) { for (const f of mine) if (f.no === no) parts.push(unitBlock.subarray(f.start, f.end)); continue; }
    parts.push(lenField(no, inner));
  }
  return Buffer.concat(parts.map((p) => Buffer.from(p)));
}
/**
 * Where two blocks differ, down to the paths of `set`: [{path ('1.11', '24'), inSet}]. A field outside `set` is
 * compared whole; a field that holds set paths is compared inside.
 */
export function differingPaths(a, b, set, prefix = '') {
  const by = groupSet(set);
  const fa = topFields(a), fb = topFields(b);
  const bytes = (buf, list, no) => Buffer.concat(list.filter((f) => f.no === no).map((f) => buf.subarray(f.start, f.end)));
  const out = [];
  for (const no of [...new Set([...fa.map((f) => f.no), ...fb.map((f) => f.no)])].sort((x, y) => x - y)) {
    const path = prefix + no;
    const rests = by.get(no);
    if (rests && !rests.some((r) => !r.length)) {
      out.push(...differingPaths(innerOf(a, no) ?? EMPTY, innerOf(b, no) ?? EMPTY, rests, path + '.'));
      continue;
    }
    if (!bytes(a, fa, no).equals(bytes(b, fb, no))) out.push({ path, inSet: !!rests });
  }
  return out;
}
/** The value bytes at a path of field numbers (null: absent). */
function bytesAt(buf, path) {
  let cur = buf;
  for (const no of path) { cur = innerOf(cur, no); if (cur === null) return null; }
  return cur;
}
/** A Bool/IntParameter message that is on: its field 1 (value) is not 0. */
function paramOn(inner) {
  if (!inner) return false;
  for (const f of topFields(inner)) if (f.no === 1 && f.wt === 0 && varint(inner, varint(inner, f.start)[1])[0] !== 0n) return true;
  return false;
}

// ---------------------------------------------------------------------------------------------------------------
// the stored program container: "Korg", u32 length + FileInfo, then u32 length + each payload FileInfo lists
// ---------------------------------------------------------------------------------------------------------------
export function readContainer(codec, buf) {
  if (buf.length < 12 || buf.toString('latin1', 0, 4) !== 'Korg') throw new WriteBad('not a Korg container');
  const n = buf.readUInt32LE(4);
  if (8 + n > buf.length) throw new WriteBad('the container is cut short');
  let info;
  try { info = codec.decode('FileInfo', buf.subarray(8, 8 + n)); } catch { throw new WriteBad('the container\'s FileInfo cannot be read'); }
  const payloads = [];
  let i = 8 + n;
  for (const p of info.payload_info || []) {
    if (i + 4 > buf.length) throw new WriteBad('the container is cut short');
    const len = buf.readUInt32LE(i);
    if (i + 4 + len > buf.length) throw new WriteBad('the container is cut short');
    payloads.push({ type: p.type || '', version: p.version ?? 0, items: p.num_items ?? 0, bytes: buf.subarray(i + 4, i + 4 + len) });
    i += 4 + len;
  }
  if (i !== buf.length) throw new WriteBad('the container holds more than its FileInfo lists');
  return { info, payloads };
}

// ---------------------------------------------------------------------------------------------------------------
// the backup a writes session must read first, as the bridge sees the session's reads go by
// ---------------------------------------------------------------------------------------------------------------
const MOST_BACKUP_ROWS = 262144;   // the rows one listing may name (a modwave with every expansion: about 5,000)
export class Backup {
  /** spec: the profile's writes; enums: the product's ENUMS (data types named in a request). */
  constructor(spec, enums = {}) {
    this.spec = spec;            // the profile's writes
    this.rows = new Map();       // slots: slot -> row id; rows: data type -> Set of row ids (its last listing)
    this.exported = new Set();   // row ids read with ExportToBuffer
    this.buffers = new Set();    // backup paths read with WriteToBuffer (lower case)
    this.calls = new Set();      // rows: the other backup reads that answered ("Service.Method")
    this.types = new Map(Object.entries(enums['SoundDatabase.DataType'] || {}).map(([n, name]) => [name, Number(n)]));
  }
  /** A read that went through and its decoded answer. */
  observe(service, method, wire, response) {
    if (!response || (response.result !== undefined && response.result !== 'RESULT_OK')) return;
    const what = `${service}.${method}`;
    if (this.spec.mode === 'rows') { this.observeRows(what, wire, response); return; }
    if (what === 'SoundLibraryService.GetRowIdsForUuids') {
      const uuids = wire.uuid || [], rows = response.row_id || [];
      if (uuids.length !== rows.length) return;
      uuids.forEach((u, i) => { const slot = this.spec.slotOf(u); if (slot && BigInt(rows[i]) > 0n) this.rows.set(slot, BigInt(rows[i])); });
    } else if (what === 'SoundLibraryService.ExportToBuffer') {
      const asked = wire.row_id || [], got = response.buffer || [];
      if (asked.length !== got.length) return;
      asked.forEach((r, i) => { if (got[i]?.length) this.exported.add(BigInt(r)); });
    } else if (what === 'ObjectService.WriteToBuffer' && wire.object_path?.path !== undefined && response.buffer?.length) {
      const p = wire.object_path.path.toLowerCase();
      if (this.spec.backup.some((b) => b.toLowerCase() === p)) this.buffers.add(p);
    }
  }
  /**
   * rows: the listings of the stored types, their rows exported, the settings blocks and the other backup reads.
   * Once complete, the backup stays complete: a later listing (a sound stored since) does not undo it.
   */
  observeRows(what, wire, response) {
    if (this.done) return;
    this.observeRow(what, wire, response);
    const listed = [...this.rows.values()].reduce((a, s) => a + s.size, 0);
    if (this.rows.size === this.spec.rows.length && this.exported.size >= listed && this.progress().complete) this.done = true;
  }
  observeRow(what, wire, response) {
    if (what === 'SoundLibraryService.GetIdsMatchingDataTypes') {
      const asked = wire.data_type || [];
      if (asked.length !== 1) return;                                // one type a listing: its rows are its own
      const type = typeof asked[0] === 'number' ? asked[0] : this.types.get(asked[0]);
      if (!this.spec.rows.includes(type)) return;
      const pairs = response.row_id_sparse_set || [];
      const rows = new Set();
      for (let i = 0; i + 1 < pairs.length; i += 2) {
        const a = BigInt(pairs[i]), b = BigInt(pairs[i + 1]);
        if (a < 0n || b - a > BigInt(MOST_BACKUP_ROWS)) return;
        for (let r = a; r < b; r++) { rows.add(r); if (rows.size > MOST_BACKUP_ROWS) return; }
      }
      this.rows.set(type, rows);
    } else if (what === 'SoundLibraryService.ExportToBuffer') {
      const asked = wire.row_id || [], got = response.buffer || [];
      if (asked.length !== got.length) return;
      asked.forEach((r, i) => { if (got[i]?.length) this.exported.add(BigInt(r)); });
    } else if (what === 'ObjectService.WriteToBuffer' && wire.object_path?.path !== undefined && response.buffer?.length) {
      const p = wire.object_path.path.toLowerCase();
      if (this.spec.backup.some((b) => b.toLowerCase() === p)) this.buffers.add(p);
    } else if ((this.spec.backupCalls || []).some(([s, m]) => `${s}.${m}` === what)) {
      this.calls.add(what);
    }
  }
  /**
   * How far the backup is. slots: {slots, of, buffers, missing, complete}. rows: {types, of, rows, ofRows, buffers,
   * missing (settings blocks, then other reads, then "<type> list" for a type not listed yet), complete}.
   */
  progress() {
    if (this.spec.mode === 'rows') {
      let rows = 0, ofRows = 0;
      for (const t of this.spec.rows) for (const r of this.rows.get(t) || []) { ofRows++; if (this.exported.has(r)) rows++; }
      const missing = [...this.spec.backup.filter((b) => !this.buffers.has(b.toLowerCase())),
        ...(this.spec.backupCalls || []).map(([s, m]) => `${s}.${m}`).filter((c) => !this.calls.has(c)),
        ...this.spec.rows.filter((t) => !this.rows.has(t)).map((t) => `type ${t} list`)];
      const types = this.spec.rows.filter((t) => this.rows.has(t)).length;
      return { types, of: this.spec.rows.length, rows, ofRows, buffers: this.spec.backup.length - this.spec.backup.filter((b) => !this.buffers.has(b.toLowerCase())).length,
        missing, complete: !!this.done || (!missing.length && rows === ofRows) };
    }
    let slots = 0;
    for (let s = 1; s <= this.spec.slots; s++) if (this.rows.has(s) && this.exported.has(this.rows.get(s))) slots++;
    const missing = this.spec.backup.filter((b) => !this.buffers.has(b.toLowerCase()));
    return { slots, of: this.spec.slots, buffers: this.spec.backup.length - missing.length, missing, complete: slots === this.spec.slots && !missing.length };
  }
  get complete() { return this.progress().complete; }
}

// ---------------------------------------------------------------------------------------------------------------
// the write guard: under the read guard's rules, the librarian's writes by exact path only
// ---------------------------------------------------------------------------------------------------------------
/** The object paths each write method may name (exact, compared without case). */
export function writePaths(spec) {
  const p = spec.paths;
  const some = (list) => [...new Set(list.filter((x) => typeof x === 'string'))];
  const sl = spec.setList;
  return {
    'ObjectService.ReadFromBuffer': some([p.favourites, ...spec.global.map((g) => g.path), p.object]),
    'ObjectService.CopyFromDatabase': some([p.object]),
    'ObjectService.SetValue': some([p.select, p.favouriteSlot, p.gadget, ...(spec.select || []).flatMap((s) => [s.path, s.letGo]), p.setListSlot,
      ...(sl ? [sl.name, ...Array.from({ length: sl.items }, (_, i) => sl.item(i))] : [])]),
  };
}
/**
 * Live editing (the profile's live root, korg-profiles.mjs liveOf / liveRefusal): in a product whose write steps edit
 * live (writes.paths.liveEdit: the modwave's param step), SetValue may also name an object strictly below the edit
 * buffer's root that no refused pattern names (LIVE_REFUSED and the profile's own), and nothing else beyond
 * writePaths. The live tier's own sets (korg-live.mjs) do not go through write steps.
 */
const belowLiveEdit = (profile, path) => typeof profile?.writes?.paths?.liveEdit === 'string' && liveRefusal(profile, path) === null;
/** Throws unless the call may go out from a write step. */
export function checkWrite(profile, service, method, wire) {
  const what = `${service}.${method}`;
  const listed = (t) => (t[service] || []).includes(method);
  if (listed(neverOf(profile))) throw new WriteRefused(`${what} is never sent`, 'never');
  if (!profile?.writes) throw new WriteRefused(`${profile?.name || 'this product'} takes no writes from this bridge`, 'no-writes');
  const write = listed(writesOf(profile));
  if (!write && !listed(readsOf(profile))) throw new WriteRefused(`${what} is not one of the librarian's calls`, 'not-a-write');
  const paths = [];
  const walk = (x) => { for (const [k, v] of Object.entries(x || {})) { if (k === 'object_path') paths.push(v); else if (v && typeof v === 'object' && !Buffer.isBuffer(v) && !Array.isArray(v)) walk(v); } };
  walk(wire);
  const denied = deniedOf(profile).map((d) => d.toLowerCase());
  for (const op of paths) {
    if (op?.path === undefined) throw new WriteRefused(`${what}: a write step names objects by path only`, 'by-id');
    const k = op.path.toLowerCase();
    if (denied.some((d) => k === d || k.startsWith(d + '|'))) throw new WriteRefused(`${what}: ${op.path} belongs to the system updater or debug settings`, 'denied-path');
  }
  const allowed = writePaths(profile.writes)[what];
  const live = what === 'ObjectService.SetValue' ? (op) => belowLiveEdit(profile, op.path) : () => false;
  if (write && allowed && !paths.every((op) => allowed.some((a) => a.toLowerCase() === op.path.toLowerCase()) || live(op))) {
    throw new WriteRefused(`${what} may name only ${allowed.join(', ')}${profile.writes.paths?.liveEdit ? ` or an object below ${liveOf(profile).root} that is edited live` : ''}`, 'path');
  }
}

// ---------------------------------------------------------------------------------------------------------------
// the steps
// ---------------------------------------------------------------------------------------------------------------
const b64 = (v, where) => {
  if (typeof v !== 'string' || v.length % 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(v)) throw new WriteBad(`${where}: bytes as base64 are expected`);
  return Buffer.from(v, 'base64');
};
const resultOk = (r) => r.result === undefined || r.result === 'RESULT_OK';
const intOf = (v) => (v?.int_64_value ?? v?.int_value);
/** A row id from a page: a whole number or its digits, 1 or more. */
function rowArg(v, where = 'row') {
  const okNum = (typeof v === 'number' && Number.isSafeInteger(v)) || (typeof v === 'string' && /^\d{1,19}$/.test(v));
  const n = okNum ? BigInt(v) : 0n;
  if (n < 1n) throw new WriteBad(`${where}: a row of the unit's library (a whole number from 1) is expected`);
  return n;
}
/** An object path as the unit names it (|Name|Name): '' if it is one. */
function pathProblem(p) {
  if (typeof p !== 'string' || !p.startsWith('|') || p.length > 512) return 'an object path looks like |Name|Name';
  if (/[\u0000-\u001f\u007f]/.test(p)) return 'an object path has no control characters';
  if (p.slice(1).split('|').some((s) => !s || s !== s.trim())) return 'an object path has no empty names and no spaces around a name';
  return '';
}
/** One value of the platform's Value message from a page's JSON (exactly one of its fields). */
export function valueArg(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new WriteBad('value: {int_value | int_64_value | float_value | string_value | uuid_value: ...} is expected');
  const keys = Object.keys(v);
  if (keys.length !== 1) throw new WriteBad('value: exactly one of int_value, int_64_value, float_value, string_value, uuid_value');
  const [k] = keys, x = v[k];
  if (k === 'int_value' && Number.isInteger(x) && x >= -2147483648 && x <= 2147483647) return { int_value: x };
  if (k === 'int_64_value' && ((typeof x === 'number' && Number.isSafeInteger(x)) || (typeof x === 'string' && /^-?\d{1,19}$/.test(x)))) return { int_64_value: BigInt(x) };
  if (k === 'float_value' && typeof x === 'number' && Number.isFinite(x)) return { float_value: x };
  if (k === 'string_value' && typeof x === 'string' && x.length <= 1024) return { string_value: x };
  if (k === 'uuid_value') { const b = b64(x, 'value.uuid_value'); if (b.length === 16) return { uuid_value: b }; }
  throw new WriteBad(`value.${k}: not a value the unit takes`);
}
/** A Value as JSON (64-bit numbers as text, bytes as base64). */
export const valueJson = (v) => Object.fromEntries(Object.entries(v || {}).filter(([k]) => k !== '_unknown').map(([k, x]) => [k, typeof x === 'bigint' ? String(x) : Buffer.isBuffer(x) || x instanceof Uint8Array ? Buffer.from(x).toString('base64') : x]));
/** Whether the unit holds the value that was sent (a float as the unit's 32 bits). */
export function sameValue(got, sent) {
  const [k] = Object.keys(sent);
  if (got?.[k] === undefined) return false;
  if (k === 'float_value') return Math.fround(got[k]) === Math.fround(sent[k]);
  if (k === 'uuid_value') return Buffer.from(got[k]).equals(sent[k]);
  if (k === 'int_64_value') return BigInt(got[k]) === sent[k];
  return got[k] === sent[k];
}

/**
 * The steps of one writes session. ctx: {profile, codec, send(service, method, wire, ms) (the unit's call, after
 * checkWrite), phase(name, extra) (where the step is, for a stop report), timing}.
 */
export function stepsOf(ctx) {
  const { profile, codec, timing } = ctx;
  const spec = profile.writes;
  const P = spec.paths;
  const call = (service, method, wire, ms = timing.callMs) => { checkWrite(profile, service, method, wire); return ctx.send(service, method, wire, ms); };
  const ok = async (service, method, wire, ms) => {
    const r = await call(service, method, wire, ms);
    if (!resultOk(r)) throw new WriteFailed(`${service}.${method}: ${r.result}`, 'result', { result: r.result });
    return r;
  };
  const byPath = (path) => ({ path });
  const digest = (path) => ok('ObjectService', 'GetDigest', { object_path: byPath(path) });
  const buffer = async (path) => Buffer.from((await ok('ObjectService', 'WriteToBuffer', { object_path: byPath(path) })).buffer || []);
  const rowOf = async (slot) => {
    const r = await ok('SoundLibraryService', 'GetRowIdsForUuids', { uuid: [spec.slotUuid(slot)] });
    const row = r.row_id?.[0] !== undefined ? BigInt(r.row_id[0]) : 0n;
    if (row <= 0n) throw new WriteFailed(`the unit has no row for slot ${slot}`, 'no-slot', { slot });
    return row;
  };
  const exportRow = async (row) => Buffer.from((await ok('SoundLibraryService', 'ExportToBuffer', { row_id: [row], exclude_rating: false }, timing.exportMs)).buffer?.[0] || []);
  const selected = async () => { const d = await digest(P.select); return { row: BigInt(intOf(d.value) ?? -1), name: d.value_as_text || '', descriptor: d.value_descriptor_id }; };
  /**
   * After favourites or global settings (not after an edit or a live edit): the unit's settings files written now
   * (writes.saveSettings: FileSystemService.WriteGlobalSettings, one of the profile's own calls). Without it the unit
   * keeps what was sent in memory until a clean power-off, and a crash of its link server loses it (section 16).
   */
  const saveSettings = async () => {
    if (!spec.saveSettings) return {};
    ctx.phase('save-settings', {});
    await ok('FileSystemService', 'WriteGlobalSettings', {});
    return { saved: true };
  };

  // ---- a database library (writes.mode 'rows') ----
  const DATA_TYPES = codec.schema?.ENUMS?.['SoundDatabase.DataType'] || {};
  const typeNo = (t) => (typeof t === 'number' ? t : Number(Object.entries(DATA_TYPES).find(([, n]) => n === t)?.[0] ?? -1));
  const kindOf = (t) => (profile.sounds || []).find((s) => s.type === typeNo(t)) || null;
  const labelOf = (t) => kindOf(t)?.label || String(t);
  /** The row of a sound's uuid (0n: none). */
  const rowOfUuid = async (uuid) => {
    const r = await ok('SoundLibraryService', 'GetRowIdsForUuids', { uuid: [uuid] });
    return r.row_id?.[0] !== undefined ? BigInt(r.row_id[0]) : 0n;
  };
  /** The database record of one row (null: none): {id, data_type, info}. */
  const recordOf = async (row) => {
    const r = await ok('SoundLibraryService', 'ReadMultipleRecords', { row_id: [row, row + 1n] });
    return (r.record || []).find((x) => BigInt(x.id ?? -1) === row) || null;
  };
  /**
   * A stored sound of one of the product's types: checked before anything is sent. A kind marked raw (profile
   * sounds[i].raw: the modwave's WaveTable, float32 frames) has a payload that is not protobuf: only its ObjectInfo
   * is read as fields; the read-back compares the payload byte for byte, as for every kind.
   */
  function checkSound(args) {
    const data = b64(args.data, 'data');
    const most = spec.sound.maxBytes;
    if (!data.length || data.length > most) throw new WriteBad(`data: 1 to ${most} bytes`);
    const c = readContainer(codec, data);
    const kinds = (profile.sounds || []).filter((s) => s.payload);
    const kind = kinds.find((s) => s.payload === c.payloads[0]?.type);
    if (c.payloads.length !== 2 || !kind || c.payloads[1].type !== 'ObjectInfo' || c.payloads.some((p) => p.items !== 1)) {
      throw new WriteRefused(`data: a stored sound is one of ${kinds.map((s) => s.payload).join(', ')} and its ObjectInfo (one each), not ${c.payloads.map((p) => p.type).join(' + ') || 'nothing'}`, 'bad-block');
    }
    for (const p of c.payloads) if (!(kind.raw && p === c.payloads[0])) topFields(p.bytes);
    let info;
    try { info = codec.decode('ObjectInfo', c.payloads[1].bytes); } catch { throw new WriteBad('data: the ObjectInfo cannot be read'); }
    const uuid = Buffer.from(info.uuid || []);
    if (uuid.length !== 16) throw new WriteRefused('data: the sound has no uuid', 'bad-block');
    return { data, kind, uuid, name: info.name || '', payload: Buffer.from(c.payloads[0].bytes), info: Buffer.from(c.payloads[1].bytes) };
  }
  /** A user sound of the library (refused: none, or a factory sound). */
  async function userRecord(row) {
    const rec = await recordOf(row);
    if (!rec) throw new WriteRefused(`row ${row}: the unit has no sound there`, 'no-sound');
    if (rec.info?.write_protected) throw new WriteRefused(`row ${row} (${rec.info?.name || ''}) is a factory sound: it is write protected`, 'locked');
    return rec;
  }

  /** The program container of one slot: checked before anything is sent. */
  function checkProgram(args) {
    const data = b64(args.data, 'data');
    if (data.length > spec.program.maxBytes) throw new WriteBad(`data: at most ${spec.program.maxBytes} bytes`);
    const c = readContainer(codec, data);
    const types = c.payloads.map((p) => p.type);
    if (types.join('|') !== spec.program.payloads.join('|') || c.payloads.some((p) => p.items !== 1)) {
      throw new WriteRefused(`data: a stored program is ${spec.program.payloads.join(' + ')} (one each), not ${types.join(' + ') || 'nothing'}`, 'bad-block');
    }
    const blocks = Object.fromEntries(c.payloads.map((p) => [p.type, p.bytes]));
    for (const p of c.payloads) topFields(p.bytes);
    let info;
    try { info = codec.decode(spec.program.info, blocks[spec.program.info]); } catch { throw new WriteBad(`data: the ${spec.program.info} cannot be read`); }
    const slot = info.uuid ? spec.slotOf(info.uuid) : 0;
    if (!slot) throw new WriteRefused('data: the program\'s uuid is not one of the unit\'s program slots', 'not-a-slot');
    if (info.product && !profile.codes.includes(info.product)) throw new WriteRefused(`data: a program of another product (${info.product})`, 'other-product');
    if (args.slot !== undefined && args.slot !== slot) throw new WriteBad(`slot: the data is for slot ${slot}, not ${args.slot}`);
    return { data, slot, name: info.name || '' };
  }
  /** rows: SetValue with the librarian's change type (OBJECT_CHANGED_INTERNALLY), read back with GetDigest. */
  const setRead = async (path, value) => {
    await ok('ObjectService', 'SetValue', { object_path: byPath(path), value, change_type: spec.change });
    return digest(path);
  };

  return {
    /** One program into its slot (ImportFromBuffer), read back and compared. Does not reload: see `reload`. */
    async program(args) {
      const { data, slot, name } = checkProgram(args);
      ctx.phase('row', { slot });
      const row = await rowOf(slot);
      ctx.phase('import', { slot });
      const r = await ok('SoundLibraryService', 'ImportFromBuffer', { buffer: [data], make_unique: false, dry_run: false, ignore_rating: false }, timing.exportMs);
      const rec = r.imported_record || [];
      const one = rec.length === 1 ? rec[0] : null;
      if (!one || spec.slotOf(one.uuid || Buffer.alloc(0)) !== slot || BigInt(one.row_id ?? 0) !== row) {
        throw new WriteFailed(`the unit did not take slot ${slot} as one record of row ${row}`, 'result', { slot, records: rec.length });
      }
      ctx.phase('read-back', { slot });
      const again = await rowOf(slot);
      const back = await exportRow(again);
      if (again !== row || !back.equals(data)) throw new WriteFailed(`slot ${slot} reads back otherwise than it was sent`, 'mismatch', { slot, sent: data.length, read: back.length });
      const sel = await selected();
      return { slot, row: String(row), name, bytes: data.length, current: sel.row === row, unchanged: one.file_difference?.[0] === false };
    },

    /** The program in use loaded again from its stored record (the librarian's reload: CopyFromDatabase). */
    async reload() {
      const sel = await selected();
      if (sel.row <= 0n) throw new WriteFailed('no program is selected', 'result');
      ctx.phase('reload', {});
      const r = await ok('ObjectService', 'CopyFromDatabase', { object_path: byPath(P.object), database_row_id: sel.row, change_type: 'OBJECT_CHANGED_INTERNALLY' });
      const d = await digest(P.object);
      if (d.database_row_id !== undefined && BigInt(d.database_row_id) !== sel.row) throw new WriteFailed('the program in use is not the selected one after the reload', 'mismatch');
      return { row: String(sel.row), name: r.object_info?.name || d.object_info?.name || '' };
    },

    /**
     * Change to the program of a slot (the librarian's choosing a program in its list). rows: {row} of one of the
     * types in spec.select (the modwave librarian's "Select On Synth": a performance, after the set list's slot in
     * use is let go; or a set list): SetValue of the row, read back.
     */
    async select(args) {
      if (spec.mode === 'rows') {
        const row = rowArg(args.row);
        const rec = await recordOf(row);
        if (!rec) throw new WriteRefused(`row ${row}: the unit has no sound there`, 'no-sound');
        const type = typeNo(rec.data_type);
        const how = spec.select.find((s) => s.type === type);
        if (!how) throw new WriteRefused(`row ${row} is a ${labelOf(type)}: only a ${spec.select.map((s) => labelOf(s.type)).join(' or a ')} is selected`, 'other-type');
        let letGo = false;
        if (how.letGo) {
          ctx.phase('let-go', { row: String(row) });
          const d = await setRead(how.letGo, { int_value: -1 });
          if (Number(intOf(d.value) ?? 0) !== -1) throw new WriteFailed(`${how.letGo} reads back ${d.value_as_text ?? '?'}, not -1`, 'mismatch', { row: String(row) });
          letGo = true;
        }
        ctx.phase('select', { row: String(row) });
        const d = await setRead(how.path, { int_64_value: row });
        if (BigInt(intOf(d.value) ?? -1) !== row) throw new WriteFailed(`the unit did not change to row ${row}`, 'mismatch', { row: String(row) });
        return { row: String(row), type, name: d.value_as_text ?? '', letGo };
      }
      const slot = args.slot;
      if (!Number.isInteger(slot) || slot < 1 || slot > spec.slots) throw new WriteBad(`slot: 1 to ${spec.slots}`);
      const row = await rowOf(slot);
      const sel = await selected();
      const conv = await ok('ParameterDescriptorService', 'ConvertValueFromStorage', { value_descriptor_id: sel.descriptor, value: { uuid_value: spec.slotUuid(slot) } });
      if (BigInt(intOf(conv.value) ?? -1) !== row) throw new WriteFailed(`the unit names another row for slot ${slot}`, 'mismatch', { slot });
      ctx.phase('select', { slot });
      await ok('ObjectService', 'SetValue', { object_path: byPath(P.select), value: conv.value, change_type: 'OBJECT_CHANGED_INTERNALLY' });
      const now = await selected();
      if (now.row !== row) throw new WriteFailed(`the unit did not change to slot ${slot}`, 'mismatch', { slot });
      return { slot, row: String(row), name: now.name };
    },

    /** The favourites block (|Operator6|Set List), read back; the favourite in use let go if it changed. */
    async favourites(args) {
      const block = b64(args.buffer, 'buffer');
      const f = spec.favourites;
      const fields = topFields(block);
      const items = fields.filter((x) => x.no === f.itemField);
      if (items.length !== f.items || fields.some((x) => x.no !== f.itemField)) throw new WriteRefused(`buffer: the favourites are ${f.items} program uuids and nothing else`, 'bad-block');
      const slots = items.map((x) => {
        if (x.wt !== 2) throw new WriteRefused('buffer: not a favourites block', 'bad-block');
        const inner = valueOf(block, x);
        const u = topFields(inner);
        if (u.length !== 1 || u[0].no !== f.uuidField || u[0].wt !== 2) throw new WriteRefused('buffer: a favourite is one uuid', 'bad-block');
        const slot = spec.slotOf(valueOf(inner, u[0]));
        if (!slot) throw new WriteRefused('buffer: a favourite that is not one of the unit\'s program slots', 'not-a-slot');
        return slot;
      });
      ctx.phase('favourites', {});
      await ok('ObjectService', 'ReadFromBuffer', { object_path: byPath(P.favourites), buffer: block, should_be_undoable: false });
      ctx.phase('read-back', {});
      const back = await buffer(P.favourites);
      if (!back.equals(block)) throw new WriteFailed('the favourites read back otherwise than they were sent', 'mismatch', { fields: differingFields(back, block) });
      const sel = await selected();
      const fav = await digest(P.favouriteSlot);
      const i = Number(intOf(fav.value) ?? -1);
      let letGo = false;
      if (i >= 0 && i < f.items && (await rowOf(slots[i])) !== sel.row) {
        ctx.phase('favourite-slot', {});
        await ok('ObjectService', 'SetValue', { object_path: byPath(P.favouriteSlot), value: { int_value: -1 }, change_type: 'OBJECT_CHANGED_INTERNALLY' });
        letGo = true;
      }
      return { slots, letGo, ...(await saveSettings()) };
    },

    /**
     * The global settings: each block the page sends ({path: base64}) merged into the unit's present block (only
     * the profile's settings fields), sent, read back; the USB mode the link runs on is kept.
     */
    async global(args) {
      const given = args.blocks && typeof args.blocks === 'object' && !Array.isArray(args.blocks) ? args.blocks : null;
      if (!given) throw new WriteBad('blocks: {path: base64} is expected');
      for (const k of Object.keys(given)) if (!spec.global.some((g) => g.path === k)) throw new WriteRefused(`blocks: ${k} is not a settings block of this unit`, 'path');
      const pageBlocks = spec.global.filter((g) => given[g.path] !== undefined).map((g) => ({ ...g, page: b64(given[g.path], `blocks.${g.path}`) }));
      if (!pageBlocks.length) throw new WriteBad('blocks: nothing to send');
      for (const g of pageBlocks) {
        topFields(g.page);
        // a setting no page may switch On (the modwave's Memory Protect): refused, and the unit's own value is kept
        for (const l of g.locked || []) if (paramOn(bytesAt(g.page, l.at))) throw new WriteRefused(`blocks.${g.path}: ${l.name} cannot be switched On from a page`, l.reason);
      }
      const gadget0 = P.gadget ? await digest(P.gadget) : null;
      const out = [];
      for (const g of pageBlocks) {
        const nested = isNested(g.set);
        const unit = await buffer(g.path);
        const merged = nested ? mergeNested(unit, g.page, g.set) : mergeBlock(unit, g.page, g.set);
        ctx.phase('global', { path: g.path });
        await ok('ObjectService', 'ReadFromBuffer', { object_path: byPath(g.path), buffer: merged, should_be_undoable: false });
        ctx.phase('read-back', { path: g.path });
        const back = await buffer(g.path);
        if (nested) {
          const differ = differingPaths(back, merged, g.set).filter((d) => d.inSet).map((d) => d.path);
          if (differ.length) throw new WriteFailed(`${g.path} reads back otherwise than it was sent (fields ${differ.join(', ')})`, 'mismatch', { path: g.path, fields: differ });
          out.push({ path: g.path, changed: differingPaths(unit, merged, g.set).map((d) => d.path), others: differingPaths(back, merged, g.set).filter((d) => !d.inSet).map((d) => d.path) });
          continue;
        }
        const differ = differingFields(back, merged, g.set);
        if (differ.length) throw new WriteFailed(`${g.path} reads back otherwise than it was sent (fields ${differ.join(', ')})`, 'mismatch', { path: g.path, fields: differ });
        out.push({ path: g.path, changed: differingFields(unit, merged), others: differingFields(back, merged).filter((n) => !g.set.includes(n)) });
      }
      let gadget = 'kept';
      if (gadget0) {
        const now = await digest(P.gadget);
        const was = intOf(gadget0.value), is = intOf(now.value);
        if (was !== undefined && String(is) !== String(was)) {
          ctx.phase('usb-mode', {});
          await ok('ObjectService', 'SetValue', { object_path: byPath(P.gadget), value: gadget0.value, change_type: 'OBJECT_CHANGED_INTERNALLY' });
          gadget = 'restored';
        }
      }
      return { blocks: out, gadget, ...(await saveSettings()) };
    },

    /** The program in use replaced by a Performance block (the edit buffer); the unit's read-back is returned. */
    async edit(args) {
      const block = b64(args.buffer, 'buffer');
      const most = (spec.edit || spec.program).maxBytes;
      if (!block.length || block.length > most) throw new WriteBad(`buffer: 1 to ${most} bytes`);
      topFields(block);
      ctx.phase('edit', {});
      await ok('ObjectService', 'ReadFromBuffer', { object_path: byPath(P.object), buffer: block, should_be_undoable: false });
      ctx.phase('read-back', {});
      const back = await buffer(P.object);
      return { bytes: block.length, equal: back.equals(block), buffer: back.toString('base64') };
    },

    // ---- a database library (writes.mode 'rows') ----

    /**
     * One stored sound (a "Korg" container: the sound's message and its ObjectInfo) into the library with
     * ImportFromBuffer. mode: 'overwrite' (a user sound with this uuid is there: it is replaced, in its row),
     * 'new' (no sound has this uuid: it is added with it), 'unique' (the unit gives it a new uuid if one is taken:
     * the librarian's "Make Unique"). Read back with ExportToBuffer: the sound's message must come back as sent,
     * and its uuid and name too (unique: the unit's own); other ObjectInfo fields the unit set are listed.
     */
    async sound(args) {
      const mode = args.mode;
      if (!['overwrite', 'new', 'unique'].includes(mode)) throw new WriteBad("mode: 'overwrite', 'new' or 'unique'");
      const s = checkSound(args);
      ctx.phase('row', {});
      const was = await rowOfUuid(s.uuid);
      if (mode === 'overwrite') {
        if (was <= 0n) throw new WriteRefused('data: the unit has no sound with this uuid to overwrite', 'no-sound');
        const rec = await userRecord(was);
        if (typeNo(rec.data_type) !== s.kind.type) throw new WriteRefused(`data: row ${was} is a ${labelOf(rec.data_type)}, not a ${s.kind.label}`, 'other-type');
      } else if (mode === 'new' && was > 0n) {
        throw new WriteRefused(`data: the unit has a sound with this uuid (row ${was}): overwrite it, or import it as unique`, 'exists');
      }
      ctx.phase('import', {});
      const r = await ok('SoundLibraryService', 'ImportFromBuffer', { buffer: [s.data], make_unique: mode === 'unique', dry_run: false, ignore_rating: false }, timing.exportMs);
      const rec = r.imported_record || [];
      const one = rec.length === 1 ? rec[0] : null;
      const row = one ? BigInt(one.row_id ?? 0) : 0n;
      const uuid = Buffer.from(one?.uuid || []);
      if (!one || row <= 0n || uuid.length !== 16 || (mode !== 'unique' && !uuid.equals(s.uuid))) {
        throw new WriteFailed('the unit did not take the sound as one record', 'result', { records: rec.length });
      }
      if (mode === 'overwrite' && row !== was) throw new WriteFailed(`the unit put the sound in row ${row}, not over row ${was}`, 'mismatch', { row: String(row), was: String(was) });
      ctx.phase('read-back', { row: String(row) });
      const again = await rowOfUuid(uuid);
      const back = await exportRow(row);
      let b;
      try { b = readContainer(codec, back); } catch { b = null; }
      const same = again === row && b && b.payloads.length === 2 && b.payloads[0].type === s.kind.payload && b.payloads[0].bytes.equals(s.payload) && b.payloads[1].type === 'ObjectInfo';
      if (!same) throw new WriteFailed(`row ${row} reads back otherwise than it was sent`, 'mismatch', { row: String(row), sent: s.data.length, read: back.length });
      const infoFields = differingFields(b.payloads[1].bytes, s.info);
      const backInfo = codec.decode('ObjectInfo', b.payloads[1].bytes);
      if (mode !== 'unique' && infoFields.some((n) => n === 1 || n === 2)) throw new WriteFailed(`row ${row}: its uuid or name reads back otherwise than it was sent`, 'mismatch', { row: String(row), fields: infoFields });
      const sel = await selected();
      return { row: String(row), was: String(was), mode, type: s.kind.type, uuid: uuid.toString('base64'), name: backInfo.name || '', bytes: s.data.length,
        equal: back.equals(s.data), infoFields, current: sel.row === row, existed: !!one.already_existed, unchanged: one.file_difference?.[0] === false };
    },

    /**
     * The set list in use (paths.setList), child by child as the librarian writes it after storing a set list:
     * {name, items: [row of a program or performance, 0 for none] x spec.setList.items}. Only the children that
     * differ are set; when the item at the set list's slot in use changes, that slot is let go first (-1). Each child
     * is read back. The stored set list itself is a sound (the `sound` step).
     */
    async setlist(args) {
      const S = spec.setList;
      const hasName = args.name !== undefined, hasItems = args.items !== undefined;
      if (!hasName && !hasItems) throw new WriteBad('name and/or items are expected');
      if (hasName && (typeof args.name !== 'string' || args.name.length > S.nameChars || /[\u0000-\u001f\u007f]/.test(args.name))) throw new WriteBad(`name: a text of at most ${S.nameChars} characters`);
      let want = null;
      if (hasItems) {
        if (!Array.isArray(args.items) || args.items.length !== S.items) throw new WriteBad(`items: ${S.items} rows (0 for an empty item)`);
        want = args.items.map((v, i) => (v === 0 || v === '0' ? 0n : rowArg(v, `items[${i}]`)));
        for (const row of new Set(want.filter((r) => r > 0n))) {
          const rec = await recordOf(row);
          if (!rec) throw new WriteRefused(`items: row ${row}: the unit has no sound there`, 'no-sound');
          if (!S.types.includes(typeNo(rec.data_type))) throw new WriteRefused(`items: row ${row} is a ${labelOf(rec.data_type)}, not a ${S.types.map(labelOf).join(' or a ')}`, 'other-type');
        }
      }
      ctx.phase('read', {});
      const slot = Number(intOf((await digest(P.setListSlot)).value) ?? -1);
      const now = [];
      if (want) for (let i = 0; i < S.items; i++) now.push(BigInt(intOf((await digest(S.item(i))).value) ?? 0));
      const changed = want ? want.map((r, i) => (r !== now[i] ? i : -1)).filter((i) => i >= 0) : [];
      let renamed = false, letGo = false;
      if (hasName && (await digest(S.name)).value?.string_value !== args.name) {
        ctx.phase('name', {});
        const d = await setRead(S.name, { string_value: args.name });
        if (d.value?.string_value !== args.name) throw new WriteFailed('the set list\'s name reads back otherwise than it was sent', 'mismatch', { child: S.name });
        renamed = true;
      }
      for (const i of changed) {
        if (i === slot && !letGo) {
          ctx.phase('let-go', { item: i });
          const d = await setRead(P.setListSlot, { int_value: -1 });
          if (Number(intOf(d.value) ?? 0) !== -1) throw new WriteFailed(`${P.setListSlot} reads back ${d.value_as_text ?? '?'}, not -1`, 'mismatch', { item: i });
          letGo = true;
        }
        ctx.phase('item', { item: i });
        const d = await setRead(S.item(i), { int_64_value: want[i] });
        if (BigInt(intOf(d.value) ?? -1) !== want[i]) throw new WriteFailed(`item ${i} of the set list reads back ${d.value_as_text ?? '?'}`, 'mismatch', { item: i });
      }
      return { renamed, changed, letGo };
    },

    /**
     * One parameter of the edit buffer (ObjectService.SetValue on an object below paths.liveEdit: the editor's live
     * editing), read back with GetDigest. {path, value: {int_value | int_64_value | float_value | string_value |
     * uuid_value}, buffer: true (also return the edit buffer's block)}. A value the unit refuses or changes (clips)
     * is an answer, not a failure: nothing else changed, and the session's writes go on.
     */
    async param(args) {
      const path = args.path;
      const problem = pathProblem(path);
      if (problem) throw new WriteBad(`path: ${problem}`);
      const no = liveRefusal(profile, path);
      if (no) throw new WriteRefused(`path: ${no.why}`, no.reason === 'live-refused' ? 'live-refused' : 'path');
      const value = valueArg(args.value);
      if (args.buffer !== undefined && typeof args.buffer !== 'boolean') throw new WriteBad('buffer: true or false');
      const before = await digest(path);
      ctx.phase('param', { path });
      const r = await call('ObjectService', 'SetValue', { object_path: byPath(path), value, change_type: spec.param?.change ?? liveOf(profile).change });
      ctx.phase('read-back', { path });
      const after = await digest(path);
      const out = { path, sent: valueJson(value), result: r.result || 'RESULT_OK', before: { value: valueJson(before.value), text: before.value_as_text ?? '' },
        after: { value: valueJson(after.value), text: after.value_as_text ?? '' }, taken: resultOk(r) && sameValue(after.value, value) };
      if (args.buffer) out.buffer = (await buffer(P.object)).toString('base64');
      return out;
    },

    /**
     * The metadata of one user sound (SoundLibraryService.UpdateMetadata: the librarian's metadata editing), read
     * back from its record. {row, info: {name, author, note, instrument_main_category: [..], ...}} (spec.metadata
     * names the fields and their columns). Factory sounds are refused.
     */
    async metadata(args) {
      const row = rowArg(args.row);
      const info = args.info && typeof args.info === 'object' && !Array.isArray(args.info) ? args.info : null;
      if (!info || !Object.keys(info).length) throw new WriteBad('info: {field: value} is expected');
      const columns = [];
      const example = {};
      for (const [k, v] of Object.entries(info)) {
        const m = spec.metadata[k];
        if (!m) throw new WriteRefused(`info.${k}: not a field the librarian edits (${Object.keys(spec.metadata).join(', ')})`, 'field');
        if (m.list) {
          if (!Array.isArray(v) || v.length > m.most || v.some((x) => typeof x !== 'string' || x.length > m.chars)) throw new WriteBad(`info.${k}: at most ${m.most} texts of at most ${m.chars} characters`);
        } else if (typeof v !== 'string' || v.length > m.chars) throw new WriteBad(`info.${k}: a text of at most ${m.chars} characters`);
        columns.push(m.column);
        example[k] = v;
      }
      const rec = await userRecord(row);
      ctx.phase('metadata', { row: String(row) });
      await ok('SoundLibraryService', 'UpdateMetadata', { id_range: [row, row + 1n], column_to_update: columns, example_record: { info: example } });
      ctx.phase('read-back', { row: String(row) });
      const now = await recordOf(row);
      const same = (k) => JSON.stringify(spec.metadata[k].list ? (now?.info?.[k] || []) : (now?.info?.[k] ?? '')) === JSON.stringify(example[k]);
      const differ = Object.keys(example).filter((k) => !same(k));
      if (!now || differ.length) throw new WriteFailed(`row ${row}'s metadata reads back otherwise than it was sent (${differ.join(', ') || 'no record'})`, 'mismatch', { row: String(row), fields: differ });
      return { row: String(row), type: typeNo(rec.data_type), fields: Object.keys(example), name: now.info?.name ?? '' };
    },

    /** Delete one user sound (SoundLibraryService.DeleteSound); factory sounds and the sounds in use (spec.select) are refused. */
    async delete(args) {
      const row = rowArg(args.row);
      const rec = await userRecord(row);
      for (const s of spec.select || [{ path: P.select }]) {
        const d = await digest(s.path);
        if (BigInt(intOf(d.value) ?? -1) === row) throw new WriteRefused(`row ${row} is in use (${s.path}): select another first`, 'in-use');
      }
      const uuid = Buffer.from(rec.info?.uuid || []);
      ctx.phase('delete', { row: String(row) });
      await ok('SoundLibraryService', 'DeleteSound', { id_range: [row, row + 1n] });
      ctx.phase('read-back', { row: String(row) });
      if (await recordOf(row) || (uuid.length === 16 && (await rowOfUuid(uuid)) > 0n)) throw new WriteFailed(`row ${row} is still there`, 'mismatch', { row: String(row) });
      return { row: String(row), type: typeNo(rec.data_type), uuid: uuid.toString('base64'), name: rec.info?.name ?? '' };
    },
  };
}
