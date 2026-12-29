// Patch and drum kit files of the Teenage Engineering OP-1 (no DOM): AIFF files with a chunk 'APPL' that holds "op-1" and JSON.
// The maker does not publish this format. What is known, from whom, and what is not: docs/devices/teenage-engineering-op-1.md.
// A file is changed as text, one number at a time: everything that the editor does not know stays byte for byte.
//
//   read(bytes) -> data        the editor's block: the values (HEAD bytes), then the file as it was opened. Throws a text for a file that does not fit
//   write(data) -> bytes       the file with the changed values; the same bytes when nothing was changed
//   sound(data) -> Int16Array  the audio; withSound(data, values) puts another one in
export const RATE = 44100, KEYS = 24, HEAD = 768, UNIT = 4058, TOP = 0x7ffffffe, LAST = Math.floor(TOP / UNIT); // one frame is 4058, 12 seconds are 7FFFFFFEh
export const DRUM_FRAMES = LAST, NAME_LENGTH = 40;
const NAME_AT = 8, INTS_AT = 64, KIND = { synth: 1, drum: 2 };
/** The number lists of the two kinds, in the order of the block. */
export const LISTS = {
  synth: [['adsr', 8], ['fx_params', 8], ['lfo_params', 8], ['knobs', 8]],
  drum: [['dyna_env', 8], ['fx_params', 8], ['lfo_params', 8], ['pitch', KEYS], ['start', KEYS], ['end', KEYS], ['playmode', KEYS], ['reverse', KEYS], ['volume', KEYS]],
};
const OTHERS = ['name', 'type', 'octave', 'fx_active', 'fx_type', 'lfo_active', 'lfo_type'];
const no = (why) => { throw new Error(why); }, u8 = (b) => (b instanceof Uint8Array ? b : new Uint8Array(b));
const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength), latin = (b) => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return s; };
const bytesOf = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));

// ------------------------------------------------------------------ the chunks
/** The parts of the file: { type, chunks: [{ id, at, size }], little, frames, json: { at, text, tail } }, or a text why it does not fit. */
function parts(b) {
  if (b.length < 12 || latin(b.subarray(0, 4)) !== 'FORM') no('This is not an AIFF file.');
  const v = view(b), type = latin(b.subarray(8, 12)), chunks = []; if (type !== 'AIFF' && type !== 'AIFC') no('This is not an AIFF file.');
  if (v.getUint32(4) + 8 !== b.length) no('The file is damaged: its length is not the one it states.');
  for (let at = 12; at < b.length;) { if (at + 8 > b.length) no('The file is damaged.'); const size = v.getUint32(at + 4), id = latin(b.subarray(at, at + 4)); if (at + 8 + size > b.length) no('The file is damaged.'); chunks.push({ id, at: at + 8, size }); at += 8 + size + (size & 1); }
  const one = (id, what) => { const l = chunks.filter((c) => c.id === id); if (l.length !== 1) no(l.length ? `The file holds ${what} more than once.` : `The file holds no ${what}.`); return l[0]; };
  const own = chunks.filter((c) => c.id === 'APPL' && latin(b.subarray(c.at, c.at + 4)) === 'op-1'); if (own.length !== 1) no('This AIFF file holds no OP-1 patch. For a sound of your own, open a kit and use its WAV buttons.');
  const comm = one('COMM', 'sound format'), ssnd = one('SSND', 'sound'); if (comm.size < 18 || ssnd.size < 8) no('The file is damaged.');
  const channels = v.getUint16(comm.at), frames = v.getUint32(comm.at + 2), bits = v.getUint16(comm.at + 6), comp = type === 'AIFC' ? latin(b.subarray(comm.at + 18, comm.at + 22)) : 'NONE';
  if (channels !== 1) no('This file is stereo. Only the mono files of the first OP-1 are known; files of other units are not opened.');
  if (bits !== 16 || !['NONE', 'sowt'].includes(comp) || latin(b.subarray(comm.at + 8, comm.at + 18)) !== '\x40\x0e\xac\x44\0\0\0\0\0\0') no('The sound in this file is not 16-bit at 44.1 kHz.');
  if (v.getUint32(ssnd.at) || v.getUint32(ssnd.at + 4) || ssnd.size !== 8 + frames * 2) no('The sound in this file is not laid out as in an OP-1 file.');
  const text = latin(b.subarray(own[0].at + 4, own[0].at + own[0].size)), end = text.lastIndexOf('}') + 1;
  return { type, chunks, comm, ssnd, frames, little: comp === 'sowt', own: own[0], json: text.slice(0, end), tail: text.slice(end) };
}

