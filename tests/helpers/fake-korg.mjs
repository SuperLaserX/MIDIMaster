// A fake Korg instrument for the USB link tests: the two TCP ports of the link (calls and notifications) on
// 127.0.0.1, speaking ZMTP 3 / rpcz / protobuf like the unit, with a small object tree and sound database behind.
// It records every call it receives (`log`), so a test can show that a refused call never reached it.
import net from 'node:net';
import * as API from '../../server/link/korg-opsix-api.mjs';
import { createCodec } from '../../server/link/korg-client.mjs';

const { encode, decode } = createCodec(API);
export const SILENT = Symbol('no reply');
export const ROOT = '/Korg/Operator6/FileSystem';

/** The uuid of opsix program slot 1..500. */
export const slotUuid = (slot) => { const b = Buffer.from('4b6f7267000000000005000000000000', 'hex'); b.writeUInt32LE(slot - 1, 12); return b; };
/** A "Korg" container from blocks. */
export const container = (...blocks) => Buffer.concat([Buffer.from('Korg'), ...blocks.flatMap((b) => { const n = Buffer.alloc(4); n.writeUInt32LE(b.length); return [n, b]; })]);
export const storedProgram = (slot) => container(
  encode('FileInfo', { korg_file_version: 1, payload_info: [{ type: 'Performance', version: 2, num_items: 1 }, { type: 'ObjectInfo', num_items: 1 }] }),
  Buffer.from(`performance of program ${slot}`),
  encode('ObjectInfo', { uuid: slotUuid(slot), name: `Program ${slot}`, author: 'Fake' }),
);

// path -> [object id, value, text, descriptor id]
const OBJECTS = [
  ['|', 1],
  ['|Current Performance', 10],
  ['|Current Performance|Select', 11, { int_64_value: 645 }, 'Program 145', 3],
  ['|Current Performance|Object', 12],
  ['|Current Performance|Object|Opsix', 13],
  ['|Current Performance|Object|Opsix|Filter Cutoff', 14, { int_value: 13800 }, '(23679.64 Hz)  +138.00', 5],
  ['|Meters', 20],
  ['|Meters|Voice Count', 21, { int_value: 0 }, '0', 6],
  ['|Meters|Tempo LED', 22, { int_value: 0 }, 'Off', 6],
  ['|System Preferences', 30],
  ['|System Preferences|Master Tune', 31, { int_value: 0 }, '0 cents (440.00 Hz)', 7],
  ['|System Preferences|Software Update Source Path', 32, { string_value: '' }, '', 8],
  ['|System Preferences|Trigger Software Update', 33, { int_value: 0 }, '0', 8],
  ['|System Preferences|Software Update Response', 34, { string_value: '' }, '', 8],
  ['|System Preferences|Debug Settings', 35],
  ['|System Preferences|Debug Settings|Log Level', 36, { int_value: 0 }, '0', 8],
  ['|Operator6', 50],
  ['|Operator6|Set List', 51],
  ['|Operator6|Display Brightness', 52, { int_value: 7 }, '7', 9],
];

/** The server side of one ZMTP 3 connection. onMessage(frames, send). */
function zmtp(sock, socketType, onMessage) {
  let buf = Buffer.alloc(0), greeted = false, frames = [];
  const frame = (flags, body) => {
    const head = body.length > 255 ? Buffer.alloc(9) : Buffer.alloc(2);
    if (body.length > 255) { head[0] = flags | 2; head.writeBigUInt64BE(BigInt(body.length), 1); } else { head[0] = flags; head[1] = body.length; }
    if (!sock.destroyed) sock.write(Buffer.concat([head, body]));
  };
  const send = (list) => list.forEach((f, i) => frame(i < list.length - 1 ? 1 : 0, f));
  const greeting = Buffer.alloc(64);
  greeting[0] = 0xff; greeting[9] = 0x7f; greeting[10] = 3; greeting.write('NULL', 12, 'ascii');
  sock.write(greeting);
  sock.on('error', () => {});
  sock.on('data', (d) => {
    buf = Buffer.concat([buf, d]);
    if (!greeted) {
      if (buf.length < 64) return;
      buf = buf.subarray(64); greeted = true;
      const len = Buffer.alloc(4); len.writeUInt32BE(socketType.length);
      frame(4, Buffer.concat([Buffer.from([5]), Buffer.from('READY'), Buffer.from([11]), Buffer.from('Socket-Type'), len, Buffer.from(socketType)]));
    }
    for (;;) {
      if (buf.length < 2) return;
      const flags = buf[0];
      let size, head;
      if (flags & 2) { if (buf.length < 9) return; size = Number(buf.readBigUInt64BE(1)); head = 9; } else { size = buf[1]; head = 2; }
      if (buf.length < head + size) return;
      const body = Buffer.from(buf.subarray(head, head + size));
      buf = buf.subarray(head + size);
      if (flags & 4) continue;                       // the client's READY
      frames.push(body);
      if (!(flags & 1)) { const m = frames; frames = []; onMessage(m, send); }
    }
  });
  return { send };
}
const listenOn = (server) => new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', () => resolve(server.address().port)); });

