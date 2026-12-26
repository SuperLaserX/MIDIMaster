// Head Library patches of the K2000, K2500 or K2600 joined into one Kurzweil file in memory, as readKrz() returns it.
//
// Patches of different files may use the same IDs and the same places in the sample area. An object that is the same (audio
// included) is taken once; another one gets a free ID and its audio a free place, and what uses it follows: the objects of
// its own patch, then those of the same file. What still names an old ID is said in a warning.

import { fromBase64, toBase64 } from '../../core/mainlib/format.js';
import { parseWav } from '../../core/wav.js';
import { put32be, s32be } from '../../core/bits.js';
import { T, firstFreeId } from './kurzweil-k2000-types.js';
import { Soundblock } from './kurzweil-k2000-soundblock.js';
import { soundblockRanges, keyOf } from './kurzweil-k2000-importer.js';
import { shownIds, KURZWEIL_FILE } from './kurzweil-k2000-krz.js';

const MISSING = 0x20000000; // words: a place no sample area reaches

/** A patch's objects as they were in its file: [{type, id, name, data}], with the IDs the unit shows. */
export function nativeObjects(p) {
  const objs = (p.native?.objects || []).map((o) => ({ type: o.type, id: o.id, name: o.name, data: fromBase64(o.data) }));
  // K2000 patches made from a file before 2026-12-23 kept the file's 8-bit IDs
  const old = p.native?.ids !== 'shown' && !/^kurzweil-k2(500|600|661)$/.test(p.device?.id || '') && KURZWEIL_FILE.test(p.source?.file || '');
  return old ? shownIds(objs) : objs;
}

/** The audio of a patch's samples by soundblock ID: [{lo, pcm, hash}]. */
async function audioOf(p, getSample, warnings) {
  const audio = new Map();
  for (const s of p.samples || []) {
    if (!s.words) continue;
    const smp = await getSample(s.id);
    if (!smp) { warnings.push(`The audio of "${s.name || s.id}" is not reachable.`); continue; }
    const f = parseWav(smp.bytes.buffer.slice(smp.bytes.byteOffset, smp.bytes.byteOffset + smp.bytes.byteLength)).channels[0];
    const pcm = new Int16Array(f.length);
    let hash = 0x811c9dc5;
    for (let i = 0; i < f.length; i++) {
      pcm[i] = Math.max(-32768, Math.min(32767, Math.round(f[i] * 32768)));
      hash = Math.imul(hash ^ (pcm[i] & 0xffff), 0x01000193) >>> 0;
    }
    if (!audio.has(s.soundblock)) audio.set(s.soundblock, []);
    audio.get(s.soundblock).push({ lo: s.words[0], pcm, hash: `${pcm.length}.${hash}` });
  }
  return audio;
}

/** A sparse sample area made of the pieces: big-endian 16-bit words, as in a Kurzweil file. */
function sampleArea(name, pieces) {
  const size = pieces.reduce((n, x) => Math.max(n, x.lo + x.pcm.length), 0) * 2;
  return {
    name, size,
    async read(offset, len) {
      const out = new Uint8Array(Math.max(0, Math.min(len, size - offset)));
      const w0 = Math.floor(offset / 2);
      const w1 = Math.floor((offset + out.length) / 2);
      for (const x of pieces) {
        for (let w = Math.max(w0, x.lo), b = Math.min(w1, x.lo + x.pcm.length); w < b; w++) {
          const v = x.pcm[w - x.lo];
          const o = w * 2 - offset;
          if (o >= 0 && o < out.length) out[o] = (v >> 8) & 255;
          if (o + 1 >= 0 && o + 1 < out.length) out[o + 1] = v & 255;
        }
      }
      return out;
    },
  };
}

/**
 * getSample(id) -> {bytes} | null reads a sample's WAV. How the unit's objects hang together:
 *   objectsOf(patch)   its objects (nativeObjects)
 *   order              the types whose references follow, each after the types it uses (soundblocks come first)
 *   follow(object, to) its data with the references renumbered: to(type, id) -> the new ID, or undefined
 *   followed           types used only by objects whose references follow
 *   loose              types that use other objects, but do not follow
 *   typeText(type)
 */
