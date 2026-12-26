// Alesis DM Pro editor (js/devices/defs/alesis-dmpro.js): messages, every parameter's bits, the demo unit, slots, the library
// and the translators. The check against the unit's own OS is in alesis-dmpro-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import def, { _test as T } from '../js/devices/defs/alesis-dmpro.js';

const [KIT, DRUM, SETUP] = def.objects, H = [0xf0, 0, 0, 0x0e, 0x19];
const eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), m);
const P = (obj, key) => obj.params.find((p) => p.key === key), at = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p);
const list = (o) => (Array.isArray(o[0]) ? o : [o]);
function apiOf(sim, sent = []) {
  const send = (m) => { sent.push(Uint8Array.from(m)); return (sim.handle(Uint8Array.from(m)) || []).map((x) => Uint8Array.from(x)); };
  const g = { objectData: {}, loadedKeys: new Set(), setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); } };
  return { g, ctx: {}, request: async (b, match, dec) => { const r = send(b).find(match); if (!r) throw new Error('no reply'); return dec(r); }, send: (o) => { for (const m of list(o)) send(m); } };
}

test('DM Pro: messages', () => {
  T.unit.pad = 0;
  const lengths = [[KIT.sendAll.build(KIT.init())[0], 648], [KIT.sendAll.build(KIT.init())[1], 36], [DRUM.sendAll.build(DRUM.init()), 198]];
  for (const [m, n] of lengths) { assert.equal(m.length, n); eq(m.slice(0, 5), H); assert.ok(def.recognise(Uint8Array.from(m))); }
  // function 2 page 0, pad 5, value 99; function 17 (trigger 13), page 2; a negative value has its eighth bit beside the pad
  eq(P(KIT, 'p6.vol').send(99, {}, KIT.init()), [...H, 0x10, 0x12, 0x00, 5 << 1, 99, 0xf7]);
  eq(P(KIT, 't13.note').send(3, {}, KIT.init()), [...H, 0x10, 0x41, 0x40, 0, 3, 0xf7]);
  eq(P(DRUM, 's3.detune').send(-2, {}, DRUM.init()), [...H, 0x10, 0x22, 0x21, 1, 126, 0xf7]);
  assert.equal(def.fullDump.length, 128 + 128 + 2);
  assert.ok(def.fullDump.every((s) => s.entry));
});

test('DM Pro: every parameter reads back what is written and touches no other', () => {
  for (const obj of def.objects) {
    const keys = new Set(), base = obj.init();
    for (const p of obj.params) {
      assert.ok(!keys.has(p.key), p.key); keys.add(p.key);
      if (/^p(?!1\.|64\.)\d/.test(p.key)) continue; // the pads are alike
      const d = Uint8Array.from(base), q = at(p, d), before = obj.params.map((x) => readParam(d, x));
      const { min, max } = paramRange(q), vals = q.options ? [q.options[0][0], q.options.at(-1)[0]] : [min, max];
      for (const v of vals) { writeParam(d, q, v); assert.equal(readParam(d, q), v, `${p.key} = ${v}`); assert.ok(formatParam(q, v) !== ''); }
      const free = /type$|group$|^pitch\.(speed|depth|tuning|decay)$/; // these change others by design
      if (!free.test(p.key)) obj.params.forEach((x, i) => { if (x !== p) assert.equal(readParam(d, x), before[i], `${p.key} changed ${x.key}`); });
    }
  }
});

test('DM Pro: the demo unit holds what each message says', () => {
  for (const obj of def.objects) {
    const sim = def.simulate(), st = sim.state; T.unit.pad = 2; T.last.setup = null; T.last.at = -Infinity;
    const read = { kit: () => T.joinKit(st.kit, st.fx), drum: () => st.pads[2], setup: () => T.joinSetup(st.global, st.triggers) }[obj.key];
    const d = Uint8Array.from(read());
    for (const p of obj.params) {
      const q = at(p, d); if (q.hidden || /^p(?!1\.|40\.)\d/.test(p.key)) continue;
      const { min, max } = paramRange(q), vals = q.options ? [q.options[0][0], q.options.at(-1)[0]] : [min, max];
      for (const v of vals) {
        if (/group$/.test(p.key) && v > 12) continue; // no card
        writeParam(d, q, v); for (const m of list(p.send(v, {}, d))) sim.handle(Uint8Array.from(m));
        eq(read(), d, `${p.key} = ${v}`);
      }
    }
  }
  T.unit.pad = 0;
});

test('DM Pro: only the values of the chosen effect types show, and only their pages are sent', () => {
  const d = KIT.init(), pages = new Set(), type = (k, v) => P(KIT, k).set(d, v);
  for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++) {
    type('rev.type', r); type('pitch.type', c);
    for (const p of KIT.params.filter((x) => x.section === 'fx' && !at(x, d).hidden)) for (const m of list(p.send(0, {}, d))) pages.add(`${r}/${c} ${m[6] & 15}.${m[7] & 15}`);
  }
  // a page a type does not have stops the unit: 0-9 for the reverbs, 8 for GATE and REVERSE (and LARGE, without density)
  assert.ok(!pages.has('5/0 0.9') && !pages.has('6/0 0.9') && !pages.has('4/0 0.9') && pages.has('0/0 0.9') && !pages.has('0/4 3.6') && pages.has('0/3 3.7'));
  type('rev.type', 6); assert.ok(at(P(KIT, 'rev.low'), d).hidden); assert.ok(!at(P(KIT, 'rev.density'), d).hidden);
});

