// User units of Korg's logue instruments (own oscillators and effects) in the Head Library: patches of kind 'logue-unit'
// (intdocs/HEAD_LIBRARY.md). A unit is code, not a sound: it is never translated, auditioned or listed with the sounds.
//
//   patch.unit = { kind: 'osc' | 'mod' | 'delay' | 'reverb' | 'synth' | 'master' | 'fx', module, platforms: [ids of PLACES], made: one of them, name, dev, id (its
//     maker's numbers), version, api, size (bytes), params: [{ name, min, max, range (shown) }], key }
//   patch.native = { object: null, form: 'file', file: its name, unit: base64 }   a file, byte for byte
//                | { object: null, form: 'unit', unit: base64 }                    what an instrument sent, byte for byte
//
// One copy: two units with the same `key` are one entry, however they came (store.js sortUnits, used by addPatches). The key is
// made of what is the unit, so that a file and the same unit read back from an instrument have the same one:
//   first generation (prologue, minilogue xd, NTS-1): module, mark of the platform, API, maker, number, version, name, an oscillator's
//     settings, and the code. Left out: the ZIP around it and its manifest, the zeros after the code (132 in a unit that Korg's
//     software loaded, none in others), bytes behind the end of a name, the check sum of the transfer (it does not fit the unit);
//   second generation (drumlogue, NTS-1 mkII, NTS-3): the whole file, without zeros at its end.
// Another version, or the same version with other code, is another unit.
//
// Which instrument takes a unit (`takes` in PLACES), as the checks of the programs say (refused, refused2; docs/devices/korg-nts1.md):
//   the programs of the NTS-1 1.20 and the prologue 2.10 take the marks 1, 2 and 3: units of all three first-generation platforms (an
//   NTS-1 was found with 24 units made for the prologue among its 36);
//   the program of the minilogue xd was not read: its own units only; second generation: its own only (refused2 compares the platform).
// The library list and a file follow this one rule (unitOf asks takesPlatform). unit.made: the platform that a first-generation unit was
// made for, from the mark in its head: an instrument can hold units made for another. An instrument that a unit was read from is one of
// its platforms too. platforms[0] is where the kept bytes come from.

import { makePatch, toBase64, fromBase64, deviceRef } from './format.js';
import { deviceTypes } from './devicetypes.js';
import { getDevice } from '../../devices/registry.js';

export const LOGUE_KIND = 'logue-unit';
/** The endings of the files. */
export const LOGUE_FILE = /\.(prlgunit|mnlgxdunit|ntkdigunit|nts1mkiiunit|nts3unit|drmlgunit)$/i;
const FIRST = ['prologue', 'minilogue-xd', 'nutekt-digital'];
/** Platform -> its device, the ending of its files, and the page where its units are loaded. mark: first generation. */
export const PLACES = {
  prologue: { device: 'korg-prologue', file: '.prlgunit', mark: 1, page: 'units', takes: FIRST },
  'minilogue-xd': { device: 'korg-minilogue-xd', file: '.mnlgxdunit', mark: 2, page: 'units' },
  'nutekt-digital': { device: 'korg-nts-1', file: '.ntkdigunit', mark: 3, page: 'units', takes: FIRST },
  nts1mkii: { device: 'korg-nts-1-mkii', file: '.nts1mkiiunit', page: 'units' },
  nts3: { device: 'korg-nts-3', file: '.nts3unit', page: 'units' },
  drumlogue: { device: 'korg-drumlogue', file: '.drmlgunit', page: 'drive' },
};
export const UNIT_KINDS = { osc: 'Oscillator', mod: 'Mod effect', delay: 'Delay', reverb: 'Reverb', synth: 'Synth', master: 'Master effect', fx: 'Generic effect' };
const KIND_OF = { 1: 'mod', 2: 'delay', 3: 'reverb', 4: 'osc', 5: 'synth', 6: 'master', 7: 'fx' }, HEAD = 0x400;
export const modelOf = (platform) => getDevice(PLACES[platform]?.device)?.model ?? platform;

