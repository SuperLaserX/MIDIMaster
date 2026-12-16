// A fake Korg instrument for the USB link tests: the two TCP ports of the link (calls and notifications) on
// 127.0.0.1, speaking ZMTP 3 / rpcz / protobuf like the unit, with a small object tree and sound database behind.
// It records every call it receives (`log`), so a test can show that a refused call never reached it.
// An opsix by default; new FakeUnit({product: 'modwave' | 'wavestate' | 'multipoly'}) is one of the CommonProduct
// generation instead, with that product's own tables, file root, settings object and a library of every sound type.
import net from 'node:net';
import * as API from '../../server/link/korg-opsix-api.mjs';
import * as MODWAVE_API from '../../server/link/korg-modwave-api.mjs';
import * as WAVESTATE_API from '../../server/link/korg-wavestate-api.mjs';
import * as MULTIPOLY_API from '../../server/link/korg-multipoly-api.mjs';
import { createCodec } from '../../server/link/korg-client.mjs';
import { MODWAVE } from '../../server/link/korg-modwave.mjs';
import { WAVESTATE } from '../../server/link/korg-wavestate.mjs';
import { MULTIPOLY } from '../../server/link/korg-multipoly.mjs';

const { encode, decode } = createCodec(API);
export const SILENT = Symbol('no reply');
export const ROOT = '/Korg/Operator6/FileSystem';
/** The file root of the modwave, wavestate and multi/poly. */
export const PRODUCT_ROOT = '/Korg/FileSystem';

/**
 * The CommonProduct-generation fakes: what IdentifyServer answers (the firmware's own strings; the code of the
 * multi/poly is inferred), the product's settings object and its profile (for the sound types it keeps).
 */
