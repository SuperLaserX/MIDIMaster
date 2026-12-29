// The files of Polyend units (protobuf messages of fixed size) as the editor's data: a record of numbers, texts and lists, each at a
// fixed place. define({ name: [field number, kind, { n: how many, opt: the file says whether it is there }] }) gives size, read, write
// and at(path); a kind is 'i32', 'f32', a length of text (with its closing 0), 'b8' or 'b16' (8 or 16 raw bytes) or another record.
const view = (d) => new DataView(d.buffer, d.byteOffset, d.byteLength);
const varint = (n) => { const o = []; let v = n < 0 ? BigInt.asUintN(64, BigInt(n)) : BigInt(n); for (;;) { const b = Number(v & 127n); v >>= 7n; if (!v) return [...o, b]; o.push(b | 128); } };
const part = (n, body) => [...varint(n * 8 + 2), ...varint(body.length), ...body], zero = (b) => !b.some(Boolean);
/** The fields of a message: [[number, value (its lower 32 bits) | bytes]]; null when it is none. */
export function fieldsOf(d) {
  const o = []; let i = 0;
  const vint = () => { let v = 0, s = 0; for (;;) { if (i >= d.length || s > 63) return null; const b = d[i++]; if (s < 32) v = (v + (b & 127) * 2 ** s) % 2 ** 32; s += 7; if (b < 128) return v; } };
  while (i < d.length) {
    const t = vint(); if (t == null || t < 8) return null;
    const w = t % 8; let k = w === 5 ? 4 : w === 1 ? 8 : 0;
    if (w === 0) { const v = vint(); if (v == null) return null; o.push([t >>> 3, v | 0]); continue; }
    if (w === 2) k = vint(); else if (!k) return null;
    if (k == null || i + k > d.length) return null;
    o.push([t >>> 3, d.subarray(i, i + k), w]); i += k;
  }
  return o;
}
export function define(spec) {
  const list = []; let size = 0;
  for (const [name, [tag, kind, { n = 0, opt = false } = {}]] of Object.entries(spec)) {
    const one = typeof kind === 'number' ? kind : { i32: 4, f32: 4, b8: 8, b16: 16 }[kind] ?? kind.size, has = opt || (typeof kind === 'object' && !n);
    list.push({ name, tag, kind, n, has, one, flag: size, at: size + (has ? 1 : 0) }); size += (has ? 1 : 0) + one * (n || 1);
  }
  const by = new Map(list.map((f) => [f.name, f]));
  /** Where a value stands: at('steps', 3, 'base') -> { at, kind, flags: the places that say it is there }. */
  function at(name, ...rest) {
    const f = by.get(name); if (!f) throw new Error(`No field ${name}`);
    const p = f.at + (f.n ? f.one * (rest.shift() ?? 0) : 0), flags = f.has ? [f.flag] : [];
    if (!rest.length) return { at: p, kind: f.kind, size: f.one, flags };
    const r = f.kind.at(...rest); return { ...r, at: p + r.at, flags: [...flags, ...r.flags.map((x) => p + x)] };
  }
  function put(d, p, f, v, w) {
    if (f.kind === 'i32') { if (typeof v !== 'number') return false; view(d).setInt32(p, v, true); return true; }
    if (typeof v === 'number') return false;
    if (f.kind === 'f32') { if (w !== 5) return false; d.set(v, p); return true; }
    if (typeof f.kind === 'number') { if (v.length > f.kind - 1) return false; d.fill(0, p, p + f.kind); d.set(v, p); return true; }
    if (f.kind === 'b8' || f.kind === 'b16') { if (v.length !== f.one) return false; d.set(v, p); return true; }
    const r = f.kind.read(v); if (!r) return false; d.set(r, p); return true;
  }
  /** The record of a file, or null when the unit could not read it either. */
  function read(bytes) {
    const top = fieldsOf(bytes); if (!top) return null;
    const d = new Uint8Array(size), seen = new Map();
    for (const [tag, v, w] of top) {
      const f = list.find((x) => x.tag === tag); if (!f) continue;
      if (f.has) d[f.flag] = 1;
      if (f.n && f.kind === 'i32') { // a packed list
        if (typeof v === 'number') return null;
        const l = []; for (let i = 0; i < v.length;) { let x = 0, s = 0, b; do { b = v[i++]; if (b == null) return null; if (s < 32) x = (x + (b & 127) * 2 ** s) % 2 ** 32; s += 7; } while (b & 128); l.push(x | 0); }
        if (l.length !== f.n) return null; l.forEach((x, k) => view(d).setInt32(f.at + 4 * k, x, true));
      } else if (f.n && f.kind === 'f32') { if (v.length !== 4 * f.n) return null; d.set(v, f.at); }
      else if (f.n) { const k = seen.get(tag) ?? 0; if (k >= f.n || !put(d, f.at + f.one * k, f, v, w)) return null; seen.set(tag, k + 1); }
      else if (!put(d, f.at, f, v, w)) return null;
    }
    return list.some((f) => seen.has(f.tag) && seen.get(f.tag) !== f.n) ? null : d; // a list of a fixed length is there whole or not at all
  }
  function body(d, p, f) {
    if (f.kind === 'i32') return varint(view(d).getInt32(p, true));
    const b = d.subarray(p, p + f.one); if (typeof f.kind === 'number') { const n = b.indexOf(0); return [...b.subarray(0, n < 0 ? b.length : n)]; }
    return typeof f.kind === 'object' ? [...f.kind.write(b)] : [...b];
  }
  /** The file the unit writes for the record. */
  function write(d) {
    const o = [];
    for (const f of [...list].sort((a, b) => a.tag - b.tag)) {
      const each = (k) => body(d, f.at + f.one * k, f), whole = d.subarray(f.at, f.at + f.one);
      if (f.has && !d[f.flag]) continue;
      if (f.n && (f.kind === 'i32' || f.kind === 'f32')) o.push(...part(f.tag, Array.from({ length: f.n }, (_, k) => each(k)).flat()));
      else if (f.n) for (let k = 0; k < f.n; k++) o.push(...part(f.tag, each(k)));
      else if (f.kind === 'b16') o.push(...part(f.tag, each(0)));
      else if (f.kind === 'i32') { if (f.has || !zero(whole)) o.push(...varint(f.tag * 8), ...each(0)); }
      else if (f.kind === 'f32') { if (f.has || !zero(whole)) o.push(...varint(f.tag * 8 + 5), ...each(0)); }
      else if (f.kind === 'b8') { if (f.has || !zero(whole)) o.push(...varint(f.tag * 8 + 1), ...each(0)); }
      else { const b = each(0); if (f.has || b.length) o.push(...part(f.tag, b)); }
    }
    return Uint8Array.from(o);
  }
  return { size, at, read, write };
}
/** The value at a place (numbers and texts), and setting it: that also says it is there. */
export function valueAt(d, r, base = 0) {
  const p = base + r.at;
  if (r.kind === 'i32') return view(d).getInt32(p, true); if (r.kind === 'f32') return view(d).getFloat32(p, true);
  if (typeof r.kind === 'number') { let t = ''; for (let i = 0; i < r.kind && d[p + i]; i++) t += String.fromCharCode(d[p + i]); return t; }
  return d.subarray(p, p + r.size);
}
export function setAt(d, r, v, base = 0) {
  const p = base + r.at; for (const f of r.flags) d[base + f] = 1;
  if (r.kind === 'i32') view(d).setInt32(p, v, true); else if (r.kind === 'f32') view(d).setFloat32(p, v, true);
  else if (typeof r.kind === 'number') { for (let i = 0; i < r.kind; i++) d[p + i] = i < r.kind - 1 && i < v.length ? v.charCodeAt(i) & 255 : 0; } else d.set(v, p);
}
export const isThere = (d, r, base = 0) => r.flags.every((f) => d[base + f]);
