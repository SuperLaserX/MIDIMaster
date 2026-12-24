// Alesis D4 and DM5 editors (js/devices/defs/alesis-drum-module.js): messages, the drum set's bytes, the demo unit,
// the Setup page, the library and the translators. The checks against the units' own OS are in alesis-d4-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';
import { cleanSet, pitchText } from '../js/devices/defs/alesis-drum-module.js';
import d4, { _test as A } from '../js/devices/defs/alesis-d4.js';
import dm5, { _test as B } from '../js/devices/defs/alesis-dm5.js';

const UNITS = [['D4', d4, A, 0x06, 501], ['DM5', dm5, B, 0x13, 548]];
const eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), m);
const P = (obj, key) => obj.params.find((p) => p.key === key);
/** Set n of the demo unit (made up). */
const madeSet = (T, n) => Uint8Array.from(T.simulate().state.sets[n]);

/** The api of fetch / play / store with the demo unit behind it. */
function apiOf(sim, sent = []) {
  const send = (m) => { sent.push(Uint8Array.from(m)); return (sim.handle(Uint8Array.from(m)) || []).map((x) => Uint8Array.from(x)); };
  const g = { objectData: {}, setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); } };
  return { g, ctx: {}, request: async (b, match, dec) => { const r = send(b).find(match); if (!r) throw new Error('no reply'); return dec(r); }, send: (ms) => { for (const m of Array.isArray(ms[0]) ? ms : [ms]) send(m); } };
}

for (const [name, def, T, model, voices] of UNITS) {
  const [set, setup] = def.objects;

  test(`${name}: messages carry the model, the checksum and channel 7F`, () => {
    const m = T.msg.edit(madeSet(T, 0));
    assert.equal(m.length, 343);
    eq(m.slice(0, 7), [0xf0, 0, 0, 0x0e, model, 0x7f, 1]);
    assert.equal(m[341], m.slice(7, 341).reduce((a, x) => a + x, 0) & 0x7f);
    eq(T.msg.request(0x60 + 20), [0xf0, 0, 0, 0x0e, model, 0x7f, 0x74, 0xf7]);
    // changing a setting never sends the set number: it would change only the number shown
    eq(P(setup, 'thru').send(1, {}, T.initSetup()), [0xf0, 0, 0, 0x0e, model, 0x7f, 0, 4, 0, 0xf7]);
  });

  test(`${name}: every parameter reads back what is written, and touches no other`, () => {
    assert.equal(P(set, 'n0.voice').options.length, voices);
    for (const obj of def.objects) {
      const keys = new Set();
      for (const p of obj.params) {
        assert.ok(!keys.has(p.key), p.key); keys.add(p.key);
        const d = obj.init(), before = obj.params.map((q) => readParam(d, q));
        const vals = p.options ? [p.options[0][0], p.options[p.options.length - 1][0]] : [paramRange(p).min, paramRange(p).max];
        for (const v of vals) {
          writeParam(d, p, v);
          assert.equal(readParam(d, p), v, `${p.key} = ${v}`);
        }
        if (p.key.startsWith('n3.') || !/^n\d/.test(p.key)) obj.params.forEach((q, i) => { if (q !== p) assert.equal(readParam(d, q), before[i], `${p.key} changed ${q.key}`); });
      }
    }
  });

  test(`${name}: reading, storing and playing sets on the demo unit`, async () => {
    const sim = def.simulate(), sent = [], api = apiOf(sim, sent);
    eq(await setup.fetch(api), T.initSetup());
    const d = await set.slots.fetch(api, 0, 4);
    set.nameField.set(d, 'My set');
    api.send(set.slots.store(0, 9, {}, d));
    eq(await set.slots.fetch(api, 0, 9), d);
    assert.equal(set.slots.name(d), 'My set');
    api.g.setObjectData('system', T.initSetup());
    await set.slots.play(api, 0, 9);
    eq(sim.state.edit, d);
    assert.equal(sim.state.system[2], 9);
    assert.equal(sim.state.system[0] & 0x10, 0, 'not marked as changed');
    assert.equal(readParam(api.g.objectData.system, P(setup, 'current')), 9);
    // no reply to a read: nothing is written
    const dead = apiOf({ handle: () => [] }, []);
    const log = [];
    dead.send = (m) => log.push(m);
    await assert.rejects(set.slots.play(dead, 0, 1));
    assert.equal(log.length, 0);
  });

  test(`${name}: an edit marks the Setup page's set as changed, so sending settings keeps the unit's mark`, () => {
    const data = { system: T.initSetup() }, d = madeSet(T, 0);
    writeParam(d, P(set, 'n0.vol'), 12);
    P(set, 'n0.vol').send(12, { data }, d);
    assert.equal(readParam(data.system, P(setup, 'edited')), 1);
    assert.equal(P(setup, 'thru').send(0, {}, data.system)[7] & 0x10, 0x10);
  });

  test(`${name}: whatever is sent passes the unit's checks`, () => {
    const sim = def.simulate();
    for (let k = 0; k < 40; k++) {
      const raw = Uint8Array.from({ length: 334 }, (_, i) => (i * 37 + k * 91 + (i * i) % 101) & 0xff);
      const c = cleanSet(raw, T.COUNTS);
      eq(cleanSet(c, T.COUNTS), c, 'cleaning twice changes nothing');
      sim.handle(Uint8Array.from(T.msg.edit(raw)));
      eq(sim.state.edit, c);
    }
    assert.equal(sim.state.errors, 0);
    for (let n = 0; n < 21; n++) eq(cleanSet(madeSet(T, n), T.COUNTS), madeSet(T, n));
  });

  test(`${name}: a complete dump reads into library entries and sends back`, async () => {
    const sim = def.simulate();
    sim.handle(Uint8Array.from(T.msg.set(3, madeSet(T, 8))));
    const results = def.fullDump.map((s) => ({ step: s, messages: sim.handle(Uint8Array.from(s.bytes({}))).map((m) => Uint8Array.from(m)).filter(s.accept) }));
    assert.ok(results.every((r) => r.messages.length === 1));
    assert.deepEqual([...new Set(def.fullDump.map((s) => s.entry))], ['Setup', 'Edit buffer', 'Drum sets']);
    const sys = results.at(-1).messages[0];
    assert.notEqual(sys[6], 0, 'the system dump comes with the op byte of the dump before it');
    await def.afterFullDump({ results });
    assert.equal(results.at(-1).messages[0][6], 0);
    const msgs = results.flatMap((r) => r.messages);
    for (const m of msgs) { assert.ok(def.recognise(m)); assert.ok(def.describe(m)); }
    const items = def.libraryItems(msgs);
    assert.equal(items.filter((x) => x.object === 'set').length, 22);
    const other = def.simulate();
    other.state.edit = madeSet(T, 5); other.state.sets.reverse();
    for (const m of msgs) other.handle(m);
    eq(other.state.edit, sim.state.edit);
    other.state.sets.forEach((d, i) => eq(d, sim.state.sets[i]));
    eq(setup.fromSyx(msgs), T.initSetup());
  });

  test(`${name}: the notes table: 61 rows from the root, each named by its voice`, () => {
    const d = madeSet(T, 0);
    writeParam(d, P(set, 'root'), 40);
    const [map] = set.kit.maps(d);
    assert.equal(map.kit.notes.length, 61);
    assert.equal(map.kit.notes[0].note, 40);
    assert.ok(P(set, 'n2.voice').options.find(([v]) => v === readParam(d, P(set, 'n2.voice')))[1].endsWith(` ${map.kit.notes[2].label}`));
    assert.equal(set.kit.param(map.key, 'pan', 42).key, 'n2.pan');
    assert.ok(!set.kit.param(map.key, 'pan', 39) && !set.kit.param(map.key, 'pan', 101));
    const t = d[17];
    assert.match(map.kit.notes[t].title, /trigger 1/);
    // the notes play on the unit's own channel
    const s = T.initSetup();
    writeParam(s, P(setup, 'channel'), 5);
    assert.equal(set.kit.channel(map.key, { channel: 0, loadedKeys: new Set(['system']), objectData: { system: s } }), 4);
    assert.equal(set.kit.channel(map.key, { channel: 9, loadedKeys: new Set(), objectData: {} }), 9);
  });

  test(`${name}: Head Library: exact between the same units; a set of another device by note and name`, () => {
    const d = madeSet(T, 10), c = set.toCommon(d);
    assert.equal(c.kind, 'rhythm');
    assert.equal(c.notes.length, 61);
    eq(set.fromCommon(c, set.init()).data, d);
    const r = set.fromCommon({ kind: 'rhythm', name: 'Kit from elsewhere', notes: [{ note: 36, name: 'Kick 808', level: 1, pan: -1, coarse: -2, fine: -50, muteGroup: 1 }, { note: 38, name: 'Snare tight', level: 0.5 }, { note: 5, name: 'Low' }] }, set.init());
    const v = (k) => readParam(r.data, P(set, k));
    assert.equal(T.VOICES[v('n0.voice') >> 7][0], 'Kik');
    assert.equal(T.VOICES[v('n2.voice') >> 7][0], 'Snr');
    assert.deepEqual([v('n0.vol'), v('n0.pan'), v('n0.pitch'), v('n0.mode'), v('n2.vol')], [99, 0, -250, 2, 50]);
    assert.equal(set.name(r.data), 'Kit from elsew');
    assert.ok(r.report.dropped.some((x) => /note 5/.test(x)));
  });
}

