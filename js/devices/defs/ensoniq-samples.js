// The samples of an EPS, EPS-16 PLUS or ASR-10 disk image as WAV files, and the disk from them again. No DOM, no MIDI.
// Read from the units' OSes and their disks; tried with those OSes in the emulator (tools/ensoniq/eps/check_disk.mjs); docs/devices/samples-as-wav.md.
//
// An instrument on the disk is a row of pieces, all sizes in units of 16 bytes. Each begins with 10 bytes: its size (byte 0 low, 2 and the
// upper half of 3 above it), a number of its kind (0640h + 40h * layer, 0840h + 40h * wavesample, 0840h itself: free).
//   0        the instrument: here the size is that of the whole file. 44h pitch tables, 64h layers, 84h wavesamples, 284h effects: 4 bytes each,
//            the place of the piece (byte 0 high, 2 low, the upper half of 3 above them)
//   290h ... the pieces, one after the other; the last one, free, fills the block of the disk
// A wavesample: 288 bytes, then its samples, 16 bits, high byte first, up to a multiple of 8. Byte 22h: the number of the wavesample whose
// samples it plays (0: its own). The settings from byte 10 on are the editor's block (ensoniq-sampler-params.js).
// The rate is byte 110h: 625 kHz / n, 1 = 44.1 kHz, 0 = 48 kHz. At the root key the sound has that rate; fine is 1/128 semitone.
//
// A WAV file holds the samples 0 to the sample end. All else (settings, other files, what follows the sample end) is in disk.json.
import { EnsoniqDisk, KIND, BLOCK, unpack } from '../../core/disk/ensoniq.js';
import { wavBytes } from '../../core/sample/file.js';
import { parseWav } from '../../core/wav.js';
import { loopInfo } from '../../core/sample/loops.js';
import { checkOf, toB64, fromB64, openFiles, readSound, toValues } from '../../core/sample/keep.js';

export const SIDECAR = 'disk.json', FORMAT = 'ensoniq-disk';
const HEAD = 288, FIRST = 0x290, TABLES = [0x44, 0x290], WAVES = 0x84, SET = 10, FREE = [0x08, 0x40];
const SPOT = { start: 0xf0, end: 0xf8, loopStart: 0x100, loopEnd: 0x108 }, ROOT = 0xaa, FINE = 0xb6, MODE = 0xee, RATE = 0x110, SOURCE = 0x22;
const MODES = { NONE: 0, FORWARD: 2, BOTH: 3, RELEASE: 4 };
const units = (b, p) => (((b[p + 2] << 8) | b[p + 3]) << 4) | b[p];
const putUnits = (b, p, n) => { b[p] = n; b[p + 2] = n >> 12; b[p + 3] = (b[p + 3] & 15) | ((n >> 4) & 0xf0); };
const placeAt = (b, q) => (((b[q + 3] >> 4) << 16) | (b[q] << 8) | b[q + 2]) * 16;
const putPlace = (b, q, at) => { const u = at / 16; b[q] = u >> 8; b[q + 2] = u; b[q + 3] = (b[q + 3] & 15) | ((u >> 12) & 0xf0); };
/** A place in the samples: whole and 512ths. */
const spot = (b, p, k) => { const o = p + SPOT[k]; return (b[o] * 0x1000000 + (b[o + 2] << 16) + (b[o + 4] << 8) + b[o + 6]) / 512; };
const putSpot = (b, p, k, v) => { const o = p + SPOT[k], x = Math.round(v * 512); b[o] = Math.floor(x / 0x1000000); b[o + 2] = x >>> 16; b[o + 4] = x >>> 8; b[o + 6] = x; };
export const rateOf = (n) => (n === 0 ? 48000 : n === 1 ? 44100 : 625000 / n);
/** The number of the nearest rate the units use themselves (6.25 to 52.1 kHz). */
export const rateFor = (hz) => [0, 1, ...Array.from({ length: 89 }, (_, i) => i + 12)].reduce((a, n) => (Math.abs(Math.log(rateOf(n) / hz)) < Math.abs(Math.log(rateOf(a) / hz)) - 1e-9 ? n : a));
const nameAt = (b, p) => String.fromCharCode(...Array.from({ length: 12 }, (_, i) => b[p + SET + 2 * i])).replace(/[^ -~]/g, ' ').trim();

