// Roland R-5 (from its owner's manual): messages, every setting, the unit's long dumps, the complete dump and the shared model, in the simulator.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test } from '../js/devices/defs/roland-r5.js';
import * as P from '../js/devices/defs/roland-r5-model.js';
import { readParam, writeShown, paramRange, formatParam } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';

const { M } = P, list = (out) => (Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]), object = (key) => def.objects.find((o) => o.key === key), hex = (m) => Array.from(m, (b) => b.toString(16).padStart(2, '0')).join(' ');
const ctx = () => ({ channel: 9, data: {}, names: {}, loaded: new Set() });
function open() {
  const S = def.simulate(), c = ctx(), client = { async request(b, { match }) { const r = S.handle(b).find((x) => match(null, x)); if (!r) throw new Error('no reply'); return { raw: r }; } };
  return { S, c, api: { ctx: c, g: { ctx: c, objectData: {}, loadedKeys: c.loaded, client } } };
}

test('R-5: messages by the address map', () => {
  assert.equal(hex(M.requests(9, 'system', 0)[0]), 'f0 41 09 2c 11 00 08 00 00 00 00 00 06 72 f7');
  const o = object('sounds'), d = o.init(), send = (key, v) => { const p = o.params.find((x) => x.key === key); writeShown(d, p, v, ctx()); return list(o.sendParam(p, v, d, ctx())).map((m) => hex(m).slice(12, -6)); };
  assert.deepEqual(send('i93.curve', 7), ['12 00 00 07 2b 07']); // sound parameter 94 starts at 00 00 07 22
  assert.deepEqual(send('i1.pitch', -480), ['12 00 00 00 0a 00 0e 01 01']);
  assert.deepEqual(send('i68.src', 27), ['12 00 01 00 00 1b']); assert.deepEqual(send('i93.level', 15), ['12 00 06 00 5d 0f']);
  const m = object('midi'), e = m.init(), at = (key, v) => { const p = m.params.find((x) => x.key === key); writeShown(e, p, v, ctx()); return hex(list(m.sendParam(p, v, e, ctx()))[0]).slice(15, -6); };
  assert.equal(at('n93.note', 60), '00 07 02 36 3c 01'); assert.equal(at('fn3', 0).slice(0, 11), '00 07 02 6c'); assert.equal(at('s1.inst', 3), '00 07 03 05 03'); assert.equal(at('s3.rx', 0), '00 07 00 7b 00'); assert.equal(at('c8.param', 4), '00 07 02 7e 04');
  assert.deepEqual(Object.values(M.objects).map((x) => x.size), [1060, 852, 736, 407, 6]);
  assert.equal(P.INST_OPTIONS.length, 94); assert.equal(new Set(P.INST_OPTIONS.map(([, t]) => t)).size, 94);
});

test('R-5: every setting goes into the unit; both ends', async () => {
  let n = 0;
  for (const o of def.objects) {
    const { S, c, api } = open(), d = await o.fetch(api), mem = () => S.state.memory[o.key][0]; assert.deepEqual(d, mem(), o.key);
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
    for (const p of o.params) assert.ok(o.sections.some((s) => s.key === p.section), p.key);
    for (const end of [-1, 0]) for (const p of o.params) {
      const v = p.options ? p.options.at(end)[0] : paramRange(p)[end ? 'max' : 'min']; writeShown(d, p, v, c);
      list(o.sendParam(p, v, d, c)).forEach((m) => S.handle(Uint8Array.from(m))); n++;
      assert.equal(readParam(d, p), v, p.key); assert.ok(formatParam(p, v)); if (p.control === 'text') assert.equal(p.parse(String(formatParam(p, v))), v, p.key);
    }
    assert.deepEqual(d, mem(), o.key); assert.equal(S.state.errors, 0);
    const back = o.fromSyx(o.toSyx(d, c)); assert.deepEqual(back, d, o.key);
  }
  assert.ok(n > 4000, String(n));
});

test('R-5: a dump with 256 bytes in a message; the complete dump with songs and patterns', () => {
  const o = object('sounds'), d = o.init(), body = d.subarray(0, 940), long = [];
  for (let i = 0; i < 940; i += 256) long.push(M.message(9, 0x12, [0, 0, i >> 7, 0, ...body.subarray(i, i + 256)]));
  const rest = o.toSyx(d, ctx()).filter((m) => m[6] !== 0), items = def.libraryItems([...long, ...rest]); assert.ok(long.every((m) => def.recognise(m)));
  assert.equal(items.length, 1); assert.equal(items[0].object, 'sounds'); assert.deepEqual(items[0].data, d); assert.equal(items[0].msgs.length, long.length + rest.length);
  const { S, c } = open(), msgs = [];
  for (const s of fullDumpSteps(def)) { const got = list(s.bytes(c)).flatMap((b) => S.handle(b)).filter((r) => s.accept(r)); assert.ok(got.length, s.label); if (s.expect) assert.ok(s.expect(got), s.label); msgs.push(...got); }
  const all = def.libraryItems(msgs); assert.deepEqual(all.map((x) => x.object), ['sounds', 'pads', 'feel', 'midi', 'system', null]); assert.match(def.sendQuestion(msgs), /songs and patterns/);
  assert.equal(all.at(-1).msgs.length, 2);
});

test('R-5: the shared model both ways', () => {
  const o = object('sounds'), d = o.init(); o.params.find((p) => p.key === 'i0.pitch').set(d, 35);
  const c = o.toCommon(d); assert.deepEqual(o.fromCommon(c).data, d); assert.ok(c.notes.length > 25); assert.equal(c.notes[0].coarse, 3); assert.equal(c.notes[0].fine, 50);
  const r = o.fromCommon({ ...c, extra: undefined, notes: [{ note: 35, level: 0.4, pan: -1, coarse: -2 }, { note: 42, level: 1 }, { note: 3 }] });
  assert.equal(r.data[P.LEVEL], 6); assert.equal(r.data[7], 0); assert.equal(P.getPitch(r.data, 0), -20); assert.equal(r.data[P.LEVEL + 38], 15); assert.equal(r.report.dropped.length, 1);
  for (const key of ['pads', 'feel']) { const q = object(key), e = q.init(); assert.deepEqual(q.fromCommon(q.toCommon(e)).data, e); }
  assert.ok(def.fromDocs && def.coverage.includes('not checked on a unit') && _test.U);
});
