// Nord Drum 3P: layout, messages, controllers, reads and stores through the simulator, files, translators (to the Nord
// Drum 2 as well), and the maker's factory banks where they are at hand. The unit's OS is scrambled: nothing here runs it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, { D } from '../js/devices/defs/clavia-norddrum3p.js';
import def2, { D as D2 } from '../js/devices/defs/clavia-norddrum2.js';
import * as S from '../js/devices/defs/clavia-nord-sysex.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';

const [P] = def.objects, [P2] = def2.objects, ctx = { channel: 9, data: {}, deviceId: 0x7f };
const par = (k) => { const p = P.params.find((x) => x.key === k); assert.ok(p, k); return p; };
const view = (p, d) => ({ ...p, ...(p.dynamic?.(d) || {}) });
const shown = (k, d) => { const p = view(par(k), d); return p.hidden ? null : p.options ? p.options.find(([v]) => v === readParam(d, p))?.[1] : formatParam(p, readParam(d, p)); };
function open() {
  const sim = def.simulate(), handle = (m) => sim.handle(Array.from(m)) || [];
  const api = {
    ctx, send: (out) => { for (const m of Array.isArray(out[0]) ? out : [out]) handle(m); },
    request: async (bytes, match, take) => { const r = handle(bytes).find(match); if (!r) throw new Error('No reply'); return take(r); },
  };
  return { sim, api, handle };
}