test('DM Pro: slots, presets and unstored changes on the demo unit', async () => {
  const sim = def.simulate(), sent = [], api = apiOf(sim, sent); T.unit.pad = 4;
  const k = await KIT.slots.fetch(api, 0, 3); KIT.nameField.set(k, 'My kit'); api.send(KIT.slots.store(0, 9, {}, k));
  assert.equal(await KIT.slots.fetchName(api, 0, 9), 'My kit'); await KIT.slots.play(api, 0, 9); eq(await KIT.fetch(api), k);
  const e = await DRUM.fetch(api); T.sndSet(e, 1, 'vol', 12); api.send(DRUM.sendAll.build(e));
  assert.equal(T.drumName(await DRUM.slots.fetch(api, 0, 0)), T.PRESETS[0][0]);
  eq(await DRUM.fetch(api), e); eq(await KIT.fetch(api), k);
  api.send(DRUM.slots.store(12, 7, {}, e)); eq(await DRUM.slots.fetch(api, 12, 7), e);
  await DRUM.slots.play(api, 12, 7); assert.equal(T.padGet(api.g.objectData.kit, 4, 'group'), 12); assert.equal(T.padGet(api.g.objectData.kit, 4, 'drum'), 7);
  // the setup is not sent when the unit does not answer
  sent.length = 0; const deaf = { ...api, data: T.initSetup(), request: async () => { throw new Error('no reply'); } };
  await assert.rejects(SETUP.actions[0].run(deaf)); assert.equal(sent.length, 0);
  T.unit.pad = 0;
});

test('DM Pro: the panel follows the note chosen on the Drum page', async () => {
  const drum = def.objects.find((o) => o.key === 'drum'), sent = [], was = T.unit.pad;
  T.unit.pad = 20;
  await drum.fetch({ request: async () => T.initDrum(), send: (m) => sent.push(m) });
  T.unit.pad = was;
  assert.deepEqual(sent, [[0xf0, 0, 0, 0x0e, 0x19, 0x18, 53, 0xf7]]);
});
test('DM Pro: values of a trigger setup go to that setup', () => {
  const d = T.initSetup(), sim = def.simulate(); T.last.setup = null; T.last.at = -Infinity;
  const m = P(SETUP, 's3.t1.xtalk').send(-10, {}, d);
  assert.equal(m.length, 3); // the setup, the value, and the gain's page, as the unit listens while Crosstalk shows
  for (const x of m) sim.handle(Uint8Array.from(x));
  assert.equal(sim.state.global[7], 2); assert.equal(sim.state.triggers[2 * 82 + 3], 50); assert.equal(d[7], 2);
});

test('DM Pro: files and the library', () => {
  const sim = def.simulate(), all = sim.handle(Uint8Array.from(T.msg.request(0x0c))).map((x) => Uint8Array.from(x));
  assert.equal(all.length, 258); assert.equal(all.reduce((a, x) => a + x.length, 0), 69525);
  const items = def.libraryItems(all);
  assert.equal(items.filter((x) => x.object === 'drum').length, 128); assert.equal(items.filter((x) => x.object === 'kit').length, 64); assert.equal(items.filter((x) => x.object === 'setup').length, 1);
  assert.equal(items.reduce((a, x) => a + x.msgs.length, 0), 258);
  for (const m of all) assert.match(def.describe(m), /DM Pro/);
  for (const obj of def.objects) { const d = obj.init(), f = obj.toSyx(d), msgs = []; let s = 0; f.forEach((x, i) => { if (x === 0xf7) { msgs.push(Uint8Array.from(f.slice(s, i + 1))); s = i + 1; } }); eq(obj.fromSyx(msgs), d); }
});

test('DM Pro: translators', () => {
  const k = KIT.init(), c = JSON.parse(JSON.stringify(KIT.toCommon(k)));
  eq(KIT.fromCommon(c, KIT.init()).data, k);
  delete c.extra; const r = KIT.fromCommon(c, KIT.init()), b = KIT.toCommon(r.data);
  assert.equal(b.name, c.name); assert.deepEqual(b.notes.map((n) => n.name).filter((n) => !/USR/.test(n)), c.notes.map((n) => n.name).filter((n) => !/USR/.test(n)));
  const odd = KIT.fromCommon({ kind: 'rhythm', name: 'GM', notes: [{ note: 36, name: 'Standard Kick 1', level: 0.5 }, { note: 42, name: 'Closed Hi-Hat', muteGroup: 1 }, { note: 20, name: 'Snare' }] }, KIT.init());
  assert.ok([0, 1].includes(T.padGet(odd.data, 3, 'group'))); assert.equal(T.padGet(odd.data, 9, 'group'), 5); assert.equal(T.padGet(odd.data, 0, 'on'), 0);
  assert.match(odd.report.dropped.join(), /20/);
  const d = DRUM.init(); T.sndSet(d, 1, 'on', 1); T.sndSet(d, 1, 'group', 5); T.sndSet(d, 1, 'sound', 9); T.sndSet(d, 1, 'semi', -7); T.sndSet(d, 0, 'freq', 40); T.sndSet(d, 0, 'aenv.decay', 12);
  const x = JSON.parse(JSON.stringify(DRUM.toCommon(d))); eq(DRUM.fromCommon(x, DRUM.init()).data, d);
  delete x.extra; const y = DRUM.fromCommon(x, DRUM.init()).data;
  for (const [s, key] of [[1, 'group'], [1, 'sound'], [1, 'semi'], [0, 'freq'], [0, 'aenv.decay']]) assert.equal(T.sndGet(y, s, key), T.sndGet(d, s, key), key);
  assert.equal(DRUM.category(d), 'drums');
});
