// Kurzweil K2500, K2600 and K2661 (one definition): the editor's parameters, messages and live editing, against their own demo units.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import k2500 from '../js/devices/defs/kurzweil-k2500.js';
import k2600 from '../js/devices/defs/kurzweil-k2600.js';
import k2661 from '../js/devices/defs/kurzweil-k2661.js';
import * as M from '../js/devices/defs/kurzweil-k2500-model.js';
import { slotId, slotOf, slotsIn, readDisk } from '../js/devices/defs/kurzweil-k2500-def.js';
import { view } from '../js/devices/defs/kurzweil-k2500-params.js';
import { build, parse, MSG } from '../js/devices/defs/kurzweil-k2000-protocol.js';

const flat = (x) => (Array.isArray(x) && Array.isArray(x[0]) || ArrayBuffer.isView(x?.[0]) ? x : x?.length ? [x] : []);

for (const [unit, def] of [['K2500', k2500], ['K2600', k2600], ['K2661', k2661]]) {
const obj = (key) => def.objects.find((o) => o.key === key);
/** An editor page connected to a demo unit. */
function page(key) {
  const box = def.simulate(), o = obj(key), ctx = { deviceId: 0, channel: 0, names: {} }, sent = [];
  const to = (msgs) => flat(msgs).flatMap((m) => { sent.push(m); return (box.handle(Uint8Array.from(m)) || []).map((r) => Uint8Array.from(r)); });
  const client = { request: async (b, opt) => { const all = to([b]); const got = all.filter((r) => opt.collect?.(null, r)); const hit = all.find((r) => !opt.match || opt.match(null, r)); if (!hit) throw new Error('no reply'); return { raw: hit, messages: got.map((raw) => ({ raw })) }; } };
  const api = { ctx, data: o.init(), g: { client, objectData: {}, emit() {} }, send: (m) => to(m), setData(d) { this.data = d; this.g.objectData[key] = d; }, confirm: async () => true };
  const set = (label, v, group) => { const p = o.params.find((x) => (x.key === label || x.label === label) && (!group || x.group === group) && !x.dynamic?.(api.data, ctx)?.hidden); assert.ok(p, label); p.set(api.data, v); return to(o.sendParam(p, v, api.data, ctx)); };
  return { unit: box, o, ctx, sent, to, api, set, async open(bank, i) { view.layer = 0; view.level = 0; view.range = 0; api.setData(await o.slots.fetch(api, bank, i)); sent.length = 0; }, held: (type, id) => box.state.mem.get(`${type}:${id}`).data, badge: () => o.badge(api.g)?.text };
}
const same = (p, type, id, why) => assert.deepEqual(Array.from(p.held(type, id)), Array.from(M.objectForm(type, p.api.data)), why);

test(`${unit}: ` + 'every parameter shows a value it offers, writes it back unchanged, and has a home section', () => {
  for (const o of def.objects) {
    const d = o.init(), keys = new Set(), sections = new Set(o.sections.map((s) => s.key));
    for (const p of o.params) {
      assert.ok(!keys.has(p.key), `${o.key} ${p.key} twice`); keys.add(p.key);
      assert.ok(sections.has(p.section), `${o.key} ${p.key}: section ${p.section}`);
      const now = p.dynamic?.(d, { names: {} }) ?? {};
      if (now.hidden || p.hidden) continue;
      const v = p.get(d), list = now.options ?? p.options, before = Uint8Array.from(d);
      if (list) assert.ok(list.some((x, i) => (Array.isArray(x) ? x[0] === v : i === v)), `${o.key} ${p.key} ${p.label}: ${v}`);
      else assert.ok(v >= (now.min ?? p.min) && v <= (now.max ?? p.max), `${o.key} ${p.key} ${p.label}: ${v}`);
      p.set(d, v);
      assert.deepEqual(d, before, `${o.key} ${p.key} ${p.label}: set to its own value`);
    }
  }
});

test(`${unit}: ` + 'objects travel as WRITE messages and come back the same', () => {
  for (const o of def.objects) {
    const d = o.init(), syx = o.toSyx(d, { deviceId: 5 });
    assert.equal(syx[2], 5);
    assert.ok(def.recognise(syx) && o.match(syx), o.key);
    const back = o.fromSyx([syx]);
    assert.deepEqual(Array.from(back.subarray(20)), Array.from(d.subarray(20)), o.key);
    const bad = Uint8Array.from(syx); bad[bad.length - 2] ^= 1;
    assert.equal(def.recognise(bad), false, 'a damaged one is not taken');
  }
});

test(`${unit}: ` + 'slots: the unit\'s IDs, fewer for the types with 8-bit IDs', () => {
  assert.equal(slotId(0, 0), 1); assert.equal(slotId(2, 5), 205);
  for (const id of [1, 99, 100, 205, 999]) assert.equal(slotId(...slotOf(id)), id);
  assert.equal(slotsIn(M.T.PROGRAM, 0), 99); assert.equal(slotsIn(M.T.PROGRAM, 3), 100);
  assert.equal(slotsIn(M.T.VELOCITY, 1), 20); assert.equal(slotsIn(M.T.EFFECT, 1), 10);
});

test(`${unit}: ` + 'live editing: bytes for a value, the whole object when its size changes, nothing for a sound from elsewhere', async () => {
  const p = page('program');
  await p.open(2, 1);
  assert.equal(p.badge(), 'Live: 201');
  p.set('Coarse', 7, 'PITCH');
  assert.equal(p.sent.at(-1)[4], MSG.LOAD); assert.ok(p.sent.at(-1).length < 40);
  same(p, 132, 201, 'one value');
  const algorithm = p.o.params.find((x) => x.label === 'Algorithm' && !x.dynamic?.(p.api.data, p.ctx)?.hidden);
  for (const v of [3, 24, 1, 12]) { p.set(algorithm.key, v); same(p, 132, 201, `algorithm ${v}`); }
  for (const a of p.o.actions.filter((x) => /layer/.test(x.label))) { await a.run(p.api); same(p, 132, 201, a.label); }
  p.to(p.o.nameField.send(M.setName(p.api.data, 'Renamed') ?? p.api.data, p.ctx));
  assert.equal(p.unit.state.mem.get('132:201').name, 'Renamed');
  assert.equal(p.badge(), 'Live: 201');
  // a sound from a file: only here until it is stored
  p.api.setData(p.o.init()); p.sent.length = 0;
  p.set('Coarse', 3, 'PITCH');
  assert.equal(p.sent.length, 0); assert.equal(p.badge(), 'Only here');
  p.to(p.o.slots.store(2, 50, p.ctx, Uint8Array.from(p.api.data)));
  same(p, 132, 250, 'stored'); assert.equal(p.badge(), 'Live: 250');
  p.set('Coarse', 5, 'PITCH'); same(p, 132, 250, 'live from then on');
});

test(`${unit}: ` + 'an object in ROM is not written; a refused change is followed by the whole object', async () => {
  const p = page('velocity');
  await p.open(0, 0);
  const q = p.o.params[0]; p.set(q.key, p.api.data[M.HEAD] === 9 ? 8 : 9);
  assert.equal(p.sent.length, 0); assert.equal(p.badge(), 'Only here');
  const s = page('setup');
  await s.open(2, 0);
  const deny = Array.from(build.dump(0, 137, 200, 0, 4)); deny[4] = MSG.DNAK; deny.splice(-2, 1, 1);
  s.o.receive(Uint8Array.from(deny));
  s.set(s.o.params.find((x) => x.section === 'z1' && x.label === 'Transpose').key, 5);
  assert.equal(s.sent.at(-1)[4], MSG.WRITE);
  same(s, 137, 200, 'whole');
});

test(`${unit}: ` + 'every other object is edited live too', async () => {
  for (const [key, bank, i] of [['setup', 2, 0], ['studio', 2, 0], ['preset', 2, 0], ['qa', 1, 0], ['keymap', 2, 0], ['intonation', 1, 0], ['velocity', 1, 0], ['pressure', 1, 0], ['effect', 1, 0]].filter(([k]) => obj(k))) {
    const p = page(key);
    const { type } = parse(p.o.toSyx(p.o.init(), {}));
    const id = [...p.unit.state.mem.values()].find((o) => o.type === type).id;
    await p.open(...slotOf(id)); void bank; void i;
    let n = 0;
    for (const q of p.o.params.slice(0, 160)) {
      const now = q.dynamic?.(p.api.data, p.ctx) ?? {};
      if (q.view || now.hidden || q.hidden) continue;
      const list = now.options ?? q.options, v = list ? (Array.isArray(list.at(-1)) ? list.at(-1)[0] : list.length - 1) : (now.max ?? q.max);
      q.set(p.api.data, v); p.to(q.sendOnly ? [] : p.o.sendParam(q, v, p.api.data, p.ctx)); n++;
      same(p, type, id, `${key} ${q.key} ${q.label}`);
    }
    assert.ok(n > 5, key); assert.match(p.badge(), /^Live/, key);
  }
  const m = page('master');
  m.api.setData(await m.o.fetch(m.api));
  m.set(m.o.params.find((x) => x.section === 'midi' && x.label === 'Transpose').key, 12);
  same(m, 100, 16, 'master');
});

test(`${unit}: ` + 'keymaps: a new range is one until its ends move', async () => {
  const p = page('keymap');
  await p.open(2, 0);
  const ranges = () => p.o.params.find((x) => x.key === 'range').dynamic(p.api.data, p.ctx).options.length, before = ranges();
  await p.o.actions[0].run(p.api);
  assert.equal(ranges(), before + 1); same(p, 133, 200, 'split');
  const lo = p.o.params.find((x) => x.key === 'lo'), at = lo.get(p.api.data);
  p.set('lo', at + 5); assert.equal(lo.get(p.api.data), at + 5); same(p, 133, 200, 'moved'); assert.match(p.badge(), /^Live/);
});

test(`${unit}: ` + 'names of a bank; the complete dump, bank by bank', async () => {
  const p = page('program'), got = [];
  await p.o.slots.scanBank(p.api, 0, (i, n) => { got[i] = n; });
  assert.equal(got.length, 99); assert.equal(got[0].trim(), unit === 'K2500' ? 'Acoustic Piano' : 'Concert Piano 1');
  assert.ok(def.fullDump.every((s, i) => s.entry || i === def.fullDump.length - 1));
  const box = def.simulate(); let n = 0;
  for (const s of def.fullDump) { const all = box.handle(s.bytes({ deviceId: 0 })).map((r) => Uint8Array.from(r)); const mine = all.filter(s.accept); n += mine.length; if (s.end) assert.ok(s.end(all.at(-1)), s.label); for (const it of def.libraryItems(mine)) assert.ok(it.object || it.kind === 'song', it.label); }
  assert.ok(n >= 11);
});

test(`${unit}: ` + 'object files: programs come in, samples stay out', () => {
  const o = obj('program'), body = M.objectForm(132, o.init()), name = [...'In A File\0'].map((c) => c.charCodeAt(0)), at = name.length + 2;
  const size = 4 + at + body.length, h = 0x8000 | (132 - 96) << 10 | 300;
  const entry = [h >> 8, h & 255, size >> 8, size & 255, at >> 8, at & 255, ...name, ...body, ...(size & 1 ? [0] : []), 0, 0, 0, 0], block = -(entry.length + 4);
  const file = Uint8Array.from([...'PRAM'].map((c) => c.charCodeAt(0)).concat(Array(28).fill(0), [block >> 24 & 255, block >> 16 & 255, block >> 8 & 255, block & 255], entry, [0, 0, 0, 0]));
  assert.equal(readDisk(file).length, 1);
  const [x] = def.files[0].patches(file);
  assert.equal(x.name, 'In A File'); assert.equal(x.object, 'program'); assert.equal(M.idOf(x.data), 300);
  assert.equal(readDisk(new Uint8Array(100)), null);
});

test(`${unit}: ` + 'translation: the shared model and back, setups with their zones', () => {
  const o = obj('program'), d = o.init(), c = o.toCommon(d);
  assert.equal(c.osc[0].wave, 'rom:Grand Piano');
  const back = o.fromCommon(c); assert.deepEqual(back.data ?? back, d, 'its own program comes back whole');
  const plain = structuredClone(c); delete plain.extra; plain.name = 'Other';
  const made = o.fromCommon(plain); assert.equal(M.layersOf(made.data ?? made), 1); assert.ok(made.report);
  const s = obj('setup'), sc = s.toCommon(s.init()); sc.parts[0].low = 40; sc.parts[0].channel = 4; delete sc.extra;
  const sd = s.fromCommon(sc).data, z = M.zoneAt(0); assert.equal(sd[z + 0xf], 40); assert.equal(sd[z + 1], 5);
});
test(`${unit}: ` + 'settings that move others with them, as the unit\'s own edit does', () => { // numbers from its set routines, run on zeroed data
  const P = def.objects[0], by = (k) => P.params.find((p) => p.key === k), L = M.layerAt(0);
  view.layer = 0;
  let d = P.init(); d[L + 0x92] = 0; d[L + 0xa0] = 0; d[L + 0xa2] = 0; by('83.7').set(d, -60);
  assert.deepEqual([d[L + 0x92], d[L + 0xa0], d[L + 0xa2]], [60, 196, 196], 'timbre shift');
  d = P.init(); d[L + 4] = 60; d[L + 5] = 72; by('82.0').set(d, 100); assert.equal(d[L + 4], 72); by('82.1').set(d, 5); assert.equal(d[L + 5], 72);
  const at = M.HEAD; d = P.init(); d[at + 0xfb] = 79; d[at + 0xfc] = 14; d[L + 0x92] = 40; d[L + 0xa2] = 0; d[at + 0x148] = 0; d[L + 0xb2] = 0;
  by('95.5').set(d, 1); assert.deepEqual([d[at + 0xfc], d[at + 0x148], d[L + 0x92], d[L + 0xb2]], [0x8e, 40, 0, 40], 'swap');
  by('95.5').set(d, 0); assert.deepEqual([d[at + 0xfc], d[at + 0x148], d[L + 0x92], d[L + 0xb2]], [14, 0, 40, 0], 'and back');
  by('95.3').set(d, 24); assert.equal(d[L + 0x92], 12, 'tone wheels');
  for (const [v, code, flag] of [[2, 23, 16], [1, 23, 0], [3, 27, 0], [4, 29, 0]]) { by('95.1').set(d, v); assert.deepEqual([d[L + 0xb1], d[L + 0x9b] & 16, by('95.1').get(d)], [code, flag, v]); }
  // the organ's pitch lies twice: the keymap's wheels and the lower ones, which the unit's hook keeps together
  d = P.init(); by('95.0').set(d, 1); const low = () => [2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((i) => d[L + 0xb0 + i]), up = () => [2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((i) => d[L + 0xa0 + i]);
  for (let i = 2; i < 12; i++) d[L + 0xb0 + i] = d[L + 0xa0 + i] = 0;
  d[at + 0x148] = 0; by('102.0').set(d, 7); assert.deepEqual([d[L + 0xa2], d[L + 0xb2]], [7, 7], 'Coarse'); by('95.8').set(d, 5); assert.deepEqual([d[at + 0x148], d[L + 0xa2], d[L + 0xb2]], [5, 7, 12], 'LowerXpose'); by('102.0').set(d, 2); assert.equal(d[L + 0xb2], 7);
  d[L + 0xa4] = 9; d[L + 0xa5] = 8; d[L + 0xb4] = 3; d[L + 0xb5] = 4; for (let n = 1; n < 8; n++) { const p = by(`102.${n}`); p.set(d, p.get(d) === 1 ? 2 : 1); }
  assert.deepEqual([low().slice(1, 2), low().slice(4)], [up().slice(1, 2), up().slice(4)], 'Fine and the sources'); assert.deepEqual([d[L + 0xb4], d[L + 0xb5], d[L + 0xa4], d[L + 0xa5]], [3, 4, 9, 8], 'the key and velocity bytes stay apart');
  // settings the unit reads and has no page for: each in its own byte
  for (const [k, o, v] of [['tilt', at + 0x10b, 5], ['tiltfreq', at + 0x10c, 60], ['clicktrim', at + 0x117, 3], ['kb.up.xposefine', L + 0x93, 5], ['kb.up.keytrk', L + 0xa4, 5], ['kb.up.veltrk', L + 0xa5, 5], ['kb.up.finehz', L + 0xaf, 5], ['kb.low.keytrk', L + 0xb4, 5], ['kb.low.veltrk', L + 0xb5, 5], ['kb.low.finehz', L + 0xbf, 5]]) {
    const p = by(k), was = Uint8Array.from(d); d[o] = was[o] = 0; p.set(d, v); assert.deepEqual([[...d.keys()].filter((i) => d[i] !== was[i]), p.get(d)], [[o], v], k);
  }
  d = P.init(); d[L + 8] = 0xbf; by('catch').set(d, 1); assert.equal(d[L + 8], 0xff, 'Pedal Catch off'); by('catch').set(d, 0); assert.equal(d[L + 8], 0xbf); by('xposefine').set(d, -3); assert.equal(d[L + 0x93], 253);
  assert.match(by('98.1').help, /TypeA/); assert.match(by('102.0').help, /./);
  d = P.init(); view.layer = 0; d[L + 0xae] = 1; d[L + 0xe1] = 1;
  const S = def.objects[1], z = (k) => S.params.find((p) => p.key === k); d = S.init(); d[M.HEAD + 5] = 3;
  z('z1.45.0').set(d, 754); assert.deepEqual([d[M.zoneAt(0) + 5], d[M.zoneAt(0) + 6]], [7, 54], 'bank and program follow');
  z('z1.45.4').set(d, 2); z('z2.45.4').set(d, 2); assert.deepEqual([z('z1.45.4').get(d), z('z2.45.4').get(d)], [0, 2], 'one solo');
});
}
