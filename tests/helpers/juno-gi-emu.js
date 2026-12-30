// What the two emulator test files of the JUNO-Gi share: the unit's own OS 1.11 started in tools/roland/sn, with the editor's side of the cable.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readParam, writeParam } from '../../js/core/model/memmap.js';
import { parseDt1, addrToInt, intToAddr, rq1 } from '../../js/core/midi/roland.js';
import def, { _test as T, MODEL } from '../../js/devices/defs/roland-juno-gi.js';
import { step } from './random.js';

export const tool = new URL('../../tools/roland/sn/jgi.mjs', import.meta.url);
export const M = existsSync(tool) ? await import(tool) : null;
export const skip = !M?.haveJgi() && 'no image';
const MS = 66000; // instructions of the emulated CPU in a millisecond of its timers

export const obj = (k) => def.objects.find((o) => o.key === k);
export const par = (o, section, label, group) => { const p = o.params.find((x) => x.section === section && x.label === label && (!group || x.group === group)); assert.ok(p, `${o.key} ${section} ${label}`); return p; };
export const list = (m) => (typeof m[0] === 'number' ? [m] : m);
export const hex = (a) => intToAddr(a).map((x) => x.toString(16).padStart(2, '0')).join(' ');

/** A started unit with the editor's side of the cable: send(messages) with the editor's own pauses, api for an object's fetch and its slots. */
function power() {
  const u = M.bootGi({ cycles: 6e8 });
  u.ask(0x01000000, 1); // its first answer after the start comes late
  const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
  /** quiet: how long it is silent before the answer counts as complete; max: how long to wait for the first byte. */
  const raw = (m, quiet = 2e6, max = 3e7) => u.send(Array.from(m), quiet, max);
  const send = (msgs) => { for (const m of list(msgs)) { assert.equal(def.skipOnSend(m), null, 'a message the editor would hold back'); raw(m, 6e5); const gap = def.gapAfter(Uint8Array.from(m), ctx); if (gap) u.run(Math.min(gap, 100) * MS); } };
  const client = {
    request: async (bytes, { collect, complete }) => {
      await new Promise(setImmediate); // the emulator holds Node's event loop: let it report
      const got = []; let n = 0;
      for (let more = raw(bytes, 3e6), k = 0; ; more = raw([], 3e6), k++) {
        for (const m of more) { if (collect({ raw: Uint8Array.from(m) })) got.push(m); n++; }
        if (!complete || complete(got) || k > 20) break;
      }
      if (!n) throw new Error('no answer');
    },
  };
  const api = { g: { client, demo: true }, ctx, toast: () => {}, send };
  /** The blocks the unit answers a request with: [[address, bytes]]. */
  const ask = (a, size, quiet, max) => raw(rq1(MODEL, 0x10, intToAddr(a), size), quiet, max).map((m) => parseDt1(Uint8Array.from(m), MODEL)).filter((p) => p?.ok).map((p) => [addrToInt(p.addr), Array.from(p.data)]);
  const flash = u.m.flash, booted = () => `${flash.writes} ${flash.erases.length}`, before = booted();
  return { u, ctx, raw, send, api, ask, stored: () => booted() !== before };
}
let seed = 29;
export const rnd = (n) => { seed = step(seed); return (seed >> 8) % n; };
export const shown = (p, d) => { const q = p.dynamic ? { ...p, ...p.dynamic(d, { data: {} }) } : p; return q.hidden || q.readOnly ? null : q; };
export const pick = (q) => (q.options ? q.options[rnd(q.options.length)][0] : q.min + rnd(q.max - q.min + 1));
/** Every parameter somewhere in its range; effect and Modify Parameters in the range of their type. */
export function fill(o) {
  const d = o.init(), put = (p, q) => { writeParam(d, { ...q, dynamic: undefined }, pick(q)); p.after?.(d, readParam(d, p), {}); };
  for (const p of o.params.filter((x) => x.fx || x.picker || x.bank || x.program)) put(p, { ...p, ...p.dynamic?.(d, { data: {} }) });
  for (const p of o.params) { const q = !p.fx && !p.picker && !p.bank && !p.program && shown(p, d); if (q) put(p, q); }
  return d;
}
export function same(key, got, want, what) {
  const o = obj(key), bad = [], left = (i) => key === 'system' && (i < T.HELD.n || (i >= T.SIDES.at - T.SETUP && i < T.SIDES.at - T.SETUP + T.SIDES.n)); // bytes a whole send leaves out
  for (let i = 0; i < want.length && bad.length < 8; i++) if (!left(i) && got[i] !== want[i]) { const p = o.params.find((x) => i >= x.offset && i < x.offset + (x.nibbles || 1)); bad.push(`byte ${i} (${p ? `${p.section} ${p.group} ${p.label}` : 'kept'}): sent ${want[i]}, the unit has ${got[i]}`); }
  assert.deepEqual(bad, [], `${key}: ${what}`);
}
let unit = null;
export const on = () => (unit ??= power());