// ------------------------------------------------------------------ the JSON, with the place of each value
/** Map(key -> { from, to, value }) of the outer object. */
export function places(text) {
  let all; try { all = JSON.parse(text); } catch { no('The patch data in this file cannot be read.'); }
  if (!all || typeof all !== 'object' || Array.isArray(all)) no('The patch data in this file cannot be read.');
  const out = new Map(), space = (i) => { while (/\s/.test(text[i])) i++; return i; }, string = (i) => { for (i++; text[i] !== '"'; i++) if (text[i] === '\\') i++; return i + 1; };
  const skip = (i) => { if (text[i] === '"') return string(i); if (text[i] !== '[' && text[i] !== '{') { while (!/[\s,}\]]/.test(text[i])) i++; return i; } let deep = 0; do { if (text[i] === '"') { i = string(i); continue; } if (/[[{]/.test(text[i])) deep++; if (/[\]}]/.test(text[i])) deep--; i++; } while (deep); return i; };
  for (let i = space(space(0) + 1); text[i] !== '}';) {
    const k = string(i), key = JSON.parse(text.slice(i, k)), from = space(space(k) + 1), to = skip(from); if (out.has(key)) no(`The patch data names ${key} twice.`);
    out.set(key, { from, to, value: all[key] }); i = space(to); if (text[i] === ',') i = space(i + 1);
  }
  return out;
}
const whole = (x) => Number.isInteger(x) && x >= -0x80000000 && x <= 0x7fffffff;
function check(map) {
  const get = (k) => map.get(k)?.value, kind = get('type') === 'drum' ? 'drum' : 'synth', version = get(`${kind}_version`);
  if (kind === 'synth' && (map.has('drum_version') || /^d-?box$/i.test(get('type')))) no('Kits of the D-Box are not known and not opened. Only kits of the drum sampler are.');
  if (version === undefined) no('This kind of patch is not known and not opened.');
  if (![1, 2].includes(version)) no(`This is version ${version} of the patch data. Only versions 1 and 2 are known.`);
  for (const k of OTHERS) if (!map.has(k)) no(`The patch data has no ${k}.`);
  for (const k of ['name', 'type', 'fx_type', 'lfo_type']) if (typeof get(k) !== 'string') no(`The patch data has an unknown ${k}.`);
  for (const k of ['fx_active', 'lfo_active']) if (typeof get(k) !== 'boolean') no(`The patch data has an unknown ${k}.`);
  if (!Number.isInteger(get('octave')) || Math.abs(get('octave')) > 100) no('The patch data has an unknown octave.');
  for (const [k, n] of LISTS[kind]) { const l = get(k); if (!Array.isArray(l) || l.length !== n || !l.every(whole)) no(`The patch data has an unknown ${k}.`); }
  return kind;
}