export const PRODUCTS = {
  modwave: { api: MODWAVE_API, profile: MODWAVE, root: '|modwave',
    identity: { product_name_code: 'x19110', product_name: 'modwave', product_version: '2.1.8', system_architecture: 'cm4', product_model_name: 'mkII' } },
  wavestate: { api: WAVESTATE_API, profile: WAVESTATE, root: '|wavestate',
    identity: { product_name_code: 'x18100', product_name: 'wavestate', product_version: '3.2.1', system_architecture: 'cm4', product_model_name: 'SE' } },
  multipoly: { api: MULTIPOLY_API, profile: MULTIPOLY, root: '|MultiPoly',
    identity: { product_name_code: 'Mpx', product_name: 'MultiPoly', product_version: '1.1.2', system_architecture: 'cm4', product_model_name: 'original' } },
};
/** The library rows of a fake product: data type t has rows t*1000+1.. (performances: two runs, 5001-5003 and 5010-5011). */
export const productRows = (type) => (type === 5 ? [5001, 5002, 5003, 5010, 5011] : [1, 2, 3].map((i) => type * 1000 + i));
/** A fake product's sound uuid (time-based on the unit; any 16 bytes here). */
export const productUuid = (row) => { const b = Buffer.alloc(16, 0x5a); b.writeUInt32BE(row, 0); return b; };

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
  /**
   * identity: fields that differ from an opsix on OS 3.1.2 (or from the product's). pingEvery: ms between server_ping
   * (0: none). product: 'modwave' | 'wavestate' | 'multipoly' (default: an opsix).
   */
  constructor({ identity = {}, pingEvery = 0, product = null } = {}) {
    const p = product ? PRODUCTS[product] : null;
    if (product && !p) throw new Error('fake-korg: no product ' + product);
    this.product = p;
    this.api = p ? p.api : API;
    this.codec = p ? createCodec(p.api) : { encode, decode };
    this.root = p ? PRODUCT_ROOT : ROOT;
    this.identity = { api_name: 'Inspiration Development', product_name_code: 'x18101', api_version: 1, product_name: 'opsix',
      product_version: '3.1.2', unique_system_id: '0fake001\n', system_architecture: 'cm3', product_model_name: 'original', ...(p ? p.identity : {}), ...identity };
    this.pingEvery = pingEvery;
    this.log = [];                 // {service, method, request} of every call received
    this.handlers = new Map();
    this.sockets = new Set();
    this.subscribers = new Set();
    this.connections = { calls: 0, events: 0 };
    this.objects = (p ? productObjects(p.root) : OBJECTS).map(([path, id, value, text, descriptor]) => ({ path, id, value, text, descriptor }));
    this.defaults();
    if (p) this.productDefaults();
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
  publish(message) { const b = this.codec.encode('ServerPublishMessage', message); for (const z of this.subscribers) z.send([b]); }
  /** handler(request) -> reply object | SILENT | {$rpcz: {status, application_error, error}} (may be async). */
  on(name, handler) { this.handlers.set(name, handler); return this; }
  sent(name) { return this.log.filter((c) => `${c.service}.${c.method}` === name); }

  async onCall(frames, send) {
    if (frames.length !== 4 || frames[0].length) return;
    const { encode: enc, decode: dec } = this.codec;
    const head = dec('rpcz.rpc_request_header', frames[2]);
    const row = this.api.SERVICES[head.service]?.methods.find((m) => m[0] === head.method);
    const name = `${head.service}.${head.method}`;
    const error = (status, application_error, text) => send([Buffer.alloc(0), frames[1], enc('rpcz.rpc_response_header', { status, application_error, error: text }), Buffer.alloc(0)]);
    if (!row) { this.log.push({ service: head.service, method: head.method, request: null }); error('APPLICATION_ERROR', -3, 'no such method'); return; }
    const request = dec(row[1], frames[3]);
    this.log.push({ service: head.service, method: head.method, request });
    const handler = this.handlers.get(name);
    if (!handler) { error('APPLICATION_ERROR', -5, `Method ${head.method}() not implemented.`); return; }
    const reply = await handler(request);
    if (reply === SILENT) return;
    if (reply?.$rpcz) { error(reply.$rpcz.status, reply.$rpcz.application_error, reply.$rpcz.error); return; }
    send([Buffer.alloc(0), frames[1], Buffer.alloc(0), enc(row[2], reply || {})]);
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
      enabled: true, child_id: below.map((c) => c.id), ...(o.path === '|Current Performance|Object' ? { database_row_id: this.product ? 5001 : 645, object_info: { name: this.product ? 'Performance 5001' : 'Program 145', author: 'Fake' }, storage_type_name: 'Performance', storage_version: 2 } : {}) };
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
    this.on('FileSystemService.GetRootPath', () => ({ root_path: this.root }));
    this.on('FileSystemService.GetFileSize', () => ({ used_bytes: 1422 }));
    this.on('FileSystemService.ReadFile', (q) => ({ buffer: Buffer.alloc(Number(q.read_bytes || 0), 0x4b) }));
    this.on('FileSystemService.GetFileList', () => ({ file_node: [{ name: this.root + (this.product ? '/Internal/Database/inspiration.db' : '/Internal/Operator6.settings'), size_bytes: 1422 }] }));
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
      return { buffer: rows.map((r) => this.store?.get(r - 500) ?? storedProgram(r - 500)) };
    });
  }

  /**
   * The CommonProduct generation: its library (every sound type of its profile, rows by productRows), the category
   * and collection names, and the reads of its ProductService. Its other ProductService calls answer as well, so a
   * refused call that slipped through would show in the log as a success.
   */
  productDefaults() {
    const { profile } = this.product;
    const enumName = (t) => this.api.ENUMS['SoundDatabase.DataType'][t];
    const typeOf = (t) => (typeof t === 'number' ? t : Number(Object.entries(this.api.ENUMS['SoundDatabase.DataType']).find(([, n]) => n === t)?.[0]));
    this.db = new Map();
    for (const s of profile.sounds) {
      for (const [i, row] of productRows(s.type).entries()) {
        this.db.set(row, { type: s.type, payload: s.payload, info: { uuid: productUuid(row), name: `${s.label} ${row}`, instrument_main_category: [i % 2 ? 'Bass' : 'Lead'],
          author: 'Fake', collection_name: 'Fake Collection', index_in_collection: i, product: this.identity.product_name_code } });
      }
    }
    const ranges = (rows) => { const out = []; for (const r of [...rows].sort((a, b) => a - b)) { if (out.length && out[out.length - 1] === r) out[out.length - 1] = r + 1; else out.push(r, r + 1); } return out; };
    this.on('SoundLibraryService.GetIdsMatchingDataTypes', (q) => {
      const want = new Set((q.data_type || []).map(typeOf));
      return { row_id_sparse_set: ranges([...this.db].filter(([, r]) => want.has(r.type)).map(([row]) => row)) };
    });
    this.on('SoundLibraryService.ReadMultipleRecords', (q) => {
      const record = [];
      for (let i = 0; i + 1 < (q.row_id || []).length; i += 2) {
        for (let row = Number(q.row_id[i]); row < Number(q.row_id[i + 1]); row++) {
          const r = this.db.get(row);
          if (r) record.push({ id: row, data_type: enumName(r.type), info: r.info });
        }
      }
      return { record };
    });
    this.on('SoundLibraryService.GetRowIdsForUuids', (q) => ({ row_id: (q.uuid || []).map((u) => [...this.db].find(([, r]) => r.info.uuid.equals(u))?.[0] ?? 0) }));
    this.on('SoundLibraryService.ExportToBuffer', (q) => {
      const rows = (q.row_id || []).map(Number);
      if (rows.some((row) => !this.db.get(row)?.payload)) return { result: 'RESULT_FILE_IO_ERROR', buffer: rows.map(() => Buffer.alloc(0)) };
      return { buffer: rows.map((row) => { const r = this.db.get(row); return productSound(this.codec, r.payload, row, r.info); }) };
    });
    this.on('SoundLibraryService.GetCategoryNames', (q) => ({ category_name: (q.data_type || []).length ? ['Bass', 'Lead', 'Pad'] : [] }));
    this.on('SoundLibraryService.GetCollectionNames', () => ({ collection_name: ['Fake Collection'] }));
    this.on('SoundLibraryService.GetTotalWaveMotionDataSize', () => ({ size_bytes: 1048576 }));
    this.on('ProductService.GetMasterEQCoeffs', () => ({ band: [] }));
    this.on('ProductService.GetUserSampleBankMemory', () => ({ memory_bytes: 2097152 }));
    this.on('ProductService.GetPatchSequencerLaneStatus', () => ({}));
    this.on('ProductService.GetKaossPhysicsPosition', () => ({ position_x: 0.5, position_y: 0.25, physics_enabled: true }));
    this.on('ProductService.GetSelectedLayer', () => ({ layer_index: 0 }));
    for (const m of ['Reboot', 'ShowPopupMessage', 'PreventActivity', 'SetKaossPhysicsPosition', 'SelectLayer', 'Randomize', 'GetAnimationValues']) this.on(`ProductService.${m}`, () => ({}));
  }

  /**
   * The librarian's writes, as the unit answers them (checked on an opsix, OS 3.1.2, row 68d): a program store, the
   * settings blocks, the program in use, the favourite in use and the USB mode. opt.gadgetReset: a settings write
   * puts the USB mode to RNDIS (to show the bridge puts it back); opt.storeAs(container): what the unit keeps.
   * WriteGlobalSettings (row 68e): the settings files take the favourites and both settings blocks as they are now
   * (this.saved: path -> bytes; null until the first call).
   */
  enableWrites(opt = {}) {
    this.store = new Map();                                    // slot -> container
    this.saved = null;
    this.on('FileSystemService.WriteGlobalSettings', () => {
      this.saved = new Map(['|Operator6|Set List', '|System Preferences', '|Operator6'].map((p) => [p, Buffer.from(this.blocks.get(p))]));
      return {};
    });
    this.blocks = new Map([
      ['|Operator6|Set List', favouritesBlock(Array.from({ length: 64 }, (_, i) => i + 1))],
      ['|System Preferences', settingsBlock([[2, 3], [5, 'Korg opsix 1'], [24, 1], [104, 5]])],
      ['|Operator6', settingsBlock([[2, -1], [6, 70], [12, 1]])],
      ['|Current Performance|Object', Buffer.from(encodeFields([[1, 'Program 145']]))],
    ]);
    this.clients = new Map();
    this.nextClient = 3;
    this.objects.push(
      { path: '|Operator6|Set List Slot', id: 53, value: { int_value: -1 }, text: '-1', descriptor: 10 },
      { path: '|System Preferences|USB Gadget Mode', id: 37, value: { int_value: 1 }, text: 'NCM', descriptor: 11 },
    );
    const select = this.find({ path: '|Current Performance|Select' });
    const no = { result: 'RESULT_NO_OBJECT' };
    const slotOf = (u) => (u?.length === 16 && u.subarray(0, 12).equals(slotUuid(1).subarray(0, 12)) && u.readUInt32LE(12) < 500 ? u.readUInt32LE(12) + 1 : 0);
    this.on('ClientService.Add', (q) => { const id = this.nextClient++; this.clients.set(id, q.client_name); return { client_id: id }; });
    this.on('ClientService.Remove', (q) => { this.clients.delete(q.client_id); return {}; });
    this.on('ClientService.SetDateTime', (q) => { this.dateTime = q; return {}; });
    this.on('SoundLibraryService.GetAllSampleCollectionInfo', () => ({}));
    this.on('SoundLibraryService.ImportFromBuffer', (q) => {
      const buf = q.buffer?.[0];
      const blocks = [];
      for (let i = 4; buf && i + 4 <= buf.length;) { const n = buf.readUInt32LE(i); blocks.push(buf.subarray(i + 4, i + 4 + n)); i += 4 + n; }
      let info;
      try { info = decode('ObjectInfo', blocks[2]); } catch { return { result: 'RESULT_FILE_CONTENT_ERROR' }; }
      const slot = slotOf(info.uuid);
      if (!slot) return { result: 'RESULT_WRONG_PARAMETER' };
      const old = this.store.get(slot) ?? storedProgram(slot);
      const same = old.equals(buf);
      if (!q.dry_run) this.store.set(slot, opt.storeAs ? opt.storeAs(buf) : Buffer.from(buf));
      if (!q.dry_run && Number(select.value.int_64_value) === 500 + slot) this.blocks.set('|Current Performance|Object', Buffer.from(blocks[1]));   // the unit reloads the program in use
      return { ...(same ? {} : { num_records_updated: 1 }), imported_record: [{ uuid: info.uuid, row_id: 500 + slot, file: [''], file_difference: [!same], already_existed: true, name: info.name }] };
    });
    this.on('ObjectService.WriteToBuffer', (q) => { const o = this.find(q.object_path); return o ? { buffer: this.blocks.get(o.path) ?? Buffer.from('buffer of ' + o.path) } : no; });
    this.on('ObjectService.ReadFromBuffer', (q) => {
      const o = this.find(q.object_path);
      if (!o) return no;
      this.blocks.set(o.path, Buffer.from(q.buffer || []));
      if (opt.gadgetReset && o.path === '|System Preferences') Object.assign(this.find({ path: '|System Preferences|USB Gadget Mode' }), { value: { int_value: 0 }, text: 'RNDIS' });
      return {};
    });
    this.on('ObjectService.CopyFromDatabase', (q) => {
      const o = this.find(q.object_path);
      const slot = Number(q.database_row_id) - 500;
      if (!o || slot < 1 || slot > 500) return no;
      return { object_info: { name: `Program ${slot}` } };
    });
    this.on('ObjectService.SetValue', (q) => {
      const o = this.find(q.object_path);
      if (!o) return no;
      o.value = q.value;
      if (o === select) o.text = `Program ${Number(q.value.int_64_value) - 500}`;
      return {};
    });
    this.on('ParameterDescriptorService.ConvertValueFromStorage', (q) => { const s = slotOf(q.value?.uuid_value); return s ? { value: { int_64_value: 500 + s } } : { result: 'RESULT_WRONG_PARAMETER' }; });
    return this;
  }

  /**
   * Live editing, as the opsix answers it (OS 3.1.2, row 68e): objects below the edit buffer's root
   * (|Current Performance|Object) with descriptors. SetValue clamps a number to its range; a value of the wrong kind
   * or on an object that cannot be edited (Gate Led) is ignored with a RESULT_OK all the same; a change publishes
   * object_value_changed (value and text) and undo_status_changed (on the undo manager, id 999) before the answer,
   * and object_info_changed on the root for its name; Key Zone|Bottom also moves Key Zone|Bottom Fade (a coupled
   * value). WriteToBuffer / ReadFromBuffer of the root: one block of every value (field 1: {1 id, 2 int, 3 text});
   * opt.editMisses: so many ReadFromBuffer calls first leave the buffer as it was; opt.editDefaults {id: value}: a
   * value a ReadFromBuffer leaves out becomes the object's own default (the opsix's Unison Random: On). ConvertValueFromStorage: a float
   * (the file's 0-100) times 100 for Cutoff, a value of the object's own kind as it is. turn(path, value): the unit's
   * own knob (a notification with no set). Works after enableWrites too.
   */
  enableLive(opt = {}) {
    const R = '|Current Performance|Object';
    const V = R + '|Tracks|0|Object|Program|Patches|0|Object|Voice';
    this.descriptors = new Map([
      [200, { type: 'STRING' }], [203, { type: 'STRING_LIST', list: ['Off', 'Program'] }],
      [211, { type: 'NUMERIC_INT', min: 0, max: 100 }], [212, { type: 'TOGGLE', list: ['Off', 'On'] }],
      [214, { type: 'STRING_LIST', list: ['LPF', 'HPF', 'BPF'] }], [216, { type: 'NUMERIC_INT', min: 0, max: 10000, scale: 100 }],
      [217, { type: 'TOGGLE', list: ['Off', 'On'], fixed: true }], [218, { type: 'NUMERIC_INT', min: 0, max: 127 }],
    ]);
    const add = [
      [R + '|Name', 200, { string_value: 'Program 145' }, 200], [R + '|Tracks', 201], [R + '|Tracks|0', 202], [R + '|Tracks|0|Type', 203, { int_value: 1 }, 203],
      [R + '|Tracks|0|Object', 204], [R + '|Tracks|0|Object|Program', 205], [R + '|Tracks|0|Object|Program|Patches', 206],
      [R + '|Tracks|0|Object|Program|Patches|0', 207], [R + '|Tracks|0|Object|Program|Patches|0|Type', 208, { int_value: 1 }, 203],
      [R + '|Tracks|0|Object|Program|Patches|0|Object', 209], [V, 210], [V + '|Level', 211, { int_value: 50 }, 211], [V + '|Mono', 212, { int_value: 0 }, 212],
      [V + '|Filter', 213], [V + '|Filter|Type', 214, { int_value: 0 }, 214], [V + '|Filter|Object', 215], [V + '|Filter|Object|Cutoff', 216, { int_value: 5000 }, 216],
      [V + '|Gate Led', 217, { int_value: 0 }, 217], [V + '|Key Zone', 220], [V + '|Key Zone|Bottom', 218, { int_value: 0 }, 218], [V + '|Key Zone|Bottom Fade', 219, { int_value: 0 }, 218],
    ];
    for (const [path, id, value, descriptor] of add) {
      const d = this.descriptors.get(descriptor);
      this.objects.push({ path, id, value, descriptor, live: !!value, text: value ? this.liveText(d, value) : undefined });
    }
    const root = this.find({ path: R });
    root.info = { name: 'Program 145', author: 'Fake' };
    const no = { result: 'RESULT_NO_OBJECT' };
    let misses = opt.editMisses || 0;
    const live = () => this.objects.filter((o) => o.live);
    const publishValue = (o) => this.publish({ object_id: o.id, object_value_changed: { value: o.value, value_as_text: o.text } });
    const change = (o, value) => {
      o.value = value;
      o.text = this.liveText(this.descriptors.get(o.descriptor), value);
      publishValue(o);
      if (o.path === R + '|Name') { root.info.name = value.string_value; this.publish({ object_id: root.id, object_info_changed: { info: { name: value.string_value } } }); }
      if (o.path === V + '|Key Zone|Bottom') { const f = this.find({ path: V + '|Key Zone|Bottom Fade' }); f.value = { int_value: Math.min(127, value.int_value + 10) }; f.text = String(f.value.int_value); publishValue(f); }
    };
    const block = () => Buffer.from(encodeFields(live().map((o) => [1, [[1, o.id], ...(o.value.string_value !== undefined ? [[3, o.value.string_value]] : [[2, Number(o.value.int_value ?? 0)]])]])));
    this.liveBlock = block;
    this.turn = (path, value) => { const o = this.find({ path }); change(o, value); };
    this.on('ObjectService.SetValue', (q) => {
      const o = this.find(q.object_path);
      if (!o) return no;
      if (o.path === '|Current Performance|Select' || o.path === '|Operator6|Set List Slot' || o.path === '|System Preferences|USB Gadget Mode') { o.value = q.value; if (o.path === '|Current Performance|Select') o.text = `Program ${Number(q.value.int_64_value) - 500}`; return {}; }
      const d = this.descriptors.get(o.descriptor);
      if (!o.live || !d || d.fixed) return {};                                    // not editable: OK, nothing changes
      const [k] = Object.keys(q.value || {});
      const want = d.type === 'STRING' ? 'string_value' : 'int_value';
      if (k !== want) return {};                                                  // the wrong kind: OK, nothing changes
      let value = q.value;
      if (want === 'int_value') {
        const max = d.max ?? (d.list ? d.list.length - 1 : 2147483647), min = d.min ?? 0;
        value = { int_value: Math.max(min, Math.min(max, q.value.int_value)) };
      }
      if (want === 'string_value' ? o.value.string_value === value.string_value : o.value.int_value === value.int_value) return {};
      change(o, value);
      this.publish({ object_id: 999, undo_status_changed: { status: { can_undo: true, is_dirty: true } } });
      return {};
    });
    this.on('ObjectService.WriteToBuffer', (q) => {
      const o = this.find(q.object_path);
      if (!o) return no;
      if (o.path === R) return { buffer: block() };
      return { buffer: this.blocks?.get(o.path) ?? Buffer.from('buffer of ' + o.path) };
    });
    const writesRead = this.handlers.get('ObjectService.ReadFromBuffer');
    this.on('ObjectService.ReadFromBuffer', (q) => {
      const o = this.find(q.object_path);
      if (!o) return no;
      if (o.path !== R) return writesRead ? writesRead(q) : {};
      if (misses > 0) { misses--; return {}; }
      const seen = new Set();
      for (const item of readFields(q.buffer || Buffer.alloc(0))) {
        if (item.no !== 1) continue;
        const f = readFields(item.bytes);
        const x = this.find({ id: f.find((e) => e.no === 1)?.v ?? -1 });
        if (!x?.live) continue;
        seen.add(x.id);
        const s = f.find((e) => e.no === 3), n = f.find((e) => e.no === 2);
        const value = s ? { string_value: s.bytes.toString() } : { int_value: Number(BigInt.asIntN(32, BigInt(n?.v ?? 0))) };
        if (JSON.stringify(value) !== JSON.stringify(x.value)) change(x, value);
      }
      for (const [id, value] of Object.entries(opt.editDefaults || {})) {
        const x = this.find({ id: Number(id) });
        if (x?.live && !seen.has(x.id) && JSON.stringify(value) !== JSON.stringify(x.value)) change(x, value);
      }
      return {};
    });
    this.on('ObjectService.GetDigest', (q) => {
      const o = this.find(q.object_path);
      const d = this.digestOf(o);
      return o === root ? { ...d, object_info: root.info } : d;
    });
    this.on('ParameterDescriptorService.GetDigest', (q) => {
      const d = this.descriptors.get(Number(q.value_descriptor_id));
      if (!d) return { value_descriptor: { name: 'descriptor ' + q.value_descriptor_id, type: 'NUMERIC_INT', min_value: { int_value: -400 }, max_value: { int_value: 13800 } } };
      return { value_descriptor: { name: 'descriptor ' + q.value_descriptor_id, type: d.type, ...(d.min !== undefined ? { min_value: { int_value: d.min }, max_value: { int_value: d.max } } : {}) }, string_list_value: d.list || [] };
    });
    const writesConvert = this.handlers.get('ParameterDescriptorService.ConvertValueFromStorage');
    this.on('ParameterDescriptorService.ConvertValueFromStorage', (q) => {
      const d = this.descriptors.get(Number(q.value_descriptor_id));
      if (!d) return writesConvert ? writesConvert(q) : { result: 'RESULT_WRONG_PARAMETER' };
      if (d.scale && q.value?.float_value !== undefined) return { value: { int_value: Math.round(q.value.float_value * d.scale) } };
      if (q.value?.int_value !== undefined || q.value?.string_value !== undefined) return { value: q.value };
      return { result: 'RESULT_WRONG_PARAMETER' };
    });
    return this;
  }
  /** The text the fake shows for a live value. */
  liveText(d, value) {
    if (value.string_value !== undefined) return value.string_value;
    const n = Number(value.int_value ?? 0);
    if (d?.list) return d.list[n] ?? String(n);
    if (d?.scale) return (n / d.scale).toFixed(2);
    return String(n);
  }
}

