// Korg USB link: the page's side.
//
// Korg's opsix, modwave, wavestate and multi/poly carry a USB network function next to USB MIDI; Korg's Sound Librarian does its transfers over it. A page cannot open that
// connection itself, so the app's local Node side does (server/link/korg.mjs, in the desktop app and in
// `node serve.js`) and this module talks to it with fetch('/link/korg/...'). On a plain web host there is no
// bridge: status() says so and the link functions are shown as unavailable.
//
// A page's own calls are reads only: the bridge decides that itself. Writes are the bridge's own write steps (the
// librarian's sending sequences, by object path, each read back and compared), in a session opened with
// {writes: true} and only after that session read a full backup (opsixWrites below). Live editing (row 68e): a
// session opened with {live: true} sets values in the edit buffer at once (session.liveOp, liveEdits below); the
// bridge reads the edit buffer as the session opens and refuses anything outside it.
// Reference: docs/devices/korg-opsix-link.md, sections 15 and 17; docs/devices/korg-link-products.md (the other products).
//
//   const korg = createKorgLink();
//   if (!(await korg.status()).bridge) ...                     // no bridge: needs the desktop app or node serve.js
//   const { units, why } = await korg.find();                  // the instruments on the USB links, each identified
//   const session = await korg.open(units[0].address);         // .identity, .profile ('opsix', 'modwave' ... or null), .unitId
//   const digest = await session.digest('|Operator6|Display Brightness');
//   const watch = session.events((ev) => ..., { onState: (state) => ... });   // 'open' | 'lost' | 'closed'
//   await session.close();
//
// In the JSON of a call, bytes are base64 and 64-bit numbers are decimal strings (b64ToBytes, Number()).

const HEADER = { 'X-MIDIMaster': '1' };
const NO_BRIDGE = 'The USB link needs the desktop app or "node serve.js": this page has no link bridge.';
const LONGEST_DEADLINE = 15000;   // the bridge's longest default deadline (ReadFile, GetDeepDigest)
const HTTP_MARGIN = 10000;        // on top of a call's deadline: calls queue behind each other in the bridge
const LOST_AFTER = 20000;         // no line on the events stream for this long: the link counts as lost
const RETRY_EVERY = 2000;         // while lost, a ping this often makes the bridge try the unit again

/** code: 'no-bridge' | 'refused' | 'bad-request' | 'timeout' | 'link-lost' | 'not-implemented' | 'rpcz' | 'result' |
 *  'no-answer' | 'no-adapter' | 'not-korg' | 'busy' | 'bad-reply' | 'aborted' | 'wrong-product'. */
export class LinkError extends Error {
  constructor(code, message, info = {}) {
    super(message);
    this.name = 'LinkError';
    Object.assign(this, info, { code });
  }
}

export const b64ToBytes = (s) => Uint8Array.from(atob(s || ''), (c) => c.charCodeAt(0));
export function bytesToB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
/** The length-prefixed blocks of a "Korg" container (a stored sound, a librarian file): [FileInfo, payload ...], or null. */
export function containerBlocks(bytes) {
  if (!bytes || bytes.length < 8 || bytes[0] !== 0x4b || bytes[1] !== 0x6f || bytes[2] !== 0x72 || bytes[3] !== 0x67) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const blocks = [];
  let at = 4;
  while (at + 4 <= bytes.length) {
    const n = view.getUint32(at, true);
    if (at + 4 + n > bytes.length) return null;
    blocks.push(bytes.subarray(at + 4, at + 4 + n));
    at += 4 + n;
  }
  return at === bytes.length ? blocks : null;
}
/** How a call names an object: by its path (|Name|Name) or by its id (a number, or its digits). */
export const objectPath = (p) => ((typeof p === 'number' || /^\d+$/.test(p)) ? { id: String(p) } : { path: p });
/** Sorted row ids as the [first, end) pairs the record calls take. */
export function rowRanges(rows) {
  const sorted = [...new Set(rows.map(Number))].sort((a, b) => a - b);
  const out = [];
  for (const r of sorted) {
    if (out.length && out[out.length - 1] === r) out[out.length - 1] = r + 1;
    else out.push(r, r + 1);
  }
  return out;
}

