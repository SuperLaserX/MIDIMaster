// Yamaha MOTIF-RACK: every setting, memories, the dump, sounds to and from the others of the line, and what the units change along with a setting.
// Its own OS: yamaha-motif-line-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/yamaha-motif-rack.js';
import es from '../js/devices/defs/yamaha-motif-es.js';
import esRack from '../js/devices/defs/yamaha-motif-es-rack.js';
import s90 from '../js/devices/defs/yamaha-s90.js';
import mo from '../js/devices/defs/yamaha-mo6.js';
import { readParam, writeShown, paramRange, formatParam } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';
/** Its own pages, without those of the plug-in boards (yamaha-plg-motif.test.js). */
const mine = (def) => def.objects.filter((o) => def.format.KIND[o.key]);

const F = def.format, ctx = { deviceId: 0, channel: 0, data: {}, names: {}, loaded: new Set() }, list = (out) => (Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]);
const object = (key, d = def) => d.objects.find((o) => o.key === key), shown = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) }), param = (o, key) => o.params.find((p) => p.key === key);
function open(x = def) {
  const sim = x.simulate(), sent = [], handle = (b) => (sim.handle(Uint8Array.from(b)) ?? []).map((m) => Uint8Array.from(m));
  const request = async (b, { match, collect, complete }) => {
    const messages = handle(b).filter((m) => (collect ?? match)(null, m)).map((raw) => ({ raw }));
    if (!messages.length || (complete && !complete(messages))) throw new Error('no reply');
    return complete ? { messages } : messages[0];
  };
  return { sim, sent, handle, api: { g: { objectData: {}, client: { request } }, ctx, send: (out) => list(out).forEach((m) => { sent.push(Array.from(m)); handle(m); }) } };
}

test('MOTIF-RACK: its messages: one model byte, the right headers only', () => {
  assert.deepEqual(F.ask(ctx, [0x0e, 0x0f, 0]), [0xf0, 0x43, 0x20, 0x6f, 0x0e, 0x0f, 0, 0xf7]);
  assert.deepEqual(F.change(ctx, [0x40, 0, 1], [5]), [0xf0, 0x43, 0x10, 0x6f, 0x40, 0, 1, 5, 0xf7]);
  const b = F.bulk(ctx, [0x40, 0, 0], [1, 2, 3]);
  assert.deepEqual(F.parseBulk(Uint8Array.from(b)), { addr: [0x40, 0, 0], data: Uint8Array.of(1, 2, 3) });
  for (const [i, v] of [[1, 0x41], [3, 0x6b], [12, b[12] ^ 1]]) { const x = Uint8Array.from(b); x[i] = v; assert.equal(F.parseBulk(x), null); }
  for (const x of [es, esRack, s90, mo]) { assert.equal(def.recognise(Uint8Array.from(x.format.change(ctx, [0x40, 0, 1], [5]))), false); assert.equal(x.recognise(Uint8Array.from(F.change(ctx, [0x40, 0, 1], [5]))), false); }
});

test('MOTIF-RACK: objects; every setting has a page and a text', () => {
  assert.deepEqual(Object.fromEntries(mine(def).map((o) => [o.key, o.size])), { voice: 918, drum: 3903, mixing: 1225, system: 80 });
  for (const o of mine(def)) {
    assert.deepEqual(o.fromSyx(list(o.toSyx(o.init(), ctx)).map((x) => Uint8Array.from(x))), o.init(), o.key);
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length); assert.deepEqual(o.params.filter((p) => !p.group || !o.sections.some((s) => s.key === p.section)).map((p) => p.key), []);
  }
  for (const r of def.requests) assert.ok(def.isRequest(Uint8Array.from(r.bytes(ctx))));
  assert.ok(def.unitSetup.length > 3 && def.coverage.length > 100);
});

