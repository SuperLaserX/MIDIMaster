// Korg USB link: the client library (Node only). Korg's instruments built on its shared platform (opsix, wavestate,
// modwave, multi/poly) carry a USB network function next to USB MIDI and serve the same API on it: rpcz (protobuf
// RPC over ZeroMQ / ZMTP 3) on TCP port 50000, notifications on 50001, announced by mDNS as "_korg-synth._tcp".
//
// Here: ZMTP 3 (NULL mechanism, DEALER / SUB), the rpcz framing, a descriptor-driven protobuf codec and the
// discovery on the USB network adapters. No native modules, and no message tables: the caller passes the tables of
// the product it talks to ({SERVICES, MESSAGES, ENUMS}; see korg-profiles.mjs) and the list of calls it may send.
//
// Used by the bridge (server/link/korg.mjs) and by the command line tool (tools/korg/opsix_link.mjs).
// Reference: docs/devices/korg-opsix-link.md.
import net from 'node:net';
import dgram from 'node:dgram';
import os from 'node:os';
import dns from 'node:dns';

export const DEFAULT_PORT = 50000;
export const MDNS_SERVICE = '_korg-synth._tcp.local';

// ---------------------------------------------------------------------------------------------------------------
// protobuf (proto2 wire format), driven by a product's MESSAGES / ENUMS tables
// ---------------------------------------------------------------------------------------------------------------
const WIRE = { f64: 1, fx64: 1, sfx64: 1, f32: 5, fx32: 5, sfx32: 5, str: 2, bytes: 2, msg: 2 }; // others: varint (0)
const small = v => (v >= BigInt(Number.MIN_SAFE_INTEGER) && v <= BigInt(Number.MAX_SAFE_INTEGER)) ? Number(v) : v;

function readVarint(buf, pos) {
  let v = 0n, shift = 0n;
  for (;;) {
    if (pos >= buf.length) throw new Error('protobuf: truncated varint');
    const b = buf[pos++];
    v |= BigInt(b & 0x7f) << shift;
    if (!(b & 0x80)) break;
    shift += 7n;
    if (shift > 63n) throw new Error('protobuf: varint too long');
  }
  return [v, pos];
}
function scalarFromFixed(type, buf, pos) {
  switch (type) {
    case 'f64': return buf.readDoubleLE(pos);
    case 'fx64': return small(buf.readBigUInt64LE(pos));
    case 'sfx64': return small(buf.readBigInt64LE(pos));
    case 'f32': return buf.readFloatLE(pos);
    case 'fx32': return buf.readUInt32LE(pos);
    case 'sfx32': return buf.readInt32LE(pos);
    default: throw new Error('protobuf: ' + type + ' is not a fixed type');
  }
}
function varintBytes(v) {
  v = BigInt.asUintN(64, BigInt(v));
  const a = [];
  do { let b = Number(v & 0x7fn); v >>= 7n; if (v) b |= 0x80; a.push(b); } while (v);
  return Buffer.from(a);
}

const CODECS = new WeakMap();
/**
 * The codec of one set of tables: {decode(name, bytes), encode(name, object)}. `schema` is {MESSAGES, ENUMS}:
 * MESSAGES: name -> [[field number, name, type, message / enum name, flags (1 repeated, 2 packed), oneof]],
 * ENUMS: name -> {number: value name}.
 */