export async function joinPatches(patches, getSample, name, { objectsOf = nativeObjects, order, follow, followed, loose, typeText }) {
  const objects = [];
  const used = new Set(); // type:id
  const known = new Map(); // what an object is, and its ID in its patch -> its ID here
  const pieces = []; // {lo, pcm}
  const warnings = [];
  const moved = []; // objects with a new ID: {type, text}
  let top = 0;

  /** Keep an object once, under its own ID if that is free. what: tells it from others. Returns its ID, or null when no ID is free. */
  function keep(o, data, what = `${o.type}|${o.id}|${o.name}|${toBase64(data)}`) {
    if (known.has(what)) return known.get(what);
    const taken = (id) => used.has(keyOf(o.type, id));
    const id = taken(o.id) ? firstFreeId(o.type, taken) : o.id;
    if (id === null) { warnings.push(`No free ID is left for ${typeText(o.type)} "${o.name}".`); return null; }
    if (id !== o.id) moved.push({ type: o.type, text: `${typeText(o.type)} ${o.id} "${o.name}" is now ${id}` });
    used.add(keyOf(o.type, id));
    known.set(what, id);
    objects.push({ n: o.n, type: o.type, id, name: o.name, data });
    return id;
  }
  /** Is every word the pieces cover free, or the same already? */
  const fits = (own) => own.every((p) => pieces.every((x) => {
    const hi = Math.min(p.lo + p.pcm.length, x.lo + x.pcm.length);
    for (let w = Math.max(p.lo, x.lo); w < hi; w++) if (p.pcm[w - p.lo] !== x.pcm[w - x.lo]) return false;
    return true;
  }));
  /** A soundblock with its audio in the sample area. Returns its ID. */
  function keepSoundblock(o, own) {
    let ranges = [];
    let block = null;
    try { block = new Soundblock(o.data); ranges = soundblockRanges(block); } catch { /* damaged: the import page says so */ }
    if (!ranges.length) return keep(o, o.data);
    const what = `${o.type}|${o.id}|${o.name}|${toBase64(o.data)}|${own.map((p) => `${p.lo}:${p.hash}`).sort().join()}`;
    if (known.has(what)) return known.get(what);
    const lo = Math.min(...ranges.map((r) => r.lo), ...own.map((p) => p.lo));
    // without its audio a sample must not play another one's: the import page then says that its data is missing
    const delta = !own.length ? MISSING - lo : fits(own) ? 0 : top - lo;
    const data = Uint8Array.from(o.data);
    if (delta) for (const n of ranges.flatMap((r) => r.headers)) for (const f of [8, 12, 16, 20]) { const at = block.headers[n].offset + f; put32be(data, at, s32be(data, at) + delta); }
    const id = keep(o, data, what);
    if (id !== null) for (const p of own) { pieces.push({ lo: p.lo + delta, pcm: p.pcm }); top = Math.max(top, p.lo + delta + p.pcm.length); }
    return id;
  }

  const parts = [];
  let n = 0;
  const files = new Map(); // file -> type:id -> the IDs its patches got for it
  for (const p of patches) {
    const file = p.source?.file || '';
    if (file && !files.has(file)) files.set(file, new Map());
    parts.push({ objs: objectsOf(p).map((o) => ({ ...o, n: n++ })), audio: await audioOf(p, getSample, warnings), ids: new Map(), file: files.get(file) });
  }
  const types = [T.SOUNDBLOCK, ...order];
  const others = [...new Set(parts.flatMap((x) => x.objs.map((o) => o.type)))].filter((t) => !types.includes(t));
  for (const type of [...types, ...others]) {
    for (const part of parts) {
      const to = (t, id) => {
        const k = keyOf(t, id);
        if (part.ids.has(k)) return part.ids.get(k);
        const same = part.file?.get(k);
        return same?.size === 1 ? [...same][0] : undefined;
      };
      for (const o of part.objs.filter((x) => x.type === type)) {
        let data = o.data;
        if (order.includes(type)) try { data = follow(o, to); } catch { /* damaged: as it is */ }
        const id = type === T.SOUNDBLOCK ? keepSoundblock(o, part.audio.get(o.id) || []) : keep(o, data);
        if (id === null) continue;
        const k = keyOf(type, o.id);
        part.ids.set(k, id);
        if (part.file) part.file.set(k, (part.file.get(k) || new Set()).add(id));
      }
    }
  }
  const stale = moved.filter((m) => !followed.has(m.type));
  if (stale.length) warnings.push(`IDs used twice: ${stale.map((m) => m.text).join('; ')}. What used them still names the old ID.`);
  const names = [...loose].filter((t) => objects.some((o) => o.type === t));
  if (names.length && moved.some((m) => m.type === T.PROGRAM)) warnings.push(`Programs got new IDs, as theirs were used twice: ${names.map((t) => `${typeText(t)}s`).join(', ')} still name the old ones.`);
  objects.sort((a, b) => a.n - b.n); // as the patches have them
  const source = sampleArea(name, pieces);
  return { name, size: source.size, source, sampleOffset: 0, audioBytes: source.size, osVersion: 0, format: 0, objects: objects.map(({ type, id, name: text, data }) => ({ type, id, name: text, data })), warnings };
}
