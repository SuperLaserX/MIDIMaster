// The editor against the own programs of the CA97 and CA67 (kawai-ca97.js): request, wrong messages, files, panel.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import ca97 from '../js/devices/defs/kawai-ca97.js';
import ca67 from '../js/devices/defs/kawai-ca67.js';
import * as F from '../js/devices/defs/kawai-ca97-data.js';
import * as P from '../js/devices/defs/kawai-ca97-params.js';
import { MODELS, any, differ, editor, hidden, places, put, skip, unit, upTo } from './helpers/kawai-ca97.js';
const DEFS = { ca97, ca67 }, both = (what, f) => { for (const [name, key] of MODELS) test(`${key}: ${what}`, { skip }, async () => { const u = await unit(name), M = F.MODELS[key], list = DEFS[key]._test.PARAMS; try { await f({ u, M, list, def: DEFS[key], sound: DEFS[key].objects[0], by: (k) => list.find((p) => p.key === k) }); } finally { u.close(); } }); };

both('everything sent together arrives, and is read back whole', async ({ u, M, list, sound, by }) => {
  for (const seed of upTo(12)) {
    const d = any(list, M, 20 + seed); put(by('mode'), d, seed % 4); put(by('multi'), d, (seed >> 2) % 3); d[by('minTouch').offset] = 1 + seed; await u.paced(sound.sendAll.build(d, {}), 200); const got = await u.state();
    assert.deepEqual(differ(d, got, list.filter((p) => p.msg && !hidden(p, d))), [], `seed ${seed}`);
    const { api } = editor(u), read = await sound.fetch(api); assert.deepEqual(differ(read, d, list.filter((p) => p.item !== undefined || p.block)), []); assert.deepEqual([...read.slice(F.R + 0x1c, F.R + 0x9c)], [...d.slice(F.R + 0x1c, F.R + 0x9c)]); assert.equal(read[F.S + 1], F.UNKNOWN);
  }
  const before = await u.state(); await u.paced(P.all(list, P.forget(before)), 200); assert.deepEqual(places(before, await u.state()), [], 'what is "?" is not sent, and what was read changes nothing');
});
both('a wrong header, channel or value changes nothing', async ({ u, list }) => {
  const was = await u.state(), all = P.all(list, any(list, F.MODELS.ca97, 5)).filter((b) => b[0] === 0xf0), turn = (i, v) => all.map((b) => { const o = [...b]; o[i] = v; return o; });
  for (const msgs of [turn(1, 0x41), turn(2, 5), turn(3, 0x20), turn(4, 9), turn(5, 3)]) { assert.deepEqual(await u.paced(msgs, 100), []); assert.deepEqual(places(was, await u.state()), []); }
  await u.send([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0x0b, 0x0d, 0x0f, 0x11, 0x12, 0x15, 0x16].map((i) => [0xf0, 0x40, 0x7f, 0x10, 8, 2, 0x50, i, 0x7f, 0x20, 0, 0xf7]), 100); assert.deepEqual(places(was, await u.state()), []);
});
both('files: its own writer and reader, those of the other model, and the startup setting', async ({ u, M, list }) => {
  const own = Uint8Array.from((await u.ask('store', { kind: 3 })).bytes), got = F.readFile(own, M), other = Object.values(F.MODELS).find((m) => m !== M); assert.equal(got.kind, 3); assert.equal(got.model, M); assert.deepEqual(F.writeFile(3, got.list, M), own, 'the same file');
  const one = Uint8Array.from((await u.ask('store', { kind: 6, n: 4 })).bytes); assert.deepEqual(F.writeFile(6, [got.list[4]], M), one);
  const all = upTo(16).map((i) => any(list, M, 40 + i)), table = async () => (await u.ask('registrations')).bytes; await u.ask('load', { kind: 3, bytes: [...F.writeFile(3, all, M)] }); assert.deepEqual(await table(), all.flatMap((d) => [...d]));
  const theirs = upTo(16).map((i) => { const d = any(P.params(other), other, 60 + i); if (i < 5) [1, 2, 3, 6, 7].forEach((o, k) => { d[F.S + o] = (16 * i + 3 * k) % other.sounds.length; }); return d; }), file = F.writeFile(3, theirs, other); await u.ask('load', { kind: 3, bytes: [...file] }); assert.deepEqual(await table(), F.readFile(file, M).list.flatMap((d) => [...d]), 'converted as the unit does it');
  for (const n of upTo(Math.ceil(other.sounds.length / 5))) { const d = F.init(other); [1, 2, 3, 6, 7].forEach((o, k) => { d[F.S + o] = (5 * n + k) % other.sounds.length; }); const f = F.writeFile(6, [d], other); await u.ask('load', { kind: 6, n: 3, bytes: [...f] }); assert.deepEqual((await table()).slice(3 * F.SIZE, 4 * F.SIZE), [...F.readFile(f, M).list[0]]); }
  for (const m of [M, other]) for (const mode of [0, 1, 2, 3]) {
    const l = P.params(m), setup = new Uint8Array(16 + 0x36 + 0x38 + 80 * 0x228); setup.set(F.writeFile(1, [], m)); const d = any(l, m, 80 + mode); d[F.S] = mode; setup.set(d.slice(F.S, F.R), 16 + 0x36); upTo(m.sounds.length).forEach((i) => setup.set(any(l, m, 90 + i).slice(F.R), 16 + 0x36 + 0x38 + 0x228 * i));
    const unit = (await u.ask('startup', { bytes: [...setup] })).d, read = F.readFile(setup, M).list[0]; assert.deepEqual(unit.slice(0, 0x38), [...read.slice(F.S, F.R)], `${m.name} startup, mode ${mode}`);
    // the unit leaves the settings of the other model's sounds in their old places; the editor takes those of the sound itself
    assert.deepEqual([...read.slice(F.R)], m === M ? unit.slice(0x38) : [...setup.slice(16 + 0x36 + 0x38 + 0x228 * d[F.S + (mode === 3 ? 6 : 1)]).slice(0, 0x228)]);
  }
});
both('the editor follows the panel', async ({ u, M, list, sound }) => {
  const { ctx } = editor(u); let d = P.forget(F.init(M)); const hear = (out) => { for (const m of out) d = sound.receive(m, d, ctx) ?? d; };
  await u.ask('push', { n: 4 }); hear((await u.ask('push', { n: 6 })).out); let s = await u.state(); assert.deepEqual([d[F.S], d[F.S + 1]], [0, s[F.S + 1]]); assert.ok(s[F.S + 1]);
  hear((await u.ask('pair', { n: 8, m: 6 })).out); s = await u.state(); assert.equal(s[F.S], 1); assert.deepEqual([...d.slice(F.S, F.S + 3)], [...s.slice(F.S, F.S + 3)]);
  await u.ask('fresh'); d = P.forget(F.init(M)); await u.push(19); await u.push(17); await u.push(19); const r = await u.ask('push', { n: 22 }); assert.equal(r.out.length, 1); hear(r.out); s = await u.state(); assert.equal(s[F.R + 9], 3); assert.equal(d[F.R + 9], 3); 
  // once it has been asked, it reports what changes on its panel, all of it after a new sound
  await u.ask('fresh'); const { api } = editor(u); const before = await u.state(); d = await sound.fetch(api); assert.deepEqual(places(before, await u.state()), []); ctx.data = {}; const live = list.filter((p) => p.item !== undefined || p.block); hear((await u.ask('push', { n: 4, ms: 1500 })).out); s = await u.state(); assert.deepEqual(differ(d, s, live), []); assert.equal(d[F.S + 1], F.UNKNOWN, 'it does not say which'); assert.deepEqual((await u.ask('state')).d.slice(0x10, 0x38), [...before.slice(F.S + 0x10, F.S + 0x38)], 'asking changes nothing');
  await u.push(19); await u.push(17); await u.push(19); for (let i = 0; i < 6; i++) { hear((await u.ask('push', { n: 22 })).out); hear((await u.ask('push', { n: 17 })).out); } assert.notDeepEqual(differ(s, await u.state(), live), []); assert.deepEqual(differ(d, await u.state(), live), []);
});
