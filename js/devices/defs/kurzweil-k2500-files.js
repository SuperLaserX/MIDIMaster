// Object files (.KRZ, .K25, .K26) and samples of the K2500, K2600 and K2661: what a file holds, what of it the unit takes, sending
// it over MIDI with its samples, and the same material as Head Library patches.
//
// Objects go as WRITE messages in the form the unit sends them (kurzweil-k2500-model.js). A sample's audio can only go by
// Sample Dump, which makes a new one-part sample. So each stretch of audio is sent to a spare ID, the unit is asked where it
// put it, and the file's own sample object, with all its parts and its pointers moved there, is written to its ID; then the
// spare ones are deleted. How the unit's sample memory behaves was run in both operating systems (tools/k2500/os_sds.py):
// - deleting a sample frees its audio, except stretches other samples use, and moves later samples down to close the gap
//   (K2500 1A6BF4A, K2600 9F19A, K2661 as the K2600). So a sample that is replaced is deleted before the new audio is sent, never after.
// - a WRITE does not check the pointers.

import { Soundblock } from '../kurzweil-k2000/model/soundblock.js';
import { programKeymaps, keymapSamples, closure } from '../kurzweil-k2000/disk/importer.js';
import { Program, TAG } from '../kurzweil-k2000/model/program.js';
import { readAudio } from '../kurzweil-k2000/disk/krz.js';
import { joinPatches, nativeObjects } from '../kurzweil-k2000/disk/join.js';
import { build } from '../kurzweil-k2000/protocol.js';
import { sdsTransferSeconds, SDS_MAX_SAMPLES } from '../../core/midi/sds.js';
import { put32be, s32be, sleep } from '../../core/bits.js';
import { toBase64, fromBase64, newId, makePatch } from '../../core/mainlib/format.js';
import { categorize } from '../../core/mainlib/categories.js';
import { deviceTypes } from '../../core/mainlib/devicetypes.js';
import { writeWav } from '../../core/wav.js';
import { patchFromObject, dataPatch } from '../patches.js';
import { T, SIZE, readObject, objectForm, label, idOf, layersOf, tripleAt, zonesOf, extId, validId, put16, entryAt, HEAD, K } from './kurzweil-k2500-model.js';
import { songPatch } from './kurzweil-k2500-song.js';

export const TYPE_NAMES = {
  [T.PROGRAM]: 'Program', [T.SETUP]: 'Setup', [T.KEYMAP]: 'Keymap', [T.SAMPLE]: 'Sample', [T.STUDIO]: 'Studio', [T.PRESET]: 'FX Preset', [T.EFFECT]: 'Effect', [T.SONG]: 'Song',
  [T.INTONATION]: 'Intonation Table', [T.VELOCITY]: 'Velocity Map', [T.PRESSURE]: 'Pressure Map', [T.QA]: 'Quick Access Bank', [T.MASTER]: 'Master', [T.OLDSETUP]: 'K2000 setup',
};
export const typeText = (type) => TYPE_NAMES[type] ?? `Object type ${type}`;
export const keyOf = (type, id) => `${type}:${id}`;
/** A part of a sample with audio in RAM (or in the file): bits 4-6 of its flags; the units set 4 and 5, the K2000 6. */
export const hasAudio = (hd) => !!(hd.flags & 0x70) && hd.end >= hd.start;
const NO_ID = 199; // the first ID that is not in ROM is 200; below it a RAM object covers a ROM one

/** The stretches of audio a sample's parts use, overlapping ones as one: [{lo, hi, rate, headers}]. */
export function audioRanges(block) {
  const out = [];
  const all = block.headers.filter(hasAudio).map((hd) => ({ lo: Math.min(hd.start, hd.altStart, hd.loopStart), hi: Math.max(hd.end, hd.altStart, hd.loopStart), rate: hd.rate, headers: [hd.index] })).sort((a, b) => a.lo - b.lo);
  for (const r of all) { const last = out.at(-1); if (last && r.lo <= last.hi) { last.hi = Math.max(last.hi, r.hi); last.headers.push(...r.headers); } else out.push(r); }
  return out;
}

