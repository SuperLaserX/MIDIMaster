// Yamaha S90: the older layout beside the Motif ES (one model byte, a variation effect, arpeggios with names): every setting, memories, the dump.
// Its own OS: yamaha-s90-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/yamaha-s90.js';
import es from '../js/devices/defs/yamaha-motif-es.js';
import mo from '../js/devices/defs/yamaha-mo6.js';
import s90es from '../js/devices/defs/yamaha-s90es.js';
import { readParam, writeShown, paramRange, formatParam } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';
/** Its own pages, without those of the plug-in boards (yamaha-plg-motif.test.js). */
const mine = (def) => def.objects.filter((o) => def.format.KIND[o.key]);

const F = def.format, ctx = { deviceId: 0, channel: 0, data: {}, names: {}, loaded: new Set() }, list = (out) => (Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]);
const object = (key, d = def) => d.objects.find((o) => o.key === key), shown = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) }), param = (o, label, section) => o.params.find((p) => p.label === label && (!section || p.section === section));
function open() {
  const sim = def.simulate(), handle = (b) => (sim.handle(Uint8Array.from(b)) ?? []).map((x) => Uint8Array.from(x));
  const request = async (b, { match, collect, complete }) => {
    const messages = handle(b).filter((x) => (collect ?? match)(null, x)).map((raw) => ({ raw }));
    if (!messages.length || (complete && !complete(messages))) throw new Error('no reply');
    return complete ? { messages } : messages[0];
  };
  return { sim, handle, api: { g: { objectData: {}, client: { request } }, ctx, send: (out) => list(out).forEach(handle) } };
}

test('S90: its messages: one model byte, the right headers only', () => {
  assert.deepEqual(F.ask(ctx, [0x0e, 0x0f, 0]), [0xf0, 0x43, 0x20, 0x6b, 0x0e, 0x0f, 0, 0xf7]);
  assert.deepEqual(F.change(ctx, [0x40, 0, 1], [5]), [0xf0, 0x43, 0x10, 0x6b, 0x40, 0, 1, 5, 0xf7]);
  const b = F.bulk(ctx, [0x40, 0, 0], [1, 2, 3]);
  assert.deepEqual(b, [0xf0, 0x43, 0, 0x6b, 0, 3, 0x40, 0, 0, 1, 2, 3, (-(3 + 0x40 + 6)) & 127, 0xf7]);
  assert.deepEqual(F.parseBulk(Uint8Array.from(b)), { addr: [0x40, 0, 0], data: Uint8Array.of(1, 2, 3) });
  assert.deepEqual(F.parseChange(Uint8Array.from(F.change(ctx, [0x40, 0, 1], [5]))), { addr: [0x40, 0, 1], bytes: [5] });
  for (const [i, v] of [[1, 0x41], [3, 0x6c], [12, 1]]) { const x = Uint8Array.from(b); x[i] = v; assert.equal(F.parseBulk(x), null); }
  assert.equal(def.recognise(Uint8Array.from(es.format.change(ctx, [0x40, 0, 1], [5]))), false); assert.equal(es.recognise(Uint8Array.from(F.change(ctx, [0x40, 0, 1], [5]))), false);
});

test('S90: objects; every setting has a page and a text', () => {
  assert.deepEqual(Object.fromEntries(mine(def).map((o) => [o.key, o.size])), { voice: 865, drum: 3863, performance: 578, mixing: 1118, master: 83, system: 80 });
  for (const o of mine(def)) {
    assert.deepEqual(o.fromSyx(list(o.toSyx(o.init(), ctx)).map((x) => Uint8Array.from(x))), o.init(), o.key);
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length); assert.deepEqual(o.params.filter((p) => !p.group || !o.sections.some((s) => s.key === p.section)).map((p) => p.key), []);
  }
  for (const r of def.requests) assert.ok(def.isRequest(Uint8Array.from(r.bytes(ctx))));
  assert.ok(def.unitSetup.length > 3 && def.coverage.length > 100);
});

test('S90: every setting goes into the unit; both ends', () => {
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
  assert.ok(n > 3000, String(n));
});

test('S90: arpeggios and effects by name; a controller set names the settings of both insertions', () => {
  const o = object('voice'), d = o.init(), bank = param(o, 'Bank', 'arpeggio'), type = param(o, 'Type', 'arpeggio');
  assert.equal(shown(type, d).options[29][1], '030 Sq: ChdRndm2'); writeShown(d, bank, 2, ctx); assert.equal(shown(type, d).options[0][1], '001'); assert.equal(shown(type, d).options.length, 128);
  const [a, b] = ['A', 'B'].map((x) => param(o, `Insertion ${x} type`)), dest = param(o, 'Set 1 destination');
  for (const p of [a, b]) writeShown(d, p, p.options.find(([, t]) => /Chorus 1/.test(t))[0], ctx);
  const names = Object.fromEntries(shown(dest, d).options); assert.match(names[4], /^Insertion A: \w/); assert.match(names[14], /^Insertion B: \w/); assert.equal(names[30], 'Common LFO speed'); assert.equal(names[62], 'Common LFO depth 3');
  assert.equal(object('performance').params.filter((p) => p.section === 'effects' && p.group === 'Variation').length, 21);
});