export function createCodec(schema) {
  const made = CODECS.get(schema);
  if (made) return made;
  const { MESSAGES, ENUMS = {} } = schema;
  const FIELDS = new Map(); // message name -> {byNumber: Map, list}
  function fieldsOf(name) {
    let f = FIELDS.get(name);
    if (!f) {
      const rows = MESSAGES[name];
      if (!rows) throw new Error('unknown message ' + name);
      const list = rows.map(r => ({ num: r[0], name: r[1], type: r[2], ref: r[3] || '', repeated: !!((r[4] || 0) & 1),
        packed: !!((r[4] || 0) & 2), oneof: r[5] || '' }));
      f = { list, byNumber: new Map(list.map(x => [x.num, x])) };
      FIELDS.set(name, f);
    }
    return f;
  }
  function scalarFromVarint(type, v, ref) {
    switch (type) {
      case 'bool': return v !== 0n;
      case 'i32': return Number(BigInt.asIntN(32, v));
      case 'u32': return Number(BigInt.asUintN(32, v));
      case 'i64': return small(BigInt.asIntN(64, v));
      case 'u64': return small(v);
      case 's32': return Number(BigInt.asIntN(32, (v >> 1n) ^ -(v & 1n)));
      case 's64': return small((v >> 1n) ^ -(v & 1n));
      case 'enum': { const n = Number(BigInt.asIntN(32, v)); const e = ENUMS[ref]; return (e && e[n] !== undefined) ? e[n] : n; }
      default: throw new Error('protobuf: ' + type + ' is not a varint type');
    }
  }
  /** Decode a message. Unknown fields are kept in `_unknown` ([number, wire type, value]). */
  function decode(name, buf) {
    const { byNumber } = fieldsOf(name);
    const out = {};
    let pos = 0;
    const put = (f, v) => { if (f.repeated) (out[f.name] ||= []).push(v); else out[f.name] = v; };
    while (pos < buf.length) {
      let tag; [tag, pos] = readVarint(buf, pos);
      const num = Number(tag >> 3n), wt = Number(tag & 7n);
      const f = byNumber.get(num);
      let raw;
      if (wt === 0) { [raw, pos] = readVarint(buf, pos); }
      else if (wt === 1) { raw = buf.subarray(pos, pos + 8); pos += 8; }
      else if (wt === 5) { raw = buf.subarray(pos, pos + 4); pos += 4; }
      else if (wt === 2) { let n; [n, pos] = readVarint(buf, pos); raw = buf.subarray(pos, pos + Number(n)); pos += Number(n); }
      else throw new Error('protobuf: wire type ' + wt + ' in ' + name);
      if (pos > buf.length) throw new Error('protobuf: truncated ' + name);
      if (!f) { (out._unknown ||= []).push([num, wt, wt === 0 ? small(raw) : Buffer.from(raw)]); continue; }
      const expect = WIRE[f.type] || 0;
      if (wt === 2 && expect !== 2) { // packed scalars
        let p = 0;
        while (p < raw.length) {
          if (expect === 0) { let v; [v, p] = readVarint(raw, p); put(f, scalarFromVarint(f.type, v, f.ref)); }
          else { put(f, scalarFromFixed(f.type, raw, p)); p += expect === 1 ? 8 : 4; }
        }
      } else if (wt !== expect) { (out._unknown ||= []).push([num, wt, wt === 0 ? small(raw) : Buffer.from(raw)]); }
      else if (wt === 0) put(f, scalarFromVarint(f.type, raw, f.ref));
      else if (wt === 1 || wt === 5) put(f, scalarFromFixed(f.type, raw, 0));
      else if (f.type === 'str') put(f, raw.toString('utf8'));
      else if (f.type === 'bytes') put(f, Buffer.from(raw));
      else put(f, decode(f.ref, raw));
    }
    return out;
  }
  function scalarBytes(f, v) {
    switch (f.type) {
      case 'bool': return varintBytes(v ? 1 : 0);
      case 'i32': case 'i64': case 'u32': case 'u64': return varintBytes(v);
      case 's32': case 's64': { const b = BigInt(v); return varintBytes(b < 0n ? ((-b) << 1n) - 1n : b << 1n); }
      case 'enum': {
        if (typeof v === 'string') {
          const e = ENUMS[f.ref] || {}; const k = Object.keys(e).find(n => e[n] === v);
          if (k === undefined) throw new Error('unknown ' + f.ref + ' value ' + v);
          v = Number(k);
        }
        return varintBytes(v);
      }
      case 'f64': { const b = Buffer.alloc(8); b.writeDoubleLE(v); return b; }
      case 'fx64': { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(v)); return b; }
      case 'sfx64': { const b = Buffer.alloc(8); b.writeBigInt64LE(BigInt(v)); return b; }
      case 'f32': { const b = Buffer.alloc(4); b.writeFloatLE(v); return b; }
      case 'fx32': { const b = Buffer.alloc(4); b.writeUInt32LE(v >>> 0); return b; }
      case 'sfx32': { const b = Buffer.alloc(4); b.writeInt32LE(v | 0); return b; }
      default: throw new Error('protobuf: scalar type ' + f.type);
    }
  }
  /** Encode a plain object as the named message (fields in number order, as the C++ runtime writes them). */
  function encode(name, obj) {
    const parts = [];
    for (const f of fieldsOf(name).list) {
      const val = obj?.[f.name];
      if (val === undefined || val === null) continue;
      const wt = WIRE[f.type] || 0;
      const tag = varintBytes((f.num << 3) | wt);
      const one = v => {
        if (wt !== 2) { parts.push(tag, scalarBytes(f, v)); return; }
        const body = f.type === 'msg' ? encode(f.ref, v) : f.type === 'str' ? Buffer.from(String(v), 'utf8')
          : Buffer.isBuffer(v) ? v : Buffer.from(v, 'hex');
        parts.push(tag, varintBytes(body.length), body);
      };
      if (!f.repeated) one(val);
      else if (f.packed && wt !== 2) {
        const body = Buffer.concat(val.map(v => scalarBytes(f, v)));
        parts.push(varintBytes((f.num << 3) | 2), varintBytes(body.length), body);
      } else for (const v of val) one(v);
    }
    return Buffer.concat(parts);
  }
  const codec = { schema, fieldsOf, decode, encode };
  CODECS.set(schema, codec);
  return codec;
}
/** JSON text of a decoded message: bytes as hex, 64-bit numbers beyond 2^53 as strings. */
export function toJson(v, indent = 1) {
  return JSON.stringify(v, (k, x) => typeof x === 'bigint' ? x.toString()
    : (x && x.type === 'Buffer' && Array.isArray(x.data)) ? { hex: Buffer.from(x.data).toString('hex'), bytes: x.data.length } : x, indent);
}