test('MOTIF-RACK: every setting goes into the unit; both ends', () => {
  let n = 0;
  for (const o of mine(def)) {
    const { sim, handle, api } = open(), d = o.init();
    F.toMessages(o.key, ctx, d, F.KIND[o.key].header).forEach(handle);
    const l = o.params.filter((p) => o.key !== 'drum' || !/^k\d/.test(p.key) || /^k(0|72)_/.test(p.key)), all = [...l.filter((p) => p.effectType), ...l.filter((p) => !p.effectType)];
    for (const end of [-1, 0]) for (const p of all) {
      const v = shown(p, d);
      if (v.hidden) continue;
      const x = v.options ? v.options.at(end)[0] : paramRange(v)[end ? 'max' : 'min'];
      writeShown(d, p, x, ctx); api.send(o.sendParam(p, x, d, {}));
      assert.equal(readParam(d, p), x, `${p.key} ${v.label}`); assert.ok(String(formatParam(shown(p, d), x)).length, p.key); n++;
    }
    assert.deepEqual(d, Uint8Array.from(sim.mem.edit[o.key]), o.key);
  }
  assert.ok(n > 2500, String(n));
});

test('MOTIF-RACK: effects and arpeggios by name; no ribbon on its pages', () => {
  const o = object('voice'), x = object('mixing'), types = (q, group) => q.params.filter((p) => p.effectType && p.group === group).map((p) => p.options.length);
  const all = o.params.filter((p) => p.effectType).map((p) => p.options.length); assert.deepEqual(all, [21, 45, 108, 108], String(types(o)));
  const type = o.params.find((p) => p.label === 'Type' && p.section === 'arpeggio'), bank = o.params.find((p) => p.label === 'Bank' && p.section === 'arpeggio'), d = o.init();
  assert.match(shown(type, d).options[0][1], /UpOct1/); writeShown(d, bank, bank.options[1][0], ctx); assert.match(shown(type, d).options[0][1], /Strum A/);
  assert.deepEqual(x.params.filter((p) => /ribbon/i.test(p.label)).map((p) => p.key), []); assert.ok(es.objects.find((q) => q.key === 'mixing').params.some((p) => /ribbon/i.test(p.label)));
});

test('MOTIF-RACK: memories, the presets, the dump and its parts', async () => {
  const o = open();
  for (const x of mine(def)) assert.equal((await x.fetch(o.api)).length, x.size, x.key);
  for (const x of mine(def).filter((q) => q.slots)) for (const [bank] of x.slots.banks) {
    const n = x.slots.count(bank), last = n - 1;
    if (!x.slots.writable(bank)) { assert.equal((await x.slots.fetch(o.api, bank, last)).length, x.size, `${x.key} ${bank}`); continue; }
    const d = x.setName(x.init(), 'Kept');
    x.slots.store(bank, last, ctx, d).forEach(o.handle);
    assert.deepEqual(await x.slots.fetch(o.api, bank, last), d, `${x.key} ${bank}`);
  }
  o.sent.length = 0; await object('voice').slots.fetch(o.api, 6, 7); assert.deepEqual(o.sent.filter((m) => m[0] !== 0xf0), [[0xb0, 0, 0], [0xb0, 32, 0], [0xc0, 7]], 'a GM voice is read while it plays');
  const steps = fullDumpSteps(def), msgs = [];
  assert.ok(steps.every((s) => s.entry));
  for (const s of steps) { const got = list(s.bytes(ctx)).flatMap((b) => o.handle(b)).filter((r) => s.accept(r)); assert.ok(typeof s.expect === 'function' ? s.expect(got) : got.length === s.expect, s.label); msgs.push(...got); }
  const items = def.libraryItems(msgs), count = (k) => items.filter((x) => x.object === k).length;
  assert.deepEqual([count('voice'), count('drum'), count('mixing'), count('system')], [7 * 128, 80, 128, 1]); assert.equal(new Set(items.map((x) => x.key)).size, items.length);
});

