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
import { LIBRARIAN_WRITES, deniedOf, neverOf, readsOf } from './korg-profiles.mjs';

export const STEPS = Object.freeze(['program', 'reload', 'select', 'favourites', 'global', 'edit']);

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
export class Backup {
  constructor(spec) {
    this.spec = spec;            // the profile's writes
    this.rows = new Map();       // slot -> row id
    this.exported = new Set();   // row ids read with ExportToBuffer
    this.buffers = new Set();    // backup paths read with WriteToBuffer (lower case)
  }
  /** A read that went through and its decoded answer. */
  observe(service, method, wire, response) {
    if (!response || (response.result !== undefined && response.result !== 'RESULT_OK')) return;
    const what = `${service}.${method}`;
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
  /** How far the backup is: {slots, of, buffers, missing, complete}. */
  progress() {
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
  return {
    'ObjectService.ReadFromBuffer': [p.favourites, ...spec.global.map((g) => g.path), p.object],
    'ObjectService.CopyFromDatabase': [p.object],
    'ObjectService.SetValue': [p.select, p.favouriteSlot, p.gadget],
  };
}
/** Throws unless the call may go out from a write step. */
export function checkWrite(profile, service, method, wire) {
  const what = `${service}.${method}`;
  const listed = (t) => (t[service] || []).includes(method);
  if (listed(neverOf(profile))) throw new WriteRefused(`${what} is never sent`, 'never');
  if (!profile?.writes) throw new WriteRefused(`${profile?.name || 'this product'} takes no writes from this bridge`, 'no-writes');
  const write = listed(LIBRARIAN_WRITES);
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
  if (write && allowed && !paths.every((op) => allowed.some((a) => a.toLowerCase() === op.path.toLowerCase()))) {
    throw new WriteRefused(`${what} may name only ${allowed.join(', ')}`, 'path');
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

    /** Change to the program of a slot (the librarian's choosing a program in its list). */
    async select(args) {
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
      return { slots, letGo };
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
      for (const g of pageBlocks) topFields(g.page);
      const gadget0 = P.gadget ? await digest(P.gadget) : null;
      const out = [];
      for (const g of pageBlocks) {
        const unit = await buffer(g.path);
        const merged = mergeBlock(unit, g.page, g.set);
        ctx.phase('global', { path: g.path });
        await ok('ObjectService', 'ReadFromBuffer', { object_path: byPath(g.path), buffer: merged, should_be_undoable: false });
        ctx.phase('read-back', { path: g.path });
        const back = await buffer(g.path);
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
      return { blocks: out, gadget };
    },

    /** The program in use replaced by a Performance block (the edit buffer); the unit's read-back is returned. */
    async edit(args) {
      const block = b64(args.buffer, 'buffer');
      if (!block.length || block.length > spec.program.maxBytes) throw new WriteBad(`buffer: 1 to ${spec.program.maxBytes} bytes`);
      topFields(block);
      ctx.phase('edit', {});
      await ok('ObjectService', 'ReadFromBuffer', { object_path: byPath(P.object), buffer: block, should_be_undoable: false });
      ctx.phase('read-back', {});
      const back = await buffer(P.object);
      return { bytes: block.length, equal: back.equals(block), buffer: back.toString('base64') };
    },
  };
}