/** The pieces of an instrument, or null when the file is not one whole instrument (one that goes on on another disk, say). */
export function pieces(b) {
  const total = units(b, 0) * 16; if (total < FIRST || total > b.length) return null; const out = [];
  for (let p = FIRST; p < total;) { const size = units(b, p) * 16; if (!size || p + size > total) return null; out.push({ at: p, size }); p += size; }
  return out;
}
/** Its wavesamples: [{ n, at, name, own, source, frames, start, end, loopStart, loopEnd, mode, rate, root, fine }]. frames: what a WAV file holds of its own samples. */
export function wavesOf(b) {
  const list = pieces(b); if (!list) return null; const size = new Map(list.map((x) => [x.at, x.size])), out = [];
  for (let n = 1; n < 128; n++) {
    const q = WAVES + 4 * n, p = placeAt(b, q); if (!b.subarray(q, q + 4).some(Boolean) || !size.has(p) || size.get(p) < HEAD) continue;
    out.push({ n, at: p, name: nameAt(b, p), source: b[p + SOURCE], own: b[p + SOURCE] ? 0 : (size.get(p) - HEAD) / 2, start: spot(b, p, 'start'), end: spot(b, p, 'end'), loopStart: spot(b, p, 'loopStart'), loopEnd: spot(b, p, 'loopEnd'), mode: b[p + MODE], rate: b[p + RATE], root: b[p + ROOT], fine: (b[p + FINE] << 24) >> 24 });
  }
  for (const w of out) { const top = Math.max(...out.filter((x) => x === w || x.source === w.n).map((x) => Math.floor(x.end) + 1)); w.frames = w.own ? (top > 1 && top <= w.own ? top : w.own) : 0; }
  return out;
}
/** The loop of a wavesample as a WAV file has it: its first and last frame. The unit's loop is loopEnd - loopStart long; both ways, it turns on the last frame. */
function loopOf(w) {
  if (![MODES.FORWARD, MODES.BOTH, MODES.RELEASE].includes(w.mode)) return null; const both = w.mode === MODES.BOTH, start = Math.floor(w.loopStart), end = Math.floor(w.loopEnd) - (both ? 0 : 1);
  return start >= 0 && end >= start && end < w.frames ? { type: both ? 1 : 0, start, end } : null;
}
/** Key at which the sound has its own rate, in 128ths of a semitone. */
const keyOf = (w) => Math.max(0, Math.min(127 * 128 + 127, w.root * 128 - w.fine));

function wavWith(samples, rate, key, loop) {
  const base = wavBytes({ channels: [Float32Array.of(0)], rate }), size = samples.length * 2, n = 36 + (loop ? 24 : 0), o = new Uint8Array(44 + size + 8 + n), v = new DataView(o.buffer);
  o.set(base.subarray(0, 44)); v.setUint32(4, o.length - 8, true); v.setUint32(40, size, true); for (let i = 0; i < samples.length; i++) v.setInt16(44 + 2 * i, samples[i], true);
  const s = 44 + size; o.set([0x73, 0x6d, 0x70, 0x6c], s); v.setUint32(s + 4, n, true); v.setUint32(s + 16, Math.round(1e9 / rate), true); v.setUint32(s + 20, key >> 7, true); v.setUint32(s + 24, (key & 127) * 2 ** 25, true);
  if (loop) { v.setUint32(s + 36, 1, true); v.setUint32(s + 48, loop.type, true); v.setUint32(s + 52, loop.start, true); v.setUint32(s + 56, loop.end, true); } return o;
}
const samplesAt = (b, w) => { const v = new DataView(b.buffer, b.byteOffset + w.at + HEAD, 2 * w.frames); return Int16Array.from({ length: w.frames }, (_, i) => v.getInt16(2 * i)); };
/** One wavesample as a WAV file (its own samples, or those it plays of another). */
export function waveWav(b, w, all = wavesOf(b)) { const own = w.source ? all.find((x) => x.n === w.source && x.frames) : w; return own?.frames ? wavWith(samplesAt(b, own), Math.round(rateOf(w.rate)), keyOf(w), loopOf({ ...w, frames: own.frames })) : null; }