const u32 = (d, o) => (d[o] | d[o + 1] << 8 | d[o + 2] << 16 | d[o + 3] << 24) >>> 0;
/** 106 bits of hash (cyrb53 twice) and the length, as text. */
function hashOf(bytes) {
  const one = (seed) => {
    let a = 0xdeadbeef ^ seed, b = 0x41c6ce57 ^ seed;
    for (let i = 0; i < bytes.length; i++) { a = Math.imul(a ^ bytes[i], 2654435761); b = Math.imul(b ^ bytes[i], 1597334677); }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
  };
  return `${bytes.length.toString(36)}-${one(0)}-${one(0x5eed)}`;
}
const letters = (d, o, n) => { const l = [...d.subarray(o, o + n)], end = l.indexOf(0); return [...(end < 0 ? l : l.slice(0, end)), 0]; };

/** What makes a unit this unit (see above), as text. */
export function unitKey(platform, u) {
  if (!PLACES[platform]?.mark) { let n = u.length; while (n && !u[n - 1]) n--; return `2-${hashOf(u.subarray(0, n))}`; }
  const module = u[0] & 127, size = u32(u, HEAD - 4), n = module === 4 ? Math.min(6, u32(u, 32)) : 0, parts = [module, ...u.subarray(1, 5), ...u.subarray(6, 17), ...letters(u, 18, 14), n];
  for (let i = 0; i < n; i++) { const o = 36 + 16 * i; parts.push(u[o], u[o + 1], u[o + 2], ...letters(u, o + 3, 13)); }
  const code = u.subarray(HEAD, HEAD + size), all = new Uint8Array(parts.length + code.length); all.set(parts); all.set(code, parts.length); return `1-${hashOf(all)}`;
}

const maker = (v) => { const t = [v >>> 24, v >> 16 & 255, v >> 8 & 255, v & 255]; return t.every((c) => c > 32 && c < 127) ? String.fromCharCode(...t) : `0x${v.toString(16).toUpperCase()}`; };
const RANGE = { 0: (a, b) => `${a}% to ${b}%`, 1: (a, b) => `${a}% to ${b > 0 ? '+' : ''}${b}%`, 2: (a, b) => `${a + 1} to ${b + 1}` };
/** The platform that a whole unit was made for: the mark in its head (first generation), else the platform it is for. */
export const madeFor = (platform, u) => (PLACES[platform].mark ? Object.keys(PLACES).find((k) => PLACES[k].mark === u[1]) : null) ?? platform;
/** The metadata of a whole unit. */
async function describe(platform, u) {
  const place = PLACES[platform];
  if (place.mark) {
    const { headOf } = await import('../../devices/defs/korg-prologue-units.js'), h = headOf(u), module = u[0] & 127, s8 = (v) => (v << 24) >> 24, name = (o) => String.fromCharCode(...letters(u, o, 13).slice(0, -1)).trim();
    return {
      kind: KIND_OF[module] ?? 'other', module, platforms: [platform], made: madeFor(platform, u), name: h.name, dev: u32(u, 6), id: u32(u, 10), version: h.version, api: `${u[4]}.${u[3]}-${u[2]}`, size: u32(u, HEAD - 4),
      params: module === 4 ? Array.from({ length: Math.min(6, u32(u, 32)) }, (_, i) => { const o = 36 + 16 * i, a = s8(u[o]), b = s8(u[o + 1]); return { name: name(o + 3), min: a, max: b, range: (RANGE[u[o + 2]] ?? RANGE[2])(a, b) }; }) : [], key: unitKey(platform, u),
    };
  }
  const { readUnit2, shown2, PLATFORMS } = await import('../../devices/defs/korg-logue-units2.js'), h = readUnit2(u, PLATFORMS[platform])?.head;
  if (!h) return { kind: 'other', module: 0, platforms: [platform], name: '(no name)', dev: 0, id: 0, version: '', api: '', size: u.length, params: [], key: unitKey(platform, u) };
  return { kind: KIND_OF[h.module] ?? 'other', module: h.module, platforms: [platform], name: h.name, dev: h.dev, id: h.unit, version: h.version, api: h.apiText, size: u.length, params: h.params.filter((p) => p.name).map((p) => ({ name: p.name, min: p.min, max: p.max, range: `${shown2(p, p.min)} to ${shown2(p, p.max)}` })), key: unitKey(platform, u) };
}