// ------------------------------------------------------------------ what an object uses
const paramsOf = (def, key) => def.objects.find((o) => o.key === key)?.params ?? [];
/** The parameters of a setup, a Quick Access bank, a program's KDFX part or a studio that name another object: [[param, its type]]. */
function links(def, type, d) {
  if (type === T.PROGRAM) return paramsOf(def, 'program').filter((p) => p.key === 'studio').map((p) => [p, T.STUDIO]);
  if (type === T.STUDIO) return paramsOf(def, 'studio').filter((p) => p.label === 'FX Preset').map((p) => [p, T.PRESET]);
  if (type === T.QA) { const ps = paramsOf(def, 'qa'); return ps.flatMap((p) => { const t = ps.find((x) => x.key === `${p.key}t`); return t ? [[p, t.get(d) === T.PROGRAM ? T.PROGRAM : T.SETUP]] : []; }); }
  if (type === T.SETUP) return paramsOf(def, 'setup').flatMap((p) => { const z = /^z(\d)\./.exec(p.key); return p.key === 'studio' ? [[p, T.STUDIO]] : z && p.label === 'Program' && Number(z[1]) <= zonesOf(d) ? [[p, T.PROGRAM]] : []; });
  return [];
}
const hasTriples = (d) => Array.from({ length: layersOf(d) }, (_, i) => tripleAt(d, i)).some(Boolean);

/** The objects of a file read by krz.js readKrz, with the IDs the unit shows (a file keeps 8-bit ones for some types). */
export const fileObjects = (krz) => ({ ...krz, objects: krz.objects.map((o) => ({ type: o.type, id: extId(o.type, o.id), name: o.name, data: o.data })) });

/**
 * What a file holds, for this unit: [{key, type, id, name, data (as in the file), d (as an editor object) or null, status 'ok' |
 * 'unsupported', issue, refs, deps (refs in the same file), audio}].
 */
export function describe(def, krz) {
  const editable = new Set(Object.keys(SIZE).map(Number)), { triples } = def;
  const items = krz.objects.map((o) => {
    const it = { key: keyOf(o.type, o.id), type: o.type, id: o.id, name: o.name, data: o.data, size: o.data.length, d: null, refs: [], status: 'ok', issue: null, audio: null };
    const no = (issue) => { it.status = 'unsupported'; it.issue = issue; };
    if (o.type === T.SAMPLE) {
      try {
        const b = new Soundblock(o.data, { id: o.id, name: o.name }), ranges = audioRanges(b), h0 = b.headers[0];
        if (!b.headers.length) throw new Error('no parts');
        it.audio = { ranges, words: ranges.reduce((n, r) => n + r.hi - r.lo + 1, 0), stereo: b.stereo, parts: b.headers.length, rate: h0.rate, seconds: Math.max(...b.headers.map((x) => x.seconds || 0)), romOnly: !ranges.length };
        if (ranges.some((r) => krz.sampleOffset + (r.hi + 1) * 2 > krz.size || r.lo < 0)) no('its audio is not in the file');
        else if (ranges.some((r) => r.hi - r.lo + 1 > SDS_MAX_SAMPLES)) no('longer than a Sample Dump can carry');
      } catch { no('damaged'); }
    } else if (o.type === T.MASTER) {
      it.d = readObject(T.MASTER, o.data); if (it.d) label(it.d, 'Master', o.id);
      no('the unit\'s own settings are not replaced from a file');
    } else if (o.type === T.OLDSETUP) no('a K2000 setup: only the unit itself converts these, when it loads the file from disk');
    else if (o.type === T.EFFECT && !def.objects.some((x) => x.key === 'effect')) no('for units without KDFX');
    else if (o.type !== T.SONG && !editable.has(o.type)) no('no object the unit takes over MIDI');
    else if (!validId(o.type, o.id)) no('an ID the unit does not have');
    else if (editable.has(o.type)) {
      it.d = readObject(o.type, o.data);
      if (!it.d) no('damaged, or not laid out as this unit\'s');
      else {
        label(it.d, o.name, o.id);
        if (o.type === T.PROGRAM) {
          it.refs = programKeymaps(objectForm(T.PROGRAM, it.d)).map((id) => keyOf(T.KEYMAP, id));
          if (!triples && hasTriples(it.d)) no('uses triples: for the K2600 and K2661');
        } else if (o.type === T.KEYMAP) it.refs = keymapSamples(o.data).map((id) => keyOf(T.SAMPLE, id));
        for (const [p, type] of links(def, o.type, it.d)) { const v = p.get(it.d); if (v > 0) it.refs.push(keyOf(type, v)); }
      }
    }
    return it;
  });
  const there = new Set(items.map((i) => i.key));
  for (const it of items) { it.refs = [...new Set(it.refs)]; it.deps = it.refs.filter((k) => there.has(k)); }
  return items;
}