function errorOf(data, what) {
  const text = {
    refused: `The bridge does not send this: ${data.why || ''}`,
    'bad-request': `Not a valid request: ${data.why || ''}`,
    timeout: `The unit did not answer${data.ms ? ` in ${data.ms} ms` : ''}.`,
    'link-lost': `The USB link to the unit is lost${data.why ? ` (${data.why})` : ''}.`,
    'not-implemented': 'The unit does not implement this call.',
    rpcz: `The unit answered with an error: ${data.status || ''} ${data.text || ''}`.trim(),
    'no-answer': `No answer on the USB link${data.why ? `: ${data.why}` : ''}.`,
    'no-adapter': 'No USB network adapter: check the cable and the unit\'s "USB Network" setting.',
    'not-korg': 'The device at this address is not a Korg instrument on this link.',
    busy: 'Too many open link sessions.',
    mismatch: `The unit reads back otherwise than it was sent${data.why ? ` (${data.why})` : ''}.`,
    result: `The unit did not take it${data.why ? `: ${data.why}` : ''}.`,
  }[data.error] || `${data.error || 'error'}${data.why ? `: ${data.why}` : ''}`;
  return new LinkError(data.error || 'error', what ? `${what}: ${text}` : text, data);
}

/**
 * fetch: the fetch to use (tests pass their own). base: '' for the app's own origin.
 */
