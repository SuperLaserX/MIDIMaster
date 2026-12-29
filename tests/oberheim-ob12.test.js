// Oberheim OB-12: the messages, the settings, the store by the keys of the panel, dumps, the translators. What the unit itself makes of the
// messages: tests/oberheim-ob12-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/oberheim-ob12.js';
import { simulate } from '../js/devices/defs/oberheim-ob12-sim.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';

const { D, S, timbre, program, system } = T, ctx = () => ({ channel: 0, loaded: new Set(['program', 'timbre']), data: { program: D.initProgram(), timbre: D.initTimbre() }, names: {} });
const hex = (m) => Buffer.from(m).toString('hex');

test('the messages as the OS makes them', () => {
  assert.equal(hex(D.ask(1)), 'f031300004011f0179f7');
  assert.equal(hex(D.write(1, D.initTimbre())[0]), 'f031300041303030613735f7');
  const d = Uint8Array.from({ length: 167 }, (_, i) => (i * 37) & 255), w = D.write(2, d), b = D.blocks(w)[0];
  assert.equal(w.length, 5); assert.deepEqual([...b.data], [...d]); assert.equal(b.command, 0x42);
  const bad = [...w[1]]; bad[20] ^= 1; assert.equal(D.parse(bad), null);
});
test('every byte has one setting', () => {
  const used = (l) => l.map((p) => p.offset).sort((a, b) => a - b);
  const spare = { t: [0x35, 0x38, 0x9d, 0xa6], p: [0x11, 0x19, 0x21, 0x29, 0x46, 0x47, 0x4b, 0x4c].filter((x) => x !== 0x4c) };
  assert.deepEqual([...used(D.TIMBRE_PARAMS), ...spare.t].sort((a, b) => a - b), Array.from({ length: 167 - 13 }, (_, i) => i + 13));
  assert.deepEqual([...used(D.PROGRAM_PARAMS), ...spare.p].sort((a, b) => a - b), Array.from({ length: 158 - 13 }, (_, i) => i + 13));
  for (const l of [D.TIMBRE_PARAMS, D.PROGRAM_PARAMS]) { const n = l.filter((p) => p.nrpn !== undefined).map((p) => p.nrpn); assert.equal(new Set(n).size, n.length); }
});
test('a single setting goes by number, else the whole edit memory', () => {
  const c = ctx(), send = (o, off, v) => { const p = o.params.find((x) => x.offset === off), d = o.init(); writeParam(d, p, v); return o.sendParam(p, v, d, c); };
  assert.deepEqual(send(timbre, 0x51, 99), [[0xb0, 99, 0], [0xb0, 98, 60], [0xb0, 38, 99]]);
  assert.deepEqual(send(program, 0x6e, 70), [[0xb0, 99, 1], [0xb0, 98, 2], [0xb0, 38, 70]]);
  assert.deepEqual(send(timbre, 0x63, 12), [[0xb0, 7, 12]]); assert.deepEqual(send(timbre, 0x24, 1)[2], [0xb0, 38, 127]);
  assert.equal(send(timbre, 0x77, -100)[2][2], 0); assert.equal(send(timbre, 0x77, 100)[2][2], 127); assert.equal(send(timbre, 0x77, 1).length, 5);
  assert.equal(send(timbre, 0x9f, 3).length, 5); assert.equal(send(program, 0x33, 99).length, 10); assert.equal(send(program, 0x10, 9).length, 5);
  c.data.program[0x0f] = 1; assert.equal(send(timbre, 0x51, 99).length, 5);
});
test('store by the keys of the panel, in the demo unit', () => {
  for (const n of [0, 5, 127, 128, 255]) for (const o of ['timbre', 'program']) {
    const u = simulate(), c = ctx(), d = D.putName(o === 'timbre' ? D.initTimbre() : D.initProgram(), 'Stored'), before = u.state[`${o}s`].map((x) => hex(x));
    for (const m of T.storeMessages(o, n, d, c)) u.handle(m);
    u.state[`${o}s`].forEach((x, i) => assert.equal(hex(x), i === n ? hex(d) : before[i], `${o} ${n} place ${i}`));
  }
});
test('demo unit: read, bank, single settings', () => {
  const u = simulate(), one = D.blocks(u.handle(D.ask(0)))[0]; assert.equal(one.data.length, 167);
  const b = u.handle(D.ask(6)); assert.equal(b.length, def.fullDump[1].expect); assert.equal(D.soundsOf(D.blocks(b)[0]).length, 128); assert.equal(D.soundsOf(D.blocks(b)[0])[0].bank, 1);
  assert.equal(u.handle(D.ask(7)).length, def.fullDump[2].expect);
  const c = ctx();
  for (const p of D.TIMBRE_PARAMS) { const d = D.initTimbre(); for (const v of p.options ? p.options.map((x) => x[0]) : [p.min, p.max]) { const m = D.single(p, v); if (!m) continue; m.forEach((x) => u.handle(x)); writeParam(d, p, v); assert.equal(readParam(u.state.parts[0], p), v, `${p.label} ${v}`); } }
  for (const p of D.PROGRAM_PARAMS) for (const v of p.options ? p.options.map((x) => x[0]) : [p.min, p.max]) { const m = D.single(p, v); if (!m) continue; for (let k = 0; k < 4; k++) { u.state.program.set([21, 108], D.partAt(k) + 3); u.state.program[0x12] = 1; } m.forEach((x) => u.handle(x)); assert.equal(readParam(u.state.program, p), v, `${p.label} ${v}`); }
  assert.ok(c);
});
test('system settings: every byte, read and stored by the keys of the panel', () => {
  const used = new Set(S.PARAMS.map((p) => p.offset)), spare = [1, 3, ...Array.from({ length: 12 }, (_, i) => 0x0b + i), 0x24, 0x2c, 0x16a, 0x16e, 0x16f, ...Array.from({ length: 6 }, (_, i) => 0x17b + i)];
  assert.equal(used.size, S.PARAMS.length); assert.deepEqual([...used, ...spare].sort((a, b) => a - b), Array.from({ length: D.SYSTEM }, (_, i) => i));
  const u = simulate(), read = () => D.blocks(S.readKeys().flatMap((m) => u.handle(m)))[0]; let seed = 5; const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >> 16) % n; };
  for (let r = 0; r < 12; r++) {
    const from = read().data; u.handle(S.done()); const to = Uint8Array.from(from);
    for (const p of S.PARAMS) if (!p.readOnly && !rnd(1 + r % 4)) to[p.offset] = p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd(p.max - p.min + 1);
    const want = S.fit(to), keys = S.writeKeys(from, want); for (const m of keys) { assert.equal(def.neverSend(m), null); u.handle(m); }
    const now = read().data; u.handle(S.done()); assert.deepEqual(S.changes(now, want).map((p) => p.key), []); assert.deepEqual(spare.map((i) => now[i]), spare.map((i) => from[i]));
  }
  assert.deepEqual(S.writeKeys(S.init(), S.init()), []);
  const f = system.toSyx(S.init()), msgs = []; let at = 0; f.forEach((x, i) => { if (x === 0xf7) { msgs.push([...f.slice(at, i + 1)]); at = i + 1; } }); assert.deepEqual([...system.fromSyx(msgs)], [...S.init()]);
});
test('system settings: texts as on the screen', () => {
  const t = (off, v, d = S.init()) => { const p = S.PARAMS.find((x) => x.offset === off); return formatParam({ ...p, unit: undefined, ...(p.dynamic ? p.dynamic(d) : {}) }, v); };
  const hz = [0, 1, 2, 3, 34, 49, 50, 51, 62, 86, 99, 100].map((v) => t(0x17a, v)); assert.deepEqual(hz, ['427.5', '427.7', '428.0', '428.2', '436.0', '439.7', '440.0', '440.3', '443.1', '449.2', '452.6', '452.9']);
  const d = S.init(), pedal = (f, l) => { d[0x174] = f; return l.map((v) => t(0x175, v, d)); };
  assert.deepEqual(pedal(1, [0, 128, 255]), ['0', '50', '100']); assert.deepEqual(pedal(4, [0, 128, 255]), ['0', '32', '64']); assert.deepEqual(pedal(8, [0, 128, 255]), ['-100', '0', '+100']); assert.deepEqual(pedal(16, [0, 117, 128, 255]), ['-12', '-1', '0', '+12']);
});
test('what writes the whole memory never goes out', () => {
  const h5 = (n) => [...n.toString(16).padStart(5, '0')].map((c) => c.charCodeAt(0));
  for (const c of [0x68, 0x7e, 0x67, 0x7a, 0x7b, 0x7c, 0x7d, 0x6d, 0x6e, 0x73, 0x75, 0x6f, 0x70, 0x45, 0x48]) assert.ok(def.neverSend(D.msg(c, ...h5(0x100))), c.toString(16));
  assert.ok(def.neverSend(D.msg(0x7f, ...h5(0xc0000), 1, 0, 0, 0, 0, 0, 0, 0, 0))); assert.ok(def.neverSend([0xf0, 0x31, 0x30, 0, 0x68, 0xf7]));
  for (const m of [...T.storeMessages('timbre', 200, D.initTimbre(), ctx()), ...T.storeMessages('program', 3, D.initProgram(), ctx())]) assert.equal(def.neverSend(m), null);
});
test('files: an edit memory, a bank, a dump that starts at the unit', () => {
  const d = D.putName(D.initTimbre(), 'File'), f = timbre.toSyx(d); const msgs = []; let at = 0; f.forEach((x, i) => { if (x === 0xf7) { msgs.push([...f.slice(at, i + 1)]); at = i + 1; } });
  assert.deepEqual([...timbre.fromSyx(msgs)], [...d]); assert.equal(program.fromSyx(msgs), null);
  const h5 = (n) => [...n.toString(16).padStart(5, '0')].map((c) => c.charCodeAt(0)), range = D.write(0, d).slice(1).map((m) => { const q = D.parse(m), a = 0xc0000 + 130 * 167 + (q.at & 0xffff); return D.msg(0x7f, ...h5(a), ...m.slice(10, -2)); });
  const items = def.libraryItems([D.msg(0x6d, ...h5(167)), ...range, D.msg(0x7d, 0)]);
  assert.deepEqual(items.map((x) => [x.label, x.name, x.object]), [['Timbre B-003', 'File', 'timbre']]);
});
test('to the common format and back', () => {
  const d = D.putName(D.initTimbre(), 'Round'); d[0x51] = 77; d[0x54] = 2; assert.deepEqual([...timbre.fromCommon(timbre.toCommon(d)).data], [...d]);
  const c = timbre.toCommon(d); delete c.extra; const x = timbre.fromCommon(c).data; assert.equal(x[0x51], 77); assert.equal(x[0x54], 2); assert.equal(D.nameOf(x), 'Round');
  const p = D.putName(D.initProgram(), 'Four'); p[0x0e] = 2; p[0x1a] = 1; const q = program.toCommon(p); delete q.extra; const y = program.fromCommon(q).data; assert.equal(y[0x0e], 2); assert.equal(y[0x1a], 1); assert.equal(y[0x22], 0);
});
test('texts as on the screen', () => {
  const t = (l, off, v, d) => { const p = l.find((x) => x.offset === off); return formatParam({ ...p, ...(d && p.dynamic ? p.dynamic(d) : {}) }, v); };
  assert.deepEqual([0, 1, 63, 64, 127].map((v) => t(D.TIMBRE_PARAMS, 0x51, v)), ['0', '1', '49', '50', '100']);
  const d = D.initTimbre(); d[0x9f] = 8; assert.deepEqual([0, 3, 128, 255].map((v) => t(D.TIMBRE_PARAMS, 0xa0, v, d)), ['-50', '-49', '0', '+50']);
});