/**
 * The library entry of a unit. platform: of PLACES; u: the whole unit as it lies in the instrument (first generation) or its file (second).
 * file: { name, bytes } when it came as a file, kept byte for byte; source: { file, slot }.
 */
export async function unitPatch(platform, u, { file = null, source = {} } = {}) {
  const place = PLACES[platform], entry = getDevice(place.device), unit = await describe(platform, Uint8Array.from(u));
  return Object.assign(makePatch({
    name: unit.name, kind: LOGUE_KIND, device: { ...deviceRef(entry), types: deviceTypes(entry) }, category: { id: LOGUE_KIND, label: 'Logue unit', source: 'none' }, source,
    settings: {
      Unit: { Type: UNIT_KINDS[unit.kind] ?? 'Unknown', 'Made for': modelOf(unit.made ?? platform), Version: unit.version, 'Developer ID': maker(unit.dev), 'Unit ID': maker(unit.id), 'API version': unit.api, Size: `${unit.size} bytes` },
      ...(unit.params.length ? { Settings: Object.fromEntries(unit.params.map((p, i) => [p.name || `Setting ${i + 1}`, p.range])) } : {}),
    },
    native: file ? { object: null, form: 'file', file: file.name, unit: toBase64(Uint8Array.from(file.bytes)) } : { object: null, form: 'unit', unit: toBase64(Uint8Array.from(u)) },
  }), { unit });
}

/** The functions for the files of a first-generation platform (korg-logue-units.js), without an instrument. */
async function filesOf(platform) {
  const { logueUnits } = await import('../../devices/defs/korg-logue-units.js'), { device, file, mark } = PLACES[platform];
  return logueUnits({ name: getDevice(device).model, product: 0, platform, mark, file, message: () => [] });
}
/**
 * A unit file of any logue instrument -> its library entry. A file that no instrument would take is refused with the reason: the checks
 * are those before a load.
 */
export async function readUnitFile(name, bytes, source = {}) {
  const b = Uint8Array.from(bytes), short = name.split('/').pop(), src = { file: name, ...source };
  if (b[0] === 0x50 && b[1] === 0x4b) {
    const { readZip } = await import('../disk/zip.js'), { BytesSource } = await import('../disk/source.js'), zip = await readZip(new BytesSource(b)), e = zip.entries.find((x) => x.name.split('/').pop() === 'manifest.json');
    if (!e) throw new Error('Not a user unit file: its manifest is missing.');
    let word; try { word = JSON.parse(new TextDecoder().decode(await zip.read(e))).header?.platform; } catch { throw new Error('The file is damaged.'); }
    if (!PLACES[word]?.mark) throw new Error('This unit is for an instrument that the library does not know.');
    const U = await filesOf(word), u = await U.unitOf(b), no = U.refused(u, u[0]); if (no) throw new Error(no);
    return unitPatch(word, u, { file: { name: short, bytes: b }, source: src });
  }
  const { PLATFORMS, readUnit2, refused2 } = await import('../../devices/defs/korg-logue-units2.js');
  // the platform lies at the same place in every head; the ending of the name says it when the head cannot be read
  const id = Object.keys(PLATFORMS).find((k) => readUnit2(b, PLATFORMS[k])?.head.platform === PLATFORMS[k].id) ?? Object.keys(PLATFORMS).find((k) => name.toLowerCase().endsWith(PLATFORMS[k].file)) ?? 'nts1mkii';
  const P = PLATFORMS[id], h = readUnit2(b, P)?.head, no = refused2(b, P, P.modules.includes(h?.module) ? h.module : P.modules[0]); if (no) throw new Error(no);
  return unitPatch(id, b, { file: { name: short, bytes: b }, source: src });
}

