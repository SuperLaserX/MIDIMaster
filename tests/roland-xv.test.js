// The Roland XV editors (XV-88, XV-3080, XV-5050, XV-5080) with their simulators: connecting, banks, names, effects, files,
// translators, imports. What the units' own code does with the messages: tests/roland-xv-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseDt1, addrToInt } from '../js/core/midi/roland.js';
import { changeMessages } from '../js/devices/generic/generator.js';
import { fxFirst, fxTypes, fxMove, FX } from '../js/devices/defs/roland-xv-map.js';
import jv2080 from '../js/devices/defs/roland-jv2080.js';

const M = {};
for (const m of ['88', '3080', '5050', '5080']) { const x = await import(`../js/devices/defs/roland-xv-${m}.js`); M[m] = { def: x.default, T: x._test }; }
const XV = [0x00, 0x10];
const newCtx = () => ({ deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} });
const ctx = newCtx();
const obj = (def, k) => def.objects.find((o) => o.key === k);
const par = (o, section, label) => o.params.find((p) => p.section === section && p.label.toLowerCase() === label.toLowerCase());
const KINDS = ['system', 'patch', 'performance', 'rhythm'];

async function context(m) {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const errors = [];
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 1e6 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } },
    setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: `roland-xv-${m}`, model: `XV-${m}`, sysex: '41' }, M[m].def);
  g.client.setSettings({ minGap: 1 }); g.client.gapAfterFn = null;
  g.renderStatus = () => {};
  return { g, errors, host };
}

