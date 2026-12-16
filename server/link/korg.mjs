// Korg USB link: the bridge between the app's pages and Korg's instruments on their USB network function (opsix,
// and the other instruments of the same platform once they have a profile). Node only; no native module.
// Design and reference: docs/devices/korg-opsix-link.md, section 15.
//
//   GET  /link/korg/find[?address=169.254.x.y]   the instruments on the USB links, each identified
//   POST /link/korg/open    {address[, writes][, live]}  connect to one (it must pass IdentifyServer): a session
//   POST /link/korg/call    {session, service, method, request, timeout}   one call, JSON in and out (reads only)
//   POST /link/korg/write   {session, step, ...}  one step of the librarian's sending sequences (writes sessions)
//   POST /link/korg/state   {session}             a writes session: its backup so far, where its writes stopped
//   POST /link/korg/live    {session, op, ...}    a live session: values set in the edit buffer (korg-live.mjs)
//   GET  /link/korg/events?session=...[&pings=1][&meters=1]   the unit's notifications, one JSON line each
//   POST /link/korg/close   {session}
//
// What may go to a unit is decided here, not in the page:
//   - a page's own calls (/call) are the read-only calls only (korg-profiles.mjs: COMMON_READS and the product's own
//     reads); every other call is refused before a byte goes out;
//   - writes are the Sound Librarian's sequences run by the bridge itself (korg-writes.mjs), one step a request, in
//     a session opened with {writes: true}, after that session read a full backup, by exact object path, each read
//     back and compared; after a lost link, a timeout or a difference they stop and do not resume;
//   - live editing (a session opened with {live: true}, korg-live.mjs) sets values only strictly below the edit
//     buffer's root (the profile's live.root), never the refused patterns, after the session read the edit buffer;
//   - the never-list (NEVER, and the profile's own: neverOf) is refused whatever comes later;
//   - no call may name the system updater's objects or the debug settings (UPDATE_OBJECTS, by path; an object id
//     is first turned into its path by the unit), and a deep read of a parent of them is refused too;
//   - file reads only below the product's own folders, at most 64 KB a call; list sizes are capped;
//   - a product without a profile gets IdentifyServer and Ping, nothing else;
//   - connections go only to link-local addresses (169.254.0.0/16), only to the ports 50000 and 50001, and leave
//     only through an adapter that has a link-local address itself (the USB network adapter).
// Who may ask at all (the app's own pages) is checked in index.mjs.
//
// Several units can be open at once (an opsix and a wavestate, each on its own adapter). One pair of connections
// per unit; the sessions of that unit share it and its calls go out one at a time, in order.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { KorgLink, RpcError, createCodec, findUnits, linkLocalInterfaces, listen, resolveHosts } from './korg-client.mjs';
import { CORE, CORE_READS, PROFILES, deniedOf, liveOf, liveRefusal, neverOf, platformOk, profileOf, readsOf, resolverHosts, schemaOf, writesOf } from './korg-profiles.mjs';
import { Backup, WriteBad, WriteFailed, WriteRefused, stepNames, stepsOf } from './korg-writes.mjs';
import { LIVE_OPS, LiveState } from './korg-live.mjs';

export const PORTS = Object.freeze({ calls: 50000, events: 50001 });
export const MAX_SESSIONS = 16;
const MAX_QUEUED_LINES = 4096;       // an events reader that far behind is dropped

/**
 * Times in ms. The deadlines and the keep-alive are the Sound Librarian's (section 8.2 and 3.3): a ping after 5
 * silent seconds, the link counts as lost after 20 s without a notification.
 */
export const TIMING = Object.freeze({
  connectMs: 2000,    // TCP connection and ZMTP handshake, per port
  identifyMs: 1000,   // IdentifyServer
  callMs: 1000,       // a call without its own deadline
  exportMs: 4000,     // SoundLibraryService.ExportToBuffer
  deepMs: 15000,      // FileSystemService.ReadFile, ObjectService.GetDeepDigest
  pingMs: 2000,       // ClientService.Ping
  maxCallMs: 60000,   // the longest deadline a page may ask for
  silentMs: 5000,     // without a notification: start pinging
  lostMs: 20000,      // without a notification: the link is lost
  tickMs: 1000,       // how often the above is looked at
  retryMs: 1000,      // after a failed reconnection, do not try again sooner
  idleMs: 60000,      // a session without a request and without an events reader is closed
  aliveMs: 5000,      // an events stream gets a line at least this often
  mdnsMs: 1500,       // how long discovery waits for mDNS answers
});
const DEADLINE = {
  'SoundLibraryService.ExportToBuffer': 'exportMs',
  'FileSystemService.ReadFile': 'deepMs',
  'ObjectService.GetDeepDigest': 'deepMs',
  'ClientService.Ping': 'pingMs',
};
/** The deadline of a call: the page's own (50 ms .. maxCallMs) or the librarian's for that method. */
export function deadlineOf(service, method, asked, timing = TIMING) {
  if (asked === undefined || asked === null) return timing[DEADLINE[`${service}.${method}`] || 'callMs'];
  if (!Number.isInteger(asked) || asked < 50 || asked > timing.maxCallMs) throw new BadRequest(`timeout: a whole number of ms from 50 to ${timing.maxCallMs}`);
  return asked;
}

/** True for a plain dotted link-local IPv4 address (169.254.0.0/16), not its network or broadcast address. */
export function linkLocal(address) {
  const m = /^169\.254\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})$/.exec(typeof address === 'string' ? address : '');
  if (!m) return false;
  const c = Number(m[1]), d = Number(m[2]);
  return c <= 255 && d <= 255 && !(c === 0 && d === 0) && !(c === 255 && d === 255);
}

// ---------------------------------------------------------------------------------------------------------------
// errors (the HTTP answers of section 15.5)
// ---------------------------------------------------------------------------------------------------------------
export class BadRequest extends Error {}                                    // 400
export class Refused extends Error { constructor(why, reason) { super(why); this.reason = reason; } }   // 403
export class Timeout extends Error { constructor(ms) { super(`no answer in ${ms} ms`); this.ms = ms; } }   // 504
export class LinkLost extends Error {}                                      // 502
class Fail extends Error { constructor(code, why) { super(why); this.code = code; } }   // open / find: no-answer, not-korg, other-unit