/** The bytes that were kept: { form: 'file' | 'unit', bytes }. */
export const keptUnit = (patch) => ({ form: patch.native.form, bytes: fromBase64(patch.native.unit) });
/** The whole unit of an entry, as `loadUnit` of an instrument takes it (with its own checks): a file goes through the checks of files first. */
export async function wholeUnit(patch) { const { form, bytes } = keptUnit(patch), at = patch.unit.platforms[0]; return form === 'file' && PLACES[at].mark ? (await filesOf(at)).unitOf(bytes) : bytes; }
/** An entry as a file { name, bytes }: the original one, or made from what the instrument sent. */
export async function unitFile(patch) {
  const { form, bytes } = keptUnit(patch); if (form === 'file') return { name: patch.native.file, bytes };
  const platform = patch.unit.platforms[0]; if (PLACES[platform].mark) return (await filesOf(platform)).fileOf(bytes);
  return { name: (patch.unit.name.replace(/["*/:<>?\\|]/g, '_').trim() || 'unit') + PLACES[platform].file, bytes };
}

/** Whether the instrument of a platform takes units and files of another one. */
export const takesPlatform = (platform, from) => (PLACES[platform].takes ?? [platform]).includes(from);
/** Whether the instrument of a platform takes a unit with this metadata. */
export const takesUnit = (platform, unit) => [unit.made, ...(unit.platforms ?? [])].some((p) => p && takesPlatform(platform, p));
/** The platform to name for a unit in a list. */
export const madeOf = (unit) => unit.made ?? unit.platforms[0];
/** The endings of the files that an instrument takes. */
export const fileEndings = (platform) => Object.keys(PLACES).filter((p) => takesPlatform(platform, p)).map((p) => PLACES[p].file);
/** The rows that fit a slot: of its kind, and taken by this platform. */
export const unitsFor = (rows, { kind, platform }) => rows.filter((r) => r.kind === LOGUE_KIND && r.unit?.kind === kind && takesUnit(platform, r.unit)).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }) || String(b.unit.version).localeCompare(String(a.unit.version), undefined, { numeric: true }));

/**
 * Registers units in the library, each once: a unit that is there already stays the only one. New ones go to the sub-library
 * "<model> user units" of their device, made when it is missing. -> { added, known, sub (its name) }
 */
export async function registerUnits(lib, patches) {
  const { keep, known } = await lib.sortUnits(patches), by = new Map(); let sub = '';
  for (const p of keep) { if (!by.has(p.device.id)) by.set(p.device.id, []); by.get(p.device.id).push(p); }
  for (const [id, list] of by) {
    const e = getDevice(id); sub = `${e.model} user units`;
    const at = lib.subs().find((s) => s.name === sub && (!s.device || s.device.id === id))?.id ?? await lib.createSub(sub, { device: deviceRef(e) });
    await lib.addPatches(at, list, []);
  }
  return { added: keep.length, known: known.length, sub };
}
/** Keeps one unit and proves that the library holds it: what is read back from there is this unit. Else an error. */
export async function keepUnit(lib, patch) {
  await registerUnits(lib, [patch]);
  const row = (await lib.allRows()).find((r) => r.unit?.key === patch.unit.key), there = row && await lib.getPatch(row.sub, row.id), platform = there?.unit.platforms[0];
  if (!there || unitKey(platform, await wholeUnit(there)) !== patch.unit.key) throw new Error('The library did not keep the unit.');
}