test('MOTIF-RACK: its sounds through the shared model, also with the others of the line', () => {
  for (const key of ['voice', 'drum', 'mixing']) {
    const A = object(key), d = A.init(); if (A.nameField) A.setName(d, 'Travels');
    const pan = A.params.find((p) => p.label === 'Pan' && /^(e1|p1|k0)_/.test(p.key)); d[pan.offset] = 100;
    assert.deepEqual(A.fromCommon(A.toCommon(d)).data, d);
    for (const other of [es, esRack, s90]) for (const [from, to] of [[A, object(key, other)], [object(key, other), A]]) {
      const s = from === A ? d : from.fromCommon(A.toCommon(d)).data, r = to.fromCommon(from.toCommon(s)), p = to.params.find((x) => x.label === 'Pan' && x.key.startsWith(pan.key.slice(0, 3)));
      assert.ok(Math.abs(r.data[p.offset] - 100) <= 1, `${key} ${other.id} ${r.data[p.offset]}`); assert.equal(r.data.length, to.size);
    }
  }
});

test('the insertion slots of a Multi: a part is in one of them only', () => {
  const o = object('mixing'), { sim, api } = open(), d = o.init(), slot = [0, 1, 2, 3].map((i) => param(o, `360000_${(0x4d + i).toString(16)}`)), values = (i) => shown(slot[i], d).options.map(([v]) => v);
  api.send(o.sendAll.build(d, ctx)); writeShown(d, slot[0], 4, ctx); api.send(o.sendParam(slot[0], 4, d, ctx));
  assert.ok(!values(1).includes(4) && values(0).includes(4) && values(1).includes(127));
  api.send([F.change(ctx, [0x36, 0, 0x4e], [4])]); assert.equal(sim.mem.edit.mixing[slot[1].offset], 127, 'the unit puts the second one off');
});

test('the racks: the arpeggio plays on one channel, in the editor as in the unit', () => {
  for (const x of [def, esRack]) {
    const o = object('mixing', x), { sim, api } = open(x), d = o.init(), at = (i, off) => x.format.blockAt('mixing', '370000', i).at + off, set = (key, v) => { const p = param(o, key); writeShown(d, p, v, ctx); api.send(o.sendParam(p, v, d, ctx)); assert.deepEqual(d, Uint8Array.from(sim.mem.edit.mixing), `${x.id} ${key} ${v}`); };
    const on = () => Array.from({ length: 16 }, (_, i) => d[at(i, 0x1f)] >> 1 & 1).join('');
    for (let i = 0; i < 16; i++) { d[at(i, 3)] = i; d[at(i, 0x1f)] &= ~2; }
    api.send(o.sendAll.build(d, ctx));
    set('p1_370000_1f_b1', 1); assert.equal(on(), '1000000000000000'); assert.equal(d[x.format.blockAt('mixing', '360000').at + (x === def ? 0x15 : 0x16)], 1);
    set('p4_370000_1f_b1', 1); assert.equal(on(), '0001000000000000');
    set('p4_370000_03', 0); set('p1_370000_1f_b1', 1); assert.equal(on(), '1001000000000000');
    set('p1_370000_03', 6); assert.equal(on(), '0001000000000000');
    set('p4_370000_03', 9); assert.equal(on(), '0001000000000000', 'the only one keeps it');
  }
});

test('the line: the low band of a master equalizer starts at 63 Hz when it is a peak', () => {
  for (const x of [def, es, mo, s90, esRack]) {
    const o = object('system', x), { sim, api } = open(x), d = o.init(), set = (off, v) => { const p = param(o, `002000_0${off}`); writeShown(d, p, v, ctx); api.send(o.sendParam(p, v, d, ctx)); };
    const f = param(o, '002000_01'), low = () => shown(f, d).min;
    set(3, 0); set(1, 4); assert.equal(low(), 4); assert.equal(readParam(d, f), 4);
    set(3, 1); assert.equal(low(), 10); assert.equal(readParam(d, f), 10); assert.deepEqual(d, Uint8Array.from(sim.mem.edit.system), x.id);
  }
});