/** A new instrument file from the editor's blocks: head (instrument), layers [block], waves [{ block, samples, source }] (source: it plays that wavesample's). */
export function makeInstrument(head, layers, waves) {
  const all = [...layers.map((x, l) => ({ q: TABLES[0] + 0x20 + 4 * l, id: 0x640 + 0x40 * l, body: x })), ...waves.map((w, i) => ({ q: WAVES + 4 * (i + 1), id: 0x840 + 0x40 * (i + 1), body: w.block, samples: w.samples ?? [], source: w.source ?? 0 }))]; let at = FIRST;
  for (const x of all) { x.at = at; x.size = Math.ceil((SET + x.body.length + 2 * Math.ceil((x.samples?.length ?? 0) / 8) * 8) / 16) * 16; at += x.size; }
  const o = new Uint8Array(Math.ceil((at + 1) / BLOCK) * BLOCK), v = new DataView(o.buffer); o.set(head, SET); o[5] = 0x40; o[4] = 2; o[7] = 0x10; o.fill(0, TABLES[0], TABLES[1]);
  for (const x of all) { putPlace(o, x.q, x.at); putUnits(o, x.at, x.size / 16); v.setUint16(x.at + 4, x.id); o.set(x.body, x.at + SET); if (x.samples) { o[x.at + SOURCE] = x.source; for (let i = 0; i < x.samples.length; i++) v.setInt16(x.at + HEAD + 2 * i, x.samples[i]); } }
  putUnits(o, at, (o.length - at) / 16); o.set(FREE, at + 4); putUnits(o, 0, o.length / 16); return o;
}

