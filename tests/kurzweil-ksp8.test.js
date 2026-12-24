// Kurzweil KSP8 (OS 1.90): the editor's messages, layouts, parameters, room for effects, stores, demo-mode unit and
// translator. The OS run in an emulator checks the same against the unit itself: tests/kurzweil-ksp8-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import ksp8, { gapAfter, _test as T } from '../js/devices/defs/kurzweil-ksp8.js';
import * as M from '../js/devices/defs/kurzweil-ksp8-model.js';
import * as P from '../js/devices/defs/kurzweil-ksp8-params.js';
import { FX } from '../js/devices/defs/kurzweil-ksp8-fx.js';

const obj = (k) => ksp8.objects.find((o) => o.key === k), ctx = () => ({ deviceId: 0, channel: 0, data: {}, names: {} });
const now = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx()) ?? {}) });
const hex = (a) => Buffer.from(a).toString('hex'), START = { studio: M.newStudio, chain: M.newChain, preset: () => M.newPreset(13), master: M.newMaster, remote: M.newRemote };
const own = (id, alg) => { const d = M.newPreset(alg); M.learn('preset', id, d); return id; };
const chainOf = (id, ids, width = 2) => { const d = M.newChain(); d[M.HEAD + 2] = width; while (M.boxesOf(d) < ids.length) M.insertBox(d, M.boxesOf(d)); ids.forEach((x, i) => M.put16(d, M.boxAt(i), x)); M.learn('chain', id, d); return d; };

test('KSP8: a message carries product byte 32, and an object goes there and back', () => {
  for (const kind of ['studio', 'chain', 'preset', 'master', 'remote']) {
    const d = START[kind](), x = T.decode(obj(kind).toSyx(d, ctx()));
    assert.equal(obj(kind).toSyx(d, ctx())[3], 0x32); assert.equal(x.kind, kind); assert.equal(hex(M.toBytes(x.data)), hex(M.toBytes(d)));
  }
  assert.equal(T.decode([0xf0, 7, 0, 0x78, 9, 0xf7]), null); // a K2000's
  assert.ok(!ksp8.isOwn([0xf0, 7, 0, 0x78, 9, 0xf7]));
});

test('KSP8: every value a control offers is written, read back and has a text', () => {
  for (const kind of Object.keys(START)) for (const p of obj(kind).params) {
    const start = START[kind](), v = now(p, start);
    if (v.hidden || p.view) continue;
    const all = v.options ? v.options.map(([x]) => x) : [v.min, v.max, Math.round((v.min + v.max) / 2)];
    for (const x of all.length > 12 ? [all[0], all[1], all.at(-1)] : all) {
      const d = Uint8Array.from(start); p.set(d, x); assert.equal(p.get(d), x, `${kind} ${p.key} ${x}`);
      const w = now(p, d); assert.ok(String(w.options ? w.options.find(([o]) => o === x)?.[1] ?? '' : w.format ? w.format(x) : x).trim(), `${kind} ${p.key} ${x}`);
    }
  }
});

test('KSP8: every algorithm starts at the unit\'s values and shows all its parameters', () => {
  assert.equal(Object.keys(FX).length, 249);
  for (const alg of Object.keys(FX).map(Number)) {
    const d = M.newPreset(alg), ps = obj('preset').params.filter((p) => p.key !== 'alg' && !now(p, d).hidden);
    assert.equal(ps.length, M.recordsOf(alg).length, `${alg}`); for (const p of ps) { const v = now(p, d), x = p.get(d); assert.ok(v.options ? v.options.some(([o]) => o === x) : x >= v.min && x <= v.max, `${alg} ${v.label} ${x}`); }
  }
});

test('KSP8: which buses find room: locked first, an effect on one processor, a chain only onwards, large ones on whole processors', () => {
  M.forget();
  const p = [0, 1, 2, 7, 53].map((alg, z) => (z ? own(900 + z, alg) : 0)), big = own(905, 298); // of 1, 2, 3 and 4 units, and one of two whole processors
  assert.deepEqual(p.slice(1).concat(big).map(M.presetUnits), [1, 2, 3, 4, 8]);
  const studio = (list, locks = []) => { const s = M.newStudio(); list.forEach((l, i) => { const b = 2 * i; if (Array.isArray(l)) { chainOf(910 + b, l.map((z) => p[z] ?? big)); s[M.busAt(b) + 8] = 0; P.playOn(s, b, 910 + b); } else if (l) P.playOn(s, b, p[l] ?? big); if (locks.includes(b)) s[M.busAt(b) + 11] = 1; }); return M.room(s); };
  // what the unit itself said of these (tools/ksp8)
  assert.deepEqual(studio([[2, 2], [4, 4, 4], 3, 3]).silent, [4, 6]);
  assert.deepEqual(studio([1, [4, 2, 4, 2, 2], 2, 2]).silent, [2]);
  assert.deepEqual(studio([3, [1, 2, 3], [3, 2], 1]).silent, [4]);
  assert.deepEqual(studio([4, 4, 4, [1, 4]]).silent, [6]);
  assert.deepEqual(studio([4, 4, 4, [1, 4]], [6]).silent, [4]);
  assert.deepEqual(studio([5, 1, 1, 3]).silent, []); assert.deepEqual(studio([1, 1, 3, 5]).silent, []); assert.deepEqual(studio([4, 2, 3, 5]).silent, [6]);
  const s = M.newStudio(); M.setBusWidth(s, 0, 6); P.playOn(s, 0, 750); assert.equal(M.room(s).used % 4, 0);
  P.playOn(s, 0, 300); assert.equal(M.room(s).all, M.presetUnits(300) !== null);
  assert.equal(M.presetUnits(799), 0); // "No Effect"
  M.forget();
});