// ------------------------------------------------------------------ the editor's block
export const kindOf = (d) => (d[6] === KIND.drum ? 'drum' : 'synth'), isOpen = (d) => d[0] === 1 && d.length > HEAD, fileOf = (d) => d.subarray(HEAD);
/** Where a list starts, as a number of its first value. */
export const listAt = (kind, key) => { let at = 0; for (const [k, n] of LISTS[kind]) { if (k === key) return at; at += n; } return -1; };
export const int = (d, i) => view(d).getInt32(INTS_AT + 4 * i, true), putInt = (d, i, v) => view(d).setInt32(INTS_AT + 4 * i, v, true);
export const nameOf = (d) => latin(d.subarray(NAME_AT, NAME_AT + d[5]));
/** Printable ASCII without the two signs that JSON writes in another way. */
export const cleanName = (t) => String(t).replace(/[^ -~]|["\\]/g, '').slice(0, NAME_LENGTH);
export function putName(d, t) { const s = bytesOf(cleanName(t)); d.fill(0, NAME_AT, NAME_AT + NAME_LENGTH); d.set(s, NAME_AT); d[5] = s.length; return d; }
/** A page with no file open. */
export function empty(kind) { const d = new Uint8Array(HEAD); d[6] = KIND[kind]; return d; }

function fill(d, kind, map) {
  const get = (k) => map.get(k).value; d[2] = +get('fx_active'); d[3] = +get('lfo_active'); d[4] = get('octave') & 255; putName(d, get('name'));
  let i = 0; for (const [k] of LISTS[kind]) for (const x of get(k)) putInt(d, i++, x); return d;
}
export function read(bytes) {
  const b = u8(bytes), p = parts(b), map = places(p.json), kind = check(map), d = new Uint8Array(HEAD + b.length); d[0] = 1; d[6] = KIND[kind]; d.set(b, HEAD); return fill(d, kind, map);
}
/** What the page shows but cannot change: engine, effect, LFO, length. */
const shown = new WeakMap();
export function facts(d) {
  if (!isOpen(d)) return null; const old = shown.get(d); if (old) return old;
  const p = parts(fileOf(d)), map = places(p.json), x = { engine: map.get('type').value, fx: map.get('fx_type').value, lfo: map.get('lfo_type').value, frames: p.frames }; shown.set(d, x); return x; // (none of these is ever changed in place)
}

/** The file again: `b` with another JSON text. */
function withJson(b, p, json) {
  if (json === p.json) return b.slice();
  // (files seen end the text with a line feed, and a space where the length would be odd)
  let tail = p.tail; if (/^\n ?$/.test(tail)) tail = (4 + json.length + 1) & 1 ? '\n ' : '\n';
  const body = bytesOf(`op-1${json}${tail}`), next = p.own.at + p.own.size + (p.own.size & 1), out = new Uint8Array(p.own.at + body.length + (body.length & 1) + b.length - next);
  out.set(b.subarray(0, p.own.at)); out.set(body, p.own.at); out.set(b.subarray(next), p.own.at + body.length + (body.length & 1)); const v = view(out); v.setUint32(p.own.at - 4, body.length); v.setUint32(4, out.length - 8); return out;
}
export function write(d) {
  if (!isOpen(d)) no('Open a file first.');
  const b = fileOf(d), p = parts(b), map = places(p.json), kind = kindOf(d), was = fill(new Uint8Array(HEAD), kind, map), cuts = [], put = (k, text) => { const { from, to } = map.get(k); cuts.push([from, to, text]); };
  if (d[2] !== was[2]) put('fx_active', d[2] ? 'true' : 'false'); if (d[3] !== was[3]) put('lfo_active', d[3] ? 'true' : 'false'); if (d[4] !== was[4]) put('octave', String((d[4] << 24) >> 24)); if (nameOf(d) !== nameOf(was)) put('name', JSON.stringify(nameOf(d)));
  let i = 0; for (const [k, n] of LISTS[kind]) { const { from, to } = map.get(k), re = /-?\d[\d.eE+-]*/g; re.lastIndex = from; for (let j = 0; j < n; j++, i++) { const m = re.exec(p.json); if (int(d, i) !== int(was, i)) { if (m.index >= to) no('The patch data cannot be changed.'); cuts.push([m.index, m.index + m[0].length, String(int(d, i))]); } } }
  let json = p.json; for (const [from, to, text] of cuts.sort((a, c) => c[0] - a[0])) json = json.slice(0, from) + text + json.slice(to); return withJson(b, p, json);
}

// ------------------------------------------------------------------ the audio
export function sound(d) { const b = fileOf(d), p = parts(b), v = view(b), out = new Int16Array(p.frames); for (let i = 0; i < p.frames; i++) out[i] = v.getInt16(p.ssnd.at + 8 + 2 * i, p.little); return out; }
/** The same patch around another sound, in the byte order of the file. The values stay as they are on the page. */
export function withSound(d, values) {
  const b = fileOf(d), p = parts(b), size = 8 + 2 * values.length, next = p.ssnd.at + p.ssnd.size, out = new Uint8Array(HEAD + p.ssnd.at + size + b.length - next);
  out.set(d.subarray(0, HEAD)); out.set(b.subarray(0, p.ssnd.at + 8), HEAD); out.set(b.subarray(next), HEAD + p.ssnd.at + size);
  const f = out.subarray(HEAD), v = view(f); v.setUint32(p.ssnd.at - 4, size); v.setUint32(4, f.length - 8); v.setUint32((p.comm.at < p.ssnd.at ? p.comm.at : p.comm.at + f.length - b.length) + 2, values.length);
  for (let i = 0; i < values.length; i++) v.setInt16(p.ssnd.at + 8 + 2 * i, values[i], p.little); return out;
}
/** The frames of a key of a kit: positions count 4058 a frame. */
export const frameOf = (d, key, i) => Math.round(int(d, listAt('drum', key) + i) / UNIT), putFrame = (d, key, i, f) => putInt(d, listAt('drum', key) + i, Math.min(LAST, Math.max(0, f)) * UNIT);
/** Another sound for a kit: the keys keep their places; a place after the end moves to the end. -> { data, moved } */
export function replaceSound(d, values) {
  const out = withSound(d, values), end = values.length - 1; let moved = 0;
  for (let i = 0; i < KEYS; i++) { let hit = false; for (const k of ['start', 'end']) if (frameOf(out, k, i) > end) { putFrame(out, k, i, end); hit = true; } if (hit) moved++; } return { data: out, moved };
}
/** Sounds one after the other, one a key; the keys after them play the last one. */
export function layOut(d, list) {
  const all = new Int16Array(list.reduce((n, x) => n + x.length, 0)), at = []; let n = 0; for (const x of list) { all.set(x, n); at.push([n, n + x.length - 1]); n += x.length; }
  const out = withSound(d, all); for (let i = 0; i < KEYS; i++) { const [from, to] = at[Math.min(i, at.length - 1)]; putFrame(out, 'start', i, from); putFrame(out, 'end', i, to); } return out;
}
