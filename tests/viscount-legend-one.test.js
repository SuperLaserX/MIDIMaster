// Viscount Legend One (viscount-legend-one.js): settings, controllers, files, the programs of an opened backup and the translator, without the firmware.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/viscount-legend-one.js';
import * as F from '../js/devices/defs/viscount-legend-one-data.js';

const [program, settings] = def.objects, { whole, heard, simulate, stateOf } = def._test, upTo = (n) => Array.from({ length: n }, (_, i) => i), by = (o, k) => o.params.find((p) => p.key === k), look = (p, d) => ({ ...p, ...p.dynamic?.(d) });
const get = (p, d) => (p.get ? p.get(d) : d[p.offset]), put = (o, d, k, v) => { const p = by(o, k); if (p.set) p.set(d, v); else d[p.offset] = v; return d; };
const dice = (s) => (n) => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) % n; };
const any = (o, r) => { const d = o.init(); for (const p0 of o.params) { const p = look(p0, d); if (!p.hidden) put(o, d, p.key, p.options ? p.options[r(p.options.length)][0] : p.min + r(p.max - p.min + 1)); } return d; };
const file = (bytes, name) => ({ name, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) });
function bench() {
  const ctx = { channel: 0, data: {} }, api = { ctx, said: [], saved: [], files: [], toast: (t) => api.said.push(t), pickFiles: async () => api.files, download: (b, n) => api.saved.push([n, b]), send: () => {}, g: { ctx, setObjectData: (k, d) => { ctx.data[k] = d; }, emit() {} } };
  return { api, ctx };
}
const act = (o, label, api) => o.actions.find((a) => a.label === label).run(api);
const backup = () => { const r = dice(4); return { programs: upTo(F.COUNT).map((i) => F.putName(F.initProgram(), `N ${i}`)), settings: any(settings, r), rest: { head: Uint8Array.from({ length: 60 }, (_, i) => [0xbc, 0xeb, 0xb0, 0xdf][i] ?? (i === 20 ? 2 : 0)), calibration: Uint8Array.from({ length: 528 }, () => r(256)) } }; };

