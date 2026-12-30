// What the two emulator test files of the INTEGRA-7 share: the unit's own OS 1.21 started in tools/roland/sn, with the editor's side of the cable.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readParam, writeParam } from '../../js/core/model/memmap.js';
import { parseDt1, addrToInt, intToAddr, rq1, dt1 } from '../../js/core/midi/roland.js';
import def, { _test as T, MODEL } from '../../js/devices/defs/roland-integra7.js';
import { step } from './random.js';

export const tool = new URL('../../tools/roland/sn/unit.mjs', import.meta.url);
export const M = existsSync(tool) ? await import(tool) : null;
export const skip = !(M?.haveImage('integra7')) && 'no image';
export const MS = 256000; // instructions of the emulated CPU in a millisecond

export const obj = (k) => def.objects.find((o) => o.key === k);
export const par = (o, section, label, group) => { const p = o.params.find((x) => x.section === section && x.label === label && (!group || x.group === group)); assert.ok(p, `${o.key} ${section} ${label}`); return p; };
export const list = (m) => (typeof m[0] === 'number' ? [m] : m);
export const A = (s) => addrToInt(s.split(' ').map((x) => parseInt(x, 16)));
export const hex = (a) => intToAddr(a).map((x) => x.toString(16).padStart(2, '0')).join(' ');

/** A started unit with the editor's side of the cable: send(messages) with the editor's own pauses, api for an object's fetch and its slots. */
export function power() {
  const u = M.boot('integra7');
  const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
  const raw = (m, quiet = 3e6) => u.send(Array.from(m), quiet);
  const send = (msgs) => { for (const m of list(msgs)) { assert.equal(def.skipOnSend(m), null, 'a message the editor would hold back'); raw(m); const gap = def.gapAfter(Uint8Array.from(m), ctx); if (gap) u.b.run(gap * MS); } };
  const client = { request: async (bytes, { collect }) => { for (const m of raw(bytes, 6e6)) collect({ raw: Uint8Array.from(m) }); } };
  const api = { g: { client, demo: true }, ctx, toast: () => {}, send };
  /** The blocks the unit answers a request with: [[address, bytes]]. */
  const ask = (a, size, quiet = 4e7) => raw(rq1(MODEL, 0x10, intToAddr(a), size), quiet).map((m) => parseDt1(Uint8Array.from(m), MODEL)).filter((p) => p?.ok).map((p) => [addrToInt(p.addr), Array.from(p.data)]);
  const count = () => u.b.flash.writes + u.b.flash.erases.length, booted = count(); // the OS touches its flash once while it starts
  return { u, ctx, raw, send, api, ask, flash: () => count() - booted };
}
let seed = 29;
export const rnd = (n) => { seed = step(seed); return (seed >> 8) % n; };
export const shown = (p, d) => { const q = p.dynamic ? { ...p, ...p.dynamic(d, { data: {} }) } : p; return q.hidden || q.readOnly ? null : q; };
export const pick = (q) => (q.options ? q.options[rnd(q.options.length)][0] : q.min + rnd(q.max - q.min + 1));
/** Every parameter somewhere in its range; effect parameters in the range of their type. */
export function fill(o) {
  const d = o.init();
  for (const p of o.params.filter((x) => x.fx || (x.picker && !x.bank))) { const opts = p.options ?? p.dynamic(d, { data: {} }).options; writeParam(d, { ...p, dynamic: undefined }, opts[rnd(opts.length)][0]); p.after?.(d, readParam(d, p), {}); }
  for (const p of o.params) {
    if (p.fx || p.picker || p.program) continue;
    const q = shown(p, d);
    if (q) { writeParam(d, { ...q, dynamic: undefined }, pick(q)); p.after?.(d, readParam(d, p), {}); } // after: as the page does
  }
  return d;
}
/** The bytes a whole send leaves out: the ones that load a studio set. */
export const selects = (key) => new Set(key === 'system' ? Array.from({ length: T.HELD.n }, (_, i) => i) : []);
/** The first part gets the bank's sound i, by the unit's own message. */
export const give = (x, kind, i = 0) => { T.reset(); x.send(T.selectMsgs(x.ctx, kind, T.BANKS[kind][0], i)); };
export function same(key, got, want, what) {
  const o = obj(key), skipped = selects(key), bad = [];
  for (let i = 0; i < want.length && bad.length < 8; i++) if (got[i] !== want[i] && !skipped.has(i)) { const p = o.params.find((x) => i >= x.offset && i < x.offset + (x.nibbles || 1)); bad.push(`byte ${i} (${p ? `${p.section} ${p.group} ${p.label}` : 'kept'}): sent ${want[i]}, the unit has ${got[i]}`); }
  assert.deepEqual(bad, [], `${key}: ${what}`);
}

let unit = null;
export const on = () => (unit ??= power());

