// Waldorf Quantum and Iridium patches: the editor's data and the patch file (.qpat), read and written as OS 4.0.6 does it
// (docs/devices/waldorf-quantum.md). Pure functions.
//
// The data of a patch: a head, two layers (every setting of the shared table as a 32-bit float, then the texts), then the wavetables and
// sample maps the file carries. A place in a list counts in the table's own list, which holds the entries of every model.
//   0 'QPD1'   8 name 32   40 author 32   72 five attributes of 32   232 six lengths a layer: wavetable, then sample map, of oscillator 1-3

import { TABLE, LISTS, LIST_OF, DIFF } from './waldorf-quantum-data.js';

export const MAGIC = 0x0033ecb4;
export const VERSION = 15;
export const HEAD = 280;
const [SLOT, FILE_HEAD] = [68, 0x200];
const RES = 232;
const MARK = [0x51, 0x50, 0x44, 0x31];

// ------------------------------------------------------------------ the models
export const MODELS = ['quantum', 'iridium', 'keyboard', 'core'];
const HAS = { quantum: 0, iridium: 1, keyboard: 1, core: 2 };
/** The settings a model has, in the order of its files. */
export const tableOf = (model) => TABLE.filter((p) => p.only <= HAS[model]);
/** The places of a list a model has, in its order (null: all of them). */
export const placesOf = (p, model) => LIST_OF[p.listId]?.[model] ?? null;
export const defaultOf = (p, model) => DIFF[model]?.[p.key]?.d ?? p.def;
export const labelOf = (p, model) => DIFF[model]?.[p.key]?.l ?? p.label;

const KEPT = TABLE.filter((p) => p.scope <= 3); // the others are the unit's screen and settings: it does not read them from a patch
const FLOATS = KEPT.filter((p) => p.kind !== 't');
const TEXTS = KEPT.filter((p) => p.kind === 't');
const TEXT = 32;
export const LAYER = FLOATS.length * 4 + TEXTS.length * TEXT;
export const BODY = HEAD + 2 * LAYER;
export const byKey = new Map(TABLE.map((p) => [p.key, p]));
const place = new Map([...FLOATS.map((p, i) => [p.key, 4 * i]), ...TEXTS.map((p, i) => [p.key, 4 * FLOATS.length + TEXT * i])]);

const view = (d) => new DataView(d.buffer, d.byteOffset, d.byteLength);
/** Where a setting is; those of the whole patch are kept with the first layer. */
export const offsetOf = (key, layer = 0) => HEAD + (byKey.get(key).scope === 3 ? 0 : layer) * LAYER + place.get(key);
export const getF = (d, layer, key) => view(d).getFloat32(offsetOf(key, layer), true);
export const setF = (d, layer, key, v) => view(d).setFloat32(offsetOf(key, layer), v, true);
/** A list setting's place, a number in its list. */
export const getL = (d, layer, key) => Math.trunc(getF(d, layer, key) + 1e-4);
export const nameAt = (d, layer, key) => byKey.get(key).list[getL(d, layer, key)] ?? '';
export const setName = (d, layer, key, name) => { const i = byKey.get(key).list.indexOf(name); if (i < 0) throw new Error(`${key} has no ${name}`); setF(d, layer, key, i); };
/** The 32 bytes of a text setting (some are note or pad maps). */
export const getBytes = (d, layer, key) => { const o = offsetOf(key, layer); return d.subarray(o, o + TEXT); };
export const setBytes = (d, layer, key, b) => { const o = offsetOf(key, layer); d.fill(0, o, o + TEXT); d.set(Uint8Array.from(b).subarray(0, TEXT), o); };
export const latin = (b, o, n) => { let s = ''; for (let i = 0; i < n && b[o + i]; i++) s += String.fromCharCode(b[o + i]); return s; };
export const bytesOf = (s, n) => Uint8Array.from({ length: n }, (_, i) => (i < n - 1 && i < s.length ? s.charCodeAt(i) & 0xff : 0));
export const getText = (d, layer, key) => latin(getBytes(d, layer, key), 0, TEXT);
export const setText = (d, layer, key, s) => setBytes(d, layer, key, bytesOf(s, TEXT));

export const NAME = { at: 8, length: 32 };
export const AUTHOR = { at: 40, length: 32 };
export const ATTRIBUTE = (k) => ({ at: 72 + 32 * k, length: 32 });
export const headText = (d, f) => latin(d, f.at, f.length);
export const setHeadText = (d, f, s) => { d.set(bytesOf(s, f.length), f.at); };