// ---------------------------------------------------------------------------------------------------------------
// ZMTP 3 (https://rfc.zeromq.org/spec/23/): greeting, NULL handshake, frames
// ---------------------------------------------------------------------------------------------------------------
export class ZmtpSocket {
  /**
   * socketType: 'DEALER' (rpcz requests) or 'SUB' (the notifications). localAddress: the computer's own address on
   * the adapter to leave from (the USB network adapter). dial: replaces net.connect (tests reach a fake unit with it).
   */
  constructor(host, port, socketType = 'DEALER', { timeout = 5000, localAddress, dial } = {}) {
    Object.assign(this, { host, port, socketType, timeout, localAddress, dial, buf: Buffer.alloc(0), state: 'greeting', frames: [],
      onMessage: null, onClose: null, peer: null, closed: false });
  }
  connect() {
    return new Promise((resolve, reject) => {
      const fail = e => { this.closed = true; this.sock?.destroy(); reject(e instanceof Error ? e : new Error(String(e))); };
      const timer = setTimeout(() => fail(new Error(`no ZMTP answer from ${this.host}:${this.port} in ${this.timeout} ms`)), this.timeout);
      this._ready = () => { clearTimeout(timer); resolve(this); };
      this._fail = e => { clearTimeout(timer); fail(e); };
      const where = { host: this.host, port: this.port, ...(this.localAddress ? { localAddress: this.localAddress } : {}) };
      const sock = this.sock = this.dial ? this.dial(where) : net.connect(where);
      sock.setNoDelay(true);
      sock.on('connect', () => {
        const g = Buffer.alloc(64);              // signature FF 00*8 7F, version 3.0, mechanism "NULL", as-server 0
        g[0] = 0xff; g[9] = 0x7f; g[10] = 3; g[11] = 0; g.write('NULL', 12, 'ascii');
        sock.write(g);
      });
      sock.on('data', d => { try { this._data(d); } catch (e) { this._fail(e); this.close(); } });
      sock.on('error', e => { if (this.state !== 'open') this._fail(e); this.closed = true; this.onClose?.(e); });
      sock.on('close', () => { if (this.state !== 'open') this._fail(new Error('connection closed during the ZMTP handshake')); this.closed = true; this.onClose?.(null); });
    });
  }
  _data(d) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, d]) : d;
    if (this.state === 'greeting') {
      if (this.buf.length < 64) return;
      const g = this.buf.subarray(0, 64); this.buf = this.buf.subarray(64);
      if (g[0] !== 0xff || g[9] !== 0x7f) throw new Error('not a ZMTP peer (bad signature)');
      const mech = g.subarray(12, 32).toString('ascii').replace(/\0+$/, '');
      this.peer = { major: g[10], minor: g[11], mechanism: mech, asServer: g[32] };
      if (g[10] < 3) throw new Error('ZMTP ' + g[10] + ' peer: version 3 is needed');
      if (mech !== 'NULL') throw new Error('the peer wants the ' + mech + ' security mechanism (not supported here)');
      const props = [['Socket-Type', this.socketType]];
      if (this.socketType === 'DEALER') props.push(['Identity', '']);
      this._command('READY', Buffer.concat(props.map(([k, v]) => {
        const len = Buffer.alloc(4); len.writeUInt32BE(Buffer.byteLength(v));
        return Buffer.concat([Buffer.from([k.length]), Buffer.from(k, 'ascii'), len, Buffer.from(v, 'ascii')]);
      })));
      this.state = 'handshake';
    }
    for (;;) {
      if (this.buf.length < 2) return;
      const flags = this.buf[0];
      let size, head;
      if (flags & 2) { if (this.buf.length < 9) return; size = Number(this.buf.readBigUInt64BE(1)); head = 9; }
      else { size = this.buf[1]; head = 2; }
      if (this.buf.length < head + size) return;
      const body = this.buf.subarray(head, head + size);
      this.buf = this.buf.subarray(head + size);
      if (flags & 4) this._gotCommand(body);
      else {
        this.frames.push(Buffer.from(body));
        if (!(flags & 1)) { const m = this.frames; this.frames = []; this.onMessage?.(m); }
      }
    }
  }
  _gotCommand(body) {
    const n = body[0], name = body.subarray(1, 1 + n).toString('ascii'), rest = body.subarray(1 + n);
    if (name === 'READY') {
      const props = {};
      for (let p = 0; p < rest.length;) {
        const kl = rest[p]; const k = rest.subarray(p + 1, p + 1 + kl).toString('ascii'); p += 1 + kl;
        const vl = rest.readUInt32BE(p); props[k] = rest.subarray(p + 4, p + 4 + vl).toString('latin1'); p += 4 + vl;
      }
      this.peer.properties = props;
      this.state = 'open';
      this._ready();
    } else if (name === 'ERROR') {
      throw new Error('ZMTP ERROR from the peer: ' + rest.subarray(1).toString('ascii'));
    } else if (name === 'PING') {                 // ZMTP 3.1 heartbeat: answer with the context bytes
      this._command('PONG', rest.subarray(2));
    }
  }
  _command(name, data) {
    const body = Buffer.concat([Buffer.from([name.length]), Buffer.from(name, 'ascii'), data]);
    this._frame(4, body);
  }
  _frame(flags, body) {
    const head = body.length > 255 ? Buffer.alloc(9) : Buffer.alloc(2);
    if (body.length > 255) { head[0] = flags | 2; head.writeBigUInt64BE(BigInt(body.length), 1); }
    else { head[0] = flags; head[1] = body.length; }
    this.sock.write(Buffer.concat([head, body]));
  }
  /** Send one multi-frame message. */
  send(frames) { frames.forEach((f, i) => this._frame(i < frames.length - 1 ? 1 : 0, f)); }
  /** SUB only: subscribe to a prefix (empty = everything). ZMTP 3.0 form: a message 01 + prefix. */
  subscribe(prefix = Buffer.alloc(0)) { this._frame(0, Buffer.concat([Buffer.from([1]), prefix])); }
  close() { this.closed = true; this.sock?.end(); this.sock?.destroy(); }
}