// ------------------------------------------------------------------ a disk, or one packed file
const pipe = async (b, stream) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(stream)).arrayBuffer());
/** An opened image: { disk, files: [{ at, kind, name, folders, blocks, bytes, waves }], packed, head }. head: the first block of a packed single file. */
export function openDisk(raw) {
  const u = unpack(raw);
  if (u.file) { const bytes = u.file.bytes; return { disk: null, head: raw.slice(0, BLOCK), packed: true, files: [{ at: 0, folders: [], blocks: bytes.length / BLOCK, ...u.file, waves: u.file.kind === KIND.INSTRUMENT ? wavesOf(bytes) : null }] }; }
  const disk = new EnsoniqDisk(u.image);
  return { disk, head: null, packed: u.packed, files: disk.walk().map((e) => { const bytes = e.kind === KIND.INSTRUMENT ? disk.read(e) : null; return { ...e, bytes, waves: bytes && wavesOf(bytes) }; }) };
}
const plain = (t, other) => t.replace(/[\\/:*?"<>|]/g, '-').replace(/[. ]+$/, '').trim() || other;
/** The WAV files and disk.json: [{ name, bytes }]. Together they are the disk. */
export async function toFiles(d, name = 'Disk') {
  const files = [], waves = [], used = new Set(), rest = d.disk ? d.disk.b.slice() : new Uint8Array([...d.head, ...d.files[0].bytes]), copy = d.disk && new EnsoniqDisk(rest);
  for (const f of d.files.filter((x) => x.waves)) {
    const base = [...f.folders, f.name].map((x) => plain(x, 'Instrument')).join('/'); let dir = base; for (let i = 2; used.has(dir.toLowerCase()); i++) dir = `${base} (${i})`; used.add(dir.toLowerCase());
    const left = f.bytes.slice();
    for (const w of f.waves.filter((x) => x.frames)) {
      const samples = samplesAt(f.bytes, w), file = `${dir}/${String(w.n).padStart(3, '0')} ${plain(w.name, 'Wavesample')}.wav`; files.push({ name: file, bytes: waveWav(f.bytes, w, f.waves) });
      waves.push({ file, entry: f.at, wave: w.n, frames: w.frames, check: checkOf(new Uint16Array(samples.buffer)) }); left.fill(0, w.at + HEAD, w.at + HEAD + 2 * w.frames);
    }
    if (d.disk) copy.write(f, left); else rest.set(left, BLOCK);
  }
  const side = { format: FORMAT, version: 1, name, kind: d.disk ? 'disk' : 'file', size: rest.length, waves, rest: toB64(await pipe(rest, new CompressionStream('gzip'))) };
  files.push({ name: SIDECAR, bytes: new TextEncoder().encode(JSON.stringify(side)) }); return files;
}
function readSide(bytes) { try { const j = JSON.parse(new TextDecoder().decode(bytes)); if (j?.format !== FORMAT) return null; if (j.version !== 1) throw new Error('newer'); return j; } catch (e) { if (e.message === 'newer') throw new Error(`${SIDECAR} was made by a newer version of this program.`); return null; } }

/** A WAV or AIFF file as the unit's samples: { samples, rate (number), key (null: none in the file), off, loop, chunk, text }. */
async function toSamples(bytes, say) {
  const s = await readSound(bytes), info = loopInfo(bytes), key = info ? Math.min(127, info.note) * 128 + Math.round(info.cents / 2 ** 25) : null, done = [];
  const top = 625000 / 12, hz = s.rate > top * 1.01 ? 48000 : s.rate, v = await toValues(s, { rate: hz, bits: 16, say }); if (!v) return null;
  if (hz !== s.rate) done.push(`${s.rate} Hz changed to ${hz} Hz`); if (s.channels.length > 1) done.push(`${s.channels.length} channels mixed to one`); if (v.lowered) done.push(`level lowered by ${Math.max(0.1, v.lowered).toFixed(1)} dB`);
  const n = rateFor(hz), l = info?.loops[0], at = (x) => Math.round((x * hz) / s.rate), loop = l ? { type: l.type === 1 ? 1 : 0, start: at(l.start), end: Math.min(v.samples.length, at(l.end + 1)) - 1 } : null;
  return { samples: Int16Array.from(v.samples, (x) => x - 32768), rate: n, key, off: Math.round(1536 * Math.log2(rateOf(n) / hz)), loop, chunk: !!info, text: done.join(', ') };
}
/** The unit's own file, sample by sample; null when it has another form. */
function exact(bytes, w) {
  let p; try { p = parseWav(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)); } catch { return null; }
  const v = new DataView(bytes.buffer, bytes.byteOffset); if (p.channels.length !== 1 || p.sampleRate !== Math.round(rateOf(w.rate)) || v.getUint16(34, true) !== 16 || v.getUint16(20, true) !== 1) return null;
  let q = 12; while (q + 8 <= bytes.length && !(bytes[q] === 0x64 && bytes[q + 1] === 0x61)) { const n = v.getUint32(q + 4, true); q += 8 + n + (n & 1); } if (q + 8 + 2 * p.frames > bytes.length) return null;
  const info = loopInfo(bytes); return { samples: Int16Array.from({ length: p.frames }, (_, i) => v.getInt16(q + 8 + 2 * i, true)), rate: w.rate, key: info ? info.note * 128 + Math.round(info.cents / 2 ** 25) : keyOf(w), loop: info?.loops[0] ?? null, chunk: !!info, text: '' };
}

/** Other samples and lengths in the wavesamples of an instrument: news = Map(number -> { samples, rate, key, off, loop, chunk }). The whole file, in blocks. */
export function rebuild(b, news) {
  const list = pieces(b), waves = wavesOf(b), old = new Map(list.map((x) => [x.at, x])), tables = []; for (let q = TABLES[0]; q < TABLES[1]; q += 4) if (b.subarray(q, q + 4).some(Boolean) && old.has(placeAt(b, q))) tables.push([q, placeAt(b, q)]);
  const parts = new Map(list.map((x) => [x.at, b.slice(x.at, x.at + x.size)])), pointed = new Set(tables.map((t) => t[1]));
  for (const [n, s] of news) {
    const w = waves.find((x) => x.n === n), before = loopOf(w), same = s.samples.length === w.frames, loop = !s.chunk && same ? before : s.loop, moved = JSON.stringify(loop && [loop.type, loop.start, loop.end]) !== JSON.stringify(before && [before.type, before.start, before.end]);
    const most = s.samples.length, reach = loop && loop.end >= most - 1 && loop.type === 0 ? 1 : 0; // the unit reads one sample past a loop's end: the loop's first one
    const stay = same && !(moved && reach), size = stay ? w.own : Math.ceil((most + reach) / 8) * 8, p = new Uint8Array(HEAD + 2 * size), v = new DataView(p.buffer); p.set(parts.get(w.at).subarray(0, stay ? undefined : HEAD));
    for (let i = 0; i < most; i++) v.setInt16(HEAD + 2 * i, s.samples[i]); if (!stay && reach) v.setInt16(HEAD + 2 * most, s.samples[loop.start]);
    if (!stay) putUnits(p, 0, p.length / 16); parts.set(w.at, p);
    const spots = (x) => ['start', 'end', 'loopStart', 'loopEnd', 'mode'].map((k) => x[k]).join(), end = stay ? w.end : most - 1 + reach;
    for (const x of waves.filter((y) => y === w || y.source === n)) {
      const q = parts.get(x.at); if (x !== w && spots(x) !== spots(w)) { if (!stay) for (const k of ['start', 'end', 'loopStart', 'loopEnd']) if (x[k] > end) putSpot(q, 0, k, end); continue; }
      if (!stay) { if (!same) { putSpot(q, 0, 'start', 0); putSpot(q, 0, 'loopStart', 0); putSpot(q, 0, 'loopEnd', end); } putSpot(q, 0, 'end', end); }
      if (moved || (!same && loop)) { if (loop) { putSpot(q, 0, 'loopStart', loop.start); putSpot(q, 0, 'loopEnd', loop.end + (loop.type === 1 ? 0 : 1)); } q[MODE] = !loop ? MODES.NONE : loop.type === 1 ? MODES.BOTH : x.mode === MODES.RELEASE ? x.mode : MODES.FORWARD; }
    }
    // rate and key belong to the sound: its copies move by as much, their own tuning stays
    // (off: the unit has no such rate; the key makes up for it. A file without a key keeps the one before)
    const by = (s.key === null ? 0 : s.key - keyOf(w)) + (s.off ?? 0); if (s.rate !== w.rate || by) for (const x of waves.filter((y) => y === w || y.source === n)) {
      const q = parts.get(x.at), key = Math.max(0, Math.min(127 * 128, x.root * 128 - x.fine + by)), root = Math.min(127, Math.round(key / 128)); q[RATE] = s.rate; q[ROOT] = root; q[FINE] = root * 128 - key;
    }
  }
  const tail = list.at(-1), free = !pointed.has(tail.at) && b[tail.at + 4] === FREE[0] && b[tail.at + 5] === FREE[1], keep = free ? list.slice(0, -1) : list; let at = FIRST; const to = new Map();
  for (const x of keep) { to.set(x.at, at); at += parts.get(x.at).length; }
  if (at === (free ? tail.at : tail.at + tail.size)) { const o = b.slice(); for (const x of keep) o.set(parts.get(x.at), to.get(x.at)); return o; } // nothing moved
  const o = new Uint8Array(Math.ceil(at / BLOCK) * BLOCK); o.set(b.subarray(0, FIRST)); for (const x of keep) o.set(parts.get(x.at), to.get(x.at));
  if (o.length > at) { if (free) o.set(b.subarray(tail.at, tail.at + Math.min(SET, tail.size)), at); else o.set(FREE, at + 4); o[at + 3] = 0; putUnits(o, at, (o.length - at) / 16); }
  for (const [q, p] of tables) if (to.has(p)) putPlace(o, q, to.get(p)); putUnits(o, 0, o.length / 16); return o;
}

/** The disk (or packed file) from picked files: { bytes, name, kind, changed: [texts], ignored }. bytes are those of the disk before where nothing changed. */
export async function fromFiles(picked, { say = () => true } = {}) {
  const { audio, sides, ignored } = await openFiles(picked, readSide, true);
  if (sides.length !== 1) throw new Error(sides.length ? `Select the files of one disk. ${sides.length} files ${SIDECAR} were selected.` : `${SIDECAR} is missing. Select the ZIP file, or ${SIDECAR} together with its WAV files.`);
  const side = sides[0]; let rest; try { rest = await pipe(fromB64(side.rest), new DecompressionStream('gzip')); } catch { rest = null; } if (rest?.length !== side.size) throw new Error(`${SIDECAR} is damaged.`);
  const key = (t) => String(t).replace(/\\/g, '/').toLowerCase(), tail = (t) => key(t).split('/').slice(-2).join('/'), find = (f) => audio.find((x) => key(x.name) === key(f)) ?? audio.find((x) => key(x.name).endsWith(`/${key(f)}`)) ?? (side.waves.filter((w) => tail(w.file) === tail(f)).length === 1 ? audio.find((x) => tail(x.name) === tail(f)) : null);
  const missing = side.waves.filter((w) => !find(w.file)); if (missing.length) throw new Error(`${missing.length === 1 ? 'A WAV file is' : `${missing.length} WAV files are`} missing: ${missing.slice(0, 3).map((w) => w.file).join(', ')}${missing.length > 3 ? ' ...' : ''}.`);
  const d = openDisk(rest), changed = [], made = []; let n = 0;
  for (const f of d.files.filter((x) => x.waves)) {
    const b = f.bytes, news = new Map();
    for (const m of side.waves.filter((x) => x.entry === f.at)) {
      const w = f.waves.find((x) => x.n === m.wave), file = find(m.file), own = exact(file.bytes, w); if (!say(n++ / side.waves.length)) return null;
      const s = own ?? await toSamples(file.bytes, (x) => say((n - 1 + x) / side.waves.length)); if (!s) return null; const l = loopOf(w);
      const as = !!own && s.samples.length === m.frames, sound = as && checkOf(new Uint16Array(s.samples.buffer)) === m.check, set = as && (!s.chunk || (s.key === keyOf(w) && JSON.stringify(s.loop && [s.loop.type, s.loop.start, s.loop.end]) === JSON.stringify(l && [l.type, l.start, l.end])));
      if (sound && set) { const v = new DataView(b.buffer, b.byteOffset + w.at + HEAD); s.samples.forEach((x, i) => v.setInt16(2 * i, x)); continue; }
      if (!s.samples.length) throw new Error(`${m.file} holds no sound.`);
      news.set(m.wave, s); changed.push(`${m.file}: ${[!as && s.samples.length !== m.frames ? `${m.frames} samples became ${s.samples.length}` : sound ? 'other loop or key' : 'other sound', !s.chunk && s.samples.length !== m.frames && l ? 'no loop in the file' : '', s.text].filter(Boolean).join(', ')}`);
    }
    made.push([f, news.size ? rebuild(b, news) : b]);
  }
  for (const [f, o] of made.sort((x, y) => x[1].length - x[0].bytes.length - y[1].length + y[0].bytes.length)) { // what got shorter first: its room is used
    if (d.disk) d.disk.write(f, o); else { rest = new Uint8Array(BLOCK + o.length); rest.set(d.head); rest.set(o, BLOCK); rest[0x34] = o.length / BLOCK >> 8; rest[0x35] = o.length / BLOCK; }
  }
  return { bytes: d.disk ? d.disk.b : rest, name: side.name, kind: side.kind, changed, ignored };
}
