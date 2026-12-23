// What the readers of factory packs (packs/index.js) share: files kept whole (compressed), content sums, and the
// samples and wavetables of one import, found again by the patches that use them.
//
// A patch of a device without an editor keeps its file in `native`:
//   {object: null, file: 'name.ext', size, sum, gz: <base64 of the gzipped bytes>, cuts?: [{at, len, sample, from}]}
//   sum: a hash of what the file sounds like (its settings and data, without the maker's leftover memory)
//   cuts: parts left out of gz because a sample's WAV holds the same bytes (from: their place in its data chunk)
// originalFile() puts the file together again, byte for byte.

import { newId, toBase64, fromBase64, makePatch } from '../format.js';
import { categorize } from '../categories.js';

const through = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
export const gzip = (bytes) => through(bytes, new CompressionStream('gzip'));
export const gunzip = (bytes) => through(bytes, new DecompressionStream('gzip'));

export const concat = (parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};

/** SHA-1 of some bytes as hex: the same content gives the same string. */
export async function contentSum(bytes) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-1', bytes));
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** {offset, size} of a WAV's data chunk. */
export function wavData(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let p = 12; p + 8 <= bytes.length;) {
    const size = v.getUint32(p + 4, true);
    if (v.getUint32(p) === 0x64617461) return { offset: p + 8, size: Math.min(size, bytes.length - p - 8) };
    p += 8 + size + (size & 1);
  }
  throw new Error('The WAV has no data chunk.');
}

/** `native` for a file kept whole. cuts: [{at, len, sample, from}] in file order, held by samples instead. */
export async function nativeFile(bytes, file, { sum, cuts = [] } = {}) {
  const parts = [];
  let o = 0;
  for (const c of cuts) { parts.push(bytes.subarray(o, c.at)); o = c.at + c.len; }
  parts.push(bytes.subarray(o));
  return { object: null, file, size: bytes.length, sum: sum || (await contentSum(bytes)), gz: toBase64(await gzip(concat(parts))), ...(cuts.length ? { cuts } : {}) };
}

/** The file a patch came from, byte for byte. getSample(id) -> WAV bytes of one of its samples. */
export async function originalFile(patch, getSample = async () => null) {
  const n = patch.native;
  const kept = await gunzip(fromBase64(n.gz));
  const out = new Uint8Array(n.size);
  let from = 0;
  let o = 0;
  for (const c of n.cuts || []) {
    out.set(kept.subarray(from, from + c.at - o), o);
    from += c.at - o;
    const wav = await getSample(c.sample);
    if (!wav) throw new Error('One of its samples is not reachable.');
    const d = wavData(wav).offset + c.from;
    out.set(wav.subarray(d, d + c.len), c.at);
    o = c.at + c.len;
  }
  out.set(kept.subarray(from), o);
  return out;
}

/** A name as a sample map or a sample file gives it: lower case, forward slashes, no drive number ("3:"). */
const normPath = (s) => String(s).replace(/\\/g, '/').replace(/^\d*:/, '').replace(/^\/+/, '').toLowerCase();

/** The samples and wavetables of one import. */
export class PackSet {
  constructor() {
    this.active = false; // a pack's files are in this import: samples are matched and stored once
    this.where = { archive: '', path: '' }; // the file being read
    this.trail = ''; // the names of the archives and files being read (for the device)
    this.audio = []; // [{archive, path, base, ref}]
    this.sums = new Map(); // content sum -> sample ref, or `wt|sum` -> the wavetable's patch
  }

  addAudio(file, ref) {
    const path = normPath(this.where.path || file);
    this.audio.push({ archive: this.where.archive, path, base: path.split('/').pop(), ref });
  }

  /** The sample ref of a path in a sample map, or null: the same path, else the only file of that name. */
  findAudio(name) {
    const want = normPath(name);
    const base = want.split('/').pop();
    const all = this.audio.filter((a) => a.base === base);
    const here = all.filter((a) => a.archive === this.where.archive);
    const list = here.length ? here : all;
    const exact = list.find((a) => a.path === want || a.path.endsWith(`/${want}`));
    if (exact) return exact.ref;
    return new Set(list.map((a) => a.ref.id)).size === 1 ? list[0].ref : null;
  }
}

/** Collects what one file gives: patches, and samples stored once per content (streamed when opts.onSample). */
export class Output {
  constructor(pack, opts) { this.pack = pack; this.opts = opts; this.patches = []; this.samples = []; this.streamed = 0; }

  /** Store a WAV; returns its ref {id, file, name, rate}. */
  async sample(bytes, info) {
    const sum = await contentSum(bytes);
    const had = this.pack.sums.get(sum);
    if (had) return { ...had, name: info.name };
    const id = newId();
    const ref = { id, file: `samples/${id}.wav`, name: info.name, rate: info.rate };
    this.pack.sums.set(sum, ref);
    const s = { id, bytes, info };
    if (this.opts.onSample) { await this.opts.onSample(s); this.streamed++; } else this.samples.push(s);
    return ref;
  }

  add(p) { const patch = makePatch(p); this.patches.push(patch); return patch; }

  /** {patches, samples, streamed, report}: the shape importers.js merges. */
  result(file, model, note) {
    const counts = {};
    for (const p of this.patches) counts[p.kind] = (counts[p.kind] || 0) + 1;
    return { patches: this.patches, samples: this.samples, streamed: this.streamed, report: [{ file, device: model, counts, ...(note ? { note } : {}) }] };
  }
}

/**
 * A wavetable as an entry of its own: its frames as a WAV the Wavetables pages open (32-bit float, the frame length
 * in a `clm ` chunk). Stored once per import: a second patch with the same table links to the first.
 */
export async function wavetableEntry(out, table, { device, file, slot = '', settings = {}, native = null, notes = '' }) {
  const { tableToWav } = await import('../../wavetable/files.js');
  const bytes = new Uint8Array(tableToWav(table));
  const d = wavData(bytes);
  const sum = await contentSum(bytes.subarray(d.offset, d.offset + d.size));
  const key = `wt|${device.id}|${table.frameLength}|${sum}`;
  const had = out.pack.sums.get(key);
  if (had) return { patch: had, bytes, repeated: true };
  const ref = await out.sample(bytes, { name: table.name, rate: 48000, channels: 1, frames: d.size / 4, loop: null, source: file, wavetable: { frames: table.frames.length, frameLength: table.frameLength } });
  const patch = out.add({
    name: table.name, kind: 'wavetable', device, category: categorize(''), source: { file, slot },
    settings: { Wavetable: { Frames: String(table.frames.length), 'Samples a frame': String(table.frameLength), ...settings } },
    native: native || { object: null, file, sum: `${table.frameLength}|${sum}` }, samples: [ref], notes,
  });
  out.pack.sums.set(key, patch);
  return { patch, bytes, repeated: false };
}

/** 'Osc1WavetablePosition' -> 'Osc 1 wavetable position'. */
export function words(key) {
  const s = String(key).replace(/([a-z])([A-Z0-9])/g, '$1 $2').replace(/([0-9])([A-Za-z])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2').trim();
  return s ? s[0].toUpperCase() + s.slice(1).replace(/\b([A-Z])([a-z]+)/g, (m, a, b) => a.toLowerCase() + b) : s;
}

export const latin = (b, p, n) => { let s = ''; for (let i = p; i < p + n && b[i]; i++) s += String.fromCharCode(b[i]); return s; };
