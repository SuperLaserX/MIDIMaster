// The Motif ES line beside the Motif ES: MO6 / MO8, S90 ES and Motif ES Rack: every setting, memories, the dump, the transfer of sounds between them.
// Their own OS: yamaha-motif-line-emu.test.js; their files: yamaha-motif-line-files.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import es from '../js/devices/defs/yamaha-motif-es.js';
import mo from '../js/devices/defs/yamaha-mo6.js';
import s90 from '../js/devices/defs/yamaha-s90es.js';
import rack from '../js/devices/defs/yamaha-motif-es-rack.js';
import { readParam, writeShown, paramRange, formatParam } from '../js/core/model/memmap.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { Emitter } from '../js/core/emitter.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';
/** Its own pages, without those of the plug-in boards (yamaha-plg-motif.test.js). */
const mine = (def) => def.objects.filter((o) => def.format.KIND[o.key]);

const ctx = { deviceId: 0, channel: 0, data: {}, names: {}, loaded: new Set() }, list = (out) => (Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]);
const shown = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) }), object = (def, key) => def.objects.find((o) => o.key === key);
function open(def) {
  const sim = def.simulate(), sent = [], handle = (b) => (sim.handle(Uint8Array.from(b)) ?? []).map((x) => Uint8Array.from(x));
  const request = async (b, { match, collect, complete }) => {
    const messages = handle(b).filter((x) => (collect ?? match)(null, x)).map((raw) => ({ raw }));
    if (!messages.length || (complete && !complete(messages))) throw new Error('no reply');
    return complete ? { messages } : messages[0];
  };
  return { sim, handle, sent, api: { g: { objectData: {}, client: { request } }, ctx, send: (out) => list(out).forEach((x) => { sent.push(Array.from(x)); handle(x); }) } };
}
/** Settings of an object, of a drum voice the first and last key only. */
const settings = (o) => { const l = o.params.filter((p) => o.key !== 'drum' || !/^k\d/.test(p.key) || /^k(0|72)_/.test(p.key)); return [...l.filter((p) => p.effectType), ...l.filter((p) => !p.effectType)]; };

const UNITS = [
  { name: 'MO6', def: mo, sizes: { voice: 948, drum: 3915, performance: 461, mixing: 1157, master: 83, system: 147 }, items: { voice: 7 * 128, drum: 97, performance: 256, master: 128, system: 1 }, insertions: 3 },
  { name: 'S90 ES', def: s90, sizes: { voice: 956, drum: 3915, performance: 811, mixing: 1507, master: 83, system: 195 }, items: { voice: 7 * 128, drum: 97, performance: 128, mixing: 64, master: 128, system: 1 }, insertions: 8 },
  { name: 'Motif ES Rack', def: rack, sizes: { voice: 952, drum: 3919, performance: 577, mixing: 1273, system: 163 }, items: { voice: 10 * 128, drum: 97, performance: 128, mixing: 128, system: 1 }, insertions: 8 },
];
for (const { name, def, sizes, items, insertions } of UNITS) {
  test(`${name}: objects, messages, identity; every setting has a page and a text`, () => {
    assert.deepEqual(Object.fromEntries(mine(def).map((o) => [o.key, o.size])), sizes);
    for (const o of mine(def)) {
      assert.deepEqual(o.fromSyx(list(o.toSyx(o.init(), ctx)).map((x) => Uint8Array.from(x))), o.init(), o.key);
      assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length); assert.deepEqual(o.params.filter((p) => !p.group || !o.sections.some((s) => s.key === p.section)).map((p) => p.key), []);
    }
    for (const r of def.requests) assert.ok(def.isRequest(Uint8Array.from(r.bytes(ctx))));
    assert.ok(def.unitSetup.length > 3 && def.coverage.length > 100);
  });
  test(`${name}: every setting goes into the unit; both ends`, () => {
    let n = 0;
    for (const o of mine(def)) {
      const { sim, handle, api } = open(def), d = o.init(), F = def.format;
      F.toMessages(o.key, ctx, d, F.KIND[o.key].header).forEach(handle);
      for (const end of [-1, 0]) for (const p of settings(o)) {
        const v = shown(p, d);
        if (v.hidden) continue;
        const x = v.options ? v.options.at(end)[0] : paramRange(v)[end ? 'max' : 'min'];
        writeShown(d, p, x, ctx);
        if (readParam(d, p) !== x && /_6[0-3]_b/.test(p.key)) continue; // more insertion switches than the unit has
        api.send(o.sendParam(p, x, d, {}));
        assert.equal(readParam(d, p), x, `${p.key} ${v.label}`); assert.ok(String(formatParam(shown(p, d), x)).length, p.key);
        n++;
      }
      const at = (i) => { const b = F.KIND[o.key].blocks.find((q) => i >= q.at && i < q.at + q.len); return `${b.base}.${b.i}+${(i - b.at).toString(16)}`; };
      assert.deepEqual(Array.from(d).flatMap((v, i) => (v === sim.mem.edit[o.key][i] ? [] : [`${at(i)} ${v} ${sim.mem.edit[o.key][i]}`])), [], o.key);
    }
    assert.ok(n > 3500, String(n));
  });
  test(`${name}: insertion switches: at most ${insertions}`, () => {
    const X = object(def, 'mixing'), x = X.init(), bits = X.params.filter((p) => p.block.base === '360000' && p.offset - p.block.at >= 0x60 && /_b\d$/.test(p.key) && /^Part/.test(p.label));
    for (const p of bits) if (!readParam(x, p)) writeShown(x, p, 1, ctx);
    assert.equal(bits.filter((p) => readParam(x, p)).length, insertions);
  });
  test(`${name}: memories, the dump and its parts`, async () => {
    const o = open(def);
    for (const x of mine(def)) assert.equal((await x.fetch(o.api)).length, x.size, x.key);
    for (const x of mine(def).filter((q) => q.slots)) for (const [bank] of x.slots.banks.filter(([b]) => x.slots.writable(b))) {
      const n = x.slots.count(bank), d = x.setName(x.init(), 'Kept');
      x.slots.store(bank, n - 1, ctx, d).forEach(o.handle);
      assert.deepEqual(await x.slots.fetch(o.api, bank, n - 1), d, `${x.key} ${bank}`);
    }
    const steps = fullDumpSteps(def), msgs = [];
    assert.ok(steps.every((s) => s.entry));
    for (const s of steps) {
      const got = list(s.bytes(ctx)).flatMap((b) => o.handle(b)).filter((r) => s.accept(r));
      assert.ok(typeof s.expect === 'function' ? s.expect(got) : got.length === s.expect, s.label); msgs.push(...got);
    }
    const all = def.libraryItems(msgs);
    assert.deepEqual(Object.fromEntries(Object.keys(items).map((k) => [k, all.filter((x) => x.object === k).length])), items);
    assert.equal(all.length, Object.values(items).reduce((a, b) => a + b, 0)); assert.equal(new Set(all.map((x) => x.key)).size, all.length);
  });
}