test('D4 and DM5: a set crosses over with its notes, levels, pan, pitch and modes, the voices by name', () => {
  const src = madeSet(A, 3), r = dm5.objects[0].fromCommon(d4.objects[0].toCommon(src), dm5.objects[0].init());
  for (let i = 0; i < 61; i++) {
    const a = 29 + 5 * i;
    eq([r.data[a], r.data[a + 1] & 0x78, r.data[a + 3], r.data[a + 4]], [src[a], src[a + 1] & 0x78, src[a + 3], src[a + 4]]);
    const from = A.VOICES[src[a + 1] & 7][0], to = B.VOICES[r.data[a + 1] & 7][0];
    if (from !== 'Cym') assert.ok(from === to || A.VOICES[src[a + 1] & 7][1][src[a + 2]] === B.VOICES[r.data[a + 1] & 7][1][r.data[a + 2]], `${from} -> ${to}`);
  }
  eq(r.data.slice(14, 29), src.slice(14, 29));
  assert.ok(r.report.approximated.length);
});

test('DM5: takes a D4 trigger setup, and keeps it under its own model byte', () => {
  const m = Uint8Array.from(A.msg.triggers(A.initSetup()));
  assert.ok(dm5.isOwn(m) && B.isTriggers(m) && !dm5.recognise(m));
  assert.equal(dm5.libraryItems([m])[0].msgs[0][4], 0x13);
  assert.ok(!A.isTriggers(Uint8Array.from(B.msg.triggers(B.initSetup()))));
  const s = dm5.simulate();
  assert.equal(s.handle(Uint8Array.from(B.msg.request(0x42))).length, 2, 'the DM5 answers with its own dump and a D4\'s');
});

test('pitch as the display writes it', () => {
  assert.deepEqual([-400, -399, -100, -1, 0, 1, 399].map(pitchText), ['-4.00', '-3.99', '-1.00', '-0.01', '+0.00', '+0.01', '+3.99']);
});