/** Two layers in use: the unit writes the second one when the patch is not Single. */
export const twoLayers = (d) => getL(d, 0, 'TimbreMode') !== 0;

// ------------------------------------------------------------------ wavetables and sample maps
const resourceLength = (d, layer, k) => view(d).getUint32(RES + 4 * (6 * layer + k), true);
const resourceAt = (d, layer, k) => { let o = BODY; for (let i = 0; i < 6 * layer + k; i++) o += view(d).getUint32(RES + 4 * i, true); return o; };
/** kind 'wavetable' or 'map', osc 0-2: its bytes, or null. */
export function getResource(d, layer, kind, osc) {
  const k = (kind === 'map' ? 3 : 0) + osc;
  const n = resourceLength(d, layer, k);
  if (!n) return null;
  const o = resourceAt(d, layer, k);
  return d.subarray(o, o + n);
}
/** The data with another resource (null: none). New data: its length changes. */
export function withResource(d, layer, kind, osc, bytes) {
  const k = (kind === 'map' ? 3 : 0) + osc;
  const o = resourceAt(d, layer, k);
  const n = resourceLength(d, layer, k);
  const b = bytes || new Uint8Array(0);
  const out = new Uint8Array(d.length - n + b.length);
  out.set(d.subarray(0, o)); out.set(b, o); out.set(d.subarray(o + n), o + b.length);
  view(out).setUint32(RES + 4 * (6 * layer + k), b.length, true);
  return out;
}
/** Whether data is a patch of this editor, whole. */
export function isData(d) {
  if (!d || d.length < BODY || MARK.some((x, i) => d[i] !== x)) return false;
  let n = BODY;
  for (let i = 0; i < 12; i++) n += view(d).getUint32(RES + 4 * i, true);
  return n === d.length;
}

// ------------------------------------------------------------------ a new patch
export function initPatch(model) {
  const d = new Uint8Array(BODY);
  d.set(MARK);
  for (const layer of [0, 1]) initLayer(d, layer, model);
  setHeadText(d, NAME, 'Init');
  return d;
}
export function initLayer(d, layer, model) {
  for (const p of KEPT) {
    if (p.scope === 3 && layer) continue;
    if (p.kind === 't') setBytes(d, layer, p.key, p.bytes); else setF(d, layer, p.key, defaultOf(p, model));
  }
  return d;
}

// ------------------------------------------------------------------ reading a file
export const isPatchFile = (b) => b.length >= FILE_HEAD && view(b).getUint32(0, true) === MAGIC;

/** Where the pieces of a file are: [{version, count, slots, resources: [{type, at, length}], end}] a layer. */
export function partsOf(b) {
  if (!isPatchFile(b)) throw new Error('This is not a Quantum or Iridium patch file.');
  const v = view(b);
  const parts = [];
  for (let o = 0; o < b.length;) {
    if (o + FILE_HEAD > b.length || v.getUint32(o, true) !== MAGIC) throw new Error('The patch file is damaged: there is no layer where one should start.');
    const count = v.getUint16(o + 0xe8, true);
    const slots = o + FILE_HEAD;
    const body = slots + SLOT * count;
    let end = body;
    const resources = [];
    for (let k = 0; k < 16; k++) {
      const [type, at, length] = [0, 4, 8].map((x) => v.getUint32(o + 0xec + 12 * k + x, true));
      if (!type || !length) continue;
      resources.push({ type, at: body + at, length });
      end = Math.max(end, body + at + length);
    }
    if (end > b.length) throw new Error('The patch file is cut short.');
    parts.push({ at: o, version: v.getUint32(o + 4, true), count, slots, resources, end });
    o = end;
  }
  return parts;
}