test('the Rack is put into the mode of a page before it is read or sent to', async () => {
  const o = open(rack);
  await object(rack, 'mixing').fetch(o.api); assert.ok(o.sent.some((m) => m.slice(5, 9).join() === '10,0,1,3'));
  o.sent.length = 0; await object(rack, 'voice').fetch(o.api); assert.ok(o.sent.some((m) => m.slice(5, 9).join() === '10,0,1,0'));
});

test('a sound of one unit goes to another of the line: what both have stays the same, both ways', () => {
  const defs = [es, mo, s90, rack];
  for (const key of ['voice', 'drum', 'performance', 'mixing']) for (const a of defs) for (const b of defs) {
    const A = object(a, key), B = object(b, key), d = A.init(); if (A.nameField) A.setName(d, 'Travels');
    const vol = A.params.find((p) => p.label === 'Volume'), same = B.params.find((p) => p.key === vol.key); d[vol.offset] = 77;
    const r = B.fromCommon(A.toCommon(d));
    assert.equal(r.data[same.offset], 77, `${key} ${a.id} ${b.id}`);
    const back = A.fromCommon(B.toCommon(r.data)).data; assert.equal(back[vol.offset], 77);
    if (a === b) assert.deepEqual(r.data, d);
  }
});

test('the Rack: a part has "as the drum voice" as its output only while it plays a drum voice', () => {
  const o = object(rack, 'mixing'), d = o.init(), p = o.params.find((x) => /_370000_1e$/.test(x.key)), has = () => p.dynamic(d, ctx).options.some(([v]) => v === 127);
  assert.equal(has(), false); d[p.offset - 0x1e] = 63; d[p.offset - 0x1d] = 40; assert.equal(has(), true);
});

test('a slow unit: a drum voice whose 375 messages take longer than the wait for a reply, with a long pause in it, is read whole', async () => {
  await Promise.all([es, mo, s90, rack].map(async (def) => {
    const t = Object.assign(new Emitter(), { input: { id: 'i', name: 'in' }, output: { id: 'o', name: 'out' }, access: {}, send(b) {
      (async () => { for (const [i, m] of (sim.handle(Uint8Array.from(b)) ?? []).entries()) { await new Promise((r) => { setTimeout(r, i === 200 ? 2500 : 12); }); t.emit('sysex', Uint8Array.from(m)); } })();
    } }), sim = def.simulate(), client = new DeviceClient(t, { minGap: 0, timeout: 1500 }), o = object(def, 'drum'), start = performance.now();
    const d = await o.fetch({ ctx: { ...ctx, data: {} }, g: { client }, send: async (m) => { for (const x of list(m)) await client.send(Uint8Array.from(x)); } });
    assert.ok(performance.now() - start > 5000, def.id); assert.deepEqual(d, Uint8Array.from(sim.mem.edit.drum), def.id);
  }));
});

test('the Rack: a part\'s arpeggio switched on switches the common one on, as in the unit; not on the others', () => {
  for (const def of [rack, mo]) for (const [key, common, part] of [['performance', '300000', '310000'], ['mixing', '360000', '370000']]) {
    const o = object(def, key), d = o.init(), sim = def.simulate(), p = o.params.find((x) => x.key.endsWith(`2_${part}_1f_b1`)), all = def.format.blockAt(key, common).at + 0x16;
    sim.mem.edit[key] = Uint8Array.from(d); writeShown(d, p, 1, ctx); assert.equal(d[all], def === rack ? 1 : 0);
    list(o.sendParam(p, 1, d, ctx)).forEach((m) => sim.handle(Uint8Array.from(m))); assert.deepEqual(sim.mem.edit[key], d);
    writeShown(d, p, 0, ctx); assert.equal(d[all], def === rack ? 1 : 0);
  }
});

test('the links of the file pages lead to the unit itself: a definition knows its own id', async () => {
  for (const id of ['yamaha-motif-es', 'yamaha-motif-es-rack', 'yamaha-mo6', 'yamaha-s90', 'yamaha-s90es', 'yamaha-mox6', 'yamaha-moxf6', 'yamaha-mx49']) {
    assert.equal((await import(`../js/devices/defs/${id}.js`)).default.format.id, id);
  }
});
