// Korg M3: the pages, what they send and store, the demo unit, files, translators (tests/helpers/korg-m50-demo.js). The unit's own
// program: korg-m3-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test } from '../js/devices/defs/korg-m3.js';
import { writeShown, readParam } from '../js/core/model/memmap.js';
import { sealed, isSealed, readKge, writeKge, GE_SIZE, TEMPLATE_SIZE } from '../js/devices/defs/korg-m3-kge.js';
import { isRadias } from '../js/devices/defs/korg-m3-radias.js';
import { trimmed } from '../js/devices/defs/korg-m50-song.js';
import * as P from '../js/devices/defs/korg-m50-params.js';
import { demoTests } from './helpers/korg-m50-demo.js';

const { demo, obj, param, same } = demoTests(def, _test), { M, T, init, unit } = _test, kinds = (msgs) => msgs.map((m) => M.parse(Uint8Array.from(m)).fn);

test('messages: the header of the M3, and one of another unit is not its', () => {
  const m = M.request({ deviceId: 2 }, 'kit', 0, 5); assert.deepEqual([...m.slice(0, 5)], [0xf0, 0x42, 0x32, 0x75, 0x72]);
  assert.equal(def.recognise(Uint8Array.from(M.data({ deviceId: 0 }, 'kit', 0, 5, init.kit()))), true);
  for (const id of [0x74, 0x64, 0x00]) { const x = Uint8Array.from(M.data({ deviceId: 0 }, 'kit', 0, 5, init.kit())); x[3] = id; assert.equal(def.recognise(x), false); }
});

test('RADIAS programs: their own form in a message, no dump to a bank of the other kind of the demo unit', async () => {
  const u = demo(), o = obj('program'), d = init.radias(); assert.ok(isRadias(d)); assert.ok(!isRadias(init.program()));
  const [m] = o.slots.store(5, 9, u.ctx, d); assert.equal(m[5], 0x0e); assert.equal(m.length, 11 + Math.ceil(3672 * 8 / 7) ); assert.equal(o.slots.store(0, 9, u.ctx, init.program())[0][5], 0);
  same(M.parse(Uint8Array.from(m)).data.slice(0, 3672), d.slice(0, 3672)); u.send(o.slots.store(5, 9, u.ctx, d)); assert.equal(await o.slots.stored(u.api, 5, 9, d), true);
});

test('a new GE: a change message, then KARMA\'s own bytes come from the unit', async () => {
  const u = demo(), o = obj('program'), d = await o.fetch(u.api); u.ctx.data.program = d; u.api.g.objectData = u.ctx.data; unit.api = u.api;
  const p = o.params.find((x) => x.reread); assert.ok(p, 'the GE'); writeShown(d, p, 700, u.ctx); const first = o.sendParam(p, 700, d, u.ctx); assert.equal(kinds(first).at(-1), 0x41); u.send(first);
  await new Promise((ok) => setTimeout(ok, 600)); assert.equal(readParam(u.ctx.data.program, p), 700); same(u.ctx.data.program, u.state.edit.program);
});

test('user GEs: checksum, .KGE file, stored with their bank', async () => {
  const u = demo(), g = await _test.talk.readItem(u.api, 'ge', 2, 1); assert.equal(g.length, GE_SIZE); assert.ok(isSealed(g)); const x = Uint8Array.from(g); x[200] ^= 1; assert.ok(!isSealed(x)); assert.ok(isSealed(sealed(x)));
  u.send(M.data(u.ctx, 'ge', 2, 1, g)); assert.equal(u.back.at(-1).code, 0);
  const o = obj('ge'); P.putText(x, 0, 'Mine', 32); u.send(o.slots.store(7, 127, u.ctx, x)); assert.equal(await o.slots.stored(u.api, 7, 127, x), true); assert.deepEqual(u.state.kept.at(-1), ['ge', 7]);
  const f = await _test.more.test.readAll(u.api, [7], true), b = writeKge(f), back = readKge(b); assert.deepEqual([[...back.ges.keys()], back.templates.size], [[7], 4]); same(back.ges.get(7)[127], sealed(x)); same(writeKge(back), b);
  assert.equal(readKge(new Uint8Array(100)), null); assert.match(def.files.find((k) => k.ext === '.kge').identify(b, 'A.KGE').notes, /user GEs, 4 GE templates/); assert.equal(back.templates.get(0).length, TEMPLATE_SIZE);
});

test('names: every list reads its own', async () => {
  const u = demo();
  for (const o of def.objects.filter((x) => x.slots)) for (const [bank] of o.slots.banks.slice(0, 1)) {
    const names = [], s = o.slots; if (s.scanBank) await s.scanBank(u.api, bank, (i, t) => { names[i] = t; }); else for (let i = 0; i < 16; i++) names.push(await s.fetchName(u.api, bank, i));
    assert.ok(names.length && names.every((x) => typeof x === 'string') && names[0], `${o.key} ${names[0]}`);
  }
});

test('formant motions: Send stores them; no more than their length is compared; one that is too long is never sent', async () => {
  const u = demo(), o = obj('formant'); unit.formant = 3; const d = await o.fetch(u.api); u.ctx.data.formant = d; P.putText(d, 0, 'New name', 24); d[0x2fff] = 9;
  const out = o.sendAll.build(d, u.ctx); assert.deepEqual(kinds(out), [0x73, 0x76]); u.send(out[0]); assert.notEqual(P.text(await _test.talk.readItem(u.api, 'formant', 0, 3)), 'New name'); u.send(out[1]); assert.equal(await o.slots.stored(u.api, 0, 3, d), true);
  assert.equal(def.neverSend(Uint8Array.from(out[0])), null); d[0x18] = 1; assert.match(def.neverSend(Uint8Array.from(M.data(u.ctx, 'formant', 0, 3, d))), /longer than its place/);
});

test('global settings: only those of the audio inputs go alone, as the OS takes no others', () => {
  const u = demo(), o = obj('global'), d = init.global(); u.ctx.data.global = d; unit.mode = 6;
  for (const [g, l, x, n] of [['Basic', 'Key Transpose', 3, 0], ['Analog Input 1', 'Pan', 20, 1]]) { const p = param('global', g, l); writeShown(d, p, x, u.ctx); assert.equal(o.sendParam(p, x, d, u.ctx).length, n, l); }
});

test('songs loaded from a file on the unit come with room behind the notes: it is left out', () => {
  const s = init.song(), t = P.songAt(T).tracks - 4; s.fill(255, t + 0); const events = new Uint8Array(4864 + 16); events[0] = 1; events[8] = 3; s.set([0, 0, 0, 0], t);
  assert.equal(trimmed({ n: 0, data: s, events }).events.length, 16);
});