// ---------------------------------------------------------------------------------------------------------------
// rpcz over a DEALER socket: frames ["", event id (8 bytes, little-endian counter), rpc_request_header, request]
// answered by ["", event id, rpc_response_header, response]
// ---------------------------------------------------------------------------------------------------------------
export class RpcError extends Error {
  constructor(message, info) { super(message); Object.assign(this, info); }
}
export class KorgLink {
  /**
   * schema: the product's tables {SERVICES, MESSAGES, ENUMS} (they hold the rpcz headers too). readOnly: the calls
   * that may be sent, {Service: [methods]}; everything else is refused before a byte goes out.
   * keepLog: false for a connection that stays open (the bridge): `log` would grow with every call.
   */
  constructor(host, { schema, readOnly = {}, writable = {}, port = DEFAULT_PORT, timeout = 5000, allowWrites = false, localAddress, dial, keepLog = true } = {}) {
    Object.assign(this, { host, port, timeout, allowWrites, localAddress, dial, keepLog, nextId: 1n, pending: new Map(), log: [] });
    this.use(schema, readOnly, writable);
  }
  /**
   * Set the tables and the read-only list (again, once IdentifyServer told which product answers). writable: the
   * calls that may go out when a call is marked {write: true} (the bridge's write steps); others never.
   */
  use(schema, readOnly = {}, writable = {}) {
    if (!schema?.SERVICES || !schema.MESSAGES?.['rpcz.rpc_request_header']) throw new Error('KorgLink needs the message tables of the product');
    Object.assign(this, { schema, readOnly, writable, codec: createCodec(schema) });
    return this;
  }
  isReadOnly(service, method) { return (this.readOnly[service] || []).includes(method); }
  isWritable(service, method) { return (this.writable[service] || []).includes(method); }
  async connect() {
    this.zmq = new ZmtpSocket(this.host, this.port, 'DEALER', { timeout: this.timeout, localAddress: this.localAddress, dial: this.dial });
    this.zmq.onMessage = m => this._reply(m);
    this.zmq.onClose = () => {
      for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(new RpcError('the connection to the unit closed', { code: 'closed' })); }
      this.pending.clear();
    };
    await this.zmq.connect();
    return this;
  }
  _reply(frames) {
    if (frames.length < 3 || frames[0].length !== 0 || frames[1].length !== 8) return;
    const id = frames[1].readBigUInt64LE(0);
    const p = this.pending.get(id);
    if (!p) return;                                // a late answer to a call that timed out
    this.pending.delete(id);
    clearTimeout(p.timer);
    try {
      const head = p.codec.decode('rpcz.rpc_response_header', frames[2]);
      if (head.status && head.status !== 'OK') {
        const app = p.codec.schema.ENUMS?.['rpcz.rpc_response_header.application_error_code']?.[head.application_error];
        p.reject(new RpcError(`${p.what}: rpcz ${head.status}${app ? ' ' + app : head.application_error ? ' ' + head.application_error : ''}${head.error ? ' (' + head.error + ')' : ''}`,
          { code: 'rpcz', status: head.status, applicationError: head.application_error, applicationErrorName: app, text: head.error }));
        return;
      }
      p.resolve(p.codec.decode(p.responseType, frames[3] || Buffer.alloc(0)));
    } catch (e) { p.reject(e); }
  }
  /**
   * One call. `request` is a plain object for the method's request message. Throws RpcError.
   * write: true lets a call of the `writable` list through (the bridge's write steps mark theirs).
   */
  call(service, method, request = {}, { timeout = this.timeout, write = false } = {}) {
    const svc = this.schema.SERVICES[service];
    const m = svc?.methods.find(x => x[0] === method);
    if (!m) return Promise.reject(new RpcError(`no method ${service}.${method}`, { code: 'unknown' }));
    if (!this.isReadOnly(service, method) && !this.allowWrites && !(write && this.isWritable(service, method))) {
      return Promise.reject(new RpcError(`${service}.${method} is not in the read-only list: not sent`, { code: 'refused' }));
    }
    const id = this.nextId++;
    const idBytes = Buffer.alloc(8); idBytes.writeBigUInt64LE(id);
    const codec = this.codec;
    const head = codec.encode('rpcz.rpc_request_header', { service, method });
    const body = codec.encode(m[1], request);
    const what = `${service}.${method}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new RpcError(`${what}: no answer in ${timeout} ms`, { code: 'timeout' })); }, timeout);
      this.pending.set(id, { resolve, reject, timer, responseType: m[2], what, codec });
      this.zmq.send([Buffer.alloc(0), idBytes, head, body]);
    }).then(r => { if (this.keepLog) this.log.push({ service, method, request, response: r }); return r; });
  }
  /** call() that also checks the response's QueryResult. */
  async ok(service, method, request, opt) {
    const r = await this.call(service, method, request, opt);
    if (r.result !== undefined && r.result !== 'RESULT_OK') throw new RpcError(`${service}.${method}: ${r.result}`, { code: 'result', result: r.result, response: r });
    return r;
  }
  close() { this.zmq?.close(); }

  // ---- read-only helpers -------------------------------------------------------------------------------------
  identify() { return this.call('ClientService', 'IdentifyServer', {}); }
  async ping() { const t = process.hrtime.bigint(); await this.call('ClientService', 'Ping', {}); return Number(process.hrtime.bigint() - t) / 1e6; }
  fileList(folder_path = '', recurse_directories = false) { return this.ok('FileSystemService', 'GetFileList', { folder_path, recurse_directories }); }
  /** Read a whole file in chunks (the size comes from GetFileSize). */
  async readFile(file_path, { chunk = 65536, onProgress } = {}) {
    const size = (await this.ok('FileSystemService', 'GetFileSize', { file_path })).used_bytes || 0;
    const parts = [];
    for (let off = 0; off < size;) {
      const r = await this.ok('FileSystemService', 'ReadFile', { file_path, file_offset_bytes: off, read_bytes: Math.min(chunk, size - off) }, { timeout: Math.max(this.timeout, 15000) });
      const b = r.buffer || Buffer.alloc(0);
      if (!b.length) throw new RpcError(`ReadFile ${file_path}: empty chunk at ${off} of ${size}`, { code: 'short' });
      parts.push(b); off += b.length; onProgress?.(off, size);
    }
    return Buffer.concat(parts);
  }
  objectPath(p) { return (typeof p === 'number' || typeof p === 'bigint' || /^-?\d+$/.test(p)) ? { id: BigInt(p) } : { path: p }; }
  digest(p) { return this.ok('ObjectService', 'GetDigest', { object_path: this.objectPath(p) }); }
  value(p) { return this.ok('ObjectService', 'GetValue', { object_path: this.objectPath(p) }); }
  async descriptor(p) {
    const r = await this.ok('ObjectService', 'GetParameterDescriptor', { object_path: this.objectPath(p) });
    if (r.value_descriptor_id === undefined) return null;
    const d = await this.ok('ParameterDescriptorService', 'GetDigest', { value_descriptor_id: r.value_descriptor_id });
    return { value_descriptor_id: r.value_descriptor_id, ...d };
  }
}

/** The unit's notifications (PUB socket on port + 1): calls onNote(ServerPublishMessage) for each. `schema`: the product's tables. */
export async function listen(host, { schema, port = DEFAULT_PORT + 1, timeout = 5000, onNote, localAddress, dial } = {}) {
  const { decode } = createCodec(schema);
  const z = new ZmtpSocket(host, port, 'SUB', { timeout, localAddress, dial });
  z.onMessage = frames => { try { onNote?.(decode('ServerPublishMessage', frames[0]), frames[0]); } catch (e) { onNote?.({ error: e.message }, frames[0]); } };
  await z.connect();
  z.subscribe();
  return z;
}

// ---------------------------------------------------------------------------------------------------------------
// discovery: mDNS on the link-local (USB) interfaces, then the OS resolver for the host names the profiles know
// ---------------------------------------------------------------------------------------------------------------
function dnsName(name) {
  return Buffer.concat([...name.split('.').filter(Boolean).map(l => Buffer.concat([Buffer.from([Buffer.byteLength(l)]), Buffer.from(l, 'utf8')])), Buffer.from([0])]);
}
function dnsQuery(name, type) {
  const h = Buffer.alloc(12); h.writeUInt16BE(1, 4);                     // one question
  const q = Buffer.alloc(4); q.writeUInt16BE(type, 0); q.writeUInt16BE(0x8001, 2);  // class IN, unicast answer wanted
  return Buffer.concat([h, dnsName(name), q]);
}
function readName(msg, pos, depth = 0) {
  const labels = []; let end = -1;
  for (;;) {
    const n = msg[pos];
    if (n === undefined) throw new Error('dns: truncated name');
    if (n === 0) { pos++; break; }
    if ((n & 0xc0) === 0xc0) {
      if (depth > 10) throw new Error('dns: pointer loop');
      if (end < 0) end = pos + 2;
      const [rest] = readName(msg, ((n & 0x3f) << 8) | msg[pos + 1], depth + 1);
      if (rest) labels.push(rest);
      return [labels.join('.'), end];
    }
    labels.push(msg.subarray(pos + 1, pos + 1 + n).toString('utf8')); pos += 1 + n;
  }
  return [labels.join('.'), end < 0 ? pos : end];
}
function parseDns(msg) {
  const counts = [msg.readUInt16BE(4), msg.readUInt16BE(6), msg.readUInt16BE(8), msg.readUInt16BE(10)];
  let pos = 12; const records = [];
  for (let i = 0; i < counts[0]; i++) { [, pos] = readName(msg, pos); pos += 4; }
  for (let i = 0; i < counts[1] + counts[2] + counts[3]; i++) {
    let name; [name, pos] = readName(msg, pos);
    const type = msg.readUInt16BE(pos), len = msg.readUInt16BE(pos + 8), d = pos + 10; pos = d + len;
    const r = { name, type };
    if (type === 12) [r.target] = readName(msg, d);
    else if (type === 33) { r.port = msg.readUInt16BE(d + 4); [r.target] = readName(msg, d + 6); }
    else if (type === 1) r.address = [...msg.subarray(d, d + 4)].join('.');
    else if (type === 28) r.address6 = msg.subarray(d, d + 16).toString('hex').match(/.{4}/g).join(':');
    else if (type === 16) r.txt = msg.subarray(d, d + len).toString('latin1');
    records.push(r);
  }
  return records;
}
/** The local IPv4 addresses of link-local (169.254/16) interfaces: where a USB network gadget shows up. */
export function linkLocalInterfaces() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal && a.address.startsWith('169.254.')) out.push({ name, address: a.address, mac: a.mac });
  }
  return out;
}
/** One-shot mDNS browse for _korg-synth._tcp on the link-local interfaces. Returns [{name, host, port, address, via}]. */
export async function findUnits({ wait = 1500, interfaces = linkLocalInterfaces() } = {}) {
  const found = new Map();
  await Promise.all(interfaces.map(itf => new Promise(resolve => {
    const s = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    const recs = [];
    const done = () => {
      try { s.close(); } catch { /* closed */ }
      for (const ptr of recs.filter(r => r.type === 12 && r.name.toLowerCase() === MDNS_SERVICE)) {
        const srv = recs.find(r => r.type === 33 && r.name === ptr.target);
        const a = srv && recs.find(r => r.type === 1 && r.name === srv.target);
        const a6 = srv && recs.find(r => r.type === 28 && r.name === srv.target);
        const key = ptr.target + '|' + itf.address;
        found.set(key, { name: ptr.target.replace('.' + MDNS_SERVICE, ''), host: srv?.target, port: srv?.port, address: a?.address,
          address6: a6?.address6, via: itf.address, interface: itf.name, source: 'mdns' });
      }
      resolve();
    };
    s.on('error', done);
    s.on('message', m => { try { recs.push(...parseDns(m)); } catch { /* not for us */ } });
    s.bind(0, itf.address, () => {
      try {
        s.setMulticastInterface(itf.address); s.setMulticastTTL(1);
        s.send(dnsQuery(MDNS_SERVICE, 12), 5353, '224.0.0.251');
        setTimeout(() => {                         // ask for what the first answer left out
          for (const ptr of recs.filter(r => r.type === 12)) if (!recs.some(r => r.type === 33 && r.name === ptr.target)) s.send(dnsQuery(ptr.target, 33), 5353, '224.0.0.251');
          for (const srv of recs.filter(r => r.type === 33)) if (!recs.some(r => r.type === 1 && r.name === srv.target)) s.send(dnsQuery(srv.target, 1), 5353, '224.0.0.251');
        }, wait / 3);
        setTimeout(done, wait);
      } catch { done(); }
    });
  })));
  return [...found.values()];
}
/**
 * Fallback: the OS resolver (Bonjour / Windows mDNS / Avahi) for host names a profile knows, [{host, name}]
 * (the opsix: Korgopsix<N>.local, N = the unit's System ID).
 */
export async function resolveHosts(hosts = [], { timeout = 2500 } = {}) {
  const out = [];
  await Promise.all(hosts.map(async ({ host, name }) => {
    try {
      const list = await Promise.race([dns.promises.lookup(host, { all: true }), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), timeout))]);
      const v4 = list.find(x => x.family === 4);
      if (v4) out.push({ name: name || host, host, port: DEFAULT_PORT, address: v4.address, source: 'resolver' });
    } catch { /* no such unit */ }
  }));
  return out.sort((x, y) => (x.host < y.host ? -1 : x.host > y.host ? 1 : 0));
}
/** Every instrument that answers the mDNS question; if none does, the ones the OS resolver knows (`hosts`). */
export async function discover({ hosts = [], ...opt } = {}) {
  const found = await findUnits(opt);
  return found.some(u => u.address) ? found : [...found, ...await resolveHosts(hosts, opt)];
}
