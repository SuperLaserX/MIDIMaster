// Yamaha CS1x and CS2x (from their Data Lists): messages, every setting, modes, memories, the dump and the shared model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeShown, paramRange, formatParam } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';

const list = (out) => (Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]), bytes = (m) => m.map((x) => Uint8Array.from(x));
for (const [id, name, model, n, sizes, users] of [['yamaha-cs1x', 'CS1x', 0x4b, 6, [46, 23, 9, 41, 24], 1], ['yamaha-cs2x', 'CS2x', 0x63, 8, [52, 23, 9, 45, 26], 2]]) {
  const mod = await import(`../js/devices/defs/${id}.js`), def = mod.default, { F, BLOCKS } = mod._test;
  const object = (key) => def.objects.find((o) => o.key === key), P = object('performance');
  const open = () => {
    const ctx = { deviceId: 0, channel: 0, data: {}, names: {}, loaded: new Set() }, sim = def.simulate(), handle = (b) => (sim.handle(Uint8Array.from(b)) ?? []).map((x) => Uint8Array.from(x));
    const request = async (b, { match, collect, complete }) => {
      const messages = handle(b).filter((x) => (collect ?? match)(null, x)).map((raw) => ({ raw }));
      if (!messages.length || (complete && !complete(messages))) throw new Error('no reply');
      return complete ? { messages } : messages[0];
    };
    return { sim, handle, ctx, api: { g: { objectData: {}, demo: true, client: { request } }, ctx, send: async (out) => { list(out).forEach(handle); }, request: async (b, match, map) => map(handle(b).find(match)) } };
  };
  const ctx0 = { deviceId: 0, channel: 0, data: {} }, shown = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx0) ?? {}) }), param = (label, start = '', o = P) => o.params.find((p) => p.label === label && p.key.startsWith(start)), text = (p, d) => formatParam(shown(p, d), readParam(d, p));

  test(`${name}: its messages and block sizes as the Data List prints them`, () => {
    assert.deepEqual([BLOCKS[0].len, BLOCKS[1].len, BLOCKS[2].len, BLOCKS[3].len, object('system').size], sizes); assert.equal(BLOCKS.length, 7);
    const size = { 0: 1, 1: 2, 3: 2 };
    for (const b of BLOCKS) { let at = 0; for (const r of b.rows) { assert.equal(r[0], at, `${b.base} ${r[5]}`); at += size[r[1]]; } assert.equal(at, b.len, b.base); }
    const low = n === 6 ? [0, 0x30, 0x50] : [0, 0x40, 0x60], m = P.toSyx(P.init(), ctx0);
    assert.deepEqual(m.map((x) => x.slice(0, 9).join()), [...low.map((l, i) => [0xf0, 0x43, 0, model, 0, sizes[i], 0x60, 0, l]), ...[1, 2, 3, 4].map((l) => [0xf0, 0x43, 0, model, 0, sizes[3], 0x60, l, 0])].map((x) => x.join()));
    for (const x of m) assert.equal(x.slice(4, -1).reduce((a, b) => a + b, 0) & 127, 0);
    const s = P.slots.store(65, 5, ctx0, P.init()); assert.deepEqual(s.map((x) => x.slice(6, 9).join()), [...low.map((l) => `112,5,${l}`), '113,5,0', '114,5,0', '115,5,0', '116,5,0']); assert.equal(s[1][5], 21);
    if (users === 2) assert.deepEqual(P.slots.store(67, 5, ctx0, P.init()).map((x) => x[6]), [120, 120, 120, 121, 122, 123, 124]);
    const [reply] = def.simulate().handle(Uint8Array.of(0xf0, 0x7e, 0x7f, 6, 1, 0xf7)); assert.deepEqual([...def.identity.family, ...def.identity.model], Array.from(reply).slice(6, 10));
    assert.ok(def.neverSend(Uint8Array.of(0xf0, 0x43, 0x10, 0x18, 0x5a, 0, 0xf7)));
  });

  test(`${name}: every setting goes into the unit; both ends`, async () => {
    let count = 0;
    for (const o of [P, object('system')]) {
      const { sim, handle, api, ctx } = open(), d = o.init(), mem = () => (o === P ? sim.mem.edit : sim.mem.system);
      list(o.sendAll.build(d, ctx)).forEach(handle); assert.deepEqual(Uint8Array.from(mem()), d, o.key);
      assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
      for (const p of o.params) assert.ok(o.sections.some((s) => s.key === p.section), p.key);
      for (const end of [-1, 0]) for (const p of o.params) {
        const v = shown(p, d);
        if (v.hidden || ['Mode', 'Device number'].includes(p.label) && o !== P) continue;
        const x = v.options ? v.options.at(end)[0] : paramRange(v)[end ? 'max' : 'min'];
        writeShown(d, p, x, ctx); p.after?.(d); await api.send(o.sendParam(p, x, d, ctx));
        assert.equal(readParam(d, p), x, `${p.key} ${v.label}`); assert.ok(String(formatParam(shown(p, d), x)).length, p.key); count++;
        if (p.control === 'text') assert.equal(shown(p, d).parse(String(formatParam(shown(p, d), x))), x, `${p.key} ${v.label}`);
        assert.deepEqual(Uint8Array.from(mem()), d, `${o.key} ${p.key} ${v.label} ${x}`);
      }
    }
    assert.ok(count > 450, String(count));
  });

  test(`${name}: reads the right mode; a change after the other mode sends the whole object`, async () => {
    const { sim, api, ctx } = open(), d = await P.fetch(api); assert.deepEqual(d, Uint8Array.from(sim.mem.edit));
    const volume = param('Volume', 'l1_'); writeShown(d, volume, 33, ctx); assert.equal(list(P.sendParam(volume, 33, d, ctx)).length, 1);
    const parts = object('parts'), p = await parts.fetch(api); assert.equal(p.length, parts.size); assert.equal(sim.mem.system[6], 1);
    const out = list(P.sendParam(volume, 33, d, ctx)); assert.equal(out.length, 8); await api.send(out); assert.equal(sim.mem.system[6], 3); assert.deepEqual(Uint8Array.from(sim.mem.edit), d);
    const pv = parts.params.find((q) => q.label === 'Volume' && q.part === 0); const all = list(parts.sendParam(pv, 5, p, ctx)); assert.ok(all.length > 5); await api.send(all); assert.equal(list(parts.sendParam(pv, 5, p, ctx)).length, 1);
    for (const key of ['effects', 'drums', 'system']) assert.equal((await object(key).fetch(api)).length, object(key).size, key);
  });

  test(`${name}: memories, presets, the dump and its parts`, async () => {
    const o = open(), s = P.slots, d = P.setName(P.init(), 'Kept'), sends = [21, 22].map((i) => BLOCKS[1].at + i);
    for (const [bank] of s.banks.filter(([b]) => s.writable(b))) { s.store(bank, 127, o.ctx, d).forEach(o.handle); const got = await s.fetch(o.api, bank, 127); for (let i = 0; i < d.length; i++) if (!sends.includes(i)) assert.equal(got[i], d[i], String(i)); }
    assert.equal(s.names(64).length, 128); assert.equal(s.names(65), null); assert.equal(P.name(await s.fetch(o.api, 64, 3)).trim(), s.names(64)[3].slice(3).trim());
    const msgs = [], steps = fullDumpSteps(def);
    for (const x of steps) { const got = list(x.bytes(o.ctx)).flatMap((b) => o.handle(b)).filter((r) => x.accept(r)); assert.equal(got.length, x.expect, x.label); msgs.push(...got); }
    const all = def.libraryItems(msgs); assert.equal(all.length, 1 + 128 * users); assert.equal(new Set(all.map((x) => x.key)).size, all.length); assert.ok(all.every((x) => x.object && x.msgs.every((m) => def.recognise(m))));
  });

  test(`${name}: what the choices show; the shared model both ways`, () => {
    const d = P.init(), bank = param('Bank', 'l1_'), program = param('Program', 'l1_'); assert.match(text(program, d), /^001 GrandPno/);
    writeShown(d, bank, 63 << 7, ctx0); assert.match(text(program, d), /^\d{3} \w\w /);
    const type = param('Type', '600'), t = P.params.find((p) => p.extra?.type === 'variation'); assert.ok(type && t); writeShown(d, t, 73 << 7, ctx0); t.after(d); assert.match(shown(P.params.find((p) => p.extra?.fx === 0), d).label, /drive/i);
    const c = P.toCommon(d), back = P.fromCommon(c); assert.deepEqual(back.data, d);
    const plain = { ...c, extra: undefined, name: 'New Pad' }, r = P.fromCommon(plain); assert.equal(P.name(r.data).trim(), 'New Pad'); assert.equal(r.data.length, d.length); assert.ok(r.report.mapped.length > 5);
    const wide = P.fromCommon({ ...plain, osc: [{ wave: 'saw' }, { wave: 'square', coarse: 12 }, { wave: 'rom:Strings' }, { wave: 'sine' }, { wave: 'noise' }], filter: { type: 'hpf', cutoff: 0.4, resonance: 0.6 }, effects: { a: { type: 'Distortion', level: 1 } } });
    assert.equal(P.toCommon(wide.data).osc.length, 4); assert.ok(wide.report.dropped.some((x) => /beyond 4/.test(x)));
    for (const p of P.params) { const v = shown(p, wide.data); if (v.hidden) continue; const x = readParam(wide.data, p), q = paramRange(v); if (v.options) assert.ok(v.options.some(([k]) => k === x), `${p.key} ${x}`); else assert.ok(x >= q.min && x <= q.max, `${p.key} ${x}`); }
    assert.ok(def.fromDocs && def.coverage.includes('not checked on a unit'));
  });
}