export class FakeUnit {
  /** identity: fields that differ from an opsix on OS 3.1.2. pingEvery: ms between server_ping (0: none). */
  constructor({ identity = {}, pingEvery = 0 } = {}) {
    this.identity = { api_name: 'Inspiration Development', product_name_code: 'x18101', api_version: 1, product_name: 'opsix',
      product_version: '3.1.2', unique_system_id: '0fake001\n', system_architecture: 'cm3', product_model_name: 'original', ...identity };
    this.pingEvery = pingEvery;
    this.log = [];                 // {service, method, request} of every call received
    this.handlers = new Map();
    this.sockets = new Set();
    this.subscribers = new Set();
    this.connections = { calls: 0, events: 0 };
    this.objects = OBJECTS.map(([path, id, value, text, descriptor]) => ({ path, id, value, text, descriptor }));
    this.defaults();
  }
  async start() {
    this.callServer = net.createServer((sock) => {
      this.sockets.add(sock); this.connections.calls++;
      sock.on('close', () => this.sockets.delete(sock));
      zmtp(sock, 'ROUTER', (frames, send) => this.onCall(frames, send));
    });
    this.eventServer = net.createServer((sock) => {
      this.sockets.add(sock); this.connections.events++;
      const z = zmtp(sock, 'PUB', (frames) => { if (frames[0]?.[0] === 1) this.subscribers.add(z); });
      sock.on('close', () => { this.sockets.delete(sock); this.subscribers.delete(z); });
    });
    this.callPort = await listenOn(this.callServer);
    this.eventPort = await listenOn(this.eventServer);
    if (this.pingEvery) this.pings(true);
    return this;
  }
  /** Start or stop the once-a-while server_ping. */
  pings(on) {
    clearInterval(this.pingTimer);
    this.pingTimer = on ? setInterval(() => this.publish({ object_id: 1, server_ping: {} }), this.pingEvery || 20) : null;
  }
  /** Close every connection (the cable is pulled); the unit goes on listening unless down is set. */
  drop() { for (const s of this.sockets) s.destroy(); }
  async stop() {
    clearInterval(this.pingTimer);
    this.drop();
    await Promise.all([this.callServer, this.eventServer].map((s) => new Promise((r) => (s ? s.close(() => r()) : r()))));
  }
  /** A notification to every subscriber. */
  publish(message) { const b = encode('ServerPublishMessage', message); for (const z of this.subscribers) z.send([b]); }
  /** handler(request) -> reply object | SILENT | {$rpcz: {status, application_error, error}} (may be async). */
  on(name, handler) { this.handlers.set(name, handler); return this; }
  sent(name) { return this.log.filter((c) => `${c.service}.${c.method}` === name); }

  async onCall(frames, send) {
    if (frames.length !== 4 || frames[0].length) return;
    const head = decode('rpcz.rpc_request_header', frames[2]);
    const row = API.SERVICES[head.service]?.methods.find((m) => m[0] === head.method);
    const name = `${head.service}.${head.method}`;
    const error = (status, application_error, text) => send([Buffer.alloc(0), frames[1], encode('rpcz.rpc_response_header', { status, application_error, error: text }), Buffer.alloc(0)]);
    if (!row) { this.log.push({ service: head.service, method: head.method, request: null }); error('APPLICATION_ERROR', -3, 'no such method'); return; }
    const request = decode(row[1], frames[3]);
    this.log.push({ service: head.service, method: head.method, request });
    const handler = this.handlers.get(name);
    if (!handler) { error('APPLICATION_ERROR', -5, `Method ${head.method}() not implemented.`); return; }
    const reply = await handler(request);
    if (reply === SILENT) return;
    if (reply?.$rpcz) { error(reply.$rpcz.status, reply.$rpcz.application_error, reply.$rpcz.error); return; }
    send([Buffer.alloc(0), frames[1], Buffer.alloc(0), encode(row[2], reply || {})]);
  }