test('the values do not overlap, and every one has a control that reaches both ends', () => {
  const used = new Uint8Array(D.SIZE * 8);
  for (const f of Object.values(D.FIELDS)) for (let i = 0; i < f.bits; i++) { assert.equal(used[f.at + i], 0, f.id); used[f.at + i] = 1; }
  assert.equal(D.SIZE, 245); assert.equal(P.params.length, Object.keys(D.FIELDS).length);
  for (const p of P.params) for (const end of ['min', 'max']) { const d = P.init(), v = p.options ? p.options.map(([x]) => x).at(end === 'min' ? 0 : -1) : paramRange(p)[end]; writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} = ${v}`); }
  const groups = new Set(P.layout.map((l) => l.group)); for (const p of P.params) assert.ok(groups.has(p.group), p.group);
});

test('shown values', () => {
  const d = P.init(), set = (k, v) => writeParam(d, par(k), v);
  assert.equal(shown('pitch1', d), '60.0'); assert.equal(shown('pan1', d), 'C'); set('pan1', 0); assert.equal(shown('pan1', d), 'L9'); set('gain1', 0); assert.equal(shown('gain1', d), '-9'); set('rcol', 18); assert.equal(shown('rcol', d), '+9');
  assert.equal(shown('rtype', d), 'ti Tiled Room'); set('rtype', 9); assert.equal(shown('rtype', d), 'ha Hall');
  set('tmode1', 4); assert.equal(shown('tmode1', d), 'P'); set('nmode1', 4); assert.equal(shown('nmode1', d), 'G'); set('tmode1', 55); assert.equal(shown('tmode1', d), '50 for soft strikes'); set('cty1', 11); assert.equal(shown('cty1', d), 'C3');
  assert.equal(shown('freq1', d), null); set('wave1', 2); assert.notEqual(shown('freq1', d), null); assert.match(shown('wave1', d), /^2 /);
});

test('live edits: focus and controller; every value comes back from its number; the wave waits for a store', () => {
  const d = P.init(), set = (k, v) => { writeParam(d, par(k), v); return P.sendParam(par(k), v, d, ctx); };
  assert.equal(set('rcol', 3).length, 1); assert.equal(set('rcol', 3)[0][1], 13); assert.deepEqual(set('pitch6', 137).map((x) => x[1]), [70, 63, 31]); assert.deepEqual(set('wave1', 5), []);
  assert.equal(D.applyController(d, {}, 12, 0), true); assert.equal(D.read(d, 'rtype'), 1); // the first reverb type is number 1
  for (const [k, f] of Object.entries(D.FIELDS)) {
    if (f.cc == null || (k !== f.id && !k.endsWith('1'))) continue;
    const c = k === f.id ? null : 0, lo = k === 'rtype' ? 1 : 0, top = k === 'fb' ? 20 : f.max;
    for (let v = lo; v <= top; v++) {
      const st = {}, e = P.init(); let hit = false;
      for (const x of D.controls(9, f, c, v)) { assert.ok(x[2] >= 0 && x[2] < 128); hit = D.applyController(e, st, x[1], x[2]) || hit; }
      assert.ok(hit); assert.equal(D.read(e, k), v, `${k} ${v}`);
    }
  }
  const u = open(), e = P.init(); for (let c = 1; c <= 6; c++) D.write(e, `wave${c}`, D.read(u.sim.state.edit, `wave${c}`)); // the waves have no controller here
  D.write(e, 'dist6', 30); D.write(e, 'fb', 7); u.api.send(P.sendAll.build(e, ctx)); assert.deepEqual(u.sim.state.edit, e);
});

test('messages, reading and storing, a dump with another head', async () => {
  assert.deepEqual(D.ask(57).slice(0, 9), [0xf0, 0x33, 0x7f, 0x7f, 8, 5, 7, 0x41, 7]);
  const u = open(), d = P.init(); D.write(d, 'dist5', 33); d[3] = 0x5a; // a bit without a known use
  const m = D.encodeStored(199, d); assert.equal(m.length, 295); assert.deepEqual(m.slice(4, 10), [8, 5, 8, 0x43, 49, 1]); assert.deepEqual(D.decode(m), d);
  const w = def.awaitOnSend(m); let a = u.handle(m)[0]; assert.ok(w.answer(a) && w.ok(a)); assert.deepEqual(await P.slots.fetch(u.api, 3, 49), d); assert.equal(await P.slots.stored(u.api, 3, 49, d), true);
  u.sim.state.protect = true; [a] = u.handle(m); assert.ok(w.answer(a) && !w.ok(a)); assert.match(def.describe(a), /protected/);
  assert.deepEqual(P.slots.recall(3, 49, ctx), [[0xb9, 32, 3], [0xb9, 0, 0], [0xc9, 49]]); assert.equal(P.slots.slotLabel(3, 49), 'D.50');
  const panel = S.message(0x7f, 0x7f, 8, 12, [1, ...m.slice(10, -2)], 5); assert.deepEqual(P.receive(panel, P.init(), ctx), d); assert.equal(P.receive(m, P.init(), ctx), null);
});

test('files: items, what a send replaces, damaged and foreign dumps', () => {
  const u = open(), msgs = def.fullDump.flatMap((s) => u.handle(s.bytes(ctx)).filter(s.accept)); assert.equal(msgs.length, 200); assert.equal(new Set(def.fullDump.map((s) => s.entry)).size, 4);
  assert.equal(def.libraryItems(msgs)[51].label, 'Kit B.02'); assert.match(def.sendQuestion(msgs).text, /200 kits/); assert.equal(def.describe(msgs[0]), 'Nord Drum 3P kit A.01');
  const bad = Array.from(msgs[1]); bad[40] ^= 1; assert.equal(def.recognise(bad), false);
  assert.equal(def2.recognise(msgs[0]), false); assert.equal(def.recognise(D2.encodeStored(0, D2.init())), false); // the two Drums do not take each other's dumps
});

test('translators: exact within the model, close through the shared one and to the Nord Drum 2 and back', () => {
  const u = open(), d = D.decode(u.handle(D.ask(4))[0]), c = P.toCommon(d); assert.equal(c.notes.length, 6); assert.deepEqual(P.fromCommon(c, P.init()).data, d);
  const two = P2.fromCommon(P.toCommon(d), P2.init()).data; assert.equal(D2.read(two, 'pitch1'), D.read(d, 'pitch1')); assert.equal(D2.read(two, 'wave1'), D.read(d, 'wave1'));
  const b = P.fromCommon(P2.toCommon(two), P.init()).data;
  for (const k of ['wave1', 'pitch1', 'dec1', 'btime1', 'ffreq3', 'ftype3', 'ndec4', 'mute4', 'pan5', 'level6']) assert.ok(Math.abs(D.read(b, k) - D.read(d, k)) <= 1, `${k} ${D.read(b, k)} ${D.read(d, k)}`);
});

const BANKS = new URL('../re/clavia/docs/newer/drum/x_nd3banks/', import.meta.url);
test('the maker\'s 200 factory kits: whole, in range, round trip', { skip: !fs.existsSync(BANKS) && 'no factory banks here' }, () => {
  let n = 0;
  for (const name of fs.readdirSync(BANKS)) {
    const b = fs.readFileSync(new URL(encodeURIComponent(name), BANKS));
    for (let i = b.indexOf('CBIN'); i >= 0; i = b.indexOf('CBIN', i + 4)) {
      const d = new Uint8Array(b.subarray(i + 24, i + 24 + D.SIZE)); n++;
      for (const [k, f] of Object.entries(D.FIELDS)) assert.ok(D.read(d, k) <= f.max, `${name} ${k}`);
      for (const p of P.params) if (p.options) assert.ok(p.options.some(([v]) => v === readParam(d, p)), `${name} ${p.key} ${readParam(d, p)}`);
      assert.deepEqual(D.decode(D.encodeStored(n - 1, d)), d);
    }
  }
  assert.equal(n, 200);
});