// a file from before version 8 has one mix and one control for each effect place, whatever effect is in it; now each effect has its own
const FX_MIX = ['FXOffDryWet', 'TremoloDepth', 'PhaserDryWet', 'ChorusDryWet', 'FlangerDryWet', 'DelayDryWet', 'ReverbGain', 'EqMasterGain', 'DriveDryWet', 'CompressorThreshold'];
const FX_CONTROL = ['FXOffControl', 'TremoloSpeed', 'PhaserSpeed', 'ChorusDepth', 'FlangerDepth', 'DelayFeed', 'ReverbTime', 'EqFreqShift', 'DriveAmount', 'CompressorRatio'];
const OLD = {
  // envelope times to version 5 ran on another curve
  env: (x, v) => (v > 5 ? x : 1 + Math.log10((10 ** ((x - 1) * 3) - 0.001) / 3 + 0.001) / 3),
  plen: (x, v) => (v > 8 ? x : Math.fround(x * Math.fround(0.246231))),
  model: (x, v) => (v > 9 ? x : 5),
};
/** One layer of a file into the data. */
function readPart(b, part, d, layer, model, both) {
  const v = view(b);
  const loaded = new Set();
  const ver = part.version;
  const old = [];
  for (let i = 0; i < part.count; i++) {
    const o = part.slots + SLOT * i;
    const key = latin(b, o + 4, 32);
    const p = byKey.get(key);
    const value = v.getFloat32(o, true);
    if (!p) { if (/^FX[1-5](DryWet|Control)$/.test(key)) old.push([key, value]); continue; }
    if (p.scope > 3 || (p.scope === 2 && !both) || (p.scope === 3 && layer)) continue;
    if (p.kind === 't') setBytes(d, layer, key, b.subarray(o + 36, o + 68));
    else {
      let x = p.old ? OLD[p.old](value, ver) : value;
      if (p.kind === 'l') {
        const text = latin(b, o + 36, 32);
        const at = text ? p.list.indexOf(text) : -1;
        // a place without a text counts in the list of the unit that wrote it
        if (at >= 0) x = at;
        else { x = Math.max(0, Math.min(p.list.length - 1, Math.trunc(x + 1e-4))); x = placesOf(p, model)?.[x] ?? x; }
      }
      setF(d, layer, key, x);
    }
    loaded.add(key);
  }
  const F = (k) => getF(d, layer, k);
  const S = (k, x) => setF(d, layer, k, x);
  const missing = new Set(KEPT.filter((p) => !loaded.has(p.key) && !(p.scope === 3 && layer)).map((p) => p.key));
  const L = (k) => Math.trunc((missing.has(k) ? 0 : F(k)) + 1e-4);
  if (ver < 8) {
    for (const [key, value] of old) {
      const to = (key.endsWith('DryWet') ? FX_MIX : FX_CONTROL)[L(`FX${key[2]}Type`)];
      if (to) { S(to, value); missing.delete(to); }
    }
  }
  if (ver < 10) {
    for (const n of [1, 2, 3]) if (L(`Osc${n}Type`) === 1 && [4, 5].includes(L(`Osc${n}WaveformShape`))) {
      const up = Math.trunc(F(`Osc${n}CoarsePitch`) + 7);
      if (up < byKey.get(`Osc${n}CoarsePitch`).list.length) S(`Osc${n}CoarsePitch`, up);
    }
    missing.add('IRPadNotesMap');
  }
  if (ver < 12 && !(ver === 11 && loaded.has('AfterTouchDoPoly')) && L('DigiFormerType') === 1) S('DigiFormerColor', Math.trunc(F('DigiFormerColor') * 4 + 1e-4) * 0.2);
  const digital = ver > 8 && b[part.at + 0x1b4] >= 1 && b[part.at + 0x1b4] <= 3;
  if (ver < 14) S('DigiFormerLevel', F('DigiFormerLevel') / 2);
  if (digital) S('FilterDomain', 1);
  if (ver < 13) for (let n = 1; n <= 40; n++) if (nameAt(d, layer, `MatrixDst${n}`) === 'Seq Length') S(`MatrixAmount${n}`, (F(`MatrixAmount${n}`) + 0.5) * 0.5);
  for (const k of missing) {
    const p = byKey.get(k);
    if (p.scope === 2 && !both) continue;
    if (p.kind === 't') setBytes(d, layer, k, p.bytes); else setF(d, layer, k, p.old ? OLD[p.old](defaultOf(p, model), ver) : defaultOf(p, model));
  }
}

/** A patch file as the editor's data. */
export function decode(b, model = 'quantum') {
  const parts = partsOf(b);
  const [one] = parts;
  let d = initPatch(model);
  for (const f of [NAME, AUTHOR, ...[0, 1, 2, 3, 4].map(ATTRIBUTE)]) setHeadText(d, f, latin(b, f.at, 32));
  const both = one.version > 6 && (b[0x1ac] & 1) === 1 && parts.length > 1;
  parts.slice(0, both ? 2 : 1).forEach((part, layer) => readPart(b, part, d, layer, model, both));
  if (!both) setF(d, 0, 'TimbreMode', 0);
  else setF(d, 0, 'TimbreMode', Math.min(2, view(b).getUint16(0x1ae, true)));
  parts.slice(0, both ? 2 : 1).forEach((part, layer) => {
    for (const r of part.resources) if (r.type >= 1 && r.type <= 6) d = withResource(d, layer, r.type > 3 ? 'map' : 'wavetable', (r.type - 1) % 3, b.subarray(r.at, r.at + r.length));
  });
  return d;
}