/** An object in the form it is sent in, what it uses renumbered. d (changed here): the editor's form; to(type, id) -> the new ID, or undefined. */
function renumber(def, type, d, to) {
  for (const [p, t] of links(def, type, d)) { const v = p.get(d), n = to(t, v); if (n !== undefined && n !== v) p.set(d, n); }
  if (type === T.KEYMAP) for (let l = 0; l < K.LEVELS; l++) for (let k = 0; k < K.KEYS; k++) { const a = entryAt(l, k) + 3, n = to(T.SAMPLE, d[a] << 8 | d[a + 1]); if (n !== undefined) put16(d, a, n); }
  const data = objectForm(type, d);
  if (type === T.PROGRAM) for (const s of new Program(data).segments) if (s.tag === TAG.CAL) for (const f of [8, 12]) { const a = s.offset + f, n = to(T.KEYMAP, data[a] << 8 | data[a + 1]); if (n !== undefined) put16(data, a, n); }
  if (type === T.KEYMAP) { const n = to(T.SAMPLE, data[0] << 8 | data[1]); if (n !== undefined) put16(data, 0, n); }
  return data;
}

// ------------------------------------------------------------------ a plan
/**
 * What will be sent for the selected objects and everything they use. mode: 'keep' the IDs, 'bank': the same place in another
 * bank, 'free': the next free IDs. existing: Map type -> Set of IDs in RAM; rom: the unit's names by type and ID, not covered by 'free'. References inside the plan follow the new IDs.
 * Returns {steps [{item, type, id, newId, name, data, sample, replaces}], skipped, words, bytes, seconds}.
 */
export function plan(def, items, selected, { mode = 'keep', bank = 2, existing = new Map(), rom = {} } = {}) {
  const need = closure(items, selected), chosen = [], skipped = [], ids = new Map(), used = new Map();
  for (const it of items) if (need.has(it.key)) { if (it.status === 'ok') chosen.push(it); else skipped.push({ item: it, reason: it.issue }); }
  const taken = (type) => { if (!used.has(type)) used.set(type, new Set(existing.get(type) || [])); return used.get(type); };
  for (const it of [...chosen].sort((a, b) => a.type - b.type || a.id - b.id)) {
    let id = it.id;
    if (mode === 'bank' && validId(it.type, bank * 100 + (it.id % 100))) id = bank * 100 + (it.id % 100);
    if (mode === 'free') { id = NO_ID + 1; while (id <= 999 && (taken(it.type).has(id) || rom[it.type]?.[id] !== undefined || !validId(it.type, id))) id++; }
    if (id > 999) { skipped.push({ item: it, reason: 'no free ID' }); continue; }
    if (mode !== 'keep' && [...ids.entries()].some(([k, v]) => v === id && k.startsWith(`${it.type}:`))) { skipped.push({ item: it, reason: `ID ${id} is used twice` }); continue; }
    taken(it.type).add(id); ids.set(it.key, id);
  }
  const to = (type, id) => ids.get(keyOf(type, id));
  const steps = chosen.filter((it) => ids.has(it.key)).map((it) => {
    let data = it.data;
    if (it.d) data = renumber(def, it.type, Uint8Array.from(it.d), to);
    const newId = ids.get(it.key);
    return { item: it, type: it.type, id: it.id, newId, name: it.name.slice(0, 16), data, sample: !!it.audio && !it.audio.romOnly, replaces: !!existing.get(it.type)?.has(newId) };
  });
  const order = [T.SAMPLE, T.KEYMAP, T.PRESET, T.STUDIO, T.EFFECT, T.PROGRAM, T.SETUP, T.QA];
  const rank = (t) => { const i = order.indexOf(t); return i < 0 ? order.length : i; };
  steps.sort((a, b) => rank(a.type) - rank(b.type) || a.newId - b.newId);
  const words = steps.reduce((n, s) => n + (s.sample ? s.item.audio.words : 0), 0), bytes = steps.reduce((n, s) => n + s.data.length, 0);
  return { steps, skipped, words, bytes, seconds: sdsTransferSeconds(words) + bytes / 2600 + steps.length * 0.2 };
}