test('legend one: every setting is written and read at its own place', () => {
  for (const o of [program, settings]) {
    const r = dice(3), keys = new Set(); for (const p0 of o.params) {
      assert.ok(!keys.has(p0.key), p0.key); keys.add(p0.key); const d = o.init(), p = look(p0, d), l = p.options ? p.options.map(([v]) => v) : [p.min, p.max, p.min + r(p.max - p.min + 1)];
      for (const v of l) { put(o, d, p.key, v); assert.equal(get(p0, d), v, `${p.key} ${v}`); const q = look(p0, d); if (q.format) assert.equal(typeof q.format(v), 'string'); }
    }
  }
});
test('legend one: controllers go out and come back; what the unit passes over is not sent', () => {
  for (const s of upTo(20)) { const d = any(program, dice(s)); let now = F.initProgram(); for (const i of [67, 226, 271, 291]) now[i] = d[i]; for (const [st, n, v] of whole(d, { channel: 4 })) { assert.equal(st, 0xb4); assert.ok(v >= 0 && v < 128, `CC ${n} ${v}`); now = heard(now, n, v) ?? now; } for (const p of program.params.filter((q) => q.cc !== undefined && !/^barB|^rotary.stop|\.(send|cutoff|resonance)$/.test(q.key))) if (!look(p, d).hidden) assert.equal(get(p, now), get(p, d), p.key); }
  const d = F.initProgram(), m = (k, v) => program.sendParam(by(program, k), v, put(program, d, k, v), { channel: 0 }); d[67] = 0;
  assert.deepEqual(m('vc.type', 3), [[0xb0, 45, 110]]); assert.deepEqual(m('organ.model', 10), [[0xb0, 35, 49]]); assert.deepEqual(m('ped.volume', 7), [[0xb0, 116, 7]]);
  put(program, d, 's1.category', 0); assert.deepEqual(m('s1.cutoff', 5), []); assert.ok(look(by(program, 's1.cutoff'), d).hidden); put(program, d, 's1.category', 2); assert.deepEqual(m('s1.cutoff', 5), [[0xb0, 74, 5]]);
  assert.deepEqual(m('s1.send', 5), [[0xb0, 79, 5]]); put(program, d, 'mfx.source', 2); assert.deepEqual(m('s1.send', 6), []); assert.deepEqual(m('s1.octave', 65), []); d[226] = 0; assert.ok(!whole(d, {}).some(([, n]) => n > 20 && n < 30));
});
test('legend one: a new sound, effect or preset brings its own start values', () => {
  const d = F.initProgram(); put(program, d, 's1.category', 2); put(program, d, 's1.timbre', 8); assert.equal(look(by(program, 's1.two'), d).label, 'Portamento Time'); assert.equal(get(by(program, 's1.two'), d), 24);
  d[43] = 1; d[44] = 4; put(program, d, 'ifx2.type', 3); put(program, d, 'ifx2.type', 1); assert.deepEqual([...d.slice(43, 52)], [1, 4, 1, 0, 64, 63, 64, 0, 0]); put(program, d, 'ifx1.type', 1); assert.deepEqual([...d.slice(25, 27)], [70, 76]);
});
test('legend one: the panel of the unit changes the page, and a program that is not known is marked', () => {
  const { ctx } = bench(), d = F.initProgram(); let n = program.receive([0xb0, 49, 127], d, ctx); assert.equal(n[143], 1); n = program.receive([0xb0, 49, 60], n, ctx); assert.deepEqual([n[143], n[144]], [0, 1]);
  assert.equal(program.receive([0xb1, 49, 127], d, ctx), null); assert.equal(program.receive([0xb0, 0, 1], d, ctx), null); assert.equal(program.badge({ ctx }), null); assert.equal(program.receive([0xc0, 3], d, ctx), null); assert.equal(program.badge({ ctx }).text, 'Not the same');
  stateOf(ctx).backup = backup(); program.receive([0xb0, 32, 1], d, ctx); assert.equal(F.nameOf(program.receive([0xc0, 3], d, ctx)), 'N 131'); assert.equal(program.badge({ ctx }), null);
});
test('legend one: files both ways, and the programs of an opened backup', async () => {
  const { api, ctx } = bench(), s = program.slots, one = F.putName(any(program, dice(9)), 'Mine'), b = backup(); assert.throws(() => s.store(0, 0, ctx, one)); await assert.rejects(act(program, 'Save backup', api)); assert.ok(s.cannotRead(0, 0, ctx));
  api.files = [file(F.writeProgram(one), 'A.LOP')]; await act(program, 'Open file', api); assert.deepEqual(ctx.data.program, one); api.data = one; await act(program, 'Save file', api); assert.equal(api.saved[0][0], 'Mine.LOP'); assert.deepEqual(F.readFile(api.saved[0][1]).program, one);
  api.files = [file(F.writeBackup(b), 'B.LOB')]; await act(program, 'Open file', api); assert.deepEqual(ctx.data.settings, b.settings); assert.equal(s.names(3, ctx)[2], 'N 122'); assert.equal(F.nameOf(await s.fetch(api, 9, 35)), 'N 395'); assert.equal(s.count(9), 36); assert.equal(s.slotLabel(9, 35), '99-4');
  assert.match(s.storeQuestion(0, 1, ctx), /01-2 \(N 1\)/); assert.deepEqual(s.store(0, 1, ctx, one), []); await act(settings, 'Save backup', api); const got = F.readFile(api.saved[1][1]); assert.deepEqual(got.programs[1], one); assert.deepEqual(got.rest.calibration, b.rest.calibration); assert.deepEqual(got.settings, b.settings);
  assert.deepEqual(s.recall(9, 35, { channel: 2 }), [[0xb2, 32, 3], [0xc2, 11]]); for (const bad of [new Uint8Array(0), new Uint8Array(652), F.writeProgram(one).slice(0, 600)]) { assert.equal(F.readFile(bad), null); assert.equal(def.readFile('x', bad), null); assert.equal(def.files[0].identify(bad, 'x'), null); }
  api.files = [file(new Uint8Array(9), 'C.LOP')]; await assert.rejects(act(program, 'Open file', api)); assert.equal(def.files[0].patches(F.writeBackup(b)).length, 396); assert.equal(def.files[0].identify(F.writeProgram(one), 'x').name, 'Mine');
});
test('legend one: fine tuning is live, service messages never go out, the demo unit follows', () => {
  assert.deepEqual(settings.sendParam(by(settings, 'tune'), 64), [[0xf0, 0x7f, 0x7f, 4, 3, 0, 64, 0xf7]]); assert.deepEqual(settings.sendParam(settings.params.find((p) => !p.live), 1), []);
  assert.ok(def.neverSend([0xf0, 0x31, 0, 0xf7])); assert.equal(def.neverSend([0xb0, 7, 1]), null); const u = simulate(), d = any(program, dice(5)); for (const i of [67, 226, 271, 291]) d[i] = 0;
  for (const m of program.slots.recall(0, 1, { channel: 0 })) u.handle(m); assert.equal(F.nameOf(u.now()), 'Demo Piano'); for (const m of whole(d, { channel: 0 })) assert.deepEqual(u.handle(m), []); assert.equal(u.now()[269], d[269]); assert.equal(u.handle([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]), null);
});
test('legend one: the shared synth model, and a program back as it was', () => {
  for (const s of upTo(12)) { const d = F.putName(any(program, dice(s)), 'Same'), c = program.toCommon(d), back = program.fromCommon(c); assert.deepEqual([...back.data ?? back.bytes ?? back], [...d]); }
  const d = F.initProgram(); F.putName(d, 'Strings'); d[90] = 0; d[270] = 1; F.putTimbre(d, 268, 3, 2); const c = program.toCommon(d); delete c.extra; const b = program.fromCommon(c), n = b.data ?? b.bytes ?? b; assert.equal(n.length, F.PROGRAM); assert.equal(n[268], 3); assert.equal(n[270], 1);
});
