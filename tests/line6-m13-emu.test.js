// The Line 6 M13 editor against the unit's own program 2.04 in an emulator: reading, live changes, start values of the models, tempo notes, storing, setup.
// Skipped where the program is not on this computer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { M, parse, objectsIn, sceneName } from '../js/devices/defs/line6-m13.js';
import { PARAMS, SETUP_PARAMS, BODY, SETUP_SIZE, clean, initScene, nameOf, putModel, real, word, slotAt, unitAt, int } from '../js/devices/defs/line6-m13-params.js';
import { MODELS } from '../js/devices/defs/line6-m13-data.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { available, openUnit } from './helpers/line6-m13-unit.js';

const skip = !available, body = (d) => Array.from(d.slice(BODY)), by = (k) => PARAMS.find((p) => p.key === k), view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p);
let u; const unit = async () => (u ??= await openUnit()); test.after(() => u?.close());
const put = async (msgs) => { const got = []; for (const m of msgs) got.push(...await u.send(m)); got.push(...await u.send([], 300)); const a = got.map(parse).filter((x) => x?.what === 'answer'); assert.ok(a.length >= msgs.length - 1, `${a.length} answers`); return a; };
/** Ask, answer each part, until `n` objects came. */
async function get(ask, n = 1) { const all = [], parts = n ? n * 16 : 4; let send = ask; for (let k = 0; k < 40 * parts; k++) { const out = await u.send(send, 20), data = out.map(parse).filter((x) => x?.what === 'data'); all.push(...out); send = data.flatMap((x) => [...M.answer(x.seq)]); if (all.filter((m) => m[5] === 1).length >= parts) { await u.send(send, 20); break; } } return objectsIn(all).objects; }

test('identity, the scene that plays, all scenes of a folder', { skip }, async () => {
  await unit(); assert.ok((await u.send(M.IDENTITY)).some((m) => m[4] === 2 && m[7] === 0x0c && m[8] === 0x0e)); const [e] = await get(M.request(6)), ram = await u.scene(); assert.deepEqual(body(e.data), body(ram.scene));
  const list = await get(M.request(3), 12); assert.deepEqual(list.map((o) => [o.type, o.folder, o.scene]), Array.from({ length: 12 }, (_, i) => [3, 0, i])); assert.ok(list.every((o) => nameOf(o.data)));
  for (const o of list) for (const m of M.tidySend(M.storeMessages(0, o.scene, o.data))) assert.equal(M.refused(m), null);
  const [one] = await get(M.request(8, 5)); assert.deepEqual([one.folder, one.scene], [2, 5]);
});

test('the editor changes nothing in the unit’s own scenes', { skip }, async () => {
  await unit(); const raw = (await u.scene()).scene, d = raw.slice(); assert.deepEqual(body(clean(d)), body(d)); for (const i of [0, 1, 3, 4, 5, 6, 7, 8, 9, 10, 11]) { await u.send([0xc0, i], 700); const s = (await u.scene()).scene; assert.deepEqual(body(clean(s)), body(s), sceneName(i)); }
});

test('the start values of all models are the unit’s own', { skip }, async () => {
  await unit(); for (const m of MODELS.values()) {
    const s = await u.model(0x02000000 | m.id), d = initScene(); putModel(d, 0, 0, m.id); const a = slotAt(0, 0), words = (x, at) => Array.from({ length: x[at + 4] }, (_, i) => [0, 4, 8, 12].map((k) => word(x, at + 8 + 16 * i + k)).join()).sort(); assert.equal(word(s, 0), word(d, a)); assert.deepEqual(words(d, a), words(s, 0), m.name);
  }
});