for (const [m, { def, T }] of Object.entries(M)) {
  test(`XV-${m}: connecting reads the objects; sounds load; reading names puts the edited sound back`, async () => {
    const { objectApi } = await import('../js/devices/generic/objects.js');
    const { g, errors, host } = await context(m);
    const done = new Promise((r) => g.on('standard-loaded', r));
    await g.connect();
    await done;
    assert.deepEqual(errors, []);
    assert.deepEqual([...g.loadedKeys], ['system', 'patch', 'performance']);
    const patch = obj(def, 'patch');
    const api = objectApi(g, patch);
    api.toast = () => {};
    const at = (k, l) => T.BANKS[k].findIndex((b) => b.label === l);
    assert.equal(patch.name(await patch.slots.fetch(api, 0, 4)).trim(), 'User 005');
    assert.equal(patch.name(await patch.slots.fetch(api, at('patch', 'GM2'), 0)).trim(), T.BANKS.patch[at('patch', 'GM2')].known[0].trim());
    assert.equal(T.BANKS.patch.some((b) => b.card), m !== '5050');
    if (m !== '5050') await assert.rejects(patch.slots.fetch(api, at('patch', 'CARD A'), 0), /memory card/);
    const srx = T.BANKS.patch.findIndex((b) => /SRX/.test(b.board));
    await assert.rejects(patch.slots.fetch(api, srx, 0), /board/);
    // the edited patch and the selection survive reading the names of a preset bank
    const send = (p, v) => { writeParam(api.ctx.data.patch, p, v); p.after?.(api.ctx.data.patch, v); api.send(p.send(v, api.ctx, api.ctx.data.patch)); };
    await patch.slots.fetch(api, 0, 9);
    send(par(patch, 't0', 'Cutoff frequency'), 33);
    const held = await patch.fetch(api);
    const got = {};
    await patch.slots.scanBank(api, at('patch', 'PR-A'), (i, n) => { got[i] = n; }, () => Object.keys(got).length >= 3);
    assert.deepEqual(Object.values(got).map((s) => s.trim()), ['PR-A 001', 'PR-A 002', 'PR-A 003']);
    assert.deepEqual(Array.from(await patch.fetch(api)), Array.from(held));
    assert.equal(par(patch, 't0', 'Cutoff frequency').read(held), 33);
    assert.deepEqual(Array.from((await obj(def, 'system').fetch(api)).slice(18, 21)), [87, 0, 9]);
    assert.equal(host.device.value.xvNames['patch 87/64'].length, 3);
    // the same on a part of the performance
    T.target.patch.key = 'p2'; T.target.patch.part = 2;
    try {
      assert.equal(patch.name(await patch.slots.fetch(api, 0, 11)).trim(), 'User 012');
      const perf = await obj(def, 'performance').fetch(api);
      assert.deepEqual(Array.from(perf.slice(T.PART[2].offset + 4, T.PART[2].offset + 7)), [87, 0, 11]);
      assert.equal((await obj(def, 'system').fetch(api))[0], 0, 'performance mode');
    } finally { T.target.patch.key = 'patch'; T.target.patch.part = null; }
    const rhythm = obj(def, 'rhythm');
    assert.equal(rhythm.name(await rhythm.slots.fetch(objectApi(g, rhythm), 0, 1)).trim(), 'Drums 2');
    const perf = obj(def, 'performance');
    assert.equal(perf.name(await perf.slots.fetch(objectApi(g, perf), 0, 63)).trim(), 'Perform 064');
    // store writes a user memory and nothing else
    api.send(patch.slots.store(0, 20, api.ctx, held));
    assert.equal((await patch.slots.fetchName(api, 0, 20)).trim(), 'User 010');
    assert.equal((await patch.slots.fetchName(api, 0, 21)).trim(), 'User 022');
    g.destroy();
  });

  test(`XV-${m}: every byte has one parameter, in range and in its list, with a text of its own`, () => {
    for (const key of KINDS) {
      const o = obj(def, key);
      const d = o.init();
      const seen = new Uint8Array(o.size);
      const c = { ...newCtx(), data: { [key]: d } };
      for (const p of o.params) {
        for (let i = 0; i < (p.size || p.nibbles || 1); i++) seen[p.offset + i]++;
        const q = { ...p, ...(p.dynamic?.(d, c) || {}) };
        assert.ok(p.label && !/undefined|\bnull\b/.test(p.label), `${key} ${p.section} ${p.label}`);
        if (q.hidden) continue;
        const v = p.get ? p.get(d) : readParam(d, p);
        assert.ok(q.options || (v >= q.min && v <= q.max), `${key} ${p.section} ${p.label} ${v}`);
        if (q.options) assert.ok(q.options.some(([x]) => x === v), `${key} ${p.section} ${p.label} ${v} in its list`);
        if (q.format) for (const x of [q.min, v, q.max]) assert.doesNotMatch(String(q.format(x)), /undefined|NaN/, `${key} ${p.section} ${p.label} ${x}`);
      }
      const bad = [...seen].findIndex((n) => n !== 1);
      assert.equal(bad, -1, `${key} byte ${bad}: ${seen[bad]} parameters`);
    }
  });

  test(`XV-${m}: every effect type has its own parameters, lists and first values`, () => {
    const patch = obj(def, 'patch');
    for (const kind of ['mfx', 'chorus', 'reverb']) {
      const type = patch.params.find((p) => p.fx === kind);
      const d = patch.init();
      const c = { ...newCtx(), data: { patch: d } };
      for (let t = type.min; t <= type.max; t++) {
        writeParam(d, type, t); type.after(d, t);
        for (let i = 1; i <= FX[kind].params; i++) {
          const p = par(patch, 'mfx', `${FX[kind].name} parameter ${i}`);
          const q = { ...p, ...p.dynamic(d, c) };
          if (q.hidden) continue;
          const v = readParam(d, p);
          if (q.options) assert.ok(q.options.some(([x]) => x === v), `${kind} ${t} ${q.label} ${v}`);
          else assert.ok(v >= q.min && v <= q.max, `${kind} ${t} ${q.label} ${v}`);
          if (q.format) assert.doesNotMatch(`${q.format(q.min)}${q.format(v)}${q.format(q.max)}`, /undefined|NaN/);
        }
      }
    }
  });

  test(`XV-${m}: an effect type chosen on the page brings its first values; loaded, sent whole, translated or gone back to, a sound keeps its own`, () => {
    for (const key of ['patch', 'performance', 'rhythm']) {
      const o = obj(def, key);
      for (const kind of ['mfx', 'chorus', 'reverb']) {
        const type = o.params.find((p) => p.fx === kind);
        const block = type.typeOffset + FX[kind].first;
        const values = (d) => [readParam(d, type), ...d.slice(block, block + FX[kind].params * 4)];
        const own = o.init();
        writeParam(own, type, 1);
        own.set(fxFirst(m, kind, 1), block);
        own[block + 3] ^= 1; // a value that is not the first one
        const temp = addrToInt(type.send(1, ctx, own)[0].slice(6, 10)) - type.offset;
        const unit = (d, msgs) => { const mem = Uint8Array.from(d); for (const x of msgs) { const p = parseDt1(Uint8Array.from(x), XV); assert.ok(p.ok); mem.set(p.data, addrToInt(p.addr) - temp); } return mem; };
        const other = Uint8Array.from(own);
        writeParam(other, type, 2); type.after(other, 2);
        assert.deepEqual(values(other), [2, ...fxFirst(m, kind, 2)], 'chosen');
        assert.deepEqual(values(unit(own, type.send(2, ctx, other))), values(other), 'chosen, sent');
        assert.deepEqual(values(o.fromSyx(o.sendAll.build(own, ctx).map((x) => Uint8Array.from(x)))), values(own), 'whole');
        assert.deepEqual(values(o.fromCommon(o.toCommon(own), o.init()).data), values(own), 'translated');
        const back = changeMessages(o, other, own, ctx, { partial: true }).flatMap((x) => x.out).filter((x) => { const a = addrToInt(x.slice(6, 10)) - temp; return a >= type.offset && a < block + FX[kind].params * 4; });
        assert.deepEqual(values(unit(other, back)), values(own), 'gone back to');
      }
    }
  });

  test(`XV-${m}: files and translators give every byte back; the MIDI channels page finds its parts`, () => {
    for (const key of KINDS) {
      const o = obj(def, key);
      const d = o.init();
      for (const p of o.params) if (!p.get && p.group !== 'Name') writeParam(d, { ...p, options: undefined, dynamic: undefined }, p.max);
      const msgs = o.sendAll.build(d, ctx).map((x) => Uint8Array.from(x));
      assert.deepEqual(Array.from(o.fromSyx(msgs)), Array.from(d), key);
      assert.ok(msgs.every((x) => def.recognise(x) && x.length <= 256 + 12));
      assert.deepEqual(def.libraryItems(msgs).map((x) => x.object), [key]);
      if (!o.toCommon) continue;
      assert.deepEqual(Array.from(o.fromCommon(o.toCommon(d), o.init()).data), Array.from(d), key);
      const c = o.toCommon(d); delete c.extra;
      const x = o.fromCommon(c, o.init()).data;
      for (const p of o.params) { const v = p.get ? p.get(x) : readParam(x, p); assert.ok(v >= p.min && v <= p.max, `${key} ${p.section} ${p.label} ${v}`); }
    }
    const { multi, params } = obj(def, 'performance');
    for (let i = 0; i < multi.count; i++) for (const col of multi.columns) for (const l of col.params) assert.ok(params.some((p) => p.section === multi.section(i) && p.label === l), l);
  });
}