// ------------------------------------------------------------------ sending
const SETTLE = 60;
/**
 * Puts a sample object with its audio into the unit. tools: unitTools(); sds: an open transfer; pcm(range) -> Int16Array;
 * used: the sample IDs in use (spare ones are taken from 999 down). data: the object, or for audio of our own, one range a
 * channel, none: it is then made of what the unit made of them, with `root`.
 */
export async function putSample(tools, sds, { id, name, data, ranges, pcm, used = new Set(), replaces = false, loop = null, root = 60 }, progress = () => {}) {
  const { client } = tools, temps = [];
  const held = tools.g.client.hold, asking = async (fn) => { tools.g.client.hold = null; try { return await fn(); } finally { tools.g.client.hold = held; } };
  const total = ranges.reduce((n, r) => n + r.hi - r.lo + 1, 0);
  let done = 0;
  try {
    if (replaces) await asking(() => client.deleteObject(T.SAMPLE, id));
    for (const r of ranges) {
      let temp = 999;
      while ((used.has(temp) || temp === id || temps.some((t) => t.id === temp)) && temp >= 200) temp--;
      if (temp < 200) throw new Error('No sample ID is free.');
      const words = await pcm(r), count = r.hi - r.lo + 1;
      if (words.length !== count) throw new Error('The audio is not in the file.');
      temps.push({ id: temp, r });
      await tools.send(sds, temp, words, { sampleRate: r.rate || 44100, ...(loop || {}), onProgress: (f) => progress((done + f * count) / total) });
      done += count;
      await sleep(SETTLE);
      if (tools.cancelled) throw new Error('Cancelled');
      const info = await asking(() => client.dir(T.SAMPLE, temp));
      if (!info.size) throw new Error('The unit did not keep the audio. Is its sample memory full?');
    }
    await asking(async () => {
      const made = [];
      for (const t of temps) made.push((await client.readObject(T.SAMPLE, t.id)).data);
      const out = data ? Uint8Array.from(data) : joinParts(made, root), block = new Soundblock(out);
      temps.forEach((t, i) => {
        const hd = new Soundblock(made[i]).headers[0];
        if (!hd || hd.frames < t.r.hi - t.r.lo + 1) throw new Error('The unit kept only a part of the audio. Is its sample memory full?');
        for (const n of data ? t.r.headers : []) {
          const a = block.headers[n].offset;
          out[a + 1] = (out[a + 1] & 0x8f) | (hd.flags & 0x70); // the unit's own marks for audio in RAM
          for (const f of [8, 12, 16, 20]) put32be(out, a + f, s32be(out, a + f) + hd.start - t.r.lo);
        }
      });
      await client.writeObject(T.SAMPLE, id, name, out);
    });
  } finally {
    await sleep(SETTLE);
    for (const t of temps) { try { await asking(() => client.deleteObject(T.SAMPLE, t.id)); } catch { /* not made */ } }
  }
}

/** Sends a plan. krz: the file; on: {log(text, kind), progress(index, fraction, text)}. Returns {done, failed, cancelled}. */
export async function sendPlan(tools, sds, p, krz, { existing = new Map(), log = () => {}, progress = () => {} } = {}) {
  const res = { done: [], failed: [], cancelled: false }, used = new Set([...Object.keys(tools.names?.[T.SAMPLE] ?? {}).map(Number), ...(existing.get(T.SAMPLE) || []), ...p.steps.filter((s) => s.type === T.SAMPLE).map((s) => s.newId)]);
  const quiet = async (fn) => { const held = tools.g.client.hold; tools.g.client.hold = null; try { return await fn(); } finally { tools.g.client.hold = held; } };
  for (const [i, s] of p.steps.entries()) {
    const text = `${typeText(s.type)} ${s.newId} ${s.name}`;
    if (tools.cancelled) { res.cancelled = true; break; }
    progress(i, 0, text);
    try {
      if (s.sample) await putSample(tools, sds, { id: s.newId, name: s.name, data: s.data, ranges: s.item.audio.ranges, replaces: s.replaces, used, pcm: (r) => readAudio(krz, r.lo, r.hi - r.lo + 1) }, (f) => progress(i, f, text));
      else await quiet(() => tools.client.writeObject(s.type, s.newId, s.name, s.data));
      res.done.push(s); log(text, 'good');
    } catch (err) {
      if (tools.cancelled) { res.cancelled = true; break; }
      const why = tools.say(err.message);
      res.failed.push({ step: s, error: why }); log(`${text}: ${why}`, 'bad');
      if (s.sample) break; // the memory is full, or the connection is gone
    }
  }
  return res;
}

