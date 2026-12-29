// The Yamaha Motif ES line (Motif ES, S90, S90 ES, MO): its SysEx and its objects as editor data (docs/devices/yamaha-motif-es.md).
// An object (a voice, a performance ...) travels as a header message 0E, one bulk message for each of its blocks, and a footer 0F.
// The editor keeps the bytes of the blocks one after the other. Values of two or more bytes are 7 bits, 4 bits or whole bytes each, high first.
import { FORMATS as SHOW } from './yamaha-motif-show.js';

export const YAMAHA = 0x43, HEAD = 0x0e, FOOT = 0x0f, NAME_LEN = 10;
const hex = (n, w = 2) => n.toString(16).padStart(w, '0');
const dev = (ctx) => (ctx?.deviceId ?? 0) & 15;
export const checksum = (list) => (-list.reduce((a, b) => a + b, 0)) & 127;

/** How a value lies in its bytes: [bits of each byte, number of bytes]. */
const LAY = { 0: [7, 1], 1: [7, 2], 2: [7, 4], 3: [4, 2], 4: [4, 4], 6: [8, 2], 7: [8, 3] };
export const sizeOf = (type) => LAY[type][1];
export function readValue(d, at, type) {
  const [bits, n] = LAY[type];
  let v = 0;
  for (let i = 0; i < n; i++) v = v * 2 ** bits + (d[at + i] & (2 ** bits - 1));
  return v;
}
export function valueBytes(v, type) {
  const [bits, n] = LAY[type];
  return Array.from({ length: n }, (_, i) => Math.floor(v / 2 ** (bits * (n - 1 - i))) % 2 ** bits);
}
export const writeValue = (d, at, type, v) => valueBytes(v, type).forEach((b, i) => { d[at + i] = b; });

/** Bytes no page shows and the unit gives back as 0. */
export const UNUSED = { 400600: [0xc, 0xf, 0x12], 430000: [4, 9], 490000: [5], 300000: [0x10], 360000: [0x10] };
/** One member of the line. model: the bytes after the device number (two, one on the S90); product: the byte each address starts with on the MOXF and later; map: its blocks and value texts; objects: which blocks make what; insertions: how many parts may use their insertion effects at once,
 * their switches at insertionOff; sumCount: false where the checksum of a bulk leaves the count out; nameLen, nameBlock: the characters of a name and { object: the block it starts, when not the first }. */