  find(objectPath) {
    if (!objectPath) return null;
    if (objectPath.id !== undefined) return this.objects.find((o) => BigInt(o.id) === BigInt(objectPath.id)) || null;
    return this.objects.find((o) => o.path === objectPath.path) || null;
  }
  digestOf(o) {
    if (!o) return { result: 'RESULT_NO_OBJECT' };
    const below = this.objects.filter((c) => c.path !== o.path && c.path.startsWith(o.path === '|' ? '|' : o.path + '|') && !c.path.slice(o.path === '|' ? 1 : o.path.length + 1).includes('|'));
    return { object_id: o.id, name: o.path.split('|').pop(), full_path: o.path, value: o.value, value_as_text: o.text, value_descriptor_id: o.descriptor,
      enabled: true, child_id: below.map((c) => c.id), ...(o.path === '|Current Performance|Object' ? { database_row_id: 645, object_info: { name: 'Program 145', author: 'Fake' }, storage_type_name: 'Performance', storage_version: 2 } : {}) };
  }
  defaults() {
    const no = { result: 'RESULT_NO_OBJECT' };
    this.on('ClientService.IdentifyServer', () => this.identity);
    this.on('ClientService.Ping', () => ({}));
    this.on('ObjectService.GetFullPath', (q) => { const o = this.find(q.object_path); return o ? { full_path: o.path } : no; });
    this.on('ObjectService.GetID', (q) => { const o = this.find({ path: q.object_path }); return o ? { object_id: o.id } : no; });
    this.on('ObjectService.GetName', (q) => { const o = this.find(q.object_path); return o ? { name: o.path.split('|').pop() } : no; });
    this.on('ObjectService.GetDigest', (q) => this.digestOf(this.find(q.object_path)));
    this.on('ObjectService.GetValue', (q) => { const o = this.find(q.object_path); return o ? { value: o.value } : no; });
    this.on('ObjectService.GetMultipleDigests', (q) => ({ digest: (q.object_path || []).map((p) => this.digestOf(this.find(p))) }));
    this.on('ObjectService.GetDeepDigest', (q) => {
      const o = this.find(q.object_path);
      return o ? { digest: this.objects.filter((c) => c.path === o.path || c.path.startsWith(o.path === '|' ? '|' : o.path + '|')).map((c) => this.digestOf(c)) } : no;
    });
    this.on('ObjectService.WriteToBuffer', (q) => { const o = this.find(q.object_path); return o ? { buffer: Buffer.from('buffer of ' + o.path) } : no; });
    this.on('ParameterDescriptorService.GetDigest', (q) => ({ value_descriptor: { name: 'descriptor ' + q.value_descriptor_id, type: 'NUMERIC_INT', min_value: { int_value: -400 }, max_value: { int_value: 13800 }, unit_text: 'semitones' } }));
    this.on('ParameterDescriptorService.ConvertValueToText', (q) => ({ text: `text of ${q.value?.int_value ?? q.value?.int_64_value} (${q.value_descriptor_id})` }));
    this.on('FileSystemService.GetRootPath', () => ({ root_path: ROOT }));
    this.on('FileSystemService.GetFileSize', () => ({ used_bytes: 1422 }));
    this.on('FileSystemService.ReadFile', (q) => ({ buffer: Buffer.alloc(Number(q.read_bytes || 0), 0x4b) }));
    this.on('FileSystemService.GetFileList', () => ({ file_node: [{ name: ROOT + '/Internal/Operator6.settings', size_bytes: 1422 }] }));
    this.on('SoundLibraryService.GetRowIdsForUuids', (q) => ({ row_id: (q.uuid || []).map((u) => (u.length === 16 && u.subarray(0, 12).equals(slotUuid(1).subarray(0, 12)) && u.readUInt32LE(12) < 500 ? 501 + u.readUInt32LE(12) : 0)) }));
    this.on('SoundLibraryService.ReadMultipleRecords', (q) => {
      const record = [];
      for (let i = 0; i + 1 < (q.row_id || []).length; i += 2) {
        for (let row = Number(q.row_id[i]); row < Number(q.row_id[i + 1]); row++) {
          if (row >= 501 && row <= 1000) record.push({ id: row, data_type: 'DATA_TYPE_PERFORMANCE', info: { uuid: slotUuid(row - 500), name: `Program ${row - 500}`, instrument_main_category: [row % 2 ? 'Bass' : 'Lead'], author: 'Fake' } });
        }
      }
      return { record };
    });
    this.on('SoundLibraryService.ExportToBuffer', (q) => {
      const rows = (q.row_id || []).map(Number);
      if (rows.some((r) => r < 501 || r > 1000)) return { result: 'RESULT_FILE_IO_ERROR', buffer: rows.map(() => Buffer.alloc(0)) };
      return { buffer: rows.map((r) => storedProgram(r - 500)) };
    });
  }
}