test('sounds pass between the four units and come in from a JV-2080', () => {
  for (const [a, x] of Object.entries(M)) for (const [b, y] of Object.entries(M)) {
    if (a === b) continue;
    const [s, t] = [obj(x.def, 'patch'), obj(y.def, 'patch')];
    const d = s.init();
    s.setName(d, 'Pass me on');
    writeParam(d, par(s, 't1', 'Resonance'), 77);
    const { data } = t.fromCommon(s.toCommon(d), t.init());
    const n = Math.min(d.length, data.length);
    assert.deepEqual(Array.from(data.slice(0, n)), Array.from(d.slice(0, n)), `${a} to ${b}`);
  }
  const jv = jv2080.objects.find((o) => o.key === 'patch');
  const d = jv.init();
  const jp = (l) => jv.params.find((p) => p.section === 't0' && p.label === l);
  writeParam(d, jp('Filter type'), 1); writeParam(d, jp('Cutoff frequency'), 90);
  const t = obj(M['3080'].def, 'patch');
  assert.equal(par(t, 't0', 'Cutoff frequency').read(t.fromCommon(jv.toCommon(d), t.init()).data), 90);
});

test('the XV-3080 and XV-88 number the multi-effects from 71 on themselves: a sound keeps its effect between the units', () => {
  const pick = (m, t) => { const o = obj(M[m].def, 'patch'), d = o.init(), p = o.params.find((x) => x.fx === 'mfx'); writeParam(d, p, t); p.after(d, t); return { o, d, p }; };
  const name = (m, t) => fxTypes(m, 'mfx')[t].name.slice(3);
  for (const [a, b, from, to] of [['3080', '5050', 73, 78], ['5080', '88', 88, 79], ['3080', '88', 77, 77], ['5050', '5080', 89, 89], ['88', '5080', 40, 40]]) {
    assert.equal(fxMove('mfx', from, a, b), to);
    const s = pick(a, from), t = pick(b, 0);
    s.d[s.p.typeOffset + FX.mfx.first + 7] ^= 1;
    const { data, report } = t.o.fromCommon(s.o.toCommon(s.d), t.d);
    assert.equal(data[t.p.offset], to);
    assert.deepEqual(data.slice(t.p.offset + 1, t.p.offset + 145), s.d.slice(s.p.offset + 1, s.p.offset + 145), `${name(a, from)} is ${name(b, to)}`);
    assert.doesNotMatch(report.approximated.join(), /MFX/);
  }
  const s = pick('5050', 72), t = pick('3080', 0);
  const { data, report } = t.o.fromCommon(s.o.toCommon(s.d), t.d);
  assert.equal(data[t.p.offset], 0);
  assert.match(report.approximated.join(), /ROTARY MULTI is not on the XV-3080: off/);
});