test('KSP8: a studio is stored while another plays, then the Master settings are found again and it plays', () => {
  T.state.channel = 8;
  const m = T.storeStudio(200, M.newStudio(), ctx()), pc = m.filter((x) => (x[0] & 0xf0) === 0xc0).map((x) => x[1]);
  assert.deepEqual(pc, [99, 0]); assert.equal(m[3][4], 9); assert.equal(m[4][4], 1); assert.ok(gapAfter(m[2]) >= 500);
  assert.notEqual(T.storeStudio(99, M.newStudio(), ctx())[2][1], 99); // not from itself
  const bank = [201, 99].map((id) => { const d = M.newStudio(); return obj('studio').toSyx(d.map((v, i) => (i === 18 ? id >> 8 : i === 19 ? id & 255 : v)), ctx()); });
  const tidy = ksp8.tidySend(bank, ctx()); assert.equal(tidy[2][1], 98); assert.equal(tidy.at(-1)[4], 1);
});

test('KSP8: only the harmless object types are ever sent', () => {
  const all = [...ksp8.fullDump.map((s) => s.bytes(ctx())), ...ksp8.requests.map((r) => r.bytes(ctx())), ...['studio', 'chain', 'preset'].flatMap((k) => obj(k).slots.store(2, 1, ctx(), START[k]())), obj('master').toSyx(M.newMaster(), ctx())].filter((m) => m[0] === 0xf0);
  for (const m of all) { assert.ok([1, 4, 9, 0x0a, 0x0b, 0x0c].includes(m[4]), hex(m).slice(0, 20)); assert.ok(m[5] * 128 + m[6] >= 100, hex(m).slice(0, 20)); }
  assert.ok(all.length > 30);
});

test('KSP8: boxes go in and out of a chain with their FXMods', () => {
  M.forget(); const d = chainOf(900, [own(901, 1), own(902, 2), own(903, 7)]), mod = M.MODS.chain.mods;
  d.set([0x69, 1, 13, 5, 0, 1, 50], mod); // on the third box
  assert.ok(M.insertBox(d, 1)); assert.deepEqual([0, 1, 2, 3].map((i) => M.u16(d, M.boxAt(i))), [901, 0, 902, 903]); assert.equal(d[mod + 2], 14);
  assert.ok(M.removeBox(d, 0)); assert.equal(d[mod + 2], 13); assert.ok(M.removeBox(d, 2)); assert.equal(d[mod + 2], 0);
  M.forget();
});

test('KSP8: the translator keeps its own objects whole and finds effects for others', () => {
  for (const kind of ['studio', 'chain', 'preset']) {
    const d = START[kind](), c = obj(kind).toCommon(d), r = obj(kind).fromCommon(c);
    assert.equal(hex(M.toBytes(r.data)), hex(M.toBytes(d)), kind);
  }
  const other = { model: 1, kind: 'effect', name: 'Elsewhere', effects: { reverb: { type: 'Hall', level: 0.4, seconds: 2.5 }, delay: { type: 'Stereo delay', level: 0.3, ms: 400, feedback: 0.3 } } };
  const p = obj('preset').fromCommon(other).data, c = obj('chain').fromCommon(other).data, s = obj('studio').fromCommon(other).data;
  assert.ok(FX[M.algorithmAt(p)] && M.nameOf(p) === 'Elsewhere'); assert.equal(M.boxesOf(c), 2); assert.ok(M.u16(c, M.boxAt(1))); assert.ok(M.playing(s, 0).id && M.playing(s, 2).id); assert.deepEqual(M.room(s).silent, []);
});

test('KSP8: the demo unit answers as the unit does', () => {
  const sim = T.simulator(), reply = (m) => { return sim.handle(Uint8Array.from(m)) ?? []; };
  const step = ksp8.fullDump.find((s) => s.entry === 'Studios 200-299'), got = reply(step.bytes(ctx()));
  assert.equal(reply(obj('studio').toSyx(M.newStudio().map((v, i) => (i === 18 ? 0 : i === 19 ? 1 : v)), ctx()))[0][4], 3); // the studio that plays is locked
  assert.ok(got.some((m) => step.accept(m) && T.decode(m)?.name === 'Demo Studio')); assert.ok(got.some((m) => step.end(m)));
});