export function motifFormat({ model = [0x7f, 0], product, map, labels, objects, insertions = 8, insertionOff = 0x60, nameLen = NAME_LEN, nameBlock = {}, sumCount = true }) {
  const sub = product === undefined ? [] : [product], P = sub.length, M = 3 + model.length, H = M + P, unused = map.UNUSED ?? UNUSED; // H: where the message goes on after the model
  const text = (id) => map.formats?.[id] ?? SHOW[id] ?? null;
  // ---------------------------------------------------------------- messages
  const ask = (ctx, a) => [0xf0, YAMAHA, 0x20 | dev(ctx), ...model, ...sub, ...a, 0xf7];
  const change = (ctx, a, bytes) => [0xf0, YAMAHA, 0x10 | dev(ctx), ...model, ...sub, ...a, ...bytes, 0xf7];
  // with a product byte the count takes in the address, and the checksum leaves the count out
  const bulk = (ctx, a, data) => { const n = data.length + (P ? 4 : 0), b = [...sub, ...a, ...data], c = [n >> 7, n & 127]; return [0xf0, YAMAHA, dev(ctx), ...model, ...c, ...b, checksum(P || !sumCount ? b : [...c, ...b]), 0xf7]; };
  const own = (r) => r?.[0] === 0xf0 && r[1] === YAMAHA && model.every((v, i) => r[3 + i] === v) && r[r.length - 1] === 0xf7;
  function parseBulk(r) {
    if (!own(r) || r[2] & 0xf0 || r.length < H + 7 || (P && r[M + 2] !== product)) return null;
    const n = (r[M] << 7 | r[M + 1]) - (P ? 4 : 0);
    if (r.length !== n + H + 7 || checksum(Array.from(r.slice(P || !sumCount ? M + 2 : M, r.length - 2))) !== r[r.length - 2]) return null;
    return { addr: Array.from(r.slice(H + 2, H + 5)), data: Uint8Array.from(r.slice(H + 5, H + 5 + n)) };
  }
  const parseChange = (r) => (own(r) && (r[2] & 0xf0) === 0x10 && (!P || r[M] === product) && r.length > H + 4 ? { addr: Array.from(r.slice(H, H + 3)), bytes: Array.from(r.slice(H + 3, r.length - 1)) } : null);

  // ---------------------------------------------------------------- objects
  const BLOCK = Object.fromEntries(Object.entries(map.blocks).map(([base, [n, len, rows]]) => [base, { base, n, len, rows, addr: [0, 2, 4].map((i) => parseInt(base.slice(i, i + 2), 16)) }]));
  /** The Motif ES's own length of each block (yamaha-motif-family.js has the units where it is another). */
  const LENGTHS = map.LENGTHS ?? Object.fromEntries(Object.entries(map.blocks).map(([base, [, len]]) => [base, len]));
  const KIND = {};
  for (const [key, spec] of Object.entries(objects)) {
    const blocks = [];
    let at = 0;
    const add = (base, i) => { const b = BLOCK[base]; blocks.push({ base, i, at, len: b.len, rows: b.rows, addr: [b.addr[0], b.addr[1] + i, b.addr[2]] }); at += b.len; };
    for (const part of spec.blocks) {
      if (typeof part === 'string') add(part, 0);
      else for (let i = 0; i < part[0]; i++) for (const base of part[1]) add(base, i + (part[2] ?? 0));
    }
    KIND[key] = { key, blocks, size: at, header: spec.header ?? null, by: new Map(blocks.map((b) => [b.addr.join(), b])) };
  }
  const blockAt = (key, base, i = 0) => KIND[key].blocks.find((b) => b.base === base && b.i === i);
  /** Every value inside its range, as the unit keeps it. */
  function inRange(key, d) {
    for (const b of KIND[key].blocks) for (const [off, type, min, max, def] of b.rows) {
      if (unused[b.base]?.includes(off)) { writeValue(d, b.at + off, type, 0); continue; }
      const v = readValue(d, b.at + off, type);
      if (min === max && v === def) continue; // the Rack's unused ones start outside their range
      if (v < min || v > max) writeValue(d, b.at + off, type, Math.max(min, Math.min(max, v)));
      if (off === insertionOff && type === 2) { let n = 0, on = readValue(d, b.at + off, type); for (let i = 0; i < 28; i++) if (on >> i & 1 && ++n > insertions) on -= 2 ** i; writeValue(d, b.at + off, type, on); } // the unit keeps the first ones
    }
    return d;
  }
  /** An object at the defaults of the unit's own parameter tables. */
  function init(key) {
    const k = KIND[key], d = new Uint8Array(k.size);
    for (const b of k.blocks) for (const [off, type, , , def] of b.rows) writeValue(d, b.at + off, type, unused[b.base]?.includes(off) ? 0 : def);
    return d;
  }
  /** The messages of a whole object, to an address such as [0x0E, 0x08, 5] (null: blocks alone, as the system settings go). */
  function toMessages(key, ctx, d, header) {
    const out = KIND[key].blocks.map((b) => bulk(ctx, b.addr, d.subarray(b.at, b.at + b.len)));
    return header ? [bulk(ctx, [HEAD, ...header], []), ...out, bulk(ctx, [FOOT, ...header], [])] : out;
  }
  /** The unit sends a stored performance with nothing in its audio input blocks (it keeps them, and an edit buffer comes complete): start values. */
  const audio = KIND.performance?.blocks.filter((b) => b.base === '344000') ?? [], lost = (d) => audio.length > 0 && audio.every((b) => d.subarray(b.at, b.at + b.len).every((v) => v === 0));
  /** Messages -> the objects in them: { header, key, data, whole } in order. Blocks that come without a header are gathered as header null. */
  function objectsIn(msgs, base = null) {
    const out = [];
    let cur = null;
    const kindOf = (x) => Object.values(KIND).find((k) => k.by.has(x.addr.join()) && k.by.get(x.addr.join()).len === x.data.length);
    msgs.forEach((raw, i) => {
      const x = parseBulk(raw);
      if (!x) return;
      if (x.addr[0] === HEAD) { cur = { header: x.addr.slice(1), key: null, data: null, got: 0, first: i, msgs: [raw] }; return; }
      if (x.addr[0] === FOOT) { if (cur?.key && cur.header) { cur.msgs.push(raw); cur.closed = true; } cur = null; return; }
      const k = cur?.key ? KIND[cur.key] : kindOf(x), b = k?.by.get(x.addr.join());
      if (!b || b.len !== x.data.length) { if (cur && !cur.header) cur = null; if (!kindOf(x)) return; }
      if (!cur) cur = { header: null, key: null, data: null, got: 0, first: i, msgs: [] };
      if (!cur.key) { cur.key = k.key; cur.data = base?.[k.key] ? Uint8Array.from(base[k.key]) : init(k.key); out.push(cur); }
      cur.data.set(x.data, KIND[cur.key].by.get(x.addr.join()).at);
      cur.got++;
      cur.msgs.push(raw);
    });
    for (const o of out) if (o.key === 'performance' && lost(o.data)) { const fresh = init(o.key); for (const b of audio) o.data.set(fresh.subarray(b.at, b.at + b.len), b.at); o.filled = true; }
    return out.map((o) => ({ ...o, whole: o.got === KIND[o.key].blocks.length }));
  }
  /** A parameter change or a single block put into an object's bytes; null when it is not about this object. */
  function receive(key, raw, d) {
    const x = parseBulk(raw), m = x ? null : parseChange(raw), k = KIND[key];
    if (x) { const b = k.by.get(x.addr.join()); if (!b || b.len !== x.data.length) return null; const o = Uint8Array.from(d); o.set(x.data, b.at); return o; }
    if (!m) return null;
    const b = k.blocks.find((q) => q.addr[0] === m.addr[0] && q.addr[1] === m.addr[1] && m.addr[2] >= q.addr[2] && m.addr[2] + m.bytes.length <= q.addr[2] + q.len);
    if (!b) return null;
    const o = Uint8Array.from(d);
    o.set(m.bytes, b.at + m.addr[2] - b.addr[2]);
    return o;
  }

  // ---------------------------------------------------------------- parameters
  /** Every parameter of an object. view(block) -> { section, group(name), label(name), key } places the blocks that repeat. */
  function params(key, view = () => ({})) {
    const out = [];
    for (const b of KIND[key].blocks) {
      const names = labels[b.base] ?? {}, v = view(b) ?? {};
      for (const [off, type, min, max, , fmt] of b.rows) {
        const L = names[hex(off, 1)];
        if (!L || min === max) continue;
        const [label, group, extra = {}] = L, at = b.at + off, f = text(extra.f ?? fmt);
        const p = {
          key: `${v.key ?? ''}${b.base}_${hex(off)}`, label: v.label ? v.label(label) : label, group: v.group ? v.group(group) : group, section: v.section, offset: at, size: sizeOf(type), min, max, type, block: b, off, extra,
          pc: [b.addr[0], b.addr[1], b.addr[2] + off],
        };
        if (type !== 0) { p.get = (d) => readValue(d, at, type); p.set = (d, x) => writeValue(d, at, type, x); }
        if (f?.options) p.options = f.options(min, max); else if (f?.show) { p.format = f.show; if (f.parse) p.parse = f.parse; }
        out.push(p);
      }
    }
    return out;
  }
  const sendParam = (p, v, d, ctx) => change(ctx, p.pc, Array.from(d.subarray(p.offset, p.offset + p.size)));

  const nameIn = (key) => (nameBlock[key] ? blockAt(key, nameBlock[key]) : KIND[key].blocks[0]);
  const nameAt = (key) => nameIn(key).at;
  const nameOf = (key) => (d) => String.fromCharCode(...Array.from(d.subarray(nameAt(key), nameAt(key) + nameLen), (c) => (c > 31 && c < 127 ? c : 32))).trimEnd();
  const setName = (key) => (d, name) => { const s = String(name).padEnd(nameLen).slice(0, nameLen); for (let i = 0; i < nameLen; i++) { const c = s.charCodeAt(i); d[nameAt(key) + i] = c > 31 && c < 127 ? c : 32; } return d; };
  const nameChanges = (key) => (d, ctx, before) => {
    const a = nameIn(key).addr, out = [];
    for (let i = 0; i < nameLen; i++) if (!before || before[nameAt(key) + i] !== d[nameAt(key) + i]) out.push(change(ctx, [a[0], a[1], a[2] + i], [d[nameAt(key) + i]]));
    return out;
  };
  return { text, KIND, BLOCK, LENGTHS, insertions, inRange, write: writeValue, ask, change, bulk, own, parseBulk, parseChange, blockAt, init, toMessages, objectsIn, receive, params, sendParam, nameOf, setName, nameChanges, nameLen, model, sub, H };
}
