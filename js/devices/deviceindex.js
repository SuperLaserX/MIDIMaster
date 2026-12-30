// What each editor's definition accepts, without loading the definition: 740 definitions are 54 MB of script and took
// 42 s and 2 GB of memory in Chrome when the Head Library loaded them all to say where one patch can go (2026-12-25).
//
// The table is device-index-data.js, written by `node tools/device_index.mjs` from the definitions themselves; the test
// tests/device-index.test.js compares it with them. A definition without a row (a new editor) is loaded instead, so
// nothing is missing while the table is behind.
//
// A row: { n: [device ids whose patches it takes as they are], o: [[key, label, kinds or 0, flags, shared kind or 0]],
//   f: [[file kind, label]] with a Head Library action, s: [maker key], m: [model keys], a: 1 when its messages
//   could not be put into keys (it is always loaded), r: the endings of its files, or 1 }
//   flags: 1 fromCommon, 2 fromNative

import { kindsOf, ownKind, sharedKindOf } from './patches.js';

const hex = (b) => b.toString(16).padStart(2, '0');
/** The maker of a message as a key: '41', '00 20 33'. */
export const makerKey = (m, at = 1) => (m[at] === 0 ? `${hex(0)} ${hex(m[at + 1] ?? 0)} ${hex(m[at + 2] ?? 0)}` : hex(m[at] ?? 0xf7));
/** Where the byte with the model or family is, counted from the maker, for the makers that keep it at one place. */
const MODEL_AT = { '01': [1, 1], '07': [2, 1], '0f': [1, 2], 18: [1, 1], 33: [2, 1], '3e': [1, 1], '00 00 0e': [3, 1] };
/** Maker and model of a message ('41:0064', '42:3:58'); the maker alone where the model has no fixed place. */
export function modelKey(m, at = 1) {
  const maker = makerKey(m, at), part = (a, n) => [...m.slice(at + a, at + a + n)].map(hex).join('');
  if (MODEL_AT[maker]) return `${maker}:${part(...MODEL_AT[maker])}`;
  // the device ID, then one byte after any zeros
  if (maker === '41') { let n = 1; while (m[at + 1 + n] === 0 && n < 4) n++; return `41:${part(2, n)}`; }
  // the kind of message and the channel, then the model: one byte, or three from a zero on
  if (maker === '42') return `42:${m[at + 1] >> 4}:${part(2, m[at + 2] === 0 ? 3 : 1)}`;
  // the kind of message and the channel, then a format: 7e has the unit's name in the data, 7f two model bytes
  if (maker === '43') return `43:${m[at + 1] >> 4}:${part(2, 1)}${m[at + 2] === 0x7e ? part(5, 10) : m[at + 2] === 0x7f ? part(3, 2) : ''}`;
  return maker;
}

/** The row of a definition. sysexOf(def): its maker and model keys (tools/device_index.mjs), or null when it reads none. */
export function rowOf(def, sysexOf = () => null) {
  const row = {};
  if (def.deviceIds?.length) row.n = def.deviceIds;
  row.o = (def.objects ?? []).map((o) => [o.key, typeof o.label === 'string' ? o.label : o.key, o.patchKinds ?? 0, (o.fromCommon ? 1 : 0) + (o.fromNative ? 2 : 0), sharedKindOf(o) ?? 0]);
  const files = (def.files ?? []).filter((k) => (k.actions || []).some((a) => a.headLibrary));
  if (files.length) row.f = files.map((k) => [k.kind, k.label]);
  const s = def.recognise ? sysexOf(def) : null;
  if (s?.makers.length) { row.s = s.makers; row.m = s.models; } else if (s) row.a = 1;
  if (def.readFile) row.r = [...new Set((def.files ?? []).flatMap((f) => String(f.accept ?? '').toLowerCase().split(',').map((x) => x.trim()).filter((x) => x.startsWith('.'))))].join() || 1;
  return row;
}

/** What loadMode (patches.js) asks of an object, from a row or from the object itself. */
export const traitsOfRow = ([key, label, kinds, flags, as], all = []) => ({ key, label, kinds: kindsOf({ key, patchKinds: kinds || undefined }), own: (kind) => ownKind({ key, patchKinds: kinds || undefined }, kind, all.map((o) => o[0])), common: !!(flags & 1), native: !!(flags & 2), as: as || null });

let table = null;
/** The table: {id: row}. */
export const deviceIndex = async () => (table ??= (await import('./device-index-data.js')).DEVICE_INDEX);
/** For the tests: another table (null: the file's). */
export const setDeviceIndex = (t) => { table = t; };