// ------------------------------------------------------------------ a sample or keymap of our own
/** Sets a part's root key: the highest pitch it can play at moves with it, as everywhere in the OS (root x 100 + the rate's cents). */
export function setRoot(data, at, root) { const v = (data[at + 4] << 8 | data[at + 5]) + (root - data[at]) * 100; data[at] = root; put16(data, at + 4, v); return data.slice(at, at + 6); }

/** One sample object out of one-part ones the unit made: two of them are a stereo pair. */
export function joinParts(made, root = 60) {
  const n = made.length, out = new Uint8Array(made[0].length + 32 * (n - 1));
  out.set(made[0].subarray(0, 12), 0); out[3] = n - 1; out[6] = n === 2 ? 1 : 0;
  made.forEach((d, i) => { const at = 12 + 32 * i; out.set(d.subarray(12, 44), at); for (const f of [24, 26]) put16(out, at + f, (d[12 + f] << 8 | d[13 + f]) + 32 * (n - 1 - i)); setRoot(out, at, root); });
  out.set(made[0].subarray(44), 12 + 32 * n); // the envelopes, which all parts share
  return out;
}

/**
 * A keymap that plays samples: [{id, root}] (root: MIDI key). how 'roots': each around its root key, tuned along the keyboard;
 * 'keys': one a key from `first` on, each at its own pitch. A keymap's first entry is MIDI key 12 (the unit's C 0).
 */
export function keymapFor(def, samples, { how = 'roots', first = 48 } = {}) {
  const d = def.objects.find((o) => o.key === 'keymap').init(), list = [...samples].sort((a, b) => a.root - b.root || a.id - b.id);
  d.fill(0, entryAt(0, 0), entryAt(0, 0) + K.TABLE * K.LEVELS); d[22] = 0xfe; // one table for all eight levels
  const at = (key) => {
    if (how === 'keys') { const s = samples[key - first]; return s ? [s, (s.root - key) * 100] : null; }
    let best = list[0];
    for (const s of list) if (Math.abs(s.root - key) < Math.abs(best.root - key)) best = s;
    return [best, 0];
  };
  for (let e = 0; e < K.KEYS; e++) {
    const x = at(e + 12), a = entryAt(0, e);
    if (!x) continue;
    put16(d, a, x[1]); put16(d, a + 3, x[0].id); d[a + 5] = 1;
  }
  put16(d, HEAD, samples[0]?.id ?? 0);
  return d;
}

// ------------------------------------------------------------------ Head Library
/** A sample's WAV and its reference: words: where it lies in the sample memory of the objects it came with. */
export function sampleFile(pcm, { rate, name, soundblock, lo, source = '', loop = null }) {
  const id = newId(), words = [lo, lo + pcm.length - 1];
  return { ref: { id, file: `samples/${id}.wav`, name, rate, soundblock, words }, file: { id, bytes: new Uint8Array(writeWav([pcm], rate, loop)), info: { name, rate, soundblock, words, source } } };
}
const objectsOf = (items) => items.map((o) => ({ type: o.type, id: o.id, name: o.name, data: toBase64(o.data) }));

/**
 * Head Library patches of a file's objects (describe()): each program as an editor patch that also keeps the keymaps, samples,
 * studio and presets it uses; then everything else, but not the keymaps and samples programs hold already.
 * samplesOf(item) -> [refs of its WAVs].
 */