/** Top-level protobuf fields of bytes: [{no, v (a varint, as a number), bytes (length-delimited)}]. */
function readFields(buf) {
  const out = [];
  let i = 0;
  const varint = () => { let n = 0n, s = 0n; for (;;) { const b = buf[i++]; n |= BigInt(b & 0x7f) << s; s += 7n; if (!(b & 0x80)) return n; } };
  while (i < buf.length) {
    const key = Number(varint());
    if ((key & 7) === 0) out.push({ no: key >> 3, v: Number(BigInt.asIntN(64, varint())) });
    else if ((key & 7) === 2) { const n = Number(varint()); out.push({ no: key >> 3, bytes: buf.subarray(i, i + n) }); i += n; } else break;
  }
  return out;
}

// protobuf fields by hand: [[number, value]] (a number: varint; text: length-delimited; [[...]]: a message)
function encodeFields(fields) {
  const out = [];
  const varint = (v) => { let n = BigInt.asUintN(64, BigInt(v)); do { let b = Number(n & 0x7fn); n >>= 7n; if (n) b |= 0x80; out.push(b); } while (n); };
  for (const [no, v] of fields) {
    if (typeof v === 'number') { varint(no << 3); varint(v); continue; }
    const body = typeof v === 'string' ? [...Buffer.from(v)] : Buffer.isBuffer(v) ? [...v] : encodeFields(v);
    varint((no << 3) | 2); varint(body.length); out.push(...body);
  }
  return out;
}
/** A settings block: each setting a message {1: value} as the unit's Int/BoolParameter, text as it is. */
export const settingsBlock = (pairs) => Buffer.from(encodeFields(pairs.map(([no, v]) => (typeof v === 'number' ? [no, [[1, v]]] : [no, v]))));
/** A favourites block: 64 items (field 4), each {1: the slot's uuid}. */
export const favouritesBlock = (slots) => Buffer.from(encodeFields(slots.map((s) => [4, [[1, slotUuid(s)]]])));
/** The object tree of a CommonProduct-generation fake: the platform's objects and the product's settings object. */
function productObjects(root) {
  return [
    ['|', 1],
    ['|Current Performance', 10],
    ['|Current Performance|Select', 11, { int_64_value: 5001 }, 'Performance 5001', 3],
    ['|Current Performance|Object', 12],
    ['|Meters', 20],
    ['|Meters|Voice Count', 21, { int_value: 0 }, '0', 6],
    ['|System Preferences', 30],
    ['|System Preferences|Master Tune', 31, { int_value: 0 }, '0 cents (440.00 Hz)', 7],
    ['|System Preferences|Software Update Source Path', 32, { string_value: '' }, '', 8],
    ['|System Preferences|Trigger Software Update', 33, { int_value: 0 }, '0', 8],
    ['|System Preferences|Software Update Response', 34, { string_value: '' }, '', 8],
    ['|System Preferences|Debug Settings', 35],
    ['|System Preferences|Debug Settings|Log Level', 36, { int_value: 0 }, '0', 8],
    [root, 50],
    [root + '|Set List', 51],
    [root + '|Set List Slot', 53, { int_value: 0 }, '1', 10],
    [root + '|Display Brightness', 52, { int_value: 7 }, '7', 9],
  ];
}
/** A stored sound of a CommonProduct-generation fake: "Korg", FileInfo, the payload, ObjectInfo. */
export const productSound = (codec, payload, row, info) => container(
  codec.encode('FileInfo', { korg_file_version: 1, payload_info: [{ type: payload, version: payload === 'Performance' || payload === 'Program' ? 2 : 0, num_items: 1 }, { type: 'ObjectInfo', num_items: 1 }] }),
  Buffer.from(`${payload} ${row}`),
  codec.encode('ObjectInfo', info),
);
/** A stored program the way the unit keeps it, from a performance (protobuf fields) for a slot. */
export const programFor = (slot, name = `Program ${slot}`, perf = [[1, name], [3, 7]]) => container(
  encode('FileInfo', { korg_file_version: 1, payload_info: [{ type: 'Performance', version: 2, num_items: 1 }, { type: 'ObjectInfo', num_items: 1 }] }),
  Buffer.from(encodeFields(perf)),
  encode('ObjectInfo', { uuid: slotUuid(slot), name, product: 'x18101' }),
);