export function createKorgLink({ fetch: fetchFn, base = '' } = {}) {
  const doFetch = fetchFn || ((...a) => globalThis.fetch(...a));
  let known = null;

  /** One request to the bridge: {status, data}. Throws LinkError 'no-bridge' | 'timeout' | 'aborted'. */
  async function ask(path, { body, timeout = 10000, signal } = {}) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeout);
    const onAbort = () => ctl.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    if (signal?.aborted) ctl.abort();
    let res;
    let data = null;
    try {
      res = await doFetch(base + path, {
        method: body ? 'POST' : 'GET',
        headers: body ? { ...HEADER, 'Content-Type': 'application/json' } : HEADER,
        body: body ? JSON.stringify(body) : undefined,
        signal: ctl.signal,
        cache: 'no-store',
      });
      try { data = await res.json(); } catch { /* not the bridge's answer */ }
    } catch (e) {
      if (signal?.aborted) throw new LinkError('aborted', 'Stopped.');
      if (ctl.signal.aborted) throw new LinkError('timeout', 'The link bridge did not answer.', { ms: timeout });
      throw new LinkError('no-bridge', NO_BRIDGE, { cause: e });
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
    if (!data || typeof data !== 'object' || typeof data.ok !== 'boolean') throw new LinkError('no-bridge', NO_BRIDGE, { status: res.status });
    return { status: res.status, data };
  }

  class KorgSession {
    constructor(info) {
      const { address, adapter, identity, profile, device, checked, reads, writes, roots, sounds } = info;
      /**
       * address, adapter {name, address}, identity (IdentifyServer), profile ('opsix', 'modwave', 'wavestate',
       * 'multipoly' | null), device, checked, reads, writes; roots and sounds where the profile has them (productReads).
       */
      Object.assign(this, { id: info.session, address, adapter, identity, profile, device, checked, reads, writes,
        roots: roots || null, sounds: sounds || [], descriptors: new Map(), closed: false });
      /** The unit's hardware id: key backups by it (the address changes with every plug-in). */
      this.unitId = String(info.identity?.unique_system_id || '').trim();
      /** writes: whether the unit can take a writes session. clientId: this is one (the unit's client id), else 0. */
      this.clientId = Number(info.client_id || 0);
      this.backup = info.backup || null;
      /**
       * canLive: the bridge edits this product live. live: a live session's state {root, backup: {bytes, at},
       * objects, stopped}, else null (an answer of the bridge gives `live` as a boolean before a live open).
       */
      this.canLive = !!info.live;
      this.live = info.live && typeof info.live === 'object' ? info.live : null;
    }
    get writing() { return this.clientId > 0; }

    /** One call. Returns the reply message; a `result` other than RESULT_OK is in it. Throws LinkError. */
    async call(service, method, request = {}, { timeout, signal } = {}) {
      const { data } = await ask('/link/korg/call', {
        body: { session: this.id, service, method, request, ...(timeout ? { timeout } : {}) },
        timeout: (timeout || LONGEST_DEADLINE) + HTTP_MARGIN,
        signal,
      });
      if (data.ok) return data.response;
      throw errorOf(data, `${service}.${method}`);
    }
    /** call() that also throws (code 'result') when the unit's result is not RESULT_OK. */
    async ok(service, method, request, opt) {
      const r = await this.call(service, method, request, opt);
      if (r.result !== undefined && r.result !== 'RESULT_OK') throw new LinkError('result', `${service}.${method}: ${r.result}`, { result: r.result, response: r });
      return r;
    }
    /**
     * One write step of a writes session (the bridge's: 'program', 'reload', 'select', 'favourites', 'global',
     * 'edit'; args as section 15 lists them). Returns the step's answer. Throws LinkError; after a failed step the
     * error's `stopped` says where the writes stopped, and the session takes no more writes.
     */
    async write(step, args = {}, { signal, timeout = 60000 } = {}) {
      const { data } = await ask('/link/korg/write', { body: { session: this.id, step, ...args }, timeout, signal });
      if (data.ok) return data;
      throw errorOf(data, `write ${step}`);
    }
    /**
     * One request of a live session (open(address, {live: true})): op 'set' {values: [{path, value} | {path, stored}]}
     * -> {results: [{path, sent, value, text, taken, superseded?, rebuilt?} | {path, refused, reason} | {path, taken:
     * false, problem}]}; 'read' -> {buffer}; 'edit' {buffer} -> {bytes, tries, equal, buffer}; 'restore' (the edit
     * buffer as the session opened) -> the same; 'backup' -> {buffer, at}. Buffers are base64. Throws LinkError
     * ('refused' with reason 'stopped' after the link was lost, 'not-live' after another page took live editing over).
     */
    async liveOp(op, args = {}, { signal, timeout = 30000 } = {}) {
      const { data } = await ask('/link/korg/live', { body: { session: this.id, op, ...args }, timeout, signal });
      if (data.ok) return data;
      throw errorOf(data, `live ${op}`);
    }
    /** A writes session's state: {state, writes, client_id, backup {slots, of, buffers, missing, complete}, stopped}. */
    async writeState({ signal } = {}) {
      const { data } = await ask('/link/korg/state', { body: { session: this.id }, timeout: 5000, signal });
      if (!data.ok) throw errorOf(data, 'state');
      return data;
    }
    async close() {
      if (this.closed) return;
      this.closed = true;
      try { await ask('/link/korg/close', { body: { session: this.id }, timeout: 3000 }); } catch { /* the bridge closes idle sessions itself */ }
    }

    /**
     * The unit's notifications: onEvent({object_id, object_value_changed: {value, value_as_text}}) and so on
     * (section 11 of the document). The bridge leaves out the once-a-second pings and the meters unless asked.
     * onState(state, why): 'open', 'lost' (cable out, unit off: the stream stays, and while lost a ping every
     * 2 s lets the bridge find the unit again; retry: false switches that off), 'closed' (the session ended, the
     * stream was stopped, or no bridge).
     * Returns {stop(), done}.
     */
    events(onEvent, { pings = false, meters = false, onState, retry = true, retryEvery = RETRY_EVERY } = {}) {
      const session = this;
      const ctl = new AbortController();
      let state = 'connecting';
      let last = Date.now();
      let watchdog = null;
      let retryTimer = null;
      const set = (next, why) => {
        if (next === state) return;
        state = next;
        clearInterval(retryTimer);
        retryTimer = null;
        if (next === 'lost' && retry) retryTimer = setInterval(() => { session.call('ClientService', 'Ping', {}).catch(() => {}); }, retryEvery);
        try { onState?.(next, why); } catch { /* the page's own fault */ }
      };
      const take = (ev) => {
        if (!ev.bridge) { try { onEvent?.(ev); } catch { /* the page's own fault */ } return; }
        if (ev.bridge === 'hello' || ev.bridge === 'alive') set(ev.state === 'open' ? 'open' : 'lost');
        else if (ev.bridge === 'link-lost') set('lost', ev.why);
        else if (ev.bridge === 'link-back') set('open');
        else if (ev.bridge === 'closed') set('closed', ev.why);
        else if (ev.bridge === 'live-ended') { session.live = null; try { onEvent?.(ev); } catch { /* the page's own fault */ } }
      };
      const done = (async () => {
        let why;
        try {
          const res = await doFetch(`${base}/link/korg/events?session=${encodeURIComponent(session.id)}${pings ? '&pings=1' : ''}${meters ? '&meters=1' : ''}`,
            { headers: HEADER, signal: ctl.signal, cache: 'no-store' });
          if (!res.ok || !res.body) { why = 'no events stream'; return; }
          const reader = res.body.getReader();
          const text = new TextDecoder();
          let buf = '';
          last = Date.now();
          watchdog = setInterval(() => { if (state === 'open' && Date.now() - last > LOST_AFTER) set('lost', 'the link bridge went silent'); }, 1000);
          for (;;) {
            const { done: end, value } = await reader.read();
            if (end) break;
            last = Date.now();
            buf += text.decode(value, { stream: true });
            for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) {
              const line = buf.slice(0, i);
              buf = buf.slice(i + 1);
              if (line) { let ev = null; try { ev = JSON.parse(line); } catch { /* not a line of ours */ } if (ev) take(ev); }
            }
          }
        } catch { why = ctl.signal.aborted ? 'stopped' : 'the events stream broke'; } finally {
          clearInterval(watchdog);
          set('closed', why);
        }
      })();
      return { stop() { ctl.abort(); clearInterval(retryTimer); }, done };
    }

    // ---- reads every product of the platform answers the same way ---------------------------------------------
    /** Everything about one object: {object_id, name, full_path, value, value_as_text, value_descriptor_id, child_id ...}. */
    digest(path, opt) { return this.ok('ObjectService', 'GetDigest', { object_path: objectPath(path) }, opt); }
    /** The digests of an object and of everything below it (a whole program: one call). */
    async deepDigest(path, opt) { return (await this.ok('ObjectService', 'GetDeepDigest', { object_path: objectPath(path) }, opt)).digest || []; }
    /** The text the unit shows for an object's value. */
    async valueText(path, opt) { return (await this.digest(path, opt)).value_as_text ?? ''; }
    /** An object as one block of bytes (the message of its storage type). Changes nothing on the unit. */
    async writeToBuffer(path, opt) { return b64ToBytes((await this.ok('ObjectService', 'WriteToBuffer', { object_path: objectPath(path) }, opt)).buffer); }
    /** A parameter descriptor (type, range, unit, texts of a list): {value_descriptor, string_list_value, valid_value ...}. Kept per session. */
    async descriptor(id, opt) {
      const key = String(id);
      if (!this.descriptors.has(key)) this.descriptors.set(key, await this.ok('ParameterDescriptorService', 'GetDigest', { value_descriptor_id: key }, opt));
      return this.descriptors.get(key);
    }
    /** The unit's own text for a value of a descriptor ({int_value: 13800} -> "(23679.64 Hz)  +138.00"). */
    async textOf(descriptorId, value, opt) { return (await this.ok('ParameterDescriptorService', 'ConvertValueToText', { value_descriptor_id: String(descriptorId), value }, opt)).text ?? ''; }
    /** The database rows of sounds, by their uuids (Uint8Array of 16 bytes each): numbers, 0 where the unit has none. */
    async rowIds(uuids, opt) {
      const r = await this.ok('SoundLibraryService', 'GetRowIdsForUuids', { uuid: uuids.map(bytesToB64) }, opt);
      return (r.row_id || []).map(Number);
    }
    /** The stored data of one sound: the "Korg" container the unit keeps (what the librarian receives). */
    async exportRow(rowId, opt) {
      const r = await this.ok('SoundLibraryService', 'ExportToBuffer', { row_id: [String(rowId)], exclude_rating: false }, opt);
      return b64ToBytes(r.buffer?.[0]);
    }
    /** The database records (name, categories, author ...) of rows, without their data. */
    async records(rows, opt) {
      const r = await this.ok('SoundLibraryService', 'ReadMultipleRecords', { row_id: rowRanges(rows).map(String) }, opt);
      return r.record || [];
    }
  }

  return {
    /** {bridge: true | false, devices, korg}. Never throws; the answer is kept (fresh: ask again). */
    async status({ fresh = false } = {}) {
      if (known && !fresh) return known;
      try {
        const { data } = await ask('/link/status', { timeout: 3000 });
        known = { bridge: data.ok && data.bridge === 1 && (data.devices || []).includes('korg'), devices: data.devices || [], korg: data.korg || null };
      } catch { known = { bridge: false, devices: [], korg: null }; }
      return known;
    },
    /**
     * The instruments on the USB links: {adapters, units, rejected, why}. Each unit: {name, address, adapter,
     * identity, profile, device, checked, reads}. why: 'no-adapter' (no USB network adapter), 'no-unit'.
     * address: ask one typed address instead of discovering (169.254.x.y only).
     */
    async find({ address, signal } = {}) {
      const { data } = await ask(`/link/korg/find${address ? `?address=${encodeURIComponent(address)}` : ''}`, { timeout: 30000, signal });
      if (!data.ok) throw errorOf(data, 'find');
      return data;
    },
    /**
     * Connect to the unit at an address (from find). The unit must pass IdentifyServer. writes: a writes session (the
     * librarian's connect: the unit lists this app as a client until the session closes; one per unit). live: a live
     * session (the bridge reads the edit buffer first and keeps it; one per unit: a newer one takes over, and the older
     * one's events get {bridge: 'live-ended'}).
     */
    async open(address, { adapter, signal, writes = false, live = false } = {}) {
      const { data } = await ask('/link/korg/open', { body: { address, ...(adapter ? { adapter } : {}), ...(writes ? { writes: true } : {}), ...(live ? { live: true } : {}) }, timeout: live ? 30000 : 20000, signal });
      if (!data.ok) throw errorOf(data, 'open');
      return new KorgSession(data);
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------
// live editing: a page's requests on a live session, one at a time (row 68e; any product with a live profile)
// ---------------------------------------------------------------------------------------------------------------
const LIVE_MOST = 512;            // values in one set request (the bridge's MOST_VALUES)

/**
 * A live session's requests in order, one at a time. set(values) joins the values not sent yet (the latest per
 * path; an older value of the same path resolves superseded: true) and sends them as one request once the request
 * before has its answer; edit / read / restore / backup wait for the sets queued before them, and later sets wait for
 * them. Each returns a Promise: set -> the results in the order of its values (as liveOp 'set'), the others -> the
 * bridge's answer with its buffers as bytes. idle() -> a Promise of the moment nothing waits.
 *   const lv = liveEdits(session);
 *   const [r] = await lv.set([{ path: '|Current Performance|Object|Name', value: { string_value: 'Pad' } }]);
 */
export function liveEdits(session) {
  let tail = Promise.resolve();
  let open = null;               // the set request not started yet: Map(path lower case -> {item, waiters})
  const asBytes = (r) => {
    const out = { ...r };
    for (const k of ['buffer']) if (typeof out[k] === 'string') out[k] = b64ToBytes(out[k]);
    return out;
  };
  function set(values) {
    if (!Array.isArray(values) || !values.length) return Promise.resolve([]);
    if (!open) {
      const batch = open = new Map();
      tail = tail.then(async () => {
        if (open === batch) open = null;
        const list = [...batch.values()];
        for (let i = 0; i < list.length; i += LIVE_MOST) {
          const part = list.slice(i, i + LIVE_MOST);
          try {
            const r = await session.liveOp('set', { values: part.map((x) => x.item) });
            part.forEach((x, k) => { for (const w of x.waiters) w.resolve(r.results?.[k] ?? { path: x.item.path, taken: false, problem: 'no answer' }); });
          } catch (e) {
            for (const x of list.slice(i)) for (const w of x.waiters) w.reject(e);
            return;
          }
        }
      });
    }
    const batch = open;
    return Promise.all(values.map((item) => new Promise((resolve, reject) => {
      const key = String(item?.path ?? '').toLowerCase();
      let x = batch.get(key);
      if (x) for (const w of x.waiters) w.superseded = true;
      else { x = { item, waiters: [] }; batch.set(key, x); }
      x.item = item;
      const w = { superseded: false, resolve: (r) => resolve(w.superseded ? { ...r, superseded: true } : r), reject };
      x.waiters.push(w);
    })));
  }
  function op(name, args) {
    open = null;
    const p = tail.then(() => session.liveOp(name, args)).then(asBytes);
    tail = p.catch(() => {});
    return p;
  }
  return {
    set,
    edit: (bytes) => op('edit', { buffer: bytesToB64(bytes) }),
    read: () => op('read'),
    restore: () => op('restore'),
    backup: () => op('backup'),
    idle: () => tail.then(() => (open ? tail : undefined)).then(() => {}),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// modwave, wavestate, multi/poly: the library and settings reads they answer alike (the bridge's `roots`, `sounds`)
// ---------------------------------------------------------------------------------------------------------------
const MOST_LIST_ROWS = 65536;    // a library's rows of one type (a modwave with every expansion: about 3,000)
const RECORDS_A_CALL = 512;      // rows of ReadMultipleRecords in one call (the bridge allows 4,096)

/** Row ids from [first, end) pairs (GetIdsMatchingDataTypes' row_id_sparse_set). */
export function rowsOfRanges(pairs, most = MOST_LIST_ROWS) {
  const out = [];
  for (let i = 0; i + 1 < pairs.length; i += 2) {
    for (let r = Number(pairs[i]); r < Number(pairs[i + 1]); r++) {
      if (out.length >= most) throw new LinkError('bad-reply', `The unit named more than ${most} sounds of one type.`);
      out.push(r);
    }
  }
  return out;
}

/**
 * The reads of the products whose bridge profile names their roots and sound types (the modwave, wavestate and
 * multi/poly): the library by sound type, one stored sound, the sound in use, and the settings blocks.
 * A sound type is the unit's name for it ('Program', 'WaveTable', 'Set List' ...) or its data type number.
 */
export function productReads(session) {
  if (!session.roots || !session.sounds?.length) throw new LinkError('wrong-product', 'The link has no library reads for this unit.');
  const typeOf = (t) => {
    const s = session.sounds.find((x) => x.type === t || x.label === t);
    if (!s) throw new LinkError('bad-request', `This unit keeps no sounds of type ${t}.`);
    return s;
  };
  const api = {
    /** The sound types the library keeps: [{type, payload, label}] (payload: the stored container's first block). */
    types: () => session.sounds.map((x) => ({ ...x })),
    /** The database rows of one sound type, in the unit's order. */
    async rows(type, opt = {}) {
      const r = await session.ok('SoundLibraryService', 'GetIdsMatchingDataTypes', { data_type: [typeOf(type).type] }, opt);
      return rowsOfRanges(r.row_id_sparse_set || []);
    },
    /**
     * The sounds of one type without their data: [{rowId, uuid, name, category, subCategory, author, collection,
     * index, writeProtected}] (uuid: Uint8Array). onProgress(done, total).
     */
    async list(type, { signal, onProgress } = {}) {
      const rows = await api.rows(type, { signal });
      const out = [];
      for (let i = 0; i < rows.length; i += RECORDS_A_CALL) {
        if (signal?.aborted) throw new LinkError('aborted', 'Stopped.');
        for (const rec of await session.records(rows.slice(i, i + RECORDS_A_CALL), { signal })) {
          const info = rec.info || {};
          out.push({ rowId: Number(rec.id), uuid: b64ToBytes(info.uuid), name: info.name ?? '', category: info.instrument_main_category?.[0] ?? '',
            subCategory: info.instrument_sub_category?.[0] ?? '', author: info.author ?? '', collection: info.collection_name ?? '',
            index: info.index_in_collection ?? 0, writeProtected: !!info.write_protected });
        }
        onProgress?.(Math.min(i + RECORDS_A_CALL, rows.length), rows.length);
      }
      const order = new Map(rows.map((r, i) => [r, i]));
      return out.sort((a, b) => (order.get(a.rowId) ?? 0) - (order.get(b.rowId) ?? 0));
    },
    /** One stored sound: {rowId, data}; data is the unit's "Korg" container (containerBlocks). */
    async read(rowId, opt = {}) {
      if (!Number.isSafeInteger(Number(rowId)) || Number(rowId) < 1) throw new LinkError('bad-request', 'A row of the library is needed.');
      return { rowId: Number(rowId), data: await session.exportRow(rowId, opt) };
    },
    /** The category names the unit offers for a sound type (2.2 firmwares; an older one answers with an rpcz error). */
    async categories(type, opt) { return (await session.ok('SoundLibraryService', 'GetCategoryNames', { data_type: [typeOf(type).type] }, opt)).category_name || []; },
    /** The collection names (banks, expansions) of a sound type. */
    async collections(type, opt) { return (await session.ok('SoundLibraryService', 'GetCollectionNames', { data_type: [typeOf(type).type] }, opt)).collection_name || []; },
    /** The performance in use: {rowId, name}. */
    async current(opt = {}) {
      const d = await session.digest(session.roots.select, opt);
      return { rowId: Number(d.value?.int_64_value ?? d.value?.int_value ?? 0), name: d.value_as_text ?? '' };
    },
    /** The edit buffer as one block (the bare Performance message) and the row it was loaded from. */
    async readEditBuffer(opt = {}) {
      const d = await session.digest(session.roots.object, opt);
      return { perf: await session.writeToBuffer(session.roots.object, opt), rowId: Number(d.database_row_id ?? 0), info: d.object_info || null, name: d.object_info?.name ?? '' };
    },
    /** The two settings blocks: the platform's SystemPreferences and the product's own (set list in use, panel, CC). */
    async readGlobal(opt) {
      return { systemPreferences: await session.writeToBuffer(session.roots.system, opt), product: await session.writeToBuffer(session.roots.product, opt) };
    },
  };
  return api;
}

// ---------------------------------------------------------------------------------------------------------------
// opsix: the reads of its editor (profile 'opsix')
// ---------------------------------------------------------------------------------------------------------------
export const OPSIX_PROGRAMS = 500;
/** The uuid of program slot 1..500: "Korg", 0 0 0 0, 0 5, 0 0, slot - 1 as 32 bits little-endian. */
export function opsixSlotUuid(slot) {
  const u = Uint8Array.from([0x4b, 0x6f, 0x72, 0x67, 0, 0, 0, 0, 0, 5, 0, 0, 0, 0, 0, 0]);
  new DataView(u.buffer).setUint32(12, slot - 1, true);
  return u;
}
/** The slot (1..500) of a program uuid, or 0. */
export function opsixUuidSlot(u) {
  if (!u || u.length !== 16 || [0x4b, 0x6f, 0x72, 0x67, 0, 0, 0, 0, 0, 5, 0, 0].some((x, i) => u[i] !== x)) return 0;
  const n = new DataView(u.buffer, u.byteOffset, 16).getUint32(12, true);
  return n < OPSIX_PROGRAMS ? n + 1 : 0;
}

/**
 * The opsix's reads on a session: the program list, stored programs, the edit buffer, favourites and settings.
 * Everything is read the way Korg's Sound Librarian reads it (section 8.5), or with the platform's plain reads.
 */
export function opsixReads(session) {
  if (session.profile !== 'opsix') throw new LinkError('wrong-product', 'This unit is not an opsix.');
  let rows = null;
  const api = {
    /** The database row of each program slot: rows[slot - 1]. Kept; fresh: ask the unit again. */
    async programRows({ fresh = false, signal } = {}) {
      if (!rows || fresh) {
        const r = await session.rowIds(Array.from({ length: OPSIX_PROGRAMS }, (_, i) => opsixSlotUuid(i + 1)), { signal });
        if (r.length !== OPSIX_PROGRAMS || r.some((x) => !x)) throw new LinkError('bad-reply', 'The unit did not name all 500 programs.');
        rows = r;
      }
      return rows;
    },
    /** All 500 programs without their data: [{slot, rowId, name, category, subCategory, author, writeProtected}] (two calls). */
    async programList(opt = {}) {
      const list = await api.programRows(opt);
      const bySlot = new Map();
      for (const rec of await session.records(list, { signal: opt.signal })) {
        const slot = opsixUuidSlot(b64ToBytes(rec.info?.uuid));
        if (slot) bySlot.set(slot, rec);
      }
      return list.map((rowId, i) => {
        const info = bySlot.get(i + 1)?.info || {};
        return { slot: i + 1, rowId, name: info.name ?? '', category: info.instrument_main_category?.[0] ?? '', subCategory: info.instrument_sub_category?.[0] ?? '',
          author: info.author ?? '', writeProtected: !!info.write_protected };
      });
    },
    /** One stored program: {slot, rowId, data}; data is the unit's "Korg" container {Performance, ObjectInfo}. */
    async readProgram(slot, opt = {}) {
      if (!Number.isInteger(slot) || slot < 1 || slot > OPSIX_PROGRAMS) throw new LinkError('bad-request', 'Programs are 1 to 500.');
      const rowId = (await api.programRows(opt))[slot - 1];
      return { slot, rowId, data: await session.exportRow(rowId, { signal: opt.signal }) };
    },
    /** Several stored programs, one call each (all 500: about 2 s). onProgress(done, total). */
    async readPrograms({ slots, onProgress, signal } = {}) {
      const want = slots || Array.from({ length: OPSIX_PROGRAMS }, (_, i) => i + 1);
      const out = [];
      for (const slot of want) {
        if (signal?.aborted) throw new LinkError('aborted', 'Stopped.');
        out.push(await api.readProgram(slot, { signal }));
        onProgress?.(out.length, want.length);
      }
      return out;
    },
    /** The program in use: {rowId, slot (0: not one of the 500), name}. */
    async current(opt = {}) {
      const d = await session.digest('|Current Performance|Select', opt);
      const rowId = Number(d.value?.int_64_value ?? d.value?.int_value ?? 0);
      return { rowId, slot: (await api.programRows(opt)).indexOf(rowId) + 1, name: d.value_as_text ?? '' };
    },
    /**
     * The edit buffer, with the edits made on the panel: {perf, info, infoBytes, rowId, slot, name}.
     * perf: the bare "Performance" message (the first payload of a program file). info: the object's ObjectInfo as
     * JSON. infoBytes: the stored ObjectInfo payload of the program the buffer was loaded from (null if none).
     */
    async readEditBuffer(opt = {}) {
      const d = await session.digest('|Current Performance|Object', opt);
      const perf = await session.writeToBuffer('|Current Performance|Object', opt);
      const rowId = Number(d.database_row_id ?? 0);
      let infoBytes = null;
      if (rowId) {
        try { infoBytes = containerBlocks(await session.exportRow(rowId, opt))?.[2] ?? null; } catch { /* the row is gone */ }
      }
      return { perf, info: d.object_info || null, infoBytes, rowId, slot: rowId ? (await api.programRows(opt)).indexOf(rowId) + 1 : 0, name: d.object_info?.name ?? '' };
    },
    /** The 64 favourites as the unit stores them (1,280 bytes: 64 program uuids), the block of an .op6favs file. */
    readFavourites: (opt) => session.writeToBuffer('|Operator6|Set List', opt),
    /** The two global settings blocks (the librarian's "Receive Global Settings"). */
    async readGlobal(opt) {
      return { systemPreferences: await session.writeToBuffer('|System Preferences', opt), operator6: await session.writeToBuffer('|Operator6', opt) };
    },
  };
  return api;
}

/**
 * The opsix's writes, on a writes session (open(address, {writes: true})). backup() first: every program, the
 * favourites and both settings blocks (the librarian's "Receive All Data"); the bridge takes no write before this
 * session has read them all. Then the librarian's sending steps; the bridge reads each back and compares it.
 *   program(data, slot)   a stored program (a "Korg" container whose uuid names its slot) -> {slot, row, name, bytes, current, unchanged}
 *   reload()              the program in use loaded again from its stored record (after its slot was written)
 *   select(slot)          the program in use -> {slot, row}
 *   favourites(bytes)     the 64 favourites (the 1,280-byte block) -> {slots, letGo, saved}
 *   global({systemPreferences, operator6})   the settings fields of the two blocks; USB Gadget Mode is kept -> {blocks, gadget, saved}
 *                         (saved: the bridge had the opsix write its settings files at once, WriteGlobalSettings)
 *   edit(perf)            the edit buffer replaced by a Performance block -> {bytes, equal, buffer (what the unit holds now)}
 */
export function opsixWrites(session) {
  if (session.profile !== 'opsix') throw new LinkError('wrong-product', 'This unit is not an opsix.');
  if (!session.writing) throw new LinkError('refused', 'This link session was not opened for writes.', { reason: 'not-writes' });
  const reads = opsixReads(session);
  const step = (name, args, opt) => session.write(name, args, opt);
  return {
    reads,
    /** {programs: [{slot, rowId, data}], favourites, global: {systemPreferences, operator6}}. onProgress(done, total). */
    async backup({ onProgress, signal } = {}) {
      const total = OPSIX_PROGRAMS + 3;
      const programs = await reads.readPrograms({ onProgress: (n) => onProgress?.(n, total), signal });
      const favourites = await reads.readFavourites({ signal });
      onProgress?.(OPSIX_PROGRAMS + 1, total);
      const global = await reads.readGlobal({ signal });
      onProgress?.(total, total);
      return { programs, favourites, global };
    },
    state: (opt) => session.writeState(opt),
    program: (data, slot, opt) => step('program', { data: bytesToB64(data), ...(slot ? { slot } : {}) }, opt),
    reload: (opt) => step('reload', {}, opt),
    select: (slot, opt) => step('select', { slot }, opt),
    favourites: (bytes, opt) => step('favourites', { buffer: bytesToB64(bytes) }, opt),
    global: ({ systemPreferences, operator6 }, opt) => step('global', { blocks: {
      ...(systemPreferences ? { '|System Preferences': bytesToB64(systemPreferences) } : {}),
      ...(operator6 ? { '|Operator6': bytesToB64(operator6) } : {}),
    } }, opt),
    async edit(perf, opt) {
      const r = await step('edit', { buffer: bytesToB64(perf) }, opt);
      return { ...r, buffer: b64ToBytes(r.buffer) };
    },
  };
}
