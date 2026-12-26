// The volca drum editor against the unit's own MIDI receiver (1.14) in an emulator: tools/korg/volca/machine.py.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { ignoresOthers } from './helpers/korg-wrong-header.js';
import def, { _test as T } from '../js/devices/defs/korg-volca-drum.js';
import * as V from '../js/devices/defs/korg-volca-drum-data.js';
import { volcaUnit, haveVolca, volcaWav, differs, dice, hex } from './helpers/korg-volca-unit.js';

const skip = haveVolca('drum') ? false : 'no image of the volca drum here', u8 = (l) => Uint8Array.from(l);
const unit = skip ? null : volcaUnit('drum'); after(() => unit?.end());
const same = (a, b, what) => assert.equal(differs(a, b), '', what);

test('every control change, as the unit and as the editor take it', { skip }, async () => {
  let n = 0;
  for (const quant of [0, 1]) {
    const d = V.initKit(); for (const p of V.upTo(6)) d[V.partAt(p) + 20] = quant;
    await unit.ask({ set: { kit: hex(d) } }); const mine = u8(d);
    for (const p of V.kitParams().filter((x) => x.offset !== V.partAt(0) + 20)) for (const v of [0, 1, 31, 63, 64, 65, 100, 126, 127]) {
      const m = V.kitMessage(mine, p.offset); m[2] = v; await unit.send([m]); V.takeCC(mine, m[0] & 15, m[1], v); n++;
      if (/quant$/.test(p.key)) { const back = [m[0], m[1], quant * 127]; await unit.send([back]); V.takeCC(mine, back[0] & 15, back[1], back[2]); }
      const got = await unit.get('kit'); same(mine, got, `${p.key} = ${v}`);
    }
  }
  assert.ok(n > 2000, String(n));
});
test('all 128 values of each kind of setting', { skip }, async () => {
  const d = V.initKit(); await unit.ask({ set: { kit: hex(d) } });
  for (const [ch, cc] of [[0, 14], [0, 17], [0, 29], [5, 47], [2, 10], [3, 53], [0, 116], [0, 117], [4, 103]]) for (let v = 0; v < 128; v++) { await unit.send([[0xb0 | ch, cc, v]]); V.takeCC(d, ch, cc, v); same(d, await unit.get('kit'), `${cc} = ${v}`); }
});
test('a whole kit as control changes comes within one step', { skip }, async () => {
  const r = dice(7), ps = V.kitParams();
  for (let i = 0; i < 12; i++) {
    const d = V.initKit(); for (const p of ps) { const lo = p.min ?? 0, hi = p.options ? p.options.length - 1 : p.max ?? 255, v = lo + r(hi - lo + 1); if (p.set) p.set(d, v); else d[p.offset] = v & 255; }
    await unit.ask({ set: { kit: hex(V.initKit()) } }); await unit.send(V.kitMessages(d)); const got = await unit.get('kit'), s8 = (v) => (v << 24) >> 24;
    for (const p of ps) { const signed = p.signed, a = p.get ? p.get(d) : signed ? s8(d[p.offset]) : d[p.offset], b = p.get ? p.get(got) : signed ? s8(got[p.offset]) : got[p.offset]; assert.ok(Math.abs(a - b) <= (p.options ? 0 : 2), `${p.key}: ${a}, the unit has ${b}`); }
  }
});
test('kits and programs into all 16 memories, and selected', { skip }, async () => {
  const r = dice(3), kits = [], programs = [];
  for (const n of V.upTo(16)) {
    const k = V.initKit(); for (let o = 8; o < 0xcc; o++) k[o] = r(256); const p = V.initProgram(n); p[5] = 15 - n;
    for (const x of V.programParams()) { if (x.key === 'kit' || r(3)) continue; const lo = x.min ?? 0, hi = x.options ? x.options.length - 1 : x.max; const v = lo + r(hi - lo + 1); if (x.set) x.set(p, v); else p[x.offset] = v; }
    kits.push(k); programs.push(p); await unit.send([V.msg.kit(n, k), V.msg.program(n, p)]);
  }
  const [ks, ps] = await unit.get('kits', 'programs'); V.upTo(16).forEach((n) => { same(kits[n], ks.subarray(n * V.KIT), `kit ${n + 1}`); same(programs[n], ps.subarray(n * V.PROGRAM), `program ${n + 1}`); });
  for (const n of [0, 5, 15]) { await unit.send([[0xc0, n]]); const [k, p] = await unit.get('kit', 'program'); same(programs[n], p, `program ${n + 1} selected`); same(kits[15 - n], k, 'its kit'); }
});
test('what the editor does not send changes nothing; damaged dumps are held back', { skip }, async () => {
  const good = V.msg.kit(3, V.initKit()), before = await unit.get('kits');
  await unit.send([[0xf0, 0x42, 0x30, 0, 1, 0x51, 0x4d, ...good.slice(7)]]); same(before, await unit.get('kits'), 'another model');
  for (const b of [good.slice(0, -4), [0xf0, 0x42, 0x30, 0, 1, 0x50, 0x0e, 0xf7], [0xf0, 0x7e, 0x7f, 6, 1, 0xf7], [0xf0, 0x42, 0x50, 0, 0, 0xf7]]) assert.equal(typeof def.skipOnSend(b), 'string');
  assert.equal(def.skipOnSend(good), null); assert.equal(def.skipOnSend([0xb0, 14, 1]), null);
});
test('the factory kits and programs from the update sound', { skip: volcaWav('drum') ? skip : 'no update here' }, async () => {
  const w = await V.firmware.open(volcaWav('drum')); assert.equal(w?.length, 16 * (V.KIT + V.PROGRAM));
  const fresh = volcaUnit('drum'); try { const [k, p] = await fresh.get('kits', 'programs'); same(k, w, 'kits'); same(p, w.subarray(k.length), 'programs'); } finally { fresh.end(); }
  for (const n of V.upTo(16)) { const p = w.slice(16 * V.KIT + n * V.PROGRAM, 16 * V.KIT + (n + 1) * V.PROGRAM), copy = u8(p); for (const x of V.programParams()) { const v = x.get ? x.get(copy) : copy[x.offset]; if (x.set) x.set(copy, v); else copy[x.offset] = v; } same(p, copy, `program ${n + 1} rewritten by the editor`); }
});
test('another maker, model or channel in the header is ignored', { skip }, async () => {
  const k = Uint8Array.from(V.initKit()); k[0] = k[0] === 65 ? 66 : 65;
  await ignoresOthers({ write: V.msg.kit(3, k), send: async (m) => Buffer.from((await unit.send([m])).said ?? '', 'hex'), memory: () => unit.get('kits') });
});