// ---------------------------------------------------------------------------------------------------------------
// JSON <-> the client's message objects. In JSON: bytes are base64, 64-bit numbers are decimal strings (a number
// is accepted on the way in), enums are their names.
// ---------------------------------------------------------------------------------------------------------------
const INT64 = { i64: [-(2n ** 63n), 2n ** 63n - 1n], s64: [-(2n ** 63n), 2n ** 63n - 1n], sfx64: [-(2n ** 63n), 2n ** 63n - 1n], u64: [0n, 2n ** 64n - 1n], fx64: [0n, 2n ** 64n - 1n] };
const INT32 = { i32: [-2147483648, 2147483647], s32: [-2147483648, 2147483647], sfx32: [-2147483648, 2147483647], u32: [0, 4294967295], fx32: [0, 4294967295] };
const TABLES = new WeakMap();   // schema -> message name -> field name -> field
function fieldsByName(schema, name) {
  let t = TABLES.get(schema);
  if (!t) TABLES.set(schema, t = new Map());
  let f = t.get(name);
  if (!f) {
    const rows = schema.MESSAGES[name];
    if (!rows) throw new Error('unknown message ' + name);
    f = new Map(rows.map((r) => [r[1], { name: r[1], type: r[2], ref: r[3] || '', repeated: !!((r[4] || 0) & 1), oneof: r[5] || '' }]));
    t.set(name, f);
  }
  return f;
}
/** A request as JSON -> the object the client encodes. Throws BadRequest for anything the message does not hold. */
export function toWire(schema, name, obj, where = name) {
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) throw new BadRequest(`${where}: an object is expected`);
  const fields = fieldsByName(schema, name);
  const out = {};
  const oneofs = new Set();
  for (const [k, v] of Object.entries(obj)) {
    const f = fields.get(k);
    if (!f) throw new BadRequest(`${where}: ${name} has no field "${k}"`);
    if (v === null || v === undefined) continue;
    if (f.oneof) { if (oneofs.has(f.oneof)) throw new BadRequest(`${where}: only one of the "${f.oneof}" fields may be given`); oneofs.add(f.oneof); }
    if (f.repeated) {
      if (!Array.isArray(v)) throw new BadRequest(`${where}.${k}: a list is expected`);
      out[k] = v.map((x, i) => scalarToWire(schema, f, x, `${where}.${k}[${i}]`));
    } else out[k] = scalarToWire(schema, f, v, `${where}.${k}`);
  }
  return out;
}
function scalarToWire(schema, f, v, where) {
  switch (f.type) {
    case 'msg': return toWire(schema, f.ref, v, where);
    case 'str': if (typeof v !== 'string') throw new BadRequest(`${where}: text is expected`); return v;
    case 'bool': if (typeof v !== 'boolean') throw new BadRequest(`${where}: true or false is expected`); return v;
    case 'bytes':
      if (typeof v !== 'string' || v.length % 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(v)) throw new BadRequest(`${where}: bytes as base64 are expected`);
      return Buffer.from(v, 'base64');
    case 'enum': {
      const e = schema.ENUMS[f.ref] || {};
      if (typeof v === 'string' && Object.values(e).includes(v)) return v;
      if (Number.isInteger(v) && e[v] !== undefined) return v;
      throw new BadRequest(`${where}: not a value of ${f.ref}`);
    }
    case 'f32': case 'f64': if (typeof v !== 'number' || !Number.isFinite(v)) throw new BadRequest(`${where}: a number is expected`); return v;
    default: {
      if (INT32[f.type]) {
        if (!Number.isInteger(v) || v < INT32[f.type][0] || v > INT32[f.type][1]) throw new BadRequest(`${where}: a whole number in the range of ${f.type} is expected`);
        return v;
      }
      if (INT64[f.type]) {
        const ok = (typeof v === 'number' && Number.isSafeInteger(v)) || (typeof v === 'string' && /^-?\d{1,20}$/.test(v));
        const n = ok ? BigInt(v) : null;
        if (n === null || n < INT64[f.type][0] || n > INT64[f.type][1]) throw new BadRequest(`${where}: a whole number (or its digits as text) in the range of ${f.type} is expected`);
        return n;
      }
      throw new BadRequest(`${where}: fields of type ${f.type} are not supported`);
    }
  }
}
/** A decoded message -> JSON. */
export function fromWire(schema, name, obj) {
  const fields = fieldsByName(schema, name);
  const out = {};
  for (const [k, v] of Object.entries(obj || {})) {
    if (k === '_unknown') { out._unknown = v.map(([num, wt, x]) => [num, wt, Buffer.isBuffer(x) ? x.toString('base64') : String(x)]); continue; }
    const f = fields.get(k);
    if (!f) continue;
    const one = (x) => (f.type === 'msg' ? fromWire(schema, f.ref, x) : f.type === 'bytes' ? Buffer.from(x).toString('base64') : INT64[f.type] ? String(x) : x);
    out[k] = f.repeated ? v.map(one) : one(v);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// the guard
// ---------------------------------------------------------------------------------------------------------------
const listed = (table, service, method) => (table[service] || []).includes(method);

// ObjectService reads that return what lies below an object as well.
const DEEP_READS = new Set(['GetDeepDigest', 'WriteToBuffer', 'DebugString', 'CollectModulationTargets']);
// Sizes a page may ask for in one call. The unit works a call off on the thread that received it, so one oversized
// request would keep everything else waiting; the values are what was tried on a unit or what the librarian sends.
const MOST = {
  'SoundLibraryService.ExportToBuffer': { row_id: 2 },                       // the librarian: one row a call
  'SoundLibraryService.GetRowIdsForUuids': { uuid: 1024 },                   // the librarian: 500
  'ObjectService.GetMultipleDigests': { object_path: 512 },
  'ObjectService.GetModulatedValuesAndSources': { object_path: 512, mod_source_specifier: 512 },
  'ParameterDescriptorService.GetMultipleDigests': { value_descriptor_id: 512 },
  'SoundLibraryService.GetCategoryNames': { data_type: 32 },                 // there are 21 data types
  'SoundLibraryService.GetCollectionMultiSampleList': { from_bank_name: 64 },
};
// Fields that hold [first, end) pairs: the rows they span are capped.
const RANGES = {
  'SoundLibraryService.ReadMultipleRecords': 'row_id',
  'SoundLibraryService.GetStorageSize': 'row_id',
  'SoundLibraryService.GetExampleRecord': 'id_range',
  'SoundLibraryService.GetIndexOfRowID': 'row_id',
  'SoundLibraryService.GetRowIDOfIndex': 'index',
  'SoundLibraryService.GetRowIDVectorOfIndex': 'index',
};
const MOST_ROWS = 4096;
const READ_FILE_BYTES = 65536;
const MOST_RECORDS = 1024;
// FileSystemService reads that name a file or a folder of the unit.
const FILE_PATHS = { GetFileList: 'folder_path', GetFolderSize: 'folder_path', GetFileSize: 'file_path', ReadFile: 'file_path' };

// ---- THE WRITE STAGE ------------------------------------------------------------------------------------------
// The Sound Librarian's own sending sequences (section 8.5 / 15.4) are korg-writes.mjs's steps: ImportFromBuffer;
// ReadFromBuffer on |Operator6, |Operator6|Set List, |System Preferences (and the program in use); CopyFromDatabase
// on |Current Performance|Object; SetValue on |Current Performance|Select, |Operator6|Set List Slot and |System
// Preferences|USB Gadget Mode; ClientService.Add / Remove / SetDateTime. Only in a session opened with {writes: true}
// on a product whose profile has `writes`, only after that session read a full backup, only by exact object path.
// The guard below still lets nothing but a read through a page's own call.
export const WRITES = true;
/** The name and version a writes session registers with (ClientService.Add), as the librarian does with its own. */
function clientVersion() {
  try { return String(JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version || '0'); } catch { return '0'; }
}

/** Problems of an object path as text ('' = fine): |Name|Name, the root is "|". */
function objectPathProblem(p) {
  if (typeof p !== 'string' || !p.startsWith('|') || p.length > 512) return 'an object path looks like |Name|Name';
  if (/[\u0000-\u001f\u007f]/.test(p)) return 'an object path has no control characters';
  if (p !== '|' && p.slice(1).split('|').some((s) => !s || s !== s.trim())) return 'an object path has no empty names and no spaces around a name';
  return '';
}
/** The path rules of a profile: which paths are off limits (compared without regard to case). */
function pathRules(profile) {
  const denied = deniedOf(profile).map((d) => d.toLowerCase());
  const buffers = (profile?.bufferReads || []).map((d) => d.toLowerCase());
  return {
    denied: (p) => { const k = p.toLowerCase(); return denied.some((d) => k === d || k.startsWith(d + '|')); },
    aboveDenied: (p) => { const k = p.toLowerCase(); return k === '|' || denied.some((d) => d.startsWith(k + '|')); },
    bufferRead: (p) => buffers.includes(p.toLowerCase()),
  };
}
function checkObjectPath(rules, method, path, shown = path) {
  if (rules.denied(path)) throw new Refused(`${shown} belongs to the unit's system updater or debug settings: no call that names it is sent`, 'denied-path');
  if (DEEP_READS.has(method) && rules.aboveDenied(path) && !(method === 'WriteToBuffer' && rules.bufferRead(path))) {
    throw new Refused(`${method} on ${shown} would also read the system updater's objects below it: read its other children one by one`, 'denied-path');
  }
}
function checkFilePath(profile, p, where) {
  if (typeof p !== 'string' || !p) throw new BadRequest(`${where}: the full path of a file or folder on the unit is needed`);
  if (p.length > 1024 || /[\u0000-\u001f\u007f\\]/.test(p)) throw new BadRequest(`${where}: not a path on the unit`);
  const parts = p.split('/');
  if (parts[0] !== '' || parts.slice(1).some((s) => !s || s === '.' || s === '..')) throw new BadRequest(`${where}: a full path without "." , ".." or empty parts is needed`);
  const roots = profile?.fileRoots || [];
  if (!roots.some((r) => p === r || p.startsWith(r + '/'))) throw new Refused(`${where}: only files below ${roots.join(' or ') || '(no folder)'} are read`, 'file-path');
}
/** Every ObjectPath in a request, wherever it sits: [{where, id} | {where, path}]. */
function objectPaths(schema, name, wire, where, out = []) {
  for (const [k, v] of Object.entries(wire)) {
    const f = fieldsByName(schema, name).get(k);
    if (!f || f.type !== 'msg') continue;
    for (const [i, x] of (f.repeated ? v : [v]).entries()) {
      const at = f.repeated ? `${where}.${k}[${i}]` : `${where}.${k}`;
      if (f.ref !== 'ObjectPath') { objectPaths(schema, f.ref, x, at, out); continue; }
      const hasId = x.id !== undefined, hasPath = x.path !== undefined;
      if (hasId === hasPath) throw new BadRequest(`${at}: an object is named by its id or by its path (one of them)`);
      out.push(hasId ? { where: at, id: x.id } : { where: at, path: x.path });
    }
  }
  return out;
}

/**
 * Decide about one call before anything is sent. Returns {wire, responseType, ids}: the request to encode and the
 * object ids whose paths the unit must name first. Throws Refused or BadRequest.
 * profile: the unit's profile, or null for a product without one.
 */
export function guard(profile, service, method, request) {
  if (typeof service !== 'string' || typeof method !== 'string') throw new BadRequest('service and method are needed');
  const what = `${service}.${method}`;
  if (listed(neverOf(profile), service, method)) throw new Refused(`${what} is never sent`, 'never');
  if (!profile && !listed(CORE_READS, service, method)) throw new Refused(`this product has no profile in the bridge yet: only ClientService.IdentifyServer and Ping are sent to it, not ${what}`, 'no-profile');
  const schema = schemaOf(profile);
  const m = schema.SERVICES[service]?.methods.find((x) => x[0] === method);
  if (!m) throw new BadRequest(`there is no method ${what}`);
  if (!listed(readsOf(profile), service, method)) {
    // a page's own call is a read; the librarian's writes are the bridge's write steps (/link/korg/write)
    throw new Refused(`${what} is not a read: a page's own calls are reads only (writes go through the bridge's write steps)`, 'not-a-read');
  }
  const wire = toWire(schema, m[1], request ?? {}, what);

  for (const [field, most] of Object.entries(MOST[what] || {})) {
    if ((wire[field] || []).length > most) throw new BadRequest(`${what}: at most ${most} ${field} in one call`);
  }
  if (RANGES[what]) {
    const pairs = wire[RANGES[what]] || [];
    let rows = 0n;
    if (pairs.length % 2) throw new BadRequest(`${what}.${RANGES[what]}: pairs of first and end are expected`);
    for (let i = 0; i < pairs.length; i += 2) {
      const a = BigInt(pairs[i]), b = BigInt(pairs[i + 1]);
      if (a < 0n || b < 0n) throw new BadRequest(`${what}.${RANGES[what]}: no negative numbers`);
      if (b > a) rows += b - a;
    }
    if (rows > BigInt(MOST_ROWS)) throw new BadRequest(`${what}: at most ${MOST_ROWS} rows in one call`);
  }
  if (what === 'SoundLibraryService.ReadRecords' && (wire.limit === undefined || wire.limit < 0n || wire.limit > BigInt(MOST_RECORDS))) throw new BadRequest(`${what}: limit from 0 to ${MOST_RECORDS}`);

  if (service === 'FileSystemService') {
    if (FILE_PATHS[method]) checkFilePath(profile, wire[FILE_PATHS[method]], `${what}.${FILE_PATHS[method]}`);
    if (method === 'ReadFile' && (wire.read_bytes === undefined || wire.read_bytes < 1n || wire.read_bytes > BigInt(READ_FILE_BYTES))) throw new BadRequest(`${what}: read_bytes from 1 to ${READ_FILE_BYTES}`);
  }

  const rules = pathRules(profile);
  const ids = [];
  const named = objectPaths(schema, m[1], wire, what);
  if (what === 'ObjectService.GetID') named.push({ where: `${what}.object_path`, path: wire.object_path });   // its path is plain text
  if (what === 'ParameterDescriptorService.IsAssociatedLeafObject' && wire.object_id !== undefined) named.push({ where: `${what}.object_id`, id: wire.object_id });
  if (service === 'ObjectService' && fieldsByName(schema, m[1]).has('object_path') && !fieldsByName(schema, m[1]).get('object_path').repeated && wire.object_path === undefined) {
    throw new BadRequest(`${what}: object_path is needed`);
  }
  for (const n of named) {
    if (n.id !== undefined) { if (n.id < 0n) throw new BadRequest(`${n.where}: not an object id`); ids.push(n); continue; }
    const problem = objectPathProblem(n.path);
    if (problem) throw new BadRequest(`${n.where}: ${problem}`);
    checkObjectPath(rules, method, n.path);
  }
  return { wire, responseType: m[2], ids, rules, schema };
}

// ---------------------------------------------------------------------------------------------------------------
// the bridge
// ---------------------------------------------------------------------------------------------------------------
const first = (list, pick) => [...list.filter(pick), ...list.filter((x) => !pick(x))];
const answer = (status, body) => ({ status, body });
const refusedAnswer = (why, reason) => answer(403, { ok: false, error: 'refused', why, ...(reason ? { reason } : {}) });

/**
 * Options (all for tests; the defaults are the real thing):
 *   timing      overrides of TIMING
 *   interfaces  () -> [{name, address}]: the computer's adapters that have a link-local address
 *   mdns        (adapters) -> [{name, host, address, via}]: one mDNS question per adapter
 *   resolver    () -> [{name, host, address}]: the operating system's resolver for the host names the profiles know
 *   dial        ({host, port, localAddress}) -> socket: replaces net.connect
 *   profiles    the product profiles to choose from (PROFILES)
 */
export function createKorgBridge(opt = {}) {
  const timing = { ...TIMING, ...opt.timing };
  const profiles = opt.profiles || PROFILES;
  const adapters = () => (opt.interfaces || linkLocalInterfaces)().filter((a) => linkLocal(a.address)).map(({ name, address }) => ({ name, address }));
  const mdns = opt.mdns || ((list) => findUnits({ wait: timing.mdnsMs, interfaces: list }));
  const resolver = opt.resolver || (() => resolveHosts(resolverHosts()));
  const dial = opt.dial;
  const client = { name: 'MIDIMaster', version: clientVersion(), ...opt.client };   // what a writes session registers as
  const units = new Map();      // address -> Unit (connected, or lost with sessions waiting)
  const sessions = new Map();   // session id -> Session
  const opening = new Map();    // address -> promise of a Unit
  let timer = null;
  let finding = null;

  // ---- one instrument: its two connections, shared by its sessions --------------------------------------------
  class Unit {
    constructor(address) {
      Object.assign(this, { address, state: 'new', sessions: new Set(), queue: Promise.resolve(), busy: 0, link: null, sub: null,
        identity: null, profile: null, adapter: null, lastHeard: 0, lastFail: 0, why: '', quiet: undefined, pinging: false,
        epoch: 0,          // counts the losses of the link: a writes session belongs to the epoch it opened in
        writer: null,      // the open writes session of this unit (one at a time)
        liver: null,       // the open live session of this unit (one at a time: a newer one takes over)
        live: null });     // its LiveState (korg-live.mjs), kept while the unit is open
    }
    /** The unit's key: product, hardware id and address. */
    get key() { return `${this.identity?.product_name_code}:${String(this.identity?.unique_system_id || '').trim()}@${this.address}`; }

    /**
     * Open the connections through one of the adapters and identify the unit. Throws Fail.
     * events: false = the call connection only (discovery: identify, then close).
     */
    async connect(list, { events = true } = {}) {
      if (!linkLocal(this.address)) throw new Fail('no-answer', 'not a link-local address');   // every caller checked already; this is the last gate
      let last = null;
      for (const adapter of list) {
        const link = new KorgLink(this.address, { schema: CORE, readOnly: CORE_READS, port: PORTS.calls, timeout: timing.connectMs, localAddress: adapter.address, dial, keepLog: false });
        let sub = null;
        try {
          await link.connect();
          const identity = await link.call('ClientService', 'IdentifyServer', {}, { timeout: timing.identifyMs });
          if (!platformOk(identity)) throw new Fail('not-korg', 'the answer to IdentifyServer is not that of a Korg instrument on this link');
          if (this.identity && (identity.unique_system_id !== this.identity.unique_system_id || identity.product_name_code !== this.identity.product_name_code)) {
            throw new Fail('other-unit', 'another unit answers at this address now');
          }
          const profile = profileOf(identity, profiles);
          link.use(schemaOf(profile), readsOf(profile), profile?.writes || liveOf(profile) ? writesOf(profile) : {});   // writes: only marked calls of the write and live steps
          if (events) sub = await listen(this.address, { schema: schemaOf(profile), port: PORTS.events, timeout: timing.connectMs, localAddress: adapter.address, dial, onNote: (n) => { if (this.sub === sub) this.note(n); } });
          Object.assign(this, { link, sub, identity, profile, adapter, quiet: undefined });
          const closed = link.zmq.onClose;
          link.zmq.onClose = (e) => { closed?.(e); if (this.link === link) this.lost('the connection to the unit closed'); };
          if (sub) sub.onClose = () => { if (this.sub === sub) this.lost('the notification connection closed'); };
          return;
        } catch (e) {
          link.close(); sub?.close();
          last = e;
          if (e instanceof Fail) throw e;          // an answer came, and it is the wrong one: another adapter will not help
        }
      }
      throw new Fail('no-answer', `no answer from ${this.address}: ${last?.message || 'no adapter'}`);
    }
    opened() { this.state = 'open'; this.lastHeard = Date.now(); }

    /** One thing at a time on this unit's connection, in the order asked. */
    run(fn) {
      this.busy++;
      const p = this.queue.then(fn);
      this.queue = p.then(() => {}, () => {}).then(() => { this.busy--; });
      return p;
    }
    /** Inside run(): the connection is there, or made again after a loss. Throws LinkLost. */
    async ready() {
      if (this.state === 'open') return;
      if (this.state !== 'lost') throw new LinkLost('the session is closed');
      if (Date.now() - this.lastFail < timing.retryMs) throw new LinkLost(this.why);
      try {
        const list = adapters();
        if (!list.length) throw new Fail('no-answer', 'no USB network adapter');
        await this.connect(first(list, (a) => a.address === this.adapter?.address));
      } catch (e) {
        this.lastFail = Date.now();
        if (e.code === 'other-unit' || e.code === 'not-korg') this.end(e.message);   // this unit is gone for good
        throw new LinkLost(e.message);
      }
      this.opened();
      this.tell({ bridge: 'link-back' });
      if ([...this.sessions].some((s) => [...s.subs].some((x) => !x.meters))) this.readQuiet();
    }
    /** Inside run(): send one call and wait for its reply. */
    async raw(service, method, wire, ms) {
      if (!this.link) throw new LinkLost(this.why || 'no connection');
      try { return await this.link.call(service, method, wire, { timeout: ms }); } catch (e) {
        if (e instanceof RpcError && e.code === 'timeout') throw new Timeout(ms);
        if (e instanceof RpcError && e.code === 'closed') { this.lost('the connection to the unit closed'); throw new LinkLost(this.why); }
        if (e instanceof RpcError && e.code === 'refused') throw new Refused(e.message, 'not-a-read');   // the client's own check
        if (e instanceof RpcError && e.code === 'unknown') throw new BadRequest(e.message);
        throw e;
      }
    }
    /** A page's call: the guard first, then the unit. Returns the reply as JSON. observe(wire, reply): a writes session's backup. */
    send(service, method, request, asked, observe) {
      const plan = guard(this.profile, service, method, request);     // refused or malformed: nothing is queued
      const ms = deadlineOf(service, method, asked, timing);
      return this.run(async () => {
        await this.ready();
        for (const n of plan.ids) {                                    // an object named by id: the unit says which it is
          const r = await this.raw('ObjectService', 'GetFullPath', { object_path: { id: n.id } }, timing.callMs);
          if ((r.result && r.result !== 'RESULT_OK') || typeof r.full_path !== 'string' || objectPathProblem(r.full_path)) {
            throw new Refused(`${n.where}: the unit names no path for object ${n.id} (${r.result || 'no path'}), so the call cannot be checked and is not sent`, 'no-object');
          }
          checkObjectPath(plan.rules, method, r.full_path, `object ${n.id} (${r.full_path})`);
        }
        const reply = await this.raw(service, method, plan.wire, ms);
        observe?.(plan.wire, reply);
        return fromWire(plan.schema, plan.responseType, reply);
      });
    }

    /**
     * One write step of a writes session, on this unit's queue. The link must be the one the session opened on:
     * after a loss nothing is sent again (no automatic resume). A loss, a timeout or a failure stops the session's
     * writes and says where.
     */
    write(session, step, args) {
      const w = session.writes;
      const codec = createCodec(schemaOf(this.profile));
      return this.run(async () => {
        if (this.state !== 'open' || this.epoch !== w.epoch || !this.link) {
          w.stopped ||= { step, phase: 'before', why: 'the link was lost after this writes session opened' };
          throw new LinkLost(w.stopped.why);
        }
        const where = { step, phase: 'start' };
        const ctx = {
          profile: this.profile, codec, timing,
          phase: (phase, extra = {}) => Object.assign(where, extra, { phase }),
          send: async (service, method, wire, ms) => {
            if (this.state !== 'open' || this.epoch !== w.epoch || !this.link) throw new LinkLost(this.why || 'the link was lost');
            try { return await this.link.call(service, method, wire, { timeout: ms, write: true }); } catch (e) {
              if (e instanceof RpcError && e.code === 'timeout') throw new Timeout(ms);
              if (e instanceof RpcError && e.code === 'closed') { this.lost('the connection to the unit closed'); throw new LinkLost(this.why); }
              if (e instanceof RpcError && e.code === 'refused') throw new WriteRefused(e.message, 'not-a-write');
              throw e;
            }
          },
        };
        try { return await stepsOf(ctx)[step](args); } catch (e) {
          if (!(e instanceof WriteBad || e instanceof WriteRefused || e instanceof BadRequest)) w.stopped = { ...where, why: e.message, error: e.error || e.code || (e instanceof Timeout ? 'timeout' : e instanceof LinkLost ? 'link-lost' : 'failed') };
          throw e;
        }
      });
    }

    /** Inside run(): a live editing call (SetValue, ReadFromBuffer: korg-live.mjs checked the path). */
    async liveWrite(service, method, wire, ms) {
      if (!(service === 'ObjectService' && (method === 'SetValue' || method === 'ReadFromBuffer'))) throw new WriteRefused(`${service}.${method} is not a live edit`, 'not-a-write');
      const path = wire?.object_path?.path;
      const no = method === 'SetValue' ? liveRefusal(this.profile, path) : (typeof path === 'string' && path.toLowerCase() === liveOf(this.profile)?.root.toLowerCase() ? null : { reason: 'path', why: 'a whole buffer goes to the live root only' });
      if (no) throw new WriteRefused(no.why, no.reason);
      if (this.state !== 'open' || !this.link) throw new LinkLost(this.why || 'the link was lost');
      try { return await this.link.call(service, method, wire, { timeout: ms, write: true }); } catch (e) {
        if (e instanceof RpcError && e.code === 'timeout') throw new Timeout(ms);
        if (e instanceof RpcError && e.code === 'closed') { this.lost('the connection to the unit closed'); throw new LinkLost(this.why); }
        if (e instanceof RpcError && e.code === 'refused') throw new WriteRefused(e.message, 'not-a-write');
        throw e;
      }
    }
    /** The unit's LiveState (made once, kept while the unit is open). */
    liveState() {
      this.live ||= new LiveState(this.profile, timing, {
        read: (service, method, wire, ms) => this.raw(service, method, wire, ms),
        write: (service, method, wire, ms) => this.liveWrite(service, method, wire, ms),
        run: (fn) => this.run(fn),
        open: () => this.state === 'open' && !!this.link,
      });
      return this.live;
    }

    /** A notification from the unit. */
    note(msg) {
      this.lastHeard = Date.now();
      if (!msg || msg.error) return;
      const ping = msg.server_ping !== undefined, quitting = msg.server_quitting !== undefined;
      if (this.profile || ping || quitting) {
        const line = fromWire(schemaOf(this.profile), 'ServerPublishMessage', msg);
        const live = this.liver && !ping && !quitting ? this.live : null;
        const marked = live ? live.mark(line) : null;             // null: the object is named first
        for (const s of this.sessions) {
          for (const sub of s.subs) {
            if (ping && !sub.pings) continue;
            if (!sub.meters && this.quiet?.has(line.object_id)) continue;
            if (live && s === this.liver) { if (marked && (sub.meters || !marked.quiet)) sub.write(marked.line); continue; }
            sub.write(line);
          }
        }
        if (live && !marked) {
          live.name(line.object_id).then(() => {
            const m = this.live === live && this.liver ? live.mark(line) : null;
            if (m) for (const sub of this.liver.subs) if ((sub.meters || !m.quiet) && (sub.meters || !this.quiet?.has(line.object_id))) sub.write(m.line);
          });
        }
      }
      if (quitting) this.lost('the unit is stopping');
    }
    /** The ids of the objects whose notifications are left out unless asked for (the meters). */
    readQuiet() {
      if (this.quiet !== undefined || !this.profile?.quiet?.length) return;
      this.quiet = null;                                               // being read
      this.run(async () => {
        if (this.state !== 'open') throw new LinkLost();
        const ids = new Set();
        for (const path of this.profile.quiet) {
          const r = await this.raw('ObjectService', 'GetDeepDigest', { object_path: { path } }, timing.deepMs);
          for (const d of r.digest || []) ids.add(String(d.object_id));
        }
        this.quiet = ids;
      }).catch(() => { this.quiet = undefined; });
    }
    /** The keep-alive, once a tick. */
    beat(now) {
      if (this.state !== 'open') return;
      const silent = now - this.lastHeard;
      if (silent > timing.lostMs) { this.lost(`no notification from the unit for ${Math.round(timing.lostMs / 1000)} s`); return; }
      if (silent > timing.silentMs && !this.busy && !this.pinging) {
        this.pinging = true;
        this.run(() => (this.state === 'open' ? this.raw('ClientService', 'Ping', {}, timing.pingMs) : null))
          .catch(() => this.lost('the unit did not answer a ping'))
          .finally(() => { this.pinging = false; });
      }
    }
    tell(line) { for (const s of this.sessions) for (const sub of s.subs) sub.write(line); }
    /** The link is lost: close, tell the pages, and wait for the next request to try again. */
    lost(why) {
      if (this.state !== 'open') return;
      const { link, sub } = this;
      Object.assign(this, { state: 'lost', why, link: null, sub: null, quiet: undefined, epoch: this.epoch + 1 });
      if (this.live) this.live.stale = true;
      link?.close(); sub?.close();
      this.tell({ bridge: 'link-lost', why });
    }
    /** Close for good, with every session of this unit. */
    end(why) {
      if (this.state === 'closed') return;
      const { link, sub } = this;
      Object.assign(this, { state: 'closed', why, link: null, sub: null });
      link?.close(); sub?.close();
      this.live?.close(); this.live = null;
      for (const s of [...this.sessions]) s.end(why);
      if (units.get(this.address) === this) units.delete(this.address);
      if (!units.size && timer) { clearInterval(timer); timer = null; }
    }
    /** What a page is told about the unit. */
    about() {
      return {
        address: this.address,
        adapter: this.adapter,
        identity: fromWire(CORE, 'ClientIdentifyServerResponse', this.identity),
        profile: this.profile?.id || null,
        device: this.profile?.device || null,
        checked: !!this.profile?.checked.includes(this.identity.product_version),
        reads: this.profile ? 'all' : 'identify-only',
        writes: WRITES && !!this.profile?.writes,      // whether a writes session can be opened on this unit
        live: !!liveOf(this.profile),                  // whether a live session can be opened on this unit
        // where a page starts: the product's own object paths and the sound types its library keeps
        ...(this.profile?.roots ? { roots: this.profile.roots } : {}),
        ...(this.profile?.sounds ? { sounds: this.profile.sounds } : {}),
      };
    }
  }

  // ---- one page's hold on a unit ------------------------------------------------------------------------------
  class Session {
    constructor(unit) {
      Object.assign(this, { id: crypto.randomBytes(16).toString('hex'), unit, subs: new Set(), touched: Date.now(), ended: false,
        writes: null,      // a writes session: {clientId, epoch, backup, stopped}
        live: null });     // a live session: {backup (the edit buffer when it opened), at, epoch}
      unit.sessions.add(this);
      sessions.set(this.id, this);
    }
    end(why) {
      if (this.ended) return;
      this.ended = true;
      for (const sub of [...this.subs]) sub.finish({ bridge: 'closed', why });
      this.unit.sessions.delete(this);
      sessions.delete(this.id);
      let bye = null;
      if (this.unit.writer === this) this.unit.writer = null;
      if (this.unit.liver === this) { this.unit.liver = null; this.unit.live?.close(); }
      if (this.writes) {
        const unit = this.unit, w = this.writes;
        // the librarian's disconnect (section 8.3): Remove, deadline 500 ms; not after the link was lost
        if (unit.state === 'open' && unit.epoch === w.epoch && w.clientId > 0) {
          bye = unit.run(() => (unit.state === 'open' && unit.epoch === w.epoch ? unit.link.call('ClientService', 'Remove', { client_id: w.clientId }, { timeout: 500, write: true }) : null)).catch(() => {});
        }
      }
      // the unit's link stays until a Remove on its way has gone, also when another session ends meanwhile
      const unit = this.unit;
      if (bye) { const p = bye.finally(() => { if (unit.bye === p) unit.bye = null; }); unit.bye = p; }
      if (!unit.sessions.size) {
        if (unit.bye) unit.bye.finally(() => { if (!unit.sessions.size) unit.end(why); });
        else unit.end(why);
      }
    }
    /** A writes session's state for the page. */
    writeState() {
      const w = this.writes;
      if (!w) return { writes: false };
      const stopped = w.stopped || (this.unit.epoch !== w.epoch ? { phase: 'before', why: 'the link was lost after this writes session opened' } : null);
      return { writes: true, client_id: w.clientId, backup: w.backup?.progress() ?? null, stopped };
    }
    /** A live session's state for the page: {live: false} or {live: {root, backup: {bytes, at}, objects, stopped}}. */
    liveState() {
      const l = this.live;
      if (!l) return { live: false };
      const stopped = this.unit.epoch !== l.epoch ? { why: 'the link was lost after this live session opened' } : null;
      return { live: { root: liveOf(this.unit.profile).root, backup: { bytes: l.backup.length, at: new Date(l.at).toISOString() }, objects: l.objects, stopped } };
    }
    tell(line) { for (const sub of this.subs) sub.write(line); }
    /** The notifications as a stream of JSON lines. */
    events({ pings, meters }) {
      const session = this;
      const text = new TextEncoder();
      const sub = {
        pings, meters, last: Date.now(), done: false, controller: null,
        write(line) {
          if (sub.done) return;
          try { sub.controller.enqueue(text.encode(JSON.stringify(line) + '\n')); } catch { sub.finish(); return; }
          sub.last = Date.now();
          if (sub.controller.desiredSize < -MAX_QUEUED_LINES) sub.finish();          // nobody reads it
        },
        finish(line) {
          if (sub.done) return;
          if (line) sub.write(line);
          sub.done = true;
          try { sub.controller.close(); } catch { /* cancelled */ }
          session.subs.delete(sub);
          session.touched = Date.now();
        },
      };
      return new ReadableStream({
        start(controller) {
          sub.controller = controller;
          session.subs.add(sub);
          sub.write({ bridge: 'hello', state: session.unit.state, profile: session.unit.profile?.id || null });
          if (!meters && session.unit.state === 'open') session.unit.readQuiet();
        },
        cancel() { sub.done = true; session.subs.delete(sub); session.touched = Date.now(); },
      }, new CountQueuingStrategy({ highWaterMark: 64 }));
    }
  }

  function tick() {
    const now = Date.now();
    for (const s of [...sessions.values()]) {
      for (const sub of [...s.subs]) if (now - sub.last >= timing.aliveMs) sub.write({ bridge: 'alive', state: s.unit.state });
      if (!s.subs.size && now - s.touched > timing.idleMs) s.end('closed: no request for a while');
    }
    for (const u of [...units.values()]) u.beat(now);
  }

  /** The Unit at an address: the one already connected (identified again), or a new connection. Throws Fail. */
  function unitAt(address, list, via) {
    const waiting = opening.get(address);
    if (waiting) return waiting;
    const p = (async () => {
      const have = units.get(address);
      if (have) {
        try {
          await have.run(async () => {
            await have.ready();
            const identity = await have.raw('ClientService', 'IdentifyServer', {}, timing.identifyMs);
            if (!platformOk(identity) || identity.unique_system_id !== have.identity.unique_system_id || identity.product_name_code !== have.identity.product_name_code) have.end('another unit answers at this address now');
          });
        } catch (e) { if (have.state !== 'closed') throw new Fail('no-answer', e.message); }
        if (have.state !== 'closed') return have;
      }
      const unit = new Unit(address);
      await unit.connect(first(list, (a) => a.address === via));
      unit.opened();
      units.set(address, unit);
      if (!timer) { timer = setInterval(tick, timing.tickMs); timer.unref?.(); }
      return unit;
    })().finally(() => opening.delete(address));
    opening.set(address, p);
    return p;
  }

  // ---- the requests -------------------------------------------------------------------------------------------
  async function find(url) {
    const typed = url.searchParams.get('address');
    if (typed !== null && !linkLocal(typed)) return refusedAnswer('only a link-local address (169.254.x.x) on a USB network adapter can be asked', 'address');
    const list = adapters();
    const out = { ok: true, adapters: list, units: [], rejected: [] };
    if (!list.length) return answer(200, { ...out, why: 'no-adapter' });
    const look = async () => {
      let candidates;
      if (typed !== null) candidates = [{ address: typed, source: 'typed' }];
      else {
        candidates = (await mdns(list)).filter((c) => c.address).map((c) => ({ ...c, source: c.source || 'mdns' }));
        if (!candidates.length) candidates = (await resolver()).map((c) => ({ ...c, source: c.source || 'resolver' }));   // only when mDNS found nothing
      }
      const seen = new Set();
      for (const c of candidates) {
        if (seen.has(c.address)) continue;
        seen.add(c.address);
        const shown = { name: c.name || '', host: c.host || '', address: c.address, source: c.source };
        if (!linkLocal(c.address)) { out.rejected.push({ ...shown, why: 'not a link-local address' }); continue; }
        const probe = new Unit(c.address);                              // identify, then close: nothing stays open
        try {
          await probe.connect(first(list, (a) => a.address === c.via), { events: false });
          out.units.push({ ...shown, ...probe.about() });
        } catch (e) { out.rejected.push({ ...shown, why: e.code || 'no-answer' }); }
        probe.link?.close();
      }
      if (!out.units.length) out.why = 'no-unit';
      return answer(200, out);
    };
    if (typed !== null) return look();
    finding ||= look().finally(() => { finding = null; });               // one discovery at a time
    return finding;
  }

  async function open(body) {
    if (body.writes !== undefined && typeof body.writes !== 'boolean') return answer(400, { ok: false, error: 'bad-request', why: 'writes: true or false' });
    if (body.live !== undefined && typeof body.live !== 'boolean') return answer(400, { ok: false, error: 'bad-request', why: 'live: true or false' });
    if (body.port !== undefined && body.port !== PORTS.calls) return refusedAnswer('only the ports 50000 and 50001 of the unit are used', 'port');
    if (!linkLocal(body.address)) return refusedAnswer('only a link-local address (169.254.x.x) on a USB network adapter can be opened', 'address');
    const list = adapters();
    if (!list.length) return answer(502, { ok: false, error: 'no-adapter', why: 'no USB network adapter with a link-local address' });
    if (sessions.size >= MAX_SESSIONS) return answer(503, { ok: false, error: 'busy', why: 'too many open sessions' });
    let unit;
    try {
      unit = await unitAt(body.address, list, typeof body.adapter === 'string' ? body.adapter : undefined);
    } catch (e) {
      return answer(502, { ok: false, error: e.code === 'not-korg' ? 'not-korg' : 'no-answer', why: e.message });
    }
    const session = new Session(unit);
    if (body.live === true && !liveOf(unit.profile)) { session.end('live refused'); return refusedAnswer(`${unit.profile?.name || 'this product'} is not edited live by this bridge`, 'no-live'); }
    /** The live part of an open: the edit buffer read and kept, the object map read; then the answer. */
    const opened = async (extra = {}) => {
      if (body.live !== true) return answer(200, { ok: true, session: session.id, ...unit.about(), ...extra });
      try {
        const live = unit.liveState();
        const got = await unit.run(async () => {
          await unit.ready();
          const epoch = unit.epoch;
          const backup = await live.read();
          const objects = await live.loadMap();
          return { backup, objects, epoch };
        });
        const before = unit.liver;
        if (before && before !== session && !before.ended) { before.live = null; before.tell({ bridge: 'live-ended', why: 'another page opened live editing on this unit' }); }
        unit.liver = session;
        session.live = { backup: got.backup, at: Date.now(), epoch: got.epoch, objects: got.objects };
        return answer(200, { ok: true, session: session.id, ...unit.about(), ...extra, ...session.liveState() });
      } catch (e) {
        session.end('live refused');
        return answer(e instanceof Timeout ? 504 : 502, { ok: false, error: e instanceof Timeout ? 'timeout' : 'link-lost', why: `the edit buffer could not be read for live editing: ${e.message}` });
      }
    };
    if (body.writes === true) {
      const refuse = (why, reason, status = 403) => { session.end('writes refused'); return status === 403 ? refusedAnswer(why, reason) : answer(status, { ok: false, error: reason, why }); };
      if (!WRITES || !unit.profile?.writes) return refuse(`${unit.profile?.name || 'this product'} takes no writes from this bridge`, 'no-writes');
      if (unit.writer && !unit.writer.ended) return refuse('another writes session is open on this unit', 'writes-busy');
      unit.writer = session;
      let added = null;
      try {
        // the librarian's connect (section 8.1): Add, GetAllSampleCollectionInfo, GetDigest |, SetDateTime (UTC, month 0-11)
        const w = await unit.run(async () => {
          await unit.ready();
          const epoch = unit.epoch;
          const add = await unit.link.call('ClientService', 'Add', { client_name: client.name, client_version: client.version }, { timeout: timing.identifyMs, write: true });
          if ((add.result && add.result !== 'RESULT_OK') || !(add.client_id > 0)) return { rejected: add.rejection_reason || add.result || 'no client id' };
          added = { clientId: add.client_id, epoch };
          await unit.raw('SoundLibraryService', 'GetAllSampleCollectionInfo', {}, timing.callMs);
          await unit.raw('ObjectService', 'GetDigest', { object_path: { path: '|' } }, timing.callMs);
          const d = new Date();
          await unit.link.call('ClientService', 'SetDateTime', { year: d.getUTCFullYear(), month: d.getUTCMonth(), day: d.getUTCDate(), hour: d.getUTCHours(), minute: d.getUTCMinutes(), second: d.getUTCSeconds() }, { timeout: timing.identifyMs, write: true });
          return { clientId: add.client_id, epoch, unavailable: !!add.synth_is_unavailable };
        });
        if (w.rejected) return refuse(`the unit did not take this app as a client: ${w.rejected}`, 'rejected');
        session.writes = { clientId: w.clientId, epoch: w.epoch, backup: new Backup(unit.profile.writes, schemaOf(unit.profile).ENUMS), stopped: null };
        return opened({ ...session.writeState(), unavailable: w.unavailable });
      } catch (e) {
        if (added) session.writes = { ...added, backup: null, stopped: { phase: 'open', why: e.message } };   // so that closing removes the client
        return refuse(`the unit did not answer the writes session's start: ${e.message}`, e instanceof Timeout ? 'timeout' : 'link-lost', 502);
      }
    }
    return opened();
  }

  async function call(body) {
    const session = sessions.get(typeof body.session === 'string' ? body.session : '');
    if (!session) return answer(502, { ok: false, error: 'link-lost', why: 'no such session' });
    session.touched = Date.now();
    try {
      const w = session.writes;
      const observe = w ? (wire, reply) => w.backup.observe(body.service, body.method, wire, reply) : undefined;
      const response = await session.unit.send(body.service, body.method, body.request, body.timeout, observe);
      return answer(200, { ok: true, response });
    } catch (e) {
      if (e instanceof BadRequest) return answer(400, { ok: false, error: 'bad-request', why: e.message });
      if (e instanceof Refused) return refusedAnswer(e.message, e.reason);
      if (e instanceof Timeout) return answer(504, { ok: false, error: 'timeout', ms: e.ms });
      if (e instanceof LinkLost) return answer(502, { ok: false, error: 'link-lost', why: e.message });
      if (e instanceof RpcError && e.code === 'rpcz') {
        if (e.applicationError === -5) return answer(200, { ok: false, error: 'not-implemented', text: e.text || '' });
        return answer(200, { ok: false, error: 'rpcz', status: e.status, application_error: e.applicationError ?? 0, text: e.text || '' });
      }
      return answer(502, { ok: false, error: 'bad-reply', why: String(e?.message || e) });
    } finally { session.touched = Date.now(); }
  }

  /** One step of the librarian's sending sequences in a writes session (korg-writes.mjs). */
  async function write(body) {
    const session = sessions.get(typeof body.session === 'string' ? body.session : '');
    if (!session) return answer(502, { ok: false, error: 'link-lost', why: 'no such session' });
    session.touched = Date.now();
    const w = session.writes;
    if (!w) return refusedAnswer('this session was not opened for writes ({writes: true})', 'not-writes');
    const steps = stepNames(session.unit.profile?.writes);
    if (!steps.includes(body.step)) return answer(400, { ok: false, error: 'bad-request', why: `step: one of ${steps.join(', ')}` });
    const st = session.writeState();
    if (st.stopped) return answer(403, { ok: false, error: 'refused', reason: 'stopped', why: 'the writes of this session stopped; open a new writes session (and read a new backup) to go on', stopped: st.stopped });
    const liveStep = (body.step === 'param' || body.step === 'edit') && session.live && session.live.epoch === session.unit.epoch;   // the edit buffer only: its backup was read on open
    if (!st.backup?.complete && !liveStep) {
      const what = session.unit.profile.writes.mode === 'rows' ? 'every stored sound, the settings blocks and the calibration' : 'every program, the favourites and the settings blocks';
      return answer(403, { ok: false, error: 'refused', reason: 'no-backup', why: `this session has not read a full backup yet (${what})`, backup: st.backup });
    }
    const { session: _s, step, ...args } = body;
    try {
      const result = await session.unit.write(session, step, args);
      return answer(200, { ok: true, step, ...result });
    } catch (e) {
      const stopped = session.writes.stopped || null;
      if (e instanceof WriteBad || e instanceof BadRequest) return answer(400, { ok: false, error: 'bad-request', why: e.message });
      if (e instanceof WriteRefused || e instanceof Refused) return refusedAnswer(e.message, e.reason);
      if (e instanceof WriteFailed) return answer(200, { ok: false, error: e.error, why: e.message, detail: e.detail, stopped });
      if (e instanceof Timeout) return answer(504, { ok: false, error: 'timeout', ms: e.ms, stopped });
      if (e instanceof LinkLost) return answer(502, { ok: false, error: 'link-lost', why: e.message, stopped });
      if (e instanceof RpcError && e.code === 'rpcz') return answer(200, { ok: false, error: 'rpcz', status: e.status, application_error: e.applicationError ?? 0, text: e.text || '', stopped });
      return answer(502, { ok: false, error: 'bad-reply', why: String(e?.message || e), stopped });
    } finally { session.touched = Date.now(); }
  }

  /** One live editing request of a live session (korg-live.mjs). */
  async function live(body) {
    const session = sessions.get(typeof body.session === 'string' ? body.session : '');
    if (!session) return answer(502, { ok: false, error: 'link-lost', why: 'no such session' });
    session.touched = Date.now();
    const l = session.live;
    if (!l) return refusedAnswer('this session does not edit live (open it with {live: true}, or another page took live editing over)', 'not-live');
    if (!LIVE_OPS.includes(body.op)) return answer(400, { ok: false, error: 'bad-request', why: `op: one of ${LIVE_OPS.join(', ')}` });
    const unit = session.unit;
    if (unit.epoch !== l.epoch) return answer(403, { ok: false, error: 'refused', reason: 'stopped', why: 'the link was lost after this live session opened: open a new one (the edit buffer is read again)' });
    const state = unit.liveState();
    try {
      if (body.op === 'backup') return answer(200, { ok: true, buffer: l.backup.toString('base64'), at: new Date(l.at).toISOString() });
      if (body.op === 'set') return answer(200, { ok: true, results: await state.set(body.values) });
      if (body.op === 'read') return answer(200, { ok: true, buffer: (await unit.run(async () => { await unit.ready(); return state.read(); })).toString('base64') });
      let block = l.backup;
      if (body.op === 'edit') {
        if (typeof body.buffer !== 'string' || body.buffer.length % 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(body.buffer)) return answer(400, { ok: false, error: 'bad-request', why: 'buffer: bytes as base64 are expected' });
        block = Buffer.from(body.buffer, 'base64');
      }
      const r = await unit.run(async () => { await unit.ready(); if (unit.epoch !== l.epoch) throw new LinkLost('the link was lost'); return state.edit(block); });
      return answer(200, { ok: true, op: body.op, ...r });
    } catch (e) {
      if (e instanceof WriteBad || e instanceof BadRequest) return answer(400, { ok: false, error: 'bad-request', why: e.message });
      if (e instanceof WriteRefused || e instanceof Refused) return refusedAnswer(e.message, e.reason);
      if (e instanceof WriteFailed) return answer(200, { ok: false, error: e.error, why: e.message, detail: e.detail });
      if (e instanceof Timeout) return answer(504, { ok: false, error: 'timeout', ms: e.ms });
      if (e instanceof LinkLost) return answer(502, { ok: false, error: 'link-lost', why: e.message });
      if (e instanceof RpcError && e.code === 'rpcz') return answer(200, { ok: false, error: 'rpcz', status: e.status, application_error: e.applicationError ?? 0, text: e.text || '' });
      return answer(502, { ok: false, error: 'bad-reply', why: String(e?.message || e) });
    } finally { session.touched = Date.now(); }
  }

  function state(body) {
    const session = sessions.get(typeof body.session === 'string' ? body.session : '');
    if (!session) return answer(502, { ok: false, error: 'link-lost', why: 'no such session' });
    session.touched = Date.now();
    return answer(200, { ok: true, state: session.unit.state, ...session.writeState(), ...session.liveState() });
  }

  function events(url) {
    const session = sessions.get(url.searchParams.get('session') || '');
    if (!session) return answer(502, { ok: false, error: 'link-lost', why: 'no such session' });
    session.touched = Date.now();
    const stream = session.events({ pings: url.searchParams.get('pings') === '1', meters: url.searchParams.get('meters') === '1' });
    return new Response(stream, { status: 200, headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
  }

  function close(body) {
    sessions.get(typeof body.session === 'string' ? body.session : '')?.end('closed by the page');
    return answer(200, { ok: true });
  }

  return {
    id: 'korg',
    /** For /link/status: the products with a profile. */
    describe: () => ({ products: profiles.map((p) => ({ id: p.id, device: p.device, name: p.name, codes: p.codes, checked: p.checked, writes: WRITES && !!p.writes, live: !!liveOf(p) })), writes: WRITES }),
    /** {action, method, url, body} -> {status, body} or a Response (the events stream); null: no such request. */
    async handle({ action, method, url, body }) {
      if (method === 'GET' && action === 'find') return find(url);
      if (method === 'GET' && action === 'events') return events(url);
      if (method === 'POST' && action === 'open') return open(body);
      if (method === 'POST' && action === 'call') return call(body);
      if (method === 'POST' && action === 'write') return write(body);
      if (method === 'POST' && action === 'state') return state(body);
      if (method === 'POST' && action === 'live') return live(body);
      if (method === 'POST' && action === 'close') return close(body);
      return null;
    },
    close() { for (const u of [...units.values()]) u.end('the bridge closed'); if (timer) { clearInterval(timer); timer = null; } },
    /** For tests: what is open. */
    state: () => ({ units: [...units.values()].map((u) => ({ key: u.key, state: u.state, sessions: u.sessions.size })), sessions: sessions.size }),
  };
}