test('live changes: the unit holds what the editor holds, one setting of each kind', { skip }, async () => {
  await unit(); const d = initScene('Live check'); let n = 0; const seen = new Set();
  for (const m of MODELS.values()) { if (seen.has(m.sets.map((x) => x.show).join())) continue; seen.add(m.sets.map((x) => x.show).join()); putModel(d, n % 4, n % 3, m.id); d[unitAt(n % 4)] = 1; d[unitAt(n % 4) + 1] = n % 3; d[unitAt(n % 4) + 2] = n % 3; n++; for (const k of [1, 2, 3, 4, 5]) { const p = by(`f${(n - 1) % 4 + 1}${'abc'[(n - 1) % 3]}knob${k}`), v = view(p, d); if (!v.hidden) writeParam(d, p, v.options ? v.options.at(-1)[0] : Math.round((v.min + v.max) / 3)); }
    if (n % 6 && n < 40) continue; const acks = await put(M.whole(d)); assert.equal(acks.length, 16); assert.ok(acks.every((x) => x.status === 0)); const got = (await u.scene()).scene, diff = body(d).flatMap((x, i) => (x === body(got)[i] ? [] : [(i + BODY).toString(16)]));
    const shown = PARAMS.filter((p) => !view(p, d).hidden && readParam(d, view(p, d)) !== readParam(got, view(p, d))).map((p) => p.key); assert.deepEqual(shown, [], diff.slice(0, 20).join()); }
});

test('notes: times and speeds from the tempo as the unit works them out', { skip }, async () => {
  await unit(); const d = initScene('Notes'); [0x20011, 0x20013, 0x30020, 0x30040, 0x20018, 0x30022, 0x30028, 0x3002f, 0x20020, 0x3002a, 0x3002d, 0x20023].forEach((id, i) => putModel(d, i >> 2, i % 3, id)); [0x20011, 0x30022, 0x20013, 0xa0012].forEach((id, i) => putModel(d, i, 0, id)); let n = 0;
  for (const bpm of [600, 1203, 400, 2399]) {
    for (let f = 1; f < 5; f++) for (const s of 'abc') for (const k of [1, 2]) { const p = by(`f${f}${s}note${k}`); if (!view(p, d).hidden) writeParam(d, p, 1 + (n++ % 20)); }
    writeParam(d, by('tempo'), bpm); await put(M.whole(d)); for (let q = 0; q < 4; q++) for (let s = 0; s < 3; s++) d[slotAt(q, s) + 7] = 0; const mine = PARAMS.filter((p) => /knob1$|knob3$|down/.test(p.key)), got = await u.follow(); for (const p of mine) { const v = view(p, d); if (!v.hidden) assert.equal(readParam(got, v), readParam(d, v), `${p.key} ${bpm}`); }
    for (let q = 0; q < 4; q++) for (let s = 0; s < 3; s++) for (let i = 0; i < 5; i++) for (const k of [4, 8, 12]) assert.equal(real(got, slotAt(q, s) + 8 + 16 * i + k), real(d, slotAt(q, s) + 8 + 16 * i + k), `${bpm} ${q} ${s} ${i}`);
  } assert.ok(n >= 40);
});

test('store and load; what is damaged does not get in', { skip }, async () => {
  await unit(); const d = initScene('Stored'); writeParam(d, by('tempo'), 1111); assert.ok((await put(M.storeMessages(2, 7, d))).every((x) => x.status === 0)); assert.deepEqual(body((await get(M.request(8, 7)))[0].data), body(d)); await u.send([0xc0, 31], 900); assert.equal(nameOf((await u.scene()).scene), 'Stored');
  const bad = M.storeMessages(2, 8, d); bad[3][20] ^= 1; assert.ok((await put(bad)).some((x) => x.status)); await u.send([], 800); assert.notEqual(nameOf((await get(M.request(8, 8)))[0].data), 'Stored'); const half = M.editMessages(initScene('Half')).slice(0, 7), full = M.editMessages(initScene('Full')); await put([...half, ...full]); assert.equal(nameOf((await u.scene()).scene), 'Full', 'a new change in the middle of an older one');
});

test('the setup: every setting is taken', { skip }, async () => {
  await unit(); const [s] = await get(M.request(5), 0), d = s.data; assert.equal(d.length, SETUP_SIZE);
  for (const p of SETUP_PARAMS) { const v = view(p, d); if (v.hidden) continue; writeParam(d, p, v.options ? v.options.at(-1)[0] : Math.round((v.max * 2 + v.min) / 3)); } d[0x100] = 0; d[0x101] = 2; assert.ok((await put(M.setupMessages(d))).every((x) => x.status === 0)); await u.send([], 500); const got = (await u.scene()).setup;
  for (const p of SETUP_PARAMS) assert.equal(readParam(got, view(p, d)), readParam(d, view(p, d)), p.key); assert.equal(int(got, 0x124), int(d, 0x124)); assert.deepEqual([got[0x100], got[0x101]], [0, 2]);
});