test('a file goes to the unit it fits', async () => {
  const { importSysex } = await import('../js/core/mainlib/importers.js');
  const { splitSysex } = await import('../js/core/midi/describe.js');
  const dump = (m, key) => { const o = obj(M[m].def, key); return splitSysex(Uint8Array.from(o.toSyx(o.init(ctx), ctx))); };
  const device = async (msgs, opts) => [...new Set((await importSysex(msgs, opts)).patches.map((p) => p.device.id))].join();
  assert.equal(await device(dump('3080', 'performance')), 'roland-xv-3080', 'its own keyboard block');
  assert.notEqual(await device(dump('5050', 'performance')), 'roland-xv-3080');
  for (const m of Object.keys(M)) assert.equal(await device(dump(m, 'patch'), { device: `roland-xv-${m}` }), `roland-xv-${m}`, 'chosen');
  const [o, d] = [obj(M['5050'].def, 'patch'), obj(M['5050'].def, 'patch').init()];
  const type = o.params.find((p) => p.fx === 'chorus');
  writeParam(d, type, 3); type.after(d, 3);
  assert.equal(await device(splitSysex(Uint8Array.from(o.toSyx(d, ctx)))), 'roland-xv-5050', 'GM2 chorus');
  const [q, e] = [obj(M['5080'].def, 'patch'), obj(M['5080'].def, 'patch').init()];
  const mfx = q.params.find((p) => p.fx === 'mfx');
  writeParam(e, mfx, 85); mfx.after(e, 85);
  assert.doesNotMatch(await device(splitSysex(Uint8Array.from(q.toSyx(e, ctx)))), /3080|88/, 'a multi-effect number the XV-3080 and XV-88 do not have');
});