test('S90: memories, the dump and its parts', async () => {
  const o = open();
  for (const x of mine(def)) assert.equal((await x.fetch(o.api)).length, x.size, x.key);
  for (const x of mine(def).filter((q) => q.slots)) for (const [bank] of x.slots.banks.filter(([b]) => x.slots.writable(b))) {
    const n = x.slots.count(bank), d = x.setName(x.init(), 'Kept');
    x.slots.store(bank, n - 1, ctx, d).forEach(o.handle);
    assert.deepEqual(await x.slots.fetch(o.api, bank, n - 1), d, `${x.key} ${bank}`);
  }
  const steps = fullDumpSteps(def), msgs = [];
  assert.ok(steps.every((s) => s.entry));
  for (const s of steps) { const got = list(s.bytes(ctx)).flatMap((b) => o.handle(b)).filter((r) => s.accept(r)); assert.ok(typeof s.expect === 'function' ? s.expect(got) : got.length === s.expect, s.label); msgs.push(...got); }
  const all = def.libraryItems(msgs), want = 128 + 16 + 128 + 128 + 2; // the user memories, the system, the remote control settings
  assert.equal(all.length, want); assert.equal(new Set(all.map((x) => x.key)).size, want); assert.deepEqual(all.filter((x) => !x.object).map((x) => [x.key, x.msgs.length]), [['Remote control settings', 17]]);
});

test('S90: its sounds through the shared model, also with the Motif ES', () => {
  for (const key of ['voice', 'drum', 'performance', 'mixing']) {
    const A = object(key), B = object(key, es), d = A.init(); if (A.nameField) A.setName(d, 'Travels');
    const pan = A.params.find((p) => p.label === 'Pan' && /^(e1|p1|k0)_/.test(p.key)); d[pan.offset] = 100;
    assert.deepEqual(A.fromCommon(A.toCommon(d)).data, d);
    for (const [from, to] of [[A, B], [B, A]]) {
      const s = from === A ? d : from.fromCommon(A.toCommon(d)).data, r = to.fromCommon(from.toCommon(s)), p = to.params.find((x) => x.key === pan.key || (x.label === 'Pan' && x.key.startsWith(pan.key.slice(0, 3))));
      assert.ok(Math.abs(r.data[p.offset] - 100) <= 1, `${key} ${r.data[p.offset]}`); assert.equal(r.data.length, to.size);
    }
  }
});

test('the keyboards of the line: Get sets the mode when the unit is in another one, a read in the background does not', async () => {
  for (const x of [def, es, mo, s90es]) for (const [key, mode] of [['voice', 0], ['performance', 1], ['mixing', 3], ['master', 4]]) {
    const o = object(key, x), sim = x.simulate(), sent = [], G = x.format; let now = 9;
    const api = { ctx, g: { objectData: {}, client: { request: async (b, { collect, complete }) => {
      if (now !== mode) throw new Error('no reply');
      const messages = sim.handle(Uint8Array.from(b)).map((m) => Uint8Array.from(m)).filter((m) => collect(null, m)).map((raw) => ({ raw })); assert.ok(complete(messages)); return { messages };
    } } }, send: async (l) => { for (const m of list(l)) { sent.push(m); const c = G.parseChange(m); if (c?.addr.join() === '10,0,1') { [now] = c.bytes; assert.ok(x.gapAfter(Uint8Array.from(m), ctx) >= 300); } } } };
    await assert.rejects(o.fetch(api), /No answer/); assert.deepEqual(sent, []);
    api.g.askedReads = 1; assert.deepEqual(await o.fetch(api), Uint8Array.from(sim.mem.edit[key])); assert.equal(sent.length, 1);
    await o.fetch(api); assert.equal(sent.length, 1, 'the right mode: the sound edited there stays');
    if (x === def && o.slots) { now = 9; const [bank] = o.slots.banks[0]; assert.equal((await o.slots.fetch(api, bank, 3)).length, o.size); assert.equal(now, mode); } // its memories answer in their mode only
  }
});

test('S90: a preset is read while it plays', async () => {
  const { sim, api } = open(), sent = [], send = api.send; api.send = (m) => { sent.push(...list(m)); send(m); };
  for (const [key, bank, i, select] of [['voice', 1, 5, [63, 1]], ['voice', 4, 7, [0, 0]], ['drum', 0x20, 2, [63, 32]]]) {
    const o = object(key); sent.length = 0;
    assert.equal(o.slots.writable(bank), false); assert.deepEqual(await o.slots.fetch(api, bank, i), Uint8Array.from(sim.mem.edit[key]));
    assert.deepEqual(sent, [F.change(ctx, [10, 0, 1], [0]), [0xb0, 0, select[0]], [0xb0, 32, select[1]], [0xc0, i]]);
  }
});