export async function libraryPatches(entry, def, items, file, samplesOf = async () => []) {
  const out = [], held = new Set(), by = new Map(items.map((i) => [i.key, i]));
  const make = (it) => {
    const obj = def.objects.find((o) => it.d && TYPE_OF(o.key) === it.type), at = { file, slot: `${typeText(it.type)} ${it.id}` };
    if (obj) return patchFromObject(entry, def, obj, it.d, { name: it.name || at.slot, source: at });
    if (it.type === T.SONG) return songPatch(entry, { ...it, file });
    if (it.type === T.SAMPLE) {
      return makePatch({
        name: it.name || at.slot, kind: 'sample', device: { id: entry.id, maker: entry.maker, model: entry.model, types: deviceTypes(entry) }, category: categorize(it.name || ''), source: at,
        settings: { Sample: { ID: String(it.id), ...(it.audio ? { Parts: String(it.audio.parts), Rate: `${it.audio.rate} Hz`, Length: `${it.audio.seconds.toFixed(2)} s` } : {}) } }, native: { object: 'krz', objects: objectsOf([it]) },
      });
    }
    return dataPatch(entry, at.slot, [build.write(0, it.type, it.id, 0, it.name, it.data)], { name: it.name || at.slot, source: at, notes: it.issue || '' });
  };
  for (const it of items.filter((i) => i.type === T.PROGRAM)) {
    const p = make(it), parts = [...closure(items, [it.key])].filter((k) => k !== it.key).map((k) => by.get(k));
    if (parts.length) {
      p.native.objects = objectsOf([it, ...parts]);
      p.settings.Uses = Object.fromEntries(parts.map((x) => [`${typeText(x.type)} ${x.id}`, x.name]));
      for (const x of parts) { if (x.type === T.SAMPLE) p.samples.push(...await samplesOf(x)); if (x.type === T.KEYMAP || x.type === T.SAMPLE) held.add(x.key); }
    }
    out.push(p);
  }
  for (const it of items) {
    if (it.type === T.PROGRAM || held.has(it.key)) continue;
    const p = make(it), parts = it.type === T.KEYMAP ? it.deps.map((k) => by.get(k)).filter((x) => !held.has(x.key)) : [];
    if (it.type === T.SAMPLE) p.samples.push(...await samplesOf(it));
    if (parts.length) { p.native.objects = objectsOf([it, ...parts]); for (const x of parts) { held.add(x.key); p.samples.push(...await samplesOf(x)); } }
    out.push(p);
  }
  // samples a keymap further on holds were listed before it
  return out.filter((p) => !(p.kind === 'sample' && p.native?.objects && held.has(keyOf(p.native.objects[0].type, p.native.objects[0].id))));
}
const TYPES = { program: T.PROGRAM, setup: T.SETUP, keymap: T.KEYMAP, studio: T.STUDIO, preset: T.PRESET, effect: T.EFFECT, intonation: T.INTONATION, velocity: T.VELOCITY, pressure: T.PRESSURE, qa: T.QA, master: T.MASTER };
const TYPE_OF = (key) => TYPES[key];

/** The objects of a patch, for joinPatches: a patch saved on an editor page has its object only as the editor keeps it. */
function patchObjects(p) {
  const n = p.native || {};
  if (n.objects || !n.bytes || !TYPES[n.object]) return nativeObjects(p);
  const d = fromBase64(n.bytes);
  return [{ type: TYPES[n.object], id: idOf(d) || 200, name: p.name, data: objectForm(TYPES[n.object], d) }];
}

/** Head Library patches (of this unit or the K2000) as a file with the IDs the unit shows (join.js); getSample(id) -> {bytes} | null. */
export const fileFromPatches = (def, patches, getSample, name) => joinPatches(patches, getSample, name, {
  objectsOf: patchObjects,
  order: [T.KEYMAP, T.PRESET, T.STUDIO, T.PROGRAM, T.SETUP, T.QA],
  follow(o, to) {
    let changed = false;
    const d = readObject(o.type, o.data);
    if (!d) return o.data;
    label(d, o.name, o.id);
    const data = renumber(def, o.type, d, (type, id) => { const n = to(type, id); if (n !== undefined && n !== id) changed = true; return n; });
    return changed ? data : o.data;
  },
  followed: new Set([T.SAMPLE, T.KEYMAP, T.PRESET, T.STUDIO, T.PROGRAM, T.SETUP, T.QA]),
  loose: new Set([T.SONG]),
  typeText,
});