// ------------------------------------------------------------------ writing a file
/** The wavetables and maps the unit keeps with a layer: those its oscillators play. */
export function resourcesUsed(d, layer) {
  const out = [];
  for (const n of [1, 2, 3]) {
    const type = nameAt(d, layer, `Osc${n}Type`);
    const table = byKey.get(`Osc${n}WavetableTable`);
    const kind = type === 'Wavetable' && getL(d, layer, table.key) === table.list.length - 1 ? 'wavetable' : ['Particle', 'Resonator'].includes(type) ? 'map' : null;
    const bytes = kind && getResource(d, layer, kind, n - 1);
    if (bytes) out.push({ type: (kind === 'map' ? 3 : 0) + n, bytes });
  }
  return out;
}
function writePart(d, layer, model) {
  // the Quantum keeps empty places for the CV settings of the Iridiums
  const table = model === 'quantum' ? TABLE.filter((p) => p.only < 2) : tableOf(model);
  const resources = resourcesUsed(d, layer);
  const body = FILE_HEAD + SLOT * table.length;
  const b = new Uint8Array(body + resources.reduce((n, r) => n + r.bytes.length, 0));
  const v = view(b);
  v.setUint32(0, MAGIC, true); v.setUint32(4, VERSION, true);
  b.set(d.subarray(NAME.at, NAME.at + 224), 8);
  v.setUint16(0xe8, table.length, true);
  let at = 0;
  resources.forEach((r, k) => {
    [r.type, at, r.bytes.length].forEach((x, i) => v.setUint32(0xec + 12 * k + 4 * i, x, true));
    b.set(r.bytes, body + at);
    at += r.bytes.length;
  });
  table.forEach((p, i) => {
    const o = FILE_HEAD + SLOT * i;
    if (p.only > HAS[model]) return;
    b.set(bytesOf(p.key, 32), o + 4);
    if (p.kind === 't') { b.set(p.scope <= 3 ? getBytes(d, layer, p.key) : p.bytes, o + 36); return; }
    const x = p.scope <= 3 ? getF(d, layer, p.key) : defaultOf(p, model);
    if (p.kind === 'f') { v.setFloat32(o, x, true); return; }
    const name = p.list[Math.trunc(x + 1e-4)] ?? '';
    const places = placesOf(p, model);
    // an entry this model has not goes by its name, and the unit takes the first place for it
    v.setFloat32(o, places ? Math.max(0, places.indexOf(Math.trunc(x + 1e-4))) : x, true);
    b.set(bytesOf(name, 32), o + 36);
  });
  return b;
}
/** The patch file, as the unit writes it. */
export function encode(d, model = 'quantum') {
  const mode = getL(d, 0, 'TimbreMode');
  const parts = (mode ? [0, 1] : [0]).map((layer) => writePart(d, layer, model));
  if (mode) for (const b of parts) { b[0x1ac] = 1; view(b).setUint16(0x1ae, mode, true); view(b).setUint32(0x1b0, parts[0].length, true); }
  const out = new Uint8Array(parts.reduce((n, b) => n + b.length, 0));
  parts.reduce((o, b) => { out.set(b, o); return o + b.length; }, 0);
  return out;
}

// ------------------------------------------------------------------ files opened, kept as they were
const sum = (d) => { let a = 0x811c9dc5, b = 0; for (let i = 0; i < d.length; i++) { a = Math.imul(a ^ d[i], 0x01000193) >>> 0; b = (b + d[i] * (i + 1)) >>> 0; } return `${d.length}:${a}:${b}`; };
const opened = new Map();
/** Decodes a file and remembers it: a patch saved without a change is the file it came from, byte for byte. */
export function open(b, model) {
  const d = decode(b, model);
  opened.set(sum(d), Uint8Array.from(b));
  while (opened.size > 12) opened.delete(opened.keys().next().value);
  return d;
}
export const save = (d, model) => { const was = opened.get(sum(d)); return was ? Uint8Array.from(was) : encode(d, model); };

export { LISTS };
